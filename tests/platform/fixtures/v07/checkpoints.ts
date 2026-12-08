// Golden `run_checkpoint` records for every checkpoint schema HEAD can meet in the wild.
// `simSchemaVersion` / `contentHash` are explicit seed parameters because they are build-bound:
// pass HEAD's `SIM_SCHEMA_VERSION` + `CONTENT_HASH` for a *live* checkpoint, or the v0.4-era
// constants below for a stale one that HEAD must retire without paying.
import type {
  BankedRunRewards,
  LaunchRunSpec,
  RunCheckpointV1,
  RunCheckpointV2,
  RunCheckpointV3,
} from '../../../../src/content/saveTypes';
import { createDefaultMirrorRanks } from '../../../../src/content/mirror';
import { DEFAULT_RUN_RULES } from '../../../../src/content/types';
import { buildResolvedLoadout, FIXTURE_TIMESTAMPS } from './common';

/** `SIM_SCHEMA_VERSION` written by v0.4 builds — stale on HEAD, which writes 5. */
export const LEGACY_SIM_SCHEMA_V04 = 4;
/** Deterministic stand-in for the runtime-computed `CONTENT_HASH` ("seed 4040"). */
export const FIXTURE_CONTENT_HASH = 0x5eed_4040;

export interface CheckpointSeed {
  readonly simSchemaVersion: number;
  readonly contentHash: number;
}

export const CHECKPOINT_RUN_IDS = {
  v1: 'v1-run-live',
  v2: 'v2-run-live',
  v3: 'v3-run-live',
} as const;

export function buildLaunchSpec(seed: number, p1 = buildResolvedLoadout()): LaunchRunSpec {
  return {
    rules: { ...DEFAULT_RUN_RULES, maxSectorIndex: 5, maxWeaponLevel: 6, armedContractId: 'contract_iron_armada' },
    seed,
    mode: 'solo',
    sectorStart: 'sec_1_emerald_foothills',
    startWeaponLevel: 1,
    initialAutofire: [true, true],
    p1Loadout: p1,
    p2Loadout: null,
    ownedBlueprints: ['bp_mod_shield_graze_siphon', 'bp_chassis_interceptor'],
    alreadyClearedBossIds: ['boss_s1_colossus'],
    initialRerolls: 2,
    mirrorRanks: { ...createDefaultMirrorRanks(), mirror_graze_collector: 1, mirror_rerolls: 2 },
  };
}

export function buildBankedRewards(): BankedRunRewards {
  return {
    salvage: 320,
    squadronXp: 140,
    blueprintFragments: 2,
    blueprintFragmentProgress: { bp_mod_avio_afterburner: 1 },
    newBlueprints: [],
    clearedBossIds: ['boss_s1_colossus'],
    reachedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought'],
    weaponMasteryXp: { wpn_beam: 60 },
    completedContractIds: [],
    trueClear: false,
  };
}

/** v0.1..v0.3 checkpoint: no `ownerRunId`, no `launchSpec`, bare world snapshot. */
export function buildV1RunCheckpoint(seed: CheckpointSeed, runId: string = CHECKPOINT_RUN_IDS.v1): RunCheckpointV1 {
  const spec = buildLaunchSpec(0x77);
  return {
    schemaVersion: 1,
    runId,
    savedAtIso: FIXTURE_TIMESTAMPS.checkpointSavedAtIso,
    simSchemaVersion: seed.simSchemaVersion,
    contentHash: seed.contentHash,
    paidThroughSector: 1,
    mode: 'solo',
    nextSectorId: 'sec_2_azure_armada',
    seed: spec.seed,
    p1LoadoutSnapshot: spec.p1Loadout,
    p2LoadoutSnapshot: null,
    worldSnapshot: { tick: 500 },
    inputLog: [],
    retrofitCommands: [],
    bankedRewards: { ...buildBankedRewards(), salvage: 100, squadronXp: 40 },
  };
}

/**
 * v0.4 coop checkpoint whose serialized world still names the pre-rename `wpn_rail` and the
 * `ham*_rail_*` hammer ids (the typed snapshots were already migrated in memory when it was
 * written; `worldSnapshot` is opaque `unknown` and keeps whatever the sim serialized).
 */
export function buildV2RunCheckpoint(seed: CheckpointSeed, runId: string = CHECKPOINT_RUN_IDS.v2): RunCheckpointV2 {
  const p1 = buildResolvedLoadout();
  const p2 = buildResolvedLoadout({ airframeId: 'chassis_interceptor', primaryWeaponId: 'wpn_seeker' });
  const spec: LaunchRunSpec = { ...buildLaunchSpec(0xb0b, p1), mode: 'coop', p2Loadout: p2 };
  return {
    schemaVersion: 2,
    ownerRunId: runId,
    runId,
    savedAtIso: FIXTURE_TIMESTAMPS.checkpointSavedAtIso,
    simSchemaVersion: seed.simSchemaVersion,
    contentHash: seed.contentHash,
    paidThroughSector: 1,
    mode: 'coop',
    nextSectorId: 'sec_2_azure_armada',
    seed: spec.seed,
    launchSpec: spec,
    p1LoadoutSnapshot: p1,
    p2LoadoutSnapshot: p2,
    worldSnapshot: {
      schemaVersion: seed.simSchemaVersion,
      tick: 31_000,
      players: [
        {
          loadout: { ...p1, primaryWeaponId: 'wpn_rail' },
          hammers: [
            { hammerId: 'ham1_rail_ricochet', weaponId: 'wpn_rail', grantedAtTick: 120 },
            { hammerId: 'ham2_rail_executioner', weaponId: 'wpn_rail', grantedAtTick: 3_300 },
          ],
        },
        { loadout: p2, hammers: [] },
      ],
    },
    inputLog: [0, 1, 0, 0],
    retrofitCommands: [{ atTick: 800, pilot: 1, action: 'pick_2' }],
    bankedRewards: { ...buildBankedRewards(), salvage: 210, squadronXp: 90 },
  };
}

/** v0.5 checkpoint (`schemaVersion: 3`) — "legacy" only from the v0.7 V4 perspective. */
export function buildV3RunCheckpoint(seed: CheckpointSeed, runId: string = CHECKPOINT_RUN_IDS.v3): RunCheckpointV3 {
  const spec = buildLaunchSpec(0xc0_ffee);
  return {
    schemaVersion: 3,
    ownerRunId: runId,
    runId,
    savedAtIso: FIXTURE_TIMESTAMPS.checkpointSavedAtIso,
    simSchemaVersion: seed.simSchemaVersion,
    contentHash: seed.contentHash,
    paidThroughSector: 2,
    mode: 'solo',
    nextSectorId: 'sec_3_foundry_rail',
    seed: spec.seed,
    launchSpec: spec,
    p1LoadoutSnapshot: spec.p1Loadout,
    p2LoadoutSnapshot: null,
    worldSnapshot: { schemaVersion: seed.simSchemaVersion, tick: 48_120, players: [{ loadout: spec.p1Loadout, hammers: [] }] },
    inputLog: [0, 0, 1, 0, 0, 2, 0],
    retrofitCommands: [
      { atTick: 1_000, pilot: 0, action: 'pick_1' },
      { atTick: 2_400, pilot: 0, action: 'reroll' },
    ],
    bankedRewards: buildBankedRewards(),
    maxSectorIndex: 5,
  };
}
