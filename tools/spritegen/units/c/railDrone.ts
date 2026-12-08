// enemy_citadel_rail_drone, Track L (task u2): small automated rail-gun drone (~26x30, air layer, not rotating),
// facing DOWN. Gunmetal hexagonal core with a red-oxide dorsal plate, four ducted lift fans, two long accelerator
// prongs forward with a cyan coil glow between them. Air enemies leave no husk, so it has no wreck frame.

import { box, ngon, prism, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, bar, ringWall } from '../s2/parts.ts';
import { OXIDE } from './railParts.ts';

/** Rotor-blade poses for the spin loop (V8_UNIT_RIGS `pulse`, q1). */
export const RAIL_DRONE_SPIN_FRAMES = 3;

export function railDrone(spin = 0): Mesh {
  const m: Mesh = [];
  // q1: light-on-dark rework (the first pass read as a grey blob with black holes over the dark citadel decks).
  // Four ducted lift fans well clear of the body: a bright steel duct rim around a pale rotor disc with a dark hub.
  for (const [x, y] of [[-11, -7], [11, -7], [-11, 6], [11, 6]] as const) {
    m.push(...box(Math.min(0, x), y - 1.2, Math.max(0, x), y + 1.2, 3, 4.5, M('dark_metal', 2)));
    m.push(...ringWall(ngon(x, y, 4.4, 4.4, 12), 1.2, 2, 6, M('steel', 2)));
    m.push(...prism(ngon(x, y, 3.3, 3.3, 12), 4.2, 4.6, M('steel', 0)));
    // two-blade rotor, a different angle per spin frame (mirrored on the right so the pair counter-rotates)
    const a = (Math.sign(x) * (spin * Math.PI)) / RAIL_DRONE_SPIN_FRAMES + Math.PI / 6;
    const dx = Math.cos(a) * 3.2, dy = Math.sin(a) * 3.2;
    m.push(...bar([x - dx, y - dy], [x + dx, y + dy], 1.3, 4.6, 5.2, M('steel', 2)));
    m.push(...box(x - 0.7, y - 0.7, x + 0.7, y + 0.7, 5.2, 5.8, M('dark_metal', 1)));
  }
  // core body: ivory armour shell (the big lit mass) with a red-oxide dorsal spine
  m.push(...prism([[-6, -13], [6, -13], [8.5, -4], [6.5, 9], [-6.5, 9], [-8.5, -4]], 2, 8, { ...M('livery_ivory', 1), topScale: [0.78, 0.84] }));
  m.push(...prism([[-2.4, -11.5], [2.4, -11.5], [2.8, -4], [2.2, 6], [-2.2, 6], [-2.8, -4]], 8, 9.4, { ...OXIDE, bias: 1, topScale: [0.85, 0.9] }));
  // accelerator prongs with a glowing coil between them
  for (const x of [-3.6, 3.6]) m.push(...box(x - 1.3, 7, x + 1.3, 18, 3.5, 6.5, { ...M('dark_metal', 2), topScale: [0.6, 1] }));
  m.push(...box(-2, 9, 2, 15, 3, 4.5, M('glass', 2)));
  // sensor eye
  m.push(...prism(ngon(0, -9, 1.6, 1.6, 8), 9.4, 10, M('glass', 2)));
  return m;
}

export function railDroneDecals(): Decal[] {
  return [{ at: [0, 9, 4.5], px: [[0, 0, 'glass', 3], [0, 1, 'glass', 3], [0, 2, 'glass', 2], [-1, 1, 'glass', 2]] }];
}

export const RAIL_DRONE_SPEC: RenderSpec = { w: 32, h: 36, ax: 16, ay: 16, coverage: 7, contrast: 'punchy', maxColours: 16, noCrease: ['glass'] };
