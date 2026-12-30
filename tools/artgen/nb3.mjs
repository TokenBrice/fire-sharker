// Fire Sharker — Deterministic Nano Banana 3 (gemini-nano-banana-3) Pixel-Art Bridge & API Client.
//
// Bridges high-res Nano Banana 3 generations (PNG/JPG, optional depth/normal maps, surgical edits)
// into Fire Sharker's strict 1 art px = 1 logical px art bible:
//   1. Image decoding (native PNG via tools/gfx/png.mjs, JPG/WebP via python3 Pillow RGBA stream)
//   2. Border flood-fill keying to true RGBA transparency (preserves dark interior pixels)
//   3. Chroma-salient / luminance-median cell snapping + weighted OKLab palette lock
//   4. Zero-orphan elimination & forbidden-magenta verification
//   5. Deterministic 28x28 riveted gunmetal/brass/gold UI icon bezels (Overhauls & Modules)
//   6. Track L + NB3 Boss Hull Fusion (100% pixel-locked silhouette, sockets, outlines, <=24 cols)
//   7. Surgical Diff-Scar Extraction (clean hull vs NB3 damaged edit -> transparent dmg_1/2/3 overlays)
//   8. Depth-Field 45-degree SE Hard Cast Shadow Raymarcher (#0b0d1a @ 150)
//   9. Optional Gemini API client for `gemini-nano-banana-3` (reads GEMINI_API_KEY from .env.local)

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng } from '../gfx/png.mjs';
import {
  buildPaletteEntries,
  countOrphanPixels,
  hexToRgb,
  isForbiddenMagenta,
  rgbToHex,
  rgbToOklab,
} from './clean.mjs';
import {
  LANDMARK_SHADOW_ALPHA,
  LANDMARK_SHADOW_HEX,
  LANDMARK_SHADOW_K,
  LANDMARK_SHADOW_RGB,
  recastSilhouetteShadow,
  trimAlpha,
} from './landmarkShadow.mjs';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const NB3_RAW_ROOT = resolve(REPO_ROOT, 'agents/graphics-review/nb3-raw');

// ─────────────────────────────────────────────────────────────────────────────
// 1. Universal RGBA Image Decoder (PNG native; JPG/WebP via python3 Pillow)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Decode PNG natively or JPEG/WebP via python3 PIL into `{ width, height, data: Uint8Array }`.
 * Deterministic, zero extra npm packages.
 */
export function decodeImageAny(filePath) {
  const ext = extname(filePath).toLowerCase();
  if (ext === '.png') {
    return readPng(filePath);
  }
  const py = [
    'import sys, struct',
    'from PIL import Image',
    'im = Image.open(sys.argv[1]).convert("RGBA")',
    'w, h = im.size',
    'sys.stdout.buffer.write(struct.pack(">II", w, h))',
    'sys.stdout.buffer.write(im.tobytes())',
  ].join('\n');
  const buf = execFileSync('python3', ['-c', py, filePath], { maxBuffer: 64 * 1024 * 1024 });
  if (buf.length < 8) throw new Error(`decodeImageAny: empty decode for ${filePath}`);
  const width = buf.readUInt32BE(0);
  const height = buf.readUInt32BE(4);
  const expected = width * height * 4;
  if (buf.length - 8 !== expected) {
    throw new Error(`decodeImageAny: size mismatch (${buf.length - 8} vs ${expected}) for ${filePath}`);
  }
  const data = new Uint8Array(expected);
  data.set(buf.subarray(8));
  return { width, height, data };
}

/** Crop image tightly to non-transparent pixels (with optional margin). */
export function cropToAlpha(img, { alphaThreshold = 128, pad = 0 } = {}) {
  const { width: w, height: h, data } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] >= alphaThreshold) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0) return { width: 1, height: 1, data: new Uint8Array(4) };
  const bx0 = Math.max(0, x0 - pad);
  const by0 = Math.max(0, y0 - pad);
  const bx1 = Math.min(w - 1, x1 + pad);
  const by1 = Math.min(h - 1, y1 + pad);
  const cw = bx1 - bx0 + 1;
  const ch = by1 - by0 + 1;
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const off = ((by0 + y) * w + bx0) * 4;
    out.set(data.subarray(off, off + cw * 4), y * cw * 4);
  }
  return { width: cw, height: ch, data: out };
}

