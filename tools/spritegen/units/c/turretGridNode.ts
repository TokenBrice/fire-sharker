// enemy_turret_grid_node, Track L (c-fort, task u1): compact automated turret node (~30x30): square concrete
// plinth with four dark power pylons capped in hazard yellow and cable ducts, and a squat red-oxide dome turret with
// twin short barrels on a 16-direction set (legacy enemy_turret_grid_node_gun, pivot = base centre).

import { box, lathe, ngon, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, fire, scorch } from '../s2/parts.ts';

const CON = M('concrete');
const GUN = M('crane_gunmetal');
const OXIDE = M('crane_oxide');

const PLINTH: P2[] = [[-11, -15], [11, -15], [15, -11], [15, 11], [11, 15], [-11, 15], [-15, 11], [-15, -11]];

export function gridBase(): Mesh {
  const m: Mesh = [];
  // f2: dark gunmetal kerb skirt so the pale plinth keeps an edge on snow / pale concrete
  m.push(...prism(PLINTH.map(([x, y]): P2 => [x * 1.1, y * 1.1]), 0, 1.4, { ...GUN, bias: 0, topScale: 0.95 }));
  m.push(...prism(PLINTH, 0, 5, { ...CON, bias: 1, topScale: [0.88, 0.88] }));
  // f2: four recessed dark deck panels between the pylons (reads as machinery deck, not a blank pad)
  for (const [x0, y0, x1, y1] of [[-8, -12.5, 8, -10], [-8, 10, 8, 12.5], [-12.5, -8, -10, 8], [10, -8, 12.5, 8]] as const) {
    m.push(...box(x0, y0, x1, y1, 4.4, 5.05, M('crane_gunmetal', 0)));
  }
  m.push(...prism(ngon(0, 0, 9, 9, 12), 5, 5.4, M('dark_metal', -1)));
  // corner pylons: dark blocks with yellow caps
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    m.push(...box(sx * 12 - 2.5, sy * 12 - 2.5, sx * 12 + 2.5, sy * 12 + 2.5, 0, 7, { ...GUN, topScale: [0.8, 0.8] }));
    m.push(...box(sx * 12 - 1.5, sy * 12 - 1.5, sx * 12 + 1.5, sy * 12 + 1.5, 7, 8, M('marking_yellow', 1)));
  }
  // cable ducts running out of the plinth (grid links)
  m.push(...box(-1.5, -19, 1.5, -15, 0, 2, M('dark_metal', 0)));
  m.push(...box(15, -1.5, 19, 1.5, 0, 2, M('dark_metal', 0)));
  m.push(...box(-19, -1.5, -15, 1.5, 0, 2, M('dark_metal', 0)));
  return m;
}

export function gridGun(): Mesh {
  const m: Mesh = [];
  // f2: bigger dome on a gunmetal collar; thick steel twin barrels (lit tops survive every 1x direction)
  m.push(...cylinder(0, 0, 8.5, 5, 6.5, GUN, 16));
  m.push(...prism(ngon(0, -0.5, 7.5, 7.5, 16), 6.5, 11, { ...OXIDE, bias: 1, topScale: 0.62 }));
  for (const x of [-3, 3]) {
    m.push(...lathe([[6, 1.5], [14.5, 1.5]], 8, { ...M('steel', 0), cx: x, cz: 8.5 }));
  }
  return m;
}


export const GRID_BASE_SPEC: RenderSpec = { w: 42, h: 42, ax: 21, ay: 20, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const GRID_GUN_SPEC: RenderSpec = { w: 30, h: 30, ax: 15, ay: 15, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function gridWreck(): { mesh: Mesh; decals: Decal[] } {
  const base = burnt(gridBase(), ['concrete'], 4, (t) => t.p[0][0] > 9 && t.p[0][1] < -9 && t.p[0][2] > 4);
  const gun = burnt(gridGun().filter((t) => t.p[0][1] < 8), ['crane_oxide'], 6).map((t) => ({
    ...t, p: t.p.map((p) => [p[0] - 3, p[1] + 3, Math.min(p[2], 7)]) as typeof t.p,
  }));
  const decals: Decal[] = [scorch([0, 0, 5], 'dark_metal', 2), fire([-3, 3, 7], true), fire([8, 8, 5])];
  return { mesh: [...base, ...gun], decals };
}
