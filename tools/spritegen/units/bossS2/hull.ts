// Core Sector 2 boss `boss_s2_dreadnought`, v0.8 k2 rebuild: a brutal armoured sea fortress / monitor seen from above,
// bow up-screen (it holds station against the scrolling sea; its wake trails toward the player). Wide, low and heavy:
// a hexagonal armoured raft with a dark steel-blue belt, a light armour deck, a white citadel over the reactor, four
// twin main turrets on barbettes, two missile batteries, gun sponsons and long outrigger pontoons on truss arms.
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/bosses.ts):
//   core (0,0) r14 · turrets fl/fr (±36,18) r11 · turrets rl/rr (±38,-16) r11 · missile batteries aa_l/aa_r (±18,-22) r9.
// Levels (z, model px): waterline 0 · deck 6 · barbettes 9 · citadel 17 · conning tower 22/28 · mast 36.
// Every roof is placed by its SCREEN position (oblique lift `O`), so the sim sockets land exactly where the sim puts
// them; tall structures stand aft of the core so their lift never covers a part.

import type { Mesh, P2 } from '../../mesh.ts';
import { CASTER, type Decal, type RenderSpec } from '../../render.ts';
import {
  DECK, DECK_LT, DK, NV, NV_DK, NV_LT, O, RD_LT, WH, WH_DK, WH_LT, YL,
  at, disc, inflate, line, loft, mirrorOutline, oval, sbox, slab,
} from './lib.ts';

export const DECK_Z = 6;
export const BARBETTE_Z = 9;
export const CITADEL_Z = 20;
/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, 0],
  turrets: [[-36, 18], [36, 18], [-38, -16], [38, -16]],
  batteries: [[-18, -22], [18, -22]],
} as const;
/** Render-only secondary mounts [x, y, side]: on the gun sponsons and the outrigger pontoons. */
export const SECONDARIES: readonly (readonly [number, number, -1 | 1])[] = [[-63, 4, -1], [63, 4, 1], [-77, -16, -1], [77, -16, 1]];
/** Radar on the conning-tower mast (screen px of the antenna centre). */
export const RADAR: readonly [number, number] = [0, 27];
/** Exhaust uptake mouths (screen px), smoke rises from here. */
export const STACKS: readonly (readonly [number, number])[] = [[-23, 40], [23, 40]];
/** Outrigger pontoon centre lines (screen x) and bow/stern (screen y): pulled inboard to ±77 so Phase 1 sway never clips. */
export const PONTOON = { x: 77, bow: -48, stern: 32 } as const;

export type Variant = 'A' | 'B';

/** Main hull deck-edge outline (screen px, clockwise). A: sharp pointed-bow dreadnought trimaran; B: broad turtle-back. */
export function deckOutline(v: Variant = 'A'): P2[] {
  if (v === 'B') {
    return mirrorOutline([
      [0, -62], [20, -61], [40, -56], [56, -46], [66, -32], [72, -18], [84, -14], [90, -4], [90, 14], [84, 22], [72, 26],
      [68, 36], [56, 46], [36, 52], [16, 55], [0, 56],
    ]);
  }
  // sculpted dreadnought hull with a sharp pointed armoured prow (stays clear below HUD), broadsides, sponsons & stern
  return mirrorOutline([
    [0, -66], [12, -61], [28, -51], [46, -39], [58, -22], [60, -8],
    // gun sponson (render-only secondary mount at (±63,4))
    [67, -4], [70, 4], [67, 12],
    [60, 16], [58, 34], [46, 48], [22, 52], [0, 52],
  ]);
}

/** Right outrigger pontoon outline (screen px, clockwise): a slender trimaran float with a sharp pointed bow. */
export function pontoonOutline(): P2[] {
  const { x, bow, stern } = PONTOON;
  return [[x, bow], [x + 4, bow + 8], [x + 6, bow + 18], [x + 6, stern - 6], [x + 4.5, stern], [x - 4.5, stern], [x - 6, stern - 6], [x - 6, bow + 18], [x - 4, bow + 8]];
}
const mirrorX = (poly: readonly P2[]): P2[] => poly.map(([x, y]) => [-x, y] as P2).reverse();

