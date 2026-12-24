/**
 * Fire Sharker v0.7 — golden legacy persistence fixtures (`tests/platform/fixtures/v07/*`) validated
 * DIRECTLY against `src/platform/storageV4.ts` (IMPLEMENTATION_PLAN_V0.7 §3.3).
 *
 * Every V1 / V2 / V3 / Tauri / corrupt / future builder is checked through the pure V4 surfaces
 * (`extractProfileV4FromLegacy`, `decodeCheckpointV4`, `importProfileJsonV4`, `normalizeProfileV4`) and
 * end-to-end through the V4 adapters (`createStorageAdapterV4` over IndexedDB + the desktop file store).
 * ZERO imports of the legacy V1–V3 helpers in `src/platform/storage.ts`, so Wave 3.3 can contract that
 * module without touching this suite.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROFILE_SAVE_SCHEMA_VERSION, PROFILE_WRITER_BUILD, RETIRED_LEGACY_CHECKPOINT_NOTICE_V4 } from '../../src/content/saveTypes';
import type { ProfileSaveV4, UserSettingsSave, V4UpgradeNoticeKind } from '../../src/content/saveTypes';
import { V07_RUN_CHECKPOINT_SCHEMA_VERSION, V07_SIM_SCHEMA_VERSION } from '../../src/content/v07SimTypes';
import { CONTENT_HASH } from '../../src/content/registry';
import { SIM_SCHEMA_VERSION } from '../../src/sim/constants';
import {
  FILE_STORE_CORRUPT_WARNING_V4,
  FILE_STORE_FORMAT_VERSION_V4,
  LEGACY_SQUADRON_BACKUP_V1_KEY,
  LEGACY_SQUADRON_BACKUP_V2_KEY,
  LEGACY_SQUADRON_SAVE_KEY,
  PROFILE_DB_NAME,
  PROFILE_DB_VERSION,
  PROFILE_STORE_NAME,
  PROFILE_V4_KEY,
  RUN_CHECKPOINT_KEY,
  TauriFileStorageV4,
  UPGRADE_FALLBACK_WARNING_V4,
  createDefaultProfileV4,
  createDefaultSettingsV4,
  createDefaultThreatByPlane,
  createStorageAdapterV4,
  decodeCheckpointV4,
  exportProfileJsonV4,
  extractProfileV4FromLegacy,
  importProfileJsonV4,
  newerBuildWarningV4,
  normalizeProfileV4,
  settleRunIntoProfileV4,
  type RunSettlementV4,
  type StorageV4Service,
} from '../../src/platform/storageV4';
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
  buildDecodedCustomSettings,
  buildFutureV5IdbRecords,
  buildFutureV5Save,
  buildFutureV5TauriEnvelope,
  buildLegacyV04V3SquadronSave,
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
  serializeTauriEnvelope,
  type IdbRecordSet,
} from './fixtures/v07';

/** HEAD's running build: a V4 checkpoint seeded with these values is live / resumable. */
const LIVE = { simSchemaVersion: V07_SIM_SCHEMA_VERSION, contentHash: CONTENT_HASH } as const;
/** v0.4-era values: HEAD must retire such checkpoints without paying them. */
const STALE = { simSchemaVersion: LEGACY_SIM_SCHEMA_V04, contentHash: FIXTURE_CONTENT_HASH } as const;

const CORE_BOSSES = ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan', 'boss_s5_cryo_carrier', 'boss_s6_otakebi'] as const;

const SETTINGS_KEYS = [
  'alwaysShowHitbox',
  'screenShake',
  'reducedFlash',
  'colorBlindMode',
  'audioAlertBanners',
  'defaultAutofire',
  'stickDeadzone',
  'masterVolume',
  'musicVolume',
  'sfxVolume',
  'muted',
  'graphicsQuality',
  'displayScaleMode',
  'keyBindings',
] as const satisfies readonly (keyof UserSettingsSave)[];

/** Every retired V1–V3 meta layer that must never appear on a `ProfileSaveV4`. */
const RETIRED_PROFILE_KEYS = [
  'salvage',
  'squadronXp',
  'squadronRank',
  'techTier',
  'blueprintFragments',
  'unlockedBlueprints',
  'unlockedAirframes',
  'unlockedWeapons',
  'unlockedEvolutions',
  'unlockedModules',
  'mirrorRanks',
  'unlockedLiveries',
  'equippedLiveries',
  'contracts',
  'weaponMastery',
  'loadoutPresets',
  'unlockedBossPractice',
  'unlockedActCiphers',
  'threatRankUnlocked',
  'maxThreatCleared',
  'reachXpPaidBossIds',
  'p1Loadout',
  'p2Loadout',
] as const;

function expectNoRetiredLayers(profile: ProfileSaveV4): void {
  for (const key of RETIRED_PROFILE_KEYS) expect(profile, key).not.toHaveProperty(key);
}

/** Byte-for-byte record comparison (key order + values), independent of `structuredClone`. */
const bytes = (record: unknown): string => JSON.stringify(record);

/* ------------------------------------------------------------------ */
/* IndexedDB seeding helpers                                           */
/* ------------------------------------------------------------------ */

