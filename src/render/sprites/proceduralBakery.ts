/**
 * Fire Sharker v1.0 — Hybrid Core + Per-Sector Native 2× Hi-Bit Procedural Sprite Bakery.
 *
 * ZERO PixiJS / DOM imports: separates cold-boot Core sprites (`bakeCoreSprites`,
 * `includeNormals: false` by default, dropping legacy `tile_s1_*` fallback tiles) from
 * lazy per-sector packs (`bakeSectorPack(sectorId)`, `includeNormals: false` by default).
 *
 * Every legacy `SpriteId`, `bakeProceduralSprites()`, anchor, and socket constant is preserved
 * for seamless drop-in compatibility with headless Vitest audits and readability tests.
 */
import { PLANE_HULLS } from '@content/planeHulls';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import type { BiomeSectorId } from '../biomes';
import { ENEMY, FX, POWER, WEAPON, type RenderLayerId } from '../palette';
import {
  BOSS_S1_CORE_CENTER_2X,
  BOSS_S1_SCAR_SIZE_2X,
  BOSS_S1_TREAD_SIZE_2X,
  BOSS_S1_TURRET_SOCKETS_2X,
  bakeBossS1Sprites2x,
} from './bakery/bossS1';
import {
  BOSS_S2_CORE_CENTER_2X,
  BOSS_S2_HARDPOINT_SOCKETS_2X,
  BOSS_S2_HULL_SIZE_2X,
  BOSS_S2_SCAR_SIZE_2X,
  BOSS_S2_WAKE_SIZE_2X,
  bakeBossS2Sprites2x,
} from './bakery/bossS2';
import {
  BOSS_S3_BOGIE_SIZE_2X,
  BOSS_S3_CORE_CENTER_2X,
  BOSS_S3_HULL_SIZE_2X,
  BOSS_S3_SCAR_SIZE_2X,
  BOSS_S3_TURRET_SOCKETS_2X,
  bakeBossS3Sprites2x,
} from './bakery/bossS3';
import {
  BOSS_S4_CORE_CENTERS_2X,
  BOSS_S4_HULL_SIZE_2X,
  BOSS_S4_SCAR_SIZE_2X,
  BOSS_S4_TREAD_SIZE_2X,
  BOSS_S4_TURRET_SOCKETS_2X,
  bakeBossS4Sprites2x,
} from './bakery/bossS4';
import {
  BOSS_S5_CORE_CENTER_2X,
  BOSS_S5_HARDPOINT_SOCKETS_2X,
  BOSS_S5_HULL_SIZE_2X,
  BOSS_S5_SCAR_SIZE_2X,
  BOSS_S5_TREAD_SIZE_2X,
  bakeBossS5Sprites2x,
} from './bakery/bossS5';
import {
  BOSS_S6_CORE_CENTER_2X,
  BOSS_S6_HARDPOINT_SOCKETS_2X,
  BOSS_S6_HULL_SIZE_2X,
  BOSS_S6_SCAR_SIZE_2X,
  BOSS_S6_THRUSTER_SIZE_2X,
  bakeBossS6Sprites2x,
} from './bakery/bossS6';
import {
  CLASSIC_BOSS_SPRITE_IDS,
  CLASSIC_C2_BOSS_SPRITE_IDS,
  CLASSIC_C3_BOSS_SPRITE_IDS,
  CLASSIC_C4_BOSS_SPRITE_IDS,
  CLASSIC_C5_BOSS_SPRITE_IDS,
  CLASSIC_C6_BOSS_SPRITE_IDS,
  CLASSIC_C7_BOSS_SPRITE_IDS,
  CLASSIC_C8_BOSS_SPRITE_IDS,
  CLASSIC_C9_BOSS_SPRITE_IDS,
  CLASSIC_C10_BOSS_SPRITE_IDS,
  CLASSIC_S1_MINIBOSS_SPRITE_IDS,
  bakeAllClassicBossSprites2x,
  bakeClassicBossC2Sprites2x,
  bakeClassicBossC3Sprites2x,
  bakeClassicBossC4Sprites2x,
  bakeClassicBossC5Sprites2x,
  bakeClassicBossC6Sprites2x,
  bakeClassicBossC7Sprites2x,
  bakeClassicBossC8Sprites2x,
  bakeClassicBossC9Sprites2x,
  bakeClassicBossC10Sprites2x,
  bakeClassicS1MiniBossSprites2x,
  type ClassicBossSpriteId,
} from './bakery/classicBosses';
import { bakeEnemySprites2x } from './bakery/enemies';
import { bakeSector2Enemies2x, bakeSector3Enemies2x, bakeSector4Enemies2x } from './bakery/enemiesS2S4';
import { bakeSector5Enemies2x, bakeSector6Enemies2x } from './bakery/enemiesS5S6';
import {
  HEAVY_CRUISER_TURRET_SOCKETS_2X,
  HEAVY_LANDSHIP_TURRET_SOCKETS_2X,
  HEAVY_SPRITE_IDS,
  HEAVY_SPRITE_SIZES_2X,
  HEAVY_TURRET_PIVOT_2X,
  bakeHeavySprites2x,
  type HeavySpriteId,
} from './bakery/enemiesHeavy';
import {
  bakeSector2Props2x,
  bakeSector3Props2x,
  bakeSector4Props2x,
  bakeSector5Props2x,
  bakeSector6Props2x,
  bakeSharedPalmProps2x,
} from './bakery/propsS2S6';
import { Px2x, type BakeOptions, type BakedSprite2x, type MaterialRamp } from './bakery/px2x';
import { bakeTerrainAndFxSprites2x } from './bakery/terrainAndFx';
import { V8_FX_SPRITE_IDS, V8_FX_SPRITE_ID_SET, bakeV8FxSprites1x, type V8FxSpriteId } from './bakery/v8Fx';
import { bakeWeaponSprites2x } from './bakery/weapons';
import {
  BANK_SUFFIX,
  BANK_TRANSFORMS,
  PLANE_PROPULSION,
  PLANE_SPRITE_IDS,
  PLANE_WING_POD_SOCKETS,
  bakePlaneAuxiliaries,
  bakeWeaponPlanes,
  bankSideScale,
  planeSpriteId,
  type BankIdx,
  type BankSuffix,
  type BankTransform,
  type PilotIndex,
  type PlanePropulsionSocketSpec,
  type PlaneSpriteId,
} from './bakery/weaponPlanes';
import { isV8ArtEnabled } from '../v8art';

export { V8_FX_SPRITE_IDS, V8_FX_SPRITE_ID_SET, bakeV8FxSprites1x, type V8FxSpriteId };

export {
  BANK_SUFFIX,
  PLANE_PROPULSION,
  PLANE_SPRITE_IDS,
  PLANE_WING_POD_SOCKETS,
  planeSpriteId,
  type PlanePropulsionSocketSpec,
  type PlaneSpriteId,
  BANK_TRANSFORMS,
  BOSS_S1_CORE_CENTER_2X,
  BOSS_S1_SCAR_SIZE_2X,
  BOSS_S1_TREAD_SIZE_2X,
  BOSS_S1_TURRET_SOCKETS_2X,
  BOSS_S2_CORE_CENTER_2X,
  BOSS_S2_HARDPOINT_SOCKETS_2X,
  BOSS_S2_HULL_SIZE_2X,
  BOSS_S2_SCAR_SIZE_2X,
  BOSS_S2_WAKE_SIZE_2X,
  BOSS_S3_BOGIE_SIZE_2X,
  BOSS_S3_CORE_CENTER_2X,
  BOSS_S3_HULL_SIZE_2X,
  BOSS_S3_SCAR_SIZE_2X,
  BOSS_S3_TURRET_SOCKETS_2X,
  BOSS_S4_CORE_CENTERS_2X,
  BOSS_S4_HULL_SIZE_2X,
  BOSS_S4_SCAR_SIZE_2X,
  BOSS_S4_TREAD_SIZE_2X,
  BOSS_S4_TURRET_SOCKETS_2X,
  BOSS_S5_CORE_CENTER_2X,
  BOSS_S5_HARDPOINT_SOCKETS_2X,
  BOSS_S5_HULL_SIZE_2X,
  BOSS_S5_SCAR_SIZE_2X,
  BOSS_S5_TREAD_SIZE_2X,
  BOSS_S6_CORE_CENTER_2X,
  BOSS_S6_HARDPOINT_SOCKETS_2X,
  BOSS_S6_HULL_SIZE_2X,
  BOSS_S6_SCAR_SIZE_2X,
  BOSS_S6_THRUSTER_SIZE_2X,
  CLASSIC_BOSS_SPRITE_IDS,
  CLASSIC_C2_BOSS_SPRITE_IDS,
  CLASSIC_C3_BOSS_SPRITE_IDS,
  CLASSIC_C4_BOSS_SPRITE_IDS,
  CLASSIC_C5_BOSS_SPRITE_IDS,
  CLASSIC_C6_BOSS_SPRITE_IDS,
  CLASSIC_C7_BOSS_SPRITE_IDS,
  CLASSIC_C8_BOSS_SPRITE_IDS,
  CLASSIC_C9_BOSS_SPRITE_IDS,
  CLASSIC_C10_BOSS_SPRITE_IDS,
  CLASSIC_S1_MINIBOSS_SPRITE_IDS,
  HEAVY_CRUISER_TURRET_SOCKETS_2X,
  HEAVY_LANDSHIP_TURRET_SOCKETS_2X,
  HEAVY_SPRITE_IDS,
  HEAVY_SPRITE_SIZES_2X,
  HEAVY_TURRET_PIVOT_2X,
  bakeAllClassicBossSprites2x,
  bankSideScale,
  type BakeOptions,
  type BankIdx,
  type BankSuffix,
  type BankTransform,
  type ClassicBossSpriteId,
  type HeavySpriteId,
  type PilotIndex,
};

