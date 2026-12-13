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

export type WeaponId = 'wpn_spread' | 'wpn_flame' | 'wpn_beam' | 'wpn_seeker' | 'wpn_flamer';

export type WeaponLevel = 1 | 2 | 3 | 4 | 5 | 6;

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
  | 'boss_s7_magma_behemoth'
  | 'boss_s8_storm_kraken'
  | 'boss_s9_aegis_monolith'
  | 'boss_s10_crimson_sovereign'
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
  | 'boss_s7_magma_behemoth_core'
  | 'boss_s7_magma_behemoth_turret_fl'
  | 'boss_s7_magma_behemoth_turret_fr'
  | 'boss_s7_magma_behemoth_kiln_l'
  | 'boss_s7_magma_behemoth_kiln_r'
  | 'boss_s8_storm_kraken_core'
  | 'boss_s8_storm_kraken_turret_fl'
  | 'boss_s8_storm_kraken_turret_fr'
  | 'boss_s8_storm_kraken_turret_rl'
  | 'boss_s8_storm_kraken_turret_rr'
  | 'boss_s8_storm_kraken_catapult_l'
  | 'boss_s8_storm_kraken_catapult_r'
  | 'boss_s9_aegis_monolith_core_l'
  | 'boss_s9_aegis_monolith_core_r'
  | 'boss_s9_aegis_monolith_pod_l'
  | 'boss_s9_aegis_monolith_pod_r'
  | 'boss_s9_aegis_monolith_turret_rl'
  | 'boss_s9_aegis_monolith_turret_rr'
  | 'boss_s10_crimson_sovereign_wing_fl'
  | 'boss_s10_crimson_sovereign_wing_fr'
  | 'boss_s10_crimson_sovereign_wing_rl'
  | 'boss_s10_crimson_sovereign_wing_rr'
  | 'boss_s10_crimson_sovereign_pylon_l'
  | 'boss_s10_crimson_sovereign_pylon_r'
  | 'boss_s10_crimson_sovereign_core'
  // Unique Classic Boss Parts (Stages 2..10)
  | 'boss_c2_gantry_core'
  | 'boss_c2_gantry_turret_l'
  | 'boss_c2_gantry_turret_r'
  | 'boss_c2_gantry_tread_l'
  | 'boss_c2_gantry_tread_r'
  | 'boss_c2_gantry_crawler'
  | 'boss_c3_battleship_core'
  | 'boss_c3_battleship_flak_fl'
  | 'boss_c3_battleship_flak_fr'
  | 'boss_c3_battleship_flak_rl'
  | 'boss_c3_battleship_flak_rr'
  | 'boss_c3_battleship_hatch'
  | 'boss_c3_battleship_broadside_l'
  | 'boss_c3_battleship_broadside_r'
  | 'boss_c4_rail_dome_core'
  | 'boss_c4_rail_dome_armor_l'
  | 'boss_c4_rail_dome_armor_r'
  | 'boss_c4_rail_dome_cannon_l'
  | 'boss_c4_rail_dome_cannon_r'
  | 'boss_c4_rail_dome_gun_car'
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
  | 'boss_c8_carrier_sponson_l'
  | 'boss_c8_carrier_sponson_r'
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
  | 'boss_c10_mega_fortress_rr'
  | 'boss_c10_mega_fortress_crown_l'
  | 'boss_c10_mega_fortress_crown_r';

export type SectorId =
  | 'sec_1_emerald_foothills'
  | 'sec_2_azure_armada'
  | 'sec_3_foundry_rail'
  | 'sec_4_scorched_dune'
  | 'sec_5_frostbound_perimeter'
  | 'sec_6_sky_citadel'
  | 'sec_7_volcanic_caldera'
  | 'sec_8_tempest_trench'
  | 'sec_9_iron_bastion'
  | 'sec_10_apex_overlord';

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

/** Canonical OST catalog (Core 18 tracks + 8 Classic Fire Shark YM2612 tracks; re-exported by `src/audio/types.ts`). */
export type TrackId =
  | 'bgm_title'
  | 'bgm_debrief'
  | 'bgm_sector1'
  | 'bgm_sector2'
  | 'bgm_sector3'
  | 'bgm_sector4'
  | 'bgm_sector5'
  | 'bgm_sector6'
  | 'bgm_sector7'
  | 'bgm_sector8'
  | 'bgm_sector9'
  | 'bgm_sector10'
  | 'bgm_boss1'
  | 'bgm_boss_act'
  | 'bgm_boss_otakebi'
  | 'bgm_boss_sovereign'
  | 'bgm_victory'
  | 'bgm_gameover'
  | 'bgm_classic_s1'
  | 'bgm_classic_s2'
  | 'bgm_classic_s3'
  | 'bgm_classic_s4'
  | 'bgm_classic_s5'
  | 'bgm_classic_clear'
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
  | 'ui_threat_select';