async function deleteDb(): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(PROFILE_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

async function seedIndexedDb(version: number, entries: Readonly<Record<string, unknown>>): Promise<void> {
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

async function seedGoldenSet(set: IdbRecordSet): Promise<void> {
  await seedIndexedDb(set.idbVersion, set.records);
}

const RAW_KEYS = [PROFILE_V4_KEY, RUN_CHECKPOINT_KEY, LEGACY_SQUADRON_SAVE_KEY, LEGACY_SQUADRON_BACKUP_V1_KEY, LEGACY_SQUADRON_BACKUP_V2_KEY] as const;

async function readRawIndexedDb(version?: number): Promise<{ version: number; records: Record<string, unknown> }> {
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

let opened: StorageV4Service[] = [];

function track<T extends StorageV4Service>(adapter: T): T {
  opened.push(adapter);
  return adapter;
}

function noticeKinds(storage: StorageV4Service): V4UpgradeNoticeKind[] {
  return storage.upgradeNotices.map((n) => n.kind);
}

async function cleanup(): Promise<void> {
  for (const a of opened) a.close();
  opened = [];
  await deleteDb();
}

beforeEach(cleanup);
afterEach(cleanup);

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
    expect(v3.writerBuild).toBe('0.5.0');
    expect(JSON.stringify(v3)).not.toContain('wpn_rail');
    expect(Object.keys(v3.mirrorRanks)).toHaveLength(10);
    expect(v3.p2Loadout).toEqual({ airframeId: 'chassis_gunship', primaryWeaponId: 'wpn_beam', secondaryWeaponId: null });
  });

  it('customizes all 14 user settings away from the v0.7 persisted defaults', () => {
    const defaults = createDefaultSettingsV4();
    const custom = buildCustomSettings();
    const keys = Object.keys(custom).sort();
    // v0.8 merge: the defaults also carry the two v0.8 fields the legacy saves predate.
    expect(Object.keys(defaults).sort()).toEqual([...SETTINGS_KEYS, 'playerFireOpacity', 'displayScaleModeRev', 'crtMode' /* c1 */].sort());
    expect(keys).toEqual([...SETTINGS_KEYS].sort());
    expect(keys).toHaveLength(14);
    for (const key of keys) {
      expect(custom[key as keyof UserSettingsSave], key).not.toEqual(defaults[key as keyof UserSettingsSave]);
    }
  });

  it('is coupled to the HEAD sim schema 10 (Roster v2) so the live/stale checkpoint distinction is real', () => {
    expect(SIM_SCHEMA_VERSION).toBe(10);
    expect(SIM_SCHEMA_VERSION).toBe(V07_SIM_SCHEMA_VERSION);
    expect(LEGACY_SIM_SCHEMA_V04).toBeLessThan(SIM_SCHEMA_VERSION);
    expect(PROFILE_SAVE_SCHEMA_VERSION).toBe(4);
    expect(V07_RUN_CHECKPOINT_SCHEMA_VERSION).toBe(4);
    expect(FIXTURE_CONTENT_HASH).not.toBe(CONTENT_HASH);
    expect(CHECKPOINT_RUN_IDS).toEqual({ v1: 'v1-run-live', v2: 'v2-run-live', v3: 'v3-run-live' });
    expect(FIXTURE_TIMESTAMPS.v3UpdatedAtIso).toBe('2026-05-20T12:00:00.000Z');
  });
});

/* ------------------------------------------------------------------ */
/* Pure V4 extraction over the golden V1 / V2 / V3 saves                */
/* ------------------------------------------------------------------ */

