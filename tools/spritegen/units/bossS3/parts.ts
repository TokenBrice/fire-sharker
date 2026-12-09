// `boss_s3_rail_fortress` part sprites (v0.8 k3): the twin-cannon forward turrets and the rocket-rack aft turrets
// (9 direction frames each, d04 = south), the armoured hood a turret hides under while its blast shutter is shut, the
// burning open barbettes left by destroyed turrets, the furnace (core) states and its two sliding doors, and the
// outboard drive-wheel sets (8 rolling frames per side: tilted spoked drivers with counterweights, coupling and main
// rods, crosshead and piston rod stroking into the steam cylinder).

import { box, ngon, prism, quad, rotZ, type Mesh, type P2, type V3 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { CYLINDERS, DRIVERS_Y, FURNACE_Z, WHEEL_R, WHEEL_X } from './hull.ts';
import {
  AM, AM_DK, AM_HOT, AM_LT, BONE, BONE_DK, BONE_LT, BR, BR_DK, IR, IR_DK, IR_LT, O, RU, RU_DK, RU_LT, ST, ST_LT,
} from './lib.ts';

const COMMON = { coverage: 6, edgeStep: 0.8, oblique: O, contrast: 'punchy' } as const;

// ── Forward turrets (fl / fr): a heavy faceted gun-house with twin cannons and a rust glacis (aims; 9 directions) ──

export function cannonMesh(rot: number): Mesh {
  const m: Mesh = [];
  const house: P2[] = [[-9, -11], [9, -11], [12, -6], [12.5, 5], [8, 11], [-8, 11], [-12.5, 5], [-12, -6]];
  m.push(...prism(house, 0, 7.6, { ...IR, topScale: [0.84, 0.84], topShift: [0, -1.2], sideMat: IR_DK }));
  // pale bone-cream armoured turret roof & front glacis (high contrast against dark iron chassis)
  m.push(...box(-8, -9.2, 8, 2.5, 7.6, 9.4, { ...BONE, topScale: [0.9, 0.84] }));
  m.push(...prism([[-9, 2.5], [9, 2.5], [7, 10], [-7, 10]], 3.2, 8.8, { ...BONE_LT, topScale: [0.86, 0.72], topShift: [0, -1.2], sideMat: BONE_DK }));
  // one heavy howitzer barrel (lit pale steel top strip on a dark tube), a brass recoil collar, a slotted rust muzzle brake
  m.push(...box(-3.4, 8, 3.4, 27, 3.2, 8, { ...IR, topScale: [0.7, 1] }));
  m.push(...box(-1.3, 9, 1.3, 26, 8, 8.4, { ...ST }));
  m.push(...box(-4.2, 9.5, 4.2, 13, 3, 8.6, { ...BR }));
  m.push(...box(-4.8, 25, 4.8, 31, 2.8, 8.6, { ...RU_LT, topScale: [0.9, 0.9] }));
  for (const sy of [26.6, 28.8]) m.push(...box(-4.9, sy, 4.9, sy + 0.8, 8.6, 8.8, { ...IR_DK }));
  // glowing breech vent on the rear roof (the shells are cast hot)
  m.push(...box(-4, -8, 4, -6.4, 9.4, 9.8, { ...AM }));
  // commander's cupola, offset left (asymmetry)
  m.push(...prism(ngon(-4.5, -4, 3, 3, 10, 0.3), 9.4, 11.4, { ...IR, topScale: 0.8 }));
  return rotZ(m, rot);
}

// ── Aft turrets (rl / rr): a squat domed rocket rack — four launch tubes in a pale-armoured cradle (aims; 9 directions)

export function rackMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, -2, 11.5, 10.5, 14, Math.PI / 14), 0, 5, { ...IR, topScale: 0.8, sideMat: IR_DK }));
  // rocket pod on a trunnion: pale bone-cream armoured shroud, 2 x 3 grid of glowing furnace-orange tubes, dark blast lip
  m.push(...prism([[-9.2, -8], [9.2, -8], [9.8, 12], [-9.8, 12]], 4, 12, { ...BONE, topScale: [0.9, 0.92], topShift: [0, 1], sideMat: BONE_DK }));
  for (const tx of [-4.6, 0, 4.6]) for (const ty of [-3, 4]) {
    m.push(...box(tx - 1.9, ty - 2.2, tx + 1.9, ty + 2.2, 12, 12.3, { ...IR_DK }));
    m.push(...box(tx - 1, ty - 1.2, tx + 1, ty + 1.2, 12.3, 12.6, { ...AM }));
  }
  m.push(...box(-10, 11, 10, 15, 3, 10, { ...RU, topScale: [0.94, 0.7] }));
  return rotZ(m, rot);
}
export const TURRET_SPEC: RenderSpec = { ...COMMON, w: 64, h: 64, ax: 32, ay: 32, edgeStep: 0.9, shadowReach: 60, maxColours: 16, noCrease: ['core_amber'] };

