// Golden `squadron_save` records exactly as v0.1 (V1), v0.4 (V2 & early V3) and v0.5 (V3) builds
// persisted them. Each builder returns a fresh JSON-clean object (safe for `structuredClone`
// and IndexedDB seeding) with every field of the real schema present.
import type { SquadronSaveV3 } from '../../../../src/content/saveTypes';
import type { BossId, MirrorNodeId } from '../../../../src/content/types';
import { buildCustomSettings, FIXTURE_TIMESTAMPS } from './common';
import type { LegacySquadronSaveV1, LegacySquadronSaveV2, LegacySquadronSaveV3 } from './legacyTypes';

const EMPTY_MODULES = {
  shield_core: null,
  wingman: null,
  ordnance: null,
  avionics: null,
} as const;

/* ------------------------------------------------------------------ */
/* V1 — v0.1..v0.3 (`schemaVersion: 1`, bare loadout presets, wpn_rail) */
/* ------------------------------------------------------------------ */

/**
 * Mid-campaign v0.2 squadron: Sector 1 & 2 bosses cleared with one full dismantle, the
 * legacy `wpn_rail` equipped on P1 and unlocked in the roster, two bare presets, and a
 * `secondaryHardpointUnlocked: false` that the V1->V2 migration must grandfather.
 */
export function buildV1SquadronSave(): LegacySquadronSaveV1 {
  return {
    schemaVersion: 1,
    updatedAtIso: FIXTURE_TIMESTAMPS.v1UpdatedAtIso,
    salvage: 1_250,
    squadronXp: 620,
    squadronRank: 3,
    techTier: 2,
    blueprintFragments: 14,
    blueprintFragmentProgress: { bp_mod_shield_reinforced_cell: 3, bp_chassis_interceptor: 1 },
    unlockedBlueprints: ['bp_mod_shield_graze_siphon', 'bp_mod_avio_afterburner'],
    unlockedAirframes: ['chassis_balanced'],
    secondaryHardpointUnlocked: false,
    unlockedWeapons: ['wpn_spread', 'wpn_flame', 'wpn_rail'],
    unlockedEvolutions: ['evol_spread_buckshot'],
    unlockedModules: {
      mod_shield_graze_siphon: ['standard', 'military'],
      mod_avio_afterburner: ['standard'],
    },
    unlockedActCiphers: 1,
    unlockedBossPractice: [],
    clearedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought'],
    reachedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress'],
    settledRunIds: ['v1-run-001', 'v1-run-002'],
    p1Loadout: {
      airframeId: 'chassis_balanced',
      primaryWeaponId: 'wpn_rail',
      primaryEvolutionId: null,
      secondaryWeaponId: 'wpn_beam',
      secondaryEvolutionId: 'evol_beam_arc',
      modules: {
        shield_core: { moduleId: 'mod_shield_graze_siphon', tier: 'military' },
        wingman: null,
        ordnance: null,
        avionics: { moduleId: 'mod_avio_afterburner', tier: 'standard' },
      },
    },
    p2Loadout: {
      airframeId: 'chassis_balanced',
      primaryWeaponId: 'wpn_spread',
      primaryEvolutionId: 'evol_spread_buckshot',
      secondaryWeaponId: 'wpn_rail',
      secondaryEvolutionId: null,
      modules: { ...EMPTY_MODULES },
    },
    coopModeEnabled: true,
    loadoutPresets: [
      {
        airframeId: 'chassis_balanced',
        primaryWeaponId: 'wpn_beam',
        primaryEvolutionId: 'evol_beam_arc',
        secondaryWeaponId: 'wpn_rail',
        secondaryEvolutionId: null,
        modules: { ...EMPTY_MODULES },
      },
      {
        airframeId: 'chassis_balanced',
        primaryWeaponId: 'wpn_flame',
        primaryEvolutionId: null,
        secondaryWeaponId: null,
        secondaryEvolutionId: null,
        modules: {
          shield_core: { moduleId: 'mod_shield_reinforced_cell', tier: 'standard' },
          wingman: null,
          ordnance: null,
          avionics: null,
        },
      },
    ],
    settings: buildCustomSettings(),
    stats: {
      totalSorties: 27,
      bestScoreSolo: 184_500,
      bestScoreCoop: 96_200,
      bestSector1Ticks: 9_500,
      totalFullDismantles: 1,
    },
  };
}

