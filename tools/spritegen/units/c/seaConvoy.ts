// enemy_sea_convoy, Track L (v0.8 u3): ocean cargo ship, ~26x72, bow DOWN (+y). Built to pop on the dark teal-navy
// sea weave: pale ivory hull with a red boot stripe, warm pale deck, a stack of bright containers amidships,
// red-banded funnel on the aft bridge house, bow-wave and stern-churn foam baked around the hull.
// Wreck: broken and sinking by the stern, containers spilled overboard, fires.

import { box, mapMesh, ngon, prism, rotZ, translate, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { bar, burnt, cylinder, fire, ringWall, scorch } from '../s2/parts.ts';
import { M, bowWave, foam, popHull } from './common.ts';

const SIDE = M('livery_ivory', 0);
const BOOT = M('livery_red', 0);
const DECK = M('naval_deck', 1);
const DARK = M('dark_metal');
const H = 3.6;

export const CONVOY_DECK: P2[] = [
  [-8.5, -33], [8.5, -33], [10.6, -29], [11.2, -18], [11.2, 12], [10.4, 20], [8, 26.5], [4.4, 31.5], [0, 34.5],
  [-4.4, 31.5], [-8, 26.5], [-10.4, 20], [-11.2, 12], [-11.2, -18], [-10.6, -29],
];

export function seaConvoyHull(withFoam = true): Mesh {
  const m: Mesh = [];
  if (withFoam) {
    m.push(...bowWave(CONVOY_DECK, 12, 2.6));
    // stern churn behind the transom
    m.push(...foam([[-6, -34], [6, -34], [7, -36], [3, -37.4], [-3, -37.4], [-7, -36]], 2));
  }
  m.push(...popHull(CONVOY_DECK, H, SIDE, BOOT, DECK));
  m.push(...ringWall(CONVOY_DECK, 1.7, H, H + 1.0, { ...SIDE, bias: 1 }));
  // forecastle: raised bow deck with anchor windlass
  const fc: P2[] = [[-9.6, 21], [9.6, 21], [7.6, 26.5], [4.1, 31], [0, 33.6], [-4.1, 31], [-7.6, 26.5]];
  m.push(...prism(fc, H, H + 1.8, { ...SIDE, topScale: [0.97, 0.97] }));
  m.push(...prism(fc.map(([x, y]): P2 => [x * 0.86, y]), H + 1.8, H + 2.0, DECK));
  m.push(...cylinder(-2.6, 26.5, 1.2, H + 2, H + 3.2, DARK, 8));
  m.push(...cylinder(2.6, 26.5, 1.2, H + 2, H + 3.2, DARK, 8));
  // three cargo holds, two tiers of containers on each, king posts with derrick booms between
  const holds = [13, 2, -9];
  // f1: one bold container block per hold (was 3 narrow boxes each: 9 busy stripes), single colour with a dark seam
  const BLOCK_MATS = ['livery_orange', 'livery_teal', 'marking_yellow'] as const;
  holds.forEach((cy, hi) => {
    m.push(...box(-8.8, cy - 4.4, 8.8, cy + 4.4, H, H + 0.7, M('naval_deck', -1)));
    const mat = BLOCK_MATS[hi]!;
    m.push(...box(-7.4, cy - 4.0, 7.4, cy + 4.0, H + 0.7, H + 3.1, { mat, bias: mat === 'livery_orange' ? 1 : 0, topScale: [0.92, 0.9] }));
    m.push(...box(-0.5, cy - 3.6, 0.5, cy + 3.6, H + 3.1, H + 3.15, { mat, bias: -2 }));
  });
  for (const ky of [18.6, 7.5, -3.6, -14.8]) {
    m.push(...cylinder(0, ky, 1.0, H, H + 10, DARK, 8));
    m.push(...bar([-8.5, ky], [8.5, ky], 0.9, H + 1.2, H + 2.0, M('livery_ivory', -1)));
  }
  // aft bridge house: two tiers, glazed front, red-banded funnel, lifeboats
  m.push(...box(-9.6, -30.5, 9.6, -18, H, H + 5, { ...SIDE, topScale: [0.95, 0.94] }));
  m.push(...box(-7.4, -29, 7.4, -20, H + 5, H + 9, { ...SIDE, bias: 0, topScale: [0.92, 0.9] }));
  m.push(...box(-6.4, -21.4, 6.4, -20.2, H + 6, H + 8.8, M('glass', 1)));
  m.push(...box(-10.8, -21, 10.8, -19.2, H + 5, H + 5.6, { ...SIDE, bias: 1 })); // bridge wings
  m.push(...prism(ngon(0, -26.8, 2.8, 2.4, 12), H + 9, H + 13.2, { ...BOOT, bias: 1, topScale: 0.94 }));
  m.push(...prism(ngon(0, -26.8, 2.9, 2.5, 12), H + 13.2, H + 14.2, DARK));
  for (const s of [-1, 1]) m.push(...prism(ngon(s * 8.6, -25, 1.3, 3.2, 10), H + 5, H + 6.6, { ...M('livery_orange', 1), topScale: 0.7 }));
  return m;
}

export const SEA_CONVOY_SPEC: RenderSpec = {
  w: 34, h: 82, ax: 17, ay: 42, coverage: 7, edgeStep: 1.3, noCrease: ['glass'], contrast: 'punchy', maxColours: 16,
};

/** Sinking wreck: broken back, stern going under, list to port, containers adrift, fires on the bridge. */
export function seaConvoyWreck(): { mesh: Mesh; decals: Decal[] } {
  const ship = burnt(seaConvoyHull(false), ['livery_ivory', 'naval_deck', 'livery_red'], 6, (t) => t.p[0][2] > H + 6 && t.p[0][1] > -16);
  const sunk = mapMesh(ship, (p) => {
    const z = p[2] + p[1] * 0.07 - 1.6 + p[0] * 0.1;
    const x = p[1] < -6 ? p[0] + (p[1] + 6) * 0.06 : p[0];
    return [x, p[1], z];
  }).filter((t) => t.p.some((p) => p[2] > 0.2));
  const m: Mesh = [...sunk];
  // churned water where the stern went under
  m.push(...foam([[-10, -18], [9, -20], [11, -30], [4, -35], [-6, -34], [-12, -27]], 0));
  // f1: dark oil slick and charred breached hull plates instead of bright floating containers (read as pickups)
  m.push(...prism([[-13, 2], [-9, -6], [-12, -16], [-15.5, -10], [-15.5, 0]], 0, 0.2, M('dark_metal', -1)));
  m.push(...prism([[11, 8], [15.5, 4], [15.5, -8], [12, -12], [10.4, -2]], 0, 0.2, M('dark_metal', -1)));
  m.push(...translate(rotZ(box(-1.6, -3, 1.6, 3, 0, 0.9, M('dark_metal', 1)), 0.5), [-12.5, -4, 0]));
  m.push(...translate(rotZ(box(-1.4, -2.4, 1.4, 2.4, 0, 0.8, M('livery_ivory', -2)), -0.9), [13, -1, 0]));
  const decals: Decal[] = [scorch([0, 2, 5], 'dark_metal', 2), fire([0, -22, 8], true), fire([2, 10, 6]), fire([-3, -6, 5])];
  return { mesh: m, decals };
}
