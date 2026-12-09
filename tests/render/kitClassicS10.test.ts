// v0.8 Classic Stage 10 ("Citadel Stronghold") terrain kit & landmarks (task t10):
// assets/palettes/classic_s10.json, assets/tiles/classic_s10/tileset.{png,json},
// assets/maps/classic_s10.json, assets/sprites/classic_s10-landmarks.
// Palette lock (<= 48 colours), bullet separation (all 5 CVD modes + raw + high-contrast),
// 100% water/solid semantic agreement at every spawn & path cell centre, sea animation stability,
// landmark art-bible & unified shadow pass compliance, packs.json registration, and pinned sha256 hashes.
// Reads committed files only; never runs generators.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { CLASSIC_STAGE_10 } from '@content/classic/classicStages6to10';
import { HIGH_CONTRAST_MATRIX } from '../../src/render/filters';
import {
  applyColorMatrix, COLOR_BLIND_MATRICES, COLOR_BLIND_MODES, CVD_SIMULATION,
  ENEMY_BULLET, ENEMY_BULLET_HUE_BAND, FORBIDDEN_BULLET_BAND, rgbToHsv, type ColorBlindMode,
} from '../../src/render/palette';
import { MAP_COLS, SEA_FRAMES, SEA_ZONES, locatePixel } from '../../src/render/terrain/stageTiles/geometry';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const sha = (p: string) => createHash('sha256').update(readFileSync(resolve(ROOT, p))).digest('hex');

/** Update deliberately when classic_s10 art changes (classic_s10_landmarks.mjs + build.mjs classic_s10). */
const PINNED: Record<string, string> = {
  'assets/palettes/classic_s10.json': 'c3a699d216e2d305cc530ccd3a9c03526606e2b66efeca5015d8467b5c60ef6d',
  'assets/tiles/classic_s10/kit.png': '388cc6b43fe9c5d454bd59f0297fc0418bd393a6623cdc466f69006c77fdda66',
  'assets/tiles/classic_s10/kit.json': '174300096304a20eceb03e03e3f83b133c245108f4fb61a2bad121aa23d22a03',
  'assets/tiles/classic_s10/tileset.png': 'd040052f58af029b479452551cf9da3a900cf7130cdff596c5a1a6fc033a1df7',
  'assets/tiles/classic_s10/tileset.json': 'aeff20e3a6365cefa2427c7c8ed37e68be52397cf310333d58456aab7fe7ffcd',
  'assets/maps/classic_s10.json': '36f19bc53ebdde8d41f1f84de8f17267aad23d8deac01aef86cfefc42d30ace0',
  'assets/sprites/classic_s10-landmarks/landmarks.png': 'c6497bb40c9cce9c079cfd878c4228100a0c6bde6057a625c387eacdd24af692',
  'assets/sprites/classic_s10-landmarks/manifest.json': 'd8027f144be7aae665a5b91046bbfe2d5acdf33134ee1b7831bbf2569cddb3eb',
};

interface Pal {
  shared: { black: string };
  sea: string[];
  masonry: string[];
  iron: string[];
  structures: Record<string, string[]>;
}
const pal = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/classic_s10.json'), 'utf8')) as Pal;
const TERRAIN = [pal.shared.black, ...pal.sea, ...pal.masonry, ...pal.iron].map((h) => h.toLowerCase());
const LANDMARK_OK = new Set([...TERRAIN, ...Object.values(pal.structures).flat().map((h) => h.toLowerCase())]);

