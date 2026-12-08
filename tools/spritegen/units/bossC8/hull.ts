// Classic Stage 8 boss `boss_c8_carrier`, v0.8 b8 rebuild: an enormous fleet aircraft carrier seen from above, bow up
// (she steams north against the scrolling sea; her wake trails toward the player). Track L geometry with the oblique
// lift `O` shared with the Stage 2/3 bosses: every roof is placed by its SCREEN position, so sim sockets stay exact.
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/classic/bosses/c8Carrier.ts):
//   core (0,2) r17 · four pop-up "hatch" silos (±46,±58) r13 -> here: four aircraft elevators carrying AA batteries.
// Levels (z, model px): waterline 0 · gallery sponsons 6-8 · flight deck 10 · island 20/28/34 · funnel 46 · mast 52.
// The island stands on a port sponson so its long hard shadow falls to the lower-right ACROSS the pale flight deck;
// that asymmetry is the silhouette. Tall structures stay clear of every socket (parts always draw over the hull).

import type { Mesh, P2 } from '../../mesh.ts';
import { CASTER, type Decal, type RenderSpec } from '../../render.ts';
import { O, at, disc, inflate, line, mirrorOutline, oval, sbox, slab } from '../bossC3/lib.ts';

export const Z = 10;
/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, 2],
  lifts: [[-46, -58], [46, -58], [-46, 58], [46, 58]],
} as const;
/** Elevator platform half-size (the well is 2 px wider each side, ringed in hazard paint). */
export const LIFT_HALF = 12;
/** Centre (core) lift half-size. */
export const CORE_HALF = 17;

// Materials (ramp names in units.json).
export const FD = { mat: 'carrier_deck' } as const; // pale flight deck
export const FD_LT = { mat: 'carrier_deck', bias: 1 } as const;
export const FD_DK = { mat: 'carrier_deck', bias: -1 } as const;
export const GM = { mat: 'crane_gunmetal' } as const;
export const GM_LT = { mat: 'crane_gunmetal', bias: 1 } as const;
export const GM_DK = { mat: 'crane_gunmetal', bias: -1 } as const;
export const ST = { mat: 'naval_steel' } as const; // island and hull grey
export const ST_LT = { mat: 'naval_steel', bias: 1 } as const;
export const ST_DK = { mat: 'naval_steel', bias: -1 } as const;
export const BOOT = { mat: 'ship_boot_red', bias: 1 } as const;
export const DK = { mat: 'dark_metal' } as const;
export const DK_LT = { mat: 'dark_metal', bias: 1 } as const;
export const NV = { mat: 'navy_hull', bias: -1 } as const; // parked aircraft: dark navy on the pale deck
export const NV_LT = { mat: 'navy_hull' } as const;

export type Variant = 'A' | 'B';

/** Flight-deck outline (screen px at deck height, clockwise). A: axial deck. B: angled deck with a starboard island. */
export function deckOutline(v: Variant = 'A'): P2[] {
  if (v === 'B') {
    // angled landing deck bulging to port amidships; starboard edge straight
    return [
      [0, -150], [22, -150], [40, -144], [52, -132], [60, -114], [62, -100], [62, 124], [56, 133], [0, 133],
      [-48, 133], [-56, 126], [-60, 60], [-84, 30], [-86, -20], [-76, -46], [-62, -70], [-62, -100], [-60, -114], [-52, -132], [-40, -144], [-22, -150],
    ];
  }
  return mirrorOutline([
    [0, -152], [18, -152], [34, -148], [46, -140], [55, -127], [60, -112], [62, -98], [62, 122], [60, 129], [55, 133], [0, 133],
  ]);
}

/** Port island sponson (A) — the flight deck widened outboard to carry the island. */
const ISLAND_SPONSON: P2[] = [[-61, -50], [-78, -50], [-86, -43], [-88, -30], [-88, 34], [-84, 42], [-61, 42]];

