// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_FAST_FX, ENEMY_BULLET_MED_FX, ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 7 — Metropolis Heavy Bomber Squadron (`$51` ×3, `$C034`)      */
/* ------------------------------------------------------------------ */
//
// ROM: three `$51` twin-prop heavy bombers (320 HP each). `$C034` — while the player is below, each
// bomber throws the `$C0F6` waving mirrored small-bullet fan; otherwise the rear guns fire straight up.
// Fire Sharker flies all three together: a lead command bomber (core + twin belly ball-turrets) with two
// full-size wing bombers weaving in V-formation at (±76, −22) on opposite-phase 2D slide arcs.

const C7_WINGS: readonly BossPartId[] = ['boss_c7_bomber_trio_wing_l', 'boss_c7_bomber_trio_wing_r'];
const C7_TURRETS: readonly BossPartId[] = ['boss_c7_bomber_trio_turret_l', 'boss_c7_bomber_trio_turret_r'];

/** Formation weave: 240-tick raised-cosine breath, wingmen in opposite phase. */
const WEAVE_PERIOD_TICKS = 240;
const WEAVE_HALF_PERIOD_TICKS = 120;

export const BOSS_C7_BOMBER_TRIO: BossDef = classicBoss({
  id: 'boss_c7_bomber_trio',
  /** v0.9 b1: 6_000 t timeout (>= 40% headroom over the slowest `average` human-bot plane). */
  timeoutTicks: 6_000,
  layer: 'air',
  maxHpSub: 840_000,
  extendOnDefeat: false,
  // Graceful high-altitude patrol: narrow sway so the 3-plane formation stays inside the playfield.
  motion: { kind: 'patrol_sine', amplitudeFx: 8_192, periodTicks: 720, verticalAmpFx: 3_072 },
  hoverYPx: 100,
  scoreReward: 20,
  hullHalfWPx: 68,
  hullHalfHPx: 34,
  parts: [
    // Dorsal golden-framed reactor bomb bay.
    part('boss_c7_bomber_trio_core', 'core', 0, 6, 840_000, [], { radiusPx: 18 }),
    // `$C0F6`: counter-rotating waving mirrored small-bullet curtains from the weaving wing bombers.
    part('boss_c7_bomber_trio_wing_l', 'hardpoint', -76, -22, 110_000, [
      atk('spiral', { cd: 18, delay: 120, count: 3, spread: 48, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 2, shape: 'diamond', radius: 384 }),
    ], { radiusPx: 22, slidePx: -12, slideYPx: 16, slidePeriodTicks: WEAVE_PERIOD_TICKS }),
    part('boss_c7_bomber_trio_wing_r', 'hardpoint', 76, -22, 110_000, [
      atk('spiral', { cd: 18, delay: 129, count: 3, spread: 48, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 2, spiralDir: -1, shape: 'diamond', radius: 384 }),
    ], {
      radiusPx: 22,
      slidePx: 12,
      slideYPx: 16,
      slidePeriodTicks: WEAVE_PERIOD_TICKS,
      slidePhaseTicks: WEAVE_HALF_PERIOD_TICKS,
    }),
    // Twin sleek belly ball-turrets in the wing-root gloves: rapid aimed double needles.
    part('boss_c7_bomber_trio_turret_l', 'turret', -24, 34, 70_000, [
      atk('aimed', { cd: 96, delay: 90, count: 2, spread: 32, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ]),
    part('boss_c7_bomber_trio_turret_r', 'turret', 24, 34, 70_000, [
      atk('aimed', { cd: 96, delay: 138, count: 2, spread: 32, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ]),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [atk('curtain', { cd: 150, delay: 120, count: 5, spread: 256, speed: ENEMY_BULLET_SLOW_FX })],
      activePartIds: [...C7_WINGS, ...C7_TURRETS],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      // Phase 2: wider patrol; the bomb bay drops a heavy curtain under paired aimed core salvos.
      motion: { kind: 'patrol_sine', amplitudeFx: 10_240, periodTicks: 540, verticalAmpFx: 4_096 },
      coreAttacks: [
        atk('curtain', { cd: 120, delay: 60, count: 7, spread: 352, speed: ENEMY_BULLET_SLOW_FX, radius: 576 }),
        atk('aimed', { cd: 140, delay: 100, count: 3, spread: 80, speed: ENEMY_BULLET_MED_FX, radius: 640 }),
      ],
      activePartIds: [...C7_WINGS, ...C7_TURRETS],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});
