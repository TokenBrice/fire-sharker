// Shared parts for the Classic Stage 2 Track L roster (tools/spritegen/units/s2/*.ts). Model space as in mesh.ts:
// logical px, x right, y down (+y = bow / nose, facing the player), z up toward the camera.

import { box, mapMesh, ngon, prism, recolor, rotZ, type MatOpts, type Mesh, type P2, type V3 } from '../../mesh.ts';
import type { Decal } from '../../render.ts';

export const M = (mat: string, bias = 0): MatOpts => ({ mat, bias });

/** Flat-topped wall between a polygon and a copy inset toward its centroid (bulwarks, sandbag rings, kerbs). */
export function ringWall(outer: readonly P2[], inset: number, z0: number, z1: number, m: MatOpts): Mesh {
  let cx = 0, cy = 0;
  for (const p of outer) { cx += p[0]; cy += p[1]; }
  cx /= outer.length; cy /= outer.length;
  const inner = outer.map(([x, y]): P2 => {
    const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1;
    return [x - (dx / l) * inset, y - (dy / l) * inset];
  });
  const out: Mesh = [];
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    out.push(...prism([outer[i]!, outer[j]!, inner[j]!, inner[i]!], z0, z1, m));
  }
  return out;
}

/** Track run along y from y0 to y1 between x0..x1: 2 px links alternating tone, chamfered top. */
export function track(x0: number, x1: number, y0: number, y1: number, z: number, mat = 'dark_metal'): Mesh {
  const out: Mesh = [];
  for (let y = y0, i = 0; y < y1; y += 2, i++) {
    out.push(...box(x0, y, x1, Math.min(y1, y + 2), 0, z, { mat, bias: i % 2 === 0 ? 1 : 0, topScale: [0.84, 1] }));
  }
  return out;
}

/** Round cylinder (tank, funnel, drum) as a prism; `cap` gives a darker inset lid. */
export function cylinder(cx: number, cy: number, r: number, z0: number, z1: number, m: MatOpts, segs = 14, ry = r): Mesh {
  return prism(ngon(cx, cy, r, ry, segs, Math.PI / segs), z0, z1, { ...m, topScale: 0.92 });
}

/** Thin raised line between two points (railings, pipes, girders) of width `w`. */
export function bar(a: P2, b: P2, w: number, z0: number, z1: number, m: MatOpts): Mesh {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
  const nx = (-dy / l) * (w / 2), ny = (dx / l) * (w / 2);
  return prism([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]], z0, z1, m);
}

/** Direction frame rotation (clockwise, radians) for frame `k` of a set authored facing down. */
export function dirRotation(count: 9 | 16, k: number): number {
  return count === 16 ? ((k - 8) * Math.PI) / 8 : ((4 - k) * Math.PI) / 8;
}

export function rotateDecals(decals: readonly Decal[], rad: number): Decal[] {
  const c = Math.cos(rad), s = Math.sin(rad);
  return decals.map((d) => ({ ...d, at: [d.at[0] * c - d.at[1] * s, d.at[0] * s + d.at[1] * c, d.at[2]] as V3 }));
}

export function rotated(mesh: Mesh, rad: number): Mesh {
  return rotZ(mesh, rad);
}

/**
 * Generic wreck treatment: every material darkened and turned to burnt metal except `keep` (stays its own ramp,
 * one step darker), parts above `slumpZ` sag toward it, and anything matching `drop` is removed.
 */
export function burnt(mesh: Mesh, keep: readonly string[], slumpZ: number, drop?: (t: Mesh[number]) => boolean): Mesh {
  const kept = recolor(mesh, (t) => {
    if (drop?.(t)) return null;
    if (t.mat === 'glass' || t.mat === 'marking_yellow' || t.mat === 'livery_red') return { mat: 'dark_metal', bias: 0 };
    return keep.includes(t.mat) ? { mat: t.mat, bias: t.bias - 1 } : { mat: 'dark_metal', bias: Math.min(1, t.bias) };
  });
  return mapMesh(kept, (p) => [p[0], p[1], p[2] > slumpZ ? slumpZ + (p[2] - slumpZ) * 0.45 : p[2]]);
}

/** Small ember/fire decal cluster (red core, yellow tip). */
export function fire(at: V3, big = false): Decal {
  const px: [number, number, string, number][] = [
    [0, 0, 'livery_red', 4], [1, 0, 'livery_red', 3], [0, 1, 'livery_red', 3], [1, 1, 'livery_red', 2], [0, -1, 'marking_yellow', 2],
  ];
  if (big) px.push([-1, 0, 'livery_red', 3], [-1, 1, 'livery_red', 2], [2, 1, 'livery_red', 2], [1, -1, 'marking_yellow', 1], [0, 2, 'livery_red', 2]);
  return { at, px };
}

/** Dark scorch blot decal. */
export function scorch(at: V3, mat: string, r = 1): Decal {
  const px: [number, number, string, number][] = [];
  for (let y = -r; y <= r; y++) for (let x = -r - 1; x <= r; x++) if (Math.abs(x + 0.5) + Math.abs(y) <= r + 0.6) px.push([x, y, mat, 0]);
  return { at, px };
}
