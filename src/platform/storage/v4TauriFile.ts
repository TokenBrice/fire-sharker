// Fire Sharker — Storage V4 desktop file store: the envelope-format-4 codec and the transactional
// `FileTxStoreV4` over the native read / atomic-write bridge. `TauriFileStorageV4` lives in
// `../storageV4` next to its adapter base, so this module never imports it.
import { PROFILE_SAVE_SCHEMA_VERSION } from '@content/saveTypes';
import type { V4UpgradeNotice } from '@content/saveTypes';
import { TauriStoreCommands, type TauriCoreBridge } from '../tauriBridge';
import {
  LEGACY_SQUADRON_BACKUP_V1_KEY,
  LEGACY_SQUADRON_BACKUP_V2_KEY,
  LEGACY_SQUADRON_SAVE_KEY,
  NewerBuildDetectedError,
  PROFILE_V4_CORRUPT_KEY,
  PROFILE_V4_KEY,
  RUN_CHECKPOINT_KEY,
  SAVE_EXPORT_FORMAT_V4,
  contentMismatchCheckpointRetireNotice,
  decodeCheckpointV4,
  errorDetail,
  isPriorSimCheckpoint,
  isRecord,
  nowIso,
  planProfileUpgradeV4,
} from './v4Codec';

/** On-disk desktop envelope version written by this build (`{ formatVersion: 4, profile, checkpoint, squadron, backupV1, backupV2, profileCorrupt? }`). */
export const FILE_STORE_FORMAT_VERSION_V4 = 4;
/** Legacy desktop envelope versions (`{ formatVersion: 2 | 3, squadron, checkpoint, backupV1, backupV2? }`) this build upgrades in place. */
export const FILE_STORE_FORMAT_VERSIONS_LEGACY: readonly number[] = [2, 3];

export type FileStoreErrorReasonV4 = 'load' | 'upgrade' | 'write';

/** Raised for an unreadable or corrupt store, a failed one-shot upgrade, or a rejected commit write. */
export class FileStoreErrorV4 extends Error {
  constructor(
    message: string,
    readonly reason: FileStoreErrorReasonV4,
  ) {
    super(message);
    this.name = 'FileStoreErrorV4';
  }
}

/* ------------------------------------------------------------------ */
/* Transactional record store contract (shared by every backend)       */
/* ------------------------------------------------------------------ */

export type TxMode = 'readonly' | 'readwrite';

