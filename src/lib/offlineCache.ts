import type { CartonRates } from './cartonRates';
import type { PriceCategory, PriceDocument, PriceItem, PriceNote, PriceVersion, Profile } from '@/types';

const DB_NAME = 'gia_nvl_khaithua_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
// Keep offline data usable for up to 30 days between syncs.
// Note: As soon as the device comes back online, the app verifies `profiles.is_active`
// and immediately wipes this cache if the account was locked by Admin.
export const MAX_OFFLINE_DAYS = 30;

export interface CachedAppSnapshot {
  userId: string;
  profile: Profile;
  lastSyncedAt: string;
  categories: PriceCategory[];
  versions: PriceVersion[];
  itemsByVersion: Record<string, PriceItem[]>;
  notesByVersion: Record<string, PriceNote[]>;
  documents: PriceDocument[];
  /** Missing in snapshots written before v1.0.21 */
  cartonRates?: CartonRates | null;
}

/** Pure validity check so offline expiration & user-mismatch rules can be unit-tested. */
export function isSnapshotValid(
  snapshot: Pick<CachedAppSnapshot, 'userId' | 'lastSyncedAt'> | null | undefined,
  expectedUserId?: string,
  nowMs: number = Date.now()
): boolean {
  if (!snapshot) return false;
  const syncedMs = new Date(snapshot.lastSyncedAt).getTime();
  if (!Number.isFinite(syncedMs)) return false;
  const ageMs = nowMs - syncedMs;
  if (ageMs > MAX_OFFLINE_DAYS * 24 * 60 * 60 * 1000) return false;
  if (expectedUserId && snapshot.userId !== expectedUserId) return false;
  return true;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveOfflineSnapshot(snapshot: CachedAppSnapshot): Promise<void> {
  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(snapshot, 'snapshot');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Offline save aborted'));
    });
  } finally {
    db.close();
  }
}

export async function loadOfflineSnapshot(expectedUserId?: string): Promise<CachedAppSnapshot | null> {
  try {
    const db = await openDB();
    let snapshot: CachedAppSnapshot | undefined;
    try {
      snapshot = await new Promise<CachedAppSnapshot | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get('snapshot');
        req.onsuccess = () => resolve(req.result as CachedAppSnapshot | undefined);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }

    if (!snapshot) return null;

    if (!isSnapshotValid(snapshot, expectedUserId)) {
      await clearOfflineSnapshot();
      return null;
    }

    return snapshot;
  } catch {
    return null;
  }
}

export async function clearOfflineSnapshot(): Promise<void> {
  try {
    const db = await openDB();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('Offline clear aborted'));
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore cleanup errors
  }
}

/**
 * Check if cached snapshot already contains the exact active versions
 * returned by the server (allows fast delta-only downloads on refresh!).
 */
export function getVersionSignature(cats: PriceCategory[]): string {
  return cats
    .map((c) => `${c.code}:${c.active_version_id ?? ''}`)
    .sort()
    .join('|');
}
