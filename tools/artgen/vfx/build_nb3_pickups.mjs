#!/usr/bin/env node
// Fire Sharker — Round 2 Glossy Beveled NB3 Pickups Generator & Masterer (`assets/sprites/s2-small/`).
//
// Generates high-res glossy beveled 16-bit arcade pickup art via `gemini-nano-banana-3`
// (conditioned on existing s2-small pickup sprites as visual reference), downsamples crisply to
// 16x16 locked strictly to `assets/palettes/units.json` (preserving NB3 beveled shading & material
// depth while keeping typography, gear teeth, brass clasps, and specular glints razor-sharp at 1x),
// enforces zero semi-alpha, zero magenta, zero 4-connected orphans, top-left lighting
// (`litMean > shadowMean`), crisp `#0b0d1a` bevel rims, and exact medal invariants
// (`#0b0d1a >= 24`, cool-white glint `#d8f4ff/#eaf2fa >= 8`).
//
// Writes cleaned 1x PNGs to `assets/sprites/s2-small/nb3_sources/` + `config.json`, and exports
// zoomed 6x Before/After QA boards to `agents/graphics-review/nb3-raw/r2-w1-vfx-pickups/`.
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/artgen/vfx/build_nb3_pickups.mjs --generate
//   node tools/artgen/vfx/build_nb3_pickups.mjs --resnap

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, hexToRgb, rgbToHex, rgbToOklab } from '../clean.mjs';
import {
  auditAsset,
  callNanoBanana3Api,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../nb3.mjs';

const PACK_DIR = resolve(REPO_ROOT, 'assets/sprites/s2-small');
const SOURCES_DIR = resolve(PACK_DIR, 'nb3_sources');
const RAW_DIR = resolve(NB3_RAW_ROOT, 'r2-w1-vfx-pickups');
const UNITS_PAL = JSON.parse(readFileSync(resolve(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));

const ALLOWED_HEX = new Set([
  UNITS_PAL.shared.outline.toLowerCase(),
  ...Object.values(UNITS_PAL).filter(Array.isArray).flat().map((h) => h.toLowerCase()),
]);

function pickPalette(...rampsAndHexes) {
  const set = new Set(['#0b0d1a']);
  for (const item of rampsAndHexes) {
    if (Array.isArray(item)) {
      for (const h of item) set.add(h.toLowerCase());
    } else if (typeof item === 'string' && item.startsWith('#')) {
      set.add(item.toLowerCase());
    } else if (UNITS_PAL[item]) {
      for (const h of UNITS_PAL[item]) set.add(h.toLowerCase());
    }
  }
  const arr = [...set];
  for (const h of arr) {
    if (!ALLOWED_HEX.has(h)) throw new Error(`Palette color ${h} not in units.json`);
  }
  if (arr.length > 16) {
    throw new Error(`Sub-palette exceeds 16 colors (${arr.length})`);
  }
  return arr;
}

// Curated <= 16-color per-pickup sub-palettes strictly from `assets/palettes/units.json`
const PICKUP_PALETTES = {
  power: pickPalette(
    'livery_red',        // #3a0a12, #7a1420, #b8202a, #e2483a, #ff8a5a
    'pickup_gold',       // #44260e, #845014, #c48c1a, #f2c42c
    ['#fff0a0', '#fafaf4', '#cad0de', '#d8f4ff'],
  ),
  bomb: pickPalette(
    'pickup_emerald',    // #0c2a20, #185838, #28904c, #50c862, #a8f494
    'pickup_gold',       // #44260e, #845014, #c48c1a, #f2c42c
    ['#fff0a0', '#0e1016', '#22262e', '#62728a', '#d0dce8', '#f89828'],
  ),
  medal: pickPalette(
    'pickup_gold',       // #44260e, #845014, #c48c1a, #f2c42c
    ['#fff0a0', '#f2d482', '#946d2e', '#b8202a', '#e2483a', '#d8f4ff', '#eaf2fa', '#58a8d8'],
  ),
  '1up': pickPalette(
    'pickup_emerald',    // 5
    'pickup_gold',       // 4
    ['#fff0a0', '#fafaf4', '#cad0de', '#d8f4ff'],
  ),
  salvage: pickPalette(
    'steel',             // #1a2030, #38445a, #62728a, #93a4b8, #d0dce8
    'pickup_gold',       // #44260e, #845014, #c48c1a, #f2c42c
    ['#eaf2fa', '#fff0a0', '#22262e', '#0e1016'],
  ),
  fragment: pickPalette(
    'jets_cyan',         // #062a44, #0c6890, #22b4e0, #b8f6ff
    'glass',             // #0e2a4a, #1f5a8a, #58a8d8, #d8f4ff
    ['#fafaf4', '#58b4c4', '#2c7c96'],
  ),
  blueprint: pickPalette(
    'steel',             // #1a2030, #38445a, #62728a, #93a4b8, #d0dce8
    'pickup_gold',       // #44260e, #845014, #c48c1a, #f2c42c
    ['#fff0a0', '#fafaf4', '#22b4e0', '#58a8d8', '#d8f4ff', '#1f5a8a'],
  ),
  rescue_beacon: pickPalette(
    'pickup_emerald',    // 5
    'jets_emerald',      // #06301c, #0e7a3c, #1fd068, #b8ffd4
    ['#fafaf4', '#d8f4ff', '#cad0de'],
  ),
};

// ─────────────────────────────────────────────────────────────────────────────
// Low-level image utilities
// ─────────────────────────────────────────────────────────────────────────────

function cloneImg(img) {
  return { width: img.width, height: img.height, data: img.data.slice() };
}

function setPx(img, x, y, hex) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const [r, g, b] = hexToRgb(hex);
  const o = (y * img.width + x) * 4;
  img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
}

function clearPx(img, x, y) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const o = (y * img.width + x) * 4;
  img.data[o] = 0; img.data[o + 1] = 0; img.data[o + 2] = 0; img.data[o + 3] = 0;
}

function getHex(img, x, y) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return null;
  const o = (y * img.width + x) * 4;
  if (img.data[o + 3] === 0) return null;
  return rgbToHex(img.data[o], img.data[o + 1], img.data[o + 2]).toLowerCase();
}

function upscaleNearest(img, scale) {
  const W = img.width * scale;
  const H = img.height * scale;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const si = (y * img.width + x) * 4;
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const di = ((y * scale + sy) * W + (x * scale + sx)) * 4;
          data[di] = img.data[si];
          data[di + 1] = img.data[si + 1];
          data[di + 2] = img.data[si + 2];
          data[di + 3] = img.data[si + 3];
        }
      }
    }
  }
  return { width: W, height: H, data };
}

