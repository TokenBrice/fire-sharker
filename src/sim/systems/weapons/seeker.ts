/**
 * Fire Sharker Refit v2 — `wpn_seeker` (VX-5 Volt Wasp) Overhaul behaviors (docs/plans/refit-v2.md §6): the swarm
 * hits what you choose.
 *
 *   GUIDANCE (Focus) I Laser Guidance: focused volleys fly straight at a reticle 120 px ahead (no homing) →
 *            II Long Lock: held Focus pushes the reticle to 220 px over 60 ticks; guided hits shred 25% turret /
 *            hardpoint armor → III Designator Beacon: 60 ticks on one target under the reticle plants a 300-tick
 *            beacon every missile prioritizes (homing missiles lock it, guided missiles aim at it).
 *   STATIC (Flight)  I Graze Lock: grazes MARK the shooter (180 ticks); locked homing missiles switch to the nearest
 *            target you marked → II Counter-Battery: grazing a marked shooter's bullet JAMs it (20 ticks, scale 0) →
 *            III Lightning Rod: each graze launches one micro at the shooter now; the next salvo loses one micro.
 *   ESCORT (Role)    I Interceptor Micros: the first micro of every salvo hunts ordnance within 140 px of either pilot
 *            and cuts it → II Picket Line: with no ordnance it loiters 40 px ahead for 120 ticks as a cutting screen,
 *            then dives the nearest target → III Escort Ring: up to 6 ordnance-cutting drones; 3 orbit the partner
 *            while they are Alive within 96 px.
 *
 * Registers (`p.overhaulRegs`): 0 = reticle X, 1 = reticle Y (Fx, plane-relative, written by `stepPilot`),
 * 2 = reticle distance (Fx, 0 = not yet placed), 3 = designator candidate uid + 1, 4 = designator hold ticks,
 * 5 = beacon uid + 1, 6 = beacon expiry tick, 7 = Lightning Rod micro debt.
 *
 * Missile roles ride in `shot.tendrilIdx` (a Flamer-only field the Wasp never uses): −1 homing, 1 guided,
 * 2 interceptor (`homingTargetUid` = ordnance uid, steered here, not by the homing step), 10..14 picket lane.
 */
