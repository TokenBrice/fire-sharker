// Classic Stage 2 boss `boss_c2_gantry` ("Harbor Gantry Crawler"), v0.8 r1b rebuild: a harbour crane-fortress on twin
// crawler bogies. Track L geometry rendered with an oblique lift (`O`): every roof is placed by its SCREEN position, so
// the sim sockets land exactly where the sim puts them, and south walls show under their roofs (real stacked height).
//
// Levels (z, model px):  ground 0 · crawler bogies 0..11 · main deck 22 · barbettes / casemates 28 · machinery house 34
//                        · armoured core housing 36 · A-frame apex 70 · lattice boom 52..58 (own layer, it buckles).
// Sim sockets (screen, relative to the boss origin; READ-ONLY sim data in src/content/classic/bosses/c2Gantry.ts):
//   core (0,-16) · turrets (±52,-30) · lower casemates (±52,42) · forward crawler (0,72) patrolling ±46.
// Ramps: crane_gunmetal, crane_oxide, marking_yellow, dark_metal, core_amber, glass, livery_red (units.json).

import { box, ngon, prism, rect, rotZ, type Mesh, type MatOpts, type P2, type V3 } from '../mesh.ts';
import { CASTER, RAMPS, type Decal, type Frame, type RenderSpec } from '../render.ts';

/** Oblique lift: screen px per model px of height. */
export const O = 0.4;
/** Model y for a point that must land on screen y `sy` at height `z`. */
export const yo = (sy: number, z: number): number => sy + z * O;

export const GM = { mat: 'crane_gunmetal' } as const;
const GM_LT = { mat: 'crane_gunmetal', bias: 1 } as const;
const GM_DK = { mat: 'crane_gunmetal', bias: -1 } as const;
export const OX = { mat: 'crane_oxide' } as const;
const OX_LT = { mat: 'crane_oxide', bias: 1 } as const;
const OX_DK = { mat: 'crane_oxide', bias: -1 } as const;
export const DK = { mat: 'dark_metal' } as const;
const DK_LT = { mat: 'dark_metal', bias: 1 } as const;
const YL = { mat: 'marking_yellow' } as const;
// f1: the deck recess sits two tones below the plates; plates / core housing use crane_plate (gunmetal one tone up + a near-white bevel).
const DECK_RECESS = { mat: 'crane_gunmetal', bias: -2 } as const;
const PLATE = { mat: 'crane_plate' } as const;
const PLATE_HI = { mat: 'crane_plate', bias: 1 } as const;
const PLATE_H = 4;
const CAST = { mat: CASTER } as const;
// f5: stepped inner bevels of the core well (crane_plate one / two tones down = #677284 / #414a5a) and its depth.
const PLATE_STEP = { mat: 'crane_plate', bias: -1 } as const;
const PLATE_FLOOR = { mat: 'crane_plate', bias: -2 } as const;
const WELL_D = 4;

type Mat = MatOpts;
interface SlabOpts { readonly ts?: number | P2; readonly shift?: P2; readonly side?: Mat }

/** Extrude a polygon whose ROOF lands on the given screen coordinates at height z1. */
export function slab(poly: readonly P2[], z0: number, z1: number, m: Mat, o: SlabOpts = {}): Mesh {
  return prism(poly.map(([x, y]) => [x, yo(y, z1)] as P2), z0, z1, {
    ...m,
    ...(o.ts !== undefined ? { topScale: o.ts } : {}),
    ...(o.shift ? { topShift: o.shift } : {}),
    ...(o.side ? { sideMat: o.side } : {}),
  });
}
const sbox = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, m: Mat, o: SlabOpts = {}): Mesh =>
  slab(rect(x0, y0, x1, y1), z0, z1, m, o);
const disc = (cx: number, cy: number, r: number, z0: number, z1: number, m: Mat, o: SlabOpts = {}, n = 20): Mesh =>
  slab(ngon(cx, cy, r, r, n, Math.PI / n), z0, z1, m, o);

/** f5: screen-space chamfered rectangle (octagon), clockwise from the north-west chamfer. */
const oct = (x0: number, y0: number, x1: number, y1: number, c: number): P2[] =>
  [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]];
/** f5: a raised frame between two concentric polygons of equal vertex count (one convex quad per edge). */
function ring(outer: readonly P2[], inner: readonly P2[], z0: number, z1: number, m: Mat, side: Mat): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    out.push(...slab([outer[i]!, outer[j]!, inner[j]!, inner[i]!], z0, z1, m, { side }));
  }
  return out;
}