/** Extract a rectangular sub-image `{ x, y, w, h }`. */
export function cropRect(img, x, y, w, h) {
  const out = new Uint8Array(w * h * 4);
  for (let ry = 0; ry < h; ry++) {
    const sy = y + ry;
    if (sy < 0 || sy >= img.height) continue;
    for (let rx = 0; rx < w; rx++) {
      const sx = x + rx;
      if (sx < 0 || sx >= img.width) continue;
      const si = (sy * img.width + sx) * 4;
      const di = (ry * w + rx) * 4;
      out[di] = img.data[si];
      out[di + 1] = img.data[si + 1];
      out[di + 2] = img.data[si + 2];
      out[di + 3] = img.data[si + 3];
    }
  }
  return { width: w, height: h, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Border Flood-Fill Keying (Clean Alpha Without Eating Dark Interiors)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Flood-fill removes solid border background into alpha=0.
 * If `seedRgb` is omitted, uses the median of the four image corners.
 */
export function floodKeyBackground(img, { tol = 32, seedRgb = null } = {}) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const sample = (x, y) => {
    const o = (y * w + x) * 4;
    return [data[o], data[o + 1], data[o + 2]];
  };
  let bg = seedRgb;
  if (!bg) {
    const corners = [sample(0, 0), sample(w - 1, 0), sample(0, h - 1), sample(w - 1, h - 1)];
    bg = [0, 1, 2].map((ch) => corners.map((c) => c[ch]).sort((a, b) => a - b)[1]);
  }
  const vis = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;
  const push = (x, y) => {
    const i = y * w + x;
    if (vis[i]) return;
    const o = i * 4;
    if (data[o + 3] === 0) {
      vis[i] = 1;
      queue[tail++] = i;
      return;
    }
    const diff = Math.max(Math.abs(data[o] - bg[0]), Math.abs(data[o + 1] - bg[1]), Math.abs(data[o + 2] - bg[2]));
    if (diff <= tol) {
      vis[i] = 1;
      data[o] = 0;
      data[o + 1] = 0;
      data[o + 2] = 0;
      data[o + 3] = 0;
      queue[tail++] = i;
    }
  };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) push(x - 1, y);
    if (x + 1 < w) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y + 1 < h) push(x, y + 1);
  }
  return { width: w, height: h, data };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Chroma-Salient Cell Snapping + Weighted OKLab Quantisation
// ─────────────────────────────────────────────────────────────────────────────

function nearestPaletteIndex(r, g, b, paletteEntries, lWeight, chromaWeight) {
  const lab = rgbToOklab(r, g, b);
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let k = 0; k < paletteEntries.length; k++) {
    const p = paletteEntries[k].lab;
    const dL = (lab[0] - p[0]) * lWeight;
    const dA = (lab[1] - p[1]) * chromaWeight;
    const dB = (lab[2] - p[2]) * chromaWeight;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = k;
    }
  }
  return bestIdx;
}

/**
 * Eliminate ALL single-pixel orphans using 4-connected (orthogonal N/S/E/W) neighbourhood check
 * (matching `clean.mjs:countOrphanPixels` AND automatically satisfying 8-connected art-bible checks).
 * Runs iteratively until 0 orphans remain (bounded by `maxPasses`).
 */
export function eliminateAllOrphans(img, { maxPasses = 12, protectedMask = null } = {}) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const keyAt = (buf, x, y) => {
    const o = (y * w + x) * 4;
    if (buf[o + 3] < 128) return -1;
    return (buf[o] << 16) | (buf[o + 1] << 8) | buf[o + 2];
  };
  const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (let pass = 0; pass < maxPasses; pass++) {
    const snap = data.slice();
    let changed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (protectedMask && protectedMask[idx]) continue;
        const c = keyAt(snap, x, y);
        if (c < 0) continue;
        let same = 0;
        const counts = new Map();
        for (const [dx, dy] of ORTHO) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nc = keyAt(snap, nx, ny);
          if (nc < 0) continue;
          if (nc === c) same++;
          counts.set(nc, (counts.get(nc) || 0) + 1);
        }
        if (same === 0 && counts.size > 0) {
          let bestCol = c;
          let bestN = -1;
          for (const [k, n] of counts) {
            if (n > bestN) {
              bestN = n;
              bestCol = k;
            }
          }
          const o = idx * 4;
          data[o] = (bestCol >> 16) & 255;
          data[o + 1] = (bestCol >> 8) & 255;
          data[o + 2] = bestCol & 255;
          data[o + 3] = 255;
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

/**
 * Chroma-salient / luminance-median cell snapping from high-res NB3 artwork to exact 1x targetW x targetH,
 * locked strictly to `paletteEntries` in weighted OKLab space.
 *
 * Unlike Lanczos/bilinear averaging (which turns thin cyan/emerald/gold glow lines over dark backgrounds
 * into muddy grey), this preserves high-chroma emissive lines and crisp 1px dark outlines.
 */
export function chromaSalientSnap(
  img,
  targetW,
  targetH,
  paletteEntries,
  {
    lWeight = 1.08,
    chromaWeight = 1.85,
    saliencyChroma = 52,
    saliencyLuma = 212,
    saliencyFrac = 0.22,
    alphaThreshold = 128,
    alphaCoverage = 0.45,
    zeroOrphans = false,
  } = {},
) {
  const { width: sw, height: sh, data: sdata } = img;
  const out = new Uint8Array(targetW * targetH * 4);
  const cache = new Map();
  const lookup = (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache.get(key);
    if (idx === undefined) {
      idx = nearestPaletteIndex(r, g, b, paletteEntries, lWeight, chromaWeight);
      cache.set(key, idx);
    }
    return idx;
  };

  for (let ty = 0; ty < targetH; ty++) {
    const y0 = Math.floor((ty * sh) / targetH);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * sh) / targetH));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 5));
    for (let tx = 0; tx < targetW; tx++) {
      const x0 = Math.floor((tx * sw) / targetW);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * sw) / targetW));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 5));

      const samples = [];
      let totalCells = 0;
      for (let sy = y0; sy < y1; sy += stepY) {
        for (let sx = x0; sx < x1; sx += stepX) {
          totalCells++;
          const o = (sy * sw + sx) * 4;
          if (sdata[o + 3] >= alphaThreshold) {
            const r = sdata[o], g = sdata[o + 1], b = sdata[o + 2];
            const chroma = Math.max(r, g, b) - Math.min(r, g, b);
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            samples.push([r, g, b, chroma, lum]);
          }
        }
      }
      if (samples.length === 0 || samples.length / Math.max(1, totalCells) < alphaCoverage) {
        continue;
      }

      const salient = samples.filter((s) => s[3] > saliencyChroma || s[4] > saliencyLuma);
      let rep;
      if (salient.length >= Math.max(1, Math.floor(samples.length * saliencyFrac))) {
        salient.sort((a, b) => (a[3] * 1.4 + a[4] * 0.6) - (b[3] * 1.4 + b[4] * 0.6));
        rep = salient[Math.floor(salient.length / 2)];
      } else {
        samples.sort((a, b) => a[4] - b[4]);
        rep = samples[Math.floor(samples.length / 2)];
      }

      const k = lookup(rep[0], rep[1], rep[2]);
      const [pr, pg, pb] = paletteEntries[k].rgb;
      const d = (ty * targetW + tx) * 4;
      out[d] = pr;
      out[d + 1] = pg;
      out[d + 2] = pb;
      out[d + 3] = 255;
    }
  }

  let result = { width: targetW, height: targetH, data: out };
  if (zeroOrphans) {
    result = eliminateAllOrphans(result);
  }
  return result;
}

