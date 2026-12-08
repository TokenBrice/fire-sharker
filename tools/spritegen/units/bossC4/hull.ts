// Classic Stage 4 boss `boss_c4_rail_dome`, v0.8 b4 rebuild: an armoured railway fortress traversing a chasm on two
// transverse trestles. One dominant mass (the great segmented dome, lit crown top-left falling to deep shadow lower
// right) on a low dark gunmetal chassis with red-oxide flanks and hazard-striped buffer beams, a rear engine house with
// one tall red-oxide stack, and on the right an outrigger cradle carrying the short north-south spur the gun-train car
// shuttles along. Track L geometry with oblique lift `O`: roofs are placed by their SCREEN position (sim sockets exact).
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/classic/bosses/c4RailDome.ts):
//   core (0,-8) r18 · radiator banks (±36,-10) r13 · rail cannons (±26,44) r13 · gun car (72, 8..42) r18 (slides 34 px).
// The fortress traverses east-west (rail_traverse), so its bogies ride east-west trestle tracks (render-only overlay)
// and roll with its x. Levels (z): bogies 0..8 · chassis 3..10 · deck 10 · dome base 10, apex 38 · engine house 21 ·
// stack 40.

import { ngon, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import {
  BR, DK, DK_LT, GM, GM_DK, GM_LT, HZ, O, OX, OX_DK, OX_LT, PL_LT,
  at, disc, domeBand, line, oval, sbox, slab, type DomeGeom,
} from './lib.ts';

export const DECK_Z = 10;
export const BANK_Z = 13;
export const BARBETTE_Z = 12.5;
export const RAIL_Z = 7.5;
/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, -8],
  banks: [[-36, -10], [36, -10]],
  cannons: [[-26, 44], [26, 44]],
  gunCar: [72, 8],
} as const;
/** Gun-car slide along its spur (sim `slideYPx`). */
export const GUN_CAR_SLIDE = 34;

/** The dome: apex lands on the core socket (0,-8) at z 38. */
export const DOME: DomeGeom = { cx: 0, cy: -8 + 40 * O, z0: DECK_Z, R: 34, H: 30, petals: 8, phase: Math.PI / 8 };
/** Plan radius of the crown (the petals that open, drawn as their own overlay sprite). */
export const CROWN_R = 15;

/** East-west trestle rows (screen y) and the bogies riding them: [x, y]. Left bogies stand out past the chassis,
 *  right bogies run under the gun-car cradle. */
export const TRESTLE_YS = [-46, 50] as const;
export const BOGIES: readonly (readonly [number, number])[] = [[-58, -46], [-58, 50], [72, -46], [72, 50]];
/** Spur rails (screen x) and their extent (screen y). */
export const SPUR = { x0: 58, x1: 86, rails: [65, 79], y0: -58, y1: 82 } as const;

export type Variant = 'A' | 'B';

/** Chassis outline (screen px at deck height, clockwise). */
export function chassisOutline(): P2[] {
  // waisted: the dome and its shoulder banks make the silhouette amidships, the chassis flares fore and aft
  return [[-40, -64], [36, -64], [48, -54], [48, -34], [42, -26], [42, 26], [50, 34], [50, 58], [42, 66], [-42, 66], [-52, 58], [-52, 34],
    [-44, 26], [-44, -26], [-50, -34], [-50, -54]];
}

/** The dome as hull geometry: brass base ring, lower petal band (r CROWN_R..R) over a dark shell, a dark reactor well. */
export function domeMesh(g: DomeGeom = DOME): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(g.cx, g.cy, g.R + 2.6, g.R + 2.6, 36, Math.PI / 36), g.z0 - 1, g.z0 + 3.2, { ...BR, topScale: 0.96 }));
  m.push(...domeBand({ ...g, petals: 1, R: g.R - 0.7, H: g.H - 0.7 }, CROWN_R - 2, g.R - 0.7, DK, { gap: 0, rings: 5, segs: 36 }));
  m.push(...domeBand(g, CROWN_R, g.R, PL_LT, { gap: 0.07, rings: 8, segs: 6 }));
  // reactor well under the crown (the core sprite rises out of it)
  const wz = g.z0 + g.H * 0.78;
  m.push(...prism(ngon(g.cx, g.cy, CROWN_R + 0.5, CROWN_R + 0.5, 24, Math.PI / 24), wz - 4, wz, { ...DK }));
  return m;
}

