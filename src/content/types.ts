// Fire Sharker v0.1 — decoupled, data-driven content schema.
//
// Unit conventions (all integers; zero runtime float trig):
//   *Fx     Q24.8 fixed-point space/velocity (256 fx = 1 px)
//   *Sub    SubHp damage/HP ×100 (100 sub = 1.00 HP)
//   *Bps    basis points (10_000 = 1.00×; 2_500 = 25%)
//   *Ang    Angle1024 (0 = +X, 256 = +Y down, 512 = -X, 768 = -Y up)
//   *Ticks  simulation ticks (60 Hz)
//   *Gauge  Capacitor / Bomb-Fragment gauge units (600_000 = full)

import type { DoctrineKitDef, DoctrineKitId } from './doctrineKits';
import type { ParBuild, RefitScheduleEntry } from './draftSchedule';
import type { BUILTIN_FLIGHT_PATHS } from './flightPaths';
import type { SystemModuleDef, SystemModuleId } from './systemModules';
import type { THREAT_RANKS } from './threatRanks';
import type { WeaponPlaneDef } from './weaponPlanes';
import type { WeaponUpgradeDef, WeaponUpgradeId } from './weaponUpgrades';

/* ------------------------------------------------------------------ */
/* Identity unions                                                     */
/* ------------------------------------------------------------------ */

export type AirframeId = 'chassis_balanced' | 'chassis_interceptor' | 'chassis_gunship' | 'chassis_phantom';

export type WeaponId = 'wpn_spread' | 'wpn_flame' | 'wpn_beam' | 'wpn_seeker' | 'wpn_flamer';

export type WeaponLevel = 1 | 2 | 3 | 4 | 5 | 6;

/* ------------------------------------------------------------------ */
/* v0.4 Hades Buildcraft & Mirror of Night identity unions             */
/* ------------------------------------------------------------------ */

export type SponsorId = 'inferno' | 'volt' | 'ballistics' | 'swarm' | 'aegis';

export type BoonRarity = 'common' | 'rare' | 'heroic' | 'duo';

export type DraftKind = 'boon' | 'hammer_1' | 'hammer_2';

export type MirrorNodeId =
  | 'mirror_graze_collector'
  | 'mirror_reserve_hull'
  | 'mirror_shield_cap'
  | 'mirror_rerolls'
  | 'mirror_requisition'
  | 'mirror_duo_resonance'
  | 'mirror_vanguard_drop'
  | 'mirror_thrusters'
  | 'mirror_tractor_array'
  | 'mirror_ordnance_bay';

export type CoreBoonId =
  // Inferno (5)
  | 'boon_inferno_napalm_barrage'
  | 'boon_inferno_cinder_shots'
  | 'boon_inferno_scorched_detonation'
  | 'boon_inferno_thermal_purge'
  | 'boon_inferno_blazing_overdrive'
  // Volt (5)
  | 'boon_volt_graze_siphon'
  | 'boon_volt_kill_surge'
  | 'boon_volt_static_arc'
  | 'boon_volt_graze_radar'
  | 'boon_volt_supercharge'
  // Ballistics (5)
  | 'boon_ballistics_armor_breaker'
  | 'boon_ballistics_dismantle_payday'
  | 'boon_ballistics_bomb_shrapnel'
  | 'boon_ballistics_salvage_emp'
  | 'boon_ballistics_quickdraw_shockwave'
  // Swarm (5)
  | 'boon_swarm_flank_turrets'
  | 'boon_swarm_micro_missile'
  | 'boon_swarm_point_defense'
  | 'boon_swarm_wingman_sync'
  | 'boon_swarm_focus_overclock'
  // Aegis (5)
  | 'boon_aegis_reinforced_cell'
  | 'boon_aegis_shielded_ram'
  | 'boon_aegis_medal_tractor'
  | 'boon_aegis_emergency_bulwark'
  | 'boon_aegis_afterburner_thrusters';

export type DuoBoonId =
  | 'duo_plasma_storm'
  | 'duo_cinder_drones'
  | 'duo_tempest_capacitor'
  | 'duo_barrage_protocol'
  | 'duo_thermobaric_payload'
  | 'duo_vanguard_breaker';

export type BoonId = CoreBoonId | DuoBoonId;

export type Hammer1Id =
  | 'ham1_spread_flak'
  | 'ham1_spread_buckshot'
  | 'ham1_spread_ricochet'
  | 'ham1_flame_napalm'
  | 'ham1_flame_backdraft'
  | 'ham1_flame_jet_lance'
  | 'ham1_beam_railbeam'
  | 'ham1_beam_arc'
  | 'ham1_beam_refraction'
  | 'ham1_seeker_macross'
  | 'ham1_seeker_breach'
  | 'ham1_seeker_salvo'
  | 'ham1_flamer_hydra_sweep'
  | 'ham1_flamer_crown_nova'
  | 'ham1_flamer_twin_core';

export type Hammer2Id =
  | 'ham2_spread_overpressure'
  | 'ham2_spread_shrapnel_fuse'
  | 'ham2_spread_wide_sweep'
  | 'ham2_flame_napalm_linger'
  | 'ham2_flame_cinder_burst'
  | 'ham2_flame_wildfire'
  | 'ham2_beam_overpierce'
  | 'ham2_beam_resonance'
  | 'ham2_beam_prism_nova'
  | 'ham2_seeker_swarm_echo'
  | 'ham2_seeker_proximity_fuse'
  | 'ham2_seeker_focus_overclock'
  | 'ham2_flamer_scorch_trail'
  | 'ham2_flamer_dragon_focus'
  | 'ham2_flamer_solar_crown';

export type HammerId = Hammer1Id | Hammer2Id;

export interface DraftOption {
  readonly kind: DraftKind;
  readonly id: BoonId | HammerId;
  readonly rarity: BoonRarity;
  readonly sponsorId: SponsorId | null;
  readonly weaponId: WeaponId | null;
  readonly nextRank: number;
}

export interface ActiveBoonEntry {
  readonly boonId: BoonId;
  rarity: BoonRarity;
  rank: number;
}

export interface ActiveHammerEntry {
  readonly weaponId: WeaponId;
  readonly hammerId: HammerId;
}

export interface ParSectorBuild {
  readonly sectorIndex: 0 | 1 | 2 | 3 | 4 | 5;
  readonly parWeaponLevel: WeaponLevel;
  readonly parPips: number;
  readonly initialDraftQueue: readonly DraftKind[];
}

/** Shared par build progression across Sectors 1–6 (Drop-In, Boss Practice & test gates). */
export const PAR_BUILD_BY_SECTOR: readonly [
  ParSectorBuild,
  ParSectorBuild,
  ParSectorBuild,
  ParSectorBuild,
  ParSectorBuild,
  ParSectorBuild,
] = [
  { sectorIndex: 0, parWeaponLevel: 3, parPips: 0, initialDraftQueue: ['boon'] },
  { sectorIndex: 1, parWeaponLevel: 4, parPips: 1, initialDraftQueue: ['hammer_1', 'boon', 'boon'] },
  { sectorIndex: 2, parWeaponLevel: 5, parPips: 0, initialDraftQueue: ['hammer_1', 'boon', 'boon', 'boon', 'boon'] },
  { sectorIndex: 3, parWeaponLevel: 5, parPips: 3, initialDraftQueue: ['hammer_1', 'boon', 'boon', 'boon', 'boon', 'boon'] },
  {
    sectorIndex: 4,
    parWeaponLevel: 6,
    parPips: 0,
    initialDraftQueue: ['hammer_1', 'hammer_2', 'boon', 'boon', 'boon', 'boon', 'boon', 'boon', 'boon'],
  },
  {
    sectorIndex: 5,
    parWeaponLevel: 6,
    parPips: 0,
    initialDraftQueue: ['hammer_1', 'hammer_2', 'boon', 'boon', 'boon', 'boon', 'boon', 'boon', 'boon', 'boon'],
  },
] as const;

