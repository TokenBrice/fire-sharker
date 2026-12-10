/**
 * Edge-latched input + per-tick pilot timers: autofire toggle, shield-charge mint
 * (`effectiveMinRechargeTicks` floor), chill decay, and the ACTIVE module dispatch
 * (`dispatchActiveModule`: the held Active decides what ACTIVE does; the Point-Defense drone
 * fires from the weapon step). Weapon swap is retired with secondary weapons; `INPUT_BIT.SWAP`
 * keeps its bit position unused.
 */
import { GAUGE_FULL, SYS_FLAG, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import { DIR8_X, DIR8_Y, DIR_UP, fxMul, maxInt, scaleBps } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { effectiveMaxShieldCharges, effectiveMinRechargeTicks, hasSystemFlag } from '@sim/state/pilotStats';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';

export interface InputFrame {
  pressed: [number, number];
  held: [number, number];
}

const INPUT_MASK = 0xffff;
const DIR_MASK = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;

/** Starts an Afterburner dash toward the held direction (no direction dashes upward); 0 i-frames. */
function startAfterburnerDash(world: WorldState, p: PlayerState, mask: number): void {
  const heldDir = mask & DIR_MASK;
  const dir = (DIR8_X[heldDir] ?? 0) === 0 && (DIR8_Y[heldDir] ?? 0) === 0 ? DIR_UP : heldDir;
  const dashSpeed = scaleBps(p.combatStats.moveSpeedFx, SYSTEM_MODULE_PARAMS.afterburnerDashSpeedBps);
  p.dashTicksRemaining = SYSTEM_MODULE_PARAMS.afterburnerDashTicks;
  p.dashVx = fxMul(DIR8_X[dir] ?? 0, dashSpeed);
  p.dashVy = fxMul(DIR8_Y[dir] ?? 0, dashSpeed);
  p.activeCooldownTicks = SYSTEM_MODULE_PARAMS.afterburnerCooldownTicks;
  const e = pushEvent(world.events, 'avionics_activated', world.tick, p.pilot);
  if (e !== null) {
    e.kind = 'afterburner';
    e.xFx = p.x;
    e.yFx = p.y;
  }
}

/**
 * Single ACTIVE-button dispatch point (≤ 1 Active per pilot, so exactly one branch can match). Afterburner dashes;
 * Phantom Echo, Stasis Field and Hijack Tether are inert until their Refit v2 W2 mechanics land here.
 * `rising` / `mask` are this tick's edge and held inputs; callers gate on Alive, cooldown and victory grace.
 */
function dispatchActiveModule(world: WorldState, p: PlayerState, rising: number, mask: number): void {
  if ((rising & INPUT_BIT.ACTIVE) === 0 || p.activeCooldownTicks !== 0) return;
  if (hasSystemFlag(p, SYS_FLAG.AFTERBURNER_DASH)) startAfterburnerDash(world, p, mask);
}

/**
 * v0.8 R2: latches rising-edge inputs pressed during a hit-stop freeze so a tap-and-release strictly
 * inside `hitStopTicks > 0` fires on the first live tick without double-firing buttons held from before the freeze.
 */
export function latchHitStopInputs(world: WorldState, p1Input: number, p2Input: number): void {
  const takeoffLocked = world.timeline.takeoffTicksRemaining > 0;
  for (const pilot of [0, 1] as const) {
    const p = world.players[pilot];
    const mask = (pilot === 0 ? p1Input : p2Input) & INPUT_MASK;
    if (!takeoffLocked) {
      const newlyPressed = mask & (~p.prevInputMask & INPUT_MASK);
      p.hitStopLatchedInputMask |= newlyPressed;
    }
    p.prevInputMask = mask;
  }
}

export function stepInputAndTimers(world: WorldState, p1Input: number, p2Input: number): InputFrame {
  const pressed: [number, number] = [0, 0];
  const held: [number, number] = [0, 0];
  const takeoffLocked = world.timeline.takeoffTicksRemaining > 0;
  const inBossVictoryGrace =
    world.timeline.sectorClearInvuln &&
    !world.boss.timedOut &&
    (world.boss.defeated || world.boss.bossId === null);

  for (const pilot of [0, 1] as const) {
    const p = world.players[pilot];
    const mask = (pilot === 0 ? p1Input : p2Input) & INPUT_MASK;
    const rising = takeoffLocked ? 0 : (mask & (~p.prevInputMask & INPUT_MASK)) | (p.hitStopLatchedInputMask & INPUT_MASK);
    p.prevInputMask = mask;
    p.hitStopLatchedInputMask = 0;
    held[pilot] = takeoffLocked ? 0 : mask;
    pressed[pilot] = rising;

    if ((rising & INPUT_BIT.AUTOFIRE_TOGGLE) !== 0) p.autofireEnabled = !p.autofireEnabled;

    p.iFrames = maxInt(0, p.iFrames - 1);
    p.capacitorLockoutTicks = maxInt(0, p.capacitorLockoutTicks - 1);
    p.activeCooldownTicks = maxInt(0, p.activeCooldownTicks - 1);
    p.fireCooldownTicks = maxInt(0, p.fireCooldownTicks - 1);
    p.droneCooldownTicks = maxInt(0, p.droneCooldownTicks - 1);
    if (p.chillTicks > 0) {
      p.chillTicks = maxInt(0, p.chillTicks - 1);
      if (p.chillTicks === 0) p.chillCdAccumBps = 0;
    }

    // Shield mint: a non-max mint re-arms the recharge floor (`2_400`).
    const minRechargeTicks = effectiveMinRechargeTicks(p);
    const shieldRoom = p.status === 'Alive' && p.shieldCharges < effectiveMaxShieldCharges(p);
    const capacitorOpen = p.iFrames === 0 && p.capacitorLockoutTicks === 0 && world.timeline.sectorClearGraceTicks === 0;
    if (shieldRoom && capacitorOpen) p.chargeMintCooldownTicks = maxInt(0, p.chargeMintCooldownTicks - 1);
    if (shieldRoom && p.chargeMintCooldownTicks === 0 && p.capacitorGauge >= GAUGE_FULL) {
      p.shieldCharges += 1;
      p.capacitorGauge = 0;
      if (p.shieldCharges < effectiveMaxShieldCharges(p)) p.chargeMintCooldownTicks = minRechargeTicks;
      const ready = pushEvent(world.events, 'shield_ready', world.tick, p.pilot);
      if (ready !== null) {
        ready.xFx = p.x;
        ready.yFx = p.y;
      }
    }

    // ACTIVE button: the held Active Module (Afterburner: 12t dash at 2.6x speed, 120t cooldown, 0 i-frames).
    if (!inBossVictoryGrace && p.status === 'Alive') dispatchActiveModule(world, p, rising, mask);
  }

  return { pressed, held };
}
