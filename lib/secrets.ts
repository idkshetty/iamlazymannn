const encoder = new TextEncoder();
function encode(bytes: Uint8Array): string { return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""); }
function decode(value: string): Uint8Array<ArrayBuffer> { return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), char => char.charCodeAt(0)); }
export function newToken(): string { return encode(crypto.getRandomValues(new Uint8Array(32))); }
export function isToken(value: unknown): value is string { return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value); }
// Each classmate gets a private, high-entropy code while the whole class shares one join link.
export function newAccessCode(): string { return encode(crypto.getRandomValues(new Uint8Array(16))); }
export function isAccessCode(value: unknown): value is string { return typeof value === "string" && /^[A-Za-z0-9_-]{22}$/.test(value); }
export async function hashToken(token: string): Promise<string> { return encode(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token)))); }
async function invitationKey(adminToken: string) {
  const key = await crypto.subtle.digest("SHA-256", encoder.encode(`santa-sus:invites:v1:${adminToken}`));
  return crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function encryptInvite(token: string, adminToken: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await invitationKey(adminToken), encoder.encode(token));
  return `${encode(iv)}.${encode(new Uint8Array(ciphertext))}`;
}
export async function decryptInvite(value: string, adminToken: string): Promise<string> {
  const [iv, ciphertext] = value.split(".");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(iv) }, await invitationKey(adminToken), decode(ciphertext));
  return new TextDecoder().decode(plain);
}