function ensureCleanAlpha(img) {
  const { width: w, height: h, data } = img;
  let trans = 0, total = 0;
  for (let x = 0; x < w; x += 4) {
    if (data[x * 4 + 3] < 32) trans++;
    if (data[((h - 1) * w + x) * 4 + 3] < 32) trans++;
    total += 2;
  }
  if (trans / Math.max(1, total) > 0.7) {
    const out = data.slice();
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      if (out[o + 3] < 110) {
        out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 0;
      } else {
        out[o + 3] = 255;
      }
    }
    return { width: w, height: h, data: out };
  }
  return floodKeyBackground(img, { tol: 36 });
}

function nearestEntry(r, g, b, palEntries, lWeight = 1.12, chromaWeight = 1.25) {
  const lab = rgbToOklab(r, g, b);
  let best = 0, bestD = Infinity;
  for (let i = 0; i < palEntries.length; i++) {
    const p = palEntries[i].lab;
    const dL = (lab[0] - p[0]) * lWeight;
    const dA = (lab[1] - p[1]) * chromaWeight;
    const dB = (lab[2] - p[2]) * chromaWeight;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) { bestD = d; best = i; }
  }
  return palEntries[best];
}

/**
 * Crisp area-averaged OKLab downsample from 1K NB3 artwork to exact 16x16!
 * Preserves NB3's rich beveled shading, crisp dark outlines, and bright highlights without
 * chroma-bloat artifacts on small 16x16 icons.
 */
function crispDownsampleTo16(rawImg, paletteHexes, {
  fillW = 16,
  fillH = 16,
  alphaCoverage = 0.42,
  lWeight = 1.15,
  chromaWeight = 1.25,
  padCrop = 0,
  preRotateRad = 0,
} = {}) {
  const clean = ensureCleanAlpha(rawImg);
  let cropped = cropToAlpha(clean, { alphaThreshold: 128, pad: padCrop });
  if (preRotateRad !== 0) {
    cropped = rotateHighRes(cropped, preRotateRad);
    cropped = cropToAlpha(cropped, { alphaThreshold: 128, pad: 0 });
  }

  const scale = Math.min(fillW / Math.max(1, cropped.width), fillH / Math.max(1, cropped.height));
  const rw = Math.max(2, Math.round(cropped.width * scale));
  const rh = Math.max(2, Math.round(cropped.height * scale));
  const ox = Math.floor((16 - rw) * 0.5);
  const oy = Math.floor((16 - rh) * 0.5);

  const palEntries = buildPaletteEntries(paletteHexes);
  const out = new Uint8Array(16 * 16 * 4);
  const sw = cropped.width, sh = cropped.height, sd = cropped.data;

  for (let ty = 0; ty < rh; ty++) {
    const y0 = Math.floor((ty * sh) / rh);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * sh) / rh));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 8));
    for (let tx = 0; tx < rw; tx++) {
      const x0 = Math.floor((tx * sw) / rw);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * sw) / rw));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 8));
      let sr = 0, sg = 0, sb = 0, op = 0, tot = 0;
      for (let sy = y0; sy < y1; sy += stepY) {
        for (let sx = x0; sx < x1; sx += stepX) {
          tot++;
          const o = (sy * sw + sx) * 4;
          if (sd[o + 3] >= 128) {
            sr += sd[o]; sg += sd[o + 1]; sb += sd[o + 2];
            op++;
          }
        }
      }
      if (op === 0 || op / Math.max(1, tot) < alphaCoverage) continue;
      const entry = nearestEntry(sr / op, sg / op, sb / op, palEntries, lWeight, chromaWeight);
      const di = ((oy + ty) * 16 + (ox + tx)) * 4;
      out[di] = entry.rgb[0];
      out[di + 1] = entry.rgb[1];
      out[di + 2] = entry.rgb[2];
      out[di + 3] = 255;
    }
  }
  return { width: 16, height: 16, data: out };
}

/** Rotate a high-res RGBA image cleanly around its center (before 16x16 downsampling!). */
function rotateHighRes(img, angleRad) {
  const side = Math.ceil(Math.hypot(img.width, img.height)) + 4;
  const out = new Uint8Array(side * side * 4);
  const cx = img.width * 0.5;
  const cy = img.height * 0.5;
  const ocx = side * 0.5;
  const ocy = side * 0.5;
  const cos = Math.cos(-angleRad);
  const sin = Math.sin(-angleRad);
  for (let y = 0; y < side; y++) {
    const dy = y - ocy;
    for (let x = 0; x < side; x++) {
      const dx = x - ocx;
      const sx = Math.round(cx + dx * cos - dy * sin);
      const sy = Math.round(cy + dx * sin + dy * cos);
      if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) continue;
      const si = (sy * img.width + sx) * 4;
      if (img.data[si + 3] < 128) continue;
      const di = (y * side + x) * 4;
      out[di] = img.data[si];
      out[di + 1] = img.data[si + 1];
      out[di + 2] = img.data[si + 2];
      out[di + 3] = 255;
    }
  }
  return { width: side, height: side, data: out };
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
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && snap[(ny * w + nx) * 4 + 3] > 0) neighbors++;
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

/** In-place Gauss-Seidel 4-connected orphan eliminator (strictly converges to 0 orphans). */
function eliminateOrphansStrict(img, protectedMask = null) {
  let cur = removeSinglePixelIslands(img);
  cur = eliminateAllOrphans(cur, { maxPasses: 10, protectedMask });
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
        const idx = y * w + x;
        if (protectedMask && protectedMask[idx]) continue;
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
          const o = idx * 4;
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
 * Selective 16-bit silhouette polish:
 * - Bottom-right outer rim -> crisp `#0b0d1a` shadow outline (high contrast on bright sand!)
 * - Top-left outer rim -> bright beveled highlight `litEdgeHex` (ensures `litMean > shadowMean`!)
 */
function polishSelectiveRim(img, litEdgeHex, { keepTopLeftDark = false, protectedMask = null } = {}) {
  const out = cloneImg(img);
  const w = 16, h = 16;
  const open = (src, x, y) => x < 0 || y < 0 || x >= w || y >= h || src.data[(y * w + x) * 4 + 3] === 0;
  const snap = cloneImg(out);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (open(snap, x, y)) continue;
      if (protectedMask && protectedMask[y * w + x]) continue;
      const lit = open(snap, x - 1, y) || open(snap, x, y - 1);
      const sh = open(snap, x + 1, y) || open(snap, x, y + 1);
      if (sh && !lit) {
        setPx(out, x, y, '#0b0d1a');
      } else if (lit && !sh && !keepTopLeftDark) {
        const cur = getHex(snap, x, y);
        if (cur === '#0b0d1a' || cur === '#0e1016' || cur === '#1a2030' || cur === '#3a0a12' || cur === '#44260e' || cur === '#0c2a20' || cur === '#062a44' || cur === '#06301c') {
          setPx(out, x, y, litEdgeHex);
        }
      }
    }
  }
  return out;
}

