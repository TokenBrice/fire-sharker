// enemy_missile_corvette, Track L (v0.8 u3): sleek flying warship, ~32x46, bow DOWN (+y). Pale sunlit naval-steel
// upper hull over a dark keel, twin outboard missile-tube sponsons with yellow tube caps, stepped glazed bridge,
// twin stern thruster pods. A 16-direction gun turret (separate set) sits on the bow ring CORVETTE_RING.

import { box, lathe, ngon, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { M, scalePoly } from './common.ts';

const HULL = M('naval_steel', 0);
const KEEL = M('navy_hull', 0);
const DARK = M('dark_metal', 0);
const CAP = M('marking_yellow', 1);
const TEAL = M('livery_teal', 1);

export const CORVETTE_RING: [number, number] = [0, 11];

const PLAN: P2[] = [
  [-5.5, -21], [5.5, -21], [8.5, -15], [10, -5], [9.5, 6], [7, 14], [3.6, 20], [0, 23.5], [-3.6, 20], [-7, 14], [-9.5, 6], [-10, -5], [-8.5, -15],
];

export function missileCorvetteHull(): Mesh {
  const m: Mesh = [];
  m.push(...prism(scalePoly(PLAN, 0.86, 0.94), 0, 3, { ...KEEL, topScale: [1 / 0.86, 1 / 0.94] }));
  m.push(...prism(PLAN, 3, 5.4, { ...HULL, sideMat: M('naval_steel', -1), topScale: [0.9, 0.95] }));
  // teal identification chevron on the bow deck
  m.push(...prism([[-5.2, 14], [0, 18.6], [5.2, 14], [5.2, 15.6], [0, 20.2], [-5.2, 15.6]], 5.3, 5.7, TEAL));
  // missile sponsons: 2x3 tube blocks per side with bright caps
  for (const s of [-1, 1]) {
    const sp: P2[] = [[s * 8, -12], [s * 15.5, -10], [s * 16, 4], [s * 8.5, 7]];
    m.push(...prism(s > 0 ? sp : [...sp].reverse(), 1.5, 4.6, { ...M('livery_teal', 0), sideMat: M('livery_teal', -1), topScale: [0.94, 0.96] }));
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
      const x = s * (10.4 + c * 2.8), y = -8 + r * 4.2;
      m.push(...box(x - 1.1, y - 1.5, x + 1.1, y + 1.5, 4.6, 5.6, DARK));
      m.push(...box(x - 0.7, y - 0.9, x + 0.7, y + 0.9, 5.6, 6.0, CAP));
    }
  }
  // stepped bridge with a glazed front, mast
  m.push(...box(-5, -8, 5, 5, 5.4, 8.6, { ...HULL, topScale: [0.88, 0.9] }));
  m.push(...box(-3.6, -4, 3.6, 4, 8.6, 11.2, { ...HULL, bias: 0, topScale: [0.86, 0.86] }));
  m.push(...box(-3.2, 2.6, 3.2, 3.8, 9.2, 11.0, M('glass', 1)));
  m.push(...box(-0.6, -7, 0.6, -5, 8.6, 14, DARK));
  // turret barbette
  m.push(...prism(ngon(CORVETTE_RING[0], CORVETTE_RING[1], 4.2, 4.2, 12), 5.4, 6.2, M('naval_steel', -1)));
  // stern thruster pods with glowing nozzles
  for (const s of [-1, 1]) {
    m.push(...lathe([[-23, 1.6], [-21.8, 2.6], [-15, 2.8], [-11, 2.2]], 12, { ...M('steel', 0), cx: s * 6.2, cz: 3.6 }));
    m.push(...box(s * 6.2 - 1.4, -23.8, s * 6.2 + 1.4, -22.6, 2.4, 4.8, M('glass', 2)));
  }
  return m;
}

export function missileCorvetteTurret(): Mesh {
  const m: Mesh = [];
  const house: P2[] = [[-3.4, -3.2], [3.4, -3.2], [3.8, 1.2], [2.2, 3.4], [-2.2, 3.4], [-3.8, 1.2]];
  m.push(...prism(house, 6, 8.6, { ...HULL, bias: 0, sideMat: M('naval_steel', -1), topScale: [0.78, 0.76], topShift: [0, -0.3] }));
  for (const s of [-1, 1]) m.push(...box(s * 1.2 - 0.5, 3, s * 1.2 + 0.5, 9, 7.2, 8.0, DARK));
  m.push(...box(-2.2, -2.6, -0.6, -1.0, 8.6, 9.2, M('naval_steel', 1)));
  return m;
}

export const MISSILE_CORVETTE_SPEC: RenderSpec = {
  w: 40, h: 54, ax: 20, ay: 27, persp: 0.012, coverage: 7, edgeStep: 1.3, noCrease: ['glass', 'marking_yellow'], contrast: 'punchy', maxColours: 16,
};
export const MISSILE_CORVETTE_TURRET_SPEC: RenderSpec = { w: 22, h: 22, ax: 11, ay: 11, coverage: 7, contrast: 'punchy', maxColours: 12 };
