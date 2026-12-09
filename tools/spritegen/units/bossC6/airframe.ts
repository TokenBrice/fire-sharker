// Classic Stage 6 boss `boss_c6_super_bomber`, v0.8 b6 / w5-a3 rebuild: a gigantic six-engine dune-camo super bomber
// seen from far above, nose down-screen toward the player. Dark olive-drab & umber-iron asymmetric splinter camouflage
// reconciles with its "DUNE CAMO SUPER-BOMBER" title while holding strong dark-on-gold contrast over the bright dunes.
// Six radial engines with crimson cowl rings, bold white/crimson desert theater bands, polished steel leading edges,
// and four armored steel wing turrets seated inside deep recessed dark barbettes.
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/classic/bosses/c6SuperBomber.ts):
//   core (0,10) r16 · outer leading-edge cannons (±84,14) r12 · inner trailing-edge cannons (±48,-16) r12.
// Every component is authored in SCREEN coordinates and lifted by its own roof height (`lifted`), so the roofs under the
// part sprites land exactly on the sim sockets.

import { lathe, prism, quad, type Mesh, type P2, type V3 } from '../../mesh.ts';
import { RAMPS, type Decal, type Frame, type RenderSpec } from '../../render.ts';
import {
  DK, DK_LT, FI, FI_DK, FI_LT, GL, GL_LT, IV, OL, OL_DK, OL_LT, O, RD, RD_MD, ST, ST_MD,
  alphaAt, at, hash, lifted, rampAt, setPx, type Mat,
} from './lib.ts';

export type Variant = 'A' | 'B';

/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, 10],
  outer: [[-84, 14], [84, 14]],
  inner: [[-48, -16], [48, -16]],
} as const;

/** Wing levels (model px): underside, root thickness. */
export const WING_Z = 8;
/** Engine nacelle centre-lines (screen x, one side; mirrored) — clear all 4 gun barbettes while staying on-screen at sway extremes. */
export const NACELLE_X = [29, 66, 102] as const;
/** Fuselage roof height (model px) and the render-only dorsal turret rings / bomb bay (screen px). */
export const FUSE_TOP = 25;
export const DORSAL = [[0, 38], [0, -58]] as const;
export const BAY = { x: 0, y: -31, halfW: 6, halfH: 15 } as const;

interface Planform { readonly span: number; readonly le: readonly P2[]; readonly te: readonly P2[]; readonly t: readonly P2[] }

const PLANFORM: Record<Variant, Planform> = {
  A: {
    span: 117,
    le: [[0, 40], [20, 37], [60, 25], [96, 13], [110, 7], [115, 4], [117, -1]],
    te: [[0, -36], [20, -35], [60, -29], [96, -21], [110, -16], [115, -13], [117, -8]],
    t: [[0, 7.5], [60, 5.5], [100, 3.2], [117, 1.6]],
  },
  B: {
    span: 117,
    le: [[0, 58], [20, 47], [60, 26], [95, 8], [112, -5], [117, -9]],
    te: [[0, -44], [20, -34], [44, -30], [70, -34], [95, -29], [112, -20], [117, -15]],
    t: [[0, 11], [40, 8], [95, 4], [117, 1.8]],
  },
};

const interp = (pts: readonly P2[], x: number): number => {
  const ax = Math.abs(x);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!, b = pts[i + 1]!;
    if (ax >= a[0] && ax <= b[0]) return a[1] + ((b[1] - a[1]) * (ax - a[0])) / (b[0] - a[0] || 1);
  }
  return pts[pts.length - 1]![1];
};
export const leAt = (v: Variant, x: number): number => interp(PLANFORM[v].le, x);
export const teAt = (v: Variant, x: number): number => interp(PLANFORM[v].te, x);
export const tAt = (v: Variant, x: number): number => interp(PLANFORM[v].t, x);
export const spanOf = (v: Variant): number => PLANFORM[v].span;

/** Chordwise stations (0 = leading edge, 1 = trailing edge) and the airfoil roof profile at each. */
const U = [0, 0.04, 0.1, 0.22, 0.38, 0.6, 0.76, 0.78, 0.9, 1];
const HP = [0, 0.5, 0.78, 0.97, 1, 0.82, 0.6, 0.5, 0.32, 0.12];