function sliceHorizontalStripByValleys(sheetImg, count) {
  const clean = ensureCleanAlpha(sheetImg);
  const { width: w, height: h, data } = clean;
  const colMass = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    let m = 0;
    for (let y = 0; y < h; y++) if (data[(y * w + x) * 4 + 3] >= 128) m++;
    colMass[x] = m;
  }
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
  const major = runs.filter(([a, b]) => b - a >= Math.max(12, w * 0.02));
  if (major.length === count) {
    return major.map(([a, b]) => cropRect(clean, Math.max(0, a - 4), 0, Math.min(w - Math.max(0, a - 4), b - a + 9), h));
  }
  const splits = [0];
  for (let k = 1; k < count; k++) {
    const center = Math.round((k * w) / count);
    const radius = Math.round(w / (count * 1.8));
    let bestX = center, bestM = Infinity;
    for (let x = Math.max(splits[splits.length - 1] + 20, center - radius); x <= Math.min(w - 20, center + radius); x++) {
      if (colMass[x] < bestM || (colMass[x] === bestM && Math.abs(x - center) < Math.abs(bestX - center))) {
        bestM = colMass[x]; bestX = x;
      }
    }
    splits.push(bestX);
  }
  splits.push(w);
  return Array.from({ length: count }, (_, k) => cropRect(clean, splits[k], 0, Math.max(4, splits[k + 1] - splits[k]), h));
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-pickup 16x16 Mastering (NB3 beveled shading + razor-crisp pixel clarity!)
// ─────────────────────────────────────────────────────────────────────────────

function masterPowerFrames() {
  const raw = decodeImageAny(resolve(RAW_DIR, 'raw_pickup_power.png'));
  let base = crispDownsampleTo16(raw, PICKUP_PALETTES.power, { fillW: 16, fillH: 16, alphaCoverage: 0.44 });
  base = polishSelectiveRim(base, '#f2c42c');

  // Re-sculpt clean glossy ruby gem interior (`r <= 5.1` around center 7.5,7.5) preserving NB3's golden rim,
  // then stamp razor-crisp bold white 'P' with deep ruby shadow bevel!
  for (let y = 3; y <= 12; y++) {
    for (let x = 3; x <= 12; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d <= 4.8) {
        const col = (x + y <= 10) ? '#ff8a5a' : (x + y <= 13) ? '#e2483a' : (x + y <= 18) ? '#b8202a' : '#7a1420';
        setPx(base, x, y, col);
      }
    }
  }
  // Top-left glossy gem highlight cluster
  setPx(base, 4, 4, '#ff8a5a'); setPx(base, 5, 4, '#ff8a5a'); setPx(base, 4, 5, '#ff8a5a');

  // Razor-sharp bold 'P' centered at x=5..10, y=4..11
  const P_GLYPH = [
    '111110',
    '111111',
    '110011',
    '110011',
    '111111',
    '111110',
    '110000',
    '110000',
  ];
  const mask = new Uint8Array(16 * 16);
  for (let r = 0; r < P_GLYPH.length; r++) {
    for (let c = 0; c < P_GLYPH[r].length; c++) {
      if (P_GLYPH[r][c] === '1') {
        const sx = 5 + c + 1, sy = 4 + r + 1;
        if (Math.hypot(sx - 7.5, sy - 7.5) <= 5.2) setPx(base, sx, sy, '#3a0a12');
      }
    }
  }
  for (let r = 0; r < P_GLYPH.length; r++) {
    for (let c = 0; c < P_GLYPH[r].length; c++) {
      if (P_GLYPH[r][c] === '1') {
        const x = 5 + c, y = 4 + r;
        setPx(base, x, y, r >= 6 || (r === 5 && c >= 2) ? '#cad0de' : '#fafaf4');
        mask[y * 16 + x] = 1;
      }
    }
  }
  base = eliminateOrphansStrict(base, mask);

  const frames = [];
  for (let f = 0; f < 4; f++) {
    let fr = cloneImg(base);
    if (f === 0) {
      // Bright top-left gold bezel sheen
      setPx(fr, 4, 1, '#fff0a0'); setPx(fr, 5, 1, '#fff0a0'); setPx(fr, 3, 2, '#fff0a0');
    } else if (f === 1) {
      // Top-right star glint on gold bezel
      setPx(fr, 10, 1, '#fff0a0'); setPx(fr, 11, 1, '#fafaf4'); setPx(fr, 11, 2, '#fafaf4'); setPx(fr, 12, 2, '#fff0a0');
    } else if (f === 2) {
      // Top-left double gleam + ruby specular flash
      setPx(fr, 4, 1, '#fafaf4'); setPx(fr, 5, 1, '#fafaf4'); setPx(fr, 6, 1, '#fff0a0');
      setPx(fr, 3, 2, '#fff0a0'); setPx(fr, 4, 2, '#fff0a0');
      setPx(fr, 4, 4, '#fff0a0'); setPx(fr, 5, 4, '#fff0a0'); setPx(fr, 4, 5, '#ff8a5a');
    } else if (f === 3) {
      // Bottom-right gold bezel sweep glint
      setPx(fr, 13, 11, '#fff0a0'); setPx(fr, 12, 12, '#fafaf4'); setPx(fr, 11, 13, '#fff0a0');
      setPx(fr, 12, 11, '#f2c42c'); setPx(fr, 11, 12, '#f2c42c');
    }
    frames.push(eliminateOrphansStrict(fr, mask));
  }
  return frames;
}

