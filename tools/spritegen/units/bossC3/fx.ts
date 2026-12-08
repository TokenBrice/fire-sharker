// Boss-only code-painted frames for `boss_c3_battleship` (v0.8 b3): the wash around the hull (bow wave, side wash,
// Kelvin arms, churning stern wake; 8 looping frames), funnel smoke, soot, fire, glows, lamps, sparks, splashes,
// oil slicks and floating debris. Integer hash only (deterministic); colours from assets/palettes/units.json ramps.

import { RAMPS, type Frame } from '../../render.ts';
import { alphaAt, blank, hash, setPx } from './lib.ts';

const ramp = (name: string) => RAMPS[name]!;

// ── Wash ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export const WASH = { w: 210, h: 450, ax: 105, ay: 156, frames: 8, shiftPx: 2, period: 16 } as const;
/** Hull water shadow offset (screen px); the wash is one step darker inside it. Same as the runtime shadow part. */
export const HULL_SHADOW = [10, 12] as const;

/** Foam steps: 0 faint teal .. 4 white crest. */
const FOAM: readonly (readonly [string, number])[] = [
  ['livery_teal', 1], ['livery_teal', 2], ['livery_teal', 3], ['livery_teal', 4], ['livery_ivory', 4],
];

/** Per-column dash (woven like the sea): true when (X, Y) lies on a dash of `len` px in a `period` px cycle. */
function dash(X: number, Y: number, k: number, len: number, seed: number, colW = 2): boolean {
  const col = Math.floor(X / colW);
  const off = Math.floor(hash(col, seed, 3) * WASH.period);
  const y = Y - k * WASH.shiftPx + off;
  return ((y % WASH.period) + WASH.period) % WASH.period < len;
}

/**
 * Wash frame `k` painted around the rendered hull `hull` (whose anchor is the boss origin). The hull silhouette is
 * not drawn: the wash sprite sits under the hull, so only the water around it shows.
 */
