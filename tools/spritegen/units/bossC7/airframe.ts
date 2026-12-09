// Classic Stage 7 boss `boss_c7_bomber_trio` (v0.8 b7 / w5-a3, Track L): the heavy-bomber airframe shared by the lead
// ship and its two wingmen. Model space = logical px of the LEAD ship: x right, y down (+y = glazed nose, toward the
// player), z up. Wingmen use a compact twin-engine planform scaled by `WING_SCALE` so all three interlock cleanly
// within the sim's (±76..±88, -22..-6) formation without wing-on-wing clipping or severe screen-edge cutoff.
// Ramps from assets/palettes/units.json.
//
// Design A (shipped): riveted silver-steel heavy bomber (`ship_upper_pale` mid-silver + `naval_steel` shadow panels &
// flaps + gleaming lit bevels, `crane_gunmetal` nacelles) with bold crimson/gold invasion & wingtip stripes
// (`lead`: crimson + gold, `wl`: crimson-orange, `wr`: gold), wing-root glove turrets on the lead, glazed nose,
// clean silver/crimson H-tail, and dark-recessed gun barbettes.

import { box, lathe, ngon, prism, rotY, mapMesh, wing, type Mesh, type P2, type WingStation } from '../../mesh.ts';
import type { Frame, RenderSpec } from '../../render.ts';
import { hash, rampAt, setPx } from '../bossC3/lib.ts';

export type Ship = 'lead' | 'wl' | 'wr';
export const SHIPS: readonly Ship[] = ['lead', 'wl', 'wr'];
/** Wingmen are 0.54 of the lead: lead half-span 47.5 + wingman half-span 25.6 = 73.1 px < 76 px min sim spacing (+3 px gap). */
export const WING_SCALE = 0.54;
export const shipScale = (s: Ship): number => (s === 'lead' ? 1 : WING_SCALE);
/** Identification colour (band ramp) per ship: lead crimson (+ gold trim), port orange-crimson, starboard gold. */
export const BAND: Readonly<Record<Ship, string>> = { lead: 'livery_red', wl: 'livery_orange', wr: 'marking_yellow' };
/** Roll axis height (the dorsal spine): the core bay on the spine stays put when the ship banks. */
export const ROLL_Z = 11;
/** Bank roll per ship (rad): the lead is heavier and banks less. */
export const BANK_ROLL: Readonly<Record<Ship, number>> = { lead: (12 * Math.PI) / 180, wl: (16 * Math.PI) / 180, wr: (16 * Math.PI) / 180 };

/** Engines [x, frontY, rearY, radius] (right side; mirrored), lead units. Lead carries 4; wingmen carry index 0 (twin). */
export const ENGINES: readonly (readonly [number, number, number, number])[] = [
  [32, 37, 14, 3.7],
  [41.5, 31.5, 16.5, 3.0],
];
/** Engine nacelle axis height. */
const ENG_Z = 4.2;
/** Render-only turret sockets (lead units, from the ship origin). */
export const DORSAL_TURRET: Readonly<Record<Ship, readonly [number, number]>> = { lead: [0, -22], wl: [0, -2], wr: [0, -2] };
export const TAIL_TURRET = [0, -49] as const;
/** Sim sockets on the lead (logical px): glove ball-turrets and the dorsal bomb-bay core. */
export const LEAD_SOCKETS = { turrets: [[-24, 34], [24, 34]] as const, core: [0, 6] as const };
/** Wing-tip lamp positions (lead units, right tip; mirrored for the left). */
export const TIP = [45.5, 20] as const;

const M = (mat: string, bias = 0) => ({ mat, bias });
const AL = M('ship_upper_pale'), AL_LT = M('ship_upper_pale', 1), AL_DK = M('ship_upper_pale', -1);
const ST_DK = M('naval_steel', -1);
const GM = M('crane_gunmetal'), GM_LT = M('crane_gunmetal', 1), GM_DK = M('crane_gunmetal', -1);
const GL = M('glass', 0);
const DK = M('dark_metal');
const GD = M('marking_yellow');
const OD = M('gantry_olive'), OD_LT = M('gantry_olive', 1);

