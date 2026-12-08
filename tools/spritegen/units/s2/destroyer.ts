// enemy_destroyer, Track L: ~40x96 hull, bow DOWN (+y). Light navy-grey hull, dark steel deck with 1 px railings,
// forward bridge tower, twin raked funnels with black caps, lifeboats in davits, torpedo tubes, depth-charge rails.
// Two deck turrets (16-direction set replacing enemy_destroyer_turret) on rings DESTROYER_RINGS.

import { box, lathe, ngon, prism, type MatOpts, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, bar, burnt, cylinder, fire, ringWall, scorch } from './parts.ts';

const HULL = M('naval_steel');
const DECK = M('ship_deck_warm');
const UP = M('ship_upper_pale');
const DARK = M('dark_metal');

export const DESTROYER_RINGS: readonly [number, number][] = [[0, 29], [0, -33]];

export const DESTROYER_DECK: P2[] = [
  [-10, -47], [10, -47], [14, -42], [17, -30], [18, -14], [18, 4], [17, 18], [14, 30], [9.5, 39], [4.5, 45], [0, 48],
  [-4.5, 45], [-9.5, 39], [-14, 30], [-17, 18], [-18, 4], [-18, -14], [-17, -30], [-14, -42],
];

/** f1: materials that make a hull read on the dark woven sea (units.json ramps). */
export const SHIP = {
  deck: M('ship_deck_warm'),
  upper: M('ship_upper_pale'),
  railLit: M('ship_upper_pale', 1),
  railShade: M('naval_steel', -1),
  boot: M('ship_boot_red'),
  foam: M('ship_foam', 1),
} as const;

/** Mitred outward offset of a simple polygon by `d` (either winding). */
export function offsetPoly(poly: readonly P2[], d: number): P2[] {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    area += a[0] * b[1] - b[0] * a[1];
  }
  const s = area > 0 ? 1 : -1; // outward normal sign for this winding (y down)
  const nrm = (a: P2, b: P2): P2 => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [(s * dy) / l, (-s * dx) / l];
  };
  return poly.map((p, i) => {
    const n0 = nrm(poly[(i + poly.length - 1) % poly.length]!, p), n1 = nrm(p, poly[(i + 1) % poly.length]!);
    let nx = n0[0] + n1[0], ny = n0[1] + n1[1];
    const l = Math.hypot(nx, ny) || 1;
    nx /= l; ny /= l;
    const k = Math.min(2, 1 / Math.max(0.5, nx * n1[0] + ny * n1[1]));
    return [p[0] + nx * d * k, p[1] + ny * d * k];
  });
}

/** Band between two offsets of `poly` along the edges selected by `keep` (edge midpoint), flat at z0..z1. */
export function band(poly: readonly P2[], d0: number, d1: (p: P2) => number, z0: number, z1: number, m: MatOpts, keep: (p: P2) => boolean = () => true): Mesh {
  const a = offsetPoly(poly, d0);
  const out: Mesh = [];
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    const mid: P2 = [(poly[i]![0] + poly[j]![0]) / 2, (poly[i]![1] + poly[j]![1]) / 2];
    if (!keep(mid)) continue;
    const wi = d1(poly[i]!), wj = d1(poly[j]!);
    if (wi <= d0 && wj <= d0) continue;
    const bi = offsetPoly(poly, Math.max(d0, wi))[i]!, bj = offsetPoly(poly, Math.max(d0, wj))[j]!;
    out.push(...prism([a[i]!, a[j]!, bj, bi], z0, z1, m));
  }
  return out;
}

/** Railing split by light: segments facing the key light (up / left) pale and bright, the others shaded steel. */
export function litRail(deck: readonly P2[], inset: number, z0: number, z1: number): Mesh {
  const inner = offsetPoly(deck, -inset);
  const out: Mesh = [];
  for (let i = 0; i < deck.length; i++) {
    const j = (i + 1) % deck.length;
    const mx = (deck[i]![0] + deck[j]![0]) / 2, my = (deck[i]![1] + deck[j]![1]) / 2;
    const lit = mx * 0.8 + my * 0.35 < 0 || my < -Math.abs(mx) * 1.5;
    out.push(...prism([deck[i]!, deck[j]!, inner[j]!, inner[i]!], z0, z1, lit ? SHIP.railLit : SHIP.railShade));
  }
  return out;
}

