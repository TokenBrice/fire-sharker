/**
 * Fire Sharker Refit v2 — `wpn_flamer` (MK-I Fire Shark) Overhaul behaviors (docs/plans/refit-v2.md §6).
 *
 *   DRAGON (Focus) I Dragon Core: while focused the flank tendrils stop sweeping and fuse forward into the core
 *         lanes (+1 pierce) → II Dragon Lance: fused lanes fired focused get 25% armor pen and +20% within 120 px
 *         → III Dragon Breath: from 90 ticks of unbroken Focus, a 72-tick furnace wall (surged tendrils + a burning
 *         wall at the flame front that cuts ordnance), repeating every 180 ticks while Focus is held.
 *   HYDRA (Flight) I Hydra Steering: unfocused flanks lean against the strafe (`steerBps`) → II Wide Wings: sweep arc
 *         +10° at full speed; the flank roots leave a 60-tick burning trail that ignites air → III Fire-Ring Whirls:
 *         6 orbiting fireballs that cut ordnance and stream behind the plane as a wake while it moves.
 *   NOVA (Role) I White-Hot: 360 ticks after a bomb the flames run wider, +1 pierce and cut ordnance → II Recycler:
 *         primary kills during White-Hot refill bomb fragments (one bomb back per window at most) → III Solar Flare:
 *         each bomb plants a 240-tick solar anchor that pulses fire, pulls pickups and ignites the partner's shots.
 *
 * regs: 0 = plane x last tick (Fx), 1 = plane y last tick (Fx; 0/0 = unset), 2 = eased plane velocity (packed
 *       `vx + 4096 + (vy + 4096) × 8192`, Fx/tick), 3 = White-Hot expiry tick (0 = never), 4 = Recycler fragments paid
 *       this White-Hot window, 5..7 = Wide Wings trail ring (packed px points, 0 = empty; slot `(tick / 20) % 3`).
 */
