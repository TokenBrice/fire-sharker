#!/usr/bin/env node
// Lane W3B — PixelLab terrain polish for classic_s2, classic_s6, core_s8, core_s9 and core_s10.
//
// Modes:
//   --generate [--only k1,k2] [--phase a|b]
//                 Cached, strictly sequential PixelLab calls into agents/pixellab-upgrade/w3b/ (hard LANE_CAP,
//                 MIN_LEFT subscription floor, USD credit must stay at $10, every usage record must be
//                 'generations'). Each POSTed job id is persisted to <cacheKey>/job.json before polling, so a slow
//                 job or a killed run is resumed by id and never billed twice. Phase a = image jobs, phase b = Pro
//                 Wang sets (their reference tiles are cut from the curated phase-a patches). Writes labelled
//                 3x/4x/6x candidate contact sheets.
//   --curate      Raw cache -> cleaned, palette-locked committed 1x sources (needs agents/ cache, no API).
//   --build       (default) Reads ONLY committed 1x sources (zero API, zero agents/ access): validates every source
//                 (palette lock, size, <= 10% checkerboard dither per 16x16; reports the patch seam ratio) and writes
//                 the classic_s6-landmarks pack (existing sprites copied verbatim + 4 new PixelLab set-pieces).
//   --check       As --build, but verifies the committed outputs are byte-identical instead of writing them.
//   --preview <dir>  With --build: scaled inspection sheets (sources, 2x2 seamless tiling, Wang strips, pack).
//
// The stage configs (tools/tilegen/stage/configs/{classic_s2,classic_s6,core_s8,core_s9,core_s10}.mjs) import the
// pure helpers below (`loadCodeImage`, `loadWangStrip`, `wangComposer`, `W3B`); importing this module never touches the
// PixelLab client: it is loaded lazily in --generate only. Credentials are never read here (./pixellab.mjs owns them).
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSpriteSheet, encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  buildPaletteEntries, cleanImage, hexToRgb, measureSeamError, oklabDistSq, quantiseToPalette,
  removeOrphanPixels, repairTileSeams, rgbToHsv, rgbToOklab,
} from './clean.mjs';
import { LANDMARK_SHADOW_TIERS, recastSilhouetteShadow, trimAlpha } from './landmarkShadow.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LANE_ID = 'w3b';
export const RAW_DIR = join(REPO_ROOT, 'agents', 'pixellab-upgrade', LANE_ID);
const SHEETS_DIR = join(RAW_DIR, 'sheets');
const REFS_DIR = join(RAW_DIR, 'refs');
export const LANE_CAP = 460;
const EST_COST = 15; // conservative pre-call guard (generate-image-v2 bills 10-15, create-tileset 15)
const MIN_LEFT = 50;
const USD_LOCK = 10;
const T = 16;

const SOURCES = join(REPO_ROOT, 'assets', 'tiles', 'sources');
const LM_DIR = join(REPO_ROOT, 'assets', 'sprites', 'classic_s6-landmarks');
const LM_SRC = join(LM_DIR, 'pl_sources');

/** Committed 1x sources (relative to the repo root) read by the stage configs. */
export const W3B = {
  s2: {
    wangSandGrass: 'assets/tiles/sources/pl_classic_s2_wang_sand_grass.png',
    wangGrassForest: 'assets/tiles/sources/pl_classic_s2_wang_grass_forest.png',
    apron: 'assets/tiles/sources/pl_classic_s2_apron_0.png',
    quay: 'assets/tiles/sources/pl_classic_s2_apron_1.png',
    pad: 'assets/tiles/sources/pl_classic_s2_pad.png',
  },
  s6: {
    sand: ['assets/tiles/sources/pl_classic_s6_sand_0.png', 'assets/tiles/sources/pl_classic_s6_sand_1.png'],
  },
  s8: {
    wang: 'assets/tiles/sources/pl_core_s8_wang_slab_wet.png',
    deck: 'assets/tiles/sources/pl_core_s8_deck.png',
    slab: 'assets/tiles/sources/pl_core_s8_slab.png',
  },
  s9: {
    wang: 'assets/tiles/sources/pl_core_s9_wang_plate_ballast.png',
    plate: ['assets/tiles/sources/pl_core_s9_plate_0.png', 'assets/tiles/sources/pl_core_s9_plate_1.png'],
    stone: 'assets/tiles/sources/pl_core_s9_rampart.png',
    seal: 'assets/tiles/sources/pl_core_s9_redoubt_seal.png',
    grate: 'assets/tiles/sources/pl_core_s9_redoubt_grate.png',
  },
  s10: {
    trench: 'assets/tiles/sources/pl_core_s10_trench.png',
    bulkhead: 'assets/tiles/sources/pl_core_s10_bulkhead.png',
    hull: 'assets/tiles/sources/pl_core_s10_hull.png',
  },
};

// ── Runtime helpers shared with the stage configs (pure, deterministic) ───────────────────────────────────────────

const hexOf = (d, o) => `#${[0, 1, 2].map((k) => d[o + k].toString(16).padStart(2, '0')).join('')}`;
const codeLookup = (P) => new Map(P.hex.slice(1).map((h, i) => [h.slice(0, 7).toLowerCase(), i + 1]));

/** A committed 1x PNG as stage palette codes (exact colour match; alpha < 128 -> 0). Rows top-down (north first). */
export function loadCodeImage(root, rel, P) {
  const img = readPng(join(root, rel));
  const lookup = codeLookup(P);
  const codes = new Uint8Array(img.width * img.height);
  for (let p = 0; p < codes.length; p++) {
    const o = p * 4;
    if (img.data[o + 3] < 128) continue;
    const c = lookup.get(hexOf(img.data, o));
    if (!c) throw new Error(`${rel}: colour ${hexOf(img.data, o)} at ${p % img.width},${Math.floor(p / img.width)} is not in the stage palette`);
    codes[p] = c;
  }
  return { w: img.width, h: img.height, codes, at: (x, y) => codes[y * img.width + x] };
}

/** A committed 256x16 Wang strip (mask m = NW1|NE2|SW4|SE8 set = upper, at x = 16m) as 16 code tiles (row 0 north). */
export function loadWangStrip(root, rel, P) {
  const im = loadCodeImage(root, rel, P);
  if (im.w !== 256 || im.h !== 16) throw new Error(`${rel}: expected 256x16, got ${im.w}x${im.h}`);
  const tiles = Array.from({ length: 16 }, (_, m) => {
    const t = new Uint8Array(256);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t[y * 16 + x] = im.at(m * 16 + x, y);
    return t;
  });
  return { tiles, tile: (m) => tiles[m].slice() };
}

/**
 * Per-pixel Wang painter for the Core analytic configs (x = field px, y = chunk-local worldY growing north).
 * Tile cells follow the stage tile grid (columns start at x = -1, rows at y = 0), so every Wang cell is exactly one
 * output tile. `upper(i, j)` decides each lattice vertex; a mixed cell draws the PixelLab Wang tile, except pixels in
 * `lowerCodes`, which take the caller's own lower-material texture so the transition melts into the base with no
 * tile seam. Returns `null` for an all-lower cell (the caller paints its base there).
 */
export function wangComposer({ strip, upper, lowerCodes, lowerAt, upperAt = null }) {
  const lower = new Set(lowerCodes);
  return (x, y) => {
    const px = x + 1;
    const i = Math.floor(px / T);
    const j = Math.floor(y / T);
    const mask = (upper(i, j + 1) ? 1 : 0) | (upper(i + 1, j + 1) ? 2 : 0) | (upper(i, j) ? 4 : 0) | (upper(i + 1, j) ? 8 : 0);
    if (mask === 0) return null;
    const lx = px - i * T;
    const ly = T - 1 - (y - j * T);
    const c = strip.tiles[mask][ly * T + lx];
    if (lower.has(c)) return lowerAt(x, y);
    if (mask === 15 && upperAt) return upperAt(x, y, c);
    return c;
  };
}

// ── Palettes ───────────────────────────────────────────────────────────────────────────────────────────────────────

const pal = (s) => JSON.parse(readFileSync(join(REPO_ROOT, 'assets', 'palettes', `${s}.json`), 'utf8'));
const P2 = pal('classic_s2');
const P6 = pal('classic_s6');
const P8 = pal('core_s8');
const P9 = pal('core_s9');
const P10 = pal('core_s10');
const UNITS = JSON.parse(readFileSync(join(REPO_ROOT, 'assets', 'palettes', 'units.json'), 'utf8'));
const K = P2.shared.black;
const uniq = (a) => [...new Set(a.map((h) => h.toLowerCase()))];

const V2 = P2.vegetation, G2 = P2.ground;
const D6s = P6.sand, R6 = P6.ground, O6 = P6.oasis, ST6 = P6.structures;
const M8 = P8.steel, R8 = P8.rig;
const M9 = P9.metal, C9 = P9.copper;
const H10 = P10.hull, B10 = P10.brass;

