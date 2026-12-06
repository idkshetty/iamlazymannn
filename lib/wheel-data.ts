export type WheelParticipant = {
  name: string;
  color: string;
};

export const PARTICIPANTS: readonly WheelParticipant[] = [
  { name: "Joshmith", color: "#c8a238" },
  { name: "Rania", color: "#7ec22e" },
  { name: "Mridhvika", color: "#2f8ec2" },
  { name: "Sona", color: "#c73668" },
  { name: "Shamanth", color: "#c73333" },
  { name: "Pradyumna", color: "#be7b33" },
  { name: "Preetham", color: "#c1bc2f" },
  { name: "Vishnu", color: "#35bd29" },
  { name: "Aarav", color: "#30bc72" },
  { name: "Aanya", color: "#30c4c2" },
  { name: "Anya", color: "#367ec2" },
  { name: "Rachael", color: "#323fc7" },
  { name: "Sachelle", color: "#7833c7" },
  { name: "Shrinidhi", color: "#c133c7" },
  { name: "Nidhi", color: "#c7336e" },
  { name: "Shambavi", color: "#c75d33" },
];

const TWO_PI = Math.PI * 2;

/** Normalize a participant name for case-insensitive exact lookup. */
export function normalizeParticipantName(input: string): string {
  return input.trim().replace(/\s+/g, " ").normalize("NFC").toLowerCase();
}

/** Convert a participant name into a safe Firebase Realtime Database key. */
export function toFirebaseGiverKey(name: string): string {
  return normalizeParticipantName(name).replace(/[^a-z0-9_-]/g, "_");
}

/** Convert an IPv4/IPv6 address into a safe Firebase Realtime Database key. */
export function toFirebaseIpKey(ip: string): string {
  return ip.trim().replace(/[^a-zA-Z0-9_-]/g, "_");
}

/** Find the index of a participant by exact normalized name, or -1 if missing. */
export function findParticipantIndex(input: string): number {
  const normalized = normalizeParticipantName(input);
  if (!normalized) return -1;
  return PARTICIPANTS.findIndex(
    (person) => normalizeParticipantName(person.name) === normalized,
  );
}

/** Cryptographically unbiased uniform float in [0, 1) with Math.random fallback. */
export function cryptoRandom(): number {
  if (
    typeof globalThis !== "undefined" &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] / 0x100000000;
  }
  return Math.random();
}

/**
 * Pick a live random untaken recipient for `giverIndex`, skipping self and
 * anyone who already has a giver, while preventing 16th-person self-draw deadlocks.
 */
export function pickNextRecipientIndex(
  giverIndex: number,
  spunGiverIndices: ReadonlySet<number>,
  takenRecipientIndices: ReadonlySet<number>,
  rng: () => number = cryptoRandom,
): number {
  if (
    !Number.isInteger(giverIndex) ||
    giverIndex < 0 ||
    giverIndex >= PARTICIPANTS.length
  ) {
    throw new RangeError(`Invalid participant index: ${giverIndex}`);
  }

  const availableRecipients: number[] = [];
  const remainingOtherGivers: number[] = [];

  for (let i = 0; i < PARTICIPANTS.length; i++) {
    if (i !== giverIndex && !takenRecipientIndices.has(i)) {
      availableRecipients.push(i);
    }
    if (i !== giverIndex && !spunGiverIndices.has(i)) {
      remainingOtherGivers.push(i);
    }
  }

  if (availableRecipients.length === 0) return -1;

  // If only one other unspun giver remains and they do not have a giver yet,
  // assign them now so the final spinner is never forced to draw themselves.
  if (
    remainingOtherGivers.length === 1 &&
    availableRecipients.includes(remainingOtherGivers[0])
  ) {
    return remainingOtherGivers[0];
  }

  const pick = Math.floor(rng() * availableRecipients.length);
  return availableRecipients[
    Math.min(availableRecipients.length - 1, Math.max(0, pick))
  ];
}

/** Compute the modulo-2pi wheel angle that centers slice `targetIndex` under 12 o'clock. */
export function getRestRotationForIndex(targetIndex: number): number {
  const sliceAngle = TWO_PI / PARTICIPANTS.length;
  const raw = TWO_PI - (targetIndex + 0.5) * sliceAngle;
  return ((raw % TWO_PI) + TWO_PI) % TWO_PI;
}

/** Compute a forward spin target rotation that lands cleanly inside slice `targetIndex`. */
export function computeTargetRotation(
  currentRotation: number,
  targetIndex: number,
  extraTurns = 6,
  jitterFactor = 0,
): number {
  const sliceAngle = TWO_PI / PARTICIPANTS.length;
  const desiredMod = getRestRotationForIndex(targetIndex);
  const currentMod = ((currentRotation % TWO_PI) + TWO_PI) % TWO_PI;
  const delta = (desiredMod - currentMod + TWO_PI) % TWO_PI;
  const clampedJitter = Math.max(-0.3, Math.min(0.3, jitterFactor));
  const jitter = clampedJitter * (sliceAngle / 2);
  return currentRotation + extraTurns * TWO_PI + delta + jitter;
}