import { getWeaponTier, type ProjectileEmitterDef, type WeaponTierDef } from '@content/types';
import type { OverhaulParams, WeaponUpgradeId } from '@content/weaponUpgrades';
import { BPS_ONE, GAUGE_FULL } from '@sim/constants';
import { absInt, clampInt, divTrunc, fxCos, fxMul, fxSin, intSqrt, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import type { EnemySlot } from '@sim/state/pools';
import { addBombFragments } from '../capacitor';
import {
  FAMILY_FLIGHT,
  FAMILY_FOCUS,
  FAMILY_ROLE,
  SEGMENT_FLAG,
  SHOT_BEHAVIOR,
  ANCHOR_STATE,
  VOLLEY_FLAG,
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
  ANCHOR_PULSE_DAMAGE_BPS,
  ORBIT_HIT_DAMAGE_BPS,
  countPilotOrbiters,
  emitTierVolley,
  laneCenterReachFx,
  laneHitsTarget,
  plantOrRefreshAnchor,
  spawnOrbiter,
  sweepLaneHitBps,
  syncOrStepPilotOrbiters,
} from './shared';

const ANGLE_UP = 768;
const ANGLE_MASK = 1023;
/** Zero-allocation card id table (`familyIndex * 3 + rank - 1`). */
const CARD_IDS: readonly WeaponUpgradeId[] = [
  'wu_flamer_dragon_1',
  'wu_flamer_dragon_2',
  'wu_flamer_dragon_3',
  'wu_flamer_hydra_1',
  'wu_flamer_hydra_2',
  'wu_flamer_hydra_3',
  'wu_flamer_nova_1',
  'wu_flamer_nova_2',
  'wu_flamer_nova_3',
];

/** Local volley flags (above the shared `VOLLEY_FLAG` bits; read only by `tagPrimary`). */
const FLAG_FUSED = 16;
const FLAG_BREATH = 32;
const FLAG_WHITE_HOT = 64;
const FLAG_STEER = 128;

/** Dragon Lance close band and Dragon Breath defaults. */
const DRAGON_NEAR_RANGE_FX = 30_720;
const DRAGON_NEAR_DAMAGE_BPS = 12_000;
const DRAGON_LANCE_ARMOR_PEN_BPS = 2_500;
const BREATH_HOLD_TICKS = 90;
const BREATH_WALL_TICKS = 72;
const BREATH_PERIOD_TICKS = 180;
/** Surged tendrils are 4 px wider during the furnace wall. */
const BREATH_SURGE_WIDTH_FX = 1_024;
/** Furnace wall: 48 px ahead of the plane, ±56 px wide, 8 px half-thickness; burns every 6 ticks for 25% of a volley. */
const BREATH_WALL_AHEAD_FX = 12_288;
const BREATH_WALL_HALF_SPAN_FX = 14_336;
const BREATH_WALL_HALF_WIDTH_FX = 2_048;
const BREATH_WALL_BURN_EVERY = 6;
const BREATH_WALL_DAMAGE_BPS = 2_500;
/** Hydra defaults: steer lean (20°), Wide Wings arc (+10°), trail sampling (3 points every 20 ticks = 60 ticks). */
const HYDRA_STEER_MAX_ANG = 57;
const HYDRA_ARC_BONUS_ANG = 28;
const TRAIL_SAMPLE_TICKS = 20;
const TRAIL_SLOTS = 3;
const TRAIL_REG0 = 5;
/** Trail burn half-width covers both flank roots (±8 px). */
const TRAIL_HALF_WIDTH_PX = 12;
const TRAIL_BURN_EVERY = 4;
const TRAIL_BURN_DPS_SUB = 2_400;
const TRAIL_BURN_TICKS = 60;
/** Packed px points: `1 + (x + 64) + (y + 64) × 512`, both clamped into `[0, 511]`. */
const TRAIL_PACK_OFFSET_PX = 64;
const TRAIL_PACK_SPAN = 512;
/** Eased-velocity packing (Fx/tick, clamped to ±4_095) and the ease rate (1/4 per tick). */
const VEL_PACK_OFFSET = 4_096;
const VEL_PACK_SPAN = 8_192;
const VEL_MAX_FX = 4_095;
/** A per-tick jump above 16 px is a teleport (respawn / sector start), not movement. */
const TELEPORT_FX = 4_096;
/** Fire-Ring Whirls: one fireball every 10 ticks up to the cap; 10 s life; wake 32 px behind at full speed. */
const FIRE_RING_ORBITER_KIND = 2;
const FIRE_RING_SPAWN_EVERY = 10;
const FIRE_RING_LIFETIME_TICKS = 600;
const FIRE_RING_WAKE_FX = 8_192;
const FIRE_RING_SLOTS = 6;
const FIRE_RING_SLOT_TOLERANCE_ANG = 64;
/** Below 15% speed the ring stays centred. */
const FIRE_RING_WAKE_MIN_BPS = 1_500;
/** White-Hot: 6 s; flank tendrils 2 px wider. */
const WHITE_HOT_TICKS = 360;
const WHITE_HOT_WIDTH_FX = 512;
/** Recycler: 2.5% of a bomb per primary kill before the card's `fragmentBps` (2×). */
const RECYCLER_KILL_FRAGMENTS = 15_000;
/** Solar Flare: ignited partner shots set 30 HP/s burns for 90 ticks; pickups drift 1.5 px/tick toward the anchor. */
const SOLAR_BURN_DPS_SUB = 3_000;
const SOLAR_BURN_TICKS = 90;
const SOLAR_PULL_FX = 384;

const REG_PREV_X = 0;
const REG_PREV_Y = 1;
const REG_VEL = 2;
const REG_WHITE_HOT_UNTIL = 3;
const REG_RECYCLED = 4;

function prm(tables: V07WeaponTables, family: number, rank: number): OverhaulParams {
  return tables.weaponUpgrades[CARD_IDS[family * 3 + rank - 1]!].params;
}

/** Per-volley scratch handed from `fire` to `tagPrimary` (module-level: zero allocation). */
const TAG: { leanAng: number; tier: WeaponTierDef | null } = { leanAng: 0, tier: null };

/* ------------------------------------------------------------------ */
/* Register helpers                                                    */
/* ------------------------------------------------------------------ */

function unpackVelX(packed: number): number {
  return packed === 0 ? 0 : (packed % VEL_PACK_SPAN) - VEL_PACK_OFFSET;
}

function unpackVelY(packed: number): number {
  return packed === 0 ? 0 : divTrunc(packed, VEL_PACK_SPAN) - VEL_PACK_OFFSET;
}

function packVel(vx: number, vy: number): number {
  return clampInt(vx, -VEL_MAX_FX, VEL_MAX_FX) + VEL_PACK_OFFSET + (clampInt(vy, -VEL_MAX_FX, VEL_MAX_FX) + VEL_PACK_OFFSET) * VEL_PACK_SPAN;
}

/** Trail point (px) packing; `0` = empty slot. */
function packPointPx(xFx: number, yFx: number): number {
  const x = clampInt((xFx >> 8) + TRAIL_PACK_OFFSET_PX, 0, TRAIL_PACK_SPAN - 1);
  const y = clampInt((yFx >> 8) + TRAIL_PACK_OFFSET_PX, 0, TRAIL_PACK_SPAN - 1);
  return 1 + x + y * TRAIL_PACK_SPAN;
}

function unpackPointXPx(packed: number): number {
  return ((packed - 1) % TRAIL_PACK_SPAN) - TRAIL_PACK_OFFSET_PX;
}

function unpackPointYPx(packed: number): number {
  return divTrunc(packed - 1, TRAIL_PACK_SPAN) - TRAIL_PACK_OFFSET_PX;
}

/** Plane speed (bps of the plane's unfocused move speed) from the eased velocity register. */
function planeSpeedBps(tables: V07WeaponTables, p: V07PilotWeaponView): number {
  const vx = unpackVelX(p.overhaulRegs[REG_VEL]!);
  const vy = unpackVelY(p.overhaulRegs[REG_VEL]!);
  const speed = intSqrt(vx * vx + vy * vy);
  return minInt(BPS_ONE, divTrunc(speed * BPS_ONE, maxInt(1, tables.weaponPlanes[p.weaponId].moveSpeedFx)));
}

/**
 * Dragon Breath phase of a focused pilot: `-1` = no wall, else the tick inside the current furnace wall (0 = the wall
 * just rose). Pure in the pilot's unbroken Focus counter.
 */
function dragonBreathPhase(tables: V07WeaponTables, p: V07PilotWeaponView): number {
  const card = prm(tables, FAMILY_FOCUS, 3);
  const hold = card.focusHoldTicks ?? BREATH_HOLD_TICKS;
  if (!p.focused || p.focusHeldTicks < hold) return -1;
  const phase = (p.focusHeldTicks - hold) % maxInt(1, card.periodTicks ?? BREATH_PERIOD_TICKS);
  return phase < (card.durationTicks ?? BREATH_WALL_TICKS) ? phase : -1;
}

function whiteHotActive(p: V07PilotWeaponView, tick: number): boolean {
  return p.overhaulRegs[REG_WHITE_HOT_UNTIL]! > tick;
}

/** Integer px segment (A→B) vs circle (C, r) test; every product stays far below 2^53 for on-screen px. */
function segmentNearPx(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, r: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const fx = cx - ax;
  const fy = cy - ay;
  const r2 = r * r;
  const l2 = dx * dx + dy * dy;
  const t = fx * dx + fy * dy;
  if (l2 === 0 || t <= 0) return fx * fx + fy * fy <= r2;
  if (t >= l2) return (cx - bx) * (cx - bx) + (cy - by) * (cy - by) <= r2;
  const cross = fx * dy - fy * dx;
  return cross * cross <= r2 * l2;
}

/* ------------------------------------------------------------------ */
/* Volley                                                              */
/* ------------------------------------------------------------------ */

/** Core lane offset a flank fuses into (the nearest centre lane). */
function fusedOffsetFx(tierDef: WeaponTierDef, em: ProjectileEmitterDef): number {
  const own = em.offsetXFx ?? 0;
  if ((em.sweepSide ?? 0) === 0) return own;
  let best = own;
  let bestDist = -1;
  for (const core of tierDef.emitters) {
    if ((core.sweepSide ?? 0) !== 0) continue;
    const off = core.offsetXFx ?? 0;
    const dist = absInt(off - own);
    if (bestDist < 0 || dist < bestDist) {
      best = off;
      bestDist = dist;
    }
  }
  return best;
}

function tierTotalDmgSub(tierDef: WeaponTierDef): number {
  let total = 0;
  for (const em of tierDef.emitters) total += em.damageSub * em.count;
  return total;
}

function tagPrimary(
  _ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: ProjectileEmitterDef,
  volley: OverhaulVolleyState,
): void {
  const isFlank = (emitter.sweepSide ?? 0) !== 0;
  const flags = volley.flags;
  if ((flags & FLAG_FUSED) !== 0) {
    // Dragon Core: every tendril flies straight up from a core lane (+1 pierce); Lance adds armor pen.
    shot.pierceRemaining += 1;
    if (volley.rank0 >= 2) shot.armorPenBps = maxInt(shot.armorPenBps, DRAGON_LANCE_ARMOR_PEN_BPS);
    if (isFlank) {
      const x = p.x + fusedOffsetFx(TAG.tier!, emitter);
      shot.x = x;
      shot.prevX = x;
      shot.originX = x;
    }
    if ((flags & FLAG_BREATH) !== 0) {
      shot.radiusFx += BREATH_SURGE_WIDTH_FX;
      shot.ordnanceBreaker = true;
    }
  } else if ((flags & FLAG_STEER) !== 0 && isFlank && TAG.leanAng !== 0) {
    // Hydra Steering: the flank lane leans against the strafe.
    const ang = (shot.angleAng + TAG.leanAng) & ANGLE_MASK;
    shot.angleAng = ang;
    const speedFx = scaleBps(emitter.speedFx, volley.speedBps);
    shot.vx = fxMul(fxCos(ang), speedFx);
    shot.vy = fxMul(fxSin(ang), speedFx);
  }
  if ((flags & FLAG_WHITE_HOT) !== 0) {
    shot.pierceRemaining += 1;
    shot.ordnanceBreaker = true;
    if (isFlank) shot.radiusFx += WHITE_HOT_WIDTH_FX;
  }
}

function planFlamerVolley(tables: V07WeaponTables, p: V07PilotWeaponView, tierDef: WeaponTierDef, volley: OverhaulVolleyState): void {
  resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
  resolveVolleyRanks(volley, p.upgradeMask);
  if (volley.rank0 >= 1 && p.focused) {
    volley.flags |= VOLLEY_FLAG.LOCK_FORWARD | FLAG_FUSED;
    if (volley.rank0 >= 3 && dragonBreathPhase(tables, p) >= 0) volley.flags |= FLAG_BREATH;
  }
  if (volley.rank1 >= 1 && !p.focused) volley.flags |= FLAG_STEER;
  if (volley.rank1 >= 2) {
    volley.sweepArcBonusAng = scaleBps(prm(tables, FAMILY_FLIGHT, 2).sweepArcBonusAng ?? HYDRA_ARC_BONUS_ANG, planeSpeedBps(tables, p));
  }
}

/* ------------------------------------------------------------------ */
/* Per-tick card systems                                               */
/* ------------------------------------------------------------------ */

/** Eased plane velocity from the position deltas (teleports and the first tick read as no movement). */
function trackPlaneMotion(p: V07PilotWeaponView): void {
  const regs = p.overhaulRegs;
  const px = regs[REG_PREV_X]!;
  const py = regs[REG_PREV_Y]!;
  let dx = 0;
  let dy = 0;
  if (px !== 0 || py !== 0) {
    dx = p.x - px;
    dy = p.y - py;
    if (absInt(dx) > TELEPORT_FX || absInt(dy) > TELEPORT_FX) {
      dx = 0;
      dy = 0;
    }
  }
  const vx = unpackVelX(regs[REG_VEL]!);
  const vy = unpackVelY(regs[REG_VEL]!);
  // Ease a quarter of the way per tick; snap the last few Fx so a stopped plane reads exactly 0.
  const nx = absInt(dx - vx) < 4 ? dx : vx + divTrunc(dx - vx, 4);
  const ny = absInt(dy - vy) < 4 ? dy : vy + divTrunc(dy - vy, 4);
  regs[REG_VEL] = nx === 0 && ny === 0 ? 0 : packVel(nx, ny);
  regs[REG_PREV_X] = p.x;
  regs[REG_PREV_Y] = p.y;
}

/** Wide Wings: samples the trail ring and ignites non-boss air units touching it. */
function stepHydraTrail(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const regs = p.overhaulRegs;
  const tick = ctx.world.tick;
  if (tick % TRAIL_SAMPLE_TICKS === 0) regs[TRAIL_REG0 + (divTrunc(tick, TRAIL_SAMPLE_TICKS) % TRAIL_SLOTS)] = packPointPx(p.x, p.y);
  if (tick % TRAIL_BURN_EVERY !== 0) return;
  const card = prm(ctx.tables, FAMILY_FLIGHT, 2);
  const dps = card.burnDpsSub ?? TRAIL_BURN_DPS_SUB;
  const ticks = card.burnTicks ?? TRAIL_BURN_TICKS;
  const newest = divTrunc(tick, TRAIL_SAMPLE_TICKS) % TRAIL_SLOTS;
  for (const e of ctx.world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.bossPartId !== null || e.layer !== 'air' || !e.shutterOpen || e.leadInTicks > 0) continue;
    const ex = e.x >> 8;
    const ey = e.y >> 8;
    const r = TRAIL_HALF_WIDTH_PX + (e.radiusFx >> 8);
    // plane → newest → … → oldest sample.
    let ax = p.x >> 8;
    let ay = p.y >> 8;
    for (let k = 0; k < TRAIL_SLOTS; k++) {
      const packed = regs[TRAIL_REG0 + ((newest - k + TRAIL_SLOTS) % TRAIL_SLOTS)]!;
      if (packed === 0) break;
      const bx = unpackPointXPx(packed);
      const by = unpackPointYPx(packed);
      if (segmentNearPx(ax, ay, bx, by, ex, ey, r)) {
        ctx.applyBurn(e, p.pilot, dps, ticks);
        break;
      }
      ax = bx;
      ay = by;
    }
  }
}