/** Generation / lock palettes (only stage colours; solid assets never carry sea colours). */
export const PALS = {
  // classic_s2: nb3_reef base tones (sand G3-G5, meadow V6-V8, canopy V0-V3) + rim tones
  s2_sand_grass: uniq([G2[2], G2[3], G2[4], G2[5], V2[3], V2[6], V2[7], V2[8]]),
  s2_grass_forest: uniq([K, V2[0], V2[1], V2[2], V2[3], V2[6], V2[7], V2[8]]),
  s2_apron: uniq([G2[7], G2[8], G2[11], G2[10], G2[9]]),
  s2_pad: uniq([K, G2[0], G2[1], G2[3], G2[6], G2[7], G2[8], G2[11], G2[10], G2[9]]),
  // classic_s6: calm dune body D3-D5 (generated with D2-D6, then locked to D3/D4/D5 so dune stamps still apply)
  s6_sand_gen: uniq([D6s[2], D6s[3], D6s[4], D6s[5], D6s[6]]),
  s6_sand: uniq([D6s[3], D6s[4], D6s[5]]),
  s6_rock: uniq([K, D6s[0], D6s[1], D6s[2], D6s[3], D6s[4], D6s[5], D6s[6], R6[1], R6[2], R6[3], ...ST6.sandstone]),
  s6_ruin: uniq([K, D6s[1], D6s[2], D6s[3], D6s[5], D6s[6], D6s[7], R6[2], R6[3], ...ST6.sandstone]),
  s6_palms: uniq([K, O6[0], O6[1], O6[2], O6[3], O6[4], O6[5], D6s[1], D6s[2], D6s[3], D6s[5], R6[5], R6[6], O6[7], O6[8]]),
  // core_s8 (steel 0-8 wet blue steel, 9-14 warm concrete; rig 11-13 teal oil sheen)
  s8_deck: uniq([K, M8[0], M8[1], M8[2], M8[3], M8[4], M8[5]]),
  s8_slab: uniq([K, M8[9], M8[10], M8[11], M8[12], M8[13]]),
  s8_wang: uniq([K, M8[10], M8[11], M8[12], M8[13], M8[0], M8[1], M8[2], R8[11], R8[12]]),
  // curation lock for the slab/wet Wang strip: adds the slab joint tone M9 so the generator's slab ridges stay slab codes
  // (core_s8.mjs paints K/M9/M10/M12/M13 as slab, keeps M11 as the damp rim and M0-M2/R11-R12 as the puddle)
  s8_wang_lock: uniq([K, M8[9], M8[10], M8[11], M8[12], M8[13], M8[0], M8[1], M8[2], R8[11], R8[12]]),
  // core_s9 (metal 0-9 blue gunmetal, 10-14 warm charcoal; copper 1-5 rust/brass, 11-13 teal)
  s9_plate: uniq([K, M9[0], M9[1], M9[2], M9[3], M9[4], M9[5], M9[6]]),
  s9_stone: uniq([K, M9[0], M9[1], M9[2], M9[3], M9[4], M9[5]]),
  s9_arena: uniq([K, M9[0], M9[1], M9[2], M9[3], M9[4], M9[5], M9[6], M9[7], C9[1], C9[2], C9[3], C9[4], C9[11], C9[12], C9[13]]),
  s9_wang: uniq([K, M9[1], M9[2], M9[3], M9[4], M9[5], M9[10], M9[11], M9[12], M9[13], M9[14]]),
  // core_s10 (hull 0-8 blackened steel, 9-14 crimson; brass 2-6 gold)
  s10_trench: uniq([K, H10[0], H10[1], H10[2], H10[3], H10[4], H10[9], H10[10], B10[2]]),
  s10_bulkhead: uniq([K, H10[0], H10[1], H10[2], H10[3], H10[9], H10[10], H10[11], B10[2], B10[3]]),
  s10_hull: uniq([K, H10[0], H10[1], H10[2], H10[3], H10[4], H10[5]]),
};

const SEA_HEX = new Set([...P2.sea, ...P8.sea, ...P9.sea].map((h) => h.toLowerCase()));
/** classic_s6 landmark pack colour law: terrain palette + units palette (kitClassicS6.test.ts). */
const S6_LM_ALLOWED = new Set([K, ...D6s, ...R6, ...O6, ...Object.values(ST6).flat(),
  ...Object.values(UNITS).filter(Array.isArray).flat()].map((h) => h.toLowerCase()));

// ── Image helpers ──────────────────────────────────────────────────────────────────────────────────────────────────

const blank = (w, h, rgba = [0, 0, 0, 0]) => {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4);
  return { width: w, height: h, data };
};
function crop(img, x0, y0, w, h) {
  const out = blank(w, h);
  for (let y = 0; y < h; y++) out.data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return out;
}
function blit(dst, src, dx, dy, { checker = false, opaqueOnly = true } = {}) {
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    const X = dx + x, Y = dy + y;
    if (X < 0 || Y < 0 || X >= dst.width || Y >= dst.height) continue;
    const s = (y * src.width + x) * 4, d = (Y * dst.width + X) * 4;
    const a = src.data[s + 3];
    if (a === 255 || (!opaqueOnly && a > 0)) {
      if (a === 255) dst.data.set(src.data.subarray(s, s + 4), d);
      else for (let k = 0; k < 3; k++) dst.data[d + k] = Math.round((src.data[s + k] * a + dst.data[d + k] * (255 - a)) / 255);
      dst.data[d + 3] = 255;
    } else if (checker) {
      const c = (((x >> 2) + (y >> 2)) & 1) === 0 ? 58 : 74;
      dst.data.set([c, c, c + 8, 255], d);
    }
  }
}
const opaque = (img) => { const o = { ...img, data: img.data.slice() }; for (let i = 3; i < o.data.length; i += 4) o.data[i] = 255; return o; };

const FONT = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001001010010', 8: '111101111101111', 9: '111101111001111',
  a: '010101111101101', b: '110101110101110', c: '011100100100011', d: '110101101101110', e: '111100110100111',
  f: '111100110100100', g: '011100101101011', h: '101101111101101', i: '111010010010111', j: '001001001101010',
  k: '101101110101101', l: '100100100100111', m: '101111101101101', n: '110101101101101', o: '010101101101010',
  p: '110101110100100', q: '010101101111001', r: '110101110101101', s: '011100010001110', t: '111010010010010',
  u: '101101101101111', v: '101101101101010', w: '101101101111101', x: '101101010101101', y: '101101010010010',
  z: '111001010100111', _: '000000000000111', '-': '000000111000000', ':': '000010000010000', '.': '000000000000010',
  '/': '001001010100100', '%': '101001010100101', '=': '000111000111000', ' ': '000000000000000',
};
function text(img, s, x0, y0, rgb = [240, 232, 200], k = 2) {
  [...s.toLowerCase()].forEach((ch, n) => {
    const g = FONT[ch] ?? FONT[' '];
    for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 3; gx++) {
      if (g[gy * 3 + gx] !== '1') continue;
      for (let sy = 0; sy < k; sy++) for (let sx = 0; sx < k; sx++) {
        const x = x0 + n * 4 * k + gx * k + sx, y = y0 + gy * k + sy;
        if (x >= 0 && y >= 0 && x < img.width && y < img.height) img.data.set([...rgb, 255], (y * img.width + x) * 4);
      }
    }
  });
}

/** Break 1 px checkerboard cells (3 passes). */
function breakCheckerboard(img, { wrap = false } = {}) {
  const { width: W, height: H } = img;
  const data = new Uint8Array(img.data);
  const keyAt = (x, y) => {
    if (wrap) { x = ((x % W) + W) % W; y = ((y % H) + H) % H; } else if (x < 0 || x >= W || y < 0 || y >= H) return -1;
    const o = (y * W + x) * 4;
    if (data[o + 3] < 128) return -1;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  for (let pass = 0; pass < 3; pass++) {
    let changed = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = keyAt(x, y);
      if (p === -1) continue;
      const n = keyAt(x - 1, y);
      if (n === -1 || n === p) continue;
      if (keyAt(x + 1, y) === n && keyAt(x, y - 1) === n && keyAt(x, y + 1) === n && keyAt(x - 1, y - 1) === p
        && keyAt(x + 1, y + 1) === p && keyAt(x - 1, y + 1) === p && keyAt(x + 1, y - 1) === p) {
        const o = (y * W + x) * 4;
        data[o] = (n >>> 16) & 255; data[o + 1] = (n >>> 8) & 255; data[o + 2] = n & 255;
        changed++;
      }
    }
    if (!changed) break;
  }
  return { width: W, height: H, data };
}

/** Worst checkerboard fraction over every 16x16 sub-tile (stageTiles.test.ts metric). */
export function worstDither16(img) {
  const { width: W, height: H, data } = img;
  const keyAt = (x, y) => { const o = (y * W + x) * 4; return data[o + 3] < 128 ? -1 : (data[o] << 16) | (data[o + 1] << 8) | data[o + 2]; };
  let worst = 0;
  for (let ty = 0; ty + 16 <= H; ty += 16) for (let tx = 0; tx + 16 <= W; tx += 16) {
    let d = 0;
    for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) {
      const p = keyAt(tx + x, ty + y);
      if (p === -1) continue;
      const n = keyAt(tx + x - 1, ty + y);
      if (n === p || keyAt(tx + x + 1, ty + y) !== n || keyAt(tx + x, ty + y - 1) !== n || keyAt(tx + x, ty + y + 1) !== n) continue;
      if (keyAt(tx + x - 1, ty + y - 1) === p && keyAt(tx + x + 1, ty + y + 1) === p && keyAt(tx + x - 1, ty + y + 1) === p && keyAt(tx + x + 1, ty + y - 1) === p) d++;
    }
    worst = Math.max(worst, d / 256);
  }
  return worst;
}

/** Scrub hazard yellow and forbidden magenta before quantising. */
function scrubBanned(img, fallbackHex) {
  const out = { ...img, data: img.data.slice() };
  const fb = hexToRgb(fallbackHex);
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] < 128) continue;
    const { h, s, v } = rgbToHsv(out.data[i], out.data[i + 1], out.data[i + 2]);
    if ((h >= 39 && h <= 63 && s > 0.58 && v > 0.68) || (h >= 280 && h <= 340 && s > 0.55 && v > 0.55)) out.data.set(fb, i);
  }
  return out;
}

