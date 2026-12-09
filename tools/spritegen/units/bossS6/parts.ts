// `boss_s6_otakebi` part sprites (v0.8 k6): the four wing batteries (front heavy triple cannons and rear rail lances,
// 16 direction frames each, d08 = south), the phase-2 plasma pylons, every wreck, the core gate (locked / bay / exposed
// + the layered sliding shutter leaves) and the render-only pylon hatch leaves.
// Every part is built around its own socket: model origin (0, 0, 0) = sprite anchor = where the part stands on the hull.
// Weak points read as weak points: gilded turret roofs with crimson bands and bright barrels on the dark navy deck.

import { box, lathe, ngon, prism, rotZ, type Mesh, type P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { AM, AM_LT, BR, BR_DK, BR_LT, GL, GL_LT, IR, IR_DK, IR_LT, NV, NV_DK, NV_LT, O, RD, RD_LT, hash } from './lib.ts';

const AMX = { mat: 'core_amber', bias: 2 } as const;
const shift = (m: Mesh, dx: number, dy: number, dz = 0): Mesh =>
  m.map((t) => ({ ...t, p: t.p.map((p) => [p[0] + dx, p[1] + dy, p[2] + dz]) as typeof t.p }));

/** Front battery: heavy triple cannon. Gilded armoured house with a crimson band, three thick barrels and a mantlet. */
export function gunFMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 10, 10, 20, 0.1), 0, 1.6, IR_DK));
  const house: P2[] = [[-7.5, 7], [7.5, 7], [9.2, 3], [9.2, -2.5], [6.5, -8], [-6.5, -8], [-9.2, -2.5], [-9.2, 3]];
  m.push(...prism(house, 1.6, 7.2, { ...BR, topScale: [0.8, 0.78], topShift: [0, -0.4], sideMat: BR_DK }));
  m.push(...box(-6.2, -5.6, 6.2, -3.4, 7.1, 7.5, RD));
  m.push(...box(-1.4, -2, 1.4, 1.6, 7.1, 8.4, IR)); // rangefinder hood
  m.push(...box(-6.6, 5.4, 6.6, 9, 2.2, 6.4, IR));
  for (const bx of [-3.8, 0, 3.8]) {
    m.push(...box(bx - 1.25, 8.6, bx + 1.25, 20, 3.2, 5.8, IR_LT));
    m.push(...box(bx - 1.5, 18.4, bx + 1.5, 21, 3, 6, IR));
  }
  return rotZ(m, rot);
}

/** Rear battery: rail lance. Long gilded house, one thick lance with a glowing coil channel and a brass muzzle. */
export function gunRMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 10, 10, 20, 0.1), 0, 1.6, IR_DK));
  const house: P2[] = [[-6, 8], [6, 8], [8.6, 2], [8.6, -4], [5, -9.5], [-5, -9.5], [-8.6, -4], [-8.6, 2]];
  m.push(...prism(house, 1.6, 6.6, { ...BR, topScale: [0.78, 0.82], topShift: [0, -0.6], sideMat: BR_DK }));
  m.push(...box(-5.6, -7, 5.6, -5, 6.5, 6.9, RD));
  // lance: armoured rails with a glowing coil channel between them, brass muzzle collar
  m.push(...box(-3.4, 3, 3.4, 22, 3, 6.2, IR));
  m.push(...box(-1, 4, 1, 20.5, 6.2, 6.5, GL_LT));
  m.push(...box(-3.8, 20.5, 3.8, 23.5, 2.8, 6.6, BR_LT));
  m.push(...box(-4, 2, 4, 6, 2.5, 7, IR_DK)); // breech block
  return rotZ(m, rot);
}
export const GUN_SPEC: RenderSpec = {
  w: 52, h: 52, ax: 26, ay: 28, coverage: 6, edgeStep: 0.9, oblique: O, contrast: 'punchy', shadowReach: 40, maxColours: 16,
  noCrease: ['livery_red', 'glass'],
};