/** Audit unique colors, forbidden magenta, semi-alpha count, and orphan count. */
export function auditAsset(img) {
  const { width: w, height: h, data } = img;
  const colors = new Set();
  let opaque = 0;
  let semi = 0;
  let forbiddenMagenta = 0;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const a = data[o + 3];
    if (a === 0) continue;
    if (a < 255) semi++;
    opaque++;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    colors.add(rgbToHex(r, g, b));
    if (isForbiddenMagenta(r, g, b)) forbiddenMagenta++;
  }
  return {
    width: w,
    height: h,
    opaquePixels: opaque,
    semiAlphaPixels: semi,
    uniqueColors: colors.size,
    colors: [...colors],
    forbiddenMagenta,
    orphans: countOrphanPixels(img),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Crisp Deterministic 28x28 Riveted Bezel Wrapper (Refit Overhauls & Modules)
// ─────────────────────────────────────────────────────────────────────────────

const BEZEL_THEMES = {
  steel:     { hi: '#93a4b8', mid: '#62728a', lo: '#38445a', rivet: '#d0dce8', corner: '#93a4b8' },
  brass:     { hi: '#f2d482', mid: '#c99c46', lo: '#5c431e', rivet: '#fff0a0', corner: '#c99c46' },
  gold:      { hi: '#fff0a0', mid: '#f2c42c', lo: '#946d2e', rivet: '#fffaf0', corner: '#f89828' },
  aegis:     { hi: '#58d8f0', mid: '#22b4e0', lo: '#0e2438', rivet: '#d8f4ff', corner: '#22b4e0' },
  thrusters: { hi: '#f89828', mid: '#cc581a', lo: '#57231a', rivet: '#fff0a0', corner: '#f2c42c' },
  ordnance:  { hi: '#ff8a5a', mid: '#e2483a', lo: '#7a1420', rivet: '#f2c42c', corner: '#e2483a' },
  cap_graze: { hi: '#a8e030', mid: '#7a8c40', lo: '#34421e', rivet: '#fff0a0', corner: '#a8e030' },
  utility:   { hi: '#f2e8cc', mid: '#bfb296', lo: '#4f4038', rivet: '#fffaf0', corner: '#c99c46' },
};

/**
 * Wrap a borderless 24x24 (or NxN) icon in Fire Sharker's crisp 2px riveted cabinet bezel (28x28).
 * Rank 1 = gunmetal steel, Rank 2 = brass rivets + top rail highlight, Rank 3 Capstone = gold bevel + corner flare.
 */
export function wrapRivetedBezel(innerImg, { theme = 'steel', rank = 1, bgHex = '#120f0d' } = {}) {
  const t = BEZEL_THEMES[theme] ?? BEZEL_THEMES.steel;
  const W = innerImg.width + 4;
  const H = innerImg.height + 4;
  const out = new Uint8Array(W * H * 4);
  const set = (x, y, hexStr) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const [r, g, b] = hexToRgb(hexStr);
    const o = (y * W + x) * 4;
    out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, bgHex);
  // Composite inner icon at (2, 2)
  for (let y = 0; y < innerImg.height; y++) {
    for (let x = 0; x < innerImg.width; x++) {
      const si = (y * innerImg.width + x) * 4;
      if (innerImg.data[si + 3] >= 128) {
        const di = ((y + 2) * W + (x + 2)) * 4;
        out[di] = innerImg.data[si];
        out[di + 1] = innerImg.data[si + 1];
        out[di + 2] = innerImg.data[si + 2];
        out[di + 3] = 255;
      }
    }
  }
  const OUTLINE = '#0b0d1a';
  const bevelHi = rank >= 3 ? BEZEL_THEMES.gold.hi : rank === 2 ? BEZEL_THEMES.brass.hi : t.hi;
  const bevelMid = rank >= 3 ? BEZEL_THEMES.gold.mid : rank === 2 ? BEZEL_THEMES.brass.mid : t.mid;
  const bevelLo = rank >= 3 ? BEZEL_THEMES.gold.lo : rank === 2 ? BEZEL_THEMES.brass.lo : t.lo;
  const rivetHex = rank >= 3 ? BEZEL_THEMES.gold.rivet : rank === 2 ? BEZEL_THEMES.brass.rivet : t.rivet;

  for (let x = 0; x < W; x++) { set(x, 0, OUTLINE); set(x, H - 1, OUTLINE); }
  for (let y = 0; y < H; y++) { set(0, y, OUTLINE); set(W - 1, y, OUTLINE); }
  for (let x = 1; x < W - 1; x++) { set(x, 1, bevelHi); set(x, H - 2, bevelLo); }
  for (let y = 1; y < H - 1; y++) { set(1, y, bevelHi); set(W - 2, y, bevelLo); }
  set(1, H - 2, bevelMid);
  set(W - 2, 1, bevelMid);
  // Corner rivets
  for (const [rx, ry] of [[2, 2], [W - 3, 2], [2, H - 3], [W - 3, H - 3]]) {
    set(rx, ry, rivetHex);
  }
  // Rank 3 Capstone adds subtle bright corner notch accents on the outer bevel
  if (rank >= 3) {
    set(2, 1, '#fffaf0');
    set(1, 2, '#fffaf0');
    set(W - 3, 1, t.corner);
    set(1, H - 3, t.corner);
  }
  return { width: W, height: H, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Track L + Nano Banana 3 Boss Hull Fusion & Diff-Scar Extraction
// ─────────────────────────────────────────────────────────────────────────────

function reduceToMaxColors(img, paletteEntries, maxColors) {
  const { width: w, height: h, data } = img;
  const counts = new Map();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] < 128) continue;
    const hex = rgbToHex(data[o], data[o + 1], data[o + 2]);
    counts.set(hex, (counts.get(hex) || 0) + 1);
  }
  if (counts.size <= maxColors) return img;

  const byHex = new Map(paletteEntries.map((e) => [e.hex, e]));
  // Always keep #0b0d1a outline + top (maxColors - 1) most frequent colours
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const kept = new Set();
  if (counts.has('#0b0d1a')) kept.add('#0b0d1a');
  for (const [hex] of sorted) {
    if (kept.size >= maxColors) break;
    kept.add(hex);
  }
  const keptEntries = [...kept].map((hex) => byHex.get(hex) ?? buildPaletteEntries([hex])[0]);
  const out = data.slice();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (out[o + 3] < 128) continue;
    const hex = rgbToHex(out[o], out[o + 1], out[o + 2]);
    if (kept.has(hex)) continue;
    const k = nearestPaletteIndex(out[o], out[o + 1], out[o + 2], keptEntries, 1.15, 1.2);
    const [r, g, b] = keptEntries[k].rgb;
    out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

