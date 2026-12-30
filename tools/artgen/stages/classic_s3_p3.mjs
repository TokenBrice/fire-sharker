#!/usr/bin/env node
// Wave 7 p3: Classic Stage 3 varied sea-islet landmarks + upgraded sea_fort_ruin courtyard (idempotent, no raw cache needed).
//   node tools/artgen/stages/classic_s3_p3.mjs
// Preserves the existing committed sprites from assets/sprites/classic_s3-landmarks/landmarks.png, upgrades
// `sea_fort_ruin` (rubble + 3 px lower-right inner wall shadow), and adds 3 seeded organic sea-islet landmarks with
// distinct silhouettes and landmark dressing (`atoll_palms`, `watchtower_cay`, `coral_arch_islet`) so no islet repeats.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from '../../gfx/png.mjs';
import { hexToRgb } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX } from '../landmarkShadow.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { hash, valueNoise } from '../../tilegen/stage/lattice.mjs';
import { isMain } from '../../gfx/cli.mjs';

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s3.json'), 'utf8'));
const K = P.shared.black;
const [S0, S1, S2, S3, S4, K0, K1, K2, K3, C0, C1, C2, W0, W1, W2] = P.ground;
const V = P.vegetation;
const F0 = P.sea[18], F1 = P.sea[19];
const { red: RED, white: WH, teal: TEAL, thatch: TH } = P.structures;
const SHADOW_ALPHA = LANDMARK_SHADOW_ALPHA;
const SHADOW_HEX = LANDMARK_SHADOW_HEX;

const canvas = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const inside = (im, x, y) => x >= 0 && y >= 0 && x < im.width && y < im.height;
function put(im, x, y, hex, a = 255) {
  if (!inside(im, x, y)) return;
  const [r, g, b] = hexToRgb(hex);
  im.data.set([r, g, b, a], (y * im.width + x) * 4);
}
const alphaAt = (im, x, y) => (inside(im, x, y) ? im.data[(y * im.width + x) * 4 + 3] : 0);
function shade(im, x, y) { if (inside(im, x, y) && alphaAt(im, x, y) === 0) put(im, x, y, SHADOW_HEX, SHADOW_ALPHA); }
const mask = (w, h) => ({ w, h, m: new Uint8Array(w * h) });
const mget = (M, x, y) => (x >= 0 && y >= 0 && x < M.w && y < M.h ? M.m[y * M.w + x] : 0);
const mset = (M, x, y, v = 1) => { if (x >= 0 && y >= 0 && x < M.w && y < M.h) M.m[y * M.w + x] = v; };

function crop(im, x0, y0, w, h) {
  const out = canvas(w, h);
  for (let y = 0; y < h; y++) out.data.set(im.data.subarray(((y0 + y) * im.width + x0) * 4, ((y0 + y) * im.width + x0 + w) * 4), y * w * 4);
  return out;
}

