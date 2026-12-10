/**
 * Fire Sharker Refit v2 — `wpn_beam` (PL-7 Prism Lancer) Overhaul behaviors (docs/plans/refit-v2.md §6).
 *
 *   RAIL  (FOCUS)  I Collimator: while focused every lane fuses into one double-width rail (same total damage) →
 *                  II Harmonic Lock: the target held under the focused rail for 60 t is JAMmed at 50% while held →
 *                  III Rail Cannon: 90 t of unbroken focused fire discharges a slug that pierces every boss part in
 *                  line and hits the core through live hardpoints (`coreArmorBypass`, D-072); the charge resets.
 *   REFR  (FLIGHT) I Strafe Prism: unfocused lanes lean up to ±14° with `steerBps` →
 *                  II Prism Split: a lane's first hit splits into two ±18° non-boss rays (≤ 16 live) →
 *                  III Mirror Walls: lanes and rays bounce once off the side walls; co-op, a lane entering the
 *                  partner's plane refracts into a 3-ray non-boss fan from the partner.
 *   ARC   (ROLE)   I Tesla Link: a damaging arc (air, cuts ordnance) to the partner within 140 px and to Tesla nodes;
 *                  the core drops a node on a non-boss kill while no partner is linked (180 t, ≤ 3) →
 *                  II Live Nodes: arc kills drop nodes and arcs also hit ground →
 *                  III Tesla Web: nodes last 300 t (≤ 4), drop on every core kill and link to each other and to both pilots.
 *
 * Arcs never touch boss parts and rays are non-boss, so only the focused rail and the slug reshape boss damage.
 *
 * regs: 0 = Harmonic held target uid + 1 (0 = none), 1 = held ticks, 2 = Rail Cannon charge ticks,
 *       3 = tick of the last focused rail volley + 1 (0 = none), 4..7 = Tesla nodes (`packNode`, 0 = empty).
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
import type { EnemySlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import {
  FAMILY_FLIGHT,
  FAMILY_FOCUS,
  FAMILY_ROLE,
  FUSE_PAYLOAD,
  MAX_FUSE_GEN_DEPTH,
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
const REG_HELD_UID = 0;
const REG_HELD_TICKS = 1;
const REG_CHARGE_TICKS = 2;
const REG_LAST_RAIL_TICK = 3;
const REG_NODE0 = 4;
const MAX_NODES = 4;

/** Collimator: the fused rail is twice the core lane's width. */
const RAIL_WIDTH_MULT = 2;
/** A focused streak survives a gap of up to two volley intervals (chill / Echo hand-offs). */
const RAIL_STREAK_GAP_VOLLEYS = 2;
/** Harmonic Lock held-tick counter ceiling (keeps the register bounded). */
const HELD_TICKS_CAP = 600;
/** Rail Cannon slug: 4 px lance carrying 15% of its charge period's rail damage; crosses up to 16 boss parts. */
const SLUG_RADIUS_FX = 1_024;
const SLUG_SHARE_BPS = 1_500;
const SLUG_BOSS_PART_PIERCE = 16;
const SLUG_PIERCE = 99;
/** Prism rays (Prism Split, partner fan): 2 px, half the lane's damage, 16 t of flight. */
const RAY_RADIUS_FX = 512;
const RAY_DAMAGE_BPS = 5_000;
const RAY_MAX_AGE_TICKS = 16;
/** Mirror Walls partner refraction: a lane entering 12 px of the partner's plane fans out (≤ 1 fan per tick). */
const PARTNER_REFRACT_RADIUS_FX = 3_072;
const PROC_PARTNER_FAN = 3;
/** Tesla arcs: each pulse deals half a pulse window's tier damage to everything it crosses. */
const ARC_LINK_DAMAGE_BPS = 5_000;
/** Nodes within 16 px merge (refresh) instead of stacking. */
const NODE_MERGE_RADIUS_FX = 4_096;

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

