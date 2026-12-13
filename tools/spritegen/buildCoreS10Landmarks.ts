#!/usr/bin/env node
// Crimson Sovereign flight hardware, energy pylons and ceremonial fittings (Core Sector 10).
import { box, lathe, ngon, prism, rect, type Mesh } from './mesh.ts';
import { drum, writeLandmarks, type Landmark } from './buildCoreS7Landmarks.ts';

const iron = 'navy_hull', red = 'livery_red', gilt = 'teak', plate = 'steel';

function commandSpire(): Mesh {
  return [
    ...prism(ngon(0, 1, 22, 16, 8, Math.PI / 8), 0, 7, { mat: iron, topScale: 0.92 }),
    ...box(-17, -11, 17, 12, 7, 22, { mat: red, topScale: 0.76 }),
    ...box(-20, -8, 20, 11, 22, 26, { mat: gilt, bias: 1 }),
    ...box(-16, -7, 16, 10, 26, 35, { mat: iron }),
    ...[-13, -6, 1, 8].flatMap(x => box(x, 8.5, x + 4.5, 11, 28, 34, { mat: 'glass', bias: 2 })),
    ...box(-17, -8, 17, 10, 35, 39, { mat: gilt, topScale: 0.92, bias: 1 }),
    ...box(-13, -6, 13, 7, 39, 43, { mat: red, topScale: 0.78 }),
    ...drum(0, 0, 6.2, 43, 53, gilt, 0.58, 1),
    ...drum(0, 0, 2.4, 53, 64, plate, 0.6),
    ...[-10, 10].flatMap(x => drum(x, -2, 1.8, 41, 54, plate)),
  ];
}

function thrusterCowling(): Mesh {
  return [
    ...box(-20, -17, 20, 12, 0, 5, { mat: iron, topScale: 0.96 }),
    ...box(-18, -15, 18, 10, 5, 8, { mat: plate, topScale: 0.94 }),
    ...[-9.5, 9.5].flatMap(cx => [
      ...lathe([[-16, 2.5], [-11, 7.5], [6, 7.5], [13, 5]], 12, { cx, cz: 8, mat: red }),
      ...lathe([[2, 7.6], [6, 7.6]], 12, { cx, cz: 8, mat: gilt, bias: 1 }),
      ...lathe([[11, 6], [17, 7.5]], 12, { cx, cz: 8, mat: plate }),
      ...box(cx - 5, 15, cx + 5, 19.5, 5, 9, { mat: 'livery_red', bias: 1 }),
    ]),
    // Central gilded divider fin
    ...box(-2, -13, 2, 12, 8, 17, { mat: gilt, topScale: 0.7, bias: 1 }),
  ];
}

function crimsonBannerBay(): Mesh {
  return [
    ...box(-19, -17, 19, 16, 0, 6, { mat: iron, topScale: 0.96 }),
    ...box(-17, -15, 17, 14, 6, 8, { mat: plate }),
    ...prism([[-13, -13], [13, -13], [13, 10], [0, 19], [-13, 10]], 8, 11, { mat: red }),
    ...box(-20, -15, 20, -11, 11, 15, { mat: gilt, bias: 1 }),
    ...[-11.5, 11.5].flatMap(x => box(x - 1.4, -13, x + 1.4, 9, 11, 12.5, { mat: gilt, bias: 1 })),
    ...prism([[0, -8.5], [8, 0], [0, 9.5], [-8, 0]], 11, 12.5, { mat: gilt, bias: 1 }),
    ...prism([[0, -4.2], [4, 0], [0, 5], [-4, 0]], 12.5, 14, { mat: red }),
    ...[-17, 17].flatMap(x => drum(x, -13, 2.5, 15, 21, plate)),
  ];
}

function solarVane(): Mesh {
  return [
    ...prism(ngon(0, 0, 13, 12, 8, Math.PI / 8), 0, 6, { mat: iron, topScale: 0.9 }),
    ...drum(0, 0, 7.5, 6, 20, iron, 0.76),
    ...box(-21, -2.5, 21, 2.5, 20, 23, { mat: gilt, bias: 1 }),
    ...[-13, 13].flatMap(x => [
      ...box(x - 7.5, -14, x + 7.5, 14, 21, 23.5, { mat: gilt, bias: 1 }),
      ...[-9, 0, 9].flatMap(y => box(x - 6.2, y - 3.6, x + 6.2, y + 3.6, 23.5, 25, { mat: 'glass' })),
      ...box(x - 0.6, -13, x + 0.6, 13, 25, 26.2, { mat: plate }),
    ]),
    ...drum(0, 0, 4.2, 23, 30, red),
    ...drum(0, 0, 2.2, 30, 34, gilt, 1, 1),
  ];
}

