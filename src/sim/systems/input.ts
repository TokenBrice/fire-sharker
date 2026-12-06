/**
 * Edge-latched input + per-tick pilot timers: autofire toggle, shield-charge mint,
 * Tempest Capacitor post-lockout refill, chill decay, weapon swap ramp (sharing
 * SWAP_RETROFIT_ICD_TICKS across Quickdraw Shockwave, Hyper-Resonance & Barrage Protocol),
 * and active Avionics / opt-in Aegis Afterburner Thrusters dispatch.
 */
import { getActiveBoonValue, hasActiveBoon, hasActiveHammer } from '@content/boons';
import type { ContentRegistry, WeaponId } from '@content/types';
import { LOADOUT_FLAG, MASTERY_FLAG } from '@content/types';
import { BPS_ONE, GAUGE_FULL, PILOT_SENTINEL_ID, SWAP_RETROFIT_ICD_TICKS } from '@sim/constants';
import { DIR8_X, DIR8_Y, DIR_UP, fxMul, fxWithinRadius, maxInt, scaleBps } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocHazard } from '@sim/state/pools';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import { creditCapacitor } from './capacitor';
import { mirrorMinChargeRechargeTicks } from './progression';
import { spawnBarrageProtocolSalvo } from './weapons';

export interface InputFrame {
  pressed: [number, number];
  held: [number, number];
}

const INPUT_MASK = 0xffff;
const DIR_MASK = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;
/** Hard floor >= 6t (max weapon fire cooldown) so swapping can never cancel weapon cooldowns. */
export const SWAP_RAMP_MIN_TICKS = 6;
/** Mastery horizontal swap-ramp trim (-3t, clamped >= 6t). */
const MASTERY_SWAP_RAMP_TRIM_TICKS = 3;
const SWAP_SHOCKWAVE_TICKS = 8;
const QUICKDRAW_SHOCKWAVE_RADIUS_FX = 14_336; // 56 px
const QUICKDRAW_SURGE_TICKS = 120;
/** Negative sentinel in `beamGrazeCooldowns` tracking Quickdraw Shockwave's brief damage surge. */
export const QUICKDRAW_SURGE_SENTINEL_ID = PILOT_SENTINEL_ID.QUICKDRAW_SURGE;
/** Volt x Aegis Tempest Capacitor post-lockout credit (+25% of GAUGE_FULL = 150,000). */
const TEMPEST_REFILL_UNITS = 150_000;
const DASH_TICKS = 10;
const DASH_SPEED_BPS = 32_000;
const DEFAULT_WAKE_RADIUS_FX = 5_120;
const DEFAULT_WAKE_DPS_SUB = 2_400;
const DEFAULT_WAKE_DURATION_TICKS = 90;

function activeWeaponId(p: PlayerState): WeaponId {
  return p.activeWeaponSlot === 0 ? p.loadout.primaryWeaponId : (p.loadout.secondaryWeaponId ?? p.loadout.primaryWeaponId);
}

function activeMasteryFlags(p: PlayerState): number {
  return p.activeWeaponSlot === 0 ? p.loadout.primaryMasteryFlags : p.loadout.secondaryMasteryFlags;
}

function setTimerSentinel(p: PlayerState, id: number, expiresTick: number): void {
  for (const c of p.beamGrazeCooldowns) {
    if (c.beamId === id) {
      c.expiresTick = expiresTick;
      return;
    }
  }
  p.beamGrazeCooldowns.push({ beamId: id, expiresTick });
}

