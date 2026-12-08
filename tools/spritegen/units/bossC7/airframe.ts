// Classic Stage 7 boss `boss_c7_bomber_trio` (v0.8 b7, Track L): the heavy-bomber airframe shared by the lead ship
// and its two wingmen. Model space = logical px of the LEAD ship: x right, y down (+y = glazed nose, toward the
// player), z up. Wingmen use the same mesh scaled by `WING_SCALE`. Ramps from assets/palettes/units.json.
//
// Design A (chosen): a four-engine heavy bomber with a long straight wing, wing-root glove turrets on the lead, a
// stepped glazed nose, a dorsal turret ring, a tail gunner and an H-tail whose whole tailplane carries the ship's
// identification colour (lead white, port wingman orange, starboard wingman yellow), repeated on the cowl rings,
// nose band and wing-tip bands. Design B (study only): a twin-boom, twin-engine airframe in dark green.

import { box, lathe, ngon, prism, rotY, mapMesh, wing, type Mesh, type P2, type WingStation } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';

export type Ship = 'lead' | 'wl' | 'wr';
export const SHIPS: readonly Ship[] = ['lead', 'wl', 'wr'];
/** Wingmen are 0.76 of the lead. */
export const WING_SCALE = 0.76;
export const shipScale = (s: Ship): number => (s === 'lead' ? 1 : WING_SCALE);
/** Identification colour (band ramp) per ship. */
export const BAND: Readonly<Record<Ship, string>> = { lead: 'livery_ivory', wl: 'livery_orange', wr: 'marking_yellow' };
/** Roll axis height (the dorsal spine): the core bay on the spine stays put when the ship banks. */
export const ROLL_Z = 11;
/** Bank roll per ship (rad): the lead is heavier and banks less. */
export const BANK_ROLL: Readonly<Record<Ship, number>> = { lead: (12 * Math.PI) / 180, wl: (16 * Math.PI) / 180, wr: (16 * Math.PI) / 180 };

/** Engines [x, frontY, rearY, radius] (right side; mirrored), lead units. */
export const ENGINES: readonly (readonly [number, number, number, number])[] = [
  [36, 46, 9, 4.8],
  [51, 41, 13.5, 4.1],
];
/** Engine nacelle axis height. */
const ENG_Z = 4.4;
/** Render-only turret sockets (lead units, from the ship origin). */
export const DORSAL_TURRET: Readonly<Record<Ship, readonly [number, number]>> = { lead: [0, -22], wl: [0, 0], wr: [0, 0] };
export const TAIL_TURRET = [0, -53] as const;
/** Sim sockets on the lead (logical px): glove ball-turrets and the dorsal bomb-bay core. */
export const LEAD_SOCKETS = { turrets: [[-24, 34], [24, 34]] as const, core: [0, 6] as const };
/** Wing-tip lamp positions (lead units, right tip; mirrored for the left). */
export const TIP = [60, 20] as const;

const M = (mat: string, bias = 0) => ({ mat, bias });
const MR = M('c7_maroon'), MR_LT = M('c7_maroon', 1), MR_DK = M('c7_maroon', -1);
const GM = M('crane_gunmetal'), GM_LT = M('crane_gunmetal', 1), GM_DK = M('crane_gunmetal', -1);
const GL = M('glass', 1);
const DK = M('dark_metal');
const OD = M('gantry_olive'), OD_LT = M('gantry_olive', 1);

/** Right-half wing planform (lead units; +y = leading edge). */
const WING_HALF: readonly WingStation[] = [
  { x: 0, le: 40, te: 7, t: 4.2 },
  { x: 10, le: 39, te: 8, t: 3.9 },
  { x: 30, le: 34.5, te: 11, t: 3.1 },
  { x: 50, le: 29, te: 14.5, t: 2.1 },
  { x: 57, le: 26.5, te: 16, t: 1.5 },
  { x: 60.6, le: 24, te: 17.2, t: 0.9 },
  { x: 61.6, le: 22, te: 18.6, t: 0.4 },
];
const WING_Z = 2;
const DIHEDRAL = 2;

