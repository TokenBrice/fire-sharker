/**
 * Fire Sharker Refit v2 — `wpn_spread` (FS-2 Cyan Shrike) Overhaul behaviors (docs/plans/refit-v2.md §6).
 *
 *   BUCKSHOT   (FOCUS)  I Choke (focused fan collapses to 15°; +20% within 72 px, −20% beyond 160 px of the target's
 *                       hull) → II Overpressure (choked hits within 64 px JAM the target) → III Breach Cannon (with
 *                       a target ahead within 96 px the focused volley fuses into one armor-piercing slug that passes
 *                       through one boss part).
 *   SLIPSTREAM (FLIGHT) I Kinetic Fan (unfocused fan leans up to 20° with `steerBps`; climbing adds 25% pellet speed
 *                       and reach) → II Wall-Bank (pellets bounce once off the side walls, +30% after a bounce) →
 *                       III Slipstream Blades (6 ordnance-cutting orbit blades, 22 px still → 48 px at full speed).
 *   FLAK       (ROLE)   I Flak Screen (pellets airburst within 18 px of enemy ordnance and cut it) → II Flak Puffs
 *                       (airbursts leave 40-tick 16 px puffs that cut ordnance and hit air) → III Flak Curtain
 *                       (pellets reaching 220 px hang a 60-tick flak line across the fire width).
 *
 * regs: 0 = climbing this tick (0/1, read by the next volley), 1 = blade orbit radius (Fx),
 *       2..5 = Flak Puffs `ticks << 18 | yPx << 9 | xPx` (0 = empty),
 *       6 = Flak Curtain `ticks << 18 | yPx << 9 | x0Px`, 7 = curtain x1 (px).
 *
 * Boss calibration (`bossVolleyExpectation`) models the choked fan with its distance bands, the Breach slug and the
 * Wall-Bank return lanes. Blades, puffs and the curtain never touch boss parts.
 */
