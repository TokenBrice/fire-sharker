// enemy_citadel_flak_turret, Track L (c-fort, task u1): raised octagonal red-oxide armoured mount (~36x36) with a
// gunmetal deck, hazard-striped corner plates and ready-ammo lockers, so it reads on the steel decks of the citadel;
// a quad-barrel flak cradle on a 16-direction set (legacy enemy_citadel_flak_turret_gun, pivot = base centre).

import { box, lathe, ngon, prism, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, fire, ringWall, scorch } from '../s2/parts.ts';
import { hazard } from './fortParts.ts';

const OXIDE = M('crane_oxide');
const GUN = M('crane_gunmetal');

const OCT = ngon(0, 0, 18, 18, 8, Math.PI / 8);

export function flakBase(): Mesh {
  const m: Mesh = [];
  m.push(...ringWall(OCT, 4.5, 0, 5, { ...OXIDE, bias: 1 }));
  m.push(...prism(ngon(0, 0, 14, 14, 8, Math.PI / 8), 0, 1, M('crane_gunmetal', -1)));
  // corner hazard plates on the wall crown (NW, NE, SW, SE)
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    m.push(...hazard(sx * 11 - 2.5, sy * 11 - 2.5, sx * 11 + 2.5, sy * 11 + 2.5, 5, 5.4, 1.7));
  }
  // ammo lockers in the well and the access ladder notch
  m.push(...box(-12, -4, -9, 4, 1, 3.5, { ...GUN, bias: 1 }));
  m.push(...box(9, -4, 12, 4, 1, 3.5, { ...GUN, bias: 1 }));
  m.push(...box(-2.5, 13, 2.5, 18, 0, 2.5, M('dark_metal', 0)));
  return m;
}

export function flakGun(): Mesh {
  const m: Mesh = [];
  m.push(...cylinder(0, 0, 7.5, 1, 3, GUN, 16));
  // cradle and side shields
  m.push(...box(-6, -5, 6, 4, 3, 7, { ...GUN, bias: 1, topScale: [0.86, 0.84] }));
  m.push(...box(-8.5, -2, -6, 5, 3, 8, { ...M('steel'), bias: 0 }));
  m.push(...box(6, -2, 8.5, 5, 3, 8, { ...M('steel'), bias: -1 }));
  // four barrels in two stacked pairs, flash hiders
  // f2: pairs pulled 1 px further apart so the dark gap between them survives the diagonal frames
  for (const [x, z] of [[-5, 7.2], [-2.3, 7.6], [2.3, 7.6], [5, 7.2]] as const) {
    m.push(...lathe([[3, 0.8], [15, 0.8]], 8, { ...M('dark_metal', 1), cx: x, cz: z }));
    m.push(...lathe([[15, 1.15], [16.8, 1.15]], 8, { ...M('steel', 1), cx: x, cz: z }));
  }
  // sight post and red-oxide ammo feed drums at the rear
  m.push(...box(-5, -8, -1, -4, 3, 6, OXIDE));
  m.push(...box(1, -8, 5, -4, 3, 6, { ...OXIDE, bias: -1 }));
  return m;
}

export const FLAK_BASE_SPEC: RenderSpec = { w: 40, h: 40, ax: 20, ay: 20, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const FLAK_GUN_SPEC: RenderSpec = { w: 38, h: 38, ax: 19, ay: 19, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function flakWreck(): { mesh: Mesh; decals: Decal[] } {
  // f2: three collar segments breached (blown out to the floor), so the wreck no longer reads as an intact ring
  const breach = (t: Mesh[number]) => {
    const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3, cy = (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3;
    const a = Math.atan2(cy, cx);
    return t.mat === 'crane_oxide' && Math.hypot(cx, cy) > 12 && [0.4, 2.5, -1.9].some((b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.36);
  };
  const base = burnt(flakBase(), ['crane_oxide'], 3, (t) => (t.p[0][0] < -6 && t.p[0][1] > 6 && t.p[0][2] > 2) || breach(t));
  const gun = burnt(flakGun(), [], 2).map((t) => ({ ...t, p: t.p.map((p) => [p[0] * 0.85 + 2, p[1] * 0.7 - 1, Math.min(p[2], 3)]) as typeof t.p }));
  const decals: Decal[] = [scorch([0, 0, 1], 'dark_metal', 3), fire([2, 2, 3], true), fire([-8, -8, 5])];
  return { mesh: [...base, ...gun], decals };
}
