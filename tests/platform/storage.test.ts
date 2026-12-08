import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BankedRunRewards, LaunchRunSpec, PilotLoadout, RunCheckpointV2, RunCheckpointV3, SquadronSaveV1 } from '../../src/content/saveTypes';
import { DEFAULT_RUN_RULES, type ResolvedPilotLoadout } from '../../src/content/types';
import { BOSS_REACH_XP_BONUS } from '../../src/content/unlockRules';
import { TauriStoreCommands, type TauriCoreBridge } from '../../src/platform/tauriBridge';
import {
  EMPTY_REWARDS,
  FILE_STORE_CORRUPT_WARNING,
  FILE_STORE_FORMAT_VERSION,
  FILE_STORE_UPGRADE_FALLBACK_WARNING,
  IndexedDBStorage,
  MAX_SETTLED_RUN_IDS,
  MEMORY_DURABILITY_WARNING,
  MemoryStorageAdapter,
  MemoryStorageAdapterV3,
  RETIRED_V1_CHECKPOINT_NOTICE,
  RUN_CHECKPOINT_KEY,
  SQUADRON_BACKUP_V1_KEY,
  STORAGE_DB_NAME,
  STORAGE_DB_VERSION,
  STORE_NAME,
  SQUADRON_SAVE_KEY,
  TauriFileStorage,
  UPGRADE_FALLBACK_WARNING,
  WRITER_BUILD_V3,
  createDefaultSquadronSave,
  createDefaultSquadronSaveV3,
  createStorageAdapter,
  createStorageAdapterV3,
  createTauriFileStorageAdapter,
  exportSaveJsonV3,
  importSaveJsonV3,
  migrateCheckpoint,
  migrateLegacyWeaponId,
  migrateSquadronSave,
  type StorageAdapter,
  type StorageAdapterV3,
} from '../../src/platform/storage';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from '../sim/helpers/testRegistry';

const SIM_SCHEMA = 7;
const CONTENT_HASH = 0x5eed1a2b;

function rewards(salvage: number, squadronXp = 0, extra: Partial<BankedRunRewards> = {}): BankedRunRewards {
  return { ...EMPTY_REWARDS, ...extra, salvage, squadronXp };
}

function resolved(loadout: PilotLoadout): ResolvedPilotLoadout {
  return {
    ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
    ...loadout,
    shieldCore: null,
    wingman: null,
    ordnance: null,
    avionics: null,
    weaponMasteryBps: 0,
    verticalDpsBonusBps: 0,
    capacitorRateBonusBps: 0,
    maxShieldCharges: 0,
    startingBombs: 0,
    maxBombs: 0,
    moveSpeedFx: 0,
    focusSpeedFx: 0,
    swapRampTicks: 0,
    avionicsCooldownTicks: 0,
    bombBossDamageCapSub: 0,
    empBulletCap: 0,
    shatterLockoutTicks: 0,
    flags: 0,
  };
}

function launchSpec(p1: ResolvedPilotLoadout): LaunchRunSpec {
  return {
    rules: DEFAULT_RUN_RULES,
    seed: 1234,
    mode: 'solo',
    sectorStart: 'sec_1_emerald_foothills',
    p1Loadout: p1,
    p2Loadout: null,
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    ownedBlueprints: [],
    initialRerolls: 0,
  };
}

function checkpoint(runId: string, paidThroughSector: number, bankedRewards: BankedRunRewards): RunCheckpointV2 {
  const p1 = resolved(createDefaultSquadronSave().p1Loadout);
  return {
    schemaVersion: 2,
    ownerRunId: runId,
    runId,
    savedAtIso: '2026-12-05T00:00:00.000Z',
    simSchemaVersion: SIM_SCHEMA,
    contentHash: CONTENT_HASH,
    paidThroughSector,
    mode: 'solo',
    nextSectorId: 'sec_1_emerald_foothills',
    seed: 1234,
    launchSpec: launchSpec(p1),
    p1LoadoutSnapshot: p1,
    p2LoadoutSnapshot: null,
    worldSnapshot: { tick: 1000 },
    inputLog: [1, 2, 3],
    retrofitCommands: [],
    bankedRewards,
  };
}

function seedV1Database(records: Record<string, unknown>): Promise<void> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(STORAGE_DB_NAME, 1);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(STORE_NAME)) open.result.createObjectStore(STORE_NAME);
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const [k, v] of Object.entries(records)) store.put(v, k);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

function commitCheckpoint(storage: StorageAdapter, runId: string, sector: number, banked: BankedRunRewards): Promise<void> {
  return storage
    .loadSquadron()
    .then((save) => storage.commitSectorCheckpoint({ kind: 'checkpoint', checkpoint: checkpoint(runId, sector, banked), squadron: save ?? createDefaultSquadronSave() }))
    .then(() => undefined);
}

/* --- raw IndexedDB access to inspect what was really persisted --- */

interface RawDump {
  name: string;
  version: number;
  keys: string[];
  records: Record<string, unknown>;
}

