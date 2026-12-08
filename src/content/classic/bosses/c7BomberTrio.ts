// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_FAST_FX, ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 7 — Metropolis Heavy Bomber Wing (`$51` ×3, `$C034`)          */
/* ------------------------------------------------------------------ */

const C7_WINGS: readonly BossPartId[] = ['boss_c7_bomber_trio_wing_l', 'boss_c7_bomber_trio_wing_r'];
const C7_TURRETS: readonly BossPartId[] = ['boss_c7_bomber_trio_turret_l', 'boss_c7_bomber_trio_turret_r'];

export const BOSS_C7_BOMBER_TRIO: BossDef = classicBoss({
  id: 'boss_c7_bomber_trio',
  layer: 'air',
  maxHpSub: 760_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 14_336, periodTicks: 600, verticalAmpFx: 4_096 },
  hoverYPx: 86,
  salvageReward: 20,
  hullHalfWPx: 64,
  hullHalfHPx: 22,
  parts: [
    part('boss_c7_bomber_trio_core', 'core', 0, 4, 760_000, [], { radiusPx: 16 }),
    // `$C0F6`: waving mirrored small-bullet curtains from the flanking wing bombers (counter-rotating).
    part('boss_c7_bomber_trio_wing_l', 'hardpoint', -58, -10, 90_000, [
      atk('spiral', { cd: 16, delay: 120, count: 3, spread: 48, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 2, shape: 'diamond', radius: 384 }),
    ], { radiusPx: 14 }),
    part('boss_c7_bomber_trio_wing_r', 'hardpoint', 58, -10, 90_000, [
      atk('spiral', { cd: 16, delay: 120, count: 3, spread: 48, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 2, spiralDir: -1, shape: 'diamond', radius: 384 }),
    ], { radiusPx: 14 }),
    // Twin defensive belly turrets: aimed double shots.
    part('boss_c7_bomber_trio_turret_l', 'turret', -24, 22, 70_000, [
      atk('aimed', { cd: 110, delay: 90, count: 2, spread: 40, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ]),
    part('boss_c7_bomber_trio_turret_r', 'turret', 24, 22, 70_000, [
      atk('aimed', { cd: 110, delay: 145, count: 2, spread: 40, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ]),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [atk('curtain', { cd: 140, delay: 120, count: 5, spread: 256, speed: ENEMY_BULLET_SLOW_FX })],
      activePartIds: [...C7_WINGS, ...C7_TURRETS],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 18_432, periodTicks: 480, verticalAmpFx: 6_144 },
      coreAttacks: [
        atk('curtain', { cd: 120, delay: 60, count: 6, spread: 320, speed: ENEMY_BULLET_SLOW_FX }),
        atk('aimed', { cd: 150, delay: 100, count: 3, spread: 80, radius: 640 }),
      ],
      activePartIds: [...C7_WINGS, ...C7_TURRETS],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});
