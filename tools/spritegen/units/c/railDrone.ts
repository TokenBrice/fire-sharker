// enemy_citadel_rail_drone, Track L (task u2): small automated rail-gun drone (~26x30, air layer, not rotating),
// facing DOWN. Gunmetal hexagonal core with a red-oxide dorsal plate, four ducted lift fans, two long accelerator
// prongs forward with a cyan coil glow between them. Air enemies leave no husk, so it has no wreck frame.

import { box, ngon, prism, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, cylinder, ringWall } from '../s2/parts.ts';
import { DARK, GUNMETAL, OXIDE } from './railParts.ts';

export function railDrone(): Mesh {
  const m: Mesh = [];
  // lift fans on stub arms
  for (const [x, y] of [[-9, -8], [9, -8], [-9.5, 4], [9.5, 4]] as const) {
    m.push(...box(Math.min(0, x), y - 1, Math.max(0, x), y + 1, 3, 4.5, { ...GUNMETAL, bias: 1 }));
    m.push(...ringWall(ngon(x, y, 4.2, 4.2, 12), 1.2, 2, 6, { ...M('crane_gunmetal', 1) }));
    m.push(...prism(ngon(x, y, 3, 3, 12), 2, 2.4, DARK));
    m.push(...cylinder(x, y, 1, 2.4, 4.5, M('crane_oxide', 1), 6));
  }
  // core body and dorsal armour
  m.push(...prism([[-6, -12], [6, -12], [8, -3], [6, 8], [-6, 8], [-8, -3]], 2, 8, { ...GUNMETAL, topScale: [0.82, 0.86] }));
  m.push(...prism([[-4, -10], [4, -10], [5, -3], [3.5, 4], [-3.5, 4], [-5, -3]], 8, 9.2, { ...OXIDE, bias: 1, topScale: [0.85, 0.85] }));
  // accelerator prongs
  for (const x of [-3.6, 3.6]) m.push(...box(x - 1.3, 4, x + 1.3, 17, 3.5, 6.5, { ...M('crane_gunmetal', 1), topScale: [0.6, 1] }));
  m.push(...box(-2, 6, 2, 13, 3, 4.5, M('glass', 1)));
  // sensor eye
  m.push(...prism(ngon(0, -7, 1.5, 1.5, 8), 9.2, 9.8, M('marking_yellow', 1)));
  return m;
}

export function railDroneDecals(): Decal[] {
  return [{ at: [0, 9, 4.5], px: [[0, 0, 'glass', 3], [0, 1, 'glass', 3], [0, 2, 'glass', 2], [-1, 1, 'glass', 2]] }];
}

export const RAIL_DRONE_SPEC: RenderSpec = { w: 32, h: 36, ax: 16, ay: 16, coverage: 7, contrast: 'punchy', maxColours: 16, noCrease: ['glass'] };
