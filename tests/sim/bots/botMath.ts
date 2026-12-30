/**
 * Pure-integer leaf math shared by the test pilots (`campaignBots`, `sector1Bots`, `humanBots`).
 *
 * Only helpers whose behaviour is the same for every pilot live here. Policy weights, dodge horizons, enemy pickers
 * and the per-bot variants (`sector1Bots` keeps its single-core `isHardpoint`) stay with the bot that owns them.
 */
import { PLAYFIELD_H_FX } from '@sim/constants';
import { absInt, maxInt } from '@sim/math/fixed';
import type { EnemySlot, PickupSlot } from '@sim/state/pools';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import { isBossCoreUid } from '@sim/systems/boss';

export const AIM_DEADZONE_FX = 640;
export const PICKUP_FALL_FX = 160;
const PICKUP_INTERCEPT_LEAD_TICKS = 6;

export function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

/** Truncated squared distance from `(px, py)` to segment `(ax, ay)-(bx, by)`. */
export function distSqPointToSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq <= 0) return apx * apx + apy * apy;
  const dot = apx * abx + apy * aby;
  if (dot <= 0) return apx * apx + apy * apy;
  if (dot >= abLenSq) {
    const bpx = px - bx;
    const bpy = py - by;
    return bpx * bpx + bpy * bpy;
  }
  const t = dot / abLenSq;
  const cx = ax + abx * t - px;
  const cy = ay + aby * t - py;
  return Math.trunc(cx * cx + cy * cy);
}

/** Stick bits steering `p` toward `(x, y)`, centred inside `deadzone`. */
export function moveTo(p: PlayerState, x: number, y: number, deadzone: number = AIM_DEADZONE_FX): number {
  let mask = 0;
  const dx = x - p.x;
  const dy = y - p.y;
  if (absInt(dx) > deadzone) mask |= dx > 0 ? INPUT_BIT.RIGHT : INPUT_BIT.LEFT;
  if (absInt(dy) > deadzone) mask |= dy > 0 ? INPUT_BIT.DOWN : INPUT_BIT.UP;
  return mask;
}

export function directionBits(dirX: number, dirY: number): number {
  return (
    (dirX < 0 ? INPUT_BIT.LEFT : 0) |
    (dirX > 0 ? INPUT_BIT.RIGHT : 0) |
    (dirY < 0 ? INPUT_BIT.UP : 0) |
    (dirY > 0 ? INPUT_BIT.DOWN : 0)
  );
}

export function canBomb(p: PlayerState): boolean {
  return p.bombs > 0 && !p.bombHolding && p.status === 'Alive';
}

export function isBossPart(e: EnemySlot): boolean {
  return e.active && e.bossPartId !== null && e.hpSub > 0;
}

/** Live, open boss part that is not one of the (possibly several) cores. */
export function isHardpoint(e: EnemySlot, world: WorldState): boolean {
  return isBossPart(e) && !isBossCoreUid(world.boss, e.uid) && e.shutterOpen;
}

export function bossActive(world: WorldState): boolean {
  const boss = world.boss;
  return boss.active && !boss.defeated && !boss.timedOut;
}

/** Nearest boss part by horizontal distance; ties prefer the lower (closer) part. */
export function nearestBossPartByX(world: WorldState, p: PlayerState, filter: (e: EnemySlot) => boolean): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestScore = Number.MAX_SAFE_INTEGER;
  for (const e of world.pools.enemies) {
    if (!filter(e)) continue;
    const score = absInt(e.x - p.x) * 4 + (PLAYFIELD_H_FX - e.y);
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}

/** Drop-bearing pickups (Power / Bomb / Retrofit Crate) worth flying for. */
export function catchablePickup(world: WorldState, p: PlayerState): PickupSlot | null {
  let best: PickupSlot | null = null;
  let bestScore = Number.MAX_SAFE_INTEGER;
  for (const pk of world.pools.pickups) {
    if (!pk.active) continue;
    if (pk.kind !== 'power' && pk.kind !== 'retrofit_crate' && pk.kind !== 'bomb') continue;
    if (pk.y < 0 || pk.y > PLAYFIELD_H_FX) continue;
    const score = (pk.kind === 'power' ? 0 : 20_000) + absInt(pk.x - p.x) * 2 + absInt(pk.y - p.y);
    if (score < bestScore) {
      bestScore = score;
      best = pk;
    }
  }
  return best;
}

export function pickupIntercept(pk: PickupSlot, minY: number): number {
  return maxInt(minY, pk.y + PICKUP_FALL_FX * PICKUP_INTERCEPT_LEAD_TICKS);
}

/** Number of set bits in a build mask. */
export function popcount(mask: number): number {
  let n = 0;
  for (let m = mask; m !== 0; m &= m - 1) n += 1;
  return n;
}