export function washFrames(hull: Frame, hax: number, hay: number): Frame[] {
  const { w, h, ax, ay } = WASH;
  const ox = ax - hax, oy = ay - hay;
  const inHull = (x: number, y: number) => alphaAt(hull, x - ox, y - oy);
  // distance to the hull (chamfer 3-4, /3) plus the screen y of the nearest hull pixel
  const INF = 1e9;
  const dist = new Float32Array(w * h).fill(INF);
  const ny = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inHull(x, y)) { dist[y * w + x] = 0; ny[y * w + x] = y - ay; }
  const relax = (i: number, j: number, c: number) => { if (dist[j]! + c < dist[i]!) { dist[i] = dist[j]! + c; ny[i] = ny[j]!; } };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x > 0) relax(i, i - 1, 3);
    if (y > 0) { relax(i, i - w, 3); if (x > 0) relax(i, i - w - 1, 4); if (x < w - 1) relax(i, i - w + 1, 4); }
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (x < w - 1) relax(i, i + 1, 3);
    if (y < h - 1) { relax(i, i + w, 3); if (x < w - 1) relax(i, i + w + 1, 4); if (x > 0) relax(i, i + w - 1, 4); }
  }
  // hull extents along y
  let bowY = INF, sternY = -INF;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inHull(x, y)) { bowY = Math.min(bowY, y - ay); sternY = Math.max(sternY, y - ay); }

  const frames: Frame[] = [];
  for (let k = 0; k < WASH.frames; k++) {
    const f = blank(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (inHull(x, y)) continue;
      const X = x - ax, Y = y - ay, d = dist[y * w + x]! / 3, nY = ny[y * w + x]!;
      let lv = -1;
      // 1. hull-hugging wash: a foam line right on the hull edge, broken streaks outside it, heavier toward the bow
      const bowK = Math.max(0, Math.min(1, (bowY + 46 - nY) / 46)); // 1 at the bow .. 0 from 46 px aft of it
      const rim = 1.5 + bowK * 3.2;
      if (d < rim) lv = d < 1.2 ? (dash(X, Y, k, 12, 1, 1) ? 4 : 3) : dash(X, Y, k, 9, 2) ? 3 : 1;
      else if (d < rim + 2.6) { if (dash(X, Y, k, 5 + Math.round(bowK * 7), 4)) lv = bowK > 0.4 ? 3 : 2; }
      else if (d < rim + 6.5 && dash(X, Y, k, 4, 5, 3) && hash(Math.floor(X / 3), Math.floor((Y - k * WASH.shiftPx) / 16), 6) < 0.5) lv = 0;
      // 2. bow-wave Kelvin arms peeling off the bow and running aft, outside the hull, fading aft
      const armX = 10 + (Y - bowY) * 0.55;
      const ad = Math.abs(Math.abs(X) - armX);
      if (Y > bowY + 4 && Y < 80 && ad < 2.4 && d > 2) {
        const fade = (Y - bowY) / (80 - bowY);
        if (dash(X, Y, k, fade < 0.3 ? 12 : fade < 0.65 ? 9 : 6, 7)) lv = Math.max(lv, fade < 0.3 ? (ad < 1 ? 4 : 3) : fade < 0.65 ? (ad < 1 ? 3 : 2) : 1);
      }
      // 3. stern: a churning propeller wake, narrow at the screws and widening aft, bright only near the stern
      if (Y > sternY - 6) {
        const u = Math.max(0, Y - sternY);
        const t = u / 170; // 0 at the stern .. 1 where it dies out
        const rag = (hash(Math.floor(Y / 5), 0, 11) - 0.5) * 5;
        const hw = 13 + u * 0.17 + rag;
        if (Math.abs(X) < hw && t < 1) {
          const edge = Math.abs(X) / hw;
          const len = Math.round(11 - t * 8 - edge * 4);
          if (len > 0 && dash(X, Y, k, len, 8)) lv = Math.max(lv, t < 0.1 ? (edge < 0.55 ? 4 : 3) : t < 0.3 ? (edge < 0.4 ? 3 : 2) : t < 0.6 ? (edge < 0.5 ? 2 : 1) : 0);
          else if (t < 0.16 && edge < 0.85) lv = Math.max(lv, 1);
          else if (t < 0.45 && edge < 0.6 && dash(X, Y, k, 5, 9, 1)) lv = Math.max(lv, 0);
        }
        // faint quarter arms from the stern quarters
        const qx = 30 + u * 0.42;
        if (Math.abs(Math.abs(X) - qx) < 1.3 && t < 0.8 && dash(X, Y, k, t < 0.3 ? 8 : 5, 10)) lv = Math.max(lv, t < 0.3 ? 2 : 1);
      }
      if (lv < 0) continue;
      // one step darker inside the hull's water shadow
      if (inHull(x - HULL_SHADOW[0], y - HULL_SHADOW[1])) lv -= 1;
      if (lv < 0) continue;
      const [rn, t] = FOAM[lv]!;
      setPx(f, x, y, rn, t);
    }
    frames.push(f);
  }
  return frames;
}

// ── Smoke, soot, fire, glows, lamps, sparks ─────────────────────────────────────────────────────────────────────────

/** Soft blob with a lit upper-left rim and a dark lower-right crescent. */
function puff(f: Frame, cx: number, cy: number, r: number, name: string, base: number, holeK = 0): void {
  const n = ramp(name).length;
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
    const d = Math.hypot(x - cx, y - cy);
    if (d > r) continue;
    if (holeK && hash(x, y, holeK) < 0.22 && d > r * 0.55) continue;
    const lit = (cx - x) + (cy - y) > r * 0.55;
    const shade = (x - cx) + (y - cy) > r * 0.6;
    setPx(f, x, y, name, Math.max(0, Math.min(n - 1, base + (lit ? 1 : shade ? -1 : 0))));
  }
}

function smokeFrame(k: number, name: string, base: number, size = 20): Frame {
  const f = blank(size, size);
  const c = size / 2;
  const r = 2.6 + k * 1.25;
  if (k < 4) puff(f, c, c, r, name, base, k >= 2 ? 31 + k : 0);
  else {
    puff(f, c - 3, c - 2, r * 0.55, name, base - 1, 40 + k);
    puff(f, c + 2.5, c + 1.5, r * 0.5, name, base - 1, 50 + k);
    if (k === 4) puff(f, c + 1, c - 4, r * 0.35, name, base - 1);
  }
  return f;
}

