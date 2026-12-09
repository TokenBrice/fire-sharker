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

/** Track bands in outboard coordinates u = s * x, and their screen y extent (30%+ narrower treads). */
export const TRACKS: Record<TrackKind, readonly [number, number]> = { o: [77, 91], i: [15, 21] };
export const TRACK_Y: readonly [number, number] = [-54, 46];
/** Track centres (screen x) per side, used by the runtime rig to place the animated track frames. */
export const trackX = (s: Side, k: TrackKind): number => (s * (TRACKS[k][0] + TRACKS[k][1])) / 2;
/** Track tread plate pitch (px) = animation frames per cycle. */
export const TRACK_FRAMES = 4;

/** Hull planform in outboard coordinates (u, y): sculpted cruiser-crawler hull with an angular chisel prow (south) and tapered stern. */
export function hullPlan(v: Variant = 'A'): P2[] {
  if (v === 'B') return [[22, -60], [72, -60], [72, 42], [62, 54], [30, 54], [22, 44]];
  return [[22, -52], [32, -63], [64, -63], [75, -52], [77, -36], [77, 28], [70, 46], [55, 62], [39, 62], [25, 48], [22, 30]];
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
  // ── A. Lower hull and main deck: asymmetric deck heights! Starboard siege hull rides 3 px higher than port crane hull
  const deckZ = s > 0 ? Z + 2.5 : Z;
  const citZ = s > 0 ? CITADEL_Z + 2.5 : CITADEL_Z;
  m.push(...slab(P(hullPlan(v)), 2, deckZ, { mat: 'steel', bias: -2 }, { ts: [0.97, 0.985], side: { mat: 'steel', bias: -3 } }));
  // raised armour rails along deck edges (lit bevel lines)
  m.push(...slab(P([[73, -48], [76.5, -48], [76.5, 26], [73, 28]]), deckZ - 0.4, deckZ + 1.8, ST, { side: ST_DK }));
  m.push(...slab(P([[22.5, -48], [25.5, -48], [25.5, 28], [22.5, 26]]), deckZ - 0.4, deckZ + 1.6, ST, { side: ST_DK }));
  // signal-orange identity stripe along outboard edge
  m.push(...slab(P([[69.5, -34], [72.5, -34], [72.5, 22], [69.5, 22]]), deckZ - 0.4, deckZ + 0.3, OR));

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

  // ── B. Citadel: raised armoured deck carrying both turrets and the reactor cupola (stepped higher on starboard hull)
  m.push(...slab(P([[30, -33], [64, -33], [69, -28], [69, 26], [62, 33], [30, 33], [26, 28], [26, -28]]), deckZ, citZ, ST_DK, { ts: [0.95, 0.975], side: { mat: 'steel', bias: -2 } }));
  // turret barbettes: bone-white collars round dark wells
  for (const [x, y] of [[46, 18], [46, -18]] as const) {
    m.push(...disc(s * x, y, 11.5, citZ, citZ + 1.8, IV_LT, { side: IV_DK, ts: 0.97 }, 24));
    m.push(...disc(s * x, y, 9.2, citZ + 1.8, citZ + 2, DK, {}, 20));
  }
  // reactor cupola collar: heavier bone-white ring with a signal-orange danger band
  m.push(...disc(s * 34, 0, 13, citZ, citZ + 3, IV_LT, { side: IV_DK, ts: 0.97 }, 26));
  m.push(...disc(s * 34, 0, 11.6, citZ + 3, citZ + 3.3, OR, {}, 24));
  m.push(...disc(s * 34, 0, 10, citZ + 3.3, citZ + 3.5, DK_DK, {}, 22));

  // ── C. Shaped prow / chisel bow: sloped steel fore-glacis stepping down to a prominent pointed bone-white wedge prow beak
  m.push(...slab(P([[25, 32], [72, 32], [68, 46], [56, 56], [38, 56], [28, 46]]), 4, deckZ + 0.4, ST, { ts: [0.94, 0.78], shift: [0, -2.0], side: ST_DK }));
  // prominent bone-white pointed prow armour cap & ram nose extending cleanly forward to y = 66
  m.push(...slab(P([[31, 46], [63, 46], [56, 65], [38, 65]]), 3, deckZ + 1.4, IV_LT, { ts: [0.9, 0.76], shift: [0, -1.0], side: IV_DK }));
  m.push(...slab(P([[44.5, 45], [49.5, 45], [49, 66], [45, 66]]), deckZ + 1.4, deckZ + 2.6, ST_DK, { side: DK })); // central prow cutter keel
  // heavy angled armoured track hoods shrouding bow and stern of the slimmed outer tracks
  for (const [y0, y1] of [[-55, -35], [27, 47]] as const) {
    m.push(...slab(P([[75, y0], [92, y0 + 2], [93, y0 + 5], [93, y1 - 4], [91, y1], [75, y1]]), TRACK_Z - 1, TRACK_Z + 4.8, ST, { ts: [0.94, 0.88], side: ST_DK }));
    m.push(...slab(P([[78, y0 + 4], [89, y0 + 4], [89, y1 - 4], [78, y1 - 4]]), TRACK_Z + 4.8, TRACK_Z + 5.6, y0 > 0 ? IV : ST_DK, { side: IV_DK }));
    if (y0 > 0) m.push(...slab(P([[87, y0 + 3], [90, y0 + 3], [90, y1 - 3], [87, y1 - 3]]), TRACK_Z + 5.6, TRACK_Z + 6.0, OR));
  }

  // ── D & E. Bold Asymmetric Decks & Stepped Superstructures (Port = Gantry Crane Hull; Starboard = Siege-Gun Bastion Hull)
  if (s < 0) {
    // PORT HULL (s = -1): Heavy Recovery & Gantry Crane Cruiser
    // Stepped stern crane house (offset outboard) with twin exhaust stacks
    m.push(...slab(P([[32, -61], [68, -61], [72, -52], [72, -35], [32, -35]]), deckZ, ENGINE_Z, ST, { ts: [0.95, 0.94], side: ST_DK }));
    m.push(...slab(P([[46, -59], [70, -59], [70, -39], [46, -39]]), ENGINE_Z, ENGINE_Z + 5, IV_LT, { ts: [0.92, 0.92], side: IV_DK })); // crane cab base
    m.push(...slab(P([[48, -57], [68, -57], [68, -54], [48, -54]]), ENGINE_Z + 5, ENGINE_Z + 5.6, OR));
    for (const [x, y] of STACKS(s)) {
      m.push(...disc(x, y, 4.4, ENGINE_Z, STACK_Z, DK_LT, { side: DK }, 14));
      m.push(...disc(x, y, 2.6, STACK_Z, STACK_Z + 0.2, DK_DK, {}, 10));
    }
    // Cantilevered industrial gantry crane boom projecting forward along the outboard port flank (casts a bold shadow!)
    m.push(...sbox(-75, -46, -63, 28, 25, 29.2, ST_DK, { ts: [0.96, 0.98], side: DK })); // steel structural rail base
    m.push(...sbox(-73.5, -45, -64.5, 27, 29.2, 30.6, OR, { ts: [0.94, 0.98] })); // orange gantry girder
    // dark open lattice bays & mid-boom winch trolley
    for (let cy = -40; cy <= 20; cy += 10) m.push(...sbox(-72, cy, -66, cy + 5, 30.6, 31.2, DK));
    m.push(...sbox(-75.5, -16, -62.5, -6, 29, 33, ST, { ts: [0.92, 0.9], side: ST_DK })); // crane winch trolley
    // crane pulley head & hoist block at the forward tip (y = 24..34)
    m.push(...sbox(-75.5, 24, -62.5, 34, 24, 32.5, IV_LT, { ts: [0.9, 0.9], side: IV_DK }));
    m.push(...sbox(-72, 26, -66, 32, 32.5, 33.8, DK_LT));
    // port fore-deck twin AA turret on the prow glacis (clear of the crane head shadow)
    m.push(...disc(-56, 39, 5, deckZ - 0.5, deckZ + 3.4, IV_LT, { side: IV_DK }, 14));
    for (const dx of [-2, 2]) m.push(...sbox(-56 + dx - 0.7, 39, -56 + dx + 0.7, 48, deckZ + 1.8, deckZ + 3.0, DK_LT));
  } else {
    // STARBOARD HULL (s = +1): Elevated Siege-Gun & Fire-Control Bastion Hull
    // Taller stepped stern fire-control citadel + bone-white radar bridge
    m.push(...slab(P([[30, -61], [66, -61], [70, -52], [70, -34], [30, -34]]), deckZ, ENGINE_Z + 4, IV_LT, { ts: [0.94, 0.93], side: IV_DK }));
    m.push(...slab(P([[34, -58], [62, -58], [62, -55], [34, -55]]), ENGINE_Z + 4, ENGINE_Z + 4.6, OR));
    m.push(...slab(P([[36, -50], [60, -50], [60, -37], [36, -37]]), ENGINE_Z + 4, ENGINE_Z + 9, ST, { ts: [0.92, 0.9], side: ST_DK })); // stepped command penthouse
    for (const [x, y] of STACKS(s)) {
      m.push(...disc(x, y, 4.4, ENGINE_Z + 4, STACK_Z + 3, DK_LT, { side: DK }, 14));
      m.push(...disc(x, y, 2.6, STACK_Z + 3, STACK_Z + 3.2, DK_DK, {}, 10));
    }
    // Wide elevated radar mast & bone-white scanner bar on the starboard penthouse
    m.push(...disc(RADAR[0], RADAR[1] + 2, 3.8, citZ, citZ + 2.5, ST_DK, {}, 10));
    m.push(...sbox(RADAR[0] - 1.4, RADAR[1], RADAR[0] + 1.4, RADAR[1] + 3.5, citZ + 2.5, 31, DK_LT));
    m.push(...slab([[RADAR[0] - 9, RADAR[1] - 3], [RADAR[0] + 9, RADAR[1] - 3], [RADAR[0] + 7, RADAR[1] + 1.5], [RADAR[0] - 7, RADAR[1] + 1.5]], 31, 33.5, IV_LT, { side: IV_DK }));
    // Elevated outboard armoured SIEGE-GUN CASEMATE (distinctly asymmetric against port's crane!)
    m.push(...slab(P([[58, -14], [76, -10], [76, 24], [58, 28]]), citZ, citZ + 6.5, ST, { ts: [0.92, 0.94], side: ST_DK }));
    m.push(...slab(P([[60, -10], [74, -8], [74, 21], [60, 24]]), citZ + 6.5, citZ + 8.5, IV_LT, { ts: [0.9, 0.92], side: IV_DK })); // pale casemate roof
    m.push(...sbox(61, -6, 73, -3, citZ + 8.5, citZ + 9.0, OR)); // artillery hazard band
    // Dark armoured breech hatch & sighting cupola breaking up the casemate roof
    m.push(...sbox(62.5, 0, 71.5, 11, citZ + 8.5, citZ + 9.8, ST_DK, { ts: [0.9, 0.9], side: DK }));
    m.push(...sbox(64, 2, 70, 9, citZ + 9.8, citZ + 10.4, DK_LT));
    m.push(...disc(67, 16, 3.2, citZ + 8.5, citZ + 10.5, ST, { side: ST_DK }, 10));
    // Twin fixed heavy siege-gun barrels projecting forward from the casemate over the starboard prow!
    for (const bx of [63.5, 70.5]) {
      m.push(...sbox(bx - 1.6, 22, bx + 1.6, 48, citZ + 2, citZ + 5.4, DK_LT, { ts: [0.75, 1] }));
      m.push(...sbox(bx - 2.2, 44, bx + 2.2, 49, citZ + 1.6, citZ + 5.8, ST, { side: ST_DK }));
    }
  }
  if (opts.caster) m.push(...opts.caster);
  return m;
}

