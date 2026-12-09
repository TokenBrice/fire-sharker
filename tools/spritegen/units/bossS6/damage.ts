// `boss_s6_otakebi` damage (v0.8 k6): cumulative hull overlays for the core-overdrive damage tiers (armour plates torn
// away with bare-iron lips, ribs and glowing internals; soot streaked aft by the slipstream; at tier 3 the citadel splits
// with glowing fissures) and the break-up: the burning centre hull, both engine booms (with their swept outer wings and
// booster pods) and the toppling citadel crown, in progressive tumble frames.

import { rotY, rotZ, translate, type Mesh } from '../../mesh.ts';
import { render, type Frame, type RenderSpec } from '../../render.ts';
import { alphaAt, blank, clearPx, hash, rampAt, setPx } from './lib.ts';
import { O } from './lib.ts';
import { HULL_SPEC, JET_SWEEP, Z, hullDecals, hullMesh, outerMesh } from './ship.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. Runtime fires and smoke use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-31, -26, 5, 1], [16, 56, 5, 1], [69, 4, 5, 1],
  [-18, 42, 6, 2], [33, -30, 6, 2], [-69, -14, 6, 2], [-12, -28, 5, 2],
  [12, -48, 6, 3], [-32, 28, 6, 3], [22, 30, 6, 3], [-3, 68, 5, 3],
];
/** Tier-3 fissure across the citadel (screen polyline). */
export const CRACK: readonly (readonly [number, number])[] = [[-5, -68], [-1, -60], [-6, -52], [2, -45], [-2, -37], [5, -30], [2, -24]];

const skin = (n: string) => n === 'navy_hull' || n === 'citadel_iron' || n === 'brass_bronze' || n === 'livery_red';

/** Paint torn plates / scorch / soot into `work` (a copy of `src`) for every spot up to `tier`. */
function holes(src: Frame, work: Frame, spots: readonly (readonly [number, number, number, number])[], tier: number, ax: number, ay: number, glow: boolean): void {
  for (const [sx, sy, r, t] of spots) {
    if (t > tier) continue;
    const cx = ax + sx, cy = ay + sy;
    const R = r + 2;
    for (let y = Math.floor(cy - R - 12); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const c = rampAt(src, x, y);
      if (!c) continue;
      const [name, tone] = c;
      // plate-shaped tears: a blend of square and round distance, chewed by noise
      const dx = Math.abs(x - cx), dy = Math.abs(y - cy);
      const d = Math.max(dx, dy) * 0.6 + Math.hypot(dx, dy) * 0.4 + (hash(x, y, t + 11) - 0.5) * 3;
      const holeR = t === 1 ? r * 0.5 : r * 0.75;
      if (d < holeR) {
        // torn armour: bright bare-iron lip on the lit (upper-left) rim, ribs inside, internals glowing at high tiers
        const lip = d > holeR - 1.4;
        if (lip && x <= cx && y <= cy) setPx(work, x, y, 'citadel_iron', 4);
        else if (lip) setPx(work, x, y, 'citadel_iron', 1);
        else if ((glow || t >= 2) && hash(x, y, 5) < (glow ? 0.5 : 0.3)) setPx(work, x, y, 'core_amber', hash(x, y, 6) < 0.5 ? 3 : 2);
        else setPx(work, x, y, 'citadel_iron', (x + y) % 3 === 0 ? 2 : 0);
      } else if (d < r) {
        if (skin(name)) setPx(work, x, y, name === 'livery_red' || name === 'brass_bronze' ? name : 'navy_hull', Math.max(0, Math.min(tone, 2) - 1));
      } else if (y < cy - r * 0.4 && Math.abs(x - cx) < r * 0.55 && hash(x, Math.floor(y / 2), t) < 0.75 && d < R + 12) {
        // soot streaked aft (up-screen) by the slipstream
        if (skin(name)) setPx(work, x, y, 'navy_hull', Math.max(0, Math.min(tone, 2) - 1));
      }
    }
  }
}