export type EvolutionId =
  | 'evol_flame_napalm'
  | 'evol_flame_backdraft'
  | 'evol_spread_flak'
  | 'evol_spread_buckshot'
  | 'evol_beam_pierce'
  | 'evol_beam_arc';

export type ModuleSlot = 'shield_core' | 'wingman' | 'ordnance' | 'avionics';

export type ModuleTier = 'standard' | 'military' | 'prototype';

export type ModuleId =
  | 'mod_shield_graze_siphon'
  | 'mod_shield_reinforced_cell'
  | 'mod_shield_kill_surge'
  | 'mod_wing_point_defense'
  | 'mod_wing_flank_turrets'
  | 'mod_wing_micro_missile'
  | 'mod_ord_salvage_emp'
  | 'mod_ord_napalm_barrage'
  | 'mod_avio_afterburner'
  | 'mod_avio_power_retention'
  | 'mod_avio_medal_tractor'
  | 'mod_avio_drone_focus';

export type RetrofitId =
  | 'rf_armor_breaker'
  | 'rf_medal_magnet'
  | 'rf_graze_overcharge'
  | 'rf_bomb_shrapnel'
  | 'rf_graze_radar'
  | 'rf_flame_cinder_burst'
  | 'rf_spread_choke'
  | 'rf_beam_harmonic'
  | 'rf_swap_shockwave'
  | 'rf_swap_quickdraw'
  | 'rf_wingman_sync'
  | 'rf_napalm_linger'
  | 'rf_backdraft_shrapnel'
  | 'rf_flak_fuse'
  | 'rf_buckshot_point'
  | 'rf_rail_overpierce'
  | 'rf_arc_extra_hop'
  | 'rf_emp_overclock'
  | 'rf_afterburner_wake'
  | 'rf_dismantle_specialist'
  | 'rf_coop_tether';

export type EnemyId =
  | 'enemy_infantry_squad'
  | 'enemy_light_tank'
  | 'enemy_heavy_tank'
  | 'enemy_shutter_bunker'
  | 'enemy_aa_turret'
  | 'enemy_fuel_depot'
  | 'enemy_bomb_depot'
  | 'enemy_supply_convoy_truck'
  | 'enemy_scout_fighter'
  | 'enemy_flank_interceptor'
  | 'enemy_missile_corvette'
  | 'enemy_heavy_gunship'
  | 'enemy_red_blimp'
  | 'enemy_retrofit_zeppelin'
  | 'enemy_boss_drone'
  // Sector 2 — Azure Armada
  | 'enemy_gunboat'
  | 'enemy_destroyer'
  | 'enemy_sea_convoy'
  | 'enemy_torpedo_bomber'
  | 'enemy_coastal_battery'
  | 'enemy_carrier_ace'
  // Sector 3 — Foundry Rail Corridor
  | 'enemy_rail_locomotive'
  | 'enemy_rail_flak_car'
  | 'enemy_rail_cannon_car'
  | 'enemy_heavy_crawler'
  | 'enemy_slag_minelayer'
  | 'enemy_foundry_interceptor'
  // Sector 4 — Scorched Dune Bastion
  | 'enemy_desert_shutter_bunker'
  | 'enemy_desert_convoy'
  | 'enemy_dune_skimmer'
  | 'enemy_mirage_ace'
  | 'enemy_rocket_battery'
  // Sector 5 — Frostbound Perimeter
  | 'enemy_radar_spire'
  | 'enemy_turret_grid_node'
  | 'enemy_cryo_interceptor'
  | 'enemy_glacier_gunship'
  | 'enemy_cryo_mine_drone'
  // Sector 6 — Sky Citadel "Otakebi"
  | 'enemy_sky_frigate'
  | 'enemy_citadel_flak_turret'
  | 'enemy_aegis_ace'
  | 'enemy_citadel_rail_drone'
  // v0.6 Toaplan Heavy Set-Piece Vehicles & Destructible Landmarks
  | 'enemy_heavy_landship'
  | 'enemy_heavy_cruiser'
  | 'enemy_super_bomber'
  | 'enemy_heavy_turret'
  | 'enemy_destructible_hangar'
  | 'enemy_destructible_bridge'
  // Classic 10-Stage Campaign authentic mini-bosses
  | 'enemy_classic_heavy_tank';

export type BossId =
  | 'boss_s1_colossus'
  | 'boss_s2_dreadnought'
  | 'boss_s3_rail_fortress'
  | 'boss_s4_twin_leviathan'
  | 'boss_s5_cryo_carrier'
  | 'boss_s6_otakebi'
  // Unique Classic 10-Stage Campaign Bosses (Stages 2..10; Stage 1 has 2 mini-bosses & no end boss)
  | 'boss_c2_gantry'
  | 'boss_c3_battleship'
  | 'boss_c4_rail_dome'
  | 'boss_c5_hover_tank'
  | 'boss_c6_super_bomber'
  | 'boss_c7_bomber_trio'
  | 'boss_c8_carrier'
  | 'boss_c9_hovercraft_trio'
  | 'boss_c10_mega_fortress';

