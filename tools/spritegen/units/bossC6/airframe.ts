// Classic Stage 6 boss `boss_c6_super_bomber`, v0.8 b6 rebuild: a gigantic multi-engine super bomber seen from far
// above, nose down-screen toward the player. One dominant mass (the wing), a thick glazed fuselage, six big engine
// nacelles with red cowl rings, bold white/red identification bands and polished leading edges.
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/classic/bosses/c6SuperBomber.ts):
//   core (0,10) r16 · outer leading-edge cannons (±84,14) r12 · inner trailing-edge cannons (±48,-16) r12.
// Every component is authored in SCREEN coordinates and lifted by its own roof height (`lifted`), so the roofs under the
// part sprites land exactly on the sim sockets.
//
// Variant A (chosen): straight tapered wing, six radial engines with tractor props, conventional tail.
// Variant B (study only): swept flying wing with six buried jets and no tail.

import { lathe, prism, quad, type Mesh, type P2, type V3 } from '../../mesh.ts';
import { RAMPS, type Decal, type Frame, type RenderSpec } from '../../render.ts';
import {
  DK, DK_LT, GL, GL_LT, IV, NV, NV_DK, NV_LT, O, RD, RD_MD, ST, ST_MD,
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
/** Engine nacelle centre-lines (screen x, one side; mirrored). */
export const NACELLE_X = [30, 66, 101] as const;
/** Fuselage roof height (model px) and the render-only dorsal turret rings / bomb bay (screen px). */
export const FUSE_TOP = 25;
export const DORSAL = [[0, 38], [0, -58]] as const;
export const BAY = { x: 0, y: -31, halfW: 6, halfH: 15 } as const;

interface Planform { readonly span: number; readonly le: readonly P2[]; readonly te: readonly P2[]; readonly t: readonly P2[] }

const PLANFORM: Record<Variant, Planform> = {
  A: {
    span: 131,
    le: [[0, 40], [20, 37], [60, 25], [100, 12], [122, 5], [128, 2], [131, -3]],
    te: [[0, -36], [20, -35], [60, -29], [100, -21], [122, -16], [128, -13], [131, -8]],
    t: [[0, 7.5], [60, 5.5], [110, 3.2], [131, 1.6]],
  },
  B: {
    span: 131,
    le: [[0, 58], [20, 47], [60, 26], [100, 6], [126, -8], [131, -12]],
    te: [[0, -44], [20, -34], [44, -30], [70, -34], [100, -30], [126, -22], [131, -17]],
    t: [[0, 11], [40, 8], [100, 4], [131, 1.8]],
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

/** Wing material by spanwise position and chord fraction (identification bands, polished leading edge, flaps). */
export type WingPaint = (ax: number, u: number) => Mat;

/**
 * Wing surface between |x| = x0 and x1 (both halves when `mirror`), as a grid of facets so material regions follow the
 * planform. Roof profile `HP`, flat underside at `WING_Z`.
 */
export function wingMesh(v: Variant, x0: number, x1: number, paint: WingPaint, mirror = true, zb = WING_Z): Mesh {
  const pf = PLANFORM[v];
  const xs: number[] = [];
  const marks = new Set<number>([x0, x1]);
  for (const p of [...pf.le, ...pf.te, ...pf.t]) if (p[0] > x0 && p[0] < x1) marks.add(p[0]);
  for (const b of [36, 46, 52, 100, 111, 119, 123]) if (b > x0 && b < x1) marks.add(b);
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
  const half: Mesh = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const xa = xs[i]!, xb = xs[i + 1]!;
    for (let k = 0; k + 1 < U.length; k++) {
      const m = paint((xa + xb) / 2, (U[k]! + U[k + 1]!) / 2);
      half.push(...quad(pt(xa, k), pt(xb, k), pt(xb, k + 1), pt(xa, k + 1), m));
    }
    half.push(...quad([xa, leAt(v, xa), zb], [xb, leAt(v, xb), zb], [xb, teAt(v, xb), zb], [xa, teAt(v, xa), zb], NV_DK));
  }
  // tip wall
  if (x1 >= pf.span - 0.01) for (let k = 0; k + 1 < U.length; k++) {
    const a = pt(x1, k), b = pt(x1, k + 1);
    half.push(...quad(a, b, [b[0], b[1], zb], [a[0], a[1], zb], NV_DK));
  }
  const out: Mesh = [...half];
  if (mirror) for (const t of half) out.push({ p: [[-t.p[0][0], t.p[0][1], t.p[0][2]], [-t.p[1][0], t.p[1][1], t.p[1][2]], [-t.p[2][0], t.p[2][1], t.p[2][2]]], mat: t.mat, bias: t.bias });
  return lifted(out, zb + tAt(v, (x0 + x1) / 2));
}

/** Standard paint: polished leading edge, navy panels, darker control surfaces, white band and red tips (variant A). */
const NV_W = { mat: 'navy_hull', bias: -1 } as const;
const NV_DK2 = { mat: 'navy_hull', bias: -2 } as const;
export const paintA: WingPaint = (ax, u) => {
  if (ax > 123) return RD;
  if (ax > 111 && ax < 119) return IV;
  if (u < 0.07) return ST;
  if (u > 0.77 && ax > 36 && ax < 111) return NV_DK2;
  // the aft half of each panel catches the sun (one step lighter): a big lit plane behind the spar line
  return u > 0.38 && u < 0.77 ? NV : NV_W;
};
const paintB: WingPaint = (ax, u) => {
  if (ax > 122) return RD;
  if (ax > 108 && ax < 116) return IV;
  if (u < 0.07) return ST;
  if (u > 0.8 && ax > 30) return NV_DK;
  return NV;
};

/** Fuselage roof profile [screen y, radius] (nose +y). */
const FUSE_A: P2[] = [[-90, 2.5], [-84, 6], [-70, 9.5], [-46, 13.5], [-16, 15], [24, 15], [48, 14.2], [62, 12.2], [74, 9], [82, 5.2], [87, 1.5]];
const FUSE_CZ = 13;
const FUSE_RZ = 0.8;

function nacelle(v: Variant, x: number, top: number): Mesh {
  const m: Mesh = [];
  const le = leAt(v, x), te = teAt(v, x);
  const r = x < 40 ? 7 : x < 80 ? 6.6 : 5.8;
  const cz = top - r * 0.86;
  const nose = le + (x < 40 ? 11 : x < 80 ? 10 : 9);
  const tail = te + 4;
  if (v === 'A') {
    m.push(...lathe([[tail, 1.5], [tail + 6, r * 0.75], [te + 16, r * 0.95], [le, r], [nose - 4, r]], 16, { ...NV_W, cx: x, cz, rz: 0.86 }));
    m.push(...lathe([[nose - 5, r + 0.4], [nose - 1, r + 0.3], [nose, r - 0.6]], 16, { ...RD, cx: x, cz, rz: 0.86 })); // red cowl ring
    m.push(...lathe([[nose - 0.5, r - 1.4], [nose + 1.5, r - 2.4], [nose + 3.2, 2.4], [nose + 4.6, 0.6]], 12, { ...ST, cx: x, cz, rz: 0.86 })); // spinner
  } else {
    // buried jet: low fairing bulge, dark intake mouth at the leading edge, hot nozzle at the trailing edge
    m.push(...lathe([[te - 3, 3], [te + 6, r * 0.9], [le - 6, r], [le + 3, r * 0.92]], 16, { ...NV_LT, cx: x, cz: cz - 2, rz: 0.6 }));
    m.push(...lathe([[le + 2, r * 0.95], [le + 4, r * 0.7]], 12, { ...DK, cx: x, cz: cz - 2, rz: 0.6 }));
    m.push(...lathe([[te - 4, 3.2], [te - 2, 3.4]], 12, { ...RD_MD, cx: x, cz: cz - 2, rz: 0.6 }));
  }
  return lifted(m, top);
}

/** Raised ring (turret barbette / core collar) on a surface at height z: lit rim, dark well. */
function ring(cx: number, cy: number, r: number, z: number, rim: Mat = NV_LT): Mesh {
  const ng = (rr: number, n: number): P2[] => Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2 + 0.1) * rr, cy + Math.sin((i / n) * Math.PI * 2 + 0.1) * rr] as P2);
  return lifted([
    ...prism(ng(r, 24), z - 3, z + 1.6, { ...rim, topScale: 0.94 }),
    ...prism(ng(r - 2.6, 20), z + 1.6, z + 1.8, DK),
  ], z + 1.8);
}

