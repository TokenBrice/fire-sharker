#!/usr/bin/env node
// Classic Stage 8 (task p4, 'Reef Armada') terrain kit builder: cached PixelLab output -> cleaned,
// palette-locked 16x16 base tiles, Wang corner sets, and quilted 48x48 seamless organic macro blocks
// (coral heads / reef flat, dark underwater kelp beds, bleached coral-atoll sand).
//   node tools/artgen/stages/classic_s8_kit.mjs
// Writes assets/tiles/classic_s8/{kit.png,kit.json}. Deterministic given the raw cache
// (agents/graphics-review/phase1/p1c/raw/p4, gitignored; see classic_s8_pixellab.mjs).
// Once committed, `tools/tilegen/stage/build.mjs classic_s8` reads ONLY kit.{png,json} and never the raw cache.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb, isForbiddenMagenta } from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { P4_RAW } from './classic_s8_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const PAL_PATH = 'assets/palettes/classic_s8.json';

if (isMain(import.meta.url, {})) { // body not indented, to keep blame on this one-off script
const P = JSON.parse(readFileSync(join(REPO_ROOT, PAL_PATH), 'utf8'));
const K = P.shared.black;

// Sea ramp (28 colours):
// [0..6] SH, D0..D5; [7..11] L0..L4; [12..15] R0..R3; [16..17] B0..B1; [18..19] F0..F1;
// [20..22] KLP0..KLP2; [23..26] A0..A3; [27] CR0
const SH = P.sea[0];
const L0 = P.sea[7], L1 = P.sea[8], L2 = P.sea[9], L3 = P.sea[10];
const R0 = P.sea[12], R1 = P.sea[13], R2 = P.sea[14], R3 = P.sea[15];
const B0 = P.sea[16], B1 = P.sea[17];
const F0 = P.sea[18], F1 = P.sea[19];
const KLP = P.sea.slice(20, 23); // dark kelp/sea-grass
const ATOLL = P.sea.slice(23, 27); // bleached coral atoll sand A0..A3
const CR0 = P.sea[27]; // warm ochre coral accent

// Ground ramp (15 colours): S0-S1 shingle, K0-K3 basalt rock, C0-C5 steel/concrete, W0-W2 rust/wood
const [S0, S1, K0, K1, K2, K3] = P.ground;

const SUBS = {
  rock: buildPaletteEntries([K, S0, S1, K0, K1, K2, K3]),
  sea_rock: buildPaletteEntries([K, L0, L1, L2, L3, F0, F1, S0, S1, K0, K1, K2, K3]),
  atoll: buildPaletteEntries([ATOLL[1], ATOLL[2], ATOLL[3]]),
  atoll_full: buildPaletteEntries(ATOLL),
  lagoon_atoll: buildPaletteEntries([L0, L1, L2, L3, F0, F1, ...ATOLL]),
  kelp: buildPaletteEntries([SH, L0, L1, ...KLP, R1, R2]),
  reef_kelp: buildPaletteEntries([SH, L0, L1, L2, L3, ...KLP, R1, R2]),
  coral_macro: buildPaletteEntries([SH, L0, L1, L2, L3, R0, R1, R2, R3, B0, B1, CR0]),
};

const raw = (rel) => readPng(join(P4_RAW, rel));
function crop(img, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    data.set(img.data.subarray(((y + r) * img.width + x) * 4, ((y + r) * img.width + x + w) * 4), r * w * 4);
  }
  return { width: w, height: h, data };
}

const cornerMask = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
const maskCorners = (m) => ({ NW: m & 1 ? 'upper' : 'lower', NE: m & 2 ? 'upper' : 'lower', SW: m & 4 ? 'upper' : 'lower', SE: m & 8 ? 'upper' : 'lower' });

/**
 * Min-cut quilting of an n x n crop (n >= 60) into an exactly 48x48 seamless periodic texture,
 * preserving PixelLab's organic coral heads, kelp fronds, and sand ripples without box seams.
 */
