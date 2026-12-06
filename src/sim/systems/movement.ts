/**
 * Player movement: 8-way fixed-point steering (focus mode slows speed, with optional
 * Beam Mastery horizontal focus-steer comfort) or the afterburner dash velocity,
 * clamped to the playfield. Only `Alive` pilots move.
 */
import { MASTERY_FLAG } from '@content/types';
import { PLAYER_MAX_X_FX, PLAYER_MAX_Y_FX, PLAYER_MIN_X_FX, PLAYER_MIN_Y_FX } from '@sim/constants';
import { DIR8_X, DIR8_Y, clampInt, fxMul, scaleBps } from '@sim/math/fixed';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';

const DIR_MASK = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;
/** Mastery horizontal focus-steer perk: +8% focus-mode steering speed (0 DPS). */
const FOCUS_STEER_COMFORT_BPS = 10_800;

function activeMasteryFlags(p: PlayerState): number {
  return p.activeWeaponSlot === 0 ? p.loadout.primaryMasteryFlags : p.loadout.secondaryMasteryFlags;
}

export function stepPlayerMovement(world: WorldState, held: readonly [number, number]): void {
  for (const p of world.players) {
    p.prevX = p.x;
    p.prevY = p.y;
    if (!p.active || p.status !== 'Alive') continue;

    if (p.dashTicksRemaining > 0) {
      p.x += p.dashVx;
      p.y += p.dashVy;
    } else {
      const input = held[p.pilot];
      const dir = input & DIR_MASK;
      let speed: number;
      if ((input & INPUT_BIT.FOCUS) !== 0) {
        speed =
          (activeMasteryFlags(p) & MASTERY_FLAG.FOCUS_STEER_COMFORT) !== 0
            ? scaleBps(p.loadout.focusSpeedFx, FOCUS_STEER_COMFORT_BPS)
            : p.loadout.focusSpeedFx;
      } else {
        speed = p.loadout.moveSpeedFx;
      }
      p.x += fxMul(DIR8_X[dir] ?? 0, speed);
      p.y += fxMul(DIR8_Y[dir] ?? 0, speed);
    }

    p.x = clampInt(p.x, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
    p.y = clampInt(p.y, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX);
  }
}

/**
 * Ticks the dash counter down after the collision pass so the swept segment test
 * (`fxSegmentHitsCircle`) covers every dash tick including the final one.
 */
export function tickDashCounters(world: WorldState): void {
  for (const p of world.players) {
    if (p.active && p.status === 'Alive' && p.dashTicksRemaining > 0) p.dashTicksRemaining -= 1;
  }
}
