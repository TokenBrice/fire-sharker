// Damage for `boss_c10_mega_fortress` (v0.8 b10): three cumulative stages and the wreck. Each stage re-renders the
// citadel with its collapsed geometry (hull.ts `hullMesh(stage)`), then paints breaches, scorch, shell holes and the
// glowing keep fissure in 2D. The runtime scar overlay for a stage is the difference against the intact hull, so it
// holds only the pixels that change (drawn over the hull at the same anchor).

import { render, type Frame, type RenderSpec } from '../../render.ts';
import { HULL_SPEC, hullDecals, hullMesh, type Stage } from './hull.ts';
import { alphaAt, blank, cleanOrphans, collectFeet, hash, isOutline, masonry, rampAt, setOutline, setPx } from './lib.ts';

/** Damage spots [x, y, radius, tier] (screen px from the origin): shell holes; tier-3 ones burn (the overlay's fires). */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-80, -56, 5, 1], [82, 8, 4, 1], [-40, 30, 4, 1], [40, 52, 3, 1],
  [-80, 4, 6, 2], [78, -74, 5, 2], [-30, 58, 4, 2], [50, 26, 5, 2],
  [-74, -20, 6, 3], [82, -40, 6, 3], [30, -8, 5, 3], [-14, 52, 5, 3],
];
/** Front-wall breaches [x, half-width, tier]. */
export const BREACHES: readonly (readonly [number, number, 1 | 2 | 3])[] = [[-20, 5, 1], [24, 4, 1], [-36, 4, 2], [8, 5, 3]];
/** The keep fissure (tier 3): a jagged polyline from the crown's foot down to the core pit. */
export const FISSURE: readonly (readonly [number, number])[] = [[6, -14], [-2, -6], [5, 2], [-3, 9], [4, 16], [-1, 21]];

type Pt = readonly [number, number];
const AX = HULL_SPEC.ax, AY = HULL_SPEC.ay;

/** Darken every coloured pixel within a ragged radius by `k` ramp steps (outline kept). */
function scorch(f: Frame, cx: number, cy: number, r: number, k: number, seed: number): void {
  for (let y = Math.floor(cy - r - 2); y <= cy + r + 2; y++) for (let x = Math.floor(cx - r - 2); x <= cx + r + 2; x++) {
    const X = x + AX, Y = y + AY;
    const d = Math.hypot(x - cx, (y - cy) * 1.15) / r + (hash(x, y, seed) - 0.5) * 0.5;
    if (d > 1) continue;
    const rt = rampAt(f, X, Y);
    if (!rt) continue;
    const [name, t] = rt;
    if (name === 'core_amber') continue;
    const kk = d < 0.5 ? k : Math.max(1, k - 1);
    setPx(f, X, Y, name === 'brass_bronze' || name === 'marking_yellow' ? 'citadel_iron' : name, Math.max(0, t - kk));
  }
}

/** Shell hole: a dark ragged pit, a glowing ember ring when `hot`, the far (south-east) lip catching the light. */
function hole(f: Frame, cx: number, cy: number, r: number, hot: boolean, seed: number): void {
  scorch(f, cx, cy, r * 2.1, 1, seed + 1);
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
    const X = x + AX, Y = y + AY;
    if (!alphaAt(f, X, Y) || isOutline(f, X, Y)) continue;
    const d = Math.hypot(x - cx, y - cy) / r + (hash(x, y, seed) - 0.5) * 0.35;
    if (d > 1) continue;
    const se = (x - cx) + (y - cy) > 0;
    if (d < 0.45) setPx(f, X, Y, hot ? 'core_amber' : 'citadel_iron', hot ? 2 : 0);
    else if (d < 0.75) setPx(f, X, Y, hot && se ? 'core_amber' : 'citadel_iron', hot && se ? 1 : 0);
    else setPx(f, X, Y, se ? 'citadel_iron' : 'citadel_brick', se ? 3 : 1);
  }
}

/** A breach in the enceinte front wall: the wall face knocked in, rubble spilled into the trench below. */
function breach(f: Frame, x: number, hw: number, seed: number): void {
  const top = 64, bot = 76; // wall-top lip down to the foot of the south face
  for (let y = top; y <= bot + 6; y++) for (let xx = x - hw - 3; xx <= x + hw + 3; xx++) {
    const X = xx + AX, Y = y + AY;
    if (!alphaAt(f, X, Y) || isOutline(f, X, Y)) continue;
    const e = Math.abs(xx - x) / hw + (hash(xx, y, seed) - 0.5) * 0.5;
    if (y <= bot && e < 1 - (y - top) * 0.03) setPx(f, X, Y, y < top + 3 ? 'citadel_brick' : 'citadel_iron', y < top + 3 ? 1 : 0);
    else if (y > bot - 4 && e < 1.6 && hash(xx, y, seed + 9) < 0.6) setPx(f, X, Y, 'citadel_brick', hash(xx, y, seed + 3) < 0.5 ? 3 : 2);
  }
}

