/**
 * Fire Sharker Overhauls v4 — `wpn_seeker` (VX-5 Volt Wasp) Overhaul behaviors (docs/plans/overhauls-v4.md §3, cards
 * from overhauls-v3.md §4): the swarm hits what you choose, with no card taking anything away (D-077).
 *
 *   GUIDANCE (Focus)  I Laser Guidance: focused volleys fly straight at a reticle 120 px ahead and strike stage enemies
 *            for +30% (the Focus form); a guided missile that reaches the empty reticle point without striking anything
 *            resumes normal homing, turned straight onto its new target (W10d: a part inside its turning circle is
 *            reached, not circled) → II Long Lock: held Focus pushes the reticle to 240 px over 45 ticks; guided hits
 *            stack armor penetration on the stage target they strike (+10% per hit, max 50%) → III Designator Beacon:
 *            45 ticks on one target under the focused reticle plants a 360-tick beacon. Missiles prefer it: it wins
 *            homing whenever it lies within a missile's remaining flight (fuel × speed), else they home normally; the
 *            reach is re-checked every tick, and a beacon lock that falls out of reach is released at once. Your
 *            missiles deal +40% to it, and so do your partner's shots vs stage foes while you are Alive.
 *   STATIC (Flight)   I Graze Lock: grazes MARK the shooter (240 ticks); marked targets draw your homing and take +25%
 *            from your missiles → II Counter-Battery: grazing a marked shooter's bullet JAMs it (60 ticks, scale 0;
 *            boss parts by the JAM rule) → III Lightning Rod: every graze builds graze heat and fires a free non-boss
 *            micro at a stage shooter (one per 10 ticks).
 *   ESCORT (Role)     I Interceptor Micros: 2 extra micros on top of every salvo hunt ordnance within 160 px of either
 *            pilot, then nearby aircraft → II Picket Line: before hunting aircraft, fill a 180-tick screen 40 px ahead
 *            (max 10) that cuts ordnance and slows enemy bullets to 60% → III Escort Ring: 6 ordnance-cutting drones
 *            JAM the stage enemies they touch (40 ticks); 3 guard the partner within 96 px.
 *
 * Boss share (D-076). Stage bonuses live in `hitDamageSub` and never touch boss parts; bosses feel the cards
 * through the declared floor / peak. The condition is the swing-weighted share of the owned conditional cards that a
 * hit meets (`waspConditionBps`): GUIDANCE I/II on guided shots (fire-time stamp `conditionBps = 10_000`), GUIDANCE III
 * on your live beacon, STATIC III by graze heat. `bossVolleyExpectation` models the geometry only, per missile: homing
 * ghosts, guided flights to the reticle (to the part where a beacon can stand on it) that turn onto the part and home
 * on from there. No Wasp card costs anything (v4), so nothing is priced into the volley or the model. Escort micros
 * (interceptors, pickets) and Lightning Rod's free micros are extra non-boss micros (`isShrapnel`) on top of the full
 * salvo, so they add nothing the model would have to price. Long Lock shred and the partner's beacon bonus are
 * stage-only for the same reason (W8d).
 *
 * Registers (`p.overhaulRegs`): 0 = reticle distance (Fx, plane-relative, written by `stepPilot`; 0 = not placed),
 * 1 = designator candidate uid + 1, 2 = designator hold ticks, 3 = beacon uid + 1, 4 = beacon expiry tick,
 * 5 = graze heat (bps), 6 = next tick a Lightning Rod micro may launch, 7 = Long Lock shred: (uid + 1) × 16 + stacks.
 *
 * Missile roles ride in `shot.tendrilIdx` (a Flamer-only field the Wasp never uses): −1 homing, 1 guided,
 * 2 interceptor (`homingTargetUid` = ordnance uid, steered here, not by the homing step), 3 homing on the beacon by
 * preference (released when the beacon leaves its reach), 4 aircraft pursuit, 10..14 picket lane.
 * A guided missile carries the age at which it reaches its aim point in `shot.fuseTicksRemaining` (a FUSE-only field;
 * Wasp missiles are `SHOT_BEHAVIOR.STANDARD`, so nothing else reads or counts it down).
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
import { SLOW_FIELD_KIND, enemyIntangible, enemyOnAirLayer, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { pushSlowField } from '../overhaulCore';
import {
  FAMILY_FLIGHT,
  FAMILY_FOCUS,
  FAMILY_ROLE,
  SEEKER_LAUNCH_COAST_TICKS,
  SHOT_BEHAVIOR,
  cardBossFloorDeltaBps,
  cardBossPeakDeltaBps,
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
  emitTierVolley,
  spawnOrbiter,
  spawnShotAt,
  syncOrStepPilotOrbiters,
} from './shared';

/* ------------------------------------------------------------------ */
/* Registers, roles and card defaults                                  */
/* ------------------------------------------------------------------ */

export const WASP_REG = {
  RETICLE_DIST: 0,
  LOCK_UID: 1,
  LOCK_TICKS: 2,
  BEACON_UID: 3,
  BEACON_UNTIL: 4,
  GRAZE_HEAT: 5,
  ROD_READY_TICK: 6,
  SHRED: 7,
} as const;

/** `shot.tendrilIdx` missile roles. */
export const WASP_ROLE = {
  HOMING: -1,
  GUIDED: 1,
  INTERCEPT: 2,
  /** A homing missile the Designator Beacon preference assigned to the beacon (released when it leaves its reach). */
  BEACON: 3,
  /** Spare interceptor pursuing an aircraft until ordnance enters range. */
  AIR: 4,
  /** Picket lanes `PICKET .. PICKET + 4` (lateral slot of the loiter screen). */
  PICKET: 10,
} as const;

/** Stage-enemy damage multipliers of the Wasp cards (bps; boss parts take the declared floor / peak instead). */
export const WASP_DAMAGE_BPS = {
  /** Laser Guidance: guided missiles strike for +30%. */
  GUIDED: 13_000,
  /** Designator Beacon: your missiles and your partner's shots deal +40% to the beacon. */
  BEACON: 14_000,
  /** Graze Lock: marked targets take +25% from your missiles. */
  MARKED: 12_500,
} as const;

