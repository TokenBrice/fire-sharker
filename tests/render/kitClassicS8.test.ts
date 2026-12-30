// v0.8 Classic Stage 8 (Reef Armada) terrain kit & landmarks (task a2): assets/palettes/classic_s8.json,
// assets/tiles/classic_s8/tileset.{png,json}, assets/maps/classic_s8.json, assets/sprites/classic_s8-landmarks.
// Palette lock, bullet separation (all 5 colour-vision modes + raw + high-contrast), sea animation stability,
// landmark art-bible rules, packs.json registration, and pinned sha256 hashes.
// Reads committed files only; never runs generators.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '../../src/render/filters';
import {
  applyColorMatrix, COLOR_BLIND_MATRICES, COLOR_BLIND_MODES, CVD_SIMULATION,
  ENEMY_BULLET, ENEMY_BULLET_HUE_BAND, FORBIDDEN_BULLET_BAND, rgbToHsv, type ColorBlindMode,
} from '../../src/render/palette';
import { SEA_FRAMES, SEA_ZONE, SEA_ZONES } from '../../src/render/terrain/stageTiles/geometry';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const sha = (p: string) => createHash('sha256').update(readFileSync(resolve(ROOT, p))).digest('hex');

/** Update deliberately when classic_s8 art changes (classic_s8_kit.mjs + classic_s8_landmarks.mjs + build.mjs classic_s8). */
const PINNED: Record<string, string> = {
  'assets/palettes/classic_s8.json': '9c9170d60e4dc5840d0fe99c529e06a6d576115d7586af5fb252e5d7d69f2452',
  'assets/tiles/classic_s8/kit.png': '62b5eaa228da143d87473c892c8fa53686c75ffa747c5daaa42d3d001c63f3d3',
  'assets/tiles/classic_s8/kit.json': 'ab1ac7b4458622544216c5a7c072cbc5a41fd5581acd230bd51769580e878a35',
  // v0.9.0 Phase 2 (N04-6): re-pinned classic_s8 after widening Platform 1 ring clearance
  'assets/tiles/classic_s8/tileset.png': '4e2abec2c145d005df6fe960988dc630a24af68e718a9d399cbc81635e650a97',
  'assets/tiles/classic_s8/tileset.json': '76e42d754888657aab0a29679692b03c9e132cf3fbe78fb0a3435650614188de',
  'assets/maps/classic_s8.json': 'd5b46fe1a492798622966531c44f8d8015751904dc11c7429b3df5600fc9ddc6',
  'assets/sprites/classic_s8-landmarks/landmarks.png': 'd2c452d25b08e59ff6afcbfed7e5eda343eb7dbb7c886e6756fdde9649c3ed94',
  'assets/sprites/classic_s8-landmarks/manifest.json': 'b34d02ea0857d86b462cd02e4a49fe0d13fc18ab8079ac39dbd4affd088aa216',
};

interface Pal { shared: { black: string }; sea: string[]; ground: string[]; structures: Record<string, string[]> }
const pal = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/classic_s8.json'), 'utf8')) as Pal;
const TERRAIN = [pal.shared.black, ...pal.sea, ...pal.ground].map((h) => h.toLowerCase());
const LANDMARK_OK = new Set([...TERRAIN, ...Object.values(pal.structures).flat().map((h) => h.toLowerCase())]);