/** Model-space anchor for a screen point at height z. */
export const at = (sx: number, sy: number, z: number): V3 => [sx, yo(sy, z), z];

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Shared geometry
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Lattice girder along screen y (x0..x1 wide), roof at z1, open between the chords so the ground shows through. */
function latticeY(x0: number, x1: number, ya: number, yb: number, z0: number, z1: number, m: Mat, bay = 7, chord = 2.2): Mesh {
  const out: Mesh = [];
  out.push(...sbox(x0, ya, x0 + chord, yb, z0, z1, m));
  out.push(...sbox(x1 - chord, ya, x1, yb, z0, z1, { ...m, bias: (m.bias ?? 0) - 0 }));
  const n = Math.max(1, Math.round((yb - ya) / bay));
  const step = (yb - ya) / n;
  for (let i = 0; i < n; i++) {
    const y0 = ya + i * step, y1 = y0 + step;
    // warren truss: one diagonal lacing bar per bay, alternating (battens only at the ends)
    if (i === 0) out.push(...sbox(x0 + chord, y0, x1 - chord, y0 + 1.3, z0 + 1, z1 - 0.8, m));
    const d: P2[] = i % 2 === 0
      ? [[x0 + chord, y0 + 1.3], [x0 + chord + 1.6, y0 + 1.3], [x1 - chord, y1 - 0.2], [x1 - chord - 1.6, y1 - 0.2]]
      : [[x1 - chord - 1.6, y0 + 1.3], [x1 - chord, y0 + 1.3], [x0 + chord + 1.6, y1 - 0.2], [x0 + chord, y1 - 0.2]];
    out.push(...slab(d, z0 + 0.5, z1 - 1.4, { ...m, bias: (m.bias ?? 0) - 1 }));
  }
  out.push(...sbox(x0 + chord, yb - 1.3, x1 - chord, yb, z0 + 1, z1 - 0.8, m));
  return out;
}

/** Row of rivets: 1 px lit studs along a line (screen coords at height z). */
function rivets(x0: number, y0: number, x1: number, y1: number, z: number, n: number, on: string, tone: number): Decal[] {
  const out: Decal[] = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    out.push({ at: at(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z + 0.01), on, px: [[0, 0, on, tone]] });
  }
  return out;
}

/** Diagonal hazard stripes (yellow / near-black) over a screen-space rectangle at roof height z. */
function hazard(x0: number, y0: number, x1: number, y1: number, z: number, period = 4): Decal {
  const px: [number, number, string, number][] = [];
  for (let y = 0; y < Math.round(y1 - y0); y++) {
    for (let x = 0; x < Math.round(x1 - x0); x++) {
      const k = (((x + y) % period) + period) % period;
      px.push(k < period / 2 ? [x, y, 'marking_yellow', 1] : [x, y, 'dark_metal', 0]);
    }
  }
  return { at: at(x0, y0, z + 0.01), px };
}

/** Floor grille: dark slots every other row inside a rect (screen coords, roof height z). */
function grille(x0: number, y0: number, x1: number, y1: number, z: number, vertical = false): Decal {
  const px: [number, number, string, number][] = [];
  const W = Math.round(x1 - x0), H = Math.round(y1 - y0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
    const slot = vertical ? x % 2 === 1 : y % 2 === 1;
    if (edge) px.push([x, y, 'dark_metal', 1]);
    else px.push(slot ? [x, y, 'dark_metal', 0] : [x, y, 'crane_gunmetal', 3]);
  }
  return { at: at(x0, y0, z + 0.01), px };
}

