// `boss_c8_carrier` part sprites (v0.8 b8): the four aircraft elevators (the sim's pop-up "hatch" silos) carrying
// quad AA batteries — raised (9 direction frames, only the battery turns), lowered into the hangar (4 depth frames
// drawn by the overlay while the sim keeps the lift shut) and wrecked (collapsed burning pits) — plus the centre lift
// over the hangar magazine as the core (locked / bay / exposed + sliding leaves) and the island's search radar.
// Model origin (0,0,0) = sprite anchor = the socket at flight-deck height.

import { box, ngon, prism, rotZ, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { O, at, sbox } from '../bossC3/lib.ts';
import { CORE_HALF, DK, DK_LT, FD, FD_DK, GM, GM_DK, GM_LT, LIFT_HALF, ST, ST_LT } from './hull.ts';

const L = LIFT_HALF;
const AM = { mat: 'core_amber' } as const;

/** Hazard ring around a lift (identical to the hull's), drawn on the lip at deck height. */
export function liftRing(half = L): Decal {
  const px: [number, number, string, number][] = [];
  for (let y = -half - 2; y < half + 2; y++) for (let x = -half - 2; x < half + 2; x++) {
    if (x >= -half && x < half && y >= -half && y < half) continue;
    const band = (((x + y) % 6) + 6) % 6 < 3;
    px.push([x + half + 2, y + half + 2, band ? 'marking_yellow' : 'dark_metal', band ? 1 : 0]);
  }
  return { at: at(-half - 2, -half - 2, 0.01), px };
}

/** Quad AA battery (pointing south before rotation); `stowed` lays the barrels flat and aft. */
function battery(rot: number, z: number, stowed = false): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 7, 7, 16, Math.PI / 16), z, z + 1.6, { ...GM_DK }));
  const house: P2[] = [[-5.5, -5], [5.5, -5], [6.5, -1], [5, 4.5], [-5, 4.5], [-6.5, -1]];
  const g: Mesh = [];
  g.push(...prism(house, z + 1.6, z + 5.6, { ...GM, topScale: [0.84, 0.78], topShift: [0, -0.8], sideMat: GM_DK }));
  g.push(...box(-4.5, -4.4, 4.5, -2.2, z + 5.6, z + 6.2, { ...GM_LT })); // lit roof plate
  for (const bx of [-3.6, -1.2, 1.2, 3.6]) g.push(...box(bx - 0.55, stowed ? -2 : 3, bx + 0.55, stowed ? 8 : 15, z + 3.4, z + 4.6, { ...ST_LT }));
  for (const bx of [-3.6, 1.2]) if (!stowed) g.push(...box(bx - 0.7, 12.5, bx + 3.1, 14.5, z + 3.2, z + 4.8, { ...ST })); // muzzle bars
  m.push(...rotZ(g, stowed ? Math.PI : rot));
  return m;
}

/** Raised elevator: inner deck platform flush with the hull's hazard-ringed well, with the battery turned by `rot`.
 *  The outer hazard ring lives on the hull alone so hit-flashing a damaged elevator never bleaches its hazard border. */
export function liftMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...sbox(-L, -L, L, L, -1, 0, { ...FD }));
  m.push(...battery(rot, 0));
  return m;
}
export function liftDecals(): Decal[] {
  const px: [number, number, string, number][] = [];
  // platform seam (lit top-left bevel, dark shadow-side lip) and recessed corner tie-down lugs (clear of rotating barrels)
  for (let i = 0; i < 2 * L; i++) {
    px.push([i, 0, 'carrier_deck', 4], [0, i, 'carrier_deck', 4], [i, 2 * L - 1, 'dark_metal', 1], [2 * L - 1, i, 'dark_metal', 1]);
  }
  for (const [cx, cy] of [[3, 3], [2 * L - 5, 3], [3, 2 * L - 4], [2 * L - 5, 2 * L - 4]] as const) {
    px.push([cx, cy, 'carrier_deck', 2], [cx + 1, cy, 'carrier_deck', 2]);
  }
  return [{ at: at(-L, -L, 0.01), px }];
}
export const LIFT_SPEC: RenderSpec = { w: 34, h: 38, ax: 17, ay: 19, coverage: 6, edgeStep: 0.8, oblique: O, contrast: 'punchy', shadowReach: 60, maxColours: 16, noCrease: ['carrier_deck'] };

