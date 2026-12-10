#!/usr/bin/env node
// Fire Sharker — Round 2 Deterministic NB3 16-Bit Arcade Explosions & Smoke Builder.
//
// Reads committed 1x palette-locked PNG frames in `assets/vfx/nb3_sources/*.png`, validates
// strict Palette Law / binary-alpha / zero-orphan invariants, and compiles the ultra-compact
// RLE-base64 module `src/render/sprites/bakery/nb3ExplosionsData.ts`.
//
// Modes:
//   node tools/artgen/vfx/build_nb3_explosions.mjs             -> compile nb3ExplosionsData.ts
//   node tools/artgen/vfx/build_nb3_explosions.mjs --check     -> verify byte-for-byte match (no write)
//   GEMINI_API_KEY_FILE=... node tools/artgen/vfx/build_nb3_explosions.mjs --generate
//                                                              -> generate raw NB3 strips, snap 1x PNGs, compile & render QA boards
//   node tools/artgen/vfx/build_nb3_explosions.mjs --resnap    -> re-snap existing raw NB3 PNGs into assets/vfx/nb3_sources/

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, hexToRgb, isForbiddenMagenta, rgbToHex } from '../clean.mjs';
import {
  auditAsset,
  callNanoBanana3Api,
  chromaSalientSnap,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../nb3.mjs';

const SOURCES_DIR = resolve(REPO_ROOT, 'assets/vfx/nb3_sources');
const OUT_TS_PATH = resolve(REPO_ROOT, 'src/render/sprites/bakery/nb3ExplosionsData.ts');
const RAW_DIR = resolve(NB3_RAW_ROOT, 'r2-w1-vfx-pickups');

// Curated 10-color Palette-Law-audited explosion & smoke ramp from `v8Fx.ts`
// (zero forbidden magenta raw and under all 4 CVD/HC matrices).
// Index 0 = transparent; indices 1..10 = opaque palette entries below.
export const NB3_EXP_PALETTE_HEX = [
  '#ffffff', // 1: EXP_WHITE
  '#fff3b8', // 2: EXP_CREAM
  '#ffd24a', // 3: EXP_YELLOW
  '#ff8a1e', // 4: EXP_ORANGE
  '#d9481a', // 5: EXP_RED
  '#8a2210', // 6: EXP_CRIMSON
  '#8a756f', // 7: SMOKE_HI
  '#68504a', // 8: EXP_ASH
  '#3b2c2e', // 9: EXP_SMOKE
  '#1a1319', // 10: EXP_DARK
];

const SMOKE_ONLY_HEX = ['#8a756f', '#68504a', '#3b2c2e', '#1a1319'];
const FLASH_HOT_HEX = ['#ffffff', '#fff3b8', '#ffd24a', '#ff8a1e', '#d9481a', '#8a2210'];

const PAL_INDEX_BY_HEX = new Map(NB3_EXP_PALETTE_HEX.map((h, i) => [h.toLowerCase(), i + 1]));

export const NB3_VFX_SPECS = [
  ...Array.from({ length: 8 }, (_, f) => ({ id: `v8_fx_exp_sm_${f}`, w: 24, h: 24, group: 'exp_sm', frame: f, total: 8 })),
  ...Array.from({ length: 10 }, (_, f) => ({ id: `v8_fx_exp_md_${f}`, w: 44, h: 44, group: 'exp_md', frame: f, total: 10 })),
  ...Array.from({ length: 12 }, (_, f) => ({ id: `v8_fx_exp_lg_${f}`, w: 72, h: 72, group: 'exp_lg', frame: f, total: 12 })),
  ...Array.from({ length: 4 }, (_, f) => ({ id: `v8_fx_smoke_sm_${f}`, w: 12, h: 12, group: 'smoke_sm', frame: f, total: 4 })),
  ...Array.from({ length: 4 }, (_, f) => ({ id: `v8_fx_smoke_lg_${f}`, w: 20, h: 20, group: 'smoke_lg', frame: f, total: 4 })),
];

// ─────────────────────────────────────────────────────────────────────────────
// Compact 4-bit-color + 4-bit-run RLE encoder (each byte = ((run-1) << 4) | idx)
// ─────────────────────────────────────────────────────────────────────────────

function encodeRleIndexed(indices) {
  const bytes = [];
  let i = 0;
  const n = indices.length;
  while (i < n) {
    const val = indices[i];
    let run = 1;
    while (run < 16 && i + run < n && indices[i + run] === val) run++;
    bytes.push(((run - 1) << 4) | (val & 0x0f));
    i += run;
  }
  return Buffer.from(bytes).toString('base64');
}

function pngToPaletteIndices(img, id) {
  const { width: w, height: h, data } = img;
  const audit = auditAsset(img);
  if (audit.semiAlphaPixels > 0) {
    throw new Error(`${id}: ${audit.semiAlphaPixels} semi-alpha pixels`);
  }
  if (audit.forbiddenMagenta > 0) {
    throw new Error(`${id}: ${audit.forbiddenMagenta} forbidden magenta pixels`);
  }
  if (audit.orphans > 0) {
    throw new Error(`${id}: ${audit.orphans} 4-connected orphan pixels`);
  }
  if (audit.uniqueColors < 3) {
    throw new Error(`${id}: only ${audit.uniqueColors} unique colors (need >= 3)`);
  }
  if (audit.uniqueColors > 10) {
    throw new Error(`${id}: ${audit.uniqueColors} unique colors > 10`);
  }
  const indices = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] === 0) {
      indices[i] = 0;
      continue;
    }
    const r = data[o], g = data[o + 1], b = data[o + 2];
    if (isForbiddenMagenta(r, g, b)) {
      throw new Error(`${id}: forbidden magenta pixel at ${i}`);
    }
    const hex = rgbToHex(r, g, b).toLowerCase();
    const idx = PAL_INDEX_BY_HEX.get(hex);
    if (idx === undefined) {
      throw new Error(`${id}: color ${hex} outside curated 10-color explosion ramp`);
    }
    indices[i] = idx;
  }
  return indices;
}