/** Lightning Rod graze heat: +2_500 bps per graze, −40 bps per tick (about one graze per second holds it full). */
export const GRAZE_HEAT_PER_GRAZE_BPS = 2_500;
export const GRAZE_HEAT_DECAY_BPS = 40;
/** Long Lock: armor penetration stacked per guided hit on the same target (max = the card's `armorPenBps`). */
export const SHRED_STEP_BPS = 1_000;
/** Picket Line: at most this many micros loiter on the screen at once (2 per lane). */
export const PICKET_CAP = 10;

const ANGLE_MASK = 1023;
/** Card fallbacks (the catalog carries the live values). */
const RETICLE_RANGE_FX = 30_720;
const RETICLE_MAX_RANGE_FX = 61_440;
const RETICLE_HOLD_TICKS = 45;
const SHRED_MAX_BPS = 5_000;
const BEACON_TICKS = 360;
const GRAZE_MARK_TICKS = 240;
const ROD_PERIOD_TICKS = 10;
const INTERCEPT_RANGE_FX = 40_960;
const INTERCEPTORS_PER_SALVO = 2;
const PICKET_TICKS = 180;
const PICKET_OFFSET_FX = 10_240;
const PICKET_SLOW_BPS = 6_000;
const RING_JAM_TICKS = 40;
/** Designator sight line: a target counts as under the reticle within 8 px of the plane → reticle line. */
const SIGHT_HALF_WIDTH_FX = 2_048;
/** Picket screen lanes (lateral offsets from the plane: 0, ∓16 px, ∓32 px). */
const PICKET_LANE_COUNT = 5;
const PICKET_LANE_OFFSETS_FX: readonly number[] = [0, -4_096, 4_096, -8_192, 8_192];
/** Picket slow field: a segment across the screen (±40 px), 10 px thick. */
const PICKET_SCREEN_HALF_FX = 10_240;
const PICKET_SCREEN_RADIUS_FX = 2_560;
/** Interceptor pursuit authority (Angle1024 per tick). */
const INTERCEPT_TURN_ANG = 48;
const ROD_PROC_KEY = 3;
/** Escort Ring drones persist 10 s; one is topped up per tick while the ring is short. */
const ESCORT_DRONE_LIFETIME_TICKS = 600;
const CRUISE_SHOT_CLASS = 3;
const SHRED_STACK_MASK = 15;
const SHRED_UID_SCALE = 16;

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
 * against the static target in `geo`; returns true when it lands before its fuel runs out. `coastTicks` is the
 * retarget timer it launches with: the launch coast for a homing missile, `arrival + 1` for a guided missile that
 * flies straight to its aim point and is handed to the homing step there (it locks at age `arrival`). `snapAge` is
 * that hand-off age: the released missile turns straight onto the target there (`snapHeading`), so it never circles a
 * part that sits inside its turning circle.
 */
