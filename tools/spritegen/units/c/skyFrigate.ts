// enemy_sky_frigate, Track L (v0.8 u3): the roster showpiece, a large flying warship ~76x104, bow DOWN (+y).
// Layered hull: dark navy keel, ivory upper hull and deck, brass deck-edge trim, two-tier citadel with a glazed
// bridge and mast, four engine pods on outrigger pylons with glowing nozzles, stern fins. Three 16-direction gun
// turrets (separate set) sit on SKY_FRIGATE_RINGS.

import { box, lathe, mirrorStations, ngon, prism, wing, type Mesh, type P2, type WingStation } from '../../mesh.ts';
import { OUTLINE_HEX, type Frame, type RenderSpec } from '../../render.ts';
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
  // q2: ivory pods (were mid steel: grey-on-grey on the citadel ground; also frees the steel ramp from the budget)
  m.push(...lathe([[y - len / 2, 2.0], [y - len / 2 + 2, 3.6], [y + len / 2 - 3, 3.8], [y + len / 2, 2.2]], 14, { ...IVORY, cx: x, cz: 5.2 }));
  m.push(...lathe([[y + len / 2 - 6, 3.95], [y + len / 2 - 4.6, 3.95]], 14, { ...BRASS, cx: x, cz: 5.2 }));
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
  // q2: the keel was a hairline; widen it into a dark band framing the ivory upper hull, darken the deck so the
  // ivory citadel and turrets stand on it, and run plank seams / a centre walkway so the deck is not a flat fill.
  m.push(...prism(scalePoly(PLAN, 1.06, 1.02), 0, 5, { ...KEEL, bias: -1, topScale: [0.94, 0.97] }));
  m.push(...prism(scalePoly(PLAN, 0.9, 0.95), 5, 8.5, { ...IVORY, bias: 1, sideMat: M('livery_ivory', 0), topScale: [0.95, 0.98] }));
  m.push(...prism(scalePoly(PLAN, 0.72, 0.88), 8.5, 8.7, M('teak', 1)));
  for (const sx of [-9, -5, 5, 9]) m.push(...box(sx - 0.45, -40, sx + 0.45, 38 - Math.abs(sx) * 1.4, 8.7, 8.8, M('teak', -1)));
  m.push(...ringWall(scalePoly(PLAN, 0.75, 0.9), 0.9, 8.5, 9.6, BRASS));
  // armoured ram prow
  m.push(...prism([[-4.5, 41], [4.5, 41], [0, 50]], 8.5, 10, { ...BRASS, bias: 1, topScale: 0.8 }));
  // barbettes
  // q2: dark navy barbettes (were ivory, the same value as the ivory turrets drawn on them)
  for (const [x, y] of SKY_FRIGATE_RINGS) m.push(...prism(ngon(x, y, 6.2, 6.2, 14), 8.5, 10.2, { ...KEEL, bias: -1 }));
  // citadel: two tiers, glazed bridge facing the bow, funnel-less vent block, mast
  m.push(...prism([[-12, -16], [12, -16], [13, 10], [8, 20], [-8, 20], [-13, 10]], 8.5, 14.5, { ...IVORY, sideMat: M('livery_ivory', -1), topScale: [0.9, 0.92] }));
  // q2: upper tier in navy so the citadel reads as two stacked masses, not one ivory slab
  m.push(...prism([[-8, -10], [8, -10], [8.5, 8], [5, 14], [-5, 14], [-8.5, 8]], 14.5, 19.5, { ...KEEL, bias: 1, topScale: [0.88, 0.88] }));
  m.push(...box(-6, -8, 6, -2, 19.5, 21, { ...IVORY, bias: 1 }));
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
  // f1: dark recessed bevel between the navy barbette and the brass ring
  m.push(...prism(ngon(0, 0, 5.6, 5.6, 16), 9.6, 10.1, M('dark_metal', -1)));
  m.push(...prism(ngon(0, 0, 4.6, 4.6, 14), 10, 10.8, BRASS));
  const house: P2[] = [[-4, -4], [4, -4], [4.4, 1.4], [2.6, 4.2], [-2.6, 4.2], [-4.4, 1.4]];
  // q2: dark navy gun house on the pale deck (was ivory on ivory), lit top bevel, long dark barrels
  m.push(...prism(house, 10.8, 14, { ...KEEL, bias: 1, sideMat: M('navy_hull', -1), topScale: [0.78, 0.76], topShift: [0, -0.3] }));
  // f1: barrels were 1.2 px: on the 45° frames they rasterised as a 1-px diagonal with no 4-neighbour, which the
  // renderer's jaggy pass deletes (bare circles on d02/d06/d10/d14). 1.9 px tubes with a lit steel top stay 4-connected
  // on every heading; the 1.3 px gap keeps the pair readable.
  for (const s of [-1, 1]) {
    m.push(...box(s * 1.6 - 0.95, 3.4, s * 1.6 + 0.95, 11, 11.6, 12.8, DARK));
    m.push(...box(s * 1.6 - 0.95, 9.6, s * 1.6 + 0.95, 11.4, 11.6, 13.2, M('steel', 1)));
  }
  m.push(...box(-2.8, -3.2, -1, -1.4, 14, 14.6, M('livery_ivory', 1)));
  return m;
}