/** Dragon Breath furnace wall: cuts ordnance every tick and burns air / ground along it every 6 ticks. */
function stepFurnaceWall(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, tierDef: WeaponTierDef): void {
  const y = p.y - BREATH_WALL_AHEAD_FX;
  const burn = ctx.world.tick % BREATH_WALL_BURN_EVERY === 0;
  const flags = SEGMENT_FLAG.ORDNANCE | (burn ? SEGMENT_FLAG.AIR | SEGMENT_FLAG.GROUND : 0);
  const dmg = burn ? scaleBps(tierTotalDmgSub(tierDef), BREATH_WALL_DAMAGE_BPS) : 0;
  ctx.damageSegment(p, p.x - BREATH_WALL_HALF_SPAN_FX, y, p.x + BREATH_WALL_HALF_SPAN_FX, y, BREATH_WALL_HALF_WIDTH_FX, dmg, flags);
}

/** The pilot's planted Solar Flare anchor (`null` = none). */
function findSolarAnchor(shots: readonly V07ShotSlotView[], pilot: 0 | 1): V07ShotSlotView | null {
  for (const s of shots) {
    if (s.active && s.pilot === pilot && s.shotBehavior === SHOT_BEHAVIOR.ANCHOR && s.anchorState === ANCHOR_STATE.PLANTED && s.weaponId === 'wpn_flamer') return s;
  }
  return null;
}

