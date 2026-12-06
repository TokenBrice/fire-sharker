// Fire Sharker v0.1 — IndexedDB persistence with single-transaction atomic commits.
//
// One object store holds two records: `squadron_save` (meta progression) and
// `run_checkpoint` (the active run). Every credit of run rewards is applied inside the
// SAME IndexedDB transaction that advances or deletes the checkpoint, so a crash can
// never persist a payout and forget it (or the reverse). Checkpoint commits are
// idempotent by `(runId, paidThroughSector)`; settlements by `settledRunIds`.
import type {
  AtomicCheckpointCommit,
  AtomicSettlementCommit,
  BankedRunRewards,
  ColorBlindMode,
  DisplayScaleMode,
  EquippedModuleSlot,
  GraphicsQuality,
  PilotLoadout,
  RetrofitCommand,
  RunCheckpointV1,
  RunMode,
  ScreenShakeMode,
  SquadronSaveV1,
  UserSettingsSave,
} from '../content/saveTypes';
import { applyAirframeAutoUnlocks } from '../content/airframes';
import { MODULES } from '../content/modules';
import type {
  AirframeId,
  BlueprintId,
  BossId,
  EvolutionId,
  ModuleId,
  ModuleSlot,
  ModuleTier,
  ResolvedPilotLoadout,
  SectorId,
  TechTier,
  WeaponId,
} from '../content/types';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

export const STORAGE_DB_NAME = 'fire_sharker_db';
export const STORAGE_DB_VERSION = 1;
export const STORE_NAME = 'records';
export const SQUADRON_SAVE_KEY = 'squadron_save';
export const RUN_CHECKPOINT_KEY = 'run_checkpoint';
export const TAB_LOCK_CHANNEL = 'fire_sharker_tab_lock';

export const MEMORY_DURABILITY_WARNING =
  'Storage unavailable (private browsing) — progress will not persist after closing this tab.';

const SAVE_EXPORT_FORMAT = 'fire_sharker_save';
const DEFAULT_ARBITRATION_MS = 40;
/** Starter trinity every squadron owns; old saves are migrated to include it. */
export const STARTER_WEAPONS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam'];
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
}

export interface StorageAdapter {
  /** `true` for IndexedDB, `false` for the in-memory fallback. */
  readonly isDurable: boolean;
  readonly durabilityWarning: string | null;
  readonly lastResumeRejection: ResumeRejection;
  /** Invoked when another tab already owns the run this tab tried to resume. */
  onTabLockConflict: ((runId: string) => void) | null;
  loadSquadron(): Promise<SquadronSaveV1 | null>;
  saveSquadron(save: SquadronSaveV1): Promise<void>;
  /** Returns `null` (and discards) stale or incompatible checkpoints; never touches `squadron_save`. */
  loadCheckpoint(expectedSimSchema: number, expectedContentHash: number): Promise<RunCheckpointV1 | null>;
  /** Credits the checkpoint's reward delta and stores both records in ONE transaction. */
  commitSectorCheckpoint(req: AtomicCheckpointCommit): Promise<SquadronSaveV1>;
  /** Settles a run (payout + `settledRunIds` + checkpoint delete) in ONE transaction. */
  commitSortieSettlement(req: SettlementCommitRequest): Promise<SquadronSaveV1>;
  /** Acquires the multi-tab lease for `runId` and returns its checkpoint, or `null`. */
  consumeCheckpointForResume(runId: string): Promise<RunCheckpointV1 | null>;
  /** Durably deletes `run_checkpoint` when it belongs to `runId`, then releases the tab lease. */
  deleteCheckpoint(runId: string): Promise<void>;
  /** Releases this tab's lease on `runId` (e.g. when a checkpoint fails to deserialize). */
  releaseRunLock(runId: string): void;
  exportSaveJson(save: SquadronSaveV1): string;
  importSaveJson(raw: string): SquadronSaveV1 | null;
  close(): void;
}