function stationAt(st: readonly WingStation[], x: number): WingStation {
  for (let i = 0; i + 1 < st.length; i++) {
    const a = st[i]!, b = st[i + 1]!;
    if (x >= a.x && x <= b.x) {
      const t = (x - a.x) / (b.x - a.x);
      return { x, le: a.le + (b.le - a.le) * t, te: a.te + (b.te - a.te) * t, t: a.t + (b.t - a.t) * t };
    }
  }
  return st[st.length - 1]!;
}
const slice = (st: readonly WingStation[], x0: number, x1: number): WingStation[] =>
  [stationAt(st, x0), ...st.filter((s) => s.x > x0 && s.x < x1), stationAt(st, x1)];

/** Wing top height at (x) along the ridge (for placing things on the wing). */
export const wingTopZ = (x: number): number => WING_Z + Math.abs(x) * Math.tan((DIHEDRAL * Math.PI) / 180) + stationAt(WING_HALF, Math.abs(x)).t;

export interface AirframeOpts {
  /** Drop the outboard left wing (from x < -cut) — the broken wreck. */
  readonly brokenLeft?: number;
  /** Keep only the outboard left wing piece (x < -cut) — the snapped-off wing. */
  readonly onlyLeftPiece?: number;
  /** Drop both outer wings outboard of |x| > cut (the lead's final break-up). */
  readonly brokenBoth?: number;
}

function wingPanels(ship: Ship, o: AirframeOpts): Mesh {
  const out: Mesh = [];
  const band = M(BAND[ship]);
  const bands: [number, number, { mat: string; bias: number }][] = [
    [0, 55, MR_LT],
    [55, 58.4, band],
    [58.4, 61.6, MR_LT],
  ];
  for (const side of [-1, 1] as const) {
    for (const [x0, x1, mat] of bands) {
      let a = x0, b = x1;
      if (o.brokenBoth !== undefined) b = Math.min(b, o.brokenBoth);
      if (side < 0 && o.brokenLeft !== undefined) b = Math.min(b, o.brokenLeft);
      if (o.onlyLeftPiece !== undefined) { if (side > 0) continue; a = Math.max(a, o.onlyLeftPiece); }
      if (b - a < 0.3) continue;
      const half = slice(WING_HALF, a, b);
      const st = side > 0 ? half : half.map((s) => ({ ...s, x: -s.x })).reverse();
      out.push(...wing(st, WING_Z, { ...mat, dihedral: DIHEDRAL, ridge: 0.38 }));
    }
    // flaps: a darker lowered strip along the inner trailing edge
    if (o.onlyLeftPiece === undefined) {
      const s = (x: number) => side * x;
      const flap: P2[] = [[s(11), 10.4], [s(31), 12.6], [s(31), 15.2], [s(11), 13.2]];
      out.push(...prism(side > 0 ? flap : [...flap].reverse(), 1.6, WING_Z + 2.2, MR_DK));
    }
  }
  return out;
}

function nacelle(x: number, front: number, rear: number, r: number, band: string): Mesh {
  const m: Mesh = [];
  m.push(...lathe([[rear, r * 0.4], [rear + 4, r * 0.84], [rear + 12, r], [front - 4, r], [front - 3, r * 0.96]], 12, { ...GM, cx: x, cz: ENG_Z, rz: 0.92 }));
  // identification-colour cowl ring and the gunmetal spinner
  m.push(...lathe([[front - 3.2, r * 1.04], [front - 0.4, r * 1.0], [front + 0.4, r * 0.78]], 12, { ...M(band), cx: x, cz: ENG_Z, rz: 0.92 }));
  m.push(...lathe([[front + 0.3, r * 0.5], [front + 2, r * 0.32], [front + 3, 0.3]], 10, { ...GM, cx: x, cz: ENG_Z, rz: 0.92 }));
  // exhaust stubs on top, behind the cowl
  m.push(...box(x - 1.1, front - 10, x + 1.1, front - 6, ENG_Z + r * 0.85, ENG_Z + r * 0.85 + 0.9, DK));
  return m;
}