function trim(im) {
  let x0 = im.width, y0 = im.height, x1 = -1, y1 = -1;
  for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) if (alphaAt(im, x, y)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return crop(im, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

/** Seeded organic silhouette generator: multi-harmonic rotated ellipse lobes + coves. */
function seededIslet(M, lobes, seed) {
  for (let y = 0; y < M.h; y++) for (let x = 0; x < M.w; x++) {
    for (let li = 0; li < lobes.length; li++) {
      const { cx, cy, rx, ry, rot = 0, amp = 0.24, carve = false } = lobes[li];
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const ca = Math.cos(rot), sa = Math.sin(rot);
      const u = (dx * ca + dy * sa) / rx, v = (-dx * sa + dy * ca) / ry;
      const ang = Math.atan2(v, u);
      let mod = 1;
      for (let k = 1; k <= 4; k++) {
        mod += amp * (hash(seed + li * 17, k, 71) - 0.5) * Math.cos(ang * (k + 1) + hash(seed + li * 17, k, 73) * Math.PI * 2);
      }
      if (Math.hypot(u, v) < mod) mset(M, x, y, carve ? 0 : 1);
    }
  }
}

function foamRing(im, foot, salt) {
  for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) {
    if (mget(foot, x, y)) continue;
    let d = 9;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (mget(foot, x + dx, y + dy)) d = Math.min(d, Math.hypot(dx, dy));
    const bulge = hash(x >> 2, y >> 2, salt) < 0.44 ? 1 : 0;
    if (d <= 1.01 + bulge * 0.45) put(im, x, y, F1);
    else if (d <= 2.05 + bulge) put(im, x, y, F0);
    else if (bulge && d <= 3.1 && ((x + y) & 1) === 0) put(im, x, y, F0);
  }
}

function castShadow(im, foot, h) {
  for (let y = 0; y < foot.h; y++) for (let x = 0; x < foot.w; x++) if (mget(foot, x, y)) for (let k = 1; k <= h; k++) shade(im, x + k, y + k);
}

function drawRock(im, top, h, salt) {
  const foot = mask(top.w, top.h);
  for (let y = 0; y < top.h; y++) for (let x = 0; x < top.w; x++) if (mget(top, x, y)) for (let k = 0; k <= h; k++) mset(foot, x, y + k);
  for (let y = 0; y < top.h; y++) for (let x = 0; x < top.w; x++) {
    if (!mget(foot, x, y) || mget(top, x, y)) continue;
    const bottom = !mget(foot, x, y + 1);
    const fiss = hash((x + y) >> 1, salt, 5) < 0.3 && hash(x, y, salt + 6) < 0.7;
    const leftLit = !mget(foot, x - 1, y) || !mget(foot, x - 2, y);
    put(im, x, y, bottom || !mget(foot, x + 1, y) ? K : leftLit ? K2 : fiss ? K0 : K1);
  }
  for (let y = 0; y < top.h; y++) for (let x = 0; x < top.w; x++) {
    if (!mget(top, x, y)) continue;
    const ul = !mget(top, x - 1, y) || !mget(top, x, y - 1) || !mget(top, x - 1, y - 1);
    const dr = !mget(top, x + 1, y) || !mget(top, x, y + 1) || !mget(top, x + 1, y + 1);
    const ul2 = !mget(top, x - 2, y - 2) || !mget(top, x - 2, y) || !mget(top, x, y - 2);
    const crack = hash(x >> 1, y, salt + 3) < 0.09 || hash(x, y >> 1, salt + 4) < 0.06;
    put(im, x, y, ul ? K3 : dr ? K1 : crack ? K1 : ul2 ? K3 : K2);
  }
  return foot;
}

/** Paint a tiny crisp top-down palm crown (6 fronds, lit top-left, hard drop shadow; 4 vegetation tones). */
function drawPalm(im, cx, cy, rad, salt) {
  for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
    if (Math.hypot(dx, dy) <= rad * 0.72) put(im, cx + dx + 3, cy + dy + 3, V[1]);
  }
  const fronds = 6;
  for (let f = 0; f < fronds; f++) {
    const ang = (f / fronds) * Math.PI * 2 + hash(salt, f, 88) * 0.45;
    const lit = Math.cos(ang) + Math.sin(ang) < 0.2;
    for (let t = 1; t <= rad; t++) {
      const fx = Math.round(cx + Math.cos(ang) * t);
      const fy = Math.round(cy + Math.sin(ang) * t);
      const w = t > 1 && t < rad ? 1 : 0;
      for (let ox = -w; ox <= w; ox++) for (let oy = -w; oy <= w; oy++) {
        if (Math.abs(ox) + Math.abs(oy) > w) continue;
        const c = t <= rad * 0.55 ? (lit ? V[6] : V[4]) : (lit ? V[5] : V[3]);
        put(im, fx + ox, fy + oy, c);
      }
      if (!lit && t >= rad - 1) put(im, fx + 1, fy + 1, V[1]);
    }
  }
  put(im, cx, cy, V[3]);
  put(im, cx - 1, cy - 1, V[6]);
}

