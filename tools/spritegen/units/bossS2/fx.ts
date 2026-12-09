// Boss-only code-painted frames for `boss_s2_dreadnought` (v0.8 k2): the wash around the fortress (a heavy bow wave
// piled against the blunt bow and the pontoon bows, side wash, twin-screw and outrigger wakes; 8 looping frames),
// uptake smoke, soot, fire, glows, lamps, sparks, splashes, oil slicks and floating debris. The smoke, fire, spark,
// splash, oil, debris, lamp and glow painters are the C3 boss ones (tools/spritegen/units/bossC3/fx.ts) re-exported
// under this pack's ids; the wash is drawn here for the wide hull. Integer hash only (deterministic).

import { fxFrames as c3FxFrames } from '../bossC3/fx.ts';
import type { Frame } from '../../render.ts';
import { PFX, alphaAt, blank, hash, setPx } from './lib.ts';

export const WASH = { w: 250, h: 330, ax: 125, ay: 76, frames: 8, shiftPx: 2, period: 16 } as const;
/** Hull water shadow offset (screen px); the wash is one step darker inside it. Same as the runtime shadow part. */
export const HULL_SHADOW = [9, 11] as const;

/** Foam steps: 0 faint .. 4 white crest (ship_foam: blue-white, reads on the saturated and the dark woven sea). */
const FOAM: readonly (readonly [string, number])[] = [
  ['ship_foam', 0], ['ship_foam', 1], ['ship_foam', 2], ['ship_foam', 3], ['ship_foam', 4],
];

function dash(X: number, Y: number, k: number, len: number, seed: number, colW = 2): boolean {
  const c = Math.floor(X / colW);
  const off = Math.floor(hash(c, seed, 3) * WASH.period);
  const y = Y - k * WASH.shiftPx + off;
  return ((y % WASH.period) + WASH.period) % WASH.period < len;
}

/** Screw wakes [x, start y, half-width at the screws, spread per px, length]: twin screws and the two pontoons. */
const WAKES: readonly (readonly [number, number, number, number, number])[] = [
  [-16, 48, 6, 0.1, 160], [16, 48, 6, 0.1, 160], [-92, 33, 2.5, 0.05, 70], [92, 33, 2.5, 0.05, 70],
];

/**
 * Wash frame `k` painted around the rendered hull `hull` (whose anchor is the boss origin). The hull silhouette is
 * not drawn: the wash sits under the hull, so only the water around it shows.
 */
