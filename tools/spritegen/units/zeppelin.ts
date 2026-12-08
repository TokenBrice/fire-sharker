// Retrofit Zeppelin (enemy_retrofit_zeppelin / zeppelin_retrofit), Track L: heavy rigid dreadnought airship.
// Facing DOWN (+y = armored bow & command bridge, -y = braced tail fins). Target 80-110 px long (~60x98).
// Rigid ribbed ironclad envelope, 5 burnished brass girth rings, braced cruciform tail fins,
// twin heavy outboard engine pods, flanking armored gun gondolas + dorsal turret, panoramic bridge.
// Palette budget: navy_hull (5) + brass_bronze (5) + glass (3) + outline (1) <= 15 colours!

import { box, lathe, mirrorStations, ngon, prism, wing, type Mesh, type P2, type V3, type WingStation } from '../mesh.ts';
import type { Decal, RenderSpec } from '../render.ts';

const NAVY = { mat: 'naval_steel', bias: -1 };
const NAVY_LT = { mat: 'naval_steel', bias: 0 };
const NAVY_DK = { mat: 'naval_steel', bias: -2 };
const BRASS = { mat: 'brass_bronze' };
const GLASS = { mat: 'glass', bias: 1 };

/** Rigid tapered dreadnought envelope with curved longitudinal girder ribs and broad cylindrical light sweep. */
function ribbedZeppelinHull(profile: readonly P2[], ribs: number, rz: number, cz: number): Mesh {
  const out: Mesh = [];
  const segs = ribs * 2;
  const ring = (i: number, k: number): { p: V3; n: V3 } => {
    const [y, r0] = profile[i]!;
    const a = (Math.PI * k) / segs;
    const isRidge = (k % 2) === 0;
    const r = r0 * (isRidge ? 1.02 : 0.98);
    const c = Math.cos(a), s = Math.sin(a);
    const prev = profile[Math.max(0, i - 1)]!, next = profile[Math.min(profile.length - 1, i + 1)]!;
    const dr = next[1] - prev[1], dy = next[0] - prev[0] || 1e-6;
    const ny = -dr / dy;
    const ribTilt = isRidge ? 0.08 : -0.08;
    const nx = c + s * ribTilt;
    const nz = (s - c * ribTilt) / rz;
    const nl = Math.hypot(nx, ny, nz) || 1;
    return { p: [c * r, y, cz + s * r * rz], n: [nx / nl, ny / nl, nz / nl] };
  };

  for (let i = 0; i + 1 < profile.length; i++) {
    for (let k = 0; k < segs; k++) {
      const a = ring(i, k), b = ring(i, k + 1), c = ring(i + 1, k + 1), d = ring(i + 1, k);
      const bias = k % 4 === 1 ? -1 : 0;
      out.push({ p: [a.p, b.p, c.p], n: [a.n, b.n, c.n], mat: NAVY.mat, bias });
      out.push({ p: [a.p, c.p, d.p], n: [a.n, c.n, d.n], mat: NAVY.mat, bias });
    }
  }
  return out;
}

