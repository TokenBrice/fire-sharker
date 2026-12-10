#!/usr/bin/env node
// Fire Sharker — Round 2 Wave 2 Shard R2-2C: Living NB3 Classic Campaign Biomes
// (`classic_s1`, `classic_s4`, `classic_s5`, `classic_s6`, `classic_s7`, `classic_s9`, `classic_s10`).
//
// Self-contained live `gemini-nano-banana-3` generator + closed-loop min-cut seamless 48x48 quilter +
// deterministic 48x48 -> 9x16x16 (and 32x32 -> 4x16x16) rank-mapper helper + offline `--check` verifier + QA boards.
//
// Usage:
//   GEMINI_API_KEY_FILE=/path/to/key node tools/tilegen/stage/nb3_classic_biomes_build.mjs --generate [id1 id2 ...]
//   node tools/tilegen/stage/nb3_classic_biomes_build.mjs --check
//   node tools/tilegen/stage/nb3_classic_biomes_build.mjs --qa
//   node tools/tilegen/stage/nb3_classic_biomes_build.mjs --compare
//
// Offline builds (`tools/tilegen/stage/build.mjs <stage>`) NEVER call the network: they import the pure
// deterministic helpers (`loadNb3BiomeTiles48`, `loadNb3BiomeTiles32`, `pickNb3Base48`, `pickNb3Base32`)
// which read ONLY committed 1x 48x48 PNGs under `assets/tiles/sources/nb3_classic_*.png`.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest } from '../../gfx/png.mjs';
import { buildPaletteEntries, countOrphanPixels, isForbiddenMagenta } from '../../artgen/clean.mjs';
import {
  auditAsset,
  callNanoBanana3Api,
  decodeImageAny,
  eliminateAllOrphans,
  quiltSeamlessTile,
  snapSeamlessPalette,
} from '../../artgen/nb3.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SOURCES_DIR = resolve(ROOT, 'assets/tiles/sources');
const QA_DIR = resolve(ROOT, 'agents/graphics-review/nb3-raw/r2-w2-classic-land');
const RAW_DIR = resolve(QA_DIR, 'raw');

const SHARED_STYLE = [
  '1990 Toaplan Fire Shark 16-bit arcade pixel-art top-down 90-degree orthographic overhead terrain texture.',
  'Full-bleed seamless repeating ground tile filling 100% of the square frame edge-to-edge.',
  'Top-left NW 45-degree directional sunlight with soft lower-right SE shadow folds.',
  'Cohesive painterly 16-bit arcade brushwork with calm low-contrast value grouping so bright arcade bullets pop cleanly on top.',
  'STRICTLY NO perspective, NO horizon, NO sky, NO border frame, NO text, NO buildings, NO vehicles, NO units, NO high-contrast confetti or bright white speckles.',
].join(' ');

