/**
 * Step motion & enemy AI: player-shot flight (with the Shark Fire hard
 * leading-edge clamp), non-boss enemy paths and attacks, enemy bullet /
 * destructible-ordnance flight and hazard countdowns.
 */
import type { SplineStepDef } from '@content/flightPaths';
import type { ContentRegistry, EnemyAttackDef, EnemyAttackPattern, EnemyDef, EnemyEmitterDef, EnemyPathKind } from '@content/types';
import {
  BOSS_HULL_SOURCE_UID,
  BPS_ONE,
  ENEMY_BULLET_SLOW_FX,
  FX_SCALE,
  MIN_TELEGRAPH_TICKS_T5,
  PLAYFIELD_H_FX,
  PLAYFIELD_H_PX,
  PLAYFIELD_W_FX,
  SEEKER_ACQUIRE_MARGIN_FX,
  SEEKER_MIN_ACQUIRE_Y_FX,
} from '@sim/constants';
import {
  ANGLE_DOWN,
  absInt,
  clampInt,
  divTrunc,
  fxAimVelocity,
  fxAtan2,
  fxCos,
  fxDistSq,
  fxHypot,
  fxMul,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { pushEvent } from '../state/events';
import { allocEnemyBullet, enemyIntangible, freeSlot, slowFieldScaleAt, type EnemyBulletSlot, type EnemySlot, type HazardSlot } from '../state/pools';
import type { PlayerState, WorldState } from '../state/world';
import { pushActiveSlowFields } from './actives';
import { clearSlowFields, jamTimerAdvances } from './overhaulCore';
import { applySplineStep, recordFormationEscape, resolveSplinePath, splineBaseSpeedFx } from './timeline';
import { ACE_AMBUSH_DASH_MULT_FX, ACE_AMBUSH_EXIT_MIN_FX, ACE_LOOP_MIN_SPEED_FX } from './spawnLeadIn';
import { liveFenceEndpoint, segmentHitsSolidWall, trophyThermalSlowActive, trophyThermalSlowBpsAt } from './stageMechanics';
import { threatRankDef } from './threat';
import {
  ANCHOR_STATE,
  FAMILY_FLIGHT,
  ownedRank,
  SHOT_BEHAVIOR,
  WEAPON_BEHAVIORS,
  seekerInstantRelock,
  seekerSteerSpeedFx,
  seekerTerminalSnapAng,
  stepPilotOverhaulShots,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type WeaponBehaviorHandler,
} from './weapons/index';

type ExtendedEnemyPathKind = EnemyPathKind | 'rail' | 'strafe_h' | 'ace_loop' | 'ace_ambush' | 'sea_drift';
type ExtendedEnemyAttackPattern = EnemyAttackPattern | 'beam' | 'rail_line';

interface EnemyShutterDef {
  readonly openTicks: number;
  readonly closedTicks: number;
}

interface ExtendedEnemyDef extends EnemyDef {
  readonly shutter?: EnemyShutterDef;
}

interface ExtendedEnemyAttackDef extends Omit<EnemyAttackDef, 'pattern'> {
  readonly pattern: ExtendedEnemyAttackPattern;
  readonly beamLengthFx?: number;
  readonly telegraphTicks?: number;
  readonly durationTicks?: number;
}

const SHOT_OFFSCREEN_MARGIN_FX = 8_192;
const HOMING_SHOT_OFFSCREEN_MARGIN_FX = 16_384; // 64 px for wide Macross homing loops
const BULLET_OFFSCREEN_MARGIN_FX = 4_096;
const ENEMY_BOTTOM_MARGIN_FX = 10_240;
const ENEMY_SIDE_MARGIN_FX = 10_240;
const ENEMY_TOP_MARGIN_FX = 10_240;
/** v0.8 R1: a large unit is culled only once its whole visible box is this far past the edge (2 px). */
const ENEMY_CULL_CLEAR_FX = 512;
/** Enemies spawning just above the top edge must not be culled before entering. */
const ENEMY_OFFSCREEN_MIN_AGE_TICKS = 60;
/** Rear-ambush splines climb in from below the bottom edge; a climber is never culled there inside this window. */
const SPLINE_BOTTOM_CLIMB_GRACE_TICKS = 180;

/** `sine`: +-30 px around the spawn column, 128-tick period. */
const SINE_AMPLITUDE_FX = 7_680;
const SINE_MARGIN_FX = 3_072;
/** `dive`: homing window, then straight down. */
const DIVE_HOMING_TICKS = 45;
const DIVE_HOMING_ACCEL_MAX_FX = 12;
const DIVE_HOMING_LEAD_TICKS = 90;
const DIVE_GRAVITY_FX = 6;
/** `hover_then_leave`: park at 80 px for 4 s (7 s for supply balloons), then accelerate back off the top. */
const HOVER_Y_FX = 20_480;
const HOVER_TICKS = 240;
export const SUPPLY_HOVER_TICKS = 420;
const HOVER_LEAVE_ACCEL_FX = 16;
const HOVER_LEAVE_MAX_SPEED_FX = 1_536;

function isSupplyBalloon(id: string | null): boolean {
  return id === 'enemy_red_blimp' || id === 'enemy_retrofit_zeppelin';
}
/** `strafe_h`: descend to 96 px (or per-slot `stateParam` lane), sweep horizontally for 4 s, then depart. */
export const STRAFE_Y_FX = 24_576;
const STRAFE_MARGIN_FX = 4_096;
const STRAFE_DURATION_TICKS = 240;
const STRAFE_EXIT_SPEED_FX = 512;
/** `ace_loop`: dive in for 45 t, execute a C1-continuous 128 t loop, then break away. */
const ACE_LOOP_ENTRY_TICKS = 45;
const ACE_LOOP_DURATION_TICKS = 128;
/** `ace_ambush`: rapid 30 t dash-in, 120 t weave hold, sharp flank breakaway. */
const ACE_AMBUSH_DASH_TICKS = 30;
const ACE_AMBUSH_HOLD_END_TICKS = 150;
const ACE_AMBUSH_WEAVE_SPEED_FX = 256;
/** `sea_drift`: gentle +-12 px ocean swell around spawn column, 256 t period. */
const SEA_DRIFT_AMPLITUDE_FX = 3_072;
/** Elite mini-boss mid-screen cruise/brake hold on `sea_drift` / `rail` (390 t across y ≈ 96..136 px). */
const MINIBOSS_HOLD_START_Y_FX = 96 * FX_SCALE;
const MINIBOSS_HOLD_END_Y_FX = 136 * FX_SCALE;
const MINIBOSS_HOLD_TICKS = 390;
const MINIBOSS_HOLD_CREEP_VY_FX = 26;
/** Defense-in-depth cap for radial mortar detonation bursts. */
const MAX_MORTAR_BURST_ORBS = 32;

/** Capsule beam defaults (overridden by optional `beamLengthFx` / `telegraphTicks` / `durationTicks`). */
export const DEFAULT_BEAM_LENGTH_FX = 24_576; // 96 px
export const DEFAULT_BEAM_TELEGRAPH_TICKS = 30;
export const DEFAULT_RAIL_TELEGRAPH_TICKS = 45;
export const DEFAULT_STATIC_BEAM_DURATION_TICKS = 45;
const MIN_RAIL_BEAM_LENGTH_FX = 16_384; // 64 px
/** v0.4 Origin-Readability Law: non-boss beam emitters must lie inside [8 px, PLAYFIELD_H_PX - 16 px]. */
const BEAM_MIN_Y_FX = 8 * FX_SCALE;
const BEAM_MAX_Y_FX = (PLAYFIELD_H_PX - 16) * FX_SCALE;
const MORTAR_BURST_ORB_RADIUS_FX = 512;
const MORTAR_BURST_ORB_DAMAGE_SUB = 100;

const ENEMY_BULLET_MAX_AGE_TICKS = 600;
/** `spiral`: the ring rotates by this many Angle1024 units per tick. */
const SPIRAL_ANG_PER_TICK = 5;
const ANGLE_MASK = 1023;
/** While any active on-screen `enemy_radar_spire` stands, escort cooldowns shrink to 83.33% (~+20% fire cadence). */
const RADAR_SPIRE_COOLDOWN_BPS = 8_333;
const RADAR_SPIRE_ONSCREEN_TOP_FX = -4_096;

function isBeamAttackDef(attack: EnemyAttackDef): boolean {
  const pattern = attack.pattern as ExtendedEnemyAttackPattern;
  return pattern === 'beam' || pattern === 'rail_line' || attack.isBeam === true;
}

/**
 * Cancels every active or telegraphing beam bound to `uid` (as primary or secondary source),
 * emitting `'beam_cancelled'` on the exact same tick so zero orphaned beams ever survive.
 */
export function cancelBeamsForSource(world: WorldState, uid: number): number {
  const bullets = world.pools.enemyBullets;
  let cancelled = 0;
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i] as EnemyBulletSlot;
    if (!b.active || !b.isBeam) continue;
    if (b.sourceEnemyUid === uid || (b.secondarySourceEnemyUid >= 0 && b.secondarySourceEnemyUid === uid)) {
      const ev = pushEvent(world.events, 'beam_cancelled', world.tick);
      if (ev !== null) {
        ev.xFx = b.x;
        ev.yFx = b.y;
        ev.value = b.uid;
      }
      freeSlot(bullets, i);
      cancelled += 1;
    }
  }
  return cancelled;
}

