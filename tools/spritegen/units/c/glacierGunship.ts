// enemy_glacier_gunship, Track L (v0.8 u3): heavy arctic gunship, ~52x46, nose DOWN (+y). Dark navy armoured body
// (reads hard against snow and ice), high-visibility orange wingtips, tail and nose band, twin turbofan pods
// flanking the spine, broad straight wings with twin underwing beam projectors (glowing glass lenses).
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

const WING: WingStation[] = [
  { x: 0, le: 6, te: -7, t: 2.6 },
  { x: 14, le: 5.5, te: -6, t: 2.0 },
  { x: 20, le: 5, te: -5.4, t: 1.6 },
  { x: 24.5, le: 4.4, te: -4.6, t: 1.0 },
];

export function glacierGunshipMesh(): Mesh {
  const m: Mesh = [];
  // wings: navy inboard, hi-vis orange tips
  const inner = WING.filter((s) => s.x <= 20);
  const tip = WING.filter((s) => s.x >= 20);
  m.push(...wing(mirrorStations(inner), 1.2, { ...BODY_LT, ridge: 0.35, dihedral: 3 }));
  for (const s of [-1, 1]) {
    const st = tip.map((w) => ({ ...w, x: s * w.x }));
    m.push(...wing(s > 0 ? st : [...st].reverse(), 1.2, { ...HIVIS, ridge: 0.35, dihedral: 3 }));
  }
  // underwing beam projectors (lenses forward of the leading edge)
  for (const s of [-1, 1]) {
    m.push(...lathe([[-2, 1.4], [6, 2.0], [9, 1.6]], 10, { ...DARK, cx: s * 15, cz: 1.0 }));
    m.push(...box(s * 15 - 1.4, 8.6, s * 15 + 1.4, 10.2, 0.6, 2.8, M('glass', 2)));
  }
  // armoured fuselage
  const body: P2[] = [[-3.5, -21], [3.5, -21], [6, -12], [7, 4], [6, 14], [3.4, 20], [0, 22], [-3.4, 20], [-6, 14], [-7, 4], [-6, -12]];
  m.push(...prism(body, 0.6, 6.4, { ...BODY, sideMat: M('navy_hull', -1), topScale: [0.74, 0.92], topShift: [0, -0.3] }));
  // twin turbofan pods flanking the spine
  for (const s of [-1, 1]) {
    m.push(...lathe([[-16, 2.4], [-13, 3.4], [2, 3.4], [5, 2.6]], 14, { ...BODY_LT, cx: s * 8.6, cz: 4.6 }));
    m.push(...lathe([[4.4, 2.7], [5.6, 2.2]], 14, { ...HIVIS, cx: s * 8.6, cz: 4.6 }));
    m.push(...lathe([[-16.6, 1.8], [-15.8, 2.2]], 14, { ...STEEL, cx: s * 8.6, cz: 4.6 }));
  }
  // dorsal spine, sensor dome
  m.push(...box(-2.6, -16, 2.6, 2, 6.4, 8.2, { ...BODY_LT, topScale: [0.8, 0.94] }));
  m.push(...prism([[-2.4, -8], [2.4, -8], [2.4, -4], [-2.4, -4]], 8.2, 9.4, STEEL));
  // canopy and hi-vis nose band
  m.push(...prism([[-3.4, 6], [3.4, 6], [2.8, 12.4], [-2.8, 12.4]], 6.4, 9.2, { ...GLASS, topScale: [0.76, 0.8] }));
  m.push(...box(-4.2, 14, 4.2, 16, 4.6, 6.0, HIVIS));
  // T-tail: orange fin cap and tailplane tips
  const tail: WingStation[] = [{ x: 0, le: -16, te: -21.5, t: 1.2 }, { x: 11, le: -17.2, te: -21.2, t: 0.8 }];
  m.push(...wing(mirrorStations(tail), 3.2, { ...BODY_LT, ridge: 0.35 }));
  for (const s of [-1, 1]) m.push(...box(s * 11.6 - 1.4, -21.2, s * 11.6 + 1.4, -17, 3.2, 4.4, HIVIS));
  m.push(...prism([[-0.9, -14.6], [0.9, -14.6], [1.0, -22], [-1.0, -22]], 6.4, 12.2, { ...HIVIS, topScale: [0.7, 0.85] }));
  return m;
}

export const GLACIER_GUNSHIP_SPEC: RenderSpec = {
  w: 56, h: 50, ax: 28, ay: 25, persp: 0.016, coverage: 7, edgeStep: 1.4, noCrease: ['glass', 'livery_orange'], contrast: 'punchy', maxColours: 16,
};

export function glacierGunshipFrame(bank: number): { mesh: Mesh; decals: Decal[] } {
  const roll = (-bank * 17 * Math.PI) / 180; // q2: +1 drops the screen-right wing (moving right)
  const c = Math.cos(roll), s = Math.sin(roll);
  const rp = (x: number, y: number, z: number): V3 => [x * c - (z - 2.5) * s, y, 2.5 + x * s + (z - 2.5) * c];
  return {
    mesh: rotY(glacierGunshipMesh(), roll, 2.5),
    decals: [{ at: rp(-1.4, 8.4, 9.2), on: 'glass', px: [[0, 0, 'glass', 3], [1, 0, 'glass', 3]] }],
  };
}
