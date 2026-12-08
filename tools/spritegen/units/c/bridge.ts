// enemy_destructible_bridge, Track L (c-fort, task u1): east-west through-truss road bridge (~64x28) like the
// legacy single sprite: bright concrete abutments at both ends, dark asphalt deck with a yellow centre line, and two
// red-oxide truss chords joined by overhead X bracing that throws hard shadows onto the deck. Broken state (legacy
// husk_destructible_bridge): the middle span has dropped away between twisted girder ends.

import { box, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, bar, burnt, fire, scorch } from '../s2/parts.ts';

const CON = M('concrete');
const OXIDE = M('crane_oxide');
const SPAN = 24;

function abutment(sx: number): Mesh {
  const x0 = sx < 0 ? -32 : 24, x1 = sx < 0 ? -24 : 32;
  return [
    ...box(x0, -14, x1, 14, 0, 4, { ...CON, bias: 1, topScale: [0.86, 0.94] }),
    ...box(sx < 0 ? x1 - 2 : x0, -9, sx < 0 ? x1 : x0 + 2, 9, 4, 5, { ...CON, bias: 0 }),
  ];
}

function deck(x0: number, x1: number): Mesh {
  const m: Mesh = [...box(x0, -8, x1, 8, 2, 4, M('naval_deck', 0))];
  for (let x = Math.ceil((x0 + 1) / 6) * 6; x + 3 <= x1; x += 6) m.push(...box(x, -0.6, x + 3, 0.6, 4, 4.2, M('marking_yellow', 1)));
  return m;
}

function truss(x0: number, x1: number): Mesh {
  const m: Mesh = [];
  for (const y of [-10, 9]) {
    m.push(...box(x0, y, x1, y + 1.6, 2, 9, { ...OXIDE, bias: y < 0 ? 1 : 0, topScale: [1, 0.7] }));
  }
  // overhead cross beams every 12 px and a single X brace in the outer bays
  for (let x = x0; x <= x1 + 0.01; x += 12) m.push(...box(x - 0.8, -9, x + 0.8, 9, 8, 9.2, M('crane_oxide', 1)));
  for (const xa of [x0, x1 - 12]) {
    if (x1 - x0 < 12) break;
    const a: P2 = [xa, -9], b: P2 = [xa + 12, 9], c: P2 = [xa, 9], d: P2 = [xa + 12, -9];
    m.push(...bar(a, b, 1, 8, 8.8, M('crane_oxide', 1)));
    m.push(...bar(c, d, 1, 7.6, 8.4, M('crane_oxide', 0)));
  }
  return m;
}

export function bridge(): Mesh {
  return [...abutment(-1), ...abutment(1), ...deck(-SPAN, SPAN), ...truss(-SPAN, SPAN)];
}

export const BRIDGE_SPEC: RenderSpec = { w: 68, h: 34, ax: 34, ay: 16, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function bridgeWreck(): { mesh: Mesh; decals: Decal[] } {
  // end spans survive, burnt; the middle 20 px is gone; girder stubs droop toward the gap
  const left = [...deck(-SPAN, -10), ...truss(-SPAN, -10)];
  const right = [...deck(10, SPAN), ...truss(10, SPAN)];
  const droop = (mesh: Mesh, edge: number) => mesh.map((t) => ({
    ...t, p: t.p.map((p) => [p[0], p[1], p[2] - Math.max(0, 6 - Math.abs(p[0] - edge)) * 0.6]) as typeof t.p,
  }));
  const m = [
    ...burnt(abutment(-1), ['concrete'], 4), ...burnt(abutment(1), ['concrete'], 4),
    ...burnt(droop(left, -10), ['crane_oxide'], 5), ...burnt(droop(right, 10), ['crane_oxide'], 5),
  ];
  const decals: Decal[] = [fire([-11, -3, 3], true), fire([11, 4, 3]), scorch([-17, 2, 4], 'dark_metal', 2)];
  return { mesh: m, decals };
}