/** Palette lock / magenta / hazard-yellow / sea / alpha audit. */
function audit(img, label, allowed, { allowSea = false, alphaOk = [0, 255] } = {}) {
  const colors = new Set();
  let opaqueN = 0;
  for (let p = 0; p < img.width * img.height; p++) {
    const o = p * 4, a = img.data[o + 3];
    if (!alphaOk.includes(a)) throw new Error(`${label}: alpha ${a}`);
    if (a !== 255) continue;
    opaqueN++;
    const hex = hexOf(img.data, o);
    if (!allowed.has(hex)) throw new Error(`${label}: off-palette ${hex}`);
    if (!allowSea && SEA_HEX.has(hex)) throw new Error(`${label}: sea colour ${hex} in a solid asset`);
    const { h, s, v } = rgbToHsv(img.data[o], img.data[o + 1], img.data[o + 2]);
    if (h >= 280 && h <= 340 && s > 0.55 && v > 0.55) throw new Error(`${label}: forbidden magenta ${hex}`);
    if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) throw new Error(`${label}: hazard yellow ${hex}`);
    colors.add(hex);
  }
  return { colors: colors.size, opaque: opaqueN };
}

function minCutPath(costAt, ov, len) {
  const E = Array.from({ length: len }, () => new Float64Array(ov));
  const Bk = Array.from({ length: len }, () => new Int8Array(ov));
  for (let x = 0; x < ov; x++) E[0][x] = costAt(x, 0);
  for (let y = 1; y < len; y++) for (let x = 0; x < ov; x++) {
    let best = Infinity, bd = 0;
    for (const d of [-1, 0, 1]) { const xx = x + d; if (xx >= 0 && xx < ov && E[y - 1][xx] < best) { best = E[y - 1][xx]; bd = d; } }
    E[y][x] = best + costAt(x, y);
    Bk[y][x] = bd;
  }
  const path = new Int16Array(len);
  let x = 0;
  for (let k = 1; k < ov; k++) if (E[len - 1][k] < E[len - 1][x]) x = k;
  for (let y = len - 1; y >= 0; y--) { path[y] = x; x += Bk[y][x]; }
  return path;
}

/** Strip a `trim` px frame, expand with offset copies through OKLab min-cut seams, then toroidally quilt to N x N. */
function quiltSeamless(rawImg, N = 64, trim = 2) {
  const src = trim > 0 ? crop(rawImg, trim, trim, rawImg.width - 2 * trim, rawImg.height - 2 * trim) : rawImg;
  const sw = src.width, sh = src.height;
  const pxAt = (im, x, y) => {
    const o = ((((y % im.height) + im.height) % im.height) * im.width + (((x % im.width) + im.width) % im.width)) * 4;
    return [im.data[o], im.data[o + 1], im.data[o + 2]];
  };
  const err = (a, b) => Math.sqrt(oklabDistSq(rgbToOklab(...a), rgbToOklab(...b), 1.3));
  const BIG = N + 12, OVE = 14;
  const startX = sw - OVE;
  const cutH = minCutPath((x, y) => err(pxAt(src, startX + x, y), pxAt(src, x, y + (sh >> 1))), OVE, sh);
  const wide = blank(BIG, sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < BIG; x++) {
    let c;
    if (x < startX) c = pxAt(src, x, y);
    else if (x < sw) c = x - startX < cutH[y] ? pxAt(src, x, y) : pxAt(src, x - startX, y + (sh >> 1));
    else c = pxAt(src, x - startX, y + (sh >> 1));
    wide.data.set([...c, 255], (y * BIG + x) * 4);
  }
  const startY = sh - OVE;
  const cutV = minCutPath((y, x) => err(pxAt(wide, x, startY + y), pxAt(wide, x + (BIG >> 1), y)), OVE, BIG);
  const big = blank(BIG, BIG);
  for (let y = 0; y < BIG; y++) for (let x = 0; x < BIG; x++) {
    let c;
    if (y < startY) c = pxAt(wide, x, y);
    else if (y < sh) c = y - startY < cutV[x] ? pxAt(wide, x, y) : pxAt(wide, x + (BIG >> 1), y - startY);
    else c = pxAt(wide, x + (BIG >> 1), y - startY);
    big.data.set([...c, 255], (y * BIG + x) * 4);
  }
  const OV = BIG - N;
  const tH = minCutPath((x, y) => err(pxAt(big, x + N, y), pxAt(big, x, y)), OV, BIG);
  const mid = blank(N, BIG);
  for (let y = 0; y < BIG; y++) for (let x = 0; x < N; x++) {
    const c = x < OV && x < tH[y] ? pxAt(big, x + N, y) : pxAt(big, x, y);
    mid.data.set([...c, 255], (y * N + x) * 4);
  }
  const tV = minCutPath((y, x) => err(pxAt(mid, x, y + N), pxAt(mid, x, y)), OV, N);
  const out = blank(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = y < OV && y < tV[x] ? pxAt(mid, x, y + N) : pxAt(mid, x, y);
    out.data.set([...c, 255], (y * N + x) * 4);
  }
  return out;
}

/** Rank remap of a locked image onto `to` (hex list dark -> light) by luminance order of `from` groups. */
function remapHex(img, map) {
  const out = { ...img, data: img.data.slice() };
  for (let p = 0; p < out.width * out.height; p++) {
    const o = p * 4;
    if (out.data[o + 3] !== 255) continue;
    const to = map[hexOf(out.data, o)];
    if (to) out.data.set(hexToRgb(to), o);
  }
  return out;
}

/** Seamless 64x64 patch cleanup: frame strip, toroidal quilt, OKLab lock, orphan + checkerboard removal (wrapped). */
/** Copy imgA's outer rim into imgB (band 0) and average the next ring, so A|B block edges never show a seam. */
function harmonizeMutualBorder(imgA, imgB, band = 2) {
  const { width: w, height: h } = imgB;
  const out = new Uint8Array(imgB.data);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.min(x, y, w - 1 - x, h - 1 - y);
      if (d >= band) continue;
      const o = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) out[o + k] = d === 0 ? imgA.data[o + k] : Math.round((imgA.data[o + k] + imgB.data[o + k]) / 2);
    }
  }
  return { width: w, height: h, data: out };
}

function cleanPatch(raw, palHex, { trim = 2, blendPx = 2, remap = null, lWeight = 1.15 } = {}) {
  let cur = scrubBanned(opaque(raw), palHex[Math.min(1, palHex.length - 1)]);
  cur = quiltSeamless(cur, 64, trim);
  const seamQuilt = measureSeamError(cur);
  if (seamQuilt.maxRatio > 1.15 && blendPx > 0) cur = repairTileSeams(cur, blendPx);
  cur = quantiseToPalette(cur, buildPaletteEntries(palHex), { lWeight, maxColors: 16 });
  if (remap) cur = remapHex(cur, remap);
  cur = removeOrphanPixels(cur, { wrap: true, passes: 2, removeStraySpecks: false });
  cur = breakCheckerboard(cur, { wrap: true });
  cur = removeOrphanPixels(cur, { wrap: true, passes: 1, removeStraySpecks: false });
  return { image: cur, seamQuilt, seamAfter: measureSeamError(cur), dither: worstDither16(cur) };
}

/** Opaque plate / stamp cleanup at its native size (optional 1 px trim and dark rim). */
function cleanPlate(raw, palHex, { trim = 0, darkRim = false } = {}) {
  let cur = scrubBanned(opaque(raw), palHex[1]);
  if (trim) cur = crop(cur, trim, trim, cur.width - 2 * trim, cur.height - 2 * trim);
  cur = quantiseToPalette(cur, buildPaletteEntries(palHex), { lWeight: 1.15, maxColors: 16 });
  cur = removeOrphanPixels(cur, { wrap: false, passes: 2, removeStraySpecks: false });
  cur = breakCheckerboard(cur);
  cur = removeOrphanPixels(cur, { wrap: false, passes: 1, removeStraySpecks: false });
  if (darkRim) {
    const k = hexToRgb(K);
    for (let x = 0; x < cur.width; x++) { cur.data.set([...k, 255], x * 4); cur.data.set([...k, 255], ((cur.height - 1) * cur.width + x) * 4); }
    for (let y = 0; y < cur.height; y++) { cur.data.set([...k, 255], y * cur.width * 4); cur.data.set([...k, 255], (y * cur.width + cur.width - 1) * 4); }
  }
  return { image: cur, dither: worstDither16(cur) };
}

/** Landmark cleanup: trim, palette lock (<= 15 colours), stray specks, selective NW-lit outline; no shadow yet. */
function cleanLandmark(raw, palHex, { maxColors = 15, selectiveOutline = true, minimal = false } = {}) {
  const img = trimAlpha(scrubBanned(raw, palHex[2]));
  if (minimal) {
    // the generation is already palette-exact with clean outlines: only lock the palette and harden alpha
    const q = quantiseToPalette(img, buildPaletteEntries(palHex), { lWeight: 1.15, maxColors });
    for (let i = 0; i < q.data.length; i += 4) {
      if (q.data[i + 3] < 128) q.data.fill(0, i, i + 4); else q.data[i + 3] = 255;
    }
    return trimAlpha(breakCheckerboard(q));
  }
  const res = cleanImage(img, {
    paletteEntries: buildPaletteEntries(palHex),
    autoUnscale: false,
    maxColors,
    lWeight: 1.15,
    orphanPasses: 2,
    removeStraySpecks: true,
    selectiveOutline,
    outlineHex: K,
    shadowThreshold: 0.08,
  });
  const out = res.image;
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] < 128) out.data.fill(0, i, i + 4); else out.data[i + 3] = 255;
  }
  return trimAlpha(breakCheckerboard(out));
}

