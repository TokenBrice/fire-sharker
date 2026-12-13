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
  SYS_FLAG,
} from '@sim/constants';

export type { PilotStatBlock, V07PilotStatTables } from '@content/v07SimTypes';

/* ------------------------------------------------------------------ */
/* v0.7 pilot-stat safety caps (mirrors `@content/systemModules`; parity pinned in v07Catalog.test.ts) */
/* ------------------------------------------------------------------ */

export const MIN_CAPACITOR_BONUS_BPS = -1_500;
export const MAX_MOVE_SPEED_FX = 864;
export const MAX_GRAZE_RADIUS_FX = 6_144;
export const MAX_TRACTOR_RADIUS_FX = 24_576;
export const MIN_SHATTER_LOCKOUT_TICKS = 120;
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

/** Split Charges (`SPLIT_CHARGES`): `PlayerState.bombs` counts half-charges. */
export function usesHalfCharges(p: PilotStatsView): boolean {
  return (p.combatStats.systemFlags & SYS_FLAG.SPLIT_CHARGES) !== 0;
}

/** Held-bomb ceiling in stock units: the chassis bay, doubled into half-charges under Split Charges. */
export function effectiveBombStockCap(p: PilotStatsView): number {
  return usesHalfCharges(p) ? p.combatStats.maxBombs * 2 : p.combatStats.maxBombs;
}

function clampCapBonus(bps: number): number {
  return bps < MIN_CAPACITOR_BONUS_BPS ? MIN_CAPACITOR_BONUS_BPS : bps > MAX_CAPACITOR_BONUS_BPS ? MAX_CAPACITOR_BONUS_BPS : bps;
}

/** Capacitor gain rate (`10_000 + capacitorRateBonusBps`, chassis bonus clamped to `[-1_500, +5_000]`). */
export function effectiveCapacitorRateBps(p: PilotStatsView): number {
  return BPS_ONE + clampCapBonus(p.combatStats.capacitorRateBonusBps);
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

/* ------------------------------------------------------------------ */
/* Core V2 Boss Trophy Boons (D-083): `upgradeMask` bits 9..14         */
/* ------------------------------------------------------------------ */

/** First `upgradeMask` bit owned by a Trophy Boon (bits 0..8 stay the three Overhaul families). */
export const TROPHY_MASK_SHIFT = 9;
/** Number of canonical Trophy Boons (bits `TROPHY_MASK_SHIFT .. TROPHY_MASK_SHIFT + 5`). */
export const TROPHY_BOON_COUNT = 6;
/** The three Overhaul families (`bit = family * 3 + rank - 1`). */
export const OVERHAUL_MASK = 0x1ff;
/** The six Trophy Boon bits. */
export const TROPHY_MASK = ((1 << TROPHY_BOON_COUNT) - 1) << TROPHY_MASK_SHIFT;
/** Rank-III capstones of the three Overhaul families (bit `family * 3 + 2`). */
export const CAPSTONE_III_MASK = (1 << 2) | (1 << 5) | (1 << 8);

/** Minimal structural view of a pilot carrying an Overhaul / Trophy mask. */
export interface TrophyPilotView {
  readonly upgradeMask: number;
}

export function trophyBoonMask(upgradeMask: number): number {
  return upgradeMask & TROPHY_MASK;
}

/** True while `p` owns the Trophy Boon stored at `upgradeMask` bit `bit` (9..14). */
export function hasTrophyBoon(p: TrophyPilotView, bit: number): boolean {
  if (bit < TROPHY_MASK_SHIFT || bit >= TROPHY_MASK_SHIFT + TROPHY_BOON_COUNT) return false;
  return (p.upgradeMask & (1 << bit)) !== 0;
}

/** Synergy Overclock (derived, never stored): a Trophy Boon held together with any Rank-III Overhaul capstone. */
export function trophySynergyOverclock(p: TrophyPilotView): boolean {
  return (p.upgradeMask & TROPHY_MASK) !== 0 && (p.upgradeMask & CAPSTONE_III_MASK) !== 0;
}

export interface TrophyBoonValueView {
  readonly value: number;
  readonly overclockValue: number;
}

/** Magnitude of the boon at `bit` under the pilot's current Overclock (0 when the boon is not owned). */
export function trophyBoonMagnitude(p: TrophyPilotView, bit: number, def: TrophyBoonValueView): number {
  if (!hasTrophyBoon(p, bit)) return 0;
  return trophySynergyOverclock(p) ? def.overclockValue : def.value;
}
