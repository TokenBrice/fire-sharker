// enemy_rail_cannon_car, Track L (task u2): heavy railway gun car (~26x56). Same underframe/buffer beams as the
// train, four hazard-tipped outrigger jacks, a raised gunmetal barbette and recoil rails. The gun house with its
// long barrel is a 16-direction set replacing enemy_rail_cannon_turret (pivot = car centre).

import { box, lathe, ngon, prism, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, scorch } from '../s2/parts.ts';
import { DARK, DECK_Z, GUNMETAL, OXIDE, bufferBeam, rivets, underframe, flame } from './railParts.ts';

export const CANNON_REAR = -26;
export const CANNON_FRONT = 26;

export function cannonCar(): Mesh {
  const m: Mesh = [];
  m.push(...underframe(CANNON_REAR, CANNON_FRONT));
  m.push(...bufferBeam(CANNON_FRONT, 1), ...bufferBeam(CANNON_REAR, -1));
  // outrigger jacks: arms out to the side with yellow pads
  for (const sy of [-1, 1]) for (const sx of [-1, 1]) {
    const y = sy * 15;
    m.push(...box(Math.min(sx * 10, sx * 15.5), y - 1.5, Math.max(sx * 10, sx * 15.5), y + 1.5, 1, 4, { ...GUNMETAL, bias: 1 }));
    m.push(...box(sx * 15.5 - 1.8, y - 2.2, sx * 15.5 + 1.8, y + 2.2, 0, 2.5, { ...DARK, bias: 1 }));
  }
  // armoured red-oxide hull with sloped sides, gunmetal barbette ring on top
  m.push(...prism([[-11, -24], [11, -24], [11, 20], [7, 24], [-7, 24], [-11, 20]], DECK_Z, 9, { ...OXIDE, topScale: [0.84, 0.92] }));
  m.push(...cylinder(0, 0, 10, 9, 10.5, GUNMETAL, 18));
  m.push(...prism(ngon(0, 0, 8.2, 8.2, 16), 10.5, 10.7, DARK));
  // rear ammo hoist and engine vents
  m.push(...box(-6, -22, 6, -14, 9, 12, { ...M('crane_gunmetal', 1), topScale: [0.85, 0.8] }));
  for (const y of [-20, -18, -16]) m.push(...box(-4, y, 4, y + 0.8, 12, 12.2, DARK));
  m.push(...rivets(-9, 13, 20, 9, 3), ...rivets(9, 13, 20, 9, 3));
  return m;
}

/** Gun house facing down: boxy gunmetal casemate with red-oxide roof plate and a long barrel with muzzle brake. */
export function cannonMount(): Mesh {
  const m: Mesh = [];
  m.push(...prism([[-7, -8], [7, -8], [8, 3], [5, 7], [-5, 7], [-8, 3]], 10, 16, { ...GUNMETAL, bias: 1, topScale: [0.8, 0.82], topShift: [0, -0.4] }));
  m.push(...box(-4, -6, 4, 1, 16, 16.4, M('crane_oxide', 1)));
  m.push(...box(-3, 6, 3, 9, 11, 15, { ...GUNMETAL, topScale: [0.8, 0.7] }));
  // f2: barrel 1 px thicker to the tip; the yellow sight block (which wandered round the roof corner frame to frame)
  // is now a centred hatch on the roof plate
  m.push(...lathe([[8, 2.1], [12, 2.1], [12.5, 1.8], [24, 1.8]], 10, { ...M('crane_gunmetal', 1), cz: 13 }));
  m.push(...lathe([[24, 2.6], [27, 2.6]], 10, { ...DARK, bias: 1, cz: 13 }));
  m.push(...box(-1.8, -4.8, 1.8, -1.2, 16.4, 17, M('steel', 1)));
  return m;
}

/** q1: car art sits CANNON_SHIFT px behind the anchor (front coupler tip at +27); the turret ring moves with it. */
export const CANNON_SHIFT = -2;
export const CANNON_CAR_SPEC: RenderSpec = { w: 40, h: 64, ax: 20, ay: 32, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const CANNON_MOUNT_SPEC: RenderSpec = { w: 62, h: 62, ax: 31, ay: 31, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function cannonCarWreck(): { mesh: Mesh; decals: Decal[] } {
  const car = burnt(cannonCar(), ['crane_oxide'], 7, (t) => t.p[0][0] < -6 && t.p[0][1] > 10 && t.p[0][2] > DECK_Z);
  // the barrel lies across the car, broken off
  const barrel = burnt(lathe([[-4, 1.5], [16, 1.5]], 8, { ...M('crane_gunmetal', 1), cz: 10 }), [], 10).map((t) => ({
    ...t, p: t.p.map((p) => [p[1] * 0.8 - 3, p[0] - 2 + p[1] * 0.45, p[2]]) as typeof t.p,
  }));
  const decals: Decal[] = [scorch([0, 0, 10.5], 'dark_metal', 3), flame([0, -1, 10], true), flame([-5, 16, 8])];
  return { mesh: [...car, ...barrel], decals };
}