function fireFrame(k: number, big: boolean): Frame {
  const W = big ? 16 : 12, H = big ? 22 : 16;
  const f = blank(W, H);
  const sway = [0, 1, 0, -1][k]!;
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const half = Math.max(0, Math.round(((big ? 1.6 : 1.2) + (big ? 5.6 : 4.2) * Math.sin(t * Math.PI * 0.85)) * (0.85 + 0.15 * ((k + y) % 2))));
    const cx = W / 2 + Math.round(sway * (1 - t));
    for (let x = cx - half; x <= cx + half; x++) {
      const e = Math.abs(x - cx) / Math.max(1, half);
      if (y < 3 && hash(x, y, k + 3) < 0.4) continue;
      if (e > 0.72) setPx(f, x, y, 'livery_red', t > 0.6 ? 1 : 2);
      else if (e > 0.36 || t < 0.25) setPx(f, x, y, 'core_amber', 3);
      else setPx(f, x, y, 'marking_yellow', t > 0.55 ? 2 : 1);
    }
  }
  return f;
}

function sparkFrame(k: number): Frame {
  const f = blank(11, 11);
  const pts: [number, number][] = k === 0 ? [[5, 5], [4, 5], [6, 5], [5, 4], [5, 6]] : k === 1 ? [[3, 3], [7, 7], [7, 3], [3, 7], [5, 5]] : [[1, 2], [9, 3], [2, 9], [8, 8]];
  for (const [x, y] of pts) setPx(f, x, y, 'marking_yellow', k === 2 ? 1 : 2);
  return f;
}

function lampFrame(name: string, on: boolean): Frame {
  const f = blank(3, 3);
  const n = ramp(name).length;
  for (const [x, y] of [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]] as const) setPx(f, x, y, name, on ? (x === 1 && y === 1 ? n - 1 : n - 2) : 1);
  return f;
}

/** Radial glow disc for additive blending (steps of one ramp, brightest in the centre). */
function glowFrame(name: string, r: number): Frame {
  const s = r * 2 + 1;
  const f = blank(s, s);
  const n = ramp(name).length;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const d = Math.hypot(x - r, y - r) / r;
    if (d > 1) continue;
    setPx(f, x, y, name, d < 0.3 ? n - 1 : d < 0.62 ? n - 2 : 1);
  }
  return f;
}

/** Water splash / spout ring: k 0..3 (rising column, crown, collapsing ring, foam). */
function splashFrame(k: number): Frame {
  const f = blank(16, 16);
  const c = 8;
  if (k === 0) { puff(f, c, c, 2.6, 'livery_ivory', 3); }
  else if (k === 1) { puff(f, c, c, 4.2, 'livery_ivory', 3, 61); puff(f, c - 1, c - 1, 1.8, 'livery_ivory', 4); }
  else {
    const r = k === 2 ? 5.5 : 6.8;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - c, y - c);
      if (Math.abs(d - r) < 0.9 && hash(x, y, 70 + k) < (k === 2 ? 0.85 : 0.5)) setPx(f, x, y, k === 2 ? 'livery_ivory' : 'livery_teal', k === 2 ? 3 : 3);
    }
  }
  return f;
}

/**
 * Oil slick: a flat film stretched along the flow (drawn translucent).
 * f5: on the Stage 3 tropical sea the old solid teal / red-brown rims read as a ghost-hull outline; the film is now a
 * dark body with a ragged, broken edge (no outline) and a few thin teal sheen streaks drawn along the flow.
 */
function oilFrame(v: number): Frame {
  const W = [18, 26, 34][v]!, H = [30, 42, 56][v]!;
  const f = blank(W, H);
  const cx = W / 2, cy = H / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = Math.atan2(y - cy, x - cx);
    const rr = 1 + 0.16 * Math.sin(a * 3 + v) + 0.1 * Math.sin(a * 5 + v * 2) + 0.06 * Math.sin(a * 9 + v);
    const d = Math.hypot((x - cx) / (W / 2 - 1), (y - cy) / (H / 2 - 1)) / rr;
    if (d > 1) continue;
    if (d > 0.82 && hash(x >> 1, y >> 1, 90 + v) < 0.45) continue; // ragged, broken edge
    const streak = Math.abs(((x - cx) * 0.35 + y + v * 5) % 9) < 1 && d < 0.85 && hash(x, y >> 2, 91 + v) < 0.7;
    if (streak) setPx(f, x, y, 'livery_teal', d < 0.5 ? 2 : 1);
    else setPx(f, x, y, 'dark_metal', d < 0.6 ? 0 : 1);
  }
  return f;
}

