// Classic Stage 3 boss `boss_c3_battleship`, v0.8 b3 rebuild: a towering dreadnought seen from above, bow up-screen
// (it steams north against the scrolling sea; its wake trails toward the player). Track L geometry with oblique lift `O`:
// every roof is placed by its SCREEN position, so the sim sockets land exactly where the sim puts them.
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/classic/bosses/c3Battleship.ts):
//   core (0,12) r16 · main turrets (±50,±58) r13 (sim "flak") · centreline mortar hatch (0,-56) r13.
// Levels (z, model px): waterline 0 · main deck 8 · barbettes 13 · core casing 15 · bridge 18/28/37/44 · funnel 38.
// Tall structures are kept SOUTH of what they must not cover: oblique lift moves every roof north on screen, and boss
// part sprites (turrets, hatch, core) are always drawn over the hull.

import type { Mesh, P2 } from '../../mesh.ts';
import { CASTER, type Decal, type Frame, type RenderSpec } from '../../render.ts';
import {
  DECK, DK, DK_LT, GM, GM_DK, GM_LT, O, OX, OX_LT, ST, ST_LT,
  alphaAt, at, chain, cleanOrphans, disc, inflate, line, loft, mirrorOutline, oval, rampAt, sbox, setPx, slab,
} from './lib.ts';

export const DECK_Z = 8;
export const BARBETTE_Z = 13;
export const CORE_Z = 15;
/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, 12],
  turrets: [[-50, -58], [50, -58], [-50, 58], [50, 58]],
  hatch: [0, -56],
} as const;

export type Variant = 'A' | 'B';

/** Deck-edge outline (screen px, clockwise). A: long dreadnought with four sponson bastions; B: broad fortress hull. */
export function deckOutline(v: Variant = 'A'): P2[] {
  if (v === 'B') {
    // bow DOWN (legacy orientation): blunt broad hull, straight sides, rounded bow at the bottom, square stern on top
    return mirrorOutline([
      [0, -108], [40, -108], [58, -100], [66, -86], [66, 70], [60, 88], [46, 104], [26, 116], [10, 122], [0, 124],
    ]);
  }
  return mirrorOutline([
    [0, -132], [5, -126], [13, -114], [22, -100], [31, -88], [38, -80],
    // forward sponson bastion around the (50,-58) barbette
    [50, -80], [62, -76], [67, -66], [67, -48], [61, -40],
    // midships: straight armoured side
    [57, -36], [57, 36],
    // after sponson bastion around (50,58)
    [61, 40], [67, 48], [67, 66], [62, 76], [54, 80],
    // run aft to a rounded cruiser stern
    [52, 92], [47, 104], [39, 114], [28, 121], [14, 125], [0, 126],
  ]);
}

/** Flip helpers (variant B is the same kit flipped bow-down). */
function kit(v: Variant) {
  const f = v === 'B' ? -1 : 1;
  const P = (poly: readonly P2[]): P2[] => (f > 0 ? [...poly] : poly.map(([x, y]) => [x, -y] as P2).reverse());
  const Y = (y: number) => y * f;
  const box = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, m: Parameters<typeof sbox>[6], o: Parameters<typeof sbox>[7] = {}) =>
    f > 0 ? sbox(x0, y0, x1, y1, z0, z1, m, o) : sbox(x0, -y1, x1, -y0, z0, z1, m, o);
  return { f, P, Y, box };
}

