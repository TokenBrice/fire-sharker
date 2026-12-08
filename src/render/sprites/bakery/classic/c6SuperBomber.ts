import { FX } from '../../../palette';
import { Px2x, clamp, hash2d, type BakedSprite2x, type MaterialRamp, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  CHAR_RAMP,
  C6_CAMO_DARK,
  C6_CAMO_TAN,
  C6_RUST_TAIL,
  E,
  STEEL_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericTurretWreck,
  paintScorch,
  paintSocketWell,
} from './shared';

export const CLASSIC_C6_BOSS_SPRITE_IDS = [
  'boss_c6_hull',
  'boss_c6_hulk_split',
  'boss_c6_thruster_0',
  'boss_c6_thruster_1',
  'boss_c6_hull_scar_1',
  'boss_c6_hull_scar_2',
  'boss_c6_hull_scar_3',
  'boss_c6_wing_gun_f',
  'boss_c6_wing_gun_r',
  'boss_c6_turret_wreck',
  'boss_c6_turret_wreck_1',
  'boss_c6_core_bay',
  'boss_c6_shutter_left',
  'boss_c6_shutter_right',
  'boss_c6_core_locked',
  'boss_c6_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 6 Boss: `boss_c6_super_bomber` — Colossal Edge-to-Edge Cruciform Camo Super-Bomber
// (`496×332` 2× = `248×166` logical, L3 air). Ground truth: `boss_s6.png`.
//
// Nose faces DOWN (+Y) toward the player; rust tail + cruciform tailplane at the top (-Y).
// Hull pixel for logical (x, y) = (248 + 2x, 166 + 2y). Sockets locked 1:1 with content & visual spec:
//   core(248,186)  wing_fl(80,194)  wing_fr(416,194)  wing_rl(152,134)  wing_rr(344,134)
// 4 wing engine nacelles at hull x = 44 / 116 / 380 / 452 (exhaust nozzles at y = 86..98) feed the
// mirrored twin-nozzle `boss_c6_thruster_*` plumes centred at logical (±84, -50).
// ─────────────────────────────────────────────────────────────────────────────

const HULL_W = 496;
const HULL_H = 332;
const HULL_CX = 248;
const HULL_CY = 166;
/** Pixel-centre x of the fuselage centre line. */
const MID = 247.5;

const SCAR_W = 132;
const SCAR_H = 136;
/** Logical X offset of the left half-wing scar layer (mirrored on the right). */
const C6_SCAR_OFFSET_X = -56;

// Stage-6 local material ramps (all palette-law safe: olive/khaki/charcoal/rust/teal, zero violet).
const C6_WING_OLIVE: MaterialRamp = [0x1f231b, 0x30362a, 0x484f3e, 0x646c55, 0x868e72];
const C6_CHARCOAL: MaterialRamp = [0x141618, 0x212427, 0x32363a, 0x474c51, 0x62676c];
/** Bold desert khaki camo patch ramp (brighter than `C6_CAMO_TAN` so patches read crisply against the olive base). */
const C6_CAMO_KHAKI: MaterialRamp = [0x4a4430, 0x6e6544, 0x938859, 0xb8ac74, 0xd6cb92];
const C6_NOSE_GLASS: MaterialRamp = [0x0c2626, 0x154846, 0x24706a, 0x45a094, 0x8fd6c8];
const C6_STENCIL_YELLOW = 0xdcb63c;
const C6_STENCIL_SHADOW = 0x5e4a16;
const C6_NAV_GREEN = 0x3ccf62;
const C6_GLASS_GLINT = 0xe2fff4;

/** Hull pixel for a logical boss offset. */
function S(ox: number, oy: number): readonly [number, number] {
  return [HULL_CX + ox * 2, HULL_CY + oy * 2];
}

/** Mirror a polygon across the hull centre line (continuous coordinates). */
function mirrorPoly(pts: readonly Pt2[], w = HULL_W): Pt2[] {
  return pts.map(([x, y]) => [w - x, y] as const);
}

/** Symmetric full polygon from a left half traced from the top root outward and back to the bottom root. */
function symPoly(leftHalf: readonly Pt2[], w = HULL_W): Pt2[] {
  return [...leftHalf, ...mirrorPoly(leftHalf, w).reverse()];
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Deterministic bilinear value noise in [0, 1). */
function vnoise(x: number, y: number, cell: number, seed: number): number {
  const gx = Math.floor(x / cell);
  const gy = Math.floor(y / cell);
  const fx = smooth(x / cell - gx);
  const fy = smooth(y / cell - gy);
  const a = hash2d(gx, gy, seed);
  const b = hash2d(gx + 1, gy, seed);
  const c = hash2d(gx, gy + 1, seed);
  const d = hash2d(gx + 1, gy + 1, seed);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

/** Jagged mirrored woodland/desert camouflage class: 0 = olive base, 1 = khaki-tan, 2 = charcoal. */
function camoClass(x: number, y: number, seed: number): 0 | 1 | 2 {
  const sx = (x < HULL_CX ? x : HULL_W - 1 - x) & ~1;
  const qy = y & ~1;
  const jag = (hash2d(sx >> 2, qy >> 2, seed + 3) - 0.5) * 0.1 + (hash2d(sx >> 1, qy >> 1, seed + 5) - 0.5) * 0.05;
  const n1 = vnoise(sx, qy, 30, seed) * 0.66 + vnoise(sx, qy, 11, seed + 1) * 0.34 + jag;
  const n2 = vnoise(sx + 131, qy + 57, 26, seed + 2) * 0.66 + vnoise(sx + 17, qy, 9, seed + 4) * 0.34 - jag;
  if (n2 > 0.56) return 2;
  if (n1 > 0.63) return 1;
  return 0;
}

interface RegionShade {
  readonly baseHeight: number;
  readonly specPower: number;
  readonly camberX: number;
  readonly camberY: number;
}

/**
 * Scanline polygon fill with `shadePoly`-identical airfoil normals, but a per-pixel material ramp
 * (camouflage patches, weathered rust tail, glazed nose) so every patch keeps the same lit 3D form.
 * Returning `null` from `pick` leaves the pixel untouched.
 */
function shadeRegion(
  px: Px2x,
  pts: readonly Pt2[],
  pick: (x: number, y: number) => MaterialRamp | null,
  o: RegionShade,
): void {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const rx = Math.max(1, (maxX - minX) * 0.5);
  const ry = Math.max(1, (maxY - minY) * 0.5);
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(px.h - 1, Math.ceil(maxY));
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    xs.length = 0;
    const sy = y + 0.5;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [x1, yA] = pts[i]!;
      const [x2, yB] = pts[j]!;
      if ((yA <= sy && yB > sy) || (yB <= sy && yA > sy)) xs.push(x1 + ((sy - yA) * (x2 - x1)) / (yB - yA));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const lx = Math.max(0, Math.ceil(xs[k]! - 0.5));
      const rxEnd = Math.min(px.w - 1, Math.floor(xs[k + 1]! - 0.5));
      for (let x = lx; x <= rxEnd; x++) {
        const ramp = pick(x, y);
        if (ramp === null) continue;
        const ux = clamp((x - cx) / rx, -1, 1);
        const uy = clamp((y - cy) / ry, -1, 1);
        const nx = clamp(ux * o.camberX, -0.92, 0.92);
        const ny = clamp(uy * o.camberY - 0.12, -0.92, 0.92);
        const nz = Math.sqrt(Math.max(0.14, 1 - Math.min(0.86, nx * nx + ny * ny)));
        px.setShaded(x, y, ramp, nx, ny, nz, clamp(o.baseHeight * (0.45 + 0.55 * nz), 0, 1), o.specPower);
      }
    }
  }
}

function camoPick(seed: number): (x: number, y: number) => MaterialRamp {
  return (x, y) => {
    const c = camoClass(x, y, seed);
    return c === 2 ? C6_CHARCOAL : c === 1 ? C6_CAMO_KHAKI : C6_WING_OLIVE;
  };
}

/** Piecewise-linear y along a polyline at x (polyline sorted by ascending x). */
function polyY(line: readonly Pt2[], x: number): number {
  for (let i = 0; i + 1 < line.length; i++) {
    const [xa, ya] = line[i]!;
    const [xb, yb] = line[i + 1]!;
    if (x <= xb || i + 2 === line.length) {
      const t = clamp((x - xa) / Math.max(1, xb - xa), 0, 1);
      return ya + (yb - ya) * t;
    }
  }
  return line[0]![1];
}

/** Paint a seam polyline on both wings (mirrored). */
function symSeam(px: Px2x, line: readonly Pt2[], dark: number, hi?: number): void {
  for (let i = 0; i + 1 < line.length; i++) {
    const [xa, ya] = line[i]!;
    const [xb, yb] = line[i + 1]!;
    px.panelSeam(xa, ya, xb, yb, dark, hi);
    px.panelSeam(HULL_W - 1 - xa, ya, HULL_W - 1 - xb, yb, dark, hi);
  }
}

/** Rivet row along a polyline on both wings. */
function symRivets(px: Px2x, line: readonly Pt2[], x0: number, x1: number, step: number): void {
  for (let x = x0; x <= x1; x += step) {
    const y = Math.round(polyY(line, x));
    px.rivet(x, y, E.rivet, C6_CHARCOAL[0]!);
    px.rivet(HULL_W - 2 - x, y, E.rivet, C6_CHARCOAL[0]!);
  }
}

/** 7-segment military stencil digit (12×20, 3px strokes) with a 1px drop shadow. */
function stencilDigit(px: Px2x, x: number, y: number, digit: number): void {
  const SEGS: readonly (readonly number[])[] = [
    [0, 1, 2, 4, 5, 6], // 0
    [2, 5], // 1
    [0, 2, 3, 4, 6], // 2
    [0, 2, 3, 5, 6], // 3
    [1, 2, 3, 5], // 4
    [0, 1, 3, 5, 6], // 5
    [0, 1, 3, 4, 5, 6], // 6
  ];
  const segRects: readonly (readonly [number, number, number, number])[] = [
    [2, 0, 8, 3], // 0 top
    [0, 2, 3, 8], // 1 upper-left
    [9, 2, 3, 8], // 2 upper-right
    [2, 9, 8, 3], // 3 middle
    [0, 11, 3, 8], // 4 lower-left
    [9, 11, 3, 8], // 5 lower-right
    [2, 18, 8, 3], // 6 bottom
  ];
  const segs = SEGS[digit] ?? SEGS[0]!;
  for (const s of segs) {
    const [rx, ry, rw, rh] = segRects[s]!;
    px.rect(x + rx + 1, y + ry + 1, rw, rh, C6_STENCIL_SHADOW, 255, 0.5);
  }
  for (const s of segs) {
    const [rx, ry, rw, rh] = segRects[s]!;
    px.rect(x + rx, y + ry, rw, rh, C6_STENCIL_YELLOW, 255, 0.62);
  }
}

/** Yellow/black diagonal hazard band. */
function hazardBand(px: Px2x, x: number, y: number, w: number, h: number): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      px.set(xx, yy, ((xx + yy) >> 2) & 1 ? C6_STENCIL_YELLOW : B.charDeep, 255, 0.6);
    }
  }
}

