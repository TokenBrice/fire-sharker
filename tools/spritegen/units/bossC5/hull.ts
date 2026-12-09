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
import type { Decal, Frame, RenderSpec } from '../../render.ts';
import {
  BN, BN_DK, BN_LT, OR, RB, RB_DK, RB_LT, ST, ST_DK, ST_LT,
  O, disc, hash, inPoly, inflate, line, loft, mirrorOutline, rampAt, sbox, setPx, slab,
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
/** Bridge cab roof centre (offset to port for an asymmetric deck rig; lamps & mast sit here). */
export const BRIDGE = [-11, -47] as const;
/** Starboard-aft radar tower pedestal (clear of both the HUD top edge and the deck recovery crane). */
export const RADAR = [26, -49] as const;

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
  // raised engine deck aft of the channels (stepped up with lit NW bevel, casting a hard shadow into the channel)
  m.push(...slab(clipY(deck, c0, 'north'), Z - 0.6, ENGINE_Z, ST, { ts: [0.985, 0.98] }));
  m.push(...slab(clipY(deck, c1, 'south'), Z - 0.6, Z, ST_DK));
  m.push(...sbox(-21, c0 - 0.5, 21, c1 + 0.5, Z - 0.6, Z, ST_DK));
  // stepped armored coaming lips bordering the slide channels (north & south edges)
  for (const s of [-1, 1] as const) {
    const x0 = s < 0 ? -78 : 22, x1 = s < 0 ? -22 : 78;
    m.push(...sbox(x0, c0 - 3, x1, c0, ENGINE_Z, ENGINE_Z + 1.4, ST_LT, { side: ST_DK }));
    m.push(...sbox(x0, c1, x1, c1 + 2.6, Z, Z + 1.4, ST, { side: ST_DK }));
  }
  // channel floors (deep black wells) with two lit slide rails each
  for (const s of [-1, 1] as const) {
    const x0 = s < 0 ? -82 : 21, x1 = s < 0 ? -21 : 82;
    m.push(...sbox(x0, c0, x1, c1, CHANNEL_Z - 0.5, CHANNEL_Z, RB_DK));
    for (const ry of [c0 + 6, c1 - 6]) m.push(...sbox(x0 + (s < 0 ? 2 : 0), ry - 1, x1 - (s > 0 ? 2 : 0), ry + 1, CHANNEL_Z, CHANNEL_Z + 1.2, ST_LT));
  }

  // ── B. Bow glacis: darkened warm-tan armour plates (1 step down from bright cream) carrying recessed turret aprons
  for (const s of [-1, 1] as const) {
    const plate: P2[] = [[24, 25], [71, 25], [76, 31], [72, 44], [60, 55], [35, 63], [24, 57]];
    const p = s > 0 ? plate : plate.map(([x, y]) => [-x, y] as P2).reverse();
    m.push(...slab(p, Z, Z + 3.5, BN_DK, { ts: 0.96, side: ST_DK }));
    // asymmetric signal-orange recognition markings: bold swept chevron on port, twin tactical bars on starboard
    if (s < 0) {
      const chev: P2[] = [[-27, 46], [-56, 30], [-64, 30], [-31, 54]];
      m.push(...slab(chev.reverse(), Z + 3.5, Z + 3.8, OR));
    } else {
      m.push(...slab([[28, 49], [56, 33], [61, 33], [32, 53]], Z + 3.5, Z + 3.8, OR));
      m.push(...slab([[36, 56], [62, 40], [66, 42], [41, 58]], Z + 3.5, Z + 3.8, OR));
    }
  }
  // asymmetric bow deck fittings: port bolted ammo-feed locker + louver vents; starboard low inspection hatch & conduit
  m.push(...sbox(-72, 27, -61, 34, Z + 3.5, Z + 6.4, ST, { side: ST_DK, ts: [0.9, 0.88] }));
  m.push(...sbox(-70, 29, -63, 32, Z + 6.4, Z + 6.8, RB_DK));
  m.push(...sbox(59, 50, 68, 55, Z + 3.5, Z + 5.2, ST_DK, { side: RB }));
  // gun trough under the long barrels, flanked by asymmetric stepped armour housings (casting hard shadows)
  m.push(...sbox(-8, 22, 8, 50, Z - 0.7, Z - 0.3, RB));
  // port rib: taller two-step armored munitions housing with cooling louver cap
  m.push(...slab([[-21, 26], [-10, 26], [-10, 63], [-21, 58]], Z, Z + 2.6, ST, { ts: 0.9, side: ST_DK }));
  m.push(...sbox(-19, 30, -12, 46, Z + 2.6, Z + 5.0, ST_LT, { side: ST_DK, ts: [0.9, 0.92] }));
  for (const vy of [33, 37, 41]) m.push(...sbox(-18, vy, -13, vy + 1.6, Z + 5.0, Z + 5.3, RB_DK));
  // starboard rib: lower sloped steel deflector with raised forward bolt block and conduit pipe
  m.push(...slab([[10, 26], [21, 26], [21, 58], [10, 63]], Z, Z + 1.8, ST, { ts: 0.9, side: ST_DK }));
  m.push(...sbox(12, 47, 19, 57, Z + 1.8, Z + 3.6, BN_DK, { side: ST_DK }));
  m.push(...sbox(14, 27, 16.5, 47, Z + 1.8, Z + 2.8, RB_LT));

  // ── C. Core barbette: heavy stepped steel & recessed dark ring the core turret sits in
  m.push(...disc(0, 2, 26, Z, BARBETTE_Z - 1.5, ST_DK, { ts: 0.96, side: RB_DK }, 32));
  m.push(...disc(0, 2, 24, BARBETTE_Z - 1.5, BARBETTE_Z, BN_DK, { ts: 0.96, side: ST_DK }, 32));
  m.push(...disc(0, 2, 21, BARBETTE_Z, BARBETTE_Z + 0.3, RB_DK, {}, 28));

  // ── D. Lift fans at the rear corners + stepped radiator bulkheads wrapping their flanks (asymmetric levels + shadows)
  for (const [x, y, r] of FANS.A) fan(m, x, y, r, ENGINE_Z);
  // port outer flank: stepped louvered cooling bulkhead casting a crisp 45° shadow toward the channel
  m.push(...sbox(-75, -52, -68, -22, ENGINE_Z, ENGINE_Z + 3.4, ST, { side: ST_DK }));
  m.push(...sbox(-75, -23, -64, -15, ENGINE_Z, ENGINE_Z + 2.4, ST_DK, { side: RB }));
  // starboard outer flank: lower stepped hydraulics bay + conduit
  m.push(...sbox(68, -48, 75, -26, ENGINE_Z, ENGINE_Z + 2.4, ST_DK, { side: RB }));
  m.push(...sbox(65, -24, 75, -16, ENGINE_Z, ENGINE_Z + 3.2, ST, { side: ST_DK }));

  // ── E. Asymmetric Deck Rig: port-offset 3-tier command bridge + tall sensor mast, starboard-aft radar tower &
  //       exhaust stack, and dedicated starboard deck recovery crane — zero overlap, long 45° lower-right shadows.
  const [bx, by] = BRIDGE;
  // tier 1: dark gunmetal-steel command bunker base (strong material step against the upper tan cab)
  m.push(...slab([[bx - 16, by - 16], [bx + 15, by - 16], [bx + 18, by - 11], [bx + 18, by + 16], [bx + 13, by + 20], [bx - 13, by + 20], [bx - 18, by + 15], [bx - 18, by - 11]], ENGINE_Z, 20.5, ST, { side: ST_DK, ts: [0.95, 0.94] }));
  // cantilevered port observation wing + railing step
  m.push(...sbox(bx - 21, by - 6, bx - 14, by + 8, 18, 22.5, ST_LT, { side: ST_DK }));
  // tier 2: stepped warm-tan armored bridge cab (BN_DK: rich warm tone, crisp lit bevels, never flat pale cream)
  m.push(...slab([[bx - 12, by - 13], [bx + 11, by - 13], [bx + 13, by - 9], [bx + 13, by + 8], [bx - 12, by + 8]], 20.5, 28, BN_DK, { side: ST_DK, ts: [0.95, 0.94] }));
  // tier 3: tall offset sensor mast + cross-yardarm lattice on the bridge roof (casts a long diagonal shadow)
  m.push(...sbox(bx - 4, by - 10, bx + 2, by - 5, 28, 36.5, ST_LT, { side: ST_DK }));
  m.push(...sbox(bx - 10, by - 8.5, bx + 8, by - 6.5, 33.5, 35.5, ST, { side: RB }));
  // stepped armoured spine conduit linking bridge to core barbette
  m.push(...sbox(-13, -27, 4, -16, Z, ENGINE_Z + 2.6, ST_LT, { side: ST_DK, ts: [0.92, 0.85] }));
  m.push(...sbox(-9, -26, 0, -17, ENGINE_Z + 2.6, ENGINE_Z + 4.4, ST, { side: ST_DK }));

  // starboard rig: raised steel machinery plinth (x ∈ [10..31], y ∈ [-59..-22])
  m.push(...sbox(10, -59, 31, -22, ENGINE_Z, ENGINE_Z + 2.8, ST_DK, { side: RB }));
  // twin armoured exhaust manifold stack tucked behind the crane
  m.push(...disc(14, -50, 4.0, ENGINE_Z + 2.8, ENGINE_Z + 8.4, ST, { ts: 0.9, side: ST_DK }, 14));
  m.push(...disc(14, -50, 2.3, ENGINE_Z + 8.4, ENGINE_Z + 9.0, RB_DK, {}, 12));
  m.push(...sbox(6, -52, 13, -49, ENGINE_Z + 3.2, ENGINE_Z + 5.4, ST_LT, { side: ST_DK })); // bridge exhaust pipe
  // starboard-aft elevated radar tower & swept dome (visible below HUD at full health, clear of crane boom)
  m.push(...disc(RADAR[0], RADAR[1], 6.0, ENGINE_Z + 2.8, ENGINE_Z + 6.8, ST, { ts: 0.9, side: ST_DK }, 16));
  m.push(...disc(RADAR[0], RADAR[1], 4.5, ENGINE_Z + 6.8, ENGINE_Z + 10.8, BN, { ts: 0.52, side: ST_DK }, 16));
  // dedicated starboard deck recovery crane: rotary turret house + counterweight + long diagonal orange/steel jib
  m.push(...disc(17, -33, 5.4, ENGINE_Z + 2.8, ENGINE_Z + 7.2, ST, { ts: 0.9, side: ST_DK }, 16));
  m.push(...sbox(11, -38, 17, -30, ENGINE_Z + 6.8, ENGINE_Z + 10.0, ST_LT, { side: ST_DK })); // crane cab & counterweight
  const jib: P2[] = [[16, -34.5], [19.5, -31.5], [35.5, -18.5], [32.5, -15.5]];
  m.push(...slab(jib, ENGINE_Z + 9.0, ENGINE_Z + 12.2, OR, { side: ST_DK }));
  m.push(...slab([[17, -33.8], [18.8, -32.2], [33.5, -20.2], [32, -18.5]], ENGINE_Z + 12.2, ENGINE_Z + 12.9, ST_LT));
  m.push(...disc(34, -17, 2.4, ENGINE_Z + 7.5, ENGINE_Z + 12.0, RB_LT, { side: RB_DK }, 10)); // crane hoist head
  // recessed bow bumper tow-shackle lugs along the front steel apron
  for (const sx of [-28, 28]) m.push(...sbox(sx - 2.6, 62, sx + 2.6, 67, Z, Z + 1.6, ST_LT, { side: RB_DK }));

  // ── F. Rear jet nozzles (exhaust flicker is an overlay)
  for (const [x, y] of NOZZLES) {
    m.push(...sbox(x - 7, y, x + 7, y + 8, Z - 4, Z + 1, ST_DK, { ts: [0.9, 1] }));
    m.push(...sbox(x - 5, y - 1, x + 5, y + 1, Z - 3, Z - 0.5, RB));
  }

  // ── G. Deep dark recessed turret aprons (barbettes) on the bow glacis plates so secondary turrets sit anchored
  for (const [x, y] of SECONDARIES) {
    m.push(...disc(x, y, 10.6, Z + 3.5, Z + 4.6, ST_DK, { ts: 0.94, side: RB_DK }, 18));
    m.push(...disc(x, y, 8.6, Z + 4.6, Z + 4.9, RB_DK, {}, 16));
  }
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
  const [bx, by] = BRIDGE;
  // bridge visor: a dark glazing band across the offset cab's south face, lit sill
  d.push(line(bx - 11, by + 9, bx + 11, by + 9, 25, 'dark_metal', 0));
  d.push(line(bx - 10, by + 10, bx + 10, by + 10, 24.6, 'dark_metal', 1));
  // orange band across the offset bridge roof
  d.push(line(bx - 11, by - 1, bx + 11, by - 1, 28.01, 'livery_orange', 2));
  d.push(line(bx - 11, by, bx + 11, by, 28.01, 'livery_orange', 2));
  return d;
}

