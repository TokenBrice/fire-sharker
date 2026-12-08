import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MIRROR_NODE_ORDER, createDefaultMirrorRanks } from '../../src/content/mirror';
import { CONTENT_HASH } from '../../src/content/registry';
import type { UserSettingsSave } from '../../src/content/saveTypes';
import { V04_STARTER_WEAPON_IDS } from '../../src/content/unlockRules';
import { SIM_SCHEMA_VERSION } from '../../src/sim/constants';
import {
  FILE_STORE_CORRUPT_WARNING,
  FILE_STORE_FORMAT_VERSION,
  FILE_STORE_FORMAT_VERSION_V3,
  RETIRED_LEGACY_CHECKPOINT_NOTICE_V3,
  RUN_CHECKPOINT_KEY,
  SQUADRON_BACKUP_V1_KEY,
  SQUADRON_BACKUP_V2_KEY,
  SQUADRON_SAVE_KEY,
  STORAGE_DB_NAME,
  STORAGE_DB_VERSION_V3,
  STORE_NAME,
  TauriFileStorage,
  TauriFileStorageV3,
  UPGRADE_FALLBACK_WARNING,
  WRITER_BUILD_V3,
  createDefaultSquadronSave,
  createDefaultSquadronSaveV3,
  createStorageAdapterV3,
  exportSaveJsonV3,
  importSaveJson,
  importSaveJsonV3,
  migrateCheckpoint,
  migrateCheckpointV3,
  migrateSquadronSave,
  normalizeSquadronSaveV3,
  upgradeRecordToV3,
} from '../../src/platform/storage';
import { TauriStoreCommands, type TauriCoreBridge } from '../../src/platform/tauriBridge';
import {
  CHECKPOINT_RUN_IDS,
  FIXTURE_CONTENT_HASH,
  FIXTURE_TIMESTAMPS,
  LEGACY_SIM_SCHEMA_V04,
  TRUNCATED_V2_SAVE_JSON,
  TRUNCATED_V3_ENVELOPE_JSON,
  TRUNCATED_V3_SAVE_JSON,
  buildCorruptV3Save,
  buildCustomSettings,
  buildFutureV5IdbRecords,
  buildFutureV5Save,
  buildFutureV5TauriEnvelope,
  buildPartialV2Save,
  buildTauriFileStoreV2Envelope,
  buildTauriFileStoreV3Envelope,
  buildV1IdbRecords,
  buildV1RunCheckpoint,
  buildV1SquadronSave,
  buildV2IdbRecords,
  buildV2RunCheckpoint,
  buildV2SquadronSave,
  buildV3IdbRecords,
  buildV3RunCheckpoint,
  buildV3SquadronSave,
  buildLegacyV04V3SquadronSave,
  serializeTauriEnvelope,
  type IdbRecordSet,
} from './fixtures/v07';

/** HEAD's running build: a V3 checkpoint seeded with these values is live / resumable. */
const LIVE = { simSchemaVersion: SIM_SCHEMA_VERSION, contentHash: CONTENT_HASH } as const;
/** v0.4-era values: HEAD must retire such checkpoints without paying them. */
const STALE = { simSchemaVersion: LEGACY_SIM_SCHEMA_V04, contentHash: FIXTURE_CONTENT_HASH } as const;

/* ------------------------------------------------------------------ */
/* IndexedDB seeding helpers (same shape as storageV3.test.ts)         */
/* ------------------------------------------------------------------ */

