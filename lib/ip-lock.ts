"use client";

export type SpinLockRecord = {
  giver: string;
  recipient: string;
  recipientIndex: number;
  ip: string | null;
  spunAt: number;
};

const STORAGE_DEVICE_KEY = "santa_wheel_lock_v3";
const STORAGE_IPS_KEY = "santa_wheel_locked_ips_v3";
const COOKIE_KEY = "santa_wheel_lock_v3";
const IDB_NAME = "SantaWheelLockDB_v3";
const IDB_STORE = "locks";

const LEGACY_KEYS = [
  "santa_wheel_lock_v1",
  "santa_wheel_locked_ips_v1",
  "santa_wheel_lock_v2",
  "santa_wheel_locked_ips_v2",
];
const LEGACY_COOKIES = ["santa_wheel_lock_v1", "santa_wheel_lock_v2"];
const LEGACY_IDB_NAMES = ["SantaWheelLockDB", "SantaWheelLockDB_v2"];

let legacyCleared = false;

function clearLegacyLocks(): void {
  if (legacyCleared || typeof window === "undefined") return;
  legacyCleared = true;
  try {
    for (const key of LEGACY_KEYS) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors.
  }
  try {
    for (const cookieName of LEGACY_COOKIES) {
      document.cookie = `${cookieName}=; max-age=0; path=/; SameSite=Lax`;
    }
  } catch {
    // Ignore cookie errors.
  }
  try {
    if ("indexedDB" in window) {
      for (const dbName of LEGACY_IDB_NAMES) {
        window.indexedDB.deleteDatabase(dbName);
      }
    }
  } catch {
    // Ignore IndexedDB errors.
  }
}

function isValidRecord(value: unknown): value is SpinLockRecord {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.giver === "string" &&
    candidate.giver.length > 0 &&
    typeof candidate.recipient === "string" &&
    candidate.recipient.length > 0 &&
    typeof candidate.recipientIndex === "number" &&
    Number.isInteger(candidate.recipientIndex) &&
    candidate.recipientIndex >= 0 &&
    (candidate.ip === null || typeof candidate.ip === "string") &&
    typeof candidate.spunAt === "number"
  );
}

async function fetchIpFromEndpoint(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { ip?: unknown };
    if (typeof data.ip === "string" && data.ip.trim().length > 0) {
      return data.ip.trim();
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Best-effort lookup of the visitor's public IP via ipify. */
export async function fetchPublicIp(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const ipv4 = await fetchIpFromEndpoint("https://api.ipify.org?format=json");
  if (ipv4) return ipv4;
  return fetchIpFromEndpoint("https://api64.ipify.org?format=json");
}

function readLocalStorageLock(currentIp: string | null): SpinLockRecord | null {
  try {
    const rawDevice = window.localStorage.getItem(STORAGE_DEVICE_KEY);
    if (rawDevice) {
      const parsed: unknown = JSON.parse(rawDevice);
      if (isValidRecord(parsed)) return parsed;
    }
    if (currentIp) {
      const rawMap = window.localStorage.getItem(STORAGE_IPS_KEY);
      if (rawMap) {
        const parsedMap = JSON.parse(rawMap) as Record<string, unknown>;
        const byIp = parsedMap?.[currentIp];
        if (isValidRecord(byIp)) return byIp;
      }
    }
  } catch {
    // Ignore storage access errors in restricted modes.
  }
  return null;
}

function writeLocalStorageLock(record: SpinLockRecord): void {
  try {
    window.localStorage.setItem(STORAGE_DEVICE_KEY, JSON.stringify(record));
    if (record.ip) {
      const rawMap = window.localStorage.getItem(STORAGE_IPS_KEY);
      const map: Record<string, SpinLockRecord> =
        rawMap ? (JSON.parse(rawMap) as Record<string, SpinLockRecord>) : {};
      map[record.ip] = record;
      window.localStorage.setItem(STORAGE_IPS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage access errors.
  }
}

function readCookieLock(): SpinLockRecord | null {
  try {
    const cookies = document.cookie ? document.cookie.split(";") : [];
    for (const entry of cookies) {
      const idx = entry.indexOf("=");
      if (idx === -1) continue;
      const name = entry.slice(0, idx).trim();
      if (name !== COOKIE_KEY) continue;
      const raw = decodeURIComponent(entry.slice(idx + 1).trim());
      const parsed: unknown = JSON.parse(raw);
      if (isValidRecord(parsed)) return parsed;
    }
  } catch {
    // Ignore malformed cookies.
  }
  return null;
}

function writeCookieLock(record: SpinLockRecord): void {
  try {
    const encoded = encodeURIComponent(JSON.stringify(record));
    document.cookie = `${COOKIE_KEY}=${encoded}; max-age=31536000; path=/; SameSite=Lax`;
  } catch {
    // Ignore cookie errors.
  }
}

function openLockDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(IDB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIdbKey(db: IDBDatabase, key: string): Promise<SpinLockRecord | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(isValidRecord(req.result) ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeIdbKey(db: IDBDatabase, key: string, record: SpinLockRecord): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(record, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function readIdbLock(currentIp: string | null): Promise<SpinLockRecord | null> {
  const db = await openLockDb();
  if (!db) return null;
  try {
    const deviceRecord = await readIdbKey(db, "device");
    if (deviceRecord) return deviceRecord;
    if (currentIp) {
      const ipRecord = await readIdbKey(db, `ip:${currentIp}`);
      if (ipRecord) return ipRecord;
    }
    return null;
  } finally {
    db.close();
  }
}

async function writeIdbLock(record: SpinLockRecord): Promise<void> {
  const db = await openLockDb();
  if (!db) return;
  try {
    await writeIdbKey(db, "device", record);
    if (record.ip) {
      await writeIdbKey(db, `ip:${record.ip}`, record);
    }
  } finally {
    db.close();
  }
}

/** Read any existing spin lock across localStorage, IndexedDB, and cookies, healing missing layers. */
export async function readSpinLock(currentIp: string | null): Promise<SpinLockRecord | null> {
  if (typeof window === "undefined") return null;
  clearLegacyLocks();

  const found =
    readLocalStorageLock(currentIp) ??
    (await readIdbLock(currentIp)) ??
    readCookieLock();

  if (found) {
    const healed: SpinLockRecord =
      currentIp && !found.ip ? { ...found, ip: currentIp } : found;
    await writeSpinLock(healed);
    return healed;
  }
  return null;
}

/** Persist a spin lock across localStorage, IndexedDB, and cookies. */
export async function writeSpinLock(record: SpinLockRecord): Promise<void> {
  if (typeof window === "undefined") return;
  writeLocalStorageLock(record);
  writeCookieLock(record);
  await writeIdbLock(record);
}

/** Clear all active v3 local spin locks across localStorage, cookies, and IndexedDB. */
export async function clearSpinLock(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_DEVICE_KEY);
    window.localStorage.removeItem(STORAGE_IPS_KEY);
  } catch {
    // Ignore storage access errors.
  }
  try {
    document.cookie = `${COOKIE_KEY}=; max-age=0; path=/; SameSite=Lax`;
  } catch {
    // Ignore cookie errors.
  }
  const db = await openLockDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } finally {
    db.close();
  }
}
