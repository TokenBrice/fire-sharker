/**
 * Fire Sharker v0.7 — Phase 2A Storage V4 matrix (IMPLEMENTATION_PLAN_V0.7 §3.3, §4 Phase 2A).
 *
 * 15-case upgrade / rollback / lease matrix over the golden Phase 0B legacy fixtures
 * (`tests/platform/fixtures/v07/*`): fresh install, V1/V2/V3 IndexedDB & Tauri envelope upgrades with
 * byte-identical archive preservation, legacy checkpoint retirement, `RunCheckpointV4` round-trips
 * for Core & Classic sectors, mid-upgrade abort rollback, future-build refusal, corrupt tolerance,
 * transactional multi-tab lease, close-flush serialization and the pure settlement caps.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_HIGH_SCORES_V4,
  MAX_SETTLED_RUN_IDS_V4,
  MAX_THREAT_RANK_V4,
  PROFILE_SAVE_SCHEMA_VERSION,
  PROFILE_WRITER_BUILD,
  RETIRED_LEGACY_CHECKPOINT_NOTICE_V4,
} from '../../src/content/saveTypes';
import type {
  LaunchRunSpecV4,
  ProfileSaveV4,
  RunCheckpointV4,
  UserSettingsSave,
} from '../../src/content/saveTypes';
import { moduleMaskOf } from '../../src/content/systemModules';
import { getAllThreatClearBadges, isThreatRankSelectionUnlocked } from '../../src/content/profileAccess';
import { V07_SIM_SCHEMA_VERSION } from '../../src/content/v07SimTypes';
import type { CampaignSectorId } from '../../src/content/types';
import {
  FILE_STORE_CORRUPT_WARNING_V4,
  FILE_STORE_FORMAT_VERSION_V4,
  FILE_STORE_UPGRADE_FALLBACK_WARNING_V4,
  IndexedDBStorageV4,
  NewerBuildDetectedError,
  LEGACY_SQUADRON_BACKUP_V1_KEY,
  LEGACY_SQUADRON_BACKUP_V2_KEY,
  LEGACY_SQUADRON_SAVE_KEY,
  PROFILE_DB_NAME,
  PROFILE_STORE_NAME,
  PROFILE_DB_VERSION,
  PROFILE_V4_CORRUPT_KEY,
  PROFILE_V4_KEY,
  RUN_CHECKPOINT_KEY,
  TauriFileStorageV4,
  createDefaultProfileV4,
  createDefaultSettingsV4,
  createStorageAdapterV4,
  decodeCheckpointV4,
  exportProfileJsonV4,
  extractProfileV4FromLegacy,
  importProfileJsonV4,
  mergeProfilesV4,
  newerBuildWarningV4,
  normalizeHighScoresV4,
  practiceBuildSnapshotOf,
  recordPracticeBuildSnapshot,
  migratePracticeSnapshotV4,
  sanitizeSavedModulesV4,
  settleRunIntoProfileV4,
  type RunSettlementV4,
  type StorageV4Service,
} from '../../src/platform/storageV4';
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
} from './fixtures/v07';
import { FileTxStoreV4, tauriFileStoreBridgeV4, type TxHandle } from '../../src/platform/storage/v4TauriFile';
import { MockFileStore, cleanup, deleteDb, noticeKinds, readRawIndexedDb, seedIndexedDb, track } from './helpers/storageTestHelpers';

/* ------------------------------------------------------------------ */
/* Shared constants & helpers                                          */
/* ------------------------------------------------------------------ */

/** Live checkpoint expectation follows the current simulation schema. */
const LIVE = { simSchemaVersion: V07_SIM_SCHEMA_VERSION, contentHash: FIXTURE_CONTENT_HASH } as const;
/** Legacy checkpoints are built with the v0.4 seed so they are stale on every HEAD-era decoder too. */
const STALE = { simSchemaVersion: LEGACY_SIM_SCHEMA_V04, contentHash: FIXTURE_CONTENT_HASH } as const;

/** Exactly the 14 v0.7 `UserSettingsSave` fields plus v0.8's two (`playerFireOpacity`, `displayScaleModeRev`) — no more, no fewer. */
const SETTINGS_KEYS = [
  'alwaysShowHitbox',
  'screenShake',
  'reducedFlash',
  'playerFireOpacity',
  'displayScaleModeRev',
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
  'crtMode', // c1
  'keyBindings',
] as const satisfies readonly (keyof UserSettingsSave)[];

const CORE_BOSSES = [
  'boss_s1_colossus',
  'boss_s2_dreadnought',
  'boss_s3_rail_fortress',
  'boss_s4_twin_leviathan',
  'boss_s5_cryo_carrier',
  'boss_s6_otakebi',
] as const;

const PLANE_IDS = ['wpn_seeker', 'wpn_beam', 'wpn_spread', 'wpn_flamer', 'wpn_flame', 'wpn_chakram'] as const;

const PROFILE_KEYS = [
  'schemaVersion',
  'updatedAtIso',
  'writerBuild',
  'lastP1Weapon',
  'lastP2Weapon',
  'coopModeEnabled',
  'lastCampaignMode',
  'arcadePureDefault',
  'reachedBossIds',
  'clearedBossIds',
  'maxThreatClearedByPlane',
  'practiceSnapshots',
  'highScores',
  'bestSectorTicks',
  'bestCampaignTicks',
  'settledRunIds',
  'settings',
  'stats',
] as const satisfies readonly (keyof ProfileSaveV4)[];

function makeLaunchSpecV4(overrides: Partial<LaunchRunSpecV4> = {}): LaunchRunSpecV4 {
  return {
    seed: 0x5eed,
    mode: 'solo',
    campaignMode: 'core',
    runKind: 'campaign',
    weapons: ['wpn_spread', null],
    startSectorId: 'sec_1_emerald_foothills',
    startSegmentIndex: 0,
    maxSectorIndex: 5,
    startWeaponLevel: 1,
    practicePhase: 1,
    practiceBossId: null,
    threatRank: 0,
    arcadePure: false,
    doctrineKits: [null, null],
    practiceSnapshot: [null, null],
    initialAutofire: [true, true],
    ...overrides,
  };
}

function makeCheckpointV4(
  runId: string,
  nextSectorId: CampaignSectorId = 'sec_2_azure_armada',
  overrides: Partial<RunCheckpointV4> = {},
): RunCheckpointV4 {
  const classic = nextSectorId.startsWith('classic_');
  const spec = makeLaunchSpecV4(classic ? { campaignMode: 'classic', startSectorId: 'classic_s1', maxSectorIndex: 9 } : {});
  return {
    schemaVersion: 4,
    ownerRunId: runId,
    runId,
    savedAtIso: '2026-12-08T00:00:00.000Z',
    simSchemaVersion: V07_SIM_SCHEMA_VERSION,
    contentHash: FIXTURE_CONTENT_HASH,
    paidThroughSector: 1,
    mode: 'solo',
    nextSectorId,
    seed: spec.seed,
    launchSpec: spec,
    worldSnapshot: { schemaVersion: V07_SIM_SCHEMA_VERSION, tick: 31_000 },
    inputLog: [0, 1, 0, 0],
    draftCommands: [{ atTick: 800, pilot: 0, action: 'pick_0' }],
    reachedBossIds: ['boss_s1_colossus'],
    clearedBossIds: ['boss_s1_colossus'],
    maxSectorIndex: spec.maxSectorIndex,
    ...overrides,
  };
}

function makeSettlement(runId: string, overrides: Partial<RunSettlementV4> = {}): RunSettlementV4 {
  return {
    runId,
    outcome: 'victory',
    mode: 'solo',
    campaignMode: 'core',
    weapons: ['wpn_spread', null],
    score: 1_000,
    sectorReached: 3,
    sectorClears: [{ sectorId: 'sec_1_emerald_foothills', ticks: 7_000 }],
    campaignTicks: null,
    reachedBossIds: ['boss_s1_colossus'],
    clearedBossIds: ['boss_s1_colossus'],
    threatRank: 0,
    fullDismantles: 0,
    rewardsEnabled: true,
    ...overrides,
  };
}

/** Byte-for-byte record comparison (key order + values), independent of `structuredClone`. */
function bytes(record: unknown): string {
  return JSON.stringify(record);
}

/** Equality ignoring the write timestamp a commit stamps on the persisted record. */
function expectSameProfile(actual: ProfileSaveV4 | null | undefined, expected: ProfileSaveV4): void {
  expect(actual).not.toBeNull();
  const { updatedAtIso: _a, ...a } = actual!;
  const { updatedAtIso: _b, ...b } = expected;
  expect(a).toEqual(b);
}

beforeEach(cleanup);
afterEach(cleanup);

type Backend = 'indexeddb' | 'tauri';

interface BackendCtx {
  storage: StorageV4Service;
  readonly mock: MockFileStore | null;
}

async function openBackend(backend: Backend): Promise<BackendCtx> {
  if (backend === 'indexeddb') {
    return { storage: track(await createStorageAdapterV4({ tauriBridge: null, arbitrationMs: 5 })), mock: null };
  }
  const mock = new MockFileStore();
  return { storage: track(await createStorageAdapterV4({ tauriBridge: mock.bridge })), mock };
}

/** Durable records under their IndexedDB key names, for both backends. */
async function readPersisted(ctx: BackendCtx): Promise<Record<string, unknown>> {
  if (ctx.mock === null) return (await readRawIndexedDb()).records;
  const env = ctx.mock.envelope();
  const out: Record<string, unknown> = {};
  const map: Record<string, string> = {
    profile: PROFILE_V4_KEY,
    checkpoint: RUN_CHECKPOINT_KEY,
    squadron: LEGACY_SQUADRON_SAVE_KEY,
    backupV1: LEGACY_SQUADRON_BACKUP_V1_KEY,
    backupV2: LEGACY_SQUADRON_BACKUP_V2_KEY,
  };
  for (const [envKey, recKey] of Object.entries(map)) {
    const v = env[envKey];
    if (v !== null && v !== undefined) out[recKey] = v;
  }
  return out;
}

/**
 * Writes a raw `run_checkpoint` record behind the adapter's back (IndexedDB: straight into the live
 * DB; Tauri: the file store caches the document, so the adapter is reopened over the rewritten file).
 */
async function seedRawCheckpoint(ctx: BackendCtx, checkpoint: unknown): Promise<void> {
  if (ctx.mock === null) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(PROFILE_DB_NAME);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite');
      tx.objectStore('records').put(checkpoint, RUN_CHECKPOINT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return;
  }
  ctx.storage.close();
  ctx.mock.primary = JSON.stringify({ ...ctx.mock.envelope(), checkpoint });
  ctx.storage = track(await createStorageAdapterV4({ tauriBridge: ctx.mock.bridge }));
}

/* ================================================================== */
/* 1–5, 11, 12 — pure tolerant extraction over the golden fixtures     */
/* ================================================================== */

