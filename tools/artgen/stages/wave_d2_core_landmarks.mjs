#!/usr/bin/env node
// Wave D Shard D2 — Core Sector 4 & Core Sector 5 Landmark Lookalike Sweep + 45° SE Depth Shadows.
//
// Deterministically rebuilds all 5 enemy-lookalike landmarks identified in LANDMARK_SWEEP.md:
//   Core S4 (`assets/sprites/core_s4-landmarks`):
//     1. `v8p_lm_cs4_watchtower` (41x47) — Ancient adobe desert wind-tower & wooden lookout awning
//     2. `v8p_lm_cs4_dune_wreck` (39x37) — Half-buried sun-bleached derelict fuselage & broken wing rib
//   Core S5 (`assets/sprites/core_s5-landmarks`):
//     3. `v8p_lm_cs5_weather_station` (35x33) — Bright polar white/ice-teal pitched research cabin & Stevenson screen
//     4. `v8p_lm_cs5_radar_hut` (33x30) — Domed pale-canvas/ice-teal expedition tent & timber gear sled
//     5. `v8p_lm_cs5_beacon_mast` (30x35) — Slender pale-ivory/timber triangulation cairn & guyed weather-vane mast
//
// Also ensures every sprite in both packs passes strict art-bible gates:
//   <= 16 opaque colours, 0 forbidden bullet-hue magenta, 0 hazard yellow,
//   unified #0b0d1a @ 150 45° SE shadows (+dx > 0, +dy > 0), selective NW outline de ∈ [0.45, 0.75],
//   and 0 orphans on all 5 rebuilt sprites.
//
// Usage:
//   node tools/artgen/stages/wave_d2_core_landmarks.mjs          # rebuild sheets & manifests
//   node tools/artgen/stages/wave_d2_core_landmarks.mjs --check  # verify byte-exact + art-bible gates
//   node tools/artgen/stages/wave_d2_core_landmarks.mjs --qa     # also emit 4x Before/After QA boards

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import {
  countOrphanPixels,
  hexToRgb,
  isForbiddenMagenta,
  measureDarkEdgeFraction,
  rgbToHex,
  rgbToHsv,
} from '../clean.mjs';
import {
  LANDMARK_SHADOW_ALPHA,
  LANDMARK_SHADOW_HEX,
  LANDMARK_SHADOW_RGB,
} from '../landmarkShadow.mjs';
import { castDepthFieldShadow, eliminateAllOrphans } from '../nb3.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const S4_PAL = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/core_s4.json'), 'utf8'));
const S5_PAL = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/core_s5.json'), 'utf8'));
const UNITS = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/units.json'), 'utf8'));

const K = '#0b0d1a';

// ─────────────────────────────────────────────────────────────────────────────
// Tiny deterministic 1x pixel-art canvas + height-field helpers
// ─────────────────────────────────────────────────────────────────────────────

function createCanvas(w, h) {
  return {
    w,
    h,
    col: new Array(w * h).fill(null),
    ht: new Uint8Array(w * h),
  };
}

function setPx(cv, x, y, hex, hVal = null) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= cv.w || iy >= cv.h) return;
  const idx = iy * cv.w + ix;
  cv.col[idx] = hex;
  if (hVal !== null) cv.ht[idx] = Math.max(0, Math.min(255, Math.round(hVal)));
}

function clearPx(cv, x, y) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= cv.w || iy >= cv.h) return;
  const idx = iy * cv.w + ix;
  cv.col[idx] = null;
  cv.ht[idx] = 0;
}

function fillRect(cv, x0, y0, w, h, hex, hVal = null) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) setPx(cv, x, y, hex, hVal);
  }
}

function drawLine(cv, x0, y0, x1, y1, hex, hVal = null) {
  let ix0 = Math.round(x0), iy0 = Math.round(y0);
  const ix1 = Math.round(x1), iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0), dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1, sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    setPx(cv, ix0, iy0, hex, hVal);
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; ix0 += sx; }
    if (e2 < dx) { err += dx; iy0 += sy; }
  }
}

