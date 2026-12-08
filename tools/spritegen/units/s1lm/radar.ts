// v8p_lm_s1_radar (task k1), Track L decorative landmark: surveillance radar — a broad parabolic dish on a lattice
// pedestal, tilted toward the north-east, standing on a square concrete plinth with an equipment hut.
import { box, lathe, mapMesh, rotZ, type Mesh } from '../../mesh.ts';
import { M, bar } from '../s2/parts.ts';

export function radar(): Mesh {
  const m: Mesh = [];
  m.push(...box(-17, -15, 17, 17, 0, 1.4, { ...M('concrete'), topScale: 0.97 }));
  m.push(...box(6, 6, 16, 16, 1.4, 6, { ...M('livery_ivory', -1), topScale: 0.92 }));
  // pedestal: four legs and bracing
  for (const [x, y] of [[-4, -3], [3, -3], [-4, 4], [3, 4]]) m.push(...box(x, y, x + 1.6, y + 1.6, 1.4, 9, M('dark_metal', 1)));
  m.push(...bar([-3, -2], [4, 5], 1, 4, 5, M('dark_metal', 0)));
  m.push(...bar([4, -2], [-3, 5], 1, 4, 5, M('dark_metal', 0)));
  // dish: a shallow paraboloid (opening upward), tipped toward the north-east, ribbed face
  const dish = lathe([[-12, 0.5], [-10, 6], [-6, 10], [-1, 12.5], [0, 13]], 16, { ...M('livery_ivory', 0), cx: 0, cz: 0, rz: 1 });
  // lathe axis is along y: map (x, y, z) so the axis points up (z), then tip it
  // the visible face is the concave inside: flip the horizontal normal so the far (lower-right) wall catches the light
  const up = mapMesh(dish, ([x, y, z]) => [x, z, -y * 0.55], (n) => [-n[0], -n[2], Math.abs(n[1]) + 0.35]);
  const tipped = mapMesh(up, ([x, y, z]) => [x, y, 10 + z - (y + x) * 0.18], (n) => n);
  m.push(...rotZ(tipped, 0.3));
  // rim ring and three struts to the feed horn
  m.push(...rotZ(mapMesh(lathe([[-0.6, 13], [0.6, 13]], 18, { ...M('steel', -1), cx: 0, cz: 0, rz: 1, smooth: false }), ([x, y, z]) => [x, z, 10.4 - y * 0.55 - (z + x) * 0.18]), 0.3));
  for (const a of [0.3, 2.4, 4.5]) m.push(...bar([Math.cos(a) * 11, Math.sin(a) * 11], [0, 0], 0.8, 11, 15, M('dark_metal', 1)));
  m.push(...box(-1.5, -1.5, 1.5, 1.5, 14, 17, M('dark_metal', 1))); // feed horn
  return m;
}
