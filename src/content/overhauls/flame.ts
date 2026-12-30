// Fire Sharker Overhauls v4 — HG-9 Iron Bastion (`wpn_flame`) Breach Flak Cannon Overhaul seeds
// (docs/archive/plans/playtest-v2-bastion-chakram-stasis.md §1). Internal keys `lance` / `napalm` / `backdraft` are preserved for
// lossless `wu_flame_*` card IDs and bitmasks. Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024). Boss deltas: [floor = condition unmet, peak = met].
//
//   FLAK WALL (lance)     condition = firing Focused (`shot.firedFocused ? 10_000 : 0`). Strictly <= 150–180 px.
//   BARRAGE   (napalm)    condition = flak curtain / mine on the boss part (link 100%, mine 50%). Open sky is the floor.
//   BASTION   (backdraft) condition = Aegis flak ring touching the boss part (point blank).
// D-077: five picks floor at 1.25× or 1.30× with Aegis Flak Ring.
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). D-076: the highest legal peak (Airburst Wall +
 * Concussion Shells + Rolling Barrage Capstone focused with a curtain link on the boss, 1.58×), so no legal peak is clipped.
 */
export const FLAME_BOSS_TARGET_CEILING_BPS = 15_800;

export const FLAME_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'lance',
    name: 'FLAK WALL',
    summary: 'Focus widens the flak arc into a concussive armor-breaking wall.',
    cards: [
      {
        title: 'Airburst Wall',
        subtitle: 'Wide Focus',
        summary: 'Focus widens the flak arc +35%, adds +1 pierce and strips 35% stage armor inside the 150–180 px cap.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { coneBps: 13_500, pierceBonus: 1, armorPenBps: 3_500 },
      },
      {
        title: 'Concussion Shells',
        subtitle: 'Focus blast',
        summary: 'Focused shells deal instant +35% stage dmg, shove air foes back 24 px and JAM targets for 0.6 s.',
        // Focused fire is the instant condition: unfocused sits on the floor, focused hits peak immediately.
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_300,
        primitive: 'standard',
        params: { coneBps: 13_500, pierceBonus: 1, rampMaxBps: 3_500, jamTicks: 36, jamScaleBps: 0 },
      },
      {
        title: 'Bunker Buster',
        subtitle: 'Smoke & shatter',
        summary: 'Focused shells deal +75% stage dmg, fracture kills burst 38 px shrapnel and drop 0.8 s slow smoke.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 2_800,
        primitive: 'standard',
        params: {
          coneBps: 13_500,
          pierceBonus: 1,
          rampMaxBps: 7_500,
          jamTicks: 36,
          jamScaleBps: 0,
          burnDpsSub: 4_800,
          burnTicks: 120,
          splashRadiusFx: 9_728,
          procsPerTick: 6,
          durationTicks: 48,
          secondaryRadiusFx: 7_680,
          slowScaleBps: 5_000,
        },
      },
    ],
  },
  {
    key: 'napalm',
    name: 'BARRAGE',
    summary: 'Keep moving to fire faster, lean unfocused flak and trail pulsing mines.',
    cards: [
      {
        title: 'Recoil Strafe',
        subtitle: 'Mobile fire',
        summary: 'Moving adds +15% fire rate; unfocused strafing leans flak +/-18 deg. Bursts leave 28 px craters (3 s).',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: {
          cadenceBonusBps: 1_500,
          steerMaxAng: 51,
          durationTicks: 180,
          splashRadiusFx: 7_168,
          periodTicks: 20,
          burnDpsSub: 2_400,
          jamTicks: 20,
          jamScaleBps: 0,
        },
      },
      {
        title: 'Drop Mines',
        subtitle: 'Move & mine',
        summary: 'While moving and firing, drops a 24 px flak mine (cap 4) every 1.0 s that pulses ×2 shrapnel and jams.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'anchor',
        params: {
          cadenceBonusBps: 1_500,
          steerMaxAng: 51,
          durationTicks: 180,
          splashRadiusFx: 7_168,
          periodTicks: 60,
          burnDpsSub: 2_400,
          burnTicks: 90,
          jamTicks: 20,
          jamScaleBps: 0,
          anchorTicks: 300,
          anchorRadiusFx: 6_144,
          anchorCap: 4,
          anchorPulseTicks: 15,
          mergeRadiusFx: 3_072,
        },
      },
      {
        title: 'Rolling Barrage',
        subtitle: 'Flak curtain',
        summary: 'Drop Mines link into a 50%-slow flak curtain along your path, shredding foes and boosting boss hits.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 3_000,
        primitive: 'anchor',
        params: {
          cadenceBonusBps: 1_500,
          steerMaxAng: 51,
          durationTicks: 180,
          splashRadiusFx: 7_168,
          periodTicks: 60,
          burnDpsSub: 2_400,
          burnTicks: 90,
          jamTicks: 20,
          jamScaleBps: 0,
          anchorTicks: 300,
          anchorRadiusFx: 6_144,
          anchorCap: 4,
          anchorPulseTicks: 15,
          mergeRadiusFx: 3_072,
          slowScaleBps: 5_000,
          linkWidthFx: 2_048,
        },
      },
    ],
  },
  {
    key: 'backdraft',
    name: 'BASTION',
    summary: 'Concussive flak pulses intercept close threats and reflect incoming ordnance.',
    cards: [
      {
        title: 'Flak Screen',
        subtitle: 'Cut and burst',
        summary: 'While firing, emit a 96 px flak pulse every 1.0 s (60% volley dmg). Shells and pulses cut ordnance.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { cutsOrdnance: true, splashRadiusFx: 6_144, periodTicks: 60, nearRangeFx: 24_576, nearDamageBps: 6_000 },
      },
      {
        title: 'Counter-Battery',
        subtitle: 'Reflect',
        summary: 'Pulses fire every 0.75 s (85% volley dmg). Cut rockets and missiles ricochet back at their launcher.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { cutsOrdnance: true, reflectsOrdnance: true, splashRadiusFx: 6_144, periodTicks: 45, nearRangeFx: 24_576, nearDamageBps: 8_500 },
      },
      {
        title: 'Aegis Flak Ring',
        subtitle: 'Shield ring',
        summary: '6 flak shields orbit at 56 px, reflect ordnance, shred close foes and jam open boss guns. Covers allies.',
        bossFloorDeltaBps: 1_000,
        bossPeakDeltaBps: 1_300,
        primitive: 'orbit',
        params: {
          cutsOrdnance: true,
          reflectsOrdnance: true,
          splashRadiusFx: 6_144,
          orbitRadiusFx: 14_336,
          orbitRearmTicks: 20,
          burnDpsSub: 6_000,
          burnTicks: 90,
          orbitRadiusMaxFx: 22_528,
          orbitCap: 6,
          orbitAngVelAng: 10,
          partnerRangeFx: 24_576,
          jamTicks: 40,
          jamScaleBps: 0,
        },
      },
    ],
  },
];