describe('extractProfileV4FromLegacy — pure V1/V2/V3/V4 → ProfileSaveV4', () => {
  it('1. fresh input yields the canonical default profile (schema 4, 14 default settings, all planes at Threat 0)', () => {
    const at = '2026-12-08T10:00:00.000Z';
    const fresh = extractProfileV4FromLegacy(undefined, at);
    expect(fresh.sourceVersion).toBe('fresh');
    expect(fresh.warnings).toEqual([]);
    expect(fresh.profile).toEqual(createDefaultProfileV4(at));
    expect(fresh.profile).not.toBe(createDefaultProfileV4(at));

    const profile = fresh.profile;
    expect(profile.schemaVersion).toBe(PROFILE_SAVE_SCHEMA_VERSION);
    expect(profile.schemaVersion).toBe(4);
    expect(profile.writerBuild).toBe('0.7.0');
    expect(profile.writerBuild).toBe(PROFILE_WRITER_BUILD);
    expect(profile.updatedAtIso).toBe(at);
    expect(Object.keys(profile).sort()).toEqual([...PROFILE_KEYS].sort());
    expect(Object.keys(profile.settings).sort()).toEqual([...SETTINGS_KEYS].sort());
    expect(profile.settings).toEqual(createDefaultSettingsV4());
    expect(profile.arcadePureDefault).toBe(false);
    expect(profile.lastCampaignMode).toBe('core');
    expect(profile.coopModeEnabled).toBe(false);
    expect(profile.lastP1Weapon).toBe('wpn_spread');
    expect(profile.lastP2Weapon).toBeNull();
    expect(Object.keys(profile.maxThreatClearedByPlane).sort()).toEqual([...PLANE_IDS].sort());
    for (const plane of PLANE_IDS) expect(profile.maxThreatClearedByPlane[plane]).toBe(0);
    expect(profile.practiceSnapshots).toEqual({});
    expect(profile.highScores).toEqual([]);
    expect(profile.bestSectorTicks).toEqual({});
    expect(profile.bestCampaignTicks).toBeNull();
    expect(profile.settledRunIds).toEqual([]);

    expect(extractProfileV4FromLegacy(null, at).sourceVersion).toBe('fresh');
  });

  it('2. V1 → V4: wpn_rail → wpn_flamer on both planes, 14 settings, boss lists, Sector 1 best time & stats preserved', () => {
    const v1 = buildV1SquadronSave();
    const res = extractProfileV4FromLegacy(v1);
    expect(res.sourceVersion).toBe(1);
    expect(res.warnings.some((w) => w.startsWith('migrated_v1'))).toBe(true);
    expect(res.warnings).toContain('weapon_alias: wpn_rail → wpn_flamer (p1Loadout → lastP1Weapon)');

    const p = res.profile;
    expect(p.lastP1Weapon).toBe('wpn_flamer'); // p1Loadout.primaryWeaponId: 'wpn_rail'
    expect(p.lastP2Weapon).toBe('wpn_spread');
    expect(p.settings).toEqual(buildDecodedCustomSettings());
    expect(Object.keys(p.settings)).toHaveLength(17); // c1: + crtMode
    expect(p.coopModeEnabled).toBe(true);
    expect(p.clearedBossIds).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought']);
    expect(p.reachedBossIds).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress']);
    expect(p.bestSectorTicks).toEqual({ sec_1_emerald_foothills: 9_500 }); // from stats.bestSector1Ticks
    expect(p.bestCampaignTicks).toBeNull();
    expect(p.settledRunIds).toEqual(['v1-run-001', 'v1-run-002']);
    expect(p.stats).toEqual(v1.stats);
    expect(p.updatedAtIso).toBe(FIXTURE_TIMESTAMPS.v1UpdatedAtIso);
    expect(p.highScores).toEqual([]);
    expect(p.maxThreatClearedByPlane.wpn_flamer).toBe(0); // no maxThreatCleared in V1
    for (const key of ['salvage', 'squadronXp', 'unlockedModules', 'loadoutPresets', 'unlockedEvolutions']) {
      expect(p).not.toHaveProperty(key);
    }
  });

  it('3. V2 → V4: unlockedBossPractice unions into reachedBossIds (valid ids only) and maxThreatCleared grandfathers onto lastP1Weapon only when S6 is cleared', () => {
    const v2 = buildV2SquadronSave();
    const res = extractProfileV4FromLegacy(v2);
    expect(res.sourceVersion).toBe(2);
    expect(res.warnings.some((w) => w.startsWith('migrated_v2'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('weapon mastery, liveries, contracts'))).toBe(true);

    const p = res.profile;
    expect(p.lastP1Weapon).toBe('wpn_flamer'); // chassis_gunship + wpn_rail → the plane is the weapon
    expect(p.lastP2Weapon).toBe('wpn_seeker');
    expect(p.settings).toEqual(buildDecodedCustomSettings());
    expect(p.reachedBossIds).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan', 'boss_s5_cryo_carrier']);
    expect(p.clearedBossIds).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan']);
    // Golden V2 cleared S1–S4 only: the S6 guard blocks grandfathering even though maxThreatCleared is 3.
    expect(p.maxThreatClearedByPlane.wpn_flamer).toBe(0);
    expect(p.bestSectorTicks).toEqual({ sec_1_emerald_foothills: 8_200, sec_2_azure_armada: 12_400, sec_3_foundry_rail: 15_100 });
    expect(p.bestCampaignTicks).toBe(96_400);
    expect(p.settledRunIds).toEqual(['v2-run-alpha', 'v2-run-beta', 'v2-run-gamma']);
    expect(p.stats).toEqual(v2.stats);
    expect(p.coopModeEnabled).toBe(true);
    for (const key of ['mirrorRanks', 'unlockedLiveries', 'contracts', 'weaponMastery', 'reachXpPaidBossIds', 'loadoutPresets']) {
      expect(p).not.toHaveProperty(key);
    }

    // Same record with S6 cleared: the legacy Threat 3 clear is attributed to the (aliased) P1 plane only.
    const grandfathered = extractProfileV4FromLegacy({ ...v2, clearedBossIds: [...v2.clearedBossIds, 'boss_s6_otakebi'] });
    expect(grandfathered.profile.maxThreatClearedByPlane.wpn_flamer).toBe(3);
    expect(grandfathered.profile.maxThreatClearedByPlane.wpn_seeker).toBe(0);
    expect(grandfathered.profile.maxThreatClearedByPlane.wpn_spread).toBe(0);
    expect(grandfathered.warnings).toContain('threat_grandfathered: legacy maxThreatCleared 3 attributed to wpn_flamer');

    // Practice-only bosses (and cleared bosses missing from reachedBossIds) are unioned in; junk is dropped.
    const unioned = extractProfileV4FromLegacy({
      ...v2,
      reachedBossIds: ['boss_s1_colossus'],
      unlockedBossPractice: ['boss_s5_cryo_carrier', 'boss_s6_otakebi', 'not_a_boss', 7, null],
    });
    expect(unioned.profile.reachedBossIds).toEqual([...CORE_BOSSES]);
    expect(unioned.warnings).toContain('boss_practice_union: unlockedBossPractice added to reachedBossIds: boss_s5_cryo_carrier, boss_s6_otakebi');
    // maxThreatCleared is clamped to 0..5.
    expect(extractProfileV4FromLegacy({ ...v2, maxThreatCleared: 99, clearedBossIds: ['boss_s6_otakebi'] }).profile.maxThreatClearedByPlane.wpn_flamer).toBe(MAX_THREAT_RANK_V4);
    expect(extractProfileV4FromLegacy({ ...v2, maxThreatCleared: -4 }).profile.maxThreatClearedByPlane.wpn_flamer).toBe(0);
  });

  it('4. V3 → V4: Mirror / Salvage / Liveries / Contracts dropped cleanly; best ticks, settledRunIds, 14 settings, coop & stats preserved', () => {
    const v3 = buildV3SquadronSave();
    const res = extractProfileV4FromLegacy(v3);
    expect(res.sourceVersion).toBe(3);
    expect(res.warnings.some((w) => w.startsWith('migrated_v3'))).toBe(true);

    const p = res.profile;
    expect(p.lastP1Weapon).toBe('wpn_flamer');
    expect(p.lastP2Weapon).toBe('wpn_beam');
    expect(p.settings).toEqual(buildDecodedCustomSettings());
    expect(p.reachedBossIds).toEqual([...CORE_BOSSES]);
    expect(p.clearedBossIds).toEqual([...CORE_BOSSES]);
    expect(p.maxThreatClearedByPlane).toEqual({ wpn_seeker: 0, wpn_beam: 0, wpn_spread: 0, wpn_flamer: 5, wpn_flame: 0, wpn_chakram: 0 });
    expect(p.highScores).toEqual([]); // legacy records carry no high-score table
    expect(p.bestSectorTicks).toEqual(v3.bestSectorTicks);
    expect(p.bestCampaignTicks).toBe(88_500);
    expect(p.settledRunIds).toEqual(['v3-run-001', 'v3-run-002', 'v3-run-003', 'v3-run-004', 'v3-run-005']);
    expect(p.stats).toEqual(v3.stats);
    expect(p.coopModeEnabled).toBe(true);
    expect(p.lastCampaignMode).toBe('core');
    expect(p.practiceSnapshots).toEqual({});
    for (const key of ['mirrorRanks', 'salvage', 'unlockedLiveries', 'equippedLiveries', 'contracts', 'unlockedAirframes', 'unlockedBossPractice', 'threatRankUnlocked', 'maxThreatCleared']) {
      expect(p).not.toHaveProperty(key);
    }
    expect(Object.keys(p).sort()).toEqual([...PROFILE_KEYS, 'legacyThreatUnlocked'].sort());
    expect((p as { legacyThreatUnlocked?: boolean }).legacyThreatUnlocked).toBe(true);
    expect(isThreatRankSelectionUnlocked(p)).toBe(true);
  });

  it('4b. Threat unlock parity: fresh S6 clear stays locked, migrated legacy S6 unlocks via persisted flag, fresh S10 unlocks', () => {
    // Fresh profile settling Core S6 does NOT unlock Threat Ranks.
    const freshAfterS6 = settleRunIntoProfileV4(
      createDefaultProfileV4('2026-12-08T10:00:00.000Z'),
      makeSettlement('fresh-s6-run', {
        sectorReached: 6,
        reachedBossIds: ['boss_s6_otakebi'],
        clearedBossIds: ['boss_s6_otakebi'],
      }),
      '2026-12-08T10:05:00.000Z',
    );
    expect(freshAfterS6.clearedBossIds).toContain('boss_s6_otakebi');
    expect((freshAfterS6 as { legacyThreatUnlocked?: boolean }).legacyThreatUnlocked).toBeUndefined();
    expect(isThreatRankSelectionUnlocked(freshAfterS6)).toBe(false);

    // Pre-expansion legacy V3 save with S6 cleared migrates with `legacyThreatUnlocked: true`,
    // survives JSON export/import and V4 normalization, and DOES unlock Threat Ranks.
    const migratedLegacy = extractProfileV4FromLegacy(buildV3SquadronSave()).profile;
    expect((migratedLegacy as { legacyThreatUnlocked?: boolean }).legacyThreatUnlocked).toBe(true);
    expect(isThreatRankSelectionUnlocked(migratedLegacy)).toBe(true);
    const roundTripped = importProfileJsonV4(exportProfileJsonV4(migratedLegacy));
    expect(roundTripped).not.toBeNull();
    expect((roundTripped as { legacyThreatUnlocked?: boolean }).legacyThreatUnlocked).toBe(true);
    expect(isThreatRankSelectionUnlocked(roundTripped!)).toBe(true);

    // Fresh profile settling Core S10 DOES unlock Threat Ranks.
    const freshAfterS10 = settleRunIntoProfileV4(
      freshAfterS6,
      makeSettlement('fresh-s10-run', {
        sectorReached: 10,
        reachedBossIds: ['boss_s10_crimson_sovereign'],
        clearedBossIds: ['boss_s10_crimson_sovereign'],
      }),
      '2026-12-08T10:30:00.000Z',
    );
    expect(freshAfterS10.clearedBossIds).toContain('boss_s10_crimson_sovereign');
    expect(isThreatRankSelectionUnlocked(freshAfterS10)).toBe(true);
  });

  it('5. v0.4 V3 variant → V4: wpn_rail loadouts map, retired mirror_dual_hardpoint is dropped without crashing, Threat 5 grandfathers', () => {
    const legacyV04 = buildLegacyV04V3SquadronSave();
    const res = extractProfileV4FromLegacy(legacyV04);
    expect(res.sourceVersion).toBe(3);
    const p = res.profile;
    expect(p.lastP1Weapon).toBe('wpn_flamer'); // primaryWeaponId: 'wpn_rail'
    expect(p.lastP2Weapon).toBe('wpn_beam');
    expect(p.maxThreatClearedByPlane.wpn_flamer).toBe(5);
    expect(p.updatedAtIso).toBe(FIXTURE_TIMESTAMPS.legacyV04V3UpdatedAtIso);
    expect(p.writerBuild).toBe('0.7.0'); // the v0.4 writerBuild never leaks into V4
    expect(p.settings).toEqual(buildDecodedCustomSettings());
    expect(p.reachedBossIds).toEqual([...CORE_BOSSES]);
    expect(p.bestCampaignTicks).toBe(88_500);
    expect(p).not.toHaveProperty('mirrorRanks');
    expect(res.warnings).toContain('weapon_alias: wpn_rail → wpn_flamer (p1Loadout → lastP1Weapon)');
  });

  it('V4 records round-trip through the extractor with every field preserved (identity normalization)', () => {
    const profile: ProfileSaveV4 = {
      ...createDefaultProfileV4('2026-06-01T00:00:00.000Z'),
      lastP1Weapon: 'wpn_beam',
      lastP2Weapon: 'wpn_flame',
      coopModeEnabled: true,
      lastCampaignMode: 'classic',
      arcadePureDefault: true,
      reachedBossIds: ['boss_s1_colossus', 'boss_c2_gantry'],
      clearedBossIds: ['boss_s1_colossus'],
      maxThreatClearedByPlane: { wpn_seeker: 0, wpn_beam: 4, wpn_spread: 0, wpn_flamer: 0, wpn_flame: 1, wpn_chakram: 0 },
      practiceSnapshots: { wpn_beam: { weaponId: 'wpn_beam', weaponLevel: 5, upgradeMask: 0b001_010_001, modules: ['sys_focus_knife_edge', 'sys_tac_salvage_rig'] } },
      highScores: [
        { score: 500_000, sector: 6, weaponId: 'wpn_beam', atIso: '2026-06-01T00:00:00.000Z' },
        { score: 120_000, sector: 3, weaponId: 'wpn_flame', atIso: '2026-06-02T00:00:00.000Z' },
      ],
      bestSectorTicks: { sec_1_emerald_foothills: 6_000, classic_s3: 9_000 },
      bestCampaignTicks: 70_000,
      settledRunIds: ['v4-run-1', 'v4-run-2'],
      // v0.8 merge: a V4 record written by this build already carries the two v0.8 settings fields.
      settings: buildDecodedCustomSettings(),
      stats: { totalSorties: 9, bestScoreSolo: 500_000, bestScoreCoop: 0, bestSector1Ticks: 6_000, totalFullDismantles: 2 },
    };
    const res = extractProfileV4FromLegacy(profile);
    expect(res.sourceVersion).toBe(4);
    expect(res.warnings).toEqual([]);
    expect(res.profile).toEqual(profile);

    // Tolerance: caps are enforced and junk ids fall back without touching the rest.
    const capped = extractProfileV4FromLegacy({
      ...profile,
      highScores: Array.from({ length: 25 }, (_, i) => ({ score: 100 + i, sector: 1, weaponId: 'wpn_seeker', atIso: 'x' })),
      settledRunIds: Array.from({ length: 70 }, (_, i) => `run_${i}`),
      maxThreatClearedByPlane: { wpn_beam: 99, wpn_rail: 2, bogus: 3 },
      lastP1Weapon: 'wpn_rail',
      lastP2Weapon: 'not_a_weapon',
      practiceSnapshots: {
        wpn_beam: { weaponId: 'wpn_beam', weaponLevel: 9, upgradeMask: 0, modules: [] }, // invalid level → dropped
        wpn_spread: { weaponId: 'wpn_spread', weaponLevel: 2, upgradeMask: 0x200, modules: [] }, // invalid mask → dropped
        wpn_flame: { weaponId: 'wpn_flame', weaponLevel: 2, upgradeMask: 1, modules: ['sys_active_afterburner', 'bogus', 'sys_active_afterburner'] },
      },
    });
    expect(capped.profile.highScores).toHaveLength(MAX_HIGH_SCORES_V4);
    expect(capped.profile.highScores[0]?.score).toBe(124);
    expect(capped.profile.settledRunIds).toHaveLength(MAX_SETTLED_RUN_IDS_V4);
    expect(capped.profile.settledRunIds[MAX_SETTLED_RUN_IDS_V4 - 1]).toBe('run_69');
    expect(capped.profile.maxThreatClearedByPlane).toEqual({
      wpn_seeker: 0,
      wpn_beam: MAX_THREAT_RANK_V4,
      wpn_spread: 0,
      wpn_flamer: 2,
      wpn_flame: 0,
      wpn_chakram: 0,
    });
    expect(capped.profile.lastP1Weapon).toBe('wpn_flamer');
    expect(capped.profile.lastP2Weapon).toBeNull();
    expect(capped.profile.practiceSnapshots).toEqual({
      wpn_flame: { weaponId: 'wpn_flame', weaponLevel: 2, upgradeMask: 1, modules: ['sys_active_afterburner'] },
    });
    expect(capped.warnings).toContain('field_defaulted: lastP2Weapon is not a known weapon');
    expect(normalizeHighScoresV4([...profile.highScores, { score: 999_999, sector: 1, weaponId: 'wpn_seeker', atIso: 'z' }])[0]?.score).toBe(999_999);
  });

  it('11b2. a legacy 8-module practice snapshot loads as a legal Refit v2 build (unknown ids dropped, ≤ 6 bays, ≤ 1 Active)', () => {
    // A pre-Refit-v2 save: 8 bays of the retired catalog plus a few ids that survive under the new catalog.
    const legacyEight = [
      'sys_aegis_cell',
      'sys_active_echo',
      'sys_thruster_overdrive',
      'sys_active_afterburner',
      'sys_cap_graze_radar',
      'sys_hull_heavy_plating',
      'sys_util_ace_telemetry',
      'sys_ord_bay_expansion',
    ];
    const loaded = migratePracticeSnapshotV4({ weaponId: 'wpn_beam', weaponLevel: 4, upgradeMask: 0b11, modules: legacyEight });
    expect(loaded).toEqual({ weaponId: 'wpn_beam', weaponLevel: 4, upgradeMask: 0b11, modules: ['sys_active_echo', 'sys_hull_heavy_plating'] });

    // Eight valid Refit v2 ids with three Actives: the first Active wins and the list caps at 6.
    const eightValid = [
      'sys_focus_knife_edge',
      'sys_active_stasis',
      'sys_hull_reactive_armor',
      'sys_active_afterburner',
      'sys_tac_gold_rush',
      'sys_active_hijack',
      'sys_hull_ram_prow',
      'sys_tac_point_defense',
      'sys_focus_tractor',
      'sys_focus_knife_edge',
    ];
    expect(sanitizeSavedModulesV4(eightValid)).toEqual([
      'sys_focus_knife_edge',
      'sys_active_stasis',
      'sys_hull_reactive_armor',
      'sys_tac_gold_rush',
      'sys_hull_ram_prow',
      'sys_tac_point_defense',
    ]);
    expect(sanitizeSavedModulesV4('not a list')).toEqual([]);
    expect(sanitizeSavedModulesV4([42, null, 'sys_hull_graze_battery'])).toEqual(['sys_hull_graze_battery']);
    // balance-v5: the appended 18th Module is a known saved id; the retired v0.7 thruster id it took its art from still drops.
    expect(sanitizeSavedModulesV4(['sys_hull_vector_thrusters', 'sys_thruster_overdrive'])).toEqual(['sys_hull_vector_thrusters']);

    // Through the full profile loader as well.
    const res = extractProfileV4FromLegacy({
      ...createDefaultProfileV4(),
      practiceSnapshots: { wpn_spread: { weaponId: 'wpn_spread', weaponLevel: 3, upgradeMask: 0, modules: [...legacyEight, ...eightValid] } },
    });
    expect(res.profile.practiceSnapshots.wpn_spread?.modules).toEqual([
      'sys_active_echo',
      'sys_hull_heavy_plating',
      'sys_focus_knife_edge',
      'sys_hull_reactive_armor',
      'sys_tac_gold_rush',
      'sys_hull_ram_prow',
    ]);
  });

  it('11c. a future schemaVersion 5 record is reported distinctly and never normalized into V4', () => {
    const future = buildFutureV5Save();
    const res = extractProfileV4FromLegacy(future);
    expect(res.sourceVersion).toBe('future');
    expect(res.futureSchemaVersion).toBe(5);
    expect(res.warnings).toEqual(["newer_build_detected: save schemaVersion 5 is newer than this build's 4"]);
    expect(res.profile.lastP1Weapon).toBe('wpn_spread'); // unusable default, never persisted
    expect(res.profile.reachedBossIds).toEqual([]);

    expect(extractProfileV4FromLegacy({ ...createDefaultProfileV4(), schemaVersion: 99 }).futureSchemaVersion).toBe(99);
    expect(importProfileJsonV4(JSON.stringify(future))).toBeNull();
    expect(importProfileJsonV4(JSON.stringify({ format: 'fire_sharker_save', schemaVersion: 5, save: future }))).toBeNull();
  });

  it('12. corrupt / truncated / partial legacy JSON falls back cleanly without throwing', () => {
    for (const junk of [TRUNCATED_V2_SAVE_JSON, TRUNCATED_V3_SAVE_JSON, 'garbage', '', 42, [], true]) {
      const res = extractProfileV4FromLegacy(junk);
      expect(res.sourceVersion).toBe('corrupt');
      expect(res.profile.schemaVersion).toBe(4);
      expect(res.warnings[0]).toMatch(/^corrupt_reset: /);
    }
    expect(extractProfileV4FromLegacy({ schemaVersion: 'two' }).sourceVersion).toBe('corrupt');
    expect(extractProfileV4FromLegacy({ schemaVersion: 0 }).sourceVersion).toBe('corrupt');
    expect(extractProfileV4FromLegacy({}).sourceVersion).toBe('corrupt');

    // Partial V2: what exists is kept, every gap defaults.
    const partial = extractProfileV4FromLegacy(buildPartialV2Save());
    expect(partial.sourceVersion).toBe(2);
    expect(partial.profile.settledRunIds).toEqual(['partial-run-1']);
    expect(partial.profile.settings).toEqual({ ...createDefaultSettingsV4(), muted: true, screenShake: 'off' });
    expect(partial.profile.stats.bestSector1Ticks).toBe(4_321);
    expect(partial.profile.bestSectorTicks).toEqual({ sec_1_emerald_foothills: 4_321 });
    expect(partial.profile.lastP1Weapon).toBe('wpn_spread');
    expect(partial.profile.clearedBossIds).toEqual([]);

    // Wrong-typed V3: normalization never throws and keeps the valid fragments.
    const corrupt = extractProfileV4FromLegacy(buildCorruptV3Save());
    expect(corrupt.sourceVersion).toBe(3);
    const p = corrupt.profile;
    expect(p.clearedBossIds).toEqual([]);
    expect(p.reachedBossIds).toEqual(['boss_s1_colossus']);
    expect(p.maxThreatClearedByPlane.wpn_flamer).toBe(0); // maxThreatCleared -3 → 0, S6 not cleared anyway
    expect(p.bestSectorTicks).toEqual({ sec_2_azure_armada: 12_000 });
    expect(p.bestCampaignTicks).toBeNull();
    expect(p.settledRunIds).toEqual([]);
    expect(p.lastP1Weapon).toBe('wpn_spread'); // p1Loadout: 'garbage'
    expect(p.lastP2Weapon).toBe('wpn_flamer'); // p2Loadout.primaryWeaponId: 'wpn_rail'
    expect(p.coopModeEnabled).toBe(false);
    expect(p.settings).toEqual(createDefaultSettingsV4());
    expect(corrupt.warnings).toContain('field_defaulted: settings is not an object');
    expect(corrupt.warnings).toContain('field_defaulted: p1Loadout.primaryWeaponId is not a known weapon');

    // Settings clamping: out-of-range volumes/deadzone clamp, bad enums default, key bindings keep string arrays only.
    const clamped = extractProfileV4FromLegacy({
      ...buildV3SquadronSave(),
      settings: {
        ...buildCustomSettings(),
        stickDeadzone: 1.7,
        masterVolume: -0.5,
        musicVolume: 'loud',
        sfxVolume: Number.NaN,
        screenShake: 'wild',
        colorBlindMode: 3,
        graphicsQuality: 'ultra',
        displayScaleMode: null,
        keyBindings: { p1_fire: ['KeyZ', 1, null], pause: 'Escape' },
      },
    }).profile.settings;
    expect(clamped.stickDeadzone).toBe(0.95);
    expect(clamped.masterVolume).toBe(0);
    expect(clamped.musicVolume).toBe(0.6);
    expect(clamped.sfxVolume).toBe(0.8);
    expect(clamped.screenShake).toBe('full');
    expect(clamped.colorBlindMode).toBe('off');
    expect(clamped.graphicsQuality).toBe('auto');
    expect(clamped.displayScaleMode).toBe('auto'); // v0.8 default
    expect(clamped.keyBindings).toEqual({ p1_fire: ['KeyZ'] });
    expect(clamped.muted).toBe(true); // untouched fields survive
    expect(clamped.alwaysShowHitbox).toBe(true);
  });

  // Ported from the v0.8 branch's `storage.test.ts` / `storageV3.test.ts` (deleted by v0.7) into storage v4.
  it('v0.8: defaults to the auto scale mode and migrates the persisted legacy sharp_fit default to auto exactly once', () => {
    const at = '2026-12-08T10:00:00.000Z';
    const decode = (settings: unknown) =>
      extractProfileV4FromLegacy({ ...createDefaultProfileV4(at), settings }, at).profile.settings;
    expect(createDefaultSettingsV4().displayScaleMode).toBe('auto');
    expect(createDefaultSettingsV4().displayScaleModeRev).toBe(1);
    expect(createDefaultProfileV4(at).settings.displayScaleMode).toBe('auto');
    // Pre-v0.8 saves (V1–V3 and v0.7's V4) persisted the old 'sharp_fit' default with no policy revision: moved to 'auto'.
    const legacy = decode({ ...buildCustomSettings(), displayScaleMode: 'sharp_fit' });
    expect(legacy.displayScaleMode).toBe('auto');
    expect(legacy.displayScaleModeRev).toBe(1);
    const legacyV3 = extractProfileV4FromLegacy({ ...buildV3SquadronSave(), settings: { displayScaleMode: 'sharp_fit' } }, at).profile;
    expect(legacyV3.settings.displayScaleMode).toBe('auto');
    // An explicit legacy 'integer' choice is kept.
    expect(decode({ displayScaleMode: 'integer' }).displayScaleMode).toBe('integer');
    // Once migrated, an explicit 'sharp_fit' choice survives every later load.
    const chosen = decode({ displayScaleMode: 'sharp_fit', displayScaleModeRev: 1 });
    expect(chosen.displayScaleMode).toBe('sharp_fit');
    expect(decode(chosen).displayScaleMode).toBe('sharp_fit');
    // Unknown values fall back to the default.
    expect(decode({ displayScaleMode: 'stretch' }).displayScaleMode).toBe('auto');
  });

  it('v0.8: player-fire opacity defaults to 100% and is clamped to 50–100% (two decimals)', () => {
    const at = '2026-12-08T10:00:00.000Z';
    const decode = (settings: unknown) =>
      extractProfileV4FromLegacy({ ...createDefaultProfileV4(at), settings }, at).profile.settings;
    expect(createDefaultSettingsV4().playerFireOpacity).toBe(1);
    expect(decode({}).playerFireOpacity).toBe(1); // absent on legacy saves
    expect(decode({ playerFireOpacity: 0.8 }).playerFireOpacity).toBe(0.8);
    expect(decode({ playerFireOpacity: 0.2 }).playerFireOpacity).toBe(0.5);
    expect(decode({ playerFireOpacity: 1.7 }).playerFireOpacity).toBe(1);
    expect(decode({ playerFireOpacity: 0.654 }).playerFireOpacity).toBe(0.65);
    const bad = extractProfileV4FromLegacy({ ...createDefaultProfileV4(at), settings: { playerFireOpacity: 'dim' } }, at);
    expect(bad.profile.settings.playerFireOpacity).toBe(1);
    expect(bad.warnings).toContain('field_defaulted: settings.playerFireOpacity is not a number');
    // A customised V4 profile round-trips both v0.8 fields unchanged.
    const custom = { ...buildDecodedCustomSettings(), playerFireOpacity: 0.7 };
    expect(decode(custom)).toEqual(custom);
  });

  // c1 (v0.8 D12): CRT / scanline presentation setting.
  it('v0.8 c1: CRT mode defaults to off, migrates absent/corrupt values to off and round-trips a choice', () => {
    const at = '2026-12-09T10:00:00.000Z';
    const decode = (settings: unknown) =>
      extractProfileV4FromLegacy({ ...createDefaultProfileV4(at), settings }, at).profile.settings;
    expect(createDefaultSettingsV4().crtMode).toBe('off');
    expect(decode({}).crtMode).toBe('off'); // absent on every pre-c1 save
    expect(decode(buildCustomSettings()).crtMode).toBe('off'); // full v0.7 settings record
    expect(decode({ crtMode: 'scanlines' }).crtMode).toBe('scanlines');
    expect(decode({ crtMode: 'crt' }).crtMode).toBe('crt');
    const bad = extractProfileV4FromLegacy({ ...createDefaultProfileV4(at), settings: { crtMode: 'trinitron' } }, at);
    expect(bad.profile.settings.crtMode).toBe('off');
    expect(bad.warnings).toContain('field_defaulted: settings.crtMode is not a valid value');
    const chosen = { ...buildDecodedCustomSettings(), crtMode: 'crt' as const };
    expect(decode(chosen)).toEqual(chosen);
  });
  // end c1

  it('JSON export / import round-trips a V4 profile and accepts legacy exports', () => {
    const profile = recordPracticeBuildSnapshot(
      { ...createDefaultProfileV4('2026-06-01T00:00:00.000Z'), lastP1Weapon: 'wpn_seeker' },
      { weaponId: 'wpn_seeker', weaponLevel: 2, upgradeMask: 0, modules: [] },
    );
    const roundTrip = importProfileJsonV4(exportProfileJsonV4(profile));
    expect(roundTrip).toEqual(profile);
    expect(JSON.parse(exportProfileJsonV4(profile)).schemaVersion).toBe(4);

    const legacyImport = importProfileJsonV4(JSON.stringify({ format: 'fire_sharker_save', schemaVersion: 3, save: buildV3SquadronSave() }));
    expect(legacyImport?.lastP1Weapon).toBe('wpn_flamer');
    expect(importProfileJsonV4('{not json')).toBeNull();
    expect(importProfileJsonV4('null')).toBeNull();
  });
});

/* ================================================================== */
/* IndexedDB — non-destructive DB v1 / v2 / v3 → v4 upgrades            */
/* ================================================================== */

describe('IndexedDBStorageV4 — non-destructive DB v1/v2/v3 → v4 upgrades', () => {
  it('1. fresh install opens DB v4, persists a valid default ProfileSaveV4 under profile_v4 and nothing else', async () => {
    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(storage.isDurable).toBe(true);
    expect(storage.durabilityWarning).toBeNull();
    expect(storage.upgradeNotices).toEqual([]);
    expect(storage.retiredCheckpointNotice).toBeNull();
    expect(await storage.loadProfile()).toBeNull();

    const res = await storage.commitProfileMutation((current) => current);
    expect(res.ok).toBe(true);
    const profile = res.profile;
    expect(profile.schemaVersion).toBe(4);
    expect(profile.writerBuild).toBe('0.7.0');
    expect(Object.keys(profile.settings).sort()).toEqual([...SETTINGS_KEYS].sort());
    expect(profile.settings).toEqual(createDefaultSettingsV4());
    expect(profile.arcadePureDefault).toBe(false);
    for (const plane of PLANE_IDS) expect(profile.maxThreatClearedByPlane[plane]).toBe(0);
    expect(await storage.loadProfile()).toEqual(profile);

    const raw = await readRawIndexedDb();
    expect(raw.version).toBe(PROFILE_DB_VERSION);
    expect(raw.version).toBe(4);
    expect(Object.keys(raw.records)).toEqual([PROFILE_V4_KEY]);
    expect(raw.records[PROFILE_V4_KEY]).toEqual(profile);
  });

  it('2. V1 IDB upgrade (DB v1 → v4): wpn_rail → wpn_flamer, 14 settings, legacy checkpoint retired with notice, archives byte-identical', async () => {
    const seeded = buildV1IdbRecords(LIVE);
    const v1 = buildV1SquadronSave();
    await seedIndexedDb(seeded.idbVersion, seeded.records);

    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(storage.isDurable).toBe(true);
    expect(noticeKinds(storage)).toEqual(['migrated_v1', 'retired_legacy_checkpoint']);
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);

    const profile = await storage.loadProfile();
    expect(profile).not.toBeNull();
    expect(profile!.lastP1Weapon).toBe('wpn_flamer');
    expect(profile!.lastP2Weapon).toBe('wpn_spread');
    expect(profile!.settings).toEqual(buildDecodedCustomSettings());
    expect(Object.keys(profile!.settings)).toHaveLength(17); // c1: + crtMode
    expect(profile!.clearedBossIds).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought']);
    expect(profile!.reachedBossIds).toEqual(['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress']);
    expect(profile!.bestSectorTicks).toEqual({ sec_1_emerald_foothills: 9_500 });
    expect(profile!.settledRunIds).toEqual(['v1-run-001', 'v1-run-002']);
    expect(profile!.stats).toEqual(v1.stats);
    expect(profile!.coopModeEnabled).toBe(true);
    expect(await storage.loadCheckpoint(LIVE)).toBeNull();

    const raw = await readRawIndexedDb();
    expect(raw.version).toBe(4);
    // The V1 record is a read-only archive: byte-identical, no backup records are created, no legacy key rewritten.
    expect(bytes(raw.records[LEGACY_SQUADRON_SAVE_KEY])).toBe(bytes(v1));
    expect(raw.records[LEGACY_SQUADRON_SAVE_KEY]).toEqual(v1);
    expect(raw.records[LEGACY_SQUADRON_BACKUP_V1_KEY]).toBeUndefined();
    expect(raw.records[LEGACY_SQUADRON_BACKUP_V2_KEY]).toBeUndefined();
    expect(raw.records[RUN_CHECKPOINT_KEY]).toBeUndefined();
    expect(raw.records[PROFILE_V4_KEY]).toEqual(profile);

    // A later profile write leaves the archive untouched.
    await storage.commitProfileMutation((cur) => ({ ...cur, arcadePureDefault: true }));
    const after = await readRawIndexedDb();
    expect(bytes(after.records[LEGACY_SQUADRON_SAVE_KEY])).toBe(bytes(v1));
    expect((after.records[PROFILE_V4_KEY] as ProfileSaveV4).arcadePureDefault).toBe(true);
  });

  it('3. V2 IDB upgrade (DB v2 → v4): unlockedBossPractice unioned into reachedBossIds, Threat grandfathered onto lastP1Weapon, both archives preserved', async () => {
    const seeded = buildV2IdbRecords(LIVE);
    const v2 = buildV2SquadronSave();
    const v1Backup = buildV1SquadronSave();
    // The golden V2 cleared S1–S4; add the S6 clear so the grandfathering rule is exercised end-to-end.
    const v2WithFinalClear = { ...v2, clearedBossIds: [...v2.clearedBossIds, 'boss_s6_otakebi'] };
    await seedIndexedDb(seeded.idbVersion, { ...seeded.records, [LEGACY_SQUADRON_SAVE_KEY]: v2WithFinalClear });

    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(noticeKinds(storage)).toEqual(['migrated_v2', 'retired_legacy_checkpoint']);
    expect(storage.upgradeNotices[0]?.detail).toContain('threat_grandfathered: legacy maxThreatCleared 3 attributed to wpn_flamer');

    const profile = await storage.loadProfile();
    expect(profile!.lastP1Weapon).toBe('wpn_flamer');
    expect(profile!.maxThreatClearedByPlane.wpn_flamer).toBe(3);
    expect(profile!.reachedBossIds).toEqual([...CORE_BOSSES]);
    expect(profile!.bestCampaignTicks).toBe(96_400);
    expect(profile!.settings).toEqual(buildDecodedCustomSettings());

    const raw = await readRawIndexedDb();
    expect(raw.version).toBe(4);
    expect(bytes(raw.records[LEGACY_SQUADRON_SAVE_KEY])).toBe(bytes(v2WithFinalClear));
    expect(bytes(raw.records[LEGACY_SQUADRON_BACKUP_V1_KEY])).toBe(bytes(v1Backup));
    expect(raw.records[LEGACY_SQUADRON_BACKUP_V2_KEY]).toBeUndefined();
    expect(raw.records[RUN_CHECKPOINT_KEY]).toBeUndefined();
    expect(raw.records[PROFILE_V4_KEY]).toEqual(profile);
  });

  it('4. V3 IDB upgrade (DB v3 → v4): dormant layers dropped, scores/ticks/ledger/settings/coop preserved, squadron_save archive byte-identical', async () => {
    const seeded = buildV3IdbRecords(LIVE);
    const v3 = buildV3SquadronSave();
    await seedIndexedDb(seeded.idbVersion, seeded.records);

    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(noticeKinds(storage)).toEqual(['migrated_v3', 'retired_legacy_checkpoint']);

    const profile = await storage.loadProfile();
    expect(profile!.schemaVersion).toBe(4);
    expect(profile!.lastP1Weapon).toBe('wpn_flamer');
    expect(profile!.lastP2Weapon).toBe('wpn_beam');
    expect(profile!.highScores).toEqual([]);
    expect(profile!.bestSectorTicks).toEqual(v3.bestSectorTicks);
    expect(profile!.bestCampaignTicks).toBe(88_500);
    expect(profile!.settledRunIds).toEqual(v3.settledRunIds);
    expect(profile!.settings).toEqual(buildDecodedCustomSettings());
    expect(profile!.coopModeEnabled).toBe(true);
    expect(profile!.lastCampaignMode).toBe('core');
    expect(profile!.clearedBossIds).toEqual([...CORE_BOSSES]);
    expect(profile!.maxThreatClearedByPlane.wpn_flamer).toBe(5);
    for (const key of ['mirrorRanks', 'salvage', 'unlockedLiveries', 'contracts']) expect(profile!).not.toHaveProperty(key);

    const raw = await readRawIndexedDb();
    expect(raw.version).toBe(4);
    expect(bytes(raw.records[LEGACY_SQUADRON_SAVE_KEY])).toBe(bytes(v3));
    expect(bytes(raw.records[LEGACY_SQUADRON_BACKUP_V1_KEY])).toBe(bytes(buildV1SquadronSave()));
    expect(bytes(raw.records[LEGACY_SQUADRON_BACKUP_V2_KEY])).toBe(bytes(buildV2SquadronSave()));
    expect(raw.records[RUN_CHECKPOINT_KEY]).toBeUndefined();
  });

  it('5. v0.4 V3 variant (DB v3): wpn_rail loadouts map onto wpn_flamer and Threat 5 grandfathers, mirror_dual_hardpoint dropped', async () => {
    const legacyV04 = buildLegacyV04V3SquadronSave();
    await seedIndexedDb(3, {
      [LEGACY_SQUADRON_SAVE_KEY]: legacyV04,
      [RUN_CHECKPOINT_KEY]: buildV3RunCheckpoint(STALE),
    });
    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(noticeKinds(storage)).toEqual(['migrated_v3', 'retired_legacy_checkpoint']);
    const profile = await storage.loadProfile();
    expect(profile!.lastP1Weapon).toBe('wpn_flamer');
    expect(profile!.lastP2Weapon).toBe('wpn_beam');
    expect(profile!.maxThreatClearedByPlane.wpn_flamer).toBe(5);
    expect(profile!.updatedAtIso).toBe(FIXTURE_TIMESTAMPS.legacyV04V3UpdatedAtIso);
    expect(bytes((await readRawIndexedDb()).records[LEGACY_SQUADRON_SAVE_KEY])).toBe(bytes(legacyV04));
  });

  it('8. legacy V1/V2/V3 run_checkpoint records are deleted cleanly with RETIRED_LEGACY_CHECKPOINT_NOTICE_V4 and never tombstone the profile', async () => {
    const cases = [
      { name: 'V1', cp: buildV1RunCheckpoint(LIVE), runId: CHECKPOINT_RUN_IDS.v1 },
      { name: 'V2', cp: buildV2RunCheckpoint(LIVE), runId: CHECKPOINT_RUN_IDS.v2 },
      { name: 'V3 (live on v0.5)', cp: buildV3RunCheckpoint(LIVE), runId: CHECKPOINT_RUN_IDS.v3 },
      { name: 'V3 (stale v0.4)', cp: buildV3RunCheckpoint(STALE), runId: CHECKPOINT_RUN_IDS.v3 },
    ];
    for (const c of cases) {
      const v3 = buildV3SquadronSave();
      await seedIndexedDb(3, { [LEGACY_SQUADRON_SAVE_KEY]: v3, [RUN_CHECKPOINT_KEY]: c.cp });
      const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
      expect(storage.retiredCheckpointNotice, c.name).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);
      expect(noticeKinds(storage).filter((k) => k === 'retired_legacy_checkpoint'), c.name).toHaveLength(1);
      expect(storage.upgradeNotices.find((n) => n.kind === 'retired_legacy_checkpoint')?.detail, c.name).toContain(`schemaVersion ${c.cp.schemaVersion}`);
      expect(await storage.peekCheckpoint(), c.name).toBeNull();
      expect(await storage.loadCheckpoint(LIVE), c.name).toBeNull();
      expect(await storage.consumeCheckpointForResume(c.runId), c.name).toBeNull();
      const raw = await readRawIndexedDb();
      expect(raw.records[RUN_CHECKPOINT_KEY], c.name).toBeUndefined();
      expect((raw.records[PROFILE_V4_KEY] as ProfileSaveV4).settledRunIds, c.name).toEqual(v3.settledRunIds);
      storage.close();
    }

    // A legacy checkpoint meeting an already-v4 database (downgrade / re-upgrade) is retired on load too.
    const profile = createDefaultProfileV4('2026-12-08T00:00:00.000Z');
    await seedIndexedDb(4, { [PROFILE_V4_KEY]: profile, [RUN_CHECKPOINT_KEY]: buildV2RunCheckpoint(STALE) });
    const late = track(await IndexedDBStorageV4.open({ arbitrationMs: 5 }));
    expect(late.retiredCheckpointNotice).toBeNull();
    expect(await late.loadCheckpoint(LIVE)).toBeNull();
    expect(late.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);
    expect(noticeKinds(late)).toEqual(['retired_legacy_checkpoint']);
    expect((await readRawIndexedDb()).records[RUN_CHECKPOINT_KEY]).toBeUndefined();
  });

  it('10. mid-upgrade failure rolls the DB back to v3 with every pre-existing record intact, then succeeds idempotently on reopen', async () => {
    const seeded = buildV3IdbRecords(LIVE);
    await seedIndexedDb(seeded.idbVersion, seeded.records);

    await expect(
      IndexedDBStorageV4.open({
        arbitrationMs: 5,
        onUpgradeHook: () => {
          throw new Error('simulated quota exceeded during upgrade');
        },
      }),
    ).rejects.toThrow(/quota exceeded/);

    // The versionchange transaction aborted: still DB v3, no profile_v4, archives & checkpoint untouched.
    const untouched = await readRawIndexedDb();
    expect(untouched.version).toBe(3);
    expect(untouched.records[PROFILE_V4_KEY]).toBeUndefined();
    for (const key of [LEGACY_SQUADRON_SAVE_KEY, LEGACY_SQUADRON_BACKUP_V1_KEY, LEGACY_SQUADRON_BACKUP_V2_KEY, RUN_CHECKPOINT_KEY]) {
      expect(untouched.records[key], key).toEqual(seeded.records[key]);
    }

    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(storage.isDurable).toBe(true);
    expect(noticeKinds(storage)).toEqual(['migrated_v3', 'retired_legacy_checkpoint']);
    expect((await storage.loadProfile())?.lastP1Weapon).toBe('wpn_flamer');
    expect((await readRawIndexedDb()).version).toBe(4);
  });

  it('11a. a future schemaVersion 5 save aborts the DB v2 upgrade in place with the distinct newer-build warning', async () => {
    const seeded = buildFutureV5IdbRecords();
    const future = buildFutureV5Save();
    const cp = buildV3RunCheckpoint(STALE);
    await seedIndexedDb(seeded.idbVersion, seeded.records);

    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(storage.isDurable).toBe(false);
    expect(storage.durabilityWarning).toBe(newerBuildWarningV4('save schemaVersion 5'));
    expect(storage.durabilityWarning).toContain('newer Fire Sharker build');
    expect(storage.durabilityWarning).not.toContain('could not be read');
    expect(storage.durabilityWarning).not.toContain('upgrade to v0.7 failed');
    expect(noticeKinds(storage)).toEqual(['newer_build_detected']);

    // Writes against the memory fallback never reach the newer build's database.
    await storage.commitProfileMutation((cur) => ({ ...cur, arcadePureDefault: true }));
    const raw = await readRawIndexedDb();
    expect(raw.version).toBe(2);
    expect(raw.records[LEGACY_SQUADRON_SAVE_KEY]).toEqual(future);
    expect(bytes(raw.records[LEGACY_SQUADRON_SAVE_KEY])).toBe(bytes(future));
    expect(raw.records[RUN_CHECKPOINT_KEY]).toEqual(cp);
    expect(raw.records[PROFILE_V4_KEY]).toBeUndefined();
  });

  it('11d. a newer-build profile_v4 inside an already-v4 database is reported and never overwritten by any mutation', async () => {
    const futureProfile = { ...createDefaultProfileV4('2027-03-01T00:00:00.000Z'), schemaVersion: 5, lastP1Weapon: 'wpn_beam' };
    await seedIndexedDb(4, { [PROFILE_V4_KEY]: futureProfile });
    const storage = track(await IndexedDBStorageV4.open({ arbitrationMs: 5 }));
    expect(storage.isDurable).toBe(true);
    expect(await storage.loadProfile()).toBeNull();
    expect(noticeKinds(storage)).toEqual(['newer_build_detected']);

    const refused = await storage.commitProfileMutation((cur) => ({ ...cur, arcadePureDefault: true }));
    expect(refused.ok).toBe(false);
    expect(refused.reason).toBe('newer_build');
    expect(refused.profile.arcadePureDefault).toBe(false);
    await expect(storage.saveProfile(createDefaultProfileV4())).rejects.toThrow(/newer build/);
    const cpRes = await storage.commitSectorCheckpoint({ checkpoint: makeCheckpointV4('run_x'), profile: createDefaultProfileV4() });
    expect(cpRes.ok).toBe(false);
    if (!cpRes.ok) expect(cpRes.conflict).toBe('newer_build');

    const raw = await readRawIndexedDb();
    expect(raw.records[PROFILE_V4_KEY]).toEqual(futureProfile);
    expect(raw.records[RUN_CHECKPOINT_KEY]).toBeUndefined();
  });

  it('12. a corrupt legacy record in DB v3 resets the profile cleanly (corrupt_reset) while the damaged archive is kept and the legacy checkpoint retired', async () => {
    await seedIndexedDb(3, {
      [LEGACY_SQUADRON_SAVE_KEY]: TRUNCATED_V2_SAVE_JSON,
      [LEGACY_SQUADRON_BACKUP_V1_KEY]: buildV1SquadronSave(),
      [RUN_CHECKPOINT_KEY]: buildV3RunCheckpoint(STALE),
    });
    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(storage.isDurable).toBe(true);
    expect(noticeKinds(storage)).toEqual(['corrupt_reset', 'retired_legacy_checkpoint']);
    const profile = await storage.loadProfile();
    expect(profile).toEqual(createDefaultProfileV4(profile!.updatedAtIso));
    const raw = await readRawIndexedDb();
    expect(raw.records[LEGACY_SQUADRON_SAVE_KEY]).toBe(TRUNCATED_V2_SAVE_JSON);
    expect(bytes(raw.records[LEGACY_SQUADRON_BACKUP_V1_KEY])).toBe(bytes(buildV1SquadronSave()));
    expect(raw.records[RUN_CHECKPOINT_KEY]).toBeUndefined();
  });
});

