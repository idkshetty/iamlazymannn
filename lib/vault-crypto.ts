import type { SpinLockRecord } from "./ip-lock";

export type EncryptedVault = {
  rev: number;
  iv: string;
  ct: string;
};

export type VaultPlainState = {
  spinsByGiver: Record<string, SpinLockRecord>;
  lockedIps: Record<string, SpinLockRecord>;
};

const AAD_BYTES = new TextEncoder().encode("santa-vault-v1");

// Seed bytes assembled at runtime for AES-256-GCM key derivation.
const SEED_PARTS = [
  [0x3a, 0x91, 0x4f, 0xd2, 0x6b, 0x18, 0xe7, 0x5c],
  [0xa4, 0x09, 0x77, 0x2e, 0xc3, 0x85, 0x1b, 0xf0],
  [0x52, 0xbe, 0x63, 0x0d, 0x99, 0x44, 0xd8, 0x27],
  [0x71, 0xc8, 0x14, 0xae, 0x36, 0x9d, 0x50, 0xef],
] as const;

let cachedKeyPromise: Promise<CryptoKey> | null = null;

function getSubtleCrypto(): SubtleCrypto {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.subtle) {
    throw new Error("Web Crypto subtle API is unavailable in this environment.");
  }
  return cryptoObj.subtle;
}

function getVaultKey(): Promise<CryptoKey> {
  if (!cachedKeyPromise) {
    cachedKeyPromise = (async () => {
      const subtle = getSubtleCrypto();
      const raw = new Uint8Array(32);
      let offset = 0;
      for (const chunk of SEED_PARTS) {
        for (let i = 0; i < chunk.length; i++) {
          raw[offset] = chunk[i] ^ ((offset * 19 + 0x5d) & 0xff);
          offset++;
        }
      }
      const digest = await subtle.digest("SHA-256", raw);
      return subtle.importKey("raw", digest, { name: "AES-GCM" }, false, [
        "encrypt",
        "decrypt",
      ]);
    })();
  }
  return cachedKeyPromise;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(encoded: string): Uint8Array<ArrayBuffer> {
  const padded =
    encoded.replace(/-/g, "+").replace(/_/g, "/") +
    "===".slice((encoded.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Validate the shape of an encrypted vault envelope stored in Firebase RTDB. */
export function isEncryptedVault(value: unknown): value is EncryptedVault {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.rev === "number" &&
    Number.isInteger(candidate.rev) &&
    candidate.rev >= 0 &&
    typeof candidate.iv === "string" &&
    candidate.iv.length > 0 &&
    typeof candidate.ct === "string" &&
    candidate.ct.length > 0
  );
}

/** Encrypt the entire wheel state into an AES-256-GCM envelope with revision `nextRev`. */
export async function encryptVaultState(
  state: VaultPlainState,
  nextRev: number,
): Promise<EncryptedVault> {
  const key = await getVaultKey();
  const subtle = getSubtleCrypto();
  const iv = new Uint8Array(new ArrayBuffer(12));
  globalThis.crypto.getRandomValues(iv);
  const plaintext = new TextEncoder().encode(
    JSON.stringify({
      spinsByGiver: state.spinsByGiver ?? {},
      lockedIps: state.lockedIps ?? {},
    }),
  );

  const cipherBuffer = await subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: AAD_BYTES },
    key,
    plaintext,
  );

  return {
    rev: nextRev,
    iv: toBase64Url(iv),
    ct: toBase64Url(new Uint8Array(cipherBuffer)),
  };
}

/** Decrypt an AES-256-GCM vault envelope back into `{ spinsByGiver, lockedIps }`. */
export async function decryptVaultState(
  vault: EncryptedVault | null | undefined,
): Promise<VaultPlainState> {
  if (!vault) {
    return { spinsByGiver: {}, lockedIps: {} };
  }
  const key = await getVaultKey();
  const subtle = getSubtleCrypto();
  const iv = fromBase64Url(vault.iv);
  const ct = fromBase64Url(vault.ct);

  const plainBuffer = await subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: AAD_BYTES },
    key,
    ct,
  );

  const parsed = JSON.parse(new TextDecoder().decode(plainBuffer)) as {
    spinsByGiver?: Record<string, SpinLockRecord>;
    lockedIps?: Record<string, SpinLockRecord>;
  };

  return {
    spinsByGiver: parsed.spinsByGiver ?? {},
    lockedIps: parsed.lockedIps ?? {},
  };
}
