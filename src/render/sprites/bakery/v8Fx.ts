/**
 * Fire Sharker v0.8 — Phase 1 Pilot 1× FX Bakery (`1 art px = 1 logical px`, `pixelScale: 1`).
 *
 * Code-painted FX behind `isV8ArtEnabled()` (IMPLEMENTATION_PLAN_V0.8.md §6 steps 1.4–1.5):
 *  1. 1989 Fire Shark Flamer (`wpn_flamer`) at full spec:
 *     - 4 width classes (`thin` 12×44, `med` 14×44, `wide` 17×44, `max` 20×44) × 8 scrolling body frames
 *       (14–20 logical px wide at Lv 4–6, solid scalloped crimson→orange→yellow→white-hot ribbon, zero alpha holes)
 *     - 4-frame boiling tip crowns (`lo` 22×22, `hi` 28×28, `super` 32×32)
 *     - 3-frame aircraft nozzle flares (`t1` 16×14, `t2` 22×18, `t3` 28×22) & 3-frame wingtip ignition bulbs (`14×14`)
 *     - Additive emissive core masks on white-hot/yellow hearts & nozzle cores
 *  2. Native-size multi-stage explosions (never 2×-upscaled, bold flat-shaded overlapping lobes, zero noise/dither):
 *     - Small: `24×24`, 8 frames (`2t/f`)
 *     - Medium: `44×44`, 10 frames (`2.4t/f`)
 *     - Large: `72×72`, 12 frames (`3t/f`)
 *     - Flash frames (`0..1` small, `0..2` med/lg) carry additive bloom emissive masks
 *
 * Pure deterministic typed-array bakery: zero PixiJS/DOM imports.
 */

import { FX, WEAPON, type RenderLayerId } from '../../palette';
import { Px2x, type BakedSprite2x } from './px2x';

const FM = WEAPON.flamer;

// Curated 8-colour Toaplan flame palette (D10: crimson -> orange -> yellow -> white-hot core).
// All tones come directly from Palette-Law-audited `WEAPON.flamer` + `FX.flashWhite`.
const FLAME_RIM = FM.crust; // 0x520b05 — deep dark crimson selective edge (pops over bright sand)
const FLAME_DEEP = FM.deep; // 0x9e240e — dark crimson shadow
const FLAME_RED = FM.outer; // 0xc4280c — scarlet-crimson outer flame
const FLAME_VERMILION = FM.mid; // 0xee4c16 — hot vermilion-orange
const FLAME_ORANGE = FM.core; // 0xff8c1c — vivid Toaplan orange
const FLAME_YELLOW = FM.hot; // 0xffd652 — solar golden yellow
const FLAME_CREAM = FM.white; // 0xfff6d4 — incandescent cream
const FLAME_WHITE = FX.flashWhite; // 0xffffff — pure white-hot core

// Curated 9-colour flat-shaded explosion palette (hue-shifted, deltaV >= 0.10, zero forbidden magenta).
const EXP_WHITE = FX.flashWhite; // 0xffffff
const EXP_CREAM = 0xfff3b8; // pale flash cream
const EXP_YELLOW = FX.fireYellow; // 0xffd24a
const EXP_ORANGE = FX.fireOrange; // 0xff8a1e
const EXP_RED = FX.fireRed; // 0xd9481a
const EXP_CRIMSON = 0x8a2210; // deep crimson ember
const EXP_ASH = 0x68504a; // lit warm charcoal ash (top-left highlight on smoke)
const EXP_SMOKE = 0x3b2c2e; // mid dark crimson-charcoal smoke body
const EXP_DARK = 0x1a1319; // deepest charcoal shadow / shadow-side rim
const SMOKE_HI = 0x8a756f; // warm ash top-left highlight crest on dense smoke

// Stage 2 opaque ground crater palette (3 dark colours, ΔV >= 0.25 vs grass/sand/dirt/tarmac).
const CRATER_PIT = 0x0b090e; // V = 0.055 — deep black-charcoal blast pit
const CRATER_SOOT = 0x1c1416; // V = 0.110 — scorched soot basin & ragged rim
const CRATER_EMBER = 0x3b1812; // V = 0.231 — Fire Shark scorched crimson-rust lip (never magenta)

// Stage 2 water aftermath & splash palette (matches assets/palettes/classic_s2.json sea + steel debris).
const OUTLINE_DARK = 0x0b0d1a; // shared selective shadow outline
const SLICK_OIL = 0x102042; // dark oil sheen on water
const SEA_MID = 0x1f4aa8; // deep azure column base
const SEA_LIT = 0x3f7ad8; // lit wave body
const SEA_SPRAY = 0x63a0e8; // bright water spray
const SEA_FOAM = 0xbfe3f5; // luminous surf foam
const SEA_WHITE = 0xffffff; // crisp splash crest

// Debris material ramps from assets/palettes/units.json (steel, olive, dark_metal, livery_red).
const DEB_STEEL_DARK = 0x38445a;
const DEB_STEEL_MID = 0x62728a;
const DEB_STEEL_LIT = 0x93a4b8;
const DEB_STEEL_HI = 0xd0dce8;
const DEB_OLIVE_DARK = 0x34421e;
const DEB_OLIVE_MID = 0x52642c;
const DEB_OLIVE_LIT = 0x7a8c40;
const DEB_DARK_MID = 0x22262e;
const DEB_DARK_LIT = 0x5a6270;
const DEB_RED_MID = 0xb8202a;
const DEB_RED_LIT = 0xe2483a;

// Electric Aqua-Cyan spread bolt palette (high contrast across grass, sand, tarmac, blue sea, dark teal-navy sea).
// Rich saturated turquoise body with tight hot nose-core and crisp dark selective shadow rim.
const SPREAD_RIM = OUTLINE_DARK; // #0b0d1a — crisp lower-right selective outline
const SPREAD_DEEP = 0x00445e; // deep shadow teal (upper-left crisp border & tapered tail)
const SPREAD_MID = 0x0096a8; // rich saturated turquoise body shadow
const SPREAD_BODY = 0x08e8dc; // vivid electric aqua body (pops on dark teal-navy #0c2a4a-#1a4a6a & bright sand)
const SPREAD_HOT = 0x8efcf4; // tight hot aqua rim around the small incandescent core
const SPREAD_WHITE = 0xffffff; // compact pure white-hot nose-core streak

// Overpressure hot-gold spread variant (`ham2_spread_overpressure`).
const SPREAD_HOT_DEEP = 0x8a4808;
const SPREAD_HOT_MID = 0xe89614;
const SPREAD_HOT_BODY = 0xffdc38;
const SPREAD_HOT_CREAM = 0xfff7c4;

export const V8_FLAMER_THIN_IDS = [
  'v8_shot_flamer_thin_0',
  'v8_shot_flamer_thin_1',
  'v8_shot_flamer_thin_2',
  'v8_shot_flamer_thin_3',
  'v8_shot_flamer_thin_4',
  'v8_shot_flamer_thin_5',
  'v8_shot_flamer_thin_6',
  'v8_shot_flamer_thin_7',
] as const;

export const V8_FLAMER_MED_IDS = [
  'v8_shot_flamer_med_0',
  'v8_shot_flamer_med_1',
  'v8_shot_flamer_med_2',
  'v8_shot_flamer_med_3',
  'v8_shot_flamer_med_4',
  'v8_shot_flamer_med_5',
  'v8_shot_flamer_med_6',
  'v8_shot_flamer_med_7',
] as const;

export const V8_FLAMER_WIDE_IDS = [
  'v8_shot_flamer_wide_0',
  'v8_shot_flamer_wide_1',
  'v8_shot_flamer_wide_2',
  'v8_shot_flamer_wide_3',
  'v8_shot_flamer_wide_4',
  'v8_shot_flamer_wide_5',
  'v8_shot_flamer_wide_6',
  'v8_shot_flamer_wide_7',
] as const;

export const V8_FLAMER_MAX_IDS = [
  'v8_shot_flamer_max_0',
  'v8_shot_flamer_max_1',
  'v8_shot_flamer_max_2',
  'v8_shot_flamer_max_3',
  'v8_shot_flamer_max_4',
  'v8_shot_flamer_max_5',
  'v8_shot_flamer_max_6',
  'v8_shot_flamer_max_7',
] as const;

export const V8_FLAMER_CROWN_LO_IDS = [
  'v8_shot_flamer_crown_lo_0',
  'v8_shot_flamer_crown_lo_1',
  'v8_shot_flamer_crown_lo_2',
  'v8_shot_flamer_crown_lo_3',
] as const;

export const V8_FLAMER_CROWN_HI_IDS = [
  'v8_shot_flamer_crown_hi_0',
  'v8_shot_flamer_crown_hi_1',
  'v8_shot_flamer_crown_hi_2',
  'v8_shot_flamer_crown_hi_3',
] as const;

export const V8_FLAMER_CROWN_SUPER_IDS = [
  'v8_shot_flamer_crown_super_0',
  'v8_shot_flamer_crown_super_1',
  'v8_shot_flamer_crown_super_2',
  'v8_shot_flamer_crown_super_3',
] as const;

export const V8_FLAMER_MUZZLE_T1_IDS = [
  'v8_fx_muzzle_flamer_t1_0',
  'v8_fx_muzzle_flamer_t1_1',
  'v8_fx_muzzle_flamer_t1_2',
] as const;

export const V8_FLAMER_MUZZLE_T2_IDS = [
  'v8_fx_muzzle_flamer_t2_0',
  'v8_fx_muzzle_flamer_t2_1',
  'v8_fx_muzzle_flamer_t2_2',
] as const;

export const V8_FLAMER_MUZZLE_T3_IDS = [
  'v8_fx_muzzle_flamer_t3_0',
  'v8_fx_muzzle_flamer_t3_1',
  'v8_fx_muzzle_flamer_t3_2',
] as const;

export const V8_FLAMER_BULB_IDS = [
  'v8_fx_flamer_bulb_0',
  'v8_fx_flamer_bulb_1',
  'v8_fx_flamer_bulb_2',
] as const;

// ── x2 BEGIN: HG-9 Torch Bulwark (`wpn_flame`) napalm gouts + v0.7 Overhaul variants for flame/flamer/spread ──
// (wave4 x2). Rolling fireball gouts (4 size classes x 6 frames, + Backdraft sear rims), jet lance, Plasma Bolt orb,
// cinder darts, Thermal Aegis cutters, nozzle blasts, opaque range-wall scorch decals, slag / solar anchors,
// Flamer ember darts / orbit fireballs / nova fragments, Spread fused shells / orbit blades / flak airburst.
const x2f6 = <P extends string>(p: P) => [`${p}_0`, `${p}_1`, `${p}_2`, `${p}_3`, `${p}_4`, `${p}_5`] as const;
const x2f4 = <P extends string>(p: P) => [`${p}_0`, `${p}_1`, `${p}_2`, `${p}_3`] as const;
const x2f3 = <P extends string>(p: P) => [`${p}_0`, `${p}_1`, `${p}_2`] as const;
/** Torch gout size classes (canvas px): 0 = 13, 1 = 15, 2 = 18, 3 = 21 (chosen from the shot's hit radius). */
export const V8_TORCH_GOUT_SIZES = [17, 20, 23, 26] as const;
/** p1: directional teardrop/crescent Torch gout dimensions `[width, height]` per size class 0..3 (swept crescent wave crest + pointed flame tail). */
export const V8_TORCH_GOUT_DIMS = [
  [12, 16],
  [15, 19],
  [18, 22],
  [21, 25],
] as const;
export const V8_TORCH_GOUT_IDS = [
  x2f6('v8_shot_torch_gout_c0'),
  x2f6('v8_shot_torch_gout_c1'),
  x2f6('v8_shot_torch_gout_c2'),
  x2f6('v8_shot_torch_gout_c3'),
] as const;
export const V8_TORCH_BACKDRAFT_IDS = [
  x2f6('v8_shot_torch_bd_c0'),
  x2f6('v8_shot_torch_bd_c1'),
  x2f6('v8_shot_torch_bd_c2'),
  x2f6('v8_shot_torch_bd_c3'),
] as const;
export const V8_TORCH_LANCE_IDS = x2f3('v8_shot_torch_lance');
export const V8_TORCH_ORB_IDS = x2f4('v8_shot_torch_orb');
export const V8_TORCH_CINDER_IDS = x2f3('v8_shot_torch_cinder');
export const V8_TORCH_AEGIS_IDS = x2f4('v8_shot_torch_aegis');
export const V8_TORCH_MUZZLE_T1_IDS = x2f3('v8_fx_muzzle_torch_t1');
export const V8_TORCH_MUZZLE_T2_IDS = x2f3('v8_fx_muzzle_torch_t2');
export const V8_TORCH_MUZZLE_T3_IDS = x2f3('v8_fx_muzzle_torch_t3');
export const V8_TORCH_SCORCH_IDS = x2f3('v8_fx_torch_scorch');
export const V8_TORCH_SLAG_IDS = x2f4('v8_fx_torch_slag');
export const V8_TORCH_SLAG_LG_IDS = x2f4('v8_fx_torch_slag_lg');
export const V8_FLAMER_SOLAR_IDS = x2f4('v8_fx_flamer_solar');
export const V8_FLAMER_DART_IDS = x2f3('v8_shot_flamer_dart');
export const V8_FLAMER_ORBIT_IDS = x2f4('v8_shot_flamer_orbit');
export const V8_FLAMER_NOVA_FRAG_IDS = x2f4('v8_shot_flamer_novafrag');
export const V8_SPREAD_FUSE_C_IDS = x2f3('v8_shot_spread_fuse_c');
export const V8_SPREAD_FUSE_S_IDS = x2f3('v8_shot_spread_fuse_s');
export const V8_SPREAD_BLADE_IDS = x2f4('v8_shot_spread_blade');
export const V8_SPREAD_BURST_IDS = x2f4('v8_fx_spread_burst');
/** Every sprite id baked by the x2 block (appended to `V8_FX_SPRITE_IDS`). */
export const X2_V8_FX_IDS = [
  ...V8_TORCH_GOUT_IDS.flat(),
  ...V8_TORCH_BACKDRAFT_IDS.flat(),
  ...V8_TORCH_LANCE_IDS,
  ...V8_TORCH_ORB_IDS,
  ...V8_TORCH_CINDER_IDS,
  ...V8_TORCH_AEGIS_IDS,
  ...V8_TORCH_MUZZLE_T1_IDS,
  ...V8_TORCH_MUZZLE_T2_IDS,
  ...V8_TORCH_MUZZLE_T3_IDS,
  ...V8_TORCH_SCORCH_IDS,
  ...V8_TORCH_SLAG_IDS,
  ...V8_TORCH_SLAG_LG_IDS,
  ...V8_FLAMER_SOLAR_IDS,
  ...V8_FLAMER_DART_IDS,
  ...V8_FLAMER_ORBIT_IDS,
  ...V8_FLAMER_NOVA_FRAG_IDS,
  ...V8_SPREAD_FUSE_C_IDS,
  ...V8_SPREAD_FUSE_S_IDS,
  ...V8_SPREAD_BLADE_IDS,
  ...V8_SPREAD_BURST_IDS,
] as const;
// ── x2 END ──

export const V8_EXP_SM_IDS = [
  'v8_fx_exp_sm_0',
  'v8_fx_exp_sm_1',
  'v8_fx_exp_sm_2',
  'v8_fx_exp_sm_3',
  'v8_fx_exp_sm_4',
  'v8_fx_exp_sm_5',
  'v8_fx_exp_sm_6',
  'v8_fx_exp_sm_7',
] as const;

export const V8_EXP_MD_IDS = [
  'v8_fx_exp_md_0',
  'v8_fx_exp_md_1',
  'v8_fx_exp_md_2',
  'v8_fx_exp_md_3',
  'v8_fx_exp_md_4',
  'v8_fx_exp_md_5',
  'v8_fx_exp_md_6',
  'v8_fx_exp_md_7',
  'v8_fx_exp_md_8',
  'v8_fx_exp_md_9',
] as const;

export const V8_EXP_LG_IDS = [
  'v8_fx_exp_lg_0',
  'v8_fx_exp_lg_1',
  'v8_fx_exp_lg_2',
  'v8_fx_exp_lg_3',
  'v8_fx_exp_lg_4',
  'v8_fx_exp_lg_5',
  'v8_fx_exp_lg_6',
  'v8_fx_exp_lg_7',
  'v8_fx_exp_lg_8',
  'v8_fx_exp_lg_9',
  'v8_fx_exp_lg_10',
  'v8_fx_exp_lg_11',
] as const;

// Stage 2 Ground & Water Aftermath
export const V8_CRATER_IDS = [
  'v8_crater_12',
  'v8_crater_20',
  'v8_crater_28',
  'v8_crater_40',
] as const;

export const V8_WATER_SLICK_IDS = [
  'v8_water_slick_20',
  'v8_water_slick_28',
  'v8_water_slick_40',
] as const;

// 4-frame Fire (12×14) & 4-frame Pixel-Art Smoke Puffs (2 sizes: 12×12, 20×20)
export const V8_FIRE_IDS = [
  'v8_fx_fire_0',
  'v8_fx_fire_1',
  'v8_fx_fire_2',
  'v8_fx_fire_3',
] as const;

export const V8_SMOKE_SM_IDS = [
  'v8_fx_smoke_sm_0',
  'v8_fx_smoke_sm_1',
  'v8_fx_smoke_sm_2',
  'v8_fx_smoke_sm_3',
] as const;

export const V8_SMOKE_LG_IDS = [
  'v8_fx_smoke_lg_0',
  'v8_fx_smoke_lg_1',
  'v8_fx_smoke_lg_2',
  'v8_fx_smoke_lg_3',
] as const;

// Sprite-based Small FX: Enemy Muzzles (3f × 2 sizes), Sparks, Hit Flash, Debris (4 types × 4f), Shockwave (5f), Water Splash & Ripple
export const V8_ENEMY_MUZZLE_SM_IDS = [
  'v8_fx_enemy_muzzle_sm_0',
  'v8_fx_enemy_muzzle_sm_1',
  'v8_fx_enemy_muzzle_sm_2',
] as const;

export const V8_ENEMY_MUZZLE_LG_IDS = [
  'v8_fx_enemy_muzzle_lg_0',
  'v8_fx_enemy_muzzle_lg_1',
  'v8_fx_enemy_muzzle_lg_2',
] as const;

export const V8_SPARK_IDS = [
  'v8_fx_spark_sm',
  'v8_fx_spark_lg',
] as const;

export const V8_HIT_FLASH_IDS = [
  'v8_fx_hit_flash_0',
  'v8_fx_hit_flash_1',
  'v8_fx_hit_flash_2',
] as const;

export const V8_DEBRIS_PLATE_IDS = [
  'v8_fx_debris_plate_0',
  'v8_fx_debris_plate_1',
  'v8_fx_debris_plate_2',
  'v8_fx_debris_plate_3',
] as const;

export const V8_DEBRIS_GIRDER_IDS = [
  'v8_fx_debris_girder_0',
  'v8_fx_debris_girder_1',
  'v8_fx_debris_girder_2',
  'v8_fx_debris_girder_3',
] as const;

export const V8_DEBRIS_SHARD_IDS = [
  'v8_fx_debris_shard_0',
  'v8_fx_debris_shard_1',
  'v8_fx_debris_shard_2',
  'v8_fx_debris_shard_3',
] as const;

export const V8_DEBRIS_CAP_IDS = [
  'v8_fx_debris_cap_0',
  'v8_fx_debris_cap_1',
  'v8_fx_debris_cap_2',
  'v8_fx_debris_cap_3',
] as const;

export const V8_SHOCKWAVE_IDS = [
  'v8_fx_shockwave_0',
  'v8_fx_shockwave_1',
  'v8_fx_shockwave_2',
  'v8_fx_shockwave_3',
  'v8_fx_shockwave_4',
] as const;

export const V8_WATER_SPLASH_SM_IDS = [
  'v8_fx_water_splash_sm_0',
  'v8_fx_water_splash_sm_1',
  'v8_fx_water_splash_sm_2',
  'v8_fx_water_splash_sm_3',
] as const;

export const V8_WATER_SPLASH_LG_IDS = [
  'v8_fx_water_splash_lg_0',
  'v8_fx_water_splash_lg_1',
  'v8_fx_water_splash_lg_2',
  'v8_fx_water_splash_lg_3',
  'v8_fx_water_splash_lg_4',
  'v8_fx_water_splash_lg_5',
] as const;

export const V8_WATER_RIPPLE_IDS = [
  'v8_fx_water_ripple_0',
  'v8_fx_water_ripple_1',
  'v8_fx_water_ripple_2',
  'v8_fx_water_ripple_3',
] as const;

export const V8_BOW_WAKE_IDS = [
  'v8_fx_bow_wake_0',
  'v8_fx_bow_wake_1',
] as const;

/** Pickup visibility plate: dark backing disc + 4-frame pulsing bright ring drawn behind every pickup. */
export const V8_PICKUP_BACK_ID = 'v8_fx_pickup_back' as const;
export const V8_PICKUP_RING_IDS = [
  'v8_fx_pickup_ring_0',
  'v8_fx_pickup_ring_1',
  'v8_fx_pickup_ring_2',
  'v8_fx_pickup_ring_3',
] as const;

export const V8_STERN_WAKE_IDS = [
  'v8_fx_stern_wake_0',
  'v8_fx_stern_wake_1',
] as const;

// Player Default Spread Shot (`wpn_spread`, 3-frame pulse, chunky solid Electric Aqua bolts)
export const V8_SPREAD_CENTER_IDS = {
  1: ['v8_shot_spread_lv1_0', 'v8_shot_spread_lv1_1', 'v8_shot_spread_lv1_2'],
  2: ['v8_shot_spread_lv2_0', 'v8_shot_spread_lv2_1', 'v8_shot_spread_lv2_2'],
  3: ['v8_shot_spread_lv3_0', 'v8_shot_spread_lv3_1', 'v8_shot_spread_lv3_2'],
  4: ['v8_shot_spread_lv4_0', 'v8_shot_spread_lv4_1', 'v8_shot_spread_lv4_2'],
  5: ['v8_shot_spread_lv5_0', 'v8_shot_spread_lv5_1', 'v8_shot_spread_lv5_2'],
  6: ['v8_shot_spread_lv6_0', 'v8_shot_spread_lv6_1', 'v8_shot_spread_lv6_2'],
} as const;

export const V8_SPREAD_SIDE_IDS = {
  1: ['v8_shot_spread_side_lv1_0', 'v8_shot_spread_side_lv1_1', 'v8_shot_spread_side_lv1_2'],
  2: ['v8_shot_spread_side_lv2_0', 'v8_shot_spread_side_lv2_1', 'v8_shot_spread_side_lv2_2'],
  3: ['v8_shot_spread_side_lv3_0', 'v8_shot_spread_side_lv3_1', 'v8_shot_spread_side_lv3_2'],
  4: ['v8_shot_spread_side_lv4_0', 'v8_shot_spread_side_lv4_1', 'v8_shot_spread_side_lv4_2'],
  5: ['v8_shot_spread_side_lv5_0', 'v8_shot_spread_side_lv5_1', 'v8_shot_spread_side_lv5_2'],
  6: ['v8_shot_spread_side_lv6_0', 'v8_shot_spread_side_lv6_1', 'v8_shot_spread_side_lv6_2'],
} as const;

export const V8_SPREAD_CRESCENT_LO_IDS = [
  'v8_shot_spread_crescent_lo_0',
  'v8_shot_spread_crescent_lo_1',
  'v8_shot_spread_crescent_lo_2',
] as const;

export const V8_SPREAD_CRESCENT_HI_IDS = [
  'v8_shot_spread_crescent_hi_0',
  'v8_shot_spread_crescent_hi_1',
  'v8_shot_spread_crescent_hi_2',
] as const;

export const V8_SPREAD_HOT_IDS = [
  'v8_shot_spread_hot_0',
  'v8_shot_spread_hot_1',
  'v8_shot_spread_hot_2',
] as const;

export const V8_SPREAD_FLAK_IDS = [
  'v8_shot_spread_flak_0',
  'v8_shot_spread_flak_1',
] as const;

export const V8_SPREAD_MUZZLE_T1_IDS = [
  'v8_fx_muzzle_spread_t1_0',
  'v8_fx_muzzle_spread_t1_1',
  'v8_fx_muzzle_spread_t1_2',
] as const;

export const V8_SPREAD_MUZZLE_T2_IDS = [
  'v8_fx_muzzle_spread_t2_0',
  'v8_fx_muzzle_spread_t2_1',
  'v8_fx_muzzle_spread_t2_2',
] as const;

export const V8_SPREAD_MUZZLE_T3_IDS = [
  'v8_fx_muzzle_spread_t3_0',
  'v8_fx_muzzle_spread_t3_1',
  'v8_fx_muzzle_spread_t3_2',
] as const;

// ═════════════════════════════════════════════════════════════════════════════
// x1 BEGIN — PL-7 Prism Lancer (`wpn_beam`) + VX-5 Volt Wasp (`wpn_seeker`) sprite ids (wave 4, task x1)
// ═════════════════════════════════════════════════════════════════════════════

const x1Frames2 = <P extends string>(p: P) => [`${p}_0`, `${p}_1`] as const;
const x1Frames3 = <P extends string>(p: P) => [`${p}_0`, `${p}_1`, `${p}_2`] as const;
const x1Frames4 = <P extends string>(p: P) => [`${p}_0`, `${p}_1`, `${p}_2`, `${p}_3`] as const;

/** Beam core column per level (4-frame scrolling energy, 52 px tall; widths 7/5+5/9/13/15/19). */
export const V8_BEAM_CORE_IDS = {
  1: x1Frames4('v8_shot_beam_lv1'),
  2: x1Frames4('v8_shot_beam_lv2'),
  3: x1Frames4('v8_shot_beam_lv3'),
  4: x1Frames4('v8_shot_beam_lv4'),
  5: x1Frames4('v8_shot_beam_lv5'),
  6: x1Frames4('v8_shot_beam_lv6'),
} as const;
/** RAILBEAM family core (Shock-Rail / Harmonic Lock / Rail Cannon): +2 px, twin hot rail lines inside the rim. */
export const V8_BEAM_RAIL_IDS = {
  1: x1Frames4('v8_shot_beam_rail_lv1'),
  2: x1Frames4('v8_shot_beam_rail_lv2'),
  3: x1Frames4('v8_shot_beam_rail_lv3'),
  4: x1Frames4('v8_shot_beam_rail_lv4'),
  5: x1Frames4('v8_shot_beam_rail_lv5'),
  6: x1Frames4('v8_shot_beam_rail_lv6'),
} as const;
/** Inner prism rails (`shotClass 2`): 4 px Lv 3–4, 5 px Lv 5–6. */
export const V8_BEAM_PRISM_LO_IDS = x1Frames4('v8_shot_beam_prism_lo');
export const V8_BEAM_PRISM_HI_IDS = x1Frames4('v8_shot_beam_prism_hi');
/** Outer harmonic wings (`shotClass 3`) and REFRACTION flank beams: 3 px. */
export const V8_BEAM_WING_IDS = x1Frames4('v8_shot_beam_wing');
/** Rail Cannon lance slug (28 px/t). */
export const V8_BEAM_LANCE_IDS = x1Frames2('v8_shot_beam_lance');
/** Prism shards: Prism Split rays, Prism Nova kill sparks, Harmonic wave-pulse rays. */
export const V8_BEAM_SHARD_IDS = x1Frames2('v8_shot_beam_shard');
/** ARC family chain lightning (`fx_arc_bolt` replacement, stretched along the hop). */
export const V8_BEAM_ARC_IDS = x1Frames2('v8_fx_beam_arc');
/** 3-frame nose emitter flare per tier. */
export const V8_BEAM_MUZZLE_T1_IDS = x1Frames3('v8_fx_muzzle_beam_t1');
export const V8_BEAM_MUZZLE_T2_IDS = x1Frames3('v8_fx_muzzle_beam_t2');
export const V8_BEAM_MUZZLE_T3_IDS = x1Frames3('v8_fx_muzzle_beam_t3');
/** 4-frame molten contact weld where the column hits (L5). */
export const V8_BEAM_WELD_IDS = x1Frames4('v8_fx_beam_weld');