/* ================================================================== */
/* BUG-113 — corrupt live 'profile_v4'                                 */
/* ================================================================== */

describe('a corrupt live profile_v4 is archived and reset (BUG-113)', () => {
  const damaged = { ...createDefaultProfileV4(), schemaVersion: 'four', highScores: [{ score: 9_000 }] };

  it.each<[string, unknown]>([['truncated JSON', '{"schemaVersion":4,"sett'], ['a bad schemaVersion', damaged]])(
    'IndexedDB: %s keeps the raw payload, resets durably and reports once', async (_name, raw) => {
      const checkpoint = makeCheckpointV4('survivor');
      await seedIndexedDb(PROFILE_DB_VERSION, { [PROFILE_V4_KEY]: raw, [RUN_CHECKPOINT_KEY]: checkpoint });
      const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
      // Readonly paths look at the damaged record without touching it.
      expect(await storage.peekCheckpoint()).toEqual(checkpoint);
      expect(await storage.loadCheckpoint(LIVE)).toEqual(checkpoint);
      expect((await readRawIndexedDb()).records[PROFILE_V4_KEY]).toEqual(raw);
      expect(storage.upgradeNotices).toEqual([]);

      const profile = (await storage.loadProfile())!;
      expect(profile).toEqual(createDefaultProfileV4(profile.updatedAtIso));
      expect(storage).toMatchObject({ isDurable: true, durabilityWarning: null });
      expect(noticeKinds(storage)).toEqual(['corrupt_reset']);
      expect((await readRawIndexedDb()).records).toEqual({
        [PROFILE_V4_KEY]: profile, [PROFILE_V4_CORRUPT_KEY]: raw, [RUN_CHECKPOINT_KEY]: checkpoint,
      });

      expect((await storage.commitProfileMutation((p) => ({ ...p, lastP1Weapon: 'wpn_beam' }))).ok).toBe(true);
      storage.close();
      const reopened = track(await createStorageAdapterV4({ tauriBridge: null }));
      expect((await reopened.loadProfile())!.lastP1Weapon).toBe('wpn_beam');
      expect(reopened.upgradeNotices).toEqual([]);
      expect((await readRawIndexedDb()).records[PROFILE_V4_CORRUPT_KEY]).toEqual(raw);
    });

  it('IndexedDB: a write that meets the damaged record first archives it in the same transaction', async () => {
    await seedIndexedDb(PROFILE_DB_VERSION, { [PROFILE_V4_KEY]: damaged });
    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    const next = { ...createDefaultProfileV4('2026-12-08T00:00:00.000Z'), lastP1Weapon: 'wpn_beam' as const };
    await storage.saveProfile(next);
    expect((await readRawIndexedDb()).records).toEqual({ [PROFILE_V4_KEY]: next, [PROFILE_V4_CORRUPT_KEY]: damaged });
    expect(noticeKinds(storage)).toEqual(['corrupt_reset']);
  });

  it('IndexedDB: a throwing mutator rolls the reset back and reports nothing', async () => {
    await seedIndexedDb(PROFILE_DB_VERSION, { [PROFILE_V4_KEY]: damaged });
    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    await expect(storage.commitProfileMutation(() => { throw new Error('mutator failed'); })).rejects.toThrow('mutator failed');
    expect(storage.upgradeNotices).toEqual([]);
    expect((await readRawIndexedDb()).records).toEqual({ [PROFILE_V4_KEY]: damaged });

    // A refused mutation still commits the reset, so that one is reported.
    expect((await storage.commitProfileMutation(() => null)).ok).toBe(false);
    expect(noticeKinds(storage)).toEqual(['corrupt_reset']);
    expect((await readRawIndexedDb()).records[PROFILE_V4_CORRUPT_KEY]).toEqual(damaged);
  });

  it('IndexedDB: the version upgrade archives a damaged profile_v4 too', async () => {
    await seedIndexedDb(3, { [PROFILE_V4_KEY]: damaged });
    const storage = track(await createStorageAdapterV4({ tauriBridge: null }));
    expect(noticeKinds(storage)).toEqual(['corrupt_reset']);
    const { records } = await readRawIndexedDb();
    expect(records[PROFILE_V4_CORRUPT_KEY]).toEqual(damaged);
    expect(records[PROFILE_V4_KEY]).toMatchObject({ schemaVersion: 4, highScores: [] });
  });

  it('Tauri: the archive is written with the reset and survives later writes and restarts', async () => {
    const mock = new MockFileStore();
    const checkpoint = makeCheckpointV4('survivor');
    const envelope = {
      formatVersion: FILE_STORE_FORMAT_VERSION_V4, profile: damaged, checkpoint, squadron: null, backupV1: null, backupV2: null,
    };
    mock.primary = JSON.stringify(envelope);
    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(storage).toMatchObject({ isDurable: true, durabilityWarning: null });
    expect(noticeKinds(storage)).toEqual(['corrupt_reset']);
    expect(mock.writeCount).toBe(1);
    const profile = await storage.loadProfile();
    expect(mock.envelope()).toEqual({ ...envelope, profile, profileCorrupt: damaged });
    expect(profile).toEqual(createDefaultProfileV4(profile!.updatedAtIso));

    expect((await storage.commitProfileMutation((p) => ({ ...p, lastP1Weapon: 'wpn_beam' }))).ok).toBe(true);
    storage.close();
    const reopened = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect((await reopened.loadProfile())!.lastP1Weapon).toBe('wpn_beam');
    expect(reopened.upgradeNotices).toEqual([]);
    expect(mock.envelope().profileCorrupt).toEqual(damaged);
    expect(mock.writeCount).toBe(2);
  });

  it('Tauri: an envelope the native side recovered from its backup loads without a reset', async () => {
    const mock = new MockFileStore();
    const checkpoint = makeCheckpointV4('survivor');
    const profile = { ...createDefaultProfileV4('2026-12-08T00:00:00.000Z'), lastP1Weapon: 'wpn_beam' as const };
    mock.primary = JSON.stringify({ formatVersion: FILE_STORE_FORMAT_VERSION_V4, profile, checkpoint, profileCorrupt: damaged });
    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(await storage.loadProfile()).toEqual(profile);
    expect(await storage.loadCheckpoint(LIVE)).toEqual(checkpoint);
    expect(storage.upgradeNotices).toEqual([]);
    await storage.commitProfileMutation((p) => ({ ...p, lastP1Weapon: 'wpn_flamer' }));
    expect(mock.envelope()).toMatchObject({ profileCorrupt: damaged, checkpoint: { runId: 'survivor' } });
  });

  it('Tauri: when the archive cannot be written the damaged file stays untouched', async () => {
    const mock = new MockFileStore();
    const before = JSON.stringify({ formatVersion: FILE_STORE_FORMAT_VERSION_V4, profile: damaged });
    mock.primary = before;
    mock.failNextWrite = true;
    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(storage).toMatchObject({ isDurable: false, durabilityWarning: FILE_STORE_UPGRADE_FALLBACK_WARNING_V4 });
    expect(mock.primary).toBe(before);
  });
});

