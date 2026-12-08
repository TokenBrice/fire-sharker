// Code-painted frames for the Classic Stage 1 mini-boss (v0.8 roll-out task b1): hull damage overlays per tier, the
// turret's battle-damaged variant, the wreck's breach, muzzle flashes, and the shared smoke / fire / dust / spark /
// lamp / glow frames (the Stage 2 boss painters, re-labelled `v8b_c1_*`). Integer hash only (deterministic).

import { RAMPS, type Frame } from '../../render.ts';
import { rampAt, setPx } from '../bossC2Crane.ts';
import { fxFrames as craneFx } from '../bossC2CraneFx.ts';
import { hash } from './parts.ts';

/** Hull damage spots (screen px from the unit centre): [x, y, radius, tier]. The runtime fires use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-21, -12, 5, 1], [11, -35, 6, 1], [15, 27, 5, 1],
  [21, 2, 6, 2], [-12, -37, 7, 2], [-11, 28, 6, 2],
  [-30, 35, 5, 3], [31, -44, 5, 3], [0, -31, 6, 3], [21, 33, 5, 3],
];

/** Turret-local damage spots (turret pivot frame, facing south): [x, y, radius]. Painted on the tier >= 2 turret. */
export const TURRET_SPOTS: readonly (readonly [number, number, number])[] = [[-12, 5, 4], [11, 8, 3.5], [-5, -15, 4]];

const blank = (w: number, h: number): Frame => ({ w, h, rgba: new Uint8Array(w * h * 4), mat: new Int16Array(w * h).fill(-1), tone: new Int8Array(w * h) });

/** Paint one torn, scorched hole at (cx, cy) in frame px onto `work`, reading the source tones from `src`. */
function paintHole(work: Frame, src: Frame, cx: number, cy: number, r: number, t: number, glow: boolean): void {
  const R = r + 3;
  for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
    const s = rampAt(src, x, y);
    if (!s) continue;
    const [name, tone] = s;
    const d = Math.hypot(x - cx, (y - cy) * 1.15) + (hash(x, y, t) - 0.5) * 3;
    const holeR = t === 1 ? r * 0.4 : r * 0.64;
    if (d < holeR) {
      const lip = Math.hypot(x - cx + 1, (y - cy + 1) * 1.15) + (hash(x, y, t) - 0.5) * 3 > holeR - 1.3;
      if (lip && x <= cx + 1 && y <= cy + 1) setPx(work, x, y, name, Math.min(RAMPS[name]!.length - 1, tone + 1));
      else if (lip) setPx(work, x, y, 'dark_metal', 1);
      else if (glow && hash(x, y, 9) < 0.3) setPx(work, x, y, 'core_amber', hash(x, y, 4) < 0.5 ? 2 : 3);
      else setPx(work, x, y, 'dark_metal', 0);
    } else if (d < r) {
      setPx(work, x, y, name, Math.max(0, tone - 2));
    } else if (d < R && hash(x, y, 7) < 0.5 && x - cx + (y - cy) > 0) {
      setPx(work, x, y, name, Math.max(0, tone - 1));
    }
  }
}

/** Only the pixels of `work` that differ from `base` (an overlay drawn over `base`). */
function diff(base: Frame, work: Frame): Frame {
  const out = blank(base.w, base.h);
  for (let i = 0; i < base.w * base.h; i++) {
    const o = i * 4;
    if (!work.rgba[o + 3]) continue;
    if (base.rgba[o + 3] !== work.rgba[o + 3] || base.rgba[o] !== work.rgba[o] || base.rgba[o + 1] !== work.rgba[o + 1] || base.rgba[o + 2] !== work.rgba[o + 2]) {
      out.rgba.set(work.rgba.subarray(o, o + 4), o);
    }
  }
  return out;
}

