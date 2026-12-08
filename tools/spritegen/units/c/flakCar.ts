// enemy_rail_flak_car, Track L (task u2): armoured flat car (~26x50), same underframe and buffer beams as the rest of
// the train. Octagonal gunmetal blast wall around the mount pit, red-oxide ready-ammo lockers at both ends. The
// twin flak mount is a 16-direction set replacing enemy_rail_flak_turret (pivot = car centre, legacy offset 0).

import { box, lathe, ngon, prism, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, ringWall, scorch } from '../s2/parts.ts';
import { DARK, DECK_Z, GUNMETAL, OXIDE, bufferBeam, rivets, underframe, flame } from './railParts.ts';

export const FLAK_REAR = -23;
export const FLAK_FRONT = 23;

export function flakCar(): Mesh {
  const m: Mesh = [];
  m.push(...underframe(FLAK_REAR, FLAK_FRONT));
  m.push(...bufferBeam(FLAK_FRONT, 1), ...bufferBeam(FLAK_REAR, -1));
  // ammo lockers at both ends: big oxide boxes with gunmetal lids
  for (const s of [-1, 1]) {
    const y0 = s > 0 ? 12 : -22, y1 = s > 0 ? 22 : -12;
    m.push(...box(-11, y0, 11, y1, DECK_Z, 10, { ...OXIDE, topScale: [0.9, 0.82] }));
    m.push(...box(-8, y0 + 2.5, -1, y1 - 2.5, 10, 10.6, GUNMETAL));
    m.push(...box(1, y0 + 2.5, 8, y1 - 2.5, 10, 10.6, GUNMETAL));
  }
  // blast wall ring around the pit
  m.push(...ringWall(ngon(0, 0, 11.6, 11, 8, Math.PI / 8), 2.6, DECK_Z, 9, { ...GUNMETAL, bias: 1 }));
  m.push(...prism(ngon(0, 0, 9, 8.5, 8, Math.PI / 8), DECK_Z, DECK_Z + 0.4, M('dark_metal', 0)));
  m.push(...rivets(-11.5, -9, 9, DECK_Z, 3), ...rivets(11.5, -9, 9, DECK_Z, 3));
  return m;
}

/** Twin 37 mm flak mount, facing down: round turntable, armoured gun shield, two long barrels with flash hiders. */
export function flakMount(): Mesh {
  const m: Mesh = [];
  m.push(...cylinder(0, 0, 7.5, 8, 10, GUNMETAL, 16));
  m.push(...box(-6.5, -5.5, 6.5, 3, 10, 14, { ...M('crane_oxide', 1), topScale: [0.82, 0.8] }));
  m.push(...prism([[-6.5, 2.5], [6.5, 2.5], [5.5, 5.5], [-5.5, 5.5]], 9, 14, { ...M('crane_gunmetal', 1), topScale: [0.9, 0.6], topShift: [0, -0.5] }));
  for (const x of [-2.6, 2.6]) {
    m.push(...lathe([[5, 1.2], [16, 1.2]], 8, { ...DARK, bias: 1, cx: x, cz: 12 }));
    m.push(...lathe([[16, 1.7], [18, 1.7]], 8, { ...M('crane_gunmetal', 1), cx: x, cz: 12 }));
  }
  m.push(...box(-1.5, -7, 1.5, -4, 9, 12, M('marking_yellow', 0)));
  return m;
}

export const FLAK_CAR_SPEC: RenderSpec = { w: 34, h: 58, ax: 17, ay: 29, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const FLAK_MOUNT_SPEC: RenderSpec = { w: 40, h: 40, ax: 20, ay: 20, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function flakCarWreck(): { mesh: Mesh; decals: Decal[] } {
  const car = burnt(flakCar(), ['crane_oxide'], 6, (t) => t.p[0][0] > 4 && t.p[0][1] < -12 && t.p[0][2] > DECK_Z);
  const decals: Decal[] = [scorch([0, 0, DECK_Z + 1], 'dark_metal', 3), flame([-1, 1, 6], true), flame([5, 16, 10])];
  return { mesh: car, decals };
}

/** Generic burnt-out rail car (legacy `husk_rail_car`): stripped flat car, nothing left above the deck. */
export function railCarHusk(): { mesh: Mesh; decals: Decal[] } {
  const car = burnt(flakCar(), ['crane_oxide'], 5, (t) => Math.abs(t.p[0][1]) < 11 && t.p[0][2] > DECK_Z + 0.5);
  return { mesh: car, decals: [scorch([0, 0, DECK_Z], 'dark_metal', 3), flame([2, -2, 5], true)] };
}
