// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp, PX } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 6 — Desert Flying-Wing Super-Bomber (`$64` body + `$48`)      */
/* ------------------------------------------------------------------ */

const C6_OUTER: readonly BossPartId[] = ['boss_c6_super_bomber_wing_fl', 'boss_c6_super_bomber_wing_fr'];
const C6_INNER: readonly BossPartId[] = ['boss_c6_super_bomber_wing_rl', 'boss_c6_super_bomber_wing_rr'];

export const BOSS_C6_SUPER_BOMBER: BossDef = classicBoss({
  id: 'boss_c6_super_bomber',
  layer: 'air',
  maxHpSub: 700_000,
  extendOnDefeat: true,
  // Sweep across the playfield and hold at each station (playfield-wide flying wing).
  motion: {
    kind: 'waypoints',
    points: [
      { xFx: 135 * PX, yFx: 84 * PX, dwellTicks: 150 },
      { xFx: 108 * PX, yFx: 80 * PX, dwellTicks: 120 },
      { xFx: 162 * PX, yFx: 80 * PX, dwellTicks: 120 },
    ],
    speedFx: 192,
  },
  hoverYPx: 84,
  salvageReward: 20,
  hullHalfWPx: 70,
  hullHalfHPx: 20,
  parts: [
    part('boss_c6_super_bomber_core', 'core', 0, 6, 700_000, [], { radiusPx: 16 }),
    // `$B8D4`: 3 mirrored aimed pairs whose spread breathes [18,15,12,10…] — outer cannons wide, inner tight.
    part('boss_c6_super_bomber_wing_fl', 'turret', -74, 14, 80_000, [
      atk('aimed', { cd: 150, delay: 110, count: 2, spread: 112, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c6_super_bomber_wing_fr', 'turret', 74, 14, 80_000, [
      atk('aimed', { cd: 150, delay: 110, count: 2, spread: 112, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c6_super_bomber_wing_rl', 'turret', -42, -16, 80_000, [
      atk('aimed', { cd: 150, delay: 185, count: 2, spread: 56, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c6_super_bomber_wing_rr', 'turret', 42, -16, 80_000, [
      atk('aimed', { cd: 150, delay: 185, count: 2, spread: 56, shape: 'diamond', radius: 448 }),
    ]),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [atk('aimed', { cd: 150, delay: 150, count: 2, spread: 32, shape: 'diamond', radius: 448 })],
      activePartIds: [...C6_OUTER, ...C6_INNER],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      // Phase 2: belly carpet-bomb spreads (wide slow curtain) under the breathing aimed pairs.
      coreAttacks: [
        atk('aimed', { cd: 120, delay: 90, count: 2, spread: 32, shape: 'diamond', radius: 448 }),
        atk('curtain', { cd: 150, delay: 60, count: 7, spread: 384, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
      ],
      activePartIds: [...C6_OUTER, ...C6_INNER],
      spawnEvents: [powerBlimp(60, 2_200)],
    },
  ],
});
