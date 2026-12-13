#!/usr/bin/env node
// Rail-side fortifications and industrial yards (Core Sector 9).
// Keep footprints <= 48 px wide so every footing sits cleanly inside a single inter-track plaza.
import { box, ngon, prism, rect, type Mesh } from './mesh.ts';
import { drum, writeLandmarks, type Landmark } from './buildCoreS7Landmarks.ts';

const iron = 'crane_gunmetal', steel = 'steel', rust = 'rust', dark = 'dark_metal';
const piers = (height: number): Mesh => [-14, 14].flatMap(x => [
  ...box(x - 4.5, -8, x + 4.5, 8, 0, 5, { mat: dark }),
  ...box(x - 3.5, -6.5, x + 3.5, 6.5, 5, height, { mat: steel, topScale: 0.78 }),
]);

function signalGantry(): Mesh {
  return [
    ...piers(28),
    ...box(-19, -5.5, 19, 5.5, 27, 31, { mat: iron, topScale: 0.95 }),
    ...box(-19, -5.5, 19, -2.5, 31, 34, { mat: steel }),
    ...[-13, 0, 13].flatMap(x => [
      ...box(x - 3.5, -1.5, x + 3.5, 6.5, 29, 36, { mat: dark }),
      ...drum(x, 2.5, 2.6, 36, 38, x === 0 ? 'livery_red' : 'gunship_teal', 1, 1),
    ]),
    // Copper conduit trunk along west pier
    ...box(-18, 4, -15, 8, 5, 29, { mat: rust }),
  ];
}

function armoredVent(): Mesh {
  return [
    ...box(-18, -16, 18, 16, 0, 5, { mat: dark, topScale: 0.96 }),
    ...box(-16, -15, 16, 15, 5, 14, { mat: iron, topScale: 0.84 }),
    ...box(-12, -12, 12, 12, 14, 16, { mat: dark, bias: -1 }),
    ...[-9, -4.5, 0, 4.5, 9].flatMap(y => prism(rect(-11.5, y - 1.3, 11.5, y + 1.3), 16, 20,
      { mat: steel, topShift: [0, 1.4] })),
    ...[-14, 14].flatMap(x => box(x - 1.8, -12, x + 1.8, 12, 11, 18, { mat: rust, bias: 1 })),
    // Pressure bypass drums on north wall
    ...[-7, 7].flatMap(x => drum(x, -14, 3.2, 5, 17, steel)),
  ];
}

function switchHouse(): Mesh {
  return [
    ...box(-18, -14, 18, 14, 0, 5, { mat: iron, topScale: 0.96 }),
    ...box(-15, -11, 15, 11, 5, 19, { mat: 'citadel_brick', topScale: 0.97 }),
    ...box(-17, -12, 17, 12, 19, 23, { mat: steel, topScale: 0.9 }),
    ...box(-14, -10, 14, 9, 23, 27, { mat: iron }),
    // Glazed signalman bay windows along south wall
    ...[-11, -5, 1, 7].flatMap(x => box(x, 10, x + 4.2, 12.5, 11, 17.5, { mat: 'glass', bias: 2 })),
    // Brick chimney & roof antenna rack
    ...drum(8, -4, 4, 27, 40, rust, 0.82),
    ...drum(8, -4, 2.8, 40, 42, dark),
    ...[-11, -6, -1].flatMap(x => box(x - 0.8, -6, x + 0.8, 4, 27, 29, { mat: steel })),
    ...box(-12, -8, -1, -6, 27, 34, { mat: steel }),
  ];
}

function blastPylon(): Mesh {
  return [
    ...box(-16, -14, 16, 14, 0, 6, { mat: dark, topScale: 0.95 }),
    ...prism(ngon(0, 0, 15, 13, 8, Math.PI / 8), 6, 38, { mat: iron, topScale: 0.64 }),
    ...[-11, 11].flatMap(x => box(x - 3, -9, x + 3, 10, 5, 30, { mat: steel, topScale: 0.6 })),
    ...box(-10, -8, 10, 8, 38, 42, { mat: rust, bias: 1 }),
    ...box(-7.5, -6.5, 7.5, 6.5, 42, 46, { mat: dark }),
    ...box(-3, -5, 3, 5, 46, 48, { mat: 'gunship_teal', bias: 1 }),
  ];
}

