#!/usr/bin/env node
// b1 design studies for the Classic Stage 1 mini-boss: two full-size silhouette + value studies (big masses only, no
// detail), rendered with the real Track L pipeline so values and shadows are honest.
//   node tools/spritegen/units/bossC1/studies.ts <outDir>   -> study-A.png, study-B.png (sprite) + *-sil.png
//
// A — "siege tank": wide twin-track hull, one huge round turret on the sim centre, a single long main gun.
// B — "casemate assault gun": long hull, a fixed armoured casemate with a stubby super-heavy howitzer in the bow,
//      a small dorsal machine-gun cupola on the sim centre.

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { encodePng } from '../../../gfx/png.mjs';
import { lathe, ngon, type Mesh, type P2 } from '../../mesh.ts';
import { render, silhouette, type RenderSpec } from '../../render.ts';
import { M, disc, sbox, slab } from './parts.ts';
import { isMain } from '../../../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { positionals: true });

const GM = M('crane_gunmetal');
const OX = M('crane_oxide');
const DK = M('dark_metal');

function treads(x0: number, x1: number, y0: number, y1: number): Mesh {
  const m: Mesh = [];
  for (let y = y0, i = 0; y < y1; y += 2.5, i++) m.push(...sbox(x0, y, x1, Math.min(y1, y + 2.5), 0, 8, M('dark_metal', i % 2 ? 1 : 0), { ts: [0.86, 1] }));
  return m;
}

export function studyA(): Mesh {
  const m: Mesh = [];
  for (const s of [-1, 1]) m.push(...treads(s < 0 ? -36 : 25, s < 0 ? -25 : 36, -44, 36));
  // oxide fenders over the track ends
  for (const s of [-1, 1]) for (const [a, b] of [[-46, -34], [26, 38]] as const) m.push(...sbox(s < 0 ? -37 : 24, a, s < 0 ? -24 : 37, b, 8, 11, OX, { ts: [0.9, 0.85] }));
  // hull: chamfered glacis forward, engine deck aft
  const hull: P2[] = [[-24, -44], [24, -44], [25, 18], [17, 34], [-17, 34], [-25, 18]];
  m.push(...slab(hull, 0, 13, GM, { ts: [0.9, 0.92] }));
  m.push(...sbox(-18, -42, 18, -24, 13, 15, M('crane_gunmetal', -1), { ts: 0.92 }));
  // turret: big rounded octagon with a rear bustle, single long gun
  m.push(...slab(ngon(0, -1, 16, 15, 10, Math.PI / 10), 13, 23, OX, { ts: 0.82 }));
  m.push(...sbox(-10, -20, 10, -10, 13, 21, OX, { ts: 0.85 }));
  m.push(...disc(0, -4, 5, 23, 24, M('core_amber', 1), {}, 12));
  m.push(...lathe([[10, 3], [40, 3]], 12, { ...GM, cx: 0, cz: 19 }).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x, y + z * 0.4, z]) as typeof t.p })));
  m.push(...lathe([[38, 4.2], [44, 4.2]], 12, { ...DK, cx: 0, cz: 19 }).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x, y + z * 0.4, z]) as typeof t.p })));
  return m;
}

export function studyB(): Mesh {
  const m: Mesh = [];
  for (const s of [-1, 1]) m.push(...treads(s < 0 ? -31 : 22, s < 0 ? -22 : 31, -48, 40));
  // long low hull, oxide armour skirts full length
  for (const s of [-1, 1]) m.push(...sbox(s < 0 ? -33 : 21, -40, s < 0 ? -21 : 33, 30, 7, 11, OX, { ts: [0.88, 1] }));
  const hull: P2[] = [[-21, -48], [21, -48], [21, 30], [14, 42], [-14, 42], [-21, 30]];
  m.push(...slab(hull, 0, 11, GM, { ts: [0.9, 0.94] }));
  // forward casemate: a massive sloped box carrying the super-heavy howitzer
  m.push(...slab([[-19, 4], [19, 4], [19, 30], [12, 38], [-12, 38], [-19, 30]], 11, 24, OX, { ts: [0.8, 0.82] }));
  m.push(...lathe([[34, 5], [52, 5]], 14, { ...GM, cx: 0, cz: 18 }).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x, y + z * 0.4, z]) as typeof t.p })));
  m.push(...lathe([[50, 6.5], [56, 6.5]], 14, { ...DK, cx: 0, cz: 18 }).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x, y + z * 0.4, z]) as typeof t.p })));
  // dorsal cupola on the sim centre, engine deck aft with an amber radiator
  m.push(...disc(0, -8, 8, 11, 18, GM, { ts: 0.8 }, 12));
  m.push(...sbox(-15, -44, 15, -26, 11, 13, M('crane_gunmetal', -1)));
  m.push(...sbox(-10, -40, 10, -30, 13, 13.6, M('core_amber', 0)));
  return m;
}

export const STUDY_SPEC: RenderSpec = { w: 100, h: 124, ax: 50, ay: 58, coverage: 7, contrast: 'punchy', oblique: 0.4, shadowReach: 120, edgeStep: 0.8, noCrease: ['core_amber'] };

if (MAIN) {
  const out = resolve(process.argv[2] ?? '.');
  mkdirSync(out, { recursive: true });
  for (const [name, mesh] of [['A', studyA()], ['B', studyB()]] as const) {
    const f = render(mesh, STUDY_SPEC);
    writeFileSync(resolve(out, `study-${name}.png`), encodePng({ width: f.w, height: f.h, data: f.rgba }));
    const s = silhouette(f);
    writeFileSync(resolve(out, `study-${name}-sil.png`), encodePng({ width: s.w, height: s.h, data: s.rgba }));
  }
}
