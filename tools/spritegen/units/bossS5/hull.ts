// Core Sector 5 boss `boss_s5_cryo_carrier` (v0.8 k5): a colossal arctic CRAWLER-CARRIER driving north over the glacier
// (bow up-screen; the scroll keeps running through the fight, so the hull holds its screen place by driving forward and
// its snow spray and ruts trail toward the player). Twin wide snow tracks straddle the stage's central crevasse; the
// armoured hull bridges it.
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/bosses.ts, `boss_s5_cryo_carrier`):
//   core (0,0) r16 · turrets fl/fr (±34,+18) r11 and rl/rr (±34,-18) r11 · cryo pylons (±18,-22) r9
// Levels (z): tracks 0-9 · hull body 0-10 · deck 12 · barbettes 14 · reactor collar 16 · bridge 22 · stacks 30.
// Masses (few and big): two black-iron tracks → dark navy hull with bright lit bevels → a signal-orange ice plough
// across the bow → a flat launch deck with two catapult lanes and bay hatches (the interceptors enter over the bow
// corners) → the armoured reactor collar → long coolant tanks on the flanks → bridge and two vent stacks astern.

import type { Mesh, P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import {
  FROST, FROST_DK, FROST_HI, GL, HULL, HULL_DK, HULL_LT, IRON, IRON_DK, IRON_LT, O, ORG, ORG_LT, RED, YEL,
  mirrorOutline, ring, sbox, se, slab, stack, strip, tankNS,
} from './lib.ts';

/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, 0],
  turrets: { fl: [-34, 18], fr: [34, 18], rl: [-34, -18], rr: [34, -18] },
  pylons: { l: [-18, -22], r: [18, -22] },
} as const;

/** Hull geometry shared with the runtime rig (tests pin it). */
export const GEO = {
  /** Track centre x (±), half width, top and bottom (screen px): straddles the crevasse, framed by sloped fenders. */
  trackX: 87, trackHW: 13, trackY0: -56, trackY1: 78,
  /** Launch-bay hatches [x, y] and the catapult lane ends (bow corners) the interceptors leave from. */
  bays: [[-34, -45], [34, -45]] as const,
  laneEnds: [[-58, -58], [58, -58]] as const,
  /** Coolant tanks: centre x (±), radius, and y span per side (port runs full length; starboard stops short of the island). */
  tankX: 58, tankR: 7, tankSpan: [[-28, 50], [-28, 16]] as const,
  /** Starboard carrier island (screen rect), its funnel, and the port vent stacks [x, y] (roofs on screen). */
  island: [40, 28, 68, 68] as const,
  funnel: [56, 48] as const,
  stacks: [[-30, 58], [-46, 58]] as const,
  mast: [48, 24] as const,
  /** Grouser pitch on the track top run (frames advance one pixel each). */
  grouser: 4,
} as const;

export type Variant = 'A' | 'B';

const Z = 12; // main deck

/** One snow track: black iron belt with raised grousers (phase `k` of `GEO.grouser`), lit frost on the outer lip. */
function track(sx: -1 | 1, k: number, m: Mesh): void {
  const { trackX: X, trackHW: W, trackY0: Y0, trackY1: Y1, grouser: G } = GEO;
  const x0 = sx * X - W, x1 = sx * X + W;
  m.push(...sbox(x0, Y0 + 2, x1, Y1 - 2, 0, 8.4, IRON_DK, { ts: [0.97, 0.99] }));
  // grousers: raised bars across the top run; they travel north (the top run runs forward)
  for (let y = Y0 + 4 - (k % G); y < Y1 - 4; y += G) {
    if (y < Y0 + 3) continue;
    m.push(...sbox(x0 + 1.2, y, x1 - 1.2, y + 1.6, 8.4, 9.4, IRON));
  }
  // rounded belt ends over the idler (bow) and sprocket (stern)
  m.push(...slab(se(sx * X, Y0 + 4, W - 0.5, 5, 2, 16), 0, 8, IRON_DK));
  m.push(...slab(se(sx * X, Y1 - 4, W - 0.5, 5, 2, 16), 0, 8, IRON_DK));
}

/** Track phase-k sprite region (the overlay draws these over the hull): screen rect of one track's top run. */
export function trackRect(sx: -1 | 1): [number, number, number, number] {
  const { trackX: X, trackHW: W, trackY0: Y0, trackY1: Y1 } = GEO;
  return [sx * X - W - 1, Y0 + 9, sx * X + W + 1, Y1 - 10];
}

