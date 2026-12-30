/**
 * Fire Sharker Overhauls v4 — `wpn_beam` (PL-7 Prism Lancer) Overhaul behaviors (docs/plans/overhauls-v4.md §3; card
 * grammar from overhauls-v3.md §4). v4 removed every v3 cost: no card lowers the main beam.
 *
 *   RAIL  (FOCUS)  I Collimator: focused, every lane fuses into one double-width rail carrying +40% of the tier volley
 *                  (a Focus form: one lane while focused, the full spread back on release) →
 *                  II Harmonic Lock: the target held under the focused rail for 45 t is fully JAMmed while held and takes
 *                  +30% from all of this pilot's fire (shots, rays, arcs) →
 *                  III Rail Cannon: every 60 t of focused fire (20 focused rail volleys at cd 3; cumulative: releasing
 *                  Focus or Fire pauses the charge, it never resets) discharges a ×4 slug (4 full rail volleys) with the
 *                  volley that fills it; the slug pierces every boss part in line and hits the core through live
 *                  hardpoints (`coreArmorBypass`, D-072). A downed pilot's charge drops to 0.
 *   REFR  (FLIGHT) I Strafe Prism: unfocused side lanes bend up to ±30° with `steerBps` (the core lane stays straight) →
 *                  II Prism Split: a lane's first hit splits into two ±25° non-boss rays that split once more (≤ 24) →
 *                  III Mirror Walls: lanes and rays bounce twice off the side walls, +50% after a bounce; co-op, a lane
 *                  entering the partner's plane fans into 5 non-boss rays from the partner.
 *   ARC   (ROLE)   I Tesla Link: a damaging arc (air; ×2 damage, cuts ordnance, JAMs air 20 t) to the partner within
 *                  180 px and to Tesla nodes; core kills drop nodes while no partner is linked (180 t, ≤ 3) →
 *                  II Live Nodes: every kill drops a node (≤ 4), arcs hit ground, nodes slow bullets to 60% within 24 px →
 *                  III Tesla Web: nodes last 360 t (≤ 5) and link to each other and to both pilots; links slow bullets to
 *                  50%. Every ARC rank comes on top of the full main beam.
 *
 * Boss damage (D-076 / D-077): arcs, rays and partner fans never touch boss parts, so the lanes, the focused rail and the
 * slug carry every boss hit. `bossVolleyExpectation` models exactly what each FOCUS state fires (the +40% rail and the
 * slug averaged over its 20-volley period); stage-only shaping (bounce bonus, locked-target bonus) is non-boss only in
 * `hitDamageSub`. Every card declares a floor (≥ 0) and a peak; `bossConditionBps` blends each owned card's own
 * condition by its declared swing, so a hit realizes `floor + Σ swing × condition` exactly:
 *   RAIL I / III the hit is from a focused volley (the charge fills per focused volley fired, so every 20 focused volleys
 *   carry one slug and the averaged expectation holds for any Fire / Focus rhythm); RAIL II the struck part is locked by
 *   Harmonic Lock; REFR I/II the beam was moving or focused when fired (or bounced); REFR III the hit is a bounced
 *   segment; ARC the struck part touches one of the pilot's live arcs or nodes.
 * Fire-time stamp (`conditionBps`): focused shots carry 10_000, unfocused lanes carry 10_000 when the plane was moving
 * (0 when still for `stillHoldTicks`; the still state only selects the REFR boss floor, it never lowers damage).
 *
 * Strafe Prism lean (W10d): the core lane never leans, so a leaned volley still lands the plain beam on the part ahead;
 * the shared `E` models straight lanes, so `hitDamageSub` scales a leaned volley's boss hits by `E(straight) / E(leaned)`
 * on the hit geometry (`leanBossFactorBps`) and the volley realizes `T × bare` wherever its core lands.
 *
 * regs: 0 = Harmonic Lock held target (`(uid + 1) × HELD_PACK + held ticks`, 0 = none), 1 = Rail Cannon charge ticks
 *       (+ the tier cooldown per focused rail volley, paused otherwise), 2 = tick of the last focused rail volley + 1
 *       (0 = none; hit-stop slides it, see `slideTimestampDuringHitStop`), 3..7 = Tesla nodes (`packNode`, 0 = empty).
 * Prism rays use `tendrilIdx` as their split generation (`RAY_SPLITS` splits once more, `RAY_FINAL` never does); primary
 * lanes of a leaned volley carry `LEAN_TAG + lean` there (straight lanes keep the spawn default −1).
 */
