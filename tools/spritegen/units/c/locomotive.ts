// enemy_rail_locomotive, Track L (task u2): armoured siege locomotive (~28x64), facing DOWN (front = +y, leading the
// train toward the player). Red-oxide boiler housing as one big rounded mass with gunmetal girth bands, steam dome
// and smoke stack up front, armoured gunmetal cab at the rear with a glowing firebox slit, hazard-striped
// cow-catcher wedge. Shares the rail underframe, buffer beam and coupler of every car (railParts.ts).

import { box, lathe, ngon, prism, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, scorch } from '../s2/parts.ts';
import { DARK, GUNMETAL, HAZARD, OXIDE, bufferBeam, rivets, underframe, flame } from './railParts.ts';

export const LOCO_REAR = -32;
export const LOCO_FRONT = 26;

export function locomotive(): Mesh {
  const m: Mesh = [];
  m.push(...underframe(LOCO_REAR, LOCO_FRONT));
  // running boards: dark walkway strips either side of the boiler
  m.push(...box(-12, -10, 12, 24, 3.5, 4.6, { ...DARK, bias: 1 }));
  // boiler housing: one big half cylinder along y, wider than the cab is tall so it reads as the main lit mass
  m.push(...lathe([[-10, 8.5], [-9, 10.2], [21, 10.2], [23.5, 8.6]], 16, { ...OXIDE, cz: 4, rz: 0.95, halfTop: true }));
  // dark girth bands
  for (const y of [-2, 9]) m.push(...lathe([[y, 10.5], [y + 1.2, 10.5]], 16, { ...M('crane_gunmetal', 0), cz: 4, rz: 0.95, halfTop: true }));
  // f2: one continuous upper-left highlight strip along the boiler (the lit side was split into blotches)
  m.push(...box(-6.6, -9, -4.6, 21, 11.6, 13.4, M('crane_oxide', 2)));
  // steam dome (oxide, bright cap) and a big smoke stack up front with a sooty mouth
  m.push(...lathe([[1, 0.1], [2, 3], [5, 3.6], [8, 3], [9, 0.1]], 12, { ...M('crane_oxide', 1), cz: 13, rz: 0.9 }));
  m.push(...cylinder(0, 17, 4.4, 10, 19, { ...GUNMETAL, bias: 1 }, 14));
  // f2: smaller sooty mouth inside a 2 px lit lip (the stack read as a flat black hole)
  m.push(...prism(ngon(0, 17, 4.6, 4.6, 14), 19, 19.6, { ...M('crane_gunmetal', 2), topScale: 0.95 }));
  m.push(...prism(ngon(0, 17, 2.3, 2.3, 10), 19.6, 19.8, M('dark_metal', -1)));
  m.push(...cylinder(0, -6, 1.4, 12, 15.5, M('brass_bronze', 1), 8));
  // armoured cab: sloped gunmetal box with a red-oxide roof plate and a dark visor slit facing forward
  m.push(...box(-12, -30, 12, -10, 4, 16, { ...GUNMETAL, topScale: [0.86, 0.88], topShift: [0, -0.4] }));
  m.push(...box(-7, -26, 7, -15, 16, 16.8, { ...OXIDE, topScale: [0.9, 0.85] }));
  m.push(...box(-3, -24, 3, -20, 16.8, 17.6, DARK));
  m.push(...box(-8, -11, 8, -10, 11, 14, DARK));
  // tender coal/ammo bunker behind the cab, red oxide
  m.push(...box(-10, -32.5, 10, -29.5, 4, 11, { ...OXIDE, bias: 1, topScale: [0.95, 0.7] }));
  // cow-catcher: gunmetal wedge with hazard chevrons, lamps
  m.push(...bufferBeam(LOCO_FRONT, 1));
  m.push(...prism([[-12, 29], [12, 29], [4, 35], [-4, 35]], 0, 4.5, { ...M('crane_gunmetal', 1), topScale: [0.9, 0.7], topShift: [0, -0.8] }));
  for (const x of [-7, -2.5, 2]) m.push(...prism([[x, 29.5], [x + 2, 29.5], [x + 3.2, 33], [x + 1.2, 33]], 4.5, 4.8, HAZARD));
  for (const s of [-1, 1]) m.push(...box(s * 6 - 1.2, 22.5, s * 6 + 1.2, 24.5, 8, 10, M('marking_yellow', 2)));
  m.push(...bufferBeam(LOCO_REAR, -1));
  // rivet rows on the cab flanks
  m.push(...rivets(-10.5, -28, -13, 15.2, 3, 'crane_gunmetal'), ...rivets(10.5, -28, -13, 15.2, 3, 'crane_gunmetal'));
  return m;
}

/** Firebox glow between cab and boiler, cab visor glints. */
export function locomotiveDecals(): Decal[] {
  return [
    { at: [-2, -10, 14], px: [[0, 0, 'core_amber', 3], [1, 0, 'core_amber', 4], [2, 0, 'core_amber', 4], [3, 0, 'core_amber', 3], [-1, 0, 'core_amber', 2], [4, 0, 'core_amber', 2]] },
  ];
}

/** q1: art sits LOCO_SHIFT px ahead of the anchor (rear coupler tip at -27, see railParts.shiftAlong). */
export const LOCO_SHIFT = 8;
export const LOCO_SPEC: RenderSpec = { w: 36, h: 76, ax: 18, ay: 30, coverage: 7, contrast: 'punchy', maxColours: 16, noCrease: ['core_amber'] };

export function locomotiveWreck(): { mesh: Mesh; decals: Decal[] } {
  // boiler split open: the stack and dome are gone, cab slumped
  const mesh = burnt(locomotive(), ['crane_oxide'], 9, (t) => t.p[0][2] > 13 && t.p[0][1] > -2 && t.p[0][1] < 22);
  const decals: Decal[] = [scorch([0, 6, 13], 'dark_metal', 3), scorch([3, -20, 12], 'dark_metal', 2), flame([0, 4, 13], true), flame([-3, -20, 12], true), flame([4, 18, 12])];
  return { mesh, decals };
}