export function generateExplosionsTsSource() {
  const entries = [];
  for (const spec of NB3_VFX_SPECS) {
    const p = resolve(SOURCES_DIR, `${spec.id}.png`);
    if (!existsSync(p)) {
      throw new Error(`Missing source PNG: ${p}`);
    }
    const img = readPng(p);
    if (img.width !== spec.w || img.height !== spec.h) {
      throw new Error(`${spec.id}: size ${img.width}x${img.height} !== expected ${spec.w}x${spec.h}`);
    }
    const indices = pngToPaletteIndices(img, spec.id);
    const rle = encodeRleIndexed(indices);
    entries.push(`  ${spec.id}: { w: ${spec.w}, h: ${spec.h}, rle: '${rle}' },`);
  }

  const palHexNums = NB3_EXP_PALETTE_HEX.map((h) => `0x${h.slice(1)}`).join(', ');
  return [
    '// AUTO-GENERATED by tools/artgen/vfx/build_nb3_explosions.mjs — DO NOT EDIT BY HAND.',
    '// Source: assets/vfx/nb3_sources/*.png (1x palette-locked Nano Banana 3 arcade VFX frames).',
    '// Verify deterministically with: node tools/artgen/vfx/build_nb3_explosions.mjs --check',
    '',
    'export interface Nb3VfxFrameData {',
    '  readonly w: number;',
    '  readonly h: number;',
    '  readonly rle: string;',
    '}',
    '',
    '/** Curated 10-color Palette-Law-audited explosion/smoke ramp (1-based; 0 = transparent). */',
    `export const NB3_EXP_PALETTE: readonly number[] = [0x000000, ${palHexNums}];`,
    '',
    'export const NB3_VFX_FRAMES = {',
    ...entries,
    '} as const satisfies Record<string, Nb3VfxFrameData>;',
    '',
    'export type Nb3VfxFrameId = keyof typeof NB3_VFX_FRAMES;',
    '',
    'const B64 = \'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/\';',
    'const B64_LUT = new Int16Array(128).fill(-1);',
    'for (let i = 0; i < B64.length; i++) B64_LUT[B64.charCodeAt(i)] = i;',
    '',
    '/** Pure deterministic base64 -> Uint8Array decoder (zero DOM/Node Buffer dependency). */',
    'function decodeBase64(b64: string): Uint8Array {',
    '  let len = b64.length;',
    '  while (len > 0 && b64.charCodeAt(len - 1) === 61) len--;',
    '  const outLen = (len * 3) >> 2;',
    '  const out = new Uint8Array(outLen);',
    '  let p = 0;',
    '  for (let i = 0; i < len; i += 4) {',
    '    const a = B64_LUT[b64.charCodeAt(i)]!;',
    '    const b = i + 1 < len ? B64_LUT[b64.charCodeAt(i + 1)]! : 0;',
    '    const c = i + 2 < len ? B64_LUT[b64.charCodeAt(i + 2)]! : 0;',
    '    const d = i + 3 < len ? B64_LUT[b64.charCodeAt(i + 3)]! : 0;',
    '    const n = (a << 18) | (b << 12) | (c << 6) | d;',
    '    if (p < outLen) out[p++] = (n >> 16) & 0xff;',
    '    if (p < outLen) out[p++] = (n >> 8) & 0xff;',
    '    if (p < outLen) out[p++] = n & 0xff;',
    '  }',
    '  return out;',
    '}',
    '',
    '/** Decode an NB3 VFX frame into a flat `w * h` palette index array (0 = transparent, 1..10 = NB3_EXP_PALETTE). */',
    'export function decodeNb3VfxFrame(id: Nb3VfxFrameId): Uint8Array {',
    '  const entry = NB3_VFX_FRAMES[id];',
    '  const raw = decodeBase64(entry.rle);',
    '  const out = new Uint8Array(entry.w * entry.h);',
    '  let pos = 0;',
    '  for (let i = 0; i < raw.length; i++) {',
    '    const byte = raw[i]!;',
    '    const run = (byte >> 4) + 1;',
    '    const val = byte & 0x0f;',
    '    for (let k = 0; k < run && pos < out.length; k++) out[pos++] = val;',
    '  }',
    '  return out;',
    '}',
    '',
  ].join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// NB3 Live Generation & Multi-Frame Slicing / Snapping Pipeline
// ─────────────────────────────────────────────────────────────────────────────

function hasTransparentBorder(img) {
  const { width: w, height: h, data } = img;
  let trans = 0;
  let total = 0;
  for (let x = 0; x < w; x += 4) {
    if (data[x * 4 + 3] < 32) trans++;
    if (data[((h - 1) * w + x) * 4 + 3] < 32) trans++;
    total += 2;
  }
  return trans / Math.max(1, total) > 0.7;
}

function ensureCleanAlpha(img) {
  if (hasTransparentBorder(img)) {
    const out = img.data.slice();
    for (let i = 0; i < img.width * img.height; i++) {
      const o = i * 4;
      if (out[o + 3] < 110) {
        out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 0;
      } else {
        out[o + 3] = 255;
      }
    }
    return { width: img.width, height: img.height, data: out };
  }
  return floodKeyBackground(img, { tol: 38 });
}

/**
 * Slice a grid of `rows x cols` cells from a sprite sheet, crop each cell cleanly to its
 * non-transparent artwork, fit centered inside a square padded box matching `fillRatio`,
 * and snap via `chromaSalientSnap` strictly to `paletteHexes`.
 */
function snapCellToFrame(cellImg, targetW, targetH, paletteHexes, {
  fillRatio = 0.88,
  alphaCoverage = 0.36,
  lWeight = 1.0,
  chromaWeight = 1.55,
  saliencyChroma = 48,
  saliencyLuma = 215,
  saliencyFrac = 0.2,
  offsetYFrac = 0,
} = {}) {
  const palEntries = buildPaletteEntries(paletteHexes);
  const cropped = cropToAlpha(cellImg, { alphaThreshold: 128, pad: 2 });
  if (cropped.width <= 2 || cropped.height <= 2) {
    throw new Error('snapCellToFrame: empty cell!');
  }

  // Place cropped artwork centered inside a virtual square canvas sized so artwork covers `fillRatio`
  const maxDim = Math.max(cropped.width, cropped.height);
  const canvasSide = Math.max(maxDim, Math.round(maxDim / Math.max(0.25, Math.min(0.98, fillRatio))));
  const canvas = new Uint8Array(canvasSide * canvasSide * 4);
  const ox = Math.floor((canvasSide - cropped.width) * 0.5);
  const oy = Math.floor((canvasSide - cropped.height) * 0.5 + canvasSide * offsetYFrac);
  for (let y = 0; y < cropped.height; y++) {
    const dy = oy + y;
    if (dy < 0 || dy >= canvasSide) continue;
    for (let x = 0; x < cropped.width; x++) {
      const dx = ox + x;
      if (dx < 0 || dx >= canvasSide) continue;
      const si = (y * cropped.width + x) * 4;
      const di = (dy * canvasSide + dx) * 4;
      canvas[di] = cropped.data[si];
      canvas[di + 1] = cropped.data[si + 1];
      canvas[di + 2] = cropped.data[si + 2];
      canvas[di + 3] = cropped.data[si + 3];
    }
  }

  let snapped = chromaSalientSnap(
    { width: canvasSide, height: canvasSide, data: canvas },
    targetW,
    targetH,
    palEntries,
    {
      lWeight,
      chromaWeight,
      saliencyChroma,
      saliencyLuma,
      saliencyFrac,
      alphaThreshold: 128,
      alphaCoverage,
      zeroOrphans: true,
    },
  );

  // Remove any tiny 1px isolated alpha specks (4-connected component size 1) so zero orphans remain
  snapped = removeSinglePixelIslands(snapped);
  snapped = eliminateAllOrphans(snapped, { maxPasses: 16 });
  return snapped;
}

function removeSinglePixelIslands(img) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (let pass = 0; pass < 4; pass++) {
    let removed = 0;
    const snap = data.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        if (snap[o + 3] === 0) continue;
        let neighbors = 0;
        for (const [dx, dy] of ORTHO) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && snap[(ny * w + nx) * 4 + 3] > 0) {
            neighbors++;
          }
        }
        if (neighbors === 0) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
          removed++;
        }
      }
    }
    if (removed === 0) break;
  }
  return { width: w, height: h, data };
}