/**
 * Fuse a high-res Nano Banana 3 overpaint onto a Track L boss hull sprite:
 *  - Computes raw silhouette IoU BEFORE masking (to catch alignment drift!)
 *  - Snaps NB3 interior onto exact `trackLHull.width x trackLHull.height` using chroma-salient snap
 *  - Locks exact Track L silhouette alpha (zero collision / visual footprint drift!)
 *  - Preserves Track L's outer `preserveBoundaryPx` pixels (keeps crisp selective outline + top-left litDelta!)
 *  - Enforces strict `units.json` palette membership, `<= maxColors`, `0` orphans, `0` forbidden magenta!
 */
export function fuseTrackLBossHull(
  trackLHull,
  nb3Painted,
  paletteEntries,
  {
    bgTol = 44,
    bgSeedRgb = null,
    preserveBoundaryPx = 1,
    maxColors = 24,
    lWeight = 1.12,
    chromaWeight = 1.4,
  } = {},
) {
  const { width: w, height: h, data: tdata } = trackLHull;
  // Key NB3 background to measure raw alignment IoU before masking
  const keyed = floodKeyBackground(nb3Painted, { tol: bgTol, seedRgb: bgSeedRgb });
  const snapped = chromaSalientSnap(keyed, w, h, paletteEntries, {
    lWeight,
    chromaWeight,
    alphaCoverage: 0.35,
    zeroOrphans: false,
  });

  // Compute raw IoU against Track L alpha mask
  let inter = 0, union = 0;
  for (let i = 0; i < w * h; i++) {
    const tOn = tdata[i * 4 + 3] >= 128;
    const nOn = snapped.data[i * 4 + 3] >= 128;
    if (tOn && nOn) inter++;
    if (tOn || nOn) union++;
  }
  const rawIoU = union ? inter / union : 0;

  // Precompute outer boundary strip on Track L (for crisp outline & top-left sunlit rim preservation)
  const isTrackBoundary = new Uint8Array(w * h);
  if (preserveBoundaryPx > 0) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (tdata[i * 4 + 3] < 128) continue;
        let nearEmpty = false;
        for (let dy = -preserveBoundaryPx; dy <= preserveBoundaryPx && !nearEmpty; dy++) {
          for (let dx = -preserveBoundaryPx; dx <= preserveBoundaryPx; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h || tdata[(ny * w + nx) * 4 + 3] < 128) {
              nearEmpty = true;
              break;
            }
          }
        }
        if (nearEmpty) isTrackBoundary[i] = 1;
      }
    }
  }

  // Always lock strictly to Track L silhouette alpha; whenever NB3 is transparent/keyed-out inside
  // the silhouette (gap), fall back cleanly to Track L's pixel (never painting background or #000000!).
  const fused = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (tdata[o + 3] < 128) continue;
    if (isTrackBoundary[i] || snapped.data[o + 3] < 128) {
      fused[o] = tdata[o];
      fused[o + 1] = tdata[o + 1];
      fused[o + 2] = tdata[o + 2];
      fused[o + 3] = 255;
    } else {
      fused[o] = snapped.data[o];
      fused[o + 1] = snapped.data[o + 1];
      fused[o + 2] = snapped.data[o + 2];
      fused[o + 3] = 255;
    }
  }

  let img = { width: w, height: h, data: fused };
  // Protect preserved Track L boundary pixels while reducing colors & eliminating interior orphans;
  // then run a final full pass only if any stray orphan remains so countOrphanPixels === 0 is guaranteed.
  img = reduceToMaxColors(img, paletteEntries, maxColors);
  if (preserveBoundaryPx > 0) {
    // Re-assert Track L boundary colours that belong to the reduced palette, then eliminate orphans
    const keptSet = new Set();
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      if (img.data[o + 3] >= 128) keptSet.add(rgbToHex(img.data[o], img.data[o + 1], img.data[o + 2]));
    }
    for (let i = 0; i < w * h; i++) {
      if (!isTrackBoundary[i]) continue;
      const o = i * 4;
      const hx = rgbToHex(tdata[o], tdata[o + 1], tdata[o + 2]);
      if (keptSet.has(hx)) {
        img.data[o] = tdata[o];
        img.data[o + 1] = tdata[o + 1];
        img.data[o + 2] = tdata[o + 2];
        img.data[o + 3] = 255;
      }
    }
    img = eliminateAllOrphans(img, { protectedMask: isTrackBoundary });
    if (countOrphanPixels(img) > 0) {
      img = eliminateAllOrphans(img);
    }
  } else {
    img = eliminateAllOrphans(img);
  }

  const audit = auditAsset(img);
  return { img, rawIoU: Number(rawIoU.toFixed(4)), ...audit };
}

