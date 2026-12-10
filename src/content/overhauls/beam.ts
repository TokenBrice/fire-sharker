// Fire Sharker Refit v2 — PL-7 Prism Lancer (`wpn_beam`) Overhaul seeds (docs/plans/refit-v2.md §6).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Owned by the W2 Prism Lancer seat; first-pass integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024).
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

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
        bossDpsDeltaBps: 600,
        primitive: 'standard',
        params: { coreWidthBonusFx: 512 },
      },
      {
        title: 'Harmonic Lock',
        subtitle: 'Held-target jam',
        summary: 'A target held under the focused rail for 1 s fires at half rate while it stays held.',
        bossDpsDeltaBps: 700,
        primitive: 'standard',
        params: { coreWidthBonusFx: 512, focusHoldTicks: 60, jamTicks: 2, jamScaleBps: 5_000 },
      },
      {
        title: 'Rail Cannon',
        subtitle: 'Capstone — core slug',
        summary: 'After 1.5 s of unbroken focused fire, a slug pierces every part in line and hits the core through live hardpoints.',
        bossDpsDeltaBps: 900,
        primitive: 'standard',
        params: {
          coreWidthBonusFx: 512,
          focusHoldTicks: 90,
          jamTicks: 2,
          jamScaleBps: 5_000,
          projectileSpeedFx: 7_168,
          pierceBonus: 99,
          bypassHardpointShield: true,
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
        summary: 'Unfocused, the beam bends up to ±14° toward your strafe and straightens as you stop.',
        bossDpsDeltaBps: 500,
        primitive: 'standard',
        params: { steerMaxAng: 40 },
      },
      {
        title: 'Prism Split',
        subtitle: 'Split rays',
        summary: 'Beam hits split into two ±18° non-boss rays (max 16 live).',
        bossDpsDeltaBps: 500,
        primitive: 'fuse',
        params: { steerMaxAng: 40, childCount: 2, childSpreadAng: 51, subShotCap: 16 },
      },
      {
        title: 'Mirror Walls',
        subtitle: 'Capstone — wall bounce',
        summary: 'Side walls reflect your beam once; a beam through your partner refracts into a 3-ray fan.',
        bossDpsDeltaBps: 700,
        primitive: 'fuse',
        params: { steerMaxAng: 40, childCount: 2, childSpreadAng: 51, subShotCap: 16, wallBounces: 1, partnerFanCount: 3 },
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
        summary: 'An arc joins you to your partner within 140 px (solo: to nodes your kills drop, max 3); it hits air and cuts ordnance.',
        bossDpsDeltaBps: 400,
        primitive: 'anchor',
        params: { partnerRangeFx: 35_840, anchorTicks: 180, anchorCap: 3, anchorRadiusFx: 3_072, cutsOrdnance: true },
      },
      {
        title: 'Live Nodes',
        subtitle: 'Arc kills drop nodes',
        summary: 'Kills along the arc drop fresh nodes; the arc also hits ground units.',
        bossDpsDeltaBps: 500,
        primitive: 'anchor',
        params: { partnerRangeFx: 35_840, anchorTicks: 180, anchorCap: 3, anchorRadiusFx: 3_072, cutsOrdnance: true, hitsGround: true },
      },
      {
        title: 'Tesla Web',
        subtitle: 'Capstone — node web',
        summary: 'Nodes last 5 s (max 4) and link to each other and to both pilots.',
        bossDpsDeltaBps: 700,
        primitive: 'anchor',
        params: { partnerRangeFx: 35_840, anchorTicks: 300, anchorCap: 4, anchorRadiusFx: 3_072, cutsOrdnance: true, hitsGround: true },
      },
    ],
  },
];