/* ================================================================== */
/* Tauri — envelope format 2 / 3 → 4                                   */
/* ================================================================== */

describe('TauriFileStorageV4 — format-2 / format-3 envelopes → format 4', () => {
  it('6. format-2 envelope (V2 + backupV1 + V2 checkpoint) → v4: squadron & backupV1 byte-identical across later writes, checkpoint retired', async () => {
    const mock = new MockFileStore();
    const v2Envelope = buildTauriFileStoreV2Envelope();
    const v2 = v2Envelope.squadron;
    const v1Backup = v2Envelope.backupV1;
    mock.primary = serializeTauriEnvelope(v2Envelope);

    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(storage.isDurable).toBe(true);
    expect(storage.durabilityWarning).toBeNull();
    expect(noticeKinds(storage)).toEqual(['migrated_v2', 'retired_legacy_checkpoint']);
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);

    const profile = await storage.loadProfile();
    expect(profile!.lastP1Weapon).toBe('wpn_flamer');
    expect(profile!.lastP2Weapon).toBe('wpn_seeker');
    expect(profile!.settings).toEqual(buildDecodedCustomSettings());
    expect(profile!.bestCampaignTicks).toBe(96_400);

    let env = mock.envelope();
    expect(env.formatVersion).toBe(FILE_STORE_FORMAT_VERSION_V4);
    expect(env.formatVersion).toBe(4);
    // Record-level byte equality: the legacy records are archived exactly as written by v0.4.
    expect(bytes(env.squadron)).toBe(bytes(v2));
    expect(bytes(env.backupV1)).toBe(bytes(v1Backup));
    expect(env.backupV2).toBeNull(); // no new archive record is fabricated
    expect(env.checkpoint).toBeNull();
    expect(env.profile).toEqual(profile);

    // A later profile write keeps every legacy record byte-identical.
    await storage.commitProfileMutation((cur) => ({ ...cur, arcadePureDefault: true }));
    env = mock.envelope();
    expect(bytes(env.squadron)).toBe(bytes(v2));
    expect(bytes(env.backupV1)).toBe(bytes(v1Backup));
    expect((env.profile as ProfileSaveV4).arcadePureDefault).toBe(true);
    expect(mock.writeCount).toBe(2);
  });

  it('7. format-3 envelope (V3 + backupV1 + backupV2 + V3 checkpoint) → v4: all three legacy records byte-identical', async () => {
    const mock = new MockFileStore();
    const v3Envelope = buildTauriFileStoreV3Envelope();
    const v3 = v3Envelope.squadron;
    const v1Backup = v3Envelope.backupV1;
    const v2Backup = v3Envelope.backupV2;
    mock.primary = serializeTauriEnvelope(v3Envelope);

    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(noticeKinds(storage)).toEqual(['migrated_v3', 'retired_legacy_checkpoint']);
    const profile = await storage.loadProfile();
    expect(profile!.lastP1Weapon).toBe('wpn_flamer');
    expect(profile!.maxThreatClearedByPlane.wpn_flamer).toBe(5);
    expect(profile!.settledRunIds).toEqual(['v3-run-001', 'v3-run-002', 'v3-run-003', 'v3-run-004', 'v3-run-005']);

    const env = mock.envelope();
    expect(env.formatVersion).toBe(4);
    expect(bytes(env.squadron)).toBe(bytes(v3));
    expect(bytes(env.backupV1)).toBe(bytes(v1Backup));
    expect(bytes(env.backupV2)).toBe(bytes(v2Backup));
    expect(env.checkpoint).toBeNull();
    expect(env.profile).toEqual(profile);
  });

  it('a canonical format-4 envelope opens in place (no rewrite) and keeps its legacy archives', async () => {
    const mock = new MockFileStore();
    const v3 = buildV3SquadronSave();
    const profile = { ...createDefaultProfileV4('2026-12-08T00:00:00.000Z'), lastP1Weapon: 'wpn_beam' as const };
    const cp = makeCheckpointV4('run_live');
    mock.primary = JSON.stringify({ formatVersion: 4, profile, checkpoint: cp, squadron: v3, backupV1: null, backupV2: null });

    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(storage.upgradeNotices).toEqual([]);
    expect(storage.retiredCheckpointNotice).toBeNull();
    expect(mock.writeCount).toBe(0);
    expect(await storage.loadProfile()).toEqual(profile);
    expect(await storage.peekCheckpoint()).toEqual(cp);
    expect(bytes(mock.envelope().squadron)).toBe(bytes(v3));
  });

  it('8. legacy V1/V2/V3 checkpoints in a format-3 envelope are retired with the notice; corrupt checkpoints silently', async () => {
    const legacyCases = [
      { cp: buildV1RunCheckpoint(LIVE), schema: 1 },
      { cp: buildV2RunCheckpoint(LIVE), schema: 2 },
      { cp: buildV3RunCheckpoint(LIVE), schema: 3 },
      { cp: buildV3RunCheckpoint(STALE), schema: 3 },
    ];
    for (const c of legacyCases) {
      const mock = new MockFileStore();
      mock.primary = serializeTauriEnvelope(buildTauriFileStoreV3Envelope({ checkpoint: c.cp }));
      const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
      expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);
      expect(storage.upgradeNotices.find((n) => n.kind === 'retired_legacy_checkpoint')?.detail).toContain(`schemaVersion ${c.schema}`);
      expect(mock.envelope().checkpoint).toBeNull();
      expect(await storage.loadCheckpoint(LIVE)).toBeNull();
      storage.close();
    }

    const mock = new MockFileStore();
    mock.primary = serializeTauriEnvelope(buildTauriFileStoreV3Envelope({ checkpoint: 'garbage' }));
    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(storage.retiredCheckpointNotice).toBeNull();
    expect(noticeKinds(storage)).toEqual(['migrated_v3']);
    expect(mock.envelope().checkpoint).toBeNull();
  });

  it('10. a failed upgrade write leaves the file untouched and falls back with the upgrade warning; reopen succeeds', async () => {
    const mock = new MockFileStore();
    const original = serializeTauriEnvelope(buildTauriFileStoreV3Envelope());
    mock.primary = original;
    mock.failNextWrite = true;

    const fallback = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(fallback.isDurable).toBe(false);
    expect(fallback.durabilityWarning).toBe(FILE_STORE_UPGRADE_FALLBACK_WARNING_V4);
    expect(mock.primary).toBe(original);
    fallback.close();

    const recovered = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(recovered.isDurable).toBe(true);
    expect(noticeKinds(recovered)).toEqual(['migrated_v3', 'retired_legacy_checkpoint']);
    expect(mock.envelope().formatVersion).toBe(4);
  });

  it('11b. a format-3 envelope from a newer build (schemaVersion 5) falls back with the distinct warning, 0 writes, file untouched', async () => {
    const mock = new MockFileStore();
    const original = serializeTauriEnvelope(buildFutureV5TauriEnvelope());
    mock.primary = original;

    const storage = track(await createStorageAdapterV4({ tauriBridge: mock.bridge }));
    expect(storage.isDurable).toBe(false);
    expect(storage.durabilityWarning).toBe(newerBuildWarningV4('save schemaVersion 5'));
    expect(storage.durabilityWarning).not.toBe(FILE_STORE_CORRUPT_WARNING_V4);
    expect(noticeKinds(storage)).toEqual(['newer_build_detected']);
    await storage.commitProfileMutation((cur) => cur);
    expect(mock.primary).toBe(original);
    expect(mock.writeCount).toBe(0);

    // A newer envelope format is a newer build too.
    const mockFmt = new MockFileStore();
    const newerDoc = JSON.stringify({ formatVersion: 5, profile: null, checkpoint: null });
    mockFmt.primary = newerDoc;
    await expect(TauriFileStorageV4.open(mockFmt.bridge)).rejects.toThrow(/store format version 5/);
    expect(mockFmt.primary).toBe(newerDoc);
    expect(mockFmt.writeCount).toBe(0);
  });

  it.each(['returned', 'threw'])('rejects a transaction handle used after its callback %s', async (exit) => {
    const mock = new MockFileStore();
    const store = new FileTxStoreV4(tauriFileStoreBridgeV4(mock.bridge));
    const checkpoint = { runId: 'committed' };
    await store.transaction('readwrite', (tx) => tx.put(RUN_CHECKPOINT_KEY, checkpoint));
    let escaped!: TxHandle;
    const run = store.transaction('readwrite', async (tx) => {
      escaped = tx;
      await tx.put(RUN_CHECKPOINT_KEY, checkpoint);
      if (exit === 'threw') throw new Error('callback failed');
    });
    if (exit === 'threw') await expect(run).rejects.toThrow('callback failed');
    else await run;
    await expect(escaped.get(RUN_CHECKPOINT_KEY)).rejects.toThrow(/after its transaction settled/);
    await expect(escaped.put(RUN_CHECKPOINT_KEY, { runId: 'escaped' })).rejects.toThrow(/after its transaction settled/);
    await expect(escaped.delete(RUN_CHECKPOINT_KEY)).rejects.toThrow(/after its transaction settled/);
    expect(await store.transaction('readonly', (tx) => tx.get(RUN_CHECKPOINT_KEY))).toEqual(checkpoint);
    expect(mock.envelope().checkpoint).toEqual(checkpoint);
    expect(mock.writeCount).toBe(1);
  });

  it('rejects writes inside a readonly desktop transaction', async () => {
    const mock = new MockFileStore();
    const store = new FileTxStoreV4(tauriFileStoreBridgeV4(mock.bridge));
    const checkpoint = { runId: 'committed' };
    await store.transaction('readwrite', (tx) => tx.put(RUN_CHECKPOINT_KEY, checkpoint));
    await expect(store.transaction('readonly', (tx) => tx.put(RUN_CHECKPOINT_KEY, { runId: 'other' }))).rejects.toThrow(/readonly/);
    await expect(store.transaction('readonly', (tx) => tx.delete(RUN_CHECKPOINT_KEY))).rejects.toThrow(/readonly/);
    expect(await store.transaction('readonly', (tx) => tx.get(RUN_CHECKPOINT_KEY))).toEqual(checkpoint);
    expect(mock.writeCount).toBe(1);
  });

  it('rolls back a failed desktop payout and retries the build and score in one write', async () => {
    const mock = new MockFileStore();
    const storage = track(await TauriFileStorageV4.open(mock.bridge));
    const profile = createDefaultProfileV4();
    const checkpoint = makeCheckpointV4('atomic');
    await storage.commitSectorCheckpoint({ profile, checkpoint });
    const before = mock.primary;
    const req = {
      ...makeSettlement('atomic'), profile, deleteCheckpointRunId: 'atomic',
      practiceBuilds: [practiceBuildSnapshotOf({ weaponId: 'wpn_spread', weaponLevel: 2, upgradeMask: 0, modules: [] })],
    };
    mock.failNextWrite = true;
    await expect(storage.commitSortieSettlement(req)).rejects.toThrow(/disk full/);
    expect(mock.primary).toBe(before);
    expect(await storage.peekCheckpoint()).toEqual(checkpoint);
    const after = await storage.commitSortieSettlement(req);
    expect(mock.writeCount).toBe(2);
    expect(after.stats.totalSorties).toBe(1);
    expect(after.practiceSnapshots.wpn_spread).toEqual(req.practiceBuilds[0]);
    expect(mock.envelope().checkpoint).toBeNull();
    expect(mock.envelope().profile).toEqual(after);
  });

  it('12. a truncated envelope is reported as corrupt without touching disk; a truncated legacy record inside an envelope resets cleanly', async () => {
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
    expect((await recovered.loadProfile())!.schemaVersion).toBe(4);
    expect(partial.envelope().squadron).toBe(TRUNCATED_V3_SAVE_JSON);
  });

  it('raw legacy documents and export envelopes upgrade like envelopes; a V4 export becomes profile_v4', async () => {
    // Bare V1 record (no envelope) — the document itself is the archive.
    const v1 = buildV1SquadronSave();
    const mockV1 = new MockFileStore();
    mockV1.primary = JSON.stringify(v1);
    const fromV1 = track(await createStorageAdapterV4({ tauriBridge: mockV1.bridge }));
    expect(noticeKinds(fromV1)).toEqual(['migrated_v1']);
    expect(bytes(mockV1.envelope().squadron)).toBe(bytes(v1));
    expect((await fromV1.loadProfile())!.lastP1Weapon).toBe('wpn_flamer');

    // v0.4 export envelope wrapping a V2 save.
    const v2 = buildV2SquadronSave();
    const mockV2 = new MockFileStore();
    mockV2.primary = JSON.stringify({ format: 'fire_sharker_save', schemaVersion: 2, exportedAtIso: '2026-03-02T00:00:00.000Z', save: v2 });
    const fromV2 = track(await createStorageAdapterV4({ tauriBridge: mockV2.bridge }));
    expect(noticeKinds(fromV2)).toEqual(['migrated_v2']);
    expect(bytes(mockV2.envelope().squadron)).toBe(bytes(v2));

    // V4 export envelope → profile_v4, nothing archived.
    const profile = { ...createDefaultProfileV4('2026-12-08T00:00:00.000Z'), lastP1Weapon: 'wpn_flame' as const };
    const mockV4 = new MockFileStore();
    mockV4.primary = exportProfileJsonV4(profile);
    const fromV4 = track(await createStorageAdapterV4({ tauriBridge: mockV4.bridge }));
    expect(fromV4.upgradeNotices).toEqual([]);
    expect(await fromV4.loadProfile()).toEqual(profile);
    expect(mockV4.envelope().squadron).toBeNull();

    // Unrecognized documents are corrupt, never mistaken for a fresh store.
    const mockJunk = new MockFileStore();
    mockJunk.primary = JSON.stringify({ hello: 'world' });
    const junk = track(await createStorageAdapterV4({ tauriBridge: mockJunk.bridge }));
    expect(junk.isDurable).toBe(false);
    expect(junk.durabilityWarning).toBe(FILE_STORE_CORRUPT_WARNING_V4);
    expect(mockJunk.writeCount).toBe(0);
  });
});

/* ================================================================== */
/* 9, 14, 15 — RunCheckpointV4 round-trips, flush, caps (both backends) */
/* ================================================================== */

