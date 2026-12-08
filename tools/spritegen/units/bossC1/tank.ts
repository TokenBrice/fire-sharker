// Classic Stage 1 mini-boss `enemy_classic_heavy_tank` ("Heavy Super-Tank"), v0.8 roll-out task b1: a heavy desert
// siege tank — wide twin tracks, a dark gunmetal hull, one big red-oxide turret carrying a single long main gun,
// hazard chevrons on the glacis and an amber reactor vent on the turret roof (the weak point).
//
// Sim (READ-ONLY, src/content/enemies.ts): one hitbox of radius 18 px around the unit centre, and every bullet (the
// 3-orb curtain and the aimed needle pair) spawns AT the unit centre. So the turret pivot sits exactly on the centre:
// the shots visibly leave the turret, and the turret's roof (with the weak point) is inside the hitbox.
//
// Screen coordinates are relative to the unit centre; heights in model px (oblique lift O = 0.4):
//   tracks 0..9 · mudguards 9..12 · hull deck 14 · engine deck 15.5 · stowage bins 17 · turret 15..25 · gun axis 21.

import { lathe, ngon, prism, rotZ, translate, type MatOpts, type Mesh, type P2, type V3 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, O, at, disc, grille, hazard, sbox, slab } from './parts.ts';

const GM = M('crane_gunmetal');
const GM_DK = M('crane_gunmetal', -1);
const GM_LT = M('crane_gunmetal', 1);
const OX = M('crane_oxide');
const OX_DK = M('crane_oxide', -1);
const DK = M('dark_metal');
const DK_LT = M('dark_metal', 1);
const AM = (b = 0): MatOpts => M('core_amber', b);

// ── Layout (screen px) ───────────────────────────────────────────────────────────────────────────────────────────
export const TRACK_X0 = 25;
export const TRACK_X1 = 37;
export const TRACK_Y0 = -49;
export const TRACK_Y1 = 41;
export const TRACK_Z = 9;
export const DECK_Z = 14;
/** Turret mesh is built around its pivot; frames are lifted so the pivot's mid-height lands on the unit centre. */
export const TURRET_Z0 = 15;
export const TURRET_Z1 = 25;
export const GUN_Z = 21;
/** Screen lift of the turret pivot (turret mid-height * O): mesh-space y offset that lands the roof centre on 0. */
export const PIVOT_LIFT = 21 * O;
/** Link period of the track pattern (px); the 4 tread frames step one px each. */
export const LINK = 4;

/** One track run: links with a bright grouser bar, a mid plate and a dark gap; `phase` shifts the pattern. */
export function trackMesh(side: -1 | 1, phase: number): Mesh {
  const m: Mesh = [];
  const x0 = side < 0 ? -TRACK_X1 : TRACK_X0, x1 = side < 0 ? -TRACK_X0 : TRACK_X1;
  // tread belt base (the dark gaps)
  m.push(...sbox(x0, TRACK_Y0, x1, TRACK_Y1, 0, TRACK_Z - 0.6, M('dark_metal', -1), { ts: [0.9, 0.97] }));
  // links: start at y0 - LINK so a shifted pattern still covers the run
  for (let y = TRACK_Y0 - LINK + (phase % LINK); y < TRACK_Y1; y += LINK) {
    const a = Math.max(TRACK_Y0 + 0.5, y), b = Math.min(TRACK_Y1 - 0.5, y + LINK - 1);
    if (b - a < 0.6) continue;
    m.push(...sbox(x0 + 0.6, a, x1 - 0.6, b, TRACK_Z - 1, TRACK_Z, DK, { ts: [0.94, 0.8] }));
    // centre guide horn: a darker notch in the middle of each link
    m.push(...sbox((x0 + x1) / 2 - 1, a + 0.3, (x0 + x1) / 2 + 1, b - 0.3, TRACK_Z, TRACK_Z + 0.25, M('dark_metal', -1)));
  }
  // idler / sprocket hubs showing on the end walls (oblique): discs on the front and rear faces
  return m;
}

/** Lit bevel strip (north or west edge of a plate): a thin raised sliver one or two ramp steps brighter. */
function bevel(x0: number, y0: number, x1: number, y1: number, z: number, m: MatOpts, k = 2): Mesh {
  return sbox(x0, y0, x1, y1, z, z + 0.15, { mat: m.mat, bias: (m.bias ?? 0) + k });
}

