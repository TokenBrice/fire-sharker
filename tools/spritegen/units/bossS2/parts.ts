// `boss_s2_dreadnought` part sprites (v0.8 k2): twin main turrets (9 direction frames, d04 = south), missile batteries
// (fixed box launchers; their hatch doors are render-only overlay frames), the citadel reactor core (locked / bay /
// exposed + sliding armoured leaves), turret and battery wrecks (burning pits), small secondary mounts (render-only
// traverse) and the mast radar. Every mesh is built around its own socket: model origin = sprite anchor.

import { box, ngon, prism, rotZ, type Mesh, type P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { AM, DK, DK_LT, NV, NV_DK, NV_LT, O, RD, RD_LT, WH, WH_DK, WH_LT, YL } from './lib.ts';

/** Twin main turret: a long white armoured gun-house with dark steel-blue cheeks and two massive barrels. */
export function turretMesh(rot: number, recoil = 0): Mesh {
  const m: Mesh = [];
  const house: P2[] = [[-9, -12], [9, -12], [13, -7], [13.5, 2], [10, 9], [5, 11], [-5, 11], [-10, 9], [-13.5, 2], [-13, -7]];
  m.push(...prism(house, 0, 4, { ...NV_DK }));
  m.push(...prism(house.map(([x, y]) => [x * 0.94, y * 0.94 - 0.4] as P2), 4, 8, { ...NV_DK, topScale: [0.84, 0.78], topShift: [0, -1], sideMat: NV_DK }));
  // white rear overhang plate, signal-yellow roof bands (the turret's id stripe), rangefinder ears
  m.push(...box(-8, -11.5, 8, -7.5, 7.6, 8.6, { ...WH_LT, topScale: [0.95, 0.7] }));
  m.push(...box(-9.5, -3, -6.5, 3, 7.4, 8.4, YL));
  m.push(...box(6.5, -3, 9.5, 3, 7.4, 8.4, YL));
  for (const s of [-1, 1]) m.push(...box(s * 14 - 1.6, -9, s * 14 + 1.6, -4, 3, 6, NV_LT));
  // two heavy barrels with mantlets and muzzle swells (recoil slides them back)
  const r = Math.max(0, recoil);
  for (const bx of [-4.2, 4.2]) {
    m.push(...box(bx - 2.6, 8, bx + 2.6, 12, 2.6, 6.8, WH_DK)); // mantlet
    m.push(...box(bx - 1.8, 10 - r, bx + 1.8, 23 - r, 3.6, 6.4, NV_LT));
    m.push(...box(bx - 2.3, 20.5 - r, bx + 2.3, 24.5 - r, 3.3, 6.8, WH));
  }
  m.push(...box(-3, -9, 3, -4, 8.6, 10.4, { ...WH_LT, topScale: 0.8 })); // commander's cupola
  return rotZ(m, rot);
}
export const TURRET_SPEC: RenderSpec = { w: 64, h: 64, ax: 32, ay: 32, coverage: 6, edgeStep: 0.9, oblique: O, contrast: 'punchy', shadowReach: 60, maxColours: 16, noCrease: ['marking_yellow'] };

/** Missile battery: a squat dark launcher box with six white hatch doors (2 x 3), red-oxide blast deflector behind. */
export function batteryMesh(): Mesh {
  const m: Mesh = [];
  const body: P2[] = [[-10, -9], [10, -9], [11, -7], [11, 8], [9, 9], [-9, 9], [-11, 8], [-11, -7]];
  m.push(...prism(body.map(([x, y]) => [x, y + 5 * O] as P2), 0, 5, { ...NV, topScale: [0.94, 0.92], sideMat: NV_DK }));
  m.push(...box(-10, -11 + 5 * O, 10, -8 + 5 * O, 3, 7, { ...RD_LT, topScale: [1, 0.6] })); // blast deflector
  for (let row = 0; row < 3; row++) for (const cx of [-4.5, 4.5]) {
    const cy = -4.5 + row * 5 + 5 * O;
    m.push(...box(cx - 3.6, cy - 2, cx + 3.6, cy + 2, 5, 5.8, NV_LT));
  }
  m.push(...box(-1, -6 + 5 * O, 1, 9 + 5 * O, 5, 5.6, YL)); // signal-yellow centre rail
  return m;
}
export const BATTERY_SPEC: RenderSpec = { w: 30, h: 30, ax: 15, ay: 15, coverage: 6, edgeStep: 0.7, oblique: O, contrast: 'punchy', maxColours: 14 };

/** Hatch doors of one battery: 1 = cracked open, 2 = swung open (missile noses showing). Drawn over the battery. */
export function batteryDoorsMesh(state: 1 | 2): Mesh {
  const m: Mesh = [];
  for (let row = 0; row < 3; row++) for (const cx of [-4.5, 4.5]) {
    const cy = -4.5 + row * 5 + 5 * O;
    // the open cell: dark tube with a missile nose (yellow tip, red band)
    m.push(...box(cx - 3.4, cy - 1.8, cx + 3.4, cy + 1.8, 5, 5.2, NV_DK));
    if (state === 2) {
      m.push(...prism(ngon(cx, cy, 1.5, 1.5, 8, Math.PI / 8), 5, 6.4, { ...YL }));
      m.push(...prism(ngon(cx, cy, 0.8, 0.8, 6), 6.4, 7.2, { ...RD_LT }));
    }
    // two leaves hinged outward to the battery's sides
    const open = state === 2 ? 1 : 0.45;
    for (const s of [-1, 1]) {
      const hx = cx + s * 3.6;
      const w = 1.6 * (1 - open) + 0.6;
      m.push(...box(s > 0 ? hx - w : hx, cy - 2, s > 0 ? hx : hx + w, cy + 2, 5, 5.8 + open * 2.6, WH_LT));
    }
  }
  return m;
}

export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 16, 16, 20, Math.PI / 20), 0, 1.4, { ...NV_DK }));
  if (state === 'locked') {
    // two massive armoured leaves with a signal-yellow hazard lip, heat glowing through the seam and the vents
    for (const s of [-1, 1]) {
      m.push(...box(s > 0 ? 0.7 : -14, -12, s > 0 ? 14 : -0.7, 12, 1.4, 4.4, { ...NV_DK, topScale: [0.92, 0.94] }));
      m.push(...box(s > 0 ? 0.7 : -2.6, -11, s > 0 ? 2.6 : -0.7, 11, 4.2, 4.6, YL));
      for (const y of [-7, 0, 7]) m.push(...box(s > 0 ? 6 : -11, y - 0.6, s > 0 ? 11 : -6, y + 0.6, 4.4, 4.6, { ...AM, bias: 1 }));
    }
    m.push(...box(-0.6, -11, 0.6, 11, 1.4, 4.7, { ...AM, bias: 2 }));
  } else {
    // open reactor well: a dark ring, coolant pipes and the glowing reactor head
    m.push(...prism(ngon(0, 0, 13.5, 13.5, 20, Math.PI / 20), 0.4, 1.8, { ...DK }));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      m.push(...rotZ(box(-1.4, 6, 1.4, 13, 1.6, 3.2, RD), a));
    }
    m.push(...prism(ngon(0, 0, 9, 9, 16, Math.PI / 16), 1.6, 3.4, { ...AM, bias: state === 'exposed' ? 0 : -1 }));
    m.push(...prism(ngon(0, 0, 6, 6, 12, Math.PI / 12), 3.4, 4.8, { ...AM, bias: state === 'exposed' ? 2 : 1 }));
    m.push(...prism(ngon(0, 0, 3, 3, 8, Math.PI / 8), 4.8, 5.6, { ...AM, bias: state === 'exposed' ? 3 : 1 }));
  }
  return m;
}
export const CORE_SPEC: RenderSpec = { w: 36, h: 36, ax: 18, ay: 18, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy', noCrease: ['core_amber', 'marking_yellow'], maxColours: 12 };

/** One sliding armoured leaf (14 x 24, the renderer crops and slides it into its track). */
export function shutterMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...box(-7, -12, 7, 12, 0, 3, { ...NV_DK, topScale: [0.88, 0.94] }));
  m.push(...box(side < 0 ? 4.6 : -7, -11, side < 0 ? 7 : -4.6, 11, 3, 3.4, YL));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 14, h: 24, ax: 7, ay: 12, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy' };

