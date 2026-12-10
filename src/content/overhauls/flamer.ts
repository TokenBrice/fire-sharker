// Fire Sharker Refit v2 — MK-I Fire Shark (`wpn_flamer`) Overhaul seeds (docs/plans/refit-v2.md §6).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Owned by the W2 Fire Shark seat; first-pass integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024).
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). This is the Refit v2 value, kept so live boss
 * damage is unchanged until the weapon seat retunes it.
 */
export const FLAMER_BOSS_TARGET_CEILING_BPS = 13_150;

export const FLAMER_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'dragon',
    name: 'DRAGON',
    summary: 'Focus fuses the tendrils into one core.',
    cards: [
      {
        title: 'Dragon Core',
        subtitle: 'Fused core',
        summary: 'While focused, the flank tendrils stop sweeping and fuse forward into the core (+1 pierce).',
        bossFloorDeltaBps: 600,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        params: { pierceBonus: 1 },
      },
      {
        title: 'Dragon Lance',
        subtitle: 'Close penetrator',
        summary: 'The fused core gains 25% armor penetration and +20% damage within 120 px.',
        bossFloorDeltaBps: 600,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        params: { pierceBonus: 1, armorPenBps: 2_500, nearRangeFx: 30_720, nearDamageBps: 12_000 },
      },
      {
        title: 'Dragon Breath',
        subtitle: 'Capstone — furnace wall',
        summary: 'After 1.5 s of Focus the tendrils surge and a furnace wall burns ahead of you for 1.2 s, cutting ordnance; repeats every 3 s.',
        bossFloorDeltaBps: 1_000,
        bossPeakDeltaBps: 1_000,
        primitive: 'standard',
        params: {
          pierceBonus: 1,
          armorPenBps: 2_500,
          nearRangeFx: 30_720,
          nearDamageBps: 12_000,
          focusHoldTicks: 90,
          durationTicks: 72,
          periodTicks: 180,
          cutsOrdnance: true,
        },
      },
    ],
  },
  {
    key: 'hydra',
    name: 'HYDRA',
    summary: 'Flanks sweep against your movement.',
    cards: [
      {
        title: 'Hydra Steering',
        subtitle: 'Counter-sweep',
        summary: 'Unfocused, the flanks lean against your strafe: weave left and they sweep right across the centre.',
        bossFloorDeltaBps: 400,
        bossPeakDeltaBps: 400,
        primitive: 'standard',
        params: { steerMaxAng: 57 },
      },
      {
        title: 'Wide Wings',
        subtitle: 'Burning trail',
        summary: 'Sweep widens with speed (+10° at full speed); your flanks leave a 1 s trail that sets air units on fire.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { steerMaxAng: 57, sweepArcBonusAng: 28, durationTicks: 60, burnDpsSub: 2_400, burnTicks: 60 },
      },
      {
        title: 'Fire-Ring Whirls',
        subtitle: 'Capstone — orbit fireballs',
        summary: 'Up to 6 orbiting fireballs burn foes and cut ordnance; while you move they stream behind you as a wake.',
        bossFloorDeltaBps: 800,
        bossPeakDeltaBps: 800,
        primitive: 'orbit',
        params: {
          steerMaxAng: 57,
          sweepArcBonusAng: 28,
          durationTicks: 60,
          burnDpsSub: 2_400,
          burnTicks: 60,
          orbitRadiusFx: 7_168,
          orbitCap: 6,
          orbitAngVelAng: 10,
          cutsOrdnance: true,
        },
      },
    ],
  },
  {
    key: 'nova',
    name: 'NOVA',
    summary: 'Bombs stoke the flames white-hot.',
    cards: [
      {
        title: 'White-Hot',
        subtitle: 'Post-bomb surge',
        summary: 'For 6 s after a bomb, flames burn white-hot: wider flank tendrils, +1 pierce and ordnance cutting.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { durationTicks: 360, pierceBonus: 1, cutsOrdnance: true },
      },
      {
        title: 'Recycler',
        subtitle: 'Bomb refund',
        summary: 'Kills during White-Hot refill bomb fragments (5% of a bomb each), at most one bomb back per window.',
        bossFloorDeltaBps: 600,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        params: { durationTicks: 360, pierceBonus: 1, cutsOrdnance: true, fragmentBps: 20_000 },
      },
      {
        title: 'Solar Flare',
        subtitle: 'Capstone — solar anchor',
        summary: 'Each bomb leaves a 4 s solar anchor that pulses fire and pulls pickups; partner shots through it set foes alight.',
        bossFloorDeltaBps: 800,
        bossPeakDeltaBps: 800,
        primitive: 'anchor',
        params: {
          durationTicks: 360,
          pierceBonus: 1,
          cutsOrdnance: true,
          fragmentBps: 20_000,
          anchorTicks: 240,
          anchorRadiusFx: 10_240,
          anchorCap: 1,
          anchorPulseTicks: 15,
          pullRadiusFx: 24_576,
        },
      },
    ],
  },
];