function readRaw(): Promise<RawDump> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(STORAGE_DB_NAME);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => db.close();
      const tx = db.transaction(STORE_NAME, 'readonly');
      const dump: RawDump = { name: db.name, version: db.version, keys: [], records: {} };
      const cursorReq = tx.objectStore(STORE_NAME).openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor === null) return;
        dump.keys.push(String(cursor.key));
        dump.records[String(cursor.key)] = cursor.value;
        cursor.continue();
      };
      tx.oncomplete = () => {
        db.close();
        resolve(dump);
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

function writeRaw(key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(STORAGE_DB_NAME, STORAGE_DB_VERSION);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(STORE_NAME)) open.result.createObjectStore(STORE_NAME);
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

function deleteDatabase(): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(STORAGE_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

/* --- in-memory stand-in for src-tauri/src/storage.rs (StoreLock), exposed as a TauriCoreBridge --- */

function isValidStore(raw: string): boolean {
  try {
    const v: unknown = JSON.parse(raw);
    return typeof v === 'object' && v !== null && !Array.isArray(v);
  } catch {
    return false;
  }
}

/**
 * Faithful desktop store double: a validated primary plus `.bak`, atomic replace on every
 * acknowledged write, recovery from `.bak` on a corrupt primary, and an explicit read
 * error when both are corrupt. `failNextWrites` simulates disk-full / I/O failures.
 */
class FakeTauriStore implements TauriCoreBridge {
  primary: string | null = null;
  backup: string | null = null;
  /** Payloads acknowledged by the native side, in order. */
  readonly writes: string[] = [];
  /** Command names received through `invoke`, in order. */
  readonly invoked: string[] = [];
  /** Number of upcoming `fs_store_write_atomic` calls to reject. */
  failNextWrites = 0;

  invoke<T>(cmd: string, args?: Record<string, unknown> | null): Promise<T> {
    this.invoked.push(cmd);
    const payload = args?.payload;
    switch (cmd) {
      case TauriStoreCommands.read:
        return this.readStore() as Promise<T>;
      case TauriStoreCommands.writeAtomic:
        if (typeof payload !== 'string') return Promise.reject(new Error(`invalid ${cmd} payload`));
        return this.writeAtomic(payload) as Promise<T>;
      default:
        return Promise.reject(new Error(`unsupported command: ${cmd}`));
    }
  }

  private readStore(): Promise<string | null> {
    if (this.primary === null) return Promise.resolve(null);
    if (isValidStore(this.primary)) return Promise.resolve(this.primary);
    if (this.backup !== null && isValidStore(this.backup)) return Promise.resolve(this.backup);
    return Promise.reject(new Error('store is corrupt and no backup exists'));
  }

  private writeAtomic(payload: string): Promise<void> {
    if (!isValidStore(payload)) {
      return Promise.reject(new Error('refusing to write a store payload that is not a JSON object'));
    }
    if (this.failNextWrites > 0) {
      this.failNextWrites -= 1;
      return Promise.reject(new Error('failed to write store payload: No space left on device (os error 28)'));
    }
    // Only a validated primary is promoted to `.bak`; the replace itself is atomic.
    if (this.primary !== null && isValidStore(this.primary)) this.backup = this.primary;
    this.primary = payload;
    this.writes.push(payload);
    return Promise.resolve();
  }

  envelope(): Record<string, unknown> {
    expect(this.primary).not.toBeNull();
    return JSON.parse(this.primary ?? 'null') as Record<string, unknown>;
  }
}

/** `window.__TAURI__` global shape that `getTauriBridge()` accepts. */
function fakeTauriGlobal(core: TauriCoreBridge): Record<string, unknown> {
  return {
    core,
    window: {
      getCurrentWindow: () => ({
        setFullscreen: async () => undefined,
        isFullscreen: async () => false,
        destroy: async () => undefined,
        close: async () => undefined,
        onCloseRequested: async () => () => undefined,
      }),
    },
  };
}

let opened: StorageAdapter[] = [];

function track<T extends StorageAdapter>(adapter: T): T {
  opened.push(adapter);
  return adapter;
}

async function cleanup(): Promise<void> {
  for (const adapter of opened) adapter.close();
  opened = [];
  await deleteDatabase();
}

beforeEach(cleanup);
afterEach(cleanup);

/* ------------------------------------------------------------------ */
/* Shared atomic / idempotency contract — all three backends           */
/* ------------------------------------------------------------------ */

const backends = [
  { name: 'IndexedDBStorage', open: () => IndexedDBStorage.open({ arbitrationMs: 5 }) },
  { name: 'MemoryStorageAdapter', open: async () => new MemoryStorageAdapter() },
  { name: 'TauriFileStorage', open: async () => createTauriFileStorageAdapter(new FakeTauriStore()) },
];

describe.each(backends)('$name', ({ open }) => {
  it('round-trips the squadron save with structured-clone isolation', async () => {
    const storage = track(await open());
    expect(await storage.loadSquadron()).toBeNull();

    const defaults = createDefaultSquadronSave();
    const mutable = { ...defaults, salvage: 42, squadronXp: 7, settings: { ...defaults.settings } };
    await storage.saveSquadron(mutable);
    mutable.salvage = 99;
    mutable.settings.masterVolume = 0.01;

    const loaded = await storage.loadSquadron();
    expect(loaded?.salvage).toBe(42);
    expect(loaded?.squadronXp).toBe(7);
    expect(loaded?.settings.masterVolume).toBe(0.8);
    expect(loaded).toEqual({ ...defaults, updatedAtIso: loaded?.updatedAtIso, salvage: 42, squadronXp: 7 });
  });

  it('migrates partial V1 & V2 records and rejects unknown schemas', () => {
    const migrated = migrateSquadronSave({
      schemaVersion: 1,
      salvage: 50,
      settledRunIds: ['r0'],
      unlockedModules: { mod_ord_salvage_emp: ['standard', 42] },
      settings: { muted: true, screenShake: 'off' },
      stats: { bestSector1Ticks: 1234 },
    });
    expect(migrated?.schemaVersion).toBe(2);
    expect(migrated?.secondaryHardpointUnlocked).toBe(true); // grandfathered for all V1 saves
    expect(migrated?.salvage).toBe(50);
    expect(migrated?.settledRunIds).toEqual(['r0']);
    expect(migrated?.unlockedModules).toEqual({ mod_ord_salvage_emp: ['standard'] });
    expect(migrated?.settings.muted).toBe(true);
    expect(migrated?.settings.screenShake).toBe('off');
    expect(migrated?.settings.masterVolume).toBe(0.8);
    expect(migrated?.stats.bestSector1Ticks).toBe(1234);
    expect(migrated?.bestSectorTicks.sec_1_emerald_foothills).toBe(1234);
    expect(migrated?.p1Loadout.airframeId).toBe('chassis_balanced');
    expect(migrateSquadronSave({ schemaVersion: 2, salvage: 1 })?.salvage).toBe(1);
    expect(migrateSquadronSave({ schemaVersion: 3, salvage: 1 })).toBeNull();
    expect(migrateSquadronSave({ salvage: 1 })).toBeNull();
    expect(migrateSquadronSave('garbage')).toBeNull();
    expect(migrateSquadronSave(null)).toBeNull();
  });

  it('defaults to the v0.8 auto scale mode and migrates the persisted legacy sharp_fit default to auto exactly once', () => {
    expect(createDefaultSquadronSave().settings.displayScaleMode).toBe('auto');
    expect(createDefaultSquadronSave().settings.displayScaleModeRev).toBe(1);
    // Pre-v0.8 saves persisted the old 'sharp_fit' default with no policy revision: moved to 'auto'.
    const legacy = migrateSquadronSave({ schemaVersion: 2, settings: { displayScaleMode: 'sharp_fit' } });
    expect(legacy?.settings.displayScaleMode).toBe('auto');
    expect(legacy?.settings.displayScaleModeRev).toBe(1);
    // An explicit legacy 'integer' choice is kept.
    expect(migrateSquadronSave({ schemaVersion: 2, settings: { displayScaleMode: 'integer' } })?.settings.displayScaleMode).toBe(
      'integer',
    );
    // Once migrated, an explicit 'sharp_fit' choice survives every later load.
    const chosen = migrateSquadronSave({ schemaVersion: 2, settings: { displayScaleMode: 'sharp_fit', displayScaleModeRev: 1 } });
    expect(chosen?.settings.displayScaleMode).toBe('sharp_fit');
    expect(migrateSquadronSave(chosen)?.settings.displayScaleMode).toBe('sharp_fit');
    // Unknown values fall back to the default.
    expect(migrateSquadronSave({ schemaVersion: 2, settings: { displayScaleMode: 'stretch' } })?.settings.displayScaleMode).toBe('auto');
  });

  it('exports and imports V1 and V2 save JSON (raw + enveloped) and retires active checkpoint on importAndPersistSave', async () => {
    const storage = track(await open());
    const save = { ...createDefaultSquadronSave(), salvage: 10, unlockedAirframes: ['chassis_balanced', 'chassis_interceptor'] as const };

    const json = storage.exportSaveJson(save);
    expect(JSON.parse(json).format).toBe('fire_sharker_save');
    expect(storage.importSaveJson(json)).toEqual(save);
    expect(storage.importSaveJson(JSON.stringify(save))).toEqual(save);

    expect(storage.importSaveJson('not json')).toBeNull();
    expect(storage.importSaveJson('{}')).toBeNull();
    expect(storage.importSaveJson(JSON.stringify({ schemaVersion: 99 }))).toBeNull();

    // Active checkpoint must be retired in the same transaction as importAndPersistSave (both V1 and V2).
    await commitCheckpoint(storage, 'r-active', 1, rewards(100));
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).not.toBeNull();

    const importedV2 = await storage.importAndPersistSave(json);
    expect(importedV2?.salvage).toBe(10);
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();

    await commitCheckpoint(storage, 'r-active-2', 1, rewards(50));
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).not.toBeNull();
    const rawV1 = JSON.stringify({
      schemaVersion: 1,
      salvage: 333,
      secondaryHardpointUnlocked: false,
      clearedBossIds: ['boss_s1_colossus'],
    });
    const importedV1 = await storage.importAndPersistSave(rawV1);
    expect(importedV1?.schemaVersion).toBe(2);
    expect(importedV1?.salvage).toBe(333);
    expect(importedV1?.secondaryHardpointUnlocked).toBe(true);
    expect(importedV1?.unlockedAirframes).toContain('chassis_interceptor');
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();
  });

  it('pays a sector checkpoint exactly once and advances by the uncredited delta (with +40 one-time Reach XP)', async () => {
    const storage = track(await open());
    const banked1 = rewards(100, 40, {
      blueprintFragments: 3,
      blueprintFragmentProgress: { bp_mod_avio_afterburner: 2 },
      newBlueprints: ['bp_evol_beam_arc'],
      clearedBossIds: ['boss_s1_colossus'],
      reachedBossIds: ['boss_s1_colossus'],
    });
    const req = { kind: 'checkpoint', checkpoint: checkpoint('r1', 1, banked1), squadron: createDefaultSquadronSave() } as const;

    const firstRes = await storage.commitSectorCheckpoint(req);
    expect(firstRes.ok).toBe(true);
    const first = firstRes.squadron;
    expect(first.salvage).toBe(100);
    expect(first.squadronXp).toBe(40 + BOSS_REACH_XP_BONUS);
    expect(first.reachXpPaidBossIds).toEqual(['boss_s1_colossus']);
    expect(first.blueprintFragments).toBe(3);
    expect(first.blueprintFragmentProgress).toEqual({ bp_mod_avio_afterburner: 2 });
    expect(first.unlockedBlueprints).toEqual(['bp_evol_beam_arc']);
    expect(first.clearedBossIds).toEqual(['boss_s1_colossus']);
    expect(first.reachedBossIds).toEqual(['boss_s1_colossus']);
    expect(first.settledRunIds).toEqual([]);

    // Retrying the same boundary (crash/reload/retry) must not pay again.
    const retryRes = await storage.commitSectorCheckpoint(req);
    expect(retryRes.ok).toBe(true);
    expect(retryRes.squadron).toEqual(first);
    expect(await storage.loadSquadron()).toEqual(first);
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toEqual(req.checkpoint);

    // Next boundary: only the delta is credited; Reach XP does not double-pay; lists stay idempotent.
    const banked2 = rewards(250, 90, {
      ...banked1,
      blueprintFragmentProgress: { bp_mod_avio_afterburner: 5 },
      newBlueprints: ['bp_evol_beam_arc', 'bp_evol_spread_buckshot'],
    });
    const secondRes = await storage.commitSectorCheckpoint({ kind: 'checkpoint', checkpoint: checkpoint('r1', 2, banked2), squadron: retryRes.squadron });
    expect(secondRes.ok).toBe(true);
    const second = secondRes.squadron;
    expect(second.salvage).toBe(250);
    expect(second.squadronXp).toBe(90 + BOSS_REACH_XP_BONUS);
    expect(second.blueprintFragments).toBe(3);
    expect(second.blueprintFragmentProgress).toEqual({ bp_mod_avio_afterburner: 5 });
    expect(second.unlockedBlueprints).toEqual(['bp_evol_beam_arc', 'bp_evol_spread_buckshot']);
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toMatchObject({ runId: 'r1', paidThroughSector: 2 });

    // A late retry of the older boundary is a strict no-op.
    const lateOld = await storage.commitSectorCheckpoint(req);
    expect(lateOld.ok).toBe(true);
    expect(lateOld.squadron).toEqual(second);
  });

  it.each(['victory', 'game_over'] as const)(
    'settles a %s once: banks the remaining delta, clears the checkpoint, and ignores retries',
    async (outcome) => {
      const storage = track(await open());
      await commitCheckpoint(storage, 'r1', 1, rewards(100, 40));
      expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).not.toBeNull();
      const before = await storage.loadSquadron();

      const settled = await storage.commitSortieSettlement({
        kind: 'settlement',
        runId: 'r1',
        rewards: rewards(160, 55),
        squadron: before ?? createDefaultSquadronSave(),
        deleteCheckpointRunId: 'r1',
        outcome,
      });
      expect(settled.salvage).toBe(160);
      expect(settled.squadronXp).toBe(55);
      expect(settled.settledRunIds).toEqual(['r1']);
      expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();
      expect(await storage.loadSquadron()).toEqual(settled);

      // Retry with a stale pre-settlement base: strict no-op, zero double-pay.
      const retry = await storage.commitSortieSettlement({
        kind: 'settlement',
        runId: 'r1',
        rewards: rewards(160, 55),
        squadron: createDefaultSquadronSave(),
        deleteCheckpointRunId: 'r1',
        outcome,
      });
      expect(retry).toEqual(settled);
      expect(await storage.loadSquadron()).toEqual(settled);

      // A checkpoint arriving for an already-settled run never pays either.
      const late = await storage.commitSectorCheckpoint({ kind: 'checkpoint', checkpoint: checkpoint('r1', 2, rewards(999)), squadron: settled });
      expect(late.ok).toBe(false);
      expect(late.squadron).toEqual(settled);
      expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();
    },
  );

  it('mid-sector abort keeps only the banked checkpoint total and never mid-sector earnings', async () => {
    const storage = track(await open());
    await commitCheckpoint(storage, 'r1', 1, rewards(100));
    const afterSector1 = await storage.loadSquadron();
    expect(afterSector1?.salvage).toBe(100);

    // Sector 2 is in progress: +250 unbanked salvage must be discarded by the abort.
    const aborted = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r1',
      rewards: rewards(350),
      squadron: afterSector1 ?? createDefaultSquadronSave(),
      deleteCheckpointRunId: 'r1',
      outcome: 'abort',
    });
    expect(aborted.salvage).toBe(100);
    expect(aborted.settledRunIds).toEqual(['r1']);
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();

    // Aborting Sector 1 of a fresh run before any checkpoint pays nothing.
    const early = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r2',
      rewards: rewards(50),
      squadron: aborted,
      deleteCheckpointRunId: 'r2',
      outcome: 'abort',
    });
    expect(early.salvage).toBe(100);
    expect(early.settledRunIds).toEqual(['r1', 'r2']);

    // Without an explicit outcome the conservative rule applies as well.
    const implicit = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r3',
      rewards: rewards(70),
      squadron: early,
      deleteCheckpointRunId: 'r3',
    });
    expect(implicit.salvage).toBe(100);
    expect(implicit.settledRunIds).toEqual(['r1', 'r2', 'r3']);
  });

  it.each([
    ['sim schema', SIM_SCHEMA + 1, CONTENT_HASH],
    ['content hash', SIM_SCHEMA, CONTENT_HASH ^ 0xff],
  ])('discards a checkpoint whose %s changed without harming squadron_save', async (_label, sim, hash) => {
    const storage = track(await open());
    await commitCheckpoint(storage, 'r1', 1, rewards(100));
    const before = await storage.loadSquadron();
    expect(before?.salvage).toBe(100);

    expect(await storage.loadCheckpoint(sim, hash)).toBeNull();
    expect(await storage.loadSquadron()).toEqual({ ...before!, settledRunIds: ['r1'] });
    // The stale checkpoint was discarded and tombstoned; even matching expectations find nothing now.
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();
    expect(await storage.loadSquadron()).toEqual({ ...before!, settledRunIds: ['r1'] });

    expect(migrateCheckpoint(checkpoint('r1', 1, rewards(1)), SIM_SCHEMA, CONTENT_HASH)).not.toBeNull();
    expect(migrateCheckpoint(checkpoint('r1', 1, rewards(1)), sim, hash)).toBeNull();
    expect(migrateCheckpoint({ schemaVersion: 1, runId: 'x' }, SIM_SCHEMA, CONTENT_HASH)).toBeNull();
  });

  it('consumeCheckpointForResume returns only the matching run and explains rejections', async () => {
    const storage = track(await open());
    expect(await storage.consumeCheckpointForResume('r1')).toBeNull();
    expect(storage.lastResumeRejection).toBe('missing');

    await commitCheckpoint(storage, 'r1', 1, rewards(100));
    const cp = await storage.consumeCheckpointForResume('r1');
    expect(cp?.runId).toBe('r1');
    expect(storage.lastResumeRejection).toBe('none');
    // The checkpoint itself is left in place for the resume path.
    expect(await storage.consumeCheckpointForResume('r1')).toEqual(cp);

    expect(await storage.consumeCheckpointForResume('r2')).toBeNull();
    expect(storage.lastResumeRejection).toBe('missing');
  });

  it('anchors checkpoint + abort to the stored save, never to a stale caller snapshot', async () => {
    const storage = track(await open());
    const fresh = createDefaultSquadronSave();
    await storage.saveSquadron(fresh);
    const staleSnapshot = fresh;
    // Another tab (or the Hangar) makes a purchase after the caller captured its snapshot.
    await storage.saveSquadron({
      ...fresh,
      unlockedAirframes: ['chassis_balanced', 'chassis_interceptor'],
      p2Loadout: { ...fresh.p2Loadout, airframeId: 'chassis_interceptor' },
    });

    const paidRes = await storage.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpoint('r1', 1, rewards(100)),
      squadron: staleSnapshot,
    });
    expect(paidRes.ok).toBe(true);
    const paid = paidRes.squadron;
    expect(paid.salvage).toBe(100);
    expect(paid.unlockedAirframes).toEqual(['chassis_balanced', 'chassis_interceptor']);
    expect(paid.p2Loadout.airframeId).toBe('chassis_interceptor');

    // Abort with the same stale snapshot: banked delta only, purchase intact, checkpoint gone.
    const aborted = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r1',
      rewards: rewards(999),
      squadron: staleSnapshot,
      deleteCheckpointRunId: 'r1',
      outcome: 'abort',
    });
    expect(aborted.salvage).toBe(100);
    expect(aborted.unlockedAirframes).toEqual(['chassis_balanced', 'chassis_interceptor']);
    expect(aborted.settledRunIds).toEqual(['r1']);
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();
    expect(await storage.loadSquadron()).toEqual(aborted);

    // A final settlement with a pre-checkpoint snapshot still sees the banked 100 as credited.
    await storage.commitSectorCheckpoint({ kind: 'checkpoint', checkpoint: checkpoint('r2', 1, rewards(100)), squadron: aborted });
    const settled = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r2',
      rewards: rewards(160),
      squadron: fresh, // stale: salvage 0, no interceptor
      deleteCheckpointRunId: 'r2',
      outcome: 'victory',
    });
    expect(settled.salvage).toBe(260);
    expect(settled.unlockedAirframes).toEqual(['chassis_balanced', 'chassis_interceptor']);
    expect(settled.settledRunIds).toEqual(['r1', 'r2']);
  });

  it('deleteCheckpoint durably removes only the matching run and leaves squadron_save alone', async () => {
    const storage = track(await open());
    await commitCheckpoint(storage, 'r1', 1, rewards(100));
    const before = await storage.loadSquadron();
    expect(before?.salvage).toBe(100);

    await storage.deleteCheckpoint('someone-elses-run');
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toMatchObject({ runId: 'r1' });

    await storage.deleteCheckpoint('r1');
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();
    expect(await storage.loadSquadron()).toEqual({ ...before!, settledRunIds: ['r1'] });
    expect(await storage.consumeCheckpointForResume('r1')).toBeNull();
    expect(storage.lastResumeRejection).toBe('missing');
    // Idempotent: nothing left to delete, no throw.
    await storage.deleteCheckpoint('r1');
    expect(await storage.loadSquadron()).toEqual({ ...before!, settledRunIds: ['r1'] });
  });

  it('caps settledRunIds to the most recent 64 entries on load and on settlement', async () => {
    const storage = track(await open());
    const ids = Array.from({ length: 70 }, (_, i) => `old_${i}`);
    await storage.saveSquadron({ ...createDefaultSquadronSave(), settledRunIds: ids });
    expect((await storage.loadSquadron())?.settledRunIds).toEqual(ids.slice(-MAX_SETTLED_RUN_IDS));

    const settled = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r1',
      rewards: rewards(1),
      squadron: createDefaultSquadronSave(),
      deleteCheckpointRunId: 'r1',
      outcome: 'victory',
    });
    expect(settled.settledRunIds).toHaveLength(MAX_SETTLED_RUN_IDS);
    expect(settled.settledRunIds[63]).toBe('r1');
    expect(settled.settledRunIds[0]).toBe('old_7');
  });

  it('rejects interleaved foreign-run checkpoint writes via durable ownerRunId without resetting credited deltas', async () => {
    const storage = track(await open());
    const resA1 = await storage.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpoint('runA', 1, rewards(100)),
      squadron: createDefaultSquadronSave(),
    });
    expect(resA1.ok).toBe(true);
    expect(resA1.squadron.salvage).toBe(100);

    // Foreign run B attempts to overwrite the single checkpoint slot -> rejected cleanly!
    const resB = await storage.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpoint('runB', 1, rewards(500)),
      squadron: resA1.squadron,
    });
    expect(resB).toEqual({
      ok: false,
      conflict: 'foreign_checkpoint_owner',
      ownerRunId: 'runA',
      squadron: resA1.squadron,
    });
    expect((await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH))?.ownerRunId).toBe('runA');

    // Run A advances to Sector 2 -> credits ONLY the +120 delta (never double-pays the first 100!).
    const resA2 = await storage.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpoint('runA', 2, rewards(220)),
      squadron: resA1.squadron,
    });
    expect(resA2.ok).toBe(true);
    expect(resA2.squadron.salvage).toBe(220);
  });

  it('recordBossReached persists idempotently with 0 XP on spawn, +40 once on normal settlement, and 0 on abort / practice', async () => {
    const storage = track(await open());
    // 1. Immediate boss spawn reach: unlocks Boss Practice with 0 XP.
    const reached = await storage.recordBossReached('boss_s1_colossus');
    expect(reached.reachedBossIds).toEqual(['boss_s1_colossus']);
    expect(reached.unlockedBossPractice).toContain('boss_s1_colossus');
    expect(reached.squadronXp).toBe(0);
    expect(reached.reachXpPaidBossIds).toEqual([]);

    // Idempotent repeat call.
    const reachedAgain = await storage.recordBossReached('boss_s1_colossus');
    expect(reachedAgain.reachedBossIds).toEqual(['boss_s1_colossus']);
    expect(reachedAgain.squadronXp).toBe(0);

    // 2. Manual abort pays 0 Reach XP (while keeping Boss Practice unlocked!).
    const afterAbort = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r-abort',
      rewards: rewards(0, 0, { reachedBossIds: ['boss_s1_colossus'] }),
      squadron: reached,
      deleteCheckpointRunId: 'r-abort',
      outcome: 'abort',
    });
    expect(afterAbort.squadronXp).toBe(0);
    expect(afterAbort.reachXpPaidBossIds).toEqual([]);
    expect(afterAbort.unlockedBossPractice).toContain('boss_s1_colossus');

    // 3. Boss Practice settlement (`rewardsEnabled: false`) produces ZERO save mutation.
    const beforePractice = await storage.loadSquadron();
    const afterPractice = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r-practice',
      rewards: rewards(999, 999, { reachedBossIds: ['boss_s1_colossus'], clearedBossIds: ['boss_s1_colossus'] }),
      squadron: { ...beforePractice!, salvage: 999, stats: { ...beforePractice!.stats, totalSorties: 99 } },
      deleteCheckpointRunId: 'r-practice',
      outcome: 'victory',
      rewardsEnabled: false,
    });
    expect(afterPractice).toEqual(beforePractice);

    // 4. Normal non-abort settlement pays +40 Reach XP exactly ONCE.
    const settled1 = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r-clear-1',
      rewards: rewards(100, 100, { reachedBossIds: ['boss_s1_colossus'] }),
      squadron: afterAbort,
      deleteCheckpointRunId: 'r-clear-1',
      outcome: 'victory',
    });
    expect(settled1.squadronXp).toBe(100 + BOSS_REACH_XP_BONUS);
    expect(settled1.reachXpPaidBossIds).toEqual(['boss_s1_colossus']);

    // 5. Second run reaching the same boss never pays Reach XP again.
    const settled2 = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r-clear-2',
      rewards: rewards(50, 100, { reachedBossIds: ['boss_s1_colossus'] }),
      squadron: settled1,
      deleteCheckpointRunId: 'r-clear-2',
      outcome: 'victory',
    });
    expect(settled2.squadronXp).toBe(200 + BOSS_REACH_XP_BONUS);
  });

  it('commitHangarMutation executes atomic read-modify-write against durable storage without clobbering payouts', async () => {
    const storage = track(await open());
    await storage.saveSquadron({ ...createDefaultSquadronSave(), salvage: 50 });

    // Refused mutation returns ok: false without modifying storage.
    const refused = await storage.commitHangarMutation((s) => (s.salvage >= 200 ? { ...s, salvage: s.salvage - 200 } : null));
    expect(refused.ok).toBe(false);
    expect(refused.squadron.salvage).toBe(50);

    // Concurrent payout raises durable salvage to 250 before Hangar mutation runs.
    await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r-pay',
      rewards: rewards(200),
      squadron: createDefaultSquadronSave(),
      deleteCheckpointRunId: 'r-pay',
      outcome: 'victory',
    });

    const accepted = await storage.commitHangarMutation((s) =>
      s.salvage >= 120 ? { ...s, salvage: s.salvage - 120, unlockedEvolutions: [...s.unlockedEvolutions, 'evol_flame_backdraft'] } : null,
    );
    expect(accepted.ok).toBe(true);
    expect(accepted.squadron.salvage).toBe(130);
    expect(accepted.squadron.unlockedEvolutions).toContain('evol_flame_backdraft');
    expect((await storage.loadSquadron())?.salvage).toBe(130);
  });

  it('P0-3: deleteCheckpoint tombstones ownerRunId so deleted live runs can never double-pay via later checkpoint or victory settlement', async () => {
    // Sequence 1: A checkpoint (100) -> delete A -> A checkpoint (220) => Salvage stays 100 (already_settled, NOT 320!).
    const s1 = track(await open());
    const cpA1 = await s1.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpoint('runA', 1, rewards(100)),
      squadron: createDefaultSquadronSave(),
    });
    expect(cpA1.ok).toBe(true);
    expect(cpA1.squadron.salvage).toBe(100);

    await s1.deleteCheckpoint('runA');
    expect((await s1.loadSquadron())?.settledRunIds).toContain('runA');

    const cpA2 = await s1.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpoint('runA', 2, rewards(220)),
      squadron: cpA1.squadron,
    });
    expect(cpA2).toMatchObject({ ok: false, conflict: 'already_settled' });
    expect(cpA2.squadron.salvage).toBe(100);
    expect((await s1.loadSquadron())?.salvage).toBe(100);

    // Sequence 2: A checkpoint (100) -> delete A -> B checkpoint (10) -> A victory settlement (300) => total 110 (NOT 410!).
    const cpB1 = await s1.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpoint('runB', 1, rewards(10)),
      squadron: cpA2.squadron,
    });
    expect(cpB1.ok).toBe(true);
    expect(cpB1.squadron.salvage).toBe(110);

    const lateA = await s1.commitSortieSettlement({
      kind: 'settlement',
      runId: 'runA',
      rewards: rewards(300),
      squadron: cpB1.squadron,
      deleteCheckpointRunId: 'runA',
      outcome: 'victory',
    });
    expect(lateA.salvage).toBe(110);
    expect((await s1.loadSquadron())?.salvage).toBe(110);
    expect((await s1.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH))?.ownerRunId).toBe('runB');
  });

  it('P0-3: stale checkpoint discard and save-import retirement both tombstone ownerRunId atomically', async () => {
    const storage = track(await open());
    await commitCheckpoint(storage, 'run-stale', 1, rewards(100));

    // Stale discard on schema mismatch tombstones 'run-stale'.
    expect(await storage.loadCheckpoint(SIM_SCHEMA + 1, CONTENT_HASH)).toBeNull();
    expect((await storage.loadSquadron())?.settledRunIds).toContain('run-stale');
    const retryStaleCp = await storage.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpoint('run-stale', 2, rewards(250)),
      squadron: (await storage.loadSquadron())!,
    });
    expect(retryStaleCp).toMatchObject({ ok: false, conflict: 'already_settled' });
    expect(retryStaleCp.squadron.salvage).toBe(100);

    // Save-import retirement tombstones active checkpoint's ownerRunId into the imported save.
    await commitCheckpoint(storage, 'run-retired-by-import', 1, rewards(80));
    const importPayload = storage.exportSaveJson({ ...createDefaultSquadronSave(), salvage: 25 });
    const imported = await storage.importAndPersistSave(importPayload);
    expect(imported?.salvage).toBe(25);
    expect(imported?.settledRunIds).toContain('run-retired-by-import');

    const lateRetired = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'run-retired-by-import',
      rewards: rewards(400),
      squadron: imported!,
      deleteCheckpointRunId: 'run-retired-by-import',
      outcome: 'victory',
    });
    expect(lateRetired.salvage).toBe(25);
  });

  it('P0-3 P1s: rewardsEnabled=false defense-in-depth, trueClear -> threatRankUnlocked, missing reachXpPaidBossIds default', async () => {
    const storage = track(await open());
    await storage.saveSquadron({ ...createDefaultSquadronSave(), salvage: 50 });

    // 1. Defense-in-depth: checkpoint with launchSpec.rules.rewardsEnabled=false pays 0 on checkpoint AND settlement even if req.rewardsEnabled omitted.
    const practiceCpBase = checkpoint('run-practice-def', 1, rewards(500, 300, { trueClear: true }));
    const practiceCp: RunCheckpointV2 = {
      ...practiceCpBase,
      launchSpec: {
        ...practiceCpBase.launchSpec,
        rules: { ...DEFAULT_RUN_RULES, kind: 'boss_practice', rewardsEnabled: false },
      },
    };
    const cpRes = await storage.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: practiceCp,
      squadron: (await storage.loadSquadron())!,
    });
    expect(cpRes.ok).toBe(true);
    expect(cpRes.squadron.salvage).toBe(50);
    expect(cpRes.squadron.threatRankUnlocked).toBe(false);

    const settledPractice = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'run-practice-def',
      rewards: rewards(900, 500, { trueClear: true }),
      squadron: cpRes.squadron,
      deleteCheckpointRunId: 'run-practice-def',
      outcome: 'victory',
      // Intentionally omitted req.rewardsEnabled to verify checkpoint rules defense-in-depth!
    });
    expect(settledPractice.salvage).toBe(50);
    expect(settledPractice.squadronXp).toBe(0);
    expect(settledPractice.threatRankUnlocked).toBe(false);

    // 2. Campaign trueClear === true unlocks Threat Ranks durably and monotonically.
    const cleared = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'run-true-clear',
      rewards: rewards(120, 200, { trueClear: true }),
      squadron: settledPractice,
      deleteCheckpointRunId: 'run-true-clear',
      outcome: 'victory',
    });
    expect(cleared.salvage).toBe(170);
    expect(cleared.threatRankUnlocked).toBe(true);
    expect((await storage.loadSquadron())?.threatRankUnlocked).toBe(true);

    // 3. Importing a V2 save missing reachXpPaidBossIds defaults it to [...reachedBossIds] so bosses don't re-pay +40 XP.
    const importedMissingPaid = storage.importSaveJson(
      JSON.stringify({
        schemaVersion: 2,
        salvage: 75,
        squadronXp: 100,
        reachedBossIds: ['boss_s1_colossus'],
      }),
    );
    expect(importedMissingPaid?.reachedBossIds).toEqual(['boss_s1_colossus']);
    expect(importedMissingPaid?.reachXpPaidBossIds).toEqual(['boss_s1_colossus']);
    await storage.saveSquadron(importedMissingPaid!);
    const afterReReach = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'run-no-repay-reach',
      rewards: rewards(0, 50, { reachedBossIds: ['boss_s1_colossus'] }),
      squadron: importedMissingPaid!,
      deleteCheckpointRunId: 'run-no-repay-reach',
      outcome: 'victory',
    });
    expect(afterReReach.squadronXp).toBe(150); // +50 only, NOT +50 +40!
  });
});

