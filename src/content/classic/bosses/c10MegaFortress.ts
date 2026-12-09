// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_FAST_FX, ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 10 Final Boss — Towering Citadel Mega-Fortress               */
/* (`$65` body + `$57` quad-rotor + `$56` core, `$C170` / `$C250`)     */
/* ------------------------------------------------------------------ */

const C10_QUAD: BossPartId = 'boss_c10_mega_fortress_quad';
const C10_BASTIONS: readonly BossPartId[] = [
  'boss_c10_mega_fortress_fl',
  'boss_c10_mega_fortress_fr',
  'boss_c10_mega_fortress_rl',
  'boss_c10_mega_fortress_rr',
];

/** Corner citadel bastion: heavy 3-way crossfire fan (`$C170` ±21 px emplacements). */
function c10Bastion(id: BossPartId, x: number, y: number, delay: number): BossPartDef {
  return part(id, 'hardpoint', x, y, 60_000, [
    atk('aimed', { cd: 170, delay, count: 3, spread: 128, radius: 640 }),
  ], { radiusPx: 12, armorBps: 500 });
}

export const BOSS_C10_MEGA_FORTRESS: BossDef = classicBoss({
  id: 'boss_c10_mega_fortress',
  /**
   * v0.9 g1: 7_200 t timeout (was 10_800 in c1, sized for Lancer's ~110 s quad trap). With the quad moved and HP 26_700 the
   * slowest `average` plane is Cyan Shrike, mean 79.9 s / worst of 24 seeds 89.2 s → 120 s = 1.50× the slowest mean.
   */
  timeoutTicks: 7_200,
  layer: 'ground',
  maxHpSub: 1_150_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 8_192, periodTicks: 720 },
  hoverYPx: 114,
  scoreReward: 30,
  hullHalfWPx: 72,
  hullHalfHPx: 84,
  parts: [
    part('boss_c10_mega_fortress_core', 'core', 0, 36, 1_150_000, [], { radiusPx: 17 }),
    // `$C250` quad-rotor turret (its rotating spiral / scissor sweep runs on the per-phase core channel below).
    // It uses its own armorGroup and never keeps the core armoured. v0.9 g1: moved x 0 → +30 px, off the reactor
    // core's column — at (0, -36) a narrow beam aimed at it stopped on the armoured core at (0, +36) (f1 §8).
    part(C10_QUAD, 'turret', 30, -36, 140_000, [
      atk('aimed', { cd: 140, delay: 160, count: 4, spread: 96, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ], { radiusPx: 14, armorGroup: 1 }),
    // Lower-corner rotary flak turbine bays (`±58, +62`) and upper-flank crimson bastions (`±58, -54`).
    c10Bastion('boss_c10_mega_fortress_fl', -58, 62, 100),
    c10Bastion('boss_c10_mega_fortress_fr', 58, 62, 185),
    c10Bastion('boss_c10_mega_fortress_rl', -58, -54, 270),
    c10Bastion('boss_c10_mega_fortress_rr', 58, -54, 355),
  ],
  phases: [
    {
      // Phase 1 (100–65 %): bastion crossfire + quad-rotor 4-arm rotating spiral.
      hpThresholdBps: 10_000,
      coreAttacks: [
        atk('spiral', { cd: 14, delay: 120, count: 4, spread: 256, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 3, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [C10_QUAD, ...C10_BASTIONS],
      spawnEvents: [],
    },
    {
      // Phase 2 (65–30 %): 16-bullet scissor sweep (ring + counter-rotating spiral) + aimed reactor pressure.
      hpThresholdBps: 6_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 600 },
      coreAttacks: [
        atk('radial', { cd: 150, delay: 90, count: 16, spread: 1_024, speed: ENEMY_BULLET_SLOW_FX }),
        atk('spiral', { cd: 18, delay: 60, count: 2, spread: 512, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 4, spiralDir: -1, shape: 'diamond', radius: 448 }),
        atk('aimed', { cd: 130, delay: 120, count: 4, spread: 96, radius: 640 }),
      ],
      activePartIds: [C10_QUAD, ...C10_BASTIONS],
      spawnEvents: [powerBlimp(60, 2_200)],
    },
    {
      // Phase 3 (< 30 %): reactor overdrive — offset dual-axis rings + aimed streams, gaps kept dodgeable.
      hpThresholdBps: 3_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 16_384, periodTicks: 480, verticalAmpFx: 3_072 },
      coreAttacks: [
        atk('radial', { cd: 110, delay: 60, count: 12, spread: 1_024, speed: ENEMY_BULLET_SLOW_FX }),
        atk('spiral', { cd: 110, delay: 115, count: 12, spread: 85, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 1, shape: 'diamond', radius: 448 }),
        atk('aimed', { cd: 90, delay: 90, count: 3, spread: 48, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
      ],
      activePartIds: [C10_QUAD, ...C10_BASTIONS],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});
