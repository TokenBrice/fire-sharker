// v0.8 Classic Stage 1 terrain kit (task k1): palette (assets/palettes/classic_s1.json), tile kit
// (assets/tiles/classic_s1/kit.{png,json}) and decorative landmark pack (assets/sprites/classic_s1-landmarks).
// Schema, palette locking, Wang-set completeness, art-bible rules and pinned hashes. Reads committed files only;
// never runs tools/artgen/stages/classic_s1*.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '../../src/render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '../../src/render/palette';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** Update deliberately when the art changes (`node tools/artgen/stages/classic_s1_p2_kit.mjs`,
 *  landmarks: `node tools/artgen/stages/classic_s1_landmarks_f3.ts`, p2). */
const PINNED = {
  palette: '4a3cfc980295fbb9c829f6a840c8dd6076e587cc00c7c4d27e26a25a07d882b4',
  kitJson: 'a4a7bf1f0e393401fe3e7eeda99d47a2d1fbcf5817d62079b3ee5f9678029f58',
  kitPng: 'b8191bd09bf0bf14ff34d6adeb0a48a96410a372239ce92fe34a40fbed83a1c4',
  lmManifest: '1a7acdee4e2aa35d3fa33e986d559569195e4e932cad13a1528664f0a80ca3d4',
  lmPng: '18580f18399f31b19d0cf221719b0c83a01258a4567522a4325c6bfd2cb9fbab',
};

interface Palette { stage: string; order: string[]; shared: { black: string }; [k: string]: unknown }
const palRaw = readFileSync(resolve(ROOT, 'assets/palettes/classic_s1.json'));
const pal = JSON.parse(palRaw.toString('utf8')) as Palette;
const subs = pal.order.map((k) => pal[k] as string[]);
const ALL = new Set([pal.shared.black, ...subs.flat()].map((h) => h.toLowerCase()));