export type BossPartId =
  | 'boss_s1_colossus_core'
  | 'boss_s1_colossus_turret_fl'
  | 'boss_s1_colossus_turret_fr'
  | 'boss_s1_colossus_turret_rl'
  | 'boss_s1_colossus_turret_rr'
  | 'boss_s2_dreadnought_core'
  | 'boss_s2_dreadnought_turret_fl'
  | 'boss_s2_dreadnought_turret_fr'
  | 'boss_s2_dreadnought_turret_rl'
  | 'boss_s2_dreadnought_turret_rr'
  | 'boss_s2_dreadnought_aa_l'
  | 'boss_s2_dreadnought_aa_r'
  | 'boss_s3_rail_fortress_core'
  | 'boss_s3_rail_fortress_turret_fl'
  | 'boss_s3_rail_fortress_turret_fr'
  | 'boss_s3_rail_fortress_turret_rl'
  | 'boss_s3_rail_fortress_turret_rr'
  | 'boss_s4_twin_leviathan_core_l'
  | 'boss_s4_twin_leviathan_core_r'
  | 'boss_s4_twin_leviathan_turret_fl'
  | 'boss_s4_twin_leviathan_turret_rl'
  | 'boss_s4_twin_leviathan_turret_fr'
  | 'boss_s4_twin_leviathan_turret_rr'
  | 'boss_s5_cryo_carrier_core'
  | 'boss_s5_cryo_carrier_turret_fl'
  | 'boss_s5_cryo_carrier_turret_fr'
  | 'boss_s5_cryo_carrier_turret_rl'
  | 'boss_s5_cryo_carrier_turret_rr'
  | 'boss_s5_cryo_carrier_pylon_l'
  | 'boss_s5_cryo_carrier_pylon_r'
  | 'boss_s6_otakebi_wing_fl'
  | 'boss_s6_otakebi_wing_fr'
  | 'boss_s6_otakebi_wing_rl'
  | 'boss_s6_otakebi_wing_rr'
  | 'boss_s6_otakebi_pylon_l'
  | 'boss_s6_otakebi_pylon_r'
  | 'boss_s6_otakebi_core'
  // Unique Classic Boss Parts (Stages 2..10)
  | 'boss_c2_gantry_core'
  | 'boss_c2_gantry_turret_l'
  | 'boss_c2_gantry_turret_r'
  | 'boss_c2_gantry_tread_l'
  | 'boss_c2_gantry_tread_r'
  | 'boss_c3_battleship_core'
  | 'boss_c3_battleship_flak_fl'
  | 'boss_c3_battleship_flak_fr'
  | 'boss_c3_battleship_flak_rl'
  | 'boss_c3_battleship_flak_rr'
  | 'boss_c3_battleship_hatch'
  | 'boss_c4_rail_dome_core'
  | 'boss_c4_rail_dome_armor_l'
  | 'boss_c4_rail_dome_armor_r'
  | 'boss_c4_rail_dome_cannon_l'
  | 'boss_c4_rail_dome_cannon_r'
  | 'boss_c5_hover_tank_core'
  | 'boss_c5_hover_tank_pod_l'
  | 'boss_c5_hover_tank_pod_r'
  | 'boss_c6_super_bomber_core'
  | 'boss_c6_super_bomber_wing_fl'
  | 'boss_c6_super_bomber_wing_fr'
  | 'boss_c6_super_bomber_wing_rl'
  | 'boss_c6_super_bomber_wing_rr'
  | 'boss_c7_bomber_trio_core'
  | 'boss_c7_bomber_trio_wing_l'
  | 'boss_c7_bomber_trio_wing_r'
  | 'boss_c7_bomber_trio_turret_l'
  | 'boss_c7_bomber_trio_turret_r'
  | 'boss_c8_carrier_core'
  | 'boss_c8_carrier_hatch_fl'
  | 'boss_c8_carrier_hatch_fr'
  | 'boss_c8_carrier_hatch_rl'
  | 'boss_c8_carrier_hatch_rr'
  | 'boss_c9_hovercraft_trio_core'
  | 'boss_c9_hovercraft_trio_escort_l'
  | 'boss_c9_hovercraft_trio_escort_r'
  | 'boss_c9_hovercraft_trio_gun_l'
  | 'boss_c9_hovercraft_trio_gun_r'
  | 'boss_c10_mega_fortress_core'
  | 'boss_c10_mega_fortress_quad'
  | 'boss_c10_mega_fortress_fl'
  | 'boss_c10_mega_fortress_fr'
  | 'boss_c10_mega_fortress_rl'
  | 'boss_c10_mega_fortress_rr';

export type BlueprintId =
  | 'bp_mod_shield_graze_siphon'
  | 'bp_mod_shield_reinforced_cell'
  | 'bp_mod_shield_kill_surge'
  | 'bp_mod_wing_point_defense'
  | 'bp_mod_wing_flank_turrets'
  | 'bp_mod_wing_micro_missile'
  | 'bp_mod_ord_salvage_emp'
  | 'bp_mod_ord_napalm_barrage'
  | 'bp_mod_avio_afterburner'
  | 'bp_mod_avio_power_retention'
  | 'bp_mod_avio_medal_tractor'
  | 'bp_mod_avio_drone_focus'
  | 'bp_proto_shield_graze_siphon'
  | 'bp_proto_shield_reinforced_cell'
  | 'bp_proto_shield_kill_surge'
  | 'bp_proto_wing_point_defense'
  | 'bp_proto_wing_flank_turrets'
  | 'bp_proto_wing_micro_missile'
  | 'bp_proto_ord_salvage_emp'
  | 'bp_proto_ord_napalm_barrage'
  | 'bp_proto_avio_afterburner'
  | 'bp_proto_avio_power_retention'
  | 'bp_proto_avio_medal_tractor'
  | 'bp_proto_avio_drone_focus'
  | 'bp_evol_flame_napalm'
  | 'bp_evol_spread_buckshot'
  | 'bp_evol_beam_arc'
  | 'bp_chassis_interceptor'
  | 'bp_chassis_gunship'
  | 'bp_chassis_phantom';

export type SectorId =
  | 'sec_1_emerald_foothills'
  | 'sec_2_azure_armada'
  | 'sec_3_foundry_rail'
  | 'sec_4_scorched_dune'
  | 'sec_5_frostbound_perimeter'
  | 'sec_6_sky_citadel';

export type ClassicSectorId =
  | 'classic_s1'
  | 'classic_s2'
  | 'classic_s3'
  | 'classic_s4'
  | 'classic_s5'
  | 'classic_s6'
  | 'classic_s7'
  | 'classic_s8'
  | 'classic_s9'
  | 'classic_s10';

export type CampaignSectorId = SectorId | ClassicSectorId;

export type SemanticTileKind =
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16
  | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24;

export interface SectorTilemapDef {
  readonly cols: 20;
  readonly rows: number;
  /** Row-major `(SemanticTileKind | (flipH ? 0x80 : 0))` (row 0 = start of sector, scrolling upward). */
  readonly tiles: Uint8Array | readonly number[];
  /** Logical height of each metatile row in px (default 16). */
  readonly rowHeightPx: number;
  /** Biome sector id used to paint this tilemap (`SectorId` or `ClassicSectorId`). */
  readonly biomeId: CampaignSectorId;
}

export interface SplineStepDef {
  readonly angle1024: number;
  readonly durationTicks: number;
  readonly fireActive?: boolean;
  readonly pause?: boolean;
  readonly speedBps?: number;
}

export interface SplinePathDef {
  readonly id: string;
  readonly startXFx?: number;
  readonly startYFx?: number;
  readonly steps: readonly SplineStepDef[];
}

export interface LinkedTurretMountDef {
  readonly offsetXFx: number;
  readonly offsetYFx: number;
  readonly hpScaleBps?: number;
}

/** Canonical OST catalog (Core 13 tracks + 7 Classic Fire Shark YM2612 tracks; re-exported by `src/audio/types.ts`). */
export type TrackId =
  | 'bgm_title'
  | 'bgm_debrief'
  | 'bgm_sector1'
  | 'bgm_sector2'
  | 'bgm_sector3'
  | 'bgm_sector4'
  | 'bgm_sector5'
  | 'bgm_sector6'
  | 'bgm_boss1'
  | 'bgm_boss_act'
  | 'bgm_boss_otakebi'
  | 'bgm_victory'
  | 'bgm_gameover'
  | 'bgm_classic_s1'
  | 'bgm_classic_s2'
  | 'bgm_classic_s3'
  | 'bgm_classic_s4'
  | 'bgm_classic_s5'
  | 'bgm_classic_victory'
  | 'bgm_classic_gameover';

/** Sector-boss theme literal (kept as `'bgm_boss1'` for audio/replay compatibility). */
export const BGM_BOSS_SECTOR = 'bgm_boss1' as const;

/** UI audio cue literals (re-exported by `src/audio/types.ts` and `src/app/hudStore.ts`). */
export type UiCueType =
  | 'ui_nav'
  | 'ui_confirm'
  | 'ui_cancel'
  | 'ui_error'
  | 'ui_craft'
  | 'ui_blueprint_unlock'
  | 'ui_rank_up'
  | 'ui_threat_select'
  | 'ui_contract_complete';

export type ContractId = string;
export type LiveryColorGroup = 'red' | 'gold' | 'green' | 'blue' | 'slate';
export type LiveryId =
  | 'livery_crimson'
  | 'livery_amber'
  | 'livery_olive'
  | 'livery_cobalt'
  | 'livery_ochre'
  | 'livery_arctic'
  | 'livery_graphite'
  | 'livery_otakebi_gold';
