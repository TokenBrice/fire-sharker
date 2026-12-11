// Fire Sharker Overhauls v4 — MK-I Fire Shark (`wpn_flamer`) Overhaul seeds (docs/plans/overhauls-v4.md §3; the bonuses
// of overhauls-v3.md §4).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024). Stage damage multipliers that have no params key live
// next to the handler (`src/sim/systems/weapons/flamer.ts`).
//
// Boss declaration (D-076, amended by D-077): every card is two-state. The condition of each family is
//   DRAGON — I: fired focused; II: fired focused and hitting close (full within 120 px, tapering to 0 at 176 px); III: fired inside a Dragon Breath surge,
//   HYDRA  — the plane's speed (0 = still, 10_000 = full unfocused speed),
//   NOVA   — fired inside the White-Hot window.
// v4 removed every cost (Breath's idle core, Steering's still flanks, the Whirls' forward core, NOVA's cold flames), so
// no floor delta is negative: a build whose conditions are unmet plays at least the plain weapon on bosses (≥ 1.00×).
// Fire-Ring Whirls' peak rose by the removed core cost (−150 → +100). Each family's rank I floor carries the measured
// geometry / rounding shortfall of the calibration (v07Balance, every legal mask at 60 / 140 px): Hydra's wider arc
// realizes 0.983× of a 1.00× target at 60 px (Hydra Steering +200), the fused Dragon lanes 0.989× focused at 60 px
// (Dragon Core +150). White-Hot +100 (W10d): with its full sweep and wider flanks in the boss model, a live White-Hot
// volley off-axis pays one more per-hit rounding step than the plain plane (0.995–0.999× of a +50 floor at Lv 1).
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). Every legal Fire Shark peak sum stays below it
 * (max 15_700: Solar Flare + Dragon Core + Dragon Lance, or Dragon Breath + Hydra Steering + White-Hot).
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
        summary: 'Focus fuses the flanks into the core: +40% damage, +1 pierce. Release Focus to sweep again.',
        bossFloorDeltaBps: 150,
        bossPeakDeltaBps: 900,
        primitive: 'standard',
        params: { pierceBonus: 1 },
      },
      {
        title: 'Dragon Lance',
        subtitle: 'Close penetrator',
        summary: 'The fused core pierces 40% of armor: up to +60% point-blank, +40% at 120 px, fading out by 176 px.',
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        // Stage ramp (balance-v5): +60% within 48 px of flight, +40% at 120 px, ×1.00 at 176 px. Boss condition full
        // within 120 px, tapering to 0 at 176 px.
        params: {
          pierceBonus: 1,
          armorPenBps: 4_000,
          nearInnerFx: 12_288,
          nearPeakBps: 16_000,
          nearRangeFx: 30_720,
          nearDamageBps: 14_000,
          nearOuterFx: 45_056,
        },
      },
      {
        title: 'Dragon Breath',
        subtitle: 'Furnace wall',
        summary: 'After 1 s of Focus, flames surge 1.5 s: ×3 damage, cut ordnance. Release pauses the charge.',
        bossFloorDeltaBps: 0,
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
        summary: 'Flanks sweep against your strafe over a 50% wider arc.',
        bossFloorDeltaBps: 200,
        bossPeakDeltaBps: 400,
        primitive: 'standard',
        params: { steerMaxAng: 57, sweepArcBonusAng: 47 },
      },
      {
        title: 'Wide Wings',
        subtitle: 'Burning trail',
        summary: 'Speed widens the sweep +20°. Flanks leave a 1.5 s fire trail that burns air and ground.',
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 300,
        primitive: 'standard',
        params: { steerMaxAng: 57, sweepArcBonusAng: 47, flankAng: 57, durationTicks: 90, burnDpsSub: 12_000, burnTicks: 90, hitsGround: true },
      },
      {
        title: 'Fire-Ring Whirls',
        subtitle: 'Orbit fireballs',
        summary: '6 fireballs orbit you and cut ordnance; moving drags them into a heavy burning wake.',
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 100,
        primitive: 'orbit',
        params: {
          steerMaxAng: 57,
          sweepArcBonusAng: 47,
          flankAng: 57,
          durationTicks: 90,
          burnDpsSub: 12_000,
          burnTicks: 90,
          hitsGround: true,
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
        summary: '6 s after a bomb: full sweep, +50% damage, +1 pierce, cut ordnance.',
        bossFloorDeltaBps: 100,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { durationTicks: 360, pierceBonus: 1, cutsOrdnance: true, sweepArcBonusAng: 47 },
      },
      {
        title: 'Recycler',
        subtitle: 'Bomb refund',
        summary: 'White-Hot kills refill bomb fragments 3× as fast, up to one bomb back per window.',
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 300,
        primitive: 'standard',
        params: { durationTicks: 360, pierceBonus: 1, cutsOrdnance: true, sweepArcBonusAng: 47, fragmentBps: 30_000 },
      },
      {
        title: 'Solar Flare',
        subtitle: 'Solar anchor',
        summary: 'Bombs leave a 4 s sun: pulls pickups, partner shots through it +50% vs stage foes. White-Hot 8 s.',
        bossFloorDeltaBps: 0,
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
