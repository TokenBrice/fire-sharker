// Fire Sharker Refit v2 — PL-7 Prism Lancer (`wpn_beam`) Overhaul seeds (docs/plans/refit-v2.md §6).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Owned by the W2 Prism Lancer seat; integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024).
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). This is the Refit v2 value, kept so live boss
 * damage is unchanged until the weapon seat retunes it.
 */
export const BEAM_BOSS_TARGET_CEILING_BPS = 13_150;

export const BEAM_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'rail',
    name: 'RAILBEAM',
    summary: 'Focus fuses the prism into one rail.',
    cards: [
      {
        title: 'Collimator',
        subtitle: 'Focused rail',
        summary: 'While focused, every prism lane fuses into one double-width rail (same total damage).',
        bossFloorDeltaBps: 700,
        bossPeakDeltaBps: 700,
        primitive: 'standard',
        params: {},
      },
      {
        title: 'Harmonic Lock',
        subtitle: 'Held-target jam',
        summary: 'A target held under the focused rail for 1 s fires at half rate while it stays held.',
        bossFloorDeltaBps: 700,
        bossPeakDeltaBps: 700,
        primitive: 'standard',
        params: { focusHoldTicks: 60, jamTicks: 12, jamScaleBps: 5_000 },
      },
      {
        title: 'Rail Cannon',
        subtitle: 'Capstone — core slug',
        summary: 'After 1.5 s of unbroken focused fire, a slug hits the core at full rate through live hardpoints; boss damage a part cannot absorb carries down the line.',
        bossFloorDeltaBps: 900,
        bossPeakDeltaBps: 900,
        primitive: 'standard',
        params: { focusHoldTicks: 90, projectileSpeedFx: 7_168, pierceBonus: 99, bypassHardpointShield: true },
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
        summary: 'Unfocused, the beam bends up to ±14° toward your strafe and straightens as you stop.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { steerMaxAng: 40 },
      },
      {
        title: 'Prism Split',
        subtitle: 'Split rays',
        summary: 'Beam hits split into two ±18° rays that hit non-boss targets (max 16 live).',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'fuse',
        params: { childCount: 2, childSpreadAng: 102, subShotCap: 16 },
      },
      {
        title: 'Mirror Walls',
        subtitle: 'Capstone — wall bounce',
        summary: 'Beams and rays bounce once off the side walls; a beam through your partner refracts into a 3-ray fan.',
        bossFloorDeltaBps: 700,
        bossPeakDeltaBps: 700,
        primitive: 'fuse',
        params: { wallBounces: 1, partnerFanCount: 3, childSpreadAng: 102 },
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
        summary: 'An arc joins you to your partner within 140 px; solo, to nodes your core drops on kills (max 3). It hits air and cuts missiles.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'anchor',
        params: { partnerRangeFx: 35_840, arcRangeFx: 51_200, anchorTicks: 180, anchorCap: 3, anchorPulseTicks: 6, linkWidthFx: 1_024, cutsOrdnance: true },
      },
      {
        title: 'Live Nodes',
        subtitle: 'Arc kills drop nodes',
        summary: 'Kills along the arc drop fresh nodes; the arc also hits ground units.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'anchor',
        params: { partnerRangeFx: 35_840, arcRangeFx: 51_200, anchorTicks: 180, anchorCap: 3, anchorPulseTicks: 6, linkWidthFx: 1_024, cutsOrdnance: true, hitsGround: true },
      },
      {
        title: 'Tesla Web',
        subtitle: 'Capstone — node web',
        summary: 'Nodes last 5 s (max 4), drop on every core kill and link to each other and to both pilots.',
        bossFloorDeltaBps: 700,
        bossPeakDeltaBps: 700,
        primitive: 'anchor',
        params: { partnerRangeFx: 35_840, arcRangeFx: 51_200, anchorTicks: 300, anchorCap: 4, anchorPulseTicks: 6, linkWidthFx: 1_024, cutsOrdnance: true, hitsGround: true },
      },
    ],
  },
];
