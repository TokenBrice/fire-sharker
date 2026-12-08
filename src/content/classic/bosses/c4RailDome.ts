// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_FAST_FX, ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp, PX, railBeam } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 4 — Rail-Dome Siege Battery (`$61` body + `$46` + `$45`)      */
/* ------------------------------------------------------------------ */

const C4_ARMOR: readonly BossPartId[] = ['boss_c4_rail_dome_armor_l', 'boss_c4_rail_dome_armor_r'];
const C4_CANNONS: readonly BossPartId[] = ['boss_c4_rail_dome_cannon_l', 'boss_c4_rail_dome_cannon_r'];

export const BOSS_C4_RAIL_DOME: BossDef = classicBoss({
  id: 'boss_c4_rail_dome',
  layer: 'ground',
  maxHpSub: 580_000,
  extendOnDefeat: false,
  motion: { kind: 'rail_traverse', trackXsFx: [96 * PX, 135 * PX, 174 * PX, 135 * PX], speedFx: 160, dwellTicks: 120 },
  hoverYPx: 94,
  salvageReward: 18,
  hullHalfWPx: 46,
  hullHalfHPx: 30,
  parts: [
    part('boss_c4_rail_dome_core', 'core', 0, -2, 580_000, [], { radiusPx: 16 }),
    // Dome armour shoulders: light aimed needle pairs.
    part('boss_c4_rail_dome_armor_l', 'hardpoint', -34, -14, 90_000, [
      atk('aimed', { cd: 140, delay: 150, count: 2, spread: 40, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ], { armorBps: 1_000, radiusPx: 12 }),
    part('boss_c4_rail_dome_armor_r', 'hardpoint', 34, -14, 90_000, [
      atk('aimed', { cd: 140, delay: 220, count: 2, spread: 40, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ], { armorBps: 1_000, radiusPx: 12 }),
    // Twin forward rail cannons: alternating telegraphed rail beams + aimed 3-shot salvos.
    part('boss_c4_rail_dome_cannon_l', 'turret', -26, 24, 75_000, [
      railBeam(300, 180, 240),
      atk('aimed', { cd: 120, delay: 90, count: 3, spread: 64, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c4_rail_dome_cannon_r', 'turret', 26, 24, 75_000, [
      railBeam(300, 330, 240),
      atk('aimed', { cd: 120, delay: 150, count: 3, spread: 64, shape: 'diamond', radius: 448 }),
    ]),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$BD54`: rotating 2-arm spiral, opposite pair every rank_timer_A.
      coreAttacks: [atk('spiral', { cd: 12, delay: 90, count: 2, spread: 512, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 3 })],
      activePartIds: [...C4_ARMOR, ...C4_CANNONS],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      motion: { kind: 'rail_traverse', trackXsFx: [84 * PX, 186 * PX], speedFx: 224, dwellTicks: 90 },
      coreAttacks: [
        atk('spiral', { cd: 10, delay: 60, count: 2, spread: 512, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 4 }),
        atk('spiral', { cd: 20, delay: 80, count: 2, spread: 512, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 4, spiralDir: -1, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C4_ARMOR, ...C4_CANNONS],
      spawnEvents: [powerBlimp(60, 2_200)],
    },
  ],
});
