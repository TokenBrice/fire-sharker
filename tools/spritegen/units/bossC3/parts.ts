// `boss_c3_battleship` part sprites (v0.8 b3): triple-gun main turrets (9 direction frames, d04 = south), the centreline
// six-tube mortar hatch, the armoured boiler-skylight core (locked / bay / exposed + sliding leaves), turret wrecks
// (burning open barbette pits), small secondary mounts (render-only traverse) and the masthead radar.
// Every part mesh is built around its own socket: model origin (0,0,0) = sprite anchor = the barbette / socket roof.

import { box, ngon, prism, rotZ, type Mesh, type P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { AM, DK, DK_LT, GM, GM_DK, GM_LT, O, OX, OX_LT, ST_LT } from './lib.ts';

/** Gun recoil (model px the barrels slide back), 0 = run out. */
export function turretMesh(rot: number, recoil = 0): Mesh {
  const m: Mesh = [];
  // armoured gun-house: flat rear with an overhang, sloped cheeks, a wide sloped face plate (the big lit plane)
  const house: P2[] = [[-11, -11], [11, -11], [13.5, -5], [13.5, 4], [10, 9], [-10, 9], [-13.5, 4], [-13.5, -5]];
  m.push(...prism(house, 0, 7.5, { ...GM, topScale: [0.86, 0.8], topShift: [0, -1.2], sideMat: GM_DK }));
  m.push(...box(-10.5, -10, 10.5, -6, 7.5, 8.6, { ...GM_LT, topScale: [0.95, 0.7] })); // lit roof plate rear
  m.push(...box(-12, -3, -9, 3, 7, 8, OX)); // red-oxide recognition panels on the roof edges
  m.push(...box(9, -3, 12, 3, 7, 8, OX));
  // rangefinder ears at the rear corners (bold, read as a big gun)
  for (const s of [-1, 1]) m.push(...box(s * 14.5 - 1.6, -8, s * 14.5 + 1.6, -4, 4, 6.6, DK_LT));
  // three long barrels with blast bags at the face and muzzle swells
  const r = Math.max(0, recoil);
  for (const bx of [-5, 0, 5]) {
    m.push(...box(bx - 1.7, 7, bx + 1.7, 10.5, 3.2, 6.4, GM_DK)); // blast bag
    m.push(...box(bx - 1.15, 9 - r, bx + 1.15, 25 - r, 4.1, 6.1, ST_LT));
    m.push(...box(bx - 1.5, 22 - r, bx + 1.5, 25.5 - r, 3.9, 6.4, GM_LT));
  }
  m.push(...box(-3.5, -8, 3.5, -3, 8.6, 10.2, GM_LT)); // commander's cupola / periscope hood
  return rotZ(m, rot);
}
export const TURRET_SPEC: RenderSpec = { w: 60, h: 60, ax: 30, ay: 30, coverage: 6, edgeStep: 0.9, oblique: O, contrast: 'punchy', shadowReach: 60, maxColours: 16 };

/** Centreline mortar hatch: armoured lid with six launch tubes in two rows (the sim lays a 6-orb curtain). */
export function hatchMesh(): Mesh {
  const m: Mesh = [];
  const body: P2[] = [[-13, -11], [13, -11], [15, -8], [15, 8], [12, 11], [-12, 11], [-15, 8], [-15, -8]];
  m.push(...prism(body.map(([x, y]) => [x, y + 6 * O] as P2), 0, 6, { ...GM, topScale: [0.9, 0.86], sideMat: GM_DK }));
  m.push(...box(-13, -9 + 6 * O, 13, -6 + 6 * O, 6, 6.8, OX_LT)); // red-oxide lip at the north edge
  for (let row = 0; row < 2; row++) {
    for (let i = -1; i <= 1; i++) {
      const cx = i * 8, cy = -1 + row * 8 + 6 * O;
      m.push(...prism(ngon(cx, cy, 3.4, 3.4, 10, Math.PI / 10), 6, 7.6, { ...GM_LT }));
      m.push(...prism(ngon(cx, cy, 2, 2, 8, Math.PI / 8), 7.6, 7.8, { ...DK }));
    }
  }
  return m;
}
export const HATCH_SPEC: RenderSpec = { w: 36, h: 32, ax: 18, ay: 16, coverage: 6, edgeStep: 0.8, oblique: O, contrast: 'punchy', maxColours: 16 };

export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 16, 16, 16, Math.PI / 16), 0, 1.6, { ...GM_DK }));
  if (state === 'locked') {
    // two armoured leaves meeting on the centreline, glowing through four grate slits and the seam
    m.push(...box(-14, -12, -0.6, 12, 1.6, 4.2, { ...GM_DK, topScale: [0.9, 0.92] }));
    m.push(...box(0.6, -12, 14, 12, 1.6, 4.2, { ...GM_DK, topScale: [0.9, 0.92] }));
    for (const y of [-7, -2.5, 2, 6.5]) m.push(...box(-10, y - 0.7, 10, y + 0.7, 4.2, 4.5, { ...AM, bias: 2 }));
    m.push(...box(-0.6, -11, 0.6, 11, 1.6, 4.5, { ...AM, bias: 2 }));
  } else {
    m.push(...prism(ngon(0, 0, 13, 13, 16, Math.PI / 16), 0.5, 2, { ...DK }));
    m.push(...prism(ngon(0, 0, 10, 10, 16, Math.PI / 16), 1.6, 2.8, { ...AM, bias: state === 'exposed' ? 0 : -1 }));
    // boiler furnace mouths: a ring of glowing ports around a white-hot heart
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      m.push(...prism(ngon(Math.cos(a) * 6.5, Math.sin(a) * 6.5, 1.8, 1.8, 6), 2.8, 3.6, { ...AM, bias: state === 'exposed' ? 2 : 1 }));
    }
    m.push(...prism(ngon(0, 0, 4, 4, 10, Math.PI / 10), 2.8, 4.4, { ...AM, bias: state === 'exposed' ? 3 : 1 }));
  }
  return m;
}
export const CORE_SPEC: RenderSpec = { w: 36, h: 36, ax: 18, ay: 18, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy', noCrease: ['core_amber'], maxColours: 11 };

export function shutterMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...box(-7, -12, 7, 12, 0, 3, { ...GM, topScale: [0.86, 0.92] }));
  m.push(...box(side < 0 ? 4 : -7, -12, side < 0 ? 7 : -4, 12, 3, 3.5, OX_LT));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 16, h: 26, ax: 8, ay: 13, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy' };