/** Seeker missile families, each baked in 16 headings × 2 thruster frames (never runtime-rotated). */
export const V8_SEEKER_KINDS = ['micro_s', 'micro_m', 'micro_l', 'cruise_lo', 'cruise_hi', 'breach', 'wasp'] as const;
export type V8SeekerKind = (typeof V8_SEEKER_KINDS)[number];
type X1Dir16 = '00' | '01' | '02' | '03' | '04' | '05' | '06' | '07' | '08' | '09' | '10' | '11' | '12' | '13' | '14' | '15';
export type V8SeekerDirSpriteId = `v8_shot_seeker_${V8SeekerKind}_d${X1Dir16}_${0 | 1}`;
/** `V8_SEEKER_DIR_IDS[kind][dir][thrusterFrame]`, dir 0 = nose up, clockwise in 22.5° steps. */
export const V8_SEEKER_DIR_IDS: Readonly<Record<V8SeekerKind, readonly (readonly [V8SeekerDirSpriteId, V8SeekerDirSpriteId])[]>> =
  Object.fromEntries(
    V8_SEEKER_KINDS.map((k) => [
      k,
      Array.from({ length: 16 }, (_, d) => {
        const dd = String(d).padStart(2, '0');
        return [`v8_shot_seeker_${k}_d${dd}_0`, `v8_shot_seeker_${k}_d${dd}_1`] as unknown as readonly [V8SeekerDirSpriteId, V8SeekerDirSpriteId];
      }),
    ]),
  ) as unknown as Readonly<Record<V8SeekerKind, readonly (readonly [V8SeekerDirSpriteId, V8SeekerDirSpriteId])[]>>;
const X1_SEEKER_DIR_ID_LIST: readonly V8SeekerDirSpriteId[] = V8_SEEKER_KINDS.flatMap((k) => V8_SEEKER_DIR_IDS[k].flat());
export const V8_SEEKER_DIR_ID_SET: ReadonlySet<string> = new Set<string>(X1_SEEKER_DIR_ID_LIST);
/** Seeker trail: 4-frame vapor puff (micro) and 4-frame volt ion puff (cruise / every 4th micro pip). */
export const V8_SEEKER_PUFF_IDS = x1Frames4('v8_fx_seeker_puff');
export const V8_SEEKER_ION_IDS = x1Frames4('v8_fx_seeker_ion');
/** Compact 4-frame lock/impact burst (L5). */
export const V8_SEEKER_BURST_IDS = x1Frames4('v8_fx_seeker_burst');
export const V8_SEEKER_MUZZLE_T1_IDS = x1Frames3('v8_fx_muzzle_seeker_t1');
export const V8_SEEKER_MUZZLE_T2_IDS = x1Frames3('v8_fx_muzzle_seeker_t2');
export const V8_SEEKER_MUZZLE_T3_IDS = x1Frames3('v8_fx_muzzle_seeker_t3');

export const V8_BEAM_SEEKER_SPRITE_IDS = [
  ...V8_BEAM_CORE_IDS[1],
  ...V8_BEAM_CORE_IDS[2],
  ...V8_BEAM_CORE_IDS[3],
  ...V8_BEAM_CORE_IDS[4],
  ...V8_BEAM_CORE_IDS[5],
  ...V8_BEAM_CORE_IDS[6],
  ...V8_BEAM_RAIL_IDS[1],
  ...V8_BEAM_RAIL_IDS[2],
  ...V8_BEAM_RAIL_IDS[3],
  ...V8_BEAM_RAIL_IDS[4],
  ...V8_BEAM_RAIL_IDS[5],
  ...V8_BEAM_RAIL_IDS[6],
  ...V8_BEAM_PRISM_LO_IDS,
  ...V8_BEAM_PRISM_HI_IDS,
  ...V8_BEAM_WING_IDS,
  ...V8_BEAM_LANCE_IDS,
  ...V8_BEAM_SHARD_IDS,
  ...V8_BEAM_ARC_IDS,
  ...V8_BEAM_MUZZLE_T1_IDS,
  ...V8_BEAM_MUZZLE_T2_IDS,
  ...V8_BEAM_MUZZLE_T3_IDS,
  ...V8_BEAM_WELD_IDS,
  ...X1_SEEKER_DIR_ID_LIST,
  ...V8_SEEKER_PUFF_IDS,
  ...V8_SEEKER_ION_IDS,
  ...V8_SEEKER_BURST_IDS,
  ...V8_SEEKER_MUZZLE_T1_IDS,
  ...V8_SEEKER_MUZZLE_T2_IDS,
  ...V8_SEEKER_MUZZLE_T3_IDS,
] as const;

// p1 BEGIN: v0.8 1× replacements for remaining legacy sprites (`wing_pod_lv2..6`, `fx_afterburner_0..2`,
// `fx_steam_jet_0..2`, `ordnance_*`, and wingman escort shots) so L1–L6 hit zero legacy lookups under `?v8art=1`.
export const V8_WING_POD_IDS = {
  2: 'v8_fx_wing_pod_lv2',
  3: 'v8_fx_wing_pod_lv3',
  4: 'v8_fx_wing_pod_lv4',
  5: 'v8_fx_wing_pod_lv5',
  6: 'v8_fx_wing_pod_lv6',
} as const;
export const V8_AFTERBURNER_IDS = ['v8_fx_afterburner_0', 'v8_fx_afterburner_1', 'v8_fx_afterburner_2'] as const;
export const V8_STEAM_JET_IDS = ['v8_fx_steam_jet_0', 'v8_fx_steam_jet_1', 'v8_fx_steam_jet_2'] as const;
export const V8_ORDNANCE_IDS = {
  missile: 'v8_fx_ordnance_missile',
  mine: 'v8_fx_ordnance_mine',
  heavy_rocket: 'v8_fx_ordnance_heavy_rocket',
} as const;
export const V8_WINGMAN_SHOT_IDS = ['v8_shot_wingman_dart', 'v8_shot_wingman_missile'] as const;
export const P1_V8_FX_IDS = [
  V8_WING_POD_IDS[2],
  V8_WING_POD_IDS[3],
  V8_WING_POD_IDS[4],
  V8_WING_POD_IDS[5],
  V8_WING_POD_IDS[6],
  ...V8_AFTERBURNER_IDS,
  ...V8_STEAM_JET_IDS,
  V8_ORDNANCE_IDS.missile,
  V8_ORDNANCE_IDS.mine,
  V8_ORDNANCE_IDS.heavy_rocket,
  ...V8_WINGMAN_SHOT_IDS,
] as const;
// p1 END

/** Runtime additive-emissive sheet for every x1 shot, muzzle, weld and burst (trail puffs stay matte). */
export function isV8BeamSeekerEmissiveId(id: string): boolean {
  return (
    id.startsWith('v8_shot_beam_') ||
    id.startsWith('v8_shot_seeker_') ||
    id.startsWith('v8_fx_muzzle_beam_') ||
    id.startsWith('v8_fx_muzzle_seeker_') ||
    id.startsWith('v8_fx_beam_') ||
    id === 'v8_fx_seeker_burst_0' ||
    id === 'v8_fx_seeker_burst_1' ||
    id.startsWith('v8_fx_seeker_ion_') ||
    id.startsWith('v8_fx_afterburner_') || // p1
    id.startsWith('v8_shot_wingman_') // p1
  );
}
// x1 END (sprite ids)

export const V8_FX_SPRITE_IDS = [
  ...V8_FLAMER_THIN_IDS,
  ...V8_FLAMER_MED_IDS,
  ...V8_FLAMER_WIDE_IDS,
  ...V8_FLAMER_MAX_IDS,
  ...V8_FLAMER_CROWN_LO_IDS,
  ...V8_FLAMER_CROWN_HI_IDS,
  ...V8_FLAMER_CROWN_SUPER_IDS,
  ...V8_FLAMER_MUZZLE_T1_IDS,
  ...V8_FLAMER_MUZZLE_T2_IDS,
  ...V8_FLAMER_MUZZLE_T3_IDS,
  ...V8_FLAMER_BULB_IDS,
  ...X2_V8_FX_IDS, // x2: torch gouts + overhaul variants
  ...P1_V8_FX_IDS, // p1: wing pods, afterburners, steam jets, ordnance, wingman shots
  ...V8_EXP_SM_IDS,
  ...V8_EXP_MD_IDS,
  ...V8_EXP_LG_IDS,
  ...V8_CRATER_IDS,
  ...V8_WATER_SLICK_IDS,
  ...V8_FIRE_IDS,
  ...V8_SMOKE_SM_IDS,
  ...V8_SMOKE_LG_IDS,
  ...V8_ENEMY_MUZZLE_SM_IDS,
  ...V8_ENEMY_MUZZLE_LG_IDS,
  ...V8_SPARK_IDS,
  ...V8_HIT_FLASH_IDS,
  ...V8_DEBRIS_PLATE_IDS,
  ...V8_DEBRIS_GIRDER_IDS,
  ...V8_DEBRIS_SHARD_IDS,
  ...V8_DEBRIS_CAP_IDS,
  ...V8_SHOCKWAVE_IDS,
  ...V8_WATER_SPLASH_SM_IDS,
  ...V8_WATER_SPLASH_LG_IDS,
  ...V8_WATER_RIPPLE_IDS,
  ...V8_BOW_WAKE_IDS,
  V8_PICKUP_BACK_ID,
  ...V8_PICKUP_RING_IDS,
  ...V8_STERN_WAKE_IDS,
  ...V8_SPREAD_CENTER_IDS[1],
  ...V8_SPREAD_CENTER_IDS[2],
  ...V8_SPREAD_CENTER_IDS[3],
  ...V8_SPREAD_CENTER_IDS[4],
  ...V8_SPREAD_CENTER_IDS[5],
  ...V8_SPREAD_CENTER_IDS[6],
  ...V8_SPREAD_SIDE_IDS[1],
  ...V8_SPREAD_SIDE_IDS[2],
  ...V8_SPREAD_SIDE_IDS[3],
  ...V8_SPREAD_SIDE_IDS[4],
  ...V8_SPREAD_SIDE_IDS[5],
  ...V8_SPREAD_SIDE_IDS[6],
  ...V8_SPREAD_CRESCENT_LO_IDS,
  ...V8_SPREAD_CRESCENT_HI_IDS,
  ...V8_SPREAD_HOT_IDS,
  ...V8_SPREAD_FLAK_IDS,
  ...V8_SPREAD_MUZZLE_T1_IDS,
  ...V8_SPREAD_MUZZLE_T2_IDS,
  ...V8_SPREAD_MUZZLE_T3_IDS,
  ...V8_BEAM_SEEKER_SPRITE_IDS, // x1
] as const;

export type V8FxSpriteId = (typeof V8_FX_SPRITE_IDS)[number];

export const V8_FX_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(V8_FX_SPRITE_IDS);

// ─────────────────────────────────────────────────────────────────────────────
// Low-level flat-shaded pixel helpers (no noise, no dither, crisp pixel clusters)
// ─────────────────────────────────────────────────────────────────────────────

function fillEllipse(
  px: Px2x,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  hex: number,
  emissiveAlpha = 0,
): void {
  if (rx <= 0.25 || ry <= 0.25) return;
  const x0 = Math.max(0, Math.floor(cx - rx - 0.5));
  const x1 = Math.min(px.w - 1, Math.ceil(cx + rx + 0.5));
  const y0 = Math.max(0, Math.floor(cy - ry - 0.5));
  const y1 = Math.min(px.h - 1, Math.ceil(cy + ry + 0.5));
  const invRx2 = 1 / (rx * rx);
  const invRy2 = 1 / (ry * ry);
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - cy;
    const dyTerm = dy * dy * invRy2;
    if (dyTerm > 1) continue;
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      if (dx * dx * invRx2 + dyTerm <= 1) {
        px.set(x, y, hex, 255);
        if (emissiveAlpha > 0) px.setEmissive(x, y, hex, emissiveAlpha);
      }
    }
  }
}

/** Paint a tapered angled flame tongue (thick rounded base tapering to a crisp licking tip). */
function fillFlameTongue(
  px: Px2x,
  x0: number,
  y0: number,
  angle: number,
  len: number,
  baseR: number,
  hex: number,
  emissiveAlpha = 0,
): void {
  const steps = Math.max(4, Math.ceil(len * 1.4));
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = Math.max(0.65, baseR * Math.pow(1 - t * 0.84, 0.78));
    fillEllipse(px, x0 + dx * len * t, y0 + dy * len * t, r, r, hex, emissiveAlpha);
  }
}

function eraseDisc(px: Px2x, cx: number, cy: number, r: number): void {
  if (r <= 0.3) return;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(px.w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(px.h - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      if (dx * dx + dy * dy <= r2) {
        const o = (y * px.w + x) * 4;
        px.rgba[o] = 0;
        px.rgba[o + 1] = 0;
        px.rgba[o + 2] = 0;
        px.rgba[o + 3] = 0;
      }
    }
  }
}

/**
 * Paint a hand-shaped organic puff cluster (main disc + 2-3 offset shoulder bumps)
 * so every fireball/smoke lobe looks lumpy and hand-drawn instead of a sterile circle.
 */
function fillPuff(
  px: Px2x,
  cx: number,
  cy: number,
  r: number,
  hex: number,
  angleSeed: number,
  emissiveAlpha = 0,
): void {
  if (r <= 0.4) return;
  fillEllipse(px, cx, cy, r, r, hex, emissiveAlpha);
  if (r >= 2.0) {
    const b1a = angleSeed;
    const b2a = angleSeed + 2.25;
    const b3a = angleSeed + 4.15;
    fillEllipse(px, cx + Math.cos(b1a) * (r * 0.36), cy + Math.sin(b1a) * (r * 0.36), r * 0.68, r * 0.65, hex, emissiveAlpha);
    fillEllipse(px, cx + Math.cos(b2a) * (r * 0.33), cy + Math.sin(b2a) * (r * 0.33), r * 0.62, r * 0.6, hex, emissiveAlpha);
    if (r >= 4.0) {
      fillEllipse(px, cx + Math.cos(b3a) * (r * 0.32), cy + Math.sin(b3a) * (r * 0.32), r * 0.58, r * 0.56, hex, emissiveAlpha);
    }
  }
}

/** Add a crisp 1 px selective silhouette edge around opaque pixels (shadow side darker, lit side warmer). */
function applySelectiveRim(px: Px2x, shadowHex: number, litHex: number, skipTopRows = 0, skipBottomRows = 0): void {
  const w = px.w;
  const h = px.h;
  const alphaSnap = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alphaSnap[i] = px.rgba[i * 4 + 3] ?? 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (alphaSnap[idx] === 0) continue;
      const nUp = y > 0 && alphaSnap[(y - 1) * w + x]! > 0;
      const nDn = y + 1 < h && alphaSnap[(y + 1) * w + x]! > 0;
      const nLt = x > 0 && alphaSnap[y * w + (x - 1)]! > 0;
      const nRt = x + 1 < w && alphaSnap[y * w + (x + 1)]! > 0;
      if (nUp && nDn && nLt && nRt) continue;
      if (skipTopRows > 0 && y < skipTopRows && !nUp && nLt && nRt) continue;
      if (skipBottomRows > 0 && y >= h - skipBottomRows && !nDn && nLt && nRt) continue;
      const isShadowEdge = !nDn || !nRt;
      px.set(x, y, isShadowEdge ? shadowHex : litHex, 255);
    }
  }
}

/** Remove isolated 1 px orphan pixels (0 cardinal opaque neighbours) for crisp clusters. */
function pruneOrphans(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const snap = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) snap[i] = px.rgba[i * 4 + 3] ?? 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (snap[idx] === 0) continue;
      let n = 0;
      if (x > 0 && snap[idx - 1]! > 0) n++;
      if (x + 1 < w && snap[idx + 1]! > 0) n++;
      if (y > 0 && snap[idx - w]! > 0) n++;
      if (y + 1 < h && snap[idx + w]! > 0) n++;
      if (n === 0) {
        const o = idx * 4;
        px.rgba[o] = 0;
        px.rgba[o + 1] = 0;
        px.rgba[o + 2] = 0;
        px.rgba[o + 3] = 0;
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. 1989 Fire Shark Flamethrower (`wpn_flamer`) — 1× Solid Scalloped Ribbons
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Paint one of 8 scrolling 1× flamethrower body frames (`12/14/17/20 × 44` logical px).
 *
 * Pass 3 craft upgrades:
 *  - Smooth rounded flame-bulb end taper over top/bottom 5 px (so rotated curved sweeping flanks
 *    NEVER show flat rectangular corners!), while keeping the golden-yellow/cream spine running
 *    seamlessly into the overlap zone with ZERO dark horizontal cap lines!
 *  - Deeper, chunkier Fire Shark billowing scallops (`0.72..1.0`) along both edges for lively
 *    roaring fire texture even on long straight vertical columns!
 */
function paintV8FlamerRibbon1x(px: Px2x, frame: number, widthClass: 0 | 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const maxHalfW = w * 0.5 - 0.35;
  const phase = (frame / 8) * Math.PI * 2; // scrolls upward (-y) as frame advances 0..7
  const cycles = 2.0; // 2 full billowing scallop periods per 44 px segment
  const isSideThin = widthClass === 0;

  const leftEdge = new Float32Array(h);
  const rightEdge = new Float32Array(h);
  const spineX = new Float32Array(h);
  const knotStrength = new Float32Array(h);

  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h; // 0 = leading top, 1 = trailing bottom
    // Smooth elliptical end rounding over outermost 5 px so curved tangent-stitched flanks melt cleanly
    // p1 R3: taper `thin` side ribbons slightly more at their ends so roots & tips never look squared off
    let endEnv = 1.0;
    if (t < 0.12) {
      const u = t / 0.12;
      endEnv = (isSideThin ? 0.36 : 0.52) + (isSideThin ? 0.64 : 0.48) * Math.sqrt(Math.max(0, 2 * u - u * u));
    } else if (t > 0.88) {
      const u = (1 - t) / 0.12;
      endEnv = (isSideThin ? 0.36 : 0.52) + (isSideThin ? 0.64 : 0.48) * Math.sqrt(Math.max(0, 2 * u - u * u));
    }

    const theta = t * Math.PI * 2 * cycles + phase;
    // Chunky, organic Fire Shark billowing scallops along left & right edges
    const lobeL = 0.74 + 0.18 * Math.sin(theta) + 0.08 * Math.sin(theta * 2 + 0.85);
    const lobeR = 0.74 + 0.18 * Math.sin(theta + 1.45) + 0.08 * Math.sin(theta * 2 - 0.75);
    const sway = Math.sin(theta * 0.5 + 0.3) * (w * 0.045);

    const hwL = Math.max(1.5, maxHalfW * endEnv * Math.min(1.0, lobeL));
    const hwR = Math.max(1.5, maxHalfW * endEnv * Math.min(1.0, lobeR));
    const midX = cx + sway;
    leftEdge[y] = midX - hwL;
    rightEdge[y] = midX + hwR;
    spineX[y] = midX + (hwR - hwL) * 0.16;
    const knotWave = 0.5 + 0.5 * Math.sin(theta + 0.65);
    knotStrength[y] = 0.35 + 0.65 * knotWave;
  }

  // Paint solid layered fire bands row by row (outermost -> innermost, ZERO alpha holes):
  // strong dark-red crust -> scarlet -> orange -> solar yellow -> crisp white-hot core.
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const l = leftEdge[y]!;
    const r = rightEdge[y]!;
    const sx = spineX[y]!;
    const knot = knotStrength[y]!;

    for (let x = 0; x < w; x++) {
      const xc = x + 0.5;
      if (xc < l || xc > r) continue;
      mask[y * w + x] = 1;

      const distSide = xc < sx ? (sx - xc) / Math.max(1, sx - l) : (xc - sx) / Math.max(1, r - sx);
      const lightBias = xc < sx ? -0.04 : 0.05;
      const u = Math.max(0, Math.min(1, distSide + lightBias));

      const hotBoost = (isSideThin ? -0.04 : 0.04 * widthClass) + 0.14 * knot;

      let col: number;
      if (u > 0.78) {
        col = FLAME_DEEP;
      } else if (u > 0.6) {
        col = FLAME_RED;
      } else if (u > 0.43 - hotBoost * 0.16) {
        col = FLAME_VERMILION;
      } else if (u > 0.28 - hotBoost * 0.18) {
        col = FLAME_ORANGE;
      } else if (u > 0.16 - hotBoost * 0.14) {
        col = FLAME_YELLOW;
      } else if (u > 0.08) {
        col = FLAME_CREAM;
      } else {
        col = !isSideThin || knot > 0.48 ? FLAME_WHITE : FLAME_CREAM;
      }

      px.set(x, y, col, 255);
      if (col === FLAME_WHITE) {
        px.setEmissive(x, y, FLAME_WHITE, isSideThin ? 165 : 230);
      } else if (col === FLAME_CREAM) {
        px.setEmissive(x, y, FLAME_CREAM, isSideThin ? 110 : 160);
      } else if (col === FLAME_YELLOW) {
        px.setEmissive(x, y, FLAME_YELLOW, isSideThin ? 45 : 75);
      }
    }
  }

  // Elongated flame-shaped white-hot core streaks pulsing smoothly up the ribbon spine
  for (let k = -1; k <= 3; k++) {
    const tPeak = (Math.PI * 0.5 - 0.65 - phase + Math.PI * 2 * k) / (Math.PI * 2 * cycles);
    if (tPeak < 0.05 || tPeak > 0.95) continue;
    const py = tPeak * h;
    const row = Math.max(0, Math.min(h - 1, Math.floor(py)));
    const sx = spineX[row]!;
    const rx = Math.max(0.85, (w - 4) * (isSideThin ? 0.11 : 0.13 + widthClass * 0.01));
    const ry = 4.4 + widthClass * 0.35;
    fillEllipse(px, sx, py, rx + 0.55, ry + 0.9, FLAME_YELLOW, isSideThin ? 45 : 80);
    fillEllipse(px, sx, py, rx + 0.05, ry * 0.76, FLAME_CREAM, isSideThin ? 110 : 165);
    fillEllipse(px, sx, py - 0.3, Math.max(0.65, rx * 0.6), ry * 0.5, FLAME_WHITE, isSideThin ? 170 : 235);
  }

  // Crisp dark-red rim (`FLAME_RIM` = #520b05) on BOTH scalloped edges (zero horizontal seam lines!)
  // so the flame pops over bright desert sand and snow, and magenta bullets read cleanly against it.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (mask[idx] === 0) continue;
      const nLt = x > 0 && mask[idx - 1]! > 0;
      const nRt = x + 1 < w && mask[idx + 1]! > 0;
      if (nLt && nRt) continue;
      if (y <= 1 || y >= h - 2) {
        px.set(x, y, FLAME_DEEP, 255);
        px.setEmissive(x, y, 0);
        continue;
      }
      px.set(x, y, FLAME_RIM, 255);
      px.setEmissive(x, y, 0);
    }
  }
}

/**
 * Paint one of 4 asymmetric boiling fireball crown frames (`lo` 22×22, `hi` 28×28, `super` 32×32).
 * Forward-surging roaring flame head (zero flower symmetry, zero alpha holes, 4-frame churning boil).
 */
function paintV8FlamerCrown1x(px: Px2x, frame: number, variant: 'lo' | 'hi' | 'super'): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const cy = h * 0.54;
  const isSuper = variant === 'super';
  const baseR = w * (isSuper ? 0.24 : 0.23);
  const ph = (frame / 4) * Math.PI * 2;

  const lobes: readonly { x: number; y: number; r: number; seed: number; hot: number }[] = [
    { x: cx - w * 0.14, y: cy + h * 0.22, r: baseR * 0.88, seed: 0.4 + ph, hot: 0.7 },
    { x: cx + w * 0.15, y: cy + h * 0.2, r: baseR * 0.84, seed: 2.8 + ph, hot: 0.65 },
    { x: cx - w * 0.24, y: cy + h * 0.02 + Math.sin(ph) * 1.4, r: baseR * (0.94 + 0.12 * Math.cos(ph)), seed: 1.5 + ph * 0.7, hot: 0.82 },
    { x: cx + w * 0.23, y: cy - h * 0.04 - Math.sin(ph) * 1.4, r: baseR * (0.94 - 0.12 * Math.cos(ph)), seed: 4.1 + ph * 0.7, hot: 0.8 },
    { x: cx - w * 0.09 + Math.cos(ph) * 1.3, y: cy - h * 0.23, r: baseR * (1.02 + 0.1 * Math.sin(ph)), seed: 0.8 + ph * 0.8, hot: 0.94 },
    { x: cx + w * 0.12 + Math.sin(ph) * 1.1, y: cy - h * 0.18, r: baseR * (0.86 - 0.08 * Math.sin(ph)), seed: 3.3 + ph * 0.8, hot: 0.88 },
    { x: cx, y: cy + h * 0.02, r: baseR * 1.18, seed: 2.1, hot: 1.0 },
  ];

  for (const lb of lobes) fillPuff(px, lb.x, lb.y, lb.r, FLAME_RED, lb.seed);
  fillFlameTongue(px, cx - w * 0.12, cy - h * 0.24, -Math.PI * 0.58 + Math.sin(ph) * 0.18, h * 0.2, baseR * 0.42, FLAME_RED);
  fillFlameTongue(px, cx + w * 0.16, cy - h * 0.18, -Math.PI * 0.36 - Math.cos(ph) * 0.18, h * 0.18, baseR * 0.38, FLAME_RED);

  for (const lb of lobes) {
    const tx = (cx - lb.x) * 0.16 - 0.3;
    const ty = (cy - lb.y) * 0.16 - 0.3;
    fillPuff(px, lb.x + tx, lb.y + ty, lb.r * 0.82, FLAME_VERMILION, lb.seed + 0.35);
  }
  for (const lb of lobes) {
    const tx = (cx - lb.x) * 0.28 - 0.4;
    const ty = (cy - lb.y) * 0.28 - 0.4;
    fillPuff(px, lb.x + tx, lb.y + ty, lb.r * 0.64 * lb.hot, FLAME_ORANGE, lb.seed + 0.7);
  }
  for (const lb of lobes) {
    const tx = (cx - lb.x) * 0.4 - 0.35;
    const ty = (cy - lb.y) * 0.4 - 0.35;
    fillEllipse(px, lb.x + tx, lb.y + ty, lb.r * 0.45 * lb.hot, lb.r * 0.43 * lb.hot, FLAME_YELLOW, 90);
  }

  fillPuff(px, cx + Math.sin(ph) * 0.7, cy - h * 0.01, baseR * (isSuper ? 0.68 : 0.56), FLAME_CREAM, ph, 170);
  fillEllipse(px, cx + Math.sin(ph) * 0.5, cy - h * 0.03, baseR * (isSuper ? 0.42 : 0.32), baseR * (isSuper ? 0.46 : 0.36), FLAME_WHITE, 240);

  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP, 0, 2);
  pruneOrphans(px);
}

/**
 * Paint one of 3 compact aircraft nozzle flare frames (`t1` 8×6, `t2` 10×6, `t3` 12×6, anchor `[0.5, 1]`).
 * Capped to <= 6 px tall so the red biplane hull and nose stay 100% readable at every weapon tier.
 */
