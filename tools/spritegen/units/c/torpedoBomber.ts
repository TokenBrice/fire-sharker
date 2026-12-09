// enemy_torpedo_bomber, Track L (v0.8 u3): very common twin-engine naval torpedo bomber, 40 px span, nose DOWN (+y).
// Pale ivory airframe with dark navy engine nacelles and anti-glare nose, yellow cowl rings and wingtip bands,
// a dark torpedo slung offset under the belly (shows beside the slim fuselage), single fin and tailplane.
// Deliberately unlike the scout fighter (single-engine amber) and the player (red): long straight wings, two
// engines, pale/navy two-tone. Frames: 16 directions (it turns to its velocity), 3 bank frames facing down, and a
// 4-frame spinning prop-disc overlay for the facing-down frames.

import { box, lathe, mirrorStations, prism, quad, rotY, rotZ, wing, type MatOpts, type Mesh, type P2, type V3, type WingStation } from '../../mesh.ts';
import { OUTLINE_HEX, RAMPS, type Frame, type RenderSpec } from '../../render.ts';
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

/**
 * f1: a chordwise band lying on the wing() surface (same ridge, dihedral and thickness), raised a hair so it wins the
 * depth test. f0..f1 are chord fractions from the leading edge (0) to the trailing edge (1).
 */
function wingBand(stations: readonly WingStation[], z: number, f0: number, f1: number, m: MatOpts, ridge: number, dihedral: number): Mesh {
  const dh = Math.tan((dihedral * Math.PI) / 180);
  const at = (s: WingStation, f: number): V3 => {
    const h = f <= ridge ? s.t * (f / ridge) : s.t * ((1 - f) / (1 - ridge));
    return [s.x, s.le + (s.te - s.le) * f, z + Math.abs(s.x) * dh + h + 0.04];
  };
  const fs = [f0, ...(ridge > f0 && ridge < f1 ? [ridge] : []), f1];
  const out: Mesh = [];
  for (let i = 0; i + 1 < stations.length; i++) {
    const a = stations[i]!, b = stations[i + 1]!;
    for (let k = 0; k + 1 < fs.length; k++) out.push(...quad(at(a, fs[k]!), at(b, fs[k]!), at(b, fs[k + 1]!), at(a, fs[k + 1]!), m));
  }
  return out;
}