/** Right-half wing planform (lead units; +y = leading edge). Half-span 46.5 px (~95 px lead, ~52 px wingman). */
const WING_HALF: readonly WingStation[] = [
  { x: 0, le: 39.5, te: 7, t: 4.4 },
  { x: 10, le: 39, te: 8, t: 4.1 },
  { x: 26, le: 36, te: 10.5, t: 3.3 },
  { x: 35, le: 32, te: 13, t: 2.6 },
  { x: 42, le: 27, te: 15.8, t: 1.8 },
  { x: 45.2, le: 24, te: 17.5, t: 1.1 },
  { x: 46.5, le: 21.8, te: 19, t: 0.5 },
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
  const lead = ship === 'lead';
  // True metallic silver-steel (`AL` bias 0, with `ST` darker inboard wing-root plate and bold crimson+gold invasion
  // stripes unobstructed between fuselage and glove turret, plus crimson/ID wingtip caps)
  const bands: [number, number, { mat: string; bias: number }][] = lead
    ? [
        [0, 12.5, AL_DK],
        [12.5, 16.5, band],
        [16.5, 18.2, GD],
        [18.2, 43.0, AL],
        [43.0, 46.5, band],
      ]
    : [
        [0, 13, AL_DK],
        [13, 18.5, band],
        [18.5, 42.0, AL],
        [42.0, 46.5, band],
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
    // dark gunmetal recessed flaps along the trailing edge
    if (o.onlyLeftPiece === undefined) {
      const s = (x: number) => side * x;
      const flap: P2[] = [[s(10), 10.0], [s(30), 12.4], [s(30), 15.6], [s(10), 13.4]];
      out.push(...prism(side > 0 ? flap : [...flap].reverse(), 1.6, WING_Z + 2.3, GM_DK));
    }
  }
  return out;
}

function nacelle(x: number, front: number, rear: number, r: number, band: string): Mesh {
  const m: Mesh = [];
  // Short, muscular radial nacelle tucked into the wing leading edge
  m.push(...lathe([[rear, r * 0.45], [rear + 3.5, r * 0.88], [rear + 9, r], [front - 3.6, r], [front - 2.8, r * 0.96]], 12, { ...GM, cx: x, cz: ENG_Z, rz: 0.9 }));
  // bold identification-colour cowl ring + crisp steel spinner
  m.push(...lathe([[front - 3.0, r * 1.05], [front - 0.3, r * 1.0], [front + 0.4, r * 0.78]], 12, { ...M(band), cx: x, cz: ENG_Z, rz: 0.9 }));
  m.push(...lathe([[front + 0.3, r * 0.5], [front + 1.8, r * 0.32], [front + 2.6, 0.3]], 10, { ...AL_LT, cx: x, cz: ENG_Z, rz: 0.9 }));
  // dark exhaust louver behind the cowl
  m.push(...box(x - 1.0, front - 8, x + 1.0, front - 4.8, ENG_Z + r * 0.85, ENG_Z + r * 0.85 + 0.8, DK));
  return m;
}

