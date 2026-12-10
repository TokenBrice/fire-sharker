/**
 * Fire Sharker Overhauls v3 — `wpn_beam` (PL-7 Prism Lancer) Overhaul behaviors (docs/plans/overhauls-v3.md §4).
 *
 *   RAIL  (FOCUS)  I Collimator: focused, every lane fuses into one double-width rail carrying +40% of the tier volley
 *                  (cost: one lane, no coverage) →
 *                  II Harmonic Lock: the target held under the focused rail for 45 t is fully JAMmed while held and takes
 *                  +30% from all of this pilot's fire (shots, rays, arcs) →
 *                  III Rail Cannon: each 60 t of unbroken Focus discharges a ×4 slug (4 full rail volleys) that pierces
 *                  every boss part in line and hits the core through live hardpoints (`coreArmorBypass`, D-072); the
 *                  charging rail runs at −30%.
 *   REFR  (FLIGHT) I Strafe Prism: unfocused lanes bend up to ±30° with `steerBps` (cost: still and unfocused, −20%) →
 *                  II Prism Split: a lane's first hit splits into two ±25° non-boss rays that split once more (≤ 24) →
 *                  III Mirror Walls: lanes and rays bounce twice off the side walls, +50% after a bounce; co-op, a lane
 *                  entering the partner's plane fans into 5 non-boss rays from the partner.
 *   ARC   (ROLE)   I Tesla Link: a damaging arc (air; ×2 damage, cuts ordnance, JAMs air 20 t) to the partner within
 *                  180 px and to Tesla nodes; core kills drop nodes while no partner is linked (180 t, ≤ 3); main beam
 *                  −20% →
 *                  II Live Nodes: every kill drops a node (≤ 4), arcs hit ground, nodes slow bullets to 60% within 24 px →
 *                  III Tesla Web: nodes last 360 t (≤ 5) and link to each other and to both pilots; links slow bullets to
 *                  50%; main beam −35%.
 *
 * Boss damage (D-076): arcs, rays and partner fans never touch boss parts, so the lanes, the focused rail and the slug
 * carry every boss hit. `bossVolleyExpectation` models exactly what each FOCUS state fires (the +40% rail, the −30%
 * charging rail and the slug averaged over its 20-volley period); stage-only shaping (the ARC main-beam cost, the still
 * cost, bounce bonus, locked-target bonus) is non-boss only in `hitDamageSub`. Every card declares a floor and a peak;
 * `bossConditionBps` blends each owned card's own condition by its declared swing, so a hit realizes
 * `floor + Σ swing × condition` exactly:
 *   RAIL I the hit is from the focused rail; RAIL II the struck part is locked by Harmonic Lock; RAIL III the unbroken
 *   Focus streak (stamped at fire time, `focusHeldTicks / 60`; the slug is always 10_000); REFR I/II the beam was
 *   moving or focused when fired (or bounced); REFR III the hit is a bounced segment; ARC the struck part touches one of
 *   the pilot's live arcs or nodes.
 * Fire-time stamp (`conditionBps`): focused shots carry the Focus streak, unfocused lanes carry 10_000 when the plane was
 * moving (0 when still for `stillHoldTicks`).
 *
 * regs: 0 = Harmonic Lock held target (`(uid + 1) × HELD_PACK + held ticks`, 0 = none), 1 = Rail Cannon charge ticks,
 *       2 = tick of the last focused rail volley + 1 (0 = none), 3..7 = Tesla nodes (`packNode`, 0 = empty).
 * Prism rays use `tendrilIdx` as their split generation (`RAY_SPLITS` splits once more, `RAY_FINAL` never does).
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
import { SLOW_FIELD_KIND, type EnemySlot } from '@sim/state/pools';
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
import { emitTierVolley, laneCenterReachFx, laneHitsTarget, spawnShotAt, syncOrStepPilotOrbiters } from './shared';

const ANGLE_MASK = 1023;

/** Register map (see the file header). */
const REG_HELD = 0;
const REG_CHARGE_TICKS = 1;
const REG_LAST_RAIL_TICK = 2;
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

function tierTotalSub(tierDef: WeaponTierDef): number {
  let total = 0;
  for (const em of tierDef.emitters) total += em.damageSub * em.count;
  return total;
}

function railRadiusFx(tierDef: WeaponTierDef): number {
  return tierDef.emitters[0]!.hitboxRadiusFx * RAIL_WIDTH_MULT;
}

/**
 * ARC cost: the main beam (lanes, rail, slug, and the rays split from them) at `farDamageBps` of the owned ARC rank
 * (10_000 without ARC). Applied at hit time on non-boss targets only: shots leave at bare-tier damage and on boss parts
 * the cost lives in the floor / peak declaration (the D-076 calibration would cancel a fire-time cost anyway).
 */
function mainBeamBps(tables: V07WeaponTables, mask: number): number {
  const rank = ownedRank(mask, FAMILY_ROLE);
  return rank === 0 ? BPS_ONE : (beamParams(tables, FAMILY_ROLE, rank).farDamageBps ?? BPS_ONE);
}

