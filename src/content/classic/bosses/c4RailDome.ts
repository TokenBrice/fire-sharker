// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_FAST_FX, ENEMY_BULLET_MED_FX, ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp, PX, railBeam } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 4 — Dual-Track Rail Siege Fortress (`$61` body + `$46` + `$45`) */
/*           + independent right-track Armored Gun-Train Car           */
/* ------------------------------------------------------------------ */

const C4_ARMOR: readonly BossPartId[] = ['boss_c4_rail_dome_armor_l', 'boss_c4_rail_dome_armor_r'];
const C4_CANNONS: readonly BossPartId[] = ['boss_c4_rail_dome_cannon_l', 'boss_c4_rail_dome_cannon_r'];
const C4_GUN_CAR: BossPartId = 'boss_c4_rail_dome_gun_car';

export const BOSS_C4_RAIL_DOME: BossDef = classicBoss({
  id: 'boss_c4_rail_dome',
  layer: 'ground',
  maxHpSub: 1_000_000,
  extendOnDefeat: false,
  // Fortress cruises the left/centre track; the gun car (+72 px) stays inside the 270 px playfield (166..200 px).
  motion: { kind: 'rail_traverse', trackXsFx: [94 * PX, 114 * PX, 128 * PX, 110 * PX], speedFx: 160, dwellTicks: 120 },
  hoverYPx: 96,
  salvageReward: 18,
  hullHalfWPx: 46,
  hullHalfHPx: 62,
  parts: [
    part('boss_c4_rail_dome_core', 'core', 0, -8, 1_000_000, [], { radiusPx: 18 }),
    // Louvered flank radiator banks: aimed needle bursts.
    part('boss_c4_rail_dome_armor_l', 'hardpoint', -36, -10, 140_000, [
      atk('aimed', { cd: 140, delay: 150, count: 3, spread: 40, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ], { armorBps: 1_000, radiusPx: 13 }),
    part('boss_c4_rail_dome_armor_r', 'hardpoint', 36, -10, 140_000, [
      atk('aimed', { cd: 140, delay: 220, count: 3, spread: 40, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ], { armorBps: 1_000, radiusPx: 13 }),
    // Twin lower heavy rail-cannon bays: alternating telegraphed rail beams + aimed 3-shot salvos.
    part('boss_c4_rail_dome_cannon_l', 'turret', -26, 44, 120_000, [
      railBeam(300, 180, 240),
      atk('aimed', { cd: 120, delay: 90, count: 3, spread: 64, shape: 'diamond', radius: 448 }),
    ], { radiusPx: 13 }),
    part('boss_c4_rail_dome_cannon_r', 'turret', 26, 44, 120_000, [
      railBeam(300, 330, 240),
      atk('aimed', { cd: 120, delay: 150, count: 3, spread: 64, shape: 'diamond', radius: 448 }),
    ], { radiusPx: 13 }),
    // Independent right-track Gun-Train Car: glides up/down its own rail (armorGroup 1 — the core unlocks
    // as soon as the 4 fortress parts break); broadside aimed bursts + downward needle curtain.
    part(C4_GUN_CAR, 'turret', 72, 8, 160_000, [
      atk('aimed', { cd: 150, delay: 120, count: 3, spread: 48, speed: ENEMY_BULLET_MED_FX, radius: 448 }),
      atk('curtain', { cd: 180, delay: 200, count: 4, spread: 96, speed: ENEMY_BULLET_SLOW_FX, shape: 'needle', radius: 384 }),
    ], { armorGroup: 1, slideYPx: 34, slidePeriodTicks: 240, radiusPx: 18, salvage: 4 }),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$BD54`: rotating 2-arm spiral, opposite pair every rank_timer_A.
      coreAttacks: [atk('spiral', { cd: 12, delay: 90, count: 2, spread: 512, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 3 })],
      activePartIds: [...C4_ARMOR, ...C4_CANNONS, C4_GUN_CAR],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      // Faster siege traverse, still keeping the right-track gun car on-screen (152..206 px).
      motion: { kind: 'rail_traverse', trackXsFx: [80 * PX, 134 * PX], speedFx: 224, dwellTicks: 90 },
      // `$BD54` enraged: counter-rotating dual spiral.
      coreAttacks: [
        atk('spiral', { cd: 10, delay: 60, count: 2, spread: 512, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 4 }),
        atk('spiral', { cd: 20, delay: 80, count: 2, spread: 512, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 4, spiralDir: -1, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C4_ARMOR, ...C4_CANNONS, C4_GUN_CAR],
      spawnEvents: [powerBlimp(60, 2_200)],
    },
  ],
});