describe('extractProfileV4FromLegacy — V1 / V2 / V3 golden saves → ProfileSaveV4', () => {
  it('V1: wpn_rail → wpn_flamer on P1, 14 settings, boss lists, Sector 1 best time, ledger & stats preserved, every meta layer dropped', () => {
    const v1 = buildV1SquadronSave();
    const res = extractProfileV4FromLegacy(v1);
    expect(res.sourceVersion).toBe(1);
    expect(res.warnings.some((w) => w.startsWith('migrated_v1: dropped'))).toBe(true);
    expect(res.warnings).toContain('weapon_alias: wpn_rail → wpn_flamer (p1Loadout → lastP1Weapon)');
    expect(res.warnings.some((w) => w.startsWith('migrated_v1') && w.includes('blueprints'))).toBe(true);

    const p = res.profile;
    expect(p.schemaVersion).toBe(PROFILE_SAVE_SCHEMA_VERSION);
    expect(p.writerBuild).toBe(PROFILE_WRITER_BUILD);
    expect(p.updatedAtIso).toBe(FIXTURE_TIMESTAMPS.v1UpdatedAtIso);
    expect(p.lastP1Weapon).toBe('wpn_flamer');
    expect(p.lastP2Weapon).toBe('wpn_spread');
    expect(p.settings).toEqual(buildDecodedCustomSettings());
    expect(p.coopModeEnabled).toBe(true);
    expect(p.lastCampaignMode).toBe('core');
    expect(p.arcadePureDefault).toBe(false);
    expect(p.clearedBossIds).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought']);
    expect(p.reachedBossIds).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress']);
    expect(p.maxThreatClearedByPlane).toEqual(createDefaultThreatByPlane());
    expect(p.bestSectorTicks).toEqual({ sec_1_emerald_foothills: 9_500 }); // from stats.bestSector1Ticks
    expect(p.bestCampaignTicks).toBeNull();
    expect(p.settledRunIds).toEqual(['v1-run-001', 'v1-run-002']);
    expect(p.stats).toEqual(v1.stats);
    expect(p.highScores).toEqual([]);
    expect(p.practiceSnapshots).toEqual({});
    expectNoRetiredLayers(p);
    // A V1 record has no boss practice list: nothing to union.
    expect(res.warnings.some((w) => w.startsWith('boss_practice_union'))).toBe(false);
  });

  it('V2: unlockedBossPractice unions into reachedBossIds (valid ids only); maxThreatCleared grandfathers onto lastP1Weapon only with S6 cleared', () => {
    const v2 = buildV2SquadronSave();
    const res = extractProfileV4FromLegacy(v2);
    expect(res.sourceVersion).toBe(2);
    expect(res.warnings.some((w) => w.startsWith('migrated_v2: dropped') && w.includes('weapon mastery, liveries, contracts'))).toBe(true);

    const p = res.profile;
    expect(p.lastP1Weapon).toBe('wpn_flamer'); // chassis_gunship + wpn_rail → the plane is the weapon
    expect(p.lastP2Weapon).toBe('wpn_seeker');
    expect(p.settings).toEqual(buildDecodedCustomSettings());
    expect(p.reachedBossIds).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan', 'boss_s5_cryo_carrier']);
    expect(p.clearedBossIds).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan']);
    // Golden V2 cleared S1–S4 only: the S6 guard blocks grandfathering even though maxThreatCleared is 3.
    expect(p.maxThreatClearedByPlane).toEqual(createDefaultThreatByPlane());
    expect(p.bestSectorTicks).toEqual({ sec_1_emerald_foothills: 8_200, sec_2_azure_armada: 12_400, sec_3_foundry_rail: 15_100 });
    expect(p.bestCampaignTicks).toBe(96_400);
    expect(p.settledRunIds).toEqual(['v2-run-alpha', 'v2-run-beta', 'v2-run-gamma']);
    expect(p.stats).toEqual(v2.stats);
    expect(p.coopModeEnabled).toBe(true);
    expectNoRetiredLayers(p);

    // Same record with S6 cleared: the legacy Threat 3 clear is attributed to the (aliased) P1 plane only.
    const grandfathered = extractProfileV4FromLegacy({ ...v2, clearedBossIds: [...v2.clearedBossIds, 'boss_s6_otakebi'] });
    expect(grandfathered.profile.maxThreatClearedByPlane).toEqual({ ...createDefaultThreatByPlane(), wpn_flamer: 3 });
    expect(grandfathered.warnings).toContain('threat_grandfathered: legacy maxThreatCleared 3 attributed to wpn_flamer');
    // Practice-only bosses (and cleared bosses missing from reachedBossIds) are unioned in; junk is dropped.
    const unioned = extractProfileV4FromLegacy({
      ...v2,
      reachedBossIds: ['boss_s1_colossus'],
      unlockedBossPractice: ['boss_s5_cryo_carrier', 'boss_s6_otakebi', 'not_a_boss', 7, null],
    });
    expect(unioned.profile.reachedBossIds).toEqual([...CORE_BOSSES]);
    expect(unioned.warnings).toContain('boss_practice_union: unlockedBossPractice added to reachedBossIds: boss_s5_cryo_carrier, boss_s6_otakebi');
  });

  it('V3: Mirror / Salvage / Liveries / Contracts dropped; best ticks, settledRunIds, 14 settings, coop, stats & the Threat 5 grandfather preserved', () => {
    const v3 = buildV3SquadronSave();
    const res = extractProfileV4FromLegacy(v3);
    expect(res.sourceVersion).toBe(3);
    expect(res.warnings.some((w) => w.startsWith('migrated_v3: dropped Mirror of Night'))).toBe(true);
    expect(res.warnings).toContain('threat_grandfathered: legacy maxThreatCleared 5 attributed to wpn_flamer');

    const p = res.profile;
    expect(p.lastP1Weapon).toBe('wpn_flamer');
    expect(p.lastP2Weapon).toBe('wpn_beam');
    expect(p.settings).toEqual(buildDecodedCustomSettings());
    expect(p.reachedBossIds).toEqual([...CORE_BOSSES]);
    expect(p.clearedBossIds).toEqual([...CORE_BOSSES]);
    expect(p.maxThreatClearedByPlane).toEqual({ ...createDefaultThreatByPlane(), wpn_flamer: 5 });
    expect(p.highScores).toEqual([]); // legacy records carry no high-score table
    expect(p.bestSectorTicks).toEqual(v3.bestSectorTicks);
    expect(p.bestCampaignTicks).toBe(88_500);
    expect(p.settledRunIds).toEqual(['v3-run-001', 'v3-run-002', 'v3-run-003', 'v3-run-004', 'v3-run-005']);
    expect(p.stats).toEqual(v3.stats);
    expect(p.coopModeEnabled).toBe(true);
    expect(p.lastCampaignMode).toBe('core');
    expect(p.practiceSnapshots).toEqual({});
    expectNoRetiredLayers(p);
  });

  it('v0.4 V3 variant: wpn_rail loadouts map, the retired mirror_dual_hardpoint node is dropped without crashing, Threat 5 grandfathers', () => {
    const legacyV04 = buildLegacyV04V3SquadronSave();
    expect(legacyV04.mirrorRanks).toHaveProperty('mirror_dual_hardpoint');
    const res = extractProfileV4FromLegacy(legacyV04);
    expect(res.sourceVersion).toBe(3);
    const p = res.profile;
    expect(p.lastP1Weapon).toBe('wpn_flamer'); // primaryWeaponId: 'wpn_rail'
    expect(p.lastP2Weapon).toBe('wpn_beam');
    expect(p.maxThreatClearedByPlane.wpn_flamer).toBe(5);
    expect(p.updatedAtIso).toBe(FIXTURE_TIMESTAMPS.legacyV04V3UpdatedAtIso);
    expect(p.writerBuild).toBe(PROFILE_WRITER_BUILD); // the v0.4 writerBuild never leaks into V4
    expect(p.settings).toEqual(buildDecodedCustomSettings());
    expect(p.reachedBossIds).toEqual([...CORE_BOSSES]);
    expect(p.bestCampaignTicks).toBe(88_500);
    expectNoRetiredLayers(p);
    expect(res.warnings).toContain('weapon_alias: wpn_rail → wpn_flamer (p1Loadout → lastP1Weapon)');
  });

  it('every golden save normalizes to the same shape through normalizeProfileV4 and settles without resurrecting a legacy layer', () => {
    for (const build of [buildV1SquadronSave, buildV2SquadronSave, buildV3SquadronSave, buildLegacyV04V3SquadronSave]) {
      const once = extractProfileV4FromLegacy(build()).profile;
      const twice = normalizeProfileV4(once);
      expect(twice).toEqual(once);
      const settlement: RunSettlementV4 = {
        runId: 'run_after_upgrade',
        outcome: 'victory',
        mode: 'solo',
        campaignMode: 'core',
        weapons: [once.lastP1Weapon, null],
        score: 12_000,
        sectorReached: 2,
        sectorClears: [{ sectorId: 'sec_1_emerald_foothills', ticks: 7_000 }],
        campaignTicks: null,
        reachedBossIds: ['boss_s1_colossus'],
        clearedBossIds: ['boss_s1_colossus'],
        threatRank: 0,
        fullDismantles: 0,
        rewardsEnabled: true,
      };
      const settled = settleRunIntoProfileV4(twice, settlement, '2026-12-08T00:00:00.000Z');
      expect(settled.highScores[0]?.score).toBe(12_000);
      expect(settled.settledRunIds).toContain('run_after_upgrade');
      expect(settled.stats.totalSorties).toBe(twice.stats.totalSorties + 1);
      expectNoRetiredLayers(settled);
      // idempotent on runId
      expect(settleRunIntoProfileV4(settled, settlement, '2026-12-08T00:00:00.000Z')).toBe(settled);
    }
  });
});

