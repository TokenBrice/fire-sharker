// enemy_slag_minelayer, Track L (v0.8 u3): squat industrial flying minelayer, ~40x40, nose DOWN (+y). Hazard-ochre
// armoured hexagonal body, two open mine racks each holding three dark spiked mines with red arming lamps, steel
// side thruster pods, hazard-striped stern chute, small glazed cab at the nose.

import { box, lathe, mirrorStations, ngon, prism, wing, type Mesh, type P2, type WingStation } from '../../mesh.ts';
import { ringWall } from '../s2/parts.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M } from './common.ts';

const BODY = M('livery_ochre', 0);
const DARK = M('dark_metal', 0);
const STEEL = M('steel', 0);

const PLAN: P2[] = [[-8, -17], [8, -17], [15, -9], [15, 8], [9, 16], [-9, 16], [-15, 8], [-15, -9]];

export const MINE_SPOTS: [number, number][] = [[-8.5, -7], [-8.5, 0], [-8.5, 7], [8.5, -7], [8.5, 0], [8.5, 7]];

// f1: swept gunmetal stub wings running out under the thruster pods (review n1: "zero flight cues", ochre on sand)
const STUB: WingStation[] = [
  { x: 0, le: 7, te: -9, t: 1.4 },
  { x: 20, le: 0.5, te: -10.5, t: 0.8 },
  { x: 25.5, le: -6.5, te: -11, t: 0.4 },
];

export function slagMinelayerMesh(): Mesh {
  const m: Mesh = [];
  m.push(...wing(mirrorStations(STUB), 1.2, { ...M('dark_metal', 1), ridge: 0.35, dihedral: 2 }));
  m.push(...prism(PLAN, 0, 5, { ...BODY, sideMat: M('livery_ochre', -1), topScale: [0.9, 0.92] }));
  // f1: dark gunmetal rim trim around the deck edge so the ochre hull separates from sand
  m.push(...ringWall(PLAN.map(([x, y]): P2 => [x * 0.9, y * 0.92]), 1.0, 5, 5.7, M('dark_metal', 1)));
  // central spine with the cab
  m.push(...box(-4.2, -14, 4.2, 13, 5, 8.2, { ...BODY, bias: 0, topScale: [0.84, 0.95] }));
  m.push(...prism([[-3.2, 9], [3.2, 9], [2.6, 13.4], [-2.6, 13.4]], 8.2, 9.6, { ...M('glass', 1), topScale: 0.8 }));
  m.push(...box(-2.8, -9, 2.8, -2, 8.2, 9.2, DARK)); // engine grille
  // mine racks (sunken dark wells) with spiked mines
  // f1: bays are black wells with a raised gunmetal lip that throws a hard shadow into them
  for (const s of [-1, 1]) {
    m.push(...box(s > 0 ? 4.8 : -12.4, -10.5, s > 0 ? 12.4 : -4.8, 10.5, 5, 5.2, M('dark_metal', -2)));
    m.push(...ringWall([[s > 0 ? 4.6 : -12.6, -10.7], [s > 0 ? 12.6 : -4.6, -10.7], [s > 0 ? 12.6 : -4.6, 10.7], [s > 0 ? 4.6 : -12.6, 10.7]], 0.8, 5, 6.6, M('dark_metal', 1)));
  }
  for (const [x, y] of MINE_SPOTS) {
    m.push(...prism(ngon(x, y, 2.4, 2.4, 10), 5, 7.4, { ...M('steel', -1), topScale: 0.62 })); // f1: steel mines read inside the black bays
    for (const [dx, dy] of [[-2.6, 0], [2.6, 0], [0, -2.6], [0, 2.6]]) m.push(...box(x + dx - 0.4, y + dy - 0.4, x + dx + 0.4, y + dy + 0.4, 5.6, 6.6, STEEL));
  }
  // side thruster pods
  for (const s of [-1, 1]) {
    m.push(...lathe([[-13, 1.8], [-11, 3.0], [6, 3.0], [9, 2]], 12, { ...STEEL, cx: s * 17.2, cz: 3.4 }));
    m.push(...box(s * 17.2 - 1.6, -13.8, s * 17.2 + 1.6, -12.8, 2.2, 4.6, M('glass', 2)));
  }
  // hazard-striped stern chute
  for (let i = 0; i < 6; i++) {
    const x = -6 + i * 2;
    m.push(...box(x, -17.8, x + 2, -14.6, 4, 5.6, i % 2 === 0 ? M('marking_yellow', 1) : DARK));
  }
  return m;
}

export function slagMinelayerDecals(): Decal[] {
  return MINE_SPOTS.map(([x, y]) => ({ at: [x - 0.6, y - 0.6, 7.4], px: [[0, 0, 'livery_red', 4], [1, 0, 'livery_red', 4], [0, 1, 'livery_red', 3], [1, 1, 'livery_red', 3]] as [number, number, string, number][] }));
}

export const SLAG_MINELAYER_SPEC: RenderSpec = {
  w: 54, h: 42, ax: 27, ay: 21, persp: 0.012, coverage: 7, edgeStep: 1.3, noCrease: ['glass', 'marking_yellow'], contrast: 'punchy', maxColours: 16,
};
