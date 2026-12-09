// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import { ENEMY_BULLET_SLOW_FX } from '../../../sim/constants';
import type { BossDef, BossPartId } from '../../types';
import { atk, classicBoss, part, powerBlimp } from './shared';

/* ------------------------------------------------------------------ */
/* Stage 3 — Gargantuan Vertical Emerald Sea-Fortress Dreadnought      */
/* (`$4B` core + 4× `$4C` corner flak pods + `$41` stern deck hatch)   */
/* ------------------------------------------------------------------ */
//
// Ground truth `boss_s3.png`: a towering vertical battleship (~65% of the viewport) parked in the
// sea with 4 huge circular rotary flak rings at the corners of its deck, an armored stern gun hatch
// and the iconic winged cyan reactor core amidships. Hull is `148×208` logical (`296×416` 2×).
//
// Choreography:
//   - Majestic slow lateral dreadnought patrol.
//   - 4 corner rotary flak nests fire alternating diamond bursts: front (bow) pair first, then the
//     rear (stern) pair, so lanes open and close in a readable rhythm.
//   - Stern hatch (`armorGroup: 1`) lays slow downward broadside curtains; it never keeps the core
//     armored, so the core unlocks cleanly as soon as the 4 corner flak nests die.
//   - Core `$BC28`: Phase 1 single 5-way aimed fan per `$E0` cycle -> Phase 2 crossing double fans.

const C3_FLAK: readonly BossPartId[] = [
  'boss_c3_battleship_flak_fl',
  'boss_c3_battleship_flak_fr',
  'boss_c3_battleship_flak_rl',
  'boss_c3_battleship_flak_rr',
];

export const BOSS_C3_BATTLESHIP: BossDef = classicBoss({
  id: 'boss_c3_battleship',
  /** v0.9 b1: 8_100 t timeout (>= 40% headroom over the slowest `average` human-bot plane). */
  timeoutTicks: 8_100,
  layer: 'ground',
  maxHpSub: 420_000,
  extendOnDefeat: true,
  motion: { kind: 'patrol_sine', amplitudeFx: 8_192, periodTicks: 840 },
  hoverYPx: 112,
  scoreReward: 18,
  hullHalfWPx: 64,
  hullHalfHPx: 82,
  parts: [
    part('boss_c3_battleship_core', 'core', 0, 12, 420_000, [], { radiusPx: 16 }),
    // Front (bow) flak pair: alternating aimed diamond 3-bursts.
    part('boss_c3_battleship_flak_fl', 'turret', -50, 58, 52_000, [
      atk('aimed', { cd: 176, delay: 100, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ], { radiusPx: 13 }),
    part('boss_c3_battleship_flak_fr', 'turret', 50, 58, 52_000, [
      atk('aimed', { cd: 176, delay: 122, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ], { radiusPx: 13 }),
    // Rear (stern) flak pair: fires half a cycle later.
    part('boss_c3_battleship_flak_rl', 'turret', -50, -58, 52_000, [
      atk('aimed', { cd: 176, delay: 188, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ], { radiusPx: 13 }),
    part('boss_c3_battleship_flak_rr', 'turret', 50, -58, 52_000, [
      atk('aimed', { cd: 176, delay: 210, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ], { radiusPx: 13 }),
    // Armored stern deck gun hatch: slow 6-orb downward broadside curtain (own armorGroup).
    part('boss_c3_battleship_hatch', 'hardpoint', 0, -56, 80_000, [
      atk('curtain', { cd: 208, delay: 160, count: 6, spread: 320, speed: ENEMY_BULLET_SLOW_FX, radius: 576 }),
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
      motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 720 },
      // `$BC28` (Phase 2): two crossing 5-way aimed fans per cycle (narrow fast + wide slow lanes).
      coreAttacks: [
        atk('aimed', { cd: 224, delay: 60, count: 5, spread: 160, radius: 640 }),
        atk('aimed', { cd: 224, delay: 100, count: 5, spread: 288, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
      ],
      activePartIds: [...C3_FLAK, 'boss_c3_battleship_hatch'],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});