/** Main hull without tracks: lower hull, deck, glacis, engine deck, stowage bins, mudguards, exhausts, turret ring. */
export function hullBody(): Mesh {
  const m: Mesh = [];
  // lower hull between the tracks (mostly hidden) and the upper hull deck with chamfered rear corners
  m.push(...sbox(-24, -45, 24, 30, 0, 10, GM_DK));
  const deck: P2[] = [[-21, -45], [21, -45], [24, -42], [24, 12], [-24, 12], [-24, -42]];
  m.push(...slab(deck, 8, DECK_Z, GM_DK, { ts: [0.98, 0.99] }));
  m.push(...bevel(-23, -44.6, 23, -43.6, DECK_Z, GM_DK, 3), ...bevel(-24, -42, -23, 12, DECK_Z, GM_DK, 3));
  // long sloped glacis wedge: from the deck edge (z 14, y 12) down to a narrow nose (z 7, y 38)
  const g0 = DECK_Z, g1 = 7, NY = 38, NX = 14;
  m.push(...quadM([[-24, 12 + g0 * O, g0], [24, 12 + g0 * O, g0], [NX, NY + g1 * O, g1], [-NX, NY + g1 * O, g1]], GM));
  m.push(...quadM([[-24, 12 + g0 * O, g0], [-NX, NY + g1 * O, g1], [-NX, NY + g1 * O, 0], [-24, 12 + g0 * O, 0]], GM_DK));
  m.push(...quadM([[24, 12 + g0 * O, g0], [NX, NY + g1 * O, g1], [NX, NY + g1 * O, 0], [24, 12 + g0 * O, 0]], GM_DK));
  m.push(...quadM([[-NX, NY + g1 * O, g1], [NX, NY + g1 * O, g1], [NX, NY + g1 * O, 0], [-NX, NY + g1 * O, 0]], GM_DK));
  // glacis armour plate: a raised, lit applique carrying the hazard chevrons, and two tow hooks under the nose
  m.push(...slab([[-17, 24], [17, 24], [13, 35], [-13, 35]], 9, 11.6, GM_LT, { ts: [0.95, 0.85] }));
  for (const x of [-9, 9]) m.push(...sbox(x - 1.5, 38, x + 1.5, 41, 2, 5, DK));
  // engine deck: raised armoured block aft with two radiator wells (grille decals) and a centre spine
  m.push(...sbox(-20, -44, 20, -22, DECK_Z, 16, GM, { ts: [0.97, 0.95] }));
  m.push(...bevel(-20, -44, 20, -43, 16, GM), ...bevel(-20, -43, -19, -22, 16, GM));
  m.push(...sbox(-2, -43, 2, -23, 16, 17.6, GM_LT, { ts: [0.8, 0.97] }));
  // twin exhaust stacks on the rear corners (oxide, heat-rusted) with dark mouths
  for (const s of [-1, 1]) {
    m.push(...disc(s * 20, -46, 3.6, 6, 20, OX_DK, { ts: 0.9 }, 10));
    m.push(...disc(s * 20, -46, 2.2, 20, 20.3, DK, {}, 8));
  }
  // stowage bins along both deck edges: long oxide boxes framing the turret (big mass, bright lit bevel)
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -25 : 17, x1 = s < 0 ? -17 : 25;
    m.push(...sbox(x0, -20, x1, 10, DECK_Z, 19, OX, { ts: [0.9, 0.97] }));
    m.push(...bevel(x0 + 0.5, -19.6, x1 - 0.5, -18.8, 19, OX, 1), ...bevel(x0 + 0.5, -19, x0 + 1.4, 9.5, 19, OX, 1));
    m.push(...sbox(x0 + 1, -6, x1 - 1, -5, 19, 19.3, OX_DK));
  }
  // mudguards over the track ends (oxide) — the four corners
  for (const s of [-1, 1]) for (const [a, b] of [[-49, -39], [30, 41]] as const) {
    m.push(...sbox(s < 0 ? -38 : 24, a, s < 0 ? -24 : 38, b, TRACK_Z, 12.5, OX, { ts: [0.94, 0.86] }));
  }
  // turret ring: a dark recessed collar on the deck around the pivot
  m.push(...disc(0, 0, 18.5, DECK_Z, DECK_Z + 0.6, DK, {}, 24));
  // headlight housings on the glacis shoulders
  for (const s of [-1, 1]) m.push(...sbox(s * 20 - 2, 15, s * 20 + 2, 19, 12, 14.4, DK));
  return m;
}

function quadM(q: [V3, V3, V3, V3], m: MatOpts): Mesh {
  return [
    { p: [q[0], q[1], q[2]], mat: m.mat, bias: m.bias ?? 0 },
    { p: [q[0], q[2], q[3]], mat: m.mat, bias: m.bias ?? 0 },
  ];
}

export function hullMesh(phase = 0): Mesh {
  return [...trackMesh(-1, phase), ...trackMesh(1, phase), ...hullBody()];
}