/** Burning open barbette pit: the gun-house blown off, a glowing pit, twisted barrel stubs. */
export function turretWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  const torn: P2[] = v === 0
    ? [[-11, -9], [6, -12], [13, -3], [10, 9], [-4, 12], [-13, 4]]
    : [[-8, -12], [11, -8], [13, 4], [4, 13], [-10, 9], [-13, -2]];
  m.push(...prism(torn, 0, 3.5, { ...DK, topScale: 0.84 }));
  m.push(...prism(torn.map(([x, y]) => [x * 0.55, y * 0.55] as P2), 3.5, 3.8, { ...AM, bias: -1 }));
  m.push(...rotZ(box(-1.2, 3, 1.2, 17, 1, 3.4, GM_DK), v === 0 ? 0.8 : -0.9));
  m.push(...rotZ(box(-1.2, 2, 1.2, 12, 1, 3.2, GM_DK), v === 0 ? -0.35 : 0.5));
  return m;
}
export const TURRET_WRECK_SPEC: RenderSpec = { w: 40, h: 40, ax: 20, ay: 20, coverage: 7, edgeStep: 0.8, oblique: O, contrast: 'punchy', noCrease: ['core_amber'] };

/** Small twin secondary mount (render-only traverse), pointing south before rotation. */
export function secondaryMesh(rot: number): Mesh {
  const m: Mesh = [];
  const house: P2[] = [[-5, -5], [5, -5], [6, 1], [3, 5], [-3, 5], [-6, 1]];
  m.push(...prism(house, 0, 4, { ...GM, topScale: [0.84, 0.8], sideMat: GM_DK }));
  for (const bx of [-1.8, 1.8]) m.push(...box(bx - 0.7, 3, bx + 0.7, 11, 2, 3.4, ST_LT));
  return rotZ(m, rot);
}
export const SECONDARY_SPEC: RenderSpec = { w: 26, h: 26, ax: 13, ay: 13, coverage: 6, edgeStep: 0.6, oblique: O, contrast: 'punchy' };

/** Masthead air-search radar: a wide mattress antenna on a pedestal, rotated (frame / frames of a half turn). */
export function radarMesh(frame: number, frames: number): Mesh {
  const a = (frame / frames) * Math.PI;
  const m: Mesh = [];
  m.push(...box(-9, -1.6, 9, 1.2, 3, 5.2, { ...ST_LT, topScale: [0.96, 0.6] })); // bright mattress antenna
  m.push(...box(-9, 1.2, 9, 2.2, 2.6, 3.4, GM_DK));
  for (let x = -7; x <= 7; x += 3.5) m.push(...box(x - 0.4, -1.6, x + 0.4, 1.2, 5.2, 5.6, GM));
  m.push(...prism(ngon(0, 0, 2.2, 2.2, 8), 0, 3, { ...DK }));
  return rotZ(m, a);
}
export const RADAR_SPEC: RenderSpec = { w: 24, h: 24, ax: 12, ay: 12, coverage: 6, edgeStep: 0.6, oblique: O, contrast: 'punchy' };