function paintV8FlamerMuzzle1x(px: Px2x, frame: number, tier: 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const baseY = h - 0.8;
  const ph = (frame / 3) * Math.PI * 2;
  const pulse = 0.88 + 0.14 * Math.sin(ph);

  const tongueCount = tier === 1 ? 1 : 3;
  for (let i = 0; i < tongueCount; i++) {
    const frac = tongueCount === 1 ? 0 : i - 1;
    const tx = cx + frac * (w * 0.24);
    const len = h * (frac === 0 ? 0.78 : 0.56) * pulse;
    const ang = -Math.PI * 0.5 + frac * 0.32 + Math.sin(ph + i * 2.1) * 0.1;
    fillFlameTongue(px, tx, baseY - 0.6, ang, len, frac === 0 ? 1.6 : 1.15, FLAME_RED);
    fillFlameTongue(px, tx, baseY - 0.6, ang, len * 0.72, frac === 0 ? 1.1 : 0.85, FLAME_ORANGE);
  }
  fillEllipse(px, cx, baseY - 1.2, w * 0.34 * pulse, h * 0.3 * pulse, FLAME_ORANGE);
  fillEllipse(px, cx, baseY - 1.4, w * 0.23 * pulse, h * 0.26 * pulse, FLAME_YELLOW, 95);
  fillEllipse(px, cx, baseY - 1.2, Math.max(1.0, w * 0.14 * pulse), Math.max(0.9, h * 0.18 * pulse), FLAME_CREAM, 175);
  px.set(Math.floor(cx - 0.5), Math.max(1, Math.floor(baseY - 1.5)), FLAME_WHITE, 255);
  px.setEmissive(Math.floor(cx - 0.5), Math.max(1, Math.floor(baseY - 1.5)), FLAME_WHITE, 235);

  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
  pruneOrphans(px);
}

/** Paint one of 3 compact wingtip ignition spark-bulbs (`6×6`, anchor `[0.5, 0.5]`), clear of the wings. */
function paintV8FlamerBulb1x(px: Px2x, frame: number): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  const r = [2.3, 2.6, 2.1][frame]!;
  fillEllipse(px, cx, cy, r, r, FLAME_RED);
  fillEllipse(px, cx - 0.2, cy - 0.2, r * 0.72, r * 0.72, FLAME_ORANGE);
  fillEllipse(px, cx - 0.2, cy - 0.2, r * 0.48, r * 0.48, FLAME_YELLOW, 110);
  px.set(Math.floor(cx - 0.5), Math.floor(cy - 0.5), FLAME_WHITE, 255);
  px.setEmissive(Math.floor(cx - 0.5), Math.floor(cy - 0.5), FLAME_WHITE, 220);
  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
  pruneOrphans(px);
}

// ─────────────────────────────────────────────────────────────────────────────
// x2 BEGIN: HG-9 Torch Bulwark (`wpn_flame`) napalm gouts + Overhaul variants (wave4 x2)
// ─────────────────────────────────────────────────────────────────────────────
// Torch palette (D10 white-hot gold/orange, golder than the Flamer ribbon): dark crimson edge -> orange body
// -> gold -> cream -> white-hot core. All tones from the audited `WEAPON.flame` / `WEAPON.backdraft` ramps.
const TCH_RIM = WEAPON.flame.deep; // 0x520b05 dark crimson shadow-side edge
const TCH_DEEP = FM.deep; // 0x9e240e dark crimson body shade / lit-side edge
const TCH_RED = WEAPON.flame.outer; // 0xc4280c
const TCH_VERM = WEAPON.flame.mid; // 0xf25c19
const TCH_ORANGE = WEAPON.flame.bright; // 0xff9a1f
const TCH_GOLD = WEAPON.flame.core; // 0xffe066
const TCH_CREAM = WEAPON.flame.crest; // 0xfff4c8
const TCH_WHITE = FX.flashWhite; // 0xffffff
const TCH_SEAR = WEAPON.backdraft.rim; // 0xffd652 Backdraft gold sear rim

/** True when `(x, y)` and its 4 neighbours are transparent (so a detached ember never touches the mass). */
function x2IsClear(px: Px2x, x: number, y: number): boolean {
  if (x < 1 || y < 1 || x >= px.w - 1 || y >= px.h - 1) return false;
  return px.alphaAt(x, y) === 0 && px.alphaAt(x - 1, y) === 0 && px.alphaAt(x + 1, y) === 0 && px.alphaAt(x, y - 1) === 0 && px.alphaAt(x, y + 1) === 0;
}

/** 2-px vertical burning ember (hot top, cooler bottom) shed beside a dying gout. */
function x2Ember(px: Px2x, x: number, y: number, hot: number, cool: number): void {
  if (!x2IsClear(px, x, y) || !x2IsClear(px, x, y + 1)) return;
  px.set(x, y, hot, 255);
  px.setEmissive(x, y, hot, 90);
  px.set(x, y + 1, cool, 255);
}

/** Fill any enclosed transparent pixel (unreachable from the border) with `hex`, so spread billows never leave alpha holes. */
function x2FillHoles(px: Px2x, hex: number): void {
  const w = px.w;
  const h = px.h;
  const seen = new Uint8Array(w * h);
  const q: number[] = [];
  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    if (seen[i] || px.alphaAt(x, y) > 0) return;
    seen[i] = 1;
    q.push(i);
  };
  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }
  for (let k = 0; k < q.length; k++) {
    const x = q[k]! % w;
    const y = (q[k]! / w) | 0;
    push(x - 1, y);
    push(x + 1, y);
    push(x, y - 1);
    push(x, y + 1);
  }
  for (let i = 0; i < w * h; i++) if (!seen[i] && px.alphaAt(i % w, (i / w) | 0) === 0) px.set(i % w, (i / w) | 0, hex, 255);
}

/**
 * p1 (Round 2): One of 6 directional teardrop / swept-crescent flame gouts (`12×16` / `15×19` / `18×22` / `21×25`).
 * NEVER circular, NEVER bullet-sized, NEVER white-mushroom-capped:
 *  - Tight, razor-bright curved leading crescent arc (white-hot / cream / solar gold rim right at the front edge)
 *  - Rich blazing orange / vermilion / crimson flame body sweeping back into swept crescent shoulders
 *  - Dramatic tapering pointed trailing flame tail with organic lick asymmetry
 *  - Crisp `#520b05` dark-red rim on shadow/tail sides (`backdraft` adds forward cutter horns & gold sear rim).
 */
function paintX2TorchGout1x(px: Px2x, frame: number, cls: number, backdraft = false): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const widthScale = [0.54, 0.74, 0.9, 0.98, 1.0, 0.94][frame]!;
  const yTop = h * [0.13, 0.08, 0.05, 0.04, 0.04, 0.06][frame]!;
  const yBot = h * [0.87, 0.92, 0.95, 0.96, 0.96, 0.95][frame]!;
  const heat = [1.0, 1.0, 0.94, 0.85, 0.72, 0.56][frame]!;
  const ph = frame * 1.15 + cls * 0.8;
  const maxHW = (w * 0.5 - 0.5) * widthScale;
  const spanY = Math.max(4, yBot - yTop);

  // Crescent bow curvature: outer flanks sweep backward so the leading edge forms a sleek flame-wave arc!
  const bowSweep = frame === 0 ? 0.16 : [0.16, 0.24, 0.3, 0.34, 0.36, 0.34][frame]!;

  for (let y = 0; y < h; y++) {
    const yc = y + 0.5;
    if (yc < yTop || yc > yBot) continue;
    const u = (yc - yTop) / spanY; // 0 = apex of leading crescent, 1 = tip of pointed trailing tail

    // Teardrop-crescent width envelope
    let env: number;
    if (u < 0.24) {
      env = Math.pow(Math.max(0.06, u / 0.24), 0.48);
    } else if (u < 0.42) {
      const s = (u - 0.24) / 0.18;
      env = 1.0 - 0.06 * s + 0.04 * Math.sin(ph + u * 9);
    } else {
      // p1 R3: smooth organic flame-point taper (power 1.25 -> crisp 2 px -> 1 px tip with zero thin stem)
      const s = (u - 0.42) / 0.58;
      const lick = 0.06 * Math.sin(ph + s * 11) * (1 - s);
      env = Math.max(0.05, 0.94 * Math.pow(Math.max(0, 1 - s), 1.25) + lick);
    }

    const hw = Math.max(0.55, maxHW * Math.min(1.02, env));
    const tailSway = u > 0.46 ? Math.sin(ph + u * 8.5) * (0.48 + cls * 0.16) * ((u - 0.46) / 0.54) : 0;

    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx - tailSway;
      const adx = Math.abs(dx);
      if (adx > hw) continue;

      const nx = adx / Math.max(0.8, hw);
      // Curved leading crescent edge: outer shoulders sit slightly behind the apex (`yArc = u - bowSweep * nx^2`)
      const yArc = u - bowSweep * nx * nx;
      if (yArc < -0.02) continue;

      // Carve subtle concave crescent underside behind the outer shoulders (`u` in 0.36..0.64, outer flanks)
      // so the gout reads as a swept crescent crest feeding into a sharp central pointed tail!
      if (frame >= 1 && !backdraft && u > 0.36 && u < 0.64 && nx > 0.56) {
        const notch = Math.sin(((u - 0.36) / 0.28) * Math.PI) * (frame >= 2 ? 0.36 : 0.22);
        if (nx > 1 - notch && yArc > 0.22) continue;
      }

      // Tight razor-bright leading edge (first ~14% of axial depth) -> rich gold -> orange -> vermilion -> crimson tail
      const leadDepth = Math.max(0, yArc);
      const lightShift = dx > 0 ? 0.07 : -0.05;
      const cool = leadDepth * (1.58 - 0.22 * heat) + nx * 0.24 + lightShift;

      let col: number;
      let em = 0;
      let emCol = 0;
      if (heat > 0.75 && leadDepth < 0.13 && nx < 0.72) {
        col = TCH_WHITE;
        em = 235;
        emCol = TCH_WHITE;
      } else if (heat > 0.68 && leadDepth < 0.22 && nx < 0.88) {
        col = TCH_CREAM;
        em = 155;
        emCol = TCH_CREAM;
      } else if (cool < 0.36 * heat + 0.08) {
        col = TCH_GOLD;
        em = 85;
        emCol = TCH_GOLD;
      } else if (cool < 0.58) {
        col = TCH_ORANGE;
      } else if (cool < 0.82) {
        col = TCH_VERM;
      } else if (cool < 1.08) {
        col = TCH_RED;
      } else {
        col = TCH_DEEP;
      }

      px.set(x, y, col, 255);
      if (em > 0) px.setEmissive(x, y, emCol, em);
    }
  }

  // Swept crescent wing tips (frames 1..5) and Backdraft twin forward cutter horns
  if (frame >= 1) {
    const shY = yTop + spanY * 0.36;
    const shW = maxHW * 0.82;
    const tipLen = 2.6 + cls * 0.6 + (backdraft ? 1.5 : 0);
    const tipR = 1.15 + cls * 0.2;
    const angL = backdraft ? -Math.PI * 0.72 : Math.PI * 0.62;
    const angR = backdraft ? -Math.PI * 0.28 : Math.PI * 0.38;
    fillFlameTongue(px, cx - shW, shY, angL, tipLen, tipR, TCH_ORANGE);
    fillFlameTongue(px, cx + shW, shY, angR, tipLen, tipR, TCH_VERM);
    if (backdraft) {
      fillFlameTongue(px, cx - shW * 0.9, shY - 0.5, angL, tipLen * 0.65, tipR * 0.6, TCH_GOLD, 95);
      fillFlameTongue(px, cx + shW * 0.9, shY - 0.5, angR, tipLen * 0.65, tipR * 0.6, TCH_GOLD, 95);
    }
  }

  x2FillHoles(px, TCH_DEEP);
  applySelectiveRim(px, TCH_RIM, backdraft ? TCH_SEAR : TCH_DEEP);
  pruneOrphans(px);

  // Brief trailing embers shed beside the cooling pointed tail (never circular, never touching mass)
  if (frame >= 4) {
    const hot = frame === 5 ? TCH_ORANGE : TCH_GOLD;
    const cool = frame === 5 ? TCH_DEEP : TCH_RED;
    const ex1 = Math.max(1, Math.min(w - 2, Math.round(cx - maxHW * 0.78)));
    const ex2 = Math.max(1, Math.min(w - 2, Math.round(cx + maxHW * 0.78)));
    const ey = Math.max(2, Math.min(h - 3, Math.round(yTop + spanY * 0.74)));
    x2Ember(px, ex1, ey, hot, cool);
    if (frame === 5) x2Ember(px, ex2, Math.min(h - 3, ey + 2), hot, cool);
  }
}

/** 3-frame focused Jet Lance gout (`8×18`): needle nose, white-hot spine, scalloped licking tail. */
function paintX2TorchLance1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const ph = frame * 2.1;
  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    let env: number;
    if (t < 0.2) env = Math.sqrt(t / 0.2);
    else if (t < 0.55) env = 1;
    else env = Math.max(0.28, 1 - ((t - 0.55) / 0.45) * 0.72 + 0.12 * Math.sin(t * 14 + ph));
    const hw = Math.max(0.7, (w * 0.5 - 0.3) * Math.min(1, env));
    const sway = t > 0.5 ? Math.sin(t * 9 + ph) * 0.5 : 0;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx - sway;
      if (Math.abs(dx) > hw) continue;
      const u = Math.abs(dx) / hw + (dx > 0 ? 0.12 : -0.08) + Math.max(0, t - 0.5) * 0.9;
      const col = u > 0.86 ? TCH_RED : u > 0.66 ? TCH_VERM : u > 0.46 ? TCH_ORANGE : u > 0.26 ? TCH_GOLD : t < 0.62 ? TCH_CREAM : TCH_GOLD;
      px.set(x, y, col, 255);
      if (col === TCH_CREAM) px.setEmissive(x, y, TCH_CREAM, 170);
      else if (col === TCH_GOLD) px.setEmissive(x, y, TCH_GOLD, 70);
    }
  }
  for (let y = 2; y < Math.floor(h * (0.42 + 0.04 * frame)); y++) {
    const x = Math.floor(cx - 0.5);
    if (px.alphaAt(x, y) > 0) {
      px.set(x, y, TCH_WHITE, 255);
      px.setEmissive(x, y, TCH_WHITE, 235);
    }
  }
  applySelectiveRim(px, TCH_RIM, TCH_DEEP);
  pruneOrphans(px);
}

/** 4-frame Plasma Bolt orb (`13×13`): pulsing white-hot sphere in a dark crimson casing with 4 churning flare spikes. */
function paintX2TorchOrb1x(px: Px2x, frame: number): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  const pulse = [1.0, 0.93, 0.86, 0.93][frame]!;
  const R = 4.3;
  const rot = frame * (Math.PI / 8);
  for (let k = 0; k < 4; k++) {
    const a = rot + k * (Math.PI / 2) + Math.PI / 4;
    fillFlameTongue(px, cx + Math.cos(a) * R * 0.6, cy + Math.sin(a) * R * 0.6, a, 2.4, 1.3, TCH_RED);
  }
  fillEllipse(px, cx, cy, R, R, TCH_RED);
  fillEllipse(px, cx + 0.6, cy + 0.6, R * 0.86, R * 0.86, TCH_DEEP);
  fillEllipse(px, cx - 0.4, cy - 0.4, R * 0.8, R * 0.8, TCH_ORANGE);
  fillEllipse(px, cx - 0.6, cy - 0.6, R * 0.62 * pulse, R * 0.62 * pulse, TCH_GOLD, 90);
  fillEllipse(px, cx - 0.7, cy - 0.7, R * 0.44 * pulse, R * 0.44 * pulse, TCH_CREAM, 180);
  fillEllipse(px, cx - 0.9, cy - 0.9, Math.max(0.9, R * 0.24 * pulse), Math.max(0.9, R * 0.24 * pulse), TCH_WHITE, 245);
  applySelectiveRim(px, TCH_RIM, TCH_DEEP);
  pruneOrphans(px);
}

interface X2EmberPalette {
  readonly rim: number;
  readonly deep: number;
  readonly red: number;
  readonly verm: number;
  readonly gold: number;
  readonly white: number;
}
const X2_TORCH_EMBER: X2EmberPalette = { rim: TCH_RIM, deep: TCH_DEEP, red: TCH_RED, verm: TCH_VERM, gold: TCH_GOLD, white: TCH_WHITE };
const X2_FLAMER_EMBER: X2EmberPalette = { rim: FLAME_RIM, deep: FLAME_DEEP, red: FLAME_RED, verm: FLAME_VERMILION, gold: FLAME_YELLOW, white: FLAME_WHITE };

/** 3-frame ember dart (`5×9`, nose up, rotated along velocity): hot head + flickering licking tail. */
function paintX2EmberDart1x(px: Px2x, frame: number, pal: X2EmberPalette): void {
  const cx = px.w * 0.5;
  const tail = [4.2, 5.0, 3.6][frame]!;
  fillFlameTongue(px, cx, 3.2, Math.PI * 0.5 + (frame - 1) * 0.12, tail, 1.6, pal.red);
  fillEllipse(px, cx, 2.6, 2.1, 2.3, pal.red);
  fillFlameTongue(px, cx - 0.2, 3.0, Math.PI * 0.5, tail * 0.6, 1.0, pal.verm);
  fillEllipse(px, cx - 0.3, 2.4, 1.4, 1.6, pal.gold, 110);
  px.set(Math.floor(cx - 0.5), 2, pal.white, 255);
  px.setEmissive(Math.floor(cx - 0.5), 2, pal.white, 240);
  applySelectiveRim(px, pal.rim, pal.deep);
  pruneOrphans(px);
}

/** 3-frame nozzle blast (`t1` 12×8, `t2` 14×9, `t3` 16×10, anchor `[0.5, 1]`): a stubby triple-puff eruption, not a jet. */
function paintX2TorchMuzzle1x(px: Px2x, frame: number, tier: 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const baseY = h - 1.6;
  const k = [0.86, 1.0, 0.8][frame]!;
  const side = w * (0.26 + 0.03 * tier) * (frame === 2 ? 1.12 : 1);
  const puffs = [
    { x: cx, y: baseY - h * 0.34 * k, r: h * 0.42 * k },
    { x: cx - side, y: baseY - h * 0.2 * k, r: h * 0.3 * k },
    { x: cx + side, y: baseY - h * 0.22 * k, r: h * 0.3 * k },
  ];
  for (const p of puffs) fillPuff(px, p.x, p.y, p.r, TCH_RED, frame + p.x);
  for (const p of puffs) fillPuff(px, p.x - 0.4, p.y - 0.4, p.r * 0.76, TCH_ORANGE, frame + p.x + 1);
  for (const p of puffs) fillEllipse(px, p.x - 0.5, p.y - 0.5, p.r * 0.5, p.r * 0.5, TCH_GOLD, 110);
  fillEllipse(px, cx - 0.3, baseY - h * 0.3 * k, h * 0.24 * k, h * 0.22 * k, TCH_CREAM, 190);
  fillEllipse(px, cx - 0.3, baseY - h * 0.28 * k, Math.max(0.9, h * 0.13 * k), Math.max(0.8, h * 0.12 * k), TCH_WHITE, 245);
  applySelectiveRim(px, TCH_RIM, TCH_DEEP);
  pruneOrphans(px);
}

/** Opaque range-wall napalm scorch decal (`14×10`, L1): crater-style soot splash, rust lip, charred pit, 2–3 glowing cinders. */
function paintX2TorchScorch1x(px: Px2x, variant: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const seed = 1.3 + variant * 2.17;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - cx) / (w * 0.47);
      const dy = (y + 0.5 - cy) / (h * 0.46);
      const a = Math.atan2(dy, dx);
      const jag = 1 + 0.12 * Math.sin(a * 5 + seed) + 0.08 * Math.cos(a * 9 - seed);
      if (dx * dx + dy * dy <= jag * jag * 0.92) px.set(x, y, CRATER_SOOT, 255);
    }
  }
  fillEllipse(px, cx + 0.6, cy + 0.5, w * 0.3, h * 0.28, CRATER_EMBER);
  fillEllipse(px, cx - 0.4, cy - 0.3, w * 0.22, h * 0.22, CRATER_PIT);
  const glints: readonly (readonly [number, number])[] = [
    [cx + 2.2 + (variant % 2), cy + 1.4],
    [cx - 3.0, cy + 1.0 - (variant % 2)],
    [cx + 0.4 - variant, cy - 2.0],
  ];
  for (let i = 0; i < 2 + (variant === 1 ? 1 : 0); i++) {
    const [gx, gy] = glints[i]!;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    if (px.alphaAt(ix, iy) === 0) continue;
    px.set(ix, iy, i === 0 ? TCH_ORANGE : TCH_RED, 255);
  }
}

/**
 * 4-frame Anchored Slag pool (`40×40` / `48×48`, L5, drawn at <= 40% alpha): a flat, jagged crater-style puddle —
 * charred soot crust, rust lip, molten lava pools that bubble between frames, and short flames licking straight up
 * (never radial spikes: it must not read as a mine or an enemy bullet).
 */
function paintX2TorchSlag1x(px: Px2x, frame: number): void {
  const w = px.w;
  const cx = w * 0.5;
  const cy = w * 0.52;
  const R = w * 0.44;
  const ph = (frame / 4) * Math.PI * 2;
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const dy = (y + 0.5 - cy) * 1.12;
      const a = Math.atan2(dy, dx);
      const jag = 1 + 0.1 * Math.sin(a * 5 + 0.8) + 0.06 * Math.cos(a * 9 - 1.3);
      if (dx * dx + dy * dy <= (R * jag) ** 2) px.set(x, y, CRATER_SOOT, 255);
    }
  }
  fillPuff(px, cx + R * 0.06, cy + R * 0.08, R * 0.74, CRATER_EMBER, 1.1);
  // Molten lava pools (bubbling: each pool breathes on its own phase)
  const pools: readonly (readonly [number, number, number])[] = [
    [-0.18, -0.12, 0.42],
    [0.26, 0.04, 0.32],
    [-0.04, 0.3, 0.3],
    [0.12, -0.34, 0.22],
  ];
  pools.forEach(([px0, py0, pr], i) => {
    const b = 1 + 0.1 * Math.sin(ph + i * 1.7);
    const x0 = cx + px0 * R;
    const y0 = cy + py0 * R;
    fillPuff(px, x0, y0, pr * R * b, TCH_DEEP, i + 0.5);
    fillPuff(px, x0 - 0.5, y0 - 0.5, pr * R * 0.78 * b, TCH_RED, i + 1.2);
    fillEllipse(px, x0 - 1, y0 - 1, pr * R * 0.5 * b, pr * R * 0.44 * b, TCH_ORANGE, 60);
    if (i === 0) fillEllipse(px, x0 - 1.5, y0 - 1.5, pr * R * 0.26 * b, pr * R * 0.22 * b, TCH_GOLD, 120);
  });
  fillEllipse(px, cx - R * 0.22, cy - R * 0.17, R * 0.07, R * 0.06, TCH_WHITE, 220);
  // Short flames licking straight up from the lava
  const flames: readonly (readonly [number, number])[] = [
    [-0.3, -0.18],
    [0.22, -0.02],
    [-0.06, 0.24],
  ];
  flames.forEach(([fx0, fy0], i) => {
    const len = R * (0.26 + 0.1 * Math.sin(ph * 2 + i * 2.1));
    const sway = 0.18 * Math.sin(ph + i);
    fillFlameTongue(px, cx + fx0 * R, cy + fy0 * R, -Math.PI * 0.5 + sway, len, R * 0.09, TCH_VERM);
    fillFlameTongue(px, cx + fx0 * R - 0.3, cy + fy0 * R, -Math.PI * 0.5 + sway, len * 0.6, R * 0.05, TCH_GOLD, 80);
  });
  applySelectiveRim(px, TCH_RIM, CRATER_EMBER);
  pruneOrphans(px);
}

/** 4-frame Solar Flare anchor (`52×52`, L5, drawn at <= 40% alpha): white-gold sun disc with 8 rotating flare rays. */
function paintX2FlamerSolar1x(px: Px2x, frame: number): void {
  const w = px.w;
  const cx = w * 0.5;
  const cy = w * 0.5;
  const rot = frame * (Math.PI / 16);
  for (let k = 0; k < 8; k++) {
    const a = rot + k * (Math.PI / 4);
    const len = w * (k % 2 === 0 ? 0.3 : 0.22);
    fillFlameTongue(px, cx + Math.cos(a) * 7, cy + Math.sin(a) * 7, a, len, 3.0, FLAME_RED);
    fillFlameTongue(px, cx + Math.cos(a) * 7, cy + Math.sin(a) * 7, a, len * 0.7, 1.8, FLAME_ORANGE);
  }
  fillEllipse(px, cx, cy, 10, 10, FLAME_RED);
  fillEllipse(px, cx - 0.6, cy - 0.6, 8.4, 8.4, FLAME_ORANGE);
  fillEllipse(px, cx - 1, cy - 1, 6.4, 6.4, FLAME_YELLOW, 100);
  fillEllipse(px, cx - 1.2, cy - 1.2, 4.2, 4.2, FLAME_CREAM, 180);
  fillEllipse(px, cx - 1.4, cy - 1.4, 2.2, 2.2, FLAME_WHITE, 240);
  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
  pruneOrphans(px);
}

/** Spread fused shell: the compact aqua bolt with a dark fuse band and a blinking white fuse spark. */
function paintX2SpreadFuse1x(px: Px2x, frame: number, isSide: boolean): void {
  paintV8SpreadBolt1x(px, frame, false, isSide);
  const w = px.w;
  const y0 = Math.floor(px.h * 0.5);
  for (let x = 0; x < w; x++) {
    if (px.alphaAt(x, y0) > 0) {
      px.set(x, y0, OUTLINE_DARK, 255);
      px.setEmissive(x, y0, 0, 0);
    }
    if (px.alphaAt(x, y0 + 1) > 0) px.set(x, y0 + 1, SPREAD_DEEP, 255);
  }
  const sx = Math.floor(w * 0.5 - 0.5);
  if (px.alphaAt(sx, y0) > 0) {
    px.set(sx, y0, frame === 2 ? SPREAD_HOT : SPREAD_WHITE, 255);
    px.setEmissive(sx, y0, SPREAD_WHITE, frame === 2 ? 60 : 200);
  }
}

/** 4-frame Blade Escort orbit blade (`9×9`): 3 swept aqua blades around a white-hot hub, stepping 30° per frame. */
function paintX2SpreadBlade1x(px: Px2x, frame: number): void {
  const c = px.w * 0.5;
  for (let k = 0; k < 3; k++) {
    const a = k * ((Math.PI * 2) / 3) + frame * (Math.PI / 6);
    fillFlameTongue(px, c, c, a, 4.0, 1.7, SPREAD_MID);
    fillFlameTongue(px, c - 0.3, c - 0.3, a - 0.18, 3.0, 1.0, SPREAD_BODY, 40);
  }
  fillEllipse(px, c, c, 1.6, 1.6, SPREAD_HOT, 70);
  px.set(Math.floor(c - 0.5), Math.floor(c - 0.5), SPREAD_WHITE, 255);
  px.setEmissive(Math.floor(c - 0.5), Math.floor(c - 0.5), SPREAD_WHITE, 220);
  applySelectiveRim(px, SPREAD_RIM, SPREAD_DEEP);
  pruneOrphans(px);
}