/** True iff enemy `uid` currently owns at least one active or telegraphing beam. */
export function enemyOwnsLiveBeam(world: WorldState, uid: number): boolean {
  const bullets = world.pools.enemyBullets;
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i] as EnemyBulletSlot;
    if (b.active && b.isBeam && (b.sourceEnemyUid === uid || b.secondarySourceEnemyUid === uid)) {
      return true;
    }
  }
  return false;
}

/** Estimates the enemy's `ageTicks` at which it begins exiting or crosses the bottom beam gate. */
function estimateEnemyExitTick(world: WorldState, e: EnemySlot): number {
  const path = e.path as ExtendedEnemyPathKind;
  switch (path) {
    case 'hover_then_leave':
      return isSupplyBalloon(e.enemyId) ? SUPPLY_HOVER_TICKS : HOVER_TICKS;
    case 'strafe_h':
      return STRAFE_DURATION_TICKS;
    case 'ace_loop':
      return ACE_LOOP_ENTRY_TICKS + ACE_LOOP_DURATION_TICKS;
    case 'ace_ambush':
      return ACE_AMBUSH_HOLD_END_TICKS;
    case 'scroll_ground': {
      const spd = world.timeline.scrollSpeedFx;
      return spd > 0 ? e.ageTicks + divTrunc(maxInt(0, BEAM_MAX_Y_FX - e.y), spd) : e.ageTicks + 1_000;
    }
    case 'rail': {
      const spd = world.timeline.scrollSpeedFx + e.vy;
      const holdRem = e.isMiniBoss ? maxInt(0, MINIBOSS_HOLD_TICKS - e.stateParam) : 0;
      return spd > 0 ? e.ageTicks + holdRem + divTrunc(maxInt(0, BEAM_MAX_Y_FX - e.y), spd) : e.ageTicks + 1_000;
    }
    case 'sea_drift': {
      const spd = world.timeline.scrollSpeedFx + divTrunc(e.vy, 2);
      const holdRem = e.isMiniBoss ? maxInt(0, MINIBOSS_HOLD_TICKS - e.stateParam) : 0;
      return spd > 0 ? e.ageTicks + holdRem + divTrunc(maxInt(0, BEAM_MAX_Y_FX - e.y), spd) : e.ageTicks + 1_000;
    }
    default:
      return e.vy > 0 ? e.ageTicks + divTrunc(maxInt(0, BEAM_MAX_Y_FX - e.y), e.vy) : e.ageTicks + 1_000;
  }
}

/** Authored beam telegraph, or the rail / beam default. */
export function attackBaseTelegraphTicks(attack: EnemyAttackDef): number {
  const ext = attack as ExtendedEnemyAttackDef;
  if (ext.telegraphTicks !== undefined && ext.telegraphTicks >= 0) return ext.telegraphTicks;
  return ext.pattern === 'rail_line' ? DEFAULT_RAIL_TELEGRAPH_TICKS : DEFAULT_BEAM_TELEGRAPH_TICKS;
}

/**
 * D-084 T5: from `attack.threatTelegraph.fromThreatRank` (default 5) the telegraph tightens by `bps`, never
 * below `MIN_TELEGRAPH_TICKS_T5` (24). Attacks without `threatTelegraph` keep their authored telegraph.
 */
export function resolveAttackTelegraphTicks(world: WorldState, attack: EnemyAttackDef, baseTicks: number): number {
  const tighten = attack.threatTelegraph;
  if (tighten === undefined || world.rules.threatRank < (tighten.fromThreatRank ?? 5)) return baseTicks;
  return maxInt(MIN_TELEGRAPH_TICKS_T5, scaleBps(maxInt(0, baseTicks), tighten.bps));
}

/**
 * Populates `isBeam`, `lengthFx`, `telegraphTicks` and `logicalBeamId` for beam / rail_line attacks.
 * `telegraphTicks` defaults to the authored / default telegraph (callers pass the Threat-resolved value).
 */
export function populateBeamFields(b: EnemyBulletSlot, attack: EnemyAttackDef, telegraphTicks?: number): boolean {
  const ext = attack as ExtendedEnemyAttackDef;
  const isRail = ext.pattern === 'rail_line';
  const isBeam = isRail || ext.pattern === 'beam' || attack.isBeam === true;
  if (!isBeam) {
    b.isBeam = false;
    b.lengthFx = 0;
    b.telegraphTicks = 0;
    b.logicalBeamId = -1;
    return false;
  }
  b.isBeam = true;
  b.logicalBeamId = b.uid;
  if (telegraphTicks === undefined) telegraphTicks = attackBaseTelegraphTicks(attack);
  if (ext.beamLengthFx !== undefined && ext.beamLengthFx > 0) {
    b.lengthFx = ext.beamLengthFx;
  } else if (isRail) {
    b.lengthFx = minInt(PLAYFIELD_H_FX, maxInt(MIN_RAIL_BEAM_LENGTH_FX, attack.rangeFx));
  } else {
    b.lengthFx = attack.rangeFx > 0 ? minInt(attack.rangeFx, DEFAULT_BEAM_LENGTH_FX) : DEFAULT_BEAM_LENGTH_FX;
  }
  b.telegraphTicks = telegraphTicks;
  return true;
}

/** Max lifetime in ticks for an emitted beam (moving vs. stationary sustained). */
export function computeBeamMaxAgeTicks(attack: EnemyAttackDef, speedFx: number, lengthFx: number): number {
  const ext = attack as ExtendedEnemyAttackDef;
  if (ext.durationTicks !== undefined && ext.durationTicks > 0) return ext.durationTicks;
  if (speedFx > 0) return maxInt(1, divTrunc(attack.rangeFx + lengthFx, speedFx));
  return DEFAULT_STATIC_BEAM_DURATION_TICKS;
}

function nearestAlivePilot(world: WorldState, x: number, y: number): PlayerState | null {
  let best: PlayerState | null = null;
  let bestDistSq = 0;
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    const dx = p.x - x;
    const dy = p.y - y;
    const distSq = dx * dx + dy * dy;
    if (best === null || distSq < bestDistSq) {
      best = p;
      bestDistSq = distSq;
    }
  }
  return best;
}

/**
 * Refit v2 decoy seam: aim point for a non-boss, non-boss-add `'aimed'` volley. Starts at `target` and switches to
 * the nearest live Phantom Echo (`echoTicks > 0` on an Alive pilot) when one is closer to the muzzle than `target`.
 * Writes `DECOY_AIM` (module scratch: zero allocation).
 */
const DECOY_AIM = { x: 0, y: 0 };
function resolveAimPoint(world: WorldState, originX: number, originY: number, target: PlayerState, decoyEligible: boolean): void {
  DECOY_AIM.x = target.x;
  DECOY_AIM.y = target.y;
  if (!decoyEligible) return;
  let bestDistSq = fxDistSq(target.x - originX, target.y - originY);
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive' || p.echoTicks <= 0) continue;
    const distSq = fxDistSq(p.echoX - originX, p.echoY - originY);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      DECOY_AIM.x = p.echoX;
      DECOY_AIM.y = p.echoY;
    }
  }
}

/** Player pilot steering a seeker: on-screen acquisition + Angle1024 homing with launch coast, terminal snap and MACROSS instant relock. */
function isCoreArmoredForSeeker(world: WorldState, e: EnemySlot): boolean {
  return e.bossPartId !== null && world.boss.coreUids.includes(e.uid) && e.coreArmoredAtTickStart;
}

/** On-screen acquisition only: never spawn-camp foes still above the top edge or hugging the playfield border. */
function isEligibleSeekerTarget(world: WorldState, e: EnemySlot, shot: V07ShotSlotView): boolean {
  // A piercing missile must drop a held lock and skip that foe on every subsequent acquisition.
  if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e) || shot.hitUids.includes(e.uid)) return false;
  if (
    e.y < SEEKER_MIN_ACQUIRE_Y_FX ||
    e.x < SEEKER_ACQUIRE_MARGIN_FX ||
    e.x > PLAYFIELD_W_FX - SEEKER_ACQUIRE_MARGIN_FX ||
    e.y > PLAYFIELD_H_FX - SEEKER_ACQUIRE_MARGIN_FX
  ) {
    return false;
  }
  if (e.bossPartId === null) return e.shutterOpen;
  if (shot.isShrapnel) return false;
  // Smart boss targeting: skip cores armored by surviving hardpoints in their armorGroup.
  if (world.boss.coreUids.includes(e.uid)) return !isCoreArmoredForSeeker(world, e);
  return e.shutterOpen;
}

