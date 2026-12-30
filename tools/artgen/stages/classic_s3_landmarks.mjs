// Classic Stage 3 decorative landmark pack (task k3): ids v8p_lm_s3_*, schema-v1 manifest + PNG.
//   node tools/artgen/stages/classic_s3_landmarks.mjs
// Writes assets/sprites/classic_s3-landmarks/{manifest.json,landmarks.png}. Deterministic given the raw cache.
//
// Organic pieces come from cached PixelLab candidates (cleaned, palette-locked, <= 16 colours, selective outline,
// baked hard cast shadow): stilt fishing huts, two palm clusters, moored fishing boats, a beached wreck.
// Exact-geometry pieces are coded here: lighthouse on a rock, rock stacks in the sea, a small sea-fort ruin, a coastal
// radio mast and a wooden jetty. Pieces that stand in the sea carry a baked foam ring at their waterline.
// None of them carries guns, hazard paint or the grey naval livery of the stage's destructible enemies.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from '../../gfx/png.mjs';
import { addHardCastShadow, buildPaletteEntries, cleanImage, hexToRgb } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS } from '../landmarkShadow.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { K3_RAW } from './classic_s3_pixellab.mjs';
import { hash, valueNoise } from '../../tilegen/stage/lattice.mjs';
import { isMain } from '../../gfx/cli.mjs';

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s3.json'), 'utf8'));
const K = P.shared.black;
const [S0, S1, S2, S3, , K0, K1, K2, K3, C0, C1, C2, W0, W1, W2] = P.ground;
const V = P.vegetation;
const F0 = P.sea[18], F1 = P.sea[19];
const { red: RED, white: WH, teal: TEAL, thatch: TH } = P.structures;
const SHADOW_ALPHA = LANDMARK_SHADOW_ALPHA;
const SHADOW_HEX = LANDMARK_SHADOW_HEX;
const uniq = (a) => [...new Set(a)];

// ── raster helpers ───────────────────────────────────────────────────────────────────────────────────────────────
const canvas = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const inside = (im, x, y) => x >= 0 && y >= 0 && x < im.width && y < im.height;
function put(im, x, y, hex, a = 255) {
  if (!inside(im, x, y)) return;
  const [r, g, b] = hexToRgb(hex);
  im.data.set([r, g, b, a], (y * im.width + x) * 4);
}
const alphaAt = (im, x, y) => (inside(im, x, y) ? im.data[(y * im.width + x) * 4 + 3] : 0);
/** Shadow under everything drawn so far is not overwritten by later shadow; opaque pixels always win. */
function shade(im, x, y) { if (inside(im, x, y) && alphaAt(im, x, y) === 0) put(im, x, y, SHADOW_HEX, SHADOW_ALPHA); }
const mask = (w, h) => ({ w, h, m: new Uint8Array(w * h) });
const mget = (M, x, y) => (x >= 0 && y >= 0 && x < M.w && y < M.h ? M.m[y * M.w + x] : 0);
const mset = (M, x, y, v = 1) => { if (x >= 0 && y >= 0 && x < M.w && y < M.h) M.m[y * M.w + x] = v; };
function blob(M, cx, cy, r, salt, lumps = 7, amp = 0.22) {
  for (let y = Math.floor(cy - r - 3); y <= cy + r + 3; y++) for (let x = Math.floor(cx - r - 3); x <= cx + r + 3; x++) {
    const ang = Math.atan2(y + 0.5 - cy, x + 0.5 - cx);
    let rr = r;
    for (let k = 1; k <= 3; k++) rr += r * amp * (hash(k, salt, 7) - 0.5) * Math.cos(ang * (k + 1) + hash(k, salt, 9) * 6.28) * (lumps / 7);
    if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < rr) mset(M, x, y);
  }
}
/** Foam ring on the water around a footprint: F1 core within 1 px, F0 at 2 px on hashed scallops. */
function foamRing(im, foot, salt) {
  for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) {
    if (mget(foot, x, y)) continue;
    let d = 9;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (mget(foot, x + dx, y + dy)) d = Math.min(d, Math.hypot(dx, dy));
    const bulge = hash(x >> 2, y >> 2, salt) < 0.45 ? 1 : 0;
    if (d <= 1.01 + bulge * 0.45) put(im, x, y, F1);
    else if (d <= 2.05 + bulge) put(im, x, y, F0);
    else if (bulge && d <= 3.1 && ((x + y) & 1) === 0) put(im, x, y, F0);
  }
}
/**
 * Oblique rock mass: top face `top` raised by h px. Side faces are drawn below the top (strata on K1/K0), the top face
 * is lit K3 on its up-left rim, K2 body with K1 cracks, K1 on its down-right rim. Returns the footprint (top shifted
 * down by h) for foam and shadow.
 */