/* ------------------------------------------------------------------ */
/* Migration: starter weapons, loadout validation, checkpoint fields   */
/* ------------------------------------------------------------------ */

describe('migrateSquadronSave / migrateCheckpoint — Phase 2 fixes', () => {
  it('unlocks all 5 v0.5 starter weapons by default and unions them into old saves', () => {
    const allStarter = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'];
    expect(createDefaultSquadronSave().unlockedWeapons).toEqual(allStarter);
    expect(migrateSquadronSave({ schemaVersion: 1 })?.unlockedWeapons).toEqual(allStarter);
    expect(migrateSquadronSave({ schemaVersion: 1, unlockedWeapons: ['wpn_spread'] })?.unlockedWeapons).toEqual(
      allStarter,
    );
    expect(migrateSquadronSave({ schemaVersion: 1, unlockedWeapons: ['wpn_shark_fire'] })?.unlockedWeapons).toEqual([
      'wpn_shark_fire',
      ...allStarter,
    ]);
    expect(migrateSquadronSave({ schemaVersion: 1, unlockedWeapons: 'garbage' })?.unlockedWeapons).toEqual(allStarter);
  });

  it('strips modules equipped in the wrong slot or with an unknown tier, and dedupes Primary/Secondary', () => {
    const migrated = migrateSquadronSave({
      schemaVersion: 1,
      p1Loadout: {
        airframeId: 'chassis_balanced',
        primaryWeaponId: 'wpn_beam',
        primaryEvolutionId: 'evol_beam_pierce',
        secondaryWeaponId: 'wpn_beam',
        secondaryEvolutionId: 'evol_beam_pierce',
        modules: {
          ordnance: { moduleId: 'mod_shield_graze_siphon', tier: 'standard' }, // shield_core module in ordnance
          avionics: { moduleId: 'mod_avio_afterburner', tier: 'military' }, // valid
          wingman: { moduleId: 'mod_wing_point_defense', tier: 'elite' }, // unknown tier
          shield_core: { moduleId: 'mod_unknown', tier: 'standard' }, // unknown module
        },
      },
      p2Loadout: {
        airframeId: 'chassis_balanced',
        primaryWeaponId: 'wpn_spread',
        primaryEvolutionId: null,
        secondaryWeaponId: 'wpn_flame',
        secondaryEvolutionId: null,
        modules: { shield_core: { moduleId: 'mod_shield_reinforced_cell', tier: 'prototype' } },
      },
    });
    expect(migrated?.p1Loadout).toEqual({
      airframeId: 'chassis_balanced',
      primaryWeaponId: 'wpn_beam',
      primaryEvolutionId: 'evol_beam_pierce',
      secondaryWeaponId: null,
      secondaryEvolutionId: null,
      modules: { ordnance: null, avionics: { moduleId: 'mod_avio_afterburner', tier: 'military' }, wingman: null, shield_core: null },
    });
    expect(migrated?.p2Loadout).toEqual({
      airframeId: 'chassis_balanced',
      primaryWeaponId: 'wpn_spread',
      primaryEvolutionId: null,
      secondaryWeaponId: 'wpn_flame',
      secondaryEvolutionId: null,
      modules: {
        shield_core: { moduleId: 'mod_shield_reinforced_cell', tier: 'prototype' },
        wingman: null,
        ordnance: null,
        avionics: null,
      },
    });
  });

  it('preserves maxSectorIndex on checkpoints and tolerates legacy records without it', () => {
    expect(migrateCheckpoint({ ...checkpoint('r1', 1, rewards(1)), maxSectorIndex: 2 }, SIM_SCHEMA, CONTENT_HASH)).toMatchObject({
      runId: 'r1',
      maxSectorIndex: 2,
    });
    expect(migrateCheckpoint({ ...checkpoint('r1', 1, rewards(1)), maxSectorIndex: -1 }, SIM_SCHEMA, CONTENT_HASH)).not.toHaveProperty(
      'maxSectorIndex',
    );
    expect(migrateCheckpoint(checkpoint('r1', 1, rewards(1)), SIM_SCHEMA, CONTENT_HASH)).not.toHaveProperty('maxSectorIndex');
  });
});