/**
 * Extract a clean transparent battle-damage scar overlay (`dmg_1/2/3`) by diffing a surgical NB3
 * damaged hull edit against the clean hull inside Track L's opaque alpha mask.
 */
export function extractDiffScarOverlay(
  cleanHull,
  damagedNb3,
  trackLMask,
  paletteEntries,
  {
    diffThreshold = 42,
    minClusterNeighbors = 2,
    maxColors = 18,
    lWeight = 1.12,
    chromaWeight = 1.4,
    zeroOrphans = true,
  } = {},
) {
  const { width: w, height: h } = cleanHull;
  if (trackLMask.width !== w || trackLMask.height !== h) {
    throw new Error(
      `extractDiffScarOverlay: cleanHull (${w}x${h}) and trackLMask (${trackLMask.width}x${trackLMask.height}) size mismatch`,
    );
  }
  const dmgSnapped = chromaSalientSnap(damagedNb3, w, h, paletteEntries, {
    lWeight,
    chromaWeight,
    alphaCoverage: 0.01,
    zeroOrphans: false,
  });

  // Step 1: candidate diff mask strictly inside Track L interior (1px inset from outer silhouette)
  const cand = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const o = i * 4;
      if (trackLMask.data[o + 3] < 128) continue;
      // Avoid scarring the outer 1px silhouette outline
      if (
        trackLMask.data[((y - 1) * w + x) * 4 + 3] < 128 ||
        trackLMask.data[((y + 1) * w + x) * 4 + 3] < 128 ||
        trackLMask.data[(y * w + x - 1) * 4 + 3] < 128 ||
        trackLMask.data[(y * w + x + 1) * 4 + 3] < 128
      ) continue;

      const d =
        Math.abs(dmgSnapped.data[o] - cleanHull.data[o]) +
        Math.abs(dmgSnapped.data[o + 1] - cleanHull.data[o + 1]) +
        Math.abs(dmgSnapped.data[o + 2] - cleanHull.data[o + 2]);
      if (d >= diffThreshold) cand[i] = 1;
    }
  }

  // Step 2: morphological denoise — keep only clustered battle-damage pixels
  const kept = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!cand[i]) continue;
      let nb = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (cand[(y + dy) * w + (x + dx)]) nb++;
        }
      }
      if (nb >= minClusterNeighbors) kept[i] = 1;
    }
  }

  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    if (!kept[i]) continue;
    const o = i * 4;
    out[o] = dmgSnapped.data[o];
    out[o + 1] = dmgSnapped.data[o + 1];
    out[o + 2] = dmgSnapped.data[o + 2];
    out[o + 3] = 255;
  }

  let img = { width: w, height: h, data: out };
  img = reduceToMaxColors(img, paletteEntries, maxColors);
  if (zeroOrphans) img = eliminateAllOrphans(img);
  return { img, ...auditAsset(img) };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Depth-Field 45-Degree SE Hard Cast Shadow Raymarcher (#0b0d1a @ 150)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Cast a unified 45-degree lower-right hard shadow (`#0b0d1a @ 150`) from an opaque landmark sprite
 * using a pixel-aligned depth/height map (brighter = taller).
 * Falls back cleanly to `recastSilhouetteShadow(bodyImg, fallbackLen)` if `depthImg` is null.
 */
export function castDepthFieldShadow(
  bodyImg,
  depthImg = null,
  {
    maxShadowLen = 10,
    minShadowLen = 2,
    fallbackLen = 6,
    shadowRgb = LANDMARK_SHADOW_RGB,
    shadowAlpha = LANDMARK_SHADOW_ALPHA,
    heightK = LANDMARK_SHADOW_K,
  } = {},
) {
  if (!depthImg) {
    return recastSilhouetteShadow(bodyImg, fallbackLen);
  }
  // Strip existing semi-transparent shadow pixels first while tracking crop origin (x0, y0)
  // so `depthImg` stays pixel-registered with `bodyImg`!
  const srcW = bodyImg.width;
  const srcH = bodyImg.height;
  let x0 = srcW, y0 = srcH, x1 = -1, y1 = -1;
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      if (bodyImg.data[(y * srcW + x) * 4 + 3] === 255) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0) return { width: 1, height: 1, data: new Uint8Array(4) };
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const bdata = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((y0 + y) * srcW + (x0 + x)) * 4;
      if (bodyImg.data[si + 3] === 255) {
        const di = (y * w + x) * 4;
        bdata[di] = bodyImg.data[si];
        bdata[di + 1] = bodyImg.data[si + 1];
        bdata[di + 2] = bodyImg.data[si + 2];
        bdata[di + 3] = 255;
      }
    }
  }
  const dw = depthImg.width, dh = depthImg.height, ddata = depthImg.data;

  // Normalize height values inside opaque body pixels using original bodyImg coordinates
  let minD = 255, maxD = 0;
  const heightPx = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(dh - 1, Math.floor(((y0 + y + 0.5) * dh) / srcH));
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (bdata[i * 4 + 3] < 255) continue;
      const sx = Math.min(dw - 1, Math.floor(((x0 + x + 0.5) * dw) / srcW));
      const o = (sy * dw + sx) * 4;
      const lum = Math.round(0.299 * ddata[o] + 0.587 * ddata[o + 1] + 0.114 * ddata[o + 2]);
      heightPx[i] = lum;
      if (lum < minD) minD = lum;
      if (lum > maxD) maxD = lum;
    }
  }
  const span = Math.max(1, maxD - minD);
  const pad = Math.max(1, Math.round(maxShadowLen));
  const outW = w + pad;
  const outH = h + pad;
  const out = new Uint8Array(outW * outH * 4);

  // Project 45-degree SE (+s, +s) shadow rays proportional to local height
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (bdata[i * 4 + 3] < 255) continue;
      const hNorm = (heightPx[i] - minD) / span;
      const rayLen = Math.min(
        maxShadowLen,
        Math.max(minShadowLen, Math.round((minShadowLen + hNorm * (maxShadowLen - minShadowLen)) * heightK / 0.8)),
      );
      for (let s = 1; s <= rayLen; s++) {
        const tx = x + s;
        const ty = y + s;
        if (tx < outW && ty < outH) {
          const di = (ty * outW + tx) * 4;
          out[di] = shadowRgb[0];
          out[di + 1] = shadowRgb[1];
          out[di + 2] = shadowRgb[2];
          out[di + 3] = shadowAlpha;
        }
      }
    }
  }

  // Composite opaque body cleanly on top
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4;
      if (bdata[si + 3] === 255) {
        const di = (y * outW + x) * 4;
        out[di] = bdata[si];
        out[di + 1] = bdata[si + 1];
        out[di + 2] = bdata[si + 2];
        out[di + 3] = 255;
      }
    }
  }
  return trimAlpha({ width: outW, height: outH, data: out });
}