export const SKY_FRIGATE_SPEC: RenderSpec = {
  w: 84, h: 112, ax: 42, ay: 56, persp: 0.01, coverage: 7, edgeStep: 1.5, noCrease: ['glass'], contrast: 'punchy', maxColours: 16, shadowReach: 100,
};
export const SKY_FRIGATE_TURRET_SPEC: RenderSpec = { w: 24, h: 24, ax: 12, ay: 12, coverage: 7, contrast: 'punchy', maxColours: 12 };

/**
 * q2: small details the 16-colour cap kept dropping (they are the rarest colours), stamped over the capped hull:
 * the glazed bridge on the front of the upper tier, the four engine nozzle glows and a few deck plank seams clear of
 * the barbettes and the citadel. Rendered alone with the hull spec, so they project the same way.
 */
export function skyFrigateDetail(): Mesh {
  const m: Mesh = [];
  m.push(...box(-4.4, 10.2, 4.4, 12.6, 19.5, 19.9, GLASS));
  for (const [py, span] of [[16, 29], [-26, 31]] as const) {
    for (const s of [-1, 1]) {
      m.push(...box(s * span - 2.2, py - 12.4, s * span + 2.2, py - 10.2, 4.0, 6.6, M('glass', 2)));
      m.push(...lathe([[py + 6.6, 3.9], [py + 9.2, 3.2], [py + 10.4, 1.8]], 14, { ...M('livery_red', 0), cx: s * span, cz: 5.2 })); // red nose caps
    }
  }
  for (const sx of [-7, 7]) m.push(...box(sx - 0.45, 21.5, sx + 0.45, 35, 8.7, 8.8, M('teak', -1)));
  for (const sx of [-2.2, 2.2]) m.push(...box(sx - 0.45, -43, sx + 0.45, -17.5, 8.7, 8.8, M('teak', -1)));
  return m;
}

/** Copy every non-outline opaque pixel of `detail` onto opaque pixels of `base`. */
export function stampOver(base: Frame, detail: Frame): Frame {
  const rgba = Uint8Array.from(base.rgba);
  const out = OUTLINE_HEX.toLowerCase();
  for (let i = 0; i < base.w * base.h; i++) {
    const j = i * 4;
    if (!detail.rgba[j + 3] || !rgba[j + 3]) continue;
    const hex = '#' + [0, 1, 2].map((k) => detail.rgba[j + k]!.toString(16).padStart(2, '0')).join('');
    if (hex === out) continue;
    rgba.set(detail.rgba.subarray(j, j + 3), j);
  }
  return { ...base, rgba };
}
