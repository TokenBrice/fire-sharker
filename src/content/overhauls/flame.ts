// Fire Sharker Overhauls v4 — HG-9 Torch Bulwark (`wpn_flame`) Overhaul seeds (docs/plans/overhauls-v4.md §3, on the
// v3 cards of docs/plans/overhauls-v3.md §4). Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024). Boss deltas: [floor = condition unmet, peak = met].
//
//   LANCE     condition = heat (built by held Focus, cooled at half rate unfocused). Each rank adds a floor bonus.
//             Full heat earns the peak.
//   NAPALM    condition = your slag on the boss part (a Firewall link 100%, an anchor 50%). Open sky is the floor.
//   BACKDRAFT condition = the Aegis ring touching the boss part (point blank).
// D-077: five picks floor at 1.25× or 1.30× with Thermal Aegis Ring.
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). D-076: the highest legal peak (Jet Lance +
 * Heat Build + the Firewall Capstone at full heat with a link on the boss, 1.58×), so no legal peak is clipped.
 */
export const FLAME_BOSS_TARGET_CEILING_BPS = 15_800;

export const FLAME_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'lance',
    name: 'LANCE',
    summary: 'Focus narrows the torch into a jet that heats up while held.',
    cards: [
      {
        title: 'Jet Lance',
        subtitle: 'Focus jet',
        summary: 'Focus halves the cone, adds 40% reach and +1 pierce, and melts 25% of stage armor at any range.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { coneBps: 5_000, reachBps: 14_000, pierceBonus: 1, armorPenBps: 2_500, convergeRefBps: 8_000 },
      },
      {
        title: 'Heat Build',
        subtitle: 'Hold Focus',
        summary: 'Each 0.5 s of Focus adds 25% damage up to +100%. Heat cools at half speed when you let go.',
        // Heat is the condition: heat 0 sits on the floor (no cost), 4 steps on the peak.
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_300,
        primitive: 'standard',
        params: { coneBps: 5_000, reachBps: 14_000, pierceBonus: 1, focusHoldTicks: 30, rampMaxBps: 10_000 },
      },
      {
        title: 'White Heat',
        subtitle: 'Max heat',
        summary: 'Heat climbs to +200%. Full heat ignites foes. Burning kills burst into fireballs.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 2_800,
        primitive: 'standard',
        params: {
          coneBps: 5_000,
          reachBps: 14_000,
          pierceBonus: 1,
          focusHoldTicks: 30,
          rampMaxBps: 20_000,
          burnDpsSub: 4_800,
          burnTicks: 120,
          splashRadiusFx: 8_192,
          procsPerTick: 6,
        },
      },
    ],
  },
  {
    key: 'napalm',
    name: 'NAPALM',
    summary: 'Burn air and ground foes with fire trails and slag walls.',
    cards: [
      {
        title: 'Scorched Earth',
        subtitle: 'Burning ground',
        summary: 'Flames leave 28 px patches for 4 s that burn air and ground foes and jam ground guns.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { durationTicks: 240, splashRadiusFx: 7_168, periodTicks: 20, burnDpsSub: 2_400, jamTicks: 20, jamScaleBps: 0 },
      },
      {
        title: 'Slag Anchors',
        subtitle: 'Plant slag',
        summary: 'Hold still or Focus for 0.2 s to plant slag at impact. Up to 4 anchors deal double pulse damage and jam guns.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'anchor',
        params: {
          durationTicks: 240,
          splashRadiusFx: 7_168,
          periodTicks: 20,
          burnDpsSub: 2_400,
          burnTicks: 90,
          jamTicks: 20,
          jamScaleBps: 0,
          anchorTicks: 300,
          anchorRadiusFx: 5_120,
          anchorCap: 4,
          anchorPulseTicks: 15,
          stillHoldTicks: 12,
          mergeRadiusFx: 3_072,
        },
      },
      {
        title: 'Firewall',
        subtitle: 'Slag walls',
        summary: 'Walls ignite air and ground foes, halve bullet speed and boost hits on boss parts touching the wall.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 3_000,
        primitive: 'anchor',
        params: {
          durationTicks: 240,
          splashRadiusFx: 7_168,
          periodTicks: 20,
          burnDpsSub: 2_400,
          burnTicks: 90,
          jamTicks: 20,
          jamScaleBps: 0,
          anchorTicks: 300,
          anchorRadiusFx: 5_120,
          anchorCap: 4,
          anchorPulseTicks: 15,
          stillHoldTicks: 12,
          mergeRadiusFx: 3_072,
          slowScaleBps: 5_000,
          linkWidthFx: 2_048,
        },
      },
    ],
  },
  {
    key: 'backdraft',
    name: 'BACKDRAFT',
    summary: 'Thermal pulses hit nearby foes and cut incoming ordnance.',
    cards: [
      {
        title: 'Ordnance Cutter',
        subtitle: 'Cut and burst',
        summary: 'While firing, pulse 96 px every second for 60% volley damage. Flames and pulses cut and burst ordnance.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { cutsOrdnance: true, splashRadiusFx: 6_144, periodTicks: 60, nearRangeFx: 24_576, nearDamageBps: 6_000 },
      },
      {
        title: 'Return to Sender',
        subtitle: 'Reflect',
        summary: 'Pulse every 0.75 s for 85% volley damage. Cut missiles and rockets fly back at their launcher. Mines burst.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { cutsOrdnance: true, reflectsOrdnance: true, splashRadiusFx: 6_144, periodTicks: 45, nearRangeFx: 24_576, nearDamageBps: 8_500 },
      },
      {
        title: 'Thermal Aegis Ring',
        subtitle: 'Cutter ring',
        summary: '6 cutters orbit at 56 px, cut ordnance, burn foes and jam open boss guns. The ring covers nearby allies.',
        bossFloorDeltaBps: 1_000,
        bossPeakDeltaBps: 1_300,
        primitive: 'orbit',
        params: {
          cutsOrdnance: true,
          reflectsOrdnance: true,
          splashRadiusFx: 6_144,
          orbitRadiusFx: 14_336,
          orbitRearmTicks: 20,
          burnDpsSub: 6_000,
          burnTicks: 90,
          orbitRadiusMaxFx: 22_528,
          orbitCap: 6,
          orbitAngVelAng: 10,
          partnerRangeFx: 24_576,
          jamTicks: 40,
          jamScaleBps: 0,
        },
      },
    ],
  },
];