/** Rail Cannon charge period (ticks of unbroken Focus per slug). */
function chargeTicks(tables: V07WeaponTables): number {
  return maxInt(1, beamParams(tables, FAMILY_FOCUS, 3).focusHoldTicks ?? 60);
}

/** Rail Cannon charge period in volleys at the tier cadence (60 t → 20 volleys at cd 3). */
function slugPeriodVolleys(tables: V07WeaponTables, tierDef: WeaponTierDef): number {
  const cd = maxInt(1, tierDef.cooldownTicks);
  return maxInt(1, divTrunc(chargeTicks(tables) + cd - 1, cd));
}

/** Full-power fused rail damage: the tier volley (`baseSub`) × Collimator (the ARC cost applies at hit time). */
function fullRailSub(tables: V07WeaponTables, baseSub: number): number {
  return scaleBps(baseSub, beamParams(tables, FAMILY_FOCUS, 1).nearDamageBps ?? 14_000);
}

/** Rail damage per volley: full power, or the Rail Cannon charging rail (−30%). */
function railSub(tables: V07WeaponTables, fullSub: number, rankRail: number): number {
  return rankRail >= 3 ? scaleBps(fullSub, beamParams(tables, FAMILY_FOCUS, 3).farDamageBps ?? 7_000) : fullSub;
}

function slugSub(tables: V07WeaponTables, fullSub: number): number {
  return scaleBps(fullSub, beamParams(tables, FAMILY_FOCUS, 3).nearDamageBps ?? 40_000);
}

/** Focus streak condition stamp: `focusHeldTicks / charge period`, capped at 10_000. */
function streakConditionBps(tables: V07WeaponTables, p: V07PilotWeaponView): number {
  return minInt(BPS_ONE, divTrunc(p.focusHeldTicks * BPS_ONE, chargeTicks(tables)));
}

/** True when the plane has been still long enough for Strafe Prism's still cost. */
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
  // A ray split from a primary shot inherits its ARC cost (later generations already carry it).
  const parentSub = from.genDepth === 0 ? scaleBps(from.damageSub, mainBeamBps(ctx.tables, from.upgradeMask)) : from.damageSub;
  const dmg = scaleBps(parentSub, RAY_DAMAGE_BPS);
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

/** Collimator: one double-width rail from the plane centre; Rail Cannon discharges its slug every charge period. */
function fireCollimatorRail(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, tierDef: WeaponTierDef, params: V07FireParams, volley: OverhaulVolleyState): void {
  const tables = ctx.tables;
  const core = tierDef.emitters[0]!;
  const speed = scaleBps(core.speedFx, volley.speedBps);
  const full = fullRailSub(tables, scaleBps(volley.tierTotalDmgSub, params.dmgBps));
  const maxAge = maxInt(1, divTrunc(core.rangeFx, maxInt(1, speed)));
  const streak = streakConditionBps(tables, p);
  const rail = spawnShotAt(
    ctx,
    p,
    p.x,
    p.y - core.muzzleOffsetFx,
    ANGLE_UP,
    speed,
    railRadiusFx(tierDef),
    railSub(tables, full, volley.rank0),
    core.pierce + params.extraPierce + volley.extraPierce,
    maxAge,
    core.rangeFx,
  );
  if (rail !== null) {
    rail.hardRangeCapFx = params.hardRangeCapFx;
    rail.ordnanceBreaker = params.ordnanceBreaker || volley.ordnanceBreaker;
    rail.ricochetRemaining = volley.wallBounces;
    rail.shotClass = 1;
    rail.conditionBps = streak;
  }
  p.overhaulRegs[REG_LAST_RAIL_TICK] = ctx.world.tick + 1;
  if (volley.rank0 < 3 || p.overhaulRegs[REG_CHARGE_TICKS]! < chargeTicks(tables)) return;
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
    if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0) continue;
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
 * (`steerBps` × `steerMaxAng`).
 */