/** Destroyed battery: torn barbette with jagged deck plating peeled back, a scorched well glowing inside, bent stubs. */
export function gunWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  const n = 16;
  const rim: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    // one big torn bite out of an otherwise round barbette (regular notches read as a fan)
    const bite = v === 0 ? i >= 5 && i <= 8 : i >= 11 && i <= 14;
    const r = bite ? 7.5 + hash(i, v, 3) * 2 : 11.5 - (hash(i, v, 9) < 0.2 ? 1 : 0);
    rim.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  m.push(...prism(rim, 0, 2.4, { ...NV_DK, topScale: 0.88 }));
  m.push(...prism(ngon(0, 0, 7.5, 7.5, 14, 0.2), 2.3, 2.5, IR_DK));
  m.push(...prism(ngon(-1, 1, 3.4, 3, 9, 0.3), 2.5, 2.8, AMX));
  m.push(...prism(ngon(-1.6, 1.4, 1.6, 1.4, 7, 0.3), 2.8, 3, { mat: 'core_amber', bias: 3 }));
  // a single snapped barrel lying askew across the hole, plus a short stub still in its trunnion
  const stubs: [number, number, number, number][] = v === 0 ? [[-3, 2, 0.9, 13], [3, 4, -0.4, 4]] : [[2, 2, -0.8, 13], [-3, 4, 0.3, 4]];
  for (const [x, y, a, len] of stubs) m.push(...shift(rotZ(box(-1.3, 0, 1.3, len, 2.4, 4.6, IR_LT), a, 0, 0), x, y));
  // a scrap of the gilded house still standing, and a peeled deck plate
  m.push(...prism([[-8, -6], [-3, -8], [-2, -4], [-6, -2]], 2.4, 6, { ...BR, sideMat: BR_DK }));
  m.push(...prism([[5, -9], [10, -6], [9, -3], [4, -5]], 2.4, 3.6, NV_LT));
  return m;
}
export const GUN_WRECK_SPEC: RenderSpec = {
  w: 34, h: 34, ax: 17, ay: 17, coverage: 7, edgeStep: 0.8, oblique: O, contrast: 'punchy', noCrease: ['core_amber'], maxColours: 16,
};

/** Phase-2 plasma pylon: an armoured mast unfolded out of its deck hatch, brass vanes and a hot emitter orb on top. */
export function pylonMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 10.5, 10.5, 8, Math.PI / 8), 0, 2.4, IR_DK));
  m.push(...prism(ngon(0, 0, 7.5, 7.5, 8, Math.PI / 8), 2.4, 14, { ...IR, topScale: 0.6, sideMat: IR }));
  // three swept brass vanes (handed: they curl the same way the beam turns)
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + (side > 0 ? 0.35 : -0.35);
    const c = Math.cos(a), s = Math.sin(a);
    const t = side * 0.5;
    const vane: P2[] = [[c * 3 - s * 1.6, s * 3 + c * 1.6], [c * 13 - s * (1.6 + t * 4), s * 13 + c * (1.6 + t * 4)], [c * 13 + s * (0.6 - t * 4), s * 13 - c * (0.6 - t * 4)], [c * 3 + s * 1.6, s * 3 - c * 1.6]];
    m.push(...prism(vane, 2.4, 8, { ...BR_LT, topScale: 0.9, sideMat: BR_DK }));
  }
  m.push(...lathe([[-1.8, 5.4], [0, 5.6], [1.8, 5.4]], 16, { ...BR_LT, cz: 14, rz: 0.4 }));
  m.push(...lathe([[-5, 0.4], [-3.8, 3.2], [-1.2, 4.6], [1.2, 4.6], [3.8, 3.2], [5, 0.4]], 16, { ...AM_LT, cz: 14.6, rz: 1, smooth: true }));
  return m;
}
/** Burnt-out pylon: snapped mast, a vane hanging, the emitter guttering in a scorched well. */
export function pylonWreckMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 9, 9, 8, Math.PI / 8), 0, 2, IR_DK));
  m.push(...prism([[-5, -4], [1, -6.5], [5, -2], [4, 4], [-2, 6], [-6, 2]], 2, 6, { ...IR, topScale: 0.8 }));
  m.push(...prism(ngon(0.5, 0, 2.4, 2, 7, 0.2), 6, 6.3, AMX));
  m.push(...prism([[side * 3, 3], [side * 11, 6], [side * 10, 8.5], [side * 2.5, 5.5]], 1.5, 3, { ...BR_DK }));
  return m;
}
export const PYLON_SPEC: RenderSpec = {
  w: 36, h: 40, ax: 18, ay: 24, coverage: 6, edgeStep: 0.8, oblique: O, contrast: 'punchy', shadowReach: 40, maxColours: 16, noCrease: ['core_amber'],
};