export interface StorageAdapterOptions {
  /** BroadcastChannel arbitration window in ms (lower = faster resume; used by tests). */
  readonly arbitrationMs?: number;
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nowIso(): string {
  return new Date().toISOString();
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
};

/**
 * Credits `total − credited` onto `base`. Banked reward counters are cumulative for a run,
 * so the delta is what has not been paid yet; list-shaped rewards are set unions.
 */
function creditRewards(
  base: SquadronSaveV1,
  total: BankedRunRewards,
  credited: BankedRunRewards,
  updatedAtIso: string = nowIso(),
): SquadronSaveV1 {
  const progress: Partial<Record<BlueprintId, number>> = { ...base.blueprintFragmentProgress };
  for (const id of Object.keys(total.blueprintFragmentProgress) as BlueprintId[]) {
    const gain = Math.max(0, (total.blueprintFragmentProgress[id] ?? 0) - (credited.blueprintFragmentProgress[id] ?? 0));
    if (gain > 0) progress[id] = (progress[id] ?? 0) + gain;
  }
  return {
    ...base,
    updatedAtIso,
    salvage: base.salvage + Math.max(0, total.salvage - credited.salvage),
    squadronXp: base.squadronXp + Math.max(0, total.squadronXp - credited.squadronXp),
    blueprintFragments: base.blueprintFragments + Math.max(0, total.blueprintFragments - credited.blueprintFragments),
    blueprintFragmentProgress: progress,
    unlockedBlueprints: unionAll(base.unlockedBlueprints, total.newBlueprints),
    clearedBossIds: unionAll(base.clearedBossIds, total.clearedBossIds),
    reachedBossIds: unionAll(base.reachedBossIds, total.reachedBossIds),
  };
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
  };
}

/* ------------------------------------------------------------------ */
/* Squadron save: defaults & migration                                 */
/* ------------------------------------------------------------------ */

const MODULE_SLOTS: readonly ModuleSlot[] = ['shield_core', 'wingman', 'ordnance', 'avionics'];
const SCREEN_SHAKE_MODES: readonly ScreenShakeMode[] = ['full', 'reduced', 'off'];
const COLOR_BLIND_MODES: readonly ColorBlindMode[] = ['off', 'deuteranopia', 'protanopia', 'tritanopia', 'high_contrast'];
const GRAPHICS_QUALITIES: readonly GraphicsQuality[] = ['auto', 'high', 'balanced', 'retro'];
const DISPLAY_SCALE_MODES: readonly DisplayScaleMode[] = ['sharp_fit', 'integer'];

const DEFAULT_SETTINGS: UserSettingsSave = {
  alwaysShowHitbox: false,
  screenShake: 'full',
  reducedFlash: false,
  colorBlindMode: 'off',
  audioAlertBanners: true,
  defaultAutofire: true,
  stickDeadzone: 0.15,
  masterVolume: 0.8,
  musicVolume: 0.6,
  sfxVolume: 0.8,
  muted: false,
  graphicsQuality: 'auto',
  displayScaleMode: 'sharp_fit',
  keyBindings: {},
};

export function createDefaultSquadronSave(): SquadronSaveV1 {
  const loadout: PilotLoadout = {
    airframeId: 'chassis_balanced',
    primaryWeaponId: 'wpn_spread',
    primaryEvolutionId: null,
    secondaryWeaponId: null,
    secondaryEvolutionId: null,
    modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
  };
  return {
    schemaVersion: 1,
    updatedAtIso: nowIso(),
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
    settledRunIds: [],
    p1Loadout: loadout,
    p2Loadout: loadout,
    coopModeEnabled: false,
    loadoutPresets: [],
    settings: { ...DEFAULT_SETTINGS, keyBindings: {} },
    stats: { totalSorties: 0, bestScoreSolo: 0, bestScoreCoop: 0, bestSector1Ticks: null, totalFullDismantles: 0 },
  };
}

const MODULE_TIERS: readonly ModuleTier[] = ['standard', 'military', 'prototype'];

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
  const primaryWeaponId = (typeof raw.primaryWeaponId === 'string' ? raw.primaryWeaponId : fallback.primaryWeaponId) as WeaponId;
  let secondaryWeaponId = typeof raw.secondaryWeaponId === 'string' ? (raw.secondaryWeaponId as WeaponId) : null;
  let secondaryEvolutionId = typeof raw.secondaryEvolutionId === 'string' ? (raw.secondaryEvolutionId as EvolutionId) : null;
  if (secondaryWeaponId === primaryWeaponId) {
    secondaryWeaponId = null;
    secondaryEvolutionId = null;
  }
  return {
    airframeId: (typeof raw.airframeId === 'string' ? raw.airframeId : fallback.airframeId) as AirframeId,
    primaryWeaponId,
    primaryEvolutionId: typeof raw.primaryEvolutionId === 'string' ? (raw.primaryEvolutionId as EvolutionId) : null,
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
    displayScaleMode: DISPLAY_SCALE_MODES.includes(raw.displayScaleMode as DisplayScaleMode)
      ? (raw.displayScaleMode as DisplayScaleMode)
      : DEFAULT_SETTINGS.displayScaleMode,
    keyBindings,
  };
}

