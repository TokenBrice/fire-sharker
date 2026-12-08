// enemy_shutter_bunker, Track L (c-fort, task u1): heavy rectangular concrete casemate (~40x36) with chamfered
// corners, a bright roof slab and a wide red-oxide roller shutter over the front firing slit. Legacy poses
// enemy_bunker_closed / _half / _open: the shutter rolls back toward the roof, uncovering three gun muzzles.

import { box, lathe, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, fire, scorch } from '../s2/parts.ts';
import { hazard } from './fortParts.ts';

const CON = M('concrete');
const DARK = M('dark_metal');
const OXIDE = M('crane_oxide');

const REAR: P2[] = [[-16, -18], [16, -18], [20, -14], [20, 4.5], [-20, 4.5], [-20, -14]];
const CHEEK_L: P2[] = [[-20, 4.5], [-14, 4.5], [-14, 18], [-16, 18], [-20, 14]];
const CHEEK_R: P2[] = [[14, 4.5], [20, 4.5], [20, 14], [16, 18], [14, 18]];
const ROOF: P2[] = [[-12, -14], [12, -14], [15, -11], [15, 2], [-15, 2], [-15, -11]];

/** `open` 0 = closed, 0.5 = half, 1 = open (guns showing). */
export function shutterBunker(open: number): Mesh {
  const m: Mesh = [];
  // f2: 1 px dark gunmetal footing bezel round the casemate, so the pale lit rim keeps an edge on sand / concrete / snow
  m.push(...prism([[-17, -19.2], [17, -19.2], [21.2, -15], [21.2, 15], [17, 19.2], [-17, 19.2], [-21.2, 15], [-21.2, -15]], 0, 1.6, { ...M('crane_gunmetal', 0), topScale: 0.97 }));
  // sloped concrete walls and a raised roof slab (bright cap, dark creases)
  m.push(...prism(REAR, 0, 7, { ...CON, topScale: [0.92, 0.94], topShift: [0, 0.6] }));
  m.push(...prism(CHEEK_L, 0, 7, { ...CON, topScale: [0.8, 0.94] }));
  m.push(...prism(CHEEK_R, 0, 7, { ...CON, topScale: [0.8, 0.94] }));
  // low front sill under the slit
  m.push(...box(-14, 15, 14, 18, 0, 3, { ...CON, bias: -1, topScale: [1, 0.7] }));
  m.push(...prism(ROOF, 7, 10, { ...CON, bias: 1, topScale: [0.92, 0.86] }));
  // rear vent block and round access hatch
  m.push(...box(-9, -12, -3, -8, 10, 11.5, M('crane_gunmetal', 1)));
  m.push(...cylinder(7, -9, 2.6, 10, 11, M('crane_gunmetal', 1), 12));
  // hazard band along the roof front edge
  m.push(...hazard(-14, 2.2, 14, 4.2, 7, 7.6));
  // firing slit: deep dark recess across the front
  m.push(...box(-14, 4.5, 14, 15, 0, 2.5, M('dark_metal', -1)));
  // three gun muzzles in the slit
  const guns = open > 0.25 ? [-8, 0, 8] : [];
  for (const x of guns) {
    m.push(...box(x - 2, 5, x + 2, 8, 3, 5.2, M('crane_gunmetal', 0)));
    // f2: lit steel barrels (were dark_metal: the open muzzles did not read at 1x)
    if (open > 0.75) m.push(...lathe([[7, 1.3], [17, 1.3], [17, 1.6], [19, 1.6]], 8, { ...M('steel', 1), cx: x, cz: 4.5 }));
  }
  // red-oxide roller shutter: slats from the slit top down to its cover line
  const bottom = 15 - open * 9;
  for (let y = 4.5, i = 0; y < bottom - 0.2; y += 1.5, i++) {
    m.push(...box(-14, y, 14, Math.min(bottom, y + 1.5), 6, 7.2 - i * 0.12, { ...OXIDE, bias: i % 2 === 0 ? 1 : 0 }));
  }
  // shutter guide rails
  m.push(...box(-15.5, 4, -14, 15.5, 0, 7.4, M('crane_gunmetal', 1)));
  m.push(...box(14, 4, 15.5, 15.5, 0, 7.4, M('crane_gunmetal', 0)));
  return m;
}

export const SHUTTER_BUNKER_SPEC: RenderSpec = { w: 46, h: 44, ax: 22, ay: 21, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function shutterBunkerWreck(): { mesh: Mesh; decals: Decal[] } {
  const m = burnt(shutterBunker(0), ['concrete'], 4, (t) => t.mat === 'crane_oxide' && t.p[0][0] > -4);
  const decals: Decal[] = [scorch([2, -4, 6], 'dark_metal', 3), fire([2, -5, 6], true), fire([-9, 9, 4]), scorch([10, 10, 4], 'dark_metal', 1)];
  return { mesh: m, decals };
}
