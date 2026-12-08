// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_FAST_FX, ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 9 — Glacier Ice-Hovercraft Trio (`$58` ×3, `$B778`)           */
/* ------------------------------------------------------------------ */

const C9_ESCORTS: readonly BossPartId[] = ['boss_c9_hovercraft_trio_escort_l', 'boss_c9_hovercraft_trio_escort_r'];
const C9_GUNS: readonly BossPartId[] = ['boss_c9_hovercraft_trio_gun_l', 'boss_c9_hovercraft_trio_gun_r'];

export const BOSS_C9_HOVERCRAFT_TRIO: BossDef = classicBoss({
  id: 'boss_c9_hovercraft_trio',
  layer: 'ground',
  maxHpSub: 880_000,
  extendOnDefeat: false,
  motion: { kind: 'twin_orbit', amplitudeFx: 6_144, periodTicks: 600, separationFx: 0 },
  hoverYPx: 92,
  salvageReward: 22,
  hullHalfWPx: 64,
  hullHalfHPx: 28,
  parts: [
    part('boss_c9_hovercraft_trio_core', 'core', 0, 2, 880_000, [], { radiusPx: 16 }),
    // Flanking crimson / emerald escorts: crisp 5-way V-sweep fans with smooth opposite lateral hover sway.
    part('boss_c9_hovercraft_trio_escort_l', 'hardpoint', -50, 16, 90_000, [
      atk('curtain', { cd: 150, delay: 110, count: 5, spread: 224, radius: 576 }),
    ], { armorGroup: 0, radiusPx: 14, slidePx: -10, slidePeriodTicks: 300 }),
    part('boss_c9_hovercraft_trio_escort_r', 'hardpoint', 50, 16, 90_000, [
      atk('curtain', { cd: 150, delay: 185, count: 5, spread: 224, radius: 576 }),
    ], { armorGroup: 0, radiusPx: 14, slidePx: 10, slidePeriodTicks: 300 }),
    // `$B856`: hull guns facing the player fire twin aimed shots.
    part('boss_c9_hovercraft_trio_gun_l', 'turret', -26, -22, 55_000, [
      atk('aimed', { cd: 100, delay: 90, count: 2, spread: 32, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ]),
    part('boss_c9_hovercraft_trio_gun_r', 'turret', 26, -22, 55_000, [
      atk('aimed', { cd: 100, delay: 140, count: 2, spread: 32, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ]),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [atk('aimed', { cd: 150, delay: 130, count: 3, spread: 96, radius: 640 })],
      activePartIds: [...C9_ESCORTS, ...C9_GUNS],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      // Phase 2: escorts break formation into an aggressive patrol; core adds a sweeping V-fan.
      motion: { kind: 'patrol_sine', amplitudeFx: 16_384, periodTicks: 420, verticalAmpFx: 3_072 },
      coreAttacks: [
        atk('aimed', { cd: 120, delay: 60, count: 3, spread: 96, radius: 640 }),
        atk('curtain', { cd: 140, delay: 110, count: 7, spread: 352, speed: ENEMY_BULLET_SLOW_FX, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C9_ESCORTS, ...C9_GUNS],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});