type Img = { width: number; height: number; data: Uint8Array };
const png = (p: string): Img => decodePng(readFileSync(resolve(ROOT, p))) as Img;
const hexOf = (d: Uint8Array, o: number) => `#${[d[o]!, d[o + 1]!, d[o + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const bulletLike = (r: number, g: number, b: number) => {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= ENEMY_BULLET_HUE_BAND.min && h <= ENEMY_BULLET_HUE_BAND.max && s > FORBIDDEN_BULLET_BAND.minS && v > FORBIDDEN_BULLET_BAND.minV;
};

interface Sprite {
  id: string; x: number; y: number; w: number; h: number;
  anchorX: number; anchorY: number; layer: string; pixelScale: number; silhouette: boolean; tags: string[];
}
const lm = JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/classic_s10-landmarks/manifest.json'), 'utf8')) as {
  version: number; image: string; sprites: Sprite[];
};
const lmImg = png(`assets/sprites/classic_s10-landmarks/${lm.image}`);
const ts = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s10/tileset.json'), 'utf8')) as {
  tileCount: number;
  tiles: string;
  waterCodes: [number, number];
  seaSpecial: [number, number];
  sea: { size: number; variants: number; frames: number; patterns: string };
};
const mapJson = JSON.parse(readFileSync(resolve(ROOT, 'assets/maps/classic_s10.json'), 'utf8')) as {
  cells: string;
  landmarks: readonly { id: string; x: number; y: number; w: number; h: number }[];
};

describe('classic_s10 palette', () => {
  it('has <= 48 authored terrain colours, dark oily green-black moat ramp, and no bullet-band colour', () => {
    expect(new Set(TERRAIN).size).toBeLessThanOrEqual(48);
    for (const h of [...LANDMARK_OK]) {
      const v = parseInt(h.slice(1), 16);
      expect(bulletLike((v >> 16) & 255, (v >> 8) & 255, v & 255), h).toBe(false);
    }
    // Oily green-black moat water D0-D3 stays dark (V <= 0.25) and in the green-teal band (H 145..190)
    for (const h of pal.sea.slice(1, 5)) {
      const v = parseInt(h.slice(1), 16);
      const c = rgbToHsv((v >> 16) & 255, (v >> 8) & 255, v & 255);
      expect(c.v, h).toBeLessThanOrEqual(0.25);
      expect(c.h, h).toBeGreaterThanOrEqual(145);
      expect(c.h, h).toBeLessThanOrEqual(190);
    }
  });
});

describe('classic_s10 semantic water/solid agreement at spawns & cell centres', () => {
  const SEM = CLASSIC_TILEMAPS.classic_s10;
  const tiles = Uint8Array.from(Buffer.from(ts.tiles, 'base64'));
  const cells = new Uint16Array(Uint8Array.from(Buffer.from(mapJson.cells, 'base64')).buffer);
  const [W0, W1] = ts.waterCodes;
  const [X0, X1] = ts.seaSpecial;
  const waterAt = (x: number, wy: number) => {
    const { row, col, lx, ly } = locatePixel(x, wy);
    const c = tiles[cells[row * MAP_COLS + col]! * 256 + ly * 16 + lx]!;
    return (c >= W0 && c <= W1) || (c >= X0 && c <= X1);
  };

  it('100% agreement at every ground and sea spawn cell centre in CLASSIC_STAGE_10', () => {
    const events = CLASSIC_STAGE_10.segments.flatMap((s) => (s.kind === 'scroll_map' ? s.events : []));
    const groundOrSea = events.filter((e) =>
      /tank|turret|bunker|hangar|depot|landship|crawler|convoy|gunboat/.test(e.enemyId),
    );
    expect(groundOrSea.length).toBeGreaterThan(20);
    for (const e of groundOrSea) {
      const x = (e.xFracBps * 270) / 10_000;
      const wy = e.atScrollPx + 360;
      if (wy >= SEM.rows * 16) continue;
      const r = Math.floor(wy / 16);
      const c = Math.min(19, Math.floor(x / (270 / 20)));
      const semWater = (Number(SEM.tiles[r * SEM.cols + c]) & 0x7f) <= 1;
      expect(waterAt(x, wy), `${e.enemyId} @ (${x.toFixed(1)}, ${wy})`).toBe(semWater);
    }
  });
});

describe('classic_s10 sea pattern animation stability', () => {
  it('animates without shimmer (<= 12% pixels change per frame step)', () => {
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
          expect(diff / N, `z${z} v${v} f${f}`).toBeLessThanOrEqual(0.12);
        }
      }
    }
  });
});

describe('classic_s10 landmark pack (assets/sprites/classic_s10-landmarks)', () => {
  it('is listed in packs.json; schema-v1 decorative v8p_lm_s10_* set-pieces at pixelScale 1', () => {
    const packs = JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/packs.json'), 'utf8')) as { packs: string[] };
    expect(packs.packs).toContain('classic_s10-landmarks');
    expect(lm.version).toBe(1);
    expect(lm.sprites.length).toBeGreaterThanOrEqual(8);
    for (const s of lm.sprites) {
      expect(s.id.startsWith('v8p_lm_s10_'), s.id).toBe(true);
      expect(s).toMatchObject({ anchorX: 0, anchorY: 0, layer: 'L0_Terrain', pixelScale: 1, silhouette: false });
      expect(s.tags).toEqual(expect.arrayContaining(['landmark', 'decorative', 'classic_s10']));
      expect(s.x + s.w <= lmImg.width && s.y + s.h <= lmImg.height, s.id).toBe(true);
    }
  });

  it('per sprite: <= 16 opaque colours on classic_s10 palette, unified #0b0d1a alpha-150 shadow, no bullet-band', () => {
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

// Bullet separation (plan §3.3 test 7) against the classic_s10 terrain palette.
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

describe('classic_s10 bullet separation (§3.3 test 7, stage palette)', () => {
  for (const path of ['raw', ...COLOR_BLIND_MODES, 'high_contrast'] as const) {
    it(`enemy bullet body differs from every classic_s10 terrain colour by OKLab dE >= 12 (${path})`, () => {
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

describe('classic_s10 pinned asset hashes', () => {
  for (const [p, h] of Object.entries(PINNED)) it(p, () => expect(sha(p)).toBe(h));
});
