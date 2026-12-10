// Fire Sharker Refit v2 — HG-9 Torch Bulwark (`wpn_flame`) Overhaul seeds (docs/plans/refit-v2.md §6).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Owned by the W2 Torch Bulwark seat; first-pass integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024).
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). This is the Refit v2 value, kept so live boss
 * damage is unchanged until the weapon seat retunes it.
 */
export const FLAME_BOSS_TARGET_CEILING_BPS = 13_150;

export const FLAME_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'lance',
    name: 'LANCE',
    summary: 'Focus narrows the torch into a jet that heats up while held.',
    cards: [
      {
        title: 'Jet Lance',
        subtitle: 'Focused jet',
        summary: 'While focused, the cone narrows to 50% with +40% reach and +1 pierce.',
        bossFloorDeltaBps: 600,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        params: { coneBps: 5_000, reachBps: 14_000, pierceBonus: 1 },
      },
      {
        title: 'Heat Build',
        subtitle: 'Held-focus heat',
        summary: 'Every 0.5 s of unbroken Focus adds a heat step (max 4): +20% damage per step vs non-boss. Releasing Focus dumps the heat.',
        // LANCE heat ramp (D-075): the floor is the rank I share (heat 0), the peak is reached at full heat.
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        params: { coneBps: 5_000, reachBps: 14_000, pierceBonus: 1, focusHoldTicks: 30, rampMaxBps: 8_000 },
      },
      {
        title: 'White Heat',
        subtitle: 'Capstone — white-hot jet',
        summary: 'Heat climbs to 8 steps (+160% vs non-boss). At full heat LANCE hits ignite; burning foes burst into fireballs that scorch nearby air.',
        // LANCE heat ramp (D-075): the floor is the rank I share (heat 0), the peak is reached at full heat.
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 1_000,
        primitive: 'standard',
        params: {
          coneBps: 5_000,
          reachBps: 14_000,
          pierceBonus: 1,
          focusHoldTicks: 30,
          rampMaxBps: 16_000,
          burnDpsSub: 4_800,
          burnTicks: 120,
          splashRadiusFx: 8_192,
          procsPerTick: 6,
        },
      },
    ],
  },
  {
    key: 'napalm',
    name: 'NAPALM',
    summary: 'Burning ground that silences guns.',
    cards: [
      {
        title: 'Scorched Earth',
        subtitle: 'Burning ground',
        summary: 'Flames leave 3 s of burning ground; ground units and turrets inside burn and cannot fire.',
        bossFloorDeltaBps: 400,
        bossPeakDeltaBps: 400,
        primitive: 'standard',
        params: { durationTicks: 180, splashRadiusFx: 5_120, periodTicks: 20, burnDpsSub: 2_400, jamTicks: 20, jamScaleBps: 0 },
      },
      {
        title: 'Slag Anchors',
        subtitle: 'Hold to plant',
        summary: 'Hold still for 0.5 s to plant a slag anchor at your flame tip (max 4); anchors pulse fire and jam the ground.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'anchor',
        params: {
          durationTicks: 180,
          splashRadiusFx: 5_120,
          periodTicks: 20,
          burnDpsSub: 2_400,
          burnTicks: 90,
          jamTicks: 20,
          jamScaleBps: 0,
          anchorTicks: 300,
          anchorRadiusFx: 5_120,
          anchorCap: 4,
          anchorPulseTicks: 15,
          stillHoldTicks: 30,
        },
      },
      {
        title: 'Firewall',
        subtitle: 'Capstone — linked wall',
        summary: 'Anchors link into a wall of fire: air crossing it ignites and enemy bullets crossing a link slow to 65%.',
        bossFloorDeltaBps: 800,
        bossPeakDeltaBps: 800,
        primitive: 'anchor',
        params: {
          durationTicks: 180,
          splashRadiusFx: 5_120,
          periodTicks: 20,
          burnDpsSub: 2_400,
          burnTicks: 90,
          jamTicks: 20,
          jamScaleBps: 0,
          anchorTicks: 300,
          anchorRadiusFx: 5_120,
          anchorCap: 4,
          anchorPulseTicks: 15,
          stillHoldTicks: 30,
          slowScaleBps: 6_500,
          linkWidthFx: 2_048,
        },
      },
    ],
  },
  {
    key: 'backdraft',
    name: 'BACKDRAFT',
    summary: 'Flames cut ordnance and send it back.',
    cards: [
      {
        title: 'Ordnance Cutter',
        subtitle: 'Cuts ordnance',
        summary: 'Flames destroy missiles, mines and rockets (never standard bullets).',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { cutsOrdnance: true },
      },
      {
        title: 'Return to Sender',
        subtitle: 'Reflected ordnance',
        summary: 'Flames touching missiles or rockets send them back at their launcher; cut mines burst against air.',
        bossFloorDeltaBps: 600,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        params: { cutsOrdnance: true, reflectsOrdnance: true, splashRadiusFx: 6_144 },
      },
      {
        title: 'Thermal Aegis Ring',
        subtitle: 'Capstone — cutter ring',
        summary: 'Up to 6 orbiting flame cutters; while your partner is within 96 px the ring circles you both, wider.',
        bossFloorDeltaBps: 800,
        bossPeakDeltaBps: 800,
        primitive: 'orbit',
        params: {
          cutsOrdnance: true,
          reflectsOrdnance: true,
          splashRadiusFx: 6_144,
          orbitRadiusFx: 6_144,
          orbitRadiusMaxFx: 18_432,
          orbitCap: 6,
          orbitAngVelAng: 10,
          partnerRangeFx: 24_576,
        },
      },
    ],
  },
];
