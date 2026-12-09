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
  FROST, FROST_HI, GL, HULL, HULL_DK, HULL_LT, IRON, IRON_DK, IRON_LT, O, ORG, ORG_LT, RED, YEL,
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
  /** Track centre x (±), half width, top and bottom (screen px): longer than the hull, so the stance reads. */
  trackX: 87, trackHW: 13, trackY0: -64, trackY1: 84,
  /** Launch-bay hatches [x, y] and the catapult lane ends (bow corners) the interceptors leave from. */
  bays: [[-34, -45], [34, -45]] as const,
  laneEnds: [[-58, -58], [58, -58]] as const,
  /** Coolant tanks: centre x (±), radius, and y span per side (port runs full length; starboard stops short of the island). */
  tankX: 58, tankR: 7, tankSpan: [[-28, 52], [-28, 16]] as const,
  /** Starboard carrier island (screen rect), its funnel, and the port vent stacks [x, y] (roofs on screen). */
  island: [42, 30, 68, 70] as const,
  funnel: [56, 50] as const,
  stacks: [[-30, 60], [-46, 60]] as const,
  mast: [50, 26] as const,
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
  // track guards: armoured hub housings at both ends of each track (orange caps), mudguard plates bridging to the hull
  for (const sx of [-1, 1] as const) {
    const X = sx * GEO.trackX;
    for (const [y, big] of [[GEO.trackY0 + 6, false], [GEO.trackY1 - 6, true]] as const) {
      m.push(...sbox(X - 13.5, y - 6, X + 13.5, y + 6, 0, 10.5, HULL, { ts: [0.93, 0.86], side: HULL_DK }));
      m.push(...slab(se(X + sx * 8, y, big ? 4.2 : 3.4, big ? 4.2 : 3.4, 2, 14), 10.5, 12, ORG));
    }
    // three bogie inspection plates along the inner lip
    for (const y of [-34, -4, 26]) m.push(...sbox(X - sx * 12.5 - 1.5, y - 5, X - sx * 12.5 + 1.5, y + 5, 0, 9.6, HULL_LT));
  }
  // hull body: chamfered navy box bridging the tracks (and the crevasse below); the stern steps in
  const body = mirrorOutline([[0, -58], [46, -58], [62, -55], [70, -48], [70, 58], [66, 66], [58, 70], [58, 76], [52, 80], [0, 80]]);
  m.push(...slab(body, 0, Z - 2, IRON, { ts: [0.985, 0.99], side: IRON }));
  m.push(...slab(body.map(([x, y]) => [x * 0.97, y * 0.975] as P2), Z - 2, Z, HULL_DK, { ts: [0.985, 0.985], side: HULL_DK }));
  // bright lit bevels along the north and west deck edges (frost-rimed)
  m.push(...strip(-60, -55.5, 60, -55.5, 0.8, Z, Z + 0.2, FROST));
  m.push(...strip(-67.5, -46, -67.5, 56, 0.8, Z, Z + 0.2, FROST));
  // ── Bow: the ice plough, a signal-orange V blade wider than the tracks, black hazard chevrons and a rimed cutting lip
  const blade = mirrorOutline([[0, -82], [30, -77], [104, -70], [109, -65], [105, -60], [30, -66], [0, -71]]);
  m.push(...slab(blade, 0, 8, ORG, { ts: [0.99, 0.94], side: { mat: 'livery_orange', bias: -1 } }));
  for (let i = -5; i <= 5; i++) {
    if (i === 0) continue;
    const x = i * 18 + Math.sign(i) * 2;
    const yf = -82 + Math.abs(x) * 0.12, yb = -71 + Math.abs(x) * 0.107;
    m.push(...strip(x - 3 * Math.sign(i), yf + 2, x + 3 * Math.sign(i), yb - 2, 1.8, 8, 8.2, IRON_DK));
  }
  m.push(...strip(0, -81.6, 104, -69.6, 0.6, 8, 8.3, FROST_HI));
  m.push(...strip(0, -81.6, -104, -69.6, 0.6, 8, 8.3, FROST_HI));
  // blade rams: hydraulic struts from the hull to the blade
  for (const sx of [-1, 1]) for (const x of [28, 52]) m.push(...strip(sx * x, -58, sx * (x + 4), -67, 2, 4, 9, IRON_LT));
  // ── Launch deck (bow half): a flat raised plate with two catapult lanes running out to the bow corners
  m.push(...slab(mirrorOutline([[0, -56], [50, -56], [58, -50], [58, -34], [0, -34]]), Z, Z + 1.5, HULL, { ts: [0.985, 0.97], side: HULL_DK }));
  for (const [i, [bx, by]] of GEO.bays.entries()) {
    const [lx, ly] = GEO.laneEnds[i]!;
    m.push(...strip(bx, by, lx, ly, 1.4, Z + 1.5, Z + 1.6, IRON_DK)); // catapult slot
    m.push(...strip(bx + (bx < 0 ? 2.6 : -2.6), by, lx + (bx < 0 ? 2.6 : -2.6), ly, 0.5, Z + 1.5, Z + 1.7, ORG_LT)); // lane edge line
    // bay hatch (the overlay opens its doors): black iron frame with orange corner marks
    m.push(...sbox(bx - 8, by - 6, bx + 8, by + 6, Z + 1.5, Z + 2.2, IRON));
    for (const [cx, cy] of [[-7, -5], [7, -5], [-7, 5], [7, 5]] as const) m.push(...sbox(bx + cx - 1, by + cy - 1, bx + cx + 1, by + cy + 1, Z + 2.2, Z + 2.5, ORG_LT));
  }
  for (const y of [-53, -46, -39]) m.push(...sbox(-0.8, y, 0.8, y + 4, Z + 1.5, Z + 1.7, YEL)); // deck centreline
  // ── Mid deck: pylon and turret barbettes on the sim sockets, the armoured reactor collar round the core
  for (const [x, y] of Object.values(SOCKETS.turrets)) {
    m.push(...slab(se(x, y, 12.5, 12.5, 2, 22), Z, Z + 2, HULL, { side: HULL_DK }));
    m.push(...ring(x, y, 11, 12.5, Z + 2, Z + 2.4, HULL_LT, 22));
  }
  for (const [x, y] of Object.values(SOCKETS.pylons)) m.push(...slab(se(x, y, 8.5, 8.5, 2, 16), Z, Z + 2, IRON, { side: IRON_DK }));
  const collar = mirrorOutline([[0, -21], [13, -21], [22, -12], [22, 14], [13, 22], [0, 22]]);
  m.push(...slab(collar, Z, Z + 4, HULL, { ts: [0.94, 0.94], side: HULL_DK }));
  m.push(...ring(0, 0, 17, 19, Z + 4, Z + 4.4, ORG, 24)); // hazard ring round the reactor well
  m.push(...slab(se(0, 0, 17, 17, 2, 24), Z + 3.2, Z + 3.4, IRON_DK)); // the well floor (the core sprite covers it)
  for (const sx of [-1, 1]) for (const y of [-6, 8]) m.push(...strip(sx * 22, y, sx * 51, y, 1.5, Z, Z + 1.6, HULL_LT)); // braces
  // ── Flank coolant tanks: long cylinders on cradles, orange bands, rime on their lit crowns
  for (const [i, sx] of [-1, 1].entries()) {
    const x = sx * GEO.tankX;
    const [y0, y1] = GEO.tankSpan[i]!;
    for (const y of [y0 + 6, y1 - 6]) m.push(...sbox(x - 8.5, y - 2, x + 8.5, y + 2, Z, Z + 3, IRON));
    m.push(...tankNS(x, y0, y1, GEO.tankR, Z + 2 + GEO.tankR * 2 * 0.8, HULL_DK, 0.8));
    for (const y of [y0 + 12, y1 - 16]) m.push(...tankNS(x, y, y + 4, GEO.tankR + 0.4, Z + 2.4 + GEO.tankR * 2 * 0.8, ORG, 0.8));
  }
  // ── Starboard carrier island: a tall stepped block overhanging the track, glazed bridge facing the bow, funnel, mast
  const [ix0, iy0, ix1, iy1] = GEO.island;
  m.push(...sbox(ix0, iy0, ix1, iy1, Z, Z + 12, HULL, { ts: [0.92, 0.95], side: HULL_DK }));
  m.push(...strip(ix0 + 1, iy0 + 0.8, ix1 - 1, iy0 + 0.8, 0.7, Z + 12, Z + 12.3, FROST)); // rimed north lip
  m.push(...strip(ix0 + 0.8, iy0 + 1, ix0 + 0.8, iy1 - 1, 0.7, Z + 12, Z + 12.3, FROST)); // rimed west lip
  m.push(...sbox(ix0 + 3, iy0 + 1, ix1 - 3, iy0 + 13, Z + 12, Z + 19, HULL_LT, { ts: [0.9, 0.86], side: HULL_DK })); // bridge
  m.push(...sbox(ix0 + 4, iy0 - 0.2, ix1 - 4, iy0 + 1.6, Z + 14, Z + 18.4, GL)); // bridge glazing, north face
  m.push(...strip(ix0 + 4, iy0 + 2, ix1 - 4, iy0 + 2, 0.6, Z + 19, Z + 19.3, FROST_HI));
  m.push(...stack(GEO.funnel[0], GEO.funnel[1], 6.5, Z + 12, Z + 24, IRON, IRON_DK));
  m.push(...ring(GEO.funnel[0], GEO.funnel[1] + 0.7, 6, 6.8, Z + 21, Z + 22.2, ORG, 16));
  m.push(...strip(GEO.mast[0], GEO.mast[1] + 2, GEO.mast[0], GEO.mast[1] + 7, 0.7, Z + 19, Z + 27, IRON_LT)); // radar mast
  m.push(...strip(GEO.mast[0] - 5, GEO.mast[1], GEO.mast[0] + 5, GEO.mast[1], 0.8, Z + 26, Z + 27.4, IRON_LT)); // radar bar
  m.push(...sbox(ix0 + 3, iy1 - 7, ix1 - 3, iy1 - 3, Z + 12, Z + 12.6, ORG)); // orange band on the island roof
  // ── Port stern: two vent stacks; engine grilles; tail lamps; the stern bumper
  for (const [x, y] of GEO.stacks) {
    m.push(...sbox(x - 7.5, y - 7, x + 7.5, y + 7, Z, Z + 3, HULL_DK));
    m.push(...stack(x, y, 6, Z + 3, Z + 18, IRON, IRON_DK));
    m.push(...ring(x, y + 0.7, 5.9, 6.5, Z + 15, Z + 16.2, ORG, 16));
  }
  m.push(...sbox(-18, 36, 30, 76, Z, Z + 2, HULL, { side: HULL_DK })); // engine deck
  for (let i = 0; i < 8; i++) m.push(...sbox(-14 + i * 5, 44, -12 + i * 5, 70, Z + 2, Z + 2.4, IRON_DK));
  for (const sx of [-1, 1]) m.push(...sbox(sx * 58 - 2.5, 74, sx * 58 + 2.5, 77, Z - 2, Z - 0.8, RED));
  m.push(...strip(-50, 80.5, 50, 80.5, 1.1, Z - 3, Z - 2.2, ORG));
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
