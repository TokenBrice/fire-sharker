#!/usr/bin/env node
// Rail-side installations. Keep every footing inside a single inter-track plaza.
import { box, prism, rect } from './mesh.ts';
import { drum, writeLandmarks, type Landmark } from './buildCoreS7Landmarks.ts';

const iron = 'crane_gunmetal', steel = 'steel', rust = 'rust', dark = 'dark_metal';
const piers = (height: number) => [-11, 11].flatMap(x => [
  ...box(x - 4, -6, x + 4, 6, 0, 4, { mat: dark }),
  ...box(x - 3, -5, x + 3, 5, 4, height, { mat: steel, topScale: 0.76 }),
]);

const landmarks: Landmark[] = [
  { type: 'signal_gantry', shadow: 6, mesh: [
    ...piers(24), ...box(-15, -4, 15, 4, 23, 26, { mat: iron }),
    ...box(-15, -4, 15, -2, 26, 28, { mat: steel }),
    ...[-11, 0, 11].flatMap(x => [
      ...box(x - 3, -1, x + 3, 5, 25, 30, { mat: dark }),
      ...drum(x, 2, 2, 30, 31, x === 0 ? 'core_amber' : 'gunship_teal', 1, 1),
    ]),
  ] },
  { type: 'armored_vent', shadow: 5, mesh: [
    ...box(-13, -14, 13, 14, 0, 9, { mat: iron, topScale: 0.8 }),
    ...box(-9, -11, 9, 11, 9, 10, { mat: dark, bias: -1 }),
    ...[-8, -4, 0, 4, 8].flatMap(y => prism(rect(-9, y - 1, 9, y + 1), 10, 13,
      { mat: steel, topShift: [0, 1] })),
    ...[-11, 11].flatMap(x => box(x - 1, -9, x + 1, 9, 7, 11, { mat: rust })),
  ] },
  { type: 'switch_house', shadow: 7, mesh: [
    ...box(-13, -10, 13, 10, 0, 4, { mat: iron }),
    ...box(-10, -8, 10, 8, 4, 16, { mat: 'citadel_brick' }),
    ...box(-12, -9, 12, 9, 16, 19, { mat: steel, topScale: 0.88 }),
    ...box(-10, -8, 10, 6, 19, 21, { mat: iron }),
    ...[-7, -2, 3].flatMap(x => box(x, 7, x + 4, 10, 9, 15, { mat: 'glass', bias: 2 })),
    ...drum(5, -3, 3, 21, 29, rust), ...drum(5, -3, 2, 29, 30, dark),
    ...[-5, -2, 1].flatMap(y => box(-9, y, -1, y + 1, 21, 22, { mat: steel })),
  ] },
  { type: 'blast_pylon', shadow: 9, mesh: [
    ...box(-11, -9, 11, 9, 0, 6, { mat: dark }),
    ...box(-9, -8, 9, 8, 6, 32, { mat: iron, topScale: 0.62 }),
    ...[-7, 7].flatMap(x => box(x - 2, -6, x + 2, 8, 4, 25, { mat: steel, topScale: 0.58 })),
    ...box(-7, -6, 7, 6, 32, 35, { mat: rust, bias: 1 }),
    ...box(-5, -5, 5, 5, 35, 37, { mat: dark }),
    ...box(-1, -4, 1, 4, 37, 38, { mat: 'core_amber' }),
  ] },
  { type: 'conduit_arch', shadow: 6, mesh: [
    ...piers(12),
    ...[-4, 0, 4].flatMap(y => [-1, 1].flatMap(s =>
      prism(rect(s * 11 - 2, y - 1.5, s * 11 + 2, y + 1.5), 11, 23, {
        mat: rust, topShift: [-s * 10, 0], bias: 1,
      }))),
    ...box(-2, -7, 2, 7, 18, 25, { mat: steel }), ...drum(0, 0, 3, 25, 27, iron),
  ] },
  { type: 'crane_hoist', shadow: 7, mesh: [
    ...box(-13, -10, 13, 11, 0, 3, { mat: dark }),
    ...[-8, 8].flatMap(x => box(x - 3, -8, x + 3, 7, 3, 16, { mat: iron, topScale: 0.78 })),
    ...box(-12, -4, 12, 4, 16, 19, { mat: steel }),
    ...[-7, 7].flatMap(x => drum(x, 0, 5, 19, 22, rust)),
    ...[-7, 7].flatMap(x => drum(x, 0, 3, 22, 23, dark)),
    ...box(-2, 2, 2, 11, 11, 19, { mat: steel }), ...box(-6, 9, 6, 14, 5, 11, { mat: rust, bias: 1 }),
  ] },
];

if (import.meta.url === `file://${process.argv[1]}`) writeLandmarks(9, landmarks);