function inPoly(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function hash2(a, b, salt = 0) {
  let h = (a * 374761393 + b * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Convert canvas to `{ bodyImg, depthImg }`, apply selective SE `#0b0d1a` outline
 * (keeping NW sunlit edges bright!), remove any single-pixel orphans, cast 45° SE
 * depth-field shadow via `nb3.mjs:castDepthFieldShadow`, and fit into exact `(targetW, targetH)`.
 */
function finalizeSprite(
  cv,
  targetW,
  targetH,
  {
    maxShadowLen = 8,
    minShadowLen = 2,
    outlineSeDot = 0.08,
    keepOutlineMask = null,
    skipOutlineMask = null,
    alignX = 'auto',
    alignY = 'auto',
    zeroOrphans = true,
  } = {},
) {
  const { w, h, col, ht } = cv;
  const bodyData = new Uint8Array(w * h * 4);
  const depthData = new Uint8Array(w * h * 4);

  for (let i = 0; i < w * h; i++) {
    if (!col[i]) continue;
    const [r, g, b] = hexToRgb(col[i]);
    const o = i * 4;
    bodyData[o] = r; bodyData[o + 1] = g; bodyData[o + 2] = b; bodyData[o + 3] = 255;
    const hv = ht[i];
    depthData[o] = hv; depthData[o + 1] = hv; depthData[o + 2] = hv; depthData[o + 3] = 255;
  }

  // Selective SE-side #0b0d1a outline on opaque outer boundary (4-connected so zero diagonal orphans)
  const dirs4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const dirs8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  const [kr, kg, kb] = hexToRgb(K);
  const snap = bodyData.slice();
  const isOpaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && snap[(y * w + x) * 4 + 3] === 255;
  const isOutlined = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!isOpaque(x, y)) continue;
      if (skipOutlineMask && skipOutlineMask[idx]) continue;
      let isEdge = false;
      for (const [dx, dy] of dirs4) {
        if (!isOpaque(x + dx, y + dy)) { isEdge = true; break; }
      }
      if (!isEdge) continue;
      if (keepOutlineMask && keepOutlineMask[idx]) {
        isOutlined[idx] = 1;
        continue;
      }
      let nx = 0, ny = 0;
      for (const [dx, dy] of dirs8) {
        if (!isOpaque(x + dx, y + dy)) { nx += dx; ny += dy; }
      }
      const len = Math.hypot(nx, ny) || 1;
      const seDot = ((nx + ny) / len) * Math.SQRT1_2;
      if (seDot >= outlineSeDot) isOutlined[idx] = 1;
    }
  }

  // Bridge diagonal-only outline steps with 1 inward opaque pixel so #0b0d1a stays 4-connected (zero orphans)
  const outlinedSnap = isOutlined.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!outlinedSnap[idx]) continue;
      let ortho = false;
      for (const [dx, dy] of dirs4) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && outlinedSnap[ny * w + nx]) { ortho = true; break; }
      }
      if (ortho) continue;
      // Find a diagonal outlined neighbor and bridge through an opaque shared orthogonal pixel
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || !outlinedSnap[ny * w + nx]) continue;
        if (isOpaque(x + dx, y)) { isOutlined[y * w + (x + dx)] = 1; break; }
        if (isOpaque(x, y + dy)) { isOutlined[(y + dy) * w + x] = 1; break; }
      }
    }
  }
  for (let i = 0; i < w * h; i++) {
    if (!isOutlined[i]) continue;
    bodyData[i * 4] = kr; bodyData[i * 4 + 1] = kg; bodyData[i * 4 + 2] = kb;
  }

  let bodyImg = { width: w, height: h, data: bodyData };
  if (zeroOrphans) {
    bodyImg = eliminateAllOrphans(bodyImg, { maxPasses: 8, protectedMask: isOutlined });
    // Resolve any remaining 2-pixel alternating pairs sequentially so countOrphanPixels === 0 is guaranteed
    const d = bodyImg.data;
    const key = (x, y) => {
      const o = (y * w + x) * 4;
      return d[o + 3] < 128 ? -1 : (d[o] << 16) | (d[o + 1] << 8) | d[o + 2];
    };
    for (let pass = 0; pass < 8; pass++) {
      let changed = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const c = key(x, y);
          if (c < 0) continue;
          let same = 0;
          const counts = new Map();
          for (const [dx, dy] of dirs4) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const nc = key(nx, ny);
            if (nc < 0) continue;
            if (nc === c) same++;
            counts.set(nc, (counts.get(nc) || 0) + 1);
          }
          if (same === 0 && counts.size > 0) {
            let best = c, bestN = -1;
            for (const [k, n] of counts) { if (n > bestN) { bestN = n; best = k; } }
            const o = (y * w + x) * 4;
            d[o] = (best >> 16) & 255; d[o + 1] = (best >> 8) & 255; d[o + 2] = best & 255;
            changed++;
          }
        }
      }
      if (changed === 0) break;
    }
  }
  const depthImg = { width: w, height: h, data: depthData };

  // Cast unified 45° SE #0b0d1a @ 150 shadow using height-field raymarcher
  const shadowed = castDepthFieldShadow(bodyImg, depthImg, {
    maxShadowLen,
    minShadowLen,
    shadowRgb: LANDMARK_SHADOW_RGB,
    shadowAlpha: LANDMARK_SHADOW_ALPHA,
  });

  if (shadowed.width > targetW || shadowed.height > targetH) {
    throw new Error(
      `finalizeSprite overflow: got ${shadowed.width}x${shadowed.height}, max ${targetW}x${targetH}`,
    );
  }

  const out = new Uint8Array(targetW * targetH * 4);
  const ox = alignX === 'auto' ? Math.floor((targetW - shadowed.width) / 2) : alignX;
  const oy = alignY === 'auto' ? Math.floor((targetH - shadowed.height) / 2) : alignY;
  for (let y = 0; y < shadowed.height; y++) {
    out.set(
      shadowed.data.subarray(y * shadowed.width * 4, (y + 1) * shadowed.width * 4),
      ((oy + y) * targetW + ox) * 4,
    );
  }
  return { width: targetW, height: targetH, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Core S4: `v8p_lm_cs4_watchtower` (41x47)
//    Ancient adobe desert wind-tower (badgir) & wooden lookout awning.
//    Stepped sunlit ochre sandstone masonry, shaded timber slat roof,
//    cloth sunshade canopy, tall 45° SE depth-raymarched shadow.
//    ZERO orange-red central pit or square bunker turret shape!
// ─────────────────────────────────────────────────────────────────────────────

export function buildCs4Watchtower() {
  const cv = createCanvas(33, 39);
  // Strictly core_s4.json palette (15 colours incl. #0b0d1a)
  const L0 = S4_PAL.bastion[1]; // #332624 deep adobe shadow
  const L1 = S4_PAL.bastion[2]; // #4f3c34 dark sandstone
  const L2 = S4_PAL.bastion[3]; // #7a6550 shaded limestone
  const L3 = S4_PAL.bastion[4]; // #a89375 mid adobe sandstone
  const L4 = S4_PAL.bastion[5]; // #c8b694 sunlit travertine
  const L5 = S4_PAL.bastion[6]; // #dad0b4 brightest sandstone rim
  const SD1 = S4_PAL.canyon[4]; // #c48b55 warm ochre sand
  const SD2 = S4_PAL.canyon[5]; // #d6a46e sunlit golden sand
  const W0 = S4_PAL.bastion[11]; // #543320 dark cedar timber
  const W1 = S4_PAL.bastion[12]; // #7c4d2f weathered wood beam
  const W2 = S4_PAL.bastion[13]; // #9c673e sunlit timber slat
  const C0 = S4_PAL.canyon[12]; // #164223 deep oasis awning cloth
  const C1 = S4_PAL.canyon[13]; // #266632 mid sage awning stripe
  const C2 = S4_PAL.canyon[14]; // #4d8c3e sunlit cloth highlight

  // 1) Lower stepped ochre-sandstone adobe terrace & exterior staircase (y=14..37, x=2..30)
  for (let y = 15; y <= 37; y++) {
    for (let x = 2; x <= 29; x++) {
      // Chamfered organic adobe courtyard corners (not a rigid military square)
      const cutNW = (x < 5 && y < 18 && (5 - x) + (18 - y) > 3);
      const cutNE = (x > 26 && y < 18 && (x - 26) + (18 - y) > 2);
      const cutSW = (x < 5 && y > 34 && (5 - x) + (y - 34) > 3);
      const cutSE = (x > 26 && y > 34 && (x - 26) + (y - 34) > 3);
      if (cutNW || cutNE || cutSW || cutSE) continue;
      let c = L3;
      if (y <= 17 || x <= 4) c = L4;
      if (y === 15 || (x === 2 && y <= 32)) c = L5;
      if (y >= 34 || x >= 27) c = L2;
      if (y >= 36 || x === 29) c = L1;
      // Staggered stone masonry courses
      if ((y === 20 || y === 26 || y === 32) && x >= 4 && x <= 27) c = L2;
      if (((x + (y >= 26 ? 3 : 0)) % 7 === 0) && y >= 18 && y <= 34) c = L2;
      setPx(cv, x, y, c, 95);
    }
  }

  // Windblown ochre sand drift banking up the NW terrace corner
  for (let y = 15; y <= 23; y++) {
    for (let x = 1; x <= 10; x++) {
      const d = (x - 1) * 0.8 + (y - 15) * 0.9;
      if (d > 8.5) continue;
      const c = d < 3.5 ? SD2 : d < 6.2 ? SD1 : L4;
      setPx(cv, x, y, c, 55);
    }
  }

  // Exterior adobe steps climbing west side (x=2..7, y=24..34)
  for (let step = 0; step < 5; step++) {
    const sy = 25 + step * 2;
    fillRect(cv, 3, sy, 5, 1, L5, 70 + step * 6);
    fillRect(cv, 3, sy + 1, 5, 1, L2, 68 + step * 6);
  }
  // Low adobe parapet curb along west stairs
  for (let y = 24; y <= 34; y++) setPx(cv, 2, y, y < 30 ? L4 : L2, 82);

  // Small terracotta-brown clay water jars & wooden supply crate in SW courtyard (muted wood/earth, NO orange!)
  fillRect(cv, 8, 31, 4, 4, W1, 100);
  fillRect(cv, 8, 31, 4, 1, W2, 102);
  fillRect(cv, 8, 34, 4, 1, W0, 98);
  setPx(cv, 10, 32, W0, 100);
  setPx(cv, 10, 33, W0, 100);

  // 2) Tall stepped adobe desert wind-tower (badgir) rising upper-center-left (x=6..24, y=2..21)
  // Soft shadow cast by tall wind-tower onto the lower terrace to its SE
  for (let y = 12; y <= 25; y++) {
    for (let x = 10; x <= 28; x++) {
      if (cv.col[y * cv.w + x] && (x >= 24 || y >= 21)) {
        setPx(cv, x, y, L1, cv.ht[y * cv.w + x]);
      }
    }
  }

  // Main wind-tower body with tapered mud-brick walls and chamfered corners
  for (let y = 2; y <= 21; y++) {
    for (let x = 6; x <= 24; x++) {
      const corner =
        (x === 6 && (y === 2 || y === 21)) ||
        (x === 24 && (y === 2 || y === 21));
      if (corner) continue;
      // Adobe exterior wall bevel (bright sunlit NW, deep warm shade SE)
      let c = L3;
      if (y <= 4 || x <= 8) c = L4;
      if (y === 2 || x === 6) c = L5;
      if (y >= 18 || x >= 22) c = L2;
      if (y >= 20 || x >= 23) c = L1;
      // Horizontal adobe plaster seams
      if ((y === 7 || y === 13 || y === 17) && (x === 7 || x === 8 || x === 22 || x === 23)) c = L2;
      const distC = Math.max(Math.abs(x - 15) / 9, Math.abs(y - 11.5) / 9.5);
      setPx(cv, x, y, c, Math.round(230 - distC * 35));
    }
  }

  // Projecting weathered wooden cross-joist poles sticking out of the mud-brick tower walls (classic adobe detail!)
  for (const py of [5, 10, 15]) {
    setPx(cv, 5, py, W1, 185);
    setPx(cv, 5, py + 1, W0, 180);
    setPx(cv, 25, py, W0, 185);
    setPx(cv, 25, py + 1, L0, 180);
  }
  for (const px of [10, 15, 20]) {
    setPx(cv, px, 1, W2, 220);
    setPx(cv, px + 1, 1, W1, 220);
  }

  // Stepped upper crown rim & shaded timber-slat wind-catcher roof (x=9..21, y=5..17)
  fillRect(cv, 9, 5, 13, 13, L0, 238);
  // Crisp inner limestone crown ledge
  fillRect(cv, 8, 4, 15, 1, L5, 248);
  fillRect(cv, 8, 4, 1, 15, L5, 248);
  fillRect(cv, 8, 18, 15, 1, L1, 242);
  fillRect(cv, 22, 4, 1, 15, L1, 242);

  // Horizontal weathered cedar timber louver slats across the wind-catcher crown (ZERO orange pit!)
  for (let y = 6; y <= 16; y += 2) {
    fillRect(cv, 10, y, 11, 1, W2, 252);      // sunlit timber slat top
    fillRect(cv, 10, y + 1, 11, 1, L0, 236);  // cool dark recessed ventilation shadow slot
  }
  // Central vertical timber ridge beam tying the wind-catcher slats together
  for (let y = 5; y <= 17; y++) {
    setPx(cv, 14, y, W2, 255);
    setPx(cv, 15, y, W1, 255);
    setPx(cv, 16, y, W0, 248);
  }
  // Corner adobe crenellation merlons on the tower parapet
  for (const [mx, my] of [[7, 3], [22, 3], [7, 18], [22, 18]]) {
    fillRect(cv, mx, my, 2, 2, mx === 7 && my === 3 ? L5 : L4, 255);
  }

  // Small arched adobe doorway shadow in south courtyard wall (adds grounded desert masonry depth)
  fillRect(cv, 16, 35, 3, 2, L0, 88);
  fillRect(cv, 15, 34, 5, 1, L2, 92);

  // 3) Draped wooden lookout awning & striped cloth sunshade canopy extending SE (x=13..30, y=21..34)
  // Shaded space beneath the awning
  fillRect(cv, 14, 22, 16, 13, L0, 125);
  // Pitched striped desert cloth canopy (sunlit pale canvas + oasis green cloth stripes)
  for (let y = 21; y <= 32; y++) {
    const sag = Math.round(Math.sin(((y - 21) / 11) * Math.PI)); // subtle draped overhang
    const xEnd = 29 + (sag > 0 ? 1 : 0);
    for (let x = 13; x <= xEnd; x++) {
      const stripe = Math.floor((x - 13) / 3) % 2 === 0;
      const lit = y <= 24 || x <= 16;
      const shaded = y >= 30 || x >= 28;
      let c;
      if (stripe) {
        c = lit ? C2 : shaded ? C0 : C1;
      } else {
        c = lit ? L5 : shaded ? L3 : L4;
      }
      // Subtle transverse cloth fold highlight
      if (y === 26 && !shaded) c = stripe ? C2 : L5;
      setPx(cv, x, y, c, 158 - Math.floor((y - 21) * 2));
    }
  }
  // Timber awning ridge beam & front corner wooden support posts
  fillRect(cv, 13, 21, 17, 1, W2, 165);
  fillRect(cv, 13, 22, 17, 1, W0, 160);
  fillRect(cv, 13, 32, 2, 3, W1, 135);
  fillRect(cv, 28, 32, 2, 3, W0, 135);
  // Crisp rope tie-downs / wooden rafters at the awning eave
  for (const rx of [16, 20, 24]) {
    setPx(cv, rx, 32, W1, 140);
    setPx(cv, rx, 33, W0, 132);
  }

  return finalizeSprite(cv, 41, 47, {
    maxShadowLen: 9,
    minShadowLen: 4,
    outlineSeDot: -0.06,
    alignX: 0,
    alignY: 0,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Core S4: `v8p_lm_cs4_dune_wreck` (39x37)
//    Half-buried sun-bleached weathered-grey derelict fuselage & broken wing rib
//    partially submerged under a golden windblown sand drift.
//    ZERO bright orange wings, unmistakably inert desert scenery!
// ─────────────────────────────────────────────────────────────────────────────

export function buildCs4DuneWreck() {
  const cv = createCanvas(34, 33);
  // Strictly core_s4.json + units.json:navy_grey (12 colours total, ZERO orange!)
  const G0 = UNITS.navy_grey[0]; // #1c2130 deep hull interior
  const G1 = UNITS.navy_grey[1]; // #3b4252 shaded weathered metal
  const G2 = UNITS.navy_grey[2]; // #646d7c mid derelict slate
  const G3 = UNITS.navy_grey[3]; // #959da6 sun-bleached hull grey
  const G4 = UNITS.navy_grey[4]; // #cdd0cc chalky bleached highlight
  const S0 = S4_PAL.bastion[2];  // #4f3c34 deep sand slip-face shade
  const S1 = S4_PAL.canyon[2];   // #8f5b33 shaded ochre drift
  const S2 = S4_PAL.canyon[3];   // #ad7443 mid ochre sand
  const S3 = S4_PAL.canyon[4];   // #c48b55 sunlit ochre sand
  const S4 = S4_PAL.canyon[5];   // #d6a46e bright golden sand
  const S5 = S4_PAL.bastion[6];  // #dad0b4 wind-carved dune crest

  // Coordinate system along derelict fuselage: tail at NE (28, 6) -> buried nose at SW (6, 26)
  // Axis a points SW (-0.74, +0.67).
  // Normal n points SE (+ay, -ax) = (+0.67, +0.74), so t > 0 is leeward SE (exposed broken wing),
  // and t < 0 is windward NW (golden windblown sand drift burying the port wing & nose!).
  const T0 = [30, 5];
  const N0 = [6, 26];
  const len = Math.hypot(N0[0] - T0[0], N0[1] - T0[1]);
  const ax = (N0[0] - T0[0]) / len;
  const ay = (N0[1] - T0[1]) / len;
  const nx = ay;   // +0.67 (SE)
  const ny = -ax;  // +0.74 (SE)
  const toLocal = (x, y) => {
    const dx = x + 0.5 - T0[0];
    const dy = y + 0.5 - T0[1];
    return [dx * ax + dy * ay, dx * nx + dy * ny];
  };
  const toXY = (s, t) => [T0[0] + ax * s + nx * t, T0[1] + ay * s + ny * t];

  const isMetal = new Uint8Array(cv.w * cv.h);
  const setM = (x, y, hex, hVal) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= cv.w || iy >= cv.h) return;
    setPx(cv, ix, iy, hex, hVal);
    isMetal[iy * cv.w + ix] = 1;
  };

  // 1) Exposed starboard broken wing with torn wingtip & exposed skeletal ribs (SE side, t > 0)
  const wingPoly = [
    toXY(9.5, 2.0),
    toXY(18.0, 2.0),
    toXY(16.5, 13.5),
    toXY(13.8, 15.2),
    toXY(12.2, 12.6),
    toXY(10.0, 14.4),
    toXY(8.2, 11.2),
  ];
  for (let y = 0; y < cv.h; y++) {
    for (let x = 0; x < cv.w; x++) {
      if (!inPoly(wingPoly, x + 0.5, y + 0.5)) continue;
      const [s, t] = toLocal(x, y);
      // Inner half: bleached weathered grey wing skin with riveted panel line
      // Outer half (t > 7.5): torn open skin revealing crisp skeletal metal wing ribs!
      if (t > 7.5) {
        const rib = Math.abs(((s - 9.5) % 2.8 + 2.8) % 2.8) < 1.15;
        const spar = Math.abs(t - 8.5) < 0.9 || Math.abs(t - 12.0) < 0.85;
        if (rib || spar) {
          setM(x, y, rib && t < 11.2 ? G4 : G2, 105);
        } else if (t < 11.5) {
          setM(x, y, G0, 75); // dark hollow wing interior between ribs
        }
      } else {
        const seam = Math.round(s) % 4 === 0;
        const leadingEdge = s > 16.0;
        setM(x, y, leadingEdge ? G4 : seam ? G2 : G3, 125);
      }
    }
  }

  // Bent tailplane stabilizers at NE tail
  const tailSE = [toXY(0.5, 1.5), toXY(5.0, 1.5), toXY(3.5, 7.2), toXY(0.5, 6.2)];
  const tailNW = [toXY(0.5, -1.5), toXY(4.8, -1.5), toXY(3.2, -6.2), toXY(0.5, -5.2)];
  for (let y = 0; y < cv.h; y++) {
    for (let x = 0; x < cv.w; x++) {
      if (inPoly(tailSE, x + 0.5, y + 0.5)) {
        const [, t] = toLocal(x, y);
        setM(x, y, t < 3.5 ? G3 : G2, 135);
      } else if (inPoly(tailNW, x + 0.5, y + 0.5)) {
        setM(x, y, G4, 135);
      }
    }
  }

  // 2) Weathered cylindrical fuselage tube (bleached cold slate grey, tapering toward NE tail)
  for (let y = 0; y < cv.h; y++) {
    for (let x = 0; x < cv.w; x++) {
      const [s, t] = toLocal(x, y);
      if (s < -0.5 || s > len + 1) continue;
      const rad = 3.5 * Math.min(1, 0.56 + s / 16);
      if (Math.abs(t) > rad) continue;
      // Top-left NW sun: t < 0 (NW top) is chalky bleached highlight, t > 0 (SE bottom) is shaded cold slate
      const nt = t / rad;
      let c = nt < -0.35 ? G4 : nt < 0.2 ? G3 : nt < 0.65 ? G2 : G1;
      // Riveted frame seams along the derelict fuselage
      if (Math.round(s) % 5 === 0 && s > 2 && s < 20) c = nt < 0 ? G2 : G1;
      setM(x, y, c, 165 + (1 - Math.abs(nt)) * 35);
    }
  }

  // Gutted dark cockpit / cracked fuselage breach (unmistakably derelict hollow wreck)
  for (let y = 0; y < cv.h; y++) {
    for (let x = 0; x < cv.w; x++) {
      const [s, t] = toLocal(x, y);
      const hole = ((s - 13.0) / 3.5) ** 2 + ((t - 0.1) / 1.7) ** 2;
      if (hole < 0.78) {
        setM(x, y, K, 125);
      } else if (hole < 1.3 && isMetal[y * cv.w + x]) {
        setM(x, y, G1, 160);
      }
    }
  }

  // Standing vertical tail fin at NE (tallest part -> crisp 5px diagonal shadow)
  for (let s = -0.5; s <= 4.5; s += 0.5) {
    const [fx, fy] = toXY(s, -0.5);
    setM(fx, fy, G4, 248 - s * 10);
    const [fx2, fy2] = toXY(s, 0.6);
    setM(fx2, fy2, G2, 232 - s * 10);
  }

  // 3) Golden windblown sand drift piling on the windward NW side (t < 0),
  //    sweeping over the port wing and burying the entire nose (s > 17.5)!
  const sm = (e0, e1, v) => {
    const k = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
    return k * k * (3 - 2 * k);
  };
  // Crest line t = crestT(s): hugs NW flank of rear fuselage (t=-3.6), then curves across & buries the nose (t=+3.5)
  const crestT = (s) => -3.6 + 7.5 * sm(14.5, 22.5, s) - 2.5 * sm(25.5, 30.5, s);

  for (let y = 1; y < cv.h - 1; y++) {
    for (let x = 1; x < cv.w - 2; x++) {
      const [s, t] = toLocal(x, y);
      if (s < 4 || s > len + 4.5) continue;
      const env = Math.min(1, (s - 4) / 6, (len + 4.5 - s) / 5.5);
      if (env <= 0) continue;
      const c0 = crestT(s);
      const dUpwind = c0 - t; // positive on windward NW slope (t < c0)
      const maxUpwind = (10.5 + 3.2 * Math.sin(Math.min(1, (s - 4) / 23) * Math.PI)) * env;
      const buriedNose = s > 17.8;

      if (dUpwind >= 0 && dUpwind <= maxUpwind) {
        const f = dUpwind / Math.max(1, maxUpwind);
        const ripple = Math.sin((x * 0.72 + y * 0.68) * 1.0) > 0.3;
        let sc = null;
        if (dUpwind < 1.3) sc = S5;
        else if (f < 0.30) sc = ripple ? S5 : S4;
        else if (f < 0.65) sc = ripple ? S4 : S3;
        else if (f < 0.88) sc = ripple ? S3 : S2;
        else if (ripple || buriedNose) sc = S2;

        if (sc && (!isMetal[y * cv.w + x] || buriedNose || t < -2.4)) {
          setPx(cv, x, y, sc, 32 + Math.round((1 - f) * 32));
          isMetal[y * cv.w + x] = 0;
        }
      } else if (dUpwind < 0 && s > 15.8) {
        // Warm shaded leeward slip-face spilling over the buried nose
        const dLee = -dUpwind;
        const slipW = (2.6 + (s - 15.8) * 0.22) * env;
        if (dLee <= slipW) {
          const sc = dLee < 1.3 ? S0 : dLee < slipW - 0.8 ? S1 : S2;
          setPx(cv, x, y, sc, 28);
          isMetal[y * cv.w + x] = 0;
        }
      }
    }
  }

  // Tiny broken bleached-grey port wingtip sticking out of the NW sand drift (t < -6)
  for (const [s, t, c] of [
    [11, -9.2, G4], [12, -9.2, G4], [13, -9.2, G3],
    [11, -8.2, G3], [12, -8.2, G2], [13, -8.2, G2],
    [12, -7.2, G1], [13, -7.2, G1],
  ]) {
    const [wx, wy] = toXY(s, t);
    setM(wx, wy, c, 95);
  }

  // Clear any nose metal protruding past the drift so the nose stays truly buried
  for (let y = 0; y < cv.h; y++) {
    for (let x = 0; x < cv.w; x++) {
      if (isMetal[y * cv.w + x]) {
        const [s] = toLocal(x, y);
        if (s > 19.2) clearPx(cv, x, y);
      }
    }
  }

  return finalizeSprite(cv, 39, 37, {
    maxShadowLen: 5,
    minShadowLen: 2,
    outlineSeDot: -0.02,
    alignX: 0,
    alignY: 0,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Core S5: `v8p_lm_cs5_weather_station` (35x33)
//    Bright civilian polar expedition white/ice-teal pitched-roof research cabin
//    with snow-dusted corrugated roof, wooden supply porch, and delicate white
//    meteorological Stevenson screen. ZERO dark armor box or glowing bunker slit!
// ─────────────────────────────────────────────────────────────────────────────

export function buildCs5WeatherStation() {
  const cv = createCanvas(29, 27);
  // Strictly core_s5.json + units.json (14 colours total, bright civilian polar palette!)
  const SN5 = UNITS.cryo_frost[4];  // #eef6fc pure sunlit snow / white cabin trim
  const SN4 = S5_PAL.ice[6];        // #cfdce6 bright snow / pale wall
  const SN3 = S5_PAL.ice[4];        // #adc0d4 mid snow shadow
  const SN2 = S5_PAL.ice[2];        // #6686b0 cool ice shadow / roof ridge trim
  const SN1 = S5_PAL.ice[1];        // #3c5d8c deep louver shade
  const TL3 = UNITS.livery_teal[4]; // #a8e6e8 bright polar ice-teal roof highlight
  const TL2 = UNITS.livery_teal[3]; // #58b4c4 sunlit ice-teal corrugated sheet
  const TL1 = UNITS.livery_teal[2]; // #2c7c96 shaded SE ice-teal roof slope
  const TL0 = UNITS.livery_teal[1]; // #1a4a64 deep SE eave shade
  const W3 = UNITS.teak[4];         // #e0b878 sunlit wooden porch highlight
  const W2 = UNITS.teak[3];         // #bb8650 warm weathered porch plank
  const W1 = UNITS.teak[2];         // #8c5a32 mid timber
  const W0 = UNITS.teak[1];         // #5c3520 shaded timber joist

  // 1) Wooden supply porch & boardwalk connecting cabin to Stevenson screen (x=2..27, y=15..26)
  // Main south porch deck (x=2..19, y=20..26)
  fillRect(cv, 2, 20, 18, 7, W2, 65);
  for (let x = 2; x <= 19; x++) {
    setPx(cv, x, 20, W3, 70);
    setPx(cv, x, 25, W1, 60);
    setPx(cv, x, 26, W0, 55);
  }
  for (let x = 5; x <= 17; x += 3) {
    for (let y = 21; y <= 25; y++) setPx(cv, x, y, W1, 64);
  }
  // Wooden front steps & snow dusting on SW porch corner
  fillRect(cv, 8, 24, 5, 2, W3, 62);
  fillRect(cv, 8, 25, 5, 1, W1, 58);
  fillRect(cv, 2, 21, 3, 3, SN5, 72);
  setPx(cv, 4, 23, SN4, 70);
  // Small timber supply crate on SE porch corner
  fillRect(cv, 15, 22, 4, 3, W3, 95);
  fillRect(cv, 15, 24, 4, 1, W0, 90);
  setPx(cv, 17, 23, W1, 92);

  // Grounded snow-packed timber platform on east flank for Stevenson screen (x=19..28, y=12..21)
  fillRect(cv, 19, 13, 9, 8, SN4, 55);
  fillRect(cv, 19, 13, 9, 2, SN5, 58);
  fillRect(cv, 20, 17, 7, 4, W2, 62);
  fillRect(cv, 20, 17, 7, 1, W3, 64);
  fillRect(cv, 20, 20, 7, 1, W0, 58);
  for (let x = 22; x <= 25; x += 3) for (let y = 18; y <= 19; y++) setPx(cv, x, y, W1, 60);

  // 2) Bright white painted polar cabin south gable wall under eave (x=3..18, y=18..21)
  fillRect(cv, 3, 18, 16, 4, SN4, 120);
  fillRect(cv, 3, 18, 6, 3, SN5, 122);
  fillRect(cv, 14, 19, 5, 3, SN3, 118);
  // Crisp eave shadow strip along top of south wall
  fillRect(cv, 3, 18, 16, 1, SN2, 122);
  // Warm timber cabin door & cool frosted blue glass panes (ZERO orange slit!)
  fillRect(cv, 9, 19, 3, 3, W1, 115);
  setPx(cv, 9, 19, W2, 116);
  fillRect(cv, 5, 19, 2, 2, TL1, 118);
  setPx(cv, 5, 19, TL3, 119);
  fillRect(cv, 14, 19, 2, 2, TL1, 118);
  setPx(cv, 14, 19, TL2, 119);

  // 3) Pitched snow-dusted ice-teal corrugated cabin roof (x=1..20, y=2..18)
  // Ridge runs N–S along x=10..11: sunlit ice-teal & sculpted snow blanket on NW slope, shaded ice-teal on SE slope!
  for (let y = 2; y <= 18; y++) {
    for (let x = 1; x <= 20; x++) {
      const distFromRidge = Math.abs(x - 10.5);
      const hRoof = Math.round(252 - distFromRidge * 11);
      const corr = y % 2 === 0;
      let c;
      if (x <= 10) {
        c = corr ? TL3 : TL2;
        if (x === 10) c = SN5; // bright sunlit roof ridge cap
      } else {
        c = corr ? TL1 : TL0;
        if (x === 11) c = SN2; // crisp shaded ridge shadow line separating the two pitched planes
        if (x >= 19) c = TL0;
      }
      // Organic curved snow drifts resting across parts of the NW slope (revealing ice-teal corrugation beneath!)
      const dNW = Math.hypot((x - 3.5) / 6.5, (y - 5.5) / 5.2);
      const dSW = Math.hypot((x - 4.0) / 4.8, (y - 14.5) / 3.2);
      const dNE = Math.hypot((x - 12.5) / 3.6, (y - 5.0) / 3.0);
      if (dNW < 1.0) {
        c = dNW < 0.62 ? SN5 : SN4;
      } else if (dSW < 1.0 && x <= 8) {
        c = dSW < 0.6 ? SN5 : SN4;
      } else if (dNE < 1.0 && x >= 11) {
        c = SN3;
      }
      setPx(cv, x, y, c, hRoof);
    }
  }
  // Crisp snow-rimmed gable fascia edges (soft cool rim on NW so it pops on BOTH snow and dark fort!)
  for (let x = 1; x <= 10; x++) setPx(cv, x, 2, x <= 3 ? SN3 : SN5, 175 + x * 7);
  for (let x = 11; x <= 20; x++) setPx(cv, x, 2, SN3, 245 - (x - 10) * 7);
  for (let y = 2; y <= 18; y++) setPx(cv, 1, y, y % 2 === 0 ? SN4 : SN3, 145);
  for (let x = 1; x <= 20; x++) setPx(cv, x, 18, x <= 10 ? SN3 : TL0, 145);

  // Small white polar stove chimney on upper NW roof slope
  fillRect(cv, 5, 6, 3, 3, SN5, 255);
  setPx(cv, 6, 7, SN1, 250);
  setPx(cv, 7, 8, SN2, 250);

  // 4) Grounded white meteorological Stevenson screen (x=21..28, y=7..17) on the east platform
  // Sloped bright white double roof cap
  fillRect(cv, 21, 7, 8, 2, SN5, 182);
  fillRect(cv, 21, 9, 8, 1, SN3, 174);
  // White louvered meteorological instrument box
  fillRect(cv, 22, 10, 6, 5, SN4, 164);
  fillRect(cv, 22, 10, 6, 1, SN1, 162);
  fillRect(cv, 22, 12, 6, 1, SN1, 160);
  fillRect(cv, 22, 14, 6, 1, SN2, 158);
  // Sturdy wooden legs planted directly onto the timber platform
  fillRect(cv, 22, 15, 2, 3, W1, 118);
  fillRect(cv, 26, 15, 2, 3, W0, 118);

  return finalizeSprite(cv, 35, 33, {
    maxShadowLen: 6,
    minShadowLen: 3,
    outlineSeDot: 0.02,
    alignX: 0,
    alignY: 0,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Core S5: `v8p_lm_cs5_radar_hut` (33x30)
//    Domed pale-canvas / ice-teal arctic expedition tent & timber gear sled
//    with crisp snowdrift apron and 45° SE #0b0d1a @ 150 shadow.
//    ZERO military bunker slit!
// ─────────────────────────────────────────────────────────────────────────────

export function buildCs5RadarHut() {
  const cv = createCanvas(28, 25);
  // Strictly core_s5.json + units.json (15 colours total!)
  const SN5 = UNITS.cryo_frost[4];   // #eef6fc pure sunlit snow
  const SN4 = S5_PAL.ice[6];         // #cfdce6 bright snow
  const SN3 = S5_PAL.ice[4];         // #adc0d4 mid snow
  const SN1 = S5_PAL.ice[1];         // #3c5d8c crisp geodesic arch seam
  const CV3 = UNITS.canvas_cream[3]; // #f2e8cc sunlit pale expedition canvas
  const CV2 = UNITS.canvas_cream[2]; // #bfb296 mid canvas dome
  const CV1 = UNITS.canvas_cream[1]; // #827660 shaded SE canvas
  const TL3 = UNITS.livery_teal[4];  // #a8e6e8 bright ice-teal gore highlight
  const TL2 = UNITS.livery_teal[3];  // #58b4c4 sunlit ice-teal tent panel
  const TL1 = UNITS.livery_teal[2];  // #2c7c96 shaded ice-teal panel
  const TL0 = UNITS.livery_teal[1];  // #1a4a64 deep SE tent shade
  const W3 = UNITS.teak[4];          // #e0b878 sunlit sled timber
  const W2 = UNITS.teak[3];          // #bb8650 warm timber sled
  const W1 = UNITS.teak[2];          // #8c5a32 shaded timber
  const W0 = UNITS.teak[1];          // #5c3520 deep sled runner shade

  // 1) Crisp windblown snowdrift apron banking against NW side of the dome tent
  for (let y = 0; y <= 16; y++) {
    for (let x = 0; x <= 17; x++) {
      const d = Math.hypot((x - 10) / 10.2, (y - 9.5) / 9.0);
      if (d <= 1.0 && (x + y < 19)) {
        const c = d < 0.72 ? SN5 : d < 0.88 ? SN4 : SN3;
        setPx(cv, x, y, c, 45);
      }
    }
  }

  // 2) Domed pale-canvas & rich ice-teal expedition tent (centered at cx=11.0, cy=10.5, rx=9.0, ry=8.2)
  const cx = 11.0, cy = 10.5, rx = 9.0, ry = 8.2;
  for (let y = 2; y <= 19; y++) {
    for (let x = 2; x <= 20; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const r2 = dx * dx + dy * dy;
      if (r2 > 1.0) continue;
      const nz = Math.sqrt(Math.max(0, 1 - r2));
      const light = (-dx * 0.55 - dy * 0.55 + nz * 0.75);
      const ang = Math.atan2(dy, dx);
      // 6 broad clean alternating gores (3 ice-teal, 3 pale canvas) so ribs read cleanly at 1x!
      const sector = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 6);
      const isTealGore = (sector % 2 === 1);
      const seamPhase = Math.abs((((ang + Math.PI) / (Math.PI * 2)) * 6) - (sector + 0.5));
      const isRib = seamPhase > 0.44 && r2 > 0.16;

      let c;
      if (r2 < 0.11) {
        // Crisp sunlit dome apex cap
        c = dx + dy < 0.05 ? SN5 : SN4;
      } else if (isTealGore) {
        c = light > 0.82 ? TL3 : light > 0.45 ? TL2 : light > 0.14 ? TL1 : TL0;
      } else {
        c = light > 0.62 ? CV3 : light > 0.26 ? CV2 : CV1;
      }
      if (isRib) {
        c = light > 0.5 ? TL1 : SN1;
      }
      setPx(cv, x, y, c, Math.round(98 + nz * 155));
    }
  }

  // Rounded canvas entrance vestibule facing SW (x=2..8, y=14..19)
  for (let y = 14; y <= 19; y++) {
    for (let x = 2; x <= 8; x++) {
      if ((x === 2 && y === 19) || (x === 8 && y === 14)) continue;
      let c = y <= 15 || x <= 3 ? CV3 : y >= 18 ? CV1 : CV2;
      if (y === 16 && x >= 3 && x <= 7) c = TL1;
      setPx(cv, x, y, c, 125 - (y - 14) * 8);
    }
  }
  fillRect(cv, 1, 16, 2, 3, SN5, 45);
  setPx(cv, 2, 19, SN4, 42);

  // 3) Weathered timber expedition gear sled parked on the SE flank (x=17..27, y=12..24)
  // Twin curved wooden sled runners poking forward (N) and aft (S)
  for (let y = 12; y <= 24; y++) {
    setPx(cv, 18, y, y < 15 ? W3 : W1, 62);
    setPx(cv, 19, y, y < 15 ? W2 : W0, 62);
    setPx(cv, 25, y, y < 15 ? W2 : W0, 62);
    setPx(cv, 26, y, W0, 60);
  }
  // Slatted warm cedar sled bed
  fillRect(cv, 18, 14, 9, 8, W2, 82);
  for (let y = 14; y <= 21; y += 2) {
    fillRect(cv, 18, y, 9, 1, W3, 86);
    fillRect(cv, 18, y + 1, 9, 1, W1, 80);
  }
  // Lashed pale-canvas expedition gear pack & rolled ice-teal tarp atop the sled
  fillRect(cv, 19, 14, 7, 4, CV3, 132);
  fillRect(cv, 19, 17, 7, 1, CV2, 126);
  fillRect(cv, 19, 18, 7, 3, TL2, 126);
  fillRect(cv, 19, 20, 7, 1, TL1, 118);
  // Rope lashings across the gear packs
  for (let y = 14; y <= 20; y++) {
    setPx(cv, 21, y, W0, 134);
    setPx(cv, 24, y, W0, 134);
  }

  return finalizeSprite(cv, 33, 30, {
    maxShadowLen: 5,
    minShadowLen: 2,
    outlineSeDot: 0.05,
    alignX: 0,
    alignY: 0,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Core S5: `v8p_lm_cs5_beacon_mast` (30x35)
//    Slender pale-ivory / timber arctic wooden triangulation cairn & guyed
//    weather-vane mast casting a clean long diagonal 45° SE #0b0d1a @ 150
//    spire shadow via `castDepthFieldShadow` (`tools/artgen/nb3.mjs`).
//    ZERO octagonal armored turret base or orange core hub!
// ─────────────────────────────────────────────────────────────────────────────

export function buildCs5BeaconMast() {
  const cv = createCanvas(19, 24);
  // Strictly core_s5.json + units.json (14 colours total!)
  const SN5 = UNITS.cryo_frost[4];   // #eef6fc sunlit snow & ivory cap
  const SN4 = S5_PAL.ice[6];         // #cfdce6 pale cairn stone
  const SN3 = S5_PAL.ice[4];         // #adc0d4 mid frost stone
  const SN2 = S5_PAL.ice[3];         // #8fa6c2 shaded stone
  const SN1 = S5_PAL.ice[1];         // #3c5d8c deep cairn crevice
  const IV3 = UNITS.canvas_cream[3]; // #f2e8cc warm pale ivory cairn highlight
  const IV2 = UNITS.canvas_cream[2]; // #bfb296 warm ivory stone shade
  const W3 = UNITS.teak[4];          // #e0b878 sunlit wooden mast
  const W2 = UNITS.teak[3];          // #bb8650 weathered timber pole
  const W1 = UNITS.teak[2];          // #8c5a32 shaded timber
  const W0 = UNITS.teak[1];          // #5c3520 dark timber shadow
  const TL3 = UNITS.livery_teal[4];  // #a8e6e8 bright ice-teal wind-vane pennant
  const TL2 = UNITS.livery_teal[3];  // #58b4c4 mid ice-teal pennant
  const TL1 = UNITS.livery_teal[2];  // #2c7c96 shaded ice-teal pennant

  // 1) Sculpted asymmetric pale-ivory stone & snow triangulation cairn mound (x=2..16, y=13..23)
  const stones = [
    [6.5, 19.0, 4.4, 3.6, SN5, IV3, SN2, 62],
    [12.5, 19.2, 4.3, 3.4, IV3, IV2, SN1, 65],
    [9.5, 20.8, 4.8, 2.8, SN4, SN3, SN1, 58],
    [9.5, 17.0, 4.4, 3.2, SN5, IV3, SN2, 82],
    [5.2, 16.5, 2.8, 2.5, SN5, SN4, SN3, 72],
    [13.8, 16.8, 2.8, 2.4, IV3, SN2, SN1, 70],
  ];
  for (const [sx, sy, rx, ry, hi, mid, lo, hv] of stones) {
    for (let y = Math.floor(sy - ry); y <= Math.ceil(sy + ry); y++) {
      for (let x = Math.floor(sx - rx); x <= Math.ceil(sx + rx); x++) {
        const dx = (x - sx) / rx;
        const dy = (y - sy) / ry;
        if (dx * dx + dy * dy > 1.0) continue;
        const c = (dx + dy < -0.3) ? hi : (dx + dy < 0.45) ? mid : lo;
        setPx(cv, x, y, c, hv);
      }
    }
  }
  // Crisp stone mortar crevices on lower cairn
  fillRect(cv, 8, 19, 3, 1, SN1, 66);
  fillRect(cv, 11, 18, 2, 1, SN1, 72);
  fillRect(cv, 6, 17, 2, 1, SN2, 76);

  // 2) Sturdy weathered timber A-frame tripod surveyor legs rising cleanly out of the cairn
  // Left leg (5..6, 18) -> (8..9, 8); right leg (13..14, 18) -> (10..11, 8)
  for (let y = 9; y <= 18; y++) {
    const t = (y - 9) / 9;
    const lx = Math.round(8 - t * 3.0);
    const rx = Math.round(10 + t * 3.2);
    const hv = Math.round(195 - t * 95);
    setPx(cv, lx, y, W3, hv);
    setPx(cv, lx + 1, y, W1, hv - 4);
    setPx(cv, rx, y, W2, hv);
    setPx(cv, rx + 1, y, W0, hv - 4);
  }
  // Horizontal wooden survey cross-brace tying the tripod frame together
  fillRect(cv, 6, 14, 8, 2, W2, 145);
  fillRect(cv, 6, 14, 8, 1, W3, 150);
  fillRect(cv, 6, 15, 8, 1, W0, 140);

  // 3) Slender tall pale-ivory & timber central weather-vane mast spire (x=8..10, y=1..17)
  // High depth gradient (255 at top) -> castDepthFieldShadow projects a dramatic 11px 45° SE diagonal spire shadow!
  for (let y = 1; y <= 16; y++) {
    const hVal = Math.round(255 - (y - 1) * 5.0);
    const isIvoryBand = y === 1 || y === 5 || y === 9 || y === 13;
    setPx(cv, 9, y, isIvoryBand ? SN5 : W3, hVal);
    setPx(cv, 10, y, isIvoryBand ? IV3 : W1, hVal - 4);
  }
  // Crisp weather-vane cross-arm & wind-cup anemometer at top (y=2..4)
  fillRect(cv, 4, 3, 12, 1, SN5, 250);
  fillRect(cv, 4, 4, 12, 1, SN3, 245);
  // Twin pale-ivory anemometer cups on west end
  fillRect(cv, 3, 2, 2, 2, SN5, 254);
  setPx(cv, 4, 3, SN2, 248);

  // Fluttering ice-teal civilian wind-sock / weather-vane pennant streaming east (x=11..18, y=2..6)
  const pennant = [
    [11, 2, TL3], [12, 2, TL3], [13, 2, TL3], [14, 3, TL3], [15, 3, TL2], [16, 3, TL2], [17, 4, TL2],
    [11, 3, TL2], [12, 3, SN5], [13, 3, TL2], [14, 4, SN4], [15, 4, TL1], [16, 4, TL1], [17, 5, TL1],
    [11, 4, TL1], [12, 4, TL1], [13, 4, TL1], [14, 5, TL1], [15, 5, TL1],
  ];
  for (const [px, py, col] of pennant) {
    setPx(cv, px, py, col, 248 - (px - 11) * 3);
  }

  return finalizeSprite(cv, 30, 35, {
    maxShadowLen: 11,
    minShadowLen: 5,
    outlineSeDot: -0.02,
    alignX: 0,
    alignY: 0,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Optional surgical selective-outline polish for existing sibling sprites whose
// `darkEdgeFrac` sat just outside [0.45, 0.75] (idempotent once applied!).
// ─────────────────────────────────────────────────────────────────────────────

function polishSiblingOutlineBounds(img, targetLo = 0.45, targetHi = 0.75) {
  const { width: w, height: h } = img;
  const out = { width: w, height: h, data: img.data.slice() };
  const bodyOnly = () => {
    const d = new Uint8Array(out.data.length);
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3] === 255) d.set(out.data.subarray(i, i + 4), i);
    }
    return { width: w, height: h, data: d };
  };

  let curDe = measureDarkEdgeFraction(bodyOnly());
  if (curDe >= targetLo && curDe <= targetHi) return out;

  const dirs4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const dirs8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  const isOp = (x, y) => x >= 0 && y >= 0 && x < w && y < h && out.data[(y * w + x) * 4 + 3] === 255;

  // Gather outer boundary pixels with outward normal dot against SE (+1, +1)
  const edges = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOp(x, y)) continue;
      let isEdge = false;
      for (const [dx, dy] of dirs4) if (!isOp(x + dx, y + dy)) { isEdge = true; break; }
      if (!isEdge) continue;
      let nx = 0, ny = 0;
      for (const [dx, dy] of dirs8) if (!isOp(x + dx, y + dy)) { nx += dx; ny += dy; }
      const len = Math.hypot(nx, ny) || 1;
      const seDot = ((nx + ny) / len) * Math.SQRT1_2;
      const o = (y * w + x) * 4;
      const v = rgbToHsv(out.data[o], out.data[o + 1], out.data[o + 2]).v;
      edges.push({ x, y, o, seDot, v });
    }
  }

  const [kr, kg, kb] = hexToRgb(K);
  if (curDe < targetLo) {
    // Darken the most SE-facing non-dark boundary pixels to #0b0d1a until de >= 0.46
    const cands = edges.filter((e) => e.v > 0.22).sort((a, b) => b.seDot - a.seDot || a.y - b.y || a.x - b.x);
    const need = Math.ceil(targetLo * edges.length) - edges.filter((e) => e.v <= 0.22).length + 1;
    for (let i = 0; i < Math.min(need, cands.length); i++) {
      const e = cands[i];
      out.data[e.o] = kr; out.data[e.o + 1] = kg; out.data[e.o + 2] = kb;
    }
  } else if (curDe > targetHi) {
    // Lift the most NW-facing dark boundary pixels to their brightest adjacent interior colour until de <= 0.74
    const cands = edges.filter((e) => e.v <= 0.22).sort((a, b) => a.seDot - b.seDot || a.y - b.y || a.x - b.x);
    const drop = edges.filter((e) => e.v <= 0.22).length - Math.floor(targetHi * edges.length) + 1;
    let done = 0;
    for (const e of cands) {
      if (done >= drop) break;
      let bestRgb = null, bestV = 0.22;
      for (const [dx, dy] of dirs8) {
        const ix = e.x + dx, iy = e.y + dy;
        if (!isOp(ix, iy)) continue;
        const io = (iy * w + ix) * 4;
        const iv = rgbToHsv(out.data[io], out.data[io + 1], out.data[io + 2]).v;
        if (iv > bestV) { bestV = iv; bestRgb = [out.data[io], out.data[io + 1], out.data[io + 2]]; }
      }
      if (bestRgb) {
        out.data[e.o] = bestRgb[0]; out.data[e.o + 1] = bestRgb[1]; out.data[e.o + 2] = bestRgb[2];
        done++;
      }
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Sheet assembly, strict art-bible audit & Before/After QA board generator
// ─────────────────────────────────────────────────────────────────────────────

function cropSub(sheet, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    data.set(sheet.data.subarray(((y + r) * sheet.width + x) * 4, ((y + r) * sheet.width + x + w) * 4), r * w * 4);
  }
  return { width: w, height: h, data };
}

function blitSub(sheet, sub, x, y) {
  for (let r = 0; r < sub.height; r++) {
    sheet.data.set(sub.data.subarray(r * sub.width * 4, (r + 1) * sub.width * 4), ((y + r) * sheet.width + x) * 4);
  }
}

export function auditLandmarkSprite(img, allowedHexSet = null) {
  const { width: w, height: h, data } = img;
  const cols = new Set();
  const bodyData = new Uint8Array(data.length);
  let bx = 0, by = 0, bn = 0, sx = 0, sy = 0, sn = 0;
  let badShadow = 0, bulletMagenta = 0, hazardYellow = 0, outsidePal = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const a = data[o + 3];
      if (a === 255) {
        bodyData.set(data.subarray(o, o + 4), o);
        bx += x; by += y; bn++;
        const r = data[o], g = data[o + 1], b = data[o + 2];
        const hex = rgbToHex(r, g, b);
        cols.add(hex);
        if (allowedHexSet && !allowedHexSet.has(hex)) outsidePal++;
        if (isForbiddenMagenta(r, g, b)) bulletMagenta++;
        const { h: hh, s, v } = rgbToHsv(r, g, b);
        if (hh >= 40 && hh <= 62 && s > 0.6 && v > 0.7) hazardYellow++;
      } else if (a > 0) {
        sx += x; sy += y; sn++;
        if (data[o] !== 11 || data[o + 1] !== 13 || data[o + 2] !== 26 || a !== LANDMARK_SHADOW_ALPHA) {
          badShadow++;
        }
      }
    }
  }
  const bodyImg = { width: w, height: h, data: bodyData };
  return {
    w,
    h,
    colors: cols.size,
    de: measureDarkEdgeFraction(bodyImg),
    orphans: countOrphanPixels(bodyImg),
    shadowPx: sn,
    shadowDx: sn && bn ? Number((sx / sn - bx / bn).toFixed(2)) : 0,
    shadowDy: sn && bn ? Number((sy / sn - by / bn).toFixed(2)) : 0,
    badShadow,
    bulletMagenta,
    hazardYellow,
    outsidePal,
  };
}

function buildAllowedSet(stagePal) {
  const s = new Set([K]);
  for (const v of Object.values(stagePal)) {
    if (Array.isArray(v)) for (const c of v) if (typeof c === 'string') s.add(c.toLowerCase());
  }
  for (const v of Object.values(UNITS)) {
    if (Array.isArray(v)) for (const c of v) if (typeof c === 'string') s.add(c.toLowerCase());
  }
  return s;
}

const PACK_CONFIGS = [
  {
    stage: 'core_s4',
    dir: join(ROOT, 'assets/sprites/core_s4-landmarks'),
    allowedSet: buildAllowedSet(S4_PAL),
    generator: 'tools/artgen/stages/core_s4_landmarks.mjs + wave_d2_core_landmarks.mjs (Wave D2 lookalike sweep & 45° SE depth shadows)',
    rebuilds: {
      v8p_lm_cs4_watchtower: {
        fn: buildCs4Watchtower,
        rawSource: 'coded:tools/artgen/stages/wave_d2_core_landmarks.mjs (D2 adobe wind-tower & awning)',
      },
      v8p_lm_cs4_dune_wreck: {
        fn: buildCs4DuneWreck,
        rawSource: 'coded:tools/artgen/stages/wave_d2_core_landmarks.mjs (D2 half-buried grey wreck)',
      },
    },
  },
  {
    stage: 'core_s5',
    dir: join(ROOT, 'assets/sprites/core_s5-landmarks'),
    allowedSet: buildAllowedSet(S5_PAL),
    generator: 'tools/artgen/stages/core_s5.mjs + wave_d2_core_landmarks.mjs (Wave D2 polar civilian rebuild & 45° SE depth shadows)',
    rebuilds: {
      v8p_lm_cs5_weather_station: { fn: buildCs5WeatherStation },
      v8p_lm_cs5_radar_hut: { fn: buildCs5RadarHut },
      v8p_lm_cs5_beacon_mast: { fn: buildCs5BeaconMast },
    },
  },
];

export function buildPack(cfg) {
  const manPath = join(cfg.dir, 'manifest.json');
  const man = JSON.parse(readFileSync(manPath, 'utf8'));
  const origSheet = readPng(join(cfg.dir, man.image));
  const outSheet = { width: origSheet.width, height: origSheet.height, data: new Uint8Array(origSheet.data.length) };
  const audits = [];

  const sprites = man.sprites.map((sp) => {
    const rb = cfg.rebuilds[sp.id];
    let img;
    if (rb) {
      img = rb.fn();
      if (img.width !== sp.w || img.height !== sp.h) {
        throw new Error(`${sp.id}: rebuilt dims ${img.width}x${img.height} !== manifest ${sp.w}x${sp.h}`);
      }
    } else {
      img = polishSiblingOutlineBounds(cropSub(origSheet, sp.x, sp.y, sp.w, sp.h));
    }
    blitSub(outSheet, img, sp.x, sp.y);
    const a = auditLandmarkSprite(img, rb ? cfg.allowedSet : null);
    audits.push({ id: sp.id, rebuilt: Boolean(rb), ...a });

    const nextSp = { ...sp, colors: a.colors };
    if (rb && rb.rawSource) nextSp.rawSource = rb.rawSource;
    return nextSp;
  });

  const pngBuf = encodePng(outSheet);
  const imageSha256 = createHash('sha256').update(pngBuf).digest('hex');
  const nextMan = {
    ...man,
    generator: cfg.generator,
    imageSha256,
    sprites,
  };
  const manBuf = Buffer.from(`${JSON.stringify(nextMan, null, 1)}\n`);
  const manSha256 = createHash('sha256').update(manBuf).digest('hex');

  return { pngBuf, manBuf, imageSha256, manSha256, outSheet, nextMan, audits };
}

function assertAudits(stage, audits) {
  const errs = [];
  for (const a of audits) {
    if (a.colors > 16) errs.push(`${a.id}: colors=${a.colors} > 16`);
    if (a.bulletMagenta > 0) errs.push(`${a.id}: bulletMagenta=${a.bulletMagenta}`);
    if (a.hazardYellow > 0) errs.push(`${a.id}: hazardYellow=${a.hazardYellow}`);
    if (a.badShadow > 0) errs.push(`${a.id}: badShadow=${a.badShadow}`);
    if (a.shadowPx === 0 || a.shadowDx <= 0 || a.shadowDy <= 0) {
      errs.push(`${a.id}: bad shadow centroid (${a.shadowDx}, ${a.shadowDy}), px=${a.shadowPx}`);
    }
    if (a.de < 0.45 || a.de > 0.75) {
      errs.push(`${a.id}: de=${a.de} outside [0.45, 0.75]`);
    }
    if (a.rebuilt && a.orphans > 0) {
      errs.push(`${a.id}: orphans=${a.orphans} > 0`);
    }
    if (a.rebuilt && a.outsidePal > 0) {
      errs.push(`${a.id}: outsidePal=${a.outsidePal} > 0`);
    }
  }
  if (errs.length) {
    throw new Error(`${stage} art-bible audit failed:\n  - ${errs.join('\n  - ')}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 4x Side-by-Side Before / After QA Inspection Board Generator
// ─────────────────────────────────────────────────────────────────────────────

function compositeOverBg(sub, bgHex) {
  const [br, bg, bb] = hexToRgb(bgHex);
  const out = new Uint8Array(sub.width * sub.height * 4);
  for (let i = 0; i < sub.width * sub.height; i++) {
    const o = i * 4;
    const a = sub.data[o + 3] / 255;
    out[o] = Math.round(sub.data[o] * a + br * (1 - a));
    out[o + 1] = Math.round(sub.data[o + 1] * a + bg * (1 - a));
    out[o + 2] = Math.round(sub.data[o + 2] * a + bb * (1 - a));
    out[o + 3] = 255;
  }
  return { width: sub.width, height: sub.height, data: out };
}

function readGitHeadPng(relPath) {
  const buf = execFileSync('git', ['show', `HEAD:${relPath}`], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 });
  const tmpPath = join(ROOT, 'agents/graphics-review/nb3-raw/wD-core-landmarks-2', `_head_${relPath.replaceAll('/', '_')}`);
  mkdirSync(dirname(tmpPath), { recursive: true });
  writeFileSync(tmpPath, buf);
  try {
    return readPng(tmpPath);
  } finally {
    unlinkSync(tmpPath);
  }
}

function emitQaBoard(cfg, built) {
  const qaDir = join(ROOT, 'agents/graphics-review/nb3-raw/wD-core-landmarks-2');
  mkdirSync(qaDir, { recursive: true });
  const relPng = `assets/sprites/${cfg.stage}-landmarks/landmarks.png`;
  const beforeSheet = readGitHeadPng(relPng);
  const afterSheet = built.outSheet;
  const man = built.nextMan;

  // Stage terrain swatch for bottom row + neutral dark slate swatch for top row
  const bgNeutral = '#222634';
  const bgTerrain = cfg.stage === 'core_s4' ? S4_PAL.canyon[3] : S5_PAL.ice[5];
  const bgDarkTerrain = cfg.stage === 'core_s4' ? S4_PAL.bastion[3] : S5_PAL.fort[6];

  const SCALE = 4;
  const PAD = 16;
  const CELL_W = 54 * SCALE;
  const CELL_H = 54 * SCALE;
  const sprites = man.sprites;
  const cols = sprites.length;
  // 3 rows: Row 0 = BEFORE (on neutral), Row 1 = AFTER (on neutral), Row 2 = AFTER (on stage terrain!)
  const W = PAD + cols * (CELL_W + PAD);
  const H = PAD + 3 * (CELL_H + PAD) + 12;
  const board = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  const [fgr, fgg, fgb] = hexToRgb('#10131e');
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    board.data[o] = fgr; board.data[o + 1] = fgg; board.data[o + 2] = fgb; board.data[o + 3] = 255;
  }

  const drawBox = (bx, by, bw, bh, bgHex, borderHex = null) => {
    const [r, g, b] = hexToRgb(bgHex);
    const brd = borderHex ? hexToRgb(borderHex) : null;
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const isBorder = brd && (x < 3 || y < 3 || x >= bw - 3 || y >= bh - 3);
        const o = ((by + y) * W + (bx + x)) * 4;
        board.data[o] = isBorder ? brd[0] : r;
        board.data[o + 1] = isBorder ? brd[1] : g;
        board.data[o + 2] = isBorder ? brd[2] : b;
        board.data[o + 3] = 255;
      }
    }
  };

  sprites.forEach((sp, idx) => {
    const isTarget = Boolean(cfg.rebuilds[sp.id]);
    const bx = PAD + idx * (CELL_W + PAD);
    const beforeSub = cropSub(beforeSheet, sp.x, sp.y, sp.w, sp.h);
    const afterSub = cropSub(afterSheet, sp.x, sp.y, sp.w, sp.h);

    const rows = [
      { sub: beforeSub, bg: bgNeutral, border: isTarget ? '#e2483a' : '#3a4258' },
      { sub: afterSub, bg: bgNeutral, border: isTarget ? '#50c862' : '#3a4258' },
      { sub: afterSub, bg: idx % 2 === 0 ? bgTerrain : bgDarkTerrain, border: isTarget ? '#58d8f0' : '#3a4258' },
    ];
    rows.forEach((row, rIdx) => {
      const by = PAD + rIdx * (CELL_H + PAD);
      drawBox(bx, by, CELL_W, CELL_H, row.bg, row.border);
      const comp = scaleNearest(compositeOverBg(row.sub, row.bg), SCALE);
      const ox = bx + Math.floor((CELL_W - comp.width) / 2);
      const oy = by + Math.floor((CELL_H - comp.height) / 2);
      blitSub(board, comp, ox, oy);
    });
  });

  const outPath = join(qaDir, `board_${cfg.stage}.png`);
  writePng(outPath, board);
  console.log(`Wrote QA board: ${outPath} (${W}x${H})`);
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI entrypoint (guarded by fileURLToPath)
// ─────────────────────────────────────────────────────────────────────────────

function main() {
  const checkMode = process.argv.includes('--check');
  const qaMode = process.argv.includes('--qa');
  let failed = false;

  for (const cfg of PACK_CONFIGS) {
    const built = buildPack(cfg);
    assertAudits(cfg.stage, built.audits);

    const pngPath = join(cfg.dir, 'landmarks.png');
    const manPath = join(cfg.dir, 'manifest.json');

    if (checkMode) {
      const diskPng = readFileSync(pngPath);
      const diskMan = readFileSync(manPath);
      const pngOk = Buffer.compare(diskPng, built.pngBuf) === 0;
      const manOk = Buffer.compare(diskMan, built.manBuf) === 0;
      if (!pngOk || !manOk) {
        console.error(`MISMATCH in ${cfg.stage}-landmarks: pngOk=${pngOk}, manOk=${manOk}`);
        failed = true;
      } else {
        console.log(`OK ${cfg.stage}-landmarks (byte-identical)`);
      }
    } else {
      writeFileSync(pngPath, built.pngBuf);
      writeFileSync(manPath, built.manBuf);
      console.log(`Wrote ${cfg.stage}-landmarks`);
    }

    console.log(`  lmPng:      ${built.imageSha256}`);
    console.log(`  lmManifest: ${built.manSha256}`);
    for (const a of built.audits) {
      const tag = a.rebuilt ? '[REBUILT]' : '[SIBLING]';
      console.log(
        `  ${tag} ${a.id} (${a.w}x${a.h}): cols=${a.colors}, de=${a.de}, orphans=${a.orphans}, sh=${a.shadowPx}px (${a.shadowDx},${a.shadowDy})`,
      );
    }
    if (qaMode) emitQaBoard(cfg, built);
  }

  if (failed) process.exit(1);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) main();
