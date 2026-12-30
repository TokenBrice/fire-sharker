#!/usr/bin/env node
// Cleans & palette-locks Core Sector 3 PixelLab organic textures (`slag_tex.png`, `basalt_tex.png`)
// and builds the hybrid PixelLab + Track L landmark pack (`assets/sprites/core_s3-landmarks/`).
// Run: `node tools/artgen/build_core_s3_assets.mjs [--preview <dir>]`
// All outputs are strictly locked to `assets/palettes/core_s3.json` (textures) or `core_s3.json` + unit ramps
// (landmarks, <= 16 colours each, zero forbidden bullet-band, zero hazard yellow, unified #0b0d1a alpha 150 shadows).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { addHardCastShadow, buildPaletteEntries, cleanImage, hexToRgb, rgbToHsv } from './clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX } from './landmarkShadow.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT } from './pixellab.mjs';
import { buildTrackLLandmarks } from '../spritegen/buildCoreS3Landmarks.ts';
import { isMain } from '../gfx/cli.mjs';

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
const pal = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s3.json'), 'utf8'));
const K = pal.shared.black;

// ── 1. Minimum-error seamless quilting (60x60 interior -> 48x48 exact periodic tile) ─────────────────────────────
function quilt48Rgb(srcImg, off = 2, n = 60) {
  const lum = (x, y) => {
    const o = ((y + off) * srcImg.width + (x + off)) * 4;
    return 0.3 * srcImg.data[o] + 0.59 * srcImg.data[o + 1] + 0.11 * srcImg.data[o + 2];
  };
  const rgbAt = (x, y) => {
    const o = ((y + off) * srcImg.width + (x + off)) * 4;
    return [srcImg.data[o], srcImg.data[o + 1], srcImg.data[o + 2]];
  };
  const OV = n - 48; // 12 px overlap
  const cut = (getL, len) => {
    const cost = (x, y) => Math.abs(getL(x, y, 0) - getL(x, y, 1)) + 0.25 * Math.abs(getL(x, y, 0) - getL(x, y, 1));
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
  // Horizontal seam quilting (60 -> 48 cols)
  const colCut = cut((x, y, k) => lum(k ? x + 48 : x, y), n);
  const midRgb = new Uint8Array(48 * n * 4);
  const midLum = new Float64Array(48 * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < 48; x++) {
      const sx = x < colCut[y] ? x + 48 : x;
      const [r, g, b] = rgbAt(sx, y);
      midRgb.set([r, g, b, 255], (y * 48 + x) * 4);
      midLum[y * 48 + x] = lum(sx, y);
    }
  }
  // Vertical seam quilting (60 -> 48 rows)
  const rowCut = cut((x, y, k) => midLum[(k ? x + 48 : x) * 48 + y], 48);
  const out = new Uint8Array(48 * 48 * 4);
  for (let x = 0; x < 48; x++) {
    for (let y = 0; y < 48; y++) {
      const sy = y < rowCut[x] ? y + 48 : y;
      const so = (sy * 48 + x) * 4;
      out.set(midRgb.subarray(so, so + 4), (y * 48 + x) * 4);
    }
  }
  return { width: 48, height: 48, data: out };
}

/** Rank-lock a 48x48 quilted slag texture onto exact core_s3 sea[1..6] (D0..D5) with calibrated dark-crust ratio. */
function buildSlagTexture() {
  const raw = readPng(join(DEFAULT_RAW_DIR, 't3_slag_crust_v1/raw_10.png'));
  const q = quilt48Rgb(raw, 2, 60);
  // Quantise cleanly to core_s3 sea D0..D5 preserving PixelLab's crisp jagged crust vs molten fissure shapes
  const SLAG_HEX = pal.sea.slice(1, 7); // D0, D1, D2, D3, D4, D5
  const res = cleanImage(q, {
    paletteEntries: buildPaletteEntries(SLAG_HEX),
    maxColors: 6,
    orphanPasses: 0,
    removeStraySpecks: false,
    selectiveOutline: false,
    outlineHex: K,
  });
  return res.image;
}

