/**
 * Zero-GC Overhaul primitives shared across every weapon (IMPLEMENTATION_PLAN_V0.7 §2.2 "Council-Hardened
 * Primitive & Lv 1–2 Rules" / §3.1):
 *
 *   N2 `ANCHOR` — `plantOrRefreshAnchor` / `stepPlantedAnchor` (cap ≤ 4/pilot, 16 px merge-refresh,
 *                 oldest-anchor recycling, air + ground non-boss pulses, on-screen Y clamp).
 *   N3 `ORBIT`  — `syncOrStepPilotOrbiters` (single movement owner, Angle1024 LUT orbit, cap ≤ 6/pilot,
 *                 ordnance cut + non-boss hits, 0 standard-bullet erasure, `hitUids` ring ≤ 8).
 *   Refit v2    — the generic helpers the live context (`combatContext.ts`) delegates to (`reflectOrdnance` /
 *                 `damageSegment`) and the orbit-centre (`orbitCenterPilot`) / per-tick radius override of
 *                 `syncOrStepPilotOrbiters`.
 *
 * The N1 `FUSE` trigger runtime is retired: `FUSE_PAYLOAD.SPLIT` stays as the live Prism ray lineage and the
 * serialized `fuse*` slot fields keep their schema.
 *
 * Also hosts the base tier volley emitter every handler reuses (`emitTierVolley`) and the
 * `tierTotalDmgSub`-normalized bonus projectile helpers.
 */