/** 4-frame Flak / Cluster airburst (`16×16`, L5): aqua starburst that flashes white, spreads 6 shards, then breaks up. */
function paintX2SpreadBurst1x(px: Px2x, frame: number): void {
  const c = px.w * 0.5;
  const reach = [3.2, 5.0, 6.2, 6.8][frame]!;
  const core = [3.0, 2.4, 1.4, 0][frame]!;
  for (let k = 0; k < 6; k++) {
    const a = k * (Math.PI / 3) + 0.26;
    const r0 = frame >= 2 ? reach * 0.45 : 0.5;
    fillFlameTongue(px, c + Math.cos(a) * r0, c + Math.sin(a) * r0, a, reach - r0, frame >= 2 ? 1.1 : 1.6, SPREAD_MID);
    fillFlameTongue(px, c + Math.cos(a) * r0, c + Math.sin(a) * r0, a, (reach - r0) * 0.6, 0.8, SPREAD_BODY, 40);
  }
  if (core > 0) {
    fillEllipse(px, c, c, core + 0.6, core + 0.6, SPREAD_BODY, 60);
    fillEllipse(px, c - 0.3, c - 0.3, core, core, SPREAD_HOT, 120);
    fillEllipse(px, c - 0.4, c - 0.4, Math.max(0.8, core * 0.5), Math.max(0.8, core * 0.5), SPREAD_WHITE, 220);
  }
  applySelectiveRim(px, SPREAD_RIM, SPREAD_DEEP);
  pruneOrphans(px);
}

/** Bake every x2 sprite (called from `bakeV8FxSprites1x`). */
function bakeX2V8FxSprites1x(out: Map<string, BakedSprite2x>): void {
  for (let c = 0; c < 4; c++) {
    const [gw, gh] = V8_TORCH_GOUT_DIMS[c]!;
    for (let f = 0; f < 6; f++) {
      bake1x(out, V8_TORCH_GOUT_IDS[c]![f]!, gw, gh, 'L4_PlayerFire', (px) => paintX2TorchGout1x(px, f, c, false));
      bake1x(out, V8_TORCH_BACKDRAFT_IDS[c]![f]!, gw, gh, 'L4_PlayerFire', (px) => paintX2TorchGout1x(px, f, c, true));
    }
  }
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_TORCH_LANCE_IDS[f]!, 8, 18, 'L4_PlayerFire', (px) => paintX2TorchLance1x(px, f));
    bake1x(out, V8_TORCH_CINDER_IDS[f]!, 5, 9, 'L4_PlayerFire', (px) => paintX2EmberDart1x(px, f, X2_TORCH_EMBER));
    bake1x(out, V8_FLAMER_DART_IDS[f]!, 5, 9, 'L4_PlayerFire', (px) => paintX2EmberDart1x(px, f, X2_FLAMER_EMBER));
    bake1x(out, V8_TORCH_MUZZLE_T1_IDS[f]!, 10, 6, 'L4_PlayerFire', (px) => paintX2TorchMuzzle1x(px, f, 1), 0.5, 1);
    bake1x(out, V8_TORCH_MUZZLE_T2_IDS[f]!, 12, 6, 'L4_PlayerFire', (px) => paintX2TorchMuzzle1x(px, f, 2), 0.5, 1);
    bake1x(out, V8_TORCH_MUZZLE_T3_IDS[f]!, 14, 6, 'L4_PlayerFire', (px) => paintX2TorchMuzzle1x(px, f, 3), 0.5, 1);
    bake1x(out, V8_TORCH_SCORCH_IDS[f]!, 14, 10, 'L1_GroundFX', (px) => paintX2TorchScorch1x(px, f));
    bake1x(out, V8_SPREAD_FUSE_C_IDS[f]!, 7, 14, 'L4_PlayerFire', (px) => paintX2SpreadFuse1x(px, f, false));
    bake1x(out, V8_SPREAD_FUSE_S_IDS[f]!, 5, 10, 'L4_PlayerFire', (px) => paintX2SpreadFuse1x(px, f, true));
  }
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_TORCH_ORB_IDS[f]!, 13, 13, 'L4_PlayerFire', (px) => paintX2TorchOrb1x(px, f));
    bake1x(out, V8_TORCH_AEGIS_IDS[f]!, 11, 13, 'L4_PlayerFire', (px) => paintX2TorchGout1x(px, [1, 2, 3, 2][f]!, f, true));
    bake1x(out, V8_TORCH_SLAG_IDS[f]!, 40, 40, 'L5_ExplosionsPickups', (px) => paintX2TorchSlag1x(px, f));
    bake1x(out, V8_TORCH_SLAG_LG_IDS[f]!, 48, 48, 'L5_ExplosionsPickups', (px) => paintX2TorchSlag1x(px, f));
    bake1x(out, V8_FLAMER_SOLAR_IDS[f]!, 52, 52, 'L5_ExplosionsPickups', (px) => paintX2FlamerSolar1x(px, f));
    bake1x(out, V8_FLAMER_ORBIT_IDS[f]!, 12, 12, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'hi'));
    bake1x(out, V8_FLAMER_NOVA_FRAG_IDS[f]!, 10, 10, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'lo'));
    bake1x(out, V8_SPREAD_BLADE_IDS[f]!, 9, 9, 'L4_PlayerFire', (px) => paintX2SpreadBlade1x(px, f));
    bake1x(out, V8_SPREAD_BURST_IDS[f]!, 16, 16, 'L5_ExplosionsPickups', (px) => paintX2SpreadBurst1x(px, f));
  }
}
// ── x2 END ──

// ─────────────────────────────────────────────────────────────────────────────
// 2. Native-Size Multi-Stage Explosions (24×24 8f, 44×44 10f, 72×72 12f)
// ─────────────────────────────────────────────────────────────────────────────

interface ExplosionLobeTrack {
  /** Radial direction angle (radians). */
  readonly angle: number;
  /** Radial reach at peak smoke dispersal, as fraction of `maxR`. */
  readonly reach: number;
  /** Base puff radius as fraction of `maxR`. */
  readonly size: number;
  /** Cooling offset (`-0.14 .. +0.16`). */
  readonly heatBias: number;
  /** Organic bump seed angle. */
  readonly seed: number;
  /** Clump group (0..3) — lobes in the same clump stay clustered during smoke breakup! */
  readonly clump: 0 | 1 | 2 | 3;
  /** Ring tier: 0 = inner core, 1 = mid fireball, 2 = outer rolling smoke/fire. */
  readonly tier: 0 | 1 | 2;
}

const SM_TRACKS: readonly ExplosionLobeTrack[] = [
  { angle: -0.4, reach: 0.08, size: 0.48, heatBias: 0.16, seed: 0.5, clump: 0, tier: 0 },
  { angle: -2.42, reach: 0.54, size: 0.38, heatBias: 0.06, seed: 1.2, clump: 0, tier: 1 },
  { angle: -0.92, reach: 0.58, size: 0.4, heatBias: 0.04, seed: 2.7, clump: 1, tier: 1 },
  { angle: 0.38, reach: 0.56, size: 0.37, heatBias: -0.02, seed: 4.1, clump: 2, tier: 1 },
  { angle: 1.72, reach: 0.54, size: 0.36, heatBias: -0.06, seed: 5.0, clump: 3, tier: 1 },
  { angle: 2.78, reach: 0.62, size: 0.34, heatBias: -0.04, seed: 0.9, clump: 0, tier: 2 },
];

const MD_TRACKS: readonly ExplosionLobeTrack[] = [
  { angle: -2.1, reach: 0.09, size: 0.42, heatBias: 0.18, seed: 0.4, clump: 0, tier: 0 },
  { angle: 0.9, reach: 0.11, size: 0.38, heatBias: 0.14, seed: 2.1, clump: 2, tier: 0 },
  { angle: -2.68, reach: 0.44, size: 0.36, heatBias: 0.09, seed: 1.1, clump: 0, tier: 1 },
  { angle: -1.32, reach: 0.48, size: 0.38, heatBias: 0.06, seed: 3.0, clump: 1, tier: 1 },
  { angle: -0.08, reach: 0.46, size: 0.35, heatBias: 0.02, seed: 4.4, clump: 2, tier: 1 },
  { angle: 1.18, reach: 0.45, size: 0.36, heatBias: -0.02, seed: 5.3, clump: 3, tier: 1 },
  { angle: 2.38, reach: 0.48, size: 0.35, heatBias: -0.04, seed: 0.8, clump: 0, tier: 1 },
  { angle: -2.18, reach: 0.68, size: 0.3, heatBias: -0.04, seed: 2.5, clump: 0, tier: 2 },
  { angle: -0.95, reach: 0.72, size: 0.29, heatBias: -0.06, seed: 3.8, clump: 1, tier: 2 },
  { angle: 0.36, reach: 0.68, size: 0.31, heatBias: -0.08, seed: 5.1, clump: 2, tier: 2 },
  { angle: 1.62, reach: 0.7, size: 0.28, heatBias: -0.1, seed: 1.6, clump: 3, tier: 2 },
  { angle: 2.86, reach: 0.64, size: 0.27, heatBias: -0.06, seed: 4.0, clump: 0, tier: 2 },
];

const LG_TRACKS: readonly ExplosionLobeTrack[] = [
  { angle: -2.35, reach: 0.08, size: 0.38, heatBias: 0.18, seed: 0.3, clump: 0, tier: 0 },
  { angle: 0.75, reach: 0.1, size: 0.36, heatBias: 0.15, seed: 2.4, clump: 2, tier: 0 },
  { angle: -2.8, reach: 0.4, size: 0.34, heatBias: 0.1, seed: 1.0, clump: 0, tier: 1 },
  { angle: -1.72, reach: 0.44, size: 0.36, heatBias: 0.08, seed: 2.2, clump: 1, tier: 1 },
  { angle: -0.62, reach: 0.42, size: 0.33, heatBias: 0.04, seed: 3.5, clump: 1, tier: 1 },
  { angle: 0.42, reach: 0.43, size: 0.35, heatBias: 0.01, seed: 4.7, clump: 2, tier: 1 },
  { angle: 1.52, reach: 0.41, size: 0.34, heatBias: -0.03, seed: 5.6, clump: 3, tier: 1 },
  { angle: 2.52, reach: 0.44, size: 0.32, heatBias: -0.05, seed: 0.8, clump: 0, tier: 1 },
  { angle: -2.42, reach: 0.68, size: 0.3, heatBias: -0.04, seed: 1.7, clump: 0, tier: 2 },
  { angle: -1.92, reach: 0.72, size: 0.27, heatBias: -0.07, seed: 2.9, clump: 0, tier: 2 },
  { angle: -1.05, reach: 0.74, size: 0.29, heatBias: -0.06, seed: 4.2, clump: 1, tier: 2 },
  { angle: -0.18, reach: 0.69, size: 0.3, heatBias: -0.08, seed: 5.4, clump: 2, tier: 2 },
  { angle: 0.82, reach: 0.73, size: 0.29, heatBias: -0.1, seed: 0.6, clump: 2, tier: 2 },
  { angle: 1.92, reach: 0.68, size: 0.3, heatBias: -0.12, seed: 3.1, clump: 3, tier: 2 },
  { angle: 2.38, reach: 0.72, size: 0.26, heatBias: -0.09, seed: 1.9, clump: 3, tier: 2 },
  { angle: 2.98, reach: 0.66, size: 0.27, heatBias: -0.05, seed: 4.9, clump: 0, tier: 2 },
];

/**
 * Paint a single native-1× Toaplan / Fire Shark / Metal Slug flat-shaded explosion frame.
 *
 * Pass 3 craft upgrades:
 *  - Frame 0: chunkier, wider asymmetric starburst burst (less needle-spiky, more hot arcade punch)
 *  - Frame 1: bold, lumpy, scalloped Fire Shark fireball (`fireshark_md_demo_4.png` style) bursting with
 *    orange-red outer lobes around an irregular multi-puff blazing white-yellow heart — NO smooth white ball!
 *  - Frames 4–6: sculptural internal crescent highlights (`EXP_YELLOW` on hot billows + dark `EXP_CRIMSON`
 *    under-folds between inner/outer billows) so mid-peak frames read as 3D rolling clouds, never flat orange
 *  - Final 2 frames: clumps merge into 3–4 readable rolling charcoal wisps rather than tiny scattered dots
 */
function paintV8Explosion1x(
  px: Px2x,
  frame: number,
  totalFrames: number,
  tracks: readonly ExplosionLobeTrack[],
  sizeClass: 'sm' | 'md' | 'lg',
): void {
  const size = px.w;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.46;
  const p = frame / Math.max(1, totalFrames - 1); // 0..1

  // ── Frame 0: Chunky asymmetric ignition starburst + additive bloom ──
  if (frame === 0) {
    const coreR = maxR * (sizeClass === 'sm' ? 0.56 : 0.52);
    for (let y = 0; y < size; y++) {
      const dy = y + 0.5 - cy;
      for (let x = 0; x < size; x++) {
        const dx = x + 0.5 - cx;
        const d = Math.hypot(dx, dy);
        if (d <= coreR * 1.48) {
          const a = Math.round(Math.max(0, 1 - d / (coreR * 1.48)) * 165);
          if (a > 12) px.setEmissive(x, y, EXP_YELLOW, a);
        }
      }
    }
    const rays: readonly (readonly [number, number, number])[] = [
      [-2.52, 0.82, 0.42],
      [-1.36, 0.88, 0.44],
      [-0.3, 0.78, 0.38],
      [0.64, 0.86, 0.42],
      [1.76, 0.76, 0.4],
      [2.8, 0.82, 0.38],
    ];
    for (const [ang, lenF, rF] of rays) {
      fillFlameTongue(px, cx, cy, ang, maxR * lenF, coreR * rF, EXP_RED);
    }
    fillPuff(px, cx, cy, coreR * 1.04, EXP_RED, 0.7);
    for (const [ang, lenF, rF] of rays) {
      fillFlameTongue(px, cx, cy, ang, maxR * lenF * 0.84, coreR * rF * 0.82, EXP_ORANGE);
    }
    fillPuff(px, cx - 0.4, cy - 0.4, coreR * 0.9, EXP_ORANGE, 1.4);
    for (const [ang, lenF, rF] of rays) {
      fillFlameTongue(px, cx, cy, ang, maxR * lenF * 0.68, coreR * rF * 0.62, EXP_YELLOW, 210);
    }
    fillPuff(px, cx - 0.4, cy - 0.4, coreR * 0.74, EXP_YELLOW, 2.2, 220);
    for (const [ang, lenF, rF] of rays) {
      fillFlameTongue(px, cx, cy, ang, maxR * lenF * 0.48, coreR * rF * 0.44, EXP_CREAM, 240);
    }
    fillPuff(px, cx - 0.3, cy - 0.3, coreR * 0.56, EXP_CREAM, 0.5, 245);
    fillPuff(px, cx - 0.3, cy - 0.3, coreR * 0.4, EXP_WHITE, 1.8, 255);
    pruneOrphans(px);
    return;
  }

  // ── Frames 1..N-1: Unified flat-shaded cloud masses -> rolling smoke breakup ──
  const isFlashFrame = frame === 1 || (frame === 2 && sizeClass !== 'sm');
  const expand = frame === 1 ? 0.56 : Math.pow(Math.min(1, (frame + 0.45) / (totalFrames * 0.64)), 0.64);
  const smokePhase = Math.max(0, (p - 0.46) / 0.54);

  interface LiveLobe {
    x: number;
    y: number;
    r: number;
    heat: number;
    seed: number;
    tier: 0 | 1 | 2;
    clump: 0 | 1 | 2 | 3;
  }

  const activeLobes: LiveLobe[] = [];
  const clumpFadeDelay = [0.58, 0.72, 0.52, 0.66] as const;

  for (let i = 0; i < tracks.length; i++) {
    const tr = tracks[i]!;
    if (tr.tier === 0 && p > 0.5) continue;
    // Drop inner-ring remnants early on the final 2 frames so smoke finishes as 3–4 coherent outer wisps, never scattered dots
    if (sizeClass !== 'sm' && tr.tier === 1 && p > 0.84) continue;

    const tierReachScale =
      frame === 1
        ? tr.tier === 2
          ? 0.96
          : tr.tier === 1
            ? 0.92
            : 0.6
        : tr.tier === 2
          ? 1.04 + smokePhase * 0.12
          : tr.tier === 1
            ? 0.94 + smokePhase * 0.16
            : 0.7;
    const dist = maxR * tr.reach * expand * tierReachScale;

    const fadeStart = clumpFadeDelay[tr.clump]!;
    const decay = p > fadeStart ? Math.max(0, 1 - (p - fadeStart) / (1.18 - fadeStart)) : 1;
    // Keep 2–3 coherent wispy charcoal smoke clumps clearly readable on the final frame
    const keepLastClump =
      p > 0.86 &&
      ((tr.tier === 2 && (tr.clump === 1 || tr.clump === 3)) ||
        (sizeClass === 'sm' && tr.tier === 1 && (tr.clump === 1 || tr.clump === 3)));
    const lastFrameFloor = keepLastClump ? (sizeClass === 'sm' ? 0.52 : 0.42) : 0;
    const effectiveDecay = Math.max(lastFrameFloor, decay);

    const growth = frame === 1 ? 0.88 : Math.sin(Math.min(1, p * 2.1 + 0.32) * Math.PI * 0.5);
    const r =
      maxR *
      tr.size *
      (0.56 + 0.5 * growth) *
      (tr.tier === 0 ? Math.max(0, 1 - p * 1.85) : effectiveDecay);
    if (r < 1.35) continue;

    const heat = 1.06 - p * 1.24 + tr.heatBias + (frame === 1 ? 0.16 : 0);
    const rise = smokePhase * maxR * 0.1 * (tr.tier === 2 ? 1.15 : 0.75);
    activeLobes.push({
      x: cx + Math.cos(tr.angle) * dist,
      y: cy + Math.sin(tr.angle) * dist - rise,
      r,
      heat,
      seed: tr.seed + frame * 0.18,
      tier: tr.tier,
      clump: tr.clump,
    });
  }

  // Additive outer bloom on flash frames (f1 tight fiery halo, f2 med/lg warm glow)
  if (isFlashFrame) {
    const bloomR = maxR * (frame === 1 ? 0.92 : 0.78);
    const peakBloom = frame === 1 ? 115 : 70;
    for (let y = 0; y < size; y++) {
      const dy = y + 0.5 - cy;
      for (let x = 0; x < size; x++) {
        const dx = x + 0.5 - cx;
        const d = Math.hypot(dx, dy);
        if (d <= bloomR) {
          const a = Math.round((1 - d / bloomR) * peakBloom);
          if (a > 12) px.setEmissive(x, y, frame === 1 ? EXP_YELLOW : EXP_ORANGE, a);
        }
      }
    }
  }

  activeLobes.sort((a, b) => b.tier - a.tier || a.heat - b.heat);

  // ── PASS A: Unified outer shadow / dark rolling underside ──
  for (const lb of activeLobes) {
    const col = lb.heat > 0.42 ? EXP_CRIMSON : EXP_DARK;
    const off = Math.min(2.0, lb.r * 0.12);
    fillPuff(px, lb.x + off * 0.55, lb.y + off * 0.65, lb.r, col, lb.seed);
  }

  // ── PASS B: Unified outer body mass (crimson-red during fireball, charcoal smoke during breakup) ──
  for (const lb of activeLobes) {
    const col = lb.heat > 0.56 ? EXP_RED : lb.heat > 0.28 ? EXP_CRIMSON : EXP_SMOKE;
    const off = Math.min(1.6, lb.r * 0.1);
    fillPuff(px, lb.x - off * 0.35, lb.y - off * 0.4, lb.r * 0.9, col, lb.seed + 0.25);
  }

  // ── PASS C: Warm ash top-left highlights on rolling charcoal smoke lobes ──
  for (const lb of activeLobes) {
    if (lb.heat > 0.34) continue;
    const off = lb.r * 0.22;
    fillPuff(px, lb.x - off, lb.y - off * 1.05, lb.r * 0.62, EXP_ASH, lb.seed + 0.6);
  }

  // ── PASS D: Unified fiery orange-red billowing clouds (shifted toward blast core + top-left) ──
  for (const lb of activeLobes) {
    if (lb.heat <= 0.18) continue;
    const toCx = cx - lb.x;
    const toCy = cy - lb.y;
    const toLen = Math.hypot(toCx, toCy) || 1;
    const dirX = (toCx / toLen) * 0.62 - 0.38;
    const dirY = (toCy / toLen) * 0.62 - 0.38;

    if (lb.heat > 0.5) {
      const off = lb.r * 0.16;
      fillPuff(px, lb.x + dirX * off, lb.y + dirY * off, lb.r * 0.78, EXP_ORANGE, lb.seed + 0.5);
    } else if (lb.heat > 0.28) {
      const off = lb.r * 0.24;
      fillPuff(px, lb.x + dirX * off, lb.y + dirY * off, lb.r * 0.6, EXP_RED, lb.seed + 0.5);
    } else {
      const off = lb.r * 0.26;
      fillEllipse(px, lb.x + dirX * off, lb.y + dirY * off, lb.r * 0.36, lb.r * 0.34, EXP_CRIMSON, 0);
    }
  }

  // ── PASS E: Sculptural internal dark crimson under-folds + golden-yellow crescent highlights ──
  for (const lb of activeLobes) {
    if (lb.heat <= 0.36) continue;
    const toCx = cx - lb.x;
    const toCy = cy - lb.y;
    const toLen = Math.hypot(toCx, toCy) || 1;
    const dirX = (toCx / toLen) * 0.64 - 0.36;
    const dirY = (toCy / toLen) * 0.64 - 0.36;
    // Subtle dark crimson fold tucked on the outer bottom-right cheek of mid-ring billows (gives Metal Slug volume!)
    if (lb.tier === 1 && p >= 0.25 && p <= 0.6 && lb.r >= 5.0) {
      fillEllipse(px, lb.x - dirX * lb.r * 0.28 + 0.8, lb.y - dirY * lb.r * 0.28 + 0.8, lb.r * 0.38, lb.r * 0.34, EXP_RED, 0);
    }
    const off = lb.r * 0.24;
    if (lb.heat > 0.6) {
      fillPuff(px, lb.x + dirX * off, lb.y + dirY * off, lb.r * 0.58, EXP_YELLOW, lb.seed + 0.9, isFlashFrame ? 175 : 65);
    } else if (lb.heat > 0.42) {
      fillPuff(px, lb.x + dirX * off, lb.y + dirY * off, lb.r * 0.48, EXP_ORANGE, lb.seed + 0.9);
      if (lb.tier <= 1) {
        fillEllipse(px, lb.x + dirX * (off + lb.r * 0.12), lb.y + dirY * (off + lb.r * 0.12), lb.r * 0.3, lb.r * 0.28, EXP_YELLOW, 0);
      }
    }
  }

  // ── PASS F: Blazing incandescent fireball heart (lumpy multi-lobe Fire Shark core!) ──
  if (p <= 0.44) {
    const coreScale = frame === 1 ? 0.45 : Math.max(0.2, 0.44 - p * 0.72);
    const coreR = maxR * coreScale;
    fillPuff(px, cx - 0.4, cy - 0.4, coreR, EXP_YELLOW, frame * 1.3 + 0.6, isFlashFrame ? 200 : 85);
    if (frame === 1) {
      // Irregular 3-lobe blazing cream-white core surrounded by chunky orange-yellow scallops (never a plain ball!)
      fillPuff(px, cx - coreR * 0.28, cy - coreR * 0.22, coreR * 0.64, EXP_CREAM, 0.7, 235);
      fillPuff(px, cx + coreR * 0.26, cy + coreR * 0.16, coreR * 0.58, EXP_CREAM, 2.8, 235);
      fillPuff(px, cx - coreR * 0.1, cy - coreR * 0.1, coreR * 0.52, EXP_WHITE, 1.6, 255);
    } else if (p <= 0.3) {
      fillPuff(px, cx - 0.5, cy - 0.5, coreR * 0.62, EXP_CREAM, frame * 1.6, isFlashFrame ? 185 : 0);
      if (sizeClass === 'lg' && frame === 2) {
        fillPuff(px, cx - 0.4, cy - 0.4, coreR * 0.38, EXP_WHITE, 2.4, 225);
      }
    }
  }

  // ── PASS G: Organic asymmetric breakup gaps ──
  if (p >= 0.5) {
    const holeT = Math.min(1, (p - 0.5) / 0.38);
    const baseHole = maxR * (0.1 + 0.24 * holeT);
    const gapAngles = [-1.5, 0.12, 1.45, 2.65];
    eraseDisc(px, cx + maxR * 0.06, cy - maxR * 0.04, baseHole * 0.8);
    for (let g = 0; g < gapAngles.length; g++) {
      const ga = gapAngles[g]! + frame * 0.06;
      const gd = baseHole * (0.65 + (g % 2) * 0.42);
      eraseDisc(px, cx + Math.cos(ga) * gd, cy + Math.sin(ga) * gd, baseHole * (0.56 + (g % 3) * 0.14));
    }
  }

  // ── PASS H: Crisp selective outer silhouette polish ──
  applySelectiveRim(px, p > 0.42 ? EXP_DARK : EXP_CRIMSON, p > 0.55 ? EXP_SMOKE : EXP_RED);
  pruneOrphans(px);

  // ── PASS I: Crisp flying ballistic hot sparks on expansion frames ──
  if (frame >= 1 && p <= 0.56) {
    const sparkCount = sizeClass === 'lg' ? 8 : sizeClass === 'md' ? 6 : 4;
    for (let k = 0; k < sparkCount; k++) {
      const ang = (k / sparkCount) * Math.PI * 2 + 0.42 + (k & 1) * 0.24;
      const dist = maxR * (0.68 + 0.3 * expand) * (0.88 + (k % 3) * 0.06);
      const sx = Math.round(cx + Math.cos(ang) * dist);
      const sy = Math.round(cy + Math.sin(ang) * dist);
      const col = k % 3 === 0 ? EXP_CREAM : k % 2 === 0 ? EXP_YELLOW : EXP_ORANGE;
      if (sx >= 1 && sx < size - 2 && sy >= 1 && sy < size - 2) {
        px.set(sx, sy, col, 255);
        const dx = Math.round(Math.cos(ang));
        const dy = Math.round(Math.sin(ang));
        px.set(sx + dx, sy + dy, EXP_ORANGE, 255);
        if (isFlashFrame) px.setEmissive(sx, sy, col, 210);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Stage 2 Ground Aftermath — Opaque Craters (12/20/28/40) & Water Oil Slicks
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Paint an opaque 3-colour Toaplan scorched ember crater (`12/20/28/40` logical px).
 * Pass 2: chunky irregular Fire Shark blast oval (no starfish symmetry!) with deep charcoal pit,
 * scorched soot basin, scattered warm dark crimson-rust ember flecks, and jagged outer scorch teeth.
 */
function paintV8Crater1x(px: Px2x, size: 12 | 20 | 28 | 40): void {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.44;
  const seed = size * 0.61;

  // Build an organic, lumpy multi-lobe silhouette (main crater + 2 asymmetric sub-lobes, never a regular star)
  const subLobes: readonly (readonly [number, number, number, number])[] = [
    [0, 0, maxR * 0.96, maxR * 0.88],
    [-maxR * 0.24, -maxR * 0.16, maxR * 0.62, maxR * 0.54],
    [maxR * 0.22, maxR * 0.2, maxR * 0.6, maxR * 0.52],
    [maxR * 0.26, -maxR * 0.14, maxR * 0.44, maxR * 0.48],
  ];

  // 1. Outer jagged soot blast silhouette
  const mask = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      let inside = false;
      for (const [lx, ly, rx, ry] of subLobes) {
        const vx = dx - lx;
        const vy = dy - ly;
        const a = Math.atan2(vy, vx);
        const jag = 1.0 + 0.08 * Math.sin(a * 7 + seed) + 0.06 * Math.cos(a * 11 - seed * 1.4);
        if ((vx * vx) / ((rx * jag) ** 2) + (vy * vy) / ((ry * jag) ** 2) <= 1.0) {
          inside = true;
          break;
        }
      }
      if (!inside) continue;
      mask[y * size + x] = 1;
      px.set(x, y, CRATER_SOOT, 255);
    }
  }

  // 2. Warm dark crimson-rust scorched inner basin rim (catches bottom-right concave wall + jagged scorch clusters)
  fillEllipse(px, cx + maxR * 0.06, cy + maxR * 0.06, maxR * 0.72, maxR * 0.64, CRATER_EMBER);
  fillEllipse(px, cx - maxR * 0.14, cy + maxR * 0.14, maxR * 0.48, maxR * 0.42, CRATER_EMBER);

  // 3. Deep charred pit shifted slightly top-left inside the concave rim (top-left light leaves SE inner lip glowing dark rust)
  fillEllipse(px, cx - maxR * 0.06, cy - maxR * 0.06, maxR * 0.56, maxR * 0.5, CRATER_PIT);
  fillEllipse(px, cx + maxR * 0.12, cy + maxR * 0.08, maxR * 0.34, maxR * 0.3, CRATER_PIT);

  // 4. Sculpted Fire Shark style scorched ember flecks & radial blast soot chunks
  const clusterCount = size >= 40 ? 11 : size >= 28 ? 8 : size >= 20 ? 5 : 3;
  for (let i = 0; i < clusterCount; i++) {
    const ang = (i / clusterCount) * Math.PI * 2 + 0.28 + (i % 3) * 0.21;
    const rad = maxR * (0.44 + (i % 2) * 0.28);
    const fx = cx + Math.cos(ang) * rad;
    const fy = cy + Math.sin(ang) * rad;
    const r = size >= 28 ? 1.65 : 1.15;
    fillEllipse(px, fx, fy, r, r * 0.85, i % 3 === 0 ? CRATER_PIT : CRATER_EMBER);
  }
  // Crisp 2×2 scorched blast-ejecta specks just outside the jagged lip on large craters (Fire Shark ground scarring)
  if (size >= 28) {
    const ejectaAngles = [-2.4, -0.7, 0.9, 2.3];
    for (let i = 0; i < ejectaAngles.length; i++) {
      const a = ejectaAngles[i]!;
      const er = maxR * 0.94;
      const ex = Math.round(cx + Math.cos(a) * er);
      const ey = Math.round(cy + Math.sin(a) * er);
      if (ex >= 1 && ex < size - 2 && ey >= 1 && ey < size - 2) {
        mask[ey * size + ex] = 1;
        mask[ey * size + ex + 1] = 1;
        mask[(ey + 1) * size + ex] = 1;
        px.set(ex, ey, CRATER_SOOT, 255);
        px.set(ex + 1, ey, CRATER_SOOT, 255);
        px.set(ex, ey + 1, CRATER_PIT, 255);
      }
    }
  }

  // Clip strictly to the jagged outer crater mask and enforce ragged dark soot outer lip
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (mask[idx] === 0) {
        const o = idx * 4;
        px.rgba[o] = 0;
        px.rgba[o + 1] = 0;
        px.rgba[o + 2] = 0;
        px.rgba[o + 3] = 0;
        continue;
      }
      const nUp = y > 0 && mask[idx - size]! > 0;
      const nDn = y + 1 < size && mask[idx + size]! > 0;
      const nLt = x > 0 && mask[idx - 1]! > 0;
      const nRt = x + 1 < size && mask[idx + 1]! > 0;
      if (!nUp || !nDn || !nLt || !nRt) {
        px.set(x, y, !nDn || !nRt ? CRATER_PIT : CRATER_SOOT, 255);
      }
    }
  }
  pruneOrphans(px);
}

