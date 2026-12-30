#!/usr/bin/env node
// Core Sector 4 ("Scorched Dune Bastion", task t4) PixelLab decorative landmark pack builder.
// Reads curated PixelLab generate-image-v2 candidates from the raw cache, cleans & OKLab palette-locks each
// via tools/artgen/clean.mjs (<= 16 colours, selective shadow-side outline, zero bullet-band / hazard yellow),
// applies the unified 45-deg lower-right hard cast shadow (#0b0d1a @ 150) via tools/artgen/landmarkShadow.mjs,
// and writes `assets/sprites/core_s4-landmarks/{landmarks.png,manifest.json}` (schema v1).
// Usage: `node tools/artgen/stages/core_s4_landmarks.mjs [--preview <dir>]`

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { addHardCastShadow, buildPaletteEntries, cleanImage, hexToRgb, rgbToHsv } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS, trimAlpha } from '../landmarkShadow.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s4.json'), 'utf8'));
const UNITS = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const uniq = (a) => [...new Set(a)];
const K = PAL.shared.black;
const C = PAL.canyon;
const B = PAL.bastion;
const SEA = PAL.sea;

const LIME = [B[0], B[1], B[2], B[3], B[4], B[5]];
const ROCK = [C[6], C[7], C[8], C[9], C[10]];
const VEG = [C[11], C[12], C[13], C[14]];
const WOOD = [B[10], B[11], B[12], C[3], C[4]];

const PALS = {
  ruins: uniq([K, ...LIME, ROCK[1], ROCK[2], ROCK[3], C[3], C[4]]),
  camp: uniq([K, ...LIME, ROCK[1], ROCK[2], ROCK[3], B[10], B[11], B[12], VEG[1], VEG[2]]),
  well: uniq([K, ...LIME, SEA[3], SEA[5], SEA[8], SEA[9], B[10], B[11], B[12], ROCK[2], ROCK[3]]),
  tower: uniq([K, ...LIME, ROCK[1], ROCK[2], ROCK[3], ROCK[4], B[10], B[11]]),
  wreck: uniq([K, ...UNITS.navy_grey, ...UNITS.rust.slice(0, 4), C[2], C[3], C[4], C[5]]),
  supply: uniq([K, ...LIME.slice(1, 6), B[10], B[11], B[12], VEG[0], VEG[1], VEG[2], B[7], B[8], B[9]]),
  palms: uniq([K, ...VEG, B[10], B[11], B[12], C[3], C[4]]),
};

const SPECS = [
  { type: 'ruined_columns', raw: 'cs4_lm_ruined_columns/raw_7.png', pal: 'ruins', shadow: LANDMARK_SHADOW_TIERS.medium, orphanPasses: 1 },
  { type: 'caravan_camp', raw: 'cs4_lm_caravan_camp/raw_11.png', pal: 'camp', shadow: LANDMARK_SHADOW_TIERS.lowMed, orphanPasses: 1 },
  { type: 'oasis_well', raw: 'cs4_lm_oasis_well/raw_8.png', pal: 'well', shadow: LANDMARK_SHADOW_TIERS.lowMed, orphanPasses: 1 },
  { type: 'watchtower', raw: 'cs4_lm_watchtower/raw_21.png', pal: 'tower', shadow: LANDMARK_SHADOW_TIERS.tall, orphanPasses: 1 },
  { type: 'dune_wreck', raw: 'cs4_lm_dune_wreck/raw_22.png', pal: 'wreck', shadow: LANDMARK_SHADOW_TIERS.low, orphanPasses: 1 },
  { type: 'supply_dump', raw: 'cs4_lm_supply_dump/raw_10.png', pal: 'supply', shadow: LANDMARK_SHADOW_TIERS.low, orphanPasses: 1 },
  { type: 'oasis_palms', raw: 'cs4_lm_oasis_palms/raw_1.png', pal: 'palms', shadow: LANDMARK_SHADOW_TIERS.medium, orphanPasses: 0, targetMax: 35 },
];

/** Downsample an RGBA image cleanly to fit within maxDim using nearest-centre sampling (preserves hard pixel art edges). */
function fitMaxDim(img, maxDim) {
  const cur = Math.max(img.width, img.height);
  if (!maxDim || cur <= maxDim) return img;
  const s = maxDim / cur;
  const w = Math.max(1, Math.round(img.width * s));
  const h = Math.max(1, Math.round(img.height * s));
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y + 0.5) / s));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x + 0.5) / s));
      const si = (sy * img.width + sx) * 4;
      const di = (y * w + x) * 4;
      data[di] = img.data[si];
      data[di + 1] = img.data[si + 1];
      data[di + 2] = img.data[si + 2];
      data[di + 3] = img.data[si + 3];
    }
  }
  return { width: w, height: h, data };
}

