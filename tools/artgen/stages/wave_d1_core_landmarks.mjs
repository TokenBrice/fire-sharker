#!/usr/bin/env node
// Wave D Shard D1 — Deterministic Core S1/S2/S3 Landmark Lookalike & Selective-Outline Builder.
//
// Usage:
//   node tools/artgen/stages/wave_d1_core_landmarks.mjs                # update committed landmarks.png + manifest.json
//   node tools/artgen/stages/wave_d1_core_landmarks.mjs --check        # byte-for-byte check + full art-bible audit
//   node tools/artgen/stages/wave_d1_core_landmarks.mjs --qa <dir>     # also render 4x Before/After QA boards into <dir>
//
// Deliverables:
//   1. core_s1-landmarks: rebuild `v8p_lm_cs1_parked_trucks` (30x28) as a rustic countryside
//      timber hay-wagon & tarped farm tractor shed (core_s1 palette, <=16 colors, de in [0.45,0.75]).
//   2. core_s2-landmarks: NW selective-outline fixes (de -> [0.45,0.75]) on
//      `v8p_lm_cs2_sea_fort_mole`, `v8p_lm_cs2_sea_bastion`, `v8p_lm_cs2_fort_tower`,
//      `v8p_lm_cs2_buoy_line`, `v8p_lm_cs2_buoy_boom` preserving bounds, silhouettes & shadows.
//   3. core_s3-landmarks: rebuild 3 lookalikes (`v8p_lm_cs3_smelter_vat` 36x36 brick-and-timber
//      foundry cooling cistern + twin steam-pipe boiler tank, `v8p_lm_cs3_control_cabin` 31x33
//      pitched corrugated-iron foundry signal-box & stair gantry, `v8p_lm_cs3_ladle_car` 26x35
//      timber-slatted coal/ore flatbed hopper cart) + NW selective-outline fix on
//      `v8p_lm_cs3_chimney_stack` (30x45).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
  LANDMARK_SHADOW_K,
  LANDMARK_SHADOW_RGB,
} from '../landmarkShadow.mjs';
import { eliminateAllOrphans } from '../nb3.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

// ─────────────────────────────────────────────────────────────────────────────
// Palette loading & low-level image helpers
// ─────────────────────────────────────────────────────────────────────────────

function loadPaletteSet(stage) {
  const obj = JSON.parse(readFileSync(join(ROOT, `assets/palettes/${stage}.json`), 'utf8'));
  const hexes = new Set();
  if (obj.shared) {
    for (const v of Object.values(obj.shared)) if (typeof v === 'string' && v.startsWith('#')) hexes.add(v.toLowerCase());
  }
  for (const v of Object.values(obj)) {
    if (Array.isArray(v)) for (const c of v) if (typeof c === 'string' && c.startsWith('#')) hexes.add(c.toLowerCase());
  }
  return { raw: obj, hexes };
}

function cropSub(img, x0, y0, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const so = ((y0 + y) * img.width + x0) * 4;
    data.set(img.data.subarray(so, so + w * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

function blitSub(sheet, sprite, x0, y0) {
  for (let y = 0; y < sprite.height; y++) {
    const so = y * sprite.width * 4;
    const doff = ((y0 + y) * sheet.width + x0) * 4;
    sheet.data.set(sprite.data.subarray(so, so + sprite.width * 4), doff);
  }
}

function createCanvas(w, h) {
  const rgba = new Uint8Array(w * h * 4);
  const height = new Float32Array(w * h);
  const px = (x, y, hex, z = null) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= w || yi >= h) return;
    const [r, g, b] = hexToRgb(hex);
    const o = (yi * w + xi) * 4;
    rgba[o] = r;
    rgba[o + 1] = g;
    rgba[o + 2] = b;
    rgba[o + 3] = 255;
    if (z !== null) height[yi * w + xi] = z;
  };
  const rect = (x0, y0, x1, y1, hex, z = null) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) px(x, y, hex, z);
    }
  };
  const clear = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const o = (y * w + x) * 4;
    rgba[o] = rgba[o + 1] = rgba[o + 2] = rgba[o + 3] = 0;
    height[y * w + x] = 0;
  };
  const has = (x, y) => x >= 0 && y >= 0 && x < w && y < h && rgba[(y * w + x) * 4 + 3] === 255;
  return { w, h, rgba, height, px, rect, clear, has };
}

/**
 * Finalise a height-field painted sprite canvas into exact `(w, h)`:
 *   1. Clean single-pixel orphans on the opaque body (preserving crisp selective edges).
 *   2. Raymarch unified 45-deg SE hard cast shadow (`#0b0d1a @ 150`) proportional to local height,
 *      clamped strictly inside `[0..w-1, 0..h-1]`.
 */
function finishHeightFieldSprite(canvas, { maxShadowLen = 7, minShadowLen = 2, shadowScale = LANDMARK_SHADOW_K } = {}) {
  const { w, h, height } = canvas;
  const cleaned = eliminateAllOrphans({ width: w, height: h, data: canvas.rgba }, { maxPasses: 20 });
  const bdata = cleaned.data;
  const out = new Uint8Array(w * h * 4);
  const [sr, sg, sb] = LANDMARK_SHADOW_RGB;

  // Cast 45-degree SE shadow rays proportional to local height
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (bdata[idx * 4 + 3] < 255) continue;
      const z = height[idx];
      if (z <= 0) continue;
      const rayLen = Math.min(maxShadowLen, Math.max(minShadowLen, Math.round(z * shadowScale)));
      for (let s = 1; s <= rayLen; s++) {
        const tx = x + s;
        const ty = y + s;
        if (tx >= w || ty >= h) break;
        const doff = (ty * w + tx) * 4;
        out[doff] = sr;
        out[doff + 1] = sg;
        out[doff + 2] = sb;
        out[doff + 3] = LANDMARK_SHADOW_ALPHA;
      }
    }
  }

  // Composite opaque body on top
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (bdata[o + 3] === 255) {
      out[o] = bdata[o];
      out[o + 1] = bdata[o + 1];
      out[o + 2] = bdata[o + 2];
      out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Apply selective outer outline to an opaque body canvas BEFORE shadow casting:
 *   - SE-facing outer edge gets `#0b0d1a`
 *   - Purely NW-facing outer edge keeps its sunlit warm/lit color (never `#0b0d1a`)
 */
function applySeOuterOutline(canvas, outlineHex = '#0b0d1a') {
  const { w, h, rgba } = canvas;
  const isOp = (x, y) => x >= 0 && y >= 0 && x < w && y < h && rgba[(y * w + x) * 4 + 3] === 255;
  const [kr, kg, kb] = hexToRgb(outlineHex);
  const seMarks = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOp(x, y)) continue;
      const openE = !isOp(x + 1, y);
      const openS = !isOp(x, y + 1);
      if (openE || openS) {
        seMarks.push([x, y]);
      }
    }
  }
  for (const [x, y] of seMarks) {
    const o = (y * w + x) * 4;
    rgba[o] = kr;
    rgba[o + 1] = kg;
    rgba[o + 2] = kb;
  }
}

