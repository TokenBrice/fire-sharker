/**
 * Edge-latched input + per-tick pilot timers: autofire toggle, shield-charge mint,
 * weapon swap ramp (and the swap-shockwave retrofit), and the afterburner dash.
 */
import type { ContentRegistry } from '@content/types';
import { LOADOUT_FLAG } from '@content/types';
import { BPS_ONE, GAUGE_FULL, MIN_CHARGE_RECHARGE_TICKS, SWAP_RETROFIT_ICD_TICKS } from '@sim/constants';
import { DIR8_X, DIR8_Y, DIR_UP, fxMul, maxInt, scaleBps } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocHazard } from '@sim/state/pools';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';

export interface InputFrame {
  pressed: [number, number];
  held: [number, number];
}

const INPUT_MASK = 0xffff;
const DIR_MASK = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;
const SWAP_QUICKDRAW_MIN_RAMP_TICKS = 4;
const SWAP_SHOCKWAVE_TICKS = 8;
const DASH_TICKS = 10;
const DASH_SPEED_BPS = 32_000;

function activeWeaponId(p: PlayerState): string {
  return p.activeWeaponSlot === 0 ? p.loadout.primaryWeaponId : (p.loadout.secondaryWeaponId ?? p.loadout.primaryWeaponId);
}

export function stepInputAndTimers(
  world: WorldState,
  p1Input: number,
  p2Input: number,
  registry: ContentRegistry,
): InputFrame {
  const pressed: [number, number] = [0, 0];
  const held: [number, number] = [0, 0];

  for (const pilot of [0, 1] as const) {
    const p = world.players[pilot];
    const mask = (pilot === 0 ? p1Input : p2Input) & INPUT_MASK;
    const rising = mask & (~p.prevInputMask & INPUT_MASK);
    p.prevInputMask = mask;
    held[pilot] = mask;
    pressed[pilot] = rising;

    if ((rising & INPUT_BIT.AUTOFIRE_TOGGLE) !== 0) p.autofireEnabled = !p.autofireEnabled;

    p.iFrames = maxInt(0, p.iFrames - 1);
    p.capacitorLockoutTicks = maxInt(0, p.capacitorLockoutTicks - 1);
    p.swapRetrofitCooldownTicks = maxInt(0, p.swapRetrofitCooldownTicks - 1);
    p.avionicsCooldownRemaining = maxInt(0, p.avionicsCooldownRemaining - 1);
    p.fireCooldownTicks = maxInt(0, p.fireCooldownTicks - 1);
    p.droneCooldownTicks = maxInt(0, p.droneCooldownTicks - 1);

    const shieldRoom = p.status === 'Alive' && p.shieldCharges < p.loadout.maxShieldCharges;
    const capacitorOpen = p.iFrames === 0 && p.capacitorLockoutTicks === 0 && world.timeline.sectorClearGraceTicks === 0;
    if (shieldRoom && capacitorOpen) p.chargeMintCooldownTicks = maxInt(0, p.chargeMintCooldownTicks - 1);
    if (shieldRoom && p.chargeMintCooldownTicks === 0 && p.capacitorGauge >= GAUGE_FULL) {
      p.shieldCharges += 1;
      p.capacitorGauge = 0;
      if (p.shieldCharges < p.loadout.maxShieldCharges) p.chargeMintCooldownTicks = MIN_CHARGE_RECHARGE_TICKS;
      const ready = pushEvent(world.events, 'shield_ready', world.tick, p.pilot);
      if (ready !== null) {
        ready.xFx = p.x;
        ready.yFx = p.y;
      }
    }

    if (
      p.status === 'Alive' &&
      (rising & INPUT_BIT.SWAP) !== 0 &&
      p.loadout.secondaryWeaponId !== null &&
      p.swapRampTicksRemaining === 0
    ) {
      p.activeWeaponSlot = p.activeWeaponSlot === 0 ? 1 : 0;
      let ramp = p.loadout.swapRampTicks;
      if (p.retrofits.includes('rf_swap_quickdraw')) {
        const quickdraw = registry.retrofits.rf_swap_quickdraw.effect;
        ramp = quickdraw.kind === 'swap_quickdraw'
          ? maxInt(SWAP_QUICKDRAW_MIN_RAMP_TICKS, scaleBps(ramp, BPS_ONE + quickdraw.rampDeltaBps))
          : ramp;
      }
      // The initiating tick does not count down the ramp (it would otherwise lose one tick).
      p.swapRampTicksRemaining = ramp;
      p.fireCooldownTicks = maxInt(p.fireCooldownTicks, ramp);
      const e = pushEvent(world.events, 'weapon_swapped', world.tick, p.pilot);
      if (e !== null) {
        e.weapon = activeWeaponId(p);
        e.xFx = p.x;
        e.yFx = p.y;
      }
    } else if (p.swapRampTicksRemaining > 0) {
      p.swapRampTicksRemaining -= 1;
      if (
        p.swapRampTicksRemaining === 0 &&
        p.status === 'Alive' &&
        p.swapRetrofitCooldownTicks === 0 &&
        p.retrofits.includes('rf_swap_shockwave')
      ) {
        p.swapRetrofitCooldownTicks = SWAP_RETROFIT_ICD_TICKS;
        const shockwave = registry.retrofits.rf_swap_shockwave.effect;
        const index = allocHazard(world);
        if (index !== -1) {
          const h = world.pools.hazards[index];
          if (h !== undefined) {
            h.kind = 'swap_shockwave';
            h.pilot = p.pilot;
            h.x = p.x;
            h.y = p.y;
            h.radiusFx = shockwave.kind === 'swap_shockwave' ? shockwave.radiusFx : 0;
            h.damageSub = shockwave.kind === 'swap_shockwave' ? shockwave.damageSub : 0;
            h.remainingTicks = SWAP_SHOCKWAVE_TICKS;
            h.maxTicks = SWAP_SHOCKWAVE_TICKS;
          }
        }
      }
    }

    if (
      p.status === 'Alive' &&
      (rising & INPUT_BIT.ACTIVE) !== 0 &&
      p.avionicsCooldownRemaining === 0 &&
      (p.loadout.flags & LOADOUT_FLAG.AFTERBURNER_DASH) !== 0
    ) {
      const heldDir = mask & DIR_MASK;
      // No direction (neutral mask or SOCD-cancelled) dashes upward.
      const dir = (DIR8_X[heldDir] ?? 0) === 0 && (DIR8_Y[heldDir] ?? 0) === 0 ? DIR_UP : heldDir;
      const dashSpeed = scaleBps(p.loadout.moveSpeedFx, DASH_SPEED_BPS);
      p.dashTicksRemaining = DASH_TICKS;
      p.dashVx = fxMul(DIR8_X[dir] ?? 0, dashSpeed);
      p.dashVy = fxMul(DIR8_Y[dir] ?? 0, dashSpeed);
      p.avionicsCooldownRemaining = p.loadout.avionicsCooldownTicks;
      const e = pushEvent(world.events, 'avionics_activated', world.tick, p.pilot);
      if (e !== null) {
        e.xFx = p.x;
        e.yFx = p.y;
      }
    }

    // In-place compaction keeps the per-tick path allocation-free.
    let write = 0;
    for (let i = 0; i < p.beamGrazeCooldowns.length; i++) {
      const c = p.beamGrazeCooldowns[i];
      if (c !== undefined && c.expiresTick > world.tick) {
        p.beamGrazeCooldowns[write] = c;
        write += 1;
      }
    }
    p.beamGrazeCooldowns.length = write;
  }

  return { pressed, held };
}
