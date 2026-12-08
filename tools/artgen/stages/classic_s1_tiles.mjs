// Classic Stage 1 (task k1) coded tile primitives: sand ripple variants, tarmac, concrete, corner-mask geometry.
// Tiles are 16 x 16 arrays of palette codes (classic_s1_palette.mjs). Wang corner bits: NW=1 NE=2 SW=4 SE=8.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { C, RGB } from './classic_s1_palette.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const T = 16;
export const NW = 1, NE = 2, SW = 4, SE = 8;
const BIT = [[NW, NE], [SW, SE]]; // [qy][qx]

export const tile = (fill = C.S1) => new Uint8Array(T * T).fill(fill);
export const at = (x, y) => (((y % T) + T) % T) * T + (((x % T) + T) % T);

/** Small deterministic hash -> [0, 1). */
export function hash01(a, b, salt = 0) {
  let h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(salt | 0, 144269504)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ── Sand: calm mass, sparse wind-ripple hatch (light from the top-left: crest lit above, trough below) ─────────────
// Each ripple is [x, y, len, wobble]: an S0 trough run with a shorter S2 crest one row above. Runs wrap (seamless).
const RIPPLES = [
  [[1, 3, 4, 0], [9, 8, 5, 1], [4, 13, 3, 0]],
  [[6, 2, 5, 1], [0, 9, 3, 0], [11, 12, 4, 0]],
  [[12, 5, 3, 0], [3, 10, 4, 1]],
  [[2, 1, 3, 0], [8, 6, 4, 0], [13, 11, 3, 1], [5, 14, 2, 0]],
];
export const SAND_VARIANTS = RIPPLES.length;
export function sand(variant = 0) {
  const t = tile(C.S1);
  for (const [x0, y0, len, wob] of RIPPLES[variant % RIPPLES.length]) {
    for (let i = 0; i < len; i++) {
      const y = y0 + (wob && i >= len - 2 ? 1 : 0);
      t[at(x0 + i, y)] = C.S0;
      if (i > 0 && i < len - 1) t[at(x0 + i, y - 1)] = C.S2;
    }
  }
  return t;
}

// ── Hard surfaces (exact geometry) ─────────────────────────────────────────────────────────────────────────────────
/** Weathered tarmac: T2 base, a few T1 patches and T0 hairline cracks, T3 dusting. */
export function tarmac(variant = 0) {
  const t = tile(C.T2);
  const spots = [
    [[3, 4, C.T1], [4, 4, C.T1], [4, 5, C.T1], [11, 10, C.T3], [12, 10, C.T3], [9, 13, C.T0], [10, 14, C.T0]],
    [[12, 2, C.T1], [13, 2, C.T1], [2, 9, C.T3], [3, 9, C.T3], [6, 12, C.T0], [7, 12, C.T0], [7, 13, C.T0]],
    [[7, 6, C.T1], [8, 6, C.T1], [7, 7, C.T1], [1, 1, C.T3], [14, 13, C.T3]],
  ][variant % 3];
  for (const [x, y, c] of spots) t[at(x, y)] = c;
  return t;
}

/** Concrete slab 32 px panels: joint K0 on the tile's west/north edge when `jw`/`jn`; a few stains. */
export function concrete(variant = 0, jw = true, jn = true) {
  const t = tile(C.K1);
  for (let i = 0; i < T; i++) { if (jn) t[at(i, 0)] = C.K0; if (jw) t[at(0, i)] = C.K0; }
  const stains = [[], [[5, 9], [6, 9], [6, 10]], [[10, 11], [11, 11], [3, 5]], [[12, 4], [12, 5]]][variant % 4];
  for (const [x, y] of stains) t[at(x, y)] = C.K0;
  return t;
}

// ── Rendering helpers ───────────────────────────────────────────────────────────────────────────────────────────────
export function codesToImage(codes, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const c = codes[i];
    if (!c) continue;
    data.set(RGB[c], i * 4);
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}
export const tileImage = (t) => codesToImage(t, T, T);

/** Blit a tile (codes) into a code canvas. */
export function blit(canvas, cw, ch, t, ox, oy) {
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const X = ox + x, Y = oy + y;
    if (X < 0 || Y < 0 || X >= cw || Y >= ch || !t[y * T + x]) continue;
    canvas[Y * cw + X] = t[y * T + x];
  }
}

/** Upper material at tile pixel (x, y) for a corner mask: quadrant rule with rounded corners (radius r). */
export function quadUpper(mask, x, y, r = 3) {
  const qx = x < 8 ? 0 : 1;
  const qy = y < 8 ? 0 : 1;
  const up = (mask & BIT[qy][qx]) !== 0;
  if (x < 0 || y < 0 || x >= T || y >= T) return up;
  const dx = qx ? x + 0.5 - 8 : 8 - (x + 0.5);
  const dy = qy ? y + 0.5 - 8 : 8 - (y + 0.5);
  if (dx >= r || dy >= r) return up;
  const hUp = (mask & BIT[qy][1 - qx]) !== 0;
  const vUp = (mask & BIT[1 - qy][qx]) !== 0;
  const dUp = (mask & BIT[1 - qy][1 - qx]) !== 0;
  const outside = Math.hypot(r - dx, r - dy) > r;
  if (up && !hUp && !vUp && outside) return false;
  if (!up && hUp && vUp && dUp && outside) return true;
  return up;
}