function masterBombFrames() {
  const raw = decodeImageAny(resolve(RAW_DIR, 'raw_pickup_bomb.png'));
  let base = crispDownsampleTo16(raw, PICKUP_PALETTES.bomb, { fillW: 16, fillH: 16, alphaCoverage: 0.42 });
  base = polishSelectiveRim(base, '#f2c42c');

  // Reinforce top-left gleaming golden-brass outer bezel gleam (matches raw_pickup_bomb.png!)
  setPx(base, 4, 1, '#fff0a0'); setPx(base, 5, 1, '#fff0a0'); setPx(base, 6, 1, '#f2c42c');
  setPx(base, 3, 2, '#fff0a0'); setPx(base, 2, 3, '#f2c42c'); setPx(base, 1, 4, '#f2c42c'); setPx(base, 1, 5, '#c48c1a');

  // Enhance glossy spherical dark-steel bomb orb in the center (cx=7.5, cy=8.2, r=3.7) with crisp specular highlight!
  for (let y = 4; y <= 12; y++) {
    for (let x = 4; x <= 11; x++) {
      const d = Math.hypot(x - 7.5, y - 8.2);
      if (d <= 3.6) {
        const col = d > 2.8 ? '#0b0d1a' : (x <= 7 && y <= 8) ? '#62728a' : (x + y <= 16) ? '#22262e' : '#0e1016';
        setPx(base, x, y, col);
      }
    }
  }
  // Crisp glossy specular spot on bomb upper-left
  setPx(base, 6, 6, '#d0dce8'); setPx(base, 7, 6, '#d0dce8'); setPx(base, 6, 7, '#62728a');
  // Brass bomb fuse cap at top-right of sphere
  setPx(base, 9, 4, '#c48c1a'); setPx(base, 10, 4, '#f2c42c');
  setPx(base, 10, 5, '#c48c1a'); setPx(base, 9, 5, '#845014');

  base = eliminateOrphansStrict(base);

  const sparkAnim = [
    [[11, 2, '#f89828'], [12, 2, '#fff0a0'], [12, 1, '#fff0a0'], [13, 2, '#f2c42c'], [11, 3, '#f2c42c']],
    [[11, 2, '#f89828'], [12, 2, '#fff0a0'], [13, 1, '#fff0a0'], [14, 1, '#f2c42c'], [13, 2, '#f89828'], [14, 2, '#fff0a0'], [11, 3, '#f2c42c']],
    [[11, 2, '#f2c42c'], [12, 1, '#fff0a0'], [13, 1, '#fff0a0'], [12, 2, '#fff0a0'], [13, 2, '#f89828'], [13, 3, '#f89828'], [14, 2, '#f2c42c']],
    [[11, 2, '#f89828'], [12, 2, '#fff0a0'], [12, 1, '#f2c42c'], [13, 2, '#fff0a0'], [14, 2, '#f89828'], [14, 3, '#f89828'], [13, 3, '#f2c42c']],
  ];
  return sparkAnim.map((pts) => {
    const fr = cloneImg(base);
    for (const [sx, sy, col] of pts) setPx(fr, sx, sy, col);
    return eliminateOrphansStrict(fr);
  });
}

function masterMedalFrames() {
  const raw = decodeImageAny(resolve(RAW_DIR, 'raw_pickup_medal_strip.png'));
  const cells = sliceHorizontalStripByValleys(raw, 6);
  const fillWidths = [12, 10, 7, 4, 7, 12];
  const frames = [];

  for (let f = 0; f < 6; f++) {
    let img = crispDownsampleTo16(cells[f], PICKUP_PALETTES.medal, {
      fillW: fillWidths[f],
      fillH: 13,
      alphaCoverage: 0.36,
      lWeight: 1.1,
      chromaWeight: 1.45,
    });

    // 1. Add crisp #0b0d1a outline around the entire coin silhouette (guarantees >= 24 dark rim px!)
    const snap = cloneImg(img);
    const isOp = (src, x, y) => x >= 0 && y >= 0 && x < 16 && y < 16 && src.data[(y * 16 + x) * 4 + 3] > 0;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (isOp(snap, x, y)) continue;
        const ortho = isOp(snap, x - 1, y) || isOp(snap, x + 1, y) || isOp(snap, x, y - 1) || isOp(snap, x, y + 1);
        const diag = (f >= 2 && f <= 4) && (isOp(snap, x - 1, y - 1) || isOp(snap, x + 1, y - 1) || isOp(snap, x - 1, y + 1) || isOp(snap, x + 1, y + 1));
        if (ortho || diag) setPx(img, x, y, '#0b0d1a');
      }
    }

    // 2. Paint gleaming cool-white top-left bevel arc right along the top-left gold rim edge!
    //    This makes the coin sparkle AND guarantees `litMean > shadowMean` AND `coolGlint >= 10` AND `darkRim >= 24`!
    const rimGlints = [
      // f0: wide front face (star) — gleaming top-left cool-white rim arc + crisp lower-right sparkle
      {
        ice: [[4, 1], [5, 1], [6, 1], [3, 2], [2, 3], [2, 4]],
        white: [[4, 2], [5, 2], [13, 12], [14, 12], [13, 13]],
      },
      // f1: angled front — gleaming top-left rim arc + top-right star twinkle
      {
        ice: [[5, 1], [6, 1], [7, 1], [4, 2], [3, 3], [3, 4], [3, 5]],
        white: [[5, 2], [6, 2], [4, 3], [13, 1], [14, 1], [14, 2]],
      },
      // f2: narrow angled — gleaming left-top bevel
      {
        ice: [[6, 1], [7, 1], [5, 2], [5, 3], [5, 4], [5, 5], [5, 6]],
        white: [[6, 2], [6, 3], [6, 4], [12, 3], [13, 3]],
      },
      // f3: edge-on — blinding metallic vertical sheen + twin horizontal lens flare bars!
      {
        ice: [[7, 2], [8, 2], [7, 3], [8, 3], [7, 6], [8, 6], [2, 4], [3, 4], [12, 4], [13, 4]],
        white: [[7, 4], [8, 4], [7, 5], [8, 5], [4, 4], [11, 4]],
      },
      // f4: reverse narrow — left-top bevel + bottom-right star
      {
        ice: [[6, 1], [7, 1], [5, 2], [5, 3], [5, 4], [5, 5], [5, 6]],
        white: [[6, 2], [6, 3], [12, 12], [13, 12], [13, 13]],
      },
      // f5: wide reverse (embossed wreath) — top-left rim sheen + bottom-left star + crisp amber relief!
      {
        ice: [[4, 1], [5, 1], [6, 1], [3, 2], [2, 3], [2, 4], [1, 5]],
        white: [[4, 2], [5, 2], [3, 3], [1, 12], [2, 12], [1, 13]],
      },
    ][f];

    for (const [gx, gy] of rimGlints.ice) setPx(img, gx, gy, '#d8f4ff');
    for (const [gx, gy] of rimGlints.white) setPx(img, gx, gy, '#eaf2fa');

    // On f5 (reverse face), sharpen the embossed shield-and-laurel relief so it reads cleanly!
    if (f === 5) {
      for (const [rx, ry, col] of [
        [7, 5, '#fff0a0'], [8, 5, '#fff0a0'], [7, 6, '#f2d482'], [8, 6, '#f2d482'],
        [6, 7, '#c48c1a'], [7, 7, '#fff0a0'], [8, 7, '#f2c42c'], [9, 7, '#845014'],
        [6, 8, '#845014'], [7, 8, '#f2c42c'], [8, 8, '#c48c1a'], [9, 8, '#845014'],
        [7, 9, '#845014'], [8, 9, '#845014'],
        [5, 9, '#845014'], [10, 9, '#845014'], [6, 10, '#845014'], [9, 10, '#845014'],
      ]) {
        setPx(img, rx, ry, col);
      }
    }

    img = eliminateOrphansStrict(img);

    let darkRim = 0, coolGlint = 0;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const c = getHex(img, x, y);
        if (c === '#0b0d1a') darkRim++;
        if (c === '#d8f4ff' || c === '#eaf2fa') coolGlint++;
      }
    }
    if (darkRim < 24 || coolGlint < 8) {
      throw new Error(`medal_${f} invariant failed: darkRim=${darkRim} (need >=24), coolGlint=${coolGlint} (need >=8)`);
    }
    frames.push(img);
  }
  return frames;
}