/* ------------------------------------------------------------------ */
/* V2 — v0.4 (`schemaVersion: 2`, writerBuild '0.4.0', dormant meta layers) */
/* ------------------------------------------------------------------ */

/**
 * Late-campaign v0.4 squadron with every dormant meta layer populated: weapon mastery
 * (including the legacy `wpn_rail` key + `mastery_rail_n*` nodes), 30-blueprint progress,
 * all module tiers, named presets, liveries, contracts, best times and Threat Ranks.
 */
export function buildV2SquadronSave(): LegacySquadronSaveV2 {
  return {
    schemaVersion: 2,
    updatedAtIso: FIXTURE_TIMESTAMPS.v2UpdatedAtIso,
    writerBuild: '0.4.0',
    salvage: 4_321,
    squadronXp: 3_500,
    squadronRank: 6,
    techTier: 3,
    blueprintFragments: 38,
    blueprintFragmentProgress: { bp_proto_avio_afterburner: 2, bp_proto_shield_kill_surge: 1 },
    unlockedBlueprints: [
      'bp_mod_shield_graze_siphon',
      'bp_chassis_interceptor',
      'bp_chassis_gunship',
      'bp_evol_beam_arc',
      'bp_proto_ord_salvage_emp',
    ],
    unlockedAirframes: ['chassis_balanced', 'chassis_interceptor', 'chassis_gunship', 'chassis_phantom'],
    secondaryHardpointUnlocked: true,
    unlockedWeapons: ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_rail'],
    unlockedEvolutions: ['evol_beam_arc', 'evol_beam_pierce', 'evol_spread_buckshot'],
    unlockedModules: {
      mod_shield_graze_siphon: ['standard', 'military', 'prototype'],
      mod_shield_kill_surge: ['standard'],
      mod_avio_afterburner: ['standard', 'military'],
      mod_ord_salvage_emp: ['standard'],
      mod_wing_point_defense: ['standard'],
    },
    unlockedActCiphers: 2,
    unlockedBossPractice: [
      'boss_s1_colossus',
      'boss_s2_dreadnought',
      'boss_s3_rail_fortress',
      'boss_s4_twin_leviathan',
      'boss_s5_cryo_carrier',
    ],
    clearedBossIds: [
      'boss_s1_colossus',
      'boss_s2_dreadnought',
      'boss_s3_rail_fortress',
      'boss_s4_twin_leviathan',
    ],
    reachedBossIds: [
      'boss_s1_colossus',
      'boss_s2_dreadnought',
      'boss_s3_rail_fortress',
      'boss_s4_twin_leviathan',
      'boss_s5_cryo_carrier',
    ],
    // Sector 5 was reached on an abort, so its one-time Reach XP bonus was never paid.
    reachXpPaidBossIds: [
      'boss_s1_colossus',
      'boss_s2_dreadnought',
      'boss_s3_rail_fortress',
      'boss_s4_twin_leviathan',
    ],
    settledRunIds: ['v2-run-alpha', 'v2-run-beta', 'v2-run-gamma'],
    p1Loadout: {
      airframeId: 'chassis_gunship',
      primaryWeaponId: 'wpn_rail',
      primaryEvolutionId: null,
      secondaryWeaponId: 'wpn_beam',
      secondaryEvolutionId: 'evol_beam_pierce',
      modules: {
        shield_core: { moduleId: 'mod_shield_graze_siphon', tier: 'prototype' },
        wingman: { moduleId: 'mod_wing_point_defense', tier: 'standard' },
        ordnance: { moduleId: 'mod_ord_salvage_emp', tier: 'standard' },
        avionics: { moduleId: 'mod_avio_afterburner', tier: 'military' },
      },
    },
    p2Loadout: {
      airframeId: 'chassis_phantom',
      primaryWeaponId: 'wpn_seeker',
      primaryEvolutionId: null,
      secondaryWeaponId: 'wpn_flame',
      secondaryEvolutionId: 'evol_flame_napalm',
      modules: {
        shield_core: { moduleId: 'mod_shield_kill_surge', tier: 'standard' },
        wingman: null,
        ordnance: null,
        avionics: null,
      },
    },
    coopModeEnabled: true,
    loadoutPresets: [
      {
        id: 'preset_arc_lance',
        name: 'ARC LANCE',
        loadout: {
          airframeId: 'chassis_interceptor',
          primaryWeaponId: 'wpn_beam',
          primaryEvolutionId: 'evol_beam_arc',
          secondaryWeaponId: 'wpn_seeker',
          secondaryEvolutionId: null,
          modules: {
            shield_core: { moduleId: 'mod_shield_kill_surge', tier: 'standard' },
            wingman: null,
            ordnance: null,
            avionics: null,
          },
        },
      },
      {
        id: 'preset_napalm',
        name: 'NAPALM RUN',
        loadout: {
          airframeId: 'chassis_phantom',
          primaryWeaponId: 'wpn_flame',
          primaryEvolutionId: 'evol_flame_napalm',
          secondaryWeaponId: null,
          secondaryEvolutionId: null,
          modules: {
            shield_core: null,
            wingman: null,
            ordnance: { moduleId: 'mod_ord_napalm_barrage', tier: 'standard' },
            avionics: null,
          },
        },
      },
    ],
    weaponMastery: {
      wpn_spread: { xp: 2_100, unlockedNodeIds: ['mastery_spread_n1', 'mastery_spread_n2', 'mastery_spread_n3'] },
      wpn_flame: { xp: 950, unlockedNodeIds: ['mastery_flame_n1', 'mastery_flame_n2'] },
      wpn_beam: {
        xp: 3_400,
        unlockedNodeIds: ['mastery_beam_n1', 'mastery_beam_n2', 'mastery_beam_n3', 'mastery_beam_n4', 'mastery_beam_n5'],
      },
      wpn_seeker: { xp: 120, unlockedNodeIds: ['mastery_seeker_n1'] },
      wpn_flamer: { xp: 450, unlockedNodeIds: ['mastery_flamer_n1'] },
      wpn_rail: {
        xp: 1_200,
        unlockedNodeIds: ['mastery_rail_n1', 'mastery_rail_n2', 'mastery_rail_n3', 'mastery_rail_n4', 'mastery_rail_n5'],
      },
    },
    unlockedLiveries: [
      'livery_crimson',
      'livery_amber',
      'livery_olive',
      'livery_cobalt',
      'livery_graphite',
      'livery_otakebi_gold',
    ],
    equippedLiveries: ['livery_olive', 'livery_cobalt'],
    contracts: {
      armedId: 'contract_purist_run',
      completedIds: ['contract_ghost_flight', 'contract_threat3_conqueror'],
    },
    bestSectorTicks: { sec_1_emerald_foothills: 8_200, sec_2_azure_armada: 12_400, sec_3_foundry_rail: 15_100 },
    bestCampaignTicks: 96_400,
    threatRankUnlocked: true,
    maxThreatCleared: 3,
    settings: buildCustomSettings(),
    stats: {
      totalSorties: 63,
      bestScoreSolo: 412_750,
      bestScoreCoop: 238_900,
      bestSector1Ticks: 8_200,
      totalFullDismantles: 4,
    },
  };
}