/**
 * In-place (Gauss-Seidel) 4-connected orphan elimination: unlike simultaneous Jacobi passes,
 * never oscillates on 2-pixel alternating color pairs and strictly converges to 0 orphans.
 */
function eliminateOrphansStrict(img) {
  let cur = removeSinglePixelIslands(img);
  cur = eliminateAllOrphans(cur, { maxPasses: 12 });
  const { width: w, height: h } = cur;
  const data = cur.data.slice();
  const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const keyAt = (x, y) => {
    const o = (y * w + x) * 4;
    if (data[o + 3] === 0) return -1;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  for (let pass = 0; pass < 16; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = keyAt(x, y);
        if (c < 0) continue;
        let same = 0;
        const counts = new Map();
        for (const [dx, dy] of ORTHO) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nc = keyAt(nx, ny);
          if (nc < 0) continue;
          if (nc === c) same++;
          counts.set(nc, (counts.get(nc) || 0) + 1);
        }
        if (same === 0) {
          const o = (y * w + x) * 4;
          if (counts.size === 0) {
            data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
          } else {
            let bestCol = c, bestN = -1;
            for (const [k, n] of counts) {
              if (n > bestN) { bestN = n; bestCol = k; }
            }
            data[o] = (bestCol >> 16) & 255;
            data[o + 1] = (bestCol >> 8) & 255;
            data[o + 2] = bestCol & 255;
            data[o + 3] = 255;
          }
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

/**
 * Guarantee crisp selective dark/crimson shadow edge on lower-right silhouette for bold 16-bit readability
 * over bright desert sand and dark ocean, while keeping frame 0 blazing bright.
 */
function polishExplosionFrame(img, frame, totalFrames, isSmoke = false) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const p = frame / Math.max(1, totalFrames - 1);

  const isOpaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] > 0;
  const setRgb = (x, y, hex) => {
    const [r, g, b] = hexToRgb(hex);
    const o = (y * w + x) * 4;
    data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
  };

  if (isSmoke || p >= 0.45) {
    const rimHex = isSmoke || p >= 0.55 ? '#1a1319' : '#8a2210';
    const snap = data.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        if (snap[o + 3] === 0) continue;
        const openR = !isOpaque(x + 1, y);
        const openB = !isOpaque(x, y + 1);
        const openL = !isOpaque(x - 1, y);
        const openT = !isOpaque(x, y - 1);
        if ((openR || openB) && !(openL && openT)) {
          // Only darken shadow-side silhouette pixels if they aren't hot white/cream/yellow sparks
          const cur = rgbToHex(snap[o], snap[o + 1], snap[o + 2]).toLowerCase();
          if (cur !== '#ffffff' && cur !== '#fff3b8' && cur !== '#ffd24a') {
            setRgb(x, y, rimHex);
          }
        }
      }
    }
  }

  // Ensure flash frames (f0, f1) have vivid blazing white/cream/yellow incandescent hearts
  if (!isSmoke && frame === 0) {
    let whiteCount = 0;
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      if (data[o + 3] === 0) continue;
      if (data[o] === 255 && data[o + 1] === 255 && data[o + 2] === 255) whiteCount++;
    }
    if (whiteCount < 6) {
      const cx = Math.floor(w / 2);
      const cy = Math.floor(h / 2);
      const r = Math.max(2, Math.round(w * 0.14));
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy <= r * r && isOpaque(cx + dx, cy + dy)) {
            setRgb(cx + dx, cy + dy, '#ffffff');
          }
        }
      }
    }
  }

  // Ensure >= 3 unique colors (safety for late wisps or tiny smoke)
  let out = eliminateOrphansStrict({ width: w, height: h, data });
  const audit = auditAsset(out);
  if (audit.uniqueColors < 3) {
    // Add subtle top-left highlight & bottom-right shadow pixel cluster to guarantee >= 3 colors
    const d2 = out.data.slice();
    let topX = -1, topY = -1, botX = -1, botY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d2[(y * w + x) * 4 + 3] > 0) {
          if (topX < 0) { topX = x; topY = y; }
          botX = x; botY = y;
        }
      }
    }
    const hi = isSmoke ? '#8a756f' : '#68504a';
    const lo = '#1a1319';
    if (topX >= 0) {
      const [r, g, b] = hexToRgb(hi);
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) {
        const nx = topX + dx, ny = topY + dy;
        if (nx < w && ny < h && d2[(ny * w + nx) * 4 + 3] > 0) {
          const o = (ny * w + nx) * 4;
          d2[o] = r; d2[o + 1] = g; d2[o + 2] = b;
        }
      }
    }
    if (botX >= 0) {
      const [r, g, b] = hexToRgb(lo);
      for (const [dx, dy] of [[0, 0], [-1, 0], [0, -1]]) {
        const nx = botX + dx, ny = botY + dy;
        if (nx >= 0 && ny >= 0 && d2[(ny * w + nx) * 4 + 3] > 0) {
          const o = (ny * w + nx) * 4;
          d2[o] = r; d2[o + 1] = g; d2[o + 2] = b;
        }
      }
    }
    out = eliminateOrphansStrict({ width: w, height: h, data: d2 });
  }
  return out;
}