// ─────────────────────────────────────────────────────────────────────────────
// 6b. Seamless Min-Cut Tile Quilting & Deterministic Livery Recolor (Round 2)
// ─────────────────────────────────────────────────────────────────────────────

function rgbDistSq(a, ao, b, bo) {
  const dr = a[ao] - b[bo];
  const dg = a[ao + 1] - b[bo + 1];
  const db = a[ao + 2] - b[bo + 2];
  return dr * dr + dg * dg + db * db;
}

/**
 * Closed-loop minimum-error cut through an `ov`-wide overlap of length `len`.
 * Constrains `|path[len - 1] - path[0]| <= 1` so toroidal wrapping across the perpendicular
 * border has zero seam jump.
 */
function minCutPathClosed(costFn, len, ov) {
  let bestCost = Infinity;
  let bestPath = null;
  const E = Array.from({ length: len }, () => new Float64Array(ov));
  const B = Array.from({ length: len }, () => new Int8Array(ov));

  for (let startX = 0; startX < ov; startX++) {
    for (let x = 0; x < ov; x++) {
      E[0][x] = x === startX ? costFn(x, 0) : Infinity;
    }
    for (let y = 1; y < len; y++) {
      for (let x = 0; x < ov; x++) {
        let best = Infinity;
        let bd = 0;
        for (const d of [-1, 0, 1]) {
          const xx = x + d;
          if (xx >= 0 && xx < ov && E[y - 1][xx] < best) {
            best = E[y - 1][xx];
            bd = d;
          }
        }
        E[y][x] = best + costFn(x, y);
        B[y][x] = bd;
      }
    }
    for (let d = -1; d <= 1; d++) {
      const endX = startX + d;
      if (endX < 0 || endX >= ov) continue;
      if (E[len - 1][endX] < bestCost) {
        bestCost = E[len - 1][endX];
        const path = new Int16Array(len);
        let x = endX;
        for (let y = len - 1; y >= 0; y--) {
          path[y] = x;
          x += B[y][x];
        }
        bestPath = path;
      }
    }
  }
  return bestPath ?? new Int16Array(len);
}

