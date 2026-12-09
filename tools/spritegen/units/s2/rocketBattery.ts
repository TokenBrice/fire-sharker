// enemy_rocket_battery, Track L: square earth-and-timber revetment with a concrete launch pad, and a rotating
// 2x3 box launcher (red-tipped rockets) on a pedestal. Launcher pivot = base centre (legacy pod offset 0).

import { box, lathe, ngon, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, fire, ringWall, scorch } from './parts.ts';

const SAND = M('desert_tan');
const TEAK = M('teak');
const CON = M('concrete');
const OLIVE = M('armor_khaki');
const DARK = M('dark_metal');

const REVET: P2[] = [[-17, -13], [-13, -17], [13, -17], [17, -13], [17, 13], [13, 17], [-13, 17], [-17, 13]];

export function rocketBase(): Mesh {
  const m: Mesh = [];
  // earth berm with timber facing, open toward the front (down)
  // f2 (wave 4): darker berm on a dark earth footing (it melted into the bright desert sand)
  m.push(...prism(REVET.map(([x, y]): P2 => [x * 1.12, y * 1.12]), 0, 0.8, M('teak', -1)));
  m.push(...ringWall(REVET, 5, 0, 4, { ...SAND, bias: -1 }));
  for (const [x0, y0, x1, y1] of [[-12.5, -12.5, 12.5, -11.5], [-12.5, -12.5, -11.5, 12.5], [11.5, -12.5, 12.5, 12.5]] as const) {
    m.push(...box(x0, y0, x1, y1, 0, 4.6, TEAK));
  }
  m.push(...box(-6, 12, 6, 18, 0, 0.5, M('desert_tan', -1)));
  // concrete pad with dark turntable well
  m.push(...prism(ngon(0, 0, 11, 11, 8, Math.PI / 8), 0, 1, CON));
  m.push(...prism(ngon(0, 0, 6, 6, 12), 1, 1.2, DARK));
  // spare rocket crates in the corners
  m.push(...box(-15, -15, -11, -11, 4, 6, OLIVE));
  m.push(...box(11, -15, 15, -11, 4, 6, OLIVE));
  return m;
}

export function rocketLauncher(): Mesh {
  const m: Mesh = [];
  // pedestal and cradle, then an open rail rack of four rockets lying nose-forward (+y): pale bodies, red warheads
  m.push(...prism(ngon(0, 0, 4.5, 4.5, 12), 1, 4, { ...M('steel'), topScale: 0.9 }));
  m.push(...box(-8, -6, 8, 4, 4, 5.5, { ...OLIVE, topScale: [0.95, 0.92] }));
  for (const s of [-1, 1]) m.push(...box(s * 8 - 1, -8, s * 8 + 1, 6, 4, 7.5, { ...OLIVE, bias: 1 }));
  for (const x of [-5, -1.7, 1.7, 5]) {
    m.push(...lathe([[-8, 1.3], [5, 1.3]], 8, { ...M('steel', 1), cx: x, cz: 6.6 }));
    m.push(...lathe([[5, 1.3], [7.5, 0.9], [9, 0.2]], 8, { ...M('livery_red', 1), cx: x, cz: 6.6 }));
    m.push(...box(x - 1.4, -9.5, x + 1.4, -8, 5.4, 7.6, DARK));
  }
  // sighting box on the right cheek
  m.push(...box(8.5, -4, 11, 0, 4, 8, M('steel')));
  return m;
}

export const ROCKET_BASE_SPEC: RenderSpec = { w: 40, h: 42, ax: 20, ay: 20, coverage: 7, contrast: 'punchy', maxColours: 16 };
export const ROCKET_LAUNCHER_SPEC: RenderSpec = { w: 26, h: 26, ax: 13, ay: 13, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function rocketWreck(): { mesh: Mesh; decals: Decal[] } {
  const base = burnt(rocketBase(), ['desert_tan', 'concrete', 'teak'], 3, (t) => t.p[0][0] > 10 && t.p[0][1] < -10);
  const lau = burnt(rocketLauncher(), [], 3).map((t) => ({ ...t, p: t.p.map((p) => [p[0] * 0.95 + 3, p[1] * 0.7 + 1, Math.min(p[2], 4)]) as typeof t.p }));
  const decals: Decal[] = [scorch([-6, 6, 1], 'dark_metal', 2), fire([2, 0, 4], true), fire([-8, -8, 4])];
  return { mesh: [...base, ...lau], decals };
}
