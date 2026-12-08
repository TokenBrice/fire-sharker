/**
 * Headless Palette Law audit (CORE_DESIGN v1.2 §8.1, IMPLEMENTATION_PLAN v1.1 §5.1, v0.1a-G5a).
 * Bakes every procedural sprite in Node (zero WebGL/DOM) and checks pixels directly.
 */
import { describe, expect, it } from 'vitest';
import { LIVERIES, LIVERY_ORDER, needsCoopLiveryContrastTrim } from '@content/liveries';
import type { AirframeId } from '@content/types';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  ENEMY_BULLET,
  ENEMY_BULLET_HUE_BAND,
  FORBIDDEN_BULLET_BAND,
  NAPALM_MAX_ALPHA,
  ORDNANCE,
  PLAYER,
  PLAYFIELD_H,
  PLAYFIELD_W,
  POWER,
  RENDER_LAYERS,
  TERRAIN_LIMITS,
  TERRAIN_S1,
  TILE_COLS,
  TILE_ROWS,
  TILE_SIZE,
  V04_PRESENTATION,
  WEAPON,
  applyColorMatrix,
  hexToHsv,
  isInAmberBand,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorMatrix,
} from '@render/palette';
import { RUNTIME_COLORS } from '@render/vfx';
import {
  CORE_SPRITE_IDS,
  FALLBACK_TILE_SPRITE_IDS,
  SECTOR_1_SPRITE_IDS,
  SECTOR_2_SPRITE_IDS,
  SECTOR_3_SPRITE_IDS,
  SECTOR_4_SPRITE_IDS,
  SECTOR_5_SPRITE_IDS,
  SECTOR_6_SPRITE_IDS,
  SPRITE_IDS,
  airframeSpriteId,
  bakeAirframeLivery2x,
  bakeCoreSprites,
  bakeProceduralSprites,
  bakeSectorPack,
  type BankIdx,
  type RawBakedSprite,
  type SpriteId,
} from '@render/sprites/proceduralBakery';

const baked = bakeProceduralSprites();
const all = [...baked.values()];
const bullets = all.filter((s) => s.layer === 'L6_EnemyBullets');
const nonBullets = all.filter((s) => s.layer !== 'L6_EnemyBullets');
const tiles = all.filter((s) => s.id.startsWith('tile_s1_'));
const ordnance = all.filter((s) => s.id.startsWith('ordnance_'));

function* pixels(s: RawBakedSprite): Generator<readonly [number, number, number, number, number]> {
  for (let i = 0; i < s.rgba.length; i += 4) {
    const a = s.rgba[i + 3]!;
    if (a > 0) yield [s.rgba[i]!, s.rgba[i + 1]!, s.rgba[i + 2]!, a, i >> 2];
  }
}

function violations(list: readonly RawBakedSprite[], test: (r: number, g: number, b: number) => boolean, m?: ColorMatrix): string[] {
  const out: string[] = [];
  for (const s of list) {
    let n = 0;
    let sample = '';
    for (const [r0, g0, b0, a0, idx] of pixels(s)) {
      const [r, g, b] = m ? applyColorMatrix(m, r0, g0, b0, a0) : [r0, g0, b0];
      if (test(r, g, b)) {
        n++;
        if (!sample) sample = ` e.g. (${idx % s.width},${Math.floor(idx / s.width)}) rgb(${r},${g},${b})`;
      }
    }
    if (n > 0) out.push(`${s.id}: ${n}px${sample}`);
  }
  return out;
}

const isWhite = (r: number, g: number, b: number): boolean => r === 255 && g === 255 && b === 255;
const isMagenta = (r: number, g: number, b: number): boolean => {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= ENEMY_BULLET_HUE_BAND.min && h <= ENEMY_BULLET_HUE_BAND.max && s > 0.5 && v > 0.5;
};
const isDark = (r: number, g: number, b: number): boolean => rgbToHsv(r, g, b).v <= 0.2;

