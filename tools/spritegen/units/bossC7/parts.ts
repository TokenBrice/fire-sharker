// `boss_c7_bomber_trio` part sprites (v0.8 b7 / w5-a3). Every mesh is built around its own socket: model origin = anchor.
//   glove ball-turret (sim turrets, 9 directions, d04 = south), its blasted glove wreck (2 variants),
//   render-only dorsal power turret (9 directions, lead and wingman sizes), clean compact tail gunner (5 directions),
//   detailed armored dorsal bomb-bay core (locked with recessed louvers / bay / exposed with reactor containment) and doors.

import { box, lathe, ngon, prism, rotZ, mapMesh, type Mesh, type P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';

const M = (mat: string, bias = 0) => ({ mat, bias });
const GM = M('crane_gunmetal'), GM_LT = M('crane_gunmetal', 1), GM_DK = M('crane_gunmetal', -1);
const ST = M('naval_steel'), ST_LT = M('naval_steel', 1);
const GL = M('glass', 0);
const DK = M('dark_metal');
const BR = M('brass_bronze'), BR_DK = M('brass_bronze', -1);
const AM = M('core_amber');
const RD = M('livery_red');

const sc = (mesh: Mesh, k: number): Mesh => (k === 1 ? mesh : mapMesh(mesh, (p) => [p[0] * k, p[1] * k, p[2] * k], (n) => n));

/** Glove ball-turret: dark recessed barbette, armored gunmetal/steel ball turret with crimson trim and twin barrels. */
export function gloveTurretMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 5.8, 5.8, 14), 0, 1.4, DK));
  m.push(...lathe([[-4.6, 0.4], [-3.4, 3.4], [0, 4.6], [3.4, 3.4], [4.6, 0.4]], 14, { ...GM, cz: 1.4, rz: 0.9 }));
  m.push(...box(-2.4, -0.6, 2.4, 2.8, 4.4, 5.6, { ...GL, topScale: [0.8, 0.8] }));
  m.push(...box(-3.6, -2.6, 3.6, -1.2, 4.0, 4.8, RD));
  for (const bx of [-1.7, 1.7]) m.push(...box(bx - 0.6, 3, bx + 0.6, 11.2, 2.8, 3.9, ST_LT));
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

/** Dorsal power turret: low dark-gunmetal drum, framed glazed cupola, crimson stripe and twin heavy guns. */
export function dorsalMesh(rot: number, k = 1): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 5.2, 5.2, 14), 0, 2.6, { ...GM_DK, topScale: 0.9 }));
  m.push(...lathe([[-3.6, 0.3], [-2.2, 2.6], [0.4, 3.4], [2.6, 2.4], [3.6, 0.3]], 12, { ...GL, cz: 2.4, rz: 0.85, halfTop: true }));
  m.push(...box(-3.0, -2.6, 3.0, -1.4, 3.2, 4.0, RD));
  for (const bx of [-2.0, 2.0]) {
    m.push(...box(bx - 0.7, 2.2, bx + 0.7, 12.2, 2.4, 3.7, ST));
    m.push(...box(bx - 0.95, 10.6, bx + 0.95, 12.6, 2.2, 3.9, GM_DK));
  }
  return sc(rotZ(m, rot), k);
}
export const DORSAL_SPEC: RenderSpec = { w: 30, h: 30, ax: 15, ay: 15, coverage: 6, edgeStep: 0.8, contrast: 'punchy', noCrease: ['glass'], maxColours: 16 };

/** Tail gunner: compact dark-gunmetal armored tail turret with small dark visor and crisp gunmetal twin guns. */
export function tailMesh(rot: number, k = 1): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0.5, 3.0, 2.8, 10), 1.4, 4.0, { ...GM_DK, topScale: 0.85 }));
  m.push(...box(-1.8, -1.8, 1.8, 0.2, 3.6, 4.6, { ...GL, topScale: [0.8, 0.8] }));
  for (const bx of [-1.1, 1.1]) m.push(...box(bx - 0.45, -7.2, bx + 0.45, -1.6, 3.2, 4.0, GM_LT));
  return sc(rotZ(m, rot), k);
}
export const TAIL_SPEC: RenderSpec = { w: 22, h: 22, ax: 11, ay: 11, coverage: 6, edgeStep: 0.8, contrast: 'punchy', noCrease: ['glass'], maxColours: 16 };

/** Dorsal bomb bay (the sim core): stepped dark-gunmetal housing with brass clamps, recessed cooling louvers when locked,
 *  and a deep mechanical containment pit framing the glowing reactor canister when open/exposed. */