export function airframeMesh(v: Variant = 'A'): Mesh {
  const m: Mesh = [];
  const span = PLANFORM[v].span;
  // ── The wing: the one dominant mass. Inner, mid and outer panels share one roof profile.
  m.push(...wingMesh(v, 0, span, v === 'A' ? paintA : paintB));

  // ── Fuselage: thick, pale-bellied tube with a glazed nose (variant A) or a short central pod (variant B)
  if (v === 'A') {
    const fuse = lathe(FUSE_A, 24, { ...NV_W, cz: FUSE_CZ, rz: FUSE_RZ });
    m.push(...lifted(fuse, FUSE_TOP));
    // red / white fuselage identification band ahead of the tail
    m.push(...lifted(lathe([[-72, 9.6], [-66, 11.2]], 24, { ...IV, cz: FUSE_CZ, rz: FUSE_RZ }), FUSE_TOP));
    m.push(...lifted(lathe([[-66, 11.25], [-62, 12]], 24, { ...RD, cz: FUSE_CZ, rz: FUSE_RZ }), FUSE_TOP));
    // glazed nose and stepped cockpit canopy
    m.push(...lifted(lathe([[64, 11.9], [72, 9.6], [80, 6.4], [85, 3.4], [88.5, 0.8]], 20, { ...GL, cz: FUSE_CZ + 0.4, rz: FUSE_RZ }), FUSE_TOP));
    m.push(...lifted(lathe([[46, 3], [50, 6.5], [58, 7.2], [63, 5.6], [65, 2]], 14, { ...GL_LT, cz: FUSE_TOP - 4.6, rz: 0.75 }), FUSE_TOP + 1));
    // tailplane (red tips) and one tall fin
    const tail: Mesh = [];
    const tp = (x: number): [number, number] => [-66 - Math.abs(x) * 0.12, -82 + Math.abs(x) * 0.04];
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < 7; i++) {
        const xa = i * 7, xb = (i + 1) * 7;
        const [la, ta] = tp(xa), [lb, tb] = tp(xb);
        const mat = xb > 43 ? RD : NV;
        const mid = (y0: number, y1: number) => y0 + (y1 - y0) * 0.35;
        const A: V3 = [side * xa, la, 13], B: V3 = [side * xb, lb, 13];
        const Ar: V3 = [side * xa, mid(la, ta), 13 + 3 - xa * 0.03], Br: V3 = [side * xb, mid(lb, tb), 13 + 3 - xb * 0.03];
        const At: V3 = [side * xa, ta, 13.4], Bt: V3 = [side * xb, tb, 13.4];
        tail.push(...quad(A, B, Br, Ar, mat), ...quad(Ar, Br, Bt, At, mat));
      }
    }
    m.push(...lifted(tail, 16));
    m.push(...lifted(prism([[-1.8, -60], [1.8, -60], [1.6, -88], [-1.6, -88]], 18, 36, { ...NV_LT, topScale: [0.6, 0.62], topShift: [0, -4], sideMat: NV }), 36));
    m.push(...lifted(prism([[-1.2, -76], [1.2, -76], [1.1, -86], [-1.1, -86]], 33, 37.5, RD), 37.5));
  } else {
    m.push(...lifted(lathe([[-52, 4], [-40, 11], [-10, 15.5], [30, 15], [52, 11], [62, 6], [66, 1.5]], 24, { ...NV, cz: FUSE_CZ + 2, rz: 0.7 }), FUSE_TOP));
    m.push(...lifted(lathe([[46, 9], [56, 7], [62, 4], [66, 1]], 18, { ...GL, cz: FUSE_CZ + 2.4, rz: 0.72 }), FUSE_TOP));
    m.push(...lifted(lathe([[-52, 4.2], [-44, 9]], 24, { ...RD, cz: FUSE_CZ + 2, rz: 0.7 }), FUSE_TOP));
  }

  // ── Engines: six bold repeated nacelles (props are render-only overlay discs)
  for (const s of [-1, 1] as const) for (const x of NACELLE_X) m.push(...nacelle(v, s * x, WING_Z + tAt(v, x) + 7));

  // ── Part collars: the sim's gun turrets and core sit on these roofs
  const wingTop = (x: number) => WING_Z + tAt(v, x) * 0.9;
  for (const [x, y] of [...SOCKETS.outer, ...SOCKETS.inner]) m.push(...ring(x, y, 11, wingTop(x) + 1.5));
  m.push(...ring(SOCKETS.core[0], SOCKETS.core[1], 17, FUSE_TOP + 0.5, NV_LT));
  if (v === 'A') {
    for (const [x, y] of DORSAL) m.push(...ring(x, y, 7, FUSE_TOP + 0.5, NV_LT));
    // closed bomb-bay doors: two long leaves with a dark seam (the overlay opens them in phase 2)
    const { x, y, halfW, halfH } = BAY;
    m.push(...lifted([
      ...prism([[x - halfW, y - halfH], [x - 0.5, y - halfH], [x - 0.5, y + halfH], [x - halfW, y + halfH]], FUSE_TOP - 2, FUSE_TOP + 0.6, { ...NV, topScale: [0.86, 0.97] }),
      ...prism([[x + 0.5, y - halfH], [x + halfW, y - halfH], [x + halfW, y + halfH], [x + 0.5, y + halfH]], FUSE_TOP - 2, FUSE_TOP + 0.6, { ...NV, topScale: [0.86, 0.97] }),
    ], FUSE_TOP + 0.6));
  }
  return m;
}