/** Strip any stray hazard-yellow pixels before quantising so decorative props never carry enemy/warning yellow. */
function scrubHazardYellow(img) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  const [tr, tg, tb] = hexToRgb(B[3]);
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] < 128) continue;
    const { h, s, v } = rgbToHsv(out.data[i], out.data[i + 1], out.data[i + 2]);
    if (h >= 38 && h <= 64 && s > 0.58 && v > 0.68) {
      out.data[i] = tr;
      out.data[i + 1] = tg;
      out.data[i + 2] = tb;
    }
  }
  return out;
}

const sprites = [];

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
for (const spec of SPECS) {
  let raw = trimAlpha(readPng(join(DEFAULT_RAW_DIR, spec.raw)));
  if (spec.targetMax) raw = fitMaxDim(raw, spec.targetMax);
  raw = scrubHazardYellow(raw);
  const res = cleanImage(raw, {
    paletteEntries: buildPaletteEntries(PALS[spec.pal]),
    maxColors: 16,
    orphanPasses: spec.orphanPasses,
    removeStraySpecks: true,
    selectiveOutline: true,
    outlineHex: K,
    shadowThreshold: 0.1,
  });
  const img = addHardCastShadow(res.image, {
    dx: spec.shadow,
    dy: spec.shadow,
    shadowHex: LANDMARK_SHADOW_HEX,
    shadowAlpha: LANDMARK_SHADOW_ALPHA,
  });
  // Count exact opaque unique colours
  const uniqCols = new Set();
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] === 255) uniqCols.add((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
  }
  sprites.push({ spec, img, colors: uniqCols.size });
}

// Pack onto tight PNG sheet with 2 px gutter
const GAP = 2;
const MAX_W = 280;
let cx = GAP, cy = GAP, rowH = 0, sheetW = 0;
const placed = sprites.map((s) => {
  if (cx + s.img.width + GAP > MAX_W) { cx = GAP; cy += rowH + GAP; rowH = 0; }
  const at = { x: cx, y: cy };
  cx += s.img.width + GAP;
  rowH = Math.max(rowH, s.img.height);
  sheetW = Math.max(sheetW, cx);
  return at;
});
const sheetH = cy + rowH + GAP;
const sheet = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
sprites.forEach((s, idx) => {
  const { x, y } = placed[idx];
  for (let r = 0; r < s.img.height; r++) {
    sheet.data.set(
      s.img.data.subarray(r * s.img.width * 4, (r + 1) * s.img.width * 4),
      ((y + r) * sheetW + x) * 4,
    );
  }
});

const outDir = join(REPO_ROOT, 'assets/sprites/core_s4-landmarks');
mkdirSync(outDir, { recursive: true });
const pngBuf = encodePng(sheet);
writeFileSync(join(outDir, 'landmarks.png'), pngBuf);
const manifest = {
  version: 1,
  generator: 'tools/artgen/stages/core_s4_landmarks.mjs (PixelLab v2 + clean.mjs + landmarkShadow.mjs)',
  image: 'landmarks.png',
  imageSha256: createHash('sha256').update(pngBuf).digest('hex'),
  note: 'Decorative Core Sector 4 (Scorched Dune Bastion) PixelLab set-pieces, top-left anchored, unified hard cast shadow baked (#0b0d1a, alpha 150). Map anchors v8_landmark_<type> resolve to v8p_lm_cs4_<type>.',
  sprites: sprites.map((s, idx) => ({
    id: `v8p_lm_cs4_${s.spec.type}`,
    x: placed[idx].x,
    y: placed[idx].y,
    w: s.img.width,
    h: s.img.height,
    anchorX: 0,
    anchorY: 0,
    layer: 'L0_Terrain',
    pixelScale: 1,
    silhouette: false,
    tags: ['landmark', 'decorative', 'core_s4', s.spec.type],
    rawSource: s.spec.raw,
    colors: s.colors,
  })),
};
writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`${manifest.sprites.length} Core S4 PixelLab landmarks -> ${outDir}/landmarks.png (${sheetW}x${sheetH})`);
for (const s of manifest.sprites) console.log(`  ${s.id}: ${s.w}x${s.h}, ${s.colors} colours`);

const pv = process.argv.indexOf('--preview');
if (pv > 0) {
  const dir = resolve(process.argv[pv + 1]);
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'core_s4-landmarks-4x.png'), scaleNearest(sheet, 4));
}
}