export function hullMesh(v: Variant = 'A'): Mesh {
  if (v === 'B') return hullMeshB();
  const m: Mesh = [];
  const Z = DECK_Z;
  const ch = chassisOutline();

  // ── A. Chassis: dark underframe, red-oxide flanks (the south face shows under the oblique lift), gunmetal deck
  m.push(...slab(ch, 3, Z, GM_DK, { ts: 0.985, side: OX_DK }));
  // big lit deck plates (few, bold, raised with bright bevels): wing plates beside the dome, the forward gun deck
  for (const s of [-1, 1] as const) m.push(...sbox(s < 0 ? -49 : 34, -30, s < 0 ? -34 : 49, 32, Z, Z + 1.8, OX, { ts: [0.86, 0.96], side: OX_DK }));
  m.push(...sbox(-42, 36, 42, 56, Z, Z + 1.2, GM, { ts: [0.96, 0.88] }));
  // buffer beams with hazard stripes (decals), red-oxide buffers
  m.push(...sbox(-44, 57, 44, 65, 4, Z + 1.4, HZ, { ts: [0.99, 0.8] }));
  m.push(...sbox(-40, -65, 32, -60, 4, Z + 1.4, HZ, { ts: [0.99, 0.8] }));
  for (const bx of [-34, 34]) m.push(...disc(bx, 67, 3, 4, 9, OX, { ts: 0.85 }, 10));

  // ── B. Gun-car cradle: an outrigger of two long girders carrying the spur track, tied to the chassis by two arms
  for (const y of [-44, 30]) m.push(...sbox(48, y, 60, y + 8, 3, 8, GM, { side: GM_DK }));
  m.push(...sbox(SPUR.x0, SPUR.y0, SPUR.x0 + 4, SPUR.y1, 2, 6.5, GM, { side: GM_DK }));
  m.push(...sbox(SPUR.x1 - 4, SPUR.y0, SPUR.x1, SPUR.y1, 2, 6.5, GM, { side: GM_DK }));
  for (let y = SPUR.y0 + 3; y < SPUR.y1 - 2; y += 6) m.push(...sbox(SPUR.x0 + 3, y, SPUR.x1 - 3, y + 2.4, 5, 6.4, DK_LT));
  for (const rx of SPUR.rails) m.push(...sbox(rx - 0.8, SPUR.y0 + 1, rx + 0.8, SPUR.y1 - 1, 6.4, RAIL_Z, PL_LT));
  // buffer stops at both spur ends (hazard striped)
  for (const y of [SPUR.y0 - 3, SPUR.y1 - 2]) m.push(...sbox(SPUR.x0, y, SPUR.x1, y + 5, 2, 10, HZ, { ts: [0.92, 0.7], side: OX_DK }));

  // ── C. Engine house at the rear (north), offset left; one tall red-oxide stack, a pair of small exhausts
  m.push(...slab([[-46, -62], [24, -62], [30, -56], [30, -38], [24, -33], [-40, -33], [-46, -39]], Z, 21, OX, { ts: [0.95, 0.9], side: OX_DK }));
  m.push(...sbox(-40, -58, -6, -40, 21, 22.6, OX_LT, { ts: [0.9, 0.86] })); // lit roof plate
  m.push(...oval(-24, -50, 7, 7.5, 21, 26, GM_DK, { ts: 0.92 }, 18)); // stack base
  m.push(...oval(-24, -50, 5.6, 6, 26, 40, GM, { ts: 0.96 }, 18));
  m.push(...oval(-24, -50, 6.2, 6.6, 36, 38.5, BR, {}, 18)); // brass band
  m.push(...oval(-24, -50, 4.2, 4.6, 40, 40.3, DK, {}, 14)); // open mouth
  for (const ex of [12, 20]) {
    m.push(...disc(ex, -50, 2.6, 21, 29, DK_LT, { ts: 0.9 }, 10));
    m.push(...disc(ex, -50, 1.6, 29, 29.3, DK, {}, 8));
  }
  // signal mast at the rear right corner (lamps are overlay sprites)
  m.push(...sbox(38, -60, 40, -57, Z, 30, DK_LT));
  m.push(...sbox(33, -60, 45, -58.5, 28, 29.5, DK_LT));

  // ── D. Hardpoint pedestals: radiator banks on the dome shoulders, rail-cannon barbettes on the gun deck
  for (const [sx, sy] of SOCKETS.banks) m.push(...sbox(sx - 11, sy - 12, sx + 11, sy + 12, Z, BANK_Z, GM_DK, { ts: 0.94 }));
  for (const [sx, sy] of SOCKETS.cannons) {
    m.push(...disc(sx, sy, 13, Z + 1.2, BARBETTE_Z - 0.6, BR, { ts: 0.96 }, 24));
    m.push(...disc(sx, sy, 11, BARBETTE_Z - 0.6, BARBETTE_Z, DK, {}, 20));
  }

  // ── E. The dome (dominant mass)
  m.push(...domeMesh());
  return m;
}

