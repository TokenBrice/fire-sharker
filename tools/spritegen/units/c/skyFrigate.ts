// enemy_sky_frigate, Track L (v0.8 u3): the roster showpiece, a large flying warship ~76x104, bow DOWN (+y).
// Layered hull: dark navy keel, ivory upper hull and deck, brass deck-edge trim, two-tier citadel with a glazed
// bridge and mast, four engine pods on outrigger pylons with glowing nozzles, stern fins. Three 16-direction gun
// turrets (separate set) sit on SKY_FRIGATE_RINGS.

import { box, lathe, mirrorStations, ngon, prism, wing, type Mesh, type P2, type WingStation } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { ringWall } from '../s2/parts.ts';
import { M, scalePoly } from './common.ts';

const IVORY = M('livery_ivory', 0);
const KEEL = M('navy_hull', 0);
const BRASS = M('brass_bronze', 0);
const DARK = M('dark_metal', 0);
const GLASS = M('glass', 1);

export const SKY_FRIGATE_RINGS: [number, number][] = [[0, 31], [-10, -27], [10, -27]];

const PLAN: P2[] = [
  [-10, -50], [10, -50], [15, -44], [18, -30], [19, -10], [18.5, 12], [16, 26], [11, 38], [5, 47], [0, 51],
  [-5, 47], [-11, 38], [-16, 26], [-18.5, 12], [-19, -10], [-18, -30], [-15, -44],
];

const PYLON: WingStation[] = [
  { x: 0, le: 6, te: -6, t: 1.6 },
  { x: 30, le: 4, te: -3, t: 1.0 },
];

function pod(x: number, y: number, len: number): Mesh {
  const m: Mesh = [];
  m.push(...lathe([[y - len / 2, 2.0], [y - len / 2 + 2, 3.6], [y + len / 2 - 3, 3.8], [y + len / 2, 2.2]], 14, { ...M('steel', 0), cx: x, cz: 5.2 }));
  m.push(...lathe([[y + len / 2 - 6, 3.95], [y + len / 2 - 4.6, 3.95]], 14, { ...BRASS, cx: x, cz: 5.2 }));
  m.push(...box(x - 2, y - len / 2 - 1.2, x + 2, y - len / 2 + 0.2, 3.4, 7, M('glass', 2)));
  return m;
}

export function skyFrigateHull(): Mesh {
  const m: Mesh = [];
  // outrigger pylons and engine pods (fore pair and aft pair)
  for (const [py, span] of [[16, 29], [-26, 31]] as const) {
    const st = PYLON.map((s, i) => ({ ...s, x: i ? span : 0, le: s.le + py, te: s.te + py }));
    m.push(...wing(mirrorStations(st), 3.2, { ...KEEL, bias: 1, ridge: 0.4 }));
    for (const s of [-1, 1]) m.push(...pod(s * span, py, 20));
  }
  // keel, upper hull, deck
  // layered hull seen from above: dark navy keel band, ivory upper-hull band, brass rail, teak deck
  m.push(...prism(PLAN, 0, 5, { ...KEEL, topScale: [0.97, 0.985] }));
  m.push(...prism(scalePoly(PLAN, 0.88, 0.95), 5, 8.5, { ...IVORY, sideMat: M('livery_ivory', -1), topScale: [0.96, 0.98] }));
  m.push(...prism(scalePoly(PLAN, 0.72, 0.88), 8.5, 8.7, M('teak', 0)));
  m.push(...ringWall(scalePoly(PLAN, 0.75, 0.9), 0.9, 8.5, 9.6, BRASS));
  // armoured ram prow
  m.push(...prism([[-4.5, 41], [4.5, 41], [0, 50]], 8.5, 10, { ...BRASS, bias: 1, topScale: 0.8 }));
  // barbettes
  for (const [x, y] of SKY_FRIGATE_RINGS) m.push(...prism(ngon(x, y, 5.6, 5.6, 14), 8.5, 10.2, { ...IVORY, bias: 0 }));
  // citadel: two tiers, glazed bridge facing the bow, funnel-less vent block, mast
  m.push(...prism([[-12, -16], [12, -16], [13, 10], [8, 20], [-8, 20], [-13, 10]], 8.5, 14.5, { ...IVORY, sideMat: M('livery_ivory', -1), topScale: [0.9, 0.92] }));
  m.push(...prism([[-8, -10], [8, -10], [8.5, 8], [5, 14], [-5, 14], [-8.5, 8]], 14.5, 19.5, { ...IVORY, bias: 0, topScale: [0.88, 0.88] }));
  m.push(...box(-4.6, 11.4, 4.6, 12.8, 16, 19.2, GLASS));
  m.push(...box(-6, -8, 6, -2, 19.5, 21, M('navy_hull', 0)));
  for (const vx of [-3.6, 0, 3.6]) m.push(...box(vx - 1, -7.4, vx + 1, -2.6, 21, 21.6, DARK));
  m.push(...box(-0.7, 2, 0.7, 4, 19.5, 27, DARK));
  m.push(...box(-6, 2.4, 6, 3.4, 25, 26, DARK));
  // brass bands across the upper hull
  for (const by of [-40, 24]) m.push(...box(-13, by, 13, by + 1.6, 8.5, 9.2, BRASS));
  // stern fins
  for (const s of [-1, 1]) {
    m.push(...prism([[s * 6.8, -52], [s * 8.2, -52], [s * 8.4, -40], [s * 7.0, -40]], 8.5, 16, { ...KEEL, bias: 1, topScale: [0.7, 0.9] }));
  }
  return m;
}

/** Ivory twin-gun house on a brass ring, facing down. */
export function skyFrigateTurret(): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 4.6, 4.6, 14), 10, 10.8, BRASS));
  const house: P2[] = [[-4, -4], [4, -4], [4.4, 1.4], [2.6, 4.2], [-2.6, 4.2], [-4.4, 1.4]];
  m.push(...prism(house, 10.8, 14, { ...IVORY, sideMat: M('livery_ivory', -1), topScale: [0.78, 0.76], topShift: [0, -0.3] }));
  for (const s of [-1, 1]) m.push(...box(s * 1.5 - 0.6, 3.6, s * 1.5 + 0.6, 10.5, 12, 13, DARK));
  m.push(...box(-2.8, -3.2, -1, -1.4, 14, 14.6, M('livery_ivory', 1)));
  return m;
}

export const SKY_FRIGATE_SPEC: RenderSpec = {
  w: 84, h: 112, ax: 42, ay: 56, persp: 0.01, coverage: 7, edgeStep: 1.5, noCrease: ['glass'], contrast: 'punchy', maxColours: 16, shadowReach: 100,
};
export const SKY_FRIGATE_TURRET_SPEC: RenderSpec = { w: 24, h: 24, ax: 12, ay: 12, coverage: 7, contrast: 'punchy', maxColours: 12 };
