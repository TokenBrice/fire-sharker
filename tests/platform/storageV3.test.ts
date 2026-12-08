import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MIRROR_NODES, MIRROR_NODE_ORDER, MIRROR_TOTAL_SALVAGE_COST, createDefaultMirrorRanks } from '../../src/content/mirror';
import type {
  BankedRunRewards,
  LaunchRunSpec,
  RunCheckpointV3,
  SquadronSaveV3,
  UserSettingsSave,
} from '../../src/content/saveTypes';
import { DEFAULT_RUN_RULES, type ResolvedPilotLoadout } from '../../src/content/types';
import { V04_STARTER_WEAPON_IDS } from '../../src/content/unlockRules';
import { TauriStoreCommands, type TauriCoreBridge } from '../../src/platform/tauriBridge';
import {
  EMPTY_REWARDS,
  FILE_STORE_CORRUPT_WARNING,
  FILE_STORE_FORMAT_VERSION_V3,
  FILE_STORE_UPGRADE_FALLBACK_WARNING,
  IndexedDBStorageV3,
  MAX_SETTLED_RUN_IDS,
  RETIRED_LEGACY_CHECKPOINT_NOTICE_V3,
  RUN_CHECKPOINT_KEY,
  SQUADRON_BACKUP_V1_KEY,
  SQUADRON_BACKUP_V2_KEY,
  SQUADRON_SAVE_KEY,
  STORAGE_DB_NAME,
  STORAGE_DB_VERSION_V3,
  STORE_NAME,
  TauriFileStorageV3,
  UPGRADE_FALLBACK_WARNING,
  WRITER_BUILD_V3,
  createDefaultSquadronSave,
  createDefaultSquadronSaveV3,
  createStorageAdapterV3,
  exportSaveJsonV3,
  importSaveJsonV3,
  migrateLegacyWeaponId,
  normalizeSquadronSaveV3,
  upgradeRecordToV3,
  type StorageAdapterV3,
} from '../../src/platform/storage';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from '../sim/helpers/testRegistry';

const SIM_SCHEMA = 4;
const CONTENT_HASH = 0x5eed4040;

const CUSTOM_SETTINGS: UserSettingsSave = {
  alwaysShowHitbox: true,
  screenShake: 'reduced',
  reducedFlash: true,
  playerFireOpacity: 0.8,
  colorBlindMode: 'deuteranopia',
  audioAlertBanners: false,
  defaultAutofire: false,
  stickDeadzone: 0.27,
  masterVolume: 0.42,
  musicVolume: 0.31,
  sfxVolume: 0.77,
  muted: true,
  graphicsQuality: 'retro',
  displayScaleMode: 'integer',
  displayScaleModeRev: 1,
  keyBindings: { p1_fire: ['KeyZ', 'Space'], p1_bomb: ['KeyX'] },
};

function makeResolved(): ResolvedPilotLoadout {
  return {
    ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
    airframeId: 'chassis_balanced',
    primaryWeaponId: 'wpn_spread',
    primaryEvolutionId: null,
    secondaryWeaponId: null,
    secondaryEvolutionId: null,
    shieldCore: null,
    wingman: null,
    ordnance: null,
    avionics: null,
    weaponMasteryBps: 0,
    verticalDpsBonusBps: 0,
    capacitorRateBonusBps: 0,
    maxShieldCharges: 1,
    startingBombs: 2,
    maxBombs: 5,
    moveSpeedFx: 640,
    focusSpeedFx: 320,
    swapRampTicks: 15,
    avionicsCooldownTicks: 0,
    bombBossDamageCapSub: 60_000,
    empBulletCap: 50,
    shatterLockoutTicks: 180,
    flags: 0,
  };
}

function makeLaunchSpec(overrides: Partial<LaunchRunSpec> = {}): LaunchRunSpec {
  const p1 = makeResolved();
  return {
    rules: { ...DEFAULT_RUN_RULES, maxWeaponLevel: 6 },
    seed: 9001,
    mode: 'solo',
    sectorStart: 'sec_1_emerald_foothills',
    startWeaponLevel: 1,
    initialAutofire: [true, true],
    p1Loadout: p1,
    p2Loadout: null,
    ownedBlueprints: [],
    initialRerolls: 1,
    mirrorRanks: createDefaultMirrorRanks(),
    ...overrides,
  };
}