import { getWeaponTier, type ProjectileEmitterDef, type WeaponTierDef } from '@content/types';
import { BPS_ONE, PLAYFIELD_H_FX, PLAYFIELD_W_FX, SEEKER_ACQUIRE_MARGIN_FX, SEEKER_MIN_ACQUIRE_Y_FX } from '@sim/constants';
import {
  ANGLE_UP,
  clampInt,
  divTrunc,
  fanOffset,
  fxAtan2,
  fxCos,
  fxDistSq,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  fxWithinRadius,
  intSqrt,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import type { EnemyBulletSlot, EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import {
  FAMILY_FLIGHT,
  FAMILY_FOCUS,
  FAMILY_ROLE,
  SEEKER_LAUNCH_COAST_TICKS,
  SHOT_BEHAVIOR,
  cardParams,
  ownedRank,
  resetOverhaulVolley,
  resolveVolleyRanks,
  type BossHitGeometry,
  type OverhaulVolleyState,
  type V07PilotWeaponView,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
  type WeaponBehaviorHandler,
} from './behavior';
import {
  ORBIT_CENTER,
  ORBIT_HIT_DAMAGE_BPS,
  SEEKER_BASE_TURN_ANG,
  SEEKER_WING_POD_OFFSET_X_FX,
  countPilotOrbiters,
  emitTierVolley,
  laneCenterReachFx,
  laneHitsTarget,
  spawnOrbiter,
  spawnShotAt,
  syncOrStepPilotOrbiters,
} from './shared';

/* ------------------------------------------------------------------ */
/* Registers, roles and card defaults                                  */
/* ------------------------------------------------------------------ */

export const WASP_REG = {
  RETICLE_X: 0,
  RETICLE_Y: 1,
  RETICLE_DIST: 2,
  LOCK_UID: 3,
  LOCK_TICKS: 4,
  BEACON_UID: 5,
  BEACON_UNTIL: 6,
  ROD_DEBT: 7,
} as const;

/** `shot.tendrilIdx` missile roles. */
export const WASP_ROLE = {
  HOMING: -1,
  GUIDED: 1,
  INTERCEPT: 2,
  /** Picket lanes `PICKET .. PICKET + 4` (lateral slot of the loiter screen). */
  PICKET: 10,
} as const;

const ANGLE_MASK = 1023;
/** Card fallbacks (the catalog carries the live values). */
const RETICLE_RANGE_FX = 30_720;
const RETICLE_MAX_RANGE_FX = 56_320;
const RETICLE_HOLD_TICKS = 60;
const LONG_LOCK_SHRED_BPS = 2_500;
const BEACON_TICKS = 300;
const GRAZE_MARK_TICKS = 180;
const INTERCEPT_RANGE_FX = 35_840;
const PICKET_TICKS = 120;
const PICKET_OFFSET_FX = 10_240;
/** Designator sight line: a target counts as under the reticle within 8 px of the plane → reticle line. */
const SIGHT_HALF_WIDTH_FX = 2_048;
/** Picket screen lanes (lateral offsets from the plane: 0, ∓16 px, ∓32 px). */
const PICKET_LANE_COUNT = 5;
const PICKET_LANE_OFFSETS_FX: readonly number[] = [0, -4_096, 4_096, -8_192, 8_192];
/** Interceptor pursuit authority (Angle1024 per tick). */
const INTERCEPT_TURN_ANG = 48;
/** Lightning Rod: at most 2 micros borrowed ahead of the salvos that repay them (DPS-neutral). */
const ROD_DEBT_CAP = 2;
const ROD_PROC_KEY = 3;
/** Escort Ring drones persist 10 s; one is topped up per tick while the ring is short. */
const ESCORT_DRONE_LIFETIME_TICKS = 600;
const ESCORT_DRONE_KIND = 0;
const CRUISE_SHOT_CLASS = 3;

/**
 * Ghost-flight mirror of the live homing step (`enemies.ts` `stepHomingAndRicochetShots` + `stepPlayerShots`):
 * 4-tick retarget cadence, +12 Ang/t terminal snap from age 16, 64 px homing cull margin.
 */
const GHOST_RETARGET_TICKS = 4;
const GHOST_CULL_MARGIN_FX = 16_384;
/** Terminal snap: +12 Ang/t steering once a missile is 16t old. */
const SEEKER_TERMINAL_SNAP_AGE = 16;
const SEEKER_TERMINAL_SNAP_TURN_ANG = 12;

/**
 * Speed a homing shot keeps while steering: its true velocity magnitude at every tier, so a missile never
 * bleeds speed on a diagonal heading (v0.9 fix of the v0.7 bare-tier `max(|vx|, |vy|)` stall). `mask` is kept
 * for the call sites' signature.
 */
export function seekerSteerSpeedFx(_mask: number, vx: number, vy: number): number {
  return intSqrt(vx * vx + vy * vy);
}

/** No Wasp card relocks instantly: a lost lock waits for the 4-tick retarget cadence. */
export function seekerInstantRelock(_mask: number): boolean {
  return false;
}

/** Terminal snap steering bonus (Angle1024/t): a flat +12 from age 16 for every missile and mask. */
export function seekerTerminalSnapAng(_mask: number, ageTicks: number): number {
  return ageTicks < SEEKER_TERMINAL_SNAP_AGE ? 0 : SEEKER_TERMINAL_SNAP_TURN_ANG;
}

/* ------------------------------------------------------------------ */
/* Boss calibration model                                              */
/* ------------------------------------------------------------------ */

/** On-screen acquisition window of the live seeker (`isEligibleSeekerTarget`) for a static boss part. */
function ghostLockable(geo: BossHitGeometry): boolean {
  return (
    geo.ty >= SEEKER_MIN_ACQUIRE_Y_FX &&
    geo.tx >= SEEKER_ACQUIRE_MARGIN_FX &&
    geo.tx <= PLAYFIELD_W_FX - SEEKER_ACQUIRE_MARGIN_FX &&
    geo.ty <= PLAYFIELD_H_FX - SEEKER_ACQUIRE_MARGIN_FX
  );
}

/**
 * Flies one homing missile through the exact live tick order (homing step → move / cull → swept-segment collision)
 * against the static target in `geo`; returns true when it lands before its fuel runs out.
 */
function seekerGhostHits(x0: number, y0: number, angleAng: number, speedFx: number, radiusFx: number, maxAgeTicks: number, lockable: boolean, geo: BossHitGeometry): boolean {
  let x = x0;
  let y = y0;
  let ang = angleAng & ANGLE_MASK;
  let vx = fxMul(fxCos(ang), speedFx);
  let vy = fxMul(fxSin(ang), speedFx);
  let timer = SEEKER_LAUNCH_COAST_TICKS;
  let locked = false;
  const r = radiusFx + geo.tr;
  for (let age = 0; age <= maxAgeTicks; age++) {
    if (timer > 0) timer -= 1;
    if (timer <= 0) {
      timer = GHOST_RETARGET_TICKS;
      if (lockable) locked = true;
    }
    if (locked) {
      const desired = fxAtan2(geo.ty - y, geo.tx - x) & ANGLE_MASK;
      let diff = (desired - ang) & ANGLE_MASK;
      if (diff >= 512) diff -= 1024;
      const turn = SEEKER_BASE_TURN_ANG + seekerTerminalSnapAng(0, age);
      ang = (ang + clampInt(diff, -turn, turn)) & ANGLE_MASK;
      const speed = seekerSteerSpeedFx(0, vx, vy);
      vx = fxMul(fxCos(ang), speed);
      vy = fxMul(fxSin(ang), speed);
    }
    const px = x;
    const py = y;
    x += vx;
    y += vy;
    if (age + 1 > maxAgeTicks) return false;
    if (x < -GHOST_CULL_MARGIN_FX || x > PLAYFIELD_W_FX + GHOST_CULL_MARGIN_FX || y < -GHOST_CULL_MARGIN_FX || y > PLAYFIELD_H_FX + GHOST_CULL_MARGIN_FX) return false;
    if (geo.tx + r < minInt(px, x) || geo.tx - r > maxInt(px, x) || geo.ty + r < minInt(py, y) || geo.ty - r > maxInt(py, y)) continue;
    if (fxSegmentHitsCircle(px, py, x, y, geo.tx, geo.ty, r)) return true;
  }
  return false;
}

/** Steady-state reticle distance of a held Focus at GUIDANCE rank `rank` (Long Lock fully pushed out). */
function steadyReticleFx(tables: V07WeaponTables, rank: number): number {
  const prm = cardParams(tables, 'wpn_seeker', FAMILY_FOCUS, rank);
  return rank >= 2 ? (prm.reticleMaxRangeFx ?? RETICLE_MAX_RANGE_FX) : (prm.reticleRangeFx ?? RETICLE_RANGE_FX);
}

/**
 * Σ `damageSub × BPS_ONE` of every boss-capable missile of the volley `mask` fires in that FOCUS state that lands on
 * `geo`: homing missiles fly the live ghost; guided missiles (focused GUIDANCE) fly a straight lane to the reticle
 * point (to the part itself with a Designator Beacon); a Picket Line micro loiters and then dives, so it lands
 * whenever the part is lockable. Interceptors, Lightning Rod launches and their debt need ordnance or grazes and
 * fire the plain volley otherwise; Escort drones are non-boss.
 */
function waspVolleyExpectation(tables: V07WeaponTables, tierDef: WeaponTierDef, mask: number, geo: BossHitGeometry, focused: boolean): number {
  const rankGuidance = ownedRank(mask, FAMILY_FOCUS);
  const guided = focused && rankGuidance >= 1;
  const picket = ownedRank(mask, FAMILY_ROLE) >= 2;
  const aimAtTarget = rankGuidance >= 3;
  const aimDist = guided ? steadyReticleFx(tables, rankGuidance) : 0;
  const lockable = ghostLockable(geo);
  let micro = 0;
  let e = 0;
  for (const em of tierDef.emitters) {
    const maxAgeTicks = maxInt(1, divTrunc(em.rangeFx, maxInt(1, em.speedFx)));
    const reach = laneCenterReachFx(em.rangeFx, em.speedFx, 0, em.hitboxRadiusFx);
    const isMicro = em.shotClass !== CRUISE_SHOT_CLASS;
    const half = em.count >> 1;
    for (let i = 0; i < em.count; i++) {
      const microOrdinal = isMicro ? micro++ : -1;
      let hits: boolean;
      if (picket && microOrdinal === 0) {
        hits = lockable;
      } else {
        const x0 = em.count >= 2 ? geo.cx + (i < half ? -SEEKER_WING_POD_OFFSET_X_FX : SEEKER_WING_POD_OFFSET_X_FX) : geo.cx + (em.offsetXFx ?? 0);
        const y0 = geo.cy - em.muzzleOffsetFx;
        if (guided) {
          const ax = aimAtTarget ? geo.tx : geo.cx;
          const ay = aimAtTarget ? geo.ty : geo.cy - aimDist;
          hits = laneHitsTarget(x0, y0, fxAtan2(ay - y0, ax - x0) & ANGLE_MASK, em.hitboxRadiusFx, reach, geo);
        } else {
          const ang = (ANGLE_UP + fanOffset(em.spreadAng, em.count, i)) & ANGLE_MASK;
          hits = seekerGhostHits(x0, y0, ang, em.speedFx, em.hitboxRadiusFx, maxAgeTicks, lockable, geo);
        }
      }
      if (hits) e += em.damageSub * BPS_ONE;
    }
  }
  return e;
}

/* ------------------------------------------------------------------ */
/* Targets                                                             */
/* ------------------------------------------------------------------ */

/** Mirror of the live seeker acquisition rule (`enemies.ts` `isEligibleSeekerTarget`): on-screen, no armored core. */
function isWaspTarget(world: WorldState, e: EnemySlot): boolean {
  if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0) return false;
  if (e.y < SEEKER_MIN_ACQUIRE_Y_FX || e.x < SEEKER_ACQUIRE_MARGIN_FX || e.x > PLAYFIELD_W_FX - SEEKER_ACQUIRE_MARGIN_FX || e.y > PLAYFIELD_H_FX - SEEKER_ACQUIRE_MARGIN_FX) {
    return false;
  }
  if (e.bossPartId === null) return e.shutterOpen;
  if (world.boss.coreUids.includes(e.uid)) return !e.coreArmoredAtTickStart;
  return e.shutterOpen;
}

function findEnemyByUid(world: WorldState, uid: number): EnemySlot | null {
  if (uid < 0) return null;
  for (const e of world.pools.enemies) if (e.active && e.uid === uid && e.hpSub > 0) return e;
  return null;
}

function findOrdnanceByUid(world: WorldState, uid: number): EnemyBulletSlot | null {
  if (uid < 0) return null;
  for (const b of world.pools.enemyBullets) if (b.active && b.uid === uid && b.ordnanceKind !== 'none') return b;
  return null;
}

/** Nearest acquirable target to (`x`, `y`). */
function nearestWaspTarget(world: WorldState, x: number, y: number): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestDistSq = 0;
  for (const e of world.pools.enemies) {
    if (!isWaspTarget(world, e)) continue;
    const d = fxDistSq(e.x - x, e.y - y);
    if (best === null || d < bestDistSq) {
      best = e;
      bestDistSq = d;
    }
  }
  return best;
}

