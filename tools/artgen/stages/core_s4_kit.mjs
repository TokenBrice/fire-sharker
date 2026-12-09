#!/usr/bin/env node
// Core Sector 4 ("Scorched Dune Bastion", task t4) cleaned PixelLab organic tile kit builder.
// Reads cached PixelLab create-tileset Pro Wang sets (from core_s4_pixellab.mjs), OKLab palette-locks every
// tile strictly to assets/palettes/core_s4.json via tools/artgen/clean.mjs, and writes:
//   assets/tiles/core_s4/kit.{png,json}
// Deterministic given the raw PixelLab cache.
// Usage: `node tools/artgen/stages/core_s4_kit.mjs [--preview <dir>]`

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb } from '../clean.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT } from '../pixellab.mjs';

const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s4.json'), 'utf8'));
const K = PAL.shared.black;
const C = PAL.canyon; // [0..5] SD0,SD1,S0,S1,S2,S3 | [6..10] R0..R4 | [11..14] V0..V3
const B = PAL.bastion;

const SAND = [C[0], C[1], C[2], C[3], C[4], C[5]];
const ROCK = [C[6], C[7], C[8], C[9], C[10]];
const VEG = [C[11], C[12], C[13], C[14]];

const PAIRS = [
  {
    cacheKey: 'cs4_ts_salt_alkali',
    pair: 'sand_alkali',
    loMat: 'sand',
    upMat: 'alkali',
    palette: [K, C[2], C[3], C[4], C[5], B[5]],
  },
  {
    cacheKey: 'cs4_ts_salt_rubble',
    pair: 'sand_rubble',
    loMat: 'sand',
    upMat: 'rubble',
    palette: [K, ...SAND, ...ROCK],
  },
  {
    cacheKey: 'cs4_ts_salt_oasis',
    pair: 'sand_oasis',
    loMat: 'sand',
    upMat: 'oasis',
    palette: [K, ...SAND, ...VEG],
  },
  {
    cacheKey: 'cs4_ts_redrock_strata',
    pair: 'rock_caprock',
    loMat: 'rock',
    upMat: 'caprock',
    palette: [K, ...ROCK, C[0], C[1]],
  },
];

function maskOf(corners) {
  return (
    (corners.NW === 'upper' ? 1 : 0) |
    (corners.NE === 'upper' ? 2 : 0) |
    (corners.SW === 'upper' ? 4 : 0) |
    (corners.SE === 'upper' ? 8 : 0)
  );
}

/** Generate calm pale salt-sand base tile variants (matching PixelLab lower reference tone C[4]). */
function makeSandVariant(variant) {
  const data = new Uint8Array(16 * 16 * 4);
  const fill = hexToRgb(C[4]);
  for (let i = 0; i < 256; i++) data.set([...fill, 255], i * 4);
  const strokes = [
    [[3, 5, 4], [10, 12, 3]],
    [[5, 3, 4], [2, 11, 3]],
    [[2, 7, 4], [9, 4, 4]],
    [[6, 9, 4]],
  ][variant] ?? [];
  const hi = hexToRgb(C[5]);
  const lo = hexToRgb(C[3]);
  for (const [x0, y0, len] of strokes) {
    for (let k = 0; k < len; k++) {
      const x = (x0 + k) & 15;
      data.set([...hi, 255], (y0 * 16 + x) * 4);
      if (y0 + 1 < 16 && k > 0) data.set([...lo, 255], ((y0 + 1) * 16 + x) * 4);
    }
  }
  return { width: 16, height: 16, data };
}

const entries = [];
const tileImgs = [];

// 4 calm pale bleached salt-sand base tiles (sand_v0..v3)
for (let v = 0; v < 4; v++) {
  const img = makeSandVariant(v);
  entries.push({
    id: `sand_v${v}`,
    material: 'sand',
    variant: v,
    kind: 'base',
    transitionPair: null,
    maskBits: null,
    rawSource: `coded:salt_sand(${v})`,
  });
  tileImgs.push(img);
}