/**
 * Idempotent NW selective-outline cleanup for existing committed landmarks:
 * Preserves exact opaque silhouette, bounds, and translucent `#0b0d1a @ 150` shadows.
 * Lightens purely NW-lit dark outer edge pixels (`v < vThresh`) to warm/lit ramp tones
 * drawn from the sprite's interior neighbors (or explicit `remap` / `fallbackHex`) with `v >= 0.32`.
 * Running a second time touches 0 pixels (100% idempotent).
 */
function fixSelectiveOutlineNW(img, { vThresh = 0.30, dotThresh = -0.04, fallbackHex, allowedRemap = null } = {}) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(data);
  const isOp = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] === 255;
  const [fr, fg, fb] = hexToRgb(fallbackHex);
  const dirs4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const dirs8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  const inwardDirs = [[1, 0], [0, 1], [1, 1], [-1, 1], [1, -1], [-1, 0], [0, -1], [-1, -1]];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOp(x, y)) continue;
      let isEdge = false;
      for (const [dx, dy] of dirs4) {
        if (!isOp(x + dx, y + dy)) {
          isEdge = true;
          break;
        }
      }
      if (!isEdge) continue;

      const o = (y * w + x) * 4;
      const curV = rgbToHsv(data[o], data[o + 1], data[o + 2]).v;
      if (curV >= vThresh) continue;

      const openW = !isOp(x - 1, y);
      const openN = !isOp(x, y - 1);
      const openE = !isOp(x + 1, y);
      const openS = !isOp(x, y + 1);
      const pureNW = (openW || openN) && !openE && !openS;

      let nx = 0;
      let ny = 0;
      for (const [dx, dy] of dirs8) {
        if (!isOp(x + dx, y + dy)) {
          nx += dx;
          ny += dy;
        }
      }
      const len = Math.hypot(nx, ny) || 1;
      const shadowDot = ((nx + ny) / len) * Math.SQRT1_2;

      if (!pureNW && shadowDot >= dotThresh) continue;

      // Pick the darkest lit inward neighbor (v >= 0.32) for a crisp colored selective outline!
      let best = null;
      let bestScore = Infinity;
      for (let dIdx = 0; dIdx < inwardDirs.length; dIdx++) {
        const [dx, dy] = inwardDirs[dIdx];
        const ix = x + dx;
        const iy = y + dy;
        if (!isOp(ix, iy)) continue;
        const io = (iy * w + ix) * 4;
        const r = data[io];
        const g = data[io + 1];
        const b = data[io + 2];
        const v = rgbToHsv(r, g, b).v;
        if (v < 0.32) continue;
        // Prefer slightly darker mid-tones (around v ~ 0.45-0.62) and SE inward direction
        const hex = rgbToHex(r, g, b);
        const mappedHex = allowedRemap?.[hex] ?? hex;
        const [mr, mg, mb] = hexToRgb(mappedHex);
        const mv = rgbToHsv(mr, mg, mb).v;
        if (mv < 0.32) continue;
        const score = Math.abs(mv - 0.50) + (dIdx >= 3 ? 0.12 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = [mr, mg, mb];
        }
      }

      const [nr, ng, nb] = best ?? [fr, fg, fb];
      out[o] = nr;
      out[o + 1] = ng;
      out[o + 2] = nb;
    }
  }
  return { width: w, height: h, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Core S1 Lookalike Replacement: `v8p_lm_cs1_parked_trucks` (30x28)
//    Rustic countryside timber hay-wagon & tarped farm tractor shed
// ─────────────────────────────────────────────────────────────────────────────

function buildCoreS1HayWagonShed() {
  // Strictly from assets/palettes/core_s1.json (15 colors <= 16)
  const K = '#0b0d1a';
  const W0 = '#4a321e';
  const W1 = '#6e4c2d';
  const W2 = '#926b3d';
  const W3 = '#b88e52';
  const W4 = '#d4ae6d';
  const W5 = '#e4ca8d';
  const R0 = '#683828';
  const R1 = '#a46238';
  const S0 = '#343b48';
  const S1 = '#515862';
  const S2 = '#73777b';
  const S3 = '#999990';
  const S4 = '#bdb9a8';
  const S5 = '#dad4be';

  const c = createCanvas(30, 28);

  // 1. Low stone farmyard foundation sill under shed (x 0..13, y 1..19)
  for (let y = 1; y <= 19; y++) {
    for (let x = 0; x <= 13; x++) {
      let col = S2;
      if (y <= 2 || x === 0) col = S4;
      else if (y >= 18 || x === 13) col = S0;
      else if (y === 17) col = (x % 3 === 0) ? S1 : S3;
      c.px(x, y, col, 2);
    }
  }
  // Open south porch under shed roof: warm timber corner posts & recessed wood floor
  c.rect(1, 17, 2, 18, W3, 3);
  c.rect(10, 17, 11, 18, W1, 3);
  c.rect(3, 17, 9, 18, W0, 2);
  c.rect(3, 17, 5, 17, W1, 2);

  // 2. Pitched warm terracotta-shingle & timber gable roof (x 1..12, y 1..16, ridge at x=6)
  for (let y = 1; y <= 16; y++) {
    for (let x = 1; x <= 12; x++) {
      const distRidge = Math.abs(x - 6);
      const z = 9.5 - distRidge * 0.55;
      const shingle = ((y % 4 === 0) && ((x + (y >> 2)) % 2 === 0));
      let col;
      if (x === 6) {
        // Warm sunlit cedar ridge beam
        col = (y <= 2) ? W5 : W4;
      } else if (x < 6) {
        // Sunlit NW roof slope (warm terracotta with gentle wood-shingle grain)
        if (x === 1 || y === 1) col = W4;
        else if (x === 2) col = shingle ? W3 : R1;
        else col = shingle ? W2 : R1;
      } else {
        // Shaded SE roof slope
        if (x === 12 || y === 16) col = R0;
        else if (x >= 10) col = shingle ? W0 : R0;
        else col = shingle ? R0 : W1;
      }
      c.px(x, y, col, z);
    }
  }
  // Small timber chimney / loft vent on NW slope with tiny SE shadow
  c.rect(3, 4, 4, 6, W4, 10.5);
  c.px(4, 6, W2, 10);
  c.px(5, 5, W0, 9.5);
  c.px(5, 6, W0, 9.5);
  c.px(4, 7, W0, 9.5);

  // 3. Wooden hay-wagon separated cleanly on the east (x 15..24, y 4..21)
  // Twin wooden hitch shafts extending north (y 3..6) — 2px wide sunlit timber with dark yoke bar
  c.rect(17, 3, 18, 6, W3, 2.5);
  c.px(17, 3, W4, 2.5);
  c.rect(21, 3, 22, 6, W2, 2.5);
  c.px(21, 3, W3, 2.5);
  c.rect(17, 5, 22, 5, W4, 3);

  // Four distinct spoked wooden cart wheels protruding cleanly on W (x=14..15) & E (x=23..24) sides
  for (const wy of [9, 17]) {
    // West cart wheels (clear in the gap between shed and wagon!)
    c.rect(14, wy, 15, wy + 2, W0, 3);
    c.px(14, wy, W4, 3.5);
    c.px(14, wy + 1, W3, 3.5);
    c.px(14, wy + 2, W1, 3.5);
    // East cart wheels
    c.rect(23, wy, 24, wy + 2, S0, 3);
    c.px(23, wy, W2, 3.5);
    c.px(23, wy + 1, W1, 3.5);
  }

  // Timber wagon side-rails & flatbed (x 15..23, y 6..21)
  for (let y = 6; y <= 21; y++) {
    for (let x = 15; x <= 23; x++) {
      let col = W2;
      if (x === 15 || y === 6) col = W4;
      else if (x === 23 || y === 21) col = W0;
      else if (x === 22 || y === 20) col = W1;
      c.px(x, y, col, 5.2);
    }
  }

  // Golden hay bales mounded in the southern half of the wagon (x 16..22, y 13..20)
  for (let y = 13; y <= 20; y++) {
    for (let x = 16; x <= 22; x++) {
      const dx = (x - 18.5) / 3.5;
      const dy = (y - 16.5) / 3.8;
      const dome = Math.max(0, 1 - (dx * dx + dy * dy) * 0.6);
      const lit = (-dx - dy) * 0.5 + dome * 0.6;
      const straw = ((x + y) % 3 === 0);
      let col;
      if (lit > 0.55) col = W5;
      else if (lit > 0.25) col = straw ? W5 : W4;
      else if (lit > -0.15) col = straw ? W4 : W3;
      else col = W2;
      c.px(x, y, col, 6.2 + dome * 1.4);
    }
  }

  // Folded pale canvas hay tarp draped asymmetrically over N/NW half of wagon (x 16..22, y 7..15)
  for (let y = 7; y <= 15; y++) {
    for (let x = 16; x <= 22; x++) {
      if (y > 12 + Math.floor((22 - x) * 0.45)) continue;
      const crease = ((x - y) === 4 || (x - y) === 8);
      let col;
      if (x <= 18 && y <= 10) col = S5;
      else if (crease) col = S3;
      else if (x >= 21 || y >= 13) col = S3;
      else col = S4;
      c.px(x, y, col, 7.6);
    }
  }
  // Thin rope tie crossing the canvas tarp
  c.rect(16, 11, 21, 11, W2, 7.8);
  c.px(21, 11, W1, 7.8);

  // Selective SE outline (#0b0d1a on SE outer edges only, keeping NW edges bright & sunlit)
  applySeOuterOutline(c, K);
  // Keep twin north hitch shafts readable sunlit wood (avoid turning right shaft all-black)
  c.px(17, 3, W4, 2.5);
  c.px(17, 4, W3, 2.5);
  c.px(21, 3, W3, 2.5);
  c.px(21, 4, W2, 2.5);
  // Reinforce dark underside shadow lip beneath shed south roof overhang
  for (let x = 2; x <= 12; x++) c.px(x, 16, K, 8);

  return finishHeightFieldSprite(c, { maxShadowLen: 6, minShadowLen: 2, shadowScale: 0.62 });
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Core S3 Lookalike Replacements (3 sprites, strictly core_s3.json palette)
// ─────────────────────────────────────────────────────────────────────────────

/** `v8p_lm_cs3_smelter_vat` (36x36): Brick-and-timber foundry cooling cistern & twin steam-pipe boiler tank. */
function buildCoreS3CoolingCistern() {
  // Strictly from assets/palettes/core_s3.json (15 colors <= 16; ZERO glowing orange!)
  const K = '#0b0d1a';
  const M1 = '#202636';
  const M2 = '#323b4e';
  const M3 = '#49566c';
  const M4 = '#64748e';
  const M5 = '#8698b2';
  const M6 = '#aebed4';
  const M7 = '#d0dce8';
  const C0 = '#1a3c4a';
  const C1 = '#326a7c';
  const B0 = '#3d1e14';
  const B1 = '#6e3620';
  const B2 = '#a2542e';
  const B3 = '#ce7a44';
  const B4 = '#e4a86a';

  const c = createCanvas(36, 36);

  // 1. Stepped slate masonry base plinth (x 1..28, y 2..28, notched SE corner so never an octagon turret!)
  for (let y = 2; y <= 28; y++) {
    for (let x = 1; x <= 28; x++) {
      if (x >= 26 && y >= 26) continue;
      if (x === 1 && y >= 27) continue;
      let col = M3;
      if (x <= 2 || y <= 3) col = M5;
      else if (x >= 27 || y >= 27) col = M1;
      c.px(x, y, col, 3);
    }
  }

  // 2. Rectangular rust-brick cooling cistern housing on West (x 1..17, y 2..27)
  for (let y = 2; y <= 27; y++) {
    for (let x = 1; x <= 17; x++) {
      const inBasin = x >= 4 && x <= 14 && y >= 5 && y <= 24;
      if (inBasin) {
        // Cold murky teal-slate quenching water & ash basin (reversed concavity lighting!)
        let col = C1;
        if (y <= 6 || x <= 5) col = M1; // deep NW wall shadow cast into water
        else if (y === 7 || x === 6) col = C0;
        else if (y === 24 || x === 14) col = M5; // sunlit SE inner lip
        else if (y === 23 || x === 13) col = M4;
        else if (((x + y * 2) % 7 === 0) && y > 8 && y < 22) col = M5;
        else if (((x * 3 + y) % 9 < 3)) col = C0;
        c.px(x, y, col, 4);
      } else {
        // Weathered rust-brick cistern coping & walls
        const brickJoint = ((x + (y >> 1) * 3) % 5 === 0) || (y % 4 === 0);
        let col;
        if (x === 1 || y === 2) col = brickJoint ? B3 : B4;
        else if (x <= 3 || y <= 4) col = brickJoint ? B2 : B3;
        else if (x >= 16 || y >= 26) col = brickJoint ? B0 : B1;
        else col = brickJoint ? B1 : B2;
        c.px(x, y, col, 7.5);
      }
    }
  }

  // 3. Twin riveted cylindrical boiler drums & copper steam pipes on East (x 19..28, y 2..25)
  const paintBoilerDrum = (y0, y1) => {
    const cy = (y0 + y1) * 0.5;
    const ry = (y1 - y0) * 0.5;
    for (let y = y0; y <= y1; y++) {
      for (let x = 19; x <= 28; x++) {
        const dy = (y - cy) / Math.max(1, ry);
        const dx = (x - 23.5) / 4.6;
        if (Math.abs(dx) > 0.94 && Math.abs(dy) > 0.72) continue;
        const band = (x === 21 || x === 26);
        const lit = -dx * 0.45 - dy * 0.55;
        let col;
        if (band) {
          col = lit > 0.2 ? B3 : lit > -0.25 ? B2 : B0;
        } else {
          if (lit > 0.45) col = M7;
          else if (lit > 0.18) col = M6;
          else if (lit > -0.10) col = M5;
          else if (lit > -0.35) col = M3;
          else col = M2;
        }
        c.px(x, y, col, 9.5 - Math.abs(dy) * 1.5);
      }
    }
    // Copper steam-pipe flange connecting boiler drum west into cistern
    const midY = Math.round(cy);
    c.rect(16, midY - 1, 19, midY + 1, B2, 8);
    c.rect(16, midY - 1, 19, midY - 1, B4, 8.5);
    c.rect(16, midY + 1, 19, midY + 1, B0, 8);
  };
  // Dark recessed bay floor between the twin drums so they pop clearly as 2 separate tanks
  c.rect(18, 12, 27, 14, M1, 4);
  paintBoilerDrum(2, 11);
  paintBoilerDrum(15, 24);

  // Connecting copper steam-pipe header between twin drums
  c.rect(22, 11, 24, 15, B2, 8.5);
  c.rect(22, 11, 22, 15, B4, 8.5);
  c.rect(24, 11, 24, 15, B0, 8.5);

  // 4. Diagonal timber-planked & iron-railed catwalk spanning cleanly across the cistern (SW 3,22 -> NE 18,7)
  for (let t = 0; t <= 22; t++) {
    const cx = 4 + (t * 13) / 22;
    const cy = 22 - (t * 14) / 22;
    for (let ox = 0; ox <= 2; ox++) {
      for (let oy = 1; oy <= 3; oy++) {
        const sx = Math.round(cx + ox + 1);
        const sy = Math.round(cy + oy + 1);
        if (sx >= 4 && sx <= 14 && sy >= 5 && sy <= 24) {
          c.px(sx, sy, M1, 4);
        }
      }
    }
  }
  for (let t = 0; t <= 16; t++) {
    const cx = Math.round(3 + (t * 15) / 16);
    const cy = Math.round(22 - (t * 15) / 16);
    const plank = ((t >> 1) & 1) === 0;
    const deckLit = plank ? B4 : B3;
    const deckMid = plank ? B3 : B2;
    // 4-connected stepped diagonal catwalk (crisp NW steel rail + warm timber deck + SE dark rail)
    c.rect(cx - 2, cy - 2, cx - 1, cy - 2, M6, 10.5);
    c.rect(cx - 1, cy - 1, cx, cy - 1, deckLit, 10);
    c.rect(cx, cy, cx + 1, cy, deckMid, 10);
    c.rect(cx + 1, cy + 1, cx + 2, cy + 1, M2, 10.5);
  }

  applySeOuterOutline(c, K);
  return finishHeightFieldSprite(c, { maxShadowLen: 7, minShadowLen: 2, shadowScale: 0.72 });
}

/** `v8p_lm_cs3_control_cabin` (31x33): Pitched corrugated-iron foundry signal-box & stair gantry. */
function buildCoreS3SignalBox() {
  // Strictly from assets/palettes/core_s3.json (15 colors <= 16; NO armored bunker slit!)
  const K = '#0b0d1a';
  const M1 = '#202636';
  const M2 = '#323b4e';
  const M3 = '#49566c';
  const M4 = '#64748e';
  const M5 = '#8698b2';
  const M6 = '#aebed4';
  const M7 = '#d0dce8';
  const C0 = '#1a3c4a';
  const C1 = '#326a7c';
  const B0 = '#3d1e14';
  const B1 = '#6e3620';
  const B2 = '#a2542e';
  const B3 = '#ce7a44';
  const B4 = '#e4a86a';

  const c = createCanvas(31, 33);

  // 1. Open warm timber porch deck on south side (x 2..19, y 18..25) — friendly foundry switch-house!
  for (let y = 18; y <= 25; y++) {
    for (let x = 2; x <= 19; x++) {
      const seam = (y % 2 === 0);
      let col;
      if (x === 2) col = B4;
      else if (y === 25 || x === 19) col = B0;
      else if (y <= 19) col = B0; // crisp roof overhang drop shadow on porch boards
      else if (x <= 10) col = seam ? B2 : B3;
      else col = seam ? B1 : B2;
      c.px(x, y, col, 4.5);
    }
  }
  // Wooden porch rail posts along south porch edge
  for (const pxPos of [3, 9, 15]) {
    c.rect(pxPos, 23, pxPos + 1, 24, B4, 5.5);
    c.px(pxPos + 1, 24, B1, 5.5);
  }

  // 2. Exterior stepped metal stair gantry along east flank (x 20..24, y 5..24)
  for (let y = 5; y <= 24; y++) {
    for (let x = 20; x <= 24; x++) {
      const z = 8.5 - ((y - 5) / 19) * 5.0;
      let col;
      if (y <= 8) {
        col = (x === 20 || y === 5) ? M6 : (x === 24 ? M2 : M4);
      } else {
        const tread = ((y - 9) % 3 === 0);
        if (x === 20) col = M6;
        else if (x === 24) col = M2;
        else col = tread ? M5 : ((y - 9) % 3 === 1 ? M3 : M1);
      }
      c.px(x, y, col, z);
    }
  }

  // 3. Pitched corrugated-iron gable roof (x 1..19, y 1..18, ridge at x=10)
  for (let y = 1; y <= 18; y++) {
    for (let x = 1; x <= 19; x++) {
      const distRidge = Math.abs(x - 10);
      const z = 11.5 - distRidge * 0.45;
      const rib = (y % 2 === 0);
      const rustPatch = (x >= 16 && y >= 13 && y <= 16);
      let col;
      if (x === 10) {
        col = (y === 1 || rib) ? M7 : M6;
      } else if (x < 10) {
        if (x === 1 || y === 1) col = M7;
        else col = rib ? M6 : M5;
      } else {
        if (x === 19 || y === 18) col = M2;
        else if (rustPatch) col = rib ? B1 : B0;
        else if (x >= 16) col = rib ? M2 : M1;
        else col = rib ? M4 : M3;
      }
      c.px(x, y, col, z);
    }
  }
  // Crisp eave shadow line at roof south lip
  for (let x = 2; x <= 19; x++) c.px(x, 18, K, 10);

  // 4. Raised clerestory skylight on sunlit W roof slope (x 3..8, y 4..12)
  for (let y = 4; y <= 12; y++) {
    for (let x = 3; x <= 8; x++) {
      let col;
      if (x === 3 || y === 4) col = M7;
      else if (x === 8 || y === 12) col = M2;
      else if (y === 8) col = M6;
      else if (x === 4 && (y === 5 || y === 9)) col = M7;
      else if (x <= 5) col = C1;
      else col = C0;
      c.px(x, y, col, 12);
    }
  }

  // 5. Crisp copper-rust stove/vent pipes on NE roof slope with small cast shadow
  for (const [vx, vy] of [[12, 4], [13, 11]]) {
    // Cast shadow SE onto roof
    c.rect(vx + 2, vy + 2, vx + 4, vy + 4, M1, 11);
    // Cylindrical vent stack cap (4x4 so zero orphans!)
    c.rect(vx, vy, vx + 3, vy + 3, B2, 13.5);
    c.rect(vx, vy, vx + 1, vy + 1, B4, 13.5);
    c.rect(vx + 1, vy + 1, vx + 2, vy + 2, M1, 13.5); // dark flue bore
    c.rect(vx + 2, vy + 3, vx + 3, vy + 3, B0, 13.5);
    c.rect(vx + 3, vy + 2, vx + 3, vy + 3, B0, 13.5);
  }

  applySeOuterOutline(c, K);
  return finishHeightFieldSprite(c, { maxShadowLen: 7, minShadowLen: 2, shadowScale: 0.62 });
}

/** `v8p_lm_cs3_ladle_car` (26x35): Weathered timber-slatted coal/ore flatbed hopper cart. */
function buildCoreS3CoalHopperCart() {
  // Strictly from assets/palettes/core_s3.json (15 colors <= 16; NO glowing orange vat!)
  const K = '#0b0d1a';
  const M2 = '#323b4e';
  const M3 = '#49566c';
  const M4 = '#64748e';
  const M5 = '#8698b2';
  const M6 = '#aebed4';
  const A0 = '#131622';
  const A1 = '#242228';
  const A2 = '#38343a';
  const A3 = '#504a4e';
  const A4 = '#6c6668';
  const B0 = '#3d1e14';
  const B1 = '#6e3620';
  const B2 = '#a2542e';
  const B3 = '#ce7a44';
  const B4 = '#e4a86a';

  const c = createCanvas(26, 35);

  // 1. North & South steel rail couplers + twin corner buffers (y 0..2 and y 26..28)
  c.rect(4, 1, 6, 2, M5, 3);
  c.px(4, 1, M6, 3);
  c.rect(14, 1, 16, 2, M4, 3);
  c.rect(9, 0, 11, 2, M4, 3);
  c.px(9, 0, M6, 3);
  c.px(11, 1, M2, 3);
  c.rect(4, 26, 6, 27, M3, 3);
  c.rect(14, 26, 16, 27, M2, 3);
  c.rect(9, 26, 11, 28, M3, 3);
  c.px(11, 28, K, 3);

  // 2. Exposed rail bogie wheel axle-boxes on W & E sides (y 6..9 and y 19..22)
  for (const wy of [6, 19]) {
    c.rect(0, wy, 1, wy + 3, M4, 3.5);
    c.px(0, wy, M6, 3.5);
    c.px(0, wy + 1, M5, 3.5);
    c.rect(19, wy, 20, wy + 3, M2, 3.5);
    c.px(20, wy + 2, K, 3.5);
  }

  // 3. Weathered timber-slatted hopper cart frame (x 1..19, y 3..25)
  for (let y = 3; y <= 25; y++) {
    for (let x = 1; x <= 19; x++) {
      const inBed = x >= 4 && x <= 16 && y >= 6 && y <= 22;
      if (inBed) continue;
      const plankJoint = (y % 4 === 0) || (x % 4 === 0);
      const isStrap = (y === 4 || y === 14 || y === 24) && (x <= 3 || x >= 17);
      let col;
      if (isStrap) {
        col = (x <= 3) ? M6 : M3;
      } else if (x === 1 || y === 3) {
        col = plankJoint ? B3 : B4;
      } else if (x <= 3 || y <= 5) {
        col = plankJoint ? B2 : B3;
      } else if (x >= 18 || y >= 24) {
        col = plankJoint ? B0 : B1;
      } else {
        col = plankJoint ? B1 : B2;
      }
      c.px(x, y, col, 7);
    }
  }

  // 4. Asymmetric heaped dark coal & cooled ore mounds inside the hopper bed (x 4..16, y 6..22)
  for (let y = 6; y <= 22; y++) {
    for (let x = 4; x <= 16; x++) {
      const d1 = Math.hypot((x - 9.0) / 5.0, (y - 10.5) / 4.8);
      const d2 = Math.hypot((x - 11.2) / 4.8, (y - 18.2) / 4.2);
      const h1 = Math.max(0, 1 - d1);
      const h2 = Math.max(0, 1 - d2) * 0.92;
      const elev = Math.max(h1, h2);
      // Use peak-relative lighting so BOTH coal heaps have clear sunlit NW facets and shaded SE flanks!
      const isFirst = h1 >= h2;
      const pkX = isFirst ? 9.0 : 11.2;
      const pkY = isFirst ? 10.5 : 18.2;
      const lit = (pkX - x) * 0.14 + (pkY - y) * 0.10 + elev * 0.95;

      let col;
      if (y === 6 || x === 4) {
        col = A0; // NW sideboard inner shadow
      } else if (elev < 0.18) {
        col = A1;
      } else if (lit > 0.92 && elev > 0.55) {
        col = M5; // sunlit anthracite crest catch-light
      } else if (lit > 0.62) {
        col = A4;
      } else if (lit > 0.36) {
        col = A3;
      } else if (lit > 0.12) {
        col = A2;
      } else {
        col = A1;
      }
      c.px(x, y, col, 6.5 + elev * 2.8);
    }
  }

  // Iron cross-brace tie bar spanning across the middle of the coal hopper (y=14)
  for (let x = 3; x <= 17; x++) {
    c.px(x, 14, x < 10 ? M5 : M3, 8.2);
  }

  applySeOuterOutline(c, K);
  return finishHeightFieldSprite(c, { maxShadowLen: 6, minShadowLen: 2, shadowScale: 0.68 });
}

// ─────────────────────────────────────────────────────────────────────────────
// Art-bible audit gate (run on every modified landmark sprite)
// ─────────────────────────────────────────────────────────────────────────────

function auditLandmarkSprite(img, id, { stageHexes = null, requireOrphansZero = false } = {}) {
  const { width: w, height: h, data } = img;
  const bodyOnly = { width: w, height: h, data: data.slice() };
  const cols = new Set();
  const nonPal = new Set();
  let bx = 0, by = 0, bc = 0;
  let sx = 0, sy = 0, sc = 0;
  let badShadow = 0, magenta = 0, hazardYellow = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const a = data[o + 3];
      if (a === 0) continue;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      if (a < 255) {
        bodyOnly.data[o + 3] = 0;
        sx += x;
        sy += y;
        sc++;
        if (r !== LANDMARK_SHADOW_RGB[0] || g !== LANDMARK_SHADOW_RGB[1] || b !== LANDMARK_SHADOW_RGB[2] || a !== LANDMARK_SHADOW_ALPHA) {
          badShadow++;
        }
        continue;
      }
      bx += x;
      by += y;
      bc++;
      const hex = rgbToHex(r, g, b);
      cols.add(hex);
      if (stageHexes && !stageHexes.has(hex)) nonPal.add(hex);
      if (isForbiddenMagenta(r, g, b)) magenta++;
      const { h: hh, s: ss, v: vv } = rgbToHsv(r, g, b);
      if (hh >= 40 && hh <= 62 && ss > 0.6 && vv > 0.7) hazardYellow++;
    }
  }

  const de22 = measureDarkEdgeFraction(bodyOnly, 0.22);
  const de30 = measureDarkEdgeFraction(bodyOnly, 0.30);
  const shDx = sc && bc ? Number((sx / sc - bx / bc).toFixed(2)) : 0;
  const shDy = sc && bc ? Number((sy / sc - by / bc).toFixed(2)) : 0;
  const orphans = countOrphanPixels(bodyOnly);

  const errors = [];
  if (cols.size > 16) errors.push(`colors=${cols.size} > 16`);
  if (nonPal.size > 0) errors.push(`off-palette colors: ${[...nonPal].join(',')}`);
  if (magenta > 0) errors.push(`forbiddenMagenta=${magenta}`);
  if (hazardYellow > 0) errors.push(`hazardYellow=${hazardYellow}`);
  if (badShadow > 0) errors.push(`badShadow=${badShadow}`);
  if (sc < 15) errors.push(`too few shadow px (${sc})`);
  if (shDx <= 0 || shDy <= 0) errors.push(`shadow centroid not SE (${shDx}, ${shDy})`);
  if (de22 < 0.45 || de22 > 0.75) errors.push(`de22=${de22} outside [0.45,0.75]`);
  if (de30 < 0.45 || de30 > 0.75) errors.push(`de30=${de30} outside [0.45,0.75]`);
  if (requireOrphansZero && orphans > 0) errors.push(`orphans=${orphans}`);

  if (errors.length > 0) {
    throw new Error(`Audit FAILED for ${id}: ${errors.join('; ')}`);
  }
  return { id, w, h, colors: cols.size, de22, de30, shadowPx: sc, shDx, shDy, orphans };
}

