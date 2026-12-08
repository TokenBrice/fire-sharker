// Shared parts for the Classic fortification roster (assets/sprites/c-fort, task u1). Model space as in mesh.ts:
// logical px, x right, y down (+y = facing the player), z up toward the camera.

import { box, type Mesh } from '../../mesh.ts';
import { M } from '../s2/parts.ts';

/**
 * Hazard band: alternating yellow / near-black blocks `w` px wide between x0..x1 (or y0..y1 when `vertical`),
 * from z0 to z1. Starts with yellow.
 */
export function hazard(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, w = 2, vertical = false): Mesh {
  const m: Mesh = [];
  const a0 = vertical ? y0 : x0, a1 = vertical ? y1 : x1;
  for (let a = a0, i = 0; a < a1 - 0.01; a += w, i++) {
    const b = Math.min(a1, a + w);
    const mat = i % 2 === 0 ? M('marking_yellow', 1) : M('dark_metal', 0);
    m.push(...(vertical ? box(x0, a, x1, b, z0, z1, mat) : box(a, y0, b, y1, z0, z1, mat)));
  }
  return m;
}

/** Hard drop: lowers every vertex above `z` by `dz` inside the xy test (collapsed roofs, dropped spans). */
export function sag(mesh: Mesh, inside: (x: number, y: number) => boolean, dz: number, floor = 0): Mesh {
  return mesh.map((t) => ({
    ...t,
    p: t.p.map((p) => (inside(p[0], p[1]) ? [p[0], p[1], Math.max(floor, p[2] - dz)] : p)) as typeof t.p,
  }));
}
