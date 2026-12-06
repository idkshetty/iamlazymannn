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

const MASKED_TARGETS = [
  81, 108, 103, 97, 122, 119, 141, 138, 150, 153, 162, 164, 168, 176, 187, 203,
] as const;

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

/** Resolve the unique Secret Santa recipient index for a given giver index. */
export function getRecipientIndexForGiver(giverIndex: number): number {
  if (!Number.isInteger(giverIndex) || giverIndex < 0 || giverIndex >= PARTICIPANTS.length) {
    throw new RangeError(`Invalid participant index: ${giverIndex}`);
  }
  const mask = (0x5a + giverIndex * 7) & 0xff;
  return MASKED_TARGETS[giverIndex] ^ mask;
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
