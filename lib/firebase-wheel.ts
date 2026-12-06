"use client";

import { getApp, getApps, initializeApp } from "firebase/app";
import {
  getDatabase,
  onValue,
  ref,
  runTransaction,
  type Database,
} from "firebase/database";
import type { SpinLockRecord } from "./ip-lock";
import {
  PARTICIPANTS,
  findParticipantIndex,
  getRecipientIndexForGiver,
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

const WHEEL_STATE_PATH = "secretSantaWheel/state";

export type WheelDbState = {
  spinsByGiver?: Record<string, SpinLockRecord>;
  lockedIps?: Record<string, SpinLockRecord>;
  spinCount?: number;
  updatedAt?: number;
};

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

function countSpins(state: WheelDbState | null | undefined): number {
  return Object.keys(state?.spinsByGiver ?? {}).length;
}

/** Subscribe to live spin counts and global IP locks in Firebase Realtime Database. */
export function subscribeWheelState(
  onUpdate: (summary: WheelStateSummary) => void,
  currentIp: string | null,
  onError: (message: string) => void,
): () => void {
  const db = getWheelDb();
  if (!db) return () => {};

  const stateRef = ref(db, WHEEL_STATE_PATH);
  const ipKey = currentIp ? toFirebaseIpKey(currentIp) : null;

  return onValue(
    stateRef,
    (snapshot) => {
      const state = snapshot.val() as WheelDbState | null;
      const spinCount = countSpins(state);
      const lockedRecordForIp =
        ipKey && state?.lockedIps?.[ipKey] ? state.lockedIps[ipKey] : null;
      onUpdate({ spinCount, lockedRecordForIp });
    },
    (error) => {
      if (isPermissionError(error)) {
        onError(
          "Firebase database rules are blocking reads on secretSantaWheel. Update your Realtime Database Rules to allow read/write on secretSantaWheel.",
        );
      } else {
        onError("Could not sync live wheel counter from Firebase.");
      }
    },
  );
}

/**
 * Idempotently backfill a valid pre-Firebase local lock into Firebase RTDB so
 * returning early spinners are counted in `spinCount` and globally IP-locked.
 */
export async function syncExistingLocalLockToFirebase(
  record: SpinLockRecord,
  currentIp: string | null,
): Promise<void> {
  const db = getWheelDb();
  if (!db) return;

  const giverIndex = findParticipantIndex(record.giver);
  if (giverIndex === -1) return;
  if (record.recipientIndex !== getRecipientIndexForGiver(giverIndex)) return;

  const giverKey = toFirebaseGiverKey(PARTICIPANTS[giverIndex].name);
  const ip = currentIp || record.ip;
  const ipKey = ip ? toFirebaseIpKey(ip) : null;
  const stateRef = ref(db, WHEEL_STATE_PATH);

  try {
    await runTransaction(stateRef, (current) => {
      const existing = (current as WheelDbState | null) ?? {};
      const spinsByGiver: Record<string, SpinLockRecord> = {
        ...(existing.spinsByGiver ?? {}),
      };
      const lockedIps: Record<string, SpinLockRecord> = {
        ...(existing.lockedIps ?? {}),
      };

      const hasGiver = Boolean(spinsByGiver[giverKey]);
      const hasIp = !ipKey || Boolean(lockedIps[ipKey]);
      if (hasGiver && hasIp) return undefined;

      const normalizedRecord: SpinLockRecord = {
        giver: PARTICIPANTS[giverIndex].name,
        recipient: PARTICIPANTS[record.recipientIndex].name,
        recipientIndex: record.recipientIndex,
        ip: ip ?? null,
        spunAt: record.spunAt,
      };

      if (!hasGiver) {
        spinsByGiver[giverKey] = normalizedRecord;
      }
      if (ipKey && !lockedIps[ipKey]) {
        lockedIps[ipKey] = normalizedRecord;
      }

      return {
        spinsByGiver,
        lockedIps,
        spinCount: Object.keys(spinsByGiver).length,
        updatedAt: Date.now(),
      } satisfies WheelDbState;
    });
  } catch {
    // Best-effort backfill; ignore errors silently.
  }
}

/**
 * Atomically claim the Secret Santa match for `giverIndex` and lock `currentIp`
 * globally in Firebase Realtime Database.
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
  const stateRef = ref(db, WHEEL_STATE_PATH);

  try {
    const result = await runTransaction(stateRef, (current) => {
      const existing = (current as WheelDbState | null) ?? {};
      const spinsByGiver: Record<string, SpinLockRecord> = {
        ...(existing.spinsByGiver ?? {}),
      };
      const lockedIps: Record<string, SpinLockRecord> = {
        ...(existing.lockedIps ?? {}),
      };

      if (ipKey && lockedIps[ipKey]) return undefined;
      if (spinsByGiver[giverKey]) return undefined;

      const recipientIndex = getRecipientIndexForGiver(giverIndex);
      const record: SpinLockRecord = {
        giver,
        recipient: PARTICIPANTS[recipientIndex].name,
        recipientIndex,
        ip: currentIp,
        spunAt: Date.now(),
      };

      spinsByGiver[giverKey] = record;
      if (ipKey) {
        lockedIps[ipKey] = record;
      }

      return {
        spinsByGiver,
        lockedIps,
        spinCount: Object.keys(spinsByGiver).length,
        updatedAt: Date.now(),
      } satisfies WheelDbState;
    });

    const snap = result.snapshot.val() as WheelDbState | null;
    const spinCount = countSpins(snap);

    if (result.committed && snap?.spinsByGiver?.[giverKey]) {
      return {
        status: "claimed",
        record: snap.spinsByGiver[giverKey],
        spinCount,
      };
    }

    if (ipKey && snap?.lockedIps?.[ipKey]) {
      return {
        status: "ip_locked",
        record: snap.lockedIps[ipKey],
        spinCount,
      };
    }

    if (snap?.spinsByGiver?.[giverKey]) {
      return {
        status: "giver_already_spun",
        giver,
        spinCount,
      };
    }

    if (spinCount >= PARTICIPANTS.length) {
      return { status: "all_taken", spinCount };
    }

    return {
      status: "error",
      message: "Could not complete spin. Please try again.",
    };
  } catch (error) {
    if (isPermissionError(error)) {
      return {
        status: "error",
        message:
          "Firebase database rules are blocking writes to secretSantaWheel. Update your Realtime Database Rules to allow read/write on secretSantaWheel.",
      };
    }
    return {
      status: "error",
      message: "Could not reach Firebase to lock your spin. Check your connection and try again.",
    };
  }
}