// ─────────────────────────────────────────────────────────────────────────────
// Pack builders (pure in-memory so `--check` compares byte-for-byte!)
// ─────────────────────────────────────────────────────────────────────────────

function buildPackCoreS1() {
  const dir = join(ROOT, 'assets/sprites/core_s1-landmarks');
  const pal = loadPaletteSet('core_s1');
  const man = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const sheet = readPng(join(dir, man.image));
  const outSheet = { width: sheet.width, height: sheet.height, data: sheet.data.slice() };
  const audits = [];

  const target = man.sprites.find((s) => s.id === 'v8p_lm_cs1_parked_trucks');
  if (!target || target.w !== 30 || target.h !== 28) {
    throw new Error(`Unexpected core_s1 parked_trucks slot: ${JSON.stringify(target)}`);
  }
  const rebuilt = buildCoreS1HayWagonShed();
  const audit = auditLandmarkSprite(rebuilt, target.id, { stageHexes: pal.hexes, requireOrphansZero: true });
  audits.push(audit);
  blitSub(outSheet, rebuilt, target.x, target.y);

  const pngBuf = encodePng(outSheet);
  const sha = createHash('sha256').update(pngBuf).digest('hex');
  const outMan = {
    ...man,
    generator: 'tools/artgen/stages/wave_d1_core_landmarks.mjs (Wave D1: Track L + hay-wagon shed)',
    imageSha256: sha,
    sprites: man.sprites.map((s) => (s.id === target.id ? { ...s, colors: audit.colors } : s)),
  };
  const manBuf = Buffer.from(`${JSON.stringify(outMan, null, 1)}\n`, 'utf8');
  return { name: 'core_s1-landmarks', dir, pngBuf, manBuf, sheet: outSheet, manifest: outMan, audits, modifiedIds: [target.id] };
}

