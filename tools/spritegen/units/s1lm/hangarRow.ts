// v8p_lm_s1_vault_sheds (task k1; f3: renamed from hangar_row, brick bands muted), Track L decorative landmark: a row of three ivory barrel-vault hangars with
// red-banded gable ends, open dark bays facing south onto a strip of concrete, a tall workshop block at the east end. Distinct from the destructible
// enemy hangar (single rust-red shed, yellow apron stripes).
import { box, lathe, recolor, type Mesh } from '../../mesh.ts';
import { M } from '../s2/parts.ts';

function vault(cx: number, y0: number, y1: number, r: number, bias: number): Mesh {
  return lathe([[y0, r], [y1, r]], 12, { ...M('livery_ivory', bias), cx, cz: 0, rz: 1.05, halfTop: true });
}

export function hangarRow(): Mesh {
  const m: Mesh = [];
  m.push(...box(-34, 8, 34, 20, 0, 0.6, M('concrete')));
  // tall flat-roofed workshop block at the east end with roof vents (throws the row's long shadow)
  m.push(...box(33, -14, 41, 12, 0, 12, { ...M('livery_ivory', -1), topScale: [0.9, 0.96] }));
  for (const y of [-10, -2, 6]) m.push(...box(35, y, 39, y + 3, 12, 13.5, M('steel', 1)));
  for (const cx of [-22, 0, 22]) {
    m.push(...recolor(vault(cx, -18, 9, 10, 0), (t) => {
      const x = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3 - cx;
      return { mat: 'livery_ivory', bias: x < -6 ? 1 : x > 5 ? -1 : 0 };
    }));
    // muted brick gable band (f3: was livery red, out-shouted the enemies) at the north end, roof ribs
    m.push(...vault(cx, -19, -16, 10.3, 0).map((t) => ({ ...t, mat: 'citadel_brick' })));
    for (const y of [-8, 1]) m.push(...vault(cx, y, y + 1, 10.25, -1));
    // open bay: dark interior visible under the south eave, door leaves pushed aside
    m.push(...box(cx - 8, 8, cx + 8, 11, 0, 0.8, M('dark_metal', -1)));
    m.push(...box(cx - 10, 9, cx - 7, 11, 0, 5, M('steel', 0)));
    m.push(...box(cx + 7, 9, cx + 10, 11, 0, 5, M('steel', -1)));
  }
  return m;
}
