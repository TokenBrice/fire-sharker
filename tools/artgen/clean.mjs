// Deterministic pixel-art post-processing pipeline (v0.8 Phase 1C).
// 1. Grid detection & phase-aligned snapping / downscale to exact 1x logical pixels
// 2. OKLab nearest-colour quantisation with per-sub-palette & material-mask locking
// 3. Orphan pixel removal & stray speck cleanup
// 4. Selective outline pass for sprites (top-left light, #0b0d1a on shadow side only)
// 5. Seamless tile verification & edge repair with seam error reporting
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng } from '../gfx/png.mjs';

// ─────────────────────────────────────────────────────────────────────────────
// Colour math: sRGB <-> OKLab, HSV, forbidden bullet-band check
// ─────────────────────────────────────────────────────────────────────────────

export function hexToRgb(hex) {
  const clean = hex.replace(/^#/, '');
  const n = parseInt(clean, 16);
  return [(n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}

export function rgbToHex(r, g, b) {
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function srgbToLinear(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** Exact Björn Ottosson sRGB (0..255) -> OKLab [L, a, b]. */
export function rgbToOklab(r, g, b) {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

export function oklabDistSq(a, b, lWeight = 1.0) {
  const dL = (a[0] - b[0]) * lWeight;
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return dL * dL + da * da + db * db;
}

export function rgbToHsv(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

export function isForbiddenMagenta(r, g, b) {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= 280 && h <= 340 && s > 0.55 && v > 0.55;
}

// ─────────────────────────────────────────────────────────────────────────────
// Palette loading & sub-palette selection
// ─────────────────────────────────────────────────────────────────────────────

export function loadPaletteFile(palettePath) {
  return JSON.parse(readFileSync(palettePath, 'utf8'));
}

export function buildPaletteEntries(hexList) {
  const seen = new Set();
  const entries = [];
  for (const hex of hexList) {
    const norm = hex.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    const rgb = hexToRgb(norm);
    entries.push({ hex: norm, rgb, lab: rgbToOklab(...rgb), hsv: rgbToHsv(...rgb) });
  }
  return entries;
}

/**
 * Extract hex colours from a palette JSON file.
 * `subPalettes`: array of keys in the palette JSON (e.g. ['sea'] or ['livery_red', 'steel', 'glass'])
 * `includeShared`: include `shared` values (e.g. #0b0d1a outline/black)
 */
export function selectPaletteColors(paletteObj, { subPalettes = null, includeShared = true, extraColors = [] } = {}) {
  const hexes = [];
  if (includeShared && paletteObj.shared) {
    for (const v of Object.values(paletteObj.shared)) {
      if (typeof v === 'string' && v.startsWith('#')) hexes.push(v);
    }
  }
  const keys = subPalettes ?? Object.keys(paletteObj).filter((k) => Array.isArray(paletteObj[k]));
  for (const k of keys) {
    const arr = paletteObj[k];
    if (Array.isArray(arr)) {
      for (const v of arr) {
        if (typeof v === 'string' && v.startsWith('#')) hexes.push(v);
      }
    }
  }
  for (const c of extraColors) hexes.push(c);
  return buildPaletteEntries(hexes);
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Pixel grid detection & phase-aligned downscale to exact 1x
// ─────────────────────────────────────────────────────────────────────────────

function pixelDiff(data, i1, i2) {
  return (
    Math.abs(data[i1] - data[i2]) +
    Math.abs(data[i1 + 1] - data[i2 + 1]) +
    Math.abs(data[i1 + 2] - data[i2 + 2]) +
    Math.abs(data[i1 + 3] - data[i2 + 3])
  );
}

/**
 * Detect whether an image is an upscaled integer-grid pixel art image (scale 1, 2, 3, or 4).
 * Compares gradient energy on candidate grid boundaries vs interior of candidate cells.
 */
export function detectPixelGridScale(img) {
  const { width: w, height: h, data } = img;
  let bestScale = 1;
  let bestScore = 1.0;

  for (const k of [2, 3, 4]) {
    if (w % k !== 0 || h % k !== 0 || w / k < 8 || h / k < 8) continue;
    let boundaryEnergy = 0, boundaryCount = 0;
    let interiorEnergy = 0, interiorCount = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w - 1; x++) {
        const d = pixelDiff(data, (y * w + x) * 4, (y * w + x + 1) * 4);
        if ((x + 1) % k === 0) { boundaryEnergy += d; boundaryCount++; }
        else { interiorEnergy += d; interiorCount++; }
      }
    }
    for (let y = 0; y < h - 1; y++) {
      for (let x = 0; x < w; x++) {
        const d = pixelDiff(data, (y * w + x) * 4, ((y + 1) * w + x) * 4);
        if ((y + 1) % k === 0) { boundaryEnergy += d; boundaryCount++; }
        else { interiorEnergy += d; interiorCount++; }
      }
    }
    const bMean = boundaryCount ? boundaryEnergy / boundaryCount : 0;
    const iMean = interiorCount ? interiorEnergy / interiorCount : 0;
    // True k-upscaled pixel art has much higher diff across k-boundaries than inside k-cells
    const ratio = iMean < 1e-3 ? (bMean > 1 ? 100 : 1) : bMean / iMean;
    if (ratio > 2.4 && ratio > bestScore) {
      bestScore = ratio;
      bestScale = k;
    }
  }
  return { scale: bestScale, edgeRatio: Number(bestScore.toFixed(2)) };
}

/**
 * Find optimal sub-pixel phase offset (ox, oy) when snapping srcW x srcH onto targetW x targetH,
 * maximizing color gradient energy along cell boundaries (minimizing mixel straddling).
 */
function findBestGridPhase(img, targetW, targetH) {
  const { width: w, height: h, data } = img;
  const sx = w / targetW;
  const sy = h / targetH;
  if (sx <= 1.01 && sy <= 1.01) return { ox: 0, oy: 0 };

  const xSteps = Math.max(1, Math.min(8, Math.round(sx)));
  const ySteps = Math.max(1, Math.min(8, Math.round(sy)));

  let bestOx = 0, bestXScore = -1;
  for (let i = 0; i < xSteps; i++) {
    const ox = (i / xSteps) * sx;
    let score = 0;
    for (let gx = 1; gx < targetW; gx++) {
      const px = Math.floor(gx * sx + ox);
      if (px <= 0 || px >= w) continue;
      for (let y = 0; y < h; y += Math.max(1, Math.floor(sy))) {
        score += pixelDiff(data, (y * w + px - 1) * 4, (y * w + px) * 4);
      }
    }
    if (score > bestXScore) { bestXScore = score; bestOx = ox; }
  }

  let bestOy = 0, bestYScore = -1;
  for (let j = 0; j < ySteps; j++) {
    const oy = (j / ySteps) * sy;
    let score = 0;
    for (let gy = 1; gy < targetH; gy++) {
      const py = Math.floor(gy * sy + oy);
      if (py <= 0 || py >= h) continue;
      for (let x = 0; x < w; x += Math.max(1, Math.floor(sx))) {
        score += pixelDiff(data, ((py - 1) * w + x) * 4, (py * w + x) * 4);
      }
    }
    if (score > bestYScore) { bestYScore = score; bestOy = oy; }
  }
  return { ox: bestOx, oy: bestOy };
}

/**
 * Snap/downscale image to exact targetW x targetH using grid-phase alignment and
 * per-cell OKLab medoid sampling (avoids muddy bilinear averaging and mixel blur).
 */
export function snapDownscale(img, targetW, targetH, { alphaThreshold = 128, trimBBox = false, padPx = 0 } = {}) {
  let src = img;

  // Optional bounding-box crop for sprites with large transparent margins
  if (trimBBox) {
    let minX = img.width, minY = img.height, maxX = -1, maxY = -1;
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        if (img.data[(y * img.width + x) * 4 + 3] >= alphaThreshold) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX >= minX && maxY >= minY) {
      const cw = maxX - minX + 1;
      const ch = maxY - minY + 1;
      const cropped = new Uint8Array(cw * ch * 4);
      for (let y = 0; y < ch; y++) {
        const sOff = ((minY + y) * img.width + minX) * 4;
        cropped.set(img.data.subarray(sOff, sOff + cw * 4), y * cw * 4);
      }
      src = { width: cw, height: ch, data: cropped };
    }
  }

  const outW = targetW ?? src.width;
  const outH = targetH ?? src.height;
  const innerW = Math.max(1, outW - padPx * 2);
  const innerH = Math.max(1, outH - padPx * 2);

  // If trimBBox is true, fit preserving aspect ratio inside innerW x innerH centered
  let fitW = innerW, fitH = innerH, dstOffX = padPx, dstOffY = padPx;
  if (trimBBox) {
    const scale = Math.min(innerW / src.width, innerH / src.height);
    fitW = Math.max(1, Math.round(src.width * scale));
    fitH = Math.max(1, Math.round(src.height * scale));
    dstOffX = Math.floor((outW - fitW) / 2);
    dstOffY = Math.floor((outH - fitH) / 2);
  }

  const out = new Uint8Array(outW * outH * 4);
  if (src.width === fitW && src.height === fitH) {
    for (let y = 0; y < fitH; y++) {
      for (let x = 0; x < fitW; x++) {
        const si = (y * src.width + x) * 4;
        const di = ((y + dstOffY) * outW + (x + dstOffX)) * 4;
        const a = src.data[si + 3] >= alphaThreshold ? 255 : 0;
        out[di] = a ? src.data[si] : 0;
        out[di + 1] = a ? src.data[si + 1] : 0;
        out[di + 2] = a ? src.data[si + 2] : 0;
        out[di + 3] = a;
      }
    }
    return { width: outW, height: outH, data: out };
  }

  const { ox, oy } = findBestGridPhase(src, fitW, fitH);
  const sx = src.width / fitW;
  const sy = src.height / fitH;

  for (let ty = 0; ty < fitH; ty++) {
    const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(ty * sy + oy * 0.25)));
    const y1 = Math.max(y0 + 1, Math.min(src.height, Math.ceil((ty + 1) * sy + oy * 0.25)));
    for (let tx = 0; tx < fitW; tx++) {
      const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(tx * sx + ox * 0.25)));
      const x1 = Math.max(x0 + 1, Math.min(src.width, Math.ceil((tx + 1) * sx + ox * 0.25)));

      let total = 0;
      const opaque = [];
      const cx = (x0 + x1 - 1) * 0.5;
      const cy = (y0 + y1 - 1) * 0.5;

      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          total++;
          const si = (y * src.width + x) * 4;
          if (src.data[si + 3] >= alphaThreshold) {
            const wCenter = 1 / (1 + 0.35 * (Math.abs(x - cx) + Math.abs(y - cy)));
            opaque.push({
              r: src.data[si],
              g: src.data[si + 1],
              b: src.data[si + 2],
              lab: rgbToOklab(src.data[si], src.data[si + 1], src.data[si + 2]),
              w: wCenter,
            });
          }
        }
      }

      const di = ((ty + dstOffY) * outW + (tx + dstOffX)) * 4;
      if (opaque.length * 2 < total || opaque.length === 0) {
        out[di] = out[di + 1] = out[di + 2] = out[di + 3] = 0;
        continue;
      }

      // Pick the center-weighted OKLab medoid pixel (crisp, never creates muddy blends)
      let best = opaque[0];
      let bestCost = Infinity;
      for (let i = 0; i < opaque.length; i++) {
        let cost = 0;
        for (let j = 0; j < opaque.length; j++) {
          cost += oklabDistSq(opaque[i].lab, opaque[j].lab) * opaque[j].w;
        }
        // Slight preference for pixels near cell center
        cost /= (0.85 + 0.15 * opaque[i].w);
        if (cost < bestCost) { bestCost = cost; best = opaque[i]; }
      }
      out[di] = best.r;
      out[di + 1] = best.g;
      out[di + 2] = best.b;
      out[di + 3] = 255;
    }
  }
  return { width: outW, height: outH, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Seamless border blending (pre-quantise) & seam error measurement
// ─────────────────────────────────────────────────────────────────────────────

export function measureSeamError(img) {
  const { width: w, height: h, data } = img;
  let hSeam = 0, vSeam = 0, hInterior = 0, hIntCount = 0, vInterior = 0, vIntCount = 0;

  for (let y = 0; y < h; y++) {
    const l = (y * w + 0) * 4;
    const r = (y * w + w - 1) * 4;
    hSeam += Math.sqrt(oklabDistSq(
      rgbToOklab(data[l], data[l + 1], data[l + 2]),
      rgbToOklab(data[r], data[r + 1], data[r + 2]),
    ));
    for (let x = 0; x < w - 1; x++) {
      const a = (y * w + x) * 4;
      const b = (y * w + x + 1) * 4;
      hInterior += Math.sqrt(oklabDistSq(
        rgbToOklab(data[a], data[a + 1], data[a + 2]),
        rgbToOklab(data[b], data[b + 1], data[b + 2]),
      ));
      hIntCount++;
    }
  }
  for (let x = 0; x < w; x++) {
    const t = (0 * w + x) * 4;
    const b = ((h - 1) * w + x) * 4;
    vSeam += Math.sqrt(oklabDistSq(
      rgbToOklab(data[t], data[t + 1], data[t + 2]),
      rgbToOklab(data[b], data[b + 1], data[b + 2]),
    ));
    for (let y = 0; y < h - 1; y++) {
      const p1 = (y * w + x) * 4;
      const p2 = ((y + 1) * w + x) * 4;
      vInterior += Math.sqrt(oklabDistSq(
        rgbToOklab(data[p1], data[p1 + 1], data[p1 + 2]),
        rgbToOklab(data[p2], data[p2 + 1], data[p2 + 2]),
      ));
      vIntCount++;
    }
  }

  const hSeamMean = hSeam / h;
  const vSeamMean = vSeam / w;
  const hIntMean = hIntCount ? hInterior / hIntCount : 1e-4;
  const vIntMean = vIntCount ? vInterior / vIntCount : 1e-4;
  return {
    horizontalDeltaE: Number(hSeamMean.toFixed(4)),
    verticalDeltaE: Number(vSeamMean.toFixed(4)),
    horizontalRatio: Number((hSeamMean / Math.max(hIntMean, 1e-4)).toFixed(2)),
    verticalRatio: Number((vSeamMean / Math.max(vIntMean, 1e-4)).toFixed(2)),
    maxRatio: Number(Math.max(hSeamMean / Math.max(hIntMean, 1e-4), vSeamMean / Math.max(vIntMean, 1e-4)).toFixed(2)),
  };
}

/**
 * Deterministic periodic seam repair:
 * Uses toroidal half-shift + cosine cross-fade over a narrow band (`blendPx` px wide)
 * at the wrap seam so opposite edges match cleanly before final palette quantisation.
 */
export function repairTileSeams(img, blendPx = 2) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(data);
  const b = Math.min(blendPx, Math.floor(Math.min(w, h) / 4));
  if (b <= 0) return { width: w, height: h, data: out };

  // Pass 1: horizontal seam smoothing across x=0 and x=w-1
  const tmp = new Uint8Array(out);
  for (let y = 0; y < h; y++) {
    for (let d = 0; d < b; d++) {
      // Weight t=0.5 at edge (d=0), tapering to 0 at d=b
      const t = 0.5 * Math.cos(((d + 0.5) / b) * (Math.PI / 2));
      const li = (y * w + d) * 4;
      const ri = (y * w + (w - 1 - d)) * 4;
      for (let c = 0; c < 3; c++) {
        const lv = tmp[li + c];
        const rv = tmp[ri + c];
        out[li + c] = Math.round(lv * (1 - t) + rv * t);
        out[ri + c] = Math.round(rv * (1 - t) + lv * t);
      }
    }
  }

  // Pass 2: vertical seam smoothing across y=0 and y=h-1
  const tmp2 = new Uint8Array(out);
  for (let x = 0; x < w; x++) {
    for (let d = 0; d < b; d++) {
      const t = 0.5 * Math.cos(((d + 0.5) / b) * (Math.PI / 2));
      const ti = (d * w + x) * 4;
      const bi = ((h - 1 - d) * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const tv = tmp2[ti + c];
        const bv = tmp2[bi + c];
        out[ti + c] = Math.round(tv * (1 - t) + bv * t);
        out[bi + c] = Math.round(bv * (1 - t) + tv * t);
      }
    }
  }
  return { width: w, height: h, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. OKLab palette quantisation (with per-sub-palette / material-mask locking)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Quantise every opaque pixel to its nearest colour in OKLab.
 *
 * `paletteEntries`: default array of `{ hex, rgb, lab }`
 * `materialMask`: optional Uint8Array(w * h) indexing into `maskPalettes[maskVal]`
 * `maskPalettes`: optional array of paletteEntry arrays for per-pixel sub-palette locking
 * `normalizeL`: if true, gently stretches image L quantiles [p05..p95] toward the palette's [minL..maxL]
 * `lWeight`: weight on OKLab L axis (default 1.15 preserves value hierarchy & crisp ramps)
 * `maxColors`: optional hard cap (e.g. 16 for sprites) — iteratively merges least-frequent colour
 */
export function quantiseToPalette(
  img,
  paletteEntries,
  { materialMask = null, maskPalettes = null, normalizeL = false, lWeight = 1.15, maxColors = null } = {},
) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h * 4);

  // Compute optional luminance quantile mapping
  let srcLowL = 0, srcHighL = 1, dstLowL = 0, dstHighL = 1;
  if (normalizeL && !materialMask) {
    const ls = [];
    for (let i = 0; i < w * h; i++) {
      if (data[i * 4 + 3] < 128) continue;
      ls.push(rgbToOklab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])[0]);
    }
    if (ls.length > 4) {
      ls.sort((a, b) => a - b);
      srcLowL = ls[Math.floor(ls.length * 0.05)];
      srcHighL = ls[Math.floor(ls.length * 0.95)];
      const pLs = paletteEntries.map((p) => p.lab[0]).sort((a, b) => a - b);
      dstLowL = pLs[0];
      dstHighL = pLs[pLs.length - 1];
    }
  }

  const assignedIdx = new Int32Array(w * h).fill(-1);
  const allByHex = new Map();
  const registerEntry = (e) => {
    if (!allByHex.has(e.hex)) allByHex.set(e.hex, { ...e, count: 0 });
    return allByHex.get(e.hex);
  };
  paletteEntries.forEach(registerEntry);
  if (maskPalettes) maskPalettes.forEach((arr) => arr?.forEach(registerEntry));

  for (let i = 0; i < w * h; i++) {
    const off = i * 4;
    if (data[off + 3] < 128) {
      out[off] = out[off + 1] = out[off + 2] = out[off + 3] = 0;
      continue;
    }
    const candidates =
      materialMask && maskPalettes && maskPalettes[materialMask[i]]
        ? maskPalettes[materialMask[i]]
        : paletteEntries;
    const lab = rgbToOklab(data[off], data[off + 1], data[off + 2]);
    if (normalizeL && !materialMask && srcHighL - srcLowL > 0.04) {
      const t = Math.max(0, Math.min(1, (lab[0] - srcLowL) / (srcHighL - srcLowL)));
      lab[0] = dstLowL + t * (dstHighL - dstLowL);
    }
    let best = candidates[0];
    let bestD = Infinity;
    for (let k = 0; k < candidates.length; k++) {
      const d = oklabDistSq(lab, candidates[k].lab, lWeight);
      if (d < bestD) { bestD = d; best = candidates[k]; }
    }
    out[off] = best.rgb[0];
    out[off + 1] = best.rgb[1];
    out[off + 2] = best.rgb[2];
    out[off + 3] = 255;
    const rec = registerEntry(best);
    rec.count++;
    assignedIdx[i] = 1;
  }

  // Enforce hard maxColors cap if needed (e.g. <= 16 per sprite)
  if (maxColors && maxColors > 0) {
    let used = [...allByHex.values()].filter((e) => e.count > 0);
    while (used.length > maxColors) {
      used.sort((a, b) => a.count - b.count);
      const drop = used.shift();
      let target = used[0];
      let bestD = Infinity;
      for (const keep of used) {
        const d = oklabDistSq(drop.lab, keep.lab, lWeight);
        if (d < bestD) { bestD = d; target = keep; }
      }
      for (let i = 0; i < w * h; i++) {
        const off = i * 4;
        if (
          out[off + 3] >= 128 &&
          out[off] === drop.rgb[0] &&
          out[off + 1] === drop.rgb[1] &&
          out[off + 2] === drop.rgb[2]
        ) {
          out[off] = target.rgb[0];
          out[off + 1] = target.rgb[1];
          out[off + 2] = target.rgb[2];
          target.count++;
        }
      }
      drop.count = 0;
    }
  }

  return { width: w, height: h, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Orphan pixel removal & stray transparent-island cleanup
// ─────────────────────────────────────────────────────────────────────────────

function packRgba(data, off) {
  if (data[off + 3] < 128) return -1;
  return (data[off] << 16) | (data[off + 1] << 8) | data[off + 2];
}

export function countOrphanPixels(img, { wrap = false } = {}) {
  const { width: w, height: h, data } = img;
  let orphans = 0;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cur = packRgba(data, (y * w + x) * 4);
      if (cur === -1) continue;
      let same = 0, opaqueNeighbors = 0;
      for (const [dx, dy] of dirs) {
        let nx = x + dx, ny = y + dy;
        if (wrap) { nx = (nx + w) % w; ny = (ny + h) % h; }
        else if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const nc = packRgba(data, (ny * w + nx) * 4);
        if (nc !== -1) opaqueNeighbors++;
        if (nc === cur) same++;
      }
      if (same === 0 && opaqueNeighbors > 0) orphans++;
    }
  }
  return orphans;
}