/** Burning open turret pit: the gun-house blown off, a glowing ring, two twisted barrels. */
export function turretWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  const torn: P2[] = v === 0
    ? [[-11, -10], [7, -12], [13, -2], [10, 9], [-4, 12], [-13, 3]]
    : [[-8, -12], [11, -8], [13, 4], [3, 13], [-10, 9], [-13, -3]];
  m.push(...prism(torn, 0, 3.2, { ...NV_DK, topScale: 0.84 }));
  m.push(...prism(torn.map(([x, y]) => [x * 0.55, y * 0.55] as P2), 3.2, 3.5, { ...AM, bias: -1 }));
  m.push(...rotZ(box(-1.4, 3, 1.4, 19, 1, 3.6, NV), v === 0 ? 0.75 : -0.85));
  m.push(...rotZ(box(-1.4, 2, 1.4, 13, 1, 3.2, NV_DK), v === 0 ? -0.4 : 0.45));
  return m;
}
export const TURRET_WRECK_SPEC: RenderSpec = { w: 44, h: 44, ax: 22, ay: 22, coverage: 7, edgeStep: 0.8, oblique: O, contrast: 'punchy', noCrease: ['core_amber'] };

/** Gutted missile battery: the launcher box split open, tubes bent outward, burning inside. */
export function batteryWreckMesh(): Mesh {
  const m: Mesh = [];
  const torn: P2[] = [[-10, -8], [-2, -10], [9, -7], [11, 6], [4, 9], [-9, 8], [-11, 0]];
  m.push(...prism(torn, 0, 3, { ...NV_DK, topScale: 0.9 }));
  m.push(...prism(torn.map(([x, y]) => [x * 0.62, y * 0.62] as P2), 3, 3.2, { ...DK }));
  m.push(...prism(torn.map(([x, y]) => [x * 0.3 + 1, y * 0.3] as P2), 3.2, 3.4, { ...AM, bias: -1 }));
  for (const [a, l] of [[0.6, 8], [-0.8, 7]] as const) m.push(...rotZ(box(-1, 2, 1, l, 1.5, 3.6, NV_LT), a));
  return m;
}
export const BATTERY_WRECK_SPEC: RenderSpec = { w: 30, h: 30, ax: 15, ay: 15, coverage: 7, edgeStep: 0.8, oblique: O, contrast: 'punchy', noCrease: ['core_amber'] };