/** Heavy armoured wing engine nacelle: charcoal cowling pod, khaki cowl bands, front turbine intake, top exhaust nozzle. */
function paintNacelle(px: Px2x, nx: number): void {
  px.cylinder(nx - 13, 96, 27, 134, 'vertical', C6_CHARCOAL, 0.86, 16);
  // Upper armoured cowling crown & khaki cowl bands
  px.cylinder(nx - 7, 104, 15, 118, 'vertical', C6_WING_OLIVE, 0.92, 18);
  for (const by of [140, 184]) px.cylinder(nx - 13, by, 27, 6, 'vertical', C6_CAMO_TAN, 0.9, 16);
  for (let y = 108; y <= 220; y += 12) {
    px.rivet(nx - 10, y, E.rivet, C6_CHARCOAL[0]!);
    px.rivet(nx + 9, y, E.rivet, C6_CHARCOAL[0]!);
  }
  px.panelSeam(nx - 8, 100, nx - 8, 226, C6_CHARCOAL[0]!, C6_CHARCOAL[3]);
  px.panelSeam(nx + 7, 100, nx + 7, 226, C6_CHARCOAL[0]!, C6_CHARCOAL[3]);
  // Front recessed turbine intake (leading edge, +Y)
  px.dome(nx, 230, 14, 8, STEEL_RAMP, 0.9, 20);
  for (let y = 222; y <= 238; y++) {
    for (let x = nx - 12; x <= nx + 12; x++) {
      const dx = (x - nx) / 11;
      const dy = (y - 230.5) / 6;
      const r2 = dx * dx + dy * dy;
      if (r2 <= 1) px.set(x, y, r2 > 0.72 ? C6_CHARCOAL[0]! : E.muzzle, 255, 0.18);
    }
  }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2;
    px.line(nx + Math.cos(a) * 3, 230.5 + Math.sin(a) * 2, nx + Math.cos(a) * 9.5, 230.5 + Math.sin(a) * 5, E.steelDark, 255, 1, 0.3);
  }
  px.dome(nx, 230.5, 3.5, 2.5, STEEL_RAMP, 0.7, 22);
  // Aft exhaust nozzle (trailing edge, -Y): plumes attach here
  px.bevelPlate(nx - 10, 86, 21, 12, STEEL_RAMP, 2, 0.84, 20);
  px.rect(nx - 6, 86, 13, 5, E.muzzle, 255, 0.2);
  px.setEmissive(nx, 87, FX.fireOrange, 150);
}

