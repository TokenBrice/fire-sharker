// Fire Sharker v0.2 — weapon & evolution content tables.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00× · *Ang = Angle1024 · ticks @ 60 Hz.
// Emitted DPS = Σ(damageSub × count) × (60 / cooldownTicks) SubHp/s; ÷100 for HP/s.

import type { EvolutionDef, EvolutionId, WeaponDef, WeaponId } from './types';

export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = {
  // Emerald Prism Beam — continuous full-screen 360 px laser column (20 shots/s, 12 px/t → 36 px pitch).
  // Innate pierce: 1 on all lanes (2 on Lv 4 core). Emitted DPS (0% falloff): 260 / 380 / 430 / 550.
  wpn_beam: {
    id: 'wpn_beam',
    tiers: [
      {
        level: 1,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 650, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 650, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 700, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 700, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 250, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3072, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 250, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3072, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 950, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1536, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 400, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1792, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 400, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1792, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 200, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3584, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 200, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3584, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 1200, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 92_160, pierce: 2, lingerTicks: 0 },
          { damageSub: 525, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 1280, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 525, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 1280, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 250, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3840, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 250, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3840, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hardRangeCapFx: 0,
    hitCapacitorGauge: 0,
    tags: ['wpn_beam'],
  },

  // Shark Fire Multi-Plume Torrent — 12 shots/s, 8 px/t, hard-capped at 250 px (69.4% screen height).
  // Close-sear falloff: 100% <= 128 px -> 75% at 250 px. Innate pierce 1 (Lv1-2) -> 2 (Lv3-4).
  // Escalates 3 -> 4 -> 5 -> 6 plumes. Close emitted DPS: 276 / 408 / 528 / 684.
  wpn_flame: {
    id: 'wpn_flame',
    tiers: [
      {
        level: 1,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 1300, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 1, lingerTicks: 0 },
          { damageSub: 500, speedFx: 2048, count: 2, spreadAng: 28, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1536, rangeFx: 64_000, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 1150, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 1, lingerTicks: 0 },
          { damageSub: 1150, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 1, lingerTicks: 0 },
          { damageSub: 550, speedFx: 2048, count: 2, spreadAng: 40, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 64_000, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 1500, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2560, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
          { damageSub: 900, speedFx: 2048, count: 2, spreadAng: 18, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
          { damageSub: 550, speedFx: 2048, count: 2, spreadAng: 48, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 1350, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 2560, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
          { damageSub: 1350, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 2560, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
          { damageSub: 900, speedFx: 2048, count: 2, spreadAng: 18, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
          { damageSub: 600, speedFx: 2048, count: 2, spreadAng: 52, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 32_768, farFx: 64_000, farBps: 7_500 },
    hardRangeCapFx: 64_000,
    hitCapacitorGauge: 0,
    tags: ['wpn_flame'],
  },

  // Cyan Chevron Fan — 10 shots/s (Lv1-3) -> 12 shots/s (Lv4), 3 -> 5 -> 7 -> 9 streams.
  // Falloff: 100% <= 144 px -> 90% >= 240 px. Rising center chevron every level (1600->1800->2000->2200).
  // Total emitted DPS: 260 / 420 / 570 / 732. Long-range (center + inner pair @ 90%): 144 / 297 / 342 / 421.2.
  wpn_spread: {
    id: 'wpn_spread',
    tiers: [
      {
        level: 1,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1600, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 500, speedFx: 2048, count: 2, spreadAng: 44, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1800, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 750, speedFx: 2048, count: 2, spreadAng: 20, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 450, speedFx: 2048, count: 2, spreadAng: 64, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 2000, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 896, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 900, speedFx: 2048, count: 2, spreadAng: 20, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 550, speedFx: 2048, count: 2, spreadAng: 56, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 400, speedFx: 2048, count: 2, spreadAng: 96, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 2200, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 850, speedFx: 2048, count: 2, spreadAng: 20, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 500, speedFx: 2048, count: 2, spreadAng: 52, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 350, speedFx: 2048, count: 2, spreadAng: 88, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 250, speedFx: 2048, count: 2, spreadAng: 128, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 36_864, farFx: 61_440, farBps: 9_000 },
    hitCapacitorGauge: 0,
    tags: ['wpn_spread'],
  },

  // Volt-Seeker Swarm (W0 compile-safe Lv 1-4 stub; WT1A installs final 6-tier homing curves).
  // 10 shots/s (cooldown 6t, 600 % 6 === 0). Emitted DPS: 190 / 285 / 395 / 530.
  wpn_seeker: {
    id: 'wpn_seeker',
    tiers: [
      {
        level: 1,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 700, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 600, speedFx: 1792, count: 2, spreadAng: 64, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1050, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 900, speedFx: 1792, count: 2, spreadAng: 72, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1350, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 650, speedFx: 1792, count: 4, spreadAng: 96, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1700, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 900, speedFx: 1792, count: 4, spreadAng: 112, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hitCapacitorGauge: 0,
    tags: ['wpn_seeker'],
  },

  // Cobalt Hyper-Rail (W0 compile-safe Lv 1-4 stub; WT1A installs final 6-tier Hyper-Sabot curves).
  // 10 shots/s (cooldown 6t, 600 % 6 === 0), supersonic 16 px/t (4096 fx/t). Emitted DPS: 205 / 310 / 435 / 590.
  wpn_rail: {
    id: 'wpn_rail',
    tiers: [
      {
        level: 1,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 2050, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 2300, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 896, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 400, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 400, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 3150, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 600, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1792, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 600, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1792, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 4100, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 900, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 900, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hitCapacitorGauge: 0,
    tags: ['wpn_rail'],
  },
};

export const EVOLUTIONS: Readonly<Record<EvolutionId, EvolutionDef>> = {
  /** Playable — plumes break destructible ordnance. */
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

  /** Playable — pellets burst into 3 shrapnel (33.75° cone) at 4% delivered hit each (<= 12% total); -5% direct. */
  evol_spread_flak: {
    id: 'evol_spread_flak',
    baseWeaponId: 'wpn_spread',
    techTier: 1,
    salvageCost: 120,
    blueprintId: null,
    singleTargetBps: 9_500,
    behaviors: [{ kind: 'shrapnel', count: 3, spreadAng: 96, damageBps: 400 }],
    tags: ['evol_spread_flak'],
  },

  /** Pellets splash (16 px) for 20% to neighbours; +5% single-target. */
  evol_spread_buckshot: {
    id: 'evol_spread_buckshot',
    baseWeaponId: 'wpn_spread',
    techTier: 2,
    salvageCost: 180,
    blueprintId: 'bp_evol_spread_buckshot',
    singleTargetBps: 10_500,
    behaviors: [{ kind: 'splash', radiusFx: 4_096, splashBps: 2_000 }],
    tags: ['evol_spread_buckshot'],
  },

  /** Tech tier 1 — bolts pierce 2 extra targets at 12% post-pierce damage (<= 24% cumulative); −5% direct. */
  evol_beam_pierce: {
    id: 'evol_beam_pierce',
    baseWeaponId: 'wpn_beam',
    techTier: 1,
    salvageCost: 140,
    blueprintId: null,
    singleTargetBps: 9_500,
    behaviors: [{ kind: 'pierce', extraTargets: 2, extraPierceDamageBps: 1_200 }],
    tags: ['evol_beam_pierce'],
  },

  /** Hits arc to 2 chain targets within 56 px for 6% each (<= 12% cumulative per shot); −5% direct damage. */
  evol_beam_arc: {
    id: 'evol_beam_arc',
    baseWeaponId: 'wpn_beam',
    techTier: 2,
    salvageCost: 180,
    blueprintId: 'bp_evol_beam_arc',
    singleTargetBps: 9_500,
    behaviors: [{ kind: 'arc', chainTargets: 2, chainRangeFx: 14_336, chainBps: 600 }],
    tags: ['evol_beam_arc'],
  },
};