export function stepInputAndTimers(
  world: WorldState,
  p1Input: number,
  p2Input: number,
  registry: ContentRegistry,
): InputFrame {
  const pressed: [number, number] = [0, 0];
  const held: [number, number] = [0, 0];
  const inBossVictoryGrace =
    world.timeline.sectorClearInvuln && world.boss.defeated && !world.boss.timedOut;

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
    p.droneFocusTicks = maxInt(0, p.droneFocusTicks - 1);
    if (p.chillTicks > 0) {
      p.chillTicks = maxInt(0, p.chillTicks - 1);
      if (p.chillTicks === 0) p.chillCdAccumBps = 0;
    }

    // Volt x Aegis Tempest Capacitor Duo: credit +25% Capacitor once lockout reaches 0
    // (never during lockout or i-frames; retries cleanly until `creditCapacitor` succeeds).
    if (p.pendingTempestRefill && p.capacitorLockoutTicks === 0 && p.status === 'Alive') {
      if (creditCapacitor(world, p, TEMPEST_REFILL_UNITS, 'tempest', 0) > 0) {
        p.pendingTempestRefill = false;
      }
    }

    const minRechargeTicks = mirrorMinChargeRechargeTicks(p.loadout, world.rules.mirrorDisabled === true);
    const shieldRoom = p.status === 'Alive' && p.shieldCharges < p.loadout.maxShieldCharges;
    const capacitorOpen = p.iFrames === 0 && p.capacitorLockoutTicks === 0 && world.timeline.sectorClearGraceTicks === 0;
    if (shieldRoom && capacitorOpen) p.chargeMintCooldownTicks = maxInt(0, p.chargeMintCooldownTicks - 1);
    if (shieldRoom && p.chargeMintCooldownTicks === 0 && p.capacitorGauge >= GAUGE_FULL) {
      p.shieldCharges += 1;
      p.capacitorGauge = 0;
      if (p.shieldCharges < p.loadout.maxShieldCharges) p.chargeMintCooldownTicks = minRechargeTicks;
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
      if ((activeMasteryFlags(p) & MASTERY_FLAG.SWAP_RAMP_TRIM) !== 0) {
        ramp = maxInt(SWAP_RAMP_MIN_TICKS, ramp - MASTERY_SWAP_RAMP_TRIM_TICKS);
      }
      if (p.retrofits.includes('rf_swap_quickdraw')) {
        const quickdraw = registry.retrofits.rf_swap_quickdraw.effect;
        ramp = quickdraw.kind === 'swap_quickdraw'
          ? maxInt(SWAP_RAMP_MIN_TICKS, scaleBps(ramp, BPS_ONE + quickdraw.rampDeltaBps))
          : ramp;
      }
      ramp = maxInt(SWAP_RAMP_MIN_TICKS, ramp);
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
        !inBossVictoryGrace
      ) {
        const hasLegacySwap = p.retrofits.includes('rf_swap_shockwave');
        const quickdrawDmg = getActiveBoonValue(p.boons, 'boon_ballistics_quickdraw_shockwave');
        const hasHyperRes =
          activeWeaponId(p) === 'wpn_rail' &&
          hasActiveHammer(p.hammers, 'wpn_rail', 'ham2_rail_hyper_resonance');
        const hasBarrage = hasActiveBoon(p.boons, 'duo_barrage_protocol');

        if (hasLegacySwap || quickdrawDmg > 0 || hasHyperRes || hasBarrage) {
          p.swapRetrofitCooldownTicks = SWAP_RETROFIT_ICD_TICKS;

          if (hasLegacySwap || quickdrawDmg > 0) {
            const shockwave = hasLegacySwap ? registry.retrofits.rf_swap_shockwave.effect : null;
            const radiusFx =
              quickdrawDmg > 0
                ? QUICKDRAW_SHOCKWAVE_RADIUS_FX
                : shockwave?.kind === 'swap_shockwave'
                  ? shockwave.radiusFx
                  : 0;
            const damageSub =
              quickdrawDmg > 0
                ? quickdrawDmg
                : shockwave?.kind === 'swap_shockwave'
                  ? shockwave.damageSub
                  : 0;
            const index = allocHazard(world);
            if (index !== -1) {
              const h = world.pools.hazards[index];
              if (h !== undefined) {
                h.kind = 'swap_shockwave';
                h.pilot = p.pilot;
                h.x = p.x;
                h.y = p.y;
                h.radiusFx = radiusFx;
                h.damageSub = damageSub;
                h.remainingTicks = SWAP_SHOCKWAVE_TICKS;
                h.maxTicks = SWAP_SHOCKWAVE_TICKS;
              }
            }
            if (quickdrawDmg > 0) {
              // Quickdraw Shockwave clears non-beam bullets within 56 px (0 Capacitor) & grants brief surge.
              for (const b of world.pools.enemyBullets) {
                if (!b.active || b.isBeam) continue;
                if (fxWithinRadius(b.x, b.y, p.x, p.y, QUICKDRAW_SHOCKWAVE_RADIUS_FX)) b.active = false;
              }
              setTimerSentinel(p, QUICKDRAW_SURGE_SENTINEL_ID, world.tick + QUICKDRAW_SURGE_TICKS);
            }
          }

          if (hasHyperRes) {
            const period = hasActiveHammer(p.hammers, 'wpn_rail', 'ham1_rail_twin_bore') ? 3 : 4;
            p.railShotCounter = period - 1;
          }

          if (hasBarrage) {
            spawnBarrageProtocolSalvo(world, p);
          }
        }
      }
    }

    if (
      !inBossVictoryGrace &&
      p.status === 'Alive' &&
      (rising & INPUT_BIT.ACTIVE) !== 0 &&
      p.avionicsCooldownRemaining === 0
    ) {
      const boonAfterburnerCd = getActiveBoonValue(p.boons, 'boon_aegis_afterburner_thrusters');
      const effectiveActiveKind =
        boonAfterburnerCd > 0
          ? 'afterburner'
          : p.loadout.activeKind !== 'none'
            ? p.loadout.activeKind
            : (p.loadout.flags & LOADOUT_FLAG.AFTERBURNER_DASH) !== 0
              ? 'afterburner'
              : (p.loadout.flags & LOADOUT_FLAG.DRONE_FOCUS) !== 0
                ? 'drone_focus'
                : 'none';

      if (effectiveActiveKind === 'afterburner') {
        const heldDir = mask & DIR_MASK;
        // No direction (neutral mask or SOCD-cancelled) dashes upward.
        const dir = (DIR8_X[heldDir] ?? 0) === 0 && (DIR8_Y[heldDir] ?? 0) === 0 ? DIR_UP : heldDir;
        const dashTicks = p.loadout.dashTicks > 0 ? p.loadout.dashTicks : DASH_TICKS;
        const dashSpeed = p.loadout.dashSpeedFx > 0 ? p.loadout.dashSpeedFx : scaleBps(p.loadout.moveSpeedFx, DASH_SPEED_BPS);
        p.dashTicksRemaining = dashTicks;
        p.dashVx = fxMul(DIR8_X[dir] ?? 0, dashSpeed);
        p.dashVy = fxMul(DIR8_Y[dir] ?? 0, dashSpeed);
        p.avionicsCooldownRemaining =
          boonAfterburnerCd > 0 ? boonAfterburnerCd : p.loadout.avionicsCooldownTicks;
        const e = pushEvent(world.events, 'avionics_activated', world.tick, p.pilot);
        if (e !== null) {
          e.kind = 'afterburner';
          e.xFx = p.x;
          e.yFx = p.y;
        }
        if (p.retrofits.includes('rf_afterburner_wake')) {
          const beh = registry.retrofits.rf_afterburner_wake.behavior;
          const idx = allocHazard(world);
          if (idx !== -1) {
            const h = world.pools.hazards[idx];
            if (h !== undefined) {
              h.kind = 'napalm';
              h.pilot = p.pilot;
              h.x = p.x;
              h.y = p.y;
              h.radiusFx = beh?.kind === 'afterburner_wake' ? beh.radiusFx : DEFAULT_WAKE_RADIUS_FX;
              h.damageSub = beh?.kind === 'afterburner_wake' ? beh.dpsSub : DEFAULT_WAKE_DPS_SUB;
              const dur = beh?.kind === 'afterburner_wake' ? beh.durationTicks : DEFAULT_WAKE_DURATION_TICKS;
              h.remainingTicks = dur;
              h.maxTicks = dur;
            }
          }
        }
      } else if (effectiveActiveKind === 'drone_focus') {
        p.droneFocusTicks = p.loadout.droneFocusDurationTicks;
        p.avionicsCooldownRemaining = p.loadout.avionicsCooldownTicks;
        if (p.loadout.droneFocusResetsWingmanCooldown) {
          p.droneCooldownTicks = 0;
        }
        const e = pushEvent(world.events, 'avionics_activated', world.tick, p.pilot);
        if (e !== null) {
          e.kind = 'drone_focus';
          e.xFx = p.x;
          e.yFx = p.y;
        }
      }
    }

    // In-place compaction keeps the per-tick path allocation-free.
    let write = 0;
    for (let i = 0; i < p.beamGrazeCooldowns.length; i++) {
      const c = p.beamGrazeCooldowns[i];
      if (c !== undefined && (c.beamId <= -200 || c.expiresTick > world.tick)) {
        p.beamGrazeCooldowns[write] = c;
        write += 1;
      }
    }
    p.beamGrazeCooldowns.length = write;
  }

  return { pressed, held };
}