/** Recessed dark engine/exhaust ring on the aft spine. */
function paintEngineRing(px: Px2x, cy: number): void {
  px.dome(MID, cy, 17, 15, STEEL_RAMP, 0.82, 18);
  for (let y = Math.floor(cy - 13); y <= Math.ceil(cy + 13); y++) {
    for (let x = Math.floor(MID - 14); x <= Math.ceil(MID + 14); x++) {
      const d = Math.hypot((x - MID) / 13.5, (y - cy) / 12);
      if (d > 1) continue;
      const hex = d > 0.88 ? C6_CHARCOAL[0]! : d > 0.6 ? E.muzzle : d > 0.48 ? E.steelDark : C6_CHARCOAL[1]!;
      px.set(x, y, hex, 255, 0.16 + (1 - d) * 0.1);
      if (d > 0.6 && d <= 0.88) px.setEmissive(x, y, B.coreDark, 70);
    }
  }
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    px.line(MID + Math.cos(a) * 6.5, cy + Math.sin(a) * 5.8, MID + Math.cos(a) * 11, cy + Math.sin(a) * 9.6, C6_CHARCOAL[2]!, 255, 1, 0.3);
  }
  px.dome(MID, cy, 5, 4.5, C6_CHARCOAL, 0.7, 16);
}