function drawRock(im, top, h, salt) {
  const foot = mask(top.w, top.h);
  for (let y = 0; y < top.h; y++) for (let x = 0; x < top.w; x++) if (mget(top, x, y)) for (let k = 0; k <= h; k++) mset(foot, x, y + k);
  for (let y = 0; y < top.h; y++) for (let x = 0; x < top.w; x++) {
    if (!mget(foot, x, y) || mget(top, x, y)) continue;
    const bottom = !mget(foot, x, y + 1);
    // weathered side: irregular diagonal fissures (no straight strata), lit left flank, black waterline
    const fiss = hash((x + y) >> 1, salt, 5) < 0.3 && hash(x, y, salt + 6) < 0.7;
    const leftLit = !mget(foot, x - 1, y) || !mget(foot, x - 2, y);
    put(im, x, y, bottom || !mget(foot, x + 1, y) ? K : leftLit ? K2 : fiss ? K0 : K1);
  }
  for (let y = 0; y < top.h; y++) for (let x = 0; x < top.w; x++) {
    if (!mget(top, x, y)) continue;
    const ul = !mget(top, x - 1, y) || !mget(top, x, y - 1) || !mget(top, x - 1, y - 1);
    const dr = !mget(top, x + 1, y) || !mget(top, x, y + 1) || !mget(top, x + 1, y + 1);
    const ul2 = !mget(top, x - 2, y - 2) || !mget(top, x - 2, y) || !mget(top, x, y - 2);
    const crack = hash(x >> 1, y, salt + 3) < 0.09 || (hash(x, y >> 1, salt + 4) < 0.06);
    put(im, x, y, ul ? K3 : dr ? K1 : crack ? K1 : ul2 ? K3 : K2);
  }
  return foot;
}
/** Cast shadow of a mass of height h: footprint swept down-right by h px (only onto empty pixels). */
function castShadow(im, foot, h) {
  for (let y = 0; y < foot.h; y++) for (let x = 0; x < foot.w; x++) if (mget(foot, x, y)) for (let k = 1; k <= h; k++) shade(im, x + k, y + k);
}
function trim(im) {
  let x0 = im.width, y0 = im.height, x1 = -1, y1 = -1;
  for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) if (alphaAt(im, x, y)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const out = canvas(x1 - x0 + 1, y1 - y0 + 1);
  for (let y = 0; y < out.height; y++) out.data.set(im.data.subarray(((y0 + y) * im.width + x0) * 4, ((y0 + y) * im.width + x1 + 1) * 4), y * out.width * 4);
  return out;
}