/** Nearest acquirable target `p` has marked (Graze Lock). */
function nearestMarkedTarget(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestDistSq = 0;
  for (const e of ctx.world.pools.enemies) {
    if (!isWaspTarget(ctx.world, e) || !ctx.isMarkedBy(p, e)) continue;
    const d = fxDistSq(e.x - p.x, e.y - p.y);
    if (best === null || d < bestDistSq) {
      best = e;
      bestDistSq = d;
    }
  }
  return best;
}

/** First acquirable target on the plane → reticle sight line (what guided missiles strike). */
function sightTarget(world: WorldState, x: number, y: number, distFx: number): EnemySlot | null {
  let best: EnemySlot | null = null;
  for (const e of world.pools.enemies) {
    if (!isWaspTarget(world, e)) continue;
    const r = e.radiusFx + SIGHT_HALF_WIDTH_FX;
    if (e.x < x - r || e.x > x + r || e.y > y + e.radiusFx || e.y < y - distFx - e.radiusFx) continue;
    if (best === null || e.y > best.y) best = e;
  }
  return best;
}

/** Live Designator Beacon target of `p` (clears an expired or lost beacon). */
function liveBeacon(world: WorldState, p: V07PilotWeaponView): EnemySlot | null {
  const regs = p.overhaulRegs;
  if (regs[WASP_REG.BEACON_UID]! === 0) return null;
  const e = world.tick > regs[WASP_REG.BEACON_UNTIL]! ? null : findEnemyByUid(world, regs[WASP_REG.BEACON_UID]! - 1);
  if (e === null) {
    regs[WASP_REG.BEACON_UID] = 0;
    regs[WASP_REG.BEACON_UNTIL] = 0;
  }
  return e;
}