/** Deck seams, engine grille louvres, plough chevrons. */
export function hullDecals(s: Side, v: Variant = 'A'): Decal[] {
  const d: Decal[] = [];
  if (v !== 'A') return d;
  const deckZ = s > 0 ? DECK_Z + 2.5 : DECK_Z;
  // plough chevrons: diagonal signal-orange bands across the pointed bone-white prow beak
  for (let u = 33; u <= 61; u++) {
    for (let y = 47; y <= 64; y++) {
      if (((u + (s > 0 ? y : -y) + 400) % 9) < 4) d.push({ at: at(s * u, y, deckZ + 1.4), on: 'livery_ivory', px: [[0, 0, 'livery_orange', 2]] });
    }
  }
  // deck seams (sparse): transverse seams fore and aft of the citadel
  for (const y of [-34, 34]) d.push({ at: at(s * 26, y, deckZ), on: 'steel', px: Array.from({ length: 40 }, (_, i) => [s * i, 0, 'steel', 1] as const) });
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
  // stepped multi-tier command castle, asymmetric off-centre to port: steel lower deck, dark mid bunker, bone-white bridge crown, mast
  const [cx, cy] = CASTLE;
  C.push(...slab([[cx - 14, cy - 20], [cx + 12, cy - 20], [cx + 15, cy - 15], [cx + 15, cy + 17], [cx - 14, cy + 17], [cx - 17, cy + 12], [cx - 17, cy - 15]], 24, 34, ST_DK, { ts: [0.94, 0.95], side: { mat: 'steel', bias: -2 } }));
  C.push(...slab([[cx - 12, cy - 17], [cx + 10, cy - 17], [cx + 12, cy - 13], [cx + 12, cy + 11], [cx - 12, cy + 11]], 34, 39, ST, { ts: [0.95, 0.93], side: ST_DK })); // intermediate stepped armour tier
  C.push(...slab([[cx - 10, cy - 15], [cx + 8, cy - 15], [cx + 10, cy - 12], [cx + 10, cy + 4], [cx - 10, cy + 4]], 39, 45, IV_LT, { ts: [0.95, 0.92], side: IV_DK })); // high bone-white bridge crown
  C.push(...sbox(cx - 12, cy + 11, cx + 12, cy + 14, 34, 34.4, OR));
  C.push(...sbox(MAST[0] - 1.3, MAST[1] - 1.3, MAST[0] + 1.3, MAST[1] + 1.3, 45, 53, DK_LT));
  // rooftop rangefinder (a long dark bar with lit end caps) and a hatch break up the bone-white roof
  C.push(...sbox(cx - 10, cy - 8, cx + 6, cy - 5, 45, 47.2, ST_DK, { ts: [0.95, 0.8] }));
  for (const x of [cx - 12, cx + 6]) C.push(...sbox(x, cy - 9, x + 3, cy - 4, 44.5, 48, ST, { side: ST_DK }));
  C.push(...sbox(cx - 6, cy - 1, cx - 1, cy + 3, 45, 45.8, IV, { side: IV_DK }));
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
    w: 100, h: 146, ax: s < 0 ? 96 : 4, ay: 70,
    coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 220, contrast: 'punchy', maxColours: 24,
    noCrease: ['livery_orange'],
  };
}
export const BRIDGE_SPEC: RenderSpec = {
  w: 74, h: 72, ax: 37, ay: 58, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 220, contrast: 'punchy', maxColours: 24,
  noCrease: ['livery_orange'],
};