export const CLASSIC_BIOME_SPECS = [
  {
    id: 'desert_sand',
    file: 'nb3_classic_desert_sand.png',
    stages: ['classic_s1', 'classic_s6'],
    palette: ['#8f6239', '#b2824b', '#cc9d5d', '#dab16d', '#e5c484'],
    overlap: 14,
    prompt: `${SHARED_STYLE} Wind-rippled golden ochre desert sand dunes: gentle sweeping diagonal wind-sculpted sand waves and soft warm sienna shadow troughs across sun-baked desert sand, smooth flowing ridges with restrained tonal steps.`,
  },
  {
    id: 'desert_rock',
    file: 'nb3_classic_desert_rock.png',
    stages: ['classic_s1', 'classic_s6'],
    palette: ['#38221c', '#5e3626', '#824b31', '#a66640', '#c48656'],
    overlap: 14,
    prompt: `${SHARED_STYLE} Weathered desert sandstone scrub and cracked canyon hardpan: broad sun-baked ochre and umber stratified rock plates, subtle irregular dry earth fissures, worn gravel bedding, and calm eroded sandstone slabs.`,
  },
  {
    id: 'alpine_grass',
    file: 'nb3_classic_alpine_grass.png',
    stages: ['classic_s4', 'classic_s5', 'classic_s7'],
    palette: ['#273e20', '#405e30', '#5d7f42', '#7fa056', '#a4bd70'],
    overlap: 14,
    prompt: `${SHARED_STYLE} Lush green mountain meadow and dry airfield turf: painterly clustered grass tufts, soft mowed-field tonal variation, subtle warm olive-green swells and calm sunlit NW grass patches.`,
  },
  {
    id: 'pine_canopy',
    file: 'nb3_classic_pine_canopy.png',
    stages: ['classic_s4', 'classic_s5', 'classic_s7'],
    palette: ['#0d1d13', '#193722', '#2b5532', '#477a45', '#71a15b'],
    overlap: 14,
    prompt: `${SHARED_STYLE} Dense dark-emerald layered pine and Mediterranean forest canopy viewed straight from above: overlapping rounded conifer and olive tree crowns with sunlit NW needle clusters and deep cool shadowed hollows nestled between branches.`,
  },
  {
    id: 'gorge_rock',
    file: 'nb3_classic_gorge_rock.png',
    stages: ['classic_s4'],
    palette: ['#3d211a', '#643526', '#8a4c32', '#b06943', '#cf8d5e'],
    overlap: 14,
    normalizeLuma: true,
    prompt: `${SHARED_STYLE} Continuous fractured canyon bedrock and weathered stratified granite plateau: flat interlocking diagonal rock shelves, broad rough sedimentary sandstone slabs and crisp hairline cracks running across the entire tile. STRICTLY NO round mounds, NO circular mesas, NO isolated rock islands, NO concentric rings.`,
  },
  {
    id: 'urban_slate',
    file: 'nb3_classic_urban_slate.png',
    stages: ['classic_s7', 'classic_s5'],
    palette: ['#182030', '#253146', '#364662', '#4d607e', '#6d7e98'],
    overlap: 12,
    cropFrac: 0.65,
    normalizeLuma: true,
    prompt: `${SHARED_STYLE} Uniform weathered twilight metropolis dark slate tarmac and subtle staggered dressed-stone courtyard slabs: even all-over dark blue-grey asphalt and broad interlocking concrete paving plates with faint expansion joints and subtle surface wear. STRICTLY NO roads, NO lanes, NO vertical stripes, NO medians, NO curbs, NO sidewalks.`,
  },
  {
    id: 'glacier_snow',
    file: 'nb3_classic_glacier_snow.png',
    stages: ['classic_s9'],
    palette: ['#6d89a6', '#8ea4b8', '#a6b5c3', '#b5c1cb', '#c4cdd4'],
    overlap: 14,
    normalizeLuma: true,
    prompt: `${SHARED_STYLE} Wind-sculpted arctic glacier snow drifts and sastrugi: smooth sweeping pale cool blue-grey snow waves with soft slate-blue lee shadows and calm frosted crests, muted value range without harsh white glare.`,
  },
  {
    id: 'glacier_ice',
    file: 'nb3_classic_glacier_ice.png',
    stages: ['classic_s9'],
    palette: ['#0e1d42', '#1b3768', '#2c5791', '#4a7fb8', '#7eaad0'],
    overlap: 14,
    normalizeLuma: true,
    prompt: `${SHARED_STYLE} Deep blue-slate fractured arctic icefield sheet: layered sapphire glacial ice plates, calm glassy blue facets, subtle frost veins and deep navy pressure cracks lit softly from top-left NW.`,
  },
  {
    id: 'citadel_stone',
    file: 'nb3_classic_citadel_stone.png',
    stages: ['classic_s10'],
    palette: ['#0e111a', '#161b26', '#212838', '#364054', '#525f76'],
    overlap: 12,
    cropFrac: 0.56,
    normalizeLuma: true,
    prompt: `${SHARED_STYLE} Dark iron and armored citadel flagstones with subtle riveted industrial courtyard plating: broad heavy dark slate-iron paving slabs, recessed shadow mortar channels, worn armored stone texture and restrained NW edge sheen.`,
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic Checkerboard & Toroidal Audit Helpers
// ─────────────────────────────────────────────────────────────────────────────

function checkerboardRatio16(codes, w, h, ox, oy) {
  const at = (x, y) => codes[(oy + y) * w + (ox + x)];
  let dithered = 0;
  for (let y = 1; y < 15; y++) {
    for (let x = 1; x < 15; x++) {
      const p = at(x, y);
      const n = at(x - 1, y);
      if (n === p || at(x + 1, y) !== n || at(x, y - 1) !== n || at(x, y + 1) !== n) continue;
      if (at(x - 1, y - 1) === p && at(x + 1, y + 1) === p && at(x - 1, y + 1) === p && at(x + 1, y - 1) === p) {
        dithered++;
      }
    }
  }
  return dithered / 256;
}

function countToroidalOrphans(img) {
  const { width: w, height: h, data } = img;
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  let orphans = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const k = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
      let same = false;
      for (const [dx, dy] of DIRS4) {
        const nx = (x + dx + w) % w;
        const ny = (y + dy + h) % h;
        const no = (ny * w + nx) * 4;
        if (((data[no] << 16) | (data[no + 1] << 8) | data[no + 2]) === k) {
          same = true;
          break;
        }
      }
      if (!same) orphans++;
    }
  }
  return orphans;
}