/**
 * Validates/migrates a raw `squadron_save` record to V1. Unknown versions and
 * non-objects yield `null`; individual corrupt or missing fields fall back to defaults
 * so one bad field never wipes the whole squadron.
 */
export function migrateSquadronSave(raw: unknown): SquadronSaveV1 | null {
  if (!isRecord(raw) || raw.schemaVersion !== 1) return null;
  const defaults = createDefaultSquadronSave();
  const stats = isRecord(raw.stats) ? raw.stats : {};
  const unlockedModules: Partial<Record<ModuleId, readonly ModuleTier[]>> = {};
  if (isRecord(raw.unlockedModules)) {
    for (const [id, tiers] of Object.entries(raw.unlockedModules)) unlockedModules[id as ModuleId] = strArray(tiers) as ModuleTier[];
  }
  const presets: PilotLoadout[] = Array.isArray(raw.loadoutPresets)
    ? raw.loadoutPresets.filter(isRecord).map((p) => migrateLoadout(p, defaults.p1Loadout))
    : [];
  return applyAirframeAutoUnlocks({
    schemaVersion: 1,
    updatedAtIso: str(raw.updatedAtIso, defaults.updatedAtIso),
    salvage: num(raw.salvage, 0),
    squadronXp: num(raw.squadronXp, 0),
    squadronRank: num(raw.squadronRank, defaults.squadronRank),
    techTier: isTechTier(raw.techTier) ? raw.techTier : defaults.techTier,
    blueprintFragments: num(raw.blueprintFragments, 0),
    blueprintFragmentProgress: numRecord(raw.blueprintFragmentProgress) as Partial<Record<BlueprintId, number>>,
    unlockedBlueprints: strArray(raw.unlockedBlueprints) as BlueprintId[],
    unlockedAirframes: strArray(raw.unlockedAirframes) as AirframeId[],
    secondaryHardpointUnlocked: bool(raw.secondaryHardpointUnlocked, false),
    // Starter trinity is always unlocked so Flame & Beam show up in old saves' Hangars.
    unlockedWeapons: unionAll(strArray(raw.unlockedWeapons) as WeaponId[], STARTER_WEAPONS),
    unlockedEvolutions: strArray(raw.unlockedEvolutions) as EvolutionId[],
    unlockedModules,
    unlockedActCiphers: num(raw.unlockedActCiphers, 0),
    unlockedBossPractice: strArray(raw.unlockedBossPractice) as BossId[],
    clearedBossIds: strArray(raw.clearedBossIds) as BossId[],
    reachedBossIds: strArray(raw.reachedBossIds) as BossId[],
    settledRunIds: strArray(raw.settledRunIds).slice(-MAX_SETTLED_RUN_IDS),
    p1Loadout: migrateLoadout(raw.p1Loadout, defaults.p1Loadout),
    p2Loadout: migrateLoadout(raw.p2Loadout, defaults.p2Loadout),
    coopModeEnabled: bool(raw.coopModeEnabled, false),
    loadoutPresets: presets,
    settings: migrateSettings(raw.settings),
    stats: {
      totalSorties: num(stats.totalSorties, 0),
      bestScoreSolo: num(stats.bestScoreSolo, 0),
      bestScoreCoop: num(stats.bestScoreCoop, 0),
      bestSector1Ticks: typeof stats.bestSector1Ticks === 'number' ? stats.bestSector1Ticks : null,
      totalFullDismantles: num(stats.totalFullDismantles, 0),
    },
  });
}

/* ------------------------------------------------------------------ */
/* Checkpoint validation & migration                                   */
/* ------------------------------------------------------------------ */