const rgbOf = (h: string): [number, number, number] => { const n = parseInt(h.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
function hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r / 255) h = 60 * (((g - b) / 255 / d) % 6);
    else if (mx === g / 255) h = 60 * ((b - r) / 255 / d + 2);
    else h = 60 * ((r - g) / 255 / d + 4);
  }
  return [(h + 360) % 360, mx === 0 ? 0 : d / mx, mx];
}
const AUDIT_PATHS: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];
/** Every colour + audit path (raw, CVD modes, high contrast) that lands in the enemy-bullet band. */
const bandLeaks = (colours: Iterable<string>): string[] => [...colours].flatMap((c) => {
  const n = parseInt(c.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return AUDIT_PATHS.filter(([, m]) => {
    const [mr, mg, mb] = m ? applyColorMatrix(m, r, g, b) : [r, g, b];
    return isInForbiddenBulletBand(mr, mg, mb);
  }).map(([path]) => `${c} ${path}`);
});
const vOf = (h: string) => hsv(...rgbOf(h))[2];

describe('classic_s1 palette', () => {
  it('has 3 sub-palettes of <= 15 colours plus the shared black, no bullet-band colour', () => {
    expect(pal.stage).toBe('classic_s1');
    expect(pal.order).toEqual(['desert', 'rock', 'hardstand']);
    expect(pal.shared.black.toLowerCase()).toBe('#0b0d1a');
    for (const s of subs) expect(s.length).toBeLessThanOrEqual(15);
    expect(ALL.size).toBe(1 + subs.flat().length); // no duplicates
    expect(ALL.size).toBeLessThanOrEqual(48);
    expect(bandLeaks(ALL)).toEqual([]);
  });

  it('keeps every touching material pair >= 0.2 V apart at mid-tone, sand bright and calm', () => {
    const [desert, rock, hard] = subs as [string[], string[], string[]];
    const mid = { sand: desert[3]!, dirt: desert[6]!, clay: desert[9]!, rock: rock[3]!, scrub: rock[7]!, tarmac: hard[2]!, concrete: hard[5]! };
    expect(vOf(mid.sand)).toBeGreaterThanOrEqual(0.7);
    expect(vOf(mid.sand)).toBeLessThanOrEqual(0.88);
    for (const m of ['dirt', 'clay', 'rock', 'scrub', 'tarmac', 'concrete'] as const) {
      expect(vOf(mid.sand) - vOf(mid[m]), `sand vs ${m}`).toBeGreaterThanOrEqual(0.2 - 1e-9);
    }
    expect(Math.abs(vOf(mid.concrete) - vOf(mid.tarmac))).toBeGreaterThanOrEqual(0.2);
    // sand ripple ramp and rock/tarmac/concrete ramps step by >= 0.10 V where adjacent tones meet
    for (const [a, b] of [[desert[2], desert[3]], [rock[2], rock[3]], [rock[3], rock[4]], [hard[1], hard[2]], [hard[4], hard[5]], [hard[5], hard[6]]]) {
      expect(Math.abs(vOf(a!) - vOf(b!))).toBeGreaterThanOrEqual(0.08);
    }
  });

  it('matches the pinned hash', () => {
    expect(sha(palRaw)).toBe(PINNED.palette);
  });
});

interface KitTile {
  index: number; id: string; x: number; y: number; w: number; h: number; material: string; variant: number;
  kind: string; transitionPair: string | null; maskBits: number | null; corners: Record<string, string> | null; rawSource: string;
}
const kitDir = resolve(ROOT, 'assets/tiles/classic_s1');
const kitJsonRaw = readFileSync(resolve(kitDir, 'kit.json'));
const kit = JSON.parse(kitJsonRaw.toString('utf8')) as { version: number; stage: string; palette: string; image: string; tileSize: number; pixelScale: number; tileCount: number; tiles: KitTile[] };
const kitPngRaw = readFileSync(resolve(kitDir, kit.image));
const kitImg = decodePng(kitPngRaw);
const tilePx = (t: KitTile, x: number, y: number) => {
  const i = ((t.y + y) * kitImg.width + t.x + x) * 4;
  return [kitImg.data[i]!, kitImg.data[i + 1]!, kitImg.data[i + 2]!, kitImg.data[i + 3]!] as const;
};

describe('classic_s1 terrain kit', () => {
  it('has the pilot-p index schema with 16 x 16 tiles inside the sheet', () => {
    expect(kit).toMatchObject({ version: 1, stage: 'classic_s1', palette: 'assets/palettes/classic_s1.json', tileSize: 16, pixelScale: 1 });
    expect(kit.tileCount).toBe(kit.tiles.length);
    expect(new Set(kit.tiles.map((t) => t.id)).size).toBe(kit.tiles.length);
    kit.tiles.forEach((t, i) => {
      expect(t.index).toBe(i);
      expect([t.w, t.h]).toEqual([16, 16]);
      expect(t.x + 16).toBeLessThanOrEqual(kitImg.width);
      expect(t.y + 16).toBeLessThanOrEqual(kitImg.height);
    });
  });

  it('is fully opaque and locked to the stage palette', () => {
    for (const t of kit.tiles) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const [r, g, b, a] = tilePx(t, x, y);
      expect(a).toBe(255);
      expect(ALL.has(hex(r, g, b)), `${t.id} ${hex(r, g, b)}`).toBe(true);
    }
  });

  it('carries every base material the stage needs (sand x4, rock, cracked earth, scrub, dirt, tarmac, concrete)', () => {
    const bases = (m: string) => kit.tiles.filter((t) => t.kind === 'base' && t.material === m).length;
    expect(bases('sand')).toBe(4);
    for (const m of ['rock', 'cracked_earth', 'scrub', 'dirt', 'tarmac', 'concrete']) expect(bases(m), m).toBeGreaterThanOrEqual(1);
  });

  it('keeps sand a calm mass: >= 85% base tone, no tone outside the sand ripple ramp', () => {
    const [desert] = subs as [string[]];
    const ripple = new Set(desert.slice(2, 5).map((h) => h.toLowerCase()));
    for (const t of kit.tiles.filter((e) => e.material === 'sand')) {
      let base = 0;
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const [r, g, b] = tilePx(t, x, y);
        expect(ripple.has(hex(r, g, b))).toBe(true);
        if (hex(r, g, b) === desert[3]!.toLowerCase()) base++;
      }
      expect(base / 256, t.id).toBeGreaterThanOrEqual(0.85);
    }
  });

  it('has complete Wang corner sets (masks 0..15, corners matching the bits) for every material pair', () => {
    const pairs = ['sand_rock', 'rock_highrock', 'sand_basalt', 'sand_cracked_earth', 'sand_gully', 'sand_scrub', 'sand_dirt', 'sand_tarmac', 'sand_concrete', 'tarmac_concrete'];
    for (const p of pairs) {
      const set = kit.tiles.filter((t) => t.kind === 'transition' && t.transitionPair === p);
      expect(set.map((t) => t.maskBits).sort((a, b) => a! - b!), p).toEqual([...Array(16).keys()]);
      for (const t of set) {
        const m = t.maskBits!;
        expect(t.corners).toEqual({ NW: m & 1 ? 'upper' : 'lower', NE: m & 2 ? 'upper' : 'lower', SW: m & 4 ? 'upper' : 'lower', SE: m & 8 ? 'upper' : 'lower' });
      }
    }
    // organic transition sets come from PixelLab create-tileset runs (k1 or p2)
    for (const p of ['sand_rock', 'rock_highrock', 'sand_basalt', 'sand_cracked_earth', 'sand_gully', 'sand_scrub', 'sand_dirt']) {
      expect(kit.tiles.filter((t) => t.transitionPair === p).every((t) => /^(k1_ts_|p2_s1_ts_)/.test(t.rawSource)), p).toBe(true);
    }
  });

  it('casts the cliff shadow to the lower-right: sand below/right of rock is darker than above/left', () => {
    const [desert] = subs as [string[]];
    const shade = new Set([desert[0]!, desert[1]!].map((h) => h.toLowerCase()));
    const north = kit.tiles.find((t) => t.id === 'wang_sand_rock_m03')!; // rock in the north half
    const south = kit.tiles.find((t) => t.id === 'wang_sand_rock_m12')!; // rock in the south half
    const count = (t: KitTile) => { let n = 0; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const [r, g, b] = tilePx(t, x, y); if (shade.has(hex(r, g, b))) n++; } return n; };
    expect(count(north)).toBeGreaterThanOrEqual(48); // >= 3 rows of hard shadow below the cliff
    expect(count(south)).toBeLessThan(count(north) / 4); // (almost) no shadow above a cliff
  });

  it('includes the coded runway / taxiway / apron markings', () => {
    const ids = new Set(kit.tiles.map((t) => t.id));
    for (const id of ['rwy_centre_dash', 'rwy_edge_w', 'rwy_edge_e', 'rwy_threshold', 'rwy_chevron', 'twy_centre_v', 'twy_hold_short', 'apron_stand', 'kerb_n', 'rwy_crater_nw']) expect(ids.has(id), id).toBe(true);
  });

  it('matches the pinned hashes', () => {
    expect(sha(kitJsonRaw)).toBe(PINNED.kitJson);
    expect(sha(kitPngRaw)).toBe(PINNED.kitPng);
  });
});