/** Red boot-topping stripe (1 px proud of the deck line) and a bright bow wave curling back along the forward flanks. */
export function waterline(deck: readonly P2[], bowFrom: number, bowTip: number, foamW = 1.4): Mesh {
  const span = bowTip - bowFrom;
  return [
    ...band(deck, 0, () => 1.1, 0, 1.2, SHIP.boot),
    ...band(deck, 1.1, (p) => (p[1] <= bowFrom ? 0 : 1.1 + foamW * Math.min(1, (p[1] - bowFrom) / (span * 0.45)) * (p[1] > bowTip - span * 0.12 ? 0.6 : 1)), 0, 0.2, SHIP.foam, (p) => p[1] > bowFrom),
  ];
}

/** Broken foam wash all round a sinking hull (wrecks): it frames the dark hulk on the dark sea. */
export function wash(deck: readonly P2[], gap = 5): Mesh {
  let k = 0;
  return band(deck, 0.6, () => 2, 0, 0.2, SHIP.foam, () => (k++ % gap) !== gap - 1);
}

export function shipHull(deck: readonly P2[], height: number, deckMat: { mat: string; bias?: number }): Mesh {
  const m: Mesh = [];
  const water = deck.map(([x, y]): P2 => [x * 0.9, y * 0.98]);
  m.push(...prism(water, 0, height, { ...HULL, bias: 0, sideMat: M('naval_steel', -1), topScale: [1 / 0.9, 1 / 0.98] }));
  m.push(...prism(deck.map(([x, y]): P2 => [x * 0.94, y * 0.97]), height, height + 0.2, deckMat));
  // f1: 1 px railing on the deck edge, pale and lit on the sunward side, shaded steel on the other
  m.push(...litRail(deck, 0.8, height, height + 1.4));
  return m;
}

/** Lifeboat on davits: white-ish hull with a dark cover line. */
export function lifeboat(x: number, y: number, z: number, len = 6): Mesh {
  return [
    ...prism(ngon(x, y, 1.4, len / 2, 10), z, z + 1.6, { ...M('navy_grey', 2), topScale: 0.7 }),
    ...box(x - 0.4, y - len / 2 + 1, x + 0.4, y + len / 2 - 1, z + 1.6, z + 1.8, M('teak')),
  ];
}

export function destroyerHull(): Mesh {
  const m: Mesh = [];
  const H = 4;
  m.push(...waterline(DESTROYER_DECK, 16, 48, 2.2));
  m.push(...shipHull(DESTROYER_DECK, H, DECK));
  // bow: anchor chains and capstans, breakwater
  m.push(...bar([-6, 36], [6, 36], 1, H, H + 1.6, UP));
  m.push(...cylinder(-2.5, 41, 1.2, H, H + 1.2, DARK, 8));
  m.push(...cylinder(2.5, 41, 1.2, H, H + 1.2, DARK, 8));
  // forward turret barbette
  m.push(...cylinder(DESTROYER_RINGS[0]![0], DESTROYER_RINGS[0]![1], 6, H, H + 1, HULL, 14));
  // bridge tower: taller stepped block with dark window band and a lattice mast (throws long cast shadow onto deck)
  const bridge: P2[] = [[-8.5, 8.5], [8.5, 8.5], [9.5, 16], [6.5, 21.5], [-6.5, 21.5], [-9.5, 16]];
  m.push(...prism(bridge, H, H + 6.5, { ...UP, bias: 0, sideMat: M('ship_upper_pale', -1), topScale: [0.92, 0.9] }));
  m.push(...prism([[-6.2, 10.5], [6.2, 10.5], [6.8, 16], [4.6, 19.2], [-4.6, 19.2], [-6.8, 16]], H + 6.5, H + 10.4, { ...UP, bias: 0, sideMat: M('ship_upper_pale', -1), topScale: [0.9, 0.88] }));
  m.push(...box(-4.6, 18.2, 4.6, 19.4, H + 7.6, H + 9.6, M('glass', 1)));
  m.push(...cylinder(0, 13, 2.2, H + 10.4, H + 12.2, M('ship_upper_pale', 0), 10));
  m.push(...box(-0.6, 5.5, 0.6, 8.8, H, H + 15.5, DARK));
  m.push(...box(-6.8, 6.5, 6.8, 7.6, H + 13.5, H + 14.4, DARK));
  // deck seam ribs, longitudinal walkways & transverse blast screens for crisp naval architecture
  for (const sy of [23, -15, -39]) m.push(...box(-13, sy, 13, sy + 0.9, H + 0.2, H + 0.7, M('ship_deck_warm', -2)));
  for (const sx of [-9.5, 9.5]) m.push(...box(sx - 0.6, -24, sx + 0.6, 6, H + 0.2, H + 0.8, M('ship_deck_warm', -2)));
  // twin raked funnels with crisp sunlit steel casings & tight dark exhaust mouths
  for (const fy of [0, -11]) {
    m.push(...prism(ngon(0, fy, 3.7, 4.5, 12), H, H + 9.6, { ...M('ship_upper_pale', 0), sideMat: M('ship_upper_pale', -1), topScale: 0.9, topShift: [0, -0.8] }));
    m.push(...prism(ngon(0, fy - 0.8, 2.0, 2.5, 10), H + 9.6, H + 10.3, DARK));
  }
  m.push(...box(-3.2, -6.5, 3.2, -4.2, H, H + 4.4, { ...UP, bias: 0 }));
  // lifeboats on both beams, torpedo tube mounts on the centreline aft
  for (const s of [-1, 1]) m.push(...lifeboat(s * 13, -4, H + 0.5, 8));
  for (const ty of [-19, -25]) {
    m.push(...cylinder(0, ty, 2.4, H, H + 1.8, HULL, 10));
    m.push(...box(-5.5, ty - 0.9, 5.5, ty + 0.9, H + 1.4, H + 3.0, { ...DARK, bias: 1 }));
  }
  // aft deckhouse, rear barbette, depth-charge rails and stern flagstaff
  m.push(...box(-6.5, -29, 6.5, -21, H, H + 4.8, { ...UP, bias: 0, sideMat: M('ship_upper_pale', -1), topScale: [0.9, 0.86] }));
  m.push(...cylinder(DESTROYER_RINGS[1]![0], DESTROYER_RINGS[1]![1], 6, H, H + 1.4, HULL, 14));
  for (const s of [-1, 1]) m.push(...bar([s * 6, -41], [s * 7, -46], 1.2, H, H + 1.8, DARK));
  // hull number marking on the bow deck
  m.push(...box(-2, 31.5, 2, 33, H + 0.2, H + 0.5, M('ship_upper_pale', 1)));
  return m;
}