export function washFrames(hull: Frame, hax: number, hay: number): Frame[] {
  const { w, h, ax, ay } = WASH;
  const ox = ax - hax, oy = ay - hay;
  const inHull = (x: number, y: number) => alphaAt(hull, x - ox, y - oy);
  // distance to the hull (chamfer 3-4, /3) plus the position of the nearest hull pixel
  const INF = 1e9;
  const dist = new Float32Array(w * h).fill(INF);
  const nxy = new Int32Array(w * h).fill(-1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inHull(x, y)) { dist[y * w + x] = 0; nxy[y * w + x] = y * w + x; }
  const relax = (i: number, j: number, c: number) => { if (dist[j]! + c < dist[i]!) { dist[i] = dist[j]! + c; nxy[i] = nxy[j]!; } };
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
  // top (bow) of every hull column, for the bow-wave weight of the nearest hull pixel
  const colTop = new Int32Array(w).fill(INF);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (inHull(x, y)) { colTop[x] = y; break; }

  const frames: Frame[] = [];
  for (let k = 0; k < WASH.frames; k++) {
    const f = blank(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (inHull(x, y)) continue;
      const X = x - ax, Y = y - ay, d = dist[y * w + x]! / 3;
      const n = nxy[y * w + x]!;
      const nx = n % w, ny = Math.floor(n / w);
      let lv = -1;
      // 1. hull-hugging wash; heavy where the nearest hull pixel is a bow (top of its column) and the water is north of it
      const bowK = n < 0 ? 0 : Math.max(0, Math.min(1, (colTop[nx]! + 14 - ny) / 14)) * (y <= ny + 1 ? 1 : 0.5);
      // along the flanks only a thin broken crest line hugs the plating; the bow piles up a wide foam cushion
      const rim = 1.2 + bowK * 4.4;
      if (d < rim) lv = d < 1.2 ? (dash(X, Y, k, bowK > 0.2 ? 12 : 8, 1, 1) ? (bowK > 0.2 ? 4 : 3) : 2) : dash(X, Y, k, 9, 2) ? 3 : 1;
      else if (bowK > 0.15 && d < rim + 3) { if (dash(X, Y, k, 4 + Math.round(bowK * 8), 4)) lv = bowK > 0.4 ? 3 : 2; }
      else if (bowK <= 0.15 && d < 3.5 && dash(X, Y, k, 3, 4)) lv = 1;
      // 2. bow-wave arms peeling off the bow shoulders and the pontoon bows, running aft and outward
      for (const [bx, by, slope, len] of [[40, -54, 0.62, 64], [92, -48, 0.5, 70]] as const) {
        const ax2 = bx + (Y - by) * slope;
        const ad = Math.abs(Math.abs(X) - ax2);
        if (Y > by + 3 && Y < by + len && ad < 2.2 && d > 2) {
          const fade = (Y - by) / len;
          if (dash(X, Y, k, fade < 0.3 ? 12 : fade < 0.65 ? 9 : 6, 7)) lv = Math.max(lv, fade < 0.3 ? (ad < 1 ? 4 : 3) : fade < 0.65 ? 2 : 1);
        }
      }
      // 3. screw wakes: churning white at the screws, widening and dying out aft
      for (const [wx, wy, hw0, spread, len] of WAKES) {
        const u = Y - wy;
        if (u < -3 || u > len) continue;
        const t = Math.max(0, u) / len;
        const rag = (hash(Math.floor(Y / 5), Math.round(wx), 11) - 0.5) * 4;
        const hw = hw0 + Math.max(0, u) * spread + rag * Math.min(1, u / 20);
        const e = Math.abs(X - wx) / hw;
        if (e > 1) continue;
        const ln = Math.round(9 - t * 7 - e * 4);
        const broken = t > 0.12 && hash(Math.floor((X - wx) / 3), Math.floor((Y - k * WASH.shiftPx) / 7), 12) < t * 0.75;
        // churning white water right under the stern, then the wake breaks up and fades aft
        if (t < 0.1 && e < 0.75) { lv = Math.max(lv, dash(X, Y, k, 10, 14, 1) ? 4 : 3); continue; }
        if (ln > 0 && !broken && dash(X, Y, k, ln, 8)) lv = Math.max(lv, t < 0.07 ? (e < 0.55 ? 4 : 3) : t < 0.25 ? (e < 0.4 ? 3 : 2) : t < 0.55 ? (e < 0.5 ? 2 : 1) : 1);
        else if (t < 0.1 && e < 0.8) lv = Math.max(lv, 2);
      }
      // one step darker inside the hull's water shadow; the faintest step is dropped (it would sit darker than the
      // bright legacy sea and read as dirt)
      if (inHull(x - HULL_SHADOW[0], y - HULL_SHADOW[1])) lv -= 1;
      if (lv < 1) continue;
      const [rn, t] = FOAM[lv]!;
      setPx(f, x, y, rn, t);
    }
    frames.push(f);
  }
  return frames;
}

/** Uptake / damage smoke, fire, sparks, splashes, oil, debris, lamps and glows: [id, frame, anchorX, anchorY]. */
export function fxFrames(): [string, Frame, number, number][] {
  return c3FxFrames().map(([id, f, x, y]) => [id.replace('v8b_c3_', ''), f, x, y]);
}

/** Bright reactor glow and the lamp-off frame are all shared; `PFX` is prepended by the builder. */
export const FX_PREFIX = PFX;
export { blank };
