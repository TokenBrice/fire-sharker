#!/usr/bin/env node
// Offshore signal stations, hydrophone arrays and loading platforms (Core Sector 8).
// Keep footprints <= 48 px wide so every rig landmark fits cleanly inside the 54 px breakwater deck.
import { box, ngon, prism, rect, rotZ, type Mesh } from './mesh.ts';
import { drum, writeLandmarks, type Landmark } from './buildCoreS7Landmarks.ts';

const iron = 'navy_hull', steel = 'naval_steel', oxide = 'crane_oxide', white = 'ship_upper_pale';

function derrick(): Mesh {
  const mesh: Mesh = [
    ...box(-17, -14, 17, 14, 0, 5, { mat: iron, topScale: 0.96 }),
    ...box(-15, -12, 15, 12, 5, 8, { mat: steel, topScale: 0.95 }),
    // Pump shed on west apron
    ...box(-15, 4, -5, 12, 8, 15, { mat: oxide, topScale: 0.92 }),
    ...box(-13, 10, -7, 13, 10, 13, { mat: 'glass', bias: 1 }),
  ];
  for (const x of [-12, 12]) for (const y of [-9, 9]) {
    mesh.push(...prism(rect(x - 2, y - 2, x + 2, y + 2), 8, 50,
      { mat: steel, bias: 1, topShift: [-0.72 * x, -0.72 * y] }));
  }
  for (const z of [16, 30, 44]) {
    const w = 15 - z / 5.2;
    mesh.push(
      ...box(-w, -w + 2, w, w - 2, z, z + 3, { mat: oxide, bias: 1 }),
      ...box(1 - w, 3 - w, w - 1, w - 3, z + 3, z + 4.5, { mat: iron }),
    );
  }
  return [...mesh, ...drum(0, 0, 2.8, 48, 54, oxide), ...box(-1.2, -1.2, 1.2, 1.2, 54, 62, { mat: white })];
}

function radar(): Mesh {
  const mesh: Mesh = [
    ...box(-16, -15, 16, 15, 0, 5, { mat: iron, topScale: 0.95 }),
    ...drum(0, 1, 13, 5, 12, steel, 0.88),
    ...box(-11, 5, 11, 13, 5, 14, { mat: iron }),
    ...box(-8, 11, 8, 14, 8, 12, { mat: 'glass', bias: 1 }),
    ...drum(0, 1, 8, 12, 30, steel, 0.68),
    ...drum(0, 1, 9.5, 29, 32, oxide, 1, 1),
  ];
  const dish: Mesh = [
    ...prism(ngon(0, 0, 17, 7.5, 14), 32, 37, { mat: white, topScale: 1.14 }),
    ...prism(ngon(0, 0, 15.5, 6.2, 14), 37, 38.5, { mat: steel }),
  ];
  for (const x of [-10, -5, 0, 5, 10]) dish.push(...box(x - 0.5, -5, x + 1, 5, 38.5, 40, { mat: white, bias: 1 }));
  return [...mesh, ...rotZ(dish, -0.35), ...drum(0, 0, 2, 39, 48, 'livery_red', 1, 1)];
}

function breakwaterCrane(): Mesh {
  return [
    ...box(-18, -14, 18, 14, 0, 4, { mat: iron, topScale: 0.96 }),
    ...[-11, 11].flatMap(x => box(x - 2.6, -12, x + 2.6, 12, 4, 13, { mat: steel, topScale: 0.9 })),
    ...box(-14, -9, 14, 9, 13, 18, { mat: iron }),
    ...box(1, -9, 14, 8, 18, 30, { mat: oxide, topScale: 0.92, bias: 1 }),
    ...box(4, 6, 12, 9.5, 22, 27, { mat: 'glass', bias: 1 }),
    ...[-4, 4].flatMap(y => box(-20, y - 1.4, 16, y + 1.4, 28, 33, { mat: oxide, bias: 1 })),
    ...[-17, -11, -5, 1, 7].flatMap(x => box(x, -5, x + 2.4, 5, 29, 31.5, { mat: steel })),
    ...box(-19, -1.5, -16.5, 1.5, 7, 31, { mat: iron }),
    ...box(-21, -4.5, -14.5, 4.5, 3, 9, { mat: white, topScale: 0.92 }),
  ];
}

function stormLighthouse(): Mesh {
  return [
    ...prism(ngon(0, 0, 17, 17, 8, Math.PI / 8), 0, 6, { mat: iron, topScale: 0.9 }),
    ...prism(ngon(0, 0, 13.5, 13.5, 8, Math.PI / 8), 6, 12, { mat: steel, topScale: 0.88 }),
    // Keeper's annex on east flank
    ...box(6, -6, 16, 7, 6, 15, { mat: white, topScale: 0.94 }),
    ...box(6, -7, 16.5, 7.5, 15, 18, { mat: oxide }),
    // Banded beacon tower
    ...drum(0, 0, 10.5, 12, 23, white, 0.88, 1),
    ...drum(0, 0, 9.3, 23, 34, 'livery_red', 0.86),
    ...drum(0, 0, 8.2, 34, 44, white, 0.84, 1),
    ...drum(0, 0, 9.8, 44, 47, iron),
    ...drum(0, 0, 6.2, 47, 54, 'glass', 1, 1),
    ...drum(0, 0, 7.5, 54, 60, 'livery_red', 0.25, 1),
  ];
}