export function hullMesh(v: Variant = 'A', opts: { readonly casters?: boolean } = {}): Mesh {
  const { P, Y, box } = kit(v);
  const m: Mesh = [];
  const Z = DECK_Z;
  const deck = deckOutline(v);

  // ── A. Hull: torpedo-bulged sides flaring out to the waterline (visible from above: lit port side, dark starboard),
  //       a red-oxide boot topping at the waterline, a lit deck-edge coaming.
  // Screen outline -> model outline at height z (oblique: roofs keep their screen position).
  const lift = (poly: readonly P2[], z: number): P2[] => poly.map(([x, y]) => [x, y + z * O] as P2);
  const water = inflate(deck, 3.4);
  m.push(...slab(water, 0, 1.2, OX_LT));
  m.push(...loft(lift(inflate(deck, 3.0), 1.2), lift(deck, Z - 0.05), 1.2, Z - 0.05, ST));
  // main deck (pale planking, one bias step brighter)
  m.push(...slab(deck, Z - 0.6, Z, DECK));
  // forecastle break: the bow deck rises one step (a lit north-facing edge reads as a deck level)
  if (v === 'A') {
    const fc: P2[] = [[0, -131], [5, -125], [13, -113], [22, -99], [31, -87], [37, -80], [37, -74], [-37, -74], [-37, -80], [-31, -87], [-22, -99], [-13, -113], [-5, -125]];
    m.push(...slab(fc, Z, Z + 1.6, DECK, { ts: 0.995 }));
    // breakwater: a V-shaped steel screen across the forecastle (bold shadow-casting feature)
    m.push(...slab([[-30, -84], [0, -100], [30, -84], [30, -81], [0, -97], [-30, -81]], Z + 1.6, Z + 5, GM_LT));
  }

  // ── B. Sponson bastions: armoured barbettes for the four main turrets (turret sprites sit on the roofs)
  for (const [sx, sy] of [[-50, -58], [50, -58], [-50, 58], [50, 58]] as const) {
    const y = Y(sy);
    m.push(...disc(sx, y, 16.5, Z, BARBETTE_Z - 1.2, GM, { ts: 0.96 }, 24));
    m.push(...disc(sx, y, 15, BARBETTE_Z - 1.2, BARBETTE_Z, GM_LT, { ts: 0.97 }, 24));
    m.push(...disc(sx, y, 12, BARBETTE_Z, BARBETTE_Z + 0.3, DK, {}, 20));
  }

  // ── C. Mortar-hatch socket on the centreline (hatch sprite sits on it at (0,-56))
  m.push(...box(-17, -70, 17, -42, Z, Z + 3, GM_DK, { ts: [0.95, 0.92] }));
  m.push(...box(-15, -68, 15, -44, Z + 3, Z + 3.4, DK));

  // ── D. Pagoda bridge: tiers stepping DOWN toward the bow (tall levels at the aft end so their lift stays clear of
  //       the hatch), long hard shadow thrown aft-right across the pale deck.
  if (v === 'A') {
    const W = { side: GM_DK } as const;
    m.push(...slab(P([[-17, -34], [17, -34], [21, -30], [21, -11], [17, -7], [-17, -7], [-21, -11], [-21, -30]]), Z, 16, GM_LT, W));
    m.push(...slab(P([[-12, -28], [12, -28], [14, -25], [14, -10], [-14, -10], [-14, -25]]), 16, 24, GM_LT, W));
    // f5: the wing platforms are gunmetal / mid steel (no flat white band) and asymmetric: a long port flag-bridge
    //     wing, a short starboard one carrying an offset rangefinder tower.
    m.push(...box(-23, -24, 15, -20, 23, 25, GM_LT, { side: GM_DK })); // lower platform: flag-bridge wings
    m.push(...slab(P([[-9, -22], [9, -22], [10, -20], [10, -11], [-10, -11], [-10, -20]]), 24, 32, GM_LT, W));
    m.push(...box(-19, -19, 12, -16, 31, 33, ST, { side: GM_DK })); // navigating-bridge wings
    m.push(...box(11, -24, 18, -18, 25, 35, GM, { side: GM_DK, ts: [0.9, 0.9] })); // starboard rangefinder tower
    m.push(...box(8, -23, 22, -21.4, 35, 36.6, DK_LT, { side: GM_DK })); // its rangefinder arm
    m.push(...slab(P([[-7, -18], [7, -18], [7, -11], [-7, -11]]), 32, 39, GM_LT, W));
    // main director with its rangefinder arms off-centre to port, then the foremast pole (radar is a render-only overlay)
    m.push(...box(-5, -17, 5, -12, 39, 44, GM, W));
    m.push(...box(-15, -16, 9, -13.5, 44, 46.5, ST, { side: GM_DK }));
    m.push(...box(-1, -14, 1, -11, 44, 54, DK_LT));
  } else {
    m.push(...slab(P([[-24, -40], [24, -40], [28, -34], [28, -14], [-28, -14], [-28, -34]]), Z, 20, GM));
    m.push(...slab(P([[-18, -36], [18, -36], [18, -18], [-18, -18]]), 20, 32, GM_LT));
    m.push(...box(-22, -30, 22, -26, 32, 35, GM_LT));
  }

  // ── E. Core casing: armoured skylight over the boiler rooms (core sprite sits on its roof at (0,12))
  m.push(...slab(P([[-22, -6], [22, -6], [26, -1], [26, 26], [22, 31], [-22, 31], [-26, 26], [-26, -1]]), Z, CORE_Z, ST, { ts: [0.96, 0.95], side: GM }));
  m.push(...disc(0, Y(12), 19, CORE_Z, CORE_Z + 0.6, DK, { ts: 0.98 }, 20));
  // ventilator cowls either side of the casing
  for (const s of [-1, 1] as const) {
    m.push(...disc(s * 33, Y(4), 3.2, Z, Z + 7, OX, { ts: 0.85 }, 10));
    m.push(...disc(s * 33, Y(4), 1.8, Z + 7, Z + 7.3, DK, {}, 8));
  }

  // ── F. Funnel: one massive trunked funnel aft of the core, red-oxide band, black cap; casts the longest shadow
  if (v === 'A') {
    m.push(...oval(0, 56, 13, 15, Z, 18, GM, { ts: 0.96 }, 20)); // funnel base housing
    m.push(...oval(0, 55, 9.5, 12, 18, 33, ST_LT, { ts: 0.97 }, 20));
    m.push(...oval(0, 55, 9.5, 12, 33, 35.5, OX, { ts: 0.99 }, 20));
    m.push(...oval(0, 55, 9.5, 12, 35.5, 38, ST_LT, { ts: 0.97 }, 20));
    m.push(...oval(0, 55, 7.5, 10, 38, 38.3, DK, {}, 16)); // the open smoke mouth
    // searchlight platform ring on the funnel
    m.push(...oval(0, 55, 12, 14, 24, 25.5, GM_LT, {}, 20));
  } else {
    for (const s of [-1, 1] as const) {
      m.push(...oval(s * 14, Y(54), 8, 10, Z, 34, ST, { ts: 0.96 }, 16));
      m.push(...oval(s * 14, Y(54), 8, 10, 34, 37, DK_LT, {}, 16));
    }
  }

  // ── G. After deck: mainmast + after director, boat deck with two launches, catapult and a floatplane on the stern
  if (v === 'A') {
    m.push(...box(-12, 72, 12, 86, Z, 16, GM, { ts: [0.94, 0.9] })); // after deckhouse
    m.push(...box(-6, 74, 6, 82, 16, 21, GM_LT, { ts: 0.9 })); // after director
    m.push(...box(-10, 76, 10, 79, 21, 22.5, GM_LT));
    // launches on chocks beside the funnel (bold ivory hulls), davit arms in red oxide
    for (const s of [-1, 1] as const) {
      m.push(...slab([[s * 27 - 5, 32], [s * 27 + 5, 32], [s * 27 + 5.5, 46], [s * 27, 53], [s * 27 - 5.5, 46]], Z + 1, Z + 5, ST_LT, { ts: [0.8, 0.94] }));
      m.push(...sbox(s * 27 - 3, 36, s * 27 + 3, 44, Z + 5, Z + 6.5, OX));
      for (const dy of [33.5, 49.5]) m.push(...sbox(s * 27 - 8, dy, s * 27 + 8, dy + 1.2, Z + 6, Z + 7, DK_LT));
    }
    // aircraft catapult (lattice rail) angled across the quarterdeck, floatplane on its cradle
    m.push(...slab([[-24, 98], [-20, 95], [18, 110], [15, 113]], Z, Z + 3, DK_LT));
    m.push(...seaplane(-2, 102, Z + 3, -0.38));
    // stern crane
    m.push(...disc(24, 94, 3, Z, Z + 6, GM, { ts: 0.9 }, 10));
    m.push(...slab([[23, 93], [26, 93], [35, 105], [33, 106]], Z + 6, Z + 7.5, OX));
  } else {
    m.push(...box(-20, 72, 20, 90, Z, 14, GM, { ts: [0.94, 0.9] }));
  }

  // ── H. Secondary battery: four small casemate blisters per side along the armoured belt (fixed, guns out)
  for (const s of [-1, 1] as const) {
    for (const sy of [-24, 0, 24]) {
      const y = Y(sy);
      const blister: P2[] = [[s * 52, y - 6], [s * 58, y - 5], [s * 60, y], [s * 58, y + 5], [s * 52, y + 6]];
      m.push(...slab(s > 0 ? blister : blister.reverse(), Z - 1, Z + 4, GM));
      m.push(...sbox(Math.min(s * 58, s * 66), y - 1, Math.max(s * 58, s * 66), y + 1, Z + 1.4, Z + 2.8, GM_LT));
    }
  }

  // ── I. Anchor gear on the forecastle: capstans and bitts (the chains are decals)
  if (v === 'A') {
    for (const s of [-1, 1] as const) {
      m.push(...disc(s * 7, -94, 2.8, Z + 1.6, Z + 4, GM_LT, { ts: 0.85 }, 10));
      m.push(...sbox(s * 16 - 1.5, -106, s * 16 + 1.5, -103, Z + 1.6, Z + 3.4, DK_LT));
    }
    m.push(...box(-1, -131, 1, -127, Z + 1.6, Z + 6, DK_LT)); // jack staff
  }

  // invisible casters so overlay-only machinery (radar) shades the deck under it
  if (opts.casters && v === 'A') m.push(...box(-8, -13, 8, -9, 50, 52, { mat: CASTER }));
  return m;
}

