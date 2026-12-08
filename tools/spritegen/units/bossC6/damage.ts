// `boss_c6_super_bomber` damage (v0.8 b6): cumulative overlays (holed wing panels with torn bare-metal lips and soot
// streaked aft by the airflow, torn control surfaces, tier-3 holes glowing from fires inside the wing) and the break-up:
// the centre section (fuselage and wing roots) plus three falling sections (both outer wings snapped at the inner gun
// stations, and the tail) in progressive tumble frames.

import { rotY, rotZ, translate, type Mesh } from '../../mesh.ts';
import { render, type Frame, type RenderSpec } from '../../render.ts';
import { AIRFRAME_SPEC, airframeMesh, leAt, teAt } from './airframe.ts';
import { alphaAt, blank, clearPx, hash, rampAt, setPx } from './lib.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. Runtime fires and smoke use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-114, 4, 5, 1], [40, 6, 5, 1], [-18, -62, 4, 1],
  [-88, -10, 7, 2], [80, -4, 6, 2], [14, 52, 5, 2], [-40, 18, 6, 2],
  [116, -4, 7, 3], [-60, -20, 7, 3], [54, 20, 7, 3], [-8, -42, 6, 3],
];
/** Torn control surfaces: [x0, x1] spans of the trailing edge chewed away, by tier. */
export const TORN: readonly (readonly [number, number, 2 | 3])[] = [[-112, -96, 2], [92, 110, 3], [-80, -70, 3]];

const navyish = (n: string) => n === 'navy_hull' || n === 'naval_steel' || n === 'livery_ivory' || n === 'livery_red';

/** Paint holes / scorch / soot into `work` (a copy of `src`) for every spot up to `tier`. */
function holes(src: Frame, work: Frame, spots: readonly (readonly [number, number, number, number])[], tier: number, ax: number, ay: number, glow: boolean): void {
  for (const [sx, sy, r, t] of spots) {
    if (t > tier) continue;
    const cx = ax + sx, cy = ay + sy;
    const R = r + 2;
    for (let y = Math.floor(cy - R - 10); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const c = rampAt(src, x, y);
      if (!c) continue;
      const [name, tone] = c;
      const d = Math.hypot(x - cx, y - cy) + (hash(x, y, t + 11) - 0.5) * 3;
      const holeR = t === 1 ? r * 0.45 : r * 0.7;
      if (d < holeR) {
        // torn skin: bare-metal lip on the lit (upper-left) rim, dark ribs inside, fire below at tier 3
        const lip = d > holeR - 1.4;
        if (lip && x <= cx && y <= cy) setPx(work, x, y, 'naval_steel', 4);
        else if (lip) setPx(work, x, y, 'naval_steel', 1);
        else if (glow && hash(x, y, 5) < 0.4) setPx(work, x, y, 'core_amber', hash(x, y, 6) < 0.5 ? 2 : 3);
        else setPx(work, x, y, 'dark_metal', (x + y) % 3 === 0 ? 2 : 0);
      } else if (d < r) {
        setPx(work, x, y, navyish(name) ? 'navy_hull' : name, Math.max(0, (navyish(name) ? Math.min(tone, 2) : tone) - 1));
      } else if (y < cy - r * 0.4 && Math.abs(x - cx) < r * 0.55 && hash(x, Math.floor(y / 2), t) < 0.75 && d < R + 10) {
        // soot streaked aft (up-screen) by the airflow
        if (navyish(name)) setPx(work, x, y, 'navy_hull', Math.max(0, Math.min(tone, 2) - 1));
      }
    }
  }
}

/** Overlay holding only the pixels that tier `tier` damage changes on `hull` (cumulative over lower tiers). */
export function paintDamage(hull: Frame, tier: 1 | 2 | 3, ax: number, ay: number): Frame {
  const work: Frame = { ...hull, rgba: Uint8Array.from(hull.rgba) };
  holes(hull, work, DAMAGE_SPOTS, tier, ax, ay, tier >= 3);
  // torn ailerons / flaps: the trailing 4-6 px chewed into a dark ragged gap with bare ribs and a bent lit flap edge
  for (const [x0, x1, t] of TORN) {
    if (t > tier) continue;
    for (let sx = x0; sx <= x1; sx++) {
      const te = teAt('A', sx), le = leAt('A', sx);
      const depth = 3 + Math.round(3 * Math.sin(((sx - x0) / (x1 - x0)) * Math.PI)) + (hash(sx, 1, t) < 0.4 ? 1 : 0);
      const x = ax + sx;
      for (let k = 0; k <= depth; k++) {
        const y = Math.round(ay + te + 1 + k);
        const c = rampAt(hull, x, y);
        if (!c || y > ay + le - 6) continue;
        if (k === depth) setPx(work, x, y, 'naval_steel', 3);
        else setPx(work, x, y, 'dark_metal', (sx & 1) && k > 0 ? 2 : 0);
      }
    }
  }
  const out = blank(hull.w, hull.h);
  for (let i = 0; i < hull.w * hull.h; i++) {
    const o = i * 4;
    if (!hull.rgba[o + 3]) continue;
    if (work.rgba[o] !== hull.rgba[o] || work.rgba[o + 1] !== hull.rgba[o + 1] || work.rgba[o + 2] !== hull.rgba[o + 2]) out.rgba.set(work.rgba.subarray(o, o + 4), o);
  }
  return out;
}

// ── Break-up ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The wings snap just outboard of the inner gun stations; the tail breaks off at the rear dorsal ring. */
export const BREAK_X = 54;
export const BREAK_Y = -54;
export type Piece = 'centre' | 'wingL' | 'wingR' | 'tail';
/** Screen centre of each falling section (the overlay draws them relative to the boss origin). */
export const PIECE_CENTRE: Readonly<Record<Exclude<Piece, 'centre'>, readonly [number, number]>> = {
  wingL: [-92, 2],
  wingR: [92, 2],
  tail: [0, -74],
};
/** Tumble frames per falling section (frame 0 = exactly as it broke off). */
export const PIECE_FRAMES = 4;

