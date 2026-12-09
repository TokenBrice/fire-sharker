// v8p_lm_s1_aircraft_b (task k1, rebuilt f3), Track L decorative landmark: a parked utility helicopter on a square
// concrete helipad. Bevelled pad with a painted H beside the machine; ivory cabin pod with a muted brick band, glazed nose to the
// south, tail boom to the north with its stabiliser, skids; a stopped three-blade rotor (one blade along the boom) throws long blade
// shadows to the lower-right. Distinct from every enemy aircraft.
import { box, lathe, rotZ, translate, type Mesh } from '../../mesh.ts';
import { M } from '../s2/parts.ts';

export function aircraftB(): Mesh {
  const m: Mesh = [];
  // pad: a raised square slab with a lit bevel and a painted H off to the west of the parked helicopter (no ring: a
  // ring round a crossed rotor read as a gun-sight reticle)
  m.push(...box(-19, -19, 19, 19, 0, 1.2, { ...M('concrete', 0), topScale: 0.95 }));
  for (const [x0, y0, x1, y1] of [[-16, -6, -14, 6], [-10, -6, -8, 6], [-14, -1, -10, 1]]) m.push(...box(x0, y0, x1, y1, 1.2, 1.35, M('livery_ivory', 1)));
  // the helicopter stands east of the pad centre
  const hx = 5;
  const h: Mesh = [];
  // skids on short struts
  for (const x of [-7.6, 7.6]) {
    h.push(...box(x - 0.8, -7, x + 0.8, 10, 1.35, 2.2, M('dark_metal', 1)));
    for (const y of [-3, 5]) h.push(...box(x - 0.6, y, x + 0.6, y + 1.2, 2.2, 4, M('dark_metal', 0)));
  }
  // cabin pod (nose +y) and tail boom (-y)
  h.push(...lathe([[-9, 2], [-6, 6.4], [4, 7], [10, 5.8], [13.5, 2.6]], 14, { ...M('livery_ivory', 0), cz: 6.5, rz: 0.85 }));
  h.push(...box(-4.4, 7, 4.4, 12, 8.6, 10, M('glass', 1)));
  h.push(...lathe([[-4, 7.1], [-1.6, 7.1]], 14, { ...M('citadel_brick', 0), cz: 6.5, rz: 0.85 }));
  h.push(...lathe([[-27, 1.1], [-7, 2]], 8, { ...M('livery_ivory', 0), cz: 7, rz: 1 }));
  h.push(...box(-5, -27, 5, -25, 7, 8, M('citadel_brick', 0))); // tail stabiliser
  h.push(...box(-0.7, -28, 0.7, -24, 7, 11, M('livery_ivory', -1))); // fin
  // rotor head
  h.push(...box(-1.8, -1.8, 1.8, 1.8, 11, 13, M('dark_metal', 1)));
  // three-blade rotor, stopped with one blade along the tail boom
  for (const a of [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3]) h.push(...rotZ(box(-1.1, -22, 1.1, 0, 13.4, 13.8, M('steel', -1)), a));
  m.push(...translate(h, [hx, 0, 0]));
  return m;
}