/* ------------------------------------------------------------------ */
/* IndexedDB-specific: on-disk layout, raw records, multi-tab guard    */
/* ------------------------------------------------------------------ */

describe('IndexedDBStorage', () => {
  it('stores both records under the documented keys and deletes the checkpoint on settlement', async () => {
    const storage = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    await commitCheckpoint(storage, 'r1', 1, rewards(100));

    const dump = await readRaw();
    expect(dump.name).toBe(STORAGE_DB_NAME);
    expect(dump.version).toBe(STORAGE_DB_VERSION);
    expect(dump.keys.sort()).toEqual([RUN_CHECKPOINT_KEY, SQUADRON_SAVE_KEY].sort());
    expect(dump.records[SQUADRON_SAVE_KEY]).toMatchObject({ schemaVersion: 2, salvage: 100 });
    expect(dump.records[RUN_CHECKPOINT_KEY]).toMatchObject({ schemaVersion: 2, ownerRunId: 'r1', runId: 'r1', paidThroughSector: 1 });

    await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r1',
      rewards: rewards(120),
      squadron: (await storage.loadSquadron()) ?? createDefaultSquadronSave(),
      deleteCheckpointRunId: 'r1',
      outcome: 'victory',
    });
    const after = await readRaw();
    expect(after.keys).toEqual([SQUADRON_SAVE_KEY]);
    expect(after.records[SQUADRON_SAVE_KEY]).toMatchObject({ salvage: 120, settledRunIds: ['r1'] });
  });

  it('migrates raw legacy records and discards checkpoints of settled or corrupt runs', async () => {
    await writeRaw(SQUADRON_SAVE_KEY, { schemaVersion: 1, salvage: 77, settledRunIds: ['old'] });
    await writeRaw(RUN_CHECKPOINT_KEY, checkpoint('old', 1, rewards(5)));

    const storage = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    expect(await storage.loadSquadron()).toMatchObject({ salvage: 77, settledRunIds: ['old'], squadronXp: 0 });
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();
    expect((await readRaw()).keys).toEqual([SQUADRON_SAVE_KEY]);

    storage.close();
    await writeRaw(SQUADRON_SAVE_KEY, 'corrupt');
    const again = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    expect(await again.loadSquadron()).toBeNull();
    expect(await again.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();
  });

  it('prevents two tabs from resuming the same checkpoint and releases the lease afterwards', async () => {
    const tabA = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    await commitCheckpoint(tabA, 'r1', 1, rewards(100));
    const tabB = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    const conflicts: string[] = [];
    tabB.onTabLockConflict = (runId) => conflicts.push(runId);

    expect((await tabA.consumeCheckpointForResume('r1'))?.runId).toBe('r1');
    expect(await tabB.consumeCheckpointForResume('r1')).toBeNull();
    expect(tabB.lastResumeRejection).toBe('tab_lock');
    expect(conflicts).toEqual(['r1']);
    // The holding tab can re-enter its own run; the challenger can still read it as stale-free.
    expect((await tabA.consumeCheckpointForResume('r1'))?.runId).toBe('r1');
    expect(await tabB.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).not.toBeNull();

    // Settling releases the lease, so another tab may claim the next run.
    await tabA.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r1',
      rewards: rewards(100),
      squadron: (await tabA.loadSquadron()) ?? createDefaultSquadronSave(),
      deleteCheckpointRunId: 'r1',
      outcome: 'abort',
    });
    await commitCheckpoint(tabB, 'r2', 1, rewards(10));
    expect((await tabB.consumeCheckpointForResume('r2'))?.runId).toBe('r2');

    // Closing a tab releases its lease as well.
    tabB.close();
    const tabC = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    expect((await tabC.consumeCheckpointForResume('r2'))?.runId).toBe('r2');
  });

  it('lets exactly one of two simultaneously resuming tabs win the lease', async () => {
    const tabA = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    await commitCheckpoint(tabA, 'r1', 1, rewards(100));
    const tabB = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));

    const [a, b] = await Promise.all([tabA.consumeCheckpointForResume('r1'), tabB.consumeCheckpointForResume('r1')]);
    expect([a, b].filter((cp) => cp !== null)).toHaveLength(1);
    expect([tabA, tabB].map((t) => t.lastResumeRejection).sort()).toEqual(['none', 'tab_lock']);
  });

  it('closes cleanly and resolves only after the transaction completes', async () => {
    const storage = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    await storage.saveSquadron(createDefaultSquadronSave());
    const dump = await readRaw();
    expect(dump.keys).toEqual([SQUADRON_SAVE_KEY]);
    storage.close();
    storage.close(); // idempotent
    await expect(storage.loadSquadron()).rejects.toThrow();
  });

  it('commitSectorCheckpoint claims the tab lock so another tab cannot resume the live run', async () => {
    const tabA = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    await tabA.saveSquadron(createDefaultSquadronSave());
    await tabA.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpoint('r1', 1, rewards(100)),
      squadron: createDefaultSquadronSave(),
    });
    const tabB = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    const conflicts: string[] = [];
    tabB.onTabLockConflict = (runId) => conflicts.push(runId);

    expect(await tabB.consumeCheckpointForResume('r1')).toBeNull();
    expect(tabB.lastResumeRejection).toBe('tab_lock');
    expect(conflicts).toEqual(['r1']);
    // The owning tab keeps its lease and the durable checkpoint is intact.
    expect((await tabA.consumeCheckpointForResume('r1'))?.runId).toBe('r1');
    expect((await readRaw()).records[RUN_CHECKPOINT_KEY]).toMatchObject({ runId: 'r1' });

    // Settlement releases the lease; a later resume is rejected as missing, not tab_lock.
    await tabA.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r1',
      rewards: rewards(100),
      squadron: (await tabA.loadSquadron()) ?? createDefaultSquadronSave(),
      deleteCheckpointRunId: 'r1',
      outcome: 'abort',
    });
    expect(await tabB.consumeCheckpointForResume('r1')).toBeNull();
    expect(tabB.lastResumeRejection).toBe('missing');
  });

  it('serializes concurrent settlements from two tabs so neither payout is lost', async () => {
    const tabA = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    await tabA.saveSquadron(createDefaultSquadronSave());
    const tabB = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    const stale = createDefaultSquadronSave();

    await Promise.all([
      tabA.commitSortieSettlement({
        kind: 'settlement',
        runId: 'r1',
        rewards: rewards(100, 10),
        squadron: stale,
        deleteCheckpointRunId: 'r1',
        outcome: 'victory',
      }),
      tabB.commitSortieSettlement({
        kind: 'settlement',
        runId: 'r2',
        rewards: rewards(50, 5),
        squadron: stale,
        deleteCheckpointRunId: 'r2',
        outcome: 'victory',
      }),
    ]);

    const final = await tabA.loadSquadron();
    expect(final?.salvage).toBe(150);
    expect(final?.squadronXp).toBe(15);
    expect(final?.settledRunIds).toEqual(['r1', 'r2']);
    expect((await readRaw()).records[SQUADRON_SAVE_KEY]).toMatchObject({ salvage: 150, settledRunIds: ['r1', 'r2'] });
  });
});