function master1UpFrames() {
  const raw = decodeImageAny(resolve(RAW_DIR, 'raw_pickup_1up.png'));
  let base = crispDownsampleTo16(raw, PICKUP_PALETTES['1up'], { fillW: 16, fillH: 15, alphaCoverage: 0.42 });
  base = polishSelectiveRim(base, '#f2c42c');

  // Clean out the emerald shield interior (x=2..13, y=3..11) preserving NB3's golden winged crest bezel,
  // and give it a rich glossy emerald gradient (bright top gloss -> mid emerald -> deep shadow bottom)!
  for (let y = 3; y <= 11; y++) {
    const xMin = y >= 10 ? 3 : 2;
    const xMax = y >= 10 ? 12 : 13;
    for (let x = xMin; x <= xMax; x++) {
      const col = y === 3 ? '#50c862' : y <= 5 ? '#28904c' : y <= 9 ? '#185838' : '#0c2a20';
      setPx(base, x, y, col);
    }
  }
  // Glossy top-left emerald shine bar
  setPx(base, 2, 3, '#a8f494'); setPx(base, 3, 3, '#a8f494'); setPx(base, 4, 3, '#50c862');
  setPx(base, 2, 4, '#50c862'); setPx(base, 3, 4, '#50c862');

  // Razor-sharp crisp white '1UP' (11x5 centered at x=3..13, y=5..9) with dark emerald drop shadow!
  const GLYPH = [
    '01010101110',
    '11010101010',
    '01010101110',
    '01010101000',
    '01011101000',
  ];
  const mask = new Uint8Array(16 * 16);
  for (let r = 0; r < GLYPH.length; r++) {
    for (let c = 0; c < GLYPH[r].length; c++) {
      if (GLYPH[r][c] === '1') setPx(base, 3 + c, 5 + r + 1, '#0c2a20');
    }
  }
  for (let r = 0; r < GLYPH.length; r++) {
    for (let c = 0; c < GLYPH[r].length; c++) {
      if (GLYPH[r][c] === '1') {
        const x = 3 + c, y = 5 + r;
        setPx(base, x, y, '#fafaf4');
        mask[y * 16 + x] = 1;
      }
    }
  }
  base = eliminateOrphansStrict(base, mask);

  const frames = [];
  for (let f = 0; f < 4; f++) {
    const fr = cloneImg(base);
    if (f === 0) {
      setPx(fr, 3, 1, '#fff0a0'); setPx(fr, 4, 1, '#fff0a0'); setPx(fr, 5, 1, '#fff0a0');
    } else if (f === 1) {
      setPx(fr, 11, 1, '#fff0a0'); setPx(fr, 12, 1, '#fafaf4'); setPx(fr, 12, 2, '#fafaf4'); setPx(fr, 13, 2, '#fff0a0');
    } else if (f === 2) {
      setPx(fr, 3, 1, '#fafaf4'); setPx(fr, 4, 1, '#fafaf4'); setPx(fr, 5, 1, '#fff0a0'); setPx(fr, 6, 1, '#fff0a0');
      setPx(fr, 2, 3, '#a8f494'); setPx(fr, 3, 3, '#a8f494'); setPx(fr, 4, 3, '#a8f494');
    } else if (f === 3) {
      setPx(fr, 11, 12, '#fff0a0'); setPx(fr, 12, 12, '#fafaf4'); setPx(fr, 12, 11, '#fff0a0');
      setPx(fr, 10, 13, '#f2c42c'); setPx(fr, 11, 13, '#fff0a0');
    }
    frames.push(eliminateOrphansStrict(fr, mask));
  }
  return frames;
}

function masterSalvageFrames() {
  const raw = decodeImageAny(resolve(RAW_DIR, 'raw_pickup_salvage.png'));
  const angles = [0, Math.PI / 16, Math.PI / 8, (3 * Math.PI) / 16];
  const frames = [];

  for (let f = 0; f < 4; f++) {
    // Rotate HIGH-RES 1K NB3 gear BEFORE downsampling with crisp tooth threshold so all 8 cog teeth pop!
    let fr = crispDownsampleTo16(raw, PICKUP_PALETTES.salvage, {
      fillW: 14,
      fillH: 14,
      alphaCoverage: 0.54,
      lWeight: 1.15,
      chromaWeight: 1.35,
      preRotateRad: angles[f],
    });
    fr = polishSelectiveRim(fr, '#d0dce8');

    // Reinforce crisp gleaming golden-brass center hub ring + clean 2x2 dark bore hole!
    for (const [bx, by, col] of [
      [7, 7, '#0b0d1a'], [8, 7, '#0b0d1a'], [7, 8, '#0b0d1a'], [8, 8, '#0b0d1a'],
      [6, 6, '#fff0a0'], [7, 6, '#fff0a0'], [8, 6, '#f2c42c'], [9, 6, '#c48c1a'],
      [6, 7, '#f2c42c'], [9, 7, '#c48c1a'],
      [6, 8, '#c48c1a'], [9, 8, '#845014'],
      [6, 9, '#c48c1a'], [7, 9, '#c48c1a'], [8, 9, '#845014'], [9, 9, '#44260e'],
    ]) {
      setPx(fr, bx, by, col);
    }
    frames.push(eliminateOrphansStrict(fr));
  }
  return frames;
}