function inPiece(p: Piece, x: number, y: number): boolean {
  const ax = Math.abs(x);
  if (p === 'wingL') return x < -BREAK_X;
  if (p === 'wingR') return x > BREAK_X;
  if (p === 'tail') return ax <= BREAK_X && y < BREAK_Y;
  return ax <= BREAK_X && y >= BREAK_Y;
}

function pieceMesh(p: Piece): Mesh {
  return airframeMesh('A').filter((t) => {
    const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3, cy = (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3;
    return inPiece(p, cx, cy);
  });
}

/** Burn a broken section: scorch the whole skin one step, holes everywhere, a ragged torn edge with embers. */
function burn(f: Frame, seed: number, ragged: (x: number, y: number) => number, frameSpots: readonly (readonly [number, number, number, number])[], ax: number, ay: number): void {
  const src: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
  // ragged break: erode pixels near the cut, then a bare-metal / ember lip on what is left
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    if (!alphaAt(src, x, y)) continue;
    const d = ragged(x, y);
    if (d < 0) continue;
    const n = hash(x >> 1, y >> 1, seed) * 5;
    if (d < n) clearPx(f, x, y);
  }
  const keep: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    if (!alphaAt(keep, x, y)) continue;
    const d = ragged(x, y);
    if (d >= 0 && d < 6.5) {
      const edge = !alphaAt(keep, x + 1, y) || !alphaAt(keep, x - 1, y) || !alphaAt(keep, x, y + 1) || !alphaAt(keep, x, y - 1);
      if (edge) setPx(f, x, y, hash(x, y, seed + 1) < 0.45 ? 'core_amber' : 'naval_steel', hash(x, y, seed + 2) < 0.5 ? 3 : 2);
      else if (hash(x, y, seed + 3) < 0.5) setPx(f, x, y, 'dark_metal', 1);
    }
  }
  const work: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
  holes(f, work, frameSpots, 3, ax, ay, true);
  f.rgba.set(work.rgba);
  // scorch: every navy / white / red skin pixel one step darker in broad blotches (the paint is burning off)
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const c = rampAt(f, x, y);
    if (!c || !navyish(c[0])) continue;
    const blot = Math.sin(x * 0.21 + seed) + Math.sin(y * 0.17 - seed * 0.7) > 0.4;
    if (blot) setPx(f, x, y, c[0] === 'livery_ivory' || c[0] === 'naval_steel' ? c[0] : 'navy_hull', Math.max(0, c[1] - (c[0] === 'livery_ivory' ? 2 : 1)));
  }
}

export const WRECK_SPEC: RenderSpec = { ...AIRFRAME_SPEC, w: 132, h: 160, ax: 66, ay: 92, maxColours: 30 };
export const PIECE_SPEC: RenderSpec = { ...AIRFRAME_SPEC, w: 112, h: 112, ax: 56, ay: 56, shadowReach: 60, maxColours: 24 };

/** Centre section: fuselage, cockpit, wing roots and the two inner nacelles, torn off at both wing breaks and the tail. */
export function renderCentre(): Frame {
  const f = render(pieceMesh('centre'), WRECK_SPEC);
  const ax = WRECK_SPEC.ax, ay = WRECK_SPEC.ay;
  burn(f, 31, (x, y) => {
    const sx = x - ax, sy = y - ay;
    const dx = BREAK_X - Math.abs(sx), dy = sy - BREAK_Y;
    const d = Math.min(dx, dy + (Math.abs(sx) > 18 ? 0 : 0));
    return d < 0 ? -1 : d;
  }, [[-30, 14, 7, 3], [24, -14, 8, 3], [0, 30, 6, 3], [-12, -34, 6, 3], [40, 22, 5, 3]], ax, ay);
  return f;
}

/** One falling section at tumble frame `k` (rotated about its own centre). */
export function renderPiece(p: Exclude<Piece, 'centre'>, k: number): Frame {
  const [cx, cy] = PIECE_CENTRE[p];
  const side = p === 'wingL' ? -1 : p === 'wingR' ? 1 : 0;
  let m = translate(pieceMesh(p), [-cx, -cy, -12]);
  const spin = side === 0 ? [0, 0.35, 0.8, 1.3][k]! : side * [0, 0.22, 0.5, 0.85][k]!;
  const roll = side === 0 ? 0 : side * [0, 0.25, 0.55, 0.8][k]!;
  if (roll) m = rotY(m, roll, 0);
  if (spin) m = rotZ(m, spin, 0, 0);
  const f = render(m, PIECE_SPEC);
  const ax = PIECE_SPEC.ax, ay = PIECE_SPEC.ay;
  // ragged edge where the piece broke off (measured in piece-local, unrotated coordinates)
  const cs = Math.cos(-spin), sn = Math.sin(-spin);
  burn(f, 40 + (side + 1) * 7 + k, (x, y) => {
    const lx = (x - ax) * cs - (y - ay) * sn + cx, ly = (x - ax) * sn + (y - ay) * cs + cy;
    const d = side === 0 ? BREAK_Y - ly : Math.abs(lx) - BREAX(side);
    return d < 0 ? -1 : d;
  }, side === 0 ? [[0, 6, 6, 3]] : [[side * 8, -6, 7, 3], [side * -6, 10, 6, 3], [side * 20, 4, 5, 3]], ax, ay);
  return f;
}
const BREAX = (_s: number) => BREAK_X;
