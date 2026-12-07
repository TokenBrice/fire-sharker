// Fire Sharker v0.6 — IndexedDB persistence for the parsed classic Fire Shark ROM campaign.
//
// DB `fire-sharker-rom-v1`, object store `campaigns`, key `fire-shark-classic`. A module-level
// in-memory slot takes over whenever IndexedDB is unavailable (bare Node, private browsing,
// blocked open) so a one-time import keeps working for the rest of the session.
import type { ParsedFireSharkRom } from '../content/romImport/fireSharkRomParser';

export const ROM_CAMPAIGN_DB_NAME = 'fire-sharker-rom-v1';
export const ROM_CAMPAIGN_DB_VERSION = 1;
export const ROM_CAMPAIGN_STORE_NAME = 'campaigns';
export const CLASSIC_ROM_CAMPAIGN_KEY = 'fire-shark-classic';

let memoryCampaign: ParsedFireSharkRom | null = null;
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
    request.onsuccess = () => resolve(request.result);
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

/** Persists the parsed ROM (structured-cloned, including every `Uint8Array` tile grid). */
export async function saveClassicRomData(rom: ParsedFireSharkRom): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryCampaign = rom;
    return;
  }
  try {
    await runStoreRequest(db, 'readwrite', (store) => store.put(rom, CLASSIC_ROM_CAMPAIGN_KEY));
  } catch {
    memoryCampaign = rom;
  }
}

export async function loadClassicRomData(): Promise<ParsedFireSharkRom | null> {
  const db = await openDb();
  if (!db) return memoryCampaign;
  try {
    const stored = await runStoreRequest(db, 'readonly', (store) => store.get(CLASSIC_ROM_CAMPAIGN_KEY));
    return stored === undefined ? null : (stored as ParsedFireSharkRom);
  } catch {
    return memoryCampaign;
  }
}

export async function clearClassicRomData(): Promise<void> {
  memoryCampaign = null;
  const db = await openDb();
  if (!db) return;
  try {
    await runStoreRequest(db, 'readwrite', (store) => store.delete(CLASSIC_ROM_CAMPAIGN_KEY));
  } catch {
    // Memory slot above is already cleared.
  }
}

export function hasClassicRomData(): Promise<boolean> {
  return loadClassicRomData().then((rom) => rom !== null);
}