/** Upgraded sea_fort_ruin: breaks up the flat green square interior with masonry rubble, flagstones and a crisp 3 px lower-right inner wall shadow. */
function fortRuinV2() {
  const W = 72, H = 72;
  const im = canvas(W, H);
  const base = mask(W, H);
  seededIslet(base, [{ cx: 34, cy: 35, rx: 28, ry: 26, rot: 0.12, amp: 0.14 }], 61);
  const x0 = 11, y0 = 11, S = 46, T = 6;
  const wall = mask(W, H);
  for (let y = y0; y < y0 + S; y++) for (let x = x0; x < x0 + S; x++) {
    if (x < x0 + T || y < y0 + T || x >= x0 + S - T || y >= y0 + S - T) mset(wall, x, y);
  }
  for (const [cx, cy] of [[x0 + 2, y0 + 2], [x0 + 2, y0 + S - 3], [x0 + S - 3, y0 + S - 3]]) {
    seededIslet(wall, [{ cx, cy, rx: 7, ry: 7, amp: 0.06 }], cx + cy);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x > x0 + S - 16 && y < y0 + 15 && x + (y0 + 15 - y) > x0 + S - 4) { mset(wall, x, y, 0); mset(base, x, y, 0); }
    if (y >= y0 + S - T - 1 && x >= x0 + 19 && x < x0 + 27) mset(wall, x, y, 0);
    if (x >= x0 + S - T - 1 && y >= y0 + 24 && y < y0 + 29) mset(wall, x, y, 0);
  }
  const H_W = 5;
  const foot = mask(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (mget(base, x, y)) { mset(foot, x, y); mset(foot, x, y + 1); }
    if (mget(wall, x, y)) for (let k = 0; k <= H_W; k++) mset(foot, x, y + k);
  }
  castShadow(im, foot, 5);
  foamRing(im, foot, 63);
  // Courtyard base: broken flagstones, sandy mortar, scrub patches & masonry rubble (no flat green square!)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mget(base, x, y)) continue;
    const edge = !mget(base, x - 1, y) || !mget(base, x, y - 1);
    const edgeDR = !mget(base, x + 1, y) || !mget(base, x, y + 1);
    const inCourt = x >= x0 + T && x < x0 + S - T && y >= y0 + T && y < y0 + S - T;
    if (!inCourt) {
      const n = hash(x >> 1, y >> 1, 64);
      put(im, x, y, edge ? K3 : edgeDR ? K1 : n < 0.35 ? K1 : K2);
      if (!mget(base, x, y + 1)) put(im, x, y + 1, K0);
      continue;
    }
    const g = valueNoise(x, y, 6, 65);
    const slab = ((x % 7 === 0) || (y % 6 === 0)) && hash(x >> 2, y >> 2, 68) < 0.55;
    let c;
    if (g > 0.62) c = g > 0.72 ? V[5] : V[3]; // small overgrown moss clumps
    else if (g > 0.45) c = slab ? K0 : S2; // weathered sandy mortar / broken paving
    else c = slab ? K0 : K2; // stone courtyard flags
    put(im, x, y, c);
  }
  // 3 px lower-right inner wall shadow cast onto courtyard floor!
  for (let y = y0 + T; y < y0 + S - T; y++) for (let x = x0 + T; x < x0 + S - T; x++) {
    let hit = false;
    for (let k = 1; k <= 3 && !hit; k++) {
      if (mget(wall, x - k, y - k) || mget(wall, x - k, y) || mget(wall, x, y - k)) hit = true;
    }
    if (hit) put(im, x, y, K0);
  }
  // Fallen masonry rubble blocks & broken gun-plinth in the courtyard with 2 px lower-right shadows
  const rubble = [[24, 24, 6, 5], [35, 29, 7, 5], [22, 37, 5, 5], [39, 39, 6, 4], [30, 41, 4, 4]];
  for (const [rx, ry, rw, rh] of rubble) {
    for (let k = 1; k <= 2; k++) for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      if (mget(base, rx + x + k, ry + y + k)) put(im, rx + x + k, ry + y + k, K0);
    }
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      put(im, rx + x, ry + y, x === 0 || y === 0 ? K3 : x === rw - 1 || y === rh - 1 ? K : K2);
    }
  }
  // Fallen blocks in the water off the collapsed NE corner
  for (const [bx_, by_] of [[x0 + S - 4, y0 + 3], [x0 + S + 1, y0 + 9], [x0 + S - 10, y0 - 3], [x0 + S + 2, y0 + 1]]) {
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) put(im, bx_ + x, by_ + y, y === 0 || x === 0 ? K3 : y === 3 || x === 3 ? K0 : K2);
    for (let k = 1; k <= 2; k++) for (let y = 0; y < 4; y++) shade(im, bx_ + 4 + k - 1, by_ + y + k);
  }
  // Walls (side faces + top faces with block joints)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (mget(wall, x, y)) continue;
    for (let k = 1; k <= H_W; k++) if (mget(wall, x, y - k)) { put(im, x, y, k === H_W ? K : x % 5 === 0 ? K0 : K1); break; }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mget(wall, x, y)) continue;
    const ul = !mget(wall, x - 1, y) || !mget(wall, x, y - 1);
    const dr = !mget(wall, x + 1, y) || !mget(wall, x, y + 1);
    const joint = (y % 4 === 0 && (x + (y >> 2) * 2) % 2 === 0) || ((x + (y % 8 < 4 ? 0 : 3)) % 6 === 0 && y % 4 !== 0);
    put(im, x, y, ul ? K3 : dr ? K1 : joint ? K1 : hash(x, y, 66) < 0.12 ? V[3] : K2);
  }
  return trim(im);
}