/** Blast hood closed over a barbette while its turret's shutter is shut: a low riveted pale-armoured clamshell. */
export function hoodMesh(): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 12.5, 12, 18, Math.PI / 18), 0, 5, { ...IR, topScale: 0.84, sideMat: IR_DK }));
  for (const s of [-1, 1]) m.push(...prism([[s * 0.8, -9.5], [s * 9.5, -6], [s * 10, 6], [s * 0.8, 9.5]].map(([x, y]) => [x, y] as P2), 5, 6.8, { ...BONE, topScale: 0.9, sideMat: BONE_DK }));
  m.push(...box(-0.7, -10, 0.7, 10, 5, 6.4, { ...IR_DK }));
  return m;
}
export const HOOD_SPEC: RenderSpec = { ...COMMON, w: 32, h: 32, ax: 16, ay: 16, shadowReach: 40, maxColours: 12 };

/** Burning open barbette (turret blown off): torn ring, glowing magazine, a barrel thrown across. */
export function pitMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  const torn: P2[] = v === 0
    ? [[-11, -9], [6, -12], [13, -3], [10, 9], [-4, 12], [-13, 4]]
    : [[-8, -12], [11, -8], [13, 4], [4, 13], [-10, 9], [-13, -2]];
  m.push(...prism(torn, 0, 3.5, { ...IR_DK, topScale: 0.84 }));
  m.push(...prism(torn.map(([x, y]) => [x * 0.55, y * 0.55] as P2), 3.5, 3.8, { ...AM }));
  m.push(...prism(torn.map(([x, y]) => [x * 0.25 - 1, y * 0.25 - 1] as P2), 3.8, 4, { ...AM_HOT }));
  m.push(...rotZ(box(-1.6, 3, 1.6, 19, 1, 4, IR_LT), v === 0 ? 0.8 : -0.9));
  m.push(...rotZ(box(-1.4, 2, 1.4, 12, 1, 3.4, RU), v === 0 ? -0.4 : 0.5));
  return m;
}
export const PIT_SPEC: RenderSpec = { ...COMMON, w: 44, h: 44, ax: 22, ay: 22, coverage: 7, noCrease: ['core_amber'], maxColours: 14 };

// ── Furnace (core) ───────────────────────────────────────────────────────────────────────────────────────────────
// Built around the core socket (0,0) at the hearth rim height. Locked: a riveted iron furnace cap split by a glowing
// seam, grate slits glowing. Bay: the open furnace mouth, a molten pool churning. Exposed: the crucible heaved up out
// of the hearth, white-hot. The two doors (shutter sprites) slide apart over the bay.

const Zc = FURNACE_Z;
export const DOOR = { halfW: 17, h: 34 } as const;
const HATCH_R = 17;