/** Waterline hull: a fine clipper bow running out ahead of the flight deck, full beam aft, a transom under the round-down. */
export function hullOutline(): P2[] {
  return mirrorOutline([
    [0, -174], [5, -168], [12, -158], [22, -146], [34, -132], [46, -114], [56, -90], [63, -60], [66, -20], [66, 100], [63, 120], [58, 132], [48, 140], [0, 141],
  ]);
}

/** Deck-edge AA galleries [x, y, side]: sponsons hung below the deck edge, each with a twin mount. */
export const GALLERIES: readonly (readonly [number, number, -1 | 1])[] = [
  [-60, -112, -1], [-62, -86, -1], [-62, 82, -1], [-62, 106, -1],
  [60, -112, 1], [62, -86, 1], [62, -24, 1], [62, 2, 1], [62, 28, 1], [62, 82, 1], [62, 106, 1],
];

/** Parked aircraft (folded wings) [x, y, heading rad]: 0 = nose north. */
export const PLANES: readonly (readonly [number, number, number])[] = [
  [42, -32, -0.62], [42, -12, -0.62], [42, 8, -0.62], [42, 28, -0.62],
  [30, -112, 0.0], [44, -110, 0.0],
  [-20, -122, 0.0], // on the port catapult, ready to launch
  [-48, 106, 0.35], [48, 106, -0.35],
];

/** Folded-wing carrier fighter, nose north before rotation, centred on (cx, cy) at deck height z. */
export function plane(cx: number, cy: number, z: number, rot: number, burnt = false): Mesh {
  const out: Mesh = [];
  const c = Math.cos(rot), s = Math.sin(rot);
  const R = (p: readonly P2[]): P2[] => p.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c] as P2);
  const B = burnt ? DK : NV, B_LT = burnt ? DK_LT : NV_LT;
  // fuselage with a tapered tail, cowling at the nose
  out.push(...slab(R([[-1.8, -5], [1.8, -5], [1.6, 4], [0.8, 8], [-0.8, 8], [-1.6, 4]]), z, z + 3, B_LT, { side: B }));
  out.push(...slab(R([[-2.4, -8], [2.4, -8], [2.4, -5], [-2.4, -5]]), z, z + 3.2, burnt ? DK : GM_LT));
  // stub wing roots, then the outer panels folded back along the fuselage (raised, they throw little shadows)
  out.push(...slab(R([[-4.6, -3.5], [4.6, -3.5], [4.6, -0.5], [-4.6, -0.5]]), z + 0.5, z + 2.2, B));
  for (const k of [-1, 1]) out.push(...slab(R([[k * 3.2 - 1, -1], [k * 3.2 + 1, -1], [k * 3.2 + 1, 7], [k * 3.2 - 1, 7]]), z + 1, z + 4.2, B_LT, { side: B }));
  out.push(...slab(R([[-3.4, 6.6], [3.4, 6.6], [3.4, 8.4], [-3.4, 8.4]]), z + 1.5, z + 2.6, B)); // tailplane
  return out;
}

