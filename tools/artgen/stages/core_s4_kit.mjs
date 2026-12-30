#!/usr/bin/env node
// Core Sector 4 ("Scorched Dune Bastion", task q2) cleaned PixelLab organic tile kit & 64x64 materials builder.
// Zero salt-crackle, zero Classic S1/S6 reuse! Strictly OKLab-locked to `assets/palettes/core_s4.json`:
//   - 5 fresh Pro 16x16 Wang sets: sand_cliff, sand_basalt, sand_rubble, sand_oasis, cliff_cap
//   - 4 x 64x64 cleaned PixelLab canyon patches -> assets/tiles/core_s4/q2_materials.png
//   - Harmonizes `oasis_well` water pixels in assets/sprites/core_s4-landmarks to dark green-teal (V <= 0.40)
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb, rgbToHsv } from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const RAW = join(REPO_ROOT, 'agents/graphics-review/captures/w8-q2-raw');
const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s4.json'), 'utf8'));
const K = PAL.shared.black;
const SEA = PAL.sea;
const C = PAL.canyon;  // [0..5] SD0,SD1,S0,S1,S2,S3 | [6..10] R0..R4 | [11..14] V0..V3
const B = PAL.bastion; // [0..6] L0..L6 | [7..10] T0..T3 | [11..14] C0,C1,C2,A1
const SAND = C.slice(0, 6);
const ROCK = C.slice(6, 11);
const VEG = C.slice(11, 15);
const BASALT = [K, B[0], B[1], B[2], B[7], B[8], B[9], C[1], C[6], C[7]];
const uniq = (a) => [...new Set(a)];
const T = 16;

const blank = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const maskOf = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);

const PAIRS = [
  { cacheKey: 'q2_cs4_wang_sand_cliff', pair: 'sand_cliff', loMat: 'sand', upMat: 'cliff', palette: [K, ...SAND, ...ROCK] },
  { cacheKey: 'q2_cs4_wang_sand_basalt', pair: 'sand_basalt', loMat: 'sand', upMat: 'basalt', palette: [...SAND.slice(0, 5), ...BASALT] },
  { cacheKey: 'q2_cs4_wang_sand_rubble', pair: 'sand_rubble', loMat: 'sand', upMat: 'rubble', palette: [K, ...SAND, ...ROCK] },
  { cacheKey: 'q2_cs4_wang_sand_oasis', pair: 'sand_oasis', loMat: 'sand', upMat: 'oasis', palette: [K, ...SAND, ...VEG] },
  { cacheKey: 'q2_cs4_wang_cliff_cap', pair: 'cliff_cap', loMat: 'cliff', upMat: 'caprock', palette: [K, ...ROCK, C[0], C[1]] },
];

function makeSandVariant(variant) {
  const data = new Uint8Array(T * T * 4);
  const fill = hexToRgb(C[4]); // S2 #c48b55 (V=0.77)
  for (let i = 0; i < 256; i++) data.set([...fill, 255], i * 4);
  const strokes = [
    [[3, 5, 4], [10, 12, 3]],
    [[5, 3, 4], [2, 11, 3]],
    [[2, 7, 4], [9, 4, 4]],
    [[6, 9, 4]],
  ][variant] ?? [];
  const hi = hexToRgb(C[5]), lo = hexToRgb(C[3]);
  for (const [x0, y0, len] of strokes) {
    for (let k = 0; k < len; k++) {
      const x = (x0 + k) & 15;
      data.set([...hi, 255], (y0 * T + x) * 4);
      if (y0 + 1 < T && k > 0) data.set([...lo, 255], ((y0 + 1) * T + x) * 4);
    }
  }
  return { width: T, height: T, data };
}

const entries = [];
const tileImgs = [];
for (let v = 0; v < 4; v++) {
  entries.push({ id: `sand_v${v}`, material: 'sand', variant: v, kind: 'base', transitionPair: null, maskBits: null });
  tileImgs.push(makeSandVariant(v));
}

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
for (const spec of PAIRS) {
  const dir = join(RAW, spec.cacheKey);
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  const palEntries = buildPaletteEntries(uniq(spec.palette));
  const byMask = new Map();
  for (const t of meta.tiles) {
    const m = maskOf(t.corners);
    const raw = readPng(join(dir, `tile_${String(t.index).padStart(2, '0')}.png`));
    const img = cleanImage(raw, {
      paletteEntries: palEntries,
      autoUnscale: false,
      maxColors: 16,
      orphanPasses: 1,
      removeStraySpecks: false,
      selectiveOutline: false,
      outlineHex: K,
    }).image;
    for (let i = 0; i < 256; i++) img.data[i * 4 + 3] = 255;
    byMask.set(m, img);
  }
  if (byMask.has(15)) {
    entries.push({ id: `${spec.upMat}_v0`, material: spec.upMat, variant: 0, kind: 'base', transitionPair: null, maskBits: null });
    tileImgs.push(byMask.get(15));
  }
  for (let m = 1; m <= 14; m++) {
    const tm = byMask.get(m);
    if (!tm) throw new Error(`${spec.cacheKey}: missing mask ${m}`);
    entries.push({ id: `wang_${spec.pair}_m${String(m).padStart(2, '0')}`, material: spec.upMat, variant: m, kind: 'transition', transitionPair: spec.pair, maskBits: m });
    tileImgs.push(tm);
  }
}