// ── coded pieces ─────────────────────────────────────────────────────────────────────────────────────────────────
function rockStacks() {
  const im = canvas(60, 56);
  const stacks = [[20, 16, 10, 7, 41], [40, 28, 7, 5, 42], [16, 38, 5, 3, 43], [44, 45, 3.2, 2, 44]];
  const foots = [];
  for (const [cx, cy, r, h, salt] of stacks) { const t = mask(60, 56); blob(t, cx, cy, r, salt, 9, 0.38); blob(t, cx + r * 0.45, cy - r * 0.3, r * 0.55, salt + 1, 7, 0.3); foots.push({ t, h, salt }); }
  const allFoot = mask(60, 56);
  for (const { t, h } of foots) for (let y = 0; y < 56; y++) for (let x = 0; x < 60; x++) if (mget(t, x, y)) for (let k = 0; k <= h; k++) mset(allFoot, x, y + k);
  // shadows first (per stack, long for tall ones), then foam, then rocks back to front
  const prov = canvas(60, 56);
  for (const { t, h } of foots) { const f = mask(60, 56); for (let y = 0; y < 56; y++) for (let x = 0; x < 60; x++) if (mget(t, x, y)) for (let k = 0; k <= h; k++) mset(f, x, y + k); castShadow(prov, f, Math.round(h * 0.8) + 2); }
  foamRing(im, allFoot, 45);
  for (let i = 0; i < prov.data.length; i += 4) if (prov.data[i + 3] && !im.data[i + 3]) im.data.set(prov.data.subarray(i, i + 4), i);
  for (const { t, h, salt } of foots.sort((a, b) => a.t.m.indexOf(1) - b.t.m.indexOf(1))) drawRock(im, t, h, salt);
  // a few birds' guano specks / lichen on the big top (lit)
  return trim(im);
}

function lighthouse() {
  const W = 60, H = 72;
  const im = canvas(W, H);
  const top = mask(W, H);
  blob(top, 26, 48, 15, 51, 9, 0.25);
  blob(top, 39, 54, 8, 52, 7, 0.3);
  const foot = mask(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mget(top, x, y)) for (let k = 0; k <= 4; k++) mset(foot, x, y + k);
  castShadow(im, foot, 4);
  // tower shadow: a long band from the tower base down-right across the rock and water
  const bx = 24, by = 47, R = 5, TH_ = 24;
  for (let s = 0; s < 20; s++) for (let w = -R + 1; w <= R - 1; w++) shade(im, bx + s + w, by + s - w);
  foamRing(im, foot, 53);
  drawRock(im, top, 4, 54);
  // tower shadow over the rock top (dark band, one step down)
  for (let s = 1; s < 18; s++) for (let w = -R + 2; w <= R - 2; w++) { const x = bx + s + w, y = by + s - w; if (mget(top, x, y)) put(im, x, y, K1); }
  // keeper's hut: small block with a red pitched roof, south of the tower
  for (let y = 0; y < 9; y++) for (let x = 0; x < 11; x++) {
    const X = 30 + x, Y = 50 + y;
    if (y >= 6) put(im, X, Y, x === 10 ? K : WH[0]); // south wall
    else put(im, X, Y, x === 10 || (y === 5 && x > 0) ? RED[0] : y < 3 ? RED[2] : RED[1]);
  }
  for (let x = 0; x < 11; x++) put(im, 30 + x, 53, RED[3]);
  for (let y = 0; y < 3; y++) for (let x = 1; x < 12; x++) shade(im, 30 + x + 1, 59 + y);
  // tower: oblique cylinder, base at (bx, by), TH_ px tall, white with two red bands, lit left
  const colTone = (dx, ramp) => (dx <= -R + 1 ? ramp[ramp.length - 1] : dx < -1 ? ramp[ramp.length - 1] : dx < 2 ? ramp[ramp.length - 2] : dx < R ? ramp[0] : K);
  for (let t = 0; t < TH_; t++) {
    const y = by - t;
    const band = (t >= 6 && t < 10) || (t >= 16 && t < 20);
    for (let dx = -R; dx <= R; dx++) {
      const ramp = band ? [RED[1], RED[2], RED[3]] : WH;
      put(im, bx + dx, y, dx === R ? K : colTone(dx, ramp));
    }
  }
  // base ellipse lip
  for (let dx = -R; dx <= R; dx++) put(im, bx + dx, by + 1, dx > 1 ? K : WH[0]);
  // gallery ring, lantern glass, red dome
  const gy = by - TH_;
  for (let dx = -R - 1; dx <= R + 1; dx++) { put(im, bx + dx, gy, K); put(im, bx + dx, gy - 1, dx < 0 ? WH[2] : WH[1]); }
  for (let t = 2; t <= 5; t++) for (let dx = -3; dx <= 3; dx++) put(im, bx + dx, gy - t, dx <= -2 ? TEAL[2] : dx >= 2 ? K : t === 3 && dx === 0 ? F1 : TEAL[1]);
  for (let t = 0; t < 5; t++) {
    const half = [4, 4, 3, 2, 1][t];
    for (let dx = -half; dx <= half; dx++) put(im, bx + dx, gy - 6 - t, dx < -1 || (t >= 2 && dx < 0) ? RED[3] : dx > half - 1 ? RED[0] : RED[2]);
  }
  put(im, bx, gy - 11, K);
  return trim(im);
}