/** Floating debris: planks, a crate, a life raft (v 0..3). */
function debrisFrame(v: number): Frame {
  const f = blank(9, 9);
  const P: Record<number, [number, number, string, number][]> = {
    0: [[1, 4, 'ship_deck_warm', 3], [2, 4, 'ship_deck_warm', 3], [3, 4, 'ship_deck_warm', 2], [4, 3, 'ship_deck_warm', 3], [5, 3, 'ship_deck_warm', 2], [6, 3, 'ship_deck_warm', 1], [3, 5, 'dark_metal', 0], [5, 4, 'dark_metal', 0]],
    1: [[3, 3, 'ship_deck_warm', 4], [4, 3, 'ship_deck_warm', 3], [5, 3, 'ship_deck_warm', 3], [3, 4, 'ship_deck_warm', 3], [4, 4, 'ship_deck_warm', 2], [5, 4, 'ship_deck_warm', 2], [3, 5, 'ship_deck_warm', 2], [4, 5, 'ship_deck_warm', 1], [5, 5, 'ship_deck_warm', 1], [6, 5, 'dark_metal', 0], [6, 4, 'dark_metal', 0]],
    2: [[2, 2, 'crane_oxide', 3], [3, 3, 'crane_oxide', 2], [4, 4, 'crane_oxide', 2], [5, 5, 'crane_oxide', 1], [6, 6, 'dark_metal', 0], [3, 2, 'crane_oxide', 3]],
    3: [[3, 2, 'livery_orange', 3], [4, 2, 'livery_orange', 3], [5, 2, 'livery_orange', 2], [2, 3, 'livery_orange', 3], [6, 3, 'livery_orange', 2], [2, 4, 'livery_orange', 2], [6, 4, 'livery_orange', 1], [3, 5, 'livery_orange', 2], [4, 5, 'livery_orange', 1], [5, 5, 'livery_orange', 1], [4, 3, 'dark_metal', 0], [4, 4, 'dark_metal', 0], [5, 3, 'dark_metal', 1], [3, 4, 'dark_metal', 1]],
  };
  for (const [x, y, r, t] of P[v]!) setPx(f, x, y, r, t);
  return f;
}

/** [id, frame, anchorX, anchorY]. */
export function fxFrames(): [string, Frame, number, number][] {
  const out: [string, Frame, number, number][] = [];
  for (let k = 0; k < 6; k++) out.push([`v8b_c3_smoke_${k}`, smokeFrame(k, 'crane_gunmetal', k < 2 ? 3 : 2), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`v8b_c3_soot_${k}`, smokeFrame(k, 'dark_metal', 2), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`v8b_c3_bigsmoke_${k}`, smokeFrame(k + 1, 'crane_gunmetal', k < 3 ? 3 : 2, 26), 13, 13]);
  for (let k = 0; k < 6; k++) out.push([`v8b_c3_bigsoot_${k}`, smokeFrame(k + 1, 'dark_metal', 2, 26), 13, 13]);
  for (let k = 0; k < 4; k++) out.push([`v8b_c3_fire_${k}`, fireFrame(k, false), 6, 14]);
  for (let k = 0; k < 4; k++) out.push([`v8b_c3_bigfire_${k}`, fireFrame(k, true), 8, 19]);
  for (let k = 0; k < 3; k++) out.push([`v8b_c3_spark_${k}`, sparkFrame(k), 5, 5]);
  for (let k = 0; k < 4; k++) out.push([`v8b_c3_splash_${k}`, splashFrame(k), 8, 8]);
  for (let v = 0; v < 3; v++) { const o = oilFrame(v); out.push([`v8b_c3_oil_${v}`, o, o.w >> 1, o.h >> 1]); }
  for (let v = 0; v < 4; v++) out.push([`v8b_c3_debris_${v}`, debrisFrame(v), 4, 4]);
  out.push(['v8b_c3_lamp_red_on', lampFrame('livery_red', true), 1, 1]);
  out.push(['v8b_c3_lamp_off', lampFrame('livery_red', false), 1, 1]);
  out.push(['v8b_c3_lamp_white_on', lampFrame('livery_ivory', true), 1, 1]);
  out.push(['v8b_c3_lamp_green_on', lampFrame('pickup_emerald', true), 1, 1]);
  out.push(['v8b_c3_glow_red', glowFrame('livery_red', 6), 6, 6]);
  out.push(['v8b_c3_glow_amber', glowFrame('core_amber', 10), 10, 10]);
  out.push(['v8b_c3_glow_lamp', glowFrame('livery_ivory', 5), 5, 5]);
  out.push(['v8b_c3_glow_core', glowFrame('core_amber', 13), 13, 13]);
  return out;
}