import { getWeaponTier, type WeaponTierDef } from '@content/types';
import { BPS_ONE, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import {
  ANGLE_UP,
  absInt,
  clampInt,
  divTrunc,
  fanOffset,
  fxCos,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { SLOW_FIELD_KIND, enemyIntangible, nextLiveBullet, type EnemySlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import { pushSlowField } from '../overhaulCore';
import {
  FAMILY_FLIGHT,
  FAMILY_FOCUS,
  FAMILY_ROLE,
  FUSE_PAYLOAD,
  MAX_FUSE_GEN_DEPTH,
  cardBossFloorDeltaBps,
  cardBossPeakDeltaBps,
  ownedRank,
  resetOverhaulVolley,
  resolveVolleyRanks,
  SEGMENT_FLAG,
  cardParams,
  type BossHitGeometry,
  type OverhaulVolleyState,
  type V07FireParams,
  type V07PilotWeaponView,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
  type WeaponBehaviorHandler,
} from './behavior';
import { availablePilotSlowFields, emitTierVolley, laneCenterReachFx, laneHitsTarget, spawnShotAt, syncOrStepPilotOrbiters, tierTotalDmgSub } from './shared';

const ANGLE_MASK = 1023;

/** Register map (see the file header). */
const REG_HELD = 0;
const REG_CHARGE_TICKS = 1;
export const REG_LAST_RAIL_TICK = 2;
const REG_NODE0 = 3;
const MAX_NODES = 5;
/** Harmonic Lock packing: `(uid + 1) × HELD_PACK + min(held ticks, HELD_TICKS_CAP)`. */
const HELD_PACK = 64;
const HELD_TICKS_CAP = 63;

/** Collimator: the fused rail is twice the core lane's width. */
const RAIL_WIDTH_MULT = 2;
/** A focused streak survives a gap of up to two volley intervals (chill / Echo hand-offs). */
const RAIL_STREAK_GAP_VOLLEYS = 2;
/** Rail Cannon slug: a 4 px lance that crosses up to 16 boss parts. */
const SLUG_RADIUS_FX = 1_024;
const SLUG_BOSS_PART_PIERCE = 16;
const SLUG_PIERCE = 99;
/** Prism rays (Prism Split, partner fan): 2 px, half the parent's damage, 16 t of flight. */
const RAY_RADIUS_FX = 512;
const RAY_DAMAGE_BPS = 5_000;
const RAY_MAX_AGE_TICKS = 16;
/** Ray split generation (`tendrilIdx`): a first-generation Prism Split ray splits once more, every other ray never does. */
const RAY_SPLITS = 0;
const RAY_FINAL = 1;
/** Mirror Walls partner refraction: a lane entering 12 px of the partner's plane fans out (≤ 1 fan per tick). */
const PARTNER_REFRACT_RADIUS_FX = 3_072;
const PROC_PARTNER_FAN = 3;
/** Nodes within 16 px merge (refresh) instead of stacking. */
const NODE_MERGE_RADIUS_FX = 4_096;
/** Tesla Web links slow enemy bullets within 8 px of the link. */
const LINK_SLOW_HALF_WIDTH_FX = 2_048;
/** At most this many slow fields per pilot per tick (the world holds 8, shared with the partner). */
const PILOT_SLOW_FIELD_CAP = 4;
/** Strafe Prism: a leaned volley's lanes carry `LEAN_TAG + lean` in `tendrilIdx` (|lean| < `LEAN_TAG_SPAN`). */
const LEAN_TAG = 4_096;
const LEAN_TAG_SPAN = 1_024;
/** Strafe Prism boss factor cap (mirrors the shared calibration's 4 × T per-hit cap). */
const LEAN_FACTOR_MAX_BPS = 40_000;

/* ------------------------------------------------------------------ */
/* Tesla node packing (render mirrors it in src/render/overhauls/beam) */
/* ------------------------------------------------------------------ */

/** `ttl << 18 | yPx << 9 | xPx` (px 0..511, ttl ≤ 511); 0 = empty slot. */
function packNode(xFx: number, yFx: number, ttl: number): number {
  const xPx = clampInt(xFx >> 8, 0, (PLAYFIELD_W_FX >> 8) - 1);
  const yPx = clampInt(yFx >> 8, 0, (PLAYFIELD_H_FX >> 8) - 1);
  return (ttl << 18) | (yPx << 9) | xPx;
}

function nodeTtl(node: number): number {
  return node >> 18;
}

function nodeXFx(node: number): number {
  return ((node & 511) << 8) + 128;
}

function nodeYFx(node: number): number {
  return (((node >> 9) & 511) << 8) + 128;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function beamParams(tables: V07WeaponTables, family: number, rank: number) {
  return cardParams(tables, 'wpn_beam', family, rank);
}

function railRadiusFx(tierDef: WeaponTierDef): number {
  return tierDef.emitters[0]!.hitboxRadiusFx * RAIL_WIDTH_MULT;
}

/**
 * Rail Cannon charge period (ticks of focused fire per slug, cumulative). Each focused rail volley adds the tier's
 * cooldown, so one slug rides every `slugPeriodVolleys` focused volleys whatever the Fire / Focus rhythm.
 */
function chargeTicks(tables: V07WeaponTables): number {
  return maxInt(1, beamParams(tables, FAMILY_FOCUS, 3).focusHoldTicks ?? 60);
}

/** Rail Cannon charge period in volleys at the tier cadence (60 t → 20 volleys at cd 3). */
function slugPeriodVolleys(tables: V07WeaponTables, tierDef: WeaponTierDef): number {
  const cd = maxInt(1, tierDef.cooldownTicks);
  return maxInt(1, divTrunc(chargeTicks(tables) + cd - 1, cd));
}

/** Fused rail damage per volley: the tier volley (`baseSub`) × Collimator, at full power with or without Rail Cannon. */
function fullRailSub(tables: V07WeaponTables, baseSub: number): number {
  return scaleBps(baseSub, beamParams(tables, FAMILY_FOCUS, 1).nearDamageBps ?? 14_000);
}

function slugSub(tables: V07WeaponTables, fullSub: number): number {
  return scaleBps(fullSub, beamParams(tables, FAMILY_FOCUS, 3).nearDamageBps ?? 40_000);
}

/** True when the plane has been still for `stillHoldTicks` (selects the REFR boss floor; never lowers damage). */
function planeStill(tables: V07WeaponTables, p: V07PilotWeaponView): boolean {
  return p.stillTicks >= (beamParams(tables, FAMILY_FLIGHT, 1).stillHoldTicks ?? 8);
}

/** Mirror Walls: true when `shot` already reflected off a side wall (every Mirror Walls beam shot starts with 2 bounces). */
function isBounced(tables: V07WeaponTables, shot: V07ShotSlotView): boolean {
  if (ownedRank(shot.upgradeMask, FAMILY_FLIGHT) < 3) return false;
  return shot.ricochetRemaining < (beamParams(tables, FAMILY_FLIGHT, 3).wallBounces ?? 2);
}

/** The partner when Alive (else `null`). */
function livePartner(world: WorldState, pilot: 0 | 1): PlayerState | null {
  const other = world.players[pilot === 0 ? 1 : 0];
  return other.active && other.status === 'Alive' ? other : null;
}

/** The partner when Alive and inside the Tesla Link range of the plane. */
function linkedPartner(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, rank: number): PlayerState | null {
  const partner = livePartner(ctx.world, p.pilot);
  if (partner === null) return null;
  const range = beamParams(ctx.tables, FAMILY_ROLE, rank).partnerRangeFx ?? 46_080;
  return fxWithinRadius(p.x, p.y, partner.x, partner.y, range) ? partner : null;
}

/** Non-boss prism ray (Prism Split / partner fan): split lineage for the shared ray cap. */
function spawnPrismRay(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  from: V07ShotSlotView,
  x: number,
  y: number,
  ang: number,
  dmgSub: number,
  generation: number,
): boolean {
  const speed = maxInt(absInt(from.vx), absInt(from.vy));
  const ray = spawnShotAt(ctx, p, x, y, ang, speed, RAY_RADIUS_FX, dmgSub, 0, RAY_MAX_AGE_TICKS, speed * RAY_MAX_AGE_TICKS);
  if (ray === null) return false;
  ray.genDepth = MAX_FUSE_GEN_DEPTH;
  ray.isShrapnel = true;
  ray.fusePayloadKind = FUSE_PAYLOAD.SPLIT;
  ray.upgradeMask = from.upgradeMask;
  ray.shotClass = 3;
  ray.tendrilIdx = generation;
  ray.ricochetRemaining = ownedRank(from.upgradeMask, FAMILY_FLIGHT) >= 3 ? (beamParams(ctx.tables, FAMILY_FLIGHT, 3).wallBounces ?? 2) : 0;
  for (const uid of from.hitUids) ray.hitUids.push(uid);
  return true;
}

/** Fans `count` rays across `spreadAng` around `headingAng`, honoring the per-pilot ray cap. */
function spawnPrismFan(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  from: V07ShotSlotView,
  x: number,
  y: number,
  count: number,
  spreadAng: number,
  generation: number,
): number {
  const cap = beamParams(ctx.tables, FAMILY_FLIGHT, 2).subShotCap ?? 24;
  const room = cap - ctx.countPilotChildShots(p, FUSE_PAYLOAD.SPLIT);
  const dmg = scaleBps(from.damageSub, RAY_DAMAGE_BPS);
  let spawned = 0;
  for (let i = 0; i < count && spawned < room; i++) {
    if (!spawnPrismRay(ctx, p, from, x, y, (from.angleAng + fanOffset(spreadAng, count, i)) & ANGLE_MASK, dmg, generation)) break;
    spawned += 1;
  }
  return spawned;
}

/* ------------------------------------------------------------------ */
/* RAIL (FOCUS)                                                        */
/* ------------------------------------------------------------------ */

function heldUidPlusOne(p: V07PilotWeaponView): number {
  return divTrunc(p.overhaulRegs[REG_HELD]!, HELD_PACK);
}

function heldTicks(p: V07PilotWeaponView): number {
  const packed = p.overhaulRegs[REG_HELD]!;
  return packed - divTrunc(packed, HELD_PACK) * HELD_PACK;
}

/** Harmonic Lock: true when `e` is the target `p` has held under the focused rail for the lock time. */
function isLockedBy(tables: V07WeaponTables, p: V07PilotWeaponView, e: EnemySlot): boolean {
  if (ownedRank(p.upgradeMask, FAMILY_FOCUS) < 2 || heldUidPlusOne(p) !== e.uid + 1) return false;
  return heldTicks(p) >= (beamParams(tables, FAMILY_FOCUS, 2).focusHoldTicks ?? 45);
}

/**
 * Collimator: one double-width full-power rail from the plane centre; Rail Cannon discharges its slug from the first
 * focused volley after the (paused, cumulative) charge fills.
 */
function fireCollimatorRail(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, tierDef: WeaponTierDef, params: V07FireParams, volley: OverhaulVolleyState): void {
  const tables = ctx.tables;
  const core = tierDef.emitters[0]!;
  const speed = scaleBps(core.speedFx, volley.speedBps);
  const full = fullRailSub(tables, scaleBps(volley.tierTotalDmgSub, params.dmgBps));
  const maxAge = maxInt(1, divTrunc(core.rangeFx, maxInt(1, speed)));
  const rail = spawnShotAt(
    ctx,
    p,
    p.x,
    p.y - core.muzzleOffsetFx,
    ANGLE_UP,
    speed,
    railRadiusFx(tierDef),
    full,
    core.pierce + params.extraPierce + volley.extraPierce,
    maxAge,
    core.rangeFx,
  );
  if (rail !== null) {
    rail.hardRangeCapFx = params.hardRangeCapFx;
    rail.ordnanceBreaker = params.ordnanceBreaker || volley.ordnanceBreaker;
    rail.ricochetRemaining = volley.wallBounces;
    rail.shotClass = 1;
    rail.conditionBps = BPS_ONE;
  }
  p.overhaulRegs[REG_LAST_RAIL_TICK] = ctx.world.tick + 1;
  if (volley.rank0 < 3) return;
  // Rail Cannon: the charge fills per focused volley fired (a held Focus without Fire banks nothing), so exactly one
  // volley in `slugPeriodVolleys` carries the slug, as `bossVolleyExpectation` averages it.
  const period = chargeTicks(tables);
  const charge = minInt(p.overhaulRegs[REG_CHARGE_TICKS]! + maxInt(1, tierDef.cooldownTicks), period);
  if (charge < period) {
    p.overhaulRegs[REG_CHARGE_TICKS] = charge;
    return;
  }
  p.overhaulRegs[REG_CHARGE_TICKS] = 0;
  const prm = beamParams(tables, FAMILY_FOCUS, 3);
  const slugSpeed = prm.projectileSpeedFx ?? 7_168;
  const slug = spawnShotAt(
    ctx,
    p,
    p.x,
    p.y,
    ANGLE_UP,
    slugSpeed,
    SLUG_RADIUS_FX,
    slugSub(tables, full),
    prm.pierceBonus ?? SLUG_PIERCE,
    divTrunc(PLAYFIELD_H_FX, slugSpeed) + 1,
    PLAYFIELD_H_FX,
  );
  if (slug === null) return;
  slug.shotClass = 1;
  slug.bossPartPierce = SLUG_BOSS_PART_PIERCE;
  slug.coreArmorBypass = prm.bypassHardpointShield === true;
  slug.ricochetRemaining = volley.wallBounces;
  slug.conditionBps = BPS_ONE;
  ctx.emitProc(p, 'rail_slug', p.x, p.y);
}

/** Nearest enemy (boss parts included) under the rail column above (`x0`, `y0`). */
function railTarget(world: WorldState, x0: number, y0: number, halfWidthFx: number, rangeFx: number): EnemySlot | null {
  let best: EnemySlot | null = null;
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e)) continue;
    if (e.y > y0 + e.radiusFx || y0 - e.y > rangeFx + e.radiusFx || e.y < -e.radiusFx) continue;
    if (absInt(e.x - x0) > halfWidthFx + e.radiusFx) continue;
    if (best === null || e.y > best.y) best = e;
  }
  return best;
}

/**
 * Harmonic Lock: tracks the target under the focused rail; once held for `focusHoldTicks` it is fully JAMmed (refreshed
 * every tick while held; boss parts by the JAM rule, never the core). The rail column starts where the rail leaves:
 * the Phantom Echo while it lives (`fireWeapon` fires from it, and `echoTicks` only changes in Step 1), else the plane.
 */
function stepHarmonicLock(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const regs = p.overhaulRegs;
  const tierDef = getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel);
  const core = tierDef.emitters[0]!;
  const firing = regs[REG_LAST_RAIL_TICK]! > 0 && ctx.world.tick - (regs[REG_LAST_RAIL_TICK]! - 1) <= maxInt(1, tierDef.cooldownTicks) * RAIL_STREAK_GAP_VOLLEYS;
  const fromEcho = p.echoTicks > 0;
  const originX = fromEcho ? p.echoX : p.x;
  const originY = fromEcho ? p.echoY : p.y;
  const target = firing ? railTarget(ctx.world, originX, originY - core.muzzleOffsetFx, railRadiusFx(tierDef), core.rangeFx) : null;
  if (target === null) {
    regs[REG_HELD] = 0;
    return;
  }
  const held = heldUidPlusOne(p) === target.uid + 1 ? minInt(heldTicks(p) + 1, HELD_TICKS_CAP) : 1;
  regs[REG_HELD] = (target.uid + 1) * HELD_PACK + held;
  const prm = beamParams(ctx.tables, FAMILY_FOCUS, 2);
  if (held >= (prm.focusHoldTicks ?? 45)) ctx.jamEnemy(p, target, prm.jamTicks ?? 12, prm.jamScaleBps ?? 0);
}