/** True when a partner shot's flight chord (origin → now) passed through the anchor disc. */
function shotPassedAnchor(s: V07ShotSlotView, anchor: V07ShotSlotView): boolean {
  return segmentNearPx(s.originX >> 8, s.originY >> 8, s.x >> 8, s.y >> 8, anchor.x >> 8, anchor.y >> 8, (anchor.anchorRadiusFx + s.radiusFx) >> 8);
}

/** Solar Flare: pulls free pickups toward the anchor and ignites what the partner's shots touch after crossing it. */
function stepSolarAnchor(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, anchor: V07ShotSlotView): void {
  const world = ctx.world;
  const pullR = prm(ctx.tables, FAMILY_ROLE, 3).pullRadiusFx ?? 24_576;
  for (const pk of world.pools.pickups) {
    if (!pk.active || pk.magnetizedBy !== -1) continue;
    const dx = anchor.x - pk.x;
    const dy = anchor.y - pk.y;
    const d2 = dx * dx + dy * dy;
    if (d2 === 0 || d2 > pullR * pullR) continue;
    const dist = intSqrt(d2);
    const step = minInt(dist, SOLAR_PULL_FX);
    pk.x += divTrunc(dx * step, dist);
    pk.y += divTrunc(dy * step, dist);
  }
  const partner = world.players[p.pilot === 0 ? 1 : 0];
  if (!partner.active) return;
  for (const raw of world.pools.playerShots) {
    const s = raw as V07ShotSlotView;
    if (!s.active || s.pilot !== partner.pilot || s.isInterceptor || s.shotBehavior !== SHOT_BEHAVIOR.STANDARD) continue;
    if (!shotPassedAnchor(s, anchor)) continue;
    const ax = s.prevX >> 8;
    const ay = s.prevY >> 8;
    const bx = s.x >> 8;
    const by = s.y >> 8;
    for (const e of world.pools.enemies) {
      if (!e.active || e.hpSub <= 0 || e.bossPartId !== null || !e.shutterOpen || e.leadInTicks > 0) continue;
      if (segmentNearPx(ax, ay, bx, by, e.x >> 8, e.y >> 8, (s.radiusFx + e.radiusFx) >> 8)) ctx.applyBurn(e, p.pilot, SOLAR_BURN_DPS_SUB, SOLAR_BURN_TICKS);
    }
  }
}

