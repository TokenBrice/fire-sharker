// Fire Sharker v0.1 — weapon & evolution content tables.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00× · *Ang = Angle1024 · ticks @ 60 Hz.
// DPS = Σ(damageSub × count) × (60 / cooldownTicks) SubHp/s; ÷100 for HP/s.

import type { EvolutionDef, EvolutionId, WeaponDef, WeaponId } from './types';

export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = {
  // Emerald Twin Helical — 12 shots/s, no falloff, 360 px range.
  // Lv1 240 · Lv2 360 · Lv3 480 · Lv4 600 DPS (exact reference anchor).
  wpn_beam: {
    id: 'wpn_beam',
    tiers: [
      {
        level: 1,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 1000, speedFx: 2560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1000, speedFx: 2560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 1500, speedFx: 2560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1500, speedFx: 2560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 2000, speedFx: 2560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 2000, speedFx: 2560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 2500, speedFx: 2560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 2500, speedFx: 2560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hardRangeCapFx: 0,
    hitCapacitorGauge: 0,
    tags: ['wpn_beam'],
  },

  // Shark Fire Tapered Plumes — 15 shots/s, hard-capped at 151 px, wide coverage.
  // Plume radius 6/8/10/12 px. Lv1 210 · Lv2 300 · Lv3 420 · Lv4 510 DPS (85% of Lv4 Beam).
  wpn_flame: {
    id: 'wpn_flame',
    tiers: [
      {
        level: 1,
        cooldownTicks: 4,
        emitters: [
          { damageSub: 1400, speedFx: 1536, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1536, rangeFx: 38_656, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 4,
        emitters: [
          { damageSub: 2000, speedFx: 1536, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 38_656, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 4,
        emitters: [
          { damageSub: 2800, speedFx: 1536, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2560, rangeFx: 38_656, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 4,
        emitters: [
          { damageSub: 3400, speedFx: 1536, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 3072, rangeFx: 38_656, pierce: 0, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 38_656, farFx: 38_656, farBps: 10_000 },
    hardRangeCapFx: 38_656,
    hitCapacitorGauge: 0,
    tags: ['wpn_flame'],
  },

  // Cyan Chevron Fan — 10 shots/s. Falloff: 100% ≤ 144 px → 75% ≥ 240 px.
  // Point-blank (all pellets) DPS: 260 / 400 / 520 / 660.
  // Long-range (center + inner pair at 75%) DPS: 120 / 240 / 300 / 360.
  wpn_spread: {
    id: 'wpn_spread',
    tiers: [
      {
        // 3-way: PB = (1600 + 2×500)×10 = 26_000 SubHp/s. Long = 1600×0.75×10 = 12_000.
        level: 1,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1600, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 500, speedFx: 2048, count: 2, spreadAng: 40, muzzleOffsetFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        // 5-way: PB = (1600 + 2×800 + 2×400)×10 = 40_000. Long = (1600 + 2×800)×0.75×10 = 24_000.
        level: 2,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1600, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 800, speedFx: 2048, count: 2, spreadAng: 20, muzzleOffsetFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 400, speedFx: 2048, count: 2, spreadAng: 56, muzzleOffsetFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        // 5-way: PB = (2000 + 2×1000 + 2×600)×10 = 52_000. Long = (2000 + 2×1000)×0.75×10 = 30_000.
        level: 3,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 2000, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1000, speedFx: 2048, count: 2, spreadAng: 22, muzzleOffsetFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 600, speedFx: 2048, count: 2, spreadAng: 60, muzzleOffsetFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        // 7-way: PB = (2400 + 2×1200 + 2×500 + 2×400)×10 = 66_000. Long = (2400 + 2×1200)×0.75×10 = 36_000.
        level: 4,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 2400, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1200, speedFx: 2048, count: 2, spreadAng: 20, muzzleOffsetFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 500, speedFx: 2048, count: 2, spreadAng: 46, muzzleOffsetFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 400, speedFx: 2048, count: 2, spreadAng: 72, muzzleOffsetFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 36_864, farFx: 61_440, farBps: 7_500 },
    hitCapacitorGauge: 0,
    tags: ['wpn_spread'],
  },
};

export const EVOLUTIONS: Readonly<Record<EvolutionId, EvolutionDef>> = {
  /** v0.1b playable — plumes break destructible ordnance. */
  evol_flame_backdraft: {
    id: 'evol_flame_backdraft',
    baseWeaponId: 'wpn_flame',
    techTier: 1,
    salvageCost: 120,
    blueprintId: null,
    singleTargetBps: 10_000,
    behaviors: [{ kind: 'ordnance_breaker' }],
    tags: ['evol_flame_backdraft'],
  },

  /** Plumes ignite: 24/36/48/60 HP/s for 3 s; −10% direct damage. */
  evol_flame_napalm: {
    id: 'evol_flame_napalm',
    baseWeaponId: 'wpn_flame',
    techTier: 2,
    salvageCost: 180,
    blueprintId: 'bp_evol_flame_napalm',
    singleTargetBps: 9_000,
    behaviors: [{ kind: 'burn', dpsSub: 2_400, dpsSubByLevel: [2_400, 3_600, 4_800, 6_000], durationTicks: 180 }],
    tags: ['evol_flame_napalm'],
  },

  /** v0.1b playable — pellets burst into 3 shrapnel (33.75° cone) at 35% damage. */
  evol_spread_flak: {
    id: 'evol_spread_flak',
    baseWeaponId: 'wpn_spread',
    techTier: 1,
    salvageCost: 120,
    blueprintId: null,
    singleTargetBps: 10_000,
    behaviors: [{ kind: 'shrapnel', count: 3, spreadAng: 96, damageBps: 3_500 }],
    tags: ['evol_spread_flak'],
  },

  /** Pellets splash (16 px) for 30% to neighbours; +5% single-target. */
  evol_spread_buckshot: {
    id: 'evol_spread_buckshot',
    baseWeaponId: 'wpn_spread',
    techTier: 2,
    salvageCost: 180,
    blueprintId: 'bp_evol_spread_buckshot',
    singleTargetBps: 10_500,
    behaviors: [{ kind: 'splash', radiusFx: 4_096, splashBps: 3_000 }],
    tags: ['evol_spread_buckshot'],
  },

  /** Tech tier 1 — bolts pierce 2 extra targets. */
  evol_beam_pierce: {
    id: 'evol_beam_pierce',
    baseWeaponId: 'wpn_beam',
    techTier: 1,
    salvageCost: 140,
    blueprintId: null,
    singleTargetBps: 10_000,
    behaviors: [{ kind: 'pierce', extraTargets: 2 }],
    tags: ['evol_beam_pierce'],
  },

  /** Hits arc to 2 chain targets within 56 px for 35%; −5% direct damage. */
  evol_beam_arc: {
    id: 'evol_beam_arc',
    baseWeaponId: 'wpn_beam',
    techTier: 2,
    salvageCost: 180,
    blueprintId: 'bp_evol_beam_arc',
    singleTargetBps: 9_500,
    behaviors: [{ kind: 'arc', chainTargets: 2, chainRangeFx: 14_336, chainBps: 3_500 }],
    tags: ['evol_beam_arc'],
  },
};
