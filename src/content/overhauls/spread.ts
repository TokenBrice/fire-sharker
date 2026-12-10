// Fire Sharker Overhauls v3 — FS-2 Cyan Shrike (`wpn_spread`, skirmisher) Overhaul seeds (docs/plans/overhauls-v3.md §4).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024). Card bonuses scale stage damage only; boss damage is the
// declared floor → peak (D-076). Conditions (`SPREAD_BEHAVIOR.bossConditionBps`): BUCKSHOT = a focused hit within
// point-blank range (64 px, the Breach slug 96 px), SLIPSTREAM = the plane was moving when it fired, FLAK = the part
// sits within 128 px of the muzzle.
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). Overhauls v3: 15_900, the Breach Cannon +
 * Wall-Bank peak (the highest legal end build), so no legal mask is clipped.
 */
export const SPREAD_BOSS_TARGET_CEILING_BPS = 15_900;

export const SPREAD_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'buckshot',
    name: 'BUCKSHOT',
    summary: 'Focus chokes the fan into a point-blank blast.',
    cards: [
      {
        title: 'Choke',
        subtitle: '10° slug cluster',
        summary: 'Focus chokes the fan to 10°: +60% within 64 px. Cost: focused pellets fizzle past 120 px.',
        // Boss: the bare plane until a focused hit lands within 64 px, then +15%.
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 1_500,
        primitive: 'standard',
        // `rangeFx`: focused pellet reach (the fizzle).
        params: { coneAng: 28, nearRangeFx: 16_384, nearDamageBps: 16_000, rangeFx: 30_720 },
      },
      {
        title: 'Overpressure',
        subtitle: 'Point-blank JAM',
        summary: 'Focused hits within 64 px JAM foes for 90 ticks and shove air back 12 px (boss parts: JAM rule).',
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 1_000,
        primitive: 'standard',
        params: { closeRangeFx: 16_384, jamTicks: 90, jamScaleBps: 0 },
      },
      {
        title: 'Breach Cannon',
        subtitle: '×3 armor-breaker',
        summary: 'Focused within 96 px, the volley fuses into one ×3 armor-breaking slug. Cost: free fan −30%.',
        // Boss 0.95× (free fan, or the part out of reach) → 1.59× point-blank (BUCKSHOT I–III + Kinetic Fan + Wall-Bank).
        bossFloorDeltaBps: -800,
        bossPeakDeltaBps: 2_600,
        primitive: 'standard',
        // `nearDamageBps`: slug damage (× the whole tier volley); `farDamageBps`: the unfocused fan's stage damage.
        params: { closeRangeFx: 24_576, nearDamageBps: 30_000, farDamageBps: 7_000, armorPenBps: 10_000, pierceBonus: 2, rangeFx: 30_720 },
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
        summary: 'Free fan leans 35° into strafes; flying forward: +60% speed and reach. Cost: still, −25%.',
        // Boss: +5% while moving. The −25% still cost hits stage targets only: a boss floor below the bare plane here
        // would push the 0.92× Blades / Flak floors past the 70 s TTK ceiling.
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        // `farDamageBps`: pellets fired standing still.
        params: { steerMaxAng: 100, reachBps: 16_000, farDamageBps: 7_500 },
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
        summary: '6 blades orbit 22–64 px with speed, cut ordnance and air, ×2 at full speed. Cost: fan −35%.',
        // Blades never touch bosses; the main fan pays −35%. Boss 0.92× still → 1.05× moving (SLIPSTREAM I–III; the
        // table's 0.85× floor rises to 0.92× to keep Core S6 / Classic C6 / C9 under the 70 s TTK ceiling).
        bossFloorDeltaBps: -1_100,
        bossPeakDeltaBps: -300,
        primitive: 'orbit',
        // `farDamageBps`: main fan stage damage. `wallBounces` / `bounceDamageBps` mirror Wall-Bank for the preview.
        params: {
          orbitRadiusFx: 5_632,
          orbitRadiusMaxFx: 16_384,
          orbitCap: 6,
          orbitAngVelAng: 12,
          cutsOrdnance: true,
          nearDamageBps: 5_000,
          farDamageBps: 6_500,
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
        summary: 'Pellets airburst within 24 px of enemy ordnance: they cut it and blast air around it.',
        bossFloorDeltaBps: 300,
        bossPeakDeltaBps: 300,
        primitive: 'fuse',
        // `nearDamageBps`: the air blast (× the tier volley) inside `splashRadiusFx`.
        params: { fuseTriggerRadiusFx: 6_144, cutsOrdnance: true, splashRadiusFx: 6_144, nearDamageBps: 3_000 },
      },
      {
        title: 'Flak Puffs',
        subtitle: 'Slowing puffs',
        summary: 'Airbursts leave 90-tick puffs that slow enemy bullets to 50% and burn air. Cost: reach −20%.',
        bossFloorDeltaBps: 200,
        bossPeakDeltaBps: 200,
        primitive: 'anchor',
        // `nearDamageBps`: burn DPS (× the tier volley per second) on air inside a puff.
        params: { anchorTicks: 90, anchorRadiusFx: 6_144, anchorCap: 4, slowScaleBps: 5_000, reachBps: 8_000, nearDamageBps: 10_000, burnTicks: 60 },
      },
      {
        title: 'Flak Curtain',
        subtitle: 'Flak line',
        summary: 'Pellets burst at 192 px into a 2 s line: cuts ordnance, slows bullets 40%. Partner +30% vs stage foes.',
        // Pellets stop at 192 px: boss 1.10× on parts within 128 px, 0.92× beyond (FLAK I–III; the table's 0.85× floor
        // rises to 0.92× to keep Core S6 / Classic C6 / C9 under the 70 s TTK ceiling).
        bossFloorDeltaBps: -1_300,
        bossPeakDeltaBps: 500,
        primitive: 'anchor',
        // `rangeFx`: pellet burst range. `linkWidthFx`: line half-width. `nearDamageBps`: partner bonus. `nearRangeFx`:
        // the boss condition distance (muzzle → part hull).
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
