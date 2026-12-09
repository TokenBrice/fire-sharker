// v8p_lm_s1_bowsers (task k1), Track L decorative landmark: fuel bowser park — three parked tanker trucks side by
// side on a concrete pad, muted brick cabs (f3) and long silver tanks with a top walkway, a hose reel cart. Distinct from the
// enemy fuel depot (round storage tanks in a bund) and the convoy truck (green cab, cargo bed).
import { box, lathe, type Mesh } from '../../mesh.ts';
import { M } from '../s2/parts.ts';

function bowser(cx: number): Mesh {
  const m: Mesh = [];
  m.push(...box(cx - 4.5, -14, cx + 4.5, 15, 0, 1.6, M('dark_metal', 0))); // chassis + wheels
  m.push(...lathe([[-13, 3.2], [-12, 4], [6, 4], [7, 3.2]], 10, { ...M('steel', 0), cx, cz: 4.6, rz: 0.9 }));
  m.push(...box(cx - 0.8, -11, cx + 0.8, 5, 8.2, 8.8, M('dark_metal', 1))); // walkway
  m.push(...box(cx - 4.5, 8, cx + 4.5, 15, 1.6, 6.5, { ...M('citadel_brick', 0), topScale: [0.9, 0.84] })); // cab (a5: muted 1 step)
  m.push(...box(cx - 3.5, 13.2, cx + 3.5, 14.5, 4.2, 6, M('glass', 1)));
  return m;
}

export function bowsers(): Mesh {
  const m: Mesh = [];
  m.push(...box(-19, -18, 19, 19, 0, 0.5, M('concrete')));
  for (const cx of [-12, 0, 12]) m.push(...bowser(cx));
  // hose reel cart at the head of the row
  m.push(...box(-6, -23, 6, -19, 0, 3, M('citadel_brick', 0)));
  m.push(...lathe([[-22.5, 1.6], [-19.5, 1.6]], 8, { ...M('dark_metal', 1), cx: 0, cz: 3.6 }));
  return m;
}