export function removeOrphanPixels(img, { wrap = false, passes = 2, removeStraySpecks = false } = {}) {
  const { width: w, height: h } = img;
  let cur = new Uint8Array(img.data);

  // Remove stray disconnected opaque specks <= 2 px in sprites
  if (removeStraySpecks) {
    const visited = new Uint8Array(w * h);
    const components = [];
    const dirs8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
    for (let i = 0; i < w * h; i++) {
      if (visited[i] || cur[i * 4 + 3] < 128) continue;
      const comp = [];
      const stack = [i];
      visited[i] = 1;
      while (stack.length) {
        const idx = stack.pop();
        comp.push(idx);
        const x = idx % w, y = (idx / w) | 0;
        for (const [dx, dy] of dirs8) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const ni = ny * w + nx;
          if (!visited[ni] && cur[ni * 4 + 3] >= 128) {
            visited[ni] = 1;
            stack.push(ni);
          }
        }
      }
      components.push(comp);
    }
    if (components.length > 1) {
      components.sort((a, b) => b.length - a.length);
      const mainSize = components[0].length;
      for (let c = 1; c < components.length; c++) {
        if (components[c].length <= 3 && components[c].length < mainSize * 0.05) {
          for (const idx of components[c]) {
            cur[idx * 4] = cur[idx * 4 + 1] = cur[idx * 4 + 2] = cur[idx * 4 + 3] = 0;
          }
        }
      }
    }
  }

  const dirs4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let p = 0; p < passes; p++) {
    const next = new Uint8Array(cur);
    let changed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const off = (y * w + x) * 4;
        const c = packRgba(cur, off);
        if (c === -1) continue;
        let same = 0;
        const counts = new Map();
        for (const [dx, dy] of dirs4) {
          let nx = x + dx, ny = y + dy;
          if (wrap) { nx = (nx + w) % w; ny = (ny + h) % h; }
          else if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nc = packRgba(cur, (ny * w + nx) * 4);
          if (nc === -1) continue;
          if (nc === c) same++;
          counts.set(nc, (counts.get(nc) || 0) + 1);
        }
        if (same === 0 && counts.size > 0) {
          const curLab = rgbToOklab(cur[off], cur[off + 1], cur[off + 2]);
          let bestColor = c, bestScore = -Infinity;
          for (const [nc, cnt] of counts.entries()) {
            const nr = (nc >>> 16) & 255, ng = (nc >>> 8) & 255, nb = nc & 255;
            const dist = Math.sqrt(oklabDistSq(curLab, rgbToOklab(nr, ng, nb)));
            const score = cnt * 2 - dist * 5;
            if (score > bestScore) { bestScore = score; bestColor = nc; }
          }
          next[off] = (bestColor >>> 16) & 255;
          next[off + 1] = (bestColor >>> 8) & 255;
          next[off + 2] = bestColor & 255;
          changed++;
        }
      }
    }
    cur = next;
    if (changed === 0) break;
  }
  return { width: w, height: h, data: cur };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Selective outline pass for sprites (top-left light, #0b0d1a shadow side)
// ─────────────────────────────────────────────────────────────────────────────

export function measureDarkEdgeFraction(img, darkVThreshold = 0.22) {
  const { width: w, height: h, data } = img;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let boundary = 0, darkBoundary = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const off = (y * w + x) * 4;
      if (data[off + 3] < 128) continue;
      let isEdge = false;
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h || data[(ny * w + nx) * 4 + 3] < 128) {
          isEdge = true;
          break;
        }
      }
      if (!isEdge) continue;
      boundary++;
      const { v } = rgbToHsv(data[off], data[off + 1], data[off + 2]);
      if (v <= darkVThreshold) darkBoundary++;
    }
  }
  return boundary ? Number((darkBoundary / boundary).toFixed(3)) : 0;
}