/* ------------------------------------------------------------------ */
/* JSON export / import                                                */
/* ------------------------------------------------------------------ */

describe('importProfileJsonV4 / exportProfileJsonV4 — every golden save enters through the V4 door', () => {
  it('accepts raw V1 / V2 / V3 records and their export envelopes, mapping exactly like the pure extractor', () => {
    const cases = [
      { raw: buildV1SquadronSave(), version: 1, p1: 'wpn_flamer', p2: 'wpn_spread' },
      { raw: buildV2SquadronSave(), version: 2, p1: 'wpn_flamer', p2: 'wpn_seeker' },
      { raw: buildV3SquadronSave(), version: 3, p1: 'wpn_flamer', p2: 'wpn_beam' },
      { raw: buildLegacyV04V3SquadronSave(), version: 3, p1: 'wpn_flamer', p2: 'wpn_beam' },
    ] as const;
    for (const c of cases) {
      const direct = importProfileJsonV4(JSON.stringify(c.raw));
      expect(direct, `raw v${c.version}`).toEqual(extractProfileV4FromLegacy(c.raw).profile);
      expect(direct?.lastP1Weapon, `raw v${c.version}`).toBe(c.p1);
      expect(direct?.lastP2Weapon, `raw v${c.version}`).toBe(c.p2);
      const enveloped = importProfileJsonV4(JSON.stringify({ format: 'fire_sharker_save', schemaVersion: c.version, exportedAtIso: '2026-01-16T00:00:00.000Z', save: c.raw }));
      expect(enveloped, `envelope v${c.version}`).toEqual(direct);
      expectNoRetiredLayers(direct!);
    }
  });

  it('round-trips a V4 profile (and one produced from a legacy record) through export → import byte-for-byte', () => {
    const fromLegacy = extractProfileV4FromLegacy(buildV3SquadronSave()).profile;
    for (const profile of [createDefaultProfileV4('2026-12-08T00:00:00.000Z'), fromLegacy]) {
      const json = exportProfileJsonV4(profile);
      expect(JSON.parse(json)).toMatchObject({ format: 'fire_sharker_save', schemaVersion: PROFILE_SAVE_SCHEMA_VERSION, save: profile });
      expect(importProfileJsonV4(json)).toEqual(profile);
    }
  });
});

/* ------------------------------------------------------------------ */
/* run_checkpoint fixtures through decodeCheckpointV4                   */
/* ------------------------------------------------------------------ */