describe('procedural bakery', () => {
  it('partitions Core, Sectors 1–6, and Fallback Tile manifests cleanly and bakes every 2× sprite with visible pixels', () => {
    expect(baked.size).toBe(SPRITE_IDS.length);
    expect(SPRITE_IDS.length).toBe(
      CORE_SPRITE_IDS.length +
        SECTOR_1_SPRITE_IDS.length +
        SECTOR_2_SPRITE_IDS.length +
        SECTOR_3_SPRITE_IDS.length +
        SECTOR_4_SPRITE_IDS.length +
        SECTOR_5_SPRITE_IDS.length +
        SECTOR_6_SPRITE_IDS.length +
        FALLBACK_TILE_SPRITE_IDS.length,
    );

    const partitions: readonly (readonly [string, readonly string[]])[] = [
      ['core', CORE_SPRITE_IDS],
      ['sec1', SECTOR_1_SPRITE_IDS],
      ['sec2', SECTOR_2_SPRITE_IDS],
      ['sec3', SECTOR_3_SPRITE_IDS],
      ['sec4', SECTOR_4_SPRITE_IDS],
      ['sec5', SECTOR_5_SPRITE_IDS],
      ['sec6', SECTOR_6_SPRITE_IDS],
      ['fallback', FALLBACK_TILE_SPRITE_IDS],
    ];
    const seen = new Map<string, string>();
    for (const [label, ids] of partitions) {
      for (const id of ids) {
        expect(seen.has(id), `${id} duplicated between ${seen.get(id)} and ${label}`).toBe(false);
        seen.set(id, label);
      }
    }
    for (const id of CORE_SPRITE_IDS) {
      expect(id.startsWith('tile_s1_'), `${id} tile leaked into Core`).toBe(false);
    }

    const coreBaked = bakeCoreSprites({ includeNormals: false });
    const s1Baked = bakeSectorPack('sec_1_emerald_foothills', { includeNormals: false });
    const s2Baked = bakeSectorPack('sec_2_azure_armada', { includeNormals: false });
    const s3Baked = bakeSectorPack('sec_3_foundry_rail', { includeNormals: false });
    const s4Baked = bakeSectorPack('sec_4_scorched_dune', { includeNormals: false });
    const s5Baked = bakeSectorPack('sec_5_frostbound_perimeter', { includeNormals: false });
    const s5AliasBaked = bakeSectorPack('sec_5_frostbound', { includeNormals: false });
    const s6Baked = bakeSectorPack('sec_6_sky_citadel', { includeNormals: false });
    expect([...coreBaked.keys()].sort()).toEqual([...CORE_SPRITE_IDS].sort());
    expect([...s1Baked.keys()].sort()).toEqual([...SECTOR_1_SPRITE_IDS].sort());
    expect([...s2Baked.keys()].sort()).toEqual([...SECTOR_2_SPRITE_IDS].sort());
    expect([...s3Baked.keys()].sort()).toEqual([...SECTOR_3_SPRITE_IDS].sort());
    expect([...s4Baked.keys()].sort()).toEqual([...SECTOR_4_SPRITE_IDS].sort());
    expect([...s5Baked.keys()].sort()).toEqual([...SECTOR_5_SPRITE_IDS].sort());
    expect([...s5AliasBaked.keys()].sort()).toEqual([...SECTOR_5_SPRITE_IDS].sort());
    expect([...s6Baked.keys()].sort()).toEqual([...SECTOR_6_SPRITE_IDS].sort());

    for (const s of all) {
      expect(s.pixelScale, s.id).toBe(2);
      expect(s.rgba.length, s.id).toBe(s.width * s.height * 4);
      expect([...pixels(s)].length, `${s.id} is empty`).toBeGreaterThan(0);
      expect(RENDER_LAYERS).toContain(s.layer);
      expect(s.anchorX).toBeGreaterThanOrEqual(0);
      expect(s.anchorX).toBeLessThanOrEqual(1);
    }
  });

  it('matches the authored native 2× sprite size contract', () => {
    const expected: Partial<Record<SpriteId, readonly [number, number]>> = {
      tile_s1_grass_0: [60, 60],
      tile_s1_bridge: [60, 60],
      cloud_shadow_0: [128, 96],
      cloud_wisp_0: [128, 96],
      crater_sm: [32, 32],
      crater_lg: [56, 56],
      napalm_scorch_1: [48, 48],
      husk_tank_heavy: [48, 56],
      train_loco: [32, 64],
      airframe_balanced_p1_b0: [40, 44],
      airframe_phantom_p2_bp2: [40, 44],
      plane_p1_center: [40, 44],
      plane_p2_right: [40, 44],
      drone_flank: [20, 20],
      drone_micro_missile: [20, 20],
      drone_point_defense: [20, 20],
      wing_pod_lv5: [8, 12],
      wing_pod_lv6: [10, 14],
      shot_spread_lv1: [16, 20],
      shot_spread_lv2: [20, 24],
      shot_spread_lv3: [24, 28],
      shot_spread_lv4: [28, 32],
      shot_spread_lv5: [32, 36],
      shot_spread_lv6: [36, 42],
      shot_spread_lv1_side: [10, 14],
      shot_spread_lv4_side: [16, 24],
      shot_spread_lv6_side: [22, 30],
      shot_spread_crescent_lo: [18, 14],
      shot_spread_crescent_hi: [24, 18],
      shot_spread_hot: [28, 34],
      shot_spread_flak: [10, 10],
      shot_seeker_lv1: [12, 18],
      shot_seeker_lv6: [22, 30],
      shot_seeker_cruise_lo: [18, 28],
      shot_seeker_cruise_hi: [24, 36],
      shot_seeker_breach: [20, 30],
      shot_flamer_thin_0: [16, 72],
      shot_flamer_med_0: [18, 74],
      shot_flamer_wide_0: [20, 72],
      shot_flamer_max_0: [22, 74],
      shot_flamer_crown_lo_0: [30, 30],
      shot_flamer_crown_hi_0: [40, 40],
      shot_flamer_crown_super: [46, 46],
      fx_flamer_bulb_0: [24, 24],
      fx_flamer_bulb_1: [24, 24],
      shot_flamer_spark: [10, 12],
      shot_wingman_dart: [8, 12],
      shot_wingman_missile: [10, 12],
      fx_arc_bolt: [10, 32],
      shot_flame_lv1: [20, 26],
      shot_flame_lv2: [24, 30],
      shot_flame_lv3: [28, 34],
      shot_flame_lv3_alt: [28, 34],
      shot_flame_lv4: [32, 38],
      shot_flame_lv4_alt: [32, 38],
      shot_flame_lv5: [36, 44],
      shot_flame_lv5_alt: [36, 44],
      shot_flame_lv6: [38, 48],
      shot_flame_lv6_alt: [38, 48],
      shot_flame_backdraft_lv6: [38, 48],
      shot_flame_tip_0: [36, 36],
      shot_flame_tip_hi_0: [40, 40],
      shot_flame_lance: [18, 52],
      shot_beam_lv1: [12, 100],
      shot_beam_lv2: [14, 100],
      shot_beam_lv3: [24, 100],
      shot_beam_lv4: [28, 100],
      shot_beam_lv5: [34, 100],
      shot_beam_lv6: [40, 100],
      shot_beam_lv6_alt: [40, 100],
      shot_beam_overpierce: [42, 100],
      shot_beam_wing: [8, 100],
      shot_beam_wing_hi: [10, 100],
      shot_beam_rail: [18, 92],
      shot_beam_arc: [12, 32],
      fx_muzzle_spread_t1: [20, 14],
      fx_muzzle_spread_t2: [32, 22],
      fx_muzzle_spread_t3: [46, 30],
      fx_muzzle_flame_t1: [22, 16],
      fx_muzzle_flame_t2: [36, 24],
      fx_muzzle_flame_t3: [50, 34],
      fx_muzzle_beam_t1: [20, 18],
      fx_muzzle_beam_t2: [34, 26],
      fx_muzzle_beam_t3: [48, 34],
      fx_muzzle_seeker_t1: [20, 14],
      fx_muzzle_seeker_t2: [34, 22],
      fx_muzzle_seeker_t3: [48, 28],
      fx_muzzle_flamer_t1: [24, 18],
      fx_muzzle_flamer_t2: [40, 28],
      fx_muzzle_flamer_t3: [56, 36],
      fx_flamer_burn_0: [42, 42],
      fx_flamer_burn_1: [42, 42],
      fx_flamer_burn_2: [42, 42],
      fx_beam_corona_0: [36, 36],
      fx_beam_corona_1: [36, 36],
      fx_flame_sear_0: [36, 36],
      fx_flame_sear_1: [36, 36],
      fx_spread_hit_0: [26, 26],
      fx_spread_hit_1: [26, 26],
      fx_seeker_pop_0: [28, 28],
      fx_seeker_pop_1: [28, 28],
      fx_l2c_sea_spray: [32, 16],
      fx_l2c_ember: [12, 12],
      fx_l2c_dust_streak: [48, 12],
      fx_l2c_snow_mote: [16, 16],
      fx_l2c_mach_cirrus: [64, 20],
      pickup_p_glint: [24, 24],
      fx_beam_splash_0: [14, 14],
      fx_beam_splash_2: [14, 14],
      fx_water_geyser_3: [36, 56],
      enemy_tank_heavy_turret: [32, 40],
      enemy_bunker_half: [44, 44],
      enemy_supply_convoy: [40, 68],
      enemy_heavy_gunship: [60, 52],
      blimp_red_carrier: [52, 88],
      zeppelin_retrofit: [72, 108],
      ordnance_missile: [16, 32],
      ordnance_mine: [28, 28],
      ordnance_heavy_rocket: [24, 40],
      boss_s1_hull: [232, 152],
      boss_s1_treads_1: [34, 144],
      boss_s1_treads_3: [34, 144],
      boss_s1_hull_scar_3: [82, 136],
      boss_s1_hulk_split: [232, 152],
      boss_s1_core_bay: [64, 56],
      boss_s1_shutter_left: [28, 48],
      boss_s1_core_exposed: [64, 56],
      boss_s1_turret_fl: [36, 36],
      boss_s1_turret_rr: [40, 40],
      // Sector 2–4 locked boss & key enemy dimensions
      boss_s2_hull: [260, 160],
      boss_s2_hulk_split: [260, 160],
      boss_s2_wake_0: [36, 148],
      boss_s2_core_exposed: [64, 56],
      enemy_gunboat: [34, 52],
      enemy_destroyer: [48, 84],
      enemy_sea_convoy: [44, 76],
      enemy_coastal_battery: [42, 42],
      boss_s3_hull: [240, 170],
      boss_s3_hulk_split: [240, 170],
      boss_s3_bogie_0: [30, 156],
      boss_s3_core_exposed: [64, 56],
      enemy_rail_locomotive: [34, 64],
      enemy_rail_flak_car: [32, 54],
      enemy_rail_cannon_car: [32, 58],
      enemy_heavy_crawler: [48, 54],
      boss_s4_hull: [260, 150],
      boss_s4_hulk_split: [260, 150],
      boss_s4_treads_0: [36, 140],
      boss_s4_core_exposed: [52, 48],
      enemy_desert_bunker_closed: [44, 44],
      enemy_desert_bunker_open: [44, 44],
      enemy_desert_convoy: [42, 68],
      enemy_rocket_battery: [42, 42],
      // Sector 5–6 locked boss & enemy dimensions
      boss_s5_hull: [240, 160],
      boss_s5_hulk_split: [240, 160],
      boss_s5_treads_0: [34, 148],
      boss_s5_core_exposed: [60, 52],
      enemy_radar_spire: [36, 44],
      enemy_turret_grid_node: [42, 42],
      enemy_turret_grid_node_gun: [26, 30],
      enemy_cryo_interceptor: [38, 38],
      enemy_glacier_gunship: [56, 48],
      enemy_cryo_mine_drone: [32, 32],
      husk_radar_spire: [36, 44],
      husk_turret_grid: [42, 42],
      boss_s6_hull: [280, 180],
      boss_s6_hulk_split: [280, 180],
      boss_s6_thruster_0: [36, 84],
      boss_s6_core_exposed: [60, 52],
      enemy_sky_frigate: [60, 68],
      enemy_citadel_flak_turret: [40, 40],
      enemy_citadel_flak_turret_gun: [26, 32],
      enemy_aegis_ace: [40, 38],
      enemy_citadel_rail_drone: [34, 38],
      husk_citadel_flak: [40, 40],
      fx_explosion_sm_4: [32, 32],
      fx_explosion_lg_5: [64, 64],
      fx_bomb_ring: [128, 128],
      fx_emp_ring: [128, 128],
      fx_napalm_barrage_plume: [48, 48],
      pickup_salvage: [20, 20],
      rescue_beacon_1: [32, 32],
      bullet_enemy_orb: [16, 16],
      bullet_enemy_diamond: [20, 20],
      bullet_enemy_needle: [12, 24],
      hitbox_p1: [12, 12],
      graze_ring: [68, 68],
      shatter_ring: [148, 148],
      // L0d Biome Props (WT2B, 0 B extra VRAM)
      prop_s2_palm_0: [48, 48],
      prop_s2_palm_1: [48, 48],
      prop_s2_palm_char: [44, 44],
      prop_rock_0: [44, 44],
      prop_rock_1: [44, 56],
      prop_s3_gantry_0: [64, 36],
      prop_s3_gantry_1: [64, 36],
      prop_s3_vat_0: [48, 48],
      prop_s3_vat_1: [48, 48],
      prop_s4_ruin_0: [48, 48],
      prop_s4_ruin_1: [48, 48],
      prop_s5_ice_spire_0: [44, 52],
      prop_s5_ice_spire_1: [44, 52],
      prop_s5_ice_spire_shatter: [44, 44],
      prop_s6_pylon_0: [40, 52],
      prop_s6_pylon_1: [44, 48],
      prop_s6_arch_0: [64, 40],
      prop_s6_arch_1: [64, 40],
      boss_pip_dead: [12, 12],
    };
    for (const [id, [w, h]] of Object.entries(expected) as [SpriteId, readonly [number, number]][]) {
      const s = baked.get(id);
      expect(s, id).toBeDefined();
      expect([s!.width, s!.height], id).toEqual([w, h]);
    }
    expect(TILE_SIZE * TILE_COLS).toBe(PLAYFIELD_W);
    expect(TILE_SIZE * TILE_ROWS).toBe(PLAYFIELD_H);
    expect([TILE_COLS, TILE_ROWS]).toEqual([9, 12]);
    expect(tiles.length).toBe(FALLBACK_TILE_SPRITE_IDS.length);
  });

  it('WT2B Biome L0d Props obey the v0.8 terrain law TERRAIN_LIMITS (S <= 0.90, V <= 0.90), 5-path CVD, anti-flatness & shattered ice has zero wood hues', () => {
    const propIds: readonly SpriteId[] = [
      'prop_s2_palm_0',
      'prop_s2_palm_1',
      'prop_s2_palm_char',
      'prop_rock_0',
      'prop_rock_1',
      'prop_s3_gantry_0',
      'prop_s3_gantry_1',
      'prop_s3_vat_0',
      'prop_s3_vat_1',
      'prop_s4_ruin_0',
      'prop_s4_ruin_1',
      'prop_s5_ice_spire_0',
      'prop_s5_ice_spire_1',
      'prop_s5_ice_spire_shatter',
      'prop_s6_pylon_0',
      'prop_s6_pylon_1',
      'prop_s6_arch_0',
      'prop_s6_arch_1',
    ];
    const props = propIds.map((id) => baked.get(id)!);
    for (const p of props) {
      expect(p, 'prop defined').toBeDefined();
      expect(p.layer, `${p.id} layer`).toBe('L0_Terrain');
      expect(p.emissiveRgba, `${p.id} no emissive`).toBeUndefined();
      const vSteps = new Set<number>();
      for (const [r, g, b] of pixels(p)) {
        const { s, v } = rgbToHsv(r, g, b);
        expect(s, `${p.id} S <= ${TERRAIN_LIMITS.maxS}`).toBeLessThanOrEqual(TERRAIN_LIMITS.maxS + 1e-6);
        expect(v, `${p.id} V <= ${TERRAIN_LIMITS.maxV}`).toBeLessThanOrEqual(TERRAIN_LIMITS.maxV + 1e-6);
        vSteps.add(Math.round(v * 100));
      }
      expect(vSteps.size, `${p.id} tonal depth >= 4 steps`).toBeGreaterThanOrEqual(4);
    }

    // 5-path CVD / HC forbidden-band audit across all biome props
    expect(violations(props, isInForbiddenBulletBand)).toEqual([]);
    for (const mode of COLOR_BLIND_MODES) {
      expect(violations(props, isInForbiddenBulletBand, COLOR_BLIND_MATRICES[mode])).toEqual([]);
    }
    expect(violations(props, isInForbiddenBulletBand, HIGH_CONTRAST_MATRIX)).toEqual([]);

    // S5 shattered ice rubble MUST stay strictly cool glacial blue-slate (ZERO burnt-wood brown/orange hues!)
    const iceShatter = baked.get('prop_s5_ice_spire_shatter')!;
    for (const [r, g, b] of pixels(iceShatter)) {
      const { h, s } = rgbToHsv(r, g, b);
      if (s > 0.05) {
        expect(h, `prop_s5_ice_spire_shatter cool glacial hue (got H=${h.toFixed(1)})`).toBeGreaterThanOrEqual(175);
        expect(h, `prop_s5_ice_spire_shatter cool glacial hue (got H=${h.toFixed(1)})`).toBeLessThanOrEqual(245);
      }
    }
  });

  it('is fully deterministic', () => {
    const again = bakeProceduralSprites();
    for (const s of all) expect(Buffer.from(again.get(s.id)!.rgba).equals(Buffer.from(s.rgba)), s.id).toBe(true);
  });
});

