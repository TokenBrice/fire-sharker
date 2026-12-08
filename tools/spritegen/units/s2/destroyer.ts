// enemy_destroyer, Track L: ~40x96 hull, bow DOWN (+y). Light navy-grey hull, dark steel deck with 1 px railings,
// forward bridge tower, twin raked funnels with black caps, lifeboats in davits, torpedo tubes, depth-charge rails.
// Two deck turrets (16-direction set replacing enemy_destroyer_turret) on rings DESTROYER_RINGS.

import { box, lathe, ngon, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, bar, burnt, cylinder, fire, ringWall, scorch } from './parts.ts';

const HULL = M('navy_grey');
const DECK = M('navy_grey');
const DARK = M('dark_metal');

export const DESTROYER_RINGS: readonly [number, number][] = [[0, 29], [0, -33]];

export const DESTROYER_DECK: P2[] = [
  [-10, -47], [10, -47], [14, -42], [17, -30], [18, -14], [18, 4], [17, 18], [14, 30], [9.5, 39], [4.5, 45], [0, 48],
  [-4.5, 45], [-9.5, 39], [-14, 30], [-17, 18], [-18, 4], [-18, -14], [-17, -30], [-14, -42],
];

export function shipHull(deck: readonly P2[], height: number, deckMat: { mat: string; bias?: number }): Mesh {
  const m: Mesh = [];
  const water = deck.map(([x, y]): P2 => [x * 0.9, y * 0.98]);
  m.push(...prism(water, 0, height, { ...HULL, bias: 1, sideMat: HULL, topScale: [1 / 0.9, 1 / 0.98] }));
  m.push(...prism(deck.map(([x, y]): P2 => [x * 0.94, y * 0.97]), height, height + 0.2, deckMat));
  // 1 px railing on the deck edge
  m.push(...ringWall(deck, 0.7, height, height + 1.3, { ...HULL, bias: 2 }));
  return m;
}

/** Lifeboat on davits: white-ish hull with a dark cover line. */
export function lifeboat(x: number, y: number, z: number, len = 6): Mesh {
  return [
    ...prism(ngon(x, y, 1.4, len / 2, 10), z, z + 1.6, { ...M('navy_grey', 2), topScale: 0.7 }),
    ...box(x - 0.4, y - len / 2 + 1, x + 0.4, y + len / 2 - 1, z + 1.6, z + 1.8, M('teak')),
  ];
}

