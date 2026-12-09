// Core Sector 1 boss `boss_s1_colossus`, v0.8 wave 4 k1 rebuild: a land battleship seen from above. One broad armoured
// hull riding four separate track units at its corners, a red-oxide main deck, a sloped gunmetal bow glacis with a
// hazard-striped dozer ram, a stern engine block with two exhaust stacks, an offset bridge tower (starboard) and an AA
// platform (port), and in the middle a raised turret citadel carrying four barbettes around the armoured core housing.
// Track L geometry with oblique lift `O`: every roof is placed by its SCREEN position, so the sim sockets land exactly
// where the sim puts them; walls hang south of their roofs and show as faces.
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/bosses.ts):
//   core (0,0) r20 · turrets fl (-24,14), fr (23,14), rl (-24,-16), rr (23,-16) r12.
// The front turrets sit low on the citadel; the rear pair is superfiring on tall barbettes (their long barrels pass
// over the front turrets' roofs, the classic battleship stack). The tracks are separate animated sprites.
// Levels (z, model px): tracks 0..10 · hull 0..15 (deck) · bulwarks 18 · citadel 21 · engine block 23 · front barbettes
// 23 · rear barbettes 30 · core housing 31 · bridge 30 / 37 · mast 46.

import { rotZ, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import {
  DK, DK_LT, GM, GM_DK, GM_LT, HZ, IV, O, OX, OX_DK, OX_LT, PL, PL_LT,
  at, barrel, blk, both, line, octo, patch, ring, sbox, sidePoly, slab,
} from './lib.ts';

/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, 0],
  turrets: { fl: [-24, 14], fr: [23, 14], rl: [-24, -16], rr: [23, -16] },
} as const;

/** Heights (model px). */
export const Z = {
  track: 10, deck: 14, super: 21, citadel: 27, engine: 27, stack: 34, barbF: 29, barbR: 36, housing: 37, bridge: 31, cab: 38, mast: 48,
} as const;

/** Track unit centres (screen px of the belt's top surface) and belt size. Same table as the runtime rig. */
export const TRACKS: readonly (readonly [number, number])[] = [[-92, 54], [92, 54], [-92, -40], [92, -40]];
export const TRACK_W = 28;
export const TRACK_L = 56;

/** Render-only machinery (screen px from the origin); the overlay and the tests use the same numbers. */
export const MACHINE = {
  /** exhaust stack mouths (smoke, lunge flare) */
  stacks: [[-20, -64], [20, -64]],
  /** AA platform (port, render-only traversing twin gun) */
  aa: [-48, -46],
  /** bridge tower roof centre and mast lamp */
  bridge: [50, -48],
  mast: [53, -51],
  /** bow headlights and hazard blinkers (on the ram's ends) */
  headlights: [[-46, 63], [46, 63]],
  blinkers: [[-40, 84], [40, 84]],
  /** alarm beacons on the citadel corners (spin when the armour breaks) */
  alarms: [[-42, -34], [42, 28]],
} as const;

export type Variant = 'A' | 'B';

export const HULL_SPEC: RenderSpec = {
  w: 224, h: 200, ax: 112, ay: 100, castShadow: true, oblique: O, coverage: 7, edgeStep: 1.2,
  contrast: 'punchy', shadowReach: 200, maxColours: 30, noCrease: ['core_amber', 'marking_yellow', 'livery_ivory'],
};

/** Lower hull outline (screen, at deck height): a broad chamfered slab, narrower at the bow. */
export function hullOutline(v: Variant = 'A'): P2[] {
  if (v === 'B') return [[-60, -92], [60, -92], [70, -80], [70, 78], [50, 96], [-50, 96], [-70, 78], [-70, -80]];
  return [[-64, -70], [64, -70], [72, -62], [72, 28], [58, 58], [30, 80], [-30, 80], [-58, 58], [-72, 28], [-72, -62]];
}