/* ------------------------------------------------------------------ */
/* Factory & memory fallback                                           */
/* ------------------------------------------------------------------ */

describe('createStorageAdapter', () => {
  it('prefers IndexedDB and falls back to memory with a durability warning when unavailable', async () => {
    const durable = track(await createStorageAdapter({ arbitrationMs: 5 }));
    expect(durable.isDurable).toBe(true);
    expect(durable.durabilityWarning).toBeNull();

    vi.stubGlobal('indexedDB', undefined);
    try {
      const fallback = track(await createStorageAdapter());
      expect(fallback).toBeInstanceOf(MemoryStorageAdapter);
      expect(fallback.isDurable).toBe(false);
      expect(fallback.durabilityWarning).toBe(MEMORY_DURABILITY_WARNING);
      await commitCheckpoint(fallback, 'r1', 1, rewards(100));
      expect(await fallback.loadSquadron()).toMatchObject({ salvage: 100 });
    } finally {
      vi.unstubAllGlobals();
    }

    const memory = new MemoryStorageAdapter();
    expect(memory.isDurable).toBe(false);
    expect(memory.durabilityWarning).not.toBeNull();
    expect(memory.durabilityWarning).toContain('private browsing');
  });

  it('distinguishes a failed DB v1->v2 upgrade fallback warning from the private browsing warning', async () => {
    await seedV1Database({
      [SQUADRON_SAVE_KEY]: { schemaVersion: 1, salvage: 88, secondaryHardpointUnlocked: false },
    });
    const fallback = track(
      await createStorageAdapter({
        arbitrationMs: 5,
        onUpgradeHook: () => {
          throw new Error('simulated upgrade failure');
        },
      }),
    );
    expect(fallback).toBeInstanceOf(MemoryStorageAdapter);
    expect(fallback.isDurable).toBe(false);
    expect(fallback.durabilityWarning).toBe(UPGRADE_FALLBACK_WARNING);
    expect(fallback.durabilityWarning).not.toBe(MEMORY_DURABILITY_WARNING);
    expect(fallback.durabilityWarning).not.toContain('private browsing');
  });
});

/* ------------------------------------------------------------------ */
/* TauriFileStorage / FileTxStore: transactional desktop file backend  */
/* ------------------------------------------------------------------ */