/**
 * Min-cut seam quilting that converts an `(targetW + overlapX) x (targetH + overlapY)` opaque RGBA
 * image into a seamless toroidal `targetW x targetH` tile with zero visible border seams.
 */
export function quiltSeamlessTile(srcImg, targetW, targetH) {
  const { width: W, height: H, data: src } = srcImg;
  const ovX = W - targetW;
  const ovY = H - targetH;
  if (ovX < 2 || ovY < 2) {
    throw new Error(`quiltSeamlessTile requires src >= (target+2), got ${W}x${H} for ${targetW}x${targetH}`);
  }
  const colCut = minCutPathClosed(
    (x, y) => rgbDistSq(src, (y * W + x) * 4, src, (y * W + x + targetW) * 4),
    H,
    ovX,
  );
  const mid = new Uint8Array(targetW * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < targetW; x++) {
      const sx = x < colCut[y] ? x + targetW : x;
      const so = (y * W + sx) * 4;
      const doff = (y * targetW + x) * 4;
      mid[doff] = src[so];
      mid[doff + 1] = src[so + 1];
      mid[doff + 2] = src[so + 2];
      mid[doff + 3] = 255;
    }
  }
  const rowCut = minCutPathClosed(
    (y, x) => rgbDistSq(mid, (y * targetW + x) * 4, mid, ((y + targetH) * targetW + x) * 4),
    targetW,
    ovY,
  );
  const out = new Uint8Array(targetW * targetH * 4);
  for (let y = 0; y < targetH; y++) {
    for (let x = 0; x < targetW; x++) {
      const sy = y < rowCut[x] ? y + targetH : y;
      const so = (sy * targetW + x) * 4;
      const doff = (y * targetW + x) * 4;
      out[doff] = mid[so];
      out[doff + 1] = mid[so + 1];
      out[doff + 2] = mid[so + 2];
      out[doff + 3] = 255;
    }
  }
  return { width: targetW, height: targetH, data: out };
}

/**
 * Downsample a raw NB3 texture into a seamless `targetW x targetH` opaque tile, quilt its borders,
 * snap strictly onto `paletteEntries`, and eliminate 4-connected orphans toroidally (wrapping mod W/H).
 */
export function snapSeamlessPalette(
  rawImg,
  targetW,
  targetH,
  paletteEntries,
  {
    overlap = 12,
    borderTrimFrac = 0.04,
    lWeight = 1.0,
    chromaWeight = 1.6,
    zeroOrphans = true,
  } = {},
) {
  const trimX = Math.floor(rawImg.width * borderTrimFrac);
  const trimY = Math.floor(rawImg.height * borderTrimFrac);
  const inner = cropRect(rawImg, trimX, trimY, rawImg.width - trimX * 2, rawImg.height - trimY * 2);
  const extW = targetW + overlap;
  const extH = targetH + overlap;
  // Area-average into extW x extH before min-cut quilting & palette snap
  const down = new Uint8Array(extW * extH * 4);
  for (let ty = 0; ty < extH; ty++) {
    const sy0 = Math.floor((ty * inner.height) / extH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((ty + 1) * inner.height) / extH));
    for (let tx = 0; tx < extW; tx++) {
      const sx0 = Math.floor((tx * inner.width) / extW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((tx + 1) * inner.width) / extW));
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const o = (sy * inner.width + sx) * 4;
          sr += inner.data[o];
          sg += inner.data[o + 1];
          sb += inner.data[o + 2];
          n++;
        }
      }
      const doff = (ty * extW + tx) * 4;
      down[doff] = Math.round(sr / Math.max(1, n));
      down[doff + 1] = Math.round(sg / Math.max(1, n));
      down[doff + 2] = Math.round(sb / Math.max(1, n));
      down[doff + 3] = 255;
    }
  }
  const quilted = quiltSeamlessTile({ width: extW, height: extH, data: down }, targetW, targetH);
  const out = new Uint8Array(targetW * targetH * 4);
  for (let i = 0; i < targetW * targetH; i++) {
    const o = i * 4;
    const idx = nearestPaletteIndex(quilted.data[o], quilted.data[o + 1], quilted.data[o + 2], paletteEntries, lWeight, chromaWeight);
    const entry = paletteEntries[idx];
    out[o] = entry.rgb[0];
    out[o + 1] = entry.rgb[1];
    out[o + 2] = entry.rgb[2];
    out[o + 3] = 255;
  }
  if (zeroOrphans) {
    // Periodic 4-connected orphan elimination (wraps seamlessly across tile edges!)
    const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (let pass = 0; pass < 16; pass++) {
      let fixed = 0;
      for (let y = 0; y < targetH; y++) {
        for (let x = 0; x < targetW; x++) {
          const o = (y * targetW + x) * 4;
          const key = (out[o] << 16) | (out[o + 1] << 8) | out[o + 2];
          let same = false;
          const counts = new Map();
          for (const [dx, dy] of DIRS4) {
            const nx = (x + dx + targetW) % targetW;
            const ny = (y + dy + targetH) % targetH;
            const no = (ny * targetW + nx) * 4;
            const nk = (out[no] << 16) | (out[no + 1] << 8) | out[no + 2];
            if (nk === key) {
              same = true;
              break;
            }
            counts.set(nk, (counts.get(nk) ?? 0) + 1);
          }
          if (same) continue;
          let bestK = key;
          let bestC = -1;
          for (const [k, c] of counts) {
            if (c > bestC) {
              bestC = c;
              bestK = k;
            }
          }
          if (bestK !== key) {
            out[o] = (bestK >> 16) & 255;
            out[o + 1] = (bestK >> 8) & 255;
            out[o + 2] = bestK & 255;
            fixed++;
          }
        }
      }
      if (fixed === 0) break;
    }
  }
  const img = zeroOrphans
    ? eliminateAllOrphans({ width: targetW, height: targetH, data: out }, { maxPasses: 8 })
    : { width: targetW, height: targetH, data: out };
  return { img, ...auditAsset(img) };
}