/** Decals: nose glazing frames, cockpit frame, exhaust ports, wingtip lamp lenses. Restrained. */
export function airframeDecals(v: Variant = 'A'): Decal[] {
  const d: Decal[] = [];
  if (v !== 'A') return d;
  // nose glazing frames (dark ribs, fore-aft and two hoops)
  for (const y of [70, 78]) {
    const r = y === 70 ? 9 : 6;
    for (let x = -r; x <= r; x++) d.push({ at: at(x, y, FUSE_TOP), on: 'glass', px: [[0, 0, 'navy_hull', 1]] });
  }
  for (let y = 64; y <= 86; y++) d.push({ at: at(0, y, FUSE_TOP), on: 'glass', px: [[0, 0, 'navy_hull', 1]] });
  // exhaust ports behind each cowl ring (dark slots with an amber glint)
  for (const s of [-1, 1] as const) for (const x of NACELLE_X) {
    const y = leAt(v, x) + 2;
    d.push({ at: at(s * x - 3, y, 26), px: [[0, 0, 'dark_metal', 0], [6, 0, 'dark_metal', 0], [0, 1, 'dark_metal', 1], [6, 1, 'dark_metal', 1]] });
  }
  return d;
}

/** Panel-break bevels painted after the render: [x0, y0, x1, y1] screen lines (one side; mirrored). */
const BREAKS: readonly (readonly [number, number, number, number])[] = [
  // the flap/aileron hinge line
  [36, -21, 122, -10],
  // chordwise panel breaks outboard of each nacelle and at the band
  [44, 26, 44, -26],
  [86, 22, 88, -20],
];