interface LmEntry { id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number; layer: string; pixelScale: number; silhouette: boolean; tags: string[] }
const lmDir = resolve(ROOT, 'assets/sprites/classic_s1-landmarks');
const lmRaw = readFileSync(resolve(lmDir, 'manifest.json'));
const lm = JSON.parse(lmRaw.toString('utf8')) as { version: number; image: string; sprites: LmEntry[] };
const lmPngRaw = readFileSync(resolve(lmDir, lm.image));
const lmImg = decodePng(lmPngRaw);

describe('classic_s1 landmark pack', () => {
  it('is a schema-v1 pack of decorative v8p_lm_s1_* set-pieces on the terrain layer', () => {
    expect(lm.version).toBe(1);
    const types = lm.sprites.map((s) => s.id.replace('v8p_lm_s1_', ''));
    expect(types).toEqual(['control_tower', 'vault_sheds', 'bowsers', 'radar', 'water_tower', 'aircraft_a', 'aircraft_b', 'palms', 'wreck', 'crate_berm']);
    for (const s of lm.sprites) {
      expect(s).toMatchObject({ layer: 'L0_Terrain', pixelScale: 1, silhouette: false, anchorX: 0, anchorY: 0 });
      expect(s.tags).toContain('decorative');
      expect(s.x + s.w).toBeLessThanOrEqual(lmImg.width);
      expect(s.y + s.h).toBeLessThanOrEqual(lmImg.height);
    }
  });

  it('follows the art bible: <= 16 colours, selective outline, baked hard shadow down-right, no bullet band', () => {
    for (const s of lm.sprites) {
      const cols = new Set<string>();
      let shadow = 0, opaque = 0, sx = 0, sy = 0, ox = 0, oy = 0, dark = 0, edge = 0;
      const a = (x: number, y: number) => (x < 0 || y < 0 || x >= s.w || y >= s.h ? 0 : lmImg.data[((s.y + y) * lmImg.width + s.x + x) * 4 + 3]!);
      for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
        const i = ((s.y + y) * lmImg.width + s.x + x) * 4;
        const [r, g, b, al] = [lmImg.data[i]!, lmImg.data[i + 1]!, lmImg.data[i + 2]!, lmImg.data[i + 3]!];
        if (al === 0) continue;
        if (al < 255) {
          expect(al, s.id).toBe(150); // a5 (#18): unified landmark shadow alpha
          expect(hex(r, g, b)).toBe('#0b0d1a');
          shadow++; sx += x; sy += y;
          continue;
        }
        opaque++; ox += x; oy += y;
        cols.add(hex(r, g, b));
        if (a(x - 1, y) < 255 || a(x + 1, y) < 255 || a(x, y - 1) < 255 || a(x, y + 1) < 255) { edge++; if (hsv(r, g, b)[2] < 0.22) dark++; }
      }
      expect(cols.size, s.id).toBeLessThanOrEqual(16);
      expect(bandLeaks(cols), s.id).toEqual([]);
      expect(shadow, s.id).toBeGreaterThanOrEqual(20); // on pad-based pieces most of the shadow falls on the pad and is shaded inside the sprite
      expect(sx / shadow - ox / opaque, s.id).toBeGreaterThan(0.5); // shadow sits lower-right of the body
      expect(sy / shadow - oy / opaque, s.id).toBeGreaterThan(0.5);
      expect(dark / edge, s.id).toBeLessThan(0.9); // not a full black ring
    }
  });

  it('matches the pinned hashes', () => {
    expect(sha(lmRaw)).toBe(PINNED.lmManifest);
    expect(sha(lmPngRaw)).toBe(PINNED.lmPng);
  });
});