function buildPackCoreS2() {
  const dir = join(ROOT, 'assets/sprites/core_s2-landmarks');
  const man = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const sheet = readPng(join(dir, man.image));
  const outSheet = { width: sheet.width, height: sheet.height, data: sheet.data.slice() };
  const audits = [];

  const targets = [
    { id: 'v8p_lm_cs2_sea_fort_mole', fallbackHex: '#586478', dotThresh: -0.05 },
    { id: 'v8p_lm_cs2_sea_bastion', fallbackHex: '#586478', dotThresh: -0.05 },
    { id: 'v8p_lm_cs2_fort_tower', fallbackHex: '#586478', dotThresh: -0.05 },
    { id: 'v8p_lm_cs2_buoy_line', fallbackHex: '#6c3b2c', dotThresh: -0.02 },
    { id: 'v8p_lm_cs2_buoy_boom', fallbackHex: '#6c3b2c', dotThresh: -0.02 },
  ];

  const colorCounts = new Map();
  for (const cfg of targets) {
    const sp = man.sprites.find((s) => s.id === cfg.id);
    if (!sp) throw new Error(`Missing ${cfg.id} in core_s2 manifest`);
    const sub = cropSub(sheet, sp.x, sp.y, sp.w, sp.h);
    const fixed = fixSelectiveOutlineNW(sub, {
      vThresh: 0.30,
      dotThresh: cfg.dotThresh,
      fallbackHex: cfg.fallbackHex,
    });
    const audit = auditLandmarkSprite(fixed, sp.id);
    audits.push(audit);
    colorCounts.set(sp.id, audit.colors);
    blitSub(outSheet, fixed, sp.x, sp.y);
  }

  const pngBuf = encodePng(outSheet);
  const sha = createHash('sha256').update(pngBuf).digest('hex');
  const outMan = {
    ...man,
    generator: 'tools/artgen/stages/wave_d1_core_landmarks.mjs (Wave D1: NW selective outlines)',
    imageSha256: sha,
    sprites: man.sprites.map((s) => (colorCounts.has(s.id) ? { ...s, colors: colorCounts.get(s.id) } : s)),
  };
  const manBuf = Buffer.from(`${JSON.stringify(outMan, null, 2)}\n`, 'utf8');
  return { name: 'core_s2-landmarks', dir, pngBuf, manBuf, sheet: outSheet, manifest: outMan, audits, modifiedIds: targets.map((t) => t.id) };
}