// ── PixelLab jobs ──────────────────────────────────────────────────────────────────────────────────────────────────

const VIEW = 'pure orthographic 90-degree top-down view, 16-bit Toaplan / Raiden military arcade pixel art, crisp 1x pixels, no anti-aliasing, no dithering, top-left 45-degree key light';
const SEAMLESS = 'seamless tileable full-bleed edge-to-edge ground texture, calm low-contrast readable shooter background, bold flat pixel clusters, no outer frame, no border, no objects, no text';

function imageJob(cacheKey, stage, kind, description, w, h, palKey, seed, noBackground = false) {
  const colors = PALS[palKey];
  return {
    cacheKey, stage, kind, phase: 'a', endpoint: '/generate-image-v2', mode: 'async-image',
    makeBody: () => ({
      description,
      image_size: { width: w, height: h },
      no_background: noBackground,
      target_palette: { colors, max_colors: Math.min(16, colors.length) },
      seed,
    }),
  };
}

function wangJob(cacheKey, stage, lower, upper, transition, palKey, seed, refs = {}, opts = {}) {
  return {
    cacheKey, stage, kind: 'wang', phase: 'b', endpoint: '/create-tileset', mode: 'tileset',
    makeBody: () => ({
      lower_description: lower,
      upper_description: upper,
      transition_description: transition,
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: opts.transition_size ?? 0.25,
      roundness: opts.roundness ?? 0.9,
      boundary_amplitude: opts.boundary_amplitude ?? 0.22,
      boundary_seed: seed % 97,
      ...(refs.lower ? { lower_reference_image: apiImage(join(REFS_DIR, refs.lower)) } : {}),
      ...(refs.upper ? { upper_reference_image: apiImage(join(REFS_DIR, refs.upper)) } : {}),
      target_palette: { colors: PALS[palKey] },
      seed,
    }),
  };
}

const apiImage = (p) => ({ type: 'base64', base64: readFileSync(p).toString('base64'), format: 'png' });

export const JOBS = [
  // ── classic_s2 harbour aprons (2 seamless plates + 1 hardstand pad set-piece) ──
  imageJob('w3b_s2_apron', 'classic_s2', 'patch',
    `${VIEW}, weathered harbour airbase concrete apron: large square light-grey poured concrete slabs about 32 pixels wide with thin darker expansion joints, faint hairline cracks, a few soft darker grey water stains and tyre scuffs, ${SEAMLESS}`,
    64, 64, 's2_apron', 31101),
  imageJob('w3b_s2_quay', 'classic_s2', 'patch',
    `${VIEW}, old harbour quay deck of rough cast concrete: rows of rectangular cement paving blocks laid in a running bond, worn darker joints, patched repairs and faint salt bloom, calm grey surface, ${SEAMLESS}`,
    64, 64, 's2_apron', 31102),
  imageJob('w3b_s2_pad', 'classic_s2', 'plate',
    `${VIEW}, square military harbour cargo hardstand pad seen from directly above filling the whole 64x64 frame: heavy reinforced concrete slab with a recessed darker square loading bay, rows of small round steel tie-down rings, faded painted pale bay corner marks, bolted steel edge strips and rust-brown stains, low contrast greys, no text, no letters, no yellow`,
    64, 64, 's2_pad', 31103),

  // ── classic_s6 calm desert sand (2 seamless patches) + 4 desert-canyon landmarks ──
  imageJob('w3b_s6_sand_0', 'classic_s6', 'patch',
    `${VIEW}, calm warm golden desert sand flat with long gentle wind ripples running diagonally, soft broad lit crests and slightly darker ochre troughs, very low contrast, ${SEAMLESS}`,
    64, 64, 's6_sand_gen', 31201),
  imageJob('w3b_s6_sand_1', 'classic_s6', 'patch',
    `${VIEW}, calm sun-baked golden desert sand with broad soft wind-swept drifts and sparse tiny darker pebbles, gentle curved ripple bands, very low contrast, ${SEAMLESS}`,
    64, 64, 's6_sand_gen', 31202),
  imageJob('w3b_s6_lm_rock_arch', 'classic_s6', 'landmark',
    `${VIEW}, single natural red-sandstone rock arch in a desert canyon seen from straight above: a curved eroded rock bridge spanning a shadowed sandy gap between two chunky layered rock pillars, warm ochre sunlit tops, dark rust-brown undercut sides, crisp dark outline, isolated on transparent background`,
    52, 44, 's6_rock', 31211, true),
  imageJob('w3b_s6_lm_temple_ruin', 'classic_s6', 'landmark',
    `${VIEW}, single ruined ancient desert temple seen from straight above: square sandstone platform with broken column stumps in two rows, fallen pillar drums, cracked pale paving and a drift of sand spilling over one corner, warm ochre and cream stone, crisp dark outline, isolated on transparent background`,
    48, 48, 's6_ruin', 31212, true),
  imageJob('w3b_s6_lm_palm_grove', 'classic_s6', 'landmark',
    `${VIEW}, single small desert date-palm grove seen from straight above: four star-shaped green palm crowns with dark green fronds over a round sandy hollow with a tiny teal water hole and a few brown rocks, crisp dark outline, isolated on transparent background`,
    48, 48, 's6_palms', 31213, true),
  imageJob('w3b_s6_lm_hoodoos', 'classic_s6', 'landmark',
    `${VIEW}, single cluster of five eroded desert sandstone hoodoo pillars seen from straight above: round flat-topped rock columns of different sizes with layered ochre and rust-brown rings, sunlit cream caps, deep shadowed cracks between them, crisp dark outline, isolated on transparent background`,
    48, 48, 's6_rock', 31214, true),
  // reroll: the 52x44 arches filled the canvas and were cut by the frame; a roomier canvas with an explicit margin
  imageJob('w3b_s6_lm_rock_arch_r1', 'classic_s6', 'landmark',
    `${VIEW}, single small natural red-sandstone rock arch seen from straight above, compact and fully contained in the middle of the frame with a clear empty transparent margin on every side: a short curved eroded rock bridge between two chunky rounded layered rock pillars, shadowed sandy gap under the bridge, warm ochre sunlit tops, dark rust-brown undercut sides, crisp dark outline, isolated on transparent background`,
    64, 56, 's6_rock', 31215, true),

  // ── core_s9 Iron Bastion: 3 seamless plates + 2 last_redoubt arena plates ──
  imageJob('w3b_s9_plate_0', 'core_s9', 'patch',
    `${VIEW}, heavy fortress armour deck of dark blue gunmetal steel plates: large square riveted plates with bevelled edges, recessed dark seams, small bolt rows and faint battle scuffs, cool moonlit steel, ${SEAMLESS}`,
    64, 64, 's9_plate', 31301),
  imageJob('w3b_s9_plate_1', 'core_s9', 'patch',
    `${VIEW}, battle-scarred fortress plaza paving of dark blue-grey reinforced concrete slabs and welded steel repair plates, staggered rectangular slabs with dark joints, small chips and scorch marks, cool tones, ${SEAMLESS}`,
    64, 64, 's9_plate', 31302),
  imageJob('w3b_s9_rampart', 'core_s9', 'patch',
    `${VIEW}, top of an old fortress rampart wall built of large dressed dark slate-blue stone blocks in running courses, chipped block edges, dark mortar joints, faint moss-free weathering, cool moonlit tones, ${SEAMLESS}`,
    64, 64, 's9_stone', 31303),
  imageJob('w3b_s9_redoubt_seal', 'core_s9', 'plate',
    `${VIEW}, square armoured floor plate filling the frame with a large round bolted blast hatch in the centre: thick dark gunmetal ring of bolts, four radial locking bars meeting at a hub, rust-copper clamp blocks at the corners, a thin dark teal coolant slot, dark calm tones`,
    40, 40, 's9_arena', 31311),
  imageJob('w3b_s9_redoubt_grate', 'core_s9', 'plate',
    `${VIEW}, tall rectangular armoured floor grate filling the frame: heavy dark gunmetal frame, parallel steel grating bars over a deep black pit, a copper power conduit running down one side with small clamp brackets, bolted corner plates, dark calm tones`,
    40, 64, 's9_arena', 31312),

  // ── core_s10 Crimson Sovereign: 3 seamless hull / reactor-trench plates ──
  imageJob('w3b_s10_trench', 'core_s10', 'patch',
    `${VIEW}, reactor trench floor of blackened obsidian steel deck plates with thin dark crimson seams, recessed bolt lines, small square vent grilles and faint heat scorch, very dark calm tones, ${SEAMLESS}`,
    64, 64, 's10_trench', 31401),
  imageJob('w3b_s10_bulkhead', 'core_s10', 'patch',
    `${VIEW}, armoured flagship bulkhead deck of riveted deep crimson and black steel hull plates in staggered rows, dark recessed seams, small dull gold rivet heads, worn edges, dark calm tones, ${SEAMLESS}`,
    64, 64, 's10_bulkhead', 31402),
  imageJob('w3b_s10_hull', 'core_s10', 'patch',
    `${VIEW}, blackened battleship hull deck of large dark slate steel armour plates, long welded seams, bevelled plate edges catching faint light, small rivet rows, very low contrast, ${SEAMLESS}`,
    64, 64, 's10_hull', 31403),

  // ── core_s8 Tempest Trench: 2 seamless wet deck plates ──
  imageJob('w3b_s8_deck', 'core_s8', 'patch',
    `${VIEW}, rain-soaked offshore rig steel deck of dark blue-grey riveted plates with anti-slip diamond tread, long welded seams, small drain slots and wet dark sheen, cool stormy tones, ${SEAMLESS}`,
    64, 64, 's8_deck', 31501),
  imageJob('w3b_s8_slab', 'core_s8', 'patch',
    `${VIEW}, storm-lashed breakwater revetment of weathered warm-grey concrete slabs, rectangular slabs with dark wet joints, chipped corners and darker damp patches, ${SEAMLESS}`,
    64, 64, 's8_slab', 31502),

  // ── Phase b: Pro 16x16 Wang sets (references cut from the curated phase-a patches / committed base tiles) ──
  wangJob('w3b_wang_s2_sand_grass', 'classic_s2',
    'top-down 16-bit arcade pixel art calm pale golden beach sand with faint wind ripples, flat colour masses',
    'top-down 16-bit arcade pixel art lush green swamp meadow grass with short tufts, flat colour masses',
    'organic wavy shoreline where green meadow grass tufts overhang pale beach sand, darker green tuft rim along the grass edge, no dithering',
    's2_sand_grass', 32101, { lower: 's2_sand.png', upper: 's2_grass.png' }, { roundness: 1.0, boundary_amplitude: 0.24 }),
  wangJob('w3b_wang_s2_grass_forest', 'classic_s2',
    'top-down 16-bit arcade pixel art lush green swamp meadow grass with short tufts, flat colour masses',
    'top-down 16-bit arcade pixel art dense dark green swamp forest canopy of round clumped tree crowns with lit tops and deep shadow gaps',
    'lobed forest edge of round tree crowns overhanging the meadow, sunlit crown tops on the upper-left, dark shadow cast onto the grass at the lower-right, no dithering',
    's2_grass_forest', 32102, { lower: 's2_grass.png', upper: 's2_forest.png' }, { roundness: 1.1, boundary_amplitude: 0.26 }),
  wangJob('w3b_wang_s9_plate_ballast', 'core_s9',
    'top-down 16-bit arcade pixel art dark blue gunmetal armour deck plates with thin dark seams, flat colour masses',
    'top-down 16-bit arcade pixel art heap of crushed dark charcoal and mauve-grey slag ballast rubble and broken stones, chunky clusters',
    'shattered blast hole where the steel deck plates are torn away into a bed of charcoal rubble, jagged dark broken plate edge with a lit top-left lip, no dithering',
    's9_wang', 32301, { lower: 's9_plate.png', upper: 's9_ballast.png' }, { roundness: 0.75, boundary_amplitude: 0.26 }),
  wangJob('w3b_wang_s8_slab_wet', 'core_s8',
    'top-down 16-bit arcade pixel art weathered warm-grey concrete breakwater slabs with dark joints, flat colour masses',
    'top-down 16-bit arcade pixel art dark rain puddle of standing water and oily teal sheen on a steel deck, smooth dark flat masses',
    'irregular rain puddle edge spreading over the concrete, thin darker damp rim around the puddle, no dithering',
    's8_wang', 32201, { lower: 's8_slab.png', upper: 's8_wet.png' }, { roundness: 1.1, boundary_amplitude: 0.22 }),
];