/* ------------------------------------------------------------------ */
/* REFR (FLIGHT)                                                       */
/* ------------------------------------------------------------------ */

/**
 * Every unfocused primary lane: the moving / still condition stamp and, with Strafe Prism, the strafe lean
 * (`steerBps` × `steerMaxAng`) on every side lane; the core lane(s) stay straight on the part ahead. Every lane of a
 * leaned volley carries the lean (`LEAN_TAG + lean` in `tendrilIdx`) for the boss calibration (`leanBossFactorBps`).
 */
function tagPrimary(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: { readonly speedFx: number; readonly shotClass?: number },
  volley: OverhaulVolleyState,
): void {
  const tables = ctx.tables;
  shot.conditionBps = planeStill(tables, p) ? 0 : BPS_ONE;
  const lean = strafeLean(tables, p, volley);
  if (lean === 0) return;
  shot.tendrilIdx = LEAN_TAG + lean;
  if (isCoreLane(emitter.shotClass)) return;
  const ang = (ANGLE_UP + lean) & ANGLE_MASK;
  const speed = scaleBps(emitter.speedFx, volley.speedBps);
  shot.angleAng = ang;
  shot.vx = fxMul(fxCos(ang), speed);
  shot.vy = fxMul(fxSin(ang), speed);
}