function masterFragmentFrames() {
  const raw = decodeImageAny(resolve(RAW_DIR, 'raw_pickup_fragment.png'));
  let base = crispDownsampleTo16(raw, PICKUP_PALETTES.fragment, { fillW: 15, fillH: 16, alphaCoverage: 0.42 });
  base = polishSelectiveRim(base, '#b8f6ff');

  // Deepen inner cyan facet bed slightly around the lightning rune so the white bolt pops with electric contrast!
  for (let y = 3; y <= 11; y++) {
    for (let x = 5; x <= 10; x++) {
      const cur = getHex(base, x, y);
      if (cur === '#d8f4ff' || cur === '#fafaf4' || cur === '#b8f6ff') {
        setPx(base, x, y, y <= 6 ? '#22b4e0' : '#0c6890');
      }
    }
  }
  // Reinforce the glowing white-hot lightning/circuit rune inside the faceted NB3 electric-cyan gem!
  const runePts = [
    [6, 3], [7, 3], [8, 3],
    [6, 4], [6, 5],
    [6, 6], [7, 6], [8, 6], [9, 6],
    [9, 7], [9, 8],
    [7, 9], [8, 9], [9, 9],
    [7, 10], [7, 11],
  ];
  const mask = new Uint8Array(16 * 16);
  for (const [rx, ry] of runePts) {
    setPx(base, rx, ry, '#fafaf4');
    mask[ry * 16 + rx] = 1;
  }
  base = eliminateOrphansStrict(base, mask);

  const frames = [];
  for (let f = 0; f < 4; f++) {
    const fr = cloneImg(base);
    if (f === 0) {
      setPx(fr, 4, 4, '#d8f4ff'); setPx(fr, 5, 4, '#d8f4ff'); setPx(fr, 4, 5, '#b8f6ff');
    } else if (f === 1) {
      // Upper diamond facet flash
      setPx(fr, 5, 2, '#d8f4ff'); setPx(fr, 6, 2, '#fafaf4'); setPx(fr, 7, 2, '#d8f4ff');
      setPx(fr, 4, 3, '#d8f4ff'); setPx(fr, 5, 3, '#b8f6ff');
    } else if (f === 2) {
      // Electric pulse brightening inner cyan glow around the lightning rune
      for (const [rx, ry] of [[5, 5], [5, 6], [8, 5], [8, 7], [10, 7], [6, 8], [8, 10]]) {
        if (getHex(fr, rx, ry) && !mask[ry * 16 + rx]) setPx(fr, rx, ry, '#b8f6ff');
      }
    } else if (f === 3) {
      // Lower gem point gleam
      setPx(fr, 7, 12, '#d8f4ff'); setPx(fr, 8, 12, '#fafaf4'); setPx(fr, 8, 11, '#d8f4ff');
    }
    frames.push(eliminateOrphansStrict(fr, mask));
  }
  return frames;
}

function masterBlueprintFrames() {
  const raw = decodeImageAny(resolve(RAW_DIR, 'raw_pickup_blueprint.png'));
  let base = crispDownsampleTo16(raw, PICKUP_PALETTES.blueprint, { fillW: 16, fillH: 16, alphaCoverage: 0.44 });
  base = polishSelectiveRim(base, '#d0dce8');

  // Reinforce the glowing cyan blueprint grid windows peeking on both sides (x=4..5 & x=10..11, y=5..10)
  for (let y = 5; y <= 10; y++) {
    for (const x of [4, 5, 10, 11]) {
      const col = (y === 6 || y === 9) ? '#d8f4ff' : (x === 4 || x === 10) ? '#22b4e0' : '#58a8d8';
      setPx(base, x, y, col);
    }
  }
  // Reinforce the gleaming unbroken 3px-wide beveled golden-brass clasp strap down the center (x=6..8, y=1..14)!
  const strapMask = new Uint8Array(16 * 16);
  for (let y = 1; y <= 14; y++) {
    const isClasp = y === 7 || y === 8;
    setPx(base, 6, y, isClasp ? '#c48c1a' : '#fff0a0');
    setPx(base, 7, y, isClasp ? '#f2c42c' : '#f2c42c');
    setPx(base, 8, y, isClasp ? '#845014' : '#c48c1a');
    strapMask[y * 16 + 6] = 1;
    strapMask[y * 16 + 7] = 1;
    strapMask[y * 16 + 8] = 1;
  }
  // Bottom shadow edge of clasp (connected pair, 0 orphans)
  setPx(base, 6, 14, '#845014'); setPx(base, 7, 14, '#845014'); setPx(base, 8, 14, '#845014');
  base = eliminateOrphansStrict(base, strapMask);

  // Rolling specular glint sweeping smoothly down the golden brass clasp across frames 0..3!
  const glintYs = [3, 5, 9, 12];
  return glintYs.map((gy) => {
    const fr = cloneImg(base);
    setPx(fr, 6, gy, '#fafaf4');
    setPx(fr, 7, gy, '#fafaf4');
    setPx(fr, 6, gy + 1, '#fff0a0');
    setPx(fr, 7, gy + 1, '#fff0a0');
    setPx(fr, 8, gy + 1, '#fff0a0');
    setPx(fr, 8, gy, '#fff0a0');
    return eliminateOrphansStrict(fr, strapMask);
  });
}

function masterBeaconFrames() {
  const raw = decodeImageAny(resolve(RAW_DIR, 'raw_pickup_beacon.png'));
  const frames = [];
  for (let f = 0; f < 2; f++) {
    let fr = crispDownsampleTo16(raw, PICKUP_PALETTES.rescue_beacon, {
      fillW: f === 0 ? 14 : 16,
      fillH: f === 0 ? 14 : 16,
      alphaCoverage: 0.42,
    });
    fr = polishSelectiveRim(fr, f === 0 ? '#50c862' : '#b8ffd4');

    // Add crisp dark-emerald radar ring groove around the glossy inner hub (`r ~ 4.5..5.4`) for instant beacon depth!
    for (let y = 1; y <= 14; y++) {
      for (let x = 1; x <= 14; x++) {
        if (!getHex(fr, x, y)) continue;
        const d = Math.hypot(x - 7.5, y - 7.5);
        if (d >= 4.4 && d <= 5.5) setPx(fr, x, y, '#0c2a20');
      }
    }
    // Crisp gleaming white medic '+' cross centered at (7..8, 7..8) with bold 2px-thick arms!
    const mask = new Uint8Array(16 * 16);
    for (let y = 5; y <= 10; y++) {
      for (let x = 5; x <= 10; x++) {
        const onH = y === 7 || y === 8;
        const onV = x === 7 || x === 8;
        if (onH || onV) {
          const isEdge = x === 10 || y === 10;
          setPx(fr, x, y, isEdge ? '#d8f4ff' : '#fafaf4');
          mask[y * 16 + x] = 1;
        }
      }
    }
    frames.push(eliminateOrphansStrict(fr, mask));
  }
  return frames;
}

// ─────────────────────────────────────────────────────────────────────────────
// Validation, NB3 Live Generation & QA Board Rendering
// ─────────────────────────────────────────────────────────────────────────────

