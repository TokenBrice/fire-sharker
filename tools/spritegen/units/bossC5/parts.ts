// `boss_c5_hover_tank` part sprites (v0.8 b5): the core as the dominant heavy turret (twin long guns; its roof hatch
// is the weak point: locked / bay / exposed + sliding leaves), the two shield pods with their aimed 5-tube fan
// launchers (9 direction frames each, d04 = south), burnt-out pod wrecks and the small render-only secondary mounts.
// Every part mesh is built around its own socket: screen (0,0) = sprite anchor = the sim part position.

import { box, ngon, prism, rotZ, type Mesh, type P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { AM, BN_DK, O, OR, OR_LT, RB, RB_DK, RB_LT, ST, ST_DK, ST_LT, disc, sbox, slab } from './lib.ts';

/** Turret house roof height; the hatch (weak point) sits on the roof centred on the sprite anchor. */
export const CORE_ROOF_Z = 8;

/** Heavy core turret. The roof hatch is centred on the anchor so the sliding leaves line up with it. */
export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  const Z = CORE_ROOF_Z;
  // turret house: broad faceted dome-turret in stepped gunmetal + warm tan so near-death core glow never washes it flat white
  const house: P2[] = [[-12, -19], [12, -19], [19, -12], [20, 2], [15, 12], [-15, 12], [-20, 2], [-19, -12]];
  m.push(...slab(house, 0, Z - 2.4, ST, { side: ST_DK }));
  m.push(...slab(house.map(([x, y]) => [x * 0.9, y * 0.9 - 0.4] as P2), Z - 2.4, Z, BN_DK, { side: ST_DK }));
  // signal-orange recognition band across the rear of the roof + asymmetric optic sight on the port cheek
  m.push(...sbox(-12, -15.5, 12, -13, Z, Z + 0.4, OR));
  m.push(...sbox(-16, -7, -12, -1, Z, Z + 2.0, ST, { side: ST_DK }));
  // gun mantlet with armoured recoil ribs and the twin long guns (the sim's twin needle streams), muzzle brakes
  m.push(...sbox(-11, 9, 11, 16, 1.5, 6.4, ST, { ts: [0.94, 0.8], side: ST_DK }));
  m.push(...sbox(-1.5, 9.5, 1.5, 15.5, 6.4, 7.2, ST_DK));
  for (const bx of [-5, 5]) {
    m.push(...sbox(bx - 1.6, 15, bx + 1.6, 44, 3.2, 5.2, ST_LT, { ts: [0.8, 1] }));
    m.push(...sbox(bx - 2.4, 39, bx + 2.4, 45, 2.8, 5.6, RB_LT));
  }
  // vision blocks and an aerial base at the rear corners
  for (const s of [-1, 1]) m.push(...sbox(s * 15 - 2, -10, s * 15 + 2, -5, Z - 2, Z + 1.6, ST_LT));
  // roof hatch (weak point): dark gunmetal bezel framing the signal-orange danger ring & amber core
  m.push(...disc(0, 0, 14.0, Z, Z + 0.25, ST_DK, {}, 24));
  m.push(...disc(0, 0, 12.2, Z + 0.25, Z + 0.45, OR, {}, 22)); // signal-orange danger ring round the hatch
  m.push(...disc(0, 0, 10.4, Z + 0.45, Z + 0.6, RB_DK, {}, 20));
  if (state === 'locked') {
    m.push(...sbox(-9.5, -8.5, -0.8, 8.5, Z + 0.5, Z + 1.8, ST_DK, { ts: [0.9, 0.94] }));
    m.push(...sbox(0.8, -8.5, 9.5, 8.5, Z + 0.5, Z + 1.8, ST_DK, { ts: [0.9, 0.94] }));
    for (const y of [-4.5, 0, 4.5]) m.push(...sbox(-7, y - 1, 7, y + 1, Z + 1.8, Z + 2, { ...AM, bias: 2 }));
    m.push(...sbox(-0.8, -8.5, 0.8, 8.5, Z + 0.5, Z + 2, { ...AM, bias: 2 }));
  } else {
    m.push(...disc(0, 0, 8, Z + 0.4, Z + 0.8, { ...AM, bias: -1 }, {}, 16));
    m.push(...disc(0, 0, 6, Z + 0.8, Z + 1.6, { ...AM, bias: state === 'exposed' ? 1 : 0 }, {}, 14));
    m.push(...disc(0, 0, 3.4, Z + 1.6, Z + 2.4, { ...AM, bias: state === 'exposed' ? 3 : 1 }, {}, 10));
  }
  return m;
}
export const CORE_SPEC: RenderSpec = {
  w: 48, h: 74, ax: 24, ay: 26, coverage: 6, edgeStep: 0.8, oblique: O, contrast: 'punchy', noCrease: ['core_amber', 'livery_orange'], maxColours: 16,
};

/** One armoured hatch leaf (10 x 18), sliding sideways into the roof. */
export function shutterMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...box(-5, -9, 5, 9, 0, 2, { ...ST, topScale: [0.86, 0.94] }));
  m.push(...box(side < 0 ? 3 : -5, -9, side < 0 ? 5 : -3, 9, 2, 2.4, OR_LT));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 12, h: 20, ax: 6, ay: 10, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy' };