function fortRuin() {
  const W = 72, H = 72;
  const im = canvas(W, H);
  // rubble/rock foundation islet, low
  const base = mask(W, H);
  blob(base, 34, 34, 27, 61, 9, 0.12);
  // wall plan: square ring 46 px, 5 px thick, round bastions on three corners, NE corner collapsed, two breaches
  const x0 = 11, y0 = 11, S = 46, T = 6;
  const wall = mask(W, H);
  for (let y = y0; y < y0 + S; y++) for (let x = x0; x < x0 + S; x++) {
    const ring = x < x0 + T || y < y0 + T || x >= x0 + S - T || y >= y0 + S - T;
    if (ring) mset(wall, x, y);
  }
  for (const [cx, cy] of [[x0 + 2, y0 + 2], [x0 + 2, y0 + S - 3], [x0 + S - 3, y0 + S - 3]]) blob(wall, cx, cy, 7, cx + cy, 3, 0.05);
  // NE corner collapsed into the sea, breach in the south wall (gate) and east wall
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x > x0 + S - 16 && y < y0 + 15 && x + (y0 + 15 - y) > x0 + S - 4) { mset(wall, x, y, 0); mset(base, x, y, 0); }
    if (y >= y0 + S - T - 1 && x >= x0 + 19 && x < x0 + 27) mset(wall, x, y, 0);
    if (x >= x0 + S - T - 1 && y >= y0 + 24 && y < y0 + 29) mset(wall, x, y, 0);
  }
  // footprint for foam and shadow: base islet + walls raised 4 px
  const H_W = 5;
  const foot = mask(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (mget(base, x, y)) { mset(foot, x, y); mset(foot, x, y + 1); } if (mget(wall, x, y)) for (let k = 0; k <= H_W; k++) mset(foot, x, y + k); }
  castShadow(im, foot, 5);
  foamRing(im, foot, 63);
  // islet: low rock rim (1 px side) and a sand + rubble + grass courtyard
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mget(base, x, y)) continue;
    const edge = !mget(base, x - 1, y) || !mget(base, x, y - 1);
    const edgeDR = !mget(base, x + 1, y) || !mget(base, x, y + 1);
    // overgrown courtyard: big jungle clumps (lit up-left) over dark rubble, so the pale walls stand out
    const g = valueNoise(x, y, 7, 65);
    const gl = valueNoise(x - 1, y - 1, 7, 65);
    const n = hash(x >> 1, y >> 1, 64);
    put(im, x, y, edge ? K3 : edgeDR ? K1 : g > 0.5 ? (gl <= 0.5 ? V[5] : g > 0.62 ? V[3] : V[4]) : g > 0.44 ? V[1] : n < 0.25 ? K0 : K1);
    if (!mget(base, x, y + 1)) put(im, x, y + 1, K0);
  }
  // fallen blocks in the water off the collapsed corner
  for (const [bx_, by_] of [[x0 + S - 4, y0 + 3], [x0 + S + 1, y0 + 9], [x0 + S - 10, y0 - 3], [x0 + S + 2, y0 + 1]]) {
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) put(im, bx_ + x, by_ + y, y === 0 || x === 0 ? K3 : y === 3 || x === 3 ? K0 : K2);
    for (let k = 1; k <= 2; k++) for (let y = 0; y < 4; y++) shade(im, bx_ + 4 + k - 1, by_ + y + k);
  }
  // walls: side faces then top faces with block joints
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (mget(wall, x, y)) continue;
    for (let k = 1; k <= H_W; k++) if (mget(wall, x, y - k)) { put(im, x, y, k === H_W || !mget(wall, x, y - k + 1) && k === 1 ? (k === H_W ? K : K1) : (x % 5 === 0 ? K0 : K1)); break; }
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