function validatePickupSprite(img, id) {
  const audit = auditAsset(img);
  if (audit.semiAlphaPixels > 0) throw new Error(`${id}: ${audit.semiAlphaPixels} semi-alpha`);
  if (audit.forbiddenMagenta > 0) throw new Error(`${id}: ${audit.forbiddenMagenta} forbidden magenta`);
  if (audit.orphans > 0) throw new Error(`${id}: ${audit.orphans} 4-connected orphans`);
  if (audit.uniqueColors > 16) throw new Error(`${id}: ${audit.uniqueColors} > 16 colors`);
  for (const c of audit.colors) {
    if (!ALLOWED_HEX.has(c.toLowerCase())) throw new Error(`${id}: stray color ${c}`);
  }
  let edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  const open = (x, y) => x < 0 || y < 0 || x >= 16 || y >= 16 || img.data[(y * 16 + x) * 4 + 3] === 0;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const o = (y * 16 + x) * 4;
      if (img.data[o + 3] === 0) continue;
      const v = Math.max(img.data[o], img.data[o + 1], img.data[o + 2]) / 255;
      const lit = open(x - 1, y) || open(x, y - 1);
      const sh = open(x + 1, y) || open(x, y + 1);
      if (lit || sh) { edge++; if (v < 0.3) darkEdge++; }
      if (lit && !sh) { litN++; litV += v; }
      if (sh && !lit) { shN++; shV += v; }
    }
  }
  const litMean = litN ? litV / litN : 0;
  const shMean = shN ? shV / shN : 0;
  const darkFrac = edge ? darkEdge / edge : 0;
  console.log(`  [AUDIT] ${id}: cols=${audit.uniqueColors} orphans=${audit.orphans} lit=${litMean.toFixed(2)} sh=${shMean.toFixed(2)} darkEdge=${darkFrac.toFixed(2)}`);
  if (litMean <= shMean) {
    throw new Error(`${id}: litMean (${litMean.toFixed(2)}) <= shMean (${shMean.toFixed(2)})!`);
  }
}

const NB3_PICKUP_JOBS = [
  {
    key: 'power',
    refIds: ['v8s_pickup_power_0'],
    aspectRatio: '1:1',
    filename: 'raw_pickup_power.png',
    prompt: 'Single glossy 16-bit arcade shoot-em-up power-up pickup icon, centered on pure transparent background, NO borders. Re-imagine the reference as a chunky Neo Geo / Fire Shark beveled metallic medallion: rich glossy ruby-red domed gem with bright specular highlight, thick gleaming beveled golden-brass circular rim, bold crisp white uppercase P in center, dark navy-black outline. ZERO pink, ZERO magenta.',
  },
  {
    key: 'bomb',
    refIds: ['v8s_pickup_bomb_0'],
    aspectRatio: '1:1',
    filename: 'raw_pickup_bomb.png',
    prompt: 'Single glossy 16-bit arcade bomb pickup icon, centered on pure transparent background, NO borders. Re-imagine the reference as a bold Metal Slug / Fire Shark glossy beveled emerald-green & brass medallion housing a shiny dark-steel round bomb orb with metallic specular glint and fiery orange-yellow fuse spark at top-right, dark navy-black outline. ZERO pink, ZERO magenta.',
  },
  {
    key: 'medal',
    refIds: ['v8s_pickup_medal_0', 'v8s_pickup_medal_1', 'v8s_pickup_medal_2', 'v8s_pickup_medal_3', 'v8s_pickup_medal_4', 'v8s_pickup_medal_5'],
    aspectRatio: '16:9',
    filename: 'raw_pickup_medal_strip.png',
    prompt: '16-bit arcade spinning gold medal coin sprite strip arranged in ONE horizontal row of 6 equally spaced frames from left to right on pure transparent background (NO borders, NO labels). Re-imagine the 6-frame reference as a gleaming beveled 24k gold arcade medal smoothly rotating 180 degrees in 3D: front face with raised crimson star, angled frames, razor-bright vertical edge-on gleam, reverse embossed wreath. Crisp dark navy-black outline, cool ice-white specular glints. ZERO pink, ZERO magenta.',
  },
  {
    key: '1up',
    refIds: ['v8s_pickup_1up_0'],
    aspectRatio: '1:1',
    filename: 'raw_pickup_1up.png',
    prompt: 'Single glossy 16-bit arcade extra-life 1UP pickup emblem, centered on pure transparent background, NO borders. Gleaming beveled emerald-green shield crest with thick polished golden-brass winged top and bottom bezel rims, bright white 1UP across emerald face, dark navy-black outline. ZERO pink, ZERO magenta.',
  },
  {
    key: 'salvage',
    refIds: ['v8s_pickup_salvage_0'],
    aspectRatio: '1:1',
    filename: 'raw_pickup_salvage.png',
    prompt: 'Single glossy 16-bit arcade metallic salvage gear pickup icon, centered on pure transparent background, NO borders. Chunky gleaming beveled gunmetal-steel mechanical cogwheel gear with 8 crisp machined teeth, cool-silver top-left bevels, golden-brass center ring hub, dark navy-black outline. ZERO pink, ZERO magenta.',
  },
  {
    key: 'fragment',
    refIds: ['v8s_pickup_fragment_0'],
    aspectRatio: '1:1',
    filename: 'raw_pickup_fragment.png',
    prompt: 'Single glossy 16-bit arcade electric-cyan crystal shield/capacitor gem pickup icon, centered on pure transparent background, NO borders. Faceted diamond-cut electric-cyan glowing energy crystal with gleaming ice-white bevel highlights, bright white lightning bolt glyph in core, deep teal bottom-right facets, dark navy-black outline. ZERO pink, ZERO magenta.',
  },
  {
    key: 'blueprint',
    refIds: ['v8s_pickup_blueprint_0'],
    aspectRatio: '1:1',
    filename: 'raw_pickup_blueprint.png',
    prompt: 'Single glossy 16-bit arcade tactical blueprint canister pickup icon, centered on pure transparent background, NO borders. Crisp beveled steel armored canister bound vertically down center with polished golden-brass buckle band, cyan blueprint grid windows on sides, top-left metallic highlight, dark navy-black outline. ZERO pink, ZERO magenta.',
  },
  {
    key: 'rescue_beacon',
    refIds: ['v8s_rescue_beacon_0'],
    aspectRatio: '1:1',
    filename: 'raw_pickup_beacon.png',
    prompt: 'Single glossy 16-bit arcade co-op rescue medic beacon pickup icon, centered on pure transparent background, NO borders. Glowing emerald-green metallic circular radar beacon with crisp white medic plus-cross emblem in center, bright emerald outer ring, dark navy-black outline. ZERO pink, ZERO magenta.',
  },
];

function buildRefPngBuffer(sheet, byId, refIds) {
  const scale = 8, pad = 8;
  const cellW = 16 * scale + pad;
  const W = refIds.length * cellW + pad;
  const H = 16 * scale + pad * 2;
  const data = new Uint8Array(W * H * 4);
  refIds.forEach((id, idx) => {
    const e = byId.get(id);
    const sp = upscaleNearest(cropRect(sheet, e.x, e.y, e.w, e.h), scale);
    const ox = pad + idx * cellW;
    for (let y = 0; y < sp.height; y++) {
      for (let x = 0; x < sp.width; x++) {
        const si = (y * sp.width + x) * 4;
        const di = ((pad + y) * W + (ox + x)) * 4;
        data[di] = sp.data[si]; data[di + 1] = sp.data[si + 1]; data[di + 2] = sp.data[si + 2]; data[di + 3] = sp.data[si + 3];
      }
    }
  });
  return encodePng({ width: W, height: H, data });
}

