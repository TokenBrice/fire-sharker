/**
 * Edge-latched input + per-tick pilot timers: autofire toggle, shield-charge mint
 * (`effectiveMinRechargeTicks` floor), chill decay, and the ACTIVE module dispatch
 * (`dispatchActiveModule` in `actives.ts`: the held Active decides what an ACTIVE tap does; the
 * Point-Defense drone fires from the weapon step). Weapon swap is retired with secondary weapons;
 * `INPUT_BIT.SWAP` keeps its bit position unused.
 */
import { GAUGE_FULL } from '@sim/constants';
import { maxInt } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { effectiveMaxShieldCharges, effectiveMinRechargeTicks } from '@sim/state/pilotStats';
import { INPUT_BIT, type WorldState } from '@sim/state/world';
import { dispatchActiveModule, tickActiveTimers } from './actives';

export interface InputFrame {
  pressed: [number, number];
  held: [number, number];
}

const INPUT_MASK = 0xffff;
const DIR_MASK = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;
/**
 * Reserved bit of `hitStopLatchedInputMask` (no `INPUT_BIT` uses it): the latched direction bits were sampled with an
 * ACTIVE edge, so an empty direction means "neutral", not "nothing latched".
 */
const LATCH_ACTIVE_DIR_VALID = 1 << 15;
/** Latch bits that describe the ACTIVE tap's direction and never count as button edges. */
const LATCH_DIR_BITS = DIR_MASK | LATCH_ACTIVE_DIR_VALID;

/** Zero-alloc scratch returned by `stepInputAndTimers` (single-tick synchronous use; never held across ticks). */
const INPUT_FRAME_SCRATCH: InputFrame = {
  pressed: [0, 0],
  held: [0, 0],
};

/**
 * v0.8 R2: latches rising-edge inputs pressed during a hit-stop freeze so a tap-and-release strictly
 * inside `hitStopTicks > 0` fires on the first live tick without double-firing buttons held from before the freeze.
 */
export function latchHitStopInputs(world: WorldState, p1Input: number, p2Input: number): void {
  const takeoffLocked = world.timeline.takeoffTicksRemaining > 0;
  for (let i = 0; i < 2; i++) {
    const pilot = i as 0 | 1;
    const p = world.players[pilot];
    const mask = (pilot === 0 ? p1Input : p2Input) & INPUT_MASK;
    if (!takeoffLocked) {
      const newlyPressed = mask & (~p.prevInputMask & INPUT_MASK);
      // Sample direction with the ACTIVE edge, including directions held before the freeze.
      p.hitStopLatchedInputMask |= newlyPressed & ~LATCH_DIR_BITS;
      if ((newlyPressed & INPUT_BIT.ACTIVE) !== 0) {
        p.hitStopLatchedInputMask = (p.hitStopLatchedInputMask & ~LATCH_DIR_BITS) | LATCH_ACTIVE_DIR_VALID | (mask & DIR_MASK);
      }
    }
    p.prevInputMask = mask;
  }
}

export function stepInputAndTimers(world: WorldState, p1Input: number, p2Input: number): InputFrame {
  const pressed = INPUT_FRAME_SCRATCH.pressed;
  const held = INPUT_FRAME_SCRATCH.held;
  pressed[0] = 0;
  pressed[1] = 0;
  held[0] = 0;
  held[1] = 0;
  const takeoffLocked = world.timeline.takeoffTicksRemaining > 0;
  const inBossVictoryGrace =
    world.timeline.sectorClearInvuln &&
    !world.boss.timedOut &&
    (world.boss.defeated || world.boss.bossId === null);

  for (let i = 0; i < 2; i++) {
    const pilot = i as 0 | 1;
    const p = world.players[pilot];
    const mask = (pilot === 0 ? p1Input : p2Input) & INPUT_MASK;
    const latched = p.hitStopLatchedInputMask & INPUT_MASK;
    const rising = takeoffLocked ? 0 : (mask & (~p.prevInputMask & INPUT_MASK)) | (latched & ~LATCH_DIR_BITS);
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

    // ACTIVE button: the fitted Active Module (all tap-once: Afterburner / Phantom Echo / Stasis Field / Hijack Tether).
    tickActiveTimers(p);
    const canAct = !takeoffLocked && !inBossVictoryGrace && p.status === 'Alive';
    const activeMask = (latched & LATCH_ACTIVE_DIR_VALID) === 0 ? mask : (mask & ~DIR_MASK) | (latched & DIR_MASK);
    if (p.active) dispatchActiveModule(world, p, canAct ? rising : 0, canAct ? activeMask : 0);
  }

  return INPUT_FRAME_SCRATCH;
}