export type SortieKind = 'campaign' | 'boss_practice' | 'drop_in';

export interface RunRules {
  readonly kind: SortieKind;
  readonly startSectorIndex: number;
  readonly startSegmentIndex: number;
  readonly practicePhase: 1 | 2 | 3;
  readonly maxSectorIndex: number;
  readonly maxWeaponLevel: WeaponLevel;
  readonly rewardRateBps: number;
  readonly rewardsEnabled: boolean;
  readonly fragmentsEnabled: boolean;
  readonly fullClearEligible: boolean;
  readonly threatRank: number;
  readonly sortieMultCapBps: number;
  readonly grazeMomentumMaxBps: number;
  readonly armedContractId: ContractId | null;
  readonly mirrorDisabled?: boolean;
  readonly initialDraftQueue?: readonly DraftKind[];
}

export const DEFAULT_RUN_RULES: RunRules = {
  kind: 'campaign',
  startSectorIndex: 0,
  startSegmentIndex: 0,
  practicePhase: 1,
  maxSectorIndex: 0,
  maxWeaponLevel: 4,
  rewardRateBps: 10_000,
  rewardsEnabled: true,
  fragmentsEnabled: true,
  fullClearEligible: true,
  threatRank: 0,
  sortieMultCapBps: 30_000,
  grazeMomentumMaxBps: 15_000,
  armedContractId: null,
  mirrorDisabled: false,
  initialDraftQueue: [],
};

export type TechTier = 1 | 2 | 3;

export type AltitudeLayer = 'ground' | 'air';

export type EnemyBulletShape = 'orb' | 'diamond' | 'needle';

export type OrdnanceKind = 'none' | 'missile' | 'mine' | 'heavy_rocket';

/** Tags usable as retrofit prerequisites / wave modifiers / behavior filters. */
export type LoadoutTag =
  | WeaponId
  | EvolutionId
  | AirframeId
  | 'has_secondary'
  | 'has_shield_core'
  | 'has_wingman'
  | 'has_ordnance_mod'
  | 'has_active_avionics'
  | 'mode_coop';

/* ------------------------------------------------------------------ */
/* Resolved pilot loadout (immutable snapshot injected into sim/replay) */
/* ------------------------------------------------------------------ */

/** Bitmask over `ResolvedPilotLoadout.flags`. */
export const LOADOUT_FLAG = {
  POWER_RETENTION: 1 << 0,
  AFTERBURNER_DASH: 1 << 1,
  MEDAL_TRACTOR: 1 << 2,
  SALVAGE_EMP: 1 << 3,
  POINT_DEFENSE: 1 << 4,
  GRAZE_SIPHON: 1 << 5,
  PHANTOM_LOCK: 1 << 7,
  FLANK_TURRETS: 1 << 9,
  MICRO_MISSILE: 1 << 10,
  DRONE_FOCUS: 1 << 12,
} as const;

/** Bitmask over `ResolvedPilotLoadout.medalTractorPullMask`. */
export const PICKUP_PULL_MASK = {
  MEDAL: 1 << 0,
  BOMB: 1 << 1,
  POWER: 1 << 2,
} as const;

/** Bitmask over `ResolvedPilotLoadout.{primary,secondary}MasteryFlags` (strictly DPS-neutral horizontal perks). */
export const MASTERY_FLAG = {
  PICKUP_COMFORT: 1 << 0,
  SWAP_RAMP_TRIM: 1 << 1,
  FOCUS_STEER_COMFORT: 1 << 2,
} as const;

export interface ResolvedModuleSlot {
  readonly moduleId: ModuleId;
  readonly tier: ModuleTier;
}

export type ActiveAvionicsKind = 'none' | 'afterburner' | 'drone_focus';
export type WingmanKind = 'none' | 'point_defense' | 'flank_turrets' | 'micro_missile';
export type OrdnanceModuleKind = 'none' | 'salvage_emp' | 'score_emp' | 'napalm_barrage';

export interface ResolvedPilotLoadout {
  readonly airframeId: AirframeId;
  readonly primaryWeaponId: WeaponId;
  readonly primaryEvolutionId: EvolutionId | null;
  readonly secondaryWeaponId: WeaponId | null;
  readonly secondaryEvolutionId: EvolutionId | null;
  readonly shieldCore: ResolvedModuleSlot | null;
  readonly wingman: ResolvedModuleSlot | null;
  readonly ordnance: ResolvedModuleSlot | null;
  readonly avionics: ResolvedModuleSlot | null;
  /** Legacy alias mirroring `primaryMasteryBps` until W2A replaces reads. */
  readonly weaponMasteryBps: number;
  readonly primaryMasteryBps: number;
  readonly secondaryMasteryBps: number;
  readonly primaryMasteryFlags: number;
  readonly secondaryMasteryFlags: number;
  readonly verticalDpsBonusBps: number;
  readonly capacitorRateBonusBps: number;
  readonly grazeCapacitorDrawbackBps: number;
  readonly maxShieldCharges: number;
  readonly startingBombs: number;
  readonly maxBombs: number;
  readonly moveSpeedFx: number;
  readonly focusSpeedFx: number;
  readonly swapRampTicks: number;
  readonly avionicsCooldownTicks: number;
  readonly activeKind: ActiveAvionicsKind;
  readonly dashTicks: number;
  readonly dashSpeedFx: number;
  readonly droneFocusDurationTicks: number;
  readonly droneFocusResetsWingmanCooldown: boolean;
  readonly bombBossDamageCapSub: number;
  readonly empBulletCap: number;
  readonly empSalvagePerBullet: number;
  readonly empOrdnanceSalvage: number;
  readonly powerRetentionSubProgressBps: number;
  readonly powerRetentionDropsShard: boolean;
  readonly shatterLockoutTicks: number;
  readonly shatterClearsOrdnance: boolean;
  readonly shatterRamBoost: boolean;
  readonly wingmanKind: WingmanKind;
  readonly ordnanceKind: OrdnanceModuleKind;
  readonly medalTractorRadiusFx: number;
  readonly medalTractorPullMask: number;
  readonly flags: number;
}

/* ------------------------------------------------------------------ */
/* Airframes                                                           */
/* ------------------------------------------------------------------ */

export interface AirframeDef {
  readonly id: AirframeId;
  readonly maxHpSub: number;
  readonly hitboxRadiusFx: number;
  readonly moveSpeedFx: number;
  readonly focusSpeedFx: number;
  readonly swapRampTicks: number;
  readonly startingBombs: number;
  readonly maxBombs: number;
  readonly capacitorRateBonusBps: number;
  readonly maxShieldCharges: number;
  readonly tags: readonly LoadoutTag[];
}

/* ------------------------------------------------------------------ */
/* Weapons & evolutions                                                */
/* ------------------------------------------------------------------ */

