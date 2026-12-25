/**
 * Fire Sharker v0.8 — Bullet separation & clutter ban (IMPLEMENTATION_PLAN_V0.8.md §3.3 tests 7 and 8).
 *
 * The v0.8 colour law lets terrain go bright and saturated (S, V <= 0.90). Readability is kept by
 * MEASURED separation instead of a dark world:
 *
 *  7. Every enemy bullet's magenta body (its white core and dark rim excluded, since any white-core,
 *     dark-rim sprite trivially passes a luminance test) must differ in colour from every biome's
 *     terrain palette by a clear OKLab ΔE, in all five colour-vision paths the game models.
 *  8. No non-bullet baked sprite outside L6 may carry a significant share of bullet-like pixels
 *     (bullet hue band at bullet-like S/V).
 *
 * Headless approximation: terrain is sampled as the biome palette swatches the rasterisers paint from
 * (plus the S5/S6 probe constants), not as captured frames; opaque player fire is task P0-C's
 * (its sprites are not final yet) and is left to the frame harness.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_BIOME_IDS, BIOME_THEMES, type BiomePalette } from '@render/biomes';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  CVD_SIMULATION,
  ENEMY_BULLET_HUE_BAND,
  FORBIDDEN_BULLET_BAND,
  WEAPON,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorBlindMode,
  type ColorMatrix,
} from '@render/palette';
import { remapRgbaForVision, terrainPalette } from '@render/terrain/stageTiles/visibility';
import { decodePng } from '../../tools/gfx/png.mjs';
import { bakeProceduralSprites, type RawBakedSprite } from '@render/sprites/proceduralBakery';

/**
 * Minimum OKLab ΔE (×100) between any bullet body colour and any terrain swatch, as the viewer perceives it.
 *
 * Why 12: in OKLab ×100 a just-noticeable difference is ~2, and ~10 is where two flat patches read as
 * "different colours" rather than shades of one, so 12 is ~6 JNDs, a small margin above that level.
 * The binding case is protan/deutan vision, where the magenta body collapses toward a light lavender-blue:
 * any mid-lightness (OKLab L ≈ 50–75) saturated blue or cyan terrain then lands within ΔE 1–8 of it.
 * Today's untouched legacy biomes bottom out at ~14 (grey-blue mid-tones under protanopia), and the v0.8
 * probe biomes were tuned to >= 13.7 by keeping water dark (L <= 49) with near-white foam, snow light
 * (L >= 83) with dark blue shadows, and sand light and yellow (L >= 76) with a dark slip-face shadow.
 * Phase 3 tiles should raise this floor.
 */
const MIN_BULLET_TERRAIN_DELTA_E = 12;

/** Clutter ban: a non-bullet sprite may hold at most this share of bullet-like pixels (anti-aliasing slack). */
const MAX_BULLET_LIKE_SHARE = 0.02;

/**
 * Explicit clutter-ban allowlist for task P0-C (move hit-sparks and lock reticles out of the bullet
 * signature). Each entry must be removed by P0-C; the test fails if an entry no longer offends.
 */
const CLUTTER_ALLOWLIST_P0C: ReadonlySet<string> = new Set<string>([]);

type Rgb = readonly [number, number, number];
type Path = 'raw' | ColorBlindMode | 'high_contrast';
const PATHS: readonly Path[] = ['raw', ...COLOR_BLIND_MODES, 'high_contrast'];

/** BiomePalette swatches that are shader tints, not painted terrain pixels. */
const NON_TERRAIN_SWATCHES: ReadonlySet<keyof BiomePalette> = new Set(['hazeTint', 'sunTint']);

/** Probe-biome constants painted outside the palette (sector5Arctic.ts snow crest & drift shadow). */
const EXTRA_TERRAIN: readonly (readonly [string, number])[] = [
  ['S5_SNOW_FLAT_HI', 0xe0ddd0],
  ['S5_DRIFT_SHADOW', 0x2b4a80],
];

const unpack = (hex: number): Rgb => [(hex >>> 16) & 255, (hex >>> 8) & 255, hex & 255];
const srgbToLinear = (c: number): number => {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};