/** Floatplane: twin-float monoplane in ivory with red-oxide tail band; rotated by `rot` (radians) about its centre. */
function seaplane(cx: number, cy: number, z: number, rot: number): Mesh {
  const out: Mesh = [];
  const c = Math.cos(rot), s = Math.sin(rot);
  const R = (p: readonly P2[]): P2[] => p.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c] as P2);
  out.push(...slab(R([[-12, -2], [12, -2], [12, 2], [-12, 2]]), z + 2, z + 3.4, ST_LT)); // wing
  out.push(...slab(R([[-1.6, -7], [1.6, -7], [1.8, 8], [-1.8, 8]]), z + 1, z + 4.4, ST)); // fuselage
  out.push(...slab(R([[-5, 6], [5, 6], [5, 8], [-5, 8]]), z + 2, z + 3.2, OX)); // tailplane band
  for (const fx of [-4.5, 4.5]) out.push(...slab(R([[fx - 1, -4], [fx + 1, -4], [fx + 1, 3], [fx - 1, 3]]), z, z + 1.6, GM_LT));
  return out;
}

export function hullDecals(v: Variant = 'A'): Decal[] {
  const d: Decal[] = [];
  const Z = DECK_Z;
  if (v !== 'A') return d;
  // f5: plank seams as staggered rows (was unbroken full-length lines that read as Venetian blinds): each 5 px plank
  //     line is a run of dashes broken by butt joints, the joints offset from line to line like laid planking.
  for (let x = -55, k = 0; x <= 55; x += 5, k++) {
    const phase = (k * 9) % 22;
    for (let y = -80; y < 122; y++) {
      if (((y + phase) % 22 + 22) % 22 < 3) continue; // butt joint gap
      d.push({ at: at(x, y, Z + 0.01), on: 'ship_deck_warm', px: [[0, 0, 'ship_deck_warm', 2]] });
    }
  }
  // anchor chains from the hawse pipes to the capstans and down the chain pipes
  for (const s of [-1, 1] as const) {
    d.push(chain(s * 12, -118, s * 7, -96, Z + 1.6));
    d.push(chain(s * 7, -92, s * 5, -82, Z + 1.6));
    d.push({ at: at(s * 12, -118, Z + 1.61), px: [[0, 0, 'dark_metal', 0], [1, 0, 'dark_metal', 0], [0, 1, 'dark_metal', 0], [1, 1, 'dark_metal', 1]] });
  }
  // bridge glazing on the south faces of the pagoda tiers (bright glass band)
  d.push(line(-11, -9, 11, -9, 26.4, 'livery_teal', 1));
  d.push(line(-8, -10, 8, -10, 34.4, 'livery_ivory', 4));
  // red-oxide deck stripe ringing the funnel base and the hatch socket (bold accent)
  d.push(line(-12, 70, 12, 70, Z + 0.2, 'crane_oxide', 2, 'ship_deck_warm'));
  // aircraft roundel and float struts
  return d;
}

