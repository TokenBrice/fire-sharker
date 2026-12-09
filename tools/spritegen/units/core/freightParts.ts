// r1 (core-a): shared running gear of the Core Sector 1 decorative armoured freight train (renderer `drawFreightTrain`,
// legacy ids `train_loco`, `train_flatcar_0`, `train_flatcar_1`). The renderer spaces the cars for a 32 px locomotive
// and 28 px cars with a 3 px coupler gap, so every model keeps exactly that length along y. 18 px body, 21 px over the
// bogie frames, which fits the Sector 1 ballast bed. Model space as in mesh.ts: logical px, x right, y down (+y = front,
// the train runs south toward the player, locomotive first), z up.

import { box, prism, type Mesh } from '../../mesh.ts';
import { M, cylinder } from '../s2/parts.ts';

export const HALF_W = 9;
export const DECK_Z = 3.6;
export const DARK = M('dark_metal');
export const GUN = M('crane_gunmetal');
export const HAZARD = M('marking_yellow', 1);

/** Bogie side frames with two wheel bosses each, showing past the body line. */
export function bogie(cy: number): Mesh {
  const m: Mesh = [];
  for (const s of [-1, 1]) {
    m.push(...box(s < 0 ? -10.4 : 8.6, cy - 4, s < 0 ? -8.6 : 10.4, cy + 4, 0, 2.6, { ...DARK, bias: 1 }));
    for (const dy of [-2.4, 2.4]) m.push(...cylinder(s * 10.2, cy + dy, 1.3, 0.4, 3, GUN, 8));
  }
  return m;
}

/** Underframe between y0 (rear) and y1 (front): gunmetal sole bars and deck with a bogie near each end. */
export function underframe(y0: number, y1: number): Mesh {
  return [
    ...bogie(y0 + 5.5), ...bogie(y1 - 5.5),
    ...box(-HALF_W, y0 + 1.5, HALF_W, y1 - 1.5, 0.8, DECK_Z, { ...GUN, bias: -1, topScale: [0.97, 0.99] }),
  ];
}

/** End beam at `y` (dir +1 front, -1 rear): dark beam; `chevrons` adds the yellow hazard stripes (locomotive nose only). */
export function endBeam(y: number, dir: 1 | -1, chevrons = false): Mesh {
  const m: Mesh = [];
  const y0 = dir > 0 ? y - 2 : y, y1 = dir > 0 ? y : y + 2;
  m.push(...box(-HALF_W, y0, HALF_W, y1, 0.8, 5, { ...DARK, bias: 1, topScale: [0.98, 0.8] }));
  if (chevrons) for (const x of [-7, -3, 1.5, 5.5]) m.push(...prism([[x, y0 + 0.2], [x + 1.6, y0 + 0.2], [x + 0.6, y1 - 0.2], [x - 1, y1 - 0.2]], 5, 5.3, HAZARD));
  return m;
}