/** The hull: tracks at grouser phase `k`, body, plough, decks, tanks, bridge and stacks (parts are separate sprites). */
export function hullMesh(v: Variant = 'A', k = 0): Mesh {
  if (v === 'B') return sledgeMesh();
  const m: Mesh = [];
  track(-1, k, m);
  track(1, k, m);
  // track guards & suspension cross-bridges: sloped armoured fenders at bow/stern + heavy struts locking pods to hull
  for (const sx of [-1, 1] as const) {
    const X = sx * GEO.trackX;
    // heavy suspension outrigger beams connecting the track pod into the hull waist
    for (const [by0, by1] of [[-28, -12], [12, 28]] as const) {
      m.push(...sbox(Math.min(sx * 66, X - sx * 10), by0, Math.max(sx * 66, X - sx * 10), by1, 2, 10.5, IRON, { side: IRON_DK }));
      m.push(...sbox(Math.min(sx * 68, X - sx * 11), by0 + 2, Math.max(sx * 68, X - sx * 11), by1 - 2, 10.5, 12.2, HULL_LT, { side: HULL_DK }));
    }
    // bow sloped fender hood (chamfered gunmetal prow cap with crisp lit ice-white front bevel)
    const bowFender: P2[] = [[X - 13, GEO.trackY0 - 4], [X + 13, GEO.trackY0 - 4], [X + 14, GEO.trackY0 + 13], [X - 14, GEO.trackY0 + 13]];
    m.push(...slab(bowFender, 0, 11.4, HULL, { ts: [0.88, 0.78], side: HULL_DK }));
    m.push(...sbox(X - 10.5, GEO.trackY0 - 1, X + 10.5, GEO.trackY0 + 3, 11.4, 12.2, FROST, { side: FROST_DK }));
    m.push(...sbox(X - 7, GEO.trackY0 + 5, X + 7, GEO.trackY0 + 10, 11.4, 12.0, IRON_DK));
    // stern tapered fender with heavy drive hub
    const sternFender: P2[] = [[X - 14, GEO.trackY1 - 13], [X + 14, GEO.trackY1 - 13], [X + 11.5, GEO.trackY1 + 2], [X - 11.5, GEO.trackY1 + 2]];
    m.push(...slab(sternFender, 0, 10.8, HULL, { ts: [0.9, 0.84], side: HULL_DK }));
    m.push(...slab(se(X + sx * 6.5, GEO.trackY1 - 5, 4, 4, 2, 14), 10.8, 12.2, ORG));
    // outer armoured side-skirt bumper along mid-track
    m.push(...sbox(X + sx * 12.2 - 1.8, -22, X + sx * 12.2 + 1.8, 22, 2, 10.2, HULL, { side: HULL_DK }));
    m.push(...sbox(X + sx * 12.5 - 1.2, -16, X + sx * 12.5 + 1.2, 16, 10.2, 11.2, HULL_LT));
  }
  // ── Hull body: hard-faceted stepped icebreaker prow + wide armoured sponsons + angular twin-tail stern
  const body = mirrorOutline([
    [0, -82], [18, -82], [32, -72], [48, -68], [56, -58], [66, -50], [72, -32],
    [72, 30], [64, 44], [64, 58], [48, 70], [40, 80], [20, 82], [15, 66], [0, 66],
  ]);
  m.push(...slab(body, 0, Z - 2, IRON, { ts: [0.985, 0.99], side: IRON_DK }));
  m.push(...slab(body.map(([x, y]) => [x * 0.97, y * 0.975] as P2), Z - 2, Z, HULL_DK, { ts: [0.985, 0.985], side: HULL_DK }));
  // stepped upper gunmetal deck carapace (hard bevels, terraced shoulders)
  const midDeck = mirrorOutline([
    [0, -70], [20, -70], [34, -60], [52, -54], [65, -36], [65, 34], [56, 50], [44, 64], [20, 64], [14, 56], [0, 56],
  ]);
  m.push(...slab(midDeck, Z, Z + 1.6, HULL, { ts: [0.98, 0.98], side: HULL_DK }));
  // ── Bow: stepped ice-breaker ram nose with crisp orange cutting edge and dark spur ribs
  const prowBeak = mirrorOutline([[0, -85], [17, -85], [35, -73], [29, -68], [15, -77], [0, -77]]);
  m.push(...slab(prowBeak, 0, 9.8, IRON, { ts: [0.95, 0.88], side: IRON_DK }));
  m.push(...strip(-16, -84, 16, -84, 1.4, 9.8, 10.6, ORG));
  m.push(...strip(16, -84, 33, -72.5, 1.3, 9.8, 10.6, ORG));
  m.push(...strip(-16, -84, -33, -72.5, 1.3, 9.8, 10.6, ORG));
  for (const sx of [-1, 1] as const) {
    for (const [x, y] of [[9, -81], [23, -75]] as const) {
      m.push(...strip(sx * x, y - 1, sx * (x - 1), y + 5, 1.7, 9.8, 11.4, IRON_LT));
    }
  }
  // stepped ice-white armoured prow hood (angular chevron glacis) & bow cheek shields
  const prowPlate = mirrorOutline([[0, -75], [16, -75], [24, -63], [22, -54], [10, -52], [0, -52]]);
  m.push(...slab(prowPlate, Z + 1.6, Z + 4.2, FROST, { ts: [0.9, 0.9], side: FROST_DK }));
  m.push(...sbox(-4, -73, 4, -55, Z + 4.2, Z + 5.2, HULL_DK, { ts: [0.85, 0.92] })); // armoured central prow rib
  m.push(...sbox(-1.5, -71, 1.5, -58, Z + 5.2, Z + 5.8, IRON_LT));
  for (const sx of [-1, 1] as const) {
    // angular stepped ice-white shoulder glacis outboard of the catapult bays
    const cheek: P2[] = [[sx * 45, -55], [sx * 58, -48], [sx * 64, -32], [sx * 52, -28], [sx * 46, -42]];
    m.push(...slab(cheek, Z + 1.6, Z + 3.8, FROST, { ts: [0.88, 0.9], side: FROST_DK }));
  }
  // ── Launch deck (bow half): catapult slots & bay hatches flanking the prow shield
  for (const [i, [bx, by]] of GEO.bays.entries()) {
    const [lx, ly] = GEO.laneEnds[i]!;
    m.push(...strip(bx, by, lx, ly, 1.4, Z + 1.5, Z + 1.7, IRON_DK)); // catapult slot
    m.push(...strip(bx + (bx < 0 ? 2.6 : -2.6), by, lx + (bx < 0 ? 2.6 : -2.6), ly, 0.5, Z + 1.5, Z + 1.8, ORG_LT));
    m.push(...sbox(bx - 8, by - 6, bx + 8, by + 6, Z + 1.5, Z + 2.3, IRON));
    for (const [cx, cy] of [[-7, -5], [7, -5], [-7, 5], [7, 5]] as const) m.push(...sbox(bx + cx - 1, by + cy - 1, bx + cx + 1, by + cy + 1, Z + 2.3, Z + 2.6, ORG_LT));
  }
  for (const y of [-50, -43, -36]) m.push(...sbox(-0.9, y, 0.9, y + 4, Z + 1.5, Z + 1.9, YEL)); // deck centreline
  // ── Mid deck: pylon and turret barbettes on the sim sockets, stepped armoured reactor collar round the core
  for (const [x, y] of Object.values(SOCKETS.turrets)) {
    m.push(...slab(se(x, y, 12.5, 12.5, 2, 22), Z + 1.4, Z + 3.2, HULL_DK, { side: IRON_DK }));
    m.push(...ring(x, y, 11, 12.5, Z + 3.2, Z + 3.8, FROST, 22));
  }
  for (const [x, y] of Object.values(SOCKETS.pylons)) m.push(...slab(se(x, y, 8.5, 8.5, 2, 16), Z + 1.4, Z + 3.2, IRON, { side: IRON_DK }));
  // octagonal ice-white trimmed reactor coaming (bold architectural centerpiece)
  const collarOuter = mirrorOutline([[0, -23], [14, -23], [24, -13], [24, 15], [14, 24], [0, 24]]);
  m.push(...slab(collarOuter, Z + 1.4, Z + 4.4, HULL_LT, { ts: [0.94, 0.94], side: HULL_DK }));
  const collarCap = mirrorOutline([[0, -21], [12.5, -21], [21.5, -12], [21.5, 13.5], [12.5, 21.5], [0, 21.5]]);
  m.push(...slab(collarCap, Z + 4.4, Z + 5.2, FROST, { ts: [0.95, 0.95], side: FROST_DK }));
  m.push(...ring(0, 0, 17, 19.2, Z + 5.2, Z + 5.7, ORG, 24)); // hazard ring round the reactor well
  m.push(...slab(se(0, 0, 17, 17, 2, 24), Z + 3.2, Z + 3.6, IRON_DK)); // the well floor (the core sprite covers it)
  for (const sx of [-1, 1]) for (const y of [-6, 8]) m.push(...strip(sx * 23, y, sx * 51, y, 1.8, Z + 1.4, Z + 3, HULL_LT)); // braces
  // ── Flank coolant tanks: long cylinders on cradles, restrained orange bands, ice-white upper armour shrouds
  for (const [i, sx] of [-1, 1].entries()) {
    const x = sx * GEO.tankX;
    const [y0, y1] = GEO.tankSpan[i]!;
    for (const y of [y0 + 6, y1 - 6]) m.push(...sbox(x - 8.5, y - 2, x + 8.5, y + 2, Z + 1, Z + 3.5, IRON));
    m.push(...tankNS(x, y0, y1, GEO.tankR, Z + 2.5 + GEO.tankR * 2 * 0.8, HULL, 0.8));
    for (const y of [y0 + 12, y1 - 16]) m.push(...tankNS(x, y, y + 4, GEO.tankR + 0.4, Z + 2.9 + GEO.tankR * 2 * 0.8, ORG, 0.8));
  }
  // ── Starboard carrier island: tall stepped gunmetal & ice-white superstructure, glazed bridge, funnel, mast
  const [ix0, iy0, ix1, iy1] = GEO.island;
  m.push(...sbox(ix0, iy0, ix1, iy1, Z + 1.4, Z + 13, HULL, { ts: [0.92, 0.95], side: HULL_DK }));
  m.push(...sbox(ix0 + 1.5, iy0 + 1.5, ix1 - 1.5, iy1 - 1.5, Z + 13, Z + 14.2, FROST, { side: FROST_DK })); // ice-white island deck
  m.push(...sbox(ix0 + 3, iy0 + 1, ix1 - 3, iy0 + 13, Z + 14.2, Z + 21, HULL_LT, { ts: [0.9, 0.86], side: HULL_DK })); // bridge tower
  m.push(...sbox(ix0 + 4, iy0 - 0.2, ix1 - 4, iy0 + 1.8, Z + 16, Z + 20, GL)); // bridge glazing, north face
  m.push(...sbox(ix0 + 4.5, iy0 + 2.5, ix1 - 4.5, iy0 + 11.5, Z + 21, Z + 22.4, FROST_HI, { side: FROST_DK })); // pale roof cap
  m.push(...stack(GEO.funnel[0], GEO.funnel[1], 6.5, Z + 14, Z + 25.5, IRON, IRON_DK));
  m.push(...ring(GEO.funnel[0], GEO.funnel[1] + 0.7, 6, 6.8, Z + 22.5, Z + 23.7, ORG, 16));
  m.push(...strip(GEO.mast[0], GEO.mast[1] + 2, GEO.mast[0], GEO.mast[1] + 7, 0.8, Z + 21, Z + 28.5, IRON_LT)); // radar mast
  m.push(...strip(GEO.mast[0] - 6, GEO.mast[1], GEO.mast[0] + 6, GEO.mast[1], 0.9, Z + 27.5, Z + 29, FROST_HI)); // radar bar
  m.push(...sbox(ix0 + 3, iy1 - 7, ix1 - 3, iy1 - 3, Z + 14.2, Z + 14.9, ORG));
  // ── Port stern: two heavy exhaust stacks on an asymmetric armoured manifold block; shaped twin-stabilizer stern
  m.push(...sbox(-56, 44, -20, 68, Z + 1.4, Z + 6.5, HULL_DK, { ts: [0.94, 0.94], side: IRON_DK }));
  m.push(...sbox(-53, 46, -23, 52, Z + 6.5, Z + 7.6, FROST, { side: FROST_DK })); // ice-white manifold cap
  for (const [x, y] of GEO.stacks) {
    m.push(...sbox(x - 7, y - 6.5, x + 7, y + 6.5, Z + 6.5, Z + 9, HULL));
    m.push(...stack(x, y, 5.8, Z + 9, Z + 20, IRON, IRON_DK));
    m.push(...ring(x, y + 0.7, 5.7, 6.4, Z + 17, Z + 18.2, ORG, 16));
  }
  // central engine bay: stepped asymmetric dorsal armour + deep vent louvers leading into the stern notch
  m.push(...sbox(-16, 30, 26, 60, Z + 1.6, Z + 4.8, HULL_DK, { ts: [0.94, 0.94], side: IRON_DK }));
  m.push(...sbox(-15, 31, 4, 43, Z + 4.8, Z + 7.2, HULL_LT, { ts: [0.9, 0.88], side: HULL_DK })); // asymmetric port-centre dorsal hatch
  m.push(...sbox(-12, 33, 1, 40, Z + 7.2, Z + 8.0, FROST, { side: FROST_DK })); // pale armoured hatch lid
  for (let i = 0; i < 5; i++) m.push(...sbox(-12 + i * 7, 46, -8.5 + i * 7, 57, Z + 4.8, Z + 5.6, IRON_DK));
  m.push(...sbox(7, 33, 23, 43, Z + 4.8, Z + 5.8, IRON_DK)); // starboard condenser grille recess
  for (let y = 35; y <= 41; y += 3) m.push(...sbox(9, y, 21, y + 1.2, Z + 5.8, Z + 6.4, HULL_LT));
  // twin stern stabilizers (sculpted angular tails with ice-white ridge caps + recessed stern drive bells)
  for (const sx of [-1, 1] as const) {
    const fin: P2[] = [[sx * 20, 64], [sx * 43, 64], [sx * 37, 77], [sx * 22, 79]];
    m.push(...slab(fin, Z, Z + 3.2, HULL_LT, { ts: [0.9, 0.9], side: HULL_DK }));
    const finCap: P2[] = [[sx * 23, 66], [sx * 38, 66], [sx * 34, 74], [sx * 24, 75]];
    m.push(...slab(finCap, Z + 3.2, Z + 4.2, FROST, { ts: [0.9, 0.9], side: FROST_DK }));
    m.push(...sbox(sx * 47 - 2.5, 63, sx * 47 + 2.5, 66.5, Z + 0.5, Z + 1.8, RED)); // stern nav lamps
  }
  for (const nx of [-9, 9]) {
    m.push(...sbox(nx - 5, 61, nx + 5, 70, 3, 10.5, IRON, { ts: [0.92, 0.88], side: IRON_DK })); // twin stern drive bells
    m.push(...sbox(nx - 3.5, 67, nx + 3.5, 70.5, 5, 9.5, IRON_DK));
  }
  m.push(...strip(-14, 66.5, 14, 66.5, 1.0, Z - 2, Z - 1, ORG));
  return m;
}