/** Eliminate single-pixel checkerboard pairs toroidally so every 16x16 subtile stays far below 10% dither. */
function softenCheckerboardToroidal(img) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const keyAt = (buf, x, y) => {
    const nx = ((x % w) + w) % w;
    const ny = ((y % h) + h) % h;
    const o = (ny * w + nx) * 4;
    return (buf[o] << 16) | (buf[o + 1] << 8) | buf[o + 2];
  };
  for (let pass = 0; pass < 4; pass++) {
    const snap = data.slice();
    let changed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = keyAt(snap, x, y);
        const n = keyAt(snap, x - 1, y);
        if (n === p) continue;
        if (keyAt(snap, x + 1, y) !== n || keyAt(snap, x, y - 1) !== n || keyAt(snap, x, y + 1) !== n) continue;
        if (
          keyAt(snap, x - 1, y - 1) === p &&
          keyAt(snap, x + 1, y + 1) === p &&
          keyAt(snap, x - 1, y + 1) === p &&
          keyAt(snap, x + 1, y - 1) === p
        ) {
          const o = (y * w + x) * 4;
          data[o] = (n >> 16) & 255;
          data[o + 1] = (n >> 8) & 255;
          data[o + 2] = n & 255;
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }
  return eliminateAllOrphans({ width: w, height: h, data }, { maxPasses: 12 });
}

function imgToLuminanceCodes(img) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h);
  const lumMap = new Map();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const key = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
    if (!lumMap.has(key)) {
      lumMap.set(key, 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]);
    }
  }
  const sortedKeys = [...lumMap.entries()].sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([k]) => k);
  const keyToRank = new Map(sortedKeys.map((k, idx) => [k, idx]));
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const key = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
    out[i] = keyToRank.get(key) ?? 0;
  }
  return { ranks: out, numLevels: sortedKeys.length };
}

