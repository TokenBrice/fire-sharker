/**
 * Fire Sharker v0.7 — sim-private per-pilot stat MUTATORS (IMPLEMENTATION_PLAN_V0.7 §3.1).
 *
 * NOT allowlisted for render/ui/audio. `derivePilotStats` resolves the weapon-bound aircraft +
 * System Module mask into a preallocated `PilotStatBlock` with zero allocation (after a one-time
 * ordinal index per tables object), enforcing every safety cap; `clampPilotResourcesToStats` atomically
 * clamps held shields/bombs after a SWAP without touching running cooldowns.
 *
 * Content tables arrive through the registry-shaped `V07PilotStatTables` argument (type-only content
 * imports), keeping `CONTENT_HASH` the sole sim content surface.
 */
import type { SystemModuleDef } from '@content/systemModules';
import type { WeaponId } from '@content/types';
import type { PilotStatBlock, V07PilotStatTables } from '@content/v07SimTypes';
import {
  CAPACITOR_LOCKOUT_TICKS,
  MAX_CAPACITOR_BONUS_BPS,
  MIN_CHARGE_RECHARGE_TICKS_V4,
  PLAYER_PICKUP_R_FX,
} from '@sim/constants';
import { clampInt, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import {
  MAX_BOMBS_V4,
  MAX_GRAZE_RADIUS_FX,
  MAX_MOVE_SPEED_FX,
  MAX_SHIELD_CHARGES_V4,
  MAX_TRACTOR_RADIUS_FX,
  MIN_CAPACITOR_BONUS_BPS,
  MIN_CHARGE_RECHARGE_FLOOR_V4,
  MIN_SHATTER_LOCKOUT_TICKS,
} from '@sim/state/pilotStats';

/** `u32` module mask width. */
const MAX_MODULE_ORDINALS = 32;

const ordinalIndexCache = new WeakMap<object, readonly (SystemModuleDef | undefined)[]>();

/** One-time ordinal → def index per (immutable) module table; later lookups allocate nothing. */
function modulesByOrdinal(systemModules: V07PilotStatTables['systemModules']): readonly (SystemModuleDef | undefined)[] {
  let index = ordinalIndexCache.get(systemModules);
  if (index === undefined) {
    const built: (SystemModuleDef | undefined)[] = [];
    for (let i = 0; i < MAX_MODULE_ORDINALS; i++) built.push(undefined);
    for (const key in systemModules) {
      const def = systemModules[key as keyof typeof systemModules];
      built[def.ordinal] = def;
    }
    index = built;
    ordinalIndexCache.set(systemModules, index);
  }
  return index;
}

/**
 * Resolve `weaponId`'s aircraft + `moduleMask` into `out` (zero allocation) and return `out`.
 *
 * Caps: hitbox immutable; `moveSpeedFx ≤ 864` then even-quantized (`& ~1`) so `focusSpeedFx = move >> 1`
 * is an exact 50% Precision Dodge; graze `≤ 6_144 Fx`; shields `≤ 2`; bombs: Wasp locked `0`, others
 * `≤ chassis max + 1` and `≤ 4`; Capacitor bonus `∈ [-1_500, +5_000]`; shatter lockout `≥ 120t`;
 * recharge floor `≥ 1_680t`; tractor `≤ 16_384 Fx`.
 */
export function derivePilotStats(
  out: PilotStatBlock,
  weaponId: WeaponId,
  moduleMask: number,
  tables: V07PilotStatTables,
): PilotStatBlock {
  const plane = tables.weaponPlanes[weaponId];
  const byOrdinal = modulesByOrdinal(tables.systemModules);

  let shieldDelta = 0;
  let capBonus = plane.capacitorRateBonusBps;
  let lockoutDelta = 0;
  let rechargeDelta = 0;
  let moveBonusBps = 0;
  let bombsDelta = 0;
  let bombFragBps = 0;
  let grazeBonusFx = 0;
  let grazeCapBps = 0;
  let killCapBps = 0;
  let emergencyCapBps = 0;
  let tractorFx = 0;
  let pickupBonusFx = 0;
  let flags = 0;

  for (let ord = 0; ord < MAX_MODULE_ORDINALS; ord++) {
    if ((moduleMask & (1 << ord)) === 0) continue;
    const def = byOrdinal[ord];
    if (def === undefined) continue;
    shieldDelta += def.maxShieldChargesDelta;
    capBonus += def.capacitorRateBonusBps;
    lockoutDelta += def.shatterLockoutDeltaTicks;
    rechargeDelta += def.minRechargeTicksDelta;
    moveBonusBps += def.moveSpeedBonusBps;
    bombsDelta += def.maxBombsDelta;
    bombFragBps += def.bombFragRateBonusBps;
    grazeBonusFx += def.grazeRadiusBonusFx;
    grazeCapBps += def.grazeCapBonusBps;
    killCapBps += def.killCapBonusBps;
    emergencyCapBps += def.emergencyCapBonusBps;
    tractorFx = maxInt(tractorFx, def.tractorRadiusFx);
    pickupBonusFx += def.pickupCollectBonusFx;
    flags |= def.flags;
  }

  const move = minInt(plane.moveSpeedFx + scaleBps(plane.moveSpeedFx, moveBonusBps), MAX_MOVE_SPEED_FX) & ~1;

  out.hitboxRadiusFx = plane.hitboxRadiusFx;
  out.moveSpeedFx = move;
  out.focusSpeedFx = move >> 1;
  out.grazeRadiusFx = minInt(plane.grazeRadiusFx + grazeBonusFx, MAX_GRAZE_RADIUS_FX);
  out.maxShieldCharges = clampInt(plane.maxShieldCharges + shieldDelta, 0, MAX_SHIELD_CHARGES_V4);
  out.maxBombs =
    plane.maxBombs === 0 ? 0 : clampInt(plane.maxBombs + bombsDelta, 0, minInt(plane.maxBombs + 1, MAX_BOMBS_V4));
  out.capacitorRateBonusBps = clampInt(capBonus, MIN_CAPACITOR_BONUS_BPS, MAX_CAPACITOR_BONUS_BPS);
  out.grazeCapBonusBps = grazeCapBps;
  out.killCapBonusBps = killCapBps;
  out.emergencyCapBonusBps = emergencyCapBps;
  out.bombFragRateBonusBps = plane.maxBombs === 0 ? 0 : bombFragBps;
  out.shatterLockoutTicks = maxInt(CAPACITOR_LOCKOUT_TICKS + lockoutDelta, MIN_SHATTER_LOCKOUT_TICKS);
  out.minRechargeTicks = maxInt(MIN_CHARGE_RECHARGE_TICKS_V4 + rechargeDelta, MIN_CHARGE_RECHARGE_FLOOR_V4);
  out.tractorRadiusFx = minInt(tractorFx, MAX_TRACTOR_RADIUS_FX);
  out.pickupCollectRadiusFx = PLAYER_PICKUP_R_FX + pickupBonusFx;
  out.systemFlags = flags;
  return out;
}

/**
 * Clamp held shields/bombs into the (re-)derived stat block after a module SWAP. Never grants resources
 * and never resets running cooldowns (lockout / mint / bomb timers are untouched).
 */
export function clampPilotResourcesToStats(pilot: { shieldCharges: number; bombs: number; combatStats: PilotStatBlock }): void {
  pilot.shieldCharges = clampInt(pilot.shieldCharges, 0, pilot.combatStats.maxShieldCharges);
  pilot.bombs = clampInt(pilot.bombs, 0, pilot.combatStats.maxBombs);
}