/**
 * Slice a horizontal `1 x count` strip using vertical alpha-projection zero/minimum valleys
 * so unevenly spaced NB3 frames are never clipped!
 */
function sliceHorizontalStripByValleys(sheetImg, count) {
  const clean = ensureCleanAlpha(sheetImg);
  const { width: w, height: h, data } = clean;
  const colMass = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    let m = 0;
    for (let y = 0; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] >= 128) m++;
    }
    colMass[x] = m;
  }

  // Find active non-empty horizontal runs (gap tolerance = 6px)
  const runs = [];
  let inRun = false, start = 0, gap = 0;
  for (let x = 0; x < w; x++) {
    if (colMass[x] > 0) {
      if (!inRun) { inRun = true; start = x; }
      gap = 0;
    } else if (inRun) {
      gap++;
      if (gap >= 8) {
        runs.push([start, x - gap]);
        inRun = false;
      }
    }
  }
  if (inRun) runs.push([start, w - 1 - gap]);

  // Filter out tiny stray specks (< 2% of image width)
  const majorRuns = runs.filter(([a, b]) => b - a >= Math.max(12, w * 0.03));
  if (majorRuns.length === count) {
    return majorRuns.map(([a, b]) => cropRect(clean, Math.max(0, a - 4), 0, Math.min(w - Math.max(0, a - 4), b - a + 9), h));
  }

  // Fallback: find the `count - 1` lowest-mass split columns around expected equal positions
  const splits = [0];
  for (let k = 1; k < count; k++) {
    const center = Math.round((k * w) / count);
    const radius = Math.round(w / (count * 1.8));
    let bestX = center;
    let bestM = Infinity;
    for (let x = Math.max(splits[splits.length - 1] + 20, center - radius); x <= Math.min(w - 20, center + radius); x++) {
      const m = colMass[x];
      if (m < bestM || (m === bestM && Math.abs(x - center) < Math.abs(bestX - center))) {
        bestM = m;
        bestX = x;
      }
    }
    splits.push(bestX);
  }
  splits.push(w);
  const cells = [];
  for (let k = 0; k < count; k++) {
    cells.push(cropRect(clean, splits[k], 0, Math.max(4, splits[k + 1] - splits[k]), h));
  }
  return cells;
}

/**
 * Slice a `rows x cols` grid using horizontal row valley split + per-row horizontal valley splits!
 */
