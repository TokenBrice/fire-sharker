// enemy_aa_turret, Track L: octagonal concrete gun pit with sandbag crown and ready-ammo lockers, and a rotating
// twin-barrel flak mount on a turntable. Mount pivot = base centre (legacy split-turret offset 0).

import { box, lathe, ngon, prism, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, fire, ringWall, scorch } from './parts.ts';

const CON = M('concrete');
const SAND = M('desert_tan');
const GUNMETAL = M('crane_gunmetal');
const STEEL = M('steel');
const DARK = M('dark_metal');
const BRASS = M('brass_bronze');
const OXIDE = M('crane_oxide');

const PIT = ngon(0, 0, 16, 16, 8, Math.PI / 8);

export function aaBase(): Mesh {
  const m: Mesh = [];
  // outer concrete wall with a chamfered crown, dark pit floor
  // f2 (wave 4): dark earth footing round the pit (pale wall on bright desert sand)
  m.push(...prism(ngon(0, 0, 18.2, 18.2, 8, Math.PI / 8), 0, 0.8, M('teak', -1)));
  m.push(...ringWall(PIT, 4.5, 0, 5, { ...CON, bias: 1 }));
  m.push(...prism(ngon(0, 0, 12.5, 12.5, 8, Math.PI / 8), 0, 0.6, M('concrete', -1)));
  // sandbag crown: lumpy segments on the wall top
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    m.push(...cylinder(Math.cos(a) * 14, Math.sin(a) * 14, 2, 5, 6.4, { ...SAND, bias: -1 }, 8, 1.6));
  }
  // ammo lockers inside the pit and a ladder gap at the rear
  m.push(...box(-10, -6, -7, 0, 0.6, 3.2, M('olive')));
  m.push(...box(7, 2, 10, 8, 0.6, 3.2, M('olive')));
  m.push(...box(-2, -16.5, 2, -12, 0, 5.2, CON));
  return m;
}

export function aaMount(): Mesh {
  const m: Mesh = [];
  // armored turntable ring and shaded gunmetal gun cradle (strong NW bevel without blinding white)
  m.push(...cylinder(0, 0, 6.5, 1, 3, { ...GUNMETAL, bias: -1 }, 16));
  m.push(...box(-4.5, -4, 4.5, 3, 3, 6.5, { ...GUNMETAL, bias: 0, topScale: [0.82, 0.82] }));
  // breech housing trim (oxide rear cowling + bronze twin ammo-feed blocks)
  m.push(...box(-3.4, -3.2, 3.4, -1.2, 6.5, 7.1, { ...OXIDE, bias: 0 }));
  m.push(...box(-3.4, -0.6, -1.4, 2.2, 6.5, 7.2, { ...BRASS, bias: 0 }));
  m.push(...box(1.4, -0.6, 3.4, 2.2, 6.5, 7.2, { ...BRASS, bias: 0 }));
  // twin dark barrels with crisp steel flash hiders, 1 px apart from each other in the forward frame
  for (const x of [-2.5, 2.5]) {
    m.push(...lathe([[2, 1.1], [13, 1.1]], 10, { ...DARK, cx: x, cz: 5.2 }));
    m.push(...lathe([[13, 1.5], [15, 1.5]], 10, { ...STEEL, bias: 0, cx: x, cz: 5.2 }));
  }
  // armored gunner seat/counterweight and beveled side gun shields
  m.push(...box(-1.5, -7, 1.5, -4, 3, 5.5, { ...OXIDE, bias: -1 }));
  m.push(...box(-7, 0, -5, 4, 3, 7, { ...GUNMETAL, bias: 0, topScale: [0.82, 0.86] }));
  m.push(...box(5, 0, 7, 4, 3, 7, { ...GUNMETAL, bias: 0, topScale: [0.82, 0.86] }));
  return m;
}

export const AA_BASE_SPEC: RenderSpec = { w: 38, h: 38, ax: 19, ay: 19, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const AA_MOUNT_SPEC: RenderSpec = { w: 34, h: 34, ax: 17, ay: 17, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function aaWreck(): { mesh: Mesh; decals: Decal[] } {
  const base = burnt(aaBase(), ['concrete', 'desert_tan'], 4, (t) => t.p[0][0] > 6 && t.p[0][1] < -4 && t.p[0][2] > 2);
  const gun = burnt(aaMount(), [], 2).map((t) => ({ ...t, p: t.p.map((p) => [p[0] * 0.9 - 2, p[1] * 0.6 + 3, Math.min(p[2], 3)]) as typeof t.p }));
  const decals: Decal[] = [scorch([0, 0, 1], 'dark_metal', 3), fire([-3, 4, 3], true), fire([6, -6, 4])];
  return { mesh: [...base, ...gun], decals };
}
