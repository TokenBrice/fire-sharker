// Fire Sharker Refit v2 — FS-2 Cyan Shrike (`wpn_spread`) Overhaul seeds (docs/plans/refit-v2.md §6).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Owned by the W2 Cyan Shrike seat; first-pass integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024).
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). This is the Refit v2 value, kept so live boss
 * damage is unchanged until the weapon seat retunes it.
 */
export const SPREAD_BOSS_TARGET_CEILING_BPS = 13_150;

export const SPREAD_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'buckshot',
    name: 'BUCKSHOT',
    summary: 'Focus chokes the fan into a point-blank blast.',
    cards: [
      {
        title: 'Choke',
        subtitle: 'Focused fan',
        summary: 'While focused, the fan collapses to 15°. Pellets deal +20% within 72 px of a target and −20% beyond 160 px.',
        bossFloorDeltaBps: 600,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        params: { coneAng: 43, nearRangeFx: 18_432, nearDamageBps: 12_000, farRangeFx: 40_960, farDamageBps: 8_000 },
      },
      {
        title: 'Overpressure',
        subtitle: 'Point-blank jam',
        summary: 'Choked hits within 64 px jam the target\'s guns for 40 ticks (boss turrets for less; never the core).',
        bossFloorDeltaBps: 600,
        bossPeakDeltaBps: 600,
        primitive: 'standard',
        params: {
          coneAng: 43,
          nearRangeFx: 18_432,
          nearDamageBps: 12_000,
          farRangeFx: 40_960,
          farDamageBps: 8_000,
          closeRangeFx: 16_384,
          jamTicks: 40,
          jamScaleBps: 0,
        },
      },
      {
        title: 'Breach Cannon',
        subtitle: 'Capstone — breaching slug',
        summary: 'With a target ahead within 96 px, the focused volley fuses into one armor-piercing slug; boss damage a part cannot absorb punches through into the next.',
        bossFloorDeltaBps: 1_000,
        bossPeakDeltaBps: 1_000,
        primitive: 'standard',
        params: {
          coneAng: 43,
          nearRangeFx: 18_432,
          nearDamageBps: 12_000,
          farRangeFx: 40_960,
          farDamageBps: 8_000,
          closeRangeFx: 24_576,
          jamTicks: 40,
          jamScaleBps: 0,
          armorPenBps: 10_000,
          pierceBonus: 1,
        },
      },
    ],
  },
  {
    key: 'slipstream',
    name: 'SLIPSTREAM',
    summary: 'The fan leans into your flight line.',
    cards: [
      {
        title: 'Kinetic Fan',
        subtitle: 'Strafe skew',
        summary: 'Unfocused, the fan leans up to 20° into your strafe. Climbing adds 25% pellet speed and reach.',
        bossFloorDeltaBps: 400,
        bossPeakDeltaBps: 400,
        primitive: 'standard',
        params: { steerMaxAng: 57, reachBps: 12_500 },
      },
      {
        title: 'Wall-Bank',
        subtitle: 'Side-wall bounce',
        summary: 'Pellets bounce once off the side walls and deal +30% after a bounce.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { steerMaxAng: 57, reachBps: 12_500, wallBounces: 1, bounceDamageBps: 13_000 },
      },
      {
        title: 'Slipstream Blades',
        subtitle: 'Capstone — speed blades',
        summary: 'Up to 6 blades orbit you, cutting ordnance and slicing enemies. The ring widens from 22 px to 48 px as you fly faster.',
        bossFloorDeltaBps: 700,
        bossPeakDeltaBps: 700,
        primitive: 'orbit',
        params: {
          steerMaxAng: 57,
          reachBps: 12_500,
          wallBounces: 1,
          bounceDamageBps: 13_000,
          orbitRadiusFx: 5_632,
          orbitRadiusMaxFx: 12_288,
          orbitCap: 6,
          orbitAngVelAng: 12,
          cutsOrdnance: true,
        },
      },
    ],
  },
  {
    key: 'flak',
    name: 'FLAK',
    summary: 'Pellets burst against enemy ordnance.',
    cards: [
      {
        title: 'Flak Screen',
        subtitle: 'Ordnance airburst',
        summary: 'Pellets airburst within 18 px of enemy ordnance and cut it.',
        bossFloorDeltaBps: 400,
        bossPeakDeltaBps: 400,
        primitive: 'fuse',
        params: { fuseTriggerRadiusFx: 4_608, cutsOrdnance: true },
      },
      {
        title: 'Flak Puffs',
        subtitle: 'Lingering puffs',
        summary: 'Airbursts leave 16 px puffs for 40 ticks that cut ordnance and damage aircraft passing through.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'anchor',
        params: { fuseTriggerRadiusFx: 4_608, cutsOrdnance: true, anchorTicks: 40, anchorRadiusFx: 4_096, anchorCap: 4 },
      },
      {
        title: 'Flak Curtain',
        subtitle: 'Capstone — flak line',
        summary: 'Pellets reaching 220 px hang a flak line across your fire width for 1 s that cuts ordnance and damages aircraft.',
        bossFloorDeltaBps: 700,
        bossPeakDeltaBps: 700,
        primitive: 'anchor',
        params: { fuseTriggerRadiusFx: 4_608, cutsOrdnance: true, anchorTicks: 40, anchorRadiusFx: 4_096, anchorCap: 4, rangeFx: 56_320, durationTicks: 60 },
      },
    ],
  },
];