/** Wing material by signed spanwise position `x` and chord fraction `u` (asymmetric dune splinter camo + theater bands). */
export type WingPaint = (x: number, u: number) => Mat;

/**
 * Wing surface between |x| = x0 and x1 (both halves when `mirror`), with asymmetric splinter camo driven by signed x.
 */
export function wingMesh(v: Variant, x0: number, x1: number, paint: WingPaint, mirror = true, zb = WING_Z): Mesh {
  const pf = PLANFORM[v];
  const xs: number[] = [];
  const marks = new Set<number>([x0, x1]);
  for (const p of [...pf.le, ...pf.te, ...pf.t]) if (p[0] > x0 && p[0] < x1) marks.add(p[0]);
  for (const b of [22, 36, 46, 54, 70, 84, 96, 108, 111, 115]) if (b > x0 && b < x1) marks.add(b);
  const sorted = [...marks].sort((a, b) => a - b);
  for (let i = 0; i + 1 < sorted.length; i++) {
    const a = sorted[i]!, b = sorted[i + 1]!;
    const n = Math.max(1, Math.ceil((b - a) / 6));
    for (let k = 0; k < n; k++) xs.push(a + ((b - a) * k) / n);
  }
  xs.push(x1);
  const pt = (x: number, ui: number): V3 => {
    const le = leAt(v, x), te = teAt(v, x);
    return [x, le + (te - le) * U[ui]!, zb + tAt(v, x) * HP[ui]!];
  };
  const out: Mesh = [];
  const sides: readonly (1 | -1)[] = mirror ? [1, -1] : [1];
  for (const s of sides) {
    for (let i = 0; i + 1 < xs.length; i++) {
      const xa = s * xs[i]!, xb = s * xs[i + 1]!;
      const xm = (xa + xb) / 2;
      for (let k = 0; k + 1 < U.length; k++) {
        const m = paint(xm, (U[k]! + U[k + 1]!) / 2);
        const q = s > 0
          ? quad(pt(xa, k), pt(xb, k), pt(xb, k + 1), pt(xa, k + 1), m)
          : quad(pt(xb, k), pt(xa, k), pt(xa, k + 1), pt(xb, k + 1), m);
        out.push(...q);
      }
      out.push(...quad([xa, leAt(v, xa), zb], [xb, leAt(v, xb), zb], [xb, teAt(v, xb), zb], [xa, teAt(v, xa), zb], OL_DK));
    }
    if (x1 >= pf.span - 0.01) {
      const xt = s * x1;
      for (let k = 0; k + 1 < U.length; k++) {
        const a = pt(xt, k), b = pt(xt, k + 1);
        out.push(...quad(a, b, [b[0], b[1], zb], [a[0], a[1], zb], OL_DK));
      }
    }
  }
  return lifted(out, zb + tAt(v, (x0 + x1) / 2));
}

/** Asymmetric dark desert-raider splinter camo: deep olive-drab + charred umber-iron geometric splinter bands,
 *  polished steel leading edges, darker control flaps, crisp white desert theater bands and crimson tips. */
const OL_W = { mat: 'gantry_olive', bias: -1 } as const;
const OL_DK2 = { mat: 'gantry_olive', bias: -2 } as const;
const FI_W = { mat: 'foundry_iron', bias: 0 } as const;
export const paintA: WingPaint = (x, u) => {
  const ax = Math.abs(x);
  if (ax > 111) return RD;
  if (ax > 108 && ax <= 111) return IV;
  if (u < 0.08) return ST;
  if (u > 0.77 && ax > 36 && ax < 108) return OL_DK2;
  // Bold asymmetric diagonal dune-raider splinter camo (dark olive-drab + warm dark umber-iron polygons)
  const diag = x + u * 64;
  const splinter =
    (diag > -106 && diag < -64) ||
    (diag > -24 && diag < 20) ||
    (diag > 64 && diag < 104);
  if (splinter) return u > 0.36 && u < 0.77 ? FI_LT : FI_W;
  return u > 0.36 && u < 0.77 ? OL : OL_W;
};
const paintB: WingPaint = (x, u) => {
  const ax = Math.abs(x);
  if (ax > 122) return RD;
  if (ax > 108 && ax < 116) return IV;
  if (u < 0.07) return ST;
  if (u > 0.8 && ax > 30) return OL_DK;
  return OL;
};

