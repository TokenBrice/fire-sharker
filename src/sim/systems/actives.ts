/**
 * Refit v2 Active Modules (docs/plans/refit-v2.md §5): the single ACTIVE-button dispatch point plus the per-tick
 * upkeep of the three W2 Actives. At most one Active is equipped, so exactly one branch can match.
 *
 *   Afterburner   — tap: 12t dash at 2.6× speed, 120t cooldown, 0 i-frames.
 *   Phantom Echo  — tap: a 180t hologram at the tap point. `weapons.ts` fires the weapon from it and the decoy seam
 *                   in `enemies.ts` aims non-boss `'aimed'` volleys at the nearer echo. It cannot be hit. 480t
 *                   cooldown from the tap.
 *   Stasis Field  — hold: the gauge (thirds of a tick, 360 = 120t) drains 3 per held tick and refills 1 per released
 *                   tick; a hold needs 90 (30t) to start. While live a 56 px circle slow field (40% speed) rides on
 *                   the pilot (`pushActiveSlowFields`); grazes inside it pay 2×, the partner's too (`stasisGrazeMultAt`).
 *   Hijack Tether — tap: captures the nearest light non-boss air craft within 80 px as an ordinary kill and flies it
 *                   as a wingman (`stepHijackWingmen` in `combat.ts`: 360t escort fire at non-boss targets, then a
 *                   straight-up ram whose boss-part hit goes through the bomb cap, D-073). 420t cooldown from the
 *                   capture; a tap with no target costs nothing.
 *
 * No Active grants i-frames (D-049) or erases bullets (D-070). Pure integer sim code, fixed-point helpers only.
 */
