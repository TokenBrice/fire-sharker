// Fire Sharker v0.1 — airframe (chassis) content table.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00× · ticks @ 60 Hz.

import type { SquadronSaveV1 } from './saveTypes';
import type { AirframeDef, AirframeId, BlueprintId, TechTier } from './types';

export interface AirframeUnlockRule {
  readonly kind: 'starter' | 'blueprint';
  readonly blueprintId: BlueprintId | null;
  readonly techTier: TechTier;
  readonly salvageCost: number;
  readonly fragmentCost: number;
  readonly summary: string;
}

/** Direct v0.4 Salvage unlock prices (zero Blueprint or Tech Tier gates in V3 Hangar). */
export const AIRFRAME_SALVAGE_COSTS: Readonly<Record<AirframeId, number>> = {
  chassis_balanced: 0,
  chassis_interceptor: 300,
  chassis_gunship: 500,
  chassis_phantom: 800,
};

export const AIRFRAME_UNLOCK_RULES: Readonly<Record<AirframeId, AirframeUnlockRule>> = {
  chassis_balanced: {
    kind: 'starter',
    blueprintId: null,
    techTier: 1,
    salvageCost: 0,
    fragmentCost: 0,
    summary: 'STARTER AIRFRAME',
  },
  chassis_interceptor: {
    kind: 'blueprint',
    blueprintId: 'bp_chassis_interceptor',
    techTier: 2,
    salvageCost: 300,
    fragmentCost: 0,
    summary: 'ACT I BOSS BLUEPRINT (SECTOR 2) + 300 SALVAGE',
  },
  chassis_gunship: {
    kind: 'blueprint',
    blueprintId: 'bp_chassis_gunship',
    techTier: 3,
    salvageCost: 500,
    fragmentCost: 0,
    summary: 'ACT II BOSS BLUEPRINT (SECTOR 4) + 500 SALVAGE',
  },
  chassis_phantom: {
    kind: 'blueprint',
    blueprintId: 'bp_chassis_phantom',
    techTier: 3,
    salvageCost: 800,
    fragmentCost: 0,
    summary: 'ACT III BOSS BLUEPRINT (SECTOR 6) + 800 SALVAGE',
  },
};

/**
 * Legacy v0.1/v0.2 migration helper — strictly invoked ONCE inside `migrateV1toV2`
 * to grandfather earned v0.3 chassis into `SquadronSaveV2`. Never call in live v1.0 code!
 */
export function applyAirframeAutoUnlocks(save: SquadronSaveV1): SquadronSaveV1 {
  const next: AirframeId[] = [...save.unlockedAirframes];
  if (!next.includes('chassis_balanced')) next.unshift('chassis_balanced');
  if (save.clearedBossIds.includes('boss_s1_colossus') && !next.includes('chassis_interceptor')) {
    next.push('chassis_interceptor');
  }
  if (save.stats.totalFullDismantles >= 1 && !next.includes('chassis_phantom')) {
    next.push('chassis_phantom');
  }
  if (next.length === save.unlockedAirframes.length) return save;
  return { ...save, unlockedAirframes: next };
}

export const AIRFRAMES: Readonly<Record<AirframeId, AirframeDef>> = {
  /** MK-I Fire Shark — starter chassis. */
  chassis_balanced: {
    id: 'chassis_balanced',
    maxHpSub: 100,
    hitboxRadiusFx: 512,
    moveSpeedFx: 640,
    focusSpeedFx: 320,
    swapRampTicks: 15,
    startingBombs: 2,
    maxBombs: 5,
    capacitorRateBonusBps: 0,
    maxShieldCharges: 1,
    tags: ['chassis_balanced'],
  },

  /** Valkyrie — fastest chassis, +15% capacitor recharge. */
  chassis_interceptor: {
    id: 'chassis_interceptor',
    maxHpSub: 100,
    hitboxRadiusFx: 512,
    moveSpeedFx: 768,
    focusSpeedFx: 384,
    swapRampTicks: 15,
    startingBombs: 2,
    maxBombs: 5,
    capacitorRateBonusBps: 1_500,
    maxShieldCharges: 1,
    tags: ['chassis_interceptor'],
  },

  /** Ironclad — slowest chassis, bomb-centric (3 starting / 6 max). */
  chassis_gunship: {
    id: 'chassis_gunship',
    maxHpSub: 100,
    hitboxRadiusFx: 512,
    moveSpeedFx: 512,
    focusSpeedFx: 256,
    swapRampTicks: 15,
    startingBombs: 3,
    maxBombs: 6,
    capacitorRateBonusBps: 0,
    maxShieldCharges: 1,
    tags: ['chassis_gunship'],
  },

  /** Phantom Experimental — fast, 10-tick swap ramp; hard trade-off is enforced in resolvePlayerLoadout. */
  chassis_phantom: {
    id: 'chassis_phantom',
    maxHpSub: 100,
    hitboxRadiusFx: 512,
    moveSpeedFx: 704,
    focusSpeedFx: 352,
    swapRampTicks: 10,
    startingBombs: 2,
    maxBombs: 5,
    capacitorRateBonusBps: 0,
    maxShieldCharges: 1,
    tags: ['chassis_phantom'],
  },
};
