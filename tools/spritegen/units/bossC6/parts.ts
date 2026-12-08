// `boss_c6_super_bomber` part sprites (v0.8 b6): the sim's four wing gun turrets (outer leading-edge rotary cannons and
// inner trailing-edge twin cannons, 9 direction frames each, d04 = south), their wrecks, the armoured dorsal bomb-bay
// core hatch (locked / bay / exposed + sliding leaves) and render-only machinery: two dorsal turrets (16 directions,
// slow traverse), the bomb-bay door frames, and the propeller frames.
// Every part mesh is built around its own socket: model origin (0,0,0) = sprite anchor = the collar roof.

import { box, lathe, ngon, prism, rotZ, type Mesh, type P2 } from '../../mesh.ts';
import type { Frame, RenderSpec } from '../../render.ts';
import { AM, DK, DK_LT, GL_LT, IV, IV_MD, NV, NV_DK, NV_LT, O, RD, RD_MD, ST, blank, hash, setPx } from './lib.ts';

const lift = (poly: readonly P2[], z: number): P2[] => poly.map(([x, y]) => [x, y + z * O] as P2);

/** Outer leading-edge rotary cannon: pale armoured ball turret with a red band and a six-barrel cluster. */
export function gunFMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...prism(lift(ngon(0, 0, 9.5, 9.5, 20, 0.1), 6), 0, 3, { ...NV_DK }));
  m.push(...lathe([[-8.5, 0.5], [-7, 5.5], [-3, 8], [2, 8.2], [6, 6.6], [8.5, 2]], 18, { ...IV, cz: 2.2, rz: 0.8, smooth: true }).map((t) => t));
  m.push(...lathe([[-1.5, 8.3], [1.5, 8.4]], 18, { ...RD, cz: 2.2, rz: 0.8 }));
  // barrel cluster: a shroud and six barrels converging on the muzzle ring
  m.push(...box(-3.2, 6, 3.2, 10, 3, 7, DK_LT));
  for (const bx of [-2.2, 0, 2.2]) m.push(...box(bx - 0.7, 9, bx + 0.7, 21, 3.6, 5.6, ST));
  m.push(...box(-3.4, 19, 3.4, 21.5, 3.2, 6.2, DK_LT));
  return rotZ(m, rot);
}
/** Inner trailing-edge cannon: flatter pale turret with twin long barrels and a red cheek band. */
export function gunRMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...prism(lift(ngon(0, 0, 9.5, 9.5, 20, 0.1), 6), 0, 3, { ...NV_DK }));
  const house: P2[] = [[-7, -8], [7, -8], [9, -3], [9, 4], [6, 8], [-6, 8], [-9, 4], [-9, -3]];
  m.push(...prism(house, 1, 6.5, { ...IV, topScale: [0.84, 0.8], topShift: [0, -0.6], sideMat: IV_MD }));
  m.push(...box(-7.6, -1, 7.6, 1.6, 6, 6.8, RD));
  for (const bx of [-3, 3]) {
    m.push(...box(bx - 1.4, 6, bx + 1.4, 9, 2.6, 5.4, DK_LT));
    m.push(...box(bx - 0.8, 8, bx + 0.8, 20, 3.4, 5, ST));
  }
  m.push(...box(-2, -5, 2, -1, 6.5, 8, GL_LT));
  return rotZ(m, rot);
}
export const GUN_SPEC: RenderSpec = { w: 48, h: 48, ax: 24, ay: 24, coverage: 6, edgeStep: 0.9, oblique: O, contrast: 'punchy', shadowReach: 40, maxColours: 16, noCrease: ['livery_red'] };

