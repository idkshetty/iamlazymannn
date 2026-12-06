"use client";

import { getApp, getApps, initializeApp } from "firebase/app";
import {
  get,
  getDatabase,
  onValue,
  ref,
  runTransaction,
  type Database,
} from "firebase/database";
import type { SpinLockRecord } from "./ip-lock";
import {
  decryptVaultState,
  encryptVaultState,
  isEncryptedVault,
  type VaultPlainState,
} from "./vault-crypto";
import {
  PARTICIPANTS,
  findParticipantIndex,
  pickNextRecipientIndex,
  toFirebaseGiverKey,
  toFirebaseIpKey,
} from "./wheel-data";

const firebaseConfig = {
  apiKey: "AIzaSyC1RHlcwFaNPr50aqRgZkpfvBgG74ai10Y",
  authDomain: "lifeos-ef5be.firebaseapp.com",
  databaseURL:
    "https://lifeos-ef5be-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "lifeos-ef5be",
  storageBucket: "lifeos-ef5be.firebasestorage.app",
  messagingSenderId: "829164449593",
  appId: "1:829164449593:web:0ef0a991fe3720bf1842e8",
  measurementId: "G-3EL6VERQFD",
};

const WHEEL_VAULT_PATH = "secretSantaWheel/vault";
const MAX_CAS_RETRIES = 8;

export type WheelStateSummary = {
  spinCount: number;
  lockedRecordForIp: SpinLockRecord | null;
};

export type ClaimSpinResult =
  | { status: "claimed"; record: SpinLockRecord; spinCount: number }
  | { status: "ip_locked"; record: SpinLockRecord; spinCount: number }
  | { status: "giver_already_spun"; giver: string; spinCount: number }
  | { status: "all_taken"; spinCount: number }
  | { status: "error"; message: string };

function getWheelDb(): Database | null {
  if (typeof window === "undefined") return null;
  const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return getDatabase(app);
}

function isPermissionError(error: unknown): boolean {
  const text = String((error as { message?: unknown })?.message ?? error ?? "");
  return /permission_denied|permission denied/i.test(text);
}

/** Subscribe to live spin counts and global IP locks from the encrypted Firebase vault. */
export function subscribeWheelState(
  onUpdate: (summary: WheelStateSummary) => void,
  currentIp: string | null,
  onError: (message: string) => void,
): () => void {
  const db = getWheelDb();
  if (!db) return () => {};

  const vaultRef = ref(db, WHEEL_VAULT_PATH);
  const ipKey = currentIp ? toFirebaseIpKey(currentIp) : null;
  let seq = 0;

  return onValue(
    vaultRef,
    (snapshot) => {
      const currentSeq = ++seq;
      const raw = snapshot.val();

      void (async () => {
        try {
          if (raw !== null && !isEncryptedVault(raw)) {
            if (currentSeq === seq) {
              onError("Encrypted vault format is invalid.");
            }
            return;
          }

          const plain = await decryptVaultState(raw);
          if (currentSeq !== seq) return;

          const spinCount = Object.keys(plain.spinsByGiver).length;
          const lockedRecordForIp =
            ipKey && plain.lockedIps[ipKey] ? plain.lockedIps[ipKey] : null;
          onUpdate({ spinCount, lockedRecordForIp });
        } catch {
          if (currentSeq === seq) {
            onError("Could not decrypt live wheel state from Firebase.");
          }
        }
      })();
    },
    (error) => {
      if (isPermissionError(error)) {
        onError(
          "Firebase database rules are blocking reads on secretSantaWheel/vault. Update your Realtime Database Rules to allow read/write on secretSantaWheel/vault.",
        );
      } else {
        onError("Could not sync live wheel counter from Firebase.");
      }
    },
  );
}

/**
 * Atomically claim a truly random untaken Secret Santa match for `giverIndex`,
 * lock `currentIp`, and write the AES-256-GCM encrypted vault using optimistic CAS.
 */
export async function claimWheelSpin(
  giverIndex: number,
  currentIp: string | null,
): Promise<ClaimSpinResult> {
  const db = getWheelDb();
  if (!db) {
    return { status: "error", message: "Browser storage is unavailable." };
  }

  const giver = PARTICIPANTS[giverIndex].name;
  const giverKey = toFirebaseGiverKey(giver);
  const ipKey = currentIp ? toFirebaseIpKey(currentIp) : null;
  const vaultRef = ref(db, WHEEL_VAULT_PATH);

  try {
    for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
      const snap = await get(vaultRef);
      const rawVault = snap.val();

      if (rawVault !== null && !isEncryptedVault(rawVault)) {
        return {
          status: "error",
          message: "Encrypted vault format in Firebase is invalid.",
        };
      }

      const expectedRev = isEncryptedVault(rawVault) ? rawVault.rev : 0;
      const plain = await decryptVaultState(rawVault);
      const currentSpinCount = Object.keys(plain.spinsByGiver).length;

      if (ipKey && plain.lockedIps[ipKey]) {
        return {
          status: "ip_locked",
          record: plain.lockedIps[ipKey],
          spinCount: currentSpinCount,
        };
      }

      if (plain.spinsByGiver[giverKey]) {
        return {
          status: "giver_already_spun",
          giver,
          spinCount: currentSpinCount,
        };
      }

      const spunGiverIndices = new Set<number>();
      const takenRecipientIndices = new Set<number>();

      for (const entry of Object.values(plain.spinsByGiver)) {
        if (!entry) continue;
        const gIdx = findParticipantIndex(entry.giver);
        if (gIdx !== -1) spunGiverIndices.add(gIdx);
        if (
          typeof entry.recipientIndex === "number" &&
          Number.isInteger(entry.recipientIndex) &&
          entry.recipientIndex >= 0 &&
          entry.recipientIndex < PARTICIPANTS.length
        ) {
          takenRecipientIndices.add(entry.recipientIndex);
        }
      }

      const recipientIndex = pickNextRecipientIndex(
        giverIndex,
        spunGiverIndices,
        takenRecipientIndices,
      );
      if (recipientIndex === -1) {
        return { status: "all_taken", spinCount: currentSpinCount };
      }

      const record: SpinLockRecord = {
        giver,
        recipient: PARTICIPANTS[recipientIndex].name,
        recipientIndex,
        ip: currentIp,
        spunAt: Date.now(),
      };

      const nextPlain: VaultPlainState = {
        spinsByGiver: { ...plain.spinsByGiver, [giverKey]: record },
        lockedIps: ipKey
          ? { ...plain.lockedIps, [ipKey]: record }
          : { ...plain.lockedIps },
      };

      const nextVault = await encryptVaultState(nextPlain, expectedRev + 1);

      const txResult = await runTransaction(vaultRef, (live) => {
        const liveRev = isEncryptedVault(live) ? live.rev : 0;
        if (liveRev !== expectedRev) return undefined;
        return nextVault;
      });

      if (txResult.committed) {
        return {
          status: "claimed",
          record,
          spinCount: Object.keys(nextPlain.spinsByGiver).length,
        };
      }
    }

    return {
      status: "error",
      message: "Too many simultaneous spins! Please click spin again.",
    };
  } catch (error) {
    if (isPermissionError(error)) {
      return {
        status: "error",
        message:
          "Firebase database rules are blocking writes to secretSantaWheel/vault. Update your Realtime Database Rules to allow read/write on secretSantaWheel/vault.",
      };
    }
    return {
      status: "error",
      message:
        "Could not reach Firebase to lock your encrypted spin. Check your connection and try again.",
    };
  }
}