/** Lowered elevator `depth` px into the hangar: lip + hazard ring at deck height, shaft walls, platform + stowed battery. */
export function liftPitMesh(depth: number): Mesh {
  const m: Mesh = [];
  const W = L + 2, D = 16;
  // the lip ring (same footprint as the hull's hazard ring)
  m.push(...sbox(-W, -W, W, -L, -1, 0, FD), ...sbox(-W, L, W, W, -1, 0, FD), ...sbox(-W, -L, -L, L, -1, 0, FD), ...sbox(L, -L, W, L, -1, 0, FD));
  // shaft walls (only the north one faces the camera), a hangar floor
  m.push(...sbox(-L, -L - 0.5, L, -L, -D, 0, GM_DK));
  m.push(...sbox(-L, L, L, L + 0.5, -D, 0, DK));
  m.push(...sbox(-L, -L, L, L, -D - 1, -D, DK));
  // guide rails on the north wall
  for (const x of [-8, 8]) m.push(...sbox(x - 0.8, -L + 0.2, x + 0.8, -L + 1, -D, 0, GM));
  // the platform and its stowed battery
  m.push(...sbox(-L + 0.5, -L + 0.5, L - 0.5, L - 0.5, -depth - 1, -depth, FD_DK));
  m.push(...battery(0, -depth, true));
  return m;
}
export const PIT_DEPTHS = [3, 6.5, 10, 14] as const;

/** Collapsed elevator: the platform fallen askew into the burning hangar, the battery torn off. */
export function liftWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  const W = L + 2;
  m.push(...sbox(-W, -W, W, -L, -1, 0, FD_DK), ...sbox(-W, L, W, W, -1, 0, FD_DK), ...sbox(-W, -L, -L, L, -1, 0, FD_DK), ...sbox(L, -L, W, L, -1, 0, FD_DK));
  m.push(...sbox(-L, -L - 0.5, L, -L, -14, 0, DK));
  m.push(...sbox(-L, -L, L, L, -15, -14, AM)); // hangar fire glowing below
  // the platform hanging by one edge into the pit
  const tilt: Mesh = sbox(-L + 1, -L + 1, L - 1, L - 1, -1, 0, { mat: 'carrier_deck', bias: -2 });
  const a = v === 0 ? 0.55 : -0.5;
  const tm = tilt.map((t) => ({ ...t, p: t.p.map(([x, y, z]) => {
    const pivot = v === 0 ? -L : L; // hinge west (v0) or east (v1)
    const dx = x - pivot;
    return [pivot + dx * Math.cos(a) * Math.sign(1), y, z - Math.abs(dx) * Math.sin(Math.abs(a)) * 1.1] as [number, number, number];
  }) as [[number, number, number], [number, number, number], [number, number, number]] }));
  m.push(...tm);
  // twisted battery wreck on the low end
  const g = rotZ(box(-4, -4, 4, 3, -9, -5, { ...DK_LT }), v === 0 ? 0.7 : -0.6);
  m.push(...g.map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x + (v === 0 ? 5 : -5), y + 2, z]) as [[number, number, number], [number, number, number], [number, number, number]] })));
  m.push(...rotZ(box(-0.6, 0, 0.6, 12, -4, -3, GM_DK), v === 0 ? 2.4 : -2.2));
  return m;
}
export const LIFT_WRECK_SPEC: RenderSpec = { w: 34, h: 40, ax: 17, ay: 17, coverage: 6, edgeStep: 0.8, oblique: O, contrast: 'punchy', shadowReach: 60, maxColours: 16, noCrease: ['core_amber'] };
export const PIT_SPEC: RenderSpec = { w: 34, h: 38, ax: 17, ay: 17, coverage: 6, edgeStep: 0.8, oblique: O, contrast: 'punchy', shadowReach: 70, maxColours: 16, noCrease: ['carrier_deck'] };

// ── Core: the centre lift over the hangar magazine ─────────────────────────────────────────────────────────────────

