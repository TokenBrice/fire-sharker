// Fire Sharker Overhauls v4 — PL-7 Prism Lancer (`wpn_beam`) Overhaul seeds (docs/plans/overhauls-v4.md §3; cards from
// overhauls-v3.md §4). Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Owned by the W10a Prism Lancer seat; integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024).
//
// Damage params (bps, 10_000 = ×1) reuse the generic keys, one meaning per card:
//   rail_1 `nearDamageBps`: the fused rail vs the whole tier volley (+40%).
//   rail_2 `nearDamageBps`: damage a locked (held) target takes from all your fire (+30%).
//   rail_3 `nearDamageBps`: the slug vs a full rail volley (×4); `focusHoldTicks`: ticks of focused fire per slug
//          (each focused rail volley adds the tier cooldown: 20 volleys at cd 3; cumulative, paused otherwise).
//   refr_3 `bounceDamageBps`: a reflected beam segment (+50%).
//   arc_* `nearDamageBps`: an arc pulse vs a pulse window of tier damage.
// v4 (D-077) removed every v3 cost: the charging rail, the still beam and the ARC main beam all fire at full power.
//
// Boss deltas: every card is conditioned and every floor is ≥ 0. RAIL I / III a focused volley, RAIL II a held
// (locked) part; REFR I/II a moving or focused beam; REFR III a bounced beam; ARC a boss part touched by one of your
// live arcs or nodes. The floors sit well above 1.00× (every end build ≥ 1.245×) because the 70 s TTK ceiling raised
// them in v3; the v3 costs were stage-only, so the v4 boss declaration is the v3 one. See
// `src/sim/systems/weapons/beam.ts`.
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). Raised to the band top so the Rail Cannon peak
 * (`10_000 + Σ peak` = 16_000 on every Rail Cannon end build) is never clipped.
 */
export const BEAM_BOSS_TARGET_CEILING_BPS = 16_000;

export const BEAM_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'rail',
    name: 'RAILBEAM',
    summary: 'Focus fuses the prism into one rail.',
    cards: [
      {
        title: 'Collimator',
        subtitle: 'One-lane rail',
        summary: 'Focus fuses every lane into one double-width rail for +40%. Focused, you lose all coverage.',
        bossFloorDeltaBps: 700,
        bossPeakDeltaBps: 1_000,
        primitive: 'standard',
        params: { nearDamageBps: 14_000 },
      },
      {
        title: 'Harmonic Lock',
        subtitle: 'Held-target lock',
        summary: 'Hold the rail on a target for 0.75 s: fully jammed while held, +30% from all your fire.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_000,
        primitive: 'standard',
        params: { focusHoldTicks: 45, jamTicks: 12, jamScaleBps: 0, nearDamageBps: 13_000 },
      },
      {
        title: 'Rail Cannon',
        subtitle: 'Core slug',
        summary: '1 s of focused fire loads a ×4 slug that pierces parts and ignores core armor. Release pauses.',
        bossFloorDeltaBps: 450,
        bossPeakDeltaBps: 2_700,
        primitive: 'standard',
        params: {
          focusHoldTicks: 60,
          projectileSpeedFx: 7_168,
          pierceBonus: 99,
          bypassHardpointShield: true,
          nearDamageBps: 40_000,
        },
      },
    ],
  },
  {
    key: 'refr',
    name: 'REFRACTION',
    summary: 'The beam bends and splits as you fly.',
    cards: [
      {
        title: 'Strafe Prism',
        subtitle: 'Bending beam',
        summary: 'Unfocused, side beams bend up to 30° into your strafe and sweep; the core beam stays straight.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 800,
        primitive: 'standard',
        params: { steerMaxAng: 85, stillHoldTicks: 8 },
      },
      {
        title: 'Prism Split',
        subtitle: 'Split rays',
        summary: 'Beam hits split into two ±25° rays that split once more (max 24). Rays never hit bosses.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'fuse',
        params: { childCount: 2, childSpreadAng: 142, subShotCap: 24 },
      },
      {
        title: 'Mirror Walls',
        subtitle: 'Twin bounce',
        summary: 'Side walls reflect the beam twice, +50% after a bounce. Co-op: partner fans 5 rays. Boss only +5%.',
        bossFloorDeltaBps: 450,
        bossPeakDeltaBps: 650,
        primitive: 'fuse',
        params: { wallBounces: 2, bounceDamageBps: 15_000, partnerFanCount: 5, childSpreadAng: 204 },
      },
    ],
  },
  {
    key: 'arc',
    name: 'ARC',
    summary: 'Tesla arcs between you, your partner and nodes.',
    cards: [
      {
        title: 'Tesla Link',
        subtitle: 'Damaging arc',
        summary: 'Arc to your partner (180 px) or nodes: ×2 arc damage, cuts ordnance, jams air.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'anchor',
        params: {
          partnerRangeFx: 46_080,
          arcRangeFx: 51_200,
          anchorTicks: 180,
          anchorCap: 3,
          anchorPulseTicks: 6,
          linkWidthFx: 1_024,
          cutsOrdnance: true,
          jamTicks: 20,
          jamScaleBps: 0,
          nearDamageBps: 10_000,
        },
      },
      {
        title: 'Live Nodes',
        subtitle: 'Slowing nodes',
        summary: 'Kills drop nodes (max 4). Arcs hit ground. Each node slows bullets to 60% within 24 px.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 800,
        primitive: 'anchor',
        params: {
          partnerRangeFx: 46_080,
          arcRangeFx: 51_200,
          anchorTicks: 180,
          anchorCap: 4,
          anchorPulseTicks: 6,
          anchorRadiusFx: 6_144,
          linkWidthFx: 1_024,
          cutsOrdnance: true,
          hitsGround: true,
          jamTicks: 20,
          jamScaleBps: 0,
          slowScaleBps: 6_000,
          nearDamageBps: 10_000,
        },
      },
      {
        title: 'Tesla Web',
        subtitle: 'Node web',
        summary: 'Nodes last 6 s (max 5), link to each other and both pilots. Up to 4 links slow bullets to 50%.',
        bossFloorDeltaBps: 450,
        bossPeakDeltaBps: 450,
        primitive: 'anchor',
        params: {
          partnerRangeFx: 46_080,
          arcRangeFx: 51_200,
          anchorTicks: 360,
          anchorCap: 5,
          anchorPulseTicks: 6,
          anchorRadiusFx: 6_144,
          linkWidthFx: 1_024,
          cutsOrdnance: true,
          hitsGround: true,
          jamTicks: 20,
          jamScaleBps: 0,
          slowScaleBps: 5_000,
          nearDamageBps: 10_000,
        },
      },
    ],
  },
];
