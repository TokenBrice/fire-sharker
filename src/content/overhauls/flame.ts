// Fire Sharker Overhauls v3 — HG-9 Torch Bulwark (`wpn_flame`) Overhaul seeds (docs/plans/overhauls-v3.md §4).
// Family order is the grammar: 0 FOCUS, 1 FLIGHT, 2 ROLE.
// Integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024). Boss deltas: [floor = condition unmet, peak = met].
//
//   LANCE     condition = heat (held Focus). Floor carries the unfocused −20% cone; peak is full heat.
//   NAPALM    condition = your slag on the boss part (a Firewall link 100%, an anchor 50%). Reach −15% is real range.
//   BACKDRAFT condition = the Aegis ring touching the boss part (point blank). The −25% cone persists at the peak.
// Floors: every legal Torch build floors at >= 0.945× (not the 0.85× of §4). The analytic TTK envelope is hard at 70 s
// (110 s for the Classic C10 finale) and the Torch is the slowest boss killer: at 0.85× the Classic C6–C9, Core S6 and
// C10 solo T5 cells land at 71–119 s; 0.945× is the lowest floor that keeps all of them inside (D-076).
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

/**
 * Ceiling (bps) on this weapon's build boss target (`T` of the Overhaul boss calibration): a declared floor or peak sum
 * above it is clipped. At most `OVERHAUL_BOSS_BAND_MAX_BPS` (16_000). Overhauls v3: the highest legal peak (Jet Lance +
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
        summary: 'Focus narrows the cone to 50%: +40% reach and +1 pierce.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { coneBps: 5_000, reachBps: 14_000, pierceBonus: 1 },
      },
      {
        title: 'Heat Build',
        subtitle: 'Hold Focus',
        summary: 'Each 0.5 s of held Focus: +25% damage, max +100%. Release dumps heat. Unfocused −20%.',
        // Heat is the condition: heat 0 (and every unfocused jet, −20%) sits on the floor, 4 steps on the peak.
        bossFloorDeltaBps: -500,
        bossPeakDeltaBps: 1_300,
        primitive: 'standard',
        params: { coneBps: 5_000, reachBps: 14_000, pierceBonus: 1, focusHoldTicks: 30, rampMaxBps: 10_000 },
      },
      {
        title: 'White Heat',
        subtitle: 'Max heat',
        summary: 'Heat climbs to +200%. Full heat ignites; burning kills burst into fireballs. Unfocused −20%.',
        // Boss 0.95×–0.97× (no heat) → 1.53×–1.55× at full heat for every White Heat end build.
        bossFloorDeltaBps: -500,
        bossPeakDeltaBps: 3_500,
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
    summary: 'Burning ground and slag walls that silence guns.',
    cards: [
      {
        title: 'Scorched Earth',
        subtitle: 'Burning ground',
        summary: 'Flames leave 4 s of 28 px burning ground that jams ground units and turrets. Reach −15%.',
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 0,
        primitive: 'standard',
        params: { durationTicks: 240, splashRadiusFx: 7_168, periodTicks: 20, burnDpsSub: 2_400, jamTicks: 20, jamScaleBps: 0, reachBps: 8_500 },
      },
      {
        title: 'Slag Anchors',
        subtitle: 'Hold still',
        summary: 'Hold still 1/3 s to plant slag where your flame lands (max 4): it burns ×2 and jams ground.',
        bossFloorDeltaBps: 200,
        bossPeakDeltaBps: 200,
        primitive: 'anchor',
        params: {
          durationTicks: 240,
          splashRadiusFx: 7_168,
          periodTicks: 20,
          burnDpsSub: 2_400,
          burnTicks: 90,
          jamTicks: 20,
          jamScaleBps: 0,
          reachBps: 8_500,
          anchorTicks: 300,
          anchorRadiusFx: 5_120,
          anchorCap: 4,
          anchorPulseTicks: 15,
          stillHoldTicks: 20,
        },
      },
      {
        title: 'Firewall',
        subtitle: 'Slag walls',
        summary: 'Slag links into walls: air ignites, bullets slow to 50%, a walled boss burns. Plants only still.',
        // Boss 0.945×–0.995× → 1.42×–1.58× with a link across the part (an anchor alone is half the swing).
        bossFloorDeltaBps: -750,
        bossPeakDeltaBps: 3_800,
        primitive: 'anchor',
        params: {
          durationTicks: 240,
          splashRadiusFx: 7_168,
          periodTicks: 20,
          burnDpsSub: 2_400,
          burnTicks: 90,
          jamTicks: 20,
          jamScaleBps: 0,
          reachBps: 8_500,
          anchorTicks: 300,
          anchorRadiusFx: 5_120,
          anchorCap: 4,
          anchorPulseTicks: 15,
          stillHoldTicks: 20,
          slowScaleBps: 5_000,
          linkWidthFx: 2_048,
        },
      },
    ],
  },
  {
    key: 'backdraft',
    name: 'BACKDRAFT',
    summary: 'Flames cut ordnance and send it back.',
    cards: [
      {
        title: 'Ordnance Cutter',
        subtitle: 'Cut and burst',
        summary: 'Flames cut missiles, mines and rockets on touch; each cut round explodes 24 px against air.',
        bossFloorDeltaBps: 0,
        bossPeakDeltaBps: 0,
        primitive: 'standard',
        params: { cutsOrdnance: true, splashRadiusFx: 6_144 },
      },
      {
        title: 'Return to Sender',
        subtitle: 'Reflect',
        summary: 'Cut missiles and rockets fly back at their launcher for a full volley; cut mines burst.',
        bossFloorDeltaBps: 200,
        bossPeakDeltaBps: 200,
        primitive: 'standard',
        params: { cutsOrdnance: true, reflectsOrdnance: true, splashRadiusFx: 6_144 },
      },
      {
        title: 'Thermal Aegis Ring',
        subtitle: 'Cutter ring',
        summary: '6 cutters orbit at 40 px: they cut ordnance and jam foes. Co-op: rings both pilots. Cone −25%.',
        // Forward cone −25% on every jet (floor and peak). Boss 0.945×–0.995× → 1.01×–1.19× with the ring on the part.
        bossFloorDeltaBps: -750,
        bossPeakDeltaBps: -100,
        primitive: 'orbit',
        params: {
          cutsOrdnance: true,
          reflectsOrdnance: true,
          splashRadiusFx: 6_144,
          orbitRadiusFx: 10_240,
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