/** Rail Cannon charge period in volleys at the tier cadence (90 t → 30 volleys at cd 3). */
function slugPeriodVolleys(tables: V07WeaponTables, tierDef: WeaponTierDef): number {
  const cd = maxInt(1, tierDef.cooldownTicks);
  return maxInt(1, divTrunc((beamParams(tables, FAMILY_FOCUS, 3).focusHoldTicks ?? 90) + cd - 1, cd));
}

function slugDamageSub(tables: V07WeaponTables, tierDef: WeaponTierDef, railDmgSub: number): number {
  return scaleBps(railDmgSub * slugPeriodVolleys(tables, tierDef), SLUG_SHARE_BPS);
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
  const range = beamParams(ctx.tables, FAMILY_ROLE, rank).partnerRangeFx ?? 35_840;
  return fxWithinRadius(p.x, p.y, partner.x, partner.y, range) ? partner : null;
}

/** Non-boss prism ray (Prism Split / partner fan): split lineage for the shared 16-ray cap. */
function spawnPrismRay(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, from: V07ShotSlotView, x: number, y: number, ang: number, dmgSub: number): boolean {
  const speed = maxInt(absInt(from.vx), absInt(from.vy));
  const ray = spawnShotAt(ctx, p, x, y, ang, speed, RAY_RADIUS_FX, dmgSub, 0, RAY_MAX_AGE_TICKS, speed * RAY_MAX_AGE_TICKS);
  if (ray === null) return false;
  ray.genDepth = MAX_FUSE_GEN_DEPTH;
  ray.isShrapnel = true;
  ray.fusePayloadKind = FUSE_PAYLOAD.SPLIT;
  ray.upgradeMask = from.upgradeMask;
  ray.shotClass = 3;
  ray.ricochetRemaining = ownedRank(from.upgradeMask, FAMILY_FLIGHT) >= 3 ? 1 : 0;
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
  cap: number,
): number {
  const room = cap - ctx.countPilotChildShots(p, FUSE_PAYLOAD.SPLIT);
  const dmg = scaleBps(from.damageSub, RAY_DAMAGE_BPS);
  let spawned = 0;
  for (let i = 0; i < count && spawned < room; i++) {
    if (!spawnPrismRay(ctx, p, from, x, y, (from.angleAng + fanOffset(spreadAng, count, i)) & ANGLE_MASK, dmg)) break;
    spawned += 1;
  }
  return spawned;
}

/* ------------------------------------------------------------------ */
/* RAIL (FOCUS)                                                        */
/* ------------------------------------------------------------------ */

/** Collimator: one double-width rail from the plane centre carrying the whole tier volley. */
function fireCollimatorRail(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, tierDef: WeaponTierDef, params: V07FireParams, volley: OverhaulVolleyState): number {
  const core = tierDef.emitters[0]!;
  const speed = scaleBps(core.speedFx, volley.speedBps);
  const dmg = scaleBps(volley.tierTotalDmgSub, params.dmgBps);
  const maxAge = maxInt(1, divTrunc(core.rangeFx, maxInt(1, speed)));
  const rail = spawnShotAt(ctx, p, p.x, p.y - core.muzzleOffsetFx, ANGLE_UP, speed, railRadiusFx(tierDef), dmg, core.pierce + params.extraPierce + volley.extraPierce, maxAge, core.rangeFx);
  if (rail === null) return dmg;
  rail.hardRangeCapFx = params.hardRangeCapFx;
  rail.ordnanceBreaker = params.ordnanceBreaker || volley.ordnanceBreaker;
  rail.ricochetRemaining = volley.wallBounces;
  rail.shotClass = 1;
  return dmg;
}