/** One track belt (rolling: `phase` 0..3 shifts the grousers by one px per frame). Centred on its top surface. */
export function trackMesh(phase: number): Mesh {
  const m: Mesh = [];
  const hw = TRACK_W / 2, hl = TRACK_L / 2, z = Z.track;
  // belt body: a long stadium (rounded sprocket ends), dark rubber-steel
  const belt: P2[] = [];
  for (let i = 0; i <= 8; i++) { const a = Math.PI + (i / 8) * Math.PI; belt.push([Math.cos(a) * hw, -hl + hw * 0.55 + Math.sin(a) * hw * 0.55]); }
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI; belt.push([Math.cos(a) * hw, hl - hw * 0.55 + Math.sin(a) * hw * 0.55]); }
  m.push(...slab(belt, 0, z - 1, DK));
  // grouser bars across the top run every 4 px, lit steel, rolling with the phase
  for (let y = -hl + 3 + ((phase % 4) + 4) % 4; y < hl - 3; y += 4) m.push(...sbox(-hw + 1.5, y, hw - 1.5, y + 1.6, z - 1, z, DK_LT));
  // the guide horns down the middle of the belt
  m.push(...sbox(-1.2, -hl + 4, 1.2, hl - 4, z - 1, z - 0.6, DK));
  return m;
}
export const TRACK_SPEC: RenderSpec = {
  w: 32, h: 76, ax: 16, ay: 36, castShadow: true, oblique: O, coverage: 7, edgeStep: 0.8, contrast: 'punchy', maxColours: 8,
};

export function hullMesh(v: Variant = 'A'): Mesh {
  return v === 'B' ? hullMeshB() : hullMeshA();
}

function hullMeshA(): Mesh {
  const m: Mesh = [];
  const D = Z.deck, S = Z.super;
  // ── 1. Track arms: four armoured sponson arms reaching from the hull sides out to the track units (the belts are
  //    separate rolling sprites under the hull), hazard-striped where they meet the units
  m.push(...both((s) => [
    ...blk(sidePoly([[64, 40], [82, 40], [82, 64], [58, 64]], s), 0, 12, GM, GM_LT, PL, 2),
    ...blk(sidePoly([[68, -52], [82, -52], [82, -28], [68, -28]], s), 0, 12, GM, GM_LT, PL, 2),
  ]));
  // ── 2. Lower hull: a ship-shaped armoured slab (square stern, beam amidships, tapering bow), its low deck a dark
  //    gunmetal walkway round the superstructure
  m.push(...blk(hullOutline('A'), 0, D, GM_DK, GM_DK, PL, 2.5));
  // bow ram: hazard-striped dozer blade across the nose
  m.push(...blk([[-38, 79], [38, 79], [42, 84], [36, 90], [-36, 90], [-42, 84]], 0, 7, OX, HZ, OX_LT, 1.5));
  for (const s of [-1, 1] as const) m.push(...sbox(s * 46 - 3, 62, s * 46 + 3, 66, D, D + 2.4, IV)); // headlight housings
  // ── 3. Superstructure: the red-oxide main deck, one tier up, its walls dropping long shadows onto the walkway
  m.push(...blk(superOutline(), D, S, GM, OX, PL, 2.5));
  // forward hatches either side of the bow chevron
  m.push(...both((s) => blk(sidePoly([[28, 36], [42, 36], [42, 46], [28, 46]], s), S, S + 1.4, GM, GM_LT, PL, 1)));
  // secondary casemates amidships: armoured sponsons on both beams, twin guns trained outboard (static)
  m.push(...both((s) => [
    ...blk(sidePoly([[52, -20], [64, -20], [69, -14], [69, 4], [64, 10], [52, 10]], s), S - 3, S + 5, GM, GM, PL, 1.6),
    ...rotZ([...barrel(-3, 0, 13, 1.1, 0, GM_LT, 2), ...barrel(3, 0, 13, 1.1, 0, GM_LT, 2)], -s * Math.PI / 2).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x + s * 66, y - 5 + (S + 2.5) * O, z + S + 2.5]) as typeof t.p })),
  ]));
  // ── 4. Turret citadel: the raised gunmetal tier carrying the four barbettes and the core housing
  m.push(...blk(octo(-46, -38, 46, 32, 12), S, Z.citadel, GM, GM, PL, 2.5));
  for (const k of ['fl', 'fr'] as const) {
    const [x, y] = SOCKETS.turrets[k];
    m.push(...blk(ring(x, y, 14, 18), Z.citadel, Z.barbF, GM, GM_DK, PL, 1.2));
  }
  for (const k of ['rl', 'rr'] as const) {
    const [x, y] = SOCKETS.turrets[k];
    m.push(...blk(ring(x, y, 14, 18), Z.citadel, Z.barbR, GM, GM_DK, PL, 1.6));
  }
  // core housing: an armoured octagon, the core sprite sits on its roof
  m.push(...blk(octo(-15, -15, 15, 15, 5), Z.citadel, Z.housing, GM, GM_DK, PL, 2.2));
  // ── 5. Stern engine block (from the low deck up through the superstructure) with radiator grilles and two stacks
  m.push(...blk([[-32, -74], [32, -74], [36, -70], [36, -50], [-36, -50], [-36, -70]], D, Z.engine, GM, OX_DK, PL, 2));
  for (const [x, y] of MACHINE.stacks) {
    m.push(...blk(ring(x, y, 6, 12), Z.engine, Z.stack, GM, GM_DK, PL, 1.2));
    m.push(...slab(ring(x, y, 3.6, 10), Z.stack, Z.stack + 0.3, DK));
  }
  // ── 6. Bridge tower (starboard quarter): two stepped blocks, a visor band, a mast (the tallest point, long shadow)
  m.push(...blk([[40, -58], [56, -58], [60, -54], [60, -34], [40, -34]], S, Z.bridge, GM, OX, PL, 2));
  m.push(...blk([[43, -55], [57, -55], [57, -42], [43, -42]], Z.bridge, Z.cab, GM, GM_LT, PL, 1.6));
  m.push(...sbox(MACHINE.mast[0] - 1, MACHINE.mast[1] - 2, MACHINE.mast[0] + 1, MACHINE.mast[1] + 1, Z.cab, Z.mast, PL_LT));
  // ── 7. AA platform (port quarter): a round gunmetal pad (the twin AA gun is a render-only overlay sprite)
  m.push(...blk(ring(MACHINE.aa[0], MACHINE.aa[1], 10, 16), S, S + 3, GM, GM_DK, PL, 1.2));
  // side vents on the low deck walkway: dark grilles (restrained detail)
  m.push(...both((s) => slab(sidePoly([[62, 14], [68, 14], [68, 32], [62, 32]], s), D, D + 0.4, DK)));
  return m;
}