function mapRanksToRamp(ranks, numLevels, rampCodes, toneMap = null) {
  const out = new Uint8Array(ranks.length);
  const maxRamp = rampCodes.length - 1;
  const lut = new Uint8Array(Math.max(1, numLevels));
  for (let k = 0; k < numLevels; k++) {
    let idx;
    if (Array.isArray(toneMap) && toneMap.length > 0) {
      const ti = numLevels <= 1 ? 0 : Math.min(toneMap.length - 1, Math.round((k * (toneMap.length - 1)) / (numLevels - 1)));
      idx = Math.max(0, Math.min(maxRamp, toneMap[ti]));
    } else {
      idx = numLevels <= 1 ? 0 : Math.round((k * maxRamp) / (numLevels - 1));
    }
    lut[k] = rampCodes[idx];
  }
  for (let i = 0; i < ranks.length; i++) {
    out[i] = lut[ranks[i]];
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Exported Deterministic Stage-Config Helpers (Offline, Zero-Network)
// ─────────────────────────────────────────────────────────────────────────────

const pngCache = new Map();
function loadSourcePng(root, filename) {
  const abs = resolve(root, 'assets/tiles/sources', filename);
  let img = pngCache.get(abs);
  if (!img) {
    img = readPng(abs);
    if (img.width !== 48 || img.height !== 48) {
      throw new Error(`NB3 biome source ${filename} must be 48x48, got ${img.width}x${img.height}`);
    }
    pngCache.set(abs, img);
  }
  return img;
}

/**
 * Deterministic `pickBase` helper for 48x48 (3x3 = 9 tiles) NB3 biome slices.
 * Uses `((j % 3 + 3) % 3) * 3 + ((i % 3 + 3) % 3)` which connects toroidally with `loadNb3BiomeTiles48`.
 */
export function pickNb3Base48(ids, i, j) {
  const r = ((j % 3) + 3) % 3;
  const c = ((i % 3) + 3) % 3;
  return ids[r * 3 + c];
}

/**
 * Deterministic `pickBase` helper for 32x32 (2x2 = 4 tiles) NB3 biome slices.
 */
export function pickNb3Base32(ids, i, j) {
  const r = ((j % 2) + 2) % 2;
  const c = ((i % 2) + 2) % 2;
  return ids[r * 2 + c];
}

/**
 * Load a committed 1x 48x48 NB3 biome PNG and rank-map it strictly onto `rampCodes` (dark -> light).
 *
 * Returns:
 *  - `patch48`: Uint8Array(48 * 48) top-down palette codes
 *  - `tiles`: Array<[name, Uint8Array(256)]> of length 9, indexed so `pickNb3Base48(ids, i, j)`
 *    is 100% seamlessly connected in `assemble.mjs`'s south-first raster!
 *  - `sampleRaster(x, R)`: samples the exact phase-locked code for south-first raster coords `(x, R)`
 *  - `sampleCanvas(x, y, RH)`: samples the exact phase-locked code for top-down canvas coords `(x, y)`
 */
export function loadNb3BiomeTiles48(root, filename, rampCodes, { prefix = null, toneMap = null } = {}) {
  const img = loadSourcePng(root, filename);
  const { ranks, numLevels } = imgToLuminanceCodes(img);
  const patch48 = mapRanksToRamp(ranks, numLevels, rampCodes, toneMap);
  const namePrefix = prefix ?? filename.replace(/\.png$/i, '');

  // Store rowIdx = 0..2 mapped to top-down tile-row ty = (3 - rowIdx) % 3 so that
  // `pickNb3Base48`: rowIdx = ((j % 3) + 3) % 3 connects seamlessly as j grows north!
  const tiles = [];
  for (let rowIdx = 0; rowIdx < 3; rowIdx++) {
    const ty = (3 - rowIdx) % 3;
    for (let colIdx = 0; colIdx < 3; colIdx++) {
      const t = new Uint8Array(256);
      for (let ly = 0; ly < 16; ly++) {
        const py = ty * 16 + ly;
        const off = py * 48 + colIdx * 16;
        t.set(patch48.subarray(off, off + 16), ly * 16);
      }
      tiles.push([`${namePrefix}_r${rowIdx}c${colIdx}`, t]);
    }
  }

  const sampleRaster = (x, R) => {
    const px = ((x % 48) + 48) % 48;
    const py = (((31 - R) % 48) + 48) % 48;
    return patch48[py * 48 + px];
  };
  const sampleCanvas = (x, y, RH) => sampleRaster(x, RH - 1 - y);
  return { patch48, tiles, sampleRaster, sampleCanvas };
}

/**
 * Load a committed 1x 48x48 NB3 biome PNG, deterministically min-cut quilt it into a seamless 32x32
 * toroidal patch (4 tiles = 2x2 for RAM-tight stages or 64x64 texture slots), and rank-map onto `rampCodes`.
 */
export function loadNb3BiomeTiles32(root, filename, rampCodes, { prefix = null, toneMap = null } = {}) {
  const src48 = loadSourcePng(root, filename);
  const q32 = eliminateAllOrphans(quiltSeamlessTile(src48, 32, 32), { maxPasses: 8 });
  const { ranks, numLevels } = imgToLuminanceCodes(q32);
  const patch32 = mapRanksToRamp(ranks, numLevels, rampCodes, toneMap);
  const namePrefix = prefix ?? `${filename.replace(/\.png$/i, '')}_32`;

  // Store rowIdx = 0..1 mapped to top-down tile-row ty = (2 - rowIdx) % 2 so `pickNb3Base32` is seamless!
  const tiles = [];
  for (let rowIdx = 0; rowIdx < 2; rowIdx++) {
    const ty = (2 - rowIdx) % 2;
    for (let colIdx = 0; colIdx < 2; colIdx++) {
      const t = new Uint8Array(256);
      for (let ly = 0; ly < 16; ly++) {
        const py = ty * 16 + ly;
        const off = py * 32 + colIdx * 16;
        t.set(patch32.subarray(off, off + 16), ly * 16);
      }
      tiles.push([`${namePrefix}_r${rowIdx}c${colIdx}`, t]);
    }
  }

  // Tile cleanly into 64x64 (2x2 repeats of 32x32) for stages expecting 64x64 textures (e.g. classic_s4)
  const patch64 = new Uint8Array(64 * 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      patch64[y * 64 + x] = patch32[(y & 31) * 32 + (x & 31)];
    }
  }

  const sampleRaster = (x, R) => {
    const px = x & 31;
    const py = (31 - R) & 31;
    return patch32[py * 32 + px];
  };
  const sampleCanvas = (x, y, RH) => sampleRaster(x, RH - 1 - y);
  return { patch32, patch64, tiles, sampleRaster, sampleCanvas };
}

// ─────────────────────────────────────────────────────────────────────────────
// Live NB3 Generation + Contact Sheet QA + Offline Verification
// ─────────────────────────────────────────────────────────────────────────────

function tileImage(img, repeats) {
  const { width: w, height: h, data } = img;
  const W = w * repeats;
  const H = h * repeats;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = y % h;
    for (let x = 0; x < W; x++) {
      const sx = x % w;
      const so = (sy * w + sx) * 4;
      const doff = (y * W + x) * 4;
      out[doff] = data[so];
      out[doff + 1] = data[so + 1];
      out[doff + 2] = data[so + 2];
      out[doff + 3] = 255;
    }
  }
  return { width: W, height: H, data: out };
}