/** Rail Cannon charge: counts the ticks of unbroken focused fire and discharges a slug every `focusHoldTicks`. */
function chargeRailCannon(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, tierDef: WeaponTierDef, volley: OverhaulVolleyState, railDmgSub: number): void {
  const regs = p.overhaulRegs;
  const tick = ctx.world.tick;
  const gap = tick - (regs[REG_LAST_RAIL_TICK]! - 1);
  const unbroken = regs[REG_LAST_RAIL_TICK]! > 0 && gap <= maxInt(1, tierDef.cooldownTicks) * RAIL_STREAK_GAP_VOLLEYS;
  regs[REG_CHARGE_TICKS] = unbroken ? regs[REG_CHARGE_TICKS]! + gap : 0;
  regs[REG_LAST_RAIL_TICK] = tick + 1;
  if (volley.rank0 < 3 || regs[REG_CHARGE_TICKS]! < (beamParams(ctx.tables, FAMILY_FOCUS, 3).focusHoldTicks ?? 90)) return;
  regs[REG_CHARGE_TICKS] = 0;
  const prm = beamParams(ctx.tables, FAMILY_FOCUS, 3);
  const slug = spawnShotAt(
    ctx,
    p,
    p.x,
    p.y,
    ANGLE_UP,
    prm.projectileSpeedFx ?? 7_168,
    SLUG_RADIUS_FX,
    slugDamageSub(ctx.tables, tierDef, railDmgSub),
    prm.pierceBonus ?? SLUG_PIERCE,
    divTrunc(PLAYFIELD_H_FX, prm.projectileSpeedFx ?? 7_168) + 1,
    PLAYFIELD_H_FX,
  );
  if (slug === null) return;
  slug.shotClass = 1;
  slug.bossPartPierce = SLUG_BOSS_PART_PIERCE;
  slug.coreArmorBypass = prm.bypassHardpointShield === true;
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
 * Harmonic Lock: tracks the target under the focused rail and JAMs it at half rate once held for `focusHoldTicks`.
 * The rail column starts where the rail leaves: the Phantom Echo while it lives (`fireWeapon` fires from it, and
 * `echoTicks` only changes in Step 1), else the plane. Always the Harmonic Lock card's own params (Rail Cannon's
 * `focusHoldTicks` is its charge time, not the hold).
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
    regs[REG_HELD_UID] = 0;
    regs[REG_HELD_TICKS] = 0;
    return;
  }
  if (regs[REG_HELD_UID] === target.uid + 1) {
    regs[REG_HELD_TICKS] = minInt(regs[REG_HELD_TICKS]! + 1, HELD_TICKS_CAP);
  } else {
    regs[REG_HELD_UID] = target.uid + 1;
    regs[REG_HELD_TICKS] = 1;
  }
  const prm = beamParams(ctx.tables, FAMILY_FOCUS, 2);
  if (regs[REG_HELD_TICKS]! >= (prm.focusHoldTicks ?? 60)) ctx.jamEnemy(p, target, prm.jamTicks ?? 12, prm.jamScaleBps ?? 5_000);
}

/* ------------------------------------------------------------------ */
/* REFR (FLIGHT)                                                       */
/* ------------------------------------------------------------------ */

/** Strafe Prism: every unfocused primary lane leans with the strafe (`steerBps` × `steerMaxAng`). */
function tagPrimary(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: { readonly speedFx: number },
  volley: OverhaulVolleyState,
): void {
  if (volley.rank1 < 1 || p.steerBps === 0) return;
  const lean = scaleBps(beamParams(ctx.tables, FAMILY_FLIGHT, 1).steerMaxAng ?? 40, p.steerBps);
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
    if (spawnPrismFan(ctx, p, shot, partner.x, partner.y, prm.partnerFanCount ?? 3, prm.childSpreadAng ?? 102, beamParams(ctx.tables, FAMILY_FLIGHT, 2).subShotCap ?? 16) > 0) {
      ctx.emitProc(p, 'prism_refract', partner.x, partner.y);
    }
    return;
  }
}

/* ------------------------------------------------------------------ */
/* ARC (ROLE)                                                          */
/* ------------------------------------------------------------------ */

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