function radioMast() {
  const W = 56, H = 64;
  const im = canvas(W, H);
  const px0 = 6, py0 = 44, PS = 16; // concrete pad
  const cx = px0 + 8, base = py0 + 7, HT = 40;
  // long thin mast shadow + pad shadow
  for (let s = 0; s < 30; s++) for (let w = 0; w < 2; w++) shade(im, cx + 2 + s + w, base + 1 + s - w);
  for (let k = 1; k <= 2; k++) for (let i = 0; i < PS; i++) { shade(im, px0 + PS - 1 + k, py0 + i + k); shade(im, px0 + i + k, py0 + PS - 1 + k); }
  for (let y = 0; y < PS; y++) for (let x = 0; x < PS; x++) {
    const X = px0 + x, Y = py0 + y;
    put(im, X, Y, x === 0 || y === 0 ? C2 : x === PS - 1 || y === PS - 1 ? K : (x === 1 || y === 1) ? C2 : C1);
  }
  // equipment hut on the pad (lit roof)
  for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) put(im, px0 + 9 + x, py0 + 9 + y, y === 0 || x === 0 ? WH[2] : y === 4 || x === 5 ? K : WH[1]);
  // guy wires to three anchors
  const line = (x1, y1, x2, y2, c) => { const n = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)); for (let i = 0; i <= n; i++) put(im, Math.round(x1 + ((x2 - x1) * i) / n), Math.round(y1 + ((y2 - y1) * i) / n), c); };
  const wy = base - 26;
  line(cx, wy, px0 - 4, base + 2, C0); line(cx, wy, cx + 15, base + 3, C0); line(cx, wy, cx + 9, base - 9, C0);
  for (const [ax, ay] of [[px0 - 4, base + 2], [cx + 15, base + 3], [cx + 9, base - 9]]) { put(im, ax, ay, C2); put(im, ax + 1, ay, K); }
  // lattice mast drawn upward (oblique), tapering 5 -> 1 px, red/white bands, X bracing
  for (let t = 0; t < HT; t++) {
    const half = t < 14 ? 2 : t < 30 ? 1.5 : 1;
    const y = base - t;
    const red = Math.floor(t / 6) % 2 === 1;
    const lit = red ? RED[3] : WH[2], mid = red ? RED[2] : WH[1], dark = red ? RED[0] : WH[0];
    const l = Math.round(cx - half), r = Math.round(cx + half);
    put(im, l, y, lit); put(im, r, y, dark); put(im, r + 1, y, K);
    if (r - l >= 2) { const b = (t % 6) < 3 ? l + 1 + (t % 3) * (r - l - 2) / 2 : r - 1 - (t % 3) * (r - l - 2) / 2; put(im, Math.round(b), y, mid); }
  }
  put(im, cx, base - HT, RED[3]); put(im, cx, base - HT - 1, F1); put(im, cx - 1, base - HT, RED[2]);
  // dish antenna at mid height
  for (let dy = -2; dy <= 2; dy++) for (let dx = 0; dx <= 3; dx++) if (Math.hypot(dx - 1, dy) < 2.6) put(im, cx + 3 + dx, base - 20 + dy, dx === 0 ? WH[2] : dx === 3 ? K : WH[1]);
  return trim(im);
}