// ─────────────────────────────────────────────────────────────────────────────
// Partitioned v1.0 Sprite Manifests (Core + Sector 1–6 Packs + Fallback Tiles)
// ─────────────────────────────────────────────────────────────────────────────

/** Legacy S1 fallback terrain tiles (excluded from runtime Core bake; kept for legacy/readability audits). */
export const FALLBACK_TILE_SPRITE_IDS = [
  'tile_s1_grass_0',
  'tile_s1_grass_1',
  'tile_s1_grass_2',
  'tile_s1_road_v',
  'tile_s1_road_bend',
  'tile_s1_river_0',
  'tile_s1_river_1',
  'tile_s1_bridge',
] as const;

/** Sector 1 Pack sprites (baked lazily by `bakeSectorPack('sec_1_emerald_foothills')`, packs into 1024×512). */
export const SECTOR_1_SPRITE_IDS = [
  // L2 — Boss Siege-Tank Colossus (20; split 34×144 treads & 82×136 scars)
  'boss_s1_hull',
  'boss_s1_treads_0',
  'boss_s1_treads_1',
  'boss_s1_treads_2',
  'boss_s1_treads_3',
  'boss_s1_hull_scar_1',
  'boss_s1_hull_scar_2',
  'boss_s1_hull_scar_3',
  'boss_s1_hulk_split',
  'boss_s1_turret_fl',
  'boss_s1_turret_fr',
  'boss_s1_turret_rl',
  'boss_s1_turret_rr',
  'boss_s1_turret_wreck',
  'boss_s1_turret_wreck_1',
  'boss_s1_core_bay',
  'boss_s1_shutter_left',
  'boss_s1_shutter_right',
  'boss_s1_core_locked',
  'boss_s1_core_exposed',
  // L2/L3 — Sector 1 Ground Enemies (3; generic classic tanks, bunkers, AA turrets & husks live in CORE_SPRITE_IDS)
  'enemy_infantry',
  'enemy_infantry_1',
  'enemy_supply_convoy',
  // L1/L2 — Sector 1 Convoy Husk & Armored Freight Train (4; tank/bunker/depot husks live in CORE_SPRITE_IDS)
  'husk_convoy',
  'train_loco',
  'train_flatcar_0',
  'train_flatcar_1',
] as const;

/** Sector 2 Pack sprites (baked lazily by `bakeSectorPack('sec_2_azure_armada')`, packs into 1024×512). */
export const SECTOR_2_SPRITE_IDS = [
  // L2 — Boss S2 Dreadnought Battleship (22)
  'boss_s2_hull',
  'boss_s2_wake_0',
  'boss_s2_wake_1',
  'boss_s2_wake_2',
  'boss_s2_wake_3',
  'boss_s2_hull_scar_1',
  'boss_s2_hull_scar_2',
  'boss_s2_hull_scar_3',
  'boss_s2_hulk_split',
  'boss_s2_turret_fl',
  'boss_s2_turret_fr',
  'boss_s2_turret_rl',
  'boss_s2_turret_rr',
  'boss_s2_aa_l',
  'boss_s2_aa_r',
  'boss_s2_turret_wreck',
  'boss_s2_turret_wreck_1',
  'boss_s2_core_bay',
  'boss_s2_shutter_left',
  'boss_s2_shutter_right',
  'boss_s2_core_locked',
  'boss_s2_core_exposed',
  // L0/L1/L2/L3 — Sector 2 Naval & Air Enemies, Coastal Husk & Software-WebGL Ocean Glints (8; gunboat, destroyer & sea wakes live in CORE_SPRITE_IDS)
  'enemy_sea_convoy',
  'enemy_torpedo_bomber',
  'enemy_coastal_battery',
  'enemy_coastal_battery_gun',
  'enemy_carrier_ace',
  'husk_coastal_battery',
  's2_wave_glint_0',
  's2_wave_glint_1',
  // L0d — Sector 2 Naval Landmarks (offshore radar tower / moored escort barge, 0 B extra VRAM)
  'prop_rock_0',
  'prop_rock_1',
] as const;

/** Sector 3 Pack sprites (baked lazily by `bakeSectorPack('sec_3_foundry_rail')`, packs into 1024×512). */
export const SECTOR_3_SPRITE_IDS = [
  // L2 — Boss S3 Armored Rail-Fortress (20)
  'boss_s3_hull',
  'boss_s3_bogie_0',
  'boss_s3_bogie_1',
  'boss_s3_bogie_2',
  'boss_s3_bogie_3',
  'boss_s3_hull_scar_1',
  'boss_s3_hull_scar_2',
  'boss_s3_hull_scar_3',
  'boss_s3_hulk_split',
  'boss_s3_turret_fl',
  'boss_s3_turret_fr',
  'boss_s3_turret_rl',
  'boss_s3_turret_rr',
  'boss_s3_turret_wreck',
  'boss_s3_turret_wreck_1',
  'boss_s3_core_bay',
  'boss_s3_shutter_left',
  'boss_s3_shutter_right',
  'boss_s3_core_locked',
  'boss_s3_core_exposed',
  // L1/L2/L3 — Sector 3 Rail & Foundry Enemies + Husks (11)
  'enemy_rail_locomotive',
  'enemy_rail_flak_car',
  'enemy_rail_flak_turret',
  'enemy_rail_cannon_car',
  'enemy_rail_cannon_turret',
  'enemy_heavy_crawler',
  'enemy_heavy_crawler_turret',
  'enemy_slag_minelayer',
  'enemy_foundry_interceptor',
  'husk_rail_car',
  'husk_heavy_crawler',
  // L0d — Sector 3 Foundry Overhead Gantries & Smelter Vats (0 B extra VRAM)
  'prop_s3_gantry_0',
  'prop_s3_gantry_1',
  'prop_s3_vat_0',
  'prop_s3_vat_1',
] as const;

/** Sector 4 Pack sprites (baked lazily by `bakeSectorPack('sec_4_scorched_dune')`, packs into 1024×512). */
export const SECTOR_4_SPRITE_IDS = [
  // L2 — Boss S4 Twin-Hull Desert Leviathan (20)
  'boss_s4_hull',
  'boss_s4_treads_0',
  'boss_s4_treads_1',
  'boss_s4_treads_2',
  'boss_s4_treads_3',
  'boss_s4_hull_scar_1',
  'boss_s4_hull_scar_2',
  'boss_s4_hull_scar_3',
  'boss_s4_hulk_split',
  'boss_s4_turret_fl',
  'boss_s4_turret_fr',
  'boss_s4_turret_rl',
  'boss_s4_turret_rr',
  'boss_s4_turret_wreck',
  'boss_s4_turret_wreck_1',
  'boss_s4_core_bay',
  'boss_s4_shutter_left',
  'boss_s4_shutter_right',
  'boss_s4_core_locked',
  'boss_s4_core_exposed',
  // L1/L2/L3 — Sector 4 Desert Enemies, Shutter Poses & Husks (10)
  'enemy_desert_bunker_closed',
  'enemy_desert_bunker_half',
  'enemy_desert_bunker_open',
  'enemy_desert_convoy',
  'enemy_dune_skimmer',
  'enemy_mirage_ace',
  'enemy_rocket_battery',
  'enemy_rocket_battery_pod',
  'husk_desert_bunker',
  'husk_desert_convoy',
  // L0d — Sector 4 Sandstone Desert Ruins & Boulders (0 B extra VRAM)
  'prop_s4_ruin_0',
  'prop_s4_ruin_1',
] as const;

/** Sector 5 Pack sprites (baked lazily by `bakeSectorPack('sec_5_frostbound_perimeter')`, packs into 1024×512). */
export const SECTOR_5_SPRITE_IDS = [
  // L2 — Boss S5 Cryo-Carrier Vanguard (22)
  'boss_s5_hull',
  'boss_s5_treads_0',
  'boss_s5_treads_1',
  'boss_s5_treads_2',
  'boss_s5_treads_3',
  'boss_s5_hull_scar_1',
  'boss_s5_hull_scar_2',
  'boss_s5_hull_scar_3',
  'boss_s5_hulk_split',
  'boss_s5_turret_fl',
  'boss_s5_turret_fr',
  'boss_s5_turret_rl',
  'boss_s5_turret_rr',
  'boss_s5_pylon_l',
  'boss_s5_pylon_r',
  'boss_s5_turret_wreck',
  'boss_s5_turret_wreck_1',
  'boss_s5_core_bay',
  'boss_s5_shutter_left',
  'boss_s5_shutter_right',
  'boss_s5_core_locked',
  'boss_s5_core_exposed',
  // L1/L2/L3 — Sector 5 Arctic Enemies, Split Turret & Husks (8)
  'enemy_radar_spire',
  'enemy_turret_grid_node',
  'enemy_turret_grid_node_gun',
  'enemy_cryo_interceptor',
  'enemy_glacier_gunship',
  'enemy_cryo_mine_drone',
  'husk_radar_spire',
  'husk_turret_grid',
  // L0d — Sector 5 Crystalline Ice Spires & Shattered Ice Rubble (0 B extra VRAM)
  'prop_s5_ice_spire_0',
  'prop_s5_ice_spire_1',
  'prop_s5_ice_spire_shatter',
] as const;