function sliceGridCells(sheetImg, cols, rows, { insetFrac = 0.02 } = {}) {
  if (rows === 1) {
    return sliceHorizontalStripByValleys(sheetImg, cols);
  }
  const clean = ensureCleanAlpha(sheetImg);
  const { width: w, height: h, data } = clean;
  // Find best horizontal split between rows
  const rowMass = new Int32Array(h);
  for (let y = 0; y < h; y++) {
    let m = 0;
    for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] >= 128) m++;
    rowMass[y] = m;
  }
  const ySplits = [0];
  for (let r = 1; r < rows; r++) {
    const center = Math.round((r * h) / rows);
    const rad = Math.round(h / (rows * 2.5));
    let bestY = center, bestM = Infinity;
    for (let y = Math.max(10, center - rad); y <= Math.min(h - 10, center + rad); y++) {
      if (rowMass[y] < bestM || (rowMass[y] === bestM && Math.abs(y - center) < Math.abs(bestY - center))) {
        bestM = rowMass[y];
        bestY = y;
      }
    }
    ySplits.push(bestY);
  }
  ySplits.push(h);

  const cells = [];
  for (let r = 0; r < rows; r++) {
    const strip = cropRect(clean, 0, ySplits[r], w, Math.max(4, ySplits[r + 1] - ySplits[r]));
    cells.push(...sliceHorizontalStripByValleys(strip, cols));
  }
  return cells;
}

