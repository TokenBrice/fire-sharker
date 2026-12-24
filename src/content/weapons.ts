// Fire Sharker v0.5 — weapon content tables.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00× · *Ang = Angle1024 · ticks @ 60 Hz.
// Emitted DPS = Σ(damageSub × count) × (60 / cooldownTicks) SubHp/s; ÷100 for HP/s.

import type { WeaponDef, WeaponId } from './types';

export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = {
  // Emerald Prism Laser — hollow-rail super-cannon (20 shots/s, cd=3, 14 px/t, 600 % 3 === 0).
  // Escalates 1 -> 2 -> 3 -> 3 -> 5 -> 5 lanes within hard <= 38 px total logical width per pilot.
  // shotClass: 1 = Core (Lv 1 center, Lv 2 both twin cores, Lv 3-6 center), 2 = Inner Prism Rails, 3 = Outer Harmonic Wings.
  // Core pierce 99 (stops on boss parts in combat.ts). 0% falloff.
  // Emitted DPS: 193.6 / 308 / 440 / 605 / 825 / 1,078.2 (balance-v5: ×1.10 over 176 / 280 / 400 / 550 / 750 / 980).
  wpn_beam: {
    id: 'wpn_beam',
    tiers: [
      {
        level: 1,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 968, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 770, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 770, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 1430, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1536, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 385, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3328, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2 },
          { damageSub: 385, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3328, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 1925, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1792, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 550, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3840, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 3, lingerTicks: 0, shotClass: 2 },
          { damageSub: 550, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3840, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 3, lingerTicks: 0, shotClass: 2 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 2585, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2048, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 605, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -3840, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 4, lingerTicks: 0, shotClass: 2 },
          { damageSub: 605, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 3840, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 4, lingerTicks: 0, shotClass: 2 },
          { damageSub: 165, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -5888, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 3 },
          { damageSub: 165, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 5888, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 3 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 3,
        emitters: [
          { damageSub: 3135, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2304, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 825, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -4096, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 2 },
          { damageSub: 825, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 4096, hitboxRadiusFx: 768, rangeFx: 92_160, pierce: 99, lingerTicks: 0, shotClass: 2 },
          { damageSub: 303, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -6400, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 4, lingerTicks: 0, shotClass: 3 },
          { damageSub: 303, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 6400, hitboxRadiusFx: 640, rangeFx: 92_160, pierce: 4, lingerTicks: 0, shotClass: 3 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hardRangeCapFx: 0,
    hitCapacitorGauge: 0,
    tags: ['wpn_beam'],
  },

  // Breach Flak Cannon (HG-9 Iron Bastion) — close-quarters breaching howitzer (cd 12->12->10->10->10->8, 5->7.5 Hz, 10 px/t).
  // Per-tier hard range cap grows 115 -> 128 -> 141 -> 154 -> 167 -> 180 px (exact 50% screen ceiling; 0 DPS past cap).
  // Falloff: 100% <= 96 px -> 80% at 180 px.
  // Shells: 3 -> 5 -> 6 -> 7 -> 8 -> 9; innate pierce: 1 -> 1 -> 2 -> 2 -> 3 -> 4.
  // Close emitted DPS: 264 / 425 / 624 / 858 / 1,176 / 1,545 HP/s.
  wpn_flame: {
    id: 'wpn_flame',
    tiers: [
      {
        level: 1,
        cooldownTicks: 12,
        hardRangeCapFx: 29_440, // 115 px
        emitters: [
          { damageSub: 2_480, speedFx: 2_560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_048, rangeFx: 29_440, pierce: 1, lingerTicks: 0 },
          { damageSub: 1_400, speedFx: 2_560, count: 2, spreadAng: 20, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_664, rangeFx: 29_440, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 12,
        hardRangeCapFx: 32_768, // 128 px
        emitters: [
          { damageSub: 2_460, speedFx: 2_560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_176, rangeFx: 32_768, pierce: 1, lingerTicks: 0 },
          { damageSub: 1_760, speedFx: 2_560, count: 2, spreadAng: 24, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_792, rangeFx: 32_768, pierce: 1, lingerTicks: 0 },
          { damageSub: 1_260, speedFx: 2_560, count: 2, spreadAng: 48, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_664, rangeFx: 32_768, pierce: 1, lingerTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 10,
        hardRangeCapFx: 36_096, // 141 px
        emitters: [
          { damageSub: 2_300, speedFx: 2_560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1_536, hitboxRadiusFx: 2_176, rangeFx: 36_096, pierce: 2, lingerTicks: 0 },
          { damageSub: 2_300, speedFx: 2_560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1_536, hitboxRadiusFx: 2_176, rangeFx: 36_096, pierce: 2, lingerTicks: 0 },
          { damageSub: 1_640, speedFx: 2_560, count: 2, spreadAng: 28, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_792, rangeFx: 36_096, pierce: 2, lingerTicks: 0 },
          { damageSub: 1_260, speedFx: 2_560, count: 2, spreadAng: 56, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_664, rangeFx: 36_096, pierce: 2, lingerTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 10,
        hardRangeCapFx: 39_424, // 154 px
        emitters: [
          { damageSub: 2_900, speedFx: 2_560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_432, rangeFx: 39_424, pierce: 2, lingerTicks: 0 },
          { damageSub: 2_160, speedFx: 2_560, count: 2, spreadAng: 26, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_048, rangeFx: 39_424, pierce: 2, lingerTicks: 0 },
          { damageSub: 1_860, speedFx: 2_560, count: 2, spreadAng: 52, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_792, rangeFx: 39_424, pierce: 2, lingerTicks: 0 },
          { damageSub: 1_680, speedFx: 2_560, count: 2, spreadAng: 78, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_664, rangeFx: 39_424, pierce: 2, lingerTicks: 0 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 10,
        hardRangeCapFx: 42_752, // 167 px
        emitters: [
          { damageSub: 3_180, speedFx: 2_560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1_536, hitboxRadiusFx: 2_432, rangeFx: 42_752, pierce: 3, lingerTicks: 0 },
          { damageSub: 3_180, speedFx: 2_560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1_536, hitboxRadiusFx: 2_432, rangeFx: 42_752, pierce: 3, lingerTicks: 0 },
          { damageSub: 2_520, speedFx: 2_560, count: 2, spreadAng: 26, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_048, rangeFx: 42_752, pierce: 3, lingerTicks: 0 },
          { damageSub: 2_200, speedFx: 2_560, count: 2, spreadAng: 54, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_920, rangeFx: 42_752, pierce: 3, lingerTicks: 0 },
          { damageSub: 1_900, speedFx: 2_560, count: 2, spreadAng: 84, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_792, rangeFx: 42_752, pierce: 3, lingerTicks: 0 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 8,
        hardRangeCapFx: 46_080, // 180 px
        emitters: [
          { damageSub: 3_160, speedFx: 2_560, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_688, rangeFx: 46_080, pierce: 4, lingerTicks: 0 },
          { damageSub: 2_520, speedFx: 2_560, count: 2, spreadAng: 26, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_304, rangeFx: 46_080, pierce: 4, lingerTicks: 0 },
          { damageSub: 2_300, speedFx: 2_560, count: 2, spreadAng: 50, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_048, rangeFx: 46_080, pierce: 4, lingerTicks: 0 },
          { damageSub: 2_020, speedFx: 2_560, count: 2, spreadAng: 74, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_920, rangeFx: 46_080, pierce: 4, lingerTicks: 0 },
          { damageSub: 1_880, speedFx: 2_560, count: 2, spreadAng: 96, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_792, rangeFx: 46_080, pierce: 4, lingerTicks: 0 },
        ],
      },
    ],
    falloff: { nearFx: 24_576, farFx: 46_080, farBps: 8_000 },
    hardRangeCapFx: 46_080,
    hitCapacitorGauge: 0,
    tags: ['wpn_flame'],
  },

  // Cyan Storm Fan — 3-class ballistic storm (cd 6->6->5->5->4->4, 10->15 Hz).
  // shotClass: 1 = Heavy Spear (9 px/t = 2304), 2 = Mid Razor Chevron (8 px/t = 2048), 3 = Horizon Crescent (7 px/t = 1792).
  // Counts: 3 -> 5 -> 8 -> 10 -> 13 -> 17 across 12 deg -> 57 deg.
  // v0.9 c1 (owner call, e1 variant `t1`): Lv1 chevrons 44 -> 34 Ang so all 3 pellets land on one target at 120 px.
  // Falloff: 100% <= 110 px -> 90% >= 220 px.
  // Flattened fan: min/max emitter damage >= 0.90 at every tier so outer lanes clear flanks
  // while every pellet still lands on a 16 px target at 36 px (Toaplan point-blanking).
  // Emitted DPS: 230.1 / 375.1 / 565.92 / 771.6 / 1,084.5 / 1,422.6 (balance-v5: ×1.15 over 200 / 326 / 492 / 670.8 / 942.75 / 1,236.75).
  // balance-v5: Lv 4–6 chevron and crescent hitboxes ×1.5 (realized boss uptime 0.20 vs the 0.31 the envelope assumes; damage stays capped by the 12 s floor).
  wpn_spread: {
    id: 'wpn_spread',
    tiers: [
      {
        level: 1,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 805, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 896, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 748, speedFx: 2048, count: 2, spreadAng: 34, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 704, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 6,
        emitters: [
          { damageSub: 805, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 748, speedFx: 2048, count: 2, spreadAng: 30, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 704, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 725, speedFx: 2048, count: 2, spreadAng: 72, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 704, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 621, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 621, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1024, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 598, speedFx: 2048, count: 2, spreadAng: 30, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 704, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 575, speedFx: 2048, count: 2, spreadAng: 68, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 704, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 564, speedFx: 1792, count: 2, spreadAng: 110, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 832, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 679, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 679, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 656, speedFx: 2048, count: 2, spreadAng: 28, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 638, speedFx: 2048, count: 2, spreadAng: 34, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 627, speedFx: 1792, count: 2, spreadAng: 98, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1344, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 615, speedFx: 1792, count: 2, spreadAng: 136, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1344, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 4,
        emitters: [
          { damageSub: 592, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 575, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 575, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 564, speedFx: 2048, count: 2, spreadAng: 26, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 558, speedFx: 2048, count: 2, spreadAng: 34, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 546, speedFx: 1792, count: 2, spreadAng: 84, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1440, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 541, speedFx: 1792, count: 2, spreadAng: 114, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1440, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 535, speedFx: 1792, count: 2, spreadAng: 144, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1440, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 4,
        emitters: [
          { damageSub: 592, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1280, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 581, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1536, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 581, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1536, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 569, speedFx: 2048, count: 2, spreadAng: 24, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 564, speedFx: 2048, count: 2, spreadAng: 30, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 558, speedFx: 2048, count: 2, spreadAng: 34, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1152, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 2 },
          { damageSub: 552, speedFx: 1792, count: 2, spreadAng: 92, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1440, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 546, speedFx: 1792, count: 2, spreadAng: 116, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1440, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 541, speedFx: 1792, count: 2, spreadAng: 140, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1440, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
          { damageSub: 535, speedFx: 1792, count: 2, spreadAng: 162, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1440, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 3 },
        ],
      },
    ],
    falloff: { nearFx: 28_160, farFx: 56_320, farBps: 9_000 },
    hitCapacitorGauge: 0,
    tags: ['wpn_spread'],
  },

  // Volt Wing-Pods — non-homing hull twin cannon + 1..4 trailing swivel wing-pods (cd=5 Lv 1-4 / cd=4 Lv 5-6).
  // shotClass: 1 = Hull Twin Cannon (10 px/t = 2560 Fx/t, ±6 px), 2 = Trailing Wing-Pod Bolts (9 px/t = 2304 Fx/t, tendrilIdx 0..3).
  // Lv 5-6 pods fire twin staggered bolts; native pierce 1-2 cuts cleanly through scout screens. 0% falloff, 360 px reach.
  // Emitted DPS: 240 / 384 / 540 / 720 / 930 / 1,200 HP/s.
  wpn_seeker: {
    id: 'wpn_seeker',
    tiers: [
      {
        level: 1,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 650, speedFx: 2_560, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 700, speedFx: 2_304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 800, speedFx: 2_560, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 0, lingerTicks: 0, shotClass: 1 },
          { damageSub: 800, speedFx: 2_304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 0 },
          { damageSub: 800, speedFx: 2_304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 1 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 900, speedFx: 2_560, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 1 },
          { damageSub: 900, speedFx: 2_304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 0 },
          { damageSub: 900, speedFx: 2_304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 1 },
          { damageSub: 900, speedFx: 2_304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 2 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 5,
        emitters: [
          { damageSub: 1_000, speedFx: 2_560, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 1 },
          { damageSub: 1_000, speedFx: 2_304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 0 },
          { damageSub: 1_000, speedFx: 2_304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 1 },
          { damageSub: 1_000, speedFx: 2_304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 2 },
          { damageSub: 1_000, speedFx: 2_304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 2, tendrilIdx: 3 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 4,
        emitters: [
          { damageSub: 900, speedFx: 2_560, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 1 },
          { damageSub: 550, speedFx: 2_304, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 0 },
          { damageSub: 550, speedFx: 2_304, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 1 },
          { damageSub: 550, speedFx: 2_304, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 2 },
          { damageSub: 550, speedFx: 2_304, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 3 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 4,
        emitters: [
          { damageSub: 1_000, speedFx: 2_560, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 1, lingerTicks: 0, shotClass: 1 },
          { damageSub: 750, speedFx: 2_304, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 0 },
          { damageSub: 750, speedFx: 2_304, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 1 },
          { damageSub: 750, speedFx: 2_304, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 2 },
          { damageSub: 750, speedFx: 2_304, count: 2, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_024, rangeFx: 92_160, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 3 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hitCapacitorGauge: 0,
    tags: ['wpn_seeker'],
  },

  // 1989 Fire Shark Flamer — static 0-deg center core(s) + continuous back-and-forth sweeping flanks (cd=3, 20 Hz, 9 px/t).
  // shotClass: 1 = static center core (sweepSide: 0), 2 = continuous triangle-wave sweeping flank (sweepSide: -1 | +1).
  // Uniform heat (0% falloff). Emitted DPS: 218.8 / 345.2 / 556.8 / 758.8 / 1,016.8 / 1,366 (balance-v5: ×1.15 over 190 / 300 / 484 / 660 / 884 / 1,188).
  // v0.9 `w50s` (WEAPONS.md §B) + c1 boss fix (agents/graphics-review/v09/c1/REPORT.md): flanks carry 40 / 45 / 45 /
  // 45 / 45 / 45% of each volley (one per side at Lv 1-4, two phase-offset per side at Lv 5-6), sweep 6 -> 100 Ang
  // over 90 t, 8-9 px wide, reach 210 / 220 / 230 px (Lv 1-2 / 3-4 / 5-6) so a pilot standing off a boss still lands
  // flank damage on it. Lv 3-6 volleys are +10% over the v0.6 budget (440 / 600 / 804 / 1,080), which pays for the
  // centre the wide flames took (core 78-87% of pre-v0.9). The drawn flame is where the damage lands.
  wpn_flamer: {
    id: 'wpn_flamer',
    tiers: [
      {
        level: 1,
        cooldownTicks: 3,
        sweepPeriodTicks: 90,
        emitters: [
          { damageSub: 656, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1280, rangeFx: 78_336, pierce: 1, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
          { damageSub: 219, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 2048, rangeFx: 53_760, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 2, sweepSide: -1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
          { damageSub: 219, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 2048, rangeFx: 53_760, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 3, sweepSide: 1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 3,
        sweepPeriodTicks: 90,
        emitters: [
          { damageSub: 474, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1280, rangeFx: 80_640, pierce: 1, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
          { damageSub: 474, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1280, rangeFx: 80_640, pierce: 1, lingerTicks: 0, shotClass: 1, tendrilIdx: 1, sweepSide: 0 },
          { damageSub: 389, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 2048, rangeFx: 53_760, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 2, sweepSide: -1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
          { damageSub: 389, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 2048, rangeFx: 53_760, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 3, sweepSide: 1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 3,
        sweepPeriodTicks: 90,
        emitters: [
          { damageSub: 765, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1408, rangeFx: 82_944, pierce: 2, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
          { damageSub: 765, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1408, rangeFx: 82_944, pierce: 2, lingerTicks: 0, shotClass: 1, tendrilIdx: 1, sweepSide: 0 },
          { damageSub: 627, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 2048, rangeFx: 56_320, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 2, sweepSide: -1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
          { damageSub: 627, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 2048, rangeFx: 56_320, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 3, sweepSide: 1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 3,
        sweepPeriodTicks: 90,
        emitters: [
          { damageSub: 1043, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1536, rangeFx: 85_248, pierce: 2, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
          { damageSub: 1043, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1536, rangeFx: 85_248, pierce: 2, lingerTicks: 0, shotClass: 1, tendrilIdx: 1, sweepSide: 0 },
          { damageSub: 854, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 2304, rangeFx: 56_320, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 2, sweepSide: -1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
          { damageSub: 854, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 2304, rangeFx: 56_320, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 3, sweepSide: 1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 3,
        sweepPeriodTicks: 90,
        emitters: [
          { damageSub: 1398, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1664, rangeFx: 87_552, pierce: 3, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
          { damageSub: 1398, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1664, rangeFx: 87_552, pierce: 3, lingerTicks: 0, shotClass: 1, tendrilIdx: 1, sweepSide: 0 },
          { damageSub: 572, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 2304, rangeFx: 58_880, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 2, sweepSide: -1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
          { damageSub: 572, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 2304, rangeFx: 58_880, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 3, sweepSide: 1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
          { damageSub: 572, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2304, hitboxRadiusFx: 2304, rangeFx: 58_880, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 4, sweepSide: -1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 45 },
          { damageSub: 572, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2304, hitboxRadiusFx: 2304, rangeFx: 58_880, pierce: 2, lingerTicks: 0, shotClass: 2, tendrilIdx: 5, sweepSide: 1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 45 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 3,
        sweepPeriodTicks: 90,
        emitters: [
          { damageSub: 1879, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -1280, hitboxRadiusFx: 1792, rangeFx: 92_160, pierce: 3, lingerTicks: 0, shotClass: 1, tendrilIdx: 0, sweepSide: 0 },
          { damageSub: 1879, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 1280, hitboxRadiusFx: 1792, rangeFx: 92_160, pierce: 3, lingerTicks: 0, shotClass: 1, tendrilIdx: 1, sweepSide: 0 },
          { damageSub: 768, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2048, hitboxRadiusFx: 2304, rangeFx: 58_880, pierce: 3, lingerTicks: 0, shotClass: 2, tendrilIdx: 2, sweepSide: -1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
          { damageSub: 768, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2048, hitboxRadiusFx: 2304, rangeFx: 58_880, pierce: 3, lingerTicks: 0, shotClass: 2, tendrilIdx: 3, sweepSide: 1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 0 },
          { damageSub: 768, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2304, hitboxRadiusFx: 2304, rangeFx: 58_880, pierce: 3, lingerTicks: 0, shotClass: 2, tendrilIdx: 4, sweepSide: -1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 45 },
          { damageSub: 768, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2304, hitboxRadiusFx: 2304, rangeFx: 58_880, pierce: 3, lingerTicks: 0, shotClass: 2, tendrilIdx: 5, sweepSide: 1, sweepStartAng: 6, sweepEndAng: 100, sweepPhaseTicks: 45 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hardRangeCapFx: 0,
    hitCapacitorGauge: 0,
    tags: ['wpn_flamer'],
  },

  // Kinetic Chakram — piercing two-phase boomerang discs (cd=12 Lv 1-2 / cd=10 Lv 3-6, 11 px/t = 2816 Fx/t, pierce 99).
  // shotClass: 1 = Core / Twin Glaives, 2 = Inner / Flank Chakrams, 3 = Outer Crescents.
  // 45% outbound + 55% return = 100% emitter.damageSub on an out-and-back slice. 0% falloff.
  // Emitted DPS: 180 / 280 / 414 / 576 / 780 / 1,056 HP/s (every emitter damageSub divisible by 100 for exact 45/55 split).
  wpn_chakram: {
    id: 'wpn_chakram',
    tiers: [
      {
        level: 1,
        cooldownTicks: 12,
        emitters: [
          { damageSub: 3_600, speedFx: 2_816, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_792, rangeFx: 58_880, pierce: 99, lingerTicks: 0, shotClass: 1 },
        ],
      },
      {
        level: 2,
        cooldownTicks: 12,
        emitters: [
          { damageSub: 2_800, speedFx: 2_816, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2_560, hitboxRadiusFx: 1_792, rangeFx: 62_720, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 2_800, speedFx: 2_816, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2_560, hitboxRadiusFx: 1_792, rangeFx: 62_720, pierce: 99, lingerTicks: 0, shotClass: 1 },
        ],
      },
      {
        level: 3,
        cooldownTicks: 10,
        emitters: [
          { damageSub: 3_100, speedFx: 2_816, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_304, rangeFx: 66_560, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 1_900, speedFx: 2_816, count: 2, spreadAng: 68, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_536, rangeFx: 66_560, pierce: 99, lingerTicks: 0, shotClass: 2 },
        ],
      },
      {
        level: 4,
        cooldownTicks: 10,
        emitters: [
          { damageSub: 2_800, speedFx: 2_816, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2_048, hitboxRadiusFx: 2_304, rangeFx: 69_120, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 2_800, speedFx: 2_816, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2_048, hitboxRadiusFx: 2_304, rangeFx: 69_120, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 2_000, speedFx: 2_816, count: 2, spreadAng: 92, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_792, rangeFx: 69_120, pierce: 99, lingerTicks: 0, shotClass: 2 },
        ],
      },
      {
        level: 5,
        cooldownTicks: 10,
        emitters: [
          { damageSub: 4_000, speedFx: 2_816, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_560, rangeFx: 71_680, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 2_600, speedFx: 2_816, count: 2, spreadAng: 56, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_048, rangeFx: 71_680, pierce: 99, lingerTicks: 0, shotClass: 2 },
          { damageSub: 1_900, speedFx: 2_816, count: 2, spreadAng: 126, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_792, rangeFx: 71_680, pierce: 99, lingerTicks: 0, shotClass: 3 },
        ],
      },
      {
        level: 6,
        cooldownTicks: 10,
        emitters: [
          { damageSub: 3_800, speedFx: 2_816, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: -2_304, hitboxRadiusFx: 2_560, rangeFx: 74_240, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 3_800, speedFx: 2_816, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: 2_304, hitboxRadiusFx: 2_560, rangeFx: 74_240, pierce: 99, lingerTicks: 0, shotClass: 1 },
          { damageSub: 2_800, speedFx: 2_816, count: 2, spreadAng: 68, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 2_048, rangeFx: 74_240, pierce: 99, lingerTicks: 0, shotClass: 2 },
          { damageSub: 2_200, speedFx: 2_816, count: 2, spreadAng: 136, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: 1_792, rangeFx: 74_240, pierce: 99, lingerTicks: 0, shotClass: 3 },
        ],
      },
    ],
    falloff: { nearFx: 92_160, farFx: 92_160, farBps: 10_000 },
    hitCapacitorGauge: 0,
    tags: ['wpn_chakram'],
  },
};