function helipadDeck(): Mesh {
  return [
    // Elevated octagonal landing deck on corner stanchions
    ...[-13, 13].flatMap(x => [-12, 12].flatMap(y => box(x - 2.2, y - 2.2, x + 2.2, y + 2.2, 0, 6, { mat: iron }))),
    ...prism(ngon(0, 0, 20, 20, 8, Math.PI / 8), 5, 10, { mat: steel, topScale: 0.96 }),
    ...drum(0, 0, 17, 10, 11.5, oxide, 1, 1),
    ...drum(0, 0, 14.5, 11.5, 12.8, white),
    ...drum(0, 0, 12, 12.8, 14, 'gunship_teal'),
    ...[-5, 5].flatMap(x => box(x - 1.4, -7.5, x + 1.4, 7.5, 14, 15.2, { mat: white, bias: 1 })),
    ...box(-5, -1.4, 5, 1.4, 14, 15.2, { mat: white, bias: 1 }),
    // Perimeter safety lights & small control booth
    ...[-16, 16].flatMap(x => drum(x, -9, 1.8, 10, 14, 'livery_red', 1, 1)),
    ...box(-17, 10, -8, 16, 10, 16, { mat: iron }),
    ...box(-16, 14, -9, 16.5, 12, 15, { mat: 'glass', bias: 1 }),
  ];
}

function mooringBuoy(): Mesh {
  return [
    ...drum(0, 0, 12, 0, 4, iron, 0.95),
    ...drum(0, 0, 11.5, 4, 9, 'livery_red', 0.8, 1),
    ...drum(0, 0, 8.5, 9, 15, white, 0.72),
    ...[-4, 4].flatMap(x => box(x - 1, -4, x + 1, 4, 15, 25, { mat: steel })),
    ...box(-5, -5, 5, 5, 23, 25, { mat: 'livery_red' }),
    ...drum(0, 0, 3.2, 25, 31, white, 0.7),
    ...drum(0, 0, 2.5, 31, 34, 'livery_red', 1, 1),
  ];
}

function sonarDome(): Mesh {
  return [
    // Reinforced offshore hydrophone telemetry plinth & radome
    ...box(-18, -15, 18, 15, 0, 5, { mat: iron, topScale: 0.96 }),
    ...box(-15, -12, 15, 12, 5, 10, { mat: steel, topScale: 0.92 }),
    // Armored radome hemisphere
    ...drum(-2, -1, 11.5, 10, 16, 'gunship_teal', 0.92, 1),
    ...drum(-2, -1, 10.2, 16, 22, white, 0.78, 1),
    ...drum(-2, -1, 7.2, 22, 27, white, 0.52, 1),
    // Ribbed steel retaining straps over dome
    ...box(-14, -2, 10, 0.5, 10, 27.5, { mat: iron }),
    ...box(-3.2, -13, -0.8, 11, 10, 27.5, { mat: iron }),
    // Telemetry mast & cable duct on east side
    ...box(10, -10, 16, 10, 10, 17, { mat: oxide, topScale: 0.9 }),
    ...drum(13, -5, 1.8, 17, 37, steel),
    ...box(10, -6, 16, -4, 30, 32, { mat: white }),
  ];
}

function stormSilo(): Mesh {
  return [
    // Breakwater ballast tank + oxide pump bridge
    ...box(-18, -15, 18, 15, 0, 5, { mat: iron, topScale: 0.96 }),
    ...drum(-6, 0, 10.5, 5, 25, steel, 0.95),
    ...drum(-6, 0, 11.2, 13, 16, oxide, 1, 1),
    ...drum(-6, 0, 9.8, 25, 29, white, 0.65),
    // Twin vertical ballast risers + pump house on east flank
    ...box(5, -11, 16, 11, 5, 16, { mat: iron, topScale: 0.94 }),
    ...box(6, -9, 15, 9, 16, 19, { mat: oxide, topScale: 0.92 }),
    ...drum(10, -5, 3.6, 19, 32, steel),
    ...drum(10, 5, 3.6, 19, 28, steel),
    // Overhead pipe bridge linking tank and pump house
    ...box(-7, -2.5, 11, 2.5, 22, 25.5, { mat: oxide, bias: 1 }),
  ];
}

const landmarks: Landmark[] = [
  { type: 'oil_derrick', shadow: 9, mesh: derrick() },
  { type: 'radar_mast', shadow: 8, mesh: radar() },
  { type: 'breakwater_crane', shadow: 7, mesh: breakwaterCrane() },
  { type: 'storm_lighthouse', shadow: 10, mesh: stormLighthouse() },
  { type: 'helipad_deck', shadow: 5, mesh: helipadDeck() },
  { type: 'mooring_buoy', shadow: 4, mesh: mooringBuoy() },
  { type: 'sonar_dome', shadow: 7, mesh: sonarDome() },
  { type: 'storm_silo', shadow: 8, mesh: stormSilo() },
];

if (import.meta.url === `file://${process.argv[1]}`) writeLandmarks(8, landmarks);