function makeCheckpointV3(
  runId: string,
  paidThroughSector: number,
  bankedRewards: BankedRunRewards,
  specOverrides: Partial<LaunchRunSpec> = {},
): RunCheckpointV3 {
  const spec = makeLaunchSpec(specOverrides);
  return {
    schemaVersion: 3,
    ownerRunId: runId,
    runId,
    savedAtIso: '2026-12-06T00:00:00.000Z',
    simSchemaVersion: SIM_SCHEMA,
    contentHash: CONTENT_HASH,
    paidThroughSector,
    mode: 'solo',
    nextSectorId: 'sec_2_azure_armada',
    seed: spec.seed,
    launchSpec: spec,
    p1LoadoutSnapshot: spec.p1Loadout,
    p2LoadoutSnapshot: null,
    worldSnapshot: { schemaVersion: SIM_SCHEMA },
    inputLog: [0, 0],
    retrofitCommands: [],
    bankedRewards,
  };
}

function rawV1Record(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    updatedAtIso: '2025-12-01T00:00:00.000Z',
    salvage: 1_999,
    squadronXp: 850,
    squadronRank: 3,
    techTier: 2,
    unlockedAirframes: ['chassis_balanced', 'chassis_interceptor'],
    unlockedWeapons: ['wpn_spread', 'wpn_flame', 'wpn_beam'],
    settledRunIds: ['old_v1_run'],
    coopModeEnabled: true,
    settings: CUSTOM_SETTINGS,
  };
}

function rawV2Record(): Record<string, unknown> {
  return {
    ...createDefaultSquadronSave(),
    salvage: 4_321,
    squadronXp: 3_500,
    squadronRank: 6,
    techTier: 3,
    unlockedAirframes: ['chassis_balanced', 'chassis_interceptor', 'chassis_phantom'],
    clearedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought'],
    reachedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought'],
    settledRunIds: ['old_v2_run_1', 'old_v2_run_2'],
    coopModeEnabled: true,
    settings: CUSTOM_SETTINGS,
  };
}

function rawLegacyCheckpoint(schemaVersion: 1 | 2, runId: string): Record<string, unknown> {
  return {
    schemaVersion,
    ownerRunId: runId,
    runId,
    savedAtIso: '2026-01-01T00:00:00.000Z',
    simSchemaVersion: 3,
    contentHash: 0x1234,
    paidThroughSector: 1,
    mode: 'solo',
    nextSectorId: 'sec_2_azure_armada',
    seed: 42,
  };
}

