// v0.8 Classic Stage 3 terrain kit (task k3): assets/palettes/classic_s3.json, assets/tiles/classic_s3/{kit,water},
// assets/sprites/classic_s3-landmarks. Schema, Wang completeness, palette lock, water animation stability, landmark
// art-bible rules, bullet separation against the stage palette, pinned hashes.
// Reads committed files only; never runs tools/artgen.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '../../src/render/filters';
import { applyColorMatrix, COLOR_BLIND_MATRICES, COLOR_BLIND_MODES, CVD_SIMULATION, ENEMY_BULLET, ENEMY_BULLET_HUE_BAND, FORBIDDEN_BULLET_BAND, rgbToHsv, type ColorBlindMode } from '../../src/render/palette';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const sha = (p: string) => createHash('sha256').update(readFileSync(resolve(ROOT, p))).digest('hex');

/** Update deliberately when the art changes (node tools/artgen/stages/classic_s3_{kit,landmarks}.mjs). */
const PINNED: Record<string, string> = {
  'assets/palettes/classic_s3.json': '9c8efe43dc3a20c846f9f310b8f2e4c45616675555bb2953e7a0ce1402992301',
  'assets/tiles/classic_s3/kit.png': '02b8b3698baf5cd77406c96ca9c64165deb5bbe4552a68e09ed3674ae5c11cc3',
  'assets/tiles/classic_s3/kit.json': '06484812b9934de79839a3b22213ada1c89867891699bb8821e9a034500e4461',
  'assets/tiles/classic_s3/water.png': '02dad84d1fab027c9a1d95221b1b335363ad47a694e36d9a187bc8dbfaa80f1a',
  'assets/tiles/classic_s3/water.json': 'd3ab6bc3af80e9702b72a6b26538e93cfc3ba6a7b4a9453b0452b4828643270d',
  'assets/sprites/classic_s3-landmarks/landmarks.png': 'e93e07273bfc4d6941a1cb63a58e3ebb17fbcdcf63ce0c940e6a2d563068aa07',
  'assets/sprites/classic_s3-landmarks/manifest.json': '3bf495fc84ec242d0464c51b7b11298a1523709013f5252deff3c4482b26bfbd',
};

interface Pal { shared: { black: string }; sea: string[]; vegetation: string[]; ground: string[]; structures: Record<string, string[]> }
const pal = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/classic_s3.json'), 'utf8')) as Pal;
const TERRAIN = [pal.shared.black, ...pal.sea, ...pal.vegetation, ...pal.ground].map((h) => h.toLowerCase());
const LANDMARK_OK = new Set([...TERRAIN, ...Object.values(pal.structures).flat().map((h) => h.toLowerCase())]);