function renderContactSheet() {
  mkdirSync(QA_DIR, { recursive: true });
  const COLS = 3;
  const ROWS = Math.ceil(CLASSIC_BIOME_SPECS.length / COLS);
  const CELL = 48 * 3; // 3x3 tiled = 144x144 (to inspect seamless wrapping!)
  const SCALE = 2;     // 288x288 per cell -> crisp 2x zoom!
  const PAD = 12;
  const cellPx = CELL * SCALE;
  const W = COLS * cellPx + (COLS + 1) * PAD;
  const H = ROWS * cellPx + (ROWS + 1) * PAD;
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = 14;
    data[i * 4 + 1] = 16;
    data[i * 4 + 2] = 24;
    data[i * 4 + 3] = 255;
  }
  CLASSIC_BIOME_SPECS.forEach((spec, idx) => {
    const p = resolve(SOURCES_DIR, spec.file);
    if (!existsSync(p)) return;
    const img = readPng(p);
    const tiled = scaleNearest(tileImage(img, 3), SCALE);
    const col = idx % COLS;
    const row = Math.floor(idx / COLS);
    const ox = PAD + col * (cellPx + PAD);
    const oy = PAD + row * (cellPx + PAD);
    for (let y = 0; y < cellPx; y++) {
      const so = y * cellPx * 4;
      const doff = ((oy + y) * W + ox) * 4;
      data.set(tiled.data.subarray(so, so + cellPx * 4), doff);
    }
  });
  const outPath = resolve(QA_DIR, 'biomes_3x3_contact_sheet.png');
  writeFileSync(outPath, encodePng({ width: W, height: H, data }));
  console.log(`QA contact sheet -> ${outPath}`);
}

function cropCenterFraction(img, frac) {
  if (!frac || frac >= 0.99) return img;
  const cw = Math.max(64, Math.round(img.width * frac));
  const ch = Math.max(64, Math.round(img.height * frac));
  const x0 = Math.floor((img.width - cw) / 2);
  const y0 = Math.floor((img.height - ch) / 2);
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const so = ((y0 + y) * img.width + x0) * 4;
    out.set(img.data.subarray(so, so + cw * 4), y * cw * 4);
  }
  return { width: cw, height: ch, data: out };
}

/**
 * Percentile-stretch raw RGB luminance to match the target canonical palette's luminance span
 * while keeping chroma proportional. Prevents dark or pale raw generations from collapsing into 2 tones.
 */
