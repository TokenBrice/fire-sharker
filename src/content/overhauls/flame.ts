// Fire Sharker Overhauls v4 — HG-9 Iron Bastion (`wpn_flame`) Breach Flak Cannon Overhaul seeds
// (docs/plans/bulwark-iron-bastion-revamp.md §3). Internal keys `lance` / `napalm` / `backdraft` are preserved for
// lossless `wu_flame_*` card IDs and bitmasks. Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024). Boss deltas: [floor = condition unmet, peak = met].
//
//   BREACH   (lance)     condition = overpressure (built by held Focus, cooled at half rate unfocused). Strictly <= 180 px.
//   BARRAGE  (napalm)    condition = flak barrier / beacon on the boss part (link 100%, beacon 50%). Open sky is the floor.
//   BASTION  (backdraft) condition = Aegis flak ring touching the boss part (point blank).
// D-077: five picks floor at 1.25× or 1.30× with Aegis Flak Ring.
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). D-076: the highest legal peak (Shaped Charge +
 * Overpressure + Iron Curtain Capstone at full pressure with a link on the boss, 1.58×), so no legal peak is clipped.
 */
export const FLAME_BOSS_TARGET_CEILING_BPS = 15_800;

export const FLAME_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'lance',
    name: 'BREACH',
    summary: 'Focus narrows the flak cone into a short-range armor-cracking breach cannon.',
    cards: [
      {
        title: 'Shaped Charge',
        subtitle: 'Breach cone',
        summary: 'Focus halves the flak cone, adds +1 pierce and strips 35% of stage armor inside the 115–180 px cap.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { coneBps: 5_000, pierceBonus: 1, armorPenBps: 3_500, convergeRefBps: 8_000 },
      },
      {
        title: 'Overpressure',
        subtitle: 'Hold Focus',
        summary: 'Each 0.5 s of Focus adds +25% stage damage up to +100%. Pressure cools at half speed unfocused.',
        // Overpressure is the condition: pressure 0 sits on the floor (no cost), 4 steps on the peak.
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_300,
        primitive: 'standard',
        params: { coneBps: 5_000, pierceBonus: 1, focusHoldTicks: 30, rampMaxBps: 10_000 },
      },
      {
        title: 'Bunker Buster',
        subtitle: 'Max pressure',
        summary: 'Pressure climbs to +200%. Full pressure fractures foes; fractured kills blast 34 px tungsten shrapnel.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 2_800,
        primitive: 'standard',
        params: {
          coneBps: 5_000,
          pierceBonus: 1,
          focusHoldTicks: 30,
          rampMaxBps: 20_000,
          burnDpsSub: 4_800,
          burnTicks: 120,
          splashRadiusFx: 8_704,
          procsPerTick: 6,
        },
      },
    ],
  },
  {
    key: 'napalm',
    name: 'BARRAGE',
    summary: 'Push forward for faster flak volleys and wall off the front with flak beacons.',
    cards: [
      {
        title: 'Recoil Drive',
        subtitle: 'Forward push',
        summary: 'Pushing forward adds +15% fire rate. End-cap flak leaves 28 px craters (4 s) that shred foes and jam guns.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: {
          cadenceBonusBps: 1_500,
          durationTicks: 240,
          splashRadiusFx: 7_168,
          periodTicks: 20,
          burnDpsSub: 2_400,
          jamTicks: 20,
          jamScaleBps: 0,
        },
      },
      {
        title: 'Flak Beacons',
        subtitle: 'Plant beacon',
        summary: 'Hold still or Focus 0.2 s to plant a flak beacon (cap 4) that pulses ×2 concussive shrapnel and jams guns.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'anchor',
        params: {
          cadenceBonusBps: 1_500,
          durationTicks: 240,
          splashRadiusFx: 7_168,
          periodTicks: 20,
          burnDpsSub: 2_400,
          burnTicks: 90,
          jamTicks: 20,
          jamScaleBps: 0,
          anchorTicks: 300,
          anchorRadiusFx: 5_120,
          anchorCap: 4,
          anchorPulseTicks: 15,
          stillHoldTicks: 12,
          mergeRadiusFx: 3_072,
        },
      },
      {
        title: 'Iron Curtain',
        subtitle: 'Flak barrier',
        summary: 'Beacons link into a flak barrier that slows enemy bullets to 50%, shreds foes and boosts boss hits.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 3_000,
        primitive: 'anchor',
        params: {
          cadenceBonusBps: 1_500,
          durationTicks: 240,
          splashRadiusFx: 7_168,
          periodTicks: 20,
          burnDpsSub: 2_400,
          burnTicks: 90,
          jamTicks: 20,
          jamScaleBps: 0,
          anchorTicks: 300,
          anchorRadiusFx: 5_120,
          anchorCap: 4,
          anchorPulseTicks: 15,
          stillHoldTicks: 12,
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