/** Fuselage roof profile [screen y, radius] (nose +y). */
const FUSE_A: P2[] = [[-90, 2.5], [-84, 6], [-70, 9.5], [-46, 13.5], [-16, 15], [24, 15], [48, 14.2], [62, 12.2], [74, 9], [82, 5.2], [87, 1.5]];
const FUSE_CZ = 13;
const FUSE_RZ = 0.8;

function nacelle(v: Variant, x: number, top: number): Mesh {
  const m: Mesh = [];
  const ax = Math.abs(x);
  const le = leAt(v, x), te = teAt(v, x);
  const r = ax < 40 ? 6.4 : ax < 80 ? 5.8 : 4.6;
  const cz = top - r * 0.86;
  const nose = le + (ax < 40 ? 11 : ax < 80 ? 10 : 9);
  const tail = te + 4;
  if (v === 'A') {
    // Armored dark-gunmetal nacelles with stepped supercharger intake hood, steel collector ring & crimson cowl
    m.push(...lathe([[tail, 1.5], [tail + 6, r * 0.75], [te + 16, r * 0.95], [le, r], [nose - 7, r]], 16, { ...DK_LT, cx: x, cz, rz: 0.86 }));
    // Compact armored forward supercharger scoop so cooling louvers stay crisp along the aft nacelle
    const sw = r * 0.42;
    m.push(...prism(
      [[x - sw, nose - 21], [x + sw, nose - 21], [x + sw * 1.05, nose - 9], [x - sw * 1.05, nose - 9]],
      top - 0.8, top + 1.5, { ...DK_LT, sideMat: FI_DK, topScale: [0.76, 0.9] },
    ));
    m.push(...lathe([[nose - 7.2, r + 0.2], [nose - 4.8, r + 0.3]], 16, { ...ST_MD, cx: x, cz, rz: 0.86 })); // steel exhaust collector ring
    m.push(...lathe([[nose - 5, r + 0.45], [nose - 1, r + 0.3], [nose, r - 0.6]], 16, { ...RD, cx: x, cz, rz: 0.86 })); // crimson cowl ring
    m.push(...lathe([[nose - 0.5, r - 1.4], [nose + 1.5, r - 2.4], [nose + 3.2, 2.4], [nose + 4.6, 0.6]], 12, { ...ST, cx: x, cz, rz: 0.86 })); // steel spinner
  } else {
    m.push(...lathe([[te - 3, 3], [te + 6, r * 0.9], [le - 6, r], [le + 3, r * 0.92]], 16, { ...OL_LT, cx: x, cz: cz - 2, rz: 0.6 }));
    m.push(...lathe([[le + 2, r * 0.95], [le + 4, r * 0.7]], 12, { ...DK, cx: x, cz: cz - 2, rz: 0.6 }));
    m.push(...lathe([[te - 4, 3.2], [te - 2, 3.4]], 12, { ...RD_MD, cx: x, cz: cz - 2, rz: 0.6 }));
  }
  return lifted(m, top);
}

/** Deep recessed armored barbette on the wing: dark gunmetal chamfered coaming stepping DOWN into a deep shadow well. */
function barbette(cx: number, cy: number, r: number, z: number): Mesh {
  const ng = (rr: number, n: number): P2[] => Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2 + 0.1) * rr, cy + Math.sin((i / n) * Math.PI * 2 + 0.1) * rr] as P2);
  return lifted([
    ...prism(ng(r, 24), z - 3, z + 1.8, { ...DK_LT, topScale: 0.93 }),
    ...prism(ng(r - 2.2, 20), z + 1.5, z + 2.0, FI_DK),
    ...prism(ng(r - 3.0, 20), z + 1.9, z + 2.1, DK),
  ], z + 2.1);
}

