// enemy_coastal_battery, Track L (c-fort, task u1): round concrete gun pit (~42x42) with a bright parapet, dark
// well, hazard-striped loading apron and a rear ammunition bunker; a heavy gunmetal gun house with one long barrel on
// a 16-direction set (legacy enemy_coastal_battery_gun, pivot = base centre).

import { box, lathe, ngon, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, fire, ringWall, scorch } from '../s2/parts.ts';
import { hazard } from './fortParts.ts';

const CON = M('concrete');
const GUN = M('crane_gunmetal');
const OXIDE = M('crane_oxide');

export function coastalBase(skirt = true): Mesh {
  const m: Mesh = [];
  // parapet ring with chamfered crown
  m.push(...ringWall(ngon(0, 1, 21, 20, 16, Math.PI / 16), 6, 0, 6, { ...CON, bias: 1 }));
  // f2: darker outer skirt one step below the crown (the pale ring bled into snow / concrete)
  if (skirt) m.push(...ringWall(ngon(0, 1, 22.4, 21.4, 16, Math.PI / 16), 1.8, 0, 3.2, { ...CON, bias: -1 }));
  // well floor and the turntable race
  m.push(...prism(ngon(0, 1, 15.5, 14.5, 16, Math.PI / 16), 0, 0.8, M('dark_metal', -1)));
  m.push(...cylinder(0, 0, 11, 0.8, 2.2, M('crane_gunmetal', -1), 18));
  // rear ammunition bunker cutting into the parapet, red-oxide blast door
  m.push(...box(-8, -23, 8, -14, 0, 7.5, { ...CON, topScale: [0.86, 0.8] }));
  m.push(...box(-4, -15, 4, -13.5, 0.8, 5, OXIDE));
  // hazard markings on the parapet flanks
  m.push(...hazard(-21, -3, -15.5, 3, 6, 6.4, 2, true));
  m.push(...hazard(15.5, -3, 21, 3, 6, 6.4, 2, true));
  return m;
}

export function coastalGun(): Mesh {
  const m: Mesh = [];
  // gun house: sloped armour box, roof plate with sighting hood, red-oxide recoil band
  const house: P2[] = [[-8, -9], [8, -9], [9, -2], [6, 6], [-6, 6], [-9, -2]];
  m.push(...prism(house, 2, 8, { ...GUN, topScale: [0.84, 0.82], topShift: [0, -0.5] }));
  m.push(...box(-4.5, -6, 4.5, 2, 8, 9, { ...GUN, bias: 1 }));
  m.push(...box(-7, -3.5, -3, -0.5, 9, 10.2, M('steel', 0)));
  m.push(...box(-8.6, -9, 8.6, -7.5, 2, 7.6, { ...OXIDE, bias: 0 }));
  // long barrel with mantlet and muzzle brake
  m.push(...box(-3, 4, 3, 8, 3, 7, { ...GUN, bias: 1, topScale: [0.8, 0.8] }));
  // f2: thicker barrel and neck (no 1 px diagonal jaggies before the muzzle brake), lit gunmetal top
  m.push(...lathe([[7, 2], [16, 1.85], [21.5, 1.8]], 10, { ...M('crane_gunmetal', 1), cz: 5.5 }));
  m.push(...lathe([[21.5, 2.2], [24.5, 2.2]], 10, { ...M('steel'), cz: 5.5 }));
  return m;
}

export const COASTAL_BASE_SPEC: RenderSpec = { w: 46, h: 48, ax: 23, ay: 24, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const COASTAL_GUN_SPEC: RenderSpec = { w: 54, h: 54, ax: 27, ay: 27, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function coastalWreck(): { mesh: Mesh; decals: Decal[] } {
  const base = burnt(coastalBase(false), ['concrete'], 4, (t) => t.p[0][0] > 8 && t.p[0][1] > 4 && t.p[0][2] > 3);
  // gun house knocked off its race, barrel snapped and lying askew
  const gun = burnt(coastalGun().filter((t) => t.p[0][1] < 14), [], 3).map((t) => ({
    ...t,
    p: t.p.map((p) => [p[0] * 0.8 + p[1] * 0.45 - 3, p[1] * 0.8 - p[0] * 0.45 + 2, Math.min(p[2] * 0.7, 4.5)]) as typeof t.p,
  }));
  const decals: Decal[] = [scorch([4, -2, 2], 'dark_metal', 3), fire([-2, 0, 4], true), fire([9, 8, 5])];
  return { mesh: [...base, ...gun], decals };
}