/**
 * Paint a persistent water-kill aftermath decal (`20/28/40` logical px):
 * Pass 2: asymmetric swirling dark oil slick + broken concentric surf ripple + angled charred wreckage planks.
 */
function paintV8WaterSlick1x(px: Px2x, size: 20 | 28 | 40): void {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.46;

  // 1. Asymmetric swirling dark oil sheen (elongated diagonally, zero symmetrical face look!)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      // Rotate coordinates 28° for an organic drifting current slick
      const rx = dx * 0.88 + dy * 0.47;
      const ry = -dx * 0.47 + dy * 0.88;
      const d = Math.hypot(rx * 0.86, ry * 1.18);
      const ang = Math.atan2(ry, rx);
      const oilR = maxR * (0.58 + 0.14 * Math.sin(ang * 2 + 0.5) + 0.08 * Math.cos(ang * 5 - 0.8));
      if (d <= oilR * 0.55) {
        px.set(x, y, OUTLINE_DARK, 215);
      } else if (d <= oilR) {
        px.set(x, y, SLICK_OIL, 185);
      }

      // 2. Broken concentric surf foam ripple ring around the slick
      const ringD = Math.hypot(dx, dy);
      const rAng = Math.atan2(dy, dx);
      const arcMask = Math.sin(rAng * 3 + 0.9) > -0.25;
      if (arcMask && Math.abs(ringD - maxR * 0.88) <= 0.8) {
        const isLitArc = dx + dy < -1;
        px.set(x, y, isLitArc ? SEA_FOAM : SEA_SPRAY, isLitArc ? 230 : 185);
      } else if (!arcMask && size >= 28 && Math.abs(ringD - maxR * 0.68) <= 0.7) {
        px.set(x, y, SEA_SPRAY, 165);
      }
    }
  }

  // 3. Asymmetric drifting charred hull wreckage planks & plates (angled randomly, clear material silhouette)
  const planks: readonly (readonly [number, number, number, number, number])[] =
    size >= 40
      ? [
          [-0.3, -0.05, 7, 2, 0.25],
          [0.24, -0.24, 5, 2, -0.7],
          [0.08, 0.28, 6, 2, 0.55],
          [-0.14, 0.22, 4, 2, -0.3],
        ]
      : size >= 28
        ? [
            [-0.26, -0.08, 6, 2, 0.3],
            [0.22, 0.18, 5, 2, -0.6],
            [0.12, -0.24, 4, 1, 0.9],
          ]
        : [
            [-0.22, -0.08, 5, 2, 0.35],
            [0.2, 0.18, 4, 1, -0.55],
          ];
  for (const [fx, fy, len, thick, ang] of planks) {
    const sx = cx + fx * maxR;
    const sy = cy + fy * maxR;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    for (let u = -len * 0.5; u <= len * 0.5; u += 0.6) {
      for (let v = -thick * 0.5; v <= thick * 0.5; v += 0.6) {
        const pxX = Math.round(sx + ca * u - sa * v);
        const pxY = Math.round(sy + sa * u + ca * v);
        if (pxX >= 1 && pxX < size - 1 && pxY >= 1 && pxY < size - 1) {
          const isLit = v < 0;
          px.set(pxX, pxY, isLit ? DEB_STEEL_MID : DEB_DARK_MID, 255);
          if (pxY + 1 < size - 1 && v >= 0) px.set(pxX, pxY + 1, OUTLINE_DARK, 255);
        }
      }
    }
  }
  pruneOrphans(px);
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. 4-Frame Burning Fire (12×14) & 4-Frame Pixel-Art Smoke Puffs (12×12, 20×20)
// ─────────────────────────────────────────────────────────────────────────────

/** Paint one of 4 looping pixel-art wreck/crater/damage fire frames (`12×14`, anchor `[0.5, 0.85]`). */
function paintV8Fire1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const baseY = h - 3;
  const ph = (frame / 4) * Math.PI * 2;

  const swayMain = Math.sin(ph) * 1.4;
  const swayLeft = Math.cos(ph + 0.6) * 1.1;
  const swayRight = Math.sin(ph + 1.8) * 1.0;

  // Outer crimson-red base & 3 licking flame tongues
  fillEllipse(px, cx, baseY, 4.1, 2.7, FLAME_RED);
  fillFlameTongue(px, cx - 2.1, baseY - 0.5, -Math.PI * 0.56 + swayLeft * 0.14, 5.2 + Math.sin(ph) * 0.9, 1.9, FLAME_RED);
  fillFlameTongue(px, cx + 2.1, baseY - 0.5, -Math.PI * 0.44 + swayRight * 0.14, 4.8 + Math.cos(ph) * 0.8, 1.8, FLAME_RED);
  fillFlameTongue(px, cx + swayMain * 0.25, baseY - 1.0, -Math.PI * 0.5 + swayMain * 0.15, 7.8 + Math.sin(ph * 1.0) * 1.1, 2.6, FLAME_RED);

  // Mid orange-vermilion body
  fillEllipse(px, cx, baseY - 0.4, 3.3, 2.3, FLAME_VERMILION);
  fillFlameTongue(px, cx + swayMain * 0.22, baseY - 1.0, -Math.PI * 0.5 + swayMain * 0.14, 6.2 + Math.sin(ph) * 0.9, 2.1, FLAME_ORANGE);
  fillFlameTongue(px, cx - 1.6, baseY - 0.6, -Math.PI * 0.55 + swayLeft * 0.12, 3.6, 1.3, FLAME_ORANGE);
  fillFlameTongue(px, cx + 1.6, baseY - 0.6, -Math.PI * 0.45 + swayRight * 0.12, 3.4, 1.2, FLAME_ORANGE);

  // Bright solar yellow & white-cream core (with additive emissive)
  fillEllipse(px, cx - 0.1, baseY - 0.7, 2.4, 2.1, FLAME_YELLOW, 150);
  fillFlameTongue(px, cx + swayMain * 0.16, baseY - 1.1, -Math.PI * 0.5 + swayMain * 0.1, 3.9, 1.4, FLAME_YELLOW, 145);
  fillEllipse(px, cx - 0.1, baseY - 0.6, 1.45, 1.5, FLAME_CREAM, 215);
  fillEllipse(px, cx, baseY - 0.4, 0.9, 0.95, FLAME_WHITE, 250);

  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);

  // Detached rising glowing ember lick on top (loops cleanly across 4 frames)
  const sparkX = Math.round(cx + Math.sin(ph + 0.9) * 2.1);
  const sparkY = Math.max(1, Math.round(2.5 - (frame % 2) * 1.1));
  if (sparkX >= 1 && sparkX < w - 1 && sparkY >= 1 && sparkY < h - 1) {
    px.set(sparkX, sparkY, FLAME_YELLOW, 255);
    px.set(sparkX, sparkY + 1, FLAME_ORANGE, 255);
    px.setEmissive(sparkX, sparkY, FLAME_YELLOW, 200);
  }
  pruneOrphans(px);
}

/** Paint one of 4 chunky flat-shaded pixel-art smoke puff frames (`12×12` small or `20×20` large). Pass 2: natural cumulus curls, no donut hole! */
function paintV8SmokePuff1x(px: Px2x, frame: number, large: boolean): void {
  const s = px.w;
  const cx = s * 0.5;
  const cy = s * 0.5;
  const r = large ? 4.8 : 2.9;

  // 4-frame puff progression: tight emerging puff -> full billowing cumulus -> curling diagonal plume -> 2 cohesive drifting wisps
  const lobes: readonly (readonly [number, number, number])[] =
    frame === 0
      ? [
          [0, 0.4, r * 0.92],
          [-r * 0.42, 0.05, r * 0.68],
          [r * 0.4, -0.22, r * 0.6],
        ]
      : frame === 1
        ? [
            [-r * 0.12, -r * 0.14, r * 1.1],
            [-r * 0.65, r * 0.22, r * 0.84],
            [r * 0.6, -0.2, r * 0.78],
            [r * 0.18, r * 0.52, r * 0.76],
          ]
        : frame === 2
          ? [
              [-r * 0.62, -r * 0.42, r * 0.96],
              [r * 0.36, -r * 0.36, r * 0.82],
              [-r * 0.56, r * 0.32, r * 0.72],
              [r * 0.48, r * 0.46, r * 0.76],
            ]
          : [
              [-r * 0.58, -r * 0.46, r * 0.78],
              [-r * 0.14, -r * 0.56, r * 0.56],
              [r * 0.54, r * 0.36, r * 0.7],
              [r * 0.14, r * 0.56, r * 0.52],
            ];

  // Shadow underside (bottom-right)
  for (const [lx, ly, lr] of lobes) {
    fillEllipse(px, cx + lx + 0.6, cy + ly + 0.7, lr, lr * 0.95, EXP_DARK);
  }
  // Mid charcoal soot mass
  for (const [lx, ly, lr] of lobes) {
    fillEllipse(px, cx + lx - 0.15, cy + ly - 0.15, lr * 0.88, lr * 0.84, EXP_SMOKE);
  }
  // Top-left warm ash highlight
  for (const [lx, ly, lr] of lobes) {
    fillEllipse(px, cx + lx - lr * 0.26, cy + ly - lr * 0.28, lr * 0.6, lr * 0.56, EXP_ASH);
    if (frame <= 1 && lr >= 2.2) {
      fillEllipse(px, cx + lx - lr * 0.36, cy + ly - lr * 0.38, lr * 0.3, lr * 0.28, SMOKE_HI);
    }
  }
  // Pass 3: organic C-shaped outer curl notch on frame 2 (zero center donut hole!)
  if (frame === 2) {
    eraseDisc(px, cx + r * 0.68, cy + r * 0.04, r * 0.42);
  }
  applySelectiveRim(px, EXP_DARK, EXP_SMOKE);
  pruneOrphans(px);
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Sprite-Based Small FX: Enemy Muzzles, Streak Sparks, Debris, Shockwave, Water
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Paint 3-frame directional enemy muzzle flash (`10×12` small or `16×20` large, anchor `[0.5, 0.85]`).
 * Authored pointing UP (`-Y`) so `rotation = Math.atan2(dirY, dirX) + Math.PI / 2` aligns to shot direction.
 * Strictly warm amber-gold/orange/white (ZERO magenta so it never imitates enemy bullets).
 */
function paintV8EnemyMuzzle1x(px: Px2x, frame: number, large: boolean): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const baseY = h - 2.2;
  const scale = large ? 1.0 : 0.62;

  if (frame === 0) {
    // Frame 0: intense blazing starburst + short forward cone
    fillEllipse(px, cx, baseY - 2.2 * scale, 4.6 * scale, 3.8 * scale, FLAME_ORANGE, 180);
    fillFlameTongue(px, cx, baseY - 1.5 * scale, -Math.PI * 0.5, 11 * scale, 2.8 * scale, FLAME_ORANGE, 175);
    fillFlameTongue(px, cx, baseY - 1.5 * scale, -Math.PI * 0.78, 6.2 * scale, 1.8 * scale, FLAME_ORANGE, 140);
    fillFlameTongue(px, cx, baseY - 1.5 * scale, -Math.PI * 0.22, 6.2 * scale, 1.8 * scale, FLAME_ORANGE, 140);
    fillFlameTongue(px, cx, baseY - 1.5 * scale, -Math.PI * 0.5, 8.2 * scale, 2.0 * scale, FLAME_YELLOW, 220);
    fillEllipse(px, cx, baseY - 2.0 * scale, 3.0 * scale, 2.6 * scale, FLAME_CREAM, 245);
    fillEllipse(px, cx, baseY - 1.8 * scale, 1.8 * scale, 1.7 * scale, FLAME_WHITE, 255);
  } else if (frame === 1) {
    // Frame 1: elongated arcade trident flash with twin side blast ears
    fillFlameTongue(px, cx, baseY - 1.0 * scale, -Math.PI * 0.5, 14.5 * scale, 2.9 * scale, FLAME_RED);
    fillFlameTongue(px, cx - 1.4 * scale, baseY - 1.5 * scale, -Math.PI * 0.84, 6.8 * scale, 1.8 * scale, FLAME_RED);
    fillFlameTongue(px, cx + 1.4 * scale, baseY - 1.5 * scale, -Math.PI * 0.16, 6.8 * scale, 1.8 * scale, FLAME_RED);
    fillFlameTongue(px, cx, baseY - 1.2 * scale, -Math.PI * 0.5, 11.8 * scale, 2.2 * scale, FLAME_ORANGE, 130);
    fillFlameTongue(px, cx, baseY - 1.4 * scale, -Math.PI * 0.5, 8.5 * scale, 1.6 * scale, FLAME_YELLOW, 200);
    fillEllipse(px, cx, baseY - 2.4 * scale, 1.9 * scale, 2.4 * scale, FLAME_CREAM, 235);
    fillEllipse(px, cx, baseY - 2.0 * scale, 1.0 * scale, 1.2 * scale, FLAME_WHITE, 250);
  } else {
    // Frame 2: tapering hot ember tail (keep bright inner streak crisp on small size)
    fillFlameTongue(px, cx, baseY - 2.2 * scale, -Math.PI * 0.5, 10.5 * scale, Math.max(1.6, 2.2 * scale), FLAME_RED);
    fillFlameTongue(px, cx, baseY - 2.5 * scale, -Math.PI * 0.5, 7.2 * scale, Math.max(1.2, 1.5 * scale), FLAME_ORANGE, 100);
    applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
    fillEllipse(px, cx, baseY - 3.6 * scale, Math.max(0.85, 1.1 * scale), Math.max(1.2, 1.6 * scale), FLAME_YELLOW, 165);
    pruneOrphans(px);
    return;
  }
  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
  pruneOrphans(px);
}

/** Paint a short directional streak spark (`3×7` or `3×11`, tapered needle, never bullet-shaped, never magenta). */
function paintV8SparkStreak1x(px: Px2x): void {
  const h = px.h;
  // Pass 3: hotter white-hot leading tip + dark crimson shadow tail edge so streaks pop even over bright sand!
  px.set(1, 0, EXP_WHITE, 255);
  px.setEmissive(1, 0, EXP_WHITE, 255);
  for (let y = 1; y < h; y++) {
    const t = y / (h - 1);
    const coreCol = t < 0.42 ? EXP_WHITE : t < 0.72 ? EXP_YELLOW : t < 0.9 ? EXP_ORANGE : EXP_CRIMSON;
    const wingCol = t < 0.45 ? EXP_YELLOW : t < 0.78 ? EXP_ORANGE : EXP_CRIMSON;
    px.set(1, y, coreCol, 255);
    if (t < 0.65) px.setEmissive(1, y, coreCol, Math.round((1 - t) * 235));
    if (y >= 1 && y < h - 1) {
      px.set(0, y, wingCol, 240);
      px.set(2, y, t > 0.55 ? EXP_CRIMSON : wingCol, 240);
    }
  }
}

/** Paint a crisp 3-frame asymmetric warm impact hit-flash (`12×12`, replaces cyan asterisk, never bullet-shaped). */
function paintV8HitFlash1x(px: Px2x, frame: number): void {
  const cx = 6;
  const cy = 6;
  if (frame === 0) {
    // Sharp diagonal cross-slash + bright core
    const dirs: readonly (readonly [number, number, number])[] = [
      [-2.35, 5.2, 1.3],
      [-0.75, 4.6, 1.1],
      [0.82, 5.0, 1.2],
      [2.42, 4.4, 1.1],
    ];
    for (const [a, len, r] of dirs) fillFlameTongue(px, cx, cy, a, len, r, FLAME_ORANGE, 170);
    for (const [a, len, r] of dirs) fillFlameTongue(px, cx, cy, a, len * 0.72, r * 0.75, FLAME_YELLOW, 225);
    fillEllipse(px, cx, cy, 2.2, 2.2, FLAME_WHITE, 255);
  } else if (frame === 1) {
    const dirs: readonly (readonly [number, number, number])[] = [
      [-2.35, 4.2, 1.0],
      [-0.75, 3.8, 0.9],
      [0.82, 4.0, 1.0],
      [2.42, 3.6, 0.9],
    ];
    for (const [a, len, r] of dirs) fillFlameTongue(px, cx, cy, a, len, r, FLAME_RED);
    for (const [a, len, r] of dirs) fillFlameTongue(px, cx, cy, a, len * 0.65, r * 0.7, FLAME_YELLOW, 180);
    fillEllipse(px, cx, cy, 1.5, 1.5, FLAME_CREAM, 220);
  } else {
    // 4 tiny flying outer amber sparks (hollow center)
    const pts: readonly (readonly [number, number])[] = [
      [2, 2],
      [9, 3],
      [3, 9],
      [9, 9],
    ];
    for (const [x, y] of pts) {
      const ix = x < 6 ? 1 : -1;
      px.set(x, y, FLAME_RED, 255);
      px.set(x + ix, y, FLAME_ORANGE, 255);
      px.set(x + ix, y + (y < 6 ? 1 : -1), FLAME_YELLOW, 255);
    }
  }
  pruneOrphans(px);
}

/**
 * Paint 4 tumbling frames of one of 4 distinct debris shard types (`10×10`, top-left light consistent per frame!).
 * Types: `plate` (bent armor plate), `girder` (steel strut), `shard` (painted fuselage splinter), `cap` (turret hatch/panel).
 */
function paintV8Debris1x(px: Px2x, kind: 'plate' | 'girder' | 'shard' | 'cap', frame: number): void {
  const cx = 5;
  const cy = 5;
  const ang = (frame / 4) * Math.PI; // 0°, 45°, 90°, 135° tumble

  if (kind === 'plate') {
    // Tumbling bent steel armor plate: foreshortens cleanly across frames 0..3
    const ry = frame === 0 ? 3.2 : frame === 1 ? 2.2 : frame === 2 ? 1.2 : 2.4;
    const rx = 3.8;
    const ca = Math.cos(ang * 0.65);
    const sa = Math.sin(ang * 0.65);
    for (let y = 1; y < 9; y++) {
      for (let x = 1; x < 9; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const lx = dx * ca + dy * sa;
        const ly = -dx * sa + dy * ca;
        if (Math.abs(lx) <= rx && Math.abs(ly) <= ry) {
          const lit = dx + dy < -0.5;
          const glint = frame === 2 && Math.abs(lx) < 2.2;
          px.set(x, y, glint ? DEB_STEEL_HI : lit ? DEB_STEEL_LIT : DEB_STEEL_MID, 255);
        }
      }
    }
    applySelectiveRim(px, OUTLINE_DARK, DEB_STEEL_DARK);
  } else if (kind === 'girder') {
    // Structural steel I-beam rotating through 4 crisp angles (3–4 px thick with bright top flange)
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    for (let y = 1; y < 9; y++) {
      for (let x = 1; x < 9; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const lx = dx * ca + dy * sa;
        const ly = -dx * sa + dy * ca;
        if (Math.abs(lx) <= 4.1 && Math.abs(ly) <= 1.75) {
          const lit = dx + dy < 0.2;
          px.set(x, y, Math.abs(ly) < 0.7 ? (lit ? DEB_STEEL_HI : DEB_STEEL_LIT) : lit ? DEB_STEEL_LIT : DEB_STEEL_MID, 255);
        }
      }
    }
    applySelectiveRim(px, OUTLINE_DARK, DEB_STEEL_LIT);
  } else if (kind === 'shard') {
    // Jagged olive/crimson painted hull splinter tumbling
    const ca = Math.cos(ang * 1.15);
    const sa = Math.sin(ang * 1.15);
    for (let y = 1; y < 9; y++) {
      for (let x = 1; x < 9; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const lx = dx * ca + dy * sa;
        const ly = -dx * sa + dy * ca;
        // Triangular jagged shard silhouette
        if (lx >= -3.6 && lx <= 3.6 && Math.abs(ly) <= (3.6 - lx) * 0.48 + 0.5) {
          const lit = dx + dy < -0.3;
          const stripe = lx < -1.2;
          px.set(
            x,
            y,
            stripe ? (lit ? DEB_RED_LIT : DEB_RED_MID) : lit ? DEB_OLIVE_LIT : DEB_OLIVE_MID,
            255,
          );
        }
      }
    }
    applySelectiveRim(px, OUTLINE_DARK, DEB_OLIVE_DARK);
  } else {
    // Broken turret hatch / wheel cap flipping front -> 3/4 -> thin edge -> shadowed underside
    const rx = frame === 2 ? 2.0 : frame === 1 || frame === 3 ? 2.8 : 3.5;
    const ry = 3.5;
    for (let y = 1; y < 9; y++) {
      for (let x = 1; x < 9; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1) {
          const lit = dx + dy < -0.4;
          const col =
            frame === 3
              ? lit
                ? DEB_DARK_LIT
                : DEB_DARK_MID
              : frame === 2
                ? lit
                  ? DEB_STEEL_HI
                  : DEB_STEEL_MID
                : lit
                  ? DEB_STEEL_LIT
                  : DEB_STEEL_MID;
          px.set(x, y, col, 255);
        }
      }
    }
    if (frame === 0) px.set(5, 5, DEB_DARK_MID, 255); // hatch bolt center
    applySelectiveRim(px, OUTLINE_DARK, frame === 2 ? DEB_STEEL_HI : DEB_DARK_MID);
  }
  pruneOrphans(px);
}

/**
 * Paint 5-frame expanding ground/heavy-kill shockwave ring (`64×64`, 2 ticks/frame = 10 ticks).
 * Pass 2: clean ground-perspective blast ellipse (no hexagonal wobble!), bold fiery leading ring +
 * dark shadow rim so late dust/ember arcs remain crisp over bright sand and grass alike.
 */
function paintV8Shockwave1x(px: Px2x, frame: number): void {
  const size = px.w;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const radii = [12, 18.5, 24, 27.5, 29.8] as const;
  const widths = [3.6, 3.2, 2.6, 2.0, 1.5] as const;
  const rMid = radii[frame]!;
  const halfW = widths[frame]!;
  const aspectY = 0.86; // subtle top-down ground perspective

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx;
      const dy = (y + 0.5 - cy) / aspectY;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      // Subtle organic tremor (no regular polygon ridges)
      const wobble = 0.45 * Math.sin(ang * 3 + frame * 1.1) + 0.35 * Math.cos(ang * 7 - frame * 0.8);
      const delta = d - (rMid + wobble);
      if (Math.abs(delta) > halfW) continue;

      // Later frames break cleanly into chunky directional shockwave arcs
      if (frame === 3 && Math.sin(ang * 3 + 0.8) < -0.52) continue;
      if (frame === 4 && Math.sin(ang * 4 - 0.4) < -0.05) continue;

      const inner = delta < -halfW * 0.28;
      const outer = delta > halfW * 0.42;
      const center = Math.abs(delta) <= halfW * 0.38;
      if (frame === 0) {
        const col = center ? EXP_WHITE : inner ? EXP_YELLOW : outer ? EXP_RED : EXP_ORANGE;
        px.set(x, y, col, 255);
        px.setEmissive(x, y, col, center ? 235 : 155);
      } else if (frame === 1) {
        const col = center ? EXP_CREAM : inner ? EXP_ORANGE : outer ? EXP_CRIMSON : EXP_YELLOW;
        px.set(x, y, col, 250);
        px.setEmissive(x, y, col, center ? 165 : 95);
      } else if (frame === 2) {
        const col = center ? EXP_YELLOW : outer ? EXP_CRIMSON : EXP_ORANGE;
        px.set(x, y, col, 235);
      } else if (frame === 3) {
        const col = center ? EXP_ORANGE : outer ? EXP_DARK : EXP_ASH;
        px.set(x, y, col, 215);
      } else {
        const col = center ? EXP_ASH : outer ? EXP_DARK : EXP_SMOKE;
        px.set(x, y, col, 180);
      }
    }
  }
  pruneOrphans(px);
}