/** New sea islet #1: Crescent coral-sand cay with asymmetric palm grove, calm sand spit, and weathered timber beacon. */
function atollPalms() {
  const W = 68, H = 60;
  const im = canvas(W, H);
  const sand = mask(W, H);
  // Seeded crescent cay silhouette (diagonal NW-SE spit with carved SE cove)
  seededIslet(sand, [
    { cx: 26, cy: 26, rx: 19, ry: 13, rot: -0.45, amp: 0.25 },
    { cx: 43, cy: 36, rx: 13, ry: 10, rot: 0.35, amp: 0.22 },
    { cx: 36, cy: 19, rx: 9, ry: 8, rot: 0.2, amp: 0.2, carve: true },
  ], 301);
  const grass = mask(W, H);
  seededIslet(grass, [{ cx: 24, cy: 27, rx: 11, ry: 8, rot: -0.4, amp: 0.2 }], 302);
  for (let p = 0; p < W * H; p++) if (!sand.m[p]) grass.m[p] = 0;

  castShadow(im, sand, 4);
  foamRing(im, sand, 305);
  // Sand cay body: wet shoreline S0/S1, warm sunlit beach S2/S4 (4 sand tones)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mget(sand, x, y)) continue;
    const edge1 = !mget(sand, x - 1, y) || !mget(sand, x + 1, y) || !mget(sand, x, y - 1) || !mget(sand, x, y + 1);
    const edge2 = !mget(sand, x - 2, y) || !mget(sand, x + 2, y) || !mget(sand, x, y - 2) || !mget(sand, x, y + 2);
    const dr = !mget(sand, x + 1, y) || !mget(sand, x, y + 1);
    put(im, x, y, edge1 ? (dr ? S0 : S1) : edge2 ? S2 : hash(x >> 1, y, 306) < 0.14 ? S2 : S4);
  }
  // Low lush bush interior
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mget(grass, x, y)) continue;
    const ul = !mget(grass, x - 1, y) || !mget(grass, x, y - 1);
    const dr = !mget(grass, x + 1, y) || !mget(grass, x, y + 1);
    put(im, x, y, ul ? V[4] : dr ? V[1] : V[3]);
  }
  // Three distinct palms (different sizes & angles) + weathered wooden boat/marker on the east spit
  drawPalm(im, 20, 24, 7, 311);
  drawPalm(im, 30, 31, 6, 312);
  drawPalm(im, 16, 33, 5, 313);
  // Small timber hut/shed on the eastern lobe
  const hx = 39, hy = 33;
  for (let k = 1; k <= 3; k++) for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) {
    if (mget(sand, hx + x + k, hy + y + k)) put(im, hx + x + k, hy + y + k, S0);
  }
  for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) {
    const c = y === 7 || x === 8 ? K : y === 0 || x === 0 ? W2 : y === 3 ? W2 : y < 3 ? W1 : W0;
    put(im, hx + x, hy + y, c);
  }
  return trim(im);
}

