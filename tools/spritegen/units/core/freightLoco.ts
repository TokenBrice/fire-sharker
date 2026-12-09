// r1 (core-a): Core Sector 1 armoured freight locomotive (`train_loco`, decorative, 32 px long, nose = +y). Red-oxide
// armoured long hood as the big lit mass (complementary to the valley green), gunmetal cab at the rear with an
// ivory roof and dark visor, radiator grille and exhaust stack on the hood, hazard-striped nose, amber headlamp.

import { box, lathe, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, cylinder } from '../s2/parts.ts';
import { DARK, DECK_Z, GUN, HAZARD, endBeam, underframe } from './freightParts.ts';

const OXIDE = M('crane_oxide', 1);

export function freightLoco(): Mesh {
  const m: Mesh = [];
  m.push(...underframe(-16, 16));
  m.push(...endBeam(16, 1, true), ...endBeam(-16, -1));
  // running boards
  m.push(...box(-8.6, -12, 8.6, 13, DECK_Z, 4.3, { ...DARK, bias: 1 }));
  // long hood: one rounded red-oxide mass closing into a sloped nose
  m.push(...lathe([[-3.5, 6.3], [10, 6.3], [12.6, 5.4], [14.2, 3.2]], 14, { ...OXIDE, cz: DECK_Z + 0.7, rz: 0.95, halfTop: true }));
  // lit roof hatch strip along the hood crown (the big mass gets a bright bevel toward the key light)
  m.push(...box(-3.2, -2.6, 2.4, 5.2, 9.6, 10.6, { ...M('crane_oxide', 2), topScale: [0.75, 0.92] }));
  // dark girth band and radiator grille on the hood top
  m.push(...lathe([[3, 6.5], [4, 6.5]], 14, { ...M('crane_gunmetal', 0), cz: DECK_Z + 0.7, rz: 0.95, halfTop: true }));
  m.push(...box(-2.6, 6.5, 2.6, 10.5, 10, 10.6, DARK));
  for (const y of [7, 8.6]) m.push(...box(-2.2, y, 2.2, y + 0.7, 10.6, 10.8, GUN));
  // exhaust stack
  m.push(...cylinder(0, -0.5, 1.7, 10, 12.6, { ...GUN, bias: 1 }, 10));
  m.push(...cylinder(0, -0.5, 0.9, 12.6, 12.7, DARK, 8));
  // hazard band across the nose
  m.push(...lathe([[12.2, 5.7], [13.2, 5.0]], 14, { ...HAZARD, cz: DECK_Z + 0.8, rz: 0.95, halfTop: true }));
  // cab: chamfered gunmetal block with a red-oxide roof plate and a dark visor facing forward
  m.push(...box(-8.4, -14.5, 8.4, -3.2, 4.3, 12.6, { ...GUN, bias: 1, topScale: [0.84, 0.86] }));
  m.push(...box(-5.2, -12.2, 5.2, -5.6, 12.6, 13.3, { ...M('crane_oxide', 1), topScale: [0.86, 0.8] }));
  m.push(...box(-5.6, -4.2, 5.6, -3.2, 9.2, 11.6, M('dark_metal', 0)));
  return m;
}

export function freightLocoDecals(): Decal[] {
  return [
    { at: [0, 15.4, 5], px: [[-1, 0, 'core_amber', 4], [0, 0, 'core_amber', 4], [1, 0, 'core_amber', 3]] },
    { at: [-5, -3.6, 11], px: [[0, 0, 'glass', 2], [1, 0, 'glass', 3]] },
    { at: [3, -3.6, 11], px: [[0, 0, 'glass', 2], [1, 0, 'glass', 3]] },
  ];
}

export const FREIGHT_LOCO_SPEC: RenderSpec = { w: 26, h: 38, ax: 13, ay: 19, coverage: 7, contrast: 'punchy', maxColours: 16, noCrease: ['core_amber', 'glass'] };