/** Strafe Prism lean (Angle1024, signed) of an unfocused volley: `steerBps` × `steerMaxAng`, 0 without the card. */
function strafeLean(tables: V07WeaponTables, p: V07PilotWeaponView, volley: OverhaulVolleyState): number {
  if (volley.rank1 < 1 || p.focused || p.steerBps === 0) return 0;
  return scaleBps(beamParams(tables, FAMILY_FLIGHT, 1).steerMaxAng ?? 85, p.steerBps);
}

/** The core lane(s) (`shotClass 1`, and untagged emitters) never lean: the plain beam stays on the part ahead. */
function isCoreLane(shotClass: number | undefined): boolean {
  return shotClass === undefined || shotClass <= 1;
}

/** The fire-time Strafe Prism lean a primary lane carries (0 = a straight volley). */
function laneLean(shot: V07ShotSlotView): number {
  return shot.genDepth === 0 && shot.tendrilIdx >= LEAN_TAG - LEAN_TAG_SPAN ? shot.tendrilIdx - LEAN_TAG : 0;
}

/** Mirror Walls co-op: a lane entering the partner's plane fans into rays from the partner (≤ 1 fan per tick). */
function stepPartnerRefraction(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const partner = livePartner(ctx.world, p.pilot);
  if (partner === null) return;
  const prm = beamParams(ctx.tables, FAMILY_FLIGHT, 3);
  const r = PARTNER_REFRACT_RADIUS_FX;
  for (const s of ctx.world.pools.playerShots) {
    const shot = s as V07ShotSlotView;
    if (!shot.active || shot.pilot !== p.pilot || shot.genDepth !== 0 || shot.isShrapnel || shot.weaponId !== 'wpn_beam') continue;
    // Drone darts and wingman rounds carry the pilot's weapon id but are not beam lanes.
    if (shot.isInterceptor || shot.moduleShot) continue;
    if (fxWithinRadius(shot.prevX, shot.prevY, partner.x, partner.y, r)) continue;
    if (!fxSegmentHitsCircle(shot.prevX, shot.prevY, shot.x, shot.y, partner.x, partner.y, r)) continue;
    if (!ctx.procAllowed(p, PROC_PARTNER_FAN, 1)) return;
    if (spawnPrismFan(ctx, p, shot, partner.x, partner.y, prm.partnerFanCount ?? 5, prm.childSpreadAng ?? 204, RAY_FINAL) > 0) {
      ctx.emitProc(p, 'prism_refract', partner.x, partner.y);
    }
    return;
  }
}