function seekerGhostHits(
  x0: number,
  y0: number,
  angleAng: number,
  speedFx: number,
  radiusFx: number,
  maxAgeTicks: number,
  lockable: boolean,
  geo: BossHitGeometry,
  coastTicks: number = SEEKER_LAUNCH_COAST_TICKS,
  snapAge = -1,
): boolean {
  let x = x0;
  let y = y0;
  let ang = angleAng & ANGLE_MASK;
  let vx = fxMul(fxCos(ang), speedFx);
  let vy = fxMul(fxSin(ang), speedFx);
  let timer = coastTicks;
  let locked = false;
  const r = radiusFx + geo.tr;
  for (let age = 0; age <= maxAgeTicks; age++) {
    if (timer > 0) timer -= 1;
    if (timer <= 0) {
      timer = GHOST_RETARGET_TICKS;
      if (lockable) locked = true;
    }
    if (age === snapAge && lockable) {
      // Laser Guidance hand-off: the released missile turns straight onto its new target (`snapHeading`).
      ang = fxAtan2(geo.ty - y, geo.tx - x) & ANGLE_MASK;
      const speed = seekerSteerSpeedFx(0, vx, vy);
      vx = fxMul(fxCos(ang), speed);
      vy = fxMul(fxSin(ang), speed);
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
 * Age (ticks) at which a guided missile launched from (`x0`, `y0`) at `speedFx` reaches its aim point (`ax`, `ay`):
 * the first age whose flown distance covers the straight line. Laser Guidance hands it back to homing there.
 */
export function guidedArrivalAgeTicks(x0: number, y0: number, ax: number, ay: number, speedFx: number): number {
  const dx = ax - x0;
  const dy = ay - y0;
  const speed = maxInt(1, speedFx);
  return maxInt(1, divTrunc(intSqrt(dx * dx + dy * dy) + speed - 1, speed));
}

/** Escort micros per salvo (Interceptor Micros: `subShotCap` extra micros on top of the salvo). */
function interceptorsPerSalvo(tables: V07WeaponTables, rankEscort: number): number {
  return rankEscort >= 1 ? (cardParams(tables, 'wpn_seeker', FAMILY_ROLE, rankEscort).subShotCap ?? INTERCEPTORS_PER_SALVO) : 0;
}

/**
 * Designator Beacon geometry: a part the focused sight line covers (`sightTarget` from the volley centre with the
 * steady reticle distance) is where a held Focus plants the beacon, so guided missiles fly at the part itself there.
 */
function beaconStands(geo: BossHitGeometry, aimDistFx: number): boolean {
  const r = geo.tr + SIGHT_HALF_WIDTH_FX;
  return geo.tx >= geo.cx - r && geo.tx <= geo.cx + r && geo.ty <= geo.cy + geo.tr && geo.ty >= geo.cy - aimDistFx - geo.tr;
}

/**
 * Σ `damageSub × BPS_ONE` of every boss-capable missile of the volley `mask` fires in that FOCUS state that lands on
 * `geo`, flown per missile: homing missiles fly the live ghost; guided missiles (focused GUIDANCE) fly straight at the
 * reticle point (at the part itself where a Designator Beacon can stand on it) and, once there without a hit, turn
 * onto the part and home like any missile (Laser Guidance v4 hand-off). Escort micros (interceptors, pickets) and
 * Lightning Rod launches are extra non-boss micros on top of the salvo, and Escort drones are non-boss: none of them
 * is ever a boss hit, so the salvo is the whole model.
 */
function waspVolleyExpectation(tables: V07WeaponTables, tierDef: WeaponTierDef, mask: number, geo: BossHitGeometry, focused: boolean): number {
  const rankGuidance = ownedRank(mask, FAMILY_FOCUS);
  const guided = focused && rankGuidance >= 1;
  const aimDist = guided ? steadyReticleFx(tables, rankGuidance) : 0;
  const lockable = ghostLockable(geo);
  const aimAtTarget = guided && rankGuidance >= 3 && lockable && beaconStands(geo, aimDist);
  let e = 0;
  for (const em of tierDef.emitters) {
    const maxAgeTicks = maxInt(1, divTrunc(em.rangeFx, maxInt(1, em.speedFx)));
    const half = em.count >> 1;
    for (let i = 0; i < em.count; i++) {
      const x0 = em.count >= 2 ? geo.cx + (i < half ? -SEEKER_WING_POD_OFFSET_X_FX : SEEKER_WING_POD_OFFSET_X_FX) : geo.cx + (em.offsetXFx ?? 0);
      const y0 = geo.cy - em.muzzleOffsetFx;
      let hits: boolean;
      if (guided) {
        const ax = aimAtTarget ? geo.tx : geo.cx;
        const ay = aimAtTarget ? geo.ty : maxInt(0, geo.cy - aimDist);
        const arrival = guidedArrivalAgeTicks(x0, y0, ax, ay, em.speedFx);
        hits = seekerGhostHits(x0, y0, fxAtan2(ay - y0, ax - x0) & ANGLE_MASK, em.speedFx, em.hitboxRadiusFx, maxAgeTicks, lockable, geo, arrival + 1, arrival);
      } else {
        const ang = (ANGLE_UP + fanOffset(em.spreadAng, em.count, i)) & ANGLE_MASK;
        hits = seekerGhostHits(x0, y0, ang, em.speedFx, em.hitboxRadiusFx, maxAgeTicks, lockable, geo);
      }
      if (hits) e += em.damageSub * BPS_ONE;
    }
  }
  return e;
}

/**
 * Overhauls v3 condition of a Wasp boss hit: the swing-weighted share (`peak − floor`) of the owned conditional cards
 * this hit meets. GUIDANCE I/II: a guided shot (stamp 10_000). GUIDANCE III: the part is `p`'s live beacon. STATIC III:
 * graze heat. Masks without a conditional card sit at the peak (floor = peak).
 */
export function waspConditionBps(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, e: EnemySlot): number {
  const tables = ctx.tables;
  const mask = shot.upgradeMask;
  let total = 0;
  let met = 0;
  const rankGuidance = ownedRank(mask, FAMILY_FOCUS);
  const guided = shot.conditionBps >= BPS_ONE;
  for (let r = 1; r <= rankGuidance; r++) {
    const swing = cardBossPeakDeltaBps(tables, 'wpn_seeker', FAMILY_FOCUS, r) - cardBossFloorDeltaBps(tables, 'wpn_seeker', FAMILY_FOCUS, r);
    if (swing <= 0) continue;
    total += swing;
    if (r === 3 ? liveBeaconUid(ctx.world, p) === e.uid : guided) met += swing;
  }
  const rankStatic = ownedRank(mask, FAMILY_FLIGHT);
  for (let r = 1; r <= rankStatic; r++) {
    const swing = cardBossPeakDeltaBps(tables, 'wpn_seeker', FAMILY_FLIGHT, r) - cardBossFloorDeltaBps(tables, 'wpn_seeker', FAMILY_FLIGHT, r);
    if (swing <= 0) continue;
    total += swing;
    met += r === 3 ? divTrunc(swing * clampInt(p.overhaulRegs[WASP_REG.GRAZE_HEAT]!, 0, BPS_ONE), BPS_ONE) : swing;
  }
  const rankEscort = ownedRank(mask, FAMILY_ROLE);
  for (let r = 1; r <= rankEscort; r++) {
    const swing = cardBossPeakDeltaBps(tables, 'wpn_seeker', FAMILY_ROLE, r) - cardBossFloorDeltaBps(tables, 'wpn_seeker', FAMILY_ROLE, r);
    if (swing <= 0) continue;
    total += swing;
    met += swing;
  }
  return total <= 0 ? BPS_ONE : divTrunc(met * BPS_ONE, total);
}

/* ------------------------------------------------------------------ */
/* Targets                                                             */
/* ------------------------------------------------------------------ */

/** Mirror of the live seeker acquisition rule (`enemies.ts` `isEligibleSeekerTarget`): on-screen, no armored core. */
function isWaspTarget(world: WorldState, e: EnemySlot): boolean {
  if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e)) return false;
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

/** A piercing missile can neither acquire nor prefer a target it has already struck. */
function canLock(shot: V07ShotSlotView, e: EnemySlot): boolean {
  return (!shot.isShrapnel || e.bossPartId === null) && !shot.hitUids.includes(e.uid);
}

function nearestWaspTarget(world: WorldState, shot: V07ShotSlotView, skipUid = -1): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestDistSq = 0;
  for (const e of world.pools.enemies) {
    if (e.uid === skipUid || !isWaspTarget(world, e) || !canLock(shot, e)) continue;
    const d = fxDistSq(e.x - shot.x, e.y - shot.y);
    if (best === null || d < bestDistSq) {
      best = e;
      bestDistSq = d;
    }
  }
  return best;
}

/** Nearest acquirable target `p` has marked (Graze Lock). */
function nearestMarkedTarget(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot?: V07ShotSlotView): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestDistSq = 0;
  for (const e of ctx.world.pools.enemies) {
    if (!isWaspTarget(ctx.world, e) || !ctx.isMarkedBy(p, e)) continue;
    if (shot !== undefined && !canLock(shot, e)) continue;
    const d = fxDistSq(e.x - p.x, e.y - p.y);
    if (best === null || d < bestDistSq || (d === bestDistSq && e.uid < best.uid)) {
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

/** Uid of `p`'s live Designator Beacon target, or −1 (read-only: never clears the registers). */
function liveBeaconUid(world: WorldState, p: V07PilotWeaponView): number {
  const regs = p.overhaulRegs;
  if (regs[WASP_REG.BEACON_UID]! === 0 || world.tick > regs[WASP_REG.BEACON_UNTIL]!) return -1;
  return regs[WASP_REG.BEACON_UID]! - 1;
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
  return e !== null && !enemyIntangible(e) ? e : null;
}

/**
 * Designator Beacon preference (v4): the beacon is in a missile's normal homing reach when the missile's remaining
 * flight (fuel left × its speed; `fallbackSpeedFx` for a picket parked on station) covers the straight line to it.
 */
function beaconInReach(shot: V07ShotSlotView, beacon: EnemySlot, fallbackSpeedFx: number): boolean {
  const steer = seekerSteerSpeedFx(0, shot.vx, shot.vy);
  const speed = steer > 0 ? steer : fallbackSpeedFx;
  const fuel = maxInt(0, shot.maxAgeTicks - shot.ageTicks);
  return fxWithinRadius(shot.x, shot.y, beacon.x, beacon.y, fuel * speed);
}

/** True while a `BEACON`-role missile's lock is still the live beacon and the beacon is still in its reach. */
function keepsBeaconLock(shot: V07ShotSlotView): boolean {
  const beacon = PREF.beacon;
  return beacon !== null && shot.homingTargetUid === beacon.uid && canLock(shot, beacon) && beaconInReach(shot, beacon, PREF.speedFx);
}

/** Per-tick homing preferences of one pilot (module-level scratch: zero allocation). */
const PREF = {
  beacon: null as EnemySlot | null,
  marked: null as EnemySlot | null,
  ctx: null as V07ShotEmitterContext | null,
  pilot: null as V07PilotWeaponView | null,
  speedFx: 0,
};

/**
 * Target `shot` prefers this tick, or null (normal homing): the beacon when it is in reach, else (Graze Lock) the
 * nearest target you marked that `shot` can still lock (falls back to another marked target if the cached one was
 * already pierced or is a boss part for a non-boss micro).
 */
function preferredTarget(shot: V07ShotSlotView): EnemySlot | null {
  if (PREF.beacon !== null && canLock(shot, PREF.beacon) && beaconInReach(shot, PREF.beacon, PREF.speedFx)) return PREF.beacon;
  if (PREF.marked === null) return null;
  if (canLock(shot, PREF.marked)) return PREF.marked;
  return PREF.ctx !== null && PREF.pilot !== null ? nearestMarkedTarget(PREF.ctx, PREF.pilot, shot) : null;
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

/** Locks a homing missile on `target` (or unlocks it); a lock the beacon preference wins is tagged `BEACON`. */
function lockOn(shot: V07ShotSlotView, target: EnemySlot | null): void {
  shot.homingTargetUid = target === null ? -1 : target.uid;
  shot.tendrilIdx = target !== null && target === PREF.beacon ? WASP_ROLE.BEACON : WASP_ROLE.HOMING;
}

/** Turns a missile's heading straight onto (`x`, `y`) at its current speed (the homing step steers on from there). */
function snapHeading(shot: V07ShotSlotView, x: number, y: number, speedFx: number): void {
  const steer = seekerSteerSpeedFx(0, shot.vx, shot.vy);
  aimShot(shot, x, y, steer > 0 ? steer : speedFx);
}

/** Hands a guided / picket / interceptor missile back to the live homing step, locked on `target` when given. */
function releaseToHoming(shot: V07ShotSlotView, target: EnemySlot | null, speedFx: number): void {
  lockOn(shot, target);
  shot.turnRateAng = SEEKER_BASE_TURN_ANG;
  shot.retargetTimerTicks = 0;
  if (shot.vx === 0 && shot.vy === 0) {
    shot.angleAng = ANGLE_UP;
    shot.vy = -speedFx;
  }
}

/**
 * Laser Guidance hand-off: a guided missile at its aim point (or a picket whose screen ended) picks its target (the
 * preferred one, else the nearest) and turns straight onto it, so it reaches a target inside its turning circle
 * instead of circling it ("if they miss, they home on").
 */
function releaseOntoTarget(world: WorldState, shot: V07ShotSlotView, speedFx: number): void {
  const target = preferredTarget(shot) ?? nearestWaspTarget(world, shot);
  releaseToHoming(shot, target, speedFx);
  if (target !== null) snapHeading(shot, target.x, target.y, speedFx);
}

/** Spare micros defend the launching pilot's radius. Ordnance still takes priority near either pilot. */
function nearestEscortAircraft(world: WorldState, p: V07PilotWeaponView, rangeFx: number, shot?: V07ShotSlotView): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestDistSq = rangeFx * rangeFx + 1;
  for (const e of world.pools.enemies) {
    if (!isWaspTarget(world, e) || e.bossPartId !== null || !enemyOnAirLayer(e) || shot?.hitUids.includes(e.uid)) continue;
    const d = fxDistSq(e.x - p.x, e.y - p.y);
    if (d >= bestDistSq) continue;
    best = e;
    bestDistSq = d;
  }
  return best;
}

function makeInterceptor(shot: V07ShotSlotView, target: EnemyBulletSlot | EnemySlot, speedFx: number): void {
  shot.tendrilIdx = 'ordnanceKind' in target ? WASP_ROLE.INTERCEPT : WASP_ROLE.AIR;
  shot.turnRateAng = 0;
  shot.homingTargetUid = target.uid;
  shot.retargetTimerTicks = 0;
  aimShot(shot, target.x, target.y, speedFx);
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

/** A tagged round wins, then any new threat to either pilot, then an open picket slot or nearby aircraft. */
function stepInterceptor(
  ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, rankEscort: number,
  picketTicks: number, nearestOrd: EnemyBulletSlot | null, rangeFx: number, speedFx: number,
): void {
  if (cutTouchedOrdnance(ctx, p, shot)) return;
  const pursuingAir = shot.tendrilIdx === WASP_ROLE.AIR;
  const round = pursuingAir ? nearestOrd : (findOrdnanceByUid(ctx.world, shot.homingTargetUid) ?? nearestOrd);
  if (round === null && !pursuingAir && rankEscort >= 2 && shot.ageTicks < picketTicks && countPickets(ctx.world, p.pilot) < PICKET_CAP) {
    shot.tendrilIdx = WASP_ROLE.PICKET + (shot.uid % PICKET_LANE_COUNT);
    shot.homingTargetUid = -1;
    return;
  }
  const target = round ?? nearestEscortAircraft(ctx.world, p, rangeFx, shot);
  if (target === null) {
    // A spare micro with no aircraft flies straight. Ordinary homing could acquire a ground unit.
    if (pursuingAir) shot.homingTargetUid = -1;
    else releaseToHoming(shot, null, speedFx);
    return;
  }
  const nextRole = round === null ? WASP_ROLE.AIR : WASP_ROLE.INTERCEPT;
  if (shot.tendrilIdx !== nextRole) {
    makeInterceptor(shot, target, speedFx);
    return;
  }
  shot.homingTargetUid = target.uid;
  const desired = fxAtan2(target.y - shot.y, target.x - shot.x) & ANGLE_MASK;
  let diff = (desired - shot.angleAng) & ANGLE_MASK;
  if (diff >= 512) diff -= 1024;
  shot.angleAng = (shot.angleAng + clampInt(diff, -INTERCEPT_TURN_ANG, INTERCEPT_TURN_ANG)) & ANGLE_MASK;
  const speed = maxInt(speedFx, seekerSteerSpeedFx(0, shot.vx, shot.vy));
  shot.vx = fxMul(fxCos(shot.angleAng), speed);
  shot.vy = fxMul(fxSin(shot.angleAng), speed);
}

/**
 * Picket: hold the screen slot ahead of the plane (cutting ordnance it touches), intercept, or dive when it expires.
 * Returns true while the picket sits on station.
 */
function stepPicket(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  picketTicks: number,
  loiterOffsetFx: number,
  nearestOrd: EnemyBulletSlot | null,
  speedFx: number,
): boolean {
  if (cutTouchedOrdnance(ctx, p, shot)) return false;
  if (nearestOrd !== null) {
    makeInterceptor(shot, nearestOrd, speedFx);
    return false;
  }
  if (shot.ageTicks >= picketTicks) {
    releaseToHoming(shot, preferredTarget(shot) ?? nearestWaspTarget(ctx.world, shot), speedFx);
    return false;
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
    return true;
  }
  aimShot(shot, tx, ty, speedFx);
  return false;
}

function isWaspMissile(shot: V07ShotSlotView, pilot: number): boolean {
  return shot.active && shot.pilot === pilot && shot.weaponId === 'wpn_seeker' && shot.shotBehavior === SHOT_BEHAVIOR.STANDARD;
}

function countPickets(world: WorldState, pilot: number): number {
  let n = 0;
  for (const s of world.pools.playerShots) {
    const shot = s as V07ShotSlotView;
    if (isWaspMissile(shot, pilot) && shot.tendrilIdx >= WASP_ROLE.PICKET) n += 1;
  }
  return n;
}

/** Nearest destructible ordnance within `rangeFx` of either Alive pilot, skipping uid `skipUid`. */
function nearestOrdnanceExcept(ctx: V07ShotEmitterContext, rangeFx: number, skipUid: number): EnemyBulletSlot | null {
  let best: EnemyBulletSlot | null = null;
  let bestDistSq = 0;
  for (const pl of ctx.world.players) {
    if (!pl.active || pl.status !== 'Alive') continue;
    for (const b of ctx.world.pools.enemyBullets) {
      if (!b.active || b.ordnanceKind === 'none' || b.uid === skipUid || !fxWithinRadius(b.x, b.y, pl.x, pl.y, rangeFx)) continue;
      const d = fxDistSq(b.x - pl.x, b.y - pl.y);
      if (best === null || d < bestDistSq) {
        best = b;
        bestDistSq = d;
      }
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Per-volley scratch (module-level: zero allocation)                  */
/* ------------------------------------------------------------------ */

const FIRE = {
  guided: false,
  aimX: 0,
  aimY: 0,
  escorts: 0,
  intercept0: null as EnemyBulletSlot | null,
  intercept1: null as EnemyBulletSlot | null,
  pickets: 0,
  aircraft: null as EnemySlot | null,
  lane: 0,
};

/** Primary tag: the guidance stamp and the guided lanes (the whole salvo; escort micros come on top of it). */
function tagWaspMissile(
  _ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: ProjectileEmitterDef,
  _volley: OverhaulVolleyState,
): void {
  // Condition stamp (D-076): guided missiles meet GUIDANCE I/II; everything else starts at the floor.
  shot.conditionBps = FIRE.guided ? BPS_ONE : 0;
  if (!FIRE.guided) return;
  shot.tendrilIdx = WASP_ROLE.GUIDED;
  shot.turnRateAng = 0;
  shot.retargetTimerTicks = 0;
  // Laser Guidance v4: the age it reaches the aim point, where an unspent missile resumes normal homing.
  shot.fuseTicksRemaining = guidedArrivalAgeTicks(shot.x, shot.y, FIRE.aimX, FIRE.aimY, emitter.speedFx);
  aimShot(shot, FIRE.aimX, FIRE.aimY, emitter.speedFx);
}

/**
 * Interceptor Micros / Picket Line: escort micro `k` of this salvo, an extra micro on top of the full salvo. It hunts
 * its round, fills a Picket Line lane, or hunts a nearby aircraft, in that order. Non-boss
 * (`isShrapnel`): it never locks or damages a boss part, so the boss calibration never sees it.
 */
function spawnEscortMicro(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, tierDef: WeaponTierDef, rankEscort: number, k: number): void {
  const round = k === 0 ? FIRE.intercept0 : (FIRE.intercept1 ?? FIRE.intercept0);
  const picket = k < FIRE.pickets;
  const target = picket ? null : (round ?? FIRE.aircraft);
  if (!picket && target === null) return;
  const micro = microEmitter(tierDef);
  const y0 = p.y - micro.muzzleOffsetFx;
  const x0 = p.x + (k === 0 ? -SEEKER_WING_POD_OFFSET_X_FX : SEEKER_WING_POD_OFFSET_X_FX);
  let maxAgeTicks = maxInt(1, divTrunc(micro.rangeFx, maxInt(1, micro.speedFx)));
  // Picket Line: an escort micro may loiter (as a picket, or once its round is gone), so it gets the extra life.
  if (rankEscort >= 2 && (round !== null || picket)) {
    maxAgeTicks += cardParams(ctx.tables, 'wpn_seeker', FAMILY_ROLE, rankEscort).durationTicks ?? PICKET_TICKS;
  }
  const shot = spawnShotAt(ctx, p, x0, y0, ANGLE_UP, micro.speedFx, micro.hitboxRadiusFx, micro.damageSub, micro.pierce, maxAgeTicks, micro.rangeFx);
  if (shot === null) return;
  shot.shotClass = micro.shotClass ?? 0;
  shot.conditionBps = 0;
  shot.isShrapnel = true;
  shot.genDepth = 1;
  if (target !== null) {
    makeInterceptor(shot, target, micro.speedFx);
    return;
  }
  shot.tendrilIdx = WASP_ROLE.PICKET + ((FIRE.lane + k) % PICKET_LANE_COUNT);
  shot.turnRateAng = 0;
  shot.homingTargetUid = -1;
  shot.retargetTimerTicks = 0;
}

/** Distribute the partner's share around the ring (three of six takes every other slot). */
function escortCenter(slot: number, cap: number, partnerCount: number, partner: number): number {
  return (slot * partnerCount) % cap < partnerCount ? partner : ORBIT_CENTER.OWNER;
}

/** The ORBIT kind (shotClass) is the drone's permanent slot. Only the centre changes on a split or rejoin. */
function stepEscortRing(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const world = ctx.world;
  const prm = cardParams(ctx.tables, 'wpn_seeker', FAMILY_ROLE, 3);
  const cap = prm.orbitCap ?? 6;
  const owner = world.players[p.pilot];
  const partner = world.players[p.pilot === 0 ? 1 : 0];
  const guard =
    owner.status === 'Alive' &&
    partner.active &&
    partner.status === 'Alive' &&
    fxWithinRadius(owner.x, owner.y, partner.x, partner.y, prm.partnerRangeFx ?? 24_576);
  const partnerCount = guard ? (prm.partnerOrbitCount ?? 3) : 0;

  let occupied = 0;
  let phase = 0;
  for (const drone of world.pools.playerShots) {
    if (!drone.active || drone.pilot !== p.pilot || drone.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
    const slot = drone.shotClass;
    // The shared orbit step would retire this drone before moving it. Free the slot in time for this tick's refill.
    if (drone.ageTicks >= drone.maxAgeTicks) {
      drone.active = false;
      continue;
    }
    // Any survivor gives the same pre-step phase, including after hit-stop when world.tick kept advancing.
    if (occupied === 0) phase = drone.orbitAngleAng - divTrunc(1024 * slot, cap);
    occupied |= 1 << slot;
    drone.orbitCenterPilot = escortCenter(slot, cap, partnerCount, partner.pilot);
  }

  if (owner.status !== 'Alive' || occupied === (1 << cap) - 1) return;
  let slot = 0;
  while ((occupied & (1 << slot)) !== 0) slot += 1;
  let tierTotal = 0;
  for (const em of getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel).emitters) tierTotal += em.damageSub * em.count;
  const drone = spawnOrbiter(
    ctx, p, prm.orbitRadiusFx ?? 10_240, prm.orbitAngVelAng ?? 12,
    scaleBps(tierTotal, ORBIT_HIT_DAMAGE_BPS), ESCORT_DRONE_LIFETIME_TICKS, true, slot, prm,
  );
  if (drone === null) return;
  drone.orbitAngleAng = (phase + divTrunc(1024 * slot, cap)) & ANGLE_MASK;
  drone.orbitCenterPilot = escortCenter(slot, cap, partnerCount, partner.pilot);
  // Start interpolation at this slot's previous position, including when replacing a partner guard.
  const center = drone.orbitCenterPilot === ORBIT_CENTER.OWNER ? owner : partner;
  drone.x = center.prevX + fxMul(fxCos(drone.orbitAngleAng), drone.orbitRadiusFx);
  drone.y = center.prevY + fxMul(fxSin(drone.orbitAngleAng), drone.orbitRadiusFx);
}

/** Escort Ring orbiter touch: JAM the stage enemy (drones never hit boss parts). */
function ringJam(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, _shot: V07ShotSlotView, e: EnemySlot): void {
  if (e.bossPartId !== null || ownedRank(p.upgradeMask, FAMILY_ROLE) < 3) return;
  const prm = cardParams(ctx.tables, 'wpn_seeker', FAMILY_ROLE, 3);
  ctx.jamEnemy(p, e, prm.jamTicks ?? RING_JAM_TICKS, prm.jamScaleBps ?? 0);
}

/** Long Lock armor penetration stacked on `uid` (bps). */
function shredStacksBps(p: V07PilotWeaponView, uid: number): number {
  const packed = p.overhaulRegs[WASP_REG.SHRED]!;
  if (packed === 0 || divTrunc(packed, SHRED_UID_SCALE) !== uid + 1) return 0;
  return (packed & SHRED_STACK_MASK) * SHRED_STEP_BPS;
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
      } else {
        FIRE.aimX = p.x;
        // Hand off at the top edge before the off-screen cull can discard a guided salvo.
        const dist = regs[WASP_REG.RETICLE_DIST]! > 0 ? regs[WASP_REG.RETICLE_DIST]! : steadyReticleFx(ctx.tables, 1);
        FIRE.aimY = maxInt(0, p.y - dist);
      }
    }
    FIRE.escorts = interceptorsPerSalvo(ctx.tables, volley.rank2);
    FIRE.intercept0 = null;
    FIRE.intercept1 = null;
    FIRE.pickets = 0;
    FIRE.aircraft = null;
    if (FIRE.escorts > 0) {
      const range = cardParams(ctx.tables, 'wpn_seeker', FAMILY_ROLE, volley.rank2).interceptRangeFx ?? INTERCEPT_RANGE_FX;
      FIRE.intercept0 = ctx.nearestOrdnanceToAnyPilot(range);
      if (FIRE.intercept0 !== null && FIRE.escorts >= 2) FIRE.intercept1 = nearestOrdnanceExcept(ctx, range, FIRE.intercept0.uid);
      if (FIRE.intercept0 === null) {
        if (volley.rank2 >= 2) FIRE.pickets = PICKET_CAP - countPickets(ctx.world, p.pilot);
        if (FIRE.pickets < FIRE.escorts) FIRE.aircraft = nearestEscortAircraft(ctx.world, p, range);
      }
    }
    FIRE.lane = volley.volleyOrdinal % PICKET_LANE_COUNT;
    emitTierVolley(ctx, p, tierDef, params, volley, tagWaspMissile);
    for (let k = 0; k < FIRE.escorts; k++) spawnEscortMicro(ctx, p, tierDef, volley.rank2, k);
    FIRE.aircraft = null;
    FIRE.intercept0 = null;
    FIRE.intercept1 = null;
  },

  onShotHit(ctx, p, shot, enemy) {
    // Long Lock: each guided hit stacks armor penetration on the armored target it struck (never a core).
    if (shot.tendrilIdx !== WASP_ROLE.GUIDED || enemy.armorBps <= 0 || enemy.bossPartId !== null) return;
    const rank = ownedRank(shot.upgradeMask, FAMILY_FOCUS);
    if (rank < 2) return;
    const maxStacks = divTrunc(cardParams(ctx.tables, 'wpn_seeker', FAMILY_FOCUS, rank).armorPenBps ?? SHRED_MAX_BPS, SHRED_STEP_BPS);
    const stacks = minInt(maxStacks, divTrunc(shredStacksBps(p, enemy.uid), SHRED_STEP_BPS) + 1);
    p.overhaulRegs[WASP_REG.SHRED] = (enemy.uid + 1) * SHRED_UID_SCALE + stacks;
  },

  onShotKill() {},

  onFuseTrigger() {
    return true;
  },

  onAnchorPulse() {},

  stepOrbiters(ctx, p) {
    const ring = ownedRank(p.upgradeMask, FAMILY_ROLE) >= 3 ? cardParams(ctx.tables, 'wpn_seeker', FAMILY_ROLE, 3) : undefined;
    syncOrStepPilotOrbiters(ctx, p, ringJam, 0, ring);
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
      // Reticle: 120 px ahead; Long Lock pushes it to 240 px over the first 45 focused ticks.
      const prm = cardParams(ctx.tables, 'wpn_seeker', FAMILY_FOCUS, rankGuidance);
      const base = prm.reticleRangeFx ?? RETICLE_RANGE_FX;
      const hold = maxInt(1, prm.focusHoldTicks ?? RETICLE_HOLD_TICKS);
      let dist = base;
      if (rankGuidance >= 2) dist = base + divTrunc(((prm.reticleMaxRangeFx ?? RETICLE_MAX_RANGE_FX) - base) * minInt(p.focusHeldTicks, hold), hold);
      // Keep the visible reticle and sight line at the same top edge as the missile hand-off.
      dist = minInt(dist, p.y);
      regs[WASP_REG.RETICLE_DIST] = dist;
      if (rankGuidance >= 3) {
        // Designator Beacon: the same target under the focused reticle for 45 ticks; holding it keeps the beacon fresh.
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
        if (target !== null && regs[WASP_REG.LOCK_TICKS]! >= hold) {
          if (regs[WASP_REG.BEACON_UID]! !== target.uid + 1) ctx.emitProc(p, 'breach_beacon', target.x, target.y);
          regs[WASP_REG.BEACON_UID] = target.uid + 1;
          regs[WASP_REG.BEACON_UNTIL] = world.tick + (prm.markTicks ?? BEACON_TICKS);
        }
      }
    }

    // Lightning Rod graze heat cools off between grazes.
    if (rankStatic >= 3 && regs[WASP_REG.GRAZE_HEAT]! > 0) regs[WASP_REG.GRAZE_HEAT] = maxInt(0, regs[WASP_REG.GRAZE_HEAT]! - GRAZE_HEAT_DECAY_BPS);

    // Homing preferences (v4: preferences, never exclusive): the beacon wins for every missile it is in reach of, then
    // (Graze Lock) the nearest target you marked; a missile with neither homes normally.
    let beacon = rankGuidance >= 3 ? liveBeacon(world, p) : null;
    if (beacon !== null && !isWaspTarget(world, beacon)) beacon = null;
    PREF.beacon = beacon;
    PREF.marked = rankStatic >= 1 ? nearestMarkedTarget(ctx, p) : null;
    PREF.ctx = ctx;
    PREF.pilot = p;
    const speedFx = microEmitter(getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel)).speedFx;
    PREF.speedFx = speedFx;
    const escort = rankEscort >= 1 ? cardParams(ctx.tables, 'wpn_seeker', FAMILY_ROLE, rankEscort) : null;
    const rangeFx = escort?.interceptRangeFx ?? INTERCEPT_RANGE_FX;
    const nearestOrd = escort !== null ? ctx.nearestOrdnanceToAnyPilot(rangeFx) : null;
    const picketTicks = escort?.durationTicks ?? PICKET_TICKS;
    const loiterOffsetFx = escort?.loiterOffsetFx ?? PICKET_OFFSET_FX;
    let onStation = 0;
    for (const s of world.pools.playerShots) {
      const shot = s as V07ShotSlotView;
      if (!isWaspMissile(shot, p.pilot)) continue;
      if (shot.tendrilIdx === WASP_ROLE.GUIDED) {
        // Laser Guidance v4: a guided missile that reaches its aim point unspent resumes normal homing (as a plain
        // missile: no guided +30%, condition back to the floor), turned straight onto its new target.
        if (shot.ageTicks < shot.fuseTicksRemaining || shot.hitUids.length > 0) continue;
        releaseOntoTarget(world, shot, speedFx);
        shot.conditionBps = 0;
        continue;
      }
      const role = shot.tendrilIdx;
      if (role === WASP_ROLE.INTERCEPT || role === WASP_ROLE.AIR) {
        stepInterceptor(ctx, p, shot, rankEscort, picketTicks, nearestOrd, rangeFx, speedFx);
      } else if (role >= WASP_ROLE.PICKET) {
        if (stepPicket(ctx, p, shot, picketTicks, loiterOffsetFx, nearestOrd, speedFx)) onStation += 1;
      } else if (role === WASP_ROLE.BEACON && shot.turnRateAng > 0 && !keepsBeaconLock(shot)) {
        // Designator Beacon v4: the preference holds only while the beacon is in reach. Out of reach, the lock is
        // released and the missile reacquires at once (a marked target, else the nearest other target); a beacon that
        // expired or moved on leaves a plain lock.
        if (PREF.beacon !== null && shot.homingTargetUid === PREF.beacon.uid) {
          lockOn(shot, preferredTarget(shot) ?? nearestWaspTarget(world, shot, PREF.beacon.uid));
          shot.retargetTimerTicks = 0;
        } else {
          shot.tendrilIdx = WASP_ROLE.HOMING;
        }
      } else if (role === WASP_ROLE.HOMING && shot.turnRateAng > 0) {
        const preferred = preferredTarget(shot);
        // The homing step (next tick, before this hook runs again) acquires for an unlocked missile whose timer is
        // about to run out: the launch coast ending (D-057) or the retarget cadence. Choose for it here, so a preferred
        // target wins the acquisition; locked missiles switch; a coasting one only as its coast ends (D-057 holds).
        const acquiresNext = shot.homingTargetUid < 0 && shot.retargetTimerTicks <= 1;
        if (preferred !== null && (shot.homingTargetUid >= 0 || acquiresNext) && shot.homingTargetUid !== preferred.uid) {
          lockOn(shot, preferred);
        } else if (preferred !== null && preferred === PREF.beacon && shot.homingTargetUid === preferred.uid) {
          shot.tendrilIdx = WASP_ROLE.BEACON;
        }
      }
    }
    PREF.beacon = null;
    PREF.marked = null;
    PREF.ctx = null;
    PREF.pilot = null;
    if (onStation > 0 && rankEscort >= 2) {
      // Picket Line: the screen slows enemy bullets that cross it (never below 40%, D-070).
      const y = p.y - loiterOffsetFx;
      pushSlowField(world, SLOW_FIELD_KIND.SEGMENT, p.x - PICKET_SCREEN_HALF_FX, y, p.x + PICKET_SCREEN_HALF_FX, y, PICKET_SCREEN_RADIUS_FX, escort?.slowScaleBps ?? PICKET_SLOW_BPS, p.pilot);
    }

    if (rankEscort >= 3) stepEscortRing(ctx, p);
  },

  onGraze(ctx, p, b) {
    const rankStatic = ownedRank(p.upgradeMask, FAMILY_FLIGHT);
    if (rankStatic === 0) return;
    const regs = p.overhaulRegs;
    // Lightning Rod heat builds on every graze, shooter or not.
    if (rankStatic >= 3) regs[WASP_REG.GRAZE_HEAT] = minInt(BPS_ONE, regs[WASP_REG.GRAZE_HEAT]! + GRAZE_HEAT_PER_GRAZE_BPS);
    const shooter = findEnemyByUid(ctx.world, b.sourceEnemyUid);
    if (shooter === null) return;
    const prm = cardParams(ctx.tables, 'wpn_seeker', FAMILY_FLIGHT, rankStatic);
    const wasMarked = ctx.isMarkedBy(p, shooter);
    ctx.markEnemy(p, shooter, prm.markTicks ?? GRAZE_MARK_TICKS);
    // Counter-Battery: grazing a marked shooter jams it (boss parts by the §4.3 rule; cores never).
    if (rankStatic >= 2 && wasMarked) ctx.jamEnemy(p, shooter, prm.jamTicks ?? 60, prm.jamScaleBps ?? 0);
    if (rankStatic < 3) return;
    // Lightning Rod: a free micro at the shooter, at most one per `periodTicks` (6/s).
    if (ctx.world.tick < regs[WASP_REG.ROD_READY_TICK]! || !ctx.procAllowed(p, ROD_PROC_KEY, 1)) return;
    // Stage shooters only: a micro is free damage the boss calibration does not model (W8d), so boss parts get none.
    if (shooter.bossPartId !== null || !isWaspTarget(ctx.world, shooter)) return;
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
    shot.tendrilIdx = WASP_ROLE.HOMING;
    shot.conditionBps = 0;
    // Non-boss (`isShrapnel`): it never locks or damages a boss part, even one in its path.
    shot.isShrapnel = true;
    regs[WASP_REG.ROD_READY_TICK] = ctx.world.tick + (prm.periodTicks ?? ROD_PERIOD_TICKS);
    ctx.emitProc(p, 'swarm_echo', p.x, y0);
  },

  onBomb() {},

  hitDamageSub(ctx, p, shot, e, dmgSub) {
    // Lightning Rod and escort micros still take the stage cards.
    if (shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD) return dmgSub;
    const mask = shot.upgradeMask;
    const rankGuidance = ownedRank(mask, FAMILY_FOCUS);
    const guided = shot.tendrilIdx === WASP_ROLE.GUIDED;
    // Boss parts take the cards through the declared floor / peak (condition calibration), never here — Long Lock's
    // shred included: it would land on top of the calibrated share (armor applies after the calibration).
    if (e.bossPartId !== null) return dmgSub;
    // Long Lock: guided hits pierce the armor stacked on this stage target (applied by the armor step right after).
    if (guided && rankGuidance >= 2 && e.armorBps > 0) shot.armorPenBps = shredStacksBps(p, e.uid);
    let dmg = dmgSub;
    if (guided && rankGuidance >= 1) dmg = scaleBps(dmg, WASP_DAMAGE_BPS.GUIDED);
    if (rankGuidance >= 3 && liveBeaconUid(ctx.world, p) === e.uid) dmg = scaleBps(dmg, WASP_DAMAGE_BPS.BEACON);
    if (ownedRank(mask, FAMILY_FLIGHT) >= 1 && ctx.isMarkedBy(p, e)) dmg = scaleBps(dmg, WASP_DAMAGE_BPS.MARKED);
    return dmg;
  },

  partnerHitDamageSub(ctx, owner, _shot, e, dmgSub) {
    // Designator Beacon: the partner's shots deal +40% to your beacon — stage foes only (every partner bonus is: the
    // partner's boss damage is its own calibrated share), and only while you are Alive to hold it.
    if (e.bossPartId !== null || ctx.world.players[owner.pilot].status !== 'Alive') return dmgSub;
    if (ownedRank(owner.upgradeMask, FAMILY_FOCUS) < 3 || liveBeaconUid(ctx.world, owner) !== e.uid) return dmgSub;
    return scaleBps(dmgSub, WASP_DAMAGE_BPS.BEACON);
  },

  bossConditionBps(ctx, p, shot, e) {
    return waspConditionBps(ctx, p, shot, e);
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo, focused) {
    return waspVolleyExpectation(tables, tierDef, mask, geo, mask !== 0 && focused);
  },
};