function quilt48(img, ox, oy, n = 60) {
  const OV = n - 48;
  const at = (x, y) => (oy + y) * img.width + ox + x;
  const lumI = (i) => 0.3 * img.data[i * 4] + 0.59 * img.data[i * 4 + 1] + 0.11 * img.data[i * 4 + 2];
  const cut = (get, len) => {
    const cost = (x, y) => Math.abs(lumI(get(x, y, 0)) - lumI(get(x, y, 1)));
    const E = Array.from({ length: len }, () => new Float64Array(OV));
    const B = Array.from({ length: len }, () => new Int8Array(OV));
    for (let x = 0; x < OV; x++) E[0][x] = cost(x, 0);
    for (let y = 1; y < len; y++) {
      for (let x = 0; x < OV; x++) {
        let best = Infinity, bd = 0;
        for (const d of [-1, 0, 1]) {
          const xx = x + d;
          if (xx >= 0 && xx < OV && E[y - 1][xx] < best) { best = E[y - 1][xx]; bd = d; }
        }
        E[y][x] = best + cost(x, y);
        B[y][x] = bd;
      }
    }
    const path = new Int16Array(len);
    let x = 0;
    for (let k = 1; k < OV; k++) if (E[len - 1][k] < E[len - 1][x]) x = k;
    for (let y = len - 1; y >= 0; y--) { path[y] = x; x += B[y][x]; }
    return path;
  };
  const colCut = cut((x, y, k) => at(k ? x + 48 : x, y), n);
  const mid = new Int32Array(48 * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < 48; x++) mid[y * 48 + x] = x < colCut[y] ? at(x + 48, y) : at(x, y);
  }
  const rowCut = cut((x, y, k) => mid[(k ? x + 48 : x) * 48 + y], 48);
  const data = new Uint8Array(48 * 48 * 4);
  for (let x = 0; x < 48; x++) {
    for (let y = 0; y < 48; y++) {
      const i = (y < rowCut[x] ? mid[(y + 48) * 48 + x] : mid[y * 48 + x]) * 4;
      data.set(img.data.subarray(i, i + 4), (y * 48 + x) * 4);
    }
  }
  return { width: 48, height: 48, data };
}

function wangTiles(key) {
  const meta = JSON.parse(readFileSync(join(P4_RAW, key, 'meta.json'), 'utf8'));
  const by = new Map();
  for (const t of meta.tiles) by.set(cornerMask(t.corners), t);
  return by;
}

const entries = [];
function pushClean({ id, material, variant = 0, kind = 'base', pair = null, mask = null, img, src, sub, seamless = true, blend = 0, orphans = 1, post = null }) {
  const res = cleanImage(img, {
    targetW: 16,
    targetH: 16,
    paletteEntries: SUBS[sub],
    seamless,
    seamBlendPx: seamless ? blend : 0,
    orphanPasses: orphans,
  });
  let out = res.image;
  if (post) out = post(out);
  entries.push({
    id,
    material,
    variant,
    kind,
    transitionPair: pair,
    maskBits: mask,
    corners: mask === null ? null : maskCorners(mask),
    rawSource: src,
    img: out,
    report: res.report,
  });
}

const seaRock = wangTiles('p4_s8_ts_sea_rock');
const lagoonAtoll = wangTiles('p4_s8_ts_lagoon_atoll');
const reefKelp = wangTiles('p4_s8_ts_reef_kelp');
const rel = (t) => t.file.slice(t.file.indexOf('/p4/') + 4);

// 1. Base tiles (basalt sea rock, bleached atoll sand, underwater kelp)
pushClean({ id: 'rock_v0', material: 'rock', variant: 0, img: readPng(seaRock.get(15).file), src: rel(seaRock.get(15)), sub: 'rock', orphans: 1 });
pushClean({ id: 'atoll_v0', material: 'atoll', variant: 0, img: readPng(lagoonAtoll.get(15).file), src: rel(lagoonAtoll.get(15)), sub: 'atoll', orphans: 0 });
pushClean({ id: 'kelp_v0', material: 'kelp', variant: 0, img: readPng(reefKelp.get(15).file), src: rel(reefKelp.get(15)), sub: 'kelp', orphans: 0 });

// 2. Wang transition sets (masks 0..15)
for (const [pair, map, sub] of [
  ['sea_rock', seaRock, 'sea_rock'],
  ['lagoon_atoll', lagoonAtoll, 'lagoon_atoll'],
  ['reef_kelp', reefKelp, 'reef_kelp'],
]) {
  for (let mask = 0; mask < 16; mask++) {
    const t = map.get(mask);
    pushClean({
      id: `${pair}_m${mask}`,
      material: pair,
      variant: mask,
      kind: 'transition',
      pair,
      mask,
      img: readPng(t.file),
      src: rel(t),
      sub,
      seamless: false,
      orphans: 1,
    });
  }
}