/** Rejected study B: a narrower arrowhead sledge-carrier on four ice runners with twin bow ice-saws. */
function sledgeMesh(): Mesh {
  const m: Mesh = [];
  for (const x of [-78, -44, 44, 78]) {
    m.push(...sbox(x - 4, -66, x + 4, 66, 0, 5, IRON_DK, { ts: [0.8, 0.98] }));
    m.push(...slab([[x - 4, -66], [x + 4, -66], [x, -76]], 0, 5, ORG));
  }
  const body = mirrorOutline([[0, -88], [30, -70], [66, -40], [70, 50], [60, 60], [0, 60]]);
  m.push(...slab(body, 4, Z, HULL, { ts: [0.97, 0.98], side: HULL_DK }));
  m.push(...strip(0, -86, 66, -40, 1, Z, Z + 0.3, FROST));
  for (const sx of [-1, 1]) {
    m.push(...ring(sx * 40, -70, 4, 14, 2, 6, ORG, 24));
    m.push(...slab(se(sx * 40, -70, 4, 4, 2, 12), 2, 7, IRON));
  }
  for (const [x, y] of Object.values(SOCKETS.turrets)) m.push(...slab(se(x, y, 12, 12, 2, 22), Z, Z + 2, HULL_LT, { side: HULL_DK }));
  for (const [x, y] of Object.values(SOCKETS.pylons)) m.push(...slab(se(x, y, 8, 8, 2, 16), Z, Z + 2, IRON));
  m.push(...ring(0, 0, 17, 21, Z, Z + 4, ORG, 24, HULL_DK));
  for (const sx of [-1, 1]) m.push(...tankNS(sx * 56, -20, 40, 6, Z + 11, HULL_DK, 0.8));
  m.push(...sbox(-14, 30, 14, 52, Z, Z + 8, HULL_LT, { side: HULL_DK }));
  for (const [x, y] of GEO.stacks) m.push(...stack(x, y, 6, Z, Z + 16, IRON, IRON_DK));
  return m;
}

export const HULL_SPEC: RenderSpec = {
  w: 224, h: 180, ax: 112, ay: 86, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 160, contrast: 'punchy', maxColours: 32,
  noCrease: ['glass', 'marking_yellow', 'cryo_frost'],
};
