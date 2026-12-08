// Shared parts for the Classic rail roster (assets/sprites/c-rail, task u2). Every car of the train is built on the
// same underframe so coupled cars read as one train: 24 px body width, 20 px bogie frames, buffer beams with
// yellow/black hazard chevrons, centre couplers at the same height, gunmetal running gear and red-oxide armour.
// Model space as in mesh.ts: logical px, x right, y down (+y = front, toward the player), z up.

import { box, prism, translate, type Mesh, type V3 } from '../../mesh.ts';
import type { Decal } from '../../render.ts';
import { M, cylinder } from '../s2/parts.ts';

export const OXIDE = M('crane_oxide');
export const GUNMETAL = M('crane_gunmetal');
export const DARK = M('dark_metal');
export const HAZARD = M('marking_yellow', 1);

/** Half body width of every rail car (the 24 px shared wheelbase envelope). */
export const CAR_HALF = 12;
/** Deck (top of the underframe) height. */
export const DECK_Z = 4;

/** Bogie side frames with wheel bosses showing 1 px past the body line at each axle. */
export function bogie(cy: number): Mesh {
  const m: Mesh = [];
  for (const s of [-1, 1]) {
    m.push(...box(s < 0 ? -12.6 : 10.6, cy - 5, s < 0 ? -10.6 : 12.6, cy + 5, 0, 3, { ...DARK, bias: 1 }));
    for (const dy of [-3, 3]) m.push(...cylinder(s * 12.4, cy + dy, 1.6, 0.5, 3.4, GUNMETAL, 8));
  }
  return m;
}

/** Underframe from y0 (rear) to y1 (front): oxide sole bars with a gunmetal deck plate and bogies near each end. */
export function underframe(y0: number, y1: number): Mesh {
  const m: Mesh = [];
  m.push(...bogie(y0 + 7), ...bogie(y1 - 7));
  m.push(...box(-CAR_HALF, y0, CAR_HALF, y1, 1, DECK_Z, { ...OXIDE, bias: -1, topScale: [0.96, 0.99] }));
  return m;
}

/**
 * Buffer beam across the car end at `y` (`dir` = +1 front, -1 rear): beam with diagonal hazard chevrons, two
 * buffers and the centre coupler hook sticking out 3 px.
 */
export function bufferBeam(y: number, dir: 1 | -1): Mesh {
  const m: Mesh = [];
  const y0 = dir > 0 ? y - 3 : y, y1 = dir > 0 ? y : y + 3;
  m.push(...box(-CAR_HALF, y0, CAR_HALF, y1, 1, 6, { ...DARK, bias: 1, topScale: [0.98, 0.8] }));
  // chevrons: yellow slanted bars on the dark beam
  for (let x = -11; x < 11; x += 4) {
    m.push(...prism([[x, y0 + 0.3], [x + 2, y0 + 0.3], [x + 1, y1 - 0.3], [x - 1, y1 - 0.3]], 6, 6.3, HAZARD));
  }
  for (const s of [-1, 1]) m.push(...cylinder(s * 8, y + dir * 1.2, 1.5, 2.5, 5, M('crane_gunmetal', 1), 8, 1.2));
  m.push(...box(-1.5, dir > 0 ? y : y - 3, 1.5, dir > 0 ? y + 3 : y, 2.5, 4.5, { ...DARK, bias: 1 }));
  return m;
}

/** Row of 1 px rivets (raised dots, one tone darker) along y at x. */
export function rivets(x: number, y0: number, y1: number, z: number, step = 4, mat = 'crane_oxide'): Mesh {
  const m: Mesh = [];
  for (let y = y0; y <= y1; y += step) m.push(...box(x - 0.5, y, x + 0.5, y + 1, z, z + 0.3, M(mat, -1)));
  return m;
}

/** Irregular burning-wreck flame decal (amber core, yellow-white tip, dark smoke fringe), not a badge shape. */
export function flame(at: V3, big = false): Decal {
  const px: [number, number, string, number][] = [
    [0, 0, 'core_amber', 3], [1, 0, 'core_amber', 2], [0, -1, 'core_amber', 4], [-1, 1, 'core_amber', 2], [1, 1, 'core_amber', 1],
    [2, 1, 'dark_metal', 1], [0, 1, 'core_amber', 2],
  ];
  if (big) px.push([-1, 0, 'core_amber', 3], [-1, -1, 'core_amber', 3], [-1, -2, 'core_amber', 4], [2, 0, 'core_amber', 2], [1, -1, 'core_amber', 3],
    [-2, 1, 'core_amber', 1], [2, 2, 'dark_metal', 1], [3, 1, 'dark_metal', 0], [0, 2, 'core_amber', 1]);
  return { at, px };
}

/**
 * q1: moves a car's art along the track relative to its sim anchor, so cars spawned 45 ticks apart on the `rail`
 * path (1.1875 px/tick, ~53.4 px apart, Core sector 3) touch coupler to coupler instead of overlapping.
 */
export function shiftAlong<T extends { mesh: Mesh; decals?: Decal[] }>(model: T, dy: number): T {
  return { ...model, mesh: translate(model.mesh, [0, dy, 0]), decals: (model.decals ?? []).map((d) => ({ ...d, at: [d.at[0], d.at[1] + dy, d.at[2]] as V3 })) };
}