/** Tiny 3x5 stencil glyphs for deck markings. */
const GLYPHS: Record<string, readonly string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  'C': ['###', '#..', '#..', '#..', '###'],
  '-': ['...', '...', '###', '...', '...'],
  'H': ['#.#', '#.#', '###', '#.#', '#.#'],
  'V': ['#.#', '#.#', '#.#', '#.#', '.#.'],
  '7': ['###', '..#', '.#.', '.#.', '.#.'],
  'A': ['.#.', '#.#', '###', '#.#', '#.#'],
};
function stencil(text: string, sx: number, sy: number, z: number, mat: string, tone: number): Decal {
  const px: [number, number, string, number][] = [];
  let ox = 0;
  for (const ch of text) {
    const g = GLYPHS[ch];
    if (g) g.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') px.push([ox + x, y, mat, tone]); }));
    ox += 4;
  }
  return { at: at(sx, sy, z + 0.01), px };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 1. Main hull: deck, legs, machinery house, core housing, barbettes, casemate sockets, A-frame, backreach
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const DECK_Z = 22;
export const HOUSE_Z = 46;
export const BOOM_X0 = -84;
export const BOOM_X1 = -68;
export const BOOM_Z0 = 50;
export const BOOM_Z1 = 57;
export const BOOM_ROOT_Y = -50;
export const BOOM_TIP_Y = 128;

/** Boom geometry (screen coords): intact, `sag` drops the far end and `kink` bends it at a buckle point. */
export function boomMesh(state: 'intact' | 'damaged' | 'buckled', caster = false): Mesh {
  const m: Mesh = [];
  const mat = caster ? CAST : OX;
  if (state === 'buckled') {
    // inner span intact up to the buckle, then a kinked, sagging outer span angled off to the lower-left
    m.push(...latticeY(BOOM_X0, BOOM_X1, BOOM_ROOT_Y, 46, BOOM_Z0, BOOM_Z1, mat));
    const outer = latticeY(BOOM_X0, BOOM_X1, 46, 46 + (BOOM_TIP_Y - 46) * 0.94, BOOM_Z0 - 22, BOOM_Z1 - 22, mat);
    m.push(...rotZ(outer, 0.2, (BOOM_X0 + BOOM_X1) / 2, yo(46, BOOM_Z1 - 22)));
    // torn joint: crumpled plates at the buckle
    m.push(...slab([[BOOM_X0 - 3, 40], [BOOM_X1 + 2, 42], [BOOM_X1 + 1, 52], [BOOM_X0 - 1, 50]], BOOM_Z0 - 14, BOOM_Z1 - 4, caster ? CAST : OX_DK, { ts: 0.8 }));
    return m;
  }
  m.push(...latticeY(BOOM_X0, BOOM_X1, BOOM_ROOT_Y, BOOM_TIP_Y, BOOM_Z0, BOOM_Z1, mat));
  // trolley rails along the chords' inner faces
  if (!caster) {
    m.push(...sbox(BOOM_X0 + 2.2, BOOM_ROOT_Y + 4, BOOM_X0 + 3.2, BOOM_TIP_Y - 6, BOOM_Z1 - 2, BOOM_Z1 - 0.6, DK_LT));
    m.push(...sbox(BOOM_X1 - 3.2, BOOM_ROOT_Y + 4, BOOM_X1 - 2.2, BOOM_TIP_Y - 6, BOOM_Z1 - 2, BOOM_Z1 - 0.6, DK_LT));
  }
  // sheave head at the tip
  m.push(...sbox(BOOM_X0 - 1, BOOM_TIP_Y - 8, BOOM_X1 + 1, BOOM_TIP_Y + 1, BOOM_Z0 - 2, BOOM_Z1 + 1.5, caster ? CAST : GM, { ts: [0.9, 0.85] }));
  if (!caster) m.push(...disc((BOOM_X0 + BOOM_X1) / 2, BOOM_TIP_Y - 3.5, 3, BOOM_Z1 + 1.5, BOOM_Z1 + 2.5, DK_LT, {}, 10));
  if (state === 'damaged' && !caster) {
    // a torn lacing bay and a bent chord stub halfway out
    m.push(...slab([[BOOM_X0 - 2, 58], [BOOM_X0 + 3, 60], [BOOM_X0 + 2, 70], [BOOM_X0 - 3, 67]], BOOM_Z0 - 2, BOOM_Z1 + 1, OX_DK));
  }
  return m;
}

export function hullMesh(): Mesh {
  const m: Mesh = [];
  const Z = DECK_Z;

  // ── A. Portal legs: sloped struts from the deck side down onto each crawler bogie (lit on the left, dark on the right)
  for (const s of [-1, 1] as const) {
    for (const [ya, yb] of [[-52, -18], [10, 40]] as const) {
      const xi = s * 78, xo = s * 99;
      const poly: P2[] = s < 0 ? [[xo, ya + 4], [xi, ya], [xi, yb], [xo, yb - 4]] : [[xi, ya], [xo, ya + 4], [xo, yb - 4], [xi, yb]];
      m.push(...slab(poly, 9, Z - 3, OX, { ts: [0.62, 0.86], shift: [s * -4, 0] }));
      // knee bolt plate on the bogie
      m.push(...sbox(s * 98 - 4, (ya + yb) / 2 - 5, s * 98 + 4, (ya + yb) / 2 + 5, 9, 12.5, GM_DK, { ts: 0.8 }));
    }
    // equaliser beam between the front and rear bogie
    m.push(...sbox(s * 98 - 3, -16, s * 98 + 3, 10, 6, 10, DK, { ts: [0.8, 1] }));
  }

  // ── B. Main deck (f1: fewer, bolder masses). The deck itself is the darkest mass (recess), the wing armour plates a
  //    clear mid-light mass raised well proud of it (long hard shadows onto the deck), each with a 2 px lit bevel.
  const deck: P2[] = [
    [-80, -52], [-72, -60], [72, -60], [80, -52], [80, 40], [73, 48], [30, 48], [26, 44], [26, 22],
    [-26, 22], [-26, 44], [-30, 48], [-73, 48], [-80, 40],
  ];
  m.push(...slab(deck, 0, Z - 1.2, DECK_RECESS, { side: DECK_RECESS }));
  m.push(...slab(deck.map(([x, y]) => [x * 0.985, y < 0 ? y * 0.985 + 0.4 : y - 0.6] as P2), Z - 1.2, Z, DECK_RECESS, { ts: 0.985 }));
  // lit coaming along the deck's north and west edges (the bright edge the key light catches)
  m.push(...sbox(-71, -60, 71, -58.4, Z, Z + 1.6, GM_LT));
  m.push(...sbox(-80, -52, -78.4, 40, Z, Z + 1.6, GM_LT));
  // two big wing armour plates (left / right of the core housing) and two front plates under the casemates
  for (const [xa, ya, xb, yb] of [[-78, -56, -33, 21], [33, -56, 78, 21], [-72, 23, -32, 46], [32, 23, 72, 46]] as const) {
    m.push(...sbox(xa + 1, ya + 1, xb - 1, yb - 1, Z, Z + PLATE_H, GM, { ts: [0.97, 0.96] }));
    // bold bevel: 2 px lit strips along each plate's north and west edges
    m.push(...sbox(xa + 1.4, ya + 1.2, xb - 2.4, ya + 3.4, Z + PLATE_H, Z + PLATE_H + 0.5, PLATE_HI));
    m.push(...sbox(xa + 1.2, ya + 1.4, xa + 3.4, yb - 2.4, Z + PLATE_H, Z + PLATE_H + 0.5, PLATE_HI));
  }
  // one pipe run per side between the barbette and the bay (no clamps)
  for (const s of [-1, 1] as const) m.push(...sbox(s * 30 - 1.2, -10, s * 30 + 1.2, 20, Z, Z + 2.6, OX_LT));
  // stacked cargo containers on the right wing (harbour identity)
  m.push(...sbox(48, -4, 68, 6, Z + PLATE_H, Z + PLATE_H + 6, OX, { ts: [0.96, 0.9] }));
  m.push(...sbox(48, 7, 68, 17, Z + PLATE_H, Z + PLATE_H + 6, OX_DK, { ts: [0.96, 0.9] }));
  m.push(...sbox(50, 1, 66, 11, Z + PLATE_H + 6, Z + PLATE_H + 12, OX, { ts: [0.96, 0.9] }));
  // one big round hatch on the left wing
  m.push(...disc(-58, -4, 5, Z + PLATE_H, Z + PLATE_H + 1.4, PLATE_HI, { ts: 0.9 }, 12));
  m.push(...disc(-58, -4, 3, Z + PLATE_H + 1.4, Z + PLATE_H + 1.7, GM_DK, {}, 10));
  // bay mouth: the back wall of the U with armoured doors (face visible to the player)
  m.push(...sbox(-24, 20, 24, 23, Z - 6, Z + 1, DK, { ts: [1, 0.6] }));
  m.push(...sbox(-26, 19, 26, 22, Z, Z + 2.5, GM_LT));

  // ── C. Barbettes for the shoulder main guns (turret sprites sit on top at (±52,-30)), standing on the wing plates
  for (const s of [-1, 1] as const) {
    m.push(...disc(s * 52, -30, 17, Z + PLATE_H, Z + PLATE_H + 4, PLATE, { ts: 0.92 }, 24));
    m.push(...disc(s * 52, -30, 13.5, Z + PLATE_H + 4, Z + PLATE_H + 5, DK, {}, 24));
  }

  // ── D. Casemate sockets at the lower corners (casemate sprites sit at (±52,42))
  for (const s of [-1, 1] as const) {
    m.push(...sbox(s * 52 - 16, 26, s * 52 + 16, 47, Z + PLATE_H, Z + PLATE_H + 1.5, GM_DK, { ts: [0.94, 0.9] }));
  }

  // ── E. Machinery house along the rear (one oxide mass) with one winch drum, exhaust stacks, operator cab, radar mast
  m.push(...slab([[-56, -62], [58, -62], [62, -58], [62, -44], [-56, -44]], Z, 34, OX, { ts: [0.97, 0.86] }));
  m.push(...sbox(-54, -61, 58, -59.4, 34, 34.4, OX_LT)); // lit north bevel of the house roof
  m.push(...sbox(-44, -58, -8, -50, 34, 38, DK, { ts: [0.94, 0.7] }));
  for (const cx of [26, 38]) {
    m.push(...disc(cx, -55, 4.2, 34, 44, GM, { ts: 0.9 }, 12));
    m.push(...disc(cx, -55, 2.6, 44, 44.6, DK, {}, 10));
  }
  m.push(...sbox(48, -60, 66, -48, 34, 42, GM, { ts: [0.92, 0.85] }));
  m.push(...sbox(70, -64, 76, -46, Z, 48, OX, { ts: [0.7, 0.9] })); // radar mast

  // ── F. Armoured core housing (the raised bridge, the brightest mass) — the core sprite sits on its roof at (0,-16)
  // f5: the roof is a recessed well, not a flat slab: a pale outer rim, one darker step down, then a dark floor
  //     around the iris, so the rim throws a hard shadow into the well and the core reads sunk into its housing.
  const house = oct(-30, -44, 30, 10, 6);
  m.push(...slab(house, Z, HOUSE_Z - WELL_D, PLATE_FLOOR, { ts: [0.9, 0.93], side: GM_DK }));
  m.push(...ring(house, oct(-25, -39, 25, 5, 5), HOUSE_Z - WELL_D, HOUSE_Z, PLATE, GM_DK));
  m.push(...ring(oct(-25, -39, 25, 5, 5), oct(-21, -35, 21, 1, 4), HOUSE_Z - WELL_D, HOUSE_Z - WELL_D / 2, PLATE_STEP, GM_DK));
  // 2 px near-white bevel along the rim's north and west edges
  m.push(...sbox(-23, -43, 23, -41, HOUSE_Z, HOUSE_Z + 0.5, PLATE_HI));
  m.push(...sbox(-29, -37, -27, 3, HOUSE_Z, HOUSE_Z + 0.5, PLATE_HI));
  m.push(...disc(0, -16, 17, HOUSE_Z - WELL_D, HOUSE_Z - WELL_D + 1.2, GM_DK, {}, 16)); // armoured iris collar on the well floor

  // ── G. A-frame boom pivot (left) with backreach and counterweight over the left rear
  m.push(...slab([[-98, -60], [-62, -60], [-62, -40], [-98, -40]], Z - 4, 40, OX, { ts: [0.75, 0.6] }));
  m.push(...sbox(BOOM_X0 - 2, -66, BOOM_X1 + 2, -46, 40, BOOM_Z1 + 1, OX_DK, { ts: [0.9, 0.9] }));
  // backreach girder and counterweight block
  m.push(...latticeY(BOOM_X0, BOOM_X1, -86, -64, BOOM_Z0 - 2, BOOM_Z1 - 1, OX, 6));
  m.push(...sbox(-100, -92, -56, -76, 40, 54, GM, { ts: [0.94, 0.8], side: GM_DK }));
  m.push(...sbox(-98, -91, -58, -89.6, 54, 54.4, PLATE_HI)); // lit north bevel of the counterweight
  // the boom itself is its own sprite; here it only throws its shadow over the deck
  m.push(...boomMesh('intact', true));
  return m;
}

export function hullDecals(): Decal[] {
  const Z = DECK_Z;
  const d: Decal[] = [];
  // hazard bands: deck front lip, bay mouth, counterweight
  d.push(hazard(-72, 44, -31, 46, Z + PLATE_H));
  d.push(hazard(31, 44, 72, 46, Z + PLATE_H));
  d.push(hazard(-25, 23, 25, 25, Z));
  d.push(hazard(-98, -80, -58, -78, 54));
  // f1: one stencil, one grille, one short rivet row (was 2 stencils, 3 grilles, 53 rivets, 2 ladders)
  d.push(stencil('C-2', 40, 26, Z + PLATE_H + 1.5, 'marking_yellow', 0));
  d.push(grille(-6, -58, 18, -50, 34));
  d.push(...rivets(-18, -43, 18, -43, HOUSE_Z, 5, 'crane_gunmetal', 1));
  // cab glazing (visible south face) and core-housing slit windows
  d.push({ at: at(50, -48, 34.5), px: Array.from({ length: 14 }, (_, i) => [i, 0, 'glass', i % 4 === 0 ? 1 : 2] as [number, number, string, number]) });
  d.push({ at: at(-14, 10, 30), px: Array.from({ length: 28 }, (_, i) => [i, 0, 'glass', i % 7 === 0 ? 0 : 1] as [number, number, string, number]) });
  return d;
}

export const HULL_SPEC: RenderSpec = {
  w: 222, h: 178, ax: 111, ay: 98,
  coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 220,
  noCrease: ['marking_yellow', 'core_amber', 'glass'], contrast: 'punchy',
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 2. Crawler bogies (two per side), 4 animation frames of rolling cleats
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function trackMesh(side: -1 | 1, frame: number): Mesh {
  const m: Mesh = [];
  const xc = side * 98;
  for (const [ya, yb] of [[-62, -8], [6, 60]] as const) {
    for (const bx of [xc - 9, xc + 9]) {
      // belt
      m.push(...sbox(bx - 5, ya, bx + 5, yb, 0, 9, DK, { ts: [0.9, 0.97] }));
      // cleats: raised bars every 4 px, phase-shifted per frame (they roll toward the rear)
      for (let y = ya + 1 + ((frame % 4) + 4) % 4; y < yb - 1.5; y += 4) {
        m.push(...sbox(bx - 4.4, y, bx + 4.4, y + 1.4, 9, 9.8, DK_LT));
      }
    }
    // bogie frame between the belts, with sprocket hubs at both ends
    m.push(...sbox(xc - 4, ya + 2, xc + 4, yb - 2, 0, 11, GM, { ts: [0.8, 0.96] }));
    for (const yy of [ya + 4, yb - 4]) m.push(...disc(xc, yy, 3.2, 11, 12, GM_LT, {}, 10));
    // mud guards over the belt ends
    for (const yy of [ya, yb - 4]) m.push(...sbox(xc - 15, yy, xc + 15, yy + 4, 9, 11.5, OX, { ts: [0.96, 0.7] }));
  }
  return m;
}
export const TRACK_SPEC: RenderSpec = { w: 36, h: 136, ax: 18, ay: 68, coverage: 7, edgeStep: 0.6, oblique: O };
/** Track frame offset so the sprite is centred on its bogie column. */
export const TRACK_X = 98;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 3. Boom sprite (own layer: intact / damaged / buckled) and the falling boom of the wreck
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const BOOM_SPEC: RenderSpec = { w: 64, h: 206, ax: 112, ay: 64, coverage: 6, edgeStep: 1.2, oblique: O };

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 4. Trolley, hook block, cable, radar, lamps
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Trolley riding the boom rails (screen-centred on its own origin, roof at the boom top). */
export function trolleyMesh(): Mesh {
  const m: Mesh = [];
  m.push(...sbox(-9, -5, 9, 5, 0, 4, GM, { ts: [0.9, 0.8] }));
  m.push(...sbox(-6, -3, 6, 3, 4, 6, OX, { ts: 0.85 }));
  for (const s of [-1, 1]) m.push(...sbox(s * 8 - 1, -6, s * 8 + 1, 6, 1, 3, DK_LT));
  m.push(...disc(0, 0, 1.6, 6, 6.6, DK, {}, 8));
  return m;
}
export const TROLLEY_SPEC: RenderSpec = { w: 22, h: 16, ax: 11, ay: 8, coverage: 6, edgeStep: 0.8, oblique: O };

/** Hook block with a hanging cargo container (it hangs low: lots of air under the boom). */
export function hookMesh(): Mesh {
  const m: Mesh = [];
  m.push(...sbox(-10, -4, 10, 4, 0, 6, OX, { ts: [0.94, 0.8] }));
  for (let x = -9; x < 9; x += 3) m.push(...sbox(x, -4, x + 1.1, 4, 6, 6.6, OX_LT));
  m.push(...sbox(-3, -2, 3, 2, 6, 9, YL, { ts: 0.8 }));
  return m;
}
export const HOOK_SPEC: RenderSpec = { w: 24, h: 14, ax: 12, ay: 7, coverage: 6, edgeStep: 0.8, oblique: O, noCrease: ['marking_yellow'] };

export function radarMesh(frame: number, frames: number): Mesh {
  const a = (frame / frames) * Math.PI;
  const m: Mesh = [];
  m.push(...sbox(-11, -2.2, 11, 1, 3, 5, GM_LT, { ts: [0.96, 0.6], shift: [0, -0.4] }));
  m.push(...sbox(-11, 1, 11, 2.4, 2.4, 3.4, OX));
  for (let x = -9; x <= 9; x += 3) m.push(...sbox(x - 0.4, -2.2, x + 0.4, 1, 5, 5.5, GM));
  m.push(...disc(0, 0, 2.6, 0, 3, DK, {}, 8));
  return rotZ(m, a);
}
export const RADAR_SPEC: RenderSpec = { w: 28, h: 28, ax: 14, ay: 14, coverage: 6, edgeStep: 0.6, oblique: O };

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 5. Shoulder main-gun turrets (9 direction frames, d04 = south), lower casemates, forward crawler
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Heavy twin-gun turret. Built pointing south (+y), then turned; ring centre = sprite anchor. */
export function turretMesh(rot: number): Mesh {
  const m: Mesh = [];
  // armoured gun-house: flat rear, sloped cheeks, rounded mantlet
  const house: P2[] = [[-11, -10], [11, -10], [13, -4], [12, 6], [7, 11], [-7, 11], [-12, 6], [-13, -4]];
  m.push(...prism(house, 0, 8, { ...GM, topScale: [0.86, 0.84], topShift: [0, -0.8], sideMat: GM_DK }));
  m.push(...box(-6, -9, 6, -4, 8, 9.5, { ...DK, topScale: 0.85 })); // rear vent box
  m.push(...box(-9, 3, 9, 10, 5, 8.4, { ...GM_LT, topScale: [0.92, 0.7] })); // mantlet
  m.push(...box(-11, -2, -8, 4, 8, 8.8, OX)); // oxide recognition stripe
  m.push(...box(8, -2, 11, 4, 8, 8.8, OX));
  for (const s of [-1, 1]) m.push(...box(s * 13 - 1.5, -3, s * 13 + 1.5, 1, 4, 6.6, DK_LT)); // rangefinder ears
  // long barrels with muzzle brakes
  for (const bx of [-4, 4]) {
    m.push(...box(bx - 1.3, 8, bx + 1.3, 27, 4, 6.4, GM_LT));
    m.push(...box(bx - 2, 25, bx + 2, 30, 3.6, 6.8, DK_LT));
    m.push(...box(bx - 2.1, 27, bx + 2.1, 28, 3.6, 7, DK));
  }
  m.push(...box(-3, -7, 3, -2, 9.5, 11, GM_LT)); // commander's cupola
  return rotZ(m, rot);
}
export const TURRET_SPEC: RenderSpec = { w: 66, h: 66, ax: 33, ay: 33, coverage: 6, edgeStep: 0.9, oblique: O, castShadow: true };

/** Lower casemate: armoured box with a sloped glacis and twin stubby heavy guns firing straight down. */
export function casemateMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  const body: P2[] = [[-13, -10], [13, -10], [14, -6], [14, 6], [10, 10], [-10, 10], [-14, 6], [-14, -6]];
  m.push(...prism(body.map(([x, y]) => [x, y + 7 * O] as P2), 0, 7, { ...OX, topScale: [0.84, 0.72], topShift: [0, -1.6], sideMat: OX_DK }));
  m.push(...box(-9, -8 + 7 * O, 9, -3 + 7 * O, 7, 8.4, { ...DK, topScale: 0.85 }));
  for (const bx of [-5, 5]) {
    m.push(...box(bx - 2, 6, bx + 2, 18, 2.5, 5.2, GM_LT));
    m.push(...box(bx - 2.6, 15, bx + 2.6, 19, 2.2, 5.6, DK_LT));
  }
  m.push(...box(side < 0 ? -12 : 6, -9 + 7 * O, side < 0 ? -6 : 12, -6 + 7 * O, 7, 7.8, YL));
  return m;
}
export const CASEMATE_SPEC: RenderSpec = { w: 34, h: 38, ax: 17, ay: 15, coverage: 6, edgeStep: 0.9, oblique: O, noCrease: ['marking_yellow'] };

/** Forward missile crawler: small tracked carrier with a 5-tube launcher, patrolling in front of the bay. */
export function crawlerMesh(frame: number): Mesh {
  const m: Mesh = [];
  for (const s of [-1, 1]) {
    m.push(...box(s * 13 - 4, -13, s * 13 + 4, 13, 0, 6, { ...DK, topScale: [0.86, 0.96] }));
    for (let y = -12 + (frame % 2) * 2; y < 12; y += 4) m.push(...box(s * 13 - 3.4, y, s * 13 + 3.4, y + 1.2, 6, 6.7, DK_LT));
  }
  const hull: P2[] = [[-10, -14], [10, -14], [12, -8], [12, 10], [7, 15], [-7, 15], [-12, 10], [-12, -8]];
  m.push(...prism(hull.map(([x, y]) => [x, y + 9 * O] as P2), 2, 9, { ...OX, topScale: [0.86, 0.86], sideMat: OX_DK }));
  // launcher box: five tubes facing south, warheads showing
  m.push(...box(-9.5, -4 + 13 * O, 9.5, 7 + 13 * O, 9, 13, { ...GM, topScale: [0.94, 0.86] }));
  for (let i = -2; i <= 2; i++) {
    m.push(...box(i * 3.6 - 1.3, 5 + 13 * O, i * 3.6 + 1.3, 10 + 13 * O, 9.6, 12.4, DK));
    m.push(...box(i * 3.6 - 0.9, 8 + 13 * O, i * 3.6 + 0.9, 10.5 + 13 * O, 10, 12, { mat: 'marking_yellow', bias: i === 0 ? 1 : 0 }));
  }
  m.push(...box(-4, -12 + 9 * O, 4, -7 + 9 * O, 9, 10.5, YL));
  return m;
}
export const CRAWLER_SPEC: RenderSpec = { w: 40, h: 40, ax: 20, ay: 19, coverage: 6, edgeStep: 0.9, oblique: O, noCrease: ['marking_yellow'] };

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 6. Core: locked hatch (glow through armoured slits), open bay, exposed reactor, sliding shutter leaves
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 16, 16, 16, Math.PI / 16), 0, 2, { ...GM_DK }));
  if (state === 'locked') {
    // two armoured leaves meeting in the middle, with three amber glow slits through the armour
    m.push(...box(-14, -12, -0.6, 12, 2, 4.6, { ...GM, topScale: [0.9, 0.92] }));
    m.push(...box(0.6, -12, 14, 12, 2, 4.6, { ...GM, topScale: [0.9, 0.92] }));
    // vertical glow slits cut through both leaves, a bright furnace line where they meet
    for (const x of [-10, -6, 6, 10]) m.push(...box(x - 0.7, -8, x + 0.7, 8, 4.6, 4.9, { mat: 'core_amber', bias: 1 }));
    m.push(...box(-0.6, -11, 0.6, 11, 2, 4.9, { mat: 'core_amber', bias: 2 }));
  } else {
    m.push(...prism(ngon(0, 0, 13, 13, 16, Math.PI / 16), 0.5, 2.2, { ...DK }));
    m.push(...prism(ngon(0, 0, 10, 10, 16, Math.PI / 16), 2, 3, { mat: 'core_amber', bias: state === 'exposed' ? 0 : -1 }));
    m.push(...prism(ngon(0, 0, 6.5, 6.5, 12, Math.PI / 12), 3, 4.6, { mat: 'core_amber', bias: state === 'exposed' ? 2 : 1 }));
    if (state === 'exposed') m.push(...prism(ngon(0, 0, 3, 3, 8), 4.6, 5.2, { mat: 'core_amber', bias: 3 }));
  }
  return m;
}
export const CORE_SPEC: RenderSpec = { w: 38, h: 38, ax: 19, ay: 19, coverage: 6, edgeStep: 0.8, oblique: 0, noCrease: ['core_amber'] };