const SHEET_SPECS = [
  {
    key: 'exp_sm_grid',
    filename: 'raw_exp_sm_2x4.png',
    aspectRatio: '16:9',
    cols: 4,
    rows: 2,
    prompt: [
      '16-bit arcade shoot-em-up pixel art explosion sprite sheet arranged in an exact 2 rows by 4 columns grid (8 distinct equally-spaced frames, top-left to bottom-right, generous transparent padding between every frame, NO grid lines, NO borders, NO labels, NO text).',
      'Authentic Metal Slug / Fire Shark / DoDonPachi chunky hand-drawn flat-shaded pixel art style with bold crisp silhouettes, top-left 45-degree lighting, and rich fiery cauliflower clouds.',
      'Color palette strictly warm arcade fire & charcoal smoke ONLY: pure white, pale yellow-cream, bright golden yellow, vivid orange, fiery vermilion-red, deep crimson, warm ash-grey, dark charcoal smoke. ZERO pink, ZERO magenta, ZERO purple.',
      '8-frame progression:',
      'Frame 1 (row 1 col 1): compact blinding white-yellow shock burst with spiky orange flares.',
      'Frame 2 (row 1 col 2): surging fiery fireball bursting outward with bright yellow-white core and orange-red scalloped lobes.',
      'Frame 3 (row 1 col 3): bold full billowing orange-red cauliflower explosion cloud with golden crests and flying hot sparks.',
      'Frame 4 (row 1 col 4): peak expanding fiery cloud with bright orange billows curling inside deep crimson under-folds.',
      'Frame 5 (row 2 col 1): cooling explosion cloud transitioning to sunlit warm ash charcoal smoke with glowing orange-red embers inside.',
      'Frame 6 (row 2 col 2): billowing dark charcoal smoke cloud with warm ash top-left highlights and fading crimson ember pockets.',
      'Frame 7 (row 2 col 3): expanding broken-up smoke ring of rolling dark charcoal puffs opening in the center.',
      'Frame 8 (row 2 col 4): dissipating curling charcoal-ash smoke wisps cleanly separated.',
      'Isolated on pure transparent background.',
    ].join(' '),
  },
  {
    key: 'exp_md_a',
    filename: 'raw_exp_md_a_1x5.png',
    aspectRatio: '16:9',
    cols: 5,
    rows: 1,
    prompt: [
      '16-bit arcade shoot-em-up pixel art explosion sprite strip arranged in ONE single horizontal row of 5 equally spaced frames from left to right (generous empty transparent space between every frame, NO borders, NO boxes, NO numbers, NO text).',
      'Metal Slug / Fire Shark / Neo Geo heavy-impact explosion stages 1 through 5 (ignition to full blazing peak). Chunky sculpted cauliflower fire clouds with bold dark crimson under-folds, crisp pixel clusters, top-left lighting.',
      'Strict color ramp: pure white, cream-yellow, golden yellow, vivid orange, scarlet-red, deep crimson, warm ash-grey, dark charcoal. ZERO magenta, ZERO pink, ZERO purple.',
      'Left to right progression:',
      '1: blinding white-yellow starburst flash with hot orange spikes.',
      '2: explosive fireball erupting with white-gold incandescent center and lumpy orange-red outer lobes.',
      '3: surging mid-size billowing cauliflower fireball with bright golden tops, rich orange midtones, deep crimson crevices, flying sparks.',
      '4: huge turbulent multi-lobe fire cloud billowing outward with glowing yellow-orange ridges and first dark charcoal smoke curls on outer bottom-right edges.',
      '5: roaring peak blast cloud with blazing orange-red fire pockets erupting from rolling warm-ash and dark charcoal billows.',
      'Pure transparent background.',
    ].join(' '),
  },
  {
    key: 'exp_md_b',
    filename: 'raw_exp_md_b_1x5.png',
    aspectRatio: '16:9',
    cols: 5,
    rows: 1,
    prompt: [
      '16-bit arcade shoot-em-up pixel art explosion aftermath sprite strip arranged in ONE single horizontal row of 5 equally spaced frames from left to right (generous empty transparent space between every frame, NO borders, NO boxes, NO numbers, NO text).',
      'Metal Slug / Fire Shark / DoDonPachi explosion cooling & smoke breakup stages 6 through 10. Sculpted chunky rolling smoke clouds with crisp top-left warm ash highlights and deep charcoal shadows.',
      'Strict color ramp: golden yellow, vivid orange, scarlet-red, deep crimson, warm grey-ash, dark charcoal soot. ZERO magenta, ZERO pink, ZERO purple.',
      'Left to right progression:',
      '1: dense rolling charcoal-ash smoke cloud with glowing orange-red fiery core crevices.',
      '2: expanding billowing dark smoke cloud with deep crimson glowing embers peeking inside the folds.',
      '3: hollowing billowing smoke ring of chunky dark charcoal and warm-ash clouds with tiny fading red embers.',
      '4: broken-apart rolling charcoal smoke clusters drifting outward into 4 distinct chunky puffs.',
      '5: final dissipating curling dark-charcoal and warm-ash smoke wisps.',
      'Pure transparent background.',
    ].join(' '),
  },
  {
    key: 'exp_lg_a',
    filename: 'raw_exp_lg_a_2x3.png',
    aspectRatio: '16:9',
    cols: 3,
    rows: 2,
    prompt: [
      '16-bit TOP-DOWN OVERHEAD arcade shoot-em-up boss-kill explosion pixel art sprite sheet arranged in an exact 2 rows by 3 columns grid (6 large equally spaced frames, top-left to bottom-right, generous transparent padding between every frame, NO grid lines, NO borders, NO labels, NO text).',
      'ORGANIC ASYMMETRIC LUMPY CAULIFLOWER FIREBALLS floating in mid-air viewed from top-down (STRICTLY NO mandala symmetry, NO flower/star symmetry, NO repetitive radial petals, NO flat ground plane, NO side-view mushroom stem!). Authentic Metal Slug / Fire Shark / DoDonPachi hand-drawn chunky cloud puffs of varying sizes overlapping naturally, with top-left 45-degree lighting and deep crimson crevices.',
      'Strict warm arcade fire & soot color palette: pure white, cream-yellow, bright golden yellow, blazing orange, vermilion-red, deep crimson, warm ash-grey, dark charcoal. ZERO pink, ZERO magenta, ZERO purple.',
      'Frame 1 (row 1 col 1): asymmetric blinding white-hot detonation flash burst with irregular jagged golden-orange shock spikes and sparks.',
      'Frame 2 (row 1 col 2): violent asymmetric erupting fireball with lumpy multi-puff white-yellow heart and uneven fiery orange-red outer lobes + flying sparks.',
      'Frame 3 (row 1 col 3): rapidly expanding organic cauliflower fire blast made of overlapping irregular golden-yellow and orange cloud domes with deep crimson under-folds.',
      'Frame 4 (row 2 col 1): huge peak lumpy cauliflower fireball cloud with bold uneven blazing orange-yellow domes, rich dark crimson shadows, and a few dark charcoal soot puffs peeking on bottom-right edge.',
      'Frame 5 (row 2 col 2): massive churning irregular explosion cloud with glowing orange-red fire billows erupting inside lumpy dark charcoal & warm-ash smoke lobes.',
      'Frame 6 (row 2 col 3): colossal billowing charcoal-ash cauliflower cloud with glowing orange-red fire fissures peeking through the deep dark folds (matches dark volumetric smoke breakup next).',
      'Pure transparent background.',
    ].join(' '),
  },
  {
    key: 'exp_lg_b',
    filename: 'raw_exp_lg_b_2x3.png',
    aspectRatio: '16:9',
    cols: 3,
    rows: 2,
    prompt: [
      '16-bit arcade boss-kill mega explosion cooling & smoke dissipation sprite sheet arranged in an exact 2 rows by 3 columns grid (6 large equally spaced frames, top-left to bottom-right, generous transparent padding between every frame, NO grid lines, NO borders, NO labels, NO text).',
      'Epic Metal Slug / Fire Shark / DoDonPachi explosion aftermath (frames 7 to 12 of 12): heavy volumetric curling charcoal smoke clouds with warm sunlit ash highlights on top-left crests and glowing ember pockets fading to wispy rolling smoke rings.',
      'Strict color palette: golden yellow, orange, scarlet-red, deep crimson, sunlit warm ash-grey, mid ash-brown, dark charcoal soot. ZERO pink, ZERO magenta, ZERO purple.',
      'Frame 1 (row 1 col 1): massive dense charcoal-ash cauliflower smoke cloud with vivid orange-red fire fissures glowing inside.',
      'Frame 2 (row 1 col 2): billowing dark smoke mass beginning to open a ragged cavity in the center with deep crimson embers along inner edges.',
      'Frame 3 (row 1 col 3): wide expanding donut-like smoke ring of chunky sculpted dark charcoal and warm-ash clouds with faint dark crimson glow.',
      'Frame 4 (row 2 col 1): breaking apart smoke ring separating into 5 bold rolling charcoal-ash cloud lobes.',
      'Frame 5 (row 2 col 2): thinning drifting smoke clumps of dark soot with warm-ash top-left highlights.',
      'Frame 6 (row 2 col 3): final 3-4 compact curling dark charcoal smoke wisps dissipating cleanly.',
      'Pure transparent background.',
    ].join(' '),
  },
  {
    key: 'smoke_strip',
    filename: 'raw_smoke_1x4.png',
    aspectRatio: '16:9',
    cols: 4,
    rows: 1,
    prompt: [
      '16-bit TOP-DOWN OVERHEAD arcade shoot-em-up floating smoke puff sprite strip arranged in ONE horizontal row of 4 equally spaced frames from left to right (generous transparent padding between each frame, NO borders, NO lines, NO text).',
      'STRICTLY TOP-DOWN OVERHEAD floating puffy rounded cumulus smoke puffs (NO flat ground base, NO mushroom stem, NO side-view plume!). Authentic Fire Shark / DoDonPachi chunky flat-shaded battle smoke puffs drifting upward from damaged engines & wreckage. Top-left 45-degree lighting with crisp warm-ash highlights, mid charcoal-brown body, and deep charcoal-black bottom-right shadow rim. ZERO fire, ZERO orange, ZERO pink, ZERO magenta.',
      '4-frame progression left to right:',
      '1: tight compact rounded multi-lobe cumulus smoke puff.',
      '2: full chunky puffy billowing circular smoke cloud with bold top-left warm ash highlights and dark charcoal shadow crevices.',
      '3: expanding C-shaped curling swirling smoke puff cluster opening slightly on one side.',
      '4: two cohesive drifting rounded charcoal-ash smoke wisps separated cleanly.',
      'Pure transparent background.',
    ].join(' '),
  },
];