function tagPrimary(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: { readonly speedFx: number },
  volley: OverhaulVolleyState,
): void {
  const tables = ctx.tables;
  shot.conditionBps = planeStill(tables, p) ? 0 : BPS_ONE;
  if (volley.rank1 < 1 || p.steerBps === 0) return;
  const lean = scaleBps(beamParams(tables, FAMILY_FLIGHT, 1).steerMaxAng ?? 85, p.steerBps);
  if (lean === 0) return;
  const ang = (ANGLE_UP + lean) & ANGLE_MASK;
  const speed = scaleBps(emitter.speedFx, volley.speedBps);
  shot.angleAng = ang;
  shot.vx = fxMul(fxCos(ang), speed);
  shot.vy = fxMul(fxSin(ang), speed);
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
      if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || e.bossPartId !== null || !e.shutterOpen) continue;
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
  for (const b of world.pools.enemyBullets) {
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
      ? scaleBps(divTrunc(tierTotalSub(tierDef) * pulseTicks, maxInt(1, tierDef.cooldownTicks)), prm.nearDamageBps ?? 10_000)
      : 0;
  const halfW = prm.linkWidthFx ?? 1_024;
  const segs = collectArcs(ctx, p, rank);
  for (let s = 0; s < segs; s++) {
    const o = s * 4;
    teslaArc(ctx, p, ARC_SEGS[o]!, ARC_SEGS[o + 1]!, ARC_SEGS[o + 2]!, ARC_SEGS[o + 3]!, halfW, pulseDmg, rank);
  }
  if (rank < 2) return;
  let fields = 0;
  if (rank >= 3) {
    for (let s = 0; s < segs && fields < PILOT_SLOW_FIELD_CAP; s++) {
      const o = s * 4;
      if (!pushSlowField(world, SLOW_FIELD_KIND.SEGMENT, ARC_SEGS[o]!, ARC_SEGS[o + 1]!, ARC_SEGS[o + 2]!, ARC_SEGS[o + 3]!, LINK_SLOW_HALF_WIDTH_FX, prm.slowScaleBps ?? 5_000, p.pilot)) return;
      fields += 1;
    }
  }
  const nodePrm = beamParams(ctx.tables, FAMILY_ROLE, 2);
  for (let i = 0; i < MAX_NODES && fields < PILOT_SLOW_FIELD_CAP; i++) {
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

/** Every vertical tier lane landing on the static part, each at `beamBps` (`mask = 0`: the bare tier, 10_000). */
function laneExpectation(tierDef: WeaponTierDef, geo: BossHitGeometry, beamBps: number): number {
  let e = 0;
  for (const em of tierDef.emitters) {
    for (let i = 0; i < em.count; i++) {
      const ang = (ANGLE_UP + fanOffset(em.spreadAng, em.count, i)) & ANGLE_MASK;
      const reach = laneCenterReachFx(em.rangeFx, em.speedFx, 0, em.hitboxRadiusFx);
      if (laneHitsTarget(geo.cx + (em.offsetXFx ?? 0), geo.cy - em.muzzleOffsetFx, ang, em.hitboxRadiusFx, reach, geo)) e += scaleBps(em.damageSub, beamBps) * BPS_ONE;
    }
  }
  return e;
}

/* ------------------------------------------------------------------ */
/* Boss condition                                                      */
/* ------------------------------------------------------------------ */

/** Condition (0 / 10_000, or the stamped Focus streak) of the card at (`family`, `rank`) for this boss hit. */
function cardConditionBps(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, e: EnemySlot, family: number, rank: number): number {
  if (family === FAMILY_FOCUS) {
    if (rank === 1) return shot.firedFocused ? BPS_ONE : 0;
    if (rank === 2) return isLockedBy(ctx.tables, p, e) ? BPS_ONE : 0;
    return shot.firedFocused ? clampInt(shot.conditionBps, 0, BPS_ONE) : 0;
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
    regs[REG_CHARGE_TICKS] = rankRail >= 3 && p.focused ? minInt(regs[REG_CHARGE_TICKS]! + 1, chargeTicks(ctx.tables)) : 0;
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
    // Stage-only shaping; on boss parts these effects live in the floor / peak declaration (`bossConditionBps`).
    if (e.bossPartId !== null) return dmgSub;
    const tables = ctx.tables;
    const mask = shot.upgradeMask;
    let dmg = dmgSub;
    const rankRefr = ownedRank(mask, FAMILY_FLIGHT);
    // ARC cost: the main beam (lanes, rail, slug) hits for less.
    if (shot.genDepth === 0) dmg = scaleBps(dmg, mainBeamBps(tables, mask));
    // Strafe Prism cost: a lane fired still and unfocused.
    if (rankRefr >= 1 && shot.genDepth === 0 && !shot.firedFocused && shot.conditionBps === 0) {
      dmg = scaleBps(dmg, beamParams(tables, FAMILY_FLIGHT, 1).farDamageBps ?? 8_000);
    }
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
    // Unfocused (and every mask without Collimator) fires the tier's straight lanes at bare damage: Strafe Prism
    // leans only while strafing, rays and arcs never hit bosses. Focused Collimator lands one rail (−30% while
    // Rail Cannon charges) plus the slug averaged over its charge period.
    if (mask === 0) return laneExpectation(tierDef, geo, BPS_ONE);
    const rankRail = ownedRank(mask, FAMILY_FOCUS);
    if (!focused || rankRail === 0) return laneExpectation(tierDef, geo, BPS_ONE);
    const core = tierDef.emitters[0]!;
    const radius = railRadiusFx(tierDef);
    const full = fullRailSub(tables, tierTotalSub(tierDef));
    let e = 0;
    if (laneHitsTarget(geo.cx, geo.cy - core.muzzleOffsetFx, ANGLE_UP, radius, laneCenterReachFx(core.rangeFx, core.speedFx, 0, radius), geo)) {
      e += railSub(tables, full, rankRail) * BPS_ONE;
    }
    if (rankRail >= 3 && laneHitsTarget(geo.cx, geo.cy, ANGLE_UP, SLUG_RADIUS_FX, 0, geo)) {
      e += divTrunc(slugSub(tables, full) * BPS_ONE, slugPeriodVolleys(tables, tierDef));
    }
    return e;
  },
};
