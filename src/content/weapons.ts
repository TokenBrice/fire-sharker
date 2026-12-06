// Fire Sharker v0.2 — weapon & evolution content tables.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00× · *Ang = Angle1024 · ticks @ 60 Hz.
// Emitted DPS = Σ(damageSub × count) × (60 / cooldownTicks) SubHp/s; ÷100 for HP/s.

import type { EvolutionDef, EvolutionId, WeaponDef, WeaponId } from './types';

export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = {
  // Emerald Prism Beam — continuous full-screen 360 px laser column (20 shots/s, 12 px/t, 600 % 3 === 0).
  // Escalates 2 -> 3 -> 4 -> 5 -> 6 -> 7 lanes within hard <= 38 px total width per pilot.
  // Emitted DPS (0% falloff): 196 / 295 / 410 / 550 / 720 / 920.
  wpn_beam: {
    id: 'wpn_beam',
    tiers: [
      {
        level: 1,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 490, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 490, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 775, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1280, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 350, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2304, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 350, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2304, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 650, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 650, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 375, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2816, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 375, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2816, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 1050, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1280, rangeFx: 92_160, pierce: 2, lingerTicks: 0 },
          { damageSub: 500, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1792, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 500, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1792, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 350, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3328, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 350, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3328, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 900, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 2, lingerTicks: 0 },
          { damageSub: 900, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 2, lingerTicks: 0 },
          { damageSub: 550, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2560, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 550, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2560, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 350, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3840, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 350, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3840, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 1400, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1280, rangeFx: 92_160, pierce: 2, lingerTicks: 0 },
          { damageSub: 800, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1792, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 2, lingerTicks: 0 },
          { damageSub: 800, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1792, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 2, lingerTicks: 0 },
          { damageSub: 500, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3072, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 500, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3072, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 300, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -4096, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
          { damageSub: 300, speedFx: 3072, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 4096, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 1, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hardRangeCapFx: 0,
    hitCapacitorGauge: 0,
    tags: ['wpn_beam'],
  },

  // Shark Fire Multi-Plume Torrent — 10 shots/s (600 % 6 === 0), 8 px/t, hard-capped at 250 px (69.4% screen height).
  // Close-sear falloff: 100% <= 128 px -> 75% at 250 px. Innate pierce 1 (Lv1-2) -> 2 (Lv3-4) -> 3 (Lv5-6).
  // Escalates 3 -> 4 -> 5 -> 6 -> 7 -> 8 plumes. Close emitted DPS: 215 / 325 / 460 / 625 / 825 / 1,050.
  wpn_flame: {
    id: 'wpn_flame',
    tiers: [
      {
        level: 1,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1150, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 1, lingerTicks: 0 },
          { damageSub: 500, speedFx: 2048, count: 2, spreadAng: 28, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1536, rangeFx: 64_000, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1075, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 1, lingerTicks: 0 },
          { damageSub: 1075, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 1, lingerTicks: 0 },
          { damageSub: 550, speedFx: 2048, count: 2, spreadAng: 40, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 64_000, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1500, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2560, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
          { damageSub: 950, speedFx: 2048, count: 2, spreadAng: 18, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
          { damageSub: 600, speedFx: 2048, count: 2, spreadAng: 48, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1525, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 2560, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
          { damageSub: 1525, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 2560, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
          { damageSub: 950, speedFx: 2048, count: 2, spreadAng: 18, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
          { damageSub: 650, speedFx: 2048, count: 2, spreadAng: 52, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 64_000, pierce: 2, lingerTicks: 0 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 2150, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2816, rangeFx: 64_000, pierce: 3, lingerTicks: 0 },
          { damageSub: 1350, speedFx: 2048, count: 2, spreadAng: 16, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2304, rangeFx: 64_000, pierce: 3, lingerTicks: 0 },
          { damageSub: 1000, speedFx: 2048, count: 2, spreadAng: 38, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 3, lingerTicks: 0 },
          { damageSub: 700, speedFx: 2048, count: 2, spreadAng: 64, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 64_000, pierce: 3, lingerTicks: 0 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 2150, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 2816, rangeFx: 64_000, pierce: 3, lingerTicks: 0 },
          { damageSub: 2150, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 2816, rangeFx: 64_000, pierce: 3, lingerTicks: 0 },
          { damageSub: 1400, speedFx: 2048, count: 2, spreadAng: 18, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2304, rangeFx: 64_000, pierce: 3, lingerTicks: 0 },
          { damageSub: 1000, speedFx: 2048, count: 2, spreadAng: 42, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 64_000, pierce: 3, lingerTicks: 0 },
          { damageSub: 700, speedFx: 2048, count: 2, spreadAng: 68, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 64_000, pierce: 3, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 32_768, farFx: 64_000, farBps: 7_500 },
    hardRangeCapFx: 64_000,
    hitCapacitorGauge: 0,
    tags: ['wpn_flame'],
  },

  // Cyan Chevron Fan — 10 shots/s (600 % 6 === 0), 3 -> 5 -> 7 -> 9 -> 11 -> 13 streams.
  // Falloff: 100% <= 144 px -> 90% >= 240 px.
  // Total emitted PB DPS: 200 / 310 / 440 / 600 / 800 / 1,040 (603 long at Lv 6).
  wpn_spread: {
    id: 'wpn_spread',
    tiers: [
      {
        level: 1,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1300, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 350, speedFx: 2048, count: 2, spreadAng: 44, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1500, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 600, speedFx: 2048, count: 2, spreadAng: 20, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 200, speedFx: 2048, count: 2, spreadAng: 64, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1900, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 896, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 750, speedFx: 2048, count: 2, spreadAng: 20, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 300, speedFx: 2048, count: 2, spreadAng: 56, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 200, speedFx: 2048, count: 2, spreadAng: 96, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 2300, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1000, speedFx: 2048, count: 2, spreadAng: 20, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 400, speedFx: 2048, count: 2, spreadAng: 52, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 250, speedFx: 2048, count: 2, spreadAng: 88, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 200, speedFx: 2048, count: 2, spreadAng: 124, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 2800, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1350, speedFx: 2048, count: 2, spreadAng: 18, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 450, speedFx: 2048, count: 2, spreadAng: 44, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 300, speedFx: 2048, count: 2, spreadAng: 74, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 250, speedFx: 2048, count: 2, spreadAng: 106, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 250, speedFx: 2048, count: 2, spreadAng: 136, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 3400, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1650, speedFx: 2048, count: 2, spreadAng: 16, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 550, speedFx: 2048, count: 2, spreadAng: 44, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 450, speedFx: 2048, count: 2, spreadAng: 72, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 350, speedFx: 2048, count: 2, spreadAng: 100, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 300, speedFx: 2048, count: 2, spreadAng: 122, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 200, speedFx: 2048, count: 2, spreadAng: 142, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 36_864, farFx: 61_440, farBps: 9_000 },
    hitCapacitorGauge: 0,
    tags: ['wpn_spread'],
  },

  // Volt-Seeker Swarm — 10 shots/s (600 % 6 === 0).
  // Straight center pulse needles (~35% DPS) + wing-canted homing seekers (~65% DPS, Angle1024 steering, retarget 4t).
  // Emitted DPS: 190 / 285 / 395 / 530 / 690 / 880.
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
          { damageSub: 950, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 950, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 850, speedFx: 1792, count: 4, spreadAng: 108, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1200, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1200, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 750, speedFx: 1792, count: 6, spreadAng: 120, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1550, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1550, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1024, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 950, speedFx: 1792, count: 6, spreadAng: 132, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hitCapacitorGauge: 0,
    tags: ['wpn_seeker'],
  },

  // Cobalt Hyper-Rail — 10 shots/s (600 % 6 === 0), supersonic 16 px/t (4096 fx/t), 50% armorPenBps on e.armorBps.
  // Every 4th shot (3rd with Twin-Bore) fires an automatic Hyper-Sabot (+40% center sabot dmg, +1 non-boss pierce).
  // True emitted DPS (balanced with 4th-shot Hyper-Sabot = 1.10x center average): 205 / 310 / 435 / 590 / 775 / 1,000.
  wpn_rail: {
    id: 'wpn_rail',
    tiers: [
      {
        level: 1,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1500, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 200, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 200, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 2000, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 896, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 450, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 450, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 2500, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 800, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1792, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 800, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1792, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 3500, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1025, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1025, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 4500, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 800, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 800, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 600, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3072, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 600, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3072, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 6000, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1280, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1000, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 1000, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 700, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3072, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
          { damageSub: 700, speedFx: 4096, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3072, hitboxRadiusFx: 512, rangeFx: 92_160, pierce: 0, lingerTicks: 0 },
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

  /** Plumes ignite: 18/27/36/48/60/72 HP/s for 3 s; −10% direct damage. */
  evol_flame_napalm: {
    id: 'evol_flame_napalm',
    baseWeaponId: 'wpn_flame',
    techTier: 2,
    salvageCost: 180,
    blueprintId: 'bp_evol_flame_napalm',
    singleTargetBps: 9_000,
    behaviors: [{ kind: 'burn', dpsSub: 1_800, dpsSubByLevel: [1_800, 2_700, 3_600, 4_800, 6_000, 7_200], durationTicks: 180 }],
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