function jetty() {
  const W = 40, H = 86;
  const im = canvas(W, H);
  const wx0 = 13, ww = 12, wy0 = 10, wlen = 74; // walkway
  const tx0 = 4, tw = 30, ty0 = 2, th = 10; // T-head
  const deck = mask(W, H);
  for (let y = wy0; y < wy0 + wlen; y++) for (let x = wx0; x < wx0 + ww; x++) mset(deck, x, y);
  for (let y = ty0; y < ty0 + th; y++) for (let x = tx0; x < tx0 + tw; x++) mset(deck, x, y);
  // two missing planks (weathering)
  const gap = (y) => y === wy0 + 31 || y === wy0 + 32 || y === wy0 + 52;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mget(deck, x, y)) for (let k = 1; k <= 3; k++) shade(im, x + k, y + k);
  // pilings every 8 px both sides (round heads, lit top-left)
  const pile = (x, y) => { put(im, x, y, W2); put(im, x + 1, y, W0); put(im, x, y + 1, W0); put(im, x + 1, y + 1, K); shade(im, x + 2, y + 2); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mget(deck, x, y)) continue;
    const across = y < ty0 + th; // T-head planks run north-south, walkway planks east-west
    if (!across && gap(y) && x > wx0 && x < wx0 + ww - 1) continue;
    const u = across ? (x - tx0) % 3 : (y - wy0) % 3;
    const edgeL = !mget(deck, x - 1, y), edgeR = !mget(deck, x + 1, y), edgeT = !mget(deck, x, y - 1), edgeB = !mget(deck, x, y + 1);
    let c = u === 2 ? W0 : u === 0 ? W2 : W1;
    if (edgeL || edgeT) c = W2;
    if (edgeR || edgeB) c = K;
    if (!edgeL && !edgeR && hash(x, y, 71) < 0.05) c = W0;
    put(im, x, y, c);
  }
  for (let y = wy0 + 4; y < wy0 + wlen - 2; y += 8) { pile(wx0 - 2, y); pile(wx0 + ww, y); }
  for (let x = tx0 + 2; x < tx0 + tw - 1; x += 8) pile(x, ty0 - 2);
  // bollards and a coiled rope on the T-head
  for (const [bx, by] of [[tx0 + 3, ty0 + 3], [tx0 + tw - 6, ty0 + 3]]) { put(im, bx, by, C2); put(im, bx + 1, by, C1); put(im, bx, by + 1, C1); put(im, bx + 1, by + 1, K); }
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const d = Math.hypot(dx, dy); if (d > 0.9 && d < 2.4) put(im, wx0 + 7 + dx, ty0 + 6 + dy, dx + dy < 0 ? TH[3] : TH[1]); }
  return trim(im);
}

// ── PixelLab pieces ──────────────────────────────────────────────────────────────────────────────────────────────
function trimAlpha(img, threshold = 128) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (img.data[(y * img.width + x) * 4 + 3] < threshold) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x1 + 1) * 4), y * w * 4);
  return { width: w, height: h, data };
}
const LM_PAL = {
  huts: uniq([K, ...TH, W0, W1, W2, S2, S3]),
  palms: uniq([K, ...V.slice(1), TH[0], TH[1]]),
  boats: uniq([K, W0, W1, W2, ...WH, RED[1], RED[2], ...TEAL]),
  wreck: uniq([K, ...RED, W0, W1, W2, K0, K1, K2]),
};
function pixellab(type, rawRel, pal, shadow) {
  const raw = trimAlpha(readPng(join(K3_RAW, rawRel)));
  const res = cleanImage(raw, {
    paletteEntries: buildPaletteEntries(LM_PAL[pal]), maxColors: 16, orphanPasses: 2, removeStraySpecks: true,
    selectiveOutline: true, outlineHex: K, shadowThreshold: 0.1,
  });
  return { type, img: addHardCastShadow(res.image, { dx: shadow, dy: shadow, shadowHex: SHADOW_HEX, shadowAlpha: SHADOW_ALPHA }), rawSource: rawRel, report: res.report };
}

