// Fire Sharker v0.7 — Storage V4 (`ProfileSaveV4` + `RunCheckpointV4`), IMPLEMENTATION_PLAN_V0.7 §3.3.
//
// Single owner of the `'profile_v4'` record and the v0.7 `'run_checkpoint'` slot on both IndexedDB
// (DB v4) and the desktop `FileTxStore` (envelope format 4). Legacy V1–V3 records (`squadron_save`,
// `squadron_save_backup_v1`, `squadron_save_backup_v2`) are NEVER rewritten: they stay byte-identical
// as read-only archives while `'profile_v4'` is written alongside them.
//
// Layout (acyclic): `storage/v4Codec` (pure schema / codec) -> `storage/v4TauriFile` (desktop file
// store) -> this module (IndexedDB, lease, memory, adapters, factory), which re-exports the public API.
// `src-tauri/src/storage.rs` needs 0 edits — the v4 envelope is still one JSON object that is
// replaced atomically.
import { PROFILE_SAVE_SCHEMA_VERSION, RETIRED_LEGACY_CHECKPOINT_NOTICE_V4 } from '@content/saveTypes';
import type {
  HighScoreEntryV4,
  MaxThreatClearedByPlane,
  PracticeSnapshotsByPlane,
  ProfileSaveV4,
  ProfileStatsV4,
  V4UpgradeNotice,
  V4UpgradeNoticeKind,
} from '@content/saveTypes';
import { V07_RUN_CHECKPOINT_SCHEMA_VERSION } from '@content/v07SimTypes';
import type { PracticeBuildSnapshot } from '@content/v07SimTypes';
import {
  LEGACY_SQUADRON_SAVE_KEY,
  NewerBuildDetectedError,
  PROFILE_V4_CORRUPT_KEY,
  PROFILE_V4_KEY,
  RUN_CHECKPOINT_KEY,
  appendSettledRunIdV4,
  contentMismatchCheckpointRetireNotice,
  createDefaultProfileV4,
  decodeCheckpointV4,
  exportProfileJsonV4,
  extractProfileV4FromLegacy,
  futureCheckpointDetail,
  importProfileJsonV4,
  isPriorSimCheckpoint,
  isRecord,
  mergeProfilesV4,
  normalizeProfileV4,
  nowIso,
  planProfileUpgradeV4,
  recordPracticeBuildSnapshot,
  sameRunIdList,
  seedLegacyZeroThreatPlanesV4,
  settleRunIntoProfileV4,
} from './storage/v4Codec';
import type {
  DecodedCheckpointV4,
  RunCheckpointV4,
  RunSettlementV4,
} from './storage/v4Codec';
import {
  FileStoreErrorV4,
  FileTxStoreV4,
  tauriFileStoreBridgeV4,
} from './storage/v4TauriFile';
import type {
  TxHandle,
  TxMode,
  TxStore,
} from './storage/v4TauriFile';
import { getTauriBridge, type TauriCoreBridge } from './tauriBridge';

export { PROFILE_SAVE_SCHEMA_VERSION, RETIRED_LEGACY_CHECKPOINT_NOTICE_V4 };
export type {
  HighScoreEntryV4,
  MaxThreatClearedByPlane,
  PracticeSnapshotsByPlane,
  ProfileSaveV4,
  ProfileStatsV4,
  V4UpgradeNotice,
  V4UpgradeNoticeKind,
};
export {
  DISPLAY_SCALE_MODE_REV,
  LEGACY_ARCHIVE_KEYS,
  LEGACY_SQUADRON_BACKUP_V1_KEY,
  LEGACY_SQUADRON_BACKUP_V2_KEY,
  LEGACY_SQUADRON_SAVE_KEY,
  NewerBuildDetectedError,
  PROFILE_V4_CORRUPT_KEY,
  PROFILE_V4_KEY,
  RUN_CHECKPOINT_KEY,
  WRITER_BUILD_V4,
  createDefaultProfileV4,
  createDefaultSettingsV4,
  createDefaultThreatByPlane,
  decodeCheckpointV4,
  exportProfileJsonV4,
  extractProfileV4FromLegacy,
  importProfileJsonV4,
  insertHighScoreV4,
  mergeProfilesV4,
  migratePracticeSnapshotV4,
  migrateWeaponIdV4,
  normalizeHighScoresV4,
  normalizeProfileV4,
  practiceBuildSnapshotOf,
  recordPracticeBuildSnapshot,
  sanitizeSavedModulesV4,
  seedLegacyZeroThreatPlanesV4,
  settleRunIntoProfileV4,
} from './storage/v4Codec';
export type {
  DecodedCheckpointV4,
  ExtractProfileV4Result,
  ProfileSourceVersionV4,
  RunCheckpointV4,
  RunSettlementV4,
  SectorClearV4,
  SortieOutcomeV4,
} from './storage/v4Codec';
export {
  FILE_STORE_FORMAT_VERSIONS_LEGACY,
  FILE_STORE_FORMAT_VERSION_V4,
  FileStoreErrorV4,
} from './storage/v4TauriFile';
export type {
  FileStoreBridgeV4,
  FileStoreErrorReasonV4,
} from './storage/v4TauriFile';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/** Same IndexedDB database as every legacy build, so the DB v4 upgrade meets the V1–V3 records in place. */
export const PROFILE_DB_NAME = 'fire_sharker_db';
export const PROFILE_DB_VERSION = 4;
export const PROFILE_STORE_NAME = 'records';
/** Shared with the legacy adapters on purpose: every build arbitrates the same single `run_checkpoint` slot. */
export const TAB_LOCK_CHANNEL_V4 = 'fire_sharker_tab_lock';
const RUN_LEASE_KEY = 'run_checkpoint_lease';
const LEASE_MS = 60_000;

export const MEMORY_DURABILITY_WARNING_V4 =
  'Storage unavailable (private browsing) — progress will not persist after closing this tab.';

export const UPGRADE_FALLBACK_WARNING_V4 =
  'Save database upgrade to v0.7 failed — running in temporary memory mode so your existing save remains intact. Free disk space or close other tabs and reload to retry.';

export const FILE_STORE_CORRUPT_WARNING_V4 =
  'Save file could not be read — running in temporary memory mode so the damaged file remains untouched. Restore fire_sharker_store.json from a backup and restart to recover.';

export const FILE_STORE_UPGRADE_FALLBACK_WARNING_V4 =
  'Save file upgrade to v0.7 failed — running in temporary memory mode so your existing save file remains intact. Free disk space and restart to retry.';

/** Distinct from every corrupt/upgrade warning: the data is fine, it is simply newer than this build. */
export function newerBuildWarningV4(detail: string): string {
  return `Save data was written by a newer Fire Sharker build (${detail}) — your existing save is protected from changes. Update Fire Sharker to continue.`;
}

/** Player-facing text for a `corrupt_reset` notice; its `detail` is only a diagnostic. */
export const CORRUPT_RESET_NOTICE_V4 = 'Your save was damaged and has been reset. A backup copy was kept.';

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

class DatabaseUpgradeError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : 'IndexedDB v4 upgrade failed');
    this.name = 'DatabaseUpgradeError';
  }
}

/* ------------------------------------------------------------------ */
/* Transactional record store (IndexedDB and memory backends)          */
/* ------------------------------------------------------------------ */

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function isInvalidStateError(err: unknown): boolean {
  return (err instanceof Error || isRecord(err)) && err.name === 'InvalidStateError';
}

