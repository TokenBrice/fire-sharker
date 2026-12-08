// enemy_heavy_cruiser, Track L: ~56x140 hull, bow DOWN (+y). Teak deck inside grey steel bulwarks and 1 px railings,
// two superfiring baked turrets (B fore, X aft) plus four secondary twin mounts, a tall tower bridge, one big trunked
// funnel, aircraft catapult and boats. The two sim-linked main turrets (enemy_heavy_turret pods) are a 16-direction
// set drawn on CRUISER_SOCKETS (bow A, stern Y).

import { box, lathe, ngon, prism, rotZ, translate, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, bar, burnt, cylinder, fire, scorch } from './parts.ts';
import { lifeboat, shipHull, wash, waterline } from './destroyer.ts';

const HULL = M('naval_steel');
const DARK = M('dark_metal');

export const CRUISER_SOCKETS: readonly [number, number][] = [[0, 41], [0, -47]];

const DECK: P2[] = [
  [-11, -69], [11, -69], [17, -64], [22, -52], [25.5, -34], [26.5, -12], [26.5, 12], [25, 28], [21, 42], [14.5, 54], [7, 63], [0, 69.5],
  [-7, 63], [-14.5, 54], [-21, 42], [-25, 28], [-26.5, 12], [-26.5, -12], [-25.5, -34], [-22, -52], [-17, -64],
];

/** Main gun house: long angular house with three barrels. Facing down. Shared by the baked and live turrets. */
export function cruiserTurret(z = 5): Mesh {
  const m: Mesh = [];
  const house: P2[] = [[-6.5, -6], [6.5, -6], [7, 2], [5, 6.5], [-5, 6.5], [-7, 2]];
  m.push(...prism(house, z, z + 4.5, { ...M('navy_grey', 1), sideMat: M('navy_grey'), topScale: [0.84, 0.82], topShift: [0, -0.4] }));
  for (const x of [-3, 0, 3]) {
    m.push(...lathe([[6, 0.9], [17, 0.9]], 8, { ...M('navy_grey'), cx: x, cz: z + 2.6 }));
    m.push(...lathe([[17, 1.2], [18, 1.2]], 8, { ...DARK, cx: x, cz: z + 2.6 }));
  }
  m.push(...box(-5, -5.5, -2, -3, z + 4.5, z + 5.3, M('steel', 1)));
  m.push(...box(2.5, -5.5, 4.5, -4, z + 4.5, z + 5, DARK));
  return m;
}

function secondary(x: number, y: number, rad: number, z: number): Mesh {
  const m: Mesh = [
    ...cylinder(0, 0, 3, z, z + 2.4, M('navy_grey', 1), 10),
    ...box(-1.4, 1.5, -0.6, 7, z + 1, z + 1.9, DARK),
    ...box(0.6, 1.5, 1.4, 7, z + 1, z + 1.9, DARK),
  ];
  return translate(rotZ(m, rad), [x, y, 0]);
}