/** Design A airframe in lead units (unscaled, level). */
export function airframeA(ship: Ship, o: AirframeOpts = {}): Mesh {
  const m: Mesh = [];
  const band = BAND[ship];
  const lead = ship === 'lead';
  const piece = o.onlyLeftPiece !== undefined;
  m.push(...wingPanels(ship, o));
  // engines: lead carries 4 (inner + outer pair); wingmen carry 2 muscular twin radial engines (index 0, scaled up)
  const engList = lead ? ENGINES : [[ENGINES[0]![0], ENGINES[0]![1], ENGINES[0]![2], 5.0] as const];
  for (const side of [-1, 1] as const) {
    for (const [ex, front, rear, r] of engList) {
      const x = side * ex;
      const inPiece = side < 0 && o.onlyLeftPiece !== undefined && ex > o.onlyLeftPiece;
      if (piece ? !inPiece : (o.brokenBoth !== undefined && ex > o.brokenBoth) || (side < 0 && o.brokenLeft !== undefined && ex > o.brokenLeft)) continue;
      m.push(...nacelle(x, front, rear, r, band));
    }
  }
  if (piece) return m;

  // fuselage: riveted silver-steel body (slightly more compact aft on wingmen so wing-to-length ratio looks sleek!)
  const tailY = lead ? -48 : -42;
  const fuseProf: P2[] = lead
    ? [[-48, 1.6], [-44, 3.5], [-36, 5.5], [-24, 7.5], [-8, 8.8], [12, 9.2], [27, 8.8], [36, 7.6], [44, 5.6], [49, 3.2], [51.5, 1.0]]
    : [[-42, 1.8], [-38, 3.8], [-30, 5.8], [-18, 7.6], [-6, 8.8], [12, 9.2], [27, 8.8], [36, 7.6], [44, 5.6], [49, 3.2], [51.5, 1.0]];
  m.push(...lathe(fuseProf, 16, { ...AL, cz: 3, rz: 0.94 }));
  // squadron bands: crimson/ID ring on the nose and double ring ahead of the tail
  m.push(...lathe([[32.5, 8.4], [36.2, 8.0]], 16, { ...M(band), cz: 3, rz: 0.97 }));
  if (lead) m.push(...lathe([[30.5, 8.55], [32.3, 8.4]], 16, { ...GD, cz: 3, rz: 0.97 }));
  const bandAft = lead ? -32 : -26;
  m.push(...lathe([[bandAft - 2, 6.7], [bandAft + 2.5, 7.2]], 16, { ...M(band), cz: 3, rz: 0.97 }));
  if (lead) m.push(...lathe([[bandAft + 2.7, 7.2], [bandAft + 4.5, 7.4]], 16, { ...GD, cz: 3, rz: 0.97 }));
  // glazed bombardier nose (framed in dark steel) + stepped cockpit canopy
  m.push(...lathe([[39.5, 7.4], [44.2, 5.8], [48.5, 3.7], [51.8, 1.3]], 14, { ...GL, cz: 3.1, rz: 0.96, halfTop: true }));
  m.push(...lathe([[38.8, 7.5], [40.0, 7.35]], 14, { ...GM_DK, cz: 3.1, rz: 0.97, halfTop: true }));
  m.push(...prism([[-4.8, 22.5], [4.8, 22.5], [4.4, 31.5], [-4.4, 31.5]], 9.5, 12.6, { ...GL, topScale: [0.74, 0.7], topShift: [0, -0.6] }));
  m.push(...box(-4.6, 20.8, 4.6, 22.6, 10.4, 11.9, GM_DK));
  // dorsal spine fairing under the bomb bay (lead) or dark-steel armored spine hatch (wingmen)
  if (lead) {
    m.push(...box(-7.5, -8.5, 7.5, 20.5, 10.8, 12.3, { ...GM_DK, topScale: [0.92, 0.96] }));
  } else {
    m.push(...box(-5.2, 4, 5.2, 16, 10.8, 12.1, { ...GM, topScale: [0.9, 0.94] }));
    m.push(...box(-1.0, 4.5, 1.0, 15.5, 12.1, 12.4, DK));
  }
  // dark recessed turret barbette ring for the dorsal gunner
  const [dx, dy] = DORSAL_TURRET[ship];
  m.push(...prism(ngon(dx, dy, 6.2, 6.2, 14), 10.4, 12.6, { ...GM_DK, topScale: 0.9 }));
  // compact dark gunmetal tail-gun housing
  m.push(...lathe([[tailY - 2.2, 1.2], [tailY - 0.5, 2.8], [tailY + 2, 3.4]], 12, { ...GM_DK, cz: 3.4, rz: 0.92 }));

  // Clean H-tail: tapered silver-steel tailplane with crisp crimson/ID tips and dark-gunmetal twin fins
  const ty0 = lead ? -35.5 : -30;
  const tailHalf: WingStation[] = [
    { x: 0, le: ty0, te: ty0 - 9.5, t: 1.8 },
    { x: 14, le: ty0 - 1, te: ty0 - 9.5, t: 1.5 },
    { x: 19, le: ty0 - 2, te: ty0 - 8.6, t: 1.2 },
    { x: 22.5, le: ty0 - 3.6, te: ty0 - 7.6, t: 0.7 },
  ];
  const innerT = slice(tailHalf, 0, 15.5);
  const outerT = slice(tailHalf, 15.5, 22.5);
  for (const side of [-1, 1] as const) {
    const sIn = side > 0 ? innerT : innerT.map((s) => ({ ...s, x: -s.x })).reverse();
    const sOut = side > 0 ? outerT : outerT.map((s) => ({ ...s, x: -s.x })).reverse();
    m.push(...wing(sIn, 5, { ...AL, ridge: 0.38 }));
    m.push(...wing(sOut, 5, { ...M(band), ridge: 0.38 }));
  }
  for (const fx of [-20.5, 20.5]) {
    m.push(...prism([[fx - 1.5, ty0 - 1], [fx + 1.5, ty0 - 1], [fx + 1.5, ty0 - 10], [fx - 1.5, ty0 - 10]], 5.5, 14.5, { ...GM_DK, topScale: [0.72, 0.66], topShift: [0, -2.0] }));
    m.push(...box(fx - 1.1, ty0 - 10.2, fx + 1.1, ty0 - 6.5, 13.8, 15.4, M(band)));
  }

  // lead only: wing-root glove fairings carrying the sim ball turrets at (±24, 34) in recessed dark barbettes
  if (lead) {
    for (const side of [-1, 1] as const) {
      const g: P2[] = [[13, 28], [29.5, 28], [29.5, 34], [27.5, 38.8], [24, 40.6], [17.5, 39.6], [13, 36]];
      const poly = g.map(([x, y]) => [side * x, y] as P2);
      m.push(...prism(side > 0 ? poly : [...poly].reverse(), 1.4, 6.4, { ...AL_DK, topScale: [0.9, 0.86], topShift: [0, -0.4] }));
      m.push(...prism(ngon(side * 24, 34, 6.2, 5.8, 14), 6.2, 7.0, DK));
    }
  }
  return m;
}

