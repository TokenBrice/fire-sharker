/**
 * Player movement: 8-way fixed-point steering at the resolved chassis speed, exact 50%
 * Precision Dodge on FOCUS (`focusSpeedFx = moveSpeedFx >> 1`), Cryo chill 70% slow
 * (halved by All-Weather Stabilizers), capped S5 boss crosswind (never <50% upwind speed,
 * halved by Stabilizers, Alive pilots only), victory autopilot lock, or afterburner dash
 * velocity, clamped to the playfield. Only `Alive` pilots move.
 */
import {
  CHILL_SPEED_BPS,
  CHILL_MAX_TICKS,
  MAX_WIND_FORCE_FX,
  PLAYER_MAX_X_FX,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_X_FX,
  PLAYER_MIN_Y_FX,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  VICTORY_AUTOPILOT_LOCK_TICKS,
} from '@sim/constants';
import { DIR8_X, DIR8_Y, absInt, clampInt, divTrunc, fxMul, scaleBps } from '@sim/math/fixed';
import { effectiveFocusSpeedFx, effectiveMoveSpeedFx, hasSystemFlag } from '@sim/state/pilotStats';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';

const DIR_MASK = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;

/** Chill tick ceiling for `p` (`90` base, `45` with All-Weather Stabilizers' `CRYO_RESIST`). */
export function pilotChillMaxTicks(p: PlayerState): number {
  return hasSystemFlag(p, SYS_FLAG.CRYO_RESIST) ? scaleBps(CHILL_MAX_TICKS, SYSTEM_MODULE_PARAMS.cryoChillScaleBps) : CHILL_MAX_TICKS;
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
      const speed = (input & INPUT_BIT.FOCUS) !== 0 ? effectiveFocusSpeedFx(p) : effectiveMoveSpeedFx(p);
      const chilled = p.chillTicks > 0 ? scaleBps(speed, CHILL_SPEED_BPS) : speed;
      moveDx = fxMul(DIR8_X[dir] ?? 0, chilled);
      p.x += moveDx;
      p.y += fxMul(DIR8_Y[dir] ?? 0, chilled);
    }

    // S5 Frost Crosswind: strictly Alive pilots, capped to +/-MAX_WIND_FORCE_FX (halved by
    // Stabilizers), never reducing a moving pilot's upwind speed below 50% of current speed.
    if (cappedWind !== 0) {
      let appliedWind = hasSystemFlag(p, SYS_FLAG.CRYO_RESIST)
        ? scaleBps(cappedWind, SYSTEM_MODULE_PARAMS.cryoWindScaleBps)
        : cappedWind;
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
