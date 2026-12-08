// v8p_lm_s1_aircraft_b (task k1), Track L decorative landmark: a parked utility helicopter on its pad — ivory
// fuselage with red bands, stopped two-blade main rotor tied down along the tail, skids. Distinct from every
// enemy aircraft silhouette.
import { box, lathe, ngon, prism, rotZ, type Mesh } from '../../mesh.ts';
import { M } from '../s2/parts.ts';

export function aircraftB(): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 21, 21, 8, Math.PI / 8), 0, 0.5, M('concrete', 0))); // octagonal pad
  for (const [x0, y0, x1, y1] of [[-7, -6, -5, 8], [5, -6, 7, 8], [-5, 0, 5, 1.6]]) m.push(...box(x0, y0, x1, y1, 0.5, 1.1, M('livery_ivory', 1))); // painted H
  // cabin pod (nose +y) and tail boom
  m.push(...lathe([[-6, 2], [-3, 5], [4, 5.4], [9, 4], [11, 1.5]], 12, { ...M('livery_ivory', 0), cz: 4.5, rz: 0.85 }));
  m.push(...box(-2.8, 6.5, 2.8, 10, 6.4, 7.6, M('glass', 1)));
  m.push(...lathe([[-24, 0.8], [-6, 1.6]], 8, { ...M('livery_ivory', 0), cz: 5, rz: 1 }));
  m.push(...lathe([[-3.4, 5.45], [-1.6, 5.45]], 12, { ...M('livery_red', 0), cz: 4.5, rz: 0.85 }));
  m.push(...box(-4, -24, 4, -22.5, 4.5, 5.3, M('livery_red', 0))); // tail stabiliser
  for (const x of [-6, 6]) m.push(...box(x - 0.7, -5, x + 0.7, 9, 0.5, 1.6, M('dark_metal', 1))); // skids
  // main rotor: hub + two long blades, one tied back along the boom
  m.push(...box(-1.4, -1.4, 1.4, 1.4, 8.5, 10, M('dark_metal', 1)));
  m.push(...rotZ(box(-1.2, -27, 1.2, 0, 10, 10.6, M('dark_metal', 2)), 0.06));
  m.push(...box(-1.2, 0, 1.2, 20, 10, 10.6, M('dark_metal', 2)));
  return m;
}