export function zeppelinMesh(): Mesh {
  const m: Mesh = [];

  const profile: P2[] = [
    [-45.5, 1.0],
    [-42.0, 5.8],
    [-37.0, 10.6],
    [-30.0, 14.8],
    [-21.0, 18.0],
    [-11.0, 19.8],
    [0.0, 20.5],
    [11.0, 20.0],
    [21.0, 18.6],
    [30.0, 15.6],
    [37.0, 11.2],
    [42.0, 6.2],
    [45.0, 2.0],
    [46.2, 0.4],
  ];
  m.push(...ribbedZeppelinHull(profile, 6, 0.78, 2.0));

  // Five riveted brass structural armor girth bands ringing the hull
  const bands: [number, number][] = [
    [-31.0, 14.7],
    [-16.0, 19.3],
    [0.0, 20.8],
    [16.0, 19.7],
    [31.0, 15.5],
  ];
  for (const [by, br] of bands) {
    m.push(...lathe([[by - 1.35, br], [by + 1.35, br]], 20, { ...BRASS, cz: 2.0, rz: 0.78, halfTop: true }));
  }

  // Dorsal structural keel walkway with lit centerline ridge
  m.push(...box(-2.8, -32, 2.8, 32, 17.2, 18.8, { ...NAVY_LT, topScale: [0.75, 0.96] }));
  for (const ry of [-24, -8, 8, 24]) {
    m.push(...box(-3.2, ry - 1.0, 3.2, ry + 1.0, 18.0, 19.4, BRASS));
  }

  // Sweeping braced brass & ironclad tail stabilizers
  const tailHalf: WingStation[] = [
    { x: 4.0, le: -28.0, te: -45.5, t: 2.0 },
    { x: 13.0, le: -31.5, te: -46.5, t: 1.6 },
    { x: 22.0, le: -36.0, te: -47.0, t: 1.2 },
    { x: 26.5, le: -39.5, te: -46.0, t: 0.8 },
  ];
  m.push(...wing(mirrorStations(tailHalf), 2.5, { ...BRASS, ridge: 0.35 }));
  const braceL: WingStation[] = [
    { x: -20.5, le: -36.5, te: -43.5, t: 1.4 },
    { x: -10.0, le: -32.0, te: -42.0, t: 1.8 },
  ];
  const braceR: WingStation[] = [
    { x: 10.0, le: -32.0, te: -42.0, t: 1.8 },
    { x: 20.5, le: -36.5, te: -43.5, t: 1.4 },
  ];
  m.push(...wing(braceL, 2.8, { ...NAVY, ridge: 0.4 }), ...wing(braceR, 2.8, { ...NAVY, ridge: 0.4 }));

  // Tall dorsal rudder fin
  m.push(
    ...prism(
      [[-1.8, -28.0], [1.8, -28.0], [2.0, -47.2], [-2.0, -47.2]],
      7.0,
      22.0,
      { ...BRASS, topScale: [0.5, 0.78], topShift: [0, -2.5] },
    ),
  );

  // Twin massive outboard engine pods on braced wing-pylons
  for (const side of [-1, 1] as const) {
    const px = side * 24.5;
    m.push(...box(Math.min(side * 18, px), -11.0, Math.max(side * 18, px), -3.5, 3.0, 5.6, BRASS));
    m.push(...box(Math.min(side * 18, px), 4.0, Math.max(side * 18, px), 9.0, 3.0, 5.2, NAVY_LT));
    m.push(
      ...lathe(
        [[-16.0, 1.4], [-13.0, 3.8], [-5.0, 4.4], [8.0, 4.4], [13.0, 3.6], [15.5, 1.5]],
        14,
        { ...NAVY_LT, cx: px, cz: 4.5, rz: 0.88 },
      ),
    );
    m.push(...lathe([[-1.5, 4.6], [2.5, 4.6]], 14, { ...BRASS, cx: px, cz: 4.5, rz: 0.88 }));
    m.push(...lathe([[9.5, 4.3], [12.0, 4.1]], 14, { ...BRASS, cx: px, cz: 4.5, rz: 0.88 }));
    m.push(...box(px - 1.2, -17.5, px + 1.2, -14.5, 3.6, 5.8, NAVY_DK));
    // Tapered sleek spinning brass prop disc in front of engine pod
    const propWing: WingStation[] = [
      { x: px - 5.2, le: 16.5, te: 15.5, t: 0.4 },
      { x: px, le: 16.9, te: 15.2, t: 0.8 },
      { x: px + 5.2, le: 16.5, te: 15.5, t: 0.4 },
    ];
    m.push(...wing(propWing, 4.5, { ...BRASS, bias: 1, ridge: 0.4 }));
  }

  // Beefy flanking armored gun gondolas / sponson blisters forward of engine pods
  for (const side of [-1, 1] as const) {
    const gx = side * 20.0;
    const fair: P2[] =
      side < 0
        ? [[-14.0, 16.0], [-22.5, 19.0], [-23.2, 26.5], [-18.5, 29.5], [-13.5, 27.5]]
        : [[14.0, 16.0], [13.5, 27.5], [18.5, 29.5], [23.2, 26.5], [22.5, 19.0]];
    m.push(...prism(fair, 2.5, 6.2, { ...NAVY_LT, topScale: 0.86 }));
    m.push(...prism(ngon(gx, 23.0, 3.8, 4.6, 10), 6.2, 8.8, { ...BRASS, topScale: 0.72 }));
    m.push(...box(gx - 1.7, 27.0, gx - 0.5, 33.0, 5.0, 6.2, NAVY_DK));
    m.push(...box(gx + 0.5, 27.0, gx + 1.7, 33.0, 5.0, 6.2, NAVY_DK));
  }

  // Prominent dorsal armored turret platform + twin heavy cannons mid-hull
  m.push(...prism(ngon(0, 0, 7.2, 7.2, 12), 17.5, 20.2, { ...BRASS, topScale: 0.86 }));
  m.push(...prism(ngon(0, -0.5, 5.4, 5.6, 10), 20.2, 23.5, { ...NAVY_LT, topScale: 0.74 }));
  m.push(...box(-2.4, 4.0, -1.0, 12.0, 21.2, 22.4, NAVY_DK));
  m.push(...box(1.0, 4.0, 2.4, 12.0, 21.2, 22.4, NAVY_DK));

  // Secondary aft dorsal gun blister
  m.push(...prism(ngon(0, -21, 4.4, 4.4, 10), 17.0, 20.0, { ...NAVY_LT, topScale: 0.75 }));
  m.push(...box(-1.5, -29.5, -0.4, -24.0, 18.0, 19.0, NAVY_DK));
  m.push(...box(0.4, -29.5, 1.5, -24.0, 18.0, 19.0, NAVY_DK));

  // Armored brass bow mooring cone + panoramic forward command bridge gondola
  m.push(...lathe([[42.5, 6.2], [46.0, 3.2], [48.2, 0.8]], 14, { ...BRASS, cz: 2.0, rz: 0.78, halfTop: true }));
  const bridge: P2[] = [
    [-7.8, 34.0], [7.8, 34.0], [8.4, 41.5], [5.8, 46.8], [-5.8, 46.8], [-8.4, 41.5],
  ];
  m.push(...prism(bridge, 6.0, 14.2, { ...NAVY_LT, topScale: [0.82, 0.84], topShift: [0, -0.4] }));
  const glass: P2[] = [
    [-6.2, 39.2], [6.2, 39.2], [4.8, 45.2], [-4.8, 45.2],
  ];
  m.push(...prism(glass, 12.6, 15.6, { ...GLASS, topScale: [0.86, 0.82] }));
  m.push(...box(-5.6, 37.6, 5.6, 39.4, 14.6, 16.0, BRASS));

  return m;
}

export const ZEPPELIN_SPEC: RenderSpec = {
  w: 64,
  h: 104,
  ax: 32,
  ay: 52,
  coverage: 7,
  edgeStep: 1.5,
  noCrease: ['glass', 'naval_steel'],
  contrast: 'punchy',
  maxColours: 16,
};

export function zeppelinFrame(): { mesh: Mesh; decals: Decal[] } {
  const decals: Decal[] = [
    { at: [-3.4, 41.6, 15.6], on: 'glass', px: [[0, 0, 'glass', 3], [1, 0, 'glass', 3], [2, 0, 'glass', 3], [0, 1, 'glass', 3]] },
  ];
  return { mesh: zeppelinMesh(), decals };
}