export const HULL_SPEC: RenderSpec = {
  w: 150, h: 272, ax: 75, ay: 138,
  coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 280, contrast: 'punchy', maxColours: 32,
  noCrease: ['livery_teal', 'livery_ivory', 'core_amber', 'ship_deck_warm'],
};
export const HULL_SPEC_B: RenderSpec = { ...HULL_SPEC, w: 150, h: 272, ax: 75, ay: 132 };


/**
 * f5: post pass on the rendered hull for the Stage 3 tropical sea. On the dark deep water the shadow-side hull flare
 * (#141b26), the 1 px boot topping (#2b0f0d) and the outline all sat dark-on-dark, so the starboard side and the stern
 * dissolved into the sea. Paint a continuous red-oxide boot stripe round the whole hull just inside the silhouette
 * (the outermost non-outline pixel, as on the f1 warships) and lift the shadowed flare one step.
 */
export function bootStripe(f: Frame): void {
  const { w, h } = f;
  const dist = new Int16Array(w * h).fill(99);
  const q: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!alphaAt(f, x, y)) { dist[y * w + x] = 0; q.push(y * w + x); }
  for (let i = 0; i < q.length; i++) {
    const p = q[i]!, x = p % w, y = (p / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (dist[j]! > dist[p]! + 1) { dist[j] = dist[p]! + 1; q.push(j); }
    }
  }
  const HULLSIDE = new Set(['naval_steel', 'crane_oxide']);
  const src: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
  const isOutline = (x: number, y: number) => alphaAt(src, x, y) && rampAt(src, x, y) === null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = dist[y * w + x]!;
    if (d < 1 || d > 5) continue;
    const r = rampAt(src, x, y);
    if (!r || !HULLSIDE.has(r[0])) continue;
    // the outermost painted pixel: either on the silhouette (lit side) or just inside the dark outline (shadow side)
    let outer = d === 1;
    if (d === 2) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (isOutline(x + dx, y + dy)) outer = true;
    if (outer) setPx(f, x, y, 'crane_oxide', 3);
    else if (r[0] === 'naval_steel' && r[1] === 0 && d <= 5) setPx(f, x, y, 'naval_steel', 1);
  }
  cleanOrphans(f);
}