export interface ProjectileEmitterDef {
  readonly damageSub: number;
  readonly speedFx: number;
  readonly count: number;
  readonly spreadAng: number;
  readonly muzzleOffsetFx: number;
  readonly offsetXFx?: number;
  readonly hitboxRadiusFx: number;
  readonly rangeFx: number;
  readonly pierce: number;
  readonly lingerTicks: number;
  /** Optional v0.5 projectile class tag (0=default/core, 1=flamer core, 2=flamer sweep, 3=spread crescent/cruise seeker). */
  readonly shotClass?: number;
  /** Optional v0.5 Fire Shark Flamer tendril index (0..5) for deterministic crown/ribbon grouping. */
  readonly tendrilIdx?: number;
  /** Optional v0.5 Flamer sweep side (-1 = port, 0 = static 0° center, +1 = starboard). */
  readonly sweepSide?: -1 | 0 | 1;
  /** Optional v0.5 Flamer triangle-wave start angle offset from ANGLE_UP (Angle1024). */
  readonly sweepStartAng?: number;
  /** Optional v0.5 Flamer triangle-wave outer ceiling offset from ANGLE_UP (Angle1024). */
  readonly sweepEndAng?: number;
  /** Optional v0.5 Flamer sweep phase offset in ticks (e.g. half-period for counter-sweeping Pair B). */
  readonly sweepPhaseTicks?: number;
  /** Optional v0.5 Flamer FOCUS inner start angle offset (Angle1024). */
  readonly focusStartAng?: number;
  /** Optional v0.5 Flamer FOCUS outer cap offset (Angle1024). */
  readonly focusEndAng?: number;
}

export interface WeaponTierDef {
  readonly level: WeaponLevel;
  readonly cooldownTicks: number;
  readonly emitters: readonly ProjectileEmitterDef[];
  /** Optional v0.5 per-tier hard range wall (Q24.8; overrides WeaponDef.hardRangeCapFx when set). */
  readonly hardRangeCapFx?: number;
  /** Optional v0.5 Flamer full round-trip back-and-forth sweep period in ticks (must divide 600 evenly). */
  readonly sweepPeriodTicks?: number;
}

/** Linear vertical falloff: full damage within `nearFx`, `farBps` at/beyond `farFx`. */
export interface RangeFalloffDef {
  readonly nearFx: number;
  readonly farFx: number;
  readonly farBps: number;
}

export type WeaponTierTuple =
  | readonly [WeaponTierDef, WeaponTierDef, WeaponTierDef, WeaponTierDef]
  | readonly [WeaponTierDef, WeaponTierDef, WeaponTierDef, WeaponTierDef, WeaponTierDef, WeaponTierDef];

export interface WeaponDef {
  readonly id: WeaponId;
  readonly tiers: WeaponTierTuple;
  readonly falloff: RangeFalloffDef;
  readonly hardRangeCapFx?: number;
  readonly hitCapacitorGauge: number;
  readonly tags: readonly LoadoutTag[];
}

/** Safe tier lookup supporting both 4-tier (W0 transition) and 6-tier (v0.4) weapon definitions. */
export function getWeaponTier(def: WeaponDef, level: WeaponLevel): WeaponTierDef {
  const idx = level - 1;
  return def.tiers[idx] ?? def.tiers[def.tiers.length - 1]!;
}

export type EvolutionBehaviorDef =
  | {
      readonly kind: 'burn';
      readonly dpsSub: number;
      readonly dpsSubByLevel?: readonly number[];
      readonly durationTicks: number;
    }
  | { readonly kind: 'ordnance_breaker' }
  | { readonly kind: 'splash'; readonly radiusFx: number; readonly splashBps: number }
  | { readonly kind: 'shrapnel'; readonly count: number; readonly spreadAng: number; readonly damageBps: number }
  | { readonly kind: 'pierce'; readonly extraTargets: number; readonly extraPierceDamageBps?: number }
  | { readonly kind: 'arc'; readonly chainTargets: number; readonly chainRangeFx: number; readonly chainBps: number };

export interface EvolutionDef {
  readonly id: EvolutionId;
  readonly baseWeaponId: WeaponId;
  readonly techTier: TechTier;
  readonly salvageCost: number;
  readonly blueprintId: BlueprintId | null;
  readonly singleTargetBps: number;
  readonly behaviors: readonly EvolutionBehaviorDef[];
  readonly tags: readonly LoadoutTag[];
}

/* ------------------------------------------------------------------ */
/* Modules & blueprints                                                */
/* ------------------------------------------------------------------ */

/** Authoritative v1.0 12-module behavioral effect union read by simulation systems & Hangar UI. */
export type ModuleBehaviorDef =
  | {
      readonly kind: 'graze_siphon';
      readonly grazeBonusBps: number;
      readonly overflowFragBonusBps: number;
      readonly grazeMomentumBonusBps: number;
    }
  | {
      readonly kind: 'kill_surge';
      readonly killBonusBps: number;
      readonly medalBonusBps: number;
      readonly refreshesChainGrace: boolean;
    }
  | {
      readonly kind: 'reinforced_cell';
      readonly extraCharges: number;
      readonly shatterLockoutTicks: number;
      readonly clearsOrdnance: boolean;
      readonly ramBoost: boolean;
    }
  | { readonly kind: 'point_defense'; readonly cooldownTicks: number; readonly rangeFx: number }
  | {
      readonly kind: 'flank_turrets';
      readonly damageSub: number;
      readonly cooldownTicks: number;
      readonly dartsPerPod: number;
      readonly tracksAirborneRadiusFx: number;
    }
  | {
      readonly kind: 'micro_missile';
      readonly missileCount: number;
      readonly damageSub: number;
      readonly cooldownTicks: number;
      readonly retargetTicks: number;
      readonly targetsGround: boolean;
    }
  | {
      readonly kind: 'salvage_emp';
      readonly bulletCap: number;
      readonly salvagePerBullet: number;
      readonly ordnanceSalvage: number;
    }
  | {
      readonly kind: 'napalm_barrage';
      readonly zoneCount: number;
      readonly radiusFx: number;
      readonly dpsSub: number;
      readonly durationTicks: number;
    }
  | { readonly kind: 'afterburner'; readonly dashTicks: number; readonly speedFx: number; readonly cooldownTicks: number }
  | {
      readonly kind: 'power_retention';
      readonly subProgressRetentionBps: number;
      readonly dropsRecoveryShard: boolean;
    }
  | {
      readonly kind: 'medal_tractor';
      readonly radiusFx: number;
      readonly pullMask: number;
    }
  | {
      readonly kind: 'drone_focus';
      readonly durationTicks: number;
      readonly cooldownTicks: number;
      readonly locksFlankForward: boolean;
      readonly resetsWingmanCooldown: boolean;
    };

export type ModuleDrawbackDef =
  | { readonly kind: 'move_speed_bps'; readonly bps: number }
  | { readonly kind: 'capacitor_rate_bps'; readonly bps: number }
  | { readonly kind: 'graze_capacitor_bps'; readonly bps: number }
  | { readonly kind: 'bomb_boss_cap_bps'; readonly bps: number }
  | { readonly kind: 'avionics_cooldown_ticks'; readonly ticks: number }
  | { readonly kind: 'max_shield_charges'; readonly delta: number }
  | { readonly kind: 'max_bombs'; readonly delta: number };

export interface ModuleTierDef {
  readonly tier: ModuleTier;
  readonly techTier: TechTier;
  readonly salvageCost: number;
  readonly blueprintId: BlueprintId | null;
  readonly behavior: ModuleBehaviorDef;
}

export interface ModuleDef {
  readonly id: ModuleId;
  readonly slot: ModuleSlot;
  readonly tiers: readonly [ModuleTierDef, ModuleTierDef, ModuleTierDef];
  readonly drawbacks: readonly ModuleDrawbackDef[];
  readonly tags: readonly LoadoutTag[];
}

export type BlueprintTarget =
  | { readonly kind: 'module'; readonly moduleId: ModuleId; readonly tier: ModuleTier }
  | { readonly kind: 'evolution'; readonly evolutionId: EvolutionId }
  | { readonly kind: 'airframe'; readonly airframeId: AirframeId };

