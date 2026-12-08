// Player aircraft (balanced airframe), Track L: an original single-seat low-wing propeller fighter in red livery.
// Big round radial cowl, short tapered wings with rounded tips and yellow tip bands, bubble canopy, tall fin.
// Nose UP (-y). Rendered at five roll angles; weak perspective makes the raised wing read larger.

import { lathe, mirrorStations, prism, rotY, wing, box, type Mesh, type WingStation } from '../mesh.ts';
import type { Decal, RenderSpec } from '../render.ts';

const RED = { mat: 'livery_red' };
const YEL = { mat: 'marking_yellow' };
const DARK = { mat: 'dark_metal' };
const GLASS = { mat: 'glass' };

/** Right-half wing planform (x ≥ 0), leading edge forward (negative y). */
const WING: readonly WingStation[] = [
  { x: 0, le: -6.5, te: 3, t: 1.6 },
  { x: 5, le: -6.2, te: 2.6, t: 1.5 },
  { x: 10, le: -5.6, te: 1.8, t: 1.2 },
  { x: 13.5, le: -5.0, te: 0.9, t: 1.0 },
  { x: 15.6, le: -4.2, te: 0.1, t: 0.8 },
  { x: 16.7, le: -3.2, te: -0.7, t: 0.6 },
  { x: 17, le: -2.2, te: -1.3, t: 0.4 },
];

/** Linear interpolation of the planform at span x. */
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

function wingPanels(): Mesh {
  const dihedral = 5, z = -0.6;
  const parts: [number, number, typeof RED][] = [[0, 11.5, RED], [11.5, 13.6, YEL], [13.6, 17, RED]];
  const out: Mesh = [];
  for (const [x0, x1, m] of parts) {
    const half = slice(WING, x0, x1);
    out.push(...wing(half, z, { ...m, dihedral, ridge: 0.26 }));
    out.push(...wing(half.map((s) => ({ ...s, x: -s.x })).reverse(), z, { ...m, dihedral, ridge: 0.26 }));
  }
  return out;
}

export function playerMesh(): Mesh {
  const m: Mesh = [];
  // fuselage: spinner, cowl, body, tail cone (oval section)
  m.push(...lathe([[-16, 0.2], [-15.4, 1.4], [-14.6, 2.0]], 10, { ...YEL, rz: 1 }));
  m.push(...lathe([[-14.6, 3.4], [-13.8, 4.1], [-12, 4.3], [-10.6, 4.1]], 12, { ...RED, rz: 0.85 }));
  m.push(...lathe([[-10.6, 3.7], [-6, 3.3], [-2, 3.1], [2, 2.8], [5.5, 2.2]], 12, { ...RED, rz: 0.85 }));
  m.push(...lathe([[5.5, 2.2], [7.2, 1.9]], 12, { ...YEL, rz: 0.85 }));
  m.push(...lathe([[7.2, 1.9], [10, 1.4], [13.6, 0.8], [14.5, 0.3]], 12, { ...RED, rz: 0.85 }));
  m.push(...wingPanels());
  // tailplane
  const tail: WingStation[] = [
    { x: 0, le: 9.6, te: 13.6, t: 0.5 },
    { x: 4, le: 10.1, te: 13.3, t: 0.45 },
    { x: 6.2, le: 11.0, te: 12.8, t: 0.35 },
    { x: 6.8, le: 11.8, te: 12.6, t: 0.3 },
  ];
  m.push(...wing(mirrorStations(tail), 0.4, { ...RED, ridge: 0.3 }));
  // fin: thin, tall, swept
  m.push(...prism([[-0.6, 7.5], [0.6, 7.5], [0.6, 14.2], [-0.6, 14.2]], 0, 5.2, { ...RED, topScale: [0.6, 0.55], topShift: [0, 2.2] }));
  // bubble canopy
  m.push(...lathe([[-5.6, 0.2], [-4.6, 1.3], [-2.6, 1.7], [-0.2, 1.6], [1.6, 1.1], [2.8, 0.3]], 10, { ...GLASS, cz: 2.5, rz: 1.0, halfTop: true }));
  // radial engine face (dark ring inside the cowl lip) and wing cannons
  m.push(...lathe([[-14.9, 3.3], [-14.6, 3.3]], 12, { ...DARK, rz: 0.85 }));
  m.push(...box(-8, -7.6, -7, -5, -0.3, 0.9, DARK));
  m.push(...box(7, -7.6, 8, -5, -0.3, 0.9, DARK));
  return m;
}

export const PLAYER_SPEC: RenderSpec = { w: 36, h: 32, ax: 18, ay: 16, persp: 0.03, coverage: 7, noCrease: ['glass'], contrast: 'punchy', maxColours: 16 };

/** Bank index (-2..2) → roll. Negative drops the left wing (matches today's BankIdx, left wing foreshortened). */
export function playerFrame(bank: number): { mesh: Mesh; decals: Decal[] } {
  const roll = (bank * 19 * Math.PI) / 180;
  const mesh = rotY(playerMesh(), roll, 0);
  const c = Math.cos(roll), s = Math.sin(roll);
  const rp = (x: number, y: number, z: number): [number, number, number] => [x * c - z * s, y, x * s + z * c];
  const decals: Decal[] = [
    // canopy glint (2 px, vertical) on the lit front-left of the bubble
    { at: rp(-0.7, -3.6, 4.0), on: 'glass', px: [[0, 0, 'glass', 3], [0, 1, 'glass', 3]] },
  ];
  return { mesh, decals };
}