/** Active stances cover both directional armor and reflectors. A relay itself is fair game. */
function preferredSeekerTarget(e: EnemySlot): boolean {
  return e.shieldedByUid < 0 && e.stanceTicks <= 0 && e.armorBps < 5_000;
}

/**
 * Selects a deterministic homing target for `wpn_seeker` without allocating a candidate array:
 *  - Skips boss cores with `coreArmoredAtTickStart === true` while group hardpoints live.
 *  - When multiple unarmored boss cores live (S4 Twin-Hull), prefers the lowest-HP unarmored core.
 *  - Round-robins deterministically across on-screen eligible foes (zero FOCUS nose-axis override).
 */
function findSeekerTarget(world: WorldState, rrIndex: number, shot: V07ShotSlotView): EnemySlot | null {
  const enemies = world.pools.enemies;
  let eligibleCount = 0;
  let preferredCount = 0;
  let hasBoss = false;
  let unarmoredCoreCount = 0;
  let lowestCore: EnemySlot | null = null;
  // Pass 1: size the eligible pool and resolve the Twin-Hull smart pick.
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]!;
    if (!isEligibleSeekerTarget(world, e, shot)) continue;
    eligibleCount += 1;
    if (e.bossPartId !== null) hasBoss = true;
    else if (preferredSeekerTarget(e)) preferredCount += 1;
    if (e.bossPartId !== null && world.boss.coreUids.includes(e.uid)) {
      unarmoredCoreCount += 1;
      if (lowestCore === null || e.hpSub < lowestCore.hpSub || (e.hpSub === lowestCore.hpSub && e.uid < lowestCore.uid)) {
        lowestCore = e;
      }
    }
  }
  if (eligibleCount === 0) return null;
  if (unarmoredCoreCount >= 2 && lowestCore !== null) return lowestCore;
  // Pass 2: walk the pool again to the round-robin ordinal (no allocation, identical pick).
  // Preserve the entire pool for boss fights and for waves with no exposed target.
  const prefer = !hasBoss && preferredCount > 0 && preferredCount < eligibleCount;
  const count = prefer ? preferredCount : eligibleCount;
  const pick = ((rrIndex % count) + count) % count;
  let ordinal = 0;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]!;
    if (!isEligibleSeekerTarget(world, e, shot)) continue;
    if (prefer && !preferredSeekerTarget(e)) continue;
    if (ordinal === pick) return e;
    ordinal += 1;
  }
  return null;
}

function findEligibleSeekerByUid(world: WorldState, shot: V07ShotSlotView): EnemySlot | null {
  const uid = shot.homingTargetUid;
  if (uid < 0) return null;
  for (const e of world.pools.enemies) {
    if (e.uid === uid) return isEligibleSeekerTarget(world, e, shot) ? e : null;
  }
  return null;
}

const SEEKER_RETARGET_TICKS = 4;
/** Wall-bank margin for RICOCHET wall reflection (4 px). */
const WALL_BANK_MARGIN_FX = 1_024;

/**
 * Deterministic Angle1024 angular steering for homing shots + wall-bank reflection (`ricochetRemaining > 0`).
 * Freshly launched primaries fly straight along their fan angle for the launch coast (`retargetTimerTicks`
 * counts it down: 8t, 5t with High-Agility Salvo); retargeting and steering only engage once it elapses.
 * Missile speed is preserved (the current velocity magnitude).
 */
function stepHomingAndRicochetShots(world: WorldState): void {
  for (const shot of world.pools.playerShots) {
    if (!shot.active) continue;

    if (shot.ricochetRemaining > 0) {
      const left = shot.x <= WALL_BANK_MARGIN_FX && shot.vx < 0;
      const right = shot.x >= PLAYFIELD_W_FX - WALL_BANK_MARGIN_FX && shot.vx > 0;
      if (left || right) {
        shot.x = left ? WALL_BANK_MARGIN_FX : PLAYFIELD_W_FX - WALL_BANK_MARGIN_FX;
        if (shot.weaponId === 'wpn_spread' && ownedRank(shot.upgradeMask, FAMILY_FLIGHT) >= 2) shot.pierceRemaining += 1;
        shot.vx = -shot.vx;
        shot.ricochetRemaining -= 1;
        shot.angleAng = fxAtan2(shot.vy, shot.vx) & ANGLE_MASK;
      }
    }

    if (shot.turnRateAng <= 0) continue;
    if (shot.retargetTimerTicks > 0) shot.retargetTimerTicks -= 1;

    const owner = world.players[shot.pilot];
    const instantRelock = seekerInstantRelock(shot.upgradeMask);
    let target = findEligibleSeekerByUid(world, shot);
    // MACROSS instant relock fires only when a held lock is lost (target killed / left the field); a missile that
    // never locked still flies its launch coast, so stationary boss parts see the bare-tier arc.
    const needRetarget = shot.retargetTimerTicks <= 0 || (instantRelock && target === null && shot.homingTargetUid >= 0);
    if (needRetarget) {
      shot.retargetTimerTicks = SEEKER_RETARGET_TICKS;
      if (target === null) {
        const rr = owner.seekerRrIndex;
        target = findSeekerTarget(world, rr, shot);
        owner.seekerRrIndex = rr + 1;
        shot.homingTargetUid = target !== null ? target.uid : -1;
      }
    }

    if (target === null) continue;
    const desiredAng = fxAtan2(target.y - shot.y, target.x - shot.x) & ANGLE_MASK;
    let diff = (desiredAng - shot.angleAng) & ANGLE_MASK;
    if (diff >= 512) diff -= 1024;
    // Bare tier: flat +12 from age 16; Overhaul tier missiles escalate it (no endless orbits) — see `seekerTerminalSnapAng`.
    const terminalSnap = seekerTerminalSnapAng(shot.genDepth === 0 && !shot.isShrapnel ? shot.upgradeMask : 0, shot.ageTicks);
    const effectiveTurnRate = shot.turnRateAng + terminalSnap;
    const step = clampInt(diff, -effectiveTurnRate, effectiveTurnRate);
    shot.angleAng = (shot.angleAng + step) & ANGLE_MASK;
    const speedFx = seekerSteerSpeedFx(shot.upgradeMask, shot.vx, shot.vy);
    shot.vx = fxMul(fxCos(shot.angleAng), speedFx);
    shot.vy = fxMul(fxSin(shot.angleAng), speedFx);
  }
}

/**
 * Single movement owner for player shots: N1 fuses + N2 planted anchors advance first (trigger-before-free),
 * then flying `STANDARD` / `FUSE` / `ANCHOR` shots move and cull, then each pilot's N3 orbiters take their
 * one orbit step (`SHOT_BEHAVIOR.ORBIT` is never moved here). Same-tick children (`spawnedTick === tick`)
 * are activated by the collision pass, not here.
 */
function stepPlayerShots(world: WorldState, ctx: V07ShotEmitterContext): void {
  const shots = world.pools.playerShots;
  for (const p of world.players) {
    // The orbiter rule (below) for planted anchors: a downed, benched or eliminated pilot's anchors retire before
    // they pulse, so nothing built on them (slag JAM, Firewall links, a Solar Flare sun) fights on alone.
    if (!pilotFights(p)) despawnPilotAnchors(world, p.pilot);
    if (!p.active) continue;
    stepPilotOverhaulShots(ctx, p, WEAPON_BEHAVIORS[p.weaponId]);
  }
  stepHomingAndRicochetShots(world);
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i] as V07ShotSlotView;
    if (!shot.active) continue;
    if (shot.shotBehavior === SHOT_BEHAVIOR.ORBIT) continue;
    if (shot.shotBehavior === SHOT_BEHAVIOR.ANCHOR && shot.anchorState === ANCHOR_STATE.PLANTED) continue;
    shot.prevX = shot.x;
    shot.prevY = shot.y;
    shot.x += shot.vx;
    shot.y += shot.vy;
    shot.ageTicks += 1;
    if (shot.hardRangeCapFx > 0) {
      const minAllowedY = shot.originY - shot.hardRangeCapFx + shot.radiusFx;
      // Pin the plume's leading edge exactly at the cap for one collision pass, then let it expire.
      if (shot.y <= minAllowedY) {
        shot.y = minAllowedY;
        shot.ageTicks = maxInt(shot.ageTicks, shot.maxAgeTicks);
      }
    }
    const cullMargin = shot.turnRateAng > 0 ? HOMING_SHOT_OFFSCREEN_MARGIN_FX : SHOT_OFFSCREEN_MARGIN_FX;
    if (
      shot.ageTicks > shot.maxAgeTicks ||
      shot.x < -cullMargin ||
      shot.x > PLAYFIELD_W_FX + cullMargin ||
      shot.y < -cullMargin ||
      shot.y > PLAYFIELD_H_FX + cullMargin
    ) {
      freeSlot(shots, i);
    }
  }
  // Refit v2 per-tick card hook (slow fields, Focus charges, nodes) before orbiters, enemy motion and bullets.
  for (const p of world.players) {
    if (!p.active) continue;
    WEAPON_BEHAVIORS[p.weaponId].stepPilot(ctx, p);
  }
  for (const p of world.players) {
    // A downed, benched or eliminated pilot loses every orbiter: they never fight on alone. The 3-tick deathbomb
    // window keeps them, so a pilot who deathbombs out of a hit keeps their ring.
    if (!pilotFights(p)) {
      despawnPilotOrbiters(world, p.pilot);
      continue;
    }
    const handler: WeaponBehaviorHandler = WEAPON_BEHAVIORS[p.weaponId];
    handler.stepOrbiters(ctx, p);
  }
}

