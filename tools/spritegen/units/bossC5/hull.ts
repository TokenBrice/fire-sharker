// Classic Stage 5 boss `boss_c5_hover_tank`, v0.8 wave 3 b5 rebuild: a giant armoured hovercraft fortress seen from
// above, riding a black rubber skirt on an air cushion. Track L geometry with oblique lift `O`: every roof is placed by
// its SCREEN position, so the sim sockets land exactly where the sim puts them.
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/classic/bosses/c5HoverTank.ts):
//   core (0,2) r18 · shield pods (±34,4) r14, gliding out to (±62,4) on the slide cycle.
// The pods glide in two deep slide channels cut across the deck (y -13..21), so at every point of their travel they
// sit on the hull, never in the air. The core is the dominant heavy turret (its twin long guns are the sim's twin
// needle streams), the pods carry the aimed 5-way fan launchers.
// Levels (z, model px): skirt 0..6 · fender 6..7.4 · deck 10 · channel floor 6.5 · fan ducts 13.5 · glacis 13.5 ·
// core barbette 14 · bridge 21 / cab 26.

import type { Mesh, P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import {
  BN, BN_LT, OR, RB, RB_DK, RB_LT, ST, ST_DK, ST_LT,
  O, at, disc, inflate, line, loft, mirrorOutline, sbox, slab,
} from './lib.ts';

export const DECK_Z = 10;
/** Raised engine deck (aft of the slide channels) carrying the fans and the bridge. */
export const ENGINE_Z = 12.5;
export const CHANNEL_Z = 6.5;
export const BARBETTE_Z = 14;
/** Slide channels (screen y range) the shield pods glide along. */
export const CHANNEL_Y: readonly [number, number] = [-13, 21];
/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, 2],
  pods: [[-34, 4], [34, 4]],
  /** Peak glide offset of each pod (sim `slidePx`). */
  podSlide: 28,
} as const;

export type Variant = 'A' | 'B';

/** Lift fans (render-only blades spin in the ducts): [x, y, duct radius]. */
export const FANS: Record<Variant, readonly (readonly [number, number, number])[]> = {
  A: [[-50, -38, 17], [50, -38, 17]],
  B: [[-30, -58, 16], [30, -58, 16]],
};
/** Render-only secondary twin mounts on the glacis plates. */
export const SECONDARIES: readonly (readonly [number, number, -1 | 1])[] = [[-50, 40, -1], [50, 40, 1]];
/** Ground shadow offset of the hovering hull (screen px, lower-right), same as the runtime rig. */
export const HOVER_SHADOW = [18, 24] as const;
/** Rear jet nozzles (exhaust flicker). */
export const NOZZLES: readonly (readonly [number, number])[] = [[-27, -66], [27, -66]];
/** Bridge cab roof (lamps, mast). */
export const BRIDGE = [0, -46] as const;
/** Radar dome (starboard of the spine). */
export const RADAR = [22, -24] as const;

/** Deck-edge outline (screen px). A: broad octagonal fortress; B: long arrowhead (study only). */
export function deckOutline(v: Variant = 'A'): P2[] {
  if (v === 'B') {
    return mirrorOutline([
      [0, -80], [36, -80], [56, -68], [64, -44], [66, 30], [58, 54], [34, 76], [12, 86], [0, 88],
    ]);
  }
  return mirrorOutline([
    [0, -64], [50, -64], [66, -57], [76, -44], [80, -26], [80, 28], [75, 44], [62, 57], [36, 67], [14, 71], [0, 72],
  ]);
}

/** Sutherland–Hodgman clip of a closed polygon against y <= c (keep = 'north') or y >= c ('south'). */
export function clipY(poly: readonly P2[], c: number, keep: 'north' | 'south'): P2[] {
  const inside = (p: P2) => (keep === 'north' ? p[1] <= c : p[1] >= c);
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      const t = (c - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * t, c]);
    }
  }
  return out;
}

/** Screen outline -> model outline at height z (oblique: a slab built from it keeps its roof on the screen coords). */
const lift = (poly: readonly P2[], z: number): P2[] => poly.map(([x, y]) => [x, y + z * O] as P2);

