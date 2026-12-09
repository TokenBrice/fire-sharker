// Core Sector 4 boss `boss_s4_twin_leviathan`, v0.8 wave 4 task k4 rebuild: a twin-hulled desert land-leviathan seen
// from above — two enormous armoured crawler hulls (a catamaran of land battleships), each riding a huge outer and a
// narrow inner track, joined by a bridging truss that carries the command castle. Each hull carries its own reactor
// core, so the fight reads as "kill both halves". The machine reverses north up the bastion runway with its bow (ram
// plough, guns) toward the player; the stage scroll is its ground speed.
//
// Track L geometry with oblique lift `O`: every roof is placed by its SCREEN position, so the sim sockets land exactly
// where the sim puts them. Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/bosses.ts):
//   turrets fl/fr (±46, 18) and rl/rr (±46, -18), r 11 · cores l/r (±34, 0), r 11. The sim never moves them apart
//   (`twin_orbit` with separationFx 0), so the two hulls are one rigid machine until a hull dies (render-only drag).
// Levels (z, model px): track run 9 · main deck 12 · citadel 16 · engine house 22 / stacks 31 · bridge truss 18..28 ·
// command castle 35 / 41 / mast 49.
//
// The hull sprites never include the tracks (animated separately) or the bridge (it breaks); both throw their cast
// shadows into the hull renders as invisible casters.

import { recolor, translate, type Mesh, type P2, type V3 } from '../../mesh.ts';
import { CASTER, type Decal, type RenderSpec } from '../../render.ts';
import {
  DK, DK_DK, DK_LT, IV, IV_DK, IV_LT, OR, ST, ST_DK,
  O, at, disc, sbox, side, slab,
} from './lib.ts';

export const DECK_Z = 12;
export const CITADEL_Z = 16;
export const ENGINE_Z = 22;
export const STACK_Z = 31;
export const TRACK_Z = 9;

/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  turrets: { fl: [-46, 18], rl: [-46, -18], fr: [46, 18], rr: [46, -18] },
  cores: { l: [-34, 0], r: [34, 0] },
} as const;

export type Side = -1 | 1;
export type Variant = 'A' | 'B';
export type TrackKind = 'o' | 'i';

/** Track bands in outboard coordinates u = s * x, and their screen y extent. */
export const TRACKS: Record<TrackKind, readonly [number, number]> = { o: [72, 92], i: [12, 22] };
export const TRACK_Y: readonly [number, number] = [-60, 57];
/** Track centres (screen x) per side, used by the runtime rig to place the animated track frames. */
export const trackX = (s: Side, k: TrackKind): number => (s * (TRACKS[k][0] + TRACKS[k][1])) / 2;
/** Track tread plate pitch (px) = animation frames per cycle. */
export const TRACK_FRAMES = 4;

/** Hull planform in outboard coordinates (u, y): long armoured crawler body, bow chisel at the south end. */
export function hullPlan(v: Variant = 'A'): P2[] {
  if (v === 'B') return [[22, -64], [72, -64], [72, 42], [62, 54], [30, 54], [22, 44]];
  return [[24, -63], [68, -63], [72, -58], [72, 42], [64, 52], [30, 52], [22, 44], [22, -58]];
}

/** Stern exhaust stacks per side (screen), the radar mast (starboard hull) and the port AA mount. */
export const STACKS = (s: Side): P2[] => [[s * 40, -51], [s * 54, -51]];
export const RADAR: P2 = [62, -31];
export const AA_MOUNT: P2 = [-60, 38];
/** Bridge sections (screen x). The castle sits off-centre to port on the centre section. */
export const BRIDGE_X = { root: 34, joint: 18 } as const;
export const GIRDERS: readonly (readonly [number, number])[] = [[-45, -38], [-21, -14]];
export const CASTLE: P2 = [-6, -30];
export const MAST: P2 = [3, -44];
/** Running lamps (screen) for the overlay: bow corners per hull, castle mast, girder ends. */
export const BOW_LAMPS: readonly P2[] = [[-70, 54], [-22, 54], [22, 54], [70, 54]];

