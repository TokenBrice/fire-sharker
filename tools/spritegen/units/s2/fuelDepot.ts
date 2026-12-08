// enemy_fuel_depot, Track L: tank farm (~42x40) with one big and two small red-banded storage tanks, pipe rack,
// pump house and a hazard-striped bund wall; wreck = burst, burning tanks.

import { box, ngon, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, bar, burnt, cylinder, fire, ringWall, scorch } from './parts.ts';

const CON = M('concrete');
const DARK = M('dark_metal');

const TANKS: readonly [number, number, number][] = [[-6, -4, 10], [11, -9, 6], [10, 9, 6]];

function storageTank(x: number, y: number, r: number, h: number): Mesh {
  return [
    ...cylinder(x, y, r, 0, h, M('steel', 1), 18),
    // red band near the top, domed roof with a hatch
    ...cylinder(x, y, r + 0.05, h - 2.5, h - 1.3, M('livery_red', 1), 18),
    ...prism(ngon(x, y, r * 0.86, r * 0.86, 16), h, h + r * 0.18, { ...M('steel', 1), topScale: 0.55 }),
    ...box(x - 1, y - r * 0.55, x + 1, y - r * 0.55 + 2, h, h + r * 0.22, DARK),
  ];
}

export function fuelDepot(): Mesh {
  const m: Mesh = [];
  const bund: P2[] = [[-19, -18], [19, -18], [20, 17], [-20, 17]];
  m.push(...ringWall(bund, 2, 0, 2.2, CON));
  // hazard stripes along the front bund wall
  for (let x = -18; x < 18; x += 4) m.push(...box(x, 15.2, x + 2, 16.8, 2.2, 2.4, M('marking_yellow', 1)));
  for (let x = -16; x < 18; x += 4) m.push(...box(x, 15.2, x + 2, 16.8, 2.2, 2.4, DARK));
  for (const [x, y, r] of TANKS) m.push(...storageTank(x, y, r, r > 8 ? 9 : 7));
  // pipe rack between tanks and the pump house
  m.push(...bar([-6, 7], [10, 9], 1.2, 2, 3.2, DARK));
  m.push(...bar([4, -4], [11, -9], 1.2, 2, 3.2, DARK));
  m.push(...box(-17, 6, -9, 14, 0, 5, { ...CON, bias: 1, topScale: [0.9, 0.86] }));
  m.push(...box(-15, 13.5, -11, 14.2, 1, 4, DARK));
  return m;
}

export const FUEL_DEPOT_SPEC: RenderSpec = { w: 44, h: 42, ax: 22, ay: 21, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function fuelDepotWreck(): { mesh: Mesh; decals: Decal[] } {
  // tanks burst: low ragged rings with black interiors
  const m: Mesh = burnt(fuelDepot().filter((t) => t.mat !== 'steel' && t.mat !== 'livery_red'), ['concrete'], 2);
  for (const [x, y, r] of TANKS) {
    m.push(...ringWall(ngon(x, y, r, r, 14, 0.3), 1.2, 0, 2.5 + (x > 0 ? 1 : 2), M('dark_metal', 1)));
    m.push(...prism(ngon(x, y, r - 1.2, r - 1.2, 12), 0, 0.3, M('dark_metal', -1)));
  }
  const decals: Decal[] = [fire([-6, -4, 1], true), fire([10, 9, 1], true), fire([11, -9, 1]), scorch([0, 4, 0.5], 'dark_metal', 2)];
  return { mesh: m, decals };
}

