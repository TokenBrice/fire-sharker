// Parts of `boss_s1_colossus` (v0.8 k1): the four corner turrets (16 direction frames each, authored facing SOUTH and
// re-rendered per direction so the light stays top-left), their burnt-out barbette wrecks, the core states and shutter
// leaves, and the render-only AA twin mount. Every part mesh is built around its own socket: model (0,0,0) = sprite
// anchor = the sim part position.
//
// Front turrets (fl / fr, the sim's aimed 3-way spread + heavy rocket): low, wide gunhouses with bright plate roofs,
// three long parallel barrels and a red-oxide rocket box on the outboard cheek.
// Rear turrets (rl / rr, the sim's mortar curtain): superfiring heavy howitzers on tall barbettes, red-oxide roofs with
// a hazard band, twin heavy dark tubes with muzzle brakes; rl carries a commander cupola, rr a rangefinder bar.

import { rotZ, type Mesh, type P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import {
  AM, DK, DK_LT, GM, GM_DK, GM_LT, HZ, O, OX, OX_LT, PL, PL_LT,
  barrel, blk, disc, octo, sbox, slab,
} from './lib.ts';

const PART = { castShadow: true, oblique: O, coverage: 7, contrast: 'punchy', edgeStep: 1 } as const;

export type TurretKey = 'fl' | 'fr' | 'rl' | 'rr';

/** Front turret: `side` -1 = port (fl), 1 = starboard (fr); `recoil` pulls the barrels back (px). */
export function frontTurretMesh(side: -1 | 1, rot: number, recoil = 0): Mesh {
  const m: Mesh = [];
  const s = side;
  m.push(...disc(0, 0, 13, 0, 1.4, GM_DK, {}, 18)); // turret ring
  // gunhouse: wide flat-faced, raked cheeks, bright plate roof
  const house: P2[] = [[-11, -11], [11, -11], [14, -5], [14, 6], [11, 10], [-11, 10], [-14, 6], [-14, -5]];
  m.push(...blk(house, 1.4, 9, GM, PL, PL_LT, 2.2));
  // mantlet + three long parallel barrels (the 3-way spread), short muzzle brakes
  m.push(...blk([[-9, 8], [9, 8], [9, 12], [-9, 12]], 2, 7, GM, GM_LT, PL, 1));
  for (const x of [-4.5, 0, 4.5]) m.push(...barrel(x, 11 - recoil, 25, 1.35, 4.8, PL, 3));
  // outboard rocket box (heavy rocket): red-oxide, two dark tube mouths on its front face
  const box: P2[] = s > 0 ? [[13, -8], [19, -8], [19, 7], [13, 7]] : [[-19, -8], [-13, -8], [-13, 7], [-19, 7]];
  m.push(...blk(box, 2.5, 9.5, OX, OX_LT, OX_LT, 1));
  for (const dx of [1.2, 3.8]) {
    const x = s > 0 ? 13 + dx : -19 + dx;
    m.push(...sbox(x, 6.5, x + 1.6, 7.7, 4, 8.5, DK));
  }
  // commander hatch on the inboard rear corner (gives the facing at a glance)
  m.push(...disc(-s * 6, -6, 3, 9, 10.5, GM_LT, {}, 10));
  return rotZ(m, rot);
}

/** Rear superfiring howitzer turret: `side` -1 = rl (cupola), 1 = rr (rangefinder). */
export function rearTurretMesh(side: -1 | 1, rot: number, recoil = 0): Mesh {
  const m: Mesh = [];
  m.push(...disc(0, 0, 14, 0, 1.4, GM_DK, {}, 18));
  const house: P2[] = [[-12, -13], [12, -13], [16, -6], [16, 6], [10, 12], [-10, 12], [-16, 6], [-16, -6]];
  m.push(...blk(house, 1.4, 10.5, GM, OX, PL, 2.4));
  // hazard band across the roof's rear
  m.push(...slab([[-11, -10], [11, -10], [11, -7.5], [-11, -7.5]], 10.5, 10.7, HZ));
  // twin heavy howitzers: recoil sleeves, long dark tubes, big muzzle brakes
  m.push(...blk([[-8, 10], [8, 10], [7.5, 15], [-7.5, 15]], 2.5, 8.5, GM, GM_LT, PL, 1.2));
  for (const x of [-3.4, 3.4]) {
    m.push(...barrel(x, 14 - recoil, 6, 2.3, 5.6, GM));
    m.push(...barrel(x, 19 - recoil, 21, 1.75, 5.6, GM, 4.5));
  }
  if (side < 0) {
    m.push(...disc(-5, -3, 3.6, 9.5, 12, GM_LT, {}, 12)); // commander cupola
    m.push(...disc(-5, -3, 2, 12, 12.4, DK, {}, 8));
  } else {
    m.push(...sbox(-16, -6, 16, -3, 8, 10.5, GM_LT)); // rangefinder bar with lens caps
    m.push(...sbox(-17.5, -6.5, -15, -2.5, 7.5, 11, PL_LT));
    m.push(...sbox(15, -6.5, 17.5, -2.5, 7.5, 11, PL_LT));
  }
  return rotZ(m, rot);
}

export const TURRET_SPEC: RenderSpec = { ...PART, w: 84, h: 84, ax: 42, ay: 44, shadowReach: 60, maxColours: 16, noCrease: ['marking_yellow'] };

export function turretMesh(k: TurretKey, rot: number, recoil = 0): Mesh {
  return k === 'fl' ? frontTurretMesh(-1, rot, recoil) : k === 'fr' ? frontTurretMesh(1, rot, recoil) : rearTurretMesh(k === 'rl' ? -1 : 1, rot, recoil);
}

/** Burnt-out barbette (v 0 / 1): ring torn open, glowing pit, jagged plate shards, a twisted barrel stub. */
export function turretWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  m.push(...disc(0, 0, 12, 0, 1.4, DK, {}, 18));
  m.push(...disc(0, 0, 7.5, 1.4, 1.7, { ...AM, bias: -1 }, {}, 12));
  m.push(...disc(0.5, 0.5, 4, 1.7, 2, { ...AM, bias: 1 }, {}, 10));
  const shards: P2[][] = v === 0
    ? [[[-12, -6], [-6, -11], [-4, -8], [-9, -3]], [[6, -10], [12, -4], [10, 1], [6, -5]], [[-11, 4], [-5, 9], [-8, 11], [-13, 7]]]
    : [[[-10, -9], [-3, -12], [-2, -8], [-8, -5]], [[8, 2], [12, 8], [7, 11], [5, 6]], [[9, -9], [12, -5], [9, -3]]];
  for (const p of shards) m.push(...slab(p, 1.4, 5, GM_DK, { side: DK_LT }));
  m.push(...rotZ(sbox(-1.3, 2, 1.3, 15, 1.5, 4, GM_DK), v === 0 ? 0.7 : -0.9));
  return m;
}
export const TURRET_WRECK_SPEC: RenderSpec = { ...PART, w: 36, h: 38, ax: 18, ay: 19, noCrease: ['core_amber'], maxColours: 16 };