/** Paint 4-frame compact water splash for shots/hits over water (`14×14`, anchor `[0.5, 0.75]`). */
function paintV8WaterSplashSm1x(px: Px2x, frame: number): void {
  const cx = 7;
  const baseY = 10;
  const rise = [3.5, 6.2, 7.2, 5.5][frame]!;
  const spread = [2.2, 3.6, 4.8, 5.4][frame]!;

  // Base foam ring
  if (frame <= 2) {
    fillEllipse(px, cx, baseY, spread, 1.7, SEA_SPRAY);
    fillEllipse(px, cx, baseY - 0.3, spread * 0.68, 1.1, SEA_FOAM);
  }
  // Rising water jet & droplets
  if (frame <= 1) {
    fillFlameTongue(px, cx, baseY, -Math.PI * 0.5, rise, 2.0 - frame * 0.3, SEA_SPRAY);
    fillFlameTongue(px, cx, baseY - 0.5, -Math.PI * 0.5, rise * 0.8, 1.3, SEA_FOAM);
    fillEllipse(px, cx, baseY - rise * 0.72, 1.3, 1.3, SEA_WHITE);
  }
  // Side spray arcs
  if (frame >= 1) {
    const dropY = baseY - rise + (frame === 3 ? 2.5 : 0);
    const lx = Math.max(1, Math.round(cx - spread * 0.85));
    const rx = Math.min(12, Math.round(cx + spread * 0.85));
    const dy = Math.max(1, Math.round(dropY));
    px.set(lx, dy, SEA_FOAM, 255);
    px.set(lx, dy + 1, SEA_SPRAY, 235);
    px.set(rx, dy, SEA_WHITE, 255);
    px.set(rx, dy + 1, SEA_SPRAY, 235);
    if (frame === 2) {
      px.set(cx, Math.max(1, dy - 1), SEA_WHITE, 255);
      px.set(cx, Math.max(2, dy), SEA_FOAM, 255);
    }
  }
  pruneOrphans(px);
}

/**
 * Paint 6-frame dramatic flaring fountain water geyser for kills over water (`28×36`, anchor `[0.5, 0.85]`).
 * Pass 2: broad Toaplan multi-plume sea eruption flaring into twin/triple spray arcs (zero lollipop silhouette!).
 */
function paintV8WaterSplashLg1x(px: Px2x, frame: number): void {
  const cx = 14;
  const baseY = 30;
  const colH = [10, 18, 23, 25, 21, 13][frame]!;
  const ringR = [6.2, 8.8, 10.8, 12.2, 12.8, 13.0][frame]!;

  // 1. Broad turbulent foaming base collar
  if (frame <= 4) {
    fillEllipse(px, cx, baseY + 0.5, ringR, 3.8, SEA_MID);
    fillEllipse(px, cx, baseY - 0.3, ringR * 0.88, 2.9, SEA_LIT);
    fillEllipse(px, cx - 0.4, baseY - 0.8, ringR * 0.72, 2.2, SEA_SPRAY);
    fillEllipse(px, cx - 0.6, baseY - 1.1, ringR * 0.48, 1.5, SEA_FOAM);
  }

  // 2. Cohesive erupting sea wall flaring into asymmetric spray crests (Pass 3: no thin trident gaps!)
  if (frame <= 4) {
    // Central turbulent boiling body connecting the lower 65% of the fountain
    const coreH = colH * 0.68;
    const coreSteps = Math.max(5, Math.ceil(coreH * 0.7));
    for (let i = 0; i <= coreSteps; i++) {
      const t = i / coreSteps;
      const y = baseY - 1 - t * coreH;
      const w = (5.4 - frame * 0.35) * (1 - t * 0.18);
      fillEllipse(px, cx + 0.4, y, w, 2.2, SEA_MID);
      fillEllipse(px, cx, y - 0.2, w * 0.86, 1.9, SEA_LIT);
      fillEllipse(px, cx - 0.4, y - 0.3, w * 0.66, 1.6, SEA_SPRAY);
      if (t > 0.2) fillEllipse(px, cx - 0.6, y - 0.4, w * 0.45, 1.3, SEA_FOAM);
    }
    const jets: readonly (readonly [number, number, number, number])[] = [
      [0, -Math.PI * 0.5, colH, 3.6 - frame * 0.25],
      [-2.4, -Math.PI * 0.58 - frame * 0.03, colH * 0.86, 2.8 - frame * 0.2],
      [2.4, -Math.PI * 0.42 + frame * 0.03, colH * 0.88, 2.8 - frame * 0.2],
    ];
    for (const [ox, ang, len, baseR] of jets) {
      const steps = Math.max(6, Math.ceil(len));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const flare = t > 0.55 ? 1 + (t - 0.55) * 0.85 : 1 - t * 0.2;
        const jx = cx + ox + Math.cos(ang) * len * t + (ox !== 0 ? Math.sign(ox) * t * t * (2.6 + frame * 0.7) : 0);
        const jy = baseY - 1 + Math.sin(ang) * len * t + t * t * (frame >= 3 ? (frame - 2) * 2.5 : 0);
        const r = Math.max(1.1, baseR * flare);
        fillEllipse(px, jx + 0.5, jy + 0.3, r, r * 0.92, SEA_MID);
        fillEllipse(px, jx, jy, r * 0.84, r * 0.8, SEA_LIT);
        fillEllipse(px, jx - 0.4, jy - 0.2, r * 0.65, r * 0.62, SEA_SPRAY);
        if (t > 0.28) fillEllipse(px, jx - 0.5, jy - 0.3, r * 0.48, r * 0.45, SEA_FOAM);
        if (t > 0.58 && frame <= 3) fillEllipse(px, jx - 0.4, jy - 0.4, r * 0.34, r * 0.32, SEA_WHITE);
      }
    }
    // Wide crest spray clouds at fountain tips (asymmetrical, sculpted foam billows)
    if (frame >= 1 && frame <= 3) {
      const topY = baseY - colH;
      fillPuff(px, cx - 4.0 - frame * 0.6, topY + 3.2, 2.9, SEA_FOAM, frame * 1.1);
      fillPuff(px, cx + 4.0 + frame * 0.6, topY + 2.8, 2.8, SEA_FOAM, frame * 2.3);
      fillPuff(px, cx - 0.5, topY + 0.6, 3.3, SEA_WHITE, frame * 0.7);
    }
  }

  // 3. Ballistic falling spray curtains & splashing droplets (frames 2..5)
  if (frame >= 2) {
    const spreadF = (frame - 1) / 4;
    const drops: readonly (readonly [number, number])[] = [
      [-1, 0.75],
      [1, 0.78],
      [-0.65, 1.0],
      [0.65, 0.96],
      [-1.18, 0.48],
      [1.18, 0.52],
    ];
    for (const [side, hMul] of drops) {
      const dx = Math.round(cx + side * (5 + spreadF * 7.5));
      const dy = Math.round(baseY - colH * hMul + spreadF * spreadF * 15);
      if (dx >= 1 && dx < 26 && dy >= 1 && dy < 34) {
        px.set(dx, dy, SEA_WHITE, 255);
        px.set(dx, dy + 1, SEA_FOAM, 255);
        px.set(dx + (side < 0 ? 1 : -1), dy + 1, SEA_SPRAY, 230);
      }
    }
  }
  if (frame === 5) {
    for (let x = 2; x < 26; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.abs(dx);
      if (d >= 6.5 && d <= 12.5) {
        px.set(x, baseY, d < 9.5 ? SEA_FOAM : SEA_SPRAY, 225);
        if (d < 10.5) px.set(x, baseY + 1, SEA_LIT, 195);
      }
    }
  }
  if (frame <= 4) {
    applySelectiveRim(px, SEA_MID, SEA_LIT, 2, 0);
  }
  pruneOrphans(px);
}

/** Paint 4-frame expanding pixel-art water ripple ring (`32×32`, replaces vector `g.circle()`). */
function paintV8WaterRipple1x(px: Px2x, frame: number): void {
  const s = px.w;
  const cx = s * 0.5;
  const cy = s * 0.5;
  const r = [5.5, 9.0, 12.2, 14.5][frame]!;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      if (frame >= 2 && Math.sin(ang * 4 + frame) < -0.25) continue;
      if (Math.abs(d - r) <= (frame <= 1 ? 1.05 : 0.85)) {
        const lit = dx + dy < -2.0;
        const deep = dx + dy > 1.5;
        const col = lit ? SEA_WHITE : deep ? SEA_SPRAY : SEA_FOAM;
        px.set(x, y, col, frame === 3 ? 185 : lit ? 245 : 215);
      } else if (frame >= 1 && Math.abs(d - r * 0.58) <= 0.65 && Math.sin(ang * 3 - frame) > 0.1) {
        px.set(x, y, SEA_LIT, 175);
      }
    }
  }
  pruneOrphans(px);
}

/** Paint 2-frame crisp foaming V-shaped ship bow wake (`24×16`, bow points +y; foam arcs curl back along -y). */
function paintV8BowWake1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const prowY = h - 3.5;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const x = cx + side * (1.2 + t * 9.8);
      const y = prowY - t * t * 10.5 - (frame === 1 && (i & 1) === 0 ? 0.6 : 0);
      const col = t < 0.35 ? SEA_WHITE : t < 0.72 ? SEA_FOAM : SEA_SPRAY;
      const a = t < 0.75 ? 235 : 185;
      const ix = Math.round(x);
      const iy = Math.round(y);
      px.set(ix, iy, col, a);
      if (t < 0.65) px.set(ix, iy - 1, t < 0.25 ? SEA_FOAM : SEA_SPRAY, Math.round(a * 0.85));
      if (t > 0.2 && t < 0.85 && ((i + frame) & 1) === 0) {
        px.set(ix + side, iy + 1, SEA_SPRAY, 165);
      }
    }
  }
  // White foam crest right at the cutting prow
  px.set(Math.floor(cx) - 1, Math.round(prowY), SEA_WHITE, 245);
  px.set(Math.floor(cx), Math.round(prowY), SEA_WHITE, 245);
  px.set(Math.floor(cx) - 1, Math.round(prowY) + 1, SEA_FOAM, 210);
  px.set(Math.floor(cx), Math.round(prowY) + 1, SEA_FOAM, 210);
  pruneOrphans(px);
}

/** Paint 2-frame trailing foaming ship stern wake (`20×16`, trails behind stern toward -y). */
function paintV8SternWake1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  for (let y = 1; y < h - 1; y++) {
    const t = 1 - y / (h - 1); // 0 at stern (bottom), 1 far behind (top)
    const hw = 2.6 + t * 5.2;
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x + 0.5 - cx);
      if (dx > hw) continue;
      const edge = dx / hw;
      const ripple = ((y + frame * 2) % 3) === 0;
      if (edge > 0.62) {
        px.set(x, y, t < 0.45 ? SEA_FOAM : SEA_SPRAY, Math.round((1 - t * 0.55) * 220));
      } else if (t < 0.35 || ripple) {
        px.set(x, y, t < 0.25 ? SEA_WHITE : SEA_FOAM, Math.round((1 - t * 0.62) * 195));
      }
    }
  }
  pruneOrphans(px);
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Player Default Spread Shot (`wpn_spread`, Electric Aqua-Cyan, 3f pulse)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Paint a compact, high-velocity Toaplan spread bolt (`5×11` Lv1 -> `8×16` Lv6 center; `3×7` -> `6×12` side).
 * Tight rounded-bullet nose, saturated electric aqua body, short tapered plasma tail, minimal white-hot nose core,
 * and crisp `#0b0d1a` selective lower-right rim so bolts read cleanly on sand, grass, tarmac, and dark teal-navy sea
 * without carpeting the screen. Zero internal alpha holes.
 */
function paintV8SpreadBolt1x(px: Px2x, frame: number, hotVariant = false, isSide = false): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;

  const colDeep = hotVariant ? SPREAD_HOT_DEEP : SPREAD_DEEP;
  const colMid = hotVariant ? SPREAD_HOT_MID : SPREAD_MID;
  const colBody = hotVariant ? SPREAD_HOT_BODY : SPREAD_BODY;
  const colHot = hotVariant ? SPREAD_HOT_CREAM : SPREAD_HOT;

  const bodyW = w * 0.5 - 0.1;
  const mask = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    let env: number;
    if (isSide) {
      // Sleek high-velocity energy dart for side shots: crisp nose, taut body, short tapered tail
      if (t < 0.22) env = Math.sqrt(Math.max(0, t / 0.22));
      else if (t < 0.58) env = 1.0 - (t - 0.22) * 0.14;
      else env = Math.max(0.24, 0.95 - ((t - 0.58) / 0.42) * 0.71);
    } else {
      // Bold arcade plasma bolt for center shots: gleaming rounded nose, crisp vertical tube, short tapered tail
      if (t < 0.16) env = Math.sqrt(Math.max(0, t / 0.16));
      else if (t < 0.68) env = 1.0 - (t - 0.16) * 0.06 + (frame === 1 ? 0.02 : 0);
      else env = Math.max(0.24, 0.97 - ((t - 0.68) / 0.32) * 0.73);
    }
    const hw = Math.max(isSide ? 0.75 : 0.9, bodyW * Math.min(1, env));
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > hw) continue;
      mask[y * w + x] = 1;

      const u = Math.abs(dx) / Math.max(0.75, hw);
      const tailFade = t > 0.64 ? (t - 0.64) / 0.36 : 0;
      const shade = Math.max(0, Math.min(1, u * 0.58 + (dx > 0 ? 0.28 : -0.14) + tailFade * 0.92));

      let col: number;
      if (shade > 0.78) col = colDeep;
      else if (shade > 0.42) col = colMid;
      else col = colBody;
      px.set(x, y, col, 255);
    }
  }

  // Gleaming upper specular cap (classic Toaplan top highlight, ~12–15% pure white area)
  const coreX = Math.max(0, Math.min(w - 1, Math.floor(cx - (w >= 7 ? 1.0 : 0.5))));
  const coreW = !isSide && w >= 7 ? 2 : 1;
  const coreY0 = Math.max(1, Math.floor(h * 0.08));
  const coreY1 = Math.min(h - 3, Math.floor(h * (frame === 2 ? 0.46 : frame === 1 ? 0.42 : 0.38)));
  for (let y = coreY0; y <= coreY1; y++) {
    for (let dx = 0; dx < coreW; dx++) {
      const x = coreX + dx;
      if (x < 0 || x >= w || mask[y * w + x] === 0) continue;
      const isPeak = dx === 0 && y <= Math.floor(h * 0.28);
      if (isPeak) {
        px.set(x, y, SPREAD_WHITE, 255);
        px.setEmissive(x, y, 88);
      } else {
        px.set(x, y, colHot, 255);
        px.setEmissive(x, y, 36);
      }
    }
  }

  // Selective rim: center bolts (vertical, never rotated) get crisp #0b0d1a on right/bottom edge;
  // side bolts (rotated along velocity) use deep teal #00445e on the flank + tight #0b0d1a tail anchor
  // so rotation stays smooth while still cutting cleanly over bright sand.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (mask[idx] === 0) continue;
      const nUp = y > 0 && mask[idx - w]! > 0;
      const nDn = y + 1 < h && mask[idx + w]! > 0;
      const nLt = x > 0 && mask[idx - 1]! > 0;
      const nRt = x + 1 < w && mask[idx + 1]! > 0;
      if (nUp && nDn && nLt && nRt) continue;
      const isLowerRight = (!nDn && y >= Math.floor(h * 0.48)) || (!nRt && x >= Math.floor(w * 0.5) && y >= 2);
      if (isLowerRight) {
        const useBlack = !isSide || (!nDn && y >= Math.floor(h * 0.65));
        px.set(x, y, useBlack ? SPREAD_RIM : colDeep, 255);
        px.setEmissive(x, y, 0);
      } else if (!nLt && y >= Math.floor(h * 0.40)) {
        px.set(x, y, colDeep, 255);
        px.setEmissive(x, y, 0);
      }
    }
  }
  pruneOrphans(px);
}

/** Paint 3-frame compact outer horizon energy dart-chevron (`7×7` lo, `8×8` hi): solid bright nose + short forked tail, crisp at any wide flank angle. */
function paintV8SpreadCrescent1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const mask = new Uint8Array(w * h);

  // Compact pointed plasma arrowhead: solid 3–4 px wide nose tapering into a crisp short notched tail
  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    let hw: number;
    if (t < 0.38) hw = w * 0.46 * (0.25 + 0.75 * (t / 0.38));
    else if (t < 0.72) hw = w * 0.46 * (1.0 - (t - 0.38) * 0.42);
    else hw = w * 0.46 * Math.max(0.22, 0.85 - ((t - 0.72) / 0.28) * 0.63);
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > hw) continue;
      // Subtle center notch on the very last row for a fast dart silhouette
      if (y === h - 1 && Math.abs(dx) < 0.65) continue;
      mask[y * w + x] = 1;
      const u = Math.abs(dx) / Math.max(0.8, hw);
      const shade = u * 0.55 + (dx > 0 ? 0.22 : -0.10) + (t > 0.60 ? (t - 0.60) * 1.1 : 0);
      const col = shade > 0.76 ? SPREAD_DEEP : shade > 0.42 ? SPREAD_MID : SPREAD_BODY;
      px.set(x, y, col, 255);
    }
  }
  // Crisp white-hot leading nose core (2 px vertical glint)
  const coreX = Math.floor(cx - 0.5);
  const yEnd = frame === 1 ? 3 : 2;
  for (let y = 1; y <= yEnd; y++) {
    if (mask[y * w + coreX]) {
      px.set(coreX, y, y === 1 ? SPREAD_WHITE : SPREAD_HOT, 255);
      px.setEmissive(coreX, y, y === 1 ? 85 : 38);
    }
  }
  // Clean deep-teal border + tiny dark trailing edge anchor (pops over sand & sea without jagged rotation)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (mask[idx] === 0) continue;
      const nDn = y + 1 < h && mask[idx + w]! > 0;
      const nRt = x + 1 < w && mask[idx + 1]! > 0;
      if (!nDn && y >= Math.floor(h * 0.55)) {
        px.set(x, y, SPREAD_RIM, 255);
        px.setEmissive(x, y, 0);
      } else if (!nRt && x >= Math.floor(w * 0.55) && y >= 2) {
        px.set(x, y, SPREAD_DEEP, 255);
        px.setEmissive(x, y, 0);
      }
    }
  }
  pruneOrphans(px);
}

/** Paint 2-frame compact shrapnel flak bolt (`5×5`, Electric Aqua diamond-bolt). */
function paintV8SpreadFlak1x(px: Px2x, frame: number): void {
  const cx = 2.5;
  const cy = 2.5;
  fillEllipse(px, cx, cy, 2.0, 2.2, SPREAD_MID);
  fillEllipse(px, cx - 0.25, cy - 0.25, 1.4, 1.5, SPREAD_BODY, 45);
  px.set(2, frame === 0 ? 2 : 1, SPREAD_WHITE, 255);
  px.setEmissive(2, frame === 0 ? 2 : 1, 85);
  applySelectiveRim(px, SPREAD_RIM, SPREAD_DEEP);
  pruneOrphans(px);
}

/** Paint 3-frame compact nose-tip spread muzzle glint (`t1` 6×4, `t2` 8×5, `t3` 10×6, anchor `[0.5, 1]`). Rim-free luminous spark clear of the nose. */
function paintV8SpreadMuzzle1x(px: Px2x, frame: number, tier: 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const baseY = h - 0.5;
  const pulse = frame === 1 ? 1.05 : frame === 2 ? 0.78 : 0.92;
  const rx = w * 0.42 * pulse;
  const ry = h * 0.55 * pulse;
  fillEllipse(px, cx, baseY - ry * 0.55, rx, ry, SPREAD_BODY, 55);
  if (tier >= 2) {
    // Crisp twin-port nose spark flare
    fillEllipse(px, cx - w * 0.22, baseY - h * 0.35, 1.3 * pulse, 1.6 * pulse, SPREAD_HOT, 75);
    fillEllipse(px, cx + w * 0.22, baseY - h * 0.35, 1.3 * pulse, 1.6 * pulse, SPREAD_HOT, 75);
  }
  fillEllipse(px, cx, baseY - ry * 0.45, Math.max(1.1, rx * 0.55), Math.max(0.9, ry * 0.52), SPREAD_HOT, 80);
  fillEllipse(px, cx, baseY - ry * 0.38, Math.max(0.7, rx * 0.28), Math.max(0.6, ry * 0.30), SPREAD_WHITE, 110);
  pruneOrphans(px);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public v0.8 1× FX Bakery Entry Point
// ─────────────────────────────────────────────────────────────────────────────

/** Solid dark backing disc (`26×26`, r=11); the renderer draws it semi-transparent so pickups separate from bright terrain. */
function paintV8PickupBack1x(px: Px2x): void {
  const c = px.w * 0.5;
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      if (Math.hypot(x + 0.5 - c, y + 0.5 - c) <= 11) px.set(x, y, 0x0b0d1a, 255);
    }
  }
}

/** Bright pulsing ring (`26×26`): white-gold band breathing r=10..12 with four sparkle ticks that step around it. */
function paintV8PickupRing1x(px: Px2x, frame: number): void {
  const c = px.w * 0.5;
  const r = [10, 11, 12, 11][frame]!;
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (Math.abs(d - r) <= 0.75) px.set(x, y, frame === 2 ? 0xffffff : 0xfff0a0, 255);
    }
  }
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + (frame * Math.PI) / 8;
    const sx = Math.round(c - 0.5 + Math.cos(a) * r);
    const sy = Math.round(c - 0.5 + Math.sin(a) * r);
    for (const [ox, oy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = sx + ox;
      const y = sy + oy;
      if (x >= 0 && y >= 0 && x < px.w && y < px.h) px.set(x, y, 0xffffff, 255);
    }
  }
}

function bake1x(
  out: Map<string, BakedSprite2x>,
  id: V8FxSpriteId,
  w: number,
  h: number,
  layer: RenderLayerId,
  paint: (px: Px2x) => void,
  anchorX = 0.5,
  anchorY = 0.5,
): void {
  const px = new Px2x(w, h, false);
  paint(px);
  out.set(id, px.finalize(id, layer, anchorX, anchorY, 1, false));
}

/** Bake all v0.8 1× FX & player spread sprites (flamer, explosions, aftermath, small FX, spread bolts). */
export function bakeV8FxSprites1x(): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();

  // 1. Flamethrower 8-frame scrolling scalloped ribbons (p1 R2: thin 9 px side streams ~half of Lv6 twin center,
  // clean 11/12/13 px center tiers so twin Lv6 center streams kiss cleanly without slicing a dark seam through the white core)
  for (let f = 0; f < 8; f++) {
    bake1x(out, V8_FLAMER_THIN_IDS[f]!, 9, 44, 'L4_PlayerFire', (px) => paintV8FlamerRibbon1x(px, f, 0));
    bake1x(out, V8_FLAMER_MED_IDS[f]!, 11, 44, 'L4_PlayerFire', (px) => paintV8FlamerRibbon1x(px, f, 1));
    bake1x(out, V8_FLAMER_WIDE_IDS[f]!, 12, 44, 'L4_PlayerFire', (px) => paintV8FlamerRibbon1x(px, f, 2));
    bake1x(out, V8_FLAMER_MAX_IDS[f]!, 13, 44, 'L4_PlayerFire', (px) => paintV8FlamerRibbon1x(px, f, 3));
  }

  // 2. Flamethrower 4-frame boiling crowns at tip (p1: compact 14/18/24 px)
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_FLAMER_CROWN_LO_IDS[f]!, 14, 14, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'lo'));
    bake1x(out, V8_FLAMER_CROWN_HI_IDS[f]!, 18, 18, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'hi'));
    bake1x(out, V8_FLAMER_CROWN_SUPER_IDS[f]!, 24, 24, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'super'));
  }

  // 3. Flamethrower 3-frame compact aircraft nozzle flares (<= 6 px tall) & wingtip ignition sparks (6×6)
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_FLAMER_MUZZLE_T1_IDS[f]!, 8, 6, 'L4_PlayerFire', (px) => paintV8FlamerMuzzle1x(px, f, 1), 0.5, 1);
    bake1x(out, V8_FLAMER_MUZZLE_T2_IDS[f]!, 10, 6, 'L4_PlayerFire', (px) => paintV8FlamerMuzzle1x(px, f, 2), 0.5, 1);
    bake1x(out, V8_FLAMER_MUZZLE_T3_IDS[f]!, 12, 6, 'L4_PlayerFire', (px) => paintV8FlamerMuzzle1x(px, f, 3), 0.5, 1);
    bake1x(out, V8_FLAMER_BULB_IDS[f]!, 6, 6, 'L4_PlayerFire', (px) => paintV8FlamerBulb1x(px, f));
  }
  bakeX2V8FxSprites1x(out); // x2: torch gouts + overhaul variants
  bakeP1V8FxSprites1x(out); // p1: wing pods, afterburners, steam jets, ordnance, wingman shots

  // 4. Native-size explosions: small 24×24 (8f), medium 44×44 (10f), large 72×72 (12f)
  for (let f = 0; f < 8; f++) {
    bake1x(out, V8_EXP_SM_IDS[f]!, 24, 24, 'L5_ExplosionsPickups', (px) => paintV8Explosion1x(px, f, 8, SM_TRACKS, 'sm'));
  }
  for (let f = 0; f < 10; f++) {
    bake1x(out, V8_EXP_MD_IDS[f]!, 44, 44, 'L5_ExplosionsPickups', (px) => paintV8Explosion1x(px, f, 10, MD_TRACKS, 'md'));
  }
  for (let f = 0; f < 12; f++) {
    bake1x(out, V8_EXP_LG_IDS[f]!, 72, 72, 'L5_ExplosionsPickups', (px) => paintV8Explosion1x(px, f, 12, LG_TRACKS, 'lg'));
  }

  // 5. Opaque ground craters (12, 20, 28, 40 px) & water oil slicks (20, 28, 40 px)
  bake1x(out, 'v8_crater_12', 12, 12, 'L1_GroundFX', (px) => paintV8Crater1x(px, 12));
  bake1x(out, 'v8_crater_20', 20, 20, 'L1_GroundFX', (px) => paintV8Crater1x(px, 20));
  bake1x(out, 'v8_crater_28', 28, 28, 'L1_GroundFX', (px) => paintV8Crater1x(px, 28));
  bake1x(out, 'v8_crater_40', 40, 40, 'L1_GroundFX', (px) => paintV8Crater1x(px, 40));
  bake1x(out, 'v8_water_slick_20', 20, 20, 'L1_GroundFX', (px) => paintV8WaterSlick1x(px, 20));
  bake1x(out, 'v8_water_slick_28', 28, 28, 'L1_GroundFX', (px) => paintV8WaterSlick1x(px, 28));
  bake1x(out, 'v8_water_slick_40', 40, 40, 'L1_GroundFX', (px) => paintV8WaterSlick1x(px, 40));

  // 6. 4-frame fire (12×14) & 4-frame pixel-art smoke puffs (12×12 small, 20×20 large)
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_FIRE_IDS[f]!, 12, 14, 'L5_ExplosionsPickups', (px) => paintV8Fire1x(px, f), 0.5, 0.85);
    bake1x(out, V8_SMOKE_SM_IDS[f]!, 12, 12, 'L1_GroundFX', (px) => paintV8SmokePuff1x(px, f, false));
    bake1x(out, V8_SMOKE_LG_IDS[f]!, 20, 20, 'L1_GroundFX', (px) => paintV8SmokePuff1x(px, f, true));
  }

  // 7. Enemy muzzle flashes (3f × 2 sizes), directional streak sparks, 3f hit flash
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_ENEMY_MUZZLE_SM_IDS[f]!, 10, 12, 'L5_ExplosionsPickups', (px) => paintV8EnemyMuzzle1x(px, f, false), 0.5, 0.85);
    bake1x(out, V8_ENEMY_MUZZLE_LG_IDS[f]!, 16, 20, 'L5_ExplosionsPickups', (px) => paintV8EnemyMuzzle1x(px, f, true), 0.5, 0.85);
    bake1x(out, V8_HIT_FLASH_IDS[f]!, 12, 12, 'L5_ExplosionsPickups', (px) => paintV8HitFlash1x(px, f));
  }
  bake1x(out, 'v8_fx_spark_sm', 3, 7, 'L5_ExplosionsPickups', paintV8SparkStreak1x);
  bake1x(out, 'v8_fx_spark_lg', 3, 11, 'L5_ExplosionsPickups', paintV8SparkStreak1x);

  // 8. 4 tumbling debris shard types × 4 frames
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_DEBRIS_PLATE_IDS[f]!, 10, 10, 'L5_ExplosionsPickups', (px) => paintV8Debris1x(px, 'plate', f));
    bake1x(out, V8_DEBRIS_GIRDER_IDS[f]!, 10, 10, 'L5_ExplosionsPickups', (px) => paintV8Debris1x(px, 'girder', f));
    bake1x(out, V8_DEBRIS_SHARD_IDS[f]!, 10, 10, 'L5_ExplosionsPickups', (px) => paintV8Debris1x(px, 'shard', f));
    bake1x(out, V8_DEBRIS_CAP_IDS[f]!, 10, 10, 'L5_ExplosionsPickups', (px) => paintV8Debris1x(px, 'cap', f));
  }

  // 9. 5-frame ground/heavy shockwave ring (10 ticks @ 2t/f)
  for (let f = 0; f < 5; f++) {
    bake1x(out, V8_SHOCKWAVE_IDS[f]!, 64, 64, 'L5_ExplosionsPickups', (px) => paintV8Shockwave1x(px, f));
  }

  // 10. Water splash (4f small, 6f large) & 4f pixel water ripple
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_WATER_SPLASH_SM_IDS[f]!, 14, 14, 'L5_ExplosionsPickups', (px) => paintV8WaterSplashSm1x(px, f), 0.5, 0.75);
    bake1x(out, V8_WATER_RIPPLE_IDS[f]!, 32, 32, 'L1_GroundFX', (px) => paintV8WaterRipple1x(px, f));
  }
  for (let f = 0; f < 6; f++) {
    bake1x(out, V8_WATER_SPLASH_LG_IDS[f]!, 28, 36, 'L5_ExplosionsPickups', (px) => paintV8WaterSplashLg1x(px, f), 0.5, 0.85);
  }
  for (let f = 0; f < 2; f++) {
    bake1x(out, V8_BOW_WAKE_IDS[f]!, 24, 16, 'L1_GroundFX', (px) => paintV8BowWake1x(px, f), 0.5, 0.78);
    bake1x(out, V8_STERN_WAKE_IDS[f]!, 20, 16, 'L1_GroundFX', (px) => paintV8SternWake1x(px, f), 0.5, 0.9);
  }

  // 10b. Pickup visibility plate (dark backing disc + 4-frame pulsing ring)
  bake1x(out, V8_PICKUP_BACK_ID, 26, 26, 'L5_ExplosionsPickups', (px) => paintV8PickupBack1x(px));
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_PICKUP_RING_IDS[f]!, 26, 26, 'L5_ExplosionsPickups', (px) => paintV8PickupRing1x(px, f));
  }

  // 11. Compact, punchy Electric Aqua-Cyan player spread shots (`wpn_spread`, 3f pulse, 5×11 -> 8×16 center; 3×7 -> 6×12 side)
  const centerDims: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6, readonly [number, number]>> = {
    1: [5, 11],
    2: [6, 12],
    3: [6, 13],
    4: [7, 14],
    5: [7, 15],
    6: [8, 16],
  };
  const sideDims: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6, readonly [number, number]>> = {
    1: [3, 7],
    2: [4, 8],
    3: [4, 9],
    4: [5, 10],
    5: [5, 11],
    6: [6, 12],
  };
  for (const lv of [1, 2, 3, 4, 5, 6] as const) {
    const [cw, ch] = centerDims[lv];
    const [sw, sh] = sideDims[lv];
    for (let f = 0; f < 3; f++) {
      bake1x(out, V8_SPREAD_CENTER_IDS[lv][f]!, cw, ch, 'L4_PlayerFire', (px) => paintV8SpreadBolt1x(px, f, false, false));
      bake1x(out, V8_SPREAD_SIDE_IDS[lv][f]!, sw, sh, 'L4_PlayerFire', (px) => paintV8SpreadBolt1x(px, f, false, true));
    }
  }
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_SPREAD_CRESCENT_LO_IDS[f]!, 7, 7, 'L4_PlayerFire', (px) => paintV8SpreadCrescent1x(px, f));
    bake1x(out, V8_SPREAD_CRESCENT_HI_IDS[f]!, 8, 8, 'L4_PlayerFire', (px) => paintV8SpreadCrescent1x(px, f));
    bake1x(out, V8_SPREAD_HOT_IDS[f]!, 8, 16, 'L4_PlayerFire', (px) => paintV8SpreadBolt1x(px, f, true, false));
    bake1x(out, V8_SPREAD_MUZZLE_T1_IDS[f]!, 6, 4, 'L4_PlayerFire', (px) => paintV8SpreadMuzzle1x(px, f, 1), 0.5, 1);
    bake1x(out, V8_SPREAD_MUZZLE_T2_IDS[f]!, 8, 5, 'L4_PlayerFire', (px) => paintV8SpreadMuzzle1x(px, f, 2), 0.5, 1);
    bake1x(out, V8_SPREAD_MUZZLE_T3_IDS[f]!, 10, 6, 'L4_PlayerFire', (px) => paintV8SpreadMuzzle1x(px, f, 3), 0.5, 1);
  }
  for (let f = 0; f < 2; f++) {
    bake1x(out, V8_SPREAD_FLAK_IDS[f]!, 5, 5, 'L4_PlayerFire', (px) => paintV8SpreadFlak1x(px, f));
  }

  bakeV8BeamSeekerSprites1x(out); // x1

  return out;
}

