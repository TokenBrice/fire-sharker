// Fire Sharker Overhauls v4 — VX-5 Volt Wasp (`wpn_seeker`) Overhaul seeds (docs/plans/overhauls-v3.md §4 cards,
// docs/plans/overhauls-v4.md §3 changes: no card costs anything, targeting rules are preferences).
// The swarm hits what you choose. Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024). Damage multipliers live beside the handler
// (`src/sim/systems/weapons/seeker.ts`, `WASP_DAMAGE_BPS`); the cards carry geometry, timing and the boss declaration.
//
// Boss declaration (D-076, D-077). Every Wasp card keeps a +500 floor: the analytic TTK envelope is hard at 70 s and the
// Wasp is the slowest plane in it (Classic S6–S9 at par need K_min ≥ 1.148 for 3 picks and ≥ 1.158 for 4), so every
// 3-pick build floors at exactly +1_500 (above the v4 1.00× floor already). The condition swings sit on top:
//   GUIDANCE I/II  guided (focused) missiles                      +1_000 / +500
//   GUIDANCE III   the hit lands on your Designator Beacon        +1_700
//   STATIC III     graze heat (≈ one graze per second = full)     +1_500
// Peaks: GUIDANCE III build 1.25× → 1.57× (with STATIC I–II), STATIC III build 1.25× → 1.55× (with GUIDANCE I–II).
// v4 removed the v3 costs and lock-ins (ESCORT missiles −15% / salvo −30%, Lightning Rod's marked-only homing, the
// Designator Beacon's exclusive lock, unguided focused misses). All of them only ever touched stage enemies, so the boss
// floors and peaks are unchanged. Stage-only (W8d): the partner's Beacon +40%, Long Lock shred, Lightning Rod micros.
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). Overhauls v3: raised 12_750 → 16_000 so the
 * Designator Beacon build reaches its 1.57× peak unclipped (every legal mask declares a peak ≤ 15_700; a 300-tick window of focused guided
 * lanes realizes up to 1.4% over its target, so 15_700 keeps the gate under 1.60×).
 */
export const SEEKER_BOSS_TARGET_CEILING_BPS = 16_000;

export const SEEKER_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'guidance',
    name: 'GUIDANCE',
    summary: 'Focus steers the swarm onto a reticle.',
    cards: [
      {
        title: 'Laser Guidance',
        subtitle: 'Guided +30%',
        summary: 'Focused, missiles fly to a reticle 120 px ahead and hit for +30%. If they miss, they home on.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_500,
        primitive: 'standard',
        params: { reticleRangeFx: 30_720 },
      },
      {
        title: 'Long Lock',
        subtitle: 'Armor shred',
        summary: 'Held Focus pushes the reticle to 240 px. Guided hits strip stage foes’ armor, stacking to 50%.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_000,
        primitive: 'standard',
        params: { reticleRangeFx: 30_720, reticleMaxRangeFx: 61_440, focusHoldTicks: 45, armorPenBps: 5_000 },
      },
      {
        title: 'Designator Beacon',
        subtitle: 'Beacon +40%',
        summary: 'Hold the reticle on a foe 0.75 s: missiles prefer it for 6 s, +40%. Partner +40% vs stage foes.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 2_200,
        primitive: 'standard',
        params: {
          reticleRangeFx: 30_720,
          reticleMaxRangeFx: 61_440,
          focusHoldTicks: 45,
          armorPenBps: 5_000,
          markTicks: 360,
        },
      },
    ],
  },
  {
    key: 'static',
    name: 'STATIC',
    summary: 'Grazes mark, jam and answer the shooter.',
    cards: [
      {
        title: 'Graze Lock',
        subtitle: 'Mark +25%',
        summary: 'Grazing marks the shooter for 4 s. Marked foes draw your homing and take +25% from it.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { markTicks: 240 },
      },
      {
        title: 'Counter-Battery',
        subtitle: 'Graze jam',
        summary: 'Grazing a marked foe’s bullet jams it for 1 s (boss turrets: shorter).',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { markTicks: 240, jamTicks: 60, jamScaleBps: 0 },
      },
      {
        title: 'Lightning Rod',
        subtitle: 'Graze fires',
        summary: 'Grazing a stage foe’s shot fires a free micro back at it (6/s max). Grazes lift boss damage.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 2_000,
        primitive: 'standard',
        params: { markTicks: 240, jamTicks: 60, jamScaleBps: 0, periodTicks: 10 },
      },
    ],
  },
  {
    key: 'escort',
    name: 'ESCORT',
    summary: 'Micros guard you and your wingmate.',
    cards: [
      {
        title: 'Interceptor Micros',
        subtitle: 'Shot hunters',
        summary: '2 micros per salvo hunt ordnance in 160 px of you or your partner, on top of the full salvo.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { interceptRangeFx: 40_960, subShotCap: 2, cutsOrdnance: true },
      },
      {
        title: 'Picket Line',
        subtitle: 'Slow screen',
        summary: 'Idle interceptors hold a 3 s screen 40 px ahead: it cuts ordnance and slows bullets to 60%.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: {
          interceptRangeFx: 40_960,
          subShotCap: 2,
          cutsOrdnance: true,
          durationTicks: 180,
          loiterOffsetFx: 10_240,
          slowScaleBps: 6_000,
        },
      },
      {
        title: 'Escort Ring',
        subtitle: 'Jam drones',
        summary: '6 drones cut ordnance and jam foes they touch; 3 guard a partner in 96 px. Full salvo kept.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'orbit',
        params: {
          interceptRangeFx: 40_960,
          subShotCap: 2,
          cutsOrdnance: true,
          durationTicks: 180,
          loiterOffsetFx: 10_240,
          slowScaleBps: 6_000,
          orbitRadiusFx: 10_240,
          orbitCap: 6,
          orbitAngVelAng: 12,
          partnerRangeFx: 24_576,
          partnerOrbitCount: 3,
          jamTicks: 40,
          jamScaleBps: 0,
        },
      },
    ],
  },
];
