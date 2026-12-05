/**
 * Headless Palette Law audit (CORE_DESIGN v1.2 §8.1, IMPLEMENTATION_PLAN v1.1 §5.1, v0.1a-G5a).
 * Bakes every procedural sprite in Node (zero WebGL/DOM) and checks pixels directly.
 */
import { describe, expect, it } from 'vitest';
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
  SPRITE_IDS,
  bakeProceduralSprites,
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
  it('bakes every v0.1a + v0.1b sprite with exact dimensions and visible pixels', () => {
    expect(baked.size).toBe(SPRITE_IDS.length);
    expect(SPRITE_IDS.length).toBe(116); // full v0.1a + v0.1b + v0.2 level-distinct weapon manifest
    for (const s of all) {
      expect(s.rgba.length, s.id).toBe(s.width * s.height * 4);
      expect([...pixels(s)].length, `${s.id} is empty`).toBeGreaterThan(0);
      expect(RENDER_LAYERS).toContain(s.layer);
      expect(s.anchorX).toBeGreaterThanOrEqual(0);
      expect(s.anchorX).toBeLessThanOrEqual(1);
    }
  });

  it('matches the authored sprite size contract', () => {
    const expected: Partial<Record<SpriteId, readonly [number, number]>> = {
      tile_s1_grass_0: [30, 30],
      tile_s1_bridge: [30, 30],
      cloud_shadow_0: [64, 48],
      cloud_wisp_0: [64, 48],
      crater_sm: [16, 16],
      crater_lg: [28, 28],
      napalm_scorch_1: [24, 24],
      plane_p1_center: [20, 22],
      plane_p2_right: [20, 22],
      drone_flank: [10, 10],
      shot_spread_lv1: [7, 8],
      shot_spread_lv2: [7, 9],
      shot_spread_lv3: [9, 11],
      shot_spread_lv4: [11, 12],
      shot_spread_lv1_side: [5, 5],
      shot_spread_lv4_side: [7, 9],
      shot_spread_flak: [5, 5],
      shot_flame_lv1: [11, 20],
      shot_flame_lv3_alt: [15, 24],
      shot_flame_lv4: [16, 26],
      shot_flame_backdraft_lv4: [16, 26],
      shot_flame_tip_0: [16, 16],
      shot_beam_lv1: [6, 46],
      shot_beam_lv2: [7, 46],
      shot_beam_lv3: [9, 46],
      shot_beam_lv4: [11, 46],
      shot_beam_wing: [4, 46],
      shot_beam_rail: [9, 46],
      shot_beam_arc: [6, 16],
      fx_muzzle_spread: [9, 5],
      fx_muzzle_flame: [9, 8],
      fx_muzzle_beam: [9, 12],
      pickup_p_glint: [12, 12],
      fx_beam_splash_0: [5, 5],
      enemy_supply_convoy: [20, 34],
      enemy_heavy_gunship: [30, 26],
      blimp_red_carrier: [26, 44],
      zeppelin_retrofit: [36, 54],
      ordnance_missile: [8, 16],
      ordnance_mine: [14, 14],
      ordnance_heavy_rocket: [12, 20],
      boss_s1_hull: [116, 76],
      boss_s1_treads_1: [116, 76],
      boss_s1_core_exposed: [32, 28],
      boss_s1_turret_fl: [18, 18],
      boss_s1_turret_rr: [20, 20],
      fx_explosion_sm_4: [16, 16],
      fx_explosion_lg_5: [32, 32],
      fx_bomb_ring: [64, 64],
      pickup_salvage: [10, 10],
      rescue_beacon_1: [16, 16],
      bullet_enemy_orb: [8, 8],
      bullet_enemy_diamond: [10, 10],
      bullet_enemy_needle: [6, 12],
      hitbox_p1: [6, 6],
      graze_ring: [34, 34],
      shatter_ring: [74, 74],
      boss_pip_dead: [6, 6],
    };
    for (const [id, [w, h]] of Object.entries(expected) as [SpriteId, readonly [number, number]][]) {
      const s = baked.get(id);
      expect(s, id).toBeDefined();
      expect([s!.width, s!.height], id).toEqual([w, h]);
    }
    expect(TILE_SIZE * TILE_COLS).toBe(PLAYFIELD_W);
    expect(TILE_SIZE * TILE_ROWS).toBe(PLAYFIELD_H);
    expect([TILE_COLS, TILE_ROWS]).toEqual([9, 12]);
    expect(tiles.length).toBe(8);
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

  it('player hitbox markers keep a pure-white 4×4 core', () => {
    for (const id of ['hitbox_p1', 'hitbox_p2'] as const) {
      const white = [...pixels(baked.get(id)!)].filter(([r, g, b]) => isWhite(r, g, b)).length;
      expect(white).toBe(16);
    }
  });
});