export function destroyerHull(): Mesh {
  const m: Mesh = [];
  const H = 4;
  m.push(...shipHull(DESTROYER_DECK, H, DECK));
  // bow: anchor chains and capstans, breakwater
  m.push(...bar([-6, 36], [6, 36], 1, H, H + 1.6, HULL));
  m.push(...cylinder(-2.5, 41, 1.2, H, H + 1.2, DARK, 8));
  m.push(...cylinder(2.5, 41, 1.2, H, H + 1.2, DARK, 8));
  // forward turret barbette
  m.push(...cylinder(DESTROYER_RINGS[0]![0], DESTROYER_RINGS[0]![1], 6, H, H + 1, HULL, 14));
  // bridge tower: stepped block with dark window band and a lattice mast
  const bridge: P2[] = [[-8, 9], [8, 9], [9, 16], [6, 21], [-6, 21], [-9, 16]];
  m.push(...prism(bridge, H, H + 5, { ...HULL, bias: 2, topScale: [0.92, 0.9] }));
  m.push(...prism([[-6, 11], [6, 11], [6.5, 16], [4.5, 19], [-4.5, 19], [-6.5, 16]], H + 5, H + 8, { ...HULL, bias: 2, topScale: [0.9, 0.88] }));
  m.push(...box(-4.5, 18, 4.5, 19, H + 6, H + 7.6, M('glass', 1)));
  m.push(...cylinder(0, 13, 2, H + 8, H + 9.5, M('steel', 1), 10));
  m.push(...box(-0.5, 6, 0.5, 9, H, H + 13, DARK));
  m.push(...box(-6, 7, 6, 8, H + 11.5, H + 12.2, DARK));
  // twin raked funnels with black caps and a searchlight platform between
  for (const fy of [0, -11]) {
    m.push(...prism(ngon(0, fy, 3.4, 4.2, 12), H, H + 8, { ...M('navy_grey', 1), topScale: 0.9, topShift: [0, -1] }));
    m.push(...prism(ngon(0, fy - 1, 2.6, 3.4, 10), H + 8, H + 8.5, DARK));
  }
  m.push(...box(-3, -6.5, 3, -4.5, H, H + 3.5, HULL));
  // lifeboats on both beams, torpedo tube mounts on the centreline aft
  for (const s of [-1, 1]) m.push(...lifeboat(s * 13, -4, H + 0.5, 8));
  for (const ty of [-19, -25]) {
    m.push(...cylinder(0, ty, 2.2, H, H + 1.4, HULL, 10));
    m.push(...box(-5, ty - 0.8, 5, ty + 0.8, H + 1, H + 2.4, { ...DARK, bias: 1 }));
  }
  // aft deckhouse, rear barbette, depth-charge rails and stern flagstaff
  m.push(...box(-6, -29, 6, -21, H, H + 3.5, { ...HULL, bias: 2, topScale: [0.9, 0.86] }));
  m.push(...cylinder(DESTROYER_RINGS[1]![0], DESTROYER_RINGS[1]![1], 6, H, H + 1, HULL, 14));
  for (const s of [-1, 1]) m.push(...bar([s * 6, -41], [s * 7, -46], 1.2, H, H + 1.6, DARK));
  // hull number on the bow deck (white marking)
  m.push(...box(-2, 31.5, 2, 33, H + 0.2, H + 0.4, M('navy_grey', 2)));
  return m;
}

/** Destroyer gun house: rounded front, flat back, single long barrel. Facing down. */
export function destroyerTurret(): Mesh {
  const m: Mesh = [];
  const house: P2[] = [[-4.5, -4.5], [4.5, -4.5], [5, 1.5], [3, 4.5], [-3, 4.5], [-5, 1.5]];
  m.push(...prism(house, 5, 8.5, { ...M('navy_grey', 2), sideMat: M('navy_grey', 1), topScale: [0.8, 0.78], topShift: [0, -0.3] }));
  m.push(...lathe([[4, 1], [12, 1]], 10, { ...M('navy_grey'), cz: 7 }));
  m.push(...lathe([[12, 1.4], [13, 1.4]], 10, { ...DARK, cz: 7 }));
  m.push(...box(-3, -4, -1, -2, 8.5, 9.3, M('steel', 1)));
  return m;
}

export const DESTROYER_SPEC: RenderSpec = { w: 44, h: 100, ax: 22, ay: 50, coverage: 7, edgeStep: 1.4, noCrease: ['glass'] };
export const DESTROYER_TURRET_SPEC: RenderSpec = { w: 30, h: 30, ax: 15, ay: 15, coverage: 7 };

/** Wreck: broken-backed, stern half listing, superstructure gutted, fires amidships. */
export function destroyerWreck(): { mesh: Mesh; decals: Decal[] } {
  const hull = burnt(destroyerHull(), ['navy_grey'], 5, (t) => t.p[0][2] > 6 && Math.abs(t.p[0][1] + 5) < 10);
  const broken = hull.map((t) => ({
    ...t,
    p: t.p.map((p) => (p[1] < -8 ? [p[0] + (p[1] + 8) * 0.08, p[1] - 2, p[2] - 1 + p[0] * 0.12] : p)) as typeof t.p,
  }));
  const decals: Decal[] = [
    scorch([0, -4, 4.2], 'dark_metal', 3), scorch([-4, 20, 6], 'dark_metal', 2), fire([0, -6, 5], true), fire([3, 14, 9]), fire([-3, -26, 5]),
  ];
  return { mesh: broken, decals };
}