/** Half-disc (D) outline of one door leaf, straight edge on x = 0, in screen px around the core. */
const leaf = (side: -1 | 1, r: number, k = 12): P2[] => {
  const pts: P2[] = [[0, -r * 0.96]];
  for (let i = 0; i <= k; i++) { const a = -Math.PI / 2 + (i / k) * Math.PI; pts.push([side * Math.cos(a) * r, Math.sin(a) * r * 0.96]); }
  pts.push([0, r * 0.96]);
  return side < 0 ? pts.reverse() : pts;
};

export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  const n = (r: number, k = 18, ry = r) => ngon(0, Zc * O, r, ry, k, Math.PI / k);
  const lift = (pts: P2[], z: number) => pts.map(([x, y]) => [x, y + z * O] as P2);
  if (state === 'locked') {
    // the furnace hatch shut: two riveted iron leaves (a round hatch split down the middle), a white-hot seam and a
    // ring of fire leaking round the rim, a glowing peephole in each leaf
    m.push(...prism(n(19, 22, 18), Zc - 1, Zc + 0.8, { ...AM_LT }));
    for (const s of [-1, 1] as const) {
      m.push(...prism(lift(leaf(s, HATCH_R).map(([x, y]) => [x + s * 0.8, y] as P2), Zc + 4), Zc, Zc + 4, { ...IR, topScale: 0.92, sideMat: IR_DK }));
      m.push(...prism(lift(leaf(s, HATCH_R - 4.5).map(([x, y]) => [x + s * 2.4, y] as P2), Zc + 5.2), Zc + 4, Zc + 5.2, { ...BONE, topScale: 0.9, sideMat: BONE_DK }));
    }
    m.push(...box(-0.8, -16 + Zc * O, 0.8, 16 + Zc * O, Zc, Zc + 1.6, { ...AM_HOT }));
  } else {
    const hot = state === 'exposed';
    // the furnace mouth: dark iron wall, a molten pool (bay) or the crucible heaved up white-hot (exposed); the molten
    // zones are flat at one height (stacked discs would show their oblique walls as crescents)
    const zt = Zc + (hot ? 6 : 0.4);
    const flat = (r: number, ry: number, k: number, mat: { mat: string; bias?: number }, dz: number) =>
      m.push(...prism(ngon(0, zt * O, r, ry, k, Math.PI / k), zt + dz - 0.05, zt + dz, { ...mat }));
    m.push(...prism(n(18.5, 20, 17), Zc - 6, Zc - 1, { ...IR_DK, topScale: 0.96 }));
    if (hot) m.push(...prism(ngon(0, zt * O, 16.5, 15, 20, Math.PI / 20), Zc - 1, zt, { ...IR, topScale: 0.97, sideMat: IR_DK }));
    flat(15, 13.6, 20, hot ? RU : AM_DK, 0.02);
    flat(13, 11.8, 20, AM, 0.04);
    flat(9.5, 8.6, 16, AM_LT, 0.06);
    flat(5, 4.4, 12, hot ? AM_HOT : AM_LT, 0.08);
    if (hot) {
      // crucible lifting lugs and the pouring spout toward the player
      for (const s of [-1, 1]) m.push(...box(s * 17 - 2, -2 + zt * O, s * 17 + 2, 3 + zt * O, Zc, zt + 1.5, { ...BR }));
      m.push(...prism(([[-3, 13], [3, 13], [2, 18], [-2, 18]] as P2[]).map(([x, y]) => [x, y + zt * O] as P2), Zc + 1, zt - 0.5, { ...IR_LT }));
    }
  }
  return m;
}
export const CORE_SPEC: RenderSpec = { ...COMMON, w: 46, h: 46, ax: 23, ay: 23, noCrease: ['core_amber'], maxColours: 16 };

