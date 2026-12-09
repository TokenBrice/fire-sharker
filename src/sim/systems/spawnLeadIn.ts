// Fire Sharker v0.8 R1 — spawn lead-in (re-freeze R1, plan §8 "spawn clearance").
//
// v0.8 art draws enemies at 32–140 px, so a unit authored to spawn with its centre on the playfield edge would pop
// in with half its sprite already visible. Instead of moving the authored spawn (which would shift every later
// attack, path leg and terrain alignment), the timeline dispatches the spawn `L` ticks early at
// `authored − L·d`, where `d` is the unit's own first-step displacement and `L` is the fewest ticks that put its
// whole visible box (sprite plus cast shadow, `EnemyDef.visHalfWFx/visHalfHFx`) off-screen. During those ticks the
// unit only slides by `d`; age, path, shutter, attacks and culling wait. It reaches the authored point on the
// authored tick in exactly the state a fresh spawn would have, so everything after that tick is unchanged.
//
// Kept apart from `enemies.ts`/`timeline.ts` (which import each other's helpers one way) so both can use it
// without a value-import cycle.
import { PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { absInt, divTrunc, fxMul, maxInt, minInt } from '@sim/math/fixed';
import type { EnemySlot } from '../state/pools';

/** `ace_loop` entry: the slowest vertical cruise (1 px/tick). */
export const ACE_LOOP_MIN_SPEED_FX = 256;
/** `ace_ambush` dash: 1.5× the base speed (Q24.8). */
export const ACE_AMBUSH_DASH_MULT_FX = 384;
/** `ace_ambush` slowest base speed (1.5 px/tick). */
export const ACE_AMBUSH_EXIT_MIN_FX = 384;

/** Longest lead-in (4 s at 60 Hz): a very slow unit keeps a small pop-in rather than idling off-screen longer. */
export const SPAWN_LEAD_IN_MAX_TICKS = 240;

/** First-step displacement written by `pathEntryStep` (reused scratch; read it right after the call). */
export const ENTRY_STEP = { dxFx: 0, dyFx: 0 };

/**
 * The per-tick displacement `e`'s path applies on its first step after spawning (velocity already initialised),
 * mirroring `stepEnemyPath` in `enemies.ts`: scroll-locked ground paths ride the terrain scroll.
 */
export function pathEntryStep(e: Readonly<EnemySlot>, scrollSpeedFx: number): void {
  let dx = e.vx;
  let dy = e.vy;
  switch (e.path as string) {
    case 'scroll_ground':
      dy = scrollSpeedFx;
      break;
    case 'rail':
      dx = 0;
      dy = scrollSpeedFx + e.vy;
      break;
    case 'sea_drift':
      dx = 0;
      dy = scrollSpeedFx + divTrunc(e.vy, 2);
      break;
    case 'sine':
    case 'hover_then_leave':
    case 'dive':
      dx = 0;
      break;
    case 'strafe_h':
      dx = 0;
      dy = maxInt(1, absInt(e.vy));
      break;
    case 'ace_loop':
      dx = 0;
      dy = maxInt(ACE_LOOP_MIN_SPEED_FX, absInt(e.vy));
      break;
    case 'ace_ambush':
      dy = fxMul(maxInt(ACE_AMBUSH_EXIT_MIN_FX, absInt(e.vy)), ACE_AMBUSH_DASH_MULT_FX);
      break;
    default:
      break;
  }
  ENTRY_STEP.dxFx = dx;
  ENTRY_STEP.dyFx = dy;
}

/** Smallest `n >= 0` with `n * step >= need` (`step > 0`). */
function ceilTicks(need: number, step: number): number {
  return need <= 0 ? 0 : divTrunc(need + step - 1, step);
}

/**
 * Lead-in ticks for a unit authored at (`x`, `y`) entering by (`dx`, `dy`) per tick with visible half-extents
 * (`halfW`, `halfH`): the fewest backward steps that clear its whole box past one playfield edge by 1 Fx, from an
 * edge its centre already sits on or beyond. 0 when it spawns inside the field, already clear, or not moving in.
 */
export function spawnLeadInTicks(x: number, y: number, dx: number, dy: number, halfW: number, halfH: number): number {
  let best = -1;
  const take = (n: number): void => {
    best = best < 0 ? n : minInt(best, n);
  };
  if (y <= 0 && dy > 0) take(ceilTicks(y + halfH + 1, dy));
  if (y >= PLAYFIELD_H_FX && dy < 0) take(ceilTicks(PLAYFIELD_H_FX + halfH + 1 - y, -dy));
  if (x <= 0 && dx > 0) take(ceilTicks(x + halfW + 1, dx));
  if (x >= PLAYFIELD_W_FX && dx < 0) take(ceilTicks(PLAYFIELD_W_FX + halfW + 1 - x, -dx));
  return best <= 0 ? 0 : minInt(best, SPAWN_LEAD_IN_MAX_TICKS);
}
