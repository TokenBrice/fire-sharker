// Fire Sharker v1.0 — Transactional persistence with single-transaction atomic commits,
// durable `ownerRunId` checkpoint locking, one-shot V1->V2 migration + backup, and
// read-modify-write Hangar mutations.
//
// IndexedDB (DB v2) keeps `squadron_save`, `run_checkpoint`, and (on upgrade from v1)
// `squadron_save_backup_v1` in one object store; the desktop `FileTxStore` keeps the same
// three records in one atomically replaced JSON envelope. Every reward credit, checkpoint
// advance, checkpoint retirement, or Hangar mutation executes atomically in a single
// transaction.
import { AIRFRAMES, applyAirframeAutoUnlocks } from '../content/airframes';
import { getContractDef } from '../content/contracts';
import { isLiveryId } from '../content/liveries';
import { MIRROR_NODES, MIRROR_NODE_ORDER, createDefaultMirrorRanks } from '../content/mirror';
import { MODULES } from '../content/modules';
import { CONTENT_REGISTRY } from '../content/registry';
import type {
  AtomicCheckpointCommit,
  AtomicCheckpointCommitV3,
  AtomicSettlementCommit,
  AtomicSettlementCommitV3,
  BankedRunRewards,
  ColorBlindMode,
  DisplayScaleMode,
  EquippedModuleSlot,
  GraphicsQuality,
  LaunchRunSpec,
  NamedLoadoutPreset,
  PilotLoadout,
  PilotLoadoutV3,
  RetrofitCommand,
  RunCheckpointV2,
  RunCheckpointV3,
  RunMode,
  ScreenShakeMode,
  SquadronSaveV1,
  SquadronSaveV2,
  SquadronSaveV3,
  UserSettingsSave,
  WeaponMasteryEntry,
} from '../content/saveTypes';
import {
  DEFAULT_RUN_RULES,
  isClassicSectorId,
  type AirframeId,
  type BlueprintId,
  type BossId,
  type ContractId,
  type DraftKind,
  type EvolutionId,
  type LiveryId,
  type MirrorNodeId,
  type ModuleId,
  type ModuleSlot,
  type ModuleTier,
  type ResolvedPilotLoadout,
  type RunRules,
  type SectorId,
  type SortieKind,
  type TechTier,
  type WeaponId,
  type WeaponLevel,
} from '../content/types';
import {
  BOSS_REACH_XP_BONUS,
  STARTER_WEAPON_IDS,
  V04_STARTER_WEAPON_IDS,
  applyMilestoneUnlocks,
  applyMilestoneUnlocksV3,
} from '../content/unlockRules';
import { EVOLUTIONS, WEAPONS } from '../content/weapons';
import { TauriStoreCommands, getTauriBridge, type TauriCoreBridge } from './tauriBridge';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

export const STORAGE_DB_NAME = 'fire_sharker_db';
export const STORAGE_DB_VERSION = 2;
export const STORAGE_DB_VERSION_V3 = 3;
export const STORE_NAME = 'records';
export const SQUADRON_SAVE_KEY = 'squadron_save';
export const SQUADRON_BACKUP_V1_KEY = 'squadron_save_backup_v1';
export const SQUADRON_BACKUP_V2_KEY = 'squadron_save_backup_v2';
export const RUN_CHECKPOINT_KEY = 'run_checkpoint';
export const TAB_LOCK_CHANNEL = 'fire_sharker_tab_lock';
export const WRITER_BUILD = '1.0.0';
export const WRITER_BUILD_V3 = '0.5.0';

export const MEMORY_DURABILITY_WARNING =
  'Storage unavailable (private browsing) — progress will not persist after closing this tab.';

export const UPGRADE_FALLBACK_WARNING =
  'Save database upgrade failed — running in temporary memory mode so your existing v0.3 save remains intact. Free disk space or close other tabs and reload to retry.';

export const RETIRED_V1_CHECKPOINT_NOTICE =
  'Previous v0.3 run checkpoint was retired on upgrade — all banked Squadron progress and Salvage were preserved.';

export const RETIRED_LEGACY_CHECKPOINT_NOTICE_V3 =
  'Previous run checkpoint was retired on v0.4 upgrade — your user settings were preserved and legacy save data was backed up.';

export const FILE_STORE_CORRUPT_WARNING =
  'Save file could not be read — running in temporary memory mode so the damaged file remains untouched. Restore fire_sharker_store.json from a backup and restart to recover.';

export const FILE_STORE_UPGRADE_FALLBACK_WARNING =
  'Save file upgrade failed — running in temporary memory mode so your existing save file remains intact. Free disk space and restart to retry.';

const SAVE_EXPORT_FORMAT = 'fire_sharker_save';
const DEFAULT_ARBITRATION_MS = 40;
/** Starter trinity every squadron owns; old saves are migrated to include it. */
export const STARTER_WEAPONS: readonly WeaponId[] = STARTER_WEAPON_IDS;
/** Starter cosmetic liveries (P1 Crimson Classic, P2 Amber Ace). */
export const DEFAULT_LIVERIES: readonly [LiveryId, LiveryId] = ['livery_crimson', 'livery_amber'];
/** Idempotency ledger cap: only the most recent runs are remembered. */
export const MAX_SETTLED_RUN_IDS = 64;

/* ------------------------------------------------------------------ */
/* Public types                                                        */
/* ------------------------------------------------------------------ */

/** Why the last `consumeCheckpointForResume` returned `null`. */
export type ResumeRejection = 'none' | 'missing' | 'tab_lock';

export type SortieOutcome = 'victory' | 'game_over' | 'abort';

/**
 * Settlement request. `outcome` decides whether `rewards` may include earnings gathered
 * after the last checkpoint (victory / game_over) or only the checkpoint's banked delta
 * (abort). When omitted the conservative abort rule applies, so mid-sector earnings are
 * never banked by accident.
 */
export interface SettlementCommitRequest extends AtomicSettlementCommit {
  readonly outcome?: SortieOutcome;
  /** False in Boss Practice (0 XP / 0 Reach XP / 0 stats writes). Defaults to true. */
  readonly rewardsEnabled?: boolean;
}

export type CheckpointCommitResult =
  | { readonly ok: true; readonly paid: boolean; readonly squadron: SquadronSaveV2 }
  | {
      readonly ok: false;
      readonly conflict: 'foreign_checkpoint_owner' | 'tab_lock' | 'already_settled';
      readonly ownerRunId?: string;
      readonly squadron: SquadronSaveV2;
    };

export interface HangarMutationResult {
  readonly ok: boolean;
  readonly squadron: SquadronSaveV2;
}

export interface StorageAdapter {
  /** `true` for IndexedDB and the desktop file store, `false` for the in-memory fallback. */
  readonly isDurable: boolean;
  readonly durabilityWarning: string | null;
  readonly retiredCheckpointNotice: string | null;
  readonly lastResumeRejection: ResumeRejection;
  /** Invoked when another tab already owns the run this tab tried to resume. */
  onTabLockConflict: ((runId: string) => void) | null;
  loadSquadron(): Promise<SquadronSaveV2 | null>;
  saveSquadron(save: SquadronSaveV2): Promise<void>;
  /**
   * Transactional read-modify-write for all Hangar commands against current durable storage.
   * Returns `{ ok: false, squadron: current }` without writing when `fn(current)` returns `null`.
   */
  commitHangarMutation(fn: (current: SquadronSaveV2) => SquadronSaveV2 | null): Promise<HangarMutationResult>;
  /**
   * Single-path Reach-on-Abort safety net: immediately persists an idempotent set union of
   * `bossId` onto `reachedBossIds` (unlocking Boss Practice + next Tech Tier with 0 XP).
   */
  recordBossReached(bossId: BossId): Promise<SquadronSaveV2>;
  /** Returns `null` (and discards) stale or incompatible checkpoints; never touches `squadron_save`. */
  loadCheckpoint(expectedSimSchema: number, expectedContentHash: number): Promise<RunCheckpointV2 | null>;
  /**
   * Credits the checkpoint's reward delta and stores both records in ONE transaction.
   * Rejects foreign runs (`existing.ownerRunId !== req.checkpoint.runId`) with an explicit conflict.
   */
  commitSectorCheckpoint(req: AtomicCheckpointCommit): Promise<CheckpointCommitResult>;
  /** Settles a run (payout + `settledRunIds` + checkpoint delete) in ONE transaction. */
  commitSortieSettlement(req: SettlementCommitRequest): Promise<SquadronSaveV2>;
  /** Acquires the multi-tab lease for `runId` and returns its checkpoint, or `null`. */
  consumeCheckpointForResume(runId: string): Promise<RunCheckpointV2 | null>;
  /** Durably deletes `run_checkpoint` when it belongs to `runId`, tombstones its ownerRunId, then releases the tab lease. */
  deleteCheckpoint(runId: string): Promise<void>;
  /**
   * Discards and tombstones the durable checkpoint for `runId` ONLY when no other active tab
   * holds its lease. Returns `true` if discarded (or already absent), `false` if locked by a peer tab.
   */
  discardUnlockedCheckpoint(runId: string): Promise<boolean>;
  /** Releases this tab's lease on `runId` (e.g. when a checkpoint fails to deserialize). */
  releaseRunLock(runId: string): void;
  exportSaveJson(save: SquadronSaveV2): string;
  importSaveJson(raw: string): SquadronSaveV2 | null;
  /** Parses raw or enveloped V1/V2 save JSON and writes it while retiring any active checkpoint atomically. */
  importAndPersistSave(raw: string): Promise<SquadronSaveV2 | null>;
  close(): void;
}

export interface StorageAdapterOptions {
  /** BroadcastChannel arbitration window in ms (lower = faster resume; used by tests). */
  readonly arbitrationMs?: number;
  /** Invoked before `open` resolves if another open connection blocks DB v1->v2 upgrade. */
  readonly onBlocked?: () => void;
  /** Invoked if another tab triggers a version change and this connection closes. */
  readonly onVersionChange?: () => void;
  /** Optional test hook executed inside the DB v1->v2 `onupgradeneeded` transaction (or before the file store's upgrade write) before commit. */
  readonly onUpgradeHook?: () => void;
  /** Desktop runtime core bridge; when omitted `globalThis.__TAURI__` is probed. `null` forces the Web path. */
  readonly tauriBridge?: TauriCoreBridge | null;
}

/* ------------------------------------------------------------------ */
/* Transactional record store (shared by IndexedDB and memory backends) */
/* ------------------------------------------------------------------ */

type TxMode = 'readonly' | 'readwrite';

interface TxHandle {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

interface TxStore {
  /** Runs `body` inside one transaction and resolves only once that transaction commits. */
  transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T>;
  close(): void;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

class IndexedDbTxStore implements TxStore {
  constructor(private readonly db: IDBDatabase) {}

  transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = this.db.transaction(STORE_NAME, mode);
      } catch (err) {
        reject(err);
        return;
      }
      let settled = false;
      let bodyDone = false;
      let bodyFailed = false;
      let bodyError: unknown = null;
      let value: T | undefined = undefined;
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
      let completed = false;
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
        get: (key) => request(tx.objectStore(STORE_NAME).get(key)),
        put: async (key, val) => {
          await request(tx.objectStore(STORE_NAME).put(val, key));
        },
        delete: async (key) => {
          await request(tx.objectStore(STORE_NAME).delete(key));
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
/* Transactional file store (desktop: one atomically replaced JSON)    */
/* ------------------------------------------------------------------ */

/** On-disk envelope version written by this build (`{ formatVersion, squadron, checkpoint, backupV1 }`). */
export const FILE_STORE_FORMAT_VERSION = 2;
/** On-disk envelope version written by the v0.4 V3 file store (`{ formatVersion: 3, squadron, checkpoint, backupV1, backupV2 }`). */
export const FILE_STORE_FORMAT_VERSION_V3 = 3;

/**
 * Persistence port behind `FileTxStore`: the native store commands
 * (`fs_store_read` / `fs_store_write_atomic`) as plain async methods, so the transactional
 * core runs in Node tests without a Tauri runtime.
 */
export interface FileStoreBridge {
  /** Raw store document, or `null` when no store exists yet. Rejects when the store is unreadable. */
  readStore(): Promise<string | null>;
  /** Atomically replaces the store document; rejects without touching the primary on I/O failure. */
  writeStoreAtomic(payload: string): Promise<void>;
}

export type FileStoreErrorReason = 'load' | 'upgrade' | 'write';

/** Raised for an unreadable or corrupt store, a failed one-shot upgrade, or a rejected commit write. */
export class FileStoreError extends Error {
  constructor(
    message: string,
    readonly reason: FileStoreErrorReason,
  ) {
    super(message);
    this.name = 'FileStoreError';
  }
}

function errorDetail(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function tauriFileStoreBridge(core: TauriCoreBridge): FileStoreBridge {
  return {
    readStore: () => core.invoke<string | null>(TauriStoreCommands.read),
    writeStoreAtomic: (payload) => core.invoke<void>(TauriStoreCommands.writeAtomic, { payload }),
  };
}

type FileRecords = Map<string, unknown>;

function serializeFileStore(records: FileRecords): string {
  return JSON.stringify({
    formatVersion: FILE_STORE_FORMAT_VERSION,
    squadron: records.get(SQUADRON_SAVE_KEY) ?? null,
    checkpoint: records.get(RUN_CHECKPOINT_KEY) ?? null,
    backupV1: records.get(SQUADRON_BACKUP_V1_KEY) ?? null,
  });
}

function present(v: unknown): unknown {
  return v === null ? undefined : v;
}

interface DecodedFileStore {
  readonly records: FileRecords;
  /** A non-V2 checkpoint was retired while loading (mirrors the IndexedDB v1->v2 upgrade). */
  readonly retiredV1Checkpoint: boolean;
  /** The document is not a canonical envelope (legacy form or migrated records) and is rewritten on load. */
  readonly needsRewrite: boolean;
}

/**
 * Decodes the on-disk document. `null` is a fresh store and a canonical envelope is taken
 * as-is. Legacy payloads — a raw or export-enveloped V1/V2 save, or an envelope holding V1
 * records — are upgraded with the IndexedDB DB v1->v2 semantics: the raw V1 record is kept
 * as `backupV1`, `migrateV1toV2` runs once, and any non-V2 checkpoint is retired with its
 * ownerRunId tombstoned. Unparseable or unrecognized documents raise `FileStoreError`
 * instead of being mistaken for an empty store.
 */
function decodeFileStore(raw: string | null): DecodedFileStore {
  const records: FileRecords = new Map();
  if (raw === null) return { records, retiredV1Checkpoint: false, needsRewrite: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new FileStoreError(`Save store is corrupt (unparseable JSON): ${errorDetail(err)}`, 'load');
  }
  if (!isRecord(parsed)) throw new FileStoreError('Save store is corrupt: not a JSON object', 'load');

  let squadron: unknown;
  let checkpoint: unknown = undefined;
  let needsRewrite = true;
  if (parsed.formatVersion !== undefined) {
    if (parsed.formatVersion !== FILE_STORE_FORMAT_VERSION) {
      throw new FileStoreError(`Save store format version ${String(parsed.formatVersion)} is not supported`, 'load');
    }
    if (!('squadron' in parsed) && !('checkpoint' in parsed)) {
      throw new FileStoreError('Save store is corrupt: envelope without records', 'load');
    }
    squadron = present(parsed.squadron);
    checkpoint = present(parsed.checkpoint);
    const backupV1 = present(parsed.backupV1);
    if (backupV1 !== undefined) records.set(SQUADRON_BACKUP_V1_KEY, backupV1);
    needsRewrite = false;
  } else if (parsed.format === SAVE_EXPORT_FORMAT) {
    if (!isRecord(parsed.save)) throw new FileStoreError('Save store is corrupt: export envelope without a save', 'load');
    squadron = parsed.save;
  } else if (parsed.schemaVersion === 1 || parsed.schemaVersion === 2) {
    squadron = parsed;
  } else {
    throw new FileStoreError('Save store is corrupt: unrecognized save document', 'load');
  }

  if (isRecord(squadron) && typeof squadron.schemaVersion === 'number' && squadron.schemaVersion > 2) {
    throw new FileStoreError(
      `Save store squadron schema version ${String(squadron.schemaVersion)} is not supported`,
      'load',
    );
  }

  let retiredOwnerId: string | null = null;
  let retiredV1Checkpoint = false;
  if (checkpoint !== undefined && (!isRecord(checkpoint) || checkpoint.schemaVersion !== 2)) {
    // Retire any non-V2 checkpoint without double-paying; its owner is tombstoned below.
    retiredOwnerId = extractCheckpointOwnerRunId(checkpoint);
    checkpoint = undefined;
    retiredV1Checkpoint = true;
    needsRewrite = true;
  }
  if (isRecord(squadron) && squadron.schemaVersion === 1) {
    // Copy the raw V1 record to the backup and run the one-shot monotonic V1 -> V2 migration.
    records.set(SQUADRON_BACKUP_V1_KEY, squadron);
    const migrated = migrateV1toV2(squadron);
    squadron = migrated === null ? undefined : appendSettledRunId(migrated, retiredOwnerId);
    needsRewrite = true;
  } else if (retiredOwnerId !== null) {
    const save = migrateSquadronSave(squadron);
    if (save !== null) {
      squadron = appendSettledRunId(save, retiredOwnerId);
      needsRewrite = true;
    }
  }
  if (squadron !== undefined) records.set(SQUADRON_SAVE_KEY, squadron);
  if (checkpoint !== undefined) records.set(RUN_CHECKPOINT_KEY, checkpoint);
  return { records, retiredV1Checkpoint, needsRewrite };
}

/**
 * `TxStore` over one JSON document. Transactions are serialized through a promise queue
 * and run against a cloned candidate; the candidate is published only after
 * `writeStoreAtomic` acknowledges, so a rejected write (or a throwing callback) leaves both
 * the in-memory state and the stored document at the last commit.
 */
class FileTxStore implements TxStore {
  private tail: Promise<unknown> = Promise.resolve();
  private records: FileRecords | null = null;
  private committedJson: string | null = null;
  private retiredV1Checkpoint = false;
  private closed = false;

  constructor(
    private readonly bridge: FileStoreBridge,
    private readonly onUpgradeHook?: () => void,
  ) {}

  /** Loads (and upgrades) the document before any transaction; rejects without publishing on failure. */
  open(): Promise<boolean> {
    const run = this.tail.then(async () => {
      if (this.closed) throw new Error('Storage adapter is closed');
      await this.ensureLoaded();
      return this.retiredV1Checkpoint;
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    const run = this.tail.then(async () => {
      if (this.closed) throw new Error('Storage adapter is closed');
      const committed = await this.ensureLoaded();
      const candidate: FileRecords = structuredClone(committed);
      const handle: TxHandle = {
        get: async (key) => {
          const v = candidate.get(key);
          return v === undefined ? undefined : structuredClone(v);
        },
        put: async (key, val) => {
          candidate.set(key, structuredClone(val));
        },
        delete: async (key) => {
          candidate.delete(key);
        },
      };
      const value = await body(handle);
      if (mode === 'readwrite') {
        const json = serializeFileStore(candidate);
        // An unchanged candidate (e.g. a refused mutation) needs no disk round-trip.
        if (json !== this.committedJson) {
          try {
            await this.bridge.writeStoreAtomic(json);
          } catch (err) {
            throw new FileStoreError(`Save store write failed: ${errorDetail(err)}`, 'write');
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
      throw new FileStoreError(`Save store could not be read: ${errorDetail(err)}`, 'load');
    }
    const decoded = decodeFileStore(raw);
    const records = decoded.records;
    const json = serializeFileStore(records);
    if (decoded.needsRewrite) {
      try {
        this.onUpgradeHook?.();
        await this.bridge.writeStoreAtomic(json);
      } catch (err) {
        throw new FileStoreError(`Save store upgrade failed: ${errorDetail(err)}`, 'upgrade');
      }
    }
    this.records = records;
    this.committedJson = json;
    this.retiredV1Checkpoint = decoded.retiredV1Checkpoint;
    return records;
  }
}

/* ------------------------------------------------------------------ */
/* Validation helpers                                                  */
/* ------------------------------------------------------------------ */

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function numRecord(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (isRecord(v)) {
    for (const [k, x] of Object.entries(v)) if (typeof x === 'number' && Number.isFinite(x)) out[k] = x;
  }
  return out;
}

function isTechTier(v: unknown): v is TechTier {
  return v === 1 || v === 2 || v === 3;
}

function unionAll<T>(a: readonly T[], b: readonly T[]): T[] {
  return Array.from(new Set<T>([...a, ...b]));
}

const LEGACY_MASTERY_NODE_MAP: Readonly<Record<string, string>> = {
  mastery_rail_n1: 'mastery_flamer_n1',
  mastery_rail_n2: 'mastery_flamer_n2',
  mastery_rail_n3: 'mastery_flamer_n3',
  mastery_rail_n4: 'mastery_flamer_n4',
  mastery_rail_n5: 'mastery_flamer_n5',
};

const LEGACY_HAMMER_ID_MAP: Readonly<Record<string, string>> = {
  ham1_rail_ricochet: 'ham1_flamer_hydra_sweep',
  ham1_rail_rupture: 'ham1_flamer_crown_nova',
  ham1_rail_twin_bore: 'ham1_flamer_twin_core',
  ham2_rail_executioner: 'ham2_flamer_scorch_trail',
  ham2_rail_hyper_resonance: 'ham2_flamer_dragon_focus',
  ham2_rail_tungsten_core: 'ham2_flamer_solar_crown',
};

/** Maps legacy v0.4 `'wpn_rail'` → `'wpn_flamer'` and validates known `WeaponId`s. */
export function migrateLegacyWeaponId(raw: unknown): WeaponId | null {
  if (typeof raw !== 'string') return null;
  if (raw === 'wpn_rail') return 'wpn_flamer';
  return Object.hasOwn(WEAPONS, raw) ? (raw as WeaponId) : null;
}

/** Maps legacy `'mastery_rail_n1'..'mastery_rail_n5'` → `'mastery_flamer_n1'..'mastery_flamer_n5'`. */
export function migrateLegacyMasteryNodeId(id: string): string {
  return Object.hasOwn(LEGACY_MASTERY_NODE_MAP, id) ? LEGACY_MASTERY_NODE_MAP[id]! : id;
}

/** Maps legacy `'ham1_rail_*'` / `'ham2_rail_*'` hammer IDs onto their v0.5 `'wpn_flamer'` equivalents. */
export function migrateLegacyHammerId(id: string): string {
  if (Object.hasOwn(LEGACY_HAMMER_ID_MAP, id)) return LEGACY_HAMMER_ID_MAP[id]!;
  if (id.startsWith('ham1_rail_')) return 'ham1_flamer_hydra_sweep';
  if (id.startsWith('ham2_rail_')) return 'ham2_flamer_scorch_trail';
  return id;
}

function migrateUnlockedWeaponList(raw: unknown, required: readonly WeaponId[]): WeaponId[] {
  const mapped = strArray(raw).map((entry) => (entry === 'wpn_rail' ? 'wpn_flamer' : entry)) as WeaponId[];
  return unionAll(mapped, required);
}

function migrateWeaponMasteryXp(raw: unknown): Partial<Record<WeaponId, number>> {
  const out: Partial<Record<WeaponId, number>> = {};
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const id = migrateLegacyWeaponId(k);
    if (id === null) continue;
    out[id] = out[id] === undefined ? v : Math.max(out[id], v);
  }
  return out;
}

function migrateResolvedLoadoutWeapons(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  const primaryLegacy = raw.primaryWeaponId === 'wpn_rail';
  const secondaryLegacy = raw.secondaryWeaponId === 'wpn_rail';
  if (!primaryLegacy && !secondaryLegacy) return raw;
  return {
    ...raw,
    ...(primaryLegacy ? { primaryWeaponId: 'wpn_flamer' } : {}),
    ...(secondaryLegacy ? { secondaryWeaponId: 'wpn_flamer' } : {}),
  };
}

function migrateCheckpointWorldSnapshot(raw: unknown): unknown {
  if (!isRecord(raw) || !Array.isArray(raw.players)) return raw;
  let changed = false;
  const players = raw.players.map((p: unknown) => {
    if (!isRecord(p)) return p;
    let pChanged = false;
    const nextLoadout = migrateResolvedLoadoutWeapons(p.loadout);
    if (nextLoadout !== p.loadout) pChanged = true;

    let nextHammers = p.hammers;
    if (Array.isArray(p.hammers)) {
      let hammersChanged = false;
      const mappedHammers = p.hammers.map((h: unknown) => {
        if (!isRecord(h)) return h;
        const nextWeaponId = h.weaponId === 'wpn_rail' ? 'wpn_flamer' : h.weaponId;
        const nextHammerId = typeof h.hammerId === 'string' ? migrateLegacyHammerId(h.hammerId) : h.hammerId;
        if (nextWeaponId === h.weaponId && nextHammerId === h.hammerId) return h;
        hammersChanged = true;
        return { ...h, weaponId: nextWeaponId, hammerId: nextHammerId };
      });
      if (hammersChanged) {
        nextHammers = mappedHammers;
        pChanged = true;
      }
    }
    if (!pChanged) return p;
    changed = true;
    return { ...p, loadout: nextLoadout, hammers: nextHammers };
  });
  return changed ? { ...raw, players } : raw;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nowIso(): string {
  return new Date().toISOString();
}

function extractCheckpointOwnerRunId(raw: unknown): string | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.ownerRunId === 'string' && raw.ownerRunId.length > 0) return raw.ownerRunId;
  if (typeof raw.runId === 'string' && raw.runId.length > 0) return raw.runId;
  return null;
}

function appendSettledRunId(save: SquadronSaveV2, runId: string | null): SquadronSaveV2 {
  if (runId === null || save.settledRunIds.includes(runId)) return save;
  return {
    ...save,
    settledRunIds: unionAll(save.settledRunIds, [runId]).slice(-MAX_SETTLED_RUN_IDS),
  };
}

/* ------------------------------------------------------------------ */
/* Rewards                                                             */
/* ------------------------------------------------------------------ */

export const EMPTY_REWARDS: BankedRunRewards = {
  salvage: 0,
  squadronXp: 0,
  blueprintFragments: 0,
  blueprintFragmentProgress: {},
  newBlueprints: [],
  clearedBossIds: [],
  reachedBossIds: [],
  weaponMasteryXp: {},
  completedContractIds: [],
  trueClear: false,
};

interface CreditRewardsOptions {
  readonly updatedAtIso?: string;
  /** Pay +40 one-time Boss-Reach XP per newly-reached boss (false on abort or boss_practice). */
  readonly payReachXp: boolean;
}

/**
 * Credits `total − credited` onto `base`. Banked reward counters are cumulative for a run,
 * so the delta is what has not been paid yet; list-shaped rewards are set unions.
 */
function creditRewards(
  base: SquadronSaveV2,
  total: BankedRunRewards,
  credited: BankedRunRewards,
  opts: CreditRewardsOptions,
): SquadronSaveV2 {
  const progress: Partial<Record<BlueprintId, number>> = { ...base.blueprintFragmentProgress };
  for (const id of Object.keys(total.blueprintFragmentProgress) as BlueprintId[]) {
    const gain = Math.max(0, (total.blueprintFragmentProgress[id] ?? 0) - (credited.blueprintFragmentProgress[id] ?? 0));
    if (gain > 0) progress[id] = (progress[id] ?? 0) + gain;
  }

  const totalMastery = total.weaponMasteryXp ?? {};
  const creditedMastery = credited.weaponMasteryXp ?? {};
  const emptyMastery: WeaponMasteryEntry = { xp: 0, unlockedNodeIds: [] };
  const mastery: Record<WeaponId, WeaponMasteryEntry> = {
    wpn_spread: { ...base.weaponMastery.wpn_spread },
    wpn_flame: { ...base.weaponMastery.wpn_flame },
    wpn_beam: { ...base.weaponMastery.wpn_beam },
    wpn_seeker: { ...(base.weaponMastery.wpn_seeker ?? emptyMastery) },
    wpn_flamer: { ...(base.weaponMastery.wpn_flamer ?? emptyMastery) },
  };
  for (const id of Object.keys(totalMastery) as WeaponId[]) {
    if (mastery[id] === undefined) continue;
    const gain = Math.max(0, (totalMastery[id] ?? 0) - (creditedMastery[id] ?? 0));
    if (gain > 0) mastery[id] = { ...mastery[id], xp: mastery[id].xp + gain };
  }

  const completedContracts = unionAll(base.contracts.completedIds, total.completedContractIds ?? []);
  const armedId =
    base.contracts.armedId !== null && completedContracts.includes(base.contracts.armedId)
      ? null
      : base.contracts.armedId;

  const contractLiveries: LiveryId[] = [];
  for (const cid of total.completedContractIds ?? []) {
    const cdef = getContractDef(cid);
    if (cdef !== undefined && cdef.rewardLiveryId !== null) contractLiveries.push(cdef.rewardLiveryId);
  }
  const unlockedLiveries =
    contractLiveries.length > 0 ? unionAll(base.unlockedLiveries, contractLiveries) : base.unlockedLiveries;

  let reachXpBonus = 0;
  let reachXpPaidBossIds = base.reachXpPaidBossIds;
  if (opts.payReachXp && total.reachedBossIds.length > 0) {
    const newlyPaid = total.reachedBossIds.filter((id) => !base.reachXpPaidBossIds.includes(id));
    if (newlyPaid.length > 0) {
      reachXpBonus = newlyPaid.length * BOSS_REACH_XP_BONUS;
      reachXpPaidBossIds = unionAll(base.reachXpPaidBossIds, newlyPaid);
    }
  }

  return applyMilestoneUnlocks({
    ...base,
    updatedAtIso: opts.updatedAtIso ?? nowIso(),
    salvage: base.salvage + Math.max(0, total.salvage - credited.salvage),
    squadronXp: base.squadronXp + Math.max(0, total.squadronXp - credited.squadronXp) + reachXpBonus,
    blueprintFragments: base.blueprintFragments + Math.max(0, total.blueprintFragments - credited.blueprintFragments),
    blueprintFragmentProgress: progress,
    unlockedBlueprints: unionAll(base.unlockedBlueprints, total.newBlueprints),
    clearedBossIds: unionAll(base.clearedBossIds, total.clearedBossIds),
    reachedBossIds: unionAll(base.reachedBossIds, total.reachedBossIds),
    reachXpPaidBossIds,
    weaponMastery: mastery,
    unlockedLiveries,
    contracts: { armedId, completedIds: completedContracts },
    threatRankUnlocked: base.threatRankUnlocked || total.trueClear === true,
  });
}

function migrateRewards(raw: unknown): BankedRunRewards {
  if (!isRecord(raw)) return EMPTY_REWARDS;
  return {
    salvage: num(raw.salvage, 0),
    squadronXp: num(raw.squadronXp, 0),
    blueprintFragments: num(raw.blueprintFragments, 0),
    blueprintFragmentProgress: numRecord(raw.blueprintFragmentProgress) as Partial<Record<BlueprintId, number>>,
    newBlueprints: strArray(raw.newBlueprints) as BlueprintId[],
    clearedBossIds: strArray(raw.clearedBossIds) as BossId[],
    reachedBossIds: strArray(raw.reachedBossIds) as BossId[],
    weaponMasteryXp: migrateWeaponMasteryXp(raw.weaponMasteryXp),
    completedContractIds: strArray(raw.completedContractIds) as ContractId[],
    trueClear: bool(raw.trueClear, false),
  };
}

/* ------------------------------------------------------------------ */
/* Squadron save: defaults & V1 -> V2 lossless migration               */
/* ------------------------------------------------------------------ */

const MODULE_SLOTS: readonly ModuleSlot[] = ['shield_core', 'wingman', 'ordnance', 'avionics'];
const SCREEN_SHAKE_MODES: readonly ScreenShakeMode[] = ['full', 'reduced', 'off'];
const COLOR_BLIND_MODES: readonly ColorBlindMode[] = ['off', 'deuteranopia', 'protanopia', 'tritanopia', 'high_contrast'];
const GRAPHICS_QUALITIES: readonly GraphicsQuality[] = ['auto', 'high', 'balanced', 'retro'];
const DISPLAY_SCALE_MODES: readonly DisplayScaleMode[] = ['auto', 'sharp_fit', 'integer'];
/**
 * v0.8 presentation policy revision. Saves without it persisted the old `'sharp_fit'` default, which is
 * moved to `'auto'` exactly once; afterwards an explicit `'sharp_fit'` choice is kept.
 */
const DISPLAY_SCALE_MODE_REV = 1;
const MODULE_TIERS: readonly ModuleTier[] = ['standard', 'military', 'prototype'];

const DEFAULT_SETTINGS: UserSettingsSave = {
  alwaysShowHitbox: false,
  screenShake: 'full',
  reducedFlash: false,
  playerFireOpacity: 1,
  colorBlindMode: 'off',
  audioAlertBanners: true,
  defaultAutofire: true,
  stickDeadzone: 0.15,
  masterVolume: 0.8,
  musicVolume: 0.6,
  sfxVolume: 0.8,
  muted: false,
  graphicsQuality: 'auto',
  displayScaleMode: 'auto',
  displayScaleModeRev: DISPLAY_SCALE_MODE_REV,
  keyBindings: {},
};

function createDefaultMastery(): Record<WeaponId, WeaponMasteryEntry> {
  return {
    wpn_spread: { xp: 0, unlockedNodeIds: [] },
    wpn_flame: { xp: 0, unlockedNodeIds: [] },
    wpn_beam: { xp: 0, unlockedNodeIds: [] },
    wpn_seeker: { xp: 0, unlockedNodeIds: [] },
    wpn_flamer: { xp: 0, unlockedNodeIds: [] },
  };
}

export function createDefaultSquadronSave(): SquadronSaveV2 {
  const loadout: PilotLoadout = {
    airframeId: 'chassis_balanced',
    primaryWeaponId: 'wpn_spread',
    primaryEvolutionId: null,
    secondaryWeaponId: null,
    secondaryEvolutionId: null,
    modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
  };
  return {
    schemaVersion: 2,
    updatedAtIso: nowIso(),
    writerBuild: WRITER_BUILD,
    salvage: 0,
    squadronXp: 0,
    squadronRank: 1,
    techTier: 1,
    blueprintFragments: 0,
    blueprintFragmentProgress: {},
    unlockedBlueprints: [],
    unlockedAirframes: ['chassis_balanced'],
    secondaryHardpointUnlocked: false,
    unlockedWeapons: [...STARTER_WEAPONS],
    unlockedEvolutions: [],
    unlockedModules: {},
    unlockedActCiphers: 0,
    unlockedBossPractice: [],
    clearedBossIds: [],
    reachedBossIds: [],
    reachXpPaidBossIds: [],
    settledRunIds: [],
    p1Loadout: loadout,
    p2Loadout: loadout,
    coopModeEnabled: false,
    loadoutPresets: [],
    weaponMastery: createDefaultMastery(),
    unlockedLiveries: [...DEFAULT_LIVERIES],
    equippedLiveries: [DEFAULT_LIVERIES[0], DEFAULT_LIVERIES[1]],
    contracts: { armedId: null, completedIds: [] },
    bestSectorTicks: {},
    bestCampaignTicks: null,
    threatRankUnlocked: false,
    maxThreatCleared: 0,
    settings: { ...DEFAULT_SETTINGS, keyBindings: {} },
    stats: { totalSorties: 0, bestScoreSolo: 0, bestScoreCoop: 0, bestSector1Ticks: null, totalFullDismantles: 0 },
  };
}

/** Validates all loadout IDs against `CONTENT_REGISTRY` (stripping unknown / mismatched entries). */
function migrateLoadout(raw: unknown, fallback: PilotLoadout): PilotLoadout {
  if (!isRecord(raw)) return fallback;
  const modules: Record<ModuleSlot, EquippedModuleSlot | null> = { shield_core: null, wingman: null, ordnance: null, avionics: null };
  const rawModules = isRecord(raw.modules) ? raw.modules : {};
  for (const slot of MODULE_SLOTS) {
    const slotRaw = rawModules[slot];
    if (!isRecord(slotRaw) || typeof slotRaw.moduleId !== 'string' || typeof slotRaw.tier !== 'string') continue;
    // A module equipped in the wrong slot (corrupt / hand-edited save) is stripped, not trusted.
    if (MODULES[slotRaw.moduleId as ModuleId]?.slot !== slot) continue;
    if (!MODULE_TIERS.includes(slotRaw.tier as ModuleTier)) continue;
    modules[slot] = { moduleId: slotRaw.moduleId as ModuleId, tier: slotRaw.tier as ModuleTier };
  }
  const airframeId: AirframeId =
    typeof raw.airframeId === 'string' && AIRFRAMES[raw.airframeId as AirframeId] !== undefined
      ? (raw.airframeId as AirframeId)
      : fallback.airframeId;
  const primaryWeaponId: WeaponId = migrateLegacyWeaponId(raw.primaryWeaponId) ?? fallback.primaryWeaponId;
  let primaryEvolutionId: EvolutionId | null =
    typeof raw.primaryEvolutionId === 'string' && EVOLUTIONS[raw.primaryEvolutionId as EvolutionId]?.baseWeaponId === primaryWeaponId
      ? (raw.primaryEvolutionId as EvolutionId)
      : null;
  let secondaryWeaponId: WeaponId | null = migrateLegacyWeaponId(raw.secondaryWeaponId);
  let secondaryEvolutionId: EvolutionId | null =
    typeof raw.secondaryEvolutionId === 'string' &&
    secondaryWeaponId !== null &&
    EVOLUTIONS[raw.secondaryEvolutionId as EvolutionId]?.baseWeaponId === secondaryWeaponId
      ? (raw.secondaryEvolutionId as EvolutionId)
      : null;
  if (secondaryWeaponId === primaryWeaponId) {
    secondaryWeaponId = null;
    secondaryEvolutionId = null;
  }
  if (primaryEvolutionId !== null && EVOLUTIONS[primaryEvolutionId]?.baseWeaponId !== primaryWeaponId) {
    primaryEvolutionId = null;
  }
  return {
    airframeId,
    primaryWeaponId,
    primaryEvolutionId,
    secondaryWeaponId,
    secondaryEvolutionId,
    modules,
  };
}

function migrateSettings(raw: unknown): UserSettingsSave {
  if (!isRecord(raw)) return { ...DEFAULT_SETTINGS, keyBindings: {} };
  const keyBindings: Record<string, readonly string[]> = {};
  if (isRecord(raw.keyBindings)) {
    for (const [action, keys] of Object.entries(raw.keyBindings)) keyBindings[action] = strArray(keys);
  }
  return {
    alwaysShowHitbox: bool(raw.alwaysShowHitbox, DEFAULT_SETTINGS.alwaysShowHitbox),
    screenShake: SCREEN_SHAKE_MODES.includes(raw.screenShake as ScreenShakeMode)
      ? (raw.screenShake as ScreenShakeMode)
      : DEFAULT_SETTINGS.screenShake,
    reducedFlash: bool(raw.reducedFlash, DEFAULT_SETTINGS.reducedFlash),
    playerFireOpacity: Math.round(Math.min(1, Math.max(0.5, num(raw.playerFireOpacity, 1))) * 100) / 100,
    colorBlindMode: COLOR_BLIND_MODES.includes(raw.colorBlindMode as ColorBlindMode)
      ? (raw.colorBlindMode as ColorBlindMode)
      : DEFAULT_SETTINGS.colorBlindMode,
    audioAlertBanners: bool(raw.audioAlertBanners, DEFAULT_SETTINGS.audioAlertBanners),
    defaultAutofire: bool(raw.defaultAutofire, DEFAULT_SETTINGS.defaultAutofire),
    stickDeadzone: num(raw.stickDeadzone, DEFAULT_SETTINGS.stickDeadzone),
    masterVolume: num(raw.masterVolume, DEFAULT_SETTINGS.masterVolume),
    musicVolume: num(raw.musicVolume, DEFAULT_SETTINGS.musicVolume),
    sfxVolume: num(raw.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
    muted: bool(raw.muted, DEFAULT_SETTINGS.muted),
    graphicsQuality: GRAPHICS_QUALITIES.includes(raw.graphicsQuality as GraphicsQuality)
      ? (raw.graphicsQuality as GraphicsQuality)
      : DEFAULT_SETTINGS.graphicsQuality,
    displayScaleMode:
      num(raw.displayScaleModeRev, 0) < DISPLAY_SCALE_MODE_REV && raw.displayScaleMode === 'sharp_fit'
        ? 'auto'
        : DISPLAY_SCALE_MODES.includes(raw.displayScaleMode as DisplayScaleMode)
          ? (raw.displayScaleMode as DisplayScaleMode)
          : DEFAULT_SETTINGS.displayScaleMode,
    displayScaleModeRev: DISPLAY_SCALE_MODE_REV,
    keyBindings,
  };
}

function migrateUnlockedModules(raw: unknown): Partial<Record<ModuleId, readonly ModuleTier[]>> {
  const out: Partial<Record<ModuleId, readonly ModuleTier[]>> = {};
  if (!isRecord(raw)) return out;
  for (const [id, tiers] of Object.entries(raw)) {
    if (CONTENT_REGISTRY.modules[id as ModuleId] === undefined) continue;
    const clean = strArray(tiers).filter((t): t is ModuleTier => MODULE_TIERS.includes(t as ModuleTier));
    if (clean.length > 0) out[id as ModuleId] = Array.from(new Set(clean));
  }
  return out;
}

function migrateMastery(raw: unknown): Record<WeaponId, WeaponMasteryEntry> {
  const out = createDefaultMastery();
  if (!isRecord(raw)) return out;
  for (const [rawKey, entry] of Object.entries(raw)) {
    const wpn = migrateLegacyWeaponId(rawKey);
    if (wpn === null || !isRecord(entry)) continue;
    const xp = Math.max(0, num(entry.xp, 0));
    const remappedNodes = strArray(entry.unlockedNodeIds).map(migrateLegacyMasteryNodeId);
    const prev = out[wpn];
    out[wpn] = {
      xp: Math.max(prev.xp, xp),
      unlockedNodeIds: unionAll(prev.unlockedNodeIds, remappedNodes),
    };
  }
  return out;
}

function migrateNamedPresets(raw: unknown, fallback: PilotLoadout): NamedLoadoutPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: NamedLoadoutPreset[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    if (isRecord(item.loadout)) {
      out.push({
        id: str(item.id, `preset_${i + 1}`),
        name: str(item.name, `PRESET ${i + 1}`),
        loadout: migrateLoadout(item.loadout, fallback),
      });
    } else {
      // Legacy V1 PilotLoadout[] preset shape
      out.push({
        id: `preset_${i + 1}`,
        name: `PRESET ${i + 1}`,
        loadout: migrateLoadout(item, fallback),
      });
    }
  }
  return out;
}

/**
 * One-shot monotonic V1 -> V2 migration.
 * - Grandfathers `secondaryHardpointUnlocked = true` for ALL existing V1 saves.
 * - Runs legacy `applyAirframeAutoUnlocks` ONCE so v0.1-v0.3 clearances keep Valkyrie/Phantom.
 * - Preserves all unlocked module tiers, presets, settled run IDs, and Sector 1 best time.
 * - Validates all loadout IDs against `CONTENT_REGISTRY`.
 */
export function migrateV1toV2(raw: unknown): SquadronSaveV2 | null {
  if (!isRecord(raw) || raw.schemaVersion !== 1) return null;
  const defaults = createDefaultSquadronSave();
  const stats = isRecord(raw.stats) ? raw.stats : {};
  const bestSector1Ticks = typeof stats.bestSector1Ticks === 'number' && Number.isFinite(stats.bestSector1Ticks) ? stats.bestSector1Ticks : null;

  const v1Normalized: SquadronSaveV1 = {
    schemaVersion: 1,
    updatedAtIso: str(raw.updatedAtIso, defaults.updatedAtIso),
    salvage: num(raw.salvage, 0),
    squadronXp: num(raw.squadronXp, 0),
    squadronRank: num(raw.squadronRank, 1),
    techTier: isTechTier(raw.techTier) ? raw.techTier : 1,
    blueprintFragments: num(raw.blueprintFragments, 0),
    blueprintFragmentProgress: numRecord(raw.blueprintFragmentProgress) as Partial<Record<BlueprintId, number>>,
    unlockedBlueprints: strArray(raw.unlockedBlueprints) as BlueprintId[],
    unlockedAirframes: strArray(raw.unlockedAirframes) as AirframeId[],
    secondaryHardpointUnlocked: true,
    unlockedWeapons: migrateUnlockedWeaponList(raw.unlockedWeapons, STARTER_WEAPONS),
    unlockedEvolutions: strArray(raw.unlockedEvolutions) as EvolutionId[],
    unlockedModules: migrateUnlockedModules(raw.unlockedModules),
    unlockedActCiphers: num(raw.unlockedActCiphers, 0),
    unlockedBossPractice: strArray(raw.unlockedBossPractice) as BossId[],
    clearedBossIds: strArray(raw.clearedBossIds) as BossId[],
    reachedBossIds: strArray(raw.reachedBossIds) as BossId[],
    settledRunIds: strArray(raw.settledRunIds).slice(-MAX_SETTLED_RUN_IDS),
    p1Loadout: migrateLoadout(raw.p1Loadout, defaults.p1Loadout),
    p2Loadout: migrateLoadout(raw.p2Loadout, defaults.p2Loadout),
    coopModeEnabled: bool(raw.coopModeEnabled, false),
    loadoutPresets: [],
    settings: migrateSettings(raw.settings),
    stats: {
      totalSorties: num(stats.totalSorties, 0),
      bestScoreSolo: num(stats.bestScoreSolo, 0),
      bestScoreCoop: num(stats.bestScoreCoop, 0),
      bestSector1Ticks,
      totalFullDismantles: num(stats.totalFullDismantles, 0),
    },
  };

  // One-shot legacy grandfathering for v0.1-v0.3 saves ONLY (never invoked in live v1.0 code).
  const grandfathered = applyAirframeAutoUnlocks(v1Normalized);

  const bestSectorTicks: Partial<Record<SectorId, number>> =
    bestSector1Ticks !== null ? { sec_1_emerald_foothills: bestSector1Ticks } : {};

  return applyMilestoneUnlocks({
    schemaVersion: 2,
    updatedAtIso: grandfathered.updatedAtIso,
    writerBuild: WRITER_BUILD,
    salvage: grandfathered.salvage,
    squadronXp: grandfathered.squadronXp,
    squadronRank: grandfathered.squadronRank,
    techTier: grandfathered.techTier,
    blueprintFragments: grandfathered.blueprintFragments,
    blueprintFragmentProgress: grandfathered.blueprintFragmentProgress,
    unlockedBlueprints: grandfathered.unlockedBlueprints,
    unlockedAirframes: grandfathered.unlockedAirframes,
    secondaryHardpointUnlocked: true, // Grandfathered for ALL existing V1 saves
    unlockedWeapons: grandfathered.unlockedWeapons,
    unlockedEvolutions: grandfathered.unlockedEvolutions,
    unlockedModules: grandfathered.unlockedModules,
    unlockedActCiphers: grandfathered.unlockedActCiphers,
    unlockedBossPractice: grandfathered.unlockedBossPractice,
    clearedBossIds: grandfathered.clearedBossIds,
    reachedBossIds: grandfathered.reachedBossIds,
    reachXpPaidBossIds: [...grandfathered.reachedBossIds],
    settledRunIds: grandfathered.settledRunIds,
    p1Loadout: grandfathered.p1Loadout,
    p2Loadout: grandfathered.p2Loadout,
    coopModeEnabled: grandfathered.coopModeEnabled,
    loadoutPresets: migrateNamedPresets(raw.loadoutPresets, defaults.p1Loadout),
    weaponMastery: createDefaultMastery(),
    unlockedLiveries: [...DEFAULT_LIVERIES],
    equippedLiveries: [DEFAULT_LIVERIES[0], DEFAULT_LIVERIES[1]],
    contracts: { armedId: null, completedIds: [] },
    bestSectorTicks,
    bestCampaignTicks: null,
    threatRankUnlocked: false,
    maxThreatCleared: 0,
    settings: grandfathered.settings,
    stats: grandfathered.stats,
  });
}

/**
 * Validates/migrates a raw `squadron_save` record (V1 or V2) to `SquadronSaveV2`.
 * Unknown versions and non-objects yield `null`; individual corrupt or missing fields
 * fall back to defaults so one bad field never wipes the whole squadron.
 */
export function migrateSquadronSave(raw: unknown): SquadronSaveV2 | null {
  if (!isRecord(raw)) return null;
  if (raw.schemaVersion === 1) return migrateV1toV2(raw);
  if (raw.schemaVersion !== 2) return null;

  const defaults = createDefaultSquadronSave();
  const stats = isRecord(raw.stats) ? raw.stats : {};
  const bestSector1Ticks =
    typeof stats.bestSector1Ticks === 'number' && Number.isFinite(stats.bestSector1Ticks) ? stats.bestSector1Ticks : null;
  const rawBestSectorTicks = numRecord(raw.bestSectorTicks) as Partial<Record<SectorId, number>>;
  if (bestSector1Ticks !== null && rawBestSectorTicks.sec_1_emerald_foothills === undefined) {
    rawBestSectorTicks.sec_1_emerald_foothills = bestSector1Ticks;
  }

  const rawContracts = isRecord(raw.contracts) ? raw.contracts : {};
  const unlockedLiveries = unionAll(strArray(raw.unlockedLiveries).filter(isLiveryId), DEFAULT_LIVERIES);
  const rawEquipped = Array.isArray(raw.equippedLiveries) ? raw.equippedLiveries : [];
  const equippedLiveries: readonly [LiveryId, LiveryId] = [
    isLiveryId(rawEquipped[0]) && unlockedLiveries.includes(rawEquipped[0]) ? rawEquipped[0] : DEFAULT_LIVERIES[0],
    isLiveryId(rawEquipped[1]) && unlockedLiveries.includes(rawEquipped[1]) ? rawEquipped[1] : DEFAULT_LIVERIES[1],
  ];

  const reachedBossIds = strArray(raw.reachedBossIds) as BossId[];
  const reachXpPaidBossIds = Array.isArray(raw.reachXpPaidBossIds)
    ? (strArray(raw.reachXpPaidBossIds) as BossId[])
    : [...reachedBossIds];

  return applyMilestoneUnlocks({
    schemaVersion: 2,
    updatedAtIso: str(raw.updatedAtIso, defaults.updatedAtIso),
    writerBuild: str(raw.writerBuild, WRITER_BUILD),
    salvage: num(raw.salvage, 0),
    squadronXp: num(raw.squadronXp, 0),
    squadronRank: num(raw.squadronRank, 1),
    techTier: isTechTier(raw.techTier) ? raw.techTier : 1,
    blueprintFragments: num(raw.blueprintFragments, 0),
    blueprintFragmentProgress: numRecord(raw.blueprintFragmentProgress) as Partial<Record<BlueprintId, number>>,
    unlockedBlueprints: strArray(raw.unlockedBlueprints) as BlueprintId[],
    unlockedAirframes: strArray(raw.unlockedAirframes) as AirframeId[],
    secondaryHardpointUnlocked: bool(raw.secondaryHardpointUnlocked, false),
    unlockedWeapons: migrateUnlockedWeaponList(raw.unlockedWeapons, STARTER_WEAPONS),
    unlockedEvolutions: strArray(raw.unlockedEvolutions) as EvolutionId[],
    unlockedModules: migrateUnlockedModules(raw.unlockedModules),
    unlockedActCiphers: num(raw.unlockedActCiphers, 0),
    unlockedBossPractice: strArray(raw.unlockedBossPractice) as BossId[],
    clearedBossIds: strArray(raw.clearedBossIds) as BossId[],
    reachedBossIds,
    reachXpPaidBossIds,
    settledRunIds: strArray(raw.settledRunIds).slice(-MAX_SETTLED_RUN_IDS),
    p1Loadout: migrateLoadout(raw.p1Loadout, defaults.p1Loadout),
    p2Loadout: migrateLoadout(raw.p2Loadout, defaults.p2Loadout),
    coopModeEnabled: bool(raw.coopModeEnabled, false),
    loadoutPresets: migrateNamedPresets(raw.loadoutPresets, defaults.p1Loadout),
    weaponMastery: migrateMastery(raw.weaponMastery),
    unlockedLiveries,
    equippedLiveries,
    contracts: {
      armedId: typeof rawContracts.armedId === 'string' ? rawContracts.armedId : null,
      completedIds: strArray(rawContracts.completedIds),
    },
    bestSectorTicks: rawBestSectorTicks,
    bestCampaignTicks:
      typeof raw.bestCampaignTicks === 'number' && Number.isFinite(raw.bestCampaignTicks) ? raw.bestCampaignTicks : null,
    threatRankUnlocked: bool(raw.threatRankUnlocked, false),
    maxThreatCleared: Math.max(0, num(raw.maxThreatCleared, 0)),
    settings: migrateSettings(raw.settings),
    stats: {
      totalSorties: num(stats.totalSorties, 0),
      bestScoreSolo: num(stats.bestScoreSolo, 0),
      bestScoreCoop: num(stats.bestScoreCoop, 0),
      bestSector1Ticks,
      totalFullDismantles: num(stats.totalFullDismantles, 0),
    },
  });
}

/* ------------------------------------------------------------------ */
/* Checkpoint validation & migration                                   */
/* ------------------------------------------------------------------ */

function isWeaponLevelVal(v: unknown): v is WeaponLevel {
  return v === 1 || v === 2 || v === 3 || v === 4 || v === 5 || v === 6;
}

function isDraftKindVal(v: unknown): v is DraftKind {
  return v === 'boon' || v === 'hammer_1' || v === 'hammer_2';
}

function decodeRunRules(raw: unknown): RunRules {
  if (!isRecord(raw)) return DEFAULT_RUN_RULES;
  const kind: SortieKind =
    raw.kind === 'campaign' || raw.kind === 'boss_practice' || raw.kind === 'drop_in' ? raw.kind : 'campaign';
  const practicePhase = raw.practicePhase === 2 ? 2 : raw.practicePhase === 3 ? 3 : 1;
  const maxWeaponLevel: WeaponLevel = isWeaponLevelVal(raw.maxWeaponLevel) ? raw.maxWeaponLevel : 4;
  const initialDraftQueue: DraftKind[] | undefined = Array.isArray(raw.initialDraftQueue)
    ? raw.initialDraftQueue.filter(isDraftKindVal)
    : undefined;
  return {
    kind,
    startSectorIndex: num(raw.startSectorIndex, 0),
    startSegmentIndex: num(raw.startSegmentIndex, 0),
    practicePhase,
    maxSectorIndex: num(raw.maxSectorIndex, 0),
    maxWeaponLevel,
    rewardRateBps: num(raw.rewardRateBps, 10_000),
    rewardsEnabled: bool(raw.rewardsEnabled, true),
    fragmentsEnabled: bool(raw.fragmentsEnabled, true),
    fullClearEligible: bool(raw.fullClearEligible, true),
    threatRank: num(raw.threatRank, 0),
    sortieMultCapBps: num(raw.sortieMultCapBps, 30_000),
    grazeMomentumMaxBps: num(raw.grazeMomentumMaxBps, 15_000),
    armedContractId: typeof raw.armedContractId === 'string' ? raw.armedContractId : null,
    ...(typeof raw.mirrorDisabled === 'boolean' ? { mirrorDisabled: raw.mirrorDisabled } : {}),
    ...(initialDraftQueue !== undefined ? { initialDraftQueue } : {}),
  };
}

function decodeLaunchSpec(
  raw: unknown,
  fallback: {
    mode: RunMode;
    seed: number;
    sectorStart: SectorId;
    p1Loadout: ResolvedPilotLoadout;
    p2Loadout: ResolvedPilotLoadout | null;
    maxSectorIndex: number;
  },
): LaunchRunSpec {
  if (!isRecord(raw)) {
    return {
      rules: { ...DEFAULT_RUN_RULES, maxSectorIndex: fallback.maxSectorIndex },
      seed: fallback.seed,
      mode: fallback.mode,
      sectorStart: fallback.sectorStart,
      startWeaponLevel: 1,
      initialAutofire: [true, true],
      p1Loadout: fallback.p1Loadout,
      p2Loadout: fallback.p2Loadout,
      ownedBlueprints: [],
      alreadyClearedBossIds: [],
      initialRerolls: 0,
    };
  }
  const startWeaponLevel: WeaponLevel = isWeaponLevelVal(raw.startWeaponLevel) ? raw.startWeaponLevel : 1;
  const af = Array.isArray(raw.initialAutofire) ? raw.initialAutofire : [true, true];
  return {
    rules: decodeRunRules(raw.rules),
    seed: num(raw.seed, fallback.seed),
    mode: raw.mode === 'coop' ? 'coop' : raw.mode === 'solo' ? 'solo' : fallback.mode,
    sectorStart: (typeof raw.sectorStart === 'string' ? raw.sectorStart : fallback.sectorStart) as SectorId,
    startWeaponLevel,
    initialAutofire: [Boolean(af[0]), Boolean(af[1])],
    p1Loadout: (isRecord(raw.p1Loadout)
      ? migrateResolvedLoadoutWeapons(raw.p1Loadout)
      : fallback.p1Loadout) as unknown as ResolvedPilotLoadout,
    p2Loadout: (isRecord(raw.p2Loadout)
      ? migrateResolvedLoadoutWeapons(raw.p2Loadout)
      : fallback.p2Loadout) as unknown as ResolvedPilotLoadout | null,
    ownedBlueprints: strArray(raw.ownedBlueprints) as BlueprintId[],
    ...(raw.alreadyClearedBossIds !== undefined
      ? { alreadyClearedBossIds: strArray(raw.alreadyClearedBossIds) as BossId[] }
      : {}),
    initialRerolls: Math.max(0, num(raw.initialRerolls, 0)),
    ...(isRecord(raw.mirrorRanks) ? { mirrorRanks: migrateMirrorRanks(raw.mirrorRanks) } : {}),
  };
}

function decodeCheckpoint(raw: unknown): RunCheckpointV2 | null {
  if (!isRecord(raw) || raw.schemaVersion !== 2) return null;
  if (typeof raw.runId !== 'string' || raw.runId.length === 0) return null;
  if (typeof raw.simSchemaVersion !== 'number' || typeof raw.contentHash !== 'number') return null;
  if (typeof raw.paidThroughSector !== 'number' || raw.paidThroughSector < 0) return null;
  if (raw.mode !== 'solo' && raw.mode !== 'coop') return null;
  if (!isRecord(raw.p1LoadoutSnapshot)) return null;
  if (raw.p2LoadoutSnapshot !== null && !isRecord(raw.p2LoadoutSnapshot)) return null;
  const ownerRunId = typeof raw.ownerRunId === 'string' && raw.ownerRunId.length > 0 ? raw.ownerRunId : raw.runId;
  const retrofitCommands: RetrofitCommand[] = Array.isArray(raw.retrofitCommands)
    ? (raw.retrofitCommands.filter(isRecord) as unknown as RetrofitCommand[])
    : [];
  const nextSectorId = (typeof raw.nextSectorId === 'string' ? raw.nextSectorId : 'sec_1_emerald_foothills') as SectorId;
  const seed = num(raw.seed, 0);
  const p1LoadoutSnapshot = migrateResolvedLoadoutWeapons(raw.p1LoadoutSnapshot) as unknown as ResolvedPilotLoadout;
  const p2LoadoutSnapshot = (raw.p2LoadoutSnapshot !== null && raw.p2LoadoutSnapshot !== undefined
    ? migrateResolvedLoadoutWeapons(raw.p2LoadoutSnapshot)
    : null) as unknown as ResolvedPilotLoadout | null;
  const validMaxSector =
    typeof raw.maxSectorIndex === 'number' && Number.isFinite(raw.maxSectorIndex) && raw.maxSectorIndex >= 0
      ? raw.maxSectorIndex
      : undefined;
  const launchSpec = decodeLaunchSpec(raw.launchSpec, {
    mode: raw.mode as RunMode,
    seed,
    sectorStart: nextSectorId,
    p1Loadout: p1LoadoutSnapshot,
    p2Loadout: p2LoadoutSnapshot,
    maxSectorIndex: validMaxSector ?? 0,
  });
  return {
    schemaVersion: 2,
    ownerRunId,
    runId: raw.runId,
    savedAtIso: str(raw.savedAtIso, ''),
    simSchemaVersion: raw.simSchemaVersion,
    contentHash: raw.contentHash,
    paidThroughSector: raw.paidThroughSector,
    mode: raw.mode as RunMode,
    nextSectorId,
    seed,
    launchSpec,
    p1LoadoutSnapshot,
    p2LoadoutSnapshot,
    worldSnapshot: migrateCheckpointWorldSnapshot(raw.worldSnapshot),
    inputLog: Array.isArray(raw.inputLog) ? raw.inputLog.filter((x): x is number => typeof x === 'number') : [],
    retrofitCommands,
    bankedRewards: migrateRewards(raw.bankedRewards),
    ...(validMaxSector !== undefined ? { maxSectorIndex: validMaxSector } : {}),
  };
}

/**
 * Returns the checkpoint only when it matches the running build's sim schema and content
 * hash; stale, V1, or corrupt checkpoints yield `null`.
 */
export function migrateCheckpoint(raw: unknown, expectedSimSchema: number, expectedContentHash: number): RunCheckpointV2 | null {
  const cp = decodeCheckpoint(raw);
  if (cp === null || cp.simSchemaVersion !== expectedSimSchema || cp.contentHash !== expectedContentHash) return null;
  return cp;
}

/* ------------------------------------------------------------------ */
/* JSON export / import                                                */
/* ------------------------------------------------------------------ */

export function exportSaveJson(save: SquadronSaveV2): string {
  return JSON.stringify({ format: SAVE_EXPORT_FORMAT, schemaVersion: 2, exportedAtIso: nowIso(), save });
}

export function importSaveJson(raw: string): SquadronSaveV2 | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isRecord(parsed) && parsed.format === SAVE_EXPORT_FORMAT) return migrateSquadronSave(parsed.save);
    return migrateSquadronSave(parsed);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Adapter core (backend-agnostic atomic semantics)                    */
/* ------------------------------------------------------------------ */

/**
 * Durable progression is taken from the record read inside the transaction; the caller's
 * snapshot only contributes run statistics and monotonic flags. Hangar purchases or payouts
 * made by another tab (or an earlier checkpoint) can never be overwritten by a stale snapshot.
 */
function mergeSettlementBase(stored: SquadronSaveV2, caller: SquadronSaveV2): SquadronSaveV2 {
  const a = stored.stats;
  const b = caller.stats;
  const bestSectorTicks: Partial<Record<SectorId, number>> = { ...stored.bestSectorTicks };
  for (const id of Object.keys(caller.bestSectorTicks) as SectorId[]) {
    const bv = caller.bestSectorTicks[id];
    if (bv === undefined) continue;
    const av = bestSectorTicks[id];
    bestSectorTicks[id] = av === undefined ? bv : Math.min(av, bv);
  }
  const bestCampaignTicks =
    stored.bestCampaignTicks === null
      ? caller.bestCampaignTicks
      : caller.bestCampaignTicks === null
        ? stored.bestCampaignTicks
        : Math.min(stored.bestCampaignTicks, caller.bestCampaignTicks);
  return {
    ...stored,
    secondaryHardpointUnlocked: stored.secondaryHardpointUnlocked || caller.secondaryHardpointUnlocked,
    unlockedActCiphers: Math.max(stored.unlockedActCiphers, caller.unlockedActCiphers),
    threatRankUnlocked: stored.threatRankUnlocked || caller.threatRankUnlocked,
    maxThreatCleared: Math.max(stored.maxThreatCleared, caller.maxThreatCleared),
    bestSectorTicks,
    bestCampaignTicks,
    stats: {
      totalSorties: Math.max(a.totalSorties, b.totalSorties),
      bestScoreSolo: Math.max(a.bestScoreSolo, b.bestScoreSolo),
      bestScoreCoop: Math.max(a.bestScoreCoop, b.bestScoreCoop),
      bestSector1Ticks:
        a.bestSector1Ticks === null
          ? b.bestSector1Ticks
          : b.bestSector1Ticks === null
            ? a.bestSector1Ticks
            : Math.min(a.bestSector1Ticks, b.bestSector1Ticks),
      totalFullDismantles: Math.max(a.totalFullDismantles, b.totalFullDismantles),
    },
  };
}

abstract class BaseStorageAdapter implements StorageAdapter {
  onTabLockConflict: ((runId: string) => void) | null = null;
  lastResumeRejection: ResumeRejection = 'none';
  abstract readonly isDurable: boolean;
  abstract readonly durabilityWarning: string | null;
  readonly retiredCheckpointNotice: string | null;
  private closed = false;

  constructor(
    protected readonly store: TxStore,
    retiredCheckpointNotice: string | null = null,
  ) {
    this.retiredCheckpointNotice = retiredCheckpointNotice;
  }

  protected abstract acquireTabLock(runId: string): Promise<boolean>;
  protected abstract releaseTabLock(runId: string): void;
  protected abstract dispose(): void;

  async loadSquadron(): Promise<SquadronSaveV2 | null> {
    return this.store.transaction('readonly', async (tx) => migrateSquadronSave(await tx.get(SQUADRON_SAVE_KEY)));
  }

  async saveSquadron(save: SquadronSaveV2): Promise<void> {
    await this.store.transaction('readwrite', async (tx) => {
      await tx.put(SQUADRON_SAVE_KEY, save);
    });
  }

  async commitHangarMutation(fn: (current: SquadronSaveV2) => SquadronSaveV2 | null): Promise<HangarMutationResult> {
    return this.store.transaction('readwrite', async (tx) => {
      const current = migrateSquadronSave(await tx.get(SQUADRON_SAVE_KEY)) ?? createDefaultSquadronSave();
      const candidate = fn(current);
      if (candidate === null) return { ok: false, squadron: current };
      const persisted = applyMilestoneUnlocks({
        ...candidate,
        schemaVersion: 2,
        writerBuild: WRITER_BUILD,
        updatedAtIso: nowIso(),
      });
      await tx.put(SQUADRON_SAVE_KEY, persisted);
      return { ok: true, squadron: persisted };
    });
  }

  async recordBossReached(bossId: BossId): Promise<SquadronSaveV2> {
    return this.store.transaction('readwrite', async (tx) => {
      const current = migrateSquadronSave(await tx.get(SQUADRON_SAVE_KEY)) ?? createDefaultSquadronSave();
      const next = applyMilestoneUnlocks({
        ...current,
        reachedBossIds: unionAll(current.reachedBossIds, [bossId]),
      });
      if (
        next.reachedBossIds.length === current.reachedBossIds.length &&
        next.unlockedBossPractice.length === current.unlockedBossPractice.length &&
        next.techTier === current.techTier
      ) {
        return current;
      }
      const persisted: SquadronSaveV2 = { ...next, updatedAtIso: nowIso() };
      await tx.put(SQUADRON_SAVE_KEY, persisted);
      return persisted;
    });
  }

  async loadCheckpoint(expectedSimSchema: number, expectedContentHash: number): Promise<RunCheckpointV2 | null> {
    return this.store.transaction('readwrite', async (tx) => {
      const raw = await tx.get(RUN_CHECKPOINT_KEY);
      if (raw === undefined) return null;
      const cp = migrateCheckpoint(raw, expectedSimSchema, expectedContentHash);
      const save = migrateSquadronSave(await tx.get(SQUADRON_SAVE_KEY));
      if (cp !== null) {
        if (save === null || (!save.settledRunIds.includes(cp.ownerRunId) && !save.settledRunIds.includes(cp.runId))) {
          return cp;
        }
      }
      // Stale, incompatible, corrupt, or already settled: discard and tombstone ownerRunId atomically.
      const ownerId = extractCheckpointOwnerRunId(raw);
      if (save !== null && ownerId !== null && !save.settledRunIds.includes(ownerId)) {
        await tx.put(SQUADRON_SAVE_KEY, appendSettledRunId(save, ownerId));
      }
      await tx.delete(RUN_CHECKPOINT_KEY);
      return null;
    });
  }

  async commitSectorCheckpoint(req: AtomicCheckpointCommit): Promise<CheckpointCommitResult> {
    const next: RunCheckpointV2 = {
      ...req.checkpoint,
      schemaVersion: 2,
      ownerRunId: req.checkpoint.runId,
    };
    // Claim the lease BEFORE opening the transaction: an IndexedDB transaction must not be
    // held open across the async BroadcastChannel arbitration window.
    const ownsRun = await this.acquireTabLock(next.runId);
    return this.store.transaction('readwrite', async (tx) => {
      const storedSave = migrateSquadronSave(await tx.get(SQUADRON_SAVE_KEY));
      const storedCp = decodeCheckpoint(await tx.get(RUN_CHECKPOINT_KEY));
      const base = storedSave ?? req.squadron;

      // Settled runs never write or pay again.
      if (storedSave !== null && storedSave.settledRunIds.includes(next.runId)) {
        return { ok: false, conflict: 'already_settled', squadron: storedSave };
      }

      // Single-checkpoint durable owner enforcement: reject foreign runs with explicit conflict!
      if (storedCp !== null && storedCp.ownerRunId !== next.runId) {
        return {
          ok: false,
          conflict: 'foreign_checkpoint_owner',
          ownerRunId: storedCp.ownerRunId,
          squadron: base,
        };
      }

      // Idempotent retry of same boundary (or older boundary) by the same owner.
      if (storedCp !== null && storedCp.ownerRunId === next.runId && storedCp.paidThroughSector >= next.paidThroughSector) {
        return { ok: true, paid: false, squadron: base };
      }

      // Another tab owns this run's lease: do not overwrite its checkpoint or payout.
      if (!ownsRun) {
        return { ok: false, conflict: 'tab_lock', squadron: base };
      }

      const credited = storedCp !== null && storedCp.ownerRunId === next.runId ? storedCp.bankedRewards : EMPTY_REWARDS;
      const rewardsEnabled =
        next.launchSpec?.rules?.rewardsEnabled !== false &&
        storedCp?.launchSpec?.rules?.rewardsEnabled !== false;
      const paid = rewardsEnabled
        ? creditRewards(base, next.bankedRewards, credited, {
            updatedAtIso: req.squadron.updatedAtIso,
            payReachXp: true,
          })
        : base;
      if (rewardsEnabled) {
        await tx.put(SQUADRON_SAVE_KEY, paid);
      }
      await tx.put(RUN_CHECKPOINT_KEY, next);
      return { ok: true, paid: rewardsEnabled, squadron: paid };
    });
  }

  async commitSortieSettlement(req: SettlementCommitRequest): Promise<SquadronSaveV2> {
    const settledSave = await this.store.transaction('readwrite', async (tx) => {
      const storedSave = migrateSquadronSave(await tx.get(SQUADRON_SAVE_KEY));
      if (storedSave !== null && storedSave.settledRunIds.includes(req.runId)) return storedSave; // strict no-op
      const storedCp = decodeCheckpoint(await tx.get(RUN_CHECKPOINT_KEY));
      const own = storedCp !== null && storedCp.ownerRunId === req.runId ? storedCp : null;
      const credited = own !== null ? own.bankedRewards : EMPTY_REWARDS;
      const isFinal = req.outcome === 'victory' || req.outcome === 'game_over';
      const rewardsEnabled = req.rewardsEnabled !== false && own?.launchSpec?.rules?.rewardsEnabled !== false;
      if (!rewardsEnabled) {
        // Boss Practice zero-leak contract: never mutate squadron_save!
        if (storedCp !== null && req.deleteCheckpointRunId !== null && storedCp.ownerRunId === req.deleteCheckpointRunId) {
          await tx.delete(RUN_CHECKPOINT_KEY);
        }
        return storedSave ?? req.squadron;
      }
      // Abort banks only the checkpoint's uncredited delta — never post-checkpoint (mid-sector) earnings.
      const eligible = isFinal ? req.rewards : credited;
      const base = storedSave === null ? req.squadron : mergeSettlementBase(storedSave, req.squadron);
      const settled: SquadronSaveV2 = {
        ...creditRewards(base, eligible, credited, { payReachXp: isFinal }),
        settledRunIds: unionAll(base.settledRunIds, [req.runId]).slice(-MAX_SETTLED_RUN_IDS),
      };
      await tx.put(SQUADRON_SAVE_KEY, settled);
      if (storedCp !== null && req.deleteCheckpointRunId !== null && storedCp.ownerRunId === req.deleteCheckpointRunId) {
        await tx.delete(RUN_CHECKPOINT_KEY);
      }
      return settled;
    });
    this.releaseTabLock(req.runId);
    return settledSave;
  }

  async deleteCheckpoint(runId: string): Promise<void> {
    await this.store.transaction('readwrite', async (tx) => {
      const raw: unknown = await tx.get(RUN_CHECKPOINT_KEY);
      if (!isRecord(raw) || (raw.ownerRunId !== runId && raw.runId !== runId)) return;
      const ownerId = extractCheckpointOwnerRunId(raw) ?? runId;
      const storedSave = migrateSquadronSave(await tx.get(SQUADRON_SAVE_KEY));
      if (storedSave !== null && !storedSave.settledRunIds.includes(ownerId)) {
        await tx.put(SQUADRON_SAVE_KEY, appendSettledRunId(storedSave, ownerId));
      }
      await tx.delete(RUN_CHECKPOINT_KEY);
    });
    this.releaseTabLock(runId);
  }

  async discardUnlockedCheckpoint(runId: string): Promise<boolean> {
    const acquired = await this.acquireTabLock(runId);
    if (!acquired) return false;
    await this.deleteCheckpoint(runId);
    return true;
  }

  releaseRunLock(runId: string): void {
    this.releaseTabLock(runId);
  }

  async consumeCheckpointForResume(runId: string): Promise<RunCheckpointV2 | null> {
    const cp = decodeCheckpoint(await this.store.transaction('readonly', (tx) => tx.get(RUN_CHECKPOINT_KEY)));
    if (cp === null || cp.runId !== runId) {
      this.lastResumeRejection = 'missing';
      return null;
    }
    if (!(await this.acquireTabLock(runId))) {
      this.lastResumeRejection = 'tab_lock';
      return null;
    }
    this.lastResumeRejection = 'none';
    return cp;
  }

  exportSaveJson(save: SquadronSaveV2): string {
    return exportSaveJson(save);
  }

  importSaveJson(raw: string): SquadronSaveV2 | null {
    return importSaveJson(raw);
  }

  async importAndPersistSave(raw: string): Promise<SquadronSaveV2 | null> {
    const imported = importSaveJson(raw);
    if (imported === null) return null;
    return this.store.transaction('readwrite', async (tx) => {
      const existingCp: unknown = await tx.get(RUN_CHECKPOINT_KEY);
      const retiredOwnerId = extractCheckpointOwnerRunId(existingCp);
      const stamped: SquadronSaveV2 = appendSettledRunId(
        { ...imported, updatedAtIso: nowIso() },
        retiredOwnerId,
      );
      // Retire any active checkpoint and tombstone its ownerRunId inside the SAME transaction.
      await tx.put(SQUADRON_SAVE_KEY, stamped);
      await tx.delete(RUN_CHECKPOINT_KEY);
      return stamped;
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.dispose();
    this.onTabLockConflict = null;
  }
}

/* ------------------------------------------------------------------ */
/* IndexedDB adapter + BroadcastChannel multi-tab guard                */
/* ------------------------------------------------------------------ */

type TabLockMessage =
  | { readonly type: 'probe'; readonly tabId: string }
  | { readonly type: 'claim' | 'presence'; readonly tabId: string; readonly runId: string; readonly at: number }
  | { readonly type: 'release'; readonly tabId: string; readonly runId: string };

function decodeLockMessage(raw: unknown): TabLockMessage | null {
  if (!isRecord(raw) || typeof raw.tabId !== 'string' || typeof raw.type !== 'string') return null;
  switch (raw.type) {
    case 'probe':
      return { type: 'probe', tabId: raw.tabId };
    case 'release':
      return typeof raw.runId === 'string' ? { type: 'release', tabId: raw.tabId, runId: raw.runId } : null;
    case 'claim':
    case 'presence':
      return typeof raw.runId === 'string' && typeof raw.at === 'number'
        ? { type: raw.type, tabId: raw.tabId, runId: raw.runId, at: raw.at }
        : null;
    default:
      return null;
  }
}

function newTabId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

class DatabaseUpgradeError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : 'IndexedDB v1->v2 upgrade failed');
    this.name = 'DatabaseUpgradeError';
  }
}

interface OpenDatabaseResult {
  readonly db: IDBDatabase;
  readonly retiredV1Checkpoint: boolean;
}

function openDatabase(options?: StorageAdapterOptions): Promise<OpenDatabaseResult> {
  return new Promise<OpenDatabaseResult>((resolve, reject) => {
    let retiredV1Checkpoint = false;
    let upgradeStarted = false;
    let upgradeError: unknown = null;
    const req = indexedDB.open(STORAGE_DB_NAME, STORAGE_DB_VERSION);

    req.onblocked = () => {
      options?.onBlocked?.();
    };

    req.onupgradeneeded = (ev: IDBVersionChangeEvent) => {
      const db = req.result;
      const tx = req.transaction;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (ev.oldVersion > 0 && ev.oldVersion < 2 && tx !== null) {
        upgradeStarted = true;
        const store = tx.objectStore(STORE_NAME);
        let rawSave: unknown = undefined;
        let rawCp: unknown = undefined;
        let doneCount = 0;

        const finishUpgrade = (): void => {
          doneCount += 1;
          if (doneCount < 2) return;
          try {
            let retiredOwnerId: string | null = null;
            // 3. Retire any non-V2 run_checkpoint without double-paying.
            if (rawCp !== undefined && (!isRecord(rawCp) || rawCp.schemaVersion !== 2)) {
              retiredOwnerId = extractCheckpointOwnerRunId(rawCp);
              store.delete(RUN_CHECKPOINT_KEY);
              retiredV1Checkpoint = true;
            }
            if (rawSave !== undefined) {
              // 1. Copy raw V1 squadron record to backup in the SAME transaction.
              store.put(rawSave, SQUADRON_BACKUP_V1_KEY);
              // 2. Run one-shot monotonic V1 -> V2 migration (tombstoning retired V1 checkpoint owner).
              const migrated = migrateV1toV2(rawSave);
              if (migrated !== null) {
                store.put(appendSettledRunId(migrated, retiredOwnerId), SQUADRON_SAVE_KEY);
              }
            }
            options?.onUpgradeHook?.();
          } catch (err) {
            upgradeError = err;
            try {
              tx.abort();
            } catch {
              // transaction already aborted
            }
          }
        };

        const saveReq = store.get(SQUADRON_SAVE_KEY);
        const cpReq = store.get(RUN_CHECKPOINT_KEY);
        saveReq.onsuccess = () => {
          rawSave = saveReq.result;
          finishUpgrade();
        };
        cpReq.onsuccess = () => {
          rawCp = cpReq.result;
          finishUpgrade();
        };
        saveReq.onerror = () => {
          upgradeError = saveReq.error ?? new Error('V1->V2 upgrade failed reading squadron_save');
          try {
            tx.abort();
          } catch {
            // already aborted
          }
        };
        cpReq.onerror = () => {
          upgradeError = cpReq.error ?? new Error('V1->V2 upgrade failed reading run_checkpoint');
          try {
            tx.abort();
          } catch {
            // already aborted
          }
        };
      }
    };

    req.onsuccess = () => resolve({ db: req.result, retiredV1Checkpoint });
    req.onerror = () => {
      if (upgradeStarted || upgradeError !== null) {
        reject(new DatabaseUpgradeError(upgradeError ?? req.error));
      } else {
        reject(req.error ?? new Error('IndexedDB open failed'));
      }
    };
  });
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

export class IndexedDBStorage extends BaseStorageAdapter {
  static async open(options?: StorageAdapterOptions): Promise<IndexedDBStorage> {
    if (typeof indexedDB === 'undefined') throw new DOMException('IndexedDB is not available', 'InvalidStateError');
    const { db, retiredV1Checkpoint } = await openDatabase(options);
    return new IndexedDBStorage(db, options, retiredV1Checkpoint ? RETIRED_V1_CHECKPOINT_NOTICE : null);
  }

  override readonly isDurable = true;
  override readonly durabilityWarning: string | null = null;

  private readonly tabId = newTabId();
  private readonly arbitrationMs: number;
  private readonly channel: BroadcastChannel | null;
  private readonly peers = new Map<string, { runId: string; at: number }>();
  private claimedRunId: string | null = null;
  private claimedAt = 0;
  private readonly onPageHide = (): void => {
    if (this.claimedRunId !== null) this.releaseTabLock(this.claimedRunId);
  };

  private constructor(db: IDBDatabase, options?: StorageAdapterOptions, retiredCheckpointNotice: string | null = null) {
    super(new IndexedDbTxStore(db), retiredCheckpointNotice);
    this.arbitrationMs = options?.arbitrationMs ?? DEFAULT_ARBITRATION_MS;
    db.onversionchange = () => {
      options?.onVersionChange?.();
      this.close();
    };
    requestPersistentStorage();
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(TAB_LOCK_CHANNEL);
      this.channel.onmessage = (ev: MessageEvent) => this.onLockMessage(ev.data);
      if (typeof window !== 'undefined') window.addEventListener('pagehide', this.onPageHide);
    } else {
      this.channel = null;
    }
  }

  /**
   * Two-phase lease: a probe round drops dead tabs and reveals current holders; the claim
   * round resolves simultaneous claims by earliest `at`, then by tab id.
   */
  protected override async acquireTabLock(runId: string): Promise<boolean> {
    if (this.channel === null) return true;
    if (this.claimedRunId === runId) return true;
    this.peers.clear();
    this.post({ type: 'probe', tabId: this.tabId });
    await sleep(this.arbitrationMs);
    if (this.heldByPeer(runId)) {
      this.rejectLock(runId);
      return false;
    }
    this.claimedRunId = runId;
    this.claimedAt = Date.now();
    this.post({ type: 'claim', tabId: this.tabId, runId, at: this.claimedAt });
    await sleep(this.arbitrationMs);
    return this.claimedRunId === runId;
  }

  protected override releaseTabLock(runId: string): void {
    if (this.claimedRunId !== runId) return;
    this.claimedRunId = null;
    this.post({ type: 'release', tabId: this.tabId, runId });
  }

  protected override dispose(): void {
    if (this.claimedRunId !== null) this.releaseTabLock(this.claimedRunId);
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.onPageHide);
    this.channel?.close();
    this.peers.clear();
    this.store.close();
  }

  private heldByPeer(runId: string): boolean {
    for (const peer of this.peers.values()) if (peer.runId === runId) return true;
    return false;
  }

  private peerWins(peer: { tabId: string; at: number }): boolean {
    return peer.at < this.claimedAt || (peer.at === this.claimedAt && peer.tabId < this.tabId);
  }

  private onLockMessage(raw: unknown): void {
    const msg = decodeLockMessage(raw);
    if (msg === null || msg.tabId === this.tabId) return;
    switch (msg.type) {
      case 'probe':
        if (this.claimedRunId !== null) {
          this.post({ type: 'presence', tabId: this.tabId, runId: this.claimedRunId, at: this.claimedAt });
        }
        return;
      case 'release':
        this.peers.delete(msg.tabId);
        return;
      case 'claim':
      case 'presence': {
        this.peers.set(msg.tabId, { runId: msg.runId, at: msg.at });
        if (this.claimedRunId === msg.runId) {
          if (this.peerWins(msg)) {
            this.loseLock(msg.runId);
          } else if (msg.type === 'claim') {
            // Tell the challenger we hold it (and since when), so it backs off.
            this.post({ type: 'presence', tabId: this.tabId, runId: this.claimedRunId, at: this.claimedAt });
          }
        }
        return;
      }
    }
  }

  private loseLock(runId: string): void {
    this.releaseTabLock(runId);
    this.rejectLock(runId);
  }

  private rejectLock(runId: string): void {
    this.onTabLockConflict?.(runId);
  }

  private post(msg: TabLockMessage): void {
    try {
      this.channel?.postMessage(msg);
    } catch {
      // channel already closed
    }
  }
}

/* ------------------------------------------------------------------ */
/* Memory fallback                                                     */
/* ------------------------------------------------------------------ */

export class MemoryStorageAdapter extends BaseStorageAdapter {
  override readonly isDurable = false;
  override readonly durabilityWarning: string | null;

  constructor(durabilityWarning: string = MEMORY_DURABILITY_WARNING) {
    super(new MemoryTxStore());
    this.durabilityWarning = durabilityWarning;
  }

  protected override async acquireTabLock(): Promise<boolean> {
    return true;
  }

  protected override releaseTabLock(): void {
    // single-tab by nature
  }

  protected override dispose(): void {
    this.store.close();
  }
}

/* ------------------------------------------------------------------ */
/* Desktop file storage                                                */
/* ------------------------------------------------------------------ */

export class TauriFileStorage extends BaseStorageAdapter {
  /** Loads (and if needed upgrades) the store document; rejects with `FileStoreError` on a corrupt store. */
  static async open(bridge: TauriCoreBridge, options?: StorageAdapterOptions): Promise<TauriFileStorage> {
    const store = new FileTxStore(tauriFileStoreBridge(bridge), options?.onUpgradeHook);
    const retiredV1Checkpoint = await store.open();
    return new TauriFileStorage(store, retiredV1Checkpoint ? RETIRED_V1_CHECKPOINT_NOTICE : null);
  }

  override readonly isDurable = true;
  override readonly durabilityWarning: string | null = null;

  private constructor(store: FileTxStore, retiredCheckpointNotice: string | null) {
    super(store, retiredCheckpointNotice);
  }

  /** The desktop app is single-window; the native store lock serializes disk writes. */
  protected override async acquireTabLock(): Promise<boolean> {
    return true;
  }

  protected override releaseTabLock(): void {
    // single-tab by nature
  }

  protected override dispose(): void {
    this.store.close();
  }
}

/** Opens the desktop file store over `bridge` (IndexedDB-only `opts` fields are ignored). */
export function createTauriFileStorageAdapter(bridge: TauriCoreBridge, opts?: StorageAdapterOptions): Promise<TauriFileStorage> {
  return TauriFileStorage.open(bridge, opts);
}

/* ------------------------------------------------------------------ */
/* Factory                                                             */
/* ------------------------------------------------------------------ */

/**
 * Desktop (`opts.tauriBridge` or a detected `__TAURI__` runtime) opens the transactional
 * file store; the Web opens IndexedDB. Both fall back transparently to memory when the
 * store is unavailable, leaving an unreadable or failed-to-upgrade store untouched.
 */
export async function createStorageAdapter(options?: StorageAdapterOptions): Promise<StorageAdapter> {
  const bridge: TauriCoreBridge | null =
    options?.tauriBridge === undefined ? (getTauriBridge()?.core ?? null) : options.tauriBridge;
  if (bridge !== null) {
    try {
      return await TauriFileStorage.open(bridge, options);
    } catch (err) {
      return new MemoryStorageAdapter(
        err instanceof FileStoreError && err.reason === 'upgrade' ? FILE_STORE_UPGRADE_FALLBACK_WARNING : FILE_STORE_CORRUPT_WARNING,
      );
    }
  }
  try {
    return await IndexedDBStorage.open(options);
  } catch (err) {
    return new MemoryStorageAdapter(
      err instanceof DatabaseUpgradeError ? UPGRADE_FALLBACK_WARNING : MEMORY_DURABILITY_WARNING,
    );
  }
}


/* ================================================================== */
/* v0.4 V3 Storage Layer (Clean Settings-Preserving Reset & Dual-Store)*/
/* ================================================================== */

const V3_CONTRACT_BOUNTY_FALLBACK: Readonly<Record<string, number>> = {
  contract_ghost_flight: 400,
  contract_surgical_dismantle: 350,
  contract_speed_blitz: 300,
  contract_graze_master: 250,
  contract_purist_run: 600,
  contract_threat3_conqueror: 800,
  contract_iron_armada: 350,
  contract_ace_collector: 250,
};

function contractBountySalvageV3(contractId: string): number {
  const def = getContractDef(contractId);
  if (def === undefined) return 0;
  const withReward = def as unknown as { readonly rewardSalvage?: unknown };
  if (typeof withReward.rewardSalvage === 'number' && Number.isFinite(withReward.rewardSalvage) && withReward.rewardSalvage >= 0) {
    return withReward.rewardSalvage;
  }
  return V3_CONTRACT_BOUNTY_FALLBACK[contractId] ?? 0;
}

function migrateMirrorRanks(raw: unknown): Record<MirrorNodeId, number> {
  const out = createDefaultMirrorRanks();
  if (!isRecord(raw)) return out;
  for (const id of MIRROR_NODE_ORDER) {
    const rawRank = num(raw[id], 0);
    const maxRank = MIRROR_NODES[id].maxRank;
    const clamped = rawRank <= 0 ? 0 : rawRank >= maxRank ? maxRank : Math.floor(rawRank);
    out[id] = clamped;
  }
  // Carry forward legacy `mirror_dual_hardpoint` rank into `mirror_graze_collector` when absent.
  if (raw.mirror_graze_collector === undefined && num(raw.mirror_dual_hardpoint, 0) >= 1) {
    out.mirror_graze_collector = 1;
  }
  return out;
}

function migrateLoadoutV3(raw: unknown, fallback: PilotLoadoutV3): PilotLoadoutV3 {
  if (!isRecord(raw)) return { ...fallback, secondaryWeaponId: null };
  const airframeId: AirframeId =
    typeof raw.airframeId === 'string' && AIRFRAMES[raw.airframeId as AirframeId] !== undefined
      ? (raw.airframeId as AirframeId)
      : fallback.airframeId;
  const primaryWeaponId: WeaponId = migrateLegacyWeaponId(raw.primaryWeaponId) ?? fallback.primaryWeaponId;
  return { airframeId, primaryWeaponId, secondaryWeaponId: null };
}

export function createDefaultSquadronSaveV3(settingsOverride?: unknown): SquadronSaveV3 {
  const loadout: PilotLoadoutV3 = {
    airframeId: 'chassis_balanced',
    primaryWeaponId: 'wpn_spread',
    secondaryWeaponId: null,
  };
  return {
    schemaVersion: 3,
    updatedAtIso: nowIso(),
    writerBuild: WRITER_BUILD_V3,
    salvage: 0,
    mirrorRanks: createDefaultMirrorRanks(),
    unlockedAirframes: ['chassis_balanced'],
    unlockedWeapons: [...V04_STARTER_WEAPON_IDS],
    unlockedLiveries: [...DEFAULT_LIVERIES],
    equippedLiveries: [DEFAULT_LIVERIES[0], DEFAULT_LIVERIES[1]],
    contracts: { armedId: null, completedIds: [] },
    clearedBossIds: [],
    reachedBossIds: [],
    unlockedBossPractice: [],
    unlockedActCiphers: 0,
    threatRankUnlocked: false,
    maxThreatCleared: 0,
    bestSectorTicks: {},
    bestCampaignTicks: null,
    settledRunIds: [],
    p1Loadout: loadout,
    p2Loadout: loadout,
    coopModeEnabled: false,
    settings: settingsOverride !== undefined ? migrateSettings(settingsOverride) : { ...DEFAULT_SETTINGS, keyBindings: {} },
    stats: { totalSorties: 0, bestScoreSolo: 0, bestScoreCoop: 0, bestSector1Ticks: null, totalFullDismantles: 0 },
  };
}

export function normalizeSquadronSaveV3(raw: unknown): SquadronSaveV3 | null {
  if (!isRecord(raw) || raw.schemaVersion !== 3) return null;
  const defaults = createDefaultSquadronSaveV3();
  const stats = isRecord(raw.stats) ? raw.stats : {};
  const bestSector1Ticks =
    typeof stats.bestSector1Ticks === 'number' && Number.isFinite(stats.bestSector1Ticks) ? stats.bestSector1Ticks : null;
  const rawBestSectorTicks = numRecord(raw.bestSectorTicks) as Partial<Record<SectorId, number>>;
  if (bestSector1Ticks !== null && rawBestSectorTicks.sec_1_emerald_foothills === undefined) {
    rawBestSectorTicks.sec_1_emerald_foothills = bestSector1Ticks;
  }
  const rawContracts = isRecord(raw.contracts) ? raw.contracts : {};
  const unlockedLiveries = unionAll(strArray(raw.unlockedLiveries).filter(isLiveryId), DEFAULT_LIVERIES);
  const rawEquipped = Array.isArray(raw.equippedLiveries) ? raw.equippedLiveries : [];
  const equippedLiveries: readonly [LiveryId, LiveryId] = [
    isLiveryId(rawEquipped[0]) && unlockedLiveries.includes(rawEquipped[0]) ? rawEquipped[0] : DEFAULT_LIVERIES[0],
    isLiveryId(rawEquipped[1]) && unlockedLiveries.includes(rawEquipped[1]) ? rawEquipped[1] : DEFAULT_LIVERIES[1],
  ];

  return applyMilestoneUnlocksV3({
    schemaVersion: 3,
    updatedAtIso: str(raw.updatedAtIso, defaults.updatedAtIso),
    writerBuild: str(raw.writerBuild, WRITER_BUILD_V3),
    salvage: Math.max(0, num(raw.salvage, 0)),
    mirrorRanks: migrateMirrorRanks(raw.mirrorRanks),
    unlockedAirframes: unionAll(strArray(raw.unlockedAirframes) as AirframeId[], ['chassis_balanced']),
    unlockedWeapons: migrateUnlockedWeaponList(raw.unlockedWeapons, V04_STARTER_WEAPON_IDS),
    unlockedLiveries,
    equippedLiveries,
    contracts: {
      armedId: typeof rawContracts.armedId === 'string' ? rawContracts.armedId : null,
      completedIds: strArray(rawContracts.completedIds),
    },
    clearedBossIds: strArray(raw.clearedBossIds) as BossId[],
    reachedBossIds: strArray(raw.reachedBossIds) as BossId[],
    unlockedBossPractice: strArray(raw.unlockedBossPractice) as BossId[],
    unlockedActCiphers: Math.max(0, num(raw.unlockedActCiphers, 0)),
    threatRankUnlocked: bool(raw.threatRankUnlocked, false),
    maxThreatCleared: Math.max(0, num(raw.maxThreatCleared, 0)),
    bestSectorTicks: rawBestSectorTicks,
    bestCampaignTicks:
      typeof raw.bestCampaignTicks === 'number' && Number.isFinite(raw.bestCampaignTicks) ? raw.bestCampaignTicks : null,
    settledRunIds: strArray(raw.settledRunIds).slice(-MAX_SETTLED_RUN_IDS),
    p1Loadout: migrateLoadoutV3(raw.p1Loadout, defaults.p1Loadout),
    p2Loadout: migrateLoadoutV3(raw.p2Loadout, defaults.p2Loadout),
    coopModeEnabled: bool(raw.coopModeEnabled, false),
    settings: migrateSettings(raw.settings),
    stats: {
      totalSorties: num(stats.totalSorties, 0),
      bestScoreSolo: num(stats.bestScoreSolo, 0),
      bestScoreCoop: num(stats.bestScoreCoop, 0),
      bestSector1Ticks,
      totalFullDismantles: num(stats.totalFullDismantles, 0),
    },
  });
}

export type UpgradeRecordToV3Result =
  | {
      readonly status: 'ok';
      readonly save: SquadronSaveV3;
      readonly upgradedFrom: 1 | 2 | null;
      readonly backupV1: Record<string, unknown> | null;
      readonly backupV2: Record<string, unknown> | null;
    }
  | {
      readonly status: 'unsupported';
      readonly reason: string;
    };

/**
 * Pure single-entry upgrade function for `SquadronSaveV3`.
 *  - Accepts raw V1, V2, V3 records or `{ format: 'fire_sharker_save', save }` envelopes.
 *  - On V1 or V2: performs the clean v0.4 settings-preserving reset (`salvage = 0`, fresh
 *    `mirrorRanks`, MK-I + all 5 weapons unlocked, clean `settledRunIds`, preserved `settings`)
 *    and returns the untouched raw legacy record for backup (`backupV1` or `backupV2`).
 *  - On unrecognized or future schema versions (e.g. `schemaVersion: 4`): returns
 *    `{ status: 'unsupported' }` so callers abort cleanly without deleting checkpoints.
 */
export function upgradeRecordToV3(rawRecord: unknown): UpgradeRecordToV3Result {
  if (!isRecord(rawRecord)) {
    return { status: 'unsupported', reason: 'Save record is not a JSON object' };
  }
  const target: unknown =
    rawRecord.format === SAVE_EXPORT_FORMAT ? rawRecord.save : rawRecord;
  if (!isRecord(target)) {
    return { status: 'unsupported', reason: 'Save export envelope does not contain a save record' };
  }
  const version = target.schemaVersion;
  if (version === 3) {
    const normalized = normalizeSquadronSaveV3(target);
    if (normalized === null) {
      return { status: 'unsupported', reason: 'Invalid V3 save record' };
    }
    return {
      status: 'ok',
      save: normalized,
      upgradedFrom: null,
      backupV1: null,
      backupV2: null,
    };
  }
  if (version === 2) {
    const fresh = createDefaultSquadronSaveV3(target.settings);
    return {
      status: 'ok',
      save: {
        ...fresh,
        coopModeEnabled: bool(target.coopModeEnabled, false),
      },
      upgradedFrom: 2,
      backupV1: null,
      backupV2: structuredClone(target),
    };
  }
  if (version === 1) {
    const fresh = createDefaultSquadronSaveV3(target.settings);
    return {
      status: 'ok',
      save: {
        ...fresh,
        coopModeEnabled: bool(target.coopModeEnabled, false),
      },
      upgradedFrom: 1,
      backupV1: structuredClone(target),
      backupV2: null,
    };
  }
  return {
    status: 'unsupported',
    reason: `Squadron save schema version ${String(version)} is not supported`,
  };
}

function appendSettledRunIdV3(save: SquadronSaveV3, runId: string | null): SquadronSaveV3 {
  if (runId === null || save.settledRunIds.includes(runId)) return save;
  return {
    ...save,
    settledRunIds: unionAll(save.settledRunIds, [runId]).slice(-MAX_SETTLED_RUN_IDS),
  };
}

function decodeCheckpointV3(raw: unknown): RunCheckpointV3 | null {
  if (!isRecord(raw) || raw.schemaVersion !== 3) return null;
  if (typeof raw.runId !== 'string' || raw.runId.length === 0) return null;
  if (typeof raw.simSchemaVersion !== 'number' || typeof raw.contentHash !== 'number') return null;
  if (typeof raw.paidThroughSector !== 'number' || raw.paidThroughSector < 0) return null;
  if (raw.mode !== 'solo' && raw.mode !== 'coop') return null;
  if (!isRecord(raw.p1LoadoutSnapshot)) return null;
  if (raw.p2LoadoutSnapshot !== null && !isRecord(raw.p2LoadoutSnapshot)) return null;
  const ownerRunId = typeof raw.ownerRunId === 'string' && raw.ownerRunId.length > 0 ? raw.ownerRunId : raw.runId;
  const retrofitCommands: RetrofitCommand[] = Array.isArray(raw.retrofitCommands)
    ? (raw.retrofitCommands.filter(isRecord) as unknown as RetrofitCommand[])
    : [];
  const nextSectorId = (typeof raw.nextSectorId === 'string' ? raw.nextSectorId : 'sec_1_emerald_foothills') as SectorId;
  const seed = num(raw.seed, 0);
  const p1LoadoutSnapshot = migrateResolvedLoadoutWeapons(raw.p1LoadoutSnapshot) as unknown as ResolvedPilotLoadout;
  const p2LoadoutSnapshot = (raw.p2LoadoutSnapshot !== null && raw.p2LoadoutSnapshot !== undefined
    ? migrateResolvedLoadoutWeapons(raw.p2LoadoutSnapshot)
    : null) as unknown as ResolvedPilotLoadout | null;
  const validMaxSector =
    typeof raw.maxSectorIndex === 'number' && Number.isFinite(raw.maxSectorIndex) && raw.maxSectorIndex >= 0
      ? raw.maxSectorIndex
      : undefined;
  const launchSpec = decodeLaunchSpec(raw.launchSpec, {
    mode: raw.mode as RunMode,
    seed,
    sectorStart: nextSectorId,
    p1Loadout: p1LoadoutSnapshot,
    p2Loadout: p2LoadoutSnapshot,
    maxSectorIndex: validMaxSector ?? 0,
  });
  return {
    schemaVersion: 3,
    ownerRunId,
    runId: raw.runId,
    savedAtIso: str(raw.savedAtIso, ''),
    simSchemaVersion: raw.simSchemaVersion,
    contentHash: raw.contentHash,
    paidThroughSector: raw.paidThroughSector,
    mode: raw.mode as RunMode,
    nextSectorId,
    seed,
    launchSpec,
    p1LoadoutSnapshot,
    p2LoadoutSnapshot,
    worldSnapshot: migrateCheckpointWorldSnapshot(raw.worldSnapshot),
    inputLog: Array.isArray(raw.inputLog) ? raw.inputLog.filter((x): x is number => typeof x === 'number') : [],
    retrofitCommands,
    bankedRewards: migrateRewards(raw.bankedRewards),
    ...(validMaxSector !== undefined ? { maxSectorIndex: validMaxSector } : {}),
  };
}

export function migrateCheckpointV3(
  raw: unknown,
  expectedSimSchema: number,
  expectedContentHash: number,
): RunCheckpointV3 | null {
  const cp = decodeCheckpointV3(raw);
  if (cp === null || cp.simSchemaVersion !== expectedSimSchema || cp.contentHash !== expectedContentHash) return null;
  return cp;
}

export function exportSaveJsonV3(save: SquadronSaveV3): string {
  return JSON.stringify({ format: SAVE_EXPORT_FORMAT, schemaVersion: 3, exportedAtIso: nowIso(), save });
}

export function importSaveJsonV3(raw: string): SquadronSaveV3 | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    const res = upgradeRecordToV3(parsed);
    return res.status === 'ok' ? res.save : null;
  } catch {
    return null;
  }
}

/**
 * Credits delta rewards onto `base` for V3 saves.
 * First-completion Contract bounties (Salvage + livery unlocks) are diffed strictly
 * against `base.contracts.completedIds` read inside the commit transaction.
 */
function creditRewardsV3(
  base: SquadronSaveV3,
  total: BankedRunRewards,
  credited: BankedRunRewards,
  updatedAtIso?: string,
): SquadronSaveV3 {
  const incomingContracts = Array.from(new Set(total.completedContractIds ?? []));
  const newlyCompletedContracts = incomingContracts.filter((cid) => !base.contracts.completedIds.includes(cid));
  const completedContracts = unionAll(base.contracts.completedIds, incomingContracts);
  const armedId =
    base.contracts.armedId !== null && completedContracts.includes(base.contracts.armedId)
      ? null
      : base.contracts.armedId;

  let contractBountySalvage = 0;
  const contractLiveries: LiveryId[] = [];
  for (const cid of newlyCompletedContracts) {
    contractBountySalvage += contractBountySalvageV3(cid);
    const cdef = getContractDef(cid);
    if (cdef !== undefined && cdef.rewardLiveryId !== null) contractLiveries.push(cdef.rewardLiveryId);
  }
  const unlockedLiveries =
    contractLiveries.length > 0 ? unionAll(base.unlockedLiveries, contractLiveries) : base.unlockedLiveries;

  return applyMilestoneUnlocksV3({
    ...base,
    updatedAtIso: updatedAtIso ?? nowIso(),
    writerBuild: WRITER_BUILD_V3,
    salvage: base.salvage + Math.max(0, total.salvage - credited.salvage) + contractBountySalvage,
    clearedBossIds: unionAll(base.clearedBossIds, total.clearedBossIds),
    reachedBossIds: unionAll(base.reachedBossIds, total.reachedBossIds),
    unlockedLiveries,
    contracts: { armedId, completedIds: completedContracts },
    threatRankUnlocked: base.threatRankUnlocked || total.trueClear === true,
  });
}

function mergeSettlementBaseV3(stored: SquadronSaveV3, caller: SquadronSaveV3): SquadronSaveV3 {
  const a = stored.stats;
  const b = caller.stats;
  const bestSectorTicks: Partial<Record<SectorId, number>> = { ...stored.bestSectorTicks };
  for (const id of Object.keys(caller.bestSectorTicks) as SectorId[]) {
    const bv = caller.bestSectorTicks[id];
    if (bv === undefined) continue;
    const av = bestSectorTicks[id];
    bestSectorTicks[id] = av === undefined ? bv : Math.min(av, bv);
  }
  const bestCampaignTicks =
    stored.bestCampaignTicks === null
      ? caller.bestCampaignTicks
      : caller.bestCampaignTicks === null
        ? stored.bestCampaignTicks
        : Math.min(stored.bestCampaignTicks, caller.bestCampaignTicks);
  return {
    ...stored,
    unlockedActCiphers: Math.max(stored.unlockedActCiphers, caller.unlockedActCiphers),
    threatRankUnlocked: stored.threatRankUnlocked || caller.threatRankUnlocked,
    maxThreatCleared: Math.max(stored.maxThreatCleared, caller.maxThreatCleared),
    bestSectorTicks,
    bestCampaignTicks,
    stats: {
      totalSorties: Math.max(a.totalSorties, b.totalSorties),
      bestScoreSolo: Math.max(a.bestScoreSolo, b.bestScoreSolo),
      bestScoreCoop: Math.max(a.bestScoreCoop, b.bestScoreCoop),
      bestSector1Ticks:
        a.bestSector1Ticks === null
          ? b.bestSector1Ticks
          : b.bestSector1Ticks === null
            ? a.bestSector1Ticks
            : Math.min(a.bestSector1Ticks, b.bestSector1Ticks),
      totalFullDismantles: Math.max(a.totalFullDismantles, b.totalFullDismantles),
    },
  };
}

export interface SettlementCommitRequestV3 extends AtomicSettlementCommitV3 {
  readonly outcome?: SortieOutcome;
  /** False in Boss Practice (zero save diff, untouched campaign checkpoint). Defaults to true. */
  readonly rewardsEnabled?: boolean;
}

export type CheckpointCommitResultV3 =
  | { readonly ok: true; readonly paid: boolean; readonly squadron: SquadronSaveV3 }
  | {
      readonly ok: false;
      readonly conflict: 'foreign_checkpoint_owner' | 'tab_lock' | 'already_settled';
      readonly ownerRunId?: string;
      readonly squadron: SquadronSaveV3;
    };

export interface HangarMutationResultV3 {
  readonly ok: boolean;
  readonly squadron: SquadronSaveV3;
}

export interface StorageAdapterV3 {
  readonly isDurable: boolean;
  readonly durabilityWarning: string | null;
  readonly retiredCheckpointNotice: string | null;
  readonly lastResumeRejection: ResumeRejection;
  onTabLockConflict: ((runId: string) => void) | null;
  loadSquadron(): Promise<SquadronSaveV3 | null>;
  saveSquadron(save: SquadronSaveV3): Promise<void>;
  commitHangarMutation(fn: (current: SquadronSaveV3) => SquadronSaveV3 | null): Promise<HangarMutationResultV3>;
  recordBossReached(bossId: BossId): Promise<SquadronSaveV3>;
  /**
   * Read-only inspection of the stored checkpoint (schema 3, matching `simSchemaVersion`, live owner).
   * Never tombstones a run and never deletes the checkpoint, whatever `contentHash` it carries.
   */
  peekCheckpoint(expectedSimSchema: number): Promise<RunCheckpointV3 | null>;
  /**
   * Loads a live checkpoint or retires a stale one (tombstoning its owner). A stale checkpoint whose
   * only defect is a `contentHash` mismatch is preserved untouched (`null`) when it is a Classic
   * sector checkpoint or `preserveOnHashMismatch` is set; everything else is retired as before.
   */
  loadCheckpoint(
    expectedSimSchema: number,
    expectedContentHash: number,
    opts?: { readonly preserveOnHashMismatch?: boolean },
  ): Promise<RunCheckpointV3 | null>;
  commitSectorCheckpoint(req: AtomicCheckpointCommitV3): Promise<CheckpointCommitResultV3>;
  commitSortieSettlement(req: SettlementCommitRequestV3): Promise<SquadronSaveV3>;
  /**
   * Takes the tab lease on `runId` and hands back its live checkpoint. The record is re-read AFTER the
   * lease is held and must still belong to `runId`, be unsettled, and match `expected` (when given);
   * otherwise the lease is released again and `null` is returned with `lastResumeRejection === 'missing'`.
   */
  consumeCheckpointForResume(
    runId: string,
    expected?: { readonly simSchemaVersion?: number; readonly contentHash?: number },
  ): Promise<RunCheckpointV3 | null>;
  deleteCheckpoint(runId: string): Promise<void>;
  discardUnlockedCheckpoint(runId: string): Promise<boolean>;
  releaseRunLock(runId: string): void;
  exportSaveJson(save: SquadronSaveV3): string;
  importSaveJson(raw: string): SquadronSaveV3 | null;
  importAndPersistSave(raw: string): Promise<SquadronSaveV3 | null>;
  close(): void;
}

/* ------------------------------------------------------------------ */
/* V3 File store codec (preserves both backupV1 & backupV2)            */
/* ------------------------------------------------------------------ */

function serializeFileStoreV3(records: FileRecords): string {
  return JSON.stringify({
    formatVersion: FILE_STORE_FORMAT_VERSION_V3,
    squadron: records.get(SQUADRON_SAVE_KEY) ?? null,
    checkpoint: records.get(RUN_CHECKPOINT_KEY) ?? null,
    backupV1: records.get(SQUADRON_BACKUP_V1_KEY) ?? null,
    backupV2: records.get(SQUADRON_BACKUP_V2_KEY) ?? null,
  });
}

interface DecodedFileStoreV3 {
  readonly records: FileRecords;
  readonly retiredLegacyCheckpoint: boolean;
  readonly needsRewrite: boolean;
}

function decodeFileStoreV3(raw: string | null): DecodedFileStoreV3 {
  const records: FileRecords = new Map();
  if (raw === null) return { records, retiredLegacyCheckpoint: false, needsRewrite: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new FileStoreError(`Save store is corrupt (unparseable JSON): ${errorDetail(err)}`, 'load');
  }
  if (!isRecord(parsed)) throw new FileStoreError('Save store is corrupt: not a JSON object', 'load');

  let squadron: unknown;
  let checkpoint: unknown = undefined;
  let needsRewrite = true;

  if (parsed.formatVersion !== undefined) {
    if (parsed.formatVersion !== FILE_STORE_FORMAT_VERSION_V3 && parsed.formatVersion !== FILE_STORE_FORMAT_VERSION) {
      throw new FileStoreError(`Save store format version ${String(parsed.formatVersion)} is not supported`, 'load');
    }
    if (!('squadron' in parsed) && !('checkpoint' in parsed)) {
      throw new FileStoreError('Save store is corrupt: envelope without records', 'load');
    }
    squadron = present(parsed.squadron);
    checkpoint = present(parsed.checkpoint);
    const backupV1 = present(parsed.backupV1);
    const backupV2 = present(parsed.backupV2);
    if (backupV1 !== undefined) records.set(SQUADRON_BACKUP_V1_KEY, backupV1);
    if (backupV2 !== undefined) records.set(SQUADRON_BACKUP_V2_KEY, backupV2);
    needsRewrite = parsed.formatVersion !== FILE_STORE_FORMAT_VERSION_V3;
  } else if (parsed.format === SAVE_EXPORT_FORMAT) {
    if (!isRecord(parsed.save)) throw new FileStoreError('Save store is corrupt: export envelope without a save', 'load');
    squadron = parsed.save;
  } else if (parsed.schemaVersion === 1 || parsed.schemaVersion === 2 || parsed.schemaVersion === 3) {
    squadron = parsed;
  } else if (typeof parsed.schemaVersion === 'number') {
    throw new FileStoreError(
      `Save store squadron schema version ${String(parsed.schemaVersion)} is not supported`,
      'load',
    );
  } else {
    throw new FileStoreError('Save store is corrupt: unrecognized save document', 'load');
  }

  // Validate/upgrade squadron BEFORE retiring any checkpoint so future/unsupported schemas abort untouched.
  if (squadron !== undefined) {
    const upgraded = upgradeRecordToV3(squadron);
    if (upgraded.status !== 'ok') {
      throw new FileStoreError(upgraded.reason, 'load');
    }
    if (upgraded.backupV2 !== null) {
      records.set(SQUADRON_BACKUP_V2_KEY, upgraded.backupV2);
    }
    if (upgraded.backupV1 !== null && !records.has(SQUADRON_BACKUP_V1_KEY)) {
      records.set(SQUADRON_BACKUP_V1_KEY, upgraded.backupV1);
    }
    if (upgraded.upgradedFrom !== null) {
      needsRewrite = true;
    }
    records.set(SQUADRON_SAVE_KEY, upgraded.save);
  }

  let retiredLegacyCheckpoint = false;
  if (checkpoint !== undefined && (!isRecord(checkpoint) || checkpoint.schemaVersion !== 3)) {
    checkpoint = undefined;
    retiredLegacyCheckpoint = true;
    needsRewrite = true;
  }
  if (checkpoint !== undefined) records.set(RUN_CHECKPOINT_KEY, checkpoint);

  return { records, retiredLegacyCheckpoint, needsRewrite };
}

class FileTxStoreV3 implements TxStore {
  private tail: Promise<unknown> = Promise.resolve();
  private records: FileRecords | null = null;
  private committedJson: string | null = null;
  private retiredLegacyCheckpoint = false;
  private closed = false;

  constructor(
    private readonly bridge: FileStoreBridge,
    private readonly onUpgradeHook?: () => void,
  ) {}

  open(): Promise<boolean> {
    const run = this.tail.then(async () => {
      if (this.closed) throw new Error('Storage adapter is closed');
      await this.ensureLoaded();
      return this.retiredLegacyCheckpoint;
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    const run = this.tail.then(async () => {
      if (this.closed) throw new Error('Storage adapter is closed');
      const committed = await this.ensureLoaded();
      const candidate: FileRecords = structuredClone(committed);
      const handle: TxHandle = {
        get: async (key) => {
          const v = candidate.get(key);
          return v === undefined ? undefined : structuredClone(v);
        },
        put: async (key, val) => {
          candidate.set(key, structuredClone(val));
        },
        delete: async (key) => {
          candidate.delete(key);
        },
      };
      const value = await body(handle);
      if (mode === 'readwrite') {
        const json = serializeFileStoreV3(candidate);
        if (json !== this.committedJson) {
          try {
            await this.bridge.writeStoreAtomic(json);
          } catch (err) {
            throw new FileStoreError(`Save store write failed: ${errorDetail(err)}`, 'write');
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

  private async ensureLoaded(): Promise<FileRecords> {
    if (this.records !== null) return this.records;
    let raw: string | null;
    try {
      raw = await this.bridge.readStore();
    } catch (err) {
      throw new FileStoreError(`Save store could not be read: ${errorDetail(err)}`, 'load');
    }
    const decoded = decodeFileStoreV3(raw);
    const records = decoded.records;
    const json = serializeFileStoreV3(records);
    if (decoded.needsRewrite) {
      try {
        this.onUpgradeHook?.();
        await this.bridge.writeStoreAtomic(json);
      } catch (err) {
        throw new FileStoreError(`Save store upgrade failed: ${errorDetail(err)}`, 'upgrade');
      }
    }
    this.records = records;
    this.committedJson = json;
    this.retiredLegacyCheckpoint = decoded.retiredLegacyCheckpoint;
    return records;
  }
}

/* ------------------------------------------------------------------ */
/* BaseStorageAdapterV3                                                */
/* ------------------------------------------------------------------ */

abstract class BaseStorageAdapterV3 implements StorageAdapterV3 {
  onTabLockConflict: ((runId: string) => void) | null = null;
  lastResumeRejection: ResumeRejection = 'none';
  abstract readonly isDurable: boolean;
  abstract readonly durabilityWarning: string | null;
  readonly retiredCheckpointNotice: string | null;
  private closed = false;

  constructor(
    protected readonly store: TxStore,
    retiredCheckpointNotice: string | null = null,
  ) {
    this.retiredCheckpointNotice = retiredCheckpointNotice;
  }

  protected abstract acquireTabLock(runId: string): Promise<boolean>;
  protected abstract releaseTabLock(runId: string): void;
  protected abstract dispose(): void;

  async loadSquadron(): Promise<SquadronSaveV3 | null> {
    return this.store.transaction('readonly', async (tx) => normalizeSquadronSaveV3(await tx.get(SQUADRON_SAVE_KEY)));
  }

  async saveSquadron(save: SquadronSaveV3): Promise<void> {
    await this.store.transaction('readwrite', async (tx) => {
      await tx.put(SQUADRON_SAVE_KEY, save);
    });
  }

  async commitHangarMutation(fn: (current: SquadronSaveV3) => SquadronSaveV3 | null): Promise<HangarMutationResultV3> {
    return this.store.transaction('readwrite', async (tx) => {
      const current = normalizeSquadronSaveV3(await tx.get(SQUADRON_SAVE_KEY)) ?? createDefaultSquadronSaveV3();
      const candidate = fn(current);
      if (candidate === null) return { ok: false, squadron: current };
      const persisted = applyMilestoneUnlocksV3({
        ...candidate,
        schemaVersion: 3,
        writerBuild: WRITER_BUILD_V3,
        updatedAtIso: nowIso(),
      });
      await tx.put(SQUADRON_SAVE_KEY, persisted);
      return { ok: true, squadron: persisted };
    });
  }

  async recordBossReached(bossId: BossId): Promise<SquadronSaveV3> {
    return this.store.transaction('readwrite', async (tx) => {
      const current = normalizeSquadronSaveV3(await tx.get(SQUADRON_SAVE_KEY)) ?? createDefaultSquadronSaveV3();
      const next = applyMilestoneUnlocksV3({
        ...current,
        reachedBossIds: unionAll(current.reachedBossIds, [bossId]),
      });
      if (
        next.reachedBossIds.length === current.reachedBossIds.length &&
        next.unlockedBossPractice.length === current.unlockedBossPractice.length
      ) {
        return current;
      }
      const persisted: SquadronSaveV3 = { ...next, updatedAtIso: nowIso() };
      await tx.put(SQUADRON_SAVE_KEY, persisted);
      return persisted;
    });
  }

  async peekCheckpoint(expectedSimSchema: number): Promise<RunCheckpointV3 | null> {
    return this.store.transaction('readonly', async (tx) => {
      const cp = decodeCheckpointV3(await tx.get(RUN_CHECKPOINT_KEY));
      if (cp === null || cp.simSchemaVersion !== expectedSimSchema) return null;
      const save = normalizeSquadronSaveV3(await tx.get(SQUADRON_SAVE_KEY));
      if (save !== null && (save.settledRunIds.includes(cp.ownerRunId) || save.settledRunIds.includes(cp.runId))) {
        return null;
      }
      return cp;
    });
  }

  async loadCheckpoint(
    expectedSimSchema: number,
    expectedContentHash: number,
    opts?: { readonly preserveOnHashMismatch?: boolean },
  ): Promise<RunCheckpointV3 | null> {
    return this.store.transaction('readwrite', async (tx) => {
      const raw = await tx.get(RUN_CHECKPOINT_KEY);
      if (raw === undefined) return null;
      const cp = migrateCheckpointV3(raw, expectedSimSchema, expectedContentHash);
      const save = normalizeSquadronSaveV3(await tx.get(SQUADRON_SAVE_KEY));
      if (cp !== null) {
        if (save === null || (!save.settledRunIds.includes(cp.ownerRunId) && !save.settledRunIds.includes(cp.runId))) {
          return cp;
        }
      } else {
        // A live Classic checkpoint (or any checkpoint when the caller opts in) whose only defect is a
        // stale `contentHash` is left untouched: the Classic overlay hash depends on a ROM that may not
        // be hydrated yet, and a read must never tombstone a run that can still settle.
        const stored = decodeCheckpointV3(raw);
        if (
          stored !== null &&
          stored.simSchemaVersion === expectedSimSchema &&
          stored.contentHash !== expectedContentHash &&
          (save === null || (!save.settledRunIds.includes(stored.ownerRunId) && !save.settledRunIds.includes(stored.runId))) &&
          (opts?.preserveOnHashMismatch === true || isClassicSectorId(stored.nextSectorId))
        ) {
          return null;
        }
      }
      const ownerId = extractCheckpointOwnerRunId(raw);
      if (save !== null && ownerId !== null && !save.settledRunIds.includes(ownerId)) {
        await tx.put(SQUADRON_SAVE_KEY, appendSettledRunIdV3(save, ownerId));
      }
      await tx.delete(RUN_CHECKPOINT_KEY);
      return null;
    });
  }

  async commitSectorCheckpoint(req: AtomicCheckpointCommitV3): Promise<CheckpointCommitResultV3> {
    const next: RunCheckpointV3 = {
      ...req.checkpoint,
      schemaVersion: 3,
      ownerRunId: req.checkpoint.runId,
    };
    const ownsRun = await this.acquireTabLock(next.runId);
    return this.store.transaction('readwrite', async (tx) => {
      const storedSave = normalizeSquadronSaveV3(await tx.get(SQUADRON_SAVE_KEY));
      const storedCp = decodeCheckpointV3(await tx.get(RUN_CHECKPOINT_KEY));
      const base = storedSave ?? req.squadron;

      // Boss Practice zero-save-diff & untouched campaign checkpoint contract.
      if (next.launchSpec?.rules?.rewardsEnabled === false) {
        return { ok: true, paid: false, squadron: base };
      }

      if (storedSave !== null && storedSave.settledRunIds.includes(next.runId)) {
        return { ok: false, conflict: 'already_settled', squadron: storedSave };
      }

      if (storedCp !== null && storedCp.ownerRunId !== next.runId) {
        return {
          ok: false,
          conflict: 'foreign_checkpoint_owner',
          ownerRunId: storedCp.ownerRunId,
          squadron: base,
        };
      }

      if (storedCp !== null && storedCp.ownerRunId === next.runId && storedCp.paidThroughSector >= next.paidThroughSector) {
        return { ok: true, paid: false, squadron: base };
      }

      if (!ownsRun) {
        return { ok: false, conflict: 'tab_lock', squadron: base };
      }

      const credited = storedCp !== null && storedCp.ownerRunId === next.runId ? storedCp.bankedRewards : EMPTY_REWARDS;
      const paid = creditRewardsV3(base, next.bankedRewards, credited, req.squadron.updatedAtIso);
      await tx.put(SQUADRON_SAVE_KEY, paid);
      await tx.put(RUN_CHECKPOINT_KEY, next);
      return { ok: true, paid: true, squadron: paid };
    });
  }

  async commitSortieSettlement(req: SettlementCommitRequestV3): Promise<SquadronSaveV3> {
    const settledSave = await this.store.transaction('readwrite', async (tx) => {
      const storedSave = normalizeSquadronSaveV3(await tx.get(SQUADRON_SAVE_KEY));
      if (storedSave !== null && storedSave.settledRunIds.includes(req.runId)) return storedSave;
      const storedCp = decodeCheckpointV3(await tx.get(RUN_CHECKPOINT_KEY));
      const own = storedCp !== null && storedCp.ownerRunId === req.runId ? storedCp : null;
      const rewardsEnabled = req.rewardsEnabled !== false && own?.launchSpec?.rules?.rewardsEnabled !== false;
      if (!rewardsEnabled) {
        // Boss Practice zero-save-diff & untouched campaign checkpoint contract.
        return storedSave ?? req.squadron;
      }
      const credited = own !== null ? own.bankedRewards : EMPTY_REWARDS;
      const isFinal = req.outcome === 'victory' || req.outcome === 'game_over';
      const eligible = isFinal ? req.rewards : credited;
      const base = storedSave === null ? req.squadron : mergeSettlementBaseV3(storedSave, req.squadron);
      const settled: SquadronSaveV3 = {
        ...creditRewardsV3(base, eligible, credited),
        settledRunIds: unionAll(base.settledRunIds, [req.runId]).slice(-MAX_SETTLED_RUN_IDS),
      };
      await tx.put(SQUADRON_SAVE_KEY, settled);
      if (storedCp !== null && req.deleteCheckpointRunId !== null && storedCp.ownerRunId === req.deleteCheckpointRunId) {
        await tx.delete(RUN_CHECKPOINT_KEY);
      }
      return settled;
    });
    this.releaseTabLock(req.runId);
    return settledSave;
  }

  async deleteCheckpoint(runId: string): Promise<void> {
    await this.store.transaction('readwrite', async (tx) => {
      const raw: unknown = await tx.get(RUN_CHECKPOINT_KEY);
      if (!isRecord(raw) || (raw.ownerRunId !== runId && raw.runId !== runId)) return;
      const ownerId = extractCheckpointOwnerRunId(raw) ?? runId;
      const storedSave = normalizeSquadronSaveV3(await tx.get(SQUADRON_SAVE_KEY));
      if (storedSave !== null && !storedSave.settledRunIds.includes(ownerId)) {
        await tx.put(SQUADRON_SAVE_KEY, appendSettledRunIdV3(storedSave, ownerId));
      }
      await tx.delete(RUN_CHECKPOINT_KEY);
    });
    this.releaseTabLock(runId);
  }

  async discardUnlockedCheckpoint(runId: string): Promise<boolean> {
    const acquired = await this.acquireTabLock(runId);
    if (!acquired) return false;
    await this.deleteCheckpoint(runId);
    return true;
  }

  releaseRunLock(runId: string): void {
    this.releaseTabLock(runId);
  }

  async consumeCheckpointForResume(
    runId: string,
    expected?: { readonly simSchemaVersion?: number; readonly contentHash?: number },
  ): Promise<RunCheckpointV3 | null> {
    const readLive = (): Promise<{ cp: RunCheckpointV3 | null; save: SquadronSaveV3 | null }> =>
      this.store.transaction('readonly', async (tx) => ({
        cp: decodeCheckpointV3(await tx.get(RUN_CHECKPOINT_KEY)),
        save: normalizeSquadronSaveV3(await tx.get(SQUADRON_SAVE_KEY)),
      }));
    const peeked = await readLive();
    if (peeked.cp === null || (peeked.cp.ownerRunId !== runId && peeked.cp.runId !== runId)) {
      this.lastResumeRejection = 'missing';
      return null;
    }
    if (!(await this.acquireTabLock(runId))) {
      this.lastResumeRejection = 'tab_lock';
      return null;
    }
    // The lease arbitration takes time: the run may have settled, been replaced, or failed the
    // caller's registry check meanwhile, so both records are re-read before the lease is honoured.
    let fresh: { cp: RunCheckpointV3 | null; save: SquadronSaveV3 | null };
    try {
      fresh = await readLive();
    } catch (err: unknown) {
      this.releaseTabLock(runId);
      throw err;
    }
    const freshCp = fresh.cp;
    const save = fresh.save;
    if (
      freshCp === null ||
      (freshCp.ownerRunId !== runId && freshCp.runId !== runId) ||
      (save !== null &&
        (save.settledRunIds.includes(freshCp.ownerRunId) || save.settledRunIds.includes(freshCp.runId))) ||
      (expected?.simSchemaVersion !== undefined && freshCp.simSchemaVersion !== expected.simSchemaVersion) ||
      (expected?.contentHash !== undefined && freshCp.contentHash !== expected.contentHash)
    ) {
      this.releaseTabLock(runId);
      this.lastResumeRejection = 'missing';
      return null;
    }
    this.lastResumeRejection = 'none';
    return freshCp;
  }

  exportSaveJson(save: SquadronSaveV3): string {
    return exportSaveJsonV3(save);
  }

  importSaveJson(raw: string): SquadronSaveV3 | null {
    return importSaveJsonV3(raw);
  }

  async importAndPersistSave(raw: string): Promise<SquadronSaveV3 | null> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
    const upgraded = upgradeRecordToV3(parsed);
    if (upgraded.status !== 'ok') return null;
    return this.store.transaction('readwrite', async (tx) => {
      const existingCp: unknown = await tx.get(RUN_CHECKPOINT_KEY);
      const retiredOwnerId =
        isRecord(existingCp) && existingCp.schemaVersion === 3 ? extractCheckpointOwnerRunId(existingCp) : null;
      if (upgraded.backupV2 !== null) {
        await tx.put(SQUADRON_BACKUP_V2_KEY, upgraded.backupV2);
      }
      if (upgraded.backupV1 !== null) {
        const existingB1 = await tx.get(SQUADRON_BACKUP_V1_KEY);
        if (existingB1 === undefined) await tx.put(SQUADRON_BACKUP_V1_KEY, upgraded.backupV1);
      }
      const stamped: SquadronSaveV3 = appendSettledRunIdV3(
        { ...upgraded.save, updatedAtIso: nowIso() },
        retiredOwnerId,
      );
      await tx.put(SQUADRON_SAVE_KEY, stamped);
      await tx.delete(RUN_CHECKPOINT_KEY);
      return stamped;
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.dispose();
    this.onTabLockConflict = null;
  }
}

/* ------------------------------------------------------------------ */
/* IndexedDB v3 opener & adapter                                       */
/* ------------------------------------------------------------------ */

interface OpenDatabaseV3Result {
  readonly db: IDBDatabase;
  readonly retiredLegacyCheckpoint: boolean;
}

function openDatabaseV3(options?: StorageAdapterOptions): Promise<OpenDatabaseV3Result> {
  return new Promise<OpenDatabaseV3Result>((resolve, reject) => {
    let retiredLegacyCheckpoint = false;
    let upgradeStarted = false;
    let upgradeError: unknown = null;
    const req = indexedDB.open(STORAGE_DB_NAME, STORAGE_DB_VERSION_V3);

    req.onblocked = () => {
      options?.onBlocked?.();
    };

    req.onupgradeneeded = (ev: IDBVersionChangeEvent) => {
      const db = req.result;
      const tx = req.transaction;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (ev.oldVersion > 0 && ev.oldVersion < STORAGE_DB_VERSION_V3 && tx !== null) {
        upgradeStarted = true;
        const store = tx.objectStore(STORE_NAME);
        let rawSave: unknown = undefined;
        let rawCp: unknown = undefined;
        let existingBackupV1: unknown = undefined;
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
            if (rawSave !== undefined) {
              const upgraded = upgradeRecordToV3(rawSave);
              if (upgraded.status !== 'ok') {
                // Abort cleanly WITHOUT deleting run_checkpoint or overwriting squadron_save!
                abortWith(new Error(upgraded.reason));
                return;
              }
              if (upgraded.backupV2 !== null) {
                store.put(upgraded.backupV2, SQUADRON_BACKUP_V2_KEY);
              }
              if (upgraded.backupV1 !== null && existingBackupV1 === undefined) {
                store.put(upgraded.backupV1, SQUADRON_BACKUP_V1_KEY);
              }
              store.put(upgraded.save, SQUADRON_SAVE_KEY);
            }
            if (rawCp !== undefined && (!isRecord(rawCp) || rawCp.schemaVersion !== 3)) {
              store.delete(RUN_CHECKPOINT_KEY);
              retiredLegacyCheckpoint = true;
            }
            options?.onUpgradeHook?.();
          } catch (err) {
            abortWith(err);
          }
        };

        const saveReq = store.get(SQUADRON_SAVE_KEY);
        const cpReq = store.get(RUN_CHECKPOINT_KEY);
        const b1Req = store.get(SQUADRON_BACKUP_V1_KEY);
        saveReq.onsuccess = () => {
          rawSave = saveReq.result;
          finishUpgrade();
        };
        cpReq.onsuccess = () => {
          rawCp = cpReq.result;
          finishUpgrade();
        };
        b1Req.onsuccess = () => {
          existingBackupV1 = b1Req.result;
          finishUpgrade();
        };
        saveReq.onerror = () => abortWith(saveReq.error ?? new Error('V3 upgrade failed reading squadron_save'));
        cpReq.onerror = () => abortWith(cpReq.error ?? new Error('V3 upgrade failed reading run_checkpoint'));
        b1Req.onerror = () => abortWith(b1Req.error ?? new Error('V3 upgrade failed reading squadron_save_backup_v1'));
      }
    };

    req.onsuccess = () => resolve({ db: req.result, retiredLegacyCheckpoint });
    req.onerror = () => {
      if (upgradeStarted || upgradeError !== null) {
        reject(new DatabaseUpgradeError(upgradeError ?? req.error));
      } else {
        reject(req.error ?? new Error('IndexedDB v3 open failed'));
      }
    };
  });
}

export class IndexedDBStorageV3 extends BaseStorageAdapterV3 {
  static async open(options?: StorageAdapterOptions): Promise<IndexedDBStorageV3> {
    if (typeof indexedDB === 'undefined') throw new DOMException('IndexedDB is not available', 'InvalidStateError');
    const { db, retiredLegacyCheckpoint } = await openDatabaseV3(options);
    return new IndexedDBStorageV3(db, options, retiredLegacyCheckpoint ? RETIRED_LEGACY_CHECKPOINT_NOTICE_V3 : null);
  }

  override readonly isDurable = true;
  override readonly durabilityWarning: string | null = null;

  private readonly tabId = newTabId();
  private readonly arbitrationMs: number;
  private readonly channel: BroadcastChannel | null;
  private readonly peers = new Map<string, { runId: string; at: number }>();
  private claimedRunId: string | null = null;
  private claimedAt = 0;
  private readonly onPageHide = (): void => {
    if (this.claimedRunId !== null) this.releaseTabLock(this.claimedRunId);
  };

  private constructor(db: IDBDatabase, options?: StorageAdapterOptions, retiredCheckpointNotice: string | null = null) {
    super(new IndexedDbTxStore(db), retiredCheckpointNotice);
    this.arbitrationMs = options?.arbitrationMs ?? DEFAULT_ARBITRATION_MS;
    db.onversionchange = () => {
      options?.onVersionChange?.();
      this.close();
    };
    requestPersistentStorage();
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(TAB_LOCK_CHANNEL);
      this.channel.onmessage = (ev: MessageEvent) => this.onLockMessage(ev.data);
      if (typeof window !== 'undefined') window.addEventListener('pagehide', this.onPageHide);
    } else {
      this.channel = null;
    }
  }

  protected override async acquireTabLock(runId: string): Promise<boolean> {
    if (this.channel === null) return true;
    if (this.claimedRunId === runId) return true;
    this.peers.clear();
    this.post({ type: 'probe', tabId: this.tabId });
    await sleep(this.arbitrationMs);
    if (this.heldByPeer(runId)) {
      this.rejectLock(runId);
      return false;
    }
    this.claimedRunId = runId;
    this.claimedAt = Date.now();
    this.post({ type: 'claim', tabId: this.tabId, runId, at: this.claimedAt });
    await sleep(this.arbitrationMs);
    return this.claimedRunId === runId;
  }

  protected override releaseTabLock(runId: string): void {
    if (this.claimedRunId !== runId) return;
    this.claimedRunId = null;
    this.post({ type: 'release', tabId: this.tabId, runId });
  }

  protected override dispose(): void {
    if (this.claimedRunId !== null) this.releaseTabLock(this.claimedRunId);
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.onPageHide);
    this.channel?.close();
    this.peers.clear();
    this.store.close();
  }

  private heldByPeer(runId: string): boolean {
    for (const peer of this.peers.values()) if (peer.runId === runId) return true;
    return false;
  }

  private peerWins(peer: { tabId: string; at: number }): boolean {
    return peer.at < this.claimedAt || (peer.at === this.claimedAt && peer.tabId < this.tabId);
  }

  private onLockMessage(raw: unknown): void {
    const msg = decodeLockMessage(raw);
    if (msg === null || msg.tabId === this.tabId) return;
    switch (msg.type) {
      case 'probe':
        if (this.claimedRunId !== null) {
          this.post({ type: 'presence', tabId: this.tabId, runId: this.claimedRunId, at: this.claimedAt });
        }
        return;
      case 'release':
        this.peers.delete(msg.tabId);
        return;
      case 'claim':
      case 'presence': {
        this.peers.set(msg.tabId, { runId: msg.runId, at: msg.at });
        if (this.claimedRunId === msg.runId) {
          if (this.peerWins(msg)) {
            this.loseLock(msg.runId);
          } else if (msg.type === 'claim') {
            this.post({ type: 'presence', tabId: this.tabId, runId: this.claimedRunId, at: this.claimedAt });
          }
        }
        return;
      }
    }
  }

  private loseLock(runId: string): void {
    this.releaseTabLock(runId);
    this.rejectLock(runId);
  }

  private rejectLock(runId: string): void {
    this.onTabLockConflict?.(runId);
  }

  private post(msg: TabLockMessage): void {
    try {
      this.channel?.postMessage(msg);
    } catch {
      // channel already closed
    }
  }
}

export class MemoryStorageAdapterV3 extends BaseStorageAdapterV3 {
  override readonly isDurable = false;
  override readonly durabilityWarning: string | null;

  constructor(durabilityWarning: string = MEMORY_DURABILITY_WARNING) {
    super(new MemoryTxStore());
    this.durabilityWarning = durabilityWarning;
  }

  protected override async acquireTabLock(): Promise<boolean> {
    return true;
  }

  protected override releaseTabLock(): void {
    // single-tab by nature
  }

  protected override dispose(): void {
    this.store.close();
  }
}

export class TauriFileStorageV3 extends BaseStorageAdapterV3 {
  static async open(bridge: TauriCoreBridge, options?: StorageAdapterOptions): Promise<TauriFileStorageV3> {
    const store = new FileTxStoreV3(tauriFileStoreBridge(bridge), options?.onUpgradeHook);
    const retiredLegacyCheckpoint = await store.open();
    return new TauriFileStorageV3(store, retiredLegacyCheckpoint ? RETIRED_LEGACY_CHECKPOINT_NOTICE_V3 : null);
  }

  override readonly isDurable = true;
  override readonly durabilityWarning: string | null = null;

  private constructor(store: FileTxStoreV3, retiredCheckpointNotice: string | null) {
    super(store, retiredCheckpointNotice);
  }

  protected override async acquireTabLock(): Promise<boolean> {
    return true;
  }

  protected override releaseTabLock(): void {
    // single-tab by nature
  }

  protected override dispose(): void {
    this.store.close();
  }
}

export function createTauriFileStorageAdapterV3(
  bridge: TauriCoreBridge,
  opts?: StorageAdapterOptions,
): Promise<TauriFileStorageV3> {
  return TauriFileStorageV3.open(bridge, opts);
}

/**
 * v0.4 V3 Storage Factory: opens `TauriFileStorageV3` (formatVersion 3) on desktop or
 * `IndexedDBStorageV3` (DB v3) on Web, upgrading genuine DB-v1/DB-v2 & format-2 stores
 * with clean settings-preserving resets, backup preservation, and safe fallback on error.
 */
export async function createStorageAdapterV3(options?: StorageAdapterOptions): Promise<StorageAdapterV3> {
  const bridge: TauriCoreBridge | null =
    options?.tauriBridge === undefined ? (getTauriBridge()?.core ?? null) : options.tauriBridge;
  if (bridge !== null) {
    try {
      return await TauriFileStorageV3.open(bridge, options);
    } catch (err) {
      return new MemoryStorageAdapterV3(
        err instanceof FileStoreError && err.reason === 'upgrade' ? FILE_STORE_UPGRADE_FALLBACK_WARNING : FILE_STORE_CORRUPT_WARNING,
      );
    }
  }
  try {
    return await IndexedDBStorageV3.open(options);
  } catch (err) {
    return new MemoryStorageAdapterV3(
      err instanceof DatabaseUpgradeError ? UPGRADE_FALLBACK_WARNING : MEMORY_DURABILITY_WARNING,
    );
  }
}