function buildPackCoreS3() {
  const dir = join(ROOT, 'assets/sprites/core_s3-landmarks');
  const pal = loadPaletteSet('core_s3');
  const man = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const sheet = readPng(join(dir, man.image));
  const outSheet = { width: sheet.width, height: sheet.height, data: sheet.data.slice() };
  const audits = [];
  const colorCounts = new Map();
  const modifiedIds = [];

  // 3 lookalike rebuilds (strictly core_s3.json palette, 0 orphans)
  const rebuilds = [
    { id: 'v8p_lm_cs3_smelter_vat', w: 36, h: 36, fn: buildCoreS3CoolingCistern },
    { id: 'v8p_lm_cs3_control_cabin', w: 31, h: 33, fn: buildCoreS3SignalBox },
    { id: 'v8p_lm_cs3_ladle_car', w: 26, h: 35, fn: buildCoreS3CoalHopperCart },
  ];
  for (const r of rebuilds) {
    const sp = man.sprites.find((s) => s.id === r.id);
    if (!sp || sp.w !== r.w || sp.h !== r.h) {
      throw new Error(`Unexpected slot for ${r.id}: ${JSON.stringify(sp)}`);
    }
    const img = r.fn();
    const audit = auditLandmarkSprite(img, sp.id, { stageHexes: pal.hexes, requireOrphansZero: true });
    audits.push(audit);
    colorCounts.set(sp.id, audit.colors);
    modifiedIds.push(sp.id);
    blitSub(outSheet, img, sp.x, sp.y);
  }

  // 1 NW selective outline fix on `chimney_stack`
  const chim = man.sprites.find((s) => s.id === 'v8p_lm_cs3_chimney_stack');
  if (!chim) throw new Error('Missing v8p_lm_cs3_chimney_stack');
  const chimSub = cropSub(sheet, chim.x, chim.y, chim.w, chim.h);
  const chimFixed = fixSelectiveOutlineNW(chimSub, {
    vThresh: 0.30,
    dotThresh: -0.05,
    fallbackHex: '#6e3620',
  });
  const chimAudit = auditLandmarkSprite(chimFixed, chim.id, { stageHexes: pal.hexes });
  audits.push(chimAudit);
  colorCounts.set(chim.id, chimAudit.colors);
  modifiedIds.push(chim.id);
  blitSub(outSheet, chimFixed, chim.x, chim.y);

  const pngBuf = encodePng(outSheet);
  const sha = createHash('sha256').update(pngBuf).digest('hex');
  const outMan = {
    ...man,
    generator: 'tools/artgen/stages/wave_d1_core_landmarks.mjs (Wave D1: 3 foundry lookalikes + chimney NW outline)',
    imageSha256: sha,
    sprites: man.sprites.map((s) => (colorCounts.has(s.id) ? { ...s, colors: colorCounts.get(s.id) } : s)),
  };
  const manBuf = Buffer.from(`${JSON.stringify(outMan, null, 1)}\n`, 'utf8');
  return { name: 'core_s3-landmarks', dir, pngBuf, manBuf, sheet: outSheet, manifest: outMan, audits, modifiedIds };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4x Before/After QA Board Renderer
// ─────────────────────────────────────────────────────────────────────────────

function alphaOver(dst, dx, dy, src, bgRgb) {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const so = (y * src.width + x) * 4;
      const a = src.data[so + 3] / 255;
      const r = Math.round(bgRgb[0] * (1 - a) + src.data[so] * a);
      const g = Math.round(bgRgb[1] * (1 - a) + src.data[so + 1] * a);
      const b = Math.round(bgRgb[2] * (1 - a) + src.data[so + 2] * a);
      const doff = ((dy + y) * dst.width + (dx + x)) * 4;
      dst.data[doff] = r;
      dst.data[doff + 1] = g;
      dst.data[doff + 2] = b;
      dst.data[doff + 3] = 255;
    }
  }
}

