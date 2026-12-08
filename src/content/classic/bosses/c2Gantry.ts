// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------------------------------ */
/* Stage 2 — Harbor Hollow-Arch Gantry-Crawler Fortress (`$60` body + `$44` core, `$B710`)     */
/*   + forward Crimson Missile-Crawler patrolling the arch mouth (`boss_s2.png`).              */
/*                                                                                            */
/* Logical layout (hull 160×144, centre = boss origin):                                       */
/*   core (0,-16) louvered-deck amber furnace · turrets (∓52,-30) shoulder bunker / well       */
/*   rail-bunker pods (∓52,42) lower legs · crawler (0,72) arch mouth, 2D raised-cosine patrol */
/* ------------------------------------------------------------------------------------------ */

const C2_TURRETS: readonly BossPartId[] = ['boss_c2_gantry_turret_l', 'boss_c2_gantry_turret_r'];
const C2_TREADS: readonly BossPartId[] = ['boss_c2_gantry_tread_l', 'boss_c2_gantry_tread_r'];
const C2_CRAWLER: readonly BossPartId[] = ['boss_c2_gantry_crawler'];

/** `$B710` big-orb fan: 5 shots, 33.75° step (96 of 1024) => 384 total fan width. */
const B710_FAN_SPREAD = 384;

export const BOSS_C2_GANTRY: BossDef = classicBoss({
  id: 'boss_c2_gantry',
  layer: 'ground',
  maxHpSub: 760_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 10_240, periodTicks: 540 },
  hoverYPx: 96,
  salvageReward: 16,
  hullHalfWPx: 68,
  hullHalfHPx: 44,
  parts: [
    part('boss_c2_gantry_core', 'core', 0, -16, 760_000, [], { radiusPx: 16 }),
    // Twin shoulder rotary turrets: staggered 3-way aimed bursts (volleys alternate L/R).
    part('boss_c2_gantry_turret_l', 'turret', -52, -30, 96_000, [
      atk('aimed', { cd: 150, delay: 120, count: 3, spread: 96 }),
    ]),
    part('boss_c2_gantry_turret_r', 'turret', 52, -30, 96_000, [
      atk('aimed', { cd: 150, delay: 195, count: 3, spread: 96 }),
    ]),
    // ROM mid-class `$42`: twin big bullets straight down from the lower-leg rail-bunker pods.
    part('boss_c2_gantry_tread_l', 'hardpoint', -52, 42, 108_000, [
      atk('curtain', { cd: 110, delay: 90, count: 2, spread: 32, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
    ], { radiusPx: 13 }),
    part('boss_c2_gantry_tread_r', 'hardpoint', 52, 42, 108_000, [
      atk('curtain', { cd: 110, delay: 145, count: 2, spread: 32, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
    ], { radiusPx: 13 }),
    // Forward crimson missile-crawler: 5-way downward needle fan that sweeps with its lateral patrol.
    part('boss_c2_gantry_crawler', 'hardpoint', 0, 72, 92_000, [
      atk('curtain', { cd: 120, delay: 150, count: 5, spread: 160, shape: 'needle', radius: 448 }),
    ], { armorGroup: 0, radiusPx: 15, slidePx: 46, slideYPx: 8, slidePeriodTicks: 240 }),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$B710`: 5-way aimed big-orb fan (33.75° step) every rank_timer_B.
      coreAttacks: [atk('aimed', { cd: 130, delay: 100, count: 5, spread: B710_FAN_SPREAD, radius: 640 })],
      activePartIds: [...C2_TURRETS, ...C2_TREADS, ...C2_CRAWLER],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 14_336, periodTicks: 420 },
      coreAttacks: [
        atk('aimed', { cd: 110, delay: 60, count: 5, spread: B710_FAN_SPREAD, radius: 640 }),
        atk('aimed', { cd: 170, delay: 140, count: 5, spread: 320, speed: ENEMY_BULLET_SLOW_FX, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C2_TURRETS, ...C2_TREADS, ...C2_CRAWLER],
      spawnEvents: [powerBlimp(60, 2_200)],
      // Phase 2 harbor reinforcements roll out of the lower-leg rail bunkers.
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