// Clean & lock all 4 PixelLab Pro Wang sets
for (const spec of PAIRS) {
  const dir = join(DEFAULT_RAW_DIR, spec.cacheKey);
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  const palEntries = buildPaletteEntries(spec.palette);
  const byMask = new Map();
  for (const t of meta.tiles) {
    const m = maskOf(t.corners);
    const raw = readPng(t.file);
    const cleaned = cleanImage(raw, {
      paletteEntries: palEntries,
      maxColors: 16,
      orphanPasses: 1,
      removeStraySpecks: false,
      selectiveOutline: false,
      outlineHex: K,
    });
    // Ensure full opacity on terrain tiles
    const img = cleaned.image;
    for (let i = 0; i < 256; i++) img.data[i * 4 + 3] = 255;
    byMask.set(m, { img, rawSource: `${spec.cacheKey}/tile_${String(t.index).padStart(2, '0')}.png` });
  }

  // Mask 15 -> base tile for upMat; Mask 0 for rock_caprock -> base tile for rock
  if (spec.loMat === 'rock' && byMask.has(0)) {
    const t0 = byMask.get(0);
    entries.push({
      id: `${spec.loMat}_v0`,
      material: spec.loMat,
      variant: 0,
      kind: 'base',
      transitionPair: null,
      maskBits: null,
      rawSource: t0.rawSource,
    });
    tileImgs.push(t0.img);
  }
  if (byMask.has(15)) {
    const t15 = byMask.get(15);
    entries.push({
      id: `${spec.upMat}_v0`,
      material: spec.upMat,
      variant: 0,
      kind: 'base',
      transitionPair: null,
      maskBits: null,
      rawSource: t15.rawSource,
    });
    tileImgs.push(t15.img);
  }
  // Masks 1..14 -> Wang transition set
  for (let m = 1; m <= 14; m++) {
    const tm = byMask.get(m);
    if (!tm) throw new Error(`${spec.cacheKey}: missing Wang mask ${m}`);
    entries.push({
      id: `wang_${spec.pair}_m${String(m).padStart(2, '0')}`,
      material: spec.upMat,
      variant: m,
      kind: 'transition',
      transitionPair: spec.pair,
      maskBits: m,
      rawSource: tm.rawSource,
    });
    tileImgs.push(tm.img);
  }
}

// Pack onto 16-column PNG sheet
const COLS = 16;
const ROWS = Math.ceil(tileImgs.length / COLS);
const sheet = { width: COLS * 16, height: ROWS * 16, data: new Uint8Array(COLS * 16 * ROWS * 16 * 4) };
const manifestTiles = entries.map((e, idx) => {
  const x = (idx % COLS) * 16;
  const y = Math.floor(idx / COLS) * 16;
  const im = tileImgs[idx];
  for (let r = 0; r < 16; r++) {
    sheet.data.set(im.data.subarray(r * 64, (r + 1) * 64), ((y + r) * sheet.width + x) * 4);
  }
  return { index: idx, ...e, x, y, w: 16, h: 16 };
});

const outDir = join(REPO_ROOT, 'assets/tiles/core_s4');
mkdirSync(outDir, { recursive: true });
writePng(join(outDir, 'kit.png'), sheet);
const kitJson = {
  version: 1,
  stage: 'core_s4',
  generator: 'tools/artgen/stages/core_s4_kit.mjs (PixelLab create-tileset pro + clean.mjs)',
  palette: 'assets/palettes/core_s4.json',
  image: 'kit.png',
  tileSize: 16,
  pixelScale: 1,
  sheetCols: COLS,
  tileCount: manifestTiles.length,
  wangBits: { NW: 1, NE: 2, SW: 4, SE: 8 },
  sources: [
    'PixelLab create-tileset pro (cs4_ts_salt_alkali, cs4_ts_salt_rubble, cs4_ts_salt_oasis, cs4_ts_redrock_strata), OKLab-locked to assets/palettes/core_s4.json via tools/artgen/clean.mjs',
  ],
  tiles: manifestTiles,
};
writeFileSync(join(outDir, 'kit.json'), `${JSON.stringify(kitJson, null, 1)}\n`);
console.log(`wrote ${outDir}/kit.{png,json} (${manifestTiles.length} tiles, ${sheet.width}x${sheet.height})`);

const pv = process.argv.indexOf('--preview');
if (pv > 0) {
  const dir = resolve(process.argv[pv + 1]);
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'core_s4-kit-4x.png'), scaleNearest(sheet, 4));
}