const C = CORE_HALF - 1;
export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  m.push(...box(-C, -C, C, C, 0, 0.8, { ...DK }));
  if (state === 'locked') {
    // two armoured leaves meeting on the centreline; the hangar glow leaks through the seam and four vent slits
    m.push(...box(-C + 1, -C + 1, -0.6, C - 1, 0.8, 3.2, { ...GM, topScale: [0.94, 0.94] }));
    m.push(...box(0.6, -C + 1, C - 1, C - 1, 0.8, 3.2, { ...GM, topScale: [0.94, 0.94] }));
    m.push(...box(-0.6, -C + 1, 0.6, C - 1, 0.8, 3.4, { ...AM, bias: 2 }));
    for (const y of [-9, -3, 3, 9]) for (const s of [-1, 1]) m.push(...box(s > 0 ? 4 : -11, y - 0.7, s > 0 ? 11 : -4, y + 0.7, 3.2, 3.5, { ...AM, bias: 1 }));
  } else {
    // the hangar opened: magazine racks around a white-hot fire well
    m.push(...box(-C + 1, -C + 1, C - 1, C - 1, 0.5, 1.2, { ...AM, bias: state === 'exposed' ? -1 : -2 }));
    for (const s of [-1, 1]) m.push(...box(s * 11 - 2.5, -11, s * 11 + 2.5, 11, 1.2, 3, { ...DK_LT }));
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) m.push(...box(s * 11 - 1.8, -9 + i * 5.6, s * 11 + 1.8, -6.6 + i * 5.6, 3, 4, { ...AM, bias: state === 'exposed' ? 1 : 0 }));
    m.push(...prism(ngon(0, 0, 6.5, 6.5, 14, Math.PI / 14), 1.2, 2.6, { ...AM, bias: state === 'exposed' ? 1 : 0 }));
    m.push(...prism(ngon(0, 0, 3.4, 3.4, 10, Math.PI / 10), 2.6, 3.6, { ...AM, bias: state === 'exposed' ? 3 : 1 }));
  }
  return m;
}
export function coreDecals(state: 'locked' | 'bay' | 'exposed'): Decal[] {
  if (state !== 'locked') return [];
  // two bold yellow chevrons on each leaf pointing at the seam (painted on the doors)
  const px: [number, number, string, number][] = [];
  for (const s of [-1, 1]) for (let y = -9; y <= 9; y++) for (const off of [0, 6]) for (let k = 0; k < 2; k++) {
    const x = 3 + off + Math.round(Math.abs(y) * 0.55) + k;
    if (x <= 14) px.push([s * x - (s < 0 ? 1 : 0), y, 'marking_yellow', 1]);
  }
  return [{ at: at(0, 0, 3.3), px }];
}
export const CORE_SPEC: RenderSpec = { w: 38, h: 38, ax: 19, ay: 19, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy', noCrease: ['core_amber', 'marking_yellow'], maxColours: 14 };

/** Sliding leaf (hazard-banded inner edge). */
export function shutterMesh(_side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...box(-7, -14, 7, 14, 0, 3, { ...GM, topScale: [0.88, 0.94] }));
  return m;
}
export function shutterDecals(side: -1 | 1): Decal[] {
  const px: [number, number, string, number][] = [];
  const x0 = side < 0 ? 3 : -6;
  for (let y = -13; y < 13; y++) for (let x = 0; x < 3; x++) {
    const band = (((x + y) % 6) + 6) % 6 < 3;
    px.push([x0 + x, y, band ? 'marking_yellow' : 'dark_metal', band ? 1 : 0]);
  }
  return [{ at: [0, 0, 3.01], px }];
}
export const SHUTTER_SPEC: RenderSpec = { w: 16, h: 30, ax: 8, ay: 15, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy' };

/** Island search radar: a wide curved bedspring on a pedestal, frame / frames of a half turn. */
export function radarMesh(frame: number, frames: number): Mesh {
  const a = (frame / frames) * Math.PI;
  const m: Mesh = [];
  const bed: P2[] = [[-10, -2.2], [-4, -3], [4, -3], [10, -2.2], [10, 0.4], [4, -0.4], [-4, -0.4], [-10, 0.4]];
  m.push(...prism(bed, 3, 5.2, { ...ST_LT, topScale: [0.96, 0.7] }));
  for (let x = -8; x <= 8; x += 4) m.push(...box(x - 0.4, -2.8, x + 0.4, -0.2, 5.2, 5.6, { ...GM }));
  m.push(...prism(ngon(0, 0, 2, 2, 8), 0, 3, { ...DK }));
  return rotZ(m, a);
}
export const RADAR_SPEC: RenderSpec = { w: 26, h: 26, ax: 13, ay: 13, coverage: 6, edgeStep: 0.6, oblique: O, contrast: 'punchy' };
