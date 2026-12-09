// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* -------------------------------------------------------------------------- */
/* Stage 8 — Gigantic Vertical Twin-Deck Catamaran Supercarrier               */
/* (`$4A` spiral core + pop-up deck hatch turrets `$52-$55`, handler `$BFA4`) */
/* -------------------------------------------------------------------------- */

// Hull: 148×208 logical (296×416 2×) towering vertical carrier; trefoil stern at −Y, bow ramps at +Y.
// Front (+Y, bow) / rear (−Y, stern) silo pairs sit on the twin maroon flight decks at (±46, ±58).
const C8_HATCH_A: readonly BossPartId[] = ['boss_c8_carrier_hatch_fl', 'boss_c8_carrier_hatch_rr'];
const C8_HATCH_B: readonly BossPartId[] = ['boss_c8_carrier_hatch_fr', 'boss_c8_carrier_hatch_rl'];
const C8_HATCHES: readonly BossPartId[] = [...C8_HATCH_A, ...C8_HATCH_B];

/** 22.5° in the 1024-unit angle circle (`$BFA4` spiral step). */
const SPIRAL_STEP_ANG = 64;
/** `$BFA4` cadence: one spiral shot per 8 ticks, rotating 8 units/tick -> exactly 22.5° per shot. */
const SPIRAL_CD_TICKS = 8;
const SPIRAL_ANG_PER_TICK = 8;

/** `$52`: a pop-up deck hatch silo opens (128-frame lead-in), then fires a 5-way aimed fan. */
function c8Hatch(id: BossPartId, x: number, y: number, delay: number): BossPartDef {
  return part(id, 'turret', x, y, 50_000, [atk('aimed', { cd: 120, delay, count: 5, spread: 160, radius: 576 })], {
    radiusPx: 13,
  });
}

export const BOSS_C8_CARRIER: BossDef = classicBoss({
  id: 'boss_c8_carrier',
  /** v0.9 b1: 6_000 t timeout (>= 40% headroom over the slowest `average` human-bot plane). */
  timeoutTicks: 6_000,
  layer: 'ground',
  maxHpSub: 820_000,
  extendOnDefeat: false,
  // Majestic slow supercarrier sway: ±24 px lateral, ±6 px heave over a 12 s swell.
  motion: { kind: 'patrol_sine', amplitudeFx: 6_144, periodTicks: 720, verticalAmpFx: 1_536 },
  hoverYPx: 112,
  scoreReward: 22,
  hullHalfWPx: 66,
  hullHalfHPx: 84,
  parts: [
    part('boss_c8_carrier_core', 'core', 0, 2, 820_000, [], { radiusPx: 17 }),
    c8Hatch('boss_c8_carrier_hatch_fl', -46, 58, 128),
    c8Hatch('boss_c8_carrier_hatch_fr', 46, 58, 188),
    c8Hatch('boss_c8_carrier_hatch_rl', -46, -58, 188),
    c8Hatch('boss_c8_carrier_hatch_rr', 46, -58, 128),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$BFA4` (opening): a 12-shot radial ring per `$70` (112) frames.
      coreAttacks: [atk('radial', { cd: 112, delay: 120, count: 12, spread: 1_024, speed: ENEMY_BULLET_SLOW_FX })],
      activePartIds: [...C8_HATCHES],
      spawnEvents: [],
      // Staggered diagonal pop-up silos: pair A (fl + rr) opens 150 t, then pair B (fr + rl).
      partShutterCycle: { groupA: C8_HATCH_A, groupB: C8_HATCH_B, periodTicks: 150, transitionTicks: 24 },
    },
    {
      hpThresholdBps: 5_000,
      // `$BFA4` full: the iconic 24-shot 22.5°-step continuous spiral stream + 16-shot diamond rings.
      coreAttacks: [
        atk('spiral', {
          cd: SPIRAL_CD_TICKS,
          delay: 60,
          count: 1,
          spread: SPIRAL_STEP_ANG,
          speed: ENEMY_BULLET_SLOW_FX,
          spiralAng: SPIRAL_ANG_PER_TICK,
          radius: 448,
        }),
        atk('radial', { cd: 160, delay: 120, count: 16, spread: 1_024, speed: ENEMY_BULLET_SLOW_FX, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C8_HATCHES],
      spawnEvents: [powerBlimp(60, 2_200)],
      partShutterCycle: { groupA: C8_HATCH_A, groupB: C8_HATCH_B, periodTicks: 120, transitionTicks: 24 },
    },
  ],
});