/* ------------------------------------------------------------------ */
/* ARC (ROLE)                                                          */
/* ------------------------------------------------------------------ */

/** Arc segment scratch (Fx): partner 1 + plane→node 5 + partner→node 5 + node↔node 10. */
const MAX_ARC_SEGMENTS = 21;
const ARC_SEGS = new Int32Array(MAX_ARC_SEGMENTS * 4);

/** Writes segment `n` into `ARC_SEGS` (dropped past `MAX_ARC_SEGMENTS`) and returns the new count. */
function pushArc(n: number, x0: number, y0: number, x1: number, y1: number): number {
  if (n >= MAX_ARC_SEGMENTS) return n;
  const o = n * 4;
  ARC_SEGS[o] = x0;
  ARC_SEGS[o + 1] = y0;
  ARC_SEGS[o + 2] = x1;
  ARC_SEGS[o + 3] = y1;
  return n + 1;
}

/**
 * Collects every live arc of `p` into `ARC_SEGS` (x0, y0, x1, y1 per segment) and returns the count: the partner link,
 * plane→node links in range and, with Tesla Web, partner→node and node↔node links.
 */
function collectArcs(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, rank: number): number {
  const regs = p.overhaulRegs;
  const nodeRange = beamParams(ctx.tables, FAMILY_ROLE, rank).arcRangeFx ?? 51_200;
  let n = 0;
  const partner = linkedPartner(ctx, p, rank);
  if (partner !== null) n = pushArc(n, p.x, p.y, partner.x, partner.y);
  const web = rank >= 3 ? livePartner(ctx.world, p.pilot) : null;
  for (let i = 0; i < MAX_NODES; i++) {
    const node = regs[REG_NODE0 + i]!;
    if (node === 0) continue;
    const nx = nodeXFx(node);
    const ny = nodeYFx(node);
    if (fxWithinRadius(p.x, p.y, nx, ny, nodeRange)) n = pushArc(n, p.x, p.y, nx, ny);
    if (rank < 3) continue;
    if (web !== null && fxWithinRadius(web.x, web.y, nx, ny, nodeRange)) n = pushArc(n, web.x, web.y, nx, ny);
    for (let j = i + 1; j < MAX_NODES; j++) {
      const other = regs[REG_NODE0 + j]!;
      if (other === 0 || !fxWithinRadius(nx, ny, nodeXFx(other), nodeYFx(other), nodeRange)) continue;
      n = pushArc(n, nx, ny, nodeXFx(other), nodeYFx(other));
    }
  }
  return n;
}

/** Drops (or merge-refreshes) a Tesla node; a full set replaces the node closest to expiry. */
function dropNode(p: V07PilotWeaponView, xFx: number, yFx: number, ttl: number, cap: number): void {
  const regs = p.overhaulRegs;
  const slots = minInt(cap, MAX_NODES);
  let target = -1;
  for (let i = 0; i < slots; i++) {
    const node = regs[REG_NODE0 + i]!;
    if (node !== 0 && fxWithinRadius(nodeXFx(node), nodeYFx(node), xFx, yFx, NODE_MERGE_RADIUS_FX)) {
      target = i;
      break;
    }
  }
  if (target < 0) {
    for (let i = 0; i < slots; i++) {
      const node = regs[REG_NODE0 + i]!;
      if (node === 0) {
        target = i;
        break;
      }
      if (target < 0 || nodeTtl(node) < nodeTtl(regs[REG_NODE0 + target]!)) target = i;
    }
  }
  regs[REG_NODE0 + target] = packNode(xFx, yFx, ttl);
}

function dropNodeAtRank(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, rank: number, xFx: number, yFx: number): void {
  const prm = beamParams(ctx.tables, FAMILY_ROLE, rank);
  dropNode(p, xFx, yFx, prm.anchorTicks ?? 180, prm.anchorCap ?? 3);
  ctx.emitProc(p, 'tesla_node', xFx, yFx);
}