describe.each<Backend>(['indexeddb', 'tauri'])('StorageV4 transactional contract (%s backend)', (backend) => {
  it('9. a valid RunCheckpointV4 round-trips for Core (sec_2_azure_armada) and Classic (classic_s4) sectors', async () => {
    const ctx = await openBackend(backend);
    await ctx.storage.saveProfile({ ...createDefaultProfileV4('2026-12-08T00:00:00.000Z'), lastP1Weapon: 'wpn_beam' });

    for (const nextSectorId of ['sec_2_azure_armada', 'classic_s4'] as const) {
      // Each iteration starts from the durable profile (the previous run's settlement is already in it).
      const profile = (await ctx.storage.loadProfile())!;
      const classic = nextSectorId === 'classic_s4';
      const cp = makeCheckpointV4(`run_${nextSectorId}`, nextSectorId, {
        mode: classic ? 'coop' : 'solo',
        launchSpec: makeLaunchSpecV4(
          classic
            ? { campaignMode: 'classic', startSectorId: 'classic_s3', maxSectorIndex: 9, runKind: 'drop_in', weapons: ['wpn_beam', 'wpn_flame'], mode: 'coop' }
            : { weapons: ['wpn_beam', null] },
        ),
      });
      const res = await ctx.storage.commitSectorCheckpoint({ checkpoint: cp, profile });
      expect(res.ok).toBe(true);
      if (res.ok) expectSameProfile(res.profile, profile);

      expect(await ctx.storage.peekCheckpoint()).toEqual(cp);
      expect(await ctx.storage.loadCheckpoint(LIVE)).toEqual(cp);
      expect((await ctx.storage.consumeCheckpointForResume(cp.runId, LIVE))?.runId).toBe(cp.runId);
      expect(ctx.storage.lastResumeRejection).toBe('none');

      const persisted = await readPersisted(ctx);
      expectSameProfile(persisted[PROFILE_V4_KEY] as ProfileSaveV4, profile);
      expect(persisted[RUN_CHECKPOINT_KEY]).toEqual(cp);
      expect(persisted[LEGACY_SQUADRON_SAVE_KEY]).toBeUndefined();

      // Handoff to the next iteration: the owner settles and the lease is released.
      await ctx.storage.commitSortieSettlement({ ...makeSettlement(cp.runId), profile, deleteCheckpointRunId: cp.runId });
      expect(await ctx.storage.peekCheckpoint()).toBeNull();
    }
  });

  it('9b. checkpoint validation: stale sim / foreign ownerRunId / wrong content hash are retired and tombstoned; a newer sim is left untouched', async () => {
    const ctx = await openBackend(backend);
    await ctx.storage.saveProfile(createDefaultProfileV4('2026-12-08T00:00:00.000Z'));

    // (a) schema 4 but simSchemaVersion 5 (pre-freeze v0.7 dev checkpoint) → retired, owner tombstoned.
    await seedRawCheckpoint(ctx, { ...makeCheckpointV4('stale_sim'), simSchemaVersion: 5 });
    expect(await ctx.storage.loadCheckpoint(LIVE)).toBeNull();
    expect(await ctx.storage.loadProfile()).toMatchObject({ settledRunIds: ['stale_sim'] });
    expect((await readPersisted(ctx))[RUN_CHECKPOINT_KEY]).toBeUndefined();
    expect(noticeKinds(ctx.storage)).not.toContain('retired_legacy_checkpoint');

    // (a′) A mid-run checkpoint from the previous simulation schema is retired and tombstoned
    // with an upgrade notice — profiles, scores and settings are untouched, the run must be restarted.
    await seedRawCheckpoint(ctx, { ...makeCheckpointV4('refit_v2_run'), simSchemaVersion: V07_SIM_SCHEMA_VERSION - 1 });
    expect(await ctx.storage.loadCheckpoint(LIVE)).toBeNull();
    expect(await ctx.storage.loadProfile()).toMatchObject({ settledRunIds: ['stale_sim', 'refit_v2_run'] });
    expect((await readPersisted(ctx))[RUN_CHECKPOINT_KEY]).toBeUndefined();
    expect(noticeKinds(ctx.storage)).toContain('retired_legacy_checkpoint');
    expect(ctx.storage.retiredCheckpointNotice).toBeNull();
    expect(ctx.storage.upgradeNotices.map((n) => n.detail).some((d) => d.includes('retired after a game update'))).toBe(true);
    expect(ctx.storage.upgradeNotices.every((n) => !n.detail.includes('simSchemaVersion'))).toBe(true);

    // (b) schema 4 with ownerRunId !== runId fails the ownership check → retired, the claimed owner tombstoned.
    await seedRawCheckpoint(ctx, { ...makeCheckpointV4('owned_run'), ownerRunId: 'someone_else' });
    expect(await ctx.storage.peekCheckpoint()).toBeNull();
    expect(await ctx.storage.loadCheckpoint(LIVE)).toBeNull();
    expect(await ctx.storage.loadProfile()).toMatchObject({ settledRunIds: ['stale_sim', 'refit_v2_run', 'someone_else'] });

    // (c) live checkpoint with a mismatching content hash → retired + tombstoned.
    await seedRawCheckpoint(ctx, makeCheckpointV4('old_content'));
    expect(await ctx.storage.loadCheckpoint({ simSchemaVersion: V07_SIM_SCHEMA_VERSION, contentHash: FIXTURE_CONTENT_HASH ^ 1 })).toBeNull();
    expect(await ctx.storage.loadProfile()).toMatchObject({ settledRunIds: ['stale_sim', 'refit_v2_run', 'someone_else', 'old_content'] });

    // (d) legacy / corrupt records → retired (legacy with notice).
    await seedRawCheckpoint(ctx, buildV3RunCheckpoint(LIVE));
    expect(await ctx.storage.loadCheckpoint(LIVE)).toBeNull();
    expect(ctx.storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);
    await seedRawCheckpoint(ctx, 'garbage');
    expect(await ctx.storage.loadCheckpoint(LIVE)).toBeNull();
    expect((await readPersisted(ctx))[RUN_CHECKPOINT_KEY]).toBeUndefined();

    // (e) a newer build's checkpoint (sim HEAD + 1) is never touched or overwritten.
    const newerCp = { ...makeCheckpointV4('future_run'), schemaVersion: 4, simSchemaVersion: V07_SIM_SCHEMA_VERSION + 1 };
    await seedRawCheckpoint(ctx, newerCp);
    expect(await ctx.storage.peekCheckpoint()).toBeNull();
    expect(await ctx.storage.loadCheckpoint(LIVE)).toBeNull();
    const res = await ctx.storage.commitSectorCheckpoint({ checkpoint: makeCheckpointV4('my_run'), profile: createDefaultProfileV4() });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.conflict).toBe('newer_build');
    expect(noticeKinds(ctx.storage)).toContain('newer_build_detected');
    expect((await readPersisted(ctx))[RUN_CHECKPOINT_KEY]).toEqual(newerCp);
  });

  it('leaves newer checkpoint envelopes and unknown fields intact on unrelated profile writes', async () => {
    const ctx = await openBackend(backend);
    await ctx.storage.saveProfile(createDefaultProfileV4());
    const future = { ...makeCheckpointV4('new-build'), schemaVersion: 5, extra: { future: [1, 2] } };
    await seedRawCheckpoint(ctx, future);
    expect(await ctx.storage.loadCheckpoint(LIVE)).toBeNull();
    await ctx.storage.commitProfileMutation((p) => ({ ...p, coopModeEnabled: true }));
    await ctx.storage.deleteCheckpoint('new-build');
    expect((await readPersisted(ctx))[RUN_CHECKPOINT_KEY]).toEqual(future);
    expect((await ctx.storage.loadProfile())?.settledRunIds).toEqual([]);
  });

  it('9c. retiring a checkpoint while settledRunIds already holds 64 entries still persists the owner tombstone (append-and-truncate)', async () => {
    const ctx = await openBackend(backend);
    const full = Array.from({ length: MAX_SETTLED_RUN_IDS_V4 }, (_, i) => `old_${i}`);
    await ctx.storage.saveProfile({ ...createDefaultProfileV4('2026-12-08T00:00:00.000Z'), settledRunIds: full });

    // A live checkpoint that fails this build's content hash is retired on load; at the 64-entry cap the
    // append-and-truncate keeps the length at 64, so only a content compare proves the tombstone changed.
    const OTHER_BUILD = { ...LIVE, contentHash: FIXTURE_CONTENT_HASH ^ 1 };
    await seedRawCheckpoint(ctx, makeCheckpointV4('late_run'));
    expect(await ctx.storage.loadCheckpoint(OTHER_BUILD)).toBeNull();
    expect(await ctx.storage.peekCheckpoint()).toBeNull();
    const expected = [...full.slice(1), 'late_run'];
    expect(expected).toHaveLength(MAX_SETTLED_RUN_IDS_V4);
    expect((await ctx.storage.loadProfile())?.settledRunIds).toEqual(expected);
    expect((await readPersisted(ctx))[PROFILE_V4_KEY]).toMatchObject({ settledRunIds: expected });
    expect((await readPersisted(ctx))[RUN_CHECKPOINT_KEY]).toBeUndefined();

    // A stale record naming its owner retires it the same way; an anonymous corrupt record changes nothing.
    await seedRawCheckpoint(ctx, { ...makeCheckpointV4('corrupt_owner'), simSchemaVersion: 'garbage' });
    expect(await ctx.storage.loadCheckpoint(LIVE)).toBeNull();
    const afterCorrupt = [...full.slice(2), 'late_run', 'corrupt_owner'];
    expect((await readPersisted(ctx))[PROFILE_V4_KEY]).toMatchObject({ settledRunIds: afterCorrupt });
    await seedRawCheckpoint(ctx, 'garbage');
    expect(await ctx.storage.loadCheckpoint(LIVE)).toBeNull();
    expect((await ctx.storage.loadProfile())?.settledRunIds).toEqual(afterCorrupt);
    // The evicted `old_0` is no longer tombstoned, so a stale record for it retires (and re-tombstones) normally.
    await seedRawCheckpoint(ctx, makeCheckpointV4('old_0'));
    expect(await ctx.storage.loadCheckpoint(OTHER_BUILD)).toBeNull();
    expect((await ctx.storage.loadProfile())?.settledRunIds).toEqual([...full.slice(3), 'late_run', 'corrupt_owner', 'old_0']);
  });

  it('9d. My Last Build round-trips for a pilot holding every Trophy Boon (bits 9..14 stripped, Overhaul bits 0..8 preserved)', async () => {
    const ctx = await openBackend(backend);
    // Live build: all six trophies (0x7e00) + Overhaul bits 0, 1, 4, 6, 8 + Module bits 5 and 18.
    const live = { weaponId: 'wpn_beam' as const, weaponLevel: 6 as const, upgradeMask: 0x7e00 | 0b1_010_011, modules: ['sys_focus_knife_edge', 'sys_tac_sabot_core'] as const };
    expect(migratePracticeSnapshotV4(live)).toBeNull(); // the save format rejects trophy bits: the build must be masked first
    const snapshot = practiceBuildSnapshotOf(live);
    expect(snapshot).toEqual({ weaponId: 'wpn_beam', weaponLevel: 6, upgradeMask: 0b1_010_011, modules: ['sys_focus_knife_edge', 'sys_tac_sabot_core'] });

    const profile = recordPracticeBuildSnapshot({ ...createDefaultProfileV4('2026-12-08T00:00:00.000Z'), lastP1Weapon: 'wpn_beam' }, snapshot);
    expect(Object.keys(profile.practiceSnapshots)).toEqual(['wpn_beam']);
    await ctx.storage.saveProfile(profile);

    const reloaded = await ctx.storage.loadProfile();
    expect(reloaded?.practiceSnapshots.wpn_beam).toEqual({ weaponId: 'wpn_beam', weaponLevel: 6, upgradeMask: 0b1_010_011, modules: ['sys_focus_knife_edge', 'sys_tac_sabot_core'] });
    expect(moduleMaskOf(reloaded!.practiceSnapshots.wpn_beam!.modules)).toBe((1 << 5) | (1 << 18));
    expect((await readPersisted(ctx))[PROFILE_V4_KEY]).toMatchObject({ practiceSnapshots: { wpn_beam: { upgradeMask: 0b1_010_011 } } });
    expect(importProfileJsonV4(exportProfileJsonV4(reloaded!))?.practiceSnapshots).toEqual(reloaded!.practiceSnapshots);
    // A trophy-only pilot (no Overhauls, no modules) records an empty Overhaul build, never a trophy leak.
    expect(practiceBuildSnapshotOf({ ...live, upgradeMask: 0x7e00, modules: [] }).upgradeMask).toBe(0);
  });

  it('My Last Build preserves module bits 19..22 across a practice snapshot round-trip', async () => {
    const ctx = await openBackend(backend);
    const modules = ['sys_focus_dive_planes', 'sys_focus_flywheel', 'sys_hull_breakaway', 'sys_warhead_reserve_pump'] as const;
    const snapshot = practiceBuildSnapshotOf({ weaponId: 'wpn_spread', weaponLevel: 6, upgradeMask: 0, modules });
    await ctx.storage.saveProfile(recordPracticeBuildSnapshot(createDefaultProfileV4('2026-12-08T00:00:00.000Z'), snapshot));

    const saved = (await ctx.storage.loadProfile())?.practiceSnapshots.wpn_spread;
    expect(saved?.modules).toEqual(modules);
    expect(moduleMaskOf(saved!.modules)).toBe((1 << 19) | (1 << 20) | (1 << 21) | (1 << 22));
  });

  it('ownerRunId arbitration: a foreign run is rejected without touching the owner checkpoint; settled runs never re-commit', async () => {
    const ctx = await openBackend(backend);
    const base = createDefaultProfileV4('2026-12-08T00:00:00.000Z');
    await ctx.storage.saveProfile(base);

    const cpA = makeCheckpointV4('run_A', 'sec_2_azure_armada', { paidThroughSector: 1 });
    expect((await ctx.storage.commitSectorCheckpoint({ checkpoint: cpA, profile: base })).ok).toBe(true);

    const cpB = makeCheckpointV4('run_B', 'sec_2_azure_armada', { paidThroughSector: 1 });
    const resB = await ctx.storage.commitSectorCheckpoint({ checkpoint: cpB, profile: base });
    expect(resB.ok).toBe(false);
    if (!resB.ok) {
      expect(resB.conflict).toBe('foreign_checkpoint_owner');
      expect(resB.ownerRunId).toBe('run_A');
    }
    expect((await ctx.storage.peekCheckpoint())?.runId).toBe('run_A');

    // Same owner retrying the same boundary is idempotent; an older boundary never rewinds.
    expect((await ctx.storage.commitSectorCheckpoint({ checkpoint: cpA, profile: base })).ok).toBe(true);
    expect((await ctx.storage.peekCheckpoint())?.paidThroughSector).toBe(1);
    const older = makeCheckpointV4('run_A', 'sec_2_azure_armada', { paidThroughSector: 0 });
    expect((await ctx.storage.commitSectorCheckpoint({ checkpoint: older, profile: base })).ok).toBe(true);
    expect((await ctx.storage.peekCheckpoint())?.paidThroughSector).toBe(1);

    // Advancing the boundary persists both records in one transaction.
    const cpA2 = makeCheckpointV4('run_A', 'sec_3_foundry_rail', { paidThroughSector: 2 });
    const profile2 = { ...base, arcadePureDefault: true };
    expect((await ctx.storage.commitSectorCheckpoint({ checkpoint: cpA2, profile: profile2 })).ok).toBe(true);
    expect((await ctx.storage.peekCheckpoint())?.paidThroughSector).toBe(2);
    expect((await ctx.storage.loadProfile())?.arcadePureDefault).toBe(true);

    // Settlement tombstones run_A and deletes its checkpoint; a later commit is refused as settled.
    const settled = await ctx.storage.commitSortieSettlement({ ...makeSettlement('run_A'), profile: profile2, deleteCheckpointRunId: 'run_A' });
    expect(settled.settledRunIds).toContain('run_A');
    expect(await ctx.storage.peekCheckpoint()).toBeNull();
    const again = await ctx.storage.commitSectorCheckpoint({ checkpoint: cpA2, profile: profile2 });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.conflict).toBe('already_settled');

    // deleteCheckpoint only deletes a checkpoint owned by that run.
    expect((await ctx.storage.commitSectorCheckpoint({ checkpoint: makeCheckpointV4('run_C'), profile: settled })).ok).toBe(true);
    await ctx.storage.deleteCheckpoint('run_Z');
    expect((await ctx.storage.peekCheckpoint())?.runId).toBe('run_C');
    await ctx.storage.deleteCheckpoint('run_C');
    expect(await ctx.storage.peekCheckpoint()).toBeNull();
    expect((await ctx.storage.loadProfile())?.settledRunIds).toContain('run_C');
  });

  it('14. close-flush: commitProfileMutation serializes concurrent mutations without lost updates and flush() awaits every queued write', async () => {
    const ctx = await openBackend(backend);
    await ctx.storage.commitProfileMutation((cur) => cur);

    const N = 12;
    const results = await Promise.all(
      Array.from({ length: N }, () =>
        ctx.storage.commitProfileMutation((cur) => ({ ...cur, stats: { ...cur.stats, totalSorties: cur.stats.totalSorties + 1 } })),
      ),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    expect((await ctx.storage.loadProfile())?.stats.totalSorties).toBe(N);

    // Fire-and-forget mutations: `flush()` resolves only after all of them are durable.
    const first = ctx.storage.commitProfileMutation((cur) => ({ ...cur, arcadePureDefault: true }));
    const second = ctx.storage.commitProfileMutation((cur) => ({ ...cur, coopModeEnabled: true }));
    const third = ctx.storage.commitProfileMutation((cur) => ({ ...cur, stats: { ...cur.stats, totalSorties: cur.stats.totalSorties + 1 } }));
    const refused = ctx.storage.commitProfileMutation(() => null);
    await ctx.storage.flush();
    expect((await first).ok).toBe(true);
    expect((await second).ok).toBe(true);
    expect((await third).ok).toBe(true);
    expect((await refused).ok).toBe(false);
    expect((await refused).profile.arcadePureDefault).toBe(true);
    const persisted = (await readPersisted(ctx))[PROFILE_V4_KEY] as ProfileSaveV4;
    expect(persisted.arcadePureDefault).toBe(true);
    expect(persisted.coopModeEnabled).toBe(true);
    expect(persisted.stats.totalSorties).toBe(N + 1);

    // saveCheckpointNow under a held lease writes immediately and is covered by flush().
    const profile = (await ctx.storage.loadProfile())!;
    expect((await ctx.storage.commitSectorCheckpoint({ checkpoint: makeCheckpointV4('flush_run'), profile })).ok).toBe(true);
    const now = ctx.storage.saveCheckpointNow({ checkpoint: makeCheckpointV4('flush_run', 'sec_2_azure_armada', { paidThroughSector: 2 }), profile });
    void ctx.storage.commitProfileMutation((cur) => ({ ...cur, settings: { ...cur.settings, muted: true } }));
    await ctx.storage.flush();
    expect((await now).ok).toBe(true);
    expect((await ctx.storage.peekCheckpoint())?.paidThroughSector).toBe(2);
    expect((await ctx.storage.loadProfile())?.settings.muted).toBe(true);

    // Closing is idempotent and later operations reject.
    ctx.storage.close();
    ctx.storage.close();
    await expect(ctx.storage.loadProfile()).rejects.toThrow();
  });

  it('15. settledRunIds cap (64), highScores top-20 cap and per-plane practiceSnapshots persist through loadProfile', async () => {
    const ctx = await openBackend(backend);
    let profile = createDefaultProfileV4('2026-12-08T00:00:00.000Z');
    for (let i = 0; i < MAX_SETTLED_RUN_IDS_V4 + 6; i++) {
      profile = settleRunIntoProfileV4(profile, makeSettlement(`cap_run_${i}`, { score: 1_000 + i }));
    }
    profile = recordPracticeBuildSnapshot(profile, { weaponId: 'wpn_beam', weaponLevel: 3, upgradeMask: 0b001_010_001, modules: ['sys_focus_knife_edge'] });
    profile = recordPracticeBuildSnapshot(profile, { weaponId: 'wpn_flamer', weaponLevel: 6, upgradeMask: 0x1ff, modules: [] });
    profile = recordPracticeBuildSnapshot(profile, { weaponId: 'wpn_beam', weaponLevel: 1, upgradeMask: 0, modules: [] }); // replaces the beam build

    const res = await ctx.storage.commitProfileMutation(() => profile);
    expect(res.ok).toBe(true);
    const reloaded = await ctx.storage.loadProfile();
    expect(reloaded!.settledRunIds).toHaveLength(MAX_SETTLED_RUN_IDS_V4);
    expect(reloaded!.settledRunIds[0]).toBe('cap_run_6');
    expect(reloaded!.settledRunIds[MAX_SETTLED_RUN_IDS_V4 - 1]).toBe(`cap_run_${MAX_SETTLED_RUN_IDS_V4 + 5}`);
    expect(reloaded!.highScores).toHaveLength(MAX_HIGH_SCORES_V4);
    expect(reloaded!.highScores[0]?.score).toBe(1_000 + MAX_SETTLED_RUN_IDS_V4 + 5);
    expect(reloaded!.highScores.at(-1)?.score).toBe(1_000 + MAX_SETTLED_RUN_IDS_V4 + 5 - (MAX_HIGH_SCORES_V4 - 1));
    expect(Object.keys(reloaded!.practiceSnapshots).sort()).toEqual(['wpn_beam', 'wpn_flamer']);
    expect(reloaded!.practiceSnapshots.wpn_beam).toEqual({ weaponId: 'wpn_beam', weaponLevel: 1, upgradeMask: 0, modules: [] });
    expect(reloaded!.practiceSnapshots.wpn_flamer).toEqual({ weaponId: 'wpn_flamer', weaponLevel: 6, upgradeMask: 0x1ff, modules: [] });
    expect(reloaded!.stats.totalSorties).toBe(MAX_SETTLED_RUN_IDS_V4 + 6);

    // Settlement through the adapter is idempotent and never duplicates a high score.
    const once = await ctx.storage.commitSortieSettlement({ ...makeSettlement('adapter_run', { score: 42_000 }), profile: reloaded!, deleteCheckpointRunId: null });
    expect(once.settledRunIds).toContain('adapter_run');
    expect(once.highScores[0]?.score).toBe(42_000);
    const twice = await ctx.storage.commitSortieSettlement({ ...makeSettlement('adapter_run', { score: 42_000 }), profile: reloaded!, deleteCheckpointRunId: null });
    expect(twice).toEqual(once);
    expect(twice.highScores.filter((h) => h.score === 42_000)).toHaveLength(1);
  });

  it('Boss Practice settlement (rewardsEnabled: false) produces zero profile diff and leaves an active campaign checkpoint untouched', async () => {
    const ctx = await openBackend(backend);
    const defaults = createDefaultProfileV4();
    const base: ProfileSaveV4 = { ...defaults, stats: { ...defaults.stats, totalSorties: 7 } };
    await ctx.storage.saveProfile(base);
    const campaignCp = makeCheckpointV4('campaign_run');
    expect((await ctx.storage.commitSectorCheckpoint({ checkpoint: campaignCp, profile: base })).ok).toBe(true);
    const before = await ctx.storage.loadProfile();
    const beforeCp = await ctx.storage.peekCheckpoint();

    const practice = await ctx.storage.commitSortieSettlement({
      ...makeSettlement('practice_run', { score: 999_999, clearedBossIds: ['boss_s6_otakebi'], threatRank: 5 }),
      rewardsEnabled: false,
      profile: { ...base, arcadePureDefault: true, stats: { ...base.stats, totalSorties: 999 } },
      deleteCheckpointRunId: 'campaign_run', // even a misdirected delete must not touch the campaign run
    });
    expect(practice).toEqual(before);
    expect(await ctx.storage.loadProfile()).toEqual(before);
    expect(await ctx.storage.peekCheckpoint()).toEqual(beforeCp);
    expect(practice.settledRunIds).not.toContain('practice_run'); // the practice run is not ledgered either
  });
});