export const HULL_SPEC: RenderSpec = {
  w: 192, h: 178, ax: 96, ay: 86,
  coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 200, contrast: 'punchy', maxColours: 32,
  noCrease: ['livery_orange'],
};
export const HULL_SPEC_B: RenderSpec = { ...HULL_SPEC, w: 160, h: 196, ax: 80, ay: 100 };

/** Post-render armour & hover-skirt surface pass: adds plate seams, connected 2-px bolts/rivets, subtle grime on the
 *  broad blue-grey deck and bow glacis, and segmented vertical pleats + bolt flange + scuff grime on the rubber skirt,
 *  while preserving every 45° cast shadow and bright edge highlight. */
export function finishHoverHull(f: Frame, ax: number, ay: number): void {
  const deck = deckOutline('A');
  const innerSkirt = inflate(deck, 4.8);
  const outerFender = inflate(deck, 7.2);
  const src = Uint8Array.from(f.rgba);
  const snap: Frame = { ...f, rgba: src };

  // Precompute cumulative arc-length along the inflated skirt outline so finger pleats wrap seamlessly around all 360°
  const skirtRing = inflate(deck, 10);
  const segStart: number[] = [0];
  let totalPerim = 0;
  for (let i = 0; i < skirtRing.length; i++) {
    const a = skirtRing[i]!, b = skirtRing[(i + 1) % skirtRing.length]!;
    totalPerim += Math.hypot(b[0] - a[0], b[1] - a[1]);
    segStart.push(totalPerim);
  }
  const PLEATS = 64; // even integer count around the closed perimeter -> zero seam!
  const skirtArcAt = (px: number, py: number): number => {
    let bestD = Infinity, bestS = 0;
    for (let i = 0; i < skirtRing.length; i++) {
      const a = skirtRing[i]!, b = skirtRing[(i + 1) % skirtRing.length]!;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2)) : 0;
      const qx = a[0] + dx * t, qy = a[1] + dy * t;
      const d = (px - qx) * (px - qx) + (py - qy) * (py - qy);
      if (d < bestD) { bestD = d; bestS = segStart[i]! + t * Math.sqrt(len2); }
    }
    return bestS;
  };

  const inFan = (sx: number, sy: number): boolean => {
    for (const [fx, fy, fr] of FANS.A) {
      if (Math.hypot(sx - fx, sy - fy) <= fr + 3) return true;
    }
    return false;
  };
  const inChannel = (sy: number): boolean => sy >= CHANNEL_Y[0] - 3 && sy <= CHANNEL_Y[1] + 3;

  for (let y = 0; y < f.h; y++) {
    const sy = y - ay;
    for (let x = 0; x < f.w; x++) {
      const sx = x - ax;
      const r = rampAt(snap, x, y);
      if (!r) continue;
      const [mat, tone] = r;

      // 1. Rubber hover-skirt / cushion detailing (outside the bone fender rail):
      //    seamless arc-length vulcanized rubber finger-pleats around 360° + bolted clamp rim + lower scuff grime.
      if (mat === 'dark_metal' && !inPoly(innerSkirt, sx + 0.5, sy + 2.2)) {
        const pleatPhase = ((skirtArcAt(sx, sy + 2.2) / totalPerim) * PLEATS) % 1;
        const nearFender = inPoly(outerFender, sx + 0.5, sy + 2.5);
        if (nearFender) {
          // Bolted steel skirt-clamp flange under the fender: dark seam + occasional 2-px bolt heads
          if (pleatPhase < 0.24) setPx(f, x, y, 'dark_metal', 0);
          else if (pleatPhase > 0.55 && pleatPhase < 0.78 && tone >= 2) setPx(f, x, y, 'dark_metal', 2);
          else setPx(f, x, y, 'dark_metal', 1);
        } else {
          // Vulcanized rubber fingers: crisp dark_metal[0] vertical fold grooves + restrained dark_metal[1..2] body
          if (pleatPhase < 0.24) {
            setPx(f, x, y, 'dark_metal', 0);
          } else if (pleatPhase > 0.48 && pleatPhase < 0.72) {
            const litSide = sx + sy < 14;
            setPx(f, x, y, 'dark_metal', litSide ? 2 : 1);
          } else if (sy > 58 && hash(Math.floor(sx / 2), Math.floor(sy / 2), 31) < 0.34 && tone >= 1) {
            // Dust/scuff grime along the lower front cushion lip
            setPx(f, x, y, 'canvas_cream', 0);
          } else {
            setPx(f, x, y, 'dark_metal', 1);
          }
        }
        continue;
      }

      // 2. Armour deck plate seams, rivets & recessed deck grime on the blue-grey `steel` deck
      if (mat === 'steel' && inPoly(deck, sx + 0.5, sy + 0.5) && !inChannel(sy) && !inFan(sx, sy)) {
        const inShadow = tone <= 1;
        // Staggered armour plate grid (horizontal seams every 16 px, vertical every 22 px staggered)
        const rowIdx = Math.floor((sy + 72) / 16);
        const ly = ((sy + 72) % 16 + 16) % 16;
        const stag = (rowIdx & 1) * 11;
        const lx = ((sx + 88 + stag) % 22 + 22) % 22;

        const isSeam = (ly === 0 || lx === 0) && tone >= 2 && tone <= 3;
        if (isSeam) {
          setPx(f, x, y, 'steel', tone === 3 ? 1 : 1);
          continue;
        }
        // Subtle 2-px connected armour rivets tucked near plate corners (survives cleanOrphans!)
        if (!inShadow && tone === 3 && ly === 3 && (lx === 3 || lx === 4)) {
          const r0 = rampAt(snap, x - (lx - 3), y);
          const r1 = rampAt(snap, x - (lx - 3) + 1, y);
          if (r0 && r0[0] === 'steel' && r0[1] === 3 && r1 && r1[0] === 'steel' && r1[1] === 3) {
            setPx(f, x, y, 'steel', 1);
            continue;
          }
        }
        // Subtle oil/exhaust weathering hugging the fan collars & channel borders
        if (!inShadow && tone >= 2 && sy < -15 && sy > -60) {
          for (const [fx, fy, fr] of FANS.A) {
            const d = Math.hypot(sx - fx, sy - fy);
            if (d > fr + 1.5 && d < fr + 6 && (sx - fx) + (sy - fy) > 0 && hash(Math.floor(sx / 2), Math.floor(sy / 2), 41) < 0.5) {
              setPx(f, x, y, 'steel', Math.max(1, tone - 1));
              break;
            }
          }
        }
      }

      // 3. Glacis plate panel seams & bolts on the darkened warm-tan bow armour (`canvas_cream`)
      if (mat === 'canvas_cream' && sy >= 25 && sy <= 62 && Math.abs(sx) >= 24 && Math.abs(sx) <= 74) {
        const inShadow = tone <= 0;
        // Subtle recessed plate seam running diagonally/orthogonally across each bow cheek
        const isGlacisSeam = (sy === 42 || Math.abs(sx) === 38 || Math.abs(sx) === 62) && tone >= 1;
        if (isGlacisSeam) {
          // Keep clear of turret aprons
          let nearTurret = false;
          for (const [tx, ty] of SECONDARIES) if (Math.hypot(sx - tx, sy - ty) < 12) nearTurret = true;
          if (!nearTurret) {
            setPx(f, x, y, 'canvas_cream', Math.max(0, tone - 1));
            continue;
          }
        }
        // 2-px connected bolt pairs along the upper glacis lip (y = 28)
        if (!inShadow && tone >= 2 && sy === 28 && (Math.abs(sx) === 30 || Math.abs(sx) === 31 || Math.abs(sx) === 52 || Math.abs(sx) === 53)) {
          setPx(f, x, y, 'canvas_cream', 1);
        }
      }
    }
  }
}
