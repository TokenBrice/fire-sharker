// enemy_destructible_bridge, Track L (c-fort, task u1; re-oriented in wave 3 task q1). In game (Classic Stage 5) the
// river runs east-west and the road crosses it north-south, so the bridge spans NORTH-SOUTH: bright concrete
// abutments on both banks, a light concrete road deck with a dashed yellow centre line, and two red-oxide truss
// chords (deep plate girders with proud stiffeners, portal beams only at the ends) that throw hard shadows across the deck.
// Broken state (legacy husk_destructible_bridge): the middle of the span has dropped into the river between
// drooping, burnt girder ends.

import { box, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, fire, scorch } from '../s2/parts.ts';

const CON = M('concrete');
/** Half length of the truss span (y) and half width of the road deck (x). */
const SPAN = 24, HW = 17;
/** Truss chord x (west / east) and height. */
const CHORD = 21, TZ = 8;

function abutment(sy: -1 | 1): Mesh {
  const y0 = sy < 0 ? -32 : 24, y1 = sy < 0 ? -24 : 32;
  return [
    ...box(-25, y0, 25, y1, 0, 4, { ...CON, bias: 1, topScale: [0.96, 0.86] }),
    // kerb lip facing the span
    ...box(-HW, sy < 0 ? y1 - 2 : y0, HW, sy < 0 ? y1 : y0 + 2, 4, 5, { ...CON, bias: 2 }),
  ];
}

function deck(y0: number, y1: number): Mesh {
  const m: Mesh = [...box(-HW, y0, HW, y1, 2, 4, { ...CON, bias: -1 })];
  // raised kerbed walkways inside each girder
  for (const s of [-1, 1]) m.push(...box(s < 0 ? -CHORD + 1.6 : HW, y0, s < 0 ? -HW : CHORD - 1.6, y1, 2, 5, { ...CON, bias: 2 }));
  // pixel-aligned dashed centre line and dark expansion joints (sub-pixel details vanish in the downsample)
  for (let y = Math.ceil((y0 + 2) / 8) * 8 - 2; y + 4 <= y1 - 1; y += 8) m.push(...box(-1, y, 1, y + 4, 4, 4.4, M('marking_yellow', 1)));
  for (let y = Math.ceil((y0 + 1) / 12) * 12; y < y1 - 1; y += 12) m.push(...box(-HW + 1, y, HW - 1, y + 1, 4, 4.1, M('dark_metal', 1)));
  return m;
}

function truss(y0: number, y1: number, portals = true): Mesh {
  const m: Mesh = [];
  for (const x of [-CHORD, CHORD]) {
    // deep plate girder: dark web below, bright red-oxide top flange
    m.push(...box(x - 1.6, y0, x + 1.6, y1, 2, TZ - 1, { ...M('crane_oxide', 0), topScale: [0.8, 1] }));
    m.push(...box(x - 1.8, y0, x + 1.8, y1, TZ - 1, TZ, M('crane_oxide', x < 0 ? 2 : 1)));
    // stiffener posts every 6 px, standing proud of the flange
    for (let y = y0 + 4; y <= y1 - 3.99; y += 6) m.push(...box(x - 3, y - 1, x + 3, y + 1, 2, TZ + 0.8, M('crane_oxide', 1)));
  }
  // portal beams over the road at both ends only, so the deck stays open and lit
  if (portals) for (const y of [y0 + 1, y1 - 1]) m.push(...box(-CHORD, y - 1, CHORD, y + 1, TZ + 2, TZ + 3.4, M('crane_oxide', 1)));
  return m;
}

export function bridge(): Mesh {
  return [...abutment(-1), ...abutment(1), ...deck(-SPAN, SPAN), ...truss(-SPAN, SPAN)];
}

export const BRIDGE_SPEC: RenderSpec = { w: 56, h: 70, ax: 27, ay: 34, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function bridgeWreck(): { mesh: Mesh; decals: Decal[] } {
  // end spans survive, burnt; the middle 20 px is gone; girder stubs droop toward the gap
  const north = [...deck(-SPAN, -10), ...truss(-SPAN, -10, false)];
  const south = [...deck(10, SPAN), ...truss(10, SPAN, false)];
  const droop = (mesh: Mesh, edge: number) => mesh.map((t) => ({
    ...t, p: t.p.map((p) => [p[0], p[1], p[2] - Math.max(0, 6 - Math.abs(p[1] - edge)) * 0.6]) as typeof t.p,
  }));
  const m = [
    ...burnt(abutment(-1), ['concrete'], 4), ...burnt(abutment(1), ['concrete'], 4),
    ...burnt(droop(north, -10), ['crane_oxide', 'concrete'], 5), ...burnt(droop(south, 10), ['crane_oxide', 'concrete'], 5),
  ];
  const decals: Decal[] = [fire([-6, -11, 3], true), fire([8, 11, 3]), fire([15, -12, 5]), scorch([2, -17, 4], 'dark_metal', 2)];
  return { mesh: m, decals };
}