/** Sector 6 Pack sprites (baked lazily by `bakeSectorPack('sec_6_sky_citadel')`, packs into 1024×512). */
export const SECTOR_6_SPRITE_IDS = [
  // L3 — Airborne Boss S6 Otakebi Aerial Command Core (22)
  'boss_s6_hull',
  'boss_s6_thruster_0',
  'boss_s6_thruster_1',
  'boss_s6_thruster_2',
  'boss_s6_thruster_3',
  'boss_s6_hull_scar_1',
  'boss_s6_hull_scar_2',
  'boss_s6_hull_scar_3',
  'boss_s6_hulk_split',
  'boss_s6_wing_fl',
  'boss_s6_wing_fr',
  'boss_s6_wing_rl',
  'boss_s6_wing_rr',
  'boss_s6_pylon_l',
  'boss_s6_pylon_r',
  'boss_s6_turret_wreck',
  'boss_s6_turret_wreck_1',
  'boss_s6_core_bay',
  'boss_s6_shutter_left',
  'boss_s6_shutter_right',
  'boss_s6_core_locked',
  'boss_s6_core_exposed',
  // L1/L2/L3 — Sector 6 Sky Citadel Enemies, Split Turret & Deck Husk (6)
  'enemy_sky_frigate',
  'enemy_citadel_flak_turret',
  'enemy_citadel_flak_turret_gun',
  'enemy_aegis_ace',
  'enemy_citadel_rail_drone',
  'husk_citadel_flak',
  // L0d — Sector 6 Sky Citadel Deck Pylons & Aerial Buttress Arches (0 B extra VRAM)
  'prop_s6_pylon_0',
  'prop_s6_pylon_1',
  'prop_s6_arch_0',
  'prop_s6_arch_1',
] as const;

/** Universal Core Atlas sprites (baked once at startup, packs into 1024×1024). */
export const CORE_SPRITE_IDS = [
  // L3 — Shared plane propulsion, wing pods & drones (12 + 2 high-tier pods; the 50 weapon-bound planes
  // `plane_<shortKey>_p{1|2}_<bank>` join in `bakeCoreAtlasSprites`)
  'fx_prop_blur_0',
  'fx_prop_blur_1',
  'fx_prop_blur_2',
  'fx_afterburner_0',
  'fx_afterburner_1',
  'fx_afterburner_2',
  'wing_pod_lv2',
  'wing_pod_lv3',
  'wing_pod_lv4',
  'wing_pod_lv5',
  'wing_pod_lv6',
  'drone_flank',
  'drone_micro_missile',
  'drone_point_defense',
  // L2/L3/L5 — Universal Cross-Sector Enemies, Classic Ground/Naval Roster, Blimps, Boss Drone, Husks & Destructible Ordnance (30)
  'enemy_fuel_depot',
  'enemy_bomb_depot',
  'enemy_tank_light',
  'enemy_tank_light_turret',
  'enemy_tank_heavy',
  'enemy_tank_heavy_turret',
  'enemy_bunker_closed',
  'enemy_bunker_half',
  'enemy_bunker_open',
  'enemy_aa_turret',
  'enemy_aa_turret_gun',
  'enemy_gunboat',
  'enemy_destroyer',
  'enemy_destroyer_turret',
  'fx_sea_wake_0',
  'fx_sea_wake_1',
  'enemy_fighter_scout',
  'enemy_flank_interceptor',
  'enemy_missile_corvette',
  'enemy_heavy_gunship',
  'husk_tank_light',
  'husk_tank_heavy',
  'husk_bunker',
  'husk_depot',
  'enemy_boss_drone',
  'blimp_red_carrier',
  'zeppelin_retrofit',
  'ordnance_missile',
  'ordnance_mine',
  'ordnance_heavy_rocket',
  // L1/L2/L3 — v0.6 Toaplan Heavy Set-Pieces, Destructible Landmarks & Ruined Husks (9; Core so every
  // core sector AND every Classic ROM stage resolves them without a sector-pack miss)
  'enemy_heavy_landship',
  'enemy_heavy_cruiser',
  'enemy_super_bomber',
  'enemy_heavy_turret',
  'enemy_destructible_hangar',
  'enemy_destructible_bridge',
  'husk_heavy_landship',
  'husk_destructible_hangar',
  'husk_destructible_bridge',
  // L4/L5 — v0.5 Five-Weapon Arsenal (Lv 1–6), 15 Tiered Muzzles & 11 Target-Burn / Impact Coronas
  'shot_flame_lv1',
  'shot_flame_lv2',
  'shot_flame_lv3',
  'shot_flame_lv3_alt',
  'shot_flame_lv4',
  'shot_flame_lv4_alt',
  'shot_flame_lv5',
  'shot_flame_lv5_alt',
  'shot_flame_lv6',
  'shot_flame_lv6_alt',
  'shot_flame_backdraft_lv1',
  'shot_flame_backdraft_lv2',
  'shot_flame_backdraft_lv3',
  'shot_flame_backdraft_lv4',
  'shot_flame_backdraft_lv5',
  'shot_flame_backdraft_lv6',
  'shot_flame_tip_0',
  'shot_flame_tip_1',
  'shot_flame_tip_hi_0',
  'shot_flame_tip_hi_1',
  'shot_flame_lance',
  'shot_beam_lv1',
  'shot_beam_lv2',
  'shot_beam_lv3',
  'shot_beam_lv4',
  'shot_beam_lv5',
  'shot_beam_lv6',
  'shot_beam_lv6_alt',
  'shot_beam_overpierce',
  'shot_beam_wing',
  'shot_beam_wing_hi',
  'shot_beam_rail',
  'shot_beam_arc',
  'shot_spread_lv1',
  'shot_spread_lv2',
  'shot_spread_lv3',
  'shot_spread_lv4',
  'shot_spread_lv5',
  'shot_spread_lv6',
  'shot_spread_lv1_side',
  'shot_spread_lv2_side',
  'shot_spread_lv3_side',
  'shot_spread_lv4_side',
  'shot_spread_lv5_side',
  'shot_spread_lv6_side',
  'shot_spread_crescent_lo',
  'shot_spread_crescent_hi',
  'shot_spread_hot',
  'shot_spread_flak',
  'shot_seeker_lv1',
  'shot_seeker_lv2',
  'shot_seeker_lv3',
  'shot_seeker_lv4',
  'shot_seeker_lv5',
  'shot_seeker_lv6',
  'shot_seeker_cruise_lo',
  'shot_seeker_cruise_hi',
  'shot_seeker_breach',
  'shot_flamer_thin_0',
  'shot_flamer_thin_1',
  'shot_flamer_thin_2',
  'shot_flamer_thin_3',
  'shot_flamer_med_0',
  'shot_flamer_med_1',
  'shot_flamer_med_2',
  'shot_flamer_med_3',
  'shot_flamer_wide_0',
  'shot_flamer_wide_1',
  'shot_flamer_wide_2',
  'shot_flamer_wide_3',
  'shot_flamer_max_0',
  'shot_flamer_max_1',
  'shot_flamer_max_2',
  'shot_flamer_max_3',
  'shot_flamer_crown_lo_0',
  'shot_flamer_crown_lo_1',
  'shot_flamer_crown_hi_0',
  'shot_flamer_crown_hi_1',
  'shot_flamer_crown_super',
  'fx_flamer_bulb_0',
  'fx_flamer_bulb_1',
  'shot_flamer_spark',
  'shot_wingman_dart',
  'shot_wingman_missile',
  'fx_arc_bolt',
  'fx_muzzle_spread_t1',
  'fx_muzzle_spread_t2',
  'fx_muzzle_spread_t3',
  'fx_muzzle_flame_t1',
  'fx_muzzle_flame_t2',
  'fx_muzzle_flame_t3',
  'fx_muzzle_beam_t1',
  'fx_muzzle_beam_t2',
  'fx_muzzle_beam_t3',
  'fx_muzzle_seeker_t1',
  'fx_muzzle_seeker_t2',
  'fx_muzzle_seeker_t3',
  'fx_muzzle_flamer_t1',
  'fx_muzzle_flamer_t2',
  'fx_muzzle_flamer_t3',
  'fx_flamer_burn_0',
  'fx_flamer_burn_1',
  'fx_flamer_burn_2',
  'fx_beam_corona_0',
  'fx_beam_corona_1',
  'fx_flame_sear_0',
  'fx_flame_sear_1',
  'fx_spread_hit_0',
  'fx_spread_hit_1',
  'fx_seeker_pop_0',
  'fx_seeker_pop_1',
  'fx_beam_splash_0',
  'fx_beam_splash_1',
  'fx_beam_splash_2',
  // L2c — Compact Biome Ambient Particles (Core Albedo, 0 B extra VRAM)
  'fx_l2c_sea_spray',
  'fx_l2c_ember',
  'fx_l2c_dust_streak',
  'fx_l2c_snow_mote',
  'fx_l2c_mach_cirrus',
  // L0d — Shared S2/S4 Fronded Palm Props (Core Albedo, 0 B extra VRAM, bound on BOTH S2 & S4!)
  'prop_s2_palm_0',
  'prop_s2_palm_1',
  'prop_s2_palm_char',
  // L0/L1/L5/L6/L7/L8 — Shared Clouds, Decals, Pyro/Water/Debris/Steam FX, Pickups, Bullets & HUD (49)
  'cloud_shadow_0',
  'cloud_wisp_0',
  'crater_sm',
  'crater_lg',
  'napalm_scorch_0',
  'napalm_scorch_1',
  'fx_explosion_sm_0',
  'fx_explosion_sm_1',
  'fx_explosion_sm_2',
  'fx_explosion_sm_3',
  'fx_explosion_sm_4',
  'fx_explosion_lg_0',
  'fx_explosion_lg_1',
  'fx_explosion_lg_2',
  'fx_explosion_lg_3',
  'fx_explosion_lg_4',
  'fx_explosion_lg_5',
  'fx_bomb_ring',
  'fx_emp_ring',
  'fx_napalm_barrage_plume',
  'fx_water_geyser_0',
  'fx_water_geyser_1',
  'fx_water_geyser_2',
  'fx_water_geyser_3',
  'fx_debris_plate_0',
  'fx_debris_plate_1',
  'fx_debris_plate_2',
  'fx_steam_jet_0',
  'fx_steam_jet_1',
  'fx_steam_jet_2',
  'pickup_p',
  'pickup_p_glint',
  'pickup_medal',
  'pickup_bomb',
  'pickup_fragment',
  'pickup_blueprint',
  'rescue_beacon_0',
  'rescue_beacon_1',
  'bullet_enemy_orb',
  'bullet_enemy_orb_1',
  'bullet_enemy_orb_2',
  'bullet_enemy_orb_3',
  'bullet_enemy_orb_hc',
  'bullet_enemy_orb_hc_1',
  'bullet_enemy_orb_hc_2',
  'bullet_enemy_orb_hc_3',
  'bullet_enemy_med',
  'bullet_enemy_med_1',
  'bullet_enemy_med_2',
  'bullet_enemy_med_3',
  'bullet_enemy_med_hc',
  'bullet_enemy_med_hc_1',
  'bullet_enemy_med_hc_2',
  'bullet_enemy_med_hc_3',
  'bullet_enemy_diamond',
  'bullet_enemy_diamond_1',
  'bullet_enemy_diamond_2',
  'bullet_enemy_diamond_3',
  'bullet_enemy_diamond_hc',
  'bullet_enemy_diamond_hc_1',
  'bullet_enemy_diamond_hc_2',
  'bullet_enemy_diamond_hc_3',
  'bullet_enemy_needle',
  'bullet_enemy_needle_1',
  'bullet_enemy_needle_2',
  'bullet_enemy_needle_3',
  'bullet_enemy_needle_hc',
  'bullet_enemy_needle_hc_1',
  'bullet_enemy_needle_hc_2',
  'bullet_enemy_needle_hc_3',
  'shatter_ring',
  'boss_pip_alive',
  'boss_pip_dead',
] as const;

