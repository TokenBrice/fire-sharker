// Heavy Gunship (enemy_heavy_gunship), Track L: armored twin-engine attack gunship.
// Facing DOWN (+y = armored nose & twin autocannons, -y = twin-fin tail). Target 48-56 px (~54x48).
// 3 bank frames (bm1, b0, bp1). Petrol-teal armored fuselage & swept gunship wings, tapered steel twin
// engine pods, underwing rocket pods, dorsal turret, vivid yellow trim, stepped cockpit & nose glazing.
// Palette budget: gunship_teal (5) + steel (4) + marking_yellow (2) + glass (3) + outline (1) <= 15 colours!

import { box, lathe, mirrorStations, ngon, prism, rotY, wing, type Mesh, type P2, type V3, type WingStation } from '../mesh.ts';
import type { Decal, RenderSpec } from '../render.ts';

const TEAL = { mat: 'gunship_slate', bias: -1 };
const TEAL_DK = { mat: 'dark_metal', bias: 0 };
const STEEL = { mat: 'steel', bias: 0 };
const STEEL_LT = { mat: 'naval_steel', bias: 0 };
const GLASS = { mat: 'glass', bias: 1 };
const YEL = { mat: 'livery_orange', bias: 0 };

/** Aggressive swept-taper armored gunship wing half-planform (52-55 px wingspan, nose DOWN = +y). */
const WING_HALF: readonly WingStation[] = [
  { x: 0, le: 8.5, te: -6.5, t: 2.8 },
  { x: 10, le: 7.8, te: -6.0, t: 2.4 },
  { x: 18, le: 5.2, te: -5.2, t: 1.8 },
  { x: 23.5, le: 2.0, te: -4.2, t: 1.2 },
  { x: 25.5, le: 0.0, te: -3.2, t: 0.7 },
];

function stationAt(st: readonly WingStation[], x: number): WingStation {
  for (let i = 0; i + 1 < st.length; i++) {
    const a = st[i]!, b = st[i + 1]!;
    if (x >= a.x && x <= b.x) {
      const t = (x - a.x) / (b.x - a.x);
      return { x, le: a.le + (b.le - a.le) * t, te: a.te + (b.te - a.te) * t, t: a.t + (b.t - a.t) * t };
    }
  }
  return st[st.length - 1]!;
}

function slice(st: readonly WingStation[], x0: number, x1: number): WingStation[] {
  return [stationAt(st, x0), ...st.filter((s) => s.x > x0 && s.x < x1), stationAt(st, x1)];
}