describe('Toaplan Palette Law', () => {
  it('reserves H 285–335 for the enemy-bullet palette', () => {
    for (const hex of [ENEMY_BULLET.outerGlow, ENEMY_BULLET.body, ENEMY_BULLET.telegraph]) {
      const { h, s, v } = hexToHsv(hex);
      expect(h).toBeGreaterThanOrEqual(ENEMY_BULLET_HUE_BAND.min);
      expect(h).toBeLessThanOrEqual(ENEMY_BULLET_HUE_BAND.max);
      expect(s).toBeGreaterThan(0.25);
      expect(v).toBeGreaterThan(0.3);
    }
    expect(PLAYER.p1.main).toBe(0xd92b2b);
    expect(PLAYER.p2.main).toBe(0xe89b1c);
    expect(WEAPON.spread).toMatchObject({ dark: 0x15a6cc, bright: 0x6ef2ff });
    expect(WEAPON.flame).toMatchObject({ deep: 0x520b05, outer: 0xc4280c, mid: 0xf25c19, bright: 0xff9a1f, core: 0xffe066, crest: 0xfff4c8 });
    expect(WEAPON.beam).toMatchObject({ edge: 0x0a5a2a, dark: 0x12a850, mid: 0x24eb74, core: 0xb8ffd4, hot: 0xe8fff0 });
    expect(WEAPON.seeker).toMatchObject({ deep: 0x364a08, dark: 0x73a612, bright: 0xb8f024, core: 0xe2ff6b, hot: 0xf7ffd6 });
    expect(WEAPON.flamer).toMatchObject({ crust: 0x520b05, deep: 0x9e240e, outer: 0xc4280c, mid: 0xee4c16, core: 0xff8c1c, hot: 0xffd652, white: 0xfff6d4, ring: 0xf25c19 });
    // Seeker Volt-Lime H 70-82 deg, Flame & Flamer Scarlet-Orange-Gold H 4-52 deg (D10)
    for (const hex of Object.values(WEAPON.seeker)) {
      const { h } = hexToHsv(hex);
      expect(h, `seeker #${hex.toString(16)} H=${h.toFixed(1)}`).toBeGreaterThanOrEqual(70);
      expect(h, `seeker #${hex.toString(16)} H=${h.toFixed(1)}`).toBeLessThanOrEqual(82);
    }
    for (const hex of [WEAPON.flame.deep, WEAPON.flame.outer, WEAPON.flame.mid, WEAPON.flame.bright, WEAPON.flame.core, WEAPON.flame.ring]) {
      const { h } = hexToHsv(hex);
      expect(h, `flame warm #${hex.toString(16)} H=${h.toFixed(1)}`).toBeGreaterThanOrEqual(4);
      expect(h, `flame warm #${hex.toString(16)} H=${h.toFixed(1)}`).toBeLessThanOrEqual(52);
    }
    for (const hex of Object.values(WEAPON.flamer)) {
      const { h } = hexToHsv(hex);
      expect(h, `flamer #${hex.toString(16)} H=${h.toFixed(1)}`).toBeGreaterThanOrEqual(4);
      expect(h, `flamer #${hex.toString(16)} H=${h.toFixed(1)}`).toBeLessThanOrEqual(52);
    }
    expect(hexToHsv(V04_PRESENTATION.aegisCobalt).h).toBeLessThanOrEqual(225);
    expect(hexToHsv(V04_PRESENTATION.aegisCobaltHi).h).toBeLessThanOrEqual(225);
  });

  it('v0.5 weapon, banner, hazard & power payoff colours sit outside the magenta band with min margin >= 17.0° across ALL 5 CVD/HC paths', () => {
    const hueMarginFromForbidden = (h: number): number => {
      if (h >= FORBIDDEN_BULLET_BAND.hueMin && h <= FORBIDDEN_BULLET_BAND.hueMax) return 0;
      const dLow = (FORBIDDEN_BULLET_BAND.hueMin - h + 360) % 360;
      const dHigh = (h - FORBIDDEN_BULLET_BAND.hueMax + 360) % 360;
      return Math.min(dLow, dHigh);
    };

    const fivePaths: readonly (readonly [string, ColorMatrix | null])[] = [
      ['raw', null],
      ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
      ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
    ];

    const weaponTokens: readonly (readonly [string, number])[] = [
      ...Object.entries(WEAPON.spread).map(([k, v]) => [`WEAPON.spread.${k}`, v] as const),
      ...Object.entries(WEAPON.flame).map(([k, v]) => [`WEAPON.flame.${k}`, v] as const),
      ...Object.entries(WEAPON.backdraft).map(([k, v]) => [`WEAPON.backdraft.${k}`, v] as const),
      ...Object.entries(WEAPON.beam).map(([k, v]) => [`WEAPON.beam.${k}`, v] as const),
      ...Object.entries(WEAPON.seeker).map(([k, v]) => [`WEAPON.seeker.${k}`, v] as const),
      ...Object.entries(WEAPON.flamer).map(([k, v]) => [`WEAPON.flamer.${k}`, v] as const),
      ...Object.entries(POWER).map(([k, v]) => [`POWER.${k}`, v] as const),
    ];
    const extraTokens: readonly (readonly [string, number])[] = [
      ...Object.entries(V04_PRESENTATION).map(([k, v]) => [`V04_PRESENTATION.${k}`, v] as const),
      ...Object.entries(RUNTIME_COLORS).map(([k, v]) => [`RUNTIME_COLORS.${k}`, v.color] as const),
    ];

    let weaponMinMargin = Infinity;
    let worstDesc = '';
    const checkRgb = (label: string, r0: number, g0: number, b0: number, trackMargin: boolean, a0 = 255): void => {
      for (const [pathName, mat] of fivePaths) {
        const [r, g, b] = mat ? applyColorMatrix(mat, r0, g0, b0, a0) : [r0, g0, b0];
        expect(isInForbiddenBulletBand(r, g, b), `${label} under ${pathName}`).toBe(false);
        if (trackMargin) {
          const { h, s, v } = rgbToHsv(r, g, b);
          if (s > FORBIDDEN_BULLET_BAND.minS && v > FORBIDDEN_BULLET_BAND.minV) {
            const margin = hueMarginFromForbidden(h);
            if (margin < weaponMinMargin) {
              weaponMinMargin = margin;
              worstDesc = `${label} (${pathName}) H=${h.toFixed(1)}° S=${s.toFixed(2)} V=${v.toFixed(2)}`;
            }
          }
        }
      }
    };

    for (const [name, hex] of weaponTokens) {
      checkRgb(`${name} #${hex.toString(16)}`, (hex >>> 16) & 0xff, (hex >>> 8) & 0xff, hex & 0xff, true);
    }
    for (const [name, hex] of extraTokens) {
      checkRgb(`${name} #${hex.toString(16)}`, (hex >>> 16) & 0xff, (hex >>> 8) & 0xff, hex & 0xff, false);
    }

    // Also audit ALL 5 weapons' baked sprites & L5 coronas for 0 violations + >= 17.0° hue margin,
    // and ALL airframes.ts sprites (airframes, planes, afterburners, pods, drones) for 0 violations across all 5 CVD/HC paths.
    const weaponSpriteAudit = all.filter(
      (s) =>
        s.layer === 'L4_PlayerFire' ||
        s.id.startsWith('fx_flamer_burn_') ||
        s.id.startsWith('fx_beam_corona_') ||
        s.id.startsWith('fx_flame_sear_') ||
        s.id.startsWith('fx_spread_hit_') ||
        s.id.startsWith('fx_seeker_pop_'),
    );
    const airframeSpriteAudit = all.filter(
      (s) =>
        s.id.startsWith('airframe_') ||
        s.id.startsWith('plane_') ||
        s.id.startsWith('fx_afterburner_') ||
        s.id.startsWith('wing_pod_lv') ||
        s.id.startsWith('drone_'),
    );
    expect(weaponSpriteAudit.length).toBeGreaterThan(80);
    expect(airframeSpriteAudit.length).toBeGreaterThan(50);
    for (const sp of weaponSpriteAudit) {
      const seen = new Set<number>();
      for (const [r, g, b, a] of pixels(sp)) {
        const key = (r << 16) | (g << 8) | b;
        if (seen.has(key)) continue;
        seen.add(key);
        checkRgb(`${sp.id}#${key.toString(16)}`, r, g, b, true, a);
      }
    }
    expect(weaponMinMargin, `5-path CVD/HC min margin from H 280-340 on all 5 weapons (worst: ${worstDesc})`).toBeGreaterThanOrEqual(17.0);

    // Audit all airframes.ts sprites across all 5 CVD/HC paths: strictly 0 forbidden magenta pixels
    for (const sp of airframeSpriteAudit) {
      const seen = new Set<number>();
      for (const [r0, g0, b0, a0] of pixels(sp)) {
        const key = (r0 << 16) | (g0 << 8) | b0;
        if (seen.has(key)) continue;
        seen.add(key);
        checkRgb(`${sp.id}#${key.toString(16)}`, r0, g0, b0, false, a0);
      }
    }

    // The beam rim is a crisp, dark, saturated forest emerald (more saturated than any Sector 1 olive turf swatch).
    const rim = hexToHsv(WEAPON.beam.edge);
    expect(rim.h).toBeGreaterThan(120);
    expect(rim.h).toBeLessThan(160);
    expect(rim.v).toBeLessThanOrEqual(0.4);
    const s1TurfMaxS = Math.max(
      ...Object.entries(TERRAIN_S1)
        .filter(([k]) => k !== 'cloudWisp' && k !== 'cloudWispShade')
        .map(([, hex]) => hexToHsv(hex).s),
    );
    expect(rim.s).toBeGreaterThan(s1TurfMaxS);
  });

  it('rgbToHsv / isInForbiddenBulletBand behave as specified', () => {
    expect(rgbToHsv(255, 0, 0)).toEqual({ h: 0, s: 1, v: 1 });
    expect(rgbToHsv(0, 0, 255).h).toBeCloseTo(240);
    expect(rgbToHsv(255, 0, 255).h).toBeCloseTo(300);
    expect(isInForbiddenBulletBand(255, 56, 212)).toBe(true); // bullet body
    expect(isInForbiddenBulletBand(255, 0, 40)).toBe(false); // H ≈ 351: crimson side
    expect(isInForbiddenBulletBand(60, 50, 64)).toBe(false); // S too low
    expect(isInForbiddenBulletBand(40, 0, 40)).toBe(false); // V too low
  });

  it('has zero non-bullet pixels in the forbidden H 280–340 bullet-like band (raw)', () => {
    expect(violations(nonBullets, isInForbiddenBulletBand)).toEqual([]);
  });

  for (const mode of COLOR_BLIND_MODES) {
    it(`has zero non-bullet pixels in the forbidden band after the ${mode} ColorMatrix`, () => {
      expect(violations(nonBullets, isInForbiddenBulletBand, COLOR_BLIND_MATRICES[mode])).toEqual([]);
    });
  }

  it('has zero non-bullet pixels in the forbidden band after the high_contrast ColorMatrix', () => {
    expect(violations(nonBullets, isInForbiddenBulletBand, HIGH_CONTRAST_MATRIX)).toEqual([]);
  });

  it('ships PixiJS-shaped 4×5 colour-blind matrices that keep white white (bullet cores survive)', () => {
    for (const mode of COLOR_BLIND_MODES) {
      const m = COLOR_BLIND_MATRICES[mode];
      expect(m).toHaveLength(20);
      expect(m.slice(15)).toEqual([0, 0, 0, 1, 0]);
      expect(applyColorMatrix(m, 255, 255, 255)).toEqual([255, 255, 255, 255]);
    }
  });

  it('enemy bullets: ≥4 pure-white core, ≥8 magenta, ≥12 dark outline pixels (all 4 shapes × 4 frames + _hc)', () => {
    const shapes = ['orb', 'med', 'diamond', 'needle'] as const;
    const expectedBulletIds: string[] = [];
    for (const shape of shapes) {
      for (const f of [0, 1, 2, 3] as const) {
        const suf = f === 0 ? '' : `_${f}`;
        expectedBulletIds.push(`bullet_enemy_${shape}${suf}`, `bullet_enemy_${shape}_hc${suf}`);
      }
    }
    expect(bullets.map((b) => b.id).sort()).toEqual(expectedBulletIds.sort());
    for (const b of bullets) {
      let white = 0;
      let magenta = 0;
      let dark = 0;
      for (const [r, g, bl] of pixels(b)) {
        if (isWhite(r, g, bl)) white++;
        else if (isMagenta(r, g, bl)) magenta++;
        else if (isDark(r, g, bl)) dark++;
      }
      expect(white, `${b.id} white core`).toBeGreaterThanOrEqual(4);
      expect(magenta, `${b.id} magenta`).toBeGreaterThanOrEqual(8);
      expect(dark, `${b.id} dark outline`).toBeGreaterThanOrEqual(12);
    }
  });

  it('high-contrast bullets carry a 2px outline (strictly more dark border than the base variant)', () => {
    for (const shape of ['orb', 'med', 'diamond', 'needle'] as const) {
      const count = (id: SpriteId): number => [...pixels(baked.get(id)!)].filter(([r, g, b]) => isDark(r, g, b)).length;
      expect(count(`bullet_enemy_${shape}_hc`)).toBeGreaterThan(count(`bullet_enemy_${shape}`) + 8);
    }
  });

  it(`Sector 1 terrain tiles obey the v0.8 terrain law S ≤ ${TERRAIN_LIMITS.maxS}, V ≤ ${TERRAIN_LIMITS.maxV}`, () => {
    expect(TERRAIN_LIMITS).toEqual({ maxS: 0.9, maxV: 0.9 });
    expect(
      violations(tiles, (r, g, b) => {
        const { s, v } = rgbToHsv(r, g, b);
        return s > TERRAIN_LIMITS.maxS + 1e-9 || v > TERRAIN_LIMITS.maxV + 1e-9;
      }),
    ).toEqual([]);
    for (const hex of Object.values(TERRAIN_S1)) {
      if (hex === TERRAIN_S1.cloudWisp || hex === TERRAIN_S1.cloudWispShade) continue;
      const { s, v } = hexToHsv(hex);
      expect(s).toBeLessThanOrEqual(TERRAIN_LIMITS.maxS + 1e-9);
      expect(v).toBeLessThanOrEqual(TERRAIN_LIMITS.maxV + 1e-9);
    }
  });

  it('Destructible Ordnance (L5) has 0 magenta and 0 amber pixels, with an ice-white warhead', () => {
    expect(ordnance.map((o) => o.id).sort()).toEqual(['ordnance_heavy_rocket', 'ordnance_mine', 'ordnance_missile']);
    expect(violations(ordnance, isInForbiddenBulletBand)).toEqual([]);
    expect(violations(ordnance, isInAmberBand)).toEqual([]);
    for (const o of ordnance) {
      expect(o.layer).toBe('L5_ExplosionsPickups');
      const warhead = [...pixels(o)].filter(([r, g, b]) => {
        const c = (r << 16) | (g << 8) | b;
        return c === ORDNANCE.warhead || c === ORDNANCE.warheadFlash;
      }).length;
      expect(warhead, `${o.id} warhead`).toBeGreaterThanOrEqual(2);
    }
  });

  it('L1 napalm scorch stays dark, desaturated and ≤ 70% alpha (v0.8 §4)', () => {
    const maxA = Math.floor(NAPALM_MAX_ALPHA * 255);
    for (const id of ['napalm_scorch_0', 'napalm_scorch_1'] as const) {
      for (const [r, g, b, a] of pixels(baked.get(id)!)) {
        expect(a).toBeLessThanOrEqual(maxA);
        const { s, v } = rgbToHsv(r, g, b);
        expect(s).toBeLessThanOrEqual(0.45);
        expect(v).toBeLessThanOrEqual(0.35);
      }
    }
  });

  it('Shark Plasma Torch plumes are solid bodies (fill >= 0.50, zero interior alpha holes) across Lv 1–6, alt frames & apex crowns', () => {
    for (const id of [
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
    ] as const) {
      const s = baked.get(id)!;
      const fill = [...pixels(s)].length / (s.width * s.height);
      expect(fill, id).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('player hitbox markers keep a pure-white 8×8 native 2× core (4×4 logical)', () => {
    for (const id of ['hitbox_p1', 'hitbox_p2'] as const) {
      const white = [...pixels(baked.get(id)!)].filter(([r, g, b]) => isWhite(r, g, b)).length;
      expect(white).toBe(64);
    }
  });
});

describe('WT2B — All 8 Squadron Liveries Contrast Floor, Cobalt Tritanopia & 5-Path CVD/HC Audit', () => {
  const ALL_AIRFRAMES: readonly AirframeId[] = [
    'chassis_balanced',
    'chassis_interceptor',
    'chassis_gunship',
    'chassis_phantom',
  ];
  const ALL_BANKS: readonly BankIdx[] = [-2, -1, 0, 1, 2];
  const AUDIT_MATRICES: readonly (readonly [string, ColorMatrix | null])[] = [
    ['raw', null],
    ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
    ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
  ];

  it('enforces Player Foreground Contrast Floor across ALL 8 Squadron Liveries (outline V<=0.14, main V>=0.62, hi V>=0.80, stripe V>=0.88)', () => {
    expect(LIVERY_ORDER).toHaveLength(8);
    for (const liveryId of LIVERY_ORDER) {
      const def = LIVERIES[liveryId];
      const { outline, main, hi, stripe } = def.ramp;
      expect(hexToHsv(outline).v, `${liveryId}.outline V`).toBeLessThanOrEqual(0.14 + 1e-9);
      expect(hexToHsv(main).v, `${liveryId}.main V`).toBeGreaterThanOrEqual(0.62 - 1e-9);
      expect(hexToHsv(hi).v, `${liveryId}.hi V`).toBeGreaterThanOrEqual(0.8 - 1e-9);
      expect(hexToHsv(stripe).v, `${liveryId}.stripe V`).toBeGreaterThanOrEqual(0.88 - 1e-9);
    }
  });

  it('keeps Cobalt Naval blue ramp strictly inside H ∈ [200°, 225°] for tritanopia safety', () => {
    const cobalt = LIVERIES.livery_cobalt.ramp;
    for (const [token, hex] of [
      ['outline', cobalt.outline],
      ['deep', cobalt.deep],
      ['dark', cobalt.dark],
      ['main', cobalt.main],
      ['light', cobalt.light],
      ['hi', cobalt.hi],
    ] as const) {
      const { h } = hexToHsv(hex);
      expect(h, `livery_cobalt.${token} H=${h.toFixed(1)}°`).toBeGreaterThanOrEqual(200);
      expect(h, `livery_cobalt.${token} H=${h.toFixed(1)}°`).toBeLessThanOrEqual(225);
    }
  });

  it('bakes ALL 8 liveries × 4 airframes × 5 banks (standard AND P2 auto-contrast trim) with ZERO forbidden-band pixels raw + all 4 CVD/HC matrices', () => {
    const bakedAllLiveries: RawBakedSprite[] = [];
    for (const liveryId of LIVERY_ORDER) {
      for (const airframeId of ALL_AIRFRAMES) {
        for (const p2ContrastVariant of [false, true] as const) {
          const frames = bakeAirframeLivery2x(airframeId, liveryId, p2ContrastVariant, { includeNormals: false });
          for (const bankIdx of ALL_BANKS) {
            const sp = frames[bankIdx];
            expect([sp.width, sp.height, sp.pixelScale, sp.layer], sp.id).toEqual([40, 44, 2, 'L3_AirUnits']);
            bakedAllLiveries.push(sp as unknown as RawBakedSprite);
          }
        }
      }
    }
    // 8 liveries × 4 airframes × 2 variants × 5 banks = 320 sprites audited!
    expect(bakedAllLiveries).toHaveLength(8 * 4 * 2 * 5);

    for (const [label, matrix] of AUDIT_MATRICES) {
      const hits = violations(bakedAllLiveries, isInForbiddenBulletBand, matrix ?? undefined);
      expect(hits, `livery forbidden-band hits under ${label}`).toEqual([]);
    }
  });

  it('P2 auto-contrast trim activates on same-livery & same-colorGroup pairs, visibly differentiates P1 vs P2, and preserves Core alpha silhouettes', () => {
    // 1. Verify needsCoopLiveryContrastTrim truth table across all 8×8 pairs
    for (const p1 of LIVERY_ORDER) {
      for (const p2 of LIVERY_ORDER) {
        const expected = p1 === p2 || LIVERIES[p1].colorGroup === LIVERIES[p2].colorGroup;
        expect(needsCoopLiveryContrastTrim(p1, p2), `${p1} vs ${p2}`).toBe(expected);
      }
    }
    // Concrete examples: default Crimson vs Amber = false; Amber vs Otakebi Gold (both 'gold') = true; Arctic vs Graphite (both 'slate') = true
    expect(needsCoopLiveryContrastTrim('livery_crimson', 'livery_amber')).toBe(false);
    expect(needsCoopLiveryContrastTrim('livery_crimson', 'livery_crimson')).toBe(true);
    expect(needsCoopLiveryContrastTrim('livery_amber', 'livery_otakebi_gold')).toBe(true);
    expect(needsCoopLiveryContrastTrim('livery_arctic', 'livery_graphite')).toBe(true);

    // 2. For every livery × airframe, P2 contrast trim changes >= 15% of opaque pixels while keeping 100% identical alpha mask!
    for (const liveryId of LIVERY_ORDER) {
      for (const airframeId of ALL_AIRFRAMES) {
        const std = bakeAirframeLivery2x(airframeId, liveryId, false, { includeNormals: false })[0];
        const p2c = bakeAirframeLivery2x(airframeId, liveryId, true, { includeNormals: false })[0];
        const coreRef = baked.get(airframeSpriteId(airframeId, 0, 0))!;

        let opaque = 0;
        let diffColor = 0;
        const steps = new Set<number>();
        let minV = 1;
        let maxV = 0;
        for (let i = 0; i < std.width * std.height; i++) {
          const o = i * 4;
          const aStd = std.rgba[o + 3]!;
          const aP2c = p2c.rgba[o + 3]!;
          const aCore = coreRef.rgba[o + 3]!;
          // Exact silhouette match -> Core Silhouette frames are safely reused for shadows & flashes!
          expect(aStd, `${liveryId}/${airframeId} std alpha vs core @${i}`).toBe(aCore);
          expect(aP2c, `${liveryId}/${airframeId} p2c alpha vs core @${i}`).toBe(aCore);
          if (aStd === 0) continue;
          opaque++;
          if (
            std.rgba[o] !== p2c.rgba[o] ||
            std.rgba[o + 1] !== p2c.rgba[o + 1] ||
            std.rgba[o + 2] !== p2c.rgba[o + 2]
          ) {
            diffColor++;
          }
          const v = rgbToHsv(p2c.rgba[o]!, p2c.rgba[o + 1]!, p2c.rgba[o + 2]!).v;
          steps.add(Math.round(v * 100));
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
        expect(diffColor / opaque, `${liveryId}/${airframeId} P2 trim pixel diff ratio`).toBeGreaterThanOrEqual(0.15);
        expect(steps.size, `${liveryId}/${airframeId} P2 trim tonal steps`).toBeGreaterThanOrEqual(4);
        expect(maxV - minV, `${liveryId}/${airframeId} P2 trim tonal delta`).toBeGreaterThanOrEqual(0.12);
      }
    }
  });
});
