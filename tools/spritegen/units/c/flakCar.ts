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
  // f2: front end keeps the oxide locker; the rear end is a low planked deck with two pale steel ammo lockers, so
  // the car no longer reads as the oxide-hulled cannon car at 1x
  m.push(...box(-11, 12, 11, 22, DECK_Z, 10, { ...OXIDE, topScale: [0.9, 0.82] }));
  m.push(...box(-8, 14.5, -1, 19.5, 10, 10.6, GUNMETAL));
  m.push(...box(1, 14.5, 8, 19.5, 10, 10.6, GUNMETAL));
  m.push(...box(-11, -22, 11, -12, DECK_Z, DECK_Z + 1, M('teak', 1)));
  for (const y of [-19.5, -16.5, -13.5]) m.push(...box(-11, y, 11, y + 0.5, DECK_Z + 1, DECK_Z + 1.15, M('teak', -1)));
  for (const x of [-9.5, 3.5]) m.push(...box(x, -21, x + 6, -14.5, DECK_Z + 1, DECK_Z + 4.5, { ...M('steel', 1), topScale: [0.86, 0.84] }));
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
    // f2: 2 px longer, lit steel barrels with pale flash hiders (were short and dark)
    m.push(...lathe([[5, 1.3], [18, 1.3]], 8, { ...M('steel', 1), cx: x, cz: 12 }));
    m.push(...lathe([[18, 1.8], [20, 1.8]], 8, { ...M('livery_ivory', 2), cx: x, cz: 12 }));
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
