// `boss_c6_super_bomber` part sprites (v0.8 b6 / w5-a3): the sim's four wing gun turrets (armored steel cupolas seated
// in deep recessed dark barbettes — never pasted-on white domes), their wrecks, the armored dorsal bomb-bay core hatch
// (locked / bay / exposed + sliding leaves) and render-only machinery: two dorsal turrets, bomb-bay frames, propellers.
// Every part mesh is built around its own socket: model origin (0,0,0) = sprite anchor = the barbette roof.

import { box, lathe, ngon, prism, rotZ, type Mesh, type P2 } from '../../mesh.ts';
import type { Frame, RenderSpec } from '../../render.ts';
import { AM, DK, DK_LT, FI, GL_LT, IV_MD, OL, OL_DK, OL_LT, O, RD, RD_MD, ST, ST_DK, ST_MD, blank, hash, setPx } from './lib.ts';

const lift = (poly: readonly P2[], z: number): P2[] => poly.map(([x, y]) => [x, y + z * O] as P2);

/** Outer leading-edge rotary cannon: recessed dark barbette collar framing an armored steel cupola with crimson trim
 *  and heavy six-barrel rotary cluster (pops as a weak point without reading as a pasted white dome). */
export function gunFMesh(rot: number): Mesh {
  const m: Mesh = [];
  // dark recessed barbette pit ring that blends seamlessly into the wing barbette well
  m.push(...prism(lift(ngon(0, 0, 10.6, 10.6, 20, 0.1), 5.5), 0, 2.2, DK));
  m.push(...prism(lift(ngon(0, 0, 9.2, 9.2, 18, 0.1), 5.5), 2.2, 3.2, DK_LT));
  // faceted armored steel turret house sitting nested inside the pit
  const hull: P2[] = [[-6.5, -7.8], [6.5, -7.8], [8.4, -2.5], [8.0, 4.5], [5.4, 7.6], [-5.4, 7.6], [-8.0, 4.5], [-8.4, -2.5]];
  m.push(...prism(hull, 2.6, 7.2, { ...ST_MD, topScale: [0.82, 0.8], topShift: [0, -0.5], sideMat: ST_DK }));
  // armored side cheek plates + crimson tactical band + dark recessed optic slit
  m.push(...box(-6.6, -2.2, 6.6, 0.4, 6.8, 7.6, RD));
  m.push(...box(-3.2, -5.8, 3.2, -3.4, 7.2, 8.2, DK));
  // barrel cluster: heavy dark mantlet + triple visible steel barrels + muzzle clamp
  m.push(...box(-3.8, 5.5, 3.8, 9.8, 3.0, 7.0, DK_LT));
  for (const bx of [-2.2, 0, 2.2]) m.push(...box(bx - 0.7, 9, bx + 0.7, 21, 3.6, 5.6, ST));
  m.push(...box(-3.5, 18.8, 3.5, 21.4, 3.2, 6.2, DK_LT));
  return rotZ(m, rot);
}

/** Inner trailing-edge cannon: recessed dark barbette framing a low beveled steel gunhouse with twin long cannons. */
export function gunRMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...prism(lift(ngon(0, 0, 10.6, 10.6, 20, 0.1), 5.5), 0, 2.2, DK));
  m.push(...prism(lift(ngon(0, 0, 9.2, 9.2, 18, 0.1), 5.5), 2.2, 3.2, DK_LT));
  const house: P2[] = [[-6.8, -7.6], [6.8, -7.6], [8.6, -2.6], [8.4, 4.2], [5.8, 7.6], [-5.8, 7.6], [-8.4, 4.2], [-8.6, -2.6]];
  m.push(...prism(house, 2.4, 6.8, { ...ST_MD, topScale: [0.84, 0.82], topShift: [0, -0.5], sideMat: ST_DK }));
  m.push(...box(-7.2, -1.6, 7.2, 1.0, 6.4, 7.2, RD));
  for (const bx of [-3, 3]) {
    m.push(...box(bx - 1.5, 5.6, bx + 1.5, 9.2, 2.6, 5.6, DK_LT));
    m.push(...box(bx - 0.8, 8.2, bx + 0.8, 20, 3.4, 5.0, ST));
  }
  m.push(...box(-2.2, -5.2, 2.2, -2.2, 6.8, 8.0, GL_LT));
  return rotZ(m, rot);
}
export const GUN_SPEC: RenderSpec = { w: 48, h: 48, ax: 24, ay: 24, coverage: 6, edgeStep: 0.9, oblique: O, contrast: 'punchy', shadowReach: 40, maxColours: 16, noCrease: ['livery_red'] };

