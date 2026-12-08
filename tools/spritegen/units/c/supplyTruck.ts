// enemy_supply_convoy_truck, Track L (task u2): armoured supply truck (~24x46), facing DOWN, 16-direction set (it
// turns to its velocity). Red-oxide armoured cab with a slatted grille and windscreen, cream canvas tilt over the
// cargo bed on dark hoops, three gunmetal axles, ochre jerry cans. Distinct from the Stage 2 desert convoy.

import { box, lathe, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, scorch } from '../s2/parts.ts';
import { DARK, GUNMETAL, OXIDE, flame } from './railParts.ts';

const TILT = M('canvas_cream');

export function supplyTruck(): Mesh {
  const m: Mesh = [];
  for (const y of [-16, -9, 13]) for (const s of [-1, 1]) m.push(...box(s * 11 - 2.2, y - 2.8, s * 11 + 2.2, y + 2.8, 0, 3.8, { ...DARK, bias: 1, topScale: [0.8, 0.8] }));
  m.push(...box(-8.5, -22, 8.5, 20, 1.5, 4, GUNMETAL));
  // cab: bonnet + armoured cabin, windscreen facing down, grille
  m.push(...box(-9, 10, 9, 22, 3, 8, { ...OXIDE, topScale: [0.88, 0.84], topShift: [0, 0.6] }));
  m.push(...box(-9.5, 5, 9.5, 12.5, 3, 12, { ...OXIDE, bias: 1, topScale: [0.9, 0.84] }));
  m.push(...box(-7.5, 12, 7.5, 13, 8, 10.5, M('glass', 1)));
  for (const x of [-5, -2, 1, 4]) m.push(...box(x, 20.5, x + 1.2, 22.5, 4, 7, DARK));
  for (const s of [-1, 1]) m.push(...box(s * 7 - 1, 21.5, s * 7 + 1, 23, 4, 6, M('marking_yellow', 2)));
  // cargo bed + canvas tilt with hoops
  m.push(...box(-10.5, -23, 10.5, 4.5, 3, 5, M('crane_gunmetal', 1)));
  m.push(...lathe([[-22.5, 9.6], [3.8, 9.6]], 12, { ...TILT, cz: 5, rz: 0.8, halfTop: true }));
  for (const y of [-17, -10, -3]) m.push(...lathe([[y, 9.9], [y + 1.1, 9.9]], 12, { ...M('crane_gunmetal', 0), cz: 5, rz: 0.8, halfTop: true }));
  // f2: dark-brown tie-down rails along both canvas skirts (the lit canvas edge merged into sand) and a roof rack
  // with a spare wheel on the cab (separates it from the Stage 2 convoy truck)
  for (const s of [-1, 1]) m.push(...box(s * 10.2 - 0.8, -22.5, s * 10.2 + 0.8, 3.8, 4.5, 6.2, M('teak', 0)));
  m.push(...box(-7.5, 5.8, 7.5, 6.6, 12, 12.6, DARK));
  m.push(...box(-7.5, 10.4, 7.5, 11.2, 12, 12.6, DARK));
  m.push(...lathe([[-3, 0.1], [-2, 2.6], [2, 2.6], [3, 0.1]], 12, { ...M('dark_metal', 1), cx: 3.5, cz: 12.6, rz: 0.5 }).map((t) => ({ ...t, p: t.p.map((p) => [p[0], p[1] + 8.5, p[2]]) as typeof t.p })));
  // jerry cans and spare wheel on the cab back
  m.push(...box(3.5, 3.5, 8, 5, 6, 9.5, M('livery_ochre', 1)));
  m.push(...box(-8, 3.5, -3.5, 5, 6, 9.5, DARK));
  return m;
}

export const SUPPLY_TRUCK_SPEC: RenderSpec = { w: 56, h: 56, ax: 28, ay: 28, coverage: 7, noCrease: ['glass'], contrast: 'punchy', maxColours: 16 };
export const SUPPLY_TRUCK_WRECK_SPEC: RenderSpec = { w: 30, h: 50, ax: 15, ay: 25, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function supplyTruckWreck(): { mesh: Mesh; decals: Decal[] } {
  const mesh = burnt(supplyTruck(), ['crane_oxide'], 5, (t) => t.mat === 'canvas_cream');
  const decals: Decal[] = [scorch([0, -9, 5], 'dark_metal', 2), flame([0, -10, 5], true), flame([2, 9, 11])];
  return { mesh, decals };
}