/** One crawler hull (no tracks, no bridge). `bridge` (if given) is baked in as an invisible shadow caster. */
export function hullMesh(s: Side, v: Variant = 'A', opts: { caster?: Mesh } = {}): Mesh {
  const m: Mesh = [];
  const P = (poly: readonly P2[]) => side(poly, s);
  const Z = DECK_Z;
  // ── A. Lower hull and main deck: deep blue-grey armour box with a bevelled deck edge; dark walls below
  m.push(...slab(P(hullPlan(v)), 2, Z, { mat: 'steel', bias: -2 }, { ts: [0.97, 0.985], side: { mat: 'steel', bias: -3 } }));
  // raised armour rails along both deck edges (lit bevel lines that break up the long deck)
  m.push(...slab(P([[68.5, -56], [71.5, -56], [71.5, 40], [68.5, 42]]), Z - 0.4, Z + 1.6, ST, { side: ST_DK }));
  m.push(...slab(P([[22.5, -54], [25.5, -54], [25.5, 42], [22.5, 40]]), Z - 0.4, Z + 1.6, ST, { side: ST_DK }));
  // signal-orange stripe along the outboard deck edge (the hull's identity line)
  m.push(...slab(P([[65, -40], [68, -40], [68, 30], [65, 30]]), Z - 0.4, Z + 0.25, OR));

  if (v === 'B') {
    m.push(...slab(P([[28, -32], [66, -32], [66, 30], [28, 30]]), Z, CITADEL_Z, ST, { ts: 0.96, side: ST_DK }));
    for (const [x, y] of [[46, 18], [46, -18]] as const) {
      m.push(...disc(s * x, y, 11.5, CITADEL_Z, CITADEL_Z + 1.6, IV, { side: ST_DK }, 24));
    }
    m.push(...disc(s * 34, 0, 12.5, CITADEL_Z, CITADEL_Z + 2.5, IV, { side: ST_DK }, 24));
    m.push(...sbox(s > 0 ? 50 : -54, 50, s > 0 ? 54 : -50, 58, 1, 8, IV));
    if (opts.caster) m.push(...opts.caster);
    return m;
  }

  // ── B. Citadel: the raised armoured deck that carries both turrets and the reactor cupola (one step up: lit bevel)
  m.push(...slab(P([[30, -33], [64, -33], [68, -28], [68, 26], [62, 33], [30, 33], [26, 28], [26, -28]]), Z, CITADEL_Z, ST_DK, { ts: [0.95, 0.975], side: { mat: 'steel', bias: -2 } }));
  // turret barbettes: bone-white collars round dark wells (the turrets sit in them)
  for (const [x, y] of [[46, 18], [46, -18]] as const) {
    m.push(...disc(s * x, y, 11.5, CITADEL_Z, CITADEL_Z + 1.8, IV_LT, { side: IV_DK, ts: 0.97 }, 24));
    m.push(...disc(s * x, y, 9.2, CITADEL_Z + 1.8, CITADEL_Z + 2, DK, {}, 20));
  }
  // reactor cupola collar: heavier bone-white ring with a signal-orange danger band (the core sprite sits inside)
  m.push(...disc(s * 34, 0, 13, CITADEL_Z, CITADEL_Z + 3, IV_LT, { side: IV_DK, ts: 0.97 }, 26));
  m.push(...disc(s * 34, 0, 11.6, CITADEL_Z + 3, CITADEL_Z + 3.3, OR, {}, 24));
  m.push(...disc(s * 34, 0, 10, CITADEL_Z + 3.3, CITADEL_Z + 3.5, DK_DK, {}, 22));

  // ── C. Bow: sloped glacis down to a bone-white ram plough with signal-orange chevrons (decals)
  m.push(...slab(P([[24, 36], [70, 36], [70, 44], [62, 52], [30, 52], [24, 46]]), 3, Z - 0.2, ST, { ts: [1, 0.55], shift: [0, -3.2], side: ST_DK }));
  m.push(...slab(P([[18, 51], [76, 51], [74, 57], [68, 60], [26, 60], [20, 57]]), 0.5, 8, IV_LT, { ts: [0.985, 0.5], shift: [0, -1.6], side: IV_DK }));

  // armoured fenders over the outer track at the bow and stern (the track runs bare between them)
  for (const [y0, y1] of [[-61, -45], [41, 57]] as const) {
    m.push(...slab(P([[70, y0], [93, y0], [94, y0 + 2], [94, y1 - 2], [92, y1], [70, y1]]), TRACK_Z - 1, TRACK_Z + 4, ST, { ts: [0.97, 0.9], side: ST_DK }));
    m.push(...slab(P([[88, y0 + 2], [91, y0 + 2], [91, y1 - 2], [88, y1 - 2]]), TRACK_Z + 3.6, TRACK_Z + 4.2, y0 > 0 ? OR : ST_DK));
  }
  // ventilator block outboard of the reactor cupola (dark grille between the turrets)
  m.push(...slab(P([[53, -5], [65, -5], [65, 5], [53, 5]]), CITADEL_Z - 0.5, CITADEL_Z + 2.2, DK_LT, { ts: 0.9, side: DK }));
  // fore-deck access hatches and an aft ammunition hoist (few, chunky)
  for (const [u, y] of [[36, 40], [54, 40]] as const) {
    m.push(...slab(P([[u - 4, y - 3], [u + 4, y - 3], [u + 4, y + 3], [u - 4, y + 3]]), Z - 1, Z + 1.2, ST, { ts: 0.8, side: ST_DK }));
  }
  m.push(...slab(P([[40, -37], [52, -37], [52, -34], [40, -34]]), Z - 1, Z + 1.4, DK_LT));
  // ── D. Stern engine house (the tallest hull mass, a long shadow), grille, orange roof band, twin exhaust stacks
  m.push(...slab(P([[30, -62], [66, -62], [66, -42], [60, -38], [36, -38], [30, -42]]), Z, ENGINE_Z, IV_LT, { ts: [0.95, 0.93], side: IV_DK }));
  m.push(...slab(P([[34, -60], [62, -60], [62, -58], [34, -58]]), ENGINE_Z - 0.6, ENGINE_Z + 0.3, OR));
  m.push(...slab(P([[35, -46], [61, -46], [61, -42], [35, -42]]), ENGINE_Z - 0.6, ENGINE_Z + 0.2, DK));
  for (const [x, y] of STACKS(s)) {
    m.push(...disc(x, y, 4.6, ENGINE_Z, STACK_Z, DK_LT, { side: DK }, 14));
    m.push(...disc(x, y, 2.8, STACK_Z, STACK_Z + 0.2, DK_DK, {}, 10));
  }

  // ── E. Asymmetry: a radar mast with a bone-white dish on the starboard hull, a twin AA mount on the port glacis
  if (s > 0) {
    m.push(...disc(RADAR[0], RADAR[1] + 4, 3.5, CITADEL_Z, CITADEL_Z + 2, ST_DK, {}, 10));
    m.push(...sbox(RADAR[0] - 1.2, RADAR[1] + 2, RADAR[0] + 1.2, RADAR[1] + 5, CITADEL_Z + 2, 27, DK_LT));
    m.push(...slab([[RADAR[0] - 7, RADAR[1] - 3], [RADAR[0] + 7, RADAR[1] - 3], [RADAR[0] + 6, RADAR[1] + 1], [RADAR[0] - 6, RADAR[1] + 1]], 27, 29, IV_LT, { side: IV_DK }));
  } else {
    m.push(...disc(AA_MOUNT[0], AA_MOUNT[1], 5, Z - 1, Z + 2.5, IV, { side: IV_DK }, 14));
    for (const dx of [-2, 2]) m.push(...sbox(AA_MOUNT[0] + dx - 0.7, AA_MOUNT[1], AA_MOUNT[0] + dx + 0.7, AA_MOUNT[1] + 9, Z + 1.5, Z + 2.6, DK_LT));
  }
  if (opts.caster) m.push(...opts.caster);
  return m;
}

