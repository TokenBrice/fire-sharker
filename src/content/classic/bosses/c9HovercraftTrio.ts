// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_FAST_FX, ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 9 — Glacier Ice-Hovercraft Squadron (`$58` ×3, `$B778`)      */
/*   THREE separate oval ice-hovercraft (`boss_s9.png`): the command  */
/*   craft carries the core + twin `$B856` deck guns, two independent */
/*   escort hovercraft glide on opposing 2D hover arcs at (±72, +14). */
/* ------------------------------------------------------------------ */

const C9_ESCORTS: readonly BossPartId[] = ['boss_c9_hovercraft_trio_escort_l', 'boss_c9_hovercraft_trio_escort_r'];
const C9_GUNS: readonly BossPartId[] = ['boss_c9_hovercraft_trio_gun_l', 'boss_c9_hovercraft_trio_gun_r'];

export const BOSS_C9_HOVERCRAFT_TRIO: BossDef = classicBoss({
  id: 'boss_c9_hovercraft_trio',
  /** v0.9 b1: 6_000 t timeout (>= 40% headroom over the slowest `average` human-bot plane). */
  timeoutTicks: 6_000,
  layer: 'ground',
  maxHpSub: 1_560_000,
  extendOnDefeat: false,
  motion: { kind: 'twin_orbit', amplitudeFx: 6_144, periodTicks: 600, separationFx: 0 },
  hoverYPx: 100,
  scoreReward: 22,
  // Contact box hugs the free-standing command oval only (escorts are separate hovercraft).
  hullHalfWPx: 42,
  hullHalfHPx: 52,
  parts: [
    part('boss_c9_hovercraft_trio_core', 'core', 0, 6, 1_560_000, [], { radiusPx: 16 }),
    // `$B778` flanking escort hovercraft: wide 5-way V-sweep fans while carving opposing glacial
    // hover loops (raised-cosine X/Y slide, half-period phase offset → mirrored see-saw glide).
    part('boss_c9_hovercraft_trio_escort_l', 'hardpoint', -72, 14, 168_000, [
      atk('curtain', { cd: 150, delay: 110, count: 5, spread: 224, radius: 576 }),
    ], { armorGroup: 0, radiusPx: 22, slidePx: -18, slideYPx: 18, slidePeriodTicks: 240 }),
    part('boss_c9_hovercraft_trio_escort_r', 'hardpoint', 72, 14, 168_000, [
      atk('curtain', { cd: 150, delay: 185, count: 5, spread: 224, radius: 576 }),
    ], { armorGroup: 0, radiusPx: 22, slidePx: 18, slideYPx: 18, slidePeriodTicks: 240, slidePhaseTicks: 120 }),
    // `$B856`: upper deck guns facing the player fire rapid twin aimed needles.
    part('boss_c9_hovercraft_trio_gun_l', 'turret', -22, -30, 92_000, [
      atk('aimed', { cd: 100, delay: 90, count: 2, spread: 32, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ]),
    part('boss_c9_hovercraft_trio_gun_r', 'turret', 22, -30, 92_000, [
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
      // Phase 2: the squadron breaks into an aggressive patrol sweep (amplitude kept so the ±90 px
      // escort arcs stay on the glacier) and the core adds a sweeping 7-way diamond V-fan.
      motion: { kind: 'patrol_sine', amplitudeFx: 8_192, periodTicks: 360, verticalAmpFx: 4_096 },
      coreAttacks: [
        atk('aimed', { cd: 120, delay: 60, count: 3, spread: 96, radius: 640 }),
        atk('curtain', { cd: 140, delay: 110, count: 7, spread: 352, speed: ENEMY_BULLET_SLOW_FX, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C9_ESCORTS, ...C9_GUNS],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});
