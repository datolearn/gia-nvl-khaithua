import type { CartonRates } from './cartonRates';
import type { PriceCategory, PriceDocument, PriceItem, PriceNote, PriceVersion, Profile } from '@/types';

const DB_NAME = 'gia_nvl_khaithua_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
// Keep offline data usable for up to 30 days between syncs.
// Note: As soon as the device comes back online, the app verifies `profiles.is_active`
// and immediately wipes this cache if the account was locked by Admin.
const MAX_OFFLINE_DAYS = 30;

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
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(snapshot, 'snapshot');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadOfflineSnapshot(expectedUserId?: string): Promise<CachedAppSnapshot | null> {
  try {
    const db = await openDB();
    const snapshot = await new Promise<CachedAppSnapshot | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get('snapshot');
      req.onsuccess = () => resolve(req.result as CachedAppSnapshot | undefined);
      req.onerror = () => reject(req.error);
    });

    if (!snapshot) return null;

    const ageMs = Date.now() - new Date(snapshot.lastSyncedAt).getTime();
    if (ageMs > MAX_OFFLINE_DAYS * 24 * 60 * 60 * 1000) {
      await clearOfflineSnapshot();
      return null;
    }

    if (expectedUserId && snapshot.userId !== expectedUserId) {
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
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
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
