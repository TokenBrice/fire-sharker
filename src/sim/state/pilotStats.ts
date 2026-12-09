/**
 * Fire Sharker v0.7 — READ-ONLY per-pilot combat stat accessors (IMPLEMENTATION_PLAN_V0.7 §3.1).
 *
 * Allowlisted in `READONLY_SIM_VALUE_ALLOWLIST` so render/ui/audio may value-import it. Exports pure
 * accessors + cap constants ONLY — every mutation (derivation, inventory clamping) lives in the
 * sim-private `src/sim/systems/pilotStatsMut.ts`. Accepts a minimal structural view so both the
 * Wave 1.2 engines (1B/1C) and the Wave 3.1 cut-over (`PlayerState`) can call it.
 *
 * Content tables arrive through the registry-shaped `V07PilotStatTables` argument (type-only content
 * imports), keeping `CONTENT_HASH` the sole sim content surface.
 */
import type { SystemModuleId } from '@content/systemModules';
import type { WeaponId } from '@content/types';
import type { PilotStatBlock, V07PilotStatTables } from '@content/v07SimTypes';
import {
  BPS_ONE,
  CAPACITOR_LOCKOUT_TICKS,
  MAX_CAPACITOR_BONUS_BPS,
  MIN_CHARGE_RECHARGE_TICKS_V4,
  PLAYER_PICKUP_R_FX,
} from '@sim/constants';

export type { PilotStatBlock, V07PilotStatTables } from '@content/v07SimTypes';

/* ------------------------------------------------------------------ */
/* v0.7 pilot-stat safety caps (mirrors `@content/systemModules`; parity pinned in v07Catalog.test.ts) */
/* ------------------------------------------------------------------ */

export const MIN_CAPACITOR_BONUS_BPS = -1_500;
export const MAX_MOVE_SPEED_FX = 864;
export const MAX_GRAZE_RADIUS_FX = 6_144;
export const MAX_TRACTOR_RADIUS_FX = 16_384;
export const MIN_SHATTER_LOCKOUT_TICKS = 120;
export const MIN_CHARGE_RECHARGE_FLOOR_V4 = 1_680;
export const MAX_SHIELD_CHARGES_V4 = 2;
export const MAX_BOMBS_V4 = 4;

/** Minimal structural view of a pilot carrying resolved stats + module mask. */
export interface PilotStatsView {
  readonly combatStats: Readonly<PilotStatBlock>;
  readonly moduleMask: number;
}

/** Fresh stat block for a weapon-bound aircraft with zero System Modules (equals `derivePilotStats(out, id, 0, tables)`). */
export function createDefaultPilotStatBlock(weaponId: WeaponId, tables: Pick<V07PilotStatTables, 'weaponPlanes'>): PilotStatBlock {
  const plane = tables.weaponPlanes[weaponId];
  const move = plane.moveSpeedFx & ~1;
  return {
    hitboxRadiusFx: plane.hitboxRadiusFx,
    moveSpeedFx: move,
    focusSpeedFx: move >> 1,
    grazeRadiusFx: plane.grazeRadiusFx,
    maxShieldCharges: plane.maxShieldCharges,
    maxBombs: plane.maxBombs,
    capacitorRateBonusBps: plane.capacitorRateBonusBps,
    grazeCapBonusBps: 0,
    killCapBonusBps: 0,
    emergencyCapBonusBps: 0,
    bombFragRateBonusBps: 0,
    shatterLockoutTicks: CAPACITOR_LOCKOUT_TICKS,
    minRechargeTicks: MIN_CHARGE_RECHARGE_TICKS_V4,
    tractorRadiusFx: 0,
    pickupCollectRadiusFx: PLAYER_PICKUP_R_FX,
    systemFlags: 0,
  };
}

export function pilotHitboxRadiusFx(p: PilotStatsView): number {
  return p.combatStats.hitboxRadiusFx;
}

export function effectiveMoveSpeedFx(p: PilotStatsView): number {
  return p.combatStats.moveSpeedFx;
}

export function effectiveFocusSpeedFx(p: PilotStatsView): number {
  return p.combatStats.focusSpeedFx;
}

export function effectiveGrazeRadiusFx(p: PilotStatsView): number {
  return p.combatStats.grazeRadiusFx;
}

export function effectiveMaxShieldCharges(p: PilotStatsView): number {
  return p.combatStats.maxShieldCharges;
}

export function effectiveMaxBombs(p: PilotStatsView): number {
  return p.combatStats.maxBombs;
}

function clampCapBonus(bps: number): number {
  return bps < MIN_CAPACITOR_BONUS_BPS ? MIN_CAPACITOR_BONUS_BPS : bps > MAX_CAPACITOR_BONUS_BPS ? MAX_CAPACITOR_BONUS_BPS : bps;
}

/** Generic Capacitor gain rate (`10_000 + capacitorRateBonusBps`, bonus clamped to `[-1_500, +5_000]`). */
export function effectiveCapacitorRateBps(p: PilotStatsView): number {
  return BPS_ONE + clampCapBonus(p.combatStats.capacitorRateBonusBps);
}

/** Capacitor gain rate for graze credit (chassis/module rate + Graze Siphon, total clamped to `+5_000`). */
export function effectiveGrazeCapacitorRateBps(p: PilotStatsView): number {
  return BPS_ONE + clampCapBonus(p.combatStats.capacitorRateBonusBps + p.combatStats.grazeCapBonusBps);
}

/** Capacitor gain rate for kill credit (chassis/module rate + Kill Surge, total clamped to `+5_000`). */
export function effectiveKillCapacitorRateBps(p: PilotStatsView): number {
  return BPS_ONE + clampCapBonus(p.combatStats.capacitorRateBonusBps + p.combatStats.killCapBonusBps);
}

/** Emergency Bulwark surcharge (bps) to add to a source bonus while `lives <= 1`; caller re-clamps the total. */
export function emergencyCapacitorBonusBps(p: PilotStatsView, lives: number): number {
  return lives <= 1 ? p.combatStats.emergencyCapBonusBps : 0;
}

export function effectiveShatterLockoutTicks(p: PilotStatsView): number {
  return p.combatStats.shatterLockoutTicks;
}

export function effectiveMinRechargeTicks(p: PilotStatsView): number {
  return p.combatStats.minRechargeTicks;
}

export function effectiveTractorRadiusFx(p: PilotStatsView): number {
  return p.combatStats.tractorRadiusFx;
}

export function effectivePickupCollectRadiusFx(p: PilotStatsView): number {
  return p.combatStats.pickupCollectRadiusFx;
}

export function hasSystemModule(p: PilotStatsView, modId: SystemModuleId, tables: Pick<V07PilotStatTables, 'systemModules'>): boolean {
  return (p.moduleMask & (1 << tables.systemModules[modId].ordinal)) !== 0;
}

export function hasSystemFlag(p: PilotStatsView, flag: number): boolean {
  return (p.combatStats.systemFlags & flag) !== 0;
}
