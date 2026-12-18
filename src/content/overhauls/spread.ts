// Fire Sharker Overhauls v4 — FS-2 Cyan Shrike (`wpn_spread`, skirmisher) Overhaul seeds (docs/plans/overhauls-v3.md §4,
// costs removed by docs/plans/overhauls-v4.md §3: no card lowers the fan, its reach or its damage).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024). Card bonuses scale stage damage only; boss damage is the
// declared floor → peak (D-076, every floor ≥ 0 under D-077). Conditions (`SPREAD_BEHAVIOR.bossConditionBps`): BUCKSHOT = a focused hit within
// point-blank range (full within 64 px, tapering to 0 at 120 px; the Breach slug 96 px), SLIPSTREAM = the plane was moving when it fired, FLAK = the part
// sits within 128 px of the muzzle.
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
    summary: 'Focus chokes the fan near enemies.',
    cards: [
      {
        title: 'Choke',
        subtitle: '10° slug cluster',
        summary: 'Hull within 120 px? Focus fires a 10° blast up to +80%. Otherwise keep the full fan.',
        // Boss: +1% until a focused hit lands within 64 px, then +15%, tapering to the floor at 120 px (balance-v5
        // ramp). The +1% floor lifts the measured floor of the BUCKSHOT builds (0.996–1.000× at a 0 floor: calibration
        // rounding) to at least the plain weapon.
        bossFloorDeltaBps: 100,
        bossPeakDeltaBps: 1_500,
        primitive: 'standard',
        // `rangeFx`: focused pellet reach (the fizzle). Stage ramp (balance-v5): +80% within 32 px of the hull, +60% at
        // 64 px, ×1.00 at 120 px (never below the v4 +60% step inside 64 px).
        params: {
          coneAng: 28,
          nearInnerFx: 8_192,
          nearPeakBps: 18_000,
          nearRangeFx: 16_384,
          nearDamageBps: 16_000,
          nearOuterFx: 30_720,
          rangeFx: 30_720,
        },
      },
      {
        title: 'Overpressure',
        subtitle: 'Point-blank JAM',
        summary: 'Focused hits within 96 px JAM foes for 90 ticks and shove air back 12 px (boss parts: JAM rule).',
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 1_000,
        primitive: 'standard',
        params: { closeRangeFx: 24_576, jamTicks: 90, jamScaleBps: 0 },
      },
      {
        title: 'Breach Cannon',
        subtitle: 'Charged shell',
        summary: 'Focus fires a ×3 slug in line within 96 px. Every 8th focused volley fires a 360 px ×2–4 shell.',
        // Boss 1.05× (free fan, or the part out of reach) → 1.59× point-blank (BUCKSHOT I–III + Kinetic Fan + Wall-Bank).
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 2_600,
        primitive: 'standard',
        // `nearDamageBps`: slug damage (× the whole tier volley).
        params: {
          closeRangeFx: 24_576, armorPenBps: 10_000, pierceBonus: 2, rangeFx: 30_720,
          everyNth: 8, nearInnerFx: 16_384, nearPeakBps: 40_000, nearRangeFx: 24_576,
          nearDamageBps: 30_000, farRangeFx: 92_160, farDamageBps: 20_000,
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
        summary: 'Free fan leans 35° into strafes; flying forward: +60% speed and reach.',
        // Boss: +1% standing still (lifts the 0.998× measured floor, as Choke), +5% while moving.
        bossFloorDeltaBps: 100,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { steerMaxAng: 100, reachBps: 16_000 },
      },
      {
        title: 'Wall-Bank',
        subtitle: 'Double bounce',
        summary: 'Pellets bounce off the side walls twice and deal +50% per bounce.',
        bossFloorDeltaBps: 300,
        bossPeakDeltaBps: 300,
        primitive: 'standard',
        // `bounceDamageBps`: damage after one bounce (each further bounce adds the same +50%).
        params: { wallBounces: 2, bounceDamageBps: 15_000 },
      },
      {
        title: 'Slipstream Blades',
        subtitle: 'Speed blades',
        summary: '6 blades sweep ahead at 48–96 px, cut ordnance and hit air and ground for ×1–2 with speed.',
        // Blades never touch bosses (stage-only); the full fan does. Boss 1.14× still → 1.21× moving (SLIPSTREAM I–III).
        bossFloorDeltaBps: 1_000,
        bossPeakDeltaBps: 1_300,
        primitive: 'orbit',
        // `wallBounces` / `bounceDamageBps` mirror Wall-Bank for the preview.
        params: {
          orbitRadiusFx: 12_288,
          orbitRadiusMaxFx: 24_576,
          orbitRearmTicks: 12,
          orbitHitRadiusFx: 1_536,
          hitsGround: true,
          orbitCap: 6,
          orbitAngVelAng: 12,
          cutsOrdnance: true,
          nearDamageBps: 10_000,
          wallBounces: 2,
          bounceDamageBps: 15_000,
        },
      },
    ],
  },
  {
    key: 'flak',
    name: 'FLAK',
    summary: 'Pellets burst into anti-ordnance flak.',
    cards: [
      {
        title: 'Flak Screen',
        subtitle: 'Ordnance airburst',
        summary: 'Pellets airburst once within 24 px of enemy ordnance, cut it, blast air around it and fly on.',
        bossFloorDeltaBps: 300,
        bossPeakDeltaBps: 300,
        primitive: 'fuse',
        // `nearDamageBps`: the air blast (× the tier volley) inside `splashRadiusFx`.
        params: { fuseTriggerRadiusFx: 6_144, cutsOrdnance: true, splashRadiusFx: 6_144, nearDamageBps: 3_000 },
      },
      {
        title: 'Flak Puffs',
        subtitle: 'Slowing puffs',
        summary: 'Airbursts leave 90-tick puffs that slow enemy bullets to 50% and burn air.',
        bossFloorDeltaBps: 200,
        bossPeakDeltaBps: 200,
        primitive: 'anchor',
        // `nearDamageBps`: burn DPS (× the tier volley per second) on air inside a puff.
        params: { anchorTicks: 90, anchorRadiusFx: 6_144, anchorCap: 4, slowScaleBps: 5_000, nearDamageBps: 10_000, burnTicks: 60 },
      },
      {
        title: 'Flak Curtain',
        subtitle: 'Flak line',
        summary: 'Pellets lay a 2 s line at 192 px: cuts ordnance, slows bullets 40%. Partner +30% vs stage foes.',
        // Pellets keep their full reach: boss 1.05× on far parts → 1.15× on parts within 128 px (FLAK I–III).
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 1_000,
        primitive: 'anchor',
        // `rangeFx`: travel distance at which a pellet plants the line (it flies on). `linkWidthFx`: line half-width.
        // `nearDamageBps`: partner bonus (stage foes only, while the Shrike is Alive; applied at hit time). `nearRangeFx`: the boss condition distance (muzzle → part hull).
        params: {
          rangeFx: 49_152,
          durationTicks: 120,
          slowScaleBps: 4_000,
          linkWidthFx: 4_096,
          nearDamageBps: 13_000,
          nearRangeFx: 32_768,
          burnTicks: 60,
        },
      },
    ],
  },
];