/* ------------------------------------------------------------------ */
/* V3 — v0.5 (`schemaVersion: 3`, Mirror of Night, liveries, contracts) */
/* ------------------------------------------------------------------ */

const FULL_CLEAR_BOSSES: readonly BossId[] = [
  'boss_s1_colossus',
  'boss_s2_dreadnought',
  'boss_s3_rail_fortress',
  'boss_s4_twin_leviathan',
  'boss_s5_cryo_carrier',
  'boss_s6_otakebi',
];

const FULL_MIRROR_RANKS: Readonly<Record<MirrorNodeId, number>> = {
  mirror_graze_collector: 1,
  mirror_reserve_hull: 2,
  mirror_shield_cap: 2,
  mirror_rerolls: 3,
  mirror_requisition: 3,
  mirror_duo_resonance: 2,
  mirror_vanguard_drop: 1,
  mirror_thrusters: 2,
  mirror_tractor_array: 2,
  mirror_ordnance_bay: 2,
};

/**
 * Fully-cleared v0.5 squadron: every Mirror of Night node at max rank, six bosses cleared
 * (Threat Ranks unlocked, Threat 5 cleared), contracts, liveries, best sector/campaign ticks
 * and all 14 settings customized. Already normalized, so `normalizeSquadronSaveV3` is identity.
 */