export function shutterMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...box(-7, -12, 7, 12, 0, 3, { ...GM, topScale: [0.86, 0.92] }));
  m.push(...box(side < 0 ? 4 : -7, -12, side < 0 ? 7 : -4, 12, 3, 3.6, YL));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 16, h: 26, ax: 8, ay: 13, coverage: 6, edgeStep: 0.8, oblique: 0, noCrease: ['marking_yellow'] };

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 7. Damage: turret wrecks, hull damage overlays per tier, the collapsed-crane wreck
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function turretWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  const torn: P2[] = v === 0
    ? [[-10, -9], [6, -11], [12, -2], [9, 9], [-4, 11], [-12, 4]]
    : [[-8, -11], [10, -8], [12, 4], [4, 12], [-9, 9], [-12, -2]];
  m.push(...prism(torn, 0, 4.5, { ...DK, topScale: 0.8 }));
  m.push(...prism(torn.map(([x, y]) => [x * 0.55, y * 0.55] as P2), 4.5, 5, { mat: 'core_amber', bias: -1 }));
  // a snapped barrel lying askew
  const barrel = box(-1.3, 4, 1.3, 20, 1, 3.4, GM_DK);
  m.push(...rotZ(barrel, v === 0 ? 0.7 : -0.9));
  return m;
}
export const TURRET_WRECK_SPEC: RenderSpec = { w: 40, h: 40, ax: 20, ay: 20, coverage: 7, edgeStep: 0.8, oblique: O, noCrease: ['core_amber'] };