/** True while `p` can keep orbiters and planted anchors: active and Alive, or inside the 3-tick deathbomb window. */
function pilotFights(p: Readonly<PlayerState>): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb');
}

/** Retires every planted `SHOT_BEHAVIOR.ANCHOR` shot of `pilot`. */
function despawnPilotAnchors(world: WorldState, pilot: 0 | 1): void {
  for (const s of world.pools.playerShots) {
    const shot = s as V07ShotSlotView;
    if (shot.active && shot.pilot === pilot && shot.shotBehavior === SHOT_BEHAVIOR.ANCHOR && shot.anchorState === ANCHOR_STATE.PLANTED) shot.active = false;
  }
}

/** Retires every live `SHOT_BEHAVIOR.ORBIT` shot of `pilot`. */
function despawnPilotOrbiters(world: WorldState, pilot: 0 | 1): void {
  for (const s of world.pools.playerShots) {
    const shot = s as V07ShotSlotView;
    if (shot.active && shot.pilot === pilot && shot.shotBehavior === SHOT_BEHAVIOR.ORBIT) shot.active = false;
  }
}

/**
 * Integer piecewise spline: each leg flies an exact `Angle1024` heading for `durationTicks`, holds still on
 * `pause` and gates weapons through `splineFireActive`. Past the last leg the unit keeps flying along it so
 * it exits the field cleanly.
 */
function stepSplinePath(world: WorldState, registry: ContentRegistry, e: EnemySlot, def: EnemyDef | undefined): void {
  const steps = resolveSplinePath(registry, world.timeline.sectorId, e.splinePathKey)?.steps;
  const baseSpeedFx = splineBaseSpeedFx(def);
  let step: SplineStepDef | undefined;
  if (steps !== undefined && steps.length > 0) {
    const lastIdx = steps.length - 1;
    if (e.splineStepIdx < lastIdx && e.splineStepTicks >= maxInt(1, steps[e.splineStepIdx]!.durationTicks)) {
      e.splineStepIdx += 1;
      e.splineStepTicks = 0;
    }
    const current = steps[e.splineStepIdx]!;
    step = current;
    // A final leg that parks (`pause`, or a zero/negative `speedBps`) would hover forever once its authored
    // duration is spent: resume along its heading at the host's cruise speed so the unit always leaves the field.
    if (
      e.splineStepIdx === lastIdx &&
      e.splineStepTicks >= maxInt(1, current.durationTicks) &&
      (current.pause === true || (current.speedBps !== undefined && current.speedBps <= 0))
    ) {
      step =
        current.fireActive === undefined
          ? { angle1024: current.angle1024, durationTicks: current.durationTicks }
          : { angle1024: current.angle1024, durationTicks: current.durationTicks, fireActive: current.fireActive };
    }
  }
  applySplineStep(e, baseSpeedFx, step);
  e.splineStepTicks += 1;
  e.x += e.vx;
  e.y += e.vy;
}

function stepEnemyPath(world: WorldState, registry: ContentRegistry, e: EnemySlot, def: EnemyDef | undefined): void {
  const path = e.path as ExtendedEnemyPathKind;
  const holdingBeam = enemyOwnsLiveBeam(world, e.uid);
  switch (path) {
    case 'spline':
      stepSplinePath(world, registry, e, def);
      break;
    case 'scroll_ground':
      e.y += world.timeline.scrollSpeedFx;
      e.x += e.vx;
      break;
    case 'straight':
    case 'fly_through':
      e.y += e.vy;
      e.x += e.vx;
      break;
    case 'sine':
      e.y += e.vy;
      e.x = clampInt(
        e.spawnX + fxMul(fxSin((e.ageTicks * 8) & ANGLE_MASK), SINE_AMPLITUDE_FX),
        SINE_MARGIN_FX,
        PLAYFIELD_W_FX - SINE_MARGIN_FX,
      );
      break;
    case 'dive': {
      if (e.ageTicks < DIVE_HOMING_TICKS) {
        const target = nearestAlivePilot(world, e.x, e.y);
        if (target !== null) e.vx += clampInt(divTrunc(target.x - e.x, DIVE_HOMING_LEAD_TICKS), -DIVE_HOMING_ACCEL_MAX_FX, DIVE_HOMING_ACCEL_MAX_FX);
        e.vy += DIVE_GRAVITY_FX;
      } else {
        e.vx = divTrunc(e.vx, 2);
      }
      e.x += e.vx;
      e.y += e.vy;
      break;
    }
    case 'hover_then_leave': {
      if (holdingBeam) {
        // Origin-Readability Law: defer exit climb and brake gently while owning a live/telegraphing beam.
        e.vx = divTrunc(e.vx, 2);
        e.vy = 0;
        e.y = clampInt(e.y, BEAM_MIN_Y_FX, BEAM_MAX_Y_FX);
      } else if (e.ageTicks >= (isSupplyBalloon(e.enemyId) ? SUPPLY_HOVER_TICKS : HOVER_TICKS)) {
        e.vy = maxInt(e.vy - HOVER_LEAVE_ACCEL_FX, -HOVER_LEAVE_MAX_SPEED_FX);
        e.y += e.vy;
      } else if (e.y < HOVER_Y_FX) {
        e.y = minInt(e.y + e.vy, HOVER_Y_FX);
      } else {
        e.vy = 0;
      }
      break;
    }
    case 'rail':
      // Locked strictly to the spawned track column while rolling relative to terrain scroll;
      // elite rail mini-bosses smoothly brake and hold mid-screen (~96..136 px) for a ~12 s kill window.
      e.x = e.spawnX;
      if (e.isMiniBoss && e.y >= MINIBOSS_HOLD_START_Y_FX && e.stateParam < MINIBOSS_HOLD_TICKS) {
        e.stateParam += 1;
        e.y = minInt(MINIBOSS_HOLD_END_Y_FX, e.y + MINIBOSS_HOLD_CREEP_VY_FX);
      } else {
        e.y += world.timeline.scrollSpeedFx + e.vy;
      }
      break;
    case 'strafe_h': {
      if (holdingBeam) {
        // Origin-Readability Law: defer exit climb and gently brake/hover while firing a beam.
        e.vx = divTrunc(e.vx, 2);
        if (absInt(e.vx) < 16) e.vx = 0;
        e.x = clampInt(e.x + e.vx, STRAFE_MARGIN_FX, PLAYFIELD_W_FX - STRAFE_MARGIN_FX);
        e.y = clampInt(e.y, BEAM_MIN_Y_FX, BEAM_MAX_Y_FX);
        break;
      }
      if (e.ageTicks >= STRAFE_DURATION_TICKS) {
        e.y -= STRAFE_EXIT_SPEED_FX;
        break;
      }
      const strafeTargetY = e.stateParam > 0 ? e.stateParam : STRAFE_Y_FX;
      if (e.y < strafeTargetY) {
        e.y = minInt(e.y + maxInt(1, absInt(e.vy)), strafeTargetY);
      } else {
        const cruiseSpeed = maxInt(256, absInt(e.vy));
        const stepX =
          absInt(e.vx) >= 64 ? e.vx : e.x < divTrunc(PLAYFIELD_W_FX, 2) ? cruiseSpeed : -cruiseSpeed;
        e.vx = stepX;
        e.x += stepX;
        if (e.x <= STRAFE_MARGIN_FX) {
          e.x = STRAFE_MARGIN_FX;
          e.vx = absInt(stepX);
        } else if (e.x >= PLAYFIELD_W_FX - STRAFE_MARGIN_FX) {
          e.x = PLAYFIELD_W_FX - STRAFE_MARGIN_FX;
          e.vx = -absInt(stepX);
        }
      }
      break;
    }
    case 'ace_loop': {
      const dir = e.spawnX < divTrunc(PLAYFIELD_W_FX, 2) ? 1 : -1;
      const baseSpeed = maxInt(ACE_LOOP_MIN_SPEED_FX, absInt(e.vy));
      if (e.ageTicks <= ACE_LOOP_ENTRY_TICKS) {
        e.y += baseSpeed;
      } else if (e.ageTicks <= ACE_LOOP_ENTRY_TICKS + ACE_LOOP_DURATION_TICKS) {
        const t = e.ageTicks - ACE_LOOP_ENTRY_TICKS;
        const ang = (t * 8) & ANGLE_MASK;
        e.vx = dir * fxMul(fxSin(ang), baseSpeed);
        e.x = clampInt(e.x + e.vx, SINE_MARGIN_FX, PLAYFIELD_W_FX - SINE_MARGIN_FX);
        e.y += fxMul(fxCos(ang), baseSpeed);
      } else if (holdingBeam) {
        e.vx = divTrunc(e.vx, 2);
        e.x = clampInt(e.x + e.vx, SINE_MARGIN_FX, PLAYFIELD_W_FX - SINE_MARGIN_FX);
        e.y = clampInt(e.y, BEAM_MIN_Y_FX, BEAM_MAX_Y_FX);
      } else {
        e.vx = dir * divTrunc(baseSpeed, 2);
        e.x += e.vx;
        e.y += baseSpeed;
      }
      break;
    }
    case 'ace_ambush': {
      const baseSpeed = maxInt(ACE_AMBUSH_EXIT_MIN_FX, absInt(e.vy));
      if (e.ageTicks <= ACE_AMBUSH_DASH_TICKS) {
        e.x = clampInt(e.x + e.vx, SINE_MARGIN_FX, PLAYFIELD_W_FX - SINE_MARGIN_FX);
        e.y += fxMul(baseSpeed, ACE_AMBUSH_DASH_MULT_FX);
      } else if (e.ageTicks <= ACE_AMBUSH_HOLD_END_TICKS || holdingBeam) {
        e.x = clampInt(
          e.x + fxMul(fxSin((e.ageTicks * 16) & ANGLE_MASK), ACE_AMBUSH_WEAVE_SPEED_FX),
          SINE_MARGIN_FX,
          PLAYFIELD_W_FX - SINE_MARGIN_FX,
        );
        if (holdingBeam) e.y = clampInt(e.y, BEAM_MIN_Y_FX, BEAM_MAX_Y_FX);
      } else {
        const outDir = e.x < divTrunc(PLAYFIELD_W_FX, 2) ? -1 : 1;
        e.vx = outDir * baseSpeed;
        e.x += e.vx;
        e.y += divTrunc(baseSpeed, 2);
      }
      break;
    }
    case 'sea_drift':
      // Elite naval mini-bosses smoothly brake and cruise mid-screen (~96..136 px) for a ~12 s kill window.
      if (e.isMiniBoss && e.y >= MINIBOSS_HOLD_START_Y_FX && e.stateParam < MINIBOSS_HOLD_TICKS) {
        e.stateParam += 1;
        e.y = minInt(MINIBOSS_HOLD_END_Y_FX, e.y + MINIBOSS_HOLD_CREEP_VY_FX);
      } else {
        e.y += world.timeline.scrollSpeedFx + divTrunc(e.vy, 2);
      }
      e.x = clampInt(
        e.spawnX + fxMul(fxSin((e.ageTicks * 4) & ANGLE_MASK), SEA_DRIFT_AMPLITUDE_FX),
        SINE_MARGIN_FX,
        PLAYFIELD_W_FX - SINE_MARGIN_FX,
      );
      break;
  }
}