export function buildV3SquadronSave(): SquadronSaveV3 {
  return {
    schemaVersion: 3,
    updatedAtIso: FIXTURE_TIMESTAMPS.v3UpdatedAtIso,
    writerBuild: '0.5.0',
    salvage: 2_750,
    mirrorRanks: { ...FULL_MIRROR_RANKS },
    unlockedAirframes: ['chassis_balanced', 'chassis_interceptor', 'chassis_gunship', 'chassis_phantom'],
    unlockedWeapons: ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'],
    unlockedLiveries: [
      'livery_crimson',
      'livery_amber',
      'livery_olive',
      'livery_ochre',
      'livery_arctic',
      'livery_graphite',
    ],
    equippedLiveries: ['livery_arctic', 'livery_ochre'],
    contracts: {
      armedId: 'contract_iron_armada',
      completedIds: ['contract_ghost_flight', 'contract_graze_master', 'contract_speed_blitz'],
    },
    clearedBossIds: [...FULL_CLEAR_BOSSES],
    reachedBossIds: [...FULL_CLEAR_BOSSES],
    unlockedBossPractice: [...FULL_CLEAR_BOSSES],
    unlockedActCiphers: 2,
    threatRankUnlocked: true,
    maxThreatCleared: 5,
    bestSectorTicks: {
      sec_1_emerald_foothills: 7_800,
      sec_2_azure_armada: 11_050,
      sec_3_foundry_rail: 14_300,
      sec_4_scorched_dune: 19_200,
    },
    bestCampaignTicks: 88_500,
    settledRunIds: ['v3-run-001', 'v3-run-002', 'v3-run-003', 'v3-run-004', 'v3-run-005'],
    p1Loadout: { airframeId: 'chassis_interceptor', primaryWeaponId: 'wpn_flamer', secondaryWeaponId: null },
    p2Loadout: { airframeId: 'chassis_gunship', primaryWeaponId: 'wpn_beam', secondaryWeaponId: null },
    coopModeEnabled: true,
    settings: buildCustomSettings(),
    stats: {
      totalSorties: 41,
      bestScoreSolo: 523_400,
      bestScoreCoop: 301_250,
      bestSector1Ticks: 7_800,
      totalFullDismantles: 6,
    },
  };
}

/**
 * V3 record as written by v0.4.0 (`writerBuild: '0.4.0'`): still references `wpn_rail` in the
 * roster/loadouts and carries the retired `mirror_dual_hardpoint` Mirror node.
 */
export function buildLegacyV04V3SquadronSave(): LegacySquadronSaveV3 {
  const base: SquadronSaveV3 = buildV3SquadronSave();
  return {
    ...base,
    updatedAtIso: FIXTURE_TIMESTAMPS.legacyV04V3UpdatedAtIso,
    writerBuild: '0.4.0',
    unlockedWeapons: ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_rail'],
    mirrorRanks: { mirror_dual_hardpoint: 1, mirror_rerolls: 2 },
    p1Loadout: { airframeId: 'chassis_interceptor', primaryWeaponId: 'wpn_rail', secondaryWeaponId: 'wpn_rail' },
    p2Loadout: { airframeId: 'chassis_gunship', primaryWeaponId: 'wpn_beam', secondaryWeaponId: 'wpn_rail' },
  };
}
