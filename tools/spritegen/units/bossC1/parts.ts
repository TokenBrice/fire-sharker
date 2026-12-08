// Shared helpers for the Classic Stage 1 mini-boss (`enemy_classic_heavy_tank`, v0.8 roll-out task b1), Track L.
// Model space as in mesh.ts (logical px, x right, y down = toward the player, z up). Rendered with an oblique lift
// (`O` screen px per model px of height), so roofs are placed by their SCREEN position (`slab`, `at`) and south walls
// show under them; the sim centre (bullet origin, hitbox centre) is the model origin.

import { ngon, prism, rect, type MatOpts, type Mesh, type P2, type V3 } from '../../mesh.ts';
import type { Decal } from '../../render.ts';

/** Oblique lift: screen px per model px of height (same as the Stage 2 boss). */
export const O = 0.4;
export const yo = (sy: number, z: number): number => sy + z * O;
/** Model-space anchor for a screen point at height z. */
export const at = (sx: number, sy: number, z: number): V3 => [sx, yo(sy, z), z];

export const M = (mat: string, bias = 0): MatOpts => ({ mat, bias });

export interface SlabOpts { readonly ts?: number | P2; readonly shift?: P2; readonly side?: MatOpts }

/** Extrude a polygon whose ROOF lands on the given screen coordinates at height z1. */
export function slab(poly: readonly P2[], z0: number, z1: number, m: MatOpts, o: SlabOpts = {}): Mesh {
  return prism(poly.map(([x, y]) => [x, yo(y, z1)] as P2), z0, z1, {
    ...m,
    ...(o.ts !== undefined ? { topScale: o.ts } : {}),
    ...(o.shift ? { topShift: o.shift } : {}),
    ...(o.side ? { sideMat: o.side } : {}),
  });
}
export const sbox = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, m: MatOpts, o: SlabOpts = {}): Mesh =>
  slab(rect(x0, y0, x1, y1), z0, z1, m, o);
export const disc = (cx: number, cy: number, r: number, z0: number, z1: number, m: MatOpts, o: SlabOpts = {}, n = 20): Mesh =>
  slab(ngon(cx, cy, r, r, n, Math.PI / n), z0, z1, m, o);

/** Diagonal hazard stripes (yellow / near-black) over a screen rectangle at roof height z. */
export function hazard(x0: number, y0: number, w: number, h: number, z: number, period = 4, phase = 0): Decal {
  const px: [number, number, string, number][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (((x + y + phase) % period) + period) % period;
    px.push(k < period / 2 ? [x, y, 'marking_yellow', 1] : [x, y, 'dark_metal', 0]);
  }
  return { at: at(x0, y0, z + 0.01), px };
}

/** Engine grille: dark slots every other row inside a screen rect at roof height z. */
export function grille(x0: number, y0: number, w: number, h: number, z: number, lit: string, litTone: number): Decal {
  const px: [number, number, string, number][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
    if (edge) px.push([x, y, 'dark_metal', 1]);
    else px.push(y % 2 === 1 ? [x, y, 'dark_metal', 0] : [x, y, lit, litTone]);
  }
  return { at: at(x0, y0, z + 0.01), px };
}

/** Small deterministic integer hash in [0, 1). */
export function hash(x: number, y: number, k = 0): number {
  let h = (x * 374761393 + y * 668265263 + k * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
