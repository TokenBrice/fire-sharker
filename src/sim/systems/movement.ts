/**
 * Player movement: 8-way fixed-point steering with Breakaway speed applied before physical
 * Focus (50% Precision Dodge, 87.5% vertical Dive Planes or full-speed lateral Strafe Rails),
 * Cryo chill 70% slow, capped S5 boss crosswind (never <50%
 * upwind speed, Alive pilots only) or the Core V2 stage crosswind, vortex-field pulls, the
 * Sky-Reef Trophy wind-riding speed, victory autopilot lock, or afterburner dash velocity, clamped
 * to the playfield. Only `Alive` pilots move.
 */
import {
  CHILL_SPEED_BPS,
  INPUT_BIT,
  MAX_WIND_FORCE_FX,
  PLAYER_MAX_X_FX,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_X_FX,
  PLAYER_MIN_Y_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  TICK_NEVER,
  VICTORY_AUTOPILOT_LOCK_TICKS,
} from '@sim/constants';
import { DIR8_X, DIR8_Y, absInt, clampInt, divTrunc, fxAimVelocity, fxHypot, fxMul, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { MAX_MOVE_SPEED_FX, effectiveMoveSpeedFx, hasSystemFlag, trophyBoonMagnitude } from '@sim/state/pilotStats';
import type { TrophyBoonDef, TrophyBoonId } from '@content/trophyBoons';
import type { WeaponId } from '@content/types';
import type { WeaponPlaneDef } from '@content/weaponPlanes';
import type { PlayerState, WorldState } from '@sim/state/world';

const DIR_MASK = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;
const STRAFE_MASK = INPUT_BIT.LEFT | INPUT_BIT.RIGHT;

/**
 * Tick on which Step 2 last ran under the takeoff lock. Step 3 counts the lock down, so on its final tick
 * `takeoffTicksRemaining` already reads 0 while input was still masked. Transient: rewritten before any read.
 */
const takeoffLockedTick = new WeakMap<WorldState, number>();

/** Drops the takeoff-lock note of `world`: after an in-place restore its tick belongs to the overwritten timeline. */
export function resetMovementTransientState(world: WorldState): void {
  takeoffLockedTick.delete(world);
}

/**
 * FOCUS held this tick by an `Alive` pilot (the latched input mask `stepInputAndTimers` stored this tick;
 * never on a tick that began inside the takeoff roll). Single read point for the Focus Modules (Strafe Rails,
 * Knife-Edge, Tractor Focus).
 */
export function isPilotFocused(world: WorldState, p: PlayerState): boolean {
  return (
    p.active &&
    p.status === 'Alive' &&
    world.timeline.takeoffTicksRemaining === 0 &&
    takeoffLockedTick.get(world) !== world.tick &&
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
 * it every pilot keeps the v0.7 clamp. `trophyBoons` (the registry's table) enables the Sky-Reef Trophy.
 */
export function stepPlayerMovement(
  world: WorldState,
  held: readonly [number, number],
  planes?: Readonly<Record<WeaponId, WeaponPlaneDef>>,
  trophyBoons?: Readonly<Record<TrophyBoonId, TrophyBoonDef>>,
): void {
  const inTakeoff = world.timeline.takeoffTicksRemaining > 0;
  if (inTakeoff) takeoffLockedTick.set(world, world.tick);
  else takeoffLockedTick.delete(world);
  const inBossVictoryGrace =
    world.timeline.sectorClearInvuln &&
    !world.boss.timedOut &&
    (world.boss.defeated || world.boss.bossId === null);
  const victorySteeringLocked =
    inBossVictoryGrace && world.timeline.sectorClearGraceTicks <= VICTORY_AUTOPILOT_LOCK_TICKS;
  // A live boss crosswind outranks the stage crosswind (`WorldState.stageWindForceFx`, Core V2 primitive 6).
  const bossWind =
    world.boss.active &&
    !world.boss.defeated &&
    !world.boss.timedOut &&
    world.boss.windActiveTicks > 0
      ? world.boss.windForceFx
      : world.stageWindForceFx;
  const cappedWind = clampInt(bossWind, -MAX_WIND_FORCE_FX, MAX_WIND_FORCE_FX);
  const skyReef = trophyBoons?.trophy_sky_reef;
  const hazards = world.pools.hazards;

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
      let baseMove = effectiveMoveSpeedFx(p);
      if (
        hasSystemFlag(p, SYS_FLAG.BREAKAWAY_MOUNTS) &&
        p.lastShatterTick !== TICK_NEVER &&
        world.tick >= p.lastShatterTick &&
        world.tick - p.lastShatterTick < SYSTEM_MODULE_PARAMS.breakawayDurationTicks
      ) {
        const empty = maxInt(0, p.combatStats.maxShieldCharges - p.shieldCharges);
        baseMove = minInt(MAX_MOVE_SPEED_FX, baseMove + empty * SYSTEM_MODULE_PARAMS.breakawaySpeedPerEmptyFx) & ~1;
      }

      // Cancel opposing inputs before deciding whether Dive Planes overrides Strafe Rails.
      const rawDir = input & DIR_MASK;
      const netHoriz = ((rawDir & INPUT_BIT.LEFT) !== 0) !== ((rawDir & INPUT_BIT.RIGHT) !== 0);
      const netVert = ((rawDir & INPUT_BIT.UP) !== 0) !== ((rawDir & INPUT_BIT.DOWN) !== 0);
      const pureVert = netVert && !netHoriz;
      const rails = focused && hasSystemFlag(p, SYS_FLAG.STRAFE_RAILS);
      const divePlanes = focused && hasSystemFlag(p, SYS_FLAG.DIVE_PLANES);
      let dir = rawDir;
      let speed: number;
      if (rails && (!pureVert || !divePlanes)) {
        dir &= STRAFE_MASK;
        speed = baseMove;
      } else if (divePlanes && pureVert) {
        speed = minInt(MAX_MOVE_SPEED_FX, scaleBps(baseMove, SYSTEM_MODULE_PARAMS.divePlanesSpeedBps));
      } else {
        speed = focused ? (baseMove >> 1) : baseMove;
      }
      // Sky-Reef Trophy: the pilot rides any live crosswind (boss or stage) at a higher chassis speed, never past
      // the chassis ceiling (`MAX_MOVE_SPEED_FX`).
      if (cappedWind !== 0 && skyReef !== undefined) {
        speed = minInt(MAX_MOVE_SPEED_FX, scaleBps(speed, trophyBoonMagnitude(p, skyReef.bit, skyReef) || 10_000));
      }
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

    // Vortex fields (Core V2 primitive 6): a radial pull of at most 70 fx/t toward each live field's centre.
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (h === undefined || !h.active || h.kind !== 'vortex_field' || h.telegraphTicks > 0 || h.forceFx === 0) continue;
      const dx = h.x - p.x;
      const dy = h.y - p.y;
      const dist = fxHypot(dx, dy);
      if (dist > h.radiusFx) continue;
      const pull = fxAimVelocity(dx, dy, minInt(h.forceFx, dist));
      p.x += pull.vx;
      p.y += pull.vy;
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