// ── Curation (filled after visually inspecting the contact sheets) ────────────────────────────────────────────────

const D = D6s;
const S6_SAND_STEP = { [D[2]]: D[3], [D[3]]: D[3], [D[4]]: D[3], [D[5]]: D[4], [D[6]]: D[5] };
export const CURATION = {
  patches: {
    // out (relative to assets/tiles/sources), cache file, palette, optional remap (hex -> hex)
    s2_apron: { file: 'w3b_s2_apron/raw_12.png', pal: 's2_apron', out: 'pl_classic_s2_apron_0.png' },
    s2_quay: { file: 'w3b_s2_quay/raw_0.png', pal: 's2_apron', out: 'pl_classic_s2_apron_1.png' },
    // sand: one tone step darker (D5 body -> D4, ripple marks D4 -> D3) so the body matches the kit's D4 sand
    // (sand_v0, dune stamps and the sand<->hardpan/reg/wadi/grass Wang sets were all keyed to a D4 body)
    s6_sand_0: { file: 'w3b_s6_sand_0/raw_9.png', pal: 's6_sand_gen', out: 'pl_classic_s6_sand_0.png', remap: S6_SAND_STEP },
    s6_sand_1: { file: 'w3b_s6_sand_0/raw_14.png', pal: 's6_sand_gen', out: 'pl_classic_s6_sand_1.png', remap: S6_SAND_STEP, harmonizeWith: 'pl_classic_s6_sand_0.png' },
    s9_plate_0: { file: 'w3b_s9_plate_0/raw_0.png', pal: 's9_plate', out: 'pl_core_s9_plate_0.png' },
    s9_plate_1: { file: 'w3b_s9_plate_1/raw_7.png', pal: 's9_plate', out: 'pl_core_s9_plate_1.png' },
    s9_rampart: { file: 'w3b_s9_rampart/raw_11.png', pal: 's9_stone', out: 'pl_core_s9_rampart.png' },
    s10_trench: { file: 'w3b_s10_trench/raw_11.png', pal: 's10_trench', out: 'pl_core_s10_trench.png' },
    s10_bulkhead: { file: 'w3b_s10_bulkhead/raw_6.png', pal: 's10_bulkhead', out: 'pl_core_s10_bulkhead.png' },
    s10_hull: { file: 'w3b_s10_hull/raw_13.png', pal: 's10_hull', out: 'pl_core_s10_hull.png' },
    s8_deck: { file: 'w3b_s8_deck/raw_6.png', pal: 's8_deck', out: 'pl_core_s8_deck.png' },
    s8_slab: { file: 'w3b_s8_slab/raw_14.png', pal: 's8_slab', out: 'pl_core_s8_slab.png' },
  },
  plates: {
    s2_pad: { file: 'w3b_s2_pad/raw_2.png', pal: 's2_pad', out: 'pl_classic_s2_pad.png', trim: 0, darkRim: false },
    s9_seal: { file: 'w3b_s9_redoubt_seal/raw_1.png', pal: 's9_arena', out: 'pl_core_s9_redoubt_seal.png', trim: 1, darkRim: true },
    s9_grate: { file: 'w3b_s9_redoubt_grate/raw_5.png', pal: 's9_arena', out: 'pl_core_s9_redoubt_grate.png', trim: 1, darkRim: true },
  },
  wang: {
    s2_sand_grass: { key: 'w3b_wang_s2_sand_grass', pal: 's2_sand_grass', out: 'pl_classic_s2_wang_sand_grass.png' },
    s2_grass_forest: { key: 'w3b_wang_s2_grass_forest', pal: 's2_grass_forest', out: 'pl_classic_s2_wang_grass_forest.png' },
    s9_plate_ballast: { key: 'w3b_wang_s9_plate_ballast', pal: 's9_wang', out: 'pl_core_s9_wang_plate_ballast.png' },
    s8_slab_wet: { key: 'w3b_wang_s8_slab_wet', pal: 's8_wang_lock', out: 'pl_core_s8_wang_slab_wet.png' },
  },
  /** New classic_s6 landmarks: sprite id -> raw pick, palette, unified 45-degree SE shadow tier. */
  landmarks: {
    v8p_lm_s6_rock_arch: { file: 'w3b_s6_lm_rock_arch_r1/raw_0.png', pal: 's6_rock', tier: 'medTall' },
    // the generator's pale walkway stone (walls ramp, not landmark-legal) becomes light sandstone, keeping the floor tiling
    v8p_lm_s6_temple_ruin: { file: 'w3b_s6_lm_temple_ruin/raw_7.png', pal: 's6_ruin', tier: 'medium', remap: { '#ddd0ae': ST6.sandstone[2] }, minimal: true },
    v8p_lm_s6_palm_grove: { file: 'w3b_s6_lm_palm_grove/raw_9.png', pal: 's6_palms', tier: 'medTall' },
    v8p_lm_s6_hoodoos: { file: 'w3b_s6_lm_hoodoos/raw_0.png', pal: 's6_rock', tier: 'tall' },
  },
};
export const NEW_S6_LANDMARKS = Object.keys(CURATION.landmarks);
for (const id of NEW_S6_LANDMARKS) if (/hangar|bunker|depot|battery/.test(id)) throw new Error(`forbidden landmark id ${id}`);

// ── Budget ledger & safe sequential runner ────────────────────────────────────────────────────────────────────────