/**
 * Fireballs join one at a time while the ring spins, so a newcomer takes the first free sixth of the ring measured from
 * the oldest live fireball (every fireball turns at the same rate, so the slots stay evenly spaced).
 */
function slotIntoRing(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, orb: V07ShotSlotView): void {
  const shots = ctx.world.pools.playerShots as V07ShotSlotView[];
  let ref: V07ShotSlotView | null = null;
  for (const s of shots) {
    if (s === orb || !s.active || s.pilot !== p.pilot || s.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
    if (ref === null || s.spawnedTick < ref.spawnedTick) ref = s;
  }
  if (ref === null) return;
  for (let j = 1; j < FIRE_RING_SLOTS; j++) {
    const target = (ref.orbitAngleAng + divTrunc(1024 * j, FIRE_RING_SLOTS)) & ANGLE_MASK;
    let taken = false;
    for (const s of shots) {
      if (s === orb || !s.active || s.pilot !== p.pilot || s.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
      const d = (s.orbitAngleAng - target) & ANGLE_MASK;
      if (d < FIRE_RING_SLOT_TOLERANCE_ANG || d > 1024 - FIRE_RING_SLOT_TOLERANCE_ANG) {
        taken = true;
        break;
      }
    }
    if (!taken) {
      orb.orbitAngleAng = target;
      return;
    }
  }
}

function onFireRingHit(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, _shot: V07ShotSlotView, e: EnemySlot): void {
  const card = prm(ctx.tables, FAMILY_FLIGHT, 2);
  ctx.applyBurn(e, p.pilot, card.burnDpsSub ?? TRAIL_BURN_DPS_SUB, card.burnTicks ?? TRAIL_BURN_TICKS);
}

/* ------------------------------------------------------------------ */
/* Boss expectation                                                    */
/* ------------------------------------------------------------------ */

/**
 * Muzzle travel of a vertical lane on the tick it first touches the target: the first whole-tick step
 * (`k × speed`, k ≥ 1) reaching the circle-contact point (what Dragon Lance's ≤ 120 px check reads at impact).
 */
function laneHitTravelFx(x0: number, speedFx: number, radiusFx: number, geo: BossHitGeometry): number {
  const r = radiusFx + geo.tr;
  const lat = absInt(geo.tx - x0);
  const contact = geo.cy - geo.ty - intSqrt(maxInt(0, r * r - lat * lat));
  const speed = maxInt(1, speedFx);
  return maxInt(1, divTrunc(contact + speed - 1, speed)) * speed;
}

/** Bare tier: static core lanes + the triangle-wave flank sweeps (exactly the pre-Refit `mask = 0` model). */
function bareExpectation(tierDef: WeaponTierDef, geo: BossHitGeometry): number {
  let e = 0;
  for (const em of tierDef.emitters) {
    const side = em.sweepSide ?? 0;
    const x0 = geo.cx + (em.offsetXFx ?? 0);
    const reach = laneCenterReachFx(em.rangeFx, em.speedFx, 0, em.hitboxRadiusFx);
    if (side === 0) {
      if (laneHitsTarget(x0, geo.cy, ANGLE_UP, em.hitboxRadiusFx, reach, geo)) e += em.damageSub * em.count * BPS_ONE;
    } else {
      e += em.damageSub * sweepLaneHitBps(x0, geo.cy, side, em.sweepStartAng ?? 22, em.sweepEndAng ?? 171, em.hitboxRadiusFx, reach, geo);
    }
  }
  return e;
}

/** Dragon Core fused volley: every tendril straight up from its core lane (`widthFx` surge), Lance close band. */
function fusedExpectation(tables: V07WeaponTables, tierDef: WeaponTierDef, rankDragon: number, widthFx: number, geo: BossHitGeometry): number {
  const lance = prm(tables, FAMILY_FOCUS, 2);
  const nearFx = lance.nearRangeFx ?? DRAGON_NEAR_RANGE_FX;
  const nearBps = lance.nearDamageBps ?? DRAGON_NEAR_DAMAGE_BPS;
  let e = 0;
  for (const em of tierDef.emitters) {
    const x0 = geo.cx + fusedOffsetFx(tierDef, em);
    const radius = em.hitboxRadiusFx + widthFx;
    if (!laneHitsTarget(x0, geo.cy, ANGLE_UP, radius, laneCenterReachFx(em.rangeFx, em.speedFx, 0, radius), geo)) continue;
    let dmg = em.damageSub * em.count;
    if (rankDragon >= 2 && laneHitTravelFx(x0, em.speedFx, radius, geo) <= nearFx) dmg = scaleBps(dmg, nearBps);
    e += dmg * BPS_ONE;
  }
  return e;
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export const FLAMER_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley: planFlamerVolley,

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    planFlamerVolley(ctx.tables, p, tierDef, volley);
    if (volley.rank2 >= 1 && whiteHotActive(p, ctx.world.tick)) volley.flags |= FLAG_WHITE_HOT;
    TAG.leanAng = 0;
    if ((volley.flags & FLAG_STEER) !== 0) {
      // Lean against the strafe: steer right (+) leans the flanks left (−), and vice versa.
      TAG.leanAng = -divTrunc(p.steerBps * (prm(ctx.tables, FAMILY_FLIGHT, 1).steerMaxAng ?? HYDRA_STEER_MAX_ANG), BPS_ONE);
    }
    TAG.tier = tierDef;
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);
    TAG.tier = null;
  },

  onShotHit() {
    // Card hits resolve in `hitDamageSub` (Dragon Lance) and the per-tick systems.
  },

  onShotKill(ctx, p, shot) {
    // Recycler: primary kills during White-Hot refill bomb fragments, one bomb at most per window.
    if (ownedRank(shot.upgradeMask, FAMILY_ROLE) < 2 || !whiteHotActive(p, ctx.world.tick)) return;
    const regs = p.overhaulRegs;
    const paid = regs[REG_RECYCLED]!;
    const frag = minInt(scaleBps(RECYCLER_KILL_FRAGMENTS, prm(ctx.tables, FAMILY_ROLE, 2).fragmentBps ?? 20_000), GAUGE_FULL - paid);
    if (frag <= 0) return;
    regs[REG_RECYCLED] = paid + frag;
    addBombFragments(ctx.world, ctx.world.players[p.pilot], frag);
  },

  onFuseTrigger() {
    return true;
  },

  onAnchorPulse() {
    // Solar anchors pulse through the generic N2 non-boss ring; pull and ignite run in `stepPilot`.
  },

  stepOrbiters(ctx, p) {
    if (ownedRank(p.upgradeMask, FAMILY_FLIGHT) < 3) {
      syncOrStepPilotOrbiters(ctx, p, null);
      return;
    }
    const speedBps = planeSpeedBps(ctx.tables, p);
    if (speedBps < FIRE_RING_WAKE_MIN_BPS) {
      syncOrStepPilotOrbiters(ctx, p, onFireRingHit);
      return;
    }
    // Wake: the ring's centre trails behind the plane's motion and tightens with speed. The plane position is
    // swapped for the wake centre only for this step (the orbit primitive centres on the owner).
    const vx = unpackVelX(p.overhaulRegs[REG_VEL]!);
    const vy = unpackVelY(p.overhaulRegs[REG_VEL]!);
    const len = maxInt(1, intSqrt(vx * vx + vy * vy));
    const back = scaleBps(FIRE_RING_WAKE_FX, speedBps);
    const plane = ctx.world.players[p.pilot];
    const homeX = plane.x;
    const homeY = plane.y;
    const radius = scaleBps(prm(ctx.tables, FAMILY_FLIGHT, 3).orbitRadiusFx ?? 7_168, BPS_ONE - (speedBps >> 1));
    plane.x = homeX - divTrunc(vx * back, len);
    plane.y = homeY - divTrunc(vy * back, len);
    syncOrStepPilotOrbiters(ctx, p, onFireRingHit, radius);
    plane.x = homeX;
    plane.y = homeY;
  },

  stepPilot(ctx, p) {
    trackPlaneMotion(p);
    const mask = p.upgradeMask;
    if (mask === 0) return;
    const alive = ctx.world.players[p.pilot].status === 'Alive';
    const rankFlight = ownedRank(mask, FAMILY_FLIGHT);
    if (alive && rankFlight >= 2) stepHydraTrail(ctx, p);
    if (alive && rankFlight >= 3 && ctx.world.tick % FIRE_RING_SPAWN_EVERY === 0) {
      const ring = prm(ctx.tables, FAMILY_FLIGHT, 3);
      if (countPilotOrbiters(ctx, p.pilot) < (ring.orbitCap ?? 6)) {
        const tierDef = getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel);
        const dmg = scaleBps(tierTotalDmgSub(tierDef), ORBIT_HIT_DAMAGE_BPS);
        const orb = spawnOrbiter(ctx, p, ring.orbitRadiusFx ?? 7_168, ring.orbitAngVelAng ?? 10, dmg, FIRE_RING_LIFETIME_TICKS, ring.cutsOrdnance ?? true, FIRE_RING_ORBITER_KIND);
        if (orb !== null) slotIntoRing(ctx, p, orb);
      }
    }
    if (alive && ownedRank(mask, FAMILY_FOCUS) >= 3) {
      const phase = dragonBreathPhase(ctx.tables, p);
      if (phase >= 0) {
        stepFurnaceWall(ctx, p, getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel));
        if (phase === 0) ctx.emitProc(p, 'supernova_split', p.x, p.y - BREATH_WALL_AHEAD_FX);
      }
    }
    if (ownedRank(mask, FAMILY_ROLE) >= 3) {
      const anchor = findSolarAnchor(ctx.world.pools.playerShots as V07ShotSlotView[], p.pilot);
      if (anchor !== null) stepSolarAnchor(ctx, p, anchor);
    }
  },

  onGraze() {
    // No Fire Shark card keys off grazes.
  },

  onBomb(ctx, p, xFx, yFx) {
    const rankRole = ownedRank(p.upgradeMask, FAMILY_ROLE);
    if (rankRole < 1) return;
    // White-Hot: a fresh window (and a fresh Recycler allowance) from every bomb.
    p.overhaulRegs[REG_WHITE_HOT_UNTIL] = ctx.world.tick + (prm(ctx.tables, FAMILY_ROLE, 1).durationTicks ?? WHITE_HOT_TICKS);
    p.overhaulRegs[REG_RECYCLED] = 0;
    ctx.emitProc(p, 'crown_nova', p.x, p.y);
    if (rankRole < 3) return;
    const solar = prm(ctx.tables, FAMILY_ROLE, 3);
    const tierDef = getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel);
    const anchor = plantOrRefreshAnchor(
      ctx,
      p,
      xFx,
      yFx,
      solar.anchorTicks ?? 240,
      solar.anchorRadiusFx ?? 10_240,
      solar.anchorPulseTicks ?? 15,
      scaleBps(tierTotalDmgSub(tierDef), ANCHOR_PULSE_DAMAGE_BPS),
      solar.anchorCap ?? 1,
      solar.mergeRadiusFx ?? 4_096,
    );
    if (anchor !== null) ctx.emitProc(p, 'solar_flare', anchor.x, anchor.y);
  },

  hitDamageSub(ctx, _p, shot, _e, dmgSub) {
    // Dragon Lance: fused lanes fired focused hit +20% within 120 px of the muzzle.
    if (!shot.firedFocused || shot.genDepth !== 0 || shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD) return dmgSub;
    if (ownedRank(shot.upgradeMask, FAMILY_FOCUS) < 2) return dmgSub;
    const lance = prm(ctx.tables, FAMILY_FOCUS, 2);
    if (absInt(shot.y - shot.originY) > (lance.nearRangeFx ?? DRAGON_NEAR_RANGE_FX)) return dmgSub;
    return scaleBps(dmgSub, lance.nearDamageBps ?? DRAGON_NEAR_DAMAGE_BPS);
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo, focused) {
    // Only focused Dragon fire changes the boss-capable volley of a static pilot: Hydra's lean and arc follow
    // movement (0 at rest), trails / fireballs / anchors are non-boss, and White-Hot is a post-bomb window.
    const rankDragon = ownedRank(mask, FAMILY_FOCUS);
    if (!focused || rankDragon < 1) return bareExpectation(tierDef, geo);
    const fused = fusedExpectation(tables, tierDef, rankDragon, 0, geo);
    if (rankDragon < 3) return fused;
    // Dragon Breath steady state: the surged wall is live `durationTicks / periodTicks` of a long hold.
    const breath = prm(tables, FAMILY_FOCUS, 3);
    const wallBps = divTrunc((breath.durationTicks ?? BREATH_WALL_TICKS) * BPS_ONE, maxInt(1, breath.periodTicks ?? BREATH_PERIOD_TICKS));
    const surged = fusedExpectation(tables, tierDef, rankDragon, BREATH_SURGE_WIDTH_FX, geo);
    return divTrunc(fused * (BPS_ONE - wallBps) + surged * wallBps, BPS_ONE);
  },
};
