// Super Bomber (enemy_super_bomber), Track L: 4-engine twin-boom flying fortress.
// Facing DOWN (+y = glazed nose forward, -y = twin-boom tailplane). Target 72-100 px wingspan (~92x68).
// 3 bank frames (bm1, b0, bp1) + 4-frame spinning prop disc overlay set (prop_0..prop_3).
// Palette budget: bomber_tan (5) + olive (5) + marking_yellow (2) + glass (3) + outline (1) <= 16 colours!

import { box, lathe, mirrorStations, ngon, prism, rotY, wing, type Mesh, type P2, type V3, type WingStation } from '../mesh.ts';
import type { Decal, RenderSpec } from '../render.ts';

const TAN = { mat: 'bomber_tan' };
const TAN_LT = { mat: 'bomber_tan', bias: 1 };
const OLIVE = { mat: 'armor_khaki' };
const OLIVE_LT = { mat: 'armor_khaki', bias: 1 };
const OLIVE_DK = { mat: 'armor_khaki', bias: -2 };
const GLASS = { mat: 'glass', bias: 1 };
const YEL = { mat: 'marking_yellow', bias: 1 };

/** Right-half swept heavy wing planform with gracefully tapered rounded bomber tips (leading edge = +y). */
const WING_HALF: readonly WingStation[] = [
  { x: 0, le: 13.5, te: -8.5, t: 3.4 },
  { x: 14, le: 12.2, te: -8.0, t: 3.0 },
  { x: 26, le: 8.8, te: -7.5, t: 2.4 },
  { x: 36, le: 4.6, te: -6.8, t: 1.8 },
  { x: 42.5, le: 1.2, te: -5.6, t: 1.3 },
  { x: 45.2, le: -1.0, te: -4.2, t: 0.8 },
  { x: 46.2, le: -2.0, te: -3.2, t: 0.5 },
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

/** Four engine nacelle centers [x, noseY, tailY, radius]. */
export const SUPER_BOMBER_NACELLES: readonly (readonly [number, number, number, number])[] = [
  [-29.5, 14.5, -6.5, 2.9],
  [-16.0, 17.8, -9.5, 3.5],
  [16.0, 17.8, -9.5, 3.5],
  [29.5, 14.5, -6.5, 2.9],
];

function wingPanels(): Mesh {
  const out: Mesh = [];
  const z = 1.0, dihedral = 3;
  const bands: [number, number, { mat: string; bias?: number }][] = [
    [0, 33.5, TAN],
    [33.5, 37.0, YEL],
    [37.0, 39.8, OLIVE],
    [39.8, 46.2, TAN],
  ];
  for (const [x0, x1, mat] of bands) {
    const half = slice(WING_HALF, x0, x1);
    out.push(...wing(half, z, { ...mat, dihedral, ridge: 0.35 }));
    out.push(...wing(half.map((s) => ({ ...s, x: -s.x })).reverse(), z, { ...mat, dihedral, ridge: 0.35 }));
  }
  for (const side of [-1, 1] as const) {
    const s = (x: number) => side * x;
    const flap1: P2[] = [[s(7), -7.6], [s(13.5), -7.4], [s(13.5), -4.4], [s(7), -4.6]];
    const flap2: P2[] = [[s(19.5), -7.2], [s(27), -6.8], [s(27), -4.0], [s(19.5), -4.4]];
    out.push(...prism(side > 0 ? flap1 : [...flap1].reverse(), 1.2, 2.4, { ...TAN, bias: -1 }));
    out.push(...prism(side > 0 ? flap2 : [...flap2].reverse(), 1.5, 2.6, { ...TAN, bias: -1 }));
  }
  return out;
}

export function superBomberMesh(includeStaticProps = true): Mesh {
  const m: Mesh = [];

  m.push(...wingPanels());

  // Twin heavy olive tail booms running aft from inner nacelles
  for (const bx of [-16.0, 16.0]) {
    m.push(
      ...lathe(
        [[-30.0, 1.4], [-26.5, 2.3], [-16.0, 2.7], [-8.0, 3.2]],
        12,
        { ...OLIVE, cx: bx, cz: 3.0, rz: 0.85 },
      ),
    );
  }

  // Wide horizontal tailplane bridging the twin booms
  const tailHalf: WingStation[] = [
    { x: 0, le: -24.2, te: -30.5, t: 1.4 },
    { x: 16.0, le: -24.5, te: -30.8, t: 1.3 },
    { x: 21.0, le: -25.8, te: -30.2, t: 0.9 },
  ];
  m.push(...wing(mirrorStations(tailHalf), 2.8, { ...TAN, ridge: 0.35 }));
  m.push(...box(-14.0, -30.4, 14.0, -28.2, 3.0, 3.9, { ...TAN, bias: -1 }));

  // Twin tall vertical tail fins atop the boom tips (with vivid yellow caps)
  for (const bx of [-16.0, 16.0]) {
    m.push(
      ...prism(
        [[bx - 1.4, -22.2], [bx + 1.4, -22.2], [bx + 1.5, -32.2], [bx - 1.5, -32.2]],
        3.8,
        12.5,
        { ...OLIVE, topScale: [0.6, 0.72], topShift: [0, -1.5] },
      ),
    );
    m.push(...box(bx - 1.0, -31.5, bx + 1.0, -28.8, 11.8, 13.0, YEL));
  }

  // Four radial engine nacelles extending cleanly ahead of wing leading edge
  for (const [nx, nyFront, nyRear, nr] of SUPER_BOMBER_NACELLES) {
    m.push(
      ...lathe(
        [[nyRear, nr * 0.45], [nyRear + 3.5, nr * 0.92], [nyFront - 2.8, nr], [nyFront - 0.5, nr * 0.92]],
        12,
        { ...OLIVE, cx: nx, cz: 3.2, rz: 0.88 },
      ),
    );
    m.push(
      ...lathe(
        [[nyFront - 1.2, nr * 0.92], [nyFront + 0.4, nr * 0.78], [nyFront + 1.2, 1.3], [nyFront + 2.3, 0.4]],
        12,
        { ...TAN_LT, cx: nx, cz: 3.2, rz: 0.88 },
      ),
    );
    m.push(...box(nx - 1.0, nyRear + 2.0, nx + 1.0, nyRear + 6.5, 5.2, 6.6, OLIVE_DK));
    if (includeStaticProps) {
      const propWing: WingStation[] = [
        { x: nx - 4.4, le: nyFront + 2.0, te: nyFront + 1.2, t: 0.4 },
        { x: nx, le: nyFront + 2.3, te: nyFront + 1.0, t: 0.7 },
        { x: nx + 4.4, le: nyFront + 2.0, te: nyFront + 1.2, t: 0.4 },
      ];
      m.push(...wing(propWing, 3.0, { ...TAN_LT, ridge: 0.4 }));
    }
  }

  // Heavy central fuselage
  m.push(
    ...lathe(
      [
        [-22.0, 1.6],
        [-19.0, 3.8],
        [-13.5, 5.6],
        [-4.0, 6.8],
        [10.0, 7.0],
        [20.0, 6.4],
        [26.0, 5.0],
        [30.5, 2.8],
        [32.5, 0.8],
      ],
      16,
      { ...TAN, cz: 2.5, rz: 0.92 },
    ),
  );
  m.push(...box(-4.2, -11.0, 4.2, -3.0, 7.6, 9.2, { ...OLIVE, topScale: [0.85, 0.92] }));
  m.push(...box(-4.5, 4.0, 4.5, 12.5, 7.8, 9.4, { ...OLIVE, topScale: [0.85, 0.92] }));

  // Tail gunner glazed blister
  m.push(...lathe([[-22.4, 0.6], [-20.6, 2.1], [-18.8, 2.2]], 10, { ...GLASS, cz: 4.5, rz: 0.9, halfTop: true }));

  // Prominent dorsal twin-gun turret
  m.push(...prism(ngon(0, -1.0, 4.6, 4.6, 12), 8.2, 10.2, { ...OLIVE, topScale: 0.85 }));
  m.push(...prism(ngon(0, -1.0, 3.6, 3.8, 10), 10.2, 13.0, { ...TAN_LT, topScale: 0.72 }));
  m.push(...box(-1.8, -9.5, -0.7, -3.5, 11.2, 12.3, OLIVE_DK));
  m.push(...box(0.7, -9.5, 1.8, -3.5, 11.2, 12.3, OLIVE_DK));

  // Stepped flight-deck cockpit canopy
  m.push(
    ...prism(
      [[-4.4, 13.0], [4.4, 13.0], [4.0, 19.2], [-4.0, 19.2]],
      8.0,
      11.4,
      { ...GLASS, topScale: [0.76, 0.78] },
    ),
  );
  m.push(...box(-4.0, 13.0, 4.0, 14.5, 10.5, 11.8, OLIVE));

  // Iconic bombardier greenhouse nose
  m.push(
    ...lathe(
      [[22.5, 5.4], [26.5, 4.8], [30.0, 3.2], [32.0, 1.2]],
      12,
      { ...GLASS, cz: 3.4, rz: 0.9, halfTop: true },
    ),
  );
  m.push(...lathe([[22.0, 5.6], [23.6, 5.5]], 12, { ...OLIVE_LT, cz: 3.4, rz: 0.9, halfTop: true }));
  m.push(...box(-1.9, 30.8, -0.9, 34.4, 3.0, 4.2, OLIVE_DK));
  m.push(...box(0.9, 30.8, 1.9, 34.4, 3.0, 4.2, OLIVE_DK));

  return m;
}

export const SUPER_BOMBER_SPEC: RenderSpec = {
  w: 96,
  h: 72,
  ax: 48,
  ay: 36,
  persp: 0.015,
  coverage: 7,
  edgeStep: 1.6,
  noCrease: ['glass', 'marking_yellow'],
  contrast: 'punchy',
  maxColours: 16,
};

/** Bank index (-1, 0, +1) -> roll around Y (17 deg for unmistakable banking silhouette). */
export function superBomberFrame(bank: number): { mesh: Mesh; decals: Decal[] } {
  const roll = (bank * 17 * Math.PI) / 180;
  const mesh = rotY(superBomberMesh(true), roll, 2.5);
  const c = Math.cos(roll), s = Math.sin(roll);
  const rp = (x: number, y: number, z: number): V3 => [x * c - (z - 2.5) * s, y, 2.5 + x * s + (z - 2.5) * c];
  const decals: Decal[] = [
    { at: rp(-2.2, 16.0, 11.4), on: 'glass', px: [[0, 0, 'glass', 3], [1, 0, 'glass', 3]] },
    { at: rp(-2.2, 26.8, 7.6), on: 'glass', px: [[0, 0, 'glass', 3], [1, 0, 'glass', 3], [0, 1, 'glass', 3]] },
  ];
  return { mesh, decals };
}

/**
 * 4-frame spinning prop disc overlay covering all 4 nacelles (anchored at 48, 36 to match b0).
 */
export function superBomberPropFrame(frameIdx: number): Mesh {
  const m: Mesh = [];
  for (let i = 0; i < SUPER_BOMBER_NACELLES.length; i++) {
    const [nx, nyFront] = SUPER_BOMBER_NACELLES[i]!;
    const phase = (frameIdx + i) % 4;
    const py = nyFront + 1.8;
    m.push(...box(nx - 1.1, py - 0.8, nx + 1.1, py + 0.9, 3.0, 4.4, OLIVE_DK));
    const leftBias = phase === 0 || phase === 1 ? 2 : 0;
    const rightBias = phase === 2 || phase === 3 ? 2 : 0;
    const span = phase % 2 === 0 ? 5.2 : 4.2;
    m.push(...box(nx - span, py - 0.6, nx - 1.0, py + 0.8, 3.2, 4.0, { ...TAN, bias: leftBias }));
    m.push(...box(nx + 1.0, py - 0.6, nx + span, py + 0.8, 3.2, 4.0, { ...TAN, bias: rightBias }));
  }
  return m;
}

export const SUPER_BOMBER_PROP_SPEC: RenderSpec = {
  w: 96,
  h: 72,
  ax: 48,
  ay: 36,
  coverage: 6,
  castShadow: false,
  edgeStep: 10,
};