/**
 * Deterministic pixel-for-pixel livery recolor (e.g. P1 crimson -> P2 white/steel+cyan)
 * guaranteeing exact 0-pixel alpha mask parity.
 */
export function recolorSpriteByRamps(img, hexMap) {
  const table = new Map();
  for (const [fromHex, toHex] of Object.entries(hexMap)) {
    table.set(fromHex.toLowerCase(), hexToRgb(toHex));
  }
  const out = img.data.slice();
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    if (out[o + 3] === 0) continue;
    const h = rgbToHex(out[o], out[o + 1], out[o + 2]);
    const repl = table.get(h);
    if (repl) {
      out[o] = repl[0];
      out[o + 1] = repl[1];
      out[o + 2] = repl[2];
    }
  }
  return { width: img.width, height: img.height, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. Optional Gemini API Client (`gemini-nano-banana-3`) — Offline-Safe
// ─────────────────────────────────────────────────────────────────────────────

function loadGeminiApiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const keyFile = process.env.GEMINI_API_KEY_FILE;
  if (keyFile) {
    // Falling back to .env.local here would bill a different account than the one that was asked for.
    let key;
    try {
      key = readFileSync(keyFile, 'utf8').trim();
    } catch (err) {
      throw new Error(`GEMINI_API_KEY_FILE is set but ${keyFile} is not readable (${err.code})`);
    }
    if (!key) throw new Error(`GEMINI_API_KEY_FILE is set but ${keyFile} is empty`);
    return key;
  }
  const envPath = resolve(REPO_ROOT, '.env.local');
  if (!existsSync(envPath)) return null;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?GEMINI_API_KEY\s*[:=]\s*["'`]?([^"'`\s]+)["'`]?/);
    if (m) return m[1];
  }
  return null;
}

/**
 * Optional direct REST caller for `gemini-nano-banana-3` when `GEMINI_API_KEY` is present.
 * Never logs credentials; never invoked by unit tests.
 */
export async function callNanoBanana3Api({
  prompt,
  model = 'gemini-nano-banana-3',
  background = 'AUTO',
  aspectRatio = '1:1',
  imageSize = '1K',
  referenceImages = [],
  includeVisualMaps = [],
  timeoutMs = 60000,
} = {}) {
  const apiKey = loadGeminiApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY not found in environment or .env.local');
  }
  const parts = [];
  for (const ref of referenceImages) {
    const buf = typeof ref === 'string' ? readFileSync(ref) : Buffer.from(ref.buffer);
    let mimeType = 'image/png';
    if (typeof ref === 'string') {
      const low = ref.toLowerCase();
      mimeType = low.endsWith('.png') ? 'image/png' : low.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    } else if (ref.mimeType) {
      mimeType = ref.mimeType;
    }
    parts.push({ inline_data: { mime_type: mimeType, data: buf.toString('base64') } });
  }
  parts.push({ text: prompt });

  const imageConfig = {
    background,
    aspect_ratio: aspectRatio,
    image_size: imageSize,
  };
  if (includeVisualMaps.length > 0) {
    imageConfig.include_visual_maps = includeVisualMaps;
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig,
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Nano Banana 3 API HTTP ${res.status}: ${errText.slice(0, 300)}`);
  }
  const json = await res.json();
  const images = [];
  for (const cand of json.candidates ?? []) {
    for (const part of cand.content?.parts ?? []) {
      const inline = part.inlineData ?? part.inline_data;
      if (inline?.data) {
        images.push({
          mimeType: inline.mimeType ?? inline.mime_type ?? 'image/png',
          buffer: Buffer.from(inline.data, 'base64'),
        });
      }
    }
  }
  return { images, rawMeta: { model, count: images.length } };
}