function renderQaBoard(pack, beforePngPath, outPath, bgHex) {
  const beforeSheet = existsSync(beforePngPath) ? readPng(beforePngPath) : pack.sheet;
  const bgRgb = hexToRgb(bgHex);
  const pad = 6;
  const gap = 8;
  const sprites = pack.modifiedIds.map((id) => pack.manifest.sprites.find((s) => s.id === id));
  const maxW = Math.max(...sprites.map((s) => s.w));
  const boardW = pad * 2 + maxW * 2 + gap;
  const boardH = pad + sprites.reduce((acc, s) => acc + s.h + pad, 0);
  const board = { width: boardW, height: boardH, data: new Uint8Array(boardW * boardH * 4) };
  for (let i = 0; i < boardW * boardH; i++) {
    board.data[i * 4] = 26;
    board.data[i * 4 + 1] = 30;
    board.data[i * 4 + 2] = 40;
    board.data[i * 4 + 3] = 255;
  }

  let cy = pad;
  for (const sp of sprites) {
    const bSub = cropSub(beforeSheet, sp.x, sp.y, sp.w, sp.h);
    const aSub = cropSub(pack.sheet, sp.x, sp.y, sp.w, sp.h);
    // Paint backdrop tiles for before & after
    for (const bx of [pad, pad + maxW + gap]) {
      for (let y = -1; y <= sp.h; y++) {
        for (let x = -1; x <= sp.w; x++) {
          const px = bx + x;
          const py = cy + y;
          if (px < 0 || py < 0 || px >= boardW || py >= boardH) continue;
          const o = (py * boardW + px) * 4;
          const isBorder = x < 0 || y < 0 || x >= sp.w || y >= sp.h;
          board.data[o] = isBorder ? 70 : bgRgb[0];
          board.data[o + 1] = isBorder ? 78 : bgRgb[1];
          board.data[o + 2] = isBorder ? 94 : bgRgb[2];
          board.data[o + 3] = 255;
        }
      }
    }
    alphaOver(board, pad, cy, bSub, bgRgb);
    alphaOver(board, pad + maxW + gap, cy, aSub, bgRgb);
    cy += sp.h + pad;
  }

  mkdirSync(dirname(outPath), { recursive: true });
  writePng(outPath, scaleNearest(board, 4));
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI Entrypoint
// ─────────────────────────────────────────────────────────────────────────────

function main() {
  const args = process.argv.slice(2);
  const checkMode = args.includes('--check');
  const qaIdx = args.indexOf('--qa');
  const qaDir = qaIdx >= 0 ? resolve(args[qaIdx + 1]) : null;
  const beforeDirIdx = args.indexOf('--before-dir');
  const beforeDir = beforeDirIdx >= 0
    ? resolve(args[beforeDirIdx + 1])
    : join(ROOT, 'agents/graphics-review/nb3-raw/d1/before');

  const packs = [buildPackCoreS1(), buildPackCoreS2(), buildPackCoreS3()];

  let ok = true;
  for (const p of packs) {
    const pngPath = join(p.dir, 'landmarks.png');
    const manPath = join(p.dir, 'manifest.json');
    if (checkMode) {
      const curPng = readFileSync(pngPath);
      const curMan = readFileSync(manPath);
      const pngSame = curPng.equals(p.pngBuf);
      const manSame = curMan.equals(p.manBuf);
      console.log(`${pngSame ? 'identical' : 'DIFF'} ${p.name}/landmarks.png`);
      console.log(`${manSame ? 'identical' : 'DIFF'} ${p.name}/manifest.json`);
      if (!pngSame || !manSame) ok = false;
    } else {
      writeFileSync(pngPath, p.pngBuf);
      writeFileSync(manPath, p.manBuf);
      console.log(`wrote ${p.name}/landmarks.png & manifest.json`);
    }
    for (const a of p.audits) {
      console.log(
        `  ${a.id.padEnd(30)} ${String(a.w).padStart(2)}x${String(a.h).padEnd(2)} ` +
          `cols=${String(a.colors).padStart(2)} de22=${a.de22.toFixed(2)} de30=${a.de30.toFixed(2)} ` +
          `sh=${String(a.shadowPx).padStart(3)} (${a.shDx},${a.shDy}) orph=${a.orphans}`,
      );
    }
    if (qaDir) {
      const bgMap = { 'core_s1-landmarks': '#547d52', 'core_s2-landmarks': '#164292', 'core_s3-landmarks': '#49566c' };
      const beforeKey = p.name.replace('-landmarks', '.png');
      const boardPath = join(qaDir, `board_${p.name}.png`);
      renderQaBoard(p, join(beforeDir, beforeKey), boardPath, bgMap[p.name]);
      console.log(`  qa board -> ${boardPath}`);
    }
  }

  if (checkMode && !ok) {
    process.exitCode = 1;
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main();
}