/** Canonical full Core+Sectors 1–6+Fallback sprite manifest (partitioned for palette audits). */
export const SPRITE_IDS = [
  ...CORE_SPRITE_IDS,
  ...SECTOR_1_SPRITE_IDS,
  ...SECTOR_2_SPRITE_IDS,
  ...SECTOR_3_SPRITE_IDS,
  ...SECTOR_4_SPRITE_IDS,
  ...SECTOR_5_SPRITE_IDS,
  ...SECTOR_6_SPRITE_IDS,
  ...FALLBACK_TILE_SPRITE_IDS,
] as const;

/** Extended full sprite manifest including all Classic Fire Shark Stage 1–10 boss & mini-boss sprites. */
export const ALL_SPRITE_IDS = [
  ...SPRITE_IDS,
  ...CLASSIC_BOSS_SPRITE_IDS,
] as const;

export type CoreSpriteId = (typeof CORE_SPRITE_IDS)[number];
export type Sector1SpriteId = (typeof SECTOR_1_SPRITE_IDS)[number];
export type Sector2SpriteId = (typeof SECTOR_2_SPRITE_IDS)[number];
export type Sector3SpriteId = (typeof SECTOR_3_SPRITE_IDS)[number];
export type Sector4SpriteId = (typeof SECTOR_4_SPRITE_IDS)[number];
export type Sector5SpriteId = (typeof SECTOR_5_SPRITE_IDS)[number];
export type Sector6SpriteId = (typeof SECTOR_6_SPRITE_IDS)[number];
export type FallbackTileSpriteId = (typeof FALLBACK_TILE_SPRITE_IDS)[number];
/**
 * Every baked sprite id: the static manifests plus the 50 weapon-bound planes (`plane_<shortKey>_p{1|2}_<bank>`)
 * and the v0.8 1× FX sprites (`?v8art=1`).
 */
export type SpriteId = (typeof ALL_SPRITE_IDS)[number] | PlaneSpriteId | V8FxSpriteId;

export const CORE_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(CORE_SPRITE_IDS);
export const SECTOR_1_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(SECTOR_1_SPRITE_IDS);
export const SECTOR_2_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(SECTOR_2_SPRITE_IDS);
export const SECTOR_3_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(SECTOR_3_SPRITE_IDS);
export const SECTOR_4_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(SECTOR_4_SPRITE_IDS);
export const SECTOR_5_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(SECTOR_5_SPRITE_IDS);
export const SECTOR_6_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(SECTOR_6_SPRITE_IDS);
export const FALLBACK_TILE_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(FALLBACK_TILE_SPRITE_IDS);
export const CLASSIC_BOSS_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(CLASSIC_BOSS_SPRITE_IDS);

const CORE_ENEMY_IDS: ReadonlySet<string> = new Set<string>([
  'enemy_fuel_depot',
  'enemy_bomb_depot',
  'enemy_tank_light',
  'enemy_tank_light_turret',
  'enemy_tank_heavy',
  'enemy_tank_heavy_turret',
  'enemy_bunker_closed',
  'enemy_bunker_half',
  'enemy_bunker_open',
  'enemy_aa_turret',
  'enemy_aa_turret_gun',
  'enemy_fighter_scout',
  'enemy_flank_interceptor',
  'enemy_missile_corvette',
  'enemy_heavy_gunship',
  'enemy_boss_drone',
  'blimp_red_carrier',
  'zeppelin_retrofit',
  'ordnance_missile',
  'ordnance_mine',
  'ordnance_heavy_rocket',
]);

const SECTOR_1_ENEMY_IDS: ReadonlySet<string> = new Set<string>([
  'enemy_infantry',
  'enemy_infantry_1',
  'enemy_supply_convoy',
]);

const SECTOR_1_TERRAIN_IDS: ReadonlySet<string> = new Set<string>([
  'husk_convoy',
  'train_loco',
  'train_flatcar_0',
  'train_flatcar_1',
]);

const SECTOR_2_TERRAIN_IDS: ReadonlySet<string> = new Set<string>([
  's2_wave_glint_0',
  's2_wave_glint_1',
]);

const NON_CORE_TERRAIN_IDS: ReadonlySet<string> = new Set<string>([
  ...SECTOR_1_TERRAIN_IDS,
  ...SECTOR_2_TERRAIN_IDS,
]);

export interface RawBakedSprite {
  readonly id: SpriteId;
  readonly width: number;
  readonly height: number;
  /** Native pixel multiplier (`2` for all v0.3/v1.0 `540×720` Hi-Bit sprites). */
  readonly pixelScale?: 1 | 2;
  /** Normalized anchor (0–1), PixiJS `Sprite.anchor` convention. */
  readonly anchorX: number;
  readonly anchorY: number;
  /** Draw layer this sprite is authored for (Palette Law auditing). */
  readonly layer: RenderLayerId;
  /** Straight (non-premultiplied) RGBA8, row-major, `width * height * 4` bytes. */
  readonly rgba: Uint8ClampedArray;
  /** Optional tangent-space normal map RGBA8 (`width * height * 4` bytes) — opt-in (`includeNormals: true`). */
  readonly normalRgba?: Uint8ClampedArray;
  /** Optional emissive mask RGBA8 (`width * height * 4` bytes) for cockpits/reactors/engines. */
  readonly emissiveRgba?: Uint8ClampedArray;
}