/** Linear sRGB → OKLab (Björn Ottosson 2020), scaled ×100. */
function linearToOklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  ];
}

/** What a viewer of `path` perceives: dichromats see through the Machado simulation (linear RGB). */
function perceive(rgb: Rgb, path: Path): Rgb {
  const lin: Rgb = [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])];
  if (path === 'raw' || path === 'high_contrast') return linearToOklab(lin);
  const m = CVD_SIMULATION[path];
  const clamp = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
  return linearToOklab([
    clamp(m[0] * lin[0] + m[1] * lin[1] + m[2] * lin[2]),
    clamp(m[3] * lin[0] + m[4] * lin[1] + m[5] * lin[2]),
    clamp(m[6] * lin[0] + m[7] * lin[1] + m[8] * lin[2]),
  ]);
}

/** The display filter each path applies to filtered layers (terrain). L6 bullets are never filtered. */
function displayMatrix(path: Path): ColorMatrix | null {
  if (path === 'raw') return null;
  if (path === 'high_contrast') return HIGH_CONTRAST_MATRIX;
  return COLOR_BLIND_MATRICES[path];
}

const deltaE = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function isBulletLike(r: number, g: number, b: number): boolean {
  const { h, s, v } = rgbToHsv(r, g, b);
  return (
    h >= ENEMY_BULLET_HUE_BAND.min &&
    h <= ENEMY_BULLET_HUE_BAND.max &&
    s > FORBIDDEN_BULLET_BAND.minS &&
    v > FORBIDDEN_BULLET_BAND.minV
  );
}

const sprites = [...bakeProceduralSprites({ includeNormals: false }).values()];
const bullets = sprites.filter((s) => s.layer === 'L6_EnemyBullets');

/** Unique body colours of a bullet: opaque, excluding the near-white core and the near-black rim. */
function bodyColours(s: RawBakedSprite): Rgb[] {
  const seen = new Map<number, Rgb>();
  for (let i = 0; i < s.rgba.length; i += 4) {
    if (s.rgba[i + 3]! < 128) continue;
    const r = s.rgba[i]!;
    const g = s.rgba[i + 1]!;
    const b = s.rgba[i + 2]!;
    const { s: sat, v } = rgbToHsv(r, g, b);
    if (v < 0.25) continue; // dark rim
    if (v > 0.9 && sat < 0.25) continue; // white core
    seen.set((r << 16) | (g << 8) | b, [r, g, b]);
  }
  return [...seen.values()];
}

