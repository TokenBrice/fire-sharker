#!/usr/bin/env node
// Fire Sharker — Wave D Shard D3: Deterministic Classic Landmarks Shadow & Selective Outline Polish.
//
// Fixes:
//   1. classic_s6-landmarks: `v8p_lm_s6_wreck` (45x48) — strips skewing lower-left shadow, applies crisp SE
//      selective outline (de in [0.45, 0.75]), and casts a height-field 45-deg SE #0b0d1a@150 shadow inside 45x48.
//   2. classic_s8-landmarks: `v8p_lm_s8_sea_fort_crane`, `v8p_lm_s8_sea_fort_oct`, `v8p_lm_s8_net_pens`,
//      `v8p_lm_s8_fishing_nets` — idempotent NW selective outline lift (de in [0.45, 0.75]), zero silhouette/shadow drift.
//   3. classic_s9-landmarks: `v8p_lm_s9_mast` (48x51) — strips east-skewed guy-wire shadow curtain and casts a true
//      45-deg SE height-projected #0b0d1a@150 shadow inside 48x51 with crisp SE outline readability.
//
// Usage:
//   node tools/artgen/stages/wave_d3_classic_polish.mjs           # apply deterministic fixes in place
//   node tools/artgen/stages/wave_d3_classic_polish.mjs --check   # verify art-bible gates & byte-for-byte identity
//   node tools/artgen/stages/wave_d3_classic_polish.mjs --qa      # write 4x before/after QA boards in nb3-raw/
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { hexToRgb, isForbiddenMagenta, rgbToHex, rgbToHsv } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_RGB } from '../landmarkShadow.mjs';
import { castDepthFieldShadow } from '../nb3.mjs';
import { codedWreckV2 } from './classic_s6_landmarks.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const QA_DIR = join(ROOT, 'agents/graphics-review/nb3-raw/wD-classic-polish');
const K_RGB = hexToRgb(LANDMARK_SHADOW_HEX);

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function cropSub(img, x0, y0, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcOff = ((y0 + y) * img.width + x0) * 4;
    data.set(img.data.subarray(srcOff, srcOff + w * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

function blitSub(dst, src, x0, y0) {
  for (let y = 0; y < src.height; y++) {
    const dstOff = ((y0 + y) * dst.width + x0) * 4;
    const srcOff = y * src.width * 4;
    dst.data.set(src.data.subarray(srcOff, srcOff + src.width * 4), dstOff);
  }
}

function isHazardYellow(r, g, b) {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= 40 && h <= 62 && s > 0.6 && v > 0.7;
}

export function measureLandmark(img) {
  const { width: w, height: h, data } = img;
  const isOp = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] === 255;
  let ox = 0, oy = 0, oc = 0;
  let sx = 0, sy = 0, sc = 0;
  let edge = 0, dark22 = 0, dark30 = 0;
  let badShadow = 0, magenta = 0, yellow = 0;
  const cols = new Set();

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const a = data[o + 3];
      if (a === 0) continue;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      if (a === 255) {
        ox += x; oy += y; oc++;
        cols.add(rgbToHex(r, g, b));
        if (isForbiddenMagenta(r, g, b)) magenta++;
        if (isHazardYellow(r, g, b)) yellow++;
        if (!isOp(x - 1, y) || !isOp(x + 1, y) || !isOp(x, y - 1) || !isOp(x, y + 1)) {
          edge++;
          const { v } = rgbToHsv(r, g, b);
          if (v <= 0.22) dark22++;
          if (v <= 0.3) dark30++;
        }
      } else {
        if (a !== LANDMARK_SHADOW_ALPHA || r !== K_RGB[0] || g !== K_RGB[1] || b !== K_RGB[2]) {
          badShadow++;
        }
        sx += x; sy += y; sc++;
      }
    }
  }
  return {
    w,
    h,
    colors: cols.size,
    opaquePx: oc,
    shadowPx: sc,
    shDx: sc && oc ? Number((sx / sc - ox / oc).toFixed(2)) : 0,
    shDy: sc && oc ? Number((sy / sc - oy / oc).toFixed(2)) : 0,
    de22: edge ? Number((dark22 / edge).toFixed(3)) : 0,
    de30: edge ? Number((dark30 / edge).toFixed(3)) : 0,
    badShadow,
    magenta,
    yellow,
  };
}