export function cruiserHull(): Mesh {
  const m: Mesh = [];
  const H = 5;
  m.push(...waterline(DECK, 26, 69.5, 2.2));
  m.push(...shipHull(DECK, H, M('teak')));
  // plank seams on the teak fore and aft
  for (const y of [32, 46, -42, -56]) m.push(...box(-14, y, 14, y + 0.6, H, H + 0.25, M('teak', -1)));
  // bow gear, live-turret barbettes, baked superfiring turrets B and X on raised barbettes
  m.push(...bar([-8, 54], [8, 54], 1, H, H + 1.8, HULL));
  for (const s of [-1, 1]) m.push(...cylinder(s * 3, 59, 1.3, H, H + 1.3, DARK, 8));
  for (const [x, y] of CRUISER_SOCKETS) m.push(...cylinder(x, y, 8, H, H + 1, HULL, 16));
  m.push(...cylinder(0, 27, 8, H, H + 3, HULL, 16));
  m.push(...translate(cruiserTurret(H + 3), [0, 27, 0]));
  m.push(...cylinder(0, -33, 8, H, H + 3, HULL, 16));
  m.push(...translate(rotZ(cruiserTurret(H + 3), Math.PI), [0, -33, 0]));
  // grey superstructure block amidships (the deck only shows teak fore and aft), tower bridge on its front
  m.push(...prism([[-17, -26], [17, -26], [19, -18], [19, 14], [15, 21], [-15, 21], [-19, 14], [-19, -18]], H, H + 3.5, { ...HULL, topScale: [0.96, 0.97] }));
  m.push(...prism([[-11, 5], [11, 5], [12, 13], [8, 19], [-8, 19], [-12, 13]], H + 3.5, H + 8, { ...HULL, bias: 1, topScale: [0.92, 0.9] }));
  m.push(...prism([[-8, 7], [8, 7], [8.5, 13], [5.5, 17], [-5.5, 17], [-8.5, 13]], H + 8, H + 12, { ...HULL, bias: 1, topScale: [0.9, 0.88] }));
  m.push(...box(-5.5, 16, 5.5, 17, H + 9, H + 11, M('glass', 1)));
  m.push(...prism(ngon(0, 11, 3.5, 3, 10), H + 12, H + 15, { ...M('steel', 1), topScale: 0.85 }));
  m.push(...box(-0.6, 1, 0.6, 4, H + 3.5, H + 18, DARK));
  m.push(...box(-5, 2, 5, 3, H + 16, H + 17, DARK));
  // big trunked funnel with black cap
  m.push(...prism(ngon(0, -9, 5, 6.5, 14), H, H + 10, { ...M('navy_grey', 1), topScale: 0.9, topShift: [0, -1.4] }));
  m.push(...prism(ngon(0, -10.4, 4, 5.2, 12), H + 10, H + 10.6, DARK));
  // secondary twin mounts on the superstructure corners
  for (const s of [-1, 1]) {
    m.push(...secondary(s * 15, 10, s * 0.9, H + 3.5));
    m.push(...secondary(s * 15, -20, s * 2.2, H + 3.5));
  }
  // boats beside the funnel, scout plane on its catapult aft of it
  for (const s of [-1, 1]) m.push(...lifeboat(s * 12, -6, H + 4, 9));
  m.push(...box(-1, -25, 1, -15, H + 3.5, H + 4.6, DARK));
  m.push(...box(-6, -21, 6, -19, H + 4.6, H + 5.4, M('navy_grey', 2)));
  m.push(...box(-1.2, -24, 1.2, -16, H + 4.6, H + 5.8, M('navy_grey', 2)));
  // stern: depth-charge racks and ensign staff
  for (const s of [-1, 1]) m.push(...box(s * 9 - 1.5, -66, s * 9 + 1.5, -60, H, H + 1.6, DARK));
  return m;
}

export const CRUISER_SPEC: RenderSpec = { w: 60, h: 144, ax: 30, ay: 72, coverage: 7, edgeStep: 1.4, noCrease: ['glass'], contrast: 'punchy', maxColours: 16 };
export const CRUISER_TURRET_SPEC: RenderSpec = { w: 42, h: 42, ax: 21, ay: 21, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function cruiserWreck(): { mesh: Mesh; decals: Decal[] } {
  // f1: no boot stripe / bow wave on the hulk; a broken foam wash frames it instead
  const body = cruiserHull().filter((t) => t.mat !== 'ship_foam' && t.mat !== 'ship_boot_red');
  const hull = [...wash(DECK), ...burnt(body, ['naval_steel', 'navy_grey', 'teak'], 7, (t) => (t.p[0][2] > 9 && t.p[0][1] > -16 && t.p[0][1] < 22) || (t.p[0][1] > 20 && t.p[0][1] < 34 && t.p[0][2] > 7))];
  const listed = hull.map((t) => ({ ...t, p: t.p.map((p) => [p[0], p[1], p[2] - p[0] * 0.1]) as typeof t.p }));
  const decals: Decal[] = [
    scorch([0, -9, 5.2], 'dark_metal', 3), scorch([6, 30, 8], 'dark_metal', 2), scorch([-8, -40, 5.2], 'dark_metal', 2),
    fire([0, -10, 6], true), fire([4, 12, 12], true), fire([-6, 40, 6]), fire([5, -45, 6]),
  ];
  return { mesh: listed, decals };
}