/** One furnace door leaf (side -1 = left): a riveted iron half-disc with a rust boss; slides into the hearth rim. */
export function doorMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  m.push(...prism(leaf(side, HATCH_R).map(([x, y]) => [x + side * 0.8, y + 4 * O] as P2), 0, 4, { ...IR, topScale: 0.92, sideMat: IR_DK }));
  m.push(...prism(leaf(side, HATCH_R - 4.5).map(([x, y]) => [x + side * 2.4, y + 5.2 * O] as P2), 4, 5.2, { ...BONE, topScale: 0.9, sideMat: BONE_DK }));
  return m;
}
export const DOOR_SPEC_L: RenderSpec = { ...COMMON, w: DOOR.halfW + 1, h: DOOR.h + 2, ax: DOOR.halfW + 1, ay: (DOOR.h + 2) >> 1, castShadow: false, maxColours: 10 };
export const DOOR_SPEC_R: RenderSpec = { ...DOOR_SPEC_L, ax: 0 };

// ── Drive wheels: one set per side (outboard of the frame); 8 frames per revolution ──────────────────────────────────

export const DRIVE_FRAMES = 8;
/** Tilt of the wheel faces toward the camera (stylised: spokes and rods read from above). */
const TILT = 0.95;
const AXLE_Z = WHEEL_R;
const CRANK = 5.2;

/** Point on the (tilted) face plane of a side's wheels: along-track `y` (screen), radial offset (dy, dz) in the face. */
function facePt(side: -1 | 1, y: number, dy: number, dz: number, lift = 0): V3 {
  // in-plane "up" leans inward (the wheel tops tuck under the running board), so the outer face looks up-and-out
  const ux = -side * Math.sin(TILT), uz = Math.cos(TILT);
  const nx = side * Math.cos(TILT), nz = Math.sin(TILT); // outward-up face normal: `lift` stacks rods on the face
  return [side * WHEEL_X + ux * dz + nx * lift, y + dy + AXLE_Z * O, AXLE_Z + uz * dz + nz * lift];
}

/** A flat polygon in the face plane: pts are [dy, dz] around wheel centre y; `lift` raises it off the face. */
function facePoly(side: -1 | 1, y: number, pts: readonly P2[], lift: number, mat: { mat: string; bias?: number }): Mesh {
  const out: Mesh = [];
  const P = pts.map(([dy, dz]) => facePt(side, y, dy, dz, lift));
  for (let i = 1; i + 1 < P.length; i++) out.push({ p: [P[0]!, P[i]!, P[i + 1]!], mat: mat.mat, bias: mat.bias ?? 0 });
  return out;
}
const ring = (r: number, k: number, a0 = 0): P2[] => Array.from({ length: k }, (_, i) => [Math.cos(a0 + (i / k) * Math.PI * 2) * r, Math.sin(a0 + (i / k) * Math.PI * 2) * r] as P2);

/** A bar between two face points (dy, dz pairs at wheel-centre y0 / y1), `w` wide, on face layer `lift`. */
function faceBar(side: -1 | 1, y0: number, a: P2, y1: number, b: P2, w: number, lift: number, mat: { mat: string; bias?: number }): Mesh {
  const A = [y0 + a[0], a[1]] as P2, B = [y1 + b[0], b[1]] as P2;
  const dx = B[0] - A[0], dz = B[1] - A[1], l = Math.hypot(dx, dz) || 1;
  const px = (-dz / l) * w / 2, pz = (dx / l) * w / 2;
  return facePoly(side, 0, [[A[0] + px, A[1] + pz], [B[0] + px, B[1] + pz], [B[0] - px, B[1] - pz], [A[0] - px, A[1] - pz]], lift, mat);
}