/** Superstructure outline (screen, at its roof height). */
export function superOutline(): P2[] {
  return [[-52, -60], [52, -60], [58, -52], [58, 26], [44, 48], [20, 62], [-20, 62], [-44, 48], [-58, 26], [-58, -52]];
}

/** Study B (not built into the pack): a longer, narrower mobile fortress with tandem tracks and a stepped keep. */
function hullMeshB(): Mesh {
  const m: Mesh = [];
  const D = Z.deck;
  m.push(...blk(hullOutline('B'), 0, D, GM, OX, PL, 3));
  m.push(...blk(octo(-40, -60, 40, 40, 12), D, Z.citadel, GM, GM_LT, PL, 2.5));
  m.push(...blk(octo(-28, -70, 28, -20, 8), Z.citadel, 30, GM, OX_DK, PL, 2));
  m.push(...blk(octo(-16, -64, 16, -36, 5), 30, 40, GM, GM_LT, PL, 2));
  for (const k of ['fl', 'fr', 'rl', 'rr'] as const) {
    const [x, y] = SOCKETS.turrets[k];
    m.push(...blk(ring(x, y, 13, 18), Z.citadel, Z.barbF, GM, GM_DK, PL, 1.2));
  }
  m.push(...blk(octo(-15, -15, 15, 15, 5), Z.citadel, Z.housing, GM, GM_DK, PL, 2.2));
  m.push(...blk([[-60, 92], [60, 92], [64, 100], [-64, 100]], 0, 6, OX, HZ, OX_LT, 1.5));
  return m;
}

/** Track positions for study B (two tandem pairs hugging the narrow hull). */
export const TRACKS_B: readonly (readonly [number, number])[] = [[-84, 50], [84, 50], [-84, -40], [84, -40]];