/* ------------------------------------------------------------------ */
/* Missile roles                                                       */
/* ------------------------------------------------------------------ */

function microEmitter(tierDef: WeaponTierDef): ProjectileEmitterDef {
  return tierDef.emitters[tierDef.emitters.length - 1]!;
}

function aimShot(shot: V07ShotSlotView, x: number, y: number, speedFx: number): void {
  const ang = fxAtan2(y - shot.y, x - shot.x) & ANGLE_MASK;
  shot.angleAng = ang;
  shot.vx = fxMul(fxCos(ang), speedFx);
  shot.vy = fxMul(fxSin(ang), speedFx);
}

/** Hands a guided / picket / interceptor missile back to the live homing step, locked on `target` when given. */
function releaseToHoming(shot: V07ShotSlotView, target: EnemySlot | null, speedFx: number): void {
  shot.tendrilIdx = WASP_ROLE.HOMING;
  shot.turnRateAng = SEEKER_BASE_TURN_ANG;
  shot.homingTargetUid = target === null ? -1 : target.uid;
  shot.retargetTimerTicks = 0;
  if (shot.vx === 0 && shot.vy === 0) {
    shot.angleAng = ANGLE_UP;
    shot.vy = -speedFx;
  }
}

function makeInterceptor(shot: V07ShotSlotView, b: EnemyBulletSlot, speedFx: number): void {
  shot.tendrilIdx = WASP_ROLE.INTERCEPT;
  shot.turnRateAng = 0;
  shot.homingTargetUid = b.uid;
  shot.retargetTimerTicks = 0;
  aimShot(shot, b.x, b.y, speedFx);
}

