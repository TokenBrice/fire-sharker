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

// f1: widened ~20% (review n1: 35 px read undershot the 40-56 medium-air class)
const PLAN: P2[] = [
  [-6.6, -21], [6.6, -21], [10.2, -15], [12, -5], [11.4, 6], [8.4, 14], [4.3, 20], [0, 23.5], [-4.3, 20], [-8.4, 14], [-11.4, 6], [-12, -5], [-10.2, -15],
];

export function missileCorvetteHull(): Mesh {
  const m: Mesh = [];
  m.push(...prism(scalePoly(PLAN, 0.86, 0.94), 0, 3, { ...KEEL, topScale: [1 / 0.86, 1 / 0.94] }));
  m.push(...prism(PLAN, 3, 5.4, { ...HULL, sideMat: M('naval_steel', -1), topScale: [0.9, 0.95] }));
  // teal identification chevron on the bow deck
  m.push(...prism([[-6.2, 15.4], [0, 19.6], [6.2, 15.4], [6.2, 17], [0, 21.2], [-6.2, 17]], 5.3, 5.7, TEAL));
  // f1: dark charcoal dorsal spine stern-to-bow so the pale hull keeps a dark core on snow and sand
  m.push(...box(-2.4, -20.4, 2.4, 13.4, 5.3, 6.0, { ...M('dark_metal', -1) }));
  for (const s of [-1, 1]) m.push(...box(s * 7.4 - 0.7, -15, s * 7.4 + 0.7, 10, 5.3, 5.8, M('dark_metal', 0)));
  // missile sponsons: 2x3 tube blocks per side with bright caps
  for (const s of [-1, 1]) {
    const sp: P2[] = [[s * 10, -12], [s * 19, -10], [s * 19.5, 4], [s * 10.5, 7]];
    m.push(...prism(s > 0 ? sp : [...sp].reverse(), 1.5, 4.6, { ...M('livery_teal', 0), sideMat: M('livery_teal', -1), topScale: [0.94, 0.96] }));
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
      const x = s * (12.8 + c * 3.4), y = -8 + r * 4.2;
      m.push(...box(x - 1.1, y - 1.5, x + 1.1, y + 1.5, 4.6, 5.6, DARK));
      m.push(...box(x - 0.7, y - 0.9, x + 0.7, y + 0.9, 5.6, 6.0, CAP));
    }
  }
  // stepped bridge with a glazed front, mast
  m.push(...box(-5.6, -8, 5.6, 5, 5.4, 8.6, { ...HULL, topScale: [0.88, 0.9] }));
  m.push(...box(-3.6, -4, 3.6, 4, 8.6, 11.2, { ...HULL, bias: 0, topScale: [0.86, 0.86] }));
  m.push(...box(-3.2, 2.6, 3.2, 3.8, 9.2, 11.0, M('glass', 1)));
  m.push(...box(-0.6, -7, 0.6, -5, 8.6, 14, DARK));
  // turret barbette
  m.push(...prism(ngon(CORVETTE_RING[0], CORVETTE_RING[1], 5.4, 5.4, 14), 5.4, 6.2, M('dark_metal', 0)));
  // stern thruster pods with glowing nozzles
  for (const s of [-1, 1]) {
    m.push(...lathe([[-23, 1.6], [-21.8, 2.8], [-15, 3.0], [-11, 2.2]], 12, { ...M('steel', 0), cx: s * 7.4, cz: 3.6 }));
    m.push(...box(s * 7.4 - 1.5, -23.8, s * 7.4 + 1.5, -22.6, 2.4, 4.8, M('glass', 2)));
  }
  return m;
}

export function missileCorvetteTurret(): Mesh {
  const m: Mesh = [];
  // f1: house ~25% larger; barrels 1.9 px (1-px tubes collapsed to nubs on the diagonals) with lit steel muzzles
  const house: P2[] = [[-4.3, -4], [4.3, -4], [4.8, 1.5], [2.8, 4.3], [-2.8, 4.3], [-4.8, 1.5]];
  m.push(...prism(ngon(0, 0, 5.2, 5.2, 14), 5.4, 6, M('dark_metal', -1)));
  m.push(...prism(house, 6, 9.2, { ...HULL, bias: 0, sideMat: M('naval_steel', -1), topScale: [0.78, 0.76], topShift: [0, -0.3] }));
  for (const s of [-1, 1]) {
    m.push(...box(s * 1.6 - 0.95, 3.4, s * 1.6 + 0.95, 11, 7.4, 8.6, DARK));
    m.push(...box(s * 1.6 - 0.95, 9.6, s * 1.6 + 0.95, 11.4, 7.4, 9.0, M('steel', 1)));
  }
  m.push(...box(-2.8, -3.2, -0.8, -1.2, 9.2, 9.8, M('naval_steel', 1)));
  return m;
}

export const MISSILE_CORVETTE_SPEC: RenderSpec = {
  w: 48, h: 54, ax: 24, ay: 27, persp: 0.012, coverage: 7, edgeStep: 1.3, noCrease: ['glass', 'marking_yellow'], contrast: 'punchy', maxColours: 16,
};
export const MISSILE_CORVETTE_TURRET_SPEC: RenderSpec = { w: 26, h: 26, ax: 13, ay: 13, coverage: 7, contrast: 'punchy', maxColours: 12 };