export function hullDecals(): Decal[] {
  const d: Decal[] = [];
  // hazard chevrons across the bow lip
  d.push(hazard(-14, 28, 28, 4, 11.6, 6));
  // radiator grilles either side of the spine
  d.push(grille(-17, -41, 13, 15, 16, 'crane_gunmetal', 2));
  d.push(grille(4, -41, 13, 15, 16, 'crane_gunmetal', 2));
  // headlights (amber lenses)
  for (const s of [-1, 1]) d.push({ at: at(s * 20 - 1, 16, 14.41), px: [[0, 0, 'core_amber', 4], [1, 0, 'core_amber', 3], [0, 1, 'core_amber', 3], [1, 1, 'core_amber', 2]] });
  // bin latches (lit studs)
  for (const s of [-1, 1]) for (const y of [-14, 2]) d.push({ at: at(s < 0 ? -22 : 20, y, 19.01), px: [[0, 0, 'crane_oxide', 4]] });
  return d;
}

export const HULL_SPEC: RenderSpec = {
  w: 82, h: 104, ax: 41, ay: 56, coverage: 7, contrast: 'punchy', oblique: O, shadowReach: 100, edgeStep: 0.8,
  noCrease: ['core_amber'], maxColours: 24,
};

// ── Turret (rotates) and main gun (rotates, recoils) ────────────────────────────────────────────────────────────

/** Turret housing about its pivot (model origin), facing +y (south). */
export function turretBody(): Mesh {
  const m: Mesh = [];
  // cast turret: a wide rounded shell, flattened at the front for the mantlet, sloped cheeks (lit NW, dark SE)
  const body: P2[] = [[-9, 16], [9, 16], [15, 11], [18.5, 3], [18.5, -6], [15, -13], [8, -16], [-8, -16], [-15, -13], [-18.5, -6], [-18.5, 3], [-15, 11]];
  m.push(...prism(body, TURRET_Z0, TURRET_Z1, { ...OX, topScale: 0.8, sideMat: OX }));
  // rear bustle (ammunition store), a step lower, gunmetal
  m.push(...prism([[-12, -14], [12, -14], [10, -22], [-10, -22]], TURRET_Z0 + 1, TURRET_Z1 - 2, { ...GM, topScale: [0.9, 0.8] }));
  // gun mantlet (gunmetal block)
  m.push(...prism([[-6.5, 13], [6.5, 13], [6, 19.5], [-6, 19.5]], TURRET_Z0 + 2, TURRET_Z1 - 0.5, { ...GM, topScale: [0.85, 0.8] }));
  // commander cupola (gunmetal) on the rear-left
  m.push(...prism(ngon(-8, -6, 4.2, 4.2, 12, Math.PI / 12), TURRET_Z1, TURRET_Z1 + 2.8, { ...GM, topScale: 0.78 }));
  m.push(...prism(ngon(-8, -6, 1.8, 1.8, 8), TURRET_Z1 + 2.8, TURRET_Z1 + 3, DK));
  // weak point: armoured reactor vent on the roof — dark collar, amber core, two dark louvres
  m.push(...prism(ngon(4.5, -3, 6.5, 6.5, 14, Math.PI / 14), TURRET_Z1, TURRET_Z1 + 0.7, DK));
  m.push(...prism(ngon(4.5, -3, 4.6, 4.6, 12, Math.PI / 12), TURRET_Z1 + 0.7, TURRET_Z1 + 1.1, AM(1)));
  for (const y of [-4.6, -1.6]) m.push(...prism([[0.5, y], [8.5, y], [8.5, y + 0.9], [0.5, y + 0.9]], TURRET_Z1 + 1.1, TURRET_Z1 + 1.4, DK));
  // smoke-grenade dischargers on the cheeks
  for (const s of [-1, 1]) m.push(...prism([[s * 15 - 1.5, 4], [s * 15 + 1.5, 4], [s * 15 + 1.5, 8], [s * 15 - 1.5, 8]], TURRET_Z1 - 2, TURRET_Z1 + 0.5, DK));
  return m;
}

/** Main-gun pieces between y0 and y1 (pivot frame, facing +y): tube, fume extractor, muzzle brake. */
function gunPiece(y0: number, y1: number): Mesh {
  const m: Mesh = [];
  const tube = (a: number, b: number) => { const r = (y: number) => 3.1 - ((y - 17) / 36) * 0.3; return lathe([[a, r(a)], [b, r(b)]], 14, { ...GM, cz: GUN_Z }); };
  const clip = (a: number, b: number) => [Math.max(a, y0), Math.min(b, y1)] as const;
  for (const [a, b] of [[17, 29], [37, 51]] as const) { const [c, d] = clip(a, b); if (d > c) m.push(...tube(c, d)); }
  if (y0 <= 29 && y1 >= 37) m.push(...lathe([[29, 3.1], [30, 4.1], [36, 4.1], [37, 3]], 14, { ...GM_LT, cz: GUN_Z }));
  if (y0 <= 51 && y1 >= 58) {
    m.push(...lathe([[51, 4.4], [58, 4.4]], 14, { ...DK_LT, cz: GUN_Z }));
    m.push(...lathe([[58, 4.4], [58.2, 1.6]], 14, { ...DK, cz: GUN_Z }));
  }
  return m;
}

