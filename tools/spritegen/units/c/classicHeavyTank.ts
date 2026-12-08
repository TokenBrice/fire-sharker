// enemy_classic_heavy_tank, Track L (task u2): Classic Stage 1 super-heavy assault tank mini-boss (~54x66), facing
// DOWN, static (it holds on a rail path and never turns). Not a recolour of enemy_heavy_tank: an ochre multi-gun
// assault vehicle with a forward gunmetal casemate carrying three heavy guns (its 3-orb volley), a rear rotary dome
// turret with twin guns (its aimed burst) and two corner machine-gun sponsons, on four gunmetal track runs.

import { box, lathe, ngon, prism, rotZ, translate, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, scorch, track } from '../s2/parts.ts';
import { DARK, GUNMETAL, HAZARD, flame } from './railParts.ts';

const OCHRE = M('livery_ochre');

function dome(): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 10, 10, 16, Math.PI / 16), 12, 18, { ...OCHRE, bias: 1, sideMat: OCHRE, topScale: [0.7, 0.7], topShift: [0, -0.6] }));
  m.push(...box(-5, 5, 5, 9, 13, 17, { ...GUNMETAL, bias: 1, topScale: [0.85, 0.7] }));
  for (const x of [-2.4, 2.4]) m.push(...lathe([[8, 1.4], [18, 1.4]], 8, { ...M('crane_gunmetal', 1), cx: x, cz: 15 }));
  m.push(...prism(ngon(3.5, -3.5, 2.2, 2.2, 10), 18, 19.5, { ...GUNMETAL, bias: 1, topScale: 0.8 }));
  m.push(...box(-6, -5, -2, -1, 18, 18.3, M('crane_oxide', 1)));
  return m;
}

export function classicHeavyTank(): Mesh {
  const m: Mesh = [];
  // outer and inner track runs
  for (const s of [-1, 1]) {
    m.push(...(s < 0 ? track(-28, -22, -31, 31, 5, 'crane_gunmetal') : track(22, 28, -31, 31, 5, 'crane_gunmetal')));
    m.push(...box(s < 0 ? -28.5 : 21.5, -33, s < 0 ? -21.5 : 28.5, -29, 4, 6.5, { ...OCHRE, bias: -1 }));
    m.push(...box(s < 0 ? -28.5 : 21.5, 29, s < 0 ? -21.5 : 28.5, 33, 4, 6.5, { ...OCHRE, bias: -1 }));
  }
  // main hull
  m.push(...prism([[-22, -31], [22, -31], [22, 22], [16, 30], [-16, 30], [-22, 22]], 0, 9, { ...OCHRE, topScale: [0.9, 0.92] }));
  // rear deck: engine grilles, red-white warning chevrons
  for (const y of [-28, -26, -24]) m.push(...box(-6, y, 6, y + 1, 9, 9.3, DARK));
  for (const x of [-14, 14]) m.push(...prism([[x, -29], [x - 4, -23], [x + 4, -23]], 9, 9.4, M('livery_red', 2)));
  // rear rotary dome turret (baked in, facing down)
  m.push(...translate(dome(), [0, -12, 0]));
  // forward casemate: gunmetal block with three heavy guns
  m.push(...prism([[-17, 2], [17, 2], [17, 20], [12, 26], [-12, 26], [-17, 20]], 9, 15, { ...M('crane_oxide'), topScale: [0.8, 0.74], topShift: [0, -1] }));
  m.push(...box(-10, 6, 10, 14, 15, 15.5, M('crane_gunmetal', 0)));
  m.push(...box(-17, 1, 17, 2.2, 9, 12, DARK));
  for (const x of [-9, 0, 9]) {
    m.push(...cylinder(x, 24, 3.2, 9, 14, { ...M('crane_gunmetal', 1) }, 12));
    m.push(...lathe([[24, 2], [34, 2]], 10, { ...M('crane_gunmetal', 1), cx: x, cz: 12 }));
    m.push(...lathe([[34, 2.5], [36, 2.5]], 10, { ...DARK, bias: 1, cx: x, cz: 12 }));
  }
  // corner MG sponsons
  for (const s of [-1, 1]) {
    m.push(...prism(ngon(s * 19, 24, 3.2, 3.2, 10), 6, 11, { ...OCHRE, bias: 1, topScale: 0.8 }));
    m.push(...lathe([[26, 0.8], [31, 0.8]], 6, { ...DARK, cx: s * 19, cz: 9 }));
  }
  // hazard bars across the glacis
  for (let x = -14; x < 14; x += 6) m.push(...prism([[x, 27.5], [x + 3, 27.5], [x + 4, 29.5], [x + 1, 29.5]], 9, 9.3, HAZARD));
  return m;
}

export const CLASSIC_TANK_SPEC: RenderSpec = { w: 64, h: 78, ax: 32, ay: 37, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function classicHeavyTankWreck(): { mesh: Mesh; decals: Decal[] } {
  const hull = burnt(classicHeavyTank(), ['livery_ochre'], 9, (t) => t.p[0][2] > 11.5 && t.p[0][1] < -1);
  // dome blown off and lying beside the hull
  const dome2 = burnt(translate(rotZ(dome(), 2.4), [13, -20, -2]), [], 6);
  const decals: Decal[] = [scorch([0, -12, 9], 'dark_metal', 4), flame([0, -12, 9], true), flame([8, 14, 15], true), flame([-14, 20, 10])];
  return { mesh: [...hull, ...dome2], decals };
}