/** AABB pre-check before the exact swept segment-circle test. */
function segmentNear(x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, r: number): boolean {
  if (cx + r < minInt(x0, x1) || cx - r > maxInt(x0, x1) || cy + r < minInt(y0, y1) || cy - r > maxInt(y0, y1)) return false;
  return fxSegmentHitsCircle(x0, y0, x1, y1, cx, cy, r);
}

/**
 * One Tesla arc: cuts ordnance it crosses every tick and, on pulse ticks (`dmgSub > 0`), damages every non-boss air
 * (and ground, rank II+) unit it crosses once. Live Nodes: a kill on the arc drops a node at the wreck.
 */
function teslaArc(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, x0: number, y0: number, x1: number, y1: number, halfW: number, dmgSub: number, rank: number): void {
  const world = ctx.world;
  if (dmgSub > 0) {
    const layers = SEGMENT_FLAG.AIR | (rank >= 2 ? SEGMENT_FLAG.GROUND : 0);
    for (const e of world.pools.enemies) {
      if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || e.bossPartId !== null || !e.shutterOpen) continue;
      if ((layers & (e.layer === 'air' ? SEGMENT_FLAG.AIR : SEGMENT_FLAG.GROUND)) === 0) continue;
      if (!segmentNear(x0, y0, x1, y1, e.x, e.y, halfW + e.radiusFx)) continue;
      if (ctx.damageEnemy(p, e, dmgSub, 'arc') > 0 && e.hpSub <= 0 && rank >= 2) {
        const prm = beamParams(ctx.tables, FAMILY_ROLE, rank);
        dropNode(p, e.x, e.y, prm.anchorTicks ?? 180, prm.anchorCap ?? 3);
      }
    }
  }
  for (const b of world.pools.enemyBullets) {
    if (!b.active || b.ordnanceKind === 'none') continue;
    if (segmentNear(x0, y0, x1, y1, b.x, b.y, halfW + b.radiusFx)) ctx.cutOrdnance(p, b);
  }
}

