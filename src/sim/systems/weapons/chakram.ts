/**
 * Fire Sharker Roster v2 — `wpn_chakram` (KX-6 Cobalt Glaive — Kinetic Chakram) base & Overhaul behaviors
 * (docs/plans/roster-v2-pods-chakram.md §1–§2).
 *
 * Base weapon: piercing one-pass boomerang discs (`returnPhase: 0 outbound → 1 apex hover → 2 committed return`)
 * with `45%` outbound + `55%` return damage split (`100%` of `emitter.damageSub` on an out-and-back slice) and
 * ZERO enemy-homing. At apex end the disc locks onto a wall-safe Draven rebound point `(reboundX, plane.y)`
 * offset `±24 px` (`CHAKRAM_DRAVEN_OFFSET_FX`) leading the pilot's strafe direction (holding the remembered
 * strafe direction in `plane.podAimAng[0]` through brief `<= 18t` pauses / vertical dodges, or alternating
 * sides every `60t` when parked stationary) and flies back at `8.5 px/t` along a 100% ballistic line (`0 Ang/t`
 * base homing, zero U-turns — standing still drops every core blade).
 *
 * `kinetic_catch` (Kinetic Tempo): catching a returning core blade (`shotClass <= 1` or Grand Glaive) within
 * `18 px` stacks Kinetic Tempo (`0..5`, max +1 stack per `10t`, held `120t` / `2.0 s` before decaying `-1` every
 * `24t`). Each stack grants `+5%` damage, `+2%` fire rate and `+4%` outbound throw speed (up to `+25%` dmg,
 * `+10%` cadence, `+20%` speed = `1.375×` DPS at 5/5 Tempo — #1 over the full-screen roster; cold 0/5 sits at
 * `180..1,056 HP/s`, behind every other plane). Flank discs (`shotClass >= 2`) still deactivate cleanly within
 * `18 px`, pay `+1%` Capacitor & `+250` Score on hit-discs (`12t` cooldown), parry ordnance and trigger Wingmate
 * Relay, but never grant/refresh or penalize Kinetic Tempo. Dropping a returning core blade offscreen deducts
 * `-1` Tempo stack (`18t` base post-catch grace, `10t` rate limit; `30t` grace with `SLINGSHOT II Catch Chain`).
 *
 * Overhaul families (grammar order `0 FOCUS` / `1 FLIGHT` / `2 ROLE`):
 *   SAWLANCE  (0 FOCUS)  I Return Lance (focused: 50% fan cone, +15% return speed)
 *                       → II Apex Saw (focused: 21t apex hover sawing non-bosses every 5t + 40% stage armor shred)
 *                       → III Glaive Guillotine (every 3rd focused throw fuses cores into a 12 px Grand Glaive
 *                         with 310 px reach, heavy 85% return bite and full SAWLANCE boss peak)
 *   SLINGSHOT (1 FLIGHT) I Curve Pull (unfocused strafe bends flank throws + +4 Ang/t upper-half return curve,
 *                         still committed below `plane.y - 52 px` with zero U-turns)
 *                       → II Catch Chain (extends Tempo hold to `180t` / `3.0 s`, adds a `30t` drop buffer,
 *                         and adds up to `+12%` extra fire rate & `+30%` total speed across 1..5 Tempo stacks)
 *                       → III Ricochet Slingshot (2 side-wall bounces for +35% stage damage, +20% return speed,
 *                         and full SLINGSHOT boss peak when banked or at full Tempo)
 *   AEGIS     (2 ROLE)   I Blade Parry (returning discs cut and reflect destructible ordnance at launchers)
 *                       → II Slipstream Wake (apex turns plant N2 vortices that cut ordnance on pulse, deal
 *                         non-boss pulse damage and project 50% bullet slow fields)
 *                       → III Wingmate Relay (co-op returning-disc relay catch + 4 N3 guard blades: 2 on Alive
 *                         partner within 128 px + 2 on self in co-op, or 4 solo)
 *
 * `overhaulRegs` layout (`CHAKRAM_REG`, 8 slots, reset on sector start & death):
 *   0 = `CATCH_SURGE_TICKS`    remaining Tempo hold/decay timer (`0..120` base, `0..180` with Catch Chain)
 *   1 = `LAST_CATCH_PAY_TICK`  `world.tick + 1` of last Capacitor/Score catch payout (`0` = never paid yet)
 *   2 = `TEMPO_STACKS`         Kinetic Tempo stacks (`0..5`, shared by base chassis & SLINGSHOT II Catch Chain)
 *   3 = `LAST_TEMPO_GAIN_TICK` `world.tick + 1` of last `+1` Tempo stack gain (`10t` per-volley rate limit)
 *   4 = `GUILLOTINE_COUNTER`   focused throws since last Glaive Guillotine (`0..everyNth - 1`)
 *   5 = `LAST_PARTNER_PAY_TICK``world.tick + 1` of last non-Chakram relay partner payout
 *   6 = `LAST_TEMPO_MISS_TICK` `world.tick + 1` of last `-1` missed-core Tempo penalty (`10t` rate limit)
 *   7 = `LAST_CATCH_ANY_TICK`  `world.tick + 1` of most recent core catch (`18t` base / `30t` Catch Chain drop buffer)
 *
 * Per-shot marks on primary `STANDARD` Chakram discs:
 *   `orbitAngleAng` = packed `bossVolleyVariant`: `(skewAng << 4) | (isGuillotineVolley << 3) | (tempoStacks & 7)`
 *                     (`0` for plain straight cold volleys; `STANDARD` shots never run the `ORBIT` stepper).
 *   `conditionBps`  = fire-time `SAWLANCE` condition level (`0..10_000`), refined with `SLINGSHOT` state in
 *                     `bossConditionBps`.
 */
