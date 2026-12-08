/**
 * Player movement: 8-way fixed-point steering (focus mode slows speed, with optional
 * Beam Mastery horizontal focus-steer comfort), v0.4 Cryo chill 70% slow, capped S5
 * boss crosswind (never <50% upwind speed, Alive pilots only), victory autopilot lock,
 * or afterburner dash velocity, clamped to the playfield. Only `Alive` pilots move.
 */
import { MASTERY_FLAG } from '@content/types';
import {
  CHILL_SPEED_BPS,
  MAX_WIND_FORCE_FX,
  PLAYER_MAX_X_FX,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_X_FX,
  PLAYER_MIN_Y_FX,
  VICTORY_AUTOPILOT_LOCK_TICKS,
} from '@sim/constants';
import { DIR8_X, DIR8_Y, absInt, clampInt, divTrunc, fxMul, scaleBps } from '@sim/math/fixed';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';

const DIR_MASK = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;
/** Mastery horizontal focus-steer perk: +8% focus-mode steering speed (0 DPS). */
const FOCUS_STEER_COMFORT_BPS = 10_800;

function activeMasteryFlags(p: PlayerState): number {
  return p.activeWeaponSlot === 0 ? p.loadout.primaryMasteryFlags : p.loadout.secondaryMasteryFlags;
}

export function stepPlayerMovement(world: WorldState, held: readonly [number, number]): void {
  const inTakeoff = world.timeline.takeoffTicksRemaining > 0;
  const inBossVictoryGrace =
    world.timeline.sectorClearInvuln &&
    !world.boss.timedOut &&
    (world.boss.defeated || world.boss.bossId === null);
  const victorySteeringLocked =
    inBossVictoryGrace && world.timeline.sectorClearGraceTicks <= VICTORY_AUTOPILOT_LOCK_TICKS;
  const rawWind =
    world.boss.active &&
    !world.boss.defeated &&
    !world.boss.timedOut &&
    world.boss.windActiveTicks > 0
      ? world.boss.windForceFx
      : 0;
  const cappedWind = clampInt(rawWind, -MAX_WIND_FORCE_FX, MAX_WIND_FORCE_FX);

  for (const p of world.players) {
    p.prevX = p.x;
    p.prevY = p.y;
    if (!p.active || p.status !== 'Alive') continue;
    if (inTakeoff || victorySteeringLocked) continue;

    let moveDx = 0;
    if (p.dashTicksRemaining > 0) {
      moveDx = p.dashVx;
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
      if (p.chillTicks > 0) {
        speed = scaleBps(speed, CHILL_SPEED_BPS);
      }
      moveDx = fxMul(DIR8_X[dir] ?? 0, speed);
      p.x += moveDx;
      p.y += fxMul(DIR8_Y[dir] ?? 0, speed);
    }

    // S5 Frost Crosswind: strictly Alive pilots, capped to +/-MAX_WIND_FORCE_FX,
    // never reducing a moving pilot's upwind speed below 50% of current speed.
    if (cappedWind !== 0) {
      let appliedWind = cappedWind;
      if ((moveDx > 0 && appliedWind < 0) || (moveDx < 0 && appliedWind > 0)) {
        const maxOpposing = divTrunc(absInt(moveDx), 2);
        appliedWind = clampInt(appliedWind, -maxOpposing, maxOpposing);
      }
      p.x += appliedWind;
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