/** Destroyer gun house: rounded front, flat back, single long barrel. Facing down. */
export function destroyerTurret(): Mesh {
  const m: Mesh = [];
  const house: P2[] = [[-4.8, -4.8], [4.8, -4.8], [5.2, 1.5], [3.2, 4.8], [-3.2, 4.8], [-5.2, 1.5]];
  m.push(...prism(house, 5, 9.0, { ...M('ship_upper_pale', 0), sideMat: M('ship_upper_pale', -1), topScale: [0.8, 0.78], topShift: [0, -0.3] }));
  m.push(...lathe([[4, 1.1], [12, 1.1]], 10, { ...M('ship_upper_pale', -1), cz: 7.2 }));
  m.push(...lathe([[12, 1.5], [13.2, 1.5]], 10, { ...DARK, cz: 7.2 }));
  m.push(...box(-3, -4, -1, -2, 9.0, 9.8, M('ship_upper_pale', 1)));
  return m;
}

export const DESTROYER_SPEC: RenderSpec = { w: 44, h: 100, ax: 22, ay: 50, coverage: 7, edgeStep: 1.4, noCrease: ['glass'], contrast: 'punchy' };
export const DESTROYER_TURRET_SPEC: RenderSpec = { w: 30, h: 30, ax: 15, ay: 15, coverage: 7, contrast: 'punchy' };

/** Wreck: broken-backed, stern half listing, superstructure gutted, fires amidships. */
export function destroyerWreck(): { mesh: Mesh; decals: Decal[] } {
  // f1: charred warm deck (still mid-value), no boot stripe / bow wave, and a broken foam wash framing the hulk
  const body = destroyerHull().filter((t) => t.mat !== 'ship_foam' && t.mat !== 'ship_boot_red');
  const hull = [...burnt(body, ['naval_steel', 'ship_deck_warm'], 5, (t) => t.p[0][2] > 6 && Math.abs(t.p[0][1] + 5) < 10), ...wash(DESTROYER_DECK)];
  const broken = hull.map((t) => ({
    ...t,
    p: t.p.map((p) => (p[1] < -8 ? [p[0] + (p[1] + 8) * 0.08, p[1] - 2, p[2] - 1 + p[0] * 0.12] : p)) as typeof t.p,
  }));
  const decals: Decal[] = [
    scorch([0, -4, 4.2], 'dark_metal', 3), scorch([-4, 20, 6], 'dark_metal', 2), fire([0, -6, 5], true), fire([3, 14, 9]), fire([-3, -26, 5]),
  ];
  return { mesh: broken, decals };
}