function normalizeLumaToPalette(img, palEntries, { pLo = 0.03, pHi = 0.97 } = {}) {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const lums = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    lums[i] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
  }
  const sorted = Float32Array.from(lums).sort();
  const sLo = sorted[Math.floor(n * pLo)];
  const sHi = Math.max(sLo + 1, sorted[Math.floor(n * pHi)]);
  const palLums = palEntries.map((e) => 0.299 * e.rgb[0] + 0.587 * e.rgb[1] + 0.114 * e.rgb[2]);
  const tLo = Math.min(...palLums);
  const tHi = Math.max(...palLums);
  const out = new Uint8Array(data.length);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const lum = lums[i];
    const norm = Math.max(0, Math.min(1, (lum - sLo) / (sHi - sLo)));
    const targetLum = tLo + norm * (tHi - tLo);
    const scale = lum > 1 ? targetLum / lum : 1;
    out[o] = Math.max(0, Math.min(255, Math.round(data[o] * scale)));
    out[o + 1] = Math.max(0, Math.min(255, Math.round(data[o + 1] * scale)));
    out[o + 2] = Math.max(0, Math.min(255, Math.round(data[o + 2] * scale)));
    out[o + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

function processRawToCommitted(spec, rawPath) {
  let decoded = decodeImageAny(rawPath);
  if (spec.cropFrac) decoded = cropCenterFraction(decoded, spec.cropFrac);
  const palEntries = buildPaletteEntries(spec.palette);
  if (spec.normalizeLuma) {
    decoded = normalizeLumaToPalette(decoded, palEntries);
  }
  const snapped = snapSeamlessPalette(decoded, 48, 48, palEntries, {
    overlap: spec.overlap ?? 14,
    borderTrimFrac: spec.cropFrac ? 0.02 : 0.06,
    lWeight: 1.15,
    chromaWeight: 1.25,
    zeroOrphans: true,
  });
  let clean = softenCheckerboardToroidal(snapped.img);
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (let pass = 0; pass < 12; pass++) {
    let fixed = 0;
    const d = clean.data;
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        const o = (y * 48 + x) * 4;
        const k = (d[o] << 16) | (d[o + 1] << 8) | d[o + 2];
        let same = false;
        const counts = new Map();
        for (const [dx, dy] of DIRS4) {
          const nx = (x + dx + 48) % 48;
          const ny = (y + dy + 48) % 48;
          const no = (ny * 48 + nx) * 4;
          const nk = (d[no] << 16) | (d[no + 1] << 8) | d[no + 2];
          if (nk === k) { same = true; break; }
          counts.set(nk, (counts.get(nk) ?? 0) + 1);
        }
        if (same) continue;
        let bestK = k, bestC = -1;
        for (const [ck, cc] of counts) if (cc > bestC) { bestC = cc; bestK = ck; }
        if (bestK !== k) {
          d[o] = (bestK >> 16) & 255;
          d[o + 1] = (bestK >> 8) & 255;
          d[o + 2] = bestK & 255;
          fixed++;
        }
      }
    }
    if (fixed === 0) break;
  }
  clean = eliminateAllOrphans(clean, { maxPasses: 8 });
  const outPath = resolve(SOURCES_DIR, spec.file);
  writeFileSync(outPath, encodePng(clean));
  const audit = auditAsset(clean);
  const tOrph = countToroidalOrphans(clean);
  console.log(
    `  -> ${spec.file} (${clean.width}x${clean.height}) colors=${audit.uniqueColors} orphans=${audit.orphans} toroidalOrphans=${tOrph} magenta=${audit.forbiddenMagenta} semiAlpha=${audit.semiAlphaPixels}`,
  );
}

