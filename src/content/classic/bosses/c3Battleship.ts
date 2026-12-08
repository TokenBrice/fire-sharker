// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 3 — Emerald Dreadnought (`$4B` core + `$4C` pods + `$41`)     */
/* ------------------------------------------------------------------ */

const C3_FLAK: readonly BossPartId[] = [
  'boss_c3_battleship_flak_fl',
  'boss_c3_battleship_flak_fr',
  'boss_c3_battleship_flak_rl',
  'boss_c3_battleship_flak_rr',
];

export const BOSS_C3_BATTLESHIP: BossDef = classicBoss({
  id: 'boss_c3_battleship',
  layer: 'ground',
  maxHpSub: 500_000,
  extendOnDefeat: true,
  motion: { kind: 'patrol_sine', amplitudeFx: 8_192, periodTicks: 720 },
  hoverYPx: 96,
  salvageReward: 18,
  hullHalfWPx: 56,
  hullHalfHPx: 36,
  parts: [
    part('boss_c3_battleship_core', 'core', 0, 4, 500_000, [], { radiusPx: 16 }),
    // 4 corner rotary flak nests: alternating aimed 3-bursts (front pair, then rear pair).
    part('boss_c3_battleship_flak_fl', 'turret', -48, 26, 60_000, [
      atk('aimed', { cd: 160, delay: 100, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c3_battleship_flak_fr', 'turret', 48, 26, 60_000, [
      atk('aimed', { cd: 160, delay: 140, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c3_battleship_flak_rl', 'turret', -48, -26, 60_000, [
      atk('aimed', { cd: 160, delay: 180, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c3_battleship_flak_rr', 'turret', 48, -26, 60_000, [
      atk('aimed', { cd: 160, delay: 220, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ]),
    // Armoured deck launcher hatch: slow 6-orb downward barrage. It sits directly behind the core (which
    // soaks frontal fire), so it uses its own armorGroup and never keeps the core armoured.
    part('boss_c3_battleship_hatch', 'hardpoint', 0, -24, 90_000, [
      atk('curtain', { cd: 200, delay: 160, count: 6, spread: 320, speed: ENEMY_BULLET_SLOW_FX, radius: 576 }),
    ], { radiusPx: 13, armorBps: 1_000, armorGroup: 1 }),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$BC28` (Phase 1): a single 5-way aimed fan per `$E0` cycle.
      coreAttacks: [atk('aimed', { cd: 224, delay: 120, count: 5, spread: 160, radius: 640 })],
      activePartIds: [...C3_FLAK, 'boss_c3_battleship_hatch'],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 600 },
      // `$BC28` (Phase 2): two 5-way aimed fans per cycle (wide + narrow) for crossing lanes.
      coreAttacks: [
        atk('aimed', { cd: 224, delay: 60, count: 5, spread: 160, radius: 640 }),
        atk('aimed', { cd: 224, delay: 100, count: 5, spread: 288, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
      ],
      activePartIds: [...C3_FLAK, 'boss_c3_battleship_hatch'],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});