/** Overlay with the pixels hull damage up to `tier` changes (cumulative), anchored like the hull. */
export function paintDamage(hull: Frame, tier: 1 | 2 | 3, ax: number, ay: number): Frame {
  const work: Frame = { ...hull, rgba: Uint8Array.from(hull.rgba) };
  for (const [sx, sy, r, t] of DAMAGE_SPOTS) if (t <= tier) paintHole(work, hull, ax + sx, ay + sy, r, t, tier >= 3);
  return diff(hull, work);
}

/** Changed-pixel overlay between two renders of the same frame (the rolling tread frames). */
export function overlayOf(base: Frame, next: Frame): Frame {
  return diff(base, next);
}

/** Battle-damaged turret frame (whole sprite): holes and scorch at the turret-local spots turned with the frame. */
export function damageTurret(turret: Frame, rad: number, ax: number, ay: number, lift: number): Frame {
  const work: Frame = { ...turret, rgba: Uint8Array.from(turret.rgba) };
  const c = Math.cos(rad), s = Math.sin(rad);
  TURRET_SPOTS.forEach(([x, y, r], i) => {
    const rx = x * c - y * s, ry = x * s + y * c;
    paintHole(work, turret, Math.round(ax + rx), Math.round(ay + ry + lift), r, 2 + (i % 2), false);
  });
  return work;
}

/** Wreck finishing: tier-3 scorch everywhere plus a ragged breach where the turret was, glowing at its heart. */
export function paintWreck(wreck: Frame, ax: number, ay: number): void {
  const src: Frame = { ...wreck, rgba: Uint8Array.from(wreck.rgba) };
  for (const [sx, sy, r] of DAMAGE_SPOTS) paintHole(wreck, src, ax + sx, ay + sy, r, 3, true);
  const cx = ax, cy = ay - 1;
  for (let y = cy - 16; y <= cy + 16; y++) for (let x = cx - 18; x <= cx + 18; x++) {
    if (!rampAt(src, x, y)) continue;
    const d = Math.hypot((x - cx) / 15, (y - cy) / 13) + (hash(x, y, 77) - 0.5) * 0.22;
    if (d > 1) continue;
    if (d > 0.84) setPx(wreck, x, y, x - cx + (y - cy) < 0 ? 'crane_gunmetal' : 'dark_metal', x - cx + (y - cy) < 0 ? 3 : 1);
    else if (d > 0.62) setPx(wreck, x, y, 'dark_metal', 0);
    else if (d > 0.36) setPx(wreck, x, y, hash(x, y, 5) < 0.35 ? 'core_amber' : 'dark_metal', hash(x, y, 5) < 0.35 ? 1 : 0);
    else setPx(wreck, x, y, 'core_amber', d < 0.16 ? 3 : hash(x, y, 6) < 0.5 ? 2 : 1);
  }
}

/** Main-gun muzzle blast (k 0..2: flash, bloom, fading) and the small coaxial flash. Round, direction-free. */
function muzzleFrame(k: number, big: boolean): Frame {
  const R = big ? [5, 7, 6][k]! : [2.5, 3.5, 3][k]!;
  const S = Math.ceil(R) * 2 + 3;
  const f = blank(S, S);
  const c = (S - 1) / 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = x - c, dy = y - c;
    const a = Math.atan2(dy, dx);
    const spike = 0.72 + 0.28 * Math.abs(Math.cos(a * 4));
    const d = Math.hypot(dx, dy) / (R * spike);
    if (d > 1 || (k === 2 && hash(x, y, 3) < 0.35 && d > 0.4)) continue;
    if (d < (k === 2 ? 0.2 : 0.38)) setPx(f, x, y, 'marking_yellow', 2);
    else if (d < 0.7) setPx(f, x, y, k === 2 ? 'core_amber' : 'marking_yellow', k === 2 ? 3 : 1);
    else setPx(f, x, y, 'core_amber', k === 2 ? 2 : 3);
  }
  return f;
}