/**
 * Shield pod: a bone-white armoured shell riding a dark sled in the slide channel, carrying a squat 5-tube fan
 * launcher that traverses toward the player (`rot`, d04 = south = 0). `side` -1 = port pod, 1 = starboard.
 */
export function podMesh(side: -1 | 1, rot: number, recoil = 0): Mesh {
  const m: Mesh = [];
  const s = side;
  // sled shoes in the channel rails (dark, below the shell)
  m.push(...sbox(-12, -12, 12, -8, -2, 1, RB_LT));
  m.push(...sbox(-12, 9, 12, 13, -2, 1, RB_LT));
  // armour shell: stepped warm-tan shield (1 step darker than bright cream) + dark recessed launcher apron
  const shell = ngon(0, 0, 14, 17.5, 20, Math.PI / 20).map(([x, y]) => [x + (x * s > 0 ? 1.5 * s : 0), y] as P2);
  m.push(...slab(shell, 0, 6.5, BN_DK, { ts: [0.9, 0.93], side: ST_DK }));
  const stripe: P2[] = [[s * 9, -13], [s * 13.5, -6], [s * 14, 6], [s * 9, 13], [s * 10.5, 6], [s * 10.5, -6]];
  m.push(...slab(s > 0 ? stripe : [...stripe].reverse(), 6.5, 6.9, OR));
  // dark recessed barbette collar + launcher ring well, then the rotating launcher
  m.push(...disc(0, 0, 9.6, 6.5, 7.0, ST_DK, {}, 18));
  m.push(...disc(0, 0, 8.2, 7.0, 7.2, RB_DK, {}, 16));
  const L: Mesh = [];
  const r = Math.max(0, recoil);
  L.push(...prism([[-6.5, -6], [6.5, -6], [7.5, -1], [6, 5], [-6, 5], [-7.5, -1]], 6.8, 10.4, { ...ST_DK, topScale: [0.86, 0.8], sideMat: RB_LT }));
  // tube block: five tubes fanning forward (the 5-way fan), dark muzzles proud of its front face
  L.push(...box(-8, 2 - r, 8, 9 - r, 7, 10.2, { ...ST, topScale: [0.92, 0.86] }));
  for (let i = -2; i <= 2; i++) L.push(...box(i * 3.1 - 1.1, 8 - r, i * 3.1 + 1.1, 11.5 - r, 7.4, 9.6, RB_DK));
  L.push(...box(-2.5, -5, 2.5, -1.5, 10.4, 11.4, OR_LT)); // orange sight hood
  m.push(...rotZ(L, rot));
  return m;
}
export const POD_SPEC: RenderSpec = { w: 42, h: 46, ax: 21, ay: 24, coverage: 6, edgeStep: 0.8, oblique: O, contrast: 'punchy', shadowReach: 60, maxColours: 16 };

/** Burnt-out pod: shell torn open, glowing interior, launcher blown off, sled stuck in the rails. */
export function podWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  m.push(...sbox(-12, -12, 12, -8, -2, 1, RB));
  m.push(...sbox(-12, 9, 12, 13, -2, 1, RB));
  const torn: P2[] = v === 0
    ? [[-12, -15], [3, -17], [13, -8], [12, 9], [4, 16], [-9, 14], [-14, 2]]
    : [[-9, -17], [10, -14], [14, -2], [9, 15], [-6, 17], [-13, 6], [-13, -7]];
  m.push(...slab(torn, 0, 4.5, { mat: 'dark_metal', bias: 1 }, { ts: 0.86 }));
  m.push(...slab(torn.map(([x, y]) => [x * 0.5, y * 0.5] as P2), 4.5, 4.8, { ...AM, bias: -1 }));
  // jagged shell fragments still standing on the outboard side, scorched bone
  const fr: P2[] = v === 0 ? [[8, -12], [13, -6], [13, 4], [10, 0], [9, -6]] : [[-13, -4], [-11, -12], [-8, -9], [-9, 2], [-12, 8]];
  m.push(...slab(fr, 4.5, 7.5, BN_DK));
  m.push(...rotZ(box(-1.2, 2, 1.2, 13, 1, 3.4, ST_DK), v === 0 ? 0.9 : -0.8));
  return m;
}
export const POD_WRECK_SPEC: RenderSpec = { w: 40, h: 44, ax: 20, ay: 22, coverage: 7, edgeStep: 0.8, oblique: O, contrast: 'punchy', noCrease: ['core_amber'] };

/** Small twin secondary mount (render-only traverse), pointing south before rotation. */
export function secondaryMesh(rot: number): Mesh {
  const m: Mesh = [];
  const house: P2[] = [[-5, -5], [5, -5], [6.5, 0], [4, 5], [-4, 5], [-6.5, 0]];
  m.push(...prism(house, 0, 4.2, { ...ST, topScale: [0.84, 0.8], sideMat: ST_DK }));
  m.push(...box(-3, -4, 3, -2, 4.2, 4.6, OR));
  for (const bx of [-2, 2]) m.push(...box(bx - 0.75, 3, bx + 0.75, 12, 2, 3.4, ST_LT));
  return rotZ(m, rot);
}
export const SECONDARY_SPEC: RenderSpec = { w: 28, h: 28, ax: 14, ay: 14, coverage: 6, edgeStep: 0.6, oblique: O, contrast: 'punchy' };