describe('TauriFileStorage / FileTxStore', () => {
  const rawV1Save = () => ({
    schemaVersion: 1,
    salvage: 250,
    squadronXp: 450,
    secondaryHardpointUnlocked: false,
    unlockedAirframes: ['chassis_balanced'],
    clearedBossIds: ['boss_s1_colossus'],
    reachedBossIds: ['boss_s1_colossus'],
    settledRunIds: ['v1-done'],
    stats: { totalSorties: 2, bestScoreSolo: 50_000, bestScoreCoop: 0, bestSector1Ticks: 9_500, totalFullDismantles: 1 },
  });
  const rawV1Checkpoint = () => ({
    schemaVersion: 1,
    runId: 'v1-live',
    paidThroughSector: 1,
    mode: 'solo',
    bankedRewards: rewards(100, 40),
  });

  it('keeps squadron, checkpoint and backupV1 in ONE envelope and clears the checkpoint on settlement', async () => {
    const store = new FakeTauriStore();
    const storage = track(await createTauriFileStorageAdapter(store));
    expect(storage).toBeInstanceOf(TauriFileStorage);
    expect(storage.isDurable).toBe(true);
    expect(storage.durabilityWarning).toBeNull();
    expect(store.primary).toBeNull(); // opening a fresh store never writes anything

    await commitCheckpoint(storage, 'r1', 1, rewards(100));
    const envelope = store.envelope();
    expect(Object.keys(envelope).sort()).toEqual(['backupV1', 'checkpoint', 'formatVersion', 'squadron']);
    expect(envelope.formatVersion).toBe(FILE_STORE_FORMAT_VERSION);
    expect(envelope.squadron).toMatchObject({ schemaVersion: 2, salvage: 100 });
    expect(envelope.checkpoint).toMatchObject({ schemaVersion: 2, ownerRunId: 'r1', runId: 'r1', paidThroughSector: 1 });
    expect(envelope.backupV1).toBeNull();
    expect(store.invoked).toEqual([TauriStoreCommands.read, TauriStoreCommands.writeAtomic]);

    await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r1',
      rewards: rewards(120),
      squadron: (await storage.loadSquadron()) ?? createDefaultSquadronSave(),
      deleteCheckpointRunId: 'r1',
      outcome: 'victory',
    });
    expect(store.envelope()).toMatchObject({ squadron: { salvage: 120, settledRunIds: ['r1'] }, checkpoint: null });
  });

  it('upgrades a legacy V1 envelope on open: backs up V1, grandfathers, retires the V1 checkpoint without double-paying', async () => {
    const store = new FakeTauriStore();
    store.primary = JSON.stringify({ formatVersion: 2, squadron: rawV1Save(), checkpoint: rawV1Checkpoint() });
    const storage = track(await createTauriFileStorageAdapter(store));
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_V1_CHECKPOINT_NOTICE);

    const loaded = await storage.loadSquadron();
    expect(loaded).toMatchObject({
      schemaVersion: 2,
      salvage: 250, // the retired V1 checkpoint's 100 is never paid
      secondaryHardpointUnlocked: true,
      reachXpPaidBossIds: ['boss_s1_colossus'],
      squadronRank: 3,
    });
    expect(loaded!.unlockedAirframes).toEqual(expect.arrayContaining(['chassis_interceptor', 'chassis_phantom']));
    expect(loaded!.settledRunIds).toEqual(expect.arrayContaining(['v1-done', 'v1-live']));
    expect(loaded!.bestSectorTicks.sec_1_emerald_foothills).toBe(9_500);
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();

    // Backup, migrated save, and checkpoint retirement were persisted in ONE atomic upgrade write.
    const envelope = store.envelope();
    expect(envelope.formatVersion).toBe(FILE_STORE_FORMAT_VERSION);
    expect(envelope.backupV1).toEqual(rawV1Save());
    expect(envelope.checkpoint).toBeNull();
    expect(envelope.squadron).toMatchObject({ schemaVersion: 2, salvage: 250, secondaryHardpointUnlocked: true });
    expect(store.writes).toHaveLength(1);

    // The retired V1 run is tombstoned: a late checkpoint for it can never pay.
    const late = await storage.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpoint('v1-live', 2, rewards(999)),
      squadron: loaded!,
    });
    expect(late).toMatchObject({ ok: false, conflict: 'already_settled' });
    expect(late.squadron.salvage).toBe(250);
  });

  it.each([
    ['raw', (save: ReturnType<typeof rawV1Save>) => JSON.stringify(save)],
    [
      'export-enveloped',
      (save: ReturnType<typeof rawV1Save>) =>
        JSON.stringify({ format: 'fire_sharker_save', schemaVersion: 1, exportedAtIso: '2026-12-05T00:00:00.000Z', save }),
    ],
  ])('migrates a %s V1 save document into the canonical envelope with backupV1', async (_label, encode) => {
    const store = new FakeTauriStore();
    store.primary = encode(rawV1Save());
    const storage = track(await createTauriFileStorageAdapter(store));
    expect(storage.retiredCheckpointNotice).toBeNull();
    expect(await storage.loadSquadron()).toMatchObject({ schemaVersion: 2, salvage: 250, secondaryHardpointUnlocked: true });
    expect(store.envelope()).toMatchObject({ formatVersion: FILE_STORE_FORMAT_VERSION, backupV1: rawV1Save(), checkpoint: null });
    expect(store.writes).toHaveLength(1);
  });

  it('restores squadron, checkpoint and backupV1 identically on a fresh adapter without rewriting a canonical envelope', async () => {
    const store = new FakeTauriStore();
    store.primary = JSON.stringify({ formatVersion: 2, squadron: rawV1Save(), checkpoint: rawV1Checkpoint() });
    const first = track(await createTauriFileStorageAdapter(store));
    await commitCheckpoint(first, 'r1', 1, rewards(100, 40));
    const squadron = await first.loadSquadron();
    const cp = await first.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH);
    expect(cp).toMatchObject({ runId: 'r1', ownerRunId: 'r1' });
    const writesAfterFirstSession = store.writes.length;
    first.close();

    const second = track(await createTauriFileStorageAdapter(store));
    expect(second.retiredCheckpointNotice).toBeNull(); // the upgrade already ran
    expect(await second.loadSquadron()).toEqual(squadron);
    expect(await second.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toEqual(cp);
    expect(store.envelope()).toMatchObject({ formatVersion: FILE_STORE_FORMAT_VERSION, backupV1: rawV1Save() });
    expect(store.writes).toHaveLength(writesAfterFirstSession);

    // The reloaded adapter credits only the uncredited delta on settlement.
    const settled = await second.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r1',
      rewards: rewards(160, 55),
      squadron: squadron!,
      deleteCheckpointRunId: 'r1',
      outcome: 'victory',
    });
    expect(settled.salvage).toBe(250 + 160);
    expect(settled.squadronXp).toBe(450 + 55);
    expect(settled.settledRunIds).toEqual(expect.arrayContaining(['v1-done', 'v1-live', 'r1']));
    expect(store.envelope()).toMatchObject({ checkpoint: null, backupV1: rawV1Save() });
  });

  it('publishes a candidate only after the native write is acknowledged and rolls back completely on failure', async () => {
    const store = new FakeTauriStore();
    const storage = track(await createTauriFileStorageAdapter(store));
    await commitCheckpoint(storage, 'r1', 1, rewards(100));
    const storedBefore = store.primary;
    const backupBefore = store.backup;
    const squadronBefore = await storage.loadSquadron();
    const writesBefore = store.writes.length;

    // Disk full: the settlement rejects, and neither the stored document nor the in-memory state moves.
    store.failNextWrites = 1;
    const settlement = {
      kind: 'settlement' as const,
      runId: 'r1',
      rewards: rewards(160, 55),
      squadron: squadronBefore!,
      deleteCheckpointRunId: 'r1',
      outcome: 'victory' as const,
    };
    await expect(storage.commitSortieSettlement(settlement)).rejects.toThrow(/No space left on device/);
    expect(store.primary).toBe(storedBefore);
    expect(store.backup).toBe(backupBefore);
    expect(store.writes).toHaveLength(writesBefore);
    expect(await storage.loadSquadron()).toEqual(squadronBefore);
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toMatchObject({ runId: 'r1', paidThroughSector: 1 });

    // A throwing callback rolls back as well, and a refused mutation never touches the disk.
    await expect(
      storage.commitHangarMutation(() => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect((await storage.commitHangarMutation(() => null)).ok).toBe(false);
    expect(store.primary).toBe(storedBefore);
    expect(store.writes).toHaveLength(writesBefore);

    // Once the disk recovers, the very same settlement commits exactly once from the last committed state.
    const settled = await storage.commitSortieSettlement(settlement);
    expect(settled.salvage).toBe(160);
    expect(settled.squadronXp).toBe(55);
    expect(settled.settledRunIds).toEqual(['r1']);
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();
    expect(await storage.loadSquadron()).toEqual(settled);
    expect(store.envelope()).toMatchObject({
      squadron: { salvage: 160, squadronXp: 55, settledRunIds: ['r1'] },
      checkpoint: null,
    });
    expect(store.writes).toHaveLength(writesBefore + 1);
  });

  it('serializes concurrent read-modify-write transactions so no payout is lost', async () => {
    const store = new FakeTauriStore();
    const storage = track(await createTauriFileStorageAdapter(store));
    await storage.saveSquadron(createDefaultSquadronSave());
    const stale = createDefaultSquadronSave();

    await Promise.all([
      storage.commitSortieSettlement({
        kind: 'settlement',
        runId: 'r1',
        rewards: rewards(100, 10),
        squadron: stale,
        deleteCheckpointRunId: 'r1',
        outcome: 'victory',
      }),
      storage.commitSortieSettlement({
        kind: 'settlement',
        runId: 'r2',
        rewards: rewards(50, 5),
        squadron: stale,
        deleteCheckpointRunId: 'r2',
        outcome: 'victory',
      }),
      storage.commitHangarMutation((s) => ({ ...s, salvage: s.salvage + 1 })),
    ]);

    const final = await storage.loadSquadron();
    expect(final).toMatchObject({ salvage: 151, squadronXp: 15, settledRunIds: ['r1', 'r2'] });
    expect(store.envelope().squadron).toMatchObject({ salvage: 151, squadronXp: 15, settledRunIds: ['r1', 'r2'] });
  });

  it('surfaces an explicit load error for a corrupt store instead of creating a fresh save', async () => {
    const truncated = '{"formatVersion":2,"squadron":{"schemaVersion":2,"salvage":';
    const store = new FakeTauriStore();
    store.primary = truncated;
    // Native read failure (corrupt primary, no backup) propagates as an explicit error.
    await expect(createTauriFileStorageAdapter(store)).rejects.toMatchObject({ name: 'FileStoreError', reason: 'load' });
    await expect(createTauriFileStorageAdapter(store)).rejects.toThrow(/store is corrupt and no backup exists/);
    expect(store.primary).toBe(truncated);
    expect(store.writes).toEqual([]);

    // Valid JSON objects that are not a recognizable store document (or carry future squadron schemas) are refused as well.
    for (const [doc, pattern] of [
      [JSON.stringify({ hello: 'world' }), /unrecognized/],
      [JSON.stringify({ formatVersion: 7, squadron: null, checkpoint: null }), /not supported/],
      [JSON.stringify({ formatVersion: 2, squadron: { schemaVersion: 3, salvage: 999 }, checkpoint: null }), /not supported/],
      [JSON.stringify({ formatVersion: 2 }), /without records/],
      [JSON.stringify({ format: 'fire_sharker_save' }), /without a save/],
    ] as const) {
      store.primary = doc;
      await expect(createTauriFileStorageAdapter(store)).rejects.toMatchObject({ name: 'FileStoreError', reason: 'load' });
      await expect(createTauriFileStorageAdapter(store)).rejects.toThrow(pattern);
      expect(store.primary).toBe(doc);
    }
    expect(store.writes).toEqual([]);

    // Forward-compat future squadron schemaVersion > 2 never gets silently wiped via createStorageAdapter.
    const futureDoc = JSON.stringify({ formatVersion: 2, squadron: { schemaVersion: 3, salvage: 999 }, checkpoint: null });
    store.primary = futureDoc;
    const futureFallback = track(await createStorageAdapter({ tauriBridge: store }));
    expect(futureFallback).toBeInstanceOf(MemoryStorageAdapter);
    expect(futureFallback.durabilityWarning).toBe(FILE_STORE_CORRUPT_WARNING);
    expect(store.primary).toBe(futureDoc);
    expect(store.writes).toEqual([]);

    // Unparseable JSON that slips past native validation is still an explicit load error.
    const leaky: TauriCoreBridge = { invoke: <T>() => Promise.resolve('not json' as unknown as T) };
    await expect(createTauriFileStorageAdapter(leaky)).rejects.toThrow(/unparseable JSON/);

    // The native side recovers a validated `.bak`: the adapter loads it instead of failing.
    store.primary = truncated;
    store.backup = JSON.stringify({ formatVersion: 2, squadron: { schemaVersion: 2, salvage: 77 }, checkpoint: null, backupV1: null });
    const recovered = track(await createTauriFileStorageAdapter(store));
    expect(await recovered.loadSquadron()).toMatchObject({ salvage: 77 });
    expect(store.primary).toBe(truncated); // loading never writes
  });

  it('leaves a legacy document untouched when the upgrade write fails, then upgrades cleanly on retry', async () => {
    const legacy = JSON.stringify(rawV1Save());
    const store = new FakeTauriStore();
    store.primary = legacy;
    store.failNextWrites = 1;
    await expect(createTauriFileStorageAdapter(store)).rejects.toMatchObject({ name: 'FileStoreError', reason: 'upgrade' });
    expect(store.primary).toBe(legacy);

    // A failing onUpgradeHook aborts the upgrade as FileStoreError('upgrade') (DB v1->v2 rollback parity).
    await expect(
      createTauriFileStorageAdapter(store, {
        onUpgradeHook: () => {
          throw new Error('simulated quota failure during upgrade');
        },
      }),
    ).rejects.toMatchObject({ name: 'FileStoreError', reason: 'upgrade', message: expect.stringMatching(/simulated quota failure during upgrade/) });
    expect(store.primary).toBe(legacy);

    // And createStorageAdapter maps a failing onUpgradeHook cleanly to FILE_STORE_UPGRADE_FALLBACK_WARNING.
    const hookFallback = track(
      await createStorageAdapter({
        tauriBridge: store,
        onUpgradeHook: () => {
          throw new Error('simulated hook failure');
        },
      }),
    );
    expect(hookFallback).toBeInstanceOf(MemoryStorageAdapter);
    expect(hookFallback.durabilityWarning).toBe(FILE_STORE_UPGRADE_FALLBACK_WARNING);
    expect(store.primary).toBe(legacy);

    const storage = track(await createTauriFileStorageAdapter(store));
    expect(await storage.loadSquadron()).toMatchObject({ schemaVersion: 2, salvage: 250, secondaryHardpointUnlocked: true });
    expect(store.envelope()).toMatchObject({ formatVersion: FILE_STORE_FORMAT_VERSION, backupV1: rawV1Save() });
  });

  it('falls back to memory with a store-specific warning while leaving the damaged or un-upgraded file untouched', async () => {
    const corrupt = new FakeTauriStore();
    corrupt.primary = '{"formatVersion":2,"squadron":';
    const corruptFallback = track(await createStorageAdapter({ tauriBridge: corrupt }));
    expect(corruptFallback).toBeInstanceOf(MemoryStorageAdapter);
    expect(corruptFallback.isDurable).toBe(false);
    expect(corruptFallback.durabilityWarning).toBe(FILE_STORE_CORRUPT_WARNING);
    expect(corruptFallback.durabilityWarning).not.toContain('private browsing');
    expect(corrupt.primary).toBe('{"formatVersion":2,"squadron":');
    expect(corrupt.writes).toEqual([]);

    const stale = new FakeTauriStore();
    stale.primary = JSON.stringify(rawV1Save());
    stale.failNextWrites = 1;
    const upgradeFallback = track(await createStorageAdapter({ tauriBridge: stale }));
    expect(upgradeFallback).toBeInstanceOf(MemoryStorageAdapter);
    expect(upgradeFallback.durabilityWarning).toBe(FILE_STORE_UPGRADE_FALLBACK_WARNING);
    expect(upgradeFallback.durabilityWarning).not.toBe(MEMORY_DURABILITY_WARNING);
    expect(stale.primary).toBe(JSON.stringify(rawV1Save()));
  });

  it('createStorageAdapter auto-selects the Tauri file store when a runtime is present and IndexedDB otherwise', async () => {
    const store = new FakeTauriStore();
    const explicit = track(await createStorageAdapter({ arbitrationMs: 5, tauriBridge: store }));
    expect(explicit).toBeInstanceOf(TauriFileStorage);
    expect(explicit.isDurable).toBe(true);
    await commitCheckpoint(explicit, 'r1', 1, rewards(100));
    expect(store.invoked).toContain(TauriStoreCommands.read);
    expect(store.invoked).toContain(TauriStoreCommands.writeAtomic);
    expect(store.envelope()).toMatchObject({ formatVersion: 2, squadron: { salvage: 100 }, checkpoint: { runId: 'r1' } });

    // Detected `window.__TAURI__` runtime (no explicit option).
    vi.stubGlobal('__TAURI__', fakeTauriGlobal(store));
    try {
      const detected = track(await createStorageAdapter());
      expect(detected).toBeInstanceOf(TauriFileStorage);
      expect(await detected.loadSquadron()).toMatchObject({ salvage: 100 });
      // An explicit `null` forces the Web path even when a runtime is present.
      expect(track(await createStorageAdapter({ arbitrationMs: 5, tauriBridge: null }))).toBeInstanceOf(IndexedDBStorage);
    } finally {
      vi.unstubAllGlobals();
    }

    // No runtime → IndexedDB, unchanged.
    expect(track(await createStorageAdapter({ arbitrationMs: 5 }))).toBeInstanceOf(IndexedDBStorage);
  });

  it('closes idempotently and rejects further transactions', async () => {
    const storage = track(await createTauriFileStorageAdapter(new FakeTauriStore()));
    await storage.saveSquadron(createDefaultSquadronSave());
    storage.close();
    storage.close();
    await expect(storage.loadSquadron()).rejects.toThrow(/closed/);
  });
});