/**
 * Enforce selective outline per art bible §3.1:
 * - Key light is top-left (-1, -1).
 * - Boundary pixels facing bottom-right (nx + ny > 0.1) receive outlineHex (#0b0d1a).
 * - Boundary pixels facing top-left (nx + ny < -0.1) that are black/too dark get lifted
 *   to the darkest non-black ramp tone of their interior neighbor, targeting darkEdgeFraction 0.45..0.75.
 */
export function applySelectiveOutline(img, paletteEntries, { outlineHex = '#0b0d1a', shadowThreshold = 0.05 } = {}) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(data);
  const outlineRgb = hexToRgb(outlineHex);
  const dirs8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  const dirs4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const nonBlackPalette = paletteEntries.filter((e) => e.hsv.v > 0.16);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const off = (y * w + x) * 4;
      if (data[off + 3] < 128) continue;
      let isEdge = false;
      for (const [dx, dy] of dirs4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h || data[(ny * w + nx) * 4 + 3] < 128) {
          isEdge = true;
          break;
        }
      }
      if (!isEdge) continue;

      // Estimate outward normal from transparent neighbors in 3x3 window
      let nx = 0, ny = 0;
      for (const [dx, dy] of dirs8) {
        const px = x + dx, py = y + dy;
        if (px < 0 || px >= w || py < 0 || py >= h || data[(py * w + px) * 4 + 3] < 128) {
          nx += dx;
          ny += dy;
        }
      }
      const len = Math.hypot(nx, ny) || 1;
      // Dot product with shadow direction (+1, +1)/sqrt(2)
      const shadowDot = ((nx + ny) / len) * Math.SQRT1_2;

      if (shadowDot >= shadowThreshold) {
        out[off] = outlineRgb[0];
        out[off + 1] = outlineRgb[1];
        out[off + 2] = outlineRgb[2];
      } else if (shadowDot <= -0.15) {
        // Lit side: if currently black/outline, lift to a mid-dark non-black tone matching interior neighbor
        const curHsv = rgbToHsv(data[off], data[off + 1], data[off + 2]);
        if (curHsv.v <= 0.18 && nonBlackPalette.length > 0) {
          // Sample inward neighbor
          let refLab = null;
          for (const [dx, dy] of dirs4) {
            const ix = x + dx, iy = y + dy;
            if (ix < 0 || ix >= w || iy < 0 || iy >= h) continue;
            const ioff = (iy * w + ix) * 4;
            if (data[ioff + 3] >= 128 && rgbToHsv(data[ioff], data[ioff + 1], data[ioff + 2]).v > 0.2) {
              refLab = rgbToOklab(data[ioff], data[ioff + 1], data[ioff + 2]);
              break;
            }
          }
          if (refLab) {
            // Choose a palette color slightly darker than interior neighbor (darkest ramp step, not black)
            const targetLab = [Math.max(0.28, refLab[0] - 0.14), refLab[1], refLab[2]];
            let best = nonBlackPalette[0], bestD = Infinity;
            for (const p of nonBlackPalette) {
              if (p.hsv.v <= 0.22) continue;
              const d = oklabDistSq(targetLab, p.lab, 1.2);
              if (d < bestD) { bestD = d; best = p; }
            }
            out[off] = best.rgb[0];
            out[off + 1] = best.rgb[1];
            out[off + 2] = best.rgb[2];
          }
        }
      }
    }
  }
  return { width: w, height: h, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5b. Deterministic hard cast shadow for top-down landmarks (sun top-left -> shadow lower-right)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Bake a crisp hard cast shadow projecting `(dx, dy)` pixels to the lower-right
 * beneath an opaque landmark sprite, per art bible §3.1 (>= 6 px along stage sun direction).
 * Uses solid silhouette projection at `shadowAlpha` (default 170, `#0b0d1a`) on a padded canvas.
 */
export function addHardCastShadow(img, { dx = 6, dy = 6, shadowHex = '#0b0d1a', shadowAlpha = 175, minRowRatio = 0 } = {}) {
  const { width: w, height: h, data } = img;
  const outW = w + Math.max(0, dx);
  const outH = h + Math.max(0, dy);
  const out = new Uint8Array(outW * outH * 4);
  const [sr, sg, sb] = hexToRgb(shadowHex);

  // Project cast shadow along the diagonal ray from (0,0) to (dx, dy) so shadow connects solidly to base
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
  for (let s = 1; s <= steps; s++) {
    const ox = Math.round((dx * s) / steps);
    const oy = Math.round((dy * s) / steps);
    for (let y = 0; y < h; y++) {
      if (minRowRatio > 0 && y > h * minRowRatio) continue;
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] < 128) continue;
        const tx = x + ox, ty = y + oy;
        if (tx < 0 || tx >= outW || ty < 0 || ty >= outH) continue;
        const di = (ty * outW + tx) * 4;
        out[di] = sr;
        out[di + 1] = sg;
        out[di + 2] = sb;
        out[di + 3] = shadowAlpha;
      }
    }
  }

  // Composite original opaque sprite on top
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4;
      if (data[si + 3] < 128) continue;
      const di = (y * outW + x) * 4;
      out[di] = data[si];
      out[di + 1] = data[si + 1];
      out[di + 2] = data[si + 2];
      out[di + 3] = 255;
    }
  }

  return { width: outW, height: outH, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Full clean pipeline & quality metrics
// ─────────────────────────────────────────────────────────────────────────────

export function analyzeImage(img, allowedPalette = null, { wrap = false } = {}) {
  const { width: w, height: h, data } = img;
  const allowedSet = allowedPalette ? new Set(allowedPalette.map((p) => p.hex)) : null;
  const unique = new Set();
  const vs = [];
  let sumS = 0, opaqueCount = 0, forbiddenMagenta = 0, offPalette = 0;

  for (let i = 0; i < w * h; i++) {
    const off = i * 4;
    if (data[off + 3] < 128) continue;
    opaqueCount++;
    const r = data[off], g = data[off + 1], b = data[off + 2];
    const hex = rgbToHex(r, g, b);
    unique.add(hex);
    if (allowedSet && !allowedSet.has(hex)) offPalette++;
    if (isForbiddenMagenta(r, g, b)) forbiddenMagenta++;
    const hsv = rgbToHsv(r, g, b);
    vs.push(hsv.v);
    sumS += hsv.s;
  }
  vs.sort((a, b) => a - b);
  const pct = (p) => (vs.length ? Number(vs[Math.min(vs.length - 1, Math.floor(vs.length * p))].toFixed(3)) : 0);

  return {
    width: w,
    height: h,
    opaquePixels: opaqueCount,
    uniqueColors: unique.size,
    offPalettePixels: offPalette,
    forbiddenMagentaPixels: forbiddenMagenta,
    orphanPixels: countOrphanPixels(img, { wrap }),
    darkEdgeFraction: measureDarkEdgeFraction(img),
    meanS: opaqueCount ? Number((sumS / opaqueCount).toFixed(3)) : 0,
    vP05: pct(0.05),
    vP50: pct(0.5),
    vP95: pct(0.95),
  };
}

/**
 * End-to-end deterministic clean-up for one image.
 */
export function cleanImage(img, {
  targetW = null,
  targetH = null,
  autoUnscale = true,
  trimBBox = false,
  padPx = 0,
  paletteEntries,
  materialMask = null,
  maskPalettes = null,
  normalizeL = false,
  lWeight = 1.15,
  maxColors = null,
  seamless = false,
  seamBlendPx = 2,
  orphanPasses = 2,
  removeStraySpecks = false,
  selectiveOutline = false,
  outlineHex = '#0b0d1a',
  shadowThreshold = 0.05,
} = {}) {
  const gridInfo = detectPixelGridScale(img);
  let workW = targetW;
  let workH = targetH;
  if (!workW && !workH && autoUnscale && gridInfo.scale > 1) {
    workW = Math.round(img.width / gridInfo.scale);
    workH = Math.round(img.height / gridInfo.scale);
  }

  let cur = snapDownscale(img, workW ?? img.width, workH ?? img.height, { trimBBox, padPx });

  const seamBefore = seamless ? measureSeamError(cur) : null;
  if (seamless && seamBlendPx > 0) {
    cur = repairTileSeams(cur, seamBlendPx);
  }

  cur = quantiseToPalette(cur, paletteEntries, {
    materialMask,
    maskPalettes,
    normalizeL,
    lWeight,
    maxColors,
  });

  const orphansBefore = countOrphanPixels(cur, { wrap: seamless });
  if (orphanPasses > 0 || removeStraySpecks) {
    cur = removeOrphanPixels(cur, { wrap: seamless, passes: orphanPasses, removeStraySpecks });
  }

  if (selectiveOutline) {
    cur = applySelectiveOutline(cur, paletteEntries, { outlineHex, shadowThreshold });
    if (orphanPasses > 0) {
      cur = removeOrphanPixels(cur, { wrap: false, passes: 1, removeStraySpecks: false });
    }
  }

  const seamAfter = seamless ? measureSeamError(cur) : null;
  const stats = analyzeImage(cur, paletteEntries, { wrap: seamless });

  return {
    image: cur,
    report: {
      inputSize: [img.width, img.height],
      outputSize: [cur.width, cur.height],
      detectedGrid: gridInfo,
      orphansBefore,
      orphansAfter: stats.orphanPixels,
      seamBefore,
      seamAfter,
      ...stats,
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI entrypoint
// ─────────────────────────────────────────────────────────────────────────────
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const getArg = (flag, def = null) => {
    const i = args.indexOf(flag);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
  };
  const hasFlag = (flag) => args.includes(flag);

  const inPath = getArg('--in');
  const outPath = getArg('--out');
  const palPath = getArg('--palette');
  if (!inPath || !outPath || !palPath) {
    console.error('Usage: node tools/artgen/clean.mjs --in <in.png> --out <out.png> --palette <pal.json> [--sub a,b] [--w N] [--h N] [--seamless] [--outline] [--trim] [--normalize-l] [--max-colors N]');
    process.exit(1);
  }
  const palObj = loadPaletteFile(palPath);
  const sub = getArg('--sub') ? getArg('--sub').split(',') : null;
  const paletteEntries = selectPaletteColors(palObj, { subPalettes: sub, includeShared: !hasFlag('--no-shared') });
  const img = readPng(inPath);
  const res = cleanImage(img, {
    targetW: getArg('--w') ? Number(getArg('--w')) : null,
    targetH: getArg('--h') ? Number(getArg('--h')) : null,
    trimBBox: hasFlag('--trim'),
    paletteEntries,
    normalizeL: hasFlag('--normalize-l'),
    maxColors: getArg('--max-colors') ? Number(getArg('--max-colors')) : null,
    seamless: hasFlag('--seamless'),
    selectiveOutline: hasFlag('--outline'),
  });
  writePng(outPath, res.image);
  console.log(JSON.stringify(res.report, null, 2));
}
