// v8p_lm_s1_water_tower (task k1), Track L decorative landmark: elevated water tank on four braced legs — a teal
// cylinder with a shallow conical roof and a red beacon; the legs throw long thin shadows.
import { box, lathe, mapMesh, ngon, prism, type Mesh } from '../../mesh.ts';
import { M, bar, cylinder } from '../s2/parts.ts';

export function waterTower(): Mesh {
  const m: Mesh = [];
  m.push(...box(-10, -10, 10, 10, 0, 0.8, M('concrete', -1)));
  const legs: [number, number][] = [[-7, -7], [7, -7], [-7, 7], [7, 7]];
  for (const [x, y] of legs) m.push(...box(x - 0.9, y - 0.9, x + 0.9, y + 0.9, 0, 20, M('dark_metal', 1)));
  for (const z of [7, 14]) {
    m.push(...bar([-7, -7], [7, -7], 0.8, z, z + 0.8, M('dark_metal', 0)), ...bar([7, -7], [7, 7], 0.8, z, z + 0.8, M('dark_metal', 0)));
    m.push(...bar([7, 7], [-7, 7], 0.8, z, z + 0.8, M('dark_metal', 0)), ...bar([-7, 7], [-7, -7], 0.8, z, z + 0.8, M('dark_metal', 0)));
  }
  // catwalk ring (dark, wider than the tank), tank, steep conical roof that shades radially
  m.push(...prism(ngon(0, 0, 12.6, 12.6, 20, Math.PI / 20), 19.5, 20.5, M('dark_metal', 0)));
  m.push(...cylinder(0, 0, 10.5, 20, 27, M('livery_teal', 0), 20));
  m.push(...prism(ngon(0, 0, 10.6, 10.6, 20, Math.PI / 20), 27, 33, { ...M('livery_teal', 0), topScale: 0.12 }));
  // ivory band painted on the roof cone
  m.push(...prism(ngon(0, 0, 8.2, 8.2, 20, Math.PI / 20), 28.85, 30.15, { ...M('livery_ivory', 0), topScale: 0.84 }).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x, y, z + 0.25]) as typeof t.p })));
  m.push(...box(-1, -1, 1, 1, 33, 35, M('livery_red', 2)));
  void lathe;
  return m;
}