/** Clean & palette-lock a 48x48 seamless fractured volcanic basalt chasm rock floor to [K, M0, M1, M2]. */
function buildBasaltTexture() {
  const raw = readPng(join(DEFAULT_RAW_DIR, 't3_basalt_pit_v1/raw_2.png'));
  const q = quilt48Rgb(raw, 2, 60);
  // Keep pit rock strictly dark (K, M0, M1, M2 — V 0.10..0.31) so recessed chasms stay a true DARK value mass!
  const BASALT_HEX = [K, pal.metal[0], pal.metal[1], pal.metal[2]];
  const res = cleanImage(q, {
    paletteEntries: buildPaletteEntries(BASALT_HEX),
    maxColors: 4,
    orphanPasses: 1,
    removeStraySpecks: true,
    selectiveOutline: false,
    outlineHex: K,
  });
  return res.image;
}

// ── 2. Hybrid PixelLab + Track L landmarks ───────────────────────────────────────────────────────────────────────
function trimAlpha(img, threshold = 128) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] < threshold) continue;
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
    }
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x1 + 1) * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

/** Clamp any stray bright hazard-yellow pixels out of landmarks (keeping landmarks out of gold-medal yellow band). */
function clampHazardYellow(img, fallbackHex) {
  const out = { ...img, data: img.data.slice() };
  const [fr, fg, fb] = hexToRgb(fallbackHex);
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] < 255) continue;
    const { h, s, v } = rgbToHsv(out.data[i], out.data[i + 1], out.data[i + 2]);
    if (h >= 38 && h <= 64 && s > 0.58 && v > 0.68) {
      out.data[i] = fr; out.data[i + 1] = fg; out.data[i + 2] = fb;
    }
  }
  return out;
}

const LM_PAL_STEEL_COPPER = [
  K,
  pal.metal[0], pal.metal[1], pal.metal[2], pal.metal[3], pal.metal[4], pal.metal[5], pal.metal[6], pal.metal[7],
  pal.trim[0], pal.trim[1], pal.trim[2], pal.trim[3], pal.trim[4],
  pal.trim[9], pal.trim[10], pal.trim[11],
];

const PIXELLAB_LANDMARKS = [
  { type: 'chimney_stack', raw: 't3_lm_chimney_v1/raw_9.png', shadow: 14, maxColors: 15 },
  { type: 'smelter_vat', raw: 't3_lm_smelter_v1/raw_9.png', shadow: 8, maxColors: 15 },
  { type: 'gantry_crane', raw: 't3_lm_crane_v1/raw_2.png', shadow: 9, maxColors: 15 },
];

function countOpaqueColors(img) {
  const s = new Set();
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] === 255) s.add((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
  }
  return s.size;
}

