// `boss_c6_super_bomber` damage (v0.8 b6 / w5-a3): bold cumulative torn-wing overlays (ripped plating exposing internal
// bare-metal spars and ribs, deep chewed-out trailing-edge flaps, heavy aft soot plumes, glowing tier-3 wing fires)
// and the break-up: centre section plus three falling sections in progressive tumble frames.

import { rotY, rotZ, translate, type Mesh } from '../../mesh.ts';
import { render, type Frame, type RenderSpec } from '../../render.ts';
import { AIRFRAME_SPEC, airframeMesh, leAt, teAt } from './airframe.ts';
import { alphaAt, blank, clearPx, hash, rampAt, setPx } from './lib.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. Runtime fires and smoke use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-114, 4, 6, 1], [40, 6, 6, 1], [-18, -62, 5, 1],
  [-88, -10, 9, 2], [80, -4, 8, 2], [14, 52, 6, 2], [-40, 18, 8, 2],
  [116, -4, 9, 3], [-60, -20, 9, 3], [54, 20, 9, 3], [-8, -42, 7, 3],
];
/** Torn control surfaces: [x0, x1] spans of the trailing edge chewed deep into the wing, by tier. */
export const TORN: readonly (readonly [number, number, 2 | 3])[] = [
  [-114, -92, 2], [90, 114, 3], [-82, -68, 3], [46, 62, 2],
];

const hullMat = (n: string) => n === 'gantry_olive' || n === 'foundry_iron' || n === 'naval_steel' || n === 'livery_ivory' || n === 'livery_red';

/** Paint torn-skin holes, exposed wing ribs, scorch & aft soot into `work` for every spot up to `tier`. */
function holes(src: Frame, work: Frame, spots: readonly (readonly [number, number, number, number])[], tier: number, ax: number, ay: number, glow: boolean): void {
  for (const [sx, sy, r, t] of spots) {
    if (t > tier) continue;
    const cx = ax + sx, cy = ay + sy;
    const R = r + 3;
    for (let y = Math.floor(cy - R - 14); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const c = rampAt(src, x, y);
      if (!c) continue;
      const [name, tone] = c;
      const d = Math.hypot(x - cx, y - cy) + (hash(x, y, t + 11) - 0.5) * 3.4;
      const holeR = t === 1 ? r * 0.5 : r * 0.76;
      if (d < holeR) {
        // torn wing plating: gleaming curled metal lip on upper-left, internal steel wing ribs & dark interior, fire at t3
        const lip = d > holeR - 1.6;
        const rib = ((x - ax) % 4 === 0) || ((y - ay) % 5 === 0);
        if (lip && x <= cx && y <= cy) setPx(work, x, y, 'naval_steel', 4);
        else if (lip) setPx(work, x, y, 'naval_steel', 1);
        else if (glow && d < holeR * 0.55 && hash(x, y, 5) < 0.45) setPx(work, x, y, 'core_amber', hash(x, y, 6) < 0.5 ? 2 : 3);
        else if (rib && t >= 2) setPx(work, x, y, 'naval_steel', 2);
        else setPx(work, x, y, 'dark_metal', (x + y) % 3 === 0 ? 1 : 0);
      } else if (d < r + 1.2) {
        const dst = name === 'foundry_iron' || name === 'gantry_olive' ? name : 'foundry_iron';
        setPx(work, x, y, dst, Math.max(0, Math.min(tone, 2) - 1));
      } else if (y < cy - r * 0.35 && Math.abs(x - cx) < r * 0.65 && hash(x, Math.floor(y / 2), t) < 0.78 && d < R + 14) {
        if (hullMat(name)) setPx(work, x, y, 'foundry_iron', Math.max(0, Math.min(tone, 2) - 1));
      }
    }
  }
}