export function hullDecals(v: Variant = 'A'): Decal[] {
  const d: Decal[] = [];
  if (v !== 'A') return d;
  const S = Z.super;
  // hazard stripes on the dozer ram (yellow / black diagonals)
  const diag: [number, number, string, number][] = [];
  for (let k = 0; k < 4; k++) diag.push([k, k, 'dark_metal', 0], [k + 1, k, 'dark_metal', 0]);
  for (let x = -40; x <= 36; x += 6) d.push({ at: at(x, 81, 7), on: 'marking_yellow', px: diag });
  // hazard bands where the track arms meet the units
  for (const s of [-1, 1] as const) {
    for (const [y0, y1] of [[41, 63], [-51, -29]] as const) {
      const px: [number, number, string, number][] = [];
      for (let j = 0; j <= y1 - y0; j++) for (let i = 0; i < 3; i++) px.push([i, j, ((j + i) >> 2) % 2 ? 'dark_metal' : 'marking_yellow', ((j + i) >> 2) % 2 ? 0 : 1]);
      d.push({ at: at(s < 0 ? -81 : 78, y0, 12), px });
    }
  }
  // the chevron on the superstructure bow (points at the player): two bright strokes
  for (let i = 0; i < 9; i++) {
    d.push({ at: at(-9 + i, 46 + i, S), on: 'crane_oxide', px: [[0, 0, 'marking_yellow', 1], [0, 1, 'marking_yellow', 1], [1, 1, 'marking_yellow', 0]] });
    d.push({ at: at(9 - i, 46 + i, S), on: 'crane_oxide', px: [[0, 0, 'marking_yellow', 1], [0, 1, 'marking_yellow', 1], [-1, 1, 'marking_yellow', 0]] });
  }
  // deck plate seams on the superstructure (sparse, one tone darker)
  for (const y of [-40, 38]) d.push(line(-56, y, 56, y, S, 'crane_oxide', 1, 'crane_oxide'));
  // walkway plate seams across the low deck (one tone darker), rivet rows along the superstructure seams
  for (const s of [-1, 1] as const) {
    for (const y of [-44, -4, 36]) d.push(line(s * 59, y, s * 71, y, Z.deck, 'crane_gunmetal', 0, 'crane_gunmetal'));
    d.push(line(s * 30, 66, s * 44, 56, Z.deck, 'crane_gunmetal', 0, 'crane_gunmetal'));
  }
  for (const y of [-40, 38]) for (let x = -54; x <= 54; x += 4) d.push({ at: at(x, y + 1, S), on: 'crane_oxide', px: [[0, 0, 'crane_oxide', 3]] });
  // citadel roof: a seam ring round the barbettes and a few rivets
  d.push(line(-40, -1, -16, -1, Z.citadel, 'crane_gunmetal', 1, 'crane_gunmetal'));
  d.push(line(16, -1, 40, -1, Z.citadel, 'crane_gunmetal', 1, 'crane_gunmetal'));
  // radiator grilles on the engine block: dark slots
  for (let k = 0; k < 4; k++) d.push(line(-10, -70 + k * 5, 10, -70 + k * 5, Z.engine, 'dark_metal', 0, 'crane_oxide'));
  // bridge visor: dark glazing band with a lit sill on the cab's south face
  d.push(line(44, -40, 56, -40, Z.cab - 2, 'dark_metal', 0));
  // hull number on the port superstructure: an abstract stencil block pair
  d.push(patch(-52, 18, 3, 9, S, 'crane_plate', 3, 'crane_oxide'));
  d.push(patch(-47, 18, 6, 1, S, 'crane_plate', 3, 'crane_oxide'));
  d.push(patch(-47, 26, 6, 1, S, 'crane_plate', 3, 'crane_oxide'));
  d.push(patch(-47, 19, 1, 7, S, 'crane_plate', 3, 'crane_oxide'));
  d.push(patch(-42, 19, 1, 7, S, 'crane_plate', 3, 'crane_oxide'));
  return d;
}

export const HULL_SPEC_B: RenderSpec = { ...HULL_SPEC, w: 200, h: 224, ax: 100, ay: 112 };