function decodeCheckpoint(raw: unknown): RunCheckpointV1 | null {
  if (!isRecord(raw) || raw.schemaVersion !== 1) return null;
  if (typeof raw.runId !== 'string' || raw.runId.length === 0) return null;
  if (typeof raw.simSchemaVersion !== 'number' || typeof raw.contentHash !== 'number') return null;
  if (typeof raw.paidThroughSector !== 'number' || raw.paidThroughSector < 0) return null;
  if (raw.mode !== 'solo' && raw.mode !== 'coop') return null;
  if (!isRecord(raw.p1LoadoutSnapshot)) return null;
  if (raw.p2LoadoutSnapshot !== null && !isRecord(raw.p2LoadoutSnapshot)) return null;
  const retrofitCommands: RetrofitCommand[] = Array.isArray(raw.retrofitCommands)
    ? (raw.retrofitCommands.filter(isRecord) as unknown as RetrofitCommand[])
    : [];
  return {
    schemaVersion: 1,
    runId: raw.runId,
    savedAtIso: str(raw.savedAtIso, ''),
    simSchemaVersion: raw.simSchemaVersion,
    contentHash: raw.contentHash,
    paidThroughSector: raw.paidThroughSector,
    mode: raw.mode as RunMode,
    nextSectorId: (typeof raw.nextSectorId === 'string' ? raw.nextSectorId : 'sec_1_emerald_foothills') as SectorId,
    seed: num(raw.seed, 0),
    p1LoadoutSnapshot: raw.p1LoadoutSnapshot as unknown as ResolvedPilotLoadout,
    p2LoadoutSnapshot: (raw.p2LoadoutSnapshot ?? null) as unknown as ResolvedPilotLoadout | null,
    worldSnapshot: raw.worldSnapshot,
    inputLog: Array.isArray(raw.inputLog) ? raw.inputLog.filter((x): x is number => typeof x === 'number') : [],
    retrofitCommands,
    bankedRewards: migrateRewards(raw.bankedRewards),
    ...(typeof raw.maxSectorIndex === 'number' && Number.isFinite(raw.maxSectorIndex) && raw.maxSectorIndex >= 0
      ? { maxSectorIndex: raw.maxSectorIndex }
      : {}),
  };
}

/**
 * Returns the checkpoint only when it matches the running build's sim schema and content
 * hash; stale or corrupt checkpoints yield `null`.
 */
export function migrateCheckpoint(raw: unknown, expectedSimSchema: number, expectedContentHash: number): RunCheckpointV1 | null {
  const cp = decodeCheckpoint(raw);
  if (cp === null || cp.simSchemaVersion !== expectedSimSchema || cp.contentHash !== expectedContentHash) return null;
  return cp;
}

/* ------------------------------------------------------------------ */
/* JSON export / import                                                */
/* ------------------------------------------------------------------ */

export function exportSaveJson(save: SquadronSaveV1): string {
  return JSON.stringify({ format: SAVE_EXPORT_FORMAT, schemaVersion: 1, exportedAtIso: nowIso(), save });
}