class IndexedDbTxStore implements TxStore {
  private closed = false;
  private reopening: Promise<IDBDatabase> | null = null;

  constructor(
    private db: IDBDatabase,
    private readonly reopen?: () => Promise<IDBDatabase>,
  ) {}

  async transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    if (this.closed) throw new DOMException('IndexedDB store is closed', 'InvalidStateError');
    try {
      return await this.runOnce(this.db, mode, body);
    } catch (err) {
      if (this.closed || this.reopen === undefined || !isInvalidStateError(err)) throw err;
      const freshDb = await this.reopenOnce();
      if (this.closed) throw new DOMException('IndexedDB store is closed', 'InvalidStateError');
      return await this.runOnce(freshDb, mode, body);
    }
  }

  private async reopenOnce(): Promise<IDBDatabase> {
    if (this.reopening !== null) return this.reopening;
    const reopenFn = this.reopen!;
    const pending = reopenFn()
      .then((freshDb) => {
        if (this.closed) {
          freshDb.close();
          throw new DOMException('IndexedDB store is closed', 'InvalidStateError');
        }
        try {
          this.db.close();
        } catch {
          // already closed
        }
        this.db = freshDb;
        return freshDb;
      })
      .finally(() => {
        if (this.reopening === pending) this.reopening = null;
      });
    this.reopening = pending;
    return pending;
  }

  private runOnce<T>(db: IDBDatabase, mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = db.transaction(PROFILE_STORE_NAME, mode);
      } catch (err) {
        reject(err);
        return;
      }
      let settled = false;
      let bodyDone = false;
      let bodyFailed = false;
      let bodyError: unknown = null;
      let value: T | undefined = undefined;
      let completed = false;
      const settle = (): void => {
        if (settled) return;
        if (bodyFailed) {
          settled = true;
          reject(bodyError);
        } else if (bodyDone) {
          // Resolution requires the body to have finished AND `oncomplete` to have fired.
          settled = true;
          resolve(value as T);
        }
      };
      tx.oncomplete = () => {
        completed = true;
        settle();
      };
      tx.onerror = () => {
        settled = true;
        reject(tx.error ?? new Error('IndexedDB transaction failed'));
      };
      tx.onabort = () => {
        settled = true;
        reject(bodyFailed ? bodyError : (tx.error ?? new Error('IndexedDB transaction aborted')));
      };
      const handle: TxHandle = {
        get: (key) => request(tx.objectStore(PROFILE_STORE_NAME).get(key)),
        put: async (key, val) => {
          await request(tx.objectStore(PROFILE_STORE_NAME).put(val, key));
        },
        delete: async (key) => {
          await request(tx.objectStore(PROFILE_STORE_NAME).delete(key));
        },
      };
      body(handle).then(
        (v) => {
          value = v;
          bodyDone = true;
          if (completed) settle();
        },
        (err: unknown) => {
          bodyFailed = true;
          bodyError = err;
          try {
            tx.abort();
          } catch {
            // transaction already finished; surface the body error directly
          }
          settle();
        },
      );
    });
  }

  close(): void {
    this.closed = true;
    this.db.close();
  }
}

class MemoryTxStore implements TxStore {
  private readonly records = new Map<string, unknown>();
  private tail: Promise<unknown> = Promise.resolve();
  private closed = false;

  transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    // Transactions are serialized and roll back on error, mirroring IndexedDB semantics.
    const run = this.tail.then(async () => {
      if (this.closed) throw new Error('Storage adapter is closed');
      const snapshot = mode === 'readwrite' ? new Map(this.records) : null;
      const handle: TxHandle = {
        get: async (key) => {
          const v = this.records.get(key);
          return v === undefined ? undefined : structuredClone(v);
        },
        put: async (key, val) => {
          this.records.set(key, structuredClone(val));
        },
        delete: async (key) => {
          this.records.delete(key);
        },
      };
      try {
        return await body(handle);
      } catch (err) {
        if (snapshot !== null) {
          this.records.clear();
          for (const [k, v] of snapshot) this.records.set(k, v);
        }
        throw err;
      }
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  close(): void {
    this.closed = true;
  }
}

/* ------------------------------------------------------------------ */
/* Public service contract                                             */
/* ------------------------------------------------------------------ */

export type ResumeRejectionV4 = 'none' | 'missing' | 'tab_lock';

export interface ProfileMutationResult {
  readonly ok: boolean;
  readonly profile: ProfileSaveV4;
  /** `'newer_build'`: a newer build's profile is persisted and this build refused to overwrite it. */
  readonly reason?: 'newer_build';
}

export interface CheckpointCommitRequestV4 {
  readonly checkpoint: RunCheckpointV4;
  readonly profile: ProfileSaveV4;
}

export type CheckpointConflictV4 = 'foreign_checkpoint_owner' | 'tab_lock' | 'already_settled' | 'newer_build';

export type CheckpointCommitResultV4 =
  | { readonly ok: true; readonly profile: ProfileSaveV4 }
  | {
      readonly ok: false;
      readonly conflict: CheckpointConflictV4;
      readonly ownerRunId?: string;
      readonly profile: ProfileSaveV4;
    };

export interface SettlementCommitRequestV4 extends RunSettlementV4 {
  /** Caller's in-memory profile (merged monotonically into the durable record). */
  readonly profile: ProfileSaveV4;
  readonly deleteCheckpointRunId: string | null;
  readonly practiceBuilds?: readonly PracticeBuildSnapshot[];
}

/** A lost lease is a terminal conflict, distinct from a retryable disk error. */
export class RunLeaseConflictError extends Error {
  readonly conflict = 'tab_lock';
  constructor(readonly runId: string) {
    super('Checkpoint ownership changed. Resume from the current save before continuing.');
  }
}

export interface CheckpointExpectationV4 {
  readonly simSchemaVersion: number;
  readonly contentHash: number;
}

export interface StorageV4Service {
  /** `true` for IndexedDB and the desktop file store, `false` for the in-memory fallback. */
  readonly isDurable: boolean;
  readonly durabilityWarning: string | null;
  /** Upgrade / rollback events observed by this adapter (migration kind, retired checkpoint, newer build, corrupt reset). */
  readonly upgradeNotices: readonly V4UpgradeNotice[];
  /** `RETIRED_LEGACY_CHECKPOINT_NOTICE_V4` once a V1/V2/V3 checkpoint has been retired, else `null`. */
  readonly retiredCheckpointNotice: string | null;
  readonly lastResumeRejection: ResumeRejectionV4;
  /** Invoked when another tab already owns the run this tab tried to claim. */
  onTabLockConflict: ((runId: string) => void) | null;

  /** `null` on a fresh install or when a newer build's record is persisted. */
  loadProfile(): Promise<ProfileSaveV4 | null>;
  /** Overwrites `'profile_v4'` wholesale (normalized); rejects with `NewerBuildDetectedError` over a newer record. */
  saveProfile(profile: ProfileSaveV4): Promise<void>;
  /**
   * Transactional read-modify-write against the durable profile: `null` from `mutator` refuses
   * without writing. Every call is serialized, so concurrent mutations never lose updates.
   */
  commitProfileMutation(mutator: (current: ProfileSaveV4) => ProfileSaveV4 | null): Promise<ProfileMutationResult>;
  /** Read-only inspection of the live checkpoint; never retires, tombstones or deletes anything. */
  peekCheckpoint(): Promise<RunCheckpointV4 | null>;
  /**
   * Returns the live V4 checkpoint matching `expected`, or `null`. Legacy V1–V3 checkpoints are
   * retired with the legacy notice; stale/corrupt/settled V4 checkpoints are retired with their
   * owner tombstoned into `settledRunIds`. A newer build's checkpoint is left untouched.
   */
  loadCheckpoint(expected: CheckpointExpectationV4): Promise<RunCheckpointV4 | null>;
  /** Claims the tab lease and stores profile + checkpoint in ONE transaction; foreign owners are rejected. */
  commitSectorCheckpoint(req: CheckpointCommitRequestV4): Promise<CheckpointCommitResultV4>;
  /** Close-flush variant, with the same atomic lease check as a sector checkpoint. */
  saveCheckpointNow(req: CheckpointCommitRequestV4): Promise<CheckpointCommitResultV4>;
  /** Settles a run (profile update + `settledRunIds` + optional checkpoint delete) in ONE transaction (idempotent). */
  commitSortieSettlement(req: SettlementCommitRequestV4): Promise<ProfileSaveV4>;
  /** Acquires the multi-tab lease for `runId` and returns its checkpoint, or `null`. */
  consumeCheckpointForResume(runId: string, expected?: CheckpointExpectationV4): Promise<RunCheckpointV4 | null>;
  /** Durably deletes `run_checkpoint` when it belongs to `runId`, tombstones the run, then releases the tab lease. */
  deleteCheckpoint(runId: string): Promise<void>;
  /** Releases this tab's lease on `runId` (e.g. when a checkpoint fails to deserialize). */
  releaseRunLock(runId: string): void;
  /** Resolves once every queued mutation has committed (used by close / pagehide flush paths). */
  flush(): Promise<void>;
  exportProfileJson(profile: ProfileSaveV4): string;
  importProfileJson(raw: string): ProfileSaveV4 | null;
  close(): void;
}

export interface StorageV4AdapterOptions {
  /** Deprecated. IndexedDB now arbitrates claims transactionally without a timeout. */
  readonly arbitrationMs?: number;
  /** Invoked before `open` resolves if another open connection blocks the DB upgrade. */
  readonly onBlocked?: () => void;
  /** Invoked if another tab triggers a version change and this connection closes. */
  readonly onVersionChange?: () => void;
  /** Optional test hook executed inside the DB upgrade transaction (or before the file store's upgrade write) before commit. */
  readonly onUpgradeHook?: () => void;
  /** Desktop runtime core bridge; when omitted `globalThis.__TAURI__` is probed. `null` forces the Web path. */
  readonly tauriBridge?: TauriCoreBridge | null;
}

/* ------------------------------------------------------------------ */
/* Adapter core (backend-agnostic atomic semantics)                    */
/* ------------------------------------------------------------------ */

function newerBuildNotice(detail: string): V4UpgradeNotice {
  return { kind: 'newer_build_detected', detail };
}

/** Queues a notice that is published only if the transaction commits. */
type NoticeSink = (notice: V4UpgradeNotice) => void;

interface NoticeTx extends TxHandle {
  readonly notice: NoticeSink;
}

interface CheckpointTx extends NoticeTx {
  retire(decoded: DecodedCheckpointV4, raw: unknown): void;
}

abstract class BaseStorageAdapterV4 implements StorageV4Service {
  onTabLockConflict: ((runId: string) => void) | null = null;
  lastResumeRejection: ResumeRejectionV4 = 'none';
  abstract readonly isDurable: boolean;
  abstract readonly durabilityWarning: string | null;
  readonly upgradeNotices: V4UpgradeNotice[] = [];
  private retiredLegacyCheckpoint: boolean;
  protected closed = false;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(
    protected readonly store: TxStore,
    notices: readonly V4UpgradeNotice[] = [],
    retiredLegacyCheckpoint = false,
  ) {
    for (const n of notices) this.pushNotice(n);
    this.retiredLegacyCheckpoint = retiredLegacyCheckpoint;
  }

  get retiredCheckpointNotice(): string | null {
    return this.retiredLegacyCheckpoint ? RETIRED_LEGACY_CHECKPOINT_NOTICE_V4 : null;
  }

  // Memory and the single-window desktop store have no competing tab.
  protected leaseTransaction<T>(_runId: string, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    return this.store.transaction('readwrite', body);
  }
  protected async claimLease(_tx: TxHandle, _runId: string, _retiringStale = false): Promise<boolean> { return true; }
  protected async verifyLease(_tx: TxHandle, _runId: string): Promise<boolean> { return true; }
  protected async hasActiveForeignLease(_tx: TxHandle, _ownerRunId: string): Promise<boolean> { return false; }
  protected releaseTabLock(_runId: string): void {}
  protected abstract dispose(): void;

  /** Serializes every public operation so `flush()` can await all queued writes. */
  protected enqueue<T>(op: () => Promise<T>): Promise<T> {
    const run = this.pending.then(op);
    this.pending = run.catch(() => undefined);
    return run;
  }

  protected pushNotice(notice: V4UpgradeNotice): void {
    if (this.upgradeNotices.some((n) => n.kind === notice.kind && n.detail === notice.detail)) return;
    this.upgradeNotices.push(notice);
  }

  /**
   * Keeps notices local to each attempt, including when IndexedDB retries a transaction, so one that
   * aborts or throws reports nothing. `runId` runs the transaction under that run's lease.
   */
  private async noticeTransaction<T>(runId: string | null, body: (tx: NoticeTx) => Promise<T>): Promise<T> {
    const attempt = async (tx: TxHandle) => {
      const notices: V4UpgradeNotice[] = [];
      const result = await body({ ...tx, notice: (n) => notices.push(n) });
      return { result, notices };
    };
    const committed = runId
      ? await this.leaseTransaction(runId, attempt)
      : await this.store.transaction('readwrite', attempt);
    for (const n of committed.notices) this.pushNotice(n);
    return committed.result;
  }

  private async checkpointTransaction<T>(runId: string | null, body: (tx: CheckpointTx) => Promise<T>): Promise<T> {
    const committed = await this.noticeTransaction(runId, async (tx) => {
      let legacy = false;
      const result = await body({
        ...tx,
        retire(decoded, raw) {
          if (decoded.kind === 'retire' && decoded.reason === 'legacy') {
            legacy = true;
            tx.notice({
              kind: 'retired_legacy_checkpoint',
              detail: `run_checkpoint schemaVersion ${String(decoded.schemaVersion)} retired on the v0.7 upgrade`,
            });
          } else if (decoded.kind === 'valid' ||
                     (decoded.kind === 'retire' && decoded.reason === 'stale' && isPriorSimCheckpoint(raw))) {
            tx.notice(contentMismatchCheckpointRetireNotice());
          }
        },
      });
      return { result, legacy };
    });
    if (committed.legacy) this.retiredLegacyCheckpoint = true;
    return committed.result;
  }

  protected noteNewerBuild(detail: string): void {
    this.pushNotice(newerBuildNotice(detail));
  }

  /**
   * Already-v4 stores can still have only the read-only squadron archive. An unreadable `'profile_v4'` is
   * archived and reset to defaults in the caller's transaction, which reports it through `onReset`; `null`
   * only reads (readonly callers).
   */
  private async readStoredProfile(tx: TxHandle, onReset: NoticeSink | null): Promise<
    | { readonly profile: ProfileSaveV4 | null; readonly newer: false }
    | { readonly profile: null; readonly newer: true; readonly error: NewerBuildDetectedError }
  > {
    const profile = await tx.get(PROFILE_V4_KEY);
    const legacy = profile === undefined;
    const raw = legacy ? await tx.get(LEGACY_SQUADRON_SAVE_KEY) : profile;
    if (raw === undefined || (legacy && raw === null)) return { profile: null, newer: false };
    const res = extractProfileV4FromLegacy(raw);
    if (res.sourceVersion === 'future') {
      const key = legacy ? LEGACY_SQUADRON_SAVE_KEY : PROFILE_V4_KEY;
      const detail = `${key} schemaVersion ${String(res.futureSchemaVersion)}`;
      this.noteNewerBuild(detail);
      return { profile: null, newer: true, error: new NewerBuildDetectedError(detail, res.futureSchemaVersion ?? null) };
    }
    const stored = seedLegacyZeroThreatPlanesV4(res.profile);
    if (onReset !== null && !legacy && res.sourceVersion === 'corrupt') {
      await tx.put(PROFILE_V4_CORRUPT_KEY, raw);
      await tx.put(PROFILE_V4_KEY, stored);
      onReset({ kind: 'corrupt_reset', detail: res.warnings.join('; ') });
    }
    return { profile: stored, newer: false };
  }

  async loadProfile(): Promise<ProfileSaveV4 | null> {
    return this.enqueue(() =>
      this.noticeTransaction(null, async (tx) => (await this.readStoredProfile(tx, tx.notice)).profile),
    );
  }

  async saveProfile(profile: ProfileSaveV4): Promise<void> {
    await this.enqueue(() =>
      this.noticeTransaction(null, async (tx) => {
        const stored = await this.readStoredProfile(tx, tx.notice);
        if (stored.newer) throw stored.error;
        await tx.put(PROFILE_V4_KEY, normalizeProfileV4(profile));
      }),
    );
  }

  async commitProfileMutation(mutator: (current: ProfileSaveV4) => ProfileSaveV4 | null): Promise<ProfileMutationResult> {
    return this.enqueue(() =>
      this.noticeTransaction(null, async (tx) => {
        const stored = await this.readStoredProfile(tx, tx.notice);
        const current = seedLegacyZeroThreatPlanesV4(stored.profile ?? createDefaultProfileV4());
        if (stored.newer) return { ok: false, profile: current, reason: 'newer_build' };
        const candidate = mutator(current);
        if (candidate === null) return { ok: false, profile: current };
        const persisted: ProfileSaveV4 = { ...normalizeProfileV4(candidate), updatedAtIso: nowIso() };
        await tx.put(PROFILE_V4_KEY, persisted);
        return { ok: true, profile: persisted };
      }),
    );
  }

  async peekCheckpoint(): Promise<RunCheckpointV4 | null> {
    return this.enqueue(() =>
      this.store.transaction('readonly', async (tx) => {
        const decoded = decodeCheckpointV4(await tx.get(RUN_CHECKPOINT_KEY));
        if (decoded.kind !== 'valid') return null;
        const stored = await this.readStoredProfile(tx, null);
        if (stored.newer || isSettled(stored.profile, decoded.checkpoint)) return null;
        return decoded.checkpoint;
      }),
    );
  }

  async loadCheckpoint(expected: CheckpointExpectationV4): Promise<RunCheckpointV4 | null> {
    return this.enqueue(async () => {
      const peek = await this.store.transaction('readonly', async (tx) => {
        const raw = await tx.get(RUN_CHECKPOINT_KEY);
        if (raw === undefined) return { action: 'none' as const };
        const decoded = decodeCheckpointV4(raw);
        if (decoded.kind === 'future') return { action: 'future' as const, decoded };
        const stored = await this.readStoredProfile(tx, null);
        if (stored.newer) return { action: 'none' as const };
        if (
          decoded.kind === 'valid' &&
          !isSettled(stored.profile, decoded.checkpoint) &&
          decoded.checkpoint.simSchemaVersion === expected.simSchemaVersion &&
          decoded.checkpoint.contentHash === expected.contentHash
        ) {
          return { action: 'valid' as const, checkpoint: decoded.checkpoint };
        }
        const ownerRunId = decoded.kind === 'retire' ? decoded.ownerRunId : decoded.checkpoint.ownerRunId;
        return { action: 'retire' as const, ownerRunId };
      });
      if (peek.action === 'none') return null;
      if (peek.action === 'future') {
        this.noteNewerBuild(futureCheckpointDetail(peek.decoded));
        return null;
      }
      if (peek.action === 'valid') return peek.checkpoint;

      return this.checkpointTransaction(peek.ownerRunId, async (tx) => {
        const raw = await tx.get(RUN_CHECKPOINT_KEY);
        if (raw === undefined) return null;
        const decoded = decodeCheckpointV4(raw);
        if (decoded.kind === 'future') {
          this.noteNewerBuild(futureCheckpointDetail(decoded));
          return null;
        }
        const stored = await this.readStoredProfile(tx, tx.notice);
        if (stored.newer) return null;
        let incompatibleValid = false;
        if (decoded.kind === 'valid') {
          if (
            !isSettled(stored.profile, decoded.checkpoint) &&
            decoded.checkpoint.simSchemaVersion === expected.simSchemaVersion &&
            decoded.checkpoint.contentHash === expected.contentHash
          ) {
            return decoded.checkpoint;
          }
          incompatibleValid = !isSettled(stored.profile, decoded.checkpoint);
        }
        // Stale, incompatible, corrupt or already settled: retire it and tombstone its owner atomically.
        const ownerRunId = decoded.kind === 'retire' ? decoded.ownerRunId : decoded.checkpoint.ownerRunId;
        // The Web Lock was requested for the owner observed by the read-only peek.
        if (ownerRunId !== peek.ownerRunId) return null;
        if (ownerRunId && !(await this.claimLease(tx, ownerRunId, true))) return null;
        if (decoded.kind === 'retire' || incompatibleValid) tx.retire(decoded, raw);
        const profile = stored.profile ?? createDefaultProfileV4();
        const next = appendSettledRunIdV4(profile.settledRunIds, ownerRunId);
        if (!sameRunIdList(next, profile.settledRunIds)) {
          await tx.put(PROFILE_V4_KEY, { ...profile, settledRunIds: next });
        }
        await tx.delete(RUN_CHECKPOINT_KEY);
        return null;
      });
    });
  }

  async commitSectorCheckpoint(req: CheckpointCommitRequestV4): Promise<CheckpointCommitResultV4> {
    const next = stampCheckpointV4(req.checkpoint);
    return this.enqueue(() =>
      this.checkpointTransaction(next.runId, (tx) => this.writeCheckpoint(tx, next, req.profile)),
    );
  }

  async saveCheckpointNow(req: CheckpointCommitRequestV4): Promise<CheckpointCommitResultV4> {
    return this.commitSectorCheckpoint(req);
  }

  private async writeCheckpoint(
    tx: CheckpointTx,
    next: RunCheckpointV4,
    callerProfile: ProfileSaveV4,
  ): Promise<CheckpointCommitResultV4> {
    const stored = await this.readStoredProfile(tx, tx.notice);
    const base = stored.profile ?? callerProfile;
    if (stored.newer) return { ok: false, conflict: 'newer_build', profile: base };

    const raw = await tx.get(RUN_CHECKPOINT_KEY);
    const decoded = raw === undefined ? null : decodeCheckpointV4(raw);
    if (decoded !== null && decoded.kind === 'future') {
      this.noteNewerBuild(futureCheckpointDetail(decoded));
      return { ok: false, conflict: 'newer_build', profile: base };
    }

    // Settled runs never write again.
    if (stored.profile !== null && stored.profile.settledRunIds.includes(next.runId)) {
      return { ok: false, conflict: 'already_settled', profile: stored.profile };
    }
    // A settled checkpoint is replaceable, but its owner's active lease still fences the slot.
    const live = decoded?.kind === 'valid' && !isSettled(stored.profile, decoded.checkpoint);
    const ownerRunId = decoded?.kind === 'valid' ? decoded.checkpoint.ownerRunId : decoded?.ownerRunId;
    if (live && ownerRunId !== next.runId) {
      return { ok: false, conflict: 'foreign_checkpoint_owner', ownerRunId: decoded.checkpoint.ownerRunId, profile: base };
    }
    const retiredOwnerRunId = ownerRunId && ownerRunId !== next.runId ? ownerRunId : null;
    if (retiredOwnerRunId && (await this.hasActiveForeignLease(tx, retiredOwnerRunId))) {
      return { ok: false, conflict: 'tab_lock', profile: base };
    }
    const ownsRun = live ? await this.verifyLease(tx, next.runId) : await this.claimLease(tx, next.runId);
    if (!ownsRun) return { ok: false, conflict: 'tab_lock', profile: base };
    if (decoded?.kind === 'retire') tx.retire(decoded, raw);
    // Idempotent retry of the same (or an older) boundary by the same owner.
    if (live && decoded.checkpoint.paidThroughSector >= next.paidThroughSector) {
      return { ok: true, profile: base };
    }
    const merged = stored.profile === null ? callerProfile : mergeProfilesV4(stored.profile, callerProfile);
    const normalized = normalizeProfileV4(merged);
    const persisted: ProfileSaveV4 = {
      ...normalized,
      settledRunIds: appendSettledRunIdV4(normalized.settledRunIds, retiredOwnerRunId),
      updatedAtIso: nowIso(),
    };
    await tx.put(PROFILE_V4_KEY, persisted);
    await tx.put(RUN_CHECKPOINT_KEY, next);
    return { ok: true, profile: persisted };
  }

  async commitSortieSettlement(req: SettlementCommitRequestV4): Promise<ProfileSaveV4> {
    const settled = await this.enqueue(() =>
      this.noticeTransaction(null, async (tx) => {
        const raw = await tx.get(RUN_CHECKPOINT_KEY);
        const decoded = raw === undefined ? null : decodeCheckpointV4(raw);
        const stored = await this.readStoredProfile(tx, tx.notice);
        if (stored.newer) throw stored.error;
        if (stored.profile !== null && stored.profile.settledRunIds.includes(req.runId)) return stored.profile; // strict no-op
        if (!req.rewardsEnabled) {
          // Boss Practice zero-diff contract: never mutate the profile, never touch any checkpoint
          // (not even a misdirected `deleteCheckpointRunId` aimed at a live campaign run).
          return stored.profile ?? req.profile;
        }
        const matching = decoded?.kind === 'valid' && decoded.checkpoint.ownerRunId === req.runId;
        if (req.deleteCheckpointRunId !== null && req.deleteCheckpointRunId !== req.runId) {
          throw new RunLeaseConflictError(req.deleteCheckpointRunId);
        }
        if (matching && !(await this.verifyLease(tx, req.runId))) throw new RunLeaseConflictError(req.runId);
        const deleteOwn = matching && req.deleteCheckpointRunId === req.runId;
        const base = stored.profile === null ? req.profile : mergeProfilesV4(stored.profile, req.profile);
        const settledProfile = normalizeProfileV4(
          (req.practiceBuilds ?? []).reduce(
            recordPracticeBuildSnapshot, settleRunIntoProfileV4(base, req),
          ),
        );
        await tx.put(PROFILE_V4_KEY, settledProfile);
        if (deleteOwn) await tx.delete(RUN_CHECKPOINT_KEY);
        return settledProfile;
      }),
    ).catch((err: unknown) => {
      // This refusal is final, so nothing later would stop the heartbeat. Disk errors keep the lease for a retry.
      if (err instanceof NewerBuildDetectedError) this.releaseTabLock(req.runId);
      throw err;
    });
    this.releaseTabLock(req.runId);
    return settled;
  }

  async deleteCheckpoint(runId: string): Promise<void> {
    await this.enqueue(() =>
      this.noticeTransaction(null, async (tx) => {
        const raw = await tx.get(RUN_CHECKPOINT_KEY);
        if (raw === undefined) return;
        const decoded = decodeCheckpointV4(raw);
        if (decoded.kind === 'future') return;
        const ownerRunId = decoded.kind === 'retire' ? decoded.ownerRunId : decoded.checkpoint.ownerRunId;
        if (ownerRunId !== runId) return;
        const stored = await this.readStoredProfile(tx, tx.notice);
        if (stored.newer) return;
        if (!(await this.verifyLease(tx, runId))) throw new RunLeaseConflictError(runId);
        const profile = stored.profile ?? createDefaultProfileV4();
        await tx.put(PROFILE_V4_KEY, {
          ...profile,
          settledRunIds: appendSettledRunIdV4(profile.settledRunIds, ownerRunId),
        });
        await tx.delete(RUN_CHECKPOINT_KEY);
      }),
    );
    this.releaseTabLock(runId);
  }

  releaseRunLock(runId: string): void {
    this.releaseTabLock(runId);
  }

  async consumeCheckpointForResume(runId: string, expected?: CheckpointExpectationV4): Promise<RunCheckpointV4 | null> {
    return this.enqueue(() => this.noticeTransaction(runId, async (tx) => {
      const decoded = decodeCheckpointV4(await tx.get(RUN_CHECKPOINT_KEY));
      const cp = decoded.kind === 'valid' ? decoded.checkpoint : null;
      const stored = await this.readStoredProfile(tx, tx.notice);
      if (!cp || cp.ownerRunId !== runId || stored.newer || isSettled(stored.profile, cp) ||
          (expected && (expected.simSchemaVersion !== cp.simSchemaVersion || expected.contentHash !== cp.contentHash))) {
        this.lastResumeRejection = 'missing';
        return null;
      }
      if (!(await this.claimLease(tx, runId))) {
        this.lastResumeRejection = 'tab_lock';
        return null;
      }
      this.lastResumeRejection = 'none';
      return cp;
    }));
  }

  flush(): Promise<void> {
    return this.pending.then(() => undefined);
  }

  exportProfileJson(profile: ProfileSaveV4): string {
    return exportProfileJsonV4(profile);
  }

  importProfileJson(raw: string): ProfileSaveV4 | null {
    return importProfileJsonV4(raw);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.dispose();
    this.onTabLockConflict = null;
  }
}

function isSettled(profile: ProfileSaveV4 | null, cp: RunCheckpointV4): boolean {
  return profile !== null && (profile.settledRunIds.includes(cp.ownerRunId) || profile.settledRunIds.includes(cp.runId));
}

/** The durable owner of the single checkpoint slot is always the run itself. */
function stampCheckpointV4(checkpoint: RunCheckpointV4): RunCheckpointV4 {
  return { ...checkpoint, schemaVersion: V07_RUN_CHECKPOINT_SCHEMA_VERSION, ownerRunId: checkpoint.runId };
}

/* ------------------------------------------------------------------ */
/* Durable multi-tab lease (IndexedDB only)                            */
/* ------------------------------------------------------------------ */

function newLeaseToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function requestPersistentStorage(): void {
  try {
    const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
    const pending = storage?.persist?.();
    void pending?.catch(() => undefined);
  } catch {
    // best-effort; persistence is optional
  }
}

/* ------------------------------------------------------------------ */
/* IndexedDB v4 opener & adapter                                       */
/* ------------------------------------------------------------------ */

interface OpenDatabaseV4Result {
  readonly db: IDBDatabase;
  readonly notices: readonly V4UpgradeNotice[];
  readonly retiredLegacyCheckpoint: boolean;
}

/**
 * Opens the shared database at version 4. The upgrade is validate-before-write and abort-safe:
 * `'profile_v4'` is derived purely from the legacy record, every legacy key is left untouched,
 * a non-V4 checkpoint is deleted, and any error (including a newer build's record) aborts the
 * versionchange transaction so the database stays exactly at its previous version.
 */
function openDatabaseV4(options?: StorageV4AdapterOptions): Promise<OpenDatabaseV4Result> {
  return new Promise<OpenDatabaseV4Result>((resolve, reject) => {
    const notices: V4UpgradeNotice[] = [];
    let retiredLegacyCheckpoint = false;
    let upgradeStarted = false;
    let upgradeError: unknown = null;
    const req = indexedDB.open(PROFILE_DB_NAME, PROFILE_DB_VERSION);

    req.onblocked = () => {
      options?.onBlocked?.();
    };

    req.onupgradeneeded = (ev: IDBVersionChangeEvent) => {
      const db = req.result;
      const tx = req.transaction;
      if (!db.objectStoreNames.contains(PROFILE_STORE_NAME)) {
        db.createObjectStore(PROFILE_STORE_NAME);
      }
      if (ev.oldVersion > 0 && ev.oldVersion < PROFILE_DB_VERSION && tx !== null) {
        upgradeStarted = true;
        const store = tx.objectStore(PROFILE_STORE_NAME);
        let rawLegacy: unknown = undefined;
        let rawProfile: unknown = undefined;
        let rawCp: unknown = undefined;
        let doneCount = 0;

        const abortWith = (err: unknown): void => {
          upgradeError = err;
          try {
            tx.abort();
          } catch {
            // transaction already aborted
          }
        };

        const finishUpgrade = (): void => {
          doneCount += 1;
          if (doneCount < 3) return;
          try {
            // Validate BEFORE writing: a newer build's record aborts the upgrade with nothing touched.
            const plan = planProfileUpgradeV4(rawLegacy, rawProfile, nowIso());
            if (plan.kind === 'newer_build') {
              abortWith(new NewerBuildDetectedError(plan.detail, plan.futureVersion));
              return;
            }
            if (plan.profile !== null) {
              for (const n of plan.notices) notices.push(n);
              store.put(plan.profile, PROFILE_V4_KEY);
              if (plan.corruptProfile !== undefined) store.put(plan.corruptProfile, PROFILE_V4_CORRUPT_KEY);
            }
            // Legacy keys (squadron_save, *_backup_v1/v2) are deliberately NOT rewritten: read-only archives.
            if (rawCp !== undefined) {
              const decoded = decodeCheckpointV4(rawCp);
              if (decoded.kind === 'retire') {
                store.delete(RUN_CHECKPOINT_KEY);
                if (decoded.reason === 'legacy') {
                  retiredLegacyCheckpoint = true;
                  notices.push({
                    kind: 'retired_legacy_checkpoint',
                    detail: `run_checkpoint schemaVersion ${String(decoded.schemaVersion)} retired on the v0.7 upgrade`,
                  });
                } else if (decoded.reason === 'stale' && isPriorSimCheckpoint(rawCp)) {
                  notices.push(contentMismatchCheckpointRetireNotice());
                }
              }
              // 'valid' and 'future' checkpoints are left exactly as found.
            }
            options?.onUpgradeHook?.();
          } catch (err) {
            abortWith(err);
          }
        };

        const legacyReq = store.get(LEGACY_SQUADRON_SAVE_KEY);
        const profileReq = store.get(PROFILE_V4_KEY);
        const cpReq = store.get(RUN_CHECKPOINT_KEY);
        legacyReq.onsuccess = () => {
          rawLegacy = legacyReq.result;
          finishUpgrade();
        };
        profileReq.onsuccess = () => {
          rawProfile = profileReq.result;
          finishUpgrade();
        };
        cpReq.onsuccess = () => {
          rawCp = cpReq.result;
          finishUpgrade();
        };
        legacyReq.onerror = () => abortWith(legacyReq.error ?? new Error('v4 upgrade failed reading squadron_save'));
        profileReq.onerror = () => abortWith(profileReq.error ?? new Error('v4 upgrade failed reading profile_v4'));
        cpReq.onerror = () => abortWith(cpReq.error ?? new Error('v4 upgrade failed reading run_checkpoint'));
      }
    };

    req.onsuccess = () => resolve({ db: req.result, notices, retiredLegacyCheckpoint });

    req.onerror = () => {
      const err = req.error;
      if (upgradeError instanceof NewerBuildDetectedError) {
        reject(upgradeError);
      } else if (upgradeError !== null || upgradeStarted) {
        reject(new DatabaseUpgradeError(upgradeError ?? err));
      } else if (err !== null && err.name === 'VersionError') {
        // The database itself is at a version newer than this build: never downgrade it.
        reject(new NewerBuildDetectedError(`IndexedDB ${PROFILE_DB_NAME} is at a newer version`, null));
      } else {
        reject(err ?? new Error('IndexedDB v4 open failed'));
      }
    };
  });
}

interface RunLease {
  runId: string;
  token: string;
  // undefined means Web Locks are unavailable. null means another tab holds the lock.
  unlock?: (() => void) | null;
  /** The current attempt wrote this claim's record; reset on every attempt, owned only after commit. */
  written?: boolean;
  /** The current attempt retired this run's stale checkpoint without taking a lease. */
  retired?: boolean;
  priorLock?: { runId: string; unlock: RunLease['unlock'] };
}

const LEASE_PREFIX = 'fire-sharker:run-lease:';
const leaseName = (runId: string): string => `${LEASE_PREFIX}${runId}`;
// Two adapters in the same document are not a reload.
const liveTokens = new Set<string>();

function sessionToken(runId: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage.getItem(leaseName(runId));
  } catch {
    return null;
  }
}

function isSameSessionLease(current: Record<string, unknown>, runId: string): boolean {
  return typeof current.token === 'string' &&
    current.token === sessionToken(runId) && !liveTokens.has(current.token);
}

/** Removes stale `fire-sharker:run-lease:*` keys from `sessionStorage`, keeping live tokens and `keepRunId`. */
function pruneStaleSessionLeases(keepRunId?: string, removeRunId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const ss = window.sessionStorage;
    const keepKey = keepRunId !== undefined ? leaseName(keepRunId) : null;
    if (removeRunId !== undefined) {
      const targetKey = leaseName(removeRunId);
      if (targetKey !== keepKey) {
        const token = ss.getItem(targetKey);
        if (token !== null && !liveTokens.has(token)) ss.removeItem(targetKey);
      }
    }
    if (typeof ss.length !== 'number' || typeof ss.key !== 'function') return;
    const staleKeys: string[] = [];
    for (let i = 0; i < ss.length; i += 1) {
      const key = ss.key(i);
      if (key === null || !key.startsWith(LEASE_PREFIX) || key === keepKey) continue;
      const token = ss.getItem(key);
      if (token !== null && liveTokens.has(token)) continue;
      staleKeys.push(key);
    }
    for (const key of staleKeys) ss.removeItem(key);
  } catch {
    // optional
  }
}

