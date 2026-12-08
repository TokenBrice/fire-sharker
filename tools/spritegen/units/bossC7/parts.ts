// `boss_c7_bomber_trio` part sprites (v0.8 b7). Every mesh is built around its own socket: model origin = anchor.
//   glove ball-turret (sim turrets, 9 directions, d04 = south), its blasted glove wreck (2 variants),
//   render-only dorsal power turret (9 directions, lead and wingman sizes), tail gunner (5 directions, aft arc),
//   the dorsal bomb-bay core (locked / bay / exposed) and its two sliding doors.

import { box, lathe, ngon, prism, rotZ, mapMesh, type Mesh, type P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';

const M = (mat: string, bias = 0) => ({ mat, bias });
const GM = M('crane_gunmetal'), GM_LT = M('crane_gunmetal', 1), GM_DK = M('crane_gunmetal', -1);
const GL = M('glass', 1);
const DK = M('dark_metal');
const BR = M('brass_bronze'), BR_LT = M('brass_bronze', 1);
const AM = M('core_amber');
const MR_DK = M('c7_maroon', -1);

const sc = (mesh: Mesh, k: number): Mesh => (k === 1 ? mesh : mapMesh(mesh, (p) => [p[0] * k, p[1] * k, p[2] * k], (n) => n));

/** Glove ball-turret: a glazed ball in a gunmetal ring with twin barrels (pointing south before rotation). */
export function gloveTurretMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 5.6, 5.6, 14), 0, 1.6, GM_DK));
  m.push(...lathe([[-4.6, 0.4], [-3.4, 3.4], [0, 4.6], [3.4, 3.4], [4.6, 0.4]], 14, { ...GM, cz: 1.4, rz: 0.9 }));
  m.push(...box(-2.2, -0.4, 2.2, 3.2, 4.4, 5.8, { ...GL, topScale: [0.8, 0.8] }));
  for (const bx of [-1.7, 1.7]) m.push(...box(bx - 0.6, 3, bx + 0.6, 11.5, 2.8, 3.9, GM_LT));
  return rotZ(m, rot);
}
export const GLOVE_TURRET_SPEC: RenderSpec = { w: 28, h: 28, ax: 14, ay: 14, coverage: 6, edgeStep: 0.8, contrast: 'punchy', noCrease: ['glass'], maxColours: 16 };

/** The glove after the turret is shot out: torn ring, black pit glowing inside, a bent barrel. */
export function gloveWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  const torn: P2[] = v === 0 ? [[-6, -4], [2, -6.4], [6.4, -1], [4.6, 5], [-2, 6.2], [-6.2, 2]] : [[-4.6, -6], [5.6, -4.4], [6.4, 2.4], [1.4, 6.4], [-5.4, 4.4], [-6.4, -1]];
  m.push(...prism(torn, 0, 2.2, { ...DK, topScale: 0.84 }));
  m.push(...prism(torn.map(([x, y]) => [x * 0.5, y * 0.5] as P2), 2.2, 2.5, { ...AM, bias: -1 }));
  m.push(...rotZ(box(-0.6, 2, 0.6, 9, 1, 2.4, GM_DK), v === 0 ? 0.9 : -0.7));
  return m;
}
export const GLOVE_WRECK_SPEC: RenderSpec = { w: 22, h: 22, ax: 11, ay: 11, coverage: 7, edgeStep: 0.8, contrast: 'punchy', noCrease: ['core_amber'], maxColours: 16 };

/** Dorsal power turret: a low drum, a glazed cupola and twin heavy guns (south before rotation). */
export function dorsalMesh(rot: number, k = 1): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 5.2, 5.2, 14), 0, 2.6, { ...GM, topScale: 0.9 }));
  m.push(...lathe([[-3.6, 0.3], [-2.2, 2.6], [0.4, 3.4], [2.6, 2.4], [3.6, 0.3]], 12, { ...GL, cz: 2.4, rz: 0.85, halfTop: true }));
  for (const bx of [-2.1, 2.1]) {
    m.push(...box(bx - 0.75, 2.4, bx + 0.75, 13, 2.4, 3.8, GM_LT));
    m.push(...box(bx - 1, 11.4, bx + 1, 13.4, 2.2, 4, GM_DK));
  }
  return sc(rotZ(m, rot), k);
}
export const DORSAL_SPEC: RenderSpec = { w: 32, h: 32, ax: 16, ay: 16, coverage: 6, edgeStep: 0.8, contrast: 'punchy', noCrease: ['glass'], maxColours: 16 };