// ═════════════════════════════════════════════════════════════════════════════
// p1 BEGIN — v0.8 1× replacements for remaining legacy sprites (#16):
// wing_pod_lv2..6, fx_afterburner_0..2, fx_steam_jet_0..2, ordnance_*, wingman shots
// ═════════════════════════════════════════════════════════════════════════════

const P1_GOLD_DARK = 0x9c6b12;
const P1_GOLD_MID = 0xdba024;
const P1_GOLD_HI = 0xffe478;
const P1_ICE_DARK = 0x628098;
const P1_ICE_MID = 0xa8cbe0;
const P1_ICE_HI = 0xe8f6ff;
const P1_STEAM_DARK = 0x526274;
const P1_STEAM_MID = 0x7e92a6;
const P1_STEAM_LIT = 0xb2c4d4;
const P1_STEAM_HI = 0xd6e2ec; // muted cool mist (never #ffffff)

/** 1× armored wing weapon pod (`5×7` Lv2 → `7×10` Lv6, L3_AirUnits). */
function paintP1WingPod1x(px: Px2x, level: 2 | 3 | 4 | 5 | 6): void {
  const w = px.w;
  const h = px.h;
  const cx = Math.floor(w * 0.5);
  // Twin or single gun barrel tip at top
  if (level >= 5) {
    px.set(cx - 1, 0, DEB_STEEL_HI, 255);
    px.set(cx + 1, 0, DEB_STEEL_MID, 255);
    px.set(cx - 1, 1, DEB_STEEL_LIT, 255);
    px.set(cx + 1, 1, DEB_STEEL_DARK, 255);
  } else {
    px.set(cx, 0, DEB_STEEL_HI, 255);
    px.set(cx, 1, DEB_STEEL_MID, 255);
  }
  // Armored sponson housing (top-left lit, lower-right shaded)
  const bodyTop = 2;
  const bodyBot = h - 2;
  for (let y = bodyTop; y <= bodyBot; y++) {
    const taper = y === bodyTop || y === bodyBot ? 1 : 0;
    for (let x = taper; x < w - taper; x++) {
      const lit = x < cx || y === bodyTop;
      const col = lit ? (x === taper && y <= bodyTop + 2 ? DEB_STEEL_HI : DEB_STEEL_LIT) : x >= w - 1 - taper ? DEB_STEEL_DARK : DEB_STEEL_MID;
      px.set(x, y, col, 255);
    }
  }
  // Tier livery accent: red/amber stripe at Lv3–4, gold overdrive trim + bright intake pip at Lv5–6
  if (level >= 5) {
    for (let x = 1; x < w - 1; x++) {
      px.set(x, bodyTop + 1, x < cx ? P1_GOLD_HI : P1_GOLD_MID, 255);
      if (level === 6) px.set(x, bodyBot - 1, x < cx ? P1_GOLD_MID : P1_GOLD_DARK, 255);
    }
    px.set(cx, bodyTop + 3, level === 6 ? SPREAD_HOT : P1_GOLD_HI, 255);
  } else if (level >= 3) {
    px.set(cx, bodyTop + 1, level === 4 ? DEB_RED_LIT : P1_GOLD_MID, 255);
    if (cx > 1) px.set(cx - 1, bodyTop + 1, DEB_RED_LIT, 255);
  }
  applySelectiveRim(px, OUTLINE_DARK, DEB_STEEL_DARK);
  pruneOrphans(px);
}

/** 1× cobalt-cyan jet/dash afterburner plume (`7×11`, anchor `[0.5, 0.0]`, L3_AirUnits, emissive). */
function paintP1Afterburner1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const len = [9.5, 10.6, 8.2][frame]!;
  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / len;
    if (t > 1) continue;
    const hw = (w * 0.45) * (t < 0.25 ? 0.8 + 0.2 * (t / 0.25) : Math.pow(Math.max(0, 1 - (t - 0.25) / 0.75), 0.9));
    for (let x = 0; x < w; x++) {
      const adx = Math.abs(x + 0.5 - cx);
      if (adx > hw) continue;
      const u = adx / Math.max(0.7, hw) + t * 0.75;
      if (u < 0.42) {
        px.set(x, y, SPREAD_WHITE, 255);
        px.setEmissive(x, y, SPREAD_WHITE, 235);
      } else if (u < 0.72) {
        px.set(x, y, SPREAD_HOT, 255);
        px.setEmissive(x, y, SPREAD_HOT, 165);
      } else if (u < 1.05) {
        px.set(x, y, SPREAD_BODY, 255);
        px.setEmissive(x, y, SPREAD_BODY, 80);
      } else {
        px.set(x, y, SEA_LIT, 255);
      }
    }
  }
  pruneOrphans(px);
}

/** 1× pressurized steam jet (`14×10`, L5_ExplosionsPickups, muted cool slate-mist ramp, never #ffffff). */
function paintP1SteamJet1x(px: Px2x, frame: number): void {
  const cy = px.h * 0.5;
  const lobes: readonly (readonly [number, number, number])[] =
    frame === 0
      ? [[2.5, cy, 2.0], [5.5, cy - 0.4, 2.6], [8.8, cy + 0.2, 2.8]]
      : frame === 1
        ? [[2.4, cy, 1.9], [5.6, cy + 0.4, 2.9], [9.4, cy - 0.5, 3.2], [11.2, cy + 0.8, 2.2]]
        : [[3.2, cy - 0.3, 2.2], [7.0, cy + 0.5, 3.2], [10.4, cy - 0.4, 3.3], [11.5, cy + 1.4, 2.1]];
  for (const [lx, ly, r] of lobes) {
    fillPuff(px, lx + 0.5, ly + 0.5, r, P1_STEAM_DARK, frame * 1.3 + lx);
    fillPuff(px, lx, ly, r * 0.88, P1_STEAM_MID, frame * 1.3 + lx + 0.5);
    fillPuff(px, lx - 0.4, ly - 0.5, r * 0.66, P1_STEAM_LIT, frame * 1.3 + lx + 1.0);
    fillEllipse(px, lx - 0.6, ly - 0.7, r * 0.36, r * 0.34, P1_STEAM_HI);
  }
  pruneOrphans(px);
}

/** 1× destructible enemy ordnance missile (`10×18`, L5, points down +y, ice-white warhead collar, never magenta/amber). */
function paintP1OrdnanceMissile1x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  // Swept steel tail fins near top (y = 2..6)
  for (let y = 2; y <= 6; y++) {
    const finHW = 1.6 + (y - 2) * 0.75;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) <= finHW) px.set(x, y, dx < 0 ? DEB_STEEL_MID : DEB_STEEL_DARK, 255);
    }
  }
  // Cylindrical armored fuselage (y = 1..16, pointed nose at bottom y = 13..16)
  for (let y = 1; y < h - 1; y++) {
    const hw = y >= 13 ? Math.max(0.7, 2.3 * (1 - (y - 12.5) / 4.5)) : 2.3;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > hw) continue;
      let col: number;
      if (y >= 11 && y <= 15) {
        // Ice-white / ice-blue warhead nose band
        col = dx < -0.4 ? P1_ICE_HI : dx < 0.7 ? P1_ICE_MID : P1_ICE_DARK;
      } else if (y === 9 || y === 10) {
        col = dx < 0 ? DEB_STEEL_HI : DEB_STEEL_MID;
      } else {
        col = dx < -0.6 ? DEB_STEEL_LIT : dx < 0.8 ? DEB_STEEL_MID : DEB_STEEL_DARK;
      }
      px.set(x, y, col, 255);
    }
  }
  applySelectiveRim(px, OUTLINE_DARK, DEB_DARK_MID);
  pruneOrphans(px);
}

/** 1× destructible enemy spiked contact mine (`16×16`, L5, dark iron hull + 8 contact horns + ice-cyan core). */
function paintP1OrdnanceMine1x(px: Px2x): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  // 8 protruding contact horns
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    for (let r = 4.5; r <= 7.2; r += 0.7) {
      const x = Math.floor(cx + Math.cos(a) * r);
      const y = Math.floor(cy + Math.sin(a) * r);
      if (x >= 0 && y >= 0 && x < px.w && y < px.h) {
        px.set(x, y, r > 6.3 ? P1_ICE_MID : Math.cos(a) + Math.sin(a) < 0 ? DEB_STEEL_LIT : DEB_STEEL_DARK, 255);
      }
    }
  }
  // Armored octagonal iron casing
  fillEllipse(px, cx, cy, 5.2, 5.2, DEB_DARK_MID);
  fillEllipse(px, cx - 0.5, cy - 0.5, 4.4, 4.4, DEB_STEEL_DARK);
  fillEllipse(px, cx - 1.1, cy - 1.1, 3.0, 3.0, DEB_STEEL_MID);
  fillEllipse(px, cx - 1.6, cy - 1.6, 1.5, 1.5, DEB_STEEL_LIT);
  // Central ice-white/cyan arming lamp (zero magenta/amber)
  fillEllipse(px, cx, cy, 2.0, 2.0, P1_ICE_DARK);
  fillEllipse(px, cx - 0.3, cy - 0.3, 1.4, 1.4, P1_ICE_MID);
  px.set(Math.floor(cx - 0.5), Math.floor(cy - 0.5), P1_ICE_HI, 255);
  applySelectiveRim(px, OUTLINE_DARK, DEB_DARK_MID);
  pruneOrphans(px);
}

/** 1× destructible enemy heavy artillery rocket (`14×22`, L5, points down +y, olive-steel hull + ice-white warhead). */
function paintP1OrdnanceHeavyRocket1x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  // Wide cruciform stabilizer fins (y = 2..8)
  for (let y = 2; y <= 8; y++) {
    const finHW = 2.4 + (y - 2) * 0.72;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) <= finHW) px.set(x, y, dx < 0 ? DEB_STEEL_LIT : DEB_STEEL_DARK, 255);
    }
  }
  // Thick rocket body (y = 1..20)
  for (let y = 1; y < h - 1; y++) {
    const hw = y >= 15 ? Math.max(0.8, 3.5 * Math.sqrt(Math.max(0, 1 - (y - 14.5) / 6.2))) : 3.4;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > hw) continue;
      let col: number;
      if (y >= 14) {
        col = dx < -0.6 ? P1_ICE_HI : dx < 1.0 ? P1_ICE_MID : P1_ICE_DARK;
      } else if (y === 12 || y === 13) {
        col = dx < 0 ? DEB_STEEL_HI : DEB_STEEL_MID;
      } else {
        // Cool olive-green casing ramp (clear of the amber band under tritanopia as well as raw/CVD).
        col = dx < -1.0 ? 0x5e763c : dx < 1.0 ? 0x445a30 : DEB_OLIVE_DARK;
      }
      px.set(x, y, col, 255);
    }
  }
  applySelectiveRim(px, OUTLINE_DARK, DEB_DARK_MID);
  pruneOrphans(px);
}

/** 1× compact Point-Defense wingman dart (`5×9`) or homing mini-missile (`7×11`) on L4. */
function paintP1WingmanShot1x(px: Px2x, missile: boolean): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    const hw = missile
      ? t < 0.25
        ? 0.7 + 1.2 * (t / 0.25)
        : t > 0.68 && t < 0.9
          ? 2.8
          : 1.6
      : t < 0.28
        ? 0.6 + 1.2 * (t / 0.28)
        : Math.max(0.6, 1.8 * (1 - (t - 0.28) * 0.7));
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > hw) continue;
      const col =
        t < 0.3
          ? SPREAD_WHITE
          : t < 0.65
            ? dx < 0
              ? SPREAD_HOT
              : SPREAD_BODY
            : missile && Math.abs(dx) > 1.7
              ? DEB_STEEL_DARK
              : SPREAD_MID;
      px.set(x, y, col, 255);
      if (col === SPREAD_WHITE) px.setEmissive(x, y, SPREAD_WHITE, 210);
      else if (col === SPREAD_HOT) px.setEmissive(x, y, SPREAD_HOT, 110);
    }
  }
  applySelectiveRim(px, OUTLINE_DARK, SPREAD_DEEP);
  pruneOrphans(px);
}

function bakeP1V8FxSprites1x(out: Map<string, BakedSprite2x>): void {
  const podDims: Readonly<Record<2 | 3 | 4 | 5 | 6, readonly [number, number]>> = {
    2: [5, 7],
    3: [5, 8],
    4: [6, 8],
    5: [6, 9],
    6: [7, 10],
  };
  for (const lv of [2, 3, 4, 5, 6] as const) {
    const [pw, ph] = podDims[lv];
    bake1x(out, V8_WING_POD_IDS[lv], pw, ph, 'L3_AirUnits', (px) => paintP1WingPod1x(px, lv));
  }
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_AFTERBURNER_IDS[f]!, 7, 11, 'L3_AirUnits', (px) => paintP1Afterburner1x(px, f), 0.5, 0.0);
    bake1x(out, V8_STEAM_JET_IDS[f]!, 14, 10, 'L5_ExplosionsPickups', (px) => paintP1SteamJet1x(px, f));
  }
  bake1x(out, V8_ORDNANCE_IDS.missile, 10, 18, 'L5_ExplosionsPickups', paintP1OrdnanceMissile1x);
  bake1x(out, V8_ORDNANCE_IDS.mine, 16, 16, 'L5_ExplosionsPickups', paintP1OrdnanceMine1x);
  bake1x(out, V8_ORDNANCE_IDS.heavy_rocket, 14, 22, 'L5_ExplosionsPickups', paintP1OrdnanceHeavyRocket1x);
  bake1x(out, V8_WINGMAN_SHOT_IDS[0], 5, 9, 'L4_PlayerFire', (px) => paintP1WingmanShot1x(px, false));
  bake1x(out, V8_WINGMAN_SHOT_IDS[1], 7, 11, 'L4_PlayerFire', (px) => paintP1WingmanShot1x(px, true));
}
// p1 END

// ═════════════════════════════════════════════════════════════════════════════
// x1 BEGIN — PL-7 Prism Lancer (`wpn_beam`) + VX-5 Volt Wasp (`wpn_seeker`) painters & baker (wave 4, task x1)
//
// BEAM: solid plasma column (no hollow rails), white-hot core, emerald→jade body, selective dark rim
//   (#0b0d1a on the shadow/right side, deep emerald on the lit/left side). 52 px segments on a 42 px sim pitch.
//   The energy pulse pattern has period 24 px and steps 6 px per frame with `frame = ageTicks & 3`: adjacent
//   segments (3 ticks apart, 42 px apart) are then exactly in phase (42 + 6 ≡ 0 mod 24), so the column reads as one
//   unbroken stream whose chevrons climb ~8 px/tick on screen.
// SEEKER: missiles rasterised per heading (16 × 22.5°) so the key light stays top-left and the dark outline stays
//   on the lower-right whatever the heading; 2 thruster frames; sprite trail puffs; compact lock/impact burst.
// ═════════════════════════════════════════════════════════════════════════════

const X1_BM_RIM = OUTLINE_DARK; // #0b0d1a shadow-side rim
const X1_BM_EDGE = WEAPON.beam.edge; // #0a5a2a lit-side rim
const X1_BM_DEEP = WEAPON.beam.dark; // #12a850
const X1_BM_BODY = 0x3cf59a; // jade body (ΔE00 ≥ 18 vs every terrain / weapon reference, see agents/graphics-review/wave4/x1)
const X1_BM_HOT = WEAPON.beam.core; // #b8ffd4
const X1_BM_PULSE = WEAPON.beam.hot; // #e8fff0
const X1_BM_WHITE = 0xffffff;

/** Logical height of every beam lane segment (sim pitch is 42 px: 10 px overlap). */
export const V8_BEAM_SEGMENT_H = 52;
/** Energy-pulse period (px) and per-frame step (px): `(42 + STEP) % PERIOD === 0` keeps segments in phase. */
export const V8_BEAM_PATTERN_PERIOD = 24;
export const V8_BEAM_PATTERN_STEP = 6;
/** Core column width per level (logical px, odd so the white spine is one centred px). Lv 2 fires twin 5 px cores 10 px apart. */
export const V8_BEAM_CORE_WIDTHS: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6, number>> = { 1: 7, 2: 5, 3: 9, 4: 13, 5: 15, 6: 19 };

function x1BeamPulse(y: number, d: number, frame: number): number {
  const raw = (y - d * 0.9 - frame * V8_BEAM_PATTERN_STEP) % V8_BEAM_PATTERN_PERIOD;
  const p = (raw + V8_BEAM_PATTERN_PERIOD) % V8_BEAM_PATTERN_PERIOD / V8_BEAM_PATTERN_PERIOD;
  if (p < 0.34) return 1 - p / 0.34; // sharp leading edge on top, fading tail below: chevron climbs
  if (p > 0.55 && p < 0.8) return -0.6; // thinner trough between pulses
  return 0;
}

function x1SetBeam(px: Px2x, x: number, y: number, col: number): void {
  px.set(x, y, col, 255);
  // Round 3: the additive pass washed the jade body to mint at Lv6 — keep the glow on the spine, barely on the hot band.
  if (col === X1_BM_WHITE) px.setEmissive(x, y, X1_BM_WHITE, 190);
  else if (col === X1_BM_PULSE) px.setEmissive(x, y, X1_BM_HOT, 70);
  else if (col === X1_BM_HOT) px.setEmissive(x, y, X1_BM_HOT, 40);
}

/**
 * Beam lane column (`w × 52`). `variant`: 'core' (white-hot spine), 'rail' (RAILBEAM: + twin hot rail lines just
 * inside the rim), 'soft' (outer harmonic wings: hot spine instead of white). Taper rows at both ends are coloured
 * with the full-width band function so overlapping segment ends never show a seam.
 */
function x1PaintBeamColumn(px: Px2x, frame: number, variant: 'core' | 'rail' | 'soft'): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const H = w * 0.5;
  const round = w <= 5 ? 2 : 3;
  for (let y = 0; y < h; y++) {
    const endDist = Math.min(y, h - 1 - y);
    const taper = endDist < round ? (round - endDist) * (w <= 5 ? 0.5 : 0.85) : 0;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.abs(dx);
      if (d > H - taper) continue;
      const pulse = x1BeamPulse(y, d, frame);
      const outer = d > H - 1;
      let col: number;
      if (w <= 5) {
        // Thin lanes: jade bar, 1 px spine, deep-emerald shadow edge (no black rim: thin lanes side by side must not
        // read as railroad tracks).
        // Round 3: white only on the climbing pulse so thin outer lanes stop reading as white hairlines.
        const spine = variant === 'soft' ? (pulse > 0.3 ? X1_BM_PULSE : X1_BM_HOT) : pulse > 0.3 ? X1_BM_WHITE : w >= 5 ? X1_BM_PULSE : X1_BM_HOT;
        if (d < 0.6) col = spine;
        else if (outer && dx > 0) col = taper === 0 ? X1_BM_EDGE : X1_BM_DEEP;
        else if (outer && w >= 5) col = pulse > 0.3 ? X1_BM_BODY : X1_BM_DEEP;
        else col = pulse > 0.6 ? X1_BM_HOT : X1_BM_BODY;
      } else if (outer && taper === 0) {
        col = dx > 0 ? X1_BM_RIM : X1_BM_EDGE;
      } else if (outer) {
        col = X1_BM_DEEP;
      } else if (variant === 'rail' && d > H - 2) {
        col = pulse > 0.3 ? X1_BM_WHITE : X1_BM_HOT;
      } else {
        // Saturated jade mass with a narrow white-hot spine: white ≈ 15%, hot ≈ 10%, jade body ≈ 50% of the width.
        const whiteR = Math.max(0.6, H * (0.14 + 0.1 * pulse));
        // Round 4: on narrow cores (Lv1/Lv2) the hot band only flanks the spine on the pulse, else glow ate the jade.
        const hotR = H < 4 && pulse <= 0.3 ? whiteR : Math.max(whiteR + 0.8, H * (0.28 + 0.12 * pulse));
        const bodyR = Math.max(hotR + 0.9, H * (0.8 + 0.04 * pulse));
        if (d < whiteR) col = variant === 'soft' ? X1_BM_PULSE : X1_BM_WHITE;
        else if (d < hotR) col = pulse > 0.3 ? X1_BM_PULSE : X1_BM_HOT;
        else if (d < bodyR) col = pulse > 0.75 ? X1_BM_HOT : X1_BM_BODY;
        else col = X1_BM_DEEP;
      }
      x1SetBeam(px, x, y, col);
    }
  }
}

/** Rail Cannon lance slug (`9×36`): pointed white-hot spear in a jade jacket with a short tapered tail. */
function x1PaintBeamLance(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const H = w * 0.5;
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5;
    let hw = H;
    if (yc < 9) hw = H * Math.sqrt(yc / 9);
    else if (yc > h - 12) hw = H * (0.35 + 0.65 * ((h - yc) / 12));
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.abs(dx);
      if (d > hw + 0.15) continue;
      let col: number;
      if (yc < 2.5 || d < Math.max(0.6, hw * (frame === 1 ? 0.45 : 0.36))) col = X1_BM_WHITE;
      else if (d < hw * 0.66) col = X1_BM_HOT;
      else if (d < hw - 0.9) col = X1_BM_BODY;
      else col = dx > 0 ? X1_BM_RIM : X1_BM_EDGE;
      x1SetBeam(px, x, y, col);
    }
  }
}

/** Prism shard (`5×11`): compact tapered dart for split rays, Nova sparks and Harmonic wave pulses. */
function x1PaintBeamShard(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5;
    const hw = 2.5 * Math.min(1, yc / 3.2, (h - yc) / 5);
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.abs(dx);
      if (d > hw + 0.1) continue;
      let col: number;
      if (d < 0.6) col = frame === 1 && y > 6 ? X1_BM_HOT : X1_BM_WHITE;
      else if (d < 1.6) col = dx < 0 ? X1_BM_HOT : X1_BM_BODY;
      else col = dx > 0 ? X1_BM_RIM : X1_BM_EDGE;
      x1SetBeam(px, x, y, col);
    }
  }
}

