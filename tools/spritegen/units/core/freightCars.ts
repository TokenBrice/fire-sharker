// r1 (core-a): Core Sector 1 armoured freight train cars (28 px long, decorative). `train_flatcar_0` is a teak
// flatcar under a pale canvas tarp lashed with dark straps (light mass on the dark ballast); `train_flatcar_1` is a
// pale steel tank wagon with a yellow hazard band and a dark filler dome. Both share the locomotive's running gear.

import { box, lathe, type Mesh } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { M, cylinder } from '../s2/parts.ts';
import { DARK, DECK_Z, GUN, endBeam, underframe } from './freightParts.ts';

const HL = 14;

function chassis(): Mesh {
  return [...underframe(-HL, HL), ...endBeam(HL, 1), ...endBeam(-HL, -1)];
}

export function tarpCar(): Mesh {
  const m = chassis();
  // teak deck boards with stake pockets
  m.push(...box(-8.8, -12, 8.8, 12, DECK_Z, 4.4, { ...M('teak', 0), topScale: [0.99, 0.99] }));
  for (const y of [-10, -3.5, 3.5, 10]) for (const s of [-1, 1]) m.push(...box(s * 8.6 - 0.6, y - 0.6, s * 8.6 + 0.6, y + 0.6, 4.4, 6.5, DARK));
  // tarp-covered load: rounded canvas mass
  m.push(...lathe([[-11, 0.5], [-10, 5.6], [10, 5.6], [11, 0.5]], 12, { mat: 'canvas_cream', cz: 4.4, rz: 1.05, halfTop: true }));
  // lashing straps over the tarp
  for (const y of [-6, 0, 6]) m.push(...lathe([[y, 5.9], [y + 1, 5.9]], 12, { ...GUN, cz: 4.4, rz: 1.05, halfTop: true }));
  return m;
}

export function tankCar(): Mesh {
  const m = chassis();
  // cradle saddles
  for (const y of [-8, 8]) m.push(...box(-6, y - 1.2, 6, y + 1.2, DECK_Z, 6.5, { ...DARK, bias: 1 }));
  // tank barrel with domed ends
  m.push(...lathe([[-12.5, 0.5], [-12, 3.6], [-11, 5.4], [-9.5, 6.4], [9.5, 6.4], [11, 5.4], [12, 3.6], [12.5, 0.5]], 16,
    { mat: 'crane_plate', bias: 0, cz: 6, rz: 0.92, halfTop: true }));
  // hazard band and filler dome with a dark hatch
  m.push(...lathe([[-1.4, 6.6], [1.4, 6.6]], 16, { ...M('marking_yellow', 1), cz: 6, rz: 0.92, halfTop: true }));
  m.push(...cylinder(0, -5, 2.6, 10, 13, { ...M('crane_oxide', 1) }, 12));
  m.push(...cylinder(0, -5, 1.3, 13, 13.3, DARK, 8));
  // walkway rail along the top
  m.push(...box(-0.6, 3, 0.6, 10, 11.8, 12.4, DARK));
  return m;
}

export const FREIGHT_CAR_SPEC: RenderSpec = { w: 26, h: 34, ax: 13, ay: 17, coverage: 7, contrast: 'punchy', maxColours: 16 };