/** AABB pre-check before the exact swept segment-circle test. */
function segmentNear(x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, r: number): boolean {
  if (cx + r < minInt(x0, x1) || cx - r > maxInt(x0, x1) || cy + r < minInt(y0, y1) || cy - r > maxInt(y0, y1)) return false;
  return fxSegmentHitsCircle(x0, y0, x1, y1, cx, cy, r);
}

/**
 * One Tesla arc: cuts ordnance it crosses every tick and, on pulse ticks (`dmgSub > 0`), damages and JAMs every non-boss
 * air (and ground, rank II+) unit it crosses once. A Harmonic-locked target takes the lock bonus. Live Nodes: a kill on
 * the arc drops a node at the wreck.
 */
function teslaArc(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, x0: number, y0: number, x1: number, y1: number, halfW: number, dmgSub: number, rank: number): void {
  const world = ctx.world;
  if (dmgSub > 0) {
    const prm = beamParams(ctx.tables, FAMILY_ROLE, rank);
    const layers = SEGMENT_FLAG.AIR | (rank >= 2 ? SEGMENT_FLAG.GROUND : 0);
    const lockBps = beamParams(ctx.tables, FAMILY_FOCUS, 2).nearDamageBps ?? 13_000;
    for (const e of world.pools.enemies) {
      if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || e.bossPartId !== null || !e.shutterOpen || enemyIntangible(e)) continue;
      const air = e.layer === 'air';
      if ((layers & (air ? SEGMENT_FLAG.AIR : SEGMENT_FLAG.GROUND)) === 0) continue;
      if (!segmentNear(x0, y0, x1, y1, e.x, e.y, halfW + e.radiusFx)) continue;
      const dmg = isLockedBy(ctx.tables, p, e) ? scaleBps(dmgSub, lockBps) : dmgSub;
      if (ctx.damageEnemy(p, e, dmg, 'arc') > 0 && e.hpSub <= 0) {
        if (rank >= 2) dropNodeAtRank(ctx, p, rank, e.x, e.y);
        continue;
      }
      if (air) ctx.jamEnemy(p, e, prm.jamTicks ?? 20, prm.jamScaleBps ?? 0);
    }
  }
  const liveBullets = world.pools.enemyBullets;
  for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
    const b = liveBullets[bi]!;
    if (!b.active || b.ordnanceKind === 'none') continue;
    if (segmentNear(x0, y0, x1, y1, b.x, b.y, halfW + b.radiusFx)) ctx.cutOrdnance(p, b);
  }
}

/**
 * Tesla Link / Live Nodes / Tesla Web: ages the nodes, runs every live arc of `p` for this tick, then registers the
 * slow fields (Tesla Web links at 50%, then Live Nodes circles at 60%; ≤ `PILOT_SLOW_FIELD_CAP`).
 */
function stepTesla(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, rank: number): void {
  const regs = p.overhaulRegs;
  for (let i = 0; i < MAX_NODES; i++) {
    const node = regs[REG_NODE0 + i]!;
    if (node === 0) continue;
    const ttl = nodeTtl(node) - 1;
    regs[REG_NODE0 + i] = ttl > 0 ? (node & 0x3_ffff) | (ttl << 18) : 0;
  }
  const world = ctx.world;
  if (world.players[p.pilot].status !== 'Alive') return;
  const prm = beamParams(ctx.tables, FAMILY_ROLE, rank);
  const tierDef = getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel);
  const pulseTicks = maxInt(1, prm.anchorPulseTicks ?? 6);
  const pulseDmg =
    world.tick % pulseTicks === 0
      ? scaleBps(divTrunc(tierTotalDmgSub(tierDef) * pulseTicks, maxInt(1, tierDef.cooldownTicks)), prm.nearDamageBps ?? 10_000)
      : 0;
  const halfW = prm.linkWidthFx ?? 1_024;
  const segs = collectArcs(ctx, p, rank);
  for (let s = 0; s < segs; s++) {
    const o = s * 4;
    teslaArc(ctx, p, ARC_SEGS[o]!, ARC_SEGS[o + 1]!, ARC_SEGS[o + 2]!, ARC_SEGS[o + 3]!, halfW, pulseDmg, rank);
  }
  if (rank < 2) return;
  const cap = world.players[1].active ? availablePilotSlowFields(world, p.pilot) : PILOT_SLOW_FIELD_CAP;
  let fields = 0;
  if (rank >= 3) {
    for (let s = 0; s < segs && fields < cap; s++) {
      const o = s * 4;
      if (!pushSlowField(world, SLOW_FIELD_KIND.SEGMENT, ARC_SEGS[o]!, ARC_SEGS[o + 1]!, ARC_SEGS[o + 2]!, ARC_SEGS[o + 3]!, LINK_SLOW_HALF_WIDTH_FX, prm.slowScaleBps ?? 5_000, p.pilot)) return;
      fields += 1;
    }
  }
  const nodePrm = beamParams(ctx.tables, FAMILY_ROLE, 2);
  for (let i = 0; i < MAX_NODES && fields < cap; i++) {
    const node = regs[REG_NODE0 + i]!;
    if (node === 0) continue;
    const nx = nodeXFx(node);
    const ny = nodeYFx(node);
    if (!pushSlowField(world, SLOW_FIELD_KIND.CIRCLE, nx, ny, nx, ny, nodePrm.anchorRadiusFx ?? 6_144, nodePrm.slowScaleBps ?? 6_000, p.pilot)) return;
    fields += 1;
  }
}