/** The skirt + fender + hull wall stack (shared by the hull and the wreck). */
export function skirtMesh(v: Variant = 'A'): Mesh {
  const m: Mesh = [];
  const deck = deckOutline(v);
  // black rubber skirt bag: bulging out from the ground to its crest, then curling in under the fender
  m.push(...loft(lift(inflate(deck, 11), 0), lift(inflate(deck, 12.5), 2.8), 0, 2.8, RB));
  m.push(...loft(lift(inflate(deck, 12.5), 2.8), lift(inflate(deck, 6), 6.2), 2.8, 6.2, RB_LT));
  // bone-white fender rail: the bright rim between the skirt and the hull
  m.push(...loft(lift(inflate(deck, 6), 6.2), lift(inflate(deck, 4.2), 7.4), 6.2, 7.4, BN_LT));
  // blue-grey hull wall flaring up to the deck edge
  m.push(...loft(lift(inflate(deck, 3.2), 7.4), lift(deck, DECK_Z - 0.05), 7.4, DECK_Z - 0.05, ST));
  return m;
}

export function hullMesh(v: Variant = 'A'): Mesh {
  const m: Mesh = [];
  const Z = DECK_Z;
  const deck = deckOutline(v);
  m.push(...skirtMesh(v));

  if (v === 'B') {
    m.push(...slab(deck, Z - 0.6, Z, ST));
    m.push(...disc(0, 2, 24, Z, BARBETTE_Z, BN, { ts: 0.97, side: ST_DK }, 28));
    m.push(...sbox(-34, -40, -6, -16, Z, 22, BN, { side: ST_DK, ts: [0.95, 0.9] }));
    m.push(...sbox(-28, -36, -12, -22, 22, 27, BN_LT, { side: ST_DK }));
    for (const [x, y, r] of FANS.B) fan(m, x, y, r);
    return m;
  }

  // ── A. Deck: blue-grey, cut by the two slide channels (the pods glide in them)
  const [c0, c1] = CHANNEL_Y;
  // raised engine deck aft of the channels (one step up: a lit bevel on its north-west rim, its south wall drops into
  // the channel shadow)
  m.push(...slab(clipY(deck, c0, 'north'), Z - 0.6, ENGINE_Z, ST, { ts: [0.985, 0.98] }));
  m.push(...slab(clipY(deck, c1, 'south'), Z - 0.6, Z, ST_DK));
  m.push(...sbox(-21, c0 - 0.5, 21, c1 + 0.5, Z - 0.6, Z, ST_DK));
  // channel floors (deep black wells) with two lit slide rails each
  for (const s of [-1, 1] as const) {
    const x0 = s < 0 ? -82 : 21, x1 = s < 0 ? -21 : 82;
    m.push(...sbox(x0, c0, x1, c1, CHANNEL_Z - 0.5, CHANNEL_Z, RB_DK));
    for (const ry of [c0 + 6, c1 - 6]) m.push(...sbox(x0 + (s < 0 ? 2 : 0), ry - 1, x1 - (s > 0 ? 2 : 0), ry + 1, CHANNEL_Z, CHANNEL_Z + 1.2, ST_LT));
  }

  // ── B. Bow glacis: two big bone-white armour plates carrying the secondary mounts, steel gun trough between them
  for (const s of [-1, 1] as const) {
    const plate: P2[] = [[24, 25], [71, 25], [76, 31], [72, 44], [60, 55], [35, 63], [24, 57]];
    const p = s > 0 ? plate : plate.map(([x, y]) => [-x, y] as P2).reverse();
    m.push(...slab(p, Z, Z + 3.5, BN, { ts: 0.97, side: ST_DK }));
    // signal-orange chevron band across the plate
    const chev: P2[] = [[27, 46], [56, 30], [64, 30], [31, 54]];
    const c = s > 0 ? chev : chev.map(([x, y]) => [-x, y] as P2).reverse();
    m.push(...slab(c, Z + 3.5, Z + 3.8, OR));
  }
  m.push(...sbox(-8, 22, 8, 50, Z - 0.7, Z - 0.3, RB)); // gun trough under the long barrels
  // two big raised steel armour panels flanking the trough (lit bevels, a hard shadow into the trough)
  for (const s of [-1, 1] as const) {
    const pnl: P2[] = [[10, 26], [21, 26], [21, 58], [10, 63]];
    m.push(...slab(s > 0 ? pnl : pnl.map(([x, y]) => [-x, y] as P2).reverse(), Z, Z + 1.8, ST, { ts: 0.9 }));
  }

  // ── C. Core barbette: armoured ring the heavy turret (core sprite) sits on
  m.push(...disc(0, 2, 25, Z, BARBETTE_Z, BN, { ts: 0.97, side: ST_DK }, 32));
  m.push(...disc(0, 2, 21, BARBETTE_Z, BARBETTE_Z + 0.3, RB, {}, 28));

  // ── D. Lift fans at the rear corners (blades are render-only overlay frames)
  for (const [x, y, r] of FANS.A) fan(m, x, y, r, ENGINE_Z);

  // ── E. Command bridge: the tallest mass, a stepped bone-white block between the fans (long shadow lower-right)
  m.push(...slab([[-19, -64], [19, -64], [23, -59], [23, -32], [17, -27], [-17, -27], [-23, -32], [-23, -59]], ENGINE_Z, 22, BN, { side: ST_DK, ts: [0.96, 0.95] }));
  m.push(...slab([[-13, -60], [13, -60], [15, -57], [15, -40], [-15, -40], [-15, -57]], 22, 28, BN_LT, { side: ST_DK }));
  m.push(...sbox(-3, -56, 3, -51, 28, 35, ST_LT)); // sensor mast stub
  // spine: armoured trunk from the bridge to the barbette
  m.push(...sbox(-9, -27, 9, -17, Z, ENGINE_Z + 1.5, ST_LT, { ts: [0.9, 0.8] }));

  // starboard radar dome on a stub plinth beside the spine (asymmetry; a second, lower roof level)
  m.push(...disc(RADAR[0], RADAR[1], 6.5, ENGINE_Z, ENGINE_Z + 3, ST_DK, { ts: 0.9 }, 16));
  m.push(...disc(RADAR[0], RADAR[1], 5.2, ENGINE_Z + 3, ENGINE_Z + 6.5, BN_LT, { ts: 0.55 }, 16));

  // ── F. Rear jet nozzles (exhaust flicker is an overlay)
  for (const [x, y] of NOZZLES) {
    m.push(...sbox(x - 7, y, x + 7, y + 8, Z - 4, Z + 1, ST_DK, { ts: [0.9, 1] }));
    m.push(...sbox(x - 5, y - 1, x + 5, y + 1, Z - 3, Z - 0.5, RB));
  }

  // ── G. Secondary mount rings on the glacis plates, small radar dome
  for (const [x, y] of SECONDARIES) m.push(...disc(x, y, 7.5, Z + 3.5, Z + 4.5, RB_LT, {}, 14));
  return m;
}