// 3. Quilted 48x48 seamless PixelLab organic macro blocks (cut into 3x3 = 9 tiles each)
// Selected best candidates by eye from /tmp/p4-inspect contact sheets:
//   - coral: raw_0 (rich brain coral domes + warm ochre coral head + table coral shelves + turquoise gaps)
//            raw_4 (bold balanced cluster of teal/ochre/pale coral domes on dark reef floor)
//   - kelp:  raw_5 (dense sweeping dark emerald/teal kelp fronds with deep troughs)
//            raw_13 (sweeping dark seaweed & sea-grass beds with subtle highlights)
//   - atoll: raw_2 (calm horizontal-swaying pale bleached coral-sand ripples)
//            raw_14 (gentle diagonal curved bleached coral-sand ripples)
function pushQuilted48(prefix, material, rawFile, sub, orphans = 0) {
  const srcImg = raw(rawFile);
  const q48 = quilt48(srcImg, 2, 2, 60);
  const cleaned = cleanImage(q48, {
    targetW: 48,
    targetH: 48,
    paletteEntries: SUBS[sub],
    seamless: true,
    seamBlendPx: 0,
    orphanPasses: orphans,
  });
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c;
      entries.push({
        id: `${prefix}_m${idx}`,
        material,
        variant: idx,
        kind: 'macro',
        transitionPair: null,
        maskBits: null,
        corners: null,
        rawSource: `${rawFile} (quilt48 ${c},${r})`,
        img: crop(cleaned.image, c * 16, r * 16, 16, 16),
        report: null,
      });
    }
  }
}

pushQuilted48('coral_a', 'coral_macro', 'p4_s8_patch_coral_64/raw_1.png', 'coral_macro', 0);
pushQuilted48('coral_b', 'coral_macro', 'p4_s8_patch_coral_64/raw_2.png', 'coral_macro', 0);
pushQuilted48('kelp_a', 'kelp_macro', 'p4_s8_patch_kelp_64/raw_5.png', 'kelp', 0);
pushQuilted48('kelp_b', 'kelp_macro', 'p4_s8_patch_kelp_64/raw_13.png', 'kelp', 0);
pushQuilted48('atoll_a', 'atoll_macro', 'p4_s8_patch_atoll_sand_64/raw_2.png', 'atoll', 0);
pushQuilted48('atoll_b', 'atoll_macro', 'p4_s8_patch_atoll_sand_64/raw_14.png', 'atoll', 0);

// 4. Verify palette lock & zero forbidden magenta, then pack onto kit.png + kit.json
const ALLOWED = new Set([K, ...P.sea, ...P.ground].map((h) => h.toLowerCase()));
const COLS = 16;
const ROWS = Math.ceil(entries.length / COLS);
const sheet = { width: COLS * 16, height: ROWS * 16, data: new Uint8Array(COLS * 16 * ROWS * 16 * 4) };
const tilesJson = [];

entries.forEach((e, idx) => {
  const gx = (idx % COLS) * 16;
  const gy = Math.floor(idx / COLS) * 16;
  const im = e.img;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const o = (y * 16 + x) * 4;
      const r = im.data[o], g = im.data[o + 1], b = im.data[o + 2];
      const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      if (!ALLOWED.has(hex)) throw new Error(`tile ${e.id} has off-palette colour ${hex}`);
      if (isForbiddenMagenta(r, g, b)) throw new Error(`tile ${e.id} has forbidden magenta ${hex}`);
      sheet.data.set([r, g, b, 255], ((gy + y) * sheet.width + gx + x) * 4);
    }
  }
  tilesJson.push({
    id: e.id,
    x: gx,
    y: gy,
    w: 16,
    h: 16,
    material: e.material,
    variant: e.variant,
    kind: e.kind,
    transitionPair: e.transitionPair,
    maskBits: e.maskBits,
    corners: e.corners,
    rawSource: e.rawSource,
  });
});

const OUT_DIR = join(REPO_ROOT, 'assets/tiles/classic_s8');
mkdirSync(OUT_DIR, { recursive: true });
writePng(join(OUT_DIR, 'kit.png'), sheet);
writeFileSync(
  join(OUT_DIR, 'kit.json'),
  `${JSON.stringify({
    version: 1,
    stage: 'classic_s8',
    generator: 'tools/artgen/stages/classic_s8_kit.mjs (p4)',
    palette: PAL_PATH,
    image: 'kit.png',
    tileSize: 16,
    cols: COLS,
    rows: ROWS,
    tiles: tilesJson,
  }, null, 2)}\n`,
);
console.log(`classic_s8 kit: ${tilesJson.length} tiles (${sheet.width}x${sheet.height}) -> assets/tiles/classic_s8/kit.{png,json}`);
}
