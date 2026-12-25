// v0.8 Classic Stage 5 terrain kit & landmarks (task g5): assets/palettes/classic_s5.json,
// assets/tiles/classic_s5/kit.{png,json}, assets/sprites/classic_s5-landmarks.
// Checks palette rules (<= 48 terrain colours, bullet separation across all 5 CVD modes, saturated moat water),
// Wang set completeness, 3x3 regular olive orchard macro block, landmark art-bible rules & unified #0b0d1a@150 shadows,
// and pinned asset hashes. Reads committed files only; never runs tools/artgen.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '../../src/render/filters';
import {
  applyColorMatrix, COLOR_BLIND_MATRICES, COLOR_BLIND_MODES, CVD_SIMULATION,
  ENEMY_BULLET, ENEMY_BULLET_HUE_BAND, FORBIDDEN_BULLET_BAND, rgbToHsv, type ColorBlindMode,
} from '../../src/render/palette';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const sha = (p: string) => createHash('sha256').update(readFileSync(resolve(ROOT, p))).digest('hex');

// G4-B: re-pinned classic_s5 palette, kit, tileset, map & landmarks (crisp 1x warm shadows, warm Mediterranean palette, CVD-safe weathered helipad)
const PINNED: Record<string, string> = {
  'assets/palettes/classic_s5.json': '75316ac9159bfaa21365517f75541241ebc0ab9464e9d3d2952e9ce85cfa29ee',
  'assets/tiles/classic_s5/kit.png': 'dd68ae6a77d854210c9e25b618687172a4f92f38ef6c6b4152da529ca28d9fda',
  'assets/tiles/classic_s5/kit.json': 'fbd703af373f37eb2a94059918cc9cd343edaa4b04ba1e1942e621aca549f1e7',
  'assets/tiles/classic_s5/tileset.png': '8836ba27f4fdfbe5139d6b8c3e478255034ea24488a6548694ad1a9f8e75a31b',
  'assets/tiles/classic_s5/tileset.json': '71a3ab87024056300954163b51e560951170c5c4da9dea13cd8ef24deeaa8b9b',
  'assets/maps/classic_s5.json': '041bc4f0b0540fb1ab48457e78544e7239fd771d9c0ae9f99b1d338f69cb77fc',
  'assets/sprites/classic_s5-landmarks/landmarks.png': '7d0b0aa92a1b086c0259d4da02f29a8502ab04cdba762ebdb68a6dd60046b69b',
  'assets/sprites/classic_s5-landmarks/manifest.json': '58678e899e9e0869baf3e9e913c6b34521cad8f8f10a48b6295d2dc1ca9fb35d',
};
// end G4-B

interface Pal {
  shared: { black: string };
  sea: string[];
  olive: string[];
  earth: string[];
  base: string[];
  structures: Record<string, string[]>;
}
const pal = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/classic_s5.json'), 'utf8')) as Pal;
const TERRAIN = [pal.shared.black, ...pal.sea, ...pal.olive, ...pal.earth, ...pal.base].map((h) => h.toLowerCase());
const LANDMARK_OK = new Set([...TERRAIN, ...Object.values(pal.structures).flat().map((h) => h.toLowerCase())]);

