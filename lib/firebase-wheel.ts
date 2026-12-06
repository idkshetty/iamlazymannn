"use client";

import { getApp, getApps, initializeApp } from "firebase/app";
import {
  get,
  getDatabase,
  onValue,
  ref,
  update,
  type Database,
} from "firebase/database";
import type { SpinLockRecord } from "./ip-lock";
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

const WHEEL_BASE_PATH = "secretSantaWheel/v3";
const MAX_CLAIM_ATTEMPTS = 8;

export type WheelStateSummary = {
  spinCount: number;
  isIpLocked: boolean;
  spunGivers: Record<string, boolean>;
  hasGiversSnapshot: boolean;
};

export type ClaimSpinResult =
  | { status: "claimed"; record: SpinLockRecord; spinCount: number }
  | { status: "ip_locked"; spinCount: number }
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

async function readWheelFlags(
  db: Database,
  ipKey: string | null,
): Promise<{
  spunGivers: Record<string, boolean>;
  takenRecipients: Record<string, boolean>;
  isIpLocked: boolean;
}> {
  const [giversSnap, takenSnap, ipSnap] = await Promise.all([
    get(ref(db, `${WHEEL_BASE_PATH}/spunGivers`)),
    get(ref(db, `${WHEEL_BASE_PATH}/takenRecipients`)),
    ipKey
      ? get(ref(db, `${WHEEL_BASE_PATH}/lockedIps/${ipKey}`))
      : Promise.resolve(null),
  ]);

  return {
    spunGivers: (giversSnap.val() as Record<string, boolean> | null) ?? {},
    takenRecipients: (takenSnap.val() as Record<string, boolean> | null) ?? {},
    isIpLocked: ipSnap ? ipSnap.val() === true : false,
  };
}

/**
 * Subscribe to the live spin counter (`spunGivers`) and the visitor's own IP lock
 * without storing or reading any `giver -> recipient` pairings in Firebase.
 */
export function subscribeWheelState(
  onUpdate: (summary: WheelStateSummary) => void,
  currentIp: string | null,
  onError: (message: string) => void,
): () => void {
  const db = getWheelDb();
  if (!db) return () => {};

  const ipKey = currentIp ? toFirebaseIpKey(currentIp) : null;
  let latestCount = 0;
  let latestIpLocked = false;
  let latestSpunGivers: Record<string, boolean> = {};
  let hasGiversSnapshot = false;

  const emit = () => {
    onUpdate({
      spinCount: latestCount,
      isIpLocked: latestIpLocked,
      spunGivers: latestSpunGivers,
      hasGiversSnapshot,
    });
  };

  const unsubGivers = onValue(
    ref(db, `${WHEEL_BASE_PATH}/spunGivers`),
    (snapshot) => {
      const val = snapshot.val() as Record<string, boolean> | null;
      latestSpunGivers = val ?? {};
      hasGiversSnapshot = true;
      latestCount = Object.values(latestSpunGivers).filter(
        (v) => v === true,
      ).length;
      emit();
    },
    (error) => {
      if (isPermissionError(error)) {
        onError(
          "Firebase Realtime Database Rules need to be updated for secretSantaWheel/v3.",
        );
      } else {
        onError("Could not sync live wheel counter from Firebase.");
      }
    },
  );

  const unsubIp = ipKey
    ? onValue(
        ref(db, `${WHEEL_BASE_PATH}/lockedIps/${ipKey}`),
        (snapshot) => {
          latestIpLocked = snapshot.val() === true;
          emit();
        },
        (error) => {
          if (isPermissionError(error)) {
            onError(
              "Firebase Realtime Database Rules need to be updated for secretSantaWheel/v3.",
            );
          }
        },
      )
    : () => {};

  return () => {
    unsubGivers();
    unsubIp();
  };
}

/**
 * Atomically claim an untaken recipient using multi-path write-once RTDB updates
 * without storing any pairing (`giver -> recipient`) in Firebase.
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

  try {
    for (let attempt = 0; attempt < MAX_CLAIM_ATTEMPTS; attempt++) {
      const { spunGivers, takenRecipients, isIpLocked } = await readWheelFlags(
        db,
        ipKey,
      );
      const spinCount = Object.values(spunGivers).filter((v) => v === true).length;

      if (isIpLocked) {
        return { status: "ip_locked", spinCount };
      }

      if (spunGivers[giverKey] === true) {
        return { status: "giver_already_spun", giver, spinCount };
      }

      const spunGiverIndices = new Set<number>();
      for (const [key, flag] of Object.entries(spunGivers)) {
        if (flag !== true) continue;
        const idx = findParticipantIndex(key);
        if (idx !== -1) spunGiverIndices.add(idx);
      }

      const takenRecipientIndices = new Set<number>();
      for (const [key, flag] of Object.entries(takenRecipients)) {
        if (flag !== true) continue;
        const idx = Number(key);
        if (
          Number.isInteger(idx) &&
          idx >= 0 &&
          idx < PARTICIPANTS.length
        ) {
          takenRecipientIndices.add(idx);
        }
      }

      const recipientIndex = pickNextRecipientIndex(
        giverIndex,
        spunGiverIndices,
        takenRecipientIndices,
      );
      if (recipientIndex === -1) {
        return { status: "all_taken", spinCount };
      }

      const updates: Record<string, true> = {
        [`spunGivers/${giverKey}`]: true,
        [`takenRecipients/${recipientIndex}`]: true,
      };
      if (ipKey) {
        updates[`lockedIps/${ipKey}`] = true;
      }

      try {
        await update(ref(db, WHEEL_BASE_PATH), updates);
        const record: SpinLockRecord = {
          giver,
          recipient: PARTICIPANTS[recipientIndex].name,
          recipientIndex,
          ip: currentIp,
          spunAt: Date.now(),
        };
        return {
          status: "claimed",
          record,
          spinCount: spinCount + 1,
        };
      } catch (writeError) {
        if (!isPermissionError(writeError)) {
          throw writeError;
        }

        // Write-once rule rejected because one of the target keys now exists, or rules block writes.
        const fresh = await readWheelFlags(db, ipKey);
        const freshCount = Object.values(fresh.spunGivers).filter(
          (v) => v === true,
        ).length;

        if (fresh.isIpLocked) {
          return { status: "ip_locked", spinCount: freshCount };
        }
        if (fresh.spunGivers[giverKey] === true) {
          return {
            status: "giver_already_spun",
            giver,
            spinCount: freshCount,
          };
        }
        if (fresh.takenRecipients[String(recipientIndex)] === true) {
          // Concurrent collision on that recipient; retry with updated takenRecipients.
          continue;
        }

        return {
          status: "error",
          message:
            "Firebase Realtime Database Rules are blocking writes to secretSantaWheel/v3. Paste the updated rules in Firebase Console.",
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
          "Firebase Realtime Database Rules are blocking reads on secretSantaWheel/v3. Paste the updated rules in Firebase Console.",
      };
    }
    return {
      status: "error",
      message:
        "Could not reach Firebase to lock your spin. Check your connection and try again.",
    };
  }
}
