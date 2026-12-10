// Fire Sharker Overhauls v3 — MK-I Fire Shark (`wpn_flamer`) Overhaul seeds (docs/plans/overhauls-v3.md §4).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024). Stage damage multipliers that have no params key live
// next to the handler (`src/sim/systems/weapons/flamer.ts`).
//
// Boss declaration (D-076): every card is two-state. The condition of each family is
//   DRAGON — I: fired focused; II: fired focused and hitting within 120 px; III: fired inside a Dragon Breath surge,
//   HYDRA  — the plane's speed (0 = still, 10_000 = full unfocused speed),
//   NOVA   — fired inside the White-Hot window.
// Floors are raised above the §4 table (0.90 / 0.85 / 0.90 builds) by the hard 70 s TTK ceiling: Classic C7–C9 solo T5
// at par need every 3–4 pick floor ≥ ~0.95×, so the Fire Shark's worst legal floor is 0.955× (see the W8b handoff).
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
        summary: 'Focus fuses the flanks into the core: +40% damage, +1 pierce. Cost: no flank cover.',
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 900,
        primitive: 'standard',
        params: { pierceBonus: 1 },
      },
      {
        title: 'Dragon Lance',
        subtitle: 'Close penetrator',
        summary: 'The fused core pierces 40% of armor and hits +40% within 120 px.',
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        params: { pierceBonus: 1, armorPenBps: 4_000, nearRangeFx: 30_720, nearDamageBps: 14_000 },
      },
      {
        title: 'Dragon Breath',
        subtitle: 'Furnace wall',
        summary: 'After 1 s of Focus, flames surge 1.5 s: ×3 damage, cut ordnance. Cost: core −20% between.',
        bossFloorDeltaBps: -250,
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
        summary: 'Flanks sweep against your strafe over a 50% wider arc. Cost: flanks −20% when still.',
        bossFloorDeltaBps: -100,
        bossPeakDeltaBps: 400,
        primitive: 'standard',
        params: { steerMaxAng: 57, sweepArcBonusAng: 47, stillHoldTicks: 12 },
      },
      {
        title: 'Wide Wings',
        subtitle: 'Burning trail',
        summary: 'Speed widens the sweep +20°. Flanks leave a 1.5 s fire trail that burns air and ground.',
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 300,
        primitive: 'standard',
        params: { steerMaxAng: 57, sweepArcBonusAng: 47, stillHoldTicks: 12, flankAng: 57, durationTicks: 90, burnDpsSub: 12_000, burnTicks: 90, hitsGround: true },
      },
      {
        title: 'Fire-Ring Whirls',
        subtitle: 'Orbit fireballs',
        summary: '6 fireballs orbit you and cut ordnance; moving drags them into a heavy wake. Cost: core −30%.',
        bossFloorDeltaBps: -250,
        bossPeakDeltaBps: -150,
        primitive: 'orbit',
        params: {
          steerMaxAng: 57,
          sweepArcBonusAng: 47,
          stillHoldTicks: 12,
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
        summary: '6 s after a bomb: full sweep, +50% damage, +1 pierce, cut ordnance. Cost: −10% otherwise.',
        bossFloorDeltaBps: -100,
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
        bossFloorDeltaBps: -150,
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