function stepEnemyShutter(world: WorldState, e: EnemySlot, def: EnemyDef): void {
  const shutter = (def as ExtendedEnemyDef).shutter;
  if (shutter === undefined) return;
  const wasOpen = e.shutterOpen;
  if (e.stateParam <= 0) {
    e.shutterOpen = shutter.closedTicks <= 0;
    e.stateParam = e.shutterOpen ? maxInt(1, shutter.openTicks) : maxInt(1, shutter.closedTicks);
  } else {
    e.stateParam -= 1;
    if (e.stateParam <= 0) {
      e.shutterOpen = !e.shutterOpen;
      e.stateParam = e.shutterOpen ? maxInt(1, shutter.openTicks) : maxInt(1, shutter.closedTicks);
    }
  }
  if (wasOpen && !e.shutterOpen) {
    cancelBeamsForSource(world, e.uid);
  }
}

/**
 * Off-screen cull. The 40 px margins grow for v0.8 art so a large unit leaves only once its whole visible box
 * (`EnemyDef.visHalfWFx/visHalfHFx`, sprite plus shadow) is past the edge: no pop-out (re-freeze R1).
 */
function isEnemyOffscreen(e: EnemySlot, def: EnemyDef | undefined): boolean {
  const sideMargin = def?.visHalfWFx === undefined ? ENEMY_SIDE_MARGIN_FX : maxInt(ENEMY_SIDE_MARGIN_FX, def.visHalfWFx + ENEMY_CULL_CLEAR_FX);
  const vMargin = def?.visHalfHFx === undefined ? 0 : def.visHalfHFx + ENEMY_CULL_CLEAR_FX;
  if (e.y > PLAYFIELD_H_FX + maxInt(ENEMY_BOTTOM_MARGIN_FX, vMargin)) {
    if (e.path !== 'spline') return true;
    // A spline spawning below the bottom edge (rear ambush) gets the same entry grace as a top spawn, and keeps
    // it while it is still climbing inward; the bounded window guarantees an eventual cull.
    return e.ageTicks > ENEMY_OFFSCREEN_MIN_AGE_TICKS && !(e.vy < 0 && e.ageTicks <= SPLINE_BOTTOM_CLIMB_GRACE_TICKS);
  }
  return (
    e.ageTicks > ENEMY_OFFSCREEN_MIN_AGE_TICKS &&
    (e.x < -sideMargin || e.x > PLAYFIELD_W_FX + sideMargin || e.y < -maxInt(ENEMY_TOP_MARGIN_FX, vMargin))
  );
}

function hasActiveRadarSpire(world: WorldState): boolean {
  const enemies = world.pools.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i] as EnemySlot;
    if (
      e.active &&
      e.bossPartId === null &&
      e.leadInTicks === 0 &&
      e.enemyId === 'enemy_radar_spire' &&
      e.hpSub > 0 &&
      e.y >= RADAR_SPIRE_ONSCREEN_TOP_FX &&
      e.y <= PLAYFIELD_H_FX
    ) {
      return true;
    }
  }
  return false;
}

function enemyAttackCooldownTicks(
  world: WorldState,
  registry: ContentRegistry,
  e: EnemySlot,
  baseCooldownTicks: number,
  radarBoostActive: boolean,
): number {
  let cd = baseCooldownTicks;
  const threatCdBps = threatRankDef(registry, world.rules.threatRank).attackCooldownBps;
  if (threatCdBps !== BPS_ONE) cd = scaleBps(cd, threatCdBps);
  if (radarBoostActive && e.enemyId !== 'enemy_radar_spire') {
    cd = scaleBps(cd, RADAR_SPIRE_COOLDOWN_BPS);
  }
  return maxInt(1, cd);
}

// Module-level zero-GC scratch buffers for link-fence firing (reset at the start of each stepEnemies call).
const READY_FENCE_SOURCE: EnemySlot[] = [];
const READY_FENCE_ATTACK: EnemyAttackDef[] = [];
const READY_FENCE_INDEX: number[] = [];
let readyFenceCount = 0;

function pushReadyFence(source: EnemySlot, attack: EnemyAttackDef, index: number): void {
  READY_FENCE_SOURCE[readyFenceCount] = source;
  READY_FENCE_ATTACK[readyFenceCount] = attack;
  READY_FENCE_INDEX[readyFenceCount] = index;
  readyFenceCount += 1;
}

function hasReadyFenceSource(target: EnemySlot): boolean {
  for (let i = 0; i < readyFenceCount; i++) {
    if (READY_FENCE_SOURCE[i] === target) return true;
  }
  return false;
}