import { getWeaponTier, type ProjectileEmitterDef, type WeaponTierDef } from '@content/types';
import { BPS_ONE, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import {
  ANGLE_UP,
  absInt,
  clampInt,
  divTrunc,
  fanOffset,
  fxCos,
  fxDistSq,
  fxMul,
  fxSin,
  fxWithinRadius,
  intSqrt,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import type { EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import {
  FAMILY_FLIGHT,
  FAMILY_FOCUS,
  FAMILY_ROLE,
  SEGMENT_FLAG,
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
  ANCHOR_PULSE_DAMAGE_BPS,
  ORBIT_HIT_DAMAGE_BPS,
  WALL_BANK_MARGIN_FX,
  countPilotOrbiters,
  emitTierVolley,
  fanVolleyExpectation,
  laneCenterReachFx,
  laneHitsTarget,
  spawnOrbiter,
  spawnShotAt,
  syncOrStepPilotOrbiters,
} from './shared';

/** Register slots (see the file header). */
export const SPREAD_REG = {
  CLIMBING: 0,
  BLADE_RADIUS: 1,
  PUFF0: 2,
  PUFF_COUNT: 4,
  CURTAIN: 6,
  CURTAIN_X1: 7,
} as const;

/** Breach Cannon slug: `shotClass` tag (renders as the hot centre pellet) and 6 px hitbox. */
export const BREACH_SLUG_CLASS = 4;
const BREACH_SLUG_RADIUS_FX = 1_536;
/** Breach Cannon passes through one boss part into the part behind it. */
const BREACH_BOSS_PART_PIERCE = 1;

/** Slipstream Blades: topped up one blade every 12 ticks, 10 s blade life, eased radius (1/4 per tick). */
const BLADE_SPAWN_INTERVAL_TICKS = 12;
const BLADE_LIFETIME_TICKS = 600;
const BLADE_ORBITER_KIND = 0;

/** Flak Puffs: air pulse on bloom and every 8 ticks after (15% of the tier volley); ordnance is cut every tick. */
const PUFF_PULSE_TICKS = 8;
/** Flak Curtain: 220 px seed range, 8-tick forming window, 6 px half-width, air pulse every 6 ticks (20% of a volley). */
const CURTAIN_FORM_TICKS = 8;
const CURTAIN_HALF_WIDTH_FX = 1_536;
const CURTAIN_PAD_FX = 2_048;
const CURTAIN_PULSE_TICKS = 6;
const CURTAIN_DAMAGE_BPS = 2_000;

/** Pixel-packed register positions (`ticks << 18 | yPx << 9 | xPx`). */
const PACK_PX_MASK = 511;
const PACK_TICKS_SHIFT = 18;
const PACK_Y_SHIFT = 9;
const FX_PER_PX = 256;
const ANGLE_MASK = 1023;

function packPos(ticks: number, xFx: number, yFx: number): number {
  const xPx = clampInt(xFx >> 8, 0, PACK_PX_MASK);
  const yPx = clampInt(yFx >> 8, 0, PACK_PX_MASK);
  return (ticks << PACK_TICKS_SHIFT) | (yPx << PACK_Y_SHIFT) | xPx;
}

/** Remaining ticks of a packed register (0 = empty). */
export function packedTicks(v: number): number {
  return v >> PACK_TICKS_SHIFT;
}

/** Packed x / y back to the Fx centre of the stored pixel. */
export function packedXFx(v: number): number {
  return (v & PACK_PX_MASK) * FX_PER_PX + (FX_PER_PX >> 1);
}

export function packedYFx(v: number): number {
  return ((v >> PACK_Y_SHIFT) & PACK_PX_MASK) * FX_PER_PX + (FX_PER_PX >> 1);
}

function withTicks(v: number, ticks: number): number {
  return ticks <= 0 ? 0 : (ticks << PACK_TICKS_SHIFT) | (v & ((1 << PACK_TICKS_SHIFT) - 1));
}

/* ------------------------------------------------------------------ */
/* Card geometry shared by `fire`, the hit hooks and the boss model     */
/* ------------------------------------------------------------------ */

/** Choke cone multiplier: the widest fan emitter collapses to `coneAng` (never widens a narrower tier). */
function chokeConeBps(tables: V07WeaponTables, tierDef: WeaponTierDef): number {
  let widest = 0;
  for (const em of tierDef.emitters) widest = maxInt(widest, em.spreadAng);
  const coneAng = cardParams(tables, 'wpn_spread', FAMILY_FOCUS, 1).coneAng ?? 43;
  return widest <= coneAng ? BPS_ONE : divTrunc(coneAng * BPS_ONE, widest);
}

/**
 * Choke distance band (bps) for a pellet leaving (`ox`, `oy`) at a target of radius `tr` at (`tx`, `ty`): measured to
 * the target's hull, `nearDamageBps` inside `nearRangeFx`, `farDamageBps` beyond `farRangeFx`, else unchanged.
 */
function chokeBandBps(tables: V07WeaponTables, ox: number, oy: number, tx: number, ty: number, tr: number): number {
  const prm = cardParams(tables, 'wpn_spread', FAMILY_FOCUS, 1);
  if (fxWithinRadius(ox, oy, tx, ty, (prm.nearRangeFx ?? 0) + tr)) return prm.nearDamageBps ?? BPS_ONE;
  if (!fxWithinRadius(ox, oy, tx, ty, (prm.farRangeFx ?? 0) + tr)) return prm.farDamageBps ?? BPS_ONE;
  return BPS_ONE;
}

function bounceDamageBps(tables: V07WeaponTables): number {
  return cardParams(tables, 'wpn_spread', FAMILY_FLIGHT, 2).bounceDamageBps ?? BPS_ONE;
}

/** Breach Cannon trigger: a target ahead of the pilot within `closeRangeFx` of its hull. */
function breachRangeFx(tables: V07WeaponTables): number {
  return cardParams(tables, 'wpn_spread', FAMILY_FOCUS, 3).closeRangeFx ?? 0;
}

/**
 * Breach Cannon target: the nearest live on-screen enemy (boss parts included) strictly ahead of (`xFx`, `yFx`)
 * within `radiusFx` — the `findEnemyNear` filter restricted to `e.y < yFx`, so a unit behind the plane never
 * hides a target ahead of it.
 */
function breachTargetAhead(world: WorldState, xFx: number, yFx: number, radiusFx: number): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestDistSq = 0;
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || e.y >= yFx) continue;
    if (e.bossPartId === null && !e.shutterOpen) continue;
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

/** Σ `damageSub × count` of the tier volley (the Breach slug and the normalized side effects). */
function tierTotalSub(tierDef: WeaponTierDef): number {
  let total = 0;
  for (const em of tierDef.emitters) total += em.damageSub * em.count;
  return total;
}

/* ------------------------------------------------------------------ */
/* Volley                                                              */
/* ------------------------------------------------------------------ */

/** Per-volley lean and reach for `tagPellet` (module scratch: set by `fire` right before emitting). */
const FIRE_MODS = { skewAng: 0, reachBps: BPS_ONE };

/** Kinetic Fan: rotate the pellet by the strafe lean and stretch its reach while climbing (unfocused volleys only). */
function tagPellet(
  _ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: ProjectileEmitterDef,
  volley: OverhaulVolleyState,
): void {
  if (FIRE_MODS.skewAng === 0 && FIRE_MODS.reachBps === BPS_ONE) return;
  const speedFx = scaleBps(emitter.speedFx, volley.speedBps);
  if (FIRE_MODS.skewAng !== 0) {
    shot.angleAng = (shot.angleAng + FIRE_MODS.skewAng) & ANGLE_MASK;
    shot.vx = fxMul(fxCos(shot.angleAng), speedFx);
    shot.vy = fxMul(fxSin(shot.angleAng), speedFx);
  }
  if (FIRE_MODS.reachBps !== BPS_ONE) {
    shot.rangeFx = scaleBps(shot.rangeFx, FIRE_MODS.reachBps);
    shot.maxAgeTicks = maxInt(1, divTrunc(shot.rangeFx, maxInt(1, speedFx)));
  }
}

/** Breach Cannon: one slug carrying the whole volley, straight ahead from the centre muzzle. */
function fireBreachSlug(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, tierDef: WeaponTierDef, dmgBps: number, extraPierce: number, hardRangeCapFx: number, ordnanceBreaker: boolean): void {
  const centre = tierDef.emitters[0]!;
  const prm = cardParams(ctx.tables, 'wpn_spread', FAMILY_FOCUS, 3);
  const maxAge = maxInt(1, divTrunc(centre.rangeFx, maxInt(1, centre.speedFx)));
  const slug = spawnShotAt(
    ctx,
    p,
    p.x,
    p.y - centre.muzzleOffsetFx,
    ANGLE_UP,
    centre.speedFx,
    BREACH_SLUG_RADIUS_FX,
    scaleBps(tierTotalSub(tierDef), dmgBps),
    (prm.pierceBonus ?? 1) + extraPierce,
    maxAge,
    centre.rangeFx,
  );
  if (slug === null) return;
  slug.hardRangeCapFx = hardRangeCapFx;
  slug.ordnanceBreaker = ordnanceBreaker;
  slug.armorPenBps = prm.armorPenBps ?? BPS_ONE;
  slug.bossPartPierce = BREACH_BOSS_PART_PIERCE;
  slug.shotClass = BREACH_SLUG_CLASS;
}

/** True for a pilot's own flying fan pellet or slug (not orbiters, children or interceptors). */
function isOwnPellet(s: V07ShotSlotView, pilot: 0 | 1): boolean {
  return s.active && s.pilot === pilot && s.genDepth === 0 && s.shotBehavior === SHOT_BEHAVIOR.STANDARD && !s.isShrapnel && !s.isInterceptor;
}

/* ------------------------------------------------------------------ */
/* Per-tick card state                                                 */
/* ------------------------------------------------------------------ */

/** Slipstream Blades: ease the ring radius toward 22 px (still) → 48 px (full speed) and top the ring up. */
function stepBlades(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, alive: boolean, speedFx: number): void {
  const regs = p.overhaulRegs;
  const prm = cardParams(ctx.tables, 'wpn_spread', FAMILY_FLIGHT, 3);
  const minR = prm.orbitRadiusFx ?? 5_632;
  const maxR = prm.orbitRadiusMaxFx ?? minR;
  const fullSpeed = maxInt(1, ctx.tables.weaponPlanes[p.weaponId].moveSpeedFx);
  const target = minR + divTrunc((maxR - minR) * minInt(speedFx, fullSpeed), fullSpeed);
  const cur = regs[SPREAD_REG.BLADE_RADIUS]! > 0 ? regs[SPREAD_REG.BLADE_RADIUS]! : minR;
  const step = divTrunc(target - cur, 4);
  regs[SPREAD_REG.BLADE_RADIUS] = step === 0 ? target : cur + step;
  if (!alive || ctx.world.tick % BLADE_SPAWN_INTERVAL_TICKS !== 0) return;
  if (countPilotOrbiters(ctx, p.pilot) >= (prm.orbitCap ?? 6)) return;
  const tierDef = getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel);
  const blade = spawnOrbiter(
    ctx,
    p,
    regs[SPREAD_REG.BLADE_RADIUS]!,
    prm.orbitAngVelAng ?? 12,
    scaleBps(tierTotalSub(tierDef), ORBIT_HIT_DAMAGE_BPS),
    BLADE_LIFETIME_TICKS,
    prm.cutsOrdnance === true,
    BLADE_ORBITER_KIND,
  );
  if (blade !== null) {
    blade.x = p.x + fxMul(fxCos(blade.orbitAngleAng), regs[SPREAD_REG.BLADE_RADIUS]!);
    blade.y = p.y + fxMul(fxSin(blade.orbitAngleAng), regs[SPREAD_REG.BLADE_RADIUS]!);
    blade.prevX = blade.x;
    blade.prevY = blade.y;
  }
}

/** Flak Puffs: plant (or refresh within 16 px) a puff at (`x`, `y`); a 5th puff replaces the one closest to expiry. */
function plantPuff(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, x: number, y: number): void {
  const regs = p.overhaulRegs;
  const prm = cardParams(ctx.tables, 'wpn_spread', FAMILY_ROLE, 2);
  const ticks = prm.anchorTicks ?? 40;
  const mergeR = prm.anchorRadiusFx ?? 4_096;
  let slot = -1;
  for (let i = 0; i < SPREAD_REG.PUFF_COUNT; i++) {
    const v = regs[SPREAD_REG.PUFF0 + i]!;
    if (v !== 0 && fxWithinRadius(packedXFx(v), packedYFx(v), x, y, mergeR)) {
      slot = i;
      break;
    }
    if (slot < 0 || packedTicks(v) < packedTicks(regs[SPREAD_REG.PUFF0 + slot]!)) slot = i;
  }
  regs[SPREAD_REG.PUFF0 + slot] = packPos(ticks, x, y);
}

/** Flak Screen: every enemy ordnance round with one of `p`'s pellets inside 18 px is cut; that pellet airbursts. */
function stepFlakScreen(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, rankRole: number): void {
  const triggerR = cardParams(ctx.tables, 'wpn_spread', FAMILY_ROLE, 1).fuseTriggerRadiusFx ?? 0;
  const shots = ctx.world.pools.playerShots;
  for (const b of ctx.world.pools.enemyBullets) {
    if (!b.active || b.ordnanceKind === 'none') continue;
    for (const s of shots) {
      const pellet = s as V07ShotSlotView;
      if (!isOwnPellet(pellet, p.pilot) || !fxWithinRadius(pellet.x, pellet.y, b.x, b.y, triggerR + b.radiusFx)) continue;
      const bx = b.x;
      const by = b.y;
      if (!ctx.cutOrdnance(p, b)) break;
      pellet.active = false;
      ctx.emitProc(p, 'flak_burst', bx, by);
      if (rankRole >= 2) plantPuff(ctx, p, bx, by);
      break;
    }
  }
}

/** Flak Puffs: count down, cut ordnance inside every tick, hit air inside every `PUFF_PULSE_TICKS`. */
function stepPuffs(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, volleySub: number): void {
  const regs = p.overhaulRegs;
  const radius = cardParams(ctx.tables, 'wpn_spread', FAMILY_ROLE, 2).anchorRadiusFx ?? 4_096;
  const dmg = scaleBps(volleySub, ANCHOR_PULSE_DAMAGE_BPS);
  for (let i = 0; i < SPREAD_REG.PUFF_COUNT; i++) {
    const v = regs[SPREAD_REG.PUFF0 + i]!;
    if (v === 0) continue;
    const ticks = packedTicks(v) - 1;
    regs[SPREAD_REG.PUFF0 + i] = withTicks(v, ticks);
    const x = packedXFx(v);
    const y = packedYFx(v);
    const pulse = (ticks + 1) % PUFF_PULSE_TICKS === 0;
    ctx.damageSegment(p, x, y, x, y, radius, pulse ? dmg : 0, pulse ? SEGMENT_FLAG.AIR | SEGMENT_FLAG.ORDNANCE : SEGMENT_FLAG.ORDNANCE);
  }
}

/** Flak Curtain: pellets crossing `rangeFx` from their muzzle plant (then, for 8 ticks, widen) the flak line. */
function seedCurtain(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const regs = p.overhaulRegs;
  const prm = cardParams(ctx.tables, 'wpn_spread', FAMILY_ROLE, 3);
  const r = prm.rangeFx ?? 0;
  const life = prm.durationTicks ?? 60;
  const r2 = r * r;
  for (const s of ctx.world.pools.playerShots) {
    const pellet = s as V07ShotSlotView;
    if (!isOwnPellet(pellet, p.pilot)) continue;
    if (fxDistSq(pellet.prevX - pellet.originX, pellet.prevY - pellet.originY) >= r2) continue;
    if (fxDistSq(pellet.x - pellet.originX, pellet.y - pellet.originY) < r2) continue;
    const v = regs[SPREAD_REG.CURTAIN]!;
    const ticks = packedTicks(v);
    if (ticks === 0) {
      regs[SPREAD_REG.CURTAIN] = packPos(life, pellet.x, pellet.y);
      regs[SPREAD_REG.CURTAIN_X1] = clampInt(pellet.x >> 8, 0, PACK_PX_MASK);
    } else if (ticks > life - CURTAIN_FORM_TICKS) {
      const xPx = clampInt(pellet.x >> 8, 0, PACK_PX_MASK);
      if (xPx < (v & PACK_PX_MASK)) regs[SPREAD_REG.CURTAIN] = (v & ~PACK_PX_MASK) | xPx;
      if (xPx > regs[SPREAD_REG.CURTAIN_X1]!) regs[SPREAD_REG.CURTAIN_X1] = xPx;
    }
  }
}

function stepCurtain(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, volleySub: number): void {
  const regs = p.overhaulRegs;
  const v = regs[SPREAD_REG.CURTAIN]!;
  if (v === 0) return;
  const ticks = packedTicks(v) - 1;
  regs[SPREAD_REG.CURTAIN] = withTicks(v, ticks);
  const y = packedYFx(v);
  const x0 = packedXFx(v) - CURTAIN_PAD_FX;
  const x1 = regs[SPREAD_REG.CURTAIN_X1]! * FX_PER_PX + (FX_PER_PX >> 1) + CURTAIN_PAD_FX;
  const pulse = (ticks + 1) % CURTAIN_PULSE_TICKS === 0;
  const flags = pulse ? SEGMENT_FLAG.AIR | SEGMENT_FLAG.ORDNANCE : SEGMENT_FLAG.ORDNANCE;
  ctx.damageSegment(p, x0, y, x1, y, CURTAIN_HALF_WIDTH_FX, pulse ? scaleBps(volleySub, CURTAIN_DAMAGE_BPS) : 0, flags);
}

/* ------------------------------------------------------------------ */
/* Boss expectation                                                    */
/* ------------------------------------------------------------------ */

/**
 * Wall-Bank return lane of a pellet leaving (`x0`, `y0`) along `angleAng`: the ricochet clamps it to the wall margin
 * on the tick after its centre crosses it and mirrors `vx`; true when the remaining flight lands on `geo`.
 */
function bounceLaneHits(x0: number, y0: number, angleAng: number, em: ProjectileEmitterDef, geo: BossHitGeometry): boolean {
  const vx = fxMul(fxCos(angleAng), em.speedFx);
  if (vx === 0) return false;
  const wall = vx > 0 ? PLAYFIELD_W_FX - WALL_BANK_MARGIN_FX : WALL_BANK_MARGIN_FX;
  const gap = vx > 0 ? wall - x0 : x0 - wall;
  if (gap <= 0) return false;
  const speed = absInt(vx);
  const crossTicks = divTrunc(gap + speed - 1, speed);
  const lifeTicks = maxInt(1, divTrunc(em.rangeFx, maxInt(1, em.speedFx)));
  if (crossTicks >= lifeTicks) return false;
  const yWall = y0 + crossTicks * fxMul(fxSin(angleAng), em.speedFx);
  if (yWall < 0) return false;
  return laneHitsTarget(wall, yWall, (512 - angleAng) & ANGLE_MASK, em.hitboxRadiusFx, (lifeTicks - crossTicks) * em.speedFx, geo);
}

/** Fan expectation with the Choke bands (`banded`) and Wall-Bank return lanes (`bounce`, ×`bounceBps`). */
function cardFanExpectation(
  tables: V07WeaponTables,
  tierDef: WeaponTierDef,
  coneBps: number,
  banded: boolean,
  bounce: boolean,
  geo: BossHitGeometry,
): number {
  if (!banded && !bounce) return fanVolleyExpectation(tierDef, coneBps, BPS_ONE, 0, geo);
  const bounceBps = bounce ? bounceDamageBps(tables) : BPS_ONE;
  let e = 0;
  for (const em of tierDef.emitters) {
    const spreadAng = scaleBps(em.spreadAng, coneBps);
    const reach = laneCenterReachFx(em.rangeFx, em.speedFx, 0, em.hitboxRadiusFx);
    const x0 = geo.cx + (em.offsetXFx ?? 0);
    const y0 = geo.cy - em.muzzleOffsetFx;
    const band = banded ? chokeBandBps(tables, x0, y0, geo.tx, geo.ty, geo.tr) : BPS_ONE;
    for (let i = 0; i < em.count; i++) {
      const ang = (ANGLE_UP + fanOffset(spreadAng, em.count, i)) & ANGLE_MASK;
      if (laneHitsTarget(x0, y0, ang, em.hitboxRadiusFx, reach, geo)) e += em.damageSub * band;
      else if (bounce && bounceLaneHits(x0, y0, ang, em, geo)) e += em.damageSub * scaleBps(band, bounceBps);
    }
  }
  return e;
}

/** Breach slug expectation: the whole volley on the straight-ahead lane when the target is in breach range. */
function breachSlugExpectation(tables: V07WeaponTables, tierDef: WeaponTierDef, geo: BossHitGeometry): number {
  if (geo.ty >= geo.cy || !fxWithinRadius(geo.cx, geo.cy, geo.tx, geo.ty, breachRangeFx(tables) + geo.tr)) return -1;
  const centre = tierDef.emitters[0]!;
  const reach = laneCenterReachFx(centre.rangeFx, centre.speedFx, 0, BREACH_SLUG_RADIUS_FX);
  return laneHitsTarget(geo.cx, geo.cy - centre.muzzleOffsetFx, ANGLE_UP, BREACH_SLUG_RADIUS_FX, reach, geo) ? tierTotalSub(tierDef) * BPS_ONE : 0;
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export const SPREAD_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    resolveVolleyRanks(volley, p.upgradeMask);
    if (p.focused && volley.rank0 >= 1) volley.coneBps = chokeConeBps(tables, tierDef);
    if (volley.rank1 >= 2) volley.wallBounces = cardParams(tables, 'wpn_spread', FAMILY_FLIGHT, volley.rank1).wallBounces ?? 0;
    if (!p.focused && volley.rank1 >= 1 && p.overhaulRegs[SPREAD_REG.CLIMBING] === 1) {
      volley.speedBps = cardParams(tables, 'wpn_spread', FAMILY_FLIGHT, 1).reachBps ?? BPS_ONE;
    }
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    SPREAD_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    if (p.focused && volley.rank0 >= 3) {
      if (breachTargetAhead(ctx.world, p.x, p.y, breachRangeFx(ctx.tables)) !== null) {
        fireBreachSlug(ctx, p, tierDef, params.dmgBps, params.extraPierce, params.hardRangeCapFx, params.ordnanceBreaker);
        return;
      }
    }
    FIRE_MODS.skewAng = 0;
    FIRE_MODS.reachBps = volley.speedBps;
    if (!p.focused && volley.rank1 >= 1) {
      FIRE_MODS.skewAng = divTrunc(p.steerBps * (cardParams(ctx.tables, 'wpn_spread', FAMILY_FLIGHT, 1).steerMaxAng ?? 0), BPS_ONE);
    }
    emitTierVolley(ctx, p, tierDef, params, volley, tagPellet);
    FIRE_MODS.skewAng = 0;
    FIRE_MODS.reachBps = BPS_ONE;
  },

  onShotHit(ctx, p, shot, enemy) {
    // Overpressure: choked hits within 64 px of the target's hull JAM it (boss parts: reduced; cores never).
    if (!shot.firedFocused || shot.genDepth !== 0 || shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD) return;
    if (ownedRank(shot.upgradeMask, FAMILY_FOCUS) < 2) return;
    const prm = cardParams(ctx.tables, 'wpn_spread', FAMILY_FOCUS, 2);
    if (!fxWithinRadius(shot.originX, shot.originY, enemy.x, enemy.y, (prm.closeRangeFx ?? 0) + enemy.radiusFx)) return;
    ctx.jamEnemy(p, enemy, prm.jamTicks ?? 0, prm.jamScaleBps ?? 0);
  },

  onShotKill() {
    // No spread card keys off kills.
  },

  onFuseTrigger() {
    // Spread tags no fuses (Flak Screen airbursts run in `stepPilot`).
    return true;
  },

  onAnchorPulse() {
    // Spread plants no anchors (Flak Puffs live in the pilot registers).
  },

  stepOrbiters(ctx, p) {
    const radius = ownedRank(p.upgradeMask, FAMILY_FLIGHT) >= 3 ? p.overhaulRegs[SPREAD_REG.BLADE_RADIUS]! : 0;
    syncOrStepPilotOrbiters(ctx, p, null, radius);
  },

  stepPilot(ctx, p) {
    const mask = p.upgradeMask;
    if (mask === 0) return;
    const plane = ctx.world.players[p.pilot];
    const alive = plane.active && plane.status === 'Alive';
    const rankFlight = ownedRank(mask, FAMILY_FLIGHT);
    const rankRole = ownedRank(mask, FAMILY_ROLE);
    if (rankFlight >= 1) p.overhaulRegs[SPREAD_REG.CLIMBING] = alive && plane.y < plane.prevY ? 1 : 0;
    if (rankFlight >= 3) {
      const dx = plane.x - plane.prevX;
      const dy = plane.y - plane.prevY;
      stepBlades(ctx, p, alive, alive ? intSqrt(fxDistSq(dx, dy)) : 0);
    }
    if (rankRole === 0) return;
    stepFlakScreen(ctx, p, rankRole);
    if (rankRole < 2) return;
    const volleySub = tierTotalSub(getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel));
    stepPuffs(ctx, p, volleySub);
    if (rankRole < 3) return;
    seedCurtain(ctx, p);
    stepCurtain(ctx, p, volleySub);
  },

  onGraze() {
    // No spread card keys off grazes.
  },

  onBomb() {
    // No spread card keys off bombs.
  },

  hitDamageSub(ctx, _p, shot, e, dmgSub) {
    if (shot.genDepth !== 0 || shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD || shot.shotClass === BREACH_SLUG_CLASS) return dmgSub;
    const mask = shot.upgradeMask;
    let dmg = dmgSub;
    if (shot.firedFocused && ownedRank(mask, FAMILY_FOCUS) >= 1) {
      dmg = scaleBps(dmg, chokeBandBps(ctx.tables, shot.originX, shot.originY, e.x, e.y, e.radiusFx));
    }
    if (shot.ricochetRemaining === 0 && ownedRank(mask, FAMILY_FLIGHT) >= 2) dmg = scaleBps(dmg, bounceDamageBps(ctx.tables));
    return dmg;
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo, focused) {
    const choked = focused && ownedRank(mask, FAMILY_FOCUS) >= 1;
    if (choked && ownedRank(mask, FAMILY_FOCUS) >= 3) {
      const slug = breachSlugExpectation(tables, tierDef, geo);
      if (slug >= 0) return slug;
    }
    const bounce = ownedRank(mask, FAMILY_FLIGHT) >= 2;
    return cardFanExpectation(tables, tierDef, choked ? chokeConeBps(tables, tierDef) : BPS_ONE, choked, bounce, geo);
  },
};