/** Core states on the housing roof: sealed armoured cupola / open bay / exposed reactor. */
export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  // hazard collar round the weak point (alternating yellow / dark segments)
  const N = 16;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
    const p: P2[] = [[Math.cos(a0) * 13, Math.sin(a0) * 13], [Math.cos(a1) * 13, Math.sin(a1) * 13], [Math.cos(a1) * 10.5, Math.sin(a1) * 10.5], [Math.cos(a0) * 10.5, Math.sin(a0) * 10.5]];
    m.push(...slab(p, 0, 1.2, i % 2 ? DK : HZ));
  }
  if (state === 'locked') {
    // armoured cupola: four bolted petal plates meeting on a cross seam, a faint amber glow in the seams
    m.push(...disc(0, 0, 10.5, 0, 1.2, { ...AM, bias: -1 }, {}, 16));
    for (const [qx, qy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const p: P2[] = [[qx * 0.9, qy * 0.9], [qx * 9.4, qy * 0.9], [qx * 7, qy * 7], [qx * 0.9, qy * 9.4]];
      m.push(...slab(qx * qy > 0 ? p : [...p].reverse(), 1.2, 4.2, GM, { ts: 0.8, side: GM_DK }));
    }
    m.push(...disc(0, 0, 2.6, 4.2, 5.2, PL, {}, 10)); // centre boss
  } else {
    m.push(...disc(0, 0, 10.5, 0, 0.4, DK, {}, 16)); // pit
    m.push(...disc(0, 0, 8, 0.4, 1, { ...AM, bias: state === 'exposed' ? 0 : -1 }, {}, 16));
    m.push(...disc(0, 0, 5.6, 1, 2.4, { ...AM, bias: state === 'exposed' ? 2 : 0 }, {}, 14));
    m.push(...disc(0, 0, 3, 2.4, 3.4, { ...AM, bias: state === 'exposed' ? 3 : 1 }, {}, 10));
    // containment struts across the reactor
    m.push(...sbox(-9, -0.8, 9, 0.8, 1, 2, GM_DK));
    m.push(...sbox(-0.8, -9, 0.8, 9, 1, 2, GM_DK));
  }
  return m;
}
export const CORE_SPEC: RenderSpec = { ...PART, w: 32, h: 34, ax: 16, ay: 16, noCrease: ['core_amber', 'marking_yellow'], maxColours: 16 };

/** One armoured shutter leaf (12 x 22), hazard edge on the inner (meeting) side. */
export function shutterMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...sbox(-6, -11, 6, 11, 0, 2, GM, { ts: [0.9, 0.95] }));
  m.push(...sbox(side < 0 ? 4 : -6, -11, side < 0 ? 6 : -4, 11, 2, 2.3, HZ));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { ...PART, w: 14, h: 26, ax: 7, ay: 13, noCrease: ['marking_yellow'] };

/** Render-only AA twin mount on the port platform (16 directions, slow sweep). */
export function aaMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...blk(octo(-5, -5, 5, 5, 2), 0, 4, GM, PL, PL_LT, 1));
  m.push(...sbox(-3, -3.5, 3, -1.5, 4, 4.4, OX));
  for (const x of [-2, 2]) m.push(...barrel(x, 4, 9, 0.8, 3, PL));
  return rotZ(m, rot);
}
export const AA_SPEC: RenderSpec = { ...PART, w: 30, h: 30, ax: 15, ay: 15, maxColours: 12 };

/** Small helper so the wreck can reuse a turret dislodged and lying askew. */
export function looseTurretMesh(): Mesh {
  return rotZ(rearTurretMesh(1, 2.4), 0, 0, 0).map((t) => ({ ...t, bias: Math.min(0, t.bias) - 1 }));
}