const coded = (type, img) => ({ type, img, rawSource: 'coded:tools/artgen/stages/classic_s3_landmarks.mjs' });
// Reads the raw PixelLab cache, so only a real run builds the list.
export const buildLandmarks = () => [
  pixellab('stilt_huts', 'k3_lm_huts/raw_2.png', 'huts', LANDMARK_SHADOW_TIERS.medium),
  pixellab('palms_a', 'k3_lm_palms/raw_0.png', 'palms', LANDMARK_SHADOW_TIERS.lowMed),
  pixellab('palms_b', 'k3_lm_palms/raw_9.png', 'palms', LANDMARK_SHADOW_TIERS.lowMed),
  pixellab('fishing_boats', 'k3_lm_boats/raw_0.png', 'boats', LANDMARK_SHADOW_TIERS.minimal),
  pixellab('beached_wreck', 'k3_lm_wreck/raw_1.png', 'wreck', LANDMARK_SHADOW_TIERS.low),
  coded('lighthouse_rock', lighthouse()),
  coded('rock_stacks', rockStacks()),
  coded('sea_fort_ruin', fortRuin()),
  coded('radio_mast', radioMast()),
  coded('jetty', jetty()),
];

// ── pack ─────────────────────────────────────────────────────────────────────────────────────────────────────────
if (isMain(import.meta.url, {})) {
  const landmarks = buildLandmarks();
  const PAD = 2;
  let x = PAD, y = PAD, rowH = 0, W = 0;
  const placed = landmarks.map((s) => {
    if (x + s.img.width + PAD > 256) { x = PAD; y += rowH + PAD; rowH = 0; }
    const at = { x, y };
    x += s.img.width + PAD; rowH = Math.max(rowH, s.img.height); W = Math.max(W, x);
    return at;
  });
  const H = y + rowH + PAD;
  const sheet = canvas(W, H);
  landmarks.forEach((s, k) => {
    for (let r = 0; r < s.img.height; r++) sheet.data.set(s.img.data.subarray(r * s.img.width * 4, (r + 1) * s.img.width * 4), ((placed[k].y + r) * W + placed[k].x) * 4);
  });
  const colours = (im) => { const set = new Set(); for (let i = 0; i < im.data.length; i += 4) if (im.data[i + 3] === 255) set.add(im.data[i] << 16 | im.data[i + 1] << 8 | im.data[i + 2]); return set.size; };
  const manifest = {
    version: 1,
    generator: 'tools/artgen/stages/classic_s3_landmarks.mjs (PixelLab v2 + clean, coded)',
    image: 'landmarks.png',
    note: 'Decorative Classic Stage 3 set-pieces, top-left anchored, hard cast shadow baked (black, alpha 150) toward the lower-right; sea pieces carry a baked foam ring. Not wired yet: map anchors v8_landmark_s3_<type> are expected to resolve to v8p_lm_s3_<type>.',
    sprites: landmarks.map((s, k) => ({
      id: `v8p_lm_s3_${s.type}`, x: placed[k].x, y: placed[k].y, w: s.img.width, h: s.img.height, anchorX: 0, anchorY: 0,
      layer: 'L0_Terrain', pixelScale: 1, silhouette: false, tags: ['landmark', 'decorative', 'classic_s3', s.type],
      rawSource: s.rawSource, colors: colours(s.img),
    })),
  };
  const dir = join(REPO_ROOT, 'assets/sprites/classic_s3-landmarks');
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'landmarks.png'), sheet);
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(manifest.sprites.map((s) => `${s.id} ${s.w}x${s.h} ${s.colors}c`).join('\n'));
}