describe('v1.0 atomic DB v1 -> v2 upgrade, backup, rollback, blocked opener & migration', () => {
  it('upgrades a genuine seeded DB-v1 fixture atomically: backs up V1, grandfathers secondary & legacy airframes, retires V1 checkpoint without double-paying', async () => {
    const rawV1: Partial<SquadronSaveV1> = {
      schemaVersion: 1,
      salvage: 250,
      squadronXp: 450,
      secondaryHardpointUnlocked: false,
      unlockedAirframes: ['chassis_balanced'],
      clearedBossIds: ['boss_s1_colossus'],
      reachedBossIds: ['boss_s1_colossus'],
      settledRunIds: ['v1-done'],
      stats: {
        totalSorties: 2,
        bestScoreSolo: 50_000,
        bestScoreCoop: 0,
        bestSector1Ticks: 9_500,
        totalFullDismantles: 1,
      },
    };
    const rawV1Checkpoint = {
      schemaVersion: 1,
      runId: 'v1-live',
      savedAtIso: '2026-12-05T00:00:00.000Z',
      simSchemaVersion: 2,
      contentHash: 0x1234,
      paidThroughSector: 1,
      mode: 'solo',
      nextSectorId: 'sec_2_test_fixture',
      seed: 99,
      p1LoadoutSnapshot: resolved(createDefaultSquadronSave().p1Loadout),
      p2LoadoutSnapshot: null,
      worldSnapshot: { tick: 500 },
      inputLog: [],
      retrofitCommands: [],
      bankedRewards: rewards(100, 40),
    };
    await seedV1Database({
      [SQUADRON_SAVE_KEY]: rawV1,
      [RUN_CHECKPOINT_KEY]: rawV1Checkpoint,
    });

    const storage = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_V1_CHECKPOINT_NOTICE);

    const loaded = await storage.loadSquadron();
    expect(loaded).not.toBeNull();
    expect(loaded!.schemaVersion).toBe(2);
    expect(loaded!.salvage).toBe(250); // never double-pays retired V1 checkpoint's 100
    expect(loaded!.secondaryHardpointUnlocked).toBe(true); // grandfathered for all V1 saves
    expect(loaded!.unlockedAirframes).toContain('chassis_interceptor'); // one-shot legacy auto-unlock
    expect(loaded!.unlockedAirframes).toContain('chassis_phantom'); // one-shot legacy auto-unlock
    expect(loaded!.reachXpPaidBossIds).toEqual(['boss_s1_colossus']);
    expect(loaded!.bestSectorTicks.sec_1_emerald_foothills).toBe(9_500);
    expect(loaded!.squadronRank).toBe(3); // derived from 450 XP via unlockRules
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();

    const dump = await readRaw();
    expect(dump.version).toBe(STORAGE_DB_VERSION);
    expect(dump.keys.sort()).toEqual([SQUADRON_BACKUP_V1_KEY, SQUADRON_SAVE_KEY].sort());
    expect(dump.records[SQUADRON_BACKUP_V1_KEY]).toMatchObject({ schemaVersion: 1, salvage: 250, secondaryHardpointUnlocked: false });
  });

  it('rolls back cleanly to DB v1 when onupgradeneeded fails mid-transaction, and succeeds on retry', async () => {
    await seedV1Database({
      [SQUADRON_SAVE_KEY]: { schemaVersion: 1, salvage: 123, secondaryHardpointUnlocked: false },
    });

    await expect(
      IndexedDBStorage.open({
        arbitrationMs: 5,
        onUpgradeHook: () => {
          throw new Error('simulated quota failure during upgrade');
        },
      }),
    ).rejects.toThrow();

    const afterFail = await readRaw();
    expect(afterFail.version).toBe(1);
    expect(afterFail.keys).toEqual([SQUADRON_SAVE_KEY]);
    expect(afterFail.records[SQUADRON_SAVE_KEY]).toMatchObject({ schemaVersion: 1, salvage: 123 });

    // Retry without failure succeeds cleanly.
    const storage = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    const loaded = await storage.loadSquadron();
    expect(loaded?.schemaVersion).toBe(2);
    expect(loaded?.salvage).toBe(123);
    expect(loaded?.secondaryHardpointUnlocked).toBe(true);
    const afterRetry = await readRaw();
    expect(afterRetry.version).toBe(STORAGE_DB_VERSION);
    expect(afterRetry.records[SQUADRON_BACKUP_V1_KEY]).toMatchObject({ schemaVersion: 1, salvage: 123 });
  });

  it('fires onBlocked when an older v1 handle stays open and completes once released', async () => {
    await seedV1Database({ [SQUADRON_SAVE_KEY]: { schemaVersion: 1, salvage: 77 } });
    // Hold an open v1 connection that ignores onversionchange until we explicitly close it.
    const holder = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(STORAGE_DB_NAME, 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });

    let blockedCount = 0;
    const opening = IndexedDBStorage.open({
      arbitrationMs: 5,
      onBlocked: () => {
        blockedCount += 1;
        holder.close();
      },
    });
    const storage = track(await opening);
    expect(blockedCount).toBeGreaterThanOrEqual(1);
    expect((await storage.loadSquadron())?.salvage).toBe(77);
  });

  it('live v1.0 checkpoint & settlement no longer run legacy S1 airframe auto-unlocks', async () => {
    const storage = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    const afterCp = await storage.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpoint('r-valk', 1, rewards(100, 20, { clearedBossIds: ['boss_s1_colossus'] })),
      squadron: createDefaultSquadronSave(),
    });
    expect(afterCp.ok).toBe(true);
    expect(afterCp.squadron.unlockedAirframes).toEqual(['chassis_balanced']);

    const withDismantle = {
      ...afterCp.squadron,
      stats: { ...afterCp.squadron.stats, totalFullDismantles: 1 },
    };
    const settled = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r-valk',
      rewards: rewards(180, 40, { clearedBossIds: ['boss_s1_colossus'] }),
      squadron: withDismantle,
      deleteCheckpointRunId: 'r-valk',
      outcome: 'victory',
    });
    expect(settled.unlockedAirframes).toEqual(['chassis_balanced']);
  });

  it('WT2-Rem Seat 2: commitSortieSettlement durably unlocks contract reward liveries & migrateSquadronSave resets unowned equipped liveries', async () => {
    const storage = track(await IndexedDBStorage.open({ arbitrationMs: 5 }));
    const armed = {
      ...createDefaultSquadronSave(),
      contracts: { armedId: 'contract_ghost_flight', completedIds: [] },
    };
    const settled = await storage.commitSortieSettlement({
      kind: 'settlement',
      runId: 'r-ghost-contract',
      rewards: rewards(120, 40, { completedContractIds: ['contract_ghost_flight'] }),
      squadron: armed,
      deleteCheckpointRunId: null,
      outcome: 'victory',
    });
    expect(settled.contracts.completedIds).toContain('contract_ghost_flight');
    expect(settled.contracts.armedId).toBeNull();
    expect(settled.unlockedLiveries).toContain('livery_graphite');

    // Verify durable persistence on reload.
    const reloaded = await storage.loadSquadron();
    expect(reloaded?.unlockedLiveries).toContain('livery_graphite');

    // Save normalization: equippedLiveries not present in unlockedLiveries fall back to DEFAULT_LIVERIES[i].
    const normalized = migrateSquadronSave({
      ...createDefaultSquadronSave(),
      unlockedLiveries: ['livery_crimson', 'livery_amber'],
      equippedLiveries: ['livery_otakebi_gold', 'livery_graphite'],
    });
    expect(normalized).not.toBeNull();
    expect(normalized!.equippedLiveries).toEqual(['livery_crimson', 'livery_amber']);
  });
});