export function hullMesh(v: Variant = 'A', opts: { readonly casters?: boolean; readonly planes?: boolean } = {}): Mesh {
  const m: Mesh = [];
  const deck = deckOutline(v);
  const X = v === 'B' ? -1 : 1; // B mirrors the island side

  // ── A. Hull: red boot topping at the waterline, steel sides up to the gallery deck, then the flight deck on top.
  m.push(...slab(inflate(hullOutline(), 2.4), 0, 1.2, BOOT));
  m.push(...slab(hullOutline(), 1.2, Z - 2.5, ST, { side: ST_DK }));
  // forecastle under the flight-deck overhang: darker deck plating, the anchor gear on it
  m.push(...slab([[0, -174], [5, -168], [12, -158], [22, -146], [30, -136], [30, -124], [-30, -124], [-30, -136], [-22, -146], [-12, -158], [-5, -168]], Z - 2.5, Z - 2.2, FD_DK));
  for (const s of [-1, 1] as const) {
    m.push(...disc(s * 6, -158, 2.2, Z - 2.2, Z - 0.6, GM_LT, { ts: 0.85 }, 10));
  }
  // flight deck: a thick slab so its south-facing edge reads as a level; the island sponson is part of it
  m.push(...slab(deck, Z - 1.6, Z, FD, { side: GM }));
  const sponson = v === 'A' ? ISLAND_SPONSON : ISLAND_SPONSON.map(([x, y]) => [-x, y] as P2).reverse();
  m.push(...slab(sponson, Z - 1.6, Z, FD, { side: GM }));

  // ── C. Deck-edge galleries: sponsons below the deck edge, twin AA mounts pointing outboard (repeated secondary shapes)
  for (const [gx0, gy, side0] of GALLERIES) {
    if (v === 'B' && gy > -60 && gy < 40) continue;
    const gx = gx0 * X, side = side0 * X;
    m.push(...sbox(Math.min(gx, gx + side * 9), gy - 7, Math.max(gx, gx + side * 9), gy + 7, Z - 4, Z - 2.2, GM_LT, { side: GM_DK }));
    const mx = gx + side * 5;
    m.push(...disc(mx, gy, 3, Z - 2.2, Z, GM, { ts: 0.85 }, 10));
    for (const dy of [-1.4, 1.4]) m.push(...sbox(Math.min(mx, mx + side * 9), gy + dy - 0.6, Math.max(mx, mx + side * 9), gy + dy + 0.6, Z - 1, Z - 0.2, ST_LT));
  }

  // ── D. Bow catapults: jet-blast deflectors raised behind the launch points (they throw short hard shadows aft-right)
  for (const s of [-1, 1] as const) {
    m.push(...slab([[s * 20 - 8, -101], [s * 20 + 8, -101], [s * 20 + 8, -99], [s * 20 - 8, -99]], Z, Z + 3.5, ST_LT, { side: GM }));
  }
  // arrestor-wire sheaves at the deck edge (the wires are decals)
  for (const y of [92, 100, 108, 116]) for (const s of [-1, 1] as const) m.push(...sbox(s * 38 - 1.5, y - 1, s * 38 + 1.5, y + 1, Z, Z + 1.2, GM_LT));

  // ── E. Island: bridge tiers forward, a huge raked funnel aft, mast with the radar (overlay) — on the port sponson
  {
    const P = (poly: readonly P2[]): P2[] => poly.map(([x, y]) => [x * X, y] as P2);
    const W = { side: GM_DK } as const; // lit pale roofs over dark walls: the island pops above the deck
    const rev = (p: P2[]) => (X < 0 ? p.reverse() : p);
    m.push(...slab(rev(P([[-84, -36], [-68, -36], [-65, -32], [-65, 26], [-68, 30], [-84, 30], [-86, 26], [-86, -32]])), Z, Z + 12, ST_LT, W));
    m.push(...slab(rev(P([[-83, -41], [-69, -41], [-67, -38], [-67, -18], [-83, -18]])), Z + 12, Z + 22, ST_LT, W));
    m.push(...sbox(Math.min(X * -92, X * -58), -38, Math.max(X * -92, X * -58), -35, Z + 21, Z + 23, ST_LT, { side: GM_DK })); // bridge wings
    m.push(...slab(rev(P([[-81, -44], [-71, -44], [-70, -42], [-70, -30], [-81, -30]])), Z + 22, Z + 30, ST_LT, W));
    // mast: tripod post and a platform for the search radar (the radar dish is an overlay sprite)
    m.push(...sbox(Math.min(X * -77, X * -73), -44, Math.max(X * -77, X * -73), -40, Z + 30, Z + 48, DK_LT));
    m.push(...sbox(Math.min(X * -81, X * -69), -49, Math.max(X * -81, X * -69), -46, Z + 47, Z + 49, GM_LT));
    // funnel: a big dark trunk (the strongest dark mass against the pale deck), a white band, a black cap and mouth
    const fx = X * -76, fy = 6;
    m.push(...oval(fx, fy + 4, 10, 14, Z + 12, Z + 18, ST, { ts: 0.95, side: GM_DK }, 20));
    m.push(...oval(fx, fy, 8.5, 12.5, Z + 18, Z + 36, GM, { ts: 0.97, side: GM_DK }, 20));
    m.push(...oval(fx, fy, 8.5, 12.5, Z + 36, Z + 38.5, ST_LT, { ts: 0.99 }, 20));
    m.push(...oval(fx, fy, 8.5, 12.5, Z + 38.5, Z + 41, DK_LT, { ts: 0.97 }, 20));
    m.push(...oval(fx, fy, 6.5, 10, Z + 41, Z + 41.3, DK, {}, 16));
    // AA tubs at the island's ends
    m.push(...disc(X * -76, 30, 4.5, Z + 10, Z + 13, GM_LT, { ts: 0.9, side: GM_DK }, 14));
    m.push(...disc(X * -76, 30, 2.8, Z + 13, Z + 13.3, DK, {}, 10));
    // deck crane aft of the island
    m.push(...disc(X * -70, 37, 2.4, Z, Z + 6, GM, { ts: 0.85 }, 10));
  }

  // ── F. Parked aircraft (folded wings)
  if (opts.planes !== false) for (const [px, py, r] of PLANES) m.push(...plane(px * (v === 'B' ? -1 : 1), py, Z, v === 'B' ? -r : r));

  if (opts.casters && v === 'A') m.push(...sbox(-85, -56, -65, -50, 56, 58, { mat: CASTER }));
  return m;
}