function conduitArch(): Mesh {
  return [
    ...piers(16),
    ...[-6, 0, 6].flatMap(y => [-1, 1].flatMap(s =>
      prism(rect(s * 14 - 2.5, y - 1.8, s * 14 + 2.5, y + 1.8), 14, 29, {
        mat: rust, topShift: [-s * 12, 0], bias: 1,
      }))),
    ...box(-4, -10, 4, 10, 23, 31, { mat: steel, topScale: 0.92 }),
    ...drum(0, 0, 4.5, 31, 35, iron),
    ...drum(0, 0, 2.4, 35, 37, 'gunship_teal', 1, 1),
  ];
}

function craneHoist(): Mesh {
  return [
    ...box(-18, -14, 18, 15, 0, 4, { mat: dark, topScale: 0.96 }),
    ...[-12, 12].flatMap(x => box(x - 3.6, -11, x + 3.6, 10, 4, 21, { mat: iron, topScale: 0.8 })),
    ...box(-17, -6, 17, 6, 21, 25, { mat: steel }),
    ...[-9, 9].flatMap(x => drum(x, 0, 6.2, 25, 29, rust)),
    ...[-9, 9].flatMap(x => drum(x, 0, 3.6, 29, 31, dark)),
    ...box(-3, 2, 3, 14, 14, 24, { mat: steel }),
    ...box(-9, 10, 9, 16, 7, 14, { mat: rust, bias: 1 }),
  ];
}

function radarArray(): Mesh {
  return [
    // Armored octagonal fortification telemetry station
    ...prism(ngon(0, 0, 17, 16, 8, Math.PI / 8), 0, 6, { mat: dark, topScale: 0.94 }),
    ...prism(ngon(0, 0, 14, 13, 8, Math.PI / 8), 6, 16, { mat: iron, topScale: 0.88 }),
    ...box(-12, 6, 12, 13, 6, 15, { mat: rust }),
    // Rotating slotted dipole array & twin mast arms
    ...drum(0, -1, 7, 16, 26, steel, 0.82),
    ...box(-15, -3, 15, 2, 25, 31, { mat: steel, bias: 1 }),
    ...[-11, -5, 1, 7, 12].flatMap(x => box(x - 1, -4, x + 1, 3, 27, 33, { mat: iron })),
    ...drum(0, -1, 2.5, 31, 41, 'gunship_teal', 1, 1),
  ];
}

function searchlightTower(): Mesh {
  return [
    // Stepped bastion spotlight plinth with parabolic reflector housing
    ...box(-17, -15, 17, 15, 0, 5, { mat: dark, topScale: 0.95 }),
    ...box(-14, -12, 14, 12, 5, 15, { mat: iron, topScale: 0.86 }),
    ...box(-12, -10, 12, 10, 15, 23, { mat: steel, topScale: 0.88 }),
    // Generator cabinet on west flank
    ...box(-16, -6, -11, 8, 5, 13, { mat: rust }),
    // Parabolic spotlight drum & glazed emitter lens
    ...drum(0, -1, 9.5, 23, 30, iron, 0.92),
    ...drum(0, -1, 7.2, 30, 32, 'glass', 1, 2),
    ...[-8, 8].flatMap(x => box(x - 1.5, -6, x + 1.5, 6, 22, 31, { mat: steel })),
  ];
}

const landmarks: Landmark[] = [
  { type: 'signal_gantry', shadow: 7, mesh: signalGantry() },
  { type: 'armored_vent', shadow: 6, mesh: armoredVent() },
  { type: 'switch_house', shadow: 8, mesh: switchHouse() },
  { type: 'blast_pylon', shadow: 10, mesh: blastPylon() },
  { type: 'conduit_arch', shadow: 7, mesh: conduitArch() },
  { type: 'crane_hoist', shadow: 8, mesh: craneHoist() },
  { type: 'radar_array', shadow: 8, mesh: radarArray() },
  { type: 'searchlight_tower', shadow: 9, mesh: searchlightTower() },
];

if (import.meta.url === `file://${process.argv[1]}`) writeLandmarks(9, landmarks);
