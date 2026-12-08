// Red Blimp (enemy_red_blimp / blimp_red_carrier), Track L: plump barrage/supply airship.
// Facing DOWN (+y = nose/gondola forward, -y = tail fins). Target 44-56 logical px (~45x55).
// Soft rounded gas envelope with curved fabric panel gores, warm cream carrier insignia & bands,
// tucked teardrop engine pods, soft cruciform tail fins, and glazed nose gondola.
// Palette budget: blimp_oxide (5) + canvas_cream (3) + steel (4) + glass (3) + outline (1) <= 16 colours!

import { box, lathe, mirrorStations, ngon, prism, wing, type Mesh, type P2, type V3, type WingStation } from '../mesh.ts';
import type { Decal, RenderSpec } from '../render.ts';

const OXIDE = { mat: 'blimp_oxide' };
const CREAM = { mat: 'canvas_cream', bias: 1 };
const STEEL = { mat: 'steel' };
const GLASS = { mat: 'glass', bias: 1 };

/**
 * Plump teardrop gas envelope with soft longitudinal fabric gores (6 gores across upper hemisphere).
 * Smooth vertex normals give pillowy curvature and 1 px ramp-step gore seams (no black lines).
 */
function goreEnvelope(profile: readonly P2[], segs: number, goreCount: number, rz: number, cz: number): Mesh {
  const out: Mesh = [];
  const ring = (i: number, k: number): { p: V3; n: V3; a: number; y: number } => {
    const [y, r0] = profile[i]!;
    const a = (Math.PI * k) / segs;
    const goreWave = Math.abs(Math.sin(a * goreCount));
    const r = r0 * (0.97 + 0.04 * Math.pow(goreWave, 0.5));
    const c = Math.cos(a), s = Math.sin(a);
    const prev = profile[Math.max(0, i - 1)]!, next = profile[Math.min(profile.length - 1, i + 1)]!;
    const dr = next[1] - prev[1], dy = next[0] - prev[0] || 1e-6;
    const ny = -dr / dy;
    const goreSlope = Math.cos(a * goreCount) * Math.sign(Math.sin(a * goreCount) || 1) * 0.16;
    const nx = c - s * goreSlope;
    const nz = (s + c * goreSlope) / rz;
    const nl = Math.hypot(nx, ny, nz) || 1;
    return { p: [c * r, y, cz + s * r * rz], n: [nx / nl, ny / nl, nz / nl], a, y };
  };

  for (let i = 0; i + 1 < profile.length; i++) {
    const yMid = (profile[i]![0] + profile[i + 1]![0]) * 0.5;
    for (let k = 0; k < segs; k++) {
      const a = ring(i, k), b = ring(i, k + 1), c = ring(i + 1, k + 1), d = ring(i + 1, k);
      const aMid = (a.a + b.a) * 0.5;
      const isTrimBand = (yMid >= -15.5 && yMid <= -12.5) || (yMid >= 12.5 && yMid <= 15.5);
      const isSpine = Math.abs(aMid - Math.PI * 0.5) < 0.11 && Math.abs(yMid) > 6.5 && Math.abs(yMid) < 12.5;
      const goreDist = Math.abs(Math.sin(aMid * goreCount));
      const mat = isTrimBand || isSpine ? CREAM : OXIDE;
      const bias = isTrimBand || isSpine ? 1 : goreDist < 0.15 ? -1 : 0;
      out.push({ p: [a.p, b.p, c.p], n: [a.n, b.n, c.n], mat: mat.mat, bias });
      out.push({ p: [a.p, c.p, d.p], n: [a.n, c.n, d.n], mat: mat.mat, bias });
    }
  }
  return out;
}