describe('run_checkpoint fixtures — every V1 / V2 / V3 record retires as legacy through decodeCheckpointV4', () => {
  it.each([
    ['V1 (stale seed)', STALE, () => buildV1RunCheckpoint(STALE), 1, CHECKPOINT_RUN_IDS.v1],
    ['V1 (live seed)', LIVE, () => buildV1RunCheckpoint(LIVE), 1, CHECKPOINT_RUN_IDS.v1],
    ['V2 (stale seed)', STALE, () => buildV2RunCheckpoint(STALE), 2, CHECKPOINT_RUN_IDS.v2],
    ['V2 (live seed)', LIVE, () => buildV2RunCheckpoint(LIVE), 2, CHECKPOINT_RUN_IDS.v2],
    ['V3 (stale seed)', STALE, () => buildV3RunCheckpoint(STALE), 3, CHECKPOINT_RUN_IDS.v3],
    ['V3 (live seed)', LIVE, () => buildV3RunCheckpoint(LIVE), 3, CHECKPOINT_RUN_IDS.v3],
  ])('%s → { kind: retire, reason: legacy } with its schema + owner surfaced for the notice', (_name, seed, build, schema, owner) => {
    const cp = build();
    expect(cp.schemaVersion).toBe(schema);
    expect(cp.simSchemaVersion).toBe(seed.simSchemaVersion);
    expect(cp.contentHash).toBe(seed.contentHash);
    expect(decodeCheckpointV4(cp)).toEqual({ kind: 'retire', reason: 'legacy', schemaVersion: schema, ownerRunId: owner });
  });

  it('fixture authenticity: V1 has no ownerRunId / launchSpec, V2 keeps a legacy world snapshot with wpn_rail hammers, V3 carries a retrofit command stream', () => {
    const v1 = buildV1RunCheckpoint(LIVE);
    expect(v1.schemaVersion).toBe(1);
    expect(v1).not.toHaveProperty('launchSpec');
    expect(v1).not.toHaveProperty('ownerRunId');
    expect(v1.bankedRewards.salvage).toBe(100);

    const v2 = buildV2RunCheckpoint(LIVE);
    expect(v2.ownerRunId).toBe(CHECKPOINT_RUN_IDS.v2);
    expect(v2.mode).toBe('coop');
    expect(JSON.stringify(v2.worldSnapshot)).toContain('wpn_rail');
    expect(v2.retrofitCommands).toEqual([{ atTick: 800, pilot: 1, action: 'pick_2' }]);

    const v3 = buildV3RunCheckpoint(LIVE);
    expect(v3.ownerRunId).toBe(CHECKPOINT_RUN_IDS.v3);
    expect(v3.nextSectorId).toBe('sec_3_foundry_rail');
    expect(v3.retrofitCommands.map((c) => c.action)).toEqual(['pick_1', 'reroll']);
    expect(v3.maxSectorIndex).toBe(5);
  });

  it('non-JSON, V4-shaped foreign and newer-sim records are classified distinctly (never misread as a live run)', () => {
    expect(decodeCheckpointV4('garbage')).toEqual({ kind: 'retire', reason: 'corrupt', schemaVersion: undefined, ownerRunId: null });
    expect(decodeCheckpointV4(null)).toEqual({ kind: 'retire', reason: 'corrupt', schemaVersion: undefined, ownerRunId: null });
    // A V4 record whose durable owner is another run is corrupt (never resumable by this tab).
    expect(decodeCheckpointV4({ ...buildV3RunCheckpoint(LIVE), schemaVersion: V07_RUN_CHECKPOINT_SCHEMA_VERSION, ownerRunId: 'someone_else' })).toMatchObject({
      kind: 'retire',
      reason: 'corrupt',
      ownerRunId: 'someone_else',
    });
    // A V4 record written by a newer sim is left untouched.
    expect(decodeCheckpointV4({ ...buildV3RunCheckpoint(LIVE), schemaVersion: V07_RUN_CHECKPOINT_SCHEMA_VERSION, ownerRunId: CHECKPOINT_RUN_IDS.v3, simSchemaVersion: SIM_SCHEMA_VERSION + 1 })).toEqual({
      kind: 'future',
      simSchemaVersion: SIM_SCHEMA_VERSION + 1,
    });
    // A V4 record carrying the v0.4 sim schema is stale (retired silently, owner tombstoned).
    expect(decodeCheckpointV4({ ...buildV3RunCheckpoint(STALE), schemaVersion: V07_RUN_CHECKPOINT_SCHEMA_VERSION, ownerRunId: CHECKPOINT_RUN_IDS.v3 })).toMatchObject({
      kind: 'retire',
      reason: 'stale',
      schemaVersion: 4,
      ownerRunId: CHECKPOINT_RUN_IDS.v3,
    });
  });
});

/* ------------------------------------------------------------------ */
/* Corrupted / truncated / partial / future                            */
/* ------------------------------------------------------------------ */

describe('corrupted / truncated / partial / future records', () => {
  it('truncated save JSON is rejected by importProfileJsonV4 and reported corrupt by the extractor without throwing', () => {
    for (const json of [TRUNCATED_V2_SAVE_JSON, TRUNCATED_V3_SAVE_JSON]) {
      expect(() => JSON.parse(json)).toThrow();
      expect(importProfileJsonV4(json)).toBeNull();
      const res = extractProfileV4FromLegacy(json);
      expect(res.sourceVersion).toBe('corrupt');
      expect(res.profile.schemaVersion).toBe(PROFILE_SAVE_SCHEMA_VERSION);
      expect(res.warnings[0]).toMatch(/^corrupt_reset: /);
      expect(res.profile).toEqual(createDefaultProfileV4(res.profile.updatedAtIso));
    }
    expect(importProfileJsonV4('{not json')).toBeNull();
    expect(importProfileJsonV4('null')).toBeNull();
    expect(importProfileJsonV4('42')).toBeNull();
  });

  it('a partial V2 record keeps what exists (settledRunIds, settings, best time) and defaults everything else', () => {
    const res = extractProfileV4FromLegacy(buildPartialV2Save());
    expect(res.sourceVersion).toBe(2);
    const p = res.profile;
    expect(p.schemaVersion).toBe(4);
    expect(p.lastP1Weapon).toBe('wpn_spread'); // no loadout → default plane (unlockedWeapons is a dropped layer)
    expect(p.lastP2Weapon).toBeNull();
    expect(p.settledRunIds).toEqual(['partial-run-1']);
    expect(p.settings).toEqual({ ...createDefaultSettingsV4(), muted: true, screenShake: 'off' });
    expect(p.stats.bestSector1Ticks).toBe(4_321);
    expect(p.bestSectorTicks).toEqual({ sec_1_emerald_foothills: 4_321 });
    expect(p.clearedBossIds).toEqual([]);
    expect(p.highScores).toEqual([]);
    expectNoRetiredLayers(p);
  });

  it('a wrong-typed V3 record normalizes to defaults without throwing and keeps only the valid fragments', () => {
    const corrupt = buildCorruptV3Save();
    const res = extractProfileV4FromLegacy(corrupt);
    expect(res.sourceVersion).toBe(3);
    const p = res.profile;
    expect(p.clearedBossIds).toEqual([]);
    expect(p.reachedBossIds).toEqual(['boss_s1_colossus']);
    expect(p.maxThreatClearedByPlane).toEqual(createDefaultThreatByPlane()); // maxThreatCleared -3 → 0, S6 not cleared anyway
    expect(p.bestSectorTicks).toEqual({ sec_2_azure_armada: 12_000 });
    expect(p.bestCampaignTicks).toBeNull();
    expect(p.settledRunIds).toEqual([]);
    expect(p.lastP1Weapon).toBe('wpn_spread'); // p1Loadout: 'garbage'
    expect(p.lastP2Weapon).toBe('wpn_flamer'); // p2Loadout.primaryWeaponId: 'wpn_rail'
    expect(p.coopModeEnabled).toBe(false);
    expect(p.settings).toEqual(createDefaultSettingsV4());
    expect(res.warnings).toContain('field_defaulted: settings is not an object');
    expect(res.warnings).toContain('field_defaulted: p1Loadout.primaryWeaponId is not a known weapon');
    expectNoRetiredLayers(p);
    // Tolerant re-normalization is idempotent.
    expect(normalizeProfileV4(p)).toEqual(p);
  });

  it('a future schemaVersion 5 record is detected and refused by every pure V4 entry point', () => {
    const future = buildFutureV5Save();
    expect(future.schemaVersion).toBe(5);
    const res = extractProfileV4FromLegacy(future);
    expect(res.sourceVersion).toBe('future');
    expect(res.futureSchemaVersion).toBe(5);
    expect(res.warnings).toEqual(["newer_build_detected: save schemaVersion 5 is newer than this build's 4"]);
    expect(res.profile.lastP1Weapon).toBe('wpn_spread'); // unusable default, never persisted
    expect(res.profile.reachedBossIds).toEqual([]);
    expect(importProfileJsonV4(JSON.stringify(future))).toBeNull();
    expect(importProfileJsonV4(JSON.stringify({ format: 'fire_sharker_save', schemaVersion: 5, save: future }))).toBeNull();
    expect(newerBuildWarningV4('save schemaVersion 5')).toContain('newer Fire Sharker build');
  });
});

