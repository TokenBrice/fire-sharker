// enemy_radar_spire, Track L (c-fort, task u1): tall tapered red-oxide / ivory banded radar tower standing in the
// top-left of a dark-kerbed concrete pad (~40x40). Seen from above the tower is short, so its height is sold by the
// long hard shadow of the mast and dish thrown across the pad to the lower right. The legacy unit is one static
// sprite (enemy_radar_spire, no animation), so the dish is a single pose. Wreck: toppled mast lying across the pad.

import { box, lathe, prism, rect, rotX, rotZ, translate, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, fire, ringWall, scorch } from '../s2/parts.ts';
import { hazard } from './fortParts.ts';

const CON = M('concrete');
const TX = -8, TY = -6, TOP = 22;

function pad(): Mesh {
  const m: Mesh = [];
  m.push(...box(-19, -19, 19, 19, 0, 1.2, { ...CON, bias: 0 }));
  m.push(...ringWall(rect(-20, -20, 20, 20), 1.6, 0, 2.2, M('dark_metal', 0)));
  // hazard corners and the equipment hut
  m.push(...hazard(9, 14.5, 17, 17.5, 1.2, 1.6));
  m.push(...hazard(-17, 14.5, -9, 17.5, 1.2, 1.6));
  m.push(...box(-16, 4, -6, 12, 1.2, 6, { ...CON, bias: 1, topScale: [0.9, 0.86] }));
  m.push(...box(-14, 6, -11, 9, 6, 7, M('crane_gunmetal', 1)));
  return m;
}

function tower(): Mesh {
  const m: Mesh = [];
  // tapered tower in alternating bands
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const z0 = (TOP * i) / bands, z1 = (TOP * (i + 1)) / bands;
    const r0 = 4.6 - 2.2 * (i / bands), r1 = 4.6 - 2.2 * ((i + 1) / bands);
    const mat = i % 2 === 0 ? M('crane_oxide', 1) : M('livery_ivory', 1);
    m.push(...prism(rect(TX - r0, TY - r0, TX + r0, TY + r0), z0, z1, { ...mat, topScale: r1 / r0 }));
  }
  // equipment platform
  m.push(...box(TX - 4, TY - 4, TX + 4, TY + 4, TOP, TOP + 1.2, M('crane_gunmetal', 1)));
  // dish: shallow bowl, tilted to look south and up
  const bowl = lathe([[-1.8, 0.8], [0, 5.5], [1.4, 9]], 18, { ...M('livery_ivory', 1), smooth: true });
  const tilted = rotZ(rotX(bowl, (-50 * Math.PI) / 180, 0, 0), Math.PI / 4);
  m.push(...translate(tilted, [TX, TY, TOP + 5]));
  m.push(...box(TX - 1, TY - 1, TX + 1, TY + 1, TOP + 1.2, TOP + 4, M('dark_metal', 1)));
  return m;
}

export function radarSpire(): Mesh {
  return [...pad(), ...tower()];
}

export const RADAR_SPEC: RenderSpec = { w: 50, h: 58, ax: 25, ay: 35, coverage: 6, contrast: 'punchy', maxColours: 16, shadowReach: 220, oblique: 0.45 };

export function radarWreck(): { mesh: Mesh; decals: Decal[] } {
  // stump plus the mast lying across the pad toward the lower right
  const stump = tower().filter((t) => Math.max(t.p[0][2], t.p[1][2], t.p[2][2]) <= TOP / 5 + 0.01);
  const fallen = burnt(tower().filter((t) => t.p[0][2] > TOP / 5), ['crane_oxide', 'livery_ivory'], 99).map((t) => ({
    ...t,
    p: t.p.map((p) => {
      const h = p[2];
      return [p[0] + h * 0.62, p[1] + h * 0.62, 1.2 + (Math.abs(p[0] - TX) + Math.abs(p[1] - TY)) * 0.18] as [number, number, number];
    }) as typeof t.p,
  }));
  const m = [...burnt(pad(), ['concrete'], 3), ...burnt(stump, ['crane_oxide', 'livery_ivory'], 2), ...fallen];
  const decals: Decal[] = [scorch([TX, TY, 4], 'dark_metal', 2), fire([TX, TY, 5], true), fire([6, 6, 3]), fire([-11, 8, 6])];
  return { mesh: m, decals };
}