/* ================================================================== */
/* 13 — transactional multi-tab lease (IndexedDB)                   */
/* ================================================================== */

describe('IndexedDBStorageV4 — transactional multi-tab checkpoint lease', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renews its own expired token on write and settles after another long sleep', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const a = track(await IndexedDBStorageV4.open());
    const b = track(await IndexedDBStorageV4.open());
    const profile = createDefaultProfileV4();
    const checkpoint = makeCheckpointV4('sleep');
    await a.commitSectorCheckpoint({ checkpoint, profile });
    clock.mockReturnValue(62_000);
    const next = makeCheckpointV4('sleep', 'sec_2_azure_armada', { paidThroughSector: 2 });
    expect((await a.commitSectorCheckpoint({ checkpoint: next, profile })).ok).toBe(true);
    expect(await b.consumeCheckpointForResume('sleep')).toBeNull();
    clock.mockReturnValue(124_000);
    const result = await a.commitSortieSettlement({ ...makeSettlement('sleep'), profile, deleteCheckpointRunId: 'sleep' });
    expect(result.settledRunIds).toContain('sleep');
    expect(await a.peekCheckpoint()).toBeNull();
  });

  it('reclaims on reload when pagehide cannot complete the IDB delete, then rotates the session token', async () => {
    const tokens = new Map<string, string>();
    const win = Object.assign(new EventTarget(), {
      sessionStorage: { getItem: tokens.get.bind(tokens), setItem: tokens.set.bind(tokens), removeItem: tokens.delete.bind(tokens) },
    });
    vi.stubGlobal('window', win);
    const a = track(await IndexedDBStorageV4.open());
    const checkpoint = makeCheckpointV4('reload');
    await a.commitSectorCheckpoint({ checkpoint, profile: createDefaultProfileV4() });
    const prior = tokens.get('fire-sharker:run-lease:reload');
    expect(prior).toBeTruthy();
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => { throw new Error('page closed'); });
    win.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }));
    a.close();
    const b = track(await IndexedDBStorageV4.open());
    expect(await b.consumeCheckpointForResume('reload')).toEqual(checkpoint);
    expect(tokens.get('fire-sharker:run-lease:reload')).not.toBe(prior);
    b.releaseRunLock('reload');
    expect(tokens.size).toBe(0);
    expect(await track(await IndexedDBStorageV4.open()).consumeCheckpointForResume('reload')).toEqual(checkpoint);
  });

  it('keeps bfcache ownership and renews on pageshow and visibility restoration', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    const a = track(await IndexedDBStorageV4.open());
    const b = track(await IndexedDBStorageV4.open());
    await a.commitSectorCheckpoint({ checkpoint: makeCheckpointV4('cached'), profile: createDefaultProfileV4() });
    win.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
    expect(await b.consumeCheckpointForResume('cached')).toBeNull();
    clock.mockReturnValue(62_000);
    win.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    expect(await b.consumeCheckpointForResume('cached')).toBeNull();
    clock.mockReturnValue(124_000);
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(await b.consumeCheckpointForResume('cached')).toBeNull();
    const remove = vi.spyOn(doc, 'removeEventListener');
    a.close();
    expect(remove).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });

  it('uses a non-blocking Web Lock for immediate crash takeover and still fences the old durable token', async () => {
    let holder: object | null = null;
    const request = vi.fn(async (_name: string, _options: LockOptions, callback: (lock: object | null) => Promise<void>) => {
      if (holder) return callback(null);
      const lock = holder = {};
      await callback(lock);
      if (holder === lock) holder = null;
    });
    const win = Object.assign(new EventTarget(), { navigator: { locks: { request } } });
    Object.defineProperty(win, 'sessionStorage', { get() { throw new Error('denied'); } });
    vi.stubGlobal('window', win);
    const a = track(await IndexedDBStorageV4.open());
    const b = track(await IndexedDBStorageV4.open());
    const checkpoint = makeCheckpointV4('crash');
    const profile = createDefaultProfileV4();
    await a.commitSectorCheckpoint({ checkpoint, profile });
    expect(request).toHaveBeenCalledWith('fire-sharker:run-lease:crash',
      { mode: 'exclusive', ifAvailable: true }, expect.any(Function));
    expect(await b.consumeCheckpointForResume('crash')).toBeNull();
    holder = null; // browser dropped the old document without running pagehide
    expect(await b.consumeCheckpointForResume('crash')).toEqual(checkpoint);
    expect(await a.saveCheckpointNow({ checkpoint, profile })).toMatchObject({ ok: false, conflict: 'tab_lock' });
    b.releaseRunLock('crash');
    expect(await a.consumeCheckpointForResume('crash')).toEqual(checkpoint);
  });

  it('rolls back a pending lease when the checkpoint transaction aborts', async () => {
    const a = track(await IndexedDBStorageV4.open());
    const b = track(await IndexedDBStorageV4.open());
    const req = { checkpoint: makeCheckpointV4('rollback'), profile: createDefaultProfileV4() };
    const start = vi.spyOn(globalThis, 'setInterval');
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (key === RUN_CHECKPOINT_KEY) throw new Error('quota exceeded');
      return put.call(this, value, key);
    });
    await expect(a.commitSectorCheckpoint(req)).rejects.toThrow('quota exceeded');
    expect(start).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    expect((await b.commitSectorCheckpoint(req)).ok).toBe(true);
    expect(await a.consumeCheckpointForResume('rollback')).toBeNull();
  });

  it('releases immediately after resume without resurrecting the heartbeat', async () => {
    const a = track(await IndexedDBStorageV4.open());
    const b = track(await IndexedDBStorageV4.open());
    const checkpoint = makeCheckpointV4('handoff');
    await a.commitSectorCheckpoint({ checkpoint, profile: createDefaultProfileV4() });
    a.releaseRunLock('handoff');
    const start = vi.spyOn(globalThis, 'setInterval');
    const stop = vi.spyOn(globalThis, 'clearInterval');
    expect(await b.consumeCheckpointForResume('handoff')).toEqual(checkpoint);
    b.releaseRunLock('handoff');
    expect(stop).toHaveBeenCalledWith(start.mock.results[0]!.value);
    expect(await a.consumeCheckpointForResume('handoff')).toEqual(checkpoint);
  });

  it('fences late writes after takeover even if no BroadcastChannel messages arrive', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      const a = track(await IndexedDBStorageV4.open());
      const b = track(await IndexedDBStorageV4.open());
      const checkpoint = makeCheckpointV4('lease');
      const profile = createDefaultProfileV4();
      const req = { ...makeSettlement('lease'), profile, deleteCheckpointRunId: 'lease' };
      expect((await a.commitSectorCheckpoint({ checkpoint, profile })).ok).toBe(true);
      expect(await b.consumeCheckpointForResume('lease')).toBeNull();
      await expect(b.deleteCheckpoint('lease')).rejects.toMatchObject({ conflict: 'tab_lock' });
      await expect(b.commitSortieSettlement(req)).rejects.toMatchObject({ conflict: 'tab_lock' });
      // Tab A was suspended long enough for the durable lease to expire.
      clock.mockReturnValue(120_000);
      expect(await b.consumeCheckpointForResume('lease')).toEqual(checkpoint);
      await expect(a.commitSortieSettlement(req)).rejects.toMatchObject({ conflict: 'tab_lock' });
      await expect(a.deleteCheckpoint('lease')).rejects.toMatchObject({ conflict: 'tab_lock' });
      expect(await a.saveCheckpointNow({ checkpoint, profile })).toMatchObject({ ok: false, conflict: 'tab_lock' });
      expect(await b.peekCheckpoint()).toEqual(checkpoint);
      expect((await b.loadProfile())?.settledRunIds).toEqual([]);
      expect((await b.commitSortieSettlement(req)).stats.totalSorties).toBe(1);
    } finally {
      clock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('preserves settings changed by another tab during a checkpoint and settlement', async () => {
    const a = track(await IndexedDBStorageV4.open());
    const b = track(await IndexedDBStorageV4.open());
    const profile = createDefaultProfileV4('2020-01-01T00:00:00.000Z');
    await a.saveProfile(profile);
    await b.commitProfileMutation((p) => ({ ...p, settings: { ...p.settings, muted: true } }));
    await a.commitSectorCheckpoint({ checkpoint: makeCheckpointV4('stale-settings'), profile });
    const settled = await a.commitSortieSettlement({
      ...makeSettlement('stale-settings'), profile, deleteCheckpointRunId: 'stale-settings',
    });
    expect(settled.settings.muted).toBe(true);
  });

  it('falls back to memory when IndexedDB opens but the first transaction is denied', async () => {
    const db = track(await IndexedDBStorageV4.open());
    db.close();
    const denied = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => {
      throw new DOMException('Private mode', 'InvalidStateError');
    });
    try {
      const fallback = track(await createStorageAdapterV4({ tauriBridge: null }));
      expect(fallback.isDurable).toBe(false);
      expect(fallback.durabilityWarning).toBeTruthy();
      await fallback.saveProfile(createDefaultProfileV4());
      expect(await fallback.loadProfile()).not.toBeNull();
    } finally {
      denied.mockRestore();
    }
  });

  it('13. tab B cannot overwrite tab A\'s owned RunCheckpointV4 (ownerRunId guard), the lease handoff works after release and close', async () => {
    const tabA = track(await IndexedDBStorageV4.open({ arbitrationMs: 5 }));
    const profile = { ...createDefaultProfileV4('2026-12-08T00:00:00.000Z'), lastP1Weapon: 'wpn_beam' as const };
    await tabA.saveProfile(profile);
    const cpA = makeCheckpointV4('run_A');
    expect((await tabA.commitSectorCheckpoint({ checkpoint: cpA, profile })).ok).toBe(true);

    const tabB = track(await IndexedDBStorageV4.open({ arbitrationMs: 5 }));
    const conflicts: string[] = [];
    tabB.onTabLockConflict = (runId) => conflicts.push(runId);

    // A foreign run is rejected by the durable owner guard without touching run A's checkpoint.
    const cpB = makeCheckpointV4('run_B');
    const resB = await tabB.commitSectorCheckpoint({ checkpoint: cpB, profile });
    expect(resB.ok).toBe(false);
    if (!resB.ok) {
      expect(resB.conflict).toBe('foreign_checkpoint_owner');
      expect(resB.ownerRunId).toBe('run_A');
    }

    // A forged checkpoint claiming run A is rejected by the lease: tab A holds it.
    const forged = makeCheckpointV4('run_A', 'sec_2_azure_armada', { paidThroughSector: 2 });
    const resForged = await tabB.commitSectorCheckpoint({ checkpoint: forged, profile });
    expect(resForged.ok).toBe(false);
    if (!resForged.ok) expect(resForged.conflict).toBe('tab_lock');
    expect(conflicts).toContain('run_A');
    expect(await tabB.peekCheckpoint()).toEqual(cpA);
    expect((await readRawIndexedDb()).records[RUN_CHECKPOINT_KEY]).toEqual(cpA);

    // Resume from tab B is refused while tab A holds the lease; tab A keeps re-entering its own run.
    expect(await tabB.consumeCheckpointForResume('run_A')).toBeNull();
    expect(tabB.lastResumeRejection).toBe('tab_lock');
    expect((await tabA.consumeCheckpointForResume('run_A'))?.runId).toBe('run_A');

    // Handoff: tab A discards the run → lease released → tab B may claim a fresh run.
    await tabA.deleteCheckpoint('run_A');
    expect(await tabB.consumeCheckpointForResume('run_A')).toBeNull();
    expect(tabB.lastResumeRejection).toBe('missing');
    const cpA2 = makeCheckpointV4('run_A2');
    expect((await tabB.commitSectorCheckpoint({ checkpoint: cpA2, profile })).ok).toBe(true);
    expect((await tabB.consumeCheckpointForResume('run_A2'))?.runId).toBe('run_A2');

    // Closing a tab releases its lease as well.
    tabB.close();
    const tabC = track(await IndexedDBStorageV4.open({ arbitrationMs: 5 }));
    expect((await tabC.consumeCheckpointForResume('run_A2'))?.runId).toBe('run_A2');
  });

  it('lets exactly one of two simultaneously resuming tabs win the lease', async () => {
    const tabA = track(await IndexedDBStorageV4.open({ arbitrationMs: 5 }));
    await tabA.saveProfile(createDefaultProfileV4());
    expect((await tabA.commitSectorCheckpoint({ checkpoint: makeCheckpointV4('race_run'), profile: createDefaultProfileV4() })).ok).toBe(true);
    await tabA.releaseRunLock('race_run');
    const tabB = track(await IndexedDBStorageV4.open({ arbitrationMs: 5 }));

    const [a, b] = await Promise.all([tabA.consumeCheckpointForResume('race_run'), tabB.consumeCheckpointForResume('race_run')]);
    expect([a, b].filter((cp) => cp !== null)).toHaveLength(1);
    expect([tabA, tabB].map((t) => t.lastResumeRejection).sort()).toEqual(['none', 'tab_lock']);
  });

  it('serializes concurrent settlements from two tabs so neither payout is lost', async () => {
    const tabA = track(await IndexedDBStorageV4.open({ arbitrationMs: 5 }));
    await tabA.saveProfile(createDefaultProfileV4('2026-12-08T00:00:00.000Z'));
    const tabB = track(await IndexedDBStorageV4.open({ arbitrationMs: 5 }));
    const stale = createDefaultProfileV4('2026-12-08T00:00:00.000Z');

    await Promise.all([
      tabA.commitSortieSettlement({ ...makeSettlement('r1', { score: 100 }), profile: stale, deleteCheckpointRunId: null }),
      tabB.commitSortieSettlement({ ...makeSettlement('r2', { score: 50 }), profile: stale, deleteCheckpointRunId: null }),
    ]);

    const final = await tabA.loadProfile();
    expect(final?.settledRunIds).toEqual(['r1', 'r2']);
    expect(final?.stats.totalSorties).toBe(2);
    expect(final?.highScores.map((h) => h.score)).toEqual([100, 50]);
  });
});

/* ================================================================== */
/* 15 — pure settlement contract                                       */
/* ================================================================== */