import { BOSS_RESERVED_SLOTS, PLAYFIELD_H_FX, PLAYFIELD_W_FX, SYS_FLAG, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import { DIR8_X, DIR8_Y, DIR_UP, fxDistSq, fxMul, fxWithinRadius, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { hasSystemFlag } from '@sim/state/pilotStats';
import { SLOW_FIELD_KIND, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import { jamEnemy, pushSlowField } from './overhaulCore';

const DIR_MASK = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;
/** First escort volley waits until the wingman has had a moment to swing into its slot. */
const WINGMAN_FIRST_VOLLEY_TICKS = 10;

/* ------------------------------------------------------------------ */
/* Dispatch                                                            */
/* ------------------------------------------------------------------ */

/** Starts an Afterburner dash toward the held direction (no direction dashes upward); 0 i-frames. */
function startAfterburnerDash(world: WorldState, p: PlayerState, mask: number): void {
  const heldDir = mask & DIR_MASK;
  const dir = (DIR8_X[heldDir] ?? 0) === 0 && (DIR8_Y[heldDir] ?? 0) === 0 ? DIR_UP : heldDir;
  const dashSpeed = scaleBps(p.combatStats.moveSpeedFx, SYSTEM_MODULE_PARAMS.afterburnerDashSpeedBps);
  p.dashTicksRemaining = SYSTEM_MODULE_PARAMS.afterburnerDashTicks;
  p.dashVx = fxMul(DIR8_X[dir] ?? 0, dashSpeed);
  p.dashVy = fxMul(DIR8_Y[dir] ?? 0, dashSpeed);
  p.activeCooldownTicks = SYSTEM_MODULE_PARAMS.afterburnerCooldownTicks;
  emitActive(world, p, 'afterburner', p.x, p.y);
}

function emitActive(world: WorldState, p: PlayerState, kind: string, x: number, y: number): void {
  const e = pushEvent(world.events, 'avionics_activated', world.tick, p.pilot);
  if (e === null) return;
  e.kind = kind;
  e.xFx = x;
  e.yFx = y;
}

/** Phantom Echo tap: plants the hologram at the plane (refreshes a live one) and starts the 480t cooldown. */
function startPhantomEcho(world: WorldState, p: PlayerState): void {
  p.echoX = p.x;
  p.echoY = p.y;
  p.echoTicks = SYSTEM_MODULE_PARAMS.echoTicks;
  p.echoCooldownTicks = SYSTEM_MODULE_PARAMS.echoCooldownTicks;
  emitActive(world, p, 'echo', p.x, p.y);
}

/**
 * Stasis Field gauge for one tick: a hold drains it (a fresh hold needs `stasisGaugeStart`), a release refills it.
 * `holding` is false for a pilot who cannot act this tick, which drops the bubble.
 */
function stepStasisGauge(world: WorldState, p: PlayerState, holding: boolean): void {
  const prm = SYSTEM_MODULE_PARAMS;
  const wasActive = p.stasisActive;
  if (holding && p.stasisGauge >= (wasActive ? prm.stasisDrainPerTick : prm.stasisGaugeStart)) {
    p.stasisActive = true;
    p.stasisGauge -= prm.stasisDrainPerTick;
    if (!wasActive) emitActive(world, p, 'stasis', p.x, p.y);
    return;
  }
  p.stasisActive = false;
  if (!holding) p.stasisGauge = minInt(prm.stasisGaugeMax, p.stasisGauge + 1);
}

/**
 * Hijack eligibility: a live, on-screen, non-boss air craft (boss drone adds included) whose max HP is ≤ 200, that is
 * not a mini-boss, not a welded mount and carries no guaranteed drop or medals (blimps, Zeppelins and every other
 * drop carrier ride on `guaranteedDrop` / `medalCount`).
 */
export function isHijackTarget(e: EnemySlot): boolean {
  return (
    e.active &&
    e.hpSub > 0 &&
    e.leadInTicks === 0 &&
    e.bossPartId === null &&
    e.layer === 'air' &&
    !e.isMiniBoss &&
    e.parentEnemyUid < 0 &&
    e.guaranteedDrop === null &&
    e.medalCount === 0 &&
    maxInt(e.maxHpSub, e.hpSub) <= SYSTEM_MODULE_PARAMS.hijackMaxHpSub &&
    e.x >= 0 &&
    e.x <= PLAYFIELD_W_FX &&
    e.y >= 0 &&
    e.y <= PLAYFIELD_H_FX
  );
}

/** Nearest Hijack target within `hijackRangeFx` of the plane (lowest slot wins ties), or null. */
export function findHijackTarget(world: WorldState, p: PlayerState): EnemySlot | null {
  const enemies = world.pools.enemies;
  const range = SYSTEM_MODULE_PARAMS.hijackRangeFx;
  let best: EnemySlot | null = null;
  let bestDistSq = 0;
  for (let i = BOSS_RESERVED_SLOTS; i < enemies.length; i++) {
    const e = enemies[i] as EnemySlot;
    if (!isHijackTarget(e) || !fxWithinRadius(p.x, p.y, e.x, e.y, range)) continue;
    const distSq = fxDistSq(e.x - p.x, e.y - p.y);
    if (best === null || distSq < bestDistSq) {
      best = e;
      bestDistSq = distSq;
    }
  }
  return best;
}

/**
 * Hijack Tether tap: the captured craft dies through the normal kill path this tick (score, Capacitor, drops and
 * debrief counters settle in Step 9; it is jammed for its last tick so it cannot fire), and re-appears at its
 * position as this pilot's wingman. A tap with no target (or with a wingman still flying) costs nothing.
 */
function startHijack(world: WorldState, p: PlayerState): void {
  if (p.wingmanActive) return;
  const target = findHijackTarget(world, p);
  if (target === null) return;
  jamEnemy(world, target, 1, 0);
  p.wingmanActive = true;
  p.wingmanEnemyId = target.enemyId ?? '';
  p.wingmanX = target.x;
  p.wingmanY = target.y;
  p.wingmanPhase = 0;
  p.wingmanTicks = SYSTEM_MODULE_PARAMS.hijackEscortTicks;
  p.wingmanFireTimer = WINGMAN_FIRST_VOLLEY_TICKS;
  p.hijackCooldownTicks = SYSTEM_MODULE_PARAMS.hijackCooldownTicks;
  const e = pushEvent(world.events, 'avionics_activated', world.tick, p.pilot);
  if (e !== null) {
    e.kind = 'hijack';
    e.fromXFx = p.x;
    e.fromYFx = p.y;
    e.xFx = target.x;
    e.yFx = target.y;
  }
  // An ordinary kill credited to this pilot (score, Capacitor, drops and revenge rules settle in Step 9).
  target.hpSub = 0;
  target.lastHitSource = 'shot';
  target.lastHitPilot = p.pilot;
  p.stats.kills += 1;
}

/**
 * Single ACTIVE-button dispatch point, run every tick for every active pilot after its timers tick down. `rising` /
 * `mask` are this tick's edge and held inputs, already zeroed by the caller for a pilot who cannot act (not Alive,
 * boss victory grace, takeoff roll). Taps start Afterburner / Phantom Echo / Hijack Tether; a hold drives Stasis Field.
 */
export function dispatchActiveModule(world: WorldState, p: PlayerState, rising: number, mask: number): void {
  if (hasSystemFlag(p, SYS_FLAG.STASIS_FIELD)) {
    stepStasisGauge(world, p, (mask & INPUT_BIT.ACTIVE) !== 0);
    return;
  }
  p.stasisActive = false;
  if ((rising & INPUT_BIT.ACTIVE) === 0) return;
  if (hasSystemFlag(p, SYS_FLAG.AFTERBURNER_DASH)) {
    if (p.activeCooldownTicks === 0) startAfterburnerDash(world, p, mask);
  } else if (hasSystemFlag(p, SYS_FLAG.PHANTOM_ECHO)) {
    if (p.echoCooldownTicks === 0) startPhantomEcho(world, p);
  } else if (hasSystemFlag(p, SYS_FLAG.HIJACK_TETHER)) {
    if (p.hijackCooldownTicks === 0) startHijack(world, p);
  }
}

/** Per-tick Active timers (Step 1, before dispatch). The echo only lives while its pilot is Alive. */
export function tickActiveTimers(p: PlayerState): void {
  p.echoTicks = p.status === 'Alive' ? maxInt(0, p.echoTicks - 1) : 0;
  p.echoCooldownTicks = maxInt(0, p.echoCooldownTicks - 1);
  p.hijackCooldownTicks = maxInt(0, p.hijackCooldownTicks - 1);
}

/* ------------------------------------------------------------------ */
/* Stasis Field                                                        */
/* ------------------------------------------------------------------ */

/**
 * Registers every live Stasis bubble as a circle slow field on its pilot for this tick. Called right after the fields
 * are cleared in the enemy-motion step, so bubbles claim slots before any Overhaul producer.
 */
export function pushActiveSlowFields(world: WorldState): void {
  const prm = SYSTEM_MODULE_PARAMS;
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive' || !p.stasisActive) continue;
    pushSlowField(world, SLOW_FIELD_KIND.CIRCLE, p.x, p.y, p.x, p.y, prm.stasisRadiusFx, prm.stasisScaleBps, p.pilot);
  }
}

/**
 * Graze pay multiplier for a bullet at (`x`, `y`): 2× inside any live Stasis bubble (either pilot's, so a bubble
 * shelters its partner too), else 1.
 */
export function stasisGrazeMultAt(world: WorldState, x: number, y: number): number {
  const prm = SYSTEM_MODULE_PARAMS;
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive' || !p.stasisActive) continue;
    if (fxWithinRadius(p.x, p.y, x, y, prm.stasisRadiusFx)) return prm.stasisGrazeMult;
  }
  return 1;
}