export type AltitudeLayer = 'ground' | 'air';

export type EnemyBulletShape = 'orb' | 'diamond' | 'needle';

export type OrdnanceKind = 'none' | 'missile' | 'mine' | 'heavy_rocket';

/* ------------------------------------------------------------------ */
/* Weapons                                                             */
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
  readonly tags: readonly WeaponId[];
}

/** Safe tier lookup supporting both 4-tier (W0 transition) and 6-tier (v0.4) weapon definitions. */
export function getWeaponTier(def: WeaponDef, level: WeaponLevel): WeaponTierDef {
  const idx = level - 1;
  return def.tiers[idx] ?? def.tiers[def.tiers.length - 1]!;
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

export type GuaranteedDropKind = 'power' | 'bomb' | 'retrofit_crate' | 'medal_cache';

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
  /**
   * v0.8 R1 per-emitter origins for non-boss multi-turret units (hull frame, Q24.8, +y = toward the bow / screen down;
   * the hull must not rotate). Volleys alternate through the list (at most 2 entries), each volley leaves whole from
   * one muzzle; pattern, count, speed and timing are unchanged. An emitter outside the playfield falls back to the
   * hull centre (Origin-Readability Law). Omitted = the hull centre.
   */
  readonly emitters?: readonly EnemyEmitterDef[];
}

/** One turret muzzle of a non-boss enemy, relative to the hull centre (Q24.8). */
export interface EnemyEmitterDef {
  readonly xFx: number;
  readonly yFx: number;
}

export interface EnemyDef {
  readonly id: EnemyId;
  readonly layer: AltitudeLayer;
  /** Render/terrain placement hint for ground-layer units (`'land'` default when omitted). */
  readonly surface?: EnemySurfaceKind;
  readonly maxHpSub: number;
  readonly armorBps: number;
  /** Body-contact radius: what damages a pilot who rams the hull (v0.8 D5: stays at its pre-v0.8 value). */
  readonly hitboxRadiusFx: number;
  /**
   * v0.8 D5 player-shot hit radius, sized to the drawn sprite (`enemyHitGeometry.ts`; never below
   * `hitboxRadiusFx`). Omitted = `hitboxRadiusFx`.
   */
  readonly shotHitRadiusFx?: number;
  /**
   * v0.8 R1 visible half-extents about the sim position (sprite plus cast shadow): spawn clearance and off-screen
   * despawn margins. Omitted = the pre-v0.8 fixed 40 px margins.
   */
  readonly visHalfWFx?: number;
  readonly visHalfHFx?: number;
  readonly moveSpeedFx: number;
  readonly contactDamageSub: number;
  readonly bonusScore: number;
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
  readonly bonusScore: number;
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
  readonly actIndex: 1 | 2 | 3 | 4 | 5;
  readonly trackId: TrackId;
  readonly bossTrackId: TrackId;
  readonly techTier: 1 | 2 | 3 | 4 | 5;
  readonly bossId: BossId | null;
  readonly clearNoHitBonusScore: number;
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
  /** Optional lateral/vertical oscillation (`0 -> +slideOffset*Fx -> 0` raised cosine over `slidePeriodTicks`). */
  readonly slideOffsetXFx?: number;
  readonly slideOffsetYFx?: number;
  readonly slidePeriodTicks?: number;
  /** Optional tick phase offset added to `boss.elapsedTicks` before wrapping modulo `slidePeriodTicks`. */
  readonly slidePhaseOffsetTicks?: number;
  readonly contactDamageSub: number;
  readonly scoreReward: number;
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
  readonly phaseAddScoreCap: number;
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
  readonly scoreReward: number;
  readonly timeoutScoreReward: number;
  readonly fullDismantleBonusScore: number;
  readonly phaseAddScoreCap: number;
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
 * `refitOffer`. Render-only `planeHulls` is never hashed.
 */
export interface ContentRegistry {
  readonly contentHash: number;
  readonly weaponPlanes: Readonly<Record<WeaponId, WeaponPlaneDef>>;
  readonly weapons: Readonly<Record<WeaponId, WeaponDef>>;
  readonly weaponUpgrades: Readonly<Record<WeaponUpgradeId, WeaponUpgradeDef>>;
  readonly systemModules: Readonly<Record<SystemModuleId, SystemModuleDef>>;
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