async function tryWebLock(runId: string): Promise<RunLease['unlock']> {
  try {
    const locks = typeof window !== 'undefined' && window.navigator?.locks;
    if (!locks) return undefined;
    return await new Promise<RunLease['unlock']>((resolve) => {
      void locks.request(leaseName(runId), { mode: 'exclusive', ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null);
        return new Promise<void>((release) => resolve(release));
      }).catch(() => resolve(undefined));
    });
  } catch {
    return undefined; // Private browsing can deny access to the Web Locks API.
  }
}

export class IndexedDBStorageV4 extends BaseStorageAdapterV4 {
  static async open(options?: StorageV4AdapterOptions): Promise<IndexedDBStorageV4> {
    if (typeof indexedDB === 'undefined') throw new DOMException('IndexedDB is not available', 'InvalidStateError');
    const { db, notices, retiredLegacyCheckpoint } = await openDatabaseV4(options);
    try {
      // Private browsing can allow open() but reject the first real transaction.
      await new IndexedDbTxStore(db).transaction('readwrite', (tx) => tx.get(PROFILE_V4_KEY));
      return new IndexedDBStorageV4(db, options, notices, retiredLegacyCheckpoint);
    } catch (error) {
      db.close();
      throw error;
    }
  }

  override readonly isDurable = true;
  override readonly durabilityWarning: string | null = null;