export function torpedoBomberMesh(props: 'disc' | 'none' = 'disc'): Mesh {
  const m: Mesh = [];
  const inner = WING.filter((s) => s.x <= 16), tip = WING.filter((s) => s.x >= 16);
  m.push(...wing(mirrorStations(inner), 2.0, { ...SKIN, ridge: 0.3, dihedral: 4 }));
  // f1: wing shading (review n1 #6): a lit 2-px leading-edge strip, a darker trailing third, and a dark wing-walk
  // stripe beside each wing root so the pale wing keeps its form on snow and does not read as one flat ivory plank.
  const mi = mirrorStations(inner);
  m.push(...wingBand(mi, 2.0, 0, 0.24, { ...SKIN, bias: 2 }, 0.3, 4));
  m.push(...wingBand(mi, 2.0, 0.62, 1, { ...SKIN, bias: -2 }, 0.3, 4));
  for (const s of [-1, 1]) {
    const walk: WingStation[] = [{ ...WING[0]!, x: s * 3.0 }, { ...WING[0]!, x: s * 4.6 }];
    m.push(...wingBand(s > 0 ? walk : [...walk].reverse(), 2.0, 0.08, 0.92, M('navy_hull', -1), 0.3, 4));
  }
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
// q2: props are an animated overlay in game (V8_UNIT_RIGS.enemy_torpedo_bomber.props), so the hull frames carry none.
export function torpedoBomberDir(rad: number): Mesh {
  return rotZ(torpedoBomberMesh('none'), rad);
}

/** q2: roll for a bank step; +1 drops the screen-right wing (moving right), as the renderer's rig.bank expects. */
export const bankRoll = (bank: number): number => (-bank * 20 * Math.PI) / 180; // q2: 20° (was 17°): reads at 1x; 24° turned the right bank dull grey

export function torpedoBomberBank(bank: number): Mesh {
  return rotY(torpedoBomberMesh('none'), bankRoll(bank), 3);
}

/** q2: prop overlay frame `f` for a direction (rad) or a bank step, matching the hull frame it is drawn over. */
export function torpedoBomberPropsFor(f: number, pose: { rad: number } | { bank: number }): Mesh {
  return 'rad' in pose ? rotZ(torpedoBomberProps(f), pose.rad) : rotY(torpedoBomberProps(f), bankRoll(pose.bank), 3);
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

/**
 * q2: hand-placed pixel prop disc overlay (the rendered blades were 1-px dark slivers, invisible in game). Each nacelle
 * gets a pale blur bar across its nose, perpendicular to the heading, with a #0b0d1a edge on the lower-right side;
 * frames alternate a full-span and a short bar (and lit tone) so the props flicker as they spin. `pose` matches the
 * hull frame: a direction (rotZ by rad) or a bank step (roll foreshortens the span).
 */
export function torpedoBomberPropFrame(f: number, pose: { rad: number } | { bank: number }): Frame {
  // f1: two-row pale-steel blur disc (was a 1-px bar, still faint on the dark sea): a bright front row and a softer
  // back row across each nacelle nose, #0b0d1a on the lower-right edge. Frames alternate span and which row is the
  // bright one, so the disc shimmers as it spins; the two props run out of phase.
  const { w, h, ax, ay } = TORPEDO_BOMBER_PROP_SPEC;
  const rgba = new Uint8Array(w * h * 4);
  const mat = new Int16Array(w * h).fill(-1);
  const tone = new Int8Array(w * h);
  const rgb = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const rows: [Set<number>, Set<number>] = [new Set(), new Set()];
  const rad = 'rad' in pose ? pose.rad : 0;
  const squash = 'bank' in pose ? Math.cos(bankRoll(pose.bank)) : 1;
  const c = Math.cos(rad), sn = Math.sin(rad);
  const TIP = 1.4;
  TORPEDO_NACELLES.forEach(([nx, ny], i) => {
    const ph = (f + i) % 4;
    const half = ph % 2 === 0 ? 5.2 : 4.0;
    for (const r of [0, 1] as const) {
      const mx = nx * squash, my = ny + TIP + r * 1.0;
      const cx = mx * c - my * sn, cy = mx * sn + my * c; // rotZ
      const hr = r === 0 ? half - 0.6 : half;
      for (let t = -hr; t <= hr + 1e-6; t += 0.25) {
        const x = Math.round(ax + cx + c * t - 0.5), y = Math.round(ay + cy + sn * t - 0.5);
        if (x >= 0 && y >= 0 && x < w && y < h) rows[r].add(y * w + x);
      }
    }
  });
  for (const i of rows[0]) rows[1].delete(i);
  const all = new Set([...rows[0], ...rows[1]]);
  const put = (i: number, hex: string, m: number, tn: number) => { rgba.set([...rgb(hex), 255], i * 4); mat[i] = m; tone[i] = tn; };
  const horizontal = Math.abs(c) >= Math.abs(sn);
  for (const i of all) {
    const x = i % w, y = (i - x) / w;
    const o = horizontal ? (y + 1) * w + x : y * w + x + 1;
    if (!all.has(o) && x + 1 < w && y + 1 < h && mat[o]! < 0) put(o, OUTLINE_HEX, 0, 0);
  }
  const bright = f % 2;
  for (const r of [0, 1] as const) for (const i of rows[r]) put(i, RAMPS.steel![r === bright ? 4 : 3]!, 1, r === bright ? 4 : 3);
  return { w, h, rgba, mat, tone };
}