export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  const W = 10.5, H = 14.5;
  // stepped dark-gunmetal outer bezel with chamfered corners
  const outer: P2[] = [[-W + 2, -H], [W - 2, -H], [W, -H + 2], [W, H - 2], [W - 2, H], [-W + 2, H], [-W, H - 2], [-W, -H + 2]];
  m.push(...prism(outer, 0, 2.0, { ...GM_DK, topScale: [0.95, 0.96] }));
  // four heavy brass corner clamps gripping the core housing
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    m.push(...box(sx < 0 ? -W + 0.6 : W - 3.4, sy < 0 ? -H + 0.6 : H - 3.4, sx < 0 ? -W + 3.4 : W - 0.6, sy < 0 ? -H + 3.4 : H - 0.6, 2.0, 3.2, BR));
  }
  // dark recessed bay collar
  m.push(...box(-W + 1.8, -H + 1.8, W - 1.8, H - 1.8, 1.2, 2.2, DK));
  if (state === 'locked') {
    // twin heavy armored shutter doors in dark gunmetal with recessed horizontal blast louvers
    m.push(...box(-W + 2.4, -H + 2.4, -0.7, H - 2.4, 2.2, 3.8, { ...GM, topScale: [0.92, 0.96] }));
    m.push(...box(0.7, -H + 2.4, W - 2.4, H - 2.4, 2.2, 3.8, { ...GM, topScale: [0.92, 0.96] }));
    // glowing central lock seam + subtle recessed dark louvers with bright bevel ribs
    m.push(...box(-0.7, -H + 2.8, 0.7, H - 2.8, 2.2, 3.5, { ...AM, bias: 1 }));
    for (const y of [-9, -4.5, 0, 4.5, 9]) {
      m.push(...box(-W + 3.2, y - 0.8, -1.4, y + 0.4, 3.8, 4.3, GM_LT));
      m.push(...box(1.4, y - 0.8, W - 3.2, y + 0.4, 3.8, 4.3, GM_LT));
      m.push(...box(-W + 3.4, y + 0.4, -1.5, y + 1.2, 3.6, 4.1, DK));
      m.push(...box(1.5, y + 0.4, W - 3.4, y + 1.2, 3.6, 4.1, DK));
    }
    // brass center lock latch
    m.push(...box(-2.0, -2.0, 2.0, 2.0, 3.8, 4.6, BR));
  } else {
    // deep dark pit with heavy transverse containment ribs + glowing amber reactor drum inside
    const hot = state === 'exposed';
    m.push(...box(-W + 2.2, -H + 2.2, W - 2.2, H - 2.2, 0.2, 1.0, DK));
    // inner steel containment cradle walls
    for (const sx of [-1, 1]) m.push(...box(sx < 0 ? -W + 2.2 : W - 4.0, -H + 2.6, sx < 0 ? -W + 4.0 : W - 2.2, H - 2.6, 1.0, 2.8, GM_DK));
    // cylindrical glowing reactor core drum
    m.push(...lathe([[-9.5, 1.0], [-7.5, 4.6], [6.5, 4.8], [9.5, 3.0], [10.5, 0.8]], 12, { ...AM, bias: hot ? 1 : 0, cz: 1.6, rz: 0.85, halfTop: true }));
    m.push(...box(-1.6, -8.5, 1.6, 8.5, 4.8, 5.5, { ...AM, bias: hot ? 2 : 1 }));
    // heavy dark iron/brass containment hoops clamping across the glowing core so it reads as a crafted reactor
    for (const y of [-7, 0, 7]) {
      m.push(...box(-W + 2.4, y - 1.0, W - 2.4, y + 1.0, 3.0, 4.8, y === 0 ? BR_DK : GM_DK));
      m.push(...box(-W + 2.8, y - 0.5, -4.8, y + 0.5, 4.8, 5.3, GM_LT));
      m.push(...box(4.8, y - 0.5, W - 2.8, y + 0.5, 4.8, 5.3, GM_LT));
    }
  }
  return m;
}
export const CORE_SPEC: RenderSpec = { w: 26, h: 34, ax: 13, ay: 17, coverage: 6, edgeStep: 0.7, contrast: 'punchy', noCrease: ['core_amber'], maxColours: 16 };

export function shutterMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...box(-4.4, -11.6, 4.4, 11.6, 0, 2.4, { ...GM, topScale: [0.88, 0.94] }));
  for (const y of [-8, -2.5, 3, 8.5]) m.push(...box(-3.6, y - 0.7, 3.6, y + 0.7, 2.4, 2.9, GM_DK));
  m.push(...box(side < 0 ? 2.6 : -4.4, -11.6, side < 0 ? 4.4 : -2.6, 11.6, 2.4, 2.8, BR));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 12, h: 26, ax: 6, ay: 13, coverage: 6, edgeStep: 0.8, contrast: 'punchy' };