/** Deck seams, engine grille louvres, plough chevrons. */
export function hullDecals(s: Side, v: Variant = 'A'): Decal[] {
  const d: Decal[] = [];
  if (v !== 'A') return d;
  // plough chevrons: diagonal signal-orange bands across the bone-white blade
  for (let u = 20; u <= 74; u++) {
    for (let y = 52; y <= 59; y++) {
      if (((u + (s > 0 ? y : -y) + 400) % 9) < 4) d.push({ at: at(s * u, y, 8), on: 'livery_ivory', px: [[0, 0, 'livery_orange', 2]] });
    }
  }
  // engine-house louvres: dark slots across the roof
  for (let y = -56; y <= -48; y += 2) d.push({ at: at(s * 36, y, ENGINE_Z), on: 'livery_ivory', px: Array.from({ length: 24 }, (_, i) => [s * i, 0, 'dark_metal', 1] as const) });
  // ventilator grille slots
  for (let y = -3; y <= 3; y += 2) d.push({ at: at(s * 55, y, CITADEL_Z + 2.2), on: 'dark_metal', px: Array.from({ length: 9 }, (_, i) => [s * i, 0, 'dark_metal', 0] as const) });
  // deck seams (sparse): two transverse seams fore and aft of the citadel
  for (const y of [-36, 34]) d.push({ at: at(s * 26, y, DECK_Z), on: 'steel', px: Array.from({ length: 40 }, (_, i) => [s * i, 0, 'steel', 1] as const) });
  return d;
}