/* ------------------------------------------------------------------ */
/* Tauri fileStore envelopes → V4 adapter                              */
/* ------------------------------------------------------------------ */

describe('Tauri fileStore envelopes — format 2 & 3 through the V4 adapter', () => {
  it('match the on-disk shape the legacy builds wrote (squadron / checkpoint / backupV1 / backupV2)', () => {
    const v2 = buildTauriFileStoreV2Envelope();
    expect(v2.formatVersion).toBe(2);
    expect(Object.keys(v2).sort()).toEqual(['backupV1', 'checkpoint', 'formatVersion', 'squadron']);
    expect(v2.squadron).toEqual(buildV2SquadronSave());
    expect(v2.backupV1).toEqual(buildV1SquadronSave());
    expect((v2.checkpoint as { schemaVersion: number }).schemaVersion).toBe(2);

    const v3 = buildTauriFileStoreV3Envelope();
    expect(v3.formatVersion).toBe(3);
    expect(Object.keys(v3).sort()).toEqual(['backupV1', 'backupV2', 'checkpoint', 'formatVersion', 'squadron']);
    expect(v3.squadron).toEqual(buildV3SquadronSave());
    expect(v3.backupV1).toEqual(buildV1SquadronSave());
    expect(v3.backupV2).toEqual(buildV2SquadronSave());
    expect((v3.checkpoint as { schemaVersion: number }).schemaVersion).toBe(3);
    expect(JSON.parse(serializeTauriEnvelope(v3))).toEqual(v3);
  });

  it('format-2 envelope (V2 + backupV1 + stale V2 checkpoint) → format 4: profile_v4 extracted, archives byte-identical, checkpoint retired with notice', async () => {
    const mock = new MockFileStore();
    const envelope = buildTauriFileStoreV2Envelope();
    mock.primary = serializeTauriEnvelope(envelope);
    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(storage.isDurable).toBe(true);
    expect(storage.durabilityWarning).toBeNull();
    expect(noticeKinds(storage)).toEqual(['migrated_v2', 'retired_legacy_checkpoint']);
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);
    expect(storage.upgradeNotices.find((n) => n.kind === 'retired_legacy_checkpoint')?.detail).toContain('schemaVersion 2');

    const profile = await storage.loadProfile();
    expect(profile).toEqual(extractProfileV4FromLegacy(buildV2SquadronSave()).profile);
    expect(profile!.lastP1Weapon).toBe('wpn_flamer');
    expect(profile!.bestCampaignTicks).toBe(96_400);
    expect(await storage.peekCheckpoint()).toBeNull();
    expect(await storage.loadCheckpoint(LIVE)).toBeNull();

    const env = mock.envelope();
    expect(env.formatVersion).toBe(FILE_STORE_FORMAT_VERSION_V4);
    expect(bytes(env.squadron)).toBe(bytes(envelope.squadron));
    expect(bytes(env.backupV1)).toBe(bytes(envelope.backupV1));
    expect(env.backupV2).toBeNull(); // no new archive record is fabricated
    expect(env.checkpoint).toBeNull();
    expect(env.profile).toEqual(profile);
  });

  it('format-3 envelope (V3 + both backups + live-on-v0.5 V3 checkpoint) → format 4: all three legacy records byte-identical', async () => {
    const mock = new MockFileStore();
    const cp = buildV3RunCheckpoint(LIVE);
    const envelope = buildTauriFileStoreV3Envelope({ checkpoint: cp });
    mock.primary = serializeTauriEnvelope(envelope);
    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(noticeKinds(storage)).toEqual(['migrated_v3', 'retired_legacy_checkpoint']);
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);
    const profile = await storage.loadProfile();
    expect(profile!.lastP1Weapon).toBe('wpn_flamer');
    expect(profile!.maxThreatClearedByPlane.wpn_flamer).toBe(5);
    expect(profile!.settledRunIds).toEqual(v3RunIds());
    // Even a V3 checkpoint seeded with HEAD's sim schema + content hash is legacy (never resumable).
    expect(await storage.peekCheckpoint()).toBeNull();
    expect(await storage.loadCheckpoint(LIVE)).toBeNull();
    expect(await storage.consumeCheckpointForResume(CHECKPOINT_RUN_IDS.v3)).toBeNull();

    const env = mock.envelope();
    expect(env.formatVersion).toBe(4);
    expect(bytes(env.squadron)).toBe(bytes(envelope.squadron));
    expect(bytes(env.backupV1)).toBe(bytes(envelope.backupV1));
    expect(bytes(env.backupV2)).toBe(bytes(envelope.backupV2));
    expect(env.checkpoint).toBeNull();
    expect(env.profile).toEqual(profile);
  });

  it('every legacy checkpoint (V1 / V2 / V3, live or stale) inside a format-3 envelope is retired with the notice', async () => {
    const cases = [
      { cp: buildV1RunCheckpoint(LIVE), schema: 1 },
      { cp: buildV2RunCheckpoint(LIVE), schema: 2 },
      { cp: buildV3RunCheckpoint(LIVE), schema: 3 },
      { cp: buildV3RunCheckpoint(STALE), schema: 3 },
    ];
    for (const c of cases) {
      const mock = new MockFileStore();
      mock.primary = serializeTauriEnvelope(buildTauriFileStoreV3Envelope({ checkpoint: c.cp }));
      const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
      expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);
      expect(storage.upgradeNotices.find((n) => n.kind === 'retired_legacy_checkpoint')?.detail).toContain(`schemaVersion ${c.schema}`);
      expect(mock.envelope().checkpoint).toBeNull();
      expect(await storage.loadCheckpoint(LIVE)).toBeNull();
      storage.close();
    }
    // A garbage checkpoint retires silently (no legacy notice).
    const mock = new MockFileStore();
    mock.primary = serializeTauriEnvelope(buildTauriFileStoreV3Envelope({ checkpoint: 'garbage' }));
    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(storage.retiredCheckpointNotice).toBeNull();
    expect(noticeKinds(storage)).toEqual(['migrated_v3']);
    expect(mock.envelope().checkpoint).toBeNull();
  });

  it('a format-3 envelope from a newer build (schemaVersion 5) falls back to memory with the distinct warning and leaves the file untouched', async () => {
    const mock = new MockFileStore();
    const doc = serializeTauriEnvelope(buildFutureV5TauriEnvelope());
    mock.primary = doc;
    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(storage.isDurable).toBe(false);
    expect(storage.durabilityWarning).toBe(newerBuildWarningV4('save schemaVersion 5'));
    expect(storage.durabilityWarning).not.toBe(FILE_STORE_CORRUPT_WARNING_V4);
    expect(noticeKinds(storage)).toEqual(['newer_build_detected']);
    expect(mock.primary).toBe(doc);
    expect(mock.writeCount).toBe(0);
    await storage.commitProfileMutation((cur) => cur);
    expect(mock.primary).toBe(doc);
  });

  it('a truncated envelope is reported as corrupt without touching disk; a truncated legacy record inside an envelope resets cleanly', async () => {
    const mock = new MockFileStore();
    mock.primary = TRUNCATED_V3_ENVELOPE_JSON;
    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(storage.isDurable).toBe(false);
    expect(storage.durabilityWarning).toBe(FILE_STORE_CORRUPT_WARNING_V4);
    expect(mock.primary).toBe(TRUNCATED_V3_ENVELOPE_JSON);
    expect(mock.writeCount).toBe(0);
    storage.close();

    const partial = new MockFileStore();
    partial.primary = serializeTauriEnvelope(buildTauriFileStoreV3Envelope({ squadron: TRUNCATED_V3_SAVE_JSON }));
    const recovered = track(await createStorageAdapterV4({ tauriBridge: partial.bridge }));
    expect(recovered.isDurable).toBe(true);
    expect(noticeKinds(recovered)).toEqual(['corrupt_reset', 'retired_legacy_checkpoint']);
    expect((await recovered.loadProfile())!.schemaVersion).toBe(PROFILE_SAVE_SCHEMA_VERSION);
    expect(partial.envelope().squadron).toBe(TRUNCATED_V3_SAVE_JSON);
  });

  it('raw legacy documents (no envelope) and legacy export envelopes upgrade like envelopes; a V4 export becomes profile_v4', async () => {
    for (const doc of [JSON.stringify(buildV3SquadronSave()), JSON.stringify({ format: 'fire_sharker_save', schemaVersion: 3, save: buildV3SquadronSave() })]) {
      const mock = new MockFileStore();
      mock.primary = doc;
      const storage = track(await TauriFileStorageV4.open(mock.bridge));
      expect(noticeKinds(storage)).toEqual(['migrated_v3']);
      expect((await storage.loadProfile())!.lastP1Weapon).toBe('wpn_flamer');
      expect(mock.envelope().formatVersion).toBe(4);
      storage.close();
    }
    const profile = createDefaultProfileV4('2026-12-08T00:00:00.000Z');
    const mock = new MockFileStore();
    mock.primary = exportProfileJsonV4(profile);
    const storage = track(await TauriFileStorageV4.open(mock.bridge));
    expect(noticeKinds(storage)).toEqual([]);
    expect(await storage.loadProfile()).toEqual(profile);
    storage.close();
  });
});

