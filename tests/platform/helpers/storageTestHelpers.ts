/** Raw IndexedDB seeding / inspection and the desktop file-store mock shared by the storage V4 suites. */
import type { V4UpgradeNoticeKind } from '../../../src/content/saveTypes';
import {
  LEGACY_SQUADRON_BACKUP_V1_KEY,
  LEGACY_SQUADRON_BACKUP_V2_KEY,
  LEGACY_SQUADRON_SAVE_KEY,
  PROFILE_DB_NAME,
  PROFILE_STORE_NAME,
  PROFILE_V4_CORRUPT_KEY,
  PROFILE_V4_KEY,
  RUN_CHECKPOINT_KEY,
  type StorageV4Service,
} from '../../../src/platform/storageV4';
import { TauriStoreCommands, type TauriCoreBridge } from '../../../src/platform/tauriBridge';

export function noticeKinds(storage: StorageV4Service): V4UpgradeNoticeKind[] {
  return storage.upgradeNotices.map((n) => n.kind);
}

export async function deleteDb(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(PROFILE_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error(`deleteDatabase(${PROFILE_DB_NAME}) blocked by an open connection`));
  });
}

export async function seedIndexedDb(version: number, entries: Readonly<Record<string, unknown>>): Promise<void> {
  await deleteDb();
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(PROFILE_DB_NAME, version);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(PROFILE_STORE_NAME)) req.result.createObjectStore(PROFILE_STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PROFILE_STORE_NAME, 'readwrite');
    const store = tx.objectStore(PROFILE_STORE_NAME);
    for (const [k, v] of Object.entries(entries)) store.put(v, k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

const RAW_KEYS = [PROFILE_V4_KEY, PROFILE_V4_CORRUPT_KEY, RUN_CHECKPOINT_KEY, LEGACY_SQUADRON_SAVE_KEY, LEGACY_SQUADRON_BACKUP_V1_KEY, LEGACY_SQUADRON_BACKUP_V2_KEY] as const;

export async function readRawIndexedDb(version?: number): Promise<{ version: number; records: Record<string, unknown> }> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = version === undefined ? indexedDB.open(PROFILE_DB_NAME) : indexedDB.open(PROFILE_DB_NAME, version);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const records: Record<string, unknown> = {};
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PROFILE_STORE_NAME, 'readonly');
    const store = tx.objectStore(PROFILE_STORE_NAME);
    for (const key of RAW_KEYS) {
      const r = store.get(key);
      r.onsuccess = () => {
        if (r.result !== undefined) records[key] = r.result;
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const openedVersion = db.version;
  db.close();
  return { version: openedVersion, records };
}

/** In-memory stand-in for `src-tauri/src/storage.rs` (atomic replace, optional write failure). */
export class MockFileStore {
  primary: string | null = null;
  failNextWrite = false;
  writeCount = 0;

  readonly bridge: TauriCoreBridge = {
    invoke: async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
      if (cmd === TauriStoreCommands.read) return this.primary as T;
      if (cmd === TauriStoreCommands.writeAtomic) {
        if (this.failNextWrite) {
          this.failNextWrite = false;
          throw new Error('simulated disk full');
        }
        this.primary = String(args?.payload ?? '');
        this.writeCount += 1;
        return undefined as T;
      }
      throw new Error(`unexpected command: ${cmd}`);
    },
  };

  envelope(): Record<string, unknown> {
    return JSON.parse(this.primary ?? 'null') as Record<string, unknown>;
  }
}

let opened: StorageV4Service[] = [];

/** Close `adapter` in the next `cleanup()`. */
export function track<T extends StorageV4Service>(adapter: T): T {
  opened.push(adapter);
  return adapter;
}

/** Close every tracked adapter and wipe the profile database. */
export async function cleanup(): Promise<void> {
  for (const a of opened) a.close();
  opened = [];
  await deleteDb();
}