/** Raised ring (core collar / dorsal ring) on a surface at height z: beveled rim, dark well. */
function ring(cx: number, cy: number, r: number, z: number, rim: Mat = DK_LT): Mesh {
  const ng = (rr: number, n: number): P2[] => Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2 + 0.1) * rr, cy + Math.sin((i / n) * Math.PI * 2 + 0.1) * rr] as P2);
  return lifted([
    ...prism(ng(r, 24), z - 3, z + 1.6, { ...rim, topScale: 0.94 }),
    ...prism(ng(r - 2.6, 20), z + 1.6, z + 1.8, DK),
  ], z + 1.8);
}

export function airframeMesh(v: Variant = 'A'): Mesh {
  const m: Mesh = [];
  const span = PLANFORM[v].span;
  // ── The wing: dominant mass with dark olive & umber-iron asymmetric dune splinter camo
  m.push(...wingMesh(v, 0, span, v === 'A' ? paintA : paintB));

  // ── Fuselage: dark desert-olive body with umber-iron splinter camo bands and bold desert-theater stripes
  if (v === 'A') {
    const fuse = lathe(FUSE_A, 24, { ...OL_W, cz: FUSE_CZ, rz: FUSE_RZ });
    m.push(...lifted(fuse, FUSE_TOP));
    // umber-iron splinter camo patches along the forward and mid fuselage
    m.push(...lifted(lathe([[-50, 12.8], [-22, 15.05]], 24, { ...FI, cz: FUSE_CZ, rz: FUSE_RZ }), FUSE_TOP));
    m.push(...lifted(lathe([[22, 15.05], [44, 14.5]], 24, { ...FI, cz: FUSE_CZ, rz: FUSE_RZ }), FUSE_TOP));
    // white / crimson desert theater identification bands ahead of the tail
    m.push(...lifted(lathe([[-72, 9.6], [-66, 11.2]], 24, { ...IV, cz: FUSE_CZ, rz: FUSE_RZ }), FUSE_TOP));
    m.push(...lifted(lathe([[-66, 11.25], [-62, 12]], 24, { ...RD, cz: FUSE_CZ, rz: FUSE_RZ }), FUSE_TOP));
    // glazed nose and stepped cockpit canopy
    m.push(...lifted(lathe([[64, 11.9], [72, 9.6], [80, 6.4], [85, 3.4], [88.5, 0.8]], 20, { ...GL, cz: FUSE_CZ + 0.4, rz: FUSE_RZ }), FUSE_TOP));
    m.push(...lifted(lathe([[46, 3], [50, 6.5], [58, 7.2], [63, 5.6], [65, 2]], 14, { ...GL_LT, cz: FUSE_TOP - 4.6, rz: 0.75 }), FUSE_TOP + 1));
    // tailplane (olive + umber camo with crimson tips) and one tall fin
    const tail: Mesh = [];
    const tp = (x: number): [number, number] => [-66 - Math.abs(x) * 0.12, -82 + Math.abs(x) * 0.04];
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < 7; i++) {
        const xa = i * 7, xb = (i + 1) * 7;
        const [la, ta] = tp(xa), [lb, tb] = tp(xb);
        const mat = xb > 43 ? RD : (side < 0 ? i >= 3 && i <= 5 : i >= 1 && i <= 3) ? FI : OL;
        const mid = (y0: number, y1: number) => y0 + (y1 - y0) * 0.35;
        const A: V3 = [side * xa, la, 13], B: V3 = [side * xb, lb, 13];
        const Ar: V3 = [side * xa, mid(la, ta), 13 + 3 - xa * 0.03], Br: V3 = [side * xb, mid(lb, tb), 13 + 3 - xb * 0.03];
        const At: V3 = [side * xa, ta, 13.4], Bt: V3 = [side * xb, tb, 13.4];
        tail.push(...quad(A, B, Br, Ar, mat), ...quad(Ar, Br, Bt, At, mat));
      }
    }
    m.push(...lifted(tail, 16));
    m.push(...lifted(prism([[-1.8, -60], [1.8, -60], [1.6, -88], [-1.6, -88]], 18, 36, { ...OL_LT, topScale: [0.6, 0.62], topShift: [0, -4], sideMat: OL }), 36));
    m.push(...lifted(prism([[-1.2, -76], [1.2, -76], [1.1, -86], [-1.1, -86]], 33, 37.5, RD), 37.5));
  } else {
    m.push(...lifted(lathe([[-52, 4], [-40, 11], [-10, 15.5], [30, 15], [52, 11], [62, 6], [66, 1.5]], 24, { ...OL, cz: FUSE_CZ + 2, rz: 0.7 }), FUSE_TOP));
    m.push(...lifted(lathe([[46, 9], [56, 7], [62, 4], [66, 1]], 18, { ...GL, cz: FUSE_CZ + 2.4, rz: 0.72 }), FUSE_TOP));
    m.push(...lifted(lathe([[-52, 4.2], [-44, 9]], 24, { ...RD, cz: FUSE_CZ + 2, rz: 0.7 }), FUSE_TOP));
  }

  // ── Engines: six bold repeated nacelles (props are render-only overlay discs)
  for (const s of [-1, 1] as const) for (const x of NACELLE_X) m.push(...nacelle(v, s * x, WING_Z + tAt(v, x) + 7));

  // ── Recessed dark barbettes: the four sim gun turrets sit inside deep armored wells; dark collars for core & dorsals
  const wingTop = (x: number) => WING_Z + tAt(v, x) * 0.9;
  for (const [x, y] of [...SOCKETS.outer, ...SOCKETS.inner]) m.push(...barbette(x, y, 13.5, wingTop(x) + 1.5));
  m.push(...ring(SOCKETS.core[0], SOCKETS.core[1], 17, FUSE_TOP + 0.5, DK_LT));
  if (v === 'A') {
    for (const [x, y] of DORSAL) m.push(...ring(x, y, 7.6, FUSE_TOP + 0.5, DK_LT));
    // closed bomb-bay doors: two long armored leaves with a dark seam
    const { x, y, halfW, halfH } = BAY;
    m.push(...lifted([
      ...prism([[x - halfW, y - halfH], [x - 0.5, y - halfH], [x - 0.5, y + halfH], [x - halfW, y + halfH]], FUSE_TOP - 2, FUSE_TOP + 0.6, { ...OL, topScale: [0.86, 0.97] }),
      ...prism([[x + 0.5, y - halfH], [x + halfW, y - halfH], [x + halfW, y + halfH], [x + 0.5, y + halfH]], FUSE_TOP - 2, FUSE_TOP + 0.6, { ...OL, topScale: [0.86, 0.97] }),
    ], FUSE_TOP + 0.6));
  }
  return m;
}

