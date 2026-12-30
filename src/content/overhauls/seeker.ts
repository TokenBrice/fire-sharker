// Fire Sharker Roster v2 — VX-5 Volt Wasp (`wpn_seeker`) Overhaul seeds (docs/archive/plans/roster-v2-pods-chakram.md §2).
// Non-homing Volt Wing-Pods: trailing swivel pods with Focus formation lock and active geometry shifts.
// Family order is the grammar: 0 FOCUS (`VECTOR`), 1 FLIGHT (`WHIP`), 2 ROLE (`ESCORT`).
// Pure integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024, Bps = 10_000).
//
// Boss declaration (D-076, D-077): every Wasp card declares `bossFloorDeltaBps = 500` so every 5-pick end build
// floors at 1.25x and peaks inside 1.40x–1.57x (below the 16_000 bps ceiling).
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

export const SEEKER_BOSS_TARGET_CEILING_BPS = 16_000;

export const SEEKER_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'vector',
    name: 'VECTOR',
    summary: 'Focus locks pods onto a pincer convergence.',
    cards: [
      {
        title: 'Pincer Lock',
        subtitle: 'Focus converge',
        summary: 'Focus aims all wing-pods at 160 px ahead. Focused pod bolts gain +1 stage pierce.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_500,
        primitive: 'standard',
        params: { convergeRefBps: 7_500, reticleRangeFx: 40_960, pierceBonus: 1 },
      },
      {
        title: 'Crossfire Lattice',
        subtitle: 'Armor shred',
        summary: 'Focused pods fan into a crossfire lattice. Crossing bolts strip 40% stage armor.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_000,
        primitive: 'standard',
        params: { reticleRangeFx: 40_960, armorPenBps: 4_000, flankAng: 34 },
      },
      {
        title: 'Focus Array',
        subtitle: 'Volt array',
        summary: 'Hold Focus 0.75 s to link wing-pods into a forward volt array for 3 s.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 2_200,
        primitive: 'standard',
        params: { reticleRangeFx: 40_960, focusHoldTicks: 45, durationTicks: 180, linkWidthFx: 1_536 },
      },
    ],
  },
  {
    key: 'whip',
    name: 'WHIP',
    summary: 'Strafe swings pods wide and snaps on brakes.',
    cards: [
      {
        title: 'Pendulum Whip',
        subtitle: 'Wide swivel',
        summary: 'Pods counter-swivel up to 36° while strafing and fire 15% faster bolts.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { steerMaxAng: 102, speedBps: 11_500 },
      },
      {
        title: 'Brake Snap',
        subtitle: 'Snap jam',
        summary: 'Stopping snaps trailing pods forward in a volt burst that jams stage foes 1 s.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { stillHoldTicks: 8, jamTicks: 60, jamScaleBps: 0, splashRadiusFx: 12_288 },
      },
      {
        title: 'Volt Overdrive',
        subtitle: 'Graze surge',
        summary: 'Grazes overdrive pod fire rate for 2 s and discharge volt arcs at stage foes.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 2_000,
        primitive: 'standard',
        params: { periodTicks: 12, durationTicks: 120, cadenceBonusBps: 1_500 },
      },
    ],
  },
  {
    key: 'escort',
    name: 'ESCORT',
    summary: 'Pods cut ordnance and screen your wingmate.',
    cards: [
      {
        title: 'Pod Cutters',
        subtitle: 'Ordnance cut',
        summary: 'Trailing pods slice ordnance within 56 px and zap nearby stage craft.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { interceptRangeFx: 14_336, cutsOrdnance: true },
      },
      {
        title: 'Static Screen',
        subtitle: 'Slow tether',
        summary: 'Static links bridge consecutive pods, cutting ordnance and slowing bullets to 55%.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { cutsOrdnance: true, slowScaleBps: 5_500, linkWidthFx: 2_560 },
      },
      {
        title: 'Wingmate Link',
        subtitle: 'Pod cage',
        summary: '2 pods guard a wingmate within 112 px, or ring you solo and slow bullets to 45%.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'orbit',
        params: {
          cutsOrdnance: true,
          slowScaleBps: 4_500,
          orbitRadiusFx: 10_240,
          orbitCap: 4,
          orbitAngVelAng: 12,
          orbitRearmTicks: 15,
          partnerRangeFx: 28_672,
          partnerOrbitCount: 2,
          jamTicks: 40,
          jamScaleBps: 0,
        },
      },
    ],
  },
];