const COLS = 16;
const ROWS = Math.ceil(tileImgs.length / COLS);
const sheet = blank(COLS * T, ROWS * T);
const manifestTiles = entries.map((e, idx) => {
  const x = (idx % COLS) * T, y = Math.floor(idx / COLS) * T;
  const im = tileImgs[idx];
  for (let r = 0; r < T; r++) sheet.data.set(im.data.subarray(r * 64, (r + 1) * 64), ((y + r) * sheet.width + x) * 4);
  return { index: idx, ...e, x, y, w: T, h: T };
});

const outDir = join(REPO_ROOT, 'assets/tiles/core_s4');
mkdirSync(outDir, { recursive: true });
writePng(join(outDir, 'kit.png'), sheet);
writeFileSync(join(outDir, 'kit.json'), `${JSON.stringify({
  version: 2,
  stage: 'core_s4',
  generator: 'tools/artgen/stages/core_s4_kit.mjs (q2 PixelLab canyon pro + clean.mjs)',
  palette: 'assets/palettes/core_s4.json',
  image: 'kit.png',
  tileSize: T,
  pixelScale: 1,
  sheetCols: COLS,
  tileCount: manifestTiles.length,
  wangBits: { NW: 1, NE: 2, SW: 4, SE: 8 },
  tiles: manifestTiles,
}, null, 1)}\n`);
console.log(`Built assets/tiles/core_s4/kit.{png,json} (${manifestTiles.length} tiles, ${sheet.width}x${sheet.height})`);

// 4 x 64x64 cleaned PixelLab canyon patches -> assets/tiles/core_s4/q2_materials.png
const PATCHES = [
  { name: 'cliff_strata', file: 'q2_cs4_patch_cliff_64/raw_9.png', pal: [K, ...ROCK, C[0], C[1]] },
  { name: 'basalt_floor', file: 'q2_cs4_patch_basalt_64/raw_0.png', pal: [...BASALT] },
  { name: 'rubble_scree', file: 'q2_cs4_patch_rubble_64/raw_9.png', pal: [K, ...SAND.slice(0, 5), ...ROCK] },
  { name: 'dunes_calm', file: 'q2_cs4_patch_dunes_64/raw_10.png', pal: [...SAND.slice(1, 6), B[12], B[13]] },
];
const matSheet = blank(PATCHES.length * 64, 64);
PATCHES.forEach((p, idx) => {
  const raw = readPng(join(RAW, p.file));
  const cl = cleanImage(raw, {
    paletteEntries: buildPaletteEntries(uniq(p.pal)),
    autoUnscale: false,
    maxColors: 16,
    orphanPasses: 1,
    removeStraySpecks: false,
    selectiveOutline: false,
    outlineHex: K,
  }).image;
  for (let i = 0; i < cl.data.length; i += 4) cl.data[i + 3] = 255;
  for (let y = 0; y < 64; y++) {
    matSheet.data.set(cl.data.subarray(y * 64 * 4, (y + 1) * 64 * 4), (y * matSheet.width + idx * 64) * 4);
  }
});
writePng(join(outDir, 'q2_materials.png'), matSheet);
console.log(`Built assets/tiles/core_s4/q2_materials.png (${matSheet.width}x${matSheet.height})`);

// Harmonize `oasis_well` bright cyan water pixels inside `assets/sprites/core_s4-landmarks/landmarks.png` -> dark green-teal (V <= 0.40)
const lmDir = join(REPO_ROOT, 'assets/sprites/core_s4-landmarks');
const lmManifest = JSON.parse(readFileSync(join(lmDir, 'manifest.json'), 'utf8'));
const lmImg = readPng(join(lmDir, lmManifest.image));
const wellSprite = lmManifest.sprites.find((s) => s.id === 'v8p_lm_cs4_oasis_well');
if (wellSprite) {
  const d0 = hexToRgb(SEA[2]), d1 = hexToRgb(SEA[4]), d2 = hexToRgb(SEA[5]), d3 = hexToRgb(SEA[11]);
  let recolored = 0;
  for (let y = wellSprite.y; y < wellSprite.y + wellSprite.h; y++) {
    for (let x = wellSprite.x; x < wellSprite.x + wellSprite.w; x++) {
      const o = (y * lmImg.width + x) * 4;
      if (lmImg.data[o + 3] < 255) continue;
      const { h, s, v } = rgbToHsv(lmImg.data[o], lmImg.data[o + 1], lmImg.data[o + 2]);
      if (h >= 150 && h <= 215 && s > 0.35 && v > 0.35) {
        const dst = v > 0.72 ? d3 : v > 0.58 ? d2 : v > 0.44 ? d1 : d0;
        lmImg.data[o] = dst[0]; lmImg.data[o + 1] = dst[1]; lmImg.data[o + 2] = dst[2];
        recolored++;
      }
    }
  }
  if (recolored > 0) {
    const buf = encodePng(lmImg);
    writeFileSync(join(lmDir, lmManifest.image), buf);
    lmManifest.imageSha256 = createHash('sha256').update(buf).digest('hex');
    writeFileSync(join(lmDir, 'manifest.json'), `${JSON.stringify(lmManifest, null, 1)}\n`);
    console.log(`Harmonized oasis_well water (${recolored} px -> dark green-teal V<=0.40)`);
  }
}

const pv = process.argv.indexOf('--preview');
if (pv > 0) {
  const dir = resolve(process.argv[pv + 1]);
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'core_s4-kit-3x.png'), scaleNearest(sheet, 3));
  writePng(join(dir, 'core_s4-materials-3x.png'), scaleNearest(matSheet, 3));
}
}