/** Boss turret socket centres in logical `116×76` hull space (exact half of `BOSS_S1_TURRET_SOCKETS_2X`). */
export const BOSS_S1_TURRET_SOCKETS: Readonly<Record<'fl' | 'fr' | 'rl' | 'rr', readonly [number, number]>> = {
  fl: [BOSS_S1_TURRET_SOCKETS_2X.fl[0] / 2, BOSS_S1_TURRET_SOCKETS_2X.fl[1] / 2],
  fr: [BOSS_S1_TURRET_SOCKETS_2X.fr[0] / 2, BOSS_S1_TURRET_SOCKETS_2X.fr[1] / 2],
  rl: [BOSS_S1_TURRET_SOCKETS_2X.rl[0] / 2, BOSS_S1_TURRET_SOCKETS_2X.rl[1] / 2],
  rr: [BOSS_S1_TURRET_SOCKETS_2X.rr[0] / 2, BOSS_S1_TURRET_SOCKETS_2X.rr[1] / 2],
};

/** Core bay centre in logical `116×76` hull space (`[58, 38]`). */
export const BOSS_S1_CORE_CENTER = [
  BOSS_S1_CORE_CENTER_2X[0] / 2,
  BOSS_S1_CORE_CENTER_2X[1] / 2,
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// v0.5 High-Tier Plane Wing Pods (`wing_pod_lv5` 8×12, `wing_pod_lv6` 10×14)
// ─────────────────────────────────────────────────────────────────────────────

const WING_POD_STEEL_RAMP: MaterialRamp = [
  ENEMY.steelDeep,
  ENEMY.steelDark,
  ENEMY.steel,
  ENEMY.steelLight,
  ENEMY.steelHi,
];
const WING_POD_GOLD_RAMP: MaterialRamp = [POWER.goldDeep, POWER.gold, POWER.goldHi, FX.flashWhite];

/**
 * Bake `wing_pod_lv5` (`8×12`, sleek twin-barrel armored gold-trimmed sponson) and
 * `wing_pod_lv6` (`10×14`, flared gold-trimmed overdrive sponson with bright intake pips) on `L3_AirUnits`.
 * Both IDs start with `wing_pod_lv`, so `needsSilhouetteSprite` skips them (`0 B` silhouette VRAM).
 */
function bakeHighTierWingPods2x(opts: { readonly includeNormals: boolean }): Map<string, BakedSprite2x> {
  const includeNormals = opts.includeNormals;
  const out = new Map<string, BakedSprite2x>();

  // wing_pod_lv5 (8×12 native = 4×6 logical): sleek twin-barrel armored gold-trimmed sponson
  {
    const px = new Px2x(8, 12, includeNormals);
    // Twin forward gun barrels (top)
    px.rect(2, 1, 1, 2, ENEMY.barrel, 255, 0.84);
    px.rect(5, 1, 1, 2, ENEMY.barrel, 255, 0.84);
    px.set(2, 1, POWER.goldHi, 255, 0.94);
    px.set(5, 1, POWER.goldHi, 255, 0.94);
    // Armored sponson fuselage + gold trim bands
    px.bevelPlate(1, 3, 6, 7, WING_POD_STEEL_RAMP, 1, 0.78, 22);
    px.bevelPlate(2, 3, 4, 2, WING_POD_GOLD_RAMP, 1, 0.86, 26);
    px.rect(2, 8, 4, 1, POWER.goldDeep, 255, 0.8);
    // Glowing solar-gold power conduit pip
    px.rect(3, 5, 2, 1, POWER.goldHi, 255, 0.96);
    px.rect(3, 6, 2, 1, POWER.gold, 255, 0.9);
    px.setEmissive(3, 5, POWER.goldHi, 240);
    px.setEmissive(4, 5, POWER.goldHi, 240);
    px.setEmissive(3, 6, POWER.gold, 200);
    px.setEmissive(4, 6, POWER.gold, 200);
    // Rear micro-thruster vent
    px.rect(3, 10, 2, 1, WEAPON.flame.mid, 255, 0.55);
    px.setEmissive(3, 10, WEAPON.flame.core, 210);
    px.setEmissive(4, 10, WEAPON.flame.core, 210);
    px.outline(ENEMY.outline, 1, false);
    out.set('wing_pod_lv5', px.finalize('wing_pod_lv5', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals));
  }

  // wing_pod_lv6 (10×14 native = 5×7 logical): flared gold-trimmed overdrive sponson with bright intake pips
  {
    const px = new Px2x(10, 14, includeNormals);
    // Flared gold-trimmed lateral overdrive cheek fins
    px.rect(1, 6, 1, 5, POWER.gold, 255, 0.82);
    px.set(1, 6, POWER.goldHi, 255, 0.9);
    px.set(1, 10, POWER.goldDeep, 255, 0.72);
    px.rect(8, 6, 1, 5, POWER.gold, 255, 0.82);
    px.set(8, 6, POWER.goldHi, 255, 0.9);
    px.set(8, 10, POWER.goldDeep, 255, 0.72);
    // Twin forward overdrive barrels with golden muzzle collars
    px.rect(2, 1, 2, 3, ENEMY.barrel, 255, 0.86);
    px.rect(6, 1, 2, 3, ENEMY.barrel, 255, 0.86);
    px.rect(2, 2, 2, 1, POWER.gold, 255, 0.9);
    px.rect(6, 2, 2, 1, POWER.gold, 255, 0.9);
    px.set(2, 1, FX.flashWhite, 255, 0.96);
    px.set(6, 1, FX.flashWhite, 255, 0.96);
    // Armored overdrive sponson fuselage + golden crown/aft trim
    px.bevelPlate(2, 4, 6, 8, WING_POD_STEEL_RAMP, 1, 0.82, 24);
    px.bevelPlate(2, 4, 6, 2, WING_POD_GOLD_RAMP, 1, 0.9, 28);
    px.rect(3, 10, 4, 1, POWER.gold, 255, 0.84);
    // Bright incandescent plasma intake pips (left & right flanks)
    px.set(2, 7, WEAPON.spread.bright, 255, 0.94);
    px.set(2, 8, WEAPON.spread.core, 255, 0.96);
    px.set(7, 7, WEAPON.spread.bright, 255, 0.94);
    px.set(7, 8, WEAPON.spread.core, 255, 0.96);
    px.setEmissive(2, 7, WEAPON.spread.core, 240);
    px.setEmissive(2, 8, FX.flashWhite, 235);
    px.setEmissive(7, 7, WEAPON.spread.core, 240);
    px.setEmissive(7, 8, FX.flashWhite, 235);
    // Blazing overdrive core reactor pip
    px.rect(4, 6, 2, 4, POWER.gold, 255, 0.92);
    px.rect(4, 7, 2, 2, FX.flashWhite, 255, 0.98);
    px.setEmissive(4, 7, FX.flashWhite, 255);
    px.setEmissive(5, 7, FX.flashWhite, 255);
    px.setEmissive(4, 8, POWER.goldHi, 245);
    px.setEmissive(5, 8, POWER.goldHi, 245);
    // Twin rear afterburner exhaust pips
    px.set(3, 12, WEAPON.flame.bright, 255, 0.65);
    px.set(6, 12, WEAPON.flame.bright, 255, 0.65);
    px.setEmissive(3, 12, WEAPON.flame.hot, 235);
    px.setEmissive(6, 12, WEAPON.flame.hot, 235);
    px.outline(ENEMY.outline, 1, false);
    out.set('wing_pod_lv6', px.finalize('wing_pod_lv6', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals));
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Hybrid Core + Per-Sector Pack Bakery (v1.0 Runtime Fast Path)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Bake universal Core Atlas sprites (plane propulsion/pods/drones, weapons, FX, pickups, bullets, HUD, universal
 * blimps/ordnance). The 50 weapon-bound planes are added by `bakeCoreAtlasSprites`.
 *
 * Defaults to `includeNormals: false` (skips Sobel normal generation) and omits legacy `tile_s1_*`
 * fallback tiles so cold startup completes in `<= 100 ms` and fits cleanly in one `1024×1024` page.
 */
export function bakeCoreSprites(opts?: {
  readonly includeNormals?: boolean;
  readonly includeV8Fx?: boolean;
}): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts?.includeNormals ?? false;
  const includeV8Fx = opts?.includeV8Fx ?? isV8ArtEnabled();
  const merged = new Map<string, BakedSprite2x>();
  const sources = [
    bakePlaneAuxiliaries({ includeNormals }),
    bakeHighTierWingPods2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals, onlyIds: CORE_ENEMY_IDS }),
    bakeSector2Enemies2x({ includeNormals }),
    bakeHeavySprites2x({ includeNormals }),
    bakeWeaponSprites2x(),
    bakeTerrainAndFxSprites2x({
      includeNormals,
      includeFallbackTiles: false,
      excludeIds: NON_CORE_TERRAIN_IDS,
    }),
    bakeSharedPalmProps2x({ includeNormals }),
  ];
  for (const map of sources) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of CORE_SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing Core sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  if (includeV8Fx) {
    for (const [id, raw] of bakeV8FxSprites1x()) {
      out.set(id as SpriteId, { ...raw, id: id as SpriteId });
    }
  }
  recordCoreMetadata(out);
  return out;
}