export function hullMesh(v: Variant = 'A', opts: { readonly casters?: boolean } = {}): Mesh {
  const m: Mesh = [];
  const Z = DECK_Z;
  const deck = deckOutline(v);
  const lift = (poly: readonly P2[], z: number): P2[] => poly.map(([x, y]) => [x, y + z * O] as P2);

  // ── A. Hull: bold red-oxide boot stripe (waterline), sloped dark steel-blue armour belt, light armour deck above.
  m.push(...slab(inflate(deck, 5.2), 0, 1.4, RD_LT, { side: RD_LT }));
  m.push(...loft(lift(inflate(deck, 4.2), 1.4), lift(deck, Z - 1.6), 1.4, Z - 1.6, NV));
  // outer armoured walkway (dark steel-blue skirt with a bright lit edge), then the raised light armour deck
  m.push(...slab(deck, Z - 2.2, Z - 1.4, NV_DK));
  m.push(...slab(inflate(deck, -6.5), Z - 1.4, Z, DECK, { side: NV_LT }));
  // armoured deck plates: two big raised glacis panels either side of the centreline
  for (const s of [-1, 1] as const) {
    const plate: P2[] = s > 0
      ? [[28, -40], [44, -34], [52, -22], [54, -8], [48, -4], [28, -4]]
      : [[-28, -4], [-48, -4], [-54, -8], [-52, -22], [-44, -34], [-28, -40]];
    m.push(...slab(plate, Z, Z + 1.2, DECK_LT, { ts: 0.97 }));
  }

  // ── B. Pointed Bow: armoured forecastle spine, white V breakwater, anchor capstans & foredeck hatchway
  if (v === 'A') {
    m.push(...slab([[0, -63], [8, -58], [13, -44], [-13, -44], [-8, -58]], Z, Z + 2.4, NV, { ts: 0.92, side: NV_DK })); // dark forecastle prow spine
    m.push(...slab([[-34, -38], [0, -54], [34, -38], [34, -34], [0, -50], [-34, -34]], Z, Z + 4.8, WH_LT, { side: WH_DK }));
    // stepped foredeck armoured spine & hatch breaking up the open deck ahead of the missile batteries
    m.push(...sbox(-5, -47, 5, -28, Z, Z + 2.2, NV, { ts: [0.9, 0.92], side: NV_DK }));
    m.push(...sbox(-3, -43, 3, -33, Z + 2.2, Z + 3.0, WH, { side: WH_DK }));
    for (const s of [-1, 1] as const) {
      m.push(...disc(s * 7, -56, 2.4, Z + 2.4, Z + 4.0, NV_LT, { ts: 0.85 }, 10));
      m.push(...sbox(s * 18 - 1.5, -50, s * 18 + 1.5, -47, Z, Z + 1.8, NV_LT));
    }
  } else {
    m.push(...slab([[-40, -46], [0, -58], [40, -46], [40, -42], [0, -54], [-40, -42]], Z, Z + 4, WH_LT, { side: WH_DK }));
  }

  // ── C. Barbettes: armoured rings for the four twin turrets (turret sprites sit on the roofs)
  for (const [sx, sy] of SOCKETS.turrets) {
    m.push(...disc(sx, sy, 15.5, Z, BARBETTE_Z - 1, NV_DK, { ts: 0.96 }, 24));
    m.push(...disc(sx, sy, 14, BARBETTE_Z - 1, BARBETTE_Z, NV, { ts: 0.97 }, 24));
    m.push(...disc(sx, sy, 11.5, BARBETTE_Z, BARBETTE_Z + 0.3, DK, {}, 20));
  }
  // missile-battery plinths (the battery sprites sit on them)
  for (const [sx, sy] of SOCKETS.batteries) m.push(...sbox(sx - 11, sy - 10, sx + 11, sy + 9, Z, BARBETTE_Z, NV, { ts: [0.95, 0.92] }));

  // ── D. Citadel: the white armoured block over the reactor; the core sprite sits in its roof well at (0,0)
  const cit: P2[] = v === 'A'
    ? [[-24, -14], [24, -14], [29, -8], [29, 18], [23, 25], [-23, 25], [-29, 18], [-29, -8]]
    : [[-26, -16], [26, -16], [32, -9], [32, 20], [25, 28], [-25, 28], [-32, 20], [-32, -9]];
  m.push(...slab(cit, Z, CITADEL_Z, WH, { ts: [0.95, 0.93], side: WH_DK }));
  m.push(...disc(0, 0, 17, CITADEL_Z, CITADEL_Z + 0.5, NV_DK, { ts: 0.97 }, 24));
  m.push(...disc(0, 0, 15.5, CITADEL_Z + 0.5, CITADEL_Z + 0.7, DK, {}, 20));
  // ventilator cowls on the citadel's after corners
  for (const s of [-1, 1] as const) {
    m.push(...disc(s * 22, 20, 2.8, CITADEL_Z, CITADEL_Z + 3.4, NV_LT, { ts: 0.85 }, 10));
    m.push(...disc(s * 22, 20, 1.6, CITADEL_Z + 3.4, CITADEL_Z + 3.6, DK, {}, 8));
  }

  // ── E. Conning tower aft of the citadel (stepped, white upper works on a dark armoured base), mast for the radar
  const T = v === 'A' ? 0 : 3;
  m.push(...slab([[-15, 30 + T], [15, 30 + T], [18, 34 + T], [18, 44 + T], [-18, 44 + T], [-18, 34 + T]], Z, 20, NV, { ts: [0.96, 0.94], side: NV_DK }));
  m.push(...slab([[-11, 29 + T], [11, 29 + T], [13, 33 + T], [13, 40 + T], [-13, 40 + T], [-13, 33 + T]], 20, 28, WH_LT, { side: WH_DK }));
  m.push(...sbox(-18, 32 + T, 18, 35.5 + T, 26.5, 29, WH_LT, { side: WH_DK })); // bridge wings
  m.push(...sbox(-5, 30.5 + T, 5, 36 + T, 28, 31, NV, { side: NV_DK })); // dark bridge roof cupola
  m.push(...sbox(-2, 29 + T, 2, 33 + T, 31, 35, NV_LT)); // mast stump (radar is a render-only overlay above it)

  // ── F. Twin exhaust uptakes flanking the tower (black mouths, red-oxide bands)
  for (const [sx, sy] of STACKS) {
    m.push(...oval(sx, sy, 4.2, 5, Z, 15, WH, { ts: 0.96, side: WH_DK }, 14));
    m.push(...oval(sx, sy, 3, 3.6, 15, 15.3, DK, {}, 12));
  }

  // ── G. Stern: quarterdeck hatch with signal-yellow surround, bollards
  m.push(...sbox(-9, 44, 9, 50, Z, Z + 1, YL));
  m.push(...sbox(-7.5, 45, 7.5, 49, Z + 1, Z + 1.4, NV_DK));
  for (const s of [-1, 1] as const) m.push(...disc(s * 30, 44, 1.6, Z, Z + 2.2, NV_LT, {}, 8));

  if (v === 'A') {
    // ── H. Outriggers: slender pointed pontoons (prominent red boot stripe, steel belt, white deck) on compact truss arms
    for (const s of [-1, 1] as const) {
      const p = s > 0 ? pontoonOutline() : mirrorX(pontoonOutline());
      m.push(...slab(inflate(p, 2.8), 0, 1.3, RD_LT, { side: RD_LT }));
      m.push(...loft(lift(inflate(p, 2.2), 1.3), lift(p, 4.4), 1.3, 4.4, NV));
      m.push(...slab(p, 4, 4.6, WH));
      // compact truss arms linking main hull (±56) to pontoon (±72)
      for (const ay of [-22, 16]) {
        const x0 = s > 0 ? 55 : -72, x1 = s > 0 ? 72 : -55;
        m.push(...sbox(x0, ay - 3, x1, ay + 3, 1.5, 5.2, NV_LT, { ts: [1, 0.8], side: NV_DK }));
        m.push(...sbox(x0, ay - 0.8, x1, ay + 0.8, 5.2, 5.6, WH_LT));
      }
      // pontoon gear: a mount plinth forward, crane (port) or rangefinder dome (starboard) aft
      m.push(...disc(s * PONTOON.x, -16, 5.4, 4.6, 6, NV, { ts: 0.9 }, 14));
      if (s < 0) {
        m.push(...disc(-PONTOON.x, 16, 3.2, 4.6, 10, NV_LT, { ts: 0.85 }, 10));
        m.push(...slab([[-78, 14], [-75, 14], [-63, 27], [-65, 29]], 10, 11.6, YL));
        m.push(...sbox(-69, 24, -62, 29, 4.6, 7.4, WH, { ts: 0.85 })); // launch on deck chocks
      } else {
        m.push(...disc(PONTOON.x, 16, 4.6, 4.6, 9, WH, { ts: 0.75 }, 14));
        m.push(...disc(PONTOON.x, 16, 2.0, 9, 9.3, NV_DK, {}, 10));
      }
    }
  } else {
    // B: integral gun blisters on wide sponsons (no outriggers)
    for (const s of [-1, 1] as const) {
      m.push(...disc(s * 82, 4, 7, Z, Z + 3, NV, { ts: 0.9 }, 14));
      m.push(...sbox(s > 0 ? 66 : -72, -40, s > 0 ? 72 : -66, -28, Z, Z + 2, WH));
    }
  }

  // invisible caster so the overlay radar shades the deck under it
  if (opts.casters) m.push(...sbox(-7, 25 + T, 7, 28 + T, 36, 37, { mat: CASTER }));
  return m;
}