/** [id, frame, anchorX, anchorY]. */
export function fxFrames(): [string, Frame, number, number][] {
  const out: [string, Frame, number, number][] = [];
  const keep = /^v8b_c2_(smoke|soot|steam|fire|dust|spark|lamp_red_on|lamp_red_off|lamp_amber_on|glow_red|glow_amber|glow_lamp)/;
  for (const [id, f, ax, ay] of craneFx()) if (keep.test(id)) out.push([id.replace('v8b_c2_', 'v8b_c1_'), f, ax, ay]);
  for (let k = 0; k < 3; k++) {
    const big = muzzleFrame(k, true);
    out.push([`v8b_c1_muzzle_${k}`, big, (big.w - 1) / 2, (big.h - 1) / 2]);
    const sm = muzzleFrame(k, false);
    out.push([`v8b_c1_coax_${k}`, sm, (sm.w - 1) / 2, (sm.h - 1) / 2]);
  }
  void RAMPS;
  return out;
}

/** Replace each pixel that shares its colour with none of its 8 neighbours by its most common neighbour colour. */
export function cleanOrphans(f: Frame): void {
  for (let pass = 0; pass < 3; pass++) {
    let changed = 0;
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const i = (y * f.w + x) * 4;
      if (!f.rgba[i + 3]) continue;
      const me = (f.rgba[i]! << 16) | (f.rgba[i + 1]! << 8) | f.rgba[i + 2]!;
      const counts = new Map<number, number>();
      let same = false;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = x + ox, ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= f.w || ny >= f.h) continue;
        const j = (ny * f.w + nx) * 4;
        if (!f.rgba[j + 3]) continue;
        const c = (f.rgba[j]! << 16) | (f.rgba[j + 1]! << 8) | f.rgba[j + 2]!;
        if (c === me) same = true;
        counts.set(c, (counts.get(c) ?? 0) + 1);
      }
      if (same || !counts.size) continue;
      let best = -1, bestN = 0;
      for (const [c, n] of counts) if (n > bestN || (n === bestN && c < best)) { best = c; bestN = n; }
      f.rgba[i] = (best >> 16) & 255; f.rgba[i + 1] = (best >> 8) & 255; f.rgba[i + 2] = best & 255;
      changed++;
    }
    if (!changed) break;
  }
}

/** Merge the rarest colours of a painted frame into their nearest used colour (RGB distance) until <= `max` remain. */
export function capFrame(f: Frame, max: number): void {
  for (;;) {
    const count = new Map<number, number>();
    for (let i = 0; i < f.w * f.h; i++) if (f.rgba[i * 4 + 3]) {
      const c = (f.rgba[i * 4]! << 16) | (f.rgba[i * 4 + 1]! << 8) | f.rgba[i * 4 + 2]!;
      count.set(c, (count.get(c) ?? 0) + 1);
    }
    if (count.size <= max) return;
    let rare = -1, rn = Infinity;
    for (const [c, n] of count) if (n < rn || (n === rn && c < rare)) { rare = c; rn = n; }
    let best = -1, bd = Infinity;
    for (const c of count.keys()) {
      if (c === rare) continue;
      const d = ((c >> 16) - (rare >> 16)) ** 2 + (((c >> 8) & 255) - ((rare >> 8) & 255)) ** 2 + ((c & 255) - (rare & 255)) ** 2;
      if (d < bd || (d === bd && c < best)) { bd = d; best = c; }
    }
    for (let i = 0; i < f.w * f.h; i++) if (f.rgba[i * 4 + 3] && ((f.rgba[i * 4]! << 16) | (f.rgba[i * 4 + 1]! << 8) | f.rgba[i * 4 + 2]!) === rare) {
      f.rgba[i * 4] = (best >> 16) & 255; f.rgba[i * 4 + 1] = (best >> 8) & 255; f.rgba[i * 4 + 2] = best & 255;
    }
  }
}
