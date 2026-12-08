// v8p_lm_s1_aircraft_b (task k1, rebuilt f3), Track L decorative landmark: a parked utility helicopter on a square
// concrete helipad. Bevelled pad with a painted ring and H; ivory cabin pod with a muted brick band, glazed nose to the
// south, tail boom to the north with its stabiliser, skids; a stopped four-blade rotor laid square to the axes (so the
// rasteriser keeps every blade) throws long blade shadows to the lower-right. Distinct from every enemy aircraft.
import { box, lathe, ngon, prism, type Mesh } from '../../mesh.ts';
import { M } from '../s2/parts.ts';

export function aircraftB(): Mesh {
  const m: Mesh = [];
  // pad: a raised square slab with a lit bevel, painted ring (8 segments) and H
  m.push(...box(-19, -19, 19, 19, 0, 1.2, { ...M('concrete', 0), topScale: 0.95 }));
  const ring = ngon(0, 0, 15, 15, 16, Math.PI / 16), inner = ngon(0, 0, 13.4, 13.4, 16, Math.PI / 16);
  for (let k = 0; k < 16; k++) {
    if (k % 4 === 3) continue; // broken ring: four gaps
    const j = (k + 1) % 16;
    m.push(...prism([ring[k]!, ring[j]!, inner[j]!, inner[k]!], 1.2, 1.35, M('livery_ivory', 1)));
  }
  for (const [x0, y0, x1, y1] of [[-7, -7, -4.6, 7], [4.6, -7, 7, 7], [-4.6, -1, 4.6, 1]]) m.push(...box(x0, y0, x1, y1, 1.2, 1.35, M('livery_ivory', 1)));
  // skids on short struts
  for (const x of [-7.6, 7.6]) {
    m.push(...box(x - 0.8, -7, x + 0.8, 10, 1.35, 2.2, M('dark_metal', 1)));
    for (const y of [-3, 5]) m.push(...box(x - 0.6, y, x + 0.6, y + 1.2, 2.2, 4, M('dark_metal', 0)));
  }
  // cabin pod (nose +y) and tail boom (-y)
  m.push(...lathe([[-9, 2], [-6, 6.4], [4, 7], [10, 5.8], [13.5, 2.6]], 14, { ...M('livery_ivory', 0), cz: 6.5, rz: 0.85 }));
  m.push(...box(-4.4, 7, 4.4, 12, 8.6, 10, M('glass', 1)));
  m.push(...lathe([[-4, 7.1], [-1.6, 7.1]], 14, { ...M('citadel_brick', 0), cz: 6.5, rz: 0.85 }));
  m.push(...lathe([[-27, 1.1], [-7, 2]], 8, { ...M('livery_ivory', 0), cz: 7, rz: 1 }));
  m.push(...box(-5, -27, 5, -25, 7, 8, M('citadel_brick', 0))); // tail stabiliser
  m.push(...box(-0.7, -28, 0.7, -24, 7, 11, M('livery_ivory', -1))); // fin
  // rotor head and four blades, square to the axes
  m.push(...box(-1.8, -1.8, 1.8, 1.8, 11, 13, M('dark_metal', 1)));
  m.push(...box(-1.6, -2.2, 1.6, 2.2, 13, 13.8, M('dark_metal', 2)));
  m.push(...box(-0.9, -24, 0.9, 24, 13.4, 13.8, M('steel', -1)));
  m.push(...box(-24, -0.9, 24, 0.9, 13.4, 13.8, M('steel', -1)));
  return m;
}