/** Destroyed turret: torn collar, scorched open well with a burning core and bent barrel stubs. */
export function gunWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  const n = 14;
  const rim: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 9.5 - (hash(i, v, 3) < 0.4 ? 2.2 : 0);
    rim.push([Math.cos(a) * r, Math.sin(a) * r + 6 * O]);
  }
  m.push(...prism(rim, 0, 3.4, { ...NV_DK, topScale: 0.86 }));
  m.push(...prism(lift(ngon(0, 0, 6, 6, 12, 0.2), 3.6), 3.4, 3.6, DK));
  m.push(...prism(lift(ngon(-1, 1, 2.6, 2.2, 8, 0.3), 3.8), 3.6, 3.8, { ...AM, bias: 1 }));
  const stubs: [number, number, number][] = v === 0 ? [[-3, 4, 0.7], [2, 5, -0.4]] : [[1, 4, 0.3], [-3, -2, 2.4], [3, 2, -1]];
  for (const [x, y, a] of stubs) m.push(...rotZ(box(-0.8, 0, 0.8, 9, 3.6, 5, ST), a, 0, 0).map((t) => ({ ...t, p: t.p.map((p) => [p[0] + x, p[1] + y, p[2]]) as typeof t.p })));
  m.push(...box(-6, -3, -3, 0, 3.4, 6, IV_MD)); // a scrap of the pale cupola still standing
  return m;
}
export const GUN_WRECK_SPEC: RenderSpec = { w: 30, h: 30, ax: 15, ay: 15, coverage: 7, edgeStep: 0.8, oblique: O, contrast: 'punchy', noCrease: ['core_amber'], maxColours: 16 };

/** Armoured dorsal core hatch over the bomb-bay reactor (sits in the fuselage collar at (0,10), r 14 well). */
export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 14.5, 14.5, 20, Math.PI / 20), 0, 1.4, NV_DK));
  if (state === 'locked') {
    m.push(...box(-13, -12, -0.6, 12, 1.4, 4, { ...NV, topScale: [0.9, 0.92] }));
    m.push(...box(0.6, -12, 13, 12, 1.4, 4, { ...NV, topScale: [0.9, 0.92] }));
    for (const y of [-6, 0, 6]) m.push(...box(-9, y - 0.8, 9, y + 0.8, 4, 4.3, { ...AM, bias: 2 }));
    m.push(...box(-0.6, -11, 0.6, 11, 1.4, 4.3, { ...AM, bias: 1 }));
    m.push(...box(-12.5, -12, -9, 12, 4, 4.4, RD)); // red rim stripes on the armoured leaves
    m.push(...box(9, -12, 12.5, 12, 4, 4.4, RD));
  } else {
    m.push(...prism(ngon(0, 0, 12, 12, 16, Math.PI / 16), 0.4, 1.8, DK));
    const glow = state === 'exposed' ? 2 : 1;
    m.push(...prism(ngon(0, 0, 8.5, 8.5, 16, Math.PI / 16), 1.8, 4.6, { ...AM, bias: glow - 1, topScale: 0.7 }));
    m.push(...prism(ngon(0, 0, 4.2, 4.2, 12, 0), 4.6, 6, { ...AM, bias: glow }));
    for (const a of [0, 1, 2, 3]) {
      const c = Math.cos((a * Math.PI) / 2 + Math.PI / 4), s = Math.sin((a * Math.PI) / 2 + Math.PI / 4);
      m.push(...prism([[c * 9 - s, s * 9 + c], [c * 13 - s, s * 13 + c], [c * 13 + s, s * 13 - c], [c * 9 + s, s * 9 - c]], 1.8, 3.4, DK_LT));
    }
  }
  return m;
}
export const CORE_SPEC: RenderSpec = { w: 36, h: 36, ax: 18, ay: 18, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy', noCrease: ['core_amber'], maxColours: 12 };

export function shutterMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...box(-6.5, -12, 6.5, 12, 0, 3, { ...NV_LT, topScale: [0.86, 0.94] }));
  m.push(...box(side < 0 ? -6.5 : 3.5, -12, side < 0 ? -3.5 : 6.5, 12, 3, 3.4, RD));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 16, h: 28, ax: 8, ay: 14, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy' };

/** Render-only dorsal turret: glazed bubble with twin guns (16 directions, d08 = south). */
export function dorsalMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...lathe([[-5.4, 0.6], [-4, 4], [0, 5.4], [4, 4], [5.4, 0.6]], 14, { ...GL_LT, cz: 0.5, rz: 0.75 }));
  m.push(...box(-1.2, -4.6, 1.2, 4.6, 3.6, 4.6, NV));
  for (const bx of [-2, 2]) m.push(...box(bx - 0.6, 3, bx + 0.6, 12, 2.2, 3.4, ST));
  return rotZ(m, rot);
}
export const DORSAL_SPEC: RenderSpec = { w: 28, h: 28, ax: 14, ay: 14, coverage: 6, edgeStep: 0.6, oblique: O, contrast: 'punchy', maxColours: 12 };