/** Study B: a stepped ziggurat citadel on a long crawler body with banks of small bogies (rejected; see NOTES.md). */
function hullMeshB(): Mesh {
  const m: Mesh = [];
  const Z = DECK_Z;
  m.push(...slab([[-56, -70], [56, -70], [62, -60], [62, 66], [52, 74], [-52, 74], [-62, 66], [-62, -60]], 3, Z, GM, { side: OX_DK }));
  m.push(...slab([[-44, -54], [44, -54], [44, 40], [-44, 40]], Z, 18, GM_LT, { ts: 0.9, side: GM_DK }));
  m.push(...slab([[-32, -44], [32, -44], [32, 26], [-32, 26]], 18, 26, GM_LT, { ts: 0.88, side: GM_DK }));
  m.push(...domeMesh({ cx: 0, cy: -8 + 40 * O, z0: 26, R: 18, H: 14, petals: 6, phase: 0 }).filter((t) => t.mat !== 'brass_bronze'));
  for (let y = -60; y <= 60; y += 24) for (const s of [-1, 1]) m.push(...sbox(s * 62 - 4, y - 7, s * 62 + 4, y + 7, 0, 7, OX, { side: OX_DK }));
  m.push(...sbox(-40, 66, 40, 74, 4, Z + 1.4, HZ, { ts: [0.99, 0.8] }));
  return m;
}

/** Hazard stripes (yellow/black, 45°) across a beam roof between screen x0..x1, y0..y1 at height z. */
function hazard(x0: number, y0: number, x1: number, y1: number, z: number): Decal[] {
  const d: Decal[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    if ((((x + y) % 8) + 8) % 8 < 4) d.push({ at: at(x, y, z + 0.01), on: 'marking_yellow', px: [[0, 0, 'dark_metal', 0]] });
  }
  return d;
}

export function hullDecals(v: Variant = 'A'): Decal[] {
  const d: Decal[] = [];
  if (v === 'B') return hazard(-40, 66, 40, 73, DECK_Z + 1.4);
  d.push(...hazard(-44, 57, 44, 64, DECK_Z + 1.4));
  d.push(...hazard(-40, -65, 32, -61, DECK_Z + 1.4));
  for (const y of [SPUR.y0 - 3, SPUR.y1 - 2]) d.push(...hazard(SPUR.x0, y, SPUR.x1, y + 4, 10));
  // brass louvres on the engine-house roof (three bold slats)
  for (const y of [-55, -51, -47]) d.push(line(-2, y, 20, y, 21, 'brass_bronze', 3));
  // a red-oxide recognition band across the forward gun deck
  d.push(line(-12, 36, 12, 36, DECK_Z + 1.2, 'crane_oxide', 3));
  return d;
}

export const HULL_SPEC: RenderSpec = {
  w: 176, h: 168, ax: 80, ay: 86,
  coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 240, contrast: 'punchy', maxColours: 32,
  noCrease: ['core_amber', 'marking_yellow'],
};