describe('v0.8 §3.3 test 7 — enemy bullet body vs terrain colour separation (5 colour-vision paths)', () => {
  it('bakes every enemy bullet sprite (base shapes + strobe frames) with a magenta body', () => {
    const ids = bullets.map((b) => b.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'bullet_enemy_diamond',
        'bullet_enemy_diamond_hc',
        'bullet_enemy_needle',
        'bullet_enemy_needle_hc',
        'bullet_enemy_orb',
        'bullet_enemy_orb_hc',
      ]),
    );
    for (const id of ids) expect(id.startsWith('bullet_enemy_'), id).toBe(true);
    for (const b of bullets) {
      const body = bodyColours(b);
      expect(body.length, `${b.id} body colours`).toBeGreaterThan(0);
      for (const [r, g, bl] of body) expect(isBulletLike(r, g, bl), `${b.id} body #${r},${g},${bl}`).toBe(true);
    }
  });

  const stages = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  function opaquePalette(data: Uint8Array | Uint8ClampedArray): Uint32Array {
    // Match the blitter's RGBA bytes and reserve palette index zero for transparency.
    const colours = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 255) colours.add(0xff000000 | (data[i + 2]! << 16) | (data[i + 1]! << 8) | data[i]!);
    }
    expect(colours.size).toBeGreaterThan(0);
    return Uint32Array.from([0, ...colours]);
  }

  function expectSeparated(palette: Uint32Array, path: Path): void {
    const matrix = displayMatrix(path);
    const seen = bullets.flatMap(bodyColours).map(body => perceive(body, path));
    for (const c of palette.subarray(1)) {
      const rgb: Rgb = [c & 255, (c >>> 8) & 255, (c >>> 16) & 255];
      const shown = matrix ? applyColorMatrix(matrix, ...rgb) : rgb;
      const terrain = perceive([shown[0], shown[1], shown[2]], path);
      const label = `${path} rgb(${rgb.join(',')})`;
      expect(isInForbiddenBulletBand(...rgb), label).toBe(false);
      const dist = Math.min(...seen.map(body => deltaE(body, terrain)));
      expect(dist, label).toBeGreaterThanOrEqual(MIN_BULLET_TERRAIN_DELTA_E);
    }
  }

  for (const campaign of ['core', 'classic']) {
    it.each(stages)(`separates every opaque ${campaign} S%i tile colour from L6 in all five modes`, (stage) => {
      const url = new URL(`../../assets/tiles/${campaign}_s${stage}/tileset.png`, import.meta.url);
      const source = opaquePalette(decodePng(readFileSync(url)).data);
      for (const path of PATHS) {
        const palette = terrainPalette(source, path === 'raw' ? 'off' : path);
        expect(palette[0]).toBe(0);
        if (path === 'raw' || path === 'high_contrast') expect(palette).toBe(source);
        expectSeparated(palette, path);
      }
    });

    it.each(stages)(`separates every opaque ${campaign} S%i landmark colour from L6 in all five modes`, (stage) => {
      const pack = campaign === 'classic' && stage === 2 ? 'pilot' : `${campaign}_s${stage}`;
      const url = new URL(`../../assets/sprites/${pack}-landmarks/landmarks.png`, import.meta.url);
      const { data } = decodePng(readFileSync(url));
      for (const path of PATHS) {
        const pixels = new Uint8ClampedArray(data);
        remapRgbaForVision(pixels, path === 'raw' ? 'off' : path);
        expectSeparated(opaquePalette(pixels), path);
      }
    });
  }

  it('only remaps visible RGBA pixels in the affected modes and keeps alpha intact', () => {
    const pixels = new Uint8Array([0x26, 0x96, 0x96, 0, 0x26, 0x96, 0x96, 120]);
    const original = pixels.slice();
    expect(remapRgbaForVision(pixels, 'off')).toBe(false);
    expect(remapRgbaForVision(pixels, 'high_contrast')).toBe(false);
    expect(pixels).toEqual(original);
    expect(remapRgbaForVision(pixels, 'deuteranopia')).toBe(true);
    expect(pixels.subarray(0, 4)).toEqual(original.subarray(0, 4));
    expect(pixels.subarray(4, 7)).not.toEqual(original.subarray(4, 7));
    expect(pixels[7]).toBe(120);
    expect(remapRgbaForVision(pixels.subarray(0, 4), 'deuteranopia')).toBe(false);
  });

  for (const path of PATHS) {
    it(`every bullet body differs from every biome terrain swatch by OKLab ΔE >= ${MIN_BULLET_TERRAIN_DELTA_E} (${path})`, () => {
      const terrain: (readonly [string, Rgb])[] = [];
      for (const id of ALL_BIOME_IDS) {
        for (const [sw, hex] of Object.entries(BIOME_THEMES[id].palette) as [keyof BiomePalette, number][]) {
          if (NON_TERRAIN_SWATCHES.has(sw)) continue;
          terrain.push([`${id}.${sw}`, unpack(hex)]);
        }
      }
      for (const [name, hex] of EXTRA_TERRAIN) terrain.push([name, unpack(hex)]);

      const m = displayMatrix(path);
      const terrainSeen = terrain.map(([name, rgb]) => {
        const shown = m ? applyColorMatrix(m, rgb[0], rgb[1], rgb[2], 255) : rgb;
        return [name, perceive([shown[0], shown[1], shown[2]], path)] as const;
      });

      let worst = Infinity;
      let worstDesc = '';
      for (const b of bullets) {
        for (const body of bodyColours(b)) {
          const seen = perceive(body, path);
          for (const [name, t] of terrainSeen) {
            const d = deltaE(seen, t);
            if (d < worst) {
              worst = d;
              worstDesc = `${b.id} rgb(${body.join(',')}) vs ${name}`;
            }
          }
        }
      }
      expect(worst, `closest pair (${path}): ${worstDesc}`).toBeGreaterThanOrEqual(MIN_BULLET_TERRAIN_DELTA_E);
    });
  }

  for (const path of PATHS) {
    it(`WEAPON.chakram Electric Cobalt-Steel palette and baked v8_fx_chakram_* sprites differ from all enemy bullets by OKLab ΔE >= ${MIN_BULLET_TERRAIN_DELTA_E} with 0 forbidden magenta (${path})`, () => {
      const m = displayMatrix(path);
      const bulletSeen = bullets.flatMap(bodyColours).map((b) => perceive(b, path));
      for (const [token, hex] of Object.entries(WEAPON.chakram)) {
        const rgb = unpack(hex);
        const shown = m ? applyColorMatrix(m, rgb[0], rgb[1], rgb[2], 255) : rgb;
        expect(isInForbiddenBulletBand(shown[0], shown[1], shown[2]), `WEAPON.chakram.${token} (${path})`).toBe(false);
        const seen = perceive([shown[0], shown[1], shown[2]], path);
        const dist = Math.min(...bulletSeen.map((b) => deltaE(b, seen)));
        expect(dist, `WEAPON.chakram.${token} #${hex.toString(16)} (${path})`).toBeGreaterThanOrEqual(MIN_BULLET_TERRAIN_DELTA_E);
      }
      const chakramSprites = sprites.filter((s) => /^v8_fx_(?:chakram_|muzzle_chakram_)/.test(s.id));
      expect(chakramSprites).toHaveLength(23);
      let checkedBodySwatches = 0;
      for (const sp of chakramSprites) {
        for (const rgb of bodyColours(sp)) {
          checkedBodySwatches++;
          const shown = m ? applyColorMatrix(m, rgb[0], rgb[1], rgb[2], 255) : rgb;
          expect(isInForbiddenBulletBand(shown[0], shown[1], shown[2]), `${sp.id} rgb(${rgb.join(',')}) (${path})`).toBe(false);
          const seen = perceive([shown[0], shown[1], shown[2]], path);
          const dist = Math.min(...bulletSeen.map((b) => deltaE(b, seen)));
          expect(dist, `${sp.id} rgb(${rgb.join(',')}) (${path})`).toBeGreaterThanOrEqual(MIN_BULLET_TERRAIN_DELTA_E);
        }
      }
      expect(checkedBodySwatches, `chakram body swatches (${path})`).toBeGreaterThan(20);
    });

    it(`WEAPON.flame & WEAPON.backdraft gunmetal-brass palette and all baked wpn_flame sprites differ from enemy bullets by OKLab ΔE >= ${MIN_BULLET_TERRAIN_DELTA_E} with 0 forbidden magenta (${path})`, () => {
      const m = displayMatrix(path);
      const bulletSeen = bullets.flatMap(bodyColours).map((b) => perceive(b, path));
      for (const [group, ramp] of [
        ['WEAPON.flame', WEAPON.flame],
        ['WEAPON.backdraft', WEAPON.backdraft],
      ] as const) {
        for (const [token, hex] of Object.entries(ramp)) {
          if (token === 'cobalt' || token === 'cobaltHi') continue;
          const rgb = unpack(hex);
          const shown = m ? applyColorMatrix(m, rgb[0], rgb[1], rgb[2], 255) : rgb;
          expect(isInForbiddenBulletBand(shown[0], shown[1], shown[2]), `${group}.${token} (${path})`).toBe(false);
          const seen = perceive([shown[0], shown[1], shown[2]], path);
          const dist = Math.min(...bulletSeen.map((b) => deltaE(b, seen)));
          expect(dist, `${group}.${token} #${hex.toString(16)} (${path})`).toBeGreaterThanOrEqual(MIN_BULLET_TERRAIN_DELTA_E);
        }
      }
      const flakSprites = sprites.filter((s) => /^v8_(?:shot_torch_|fx_muzzle_torch_|fx_torch_)/.test(s.id));
      expect(flakSprites.length).toBeGreaterThan(60);
      for (const sp of flakSprites) {
        for (const rgb of bodyColours(sp)) {
          const shown = m ? applyColorMatrix(m, rgb[0], rgb[1], rgb[2], 255) : rgb;
          expect(isInForbiddenBulletBand(shown[0], shown[1], shown[2]), `${sp.id} rgb(${rgb.join(',')}) (${path})`).toBe(false);
          const seen = perceive([shown[0], shown[1], shown[2]], path);
          const dist = Math.min(...bulletSeen.map((b) => deltaE(b, seen)));
          expect(dist, `${sp.id} rgb(${rgb.join(',')}) (${path})`).toBeGreaterThanOrEqual(MIN_BULLET_TERRAIN_DELTA_E);
        }
      }
    });

    it(`baked VX-5 Volt Wing-Pod sprites (trailing & orbiting) differ from all enemy bullets by OKLab ΔE >= ${MIN_BULLET_TERRAIN_DELTA_E} (${path})`, () => {
      const m = displayMatrix(path);
      const bulletSeen = bullets.flatMap(bodyColours).map((b) => perceive(b, path));
      const podSprites = sprites.filter((s) => /^v8_fx_wasp_pod_(?:\d|muzzle_\d)$/.test(s.id));
      expect(podSprites).toHaveLength(7);
      for (const pod of podSprites) {
        const colours = bodyColours(pod);
        expect(colours.length, pod.id).toBeGreaterThan(0);
        for (const rgb of colours) {
          const shown = m ? applyColorMatrix(m, rgb[0], rgb[1], rgb[2], 255) : rgb;
          expect(isInForbiddenBulletBand(shown[0], shown[1], shown[2]), `${pod.id} rgb(${rgb.join(',')}) (${path})`).toBe(false);
          const seen = perceive([shown[0], shown[1], shown[2]], path);
          const dist = Math.min(...bulletSeen.map((b) => deltaE(b, seen)));
          expect(dist, `${pod.id} rgb(${rgb.join(',')}) (${path})`).toBeGreaterThanOrEqual(MIN_BULLET_TERRAIN_DELTA_E);
        }
      }
    });
  }
});