function stepEnemyAttacks(
  world: WorldState,
  e: EnemySlot,
  attacks: readonly EnemyAttackDef[],
  registry: ContentRegistry,
  radarBoostActive: boolean,
): void {
  const onScreen = e.x >= 0 && e.x <= PLAYFIELD_W_FX && e.y >= 0 && e.y <= PLAYFIELD_H_FX;
  // Spline legs authored `fireActive: false` park every timer at 1 so the volley fires on the first live-leg tick.
  const fireGated = e.path === 'spline' && !e.splineFireActive;
  // Refit v2 JAM: a jammed hull's attack clock runs at `jamScaleBps` (0 = frozen); beams already firing finish.
  if (!jamTimerAdvances(world, e)) return;
  for (let i = 0; i < attacks.length; i++) {
    const timer = e.attackTimers[i];
    if (timer === undefined) continue;
    const attack = attacks[i]!;
    // D-084 T4: a phase-exclusive attack never fires (and its clock never runs) below its Threat Rank.
    if (attack.minThreatRank !== undefined && world.rules.threatRank < attack.minThreatRank) continue;
    const next = timer - 1;
    if (next > 0) {
      e.attackTimers[i] = next;
      continue;
    }
    // Resolve fences after both endpoints move and run their attack clocks, regardless of pool order.
    if (attack.linkFence === true) {
      e.attackTimers[i] = 1;
      if (onScreen && !fireGated && e.linkPartnerEnemyUid >= 0) pushReadyFence(e, attack, i);
      continue;
    }
    // Origin-Readability Law: block ALL non-boss attacks outside [0, PLAYFIELD_W_FX] x [0, PLAYFIELD_H_FX].
    if (!onScreen || fireGated) {
      e.attackTimers[i] = 1;
      continue;
    }
    if (isBeamAttackDef(attack)) {
      // Beams additionally require y in [8 px, PLAYFIELD_H_PX - 16 px] and sufficient lifetime before exit.
      if (e.y < BEAM_MIN_Y_FX) {
        e.attackTimers[i] = 1;
        continue;
      }
      if (e.y > BEAM_MAX_Y_FX) {
        e.attackTimers[i] = enemyAttackCooldownTicks(world, registry, e, attack.cooldownTicks, radarBoostActive);
        continue;
      }
      const ext = attack as ExtendedEnemyAttackDef;
      const isRail = ext.pattern === 'rail_line';
      const telegraph = resolveAttackTelegraphTicks(world, attack, attackBaseTelegraphTicks(attack));
      const lengthFx =
        ext.beamLengthFx !== undefined && ext.beamLengthFx > 0
          ? ext.beamLengthFx
          : isRail
            ? minInt(PLAYFIELD_H_FX, maxInt(MIN_RAIL_BEAM_LENGTH_FX, attack.rangeFx))
            : attack.rangeFx > 0
              ? minInt(attack.rangeFx, DEFAULT_BEAM_LENGTH_FX)
              : DEFAULT_BEAM_LENGTH_FX;
      const duration = computeBeamMaxAgeTicks(attack, attack.bulletSpeedFx, lengthFx);
      const exitTick = estimateEnemyExitTick(world, e);
      if (e.ageTicks + telegraph + duration >= exitTick) {
        e.attackTimers[i] = enemyAttackCooldownTicks(world, registry, e, attack.cooldownTicks, radarBoostActive);
        continue;
      }
    }
    e.attackTimers[i] = enemyAttackCooldownTicks(world, registry, e, attack.cooldownTicks, radarBoostActive);
    // v0.8 R1/R2/R2.1: multi-turret hulls fire from drawn muzzles, not mid-deck.
    // When `emitters.length === bulletCount` (> 1), bullet `i` uses `emitters[i]` on the same volley
    // (symmetric twin-wing beams on `enemy_glacier_gunship`); otherwise volleys alternate through the emitters.
    const emitters = attack.emitters;
    if (emitters !== undefined && emitters.length > 1 && emitters.length === attack.bulletCount) {
      spawnEnemyAttack(world, e.uid, e.x, e.y, attack, false, registry, e.isBossAdd, 0, 0, emitters);
    } else {
      let originX = e.x;
      let originY = e.y;
      let bindOffsetXFx = 0;
      let bindOffsetYFx = 0;
      if (emitters !== undefined && emitters.length > 0) {
        const bit = 1 << i;
        const em = emitters[emitters.length > 1 && (e.emitterFlipMask & bit) !== 0 ? 1 : 0]!;
        if (emitters.length > 1) e.emitterFlipMask ^= bit;
        const mx = e.x + em.xFx;
        const my = e.y + em.yFx;
        // Origin-Readability Law: a muzzle still past the field edge falls back to the (on-screen) hull centre.
        if (mx >= 0 && mx <= PLAYFIELD_W_FX && my >= 0 && my <= PLAYFIELD_H_FX) {
          originX = mx;
          originY = my;
          bindOffsetXFx = em.xFx;
          bindOffsetYFx = em.yFx;
        }
      }
      spawnEnemyAttack(world, e.uid, originX, originY, attack, false, registry, e.isBossAdd, bindOffsetXFx, bindOffsetYFx);
    }
  }
}

/** An active hull at zero HP still owns its mounts until Step 9 settles the kill cascade. */
function findActiveEnemy(world: WorldState, uid: number): EnemySlot | null {
  if (uid < 0) return null;
  const enemies = world.pools.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const slot = enemies[i] as EnemySlot;
    if (slot.active && slot.uid === uid) return slot;
  }
  return null;
}

function stepEnemies(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  const radarBoostActive = hasActiveRadarSpire(world);
  readyFenceCount = 0;
  // Pass 1 — free flyers: motion, off-screen culling (with formation-escape accounting) and attacks. Every hull
  // has moved (or left the field) before any of its mounts looks at it.
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i] as EnemySlot;
    if (!e.active || e.bossPartId !== null || e.parentEnemyUid >= 0) continue;
    if (e.leadInTicks > 0) {
      // v0.8 R1 spawn lead-in: slide in from off-screen; everything else waits for the authored spawn tick.
      // Keep the final slide intangible through Steps 6–9. Step 3 clears it on entry.
      if (e.leadInTicks > 1) e.leadInTicks -= 1;
      e.x += e.leadInDxFx;
      e.y += e.leadInDyFx;
      continue;
    }
    const def = e.enemyId === null ? undefined : registry.enemies[e.enemyId];
    e.ageTicks += 1;
    stepEnemyPath(world, registry, e, def);
    if (e.hpSub > 0 && isEnemyOffscreen(e, def)) {
      cancelBeamsForSource(world, e.uid);
      // A formation member that escapes alive resolves without a kill, disqualifying its Squadron-Wipe Bonus.
      if (e.formationId > 0) recordFormationEscape(world.timeline, e.formationId);
      freeSlot(enemies, i);
      continue;
    }
    if (def !== undefined) {
      stepEnemyShutter(world, e, def);
      // A unit already killed this tick (Step-5 arcs, fields, puffs, orbiters) moves but never fires; Step 9 settles it.
      // Core V2: a submerged (breach-cycle) unit never fires while intangible.
      if (e.shutterOpen && e.hpSub > 0 && !enemyIntangible(e)) {
        stepEnemyAttacks(world, e, def.attacks, registry, radarBoostActive);
      }
    }
  }
  // Pass 2 — linked mounts: welded to the hull's post-motion position with zero lag (whatever the pool slot order),
  // and retired on the very tick their hull leaves the field without firing past it.
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i] as EnemySlot;
    if (!e.active || e.bossPartId !== null || e.parentEnemyUid < 0) continue;
    // Orphaned mount: it leaves the field with its hull, without payout (the kill cascade paid any destroy).
    const parent = findActiveEnemy(world, e.parentEnemyUid);
    if (parent === null) {
      cancelBeamsForSource(world, e.uid);
      freeSlot(enemies, i);
      continue;
    }
    e.x = parent.x + e.mountOffsetXFx;
    e.y = parent.y + e.mountOffsetYFx;
    e.vx = parent.vx;
    e.vy = parent.vy;
    e.leadInTicks = parent.leadInTicks;
    if (e.leadInTicks > 0 || parent.hpSub <= 0) continue;
    e.ageTicks += 1;
    const def = e.enemyId === null ? undefined : registry.enemies[e.enemyId];
    if (def !== undefined) {
      stepEnemyShutter(world, e, def);
      // A unit already killed this tick (Step-5 arcs, fields, puffs, orbiters) moves but never fires; Step 9 settles it.
      if (e.shutterOpen && e.hpSub > 0 && !enemyIntangible(e)) {
        stepEnemyAttacks(world, e, def.attacks, registry, radarBoostActive);
      }
    }
  }
  for (let f = 0; f < readyFenceCount; f++) {
    const source = READY_FENCE_SOURCE[f]!;
    const attack = READY_FENCE_ATTACK[f]!;
    const index = READY_FENCE_INDEX[f]!;
    const partner = findActiveEnemy(world, source.linkPartnerEnemyUid);
    if (partner === null || !liveFenceEndpoint(partner)) continue;
    source.attackTimers[index] = enemyAttackCooldownTicks(world, registry, source, attack.cooldownTicks, radarBoostActive);
    // Both clocks consume a mutual volley. Only defer to a lower uid that actually reached its firing tick.
    const reciprocal = partner.linkPartnerEnemyUid === source.uid;
    if (reciprocal && partner.uid < source.uid && hasReadyFenceSource(partner)) continue;
    spawnLinkFenceBeam(world, source, partner, attack);
  }
  readyFenceCount = 0;
}

/**
 * Core V2 Linked Fence beam: a dual-source capsule from `e` to its live `partner`. `syncBoundBossBeams` keeps it
 * tracking both endpoints and `cancelBeamsForSource` snaps it the tick either endpoint dies.
 */