import type { ProjectileEmitterDef, WeaponId, WeaponTierDef } from '@content/types';
import type { OverhaulParams } from '@content/weaponUpgrades';
import { BPS_ONE, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import {
  ANGLE_UP,
  clampInt,
  divTrunc,
  fanOffset,
  fxAtan2,
  fxCos,
  fxDistSq,
  fxMul,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { enemyIntangible, nextLiveBullet, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { findLiveEnemyByUid, isNonBossTarget, segmentNearCircle } from '../simQueries';
import {
  ANCHOR_SCREEN_MARGIN_FX,
  ANCHOR_STATE,
  MAX_ANCHORS_PER_PILOT,
  MAX_FUSE_GEN_DEPTH,
  MAX_ORBITERS_PER_PILOT,
  MAX_SHOT_HIT_UIDS,
  ORBITER_HARD_CEILING,
  SEGMENT_FLAG,
  SHOT_BEHAVIOR,
  VOLLEY_FLAG,
  type OverhaulVolleyState,
  type V07FireParams,
  type V07OrbiterHitFn,
  type V07PilotWeaponView,
  type V07PrimaryTagFn,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
  type WeaponBehaviorHandler,
} from './behavior';
import { ANGLE_MASK, flamerSweepOffsetAtAng } from './bossCalibration';

/** Non-boss potency of Overhaul orbiters and anchors, as a fraction of the volley SubHp. */
export const ORBIT_HIT_DAMAGE_BPS = 1_000;
export const ANCHOR_PULSE_DAMAGE_BPS = 1_500;

/** RICOCHET wall-bank margin (4 px) handled by the v0.6 ricochet reflection in `weapons.ts`. */
export const WALL_BANK_MARGIN_FX = 1_024;

/* ------------------------------------------------------------------ */
/* Shot field helpers                                                  */
/* ------------------------------------------------------------------ */

/** Ring-capacity `hitUids` push: evicts the oldest uid once `MAX_SHOT_HIT_UIDS` are present (never grows past 8). */
export function pushHitUidRing(shot: V07ShotSlotView, uid: number): void {
  const uids = shot.hitUids;
  if (uids.length >= MAX_SHOT_HIT_UIDS) {
    for (let i = 1; i < uids.length; i++) uids[i - 1] = uids[i]!;
    uids.length = MAX_SHOT_HIT_UIDS - 1;
  }
  uids.push(uid);
}

/** Primaries activate on their spawn tick; `genDepth === 1` children activate strictly the tick after. */
export function isShotActivated(shot: V07ShotSlotView, tick: number): boolean {
  return shot.genDepth === 0 || shot.spawnedTick < tick;
}

/* ------------------------------------------------------------------ */
/* Cadence                                                             */
/* ------------------------------------------------------------------ */

/**
 * Exact fractional fire-cadence bonus through `p.cadenceAccumBps` (e.g. +6% → cooldown × 10_000 / 10_600 with
 * the truncated remainder carried as bps). Returns the whole-tick cooldown for this volley (≥ 1).
 */
export function applyOverhaulCadence(p: V07PilotWeaponView, baseCooldownTicks: number, cadenceBonusBps: number): number {
  if (cadenceBonusBps <= 0) {
    p.cadenceAccumBps = 0;
    return maxInt(1, baseCooldownTicks);
  }
  const savedBps = divTrunc(baseCooldownTicks * cadenceBonusBps * BPS_ONE, BPS_ONE + cadenceBonusBps);
  const accum = p.cadenceAccumBps + savedBps;
  const wholeSaved = divTrunc(accum, BPS_ONE);
  p.cadenceAccumBps = accum - wholeSaved * BPS_ONE;
  return maxInt(1, baseCooldownTicks - wholeSaved);
}

/**
 * Step 3 decrements the runway timer after input has already been masked. On its final tick,
 * fixed set pieces still wait at tick 0, while scroll maps have advanced since `scrollStartTick`.
 */
export function runwayLocked(world: WorldState, tables?: V07WeaponTables): boolean {
  const t = world.timeline;
  if (t.takeoffTicksRemaining > 0) return true;
  if (t.takeoffTotalTicks === 0 || t.segmentIndex !== 0 || t.segmentTick > t.takeoffTotalTicks) return false;
  if (t.segmentKind === 'fixed_set_piece') return t.segmentTick === 0;
  const intro = tables?.sectors?.[t.sectorId]?.takeoffIntro ?? tables?.classicSectors?.[t.sectorId]?.takeoffIntro;
  return intro !== undefined && t.segmentTick === intro.totalTicks - intro.scrollStartTick;
}

/** Half the shared pool per co-op pilot, counting earlier producers such as Stasis. */
export function availablePilotSlowFields(world: WorldState, pilot: 0 | 1): number {
  let free = world.slowFields.length >> 1;
  for (const field of world.slowFields) if (field.active && field.ownerPilot === pilot) free -= 1;
  return free;
}

/**
 * Moves the `world.tick` stamp in register `reg` of every `weaponId` pilot one tick forward (0 = unset stays 0).
 * `stepWorld` calls it on each hit-stop tick: the tick counter runs through hit-stop while the weapon handlers pause,
 * so a stamp that did not move along would spend its window on frames in which nothing can happen.
 */
export function slideTimestampDuringHitStop(world: WorldState, weaponId: WeaponId, reg: number): void {
  for (const p of world.players) {
    if (p.weaponId === weaponId && p.overhaulRegs[reg]! > 0) p.overhaulRegs[reg] = p.overhaulRegs[reg]! + 1;
  }
}

/* ------------------------------------------------------------------ */
/* Shot spawn scratch                                                  */
/* ------------------------------------------------------------------ */

interface MutableShotSpec {
  weaponId: WeaponId;
  genDepth: number;
  x: number;
  y: number;
  angleAng: number;
  speedFx: number;
  radiusFx: number;
  damageSub: number;
  pierce: number;
  maxAgeTicks: number;
  rangeFx: number;
  hardRangeCapFx: number;
  isShrapnel: boolean;
  ordnanceBreaker: boolean;
  armorPenBps: number;
  ricochetRemaining: number;
  turnRateAng: number;
  shotClass: number;
  tendrilIdx: number;
}

/** Module-level scratch spec: `spawnShotAt` fills it and hands it to the context (never retained). */
const SPAWN_SPEC: MutableShotSpec = {
  weaponId: 'wpn_spread',
  genDepth: 0,
  x: 0,
  y: 0,
  angleAng: ANGLE_UP,
  speedFx: 0,
  radiusFx: 512,
  damageSub: 0,
  pierce: 0,
  maxAgeTicks: 1,
  rangeFx: 0,
  hardRangeCapFx: 0,
  isShrapnel: false,
  ordnanceBreaker: false,
  armorPenBps: 0,
  ricochetRemaining: 0,
  turnRateAng: 0,
  shotClass: 0,
  tendrilIdx: -1,
};

/* ------------------------------------------------------------------ */
/* Refit v2 generic context helpers (the live context delegates here)  */
/* ------------------------------------------------------------------ */

/** `reflectOrdnance` return shot: 6 px/t, 3 px hitbox, 1.5 s life. */
export const REFLECT_SPEED_FX = 1_536;
const REFLECT_RADIUS_FX = 768;
const REFLECT_MAX_AGE_TICKS = 90;

/** Mine-feed stagger freezes the claw's attack clock for both direct detonations and cuts. */
const HELD_ORDNANCE_DETONATE_JAM_TICKS = 45;

export function staggerOrdnanceHolder(world: WorldState, b: EnemyBulletSlot): EnemySlot | null {
  const holder = findLiveEnemyByUid(world, b.heldByEnemyUid);
  if (holder === null || holder.grabHeldBulletUid !== b.uid) return null;
  holder.grabHeldBulletUid = -1;
  holder.jamUntilTick = maxInt(holder.jamUntilTick, world.tick + HELD_ORDNANCE_DETONATE_JAM_TICKS);
  holder.jamScaleBps = 0;
  return holder;
}

export function emitOrdnanceHolderHit(world: WorldState, holder: EnemySlot, pilot: 0 | 1, armored: boolean, mult: number): void {
  const hit = pushEvent(world.events, 'enemy_hit', world.tick, pilot);
  if (hit === null) return;
  hit.armored = armored;
  hit.xFx = holder.x;
  hit.yFx = holder.y;
  hit.value = holder.uid;
  hit.chain = mult;
}

export function emitOrdnanceExplosion(world: WorldState, x: number, y: number): void {
  const ev = pushEvent(world.events, 'enemy_destroyed', world.tick);
  if (ev === null) return;
  ev.xFx = x;
  ev.yFx = y;
  ev.size = 'medium';
  ev.kind = 'ordnance';
}

const HOLDER_HIT = { armored: false };

/** D-086: cuts detonate only on the holder, at ×1 through the usual player damage rail. */
export function cutOrdnanceWith(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, b: EnemyBulletSlot): boolean {
  if (!b.active || b.ordnanceKind === 'none') return false;
  b.active = false;
  const holder = staggerOrdnanceHolder(ctx.world, b);
  if (holder !== null) {
    if (ctx.damageEnemy(p, holder, b.grabDamageSub, 'shot', HOLDER_HIT) > 0) {
      emitOrdnanceHolderHit(ctx.world, holder, p.pilot, HOLDER_HIT.armored, 1);
    }
    emitOrdnanceExplosion(ctx.world, b.x, b.y);
  }
  ctx.emitProc(p, 'ordnance_cut', b.x, b.y);
  return true;
}

/**
 * Cuts ordnance `b` through `ctx.cutOrdnance` and spawns a non-boss `genDepth = 1` shot of `damageSub` flying back
 * at its launcher (straight up when the launcher is gone). The seat may clear `isShrapnel` on the returned slot if
 * it budgets the boss share through `bossVolleyExpectation`.
 */
export function reflectOrdnanceShot(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  b: EnemyBulletSlot,
  damageSub: number,
): V07ShotSlotView | null {
  if (!b.active || b.ordnanceKind === 'none') return null;
  const x = b.x;
  const y = b.y;
  const launcher = findLiveEnemyByUid(ctx.world, b.sourceEnemyUid);
  if (!ctx.cutOrdnance(p, b)) return null;
  const ang = launcher === null ? ANGLE_UP : fxAtan2(launcher.y - y, launcher.x - x) & ANGLE_MASK;
  const shot = spawnShotAt(ctx, p, x, y, ang, REFLECT_SPEED_FX, REFLECT_RADIUS_FX, damageSub, 0, REFLECT_MAX_AGE_TICKS, REFLECT_SPEED_FX * REFLECT_MAX_AGE_TICKS);
  if (shot === null) return null;
  shot.genDepth = MAX_FUSE_GEN_DEPTH;
  shot.isShrapnel = true;
  return shot;
}

/** `damageSegment`: one hit per target along the segment, routed through `ctx.damageEnemy` / `ctx.cutOrdnance`. */
export function damageSegmentWith(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  halfWidthFx: number,
  damageSub: number,
  flags: number,
): number {
  const world = ctx.world;
  let hits = 0;
  if (damageSub > 0 && (flags & (SEGMENT_FLAG.AIR | SEGMENT_FLAG.GROUND | SEGMENT_FLAG.BOSS_PARTS)) !== 0) {
    for (const e of world.pools.enemies) {
      if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e)) continue;
      if (e.bossPartId !== null) {
        if ((flags & SEGMENT_FLAG.BOSS_PARTS) === 0) continue;
      } else if (!e.shutterOpen || (flags & (e.layer === 'air' ? SEGMENT_FLAG.AIR : SEGMENT_FLAG.GROUND)) === 0) {
        continue;
      }
      if (!segmentNearCircle(x0, y0, x1, y1, e.x, e.y, halfWidthFx + e.radiusFx)) continue;
      if (ctx.damageEnemy(p, e, damageSub, 'arc') > 0) hits += 1;
    }
  }
  if ((flags & SEGMENT_FLAG.ORDNANCE) !== 0) {
    const liveBullets = world.pools.enemyBullets;
    for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
      const b = liveBullets[bi]!;
      if (!b.active || b.ordnanceKind === 'none') continue;
      if (segmentNearCircle(x0, y0, x1, y1, b.x, b.y, halfWidthFx + b.radiusFx)) ctx.cutOrdnance(p, b);
    }
  }
  return hits;
}

