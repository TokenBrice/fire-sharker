// enemy_heavy_tank, Track L: long blue-grey hull with armour skirts over the tracks, wedge turret with a long gun.
// Facing DOWN (+y). Hull origin = hull centre; turret pivot sits at TURRET_RING on the hull.

import { box, lathe, ngon, prism, recolor, rotZ, translate, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, fire, scorch, track } from './parts.ts';

const BODY = M('heavy_slate');
const DARK = M('dark_metal');
const SAND = M('desert_tan', 1);

const CAMO_HULL: P2[][] = [
  [[-8, 2], [-2, 0], [0, 4], [-3, 8], [-8, 7]],
  [[3, -6], [8.5, -7], [9, -1], [5, 1], [2.5, -2]],
  [[2, 9], [6.5, 7], [8, 11], [4, 13]],
];

export const HEAVY_TANK_RING: P2 = [0, -3];

export function heavyTankHull(): Mesh {
  const m: Mesh = [];
  // tracks: visible only at the ends, armour skirts cover the run
  m.push(...track(-17, -11.5, -21, 21, 4));
  m.push(...track(11.5, 17, -21, 21, 4));
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -17.6 : 11.2, x1 = s < 0 ? -11.2 : 17.6;
    m.push(...box(x0, -16, x1, 16, 3.2, 6.2, { ...BODY, bias: -1, topScale: [0.86, 1] }));
    // skirt panel seams
    for (const y of [-8, 0, 8]) m.push(...box(x0 + 0.6, y, x1 - 0.6, y + 1, 6.2, 6.4, { ...BODY, bias: -2 }));
  }
  // hull body: long glacis toward the front, flat engine deck at the rear
  const body: P2[] = [[-11.5, -20], [11.5, -20], [11.5, 12], [8, 20], [-8, 20], [-11.5, 12]];
  m.push(...prism(body, 0, 8, { ...BODY, topScale: [0.84, 0.86], topShift: [0, -1.2] }));
  // engine deck: two exhaust boxes and grille slats
  m.push(...box(-9, -19.5, 9, -9, 8, 8.5, BODY));
  for (const y of [-18, -16, -14, -12]) m.push(...box(-7, y, 7, y + 1, 8.5, 8.8, DARK));
  m.push(...box(-10, -22, -6, -19.5, 3, 6, DARK));
  m.push(...box(6, -22, 10, -19.5, 3, 6, DARK));
  // spare track links on the glacis, tow hooks, headlights
  for (const x of [-6, -2, 2]) m.push(...box(x, 11, x + 3, 13.5, 7, 7.9, DARK));
  m.push(...box(-7, 19, -5, 21, 2, 4, DARK));
  m.push(...box(5, 19, 7, 21, 2, 4, DARK));
  m.push(...box(-10, 14, -8, 16, 6, 7.2, M('marking_yellow')));
  m.push(...box(8, 14, 10, 16, 6, 7.2, M('marking_yellow')));
  // jerry cans on the rear flank
  m.push(...box(7.5, -8, 10.5, -3, 8, 9.4, M('olive', 1)));
  // sand camouflage blotches on deck and skirts (break the dark mass up on forest)
  for (const pts of CAMO_HULL) m.push(...prism(pts, 8, 8.2, SAND));
  for (const [x0, y0, x1, y1] of [[-17.2, 4, -11.6, 10], [11.6, -14, 17.2, -6], [-17.2, -12, -11.6, -7]] as const) m.push(...box(x0, y0, x1, y1, 6.2, 6.45, SAND));
  return m;
}

export function heavyTankTurret(): Mesh {
  const m: Mesh = [];
  // wedge turret: long sloped cheeks, deep rear bustle
  const body: P2[] = [[-5, 8], [5, 8], [9.5, 3], [10, -5], [8, -10], [-8, -10], [-10, -5], [-9.5, 3]];
  m.push(...prism(body, 8, 13, { ...BODY, bias: 1, sideMat: BODY, topScale: [0.76, 0.76], topShift: [0, -0.6] }));
  // mantlet, long barrel with fume extractor and muzzle brake
  m.push(...box(-3.5, 7, 3.5, 9.5, 8.6, 12, { ...BODY, topScale: [0.8, 0.7] }));
  m.push(...lathe([[9, 1.3], [21, 1.3]], 12, { ...BODY, cz: 10.5 }));
  m.push(...lathe([[14, 1.9], [16.5, 1.9]], 12, { ...BODY, cz: 10.5 }));
  m.push(...lathe([[21, 2.2], [23.5, 2.2]], 12, { ...DARK, cz: 10.5 }));
  // commander cupola with periscope ring, loader hatch, smoke dischargers
  m.push(...prism(ngon(-3.5, -4, 2.8, 2.8, 12), 13, 15, { ...BODY, bias: 1, topScale: 0.82 }));
  m.push(...prism(ngon(-3.5, -4, 1.4, 1.4, 8), 15, 15.2, DARK));
  m.push(...box(2, -7, 5, -4, 13, 13.5, DARK));
  for (const s of [-1, 1]) m.push(...box(s * 8.5 - 1, 2, s * 8.5 + 1, 5, 11, 13, DARK));
  m.push(...prism([[1, -1], [6, -2.5], [7, 1.5], [3.5, 4.5], [0.5, 2.5]], 13, 13.15, SAND));
  m.push(...prism([[-7, 0.5], [-3.5, -0.5], [-2.5, 3], [-6, 4.5]], 13, 13.15, SAND));
  return m;
}

export const HEAVY_TANK_HULL_SPEC: RenderSpec = { w: 58, h: 58, ax: 29, ay: 29, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const HEAVY_TANK_TURRET_SPEC: RenderSpec = { w: 50, h: 50, ax: 25, ay: 25, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const HEAVY_TANK_WRECK_SPEC: RenderSpec = { w: 40, h: 48, ax: 20, ay: 24, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function heavyTankHullFrame(rad: number): Mesh {
  return rotZ(heavyTankHull(), rad);
}

/** Turret frame: the turret mesh turned about its pivot, then placed on the hull ring (frames are drawn at the ring). */
export function heavyTankTurretFrame(rad: number): Mesh {
  return rotZ(heavyTankTurret(), rad);
}

export function heavyTankWreck(): { mesh: Mesh; decals: Decal[] } {
  const hull = burnt(heavyTankHull(), ['heavy_slate'], 7, (t) => t.p[0][0] > 11 && t.p[0][1] > 4);
  const turret = recolor(translate(rotZ(heavyTankTurret(), 2.2), [HEAVY_TANK_RING[0] - 1, HEAVY_TANK_RING[1] + 2, -3.5]), (t) =>
    t.mat === 'field_grey' ? { mat: 'field_grey', bias: t.bias - 1 } : { mat: 'dark_metal', bias: 0 },
  );
  const decals: Decal[] = [scorch([4, 8, 8], 'dark_metal', 2), scorch([-5, -14, 8.5], 'dark_metal', 1), fire([0, -2, 9], true), fire([-6, 12, 7])];
  return { mesh: [...hull, ...turret], decals };
}
