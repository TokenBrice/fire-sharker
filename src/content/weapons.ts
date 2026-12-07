// Fire Sharker v0.5 — weapon & evolution content tables.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00× · *Ang = Angle1024 · ticks @ 60 Hz.
// Emitted DPS = Σ(damageSub × count) × (60 / cooldownTicks) SubHp/s; ÷100 for HP/s.

import type { EvolutionDef, EvolutionId, WeaponDef, WeaponId } from './types';

export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = {
  // Emerald Prism Laser — hollow-rail super-cannon (20 shots/s, cd=3, 14 px/t, 600 % 3 === 0).
  // Escalates 1 -> 2 -> 3 -> 3 -> 5 -> 5 lanes within hard <= 38 px total logical width per pilot.
  // shotClass: 1 = Core (Lv 1 center, Lv 2 both twin cores, Lv 3-6 center), 2 = Inner Prism Rails, 3 = Outer Harmonic Wings.
  // Core pierce 99 (stops on boss parts in combat.ts). 0% falloff.
  // Emitted DPS: 176 / 280 / 400 / 550 / 750 / 980.
  wpn_beam: {
    id: 'wpn_beam',
    tiers: [
      {
        level: 1,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 880, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 700, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 700, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 1300, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1536, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 350, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3328, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2 },
          { damageSub: 350, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3328, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 1750, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 500, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3840, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 3, lingerTicks: 0, shotClass: 2 },
          { damageSub: 500, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3840, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 3, lingerTicks: 0, shotClass: 2 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 2350, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 550, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3840, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 4, lingerTicks: 0, shotClass: 2 },
          { damageSub: 550, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3840, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 4, lingerTicks: 0, shotClass: 2 },
          { damageSub: 150, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -5888, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 3 },
          { damageSub: 150, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 5888, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 3 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 2850, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2304, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 750, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -4096, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 2 },
          { damageSub: 750, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 4096, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 2 },
          { damageSub: 275, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -6400, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 4, lingerTicks: 0, shotClass: 3 },
          { damageSub: 275, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 6400, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 4, lingerTicks: 0, shotClass: 3 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hardRangeCapFx: 0,
    hitCapacitorGauge: 0,
    tags: ['wpn_beam'],
  },

  // Shark Plasma Torch — Cobalt blue-hot limited-reach brawler (cd 6->6->5->5->5->4, 10->15 Hz, 8 px/t).
  // Per-tier hard range cap grows 170 -> 190 -> 210 -> 228 -> 244 -> 260 px (0 DPS past cap).
  // Close-sear falloff: 100% <= 96 px -> 65% at 260 px + 25% Close Armor-Melt (<= 96 px) on e.armorBps.
  // Nozzles: 1 -> 3 -> 5 -> 7 -> 8 -> 9; innate pierce: 1 -> 2 -> 2 -> 3 -> 4 -> 5.
  // Close emitted DPS: 200 / 320 / 456 / 636 / 876 / 1,200.
  wpn_flame: {
    id: 'wpn_flame',
    tiers: [
      {
        level: 1,
        cooldownTicks: 6,
        hardRangeCapFx: 43_520, // 170 px
        emitters: [
          { damageSub: 2000, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2176, rangeFx: 43_520, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 6,
        hardRangeCapFx: 48_640, // 190 px
        emitters: [
          { damageSub: 1600, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2304, rangeFx: 48_640, pierce: 2, lingerTicks: 0 },
          { damageSub: 800, speedFx: 2048, count: 2, spreadAng: 36, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 48_640, pierce: 2, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 5,
        hardRangeCapFx: 53_760, // 210 px
        emitters: [
          { damageSub: 1300, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2560, rangeFx: 53_760, pierce: 2, lingerTicks: 0 },
          { damageSub: 750, speedFx: 2048, count: 2, spreadAng: 28, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 53_760, pierce: 2, lingerTicks: 0 },
          { damageSub: 500, speedFx: 2048, count: 2, spreadAng: 58, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 53_760, pierce: 2, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 5,
        hardRangeCapFx: 58_368, // 228 px
        emitters: [
          { damageSub: 1500, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2688, rangeFx: 58_368, pierce: 3, lingerTicks: 0 },
          { damageSub: 850, speedFx: 2048, count: 2, spreadAng: 24, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2304, rangeFx: 58_368, pierce: 3, lingerTicks: 0 },
          { damageSub: 600, speedFx: 2048, count: 2, spreadAng: 52, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 58_368, pierce: 3, lingerTicks: 0 },
          { damageSub: 450, speedFx: 2048, count: 2, spreadAng: 80, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 58_368, pierce: 3, lingerTicks: 0 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 5,
        hardRangeCapFx: 62_464, // 244 px
        emitters: [
          { damageSub: 1350, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 2816, rangeFx: 62_464, pierce: 4, lingerTicks: 0 },
          { damageSub: 1350, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 2816, rangeFx: 62_464, pierce: 4, lingerTicks: 0 },
          { damageSub: 950, speedFx: 2048, count: 2, spreadAng: 24, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2304, rangeFx: 62_464, pierce: 4, lingerTicks: 0 },
          { damageSub: 700, speedFx: 2048, count: 2, spreadAng: 56, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 62_464, pierce: 4, lingerTicks: 0 },
          { damageSub: 650, speedFx: 2048, count: 2, spreadAng: 94, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 62_464, pierce: 4, lingerTicks: 0 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 4,
        hardRangeCapFx: 66_560, // 260 px
        emitters: [
          { damageSub: 1800, speedFx: 2048, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 3072, rangeFx: 66_560, pierce: 5, lingerTicks: 0 },
          { damageSub: 1100, speedFx: 2048, count: 2, spreadAng: 26, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2560, rangeFx: 66_560, pierce: 5, lingerTicks: 0 },
          { damageSub: 850, speedFx: 2048, count: 2, spreadAng: 52, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2304, rangeFx: 66_560, pierce: 5, lingerTicks: 0 },
          { damageSub: 650, speedFx: 2048, count: 2, spreadAng: 78, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 66_560, pierce: 5, lingerTicks: 0 },
          { damageSub: 500, speedFx: 2048, count: 2, spreadAng: 104, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 66_560, pierce: 5, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 24_576, farFx: 66_560, farBps: 6_500 },
    hardRangeCapFx: 66_560,
    hitCapacitorGauge: 0,
    tags: ['wpn_flame'],
  },

  // Cyan Storm Fan — 3-class ballistic storm (cd 6->6->5->5->4->4, 10->15 Hz).
  // shotClass: 1 = Heavy Spear (9 px/t = 2304), 2 = Mid Razor Chevron (8 px/t = 2048), 3 = Horizon Crescent (7 px/t = 1792).
  // Counts: 3 -> 5 -> 8 -> 10 -> 13 -> 17 across 18.3 deg -> 81.6 deg.
  // Falloff: 100% <= 110 px -> 90% >= 220 px.
  // Emitted DPS: 190 / 305 / 444 / 612 / 840 / 1,140.
  wpn_spread: {
    id: 'wpn_spread',
    tiers: [
      {
        level: 1,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1100, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 896, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 400, speedFx: 2048, count: 2, spreadAng: 52, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 704, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 1250, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 550, speedFx: 2048, count: 2, spreadAng: 36, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 704, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 350, speedFx: 2048, count: 2, spreadAng: 88, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 704, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 900, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 900, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 450, speedFx: 2048, count: 2, spreadAng: 40, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 704, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 200, speedFx: 2048, count: 2, spreadAng: 84, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 704, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 300, speedFx: 1792, count: 2, spreadAng: 128, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 832, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 950, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 950, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 550, speedFx: 2048, count: 2, spreadAng: 38, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 450, speedFx: 2048, count: 2, spreadAng: 80, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 325, speedFx: 1792, count: 2, spreadAng: 124, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 896, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 275, speedFx: 1792, count: 2, spreadAng: 164, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 896, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 4,
        emitters: [
          { damageSub: 900, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 650, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 650, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 450, speedFx: 2048, count: 2, spreadAng: 36, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 375, speedFx: 2048, count: 2, spreadAng: 76, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 325, speedFx: 1792, count: 2, spreadAng: 118, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 960, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 300, speedFx: 1792, count: 2, spreadAng: 158, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 960, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 250, speedFx: 1792, count: 2, spreadAng: 198, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 960, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 4,
        emitters: [
          { damageSub: 1000, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1280, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 750, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 750, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 525, speedFx: 2048, count: 2, spreadAng: 30, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 450, speedFx: 2048, count: 2, spreadAng: 62, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 375, speedFx: 2048, count: 2, spreadAng: 94, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 350, speedFx: 1792, count: 2, spreadAng: 128, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 960, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 325, speedFx: 1792, count: 2, spreadAng: 162, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 960, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 300, speedFx: 1792, count: 2, spreadAng: 196, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 960, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 225, speedFx: 1792, count: 2, spreadAng: 232, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 960, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
        ],
      },
    ],
    falloff: { nearFx: 28_160, farFx: 56_320, farBps: 9_000 },
    hitCapacitorGauge: 0,
    tags: ['wpn_spread'],
  },

  // Volt-Seeker Swarm — 100% homing Macross circus (cd=8 flat, 7.5 salvos/s, 600 % 8 === 0).
  // Counts: 2 -> 4 -> 8 -> 10 -> 12 -> 16 missiles/salvo (up to 120/s at Lv 6!).
  // shotClass: 3 = Heavy Cruise Seekers (1664 fx/t = 6.5 px/t, Lv 3-6), 0 = Agile Micro-Seekers (1920 fx/t = 7.5 px/t).
  // 80t fuel (153_600 / 133_120 Fx), 0% falloff.
  // Emitted DPS: 168 / 270 / 384 / 522 / 702 / 930.
  wpn_seeker: {
    id: 'wpn_seeker',
    tiers: [
      {
        level: 1,
        cooldownTicks: 8,
        emitters: [
          { damageSub: 1120, speedFx: 1920, count: 2, spreadAng: 204, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 153_600, pierce: 0, lingerTicks: 0, shotClass: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 8,
        emitters: [
          { damageSub: 940, speedFx: 1920, count: 2, spreadAng: 182, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 153_600, pierce: 0, lingerTicks: 0, shotClass: 0 },
          { damageSub: 860, speedFx: 1920, count: 2, spreadAng: 302, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 153_600, pierce: 0, lingerTicks: 0, shotClass: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 8,
        emitters: [
          { damageSub: 1060, speedFx: 1664, count: 2, spreadAng: 96, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 960, rangeFx: 133_120, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 500, speedFx: 1920, count: 6, spreadAng: 342, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 153_600, pierce: 0, lingerTicks: 0, shotClass: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 8,
        emitters: [
          { damageSub: 1380, speedFx: 1664, count: 2, spreadAng: 102, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1024, rangeFx: 133_120, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 525, speedFx: 1920, count: 8, spreadAng: 370, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 153_600, pierce: 0, lingerTicks: 0, shotClass: 0 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 8,
        emitters: [
          { damageSub: 1780, speedFx: 1664, count: 2, spreadAng: 114, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1088, rangeFx: 133_120, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 580, speedFx: 1920, count: 10, spreadAng: 398, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 153_600, pierce: 0, lingerTicks: 0, shotClass: 0 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 8,
        emitters: [
          { damageSub: 2000, speedFx: 1664, count: 2, spreadAng: 114, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 133_120, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 600, speedFx: 1920, count: 14, spreadAng: 426, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 640, rangeFx: 153_600, pierce: 0, lingerTicks: 0, shotClass: 0 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hitCapacitorGauge: 0,
    tags: ['wpn_seeker'],
  },

  // 1989 Fire Shark Flamer — static 0-deg center core(s) + continuous back-and-forth sweeping flanks (cd=3, 20 Hz, 9 px/t).
  // shotClass: 1 = static center core (sweepSide: 0), 2 = continuous triangle-wave sweeping flank (sweepSide: -1 | +1).
  // Uniform heat (0% falloff). Emitted DPS: 190 / 300 / 440 / 600 / 804 / 1,080.
  wpn_flamer: {
    id: 'wpn_flamer',
    tiers: [
      {
        level: 1,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 950, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1280, rangeFx: 78_336, pierce: 1, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 750, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1280, rangeFx: 80_640, pierce: 1, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
          { damageSub: 750, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1280, rangeFx: 80_640, pierce: 1, lingerTicks: 0, shotClass: 1, tendrilIdx: 1, sweepSide: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 3,
        sweepPeriodTicks: 120,
        emitters: [
          { damageSub: 850, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1408, rangeFx: 82_944, pierce: 2, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
          { damageSub: 850, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1408, rangeFx: 82_944, pierce: 2, lingerTicks: 0, shotClass: 1, tendrilIdx: 1, sweepSide: 0 },
          { damageSub: 250, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 1152, rangeFx: 71_424, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 2, sweepSide: -1, sweepStartAng: 22, sweepEndAng: 137, sweepPhaseTicks: 0, focusStartAng: 8, focusEndAng: 28 },
          { damageSub: 250, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 1152, rangeFx: 71_424, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 3, sweepSide: 1, sweepStartAng: 22, sweepEndAng: 137, sweepPhaseTicks: 0, focusStartAng: 8, focusEndAng: 28 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 3,
        sweepPeriodTicks: 150,
        emitters: [
          { damageSub: 1120, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1536, rangeFx: 85_248, pierce: 2, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
          { damageSub: 1120, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1536, rangeFx: 85_248, pierce: 2, lingerTicks: 0, shotClass: 1, tendrilIdx: 1, sweepSide: 0 },
          { damageSub: 380, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2304, hitboxRadiusFx: 1280, rangeFx: 73_728, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 2, sweepSide: -1, sweepStartAng: 22, sweepEndAng: 171, sweepPhaseTicks: 0, focusStartAng: 8, focusEndAng: 30 },
          { damageSub: 380, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2304, hitboxRadiusFx: 1280, rangeFx: 73_728, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 3, sweepSide: 1, sweepStartAng: 22, sweepEndAng: 171, sweepPhaseTicks: 0, focusStartAng: 8, focusEndAng: 30 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 3,
        sweepPeriodTicks: 150,
        emitters: [
          { damageSub: 1400, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1664, rangeFx: 87_552, pierce: 3, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
          { damageSub: 1400, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1664, rangeFx: 87_552, pierce: 3, lingerTicks: 0, shotClass: 1, tendrilIdx: 1, sweepSide: 0 },
          { damageSub: 305, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 1280, rangeFx: 78_336, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 2, sweepSide: -1, sweepStartAng: 28, sweepEndAng: 171, sweepPhaseTicks: 0, focusStartAng: 8, focusEndAng: 30 },
          { damageSub: 305, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 1280, rangeFx: 78_336, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 3, sweepSide: 1, sweepStartAng: 28, sweepEndAng: 171, sweepPhaseTicks: 0, focusStartAng: 8, focusEndAng: 30 },
          { damageSub: 305, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2304, hitboxRadiusFx: 1280, rangeFx: 78_336, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 4, sweepSide: -1, sweepStartAng: 28, sweepEndAng: 171, sweepPhaseTicks: 75, focusStartAng: 8, focusEndAng: 30 },
          { damageSub: 305, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2304, hitboxRadiusFx: 1280, rangeFx: 78_336, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 5, sweepSide: 1, sweepStartAng: 28, sweepEndAng: 171, sweepPhaseTicks: 75, focusStartAng: 8, focusEndAng: 30 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 3,
        sweepPeriodTicks: 150,
        emitters: [
          { damageSub: 2000, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1792, rangeFx: 92_160, pierce: 3, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
          { damageSub: 2000, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1792, rangeFx: 92_160, pierce: 3, lingerTicks: 0, shotClass: 1, tendrilIdx: 1, sweepSide: 0 },
          { damageSub: 350, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 1408, rangeFx: 80_640, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 2, sweepSide: -1, sweepStartAng: 28, sweepEndAng: 176, sweepPhaseTicks: 0, focusStartAng: 8, focusEndAng: 32 },
          { damageSub: 350, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 1408, rangeFx: 80_640, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 3, sweepSide: 1, sweepStartAng: 28, sweepEndAng: 176, sweepPhaseTicks: 0, focusStartAng: 8, focusEndAng: 32 },
          { damageSub: 350, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2304, hitboxRadiusFx: 1408, rangeFx: 80_640, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 4, sweepSide: -1, sweepStartAng: 28, sweepEndAng: 176, sweepPhaseTicks: 75, focusStartAng: 8, focusEndAng: 32 },
          { damageSub: 350, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2304, hitboxRadiusFx: 1408, rangeFx: 80_640, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 5, sweepSide: 1, sweepStartAng: 28, sweepEndAng: 176, sweepPhaseTicks: 75, focusStartAng: 8, focusEndAng: 32 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hardRangeCapFx: 0,
    hitCapacitorGauge: 0,
    tags: ['wpn_flamer'],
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

  /** Plumes ignite: 18/24/36/48/60/72 HP/s for 3 s; −10% direct damage. */
  evol_flame_napalm: {
    id: 'evol_flame_napalm',
    baseWeaponId: 'wpn_flame',
    techTier: 2,
    salvageCost: 180,
    blueprintId: 'bp_evol_flame_napalm',
    singleTargetBps: 9_000,
    behaviors: [{ kind: 'burn', dpsSub: 1_800, dpsSubByLevel: [1_800, 2_400, 3_600, 4_800, 6_000, 7_200], durationTicks: 180 }],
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
