// Damaged and newer-build records: what HEAD must reject or default without throwing, and
// what it must leave byte-for-byte untouched on disk.
import { LEGACY_SQUADRON_SAVE_KEY as SQUADRON_SAVE_KEY, RUN_CHECKPOINT_KEY } from '../../../../src/platform/storageV4';
import type { IdbRecordSet } from './idbRecords';
import { FIXTURE_CONTENT_HASH, LEGACY_SIM_SCHEMA_V04, buildV3RunCheckpoint } from './checkpoints';
import { buildCustomSettings, FIXTURE_TIMESTAMPS } from './common';
import { buildV2SquadronSave, buildV3SquadronSave } from './squadronSaves';
import { buildTauriFileStoreV3Envelope, serializeTauriEnvelope, type TauriFileStoreV3Envelope } from './tauriEnvelope';

/** V2 save JSON cut off mid-record (crash during the pre-atomic legacy write). */
export const TRUNCATED_V2_SAVE_JSON: string = JSON.stringify(buildV2SquadronSave()).slice(0, 512);

/** V3 save JSON cut off mid-record. */
export const TRUNCATED_V3_SAVE_JSON: string = JSON.stringify(buildV3SquadronSave()).slice(0, 384);

/** Format-3 desktop envelope cut off mid-document. */
export const TRUNCATED_V3_ENVELOPE_JSON: string = serializeTauriEnvelope(buildTauriFileStoreV3Envelope()).slice(0, 300);

/** V2 record with most fields missing — every gap must fall back to its default, nothing else lost. */
export function buildPartialV2Save(): Record<string, unknown> {
  return {
    schemaVersion: 2,
    salvage: 777,
    settledRunIds: ['partial-run-1'],
    unlockedWeapons: ['wpn_rail'],
    settings: { muted: true, screenShake: 'off' },
    stats: { bestSector1Ticks: 4_321 },
  };
}

/** V3 record whose fields carry the wrong types throughout — normalization must not throw. */
export function buildCorruptV3Save(): Record<string, unknown> {
  return {
    ...buildV3SquadronSave(),
    salvage: 'lots',
    mirrorRanks: 'nope',
    unlockedWeapons: 42,
    unlockedAirframes: ['chassis_balanced', 'not_a_chassis', 7],
    unlockedLiveries: ['livery_crimson', 'livery_fake'],
    equippedLiveries: ['livery_fake', 'livery_olive'],
    contracts: { armedId: 3, completedIds: 'nope' },
    clearedBossIds: 'garbage',
    reachedBossIds: [1, 'boss_s1_colossus', null],
    unlockedBossPractice: {},
    unlockedActCiphers: 'two',
    threatRankUnlocked: 'yes',
    maxThreatCleared: -3,
    bestSectorTicks: { sec_1_emerald_foothills: 'fast', sec_2_azure_armada: 12_000 },
    bestCampaignTicks: 'never',
    settledRunIds: { not: 'an array' },
    p1Loadout: 'garbage',
    p2Loadout: { airframeId: 'chassis_phantom', primaryWeaponId: 'wpn_rail' },
    coopModeEnabled: 'yes',
    writerBuild: 0.6,
    settings: 'garbage',
    stats: [],
  };
}

/**
 * Record written by a newer build (`schemaVersion: 5`). Its exact shape is unknown to HEAD;
 * the only contract is that HEAD refuses it and never overwrites it.
 */
export function buildFutureV5Save(): Record<string, unknown> {
  return {
    schemaVersion: 5,
    updatedAtIso: FIXTURE_TIMESTAMPS.futureV5UpdatedAtIso,
    writerBuild: '0.8.0',
    lastP1Weapon: 'wpn_beam',
    lastP2Weapon: 'wpn_seeker',
    coopModeEnabled: true,
    lastCampaignMode: 'campaign',
    arcadePureDefault: false,
    reachedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought'],
    clearedBossIds: ['boss_s1_colossus'],
    maxThreatClearedByPlane: [1, 0],
    highScores: [{ score: 999_999, sector: 3, weaponId: 'wpn_beam', atIso: '2027-02-28T00:00:00.000Z' }],
    bestSectorTicks: { sec_1_emerald_foothills: 6_000 },
    bestCampaignTicks: 60_000,
    settledRunIds: ['v5-run-1'],
    settings: buildCustomSettings(),
    stats: { totalSorties: 3, bestScoreSolo: 999_999, bestScoreCoop: 0, bestSector1Ticks: 6_000, totalFullDismantles: 0 },
  };
}

/** DB v2 carrying a newer-build save + live-looking checkpoint: HEAD must abort the upgrade in place. */
export function buildFutureV5IdbRecords(): IdbRecordSet {
  return {
    idbVersion: 2,
    records: {
      [SQUADRON_SAVE_KEY]: buildFutureV5Save(),
      [RUN_CHECKPOINT_KEY]: buildV3RunCheckpoint({
        simSchemaVersion: LEGACY_SIM_SCHEMA_V04,
        contentHash: FIXTURE_CONTENT_HASH,
      }),
    },
  };
}

/** Format-3 desktop envelope whose squadron comes from a newer build. */
export function buildFutureV5TauriEnvelope(): TauriFileStoreV3Envelope {
  return buildTauriFileStoreV3Envelope({ squadron: buildFutureV5Save(), backupV1: null, backupV2: null });
}