/** New sea islet #2: Elongated rocky crag cay with a red-roofed signal hut, stone stairs and wooden boat slip. */
function watchtowerCay() {
  const W = 64, H = 68;
  const im = canvas(W, H);
  const top = mask(W, H);
  // Seeded jagged triangular-hook crag (completely different silhouette from lighthouse!)
  seededIslet(top, [
    { cx: 30, cy: 26, rx: 14, ry: 16, rot: 0.3, amp: 0.28 },
    { cx: 22, cy: 42, rx: 11, ry: 8, rot: -0.2, amp: 0.25 },
    { cx: 42, cy: 20, rx: 8, ry: 7, rot: 0.5, amp: 0.24 },
  ], 401);
  const foot = mask(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mget(top, x, y)) for (let k = 0; k <= 5; k++) mset(foot, x, y + k);
  castShadow(im, foot, 6);
  foamRing(im, foot, 405);
  drawRock(im, top, 5, 407);
  // Timber boat slip extending south-east into the lagoon (reuses rock/sand tones for crisp <= 15 colour budget)
  for (let y = 0; y < 12; y++) for (let x = 0; x < 6; x++) {
    put(im, 34 + x, 42 + y, x === 5 || y === 11 ? K : y % 3 === 0 ? K3 : y % 3 === 2 ? K0 : K2);
    shade(im, 35 + x + 2, 43 + y + 2);
  }
  // Stone watch-block + red pitched roof on the high north crag
  const bx = 22, by = 16;
  for (let k = 1; k <= 5; k++) for (let y = 0; y < 14; y++) for (let x = 0; x < 16; x++) {
    if (mget(top, bx + x + k, by + y + k)) put(im, bx + x + k, by + y + k, K0);
  }
  // South wall face (whitewashed stone, reuses F0/F1/WH[1])
  for (let y = 10; y < 15; y++) for (let x = 0; x < 16; x++) {
    put(im, bx + x, by + y, x === 15 || y === 14 ? K : x === 0 ? F0 : (x === 6 || x === 7) && y >= 11 ? K : WH[1]);
  }
  // Pitched terracotta-red roof (3 red tones: RED[1], RED[2], RED[3])
  for (let y = 0; y < 10; y++) for (let x = 0; x < 16; x++) {
    const c = x === 15 ? K : y === 0 || x === 0 ? RED[3] : y === 4 ? RED[3] : y < 4 ? RED[2] : RED[1];
    put(im, bx + x, by + y, c);
  }
  // Small scrub tuft on the west shoulder (2 green tones V[3], V[5])
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const d = Math.hypot(dx, dy);
    if (d <= 3.1) put(im, 18 + dx, 39 + dy, dx + dy < 0 ? V[5] : V[3]);
  }
  return trim(im);
}

/** New sea islet #3: Twin-lobed jagged reef arch & tide-washed sand spit with red channel beacon. */
function coralArchIslet() {
  const W = 68, H = 56;
  const im = canvas(W, H);
  const sand = mask(W, H);
  // Sweeping S-curve reef spit
  seededIslet(sand, [
    { cx: 18, cy: 32, rx: 12, ry: 9, rot: -0.35, amp: 0.26 },
    { cx: 34, cy: 26, rx: 14, ry: 8, rot: -0.25, amp: 0.22 },
    { cx: 49, cy: 20, rx: 11, ry: 9, rot: 0.4, amp: 0.26 },
  ], 501);
  const rockA = mask(W, H), rockB = mask(W, H);
  seededIslet(rockA, [{ cx: 17, cy: 29, rx: 8, ry: 7, rot: -0.2, amp: 0.3 }], 502);
  seededIslet(rockB, [{ cx: 48, cy: 17, rx: 9, ry: 7, rot: 0.35, amp: 0.32 }], 503);

  castShadow(im, sand, 4);
  foamRing(im, sand, 505);
  // Sandbar bridge linking the twin crags (reuses S1/S2/S3)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mget(sand, x, y)) continue;
    const edge1 = !mget(sand, x - 1, y) || !mget(sand, x + 1, y) || !mget(sand, x, y - 1) || !mget(sand, x, y + 1);
    const dr = !mget(sand, x + 1, y) || !mget(sand, x, y + 1);
    put(im, x, y, edge1 ? (dr ? K0 : S1) : hash(x >> 1, y >> 1, 506) < 0.2 ? S2 : S3);
  }
  const fA = drawRock(im, rockA, 5, 511);
  const fB = drawRock(im, rockB, 6, 512);
  castShadow(im, fA, 4);
  castShadow(im, fB, 5);
  // Red-and-white channel tripod beacon on the eastern crag (reuses F0/F1 + RED[1]/RED[3])
  const cx = 48, cy = 14;
  for (let s = 0; s < 10; s++) shade(im, cx + 2 + s, cy + 4 + s);
  for (let t = 0; t < 11; t++) {
    const c = t % 4 < 2 ? RED[3] : F0;
    const cd = t % 4 < 2 ? RED[1] : K2;
    put(im, cx - 1, cy + 2 - t, c);
    put(im, cx, cy + 2 - t, cd);
    put(im, cx + 1, cy + 2 - t, K);
  }
  put(im, cx - 1, cy - 9, F1);
  put(im, cx, cy - 9, RED[3]);
  // Scrub tuft on western rock (2 green tones V[3], V[5])
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    if (Math.hypot(dx, dy) <= 3.1) put(im, 15 + dx, 27 + dy, dx + dy < 0 ? V[5] : V[3]);
  }
  return trim(im);
}