/** A 2 px fissure along a polyline: dark lips and a furnace-hot core. */
function fissure(f: Frame, pts: readonly Pt[], hot: boolean): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
    for (let k = 0; k <= n; k++) {
      const x = Math.round(x0 + ((x1 - x0) * k) / n), y = Math.round(y0 + ((y1 - y0) * k) / n);
      for (const [dx, dy, core] of [[0, 0, true], [1, 0, false], [-1, 0, false], [0, 1, false]] as const) {
        const X = x + dx + AX, Y = y + dy + AY;
        if (!alphaAt(f, X, Y) || isOutline(f, X, Y)) continue;
        if (core) setPx(f, X, Y, hot ? 'core_amber' : 'citadel_iron', hot ? 3 : 0);
        else if (rampAt(f, X, Y)?.[0] !== 'core_amber') setPx(f, X, Y, 'citadel_iron', 0);
      }
    }
  }
}

/** The citadel at a damage stage, painted (stage 0 = the intact hull). */
export function stageFrame(st: Stage, spec: RenderSpec = HULL_SPEC): Frame {
  const [mesh, feet] = collectFeet(() => hullMesh(st));
  const f = render(mesh, spec, hullDecals(st));
  masonry(f, feet, spec.ax, spec.ay);
  const L = st === 'wreck' ? 4 : st;
  if (L >= 1) {
    for (const [x, hw, k] of BREACHES) if (k <= L) breach(f, x, hw, 11 + x);
    for (const [i, [x, y, r, k]] of DAMAGE_SPOTS.entries()) if (k <= L) hole(f, x, y, r, k === 3 || L >= 4, 30 + i);
  }
  if (L >= 2) {
    // soot streaks downwind of the collapsed works
    for (const [x, y, r] of [[78, -16, 13], [-34, -76, 10], [-58, 4, 9]] as const) scorch(f, x, y, r, 1, 50 + x);
  }
  if (L >= 3) {
    fissure(f, FISSURE, true);
    fissure(f, [[-1, 54], [-6, 60], [-2, 66]], true);
    for (const [x, y, r] of [[34, -66, 10], [-78, -82, 11], [0, 8, 8]] as const) scorch(f, x, y, r, 1, 60 + x);
  }
  if (L >= 4) {
    // the whole shell burnt out: scorch everything a step, glowing pits where the bastions and the keep stood
    for (let i = 0; i < 34; i++) {
      const x = Math.round((hash(i, 1, 77) - 0.5) * 194), y = Math.round((hash(i, 2, 77) - 0.5) * 210) - 10;
      scorch(f, x, y, 9 + hash(i, 3, 77) * 10, 1, 200 + i);
    }
    for (const [x, y, r] of [[-58, 62, 9], [58, 62, 9], [-58, -54, 9], [58, -54, 9], [0, -30, 10], [30, -36, 7], [0, 36, 10], [-78, -20, 7], [80, -18, 7]] as const) {
      hole(f, x, y, r, true, 90 + x + y);
    }
    fissure(f, [[-30, -10], [-20, 4], [-26, 20], [-16, 34]], true);
    fissure(f, [[30, -12], [22, 6], [30, 20]], true);
  }
  cleanOrphans(f);
  return f;
}

/** Pixels of `dmg` that differ from `base` (same frame size): the scar overlay. Lost pixels become dark rubble. */
export function diffOverlay(base: Frame, dmg: Frame): Frame {
  const o = blank(base.w, base.h);
  for (let i = 0; i < base.w * base.h; i++) {
    const a = base.rgba[i * 4 + 3]!, b = dmg.rgba[i * 4 + 3]!;
    if (!b && !a) continue;
    if (!b) { // geometry gone (a collapsed tower's top): rubble-dark, never a hole through to the floor
      setOutline(o, i % base.w, Math.floor(i / base.w));
      continue;
    }
    let same = a > 0;
    for (let k = 0; k < 3 && same; k++) if (base.rgba[i * 4 + k] !== dmg.rgba[i * 4 + k]) same = false;
    if (!same) o.rgba.set(dmg.rgba.subarray(i * 4, i * 4 + 4), i * 4);
  }
  return o;
}