/** Overlay holding only the pixels that tier `tier` damage changes on `hull` (cumulative over lower tiers). */
export function paintDamage(hull: Frame, tier: 1 | 2 | 3, ax: number, ay: number): Frame {
  const work: Frame = { ...hull, rgba: Uint8Array.from(hull.rgba) };
  holes(hull, work, DAMAGE_SPOTS, tier, ax, ay, tier >= 3);
  // torn ailerons / flaps: trailing edge chewed 6-11 px deep into a dark jagged notch with exposed bare steel ribs
  for (const [x0, x1, t] of TORN) {
    if (t > tier) continue;
    for (let sx = x0; sx <= x1; sx++) {
      const te = teAt('A', sx), le = leAt('A', sx);
      const depth = 5 + Math.round(5 * Math.sin(((sx - x0) / (x1 - x0)) * Math.PI)) + (hash(sx, 1, t) < 0.45 ? 2 : 0);
      const x = ax + sx;
      for (let k = 0; k <= depth; k++) {
        const y = Math.round(ay + te + 1 + k);
        const c = rampAt(hull, x, y);
        if (!c || y > ay + le - 8) continue;
        if (k === depth) setPx(work, x, y, 'naval_steel', 4);
        else if (k === depth - 1) setPx(work, x, y, 'naval_steel', 2);
        else if (sx % 3 === 0 && k > 1) setPx(work, x, y, 'naval_steel', 1);
        else setPx(work, x, y, 'dark_metal', 0);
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

export const BREAK_X = 54;
export const BREAK_Y = -54;
export type Piece = 'centre' | 'wingL' | 'wingR' | 'tail';
export const PIECE_CENTRE: Readonly<Record<Exclude<Piece, 'centre'>, readonly [number, number]>> = {
  wingL: [-92, 2],
  wingR: [92, 2],
  tail: [0, -74],
};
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

function burn(f: Frame, seed: number, ragged: (x: number, y: number) => number, frameSpots: readonly (readonly [number, number, number, number])[], ax: number, ay: number): void {
  const src: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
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
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const c = rampAt(f, x, y);
    if (!c || !hullMat(c[0])) continue;
    const blot = Math.sin(x * 0.21 + seed) + Math.sin(y * 0.17 - seed * 0.7) > 0.4;
    if (blot) setPx(f, x, y, c[0] === 'livery_ivory' || c[0] === 'naval_steel' ? c[0] : 'foundry_iron', Math.max(0, c[1] - (c[0] === 'livery_ivory' ? 2 : 1)));
  }
}

export const WRECK_SPEC: RenderSpec = { ...AIRFRAME_SPEC, w: 132, h: 160, ax: 66, ay: 92, maxColours: 30 };
export const PIECE_SPEC: RenderSpec = { ...AIRFRAME_SPEC, w: 112, h: 112, ax: 56, ay: 56, shadowReach: 60, maxColours: 24 };

export function renderCentre(): Frame {
  const f = render(pieceMesh('centre'), WRECK_SPEC);
  const ax = WRECK_SPEC.ax, ay = WRECK_SPEC.ay;
  burn(f, 31, (x, y) => {
    const sx = x - ax, sy = y - ay;
    const dx = BREAK_X - Math.abs(sx), dy = sy - BREAK_Y;
    const d = Math.min(dx, dy);
    return d < 0 ? -1 : d;
  }, [[-30, 14, 7, 3], [24, -14, 8, 3], [0, 30, 6, 3], [-12, -34, 6, 3], [40, 22, 5, 3]], ax, ay);
  return f;
}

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
  const cs = Math.cos(-spin), sn = Math.sin(-spin);
  burn(f, 40 + (side + 1) * 7 + k, (x, y) => {
    const lx = (x - ax) * cs - (y - ay) * sn + cx, ly = (x - ax) * sn + (y - ay) * cs + cy;
    const d = side === 0 ? BREAK_Y - ly : Math.abs(lx) - BREAK_X;
    return d < 0 ? -1 : d;
  }, side === 0 ? [[0, 6, 6, 3]] : [[side * 8, -6, 7, 3], [side * -6, 10, 6, 3], [side * 20, 4, 5, 3]], ax, ay);
  return f;
}
