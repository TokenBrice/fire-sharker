/**
 * Spatial, target and held-ordnance queries shared by the tick systems.
 *
 * Leaf module: it imports no sibling `src/sim/systems/*` file, so every system (the weapon handlers included) can use it
 * without closing a value cycle. Bullet scans go through `nextLiveBullet`.
 */
import { absInt, clampInt, fxSegmentHitsCircle, fxWithinRadius, maxInt, minInt } from '@sim/math/fixed';
import { enemyIntangible, freeSlot, nextLiveBullet, type EnemySlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';

/**
 * True when the circle (`cx`, `cy`, `r`) touches the segment (`x0`, `y0`)–(`x1`, `y1`): an AABB rejection before the
 * exact BigInt swept test.
 */
export { segmentFieldCovers as segmentNearCircle } from '@sim/state/pools';

/** Nearest Alive pilot to (`x`, `y`); an exact tie goes to P1. */
export function nearestAlivePilot(world: WorldState, x: number, y: number): PlayerState | null {
  let best: PlayerState | null = null;
  let bestDistSq = 0;
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    const dx = p.x - x;
    const dy = p.y - y;
    const distSq = dx * dx + dy * dy;
    if (best === null || distSq < bestDistSq) {
      best = p;
      bestDistSq = distSq;
    }
  }
  return best;
}

/** The live enemy or boss part `uid` (`null` when it is gone, at 0 HP or `uid` is negative). */
export function findLiveEnemyByUid(world: WorldState, uid: number): EnemySlot | null {
  if (uid < 0) return null;
  for (const e of world.pools.enemies) {
    if (e.active && e.uid === uid && e.hpSub > 0) return e;
  }
  return null;
}

/**
 * True for a live non-boss unit a weapon may target. A unit still sliding in on its spawn lead-in, intangible
 * (submerged / phased) or behind a closed shutter is not one.
 */
export function isNonBossTarget(e: Readonly<EnemySlot>): boolean {
  return e.active && e.hpSub > 0 && e.bossPartId === null && e.shutterOpen && e.leadInTicks === 0 && !enemyIntangible(e);
}

/** Circle vs axis-aligned box overlap (touching counts). */
export function circleHitsBox(px: number, py: number, cx: number, cy: number, halfW: number, halfH: number, radiusFx: number): boolean {
  const nx = clampInt(px, cx - halfW, cx + halfW);
  const ny = clampInt(py, cy - halfH, cy + halfH);
  return fxWithinRadius(px, py, nx, ny, radiusFx);
}

/**
 * Exact closed-segment vs axis-aligned box test (Liang–Barsky slabs in integer arithmetic; touching counts).
 * On each axis the admissible `t` (0..1) is the fraction interval `[lo / |d|, hi / |d|]`; two such intervals overlap
 * iff `loX · |dy| <= hiY · |dx|` and `loY · |dx| <= hiX · |dy|` (every term is non-negative).
 */
export function segmentHitsBox(x0: number, y0: number, x1: number, y1: number, xmin: number, ymin: number, xmax: number, ymax: number): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const adx = absInt(dx);
  const ady = absInt(dy);
  const loX = maxInt(0, dx > 0 ? xmin - x0 : x0 - xmax);
  const hiX = minInt(adx, dx > 0 ? xmax - x0 : x0 - xmin);
  const loY = maxInt(0, dy > 0 ? ymin - y0 : y0 - ymax);
  const hiY = minInt(ady, dy > 0 ? ymax - y0 : y0 - ymin);
  if (loX > hiX || loY > hiY) return false;
  return loX * ady <= hiY * adx && loY * adx <= hiX * ady;
}

/**
 * Exact swept circle vs axis-aligned box: `distance(segment, box) <= radiusFx`. The box grown by a radius is the union
 * of the box widened in x, the box widened in y and one circle per corner, so a path that passes a corner outside the
 * radius never counts (a plain inflated box would).
 */
export function segmentHitsRoundedBox(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, halfW: number, halfH: number, radiusFx: number): boolean {
  const x0 = cx - halfW;
  const x1 = cx + halfW;
  const y0 = cy - halfH;
  const y1 = cy + halfH;
  const r = radiusFx;
  if (!segmentHitsBox(ax, ay, bx, by, x0 - r, y0 - r, x1 + r, y1 + r)) return false;
  return (
    segmentHitsBox(ax, ay, bx, by, x0 - r, y0, x1 + r, y1) ||
    segmentHitsBox(ax, ay, bx, by, x0, y0 - r, x1, y1 + r) ||
    fxSegmentHitsCircle(ax, ay, bx, by, x0, y0, r) ||
    fxSegmentHitsCircle(ax, ay, bx, by, x1, y0, r) ||
    fxSegmentHitsCircle(ax, ay, bx, by, x1, y1, r) ||
    fxSegmentHitsCircle(ax, ay, bx, by, x0, y1, r)
  );
}

/** Frees every claw-held mine `holderUid` still carries, so a retired or swapped-out holder never leaves a live one behind. */
export function retireHeldOrdnanceOf(world: WorldState, holderUid: number): void {
  const bullets = world.pools.enemyBullets;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    if (bullets[i]!.heldByEnemyUid === holderUid) freeSlot(bullets, i);
  }
}
