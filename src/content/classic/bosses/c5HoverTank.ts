// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_FAST_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------------ */
/* Stage 5 — Faceted Diamond-Prow Stealth Hover-Fortress                     */
/* (`$4E` twin-cannon dome core + `$4F`/`$50` wide-sliding curved wing-shields) */
/* ------------------------------------------------------------------------ */
//
// Hull 122×134 logical (244×268 2×). Wing-shield pods lock against the fuselage at ±34 px and glide out on
// telescoping slide rails to ±62 px (`slidePx` ∓28, raised cosine over `C5_SLIDE_PERIOD_TICKS`). They fire the
// `$BE86` 5-way aimed fan right at peak extension (first shot at half-period, then once per slide cycle), so the
// fan always erupts from the widest, most readable position. The central twin-barrel dome (`$BDBC`) streams
// twin parallel downward piercing needles; Phase 2 adds aimed triple bursts and a livelier hover patrol.

const C5_PODS: readonly BossPartId[] = ['boss_c5_hover_tank_pod_l', 'boss_c5_hover_tank_pod_r'];

/** Locked (closed) pod offset from hull centre, logical px. */
const C5_POD_LOCK_X = 34;
const C5_POD_Y = 4;
/** Extra lateral glide at peak extension (±34 -> ±62 logical px). */
const C5_POD_SLIDE_X = 28;
/** One full lock -> glide -> lock shield cycle. */
const C5_SLIDE_PERIOD_TICKS = 220;
/** Half-cycle = peak extension tick of the raised-cosine slide. */
const C5_SLIDE_PEAK_TICKS = 110;

/** `$BE86`: 5-way aimed fan (67.5° total = 192 / 1024 turn) fired at peak extension once per slide cycle. */
const C5_POD_FAN = atk('aimed', {
  cd: C5_SLIDE_PERIOD_TICKS,
  delay: C5_SLIDE_PEAK_TICKS,
  count: 5,
  spread: 192,
  radius: 640,
});

export const BOSS_C5_HOVER_TANK: BossDef = classicBoss({
  id: 'boss_c5_hover_tank',
  /** v0.9 c1: 6_000 t timeout (>= 40% headroom over the slowest `average` human-bot plane). */
  timeoutTicks: 6_000,
  layer: 'ground',
  maxHpSub: 640_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 480 },
  hoverYPx: 96,
  scoreReward: 18,
  hullHalfWPx: 42,
  hullHalfHPx: 44,
  parts: [
    part('boss_c5_hover_tank_core', 'core', 0, 2, 640_000, [], { radiusPx: 18 }),
    part('boss_c5_hover_tank_pod_l', 'turret', -C5_POD_LOCK_X, C5_POD_Y, 120_000, [C5_POD_FAN], {
      slidePx: -C5_POD_SLIDE_X,
      slidePeriodTicks: C5_SLIDE_PERIOD_TICKS,
      radiusPx: 14,
    }),
    part('boss_c5_hover_tank_pod_r', 'turret', C5_POD_LOCK_X, C5_POD_Y, 120_000, [C5_POD_FAN], {
      slidePx: C5_POD_SLIDE_X,
      slidePeriodTicks: C5_SLIDE_PERIOD_TICKS,
      radiusPx: 14,
    }),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$BDBC`: twin parallel downward piercing needle streams from the dome's stubby forward barrels.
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
        // Phase 2: aimed triple bursts from the cracked-open dome.
        atk('aimed', { cd: 160, delay: 100, count: 3, spread: 96, radius: 640 }),
      ],
      activePartIds: [...C5_PODS],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});