describe('v0.4 V3 production storage defaults, round-trip & export/import', () => {
  it('createDefaultSquadronSaveV3 initializes all 5 starter weapons, 0 Salvage, and clean Mirror ranks', () => {
    const fresh = createDefaultSquadronSaveV3();
    expect(fresh.schemaVersion).toBe(3);
    expect(fresh.writerBuild).toBe(WRITER_BUILD_V3);
    expect(WRITER_BUILD_V3).toBe('0.5.0');
    expect(fresh.salvage).toBe(0);
    expect(fresh.unlockedAirframes).toEqual(['chassis_balanced']);
    expect(fresh.unlockedWeapons).toEqual(['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer']);
    expect(Object.values(fresh.mirrorRanks).every((r) => r === 0)).toBe(true);
    expect(fresh.p1Loadout).toEqual({
      airframeId: 'chassis_balanced',
      primaryWeaponId: 'wpn_spread',
      secondaryWeaponId: null,
    });
  });

  it('createStorageAdapterV3 round-trips V3 save & exportSaveJsonV3 / importSaveJsonV3 preserve V3 Mirror state', async () => {
    const storage = await createStorageAdapterV3({ arbitrationMs: 5, tauriBridge: null });
    try {
      const mut = await storage.commitHangarMutation((s) => ({
        ...s,
        salvage: 420,
        mirrorRanks: { ...s.mirrorRanks, mirror_graze_collector: 1, mirror_rerolls: 2 },
        p1Loadout: { airframeId: 'chassis_balanced', primaryWeaponId: 'wpn_seeker', secondaryWeaponId: null },
      }));
      expect(mut.ok).toBe(true);
      const loaded = await storage.loadSquadron();
      expect(loaded?.schemaVersion).toBe(3);
      expect(loaded?.salvage).toBe(420);
      expect(loaded?.mirrorRanks.mirror_graze_collector).toBe(1);
      expect(loaded?.mirrorRanks.mirror_rerolls).toBe(2);
      expect(loaded?.p1Loadout.secondaryWeaponId).toBeNull();

      const exported = exportSaveJsonV3(loaded!);
      const imported = importSaveJsonV3(exported);
      expect(imported).toEqual(loaded);
    } finally {
      storage.close();
    }
  });

  it('losslessly migrates real serialized v0.4 V2 JSON (wpn_rail -> wpn_flamer, mastery_rail_n1..5, dual-key Math.max merge, prototype-key rejection)', () => {
    expect(migrateLegacyWeaponId('wpn_rail')).toBe('wpn_flamer');
    expect(migrateLegacyWeaponId('toString')).toBeNull();
    expect(migrateLegacyWeaponId('constructor')).toBeNull();
    expect(migrateLegacyWeaponId('__proto__')).toBeNull();

    const rawV04Json = JSON.stringify({
      schemaVersion: 2,
      writerBuild: '0.4.0',
      salvage: 650,
      unlockedWeapons: ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_rail'],
      p1Loadout: {
        airframeId: 'chassis_balanced',
        primaryWeaponId: 'wpn_rail',
        primaryEvolutionId: null,
        secondaryWeaponId: 'wpn_beam',
        secondaryEvolutionId: null,
        modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
      },
      p2Loadout: {
        airframeId: 'chassis_balanced',
        primaryWeaponId: 'toString',
        primaryEvolutionId: null,
        secondaryWeaponId: 'constructor',
        secondaryEvolutionId: null,
        modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
      },
      weaponMastery: {
        wpn_rail: {
          xp: 1200,
          unlockedNodeIds: ['mastery_rail_n1', 'mastery_rail_n2', 'mastery_rail_n3', 'mastery_rail_n4', 'mastery_rail_n5'],
        },
        wpn_flamer: {
          xp: 450,
          unlockedNodeIds: ['mastery_flamer_n1'],
        },
        toString: { xp: 9999, unlockedNodeIds: ['mastery_spread_n1'] },
        constructor: { xp: 8888, unlockedNodeIds: ['mastery_beam_n1'] },
      },
    });

    const migrated = migrateSquadronSave(JSON.parse(rawV04Json))!;
    expect(migrated).not.toBeNull();
    expect(migrated.p1Loadout.primaryWeaponId).toBe('wpn_flamer');
    expect(migrated.p2Loadout.primaryWeaponId).toBe('wpn_spread'); // fallback after rejecting prototype key 'toString'
    expect(migrated.p2Loadout.secondaryWeaponId).toBeNull(); // rejected 'constructor'
    expect(migrated.unlockedWeapons).toContain('wpn_flamer');
    expect(migrated.unlockedWeapons).not.toContain('wpn_rail' as never);
    // Dual-key Math.max merge: max(1200, 450) = 1200, all 5 mastery_rail_n1..5 remapped to mastery_flamer_n1..5.
    expect(migrated.weaponMastery.wpn_flamer.xp).toBe(1200);
    expect(migrated.weaponMastery.wpn_flamer.unlockedNodeIds).toEqual([
      'mastery_flamer_n1',
      'mastery_flamer_n2',
      'mastery_flamer_n3',
      'mastery_flamer_n4',
      'mastery_flamer_n5',
    ]);
    expect(Object.hasOwn(migrated.weaponMastery, 'toString')).toBe(false);
    expect(Object.hasOwn(migrated.weaponMastery, 'constructor')).toBe(false);
  });
});

describe('V3 consumeCheckpointForResume — post-lease re-validation (Final-Rem-B P1-2)', () => {
  /**
   * Memory adapter with a genuine cross-instance lease registry plus a hook that runs while a lease is
   * being arbitrated, so another tab's settlement can land between the first read and the acquisition.
   */
  class LeasedMemoryStorageV3 extends MemoryStorageAdapterV3 {
    static readonly leases = new Set<string>();
    static readonly released: string[] = [];
    duringAcquire: ((runId: string) => Promise<void>) | null = null;

    protected override async acquireTabLock(runId?: string): Promise<boolean> {
      if (runId === undefined) return false;
      await this.duringAcquire?.(runId);
      if (LeasedMemoryStorageV3.leases.has(runId)) {
        this.onTabLockConflict?.(runId);
        return false;
      }
      LeasedMemoryStorageV3.leases.add(runId);
      return true;
    }

    protected override releaseTabLock(runId?: string): void {
      if (runId === undefined) return;
      LeasedMemoryStorageV3.released.push(runId);
      LeasedMemoryStorageV3.leases.delete(runId);
    }
  }

  const checkpointV3 = (runId: string): RunCheckpointV3 => ({ ...checkpoint(runId, 1, rewards(100)), schemaVersion: 3 });

  async function commitV3(storage: StorageAdapterV3, runId: string): Promise<void> {
    await storage.saveSquadron(createDefaultSquadronSaveV3());
    const res = await storage.commitSectorCheckpoint({
      kind: 'checkpoint',
      checkpoint: checkpointV3(runId),
      squadron: createDefaultSquadronSaveV3(),
    });
    expect(res.ok).toBe(true);
    expect(LeasedMemoryStorageV3.leases.has(runId)).toBe(true);
    storage.releaseRunLock(runId);
    expect(LeasedMemoryStorageV3.leases.has(runId)).toBe(false);
    expect(await storage.peekCheckpoint(SIM_SCHEMA)).toMatchObject({ ownerRunId: runId });
  }

  beforeEach(() => {
    LeasedMemoryStorageV3.leases.clear();
    LeasedMemoryStorageV3.released.length = 0;
  });

  it('returns null with lastResumeRejection "missing" and releases the tab lock when the run settles between the first read and the lease', async () => {
    const storage = new LeasedMemoryStorageV3();
    try {
      await commitV3(storage, 'r1');

      // A different run never even reaches the lease arbitration.
      expect(await storage.consumeCheckpointForResume('other_run')).toBeNull();
      expect(storage.lastResumeRejection).toBe('missing');
      expect(LeasedMemoryStorageV3.leases.size).toBe(0);

      // While this tab arbitrates the r1 lease, another tab settles r1 (deleting its checkpoint
      // and tombstoning the run) without touching any tab lock itself.
      storage.duringAcquire = async () => {
        const settled = await storage.loadSquadron();
        await storage.importAndPersistSave(exportSaveJsonV3({ ...settled!, settledRunIds: ['r1'] }));
      };
      expect(await storage.consumeCheckpointForResume('r1')).toBeNull();
      expect(storage.lastResumeRejection).toBe('missing');
      expect(await storage.peekCheckpoint(SIM_SCHEMA)).toBeNull();
      expect((await storage.loadSquadron())!.settledRunIds).toContain('r1');
      // The lease taken for the resume was handed straight back.
      expect(LeasedMemoryStorageV3.leases.has('r1')).toBe(false);
      expect(LeasedMemoryStorageV3.released).toContain('r1');
    } finally {
      storage.close();
    }
  });

  it('returns null with lastResumeRejection "missing" and releases the tab lock when the fresh record fails the expected sim/content hash', async () => {
    const storage = new LeasedMemoryStorageV3();
    try {
      await commitV3(storage, 'r1');

      expect(await storage.consumeCheckpointForResume('r1', { contentHash: CONTENT_HASH ^ 1 })).toBeNull();
      expect(storage.lastResumeRejection).toBe('missing');
      expect(LeasedMemoryStorageV3.leases.has('r1')).toBe(false);

      expect(await storage.consumeCheckpointForResume('r1', { simSchemaVersion: SIM_SCHEMA + 1 })).toBeNull();
      expect(storage.lastResumeRejection).toBe('missing');
      expect(LeasedMemoryStorageV3.leases.has('r1')).toBe(false);

      // A rejected resume never retires the checkpoint, and a matching expectation takes the lease.
      expect(await storage.peekCheckpoint(SIM_SCHEMA)).toMatchObject({ runId: 'r1' });
      const cp = await storage.consumeCheckpointForResume('r1', {
        simSchemaVersion: SIM_SCHEMA,
        contentHash: CONTENT_HASH,
      });
      expect(cp?.runId).toBe('r1');
      expect(storage.lastResumeRejection).toBe('none');
      expect(LeasedMemoryStorageV3.leases.has('r1')).toBe(true);
      storage.releaseRunLock('r1');
    } finally {
      storage.close();
    }
  });

  it('re-reads the record after taking the lease, so a checkpoint replaced mid-arbitration is returned as stored', async () => {
    const storage = new LeasedMemoryStorageV3();
    try {
      await commitV3(storage, 'r1');
      const replacement = { ...checkpointV3('r1'), paidThroughSector: 2, inputLog: [7, 7] };
      storage.duringAcquire = async () => {
        storage.duringAcquire = null;
        await storage.saveSquadron(createDefaultSquadronSaveV3());
        const res = await storage.commitSectorCheckpoint({
          kind: 'checkpoint',
          checkpoint: replacement,
          squadron: createDefaultSquadronSaveV3(),
        });
        expect(res.ok).toBe(true);
        storage.releaseRunLock('r1');
      };
      const cp = await storage.consumeCheckpointForResume('r1', {
        simSchemaVersion: SIM_SCHEMA,
        contentHash: CONTENT_HASH,
      });
      expect(cp).toMatchObject({ runId: 'r1', paidThroughSector: 2, inputLog: [7, 7] });
      expect(LeasedMemoryStorageV3.leases.has('r1')).toBe(true);
      storage.releaseRunLock('r1');
    } finally {
      storage.close();
    }
  });

  it('releases the tab lock when the post-acquisition re-read throws', async () => {
    const storage = new LeasedMemoryStorageV3();
    try {
      await commitV3(storage, 'r1');
      const rawStore = (storage as unknown as { store: { transaction: (...args: unknown[]) => Promise<unknown> } }).store;
      const origTx = rawStore.transaction.bind(rawStore);
      let readCount = 0;
      rawStore.transaction = (mode: unknown, fn: unknown) => {
        if (mode === 'readonly') {
          readCount += 1;
          if (readCount === 2) {
            return Promise.reject(new Error('transient post-lease IDB read error'));
          }
        }
        return origTx(mode, fn);
      };
      await expect(
        storage.consumeCheckpointForResume('r1', {
          simSchemaVersion: SIM_SCHEMA,
          contentHash: CONTENT_HASH,
        }),
      ).rejects.toThrow('transient post-lease IDB read error');
      expect(LeasedMemoryStorageV3.leases.has('r1')).toBe(false);
      expect(LeasedMemoryStorageV3.released).toContain('r1');
    } finally {
      storage.close();
    }
  });
});
