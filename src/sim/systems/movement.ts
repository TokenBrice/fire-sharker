/**
 * Player movement: 8-way fixed-point steering at the resolved chassis speed, exact 50%
 * Precision Dodge on FOCUS (`focusSpeedFx = moveSpeedFx >> 1`; Strafe Rails instead locks the
 * altitude and strafes at full speed), Cryo chill 70% slow, capped S5 boss crosswind (never <50%
 * upwind speed, Alive pilots only), victory autopilot lock, or afterburner dash velocity, clamped
 * to the playfield. Only `Alive` pilots move.
 */
import {
  CHILL_SPEED_BPS,
  MAX_WIND_FORCE_FX,
  PLAYER_MAX_X_FX,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_X_FX,
  PLAYER_MIN_Y_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SYS_FLAG,
  VICTORY_AUTOPILOT_LOCK_TICKS,
} from '@sim/constants';
import { DIR8_X, DIR8_Y, absInt, clampInt, divTrunc, fxMul, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { effectiveFocusSpeedFx, effectiveMoveSpeedFx, hasSystemFlag } from '@sim/state/pilotStats';
import type { WeaponId } from '@content/types';
import type { WeaponPlaneDef } from '@content/weaponPlanes';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';

const DIR_MASK = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;
const STRAFE_MASK = INPUT_BIT.LEFT | INPUT_BIT.RIGHT;

/**
 * FOCUS held this tick by an `Alive` pilot (the latched input mask `stepInputAndTimers` stored this tick;
 * never during the takeoff roll). Single read point for the Focus Modules (Strafe Rails, Knife-Edge, Tractor Focus).
 */
export function isPilotFocused(world: WorldState, p: PlayerState): boolean {
  return (
    p.active &&
    p.status === 'Alive' &&
    world.timeline.takeoffTicksRemaining === 0 &&
    (p.prevInputMask & INPUT_BIT.FOCUS) !== 0
  );
}

/** v0.8 R1: the drawn hull may overhang a playfield edge by at most this much (2 px). */
export const PLAYER_HULL_EDGE_OVERHANG_FX = 512;

/** Per-plane screen clamp written by `resolvePlayerBounds` (reused scratch; read it right after the call). */
export const PLAYER_BOUNDS = { minXFx: PLAYER_MIN_X_FX, maxXFx: PLAYER_MAX_X_FX, minYFx: PLAYER_MIN_Y_FX, maxYFx: PLAYER_MAX_Y_FX };

/**
 * v0.8 R1: screen clamp for a plane's drawn hull (`WeaponPlaneDef.hullHalfWFx/hullNoseFx/hullTailFx`): the hull
 * overhangs a field edge by at most `PLAYER_HULL_EDGE_OVERHANG_FX`, never looser than the v0.7 clamp.
 */
export function resolvePlayerBounds(plane: Readonly<WeaponPlaneDef> | undefined): void {
  const b = PLAYER_BOUNDS;
  b.minXFx = PLAYER_MIN_X_FX;
  b.maxXFx = PLAYER_MAX_X_FX;
  b.minYFx = PLAYER_MIN_Y_FX;
  b.maxYFx = PLAYER_MAX_Y_FX;
  if (plane === undefined) return;
  if (plane.hullHalfWFx !== undefined) {
    b.minXFx = maxInt(PLAYER_MIN_X_FX, plane.hullHalfWFx - PLAYER_HULL_EDGE_OVERHANG_FX);
    b.maxXFx = minInt(PLAYER_MAX_X_FX, PLAYFIELD_W_FX - plane.hullHalfWFx + PLAYER_HULL_EDGE_OVERHANG_FX);
  }
  if (plane.hullNoseFx !== undefined) b.minYFx = maxInt(PLAYER_MIN_Y_FX, plane.hullNoseFx - PLAYER_HULL_EDGE_OVERHANG_FX);
  if (plane.hullTailFx !== undefined) {
    b.maxYFx = minInt(PLAYER_MAX_Y_FX, PLAYFIELD_H_FX - plane.hullTailFx + PLAYER_HULL_EDGE_OVERHANG_FX);
  }
}

/**
 * `planes` (the registry's `weaponPlanes`) sizes each pilot's screen clamp to its drawn hull (v0.8 R1); without
 * it every pilot keeps the v0.7 clamp.
 */
export function stepPlayerMovement(
  world: WorldState,
  held: readonly [number, number],
  planes?: Readonly<Record<WeaponId, WeaponPlaneDef>>,
): void {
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
      const focused = (input & INPUT_BIT.FOCUS) !== 0;
      // Strafe Rails: focused flight ignores vertical input and strafes at the unfocused speed.
      const rails = focused && hasSystemFlag(p, SYS_FLAG.STRAFE_RAILS);
      const dir = input & (rails ? STRAFE_MASK : DIR_MASK);
      const speed = focused && !rails ? effectiveFocusSpeedFx(p) : effectiveMoveSpeedFx(p);
      const chilled = p.chillTicks > 0 ? scaleBps(speed, CHILL_SPEED_BPS) : speed;
      moveDx = fxMul(DIR8_X[dir] ?? 0, chilled);
      p.x += moveDx;
      p.y += fxMul(DIR8_Y[dir] ?? 0, chilled);
    }

    // S5 Frost Crosswind: strictly Alive pilots, capped to +/-MAX_WIND_FORCE_FX, never reducing a
    // moving pilot's upwind speed below 50% of current speed.
    if (cappedWind !== 0) {
      let appliedWind = cappedWind;
      if ((moveDx > 0 && appliedWind < 0) || (moveDx < 0 && appliedWind > 0)) {
        const maxOpposing = divTrunc(absInt(moveDx), 2);
        appliedWind = clampInt(appliedWind, -maxOpposing, maxOpposing);
      }
      p.x += appliedWind;
    }

    resolvePlayerBounds(planes?.[p.weaponId]);
    p.x = clampInt(p.x, PLAYER_BOUNDS.minXFx, PLAYER_BOUNDS.maxXFx);
    p.y = clampInt(p.y, PLAYER_BOUNDS.minYFx, PLAYER_BOUNDS.maxYFx);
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