/** The single long main gun, from the mantlet to the muzzle brake, about the pivot, facing +y. */
export function gunBody(): Mesh {
  return gunPiece(17, 58);
}

/** Turret / gun frame: turned about the pivot, lifted so the pivot lands on the unit centre on screen. */
export function turretFrame(mesh: Mesh, rad: number): Mesh {
  return translate(rotZ(mesh, rad), [0, PIVOT_LIFT, 0]);
}

export const TURRET_SPEC: RenderSpec = {
  w: 56, h: 56, ax: 28, ay: 28, coverage: 7, contrast: 'punchy', oblique: O, edgeStep: 0.8, noCrease: ['core_amber'], maxColours: 16,
};
export const GUN_SPEC: RenderSpec = {
  w: 128, h: 128, ax: 64, ay: 64, coverage: 6, contrast: 'punchy', oblique: O, edgeStep: 0.8, maxColours: 12,
};

/** Direction frame k (16 = full circle, d00 up, clockwise, d08 = south) as a clockwise rotation from the authored south. */
export const dirRad = (k: number): number => ((k - 8) * Math.PI) / 8;

// ── Wreck: a broken machine ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The tank after the kill: hull crushed and burnt, the turret blown off its ring and lying upside-down across the
 * rear deck and the left track, the gun snapped (stub on the turret, the barrel lying on the ground), the right track
 * thrown and trailing behind, a glowing breach where the turret ring was.
 */
export function wreckMesh(): Mesh {
  const burn = (t: Mesh[number]): Mesh[number] => {
    const mat = t.mat === 'marking_yellow' ? 'dark_metal' : t.mat;
    const bias = (t.mat === 'core_amber' ? 0 : -1) + Math.min(0, t.bias);
    return { ...t, mat, bias };
  };
  const lower = (mesh: Mesh, f: (x: number, y: number, z: number) => number): Mesh =>
    mesh.map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x, y, f(x, y, z)]) as typeof t.p }));
  const m: Mesh = [];
  // hull: burnt, the right side slumped where the track was thrown; the turret-ring collar is gone
  const body = hullBody().filter((t) => {
    const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3, cy = (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3;
    return !(t.mat === 'dark_metal' && Math.hypot(cx, cy - 6) < 16);
  });
  m.push(...lower(body.map(burn), (x, _y, z) => Math.max(0, z - (x > 12 ? (x - 12) * 0.22 : 0))));
  // left track in place; right track broken at mid-length, its rear half thrown out at an angle
  m.push(...trackMesh(-1, 1).map(burn));
  const right = trackMesh(1, 2).map(burn);
  m.push(...right.filter((t) => t.p[0][1] > -6));
  m.push(...rotZ(lower(right.filter((t) => t.p[0][1] <= -6), (_x, _y, z) => z * 0.7), 0.42, 31, -6));
  // breach where the turret was: a dark torn pit with a burning lip (low, so the deck walls cast into it)
  m.push(...slab([[-13, -11], [9, -15], [15, 1], [7, 14], [-10, 12], [-16, 0]], 0, 6, AM(-2)));
  m.push(...slab([[-9, -7], [6, -10], [10, 1], [4, 9], [-7, 8], [-11, 0]], 0, 6.4, M('dark_metal', -1)));
  // turret: blown off its ring, flipped over and lying across the left track and the sand, gun stub attached
  const tur = [...turretBody(), ...gunPiece(17, 25)].map(burn);
  const fallen = lower(rotZ(tur, 2.55), (_x, _y, z) => Math.max(0, (z - TURRET_Z0) * 0.85 + 3));
  m.push(...translate(fallen, [-27, -14 + 3 * O, 0]));
  // the long gun snapped off and lies on the ground off the right flank
  const barrel = gunPiece(31, 58).map(burn);
  m.push(...translate(rotZ(translate(lower(barrel, (_x, _y, z) => Math.max(0, z - GUN_Z + 4.5)), [0, -31, 0]), -0.95), [33, 14, 0]));
  return m;
}

export const WRECK_SPEC: RenderSpec = {
  w: 120, h: 112, ax: 60, ay: 56, coverage: 7, contrast: 'punchy', oblique: O, shadowReach: 100, edgeStep: 0.8,
  noCrease: ['core_amber'], maxColours: 24,
};
