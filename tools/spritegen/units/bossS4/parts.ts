// `boss_s4_twin_leviathan` part sprites (v0.8 k4): the two turret types (fore: twin long guns for the aimed 3-way;
// aft: a squat four-tube howitzer for the curtain), 16 direction frames each (d08 = south); burnt-out turret wrecks;
// the reactor core in its cupola (locked / bay / exposed) and the two sliding armour leaves. Every part mesh is built
// around its own socket: screen (0,0) = sprite anchor = the sim part position.

import { ngon, prism, rotZ, translate, type Mesh, type P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { AM, DK, DK_DK, DK_LT, IV, IV_LT, O, OR, ST, ST_DK, ST_LT, disc, hash, sbox, slab } from './lib.ts';

export type TurretKind = 'f' | 'r';

/** Turret (authored facing south, rotated by `rot`). */
export function turretMesh(kind: TurretKind, rot: number): Mesh {
  const m: Mesh = [];
  if (kind === 'f') {
    // faceted heavy house, steel with a bone-white commander cupola and an orange recognition band across the rear
    const house: P2[] = [[-9, -11], [9, -11], [12, -8], [12, 5], [9, 9], [-9, 9], [-12, 5], [-12, -8]];
    m.push(...prism(house, 0, 7.5, { ...ST_LT, topScale: [0.86, 0.86], sideMat: ST_DK }));
    m.push(...prism([[-9.5, -9.6], [9.5, -9.6], [9.5, -7.4], [-9.5, -7.4]], 7.4, 7.8, OR));
    m.push(...prism([[1.5, -5.5], [7, -5.5], [7, 0], [1.5, 0]], 7.4, 9.4, { ...DK_LT, topScale: 0.8, sideMat: DK }));
    // mantlet and the twin long guns with muzzle brakes
    m.push(...prism([[-7, 7], [7, 7], [6, 12], [-6, 12]], 1.5, 5.8, { ...ST, topScale: [0.92, 0.85], sideMat: ST_DK }));
    for (const bx of [-3.4, 3.4]) {
      m.push(...prism([[bx - 1.15, 11], [bx + 1.15, 11], [bx + 1.15, 27], [bx - 1.15, 27]], 3, 5, { ...DK_LT, topScale: [0.7, 1] }));
      m.push(...prism([[bx - 1.8, 26], [bx + 1.8, 26], [bx + 1.8, 30], [bx - 1.8, 30]], 2.6, 5.4, DK_LT));
    }
  } else {
    // squat round howitzer house, bone-white roof cap, four stubby tubes fanned forward (the curtain)
    m.push(...prism(ngon(0, -1, 11.5, 11, 8, Math.PI / 8), 0, 6.5, { ...ST_LT, topScale: 0.86, sideMat: ST_DK }));
    m.push(...prism(ngon(-1, -3, 4.6, 4.2, 8, Math.PI / 8), 6.4, 7.6, { ...DK_LT, topScale: 0.85, sideMat: DK }));
    m.push(...prism([[-9, -8.5], [-5, -10.2], [-5, -8], [-9, -6.4]], 6.4, 6.8, OR));
    m.push(...prism([[-9, 6], [9, 6], [8, 10], [-8, 10]], 1.5, 5.5, { ...ST, sideMat: ST_DK }));
    for (const [bx, a] of [[-6, -0.22], [-2, -0.07], [2, 0.07], [6, 0.22]] as const) {
      const tube: Mesh = prism([[bx - 1.3, 9], [bx + 1.3, 9], [bx + 1.3, 19], [bx - 1.3, 19]], 2.4, 4.8, { ...DK_LT, topScale: [0.75, 1] });
      m.push(...rotZ(tube, a, bx, 9));
    }
  }
  // lift the footprint by half the house height so the roof centres on the socket (oblique view)
  return translate(rotZ(m, rot), [0, 3.5 * O, 0]);
}
export const TURRET_SPEC: RenderSpec = {
  w: 64, h: 64, ax: 32, ay: 33, coverage: 6, edgeStep: 0.7, oblique: O, contrast: 'punchy', noCrease: ['livery_orange'], maxColours: 16,
};

/** Burnt-out turret socket: a blackened ring of torn plates with a bent barrel stub (v 0/1). */
export function turretWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  m.push(...disc(0, 0, 9.5, 0, 2.2, { ...DK, bias: 1 }, {}, 16));
  m.push(...disc(0, 0, 6.5, 2.2, 2.4, DK_DK, {}, 12));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + v;
    const r = 8 + hash(i, v, 3) * 2;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    m.push(...sbox(x - 1.6, y - 1.2, x + 1.6, y + 1.2, 1.5, 3 + hash(i, v, 4) * 2.5, i % 3 === 0 ? ST_DK : DK_LT));
  }
  const stub: Mesh = sbox(-1.1, 2, 1.1, 11, 1.4, 3, DK_LT);
  m.push(...rotZ(stub, v ? 0.7 : -0.5, 0, 2));
  return m;
}
export const TURRET_WRECK_SPEC: RenderSpec = { w: 26, h: 26, ax: 13, ay: 13, coverage: 6, edgeStep: 0.7, oblique: O, contrast: 'punchy', maxColours: 16 };

/** Reactor core in the cupola well: armoured clam leaves with amber slits / the opening pit / the white-hot reactor. */
export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  m.push(...disc(0, 0, 10, 0, 0.6, DK_DK, {}, 22));
  if (state === 'locked') {
    m.push(...slab([[-9.4, -4], [-4, -9.2], [-0.6, -9.6], [-0.6, 9.6], [-4, 9.2], [-9.4, 4]], 0.6, 3.2, ST, { ts: [0.88, 0.94], side: ST_DK }));
    m.push(...slab([[0.6, -9.6], [4, -9.2], [9.4, -4], [9.4, 4], [4, 9.2], [0.6, 9.6]], 0.6, 3.2, ST, { ts: [0.88, 0.94], side: ST_DK }));
    for (const y of [-4.5, 0, 4.5]) m.push(...sbox(-6.5, y - 0.8, 6.5, y + 0.8, 3.2, 3.4, { ...AM, bias: 2 }));
    m.push(...sbox(-0.6, -9, 0.6, 9, 0.6, 3.4, { ...AM, bias: 2 }));
  } else {
    m.push(...disc(0, 0, 8.4, 0.6, 1, { ...AM, bias: -1 }, {}, 18));
    m.push(...disc(0, 0, 6.2, 1, 1.8, { ...AM, bias: state === 'exposed' ? 1 : 0 }, {}, 14));
    m.push(...disc(0, 0, 3.6, 1.8, 2.6, { ...AM, bias: state === 'exposed' ? 3 : 1 }, {}, 10));
  }
  return m;
}
export const CORE_SPEC: RenderSpec = {
  w: 24, h: 26, ax: 12, ay: 12, coverage: 6, edgeStep: 0.7, oblique: O, contrast: 'punchy', noCrease: ['core_amber'], maxColours: 16,
};

/** One armour leaf (11 x 20) sliding sideways off the reactor. */
export function shutterMesh(s: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...sbox(-5.5, -10, 5.5, 10, 0, 2, { ...ST, ts: [0.88, 0.95] }));
  m.push(...sbox(s < 0 ? 3.5 : -5.5, -10, s < 0 ? 5.5 : -3.5, 10, 2, 2.4, OR));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 11, h: 21, ax: 5, ay: 10, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy' };
export { IV };
