// enemy_torpedo_bomber, Track L (v0.8 u3): very common twin-engine naval torpedo bomber, 40 px span, nose DOWN (+y).
// Pale ivory airframe with dark navy engine nacelles and anti-glare nose, yellow cowl rings and wingtip bands,
// a dark torpedo slung offset under the belly (shows beside the slim fuselage), single fin and tailplane.
// Deliberately unlike the scout fighter (single-engine amber) and the player (red): long straight wings, two
// engines, pale/navy two-tone. Frames: 16 directions (it turns to its velocity), 3 bank frames facing down, and a
// 4-frame spinning prop-disc overlay for the facing-down frames.

import { box, lathe, mirrorStations, prism, rotY, rotZ, wing, type Mesh, type P2, type WingStation } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { M } from './common.ts';

const SKIN = M('livery_ivory', 0);
const NAVY = M('navy_hull', -1);
const YEL = M('marking_yellow', 1);
const DARK = M('dark_metal', 0);

export const TORPEDO_NACELLES: [number, number][] = [[-8.6, 10.2], [8.6, 10.2]];

const WING: WingStation[] = [
  { x: 0, le: 5, te: -3.5, t: 1.6 },
  { x: 9, le: 5, te: -3.2, t: 1.4 },
  { x: 16, le: 4, te: -2.4, t: 1.0 },
  { x: 20, le: 3, te: -1.6, t: 0.6 },
];

export function torpedoBomberMesh(props: 'disc' | 'none' = 'disc'): Mesh {
  const m: Mesh = [];
  const inner = WING.filter((s) => s.x <= 16), tip = WING.filter((s) => s.x >= 16);
  m.push(...wing(mirrorStations(inner), 2.0, { ...SKIN, ridge: 0.3, dihedral: 4 }));
  for (const s of [-1, 1]) {
    const st = tip.map((w) => ({ ...w, x: s * w.x }));
    m.push(...wing(s > 0 ? st : [...st].reverse(), 2.0, { ...YEL, bias: 0, ridge: 0.3, dihedral: 4 }));
  }
  // torpedo, slung low and offset to starboard
  m.push(...lathe([[-6, 0.4], [-4.6, 1.3], [11, 1.4], [13, 0.8]], 10, { ...M('navy_hull', -1), cx: 3.4, cz: 0.4 }));
  m.push(...lathe([[12.6, 1.1], [14.2, 0.4]], 10, { ...M('steel', 1), cx: 3.4, cz: 0.4 }));
  // slim fuselage
  m.push(...lathe([[-15.5, 0.6], [-12, 1.6], [-2, 2.6], [8, 2.6], [13, 2.0], [15, 0.9]], 12, { ...SKIN, cz: 3.0, rz: 0.95 }));
  m.push(...lathe([[11, 2.25], [15.2, 0.8]], 12, { ...NAVY, cz: 3.05, rz: 0.95, halfTop: true }));
  m.push(...prism([[-1.4, 4], [1.4, 4], [1.2, 9.6], [-1.2, 9.6]], 4.6, 6.0, { ...M('glass', 1), topScale: [0.7, 0.85] }));
  // twin nacelles with yellow cowl rings
  for (const [nx, ny] of TORPEDO_NACELLES) {
    m.push(...lathe([[-6, 0.8], [-3, 2.0], [ny - 2.2, 2.4], [ny - 0.6, 2.2]], 12, { ...NAVY, cx: nx, cz: 3.2 }));
    m.push(...lathe([[ny - 0.8, 2.35], [ny + 0.2, 2.2]], 12, { ...YEL, cx: nx, cz: 3.2 }));
    m.push(...lathe([[ny, 0.9], [ny + 1.2, 0.3]], 8, { ...M('steel', 1), cx: nx, cz: 3.2 }));
    if (props === 'disc') m.push(...box(nx - 3.6, ny + 0.4, nx + 3.6, ny + 1.0, 3.0, 3.4, M('steel', -1)));
  }
  // tailplane and fin
  const tail: WingStation[] = [{ x: 0, le: -11.5, te: -15.5, t: 0.9 }, { x: 7, le: -12.4, te: -15.2, t: 0.6 }];
  m.push(...wing(mirrorStations(tail), 3.4, { ...SKIN, ridge: 0.3 }));
  m.push(...prism([[-0.6, -11], [0.6, -11], [0.6, -16.2], [-0.6, -16.2]], 4.4, 8.6, { ...NAVY, bias: 1, topScale: [0.6, 0.9] }));
  return m;
}

export const TORPEDO_BOMBER_SPEC: RenderSpec = {
  w: 46, h: 46, ax: 23, ay: 23, persp: 0.016, coverage: 7, edgeStep: 1.3, noCrease: ['glass', 'marking_yellow'], contrast: 'punchy', maxColours: 16,
};

/** Direction frame: turned clockwise by `rad` from facing down. */
export function torpedoBomberDir(rad: number): Mesh {
  return rotZ(torpedoBomberMesh(), rad);
}

export function torpedoBomberBank(bank: number): Mesh {
  return rotY(torpedoBomberMesh('none'), (bank * 17 * Math.PI) / 180, 3);
}

/** 4-frame spinning two-blade prop overlay for both nacelles (anchor matches the bank frames, facing down). */
export function torpedoBomberProps(frame: number): Mesh {
  const m: Mesh = [];
  TORPEDO_NACELLES.forEach(([nx, ny], i) => {
    const ph = (frame + i * 2) % 4;
    const span = ph % 2 === 0 ? 3.8 : 2.6;
    const lb = ph < 2 ? 2 : 0, rb = ph < 2 ? 0 : 2;
    const blade = (x0: number, x1: number, bias: number): P2[] => [[x0, ny + 0.5], [x1, ny + 0.5], [x1, ny + 1.3], [x0, ny + 1.3]];
    m.push(...prism(blade(nx - span, nx - 0.5, lb), 3.0, 3.6, { ...M('steel', lb - 1) }));
    m.push(...prism(blade(nx + 0.5, nx + span, rb), 3.0, 3.6, { ...M('steel', rb - 1) }));
    m.push(...box(nx - 0.6, ny + 0.2, nx + 0.6, ny + 1.6, 3.2, 4.2, DARK));
  });
  return m;
}

export const TORPEDO_BOMBER_PROP_SPEC: RenderSpec = { w: 46, h: 46, ax: 23, ay: 23, coverage: 6, castShadow: false, edgeStep: 10 };
