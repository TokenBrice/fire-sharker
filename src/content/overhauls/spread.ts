// Fire Sharker Overhauls v4 — FS-2 Cyan Shrike (`wpn_spread`, skirmisher) Overhaul seeds (docs/archive/plans/overhauls-v3.md §4,
// costs removed by docs/archive/plans/overhauls-v4.md §3: no card lowers the fan, its reach or its damage).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024). Card bonuses scale stage damage only; boss damage is the
// declared floor → peak (D-076, every floor ≥ 0 under D-077). Conditions (`SPREAD_BEHAVIOR.bossConditionBps`): BUCKSHOT = a focused hit within
// point-blank range (full within 64 px, tapering to 0 at 120 px; the Breach slug 96 px), SLIPSTREAM III = moving at fire time, FLAK = fixed bonus.
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). 15_900, the Breach Cannon + Wall-Bank peak (the
 * highest legal end build), so no legal mask is clipped.
 */
export const SPREAD_BOSS_TARGET_CEILING_BPS = 15_900;

export const SPREAD_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'buckshot',
    name: 'BUCKSHOT',
    summary: 'Focus tightens the fan at any range.',
    cards: [
      {
        title: 'Choke',
        subtitle: '10° slug cluster',
        summary: 'Focus narrows the fan to 10° for its full reach. Close hits deal up to +80% damage.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_500,
        primitive: 'standard',
        // Stage ramp independent of pellet reach: +80% within 32 px of the hull, +60% at
        // 64 px, ×1.00 at 120 px (never below the v4 +60% step inside 64 px).
        params: {
          coneAng: 28,
          convergeRefBps: 7_000,
          nearInnerFx: 8_192,
          nearPeakBps: 18_000,
          nearRangeFx: 16_384,
          nearDamageBps: 16_000,
          nearOuterFx: 30_720,
          rangeFx: 92_160,
        },
      },
      {
        title: 'Overpressure',
        subtitle: 'Piercing JAM',
        summary: 'Focused pellets gain +2 pierce. Focused hits JAM for 90 ticks, shred 25% armor and shove air within 96 px.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_000,
        primitive: 'standard',
        params: { closeRangeFx: 24_576, jamTicks: 90, jamScaleBps: 0, armorPenBps: 2_500, pierceBonus: 2 },
      },
      {
        title: 'Breach Cannon',
        subtitle: 'Charged shell',
        summary: 'Focus fires a ×3 slug in line within 96 px. Every 4th focused volley fires a 360 px ×2.5–4 shell.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 2_400,
        primitive: 'standard',
        // `nearDamageBps`: slug damage (× the whole tier volley).
        params: {
          closeRangeFx: 24_576, armorPenBps: 10_000, pierceBonus: 2, rangeFx: 30_720,
          everyNth: 4, nearInnerFx: 16_384, nearPeakBps: 40_000, nearRangeFx: 24_576,
          nearDamageBps: 30_000, farRangeFx: 92_160, farDamageBps: 25_000,
        },
      },
    ],
  },
  {
    key: 'slipstream',
    name: 'SLIPSTREAM',
    summary: 'The fan rides your flight line.',
    cards: [
      {
        title: 'Kinetic Fan',
        subtitle: 'Strafe lean',
        summary: 'Spears and inner chevrons gain +1 pierce. Strafe to lean 35° or climb for +60% speed and reach in free fire.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { steerMaxAng: 100, pierceBonus: 1, reachBps: 16_000 },
      },
      {
        title: 'Wall-Bank',
        subtitle: 'Double bounce',
        summary: 'Pellets bounce twice off side walls, gaining +1 pierce and +50% damage per bounce.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        // `bounceDamageBps`: damage after one bounce (each further bounce adds the same +50%).
        params: { wallBounces: 2, bounceDamageBps: 15_000 },
      },
      {
        title: 'Slipstream Blades',
        subtitle: 'Speed blades',
        summary: '6 blades sweep 48–96 px, cut ordnance and hit air and ground for ×1.5–3. Move to fire piercing crescents.',
        bossFloorDeltaBps: 1_000,
        bossPeakDeltaBps: 1_300,
        primitive: 'orbit',
        // `wallBounces` / `bounceDamageBps` mirror Wall-Bank for the preview.
        params: {
          periodTicks: 18, projectileSpeedFx: 3_072, rangeFx: 61_440, fragmentBps: 8_000,
          orbitRadiusFx: 12_288,
          orbitRadiusMaxFx: 24_576,
          orbitRearmTicks: 12,
          orbitHitRadiusFx: 2_048,
          hitsGround: true,
          orbitCap: 6,
          orbitAngVelAng: 12,
          cutsOrdnance: true,
          nearDamageBps: 15_000,
          wallBounces: 2,
          bounceDamageBps: 15_000,
        },
      },
    ],
  },
  {
    key: 'flak',
    name: 'FLAK',
    summary: 'Pellets burst near foes or ordnance.',
    cards: [
      {
        title: 'Flak Screen',
        subtitle: 'Proximity burst',
        summary: 'Pellets burst once within 24 px of foes or ordnance, blast air and ground, cut ordnance and fly on.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'fuse',
        // `nearDamageBps`: the blast (× the tier volley) inside `splashRadiusFx`.
        params: { fuseTriggerRadiusFx: 6_144, cutsOrdnance: true, splashRadiusFx: 6_144, nearDamageBps: 6_000 },
      },
      {
        title: 'Flak Puffs',
        subtitle: 'Slowing puffs',
        summary: 'Up to 6 puffs burn air and ground, shred armor and slow bullets to 50% within 30 px for 90 ticks.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'anchor',
        // `nearDamageBps`: burn DPS (× the tier volley per second) inside a puff.
        params: {
          anchorTicks: 90, anchorRadiusFx: 7_680, anchorCap: 6, anchorPulseTicks: 30, armorPenBps: 2_500,
          slowScaleBps: 5_000, nearDamageBps: 14_000, burnTicks: 60,
        },
      },
      {
        title: 'Flak Storm',
        subtitle: 'Flak line',
        summary: '150-tick storm pulses shrapnel, cuts ordnance and slows bullets to 40%. Partner shots gain +30% vs stage foes.',
        bossFloorDeltaBps: 1_000,
        bossPeakDeltaBps: 1_000,
        primitive: 'anchor',
        // `rangeFx`: travel distance at which a pellet plants the line (it flies on). `linkWidthFx`: line half-width.
        // `nearDamageBps`: partner bonus on stage foes. `fragmentBps`: shrapnel pulse per volley.
        params: {
          rangeFx: 49_152,
          durationTicks: 150,
          anchorPulseTicks: 30,
          fragmentBps: 6_000,
          slowScaleBps: 4_000,
          linkWidthFx: 4_096,
          nearDamageBps: 13_000,
          burnTicks: 60,
        },
      },
    ],
  },
];