const ledgerPath = () => join(RAW_DIR, 'usage-ledger.jsonl');
export function laneSpent() {
  if (!existsSync(ledgerPath())) return { total: 0, byEndpoint: {} };
  let total = 0;
  const byEndpoint = {};
  for (const line of readFileSync(ledgerPath(), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') throw new Error(`ABORT: non-generation usage on ${e.cacheKey}: ${JSON.stringify(e.usage)}`);
    const g = Number(e.usage.generations ?? 0);
    total += g;
    byEndpoint[e.endpoint] = (byEndpoint[e.endpoint] ?? 0) + g;
  }
  return { total, byEndpoint };
}
const record = (cacheKey, endpoint, usage) => {
  if (!usage) return;
  mkdirSync(RAW_DIR, { recursive: true });
  appendFileSync(ledgerPath(), `${JSON.stringify({ ts: new Date().toISOString(), cacheKey, endpoint, usage })}\n`);
  if (usage.type !== 'generations') throw new Error(`ABORT: usage type ${usage.type} on ${cacheKey}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The shared client (unchanged on disk) with its internal apiFetch / pollBackgroundJob re-exported in memory. */
async function loadApi() {
  const { registerHooks } = await import('node:module');
  const target = new URL('./pixellab.mjs', import.meta.url).href;
  registerHooks({
    load(url, context, nextLoad) {
      const r = nextLoad(url, context);
      if (url !== target) return r;
      return { ...r, source: `${String(r.source)}\nexport { apiFetch as __w3bApiFetch, pollBackgroundJob as __w3bPoll };\n` };
    },
  });
  const api = await import('./pixellab.mjs');
  if (!api.__w3bApiFetch || !api.__w3bPoll) throw new Error('ABORT: could not expose the PixelLab client internals');
  return api;
}

async function saveImages(dir, images) {
  const files = [];
  for (let i = 0; i < images.length; i++) {
    const item = images[i];
    const p = join(dir, `raw_${i}.png`);
    const b64 = typeof item === 'string' ? (item.startsWith('http') ? null : item) : item?.base64;
    const url = typeof item === 'string' ? (item.startsWith('http') ? item : null) : item?.url;
    if (b64) writeFileSync(p, Buffer.from(b64.includes(',') ? b64.split(',').pop() : b64, 'base64'));
    else if (url) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`download failed (${res.status}) for ${p}`);
      writeFileSync(p, Buffer.from(await res.arrayBuffer()));
    } else continue;
    files.push(p);
  }
  return files;
}

/** Finish a POSTed job by id (GET only): long poll, ledger its usage, save outputs + meta. */
async function finishJob(api, j, ids) {
  const dir = join(RAW_DIR, j.cacheKey);
  console.log(`    polling ${ids.jobId} for ${j.cacheKey}`);
  const job = await api.__w3bPoll(ids.jobId, { intervalMs: 5000, timeoutMs: 25 * 60 * 1000 });
  const usage = job.usage ? [job.usage] : [];
  for (const u of usage) record(j.cacheKey, `${j.endpoint}:job`, u);
  let meta;
  if (j.mode === 'tileset') {
    const result = await api.__w3bApiFetch(`/tilesets/${ids.tilesetId}`, { method: 'GET' });
    const tiles = result.tileset?.tiles ?? [];
    const tilesMeta = [];
    const files = [];
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const p = join(dir, `tile_${String(i).padStart(2, '0')}.png`);
      if (t.image?.base64) { writeFileSync(p, Buffer.from(t.image.base64.split(',').pop(), 'base64')); files.push(p); }
      tilesMeta.push({ index: i, corners: t.corners ?? null, file: p });
    }
    meta = { cacheKey: j.cacheKey, endpoint: j.endpoint, mode: j.mode, createdAt: new Date().toISOString(), usage, files, jobId: ids.jobId, tileset_id: ids.tilesetId, tiles: tilesMeta };
  } else {
    const lr = job.last_response ?? {};
    const images = Array.isArray(lr.images) ? lr.images : lr.image ? [lr.image] : null;
    if (!images) throw new Error(`ABORT: unexpected job response keys on ${j.cacheKey}: ${Object.keys(lr).join(',')}`);
    const files = await saveImages(dir, images);
    meta = { cacheKey: j.cacheKey, endpoint: j.endpoint, mode: j.mode, createdAt: new Date().toISOString(), usage, files, jobId: ids.jobId };
  }
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  return meta;
}

async function runJob(api, j) {
  const dir = join(RAW_DIR, j.cacheKey);
  const metaPath = join(dir, 'meta.json');
  const jobPath = join(dir, 'job.json');
  if (existsSync(metaPath)) { console.log(`  [cache] ${j.cacheKey}`); return JSON.parse(readFileSync(metaPath, 'utf8')); }
  if (existsSync(jobPath)) {
    console.log(`  [resume] ${j.cacheKey}`);
    return finishJob(api, j, JSON.parse(readFileSync(jobPath, 'utf8')));
  }
  for (let attempt = 0; attempt <= 4; attempt++) {
    const { total: spent } = laneSpent();
    if (spent + EST_COST > LANE_CAP) throw new Error(`ABORT: lane cap (${spent} + ${EST_COST} > ${LANE_CAP}) before ${j.cacheKey}`);
    const bal = await api.getBalance();
    const left = Number(bal.subscription?.generations ?? 0);
    const usd = Number(bal.credits?.usd);
    if (!(left >= EST_COST + MIN_LEFT)) throw new Error(`ABORT: subscription ${left} < ${EST_COST} + ${MIN_LEFT} before ${j.cacheKey}`);
    if (usd !== USD_LOCK) throw new Error(`ABORT: USD credit is ${usd}, expected ${USD_LOCK}`);
    console.log(`  [gen] ${j.cacheKey} (${j.endpoint}) | lane ${spent}/${LANE_CAP} | sub ${left.toFixed(1)} | usd ${usd}`);
    try {
      const body = j.makeBody();
      mkdirSync(dir, { recursive: true });
      const forDisk = JSON.parse(JSON.stringify(body));
      for (const k of ['lower_reference_image', 'upper_reference_image']) if (forDisk[k]) forDisk[k] = { ...forDisk[k], base64: `<${forDisk[k].base64.length} chars>` };
      writeFileSync(join(dir, 'request.json'), JSON.stringify({ endpoint: j.endpoint, body: forDisk }, null, 2));
      const initial = await api.__w3bApiFetch(j.endpoint, { method: 'POST', body });
      record(j.cacheKey, j.endpoint, initial?.usage);
      if (!initial?.background_job_id) throw new Error(`ABORT: no background_job_id for ${j.cacheKey}`);
      const ids = { jobId: initial.background_job_id, tilesetId: initial.tileset_id ?? null, postedAt: new Date().toISOString() };
      writeFileSync(jobPath, JSON.stringify(ids, null, 2));
      const meta = await finishJob(api, j, ids);
      console.log(`    -> ${meta.files.length} outputs, usage ${JSON.stringify(meta.usage)} | lane ${laneSpent().total}/${LANE_CAP}`);
      return meta;
    } catch (err) {
      if (existsSync(jobPath)) throw err; // posted: never re-POST, resume by id on the next run
      const status = err?.status ?? 0;
      const retryable = status === 429 || (status >= 500 && status < 600);
      if (retryable && attempt < 4) {
        const ms = 4000 * 2 ** attempt;
        console.log(`    -> HTTP ${status}, retry ${attempt + 1}/4 in ${ms} ms`);
        await sleep(ms);
        continue;
      }
      throw err;
    }
  }
  return null;
}

// ── Wang references (phase b) ──────────────────────────────────────────────────────────────────────────────────────

function writeRefs() {
  mkdirSync(REFS_DIR, { recursive: true });
  const cut = (rel, x = 0, y = 0) => crop(readPng(join(REPO_ROOT, rel)), x, y, 16, 16);
  // classic_s2: the committed nb3 reef base tiles as the stage renders them (tileset sheet, tile ids by name)
  const ts = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/tiles/classic_s2/tileset.json'), 'utf8'));
  const sheet = readPng(join(REPO_ROOT, 'assets/tiles/classic_s2/tileset.png'));
  const byName = (n) => { const id = ts.names.indexOf(n); if (id < 0) throw new Error(`no tile ${n}`); return crop(sheet, (id % ts.sheetCols) * 16, Math.floor(id / ts.sheetCols) * 16, 16, 16); };
  writePng(join(REFS_DIR, 's2_sand.png'), byName('sand_m4'));
  writePng(join(REFS_DIR, 's2_grass.png'), byName('grass_m4'));
  writePng(join(REFS_DIR, 's2_forest.png'), byName('forest_m4'));
  // core: curated phase-a patches (plate, slab) + a hand-keyed ballast / wet-puddle swatch in the lane palette
  writePng(join(REFS_DIR, 's9_plate.png'), cut(W3B.s9.plate[0], 8, 8));
  writePng(join(REFS_DIR, 's8_slab.png'), cut(W3B.s8.slab, 8, 8));
  const swatch = (hexes, salt) => {
    const im = blank(16, 16);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const n = Math.floor(((Math.sin((x >> 1) * 12.9898 + (y >> 1) * 78.233 + salt) * 43758.5453) % 1 + 1) % 1 * hexes.length);
      im.data.set([...hexToRgb(hexes[n]), 255], (y * 16 + x) * 4);
    }
    return im;
  };
  writePng(join(REFS_DIR, 's9_ballast.png'), swatch([K, M9[10], M9[11], M9[11], M9[12], M9[13], M9[14]], 3.1));
  writePng(join(REFS_DIR, 's8_wet.png'), swatch([M8[0], M8[0], M8[1], M8[1], M8[2], R8[11], R8[12]], 5.7));
}

// ── Contact sheets ─────────────────────────────────────────────────────────────────────────────────────────────────

const maskOf = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);

function writeSheets() {
  mkdirSync(SHEETS_DIR, { recursive: true });
  for (const j of JOBS) {
    const dir = join(RAW_DIR, j.cacheKey);
    if (!existsSync(join(dir, 'meta.json'))) continue;
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
    if (j.kind === 'wang') {
      const k = 6;
      const sheet = blank(16 * 16 * k + 24, 16 * k * 3 + 60, [22, 22, 30, 255]);
      text(sheet, j.cacheKey, 8, 6);
      for (const t of meta.tiles) {
        const im = readPng(t.file);
        const m = maskOf(t.corners);
        blit(sheet, scaleNearest(im, k), 12 + m * 16 * k, 24);
        text(sheet, String(m), 14 + m * 16 * k, 26 + 16 * k, [255, 255, 160]);
      }
      // 4x4 preview assembled from a random corner lattice (shows how the set tiles)
      const tilesByMask = new Map(meta.tiles.map((t) => [maskOf(t.corners), readPng(t.file)]));
      const N = 10;
      const vert = (i, jj) => ((Math.sin(i * 12.9898 + jj * 78.233) * 43758.5453) % 1 + 1) % 1 > 0.55;
      const prev = blank(N * 16, N * 16);
      for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) {
        const m = (vert(tx, ty) ? 1 : 0) | (vert(tx + 1, ty) ? 2 : 0) | (vert(tx, ty + 1) ? 4 : 0) | (vert(tx + 1, ty + 1) ? 8 : 0);
        const im = tilesByMask.get(m);
        if (im) blit(prev, im, tx * 16, ty * 16);
      }
      writePng(join(SHEETS_DIR, `${j.cacheKey}.png`), sheet);
      writePng(join(SHEETS_DIR, `${j.cacheKey}_lattice_4x.png`), scaleNearest(prev, 4));
      continue;
    }
    const files = (meta.files ?? []).filter((f) => existsSync(f));
    if (!files.length) continue;
    const imgs = files.map((f) => readPng(f));
    const w0 = Math.max(...imgs.map((i) => i.width)), h0 = Math.max(...imgs.map((i) => i.height));
    const k = w0 <= 48 ? 4 : 3;
    const cols = Math.min(8, imgs.length);
    const cw = w0 * k + 12, ch = h0 * k + 26;
    const sheet = blank(cols * cw + 12, Math.ceil(imgs.length / cols) * ch + 30, [22, 22, 30, 255]);
    text(sheet, `${j.cacheKey} ${w0}x${h0}`, 8, 6);
    imgs.forEach((im, n) => {
      const x = 12 + (n % cols) * cw, y = 28 + Math.floor(n / cols) * ch;
      text(sheet, String(n), x, y, [255, 255, 160]);
      blit(sheet, scaleNearest(im, k), x, y + 12, { checker: j.kind === 'landmark' });
    });
    writePng(join(SHEETS_DIR, `${j.cacheKey}.png`), sheet);
    if (j.kind === 'patch') {
      // quilted 2x2 tiling of every candidate (seam check before picking)
      const t2 = blank(cols * 140 + 12, Math.ceil(imgs.length / cols) * 148 + 30, [22, 22, 30, 255]);
      text(t2, `${j.cacheKey} quilted 2x2`, 8, 6);
      imgs.forEach((im, n) => {
        const q = quiltSeamless(opaque(im), 64, 2);
        const x = 12 + (n % cols) * 140, y = 28 + Math.floor(n / cols) * 148;
        text(t2, String(n), x, y, [255, 255, 160]);
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) blit(t2, q, x + a * 64, y + 12 + b * 64);
      });
      writePng(join(SHEETS_DIR, `${j.cacheKey}_quilt_2x.png`), scaleNearest(t2, 2));
    }
  }
  console.log(`sheets -> ${SHEETS_DIR}`);
}

// ── --curate: raw cache -> committed 1x sources ───────────────────────────────────────────────────────────────────

function runCurate(only) {
  const want = (k) => !only || only.has(k);
  for (const [name, s] of Object.entries(CURATION.patches)) {
    if (!want(name)) continue;
    const raw = readPng(join(RAW_DIR, s.file));
    const palHex = PALS[s.pal];
    const res = cleanPatch(raw, palHex, { trim: s.trim ?? 2, blendPx: s.blendPx ?? 2, remap: s.remap ?? null });
    const allowed = new Set(s.remap ? uniq(palHex.map((h) => s.remap[h] ?? h)) : palHex);
    if (s.harmonizeWith) {
      // 4x4-tile macro blocks alternate between the two sand patches: copy the partner's 1 px rim and blend the
      // next ring so every block edge reads as the partner's own seamless wrap.
      let hb = harmonizeMutualBorder(readPng(join(SOURCES, s.harmonizeWith)), res.image, 2);
      hb = quantiseToPalette(hb, buildPaletteEntries([...allowed]), { lWeight: 1.15, maxColors: 16 });
      hb = removeOrphanPixels(hb, { wrap: true, passes: 1, removeStraySpecks: false });
      res.image = breakCheckerboard(hb, { wrap: true });
      res.dither = worstDither16(res.image);
      res.seamAfter = measureSeamError(res.image);
    }
    const a = audit(res.image, s.out, allowed);
    writePng(join(SOURCES, s.out), res.image);
    console.log(`patch ${s.out}: colours=${a.colors} seam ${res.seamQuilt.maxRatio}->${res.seamAfter.maxRatio} dither=${(res.dither * 100).toFixed(1)}%`);
  }
  for (const [name, s] of Object.entries(CURATION.plates)) {
    if (!want(name)) continue;
    const res = cleanPlate(readPng(join(RAW_DIR, s.file)), PALS[s.pal], s);
    const a = audit(res.image, s.out, new Set(PALS[s.pal]));
    writePng(join(SOURCES, s.out), res.image);
    console.log(`plate ${s.out}: ${res.image.width}x${res.image.height} colours=${a.colors} dither=${(res.dither * 100).toFixed(1)}%`);
  }
  for (const [name, s] of Object.entries(CURATION.wang)) {
    if (!want(name)) continue;
    const meta = JSON.parse(readFileSync(join(RAW_DIR, s.key, 'meta.json'), 'utf8'));
    const strip = blank(256, 16, [0, 0, 0, 255]);
    let worst = 0;
    for (const t of meta.tiles) {
      const m = maskOf(t.corners);
      let im = scrubBanned(opaque(readPng(t.file)), PALS[s.pal][1]);
      im = quantiseToPalette(im, buildPaletteEntries(PALS[s.pal]), { lWeight: 1.15, maxColors: 16 });
      im = removeOrphanPixels(im, { wrap: false, passes: 1, removeStraySpecks: false });
      im = breakCheckerboard(im);
      worst = Math.max(worst, worstDither16(im));
      blit(strip, im, m * 16, 0);
    }
    const a = audit(strip, s.out, new Set(PALS[s.pal]));
    writePng(join(SOURCES, s.out), strip);
    console.log(`wang ${s.out}: colours=${a.colors} worstDither=${(worst * 100).toFixed(1)}%`);
  }
  mkdirSync(LM_SRC, { recursive: true });
  for (const [id, s] of Object.entries(CURATION.landmarks)) {
    if (!want(id)) continue;
    const raw = readPng(join(RAW_DIR, s.file));
    const body = cleanLandmark(s.remap ? remapHex(raw, s.remap) : raw, PALS[s.pal], { selectiveOutline: s.selectiveOutline ?? true, minimal: s.minimal ?? false });
    const a = audit(body, id, S6_LM_ALLOWED);
    writePng(join(LM_SRC, `${id.replace('v8p_lm_s6_', '')}.png`), body);
    console.log(`landmark ${id}: body ${body.width}x${body.height} colours=${a.colors} opaque=${a.opaque}`);
  }
}

// ── --build / --check: committed sources -> validated + classic_s6-landmarks pack ───────────────────────────────────

function validateSources() {
  const rows = [];
  const patchSpecs = Object.values(CURATION.patches);
  for (const s of patchSpecs) {
    const img = readPng(join(SOURCES, s.out));
    if (img.width !== 64 || img.height !== 64) throw new Error(`${s.out}: expected 64x64, got ${img.width}x${img.height}`);
    const allowed = new Set(s.remap ? uniq(PALS[s.pal].map((h) => s.remap[h] ?? h)) : PALS[s.pal]);
    const a = audit(img, s.out, allowed, { alphaOk: [255] });
    const d = worstDither16(img);
    if (d > 0.1) throw new Error(`${s.out}: dither ${(d * 100).toFixed(1)}% > 10%`);
    rows.push({ file: s.out, size: '64x64', colors: a.colors, dither: d, seam: measureSeamError(img).maxRatio });
  }
  for (const s of Object.values(CURATION.plates)) {
    const img = readPng(join(SOURCES, s.out));
    const a = audit(img, s.out, new Set(PALS[s.pal]), { alphaOk: [255] });
    const d = worstDither16(img);
    if (d > 0.1) throw new Error(`${s.out}: dither ${(d * 100).toFixed(1)}% > 10%`);
    rows.push({ file: s.out, size: `${img.width}x${img.height}`, colors: a.colors, dither: d });
  }
  for (const s of Object.values(CURATION.wang)) {
    const img = readPng(join(SOURCES, s.out));
    if (img.width !== 256 || img.height !== 16) throw new Error(`${s.out}: expected 256x16`);
    const a = audit(img, s.out, new Set(PALS[s.pal]), { alphaOk: [255] });
    const d = worstDither16(img);
    if (d > 0.1) throw new Error(`${s.out}: dither ${(d * 100).toFixed(1)}% > 10%`);
    rows.push({ file: s.out, size: '256x16', colors: a.colors, dither: d });
  }
  return rows;
}

/** The pack: every committed non-W3B sprite copied verbatim (manifest order), then the 4 W3B set-pieces. */
export function buildLandmarkPack() {
  const man = JSON.parse(readFileSync(join(LM_DIR, 'manifest.json'), 'utf8'));
  const sheet0 = readPng(join(LM_DIR, man.image));
  const kept = man.sprites.filter((s) => !NEW_S6_LANDMARKS.includes(s.id));
  const items = kept.map((s) => ({ s, img: crop(sheet0, s.x, s.y, s.w, s.h) }));
  for (const [id, spec] of Object.entries(CURATION.landmarks)) {
    const body = readPng(join(LM_SRC, `${id.replace('v8p_lm_s6_', '')}.png`));
    for (let i = 3; i < body.data.length; i += 4) if (body.data[i] !== 0 && body.data[i] !== 255) throw new Error(`${id}: pl_source must be binary alpha`);
    const img = recastSilhouetteShadow(body, LANDMARK_SHADOW_TIERS[spec.tier]);
    const type = id.replace('v8p_lm_s6_', '');
    items.push({
      s: {
        id, anchorX: 0, anchorY: 0, layer: 'L0_Terrain', pixelScale: 1, silhouette: false,
        tags: ['landmark', 'decorative', 'classic_s6', type],
        rawSource: `pixellab:${spec.file} -> pl_sources/${type}.png (tools/artgen/pixellab_w3b_terrain_polish.mjs)`,
      },
      img,
    });
  }
  const PAD = 2;
  let x = PAD, y = PAD, rowH = 0, Wd = 0;
  const at = items.map((it) => {
    if (x + it.img.width + PAD > 256) { x = PAD; y += rowH + PAD; rowH = 0; }
    const p = { x, y };
    x += it.img.width + PAD; rowH = Math.max(rowH, it.img.height); Wd = Math.max(Wd, x);
    return p;
  });
  const sheet = blank(Wd, y + rowH + PAD);
  items.forEach((it, k) => { for (let yy = 0; yy < it.img.height; yy++) sheet.data.set(it.img.data.subarray(yy * it.img.width * 4, (yy + 1) * it.img.width * 4), ((at[k].y + yy) * sheet.width + at[k].x) * 4); });
  const sprites = items.map((it, k) => {
    const colors = new Set();
    for (let p = 0; p < it.img.width * it.img.height; p++) if (it.img.data[p * 4 + 3] === 255) colors.add(hexOf(it.img.data, p * 4));
    const ours = NEW_S6_LANDMARKS.includes(it.s.id);
    const base = { ...it.s, x: at[k].x, y: at[k].y, w: it.img.width, h: it.img.height };
    // keep the committed key order for existing sprites; ours follow the pack schema order
    return ours
      ? { id: base.id, x: base.x, y: base.y, w: base.w, h: base.h, anchorX: 0, anchorY: 0, layer: base.layer, pixelScale: 1, silhouette: false, tags: base.tags, rawSource: base.rawSource, colors: colors.size }
      : base;
  });
  // existing sprites must be byte-identical to the committed sheet (positions may only move if the sheet grows)
  items.forEach((it, k) => {
    if (NEW_S6_LANDMARKS.includes(it.s.id)) return;
    const o = man.sprites.find((s) => s.id === it.s.id);
    const before = crop(sheet0, o.x, o.y, o.w, o.h), after = crop(sheet, at[k].x, at[k].y, o.w, o.h);
    if (Buffer.compare(Buffer.from(before.data), Buffer.from(after.data)) !== 0) throw new Error(`${it.s.id}: existing sprite changed`);
  });
  for (const sp of sprites.filter((s) => NEW_S6_LANDMARKS.includes(s.id))) {
    const im = crop(sheet, sp.x, sp.y, sp.w, sp.h);
    const a = audit(im, sp.id, S6_LM_ALLOWED, { alphaOk: [0, 150, 255] });
    let shadow = 0, lowerRight = 0;
    for (let yy = 0; yy < sp.h; yy++) for (let xx = 0; xx < sp.w; xx++) {
      const o = (yy * sp.w + xx) * 4;
      if (im.data[o + 3] === 150) {
        if (hexOf(im.data, o) !== K) throw new Error(`${sp.id}: shadow colour`);
        shadow++;
        if (xx > sp.w / 2 || yy > sp.h / 2) lowerRight++;
      }
    }
    if (a.colors > 16 || a.opaque <= 300 || shadow <= 60 || lowerRight / shadow <= 0.6) {
      throw new Error(`${sp.id}: pack law (colours ${a.colors}, opaque ${a.opaque}, shadow ${shadow}, lowerRight ${(lowerRight / shadow).toFixed(2)})`);
    }
  }
  const png = encodePng(sheet);
  const manifest = {
    ...man,
    imageSha256: createHash('sha256').update(png).digest('hex'),
    generator: `${man.generator.replace(/ \+ pixellab_w3b_terrain_polish\.mjs.*$/, '')} + pixellab_w3b_terrain_polish.mjs (w3b: rock_arch, temple_ruin, palm_grove, hoodoos)`,
    sprites,
  };
  return {
    files: {
      'assets/sprites/classic_s6-landmarks/landmarks.png': png,
      'assets/sprites/classic_s6-landmarks/manifest.json': Buffer.from(`${JSON.stringify(manifest, null, 1)}\n`),
    },
    sheet,
    sprites,
  };
}

function writePreviews(dir) {
  mkdirSync(dir, { recursive: true });
  // 2x2 seamless tiling of every committed patch
  const ps = Object.values(CURATION.patches);
  const tiled = blank(ps.length * 132 + 4, 148, [22, 22, 30, 255]);
  ps.forEach((s, n) => {
    const im = readPng(join(SOURCES, s.out));
    text(tiled, s.out.replace(/^pl_|\.png$/g, ''), 4 + n * 132, 4, [235, 220, 180], 1);
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) blit(tiled, im, 4 + n * 132 + a * 64, 16 + b * 64);
  });
  writePng(join(dir, 'patches-2x2-3x.png'), scaleNearest(tiled, 3));
  const ws = Object.values(CURATION.wang);
  const wsheet = blank(260, ws.length * 22 + 4, [22, 22, 30, 255]);
  ws.forEach((s, n) => blit(wsheet, readPng(join(SOURCES, s.out)), 2, 4 + n * 22));
  writePng(join(dir, 'wang-strips-6x.png'), scaleNearest(wsheet, 6));
  const pl = Object.values(CURATION.plates);
  const psheet = blank(pl.length * 70 + 4, 70, [22, 22, 30, 255]);
  pl.forEach((s, n) => blit(psheet, readPng(join(SOURCES, s.out)), 4 + n * 70, 3));
  writePng(join(dir, 'plates-4x.png'), scaleNearest(psheet, 4));
  const { sheet } = buildLandmarkPack();
  const vis = blank(sheet.width, sheet.height, [196, 160, 100, 255]);
  blit(vis, sheet, 0, 0, { opaqueOnly: false });
  writePng(join(dir, 'classic_s6-landmarks-4x.png'), scaleNearest(vis, 4));
  console.log(`previews -> ${dir}`);
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────────────────────────

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const has = (f) => args.includes(f);
  const val = (f) => (has(f) ? args[args.indexOf(f) + 1] : null);
  const only = val('--only') ? new Set(val('--only').split(',').map((s) => s.trim()).filter(Boolean)) : null;

  if (has('--generate')) {
    const phase = val('--phase');
    const api = await loadApi();
    if (!only && (!phase || phase === 'b')) writeRefs();
    else if (only && JOBS.some((j) => only.has(j.cacheKey) && j.phase === 'b')) writeRefs();
    const sel = JOBS.filter((j) => (only ? only.has(j.cacheKey) : !phase || j.phase === phase));
    const b0 = await api.getBalance();
    console.log(`[w3b --generate] jobs=${sel.length} lane=${laneSpent().total}/${LANE_CAP} sub=${Number(b0.subscription?.generations ?? 0).toFixed(1)} usd=${b0.credits?.usd}`);
    for (const j of sel) await runJob(api, j);
    writeSheets();
    const b1 = await api.getBalance();
    const sp = laneSpent();
    console.log(`[w3b --generate] DONE lane=${sp.total}/${LANE_CAP} byEndpoint=${JSON.stringify(sp.byEndpoint)} sub=${Number(b1.subscription?.generations ?? 0).toFixed(1)} usd=${b1.credits?.usd}`);
  }
  if (has('--sheets')) writeSheets();
  if (has('--curate')) runCurate(only);

  const doBuild = has('--build') || has('--check') || (!has('--generate') && !has('--curate') && !has('--sheets'));
  if (doBuild) {
    const rows = validateSources();
    for (const r of rows) console.log(`source ${r.file.padEnd(40)} ${r.size.padEnd(6)} colours=${r.colors} dither=${(r.dither * 100).toFixed(1)}%${r.seam !== undefined ? ` seam=${r.seam}` : ''}`);
    const { files, sprites } = buildLandmarkPack();
    if (has('--check')) {
      const dir = join(REPO_ROOT, 'assets/sprites/classic_s6-landmarks');
      checkSpriteSheet('classic_s6-landmarks', readFileSync(join(dir, 'landmarks.png')), files['assets/sprites/classic_s6-landmarks/landmarks.png'],
        readFileSync(join(dir, 'manifest.json'), 'utf8'), files['assets/sprites/classic_s6-landmarks/manifest.json'].toString(), 'landmarks.png');
      console.log('[w3b --check] classic_s6-landmarks: pixels, digest and manifest match');
      process.exit(0);
    }
    for (const [rel, bytes] of Object.entries(files)) writeFileSync(join(REPO_ROOT, rel), bytes);
    console.log(`[w3b --build] classic_s6-landmarks: ${sprites.map((s) => `${s.id.replace('v8p_lm_s6_', '')} ${s.w}x${s.h}`).join(', ')}`);
    if (val('--preview')) writePreviews(resolve(val('--preview')));
  }
}