export function hullDecals(v: Variant = 'A'): Decal[] {
  const d: Decal[] = [];
  const Z = DECK_Z;
  // deck plate seams: a coarse grid of dark lines on the armour deck (big plates, restrained)
  for (let x = -60; x <= 60; x += 15) for (let y = -50; y < 50; y++) {
    if (((y + 64) % 32) < 1) continue;
    d.push({ at: at(x, y, Z + 0.01), on: 'heavy_slate', px: [[0, 0, 'heavy_slate', 2]] });
  }
  for (let y = -40; y <= 40; y += 20) d.push(line(-62, y, 62, y, Z, 'heavy_slate', 2, 'heavy_slate'));
  // signal-yellow chevrons on the bow ahead of the breakwater, and a yellow deck stripe framing the citadel
  for (const s of [-1, 1] as const) {
    for (const k of [0, 5]) d.push(line(s * 3, -56 + k + 2, s * 14, -51 + k + 2, Z, 'marking_yellow', 1, 'heavy_slate'));
  }
  d.push(line(-31, 28, 31, 28, Z, 'marking_yellow', 1, 'heavy_slate'));
  // bridge glazing on the tower's south face
  const T = v === 'A' ? 0 : 3;
  d.push(line(-9, 39 + T, 9, 39 + T, 21.2, 'navy_hull', 1));
  d.push(line(-8, 34 + T, 8, 34 + T, 28.4, 'navy_hull', 1));
  // hull number on the citadel's after face
  if (v === 'A') {
    for (const [x, y] of [[-4, 24], [-4, 23], [-3, 22], [-2, 22], [-1, 23], [-2, 24], [-3, 25], [-4, 26], [-1, 26], [1, 22], [3, 22], [2, 22], [2, 23], [2, 24], [2, 25], [2, 26]] as const) {
      d.push({ at: at(x, y, 17.01), on: 'ship_upper_pale', px: [[0, 0, 'navy_hull', 1]] });
    }
    // white catwalk stripes along the outrigger decks
    for (const s of [-1, 1] as const) d.push(line(s * PONTOON.x, -32, s * PONTOON.x, 26, 4.6, 'ship_boot_red', 2, 'ship_upper_pale'));
  }
  return d;
}

export const HULL_SPEC: RenderSpec = {
  w: 192, h: 146, ax: 96, ay: 80,
  coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 160, contrast: 'punchy', maxColours: 32,
  noCrease: ['glass', 'marking_yellow', 'core_amber'],
};
export const HULL_SPEC_B: RenderSpec = { ...HULL_SPEC, w: 200, h: 132, ax: 100, ay: 66 };
