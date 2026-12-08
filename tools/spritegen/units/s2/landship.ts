// enemy_heavy_landship, Track L: rust-red siege crawler (~52x66), facing DOWN. Twin track units per side, riveted
// stepped casemate with two barbettes for the sim-linked turret pods (LANDSHIP_SOCKETS), hull sponson guns, exhaust
// stacks and a hazard-striped dozer prow. Linked turrets: 16-direction set replacing enemy_heavy_turret.

import { box, lathe, ngon, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, fire, scorch, track } from './parts.ts';

const RUST = M('rust');
const DARK = M('dark_metal');

export const LANDSHIP_SOCKETS: readonly [number, number][] = [[0, 11], [0, -15]];

export function landshipHull(): Mesh {
  const m: Mesh = [];
  // four track units, outer pair longer
  for (const s of [-1, 1]) {
    m.push(...(s < 0 ? track(-26, -20.5, -31, 29, 4.5) : track(20.5, 26, -31, 29, 4.5)));
    m.push(...(s < 0 ? track(-20, -15.5, -27, 25, 4) : track(15.5, 20, -27, 25, 4)));
    // mudguards over the outer tracks
    m.push(...box(s < 0 ? -26.5 : 20, -31.5, s < 0 ? -20 : 26.5, -26, 4.5, 6, RUST));
    m.push(...box(s < 0 ? -26.5 : 20, 24, s < 0 ? -20 : 26.5, 29.5, 4.5, 6, RUST));
  }
  // lower hull and stepped casemate
  const lower: P2[] = [[-16, -29], [16, -29], [17, 18], [12, 27], [-12, 27], [-17, 18]];
  m.push(...prism(lower, 0, 8, { ...RUST, topScale: [0.9, 0.94] }));
  const upper: P2[] = [[-12, -24], [12, -24], [13, 12], [9, 20], [-9, 20], [-13, 12]];
  m.push(...prism(upper, 8, 12, { ...RUST, bias: 1, topScale: [0.9, 0.92] }));
  // rivet rows (dark 1 px dots) along the casemate edge
  for (let y = -20; y <= 14; y += 4) for (const x of [-10.5, 10.5]) m.push(...box(x - 0.5, y, x + 0.5, y + 1, 12, 12.3, M('rust', -1)));
  // barbettes for the linked pods
  for (const [x, y] of LANDSHIP_SOCKETS) m.push(...cylinder(x, y, 7, 12, 13, M('rust', 1), 14));
  // sponson guns on the flanks
  for (const s of [-1, 1]) {
    m.push(...prism(ngon(s * 15, 0, 3.4, 4, 10), 6, 10, { ...M('dark_metal', 1), topScale: 0.8 }));
    m.push(...box(Math.min(s * 17, s * 22), -0.6, Math.max(s * 17, s * 22), 0.6, 7.4, 8.8, DARK));
  }
  // exhaust stacks at the rear, engine grille
  for (const x of [-7, 7]) m.push(...cylinder(x, -26, 2, 8, 15, DARK, 10));
  for (const y of [-22, -20, -18]) m.push(...box(-5, y, 5, y + 1, 12, 12.3, DARK));
  // dozer prow with hazard stripes
  m.push(...box(-15, 27, 15, 31, 0, 5, { ...M('dark_metal', 1), topScale: [0.96, 0.7] }));
  for (let x = -14; x < 14; x += 4) m.push(...box(x, 27.5, x + 2, 30.5, 5, 5.3, M('marking_yellow', 1)));
  // command cupola between the barbettes, headlights
  m.push(...prism(ngon(6, -2, 2.6, 2.6, 10), 12, 14.5, { ...M('rust', 1), topScale: 0.8 }));
  m.push(...box(-9, 19, -7, 21, 9, 10.4, M('marking_yellow', 2)));
  m.push(...box(7, 19, 9, 21, 9, 10.4, M('marking_yellow', 2)));
  return m;
}

/** Linked pod turret: squat round cupola with twin heavy barrels. Facing down. */
export function landshipTurret(): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, -0.5, 6.5, 6, 12, Math.PI / 12), 13, 17, { ...M('rust', 1), sideMat: RUST, topScale: [0.76, 0.76], topShift: [0, -0.5] }));
  for (const x of [-2.2, 2.2]) {
    m.push(...lathe([[4.5, 1.1], [14, 1.1]], 8, { ...DARK, cx: x, cz: 15 }));
    m.push(...lathe([[14, 1.5], [15.5, 1.5]], 8, { ...M('dark_metal', 1), cx: x, cz: 15 }));
  }
  m.push(...prism(ngon(-2, -3, 1.6, 1.6, 8), 17, 18, M('steel', 1)));
  return m;
}

export const LANDSHIP_SPEC: RenderSpec = { w: 56, h: 66, ax: 28, ay: 32, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const LANDSHIP_TURRET_SPEC: RenderSpec = { w: 36, h: 36, ax: 18, ay: 18, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function landshipWreck(): { mesh: Mesh; decals: Decal[] } {
  const hull = burnt(landshipHull(), ['rust'], 9, (t) => t.p[0][0] < -19 && t.p[0][1] > 0);
  const decals: Decal[] = [
    scorch(([...LANDSHIP_SOCKETS[0]!, 13] as unknown) as [number, number, number], 'dark_metal', 3),
    scorch(([...LANDSHIP_SOCKETS[1]!, 13] as unknown) as [number, number, number], 'dark_metal', 3),
    fire([0, 11, 13], true), fire([0, -15, 13], true), fire([12, -4, 12]),
  ];
  return { mesh: hull, decals };
}
