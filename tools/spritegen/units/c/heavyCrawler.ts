// enemy_heavy_crawler, Track L (task u2; redesigned by wave 4 task f2): compact foundry crawler (~40x44), facing DOWN,
// 16-direction hull set (it is a rotating enemy).
//
// f2: the u2 crawler (47x51 rust slab on four long track runs, twin-barrel dome) cloned s2-ground's heavy landship. This
// one is built to a different plan: a waisted gunmetal body standing on FOUR SEPARATE corner track pods (the landship
// has two continuous runs per side), red-oxide trim only (side skirts, pod guards), a stepped roof broken by dark
// armour hatches and engine vents, solid yellow bumper blocks on a dark buffer bar (no thin chevrons), and a single
// long-barrel wedge turret in red oxide with a pale steel barrel (the landship pods are round rust cupolas with twin
// barrels). Turret: 16-direction set replacing enemy_heavy_crawler_turret on the ring CRAWLER_RING (unchanged).

import { box, lathe, mapMesh, ngon, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, scorch, track } from '../s2/parts.ts';
import { DARK, GUNMETAL, flame } from './railParts.ts';

const OX = M('crane_oxide');
export const CRAWLER_RING: P2 = [0, -1];

/** One corner track pod: short track run between an oxide guard; `sx` side, `y0..y1` along the hull. */
function pod(sx: -1 | 1, y0: number, y1: number): Mesh {
  const m: Mesh = [];
  const x0 = sx < 0 ? -20 : 14.5, x1 = sx < 0 ? -14.5 : 20;
  m.push(...track(x0, x1, y0, y1, 4.5, 'dark_metal'));
  // oxide guard over the middle of the pod, bright lit edge
  m.push(...box(x0 - 0.4, y0 + 2.5, x1 + 0.4, y1 - 2.5, 4.5, 6.2, { ...OX, bias: 0, topScale: [0.84, 0.9] }));
  // swing arm linking the pod to the body
  m.push(...box(sx < 0 ? -15 : 11, (y0 + y1) / 2 - 2, sx < 0 ? -11 : 15, (y0 + y1) / 2 + 2, 2, 4.5, { ...DARK, bias: 1 }));
  return m;
}

export function crawlerHull(): Mesh {
  const m: Mesh = [];
  for (const sx of [-1, 1] as const) { m.push(...pod(sx, -21, -7)); m.push(...pod(sx, 6, 20)); }
  // waisted body: oxide skirt band, gunmetal hull, raised gunmetal roof
  const body: P2[] = [[-9, -22], [9, -22], [13, -17], [13, -9], [11, -4], [11, 4], [13, 9], [13, 16], [8, 21], [-8, 21], [-13, 16], [-13, 9], [-11, 4], [-11, -4], [-13, -9], [-13, -17]];
  m.push(...prism(body.map(([x, y]): P2 => [x * 1.06, y * 1.03]), 0, 3, { ...OX, bias: -1, topScale: 0.97 }));
  m.push(...prism(body, 3, 8.5, { ...GUNMETAL, bias: 0, topScale: [0.9, 0.93] }));
  const roof: P2[] = [[-7, -18], [7, -18], [9, -13], [9, 13], [6, 17], [-6, 17], [-9, 13], [-9, -13]];
  m.push(...prism(roof, 8.5, 10, { ...GUNMETAL, bias: 0, topScale: [0.94, 0.95] }));
  // dark armour hatches on the front roof, engine vents on the rear deck
  for (const sx of [-1, 1]) m.push(...box(sx * 6.5 - 1.8, 9, sx * 6.5 + 1.8, 13.5, 9.8, 10.3, { ...DARK, bias: 1 }));
  for (const y of [-17, -15, -13]) m.push(...box(-5, y, 5, y + 1, 9.8, 10.2, M('dark_metal', 0)));
  // twin exhaust stubs at the rear corners (dark stacks, oxide collars)
  for (const sx of [-1, 1]) {
    m.push(...cylinder(sx * 9.5, -19, 2, 8, 12.5, { ...OX, bias: 1 }, 10));
    m.push(...prism(ngon(sx * 9.5, -19, 1.1, 1.1, 8), 12.5, 12.7, M('dark_metal', -1)));
  }
  // front buffer bar with two solid yellow bumper blocks, headlamps
  m.push(...box(-11, 20.5, 11, 23.5, 1, 5, { ...DARK, bias: 1, topScale: [0.96, 0.7] }));
  for (const sx of [-1, 1]) m.push(...box(sx * 6.5 - 3, 21, sx * 6.5 + 3, 24.5, 1.5, 5.6, M('marking_yellow', 1)));
  for (const sx of [-1, 1]) m.push(...box(sx * 3 - 0.9, 18.5, sx * 3 + 0.9, 20, 8, 9.2, M('livery_ivory', 3)));
  // review target ~40x44 opaque (plan §3.2 heavy tank band 36-44): plan view scaled to 92 %
  return mapMesh(m, (p) => [p[0] * 0.92, p[1] * 0.92, p[2]]);
}

/** Wedge turret, facing down: angular red-oxide house, one long pale steel barrel with a muzzle brake, rear bustle. */
export function crawlerTurret(): Mesh {
  const m: Mesh = [];
  m.push(...cylinder(0, 0, 8.5, 10, 11, { ...DARK, bias: 1 }, 16));
  const house: P2[] = [[-7.5, -7.5], [7.5, -7.5], [8.5, -1], [5, 7.5], [-5, 7.5], [-8.5, -1]];
  m.push(...prism(house, 11, 15, { ...OX, bias: 1, sideMat: OX, topScale: [0.8, 0.78], topShift: [0, 0.3] }));
  m.push(...box(-5, -10, 5, -7, 11.5, 14, { ...GUNMETAL, bias: 1, topScale: [0.9, 0.8] }));
  m.push(...box(-2.6, 6, 2.6, 9.5, 11.5, 14.5, { ...GUNMETAL, bias: 1 }));
  m.push(...lathe([[8, 1.7], [20, 1.7]], 10, { ...M('steel', 1), cz: 13.5 }));
  m.push(...lathe([[20, 2.3], [22.5, 2.3]], 10, { ...DARK, bias: 1, cz: 13.5 }));
  m.push(...prism(ngon(-2.5, -2.5, 1.9, 1.9, 10), 15, 16, { ...M('steel', 1), topScale: 0.8 }));
  return m;
}

export const CRAWLER_HULL_SPEC: RenderSpec = { w: 64, h: 64, ax: 32, ay: 32, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const CRAWLER_TURRET_SPEC: RenderSpec = { w: 50, h: 50, ax: 25, ay: 25, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const CRAWLER_WRECK_SPEC: RenderSpec = { w: 50, h: 54, ax: 25, ay: 27, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function crawlerWreck(): { mesh: Mesh; decals: Decal[] } {
  // thrown front-right pod, burnt body
  const hull = burnt(crawlerHull(), ['crane_oxide', 'crane_gunmetal'], 7, (t) => t.p[0][0] > 13 && t.p[0][1] > 5);
  const decals: Decal[] = [scorch([CRAWLER_RING[0], CRAWLER_RING[1], 10], 'dark_metal', 3), flame([0, -1, 10], true), flame([-7, -16, 10], true), flame([9, 12, 8])];
  return { mesh: hull, decals };
}
