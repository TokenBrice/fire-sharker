// v8p_lm_s1_aircraft_a (task k1), Track L decorative landmark: a parked twin-engine transport (wingspan ~60) in
// faded ivory with a red tail band, nose toward the south, wheel chocks — big, slow, clearly not a combat aircraft.
import { box, lathe, mirrorStations, wing, type Mesh } from '../../mesh.ts';
import { M } from '../s2/parts.ts';

export function aircraftA(): Mesh {
  const m: Mesh = [];
  // fuselage along y, nose at +y
  m.push(...lathe([[-24, 1], [-20, 2.6], [-10, 3.8], [8, 4], [14, 3.6], [18, 2.6], [20, 1.2]], 12, { ...M('livery_ivory', 0), cz: 3, rz: 0.9 }));
  m.push(...box(-1.8, 14.5, 1.8, 17, 5.4, 6.4, M('glass', 1)));
  // main wing (high, straight, slight dihedral) and tailplane
  m.push(...wing(mirrorStations([{ x: 0, le: 1, te: 10, t: 1.2 }, { x: 12, le: 2, te: 9.5, t: 1 }, { x: 30, le: 3.5, te: 8.5, t: 0.6 }]), 6.4, { ...M('livery_ivory', 0), dihedral: 2 }));
  m.push(...wing(mirrorStations([{ x: 0, le: -22, te: -17, t: 0.6 }, { x: 10, le: -21.5, te: -18, t: 0.4 }]), 5.2, M('livery_ivory', 0)));
  m.push(...box(-0.8, -24, 0.8, -15, 5, 11, M('citadel_brick', 0))); // fin (a5: muted brick, no bright livery red)
  m.push(...box(-10.5, -22, 10.5, -20, 5.25, 5.7, M('citadel_brick', 0)));
  // engine nacelles with props (stopped)
  for (const x of [-11, 11]) {
    m.push(...lathe([[-2, 1.6], [6, 2.6], [12, 2.4], [13, 1.4]], 10, { ...M('steel', 0), cx: x, cz: 5.8, rz: 0.9 }));
    m.push(...box(x - 5, 13, x + 5, 13.8, 6.3, 6.8, M('dark_metal', 1)));
  }
  // wheel chocks (f3: dark rubber, no hazard yellow)
  for (const x of [-11, 11]) m.push(...box(x - 1.5, 16, x + 1.5, 17, 0, 1, M('dark_metal', 1)));
  return m;
}