// ── Decals: big painted deck markings (bold graphic shapes, not fine noise) ─────────────────────────────────────────

/** Painted digit "8" (stroke 4) as pixel offsets from its top-left corner: 17 x 27. */
function digit8(): [number, number][] {
  const out: [number, number][] = [];
  const W = 17, H = 27, s = 4, mid = 11;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const top = y < s || (y >= mid && y < mid + s) || y >= H - s;
    const side = x < s || x >= W - s;
    const corner = (y === 0 || y === H - 1) && (x === 0 || x === W - 1);
    const pinch = (y === mid || y === mid + s - 1) && (x === 0 || x === W - 1);
    if ((top || side) && !corner && !pinch) out.push([x, y]);
  }
  return out;
}

/** Hazard stripes along a square ring (width 2) around a lift well, diagonal yellow/black bands (period 4). */
function hazardRing(cx: number, cy: number, half: number): Decal {
  const px: [number, number, string, number][] = [];
  for (let y = -half - 2; y < half + 2; y++) for (let x = -half - 2; x < half + 2; x++) {
    if (x >= -half && x < half && y >= -half && y < half) continue;
    const band = (((x + y) % 6) + 6) % 6 < 3;
    px.push([x + half + 2, y + half + 2, band ? 'marking_yellow' : 'dark_metal', band ? 1 : 0]);
  }
  return { at: at(cx - half - 2, cy - half - 2, Z + 0.01), px };
}

