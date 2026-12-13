#!/usr/bin/env node
// Offshore signal stations and loading platforms.
import { box, ngon, prism, rect, rotZ, type Mesh } from './mesh.ts';
import { drum, writeLandmarks, type Landmark } from './buildCoreS7Landmarks.ts';

const iron = 'navy_hull', steel = 'naval_steel', oxide = 'crane_oxide', white = 'ship_upper_pale';

function derrick(): Mesh {
  const mesh = box(-12, -10, 12, 10, 0, 4, { mat: iron });
  for (const x of [-9, 9]) for (const y of [-7, 7]) {
    mesh.push(...prism(rect(x - 1.5, y - 1.5, x + 1.5, y + 1.5), 4, 44,
      { mat: steel, bias: 1, topShift: [-0.7 * x, -0.7 * y] }));
  }
  for (const z of [12, 27, 42]) {
    const w = 12 - z / 6;
    mesh.push(...box(-w, -w + 2, w, w - 2, z, z + 3, { mat: oxide, bias: 1 }),
      ...box(1 - w, 3 - w, w - 1, w - 3, z + 3, z + 4, { mat: iron }));
  }
  return [...mesh, ...box(-1, -1, 1, 1, 43, 53, { mat: white })];
}

function radar(): Mesh {
  const mesh = drum(0, 1, 10, 0, 6, iron, 0.85);
  mesh.push(...drum(0, 1, 6, 6, 25, steel, 0.6), ...drum(0, 1, 7, 24, 27, oxide));
  const dish = prism(ngon(0, 0, 14, 6, 14), 27, 32, { mat: white, topScale: 1.14 });
  dish.push(...prism(ngon(0, 0, 13, 5, 14), 32, 33, { mat: steel }));
  for (const x of [-8, -4, 0, 4, 8]) dish.push(...box(x, -4, x + 1, 4, 33, 34, { mat: white, bias: 1 }));
  return [...mesh, ...rotZ(dish, -0.35), ...drum(0, 0, 1.5, 33, 41, 'livery_red')];
}

const landmarks: Landmark[] = [
  { type: 'oil_derrick', shadow: 10, mesh: derrick() },
  { type: 'radar_mast', shadow: 8, mesh: radar() },
  { type: 'breakwater_crane', shadow: 7, mesh: [
    ...[-8, 8].flatMap(x => box(x - 2, -10, x + 2, 10, 0, 8, { mat: steel })),
    ...box(-10, -7, 10, 7, 8, 12, { mat: iron }),
    ...box(1, -7, 11, 6, 12, 23, { mat: oxide, topScale: 0.9, bias: 1 }),
    ...box(3, 4, 9, 7, 17, 21, { mat: 'glass', bias: 1 }),
    ...[-3, 3].flatMap(y => box(-17, y - 1, 13, y + 1, 22, 26, { mat: oxide, bias: 1 })),
    ...[-15, -10, -5, 0].flatMap(x => box(x, -4, x + 2, 4, 23, 25, { mat: steel })),
    ...box(-16, -1, -14, 1, 4, 25, { mat: iron }), ...box(-18, -3, -12, 3, 1, 6, { mat: white }),
  ] },
  { type: 'storm_lighthouse', shadow: 11, mesh: [
    ...drum(0, 0, 12, 0, 6, iron, 0.8), ...drum(0, 0, 9, 6, 16, white, 0.88, 1),
    ...drum(0, 0, 8, 16, 26, 'livery_red', 0.85), ...drum(0, 0, 7, 26, 36, white, 0.8, 1),
    ...drum(0, 0, 8, 36, 39, iron), ...drum(0, 0, 5, 39, 46, 'core_amber', 1, 1),
    ...drum(0, 0, 6, 46, 51, 'livery_red', 0.22, 1),
  ] },
  { type: 'helipad_deck', shadow: 4, mesh: [
    ...prism(ngon(0, 0, 17, 17, 8, Math.PI / 8), 0, 4, { mat: iron }),
    ...drum(0, 0, 14, 4, 5, oxide, 1, 1), ...drum(0, 0, 12, 5, 6, white),
    ...drum(0, 0, 10, 6, 7, 'gunship_teal'),
    ...[-4, 4].flatMap(x => box(x - 1, -6, x + 1, 6, 7, 8, { mat: white, bias: 1 })),
    ...box(-4, -1, 4, 1, 7, 8, { mat: white, bias: 1 }),
  ] },
  { type: 'mooring_buoy', shadow: 3, mesh: [
    ...drum(0, 0, 7, 0, 3, iron), ...drum(0, 0, 7, 3, 6, 'livery_red', 0.74, 1),
    ...drum(0, 0, 4, 6, 11, white, 0.55), ...drum(0, 0, 2, 11, 17, 'livery_red'),
    ...drum(0, 0, 2, 17, 19, 'core_amber', 1, 1),
  ] },
];

if (import.meta.url === `file://${process.argv[1]}`) writeLandmarks(8, landmarks);