export interface TxHandle {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface TxStore {
  /** Runs `body` inside one transaction and resolves only once that transaction commits. */
  transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T>;
  close(): void;
}

/* ------------------------------------------------------------------ */
/* Desktop file store (envelope format 4)                              */
/* ------------------------------------------------------------------ */

/** Persistence port behind `FileTxStoreV4`: the native `fs_store_read` / `fs_store_write_atomic` commands as plain async methods. */
export interface FileStoreBridgeV4 {
  /** Raw store document, or `null` when no store exists yet. Rejects when the store is unreadable. */
  readStore(): Promise<string | null>;
  /** Atomically replaces the store document; rejects without touching the primary on I/O failure. */
  writeStoreAtomic(payload: string): Promise<void>;
}

type FileRecords = Map<string, unknown>;

export function tauriFileStoreBridgeV4(core: TauriCoreBridge): FileStoreBridgeV4 {
  return {
    readStore: () => core.invoke<string | null>(TauriStoreCommands.read),
    writeStoreAtomic: (payload) => core.invoke<void>(TauriStoreCommands.writeAtomic, { payload }),
  };
}

function present(v: unknown): unknown {
  return v === null ? undefined : v;
}

/** Legacy records are serialized exactly as parsed (same key order), so `JSON.stringify` reproduces them byte-for-byte. */
function serializeFileStoreV4(records: FileRecords): string {
  return JSON.stringify({
    formatVersion: FILE_STORE_FORMAT_VERSION_V4,
    profile: records.get(PROFILE_V4_KEY) ?? null,
    checkpoint: records.get(RUN_CHECKPOINT_KEY) ?? null,
    squadron: records.get(LEGACY_SQUADRON_SAVE_KEY) ?? null,
    backupV1: records.get(LEGACY_SQUADRON_BACKUP_V1_KEY) ?? null,
    backupV2: records.get(LEGACY_SQUADRON_BACKUP_V2_KEY) ?? null,
    // Omitted by `JSON.stringify` unless a damaged profile was archived.
    profileCorrupt: records.get(PROFILE_V4_CORRUPT_KEY),
  });
}

interface DecodedFileStoreV4 {
  readonly records: FileRecords;
  readonly notices: readonly V4UpgradeNotice[];
  readonly retiredLegacyCheckpoint: boolean;
  /** The document is not a canonical v4 envelope (legacy format / raw save / migrated records) and is rewritten on load. */
  readonly needsRewrite: boolean;
}

/**
 * Decodes the on-disk document into v4 records. `null` is a fresh store. Format-2/3 envelopes,
 * raw V1–V4 saves and export envelopes are upgraded in place: the legacy `squadron` / `backupV1` /
 * `backupV2` records are kept verbatim as read-only archives, `'profile_v4'` is derived from them,
 * and a non-V4 checkpoint is retired. Validation happens BEFORE anything is written, so a newer
 * build's document (`NewerBuildDetectedError`) or a corrupt one (`FileStoreErrorV4`) leaves the file untouched.
 */
function decodeFileStoreV4(raw: string | null): DecodedFileStoreV4 {
  const records: FileRecords = new Map();
  if (raw === null) return { records, notices: [], retiredLegacyCheckpoint: false, needsRewrite: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new FileStoreErrorV4(`Save store is corrupt (unparseable JSON): ${errorDetail(err)}`, 'load');
  }
  if (!isRecord(parsed)) throw new FileStoreErrorV4('Save store is corrupt: not a JSON object', 'load');

  let profile: unknown = undefined;
  let legacy: unknown = undefined;
  let checkpoint: unknown = undefined;
  let needsRewrite = true;
  let envelopeIsV4 = false;

  /** Routes a bare save record (or an export envelope's `save`) by its schema version. */
  const routeSaveRecord = (doc: unknown): void => {
    if (!isRecord(doc)) throw new FileStoreErrorV4('Save store is corrupt: not a save record', 'load');
    const version = doc.schemaVersion;
    if (typeof version === 'number' && Number.isInteger(version) && version > PROFILE_SAVE_SCHEMA_VERSION) {
      throw new NewerBuildDetectedError(`save schemaVersion ${version}`, version);
    }
    if (version === PROFILE_SAVE_SCHEMA_VERSION) {
      profile = doc;
      return;
    }
    if (version === 1 || version === 2 || version === 3) {
      legacy = doc;
      return;
    }
    throw new FileStoreErrorV4(`Save store squadron schema version ${String(version)} is not supported`, 'load');
  };

  if (parsed.formatVersion !== undefined) {
    if (typeof parsed.formatVersion === 'number' && Number.isInteger(parsed.formatVersion) && parsed.formatVersion > FILE_STORE_FORMAT_VERSION_V4) {
      throw new NewerBuildDetectedError(`store format version ${parsed.formatVersion}`, parsed.formatVersion);
    }
    if (parsed.formatVersion !== FILE_STORE_FORMAT_VERSION_V4 && !FILE_STORE_FORMAT_VERSIONS_LEGACY.includes(parsed.formatVersion as number)) {
      throw new FileStoreErrorV4(`Save store format version ${String(parsed.formatVersion)} is not supported`, 'load');
    }
    if (!('profile' in parsed) && !('squadron' in parsed) && !('checkpoint' in parsed)) {
      throw new FileStoreErrorV4('Save store is corrupt: envelope without records', 'load');
    }
    profile = present(parsed.profile);
    legacy = present(parsed.squadron);
    checkpoint = present(parsed.checkpoint);
    const backupV1 = present(parsed.backupV1);
    const backupV2 = present(parsed.backupV2);
    const profileCorrupt = present(parsed.profileCorrupt);
    if (backupV1 !== undefined) records.set(LEGACY_SQUADRON_BACKUP_V1_KEY, backupV1);
    if (backupV2 !== undefined) records.set(LEGACY_SQUADRON_BACKUP_V2_KEY, backupV2);
    if (profileCorrupt !== undefined) records.set(PROFILE_V4_CORRUPT_KEY, profileCorrupt);
    envelopeIsV4 = parsed.formatVersion === FILE_STORE_FORMAT_VERSION_V4;
    needsRewrite = !envelopeIsV4;
  } else if (parsed.format === SAVE_EXPORT_FORMAT_V4) {
    routeSaveRecord(parsed.save);
  } else {
    routeSaveRecord(parsed);
  }

  // Validate/upgrade the profile BEFORE touching any checkpoint so a newer build's store aborts untouched.
  const plan = planProfileUpgradeV4(legacy, profile, nowIso());
  if (plan.kind === 'newer_build') throw new NewerBuildDetectedError(plan.detail, plan.futureVersion);
  const notices: V4UpgradeNotice[] = [...plan.notices];
  if (plan.profile !== null) records.set(PROFILE_V4_KEY, plan.profile);
  if (plan.corruptProfile !== undefined) records.set(PROFILE_V4_CORRUPT_KEY, plan.corruptProfile);
  if (plan.migrated) needsRewrite = true;
  // The raw legacy record is the archive: stored verbatim, never normalized.
  if (legacy !== undefined) records.set(LEGACY_SQUADRON_SAVE_KEY, legacy);

  let retiredLegacyCheckpoint = false;
  if (checkpoint !== undefined) {
    const decoded = decodeCheckpointV4(checkpoint);
    // While upgrading (format 2/3 or a raw legacy document) every non-V4 record is retired, exactly like
    // the IndexedDB versionchange upgrade. An already-v4 envelope only retires legacy V1–V3 records here;
    // stale/corrupt V4 records are left for `loadCheckpoint`, which tombstones their owner.
    const retireAtOpen = decoded.kind === 'retire' && (!envelopeIsV4 || decoded.reason === 'legacy');
    if (retireAtOpen) {
      needsRewrite = true;
      if (decoded.reason === 'legacy') {
        retiredLegacyCheckpoint = true;
        notices.push({
          kind: 'retired_legacy_checkpoint',
          detail: `run_checkpoint schemaVersion ${String(decoded.schemaVersion)} retired on the v0.7 upgrade`,
        });
      } else if (decoded.reason === 'stale' && isPriorSimCheckpoint(checkpoint)) {
        notices.push(contentMismatchCheckpointRetireNotice());
      }
    } else {
      // 'valid', 'future' and not-yet-inspected V4 records are kept exactly as found.
      records.set(RUN_CHECKPOINT_KEY, checkpoint);
    }
  }

  return { records, notices, retiredLegacyCheckpoint, needsRewrite };
}

/**
 * `TxStore` over one JSON document. Transactions are serialized through a promise queue and run
 * against a copied candidate; the candidate is published only after `writeStoreAtomic` acknowledges,
 * so a rejected write (or a throwing callback) leaves both the in-memory state and the stored
 * document at the last commit.
 */
export class FileTxStoreV4 implements TxStore {
  private tail: Promise<unknown> = Promise.resolve();
  private records: FileRecords | null = null;
  private committedJson: string | null = null;
  private retiredLegacyCheckpoint = false;
  private readonly notices: V4UpgradeNotice[] = [];
  private closed = false;