async function generateRawSheets(onlyKeys = null) {
  mkdirSync(RAW_DIR, { recursive: true });
  for (const s of SHEET_SPECS) {
    if (onlyKeys && !onlyKeys.has(s.key)) continue;
    const outPath = resolve(RAW_DIR, s.filename);
    console.log(`[NB3] Generating ${s.key} (${s.cols}x${s.rows}, ${s.aspectRatio})...`);
    const res = await callNanoBanana3Api({
      model: 'gemini-nano-banana-3',
      prompt: s.prompt,
      background: 'TRANSPARENT',
      aspectRatio: s.aspectRatio,
      imageSize: '1K',
      timeoutMs: 90000,
    });
    if (!res.images.length) {
      throw new Error(`NB3 returned 0 images for ${s.key}`);
    }
    writeFileSync(outPath, res.images[0].buffer);
    console.log(`  -> saved ${outPath} (${res.images[0].buffer.length} bytes)`);
  }
}

function resnapFromRaw() {
  mkdirSync(SOURCES_DIR, { recursive: true });

  // Envelope fill ratios so explosions grow punchily from frame 0 -> peak -> wide dissipating ring!
  const smFill = [0.68, 0.80, 0.90, 0.94, 0.94, 0.92, 0.88, 0.78];
  const mdFill = [0.64, 0.76, 0.86, 0.92, 0.95, 0.95, 0.94, 0.92, 0.88, 0.78];
  const lgFill = [0.60, 0.72, 0.82, 0.90, 0.94, 0.96, 0.96, 0.95, 0.94, 0.90, 0.86, 0.76];
  const smokeFill = [0.76, 0.92, 0.92, 0.86];

  // 1. Small explosion (2x4 -> 8 frames @ 24x24)
  {
    const raw = decodeImageAny(resolve(RAW_DIR, 'raw_exp_sm_2x4.png'));
    const cells = sliceGridCells(raw, 4, 2, { insetFrac: 0.025 });
    for (let f = 0; f < 8; f++) {
      const pal = f <= 1 ? FLASH_HOT_HEX : f >= 6 ? SMOKE_ONLY_HEX : NB3_EXP_PALETTE_HEX;
      const snapped = snapCellToFrame(cells[f], 24, 24, pal, {
        fillRatio: smFill[f],
        alphaCoverage: f >= 6 ? 0.34 : 0.38,
        saliencyChroma: 44,
        saliencyLuma: 210,
      });
      const polished = polishExplosionFrame(snapped, f, 8, false);
      writePng(resolve(SOURCES_DIR, `v8_fx_exp_sm_${f}.png`), polished);
    }
  }

  // 2. Medium explosion (1x5 + 1x5 -> 10 frames @ 44x44)
  {
    const rawA = decodeImageAny(resolve(RAW_DIR, 'raw_exp_md_a_1x5.png'));
    const rawB = decodeImageAny(resolve(RAW_DIR, 'raw_exp_md_b_1x5.png'));
    const cells = [
      ...sliceGridCells(rawA, 5, 1, { insetFrac: 0.02 }),
      ...sliceGridCells(rawB, 5, 1, { insetFrac: 0.02 }),
    ];
    for (let f = 0; f < 10; f++) {
      const pal = f <= 2 ? FLASH_HOT_HEX : f >= 8 ? SMOKE_ONLY_HEX : NB3_EXP_PALETTE_HEX;
      const snapped = snapCellToFrame(cells[f], 44, 44, pal, {
        fillRatio: mdFill[f],
        alphaCoverage: f >= 7 ? 0.34 : 0.38,
        saliencyChroma: 44,
        saliencyLuma: 210,
      });
      const polished = polishExplosionFrame(snapped, f, 10, false);
      writePng(resolve(SOURCES_DIR, `v8_fx_exp_md_${f}.png`), polished);
    }
  }

  // 3. Large explosion (2x3 + 2x3 -> 12 frames @ 72x72)
  {
    const rawA = decodeImageAny(resolve(RAW_DIR, 'raw_exp_lg_a_2x3.png'));
    const rawB = decodeImageAny(resolve(RAW_DIR, 'raw_exp_lg_b_2x3.png'));
    const cells = [
      ...sliceGridCells(rawA, 3, 2, { insetFrac: 0.02 }),
      ...sliceGridCells(rawB, 3, 2, { insetFrac: 0.02 }),
    ];
    for (let f = 0; f < 12; f++) {
      const pal = f <= 2 ? FLASH_HOT_HEX : f >= 9 ? SMOKE_ONLY_HEX : NB3_EXP_PALETTE_HEX;
      const snapped = snapCellToFrame(cells[f], 72, 72, pal, {
        fillRatio: lgFill[f],
        alphaCoverage: f >= 9 ? 0.34 : 0.38,
        saliencyChroma: 44,
        saliencyLuma: 210,
      });
      const polished = polishExplosionFrame(snapped, f, 12, false);
      writePng(resolve(SOURCES_DIR, `v8_fx_exp_lg_${f}.png`), polished);
    }
  }

  // 4. Smoke plumes (1x4 -> 4 frames @ 12x12 small & 20x20 large)
  {
    const raw = decodeImageAny(resolve(RAW_DIR, 'raw_smoke_1x4.png'));
    const cells = sliceGridCells(raw, 4, 1, { insetFrac: 0.025 });
    for (let f = 0; f < 4; f++) {
      const sm = snapCellToFrame(cells[f], 12, 12, SMOKE_ONLY_HEX, {
        fillRatio: smokeFill[f],
        alphaCoverage: 0.36,
        lWeight: 1.25,
        chromaWeight: 0.9,
      });
      writePng(resolve(SOURCES_DIR, `v8_fx_smoke_sm_${f}.png`), polishExplosionFrame(sm, f, 4, true));

      const lg = snapCellToFrame(cells[f], 20, 20, SMOKE_ONLY_HEX, {
        fillRatio: smokeFill[f],
        alphaCoverage: 0.36,
        lWeight: 1.25,
        chromaWeight: 0.9,
      });
      writePng(resolve(SOURCES_DIR, `v8_fx_smoke_lg_${f}.png`), polishExplosionFrame(lg, f, 4, true));
    }
  }

  renderQaBoard();
}