function fan(m: Mesh, x: number, y: number, r: number, Z = DECK_Z): void {
  m.push(...disc(x, y, r + 1.5, Z, Z + 3.5, BN, { ts: 0.96, side: ST_DK }, 28)); // duct collar
  m.push(...disc(x, y, r - 0.6, Z + 3.5, Z + 3.7, OR, {}, 28)); // signal-orange duct lip
  m.push(...disc(x, y, r - 2.6, Z + 3.7, Z + 3.8, RB_DK, {}, 24)); // the dark intake well
}

export function hullDecals(v: Variant = 'A'): Decal[] {
  const d: Decal[] = [];
  if (v !== 'A') return d;
  // bridge visor: a dark glazing band across the cab's south face, lit sill
  d.push(line(-13, -39, 13, -39, 25, 'dark_metal', 0));
  d.push(line(-12, -38, 12, -38, 24.6, 'dark_metal', 1));
  // orange band across the bridge roof
  d.push(line(-14, -46, 14, -46, 28.01, 'livery_orange', 2));
  d.push(line(-14, -45, 14, -45, 28.01, 'livery_orange', 2));
  // skirt segment seams (sparse, every 9 px around the bag)
  const sk = inflate(deckOutline('A'), 11.6);
  for (let i = 0; i < sk.length; i++) {
    const a = sk[i]!, b = sk[(i + 1) % sk.length]!;
    const n = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 9);
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1);
      d.push({ at: at(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 2.8), on: 'dark_metal', px: [[0, 0, 'dark_metal', 0]] });
    }
  }
  return d;
}

export const HULL_SPEC: RenderSpec = {
  w: 192, h: 178, ax: 96, ay: 86,
  coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 200, contrast: 'punchy', maxColours: 32,
  noCrease: ['livery_orange'],
};
export const HULL_SPEC_B: RenderSpec = { ...HULL_SPEC, w: 160, h: 196, ax: 80, ay: 100 };