export interface BlueprintDef {
  readonly id: BlueprintId;
  readonly target: BlueprintTarget;
  readonly techTier: TechTier;
  readonly fragmentsRequired: number;
}

/* ------------------------------------------------------------------ */
/* Retrofits (in-run picks)                                            */
/* ------------------------------------------------------------------ */

export type RetrofitEffectDef =
  | { readonly kind: 'armor_break'; readonly bps: number }
  | { readonly kind: 'pickup_magnet'; readonly radiusBps: number }
  | { readonly kind: 'graze_overcharge'; readonly gaugeBps: number }
  | { readonly kind: 'bomb_shrapnel'; readonly count: number; readonly damageBps: number }
  | { readonly kind: 'graze_radar'; readonly radiusBps: number }
  | { readonly kind: 'weapon_bonus'; readonly weaponId: WeaponId; readonly bps: number }
  | { readonly kind: 'swap_shockwave'; readonly radiusFx: number; readonly damageSub: number }
  | { readonly kind: 'swap_quickdraw'; readonly rampDeltaBps: number }
  | { readonly kind: 'wingman_sync'; readonly bps: number };

/** Authoritative v1.0 specialized retrofit behavior union read by simulation systems. */
export type RetrofitBehaviorDef =
  | { readonly kind: 'napalm_linger'; readonly extraDurationTicks: number }
  | { readonly kind: 'backdraft_shrapnel'; readonly count: number; readonly damageSub: number; readonly spreadAng: number }
  | { readonly kind: 'flak_fuse'; readonly extraShards: number; readonly bonusDamageBps: number }
  | { readonly kind: 'buckshot_point'; readonly closeRangeFx: number; readonly closeDamageBps: number }
  | { readonly kind: 'rail_overpierce'; readonly extraPierce: number }
  | { readonly kind: 'arc_extra_hop'; readonly extraTargets: number }
  | { readonly kind: 'emp_overclock'; readonly extraSalvagePerBullet: number }
  | { readonly kind: 'afterburner_wake'; readonly radiusFx: number; readonly dpsSub: number; readonly durationTicks: number }
  | { readonly kind: 'dismantle_specialist'; readonly hardpointSalvageBps: number }
  | { readonly kind: 'coop_tether'; readonly beaconTicks: number };

export interface RetrofitDef {
  readonly id: RetrofitId;
  readonly weight: number;
  readonly maxStacks: number;
  readonly requires: readonly LoadoutTag[];
  /** Optional specific module prerequisite (enforced in `filterEligibleRetrofits` alongside `requires`). */
  readonly requiresModuleId?: ModuleId;
  readonly effect: RetrofitEffectDef;
  readonly behavior?: RetrofitBehaviorDef;
  // Safety literals: content data can never express these forbidden effects.
  readonly grantsShieldCharge: false;
  readonly bypassesCapacitorFloor: false;
  readonly grantsExtraLife: false;
  readonly erasesStandardBullets: false;
}

/* ------------------------------------------------------------------ */
/* Enemies & destructible ordnance                                     */
/* ------------------------------------------------------------------ */

export type EnemyTag = 'infantry' | 'armor' | 'structure' | 'supply' | 'aerial' | 'boss_drone';

export type EnemySurfaceKind = 'land' | 'sea';

export interface EnemyShutterDef {
  readonly openTicks: number;
  readonly closedTicks: number;
}

export type EnemyAttackPattern = 'aimed' | 'radial' | 'curtain' | 'spiral' | 'beam' | 'rail_line';

export type GuaranteedDropKind = 'power' | 'bomb' | 'retrofit_crate' | 'blueprint_fragment' | 'medal_cache';

export type BossZoneKind = 'cryo_zone' | 'slag_pool' | 'mortar_zone';

export type HazardShape = 'circle' | 'rect';

export interface EnemyAttackDef {
  readonly pattern: EnemyAttackPattern;
  readonly cooldownTicks: number;
  readonly firstShotDelayTicks: number;
  readonly rangeFx: number;
  readonly bulletShape: EnemyBulletShape;
  readonly bulletDamageSub: number;
  readonly bulletSpeedFx: number;
  readonly bulletCount: number;
  readonly spreadAng: number;
  readonly bulletRadiusFx: number;
  readonly grazeEligible: boolean;
  readonly ordnanceKind?: Exclude<OrdnanceKind, 'none'>;
  readonly isBeam?: boolean;
  readonly beamLengthFx?: number;
  readonly telegraphTicks?: number;
  readonly durationTicks?: number;
  readonly bindToSource?: boolean;
  readonly beamAngVelAng?: number;
  readonly brakeAfterTicks?: number;
  readonly spiralAngPerTick?: number;
  readonly spiralDir?: 1 | -1;
  readonly burstCount?: number;
  readonly burstGapTicks?: number;
  readonly zoneKind?: BossZoneKind;
  readonly zoneShape?: HazardShape;
  readonly zoneRadiusFx?: number;
  readonly zoneHalfWFx?: number;
  readonly zoneHalfHFx?: number;
  readonly zoneDurationTicks?: number;
  readonly zoneTelegraphTicks?: number;
}

export interface EnemyDef {
  readonly id: EnemyId;
  readonly layer: AltitudeLayer;
  /** Render/terrain placement hint for ground-layer units (`'land'` default when omitted). */
  readonly surface?: EnemySurfaceKind;
  readonly maxHpSub: number;
  readonly armorBps: number;
  readonly hitboxRadiusFx: number;
  readonly moveSpeedFx: number;
  readonly contactDamageSub: number;
  readonly salvageValue: number;
  readonly capacitorValue: number;
  readonly score: number;
  readonly explosionSize: 'small' | 'medium' | 'large';
  readonly guaranteedDrop?: GuaranteedDropKind;
  readonly medalCount?: number;
  readonly shutter?: EnemyShutterDef;
  readonly tags: readonly EnemyTag[];
  readonly attacks: readonly EnemyAttackDef[];
}

export interface DestructibleOrdnanceDef {
  readonly kind: Exclude<OrdnanceKind, 'none'>;
  readonly hpSub: number;
  readonly minHitDamageSub: number;
  readonly hitboxRadiusFx: number;
  readonly speedFx: number;
  readonly contactDamageSub: number;
  readonly blastRadiusFx: number;
  readonly salvageValue: number;
}

/* ------------------------------------------------------------------ */
/* Waves, segments & sectors                                           */
/* ------------------------------------------------------------------ */

export type EnemyPathKind =
  | 'scroll_ground'
  | 'straight'
  | 'sine'
  | 'dive'
  | 'hover_then_leave'
  | 'fly_through'
  | 'rail'
  | 'strafe_h'
  | 'ace_loop'
  | 'ace_ambush'
  | 'sea_drift'
  | 'spline';

export interface SpawnEventDef {
  readonly atTick: number;
  readonly enemyId: EnemyId;
  readonly count: number;
  readonly spacingTicks: number;
  readonly xFracBps: number;
  readonly xStepBps: number;
  readonly entryOffsetFx: number;
  readonly hpScaleBps: number;
  readonly path: EnemyPathKind;
  readonly splineId?: string;
  readonly formationId?: number;
  readonly formationBonusDrop?: GuaranteedDropKind;
  readonly linkedTurrets?: readonly LinkedTurretMountDef[];
  readonly coopOnly?: boolean;
  readonly minThreatRank?: number;
  readonly guaranteedDrop?: GuaranteedDropKind;
  readonly isMiniBoss?: boolean;
}