/** Fuselage half-width table (y, halfWidth) from tail tip (-Y) to the pointed nose (+Y). */
const FUSE_HALF: readonly Pt2[] = [
  [3, 9],
  [30, 15],
  [60, 24],
  [90, 36],
  [112, 42],
  [140, 44],
  [256, 44],
  [276, 38],
  [296, 28],
  [312, 18],
  [322, 9],
  [329, 2],
];

function fuseHalfAt(y: number): number {
  for (let i = 0; i + 1 < FUSE_HALF.length; i++) {
    const [ya, ha] = FUSE_HALF[i]!;
    const [yb, hb] = FUSE_HALF[i + 1]!;
    if (y <= yb) return ha + (hb - ha) * clamp((y - ya) / Math.max(1, yb - ya), 0, 1);
  }
  return 0;
}

/** Wing outline (left half, traced trailing root → tip → leading root). */
const WING_LEFT: readonly Pt2[] = [
  [204, 116],
  [120, 111],
  [30, 104],
  [14, 105],
  [7, 110],
  [4, 120],
  [4, 192],
  [8, 202],
  [30, 212],
  [120, 219],
  [204, 226],
];
const WING_TRAIL: readonly Pt2[] = [
  [14, 105],
  [30, 104],
  [120, 111],
  [204, 116],
];
const WING_LEAD: readonly Pt2[] = [
  [8, 202],
  [30, 212],
  [120, 219],
  [204, 226],
];