/** Groove + lit lip: dark line on the break, one tone brighter on the side facing the light (south/east of it). */
export function paintBevels(f: Frame, ax: number, ay: number, v: Variant = 'A'): void {
  if (v !== 'A') return;
  for (const [x0, y0, x1, y1] of BREAKS) for (const s of [-1, 1] as const) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    const horiz = Math.abs(x1 - x0) > Math.abs(y1 - y0);
    for (let i = 0; i <= n; i++) {
      const x = Math.round(ax + s * (x0 + ((x1 - x0) * i) / n)), y = Math.round(ay + y0 + ((y1 - y0) * i) / n);
      const c = rampAt(f, x, y);
      if (!c || c[0] !== 'navy_hull') continue;
      const lx = horiz ? x : x + 1, ly = horiz ? y + 1 : y;
      const l = rampAt(f, lx, ly);
      setPx(f, x, y, 'navy_hull', 0);
      if (l && l[0] === 'navy_hull') setPx(f, lx, ly, 'navy_hull', 4);
    }
  }
  // the polished leading edge gets a 1 px bright glint line along its very front where it is lit
  for (let x = -ax; x < f.w - ax; x++) {
    const ac = Math.abs(x);
    if (ac < 18 || ac > 122) continue;
    for (let y = f.h - 1; y >= 0; y--) {
      const c = rampAt(f, ax + x, y);
      if (c && c[0] === 'naval_steel') {
        // first steel pixel from the south = the very leading edge; brighten the pixel just above it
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