function crack(src: Frame, work: Frame, ax: number, ay: number): void {
  for (let i = 0; i + 1 < CRACK.length; i++) {
    const [x0, y0] = CRACK[i]!, [x1, y1] = CRACK[i + 1]!;
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
    for (let k = 0; k <= steps; k++) {
      const x = Math.round(ax + x0 + ((x1 - x0) * k) / steps), y = Math.round(ay + y0 + ((y1 - y0) * k) / steps);
      if (!rampAt(src, x, y)) continue;
      setPx(work, x, y, 'core_amber', 4);
      if (rampAt(src, x + 1, y)) setPx(work, x + 1, y, 'core_amber', 2);
      if (rampAt(src, x - 1, y) && hash(x, y, 77) < 0.5) setPx(work, x - 1, y, 'citadel_iron', 0);
    }
  }
}

/** Overlay holding only the pixels that tier `tier` damage changes on `hull` (cumulative over lower tiers). */
export function paintDamage(hull: Frame, tier: 1 | 2 | 3, ax: number, ay: number): Frame {
  const work: Frame = { ...hull, rgba: Uint8Array.from(hull.rgba) };
  holes(hull, work, DAMAGE_SPOTS, tier, ax, ay, tier >= 3);
  if (tier >= 3) crack(hull, work, ax, ay);
  const out = blank(hull.w, hull.h);
  for (let i = 0; i < hull.w * hull.h; i++) {
    const o = i * 4;
    if (!hull.rgba[o + 3]) continue;
    if (work.rgba[o] !== hull.rgba[o] || work.rgba[o + 1] !== hull.rgba[o + 1] || work.rgba[o + 2] !== hull.rgba[o + 2]) out.rgba.set(work.rgba.subarray(o, o + 4), o);
  }
  return out;
}

// ── Break-up ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The booms tear away outboard of the batteries; the citadel crown (tiers 2 and up) topples off its base. */
export const BREAK_X = 70;
export type Piece = 'centre' | 'boomL' | 'boomR' | 'crown';
/** Screen centre of each falling section (the overlay draws them relative to the boss origin). */
export const PIECE_CENTRE: Readonly<Record<Exclude<Piece, 'centre'>, readonly [number, number]>> = {
  boomL: [-92, 4],
  boomR: [92, 4],
  crown: [0, -48],
};
/** Tumble frames per falling section (frame 0 = exactly as it broke off). */
export const PIECE_FRAMES = 4;

function screenOf(t: Mesh[number]): [number, number, number] {
  const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3, cy = (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3;
  const zt = Math.max(t.p[0][2], t.p[1][2], t.p[2][2]);
  const zc = (t.p[0][2] + t.p[1][2] + t.p[2][2]) / 3;
  return [cx, cy - zc * O, zt];
}
function inPiece(p: Piece, t: Mesh[number]): boolean {
  const [x, y, z] = screenOf(t);
  const crown = Math.abs(x) <= 24 && y < -26 && z > Z.t1 + 0.6;
  if (p === 'crown') return crown;
  if (p === 'boomL') return x < -BREAK_X;
  if (p === 'boomR') return x > BREAK_X;
  return Math.abs(x) <= BREAK_X && !crown;
}

function pieceMesh(p: Piece): Mesh {
  const m = hullMesh('B').filter((t) => inPiece(p, t));
  if (p === 'boomL' || p === 'boomR') m.push(...outerMesh('B', p === 'boomL' ? -1 : 1, JET_SWEEP, false));
  return m;
}

/** Burn a broken section: scorch the skin in blotches, holes everywhere, a ragged torn edge with embers. */
function burn(f: Frame, seed: number, ragged: (x: number, y: number) => number, frameSpots: readonly (readonly [number, number, number, number])[], ax: number, ay: number): void {
  const src: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    if (!alphaAt(src, x, y)) continue;
    const d = ragged(x, y);
    if (d < 0) continue;
    if (d < hash(x >> 1, y >> 1, seed) * 5) clearPx(f, x, y);
  }
  const keep: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    if (!alphaAt(keep, x, y)) continue;
    const d = ragged(x, y);
    if (d >= 0 && d < 6.5) {
      const edge = !alphaAt(keep, x + 1, y) || !alphaAt(keep, x - 1, y) || !alphaAt(keep, x, y + 1) || !alphaAt(keep, x, y - 1);
      if (edge) setPx(f, x, y, hash(x, y, seed + 1) < 0.5 ? 'core_amber' : 'citadel_iron', hash(x, y, seed + 2) < 0.5 ? 3 : 2);
      else if (hash(x, y, seed + 3) < 0.5) setPx(f, x, y, 'citadel_iron', 1);
    }
  }
  const work: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
  holes(f, work, frameSpots, 3, ax, ay, true);
  f.rgba.set(work.rgba);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const c = rampAt(f, x, y);
    if (!c || c[0] !== 'navy_hull') continue;
    if (Math.sin(x * 0.21 + seed) + Math.sin(y * 0.17 - seed * 0.7) > 0.4) setPx(f, x, y, 'navy_hull', Math.max(0, c[1] - 1));
  }
}