type Img = { width: number; height: number; data: Uint8Array };
const png = (p: string): Img => decodePng(readFileSync(resolve(ROOT, p))) as Img;
const hexOf = (d: Uint8Array, o: number) => `#${[d[o]!, d[o + 1]!, d[o + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const bulletLike = (r: number, g: number, b: number) => {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= ENEMY_BULLET_HUE_BAND.min && h <= ENEMY_BULLET_HUE_BAND.max && s > FORBIDDEN_BULLET_BAND.minS && v > FORBIDDEN_BULLET_BAND.minV;
};

interface Sprite { id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number; layer: string; pixelScale: number; silhouette: boolean; tags: string[] }
const lm = JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/classic_s8-landmarks/manifest.json'), 'utf8')) as { version: number; image: string; imageSha256?: string; sprites: Sprite[] };
const lmImg = png(`assets/sprites/classic_s8-landmarks/${lm.image}`);
const ts = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s8/tileset.json'), 'utf8')) as {
  sea: { size: number; variants: number; frames: number; patterns: string };
};

describe('classic_s8 palette', () => {
  it('has <= 48 authored terrain colours, midnight-cobalt saturated deep sea, no bullet-band colour', () => {
    expect(new Set(TERRAIN).size).toBeLessThanOrEqual(48);
    for (const h of [...LANDMARK_OK]) {
      const v = parseInt(h.slice(1), 16);
      expect(bulletLike((v >> 16) & 255, (v >> 8) & 255, v & 255), h).toBe(false);
    }
    // Midnight-cobalt deep weave D0-D3: bluer than Stage 3 (H >= 212) and saturated (S >= 0.85)
    for (const h of pal.sea.slice(0, 5)) {
      const v = parseInt(h.slice(1), 16);
      const c = rgbToHsv((v >> 16) & 255, (v >> 8) & 255, v & 255);
      expect(c.s, h).toBeGreaterThanOrEqual(0.85);
      expect(c.h, h).toBeGreaterThanOrEqual(212);
    }
  });
});

describe('classic_s8 sea pattern animation stability', () => {
  it('animates without shimmer (<= 12% pixels change per frame step); reef and sandbar zones are static', () => {
    const pat = Uint8Array.from(Buffer.from(ts.sea.patterns, 'base64'));
    const N = ts.sea.size * ts.sea.size;
    expect(pat.length).toBe(SEA_ZONES * ts.sea.variants * SEA_FRAMES * N);
    const slice = (z: number, v: number, f: number) => {
      const o = ((z * ts.sea.variants + v) * SEA_FRAMES + f) * N;
      return pat.subarray(o, o + N);
    };
    for (let z = 0; z < SEA_ZONES; z++) {
      for (let v = 0; v < ts.sea.variants; v++) {
        for (let f = 0; f < SEA_FRAMES; f++) {
          const a = slice(z, v, f), b = slice(z, v, (f + 1) % SEA_FRAMES);
          let diff = 0;
          for (let i = 0; i < N; i++) if (a[i] !== b[i]) diff++;
          if (z === SEA_ZONE.REEF || z === SEA_ZONE.SHELF_SH) expect(diff, `z${z} v${v} f${f}`).toBe(0);
          else expect(diff / N, `z${z} v${v} f${f}`).toBeLessThanOrEqual(0.12);
        }
      }
    }
  });
});

describe('classic_s8 landmark pack (assets/sprites/classic_s8-landmarks)', () => {
  it('is listed in packs.json; schema-v1 decorative v8p_lm_s8_* set-pieces at pixelScale 1', () => {
    const packs = JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/packs.json'), 'utf8')) as { packs: string[] };
    expect(packs.packs).toContain('classic_s8-landmarks');
    expect(lm.version).toBe(1);
    expect(lm.imageSha256).toBe(sha(`assets/sprites/classic_s8-landmarks/${lm.image}`));
    expect(lm.sprites.length).toBeGreaterThanOrEqual(8);
    for (const s of lm.sprites) {
      expect(s.id.startsWith('v8p_lm_s8_'), s.id).toBe(true);
      expect(s).toMatchObject({ anchorX: 0, anchorY: 0, layer: 'L0_Terrain', pixelScale: 1, silhouette: false });
      expect(s.tags).toEqual(expect.arrayContaining(['landmark', 'decorative', 'classic_s8']));
      expect(s.x + s.w <= lmImg.width && s.y + s.h <= lmImg.height, s.id).toBe(true);
    }
  });

  it('per sprite: <= 16 opaque colours on classic_s8 palette, baked #0b0d1a alpha-150 shadow, no bullet-band', () => {
    for (const s of lm.sprites) {
      const cols = new Set<string>();
      let shadow = 0;
      for (let y = 0; y < s.h; y++) {
        for (let x = 0; x < s.w; x++) {
          const o = ((s.y + y) * lmImg.width + s.x + x) * 4;
          const a = lmImg.data[o + 3]!;
          if (a === 0) continue;
          const h = hexOf(lmImg.data, o);
          if (a < 255) { expect(h, `${s.id} shadow`).toBe(pal.shared.black); expect(a).toBe(150); shadow++; continue; }
          cols.add(h);
          expect(LANDMARK_OK.has(h), `${s.id} ${h}`).toBe(true);
          expect(bulletLike(lmImg.data[o]!, lmImg.data[o + 1]!, lmImg.data[o + 2]!), s.id).toBe(false);
        }
      }
      expect(cols.size, s.id).toBeLessThanOrEqual(16);
      expect(shadow, `${s.id} cast shadow`).toBeGreaterThan(20);
    }
  });
});

// Bullet separation (plan §3.3 test 7) against the classic_s8 terrain palette.
type Rgb = readonly [number, number, number];
const lin = (c: number) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
function oklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s), 100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s), 100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)];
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
  return oklab([c(m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2]), c(m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2]), c(m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2])]);
}

describe('classic_s8 bullet separation (§3.3 test 7, stage palette)', () => {
  for (const path of ['raw', ...COLOR_BLIND_MODES, 'high_contrast'] as const) {
    it(`enemy bullet body differs from every classic_s8 terrain colour by OKLab dE >= 12 (${path})`, () => {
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

describe('classic_s8 independence from classic_s3 (p4)', () => {
  it('config and tileset sources reference only classic_s8 kit, never classic_s3', () => {
    const cfgSrc = readFileSync(resolve(ROOT, 'tools/tilegen/stage/configs/classic_s8.mjs'), 'utf8');
    expect(cfgSrc).toContain('assets/tiles/classic_s8/kit.json');
    expect(cfgSrc).not.toContain('assets/tiles/classic_s3');
    const tsJson = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s8/tileset.json'), 'utf8')) as { sources: string[] };
    expect(tsJson.sources.join(' ')).not.toContain('classic_s3');
  });
});

describe('classic_s8 pinned asset hashes', () => {
  for (const [p, h] of Object.entries(PINNED)) it(p, () => expect(sha(p)).toBe(h));
});