/**
 * v0.7 contracted runtime Core Atlas manifest (what `PixiRenderer` mounts): the `bakeCoreSprites` manifest plus
 * the 50 weapon-bound planes from `bakery/weaponPlanes.ts`. Shelf-packs into exactly 1 Albedo `1024×1024` +
 * 1 Silhouette `512×512` = exact 5.00 MB Core (pinned in `tests/render/v07Baselines.test.ts`).
 */
export function bakeCoreAtlasSprites(opts?: {
  readonly includeNormals?: boolean;
  readonly includeV8Fx?: boolean;
}): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts?.includeNormals ?? false;
  const out = bakeCoreSprites({ includeNormals, ...(opts?.includeV8Fx !== undefined ? { includeV8Fx: opts.includeV8Fx } : {}) });
  for (const [id, sp] of bakeWeaponPlanes({ includeNormals })) out.set(id, { ...sp, id });
  return out;
}

export type SectorPackBaker = (opts: { readonly includeNormals: boolean }) => Map<SpriteId, RawBakedSprite>;

function bakeSector1Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  const merged = new Map<string, BakedSprite2x>();
  const sources = [
    bakeBossS1Sprites2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals, onlyIds: SECTOR_1_ENEMY_IDS }),
    bakeTerrainAndFxSprites2x({
      includeNormals,
      includeFallbackTiles: false,
      onlyIds: SECTOR_1_TERRAIN_IDS,
    }),
  ];
  for (const map of sources) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of SECTOR_1_SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing Sector 1 sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  return out;
}

function bakeSector2Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  const merged = new Map<string, BakedSprite2x>();
  for (const map of [
    bakeBossS2Sprites2x({ includeNormals }),
    bakeSector2Enemies2x({ includeNormals }),
    bakeTerrainAndFxSprites2x({
      includeNormals: false,
      includeFallbackTiles: false,
      onlyIds: SECTOR_2_TERRAIN_IDS,
    }),
    bakeSector2Props2x({ includeNormals }),
  ]) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of SECTOR_2_SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing Sector 2 sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  return out;
}

function bakeSector3Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  const merged = new Map<string, BakedSprite2x>();
  for (const map of [
    bakeBossS3Sprites2x({ includeNormals }),
    bakeSector3Enemies2x({ includeNormals }),
    bakeSector3Props2x({ includeNormals }),
  ]) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of SECTOR_3_SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing Sector 3 sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  return out;
}

function bakeSector4Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  const merged = new Map<string, BakedSprite2x>();
  for (const map of [
    bakeBossS4Sprites2x({ includeNormals }),
    bakeSector4Enemies2x({ includeNormals }),
    bakeSector4Props2x({ includeNormals }),
  ]) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of SECTOR_4_SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing Sector 4 sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  return out;
}

function bakeSector5Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  const merged = new Map<string, BakedSprite2x>();
  for (const map of [
    bakeBossS5Sprites2x({ includeNormals }),
    bakeSector5Enemies2x({ includeNormals }),
    bakeSector5Props2x({ includeNormals }),
  ]) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of SECTOR_5_SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing Sector 5 sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  return out;
}

function bakeSector6Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  const merged = new Map<string, BakedSprite2x>();
  for (const map of [
    bakeBossS6Sprites2x({ includeNormals }),
    bakeSector6Enemies2x({ includeNormals }),
    bakeSector6Props2x({ includeNormals }),
  ]) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of SECTOR_6_SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing Sector 6 sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Dedicated Classic 10-Stage Sector Packs (`classic_s1`..`classic_s10`, 1024×512)
// ─────────────────────────────────────────────────────────────────────────────

const CLASSIC_S1_SHARED_EXTRAS: readonly SpriteId[] = [
  'enemy_infantry',
  'enemy_infantry_1',
  'enemy_supply_convoy',
  'husk_convoy',
  'train_loco',
  'train_flatcar_0',
  'train_flatcar_1',
  'enemy_desert_bunker_closed',
  'enemy_desert_bunker_half',
  'enemy_desert_bunker_open',
  'enemy_desert_convoy',
  'enemy_dune_skimmer',
  'enemy_mirage_ace',
  'enemy_rocket_battery',
  'enemy_rocket_battery_pod',
  'husk_desert_bunker',
  'husk_desert_convoy',
  'prop_s4_ruin_0',
  'prop_s4_ruin_1',
];

const CLASSIC_S2_SHARED_EXTRAS: readonly SpriteId[] = [
  'enemy_infantry',
  'enemy_infantry_1',
  'enemy_supply_convoy',
  'husk_convoy',
  'enemy_desert_bunker_closed',
  'enemy_desert_bunker_half',
  'enemy_desert_bunker_open',
  'enemy_desert_convoy',
  'enemy_dune_skimmer',
  'enemy_mirage_ace',
  'enemy_rocket_battery',
  'enemy_rocket_battery_pod',
  'husk_desert_bunker',
  'husk_desert_convoy',
  'prop_s4_ruin_0',
  'prop_s4_ruin_1',
];

const CLASSIC_NAVAL_EXTRAS: readonly SpriteId[] = [
  'enemy_sea_convoy',
  'enemy_torpedo_bomber',
  'enemy_coastal_battery',
  'enemy_coastal_battery_gun',
  'enemy_carrier_ace',
  'husk_coastal_battery',
  's2_wave_glint_0',
  's2_wave_glint_1',
  'prop_rock_0',
  'prop_rock_1',
];

const CLASSIC_RAIL_EXTRAS: readonly SpriteId[] = [
  'enemy_rail_locomotive',
  'enemy_rail_flak_car',
  'enemy_rail_flak_turret',
  'enemy_rail_cannon_car',
  'enemy_rail_cannon_turret',
  'enemy_heavy_crawler',
  'enemy_heavy_crawler_turret',
  'enemy_slag_minelayer',
  'enemy_foundry_interceptor',
  'husk_rail_car',
  'husk_heavy_crawler',
  'prop_s3_gantry_0',
  'prop_s3_gantry_1',
  'prop_s3_vat_0',
  'prop_s3_vat_1',
];

const CLASSIC_S5_SHARED_EXTRAS: readonly SpriteId[] = [
  'enemy_infantry',
  'enemy_infantry_1',
  'enemy_supply_convoy',
  'husk_convoy',
  'train_loco',
  'train_flatcar_0',
  'train_flatcar_1',
  'enemy_coastal_battery',
  'enemy_coastal_battery_gun',
  'enemy_carrier_ace',
  'enemy_torpedo_bomber',
  'husk_coastal_battery',
];

const CLASSIC_S6_SHARED_EXTRAS: readonly SpriteId[] = [
  ...CLASSIC_S1_MINIBOSS_SPRITE_IDS,
  'enemy_infantry',
  'enemy_infantry_1',
  'enemy_torpedo_bomber',
  'enemy_rail_flak_car',
  'enemy_rail_flak_turret',
  'enemy_rail_cannon_car',
  'enemy_rail_cannon_turret',
  'husk_rail_car',
  'enemy_desert_bunker_closed',
  'enemy_desert_bunker_half',
  'enemy_desert_bunker_open',
  'enemy_desert_convoy',
  'enemy_dune_skimmer',
  'enemy_mirage_ace',
  'enemy_rocket_battery',
  'enemy_rocket_battery_pod',
  'husk_desert_bunker',
  'husk_desert_convoy',
  'prop_s4_ruin_0',
  'prop_s4_ruin_1',
  's2_wave_glint_0',
  's2_wave_glint_1',
  'prop_rock_0',
  'prop_rock_1',
];

const CLASSIC_S7_SHARED_EXTRAS: readonly SpriteId[] = [
  ...CLASSIC_NAVAL_EXTRAS,
  'enemy_infantry',
  'enemy_infantry_1',
  'enemy_supply_convoy',
  'husk_convoy',
];

const CLASSIC_S8_SHARED_EXTRAS: readonly SpriteId[] = [
  ...CLASSIC_NAVAL_EXTRAS,
  'prop_s3_gantry_0',
  'prop_s3_gantry_1',
  'prop_s3_vat_0',
  'prop_s3_vat_1',
];

const CLASSIC_LATE_CROSS_EXTRAS: readonly SpriteId[] = [
  'enemy_torpedo_bomber',
  'enemy_heavy_crawler',
  'enemy_heavy_crawler_turret',
  'husk_heavy_crawler',
  'enemy_supply_convoy',
  'husk_convoy',
];

const CLASSIC_ARCTIC_EXTRAS: readonly SpriteId[] = [
  'enemy_radar_spire',
  'enemy_turret_grid_node',
  'enemy_turret_grid_node_gun',
  'enemy_cryo_interceptor',
  'enemy_glacier_gunship',
  'enemy_cryo_mine_drone',
  'husk_radar_spire',
  'husk_turret_grid',
  'prop_s5_ice_spire_0',
  'prop_s5_ice_spire_1',
  'prop_s5_ice_spire_shatter',
  ...CLASSIC_LATE_CROSS_EXTRAS,
];

const CLASSIC_CITADEL_EXTRAS: readonly SpriteId[] = [
  'enemy_sky_frigate',
  'enemy_citadel_flak_turret',
  'enemy_citadel_flak_turret_gun',
  'enemy_aegis_ace',
  'enemy_citadel_rail_drone',
  'husk_citadel_flak',
  'prop_s6_pylon_0',
  'prop_s6_pylon_1',
  'prop_s6_arch_0',
  'prop_s6_arch_1',
  ...CLASSIC_LATE_CROSS_EXTRAS,
];