export const WRECK_SPEC: RenderSpec = { ...HULL_SPEC, w: 150, h: 172, ax: 75, ay: 80, maxColours: 30 };
export const BOOM_PIECE_SPEC: RenderSpec = { ...HULL_SPEC, w: 112, h: 136, ax: 56, ay: 68, shadowReach: 80, maxColours: 24 };
export const CROWN_PIECE_SPEC: RenderSpec = { ...HULL_SPEC, w: 56, h: 60, ax: 28, ay: 30, shadowReach: 80, maxColours: 24 };

/** Centre section: keel, glove roots, core gate and the citadel base, torn off at both boom breaks, crown gone. */
export function renderCentre(): Frame {
  const f = render(pieceMesh('centre'), WRECK_SPEC, hullDecals('B'));
  const ax = WRECK_SPEC.ax, ay = WRECK_SPEC.ay;
  burn(f, 31, (x) => {
    const d = BREAK_X - Math.abs(x - ax);
    return d < 0 ? -1 : d;
  }, [[-30, 20, 7, 3], [24, -14, 8, 3], [0, 36, 6, 3], [-14, -40, 7, 3], [44, 18, 6, 3], [-50, -20, 6, 3], [8, 60, 5, 3]], ax, ay);
  return f;
}

/** One falling section at tumble frame `k` (rotated about its own centre). */
export function renderPiece(p: Exclude<Piece, 'centre'>, k: number): Frame {
  const [cx, cy] = PIECE_CENTRE[p];
  const side = p === 'boomL' ? -1 : p === 'boomR' ? 1 : 0;
  const spec = side ? BOOM_PIECE_SPEC : CROWN_PIECE_SPEC;
  let m = translate(pieceMesh(p), [-cx, -cy, side ? -8 : -Z.t1]);
  const spin = side === 0 ? [0, 0.4, 0.9, 1.5][k]! : side * [0, 0.2, 0.45, 0.75][k]!;
  const roll = side === 0 ? [0, 0.3, 0.6, 0.9][k]! : side * [0, 0.3, 0.6, 0.85][k]!;
  if (roll) m = rotY(m, roll, 0);
  if (spin) m = rotZ(m, spin, 0, 0);
  const f = render(m, spec);
  const ax = spec.ax, ay = spec.ay;
  const cs = Math.cos(-spin), sn = Math.sin(-spin);
  burn(f, 40 + (side + 1) * 7 + k, (x, y) => {
    const lx = (x - ax) * cs - (y - ay) * sn + cx, ly = (x - ax) * sn + (y - ay) * cs + cy;
    const d = side === 0 ? -24 - ly : Math.abs(lx) - BREAK_X;
    return d < 0 ? -1 : d;
  }, side === 0 ? [[2, 4, 5, 3]] : [[side * 6, -10, 7, 3], [side * -4, 24, 6, 3], [side * 26, -2, 5, 3]], ax, ay);
  return f;
}