export function hullDecals(v: Variant = 'A'): Decal[] {
  const d: Decal[] = [];
  const F = (x: number) => (v === 'B' ? -x : x);
  const paint = (x0: number, y0: number, x1: number, y1: number, mat: string, tone: number): Decal => {
    const px: [number, number, string, number][] = [];
    for (let y = 0; y < y1 - y0; y++) for (let x = 0; x < x1 - x0; x++) px.push([x, y, mat, tone]);
    return { at: at(x0, y0, Z + 0.01), on: 'carrier_deck', px };
  };
  // big value zones painted on the pale deck: darker scorched catapult lanes at the bow, a darker landing area aft,
  // transverse plate seams every 24 px (per-pixel decals only land on bare deck, never on aircraft or fittings)
  const deckPx = (x: number, y: number, tone: number): Decal => ({ at: at(x, y, Z + 0.01), on: 'carrier_deck', px: [[0, 0, 'carrier_deck', tone]] });
  for (let y = 84; y < 124; y++) for (let x = -38; x < 38; x++) d.push(deckPx(x, y, 2));
  for (const s of [-1, 1] as const) for (let y = -150; y < -102; y++) {
    const cx = F(s * 16) + ((F(s * 21) - F(s * 16)) * (y + 150)) / 47;
    for (let x = Math.round(cx - 4); x <= Math.round(cx + 4); x++) d.push(deckPx(x, y, 2));
  }
  for (let y = -96; y < 80; y += 24) for (let x = -56; x < 57; x++) d.push(deckPx(x, y, 2));
  // deck-edge gutters: a darker steel band outboard of the white edge lines (frames the pale deck in value)
  for (const s of [-1, 1] as const) d.push(paint(s > 0 ? 58 : -62, -100, s > 0 ? 62 : -58, 122, 'carrier_deck', 2));
  // deck-edge lines (white, 1 px, inset 4) down both sides
  for (const s of [-1, 1] as const) d.push(...range(-118, 124, 1).map((y) => paint(s * 57, y, s * 57 + 1, y + 1, 'livery_ivory', 4)));
  // centreline: 2 px white dashes, broken around the centre lift
  for (let y = -112; y < 122; y += 14) {
    if (y + 8 > 2 - CORE_HALF - 3 && y < 2 + CORE_HALF + 3) continue;
    d.push(paint(-1, y, 1, y + 8, 'livery_ivory', 4));
  }
  // big deck number at the bow
  d.push({ at: at(-8, -147, Z + 0.01), px: digit8().map(([x, y]) => [x, y, 'livery_ivory', 4] as [number, number, string, number]) });
  // catapult tracks (dark slots, a yellow shuttle) and the yellow launch-line ticks
  for (const s of [-1, 1] as const) {
    d.push(line(F(s * 16), -150, F(s * 21), -103, Z, 'dark_metal', 0));
    d.push(paint(F(s * 16) - 1, -146, F(s * 16) + 1, -143, 'marking_yellow', 2));
  }
  // landing area: yellow corner brackets and four arrestor wires across the after deck
  for (const y of [92, 100, 108, 116]) d.push(line(-36, y, 36, y, Z, 'dark_metal', 1, 'carrier_deck'));
  for (const s of [-1, 1] as const) {
    d.push(paint(s > 0 ? 30 : -34, 80, s > 0 ? 34 : -30, 82, 'marking_yellow', 1));
    d.push(paint(s > 0 ? 32 : -34, 80, s > 0 ? 34 : -32, 86, 'marking_yellow', 1));
  }
  // stern "foul line" and the round-down stripes (white/dark) along the after edge
  for (let x = -54; x < 54; x += 6) d.push(paint(x, 126, x + 3, 129, 'livery_ivory', 4));
  // hazard rings around the four elevators and the centre lift
  for (const [sx, sy] of SOCKETS.lifts) { d.push(hazardRing(sx, sy, LIFT_HALF)); d.push(paint(sx - LIFT_HALF, sy - LIFT_HALF, sx + LIFT_HALF, sy + LIFT_HALF, 'dark_metal', 0)); }
  d.push(hazardRing(0, 2, CORE_HALF - 1));
  // bridge glazing on the island's south faces, a white stripe ringing the funnel
  if (v === 'A') {
    d.push(line(-82, -17, -68, -17, Z + 22, 'livery_teal', 1));
    d.push(line(-80, -29, -71, -29, Z + 30, 'livery_teal', 1));
  }
  return d;
}

function range(a: number, b: number, s: number): number[] {
  const out: number[] = [];
  for (let i = a; i < b; i += s) out.push(i);
  return out;
}

export const HULL_SPEC: RenderSpec = {
  w: 184, h: 324, ax: 94, ay: 178,
  coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 300, contrast: 'punchy', maxColours: 25,
  noCrease: ['livery_teal', 'livery_ivory', 'marking_yellow', 'carrier_deck', 'core_amber'],
};
