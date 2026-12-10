// Fire Sharker Refit v2 — VX-5 Volt Wasp (`wpn_seeker`) Overhaul seeds (docs/plans/refit-v2.md §6).
// The swarm hits what you choose. Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Owned by the W2 Volt Wasp seat; first-pass integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024).
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). This is the Refit v2 value, kept so live boss
 * damage is unchanged until the weapon seat retunes it.
 * A Lv 1 Volt Wasp volley is only two missiles, so a short window lands about ±5.5% off the
 * sustained rate; the lower ceiling keeps those windows in the band.
 */
export const SEEKER_BOSS_TARGET_CEILING_BPS = 12_750;

export const SEEKER_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'guidance',
    name: 'GUIDANCE',
    summary: 'Focus steers the swarm onto a reticle.',
    cards: [
      {
        title: 'Laser Guidance',
        subtitle: 'Focus reticle',
        summary: 'While focused, new missiles fly to a reticle 120 px ahead and strike whatever is there.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { reticleRangeFx: 30_720 },
      },
      {
        title: 'Long Lock',
        subtitle: 'Reticle push',
        summary: 'Holding Focus pushes the reticle to 220 px over 1 s; guided hits shred 25% turret and hardpoint armor.',
        bossFloorDeltaBps: 600,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        params: { reticleRangeFx: 30_720, reticleMaxRangeFx: 56_320, focusHoldTicks: 60, armorPenBps: 2_500 },
      },
      {
        title: 'Designator Beacon',
        subtitle: 'Capstone — strike beacon',
        summary: 'Hold the reticle on one target for 1 s to plant a 5 s beacon; every missile prioritizes it.',
        bossFloorDeltaBps: 900,
        bossPeakDeltaBps: 900,
        primitive: 'standard',
        params: {
          reticleRangeFx: 30_720,
          reticleMaxRangeFx: 56_320,
          focusHoldTicks: 60,
          armorPenBps: 2_500,
          markTicks: 300,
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
        subtitle: 'Mark the shooter',
        summary: 'Grazing a bullet marks its source for 3 s; homing missiles prefer marked targets.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { markTicks: 180 },
      },
      {
        title: 'Counter-Battery',
        subtitle: 'Graze jam',
        summary: 'Grazing a marked enemy’s bullet jams it for 20 ticks (boss turrets: reduced).',
        bossFloorDeltaBps: 600,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        params: { markTicks: 180, jamTicks: 20, jamScaleBps: 0 },
      },
      {
        title: 'Lightning Rod',
        subtitle: 'Capstone — graze launch',
        summary: 'Each graze launches a micro at the shooter now; your next salvo fires one micro fewer.',
        bossFloorDeltaBps: 800,
        bossPeakDeltaBps: 800,
        primitive: 'standard',
        params: { markTicks: 180, jamTicks: 20, jamScaleBps: 0, procsPerTick: 1 },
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
        subtitle: 'Ordnance hunter',
        summary: 'The first micro of each salvo hunts and cuts ordnance within 140 px of you or your partner.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { interceptRangeFx: 35_840, cutsOrdnance: true },
      },
      {
        title: 'Picket Line',
        subtitle: 'Loitering screen',
        summary: 'Idle interceptors loiter 40 px ahead for 2 s as an ordnance screen, then dive the nearest foe.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { interceptRangeFx: 35_840, cutsOrdnance: true, durationTicks: 120, loiterOffsetFx: 10_240 },
      },
      {
        title: 'Escort Ring',
        subtitle: 'Capstone — drone ring',
        summary: 'Up to 6 drones orbit you and cut ordnance; 3 shield your partner while within 96 px.',
        bossFloorDeltaBps: 600,
        bossPeakDeltaBps: 600,
        primitive: 'orbit',
        params: {
          interceptRangeFx: 35_840,
          cutsOrdnance: true,
          orbitRadiusFx: 6_144,
          orbitCap: 6,
          orbitAngVelAng: 12,
          partnerRangeFx: 24_576,
          partnerOrbitCount: 3,
        },
      },
    ],
  },
];