/** Bomb-bay door frames (opening k = 1 half, 2 open with bombs and arming lamps); 0 is the hull's closed doors. */
export function bayFrame(k: 1 | 2, halfW: number, halfH: number): Frame {
  const W = halfW * 2 + 8, H = halfH * 2 + 4;
  const f = blank(W, H);
  const cx = W / 2, cy = H / 2;
  const open = k === 1 ? 2 : 5; // door leaves fold outward by this many px
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    if (Math.abs(dy) > halfH) continue;
    const ax = Math.abs(dx);
    if (ax < open + 0.01 && ax < halfW) {
      // the open bay: black well with a bomb rack (pale bombs, red noses) once fully open
      const row = Math.floor((dy + halfH) / 5);
      const inBomb = k === 2 && ax < 2.6 && ((dy + halfH) % 5) > 0.6 && Math.abs(dy) < halfH - 1;
      if (inBomb) setPx(f, x, y, ((dy + halfH) % 5) > 3.8 ? 'livery_red' : 'livery_ivory', ax < 1.2 ? 3 : 2);
      else setPx(f, x, y, 'dark_metal', row % 2 ? 0 : 1);
    } else if (ax < halfW + open && ax >= open) {
      // the folded-out leaf: lit outer edge on the left leaf, shaded on the right
      const edge = ax > halfW + open - 1.2;
      setPx(f, x, y, 'navy_hull', dx < 0 ? (edge ? 4 : 2) : edge ? 0 : 1);
    }
  }
  if (k === 2) for (const y of [2, H - 3]) { setPx(f, Math.floor(cx) - 1, y, 'core_amber', 4); setPx(f, Math.floor(cx), y, 'core_amber', 4); }
  return f;
}

/** Prop disc squash: the disc stands across the flight path, seen from far above at a slight angle. */
export const PROP_SQ = 0.5;
const propSize = (r: number) => ({ w: r * 2 + 3, h: Math.ceil(r * PROP_SQ) * 2 + 3 });

/** Propeller frame: a pale motion disc with four blurred blade wedges at `phase` (spinning), or four still blades
 *  with yellow tips (feathered: the engine is dead). */
export function propFrame(r: number, phase: number, spinning: boolean): Frame {
  const { w, h } = propSize(r);
  const f = blank(w, h);
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  if (spinning) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = x - cx, dy = (cy - y) / PROP_SQ;
      const d = Math.hypot(dx, dy);
      if (d > r + 0.2 || d < 1.6) continue;
      const a = Math.atan2(dy, dx) - phase;
      const sector = ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
      const blade = sector < 0.42;
      const rim = d > r - 1.1;
      if (rim) setPx(f, x, y, d > r - 0.5 && y < cy ? 'livery_ivory' : 'livery_ivory', y < cy ? 4 : 3);
      else if (blade) setPx(f, x, y, d > r - 3 ? 'marking_yellow' : 'livery_ivory', d > r - 3 ? 2 : 2);
    }
  } else {
    for (let b = 0; b < 4; b++) {
      const a = phase + (b * Math.PI) / 2;
      for (let t = 1.2; t <= r; t += 0.3) {
        const x = Math.round(cx + Math.cos(a) * t), y = Math.round(cy - Math.sin(a) * t * PROP_SQ);
        const tip = t > r - 2.4;
        setPx(f, x, y, tip ? 'marking_yellow' : 'dark_metal', tip ? 1 : 2);
        if (!tip) setPx(f, x + 1, y, 'dark_metal', 1);
      }
    }
  }
  setPx(f, Math.round(cx), Math.round(cy), 'naval_steel', 4);
  return f;
}
/** Solid disc used only for the faint prop-disc ground shadows. */
export function propShadowFrame(r: number): Frame {
  const { w, h } = propSize(r);
  const f = blank(w, h);
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.hypot(x - cx, (y - cy) / PROP_SQ) <= r) setPx(f, x, y, 'dark_metal', 1);
  return f;
}

export { RD_MD };