function reactorSkylight(): Mesh {
  return [
    ...prism(ngon(0, 0, 20, 19, 8, Math.PI / 8), 0, 6, { mat: iron, topScale: 0.94 }),
    ...drum(0, 0, 17, 6, 9, gilt, 1, 1),
    ...drum(0, 0, 14.5, 9, 13, 'gunship_teal', 0.88, 1),
    ...drum(0, 0, 8.5, 13, 16, 'glass', 0.9, 2),
    ...[-8, 0, 8].flatMap(x => box(x - 1.3, -14, x + 1.3, 14, 12, 17, { mat: iron })),
    ...box(-16, -1.5, 16, 1.5, 16, 18.5, { mat: gilt, bias: 1 }),
    ...[-15, 15].flatMap(x => [-10, 10].flatMap(y => drum(x, y, 2.2, 6, 11, plate))),
  ];
}

function catapultTower(): Mesh {
  return [
    ...box(-16, -15, 16, 15, 0, 5, { mat: plate, topScale: 0.9 }),
    ...prism(rect(-13, -10, 13, 11), 5, 29, { mat: red, topScale: 0.74, topShift: [0, -3] }),
    ...box(-13, -13, 13, 7, 29, 33, { mat: gilt, bias: 1 }),
    ...box(-11, -12, 11, 6, 33, 40, { mat: iron }),
    ...[-8, 0, 8].flatMap(x => drum(x, -4, 2.4, 40, 48, plate)),
    ...box(-9, 4.5, 9, 7, 35, 38.5, { mat: 'glass', bias: 2 }),
    ...box(-14, 8, 14, 13, 5, 12, { mat: iron }),
  ];
}

function aegisPylon(): Mesh {
  return [
    // Tall crimson-and-gilt stratospheric stabilizer pylon with teal plasma coils
    ...prism(ngon(0, 1, 18, 15, 8, Math.PI / 8), 0, 6, { mat: iron, topScale: 0.9 }),
    ...prism(rect(-13, -10, 13, 10), 6, 20, { mat: red, topScale: 0.78 }),
    ...[-9, 9].flatMap(x => box(x - 2.5, -8, x + 2.5, 8, 16, 38, { mat: gilt, topScale: 0.7, bias: 1 })),
    ...box(-6, -6, 6, 6, 20, 44, { mat: iron, topScale: 0.72 }),
    ...[-24, -32, -40].map(nz => -nz).flatMap(z => drum(0, 0, 8.5 - (z - 24) * 0.14, z, z + 3, 'gunship_teal', 1, 1)),
    ...drum(0, 0, 3.2, 44, 56, plate, 0.55),
    ...drum(0, 0, 2.5, 56, 59, 'glass', 1, 2),
  ];
}

function launchDeflector(): Mesh {
  return [
    // Angled armored jet-blast deflector deck assembly with hydraulic struts & floodlights
    ...box(-21, -15, 21, 15, 0, 4.5, { mat: iron, topScale: 0.96 }),
    ...box(-19, -13, 19, 13, 4.5, 7, { mat: plate }),
    // Three slanted blast-shield panels facing south
    ...[-12, 0, 12].flatMap(x => [
      ...prism(rect(x - 5, -9, x + 5, 4), 7, 21, { mat: red, topScale: [0.95, 0.35], topShift: [0, -5] }),
      ...prism(rect(x - 4.2, -8, x + 4.2, 3), 21, 22.5, { mat: gilt, topScale: [0.95, 0.4], topShift: [0, -5], bias: 1 }),
      ...box(x - 1.5, -12, x + 1.5, -6, 7, 17, { mat: plate }),
    ]),
    // Deck edge floodlight pylons
    ...[-18, 18].flatMap(x => [
      ...box(x - 2, 7, x + 2, 13, 7, 15, { mat: iron }),
      ...drum(x, 10, 2.2, 15, 17, 'glass', 1, 2),
    ]),
  ];
}

const landmarks: Landmark[] = [
  { type: 'command_spire', shadow: 12, mesh: commandSpire() },
  { type: 'thruster_cowling', shadow: 7, mesh: thrusterCowling() },
  { type: 'crimson_banner_bay', shadow: 6, mesh: crimsonBannerBay() },
  { type: 'solar_vane', shadow: 8, mesh: solarVane() },
  { type: 'reactor_skylight', shadow: 6, mesh: reactorSkylight() },
  { type: 'catapult_tower', shadow: 10, mesh: catapultTower() },
  { type: 'aegis_pylon', shadow: 11, mesh: aegisPylon() },
  { type: 'launch_deflector', shadow: 7, mesh: launchDeflector() },
];

if (import.meta.url === `file://${process.argv[1]}`) writeLandmarks(10, landmarks);