  private lease: RunLease | null = null;
  private pendingClaim: RunLease | null = null;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private readonly onPageHide = (event: PageTransitionEvent): void => {
    if (!event.persisted) this.releaseAll(true);
  };
  private readonly onPageShow = (event: PageTransitionEvent): void => {
    if (event.persisted) this.renewLease();
  };
  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') this.renewLease();
  };

  private constructor(
    db: IDBDatabase,
    options: StorageV4AdapterOptions | undefined,
    notices: readonly V4UpgradeNotice[],
    retiredLegacyCheckpoint: boolean,
  ) {
    const attachVersionChange = (database: IDBDatabase): IDBDatabase => {
      database.onversionchange = () => {
        options?.onVersionChange?.();
        this.close();
      };
      return database;
    };
    const reopen = async (): Promise<IDBDatabase> => {
      const { db: freshDb } = await openDatabaseV4(options);
      return attachVersionChange(freshDb);
    };
    super(new IndexedDbTxStore(db, reopen), notices, retiredLegacyCheckpoint);
    attachVersionChange(db);
    requestPersistentStorage();
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.onPageHide);
      window.addEventListener('pageshow', this.onPageShow);
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  // Web Locks callbacks run in a later task. Await them BEFORE opening the IDB transaction.
  protected override async leaseTransaction<T>(runId: string, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    if (this.lease?.runId === runId) return super.leaseTransaction(runId, body);
    const claim: RunLease = { runId, token: newLeaseToken() };
    this.pendingClaim = claim;
    try {
      const unlock = await tryWebLock(runId);
      if (unlock !== undefined) claim.unlock = unlock;
      // A lock for the new run says nothing about the previous owner. Probe that
      // owner's lock separately, outside the write transaction, and recheck its ID inside.
      if (unlock) {
        const prior = await this.store.transaction('readonly', (tx) => tx.get(RUN_LEASE_KEY));
        if (isRecord(prior) && prior.webLocked === true && typeof prior.runId === 'string' &&
            prior.runId !== runId && prior.runId !== this.lease?.runId) {
          claim.priorLock = { runId: prior.runId, unlock: await tryWebLock(prior.runId) };
        }
      }
      const result = await super.leaseTransaction(runId, (tx) => {
        // IndexedDB may rerun the body after a rollback: nothing the last attempt claimed survives.
        claim.written = false;
        claim.retired = false;
        return body(tx);
      });
      // Ownership moves only now that the record, profile and checkpoint are all durable.
      if (claim.written && this.lease) this.releaseTabLock(this.lease.runId);
      if (claim.written && this.pendingClaim === claim) {
        this.lease = claim;
        liveTokens.add(claim.token);
        pruneStaleSessionLeases(runId);
        if (typeof window !== 'undefined') {
          try { window.sessionStorage.setItem(leaseName(runId), claim.token); } catch { /* optional */ }
        }
        this.heartbeat = setInterval(this.renewLease, LEASE_MS / 3);
      } else if (claim.retired) {
        pruneStaleSessionLeases(this.lease?.runId, runId);
      }
      return result;
    } finally {
      this.pendingClaim = null;
      claim.priorLock?.unlock?.();
      delete claim.priorLock;
      if (this.lease !== claim) claim.unlock?.();
    }
  }

  protected override async hasActiveForeignLease(tx: TxHandle, ownerRunId: string): Promise<boolean> {
    if (this.lease?.runId === ownerRunId) return false;
    const current = await tx.get(RUN_LEASE_KEY);
    const prior = this.pendingClaim?.priorLock;
    const unlock = prior?.runId === ownerRunId ? prior.unlock : undefined;
    if (!this.leaseBlocksClaim(current, ownerRunId, unlock)) return false;
    this.onTabLockConflict?.(ownerRunId);
    return true;
  }

  private leaseBlocksClaim(current: unknown, runId: string, unlock: RunLease['unlock']): boolean {
    // A live Web Lock takes precedence over a copied sessionStorage token.
    if (unlock === null) return true;
    if (!isRecord(current) || current.runId !== runId ||
        typeof current.expiresAt !== 'number' || current.expiresAt <= Date.now()) return false;
    if (current.webLocked === true && unlock) return false;
    return !isSameSessionLease(current, runId);
  }

  private async writeLease(tx: TxHandle, lease: RunLease): Promise<void> {
    const { runId, token } = lease;
    await tx.put(RUN_LEASE_KEY, { runId, token, webLocked: !!lease.unlock, expiresAt: Date.now() + LEASE_MS });
  }

  /** Only a new checkpoint or explicit resume can take over an abandoned lease. */
  protected override async claimLease(tx: TxHandle, runId: string, retiringStale = false): Promise<boolean> {
    if (this.lease?.runId === runId) return this.verifyLease(tx, runId);
    const current = await tx.get(RUN_LEASE_KEY);
    const claim = this.pendingClaim;
    if (!claim || claim.runId !== runId || this.closed) return false;
    if (this.leaseBlocksClaim(current, runId, claim.unlock)) {
      this.onTabLockConflict?.(runId);
      return false;
    }
    // Retirement only needs exclusive access for this transaction, never a heartbeat.
    if (retiringStale) {
      claim.retired = true;
      return true;
    }
    // Keep the previous lease until `leaseTransaction` sees the whole transaction commit.
    await this.writeLease(tx, claim);
    if (this.pendingClaim !== claim) {
      // releaseRunLock or pagehide cancelled the claim while the put was in flight.
      if (current === undefined) await tx.delete(RUN_LEASE_KEY);
      else await tx.put(RUN_LEASE_KEY, current);
      return false;
    }
    claim.written = true;
    return true;
  }

  private readonly renewLease = (): void => {
    const expectedLease = this.lease;
    if (!expectedLease) return;
    void this.store.transaction('readwrite', async (tx) => {
      if (this.lease !== expectedLease) return false;
      return this.verifyLease(tx, expectedLease.runId, expectedLease);
    }).catch(() => { /* A failed heartbeat cannot authorize a later write. */ });
  };

  protected override async verifyLease(tx: TxHandle, runId: string, expectedLease?: RunLease): Promise<boolean> {
    const current = await tx.get(RUN_LEASE_KEY);
    const lease = this.lease;
    if (expectedLease && lease !== expectedLease) return false;
    if (isRecord(current) && current.runId === runId && lease?.runId === runId && lease.token === current.token) {
      await this.writeLease(tx, lease);
      return this.lease === lease;
    }
    if (lease?.runId === runId) this.releaseTabLock(runId);
    this.onTabLockConflict?.(runId);
    return false;
  }

  protected override releaseTabLock(runId: string, unloading = false): void {
    if (this.pendingClaim?.runId === runId) this.cancelPendingClaim();
    const lease = this.lease;
    if (!lease || lease.runId !== runId) return;
    this.lease = null;
    clearInterval(this.heartbeat);
    lease.unlock?.();
    liveTokens.delete(lease.token);
    // Keep the reload token if Chromium aborts the pagehide transaction.
    if (!unloading && sessionToken(runId) === lease.token) {
      try { window.sessionStorage.removeItem(leaseName(runId)); } catch { /* optional */ }
      pruneStaleSessionLeases();
    }
    this.deleteLeaseRecord(lease.token);
  }

  /** Drops an uncommitted claim. A record its open transaction already wrote is deleted right after it. */
  private cancelPendingClaim(): void {
    const claim = this.pendingClaim;
    this.pendingClaim = null;
    if (claim?.written) this.deleteLeaseRecord(claim.token);
  }

  /** Starts synchronously before db.close(). A delayed release must never erase a successor. */
  private deleteLeaseRecord(token: string): void {
    void this.store.transaction('readwrite', async (tx) => {
      const current = await tx.get(RUN_LEASE_KEY);
      if (isRecord(current) && current.token === token) await tx.delete(RUN_LEASE_KEY);
    }).catch(() => { /* A crashed or closing tab's record expires automatically. */ });
  }

  private releaseAll(unloading: boolean): void {
    this.cancelPendingClaim();
    if (this.lease) this.releaseTabLock(this.lease.runId, unloading);
  }

  protected override dispose(): void {
    this.releaseAll(false);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.onPageHide);
      window.removeEventListener('pageshow', this.onPageShow);
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.store.close();
  }
}