/** Pylon deck hatch leaf (drawn by the overlay while the pylon unfolds): armoured half-plate with a brass edge. */
export function hatchLeafMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...box(side < 0 ? -8 : 0.3, -8, side < 0 ? -0.3 : 8, 8, 0, 2, { ...IR, topScale: [0.92, 0.94] }));
  m.push(...box(side < 0 ? -1.6 : 0.3, -7.6, side < 0 ? -0.3 : 1.6, 7.6, 2, 2.3, BR_LT));
  return m;
}
export const HATCH_SPEC: RenderSpec = { w: 20, h: 22, ax: 10, ay: 11, coverage: 6, edgeStep: 0.8, oblique: O, contrast: 'punchy', maxColours: 10 };

/**
 * The core gate in its brass collar (r 19 on the hull): locked = six-leaf armoured iris with glowing seams; bay = the
 * layered rings of the furnace well with the hot core deep inside; exposed = the core blazing white-hot.
 */
export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 17, 17, 24, Math.PI / 24), 0, 1.2, IR_DK));
  if (state === 'locked') {
    // the layered shutters shut: two heavy leaves meeting on a white-hot seam, crimson edges, brass bolts
    for (const s of [-1, 1] as const) {
      const leaf: P2[] = [];
      for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + (Math.PI * k) / 10; leaf.push([s * (0.9 + Math.cos(a) * 14.6), Math.sin(a) * 14.6]); }
      m.push(...prism(s < 0 ? leaf.reverse() : leaf, 1.2, 3.6, { ...NV, topScale: 0.94 }));
      m.push(...box(s < 0 ? -10 : 2.4, -9, s < 0 ? -2.4 : 10, 9, 3.6, 5.2, { ...NV_LT, topScale: [0.9, 0.94] }));
      m.push(...box(s < 0 ? -3 : 1.2, -11, s < 0 ? -1.2 : 3, 11, 3.6, 4, RD_LT));
      for (const by of [-6, 6]) m.push(...box(s * 7 - 1, by - 1, s * 7 + 1, by + 1, 5.2, 6, BR_LT));
    }
    m.push(...box(-0.9, -13, 0.9, 13, 1.2, 3.8, AMX));
    m.push(...box(-0.5, -6, 0.5, 6, 3.8, 4.1, { mat: 'core_amber', bias: 3 }));
  } else {
    const hot = state === 'exposed';
    // layered furnace rings stepping down into the well
    m.push(...prism(ngon(0, 0, 15, 15, 24, 0), 0.4, 1.6, IR));
    m.push(...prism(ngon(0, 0, 12, 12, 20, 0), 1.6, 2.4, BR_DK));
    m.push(...prism(ngon(0, 0, 10, 10, 20, 0), 2.4, 3, IR_DK));
    m.push(...lathe([[-9, 0.4], [-7, 5], [-3, 8], [3, 8], [7, 5], [9, 0.4]], 18, { mat: 'core_amber', bias: hot ? 2 : 1, cz: 3, rz: 0.7, smooth: true }));
    m.push(...lathe([[-4.5, 0.3], [-3, 3], [0, 4.2], [3, 3], [4.5, 0.3]], 14, { mat: 'core_amber', bias: hot ? 3 : 2, cz: 8, rz: 0.7, smooth: true }));
    // four brass clamps holding the core
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
      m.push(...prism([[c * 9 - s * 1.4, s * 9 + c * 1.4], [c * 14 - s * 1.6, s * 14 + c * 1.6], [c * 14 + s * 1.6, s * 14 - c * 1.6], [c * 9 + s * 1.4, s * 9 - c * 1.4]], 1.6, 4.5, BR));
    }
  }
  return m;
}
export const CORE_SPEC: RenderSpec = {
  w: 38, h: 38, ax: 19, ay: 19, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy', noCrease: ['core_amber'], maxColours: 16,
};

/** Shutter leaf (the renderer slides one per side into the collar pocket): two layered armour plates, crimson edge. */
export function shutterMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...box(-7.5, -14, 7.5, 14, 0, 2.6, { ...NV, topScale: [0.9, 0.95] }));
  m.push(...box(-6, -12, 6, 12, 2.6, 4, { ...NV_LT, topScale: [0.9, 0.95] }));
  m.push(...box(side < 0 ? 5 : -7.5, -14, side < 0 ? 7.5 : -5, 14, 2.6, 3, RD_LT));
  m.push(...box(side < 0 ? -7 : 5.6, -11, side < 0 ? -5.6 : 7, 11, 2.6, 3.2, BR));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 18, h: 32, ax: 9, ay: 16, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy', maxColours: 12 };

export { GL, RD };
