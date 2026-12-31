const frames2 = <P extends string>(p: P) => [`${p}_0`, `${p}_1`] as const;
const frames3 = <P extends string>(p: P) => [`${p}_0`, `${p}_1`, `${p}_2`] as const;
const frames4 = <P extends string>(p: P) => [`${p}_0`, `${p}_1`, `${p}_2`, `${p}_3`] as const;
const frames6 = <P extends string>(p: P) => [`${p}_0`, `${p}_1`, `${p}_2`, `${p}_3`, `${p}_4`, `${p}_5`] as const;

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
// (wave4 x2). Rolling fireball gouts (4 size classes x 6 frames, + Backdraft sear rims), Plasma Bolt orb,
// cinder darts, Thermal Aegis cutters, nozzle blasts, opaque range-wall scorch decals, slag / solar anchors,
// Flamer ember darts / orbit fireballs / nova fragments, Spread fused shells / orbit blades / flak airburst.
/** p1: directional teardrop/crescent Torch gout dimensions `[width, height]` per size class 0..3 (swept crescent wave crest + pointed flame tail). */
export const V8_TORCH_GOUT_DIMS = [
  [12, 16],
  [15, 19],
  [18, 22],
  [21, 25],
] as const;
export const V8_TORCH_GOUT_IDS = [
  frames6('v8_shot_torch_gout_c0'),
  frames6('v8_shot_torch_gout_c1'),
  frames6('v8_shot_torch_gout_c2'),
  frames6('v8_shot_torch_gout_c3'),
] as const;
export const V8_TORCH_BACKDRAFT_IDS = [
  frames6('v8_shot_torch_bd_c0'),
  frames6('v8_shot_torch_bd_c1'),
  frames6('v8_shot_torch_bd_c2'),
  frames6('v8_shot_torch_bd_c3'),
] as const;
export const V8_TORCH_ORB_IDS = frames4('v8_shot_torch_orb');
export const V8_TORCH_CINDER_IDS = frames3('v8_shot_torch_cinder');
export const V8_TORCH_AEGIS_IDS = frames4('v8_shot_torch_aegis');
export const V8_TORCH_MUZZLE_T1_IDS = frames3('v8_fx_muzzle_torch_t1');
export const V8_TORCH_MUZZLE_T2_IDS = frames3('v8_fx_muzzle_torch_t2');
export const V8_TORCH_MUZZLE_T3_IDS = frames3('v8_fx_muzzle_torch_t3');
export const V8_TORCH_SCORCH_IDS = frames3('v8_fx_torch_scorch');
export const V8_TORCH_SLAG_IDS = frames4('v8_fx_torch_slag');
export const V8_TORCH_SLAG_LG_IDS = frames4('v8_fx_torch_slag_lg');
export const V8_FLAMER_SOLAR_IDS = frames4('v8_fx_flamer_solar');
export const V8_FLAMER_DART_IDS = frames3('v8_shot_flamer_dart');
export const V8_FLAMER_ORBIT_IDS = frames4('v8_shot_flamer_orbit');
export const V8_FLAMER_NOVA_FRAG_IDS = frames4('v8_shot_flamer_novafrag');
export const V8_SPREAD_FUSE_C_IDS = frames3('v8_shot_spread_fuse_c');
export const V8_SPREAD_FUSE_S_IDS = frames3('v8_shot_spread_fuse_s');
export const V8_SPREAD_BLADE_IDS = frames4('v8_shot_spread_blade');
export const V8_SPREAD_BURST_IDS = frames4('v8_fx_spread_burst');
/** Every sprite id baked by the x2 block (appended to `V8_FX_SPRITE_IDS`). */
export const X2_V8_FX_IDS = [
  ...V8_TORCH_GOUT_IDS.flat(),
  ...V8_TORCH_BACKDRAFT_IDS.flat(),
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

// Stage 2 Ground & Water Aftermath (W3C: PixelLab 1× decals from `plDecalsData.ts`; [4..7] are the `_b` variants)
export const V8_CRATER_IDS = [
  'v8_crater_12',
  'v8_crater_20',
  'v8_crater_28',
  'v8_crater_40',
  'v8_crater_12_b',
  'v8_crater_20_b',
  'v8_crater_28_b',
  'v8_crater_40_b',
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

/** Beam core column per level (4-frame scrolling energy, 52 px tall; widths 7/5+5/9/13/15/19). */
export const V8_BEAM_CORE_IDS = {
  1: frames4('v8_shot_beam_lv1'),
  2: frames4('v8_shot_beam_lv2'),
  3: frames4('v8_shot_beam_lv3'),
  4: frames4('v8_shot_beam_lv4'),
  5: frames4('v8_shot_beam_lv5'),
  6: frames4('v8_shot_beam_lv6'),
} as const;
/** RAILBEAM family core (Shock-Rail / Harmonic Lock / Rail Cannon): +2 px, twin hot rail lines inside the rim. */
export const V8_BEAM_RAIL_IDS = {
  1: frames4('v8_shot_beam_rail_lv1'),
  2: frames4('v8_shot_beam_rail_lv2'),
  3: frames4('v8_shot_beam_rail_lv3'),
  4: frames4('v8_shot_beam_rail_lv4'),
  5: frames4('v8_shot_beam_rail_lv5'),
  6: frames4('v8_shot_beam_rail_lv6'),
} as const;
/** Inner prism rails (`shotClass 2`): 4 px Lv 3–4, 5 px Lv 5–6. */
export const V8_BEAM_PRISM_LO_IDS = frames4('v8_shot_beam_prism_lo');
export const V8_BEAM_PRISM_HI_IDS = frames4('v8_shot_beam_prism_hi');
/** Outer harmonic wings (`shotClass 3`) and REFRACTION flank beams: 3 px. */
export const V8_BEAM_WING_IDS = frames4('v8_shot_beam_wing');
/** Rail Cannon lance slug (28 px/t). */
export const V8_BEAM_LANCE_IDS = frames2('v8_shot_beam_lance');
/** Prism shards: Prism Split rays, Prism Nova kill sparks, Harmonic wave-pulse rays. */
export const V8_BEAM_SHARD_IDS = frames2('v8_shot_beam_shard');
/** ARC family chain lightning (`fx_arc_bolt` replacement, stretched along the hop). */
export const V8_BEAM_ARC_IDS = frames2('v8_fx_beam_arc');
/** 3-frame nose emitter flare per tier. */
export const V8_BEAM_MUZZLE_T1_IDS = frames3('v8_fx_muzzle_beam_t1');
export const V8_BEAM_MUZZLE_T2_IDS = frames3('v8_fx_muzzle_beam_t2');
export const V8_BEAM_MUZZLE_T3_IDS = frames3('v8_fx_muzzle_beam_t3');
/** 4-frame molten contact weld where the column hits (L5). */
export const V8_BEAM_WELD_IDS = frames4('v8_fx_beam_weld');

/** Seeker trail: 4-frame vapor puff (micro) and 4-frame volt ion puff (cruise / every 4th micro pip). */
export const V8_SEEKER_PUFF_IDS = frames4('v8_fx_seeker_puff');
export const V8_SEEKER_ION_IDS = frames4('v8_fx_seeker_ion');
/** Compact 4-frame lock/impact burst (L5). */
export const V8_SEEKER_BURST_IDS = frames4('v8_fx_seeker_burst');
export const V8_SEEKER_MUZZLE_T1_IDS = frames3('v8_fx_muzzle_seeker_t1');
export const V8_SEEKER_MUZZLE_T2_IDS = frames3('v8_fx_muzzle_seeker_t2');
export const V8_SEEKER_MUZZLE_T3_IDS = frames3('v8_fx_muzzle_seeker_t3');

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
  ...V8_SEEKER_PUFF_IDS,
  ...V8_SEEKER_ION_IDS,
  ...V8_SEEKER_BURST_IDS,
  ...V8_SEEKER_MUZZLE_T1_IDS,
  ...V8_SEEKER_MUZZLE_T2_IDS,
  ...V8_SEEKER_MUZZLE_T3_IDS,
] as const;

// p1 BEGIN: v0.8 1× replacements for remaining legacy sprites (`wing_pod_lv2..6`, `fx_afterburner_0..2`,
// `fx_steam_jet_0..2`, `ordnance_*`, and wingman escort shots) so L1–L6 hit zero legacy lookups.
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

// Roster v2 BEGIN: VX-5 Volt Wing-Pod (`wpn_seeker`) + KX-6 Kinetic Chakram (`wpn_chakram`) 1× FX sprites
export const V8_WASP_POD_IDS = frames4('v8_fx_wasp_pod');
export const V8_WASP_BOLT_HULL_ID = 'v8_fx_wasp_bolt_hull' as const;
export const V8_WASP_BOLT_POD_ID = 'v8_fx_wasp_bolt_pod' as const;
export const V8_WASP_BOLT_LATTICE_ID = 'v8_fx_wasp_bolt_lattice' as const;
export const V8_WASP_POD_MUZZLE_IDS = frames3('v8_fx_wasp_pod_muzzle');
export const V8_CHAKRAM_DISC_IDS = frames4('v8_fx_chakram_disc');
export const V8_CHAKRAM_RET_IDS = frames4('v8_fx_chakram_ret');
export const V8_CHAKRAM_GRAND_IDS = frames4('v8_fx_chakram_grand');
export const V8_CHAKRAM_SAW_IDS = frames4('v8_fx_chakram_saw');
export const V8_CHAKRAM_CATCH_IDS = frames4('v8_fx_chakram_catch');
export const V8_CHAKRAM_MUZZLE_IDS = frames3('v8_fx_muzzle_chakram');
export const ROSTER_V2_FX_IDS = [
  ...V8_WASP_POD_IDS,
  V8_WASP_BOLT_HULL_ID,
  V8_WASP_BOLT_POD_ID,
  V8_WASP_BOLT_LATTICE_ID,
  ...V8_WASP_POD_MUZZLE_IDS,
  ...V8_CHAKRAM_DISC_IDS,
  ...V8_CHAKRAM_RET_IDS,
  ...V8_CHAKRAM_GRAND_IDS,
  ...V8_CHAKRAM_SAW_IDS,
  ...V8_CHAKRAM_CATCH_IDS,
  ...V8_CHAKRAM_MUZZLE_IDS,
] as const;
// Roster v2 END

/** Runtime additive-emissive sheet for every x1 shot, muzzle, weld and burst (trail puffs stay matte). */
export function isV8BeamSeekerEmissiveId(id: string): boolean {
  return (
    id.startsWith('v8_shot_beam_') ||
    id.startsWith('v8_fx_muzzle_beam_') ||
    id.startsWith('v8_fx_muzzle_seeker_') ||
    id.startsWith('v8_fx_muzzle_chakram_') ||
    id.startsWith('v8_fx_beam_') ||
    id.startsWith('v8_fx_wasp_') ||
    id.startsWith('v8_fx_chakram_') ||
    id === 'v8_fx_seeker_burst_0' ||
    id === 'v8_fx_seeker_burst_1' ||
    id.startsWith('v8_fx_seeker_ion_') ||
    id.startsWith('v8_fx_afterburner_') || // p1
    id.startsWith('v8_shot_wingman_') // p1
  );
}
// x1 END (sprite ids)

export const V8_FX_SPRITE_IDS = [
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
  ...ROSTER_V2_FX_IDS, // Roster v2: Wing-Pods & Kinetic Chakram
] as const;

export type V8FxSpriteId = (typeof V8_FX_SPRITE_IDS)[number];

export const V8_FX_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(V8_FX_SPRITE_IDS);