function fitToCanvas(img, targetW, targetH) {
  const out = new Uint8Array(targetW * targetH * 4);
  const copyW = Math.min(img.width, targetW);
  const copyH = Math.min(img.height, targetH);
  for (let y = 0; y < copyH; y++) {
    out.set(img.data.subarray(y * img.width * 4, y * img.width * 4 + copyW * 4), y * targetW * 4);
  }
  return { width: targetW, height: targetH, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Classic S6: v8p_lm_s6_wreck (45x48) — 45° SE Shadow & Selective SE Outline
// ─────────────────────────────────────────────────────────────────────────────

function buildClassicS6Wreck() {
  const W = 45;
  const H = 48;
  // Deterministic base from codedWreckV2() (guaranteed identical regardless of current landmarks.png)
  const base = codedWreckV2();
  if (base.width !== W || base.height !== H) {
    throw new Error(`Expected codedWreckV2() to be ${W}x${H}, got ${base.width}x${base.height}`);
  }

  // Step 1: Strip translucent shadow pixels and smoothly curve the NE/E dune horn inside x <= 39
  // (never a harsh straight vertical cut!) so opaque pixels stay a strict subset of the original
  // footprint while leaving 5 px E & 5 px S margin inside exact 45x48 for a 45-degree SE shadow.
  const body = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let y = 0; y < H; y++) {
    // Gentle curved right-hand dune horn margin: xMax curves from 35 at y=0..2 -> 39 at y=8..18 -> 38 at y=22
    const curveMaxX = y < 6 ? 35 + Math.floor(y * 0.7) : y <= 18 ? 39 : 39 - Math.floor((y - 18) * 0.25);
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      if (base.data[o + 3] !== 255) continue;
      if (x > curveMaxX) continue;
      body.data[o] = base.data[o];
      body.data[o + 1] = base.data[o + 1];
      body.data[o + 2] = base.data[o + 2];
      body.data[o + 3] = 255;
    }
  }

  // Step 2: Clean away tiny disconnected 1-3 px windward sand-ripple specks so the NW dune toe is crisp
  // and has zero stray dark outline dots or speckled shadow holes.
  {
    const vis = new Uint8Array(W * H);
    const comps = [];
    const dirs8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
    for (let i = 0; i < W * H; i++) {
      if (vis[i] || body.data[i * 4 + 3] !== 255) continue;
      const comp = [];
      const stack = [i];
      vis[i] = 1;
      while (stack.length) {
        const cur = stack.pop();
        comp.push(cur);
        const cx = cur % W, cy = (cur / W) | 0;
        for (const [dx, dy] of dirs8) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          if (!vis[ni] && body.data[ni * 4 + 3] === 255) {
            vis[ni] = 1;
            stack.push(ni);
          }
        }
      }
      comps.push(comp);
    }
    comps.sort((a, b) => b.length - a.length);
    for (let c = 1; c < comps.length; c++) {
      // Keep the exposed port wingtip cluster (size >= 6), drop tiny 1-5 px floating sand specks
      if (comps[c].length < 6) {
        for (const idx of comps[c]) {
          body.data[idx * 4] = 0;
          body.data[idx * 4 + 1] = 0;
          body.data[idx * 4 + 2] = 0;
          body.data[idx * 4 + 3] = 0;
        }
      }
    }
    // Also close tiny 1px enclosed transparent pinholes inside the sand drift with warm sand #d6aa66
    const [sr, sg, sb] = hexToRgb('#d6aa66');
    const fillSnap = body.data.slice();
    const opSnap = (x, y) => x >= 0 && y >= 0 && x < W && y < H && fillSnap[(y * W + x) * 4 + 3] === 255;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        if (opSnap(x, y)) continue;
        // Close interior sand-ripple holes (surrounded by >= 3 opaque neighbors in the windward sand zone)
        const nCount = (opSnap(x - 1, y) ? 1 : 0) + (opSnap(x + 1, y) ? 1 : 0) + (opSnap(x, y - 1) ? 1 : 0) + (opSnap(x, y + 1) ? 1 : 0);
        if (nCount >= 3 && y < 30 && x < 36) {
          const o = (y * W + x) * 4;
          body.data[o] = sr; body.data[o + 1] = sg; body.data[o + 2] = sb; body.data[o + 3] = 255;
        }
      }
    }
  }

  // Step 3: Flood-fill exterior transparent pixels from the image border so we ONLY outline the true
  // outer silhouette (never internal ripple cavities in the windward sand slope!).
  const isOp = (x, y) => x >= 0 && y >= 0 && x < W && y < H && body.data[(y * W + x) * 4 + 3] === 255;
  const extEmpty = new Uint8Array(W * H);
  {
    const q = [];
    const push = (x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = y * W + x;
      if (extEmpty[i] || isOp(x, y)) return;
      extEmpty[i] = 1;
      q.push(i);
    };
    for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
    for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
    for (let head = 0; head < q.length; head++) {
      const cur = q[head];
      const cx = cur % W, cy = (cur / W) | 0;
      push(cx - 1, cy); push(cx + 1, cy); push(cx, cy - 1); push(cx, cy + 1);
    }
  }
  const isExt = (x, y) => x < 0 || y < 0 || x >= W || y >= H || extEmpty[y * W + x] === 1;

  // Classify steel vs sand BEFORE outlining, and apply crisp #0b0d1a selective outline ONLY on the
  // true SE exterior silhouette (lee slip-face & shadowed wreckage underside; NEVER on windward NW sand!).
  const outlined = { width: W, height: H, data: body.data.slice() };
  const isSteelMask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!isOp(x, y)) continue;
      const o = (y * W + x) * 4;
      const r = body.data[o], g = body.data[o + 1], b = body.data[o + 2];
      if ((r - b) < 28 && !(r === K_RGB[0] && g === K_RGB[1] && b === K_RGB[2])) {
        isSteelMask[y * W + x] = 1;
      }
    }
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!isOp(x, y)) continue;
      const openW = isExt(x - 1, y);
      const openN = isExt(x, y - 1);
      const openE = isExt(x + 1, y);
      const openS = isExt(x, y + 1);
      if (!openW && !openN && !openE && !openS) continue;

      const o = (y * W + x) * 4;
      const seFacing = openE || openS;
      const nwOnly = (openW || openN) && !seFacing;

      if (seFacing) {
        // Keep the NW windward sand slope soft & sunlit; apply crisp #0b0d1a on SE lee slip-face & wreckage
        const inWindwardSand = !isSteelMask[y * W + x] && (x + y < 34);
        if (!inWindwardSand) {
          outlined.data[o] = K_RGB[0];
          outlined.data[o + 1] = K_RGB[1];
          outlined.data[o + 2] = K_RGB[2];
        }
      } else if (nwOnly) {
        const { v } = rgbToHsv(outlined.data[o], outlined.data[o + 1], outlined.data[o + 2]);
        if (v < 0.3) {
          const [r, g, b] = hexToRgb('#be8950');
          outlined.data[o] = r; outlined.data[o + 1] = g; outlined.data[o + 2] = b;
        }
      }
    }
  }

  // Step 4: Height/depth map for castDepthFieldShadow:
  // - Exposed crashed fighter (fuselage, tail fin, starboard wing) = tallest (220..255 -> 5 px 45° SE shadow)
  // - Steep lee slip-face of dune burying nose (x >= 25) = mid-tall (210 -> 4-5 px 45° SE shadow)
  // - Low windward sand slope (NW) = low (40 -> 2 px shadow, fully occluded by body!)
  const depth = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      if (outlined.data[o + 3] !== 255) continue;
      let hVal;
      if (isSteelMask[y * W + x] || y >= 24) {
        hVal = (x < 16 && y > 26) ? 255 : 230;
      } else if (x >= 24) {
        hVal = 215;
      } else {
        hVal = 30;
      }
      depth.data[o] = hVal;
      depth.data[o + 1] = hVal;
      depth.data[o + 2] = hVal;
      depth.data[o + 3] = 255;
    }
  }

  const shadowed = castDepthFieldShadow(outlined, depth, {
    maxShadowLen: 5,
    minShadowLen: 1,
    fallbackLen: 4,
    shadowRgb: LANDMARK_SHADOW_RGB,
    shadowAlpha: LANDMARK_SHADOW_ALPHA,
  });

  // Preserve exact top-left body origin inside 45x48
  let bx0 = W, by0 = H;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (outlined.data[(y * W + x) * 4 + 3] === 255) {
        if (x < bx0) bx0 = x;
        if (y < by0) by0 = y;
      }
    }
  }
  const out = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let y = 0; y < shadowed.height; y++) {
    const dy = by0 + y;
    if (dy >= H) continue;
    for (let x = 0; x < shadowed.width; x++) {
      const dx = bx0 + x;
      if (dx >= W) continue;
      const so = (y * shadowed.width + x) * 4;
      const doff = (dy * W + dx) * 4;
      // Suppress stray 1px shadow specks inside the low NW windward sand-ripple toe
      if (shadowed.data[so + 3] > 0 && shadowed.data[so + 3] < 255 && (dx + dy < 36)) continue;
      out.data[doff] = shadowed.data[so];
      out.data[doff + 1] = shadowed.data[so + 1];
      out.data[doff + 2] = shadowed.data[so + 2];
      out.data[doff + 3] = shadowed.data[so + 3];
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Classic S8: 4 NW Selective Outline Fixes (zero alpha / shadow drift)
// ─────────────────────────────────────────────────────────────────────────────

const S8_OUTLINE_TARGETS = {
  v8p_lm_s8_sea_fort_crane: { fallbackHex: '#727a82', allowThinDiag: false },
  v8p_lm_s8_sea_fort_oct: { fallbackHex: '#727a82', allowThinDiag: false },
  v8p_lm_s8_net_pens: { fallbackHex: '#874832', allowThinDiag: true, normalThresh: -0.15 },
  v8p_lm_s8_fishing_nets: { fallbackHex: '#874832', allowThinDiag: false },
};

/**
 * Idempotent snapshot-based NW selective outline lift:
 * Lightens dark (v < 0.30) outer edge pixels facing NW into adjacent warm/lit interior ramp tones
 * (v >= 0.30) without altering alpha, silhouette, bounds, or #0b0d1a@150 cast shadows.
 */
function lightenNwOutline(img, { fallbackHex, allowThinDiag = false, normalThresh = -0.15 }) {
  const { width: w, height: h, data: src } = img;
  const out = src.slice();
  const [fr, fg, fb] = hexToRgb(fallbackHex);
  const isOp = (x, y) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] === 255;
  const vAt = (x, y) => {
    const o = (y * w + x) * 4;
    return rgbToHsv(src[o], src[o + 1], src[o + 2]).v;
  };
  const DIRS8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOp(x, y)) continue;
      if (vAt(x, y) >= 0.3) continue; // already lit/mid -> idempotent!

      const openW = !isOp(x - 1, y);
      const openN = !isOp(x, y - 1);
      const openE = !isOp(x + 1, y);
      const openS = !isOp(x, y + 1);
      if (!openW && !openN && !openE && !openS) continue;

      const pureNw = (openW || openN) && !openE && !openS;
      let shouldLift = pureNw;

      if (!shouldLift && allowThinDiag && (openW || openN)) {
        // For thin 1-2 px net ropes & buoy rims where opposite sides may both be open,
        // compute 3x3 outward normal and lift only if it clearly faces NW.
        let nx = 0, ny = 0;
        for (const [dx, dy] of DIRS8) {
          if (!isOp(x + dx, y + dy)) {
            nx += dx;
            ny += dy;
          }
        }
        const len = Math.hypot(nx, ny) || 1;
        const seDot = ((nx + ny) / len) * Math.SQRT1_2;
        if (seDot <= normalThresh) shouldLift = true;
      }

      if (!shouldLift) continue;

      // Sample material-matched mid/warm interior tone (v in [0.30, 0.72]) so timber & red buoys stay crisp
      // and never bleed pale white foam/highlights onto outer rims; fallback to higher v <= 0.85 or fallbackHex.
      let best = null;
      let bestScore = -Infinity;
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1], [1, -1], [2, 0], [0, 2]]) {
        const ix = x + dx, iy = y + dy;
        if (!isOp(ix, iy)) continue;
        const io = (iy * w + ix) * 4;
        const r = src[io], g = src[io + 1], b = src[io + 2];
        const { v } = rgbToHsv(r, g, b);
        if (v < 0.3 || v > 0.82) continue;
        // Prefer crisp mid-tone ramp steps (v ~ 0.48..0.60) over stark white highlights
        const score = -Math.abs(v - 0.54) - (Math.abs(dx) + Math.abs(dy)) * 0.04;
        if (score > bestScore) {
          bestScore = score;
          best = [r, g, b];
        }
      }
      const o = (y * w + x) * 4;
      const [nr, ng, nb] = best ?? [fr, fg, fb];
      out[o] = nr;
      out[o + 1] = ng;
      out[o + 2] = nb;
    }
  }
  return { width: w, height: h, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Classic S9: v8p_lm_s9_mast (48x51) — True 45° SE Height-Projected Shadow
// ─────────────────────────────────────────────────────────────────────────────

function fixClassicS9Mast(srcImg) {
  const W = srcImg.width;
  const H = srcImg.height;
  if (W !== 48 || H !== 51) {
    throw new Error(`Expected v8p_lm_s9_mast to be 48x51, got ${W}x${H}`);
  }

  // Strip all existing translucent shadow pixels (east-running guy-wire curtain) while preserving
  // the exact opaque body silhouette inside x in [0..36], y in [0..42].
  const body = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    if (srcImg.data[o + 3] === 255) {
      body.data[o] = srcImg.data[o];
      body.data[o + 1] = srcImg.data[o + 1];
      body.data[o + 2] = srcImg.data[o + 2];
      body.data[o + 3] = 255;
    }
  }

  // Idempotent selective SE outline pass on the hut, radome, and mast hub
  // so shadowed SE outer edges read crisply against arctic snow (de in [0.45, 0.75], zero stray wire dots!).
  const isOp = (x, y) => x >= 0 && y >= 0 && x < W && y < H && body.data[(y * W + x) * 4 + 3] === 255;
  const outlined = { width: W, height: H, data: body.data.slice() };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!isOp(x, y)) continue;
      const openW = !isOp(x - 1, y);
      const openN = !isOp(x, y - 1);
      const openE = !isOp(x + 1, y);
      const openS = !isOp(x, y + 1);
      if (!openE && !openS) continue;
      const onStructure = y >= 25 || (x >= 14 && x <= 19 && y >= 6 && y <= 12);
      const onAnchor = y <= 10 && (x <= 4 || x >= 31) && openS;
      if (onStructure || onAnchor) {
        const o = (y * W + x) * 4;
        outlined.data[o] = K_RGB[0];
        outlined.data[o + 1] = K_RGB[1];
        outlined.data[o + 2] = K_RGB[2];
      }
    }
  }

  // Height/depth field for castDepthFieldShadow:
  //   - Rectangular arctic control hut (x 0..19, y 26..42): solid height -> 8 px 45° SE shadow (reaches y=50!)
  //   - Spherical radome (x 22..36, y 26..42): dome profile -> 6..8 px 45° SE shadow (reaches x=44, y=50!)
  //   - Slender central mast spire core (x 15..17, y 7..9): crisp 12 px 45° SE spire shadow needle
  //   - Thin guy wires & anchor stakes: 1 px subtle drop shadow (no giant east-skewing curtain!)
  const depth = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      if (outlined.data[o + 3] !== 255) continue;
      let hVal = 10; // guy wires & anchor stakes -> minShadowLen (1 px)
      if (y >= 26 && x <= 20) {
        // Control hut: crisp 8 px 45° SE shadow
        hVal = 165;
      } else if (y >= 26 && x >= 21) {
        // Radome dome centered around (29, 34): peak -> 8 px, rim -> 6 px
        const d = Math.hypot((x - 29) / 7.5, (y - 34) / 8);
        hVal = Math.round(170 - Math.min(1, d) * 35);
      } else if (x >= 15 && x <= 17 && y >= 7 && y <= 9) {
        // Slender central mast spire core -> crisp 12 px 45° SE needle shadow
        hVal = 255;
      }
      depth.data[o] = hVal;
      depth.data[o + 1] = hVal;
      depth.data[o + 2] = hVal;
      depth.data[o + 3] = 255;
    }
  }

  // Find opaque top-left origin (x0, y0) so the shadowed sprite stays pixel-locked inside 48x51
  let bx0 = W, by0 = H;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (outlined.data[(y * W + x) * 4 + 3] === 255) {
        if (x < bx0) bx0 = x;
        if (y < by0) by0 = y;
      }
    }
  }

  const shadowed = castDepthFieldShadow(outlined, depth, {
    maxShadowLen: 12,
    minShadowLen: 1,
    fallbackLen: 8,
    shadowRgb: LANDMARK_SHADOW_RGB,
    shadowAlpha: LANDMARK_SHADOW_ALPHA,
  });

  const out = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let y = 0; y < shadowed.height; y++) {
    const dy = by0 + y;
    if (dy >= H) continue;
    for (let x = 0; x < shadowed.width; x++) {
      const dx = bx0 + x;
      if (dx >= W) continue;
      const so = (y * shadowed.width + x) * 4;
      const doff = (dy * W + dx) * 4;
      out.data[doff] = shadowed.data[so];
      out.data[doff + 1] = shadowed.data[so + 1];
      out.data[doff + 2] = shadowed.data[so + 2];
      out.data[doff + 3] = shadowed.data[so + 3];
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pack builders + strict art-bible validator
// ─────────────────────────────────────────────────────────────────────────────

function loadPackFromDisk(packName) {
  const dir = join(ROOT, 'assets/sprites', packName);
  const manPath = join(dir, 'manifest.json');
  const man = JSON.parse(readFileSync(manPath, 'utf8'));
  const pngPath = join(dir, man.image);
  const img = readPng(pngPath);
  return { dir, manPath, pngPath, man, img };
}

function buildAllPacks() {
  const outputs = [];
  const audits = [];

  // --- Pack 1: classic_s6-landmarks ---
  {
    const p = loadPackFromDisk('classic_s6-landmarks');
    const sheet = { width: p.img.width, height: p.img.height, data: p.img.data.slice() };
    const wreckSpec = p.man.sprites.find((s) => s.id === 'v8p_lm_s6_wreck');
    const fixedWreck = buildClassicS6Wreck();
    blitSub(sheet, fixedWreck, wreckSpec.x, wreckSpec.y);

    const m = measureLandmark(fixedWreck);
    audits.push({ pack: 'classic_s6-landmarks', id: 'v8p_lm_s6_wreck', ...m });
    assertGate('v8p_lm_s6_wreck', m, { maxColors: 16, requireDe: true, requireSeShadow: true });

    const pngBuf = encodePng(sheet);
    const imgSha = sha256(pngBuf);
    const sprites = p.man.sprites.map((s) =>
      s.id === 'v8p_lm_s6_wreck' ? { ...s, colors: m.colors } : s,
    );
    const manObj = { ...p.man, imageSha256: imgSha, sprites };
    const manBuf = Buffer.from(`${JSON.stringify(manObj, null, 1)}\n`);
    outputs.push({
      pack: 'classic_s6-landmarks',
      pngPath: p.pngPath,
      manPath: p.manPath,
      pngBuf,
      manBuf,
      imgSha,
      manSha: sha256(manBuf),
    });
  }

  // --- Pack 2: classic_s8-landmarks ---
  {
    const p = loadPackFromDisk('classic_s8-landmarks');
    const sheet = { width: p.img.width, height: p.img.height, data: p.img.data.slice() };
    const colorMap = new Map();

    for (const [id, opts] of Object.entries(S8_OUTLINE_TARGETS)) {
      const sp = p.man.sprites.find((s) => s.id === id);
      const sub = cropSub(sheet, sp.x, sp.y, sp.w, sp.h);
      const fixed = lightenNwOutline(sub, opts);
      blitSub(sheet, fixed, sp.x, sp.y);
      const m = measureLandmark(fixed);
      colorMap.set(id, m.colors);
      audits.push({ pack: 'classic_s8-landmarks', id, ...m });
      assertGate(id, m, { maxColors: 16, requireDe: true, requireSeShadow: true });
    }

    const pngBuf = encodePng(sheet);
    const imgSha = sha256(pngBuf);
    const sprites = p.man.sprites.map((s) =>
      colorMap.has(s.id) ? { ...s, colors: colorMap.get(s.id) } : s,
    );
    const manObj = { ...p.man, imageSha256: imgSha, sprites };
    const manBuf = Buffer.from(`${JSON.stringify(manObj, null, 2)}\n`);
    outputs.push({
      pack: 'classic_s8-landmarks',
      pngPath: p.pngPath,
      manPath: p.manPath,
      pngBuf,
      manBuf,
      imgSha,
      manSha: sha256(manBuf),
    });
  }

  // --- Pack 3: classic_s9-landmarks ---
  {
    const p = loadPackFromDisk('classic_s9-landmarks');
    const sheet = { width: p.img.width, height: p.img.height, data: p.img.data.slice() };
    const mastSpec = p.man.sprites.find((s) => s.id === 'v8p_lm_s9_mast');
    const mastSub = cropSub(sheet, mastSpec.x, mastSpec.y, mastSpec.w, mastSpec.h);
    const fixedMast = fixClassicS9Mast(mastSub);
    blitSub(sheet, fixedMast, mastSpec.x, mastSpec.y);

    const m = measureLandmark(fixedMast);
    audits.push({ pack: 'classic_s9-landmarks', id: 'v8p_lm_s9_mast', ...m });
    assertGate('v8p_lm_s9_mast', m, { maxColors: 15, requireDe: true, requireSeShadow: true, minSeAngleDeg: 25, maxSeAngleDeg: 65 });

    const pngBuf = encodePng(sheet);
    const imgSha = sha256(pngBuf);
    const sprites = p.man.sprites.map((s) =>
      s.id === 'v8p_lm_s9_mast' ? { ...s, colors: m.colors } : s,
    );
    const manObj = { ...p.man, imageSha256: imgSha, sprites };
    const manBuf = Buffer.from(`${JSON.stringify(manObj, null, 1)}\n`);
    outputs.push({
      pack: 'classic_s9-landmarks',
      pngPath: p.pngPath,
      manPath: p.manPath,
      pngBuf,
      manBuf,
      imgSha,
      manSha: sha256(manBuf),
    });
  }

  return { outputs, audits };
}

function assertGate(id, m, { maxColors = 16, requireDe = true, requireSeShadow = true, minSeAngleDeg = 15, maxSeAngleDeg = 75 } = {}) {
  const errs = [];
  if (m.colors > maxColors) errs.push(`colors=${m.colors} > ${maxColors}`);
  if (m.badShadow > 0) errs.push(`badShadow=${m.badShadow}`);
  if (m.magenta > 0) errs.push(`magenta=${m.magenta}`);
  if (m.yellow > 0) errs.push(`yellow=${m.yellow}`);
  if (requireSeShadow) {
    if (!(m.shDx > 0 && m.shDy > 0)) {
      errs.push(`shadow not SE: shDx=${m.shDx}, shDy=${m.shDy}`);
    } else {
      const deg = (Math.atan2(m.shDy, m.shDx) * 180) / Math.PI;
      if (deg < minSeAngleDeg || deg > maxSeAngleDeg) {
        errs.push(`shadow angle ${deg.toFixed(1)}° outside [${minSeAngleDeg}°, ${maxSeAngleDeg}°]`);
      }
    }
  }
  if (requireDe) {
    if (m.de22 < 0.45 || m.de22 > 0.75) errs.push(`de22=${m.de22} outside [0.45, 0.75]`);
    if (m.de30 < 0.45 || m.de30 > 0.75) errs.push(`de30=${m.de30} outside [0.45, 0.75]`);
  }
  if (errs.length) {
    throw new Error(`Art-bible gate failed for ${id}: ${errs.join('; ')}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 4x Before/After QA Board generator (gitignored agents/graphics-review/nb3-raw/)
// ─────────────────────────────────────────────────────────────────────────────

function compositeOnBg(img, bgHex) {
  const [br, bg, bb] = hexToRgb(bgHex);
  const out = new Uint8Array(img.width * img.height * 4);
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    const a = img.data[o + 3] / 255;
    out[o] = Math.round(img.data[o] * a + br * (1 - a));
    out[o + 1] = Math.round(img.data[o + 1] * a + bg * (1 - a));
    out[o + 2] = Math.round(img.data[o + 2] * a + bb * (1 - a));
    out[o + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}

function readGitHeadPng(relPath) {
  const buf = execFileSync('git', ['show', `HEAD:${relPath}`], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 });
  return decodePng(buf);
}

function writeQaBoards() {
  mkdirSync(QA_DIR, { recursive: true });
  const packs = [
    {
      pack: 'classic_s6-landmarks',
      bg: '#cfa05e',
      ids: ['v8p_lm_s6_wreck'],
    },
    {
      pack: 'classic_s8-landmarks',
      bg: '#072c66',
      ids: [
        'v8p_lm_s8_sea_fort_crane',
        'v8p_lm_s8_sea_fort_oct',
        'v8p_lm_s8_net_pens',
        'v8p_lm_s8_fishing_nets',
      ],
    },
    {
      pack: 'classic_s9-landmarks',
      bg: '#c4cdd4',
      ids: ['v8p_lm_s9_mast'],
    },
  ];

  for (const cfg of packs) {
    const man = JSON.parse(readFileSync(join(ROOT, 'assets/sprites', cfg.pack, 'manifest.json'), 'utf8'));
    const beforeSheet = readGitHeadPng(`assets/sprites/${cfg.pack}/${man.image}`);
    const afterSheet = readPng(join(ROOT, 'assets/sprites', cfg.pack, man.image));
    const PAD = 6;
    const rows = cfg.ids.map((id) => {
      const sp = man.sprites.find((s) => s.id === id);
      const b = compositeOnBg(cropSub(beforeSheet, sp.x, sp.y, sp.w, sp.h), cfg.bg);
      const a = compositeOnBg(cropSub(afterSheet, sp.x, sp.y, sp.w, sp.h), cfg.bg);
      return { id, b, a };
    });
    const maxW = Math.max(...rows.map((r) => r.b.width));
    const W = maxW * 2 + PAD * 3;
    const H = rows.reduce((acc, r) => acc + r.b.height + PAD, PAD);
    const board = { width: W, height: H, data: new Uint8Array(W * H * 4) };
    for (let i = 0; i < W * H; i++) {
      board.data[i * 4] = 24;
      board.data[i * 4 + 1] = 26;
      board.data[i * 4 + 2] = 34;
      board.data[i * 4 + 3] = 255;
    }
    let cy = PAD;
    for (const r of rows) {
      blitSub(board, r.b, PAD, cy);
      blitSub(board, r.a, PAD * 2 + maxW, cy);
      cy += r.b.height + PAD;
    }
    const outPath = join(QA_DIR, `board_${cfg.pack}.png`);
    writePng(outPath, scaleNearest(board, 4));
    console.log(`QA board -> ${outPath}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI entrypoint
// ─────────────────────────────────────────────────────────────────────────────

function main() {
  const args = process.argv.slice(2);
  const checkMode = args.includes('--check');
  const qaMode = args.includes('--qa');
  const { outputs, audits } = buildAllPacks();

  for (const a of audits) {
    const deg = ((Math.atan2(a.shDy, a.shDx) * 180) / Math.PI).toFixed(1);
    console.log(
      `  ${a.id.padEnd(26)} ${a.w}x${a.h} cols=${String(a.colors).padStart(2)} sh=${String(a.shadowPx).padStart(3)} ` +
      `shDx=${String(a.shDx).padStart(5)} shDy=${String(a.shDy).padStart(5)} (${deg}°) de22=${a.de22.toFixed(2)} de30=${a.de30.toFixed(2)}`,
    );
  }

  if (checkMode) {
    let bad = 0;
    for (const o of outputs) {
      for (const [label, path, bytes] of [
        [`${o.pack}/landmarks.png`, o.pngPath, o.pngBuf],
        [`${o.pack}/manifest.json`, o.manPath, o.manBuf],
      ]) {
        const same = existsSync(path) && Buffer.compare(readFileSync(path), bytes) === 0;
        console.log(`${same ? 'identical' : 'DIFFERS  '} ${label}`);
        if (!same) bad++;
      }
    }
    process.exit(bad ? 1 : 0);
  }

  for (const o of outputs) {
    writeFileSync(o.pngPath, o.pngBuf);
    writeFileSync(o.manPath, o.manBuf);
    console.log(`Wrote ${o.pack}: png=${o.imgSha} manifest=${o.manSha}`);
  }

  if (qaMode) {
    writeQaBoards();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