type Img = { width: number; height: number; data: Uint8Array };
const png = (p: string): Img => decodePng(readFileSync(resolve(ROOT, p))) as Img;
const hexOf = (d: Uint8Array, o: number) => `#${[d[o]!, d[o + 1]!, d[o + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const bulletLike = (r: number, g: number, b: number) => {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= ENEMY_BULLET_HUE_BAND.min && h <= ENEMY_BULLET_HUE_BAND.max && s > FORBIDDEN_BULLET_BAND.minS && v > FORBIDDEN_BULLET_BAND.minV;
};

interface KitTile {
  index: number;
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  material: string;
  kind: string;
  transitionPair: string | null;
  maskBits: number | null;
  corners: Record<string, string> | null;
  macro?: { block: string; size: number; row: number; col: number };
}
const kit = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s5/kit.json'), 'utf8')) as {
  version: number;
  stage: string;
  palette: string;
  image: string;
  tileSize: number;
  pixelScale: number;
  tileCount: number;
  tiles: KitTile[];
};
const kitImg = png('assets/tiles/classic_s5/kit.png');

interface Sprite { id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number; layer: string; pixelScale: number; silhouette: boolean; tags: string[] }
const lm = JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/classic_s5-landmarks/manifest.json'), 'utf8')) as { version: number; image: string; sprites: Sprite[] };
const lmImg = png(`assets/sprites/classic_s5-landmarks/${lm.image}`);

describe('classic_s5 palette (g5)', () => {
  it('has <= 48 authored terrain colours, no bullet-band colour, and saturated deep moat water', () => {
    expect(new Set(TERRAIN).size).toBeLessThanOrEqual(48);
    expect(TERRAIN.length).toBe(45);
    for (const h of [...LANDMARK_OK]) {
      const v = parseInt(h.slice(1), 16);
      expect(bulletLike((v >> 16) & 255, (v >> 8) & 255, v & 255), h).toBe(false);
    }
    for (const h of pal.sea.slice(0, 5)) {
      const v = parseInt(h.slice(1), 16);
      expect(rgbToHsv((v >> 16) & 255, (v >> 8) & 255, v & 255).s, h).toBeGreaterThanOrEqual(0.65);
    }
  });
});

describe('classic_s5 terrain kit (assets/tiles/classic_s5/kit)', () => {
  it('follows the pilot index format with 16 px tiles locked to the stage palette', () => {
    expect(kit).toMatchObject({ version: 1, stage: 'classic_s5', palette: 'assets/palettes/classic_s5.json', image: 'kit.png', tileSize: 16, pixelScale: 1 });
    expect(kit.tileCount).toBe(kit.tiles.length);
    const allowed = new Set(TERRAIN);
    kit.tiles.forEach((t, i) => {
      expect(t.index).toBe(i);
      expect(t.w === 16 && t.h === 16 && t.x + 16 <= kitImg.width && t.y + 16 <= kitImg.height, t.id).toBe(true);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const o = ((t.y + y) * kitImg.width + t.x + x) * 4;
        expect(allowed.has(hexOf(kitImg.data, o)), `${t.id}@${x},${y}`).toBe(true);
      }
    });
    expect(new Set(kit.tiles.map((t) => t.id)).size).toBe(kit.tiles.length);
  });

  it('has 5 complete Wang corner sets whose corners match maskBits', () => {
    for (const pair of ['grass_olive', 'grass_limestone', 'grass_redearth', 'grass_scrub', 'sea_limestone']) {
      const set = kit.tiles.filter((t) => t.transitionPair === pair);
      expect(set.map((t) => t.maskBits).sort((a, b) => a! - b!), pair).toEqual([...Array(16).keys()]);
      for (const t of set) {
        const m = t.maskBits!;
        expect(t.corners, t.id).toEqual({
          NW: m & 1 ? 'upper' : 'lower',
          NE: m & 2 ? 'upper' : 'lower',
          SW: m & 4 ? 'upper' : 'lower',
          SE: m & 8 ? 'upper' : 'lower',
        });
      }
    }
  });

  it('carries every organic Mediterranean material including the 3x3 regular olive orchard macro block', () => {
    const count = (m: string) => kit.tiles.filter((t) => t.material === m && t.kind !== 'transition').length;
    expect(count('drygrass')).toBeGreaterThanOrEqual(4);
    expect(count('olive')).toBeGreaterThanOrEqual(9);
    expect(count('limestone')).toBeGreaterThanOrEqual(4);
    expect(count('redearth')).toBeGreaterThanOrEqual(3);
    expect(count('scrub')).toBeGreaterThanOrEqual(3);
    const macro = kit.tiles.filter((t) => t.kind === 'macro' && t.macro?.block === 'olive_orchard');
    expect(macro.length).toBe(9);
  });
});

describe('classic_s5 decorative landmarks (assets/sprites/classic_s5-landmarks)', () => {
  it('provides all 8 decorative Mediterranean base landmarks with unified #0b0d1a@150 shadows and <= 16 colours', () => {
    expect(lm.version).toBe(1);
    const ids = lm.sprites.map((s) => s.id).sort();
    expect(ids).toEqual([
      'v8p_lm_s5_camo_dump',
      'v8p_lm_s5_farmhouse',
      'v8p_lm_s5_helipad',
      'v8p_lm_s5_hospital_tents',
      'v8p_lm_s5_hq_villa',
      'v8p_lm_s5_motor_pool',
      'v8p_lm_s5_obs_tower',
      'v8p_lm_s5_water_tank',
    ]);
    for (const s of lm.sprites) {
      expect(s.pixelScale).toBe(1);
      expect(s.anchorX).toBe(0);
      expect(s.anchorY).toBe(0);
      expect(s.silhouette).toBe(false);
      const cols = new Set<string>();
      let shadow = 0;
      for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
        const o = ((s.y + y) * lmImg.width + s.x + x) * 4;
        const a = lmImg.data[o + 3]!;
        if (a === 0) continue;
        const h = hexOf(lmImg.data, o);
        if (a < 255) {
          expect(h, `${s.id} shadow`).toBe(pal.shared.black);
          expect(a, `${s.id} shadow alpha`).toBe(150);
          shadow++;
          continue;
        }
        cols.add(h);
        expect(LANDMARK_OK.has(h), `${s.id} ${h}`).toBe(true);
        expect(bulletLike(lmImg.data[o]!, lmImg.data[o + 1]!, lmImg.data[o + 2]!), s.id).toBe(false);
      }
      if (s.id === 'v8p_lm_s5_hospital_tents') {
        expect(cols.has(pal.olive[2]!)).toBe(true);
        for (const red of pal.structures.brick_red!) expect(cols.has(red)).toBe(false);
      }
      expect(cols.size, s.id).toBeLessThanOrEqual(16);
      expect(shadow, `${s.id} cast shadow`).toBeGreaterThan(20);
    }
  });
});

// Bullet separation (§3.3 test 7) across all 5 colour-vision modes
type Rgb = readonly [number, number, number];
const lin = (c: number) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
function oklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  ];
}
type Path = 'raw' | ColorBlindMode | 'high_contrast';
function perceive(hex: number, path: Path, filtered = false): Rgb {
  let r = (hex >> 16) & 255, g = (hex >> 8) & 255, bl = hex & 255;
  if (filtered && path !== 'raw') {
    const out = applyColorMatrix(path === 'high_contrast' ? HIGH_CONTRAST_MATRIX : COLOR_BLIND_MATRICES[path], r, g, bl, 255);
    [r, g, bl] = [out[0]!, out[1]!, out[2]!];
  }
  const v: Rgb = [lin(r), lin(g), lin(bl)];
  if (path === 'raw' || path === 'high_contrast') return oklab(v);
  const m = CVD_SIMULATION[path];
  const c = (x: number) => Math.min(1, Math.max(0, x));
  return oklab([
    c(m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2]),
    c(m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2]),
    c(m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2]),
  ]);
}

describe('classic_s5 bullet separation (§3.3 test 7, stage palette)', () => {
  for (const path of ['raw', ...COLOR_BLIND_MODES, 'high_contrast'] as const) {
    it(`enemy bullet body differs from every classic_s5 terrain colour by OKLab dE >= 12 (${path})`, () => {
      let worst = Infinity, which = '';
      for (const body of [ENEMY_BULLET.body, ENEMY_BULLET.outerGlow]) {
        for (const h of TERRAIN) {
          const a = perceive(body, path), b = perceive(parseInt(h.slice(1), 16), path, true);
          const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
          if (d < worst) { worst = d; which = h; }
        }
      }
      expect(worst, `closest terrain ${which}`).toBeGreaterThanOrEqual(12);
    });
  }
});

describe('classic_s5 pinned asset hashes', () => {
  for (const [p, h] of Object.entries(PINNED)) it(p, () => expect(sha(p)).toBe(h));
});
