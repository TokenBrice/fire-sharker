// Shared helpers for the Core Stage 6 final boss `boss_s6_otakebi` (v0.8 k6, Track L): materials, oblique-lift masses
// whose ROOFS land on given screen coordinates (so the sim sockets stay exact), chamfered "block" masses with big lit
// bevels, decal stamps and the generic 2D pixel helpers re-exported from the Stage 3 kit.
// Model space = logical px: x right, y down (screen south = toward the bow and the player), z up toward the camera.

import { ngon, prism, rect, type Mesh, type MatOpts, type P2, type V3 } from '../../mesh.ts';
import type { Decal } from '../../render.ts';

export { alphaAt, blank, cleanOrphans, clearPx, hash, inPoly, rampAt, setHex, setPx } from '../bossC3/lib.ts';

/** Oblique lift: screen px per model px of height. Seen from high above, but the citadel still shows its south walls. */
export const O = 0.34;
/** Model y for a point that must land on screen y `sy` at height `z`. */
export const yo = (sy: number, z: number): number => sy + z * O;
/** Model-space anchor for a screen point at height z (for decals). */
export const at = (sx: number, sy: number, z: number): V3 => [sx, yo(sy, z), z];

// Materials (ramp names in assets/palettes/units.json). Regal dark navy and black armour, brass and crimson trim.
export const NV = { mat: 'navy_hull' } as const; // dark navy plating
export const NV_LT = { mat: 'navy_hull', bias: 1 } as const;
export const NV_DK = { mat: 'navy_hull', bias: -1 } as const;
export const NV_XD = { mat: 'navy_hull', bias: -2 } as const; // the darkest broad decks
export const IR = { mat: 'citadel_iron' } as const; // near-black armour: citadel, nacelles, turrets (bright top step)
export const IR_LT = { mat: 'citadel_iron', bias: 1 } as const;
export const IR_DK = { mat: 'citadel_iron', bias: -1 } as const;
export const BR = { mat: 'brass_bronze' } as const; // brass trim, crowns, intake lips
export const BR_LT = { mat: 'brass_bronze', bias: 1 } as const;
export const BR_DK = { mat: 'brass_bronze', bias: -1 } as const;
export const RD = { mat: 'livery_red' } as const; // crimson bands
export const RD_LT = { mat: 'livery_red', bias: 1 } as const;
export const RD_DK = { mat: 'livery_red', bias: -1 } as const;
export const GL = { mat: 'glass' } as const;
export const GL_LT = { mat: 'glass', bias: 1 } as const;
export const AM = { mat: 'core_amber' } as const; // furnace heat (core seams, nozzle throats)
export const AM_LT = { mat: 'core_amber', bias: 1 } as const;

export type Mat = MatOpts;
export interface SlabOpts { readonly ts?: number | P2; readonly shift?: P2; readonly side?: Mat }

/** Extrude a polygon whose ROOF lands on the given screen coordinates at height z1. */
export function slab(poly: readonly P2[], z0: number, z1: number, m: Mat, o: SlabOpts = {}): Mesh {
  return prism(poly.map(([x, y]) => [x, yo(y, z1)] as P2), z0, z1, {
    ...m,
    ...(o.ts !== undefined ? { topScale: o.ts } : {}),
    ...(o.shift ? { topShift: o.shift } : {}),
    ...(o.side ? { sideMat: o.side } : {}),
  });
}
export const sbox = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, m: Mat, o: SlabOpts = {}): Mesh =>
  slab(rect(x0, y0, x1, y1), z0, z1, m, o);
/** Regular n-gon outline (screen). */
export const ring = (cx: number, cy: number, r: number, n = 16, ry = r): P2[] => ngon(cx, cy, r, ry, n, Math.PI / n);
export const disc = (cx: number, cy: number, r: number, z0: number, z1: number, m: Mat, o: SlabOpts = {}, n = 20): Mesh =>
  slab(ring(cx, cy, r, n), z0, z1, m, o);

/** Mirror a right-side outline (x >= 0, listed bow to stern) into a closed symmetric outline. */
export function mirrorOutline(right: readonly P2[]): P2[] {
  const left = [...right].reverse().filter(([x]) => x !== 0).map(([x, y]) => [-x, y] as P2);
  return [...right, ...left];
}
export const mirrorX = (poly: readonly P2[]): P2[] => [...poly].reverse().map(([x, y]) => [-x, y] as P2);

export function loft(bottom: readonly P2[], top: readonly P2[], z0: number, z1: number, m: Mat): Mesh {
  const out: Mesh = [];
  const n = bottom.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a: V3 = [bottom[i]![0], bottom[i]![1], z0], b: V3 = [bottom[j]![0], bottom[j]![1], z0];
    const c: V3 = [top[j]![0], top[j]![1], z1], d: V3 = [top[i]![0], top[i]![1], z1];
    out.push({ p: [a, b, c], mat: m.mat, bias: m.bias ?? 0 }, { p: [a, c, d], mat: m.mat, bias: m.bias ?? 0 });
  }
  return out;
}