function spawnLinkFenceBeam(world: WorldState, e: EnemySlot, partner: EnemySlot, attack: EnemyAttackDef): void {
  // Staggered clocks (e.g. after JAM) can come due while the same pair is still charging or live.
  for (const b of world.pools.enemyBullets) {
    if (!b.active || !b.isBeam) continue;
    if (b.sourceEnemyUid === e.uid && b.secondarySourceEnemyUid === partner.uid) return;
    if (b.sourceEnemyUid === partner.uid && b.secondarySourceEnemyUid === e.uid) return;
  }
  const index = allocEnemyBullet(world);
  if (index === -1) return;
  const b = world.pools.enemyBullets[index] as EnemyBulletSlot;
  const dx = partner.x - e.x;
  const dy = partner.y - e.y;
  b.x = e.x;
  b.y = e.y;
  b.spawnXFx = e.x;
  b.spawnYFx = e.y;
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = attack.bulletRadiusFx;
  b.lengthFx = maxInt(256, fxHypot(dx, dy));
  b.angleAng = fxAtan2(dy, dx) & ANGLE_MASK;
  b.damageSub = attack.bulletDamageSub;
  b.shape = attack.bulletShape;
  b.grazeEligible = attack.grazeEligible;
  b.ordnanceKind = 'none';
  b.sourceEnemyUid = e.uid;
  b.secondarySourceEnemyUid = partner.uid;
  b.isBoss = false;
  b.isBeam = true;
  b.logicalBeamId = b.uid;
  b.telegraphTicks = resolveAttackTelegraphTicks(world, attack, attackBaseTelegraphTicks(attack));
  b.bindToSource = true;
  b.bindOffsetXFx = 0;
  b.bindOffsetYFx = 0;
  b.beamAngVelAng = 0;
  b.brakeAfterTicks = 0;
  b.friendlyFire = attack.friendlyFire === true;
  // Bound beams expire after the inclusive max age. The final warning tick exposes age zero to collisions,
  // whereas an instant fence advances to age one on spawn.
  b.maxAgeTicks = computeBeamMaxAgeTicks(attack, 0, b.lengthFx) - (b.telegraphTicks > 0 ? 1 : 0);
  const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
  if (cue !== null) {
    cue.kind = 'beam_charge';
    cue.xFx = e.x;
    cue.yFx = e.y;
  }
}


function patternOffset(attack: EnemyAttackDef, i: number): number {
  const count = attack.bulletCount;
  const pattern = attack.pattern as ExtendedEnemyAttackPattern;
  switch (pattern) {
    case 'radial':
      return i * divTrunc(attack.spreadAng, maxInt(1, count));
    case 'spiral':
      return i * attack.spreadAng;
    case 'aimed':
    case 'curtain':
    case 'beam':
    case 'rail_line':
      return count <= 1 ? 0 : divTrunc(attack.spreadAng * (2 * i - (count - 1)), 2 * (count - 1));
  }
}

/**
 * Fires one volley of `attack` from (`originX`, `originY`) toward the nearest alive
 * pilot; does nothing when no pilot is within `attack.rangeFx`. Boss and boss-add spirals
 * clock off encounter-relative `world.boss.elapsedTicks` for exact Boss Practice parity.
 */
export function spawnEnemyAttack(
  world: WorldState,
  sourceUid: number,
  originX: number,
  originY: number,
  attack: EnemyAttackDef,
  isBoss: boolean,
  registry: ContentRegistry,
  isBossAdd = false,
  bindOffsetXFx = 0,
  bindOffsetYFx = 0,
  pairedEmitters?: readonly EnemyEmitterDef[],
): void {
  // Defense-in-depth Origin-Readability Law gate: zero off-screen bullet/ordnance/beam spawns.
  if (originX < 0 || originX > PLAYFIELD_W_FX || originY < 0 || originY > PLAYFIELD_H_FX) return;
  if (!isBoss && isBeamAttackDef(attack) && (originY < BEAM_MIN_Y_FX || originY > BEAM_MAX_Y_FX)) return;

  const target = nearestAlivePilot(world, originX, originY);
  if (target === null || !fxWithinRadius(originX, originY, target.x, target.y, attack.rangeFx)) return;
  const pattern = attack.pattern as ExtendedEnemyAttackPattern;
  resolveAimPoint(world, originX, originY, target, pattern === 'aimed' && !isBoss && !isBossAdd);
  const aimX = DECOY_AIM.x;
  const aimY = DECOY_AIM.y;
  let baseAng = fxAtan2(aimY - originY, aimX - originX);
  if (pattern === 'curtain' || pattern === 'rail_line') baseAng = ANGLE_DOWN;
  else if (pattern === 'spiral') {
    const spiralTick = isBoss || isBossAdd ? world.boss.elapsedTicks : world.tick;
    const angPerTick = attack.spiralAngPerTick ?? SPIRAL_ANG_PER_TICK;
    const dir = attack.spiralDir ?? 1;
    baseAng = (spiralTick * angPerTick * dir) & ANGLE_MASK;
  }
  const ordnance = attack.ordnanceKind === undefined ? undefined : registry.ordnance[attack.ordnanceKind];
  const hasBrake = attack.brakeAfterTicks !== undefined && attack.brakeAfterTicks > 0;
  const isBeam = isBeamAttackDef(attack);
  // Threat bullet speed applies to plain standard bullets only: never destructible ordnance, beams,
  // braking mortar-impact orbs (spawned separately below), thermal-flak orbs or revenge bullets.
  const threatSpeedBps = ordnance === undefined && !isBeam && !hasBrake ? threatRankDef(registry, world.rules.threatRank).bulletSpeedBps : BPS_ONE;
  const baseSpeedFx =
    ordnance !== undefined && !hasBrake && attack.bulletSpeedFx > 0 && ordnance.speedFx > 0
      ? ordnance.speedFx
      : attack.bulletSpeedFx;
  const speedFx = threatSpeedBps === BPS_ONE ? baseSpeedFx : scaleBps(baseSpeedFx, threatSpeedBps);
  // A single aimed shot uses the exact normalized velocity instead of the 10-bit angle table.
  const exact = pattern === 'aimed' && attack.bulletCount === 1 && speedFx > 0
    ? fxAimVelocity(aimX - originX, aimY - originY, speedFx)
    : null;
  let spawnedBeam = false;
  let spawnedTelegraphBeam = false;
  let spawnedOrdnance = false;
  for (let i = 0; i < attack.bulletCount; i++) {
    const index = allocEnemyBullet(world);
    if (index === -1) continue;
    const b = world.pools.enemyBullets[index] as EnemyBulletSlot;
    const ang = (baseAng + patternOffset(attack, i)) & ANGLE_MASK;
    let bx = originX;
    let by = originY;
    let bBindX = bindOffsetXFx;
    let bBindY = bindOffsetYFx;
    if (pairedEmitters !== undefined) {
      const em = pairedEmitters[i];
      if (em !== undefined) {
        const mx = originX + em.xFx;
        const my = originY + em.yFx;
        const yMin = !isBoss && isBeam ? BEAM_MIN_Y_FX : 0;
        const yMax = !isBoss && isBeam ? BEAM_MAX_Y_FX : PLAYFIELD_H_FX;
        if (mx >= 0 && mx <= PLAYFIELD_W_FX && my >= yMin && my <= yMax) {
          bx = mx;
          by = my;
          bBindX = em.xFx;
          bBindY = em.yFx;
        }
      }
    }
    b.x = bx;
    b.y = by;
    b.vx = speedFx === 0 ? 0 : exact === null ? fxMul(fxCos(ang), speedFx) : exact.vx;
    b.vy = speedFx === 0 ? 0 : exact === null ? fxMul(fxSin(ang), speedFx) : exact.vy;
    b.angleAng = ang;
    b.radiusFx = attack.bulletRadiusFx;
    b.damageSub = attack.bulletDamageSub;
    b.shape = attack.bulletShape;
    b.grazeEligible = attack.grazeEligible;
    b.sourceEnemyUid = sourceUid;
    b.secondarySourceEnemyUid = -1;
    b.isBoss = isBoss;
    const isBeamBullet = populateBeamFields(
      b,
      attack,
      resolveAttackTelegraphTicks(world, attack, attackBaseTelegraphTicks(attack)),
    );
    b.bindToSource = isBeamBullet ? attack.bindToSource !== false : false;
    b.bindOffsetXFx = b.bindToSource ? bBindX : 0;
    b.bindOffsetYFx = b.bindToSource ? bBindY : 0;
    b.beamAngVelAng = attack.beamAngVelAng ?? 0;
    b.brakeAfterTicks = attack.brakeAfterTicks ?? 0;
    // Core V2: returning rounds, chain-splash ordnance and friendly-fire beams carry their attack flags.
    b.spawnXFx = bx;
    b.spawnYFx = by;
    b.returnAfterTicks = attack.returnAfterTicks ?? 0;
    b.chainRadiusFx = attack.chainRadiusFx ?? 0;
    b.friendlyFire = attack.friendlyFire === true;
    if (isBeamBullet) {
      b.vx = 0;
      b.vy = 0;
      spawnedBeam = true;
      if (b.telegraphTicks > 0) spawnedTelegraphBeam = true;
    }
    b.maxAgeTicks = isBeamBullet ? computeBeamMaxAgeTicks(attack, speedFx, b.lengthFx) : ENEMY_BULLET_MAX_AGE_TICKS;
    if (attack.ordnanceKind !== undefined && ordnance !== undefined) {
      b.ordnanceKind = attack.ordnanceKind;
      b.hpSub = ordnance.hpSub;
      b.maxHpSub = ordnance.hpSub;
      spawnedOrdnance = true;
    }
  }
  if (spawnedBeam) {
    const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
    if (cue !== null) {
      cue.kind = spawnedTelegraphBeam ? 'beam_charge' : 'beam_fire';
      cue.xFx = originX;
      cue.yFx = originY;
    }
  } else if (spawnedOrdnance) {
    const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
    if (cue !== null) {
      cue.kind = 'mine_deploy';
      cue.xFx = originX;
      cue.yFx = originY;
    }
  }
}

