// Fire Sharker Overhauls v4 — MK-I Fire Shark (`wpn_flamer`) Overhaul seeds (docs/archive/plans/overhauls-v4.md §3; the bonuses
// of overhauls-v3.md §4).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024). Stage damage multipliers that have no params key live
// next to the handler (`src/sim/systems/weapons/flamer.ts`).
//
// Boss conditions (D-076 and D-077). Hydra and Nova I–II have equal floor and peak bonuses.
//   DRAGON — I: fired focused; II: fired focused and hitting close (full within 120 px, tapering to 0 at 260 px); III: fired inside a Dragon Breath surge,
//   HYDRA  — III: the plane's speed (0 = still, 10_000 = full unfocused speed),
//   NOVA   — III: fired inside the White-Hot window.
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). Every legal Fire Shark peak sum stays below it
 * (max 15_900: Solar Flare + Dragon Core + Dragon Lance).
 */
export const FLAMER_BOSS_TARGET_CEILING_BPS = 16_000;

export const FLAMER_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'dragon',
    name: 'DRAGON',
    summary: 'Focus fuses the tendrils into one burning core.',
    cards: [
      {
        title: 'Dragon Core',
        subtitle: 'Fused core',
        summary: 'Focus fuses flanks into the core for 360 px of reach, +40% damage and +1 pierce.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 900,
        primitive: 'standard',
        params: { pierceBonus: 1, convergeRefBps: 7_000 },
      },
      {
        title: 'Dragon Lance',
        subtitle: 'Close penetrator',
        summary: 'Fused flames pierce 40% of armor. Gain +60% damage up close and +40% at 120 px, fading out by 260 px.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        // Stage ramp (balance-v5): +60% within 48 px of flight, +40% at 120 px, ×1.00 at 260 px. Boss condition full
        // within 120 px, tapering to 0 at 260 px.
        params: {
          pierceBonus: 1,
          armorPenBps: 4_000,
          nearInnerFx: 12_288,
          nearPeakBps: 16_000,
          nearRangeFx: 30_720,
          nearDamageBps: 14_000,
          nearOuterFx: 66_560,
        },
      },
      {
        title: 'Dragon Breath',
        subtitle: 'Furnace wall',
        summary: 'Focus for 1 s to surge for 1.5 s. Flames hit ×3 and a wall 112 px ahead burns enemies and cuts ordnance.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 3_300,
        primitive: 'standard',
        params: {
          pierceBonus: 1,
          armorPenBps: 4_000,
          nearRangeFx: 30_720,
          nearDamageBps: 14_000,
          focusHoldTicks: 60,
          durationTicks: 90,
          periodTicks: 150,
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
        summary: 'Flanks reach 25% farther and sweep against your strafe over a 50% wider arc.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { steerMaxAng: 57, sweepArcBonusAng: 47 },
      },
      {
        title: 'Wide Wings',
        subtitle: 'Burning trail',
        summary: 'Speed widens the sweep by up to 20°. Your plane leaves a 1.5 s trail that burns air and ground.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { steerMaxAng: 57, sweepArcBonusAng: 47, flankAng: 57, durationTicks: 90, burnDpsSub: 12_000, burnTicks: 90, hitsGround: true },
      },
      {
        title: 'Fire-Ring Whirls',
        subtitle: 'Orbit fireballs',
        summary: '6 fireballs orbit and cut ordnance. Move to make them trail, hit twice and fire embers ahead every 0.4 s.',
        bossFloorDeltaBps: 1_000,
        bossPeakDeltaBps: 1_200,
        primitive: 'orbit',
        params: {
          steerMaxAng: 57,
          sweepArcBonusAng: 47,
          flankAng: 57,
          durationTicks: 90,
          burnDpsSub: 12_000,
          burnTicks: 90,
          hitsGround: true,
          orbitRadiusFx: 12_288,
          orbitRearmTicks: 15,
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
        summary: 'Bombs grant 6 s of White-Hot flames with a wider sweep, +50% damage, +1 pierce and ordnance cuts.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { durationTicks: 360, pierceBonus: 1, cutsOrdnance: true, sweepArcBonusAng: 47 },
      },
      {
        title: 'Recycler',
        subtitle: 'Bomb refund',
        summary: 'Boss hits earn bomb fragments. White-Hot kills refill at 3× speed, up to one bomb per window.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { durationTicks: 360, pierceBonus: 1, cutsOrdnance: true, sweepArcBonusAng: 47, fragmentBps: 30_000 },
      },
      {
        title: 'Solar Flare',
        subtitle: 'Solar anchor',
        summary: 'Bombs plant a 4 s sun. White-Hot lasts 8 s, +0.25 s per kill and +1 s per boss part, up to 12 s.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 3_400,
        primitive: 'anchor',
        params: {
          durationTicks: 480,
          pierceBonus: 1,
          cutsOrdnance: true,
          sweepArcBonusAng: 47,
          fragmentBps: 30_000,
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