export interface ScrollSpawnEventDef {
  /** Scroll distance in logical px into this segment when the wave triggers. */
  readonly atScrollPx: number;
  readonly enemyId: EnemyId;
  readonly count: number;
  readonly spacingTicks: number;
  readonly xFracBps: number;
  readonly xStepBps: number;
  readonly entryOffsetFx: number;
  readonly hpScaleBps: number;
  readonly path: EnemyPathKind;
  readonly splineId?: string;
  readonly formationId?: number;
  readonly formationBonusDrop?: GuaranteedDropKind;
  readonly linkedTurrets?: readonly LinkedTurretMountDef[];
  readonly coopOnly?: boolean;
  readonly minThreatRank?: number;
  readonly guaranteedDrop?: GuaranteedDropKind;
  readonly isMiniBoss?: boolean;
}

export interface ScrollMapSegmentDef {
  readonly kind: 'scroll_map';
  readonly index: number;
  readonly totalScrollPx: number;
  readonly scrollSpeedFx: number;
  readonly events: readonly ScrollSpawnEventDef[];
}

export interface ElasticVariantDef {
  readonly weight: number;
  readonly events: readonly SpawnEventDef[];
}

export interface ElasticSubWaveDef {
  readonly required: boolean;
  readonly variants: readonly ElasticVariantDef[];
}

export interface FixedSetPieceSegmentDef {
  readonly kind: 'fixed_set_piece';
  readonly index: number;
  readonly durationTicks: number;
  readonly scrollSpeedFx: number;
  readonly events: readonly SpawnEventDef[];
  readonly isBreatherTail?: boolean;
}

export interface ElasticTransitSegmentDef {
  readonly kind: 'elastic_transit';
  readonly index: number;
  readonly baseScrollSpeedFx: number;
  readonly maxScrollSpeedFx: number;
  readonly scrollRampFxPerTick: number;
  readonly seamTileHeightFx: 7680;
  readonly fillerSubWaves: readonly ElasticSubWaveDef[];
  readonly finalSubWave: ElasticSubWaveDef;
}

export interface BossSegmentDef {
  readonly kind: 'boss';
  readonly index: number;
  readonly bossId: BossId;
  readonly entryTicks: number;
}

export type SegmentDef = FixedSetPieceSegmentDef | ElasticTransitSegmentDef | ScrollMapSegmentDef | BossSegmentDef;

export interface SectorTakeoffIntroDef {
  /** Total duration of the deterministic runway taxi & liftoff sequence in 60 Hz ticks. */
  readonly totalTicks: number;
  /** Elapsed tick when the runway terrain begins scrolling beneath the taxiing plane. */
  readonly scrollStartTick: number;
  /** Elapsed tick when liftoff begins (ground shadow starts separating & plane scales up). */
  readonly liftoffStartTick: number;
  /** Elapsed tick when full cruise altitude & shadow offset are reached. */
  readonly liftoffEndTick: number;
  /** Initial spawn Y in Q24.8 Fx (tucked below/inside the hangar blast overpass). */
  readonly startYFx: number;
  /** Final cruise Y in Q24.8 Fx at control handoff. */
  readonly endYFx: number;
}

export interface SectorDef<Id extends CampaignSectorId = SectorId> {
  readonly id: Id;
  readonly index: number;
  readonly actIndex: 1 | 2 | 3;
  readonly actSalvageBps: number;
  readonly trackId: TrackId;
  readonly bossTrackId: TrackId;
  readonly techTier: TechTier;
  readonly bossId: BossId | null;
  readonly clearNoHitBonusSalvage: number;
  readonly clearXpReward: number;
  readonly segments: readonly SegmentDef[];
  /** Optional 20-column authored/imported 2D landmark tilemap (rendered via AuthoredTileTerrainField). */
  readonly tilemap?: SectorTilemapDef;
  /** Optional deterministic runway takeoff intro (used by Classic Stage 1). */
  readonly takeoffIntro?: SectorTakeoffIntroDef;
  /** Optional per-sector custom integer spline paths (indexed via `'custom:N'`, e.g., 768 ROM paths). */
  readonly customFlightPaths?: readonly SplinePathDef[];
  /** Optional HUD/banner display name override (used by Classic 10-Stage Campaign). */
  readonly displayName?: string;
  /** Optional HUD/banner subtitle override (e.g., `'CLASSIC // STAGE 01'`). */
  readonly actLabel?: string;
  /**
   * v0.7 locked per-stage boss HP multiplier in bps (`10_000` = 1.00× when omitted). Applied inside BOTH
   * `bossHpScaleBps()` & `soloCoreMaxHpSubForBoss()` after Threat / co-op scaling, and composed with
   * `ARCADE_PURE_BOSS_HP_BPS` when `rules.arcadePure` (IMPLEMENTATION_PLAN_V0.7 §2.4).
   */
  readonly bossHpMultBps?: number;
}

/* ------------------------------------------------------------------ */
/* Bosses                                                              */
/* ------------------------------------------------------------------ */

export type BossPartRole = 'core' | 'turret' | 'hardpoint';

export type BossPhaseTrigger = 'core_hp' | 'parts_destroyed';

export type BossMotionDef =
  | {
      readonly kind: 'patrol_sine';
      readonly amplitudeFx: number;
      readonly periodTicks: number;
      readonly verticalAmpFx?: number;
    }
  | {
      readonly kind: 'rail_traverse';
      readonly trackXsFx: readonly number[];
      readonly speedFx: number;
      readonly dwellTicks: number;
    }
  | {
      readonly kind: 'twin_orbit';
      readonly amplitudeFx: number;
      readonly periodTicks: number;
      readonly separationFx: number;
    }
  | {
      readonly kind: 'waypoints';
      readonly points: readonly { readonly xFx: number; readonly yFx: number; readonly dwellTicks: number }[];
      readonly speedFx: number;
    }
  | {
      readonly kind: 'charge_lunge';
      readonly lungeYFx: number;
      readonly chargeSpeedFx: number;
      readonly retreatSpeedFx: number;
      readonly warningTicks: number;
      readonly dwellTicks: number;
      readonly cycleTicks: number;
      readonly amplitudeFx?: number;
      readonly periodTicks?: number;
    }
  | {
      readonly kind: 'swoop_figure8';
      readonly amplitudeXFx: number;
      readonly amplitudeYFx: number;
      readonly periodTicks: number;
    }
  | {
      readonly kind: 'apex_weave';
      readonly amplitudeXFx: number;
      readonly amplitudeYFx: number;
      readonly periodTicks: number;
      readonly harmonic?: number;
    };

export interface BossHullContactBox {
  readonly halfW: number;
  readonly halfH: number;
}

export interface BossPartDef {
  readonly id: BossPartId;
  readonly role: BossPartRole;
  readonly armorGroup: number;
  readonly activeFromPhase?: number;
  readonly maxHpSub: number;
  readonly armorBps: number;
  readonly hitboxRadiusFx: number;
  readonly offsetXFx: number;
  readonly offsetYFx: number;
  /** Optional lateral oscillation outward & back (`0 -> +slideOffsetXFx -> 0` raised cosine over `slidePeriodTicks`). */
  readonly slideOffsetXFx?: number;
  readonly slidePeriodTicks?: number;
  readonly contactDamageSub: number;
  readonly salvageReward: number;
  readonly fragmentProgress: number;
  readonly capacitorValue: number;
  readonly attacks: readonly EnemyAttackDef[];
}

export interface BossWindEventDef {
  readonly intervalTicks: number;
  readonly telegraphTicks: number;
  readonly durationTicks: number;
  readonly forceFx: number;
  readonly alternating?: boolean;
}

