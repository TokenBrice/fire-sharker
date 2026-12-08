// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 8 — Reef Armada Supercarrier (`$4A` core + hatches `$52-$55`) */
/* ------------------------------------------------------------------ */

const C8_HATCH_A: readonly BossPartId[] = ['boss_c8_carrier_hatch_fl', 'boss_c8_carrier_hatch_rr'];
const C8_HATCH_B: readonly BossPartId[] = ['boss_c8_carrier_hatch_fr', 'boss_c8_carrier_hatch_rl'];
const C8_HATCHES: readonly BossPartId[] = [...C8_HATCH_A, ...C8_HATCH_B];

/** `$52`: a pop-up deck hatch turret opens, then fires a 5-way aimed fan. */
function c8Hatch(id: BossPartId, x: number, y: number, delay: number): BossPartDef {
  return part(id, 'turret', x, y, 50_000, [atk('aimed', { cd: 120, delay, count: 5, spread: 160, radius: 576 })]);
}

export const BOSS_C8_CARRIER: BossDef = classicBoss({
  id: 'boss_c8_carrier',
  layer: 'ground',
  maxHpSub: 820_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 9_216, periodTicks: 660, verticalAmpFx: 2_048 },
  hoverYPx: 96,
  salvageReward: 22,
  hullHalfWPx: 56,
  hullHalfHPx: 36,
  parts: [
    part('boss_c8_carrier_core', 'core', 0, 0, 820_000, [], { radiusPx: 17 }),
    c8Hatch('boss_c8_carrier_hatch_fl', -46, 26, 100),
    c8Hatch('boss_c8_carrier_hatch_fr', 46, 26, 160),
    c8Hatch('boss_c8_carrier_hatch_rl', -46, -26, 160),
    c8Hatch('boss_c8_carrier_hatch_rr', 46, -26, 100),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$BFA4` (opening): a 12-shot ring per `$70` frames.
      coreAttacks: [atk('radial', { cd: 112, delay: 120, count: 12, spread: 1_024, speed: ENEMY_BULLET_SLOW_FX })],
      activePartIds: [...C8_HATCHES],
      spawnEvents: [],
      // Staggered pop-up hatches: diagonal pairs open 150 t, then swap.
      partShutterCycle: { groupA: C8_HATCH_A, groupB: C8_HATCH_B, periodTicks: 150, transitionTicks: 24 },
    },
    {
      hpThresholdBps: 5_000,
      // `$BFA4` full: the iconic 24-shot 22.5°-step spiral stream.
      coreAttacks: [
        atk('spiral', { cd: 6, delay: 60, count: 1, spread: 0, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 11, radius: 448 }),
        atk('radial', { cd: 160, delay: 120, count: 16, spread: 1_024, speed: ENEMY_BULLET_SLOW_FX, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C8_HATCHES],
      spawnEvents: [powerBlimp(60, 2_200)],
      partShutterCycle: { groupA: C8_HATCH_A, groupB: C8_HATCH_B, periodTicks: 120, transitionTicks: 24 },
    },
  ],
});
