#!/usr/bin/env node
// Crimson Sovereign flight hardware and ceremonial fittings.
import { box, lathe, ngon, prism, rect } from './mesh.ts';
import { drum, writeLandmarks, type Landmark } from './buildCoreS7Landmarks.ts';

const iron = 'navy_hull', red = 'livery_red', gilt = 'teak', plate = 'steel';
const landmarks: Landmark[] = [
  { type: 'command_spire', shadow: 12, mesh: [
    ...prism(ngon(0, 1, 18, 13, 8, Math.PI / 8), 0, 6, { mat: iron, topScale: 0.9 }),
    ...box(-13, -8, 13, 9, 6, 21, { mat: red, topScale: 0.7 }),
    ...box(-16, -6, 16, 9, 21, 24, { mat: gilt, bias: 1 }),
    ...box(-13, -5, 13, 8, 24, 32, { mat: iron }),
    ...[-11, -5, 1, 7].flatMap(x => box(x, 7, x + 4, 9, 26, 31, { mat: 'glass', bias: 2 })),
    ...box(-14, -6, 14, 8, 32, 35, { mat: gilt, topScale: 0.9, bias: 1 }),
    ...box(-11, -5, 11, 6, 35, 38, { mat: red, topScale: 0.76 }),
    ...drum(0, 0, 5, 38, 48, gilt, 0.55, 1), ...drum(0, 0, 2, 48, 59, plate, 0.6),
    ...[-8, 8].flatMap(x => drum(x, -2, 1.5, 37, 48, plate)),
  ] },
  { type: 'thruster_cowling', shadow: 6, mesh: [
    ...box(-14, -14, 14, 9, 0, 4, { mat: iron }),
    ...[-7, 7].flatMap(cx => [
      ...lathe([[-13, 2], [-9, 6], [5, 6], [11, 4]], 12, { cx, cz: 6, mat: red }),
      ...lathe([[2, 6], [5, 6]], 12, { cx, cz: 6, mat: gilt, bias: 1 }),
      ...lathe([[9, 5], [14, 6]], 12, { cx, cz: 6, mat: plate }),
      ...box(cx - 4, 13, cx + 4, 17, 4, 7, { mat: 'core_amber', bias: 1 }),
    ]),
  ] },
  { type: 'crimson_banner_bay', shadow: 5, mesh: [
    ...box(-13, -14, 13, 12, 0, 6, { mat: iron }),
    ...prism([[-9, -11], [9, -11], [9, 9], [0, 16], [-9, 9]], 6, 8, { mat: red }),
    ...box(-15, -13, 15, -10, 8, 11, { mat: gilt, bias: 1 }),
    ...[-8, 8].flatMap(x => box(x - 1, -11, x + 1, 8, 8, 9, { mat: gilt, bias: 1 })),
    ...prism([[0, -7], [6, 0], [0, 8], [-6, 0]], 8, 9, { mat: gilt, bias: 1 }),
    ...prism([[0, -3], [3, 0], [0, 4], [-3, 0]], 9, 10, { mat: red }),
  ] },
  { type: 'solar_vane', shadow: 7, mesh: [
    ...drum(0, 0, 6, 0, 16, iron, 0.75),
    ...box(-16, -2, 16, 2, 16, 18, { mat: gilt, bias: 1 }),
    ...[-10, 10].flatMap(x => [
      ...box(x - 6, -11, x + 6, 11, 17, 19, { mat: gilt, bias: 1 }),
      ...[-7, 0, 7].flatMap(y => box(x - 5, y - 3, x + 5, y + 3, 19, 20, { mat: 'glass' })),
      ...box(x, -10, x + 1, 10, 20, 21, { mat: plate }),
    ]),
    ...drum(0, 0, 3, 18, 24, red),
  ] },
  { type: 'reactor_skylight', shadow: 5, mesh: [
    ...drum(0, 0, 15, 0, 5, iron), ...drum(0, 0, 13, 5, 7, gilt, 1, 1),
    ...drum(0, 0, 11, 7, 10, 'gunship_teal', 0.85, 1), ...drum(0, 0, 6, 10, 12, 'glass', 0.9, 1),
    ...[-6, 0, 6].flatMap(x => box(x - 1, -10, x + 1, 10, 9, 13, { mat: iron })),
    ...box(-12, -1, 12, 1, 12, 14, { mat: gilt, bias: 1 }),
  ] },
  { type: 'catapult_tower', shadow: 9, mesh: [
    ...box(-11, -11, 11, 11, 0, 4, { mat: plate, topScale: 0.85 }),
    ...prism(rect(-9, -7, 9, 8), 4, 25, { mat: red, topScale: 0.7, topShift: [0, -3] }),
    ...box(-9, -10, 9, 5, 25, 28, { mat: gilt, bias: 1 }),
    ...box(-8, -9, 8, 4, 28, 33, { mat: iron }),
    ...[-6, 0, 6].flatMap(x => drum(x, -3, 2, 33, 39, plate)),
    ...box(-6, 3, 6, 5, 30, 32, { mat: 'core_amber', bias: 1 }),
  ] },
];

if (import.meta.url === `file://${process.argv[1]}`) writeLandmarks(10, landmarks);