/** Decals: nose glazing frames, exhaust ports. Restrained. */
export function airframeDecals(v: Variant = 'A'): Decal[] {
  const d: Decal[] = [];
  if (v !== 'A') return d;
  for (const y of [70, 78]) {
    const r = y === 70 ? 9 : 6;
    for (let x = -r; x <= r; x++) d.push({ at: at(x, y, FUSE_TOP), on: 'glass', px: [[0, 0, 'dark_metal', 1]] });
  }
  for (let y = 64; y <= 86; y++) d.push({ at: at(0, y, FUSE_TOP), on: 'glass', px: [[0, 0, 'dark_metal', 1]] });
  // nacelle engine cowling details: cooling louvers & dorsal maintenance strip (breaks up the smooth cylinder tops)
  for (const s of [-1, 1] as const) for (const x of NACELLE_X) {
    const le = leAt(v, x), te = teAt(v, x);
    const y0 = Math.round(le + 2);
    d.push({ at: at(s * x - 3, y0, 26), px: [[0, 0, 'dark_metal', 0], [6, 0, 'dark_metal', 0], [0, 1, 'dark_metal', 1], [6, 1, 'dark_metal', 1]] });
    for (let dy = 6; dy < Math.min(28, le - te - 4); dy += 7) {
      d.push({
        at: at(s * x - 3, Math.round(le - dy), 26),
        on: 'dark_metal',
        px: [[0, 0, 'dark_metal', 1], [1, 0, 'dark_metal', 0], [2, 0, 'dark_metal', 0], [3, 0, 'dark_metal', 0], [4, 0, 'dark_metal', 0], [5, 0, 'dark_metal', 1], [1, 1, 'naval_steel', 2], [2, 1, 'naval_steel', 2]],
      });
    }
  }
  return d;
}