export function importSaveJson(raw: string): SquadronSaveV1 | null {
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
 * snapshot only contributes run statistics, merged monotonically. Hangar purchases or payouts
 * made by another tab (or an earlier checkpoint) can never be overwritten by a stale snapshot.
 */
function mergeSettlementBase(stored: SquadronSaveV1, caller: SquadronSaveV1): SquadronSaveV1 {
  const a = stored.stats;
  const b = caller.stats;
  return {
    ...stored,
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
  private closed = false;

  constructor(protected readonly store: TxStore) {}

  protected abstract acquireTabLock(runId: string): Promise<boolean>;
  protected abstract releaseTabLock(runId: string): void;
  protected abstract dispose(): void;

  async loadSquadron(): Promise<SquadronSaveV1 | null> {
    return this.store.transaction('readonly', async (tx) => migrateSquadronSave(await tx.get(SQUADRON_SAVE_KEY)));
  }

  async saveSquadron(save: SquadronSaveV1): Promise<void> {
    await this.store.transaction('readwrite', async (tx) => {
      await tx.put(SQUADRON_SAVE_KEY, save);
    });
  }

  async loadCheckpoint(expectedSimSchema: number, expectedContentHash: number): Promise<RunCheckpointV1 | null> {
    return this.store.transaction('readwrite', async (tx) => {
      const raw = await tx.get(RUN_CHECKPOINT_KEY);
      if (raw === undefined) return null;
      const cp = migrateCheckpoint(raw, expectedSimSchema, expectedContentHash);
      if (cp !== null) {
        const save = migrateSquadronSave(await tx.get(SQUADRON_SAVE_KEY));
        if (save === null || !save.settledRunIds.includes(cp.runId)) return cp;
      }
      // Stale, incompatible, corrupt, or already settled: discard, leaving squadron_save untouched.
      await tx.delete(RUN_CHECKPOINT_KEY);
      return null;
    });
  }

  async commitSectorCheckpoint(req: AtomicCheckpointCommit): Promise<SquadronSaveV1> {
    const next = req.checkpoint;
    // Claim the lease BEFORE opening the transaction: an IndexedDB transaction must not be
    // held open across the async BroadcastChannel arbitration window. Owning the lease keeps
    // another tab from resuming this live run while it is still being played here.
    const ownsRun = await this.acquireTabLock(next.runId);
    return this.store.transaction('readwrite', async (tx) => {
      const storedSave = migrateSquadronSave(await tx.get(SQUADRON_SAVE_KEY));
      const storedCp = decodeCheckpoint(await tx.get(RUN_CHECKPOINT_KEY));
      const alreadySettled = storedSave !== null && storedSave.settledRunIds.includes(next.runId);
      const alreadyPaid =
        storedCp !== null && storedCp.runId === next.runId && storedCp.paidThroughSector >= next.paidThroughSector;
      // A retried (or older) boundary, or a settled run, must never pay twice.
      if (alreadySettled || alreadyPaid) return storedSave ?? req.squadron;
      // Another tab owns this run's lease: do not overwrite its checkpoint or payout.
      if (!ownsRun) return storedSave ?? req.squadron;
      const credited = storedCp !== null && storedCp.runId === next.runId ? storedCp.bankedRewards : EMPTY_REWARDS;
      // Anchor to the durable record so Hangar purchases and other tabs' payouts survive.
      const base = storedSave ?? req.squadron;
      const paid = applyAirframeAutoUnlocks(creditRewards(base, next.bankedRewards, credited, req.squadron.updatedAtIso));
      await tx.put(SQUADRON_SAVE_KEY, paid);
      await tx.put(RUN_CHECKPOINT_KEY, next);
      return paid;
    });
  }

  async commitSortieSettlement(req: SettlementCommitRequest): Promise<SquadronSaveV1> {
    const settledSave = await this.store.transaction('readwrite', async (tx) => {
      const storedSave = migrateSquadronSave(await tx.get(SQUADRON_SAVE_KEY));
      if (storedSave !== null && storedSave.settledRunIds.includes(req.runId)) return storedSave; // strict no-op
      const storedCp = decodeCheckpoint(await tx.get(RUN_CHECKPOINT_KEY));
      const own = storedCp !== null && storedCp.runId === req.runId ? storedCp : null;
      const credited = own !== null ? own.bankedRewards : EMPTY_REWARDS;
      const isFinal = req.outcome === 'victory' || req.outcome === 'game_over';
      // Abort banks only the checkpoint's uncredited delta — never post-checkpoint (mid-sector) earnings.
      const eligible = isFinal ? req.rewards : credited;
      const base = storedSave === null ? req.squadron : mergeSettlementBase(storedSave, req.squadron);
      const settled: SquadronSaveV1 = applyAirframeAutoUnlocks({
        ...creditRewards(base, eligible, credited),
        settledRunIds: unionAll(base.settledRunIds, [req.runId]).slice(-MAX_SETTLED_RUN_IDS),
      });
      await tx.put(SQUADRON_SAVE_KEY, settled);
      if (storedCp !== null && req.deleteCheckpointRunId !== null && storedCp.runId === req.deleteCheckpointRunId) {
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
      if (isRecord(raw) && raw.runId === runId) await tx.delete(RUN_CHECKPOINT_KEY);
    });
    this.releaseTabLock(runId);
  }

  releaseRunLock(runId: string): void {
    this.releaseTabLock(runId);
  }

  async consumeCheckpointForResume(runId: string): Promise<RunCheckpointV1 | null> {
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

  exportSaveJson(save: SquadronSaveV1): string {
    return exportSaveJson(save);
  }

  importSaveJson(raw: string): SquadronSaveV1 | null {
    return importSaveJson(raw);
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

function openDatabase(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(STORAGE_DB_NAME, STORAGE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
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
    return new IndexedDBStorage(await openDatabase(), options);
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

  private constructor(db: IDBDatabase, options?: StorageAdapterOptions) {
    super(new IndexedDbTxStore(db));
    this.arbitrationMs = options?.arbitrationMs ?? DEFAULT_ARBITRATION_MS;
    db.onversionchange = () => this.close();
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
  constructor() {
    super(new MemoryTxStore());
  }

  override readonly isDurable = false;
  override readonly durabilityWarning: string | null = MEMORY_DURABILITY_WARNING;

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
/* Factory                                                             */
/* ------------------------------------------------------------------ */

/** Opens IndexedDB; falls back transparently to memory when storage is unavailable. */
export async function createStorageAdapter(options?: StorageAdapterOptions): Promise<StorageAdapter> {
  try {
    return await IndexedDBStorage.open(options);
  } catch {
    return new MemoryStorageAdapter();
  }
}
