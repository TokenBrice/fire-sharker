// v8p_lm_s1_control_tower (task k1), Track L decorative landmark: airfield control tower — a two-storey ivory
// operations block with a tall square tower at its north-east corner, glazed cab under an overhanging dark roof,
// antenna mast, and a red/white checkered rooftop panel. Model space: logical px, x right, y down, z up.
import { box, ngon, prism, type Mesh } from '../../mesh.ts';
import { M } from '../s2/parts.ts';

export function controlTower(): Mesh {
  const m: Mesh = [];
  const IV = M('livery_ivory');
  // operations block (two storeys) with a parapet and roof plant
  m.push(...box(-18, -6, 8, 14, 0, 9, { ...IV, topScale: [0.96, 0.94] }));
  m.push(...box(-16, -4, 6, 12, 9, 9.6, M('livery_ivory', -1)));
  for (const [x, y] of [[-15, -3], [-8, -3]]) m.push(...box(x, y, x + 5, y + 4, 9.6, 11.5, M('steel', 1)));
  // red/white checker panel on the block roof (marks the airfield from the air): 2 x 3 squares of 4 px (a5: muted brick, no bright livery red)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
    m.push(...box(-15 + i * 4, 4 + j * 4, -11 + i * 4, 8 + j * 4, 9.6, 9.9, M(((i + j) % 2) ? 'livery_ivory' : 'citadel_brick', 0)));
  }
  // tower shaft, octagonal glazed cab wider than the shaft, small ivory roof inset so the glass ring shows, mast
  m.push(...box(3, -17, 15, -5, 0, 19, { ...IV, topScale: 0.98 }));
  m.push(...prism(ngon(9, -11, 9.5, 9.5, 8, Math.PI / 8), 17, 22, { ...M('glass', -1), topScale: 0.92 }));
  m.push(...prism(ngon(9, -11, 6.5, 6.5, 8, Math.PI / 8), 22, 24, { ...M('livery_ivory', 0), topScale: 0.8 }));
  m.push(...box(8, -12, 10, -10, 24, 31, M('dark_metal', 1)));
  m.push(...box(12, -14, 13.5, -12.5, 24, 26, M('citadel_brick', 1)));
  // entrance canopy on the south side
  m.push(...box(-6, 14, 2, 17, 0, 4, M('steel', 0)));
  return m;
}