/** Panel-break bevels painted after the render: [x0, y0, x1, y1] screen lines (one side; mirrored). */
const BREAKS: readonly (readonly [number, number, number, number])[] = [
  // main wing spar & flap/aileron hinge line
  [18, 8, 107, -3],
  [36, -21, 107, -10],
  // chordwise panel breaks outboard of each nacelle
  [44, 26, 44, -26],
  [82, 21, 84, -19],
];

/** Groove + lit lip on camo wing plates (cleanly skipping engine nacelles and gun barbettes). */
export function paintBevels(f: Frame, ax: number, ay: number, v: Variant = 'A'): void {
  if (v !== 'A') return;
  const blocked = (sx: number, sy: number): boolean => {
    const asx = Math.abs(sx);
    for (const nx of NACELLE_X) if (Math.abs(asx - nx) < 8) return true;
    for (const [bx, by] of [...SOCKETS.outer, ...SOCKETS.inner]) if (Math.hypot(sx - bx, sy - by) < 15) return true;
    return false;
  };
  for (const [x0, y0, x1, y1] of BREAKS) for (const s of [-1, 1] as const) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    const horiz = Math.abs(x1 - x0) > Math.abs(y1 - y0);
    for (let i = 0; i <= n; i++) {
      const sx = s * (x0 + ((x1 - x0) * i) / n), sy = y0 + ((y1 - y0) * i) / n;
      if (blocked(sx, sy)) continue;
      const x = Math.round(ax + sx), y = Math.round(ay + sy);
      const c = rampAt(f, x, y);
      if (!c || (c[0] !== 'gantry_olive' && c[0] !== 'foundry_iron')) continue;
      const lx = horiz ? x : x + 1, ly = horiz ? y + 1 : y;
      const l = rampAt(f, lx, ly);
      setPx(f, x, y, c[0], 0);
      if (l && (l[0] === 'gantry_olive' || l[0] === 'foundry_iron')) setPx(f, lx, ly, l[0], Math.min(3, l[1] + 2));
    }
  }
  // polished steel leading edge gets a 1 px bright glint line along its very front
  for (let x = -ax; x < f.w - ax; x++) {
    const ac = Math.abs(x);
    if (ac < 18 || ac > 107) continue;
    for (let y = f.h - 1; y >= 0; y--) {
      const c = rampAt(f, ax + x, y);
      if (c && c[0] === 'naval_steel') {
        const up = rampAt(f, ax + x, y - 1);
        if (up && up[0] === 'naval_steel' && hash(x, 3, 1) < 0.92) setPx(f, ax + x, y - 1, 'naval_steel', 4);
        setPx(f, ax + x, y, 'naval_steel', 3);
        break;
      }
    }
  }
  void alphaAt; void RAMPS;
}

export const AIRFRAME_SPEC: RenderSpec = {
  w: 272, h: 196, ax: 136, ay: 100,
  coverage: 7, edgeStep: 1.6, oblique: O, shadowReach: 160, contrast: 'punchy', maxColours: 30,
  noCrease: ['glass', 'livery_ivory', 'livery_red', 'naval_steel'],
};
export const AIRFRAME_SPEC_B: RenderSpec = { ...AIRFRAME_SPEC };

/** Prop disc radius by nacelle (inner, middle, outer) and the disc centre on screen. */
export const PROP_R = [14, 13, 12] as const;
export const PROP_KEYS = ['l', 'm', 's'] as const;
export function propCentre(i: number): readonly [number, number] {
  const x = NACELLE_X[i]!;
  const nose = leAt('A', x) + (x < 40 ? 11 : x < 80 ? 10 : 9);
  return [x, Math.round(nose + 3)];
}

export { ST_MD, DK_LT };
