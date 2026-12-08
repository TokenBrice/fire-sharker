// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_FAST_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 5 — Strato-Rail Hover-Tank (`$4E` core + `$4F`/`$50` pods)    */
/* ------------------------------------------------------------------ */

const C5_PODS: readonly BossPartId[] = ['boss_c5_hover_tank_pod_l', 'boss_c5_hover_tank_pod_r'];

export const BOSS_C5_HOVER_TANK: BossDef = classicBoss({
  id: 'boss_c5_hover_tank',
  layer: 'ground',
  maxHpSub: 640_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 480 },
  hoverYPx: 90,
  salvageReward: 18,
  hullHalfWPx: 30,
  hullHalfHPx: 22,
  parts: [
    part('boss_c5_hover_tank_core', 'core', 0, 2, 640_000, [], { radiusPx: 16 }),
    // `$BE86`: pods lock at ±28 px, glide out to ±54 px, fire a wide 5-way aimed fan, retract.
    part('boss_c5_hover_tank_pod_l', 'turret', -28, 4, 110_000, [
      atk('aimed', { cd: 240, delay: 120, count: 5, spread: 192, radius: 640 }),
    ], { slidePx: -26, slidePeriodTicks: 240, radiusPx: 12 }),
    part('boss_c5_hover_tank_pod_r', 'turret', 28, 4, 110_000, [
      atk('aimed', { cd: 240, delay: 120, count: 5, spread: 192, radius: 640 }),
    ], { slidePx: 26, slidePeriodTicks: 240, radiusPx: 12 }),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$BDBC`: twin parallel downward piercing streams.
      coreAttacks: [
        atk('curtain', { cd: 18, delay: 90, count: 2, spread: 24, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
      ],
      activePartIds: [...C5_PODS],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 16_384, periodTicks: 400, verticalAmpFx: 3_072 },
      coreAttacks: [
        atk('curtain', { cd: 14, delay: 60, count: 2, spread: 24, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
        atk('aimed', { cd: 160, delay: 100, count: 3, spread: 96, radius: 640 }),
      ],
      activePartIds: [...C5_PODS],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});