async function deleteDb(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(STORAGE_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

async function seedIndexedDb(version: 1 | 2, entries: Readonly<Record<string, unknown>>): Promise<void> {
  await deleteDb();
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(STORAGE_DB_NAME, version);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const [k, v] of Object.entries(entries)) store.put(v, k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function readRawIndexedDb(version?: number): Promise<{ version: number; records: Record<string, unknown> }> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = version === undefined ? indexedDB.open(STORAGE_DB_NAME) : indexedDB.open(STORAGE_DB_NAME, version);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const records: Record<string, unknown> = {};
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    for (const key of [SQUADRON_SAVE_KEY, RUN_CHECKPOINT_KEY, SQUADRON_BACKUP_V1_KEY, SQUADRON_BACKUP_V2_KEY]) {
      const r = store.get(key);
      r.onsuccess = () => {
        if (r.result !== undefined) records[key] = r.result;
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const ver = db.version;
  db.close();
  return { version: ver, records };
}

class MockFileStore {
  primary: string | null = null;
  failNextWrite = false;
  writeCount = 0;

  readonly bridge: TauriCoreBridge = {
    invoke: async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
      if (cmd === TauriStoreCommands.read) {
        return this.primary as T;
      }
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

describe('Mirror of Night costs & upgradeRecordToV3 pure contract', () => {
  it('10 Mirror nodes match §4.3 per-node costs (5,700 Salvage total) with 0 DPS bonuses', () => {
    expect(MIRROR_NODE_ORDER).toHaveLength(10);
    let sum = 0;
    for (const id of MIRROR_NODE_ORDER) {
      const node = MIRROR_NODES[id];
      expect(node.dpsBonusBps).toBe(0);
      expect(node.costs).toHaveLength(node.maxRank);
      for (const c of node.costs) sum += c;
    }
    expect(sum).toBe(5_700);
    expect(sum).toBe(MIRROR_TOTAL_SALVAGE_COST);
  });

  it('upgradeRecordToV3 resets V1/V2 progression cleanly while preserving settings & backing up raw record', () => {
    const v1 = rawV1Record();
    const fromV1 = upgradeRecordToV3(v1);
    expect(fromV1.status).toBe('ok');
    if (fromV1.status === 'ok') {
      expect(fromV1.upgradedFrom).toBe(1);
      expect(fromV1.backupV1).toEqual(v1);
      expect(fromV1.backupV2).toBeNull();
      expect(fromV1.save.schemaVersion).toBe(3);
      expect(fromV1.save.salvage).toBe(0);
      expect(fromV1.save.mirrorRanks).toEqual(createDefaultMirrorRanks());
      expect(fromV1.save.unlockedAirframes).toEqual(['chassis_balanced']);
      expect(fromV1.save.unlockedWeapons).toEqual([...V04_STARTER_WEAPON_IDS]);
      expect(fromV1.save.settledRunIds).toEqual([]);
      expect(fromV1.save.settings).toEqual(CUSTOM_SETTINGS);
    }

    const v2 = rawV2Record();
    const fromV2 = upgradeRecordToV3({ format: 'fire_sharker_save', schemaVersion: 2, save: v2 });
    expect(fromV2.status).toBe('ok');
    if (fromV2.status === 'ok') {
      expect(fromV2.upgradedFrom).toBe(2);
      expect(fromV2.backupV2).toEqual(v2);
      expect(fromV2.backupV1).toBeNull();
      expect(fromV2.save.salvage).toBe(0);
      expect(fromV2.save.settings).toEqual(CUSTOM_SETTINGS);
      expect(fromV2.save.unlockedWeapons).toEqual([...V04_STARTER_WEAPON_IDS]);
    }

    // Future / unrecognized schemas are rejected cleanly.
    expect(upgradeRecordToV3({ schemaVersion: 4, salvage: 999 }).status).toBe('unsupported');
    expect(upgradeRecordToV3({ schemaVersion: 99 }).status).toBe('unsupported');
    expect(upgradeRecordToV3({ bogus: true }).status).toBe('unsupported');
    expect(upgradeRecordToV3(null).status).toBe('unsupported');
  });
});

describe('IndexedDBStorageV3 — genuine DB-v1 / DB-v2 upgrades, backups & rollback', () => {
  let activeAdapters: StorageAdapterV3[] = [];

  beforeEach(async () => {
    activeAdapters = [];
    await deleteDb();
  });

  afterEach(async () => {
    for (const a of activeAdapters) a.close();
    activeAdapters = [];
    await deleteDb();
  });

  it('upgrades genuine seeded DB-v1 (V1 save + V1 checkpoint) cleanly to DB-v3 with settings preserved & backupV1', async () => {
    const v1 = rawV1Record();
    await seedIndexedDb(1, {
      [SQUADRON_SAVE_KEY]: v1,
      [RUN_CHECKPOINT_KEY]: rawLegacyCheckpoint(1, 'v1_run_42'),
    });

    const storage = await createStorageAdapterV3({ tauriBridge: null });
    activeAdapters.push(storage);
    expect(storage.isDurable).toBe(true);
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V3);

    const loaded = await storage.loadSquadron();
    expect(loaded).not.toBeNull();
    expect(loaded!.schemaVersion).toBe(3);
    expect(loaded!.salvage).toBe(0);
    expect(loaded!.mirrorRanks).toEqual(createDefaultMirrorRanks());
    expect(loaded!.unlockedAirframes).toEqual(['chassis_balanced']);
    expect(loaded!.unlockedWeapons).toEqual([...V04_STARTER_WEAPON_IDS]);
    expect(loaded!.settings).toEqual(CUSTOM_SETTINGS);
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();
    storage.close();

    const raw = await readRawIndexedDb(STORAGE_DB_VERSION_V3);
    expect(raw.version).toBe(3);
    expect(raw.records[SQUADRON_BACKUP_V1_KEY]).toEqual(v1);
    expect(raw.records[RUN_CHECKPOINT_KEY]).toBeUndefined();
  });

  it('upgrades genuine seeded DB-v2 (V2 save + backupV1 + V2 checkpoint) to DB-v3 preserving backupV1 across later writes', async () => {
    const v1Backup = rawV1Record();
    const v2 = rawV2Record();
    await seedIndexedDb(2, {
      [SQUADRON_SAVE_KEY]: v2,
      [SQUADRON_BACKUP_V1_KEY]: v1Backup,
      [RUN_CHECKPOINT_KEY]: rawLegacyCheckpoint(2, 'v2_run_99'),
    });

    const storage = await createStorageAdapterV3({ tauriBridge: null });
    activeAdapters.push(storage);
    expect(storage.isDurable).toBe(true);
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V3);

    // Perform a later V3 Hangar write to prove both backups persist intact.
    const mut = await storage.commitHangarMutation((cur) => ({ ...cur, salvage: 500 }));
    expect(mut.ok).toBe(true);
    expect(mut.squadron.salvage).toBe(500);
    expect(mut.squadron.settings).toEqual(CUSTOM_SETTINGS);
    storage.close();

    const raw = await readRawIndexedDb(STORAGE_DB_VERSION_V3);
    expect(raw.version).toBe(3);
    expect(raw.records[SQUADRON_BACKUP_V1_KEY]).toEqual(v1Backup);
    expect(raw.records[SQUADRON_BACKUP_V2_KEY]).toEqual(v2);
    expect(raw.records[RUN_CHECKPOINT_KEY]).toBeUndefined();
  });

  it('aborts DB-v2 upgrade on future schemaVersion without deleting checkpoints & falls back to memory', async () => {
    const futureSave = { schemaVersion: 4, salvage: 7777 };
    const cp = rawLegacyCheckpoint(2, 'future_cp');
    await seedIndexedDb(2, {
      [SQUADRON_SAVE_KEY]: futureSave,
      [RUN_CHECKPOINT_KEY]: cp,
    });

    const storage = await createStorageAdapterV3({ tauriBridge: null });
    activeAdapters.push(storage);
    expect(storage.isDurable).toBe(false);
    expect(storage.durabilityWarning).toBe(UPGRADE_FALLBACK_WARNING);
    storage.close();

    // Original DB v2 + checkpoint remain completely intact!
    const raw = await readRawIndexedDb(2);
    expect(raw.version).toBe(2);
    expect(raw.records[SQUADRON_SAVE_KEY]).toEqual(futureSave);
    expect(raw.records[RUN_CHECKPOINT_KEY]).toEqual(cp);
  });

  it('rolls back failed DB-v2->v3 upgrade completely and succeeds idempotently on reopen', async () => {
    const v2 = rawV2Record();
    const cp = rawLegacyCheckpoint(2, 'v2_cp_rollback');
    await seedIndexedDb(2, {
      [SQUADRON_SAVE_KEY]: v2,
      [RUN_CHECKPOINT_KEY]: cp,
    });

    await expect(
      IndexedDBStorageV3.open({
        onUpgradeHook: () => {
          throw new Error('simulated quota exceeded during upgrade');
        },
      }),
    ).rejects.toThrow(/quota exceeded/);

    // Original DB v2 is untouched after abort.
    const untouched = await readRawIndexedDb(2);
    expect(untouched.version).toBe(2);
    expect(untouched.records[SQUADRON_SAVE_KEY]).toEqual(v2);
    expect(untouched.records[RUN_CHECKPOINT_KEY]).toEqual(cp);

    // Reopen without failure succeeds idempotently.
    const storage = await createStorageAdapterV3({ tauriBridge: null });
    activeAdapters.push(storage);
    expect(storage.isDurable).toBe(true);
    const loaded = await storage.loadSquadron();
    expect(loaded!.schemaVersion).toBe(3);
    expect(loaded!.settings).toEqual(CUSTOM_SETTINGS);
    expect(loaded!.salvage).toBe(0);
  });
});

describe('TauriFileStorageV3 — format-2->format-3 upgrades, backups, rollback & imports', () => {
  it('upgrades format-2 file carrying V2 + backupV1 + V2 checkpoint -> format-3 preserving backupV1 across later writes', async () => {
    const mock = new MockFileStore();
    const v1Backup = rawV1Record();
    const v2 = rawV2Record();
    mock.primary = JSON.stringify({
      formatVersion: 2,
      squadron: v2,
      checkpoint: rawLegacyCheckpoint(2, 'tauri_v2_cp'),
      backupV1: v1Backup,
    });

    const storage = await createStorageAdapterV3({ tauriBridge: mock.bridge });
    expect(storage.isDurable).toBe(true);
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V3);

    const loaded = await storage.loadSquadron();
    expect(loaded!.schemaVersion).toBe(3);
    expect(loaded!.salvage).toBe(0);
    expect(loaded!.settings).toEqual(CUSTOM_SETTINGS);
    expect(loaded!.unlockedWeapons).toEqual([...V04_STARTER_WEAPON_IDS]);

    // Later write MUST keep both backupV1 and backupV2 in the format-3 file envelope!
    await storage.commitHangarMutation((cur) => ({ ...cur, salvage: 325 }));
    const env = mock.envelope();
    expect(env.formatVersion).toBe(FILE_STORE_FORMAT_VERSION_V3);
    expect(env.backupV1).toEqual(v1Backup);
    expect(env.backupV2).toEqual(v2);
    expect(env.checkpoint).toBeNull();
    expect((env.squadron as SquadronSaveV3).salvage).toBe(325);
    storage.close();
  });

  it('upgrades format-2 file carrying V1 save + V1 checkpoint -> format-3 cleanly', async () => {
    const mock = new MockFileStore();
    const v1 = rawV1Record();
    mock.primary = JSON.stringify({
      formatVersion: 2,
      squadron: v1,
      checkpoint: rawLegacyCheckpoint(1, 'tauri_v1_cp'),
      backupV1: null,
    });

    const storage = await createStorageAdapterV3({ tauriBridge: mock.bridge });
    expect(storage.isDurable).toBe(true);
    const loaded = await storage.loadSquadron();
    expect(loaded!.schemaVersion).toBe(3);
    expect(loaded!.settings).toEqual(CUSTOM_SETTINGS);
    expect(mock.envelope().backupV1).toEqual(v1);
    expect(mock.envelope().checkpoint).toBeNull();
    storage.close();
  });

  it('rolls back failed format-2->format-3 atomic write & retries idempotently on reopen', async () => {
    const mock = new MockFileStore();
    const original = JSON.stringify({
      formatVersion: 2,
      squadron: rawV2Record(),
      checkpoint: rawLegacyCheckpoint(2, 'cp_retry'),
      backupV1: null,
    });
    mock.primary = original;
    mock.failNextWrite = true;

    const fallback = await createStorageAdapterV3({ tauriBridge: mock.bridge });
    expect(fallback.isDurable).toBe(false);
    expect(fallback.durabilityWarning).toBe(FILE_STORE_UPGRADE_FALLBACK_WARNING);
    expect(mock.primary).toBe(original); // disk untouched!
    fallback.close();

    // Reopen now succeeds cleanly.
    const recovered = await createStorageAdapterV3({ tauriBridge: mock.bridge });
    expect(recovered.isDurable).toBe(true);
    expect((await recovered.loadSquadron())!.settings).toEqual(CUSTOM_SETTINGS);
    expect(mock.envelope().formatVersion).toBe(3);
    recovered.close();
  });

  it('rejects unrecognized/future schemaVersion in file store without touching disk or deleting checkpoint', async () => {
    const mock = new MockFileStore();
    const futureDoc = JSON.stringify({
      formatVersion: 3,
      squadron: { schemaVersion: 4, salvage: 999 },
      checkpoint: { schemaVersion: 3, runId: 'future_run' },
      backupV1: null,
      backupV2: null,
    });
    mock.primary = futureDoc;

    const storage = await createStorageAdapterV3({ tauriBridge: mock.bridge });
    expect(storage.isDurable).toBe(false);
    expect(storage.durabilityWarning).toBe(FILE_STORE_CORRUPT_WARNING);
    expect(mock.primary).toBe(futureDoc);
    expect(mock.writeCount).toBe(0);
    storage.close();
  });

  it('importAndPersistSave handles raw & export-enveloped V1/V2/V3 and ignores invalid/future imports without deleting checkpoint', async () => {
    const mock = new MockFileStore();
    const storage = await TauriFileStorageV3.open(mock.bridge);
    const save = createDefaultSquadronSaveV3();
    await storage.saveSquadron(save);
    const cp = makeCheckpointV3('active_run', 1, { ...EMPTY_REWARDS, salvage: 100 });
    await storage.commitSectorCheckpoint({ kind: 'checkpoint', checkpoint: cp, squadron: save });

    // Future schema import returns null and does NOT delete active checkpoint!
    expect(await storage.importAndPersistSave(JSON.stringify({ schemaVersion: 4, salvage: 999 }))).toBeNull();
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).not.toBeNull();

    // Valid V3 export import replaces save and atomically retires active checkpoint.
    const exported = exportSaveJsonV3({ ...createDefaultSquadronSaveV3(CUSTOM_SETTINGS), salvage: 888 });
    const imported = await storage.importAndPersistSave(exported);
    expect(imported).not.toBeNull();
    expect(imported!.salvage).toBe(888);
    expect(imported!.settings).toEqual(CUSTOM_SETTINGS);
    expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();
    storage.close();
  });
});

describe.each(['indexeddb', 'tauri'] as const)(
  'StorageAdapterV3 transactional invariants (%s backend)',
  (backend) => {
    let storage: StorageAdapterV3;
    let mockFile: MockFileStore | null = null;

    beforeEach(async () => {
      await deleteDb();
      if (backend === 'indexeddb') {
        storage = await createStorageAdapterV3({ tauriBridge: null });
      } else {
        mockFile = new MockFileStore();
        storage = await createStorageAdapterV3({ tauriBridge: mockFile.bridge });
      }
    });

    afterEach(async () => {
      storage.close();
      await deleteDb();
    });

    it('enforces ownerRunId conflict arbitration, 64-entry settledRunIds dedupe, and Hangar read-modify-write', async () => {
      const base = createDefaultSquadronSaveV3();
      await storage.saveSquadron(base);

      // Run A writes sector 1 checkpoint.
      const cpA = makeCheckpointV3('run_A', 1, { ...EMPTY_REWARDS, salvage: 150 });
      const resA = await storage.commitSectorCheckpoint({ kind: 'checkpoint', checkpoint: cpA, squadron: base });
      expect(resA.ok).toBe(true);
      if (resA.ok) expect(resA.squadron.salvage).toBe(150);

      // Foreign Run B is rejected with explicit conflict without touching Run A's checkpoint!
      const cpB = makeCheckpointV3('run_B', 1, { ...EMPTY_REWARDS, salvage: 999 });
      const resB = await storage.commitSectorCheckpoint({ kind: 'checkpoint', checkpoint: cpB, squadron: base });
      expect(resB.ok).toBe(false);
      if (!resB.ok) {
        expect(resB.conflict).toBe('foreign_checkpoint_owner');
        expect(resB.ownerRunId).toBe('run_A');
      }
      expect((await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH))?.ownerRunId).toBe('run_A');

      // Transactional Hangar mutation buys Mirror Graze Siphon Array (150 Salvage -> 0).
      const buy = await storage.commitHangarMutation((cur) => {
        if (cur.salvage < 150) return null;
        return {
          ...cur,
          salvage: cur.salvage - 150,
          mirrorRanks: { ...cur.mirrorRanks, mirror_graze_collector: 1 },
        };
      });
      expect(buy.ok).toBe(true);
      expect(buy.squadron.salvage).toBe(0);
      expect(buy.squadron.mirrorRanks.mirror_graze_collector).toBe(1);

      // Refused mutation returns ok: false without modifying storage.
      const refused = await storage.commitHangarMutation(() => null);
      expect(refused.ok).toBe(false);
      expect(refused.squadron.salvage).toBe(0);

      // Settle Run A (total 220 -> delta 70 Salvage) & verify repeat settlement is strict no-op.
      const settled1 = await storage.commitSortieSettlement({
        kind: 'settlement',
        runId: 'run_A',
        outcome: 'victory',
        rewards: { ...EMPTY_REWARDS, salvage: 220 },
        squadron: buy.squadron,
        deleteCheckpointRunId: 'run_A',
      });
      expect(settled1.salvage).toBe(70);
      expect(settled1.settledRunIds).toContain('run_A');
      expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toBeNull();

      const settled2 = await storage.commitSortieSettlement({
        kind: 'settlement',
        runId: 'run_A',
        outcome: 'victory',
        rewards: { ...EMPTY_REWARDS, salvage: 999 },
        squadron: settled1,
        deleteCheckpointRunId: 'run_A',
      });
      expect(settled2.salvage).toBe(70);

      // 64-entry dedupe cap trims oldest entries cleanly.
      let cur = settled2;
      for (let i = 0; i < MAX_SETTLED_RUN_IDS + 5; i++) {
        cur = await storage.commitSortieSettlement({
          kind: 'settlement',
          runId: `cap_run_${i}`,
          outcome: 'victory',
          rewards: EMPTY_REWARDS,
          squadron: cur,
          deleteCheckpointRunId: null,
        });
      }
      expect(cur.settledRunIds).toHaveLength(MAX_SETTLED_RUN_IDS);
      expect(cur.settledRunIds[cur.settledRunIds.length - 1]).toBe(`cap_run_${MAX_SETTLED_RUN_IDS + 4}`);
    });

    it('diffs first-completion Contract bounties strictly against stored completedIds inside commit tx', async () => {
      const start = {
        ...createDefaultSquadronSaveV3(),
        contracts: { armedId: 'contract_ghost_flight', completedIds: [] as string[] },
      };
      await storage.saveSquadron(start);

      // First completion pays +400 bounty Salvage + unlocks livery_graphite + clears armedId.
      const first = await storage.commitSortieSettlement({
        kind: 'settlement',
        runId: 'contract_run_1',
        outcome: 'victory',
        rewards: { ...EMPTY_REWARDS, salvage: 100, completedContractIds: ['contract_ghost_flight'] },
        squadron: start,
        deleteCheckpointRunId: null,
      });
      expect(first.salvage).toBe(500); // 100 sortie + 400 first-completion bounty
      expect(first.unlockedLiveries).toContain('livery_graphite');
      expect(first.contracts.armedId).toBeNull();
      expect(first.contracts.completedIds).toEqual(['contract_ghost_flight']);

      // Second run claiming the same contract (even with stale caller snapshot) pays 0 bounty!
      const second = await storage.commitSortieSettlement({
        kind: 'settlement',
        runId: 'contract_run_2',
        outcome: 'victory',
        rewards: { ...EMPTY_REWARDS, salvage: 100, completedContractIds: ['contract_ghost_flight'] },
        squadron: start, // stale caller snapshot with empty completedIds!
        deleteCheckpointRunId: null,
      });
      expect(second.salvage).toBe(600); // +100 sortie ONLY, +0 duplicate bounty!
    });

    it('guarantees Boss Practice produces 100% zero save diff and leaves active campaign checkpoint untouched', async () => {
      const base = { ...createDefaultSquadronSaveV3(), salvage: 333 };
      await storage.saveSquadron(base);

      // Active Campaign checkpoint exists.
      const campaignCp = makeCheckpointV3('campaign_run_1', 1, { ...EMPTY_REWARDS, salvage: 50 });
      const cpRes = await storage.commitSectorCheckpoint({ kind: 'checkpoint', checkpoint: campaignCp, squadron: base });
      expect(cpRes.ok).toBe(true);
      const beforePractice = (await storage.loadSquadron())!;
      const beforeCp = (await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH))!;
      expect(beforePractice.salvage).toBe(383);

      // Boss Practice checkpoint attempt & settlement (rewardsEnabled: false).
      const practiceCp = makeCheckpointV3(
        'practice_run_1',
        1,
        { ...EMPTY_REWARDS, salvage: 999, clearedBossIds: ['boss_s6_otakebi'] },
        { rules: { ...DEFAULT_RUN_RULES, kind: 'boss_practice', rewardsEnabled: false, maxWeaponLevel: 6 } },
      );
      const pCpRes = await storage.commitSectorCheckpoint({
        kind: 'checkpoint',
        checkpoint: practiceCp,
        squadron: beforePractice,
      });
      expect(pCpRes.ok).toBe(true);
      if (pCpRes.ok) expect(pCpRes.paid).toBe(false);

      const afterPracticeSettle = await storage.commitSortieSettlement({
        kind: 'settlement',
        runId: 'practice_run_1',
        outcome: 'victory',
        rewardsEnabled: false,
        rewards: { ...EMPTY_REWARDS, salvage: 999, clearedBossIds: ['boss_s6_otakebi'], completedContractIds: ['contract_ghost_flight'] },
        squadron: { ...beforePractice, salvage: 9999 },
        deleteCheckpointRunId: 'campaign_run_1', // even a misdirected delete id must not touch campaign cp!
      });

      expect(afterPracticeSettle).toEqual(beforePractice);
      expect(await storage.loadSquadron()).toEqual(beforePractice);
      expect(await storage.loadCheckpoint(SIM_SCHEMA, CONTENT_HASH)).toEqual(beforeCp);
    });

    it('migrates legacy V3 mirror_dual_hardpoint rank -> mirror_graze_collector & forces secondaryWeaponId: null', () => {
      const legacyV3 = {
        ...createDefaultSquadronSaveV3(),
        mirrorRanks: {
          mirror_dual_hardpoint: 1,
          mirror_rerolls: 2,
        },
        p1Loadout: { airframeId: 'chassis_balanced', primaryWeaponId: 'wpn_beam', secondaryWeaponId: 'wpn_rail' },
      };
      const normalized = normalizeSquadronSaveV3(legacyV3)!;
      expect(normalized.mirrorRanks.mirror_graze_collector).toBe(1);
      expect(normalized.mirrorRanks.mirror_rerolls).toBe(2);
      expect(normalized.p1Loadout).toEqual({
        airframeId: 'chassis_balanced',
        primaryWeaponId: 'wpn_beam',
        secondaryWeaponId: null,
      });

      // If mirror_graze_collector is explicitly present (even 0), do not overwrite it from legacy key.
      const explicitV3 = {
        ...createDefaultSquadronSaveV3(),
        mirrorRanks: {
          mirror_dual_hardpoint: 1,
          mirror_graze_collector: 0,
        },
      };
      expect(normalizeSquadronSaveV3(explicitV3)!.mirrorRanks.mirror_graze_collector).toBe(0);
    });

    it('v0.5 lossless V3 JSON migration: wpn_rail -> wpn_flamer, prototype-key rejection, WRITER_BUILD_V3 = 0.5.0, and simSchemaVersion 4 -> 5 checkpoint retirement', async () => {
      expect(WRITER_BUILD_V3).toBe('0.5.0');
      expect(migrateLegacyWeaponId('wpn_rail')).toBe('wpn_flamer');
      expect(migrateLegacyWeaponId('toString')).toBeNull();
      expect(migrateLegacyWeaponId('constructor')).toBeNull();

      // Real serialized v0.4 V3 save JSON containing wpn_rail in loadouts & unlockedWeapons.
      const serializedV04V3 = JSON.stringify({
        format: 'fire_sharker_save',
        schemaVersion: 3,
        exportedAtIso: '2026-04-01T00:00:00.000Z',
        save: {
          ...createDefaultSquadronSaveV3(),
          writerBuild: '0.4.0',
          salvage: 880,
          unlockedWeapons: ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_rail'],
          p1Loadout: { airframeId: 'chassis_balanced', primaryWeaponId: 'wpn_rail', secondaryWeaponId: null },
          p2Loadout: { airframeId: 'chassis_balanced', primaryWeaponId: 'toString', secondaryWeaponId: 'constructor' },
        },
      });

      const imported = importSaveJsonV3(serializedV04V3)!;
      expect(imported).not.toBeNull();
      expect(imported.schemaVersion).toBe(3);
      expect(imported.salvage).toBe(880);
      expect(imported.p1Loadout.primaryWeaponId).toBe('wpn_flamer');
      expect(imported.p1Loadout.secondaryWeaponId).toBeNull();
      expect(imported.p2Loadout.primaryWeaponId).toBe('wpn_spread');
      expect(imported.p2Loadout.secondaryWeaponId).toBeNull();
      expect(imported.unlockedWeapons).toContain('wpn_flamer');
      expect(imported.unlockedWeapons).not.toContain('wpn_rail' as never);

      // Persist V3 save + a v0.4 (simSchemaVersion: 4) checkpoint, then load expecting v0.5 (simSchemaVersion: 5).
      await storage.saveSquadron(imported);
      const mutated = await storage.commitHangarMutation((cur) => ({ ...cur, salvage: cur.salvage + 20 }));
      expect(mutated.ok).toBe(true);
      const saved = (await storage.loadSquadron())!;
      expect(saved.writerBuild).toBe('0.5.0');
      expect(saved.salvage).toBe(900);

      const cpV4 = makeCheckpointV3('v04_run_retire', 1, EMPTY_REWARDS);
      expect(cpV4.simSchemaVersion).toBe(4);
      const commitRes = await storage.commitSectorCheckpoint({
        kind: 'checkpoint',
        checkpoint: cpV4,
        squadron: saved,
      });
      expect(commitRes.ok).toBe(true);

      // Expecting simSchemaVersion = 5 retires the stale simSchemaVersion = 4 checkpoint while preserving squadron save.
      const loadedCp = await storage.loadCheckpoint(5, CONTENT_HASH);
      expect(loadedCp).toBeNull();
      const afterRetire = (await storage.loadSquadron())!;
      expect(afterRetire.salvage).toBe(900);
      expect(afterRetire.p1Loadout.primaryWeaponId).toBe('wpn_flamer');
    });
  },
);