function paintHull(includeNormals: boolean): Px2x {
  const hull = new Px2x(HULL_W, HULL_H, includeNormals);
  const darkSeam = C6_CHARCOAL[0]!;
  const hiSeam = C6_WING_OLIVE[4]!;

  // ── 1. Enormous edge-to-edge swept camo wings ────────────────────────────
  shadeRegion(hull, symPoly(WING_LEFT), camoPick(601), { baseHeight: 0.72, specPower: 14, camberX: 0.1, camberY: 0.46 });

  // Spanwise riveted spars, mid seam, flap hinge & leading-edge catch light
  const frontSpar: Pt2[] = [
    [10, 192],
    [120, 204],
    [204, 212],
  ];
  const rearSpar: Pt2[] = [
    [10, 122],
    [120, 128],
    [204, 132],
  ];
  const flapHinge: Pt2[] = WING_TRAIL.map(([x, y]) => [x, y + 11] as const);
  symSeam(hull, frontSpar, darkSeam, hiSeam);
  symSeam(hull, rearSpar, darkSeam, hiSeam);
  symSeam(hull, [[8, 158], [120, 166], [204, 172]], darkSeam, hiSeam);
  symSeam(hull, flapHinge.slice(1), darkSeam, hiSeam);
  symRivets(hull, frontSpar.map(([x, y]) => [x, y + 3] as const), 14, 200, 8);
  symRivets(hull, rearSpar.map(([x, y]) => [x, y + 3] as const), 14, 200, 8);
  for (let i = 0; i + 1 < WING_LEAD.length; i++) {
    const [xa, ya] = WING_LEAD[i]!;
    const [xb, yb] = WING_LEAD[i + 1]!;
    hull.line(xa + 2, ya - 2, xb, yb - 2, C6_WING_OLIVE[4]!, 255, 1, 0.8);
    hull.line(HULL_W - 1 - xa - 2, ya - 2, HULL_W - 1 - xb, yb - 2, C6_WING_OLIVE[4]!, 255, 1, 0.8);
  }
  // Chordwise ribs & aileron / flap divisions
  for (const rx of [24, 70, 96, 138, 176, 196]) {
    const yT = Math.round(polyY(WING_TRAIL, rx)) + 2;
    const yL = Math.round(polyY(WING_LEAD, rx)) - 3;
    hull.panelSeam(rx, yT, rx, yL, darkSeam, hiSeam);
    hull.panelSeam(HULL_W - 1 - rx, yT, HULL_W - 1 - rx, yL, darkSeam, hiSeam);
  }
  // Crisp yellow aviation stencil stripes near the wingtips & dashed root walkways
  for (const sx of [14, 19]) {
    const yT = Math.round(polyY(WING_TRAIL, sx)) + 3;
    const yL = Math.round(polyY(WING_LEAD, sx)) - 4;
    hull.rect(sx, yT, 3, yL - yT, C6_STENCIL_YELLOW, 255, 0.62);
    hull.rect(HULL_W - 3 - sx, yT, 3, yL - yT, C6_STENCIL_YELLOW, 255, 0.62);
  }
  for (let y = 124; y < 216; y += 10) {
    hull.rect(186, y, 2, 6, C6_STENCIL_YELLOW, 255, 0.6);
    hull.rect(HULL_W - 188, y, 2, 6, C6_STENCIL_YELLOW, 255, 0.6);
  }
  // "06" squadron stencils on both wings (unmirrored so they read correctly)
  stencilDigit(hull, 64, 124, 0);
  stencilDigit(hull, 80, 124, 6);
  stencilDigit(hull, HULL_W - 98, 124, 0);
  stencilDigit(hull, HULL_W - 82, 124, 6);
  // Hazard chevrons pointing at the nose beside the wing roots
  for (const side of [0, 1] as const) {
    for (const k of [0, 8]) {
      const cx = side === 0 ? 178 : HULL_W - 1 - 178;
      hull.line(cx - 8, 186 + k, cx, 194 + k, C6_STENCIL_YELLOW, 255, 3, 0.62);
      hull.line(cx + 8, 186 + k, cx, 194 + k, C6_STENCIL_YELLOW, 255, 3, 0.62);
    }
  }
  // Recessed leading-edge wing gun bays with protruding barrels
  for (const side of [0, 1] as const) {
    const bx = side === 0 ? 136 : HULL_W - 136 - 30;
    hull.bevelPlate(bx, 194, 30, 14, STEEL_RAMP, 2, 0.8, 16);
    hull.rect(bx + 3, 197, 24, 8, E.muzzle, 255, 0.18);
    for (const off of [8, 21]) {
      hull.cylinder(bx + off - 1, 202, 3, 22, 'vertical', STEEL_RAMP, 0.84, 22);
    }
  }
  // Painted socket rings for the 4 rotary wing cannons
  for (const [ox, oy] of [
    [-84, 14],
    [84, 14],
    [-48, -16],
    [48, -16],
  ] as const) {
    const [sx, sy] = S(ox, oy);
    hull.dome(sx, sy, 21, 21, C6_CAMO_TAN, 0.7, 12);
    paintSocketWell(hull, sx, sy, 15, C6_CHARCOAL);
  }
  // 4 sculpted heavy armoured engine nacelles
  for (const nx of [44, 116, HULL_W - 1 - 116, HULL_W - 1 - 44]) paintNacelle(hull, nx);
  // Red (port) / green (starboard) wingtip navigation strobes
  hull.rect(4, 146, 6, 12, E.warnRed, 255, 0.9);
  hull.rect(HULL_W - 10, 146, 6, 12, C6_NAV_GREEN, 255, 0.9);
  for (let y = 148; y < 156; y++) {
    hull.setEmissive(6, y, E.warnRed, 220);
    hull.setEmissive(7, y, E.warnRed, 220);
    hull.setEmissive(HULL_W - 8, y, C6_NAV_GREEN, 220);
    hull.setEmissive(HULL_W - 7, y, C6_NAV_GREEN, 220);
  }

  // ── 2. Broad swept cruciform tailplane ───────────────────────────────────
  const tailLeft: Pt2[] = [
    [214, 16],
    [156, 22],
    [142, 28],
    [140, 40],
    [148, 48],
    [214, 66],
  ];
  shadeRegion(hull, symPoly(tailLeft), camoPick(611), { baseHeight: 0.74, specPower: 14, camberX: 0.16, camberY: 0.5 });
  symSeam(hull, [[146, 33], [214, 29]], darkSeam, hiSeam);
  symSeam(hull, [[178, 26], [178, 56]], darkSeam, hiSeam);
  hull.rect(142, 32, 3, 12, C6_STENCIL_YELLOW, 255, 0.6);
  hull.rect(HULL_W - 145, 32, 3, 12, C6_STENCIL_YELLOW, 255, 0.6);

  // ── 3. Long tapered armoured fuselage: rust tail → dark-olive spine → glazed nose ──
  const fuseLeft: Pt2[] = FUSE_HALF.map(([y, hw]) => [HULL_CX - hw, y] as const);
  const fuse = [...fuseLeft, ...mirrorPoly(fuseLeft).reverse()];
  shadeRegion(
    hull,
    fuse,
    (x, y) => {
      if (y >= 287) return C6_NOSE_GLASS;
      const rustEdge = 96 + (vnoise(x, 0, 10, 621) - 0.5) * 18 + (hash2d(x >> 1, y >> 1, 622) - 0.5) * 6;
      if (y < rustEdge) return C6_RUST_TAIL;
      // Weathered rust streaks running forward from the tail
      if (y < rustEdge + 26 && hash2d(x >> 2, 0, 623) > 0.78 && hash2d(x, y >> 1, 624) > 0.35) return C6_RUST_TAIL;
      return C6_CAMO_DARK;
    },
    { baseHeight: 0.86, specPower: 18, camberX: 0.62, camberY: 0.12 },
  );
  // Vertical rudder fin + tail-gunner glazing
  hull.bevelPlate(244, 10, 8, 66, C6_RUST_TAIL, 2, 0.96, 22);
  hull.line(247, 12, 247, 72, C6_RUST_TAIL[3]!, 255, 1, 0.98);
  hull.panelSeam(244, 30, 251, 30, C6_RUST_TAIL[0]!, C6_RUST_TAIL[3]);
  hull.dome(MID, 6, 4.5, 4, C6_NOSE_GLASS, 0.9, 26);
  // Longitudinal & transverse fuselage panel seams with rivets
  for (const dx of [-26, 25]) hull.panelSeam(HULL_CX + dx, 100, HULL_CX + dx, 258, C6_CAMO_DARK[0]!, C6_CAMO_DARK[4]);
  for (const ty of [60, 100, 146, 218, 258]) {
    const hw = Math.floor(fuseHalfAt(ty)) - 3;
    const dark = ty < 96 ? C6_RUST_TAIL[0]! : C6_CAMO_DARK[0]!;
    const hi = ty < 96 ? C6_RUST_TAIL[3] : C6_CAMO_DARK[4];
    hull.panelSeam(HULL_CX - hw, ty, HULL_CX + hw - 1, ty, dark, hi);
  }
  for (let y = 104; y <= 254; y += 10) {
    for (const dx of [-38, -30, 29, 37]) {
      if (Math.abs(dx) + 3 < fuseHalfAt(y)) hull.rivet(HULL_CX + dx, y, E.rivet, C6_CAMO_DARK[0]!);
    }
  }
  // Deep dark-olive central armoured bomb-bay spine
  hull.bevelPlate(236, 98, 24, 170, C6_CAMO_DARK, 3, 0.82, 14);
  // Twin iconic recessed engine / exhaust rings along the aft spine
  paintEngineRing(hull, 84);
  paintEngineRing(hull, 126);
  // Belly bomb-bay reactor core frame at logical (0, +10) → (248, 186), 52×48 bay
  hull.bevelPlate(216, 156, 64, 60, STEEL_RAMP, 3, 0.88, 20);
  hull.rect(222, 162, 52, 48, B.charDeep, 255, 0.2);
  for (const [rx, ry] of [
    [219, 159],
    [275, 159],
    [219, 211],
    [275, 211],
  ] as const) {
    hull.rivet(rx, ry, E.rivet, E.steelDeep);
  }
  // Split bomb-bay doors with hazard-striped sills
  hull.bevelPlate(230, 218, 18, 44, C6_CAMO_DARK, 2, 0.8, 12);
  hull.bevelPlate(248, 218, 18, 44, C6_CAMO_DARK, 2, 0.8, 12);
  hull.panelSeam(247, 220, 247, 260, B.charDeep);
  hazardBand(hull, 230, 218, 36, 3);
  hazardBand(hull, 230, 259, 36, 3);
  // Stepped pilots' canopy
  hull.bevelPlate(226, 262, 44, 22, C6_CAMO_TAN, 2, 0.9, 18);
  hull.bevelPlate(231, 265, 15, 14, C6_NOSE_GLASS, 2, 0.96, 28);
  hull.bevelPlate(250, 265, 15, 14, C6_NOSE_GLASS, 2, 0.96, 28);
  hull.rect(233, 266, 3, 2, C6_GLASS_GLINT, 255, 0.98);
  hull.rect(252, 266, 3, 2, C6_GLASS_GLINT, 255, 0.98);
  // Multi-pane greenhouse nose glazing mullions
  const frame = C6_CHARCOAL[1]!;
  for (const gy of [287, 296, 304, 311, 317, 322]) {
    const hw = Math.floor(fuseHalfAt(gy));
    hull.line(HULL_CX - hw, gy, HULL_CX + hw - 1, gy, frame, 255, 1, 0.62);
  }
  hull.line(247, 287, 247, 328, frame, 255, 1, 0.62);
  hull.line(248, 287, 248, 328, frame, 255, 1, 0.62);
  hull.line(HULL_CX - 26, 287, 245, 326, frame, 255, 1, 0.62);
  hull.line(HULL_CX + 25, 287, 250, 326, frame, 255, 1, 0.62);
  for (const [gx, gy] of [
    [236, 290],
    [237, 299],
    [256, 290],
    [255, 299],
    [244, 313],
  ] as const) {
    hull.set(gx, gy, C6_GLASS_GLINT, 255, 0.98);
    hull.set(gx + 1, gy, C6_GLASS_GLINT, 255, 0.98);
  }
  // Twin nose gun blisters
  for (const bx of [226, 269]) {
    hull.cylinder(bx - 1, 280, 3, 14, 'vertical', STEEL_RAMP, 0.9, 22);
    hull.dome(bx, 279, 6, 5, STEEL_RAMP, 0.92, 22);
  }

  hull.outline(E.outline, 1, false);
  return hull;
}