/** Paint riveted panel seams & gleaming leading-edge bevels onto a rendered airframe (before damage). */
export function paintSilverPanels(f: Frame, ship: Ship, bank: -1 | 0 | 1): void {
  const k = shipScale(ship);
  const sp = specOf(ship);
  const r = bank * BANK_ROLL[ship];
  const proj = (x: number, y: number, z: number): [number, number] => {
    const xx = x * k, zz = z * k, oz = ROLL_Z * k;
    const xr = xx * Math.cos(r) - (zz - oz) * Math.sin(r);
    const zr = oz + xx * Math.sin(r) + (zz - oz) * Math.cos(r);
    const p = 1 + zr * (sp.persp ?? 0);
    return [Math.round(sp.ax + xr * p), Math.round(sp.ay + y * k * p)];
  };
  // Spanwise wing spar seam + chordwise rib panel seams on the silver skin (dark groove + gleaming highlight lip)
  const lines: [number, number, number, number, boolean][] = [
    [18, 24, 43, 21, true],
    [-18, 24, -43, 21, true],
    [22, 34, 22, 12, false],
    [-22, 34, -22, 12, false],
    [36, 31, 36, 15, false],
    [-36, 31, -36, 15, false],
  ];
  for (const [x0, y0, x1, y1, horiz] of lines) {
    const [sx0, sy0] = proj(x0, y0, 5), [sx1, sy1] = proj(x1, y1, 5);
    const n = Math.max(1, Math.round(Math.hypot(sx1 - sx0, sy1 - sy0)));
    for (let i = 0; i <= n; i++) {
      const x = Math.round(sx0 + ((sx1 - sx0) * i) / n), y = Math.round(sy0 + ((sy1 - sy0) * i) / n);
      const c = rampAt(f, x, y);
      if (!c || (c[0] !== 'ship_upper_pale' && c[0] !== 'naval_steel')) continue;
      setPx(f, x, y, c[0], Math.max(1, c[1] - 2));
      const lx = horiz ? x : x + 1, ly = horiz ? y + 1 : y;
      const l = rampAt(f, lx, ly);
      if (l && l[0] === c[0]) setPx(f, lx, ly, l[0], Math.min(4, l[1] + 1));
    }
  }
  // Subtle fuselage dorsal spine rivets, gleaming spine ridge, and transverse fuselage bulkhead seams (lead)
  if (ship === 'lead') {
    for (let y = -34; y <= 20; y += 4) {
      const [rx, ry] = proj(-2, y, 10.5);
      const rc = rampAt(f, rx, ry);
      if (rc && rc[0] === 'ship_upper_pale') setPx(f, rx, ry, 'ship_upper_pale', 4);
      for (const sx of [-5, 5]) {
        const [px, py] = proj(sx, y, 9.5);
        const c = rampAt(f, px, py);
        if (c && c[0] === 'ship_upper_pale' && hash(px, py, 7) < 0.85) setPx(f, px, py, 'ship_upper_pale', Math.max(1, c[1] - 1));
      }
    }
    for (const fy of [-13, -39]) {
      for (let sx = -5; sx <= 5; sx++) {
        const [px, py] = proj(sx, fy, 10);
        const c = rampAt(f, px, py);
        if (c && c[0] === 'ship_upper_pale') setPx(f, px, py, 'ship_upper_pale', Math.max(1, c[1] - 2));
      }
    }
  }
}

