// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId, EnemyAttackDef } from '../../types';
import { atk, classicBoss, part, powerBlimp, PX } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 6 — Colossal Edge-to-Edge Cruciform Camo Super-Bomber          */
/* (`$64` body with 7 animated parts + `$48` core: 512 HP)              */
/* ------------------------------------------------------------------ */
//
// `boss_s6.png`: a 248×166 logical cruciform Flying Fortress whose camo wings span the whole playfield.
// Logical part sockets (2× hull pixel = 248 + 2·x, 166 + 2·y), locked 1:1 with `BOSS_C6_VISUAL_SPEC`:
//   core     (  0, +10)  belly amber bomb-bay reactor
//   wing_fl  (-84, +14)  outer leading-edge rotary cannon     wing_fr (+84, +14)
//   wing_rl  (-48, -16)  inner trailing-edge rotary cannon    wing_rr (+48, -16)
//
// `$B8D4` fires 3 mirrored aimed pairs whose spread breathes through `$B962` [18,15,12,10…]:
//   outer cannons alternate 18→15 (144 → 120 angle units), inner cannons 12→10 (96 → 80),
//   and the core holds a narrow centre pair.

const C6_OUTER: readonly BossPartId[] = ['boss_c6_super_bomber_wing_fl', 'boss_c6_super_bomber_wing_fr'];
const C6_INNER: readonly BossPartId[] = ['boss_c6_super_bomber_wing_rl', 'boss_c6_super_bomber_wing_rr'];

/** Outer leading-edge cannons: wide breathing pair (spread 18 → 15). */
function outerBreathingPair(): readonly EnemyAttackDef[] {
  return [
    atk('aimed', { cd: 200, delay: 110, count: 2, spread: 144, shape: 'diamond', radius: 448 }),
    atk('aimed', { cd: 200, delay: 210, count: 2, spread: 120, shape: 'diamond', radius: 448 }),
  ];
}

/** Inner trailing-edge cannons: tight breathing pair (spread 12 → 10), offset half a beat from the outer pair. */
function innerBreathingPair(): readonly EnemyAttackDef[] {
  return [
    atk('aimed', { cd: 200, delay: 160, count: 2, spread: 96, shape: 'diamond', radius: 448 }),
    atk('aimed', { cd: 200, delay: 260, count: 2, spread: 80, shape: 'diamond', radius: 448 }),
  ];
}

export const BOSS_C6_SUPER_BOMBER: BossDef = classicBoss({
  id: 'boss_c6_super_bomber',
  /** v0.9 b1: 6_000 t timeout (>= 40% headroom over the slowest `average` human-bot plane). */
  timeoutTicks: 6_000,
  layer: 'air',
  maxHpSub: 800_000,
  extendOnDefeat: true,
  // Towering slow sweep across the playfield: the wingtips brush both screen edges at every station.
  motion: {
    kind: 'waypoints',
    points: [
      { xFx: 135 * PX, yFx: 102 * PX, dwellTicks: 150 },
      { xFx: 106 * PX, yFx: 96 * PX, dwellTicks: 120 },
      { xFx: 135 * PX, yFx: 110 * PX, dwellTicks: 90 },
      { xFx: 164 * PX, yFx: 96 * PX, dwellTicks: 120 },
    ],
    speedFx: 160,
  },
  hoverYPx: 102,
  scoreReward: 20,
  hullHalfWPx: 84,
  hullHalfHPx: 34,
  parts: [
    part('boss_c6_super_bomber_core', 'core', 0, 10, 800_000, [], { radiusPx: 16 }),
    part('boss_c6_super_bomber_wing_fl', 'turret', -84, 14, 90_000, outerBreathingPair(), { radiusPx: 12 }),
    part('boss_c6_super_bomber_wing_fr', 'turret', 84, 14, 90_000, outerBreathingPair(), { radiusPx: 12 }),
    part('boss_c6_super_bomber_wing_rl', 'turret', -48, -16, 90_000, innerBreathingPair(), { radiusPx: 12 }),
    part('boss_c6_super_bomber_wing_rr', 'turret', 48, -16, 90_000, innerBreathingPair(), { radiusPx: 12 }),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // Core: narrow centre pair under the breathing wing cannons.
      coreAttacks: [atk('aimed', { cd: 150, delay: 150, count: 2, spread: 32, shape: 'diamond', radius: 448 })],
      activePartIds: [...C6_OUTER, ...C6_INNER],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      // Phase 2: belly carpet-bomb spreads (wide slow curtain) + escort interceptor flights.
      coreAttacks: [
        atk('aimed', { cd: 120, delay: 90, count: 2, spread: 24, shape: 'diamond', radius: 448 }),
        atk('curtain', { cd: 170, delay: 60, count: 7, spread: 384, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
      ],
      activePartIds: [...C6_OUTER, ...C6_INNER],
      spawnEvents: [powerBlimp(60, 2_200)],
      summons: [
        {
          enemyId: 'enemy_dune_skimmer', count: 2, path: 'sine', hpScaleBps: 10_000,
          intervalTicks: 360, initialDelayTicks: 150, maxAlive: 2, phaseAddScoreCap: 4,
        },
        {
          enemyId: 'enemy_mirage_ace', count: 1, path: 'dive', hpScaleBps: 10_000,
          intervalTicks: 480, initialDelayTicks: 330, maxAlive: 1, phaseAddScoreCap: 4,
        },
      ],
    },
  ],
});