/**
 * One track run (screen-centred on its own band): a long black tread with lit grouser plates every TRACK_FRAMES px,
 * advancing one px per frame toward the north (the top run moves with the machine), drive sprockets at both ends.
 */
export function trackMesh(s: Side, k: TrackKind, frame: number): Mesh {
  const [u0, u1] = TRACKS[k];
  const w = u1 - u0;
  const x0 = -w / 2, x1 = w / 2;
  const [y0, y1] = TRACK_Y;
  const m: Mesh = [];
  // track body with rounded (chamfered) sprocket ends
  m.push(...slab([[x0 + 1, y0], [x1 - 1, y0], [x1, y0 + 3], [x1, y1 - 3], [x1 - 1, y1], [x0 + 1, y1], [x0, y1 - 3], [x0, y0 + 3]], 0, TRACK_Z, DK, { ts: [1, 0.97], side: DK_DK }));
  // grouser plates: transverse bars, one px proud, pitch TRACK_FRAMES; the plates wrap over the sprocket ends
  const P = TRACK_FRAMES;
  for (let y = y0 + 2 - ((frame % P) + P) % P; y < y1 - 1; y += P) {
    if (y < y0 + 1) continue;
    m.push(...sbox(x0 + 0.6, y, x1 - 0.6, y + 2, TRACK_Z, TRACK_Z + 0.9, DK_LT));
  }
  // centre guide horns (outer tracks only): a dark slot down the middle
  if (k === 'o') m.push(...sbox(-1, y0 + 4, 1, y1 - 4, TRACK_Z, TRACK_Z + 1.05, DK_DK));
  void s;
  return m;
}

/** Track render spec: frame centred on the track band. */
export function trackSpec(k: TrackKind): RenderSpec {
  const w = TRACKS[k][1] - TRACKS[k][0];
  return { w: w + 4, h: 126, ax: (w + 4) >> 1, ay: 64, coverage: 7, edgeStep: 0.6, oblique: O, shadowReach: 220, contrast: 'punchy', maxColours: 16 };
}

// ── Bridge ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export type BridgeState = 'intact' | 'brk_l' | 'brk_r' | 'wreck';
type Section = 'L' | 'C' | 'R';

/** The bridge, split into sections: port root (x < -18), centre (castle), starboard root (x > 18). */
export function bridgeSections(): Record<Section, Mesh> {
  const J = BRIDGE_X.joint, R = BRIDGE_X.root;
  const L: Mesh = [], C: Mesh = [], Rr: Mesh = [];
  const girder = (x0: number, x1: number, out: Mesh) => {
    for (const [g0, g1] of GIRDERS) out.push(...sbox(x0, g0, x1, g1, 18, 28, IV_LT, { side: IV_DK, ts: [1, 0.8] }));
    // the truss deck between the girders: a dark lattice with lit cross-beams
    out.push(...sbox(x0, GIRDERS[0]![1], x1, GIRDERS[1]![0], 20, 23, DK));
    for (let x = Math.ceil(x0 / 7) * 7; x < x1 - 1; x += 7) out.push(...sbox(x, GIRDERS[0]![1], x + 2, GIRDERS[1]![0], 23, 24.5, ST));
  };
  girder(-R, -J, L);
  girder(-J, J, C);
  girder(J, R, Rr);
  // root pylons down to the hull decks
  for (const [s, out] of [[-1, L], [1, Rr]] as const) {
    out.push(...sbox(s * 34 - 4, -42, s * 34 + 4, -16, DECK_Z, 18, ST_DK));
  }
  // signal-orange joint bands at both breaking points (where the bridge fails)
  for (const x of [-J, J]) for (const [g0, g1] of GIRDERS) C.push(...sbox(x + (x < 0 ? 0 : -2.5), g0, x + (x < 0 ? 2.5 : 0), g1, 28, 28.3, OR));
  // command castle, off-centre to port: steel tier, bone-white bridge tier with a dark visor, mast
  const [cx, cy] = CASTLE;
  C.push(...slab([[cx - 13, cy - 19], [cx + 11, cy - 19], [cx + 14, cy - 15], [cx + 14, cy + 17], [cx - 13, cy + 17], [cx - 16, cy + 13], [cx - 16, cy - 15]], 24, 35, ST_DK, { ts: [0.94, 0.95], side: { mat: 'steel', bias: -2 } }));
  C.push(...slab([[cx - 10, cy - 15], [cx + 9, cy - 15], [cx + 11, cy - 12], [cx + 11, cy + 5], [cx - 10, cy + 5]], 35, 41, IV_LT, { ts: [0.95, 0.92], side: IV_DK }));
  C.push(...sbox(cx - 12, cy + 9, cx + 12, cy + 12, 35, 35.3, OR));
  C.push(...sbox(MAST[0] - 1.3, MAST[1] - 1.3, MAST[0] + 1.3, MAST[1] + 1.3, 41, 49, DK_LT));
  // rooftop rangefinder (a long dark bar with lit end caps) and a hatch break up the bone-white roof
  C.push(...sbox(cx - 10, cy - 8, cx + 6, cy - 5, 41, 43.2, ST_DK, { ts: [0.95, 0.8] }));
  for (const x of [cx - 12, cx + 6]) C.push(...sbox(x, cy - 9, x + 3, cy - 4, 40.5, 44, ST, { side: ST_DK }));
  C.push(...sbox(cx - 6, cy - 1, cx - 1, cy + 3, 41, 41.8, IV, { side: IV_DK }));
  return { L, C, R: Rr };
}