/** Design B (study): twin-boom, twin-engine, dark green. Lead units. */
export function airframeB(ship: Ship): Mesh {
  const m: Mesh = [];
  const band = M(BAND[ship]);
  const half: WingStation[] = [
    { x: 0, le: 30, te: 6, t: 3.6 }, { x: 20, le: 30, te: 7, t: 3.2 }, { x: 36, le: 25, te: 10, t: 2 }, { x: 44, le: 20, te: 13, t: 1 }, { x: 46, le: 18, te: 15, t: 0.5 },
  ];
  m.push(...wing(half.map((s) => ({ ...s, x: -s.x })).reverse().concat(half.slice(1)), 2, { ...OD, ridge: 0.38, dihedral: 2 }));
  m.push(...lathe([[-22, 2.5], [-12, 7.5], [10, 9], [30, 8], [42, 5], [48, 1.2]], 16, { ...OD, cz: 3, rz: 0.94 }));
  m.push(...lathe([[32, 7.4], [40, 5.6], [45, 3.6], [48.4, 1.2]], 14, { ...GL, cz: 3.1, rz: 0.96, halfTop: true }));
  m.push(...prism([[-4.4, 18], [4.4, 18], [4, 26], [-4, 26]], 9.5, 12.5, { ...GL, topScale: [0.74, 0.7] }));
  m.push(...lathe([[26, 8.6], [29, 8.4]], 16, { ...band, cz: 3, rz: 0.96 }));
  for (const bx of [-22, 22]) {
    m.push(...lathe([[-46, 1.6], [-40, 3], [-10, 4], [28, 5.2], [38, 5.2], [41, 4.6]], 12, { ...OD_LT, cx: bx, cz: 4, rz: 0.9 }));
    m.push(...lathe([[40.6, 5.4], [43.4, 5.0], [44, 3.6]], 12, { ...band, cx: bx, cz: 4, rz: 0.9 }));
    m.push(...lathe([[44, 2.4], [46, 1.4], [47, 0.3]], 10, { ...GM_LT, cx: bx, cz: 4, rz: 0.9 }));
    m.push(...prism([[bx - 1.3, -38], [bx + 1.3, -38], [bx + 1.3, -47], [bx - 1.3, -47]], 6, 16, { ...OD, topScale: [0.7, 0.62], topShift: [0, -2.4] }));
  }
  m.push(...wing([{ x: -24, le: -39, te: -47, t: 1.2 }, { x: 0, le: -38, te: -47, t: 1.5 }, { x: 24, le: -39, te: -47, t: 1.2 }], 5, { ...band, ridge: 0.38 }));
  return m;
}

/** Scale a lead-unit mesh to a ship's size. */
export const scaled = (mesh: Mesh, k: number): Mesh => (k === 1 ? mesh : mapMesh(mesh, (p) => [p[0] * k, p[1] * k, p[2] * k], (n) => n));

/** Bank index -1 (left wing down), 0, +1 → rolled mesh. */
export function banked(mesh: Mesh, ship: Ship, bank: -1 | 0 | 1): Mesh {
  return bank === 0 ? mesh : rotY(mesh, bank * BANK_ROLL[ship], ROLL_Z * shipScale(ship));
}

export const LEAD_SPEC: RenderSpec = {
  w: 112, h: 110, ax: 56, ay: 55, persp: 0.006, coverage: 7, edgeStep: 1.4, noCrease: ['glass'], contrast: 'punchy', maxColours: 32, shadowReach: 60,
};
export const WING_SPEC: RenderSpec = {
  w: 68, h: 66, ax: 34, ay: 33, persp: 0.006, coverage: 7, edgeStep: 1.2, noCrease: ['glass'], contrast: 'punchy', maxColours: 32, shadowReach: 40,
};
export const specOf = (s: Ship): RenderSpec => (s === 'lead' ? LEAD_SPEC : WING_SPEC);

export { AL_DK, ST_DK };
