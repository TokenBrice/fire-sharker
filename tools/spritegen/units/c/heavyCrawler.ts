// enemy_heavy_crawler, Track L (task u2): massive foundry crawler (~44x52), facing DOWN, 16-direction hull set
// (it is a rotating enemy). Four wide gunmetal track runs, rust-orange slab hull with a stepped engine deck and twin
// exhaust stacks, hazard-striped dozer blade. Twin-mortar turret: 16-direction set replacing
// enemy_heavy_crawler_turret on the ring CRAWLER_RING.

import { box, lathe, ngon, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, scorch, track } from '../s2/parts.ts';
import { DARK, GUNMETAL, HAZARD, flame } from './railParts.ts';

const RUST = M('rust');
export const CRAWLER_RING: P2 = [0, -1];

export function crawlerHull(): Mesh {
  const m: Mesh = [];
  for (const s of [-1, 1]) {
    m.push(...(s < 0 ? track(-22, -16.5, -24, 22, 5, 'crane_gunmetal') : track(16.5, 22, -24, 22, 5, 'crane_gunmetal')));
    // track guards (rust) over the middle of the run
    m.push(...box(s < 0 ? -22.5 : 16, -14, s < 0 ? -16 : 22.5, 10, 5, 6.6, { ...RUST, bias: -1, topScale: [0.86, 1] }));
    for (const y of [-6, 2]) m.push(...box(s < 0 ? -22 : 16.5, y, s < 0 ? -16.5 : 22, y + 0.8, 6.6, 6.8, M('rust', -2)));
  }
  // slab hull, stepped engine deck at the rear
  m.push(...prism([[-16, -24], [16, -24], [16, 14], [11, 21], [-11, 21], [-16, 14]], 0, 9, { ...RUST, topScale: [0.86, 0.88], topShift: [0, 0.6] }));
  m.push(...box(-12, -23, 12, -11, 9, 11, { ...RUST, bias: 1, topScale: [0.88, 0.8] }));
  for (const y of [-20, -18, -16, -14]) m.push(...box(-8, y, 8, y + 0.9, 11, 11.3, DARK));
  for (const x of [-13, 13]) m.push(...cylinder(x, -21, 2.2, 6, 15, { ...GUNMETAL, bias: 1 }, 10));
  for (const x of [-13, 13]) m.push(...prism(ngon(x, -21, 1.2, 1.2, 8), 15, 15.2, M('dark_metal', -1)));
  // dozer blade with hazard stripes, tow eyes
  m.push(...box(-19, 21, 19, 26, 0, 6, { ...M('crane_gunmetal', 1), topScale: [0.96, 0.6], topShift: [0, -0.6] }));
  for (let x = -17; x < 17; x += 5) m.push(...prism([[x, 21.8], [x + 2.4, 21.8], [x + 3.4, 25.2], [x + 1, 25.2]], 6, 6.3, HAZARD));
  // headlamps
  for (const s of [-1, 1]) m.push(...box(s * 9 - 1.2, 17.5, s * 9 + 1.2, 19.5, 9, 10.4, M('marking_yellow', 2)));
  return m;
}

/** Twin heavy mortar turret, facing down: wide cast dome, two stubby barrels, commander hatch. */
export function crawlerTurret(): Mesh {
  const m: Mesh = [];
  // q1: steel dome (was rust: in game the turret vanished into the rust hull at 1x)
  m.push(...prism(ngon(0, -0.5, 9, 8.2, 14, Math.PI / 14), 12, 17, { ...M('steel', 1), sideMat: M('steel', 0), topScale: [0.74, 0.74], topShift: [0, -0.6] }));
  m.push(...box(-6, 5, 6, 9, 12.5, 16, { ...GUNMETAL, bias: 1, topScale: [0.86, 0.7] }));
  for (const x of [-3, 3]) {
    m.push(...lathe([[7, 1.8], [16, 1.8]], 10, { ...M('crane_gunmetal', 1), cx: x, cz: 14.5 }));
    m.push(...lathe([[16, 2.3], [18, 2.3]], 10, { ...DARK, bias: 1, cx: x, cz: 14.5 }));
  }
  m.push(...prism(ngon(-3, -4, 2.4, 2.4, 10), 17, 18.5, { ...GUNMETAL, bias: 1, topScale: 0.8 }));
  m.push(...box(2, -6, 5, -3, 17, 17.4, HAZARD));
  return m;
}

export const CRAWLER_HULL_SPEC: RenderSpec = { w: 68, h: 68, ax: 34, ay: 34, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const CRAWLER_TURRET_SPEC: RenderSpec = { w: 44, h: 44, ax: 22, ay: 22, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const CRAWLER_WRECK_SPEC: RenderSpec = { w: 50, h: 58, ax: 25, ay: 29, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function crawlerWreck(): { mesh: Mesh; decals: Decal[] } {
  const hull = burnt(crawlerHull(), ['rust'], 8, (t) => t.p[0][0] > 15 && t.p[0][1] < -6);
  const decals: Decal[] = [scorch([CRAWLER_RING[0], CRAWLER_RING[1], 9], 'dark_metal', 3), flame([0, -1, 9], true), flame([-8, -18, 11], true), flame([9, 12, 9])];
  return { mesh: hull, decals };
}