import type { ProjectileEmitterDef, WeaponDef, WeaponLevel, WeaponTierDef } from '@content/types';
import { BPS_ONE, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import {
  ANGLE_DOWN,
  ANGLE_UP,
  clampInt,
  divTrunc,
  fanOffset,
  fxAtan2,
  fxCos,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { SLOW_FIELD_KIND, enemyIntangible, type EnemySlot } from '@sim/state/pools';
import type { PlayerState } from '@sim/state/world';
import { creditCapacitor } from '../capacitor';
import { pushSlowField } from '../overhaulCore';
import {
  ANCHOR_STATE,
  FAMILY_FLIGHT,
  FAMILY_FOCUS,
  FAMILY_ROLE,
  MAX_ANCHORS_PER_PILOT,
  MAX_ORBITERS_PER_PILOT,
  SHOT_BEHAVIOR,
  cardBossFloorDeltaBps,
  cardBossPeakDeltaBps,
  cardParams,
  ownedRank,
  resetOverhaulVolley,
  resolveVolleyRanks,
  type BossHitGeometry,
  type OverhaulVolleyState,
  type V07FireParams,
  type V07PilotWeaponView,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
  type WeaponBehaviorHandler,
} from './behavior';
import {
  ANCHOR_PULSE_DAMAGE_BPS,
  ORBIT_CENTER,
  ORBIT_HIT_DAMAGE_BPS,
  WALL_BANK_MARGIN_FX,
  availablePilotSlowFields,
  countPilotOrbiters,
  emitTierVolley,
  plantOrRefreshAnchor,
  spawnOrbiter,
  spawnShotAt,
  syncOrStepPilotOrbiters,
  tierTotalDmgSub,
} from './shared';

/** `overhaulRegs` indices for `wpn_chakram` (documented in file header). */
export const CHAKRAM_REG = {
  CATCH_SURGE_TICKS: 0,
  LAST_CATCH_PAY_TICK: 1,
  TEMPO_STACKS: 2,
  LAST_TEMPO_GAIN_TICK: 3,
  GUILLOTINE_COUNTER: 4,
  LAST_PARTNER_PAY_TICK: 5,
  LAST_TEMPO_MISS_TICK: 6,
  LAST_CATCH_ANY_TICK: 7,
} as const;

/** Grand Glaive (`Glaive Guillotine`, SAWLANCE Rank III) `shotClass` tag. */
export const CHAKRAM_GUILLOTINE_CLASS = 4;

/* ------------------------------------------------------------------ */
/* Value-level twins of @content/weaponPlanes CHAKRAM_CATCH_*          */
/* (parity asserted in tests/sim/overhauls/chakram.test.ts)            */
/* ------------------------------------------------------------------ */

export const CHAKRAM_CATCH_RADIUS_FX = 4_608;
export const CHAKRAM_CATCH_CAP_RAW = 6_000;
export const CHAKRAM_CATCH_SCORE = 250;
export const CHAKRAM_CATCH_COOLDOWN_TICKS = 12;
export const CHAKRAM_CATCH_SURGE_TICKS = 120;
export const CHAKRAM_CATCH_SPEED_BPS = 12_000;
export const CHAKRAM_TEMPO_MAX_STACKS = 5;
export const CHAKRAM_TEMPO_DMG_PER_STACK_BPS = 500;
export const CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS = 200;
export const CHAKRAM_TEMPO_SPEED_PER_STACK_BPS = 400;
export const CHAKRAM_TEMPO_DECAY_STEP_TICKS = 24;

/** 45% outbound + 55% return = 100% of `emitter.damageSub` on an out-and-back slice. */
export const CHAKRAM_OUTBOUND_DMG_BPS = 4_500;
export const CHAKRAM_RETURN_DMG_BPS = 5_500;

/** Grand Glaive return bite (`45%` outbound + `85%` return = `130%` total) and 12 px hitbox radius. */
const CHAKRAM_GUILLOTINE_RETURN_DMG_BPS = 8_500;
const CHAKRAM_GUILLOTINE_RADIUS_FX = 3_072;

/** Draven off-axis rebound tuning: `24 px` offset, clamped safely inside `[20 px, 250 px]`. */
export const CHAKRAM_DRAVEN_OFFSET_FX = 6_144;
const CHAKRAM_DRAVEN_MARGIN_FX = 5_120;
/** Close-range turnaround (`< 60 px` ahead): uses `32 px` clearance and at least `32 px` vertical drop. */
const CHAKRAM_CLOSE_REBOUND_DY_FX = 15_360;
const CHAKRAM_CLOSE_REBOUND_OFFSET_FX = 8_192;
const CHAKRAM_MIN_REBOUND_DROP_FX = 8_192;
/** Maximum return-angle deviation (`±45°` = `±128 Ang`) from `ANGLE_DOWN` (`256`), blocking horizontal wall-bounces. */
const CHAKRAM_MAX_RETURN_DEV_ANG = 128;
/** Ray probe length (`256 px`) used to verify the straight return ray misses a parked pilot's catch ring. */
const CHAKRAM_CLEAR_RAY_FX = 65_536;
/** Coherent strafe-memory hold window (`0.3 s` pauses / vertical dodges) and parked alternation period (`1.0 s`). */
const CHAKRAM_STRAFE_MEMORY_MAX_STILL_TICKS = 18;
const CHAKRAM_PARKED_ALT_PERIOD_TICKS = 60;

/** Base one-pass boomerang flight tuning (pure ballistic committed rebound, zero base homing, zero U-turns). */
export const CHAKRAM_BASE_RETURN_SPEED_FX = 2_176;
export const CHAKRAM_BASE_RETURN_TURN_ANG = 0;
/** Vertical commit line above pilot (52 px): below this altitude returning discs fly straight (zero U-turns). */
export const CHAKRAM_RETURN_COMMIT_DY_FX = 13_312;
const CHAKRAM_APEX_TOP_Y_FX = 3_072;
const CHAKRAM_DEFAULT_HOVER_TICKS = 3;
const CHAKRAM_RETURN_LIFE_SLACK_TICKS = 160;
/** Playfield overflow margin (8 px) past which a Phase 2 returning disc is declared dropped/missed. */
const CHAKRAM_MISS_EDGE_FX = 2_048;
/** Generic player-shot offscreen cull margin (32 px; value-level twin of `SHOT_OFFSCREEN_MARGIN_FX` in `enemies.ts`). */
const SHOT_OFFSCREEN_MARGIN_FX = 8_192;
/** Minimum ticks spent in Phase 2 (Return) before Kinetic Catch or Wingmate Relay triggers. */
export const CHAKRAM_MIN_RETURN_CATCH_TICKS = 3;
/** Per-volley rate limit (ticks) on gaining +1 Kinetic Tempo stack so multi-disc volleys stack cleanly. */
const CHAKRAM_TEMPO_GAIN_COOLDOWN_TICKS = 10;
/** Rate limit (ticks) on losing -1 Kinetic Tempo stack from missed core discs (prevents Twin Core double-penalty). */
const CHAKRAM_TEMPO_MISS_COOLDOWN_TICKS = 10;
/** Grace window (ticks) after catching a core disc during which a dropped core does not penalize Tempo. */
export const CHAKRAM_MISS_CATCH_GRACE_BASE_TICKS = 18;
export const CHAKRAM_MISS_CATCH_GRACE_CHAIN_TICKS = 30;
/** Hashed per-shot mark (`shot.orbitCenterPilot`) preventing one disc from paying Wingmate Relay twice. */
const CHAKRAM_RELAYED_MARK = -3;

/** Overhaul secondary tuning. */
const APEX_SAW_EXTRA_RADIUS_FX = 1_024;
const APEX_SAW_TICK_DMG_BPS = 1_500;
const BLADE_PARRY_PAD_FX = 512;
const BLADE_PARRY_REFLECT_DMG_BPS = 5_000;
const RELAY_ORBIT_LIFETIME_TICKS = 36_000;
const RELAY_ORBITER_KIND = 2;
const ANGLE_MASK = 1023;

/* ------------------------------------------------------------------ */
/* Helpers (zero-GC, pure integer)                                     */
/* ------------------------------------------------------------------ */

function chakramParams(tables: V07WeaponTables, family: number, rank: number) {
  return cardParams(tables, 'wpn_chakram', family, rank);
}

function resolveTier(weaponDef: WeaponDef, level: WeaponLevel): WeaponTierDef {
  return weaponDef.tiers[clampInt(level - 1, 0, weaponDef.tiers.length - 1)]!;
}

/** True for a primary flying Kinetic Chakram disc (never orbiters, anchors, shrapnel, interceptors or module shots). */
function isPrimaryDisc(shot: V07ShotSlotView): boolean {
  return (
    shot.genDepth === 0 &&
    shot.shotBehavior === SHOT_BEHAVIOR.STANDARD &&
    !shot.isInterceptor &&
    !shot.isShrapnel &&
    !shot.moduleShot
  );
}

/** True for a pilot's own active primary Chakram disc. */
function isOwnChakramDisc(shot: V07ShotSlotView, pilot: 0 | 1): boolean {
  return shot.active && shot.pilot === pilot && shot.weaponId === 'wpn_chakram' && isPrimaryDisc(shot);
}

/** True for core Chakram blades (`shotClass <= 1`) and Grand Glaives (`CHAKRAM_GUILLOTINE_CLASS`). */
export function isCoreDisc(shot: V07ShotSlotView): boolean {
  return shot.shotClass <= 1 || shot.shotClass === CHAKRAM_GUILLOTINE_CLASS;
}

/** Wall-safe Draven rebound X coordinate: offsets `±24 px`, flipping inward if outside `[20 px, 250 px]`. */
export function dravenReboundX(planeX: number, dir: -1 | 1): number {
  const minX = CHAKRAM_DRAVEN_MARGIN_FX;
  const maxX = PLAYFIELD_W_FX - CHAKRAM_DRAVEN_MARGIN_FX;
  let actualDir = dir;
  const candidate = planeX + actualDir * CHAKRAM_DRAVEN_OFFSET_FX;
  if (candidate < minX || candidate > maxX) {
    actualDir = actualDir === 1 ? -1 : 1;
  }
  return clampInt(planeX + actualDir * CHAKRAM_DRAVEN_OFFSET_FX, minX, maxX);
}

/** Clamps a returning disc's angle strictly within `±45°` of `ANGLE_DOWN` so it never flies horizontally. */
function clampReturnAngleDown(ang: number): number {
  let diff = (ang - ANGLE_DOWN) & ANGLE_MASK;
  if (diff >= 512) diff -= 1024;
  return (ANGLE_DOWN + clampInt(diff, -CHAKRAM_MAX_RETURN_DEV_ANG, CHAKRAM_MAX_RETURN_DEV_ANG)) & ANGLE_MASK;
}

/** True when the straight return ray leaving (`sx`, `sy`) along `ang` passes within `clearR` of (`px`, `py`). */
function returnRayHitsPilot(sx: number, sy: number, ang: number, px: number, py: number, clearR: number): boolean {
  const ex = sx + fxMul(fxCos(ang), CHAKRAM_CLEAR_RAY_FX);
  const ey = sy + fxMul(fxSin(ang), CHAKRAM_CLEAR_RAY_FX);
  return fxSegmentHitsCircle(sx, sy, ex, ey, px, py, clearR);
}

/**
 * Aims a returning Kinetic Chakram disc at `plane`'s wall-safe Draven rebound pocket (`ANGLE_DOWN` when `plane`
 * is not Alive). Shared by apex turnaround (`stepPilot`) and solid-cover deflection (`combat.ts`).
 *
 * Coherent lead order: active horizontal motion (`dx = plane.x - plane.prevX`, works Focused & Unfocused and
 * ignores blocked wall pushes) → remembered horizontal strafe in `plane.podAimAng[0]` (`1 | -1`) while its
 * horizontal-only stamp `plane.podAimAng[1] - 1` is `<= 18t` old → alternating every `60t` when parked.
 * Return angles stay strictly within `±45°` of `ANGLE_DOWN` and clear a parked pilot's catch ring; discs that
 * turn around already inside `CHAKRAM_CATCH_RADIUS_FX` set `fuseTriggerRadiusFx = 1` until they exit the ring.
 */
export function aimDravenRebound(
  shot: V07ShotSlotView,
  plane: Readonly<PlayerState>,
  tick: number,
  returnSpeedFx: number,
): void {
  let initAng = ANGLE_DOWN;
  let reboundDir = 0;
  let startedInsideRing = false;
  if (plane.active && plane.status === 'Alive') {
    const dx = plane.x - plane.prevX;
    const savedDir = plane.podAimAng[0];
    const savedTickPlusOne = plane.podAimAng[1] ?? 0;
    const hasFreshSavedDir =
      (savedDir === 1 || savedDir === -1) &&
      savedTickPlusOne > 0 &&
      tick >= savedTickPlusOne - 1 &&
      tick - (savedTickPlusOne - 1) <= CHAKRAM_STRAFE_MEMORY_MAX_STILL_TICKS;
    const dir: -1 | 1 =
      dx > 0
        ? 1
        : dx < 0
          ? -1
          : hasFreshSavedDir
            ? savedDir
            : (divTrunc(tick, CHAKRAM_PARKED_ALT_PERIOD_TICKS) & 1) === 0
              ? 1
              : -1;
    let actualDir: -1 | 1 = dir;
    const minX = CHAKRAM_DRAVEN_MARGIN_FX;
    const maxX = PLAYFIELD_W_FX - CHAKRAM_DRAVEN_MARGIN_FX;
    const dy = plane.y - shot.y;
    const baseOffset = dy < CHAKRAM_CLOSE_REBOUND_DY_FX ? CHAKRAM_CLOSE_REBOUND_OFFSET_FX : CHAKRAM_DRAVEN_OFFSET_FX;
    const candidate = plane.x + actualDir * baseOffset;
    if (candidate < minX || candidate > maxX) {
      actualDir = actualDir === 1 ? -1 : 1;
    }
    const clearR = CHAKRAM_CATCH_RADIUS_FX + 768;
    startedInsideRing = fxWithinRadius(shot.x, shot.y, plane.x, plane.y, CHAKRAM_CATCH_RADIUS_FX);
    const targetY = maxInt(plane.y, shot.y + CHAKRAM_MIN_REBOUND_DROP_FX);

    if (fxWithinRadius(shot.x, shot.y, plane.x, plane.y, clearR)) {
      // Point-blank turnaround / shutter rewind already inside or grazing the wingspan ring:
      // send the disc steeply downward and outward away from the pilot so a parked pilot never catches it.
      let awayDir: -1 | 1 = shot.x < plane.x ? -1 : shot.x > plane.x ? 1 : actualDir;
      const awayCandidate = plane.x + awayDir * CHAKRAM_CLOSE_REBOUND_OFFSET_FX;
      if (awayCandidate < minX || awayCandidate > maxX) {
        awayDir = awayDir === 1 ? -1 : 1;
      }
      actualDir = awayDir;
      initAng = (ANGLE_DOWN - actualDir * CHAKRAM_MAX_RETURN_DEV_ANG) & ANGLE_MASK;
    } else {
      let reboundX = clampInt(plane.x + actualDir * baseOffset, minX, maxX);
      initAng = clampReturnAngleDown(fxAtan2(targetY - shot.y, reboundX - shot.x) & ANGLE_MASK);
      // Point-blank cross-side turnarounds can slice across the stationary pilot's 18 px wingspan ring:
      // nudge outward or flip side so the straight clamped return ray strictly misses the ring.
      if (returnRayHitsPilot(shot.x, shot.y, initAng, plane.x, plane.y, clearR)) {
        for (let step = 1; step <= 4; step++) {
          const nudged = clampInt(plane.x + actualDir * (baseOffset + step * 2_048), minX, maxX);
          const testAng = clampReturnAngleDown(fxAtan2(targetY - shot.y, nudged - shot.x) & ANGLE_MASK);
          reboundX = nudged;
          initAng = testAng;
          if (!returnRayHitsPilot(shot.x, shot.y, testAng, plane.x, plane.y, clearR)) break;
        }
        if (returnRayHitsPilot(shot.x, shot.y, initAng, plane.x, plane.y, clearR)) {
          const oppDir: -1 | 1 = actualDir === 1 ? -1 : 1;
          const oppX = clampInt(plane.x + oppDir * baseOffset, minX, maxX);
          const oppAng = clampReturnAngleDown(fxAtan2(targetY - shot.y, oppX - shot.x) & ANGLE_MASK);
          if (!returnRayHitsPilot(shot.x, shot.y, oppAng, plane.x, plane.y, clearR)) {
            actualDir = oppDir;
            initAng = oppAng;
          } else {
            const awayDir: -1 | 1 = shot.x < plane.x ? -1 : shot.x > plane.x ? 1 : oppDir;
            actualDir = awayDir;
            initAng = (ANGLE_DOWN - awayDir * CHAKRAM_MAX_RETURN_DEV_ANG) & ANGLE_MASK;
          }
        }
      }
    }
    reboundDir = actualDir;
  }
  shot.fuseTriggerRadiusFx = startedInsideRing ? 1 : 0;
  shot.orbitAngVelAng = reboundDir;
  shot.angleAng = initAng;
  shot.vx = fxMul(fxCos(initAng), returnSpeedFx);
  shot.vy = fxMul(fxSin(initAng), returnSpeedFx);
}

/**
 * Configures exact outbound travel for `shot` over `rangeFx` at `actualSpeedFx` without truncating reach:
 * carries any sub-step remainder (`remFx`) in `fuseTriggerRadiusFx` (unused on `STANDARD` shots) so the final
 * outbound tick clips to the exact remaining distance instead of losing up to `actualSpeedFx - 1` Fx.
 */
function initChakramOutbound(shot: V07ShotSlotView, rangeFx: number, actualSpeedFx: number): void {
  const speed = maxInt(1, actualSpeedFx);
  const fullTicks = divTrunc(rangeFx, speed);
  const remFx = rangeFx - fullTicks * speed;
  if (fullTicks <= 0) {
    shot.returnPhase = 0;
    shot.apexTicks = 1;
    shot.fuseTriggerRadiusFx = 0;
    shot.maxAgeTicks = 1 + CHAKRAM_RETURN_LIFE_SLACK_TICKS;
    const stepDist = maxInt(1, rangeFx);
    shot.vx = fxMul(fxCos(shot.angleAng), stepDist);
    shot.vy = fxMul(fxSin(shot.angleAng), stepDist);
    return;
  }
  const outboundTicks = remFx > 0 ? fullTicks + 1 : fullTicks;
  shot.returnPhase = 0;
  shot.apexTicks = outboundTicks;
  shot.fuseTriggerRadiusFx = remFx;
  shot.maxAgeTicks = outboundTicks + CHAKRAM_RETURN_LIFE_SLACK_TICKS;
}

function isNonBossTarget(e: EnemySlot): boolean {
  return e.active && e.hpSub > 0 && e.bossPartId === null && e.shutterOpen && e.leadInTicks === 0 && !enemyIntangible(e);
}

function pilotFights(plane: Readonly<PlayerState>): boolean {
  return plane.active && (plane.status === 'Alive' || plane.status === 'PendingDeathbomb');
}

/** Lossless signed variant packing (`0` when all components are `0`). */
function encodeVariant(skewAng: number, guillotineBit: number, tempoStacks: number): number {
  return (skewAng << 4) | ((guillotineBit & 1) << 3) | (tempoStacks & 7);
}

function decodeTempoStacks(variant: number): number {
  return clampInt(variant & 7, 0, CHAKRAM_TEMPO_MAX_STACKS);
}

function decodeGuillotineBit(variant: number): boolean {
  return ((variant >> 3) & 1) !== 0;
}

function decodeSkewAng(variant: number): number {
  return variant >> 4;
}

/** Bounded shortest-arc angular turn in Angle1024. */
function stepAngleToward(currentAng: number, targetAng: number, maxStepAng: number): number {
  let diff = (targetAng - currentAng) & ANGLE_MASK;
  if (diff >= 512) diff -= 1024;
  if (diff > maxStepAng) return (currentAng + maxStepAng) & ANGLE_MASK;
  if (diff < -maxStepAng) return (currentAng - maxStepAng) & ANGLE_MASK;
  return targetAng & ANGLE_MASK;
}

/** Base Kinetic Tempo damage multiplier (bps) for `stacks` (`0..5`: `10_000..12_500`). */
export function chakramTempoDamageBps(stacks: number): number {
  return BPS_ONE + clampInt(stacks, 0, CHAKRAM_TEMPO_MAX_STACKS) * CHAKRAM_TEMPO_DMG_PER_STACK_BPS;
}

/** Base Kinetic Tempo cadence bonus (bps) for `stacks` (`0..5`: `0..1_000`). */
export function chakramTempoCadenceBps(stacks: number): number {
  return clampInt(stacks, 0, CHAKRAM_TEMPO_MAX_STACKS) * CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS;
}

/** Base Kinetic Tempo outbound throw-speed multiplier (bps) for `stacks` (`0..5`: `10_000..12_000`). */
export function chakramTempoSpeedBps(stacks: number): number {
  return BPS_ONE + clampInt(stacks, 0, CHAKRAM_TEMPO_MAX_STACKS) * CHAKRAM_TEMPO_SPEED_PER_STACK_BPS;
}

/** Catch Chain (SLINGSHOT II) extra cadence bonus (bps) on top of base Tempo for `stacks` (`0..5`). */
function catchChainCadenceBps(tables: V07WeaponTables, stacks: number): number {
  if (stacks <= 0) return 0;
  const maxBonus = chakramParams(tables, FAMILY_FLIGHT, 2).cadenceBonusBps ?? 1_200;
  return divTrunc(maxBonus * minInt(stacks, CHAKRAM_TEMPO_MAX_STACKS), CHAKRAM_TEMPO_MAX_STACKS);
}

/** Catch Chain (SLINGSHOT II) outbound speed multiplier (bps) for `stacks` (`0..5`: up to `13_000`). */
function catchChainSpeedBps(tables: V07WeaponTables, stacks: number): number {
  if (stacks <= 0) return BPS_ONE;
  const maxSpeed = chakramParams(tables, FAMILY_FLIGHT, 2).speedBps ?? 13_000;
  return BPS_ONE + divTrunc((maxSpeed - BPS_ONE) * minInt(stacks, CHAKRAM_TEMPO_MAX_STACKS), CHAKRAM_TEMPO_MAX_STACKS);
}

/** Kinetic Tempo hold window (ticks): `120t` (`2.0 s`) base, extended to `180t` (`3.0 s`) by Catch Chain. */
function tempoHoldTicksFor(tables: V07WeaponTables, mask: number): number {
  if (ownedRank(mask, FAMILY_FLIGHT) >= 2) {
    return chakramParams(tables, FAMILY_FLIGHT, 2).durationTicks ?? 180;
  }
  return CHAKRAM_CATCH_SURGE_TICKS;
}

function hasFlankEmitters(tierDef: WeaponTierDef): boolean {
  for (const em of tierDef.emitters) {
    if ((em.shotClass ?? 1) > 1) return true;
  }
  return false;
}

function hasOuterEmitters(tierDef: WeaponTierDef): boolean {
  for (const em of tierDef.emitters) {
    if ((em.shotClass ?? 1) >= 3) return true;
  }
  return false;
}

/**
 * Curve Pull (SLINGSHOT Rank I) outbound angle lean:
 * - Lv 1–2 (core-only tiers): gentle `skewAng / 4` bend (`±32 Ang`) so throws curve cleanly while staying usable.
 * - Lv 3–6: core blades (`shotClass <= 1`) stay on-axis; strafe-side flank blades sweep into the strafe direction
 *   (inner flanks `skewAng / 2`, outer flanks full `skewAng`), shared verbatim by `fire` and `bossVolleyExpectation`.
 */
function curvePullLeanAng(tierDef: WeaponTierDef, emitter: ProjectileEmitterDef, offsetAng: number, skewAng: number): number {
  if (skewAng === 0) return 0;
  const cls = emitter.shotClass ?? 1;
  if (!hasFlankEmitters(tierDef)) return divTrunc(skewAng, 4);
  if (cls <= 1 || offsetAng === 0 || (offsetAng > 0) !== (skewAng > 0)) return 0;
  if (cls === 2 && hasOuterEmitters(tierDef)) return divTrunc(skewAng, 2);
  return skewAng;
}

/** Declared condition swing (`Σ peak − Σ floor`, bps) of the owned ranks of `family`. */
function familySwingBps(tables: V07WeaponTables, mask: number, family: number): number {
  let swing = 0;
  for (let r = 1; r <= ownedRank(mask, family); r++) {
    swing += cardBossPeakDeltaBps(tables, 'wpn_chakram', family, r) - cardBossFloorDeltaBps(tables, 'wpn_chakram', family, r);
  }
  return maxInt(0, swing);
}

/** Fire-time `SAWLANCE` condition level (bps) stamped into `shot.conditionBps`. */
function fireSawlanceConditionBps(tables: V07WeaponTables, p: V07PilotWeaponView, rank0: number, isGuillotine: boolean): number {
  if (!p.focused || rank0 <= 0) return 0;
  if (rank0 <= 2 || isGuillotine) return BPS_ONE;
  const holdTicks = chakramParams(tables, FAMILY_FOCUS, 3).focusHoldTicks ?? 45;
  if (p.focusHeldTicks >= holdTicks) return BPS_ONE;
  const total = familySwingBps(tables, 7, FAMILY_FOCUS);
  const r12 = familySwingBps(tables, 3, FAMILY_FOCUS);
  return total > 0 ? divTrunc(r12 * BPS_ONE, total) : BPS_ONE;
}

/** Return flight speed (Fx/t) of a returning Chakram disc, applying Return Lance and Ricochet Slingshot bonuses. */
function computeReturnSpeedFx(tables: V07WeaponTables, shot: V07ShotSlotView): number {
  let speed = CHAKRAM_BASE_RETURN_SPEED_FX;
  const mask = shot.upgradeMask;
  if (shot.firedFocused && ownedRank(mask, FAMILY_FOCUS) >= 1) {
    speed = scaleBps(speed, chakramParams(tables, FAMILY_FOCUS, 1).speedBps ?? 11_500);
  }
  if (ownedRank(mask, FAMILY_FLIGHT) >= 3) {
    const prm3 = chakramParams(tables, FAMILY_FLIGHT, 3);
    const wallBounces = prm3.wallBounces ?? 2;
    if (shot.ricochetRemaining < wallBounces) {
      speed = scaleBps(speed, prm3.speedBps ?? 12_000);
    }
  }
  return maxInt(1, speed);
}

/** Hover duration (ticks) when `shot` enters Phase 1 (Apex Hover). */
function apexHoverTicksFor(tables: V07WeaponTables, shot: V07ShotSlotView): number {
  if (shot.firedFocused && ownedRank(shot.upgradeMask, FAMILY_FOCUS) >= 2) {
    return chakramParams(tables, FAMILY_FOCUS, 2).durationTicks ?? 21;
  }
  return CHAKRAM_DEFAULT_HOVER_TICKS;
}

/** Plants or refreshes an AEGIS II Slipstream Wake anchor at (`xFx`, `yFx`). */
function plantWakeAnchor(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView): void {
  const plane = ctx.world.players[p.pilot];
  if (!pilotFights(plane)) return;
  const prm = chakramParams(ctx.tables, FAMILY_ROLE, 2);
  plantOrRefreshAnchor(
    ctx,
    p,
    shot.x,
    shot.y,
    prm.anchorTicks ?? 120,
    prm.anchorRadiusFx ?? 7_168,
    prm.anchorPulseTicks ?? 20,
    scaleBps(shot.damageSub, ANCHOR_PULSE_DAMAGE_BPS),
    prm.anchorCap ?? MAX_ANCHORS_PER_PILOT,
    prm.mergeRadiusFx ?? 4_096,
  );
}

/** Transitions a primary disc into Phase 1 (Apex Hover) and plants a Slipstream Wake anchor if owned. */
function enterApexHover(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, fromApexStop = false): void {
  const hover = apexHoverTicksFor(ctx.tables, shot);
  shot.returnPhase = 1;
  shot.apexTicks = fromApexStop ? maxInt(1, hover - 1) : hover;
  shot.vx = 0;
  shot.vy = 0;
  if (ownedRank(shot.upgradeMask, FAMILY_ROLE) >= 2) {
    plantWakeAnchor(ctx, p, shot);
  }
}

/** Per-recipient catch payout cooldown check (prevents double-credit on simultaneous reciprocal relays). */
function canReceiveCatchPay(ownerRegs: readonly number[], recipient: Readonly<PlayerState>, tick: number): boolean {
  const lastPlusOne =
    recipient.weaponId === 'wpn_chakram'
      ? recipient.overhaulRegs[CHAKRAM_REG.LAST_CATCH_PAY_TICK]!
      : ownerRegs[CHAKRAM_REG.LAST_PARTNER_PAY_TICK]!;
  return lastPlusOne === 0 || tick - (lastPlusOne - 1) >= CHAKRAM_CATCH_COOLDOWN_TICKS;
}

function markRecipientCatchPay(ownerRegs: number[], recipient: PlayerState, tick: number): void {
  if (recipient.weaponId === 'wpn_chakram') {
    recipient.overhaulRegs[CHAKRAM_REG.LAST_CATCH_PAY_TICK] = tick + 1;
  } else {
    ownerRegs[CHAKRAM_REG.LAST_PARTNER_PAY_TICK] = tick + 1;
  }
}

/**
 * Credits `kinetic_catch` to pilot `p` (gated strictly on `plane.status === 'Alive'`) and optional Alive co-op
 * relay partner `relayPartner`.
 * - Core blade catches (`isCore === true`) refresh the Kinetic Tempo hold timer and add `+1` Tempo stack
 *   (rate-limited to `10t`, cap `5`). Flank discs (`shotClass >= 2`) never grant or refresh Tempo.
 * - Combat-contact catches (core or flank) pay `+1%` Capacitor & `+250` Score per recipient (`12t` cooldown).
 */
function triggerKineticCatch(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  plane: PlayerState,
  relayPartner: PlayerState | null,
  madeContact: boolean,
  isCore: boolean,
): void {
  const regs = p.overhaulRegs;
  const tick = ctx.world.tick;
  const ownerAlive = plane.active && plane.status === 'Alive';

  if (ownerAlive) {
    let gainedTempo = false;
    if (isCore) {
      regs[CHAKRAM_REG.CATCH_SURGE_TICKS] = tempoHoldTicksFor(ctx.tables, p.upgradeMask);
      regs[CHAKRAM_REG.LAST_CATCH_ANY_TICK] = tick + 1;
      const lastGainPlusOne = regs[CHAKRAM_REG.LAST_TEMPO_GAIN_TICK]!;
      gainedTempo = lastGainPlusOne === 0 || tick - (lastGainPlusOne - 1) >= CHAKRAM_TEMPO_GAIN_COOLDOWN_TICKS;
      if (gainedTempo) {
        regs[CHAKRAM_REG.LAST_TEMPO_GAIN_TICK] = tick + 1;
        regs[CHAKRAM_REG.TEMPO_STACKS] = minInt(CHAKRAM_TEMPO_MAX_STACKS, regs[CHAKRAM_REG.TEMPO_STACKS]! + 1);
      }
    }
    const paidCatch = madeContact && canReceiveCatchPay(regs, plane, tick);
    if (paidCatch) {
      markRecipientCatchPay(regs, plane, tick);
      creditCapacitor(ctx.world, plane, CHAKRAM_CATCH_CAP_RAW, 'catch');
      ctx.world.economy.score += CHAKRAM_CATCH_SCORE;
    }
    if (relayPartner === null && (paidCatch || gainedTempo)) {
      ctx.emitProc(p, 'chakram_catch', plane.x, plane.y);
    }
  }

  if (relayPartner !== null && relayPartner.active && relayPartner.status === 'Alive') {
    if (madeContact && canReceiveCatchPay(regs, relayPartner, tick)) {
      markRecipientCatchPay(regs, relayPartner, tick);
      creditCapacitor(ctx.world, relayPartner, CHAKRAM_CATCH_CAP_RAW, 'catch');
    }
    ctx.emitProc(p, 'chakram_relay', relayPartner.x, relayPartner.y);
  }
}

/**
 * Penalizes `-1` Kinetic Tempo stack when a Phase 2 returning core disc sails offscreen uncaught.
 * Flank discs (`shotClass >= 2`) never penalize Tempo. Base grace is `18t` (`0.3 s`) after any core catch
 * (rate-limited to `10t` so Twin Core doesn't double-penalize one volley); `SLINGSHOT II Catch Chain` grants
 * a `30t` (`0.5 s`) post-catch grace buffer.
 */
function handleMissedDisc(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  plane: Readonly<PlayerState>,
  shot: V07ShotSlotView,
): void {
  if (!plane.active || plane.status !== 'Alive') return;
  if (!isCoreDisc(shot)) return;
  const regs = p.overhaulRegs;
  const stacks = regs[CHAKRAM_REG.TEMPO_STACKS]!;
  if (stacks <= 0) return;
  const tick = ctx.world.tick;
  const grace = ownedRank(p.upgradeMask, FAMILY_FLIGHT) >= 2
    ? CHAKRAM_MISS_CATCH_GRACE_CHAIN_TICKS
    : CHAKRAM_MISS_CATCH_GRACE_BASE_TICKS;
  const lastCatchPlusOne = regs[CHAKRAM_REG.LAST_CATCH_ANY_TICK]!;
  if (grace > 0 && lastCatchPlusOne > 0 && tick - (lastCatchPlusOne - 1) < grace) return;
  const lastMissPlusOne = regs[CHAKRAM_REG.LAST_TEMPO_MISS_TICK]!;
  if (lastMissPlusOne > 0 && tick - (lastMissPlusOne - 1) < CHAKRAM_TEMPO_MISS_COOLDOWN_TICKS) return;
  regs[CHAKRAM_REG.LAST_TEMPO_MISS_TICK] = tick + 1;
  const nextStacks = maxInt(0, stacks - 1);
  regs[CHAKRAM_REG.TEMPO_STACKS] = nextStacks;
  if (nextStacks === 0) regs[CHAKRAM_REG.CATCH_SURGE_TICKS] = 0;
  ctx.emitProc(p, 'chakram_miss', clampInt(shot.x, 0, PLAYFIELD_W_FX), clampInt(shot.y, 0, PLAYFIELD_H_FX));
}

/* ------------------------------------------------------------------ */
/* Volley emission (module scratch: zero allocation)                   */
/* ------------------------------------------------------------------ */

const FIRE_MODS = {
  tier: null as WeaponTierDef | null,
  skewAng: 0,
  variant: 0,
  sawlanceCond: 0,
};

function tagChakram(
  _ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: ProjectileEmitterDef,
  volley: OverhaulVolleyState,
): void {
  const actualSpeedFx = maxInt(1, scaleBps(emitter.speedFx, volley.speedBps));
  if (FIRE_MODS.skewAng !== 0 && FIRE_MODS.tier !== null) {
    let offset = (shot.angleAng - ANGLE_UP) & ANGLE_MASK;
    if (offset >= 512) offset -= 1024;
    const lean = curvePullLeanAng(FIRE_MODS.tier, emitter, offset, FIRE_MODS.skewAng);
    if (lean !== 0) {
      shot.angleAng = (shot.angleAng + lean) & ANGLE_MASK;
      shot.vx = fxMul(fxCos(shot.angleAng), actualSpeedFx);
      shot.vy = fxMul(fxSin(shot.angleAng), actualSpeedFx);
    }
  }
  initChakramOutbound(shot, emitter.rangeFx, actualSpeedFx);
  shot.orbitAngleAng = FIRE_MODS.variant;
  shot.conditionBps = FIRE_MODS.sawlanceCond;
}

/**
 * Glaive Guillotine (SAWLANCE Rank III): fuses the tier's core emitters (`shotClass <= 1`) into a single 12 px
 * Grand Glaive (`shotClass = 4`, `rangeFx = 79_360`, `+pierceBonus`, heavy `85%` return bite) while emitting any
 * flank emitters (`shotClass > 1`) in the focused cone with the same `isGuillotineVolley` variant stamp.
 */
function fireGuillotineVolley(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  tierDef: WeaponTierDef,
  params: V07FireParams,
  volley: OverhaulVolleyState,
): void {
  const prm3 = chakramParams(ctx.tables, FAMILY_FOCUS, 3);
  const centre = tierDef.emitters[0]!;
  let coreDmgSub = 0;
  for (const em of tierDef.emitters) {
    if ((em.shotClass ?? 1) <= 1) coreDmgSub += em.damageSub * em.count;
  }
  const glaiveSpeedFx = maxInt(1, scaleBps(centre.speedFx, volley.speedBps));
  const glaiveRangeFx = prm3.rangeFx ?? 79_360;
  const glaive = spawnShotAt(
    ctx,
    p,
    p.x,
    p.y - centre.muzzleOffsetFx,
    ANGLE_UP,
    glaiveSpeedFx,
    CHAKRAM_GUILLOTINE_RADIUS_FX,
    scaleBps(coreDmgSub, params.dmgBps),
    centre.pierce + params.extraPierce + volley.extraPierce,
    1 + CHAKRAM_RETURN_LIFE_SLACK_TICKS,
    glaiveRangeFx,
  );
  if (glaive !== null) {
    glaive.hardRangeCapFx = params.hardRangeCapFx;
    glaive.ordnanceBreaker = params.ordnanceBreaker || volley.ordnanceBreaker;
    glaive.armorPenBps = volley.armorPenBps;
    glaive.ricochetRemaining = volley.wallBounces;
    glaive.shotClass = CHAKRAM_GUILLOTINE_CLASS;
    initChakramOutbound(glaive, glaiveRangeFx, glaiveSpeedFx);
    glaive.orbitAngleAng = FIRE_MODS.variant;
    glaive.conditionBps = BPS_ONE;
    ctx.emitProc(p, 'glaive_guillotine', glaive.x, glaive.y);
  }

  const ordnanceBreaker = params.ordnanceBreaker || volley.ordnanceBreaker;
  const pierceBonus = params.extraPierce + volley.extraPierce;
  for (const em of tierDef.emitters) {
    if ((em.shotClass ?? 1) <= 1) continue;
    const spreadAng = scaleBps(em.spreadAng, volley.coneBps);
    const speedFx = maxInt(1, scaleBps(em.speedFx, volley.speedBps));
    const dmgSub = scaleBps(em.damageSub, params.dmgBps);
    const pierce = em.pierce + pierceBonus;
    for (let i = 0; i < em.count; i++) {
      const ang = (ANGLE_UP + fanOffset(spreadAng, em.count, i)) & ANGLE_MASK;
      const flank = spawnShotAt(
        ctx,
        p,
        p.x + (em.offsetXFx ?? 0),
        p.y - em.muzzleOffsetFx,
        ang,
        speedFx,
        em.hitboxRadiusFx,
        dmgSub,
        pierce,
        1 + CHAKRAM_RETURN_LIFE_SLACK_TICKS,
        em.rangeFx,
      );
      if (flank === null) continue;
      flank.hardRangeCapFx = params.hardRangeCapFx;
      flank.ordnanceBreaker = ordnanceBreaker;
      flank.armorPenBps = volley.armorPenBps;
      flank.ricochetRemaining = volley.wallBounces;
      flank.shotClass = em.shotClass ?? 0;
      initChakramOutbound(flank, em.rangeFx, speedFx);
      flank.orbitAngleAng = FIRE_MODS.variant;
      flank.conditionBps = BPS_ONE;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Per-tick helpers: AEGIS II slow fields & AEGIS III guard blades     */
/* ------------------------------------------------------------------ */

function stepWakeSlowFields(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const prm = chakramParams(ctx.tables, FAMILY_ROLE, 2);
  const slowBps = prm.slowScaleBps ?? 5_000;
  const isCoop = ctx.world.players[1].active;
  let slots = isCoop ? availablePilotSlowFields(ctx.world, p.pilot) : MAX_ANCHORS_PER_PILOT;
  if (slots <= 0) return;
  for (const s of ctx.world.pools.playerShots) {
    if (slots <= 0) break;
    const anchor = s as V07ShotSlotView;
    if (
      !anchor.active ||
      anchor.pilot !== p.pilot ||
      anchor.shotBehavior !== SHOT_BEHAVIOR.ANCHOR ||
      anchor.anchorState !== ANCHOR_STATE.PLANTED
    ) {
      continue;
    }
    pushSlowField(ctx.world, SLOW_FIELD_KIND.CIRCLE, anchor.x, anchor.y, anchor.x, anchor.y, anchor.anchorRadiusFx, slowBps, p.pilot);
    slots -= 1;
  }
}

function stepRelayOrbitersSetup(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, plane: PlayerState): void {
  if (!pilotFights(plane)) {
    for (const s of ctx.world.pools.playerShots) {
      const b = s as V07ShotSlotView;
      if (b.active && b.pilot === p.pilot && b.shotBehavior === SHOT_BEHAVIOR.ORBIT) b.active = false;
    }
    return;
  }
  const prm = chakramParams(ctx.tables, FAMILY_ROLE, 3);
  const cap = minInt(prm.orbitCap ?? 4, MAX_ORBITERS_PER_PILOT);
  const radiusFx = prm.orbitRadiusFx ?? 11_264;
  const angVel = prm.orbitAngVelAng ?? 14;
  const cuts = prm.cutsOrdnance === true;
  const tierDef = resolveTier(ctx.tables.weapons[p.weaponId], p.weaponLevel);
  const dmgSub = scaleBps(tierTotalDmgSub(tierDef), ORBIT_HIT_DAMAGE_BPS);

  for (let n = countPilotOrbiters(ctx, p.pilot); n < cap; n++) {
    const blade = spawnOrbiter(ctx, p, radiusFx, angVel, dmgSub, RELAY_ORBIT_LIFETIME_TICKS, cuts, RELAY_ORBITER_KIND, prm);
    if (blade === null) break;
    blade.orbitAngleAng = divTrunc(1024 * n, maxInt(1, cap)) & ANGLE_MASK;
    blade.x = plane.x + fxMul(fxCos(blade.orbitAngleAng), radiusFx);
    blade.y = plane.y + fxMul(fxSin(blade.orbitAngleAng), radiusFx);
    blade.prevX = blade.x;
    blade.prevY = blade.y;
  }

  const partner = ctx.world.players[p.pilot === 0 ? 1 : 0];
  const partnerRange = prm.partnerRangeFx ?? 32_768;
  const partnerInRange =
    partner.active &&
    partner.status === 'Alive' &&
    fxWithinRadius(plane.x, plane.y, partner.x, partner.y, partnerRange);
  const partnerTarget = partnerInRange ? minInt(prm.partnerOrbitCount ?? 2, cap) : 0;

  let idx = 0;
  let assignedPartner = 0;
  for (const s of ctx.world.pools.playerShots) {
    const blade = s as V07ShotSlotView;
    if (!blade.active || blade.pilot !== p.pilot || blade.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
    // Assign alternating blades (indices 1, 3 -> 90°/270°) to the partner so both ships hold symmetric pairs.
    const giveToPartner = partnerTarget > 0 && assignedPartner < partnerTarget && ((idx & 1) === 1 || cap - idx <= partnerTarget - assignedPartner);
    if (giveToPartner) {
      blade.orbitCenterPilot = partner.pilot;
      assignedPartner += 1;
    } else {
      blade.orbitCenterPilot = ORBIT_CENTER.OWNER;
    }
    idx += 1;
  }
}

/* ------------------------------------------------------------------ */
/* Boss expectation (analytic, mirrors `fire` & wall-bank geometry)    */
/* ------------------------------------------------------------------ */

/**
 * Exact discrete-tick outbound + wall-bank + return expectation (bps) of one Chakram lane.
 * Steps the exact same integer sequence as `stepHomingAndRicochetShots` + `stepPlayerShots` at the
 * volley's actual launch speed so wall bounces, apex timing and return paths match live physics 1:1.
 */
function laneExpectationBps(
  x0: number,
  y0: number,
  angleAng: number,
  speedFx: number,
  radiusFx: number,
  rangeFx: number,
  bounces: number,
  geo: BossHitGeometry,
  reboundDir: -1 | 0 | 1 = 0,
): number {
  const actualSpeed = maxInt(1, speedFx);
  const fullTicks = divTrunc(rangeFx, actualSpeed);
  const remFx = rangeFx - fullTicks * actualSpeed;
  const totalTicks = fullTicks <= 0 ? 1 : remFx > 0 ? fullTicks + 1 : fullTicks;
  const hitR = radiusFx + geo.tr;
  let x = x0;
  let y = y0;
  let curAng = angleAng & ANGLE_MASK;
  const initStep = fullTicks <= 0 ? maxInt(1, rangeFx) : actualSpeed;
  let vx = fxMul(fxCos(curAng), initStep);
  let vy = fxMul(fxSin(curAng), initStep);
  let remBounces = bounces;

  for (let t = 0; t < totalTicks; t++) {
    if (remBounces > 0) {
      const left = x <= WALL_BANK_MARGIN_FX && vx < 0;
      const right = x >= PLAYFIELD_W_FX - WALL_BANK_MARGIN_FX && vx > 0;
      if (left || right) {
        x = left ? WALL_BANK_MARGIN_FX : PLAYFIELD_W_FX - WALL_BANK_MARGIN_FX;
        vx = -vx;
        remBounces -= 1;
        curAng = fxAtan2(vy, vx) & ANGLE_MASK;
      }
    }
    const nx = x + vx;
    const ny = y + vy;
    // Mirror `stepPlayerShots` 32 px offscreen cull BEFORE collision and return credit so non-bouncing outer
    // blades that exit offscreen never earn phantom return credit.
    if (
      nx < -SHOT_OFFSCREEN_MARGIN_FX ||
      nx > PLAYFIELD_W_FX + SHOT_OFFSCREEN_MARGIN_FX ||
      ny < -SHOT_OFFSCREEN_MARGIN_FX ||
      ny > PLAYFIELD_H_FX + SHOT_OFFSCREEN_MARGIN_FX
    ) {
      return 0;
    }
    if (fxSegmentHitsCircle(x, y, nx, ny, geo.tx, geo.ty, hitR)) return BPS_ONE;
    x = nx;
    y = ny;
    if (y <= CHAKRAM_APEX_TOP_Y_FX) break;
    if (fullTicks > 0 && remFx > 0 && t === fullTicks - 1) {
      vx = fxMul(fxCos(curAng), remFx);
      vy = fxMul(fxSin(curAng), remFx);
    }
  }

  if (reboundDir !== 0) {
    const rx = dravenReboundX(geo.cx, reboundDir);
    return fxSegmentHitsCircle(x, y, rx, geo.cy, geo.tx, geo.ty, hitR) ? CHAKRAM_RETURN_DMG_BPS : 0;
  }
  const rxPlus = dravenReboundX(geo.cx, 1);
  const rxMinus = dravenReboundX(geo.cx, -1);
  let hits = 0;
  if (fxSegmentHitsCircle(x, y, rxPlus, geo.cy, geo.tx, geo.ty, hitR)) hits += 1;
  if (fxSegmentHitsCircle(x, y, rxMinus, geo.cy, geo.tx, geo.ty, hitR)) hits += 1;
  return hits === 0 ? 0 : divTrunc(CHAKRAM_RETURN_DMG_BPS * hits, 2);
}

/* ------------------------------------------------------------------ */
/* WeaponBehaviorHandler                                               */
/* ------------------------------------------------------------------ */

export const CHAKRAM_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    resolveVolleyRanks(volley, p.upgradeMask);
    const regs = p.overhaulRegs;
    const tempoStacks = clampInt(regs[CHAKRAM_REG.TEMPO_STACKS]!, 0, CHAKRAM_TEMPO_MAX_STACKS);

    if (tempoStacks > 0) {
      volley.speedBps = maxInt(volley.speedBps, chakramTempoSpeedBps(tempoStacks));
      volley.cadenceBonusBps += chakramTempoCadenceBps(tempoStacks);
    }
    if (p.focused && volley.rank0 >= 1) {
      volley.coneBps = chakramParams(tables, FAMILY_FOCUS, 1).coneBps ?? 5_000;
    }
    if (volley.rank1 >= 2 && tempoStacks > 0) {
      volley.speedBps = maxInt(volley.speedBps, catchChainSpeedBps(tables, tempoStacks));
      volley.cadenceBonusBps += catchChainCadenceBps(tables, tempoStacks);
    }
    if (volley.rank1 >= 3) {
      volley.wallBounces = chakramParams(tables, FAMILY_FLIGHT, 3).wallBounces ?? 2;
    }
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    CHAKRAM_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);

    const regs = p.overhaulRegs;
    const rank0 = volley.rank0;
    const rank1 = volley.rank1;
    const tempoStacks = clampInt(regs[CHAKRAM_REG.TEMPO_STACKS]!, 0, CHAKRAM_TEMPO_MAX_STACKS);

    let isGuillotine = false;
    if (p.focused && rank0 >= 3) {
      const prm3 = chakramParams(ctx.tables, FAMILY_FOCUS, 3);
      const everyNth = maxInt(1, prm3.everyNth ?? 3);
      const nextCount = regs[CHAKRAM_REG.GUILLOTINE_COUNTER]! + 1;
      if (nextCount >= everyNth) {
        regs[CHAKRAM_REG.GUILLOTINE_COUNTER] = 0;
        isGuillotine = true;
      } else {
        regs[CHAKRAM_REG.GUILLOTINE_COUNTER] = nextCount;
      }
    }

    const skewAng =
      !p.focused && rank1 >= 1
        ? divTrunc(p.steerBps * (chakramParams(ctx.tables, FAMILY_FLIGHT, 1).steerMaxAng ?? 128), BPS_ONE)
        : 0;

    FIRE_MODS.tier = tierDef;
    FIRE_MODS.skewAng = skewAng;
    FIRE_MODS.variant = encodeVariant(skewAng, isGuillotine ? 1 : 0, tempoStacks);
    FIRE_MODS.sawlanceCond = fireSawlanceConditionBps(ctx.tables, p, rank0, isGuillotine);

    if (isGuillotine) {
      fireGuillotineVolley(ctx, p, tierDef, params, volley);
    } else {
      emitTierVolley(ctx, p, tierDef, params, volley, tagChakram);
    }

    FIRE_MODS.tier = null;
    FIRE_MODS.skewAng = 0;
    FIRE_MODS.variant = 0;
    FIRE_MODS.sawlanceCond = 0;
  },

  onShotHit(ctx, p, shot, enemy) {
    if (!isPrimaryDisc(shot)) return;
    if (enemy.bossPartId !== null && shot.returnPhase === 0) {
      enterApexHover(ctx, p, shot);
      return;
    }
    if (enemy.bossPartId === null && shot.firedFocused && ownedRank(shot.upgradeMask, FAMILY_FOCUS) >= 2) {
      const armorPen = chakramParams(ctx.tables, FAMILY_FOCUS, 2).armorPenBps ?? 4_000;
      ctx.shredArmor(enemy, armorPen);
    }
  },

  onShotKill() {
    // No Chakram card keys off kills.
  },

  onFuseTrigger() {
    return true;
  },

  onAnchorPulse(ctx, p, shot) {
    // AEGIS II Slipstream Wake: cut all destructible ordnance inside the vortex on every pulse.
    for (const b of ctx.world.pools.enemyBullets) {
      if (!b.active || b.ordnanceKind === 'none') continue;
      if (!fxWithinRadius(shot.x, shot.y, b.x, b.y, shot.anchorRadiusFx + b.radiusFx)) continue;
      ctx.cutOrdnance(p, b);
    }
  },

  stepOrbiters(ctx, p) {
    if (ownedRank(p.upgradeMask, FAMILY_ROLE) < 3) {
      syncOrStepPilotOrbiters(ctx, p, null);
      return;
    }
    const prm = chakramParams(ctx.tables, FAMILY_ROLE, 3);
    const tierDef = resolveTier(ctx.tables.weapons[p.weaponId], p.weaponLevel);
    const orbiterDmg = scaleBps(tierTotalDmgSub(tierDef), ORBIT_HIT_DAMAGE_BPS);
    syncOrStepPilotOrbiters(ctx, p, null, 0, prm, 0, 0, orbiterDmg);
  },

  stepPilot(ctx, p) {
    const regs = p.overhaulRegs;
    const curStacks = clampInt(regs[CHAKRAM_REG.TEMPO_STACKS]!, 0, CHAKRAM_TEMPO_MAX_STACKS);
    if (curStacks > 0) {
      if (regs[CHAKRAM_REG.CATCH_SURGE_TICKS]! > 0) {
        regs[CHAKRAM_REG.CATCH_SURGE_TICKS] = regs[CHAKRAM_REG.CATCH_SURGE_TICKS]! - 1;
      }
      if (regs[CHAKRAM_REG.CATCH_SURGE_TICKS]! <= 0) {
        const nextStacks = curStacks - 1;
        regs[CHAKRAM_REG.TEMPO_STACKS] = nextStacks;
        regs[CHAKRAM_REG.CATCH_SURGE_TICKS] = nextStacks > 0 ? CHAKRAM_TEMPO_DECAY_STEP_TICKS : 0;
      }
    } else if (regs[CHAKRAM_REG.CATCH_SURGE_TICKS]! > 0) {
      regs[CHAKRAM_REG.CATCH_SURGE_TICKS] = 0;
    }

    const plane = ctx.world.players[p.pilot];
    const alive = plane.active && plane.status === 'Alive';
    if (alive) {
      const dx = plane.x - plane.prevX;
      if (dx > 0) {
        plane.podAimAng[0] = 1;
        plane.podAimAng[1] = ctx.world.tick + 1;
      } else if (dx < 0) {
        plane.podAimAng[0] = -1;
        plane.podAimAng[1] = ctx.world.tick + 1;
      }
    }
    const partner = ctx.world.players[p.pilot === 0 ? 1 : 0];
    const partnerAlive = partner.active && partner.status === 'Alive';
    const tables = ctx.tables;

    // Two-phase boomerang flight & kinetic_catch (base weapon + Overhaul upgrades; runs even when upgradeMask === 0).
    for (const s of ctx.world.pools.playerShots) {
      const shot = s as V07ShotSlotView;
      if (!isOwnChakramDisc(shot, p.pilot)) continue;

      const shotRank0 = ownedRank(shot.upgradeMask, FAMILY_FOCUS);
      const shotRank1 = ownedRank(shot.upgradeMask, FAMILY_FLIGHT);
      const shotRank2 = ownedRank(shot.upgradeMask, FAMILY_ROLE);

      if (shot.returnPhase === 0) {
        if (shot.vx === 0 && shot.vy === 0) {
          // Final outbound segment already cleared Step 7 collision on the prior tick; enter apex hover now.
          enterApexHover(ctx, p, shot, true);
        } else {
          shot.apexTicks -= 1;
          if (shot.apexTicks <= 0 || shot.y <= CHAKRAM_APEX_TOP_Y_FX) {
            // Stop at apex while keeping returnPhase === 0 through this tick's Step 7 collision pass so
            // targets at the exact apex tip receive 45% outbound + preserved return budget.
            shot.apexTicks = 0;
            shot.fuseTriggerRadiusFx = 0;
            shot.vx = 0;
            shot.vy = 0;
          } else if (shot.apexTicks === 1 && shot.fuseTriggerRadiusFx > 0) {
            // Clip the final outbound step to exact remaining range so higher Tempo/Catch Chain speed never
            // loses reach by flooring `rangeFx / actualSpeedFx`.
            const remFx = shot.fuseTriggerRadiusFx;
            shot.fuseTriggerRadiusFx = 0;
            shot.vx = fxMul(fxCos(shot.angleAng), remFx);
            shot.vy = fxMul(fxSin(shot.angleAng), remFx);
          }
        }
      } else if (shot.returnPhase === 1) {
        shot.vx = 0;
        shot.vy = 0;
        if (shot.firedFocused && shotRank0 >= 2 && shot.apexTicks > 0) {
          const sawPrm = chakramParams(tables, FAMILY_FOCUS, 2);
          const period = maxInt(1, sawPrm.periodTicks ?? 5);
          if (shot.apexTicks % period === 0) {
            const sawRadius = shot.radiusFx + APEX_SAW_EXTRA_RADIUS_FX;
            const sawDmg = scaleBps(shot.damageSub, APEX_SAW_TICK_DMG_BPS);
            const shredBps = sawPrm.armorPenBps ?? 4_000;
            let sawHits = 0;
            for (const e of ctx.world.pools.enemies) {
              if (!isNonBossTarget(e)) continue;
              if (!fxWithinRadius(shot.x, shot.y, e.x, e.y, sawRadius + e.radiusFx)) continue;
              if (ctx.damageEnemy(p, e, sawDmg, 'splash') > 0) {
                ctx.shredArmor(e, shredBps);
                sawHits += 1;
              }
            }
            if (sawHits > 0) {
              shot.pierceRemaining = minInt(shot.pierceRemaining, 98);
              ctx.emitProc(p, 'apex_saw', shot.x, shot.y);
            }
          }
        }
        shot.apexTicks -= 1;
        if (shot.apexTicks <= 0) {
          shot.returnPhase = 2;
          shot.apexTicks = 0;
          shot.hitUids.length = 0;
          aimDravenRebound(shot, plane, ctx.world.tick, computeReturnSpeedFx(tables, shot));
        }
      } else {
        // Phase 2: Return sweep (NEVER steers toward enemies). `apexTicks` counts return ticks elapsed.
        shot.apexTicks += 1;
        if (shotRank2 >= 1) {
          const reflectDmg = scaleBps(shot.damageSub, BLADE_PARRY_REFLECT_DMG_BPS);
          for (const b of ctx.world.pools.enemyBullets) {
            if (!b.active || b.ordnanceKind === 'none') continue;
            if (!fxWithinRadius(shot.x, shot.y, b.x, b.y, shot.radiusFx + b.radiusFx + BLADE_PARRY_PAD_FX)) continue;
            const reflected = ctx.reflectOrdnance(p, b, reflectDmg);
            if (reflected === null && b.active) ctx.cutOrdnance(p, b);
            shot.pierceRemaining = minInt(shot.pierceRemaining, 98);
          }
        }

        if (shot.fuseTriggerRadiusFx !== 0) {
          if (!alive || !fxWithinRadius(shot.x, shot.y, plane.x, plane.y, CHAKRAM_CATCH_RADIUS_FX)) {
            shot.fuseTriggerRadiusFx = 0;
          }
        }
        const catchEligible = shot.apexTicks >= CHAKRAM_MIN_RETURN_CATCH_TICKS && shot.fuseTriggerRadiusFx === 0;
        const madeContact = shot.pierceRemaining < 99;
        const core = isCoreDisc(shot);

        // AEGIS Rank III Wingmate Relay: pay once per disc as it passes an Alive partner, and let the
        // disc keep flying home to its owner so co-op positioning never loses return damage (D-077).
        if (
          catchEligible &&
          shotRank2 >= 3 &&
          partnerAlive &&
          shot.orbitCenterPilot !== CHAKRAM_RELAYED_MARK &&
          fxWithinRadius(shot.x, shot.y, partner.x, partner.y, CHAKRAM_CATCH_RADIUS_FX)
        ) {
          shot.orbitCenterPilot = CHAKRAM_RELAYED_MARK;
          triggerKineticCatch(ctx, p, plane, partner, madeContact, core);
        }

        // Base Kinetic Catch by own Alive pilot.
        if (catchEligible && alive && fxWithinRadius(shot.x, shot.y, plane.x, plane.y, CHAKRAM_CATCH_RADIUS_FX)) {
          triggerKineticCatch(ctx, p, plane, null, madeContact, core);
          shot.active = false;
          continue;
        }

        // Missed disc: sailing past any playfield border uncaught drops Kinetic Tempo (-1 stack for core blades).
        if (
          shot.y > PLAYFIELD_H_FX + CHAKRAM_MISS_EDGE_FX ||
          shot.y < -CHAKRAM_MISS_EDGE_FX ||
          shot.x < -CHAKRAM_MISS_EDGE_FX ||
          shot.x > PLAYFIELD_W_FX + CHAKRAM_MISS_EDGE_FX
        ) {
          handleMissedDisc(ctx, p, plane, shot);
          shot.active = false;
          continue;
        }

        // One-pass return steering: base weapon is 100% pure ballistic (0 Ang/t); Curve Pull (SLINGSHOT I) adds
        // gentle upper-half arc ONLY while strictly above the commit line (`plane.y - 52 px`) and flying downward,
        // curving toward the pilot's wall-safe Draven rebound pocket (preserving zero-turret discipline).
        if (alive && shot.vy > 0 && shot.y < plane.y - CHAKRAM_RETURN_COMMIT_DY_FX) {
          const turnBonus = shotRank1 >= 1 ? (chakramParams(tables, FAMILY_FLIGHT, 1).turnRateBonusAng ?? 4) : 0;
          const turnRate = CHAKRAM_BASE_RETURN_TURN_ANG + turnBonus;
          if (turnRate > 0) {
            const curveDir: -1 | 0 | 1 =
              p.steerBps > 0
                ? 1
                : p.steerBps < 0
                  ? -1
                  : shot.orbitAngVelAng > 0
                    ? 1
                    : shot.orbitAngVelAng < 0
                      ? -1
                      : 0;
            const targetX = curveDir !== 0 ? dravenReboundX(plane.x, curveDir) : plane.x;
            const desiredAng =
              targetX !== shot.x || plane.y !== shot.y
                ? fxAtan2(plane.y - shot.y, targetX - shot.x) & ANGLE_MASK
                : shot.angleAng;
            const steppedAng = stepAngleToward(shot.angleAng, desiredAng, turnRate);
            if (fxSin(steppedAng) > 0) {
              shot.angleAng = steppedAng;
            }
          }
          const returnSpeed = computeReturnSpeedFx(tables, shot);
          shot.vx = fxMul(fxCos(shot.angleAng), returnSpeed);
          shot.vy = fxMul(fxSin(shot.angleAng), returnSpeed);
        }
      }
    }

    // Overhaul role per-tick systems.
    const rankRole = ownedRank(p.upgradeMask, FAMILY_ROLE);
    if (rankRole >= 2 && pilotFights(plane)) {
      stepWakeSlowFields(ctx, p);
    }
    if (rankRole >= 3) {
      stepRelayOrbitersSetup(ctx, p, plane);
    }
  },

  onGraze() {
    // No Chakram card keys off grazes.
  },

  onBomb() {
    // No Chakram card keys off bombs.
  },

  hitDamageSub(ctx, _p, shot, e, dmgSub) {
    if (!isPrimaryDisc(shot)) return dmgSub;
    let dmg: number;
    if (shot.returnPhase === 0) {
      dmg = scaleBps(dmgSub, CHAKRAM_OUTBOUND_DMG_BPS);
    } else if (shot.shotClass === CHAKRAM_GUILLOTINE_CLASS) {
      dmg = scaleBps(dmgSub, CHAKRAM_GUILLOTINE_RETURN_DMG_BPS);
    } else {
      dmg = scaleBps(dmgSub, CHAKRAM_RETURN_DMG_BPS);
    }

    // Base Kinetic Tempo damage bonus (`1.00×..1.25×` across 0..5 stacks, stamped at fire time for bare & Overhauls alike).
    const tempoStacks = decodeTempoStacks(shot.orbitAngleAng);
    if (tempoStacks > 0) {
      dmg = scaleBps(dmg, chakramTempoDamageBps(tempoStacks));
    }

    if (e.bossPartId === null && ownedRank(shot.upgradeMask, FAMILY_FLIGHT) >= 3) {
      const prm3 = chakramParams(ctx.tables, FAMILY_FLIGHT, 3);
      const wallBounces = prm3.wallBounces ?? 2;
      if (shot.ricochetRemaining < wallBounces) {
        dmg = scaleBps(dmg, prm3.bounceDamageBps ?? 13_500);
      }
    }
    return dmg;
  },

  bossConditionBps(ctx, _p, shot) {
    if (!isPrimaryDisc(shot)) return BPS_ONE;
    const tables = ctx.tables;
    const mask = shot.upgradeMask;
    const sw0 = familySwingBps(tables, mask, FAMILY_FOCUS);
    const sw1 = familySwingBps(tables, mask, FAMILY_FLIGHT);
    const total = sw0 + sw1;
    if (total <= 0) return BPS_ONE;

    const variant = shot.orbitAngleAng;
    let sawlanceCond = 0;
    if (sw0 > 0 && shot.firedFocused) {
      const rank0 = ownedRank(mask, FAMILY_FOCUS);
      if (rank0 <= 2 || shot.shotClass === CHAKRAM_GUILLOTINE_CLASS || decodeGuillotineBit(variant)) {
        sawlanceCond = BPS_ONE;
      } else {
        sawlanceCond = clampInt(shot.conditionBps, 0, BPS_ONE);
      }
    }

    let slingshotCond = 0;
    if (sw1 > 0) {
      const rank1 = ownedRank(mask, FAMILY_FLIGHT);
      const tempoStacks = rank1 >= 2 ? decodeTempoStacks(variant) : 0;
      const chainCond = tempoStacks > 0 ? divTrunc(tempoStacks * BPS_ONE, CHAKRAM_TEMPO_MAX_STACKS) : 0;
      let bounced = false;
      if (rank1 >= 3) {
        const wallBounces = chakramParams(tables, FAMILY_FLIGHT, 3).wallBounces ?? 2;
        bounced = shot.ricochetRemaining < wallBounces;
      }
      slingshotCond = bounced ? BPS_ONE : chainCond;
    }

    return divTrunc(sw0 * sawlanceCond + sw1 * slingshotCond, total);
  },

  bossVolleyVariant(shot) {
    return isPrimaryDisc(shot) ? shot.orbitAngleAng : 0;
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo, focused, shotClass, variant) {
    const v = variant ?? 0;
    const rank0 = mask === 0 ? 0 : ownedRank(mask, FAMILY_FOCUS);
    const rank1 = mask === 0 ? 0 : ownedRank(mask, FAMILY_FLIGHT);
    const tempoStacks = decodeTempoStacks(v);
    const speedBps =
      mask === 0
        ? chakramTempoSpeedBps(tempoStacks)
        : maxInt(
            chakramTempoSpeedBps(tempoStacks),
            rank1 >= 2 ? catchChainSpeedBps(tables, tempoStacks) : BPS_ONE,
          );
    const isGuillotine = focused && rank0 >= 3 && (shotClass === CHAKRAM_GUILLOTINE_CLASS || decodeGuillotineBit(v));
    const skewAng = !focused && rank1 >= 1 ? decodeSkewAng(v) : 0;
    const coneBps = focused && rank0 >= 1 ? (chakramParams(tables, FAMILY_FOCUS, 1).coneBps ?? 5_000) : BPS_ONE;
    const bounces = rank1 >= 3 ? (chakramParams(tables, FAMILY_FLIGHT, 3).wallBounces ?? 2) : 0;

    const reboundDir: -1 | 0 | 1 = skewAng > 0 ? 1 : skewAng < 0 ? -1 : 0;

    let e = 0;
    if (isGuillotine) {
      const prm3 = chakramParams(tables, FAMILY_FOCUS, 3);
      const centre = tierDef.emitters[0]!;
      let coreDmgSub = 0;
      for (const em of tierDef.emitters) {
        if ((em.shotClass ?? 1) <= 1) coreDmgSub += em.damageSub * em.count;
      }
      const glaiveRange = prm3.rangeFx ?? 79_360;
      const glaiveSpeed = maxInt(1, scaleBps(centre.speedFx, speedBps));
      const gx0 = geo.cx;
      const gy0 = geo.cy - centre.muzzleOffsetFx;
      const gHitBps = laneExpectationBps(gx0, gy0, ANGLE_UP, glaiveSpeed, CHAKRAM_GUILLOTINE_RADIUS_FX, glaiveRange, bounces, geo, reboundDir);
      if (gHitBps === BPS_ONE) {
        e += scaleBps(coreDmgSub, CHAKRAM_OUTBOUND_DMG_BPS + CHAKRAM_GUILLOTINE_RETURN_DMG_BPS) * BPS_ONE;
      } else if (gHitBps > 0) {
        e += divTrunc(scaleBps(coreDmgSub, CHAKRAM_GUILLOTINE_RETURN_DMG_BPS) * gHitBps, CHAKRAM_RETURN_DMG_BPS) * BPS_ONE;
      }

      for (const em of tierDef.emitters) {
        if ((em.shotClass ?? 1) <= 1) continue;
        const spreadAng = scaleBps(em.spreadAng, coneBps);
        const speedFx = maxInt(1, scaleBps(em.speedFx, speedBps));
        const x0 = geo.cx + (em.offsetXFx ?? 0);
        const y0 = geo.cy - em.muzzleOffsetFx;
        for (let i = 0; i < em.count; i++) {
          const ang = (ANGLE_UP + fanOffset(spreadAng, em.count, i)) & ANGLE_MASK;
          const hitBps = laneExpectationBps(x0, y0, ang, speedFx, em.hitboxRadiusFx, em.rangeFx, bounces, geo, reboundDir);
          if (hitBps > 0) e += em.damageSub * hitBps;
        }
      }
    } else {
      for (const em of tierDef.emitters) {
        const spreadAng = scaleBps(em.spreadAng, coneBps);
        const speedFx = maxInt(1, scaleBps(em.speedFx, speedBps));
        const x0 = geo.cx + (em.offsetXFx ?? 0);
        const y0 = geo.cy - em.muzzleOffsetFx;
        for (let i = 0; i < em.count; i++) {
          const offset = fanOffset(spreadAng, em.count, i);
          const lean = skewAng !== 0 ? curvePullLeanAng(tierDef, em, offset, skewAng) : 0;
          const ang = (ANGLE_UP + offset + lean) & ANGLE_MASK;
          const hitBps = laneExpectationBps(x0, y0, ang, speedFx, em.hitboxRadiusFx, em.rangeFx, bounces, geo, reboundDir);
          if (hitBps > 0) e += em.damageSub * hitBps;
        }
      }
    }

    // Account for Catch Chain's relative cadence gain OVER base Kinetic Tempo so boss calibration stays exact at every stack level.
    if (rank1 >= 2 && tempoStacks > 0) {
      const baseCad = BPS_ONE + chakramTempoCadenceBps(tempoStacks);
      const chainCad = catchChainCadenceBps(tables, tempoStacks);
      e = divTrunc(e * (baseCad + chainCad), baseCad);
    }
    return e;
  },
};