/** Tail gunner: a glazed cone with twin guns, pointing north (aft) before rotation. */
export function tailMesh(rot: number, k = 1): Mesh {
  const m: Mesh = [];
  m.push(...lathe([[2.4, 3.2], [0, 3], [-2.6, 2.2], [-4.2, 0.4]], 12, { ...GL, cz: 3.2, rz: 0.9, halfTop: true }));
  m.push(...box(-3.2, 2, 3.2, 3.4, 2, 5.4, GM));
  for (const bx of [-1.4, 1.4]) m.push(...box(bx - 0.5, -10, bx + 0.5, -2.4, 3.6, 4.5, GM_LT));
  return sc(rotZ(m, rot), k);
}
export const TAIL_SPEC: RenderSpec = { w: 26, h: 26, ax: 13, ay: 13, coverage: 6, edgeStep: 0.8, contrast: 'punchy', noCrease: ['glass'], maxColours: 16 };

/** Dorsal bomb bay (the sim core): a brass frame round two doors; open, a glowing payload rack. */
export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  const W = 10, H = 14;
  m.push(...box(-W, -H, W, H, 0, 1.6, { ...M('brass_bronze', -1), topScale: [0.94, 0.95] }));
  m.push(...box(-W + 1.6, -H + 1.6, W - 1.6, H - 1.6, 1.6, 2.1, BR));
  void BR_LT;
  if (state === 'locked') {
    m.push(...box(-W + 2.4, -H + 2.4, -0.5, H - 2.4, 2.1, 3.4, { ...MR_DK, topScale: [0.92, 0.96] }));
    m.push(...box(0.5, -H + 2.4, W - 2.4, H - 2.4, 2.1, 3.4, { ...MR_DK, topScale: [0.92, 0.96] }));
    m.push(...box(-0.5, -H + 2.4, 0.5, H - 2.4, 2.1, 3.5, { ...AM, bias: 2 }));
    for (const y of [-6, 0, 6]) m.push(...box(-W + 3.5, y - 0.5, W - 3.5, y + 0.5, 3.4, 3.6, { ...AM, bias: 1 }));
  } else {
    m.push(...box(-W + 2.4, -H + 2.4, W - 2.4, H - 2.4, 0.4, 1.2, DK));
    const hot = state === 'exposed';
    // the payload: a fat incendiary canister on its rack, glowing
    m.push(...lathe([[-9, 0.6], [-7, 3.6], [6, 4.2], [9, 2.4], [10.4, 0.5]], 12, { ...AM, bias: hot ? 1 : 0, cz: 1.6, rz: 0.8, halfTop: true }));
    m.push(...box(-1, -10, 1, 10.6, 4.4, 5, { ...AM, bias: hot ? 3 : 1 }));
    for (const y of [-6, 3]) m.push(...box(-W + 2.6, y - 0.6, W - 2.6, y + 0.6, 1.2, 2, GM));
  }
  return m;
}
export const CORE_SPEC: RenderSpec = { w: 26, h: 34, ax: 13, ay: 17, coverage: 6, edgeStep: 0.7, contrast: 'punchy', noCrease: ['core_amber'], maxColours: 16 };

export function shutterMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...box(-4.4, -11.6, 4.4, 11.6, 0, 2.4, { ...M('c7_maroon'), topScale: [0.86, 0.94] }));
  m.push(...box(side < 0 ? 2.6 : -4.4, -11.6, side < 0 ? 4.4 : -2.6, 11.6, 2.4, 2.7, GM_LT));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 12, h: 26, ax: 6, ay: 13, coverage: 6, edgeStep: 0.8, contrast: 'punchy' };