function collectClassicSectorPack(
  label: string,
  ids: readonly SpriteId[],
  sources: readonly Map<string, BakedSprite2x>[],
): Map<SpriteId, RawBakedSprite> {
  const merged = new Map<string, BakedSprite2x>();
  for (const map of sources) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of ids) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing ${label} sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  return out;
}

function bakeClassicS1Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  return collectClassicSectorPack('classic_s1', [...CLASSIC_S1_MINIBOSS_SPRITE_IDS, ...CLASSIC_S1_SHARED_EXTRAS], [
    bakeClassicS1MiniBossSprites2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals, onlyIds: SECTOR_1_ENEMY_IDS }),
    bakeTerrainAndFxSprites2x({ includeNormals, includeFallbackTiles: false, onlyIds: SECTOR_1_TERRAIN_IDS }),
    bakeSector4Enemies2x({ includeNormals }),
    bakeSector4Props2x({ includeNormals }),
  ]);
}

function bakeClassicS2Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  return collectClassicSectorPack('classic_s2', [...CLASSIC_C2_BOSS_SPRITE_IDS, ...CLASSIC_S2_SHARED_EXTRAS], [
    bakeClassicBossC2Sprites2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals, onlyIds: SECTOR_1_ENEMY_IDS }),
    bakeTerrainAndFxSprites2x({ includeNormals, includeFallbackTiles: false, onlyIds: SECTOR_1_TERRAIN_IDS }),
    bakeSector4Enemies2x({ includeNormals }),
    bakeSector4Props2x({ includeNormals }),
  ]);
}

function bakeClassicS3Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  return collectClassicSectorPack('classic_s3', [...CLASSIC_C3_BOSS_SPRITE_IDS, ...CLASSIC_NAVAL_EXTRAS], [
    bakeClassicBossC3Sprites2x({ includeNormals }),
    bakeSector2Enemies2x({ includeNormals }),
    bakeTerrainAndFxSprites2x({ includeNormals: false, includeFallbackTiles: false, onlyIds: SECTOR_2_TERRAIN_IDS }),
    bakeSector2Props2x({ includeNormals }),
  ]);
}

function bakeClassicS4Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  return collectClassicSectorPack('classic_s4', [...CLASSIC_C4_BOSS_SPRITE_IDS, ...CLASSIC_RAIL_EXTRAS], [
    bakeClassicBossC4Sprites2x({ includeNormals }),
    bakeSector3Enemies2x({ includeNormals }),
    bakeSector3Props2x({ includeNormals }),
  ]);
}

function bakeClassicS5Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  return collectClassicSectorPack('classic_s5', [...CLASSIC_C5_BOSS_SPRITE_IDS, ...CLASSIC_S5_SHARED_EXTRAS], [
    bakeClassicBossC5Sprites2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals, onlyIds: SECTOR_1_ENEMY_IDS }),
    bakeTerrainAndFxSprites2x({ includeNormals, includeFallbackTiles: false, onlyIds: SECTOR_1_TERRAIN_IDS }),
    bakeSector2Enemies2x({ includeNormals }),
  ]);
}

function bakeClassicS6Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  return collectClassicSectorPack('classic_s6', [...CLASSIC_C6_BOSS_SPRITE_IDS, ...CLASSIC_S6_SHARED_EXTRAS], [
    bakeClassicBossC6Sprites2x({ includeNormals }),
    bakeClassicS1MiniBossSprites2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals, onlyIds: SECTOR_1_ENEMY_IDS }),
    bakeSector2Enemies2x({ includeNormals }),
    bakeSector3Enemies2x({ includeNormals }),
    bakeSector4Enemies2x({ includeNormals }),
    bakeSector4Props2x({ includeNormals }),
    bakeTerrainAndFxSprites2x({ includeNormals: false, includeFallbackTiles: false, onlyIds: SECTOR_2_TERRAIN_IDS }),
    bakeSector2Props2x({ includeNormals }),
  ]);
}

function bakeClassicS7Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  return collectClassicSectorPack('classic_s7', [...CLASSIC_C7_BOSS_SPRITE_IDS, ...CLASSIC_S7_SHARED_EXTRAS], [
    bakeClassicBossC7Sprites2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals, onlyIds: SECTOR_1_ENEMY_IDS }),
    bakeTerrainAndFxSprites2x({ includeNormals, includeFallbackTiles: false, onlyIds: SECTOR_1_TERRAIN_IDS }),
    bakeSector2Enemies2x({ includeNormals }),
    bakeTerrainAndFxSprites2x({ includeNormals: false, includeFallbackTiles: false, onlyIds: SECTOR_2_TERRAIN_IDS }),
    bakeSector2Props2x({ includeNormals }),
  ]);
}

function bakeClassicS8Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  return collectClassicSectorPack('classic_s8', [...CLASSIC_C8_BOSS_SPRITE_IDS, ...CLASSIC_S8_SHARED_EXTRAS], [
    bakeClassicBossC8Sprites2x({ includeNormals }),
    bakeSector2Enemies2x({ includeNormals }),
    bakeTerrainAndFxSprites2x({ includeNormals: false, includeFallbackTiles: false, onlyIds: SECTOR_2_TERRAIN_IDS }),
    bakeSector2Props2x({ includeNormals }),
    bakeSector3Props2x({ includeNormals }),
  ]);
}

function bakeClassicS9Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  return collectClassicSectorPack('classic_s9', [...CLASSIC_C9_BOSS_SPRITE_IDS, ...CLASSIC_ARCTIC_EXTRAS], [
    bakeClassicBossC9Sprites2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals, onlyIds: SECTOR_1_ENEMY_IDS }),
    bakeTerrainAndFxSprites2x({ includeNormals, includeFallbackTiles: false, onlyIds: SECTOR_1_TERRAIN_IDS }),
    bakeSector2Enemies2x({ includeNormals }),
    bakeSector3Enemies2x({ includeNormals }),
    bakeSector5Enemies2x({ includeNormals }),
    bakeSector5Props2x({ includeNormals }),
  ]);
}

function bakeClassicS10Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  return collectClassicSectorPack('classic_s10', [...CLASSIC_C10_BOSS_SPRITE_IDS, ...CLASSIC_CITADEL_EXTRAS], [
    bakeClassicBossC10Sprites2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals, onlyIds: SECTOR_1_ENEMY_IDS }),
    bakeTerrainAndFxSprites2x({ includeNormals, includeFallbackTiles: false, onlyIds: SECTOR_1_TERRAIN_IDS }),
    bakeSector2Enemies2x({ includeNormals }),
    bakeSector3Enemies2x({ includeNormals }),
    bakeSector6Enemies2x({ includeNormals }),
    bakeSector6Props2x({ includeNormals }),
  ]);
}

const BUILTIN_SECTOR_PACK_BAKERS: ReadonlyMap<string, SectorPackBaker> = new Map<string, SectorPackBaker>([
  ['sec_1_emerald_foothills', bakeSector1Pack],
  ['sec_2_azure_armada', bakeSector2Pack],
  ['sec_3_foundry_rail', bakeSector3Pack],
  ['sec_4_scorched_dune', bakeSector4Pack],
  ['sec_5_frostbound_perimeter', bakeSector5Pack],
  ['sec_5_frostbound', bakeSector5Pack],
  ['sec_6_sky_citadel', bakeSector6Pack],
  ['classic_s1', bakeClassicS1Pack],
  ['classic_s2', bakeClassicS2Pack],
  ['classic_s3', bakeClassicS3Pack],
  ['classic_s4', bakeClassicS4Pack],
  ['classic_s5', bakeClassicS5Pack],
  ['classic_s6', bakeClassicS6Pack],
  ['classic_s7', bakeClassicS7Pack],
  ['classic_s8', bakeClassicS8Pack],
  ['classic_s9', bakeClassicS9Pack],
  ['classic_s10', bakeClassicS10Pack],
]);

const SECTOR_PACK_BAKERS = new Map<string, SectorPackBaker>(BUILTIN_SECTOR_PACK_BAKERS);

/** Register a per-sector sprite pack baker (used by Wave 3B/4B S2–S6 packs & unit tests). */
export function registerSectorPackBaker(
  sectorId: BiomeSectorId | (string & {}),
  baker: SectorPackBaker,
): void {
  SECTOR_PACK_BAKERS.set(sectorId, baker);
}

/** Unregister a custom sector pack baker (restoring built-in S1–S6 bakers if registered). */
export function unregisterSectorPackBaker(sectorId: BiomeSectorId | (string & {})): void {
  const builtin = BUILTIN_SECTOR_PACK_BAKERS.get(sectorId);
  if (builtin) {
    SECTOR_PACK_BAKERS.set(sectorId, builtin);
    return;
  }
  SECTOR_PACK_BAKERS.delete(sectorId);
}

/**
 * Lazily bake a single sector's enemies, boss, husks, and props (`includeNormals: false` by default).
 * Falls back to Sector 1's pack when a sector's dedicated baker has not yet been registered.
 */
