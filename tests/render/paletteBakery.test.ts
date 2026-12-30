/**
 * Headless Palette Law & Code-Painted Core Sprite Audit.
 *
 * Bakes every surviving code-painted Core sprite (49 Core 2× sprites + 667 v0.8 1× FX sprites)
 * in Node (zero WebGL/DOM) and verifies:
 *  - Exact manifest completeness, dimensions, layers, anchors, and byte-level determinism.
 *  - Core Atlas packing & VRAM envelope (`createHybridSpriteAtlas`).
 *  - Plane bank/socket geometry helpers (`PLANE_SPRITE_IDS`, `BANK_TRANSFORMS`, `bankSideScale`,
 *    `PLANE_PROPULSION`, `PLANE_WING_POD_SOCKETS`).
 *  - Full 5-path Palette Law / CVD / High-Contrast audit (raw, deuteranopia, protanopia,
 *    tritanopia, high_contrast): strictly ZERO forbidden magenta pixels across every non-bullet
 *    sprite and every runtime color token, plus >= 17.0° hue margin on weapon tokens.
 *  - Sovereign L6 Enemy Bullets (all 32 sprites): unlit, >= 4 pure-white core, >= 8 magenta,
 *    >= 12 dark outline px, and strictly thicker `_hc` outlines.
 *  - L1 napalm scorch alpha (`<= NAPALM_MAX_ALPHA`) & desaturation limits; L5 ordnance zero
 *    magenta & zero amber.
 */
import { describe, expect, it } from 'vitest';
import type { BufferImageSource } from 'pixi.js';
import { PLANE_HULLS } from '@content/planeHulls';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  ENEMY_BULLET,
  ENEMY_BULLET_HUE_BAND,
  FORBIDDEN_BULLET_BAND,
  NAPALM_MAX_ALPHA,
  PLAYER,
  POWER,
  RENDER_LAYERS,
  TERRAIN_LIMITS,
  TERRAIN_S1,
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
  ATLAS_GUTTER_PX,
  ATLAS_VRAM_BUDGET_BYTES,
  createHybridSpriteAtlas,
  sliceManifestSprites,
  type SpriteManifestV1,
} from '@render/sprites/atlas';
import {
  BANK_SUFFIX,
  BANK_TRANSFORMS,
  CORE_SPRITE_IDS,
  DRONE_SPRITE_IDS,
  PLANE_PROPULSION,
  PLANE_SPRITE_IDS,
  PLANE_WING_POD_SOCKETS,
  V8_FX_SPRITE_IDS,
  bakeCoreAtlasSprites,
  bakeCoreSprites,
  bakeProceduralSprites,
  bankSideScale,
  coreSpritePixelScale,
  coreSpriteSize,
  planeSpriteId,
  type BankIdx,
  type RawBakedSprite,
  type SpriteId,
} from '@render/sprites/proceduralBakery';

const baked = bakeProceduralSprites({ includeNormals: false });
const all = [...baked.values()];
const bullets = all.filter((s) => s.layer === 'L6_EnemyBullets');
const nonBullets = all.filter((s) => s.layer !== 'L6_EnemyBullets');
const ordnance = all.filter((s) => s.id.startsWith('v8_fx_ordnance_'));

function* pixels(s: { readonly rgba: Uint8ClampedArray }): Generator<readonly [number, number, number, number, number]> {
  for (let i = 0; i < s.rgba.length; i += 4) {
    const a = s.rgba[i + 3]!;
    if (a > 0) yield [s.rgba[i]!, s.rgba[i + 1]!, s.rgba[i + 2]!, a, i >> 2];
  }
}

