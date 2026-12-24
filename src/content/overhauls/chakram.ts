// Fire Sharker Roster v2 — KX-6 Cobalt Glaive (`wpn_chakram`) Overhaul seeds (docs/plans/roster-v2-pods-chakram.md §2).
// Kinetic Chakram: piercing two-phase boomerang discs caught by the pilot for Capacitor, Score and throw speed.
// Family order is the grammar: 0 FOCUS (`SAWLANCE`), 1 FLIGHT (`SLINGSHOT`), 2 ROLE (`AEGIS`).
// Pure integer params (Fx Q24.8, ticks at 60 Hz, Ang = Angle1024, Bps = 10_000).
//
// Boss declaration (D-076, D-077): every Chakram card declares `bossFloorDeltaBps = 500` so every 5-pick end build
// floors at 1.25x and peaks inside 1.40x–1.57x (below the 16_000 bps ceiling with 300 bps quantization headroom).
import type { OverhaulFamilySeeds } from '../weaponUpgrades';

export const CHAKRAM_BOSS_TARGET_CEILING_BPS = 16_000;

export const CHAKRAM_OVERHAUL_SEEDS: OverhaulFamilySeeds = [
  {
    key: 'sawlance',
    name: 'SAWLANCE',
    summary: 'Focus tightens throws and grinds at apex.',
    cards: [
      {
        title: 'Return Lance',
        subtitle: 'Tight return',
        summary: 'Focus halves the throw fan and speeds returning blades +15% along your axis.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_500,
        primitive: 'standard',
        params: { convergeRefBps: 7_500, coneBps: 5_000, speedBps: 11_500 },
      },
      {
        title: 'Apex Saw',
        subtitle: 'Hover grind',
        summary: 'Focused discs hover 0.35 s at apex, sawing targets and stripping 40% stage armor.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_000,
        primitive: 'standard',
        params: { durationTicks: 21, periodTicks: 5, armorPenBps: 4_000 },
      },
      {
        title: 'Glaive Guillotine',
        subtitle: 'Heavy glaive',
        summary: 'Every 3rd focused throw hurls a piercing grand glaive with heavy return bite.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_900,
        primitive: 'standard',
        params: { focusHoldTicks: 45, everyNth: 3, rangeFx: 79_360 },
      },
    ],
  },
  {
    key: 'slingshot',
    name: 'SLINGSHOT',
    summary: 'Strafe bends arcs, chains catches and banks.',
    cards: [
      {
        title: 'Curve Pull',
        subtitle: 'Wide curve',
        summary: 'Strafing bends outbound throws and curves early return arcs; lower approach stays committed.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { steerMaxAng: 128, turnRateBonusAng: 5 },
      },
      {
        title: 'Catch Chain',
        subtitle: 'Tempo surge',
        summary: 'Holds Kinetic Tempo for 3.5 s, buffers stray drops, and adds up to +12% fire rate and +30% speed.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 800,
        primitive: 'standard',
        params: { durationTicks: 210, speedBps: 13_000, cadenceBonusBps: 1_200 },
      },
      {
        title: 'Ricochet Slingshot',
        subtitle: 'Wall bank',
        summary: 'Discs bank twice off side walls for +35% stage damage and faster returns.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 1_700,
        primitive: 'standard',
        params: { wallBounces: 2, bounceDamageBps: 13_500, speedBps: 12_000 },
      },
    ],
  },
  {
    key: 'aegis',
    name: 'AEGIS',
    summary: 'Blades parry ordnance and relay to allies.',
    cards: [
      {
        title: 'Blade Parry',
        subtitle: 'Ordnance cut',
        summary: 'Returning chakrams cut ordnance and deflect enemy rockets back at launchers.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'standard',
        params: { cutsOrdnance: true, reflectsOrdnance: true },
      },
      {
        title: 'Slipstream Wake',
        subtitle: 'Slow vortex',
        summary: 'Apex turns plant 2 s vortices that cut ordnance and slow enemy bullets to 50%.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'anchor',
        params: {
          cutsOrdnance: true,
          slowScaleBps: 5_000,
          anchorTicks: 120,
          anchorRadiusFx: 7_168,
          anchorCap: 4,
          anchorPulseTicks: 20,
          mergeRadiusFx: 4_096,
        },
      },
      {
        title: 'Wingmate Relay',
        subtitle: 'Blade relay',
        summary: 'Passing a disc by a wingmate triggers a relay catch; solo orbits 4 guard blades.',
        bossFloorDeltaBps: 500,
        bossPeakDeltaBps: 500,
        primitive: 'orbit',
        params: {
          cutsOrdnance: true,
          orbitRadiusFx: 11_264,
          orbitCap: 4,
          orbitAngVelAng: 14,
          partnerRangeFx: 32_768,
          partnerOrbitCount: 2,
        },
      },
    ],
  },
];