/** Nearest live on-screen enemy (boss parts only when asked); `radiusFx = 0` = anywhere on-screen. */
export function findEnemyNearIn(world: WorldState, xFx: number, yFx: number, radiusFx: number, includeBossParts: boolean): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestDistSq = 0;
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e)) continue;
    if (e.bossPartId !== null ? !includeBossParts : !e.shutterOpen) continue;
    if (e.y < 0 || e.y > PLAYFIELD_H_FX || e.x < 0 || e.x > PLAYFIELD_W_FX) continue;
    if (radiusFx > 0 && !fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) continue;
    const distSq = fxDistSq(e.x - xFx, e.y - yFx);
    if (best === null || distSq < bestDistSq) {
      best = e;
      bestDistSq = distSq;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Spawning helpers (module-level scratch spec: zero allocation)       */
/* ------------------------------------------------------------------ */

function resetSpawnSpec(p: V07PilotWeaponView): MutableShotSpec {
  SPAWN_SPEC.weaponId = p.weaponId;
  SPAWN_SPEC.genDepth = 0;
  SPAWN_SPEC.x = p.x;
  SPAWN_SPEC.y = p.y;
  SPAWN_SPEC.angleAng = ANGLE_UP;
  SPAWN_SPEC.speedFx = 0;
  SPAWN_SPEC.radiusFx = 512;
  SPAWN_SPEC.damageSub = 0;
  SPAWN_SPEC.pierce = 0;
  SPAWN_SPEC.maxAgeTicks = 1;
  SPAWN_SPEC.rangeFx = 0;
  SPAWN_SPEC.hardRangeCapFx = 0;
  SPAWN_SPEC.isShrapnel = false;
  SPAWN_SPEC.ordnanceBreaker = false;
  SPAWN_SPEC.armorPenBps = 0;
  SPAWN_SPEC.ricochetRemaining = 0;
  SPAWN_SPEC.turnRateAng = 0;
  SPAWN_SPEC.shotClass = 0;
  SPAWN_SPEC.tendrilIdx = -1;
  return SPAWN_SPEC;
}

/** Fills the scratch spec (defaults: primary, non-shrapnel, ballistic) and spawns it through `ctx`. */
export function spawnShotAt(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  x: number,
  y: number,
  angleAng: number,
  speedFx: number,
  radiusFx: number,
  damageSub: number,
  pierce: number,
  maxAgeTicks: number,
  rangeFx: number,
): V07ShotSlotView | null {
  const spec = resetSpawnSpec(p);
  spec.x = x;
  spec.y = y;
  spec.angleAng = angleAng & ANGLE_MASK;
  spec.speedFx = speedFx;
  spec.radiusFx = radiusFx;
  spec.damageSub = damageSub;
  spec.pierce = pierce;
  spec.maxAgeTicks = maxAgeTicks;
  spec.rangeFx = rangeFx;
  return stampFireOwner(ctx.spawnShot(p, spec), p);
}

/** Stamps the owner position the shot left from (`p.x` / `p.y` hold the Phantom Echo during `fire`). */
function stampFireOwner(shot: V07ShotSlotView | null, p: V07PilotWeaponView): V07ShotSlotView | null {
  if (shot === null) return null;
  shot.fireOwnerX = p.x;
  shot.fireOwnerY = p.y;
  return shot;
}

/** `tierTotalDmgSub`-normalized bonus damage so multi-shot Overhauls land their exact declared share. */
export function normalizedBonusDamageSub(volley: OverhaulVolleyState, bps: number): number {
  return scaleBps(volley.tierTotalDmgSub, bps);
}

/* ------------------------------------------------------------------ */
/* Base tier volley emitter (replaces v0.6 `spawnEmitterShots`)        */
/* ------------------------------------------------------------------ */

/** Triangle-wave Flamer flank sweep offset from `ANGLE_UP` for one emitter under the Overhaul plan. */
function flamerSweepOffsetAng(tierDef: WeaponTierDef, emitter: ProjectileEmitterDef, volley: OverhaulVolleyState): number {
  const basePeriod = tierDef.sweepPeriodTicks ?? 150;
  const period = volley.sweepPeriodTicks > 0 ? volley.sweepPeriodTicks : basePeriod;
  return flamerSweepOffsetAtAng(emitter, period, volley.sweepArcBonusAng, (volley.volleyOrdinal - 1) * tierDef.cooldownTicks);
}

/**
 * Spawns every base tier emitter for `p` with the Overhaul plan applied (cone / speed / pierce / bounces /
 * flamer sweep) and tags each primary through `tag`. Returns the number of primaries spawned.
 */
export function emitTierVolley(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  tierDef: WeaponTierDef,
  params: V07FireParams,
  volley: OverhaulVolleyState,
  tag: V07PrimaryTagFn,
): number {
  const isFlamer = p.weaponId === 'wpn_flamer';
  const lockForward = (volley.flags & VOLLEY_FLAG.LOCK_FORWARD) !== 0;
  const ordnanceBreaker = params.ordnanceBreaker || volley.ordnanceBreaker;
  const pierceBonus = params.extraPierce + volley.extraPierce;

  let spawned = 0;
  for (let emIdx = 0; emIdx < tierDef.emitters.length; emIdx++) {
    const emitter = tierDef.emitters[emIdx]!;
    const spreadAng = scaleBps(emitter.spreadAng, volley.coneBps);
    const speedFx = scaleBps(emitter.speedFx, volley.speedBps);
    const damageSub = scaleBps(emitter.damageSub, params.dmgBps);
    const flamerSide = emitter.sweepSide ?? 0;
    const rangeFx = emitter.rangeFx;
    const pierce = emitter.pierce + pierceBonus;
    const maxAgeTicks = maxInt(1, divTrunc(rangeFx, maxInt(1, speedFx)));
    const radiusFx = emitter.hitboxRadiusFx;
    const shotClass = emitter.shotClass ?? 0;
    const tendrilIdx = emitter.tendrilIdx ?? -1;
    const ricochetRemaining = volley.wallBounces;

    for (let i = 0; i < emitter.count; i++) {
      let ang: number;
      if (isFlamer) {
        if (lockForward || flamerSide === 0) ang = ANGLE_UP;
        else ang = (ANGLE_UP + flamerSide * flamerSweepOffsetAng(tierDef, emitter, volley)) & ANGLE_MASK;
      } else {
        ang = (ANGLE_UP + fanOffset(spreadAng, emitter.count, i)) & ANGLE_MASK;
      }
      const launchX = p.x + (emitter.offsetXFx ?? 0);
      const launchY = p.y - emitter.muzzleOffsetFx;

      const spec = resetSpawnSpec(p);
      spec.x = launchX;
      spec.y = launchY;
      spec.angleAng = ang;
      spec.speedFx = speedFx;
      spec.radiusFx = radiusFx;
      spec.damageSub = damageSub;
      spec.pierce = pierce;
      spec.maxAgeTicks = maxAgeTicks;
      spec.rangeFx = rangeFx;
      spec.hardRangeCapFx = params.hardRangeCapFx;
      spec.ordnanceBreaker = ordnanceBreaker;
      spec.armorPenBps = volley.armorPenBps;
      spec.ricochetRemaining = ricochetRemaining;
      spec.turnRateAng = 0;
      spec.shotClass = shotClass;
      spec.tendrilIdx = tendrilIdx;
      const shot = stampFireOwner(ctx.spawnShot(p, spec), p);
      if (shot === null) continue;
      tag(ctx, p, shot, emIdx, emitter, volley);
      spawned += 1;
    }
  }
  return spawned;
}

/* ------------------------------------------------------------------ */
/* N2 ANCHOR                                                           */
/* ------------------------------------------------------------------ */

/** Live planted anchors of `pilot` (cap accounting). */
export function countPilotAnchors(ctx: V07ShotEmitterContext, pilot: 0 | 1): number {
  let count = 0;
  for (const s of ctx.world.pools.playerShots) {
    const v = s as V07ShotSlotView;
    if (v.active && v.pilot === pilot && v.shotBehavior === SHOT_BEHAVIOR.ANCHOR && v.anchorState === ANCHOR_STATE.PLANTED) count += 1;
  }
  return count;
}

/** Flamer anchors / splits never plant off-screen: `[16 px, PLAYFIELD_H_PX - 16 px]`. */
export function clampAnchorY(yFx: number): number {
  return clampInt(yFx, ANCHOR_SCREEN_MARGIN_FX, PLAYFIELD_H_FX - ANCHOR_SCREEN_MARGIN_FX);
}

function refreshAnchor(
  s: V07ShotSlotView,
  tick: number,
  x: number,
  y: number,
  ticks: number,
  radiusFx: number,
  pulseInterval: number,
  damageSub: number,
): void {
  s.x = x;
  s.y = y;
  s.prevX = x;
  s.prevY = y;
  s.vx = 0;
  s.vy = 0;
  s.spawnedTick = tick;
  s.ageTicks = 0;
  s.maxAgeTicks = ticks;
  s.anchorTicksRemaining = ticks;
  s.anchorRadiusFx = radiusFx;
  s.anchorPulseInterval = pulseInterval;
  s.anchorPulseTimer = pulseInterval;
  s.damageSub = damageSub;
  s.hitUids.length = 0;
}

/**
 * Plants an anchor at (`xFx`, `yFx`) or — inside `mergeRadiusFx` (16 px) of an existing anchor of the same
 * pilot — refreshes that one instead (no cap thrashing). When `cap` distinct locations are already live the
 * oldest anchor is recycled. Returns the anchor or `null` when the shot pool is exhausted.
 */
export function plantOrRefreshAnchor(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  xFx: number,
  yFx: number,
  ticks: number,
  radiusFx: number,
  pulseInterval: number,
  damageSub: number,
  cap: number,
  mergeRadiusFx: number,
): V07ShotSlotView | null {
  const y = clampAnchorY(yFx);
  const maxAnchors = minInt(cap, MAX_ANCHORS_PER_PILOT);
  let count = 0;
  let merge: V07ShotSlotView | null = null;
  let oldest: V07ShotSlotView | null = null;
  for (const s of ctx.world.pools.playerShots) {
    const v = s as V07ShotSlotView;
    if (!v.active || v.pilot !== p.pilot || v.shotBehavior !== SHOT_BEHAVIOR.ANCHOR || v.anchorState !== ANCHOR_STATE.PLANTED) continue;
    count += 1;
    if (merge === null && fxWithinRadius(xFx, y, v.x, v.y, mergeRadiusFx)) merge = v;
    if (oldest === null || v.spawnedTick < oldest.spawnedTick) oldest = v;
  }
  if (merge !== null) {
    refreshAnchor(merge, ctx.world.tick, xFx, y, ticks, radiusFx, pulseInterval, damageSub);
    return merge;
  }
  if (count >= maxAnchors) {
    if (oldest === null) return null;
    refreshAnchor(oldest, ctx.world.tick, xFx, y, ticks, radiusFx, pulseInterval, damageSub);
    return oldest;
  }
  const anchor = spawnShotAt(ctx, p, xFx, y, ANGLE_UP, 0, radiusFx, damageSub, 0, ticks, 0);
  if (anchor === null) return null;
  anchor.shotBehavior = SHOT_BEHAVIOR.ANCHOR;
  anchor.anchorState = ANCHOR_STATE.PLANTED;
  // N2 anchors pulse non-boss foes only: the generic shot-vs-enemy pass must never land them on boss parts.
  anchor.isShrapnel = true;
  anchor.anchorTicksRemaining = ticks;
  anchor.anchorPulseInterval = pulseInterval;
  anchor.anchorPulseTimer = pulseInterval;
  anchor.anchorRadiusFx = radiusFx;
  return anchor;
}

/**
 * Advances a planted anchor one tick: lifetime countdown, pulse timer, `hitUids.length = 0` on every pulse,
 * generic air + ground non-boss damage pulse, then the handler's `onAnchorPulse` extras. Frees the slot
 * at lifetime end (the caller's generic shot movement must skip planted anchors).
 */
export function stepPlantedAnchor(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, handler: WeaponBehaviorHandler): void {
  if (shot.anchorTicksRemaining > 0) shot.anchorTicksRemaining -= 1;
  if (shot.anchorTicksRemaining <= 0) {
    shot.active = false;
    return;
  }
  if (shot.anchorPulseTimer > 0) shot.anchorPulseTimer -= 1;
  if (shot.anchorPulseTimer > 0) return;
  shot.anchorPulseTimer = shot.anchorPulseInterval;
  shot.hitUids.length = 0;
  if (shot.damageSub > 0) {
    for (const e of ctx.world.pools.enemies) {
      if (!isNonBossTarget(e) || !fxWithinRadius(shot.x, shot.y, e.x, e.y, shot.anchorRadiusFx + e.radiusFx)) continue;
      if (ctx.damageEnemy(p, e, shot.damageSub, 'splash') <= 0) continue;
      pushHitUidRing(shot, e.uid);
      if (e.hpSub <= 0 && e.burnTicks > 0) handler.onBurnKill?.(ctx, p, e);
    }
  }
  handler.onAnchorPulse(ctx, p, shot);
}

/* ------------------------------------------------------------------ */
/* N3 ORBIT                                                            */
/* ------------------------------------------------------------------ */

/** Live orbiters of `pilot`. */
export function countPilotOrbiters(ctx: V07ShotEmitterContext, pilot: 0 | 1): number {
  let count = 0;
  for (const s of ctx.world.pools.playerShots) {
    const v = s as V07ShotSlotView;
    if (v.active && v.pilot === pilot && v.shotBehavior === SHOT_BEHAVIOR.ORBIT) count += 1;
  }
  return count;
}

/**
 * Spawns one orbiter for `p` unless the per-pilot cap (`MAX_ORBITERS_PER_PILOT`) is already reached.
 * Initial angles are spread evenly so a full ring forms over consecutive volleys. `kind` is a free
 * handler tag carried in `shotClass` (e.g. burn fireballs).
 */
export function spawnOrbiter(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  radiusFx: number,
  angVelAng: number,
  damageSub: number,
  maxAgeTicks: number,
  ordnanceBreaker: boolean,
  kind: number,
  params?: OverhaulParams,
): V07ShotSlotView | null {
  const count = countPilotOrbiters(ctx, p.pilot);
  if (count >= MAX_ORBITERS_PER_PILOT) return null;
  const orbiter = spawnShotAt(ctx, p, p.x + radiusFx, p.y, ANGLE_UP, 0, params?.orbitHitRadiusFx ?? 768, damageSub, 0, maxAgeTicks, 0);
  if (orbiter === null) return null;
  orbiter.shotBehavior = SHOT_BEHAVIOR.ORBIT;
  orbiter.orbitRadiusFx = radiusFx;
  orbiter.orbitAngVelAng = angVelAng;
  orbiter.orbitAngleAng = divTrunc(1024 * count, MAX_ORBITERS_PER_PILOT) & ANGLE_MASK;
  orbiter.ordnanceBreaker = ordnanceBreaker;
  orbiter.isShrapnel = true;
  orbiter.shotClass = kind;
  orbiter.hitUids.length = 0;
  return orbiter;
}

/** Tops the pilot's ring back up to `target` orbiters (Blade Escort, Thermal Aegis, Wasp Escort, Fire-Ring). */
export function ensureOrbiters(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  target: number,
  radiusFx: number,
  angVelAng: number,
  damageSub: number,
  maxAgeTicks: number,
  ordnanceBreaker: boolean,
  kind: number,
  params?: OverhaulParams,
): number {
  let spawned = 0;
  for (let i = countPilotOrbiters(ctx, p.pilot); i < minInt(target, MAX_ORBITERS_PER_PILOT); i++) {
    if (spawnOrbiter(ctx, p, radiusFx, angVelAng, damageSub, maxAgeTicks, ordnanceBreaker, kind, params) === null) break;
    spawned += 1;
  }
  return spawned;
}

/** `PlayerShotSlot.orbitCenterPilot` values beyond a pilot index. */
export const ORBIT_CENTER = {
  OWNER: -1,
  /** Midpoint of both Alive pilots (falls back to the owner when either is not Alive). */
  MIDPOINT: 2,
} as const;

const ORBIT_CENTRE = { x: 0, y: 0 };

function isAlivePilot(world: WorldState, pilot: 0 | 1): boolean {
  const pl = world.players[pilot];
  return pl.active && pl.status === 'Alive';
}

/** Resolves an orbiter's centre into `ORBIT_CENTRE` (an absent / non-Alive target pilot falls back to the owner). */
function resolveOrbitCentre(world: WorldState, p: V07PilotWeaponView, which: number): void {
  ORBIT_CENTRE.x = p.x;
  ORBIT_CENTRE.y = p.y;
  if (which === 0 || which === 1) {
    if (!isAlivePilot(world, which)) return;
    ORBIT_CENTRE.x = world.players[which].x;
    ORBIT_CENTRE.y = world.players[which].y;
  } else if (which === ORBIT_CENTER.MIDPOINT && isAlivePilot(world, 0) && isAlivePilot(world, 1)) {
    ORBIT_CENTRE.x = divTrunc(world.players[0].x + world.players[1].x, 2);
    ORBIT_CENTRE.y = divTrunc(world.players[0].y + world.players[1].y, 2);
  }
}

/**
 * Single movement owner for the pilot's orbiters — call exactly once per tick (the generic shot movement
 * skips `SHOT_BEHAVIOR.ORBIT`). Each orbiter advances its Angle1024 LUT orbit around its centre (the owner, or
 * the pilot / midpoint named by `orbitCenterPilot`), at `radiusOverrideFx` this tick when > 0 (else its own
 * `orbitRadiusFx`), hits non-boss enemies only (`bossPartId === null`), cuts destructible ordnance when flagged
 * and never touches standard enemy bullets. `hitUids` is ring-capped at 8. Returns the live orbiter count.
 */
export function syncOrStepPilotOrbiters(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  onHit: V07OrbiterHitFn | null,
  radiusOverrideFx = 0,
  params?: OverhaulParams,
  offsetXFx = 0,
  offsetYFx = 0,
  damageOverrideSub = 0,
  onOrdnance?: (ctx: V07ShotEmitterContext, p: V07PilotWeaponView, b: EnemyBulletSlot) => void,
): number {
  const rearm = params?.orbitRearmTicks ?? 0;
  const hitsGround = params?.hitsGround ?? true;
  let count = 0;
  for (const s of ctx.world.pools.playerShots) {
    const orbiter = s as V07ShotSlotView;
    if (!orbiter.active || orbiter.pilot !== p.pilot || orbiter.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
    count += 1;
    if (count > ORBITER_HARD_CEILING) {
      orbiter.active = false;
      count -= 1;
      continue;
    }
    orbiter.ageTicks += 1;
    if (orbiter.ageTicks > orbiter.maxAgeTicks) {
      orbiter.active = false;
      continue;
    }
    if (rearm > 0 && (orbiter.ageTicks - 1) % rearm === 0) orbiter.hitUids.length = 0;
    if (damageOverrideSub > 0) orbiter.damageSub = damageOverrideSub;
    orbiter.prevX = orbiter.x;
    orbiter.prevY = orbiter.y;
    orbiter.orbitAngleAng = (orbiter.orbitAngleAng + orbiter.orbitAngVelAng) & ANGLE_MASK;
    resolveOrbitCentre(ctx.world, p, orbiter.orbitCenterPilot);
    const radiusFx = radiusOverrideFx > 0 ? radiusOverrideFx : orbiter.orbitRadiusFx;
    orbiter.x = ORBIT_CENTRE.x + offsetXFx + fxMul(fxCos(orbiter.orbitAngleAng), radiusFx);
    orbiter.y = ORBIT_CENTRE.y + offsetYFx + fxMul(fxSin(orbiter.orbitAngleAng), radiusFx);
    orbiter.angleAng = orbiter.orbitAngleAng;
    for (const e of ctx.world.pools.enemies) {
      if (!isNonBossTarget(e) || (!hitsGround && e.layer === 'ground') || orbiter.hitUids.includes(e.uid)) continue;
      if (!fxWithinRadius(orbiter.x, orbiter.y, e.x, e.y, orbiter.radiusFx + e.radiusFx)) continue;
      if (ctx.damageEnemy(p, e, orbiter.damageSub, 'splash') <= 0) continue;
      pushHitUidRing(orbiter, e.uid);
      if (onHit !== null) onHit(ctx, p, orbiter, e);
    }
    if (!orbiter.ordnanceBreaker) continue;
    const liveBullets = ctx.world.pools.enemyBullets;
    for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
      const b = liveBullets[bi]!;
      if (!b.active || b.ordnanceKind === 'none') continue;
      if (!fxWithinRadius(orbiter.x, orbiter.y, b.x, b.y, orbiter.radiusFx + b.radiusFx)) continue;
      if (onOrdnance) onOrdnance(ctx, p, b);
      else ctx.cutOrdnance(p, b);
    }
  }
  return count;
}

/* ------------------------------------------------------------------ */
/* Per-pilot primitive driver                                          */
/* ------------------------------------------------------------------ */

/**
 * Advances every N2 planted anchor of `p` for this tick. Must run before the generic shot movement and the
 * shot-vs-enemy collision pass.
 */
export function stepPilotOverhaulShots(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, handler: WeaponBehaviorHandler): void {
  for (const s of ctx.world.pools.playerShots) {
    const shot = s as V07ShotSlotView;
    if (!shot.active || shot.pilot !== p.pilot) continue;
    if (shot.shotBehavior === SHOT_BEHAVIOR.ANCHOR && shot.anchorState === ANCHOR_STATE.PLANTED) stepPlantedAnchor(ctx, p, shot, handler);
  }
}