function violations(list: readonly RawBakedSprite[], test: (r: number, g: number, b: number) => boolean, m?: ColorMatrix): string[] {
  const out: string[] = [];
  // The matrix also takes alpha. Cache the result while counting every offending pixel.
  const audit = new Map<number, string | null>();
  for (const s of list) {
    let n = 0;
    let sample = '';
    for (const [r0, g0, b0, a0, idx] of pixels(s)) {
      const key = (a0 << 24) | (r0 << 16) | (g0 << 8) | b0;
      let violation = audit.get(key);
      if (violation === undefined) {
        const [r, g, b] = m ? applyColorMatrix(m, r0, g0, b0, a0) : [r0, g0, b0];
        violation = test(r, g, b) ? `rgb(${r},${g},${b})` : null;
        audit.set(key, violation);
      }
      if (violation) {
        n++;
        if (!sample) sample = ` e.g. (${idx % s.width},${Math.floor(idx / s.width)}) ${violation}`;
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

describe('code-painted Core bakery & geometry contracts', () => {
  it('bakes all 65 surviving Core 2× sprites + v0.8 1× FX sprites deterministically with valid dimensions & layers', () => {
    expect(CORE_SPRITE_IDS).toHaveLength(65);
    expect(baked.size).toBe(CORE_SPRITE_IDS.length + V8_FX_SPRITE_IDS.length);

    const coreOnly = bakeCoreSprites({ includeNormals: false, includeV8Fx: false });
    expect([...coreOnly.keys()].sort()).toEqual([...CORE_SPRITE_IDS].sort());

    const again = bakeCoreAtlasSprites({ includeNormals: false });
    expect(again.size).toBe(baked.size);

    for (const s of all) {
      expect(s.rgba.length, s.id).toBe(s.width * s.height * 4);
      expect([...pixels(s)].length, `${s.id} is empty`).toBeGreaterThan(0);
      expect(RENDER_LAYERS).toContain(s.layer);
      expect(s.anchorX).toBeGreaterThanOrEqual(0);
      expect(s.anchorX).toBeLessThanOrEqual(1);
      expect(s.anchorY).toBeGreaterThanOrEqual(0);
      expect(s.anchorY).toBeLessThanOrEqual(1);
      expect(Buffer.from(again.get(s.id)!.rgba).equals(Buffer.from(s.rgba)), `${s.id} deterministic`).toBe(true);
      expect(coreSpriteSize(s.id)).toEqual({ width: s.width, height: s.height });
      expect(coreSpritePixelScale(s.id)).toBe(s.pixelScale ?? 1);
    }
  });

  it('matches exact native 2× dimensions for every surviving Core 2× sprite', () => {
    const expected: Readonly<Record<string, readonly [number, number]>> = {
      drone_flank: [20, 20],
      drone_micro_missile: [20, 20],
      drone_point_defense: [20, 20],
      cloud_shadow_0: [128, 96],
      cloud_wisp_0: [128, 96],
      fx_l2c_sea_spray: [32, 16],
      fx_l2c_ember: [12, 12],
      fx_l2c_dust_streak: [48, 12],
      fx_l2c_snow_mote: [16, 16],
      fx_l2c_mach_cirrus: [64, 20],
      napalm_scorch_0: [48, 48],
      napalm_scorch_1: [48, 48],
      fx_sea_wake_0: [44, 20],
      fx_sea_wake_1: [44, 20],
      fx_emp_ring: [128, 128],
      fx_napalm_barrage_plume: [48, 48],
      bullet_enemy_orb: [16, 16],
      bullet_enemy_orb_hc: [20, 20],
      bullet_enemy_med: [20, 20],
      bullet_enemy_med_hc: [24, 24],
      bullet_enemy_diamond: [20, 20],
      bullet_enemy_diamond_hc: [24, 24],
      bullet_enemy_needle: [12, 24],
      bullet_enemy_needle_hc: [16, 28],
    };
    for (const [id, [w, h]] of Object.entries(expected)) {
      const s = baked.get(id as SpriteId);
      expect(s, id).toBeDefined();
      expect([s!.width, s!.height, s!.pixelScale], id).toEqual([w, h, 2]);
    }
    for (const id of DRONE_SPRITE_IDS) {
      expect(baked.get(id)!.layer).toBe('L3_AirUnits');
    }
  });

  it('packs the code-painted Core Atlas cleanly inside 1 Albedo page + 1 Silhouette page well under the VRAM budget', () => {
    const hybrid = createHybridSpriteAtlas(bakeCoreAtlasSprites({ includeNormals: false }), { includeNormals: false });
    try {
      const coreSources = hybrid.pageSources;
      const albedoPages = coreSources.filter((s) => s.label.includes('albedo'));
      expect(albedoPages).toHaveLength(1);
      expect(hybrid.coreVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);
      for (const id of CORE_SPRITE_IDS) expect(hybrid.has(id), id).toBe(true);
      for (const id of V8_FX_SPRITE_IDS) expect(hybrid.has(id), id).toBe(true);
    } finally {
      hybrid.destroy();
    }
  });

  it('preserves plane bank, propulsion, and wing-pod socket geometry derived from PLANE_HULLS', () => {
    const banks: readonly BankIdx[] = [-2, -1, 0, 1, 2];
    expect(PLANE_SPRITE_IDS).toHaveLength(60);
    expect(BANK_SUFFIX[0]).toBe('b0');
    expect(BANK_TRANSFORMS[0]).toEqual({ leftScale: 1, rightScale: 1, rollTilt: 0 });
    expect(bankSideScale(-1, -2)).toBeLessThan(bankSideScale(1, -2));
    expect(bankSideScale(1, 2)).toBeLessThan(bankSideScale(-1, 2));

    // Procedural KX-6 Cobalt Glaive fallback banks (56×22 native 2× = 28×11 logical) with exact 0-px P1/P2 alpha parity (D-059).
    for (const bank of banks) {
      const p1 = baked.get(planeSpriteId('wpn_chakram', 0, bank))!;
      const p2 = baked.get(planeSpriteId('wpn_chakram', 1, bank))!;
      expect([p1.width, p1.height, p1.pixelScale, p1.layer]).toEqual([56, 22, 2, 'L3_AirUnits']);
      expect([p2.width, p2.height, p2.pixelScale, p2.layer]).toEqual([56, 22, 2, 'L3_AirUnits']);
      let alphaDiffs = 0;
      for (let i = 3; i < p1.rgba.length; i += 4) if (p1.rgba[i] !== p2.rgba[i]) alphaDiffs++;
      expect(alphaDiffs, `plane_chakram bank ${bank} P1/P2 alpha parity`).toBe(0);
    }

    for (const weaponId of WEAPON_PLANE_ORDER) {
      expect(PLANE_PROPULSION[weaponId].kind).toBe(PLANE_HULLS[weaponId].propulsion.kind);
      expect(PLANE_PROPULSION[weaponId].offsets.length).toBeGreaterThan(0);
      const [leftPod, rightPod] = PLANE_WING_POD_SOCKETS[weaponId];
      expect(leftPod[0]).toBeLessThan(0);
      expect(rightPod[0]).toBeGreaterThan(0);
      expect(leftPod[0]).toBeCloseTo(-rightPod[0], 5);
      for (const pilot of [0, 1] as const) {
        for (const bank of banks) {
          expect(PLANE_SPRITE_IDS).toContain(planeSpriteId(weaponId, pilot, bank));
        }
      }
    }
  });
});

describe('Palette Law, 5-path CVD / High-Contrast & Sovereign Bullet Audit', () => {
  it('guarantees 0 forbidden-band violations and >= 17.0° hue margin across ALL 5 weapon ramps and runtime tokens under all 5 CVD/HC paths', () => {
    const hueMarginFromForbidden = (h: number): number => {
      if (h >= FORBIDDEN_BULLET_BAND.hueMin && h <= FORBIDDEN_BULLET_BAND.hueMax) return 0;
      const dLo = ((FORBIDDEN_BULLET_BAND.hueMin - h) % 360 + 360) % 360;
      const dHi = ((h - FORBIDDEN_BULLET_BAND.hueMax) % 360 + 360) % 360;
      return Math.min(dLo, dHi);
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
      ...Object.entries(WEAPON.chakram).map(([k, v]) => [`WEAPON.chakram.${k}`, v] as const),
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

    const V8_L5_WEAPON_FX_RE = /^v8_fx_(?:spread|seeker|beam|flamer|torch|wasp|chakram)_/;
    const v8WeaponSprites = all.filter((s) => s.layer === 'L4_PlayerFire' || V8_L5_WEAPON_FX_RE.test(s.id));
    expect(v8WeaponSprites.length).toBeGreaterThan(50);
    expect(v8WeaponSprites.some((s) => s.layer === 'L5_ExplosionsPickups' && V8_L5_WEAPON_FX_RE.test(s.id))).toBe(true);
    const seen = new Set<number>();
    for (const sp of v8WeaponSprites) {
      for (const [r, g, b, a] of pixels(sp)) {
        const key = (a << 24) | (r << 16) | (g << 8) | b;
        if (seen.has(key)) continue;
        seen.add(key);
        checkRgb(`${sp.id}#${(key & 0xffffff).toString(16)}`, r, g, b, true, a);
      }
    }
    expect(weaponMinMargin, `5-path CVD/HC min margin from H 280-340 on all weapons (worst: ${worstDesc})`).toBeGreaterThanOrEqual(17.0);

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
    expect(isInForbiddenBulletBand(255, 56, 212)).toBe(true);
    expect(isInForbiddenBulletBand(255, 0, 40)).toBe(false);
    expect(isInForbiddenBulletBand(60, 50, 64)).toBe(false);
    expect(isInForbiddenBulletBand(40, 0, 40)).toBe(false);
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

  it('enemy bullets: UNLIT, ≥4 pure-white core, ≥8 magenta, ≥12 dark outline pixels (all 4 shapes × 4 frames + _hc)', () => {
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
      expect(b.normalRgba, `${b.id} unlit`).toBeUndefined();
      expect(b.emissiveRgba, `${b.id} unlit`).toBeUndefined();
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

  it(`terrain palette tokens obey the v0.8 terrain law S ≤ ${TERRAIN_LIMITS.maxS}, V ≤ ${TERRAIN_LIMITS.maxV}`, () => {
    expect(TERRAIN_LIMITS).toEqual({ maxS: 0.9, maxV: 0.9 });
    for (const hex of Object.values(TERRAIN_S1)) {
      if (hex === TERRAIN_S1.cloudWisp || hex === TERRAIN_S1.cloudWispShade) continue;
      const { s, v } = hexToHsv(hex);
      expect(s).toBeLessThanOrEqual(TERRAIN_LIMITS.maxS + 1e-9);
      expect(v).toBeLessThanOrEqual(TERRAIN_LIMITS.maxV + 1e-9);
    }
  });

  it('v0.8 Destructible Ordnance (L5) has 0 magenta, 0 amber, and >= 2 bright cool ice-white warhead px', () => {
    expect(ordnance.length).toBeGreaterThanOrEqual(3);
    expect(violations(ordnance, isInForbiddenBulletBand)).toEqual([]);
    expect(violations(ordnance, isInAmberBand)).toEqual([]);
    for (const o of ordnance) {
      expect(o.layer).toBe('L5_ExplosionsPickups');
      let warheadPx = 0;
      for (const [r, g, b] of pixels(o)) {
        const { h, s, v } = rgbToHsv(r, g, b);
        if (v >= 0.8 && (s <= 0.15 || (h >= 170 && h <= 230))) warheadPx++;
      }
      expect(warheadPx, `${o.id} ice-white warhead px`).toBeGreaterThanOrEqual(2);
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

  it('P1-3 restored: Toaplan Palette Law token pins (bullet band, P1/P2, seeker/flame/flamer, Aegis cobalt)', () => {
    for (const hex of [ENEMY_BULLET.outerGlow, ENEMY_BULLET.body, ENEMY_BULLET.telegraph]) {
      const { h, s, v } = hexToHsv(hex);
      expect(h).toBeGreaterThanOrEqual(ENEMY_BULLET_HUE_BAND.min);
      expect(h).toBeLessThanOrEqual(ENEMY_BULLET_HUE_BAND.max);
      expect(s).toBeGreaterThan(0.25);
      expect(v).toBeGreaterThan(0.3);
    }
    expect(PLAYER.p1.main).toBe(0xd92b2b);
    expect(PLAYER.p2.main).toBe(0xe89b1c);
    for (const hex of Object.values(WEAPON.seeker)) {
      const { h } = hexToHsv(hex);
      // Wave 11 F2 tuned seeker ramp (H 69.7°–87.4°) for snow/sand contrast while staying firmly in volt-lime.
      expect(h).toBeGreaterThanOrEqual(69);
      expect(h).toBeLessThanOrEqual(88);
    }
    // HG-9 Iron Bastion (`wpn_flame`): Gunmetal Steel (`deep`/`outer`/`mid`) + Solar Brass / Tungsten Gold (`bright`/`core`/`crest`/`ring`).
    for (const hex of [WEAPON.flame.deep, WEAPON.flame.outer, WEAPON.flame.mid]) {
      const { h, s } = hexToHsv(hex);
      expect(h).toBeGreaterThanOrEqual(200);
      expect(h).toBeLessThanOrEqual(225);
      expect(s).toBeLessThanOrEqual(0.4);
    }
    const [dr, dg, db] = applyColorMatrix(
      HIGH_CONTRAST_MATRIX,
      (WEAPON.flame.deep >>> 16) & 0xff,
      (WEAPON.flame.deep >>> 8) & 0xff,
      WEAPON.flame.deep & 0xff,
    );
    expect(rgbToHsv(dr, dg, db).v).toBeLessThanOrEqual(0.27);
    for (const hex of [WEAPON.flame.bright, WEAPON.flame.core, WEAPON.flame.crest, WEAPON.flame.ring]) {
      const { h } = hexToHsv(hex);
      expect(h).toBeGreaterThanOrEqual(40);
      expect(h).toBeLessThanOrEqual(55);
    }
    for (const hex of Object.values(WEAPON.flamer)) {
      const { h } = hexToHsv(hex);
      expect(h).toBeGreaterThanOrEqual(4);
      expect(h).toBeLessThanOrEqual(52);
    }
    expect(hexToHsv(V04_PRESENTATION.aegisCobalt).h).toBeLessThanOrEqual(225);
    expect(hexToHsv(V04_PRESENTATION.aegisCobaltHi).h).toBeLessThanOrEqual(225);
  });

  it('P1-3 restored: Core atlas frames are inset by ATLAS_GUTTER_PX, padded boxes never overlap, and gutters extrude edge texels', () => {
    const hybrid = createHybridSpriteAtlas(bakeCoreAtlasSprites({ includeNormals: false }), { includeNormals: false });
    try {
      const ids = [...CORE_SPRITE_IDS, ...V8_FX_SPRITE_IDS] as SpriteId[];
      const boxes: { id: string; x0: number; y0: number; x1: number; y1: number; src: unknown }[] = [];
      const violations: string[] = [];
      let checkedEdges = 0;
      for (const id of ids) {
        const tex = hybrid.get(id);
        const f = tex.frame;
        const src = tex.source as BufferImageSource;
        expect(f.x, id).toBeGreaterThanOrEqual(ATLAS_GUTTER_PX);
        expect(f.y, id).toBeGreaterThanOrEqual(ATLAS_GUTTER_PX);
        expect(f.x + f.width + ATLAS_GUTTER_PX, id).toBeLessThanOrEqual(src.width);
        expect(f.y + f.height + ATLAS_GUTTER_PX, id).toBeLessThanOrEqual(src.height);
        boxes.push({
          id,
          x0: f.x - ATLAS_GUTTER_PX,
          y0: f.y - ATLAS_GUTTER_PX,
          x1: f.x + f.width + ATLAS_GUTTER_PX,
          y1: f.y + f.height + ATLAS_GUTTER_PX,
          src,
        });
        const buf = src.resource as Uint8ClampedArray;
        const W = src.width;
        const sameTexel = (a: number, b: number) =>
          buf[a] === buf[b] && buf[a + 1] === buf[b + 1] && buf[a + 2] === buf[b + 2] && buf[a + 3] === buf[b + 3];
        for (let x = f.x; x < f.x + f.width; x++) {
          for (const [gy, ey] of [
            [f.y - 1, f.y],
            [f.y + f.height, f.y + f.height - 1],
          ] as const) {
            const g = (gy * W + x) * 4;
            const e = (ey * W + x) * 4;
            if (!sameTexel(g, e)) violations.push(`${id} y-gutter x=${x}`);
          }
        }
        for (let y = f.y; y < f.y + f.height; y++) {
          for (const [gx, ex] of [
            [f.x - 1, f.x],
            [f.x + f.width, f.x + f.width - 1],
          ] as const) {
            const g = (y * W + gx) * 4;
            const e = (y * W + ex) * 4;
            if (!sameTexel(g, e)) violations.push(`${id} x-gutter y=${y}`);
          }
        }
        checkedEdges++;
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]!;
          const b = boxes[j]!;
          if (a.src !== b.src) continue;
          if (a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0) violations.push(`gutter overlap ${a.id} vs ${b.id}`);
        }
      }
      expect(violations).toEqual([]);
      expect(checkedEdges).toBe(ids.length);
    } finally {
      hybrid.destroy();
    }
  });

  it('memoizes bakeCoreAtlasSprites across calls and blits sliceManifestSprites directly from the decoded sheet', () => {
    const first = bakeCoreAtlasSprites({ includeNormals: false });
    const second = bakeCoreAtlasSprites({ includeNormals: false });
    expect(first).not.toBe(second); // distinct Map views so caller Map mutations cannot corrupt cache
    expect(first.size).toBe(second.size);
    for (const [id, entry] of first) {
      expect(second.get(id)).toBe(entry); // shared immutable RawBakedSprite + RGBA buffer
    }

    // Direct sheet->atlas blit: sliceManifestSprites shares sheetRgba without per-sprite copies and packs exact pixels
    const sheetW = 8;
    const sheetH = 4;
    const sheetRgba = new Uint8ClampedArray(sheetW * sheetH * 4);
    for (let y = 0; y < 4; y++) {
      for (let x = 4; x < 8; x++) {
        const o = (y * sheetW + x) * 4;
        sheetRgba[o] = 200;
        sheetRgba[o + 1] = 100;
        sheetRgba[o + 2] = 50;
        sheetRgba[o + 3] = 255;
      }
    }
    const manifest: SpriteManifestV1 = {
      version: 1,
      generator: 'test',
      image: 'sheet.png',
      sprites: [
        { id: 'v8_direct_blit_test', x: 4, y: 0, w: 4, h: 4, anchorX: 2, anchorY: 2, layer: 'L2_GroundUnits', pixelScale: 1, silhouette: true, tags: [] },
      ],
    };
    const sliced = sliceManifestSprites(manifest, sheetRgba, sheetW);
    const sp = sliced.get('v8_direct_blit_test')!;
    expect(sp.rgba).toBe(sheetRgba);
    expect(sp.sheetX).toBe(4);
    expect(sp.sheetWidth).toBe(8);

    const hybrid = createHybridSpriteAtlas(first, { includeNormals: false });
    try {
      hybrid.mountSectorPack('sec_1_emerald_foothills', sliced);
      const tex = hybrid.get('v8_direct_blit_test');
      const f = tex.frame;
      const buf = tex.source.resource as Uint8ClampedArray;
      const o = (f.y * tex.source.width + f.x) * 4;
      expect([buf[o], buf[o + 1], buf[o + 2], buf[o + 3]]).toEqual([200, 100, 50, 255]);
      expect(hybrid.silhouette('v8_direct_blit_test')).not.toBeNull();
    } finally {
      hybrid.destroy();
    }
  });
});