/** Offset a convex-ish closed outline by `d` (positive = outward) along the averaged edge normals (y-down space). */
export function inflate(poly: readonly P2[], d: number): P2[] {
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i]!, b = poly[(i + 1) % poly.length]!; area += a[0] * b[1] - b[0] * a[1]; }
  const s = area > 0 ? 1 : -1;
  const norm = (v: P2): P2 => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
  return poly.map((p, i) => {
    const a = poly[(i + poly.length - 1) % poly.length]!, b = poly[(i + 1) % poly.length]!;
    const n1 = norm([(p[1] - a[1]) * s, -(p[0] - a[0]) * s]), n2 = norm([(b[1] - p[1]) * s, -(b[0] - p[0]) * s]);
    const n = norm([n1[0] + n2[0], n1[1] + n2[1]]);
    const k = d / Math.max(0.5, n[0] * n1[0] + n[1] * n1[1]);
    return [p[0] + n[0] * k, p[1] + n[1] * k] as P2;
  });
}

/**
 * A bold armoured mass: vertical walls (`wall`) from z0 up to z1 - bev, a 45-degree chamfer all round (`bevel`: bright
 * on the north and west, dark on the south and east under the key light), and a flat roof (`roof`). `poly` is the
 * screen outline of the wall top at height z1, so roofs stay on their sockets.
 */
export function block(poly: readonly P2[], z0: number, z1: number, wall: Mat, roof: Mat, bevel: Mat = wall, bev = 2.5): Mesh {
  const lift = z1 * O;
  const outer = poly.map(([x, y]) => [x, y + lift] as P2);
  const inner = inflate(poly, -bev).map(([x, y]) => [x, y + lift] as P2);
  return [
    ...prism(outer, z0, z1 - bev, wall),
    ...loft(outer, inner, z1 - bev, z1, bevel),
    ...prism(inner, z1 - 0.02, z1, roof),
  ];
}

// ── Unlifted components: authored in screen space at their roof height, optionally turned about a pivot on screen
//    (the jet-mode wing sweep), and only then lifted rigidly by their roof height (walls keep hanging south).

export interface Comp { readonly mesh: Mesh; readonly z: number }
/** `block` without the lift: roof outline `poly` in screen space at height z1. */
export function ublock(poly: readonly P2[], z0: number, z1: number, wall: Mat, roof: Mat, bevel: Mat = wall, bev = 2.5): Comp {
  const inner = inflate(poly, -bev);
  return {
    z: z1,
    mesh: [
      ...prism(poly, z0, z1 - bev, wall),
      ...loft(poly, inner, z1 - bev, z1, bevel),
      ...prism(inner, z1 - 0.02, z1, roof),
    ],
  };
}
/** `slab` without the lift. */
export function uslab(poly: readonly P2[], z0: number, z1: number, m: Mat, o: SlabOpts = {}): Comp {
  return {
    z: z1,
    mesh: prism(poly, z0, z1, {
      ...m,
      ...(o.ts !== undefined ? { topScale: o.ts } : {}),
      ...(o.shift ? { topShift: o.shift } : {}),
      ...(o.side ? { sideMat: o.side } : {}),
    }),
  };
}
/** Screen-space turn about (cx, cy) by `a` radians (clockwise on screen, y down). */
export interface Turn { readonly cx: number; readonly cy: number; readonly a: number; readonly dx?: number; readonly dy?: number }
export const turnPt = (t: Turn | null, x: number, y: number): P2 => {
  if (!t) return [x, y];
  const c = Math.cos(t.a), s = Math.sin(t.a);
  return [t.cx + (x - t.cx) * c - (y - t.cy) * s + (t.dx ?? 0), t.cy + (x - t.cx) * s + (y - t.cy) * c + (t.dy ?? 0)];
};
/** Turn every component (screen space) and lift each by its own roof height. */
export function place(comps: readonly Comp[], t: Turn | null = null): Mesh {
  const out: Mesh = [];
  const c = t ? Math.cos(t.a) : 1, s = t ? Math.sin(t.a) : 0;
  for (const k of comps) {
    const lift = k.z * O;
    for (const tri of k.mesh) {
      const p = tri.p.map((v) => {
        const [x, y] = t ? turnPt(t, v[0], v[1]) : [v[0], v[1]];
        return [x, y + lift, v[2]] as V3;
      }) as [V3, V3, V3];
      const n = tri.n && t ? (tri.n.map((v) => [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]] as V3) as [V3, V3, V3]) : tri.n;
      out.push(n ? { p, n, mat: tri.mat, bias: tri.bias } : { p, mat: tri.mat, bias: tri.bias });
    }
  }
  return out;
}

/** Straight 1 px decal line between two screen points at height z (only over `on` if given). */
export function line(x0: number, y0: number, x1: number, y1: number, z: number, mat: string, tone: number, on?: string): Decal {
  const px: [number, number, string, number][] = [];
  const n = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= n; i++) px.push([Math.round(((x1 - x0) * i) / n), Math.round(((y1 - y0) * i) / n), mat, tone]);
  return on ? { at: at(x0, y0, z + 0.01), on, px } : { at: at(x0, y0, z + 0.01), px };
}
/** Filled decal rectangle (w x h px) with its top-left at a screen point at height z. */
export function patch(x: number, y: number, w: number, h: number, z: number, mat: string, tone: number, on?: string): Decal {
  const px: [number, number, string, number][] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px.push([i, j, mat, tone]);
  return on ? { at: at(x, y, z + 0.01), on, px } : { at: at(x, y, z + 0.01), px };
}
