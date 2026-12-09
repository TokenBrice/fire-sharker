// v8p_lm_s1_crate_berm (task f3, replaces the k1 gun pit), Track L decorative landmark: a supply dump behind a straight
// L-shaped sandbag berm — stacked crates and a tarp-covered pallet on bare ground, two fuel drums. No ring, no gun, no
// opening facing the field: nothing reads as a turret emplacement or a destructible bunker.
import { box, ngon, prism, type Mesh } from '../../mesh.ts';
import { M } from '../s2/parts.ts';

export function crateBerm(): Mesh {
  const m: Mesh = [];
  // berm: two straight sandbag runs (north and west), courses offset so the bags read as a wall, not a ring
  for (let x = -16; x < 14; x += 4) m.push(...box(x, -16, x + 3.8, -12, 0, 3.2, { ...M('canvas_cream', (x / 4) & 1 ? 0 : -1), topScale: [0.86, 0.8] }));
  for (let y = -12; y < 12; y += 4) m.push(...box(-16, y, -12, y + 3.8, 0, 3.2, { ...M('canvas_cream', (y / 4) & 1 ? 0 : -1), topScale: [0.8, 0.86] }));
  // crates: a 2 x 2 stack and a single, planked tops
  for (const [x, y, z] of [[-9, -9, 0], [-3, -9, 0], [-9, -3, 0], [-6, -6, 5]] as const) m.push(...box(x, y, x + 5.6, y + 5.6, z, z + 5, { ...M('teak', 1), topScale: 0.9 }));
  m.push(...box(2, -8, 7.6, -2.4, 0, 4.4, { ...M('teak', -1), topScale: 0.9 }));
  // tarp-covered pallet (blue-grey canvas: reads against the sand)
  m.push(...box(-8, 3, 4, 11, 0, 3.6, { ...M('steel', 0), topScale: [0.9, 0.85] }));
  // two fuel drums, upright
  for (const [x, y] of [[9, 5], [9, 10.5]]) m.push(...prism(ngon(x, y, 2.5, 2.5, 10), 0, 5.5, { ...M('dark_metal', 1), topScale: 0.9 } ));
  return m;
}
