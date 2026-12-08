// enemy_bomb_depot, Track L (c-fort, task u1): munitions store (~40x38): a red-oxide arched magazine roof between
// two bright concrete blast walls, a hazard-striped door apron to the south, and an open rack of three dark bombs
// with yellow nose bands on the right. Wreck: roof blown open, burnt walls, scattered fires.

import { box, lathe, rotZ, translate, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, fire, scorch } from '../s2/parts.ts';
import { hazard } from './fortParts.ts';

const CON = M('concrete');

function magazine(): Mesh {
  const m: Mesh = [];
  // arched roof along y: half lathe (radius 8.5) from y -15 to 11, at x -4
  m.push(...lathe([[-15, 8.5], [11, 8.5]], 12, { ...M('crane_oxide', 0), cx: -4, cz: 0, halfTop: true, smooth: true }));
  // ridge vent and corrugation ribs
  for (let y = -12; y < 10; y += 8) m.push(...lathe([[y, 8.9], [y + 1.2, 8.9]], 12, { ...M('crane_oxide', 1), cx: -4, cz: 0, halfTop: true }));
  m.push(...box(-5.5, -10, -2.5, -6, 8.5, 9.8, M('crane_gunmetal', 1)));
  // f2: crisp upper-left specular stripe along the roof curve
  m.push(...box(-9.6, -14.5, -8.4, 10.5, 6.2, 7.05, M('crane_oxide', 2)));
  // gable end wall with a hazard-striped door
  m.push(...box(-12.5, 10.5, 4.5, 12.5, 0, 7.5, { ...CON, bias: 1 }));
  m.push(...hazard(-10, 12.5, 2, 14.5, 0, 7.8, 2));
  return m;
}

function blastWalls(): Mesh {
  return [
    ...box(-19, -18, -14, 13, 0, 6, { ...CON, bias: 1, topScale: [0.6, 0.96] }),
    ...box(6, -18, 10, 2, 0, 6, { ...CON, bias: 1, topScale: [0.6, 0.94] }),
    ...box(-14, -19, 6, -16, 0, 5, { ...CON, bias: 0, topScale: [0.96, 0.6] }),
  ];
}

function bombRack(): Mesh {
  const m: Mesh = [];
  m.push(...box(8, 4, 21, 19, 0, 1.2, M('crane_gunmetal', 1)));
  for (const x of [10.5, 14.5, 18.5]) {
    // tail fins, body, yellow fuze band and nose (pointing south)
    m.push(...box(x - 1.8, 4.6, x + 1.8, 5.6, 1.2, 4.6, M('crane_gunmetal', 0)));
    m.push(...lathe([[5, 0.6], [7, 1.7], [14, 1.7], [16.5, 0.7]], 10, { ...M('steel', 0), cx: x, cz: 3, smooth: true }));
    m.push(...lathe([[12.5, 1.8], [14, 1.8]], 10, { ...M('marking_yellow', 0), cx: x, cz: 3 }));
  }
  return m;
}

export function bombDepot(): Mesh {
  // apron slab with a hazard edge in front of everything
  return [
    ...box(-19, 12.5, 6, 19, 0, 0.8, M('concrete', -1)),
    ...hazard(-19, 17.5, 6, 19, 0.8, 1.2, 2.5),
    ...blastWalls(),
    ...magazine(),
    ...bombRack(),
  ];
}

export const BOMB_DEPOT_SPEC: RenderSpec = { w: 46, h: 46, ax: 22, ay: 21, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function bombDepotWreck(): { mesh: Mesh; decals: Decal[] } {
  const walls = burnt(blastWalls(), ['concrete'], 3);
  // roof torn: only stumps of the arch stay, slumped low
  const roof = burnt(magazine().filter((t) => Math.min(t.p[0][2], t.p[1][2], t.p[2][2]) < 4), ['crane_oxide'], 2.5);
  const scatter = burnt(translate(rotZ(bombRack().filter((t) => t.mat !== 'crane_gunmetal'), 0.6), [3, 2, -1.5]), [], 1.5);
  const apron = burnt(box(-19, 12.5, 6, 19, 0, 0.8, M('concrete', -1)), ['concrete'], 1);
  const decals: Decal[] = [scorch([-4, -2, 1], 'dark_metal', 4), fire([-4, -4, 2], true), fire([-7, 6, 2], true), fire([13, 10, 1])];
  const floor = box(-14, -16, 6, 12.5, 0, 0.6, M('dark_metal', 0));
  // f2: charred, buckled roof ribs still standing over the cradle, and rubble chunks on its floor
  const ribs: Mesh = [];
  for (const [y, sag] of [[-12, 1], [-4, 0.6], [4, 0.8]] as const) {
    ribs.push(...lathe([[y, 7.6 * sag + 1], [y + 1.3, 7.6 * sag + 1]], 10, { ...M('dark_metal', 1), cx: -4, cz: 0, halfTop: true }));
  }
  for (const [x, y, s] of [[-9, -9, 2.2], [-1, 2, 1.8], [-6, 7, 1.6], [0, -12, 1.4]] as const) {
    ribs.push(...box(x - s, y - s, x + s, y + s * 0.8, 0.6, 0.6 + s, M('concrete', -1)));
  }
  return { mesh: [...floor, ...apron, ...walls, ...roof, ...ribs, ...scatter], decals };
}
