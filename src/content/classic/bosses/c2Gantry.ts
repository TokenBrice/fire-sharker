// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 2 — Iron Gantry Crawler (`$60` body + `$44` core, `$B710`)    */
/* ------------------------------------------------------------------ */

const C2_TURRETS: readonly BossPartId[] = ['boss_c2_gantry_turret_l', 'boss_c2_gantry_turret_r'];
const C2_TREADS: readonly BossPartId[] = ['boss_c2_gantry_tread_l', 'boss_c2_gantry_tread_r'];

export const BOSS_C2_GANTRY: BossDef = classicBoss({
  id: 'boss_c2_gantry',
  layer: 'ground',
  maxHpSub: 420_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 10_240, periodTicks: 540 },
  hoverYPx: 92,
  salvageReward: 16,
  hullHalfWPx: 48,
  hullHalfHPx: 28,
  parts: [
    part('boss_c2_gantry_core', 'core', 0, -4, 420_000, [], { radiusPx: 15 }),
    // Twin gantry turrets: 3-way aimed big-orb fans (staggered so the volleys alternate L/R).
    part('boss_c2_gantry_turret_l', 'turret', -32, -16, 70_000, [
      atk('aimed', { cd: 150, delay: 120, count: 3, spread: 96 }),
    ]),
    part('boss_c2_gantry_turret_r', 'turret', 32, -16, 70_000, [
      atk('aimed', { cd: 150, delay: 195, count: 3, spread: 96 }),
    ]),
    // ROM mid-class `$42`: twin big bullets straight down from the tread pods.
    part('boss_c2_gantry_tread_l', 'hardpoint', -40, 20, 80_000, [
      atk('curtain', { cd: 110, delay: 90, count: 2, spread: 32, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
    ], { radiusPx: 12 }),
    part('boss_c2_gantry_tread_r', 'hardpoint', 40, 20, 80_000, [
      atk('curtain', { cd: 110, delay: 145, count: 2, spread: 32, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
    ], { radiusPx: 12 }),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$B710`: 5-way aimed big-orb fan every rank_timer_B.
      coreAttacks: [atk('aimed', { cd: 130, delay: 100, count: 5, spread: 192, radius: 640 })],
      activePartIds: [...C2_TURRETS, ...C2_TREADS],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 14_336, periodTicks: 420 },
      coreAttacks: [
        atk('aimed', { cd: 110, delay: 60, count: 5, spread: 192, radius: 640 }),
        atk('aimed', { cd: 170, delay: 140, count: 5, spread: 320, speed: ENEMY_BULLET_SLOW_FX, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C2_TURRETS, ...C2_TREADS],
      spawnEvents: [powerBlimp(60, 2_200)],
      summons: [
        {
          enemyId: 'enemy_light_tank', count: 1, path: 'straight', hpScaleBps: 10_000,
          intervalTicks: 300, initialDelayTicks: 120, maxAlive: 2, phaseAddSalvageCap: 4,
          requiresPartId: 'boss_c2_gantry_tread_l', spawnFromPart: true,
        },
        {
          enemyId: 'enemy_rocket_battery', count: 1, path: 'straight', hpScaleBps: 10_000,
          intervalTicks: 360, initialDelayTicks: 240, maxAlive: 1, phaseAddSalvageCap: 4,
          requiresPartId: 'boss_c2_gantry_tread_r', spawnFromPart: true,
        },
      ],
    },
  ],
});