/* ------------------------------------------------------------------ */
/* Memory fallback                                                     */
/* ------------------------------------------------------------------ */

export class MemoryStorageAdapterV4 extends BaseStorageAdapterV4 {
  override readonly isDurable = false;
  override readonly durabilityWarning: string | null;

  constructor(durabilityWarning: string = MEMORY_DURABILITY_WARNING_V4, notices: readonly V4UpgradeNotice[] = []) {
    super(new MemoryTxStore(), notices);
    this.durabilityWarning = durabilityWarning;
  }

  protected override dispose(): void {
    this.store.close();
  }
}

/* ------------------------------------------------------------------ */
/* Desktop file adapter                                                */
/* ------------------------------------------------------------------ */

export class TauriFileStorageV4 extends BaseStorageAdapterV4 {
  /** Loads (and if needed upgrades) the store document; rejects with `FileStoreErrorV4` on a corrupt store or `NewerBuildDetectedError` on a newer one. */
  static async open(bridge: TauriCoreBridge, options?: StorageV4AdapterOptions): Promise<TauriFileStorageV4> {
    const store = new FileTxStoreV4(tauriFileStoreBridgeV4(bridge), options?.onUpgradeHook);
    const opened = await store.open();
    return new TauriFileStorageV4(store, opened.notices, opened.retiredLegacyCheckpoint);
  }