describe('settleRunIntoProfileV4 / recordPracticeBuildSnapshot — pure contract', () => {
  const at = '2026-12-08T12:00:00.000Z';

  it.each(['abort', 'game_over', 'victory'] as const)('never credits an earlier plane’s final boss on %s', (outcome) => {
    const earned = settleRunIntoProfileV4(createDefaultProfileV4(at), makeSettlement('earlier', {
      weapons: ['wpn_beam', null], threatRank: 3, clearedBossIds: ['boss_s10_crimson_sovereign'],
    }), at);
    const later = settleRunIntoProfileV4(earned, makeSettlement('later', { outcome, threatRank: 5 }), at);
    expect(later.maxThreatClearedByPlane).toEqual(earned.maxThreatClearedByPlane);
    expect(later.clearedBossIds).toContain('boss_s10_crimson_sovereign');
    expect(later.maxThreatClearedByPlane.wpn_beam).toBe(3);
    const resumed = makeSettlement('resumed', { threatRank: 5, clearedBossIds: ['boss_s10_crimson_sovereign'] });
    const finished = settleRunIntoProfileV4(later, resumed, at);
    expect(finished.maxThreatClearedByPlane.wpn_spread).toBe(5);
    expect(settleRunIntoProfileV4(finished, resumed, at)).toBe(finished);
  });

  it('is idempotent on settledRunIds, unions boss lists, records per-plane Threat clears on a final-boss clear, and is a no-op for Boss Practice', () => {
    let profile = createDefaultProfileV4(at);
    const cleared: RunSettlementV4 = {
      ...makeSettlement('full_clear', { campaignTicks: 60_000, threatRank: 3, weapons: ['wpn_flame', 'wpn_seeker'], fullDismantles: 2 }),
      clearedBossIds: ['boss_s10_crimson_sovereign', 'boss_s5_cryo_carrier'],
      reachedBossIds: ['boss_s5_cryo_carrier'],
      sectorClears: [
        { sectorId: 'sec_1_emerald_foothills', ticks: 7_000 },
        { sectorId: 'classic_s2', ticks: 4_000 },
        { sectorId: 'not_a_sector' as never, ticks: 1 },
      ],
    };
    profile = settleRunIntoProfileV4(profile, cleared, at);
    expect(profile.settledRunIds).toEqual(['full_clear']);
    expect(profile.clearedBossIds).toEqual(['boss_s5_cryo_carrier', 'boss_s10_crimson_sovereign']);
    expect(profile.reachedBossIds).toEqual(['boss_s5_cryo_carrier', 'boss_s10_crimson_sovereign']);
    expect(profile.maxThreatClearedByPlane.wpn_flame).toBe(3); // attributed to the P1 plane only
    expect(profile.maxThreatClearedByPlane.wpn_seeker).toBe(0);
    expect(profile.clearedCampaignPlanes).toEqual(['wpn_flame']);
    expect(profile.lastP1Weapon).toBe('wpn_flame');
    expect(profile.lastP2Weapon).toBe('wpn_seeker');
    expect(profile.bestCampaignTicks).toBe(60_000);
    expect(profile.bestSectorTicks).toEqual({ sec_1_emerald_foothills: 7_000, classic_s2: 4_000 });
    expect(profile.stats.bestSector1Ticks).toBe(7_000);
    expect(profile.stats.totalFullDismantles).toBe(2);
    expect(profile.stats.totalSorties).toBe(1);
    expect(profile.highScores).toEqual([{ score: 1_000, sector: 3, weaponId: 'wpn_flame', atIso: at }]);
    expect(profile.updatedAtIso).toBe(at);

    // Classic final boss also grants the Threat clear; a higher Threat clear is kept over a lower one.
    profile = settleRunIntoProfileV4(
      profile,
      { ...makeSettlement('classic_clear', { campaignMode: 'classic', campaignTicks: 90_000, threatRank: 5, weapons: ['wpn_flame', null] }), clearedBossIds: ['boss_c10_mega_fortress'] },
      at,
    );
    expect(profile.maxThreatClearedByPlane.wpn_flame).toBe(5);
    profile = settleRunIntoProfileV4(profile, { ...makeSettlement('lower', { threatRank: 1 }), clearedBossIds: ['boss_s10_crimson_sovereign'] }, at);
    expect(profile.maxThreatClearedByPlane.wpn_flame).toBe(5); // a lower Threat clear never lowers the badge
    expect(profile.maxThreatClearedByPlane.wpn_spread).toBe(1); // ...but it is credited to ITS OWN plane (default wpn_spread)
    expect(profile.maxThreatClearedByPlane.wpn_beam).toBe(0);
    // Clearing mid-campaign S6 Otakebi alone does NOT grant a new Threat clear in the 10-sector Core campaign.
    profile = settleRunIntoProfileV4(profile, { ...makeSettlement('mid_s6', { threatRank: 2, weapons: ['wpn_beam', null] }), clearedBossIds: ['boss_s6_otakebi'] }, at);
    expect(profile.maxThreatClearedByPlane.wpn_beam).toBe(0);

    // Best times only ever improve; a slower run never overwrites them.
    profile = settleRunIntoProfileV4(profile, { ...makeSettlement('slower', { campaignTicks: 120_000 }), sectorClears: [{ sectorId: 'sec_1_emerald_foothills', ticks: 9_999 }] }, at);
    expect(profile.bestCampaignTicks).toBe(60_000);
    expect(profile.bestSectorTicks.sec_1_emerald_foothills).toBe(7_000);

    // Solo / coop best scores go to the right counter.
    profile = settleRunIntoProfileV4(profile, makeSettlement('coop_run', { mode: 'coop', score: 5_000 }), at);
    expect(profile.stats.bestScoreCoop).toBe(5_000);
    expect(profile.stats.bestScoreSolo).toBe(1_000);

    // Idempotent: the same runId settles to a strict no-op.
    const before = profile;
    profile = settleRunIntoProfileV4(profile, makeSettlement('coop_run', { score: 999_999 }), at);
    expect(profile).toBe(before);

    // Boss Practice: zero diff.
    const practice = settleRunIntoProfileV4(profile, makeSettlement('practice', { score: 999_999, rewardsEnabled: false }), at);
    expect(practice).toBe(profile);

    // A solo run updates the P1 plane but keeps the last P2 plane that was actually picked.
    profile = settleRunIntoProfileV4(profile, makeSettlement('solo', { weapons: ['wpn_beam', null] }), at);
    expect(profile.lastP1Weapon).toBe('wpn_beam');
    expect(profile.lastP2Weapon).toBe('wpn_seeker');
    profile = settleRunIntoProfileV4(profile, makeSettlement('duo', { mode: 'coop', weapons: ['wpn_beam', 'wpn_flamer'] }), at);
    expect(profile.lastP2Weapon).toBe('wpn_flamer');

    // Zero scores are not entered into the high-score table.
    const count = profile.highScores.length;
    profile = settleRunIntoProfileV4(profile, makeSettlement('zero', { score: 0 }), at);
    expect(profile.highScores).toHaveLength(count);
  });

  it('keeps settledRunIds at the last 64 entries and highScores at the top 20 (sorted descending)', () => {
    let profile = createDefaultProfileV4(at);
    const scores: number[] = [];
    for (let i = 0; i < 70; i++) {
      // Deliberately unsorted scores so the cap must sort before slicing.
      const score = i % 2 === 0 ? 5_000 + i * 10 : 100 + i;
      scores.push(score);
      profile = settleRunIntoProfileV4(profile, makeSettlement(`run_${i}`, { score }), at);
    }
    expect(profile.settledRunIds).toHaveLength(MAX_SETTLED_RUN_IDS_V4);
    expect(profile.settledRunIds[0]).toBe('run_6');
    expect(profile.settledRunIds.at(-1)).toBe('run_69');
    expect(profile.highScores).toHaveLength(MAX_HIGH_SCORES_V4);
    expect(profile.highScores.map((h) => h.score)).toEqual([...scores].sort((a, b) => b - a).slice(0, MAX_HIGH_SCORES_V4));
    expect(profile.stats.totalSorties).toBe(70);
  });

  it('stores one practice snapshot per plane, replaces the previous build and rejects invalid snapshots', () => {
    let profile: ProfileSaveV4 = { ...createDefaultProfileV4(at), lastP1Weapon: 'wpn_beam' };
    profile = recordPracticeBuildSnapshot(profile, { weaponId: 'wpn_beam', weaponLevel: 3, upgradeMask: 0b001_010_001, modules: ['sys_focus_knife_edge'] });
    profile = recordPracticeBuildSnapshot(profile, { weaponId: 'wpn_flamer', weaponLevel: 6, upgradeMask: 0x1ff, modules: [] });
    expect(Object.keys(profile.practiceSnapshots).sort()).toEqual(['wpn_beam', 'wpn_flamer']);
    profile = recordPracticeBuildSnapshot(profile, { weaponId: 'wpn_beam', weaponLevel: 1, upgradeMask: 0, modules: [] });
    expect(profile.practiceSnapshots.wpn_beam).toEqual({ weaponId: 'wpn_beam', weaponLevel: 1, upgradeMask: 0, modules: [] });
    // Invalid snapshots (unknown weapon, bad level/mask/module) are dropped; the profile is returned unchanged.
    const before = profile;
    profile = recordPracticeBuildSnapshot(profile, { weaponId: 'wpn_bogus' as never, weaponLevel: 1, upgradeMask: 0, modules: [] });
    profile = recordPracticeBuildSnapshot(profile, { weaponId: 'wpn_beam', weaponLevel: 9 as never, upgradeMask: 0, modules: [] });
    profile = recordPracticeBuildSnapshot(profile, { weaponId: 'wpn_beam', weaponLevel: 1, upgradeMask: 0x200, modules: [] });
    expect(profile).toBe(before);
    // The legacy 'wpn_rail' alias resolves to wpn_flamer everywhere, snapshots included.
    profile = recordPracticeBuildSnapshot(profile, { weaponId: 'wpn_rail' as never, weaponLevel: 2, upgradeMask: 1, modules: [] });
    expect(profile.practiceSnapshots.wpn_flamer).toEqual({ weaponId: 'wpn_flamer', weaponLevel: 2, upgradeMask: 1, modules: [] });
    // Unknown modules are stripped and the 8-bay cap is enforced.
    profile = recordPracticeBuildSnapshot(profile, {
      weaponId: 'wpn_spread',
      weaponLevel: 2,
      upgradeMask: 1,
      modules: ['sys_active_afterburner', 'bogus' as never, 'sys_active_afterburner', 'sys_hull_graze_battery'],
    });
    expect(profile.practiceSnapshots.wpn_spread?.modules).toEqual(['sys_active_afterburner', 'sys_hull_graze_battery']);
    expect(profile.lastP1Weapon).toBe('wpn_beam'); // the snapshot helper never changes the last picked plane
  });

  it('preserves legacy all-zero Threat-0 badge across loss, second-plane clear, merge and corrupt non-array fields', () => {
    const legacyZero: ProfileSaveV4 = {
      ...createDefaultProfileV4(at),
      lastP1Weapon: 'wpn_beam',
      clearedBossIds: ['boss_s10_crimson_sovereign'],
      reachedBossIds: ['boss_s10_crimson_sovereign'],
    };
    // 1. A non-clearing run on another plane materializes the legacy T0 plane instead of shifting it.
    const afterLoss = settleRunIntoProfileV4(legacyZero, makeSettlement('loss_spread', { weapons: ['wpn_spread', null] }), at);
    expect(afterLoss.lastP1Weapon).toBe('wpn_spread');
    expect(afterLoss.clearedCampaignPlanes).toEqual(['wpn_beam']);

    // 2. A Threat-0 clear on another plane keeps the legacy plane AND adds the new plane.
    const afterSecondClear = settleRunIntoProfileV4(
      legacyZero,
      { ...makeSettlement('clear_spread', { threatRank: 0, weapons: ['wpn_spread', null] }), clearedBossIds: ['boss_s10_crimson_sovereign'] },
      at,
    );
    expect(afterSecondClear.clearedCampaignPlanes).toEqual(['wpn_beam', 'wpn_spread']);

    // 3. Merging a legacy all-zero profile with a newer profile carrying clearedCampaignPlanes preserves both.
    const caller: ProfileSaveV4 = { ...createDefaultProfileV4(at), clearedCampaignPlanes: [] };
    const merged = mergeProfilesV4(legacyZero, caller);
    expect(merged.clearedCampaignPlanes).toEqual(['wpn_beam']);

    // 4. Corrupt non-array clearedCampaignPlanes falls back to undefined with a warning instead of wiping badges to [].
    const corrupt = extractProfileV4FromLegacy({ ...legacyZero, clearedCampaignPlanes: 'corrupt' });
    expect(corrupt.profile.clearedCampaignPlanes).toBeUndefined();
    expect(corrupt.warnings.some((w) => w.includes('clearedCampaignPlanes'))).toBe(true);
  });

  it('Roster v2: migrates legacy 5-plane ProfileSaveV4 losslessly with wpn_chakram defaulting to 0 and retires v9 checkpoints cleanly', async () => {
    const legacyFivePlane = {
      ...createDefaultProfileV4(at),
      lastP1Weapon: 'wpn_seeker' as const,
      reachedBossIds: ['boss_s1_colossus', 'boss_s10_crimson_sovereign'] as const,
      clearedBossIds: ['boss_s1_colossus', 'boss_s10_crimson_sovereign'] as const,
      clearedCampaignPlanes: ['wpn_seeker', 'wpn_beam'] as const,
      maxThreatClearedByPlane: { wpn_seeker: 4, wpn_beam: 2, wpn_spread: 0, wpn_flamer: 5, wpn_flame: 1 },
      highScores: [{ score: 420_000, sector: 10, weaponId: 'wpn_seeker' as const, atIso: at }],
      settings: buildDecodedCustomSettings(),
    };

    // Pure extractor preserves all 5 planes and initializes wpn_chakram to 0 with 0 warnings.
    const extracted = extractProfileV4FromLegacy(legacyFivePlane, at);
    expect(extracted.sourceVersion).toBe(4);
    expect(extracted.warnings).toEqual([]);
    expect(extracted.profile.maxThreatClearedByPlane).toEqual({
      wpn_seeker: 4,
      wpn_beam: 2,
      wpn_spread: 0,
      wpn_flamer: 5,
      wpn_flame: 1,
      wpn_chakram: 0,
    });
    expect(extracted.profile.highScores).toEqual(legacyFivePlane.highScores);
    expect(extracted.profile.clearedCampaignPlanes).toEqual(['wpn_seeker', 'wpn_beam']);

    // IndexedDB open with a 5-plane profile + a simSchemaVersion 9 checkpoint retires the v9 checkpoint cleanly.
    const v9Checkpoint = { ...makeCheckpointV4('v9_midrun'), simSchemaVersion: 9 };
    await seedIndexedDb(4, { [PROFILE_V4_KEY]: legacyFivePlane, [RUN_CHECKPOINT_KEY]: v9Checkpoint });
    const storage = await IndexedDBStorageV4.open();
    try {
      const loaded = await storage.loadProfile();
      expect(loaded?.maxThreatClearedByPlane).toEqual({
        wpn_seeker: 4,
        wpn_beam: 2,
        wpn_spread: 0,
        wpn_flamer: 5,
        wpn_flame: 1,
        wpn_chakram: 0,
      });
      expect(loaded?.settings).toEqual(legacyFivePlane.settings);
      expect(await storage.loadCheckpoint(LIVE)).toBeNull();
      expect(noticeKinds(storage)).toContain('retired_legacy_checkpoint');
      expect(storage.upgradeNotices.some((n) => n.detail.includes('retired after a game update'))).toBe(true);
      expect(storage.upgradeNotices.every((n) => !n.detail.includes('simSchemaVersion'))).toBe(true);
    } finally {
      storage.close();
      await deleteDb();
    }
  });

  it('Phase 4-C: seeds legacy Threat-0 on read/mutation, clamps mergeThreatByPlane/profileAccess, deduplicates notices, guards non-integers, fences retired checkpoints & prunes stale sessionStorage leases', async () => {
    // 1. N18-3 / N23-2: mergeProfilesV4 & profileAccess handle missing/NaN/out-of-range threat ranks without NaN.
    const incompleteA = {
      ...createDefaultProfileV4(at),
      maxThreatClearedByPlane: { wpn_seeker: 3, wpn_beam: NaN, wpn_spread: 99, wpn_flamer: -2, wpn_flame: 1 } as unknown as ProfileSaveV4['maxThreatClearedByPlane'],
    };
    const merged = mergeProfilesV4(incompleteA, createDefaultProfileV4(at));
    expect(merged.maxThreatClearedByPlane).toEqual({
      wpn_seeker: 3,
      wpn_beam: 0,
      wpn_spread: 5,
      wpn_flamer: 0,
      wpn_flame: 1,
      wpn_chakram: 0,
    });
    const badges = getAllThreatClearBadges({
      ...incompleteA,
      clearedBossIds: ['boss_s10_crimson_sovereign'],
    });
    expect(badges.highestRankByPlane).toEqual({
      wpn_seeker: 3,
      wpn_beam: 0,
      wpn_spread: 5,
      wpn_flamer: 0,
      wpn_flame: 1,
      wpn_chakram: 0,
    });

    // 2. O13-2 / N23-1: loadProfile & commitProfileMutation seed legacy Threat-0 clearedCampaignPlanes before lastP1Weapon changes.
    const legacyT0 = {
      ...createDefaultProfileV4(at),
      lastP1Weapon: 'wpn_beam' as const,
      clearedBossIds: ['boss_s10_crimson_sovereign'] as const,
      reachedBossIds: ['boss_s10_crimson_sovereign'] as const,
    };
    await seedIndexedDb(4, { [PROFILE_V4_KEY]: legacyT0 });
    const idb = await IndexedDBStorageV4.open();
    try {
      const read = await idb.loadProfile();
      expect(read?.clearedCampaignPlanes).toEqual(['wpn_beam']);
      const mutated = await idb.commitProfileMutation((p) => ({ ...p, lastP1Weapon: 'wpn_spread' }));
      expect(mutated.ok).toBe(true);
      expect(mutated.profile.lastP1Weapon).toBe('wpn_spread');
      expect(mutated.profile.clearedCampaignPlanes).toEqual(['wpn_beam']);

      // 3. O13-7 / N23-5: simSchemaVersion 6..9 & content hash mismatch emit one plain-language notice (deduplicated).
      await seedIndexedDb(4, {
        [PROFILE_V4_KEY]: mutated.profile,
        [RUN_CHECKPOINT_KEY]: { ...makeCheckpointV4('old_v6'), simSchemaVersion: 6 },
      });
    } finally {
      idb.close();
    }
    const idbV6 = await IndexedDBStorageV4.open();
    try {
      expect(await idbV6.loadCheckpoint(LIVE)).toBeNull();
      expect(idbV6.upgradeNotices.some((n) => n.kind === 'retired_legacy_checkpoint' && n.detail.includes('retired after a game update'))).toBe(true);
      expect(idbV6.upgradeNotices.every((n) => !n.detail.includes('simSchemaVersion'))).toBe(true);

      // Content hash mismatch emits one plain-language notice.
      await idbV6.commitSectorCheckpoint({ checkpoint: makeCheckpointV4('hash_old'), profile: createDefaultProfileV4(at) });
      idbV6.releaseRunLock('hash_old');
      expect(await idbV6.loadCheckpoint({ simSchemaVersion: V07_SIM_SCHEMA_VERSION, contentHash: FIXTURE_CONTENT_HASH ^ 0xff })).toBeNull();
      expect(idbV6.upgradeNotices.some((n) => n.kind === 'retired_legacy_checkpoint' && n.detail.includes('game update'))).toBe(true);
    } finally {
      idbV6.close();
    }

    // 4. N23-6: Non-integer schemaVersion / simSchemaVersion / formatVersion are corrupt, never 'future'.
    expect(decodeCheckpointV4({ ...makeCheckpointV4('inf'), schemaVersion: Infinity })).toMatchObject({ kind: 'retire', reason: 'corrupt' });
    expect(decodeCheckpointV4({ ...makeCheckpointV4('frac'), schemaVersion: 4.5 })).toMatchObject({ kind: 'retire', reason: 'corrupt' });
    expect(decodeCheckpointV4({ ...makeCheckpointV4('sim_frac'), simSchemaVersion: 10.5 })).toMatchObject({ kind: 'retire', reason: 'corrupt' });
    const badFormatMock = new MockFileStore();
    badFormatMock.primary = JSON.stringify({ formatVersion: 4.5, profile: null, checkpoint: null });
    await expect(TauriFileStorageV4.open(badFormatMock.bridge)).rejects.toThrow(/format version/);

    // 5. N23-3: saveProfile carries futureVersion in NewerBuildDetectedError, and repeated reads deduplicate notices.
    await seedIndexedDb(4, { [PROFILE_V4_KEY]: { ...createDefaultProfileV4(at), schemaVersion: 7 } });
    const idbFuture = await IndexedDBStorageV4.open();
    try {
      expect(await idbFuture.loadProfile()).toBeNull();
      expect(await idbFuture.loadProfile()).toBeNull();
      expect(idbFuture.upgradeNotices.filter((n) => n.kind === 'newer_build_detected')).toHaveLength(1);
      await expect(idbFuture.saveProfile(createDefaultProfileV4(at))).rejects.toMatchObject({
        name: 'NewerBuildDetectedError',
        futureVersion: 7,
      });
    } finally {
      idbFuture.close();
    }

    // 6. O13-4: IndexedDbTxStore reopens once on unexpected InvalidStateError, but NOT after close().
    await seedIndexedDb(4, { [PROFILE_V4_KEY]: createDefaultProfileV4(at) });
    const idbRecover = await IndexedDBStorageV4.open();
    try {
      // Simulate unexpected browser-side close of the underlying IDBDatabase without calling adapter.close().
      const rawStore = (idbRecover as unknown as { store: { db: IDBDatabase } }).store;
      rawStore.db.close();
      // Next operation hits InvalidStateError, reopens once, and succeeds seamlessly.
      const recoveredProfile = await idbRecover.loadProfile();
      expect(recoveredProfile?.schemaVersion).toBe(4);
    } finally {
      idbRecover.close();
    }
    // After intentional close(), adapter does NOT reopen.
    await expect(idbRecover.loadProfile()).rejects.toThrow();

    // 7. O13-5 & N23-4: writeCheckpoint over retired checkpoint fences active foreign lease and tombstones when unleased.
    await seedIndexedDb(4, {
      [PROFILE_V4_KEY]: createDefaultProfileV4(at),
      [RUN_CHECKPOINT_KEY]: { ...makeCheckpointV4('retired_owner'), simSchemaVersion: 9 },
      run_checkpoint_lease: { runId: 'retired_owner', token: 'other-tab-tok', webLocked: false, expiresAt: Date.now() + 60_000 },
    });
    const idbFence = await IndexedDBStorageV4.open();
    try {
      const blocked = await idbFence.commitSectorCheckpoint({
        checkpoint: makeCheckpointV4('new_owner'),
        profile: createDefaultProfileV4(at),
      });
      expect(blocked.ok).toBe(false);
      if (!blocked.ok) expect(blocked.conflict).toBe('tab_lock');
      // N23-4: notice must NOT be emitted when lease acquisition/fencing fails.
      expect(noticeKinds(idbFence)).not.toContain('retired_legacy_checkpoint');
    } finally {
      idbFence.close();
    }
    // With an expired lease, writeCheckpoint succeeds, tombstones retired_owner, and emits the notice.
    await seedIndexedDb(4, {
      [PROFILE_V4_KEY]: createDefaultProfileV4(at),
      [RUN_CHECKPOINT_KEY]: { ...makeCheckpointV4('retired_owner'), simSchemaVersion: 9 },
      run_checkpoint_lease: { runId: 'retired_owner', token: 'expired-tok', webLocked: false, expiresAt: Date.now() - 1000 },
    });
    const idbTomb = await IndexedDBStorageV4.open();
    try {
      const ok = await idbTomb.commitSectorCheckpoint({
        checkpoint: makeCheckpointV4('new_owner'),
        profile: createDefaultProfileV4(at),
      });
      expect(ok.ok).toBe(true);
      expect(ok.profile.settledRunIds).toContain('retired_owner');
      expect(noticeKinds(idbTomb)).toContain('retired_legacy_checkpoint');
    } finally {
      idbTomb.close();
    }

    // 8. N23-7: Prune stale fire-sharker:run-lease:* sessionStorage keys on claim while preserving unrelated keys.
    const ssMap = new Map<string, string>([
      ['fire-sharker:run-lease:stale_run', 'stale-token'],
      ['unrelated_key', 'keep-me'],
    ]);
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      sessionStorage: {
        get length() { return ssMap.size; },
        key(i: number) { return Array.from(ssMap.keys())[i] ?? null; },
        getItem(k: string) { return ssMap.get(k) ?? null; },
        setItem(k: string, v: string) { ssMap.set(k, v); },
        removeItem(k: string) { ssMap.delete(k); },
      },
    };
    try {
      await deleteDb();
      const idbPrune = await IndexedDBStorageV4.open();
      try {
        await idbPrune.commitSectorCheckpoint({
          checkpoint: makeCheckpointV4('fresh_run'),
          profile: createDefaultProfileV4(at),
        });
        expect(ssMap.has('fire-sharker:run-lease:stale_run')).toBe(false);
        expect(ssMap.has('fire-sharker:run-lease:fresh_run')).toBe(true);
        expect(ssMap.get('unrelated_key')).toBe('keep-me');
      } finally {
        idbPrune.close();
      }
    } finally {
      if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWindow;
      await deleteDb();
    }
  });
});