type Img = { width: number; height: number; data: Uint8Array };
const png = (p: string): Img => decodePng(readFileSync(resolve(ROOT, p))) as Img;
const hexOf = (d: Uint8Array, o: number) => `#${[d[o]!, d[o + 1]!, d[o + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const bulletLike = (r: number, g: number, b: number) => {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= ENEMY_BULLET_HUE_BAND.min && h <= ENEMY_BULLET_HUE_BAND.max && s > FORBIDDEN_BULLET_BAND.minS && v > FORBIDDEN_BULLET_BAND.minV;
};

interface KitTile { index: number; id: string; x: number; y: number; w: number; h: number; material: string; kind: string; transitionPair: string | null; maskBits: number | null; corners: Record<string, string> | null; macro?: { block: string; size: number; row: number; col: number } }
const kit = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s3/kit.json'), 'utf8')) as { version: number; stage: string; palette: string; image: string; tileSize: number; pixelScale: number; tileCount: number; tiles: KitTile[] };
const kitImg = png('assets/tiles/classic_s3/kit.png');
interface Block { id: string; zone: string; variant: number; frame: number; x: number; y: number; w: number; h: number }
const water = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s3/water.json'), 'utf8')) as { pattern: number; variants: number; frames: number; zones: string[]; blocks: Block[] };
const waterImg = png('assets/tiles/classic_s3/water.png');
interface Sprite { id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number; layer: string; pixelScale: number; silhouette: boolean; tags: string[] }
const lm = JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/classic_s3-landmarks/manifest.json'), 'utf8')) as { version: number; image: string; sprites: Sprite[] };
const lmImg = png(`assets/sprites/classic_s3-landmarks/${lm.image}`);

describe('classic_s3 palette', () => {
  it('has <= 48 authored terrain colours, no bullet-band colour and saturated deep water', () => {
    expect(new Set(TERRAIN).size).toBeLessThanOrEqual(48);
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

describe('classic_s3 terrain kit (assets/tiles/classic_s3/kit)', () => {
  it('follows the pilot index format with 16 px tiles inside the sheet', () => {
    expect(kit).toMatchObject({ version: 1, stage: 'classic_s3', palette: 'assets/palettes/classic_s3.json', image: 'kit.png', tileSize: 16, pixelScale: 1 });
    expect(kit.tileCount).toBe(kit.tiles.length);
    kit.tiles.forEach((t, i) => {
      expect(t.index).toBe(i);
      expect(t.w === 16 && t.h === 16 && t.x + 16 <= kitImg.width && t.y + 16 <= kitImg.height, t.id).toBe(true);
    });
    expect(new Set(kit.tiles.map((t) => t.id)).size).toBe(kit.tiles.length);
  });

  it('has complete Wang corner sets whose corners match maskBits', () => {
    for (const pair of ['lagoon_sand', 'sand_jungle', 'sand_rock']) {
      const set = kit.tiles.filter((t) => t.transitionPair === pair);
      expect(set.map((t) => t.maskBits).sort((a, b) => a! - b!), pair).toEqual([...Array(16).keys()]);
      for (const t of set) {
        const m = t.maskBits!;
        expect(t.corners, t.id).toEqual({ NW: m & 1 ? 'upper' : 'lower', NE: m & 2 ? 'upper' : 'lower', SW: m & 4 ? 'upper' : 'lower', SE: m & 8 ? 'upper' : 'lower' });
      }
    }
  });

  it('carries every requested material (sand x3, wet sand, jungle canopy x4+, rock, coral, pier, gun platform)', () => {
    const count = (m: string) => kit.tiles.filter((t) => t.material === m && t.kind !== 'transition').length;
    expect(count('sand')).toBeGreaterThanOrEqual(3);
    expect(count('wet_sand')).toBeGreaterThanOrEqual(1);
    expect(count('jungle')).toBeGreaterThanOrEqual(4);
    expect(count('rock')).toBeGreaterThanOrEqual(1);
    expect(count('coral')).toBeGreaterThanOrEqual(1);
    expect(count('pier_planks')).toBeGreaterThanOrEqual(2);
    expect(count('gun_platform')).toBeGreaterThanOrEqual(3);
    const macro = kit.tiles.filter((t) => t.kind === 'macro');
    expect(macro.map((t) => `${t.macro!.row}${t.macro!.col}`).sort()).toEqual(['00', '01', '02', '10', '11', '12', '20', '21', '22']);
  });

  it('is fully opaque and locked to the classic_s3 terrain palette, with no bullet-like pixel', () => {
    const allowed = new Set(TERRAIN);
    for (const t of kit.tiles) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const o = ((t.y + y) * kitImg.width + t.x + x) * 4;
      expect(kitImg.data[o + 3], t.id).toBe(255);
      const h = hexOf(kitImg.data, o);
      if (!allowed.has(h)) throw new Error(`${t.id} (${x},${y}) off palette ${h}`);
      expect(bulletLike(kitImg.data[o]!, kitImg.data[o + 1]!, kitImg.data[o + 2]!)).toBe(false);
    }
  });

  it('keeps the jungle macro block seamless: wrapped edges differ no more than its interior', () => {
    const macro = new Map(kit.tiles.filter((t) => t.kind === 'macro').map((t) => [`${t.macro!.row}${t.macro!.col}`, t]));
    const at = (x: number, y: number) => {
      const t = macro.get(`${Math.floor(((y % 48) + 48) % 48 / 16)}${Math.floor(((x % 48) + 48) % 48 / 16)}`)!;
      const o = ((t.y + (((y % 16) + 16) % 16)) * kitImg.width + t.x + (((x % 16) + 16) % 16)) * 4;
      return 0.3 * kitImg.data[o]! + 0.59 * kitImg.data[o + 1]! + 0.11 * kitImg.data[o + 2]!;
    };
    // mean neighbour difference across the wrap seams vs across every interior column / row boundary
    let edge = 0, inner = 0;
    for (let k = 0; k < 48; k++) edge += Math.abs(at(47, k) - at(48, k)) + Math.abs(at(k, 47) - at(k, 48));
    for (let c = 0; c < 47; c++) for (let k = 0; k < 48; k++) inner += Math.abs(at(c, k) - at(c + 1, k)) + Math.abs(at(k, c) - at(k, c + 1));
    expect(edge / 96).toBeLessThanOrEqual((inner / (47 * 96)) * 1.5);
  });
});

describe('classic_s3 water pattern sheet (assets/tiles/classic_s3/water)', () => {
  const block = (z: string, v: number, f: number) => water.blocks.find((b) => b.zone === z && b.variant === v && b.frame === f)!;
  const px = (b: Block, x: number, y: number) => hexOf(waterImg.data, ((b.y + y) * waterImg.width + b.x + x) * 4);

  it('has zones x variants x frames blocks of 48 px, all on the sea palette', () => {
    expect(water.pattern).toBe(48);
    expect(water.blocks.length).toBe(water.zones.length * water.variants * water.frames);
    const sea = new Set(pal.sea.map((h) => h.toLowerCase()));
    for (const b of water.blocks) for (let y = 0; y < 48; y += 3) for (let x = 0; x < 48; x += 3) expect(sea.has(px(b, x, y)), `${b.id} ${px(b, x, y)}`).toBe(true);
  });

  it('animates without shimmer: <= 12% of pixels change per frame step; reef and sandbar are static', () => {
    for (const z of water.zones) for (let v = 0; v < water.variants; v++) for (let f = 0; f < water.frames; f++) {
      const a = block(z, v, f), b = block(z, v, (f + 1) % water.frames);
      let diff = 0;
      for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) if (px(a, x, y) !== px(b, x, y)) diff++;
      if (z === 'reef' || z === 'bar') expect(diff, `${z} v${v} f${f}`).toBe(0);
      else expect(diff / 2304, `${z} v${v} f${f}`).toBeLessThanOrEqual(0.12);
    }
  });

  it('keeps the variants interchangeable: block borders are identical across variants of a zone and frame', () => {
    for (const z of ['deep', 'lagoon']) for (let f = 0; f < water.frames; f++) for (let v = 1; v < water.variants; v++) {
      const a = block(z, 0, f), b = block(z, v, f);
      for (let k = 0; k < 48; k++) for (const [x, y] of [[0, k], [47, k], [k, 0], [k, 47]] as const) expect(px(b, x, y), `${z} v${v} f${f} (${x},${y})`).toBe(px(a, x, y));
    }
  });
});

describe('classic_s3 landmark pack (assets/sprites/classic_s3-landmarks)', () => {
  it('is a schema-v1 pack of decorative v8p_lm_s3_* set-pieces at pixel scale 1', () => {
    expect(lm.version).toBe(1);
    expect(lm.sprites.length).toBeGreaterThanOrEqual(8);
    for (const s of lm.sprites) {
      expect(s.id.startsWith('v8p_lm_s3_'), s.id).toBe(true);
      expect(s).toMatchObject({ anchorX: 0, anchorY: 0, layer: 'L0_Terrain', pixelScale: 1, silhouette: false });
      expect(s.tags).toEqual(expect.arrayContaining(['landmark', 'decorative', 'classic_s3']));
      expect(s.x + s.w <= lmImg.width && s.y + s.h <= lmImg.height, s.id).toBe(true);
    }
  });

  it('per sprite: <= 16 opaque colours on the stage palette, baked translucent black shadow, no bullet-like pixel', () => {
    for (const s of lm.sprites) {
      const cols = new Set<string>();
      let shadow = 0;
      for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
        const o = ((s.y + y) * lmImg.width + s.x + x) * 4;
        const a = lmImg.data[o + 3]!;
        if (a === 0) continue;
        const h = hexOf(lmImg.data, o);
        if (a < 255) { expect(h, `${s.id} shadow`).toBe(pal.shared.black); expect(a).toBe(150); shadow++; continue; }
        cols.add(h);
        expect(LANDMARK_OK.has(h), `${s.id} ${h}`).toBe(true);
        expect(bulletLike(lmImg.data[o]!, lmImg.data[o + 1]!, lmImg.data[o + 2]!), s.id).toBe(false);
      }
      expect(cols.size, s.id).toBeLessThanOrEqual(16);
      expect(shadow, `${s.id} cast shadow`).toBeGreaterThan(20);
    }
  });
});

// Bullet separation (plan §3.3 test 7) against this stage's terrain palette, same method as bulletContrast.test.ts.
type Rgb = readonly [number, number, number];
const lin = (c: number) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
function oklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s), 100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s), 100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)];
}
type Path = 'raw' | ColorBlindMode | 'high_contrast';
/** What a viewer of `path` perceives: dichromats through the Machado simulation; `filtered` = the display filter the game applies to terrain layers in that mode (bullets are never filtered). */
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
  return oklab([c(m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2]), c(m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2]), c(m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2])]);
}
describe('classic_s3 bullet separation (§3.3 test 7, stage palette)', () => {
  for (const path of ['raw', ...COLOR_BLIND_MODES, 'high_contrast'] as const) {
    it(`enemy bullet body differs from every classic_s3 terrain colour by OKLab dE >= 12 (${path})`, () => {
      let worst = Infinity, which = '';
      for (const body of [ENEMY_BULLET.body, ENEMY_BULLET.outerGlow]) for (const h of TERRAIN) {
        const a = perceive(body, path), b = perceive(parseInt(h.slice(1), 16), path, true);
        const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        if (d < worst) { worst = d; which = h; }
      }
      expect(worst, `closest terrain ${which}`).toBeGreaterThanOrEqual(12);
    });
  }
});

describe('classic_s3 pinned asset hashes', () => {
  for (const [p, h] of Object.entries(PINNED)) it(p, () => expect(sha(p)).toBe(h));
});