/** ARC chain lightning (`5×24`): 1 px white zig-zag with hot shoulders and deep-emerald tips (stretched per hop). */
function x1PaintBeamArc(px: Px2x, frame: number): void {
  const pts: readonly (readonly [number, number])[] =
    frame === 0
      ? [[2.5, 0], [1.0, 5], [3.9, 10], [1.2, 14], [3.6, 19], [2.5, 24]]
      : [[2.5, 0], [3.9, 4], [1.1, 9], [3.8, 14], [1.0, 19], [2.5, 24]];
  for (let y = 0; y < px.h; y++) {
    const yc = y + 0.5;
    let k = 0;
    while (k < pts.length - 2 && pts[k + 1]![1] < yc) k++;
    const [x0, y0] = pts[k]!;
    const [x1, y1] = pts[k + 1]!;
    const t = (yc - y0) / Math.max(0.001, y1 - y0);
    const xc = Math.max(0, Math.min(px.w - 1, Math.floor(x0 + (x1 - x0) * t)));
    x1SetBeam(px, xc, y, y < 2 || y > px.h - 3 ? X1_BM_HOT : X1_BM_WHITE);
    if (xc > 0) x1SetBeam(px, xc - 1, y, X1_BM_HOT);
    if (xc + 1 < px.w) x1SetBeam(px, xc + 1, y, y % 6 < 3 ? X1_BM_BODY : X1_BM_DEEP);
  }
}

/** Nose emitter flare (`12×8` / `16×10` / `22×12`, anchor bottom-centre): white emitter bead, jade glow, lens spikes. */
function x1PaintBeamMuzzle(px: Px2x, frame: number, tier: 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const base = h - 0.5;
  const pulse = frame === 0 ? 1 : frame === 1 ? 0.84 : 1.1;
  const rx = w * 0.27 * pulse;
  const ry = h * 0.5 * pulse;
  fillEllipse(px, cx, base - ry * 0.55, rx, ry, X1_BM_BODY);
  fillEllipse(px, cx, base - ry * 0.5, rx * 0.68, ry * 0.7, X1_BM_HOT, 140);
  fillEllipse(px, cx, base - ry * 0.45, Math.max(0.8, rx * 0.4), Math.max(0.8, ry * 0.42), X1_BM_WHITE, 230);
  // Horizontal lens spike across the emitter (deep-emerald tips for definition on snow / sand)
  const spikeY = Math.floor(base - ry * 0.5);
  const reach = Math.floor(w * 0.48 * (frame === 2 ? 1 : 0.86));
  for (let x = Math.ceil(cx - reach); x < Math.floor(cx + reach); x++) {
    const d = Math.abs(x + 0.5 - cx);
    x1SetBeam(px, x, spikeY, d < rx * 0.6 ? X1_BM_WHITE : d > reach - 1.5 ? X1_BM_DEEP : X1_BM_HOT);
  }
  // Vertical spike up into the column
  const spineW = tier === 3 ? 2 : 1;
  const sx0 = Math.floor(cx - spineW * 0.5);
  const top = frame === 1 ? Math.floor(h * 0.25) : 0;
  for (let y = top; y < spikeY; y++) {
    for (let k = 0; k < spineW; k++) x1SetBeam(px, sx0 + k, y, y < top + 2 ? X1_BM_HOT : X1_BM_WHITE);
  }
  pruneOrphans(px);
}

/** Molten contact weld (`20×20`, L5, 4 frames): white flash → jade splash with droplets → cooling deep-emerald embers. */
function x1PaintBeamWeld(px: Px2x, frame: number): void {
  const c = px.w * 0.5;
  const outlineLowerRight = (): void => {
    const w = px.w;
    const snap = new Uint8Array(w * px.h);
    for (let i = 0; i < w * px.h; i++) snap[i] = px.rgba[i * 4 + 3]! > 0 ? 1 : 0;
    for (let y = 0; y < px.h; y++) {
      for (let x = 0; x < w; x++) {
        if (snap[y * w + x]) continue;
        if ((x > 0 && snap[y * w + x - 1]) || (y > 0 && snap[(y - 1) * w + x])) px.set(x, y, X1_BM_RIM, 255);
      }
    }
  };
  if (frame === 0) {
    fillEllipse(px, c, c, 5.4, 5.0, X1_BM_BODY);
    outlineLowerRight();
    fillEllipse(px, c - 0.3, c - 0.3, 4.2, 3.9, X1_BM_HOT, 150);
    fillEllipse(px, c - 0.4, c - 0.4, 2.8, 2.6, X1_BM_WHITE, 240);
    for (let k = -8; k <= 8; k++) {
      if (Math.abs(k) < 3) continue;
      const col = Math.abs(k) > 6 ? X1_BM_HOT : X1_BM_WHITE;
      x1SetBeam(px, Math.floor(c + k - 0.5), Math.floor(c - 0.5), col);
      x1SetBeam(px, Math.floor(c - 0.5), Math.floor(c + k - 0.5), col);
    }
  } else if (frame === 1) {
    fillPuff(px, c, c, 5.2, X1_BM_BODY, 0.7);
    outlineLowerRight();
    fillEllipse(px, c - 0.4, c - 0.4, 3.6, 3.3, X1_BM_HOT, 130);
    fillEllipse(px, c - 0.5, c - 0.5, 2.0, 1.9, X1_BM_WHITE, 220);
    for (let k = 0; k < 6; k++) {
      const a = k * (Math.PI / 3) + 0.35;
      const dx = Math.cos(a) * 7.6;
      const dy = Math.sin(a) * 7.0 + 0.6;
      fillEllipse(px, c + dx, c + dy, 1.2, 1.2, X1_BM_HOT, 90);
      px.set(Math.floor(c + dx * 1.18), Math.floor(c + dy * 1.18), X1_BM_DEEP, 255);
    }
  } else if (frame === 2) {
    fillPuff(px, c, c + 0.4, 3.6, X1_BM_DEEP, 2.1);
    fillEllipse(px, c - 0.4, c, 2.4, 2.2, X1_BM_BODY);
    fillEllipse(px, c - 0.5, c - 0.3, 1.2, 1.1, X1_BM_HOT, 90);
    for (let k = 0; k < 6; k++) {
      const a = k * (Math.PI / 3) + 0.6;
      const xx = Math.floor(c + Math.cos(a) * 8.4);
      const yy = Math.floor(c + Math.sin(a) * 8.0 + 1.2);
      px.set(xx, yy, X1_BM_BODY, 255);
      px.set(xx, yy + 1, X1_BM_DEEP, 255);
    }
  } else {
    fillEllipse(px, c, c + 0.6, 2.2, 1.8, X1_BM_EDGE);
    fillEllipse(px, c - 0.3, c + 0.3, 1.1, 1.0, X1_BM_DEEP);
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + 0.8;
      const xx = Math.floor(c + Math.cos(a) * 7.4);
      const yy = Math.floor(c + Math.sin(a) * 7.0 + 2);
      px.set(xx, yy, X1_BM_DEEP, 255);
      px.set(xx + 1, yy, X1_BM_EDGE, 255);
    }
  }
}

// ── Seeker ───────────────────────────────────────────────────────────────────

const X1_SK_RIM = OUTLINE_DARK; // #0b0d1a full crisp dark outline
const X1_SK_FIN = WEAPON.seeker.deep; // #223604
const X1_SK_SHADOW = WEAPON.seeker.dark; // #529206
const X1_SK_BODY = WEAPON.seeker.bright; // #a8f000 saturated volt lime (ΔE00 ≥ 25 snow/sand, ≥ 95 vs magenta bullets)
const X1_SK_LIT = WEAPON.seeker.core; // #d2ff38
const X1_SK_NOSE = WEAPON.seeker.hot; // #eeff96
const X1_SK_WHITE = 0xffffff;
const X1_SK_STEEL_DK = 0x5f7488; // breach penetrator cone (shadow)
const X1_SK_STEEL = 0x8ea3b4;
const X1_SK_STEEL_HI = 0xc3d1d8;
const X1_VAPOR_LIT = 0xeef2f4;
const X1_VAPOR_MID = 0xc2ccd4;
const X1_VAPOR_SHADOW = 0x8995a0;

interface X1SeekerSpec {
  readonly len: number;
  readonly bodyHW: number;
  readonly noseLen: number;
  readonly tipLen: number;
  readonly finLen: number;
  readonly finHW: number;
  readonly flame: readonly [number, number];
  readonly flameHW: number;
  /** Dark band centres along the axis (`a`, from the body centre toward the nose). */
  readonly bands: readonly number[];
  readonly steelNose?: boolean;
  readonly delta?: boolean;
}

const X1_SEEKER_SPECS: Readonly<Record<V8SeekerKind, X1SeekerSpec>> = {
  // p1 R2: larger, punchy outlined missiles with bright warhead nose & bold short thruster trail
  micro_s: { len: 10, bodyHW: 1.4, noseLen: 3.4, tipLen: 2.0, finLen: 3.0, finHW: 2.9, flame: [4, 2], flameHW: 1.25, bands: [] },
  micro_m: { len: 11, bodyHW: 1.6, noseLen: 3.7, tipLen: 2.2, finLen: 3.2, finHW: 3.3, flame: [4, 2], flameHW: 1.35, bands: [1.0] },
  micro_l: { len: 13, bodyHW: 1.8, noseLen: 4.2, tipLen: 2.4, finLen: 3.6, finHW: 3.7, flame: [5, 3], flameHW: 1.45, bands: [1.3] },
  cruise_lo: { len: 15, bodyHW: 2.2, noseLen: 4.8, tipLen: 2.6, finLen: 4.2, finHW: 4.4, flame: [5, 3], flameHW: 1.65, bands: [1.8, -1.6] },
  cruise_hi: { len: 17, bodyHW: 2.4, noseLen: 5.2, tipLen: 2.9, finLen: 4.6, finHW: 4.8, flame: [6, 4], flameHW: 1.75, bands: [2.4, -1.8] },
  breach: { len: 15, bodyHW: 2.2, noseLen: 5.0, tipLen: 1.8, finLen: 4.0, finHW: 4.2, flame: [5, 3], flameHW: 1.6, bands: [2.0], steelNose: true },
  wasp: { len: 11, bodyHW: 1.1, noseLen: 2.6, tipLen: 1.5, finLen: 0, finHW: 4.6, flame: [3, 2], flameHW: 1.0, bands: [], delta: true },
};

/** Square canvas side (odd, so the body axis sits on a pixel centre) for one seeker kind. */
export function v8SeekerCanvasSize(kind: V8SeekerKind): number {
  const s = X1_SEEKER_SPECS[kind];
  return 2 * Math.ceil(s.len * 0.5 + s.flame[0] + 1.5) + 1;
}

const X1_M_EMPTY = 0;
const X1_M_FIN = 1;
const X1_M_BODY = 2;
const X1_M_NOSE = 3;
const X1_M_TIP = 4;
const X1_M_BAND = 5;
const X1_M_FLAME = 6;
const X1_M_FLAME_CORE = 7;

/** One seeker missile/drone sprite at heading `dir × 22.5°` (clockwise from nose-up), thruster `frame` 0 long / 1 short. */
function x1PaintSeeker(px: Px2x, kind: V8SeekerKind, dir: number, frame: number): void {
  const s = X1_SEEKER_SPECS[kind];
  const w = px.w;
  const h = px.h;
  const C = w * 0.5;
  const th = (dir * Math.PI) / 8;
  const fx = Math.sin(th);
  const fy = -Math.cos(th);
  const rx = Math.cos(th);
  const ry = Math.sin(th);
  const half = s.len * 0.5;
  const flame = s.flame[frame === 0 ? 0 : 1];
  const mat = new Uint8Array(w * h);
  const side = new Float32Array(w * h); // signed cross-axis offset (for lit / shadow sides)
  const eps = 1e-6;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = x + 0.5 - C;
      const sy = y + 0.5 - C;
      const a = sx * fx + sy * fy;
      const c = sx * rx + sy * ry;
      const ac = Math.abs(c);
      const idx = y * w + x;
      side[idx] = c;
      let m = X1_M_EMPTY;
      if (a <= half + eps && a >= -half - eps) {
        const tn = half - a;
        if (s.delta) {
          const span = Math.max(0.6, s.finHW * (tn / s.len));
          if (ac <= s.bodyHW + eps && tn < s.len) m = tn < s.tipLen ? X1_M_TIP : X1_M_BODY;
          else if (ac <= span + eps && tn > 1.2) m = X1_M_FIN;
        } else {
          let hw = s.bodyHW;
          if (tn < s.noseLen) hw = s.steelNose ? s.bodyHW * (0.45 + 0.55 * (tn / s.noseLen)) : s.bodyHW * Math.sqrt(Math.max(0, tn / s.noseLen));
          if (ac <= Math.max(0.45, hw) + eps) {
            if (tn < s.tipLen) m = X1_M_TIP;
            else if (s.steelNose ? tn < s.noseLen : tn < s.tipLen + 0.9 && s.len >= 12) m = X1_M_NOSE;
            else if (s.bands.some((b) => Math.abs(a - b) < 0.55)) m = X1_M_BAND;
            else m = X1_M_BODY;
          }
          const tt = a + half;
          if (m === X1_M_EMPTY && tt < s.finLen && ac <= s.finHW * (1 - 0.4 * (tt / s.finLen)) + eps) m = X1_M_FIN;
        }
      } else if (a < -half && a >= -half - flame - eps) {
        const ft = (-half - a) / Math.max(1, flame);
        const fw = s.flameHW * (1 - ft * 0.6);
        if (ac <= fw + eps) m = ft < 0.5 && ac < fw * 0.6 + 0.2 ? X1_M_FLAME_CORE : X1_M_FLAME;
      }
      mat[idx] = m;
    }
  }
  // Screen-space key light from the top-left: a side whose outward normal faces (-1,-1) is lit.
  const litSign = -(rx + ry); // > 0: the +c side faces the light
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const m = mat[idx]!;
      if (m === X1_M_EMPTY) continue;
      const c = side[idx]!;
      const facing = Math.abs(c) < 0.45 ? 0 : Math.sign(c) * litSign;
      let col: number;
      let em = 0;
      let emCol = 0;
      switch (m) {
        case X1_M_FIN:
          col = facing > 0.3 ? X1_SK_SHADOW : X1_SK_FIN;
          break;
        case X1_M_BODY:
          col = facing > 0.3 ? X1_SK_LIT : facing < -0.3 ? X1_SK_SHADOW : X1_SK_BODY;
          break;
        case X1_M_NOSE:
          if (s.steelNose) col = facing > 0.3 ? X1_SK_STEEL_HI : facing < -0.3 ? X1_SK_STEEL_DK : X1_SK_STEEL;
          else col = facing < -0.3 ? X1_SK_BODY : X1_SK_LIT;
          break;
        case X1_M_TIP:
          col = s.steelNose ? X1_SK_STEEL_HI : s.delta && frame === 1 ? X1_SK_BODY : X1_SK_NOSE;
          if (!s.steelNose) {
            em = 150;
            emCol = X1_SK_LIT;
          }
          break;
        case X1_M_BAND:
          col = X1_SK_RIM;
          break;
        case X1_M_FLAME_CORE:
          col = X1_SK_WHITE;
          em = 230;
          emCol = X1_SK_WHITE;
          break;
        default:
          col = X1_SK_LIT;
          em = 130;
          emCol = X1_SK_LIT;
          break;
      }
      px.set(x, y, col, 255);
      if (em > 0) px.setEmissive(x, y, emCol, em);
    }
  }
  // Full crisp 8-connected 1 px dark outline (#0b0d1a) around the entire hull (including diagonal nose & fin tips)
  // plus dark rim around the thruster trail so seekers pop cleanly on snow (C9), sand (C6), grass, sea, and city.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (mat[idx] !== X1_M_EMPTY) continue;
      const isHull = (m: number) => m >= X1_M_FIN && m <= X1_M_BAND;
      const isFlame = (m: number) => m === X1_M_FLAME || m === X1_M_FLAME_CORE;
      let nearHull = false;
      let nearFlame = false;
      for (let oy = -1; oy <= 1 && !nearHull; oy++) {
        const ny = y + oy;
        if (ny < 0 || ny >= h) continue;
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue;
          const nx = x + ox;
          if (nx < 0 || nx >= w) continue;
          const nm = mat[ny * w + nx]!;
          if (isHull(nm)) {
            nearHull = true;
            break;
          }
          if (ox === 0 || oy === 0) {
            if (isFlame(nm)) nearFlame = true;
          }
        }
      }
      if (nearHull) {
        px.set(x, y, X1_SK_RIM, 255);
      } else if (nearFlame) {
        px.set(x, y, X1_SK_RIM, 255);
      }
    }
  }
  pruneOrphans(px);
}

/** p1: Compact, light contrail wisp (`7×7`, L5) — ~60% smaller footprint than the old smoke puff, with subtle dark edge for snow readability. */
function x1PaintSeekerPuff(px: Px2x, frame: number): void {
  const c = 3.5;
  if (frame === 0) {
    fillEllipse(px, c, c, 1.35, 1.35, X1_VAPOR_MID);
    px.set(3, 3, X1_VAPOR_LIT, 255);
    px.set(4, 4, X1_VAPOR_SHADOW, 255);
  } else if (frame === 1) {
    fillEllipse(px, c + 0.2, c + 0.2, 1.65, 1.55, X1_VAPOR_SHADOW);
    fillEllipse(px, c - 0.2, c - 0.2, 1.25, 1.2, X1_VAPOR_MID);
    px.set(2, 2, X1_VAPOR_LIT, 255);
  } else if (frame === 2) {
    fillEllipse(px, c + 0.3, c + 0.3, 1.4, 1.3, X1_VAPOR_SHADOW);
    px.set(3, 2, X1_VAPOR_MID, 255);
    px.set(2, 3, X1_VAPOR_MID, 255);
  } else {
    px.set(2, 3, X1_VAPOR_SHADOW, 255);
    px.set(4, 3, X1_VAPOR_SHADOW, 255);
    px.set(3, 4, X1_VAPOR_MID, 255);
  }
}

/** Volt ion puff (`5×5`, L5): white spark → lime diamond → fading lime pip. */
function x1PaintSeekerIon(px: Px2x, frame: number): void {
  if (frame === 0) {
    for (const [x, y] of [[2, 1], [1, 2], [3, 2], [2, 3]] as const) {
      px.set(x, y, X1_SK_LIT, 255);
      px.setEmissive(x, y, X1_SK_LIT, 140);
    }
    px.set(2, 2, X1_SK_WHITE, 255);
    px.setEmissive(2, 2, X1_SK_WHITE, 220);
  } else if (frame === 1) {
    for (const [x, y] of [[2, 0], [1, 1], [2, 1], [3, 1], [0, 2], [1, 2], [3, 2], [4, 2], [1, 3], [2, 3], [3, 3], [2, 4]] as const) px.set(x, y, X1_SK_BODY, 255);
    px.set(2, 2, X1_SK_LIT, 255);
    px.setEmissive(2, 2, X1_SK_LIT, 120);
  } else if (frame === 2) {
    for (const [x, y] of [[2, 1], [1, 2], [2, 2], [3, 2], [2, 3]] as const) px.set(x, y, X1_SK_SHADOW, 255);
    px.set(2, 2, X1_SK_BODY, 255);
  } else {
    px.set(2, 2, X1_SK_SHADOW, 255);
    px.set(3, 2, X1_SK_FIN, 255);
    px.set(2, 3, X1_SK_FIN, 255);
  }
}

/** Compact lock/impact burst (`14×14`, L5): white pop + lime ring + four lock-bracket ticks, then scatter. */
function x1PaintSeekerBurst(px: Px2x, frame: number): void {
  const c = 7;
  const ring = (r0: number, r1: number, col: number, em: number, gapEvery = 0): void => {
    for (let y = 0; y < px.h; y++) {
      for (let x = 0; x < px.w; x++) {
        const dx = x + 0.5 - c;
        const dy = y + 0.5 - c;
        const d = Math.hypot(dx, dy);
        if (d < r0 || d > r1) continue;
        if (gapEvery > 0) {
          const ang = (Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2);
          if (Math.floor(ang * gapEvery * 2) % 2 === 1) continue;
        }
        px.set(x, y, col, 255);
        if (em > 0) px.setEmissive(x, y, col, em);
      }
    }
  };
  const ticks = (r: number, col: number, diagonal: boolean): void => {
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + (diagonal ? Math.PI / 4 : 0);
      for (let t = 0; t < 2; t++) {
        const xx = Math.floor(c + Math.cos(a) * (r + t));
        const yy = Math.floor(c + Math.sin(a) * (r + t));
        px.set(xx, yy, col, 255);
      }
    }
  };
  if (frame === 0) {
    ring(3.2, 4.3, X1_SK_BODY, 0);
    fillEllipse(px, c, c, 3.0, 3.0, X1_SK_LIT, 150);
    fillEllipse(px, c - 0.3, c - 0.3, 1.9, 1.9, X1_SK_WHITE, 230);
    ticks(5.0, X1_SK_WHITE, true);
  } else if (frame === 1) {
    ring(4.4, 5.4, X1_SK_LIT, 120);
    ring(5.4, 6.0, X1_SK_SHADOW, 0);
    fillEllipse(px, c, c, 1.6, 1.6, X1_SK_BODY);
    px.set(6, 6, X1_SK_WHITE, 255);
    ticks(6.0, X1_SK_LIT, false);
  } else if (frame === 2) {
    ring(5.4, 6.3, X1_SK_BODY, 0, 4);
    px.set(7, 7, X1_SK_SHADOW, 255);
    px.set(6, 7, X1_SK_SHADOW, 255);
  } else {
    ring(6.0, 6.8, X1_SK_SHADOW, 0, 4);
  }
}

/** Missile launch flash (`6×5` / `8×6` / `10×7`, anchor bottom-centre). */
function x1PaintSeekerMuzzle(px: Px2x, frame: number, tier: 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const base = h - 0.5;
  const pulse = frame === 0 ? 1 : frame === 1 ? 0.82 : 1.08;
  if (tier >= 2) {
    fillEllipse(px, cx - w * 0.3, base - 1.2, 1.4 * pulse, 1.2 * pulse, X1_VAPOR_MID);
    fillEllipse(px, cx + w * 0.3, base - 1.2, 1.4 * pulse, 1.2 * pulse, X1_VAPOR_SHADOW);
  }
  fillEllipse(px, cx, base - h * 0.45, w * 0.26 * pulse, h * 0.48 * pulse, X1_SK_BODY);
  fillEllipse(px, cx, base - h * 0.45, Math.max(0.8, w * 0.17 * pulse), Math.max(0.8, h * 0.32 * pulse), X1_SK_LIT, 140);
  fillEllipse(px, cx - 0.3, base - h * 0.5, 0.75, Math.max(0.8, h * 0.2), X1_SK_WHITE, 230);
  pruneOrphans(px);
}

function x1Bake(
  out: Map<string, BakedSprite2x>,
  id: V8FxSpriteId,
  w: number,
  h: number,
  layer: RenderLayerId,
  paint: (px: Px2x) => void,
  anchorX = 0.5,
  anchorY = 0.5,
): void {
  const px = new Px2x(w, h, false);
  paint(px);
  out.set(id, px.finalize(id, layer, anchorX, anchorY, 1, false));
}

/** Bake every x1 beam + seeker sprite into `out` (called from `bakeV8FxSprites1x`). */
export function bakeV8BeamSeekerSprites1x(out: Map<string, BakedSprite2x>): void {
  const H = V8_BEAM_SEGMENT_H;
  for (const lv of [1, 2, 3, 4, 5, 6] as const) {
    const w = V8_BEAM_CORE_WIDTHS[lv];
    for (let f = 0; f < 4; f++) {
      x1Bake(out, V8_BEAM_CORE_IDS[lv][f]!, w, H, 'L4_PlayerFire', (px) => x1PaintBeamColumn(px, f, 'core'));
      x1Bake(out, V8_BEAM_RAIL_IDS[lv][f]!, w + 2, H, 'L4_PlayerFire', (px) => x1PaintBeamColumn(px, f, 'rail'));
    }
  }
  for (let f = 0; f < 4; f++) {
    x1Bake(out, V8_BEAM_PRISM_LO_IDS[f]!, 3, H, 'L4_PlayerFire', (px) => x1PaintBeamColumn(px, f, 'core'));
    x1Bake(out, V8_BEAM_PRISM_HI_IDS[f]!, 5, H, 'L4_PlayerFire', (px) => x1PaintBeamColumn(px, f, 'core'));
    x1Bake(out, V8_BEAM_WING_IDS[f]!, 3, H, 'L4_PlayerFire', (px) => x1PaintBeamColumn(px, f, 'soft'));
    x1Bake(out, V8_BEAM_WELD_IDS[f]!, 20, 20, 'L5_ExplosionsPickups', (px) => x1PaintBeamWeld(px, f));
  }
  for (let f = 0; f < 2; f++) {
    x1Bake(out, V8_BEAM_LANCE_IDS[f]!, 9, 36, 'L4_PlayerFire', (px) => x1PaintBeamLance(px, f));
    x1Bake(out, V8_BEAM_SHARD_IDS[f]!, 5, 11, 'L4_PlayerFire', (px) => x1PaintBeamShard(px, f));
    x1Bake(out, V8_BEAM_ARC_IDS[f]!, 5, 24, 'L4_PlayerFire', (px) => x1PaintBeamArc(px, f));
  }
  for (let f = 0; f < 3; f++) {
    x1Bake(out, V8_BEAM_MUZZLE_T1_IDS[f]!, 12, 8, 'L4_PlayerFire', (px) => x1PaintBeamMuzzle(px, f, 1), 0.5, 1);
    x1Bake(out, V8_BEAM_MUZZLE_T2_IDS[f]!, 16, 10, 'L4_PlayerFire', (px) => x1PaintBeamMuzzle(px, f, 2), 0.5, 1);
    x1Bake(out, V8_BEAM_MUZZLE_T3_IDS[f]!, 22, 12, 'L4_PlayerFire', (px) => x1PaintBeamMuzzle(px, f, 3), 0.5, 1);
    x1Bake(out, V8_SEEKER_MUZZLE_T1_IDS[f]!, 6, 5, 'L4_PlayerFire', (px) => x1PaintSeekerMuzzle(px, f, 1), 0.5, 1);
    x1Bake(out, V8_SEEKER_MUZZLE_T2_IDS[f]!, 8, 6, 'L4_PlayerFire', (px) => x1PaintSeekerMuzzle(px, f, 2), 0.5, 1);
    x1Bake(out, V8_SEEKER_MUZZLE_T3_IDS[f]!, 10, 7, 'L4_PlayerFire', (px) => x1PaintSeekerMuzzle(px, f, 3), 0.5, 1);
  }
  for (const kind of V8_SEEKER_KINDS) {
    const size = v8SeekerCanvasSize(kind);
    for (let d = 0; d < 16; d++) {
      for (let f = 0; f < 2; f++) {
        x1Bake(out, V8_SEEKER_DIR_IDS[kind][d]![f]!, size, size, 'L4_PlayerFire', (px) => x1PaintSeeker(px, kind, d, f));
      }
    }
  }
  for (let f = 0; f < 4; f++) {
    x1Bake(out, V8_SEEKER_PUFF_IDS[f]!, 7, 7, 'L5_ExplosionsPickups', (px) => x1PaintSeekerPuff(px, f));
    x1Bake(out, V8_SEEKER_ION_IDS[f]!, 5, 5, 'L5_ExplosionsPickups', (px) => x1PaintSeekerIon(px, f));
    x1Bake(out, V8_SEEKER_BURST_IDS[f]!, 14, 14, 'L5_ExplosionsPickups', (px) => x1PaintSeekerBurst(px, f));
  }
}
// x1 END (painters & baker)