export interface BossTetherAttackDef {
  readonly partAId: BossPartId;
  readonly partBId: BossPartId;
  readonly damageSub: number;
  readonly widthFx: number;
  readonly telegraphTicks: number;
  readonly durationTicks: number;
  readonly cooldownTicks: number;
}

export interface BossPartShutterCycleDef {
  readonly groupA: readonly BossPartId[];
  readonly groupB: readonly BossPartId[];
  readonly periodTicks: number;
  readonly transitionTicks?: number;
}

export interface BossSummonDef {
  readonly enemyId: EnemyId;
  readonly count: number;
  readonly path: EnemyPathKind;
  readonly hpScaleBps: number;
  readonly intervalTicks: number;
  readonly initialDelayTicks: number;
  readonly maxAlive: number;
  readonly phaseAddSalvageCap: number;
  readonly requiresPartId?: BossPartId;
  readonly spawnFromPart?: boolean;
}

export interface BossPhaseDef {
  readonly hpThresholdBps: number;
  readonly coreAttacks: readonly EnemyAttackDef[];
  readonly activePartIds: readonly BossPartId[];
  readonly spawnEvents: readonly SpawnEventDef[];
  readonly motion?: BossMotionDef;
  readonly windEvent?: BossWindEventDef;
  readonly tetherAttack?: BossTetherAttackDef;
  readonly partShutterCycle?: BossPartShutterCycleDef;
  readonly summons?: readonly BossSummonDef[];
}

export interface BossEnragePhaseDef extends BossPhaseDef {
  readonly survivingPartId: BossPartId;
  readonly variantIndex: number;
  readonly label?: string;
}

export interface PointBlankHazardDef {
  readonly triggerRadiusFx: number;
  readonly warningRadiusFx: number;
  readonly burnRadiusFx: number;
  readonly warningTicks: number;
  readonly burnTicks: number;
  readonly orbCount: number;
  readonly orbDamageSub: number;
  readonly orbSpeedFx: number;
  readonly cooldownTicks: number;
  readonly grazeEligible: false;
}

export interface BossDef {
  readonly id: BossId;
  readonly layer: AltitudeLayer;
  readonly maxHpSub: number;
  readonly coopHpScaleBps: 18000;
  readonly coreArmorMultBps: 2500;
  readonly timeoutTicks: number;
  readonly bombDamageCapSub: number;
  readonly extendOnDefeat: boolean;
  readonly motion: BossMotionDef;
  readonly phaseTrigger: BossPhaseTrigger;
  readonly hullContactBox?: BossHullContactBox;
  readonly entrySpeedFx: number;
  readonly hoverYFx: number;
  readonly contactDamageSub: number;
  readonly parts: readonly BossPartDef[];
  readonly phases: readonly BossPhaseDef[];
  readonly enragePhases?: readonly BossEnragePhaseDef[];
  readonly pointBlankHazard: PointBlankHazardDef | null;
  readonly salvageReward: number;
  readonly timeoutSalvageReward: number;
  readonly firstClearBlueprintId: BlueprintId;
  /** Optional ordered pool for dynamic first-unowned Campaign blueprint drops (e.g. S3 T2 Evolutions). */
  readonly firstClearBlueprintPool?: readonly BlueprintId[];
  readonly duplicateBlueprintSalvage: number;
  readonly fullDismantleBonusSalvage: number;
  readonly fullDismantleFragmentProgress: number;
  readonly phaseAddSalvageCap: number;
}

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

/**
 * Grouped v0.7 Refit schedules hashed as the single `BASE_CONTENT.draftSchedule` table
 * (IMPLEMENTATION_PLAN_V0.7 §2.4). Shape matches the sim's `V07DraftScheduleTables` so the registry
 * can be handed straight to the Refit Bay engine.
 */
export interface DraftScheduleTables {
  /** Core S1–S6 post-boss Refit cadence. */
  readonly core: readonly RefitScheduleEntry<SectorId>[];
  /** Classic C1–C10 post-stage Refit cadence. */
  readonly classic: readonly RefitScheduleEntry<ClassicSectorId>[];
  /** Core S1–S6 par builds entering each sector (index = sectorIndex). */
  readonly parBuildBySector: readonly ParBuild[];
}

/**
 * Every gameplay table imported by `src/sim/**` is a property here and therefore hashed into
 * `CONTENT_HASH` (IMPLEMENTATION_PLAN_V0.7 §2). Structurally satisfies the sim's registry-shaped
 * `V07PilotStatTables` and `V07RefitTables` views (and every `V07WeaponTables` field the weapon
 * behaviors read), so Wave 3.1A passes `registry` straight into `pilotStats`, `weapons/*` and
 * `refitOffer`. Render-only `planeHulls` is never hashed. Legacy v0.6 tables stay until Wave 3.3
 * contracts them.
 */
export interface ContentRegistry {
  readonly contentHash: number;
  readonly airframes: Readonly<Record<AirframeId, AirframeDef>>;
  readonly weaponPlanes: Readonly<Record<WeaponId, WeaponPlaneDef>>;
  readonly weapons: Readonly<Record<WeaponId, WeaponDef>>;
  readonly weaponUpgrades: Readonly<Record<WeaponUpgradeId, WeaponUpgradeDef>>;
  readonly systemModules: Readonly<Record<SystemModuleId, SystemModuleDef>>;
  readonly evolutions: Readonly<Record<EvolutionId, EvolutionDef>>;
  readonly modules: Readonly<Record<ModuleId, ModuleDef>>;
  readonly blueprints: Readonly<Record<BlueprintId, BlueprintDef>>;
  readonly retrofits: Readonly<Record<RetrofitId, RetrofitDef>>;
  readonly draftSchedule: DraftScheduleTables;
  readonly doctrineKits: Readonly<Record<DoctrineKitId, DoctrineKitDef>>;
  readonly threatRanks: typeof THREAT_RANKS;
  readonly flightPaths: typeof BUILTIN_FLIGHT_PATHS;
  readonly enemies: Readonly<Record<EnemyId, EnemyDef>>;
  readonly ordnance: Readonly<Partial<Record<Exclude<OrdnanceKind, 'none'>, DestructibleOrdnanceDef>>>;
  readonly bosses: Readonly<Record<BossId, BossDef>>;
  readonly sectors: Readonly<Record<SectorId, SectorDef>>;
  readonly sectorOrder: readonly SectorId[];
  /** Built-in Classic 10-Stage Arcade Campaign sectors & stage progression order. */
  readonly classicSectors?: Readonly<Record<ClassicSectorId, SectorDef<ClassicSectorId>>>;
  readonly classicSectorOrder?: readonly ClassicSectorId[];
}

export function isClassicSectorId(id: string): id is ClassicSectorId {
  return id.startsWith('classic_s');
}

export function resolveSectorDef(registry: ContentRegistry, id: CampaignSectorId): SectorDef<CampaignSectorId> {
  if (isClassicSectorId(id) && registry.classicSectors !== undefined) {
    const classic = registry.classicSectors[id];
    if (classic !== undefined) return classic;
  }
  return registry.sectors[id as SectorId] ?? registry.sectors.sec_1_emerald_foothills;
}

export function resolveCampaignOrder(registry: ContentRegistry, sectorId: CampaignSectorId): readonly CampaignSectorId[] {
  if (isClassicSectorId(sectorId) && registry.classicSectorOrder !== undefined && registry.classicSectorOrder.length > 0) {
    return registry.classicSectorOrder;
  }
  return registry.sectorOrder;
}
