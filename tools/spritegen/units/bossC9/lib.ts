// Shared helpers for the Classic Stage 9 boss `boss_c9_hovercraft_trio` (v0.8 b9, Track L): three arctic assault
// hovercraft gliding north over the glacier. Model space = logical px: x right, y down (screen south), z up.
// Generic oblique-slab, decal and pixel helpers come from the Stage 3 boss kit (read-only reuse).

import type { MatOpts, Mesh, P2 } from '../../mesh.ts';
import { O, slab } from '../bossC3/lib.ts';

export {
  O, alphaAt, at, blank, cleanOrphans, clearPx, hash, inPoly, inflate, line, loft, rampAt, sbox, setHex, setPx, slab, yo,
} from '../bossC3/lib.ts';

// ── Materials (ramp names in assets/palettes/units.json) ──────────────────────────────────────────────────────────
export const HULL = { mat: 'navy_hull' } as const; // dark navy armour (the big mass)
export const HULL_LT = { mat: 'navy_hull', bias: 1 } as const;
export const HULL_DK = { mat: 'navy_hull', bias: -1 } as const;
export const RUB = { mat: 'dark_metal' } as const; // rubber skirt, ducts, recesses
export const RUB_LT = { mat: 'dark_metal', bias: 1 } as const;
export const RIM = { mat: 'naval_steel', bias: 1 } as const; // bright bumper rim, shroud lips
export const RIM_HI = { mat: 'naval_steel', bias: 2 } as const;
export const STL = { mat: 'naval_steel' } as const;
export const STL_DK = { mat: 'naval_steel', bias: -1 } as const;
export const GL = { mat: 'glass', bias: 1 } as const;
export const YEL = { mat: 'marking_yellow' } as const;
export const AMB = { mat: 'core_amber' } as const;

/** Craft signal colours: command red, port escort amber, starboard escort green. */
export type Signal = 'red' | 'amber' | 'green';
export const SIGNAL_RAMP: Readonly<Record<Signal, string>> = { red: 'livery_red', amber: 'scout_amber', green: 'pickup_emerald' };
export const sig = (s: Signal, bias = 0): MatOpts => ({ mat: SIGNAL_RAMP[s], bias });

// ── Shapes ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Superellipse outline ("rounded oval"), clockwise on screen, `n` = squareness (2 = ellipse). */
export function se(cx: number, cy: number, rx: number, ry: number, n = 2.7, segs = 56): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2 - Math.PI / 2;
    const c = Math.cos(a), s = Math.sin(a);
    out.push([cx + Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * rx, cy + Math.sign(s) * Math.pow(Math.abs(s), 2 / n) * ry]);
  }
  return out;
}

/** Normalised superellipse radius (< 1 inside). */
export const seR = (x: number, y: number, rx: number, ry: number, n = 2.7): number =>
  Math.pow(Math.pow(Math.abs(x) / rx, n) + Math.pow(Math.abs(y) / ry, n), 1 / n);

/** Annulus whose ROOF lands on the screen circle (cx, cy), built from `n` wedge slabs (a fan shroud, a collar). */
export function ring(cx: number, cy: number, r0: number, r1: number, z0: number, z1: number, m: MatOpts, n = 20, inner?: MatOpts): Mesh {
  const out: Mesh = [];
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
    const poly: P2[] = [
      [cx + Math.cos(a0) * r1, cy + Math.sin(a0) * r1], [cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1],
      [cx + Math.cos(a1) * r0, cy + Math.sin(a1) * r0], [cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0],
    ];
    out.push(...slab(poly, z0, z1, m, inner ? { side: inner } : {}));
  }
  return out;
}

/** Thin strip slab between two screen points (struts, rails, signal stripes). */
export function strip(x0: number, y0: number, x1: number, y1: number, hw: number, z0: number, z1: number, m: MatOpts): Mesh {
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1;
  const nx = (-dy / l) * hw, ny = (dx / l) * hw;
  return slab([[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]], z0, z1, m);
}

/** Model-space outline at height z for a screen outline (oblique: a roof at z keeps its screen position). */
export const lift = (poly: readonly P2[], z: number): P2[] => poly.map(([x, y]) => [x, y + z * O] as P2);
