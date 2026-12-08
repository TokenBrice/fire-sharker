// Gunboat, Track L: flared hull with bulwark, stepped bridge, funnel, lifeboats, aft racks, and a deck turret
// on the foredeck. Bow DOWN (+y). Turret pivot is the model origin; it sits at GUNBOAT_TURRET_RING on the hull.

import { box, ngon, prism, recolor, rotY, rotZ, translate, type Mesh, type P2, type V3 } from '../mesh.ts';
import type { Decal, RenderSpec } from '../render.ts';

const NAVY = { mat: 'navy_hull' };
const STEEL = { mat: 'steel' };
const DARK = { mat: 'dark_metal' };
const GLASS = { mat: 'glass' };

export const GUNBOAT_TURRET_RING: P2 = [0, 9];

const DECK: P2[] = [
  [-6, -21.5], [6, -21.5], [8.6, -19], [10, -13], [10.5, -4], [10.2, 3], [9, 9], [6.6, 14.6], [3.6, 19], [0, 22],
  [-3.6, 19], [-6.6, 14.6], [-9, 9], [-10.2, 3], [-10.5, -4], [-10, -13], [-8.6, -19],
];

/** Wall between an outer and an inset copy of the same polygon (bulwark rim). */
function ringWall(outer: readonly P2[], inset: number, z0: number, z1: number, m: { mat: string; bias?: number }): Mesh {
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
    const o0 = outer[i]!, o1 = outer[j]!, i0 = inner[i]!, i1 = inner[j]!;
    // flat top of the rim
    out.push(...prism([o0, o1, i1, i0], z0, z1, m));
  }
  return out;
}

export function gunboatHullMesh(): Mesh {
  const m: Mesh = [];
  const water = DECK.map(([x, y]): P2 => [x * 0.86, y * 0.97]);
  m.push(...prism(water, 0, 3, { ...NAVY, bias: 1, sideMat: NAVY, topScale: [1 / 0.86, 1 / 0.97] }));
  m.push(...ringWall(DECK, 1, 3, 3.7, NAVY));
  // stepped bridge
  const bridge: P2[] = [[-4.5, -12], [4.5, -12], [4.5, -5], [6.5, -4], [6.5, -2], [3.5, -1], [-3.5, -1], [-6.5, -2], [-6.5, -4], [-4.5, -5]];
  m.push(...prism(bridge, 3, 6.5, { ...STEEL, bias: 1, topScale: [0.86, 0.9] }));
  const upper: P2[] = [[-3.6, -10], [3.6, -10], [3.6, -4.5], [2.4, -3], [-2.4, -3], [-3.6, -4.5]];
  m.push(...prism(upper, 6.5, 8.8, { ...STEEL, bias: 1, topScale: [0.84, 0.86] }));
  m.push(...box(-3, -3, 3, -2, 7.4, 9.0, GLASS));
  // mast with yard behind the bridge
  m.push(...box(-0.5, -11, 0.5, -10, 8.8, 12, DARK));
  m.push(...box(-4, -11, 4, -10, 11, 11.6, DARK));
  // funnel with dark mouth
  m.push(...prism(ngon(0, -14.5, 2.2, 2.6, 10), 3, 8.5, { ...STEEL, topScale: 0.9 }));
  m.push(...prism(ngon(0, -14.5, 1.2, 1.6, 8), 8.5, 8.6, DARK));
  // lifeboats along the bridge
  m.push(...prism(ngon(-7.6, -7, 1.3, 3.4, 10), 3.4, 5, { ...STEEL, topScale: 0.7, bias: 1 }));
  m.push(...prism(ngon(7.6, -7, 1.3, 3.4, 10), 3.4, 5, { ...STEEL, topScale: 0.7, bias: 1 }));
  // deck hatches (fore and aft) and bollard pairs
  m.push(...box(-2, 14, 2, 16, 3, 3.5, { ...NAVY, bias: -1 }));
  m.push(...box(-2, -19, 2, -17, 3, 3.5, { ...NAVY, bias: -1 }));
  for (const x of [-7, 6]) m.push(...box(x, 4, x + 1, 6, 3, 4.4, STEEL));
  // aft depth-charge racks and bow anchor housings
  m.push(...box(-6.5, -20, -3.5, -17, 3, 4.6, DARK));
  m.push(...box(3.5, -20, 6.5, -17, 3, 4.6, DARK));
  m.push(...box(-1, 16, 1, 18, 3, 3.9, DARK));
  // turret barbette ring (the turret sprite sits on it)
  m.push(...prism(ngon(GUNBOAT_TURRET_RING[0], GUNBOAT_TURRET_RING[1], 4.2, 4.2, 12), 3, 3.9, STEEL));
  return m;
}

