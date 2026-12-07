// Fire Sharker v0.6 — IndexedDB persistence for the parsed classic Fire Shark ROM campaign.
//
// DB `fire-sharker-rom-v1`, object store `campaigns`, key `fire-shark-classic`. A module-level
// in-memory slot takes over whenever IndexedDB is unavailable (bare Node, private browsing,
// blocked open) or a durable write/delete fails, and then stays authoritative for the rest of the
// session so reads never fall back to a stale (or resurrected) IndexedDB campaign.
import type { ParsedFireSharkRom } from '../content/romImport/fireSharkRomParser';

export const ROM_CAMPAIGN_DB_NAME = 'fire-sharker-rom-v1';
export const ROM_CAMPAIGN_DB_VERSION = 1;
export const ROM_CAMPAIGN_STORE_NAME = 'campaigns';
export const CLASSIC_ROM_CAMPAIGN_KEY = 'fire-shark-classic';
/** Parser schema this store accepts; anything else is treated as a stale cache. */
const ROM_CAMPAIGN_SCHEMA_VERSION = 1;

let memoryCampaign: ParsedFireSharkRom | null = null;
let memoryAuthoritative = false;
let memoryCleared = false;
let dbPromise: Promise<IDBDatabase | null> | null = null;

/** Resolves `null` when IndexedDB is missing or cannot be opened (caller uses the memory slot). */
function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(ROM_CAMPAIGN_DB_NAME, ROM_CAMPAIGN_DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ROM_CAMPAIGN_STORE_NAME)) db.createObjectStore(ROM_CAMPAIGN_STORE_NAME);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return dbPromise;
}

/** Runs one store request and resolves only after the transaction durably completes. */
function runStoreRequest<T>(db: IDBDatabase, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(ROM_CAMPAIGN_STORE_NAME, mode);
    const request = operation(tx.objectStore(ROM_CAMPAIGN_STORE_NAME));
    let result: T | undefined = undefined;
    request.onsuccess = () => {
      result = request.result;
    };
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/** Structural + schema check: stale or corrupt cached campaigns resolve as `null`, never as data. */
function isStoredCampaign(value: unknown): value is ParsedFireSharkRom {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<ParsedFireSharkRom>;
  return (
    candidate.schemaVersion === ROM_CAMPAIGN_SCHEMA_VERSION &&
    typeof candidate.romHash === 'string' &&
    typeof candidate.romTitle === 'string' &&
    Array.isArray(candidate.biomeTriggers) &&
    Array.isArray(candidate.enemyClasses) &&
    Array.isArray(candidate.splines) &&
    Array.isArray(candidate.spawns) &&
    Array.isArray(candidate.stages) &&
    candidate.stages.length > 0 &&
    candidate.stages.every((stage) => typeof stage === 'object' && stage !== null && stage.tiles instanceof Uint8Array)
  );
}

/** Persists the parsed ROM (structured-cloned, including every `Uint8Array` tile grid). */
export async function saveClassicRomData(rom: ParsedFireSharkRom): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryCampaign = rom;
    memoryAuthoritative = true;
    memoryCleared = false;
    return;
  }
  try {
    await runStoreRequest(db, 'readwrite', (store) => store.put(rom, CLASSIC_ROM_CAMPAIGN_KEY));
    memoryCampaign = null;
    memoryAuthoritative = false;
    memoryCleared = false;
  } catch {
    // Durable write failed: the session copy becomes authoritative so later reads never fall back
    // to a stale (or absent) IndexedDB campaign.
    memoryCampaign = rom;
    memoryAuthoritative = true;
    memoryCleared = false;
  }
}

export async function loadClassicRomData(): Promise<ParsedFireSharkRom | null> {
  if (memoryAuthoritative) return memoryCleared ? null : memoryCampaign;
  const db = await openDb();
  if (!db) return memoryCampaign;
  try {
    const stored = await runStoreRequest(db, 'readonly', (store) => store.get(CLASSIC_ROM_CAMPAIGN_KEY));
    if (stored === undefined || stored === null) return null;
    return isStoredCampaign(stored) ? stored : null;
  } catch {
    return memoryCampaign;
  }
}

export async function clearClassicRomData(): Promise<void> {
  memoryCampaign = null;
  memoryAuthoritative = true;
  memoryCleared = true;
  const db = await openDb();
  if (!db) return;
  try {
    await runStoreRequest(db, 'readwrite', (store) => store.delete(CLASSIC_ROM_CAMPAIGN_KEY));
  } catch (error) {
    // The in-memory tombstone above stays authoritative for the rest of the session; rethrow so the
    // caller knows the durable IndexedDB deletion failed and may need a retry.
    throw error instanceof Error ? error : new Error('IndexedDB delete failed');
  }
}

export function hasClassicRomData(): Promise<boolean> {
  return loadClassicRomData().then((rom) => rom !== null);
}