/** ARC boss condition: the struck boss part touches a live node or one of the pilot's live arcs. */
function partShocked(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, e: EnemySlot): boolean {
  const rank = ownedRank(p.upgradeMask, FAMILY_ROLE);
  if (rank < 1) return false;
  const regs = p.overhaulRegs;
  const nodeR = beamParams(ctx.tables, FAMILY_ROLE, 2).anchorRadiusFx ?? 6_144;
  for (let i = 0; i < MAX_NODES; i++) {
    const node = regs[REG_NODE0 + i]!;
    if (node !== 0 && fxWithinRadius(nodeXFx(node), nodeYFx(node), e.x, e.y, nodeR + e.radiusFx)) return true;
  }
  const halfW = beamParams(ctx.tables, FAMILY_ROLE, rank).linkWidthFx ?? 1_024;
  const segs = collectArcs(ctx, p, rank);
  for (let s = 0; s < segs; s++) {
    const o = s * 4;
    if (segmentNear(ARC_SEGS[o]!, ARC_SEGS[o + 1]!, ARC_SEGS[o + 2]!, ARC_SEGS[o + 3]!, e.x, e.y, halfW + e.radiusFx)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Boss expectation                                                    */
/* ------------------------------------------------------------------ */

/**
 * Every tier lane landing on the static part, each at `beamBps` (`mask = 0`: the bare tier, 10_000). `lean` bends the
 * side lanes as Strafe Prism fired them (0 = the straight tier).
 */
function laneExpectation(tierDef: WeaponTierDef, geo: BossHitGeometry, beamBps: number, lean = 0): number {
  let e = 0;
  for (const em of tierDef.emitters) {
    const bend = isCoreLane(em.shotClass) ? 0 : lean;
    for (let i = 0; i < em.count; i++) {
      const ang = (ANGLE_UP + bend + fanOffset(em.spreadAng, em.count, i)) & ANGLE_MASK;
      const reach = laneCenterReachFx(em.rangeFx, em.speedFx, 0, em.hitboxRadiusFx);
      if (laneHitsTarget(geo.cx + (em.offsetXFx ?? 0), geo.cy - em.muzzleOffsetFx, ang, em.hitboxRadiusFx, reach, geo)) e += scaleBps(em.damageSub, beamBps) * BPS_ONE;
    }
  }
  return e;
}

const LEAN_GEO: BossHitGeometry = { cx: 0, cy: 0, tx: 0, ty: 0, tr: 0 };

/**
 * Strafe Prism boss factor (bps) for a lane of a leaned volley striking boss part `e`: `E(straight) / E(leaned)` on
 * the same geometry. The shared calibration's `E` models the straight tier (it cannot see the fire-time lean), so
 * this folds the bend in: the leaned volley lands on `T × bare` wherever its straight core does, exactly as a straight
 * volley would. 10_000 when the volley was straight, or when either model misses the part (the calibration's own
 * fringe rule then applies); capped at 4×.
 */
function leanBossFactorBps(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, e: EnemySlot): number {
  const lean = laneLean(shot);
  if (lean === 0) return BPS_ONE;
  const tierDef = getWeaponTier(ctx.tables.weapons.wpn_beam, shot.weaponLevel);
  LEAN_GEO.cx = shot.fireOwnerX >= 0 ? shot.fireOwnerX : p.x;
  LEAN_GEO.cy = shot.originY;
  LEAN_GEO.tx = e.x;
  LEAN_GEO.ty = e.y;
  LEAN_GEO.tr = e.radiusFx;
  const straight = laneExpectation(tierDef, LEAN_GEO, BPS_ONE);
  const leaned = laneExpectation(tierDef, LEAN_GEO, BPS_ONE, lean);
  if (straight <= 0 || leaned <= 0) return BPS_ONE;
  return minInt(divTrunc(straight * BPS_ONE, leaned), LEAN_FACTOR_MAX_BPS);
}

/* ------------------------------------------------------------------ */
/* Boss condition                                                      */
/* ------------------------------------------------------------------ */

/** Condition (0 / 10_000, or the stamped Focus streak) of the card at (`family`, `rank`) for this boss hit. */
function cardConditionBps(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, e: EnemySlot, family: number, rank: number): number {
  if (family === FAMILY_FOCUS) {
    if (rank === 1) return shot.firedFocused ? BPS_ONE : 0;
    if (rank === 2) return isLockedBy(ctx.tables, p, e) ? BPS_ONE : 0;
    // Rail Cannon: any focused volley (the paused charge keeps one slug per 20 focused volleys at every rhythm).
    return shot.firedFocused ? BPS_ONE : 0;
  }
  if (family === FAMILY_FLIGHT) {
    const bounced = isBounced(ctx.tables, shot);
    if (rank === 3) return bounced ? BPS_ONE : 0;
    return shot.firedFocused || shot.conditionBps >= BPS_ONE || bounced ? BPS_ONE : 0;
  }
  return partShocked(ctx, p, e) ? BPS_ONE : 0;
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export const BEAM_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    resolveVolleyRanks(volley, p.upgradeMask);
    if (volley.rank1 >= 3) volley.wallBounces = beamParams(tables, FAMILY_FLIGHT, 3).wallBounces ?? 2;
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    BEAM_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    if (p.focused && volley.rank0 >= 1) {
      fireCollimatorRail(ctx, p, tierDef, params, volley);
      return;
    }
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);
  },

  onShotHit(ctx, p, shot, _enemy, _dealtDmgSub) {
    // Prism Split: a primary lane's first impact splits into two non-boss rays; each of those splits once more.
    if (ownedRank(shot.upgradeMask, FAMILY_FLIGHT) < 2) return;
    const prm = beamParams(ctx.tables, FAMILY_FLIGHT, 2);
    if (shot.genDepth === 0) {
      if (shot.hitUids.length !== 1 || shot.coreArmorBypass) return;
      spawnPrismFan(ctx, p, shot, shot.x, shot.y, prm.childCount ?? 2, prm.childSpreadAng ?? 142, RAY_SPLITS);
      return;
    }
    if (shot.fusePayloadKind !== FUSE_PAYLOAD.SPLIT || shot.tendrilIdx !== RAY_SPLITS) return;
    shot.tendrilIdx = RAY_FINAL;
    spawnPrismFan(ctx, p, shot, shot.x, shot.y, prm.childCount ?? 2, prm.childSpreadAng ?? 142, RAY_FINAL);
  },

  onShotKill(ctx, p, shot, killed) {
    // Tesla Link drops a node on a core-lane kill while no partner is linked; Live Nodes on every kill.
    const rank = ownedRank(shot.upgradeMask, FAMILY_ROLE);
    if (rank < 1) return;
    if (rank < 2 && (shot.genDepth !== 0 || shot.shotClass !== 1 || linkedPartner(ctx, p, rank) !== null)) return;
    dropNodeAtRank(ctx, p, rank, killed.x, killed.y);
  },

  onFuseTrigger() {
    return true;
  },

  onAnchorPulse() {
    // Tesla nodes live in the registers; the beam plants no anchors.
  },

  stepOrbiters(ctx, p) {
    syncOrStepPilotOrbiters(ctx, p, null);
  },

  stepPilot(ctx, p) {
    const mask = p.upgradeMask;
    const regs = p.overhaulRegs;
    const rankRail = ownedRank(mask, FAMILY_FOCUS);
    // Rail Cannon: focused rail volleys charge (`fireCollimatorRail`), release pauses; a downed pilot (or a build
    // without the card) drops the charge.
    const status = ctx.world.players[p.pilot].status;
    if (rankRail < 3 || (status !== 'Alive' && status !== 'PendingDeathbomb')) regs[REG_CHARGE_TICKS] = 0;
    if (rankRail >= 2 && p.focused) stepHarmonicLock(ctx, p);
    else regs[REG_HELD] = 0;
    if (ownedRank(mask, FAMILY_FLIGHT) >= 3) stepPartnerRefraction(ctx, p);
    const rankArc = ownedRank(mask, FAMILY_ROLE);
    if (rankArc >= 1) stepTesla(ctx, p, rankArc);
  },

  onGraze() {
    // No PL-7 card reacts to grazes.
  },

  onBomb() {
    // No PL-7 card reacts to bombs.
  },

  hitDamageSub(ctx, p, shot, e, dmgSub) {
    // Stage-only shaping; on boss parts these effects live in the floor / peak declaration (`bossConditionBps`). A
    // boss part only sees the Strafe Prism lean geometry (`leanBossFactorBps`).
    if (e.bossPartId !== null) {
      const factor = leanBossFactorBps(ctx, p, shot, e);
      return factor === BPS_ONE ? dmgSub : divTrunc(dmgSub * factor, BPS_ONE);
    }
    const tables = ctx.tables;
    let dmg = dmgSub;
    // Mirror Walls: a reflected segment.
    if (isBounced(tables, shot)) dmg = scaleBps(dmg, beamParams(tables, FAMILY_FLIGHT, 3).bounceDamageBps ?? 15_000);
    // Harmonic Lock: the locked target takes more from all of this pilot's fire.
    if (isLockedBy(tables, p, e)) dmg = scaleBps(dmg, beamParams(tables, FAMILY_FOCUS, 2).nearDamageBps ?? 13_000);
    return dmg;
  },

  bossConditionBps(ctx, p, shot, e) {
    // Swing-weighted blend of every owned card's own condition: the target lands on exactly floor + Σ swing × condition.
    const mask = shot.upgradeMask;
    let acc = 0;
    let weight = 0;
    for (let family = 0; family < 3; family++) {
      const rank = ownedRank(mask, family);
      for (let r = 1; r <= rank; r++) {
        const swing = cardBossPeakDeltaBps(ctx.tables, 'wpn_beam', family, r) - cardBossFloorDeltaBps(ctx.tables, 'wpn_beam', family, r);
        if (swing <= 0) continue;
        acc += swing * cardConditionBps(ctx, p, shot, e, family, r);
        weight += swing;
      }
    }
    return weight <= 0 ? BPS_ONE : divTrunc(acc, weight);
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo, focused) {
    // Unfocused (and every mask without Collimator) fires the tier's straight lanes at bare damage: a Strafe Prism
    // lean is folded in per hit (`leanBossFactorBps`, the fire-time lean is not visible here), rays and arcs never
    // hit bosses. Focused Collimator lands one full rail plus, with
    // Rail Cannon, the slug averaged over its charge period.
    if (mask === 0) return laneExpectation(tierDef, geo, BPS_ONE);
    const rankRail = ownedRank(mask, FAMILY_FOCUS);
    if (!focused || rankRail === 0) return laneExpectation(tierDef, geo, BPS_ONE);
    const core = tierDef.emitters[0]!;
    const radius = railRadiusFx(tierDef);
    const full = fullRailSub(tables, tierTotalDmgSub(tierDef));
    let e = 0;
    if (laneHitsTarget(geo.cx, geo.cy - core.muzzleOffsetFx, ANGLE_UP, radius, laneCenterReachFx(core.rangeFx, core.speedFx, 0, radius), geo)) {
      e += full * BPS_ONE;
    }
    if (rankRail >= 3 && laneHitsTarget(geo.cx, geo.cy, ANGLE_UP, SLUG_RADIUS_FX, 0, geo)) {
      e += divTrunc(slugSub(tables, full) * BPS_ONE, slugPeriodVolleys(tables, tierDef));
    }
    return e;
  },
};