function renderQaBoard() {
  mkdirSync(RAW_DIR, { recursive: true });
  const scale = 4;
  const rows = [
    { ids: Array.from({ length: 8 }, (_, f) => `v8_fx_exp_sm_${f}`), w: 24, h: 24 },
    { ids: Array.from({ length: 10 }, (_, f) => `v8_fx_exp_md_${f}`), w: 44, h: 44 },
    { ids: Array.from({ length: 6 }, (_, f) => `v8_fx_exp_lg_${f}`), w: 72, h: 72 },
    { ids: Array.from({ length: 6 }, (_, f) => `v8_fx_exp_lg_${f + 6}`), w: 72, h: 72 },
    { ids: [...Array.from({ length: 4 }, (_, f) => `v8_fx_smoke_sm_${f}`), ...Array.from({ length: 4 }, (_, f) => `v8_fx_smoke_lg_${f}`)], w: 20, h: 20 },
  ];
  const pad = 12;
  const gap = 8;
  const W = Math.max(...rows.map((r) => pad * 2 + r.ids.length * (r.w * scale + gap)));
  const H = pad * 2 + rows.reduce((acc, r) => acc + r.h * scale + pad, 0);
  const data = new Uint8Array(W * H * 4);
  // Split dark-ocean / bright-sand checkered backdrop to judge contrast over both biomes!
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const chk = ((x >> 4) + (y >> 4)) & 1;
      const onSand = x > W * 0.55;
      if (onSand) {
        data[o] = chk ? 188 : 172;
        data[o + 1] = chk ? 156 : 140;
        data[o + 2] = chk ? 110 : 96;
      } else {
        data[o] = chk ? 24 : 18;
        data[o + 1] = chk ? 40 : 30;
        data[o + 2] = chk ? 64 : 50;
      }
      data[o + 3] = 255;
    }
  }

  let curY = pad;
  for (const row of rows) {
    let curX = pad;
    for (const id of row.ids) {
      const img = readPng(resolve(SOURCES_DIR, `${id}.png`));
      const offY = curY + Math.floor(((row.h - img.height) * scale) / 2);
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const si = (y * img.width + x) * 4;
          if (img.data[si + 3] === 0) continue;
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              const di = ((offY + y * scale + sy) * W + (curX + x * scale + sx)) * 4;
              data[di] = img.data[si];
              data[di + 1] = img.data[si + 1];
              data[di + 2] = img.data[si + 2];
              data[di + 3] = 255;
            }
          }
        }
      }
      curX += row.w * scale + gap;
    }
    curY += row.h * scale + pad;
  }

  const qaPath = resolve(RAW_DIR, 'qa_explosions_smoke_4x.png');
  writePng(qaPath, { width: W, height: H, data });
  console.log(`[QA] Wrote ${qaPath} (${W}x${H})`);
}

async function runCli() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const doGenerate = args.includes('--generate');
  const doResnap = args.includes('--resnap');
  const regenIdx = args.indexOf('--regen');
  const regenKeys = regenIdx >= 0 && args[regenIdx + 1]
    ? new Set(args[regenIdx + 1].split(',').map((s) => s.trim()).filter(Boolean))
    : null;

  if (doGenerate) {
    await generateRawSheets(null);
    resnapFromRaw();
  } else if (regenKeys) {
    await generateRawSheets(regenKeys);
    resnapFromRaw();
  } else if (doResnap) {
    resnapFromRaw();
  }

  const nextSource = generateExplosionsTsSource();
  if (checkOnly) {
    if (!existsSync(OUT_TS_PATH)) {
      throw new Error(`Missing generated file: ${OUT_TS_PATH}`);
    }
    const onDisk = readFileSync(OUT_TS_PATH, 'utf8');
    if (onDisk !== nextSource) {
      throw new Error(`nb3ExplosionsData.ts is out of date with assets/vfx/nb3_sources/*.png`);
    }
    console.log(`[OK] nb3ExplosionsData.ts matches ${NB3_VFX_SPECS.length} verified 1x PNG frames byte-for-byte (${nextSource.length} bytes).`);
    return;
  }

  mkdirSync(dirname(OUT_TS_PATH), { recursive: true });
  writeFileSync(OUT_TS_PATH, nextSource, 'utf8');
  console.log(`[BUILT] Wrote ${OUT_TS_PATH} (${NB3_VFX_SPECS.length} frames, ${nextSource.length} bytes).`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