async function generateBiomes(filterIds) {
  mkdirSync(SOURCES_DIR, { recursive: true });
  mkdirSync(RAW_DIR, { recursive: true });
  const specs = filterIds.length > 0
    ? CLASSIC_BIOME_SPECS.filter((s) => filterIds.includes(s.id))
    : CLASSIC_BIOME_SPECS;

  if (specs.length === 0) {
    throw new Error(`No matching biome ids for: ${filterIds.join(', ')}`);
  }

  for (const spec of specs) {
    console.log(`[NB3] Generating ${spec.id} (${spec.file}) via gemini-nano-banana-3...`);
    const res = await callNanoBanana3Api({
      model: 'gemini-nano-banana-3',
      prompt: spec.prompt,
      aspectRatio: '1:1',
      imageSize: '1K',
      timeoutMs: 90000,
    });
    if (!res.images.length) {
      throw new Error(`NB3 returned 0 images for ${spec.id}`);
    }
    const raw = res.images[0];
    const ext = raw.mimeType.includes('jpeg') ? '.jpg' : raw.mimeType.includes('webp') ? '.webp' : '.png';
    const rawPath = resolve(RAW_DIR, `${spec.id}${ext}`);
    writeFileSync(rawPath, raw.buffer);
    processRawToCommitted(spec, rawPath);
  }
  renderContactSheet();
}

function resnapBiomes(filterIds) {
  const specs = filterIds.length > 0
    ? CLASSIC_BIOME_SPECS.filter((s) => filterIds.includes(s.id))
    : CLASSIC_BIOME_SPECS;
  for (const spec of specs) {
    const rawPath = ['.png', '.jpg', '.webp'].map((e) => resolve(RAW_DIR, `${spec.id}${e}`)).find((p) => existsSync(p));
    if (!rawPath) throw new Error(`Missing raw file for ${spec.id}`);
    console.log(`[RESNAP] ${spec.id} from ${rawPath}`);
    processRawToCommitted(spec, rawPath);
  }
  renderContactSheet();
}

function checkBiomes() {
  let bad = 0;
  for (const spec of CLASSIC_BIOME_SPECS) {
    const p = resolve(SOURCES_DIR, spec.file);
    if (!existsSync(p)) {
      console.error(`MISSING: ${p}`);
      bad++;
      continue;
    }
    const img = readPng(p);
    const audit = auditAsset(img);
    const tOrph = countToroidalOrphans(img);
    const { ranks, numLevels } = imgToLuminanceCodes(img);
    let worstDither = 0;
    for (let ty = 0; ty < 3; ty++) {
      for (let tx = 0; tx < 3; tx++) {
        worstDither = Math.max(worstDither, checkerboardRatio16(ranks, 48, 48, tx * 16, ty * 16));
      }
    }
    // Verify 9-tile and 4-tile helpers load cleanly and match raster sampling phase
    const ramp = [1, 2, 3, 4, 5];
    const b48 = loadNb3BiomeTiles48(ROOT, spec.file, ramp);
    const b32 = loadNb3BiomeTiles32(ROOT, spec.file, ramp);
    let phaseErr = 0;
    for (let r = 0; r < 6; r++) {
      const j = r - 1;
      for (let i = 0; i < 6; i++) {
        const tile = pickNb3Base48(b48.tiles, i, j)[1];
        for (let ly = 0; ly < 16; ly++) {
          for (let lx = 0; lx < 16; lx++) {
            const R = r * 16 + 15 - ly;
            const x = i * 16 + lx;
            if (tile[ly * 16 + lx] !== b48.sampleRaster(x, R)) phaseErr++;
          }
        }
      }
    }

    const errs = [];
    if (img.width !== 48 || img.height !== 48) errs.push(`size=${img.width}x${img.height}`);
    if (audit.semiAlphaPixels !== 0) errs.push(`semiAlpha=${audit.semiAlphaPixels}`);
    if (audit.forbiddenMagenta !== 0) errs.push(`magenta=${audit.forbiddenMagenta}`);
    if (audit.orphans !== 0) errs.push(`orphans=${audit.orphans}`);
    if (tOrph !== 0) errs.push(`toroidalOrphans=${tOrph}`);
    if (numLevels < 3) errs.push(`tooFlat(levels=${numLevels})`);
    if (worstDither > 0.1) errs.push(`dither=${worstDither.toFixed(3)}`);
    if (phaseErr !== 0) errs.push(`phaseMismatch=${phaseErr}`);
    if (b48.tiles.length !== 9 || b32.tiles.length !== 4) errs.push('sliceCount');

    const ok = errs.length === 0;
    console.log(
      `${ok ? 'OK  ' : 'FAIL'} ${spec.file} colors=${audit.uniqueColors} levels=${numLevels} orphans=${audit.orphans}/${tOrph} dither=${(worstDither * 100).toFixed(1)}%${ok ? '' : ` [${errs.join(', ')}]`}`,
    );
    if (!ok) bad++;
  }
  return bad === 0;
}