function driveFace(side: -1 | 1, f: number): Mesh {
  const m: Mesh = [];
  const th = (f / DRIVE_FRAMES) * Math.PI * 2 * (side < 0 ? 1 : -1);
  for (const wy of DRIVERS_Y) {
    // tyre (bright steel ring), wheel centre (near-black), six spokes, a rust counterweight opposite the crank, hub
    const outer = ring(WHEEL_R, 24), inner = ring(WHEEL_R - 2.2, 24);
    for (let i = 0; i < 24; i++) {
      const j = (i + 1) % 24;
      m.push(...facePoly(side, wy, [outer[i]!, outer[j]!, inner[j]!, inner[i]!], 0, IR));
    }
    m.push(...facePoly(side, wy, ring(WHEEL_R - 2.2, 20), -0.2, IR_DK));
    for (let k = 0; k < 6; k++) {
      const a = th + (k / 6) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a), pc = -s * 0.9, ps = c * 0.9;
      m.push(...facePoly(side, wy, [[pc * 1.4, ps * 1.4], [c * 9.6 + pc, s * 9.6 + ps], [c * 9.6 - pc, s * 9.6 - ps], [-pc * 1.4, -ps * 1.4]], 0.2, IR));
    }
    const cw: P2[] = [];
    for (let k = 0; k <= 8; k++) { const a = th + Math.PI - 0.8 + (k / 8) * 1.6; cw.push([Math.cos(a) * 9.6, Math.sin(a) * 9.6]); }
    for (let k = 8; k >= 0; k--) { const a = th + Math.PI - 0.6 + (k / 8) * 1.2; cw.push([Math.cos(a) * 5.2, Math.sin(a) * 5.2]); }
    m.push(...facePoly(side, wy, cw, 0.4, RU));
    m.push(...facePoly(side, wy, ring(2.6, 10), 0.6, BR));
  }
  // crank pins (on every driver at the same phase), the coupling rod joining them, the main rod back to the crosshead
  const pin: P2 = [Math.cos(th) * CRANK, Math.sin(th) * CRANK];
  const y0 = DRIVERS_Y[0], y2 = DRIVERS_Y[2];
  m.push(...faceBar(side, y0, pin, y2, pin, 3, 1.2, RU_LT));
  const cyl = CYLINDERS[side < 0 ? 0 : 1]!;
  // crosshead x stays on the cylinder line; its y follows the crank (stroke = 2 * CRANK)
  const yX = cyl[1] - 16 + pin[0];
  m.push(...faceBar(side, DRIVERS_Y[1], pin, yX, [0, 0], 3.4, 1.6, ST_LT));
  m.push(...facePoly(side, yX, [[-2.6, -3], [2.6, -3], [2.6, 3], [-2.6, 3]], 1.8, BR)); // crosshead
  m.push(...faceBar(side, yX, [0, 0], cyl[1] - 6, [0, 0], 1.6, 1.4, ST)); // piston rod into the cylinder
  // crosshead guides (static bars) and brass crank-pin caps
  m.push(...faceBar(side, cyl[1] - 26, [0, 4], cyl[1] - 6, [0, 4], 1.2, 1, IR_LT));
  m.push(...faceBar(side, cyl[1] - 26, [0, -4], cyl[1] - 6, [0, -4], 1.2, 1, IR_DK));
  for (const wy of DRIVERS_Y) m.push(...facePoly(side, wy + pin[0], ring(1.5, 8).map(([a, b]) => [a, b + pin[1]] as P2), 2, BR));
  return m;
}
/** Drive wheels + motion for one side, frame f. The west face looks straight into the key light, so it is knocked
 *  down one ramp step to stay iron (not a pale disc); the east face is already in shade. */
export function driveMesh(side: -1 | 1, f: number): Mesh {
  const m = driveFace(side, f);
  return side < 0 ? m.map((t) => ({ ...t, bias: (t.bias ?? 0) - 1 })) : m;
}
export const DRIVE_SPEC: RenderSpec = { ...COMMON, w: 30, h: 112, ax: 15, ay: 56, edgeStep: 0.5, castShadow: false, maxColours: 14 };
/** Drive frames are modelled at the side's wheel plane x; the sprite anchor is (±WHEEL_X, 0) from the boss origin. */
export const driveAt = (side: -1 | 1, mesh: Mesh): Mesh => mesh.map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x - side * WHEEL_X, y, z]) as [V3, V3, V3] }));

export { quad, AM_LT, BR_DK, RU_DK, AM_DK, IR_LT };
