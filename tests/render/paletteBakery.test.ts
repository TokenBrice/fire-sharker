/**
 * Headless Palette Law audit (CORE_DESIGN v1.2 §8.1, IMPLEMENTATION_PLAN v1.1 §5.1, v0.1a-G5a).
 * Bakes every procedural sprite in Node (zero WebGL/DOM) and checks pixels directly.
 */
import { describe, expect, it } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  ENEMY_BULLET,
  ENEMY_BULLET_HUE_BAND,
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
  WEAPON,
  applyColorMatrix,
  hexToHsv,
  isInAmberBand,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorMatrix,
} from '@render/palette';
import {
  CORE_SPRITE_IDS,
  FALLBACK_TILE_SPRITE_IDS,
  SECTOR_1_SPRITE_IDS,
  SPRITE_IDS,
  bakeCoreSprites,
  bakeProceduralSprites,
  bakeSectorPack,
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
  it('partitions Core, Sector 1, and Fallback Tile manifests cleanly and bakes every 2× sprite with visible pixels', () => {
    expect(baked.size).toBe(SPRITE_IDS.length);
    expect(SPRITE_IDS.length).toBe(
      CORE_SPRITE_IDS.length + SECTOR_1_SPRITE_IDS.length + FALLBACK_TILE_SPRITE_IDS.length,
    );

    const s1Set = new Set<string>(SECTOR_1_SPRITE_IDS);
    const tileSet = new Set<string>(FALLBACK_TILE_SPRITE_IDS);
    for (const id of CORE_SPRITE_IDS) {
      expect(s1Set.has(id), `${id} duplicated in Sector 1`).toBe(false);
      expect(tileSet.has(id), `${id} duplicated in Fallback Tiles`).toBe(false);
      expect(id.startsWith('tile_s1_'), `${id} tile leaked into Core`).toBe(false);
    }
    for (const id of SECTOR_1_SPRITE_IDS) {
      expect(tileSet.has(id), `${id} duplicated in Fallback Tiles`).toBe(false);
    }

    const coreBaked = bakeCoreSprites({ includeNormals: false });
    const s1Baked = bakeSectorPack('sec_1_emerald_foothills', { includeNormals: false });
    expect([...coreBaked.keys()].sort()).toEqual([...CORE_SPRITE_IDS].sort());
    expect([...s1Baked.keys()].sort()).toEqual([...SECTOR_1_SPRITE_IDS].sort());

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
      shot_spread_lv1: [14, 16],
      shot_spread_lv2: [16, 18],
      shot_spread_lv3: [20, 20],
      shot_spread_lv4: [22, 24],
      shot_spread_lv1_side: [10, 10],
      shot_spread_lv4_side: [14, 18],
      shot_spread_flak: [10, 10],
      shot_flame_lv1: [22, 40],
      shot_flame_lv3_alt: [28, 48],
      shot_flame_lv4: [32, 52],
      shot_flame_backdraft_lv4: [32, 52],
      shot_flame_tip_0: [32, 32],
      shot_beam_lv1: [12, 92],
      shot_beam_lv2: [14, 92],
      shot_beam_lv3: [18, 92],
      shot_beam_lv4: [22, 92],
      shot_beam_wing: [8, 92],
      shot_beam_rail: [18, 92],
      shot_beam_arc: [12, 32],
      fx_muzzle_spread: [18, 10],
      fx_muzzle_flame: [18, 16],
      fx_muzzle_beam: [18, 24],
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
      fx_explosion_sm_4: [32, 32],
      fx_explosion_lg_5: [64, 64],
      fx_bomb_ring: [128, 128],
      pickup_salvage: [20, 20],
      rescue_beacon_1: [32, 32],
      bullet_enemy_orb: [16, 16],
      bullet_enemy_diamond: [20, 20],
      bullet_enemy_needle: [12, 24],
      hitbox_p1: [12, 12],
      graze_ring: [68, 68],
      shatter_ring: [148, 148],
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
    expect(WEAPON.flame).toMatchObject({ outer: 0xd93814, mid: 0xff851b, core: 0xffdd66 });
    expect(WEAPON.beam).toMatchObject({ edge: 0x0a5a2a, dark: 0x12a850, mid: 0x24eb74, core: 0xb8ffd4, hot: 0xe8fff0 });
  });

  it('v0.2 beam rim, flame cobalt lick and power payoff colours sit outside the magenta band (raw + every colour-blind matrix)', () => {
    const v02 = [
      WEAPON.beam.edge,
      WEAPON.beam.hot,
      WEAPON.spread.deep,
      ...Object.values(WEAPON.flame),
      ...Object.values(POWER),
    ];
    for (const hex of v02) {
      const [r, g, b] = [(hex >>> 16) & 0xff, (hex >>> 8) & 0xff, hex & 0xff];
      expect(isInForbiddenBulletBand(r, g, b), `#${hex.toString(16)} raw`).toBe(false);
      for (const mode of COLOR_BLIND_MODES) {
        const [r2, g2, b2] = applyColorMatrix(COLOR_BLIND_MATRICES[mode], r, g, b);
        expect(isInForbiddenBulletBand(r2, g2, b2), `#${hex.toString(16)} ${mode}`).toBe(false);
      }
    }
    // The beam rim is a crisp, dark, saturated forest emerald (high contrast vs Sector 1 olive turf).
    const rim = hexToHsv(WEAPON.beam.edge);
    expect(rim.h).toBeGreaterThan(120);
    expect(rim.h).toBeLessThan(160);
    expect(rim.v).toBeLessThanOrEqual(0.4);
    expect(rim.s).toBeGreaterThan(TERRAIN_LIMITS.maxS);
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

  it('has zero non-bullet pixels in the forbidden H 275–345 band (raw)', () => {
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

  it('enemy bullets: ≥4 pure-white core, ≥8 magenta, ≥12 dark outline pixels (all shapes + _hc)', () => {
    expect(bullets.map((b) => b.id).sort()).toEqual(
      [
        'bullet_enemy_diamond',
        'bullet_enemy_diamond_hc',
        'bullet_enemy_needle',
        'bullet_enemy_needle_hc',
        'bullet_enemy_orb',
        'bullet_enemy_orb_hc',
      ].sort(),
    );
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
    for (const shape of ['orb', 'diamond', 'needle'] as const) {
      const count = (id: SpriteId): number => [...pixels(baked.get(id)!)].filter(([r, g, b]) => isDark(r, g, b)).length;
      expect(count(`bullet_enemy_${shape}_hc`)).toBeGreaterThan(count(`bullet_enemy_${shape}`) + 8);
    }
  });

  it(`Sector 1 terrain tiles obey S ≤ ${TERRAIN_LIMITS.maxS}, V ≤ ${TERRAIN_LIMITS.maxV} (≤ 0.50 gate)`, () => {
    expect(
      violations(tiles, (r, g, b) => {
        const { s, v } = rgbToHsv(r, g, b);
        return s > TERRAIN_LIMITS.maxS + 1e-9 || v > TERRAIN_LIMITS.maxV + 1e-9;
      }),
    ).toEqual([]);
    for (const hex of Object.values(TERRAIN_S1)) {
      if (hex === TERRAIN_S1.cloudWisp || hex === TERRAIN_S1.cloudWispShade) continue;
      const { s, v } = hexToHsv(hex);
      expect(s).toBeLessThanOrEqual(0.45 + 1e-9);
      expect(v).toBeLessThanOrEqual(0.5);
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

  it('L1 napalm scorch stays dark, desaturated and ≤ 40% alpha', () => {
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

  it('Shark Fire plumes are tapered teardrops with ~55–60% interior fill', () => {
    for (const id of [
      'shot_flame_lv1',
      'shot_flame_lv2',
      'shot_flame_lv3',
      'shot_flame_lv3_alt',
      'shot_flame_lv4',
      'shot_flame_backdraft_lv1',
      'shot_flame_backdraft_lv2',
      'shot_flame_backdraft_lv3',
      'shot_flame_backdraft_lv4',
      'shot_flame_tip_0',
      'shot_flame_tip_1',
    ] as const) {
      const s = baked.get(id)!;
      const fill = [...pixels(s)].length / (s.width * s.height);
      expect(fill, id).toBeGreaterThanOrEqual(0.5);
      expect(fill, id).toBeLessThanOrEqual(0.65);
    }
  });

  it('player hitbox markers keep a pure-white 8×8 native 2× core (4×4 logical)', () => {
    for (const id of ['hitbox_p1', 'hitbox_p2'] as const) {
      const white = [...pixels(baked.get(id)!)].filter(([r, g, b]) => isWhite(r, g, b)).length;
      expect(white).toBe(64);
    }
  });
});