  constructor(
    private readonly bridge: FileStoreBridgeV4,
    private readonly onUpgradeHook?: () => void,
  ) {}

  /** Loads (and upgrades) the document before any transaction; rejects without publishing on failure. */
  open(): Promise<{ readonly notices: readonly V4UpgradeNotice[]; readonly retiredLegacyCheckpoint: boolean }> {
    const run = this.tail.then(async () => {
      if (this.closed) throw new Error('Storage adapter is closed');
      await this.ensureLoaded();
      return { notices: [...this.notices], retiredLegacyCheckpoint: this.retiredLegacyCheckpoint };
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    const run = this.tail.then(async () => {
      if (this.closed) throw new Error('Storage adapter is closed');
      const committed = await this.ensureLoaded();
      // A shallow copy isolates the candidate: `get` / `put` clone every value, so records are never mutated in place.
      const candidate: FileRecords = new Map(committed);
      let active = true;
      const assertUsable = (write: boolean): void => {
        if (!active) throw new Error('Storage transaction handle used after its transaction settled');
        if (write && mode === 'readonly') throw new Error('Storage transaction is readonly');
      };
      const handle: TxHandle = {
        get: async (key) => {
          assertUsable(false);
          const v = candidate.get(key);
          return v === undefined ? undefined : structuredClone(v);
        },
        put: async (key, val) => {
          assertUsable(true);
          candidate.set(key, structuredClone(val));
        },
        delete: async (key) => {
          assertUsable(true);
          candidate.delete(key);
        },
      };
      let value: T;
      try {
        value = await body(handle);
      } finally {
        // The candidate may become the committed records, so an escaped handle must never reach it again.
        active = false;
      }
      if (mode === 'readwrite') {
        const json = serializeFileStoreV4(candidate);
        // An unchanged candidate (e.g. a refused mutation) needs no disk round-trip.
        if (json !== this.committedJson) {
          try {
            await this.bridge.writeStoreAtomic(json);
          } catch (err) {
            throw new FileStoreErrorV4(`Save store write failed: ${errorDetail(err)}`, 'write');
          }
          this.committedJson = json;
        }
        this.records = candidate;
      }
      return value;
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  close(): void {
    this.closed = true;
  }

  /** Must run inside the queue: nothing is published until the native side acknowledged. */
  private async ensureLoaded(): Promise<FileRecords> {
    if (this.records !== null) return this.records;
    let raw: string | null;
    try {
      raw = await this.bridge.readStore();
    } catch (err) {
      throw new FileStoreErrorV4(`Save store could not be read: ${errorDetail(err)}`, 'load');
    }
    const decoded = decodeFileStoreV4(raw);
    const records = decoded.records;
    const json = serializeFileStoreV4(records);
    if (decoded.needsRewrite) {
      try {
        this.onUpgradeHook?.();
        await this.bridge.writeStoreAtomic(json);
      } catch (err) {
        if (err instanceof NewerBuildDetectedError) throw err;
        throw new FileStoreErrorV4(`Save store upgrade failed: ${errorDetail(err)}`, 'upgrade');
      }
    }
    this.records = records;
    this.committedJson = json;
    this.retiredLegacyCheckpoint = decoded.retiredLegacyCheckpoint;
    for (const n of decoded.notices) this.notices.push(n);
    return records;
  }
}