/** Design A airframe in lead units (unscaled, level). */
export function airframeA(ship: Ship, o: AirframeOpts = {}): Mesh {
  const m: Mesh = [];
  const band = BAND[ship];
  const lead = ship === 'lead';
  const piece = o.onlyLeftPiece !== undefined;
  m.push(...wingPanels(ship, o));
  // engines (skip the ones on missing wing sections)
  for (const side of [-1, 1] as const) {
    for (const [ex, front, rear, r] of ENGINES) {
      const x = side * ex;
      const inPiece = side < 0 && o.onlyLeftPiece !== undefined && ex > o.onlyLeftPiece;
      if (piece ? !inPiece : (o.brokenBoth !== undefined && ex > o.brokenBoth) || (side < 0 && o.brokenLeft !== undefined && ex > o.brokenLeft)) continue;
      m.push(...nacelle(x, front, rear, r, band));
    }
  }
  if (piece) return m;

  // fuselage: a long fat body, nose toward the player
  m.push(...lathe([[-53, 1.4], [-49, 3.2], [-41, 5.2], [-27, 7.3], [-9, 8.7], [12, 9.1], [27, 8.7], [36, 7.6], [44, 5.6], [49, 3.2], [51.5, 1.0]], 16, { ...MR, cz: 3, rz: 0.94 }));
  // identification bands: nose ring and aft ring
  m.push(...lathe([[33, 8.3], [36.5, 7.9]], 16, { ...M(band), cz: 3, rz: 0.96 }));
  m.push(...lathe([[-36, 6.6], [-32, 7.0]], 16, { ...M(band), cz: 3, rz: 0.96 }));
  // glazed bombardier nose and stepped cockpit
  m.push(...lathe([[39, 7.4], [44, 5.8], [48.5, 3.7], [51.8, 1.3]], 14, { ...GL, cz: 3.1, rz: 0.96, halfTop: true }));
  m.push(...prism([[-4.6, 23], [4.6, 23], [4.2, 31.5], [-4.2, 31.5]], 9.5, 12.6, { ...GL, topScale: [0.74, 0.7], topShift: [0, -0.6] }));
  m.push(...box(-4.4, 21.2, 4.4, 23, 10.5, 11.8, MR_LT));
  // dorsal spine fairing under the bomb bay (the core sprite sits on it) and the dorsal turret ring
  if (lead) {
    m.push(...box(-7, -8, 7, 20, 10.8, 12.2, { ...GM_DK, topScale: [0.92, 0.96] }));
  } else {
    m.push(...box(-5.4, 3, 5.4, 16, 10.8, 12.0, { ...MR_DK, topScale: [0.9, 0.94] }));
    m.push(...box(-0.5, 3.5, 0.5, 15.5, 12.0, 12.3, DK));
  }
  const [dx, dy] = DORSAL_TURRET[ship];
  m.push(...prism(ngon(dx, dy, 5.6, 5.6, 14), 10.5, 12.6, { ...GM, topScale: 0.88 }));
  // tail gunner's position: a gunmetal cone under the tail turret sprite
  m.push(...lathe([[-55, 0.8], [-53.4, 2.6], [-51.2, 3.2]], 12, { ...GM, cz: 3.4, rz: 0.92 }));

  // H-tail: the whole tailplane wears the identification colour, twin swept fins with gunmetal caps
  const tailHalf: WingStation[] = [
    { x: 0, le: -38.5, te: -48.5, t: 1.8 },
    { x: 17, le: -39.5, te: -48.5, t: 1.5 },
    { x: 24, le: -40.5, te: -47.6, t: 1.1 },
    { x: 26.4, le: -42.4, te: -46.4, t: 0.6 },
  ];
  m.push(...wing([...tailHalf].reverse().map((s) => ({ ...s, x: -s.x })).concat(tailHalf.slice(1)), 5, { ...M(band), ridge: 0.38 }));
  for (const fx of [-24, 24]) {
    m.push(...prism([[fx - 1.3, -39.5], [fx + 1.3, -39.5], [fx + 1.3, -49], [fx - 1.3, -49]], 5.5, 15.5, { ...MR, topScale: [0.7, 0.62], topShift: [0, -2.4] }));
    m.push(...box(fx - 0.9, -49.4, fx + 0.9, -46.4, 14.6, 16.2, GM_LT));
  }

  // lead only: wing-root glove fairings carrying the ball turrets (sim sockets at (±24, 34))
  if (lead) {
    for (const side of [-1, 1] as const) {
      const g: P2[] = [[13, 29], [31, 29], [31, 34], [28.5, 38.8], [24, 40.6], [17.5, 39.6], [13, 36]];
      const poly = g.map(([x, y]) => [side * x, y] as P2);
      m.push(...prism(side > 0 ? poly : [...poly].reverse(), 1.4, 6.6, { ...MR, topScale: [0.9, 0.86], topShift: [0, -0.4] }));
      m.push(...prism(ngon(side * 24, 34, 5.4, 5.0, 14), 6.2, 6.9, GM_DK));
    }
  }
  return m;
}