function isBulletOffscreen(b: EnemyBulletSlot): boolean {
  if (b.isBeam && b.lengthFx > 0) {
    const margin = BULLET_OFFSCREEN_MARGIN_FX + maxInt(0, b.radiusFx);
    const endX = b.x + fxMul(fxCos(b.angleAng), b.lengthFx);
    const endY = b.y + fxMul(fxSin(b.angleAng), b.lengthFx);
    const minX = minInt(b.x, endX);
    const maxX = maxInt(b.x, endX);
    const minY = minInt(b.y, endY);
    const maxY = maxInt(b.y, endY);
    return (
      maxX < -margin ||
      minX > PLAYFIELD_W_FX + margin ||
      maxY < -margin ||
      minY > PLAYFIELD_H_FX + margin
    );
  }
  return (
    b.x < -BULLET_OFFSCREEN_MARGIN_FX ||
    b.x > PLAYFIELD_W_FX + BULLET_OFFSCREEN_MARGIN_FX ||
    b.y < -BULLET_OFFSCREEN_MARGIN_FX ||
    b.y > PLAYFIELD_H_FX + BULLET_OFFSCREEN_MARGIN_FX
  );
}

function stepEnemyBullets(world: WorldState, deferTelegraphFromUid: number, registry: ContentRegistry): void {
  const bullets = world.pools.enemyBullets;
  const stageWindFx = world.stageWindForceFx;
  const thermalSlowActive = trophyThermalSlowActive(world, registry);
  // Solid blast walls are real cover; the per-bullet segment test only runs while a live one exists.
  let coverLive = false;
  for (const h of world.pools.hazards) {
    if (h.active && h.kind === 'solid_wall' && h.telegraphTicks === 0) {
      coverLive = true;
      break;
    }
  }
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i] as EnemyBulletSlot;
    if (!b.active) continue;
    if (b.telegraphTicks > 0) {
      // Beams emitted during `stepEnemies` on this tick keep their full telegraph count
      // through this tick's collision pass, matching boss beams emitted in `stepBossAI`.
      if (b.uid < deferTelegraphFromUid) {
        b.telegraphTicks -= 1;
        if (b.telegraphTicks === 0 && b.isBeam) {
          const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
          if (cue !== null) {
            cue.kind = 'beam_fire';
            cue.xFx = b.x;
            cue.yFx = b.y;
          }
        }
      }
      continue;
    }
    if (b.bindToSource) {
      // Bound beams store per-tick source displacement in (vx, vy) for 120/144 Hz interpolation
      // and NEVER integrate b.x += b.vx; `syncBoundBossBeams` snaps origin & advances sweep angle.
      b.ageTicks += 1;
      if (b.ageTicks > b.maxAgeTicks) {
        freeSlot(bullets, i);
      }
      continue;
    }
    if (b.brakeAfterTicks > 0 && b.ageTicks >= b.brakeAfterTicks) {
      b.vx = divTrunc(b.vx, 2);
      b.vy = divTrunc(b.vy, 2);
      if (absInt(b.vx) <= 4) b.vx = 0;
      if (absInt(b.vy) <= 4) b.vy = 0;
    }
    // Core V2 returning ordnance: from `returnAfterTicks` the round steers back toward its muzzle at its speed and
    // resolves the moment it is within one step of it (it never orbits the muzzle).
    const returning = b.returnAfterTicks > 0 && b.ageTicks >= b.returnAfterTicks;
    if (returning) {
      const speedFx = fxHypot(b.vx, b.vy);
      if (speedFx > 0) {
        const home = fxAimVelocity(b.spawnXFx - b.x, b.spawnYFx - b.y, speedFx);
        b.vx = home.vx;
        b.vy = home.vy;
        b.angleAng = fxAtan2(b.vy, b.vx) & ANGLE_MASK;
      }
    }
    // Refit v2 slow fields scale standard + ordnance bullet travel (never beams; graze is unaffected).
    let slowBps = b.isBeam ? BPS_ONE : slowFieldScaleAt(world.slowFields, b.x, b.y);
    // Kiln-Heart Trophy: bullets inside the owner's thermal zones slow to the boon's floor.
    if (!b.isBeam && thermalSlowActive) slowBps = minInt(slowBps, trophyThermalSlowBpsAt(world, registry, b.x, b.y));
    const stepX = slowBps === BPS_ONE ? b.vx : scaleBps(b.vx, slowBps);
    const stepY = slowBps === BPS_ONE ? b.vy : scaleBps(b.vy, slowBps);
    if (returning && fxWithinRadius(b.x, b.y, b.spawnXFx, b.spawnYFx, fxHypot(stepX, stepY))) {
      // Arrival: the round is home and retires instead of oscillating around its muzzle.
      freeSlot(bullets, i);
      continue;
    }
    const fromX = b.x;
    const fromY = b.y;
    b.x += stepX;
    b.y += stepY;
    // Stage crosswind (Core V2 primitive 6) curves loose torpedoes and mines; beams and bullets are untouched.
    if (b.ordnanceKind !== 'none' && stageWindFx !== 0) b.x += stageWindFx;
    b.ageTicks += 1;
    // A point bullet or loose round whose step crosses a live solid blast wall dies on the wall (a claw-held mine
    // is carried, never flown; beams are clipped where they collide with the pilot).
    if (coverLive && !b.isBeam && b.heldByEnemyUid < 0 && segmentHitsSolidWall(world, fromX, fromY, b.x, b.y)) {
      freeSlot(bullets, i);
      continue;
    }
    if (b.ageTicks > b.maxAgeTicks || isBulletOffscreen(b)) {
      freeSlot(bullets, i);
    }
  }
}

function spawnMortarImpactOrbs(world: WorldState, x: number, y: number, count: number): void {
  const safeCount = clampInt(count, 0, MAX_MORTAR_BURST_ORBS);
  if (safeCount <= 0) return;
  if (x < 0 || x > PLAYFIELD_W_FX || y < 0 || y > PLAYFIELD_H_FX) return;
  const step = divTrunc(1024, safeCount);
  for (let i = 0; i < safeCount; i++) {
    const idx = allocEnemyBullet(world);
    if (idx === -1) return;
    const b = world.pools.enemyBullets[idx] as EnemyBulletSlot;
    const ang = (step * i) & ANGLE_MASK;
    b.x = x;
    b.y = y;
    b.vx = fxMul(fxCos(ang), ENEMY_BULLET_SLOW_FX);
    b.vy = fxMul(fxSin(ang), ENEMY_BULLET_SLOW_FX);
    b.angleAng = ang;
    b.radiusFx = MORTAR_BURST_ORB_RADIUS_FX;
    b.damageSub = MORTAR_BURST_ORB_DAMAGE_SUB;
    b.shape = 'orb';
    b.grazeEligible = true;
    b.isBoss = true;
    b.sourceEnemyUid = BOSS_HULL_SOURCE_UID;
    b.maxAgeTicks = ENEMY_BULLET_MAX_AGE_TICKS;
  }
}

function stepHazards(world: WorldState): void {
  const hazards = world.pools.hazards;
  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i] as HazardSlot;
    if (!h.active) continue;
    if (h.telegraphTicks > 0) {
      h.telegraphTicks -= 1;
      if (h.telegraphTicks === 0 && h.kind === 'mortar_zone') {
        const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
        if (cue !== null) {
          cue.kind = 'mortar_impact';
          cue.xFx = h.x;
          cue.yFx = h.y;
        }
        if (h.budgetRemainingSub > 0) {
          spawnMortarImpactOrbs(world, h.x, h.y, h.budgetRemainingSub);
          h.budgetRemainingSub = 0;
        }
      }
      continue;
    }
    h.remainingTicks -= 1;
    if (h.remainingTicks <= 0) freeSlot(hazards, i);
  }
}

export function stepMotionAndEnemyAI(world: WorldState, registry: ContentRegistry, ctx: V07ShotEmitterContext): void {
  // Slow fields are rebuilt every tick: Stasis bubbles first, then the cards' `stepPilot` hooks.
  clearSlowFields(world);
  pushActiveSlowFields(world);
  stepPlayerShots(world, ctx);
  const uidBeforeEnemies = world.nextUid;
  stepEnemies(world, registry);
  stepEnemyBullets(world, uidBeforeEnemies, registry);
  stepHazards(world);
}