function renderBeforeAfterBoards() {
  const STAGES = [
    { id: 'classic_s1', crops: [180, 1500, 2600, 3400] },
    { id: 'classic_s4', crops: [260, 1500, 2700, 3800] },
    { id: 'classic_s5', crops: [260, 1500, 2700, 3500] },
    { id: 'classic_s6', crops: [260, 1600, 2900, 4100] },
    { id: 'classic_s7', crops: [260, 1500, 2800, 3900] },
    { id: 'classic_s9', crops: [260, 1500, 2700, 3800] },
    { id: 'classic_s10', crops: [260, 1500, 3300, 4100] },
  ];
  const outDir = resolve(QA_DIR, 'compare');
  mkdirSync(outDir, { recursive: true });
  const CROP_H = 180;
  const SCALE = 2;
  const GAP = 12;

  for (const st of STAGES) {
    const beforePath = resolve(QA_DIR, 'before', st.id, 'stage-full.png');
    const afterPath = resolve(QA_DIR, 'previews', st.id, 'stage-full.png');
    if (!existsSync(beforePath) || !existsSync(afterPath)) {
      console.warn(`skip compare ${st.id}: missing before or after preview`);
      continue;
    }
    const before = readPng(beforePath);
    const after = readPng(afterPath);
    const Wp = before.width;
    const Hp = before.height;
    const cw = Wp * SCALE;
    const ch = CROP_H * SCALE;
    const boardW = cw * 2 + GAP * 3;
    const boardH = st.crops.length * (ch + GAP) + GAP;
    const board = new Uint8Array(boardW * boardH * 4);
    for (let i = 0; i < boardW * boardH; i++) {
      board[i * 4] = 16;
      board[i * 4 + 1] = 18;
      board[i * 4 + 2] = 28;
      board[i * 4 + 3] = 255;
    }

    const blitCrop = (src, wyStart, dstX, dstY) => {
      // stage-full.png is top-down: y = Hp - 1 - wy
      const topY = Math.max(0, Math.min(Hp - CROP_H, Hp - wyStart - CROP_H));
      for (let y = 0; y < CROP_H; y++) {
        const sy = topY + y;
        for (let x = 0; x < Wp; x++) {
          const so = (sy * Wp + x) * 4;
          for (let dy = 0; dy < SCALE; dy++) {
            for (let dx = 0; dx < SCALE; dx++) {
              const doff = ((dstY + y * SCALE + dy) * boardW + (dstX + x * SCALE + dx)) * 4;
              board[doff] = src.data[so];
              board[doff + 1] = src.data[so + 1];
              board[doff + 2] = src.data[so + 2];
              board[doff + 3] = 255;
            }
          }
        }
      }
    };

    st.crops.forEach((wy, idx) => {
      const dstY = GAP + idx * (ch + GAP);
      blitCrop(before, wy, GAP, dstY);
      blitCrop(after, wy, GAP * 2 + cw, dstY);
    });
    const outPath = resolve(outDir, `${st.id}_before_after.png`);
    writeFileSync(outPath, encodePng({ width: boardW, height: boardH, data: board }));
    console.log(`Compare board -> ${outPath}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--generate')) {
    const ids = args.filter((a) => !a.startsWith('--'));
    await generateBiomes(ids);
    if (!checkBiomes()) process.exit(1);
    return;
  }
  if (args.includes('--resnap')) {
    const ids = args.filter((a) => !a.startsWith('--'));
    resnapBiomes(ids);
    if (!checkBiomes()) process.exit(1);
    return;
  }
  if (args.includes('--qa')) {
    renderContactSheet();
    return;
  }
  if (args.includes('--compare')) {
    renderBeforeAfterBoards();
    return;
  }
  if (args.includes('--check')) {
    process.exit(checkBiomes() ? 0 : 1);
  }
  console.error('usage: nb3_classic_biomes_build.mjs [--generate [ids...]] [--check] [--qa] [--compare]');
  process.exit(2);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