async function deleteDb(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(STORAGE_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

async function seedIndexedDb(set: IdbRecordSet): Promise<void> {
  await deleteDb();
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(STORAGE_DB_NAME, set.idbVersion);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) req.result.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const [key, value] of Object.entries(set.records)) store.put(value, key);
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
      const req = store.get(key);
      req.onsuccess = () => {
        if (req.result !== undefined) records[key] = req.result;
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const ver = db.version;
  db.close();
  return { version: ver, records };
}

/* ------------------------------------------------------------------ */
/* Desktop file store bridge mock                                      */
/* ------------------------------------------------------------------ */

class MockFileStore {
  primary: string | null = null;
  writeCount = 0;

  readonly bridge: TauriCoreBridge = {
    invoke: async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
      if (cmd === TauriStoreCommands.read) return this.primary as T;
      if (cmd === TauriStoreCommands.writeAtomic) {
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

/* ------------------------------------------------------------------ */
/* Fixture integrity                                                   */
/* ------------------------------------------------------------------ */

describe('v07 legacy fixtures — deterministic, JSON-clean, schema-authentic', () => {
  const builders = {
    v1Save: buildV1SquadronSave,
    v2Save: buildV2SquadronSave,
    v3Save: buildV3SquadronSave,
    legacyV04V3Save: buildLegacyV04V3SquadronSave,
    v1Checkpoint: () => buildV1RunCheckpoint(STALE),
    v2Checkpoint: () => buildV2RunCheckpoint(STALE),
    v3Checkpoint: () => buildV3RunCheckpoint(LIVE),
    v1IdbRecords: () => buildV1IdbRecords(STALE),
    v2IdbRecords: () => buildV2IdbRecords(STALE),
    v3IdbRecords: () => buildV3IdbRecords(LIVE),
    tauriV2Envelope: buildTauriFileStoreV2Envelope,
    tauriV3Envelope: buildTauriFileStoreV3Envelope,
    partialV2Save: buildPartialV2Save,
    corruptV3Save: buildCorruptV3Save,
    futureV5Save: buildFutureV5Save,
    futureV5IdbRecords: buildFutureV5IdbRecords,
    futureV5TauriEnvelope: buildFutureV5TauriEnvelope,
  };

  it.each(Object.entries(builders))('%s is deterministic and survives JSON / structuredClone round-trips', (_name, build) => {
    const first = build();
    expect(build()).toEqual(first);
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
    expect(structuredClone(first)).toEqual(first);
  });

  it('keeps the legacy wpn_rail reference exactly where pre-v0.5 builds persisted it', () => {
    const v1 = buildV1SquadronSave();
    expect(v1.schemaVersion).toBe(1);
    expect(v1).not.toHaveProperty('writerBuild');
    expect(v1.unlockedWeapons).toContain('wpn_rail');
    expect(v1.p1Loadout.primaryWeaponId).toBe('wpn_rail');
    expect(v1.p2Loadout.secondaryWeaponId).toBe('wpn_rail');
    expect(v1.loadoutPresets.every((preset) => !('id' in preset))).toBe(true);

    const v2 = buildV2SquadronSave();
    expect(v2.schemaVersion).toBe(2);
    expect(v2.writerBuild).toBe('0.4.0');
    expect(v2.unlockedWeapons).toContain('wpn_rail');
    expect(v2.p1Loadout.primaryWeaponId).toBe('wpn_rail');
    expect(v2.weaponMastery.wpn_rail).toEqual({
      xp: 1_200,
      unlockedNodeIds: ['mastery_rail_n1', 'mastery_rail_n2', 'mastery_rail_n3', 'mastery_rail_n4', 'mastery_rail_n5'],
    });

    const v3 = buildV3SquadronSave();
    expect(v3.schemaVersion).toBe(3);
    expect(v3.writerBuild).toBe(WRITER_BUILD_V3);
    expect(JSON.stringify(v3)).not.toContain('wpn_rail');
    expect(Object.keys(v3.mirrorRanks).sort()).toEqual([...MIRROR_NODE_ORDER].sort());
    expect(v3.p2Loadout).toEqual({ airframeId: 'chassis_gunship', primaryWeaponId: 'wpn_beam', secondaryWeaponId: null });
  });

  it('customizes all 14 user settings away from the persisted defaults', () => {
    const defaults = createDefaultSquadronSave().settings;
    const custom = buildCustomSettings();
    const keys = Object.keys(custom).sort();
    expect(keys).toEqual(Object.keys(defaults).sort());
    expect(keys).toHaveLength(14);
    for (const key of keys) {
      expect(custom[key as keyof UserSettingsSave], key).not.toEqual(defaults[key as keyof UserSettingsSave]);
    }
  });

  it('is coupled to HEAD sim schema 5 so the live/stale checkpoint distinction is real', () => {
    expect(SIM_SCHEMA_VERSION).toBe(5);
    expect(LEGACY_SIM_SCHEMA_V04).toBeLessThan(SIM_SCHEMA_VERSION);
  });
});

/* ------------------------------------------------------------------ */
/* V1 → V2 → V3                                                        */
/* ------------------------------------------------------------------ */

describe('V1 (v0.1–v0.3) save — migrates into V2 and V3 on HEAD', () => {
  it('migrateSquadronSave: lossless V1 → V2 with grandfathering, legacy airframe auto-unlocks and wpn_rail → wpn_flamer', () => {
    const raw = buildV1SquadronSave();
    const migrated = migrateSquadronSave(raw);
    expect(migrated).not.toBeNull();
    const save = migrated!;
    expect(save.schemaVersion).toBe(2);
    expect(save.updatedAtIso).toBe(raw.updatedAtIso);
    expect(save.salvage).toBe(1_250);
    expect(save.squadronXp).toBe(620);
    expect(save.squadronRank).toBe(3);
    expect(save.techTier).toBe(2);
    expect(save.blueprintFragments).toBe(14);
    expect(save.blueprintFragmentProgress).toEqual(raw.blueprintFragmentProgress);
    expect(save.unlockedBlueprints).toEqual(raw.unlockedBlueprints);
    expect(save.unlockedAirframes).toEqual(['chassis_balanced', 'chassis_interceptor', 'chassis_phantom']);
    expect(save.secondaryHardpointUnlocked).toBe(true);
    expect(save.unlockedWeapons).toEqual(['wpn_spread', 'wpn_flame', 'wpn_flamer', 'wpn_beam', 'wpn_seeker']);
    expect(save.unlockedEvolutions).toEqual(['evol_spread_buckshot']);
    expect(save.unlockedModules).toEqual({
      mod_shield_graze_siphon: ['standard', 'military'],
      mod_avio_afterburner: ['standard'],
    });
    expect(save.unlockedActCiphers).toBe(1);
    expect(save.unlockedBossPractice).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress']);
    expect(save.clearedBossIds).toEqual(raw.clearedBossIds);
    expect(save.reachedBossIds).toEqual(raw.reachedBossIds);
    expect(save.reachXpPaidBossIds).toEqual(raw.reachedBossIds);
    expect(save.settledRunIds).toEqual(['v1-run-001', 'v1-run-002']);
    expect(save.p1Loadout).toEqual({ ...raw.p1Loadout, primaryWeaponId: 'wpn_flamer' });
    expect(save.p2Loadout).toEqual({ ...raw.p2Loadout, secondaryWeaponId: 'wpn_flamer' });
    expect(save.coopModeEnabled).toBe(true);
    expect(save.loadoutPresets).toEqual([
      { id: 'preset_1', name: 'PRESET 1', loadout: { ...raw.loadoutPresets[0]!, secondaryWeaponId: 'wpn_flamer' } },
      { id: 'preset_2', name: 'PRESET 2', loadout: raw.loadoutPresets[1] },
    ]);
    expect(save.weaponMastery).toEqual(createDefaultSquadronSave().weaponMastery);
    expect(save.unlockedLiveries).toEqual(['livery_crimson', 'livery_amber']);
    expect(save.equippedLiveries).toEqual(['livery_crimson', 'livery_amber']);
    expect(save.contracts).toEqual({ armedId: null, completedIds: [] });
    expect(save.bestSectorTicks).toEqual({ sec_1_emerald_foothills: 9_500 });
    expect(save.bestCampaignTicks).toBeNull();
    expect(save.threatRankUnlocked).toBe(false);
    expect(save.maxThreatCleared).toBe(0);
    expect(save.settings).toEqual(buildCustomSettings());
    expect(save.stats).toEqual(raw.stats);
  });

  it('upgradeRecordToV3: clean V3 reset with settings & coop flag preserved and the raw V1 record backed up', () => {
    const raw = buildV1SquadronSave();
    const res = upgradeRecordToV3(raw);
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.upgradedFrom).toBe(1);
    expect(res.backupV1).toEqual(raw);
    expect(res.backupV2).toBeNull();
    expect(res.save.schemaVersion).toBe(3);
    expect(res.save.salvage).toBe(0);
    expect(res.save.mirrorRanks).toEqual(createDefaultMirrorRanks());
    expect(res.save.unlockedAirframes).toEqual(['chassis_balanced']);
    expect(res.save.unlockedWeapons).toEqual([...V04_STARTER_WEAPON_IDS]);
    expect(res.save.settledRunIds).toEqual([]);
    expect(res.save.clearedBossIds).toEqual([]);
    expect(res.save.reachedBossIds).toEqual([]);
    expect(res.save.contracts).toEqual({ armedId: null, completedIds: [] });
    expect(res.save.coopModeEnabled).toBe(true);
    expect(res.save.settings).toEqual(buildCustomSettings());
    expect(res.save.stats).toEqual(createDefaultSquadronSaveV3().stats);
  });

  it('imports raw and export-enveloped V1 JSON through both HEAD importers', () => {
    const raw = buildV1SquadronSave();
    const asV2 = importSaveJson(JSON.stringify(raw));
    expect(asV2?.schemaVersion).toBe(2);
    expect(asV2?.p1Loadout.primaryWeaponId).toBe('wpn_flamer');
    expect(asV2?.settings).toEqual(buildCustomSettings());

    const envelope = JSON.stringify({
      format: 'fire_sharker_save',
      schemaVersion: 1,
      exportedAtIso: '2026-01-16T00:00:00.000Z',
      save: raw,
    });
    expect(importSaveJsonV3(envelope)).toMatchObject({ schemaVersion: 3, settings: buildCustomSettings() });
    expect(upgradeRecordToV3(JSON.parse(envelope))).toMatchObject({ status: 'ok', upgradedFrom: 1, backupV1: raw });
  });
});

/* ------------------------------------------------------------------ */
/* V2                                                                  */
/* ------------------------------------------------------------------ */

describe('V2 (v0.4) save — lossless re-normalization, mastery merge and clean V3 reset', () => {
  it('migrateSquadronSave: identity except wpn_rail → wpn_flamer and the dual-key mastery Math.max merge', () => {
    const raw = buildV2SquadronSave();
    const migrated = migrateSquadronSave(raw);
    expect(migrated).toEqual({
      ...raw,
      unlockedWeapons: ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'],
      p1Loadout: { ...raw.p1Loadout, primaryWeaponId: 'wpn_flamer' },
      weaponMastery: {
        wpn_spread: raw.weaponMastery.wpn_spread,
        wpn_flame: raw.weaponMastery.wpn_flame,
        wpn_beam: raw.weaponMastery.wpn_beam,
        wpn_seeker: raw.weaponMastery.wpn_seeker,
        wpn_flamer: {
          xp: 1_200,
          unlockedNodeIds: [
            'mastery_flamer_n1',
            'mastery_flamer_n2',
            'mastery_flamer_n3',
            'mastery_flamer_n4',
            'mastery_flamer_n5',
          ],
        },
      },
    });
    expect(Object.hasOwn(migrated!.weaponMastery, 'wpn_rail')).toBe(false);
  });

  it('upgradeRecordToV3: clean V3 reset with settings & coop flag preserved and the raw V2 record archived as backupV2', () => {
    const raw = buildV2SquadronSave();
    const res = upgradeRecordToV3(raw);
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.upgradedFrom).toBe(2);
    expect(res.backupV1).toBeNull();
    expect(res.backupV2).toEqual(raw);
    // The reset stamps `updatedAtIso = nowIso()`; every other field is the pristine V3 default.
    expect(res.save).toEqual({
      ...createDefaultSquadronSaveV3(buildCustomSettings()),
      updatedAtIso: res.save.updatedAtIso,
      coopModeEnabled: true,
    });

    const enveloped = upgradeRecordToV3({ format: 'fire_sharker_save', schemaVersion: 2, save: raw });
    if (enveloped.status !== 'ok') throw new Error('enveloped V2 upgrade failed');
    expect(enveloped).toEqual({ ...res, save: { ...res.save, updatedAtIso: enveloped.save.updatedAtIso } });

    const imported = importSaveJsonV3(JSON.stringify(raw));
    expect(imported).not.toBeNull();
    if (imported === null) return;
    expect(imported).toEqual({ ...res.save, updatedAtIso: imported.updatedAtIso });
    expect(importSaveJson(JSON.stringify(raw))).toEqual(migrateSquadronSave(raw));
  });
});

/* ------------------------------------------------------------------ */
/* V3                                                                  */
/* ------------------------------------------------------------------ */

describe('V3 (v0.5) save — round-trips cleanly; v0.4 V3 records migrate losslessly', () => {
  it('normalizeSquadronSaveV3, upgradeRecordToV3 and import/export are identity on a v0.5 record', () => {
    const raw = buildV3SquadronSave();
    expect(normalizeSquadronSaveV3(raw)).toEqual(raw);
    expect(upgradeRecordToV3(raw)).toEqual({ status: 'ok', save: raw, upgradedFrom: null, backupV1: null, backupV2: null });
    expect(importSaveJsonV3(exportSaveJsonV3(raw))).toEqual(raw);
    expect(importSaveJsonV3(JSON.stringify(raw))).toEqual(raw);
    expect(importSaveJsonV3(JSON.stringify({ format: 'fire_sharker_save', schemaVersion: 3, save: raw }))).toEqual(raw);
  });

  it('normalizes a v0.4 V3 record: wpn_rail → wpn_flamer, secondary forced null, mirror_dual_hardpoint folded', () => {
    const raw = buildLegacyV04V3SquadronSave();
    const normalized = normalizeSquadronSaveV3(raw);
    expect(normalized).toEqual({
      ...buildV3SquadronSave(),
      updatedAtIso: raw.updatedAtIso,
      // `writerBuild` is only stamped by the next Hangar write; a read keeps what was stored.
      writerBuild: '0.4.0',
      mirrorRanks: { ...createDefaultMirrorRanks(), mirror_graze_collector: 1, mirror_rerolls: 2 },
      unlockedWeapons: ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'],
      p1Loadout: { airframeId: 'chassis_interceptor', primaryWeaponId: 'wpn_flamer', secondaryWeaponId: null },
      p2Loadout: { airframeId: 'chassis_gunship', primaryWeaponId: 'wpn_beam', secondaryWeaponId: null },
    });
    expect(Object.hasOwn(normalized!.mirrorRanks, 'mirror_dual_hardpoint')).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* run_checkpoint fixtures                                             */
/* ------------------------------------------------------------------ */

describe('run_checkpoint fixtures — V3 live on HEAD, V1/V2 rejected by the V3 decoder, stale V3 retired', () => {
  it('a V3 checkpoint seeded with HEAD sim schema + content hash decodes as a live run (the record Wave 2A/3 must retire with notice)', () => {
    const cp = buildV3RunCheckpoint(LIVE);
    expect(cp.schemaVersion).toBe(3);
    expect(cp.simSchemaVersion).toBe(SIM_SCHEMA_VERSION);
    expect(cp.contentHash).toBe(CONTENT_HASH);
    expect(migrateCheckpointV3(cp, SIM_SCHEMA_VERSION, CONTENT_HASH)).toEqual(cp);
    expect(migrateCheckpoint(cp, SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
    expect(migrateCheckpointV3(buildV3RunCheckpoint(STALE), SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
  });

  it('the V2 fixture decodes through the V2 path with its legacy world snapshot migrated, and is rejected by the V3 decoder', () => {
    const cp = buildV2RunCheckpoint(LIVE);
    expect(migrateCheckpoint(cp, SIM_SCHEMA_VERSION, CONTENT_HASH)).toEqual({
      ...cp,
      worldSnapshot: {
        schemaVersion: SIM_SCHEMA_VERSION,
        tick: 31_000,
        players: [
          {
            loadout: { ...cp.p1LoadoutSnapshot, primaryWeaponId: 'wpn_flamer' },
            hammers: [
              { hammerId: 'ham1_flamer_hydra_sweep', weaponId: 'wpn_flamer', grantedAtTick: 120 },
              { hammerId: 'ham2_flamer_scorch_trail', weaponId: 'wpn_flamer', grantedAtTick: 3_300 },
            ],
          },
          { loadout: cp.p2LoadoutSnapshot, hammers: [] },
        ],
      },
    });
    expect(migrateCheckpointV3(cp, SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
  });

  it('the V1 fixture is rejected by both decoders', () => {
    const cp = buildV1RunCheckpoint(LIVE);
    expect(cp.schemaVersion).toBe(1);
    expect(cp).not.toHaveProperty('launchSpec');
    expect(migrateCheckpoint(cp, SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
    expect(migrateCheckpointV3(cp, SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Corrupted / truncated / partial / future                            */
/* ------------------------------------------------------------------ */

describe('corrupted / truncated / partial / future records', () => {
  it('truncated save JSON is rejected by every importer without throwing', () => {
    for (const json of [TRUNCATED_V2_SAVE_JSON, TRUNCATED_V3_SAVE_JSON]) {
      expect(() => JSON.parse(json)).toThrow();
      expect(importSaveJson(json)).toBeNull();
      expect(importSaveJsonV3(json)).toBeNull();
    }
  });

  it('a partial V2 record keeps what exists and defaults everything else', () => {
    const defaults = createDefaultSquadronSave();
    expect(migrateSquadronSave(buildPartialV2Save())).toMatchObject({
      schemaVersion: 2,
      salvage: 777,
      settledRunIds: ['partial-run-1'],
      unlockedWeapons: ['wpn_flamer', 'wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker'],
      p1Loadout: defaults.p1Loadout,
      settings: { ...defaults.settings, muted: true, screenShake: 'off' },
      stats: { ...defaults.stats, bestSector1Ticks: 4_321 },
      bestSectorTicks: { sec_1_emerald_foothills: 4_321 },
    });
  });

  it('a wrong-typed V3 record normalizes to defaults without throwing', () => {
    expect(normalizeSquadronSaveV3(buildCorruptV3Save())).toEqual({
      ...createDefaultSquadronSaveV3(),
      updatedAtIso: FIXTURE_TIMESTAMPS.v3UpdatedAtIso,
      // HEAD only string-filters the airframe roster (no registry check); non-strings are dropped.
      unlockedAirframes: ['chassis_balanced', 'not_a_chassis'],
      reachedBossIds: ['boss_s1_colossus'],
      unlockedBossPractice: ['boss_s1_colossus'],
      bestSectorTicks: { sec_2_azure_armada: 12_000 },
      p2Loadout: { airframeId: 'chassis_phantom', primaryWeaponId: 'wpn_flamer', secondaryWeaponId: null },
    });
  });

  it('a future schemaVersion 5 record is detected and refused by every HEAD entry point', () => {
    const future = buildFutureV5Save();
    expect(future.schemaVersion).toBe(5);
    expect(migrateSquadronSave(future)).toBeNull();
    expect(importSaveJson(JSON.stringify(future))).toBeNull();
    expect(importSaveJsonV3(JSON.stringify(future))).toBeNull();
    expect(upgradeRecordToV3(future)).toEqual({
      status: 'unsupported',
      reason: 'Squadron save schema version 5 is not supported',
    });
    expect(upgradeRecordToV3({ format: 'fire_sharker_save', save: future })).toEqual({
      status: 'unsupported',
      reason: 'Squadron save schema version 5 is not supported',
    });
  });
});

/* ------------------------------------------------------------------ */
/* Tauri fileStore envelopes                                           */
/* ------------------------------------------------------------------ */

describe('Tauri fileStore envelopes — format 2 & format 3', () => {
  it('match the on-disk shape serializeFileStore / serializeFileStoreV3 write', () => {
    const v2 = buildTauriFileStoreV2Envelope();
    expect(v2.formatVersion).toBe(FILE_STORE_FORMAT_VERSION);
    expect(Object.keys(v2).sort()).toEqual(['backupV1', 'checkpoint', 'formatVersion', 'squadron']);
    expect(v2.squadron).toEqual(buildV2SquadronSave());
    expect(v2.backupV1).toEqual(buildV1SquadronSave());

    const v3 = buildTauriFileStoreV3Envelope();
    expect(v3.formatVersion).toBe(FILE_STORE_FORMAT_VERSION_V3);
    expect(Object.keys(v3).sort()).toEqual(['backupV1', 'backupV2', 'checkpoint', 'formatVersion', 'squadron']);
    expect(v3.squadron).toEqual(buildV3SquadronSave());
    expect(v3.backupV1).toEqual(buildV1SquadronSave());
    expect(v3.backupV2).toEqual(buildV2SquadronSave());
    expect(JSON.parse(serializeTauriEnvelope(v3))).toEqual(v3);
  });

  it('format-3 envelope with a live V3 checkpoint loads as-is (no rewrite) and the checkpoint is resumable', async () => {
    const mock = new MockFileStore();
    const cp = buildV3RunCheckpoint(LIVE);
    mock.primary = serializeTauriEnvelope(buildTauriFileStoreV3Envelope({ checkpoint: cp }));
    const storage = await TauriFileStorageV3.open(mock.bridge);
    try {
      expect(storage.isDurable).toBe(true);
      expect(storage.retiredCheckpointNotice).toBeNull();
      expect(await storage.loadSquadron()).toEqual(buildV3SquadronSave());
      expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toEqual(cp);
      expect(await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH)).toEqual(cp);
      expect(mock.writeCount).toBe(0);
      expect(mock.envelope()).toEqual(buildTauriFileStoreV3Envelope({ checkpoint: cp }));
    } finally {
      storage.close();
    }
  });

  it('format-3 envelope carrying a stale v0.4 checkpoint retires it and tombstones its run, leaving backups intact', async () => {
    const mock = new MockFileStore();
    mock.primary = serializeTauriEnvelope(buildTauriFileStoreV3Envelope());
    const storage = await TauriFileStorageV3.open(mock.bridge);
    try {
      expect(storage.retiredCheckpointNotice).toBeNull();
      expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toBeNull();
      expect(await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
    } finally {
      storage.close();
    }
    const after = mock.envelope();
    expect(after.formatVersion).toBe(FILE_STORE_FORMAT_VERSION_V3);
    expect(after.checkpoint).toBeNull();
    expect(after.backupV1).toEqual(buildV1SquadronSave());
    expect(after.backupV2).toEqual(buildV2SquadronSave());
    expect(after.squadron).toEqual({
      ...buildV3SquadronSave(),
      settledRunIds: [...buildV3SquadronSave().settledRunIds, CHECKPOINT_RUN_IDS.v3],
    });
  });

  it('format-2 envelope upgrades to format 3: V2 → V3 reset with settings, V1 backup kept, raw V2 archived, V2 checkpoint retired with notice', async () => {
    const mock = new MockFileStore();
    mock.primary = serializeTauriEnvelope(buildTauriFileStoreV2Envelope());
    const storage = await TauriFileStorageV3.open(mock.bridge);
    try {
      expect(storage.isDurable).toBe(true);
      expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V3);
      const loaded = await storage.loadSquadron();
      expect(loaded!.schemaVersion).toBe(3);
      expect(loaded!.salvage).toBe(0);
      expect(loaded!.coopModeEnabled).toBe(true);
      expect(loaded!.settings).toEqual(buildCustomSettings());
    } finally {
      storage.close();
    }
    const env = mock.envelope();
    expect(env.formatVersion).toBe(FILE_STORE_FORMAT_VERSION_V3);
    expect(env.backupV1).toEqual(buildV1SquadronSave());
    expect(env.backupV2).toEqual(buildV2SquadronSave());
    expect(env.checkpoint).toBeNull();
    expect(env.squadron).toMatchObject({ schemaVersion: 3, settings: buildCustomSettings() });
  });

  it('the legacy V1/V2 TauriFileStorage adapter still reads the format-2 envelope losslessly', async () => {
    const mock = new MockFileStore();
    mock.primary = serializeTauriEnvelope(buildTauriFileStoreV2Envelope());
    const storage = await TauriFileStorage.open(mock.bridge);
    try {
      expect(storage.isDurable).toBe(true);
      expect(storage.retiredCheckpointNotice).toBeNull();
      const loaded = await storage.loadSquadron();
      expect(loaded!.schemaVersion).toBe(2);
      expect(loaded!.salvage).toBe(4_321);
      expect(loaded!.p1Loadout.primaryWeaponId).toBe('wpn_flamer');
      expect(loaded!.weaponMastery.wpn_flamer.xp).toBe(1_200);
      expect(loaded!.settings).toEqual(buildCustomSettings());
      expect(await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
    } finally {
      storage.close();
    }
    const env = mock.envelope();
    expect(env.formatVersion).toBe(FILE_STORE_FORMAT_VERSION);
    expect(env.checkpoint).toBeNull();
  });

  it('a format-3 envelope from a newer build (schemaVersion 5) falls back to memory and leaves the file untouched', async () => {
    const mock = new MockFileStore();
    const doc = serializeTauriEnvelope(buildFutureV5TauriEnvelope());
    mock.primary = doc;
    const storage = await createStorageAdapterV3({ tauriBridge: mock.bridge });
    expect(storage.isDurable).toBe(false);
    expect(storage.durabilityWarning).toBe(FILE_STORE_CORRUPT_WARNING);
    expect(mock.primary).toBe(doc);
    expect(mock.writeCount).toBe(0);
    storage.close();
  });

  it('a truncated envelope is reported as corrupt without touching disk', async () => {
    const mock = new MockFileStore();
    mock.primary = TRUNCATED_V3_ENVELOPE_JSON;
    const storage = await createStorageAdapterV3({ tauriBridge: mock.bridge });
    expect(storage.isDurable).toBe(false);
    expect(storage.durabilityWarning).toBe(FILE_STORE_CORRUPT_WARNING);
    expect(mock.primary).toBe(TRUNCATED_V3_ENVELOPE_JSON);
    expect(mock.writeCount).toBe(0);
    storage.close();
  });
});

/* ------------------------------------------------------------------ */
/* IndexedDB golden seeds                                              */
/* ------------------------------------------------------------------ */

describe('IndexedDB golden seeds — DB v1 / v2 / v3 end-to-end on HEAD', () => {
  beforeEach(deleteDb);
  afterEach(deleteDb);

  it('DB v1 (V1 save + V1 checkpoint) → DB v3 with settings preserved, raw V1 backed up, checkpoint retired with notice', async () => {
    await seedIndexedDb(buildV1IdbRecords(STALE));
    const storage = await createStorageAdapterV3({ tauriBridge: null });
    try {
      expect(storage.isDurable).toBe(true);
      expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V3);
      const loaded = await storage.loadSquadron();
      expect(loaded!.schemaVersion).toBe(3);
      expect(loaded!.salvage).toBe(0);
      expect(loaded!.coopModeEnabled).toBe(true);
      expect(loaded!.settings).toEqual(buildCustomSettings());
      expect(await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
    } finally {
      storage.close();
    }
    const raw = await readRawIndexedDb(STORAGE_DB_VERSION_V3);
    expect(raw.version).toBe(3);
    expect(raw.records[SQUADRON_BACKUP_V1_KEY]).toEqual(buildV1SquadronSave());
    expect(raw.records[SQUADRON_SAVE_KEY]).toMatchObject({ schemaVersion: 3, settings: buildCustomSettings() });
    expect(raw.records).not.toHaveProperty(RUN_CHECKPOINT_KEY);
  });

  it('DB v2 (V2 save + backupV1 + V2 checkpoint) → DB v3 keeping backupV1 and archiving the raw V2 as backupV2', async () => {
    await seedIndexedDb(buildV2IdbRecords(STALE));
    const storage = await createStorageAdapterV3({ tauriBridge: null });
    try {
      expect(storage.isDurable).toBe(true);
      expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V3);
      const loaded = await storage.loadSquadron();
      expect(loaded!.schemaVersion).toBe(3);
      expect(loaded!.unlockedWeapons).toEqual([...V04_STARTER_WEAPON_IDS]);
      expect(loaded!.settings).toEqual(buildCustomSettings());
    } finally {
      storage.close();
    }
    const raw = await readRawIndexedDb(STORAGE_DB_VERSION_V3);
    expect(raw.version).toBe(3);
    expect(raw.records[SQUADRON_BACKUP_V1_KEY]).toEqual(buildV1SquadronSave());
    expect(raw.records[SQUADRON_BACKUP_V2_KEY]).toEqual(buildV2SquadronSave());
    expect(raw.records[SQUADRON_SAVE_KEY]).toMatchObject({ schemaVersion: 3, settings: buildCustomSettings() });
    expect(raw.records).not.toHaveProperty(RUN_CHECKPOINT_KEY);
  });

  it('DB v3 (V3 save + both backups + live V3 checkpoint) opens in place: nothing rewritten, checkpoint resumable', async () => {
    const set = buildV3IdbRecords(LIVE);
    await seedIndexedDb(set);
    const storage = await createStorageAdapterV3({ tauriBridge: null });
    try {
      expect(storage.isDurable).toBe(true);
      expect(storage.retiredCheckpointNotice).toBeNull();
      expect(await storage.loadSquadron()).toEqual(buildV3SquadronSave());
      expect(await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH)).toEqual(buildV3RunCheckpoint(LIVE));
    } finally {
      storage.close();
    }
    const raw = await readRawIndexedDb(STORAGE_DB_VERSION_V3);
    expect(raw.version).toBe(3);
    expect(raw.records).toEqual(set.records);
  });

  it('DB v2 carrying a schemaVersion 5 save aborts the upgrade in place and falls back to memory', async () => {
    const set = buildFutureV5IdbRecords();
    await seedIndexedDb(set);
    const storage = await createStorageAdapterV3({ tauriBridge: null });
    expect(storage.isDurable).toBe(false);
    expect(storage.durabilityWarning).toBe(UPGRADE_FALLBACK_WARNING);
    storage.close();
    const raw = await readRawIndexedDb(2);
    expect(raw.version).toBe(2);
    expect(raw.records).toEqual(set.records);
  });
});