export function bridgeDecals(): Decal[] {
  const [cx, cy] = CASTLE;
  // castle visor: a dark glazing band on the bridge tier's south face, lit sill
  return [
    { at: at(cx - 9, cy + 6, 39), px: Array.from({ length: 19 }, (_, i) => [i, 0, 'dark_metal', 0] as const) },
    { at: at(cx - 9, cy + 7, 38), px: Array.from({ length: 19 }, (_, i) => [i, 0, 'dark_metal', i % 3 === 1 ? 2 : 1] as const) },
  ];
}

const mapPts = (mesh: Mesh, f: (p: V3) => V3): Mesh => mesh.map((t) => ({ ...t, p: t.p.map(f) as [V3, V3, V3] }));

/** A broken-off root section lying tilted on its dead hull: the inner end drops onto the deck. */
export function fallenRoot(s: Side): Mesh {
  const sec = bridgeSections()[s < 0 ? 'L' : 'R'];
  const R = BRIDGE_X.root, J = BRIDGE_X.joint;
  return mapPts(sec, ([x, y, z]) => {
    const t = Math.max(0, Math.min(1, (R - Math.abs(x)) / (R - J))); // 0 at the hull end, 1 at the torn joint
    const sy = y - z * O;
    const zz = Math.max(DECK_Z + 1, z - t * 11);
    return [x - s * t * 1.5, sy + t * 2 + zz * O, zz];
  });
}

/** Bridge mesh for a state (the dead hull's fallen root is part of the dead-hull sprite, not this one). */
export function bridgeMesh(state: BridgeState): Mesh {
  const { L, C, R } = bridgeSections();
  if (state === 'intact') return [...L, ...C, ...R];
  if (state === 'brk_l') return [...C, ...R, ...tornEnd(-1)];
  if (state === 'brk_r') return [...L, ...C, ...tornEnd(1)];
  // wreck: the centre section has come down between the hulls, nose-down to the south, the castle tier toppled
  const fallen = mapPts(C, ([x, y, z]) => {
    const sy = y - z * O;
    const zz = Math.max(0.3, z - 17 + (sy + 30) * -0.12);
    return [x, sy + 3 + zz * O, zz];
  });
  return fallen;
}

/** Torn girder stubs hanging off the centre section where the bridge failed (side s). */
function tornEnd(s: Side): Mesh {
  const J = BRIDGE_X.joint;
  const m: Mesh = [];
  for (const [g0, g1] of GIRDERS) {
    for (let i = 0; i < 3; i++) {
      const y = g0 + ((g1 - g0) * i) / 3;
      const len = 2 + ((i * 7 + (g0 & 3)) % 4);
      m.push(...sbox(s < 0 ? -J - len : J, y, s < 0 ? -J : J + len, y + 1.6, 22 - i * 1.5 - len * 0.6, 26 - i * 1.2, DK_LT));
    }
  }
  return m;
}

/** Bridge as an invisible shadow caster, for the hull and track renders. */
export const asCaster = (mesh: Mesh): Mesh => recolor(mesh, () => ({ mat: CASTER }));
export { translate };

/** Hull sprite frames are anchored on the boss origin. */
export function hullSpec(s: Side): RenderSpec {
  return {
    w: 100, h: 138, ax: s < 0 ? 96 : 4, ay: 68,
    coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 220, contrast: 'punchy', maxColours: 24,
    noCrease: ['livery_orange'],
  };
}
export const BRIDGE_SPEC: RenderSpec = {
  w: 74, h: 72, ax: 37, ay: 58, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 220, contrast: 'punchy', maxColours: 24,
  noCrease: ['livery_orange'],
};