/** Small twin secondary mount (render-only traverse), pointing south before rotation. */
export function secondaryMesh(rot: number): Mesh {
  const m: Mesh = [];
  const house: P2[] = [[-5, -5], [5, -5], [6, 1], [3, 5], [-3, 5], [-6, 1]];
  m.push(...prism(house, 0, 4, { ...WH, topScale: [0.84, 0.8], sideMat: WH_DK }));
  for (const bx of [-1.8, 1.8]) m.push(...box(bx - 0.7, 3, bx + 0.7, 11, 2, 3.4, NV_LT));
  return rotZ(m, rot);
}
export const SECONDARY_SPEC: RenderSpec = { w: 26, h: 26, ax: 13, ay: 13, coverage: 6, edgeStep: 0.6, oblique: O, contrast: 'punchy' };

/** Mast radar: a wide lattice bar antenna on a pedestal (frame / frames of a half turn). */
export function radarMesh(frame: number, frames: number): Mesh {
  const a = (frame / frames) * Math.PI;
  const m: Mesh = [];
  m.push(...box(-8, -1.4, 8, 1.2, 3, 5, { ...WH_LT, topScale: [0.96, 0.6] }));
  m.push(...box(-8, 1.2, 8, 2, 2.6, 3.4, NV_DK));
  m.push(...box(-1, -1.4, 1, 1.2, 5, 5.6, RD));
  m.push(...prism(ngon(0, 0, 2, 2, 8), 0, 3, { ...DK_LT }));
  return rotZ(m, a);
}
export const RADAR_SPEC: RenderSpec = { w: 22, h: 22, ax: 11, ay: 11, coverage: 6, edgeStep: 0.6, oblique: O, contrast: 'punchy' };

export { DK };