/** Collapsed crane: the deck torn, the boom fallen diagonally across it, legs splayed. Drawn blackened and scorched. */
export function wreckMesh(): Mesh {
  // The real hull, collapsed: every height crushed, both halves sagging into a torn central chasm and pushed apart,
  // plating scorched one step darker, glass gone dark; the boom has fallen across the wreck.
  const sag = (x: number): number => Math.max(0, 34 - Math.abs(x)) * 0.32;
  const crush = (t: Mesh, side: number): Mesh => t.map((tri) => {
    const mat = tri.mat === 'glass' || tri.mat === 'marking_yellow' ? 'dark_metal' : tri.mat;
    const bias = (tri.mat === 'core_amber' ? 0 : -1) + Math.min(0, tri.bias);
    return {
      mat, bias,
      p: tri.p.map(([x, y, z]) => {
        const zz = Math.max(0, z * 0.62 - sag(x) - (Math.abs(x) > 86 ? 2 : 0));
        // keep the roof's screen position honest under the crushed height (oblique lift)
        return [x + side * 3, y + (z - zz) * O * 0.55, zz] as V3;
      }) as [V3, V3, V3],
    };
  });
  const m: Mesh = [];
  for (const tri of hullMesh()) {
    if (tri.mat === CASTER) continue;
    const cx = (tri.p[0][0] + tri.p[1][0] + tri.p[2][0]) / 3;
    if (Math.abs(cx) < 3) continue; // the chasm
    m.push(...crush([tri], cx < 0 ? -1 : 1));
  }
  for (const s of [-1, 1] as const) m.push(...crush(trackMesh(s, 0), s));
  // fallen boom: pivots off its root and lies across the wreck toward the right half, crushed flat and kinked
  const boom = boomMesh('buckled').map((tri) => ({ ...tri, bias: tri.bias - 1, p: tri.p.map(([x, y, z]) => [x, y, Math.max(1, z * 0.18 + 14)] as V3) as [V3, V3, V3] }));
  m.push(...rotZ(boom, -0.95, (BOOM_X0 + BOOM_X1) / 2, BOOM_ROOT_Y));
  // glowing torn seam down the chasm floor
  m.push(...slab([[-3, -40], [3, -42], [4, 30], [-3, 34]], 0, 3, { mat: 'core_amber', bias: -1 }));
  return m;
}
/** Centred on the boss origin (the split-hulk pass anchors each half at its centre). */
export const WRECK_SPEC: RenderSpec = { w: 222, h: 196, ax: 111, ay: 98, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 160, noCrease: ['core_amber'] };

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 8. 2D post passes on rendered frames
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const hexRgb = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const keyOf = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b;
const RAMP_OF = new Map<number, [string, number]>();
for (const [name, ramp] of Object.entries(RAMPS)) ramp.forEach((h, t) => { const [r, g, b] = hexRgb(h); if (!RAMP_OF.has(keyOf(r, g, b))) RAMP_OF.set(keyOf(r, g, b), [name, t]); });

/** Ramp + tone of a frame pixel (or null for transparent / outline). */
export function rampAt(f: Frame, x: number, y: number): [string, number] | null {
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return null;
  const i = (y * f.w + x) * 4;
  if (!f.rgba[i + 3]) return null;
  return RAMP_OF.get(keyOf(f.rgba[i]!, f.rgba[i + 1]!, f.rgba[i + 2]!)) ?? null;
}
export function setPx(f: Frame, x: number, y: number, ramp: string, tone: number): void {
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return;
  const r = RAMPS[ramp]!;
  const [cr, cg, cb] = hexRgb(r[Math.max(0, Math.min(r.length - 1, tone))]!);
  f.rgba.set([cr, cg, cb, 255], (y * f.w + x) * 4);
}