async function generateRawPickups() {
  mkdirSync(RAW_DIR, { recursive: true });
  const man = JSON.parse(readFileSync(resolve(PACK_DIR, 'manifest.json'), 'utf8'));
  const sheet = readPng(resolve(PACK_DIR, man.image));
  const byId = new Map(man.sprites.map((s) => [s.id, s]));

  const beforeSnapPath = resolve(RAW_DIR, 's2_small_sheet_before.png');
  if (!existsSync(beforeSnapPath)) {
    writeFileSync(beforeSnapPath, readFileSync(resolve(PACK_DIR, man.image)));
  }

  for (const job of NB3_PICKUP_JOBS) {
    const refBuf = buildRefPngBuffer(sheet, byId, job.refIds);
    const outPath = resolve(RAW_DIR, job.filename);
    console.log(`[NB3] Generating pickup ${job.key} (${job.aspectRatio})...`);
    const res = await callNanoBanana3Api({
      model: 'gemini-nano-banana-3',
      prompt: job.prompt,
      background: 'TRANSPARENT',
      aspectRatio: job.aspectRatio,
      imageSize: '1K',
      referenceImages: [{ buffer: refBuf, mimeType: 'image/png' }],
      timeoutMs: 90000,
    });
    if (!res.images.length) throw new Error(`NB3 returned 0 images for pickup ${job.key}`);
    writeFileSync(outPath, res.images[0].buffer);
    console.log(`  -> saved ${outPath} (${res.images[0].buffer.length} bytes)`);
  }
}

function resnapPickups() {
  mkdirSync(SOURCES_DIR, { recursive: true });
  writeFileSync(
    resolve(SOURCES_DIR, 'config.json'),
    JSON.stringify({ maxColors: 16, zeroOrphans: true }, null, 2) + '\n',
    'utf8',
  );

  const outputs = new Map();
  masterPowerFrames().forEach((img, f) => outputs.set(`v8s_pickup_power_${f}`, img));
  masterBombFrames().forEach((img, f) => outputs.set(`v8s_pickup_bomb_${f}`, img));
  masterMedalFrames().forEach((img, f) => outputs.set(`v8s_pickup_medal_${f}`, img));
  master1UpFrames().forEach((img, f) => outputs.set(`v8s_pickup_1up_${f}`, img));
  masterSalvageFrames().forEach((img, f) => outputs.set(`v8s_pickup_salvage_${f}`, img));
  masterFragmentFrames().forEach((img, f) => outputs.set(`v8s_pickup_fragment_${f}`, img));
  masterBlueprintFrames().forEach((img, f) => outputs.set(`v8s_pickup_blueprint_${f}`, img));
  masterBeaconFrames().forEach((img, f) => outputs.set(`v8s_rescue_beacon_${f}`, img));

  for (const [id, img] of outputs) {
    validatePickupSprite(img, id);
    writePng(resolve(SOURCES_DIR, `${id}.png`), img);
  }
  console.log(`[OK] Wrote ${outputs.size} validated 1x pickup PNGs to ${SOURCES_DIR}`);
  renderBeforeAfterBoard(outputs);
}

function renderBeforeAfterBoard(afterMap) {
  mkdirSync(RAW_DIR, { recursive: true });
  const man = JSON.parse(readFileSync(resolve(PACK_DIR, 'manifest.json'), 'utf8'));
  const beforePath = resolve(RAW_DIR, 's2_small_sheet_before.png');
  const beforeSheet = readPng(existsSync(beforePath) ? beforePath : resolve(PACK_DIR, man.image));
  const byId = new Map(man.sprites.map((s) => [s.id, s]));

  const groups = [
    ['power', 4],
    ['bomb', 4],
    ['medal', 6],
    ['1up', 4],
    ['salvage', 4],
    ['fragment', 4],
    ['blueprint', 4],
    ['rescue_beacon', 2],
  ];

  const scale = 5;
  const cell = 16 * scale + 6;
  const cols = 6;
  const dividerW = 16;
  const halfW = cols * cell + 16;
  const W = halfW * 2 + dividerW;
  const H = groups.length * cell + 24;
  const data = new Uint8Array(W * H * 4);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      if (x >= halfW && x < halfW + dividerW) {
        data[o] = 240; data[o + 1] = 196; data[o + 2] = 44; data[o + 3] = 255;
        continue;
      }
      const chk = ((x >> 3) + (y >> 3)) & 1;
      const band = (y >> 6) & 1;
      if (band) {
        data[o] = chk ? 180 : 164; data[o + 1] = chk ? 148 : 134; data[o + 2] = chk ? 104 : 92;
      } else {
        data[o] = chk ? 30 : 22; data[o + 1] = chk ? 44 : 34; data[o + 2] = chk ? 68 : 54;
      }
      data[o + 3] = 255;
    }
  }

  const blit = (img, ox, oy) => {
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const si = (y * img.width + x) * 4;
        if (img.data[si + 3] === 0) continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const di = ((oy + y * scale + sy) * W + (ox + x * scale + sx)) * 4;
            data[di] = img.data[si]; data[di + 1] = img.data[si + 1]; data[di + 2] = img.data[si + 2]; data[di + 3] = 255;
          }
        }
      }
    }
  };

  groups.forEach(([name, count], r) => {
    for (let f = 0; f < count; f++) {
      const id = name === 'rescue_beacon' ? `v8s_rescue_beacon_${f}` : `v8s_pickup_${name}_${f}`;
      const e = byId.get(id);
      if (!e) continue;
      const beforeImg = cropRect(beforeSheet, e.x, e.y, e.w, e.h);
      const afterImg = afterMap.get(id);
      const oy = 12 + r * cell + 3;
      blit(beforeImg, 8 + f * cell + 3, oy);
      if (afterImg) blit(afterImg, halfW + dividerW + 8 + f * cell + 3, oy);
    }
  });

  const qaPath = resolve(RAW_DIR, 'qa_pickups_before_after_5x.png');
  writePng(qaPath, { width: W, height: H, data });
  console.log(`[QA] Wrote ${qaPath} (${W}x${H}) — LEFT = BEFORE, RIGHT = AFTER NB3`);
}

async function runCli() {
  const args = process.argv.slice(2);
  if (args.includes('--generate')) {
    await generateRawPickups();
    resnapPickups();
  } else if (args.includes('--resnap')) {
    resnapPickups();
  } else {
    console.log('Usage: node tools/artgen/vfx/build_nb3_pickups.mjs (--generate | --resnap)');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