// ── Repack assets/sprites/classic_s3-landmarks ───────────────────────────────────────────────────────────────────
const LM_DIR = join(REPO_ROOT, 'assets/sprites/classic_s3-landmarks');

if (isMain(import.meta.url, {})) { // body not indented, to keep blame on this one-off script
const oldMan = JSON.parse(readFileSync(join(LM_DIR, 'manifest.json'), 'utf8'));
const oldImg = readPng(join(LM_DIR, oldMan.image));

const KEEP_IDS = [
  'v8p_lm_s3_stilt_huts',
  'v8p_lm_s3_palms_a',
  'v8p_lm_s3_palms_b',
  'v8p_lm_s3_fishing_boats',
  'v8p_lm_s3_beached_wreck',
  'v8p_lm_s3_lighthouse_rock',
  'v8p_lm_s3_rock_stacks',
  'v8p_lm_s3_radio_mast',
  'v8p_lm_s3_jetty',
];

const entries = [];
for (const id of KEEP_IDS) {
  const s = oldMan.sprites.find((e) => e.id === id);
  if (!s) throw new Error(`missing sprite ${id} in existing manifest`);
  entries.push({ type: id.slice('v8p_lm_s3_'.length), img: crop(oldImg, s.x, s.y, s.w, s.h), rawSource: s.rawSource });
}
entries.push(
  { type: 'sea_fort_ruin', img: fortRuinV2(), rawSource: 'coded:tools/artgen/stages/classic_s3_p3.mjs' },
  { type: 'atoll_palms', img: atollPalms(), rawSource: 'coded:tools/artgen/stages/classic_s3_p3.mjs' },
  { type: 'watchtower_cay', img: watchtowerCay(), rawSource: 'coded:tools/artgen/stages/classic_s3_p3.mjs' },
  { type: 'coral_arch_islet', img: coralArchIslet(), rawSource: 'coded:tools/artgen/stages/classic_s3_p3.mjs' },
);

const PAD = 2;
let x = PAD, y = PAD, rowH = 0, W = 0;
const placed = entries.map((e) => {
  if (x + e.img.width + PAD > 320) { x = PAD; y += rowH + PAD; rowH = 0; }
  const at = { x, y };
  x += e.img.width + PAD;
  rowH = Math.max(rowH, e.img.height);
  W = Math.max(W, x);
  return at;
});
const H = y + rowH + PAD;
const sheet = canvas(W, H);
entries.forEach((e, k) => {
  for (let r = 0; r < e.img.height; r++) {
    sheet.data.set(e.img.data.subarray(r * e.img.width * 4, (r + 1) * e.img.width * 4), ((placed[k].y + r) * W + placed[k].x) * 4);
  }
});
const countColors = (im) => {
  const set = new Set();
  for (let i = 0; i < im.data.length; i += 4) if (im.data[i + 3] === 255) set.add((im.data[i] << 16) | (im.data[i + 1] << 8) | im.data[i + 2]);
  return set.size;
};

const manifest = {
  version: 1,
  generator: 'tools/artgen/stages/classic_s3_landmarks.mjs + classic_s3_f3.mjs + classic_s3_p3.mjs (varied sea islets + fort rubble)',
  image: 'landmarks.png',
  note: oldMan.note,
  sprites: entries.map((e, k) => ({
    id: `v8p_lm_s3_${e.type}`,
    x: placed[k].x,
    y: placed[k].y,
    w: e.img.width,
    h: e.img.height,
    anchorX: 0,
    anchorY: 0,
    layer: 'L0_Terrain',
    pixelScale: 1,
    silhouette: false,
    tags: ['landmark', 'decorative', 'classic_s3', e.type],
    rawSource: e.rawSource,
    colors: countColors(e.img),
  })),
};

writePng(join(LM_DIR, 'landmarks.png'), sheet);
writeFileSync(join(LM_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(manifest.sprites.map((s) => `${s.id} ${s.w}x${s.h} ${s.colors}c`).join('\n'));
}