/** Destroyed turret: torn barbette collar, scorched open well with burning embers and bent barrel stubs. */
export function gunWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  const n = 14;
  const rim: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 10.2 - (hash(i, v, 3) < 0.4 ? 2.2 : 0);
    rim.push([Math.cos(a) * r, Math.sin(a) * r + 6 * O]);
  }
  m.push(...prism(rim, 0, 3.4, { ...DK_LT, topScale: 0.86 }));
  m.push(...prism(lift(ngon(0, 0, 6.4, 6.4, 12, 0.2), 3.6), 3.4, 3.6, DK));
  m.push(...prism(lift(ngon(-1, 1, 2.8, 2.4, 8, 0.3), 3.8), 3.6, 3.8, { ...AM, bias: 1 }));
  const stubs: [number, number, number][] = v === 0 ? [[-3, 4, 0.7], [2, 5, -0.4]] : [[1, 4, 0.3], [-3, -2, 2.4], [3, 2, -1]];
  for (const [x, y, a] of stubs) m.push(...rotZ(box(-0.8, 0, 0.8, 9, 3.6, 5, ST), a, 0, 0).map((t) => ({ ...t, p: t.p.map((p) => [p[0] + x, p[1] + y, p[2]]) as typeof t.p })));
  m.push(...box(-6, -3, -3, 0, 3.4, 6, ST_DK));
  return m;
}
export const GUN_WRECK_SPEC: RenderSpec = { w: 30, h: 30, ax: 15, ay: 15, coverage: 7, edgeStep: 0.8, oblique: O, contrast: 'punchy', noCrease: ['core_amber'], maxColours: 16 };

/** Armoured dorsal core hatch over the bomb-bay reactor (sits in the fuselage collar at (0,10), r 14 well). */
export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 14.5, 14.5, 20, Math.PI / 20), 0, 1.4, DK));
  if (state === 'locked') {
    m.push(...box(-13, -12, -0.7, 12, 1.4, 4, { ...DK_LT, topScale: [0.9, 0.92] }));
    m.push(...box(0.7, -12, 13, 12, 1.4, 4, { ...DK_LT, topScale: [0.9, 0.92] }));
    for (const y of [-7, 0, 7]) {
      m.push(...box(-9.2, y - 1.0, -1.4, y + 0.4, 4, 4.5, OL));
      m.push(...box(1.4, y - 1.0, 9.2, y + 0.4, 4, 4.5, OL));
      m.push(...box(-9, y + 0.4, -1.6, y + 1.2, 3.8, 4.3, { ...AM, bias: 1 }));
      m.push(...box(1.6, y + 0.4, 9, y + 1.2, 3.8, 4.3, { ...AM, bias: 1 }));
    }
    m.push(...box(-0.7, -11, 0.7, 11, 1.4, 4.2, { ...AM, bias: 1 }));
    m.push(...box(-12.5, -12, -9.6, 12, 4, 4.5, RD));
    m.push(...box(9.6, -12, 12.5, 12, 4, 4.5, RD));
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
  m.push(...box(-6.5, -12, 6.5, 12, 0, 3, { ...OL_LT, topScale: [0.86, 0.94] }));
  m.push(...box(side < 0 ? -6.5 : 3.5, -12, side < 0 ? -3.5 : 6.5, 12, 3, 3.4, RD));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 16, h: 28, ax: 8, ay: 14, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy' };

/** Render-only dorsal turret: dark recessed ring, framed glass cupola and twin steel guns (16 directions, d08 = south). */
export function dorsalMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 6.2, 6.2, 14), 0, 1.4, DK));
  m.push(...lathe([[-5.0, 0.6], [-3.8, 3.8], [0, 5.0], [3.8, 3.8], [5.0, 0.6]], 14, { ...GL_LT, cz: 1.0, rz: 0.75 }));
  m.push(...box(-1.2, -4.4, 1.2, 4.4, 3.8, 4.8, FI));
  for (const bx of [-2, 2]) m.push(...box(bx - 0.6, 3, bx + 0.6, 12, 2.2, 3.4, ST));
  return rotZ(m, rot);
}
export const DORSAL_SPEC: RenderSpec = { w: 28, h: 28, ax: 14, ay: 14, coverage: 6, edgeStep: 0.6, oblique: O, contrast: 'punchy', maxColours: 12 };

/** Bomb-bay door frames (opening k = 1 half, 2 open with bombs and arming lamps); 0 is the hull's closed doors. */
export function bayFrame(k: 1 | 2, halfW: number, halfH: number): Frame {
  const W = halfW * 2 + 8, H = halfH * 2 + 4;
  const f = blank(W, H);
  const cx = W / 2, cy = H / 2;
  const open = k === 1 ? 2 : 5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    if (Math.abs(dy) > halfH) continue;
    const ax = Math.abs(dx);
    if (ax < open + 0.01 && ax < halfW) {
      const row = Math.floor((dy + halfH) / 5);
      const inBomb = k === 2 && ax < 2.6 && ((dy + halfH) % 5) > 0.6 && Math.abs(dy) < halfH - 1;
      if (inBomb) setPx(f, x, y, ((dy + halfH) % 5) > 3.8 ? 'livery_red' : 'livery_ivory', ax < 1.2 ? 3 : 2);
      else setPx(f, x, y, 'dark_metal', row % 2 ? 0 : 1);
    } else if (ax < halfW + open && ax >= open) {
      const edge = ax > halfW + open - 1.2;
      setPx(f, x, y, 'gantry_olive', dx < 0 ? (edge ? 4 : 2) : edge ? 0 : 1);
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
      if (rim) setPx(f, x, y, 'livery_ivory', y < cy ? 4 : 3);
      else if (blade) setPx(f, x, y, d > r - 3 ? 'marking_yellow' : 'livery_ivory', 2);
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
/** Retained in pack for sprite-id stability (never emitted as a duplicate shadow in the overlay). */
export function propShadowFrame(r: number): Frame {
  const { w, h } = propSize(r);
  const f = blank(w, h);
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.hypot(x - cx, (y - cy) / PROP_SQ) <= r) setPx(f, x, y, 'dark_metal', 1);
  return f;
}

export { IV_MD, OL_DK, RD_MD };