describe('v0.8 §3.3 test 8 — clutter ban: nothing outside L6 wears the bullet signature', () => {
  it(`no non-bullet baked sprite has more than ${MAX_BULLET_LIKE_SHARE * 100}% bullet-like pixels (H ${ENEMY_BULLET_HUE_BAND.min}–${ENEMY_BULLET_HUE_BAND.max}°, S/V > ${FORBIDDEN_BULLET_BAND.minS})`, () => {
    const offenders: string[] = [];
    const offenderIds = new Set<string>();
    const nonBullets = sprites.filter((s) => s.layer !== 'L6_EnemyBullets');
    expect(nonBullets.length).toBeGreaterThan(500);
    for (const s of nonBullets) {
      let opaque = 0;
      let bulletLike = 0;
      for (let i = 0; i < s.rgba.length; i += 4) {
        if (s.rgba[i + 3]! === 0) continue;
        opaque++;
        if (isBulletLike(s.rgba[i]!, s.rgba[i + 1]!, s.rgba[i + 2]!)) bulletLike++;
      }
      const share = opaque > 0 ? bulletLike / opaque : 0;
      if (share > MAX_BULLET_LIKE_SHARE) {
        offenderIds.add(s.id);
        if (!CLUTTER_ALLOWLIST_P0C.has(s.id)) offenders.push(`${s.id} (${s.layer}) ${(share * 100).toFixed(1)}%`);
      }
    }
    expect(offenders).toEqual([]);
    // Allowlist entries must still offend; P0-C deletes them as it fixes each sprite.
    for (const id of CLUTTER_ALLOWLIST_P0C) expect(offenderIds.has(id), `stale allowlist entry ${id}`).toBe(true);
  });
});