function v3RunIds(): string[] {
  return ['v3-run-001', 'v3-run-002', 'v3-run-003', 'v3-run-004', 'v3-run-005'];
}

/* ------------------------------------------------------------------ */
/* IndexedDB golden seeds → V4 adapter                                 */
/* ------------------------------------------------------------------ */

describe('IndexedDB golden seeds — DB v1 / v2 / v3 → v4 on the V4 adapter', () => {
  it('DB v1 (V1 save + V1 checkpoint) → DB v4 with settings preserved, the raw V1 record archived byte-identical, checkpoint retired with notice', async () => {
    const set = buildV1IdbRecords(STALE);
    await seedGoldenSet(set);
    const v1 = buildV1SquadronSave();
    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(storage.isDurable).toBe(true);
    expect(noticeKinds(storage)).toEqual(['migrated_v1', 'retired_legacy_checkpoint']);
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);
    const loaded = await storage.loadProfile();
    expect(loaded).toEqual(extractProfileV4FromLegacy(v1).profile);
    expect(loaded!.schemaVersion).toBe(PROFILE_SAVE_SCHEMA_VERSION);
    expect(loaded!.lastP1Weapon).toBe('wpn_flamer');
    expect(loaded!.lastP2Weapon).toBe('wpn_spread');
    expect(loaded!.coopModeEnabled).toBe(true);
    expect(loaded!.settings).toEqual(buildDecodedCustomSettings());
    expect(await storage.loadCheckpoint(LIVE)).toBeNull();

    const raw = await readRawIndexedDb();
    expect(raw.version).toBe(PROFILE_DB_VERSION);
    expect(raw.version).toBe(4);
    expect(bytes(raw.records[LEGACY_SQUADRON_SAVE_KEY])).toBe(bytes(v1));
    expect(raw.records[LEGACY_SQUADRON_SAVE_KEY]).toEqual(v1);
    expect(raw.records[LEGACY_SQUADRON_BACKUP_V1_KEY]).toBeUndefined(); // V1 upgrades fabricate no backup
    expect(raw.records[LEGACY_SQUADRON_BACKUP_V2_KEY]).toBeUndefined();
    expect(raw.records[RUN_CHECKPOINT_KEY]).toBeUndefined();
    expect(raw.records[PROFILE_V4_KEY]).toEqual(loaded);
    // Both serializers stamp exportedAtIso. Compare identical instants, even at a millisecond boundary.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      expect(storage.exportProfileJson(loaded!)).toBe(exportProfileJsonV4(loaded!));
    } finally {
      vi.useRealTimers();
    }
  });

  it('DB v2 (V2 save + backupV1 + V2 checkpoint) → DB v4 keeping backupV1 byte-identical and archiving the raw V2 under squadron_save', async () => {
    const set = buildV2IdbRecords(STALE);
    await seedGoldenSet(set);
    const v2 = buildV2SquadronSave();
    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(noticeKinds(storage)).toEqual(['migrated_v2', 'retired_legacy_checkpoint']);
    const loaded = await storage.loadProfile();
    expect(loaded).toEqual(extractProfileV4FromLegacy(v2).profile);
    expect(loaded!.reachedBossIds).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan', 'boss_s5_cryo_carrier']);
    expect(loaded!.settings).toEqual(buildDecodedCustomSettings());
    expectNoRetiredLayers(loaded!);

    const raw = await readRawIndexedDb();
    expect(raw.version).toBe(4);
    expect(bytes(raw.records[LEGACY_SQUADRON_SAVE_KEY])).toBe(bytes(v2));
    expect(bytes(raw.records[LEGACY_SQUADRON_BACKUP_V1_KEY])).toBe(bytes(buildV1SquadronSave()));
    expect(raw.records[LEGACY_SQUADRON_BACKUP_V2_KEY]).toBeUndefined();
    expect(raw.records[RUN_CHECKPOINT_KEY]).toBeUndefined();
    expect(raw.records[PROFILE_V4_KEY]).toEqual(loaded);
  });

  it('DB v3 (V3 save + both backups + live-on-v0.5 V3 checkpoint) → DB v4: every legacy record byte-identical, checkpoint retired, never resumable', async () => {
    const set = buildV3IdbRecords(LIVE);
    await seedGoldenSet(set);
    const v3 = buildV3SquadronSave();
    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(noticeKinds(storage)).toEqual(['migrated_v3', 'retired_legacy_checkpoint']);
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);
    const loaded = await storage.loadProfile();
    expect(loaded).toEqual(extractProfileV4FromLegacy(v3).profile);
    expect(loaded!.maxThreatClearedByPlane.wpn_flamer).toBe(5);
    expect(loaded!.bestCampaignTicks).toBe(88_500);
    expect(loaded!.lastCampaignMode).toBe('core');
    expectNoRetiredLayers(loaded!);
    expect(await storage.peekCheckpoint()).toBeNull();
    expect(await storage.loadCheckpoint(LIVE)).toBeNull();
    expect(await storage.consumeCheckpointForResume(CHECKPOINT_RUN_IDS.v3)).toBeNull();

    const raw = await readRawIndexedDb();
    expect(raw.version).toBe(4);
    expect(bytes(raw.records[LEGACY_SQUADRON_SAVE_KEY])).toBe(bytes(v3));
    expect(bytes(raw.records[LEGACY_SQUADRON_BACKUP_V1_KEY])).toBe(bytes(buildV1SquadronSave()));
    expect(bytes(raw.records[LEGACY_SQUADRON_BACKUP_V2_KEY])).toBe(bytes(buildV2SquadronSave()));
    expect(raw.records[RUN_CHECKPOINT_KEY]).toBeUndefined();
    expect(raw.records[PROFILE_V4_KEY]).toEqual(loaded);
  });

  it('DB v2 carrying a schemaVersion 5 save aborts the upgrade in place and falls back to memory (0 writes reach the newer DB)', async () => {
    const set = buildFutureV5IdbRecords();
    await seedGoldenSet(set);
    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(storage.isDurable).toBe(false);
    expect(storage.durabilityWarning).toBe(newerBuildWarningV4('save schemaVersion 5'));
    expect(storage.durabilityWarning).not.toBe(UPGRADE_FALLBACK_WARNING_V4);
    expect(noticeKinds(storage)).toEqual(['newer_build_detected']);
    await storage.commitProfileMutation((cur) => ({ ...cur, arcadePureDefault: true }));
    const raw = await readRawIndexedDb(2);
    expect(raw.version).toBe(2);
    expect(raw.records).toEqual(set.records);
    expect(raw.records[PROFILE_V4_KEY]).toBeUndefined();
  });
});