function buildHybridLandmarks() {
  const sprites = [];
  for (const spec of PIXELLAB_LANDMARKS) {
    const raw = trimAlpha(readPng(join(DEFAULT_RAW_DIR, spec.raw)));
    const cleaned = cleanImage(raw, {
      paletteEntries: buildPaletteEntries(LM_PAL_STEEL_COPPER),
      maxColors: spec.maxColors,
      orphanPasses: 1,
      removeStraySpecks: true,
      selectiveOutline: true,
      outlineHex: K,
      shadowThreshold: 0.1,
    });
    const safe = clampHazardYellow(cleaned.image, pal.trim[11]);
    const shadowed = addHardCastShadow(safe, {
      dx: spec.shadow,
      dy: spec.shadow,
      shadowHex: LANDMARK_SHADOW_HEX,
      shadowAlpha: LANDMARK_SHADOW_ALPHA,
    });
    sprites.push({
      type: spec.type,
      w: shadowed.width,
      h: shadowed.height,
      rgba: shadowed.data,
      colors: countOpaqueColors(shadowed),
      source: 'pixellab-v2+clean',
    });
  }

  // Append the 3 crisp Track L hard-surface landmarks (control_cabin, ladle_car, overhead_gantry)
  const trackL = buildTrackLLandmarks(['control_cabin', 'ladle_car', 'overhead_gantry']);
  for (const s of trackL) {
    sprites.push({
      type: s.type,
      w: s.w,
      h: s.h,
      rgba: s.rgba,
      colors: s.colors,
      source: 'track-l',
    });
  }

  const GAP = 2;
  const MAX_W = 240;
  let cx = GAP, cy = GAP, rowH = 0;
  const placed = sprites.map((s) => {
    if (cx + s.w + GAP > MAX_W) { cx = GAP; cy += rowH + GAP; rowH = 0; }
    const p = { ...s, x: cx, y: cy };
    cx += s.w + GAP;
    rowH = Math.max(rowH, s.h);
    return p;
  });
  const sheetW = Math.max(...placed.map((p) => p.x + p.w)) + GAP;
  const sheetH = cy + rowH + GAP;
  const data = new Uint8Array(sheetW * sheetH * 4);
  for (const p of placed) {
    for (let y = 0; y < p.h; y++) {
      data.set(p.rgba.subarray(y * p.w * 4, (y + 1) * p.w * 4), ((p.y + y) * sheetW + p.x) * 4);
    }
  }
  const png = encodePng({ width: sheetW, height: sheetH, data });
  const manifest = {
    version: 1,
    generator: 'tools/artgen/build_core_s3_assets.mjs v1 (PixelLab v2 cleaned + Track L)',
    image: 'landmarks.png',
    imageSha256: createHash('sha256').update(png).digest('hex'),
    note: 'Decorative Core Sector 3 (Foundry Rail Corridor) set-pieces: PixelLab v2 cleaned (chimney_stack, smelter_vat, gantry_crane) + Track L (control_cabin, ladle_car, overhead_gantry), top-left anchored, unified hard cast shadow baked (#0b0d1a, alpha 150). Map anchors v8_landmark_<type> resolve to v8p_lm_cs3_<type>.',
    sprites: placed.map((p) => ({
      id: `v8p_lm_cs3_${p.type}`,
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      anchorX: 0,
      anchorY: 0,
      layer: 'L0_Terrain',
      pixelScale: 1,
      silhouette: false,
      tags: ['landmark', 'decorative', 'core_s3', p.type],
      colors: p.colors,
    })),
  };
  return { png, manifest, sheet: { width: sheetW, height: sheetH, data }, placed };
}

function tile3x3(img) {
  const W = img.width * 3, H = img.height * 3;
  const data = new Uint8Array(W * H * 4);
  for (let ty = 0; ty < 3; ty++) for (let tx = 0; tx < 3; tx++) {
    for (let y = 0; y < img.height; y++) {
      data.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), ((ty * img.height + y) * W + tx * img.width) * 4);
    }
  }
  return { width: W, height: H, data };
}

// Run build
const slagImg = buildSlagTexture();
const basaltImg = buildBasaltTexture();
const tilesDir = join(REPO_ROOT, 'assets/tiles/core_s3');

mkdirSync(tilesDir, { recursive: true });
writePng(join(tilesDir, 'slag_tex.png'), slagImg);
writePng(join(tilesDir, 'basalt_tex.png'), basaltImg);

const lm = buildHybridLandmarks();
const lmDir = join(REPO_ROOT, 'assets/sprites/core_s3-landmarks');
mkdirSync(lmDir, { recursive: true });
writeFileSync(join(lmDir, 'landmarks.png'), lm.png);
writeFileSync(join(lmDir, 'manifest.json'), `${JSON.stringify(lm.manifest, null, 1)}\n`);

const args = process.argv.slice(2);
if (args.includes('--preview')) {
  const dir = resolve(args[args.indexOf('--preview') + 1]);
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'slag_3x3_2x.png'), scaleNearest(tile3x3(slagImg), 2));
  writePng(join(dir, 'basalt_3x3_2x.png'), scaleNearest(tile3x3(basaltImg), 2));
  writePng(join(dir, 'landmarks_hybrid_4x.png'), scaleNearest(lm.sheet, 4));
}

console.log('Wrote assets/tiles/core_s3/{slag_tex,basalt_tex}.png (48x48 seamless, palette-locked)');
console.log(`Wrote ${lm.manifest.sprites.length} Core S3 hybrid landmarks -> ${lmDir}/landmarks.png (${lm.sheet.width}x${lm.sheet.height})`);
for (const p of lm.placed) console.log(`  v8p_lm_cs3_${p.type} [${p.source}]: ${p.w}x${p.h}, ${p.colors} colours`);
}
