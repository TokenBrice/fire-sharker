/**
 * Read-only pool queries and predicates: the live-bullet scan, enemy presence / jam / MARK checks and slow-field
 * coverage. Holds no mutator, so read-only consumers (render, audio, ui) may value-import this module.
 */
import { fxSegmentHitsCircle, fxWithinRadius, lowestSetBit, maxInt, minInt } from '@sim/math/fixed';
import type { EnemyBulletSlot, EnemySlot, SlowFieldSlot } from './pools';

export const SLOW_FIELD_KIND = { CIRCLE: 0, SEGMENT: 1 } as const;
/** Slow fields never drop an enemy bullet below 40% speed. */
export const SLOW_FIELD_MIN_SCALE_BPS = 4_000;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

export type LiveBitsPool = readonly EnemyBulletSlot[] & { readonly liveBits?: Int32Array };

/**
 * Index of the first live bullet at or after `from`, or `pool.length` when there is none. Walks the live bits, so a
 * per-tick scan skips idle slots without touching them. Order matches a plain index scan, and each call reads the
 * current state, so bullets spawned or retired mid-loop behave as they do with an `active` check. A negative `from`
 * scans from slot 0, and one at or past the end finds nothing.
 */
export function nextLiveBullet(pool: readonly EnemyBulletSlot[], from: number): number {
  const start = from < 0 ? 0 : from;
  // Before the shift below, which would wrap a start of 2^32 back to slot 0.
  if (start >= pool.length) return pool.length;
  const { liveBits } = pool as LiveBitsPool;
  if (liveBits === undefined) {
    // Hand-built pools carry no live bits.
    let i = start;
    while (i < pool.length && !at(pool, i).active) i++;
    return i;
  }
  let word = start >>> 5;
  if (word >= liveBits.length) return pool.length;
  let live = liveBits[word]! & (-1 << (start & 31));
  while (live === 0) {
    word++;
    if (word >= liveBits.length) return pool.length;
    live = liveBits[word]!;
  }
  return (word << 5) + lowestSetBit(live);
}

/* ------------------------------------------------------------------ */
/* Core V2 read-only predicates (render-safe)                          */
/* ------------------------------------------------------------------ */

/** Intangible: hidden or submerged boss parts and submerged (breach-cycle) units never collide, absorb shots or fire. */
export function enemyIntangible(e: Readonly<EnemySlot>): boolean {
  return e.bossPresence === 1 || e.bossPresence === 3 || e.submergedState === 1;
}

/** Altitude the unit currently fights on (`layerOverride` wins; a submerged unit is on none). */
export function enemyOnAirLayer(e: Readonly<EnemySlot>): boolean {
  return !enemyIntangible(e) && (e.layerOverride ?? e.layer) === 'air';
}

/* ------------------------------------------------------------------ */
/* Refit v2 read-only predicates (render-safe)                         */
/* ------------------------------------------------------------------ */

/** True while `e` is jammed at `tick`. */
export function enemyJammedAt(e: Readonly<EnemySlot>, tick: number): boolean {
  return tick < e.jamUntilTick;
}

/** True while `e` carries a live MARK from `pilot` at `tick`. */
export function enemyMarkedByAt(e: Readonly<EnemySlot>, pilot: 0 | 1, tick: number): boolean {
  if ((e.markMask & (1 << pilot)) === 0) return false;
  return tick < (pilot === 0 ? e.markUntilTick0 : e.markUntilTick1);
}

/**
 * True when (`x`, `y`) lies within `r` of segment (`x0`, `y0`)–(`x1`, `y1`): a cheap bounding-box rejection (any
 * point within `r` of the segment lies inside its `r`-inflated box, so the result is identical) before the exact
 * BigInt swept test.
 */
export function segmentFieldCovers(x0: number, y0: number, x1: number, y1: number, x: number, y: number, r: number): boolean {
  if (x + r < minInt(x0, x1) || x - r > maxInt(x0, x1) || y + r < minInt(y0, y1) || y - r > maxInt(y0, y1)) return false;
  return fxSegmentHitsCircle(x0, y0, x1, y1, x, y, r);
}

/** Lowest live slow-field scale covering (`x`, `y`), floored at `SLOW_FIELD_MIN_SCALE_BPS`; `10_000` outside every field. */
export function slowFieldScaleAt(fields: readonly SlowFieldSlot[], x: number, y: number): number {
  let scale = 10_000;
  for (let i = 0; i < fields.length; i++) {
    const f = at(fields, i);
    if (!f.active || f.scaleBps >= scale) continue;
    const inside =
      f.kind === SLOW_FIELD_KIND.SEGMENT
        ? segmentFieldCovers(f.x0, f.y0, f.x1, f.y1, x, y, f.radiusFx)
        : fxWithinRadius(f.x0, f.y0, x, y, f.radiusFx);
    if (inside) scale = f.scaleBps;
  }
  return scale < SLOW_FIELD_MIN_SCALE_BPS ? SLOW_FIELD_MIN_SCALE_BPS : scale;
}