export function gunboatTurretMesh(): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, -0.8, 4.6, 4.4, 10, Math.PI / 10), 3.9, 6.8, { ...STEEL, bias: 1, sideMat: STEEL, topScale: [0.66, 0.66], topShift: [0, -0.5] }));
  // twin barrels, each 1 px, kept on the pixel grid in the forward frame
  m.push(...box(-2, 2.6, -1, 8.6, 4.8, 5.9, DARK));
  m.push(...box(1, 2.6, 2, 8.6, 4.8, 5.9, DARK));
  return m;
}

export const GUNBOAT_HULL_SPEC: RenderSpec = { w: 24, h: 46, ax: 12, ay: 23, coverage: 7, noCrease: ['glass'] };
export const GUNBOAT_TURRET_SPEC: RenderSpec = { w: 18, h: 18, ax: 9, ay: 9, coverage: 7 };

/** Frame k of 9: (k − 4) × 22.5° clockwise from the bow. */
export function gunboatTurretFrame(k: number): Mesh {
  return rotZ(gunboatTurretMesh(), ((k - 4) * Math.PI) / 8);
}

/** Wreck: settled low and listing, superstructure collapsed and burnt, funnel gone, fires on deck. */
export function gunboatWreck(): { mesh: Mesh; decals: Decal[] } {
  const burnt = (t: { mat: string; bias: number }) =>
    t.mat === 'navy_hull' ? { mat: 'navy_hull', bias: t.bias - 1 } : t.mat === 'glass' ? null : { mat: 'dark_metal', bias: Math.min(1, t.bias + 1) };
  const hull = recolor(
    gunboatHullMesh().filter((t) => !(Math.hypot(t.p[0][0], t.p[0][1] + 14.5) < 3 && t.p[0][2] > 4)),
    burnt,
  );
  // collapse the superstructure toward the deck
  const slumped = hull.map((t) => ({ ...t, p: t.p.map((p): V3 => [p[0], p[1], p[2] > 3.7 ? 3.7 + (p[2] - 3.7) * 0.45 : p[2]]) as [V3, V3, V3] }));
  const decals: Decal[] = [
    // scorched deck plates
    { at: [-5, 10, 3], px: [[0, 0, 'navy_hull', 0], [1, 0, 'navy_hull', 0], [0, 1, 'navy_hull', 0], [1, 1, 'navy_hull', 0], [2, 1, 'navy_hull', 0], [1, 2, 'navy_hull', 0]] },
    { at: [4, -18, 3], px: [[0, 0, 'navy_hull', 0], [1, 0, 'navy_hull', 0], [0, 1, 'navy_hull', 0], [-1, 1, 'navy_hull', 0]] },
    { at: [-1, -7, 5], px: [[0, 0, 'livery_red', 4], [1, 0, 'livery_red', 3], [0, 1, 'livery_red', 3], [1, 1, 'livery_red', 2], [0, -1, 'marking_yellow', 2], [1, -1, 'marking_yellow', 1]] },
    { at: [2, 6, 3.2], px: [[0, 0, 'livery_red', 3], [1, 0, 'livery_red', 2], [0, 1, 'livery_red', 2]] },
  ];
  return { mesh: translate(rotZ(rotY(slumped, 0.24), 0.08), [0, 0, -1]), decals };
}
