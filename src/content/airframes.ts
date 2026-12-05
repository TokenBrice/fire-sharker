// Fire Sharker v0.1 — airframe (chassis) content table.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00× · ticks @ 60 Hz.

import type { AirframeDef, AirframeId } from './types';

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