  override readonly isDurable = true;
  override readonly durabilityWarning: string | null = null;

  private constructor(store: FileTxStoreV4, notices: readonly V4UpgradeNotice[], retiredLegacyCheckpoint: boolean) {
    super(store, notices, retiredLegacyCheckpoint);
  }

  protected override dispose(): void {
    this.store.close();
  }
}

export function createTauriFileStorageAdapterV4(bridge: TauriCoreBridge, opts?: StorageV4AdapterOptions): Promise<TauriFileStorageV4> {
  return TauriFileStorageV4.open(bridge, opts);
}

/* ------------------------------------------------------------------ */
/* Factory                                                             */
/* ------------------------------------------------------------------ */

/**
 * Desktop (`opts.tauriBridge` or a detected `__TAURI__` runtime) opens the transactional file
 * store; the Web opens IndexedDB. Both fall back transparently to memory when the store is
 * unavailable, leaving an unreadable, failed-to-upgrade or newer-build store untouched — each
 * with a distinct `durabilityWarning` (corrupt / upgrade failure / newer build / private browsing).
 */
export async function createStorageAdapterV4(options?: StorageV4AdapterOptions): Promise<StorageV4Service> {
  const bridge: TauriCoreBridge | null =
    options?.tauriBridge === undefined ? (getTauriBridge()?.core ?? null) : options.tauriBridge;
  if (bridge !== null) {
    try {
      return await TauriFileStorageV4.open(bridge, options);
    } catch (err) {
      return memoryFallbackV4(err, FILE_STORE_UPGRADE_FALLBACK_WARNING_V4, FILE_STORE_CORRUPT_WARNING_V4);
    }
  }
  try {
    return await IndexedDBStorageV4.open(options);
  } catch (err) {
    return memoryFallbackV4(err, UPGRADE_FALLBACK_WARNING_V4, MEMORY_DURABILITY_WARNING_V4);
  }
}

function memoryFallbackV4(err: unknown, upgradeWarning: string, unavailableWarning: string): MemoryStorageAdapterV4 {
  if (err instanceof NewerBuildDetectedError) {
    return new MemoryStorageAdapterV4(newerBuildWarningV4(err.detail), [newerBuildNotice(err.detail)]);
  }
  if (err instanceof FileStoreErrorV4) {
    return new MemoryStorageAdapterV4(err.reason === 'upgrade' ? upgradeWarning : FILE_STORE_CORRUPT_WARNING_V4);
  }
  if (err instanceof DatabaseUpgradeError) {
    return new MemoryStorageAdapterV4(upgradeWarning);
  }
  return new MemoryStorageAdapterV4(unavailableWarning);
}
