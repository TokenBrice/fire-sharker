/**
 * Refit v2 shared Overhaul / Module primitives (docs/archive/plans/refit-v2.md §4.3), owned by W1:
 *
 *   Focus bookkeeping — `stepFocusBookkeeping` once per tick right after player movement: `focused`,
 *                       `focusHeldTicks`, `stillTicks`, `moveDirX`, `steerBps` on every pilot.
 *   JAM               — `jamEnemy` / `jamTimerAdvances`: attack timers advance at `jamScaleBps` while jammed.
 *                       Boss turrets / hardpoints and mini-bosses take `JAM_BOSS_PART_BPS` of the duration,
 *                       cannot be extended while jammed and turn immune for `JAM_BOSS_IMMUNE_TICKS` after it
 *                       ends; boss cores are never jammed.
 *   MARK              — `markEnemy` / `isMarkedBy` (per-pilot bits with their own expiry ticks).
 *   Slow fields       — `clearSlowFields` at the start of the enemy-motion step, `pushSlowField` by producers,
 *                       `slowedVelocity` applied to standard bullets and ordnance (never bound beams).
 *
 * Pure integer sim code: zero allocation on the hot path, fixed-point helpers only.
 */
import { BPS_ONE, SYS_FLAG, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import { clampInt, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { hasSystemFlag } from '@sim/state/pilotStats';
import {
  SLOW_FIELD_MIN_SCALE_BPS,
  claimSlowField,
  enemyJammedAt,
  enemyMarkedByAt,
  type EnemySlot,
  type SlowFieldSlot,
} from '@sim/state/pools';
import { INPUT_BIT, type WorldState } from '@sim/state/world';

/** Strafe lean easing per tick (`steerBps` moves 800 bps toward its target every tick). */
export const STEER_EASE_BPS_PER_TICK = 800;
export const STEER_MAX_BPS = 10_000;
/** Boss turrets / hardpoints / mini-bosses keep 37.5% of a JAM's duration. */
export const JAM_BOSS_PART_BPS = 3_750;
/** Boss turrets / hardpoints / mini-bosses ignore new jams for 2 s after a jam ends. */
export const JAM_BOSS_IMMUNE_TICKS = 120;

/* ------------------------------------------------------------------ */
/* Focus / movement bookkeeping                                        */
/* ------------------------------------------------------------------ */

function easeToward(value: number, target: number, step: number): number {
  if (value < target) return minInt(target, value + step);
  if (value > target) return maxInt(target, value - step);
  return value;
}

/**
 * Once per tick after movement (`step.ts`): weapon Focus includes any Flywheel coast; `focusHeldTicks`
 * counts consecutive focused ticks; `stillTicks` counts consecutive Alive ticks without positional change
 * (never during the takeoff rollout);
 * `moveDirX` follows horizontal input; `steerBps` eases toward `±10_000` by 800/tick while unfocused and
 * steering horizontally, and back toward 0 at the same rate otherwise.
 */
export function stepFocusBookkeeping(world: WorldState, held: readonly [number, number]): void {
  for (const p of world.players) {
    const alive = p.active && p.status === 'Alive';
    const input = alive ? held[p.pilot] : 0;
    const left = (input & INPUT_BIT.LEFT) !== 0;
    const right = (input & INPUT_BIT.RIGHT) !== 0;
    p.moveDirX = left === right ? 0 : left ? -1 : 1;
    const physicalFocus = alive && (input & INPUT_BIT.FOCUS) !== 0;
    const hasFlywheel = alive && hasSystemFlag(p, SYS_FLAG.FLYWHEEL);
    if (!hasFlywheel) {
      p.focusPhysicalStreakTicks = 0;
      p.focusCoastTicks = 0;
      p.focused = physicalFocus;
    } else if (physicalFocus) {
      p.focusPhysicalStreakTicks += 1;
      p.focusCoastTicks = 0;
      p.focused = true;
    } else {
      // The release tick consumes the first coast tick. Repressing must qualify anew.
      if (p.focusPhysicalStreakTicks >= SYSTEM_MODULE_PARAMS.flywheelQualifyTicks) {
        p.focusCoastTicks = SYSTEM_MODULE_PARAMS.flywheelCoastTicks;
      }
      p.focusPhysicalStreakTicks = 0;
      p.focused = p.focusCoastTicks > 0;
      if (p.focused) p.focusCoastTicks -= 1;
    }
    p.focusHeldTicks = p.focused ? p.focusHeldTicks + 1 : 0;
    const still = alive && world.timeline.takeoffTicksRemaining === 0 && p.x === p.prevX && p.y === p.prevY;
    p.stillTicks = still ? p.stillTicks + 1 : 0;
    const target = !p.focused && p.moveDirX !== 0 ? p.moveDirX * STEER_MAX_BPS : 0;
    p.steerBps = clampInt(easeToward(p.steerBps, target, STEER_EASE_BPS_PER_TICK), -STEER_MAX_BPS, STEER_MAX_BPS);
  }
}

/* ------------------------------------------------------------------ */
/* JAM                                                                 */
/* ------------------------------------------------------------------ */

function isBossCore(world: WorldState, e: EnemySlot): boolean {
  const boss = world.boss;
  if (e.bossPartId === null) return false;
  if (boss.coreUids.length > 0) return boss.coreUids.includes(e.uid);
  return e.uid === boss.coreUid;
}

/** Boss turrets / hardpoints and mini-bosses follow the reduced-duration + immunity rule. */
export function isJamBossPart(e: EnemySlot): boolean {
  return e.bossPartId !== null || e.isMiniBoss;
}

/**
 * Jams `e` for `ticks` at `scaleBps` (0 = attack timers frozen, 5_000 = half rate). A live jam is refreshed
 * (latest expiry wins) and keeps the lowest scale. Boss turrets / hardpoints / mini-bosses get
 * `JAM_BOSS_PART_BPS` of the duration, are never extended while jammed (only their scale can drop) and turn
 * immune for `JAM_BOSS_IMMUNE_TICKS` after the jam ends. Boss cores are never jammed. Returns true when the
 * jam took (or lowered the scale of a live jam).
 */
export function jamEnemy(world: WorldState, e: EnemySlot, ticks: number, jamScaleBps: number): boolean {
  if (!e.active || e.hpSub <= 0 || ticks <= 0 || isBossCore(world, e)) return false;
  const tick = world.tick;
  const scale = clampInt(jamScaleBps, 0, BPS_ONE);
  const jammed = enemyJammedAt(e, tick);
  if (isJamBossPart(e)) {
    if (jammed) {
      if (scale >= e.jamScaleBps) return false;
      e.jamScaleBps = scale;
      return true;
    }
    if (tick < e.jamImmuneUntilTick) return false;
    e.jamUntilTick = tick + maxInt(1, scaleBps(ticks, JAM_BOSS_PART_BPS));
    e.jamScaleBps = scale;
    e.jamImmuneUntilTick = e.jamUntilTick + JAM_BOSS_IMMUNE_TICKS;
    return true;
  }
  e.jamUntilTick = jammed ? maxInt(e.jamUntilTick, tick + ticks) : tick + ticks;
  e.jamScaleBps = jammed ? minInt(e.jamScaleBps, scale) : scale;
  return true;
}

/**
 * True when `e`'s attack timers advance this tick. Unjammed: always. Jammed: at `jamScaleBps` of the normal
 * rate, spread exactly over ticks (`⌊(t+1)·s⌋ − ⌊t·s⌋`), so 0 freezes and 5_000 advances every other tick.
 * Beams already in flight are bullets and are never touched.
 */
export function jamTimerAdvances(world: WorldState, e: EnemySlot): boolean {
  if (!enemyJammedAt(e, world.tick)) return true;
  const s = e.jamScaleBps;
  if (s <= 0) return false;
  if (s >= BPS_ONE) return true;
  const t = world.tick;
  return scaleBps(t + 1, s) !== scaleBps(t, s);
}

/* ------------------------------------------------------------------ */
/* MARK                                                                */
/* ------------------------------------------------------------------ */

/** Marks `e` for `pilot` for `ticks` (the later expiry wins). */
export function markEnemy(world: WorldState, e: EnemySlot, pilot: 0 | 1, ticks: number): void {
  if (!e.active || e.hpSub <= 0 || ticks <= 0) return;
  const until = world.tick + ticks;
  const live = enemyMarkedByAt(e, pilot, world.tick);
  e.markMask |= 1 << pilot;
  if (pilot === 0) e.markUntilTick0 = live ? maxInt(e.markUntilTick0, until) : until;
  else e.markUntilTick1 = live ? maxInt(e.markUntilTick1, until) : until;
}

/** True while `e` carries a live MARK from `pilot`. */
export function isMarkedBy(world: WorldState, e: EnemySlot, pilot: 0 | 1): boolean {
  return enemyMarkedByAt(e, pilot, world.tick);
}

/* ------------------------------------------------------------------ */
/* Slow fields                                                         */
/* ------------------------------------------------------------------ */

/** Frees every slow field (start of the enemy-motion step; producers re-register from live state). */
export function clearSlowFields(world: WorldState): void {
  const fields = world.slowFields;
  for (let i = 0; i < fields.length; i++) (fields[i] as SlowFieldSlot).active = false;
}

/**
 * Registers one slow field for this tick: `kind` 0 = circle of `radiusFx` around (`x0`, `y0`), 1 = segment
 * (`x0`, `y0`) → (`x1`, `y1`) of half-width `radiusFx`. `fieldScaleBps` is floored at `SLOW_FIELD_MIN_SCALE_BPS`.
 * Returns false when all 8 slots are already live this tick (the field is dropped deterministically).
 */
export function pushSlowField(
  world: WorldState,
  kind: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radiusFx: number,
  fieldScaleBps: number,
  ownerPilot: number,
): boolean {
  const f = claimSlowField(world.slowFields);
  if (f === null) return false;
  f.active = true;
  f.kind = kind;
  f.x0 = x0;
  f.y0 = y0;
  f.x1 = x1;
  f.y1 = y1;
  f.radiusFx = radiusFx;
  f.scaleBps = clampInt(fieldScaleBps, SLOW_FIELD_MIN_SCALE_BPS, BPS_ONE);
  f.ownerPilot = ownerPilot;
  return true;
}