/** Cuts the first destructible ordnance the missile's swept segment touched this tick; the missile is spent. */
function cutTouchedOrdnance(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView): boolean {
  for (const b of ctx.world.pools.enemyBullets) {
    if (!b.active || b.ordnanceKind === 'none') continue;
    const r = shot.radiusFx + b.radiusFx;
    if (b.x + r < minInt(shot.prevX, shot.x) || b.x - r > maxInt(shot.prevX, shot.x) || b.y + r < minInt(shot.prevY, shot.y) || b.y - r > maxInt(shot.prevY, shot.y)) continue;
    if (!fxSegmentHitsCircle(shot.prevX, shot.prevY, shot.x, shot.y, b.x, b.y, r)) continue;
    if (!ctx.cutOrdnance(p, b)) continue;
    shot.active = false;
    return true;
  }
  return false;
}

/** Interceptor pursuit: chase the tagged round (or the nearest one in range), else fall back to picket / homing. */
function stepInterceptor(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, rankEscort: number, picketTicks: number, nearestOrd: EnemyBulletSlot | null, speedFx: number): void {
  if (cutTouchedOrdnance(ctx, p, shot)) return;
  let b = findOrdnanceByUid(ctx.world, shot.homingTargetUid);
  if (b === null) b = nearestOrd;
  if (b === null) {
    if (rankEscort >= 2 && shot.ageTicks < picketTicks) {
      shot.tendrilIdx = WASP_ROLE.PICKET + (shot.uid % PICKET_LANE_COUNT);
      shot.homingTargetUid = -1;
    } else {
      releaseToHoming(shot, null, speedFx);
    }
    return;
  }
  shot.homingTargetUid = b.uid;
  const desired = fxAtan2(b.y - shot.y, b.x - shot.x) & ANGLE_MASK;
  let diff = (desired - shot.angleAng) & ANGLE_MASK;
  if (diff >= 512) diff -= 1024;
  shot.angleAng = (shot.angleAng + clampInt(diff, -INTERCEPT_TURN_ANG, INTERCEPT_TURN_ANG)) & ANGLE_MASK;
  const speed = maxInt(speedFx, seekerSteerSpeedFx(0, shot.vx, shot.vy));
  shot.vx = fxMul(fxCos(shot.angleAng), speed);
  shot.vy = fxMul(fxSin(shot.angleAng), speed);
}

/** Picket: hold the screen slot ahead of the plane (cutting ordnance it touches), intercept, or dive when it expires. */
function stepPicket(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  picketTicks: number,
  loiterOffsetFx: number,
  nearestOrd: EnemyBulletSlot | null,
  preferred: EnemySlot | null,
  speedFx: number,
): void {
  if (cutTouchedOrdnance(ctx, p, shot)) return;
  if (nearestOrd !== null) {
    makeInterceptor(shot, nearestOrd, speedFx);
    return;
  }
  if (shot.ageTicks >= picketTicks) {
    releaseToHoming(shot, preferred ?? nearestWaspTarget(ctx.world, shot.x, shot.y), speedFx);
    return;
  }
  const tx = p.x + PICKET_LANE_OFFSETS_FX[shot.tendrilIdx - WASP_ROLE.PICKET]!;
  const ty = p.y - loiterOffsetFx;
  if (fxWithinRadius(shot.x, shot.y, tx, ty, speedFx)) {
    // On station: ride the slot with the plane (the swept segment still covers the slide).
    shot.x = tx;
    shot.y = ty;
    shot.vx = 0;
    shot.vy = 0;
    shot.angleAng = ANGLE_UP;
  } else {
    aimShot(shot, tx, ty, speedFx);
  }
}