export function redBlimpMesh(): Mesh {
  const m: Mesh = [];

  // Plump teardrop gas envelope (tail y=-24.2, max belly y=+2, nose y=+24)
  const profile: P2[] = [
    [-24.2, 0.8],
    [-22.2, 4.2],
    [-19.2, 7.8],
    [-15.5, 11.2],
    [-12.5, 13.4],
    [-8.0, 15.2],
    [-3.0, 16.4],
    [2.0, 16.6],
    [7.0, 16.0],
    [11.0, 14.4],
    [12.5, 13.4],
    [15.5, 11.2],
    [19.0, 7.8],
    [21.6, 4.6],
    [23.2, 2.0],
    [24.0, 0.4],
  ];
  m.push(...goreEnvelope(profile, 24, 6, 0.9, 1.5));

  // Two thin riveted steel girth rings framing the trim bands
  for (const ry of [-12.2, 12.2]) {
    m.push(...lathe([[ry - 0.65, 13.65], [ry + 0.65, 13.65]], 20, { ...STEEL, cz: 1.5, rz: 0.9, halfTop: true }));
  }

  // Nose mooring cap
  m.push(...lathe([[22.4, 3.8], [24.0, 2.2], [25.0, 0.6]], 12, { ...STEEL, cz: 1.5, rz: 0.9, halfTop: true }));

  // Softly rounded horizontal tail stabilizer fins with cream tip bands
  const finHalf: WingStation[] = [
    { x: 2.5, le: -15.5, te: -23.8, t: 1.4 },
    { x: 9.0, le: -16.8, te: -24.2, t: 1.1 },
    { x: 14.2, le: -18.8, te: -24.0, t: 0.8 },
    { x: 17.2, le: -20.8, te: -23.2, t: 0.5 },
  ];
  m.push(...wing(mirrorStations(finHalf), 1.8, { ...OXIDE, ridge: 0.4 }));
  const tipL: WingStation[] = [
    { x: -17.2, le: -20.8, te: -23.2, t: 0.6 },
    { x: -14.0, le: -18.7, te: -24.0, t: 0.9 },
  ];
  const tipR: WingStation[] = [
    { x: 14.0, le: -18.7, te: -24.0, t: 0.9 },
    { x: 17.2, le: -20.8, te: -23.2, t: 0.6 },
  ];
  m.push(...wing(tipL, 1.85, { ...CREAM, ridge: 0.4 }), ...wing(tipR, 1.85, { ...CREAM, ridge: 0.4 }));

  // Dorsal vertical tail fin
  m.push(
    ...prism(
      [[-1.1, -15.5], [1.1, -15.5], [1.3, -24.8], [-1.3, -24.8]],
      4.0,
      14.5,
      { ...OXIDE, topScale: [0.55, 0.72], topShift: [0, -1.4] },
    ),
  );
  m.push(...box(-0.9, -24.4, 0.9, -21.8, 13.8, 15.0, CREAM));

  // Twin tucked teardrop outboard engine pods (steel body + cream prop arc)
  for (const side of [-1, 1] as const) {
    const px = side * 18.0;
    m.push(...box(Math.min(side * 14, px), -1.0, Math.max(side * 14, px), 2.8, 2.5, 4.4, STEEL));
    m.push(
      ...lathe(
        [[-5.2, 1.0], [-3.2, 2.6], [2.5, 2.8], [5.2, 2.1], [6.4, 0.9]],
        12,
        { ...STEEL, cx: px, cz: 3.4, rz: 0.9 },
      ),
    );
    m.push(...box(px - 3.6, 6.2, px + 3.6, 7.1, 3.2, 3.9, CREAM));
  }

  // Rounded forward command gondola with panoramic bridge glazing
  const gondola: P2[] = [
    [-5.0, 18.0], [5.0, 18.0], [5.4, 22.8], [3.6, 26.8], [0, 27.6], [-3.6, 26.8], [-5.4, 22.8],
  ];
  m.push(...prism(gondola, 0.8, 6.4, { ...STEEL, topScale: [0.84, 0.86], topShift: [0, -0.4] }));
  const bridgeGlass: P2[] = [
    [-3.8, 22.6], [3.8, 22.6], [3.0, 26.2], [-3.0, 26.2],
  ];
  m.push(...prism(bridgeGlass, 5.4, 7.6, { ...GLASS, topScale: [0.82, 0.8] }));

  // Crisp supply carrier roundel medallion on top of the envelope
  m.push(...prism(ngon(0, 0.5, 5.8, 5.8, 16), 16.0, 16.5, CREAM));
  m.push(...prism(ngon(0, 0.5, 4.0, 4.0, 14), 16.5, 16.9, { ...OXIDE, bias: -1 }));
  m.push(...box(-2.8, -0.4, 2.8, 1.4, 16.9, 17.3, CREAM));
  m.push(...box(-0.9, -2.3, 0.9, 3.3, 16.9, 17.3, CREAM));

  return m;
}

export const RED_BLIMP_SPEC: RenderSpec = {
  w: 48,
  h: 60,
  ax: 24,
  ay: 30,
  coverage: 7,
  edgeStep: 1.8,
  noCrease: ['glass', 'blimp_oxide', 'canvas_cream', 'steel'],
  contrast: 'punchy',
  maxColours: 16,
};

export function redBlimpFrame(): { mesh: Mesh; decals: Decal[] } {
  const decals: Decal[] = [
    { at: [-1.8, 24.0, 7.6], on: 'glass', px: [[0, 0, 'glass', 3], [1, 0, 'glass', 3]] },
  ];
  return { mesh: redBlimpMesh(), decals };
}