describe('IndexedDBStorageV4 — recovered progress and settlement fences', () => {
  it('retains the entire durable ledger when a stale caller fills the cap', async () => {
    const ids = (prefix: string) => Array.from({ length: 64 }, (_, i) => prefix + String(i + 1).padStart(2, '0'));
    const stored = { ...createDefaultProfileV4(), settledRunIds: ids('run_') };
    const caller = { ...createDefaultProfileV4(), settledRunIds: ids('run_old_') };
    expect(mergeProfilesV4(stored, caller).settledRunIds).toEqual(stored.settledRunIds);
    expect(mergeProfilesV4(
      { ...stored, settledRunIds: ['b', 'c'] },
      { ...caller, settledRunIds: ['c', 'a', 'a', 'b'] },
    ).settledRunIds).toEqual(['a', 'b', 'c']);

    const storage = track(await IndexedDBStorageV4.open());
    await storage.saveProfile(stored);
    await storage.commitSectorCheckpoint({ checkpoint: makeCheckpointV4('new'), profile: caller });
    const result = await storage.commitSortieSettlement({
      ...makeSettlement('run_64'), profile: caller, deleteCheckpointRunId: null,
    });
    expect(result.stats.totalSorties).toBe(0);
    expect(result.highScores).toEqual([]);
    expect(result.settledRunIds).toEqual(stored.settledRunIds);
    expect(await storage.commitSectorCheckpoint({ checkpoint: makeCheckpointV4('run_64'), profile: caller }))
      .toMatchObject({ ok: false, conflict: 'already_settled' });
  });

  it.each(['settings', 'checkpoint', 'settlement', 'retirement'])('recovers progress before a first %s write', async (op) => {
    const profile = createDefaultProfileV4();
    const archive = {
      ...profile,
      maxThreatClearedByPlane: { ...profile.maxThreatClearedByPlane, wpn_flamer: 3 },
      highScores: [{ score: 42_000, sector: 6, weaponId: 'wpn_flamer', atIso: profile.updatedAtIso }],
    };
    await seedIndexedDb(4, {
      [LEGACY_SQUADRON_SAVE_KEY]: archive,
      ...(op === 'retirement' ? { [RUN_CHECKPOINT_KEY]: makeCheckpointV4('old') } : {}),
    });
    const storage = track(await IndexedDBStorageV4.open());
    if (op === 'settings') {
      await storage.commitProfileMutation((p) => ({ ...p, settings: { ...p.settings, muted: true } }));
    } else if (op === 'checkpoint') {
      await storage.commitSectorCheckpoint({ profile, checkpoint: makeCheckpointV4('new') });
    } else if (op === 'settlement') {
      await storage.commitSortieSettlement({ ...makeSettlement('new'), profile, deleteCheckpointRunId: null });
    } else {
      await storage.loadCheckpoint({ ...LIVE, contentHash: LIVE.contentHash ^ 1 });
    }
    const { records } = await readRawIndexedDb();
    const saved = records[PROFILE_V4_KEY] as ProfileSaveV4;
    expect(saved.maxThreatClearedByPlane.wpn_flamer).toBe(3);
    expect(saved.highScores[0]).toEqual(archive.highScores[0]);
    if (op === 'settings') expect(saved.settings.muted).toBe(true);
    expect(bytes(records[LEGACY_SQUADRON_SAVE_KEY])).toBe(bytes(archive));
  });

  it.each([PROFILE_V4_KEY, LEGACY_SQUADRON_SAVE_KEY])('refuses schema 5 under %s before mutating or touching a lease', async (key) => {
    const records = { [key]: buildFutureV5Save(), [RUN_CHECKPOINT_KEY]: makeCheckpointV4('old') };
    await seedIndexedDb(4, records);
    const storage = track(await IndexedDBStorageV4.open());
    storage.onTabLockConflict = vi.fn();
    const profile = createDefaultProfileV4();
    const mutate = vi.fn(() => profile);
    expect(await storage.commitProfileMutation(mutate)).toMatchObject({ ok: false, reason: 'newer_build' });
    expect(mutate).not.toHaveBeenCalled();
    await expect(storage.saveProfile(profile)).rejects.toBeInstanceOf(NewerBuildDetectedError);
    await expect(storage.commitSortieSettlement({ ...makeSettlement('old'), profile, deleteCheckpointRunId: 'old' }))
      .rejects.toMatchObject({ name: 'NewerBuildDetectedError', detail: key + ' schemaVersion 5', futureVersion: 5 });
    expect(await storage.commitSectorCheckpoint({ profile, checkpoint: makeCheckpointV4('new') }))
      .toMatchObject({ ok: false, conflict: 'newer_build' });
    expect(await storage.loadCheckpoint(LIVE)).toBeNull();
    await storage.deleteCheckpoint('old');
    expect(storage.onTabLockConflict).not.toHaveBeenCalled();
    expect(storage.isDurable).toBe(true);
    expect(noticeKinds(storage)).toEqual(['newer_build_detected']);
    expect(newerBuildWarningV4(storage.upgradeNotices[0]!.detail)).not.toMatch(/memory mode/i);
    expect((await readRawIndexedDb()).records).toEqual(records);
  });

  it.each([false, true])('allows replacement of a settled checkpoint unless a foreign lease is active (%s)', async (active) => {
    const profile = { ...createDefaultProfileV4(), settledRunIds: ['run_A'] };
    await seedIndexedDb(4, {
      [PROFILE_V4_KEY]: profile,
      [RUN_CHECKPOINT_KEY]: makeCheckpointV4('run_A', 'classic_s4', { paidThroughSector: 3 }),
      run_checkpoint_lease: { runId: 'run_A', token: 'other', expiresAt: Date.now() + (active ? 60_000 : -1) },
    });
    const storage = track(await IndexedDBStorageV4.open());
    expect(await storage.peekCheckpoint()).toBeNull();
    const result = await storage.commitSectorCheckpoint({ profile, checkpoint: makeCheckpointV4('run_B') });
    expect(result).toMatchObject(active ? { ok: false, conflict: 'tab_lock' } : { ok: true });
    expect((await readRawIndexedDb()).records[RUN_CHECKPOINT_KEY]).toMatchObject({ runId: active ? 'run_A' : 'run_B' });
  });

  it('tombstones a lone checkpoint even without a profile or legacy archive', async () => {
    await seedIndexedDb(4, { [RUN_CHECKPOINT_KEY]: { ...makeCheckpointV4('lone'), simSchemaVersion: 9 } });
    const storage = track(await IndexedDBStorageV4.open());
    expect(await storage.loadCheckpoint(LIVE)).toBeNull();
    const { records } = await readRawIndexedDb();
    expect(records[RUN_CHECKPOINT_KEY]).toBeUndefined();
    expect(records[PROFILE_V4_KEY]).toMatchObject({ settledRunIds: ['lone'] });
    expect(await storage.commitSectorCheckpoint({ profile: createDefaultProfileV4(), checkpoint: makeCheckpointV4('lone') }))
      .toMatchObject({ ok: false, conflict: 'already_settled' });
  });
});

describe('Checkpoint retirement and lease races', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('silently cancels a heartbeat released while its lease read is pending', async () => {
    const win = new EventTarget();
    vi.stubGlobal('window', win);
    const storage = track(await IndexedDBStorageV4.open());
    const checkpoint = makeCheckpointV4('heartbeat');
    await storage.commitSectorCheckpoint({ profile: createDefaultProfileV4(), checkpoint });
    storage.onTabLockConflict = vi.fn();
    const get = IDBObjectStore.prototype.get;
    const release = vi.fn(() => storage.releaseRunLock('heartbeat'));
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementationOnce(function (this: IDBObjectStore, key) {
      const pending = get.call(this, key);
      if (key === 'run_checkpoint_lease') pending.addEventListener('success', release);
      return pending;
    });
    win.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    await storage.loadProfile();
    expect(release).toHaveBeenCalledOnce();
    expect(storage.onTabLockConflict).not.toHaveBeenCalled();
    expect(await track(await IndexedDBStorageV4.open()).consumeCheckpointForResume('heartbeat')).toEqual(checkpoint);
  });

  const CHECKPOINT_PUTS = ['run_checkpoint_lease', PROFILE_V4_KEY, RUN_CHECKPOINT_KEY] as const;
  /** Fails the first `times` puts of `failKey` as a closed connection would; returns how often that key was put. */
  function failPuts(failKey: string, times: number): () => number {
    const put = IDBObjectStore.prototype.put;
    let attempts = 0;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (key === failKey && ++attempts <= times) throw new DOMException('closed', 'InvalidStateError');
      return put.call(this, value, key);
    });
    return () => attempts;
  }
  /** The stored lease record, which `readRawIndexedDb` leaves out. */
  async function storedLease(): Promise<unknown> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(PROFILE_DB_NAME);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const req = db.transaction(PROFILE_STORE_NAME, 'readonly').objectStore(PROFILE_STORE_NAME).get('run_checkpoint_lease');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  }
  const heldLease = (storage: IndexedDBStorageV4) => (storage as unknown as { lease: { runId: string; token: string } | null }).lease;

  it.each(CHECKPOINT_PUTS)('retries a failed %s put as a fresh claim without reporting a conflict', async (failKey) => {
    const storage = track(await IndexedDBStorageV4.open());
    storage.onTabLockConflict = vi.fn();
    const attempts = failPuts(failKey, 1);
    const checkpoint = makeCheckpointV4('recover');
    const result = await storage.commitSectorCheckpoint({ profile: createDefaultProfileV4(), checkpoint });
    expect(result.ok).toBe(true);
    expect(attempts()).toBe(2);
    expect(storage.onTabLockConflict).not.toHaveBeenCalled();
    expect(await storage.peekCheckpoint()).toEqual(checkpoint);
    // The claim that committed is the one held: it fences other tabs and renews.
    expect(await storedLease()).toMatchObject({ runId: 'recover', token: heldLease(storage)!.token });
    expect(await track(await IndexedDBStorageV4.open()).consumeCheckpointForResume('recover')).toBeNull();
    expect(await storage.commitSectorCheckpoint({ profile: createDefaultProfileV4(), checkpoint })).toMatchObject({ ok: true });
    expect(storage.onTabLockConflict).not.toHaveBeenCalled();
  });

  it.each(CHECKPOINT_PUTS)('an existing lease and its heartbeat survive a rolled-back %s put, and a retried one replaces them', async (failKey) => {
    const setTimer = vi.spyOn(globalThis, 'setInterval');
    const clearTimer = vi.spyOn(globalThis, 'clearInterval');
    const storage = track(await IndexedDBStorageV4.open());
    storage.onTabLockConflict = vi.fn();
    const profile = createDefaultProfileV4();
    const checkpoint = makeCheckpointV4('previous');
    await storage.commitSectorCheckpoint({ profile, checkpoint });
    const previous = heldLease(storage)!;
    expect(setTimer).toHaveBeenCalledOnce();
    const heartbeat = setTimer.mock.results[0]!.value;
    await seedRawCheckpoint({ storage, mock: null }, { ...checkpoint, simSchemaVersion: 9 });
    const before = [(await readRawIndexedDb()).records, await storedLease()];

    failPuts(failKey, 2);
    await expect(storage.commitSectorCheckpoint({ profile, checkpoint: makeCheckpointV4('next') }))
      .rejects.toMatchObject({ name: 'InvalidStateError' });
    vi.mocked(IDBObjectStore.prototype.put).mockRestore();
    expect(heldLease(storage)).toBe(previous);
    expect(clearTimer).not.toHaveBeenCalledWith(heartbeat);
    expect([(await readRawIndexedDb()).records, await storedLease()]).toEqual(before);

    failPuts(failKey, 1);
    expect(await storage.commitSectorCheckpoint({ profile, checkpoint: makeCheckpointV4('next') })).toMatchObject({ ok: true });
    await storage.loadProfile();
    expect(heldLease(storage)!.runId).toBe('next');
    expect(clearTimer).toHaveBeenCalledWith(heartbeat);
    expect(await storedLease()).toMatchObject({ runId: 'next', token: heldLease(storage)!.token });
    expect(storage.onTabLockConflict).not.toHaveBeenCalled();
  });

  it('a claim released after its record was written leaves no lease behind once the write commits', async () => {
    const storage = track(await IndexedDBStorageV4.open());
    const checkpoint = makeCheckpointV4('late_release');
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      const pending = put.call(this, value, key);
      if (key === RUN_CHECKPOINT_KEY) pending.addEventListener('success', () => storage.releaseRunLock('late_release'));
      return pending;
    });
    expect(await storage.commitSectorCheckpoint({ profile: createDefaultProfileV4(), checkpoint })).toMatchObject({ ok: true });
    expect(heldLease(storage)).toBeNull();
    expect(await track(await IndexedDBStorageV4.open()).consumeCheckpointForResume('late_release')).toEqual(checkpoint);
  });

  it('preserves the previous lease when switching runs fails during the lease put', async () => {
    const storage = track(await IndexedDBStorageV4.open());
    const profile = createDefaultProfileV4();
    const checkpoint = makeCheckpointV4('previous');
    await storage.commitSectorCheckpoint({ profile, checkpoint });
    await seedRawCheckpoint({ storage, mock: null }, { ...checkpoint, simSchemaVersion: 9 });
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await expect(storage.commitSectorCheckpoint({ profile, checkpoint: makeCheckpointV4('next') }))
      .rejects.toMatchObject({ name: 'QuotaExceededError' });
    await seedRawCheckpoint({ storage, mock: null }, checkpoint);
    expect(await storage.commitSectorCheckpoint({ profile, checkpoint })).toMatchObject({ ok: true });
  });

  it('cancels a claim released while the lease put is pending', async () => {
    const storage = track(await IndexedDBStorageV4.open());
    const req = { profile: createDefaultProfileV4(), checkpoint: makeCheckpointV4('cancel') };
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore, value, key) {
      const pending = put.call(this, value, key);
      pending.addEventListener('success', () => storage.releaseRunLock('cancel'));
      return pending;
    });
    expect(await storage.commitSectorCheckpoint(req)).toMatchObject({ ok: false, conflict: 'tab_lock' });
    expect(await storage.peekCheckpoint()).toBeNull();
    const other = track(await IndexedDBStorageV4.open());
    expect(await other.commitSectorCheckpoint(req)).toMatchObject({ ok: true });
  });

  it.each(['load', 'replace'])('withholds legacy retirement notices on quota rollback during %s', async (op) => {
    const legacy = buildV3RunCheckpoint(LIVE);
    await seedIndexedDb(4, { [RUN_CHECKPOINT_KEY]: legacy });
    const storage = track(await IndexedDBStorageV4.open());
    const attempt = () => op === 'load'
      ? storage.loadCheckpoint(LIVE)
      : storage.commitSectorCheckpoint({ profile: createDefaultProfileV4(), checkpoint: makeCheckpointV4('new') });
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (key === PROFILE_V4_KEY) throw new DOMException('full', 'QuotaExceededError');
      return put.call(this, value, key);
    });
    await expect(attempt()).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(storage.upgradeNotices).toEqual([]);
    expect(storage.retiredCheckpointNotice).toBeNull();
    expect((await readRawIndexedDb()).records).toEqual({ [RUN_CHECKPOINT_KEY]: legacy });
    vi.restoreAllMocks();
    await attempt();
    expect(noticeKinds(storage)).toEqual(['retired_legacy_checkpoint']);
    expect(storage.retiredCheckpointNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);
  });

  it.each(['load', 'replace'])('waits for desktop atomic commit before reporting incompatible retirement during %s', async (op) => {
    const mock = new MockFileStore();
    const profile = createDefaultProfileV4();
    mock.primary = JSON.stringify({
      formatVersion: 4, profile, checkpoint: { ...makeCheckpointV4('prior'), simSchemaVersion: 9 },
    });
    const storage = track(await TauriFileStorageV4.open(mock.bridge));
    const attempt = () => op === 'load'
      ? storage.loadCheckpoint(LIVE)
      : storage.commitSectorCheckpoint({ profile, checkpoint: makeCheckpointV4('new') });
    mock.failNextWrite = true;
    await expect(attempt()).rejects.toThrow('simulated disk full');
    expect(storage.upgradeNotices).toEqual([]);
    expect(mock.envelope().checkpoint).toMatchObject({ runId: 'prior' });
    await attempt();
    expect(noticeKinds(storage)).toEqual(['retired_legacy_checkpoint']);
    expect(storage.retiredCheckpointNotice).toBeNull();
  });

  it.each(['load', 'replace'])('recognizes the same crashed session during %s without Web Locks', async (op) => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), {
      sessionStorage: {
        getItem: (key: string) => key === 'fire-sharker:run-lease:prior' ? 'reload' : null,
        setItem: vi.fn(), removeItem: vi.fn(),
      },
    }));
    await seedIndexedDb(4, {
      [RUN_CHECKPOINT_KEY]: { ...makeCheckpointV4('prior'), simSchemaVersion: 9 },
      run_checkpoint_lease: { runId: 'prior', token: 'reload', webLocked: false, expiresAt: Date.now() + 60_000 },
    });
    const storage = track(await IndexedDBStorageV4.open());
    storage.onTabLockConflict = vi.fn();
    if (op === 'load') await storage.loadCheckpoint(LIVE);
    else await storage.commitSectorCheckpoint({ profile: createDefaultProfileV4(), checkpoint: makeCheckpointV4('new') });
    expect(storage.onTabLockConflict).not.toHaveBeenCalled();
    expect((await storage.loadProfile())?.settledRunIds).toEqual(['prior']);
  });

  it('requires the prior Web Lock to replace a retired owner with an unexpired Web Lock lease', async () => {
    let held = true;
    const request = vi.fn(async (name: string, _options: LockOptions, callback: LockGrantedCallback<void>) =>
      callback(held && name.endsWith(':prior') ? null : { name, mode: 'exclusive' }));
    vi.stubGlobal('window', Object.assign(new EventTarget(), { navigator: { locks: { request } } }));
    await seedIndexedDb(4, {
      [RUN_CHECKPOINT_KEY]: { ...makeCheckpointV4('prior'), simSchemaVersion: 9 },
      run_checkpoint_lease: { runId: 'prior', token: 'crash', webLocked: true, expiresAt: Date.now() + 60_000 },
    });
    const storage = track(await IndexedDBStorageV4.open());
    const req = { profile: createDefaultProfileV4(), checkpoint: makeCheckpointV4('next') };
    expect(await storage.commitSectorCheckpoint(req)).toMatchObject({ ok: false, conflict: 'tab_lock' });
    held = false;
    expect(await storage.commitSectorCheckpoint(req)).toMatchObject({ ok: true });
    expect((await storage.peekCheckpoint())?.runId).toBe('next');
  });

  it('does not retire a different owner that arrived while awaiting the original Web Lock', async () => {
    const replacement = { ...makeCheckpointV4('replacement'), simSchemaVersion: 9 };
    await seedIndexedDb(4, { [RUN_CHECKPOINT_KEY]: { ...makeCheckpointV4('prior'), simSchemaVersion: 9 } });
    const storage = track(await IndexedDBStorageV4.open());
    const request = async (name: string, _options: LockOptions, callback: LockGrantedCallback<void>) => {
      await seedRawCheckpoint({ storage, mock: null }, replacement);
      return callback({ name, mode: 'exclusive' });
    };
    vi.stubGlobal('window', Object.assign(new EventTarget(), { navigator: { locks: { request } } }));
    await storage.loadCheckpoint(LIVE);
    expect((await readRawIndexedDb()).records).toEqual({ [RUN_CHECKPOINT_KEY]: replacement });
    expect(storage.upgradeNotices).toEqual([]);
  });
});