/** Tesla Link / Live Nodes / Tesla Web: ages the nodes, then runs every live arc of `p` for this tick. */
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
    world.tick % pulseTicks === 0 ? scaleBps(divTrunc(tierTotalSub(tierDef) * pulseTicks, maxInt(1, tierDef.cooldownTicks)), ARC_LINK_DAMAGE_BPS) : 0;
  const halfW = prm.linkWidthFx ?? 1_024;
  const nodeRange = prm.arcRangeFx ?? 51_200;
  const partner = linkedPartner(ctx, p, rank);
  if (partner !== null) teslaArc(ctx, p, p.x, p.y, partner.x, partner.y, halfW, pulseDmg, rank);
  const web = rank >= 3 ? livePartner(world, p.pilot) : null;
  for (let i = 0; i < MAX_NODES; i++) {
    const node = regs[REG_NODE0 + i]!;
    if (node === 0) continue;
    const nx = nodeXFx(node);
    const ny = nodeYFx(node);
    if (fxWithinRadius(p.x, p.y, nx, ny, nodeRange)) teslaArc(ctx, p, p.x, p.y, nx, ny, halfW, pulseDmg, rank);
    if (rank < 3) continue;
    if (web !== null && fxWithinRadius(web.x, web.y, nx, ny, nodeRange)) teslaArc(ctx, p, web.x, web.y, nx, ny, halfW, pulseDmg, rank);
    for (let j = i + 1; j < MAX_NODES; j++) {
      const other = regs[REG_NODE0 + j]!;
      if (other === 0 || !fxWithinRadius(nx, ny, nodeXFx(other), nodeYFx(other), nodeRange)) continue;
      teslaArc(ctx, p, nx, ny, nodeXFx(other), nodeYFx(other), halfW, pulseDmg, rank);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Boss expectation                                                    */
/* ------------------------------------------------------------------ */

/** Bare tier: every vertical lane landing on the static part (`mask = 0`, either FOCUS state). */
function bareExpectation(tierDef: WeaponTierDef, geo: BossHitGeometry): number {
  let e = 0;
  for (const em of tierDef.emitters) {
    for (let i = 0; i < em.count; i++) {
      const ang = (ANGLE_UP + fanOffset(em.spreadAng, em.count, i)) & ANGLE_MASK;
      const reach = laneCenterReachFx(em.rangeFx, em.speedFx, 0, em.hitboxRadiusFx);
      if (laneHitsTarget(geo.cx + (em.offsetXFx ?? 0), geo.cy - em.muzzleOffsetFx, ang, em.hitboxRadiusFx, reach, geo)) e += em.damageSub * BPS_ONE;
    }
  }
  return e;
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export const BEAM_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    resolveVolleyRanks(volley, p.upgradeMask);
    if (volley.rank1 >= 3) volley.wallBounces = beamParams(tables, FAMILY_FLIGHT, 3).wallBounces ?? 1;
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    BEAM_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    if (p.focused && volley.rank0 >= 1) {
      const railDmg = fireCollimatorRail(ctx, p, tierDef, params, volley);
      chargeRailCannon(ctx, p, tierDef, volley, railDmg);
      return;
    }
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);
  },

  onShotHit(ctx, p, shot, _enemy, _dealtDmgSub) {
    // Prism Split: a primary lane's first impact splits into two non-boss rays (shared 16-ray cap).
    if (shot.genDepth !== 0 || shot.hitUids.length !== 1) return;
    const rank = ownedRank(shot.upgradeMask, FAMILY_FLIGHT);
    if (rank < 2) return;
    const prm = beamParams(ctx.tables, FAMILY_FLIGHT, 2);
    spawnPrismFan(ctx, p, shot, shot.x, shot.y, prm.childCount ?? 2, prm.childSpreadAng ?? 102, prm.subShotCap ?? 16);
  },

  onShotKill(ctx, p, shot, killed) {
    // Tesla Link: the core lane drops a node on a non-boss kill while no partner is linked (Tesla Web: always).
    const rank = ownedRank(shot.upgradeMask, FAMILY_ROLE);
    if (rank < 1 || shot.genDepth !== 0 || shot.shotClass !== 1) return;
    if (rank < 3 && linkedPartner(ctx, p, rank) !== null) return;
    const prm = beamParams(ctx.tables, FAMILY_ROLE, rank);
    dropNode(p, killed.x, killed.y, prm.anchorTicks ?? 180, prm.anchorCap ?? 3);
    ctx.emitProc(p, 'tesla_node', killed.x, killed.y);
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
    if (!p.focused) regs[REG_CHARGE_TICKS] = 0;
    if (rankRail >= 2 && p.focused) stepHarmonicLock(ctx, p);
    else {
      regs[REG_HELD_UID] = 0;
      regs[REG_HELD_TICKS] = 0;
    }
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

  hitDamageSub(_ctx, _p, _shot, _e, dmgSub) {
    return dmgSub;
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo, focused) {
    // Unfocused (and every mask without Collimator) fires the bare tier's straight lanes: Strafe Prism leans only
    // while strafing, rays and arcs never hit bosses. Focused Collimator lands the whole volley on one rail, plus the
    // Rail Cannon slug averaged over its charge period.
    const rankRail = ownedRank(mask, FAMILY_FOCUS);
    if (!focused || rankRail === 0) return bareExpectation(tierDef, geo);
    const core = tierDef.emitters[0]!;
    const radius = railRadiusFx(tierDef);
    const total = tierTotalSub(tierDef);
    let e = 0;
    if (laneHitsTarget(geo.cx, geo.cy - core.muzzleOffsetFx, ANGLE_UP, radius, laneCenterReachFx(core.rangeFx, core.speedFx, 0, radius), geo)) e += total * BPS_ONE;
    if (rankRail >= 3 && laneHitsTarget(geo.cx, geo.cy, ANGLE_UP, SLUG_RADIUS_FX, 0, geo)) {
      e += divTrunc(slugDamageSub(tables, tierDef, total) * BPS_ONE, slugPeriodVolleys(tables, tierDef));
    }
    return e;
  },
};