export function bakeSectorPack(
  sectorId: BiomeSectorId | (string & {}),
  opts?: { readonly includeNormals?: boolean },
): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts?.includeNormals ?? false;
  const baker = SECTOR_PACK_BAKERS.get(sectorId) ?? bakeSector1Pack;
  return baker({ includeNormals });
}

// ─────────────────────────────────────────────────────────────────────────────
// Backwards-Compatible Full Manifest Accessors & Metadata Cache
// ─────────────────────────────────────────────────────────────────────────────

let cachedFullBakedMap: Map<SpriteId, RawBakedSprite> | null = null;
let cachedFastBakedMap: Map<SpriteId, RawBakedSprite> | null = null;
let cachedSizeMap: Map<SpriteId, { readonly width: number; readonly height: number }> | null = null;
let cachedCoreMetaMap: Map<
  SpriteId,
  { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
> | null = null;
let cachedV8FxMetaMap: Map<
  SpriteId,
  { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
> | null = null;

function cachedV8FxMeta(): Map<
  SpriteId,
  { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
> {
  if (cachedV8FxMetaMap === null) {
    const meta = new Map<
      SpriteId,
      { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
    >();
    for (const [id, s] of bakeV8FxSprites1x()) {
      meta.set(id as SpriteId, {
        size: { width: s.width, height: s.height },
        pixelScale: s.pixelScale ?? 1,
        layer: s.layer,
      });
    }
    cachedV8FxMetaMap = meta;
  }
  return cachedV8FxMetaMap;
}

function recordCoreMetadata(coreMap: ReadonlyMap<SpriteId, RawBakedSprite>): void {
  if (cachedCoreMetaMap !== null) return;
  const meta = new Map<
    SpriteId,
    { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
  >();
  for (const [id, s] of coreMap) {
    meta.set(id, {
      size: { width: s.width, height: s.height },
      pixelScale: s.pixelScale ?? 1,
      layer: s.layer,
    });
  }
  // v0.7 coexistence planes: metadata straight from `PLANE_HULLS` geometry (native 2×, L3) — zero extra bake.
  for (const weaponId of WEAPON_PLANE_ORDER) {
    const [w, h] = PLANE_HULLS[weaponId].size2x;
    for (const pilot of [0, 1] as const) {
      for (const bank of [-2, -1, 0, 1, 2] as const) {
        meta.set(planeSpriteId(weaponId, pilot, bank), { size: { width: w, height: h }, pixelScale: 2, layer: 'L3_AirUnits' });
      }
    }
  }
  cachedCoreMetaMap = meta;
}

function cachedCoreMeta(): Map<
  SpriteId,
  { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
> {
  if (cachedCoreMetaMap === null) {
    bakeCoreSprites({ includeNormals: false });
  }
  return cachedCoreMetaMap!;
}

/** Fast Core-only metadata query (cached once from `bakeCoreSprites({ includeNormals: false })`, never bakes S1–S6 sector packs). */
export function coreSpriteSize(id: SpriteId): { readonly width: number; readonly height: number } {
  const entry = V8_FX_SPRITE_ID_SET.has(id) ? cachedV8FxMeta().get(id) : cachedCoreMeta().get(id);
  if (!entry) throw new Error(`proceduralBakery: '${id}' is not in Core manifest`);
  return entry.size;
}

/** Fast Core-only pixelScale query (cached once from `bakeCoreSprites({ includeNormals: false })`, never bakes S1–S6 sector packs). */
export function coreSpritePixelScale(id: SpriteId): 1 | 2 {
  const entry = V8_FX_SPRITE_ID_SET.has(id) ? cachedV8FxMeta().get(id) : cachedCoreMeta().get(id);
  if (!entry) throw new Error(`proceduralBakery: '${id}' is not in Core manifest`);
  return entry.pixelScale;
}

function buildAllSprites(includeNormals: boolean): Map<SpriteId, RawBakedSprite> {
  const merged = new Map<string, BakedSprite2x>();
  const sources = [
    bakePlaneAuxiliaries({ includeNormals }),
    bakeHighTierWingPods2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals }),
    bakeHeavySprites2x({ includeNormals }),
    bakeBossS1Sprites2x({ includeNormals }),
    bakeBossS2Sprites2x({ includeNormals }),
    bakeSector2Enemies2x({ includeNormals }),
    bakeBossS3Sprites2x({ includeNormals }),
    bakeSector3Enemies2x({ includeNormals }),
    bakeBossS4Sprites2x({ includeNormals }),
    bakeSector4Enemies2x({ includeNormals }),
    bakeBossS5Sprites2x({ includeNormals }),
    bakeSector5Enemies2x({ includeNormals }),
    bakeBossS6Sprites2x({ includeNormals }),
    bakeSector6Enemies2x({ includeNormals }),
    bakeAllClassicBossSprites2x({ includeNormals }),
    bakeWeaponSprites2x(),
    bakeSharedPalmProps2x({ includeNormals }),
    bakeSector2Props2x({ includeNormals }),
    bakeSector3Props2x({ includeNormals }),
    bakeSector4Props2x({ includeNormals }),
    bakeSector5Props2x({ includeNormals }),
    bakeSector6Props2x({ includeNormals }),
    bakeTerrainAndFxSprites2x({ includeNormals, includeFallbackTiles: true }),
  ];
  for (const map of sources) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of ALL_SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing 2× sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  return out;
}

function cachedMetaSprites(): Map<SpriteId, RawBakedSprite> {
  if (cachedFullBakedMap) return cachedFullBakedMap;
  cachedFastBakedMap ??= buildAllSprites(false);
  return cachedFastBakedMap;
}

function cachedFullSprites(): Map<SpriteId, RawBakedSprite> {
  cachedFullBakedMap ??= buildAllSprites(true);
  return cachedFullBakedMap;
}

function cachedSizes(): Map<SpriteId, { readonly width: number; readonly height: number }> {
  if (!cachedSizeMap) {
    cachedSizeMap = new Map();
    for (const [id, s] of cachedMetaSprites()) {
      cachedSizeMap.set(id, { width: s.width, height: s.height });
    }
  }
  return cachedSizeMap;
}

export function spriteSize(id: SpriteId): { readonly width: number; readonly height: number } {
  if (V8_FX_SPRITE_ID_SET.has(id)) {
    return cachedV8FxMeta().get(id)!.size;
  }
  if (CORE_SPRITE_ID_SET.has(id)) {
    return cachedCoreMeta().get(id)!.size;
  }
  return cachedSizes().get(id)!;
}

export function spritePixelScale(id: SpriteId): 1 | 2 {
  if (V8_FX_SPRITE_ID_SET.has(id)) {
    return cachedV8FxMeta().get(id)!.pixelScale;
  }
  if (CORE_SPRITE_ID_SET.has(id)) {
    return cachedCoreMeta().get(id)!.pixelScale;
  }
  return cachedMetaSprites().get(id)?.pixelScale ?? 1;
}

export function spriteLayer(id: SpriteId): RenderLayerId {
  if (V8_FX_SPRITE_ID_SET.has(id)) {
    return cachedV8FxMeta().get(id)!.layer;
  }
  if (CORE_SPRITE_ID_SET.has(id)) {
    return cachedCoreMeta().get(id)!.layer;
  }
  return cachedMetaSprites().get(id)!.layer;
}

/** Bake a single sprite (deterministic). */
export function bakeSprite(id: SpriteId, opts?: { readonly includeNormals?: boolean }): RawBakedSprite {
  const map = opts?.includeNormals === false ? cachedMetaSprites() : cachedFullSprites();
  const s = map.get(id)!;
  return {
    ...s,
    rgba: new Uint8ClampedArray(s.rgba),
    ...(s.normalRgba ? { normalRgba: new Uint8ClampedArray(s.normalRgba) } : {}),
    ...(s.emissiveRgba ? { emissiveRgba: new Uint8ClampedArray(s.emissiveRgba) } : {}),
  };
}

/**
 * Bake the full manifest (Core + Sector 1 + fallback tiles) for backwards-compatible callers & audits.
 * Defaults `includeNormals = true` when called without arguments; pass `{ includeNormals: false }` to omit normals.
 */
export function bakeProceduralSprites(opts?: {
  readonly includeNormals?: boolean;
  readonly includeFallbackTiles?: boolean;
  readonly includeClassic?: boolean;
}): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts?.includeNormals ?? true;
  const includeFallbackTiles = opts?.includeFallbackTiles ?? true;
  const includeClassic = opts?.includeClassic ?? false;
  const src = includeNormals ? cachedFullSprites() : cachedMetaSprites();
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const [id, s] of src) {
    if (!includeFallbackTiles && FALLBACK_TILE_SPRITE_ID_SET.has(id)) continue;
    if (!includeClassic && CLASSIC_BOSS_SPRITE_ID_SET.has(id)) continue;
    out.set(id, {
      ...s,
      rgba: new Uint8ClampedArray(s.rgba),
      ...(s.normalRgba ? { normalRgba: new Uint8ClampedArray(s.normalRgba) } : {}),
      ...(s.emissiveRgba ? { emissiveRgba: new Uint8ClampedArray(s.emissiveRgba) } : {}),
    });
  }
  return out;
}