export function heavyGunshipMesh(): Mesh {
  const m: Mesh = [];

  // Swept armored gunship wings with vivid yellow identification stripes
  const bands: [number, number, { mat: string; bias?: number }][] = [
    [0, 18.2, TEAL],
    [18.2, 21.2, YEL],
    [21.2, 25.5, TEAL],
  ];
  for (const [x0, x1, mat] of bands) {
    const half = slice(WING_HALF, x0, x1);
    for (const t of wing(half, 1.0, { ...mat, dihedral: 4, ridge: 0.34 })) m.push(t);
    for (const t of wing(half.map((s) => ({ ...s, x: -s.x })).reverse(), 1.0, { ...mat, dihedral: 4, ridge: 0.34 })) m.push(t);
  }
  for (const side of [-1, 1] as const) {
    const s = (x: number) => side * x;
    const flap: P2[] = [[s(7), -5.8], [s(17), -5.0], [s(17), -2.4], [s(7), -3.0]];
    m.push(...prism(side > 0 ? flap : [...flap].reverse(), 1.2, 2.3, { ...TEAL, bias: -1 }));
  }

  // Swept horizontal tailplane + twin canted tail fins
  const tailHalf: WingStation[] = [
    { x: 0, le: -14.8, te: -20.5, t: 1.2 },
    { x: 8.0, le: -15.6, te: -20.8, t: 1.0 },
    { x: 11.6, le: -17.2, te: -20.4, t: 0.7 },
  ];
  m.push(...wing(mirrorStations(tailHalf), 2.2, { ...TEAL, ridge: 0.35 }));
  for (const fx of [-10.8, 10.8]) {
    m.push(...prism([[fx - 1.0, -15.6], [fx + 1.0, -15.6], [fx + 1.1, -21.4], [fx - 1.1, -21.4]], 2.8, 8.2, { ...TEAL, topScale: [0.65, 0.78] }));
    m.push(...box(fx - 0.8, -20.8, fx + 0.8, -18.8, 7.6, 8.6, YEL));
  }

  // Beefy faceted armored gunship fuselage
  const body: P2[] = [
    [-3.2, -20.6], [3.2, -20.6], [5.8, -12.0], [7.2, 2.5], [6.6, 13.5], [4.6, 18.8], [2.4, 21.2],
    [-2.4, 21.2], [-4.6, 18.8], [-6.6, 13.5], [-7.2, 2.5], [-5.8, -12.0],
  ];
  m.push(...prism(body, 0.4, 6.4, { ...TEAL, topScale: [0.76, 0.92], topShift: [0, -0.4] }));

  // Raised dorsal armor spine & engine air-scoop deck
  m.push(...box(-4.0, -11.0, 4.0, 5.5, 6.4, 8.2, { mat: 'gunship_slate', bias: 0, topScale: [0.82, 0.9] }));
  m.push(...box(-3.4, -15.5, 3.4, -11.0, 5.8, 7.0, TEAL_DK));

  // Compact aerodynamic twin steel engine nacelles (tapered cowls, bright spinners)
  for (const nx of [-13.0, 13.0]) {
    m.push(
      ...lathe(
        [[-7.0, 1.0], [-4.5, 2.4], [6.0, 2.8], [9.8, 2.3], [11.4, 1.0]],
        12,
        { ...STEEL, cx: nx, cz: 3.4, rz: 0.9 },
      ),
    );
    m.push(...box(nx - 0.9, -8.4, nx + 0.9, -6.2, 2.8, 4.4, TEAL_DK));
    m.push(...box(nx - 0.9, 10.6, nx + 0.9, 12.2, 2.8, 4.2, TEAL_DK));
    const propWing: WingStation[] = [
      { x: nx - 4.2, le: 12.3, te: 11.5, t: 0.4 },
      { x: nx, le: 12.6, te: 11.3, t: 0.7 },
      { x: nx + 4.2, le: 12.3, te: 11.5, t: 0.4 },
    ];
    m.push(...wing(propWing, 3.1, { ...STEEL_LT, ridge: 0.4 }));
    // Outboard ordnance rocket pod with bright orange warhead tip + forward autocannon barrel
    const rx = nx > 0 ? 18.0 : -18.0;
    m.push(...prism(ngon(rx, 4.0, 1.6, 3.8, 8), 1.8, 4.2, { ...TEAL_DK, topScale: 0.85 }));
    m.push(...box(rx - 1.0, 7.2, rx + 1.0, 9.2, 2.4, 3.8, YEL));
    m.push(...box(rx - 0.5, 9.0, rx + 0.5, 11.2, 2.6, 3.6, TEAL_DK));
  }

  // Prominent dorsal rotating armored steel gun turret + dark collar + twin heavy barrels
  m.push(...prism(ngon(0, -4.2, 4.9, 4.9, 12), 7.6, 8.6, TEAL_DK));
  m.push(...prism(ngon(0, -4.2, 4.3, 4.3, 12), 8.6, 11.4, { ...STEEL_LT, topScale: 0.72 }));
  m.push(...box(-1.8, -5.6, 0.2, -3.4, 11.4, 12.1, { ...STEEL_LT, bias: 1 }));
  m.push(...box(-1.9, -11.8, -0.7, -7.0, 9.2, 10.2, TEAL_DK));
  m.push(...box(0.7, -11.8, 1.9, -7.0, 9.2, 10.2, TEAL_DK));

  // Stepped armored cockpit canopy
  const canopy: P2[] = [
    [-3.8, 7.2], [3.8, 7.2], [3.2, 13.0], [-3.2, 13.0],
  ];
  m.push(...prism(canopy, 6.4, 9.6, { ...GLASS, topScale: [0.76, 0.8] }));
  m.push(...box(-3.6, 7.2, 3.6, 8.6, 9.0, 9.8, STEEL));

  // Glazed bombardier chin + twin heavy nose autocannons
  const noseGlass: P2[] = [
    [-3.2, 15.0], [3.2, 15.0], [2.4, 19.4], [-2.4, 19.4],
  ];
  m.push(...prism(noseGlass, 5.2, 7.8, { ...GLASS, topScale: [0.78, 0.78] }));
  m.push(...box(-2.6, 19.6, -1.2, 23.2, 3.0, 4.5, TEAL_DK));
  m.push(...box(1.2, 19.6, 2.6, 23.2, 3.0, 4.5, TEAL_DK));

  return m;
}

export const HEAVY_GUNSHIP_SPEC: RenderSpec = {
  w: 56,
  h: 48,
  ax: 28,
  ay: 24,
  persp: 0.018,
  coverage: 7,
  edgeStep: 1.5,
  noCrease: ['glass', 'livery_orange', 'naval_steel'],
  contrast: 'punchy',
  maxColours: 16,
};

export function heavyGunshipFrame(bank: number): { mesh: Mesh; decals: Decal[] } {
  const roll = (bank * 17 * Math.PI) / 180;
  const mesh = rotY(heavyGunshipMesh(), roll, 2.5);
  const c = Math.cos(roll), s = Math.sin(roll);
  const rp = (x: number, y: number, z: number): V3 => [x * c - (z - 2.5) * s, y, 2.5 + x * s + (z - 2.5) * c];
  const decals: Decal[] = [
    { at: rp(-1.6, 10.2, 9.6), on: 'glass', px: [[0, 0, 'glass', 3], [1, 0, 'glass', 3]] },
    { at: rp(-1.2, 17.0, 7.8), on: 'glass', px: [[0, 0, 'glass', 3], [1, 0, 'glass', 3]] },
  ];
  return { mesh, decals };
}