/** Mirrored half-wing battle scar, masked to the hull silhouette so no scorch floats in mid-air. */
function bakeMaskedScar(id: string, level: 1 | 2 | 3, hull: Px2x, includeNormals: boolean): BakedSprite2x {
  const scar = bakeGenericScar(id, SCAR_W, SCAR_H, level, C6_CAMO_TAN[3]!, 640 + level, 'L3_AirUnits', includeNormals);
  const [cx, cy] = S(C6_SCAR_OFFSET_X, 0);
  const x0 = cx - SCAR_W / 2;
  const y0 = cy - SCAR_H / 2;
  for (let y = 0; y < SCAR_H; y++) {
    for (let x = 0; x < SCAR_W; x++) {
      if (hull.alphaAt(x0 + x, y0 + y) > 0) continue;
      const o = (y * SCAR_W + x) * 4 + 3;
      scar.rgba[o] = 0;
      if (scar.normalRgba) scar.normalRgba[o] = 0;
      if (scar.emissiveRgba) scar.emissiveRgba[o] = 0;
    }
  }
  return scar;
}

/** Compact broken cruciform wreck: two torn half-wing/fuselage chunks with camo & rust remnants. */
function bakeSplitHulk(includeNormals: boolean): BakedSprite2x {
  const W = 220;
  const H = 112;
  const px = new Px2x(W, H, includeNormals);
  const torn: Pt2[] = [];
  for (let y = 8; y <= 104; y += 8) torn.push([100 + Math.round((hash2d(y, 3, 651) - 0.5) * 10), y]);
  const left: Pt2[] = [[6, 46], [34, 41], [84, 37], [86, 14], [94, 8], ...torn, [92, 106], [85, 96], [84, 72], [34, 70], [6, 66]];
  const right: Pt2[] = mirrorPoly(left, W).map(([x, y]) => [x, Math.min(H - 2, y + 3)] as const);
  const pick = (x: number, y: number): MaterialRamp => {
    const sx = x < W / 2 ? x : W - 1 - x;
    if (sx > 82 && y < 30) return C6_RUST_TAIL;
    const n = vnoise(sx, y, 14, 652);
    if (n > 0.6) return C6_CAMO_DARK;
    if (n < 0.3) return C6_CAMO_TAN;
    return CHAR_RAMP;
  };
  shadeRegion(px, left, pick, { baseHeight: 0.66, specPower: 10, camberX: 0.3, camberY: 0.5 });
  shadeRegion(px, right, pick, { baseHeight: 0.66, specPower: 10, camberX: 0.3, camberY: 0.5 });
  // Torn hot-steel edges & twisted spar stubs
  for (let i = 0; i + 1 < torn.length; i++) {
    const [xa, ya] = torn[i]!;
    const [xb, yb] = torn[i + 1]!;
    px.line(xa - 1, ya, xb - 1, yb, E.steelLight, 255, 1, 0.8);
    px.line(W - xa, ya + 3, W - xb, yb + 3, E.steelLight, 255, 1, 0.8);
  }
  for (const sy of [48, 60]) {
    px.line(84, sy, 108, sy - 6, E.steelDark, 255, 3);
    px.line(84, sy, 108, sy - 6, E.steelLight, 255, 1);
    px.line(W - 85, sy + 3, W - 109, sy + 9, E.steelDark, 255, 3);
    px.line(W - 85, sy + 3, W - 109, sy + 9, E.steelLight, 255, 1);
  }
  // Dead engine nacelle stubs & burnt engine ring
  px.cylinder(26, 36, 14, 38, 'vertical', C6_CHARCOAL, 0.8, 14);
  px.cylinder(W - 40, 39, 14, 38, 'vertical', C6_CHARCOAL, 0.8, 14);
  paintScorch(px, 92, 24, 9, 653, true);
  paintScorch(px, 50, 56, 12, 654, true);
  paintScorch(px, W - 52, 60, 12, 655, true);
  paintScorch(px, W - 94, 84, 10, 656, true);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_c6_hulk_split', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

/** 2-frame twin-nozzle afterburner plume (`100×44`), nozzles 72px apart matching each wing's 2 nacelles. */
function bakeThruster(frame: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(100, 44, includeNormals);
  for (const nx of [14, 86]) {
    const len = frame === 0 ? 34 : 41;
    for (let y = 43; y >= 43 - len; y--) {
      const p = (43 - y) / len;
      const hw = 9 * (1 - p * 0.68) + (frame === 1 && p < 0.2 ? 1 : 0);
      // Shock diamonds shift between frames
      const diamond = Math.max(0, Math.cos((p * 3.2 + frame * 0.5) * Math.PI * 2)) * 0.18;
      for (let x = nx - 11; x <= nx + 11; x++) {
        const dx = Math.abs(x - nx) / Math.max(1, hw);
        if (dx > 1) continue;
        const lum = clamp((1 - Math.pow(dx, 1.5)) * (1 - p * 0.6) + diamond * (1 - dx), 0, 1);
        const a = Math.round(lum * 235);
        if (a < 18) continue;
        const hex = lum > 0.78 ? FX.flashCream : lum > 0.5 ? FX.fireYellow : lum > 0.28 ? FX.fireOrange : FX.fireRed;
        px.set(x, y, hex, a, 0.5);
      }
    }
  }
  return px.finalize(`boss_c6_thruster_${frame}`, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

/** Outer leading-edge rotary cannon blister: camo dome with a 3-barrel gatling cluster pointing +Y. */
function bakeWingGunFront(includeNormals: boolean): BakedSprite2x {
  const g = new Px2x(34, 34, includeNormals);
  g.dome(16.5, 15, 14, 13, C6_WING_OLIVE, 0.82, 14);
  for (const bx of [11, 15, 19]) g.cylinder(bx, 17, 4, 17, 'vertical', STEEL_RAMP, 0.86, 22);
  g.cylinder(10, 26, 14, 3, 'horizontal', C6_CHARCOAL, 0.9, 18);
  g.dome(16.5, 13, 9, 8, C6_CAMO_TAN, 0.92, 18);
  g.dome(16.5, 13, 4, 3.5, C6_CHARCOAL, 0.95, 20);
  g.rect(13, 7, 8, 2, C6_NOSE_GLASS[3]!, 255, 0.96);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.5;
    g.rivet(16.5 + Math.cos(a) * 11.5, 15 + Math.sin(a) * 10.5, E.rivet, C6_CHARCOAL[0]!);
  }
  g.outline(E.outline, 1, false);
  return g.finalize('boss_c6_wing_gun_f', 'L3_AirUnits', 0.5, 0.45, 2, includeNormals);
}

/** Inner trailing-edge heavy twin cannon blister: charcoal dome, rust armour cheek, twin long barrels. */
function bakeWingGunRear(includeNormals: boolean): BakedSprite2x {
  const g = new Px2x(34, 34, includeNormals);
  g.dome(16.5, 14, 13, 12, C6_CHARCOAL, 0.82, 14);
  for (const bx of [10, 21]) g.cylinder(bx, 15, 4, 19, 'vertical', STEEL_RAMP, 0.86, 22);
  g.dome(16.5, 13, 9, 8, C6_WING_OLIVE, 0.92, 18);
  g.bevelPlate(11, 7, 12, 6, C6_RUST_TAIL, 1, 0.94, 18);
  g.rect(13, 15, 8, 2, C6_NOSE_GLASS[3]!, 255, 0.96);
  g.outline(E.outline, 1, false);
  return g.finalize('boss_c6_wing_gun_r', 'L3_AirUnits', 0.5, 0.45, 2, includeNormals);
}

export function bakeBossC6SuperBomber(includeNormals: boolean): BakedSprite2x[] {
  const hull = paintHull(includeNormals);
  return [
    hull.finalize('boss_c6_hull', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals),
    bakeSplitHulk(includeNormals),
    bakeThruster(0, includeNormals),
    bakeThruster(1, includeNormals),
    bakeMaskedScar('boss_c6_hull_scar_1', 1, hull, includeNormals),
    bakeMaskedScar('boss_c6_hull_scar_2', 2, hull, includeNormals),
    bakeMaskedScar('boss_c6_hull_scar_3', 3, hull, includeNormals),
    bakeWingGunFront(includeNormals),
    bakeWingGunRear(includeNormals),
    bakeGenericTurretWreck('boss_c6_turret_wreck', 34, 34, 0, C6_CAMO_TAN[3]!, 620, 'L3_AirUnits', includeNormals),
    bakeGenericTurretWreck('boss_c6_turret_wreck_1', 34, 34, 1, C6_CAMO_TAN[3]!, 621, 'L3_AirUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c6',
      w: 52,
      h: 48,
      shutterW: 22,
      shutterH: 40,
      frameRamp: C6_CAMO_DARK,
      shutterRamp: C6_CAMO_TAN,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'turbine',
      layer: 'L3_AirUnits',
      seed: 630,
      includeNormals,
    }),
  ];
}