/* ------------------------------------------------------------------ */
/* Per-volley scratch (module-level: zero allocation)                  */
/* ------------------------------------------------------------------ */

const FIRE = {
  guided: false,
  aimX: 0,
  aimY: 0,
  intercept: null as EnemyBulletSlot | null,
  picket: false,
  lane: 0,
  skipLastMicro: false,
};

/** Primary tag: guided lanes, the interceptor / picket micro and the Lightning Rod repayment. */
function tagWaspMissile(
  ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: ProjectileEmitterDef,
  volley: OverhaulVolleyState,
): void {
  if (emitter.shotClass !== CRUISE_SHOT_CLASS) {
    const ordinal = volley.microCounter;
    volley.microCounter += 1;
    if (FIRE.skipLastMicro && ordinal === volley.microsPerVolley - 1) {
      // Lightning Rod repayment: this micro already flew at a grazed shooter.
      shot.active = false;
      return;
    }
    if (ordinal === 0 && (FIRE.intercept !== null || FIRE.picket)) {
      // Picket Line: the escort micro may loiter (as a picket, or once its round is gone), so it gets the extra life.
      if (volley.rank2 >= 2) shot.maxAgeTicks += cardParams(ctx.tables, 'wpn_seeker', FAMILY_ROLE, volley.rank2).durationTicks ?? PICKET_TICKS;
      if (FIRE.intercept !== null) {
        makeInterceptor(shot, FIRE.intercept, emitter.speedFx);
      } else {
        shot.tendrilIdx = WASP_ROLE.PICKET + FIRE.lane;
        shot.turnRateAng = 0;
        shot.homingTargetUid = -1;
        shot.retargetTimerTicks = 0;
      }
      return;
    }
  }
  if (!FIRE.guided) return;
  shot.tendrilIdx = WASP_ROLE.GUIDED;
  shot.turnRateAng = 0;
  shot.retargetTimerTicks = 0;
  aimShot(shot, FIRE.aimX, FIRE.aimY, emitter.speedFx);
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export const SEEKER_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(_tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    resolveVolleyRanks(volley, p.upgradeMask);
    let micros = 0;
    for (const em of tierDef.emitters) if (em.shotClass !== CRUISE_SHOT_CLASS) micros += em.count;
    volley.microsPerVolley = micros;
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    SEEKER_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    const regs = p.overhaulRegs;
    FIRE.guided = p.focused && volley.rank0 >= 1;
    if (FIRE.guided) {
      // Plane-relative reticle from `stepPilot` (`p.x`/`p.y` may be a Phantom Echo here); a beacon takes the aim.
      const beacon = volley.rank0 >= 3 ? liveBeacon(ctx.world, p) : null;
      if (beacon !== null) {
        FIRE.aimX = beacon.x;
        FIRE.aimY = beacon.y;
      } else if (regs[WASP_REG.RETICLE_DIST]! > 0) {
        FIRE.aimX = regs[WASP_REG.RETICLE_X]!;
        FIRE.aimY = regs[WASP_REG.RETICLE_Y]!;
      } else {
        FIRE.aimX = p.x;
        FIRE.aimY = p.y - steadyReticleFx(ctx.tables, 1);
      }
    }
    FIRE.intercept =
      volley.rank2 >= 1 ? ctx.nearestOrdnanceToAnyPilot(cardParams(ctx.tables, 'wpn_seeker', FAMILY_ROLE, volley.rank2).interceptRangeFx ?? INTERCEPT_RANGE_FX) : null;
    FIRE.picket = volley.rank2 >= 2 && FIRE.intercept === null;
    FIRE.lane = volley.volleyOrdinal % PICKET_LANE_COUNT;
    FIRE.skipLastMicro = regs[WASP_REG.ROD_DEBT]! > 0 && volley.microsPerVolley >= 2;
    if (FIRE.skipLastMicro) regs[WASP_REG.ROD_DEBT] = regs[WASP_REG.ROD_DEBT]! - 1;
    emitTierVolley(ctx, p, tierDef, params, volley, tagWaspMissile);
    FIRE.intercept = null;
  },

  onShotHit(ctx, _p, shot, enemy) {
    // Long Lock: guided hits shred turret / hardpoint armor (never a core's).
    if (shot.tendrilIdx !== WASP_ROLE.GUIDED || enemy.bossPartId === null || ctx.world.boss.coreUids.includes(enemy.uid)) return;
    const rank = ownedRank(shot.upgradeMask, FAMILY_FOCUS);
    if (rank < 2) return;
    ctx.shredArmor(enemy, cardParams(ctx.tables, 'wpn_seeker', FAMILY_FOCUS, rank).armorPenBps ?? LONG_LOCK_SHRED_BPS);
  },

  onShotKill() {},

  onFuseTrigger() {
    return true;
  },

  onAnchorPulse() {},

  stepOrbiters(ctx, p) {
    syncOrStepPilotOrbiters(ctx, p, null);
  },

  stepPilot(ctx, p) {
    const mask = p.upgradeMask;
    if (mask === 0) return;
    const world = ctx.world;
    const regs = p.overhaulRegs;
    const rankGuidance = ownedRank(mask, FAMILY_FOCUS);
    const rankStatic = ownedRank(mask, FAMILY_FLIGHT);
    const rankEscort = ownedRank(mask, FAMILY_ROLE);

    if (rankGuidance >= 1) {
      // Reticle: 120 px ahead; Long Lock pushes it to 220 px over the first 60 focused ticks.
      const prm = cardParams(ctx.tables, 'wpn_seeker', FAMILY_FOCUS, rankGuidance);
      const base = prm.reticleRangeFx ?? RETICLE_RANGE_FX;
      let dist = base;
      if (rankGuidance >= 2) {
        const hold = maxInt(1, prm.focusHoldTicks ?? RETICLE_HOLD_TICKS);
        dist = base + divTrunc(((prm.reticleMaxRangeFx ?? RETICLE_MAX_RANGE_FX) - base) * minInt(p.focusHeldTicks, hold), hold);
      }
      regs[WASP_REG.RETICLE_X] = p.x;
      regs[WASP_REG.RETICLE_Y] = p.y - dist;
      regs[WASP_REG.RETICLE_DIST] = dist;
      if (rankGuidance >= 3) {
        // Designator Beacon: the same target under the focused reticle for 60 ticks; holding it keeps the beacon fresh.
        const target = p.focused ? sightTarget(world, p.x, p.y, dist) : null;
        if (target === null) {
          regs[WASP_REG.LOCK_UID] = 0;
          regs[WASP_REG.LOCK_TICKS] = 0;
        } else if (regs[WASP_REG.LOCK_UID]! === target.uid + 1) {
          regs[WASP_REG.LOCK_TICKS] = regs[WASP_REG.LOCK_TICKS]! + 1;
        } else {
          regs[WASP_REG.LOCK_UID] = target.uid + 1;
          regs[WASP_REG.LOCK_TICKS] = 1;
        }
        if (target !== null && regs[WASP_REG.LOCK_TICKS]! >= (prm.focusHoldTicks ?? RETICLE_HOLD_TICKS)) {
          if (regs[WASP_REG.BEACON_UID]! !== target.uid + 1) ctx.emitProc(p, 'breach_beacon', target.x, target.y);
          regs[WASP_REG.BEACON_UID] = target.uid + 1;
          regs[WASP_REG.BEACON_UNTIL] = world.tick + (prm.markTicks ?? BEACON_TICKS);
        }
      }
    }

    // Preferred homing target: the beacon, else (Graze Lock) the nearest target you marked.
    let preferred = rankGuidance >= 3 ? liveBeacon(world, p) : null;
    if (preferred !== null && !isWaspTarget(world, preferred)) preferred = null;
    if (preferred === null && rankStatic >= 1) preferred = nearestMarkedTarget(ctx, p);

    if (preferred !== null || rankEscort >= 1) {
      const speedFx = microEmitter(getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel)).speedFx;
      const escort = rankEscort >= 1 ? cardParams(ctx.tables, 'wpn_seeker', FAMILY_ROLE, rankEscort) : null;
      const nearestOrd = escort !== null ? ctx.nearestOrdnanceToAnyPilot(escort.interceptRangeFx ?? INTERCEPT_RANGE_FX) : null;
      const picketTicks = escort?.durationTicks ?? PICKET_TICKS;
      const loiterOffsetFx = escort?.loiterOffsetFx ?? PICKET_OFFSET_FX;
      for (const s of world.pools.playerShots) {
        const shot = s as V07ShotSlotView;
        if (!shot.active || shot.pilot !== p.pilot || shot.weaponId !== 'wpn_seeker' || shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD) continue;
        const role = shot.tendrilIdx;
        if (role === WASP_ROLE.INTERCEPT) {
          stepInterceptor(ctx, p, shot, rankEscort, picketTicks, nearestOrd, speedFx);
        } else if (role >= WASP_ROLE.PICKET) {
          stepPicket(ctx, p, shot, picketTicks, loiterOffsetFx, nearestOrd, preferred, speedFx);
        } else if (
          role === WASP_ROLE.HOMING &&
          preferred !== null &&
          shot.turnRateAng > 0 &&
          !shot.isShrapnel &&
          // Only missiles past their launch coast (already locked) switch, so the delayed turn (D-057) holds.
          shot.homingTargetUid >= 0 &&
          shot.homingTargetUid !== preferred.uid
        ) {
          shot.homingTargetUid = preferred.uid;
        }
      }
    }

    if (rankEscort >= 3) {
      // Escort Ring: top the ring up one drone per tick (around the plane, never a Phantom Echo); 3 guard the partner.
      const prm = cardParams(ctx.tables, 'wpn_seeker', FAMILY_ROLE, 3);
      const cap = prm.orbitCap ?? 6;
      if (world.players[p.pilot].status === 'Alive' && countPilotOrbiters(ctx, p.pilot) < cap) {
        let tierTotal = 0;
        for (const em of getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel).emitters) tierTotal += em.damageSub * em.count;
        spawnOrbiter(ctx, p, prm.orbitRadiusFx ?? 6_144, prm.orbitAngVelAng ?? 12, scaleBps(tierTotal, ORBIT_HIT_DAMAGE_BPS), ESCORT_DRONE_LIFETIME_TICKS, true, ESCORT_DRONE_KIND);
      }
      const partner = world.players[p.pilot === 0 ? 1 : 0];
      const guard =
        world.players[p.pilot].status === 'Alive' &&
        partner.active &&
        partner.status === 'Alive' &&
        fxWithinRadius(p.x, p.y, partner.x, partner.y, prm.partnerRangeFx ?? 24_576);
      let k = 0;
      const partnerCount = prm.partnerOrbitCount ?? 3;
      for (const s of world.pools.playerShots) {
        const orbiter = s as V07ShotSlotView;
        if (!orbiter.active || orbiter.pilot !== p.pilot || orbiter.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
        orbiter.orbitCenterPilot = guard && k < partnerCount ? partner.pilot : ORBIT_CENTER.OWNER;
        k += 1;
      }
    }
  },

  onGraze(ctx, p, b) {
    const rankStatic = ownedRank(p.upgradeMask, FAMILY_FLIGHT);
    if (rankStatic === 0) return;
    const shooter = findEnemyByUid(ctx.world, b.sourceEnemyUid);
    if (shooter === null) return;
    const prm = cardParams(ctx.tables, 'wpn_seeker', FAMILY_FLIGHT, rankStatic);
    const wasMarked = ctx.isMarkedBy(p, shooter);
    ctx.markEnemy(p, shooter, prm.markTicks ?? GRAZE_MARK_TICKS);
    // Counter-Battery: a second graze on a marked shooter jams it (boss parts by the §4.3 rule; cores never).
    if (rankStatic >= 2 && wasMarked) ctx.jamEnemy(p, shooter, prm.jamTicks ?? 20, prm.jamScaleBps ?? 0);
    if (rankStatic < 3) return;
    // Lightning Rod: borrow one micro from the next salvo and launch it at the shooter now.
    const regs = p.overhaulRegs;
    if (regs[WASP_REG.ROD_DEBT]! >= ROD_DEBT_CAP || !ctx.procAllowed(p, ROD_PROC_KEY, prm.procsPerTick ?? 1)) return;
    const micro = microEmitter(getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel));
    const y0 = p.y - micro.muzzleOffsetFx;
    const ang = fxAtan2(shooter.y - y0, shooter.x - p.x) & ANGLE_MASK;
    const maxAgeTicks = maxInt(1, divTrunc(micro.rangeFx, maxInt(1, micro.speedFx)));
    const shot = spawnShotAt(ctx, p, p.x, y0, ang, micro.speedFx, micro.hitboxRadiusFx, micro.damageSub, micro.pierce, maxAgeTicks, micro.rangeFx);
    if (shot === null) return;
    shot.turnRateAng = SEEKER_BASE_TURN_ANG;
    shot.homingTargetUid = shooter.uid;
    shot.retargetTimerTicks = 0;
    shot.shotClass = micro.shotClass ?? 0;
    regs[WASP_REG.ROD_DEBT] = regs[WASP_REG.ROD_DEBT]! + 1;
    ctx.emitProc(p, 'swarm_echo', p.x, y0);
  },

  onBomb() {},

  hitDamageSub(_ctx, _p, _shot, _e, dmgSub) {
    return dmgSub;
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo, focused) {
    return waspVolleyExpectation(tables, tierDef, mask, geo, mask !== 0 && focused);
  },
};