/** Design B (study): twin-boom, twin-engine, dark green. Lead units. */
export function airframeB(ship: Ship): Mesh {
  const m: Mesh = [];
  const band = M(BAND[ship]);
  const half: WingStation[] = [
    { x: 0, le: 30, te: 6, t: 3.6 }, { x: 24, le: 30, te: 7, t: 3.2 }, { x: 46, le: 25, te: 10, t: 2 }, { x: 58, le: 20, te: 13, t: 1 }, { x: 60, le: 18, te: 15, t: 0.5 },
  ];
  m.push(...wing(half.map((s) => ({ ...s, x: -s.x })).reverse().concat(half.slice(1)), 2, { ...OD, ridge: 0.38, dihedral: 2 }));
  // central pod
  m.push(...lathe([[-22, 2.5], [-12, 7.5], [10, 9], [30, 8], [42, 5], [48, 1.2]], 16, { ...OD, cz: 3, rz: 0.94 }));
  m.push(...lathe([[32, 7.4], [40, 5.6], [45, 3.6], [48.4, 1.2]], 14, { ...GL, cz: 3.1, rz: 0.96, halfTop: true }));
  m.push(...prism([[-4.4, 18], [4.4, 18], [4, 26], [-4, 26]], 9.5, 12.5, { ...GL, topScale: [0.74, 0.7] }));
  m.push(...lathe([[26, 8.6], [29, 8.4]], 16, { ...band, cz: 3, rz: 0.96 }));
  // booms with the engines at their heads
  for (const bx of [-24, 24]) {
    m.push(...lathe([[-50, 1.6], [-44, 3], [-10, 4], [30, 5.2], [40, 5.2], [43, 4.6]], 12, { ...OD_LT, cx: bx, cz: 4, rz: 0.9 }));
    m.push(...lathe([[42.6, 5.4], [45.4, 5.0], [46, 3.6]], 12, { ...band, cx: bx, cz: 4, rz: 0.9 }));
    m.push(...lathe([[46, 2.4], [48, 1.4], [49, 0.3]], 10, { ...GM_LT, cx: bx, cz: 4, rz: 0.9 }));
    m.push(...prism([[bx - 1.3, -40], [bx + 1.3, -40], [bx + 1.3, -50], [bx - 1.3, -50]], 6, 16, { ...OD, topScale: [0.7, 0.62], topShift: [0, -2.4] }));
  }
  m.push(...wing([{ x: -26, le: -41, te: -49, t: 1.2 }, { x: 0, le: -40, te: -49, t: 1.5 }, { x: 26, le: -41, te: -49, t: 1.2 }], 5, { ...band, ridge: 0.38 }));
  return m;
}

/** Scale a lead-unit mesh to a ship's size. */
export const scaled = (mesh: Mesh, k: number): Mesh => (k === 1 ? mesh : mapMesh(mesh, (p) => [p[0] * k, p[1] * k, p[2] * k], (n) => n));

/** Bank index -1 (left wing down), 0, +1 → rolled mesh. */
export function banked(mesh: Mesh, ship: Ship, bank: -1 | 0 | 1): Mesh {
  return bank === 0 ? mesh : rotY(mesh, bank * BANK_ROLL[ship], ROLL_Z * shipScale(ship));
}

export const LEAD_SPEC: RenderSpec = {
  w: 136, h: 114, ax: 68, ay: 57, persp: 0.006, coverage: 7, edgeStep: 1.4, noCrease: ['glass'], contrast: 'punchy', maxColours: 32, shadowReach: 60,
};
export const WING_SPEC: RenderSpec = {
  w: 110, h: 92, ax: 55, ay: 46, persp: 0.006, coverage: 7, edgeStep: 1.2, noCrease: ['glass'], contrast: 'punchy', maxColours: 32, shadowReach: 50,
};
export const specOf = (s: Ship): RenderSpec => (s === 'lead' ? LEAD_SPEC : WING_SPEC);
