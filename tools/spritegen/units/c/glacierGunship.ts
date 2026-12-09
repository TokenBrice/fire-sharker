// enemy_glacier_gunship, Track L (v0.8 u3, f1 redesign): heavy arctic gunship, ~52x46, nose DOWN (+y). Dark navy
// armoured body (reads hard against snow and ice), cranked delta with high-visibility orange outer panels, orange
// canards, nose band and fin caps, big glazed nose, twin underwing beam projectors (glowing glass lenses).
// 3 bank frames (bm1, b0, bp1).

import { box, lathe, mirrorStations, prism, rotY, wing, type Mesh, type P2, type V3, type WingStation } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M } from './common.ts';

const BODY = M('navy_hull', -1);
const BODY_LT = M('navy_hull', 0);
const HIVIS = M('livery_orange', 0);
const STEEL = M('steel', 0);
const DARK = M('dark_metal', 0);
const GLASS = M('glass', 1);

// f1: own planform (review n1 #13: it cloned s2-air heavy_gunship's straight wing + twin booms/pods): a cranked
// delta with orange-tipped canards, a single broad navy fuselage with a big glazed nose, twin canted fins and buried
// twin engines. The delta's ridge and dihedral give the bank frames real light/shadow on each wing, not a squeeze.
const WING: WingStation[] = [
  { x: 0, le: 9, te: -15, t: 3.0 },
  { x: 9, le: 3, te: -15.5, t: 2.2 },
  { x: 17, le: -6, te: -16, t: 1.4 },
  { x: 25, le: -13.5, te: -17, t: 0.6 },
];
const CANARD: WingStation[] = [
  { x: 4, le: 15.5, te: 10.5, t: 0.8 },
  { x: 11.5, le: 11.4, te: 9.6, t: 0.3 },
];

export function glacierGunshipMesh(): Mesh {
  const m: Mesh = [];
  // cranked delta: navy inboard, hi-vis orange outer panel
  const inner = WING.filter((s) => s.x <= 17);
  const tip = WING.filter((s) => s.x >= 17);
  m.push(...wing(mirrorStations(inner), 1.4, { ...BODY_LT, ridge: 0.4, dihedral: 6 }));
  for (const s of [-1, 1]) {
    const st = tip.map((w) => ({ ...w, x: s * w.x }));
    m.push(...wing(s > 0 ? st : [...st].reverse(), 1.4, { ...HIVIS, ridge: 0.4, dihedral: 6 }));
  }
  // canards (orange) ahead of the wing root
  for (const s of [-1, 1]) {
    const st = CANARD.map((w) => ({ ...w, x: s * w.x }));
    m.push(...wing(s > 0 ? st : [...st].reverse(), 3.6, { ...HIVIS, ridge: 0.4 }));
  }
  // underwing beam projectors (lenses forward of the leading edge)
  for (const s of [-1, 1]) {
    m.push(...lathe([[-12, 1.2], [-2, 1.9], [4, 1.6]], 10, { ...DARK, cx: s * 13, cz: 1.0 }));
    m.push(...box(s * 13 - 1.4, 3.6, s * 13 + 1.4, 5.2, 0.6, 2.8, M('glass', 2)));
  }
  // broad armoured fuselage, pointed nose
  const body: P2[] = [[-4.6, -21], [4.6, -21], [7, -12], [7.4, 2], [6.4, 12], [4, 19], [0, 23], [-4, 19], [-6.4, 12], [-7.4, 2], [-7, -12]];
  m.push(...prism(body, 0.6, 6.8, { ...BODY, sideMat: M('navy_hull', -1), topScale: [0.72, 0.92], topShift: [0, -0.3] }));
  // lit dorsal ridge (upper-left bevel reads on the dark sea) and sensor block
  m.push(...box(-2.4, -17, 2.4, 6, 6.8, 8.6, { ...BODY_LT, bias: 1, topScale: [0.76, 0.95] }));
  m.push(...prism([[-2.2, -9], [2.2, -9], [2.2, -5], [-2.2, -5]], 8.6, 9.8, STEEL));
  // buried twin engines: steel rims and glowing nozzles at the tail
  for (const s of [-1, 1]) {
    m.push(...lathe([[-22.4, 1.8], [-21, 2.6], [-14, 2.8]], 14, { ...STEEL, cx: s * 3.2, cz: 3.6 }));
    m.push(...box(s * 3.2 - 1.3, -23.4, s * 3.2 + 1.3, -22.2, 2.2, 4.6, M('glass', 2)));
  }
  // big glazed nose and hi-vis nose band
  m.push(...prism([[-3.8, 8], [3.8, 8], [3.0, 15], [-3.0, 15]], 6.8, 9.4, { ...GLASS, topScale: [0.76, 0.82] }));
  m.push(...box(-4.4, 16, 4.4, 17.8, 4.8, 6.2, HIVIS));
  // twin canted fins with orange caps
  for (const s of [-1, 1]) {
    m.push(...prism([[s * 5.4, -10], [s * 6.6, -10], [s * 7.6, -20.5], [s * 6.2, -20.5]], 6.8, 12.4, { ...BODY_LT, topScale: [0.7, 0.9], topShift: [s * 1.2, 0] }));
    m.push(...prism([[s * 6.3, -17], [s * 7.5, -17], [s * 7.8, -20.5], [s * 6.5, -20.5]], 12.4, 13.4, HIVIS));
  }
  return m;
}

export const GLACIER_GUNSHIP_SPEC: RenderSpec = {
  w: 56, h: 50, ax: 28, ay: 25, persp: 0.016, coverage: 7, edgeStep: 1.4, noCrease: ['glass', 'livery_orange'], contrast: 'punchy', maxColours: 16,
};

export function glacierGunshipFrame(bank: number): { mesh: Mesh; decals: Decal[] } {
  const roll = (-bank * 22 * Math.PI) / 180; // q2: +1 drops the screen-right wing (moving right); f1: 22° (was 17°) on the new delta
  const c = Math.cos(roll), s = Math.sin(roll);
  const rp = (x: number, y: number, z: number): V3 => [x * c - (z - 2.5) * s, y, 2.5 + x * s + (z - 2.5) * c];
  return {
    mesh: rotY(glacierGunshipMesh(), roll, 2.5),
    decals: [{ at: rp(-1.6, 9.6, 9.4), on: 'glass', px: [[0, 0, 'glass', 3], [1, 0, 'glass', 3]] }],
  };
}
