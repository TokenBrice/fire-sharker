/**
 * Fire Sharker Overhauls v4 — `wpn_spread` (FS-2 Cyan Shrike, skirmisher) Overhaul behaviors
 * (docs/plans/overhauls-v3.md §4; v3 costs removed by docs/plans/overhauls-v4.md §3).
 *
 *   BUCKSHOT   (FOCUS)  I Choke (focus form: focus chokes the fan to 10°, +60% within 64 px of the target's hull;
 *                       choked pellets fizzle past 120 px) → II Overpressure (focused hits within 64 px, the Breach
 *                       slug included, JAM for 90 t and shove air back, 12 px per full volley) → III Breach Cannon
 *                       (focused with a target ahead within 96 px: one ×3 armor-breaking slug whose overkill carries
 *                       into the next part; the unfocused fan is the plain fan).
 *   SLIPSTREAM (FLIGHT) I Kinetic Fan (the outer half of the unfocused fan's strafe-side wing leans into the strafe,
 *                       graded out to 35° on the outermost pellet; the spears, the inner pellets and the trailing wing
 *                       stay on the plain fan's lanes; climbing volleys fly +60% faster and farther) → II Wall-Bank (two side-wall bounces, +50% per bounce) → III Slipstream
 *                       Blades (6 orbiting blades, 22 px still → 64 px at full speed, cut ordnance and hit stage air
 *                       for 50% → 100% of a volley, on top of the full fan).
 *   FLAK       (ROLE)   I Flak Screen (a pellet airbursts once within 24 px of enemy ordnance: the round is cut, air
 *                       within 24 px takes 30% of a volley and the pellet flies on) → II Flak Puffs (airbursts leave
 *                       90 t, 24 px puffs that slow enemy bullets to 50% and burn air) → III Flak Curtain (pellets keep
 *                       their full reach; where they cross 192 px of flight they plant a 120 t flak line across the
 *                       fire width that cuts ordnance, slows bullets to 40%, burns air and marks partner shots
 *                       crossing it: +30% on stage foes at hit time, while the Shrike is Alive).
 *
 * Card damage bonuses scale stage damage only (`hitDamageSub` skips boss parts). Bosses take the declared
 * two-state target (D-076) through the shared calibration; `bossConditionBps` folds the three family conditions into
 * one level, each weighted by its declared swing (`peak − floor`):
 *   BUCKSHOT   a focused hit full within 64 px of the part's hull, tapering to 0 at 120 px (the Breach slug: full within 96 px), from the shot origin;
 *   SLIPSTREAM the plane was moving when the volley left (the fire-time stamp `conditionBps`, 0 / 10_000);
 *   FLAK       the part's hull within 128 px of the shot origin.
 * `bossVolleyExpectation` models the real volley geometry only: the choked cone, the Choke fizzle (the only reach cut),
 * the Kinetic Fan lean (the volley's lean stamp, below), the Breach slug (×3 of the tier volley on the centre lane) and
 * the Wall-Bank return lanes. Blades, airbursts, puffs and the curtain never touch boss parts, and an airburst no
 * longer spends its pellet.
 *
 * regs: 0 = climbing this tick (0/1, read by the next volley), 1 = blade orbit radius (Fx),
 *       2..5 = Flak Puffs `ticks << 18 | yPx << 9 | xPx` (0 = empty),
 *       6 = Flak Curtain `ticks << 18 | yPx << 9 | x0Px`, 7 = curtain x1 (px).
 *
 * Per-shot marks: a pellet that has airbursted carries `fuseTicksRemaining = FLAK_BURST_SPENT` (see below); every
 * pellet of a Kinetic Fan volley carries the volley's signed lean (Ang, 0 = none) in `orbitAngleAng` (a field only ORBIT
 * shots read); `bossVolleyVariant` hands it to the boss calibration, which passes it back to `bossVolleyExpectation`
 * as its `variant` (read here as `leanAng`).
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
  fxHypot,
  fxDistSq,
  fxMul,
  fxSin,
  fxWithinRadius,
  intSqrt,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { SLOW_FIELD_KIND, type EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { pushSlowField } from '../overhaulCore';
import {
  FAMILY_FLIGHT,
  FAMILY_FOCUS,
  FAMILY_ROLE,
  SEGMENT_FLAG,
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
  WALL_BANK_MARGIN_FX,
  closeRampConditionBps,
  closeRampDamageBps,
  countPilotOrbiters,
  emitTierVolley,
  fanVolleyExpectation,
  laneCenterReachFx,
  laneHitsTarget,
  pushHitUidRing,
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

/** Breach Cannon slug: `shotClass` tag (renders as the hot centre slug) and 6 px hitbox. */
export const BREACH_SLUG_CLASS = 4;
const BREACH_SLUG_RADIUS_FX = 1_536;
/** Breach Cannon passes through two boss parts; only the overkill a part cannot absorb carries on (D-032). */
const BREACH_BOSS_PART_PIERCE = 2;

/** Overpressure: a full choked volley landing on one air unit shoves it 12 px along the pellets' flight. */
export const OVERPRESSURE_SHOVE_FX = 3_072;
/** Shoves stop short of the top edge so a pushed unit never leaves the playfield. */
const SHOVE_MIN_Y_FX = 4_096;

/** Slipstream Blades: persistent ring (topped up every tick), blades re-arm against a unit every 16 ticks. */
const BLADE_LIFETIME_TICKS = 36_000;
const BLADE_ORBITER_KIND = 0;
const BLADE_REARM_TICKS = 16;

/** Flak Curtain: 8-tick forming window; seeds within 24 px of the line's row widen it; 8 px padding past the seeds. */
const CURTAIN_FORM_TICKS = 8;
const CURTAIN_ROW_SNAP_FX = 6_144;
const CURTAIN_PAD_FX = 2_048;
/**
 * Flak Curtain: a partner shot that crossed the line carries this mark in `orbitCenterPilot` (a field only ORBIT shots
 * read; only STANDARD shots are marked). `partnerHitDamageSub` grants the +30% to a marked shot at hit time, on stage
 * foes only and while the Shrike is Alive; a looping homing shot that crosses again is marked once, never stacked.
 */
const CURTAIN_BOOSTED_MARK = -2;
/**
 * Flak Screen: a pellet that already airbursted carries this value in `fuseTicksRemaining`, so it flies on but never
 * bursts twice. Spread pellets are `STANDARD` shots with `fuseMode === FUSE_MODE.NONE`, so the fuse stepper never reads
 * the field (it only counts down armed fuses); `initV07ShotFields` resets it to 0 on every claimed slot. It is separate
 * from `CURTAIN_BOOSTED_MARK` (`orbitCenterPilot`), which a partner's curtain may set on the same pellet.
 */
export const FLAK_BURST_SPENT = -1;
/** Flak Curtain: boss condition distance fallback (muzzle → part hull) when no Flak III card is owned. */
const FLAK_NEAR_FALLBACK_FX = 32_768;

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

function spreadParams(tables: V07WeaponTables, family: number, rank: number) {
  return cardParams(tables, 'wpn_spread', family, rank);
}

/* ------------------------------------------------------------------ */
/* Card geometry shared by `fire`, the hit hooks and the boss model     */
/* ------------------------------------------------------------------ */

/** Choke cone multiplier: the widest fan emitter collapses to `coneAng` (never widens a narrower tier). */
function chokeConeBps(tables: V07WeaponTables, tierDef: WeaponTierDef): number {
  let widest = 0;
  for (const em of tierDef.emitters) widest = maxInt(widest, em.spreadAng);
  const coneAng = spreadParams(tables, FAMILY_FOCUS, 1).coneAng ?? 28;
  return widest <= coneAng ? BPS_ONE : divTrunc(coneAng * BPS_ONE, widest);
}

/**
 * Kinetic Fan lean (Ang) of the lane at fan offset `offsetAng` in a volley leaning `skewAng` (signed, ±`steerMaxAng`):
 * only strafe-side lanes in the outer half of the wing lean, graded `skewAng × k / n` from the innermost leaning lane
 * (`k = 1`) to the outermost (`k = n`, the full lean). The spears, the inner half of the wing and the trailing wing keep
 * the plain fan's lanes, so the part ahead keeps the plain fan's centre and the lean only adds strafe-side coverage.
 * `fire` and `bossVolleyExpectation` both read it, so `E` models exactly the volley that flew.
 */
function kineticLeanAng(tierDef: WeaponTierDef, offsetAng: number, skewAng: number): number {
  if (skewAng === 0 || offsetAng === 0 || offsetAng > 0 !== skewAng > 0) return 0;
  const mag = absInt(offsetAng);
  let wing = 0;
  let outer = 0;
  for (const em of tierDef.emitters) {
    for (let i = 0; i < em.count; i++) {
      const off = fanOffset(em.spreadAng, em.count, i);
      if (off <= 0) continue;
      wing += 1;
      if (off > mag) outer += 1;
    }
  }
  const leaning = (wing + 1) >> 1;
  if (outer >= leaning) return 0;
  return divTrunc(skewAng * (leaning - outer), leaning);
}

/**
 * Pellet reach: only the Choke focus form cuts it (focused pellets fizzle at an absolute `rangeFx`, 120 px). No FLAK
 * card shortens it (v4). `rangeFx` is the emitter (or climb-stretched) reach.
 */
function cappedPelletRangeFx(tables: V07WeaponTables, mask: number, focused: boolean, rangeFx: number): number {
  let r = rangeFx;
  if (focused && ownedRank(mask, FAMILY_FOCUS) >= 1) r = minInt(r, spreadParams(tables, FAMILY_FOCUS, 1).rangeFx ?? r);
  return maxInt(1, r);
}

/** Breach Cannon trigger: a target ahead of the pilot within `closeRangeFx` of its hull. */
function breachRangeFx(tables: V07WeaponTables): number {
  return spreadParams(tables, FAMILY_FOCUS, 3).closeRangeFx ?? 0;
}

/** Breach slug reach (fizzles like the choked pellets). */
function breachSlugRangeFx(tables: V07WeaponTables, centre: ProjectileEmitterDef): number {
  return spreadParams(tables, FAMILY_FOCUS, 3).rangeFx ?? centre.rangeFx;
}

/** Breach slug damage: `nearDamageBps` (×3) of the whole tier volley. */
function breachSlugDamageBps(tables: V07WeaponTables): number {
  return spreadParams(tables, FAMILY_FOCUS, 3).nearDamageBps ?? BPS_ONE;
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

/** True for a fan pellet or the Breach slug (the only spread shots that can reach boss parts). */
function isPrimary(s: V07ShotSlotView): boolean {
  return s.genDepth === 0 && s.shotBehavior === SHOT_BEHAVIOR.STANDARD && !s.isShrapnel && !s.isInterceptor && !s.moduleShot;
}

/** True for a pilot's own flying fan pellet or slug (not orbiters, children or interceptors). */
function isOwnPellet(s: V07ShotSlotView, pilot: 0 | 1): boolean {
  return s.active && s.pilot === pilot && s.weaponId === 'wpn_spread' && isPrimary(s);
}

/** True for a live, tangible non-boss air unit. */
function isStageAir(e: EnemySlot): boolean {
  return e.active && e.hpSub > 0 && e.bossPartId === null && e.layer === 'air' && e.leadInTicks === 0;
}

/* ------------------------------------------------------------------ */
/* Volley                                                              */
/* ------------------------------------------------------------------ */

/** Per-volley plan for `tagPellet` (module scratch: set by `fire` right before emitting). */
const FIRE_MODS = {
  skewAng: 0,
  reachBps: BPS_ONE,
  moving: 0,
  focused: false,
  mask: 0,
  tables: null as V07WeaponTables | null,
  tier: null as WeaponTierDef | null,
};

/**
 * Stamps the SLIPSTREAM condition (moving at fire time) and the volley lean, applies the Kinetic Fan lean and climb
 * stretch (unfocused volleys only) and the Choke fizzle.
 */
function tagPellet(
  _ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: ProjectileEmitterDef,
  volley: OverhaulVolleyState,
): void {
  shot.conditionBps = FIRE_MODS.moving;
  const speedFx = scaleBps(emitter.speedFx, volley.speedBps);
  if (FIRE_MODS.skewAng !== 0) {
    shot.orbitAngleAng = FIRE_MODS.skewAng;
    let offset = (shot.angleAng - ANGLE_UP) & ANGLE_MASK;
    if (offset >= 512) offset -= 1024;
    const lean = kineticLeanAng(FIRE_MODS.tier!, offset, FIRE_MODS.skewAng);
    if (lean !== 0) {
      shot.angleAng = (shot.angleAng + lean) & ANGLE_MASK;
      shot.vx = fxMul(fxCos(shot.angleAng), speedFx);
      shot.vy = fxMul(fxSin(shot.angleAng), speedFx);
    }
  }
  const stretched = FIRE_MODS.reachBps === BPS_ONE ? shot.rangeFx : scaleBps(shot.rangeFx, FIRE_MODS.reachBps);
  const range = cappedPelletRangeFx(FIRE_MODS.tables!, FIRE_MODS.mask, FIRE_MODS.focused, stretched);
  if (range !== shot.rangeFx) {
    shot.rangeFx = range;
    shot.maxAgeTicks = maxInt(1, divTrunc(range, maxInt(1, speedFx)));
  }
}

/** Breach Cannon: one ×3 slug carrying the whole volley, straight ahead from the centre muzzle. */
function fireBreachSlug(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, tierDef: WeaponTierDef, dmgBps: number, extraPierce: number, ordnanceBreaker: boolean): void {
  const centre = tierDef.emitters[0]!;
  const prm = spreadParams(ctx.tables, FAMILY_FOCUS, 3);
  const range = breachSlugRangeFx(ctx.tables, centre);
  const maxAge = maxInt(1, divTrunc(range, maxInt(1, centre.speedFx)));
  const slug = spawnShotAt(
    ctx,
    p,
    p.x,
    p.y - centre.muzzleOffsetFx,
    ANGLE_UP,
    centre.speedFx,
    BREACH_SLUG_RADIUS_FX,
    scaleBps(scaleBps(tierTotalSub(tierDef), breachSlugDamageBps(ctx.tables)), dmgBps),
    (prm.pierceBonus ?? 1) + extraPierce,
    maxAge,
    range,
  );
  if (slug === null) return;
  slug.ordnanceBreaker = ordnanceBreaker;
  slug.armorPenBps = prm.armorPenBps ?? BPS_ONE;
  slug.bossPartPierce = BREACH_BOSS_PART_PIERCE;
  slug.shotClass = BREACH_SLUG_CLASS;
  slug.conditionBps = FIRE_MODS.moving;
}

/* ------------------------------------------------------------------ */
/* Per-tick card state                                                 */
/* ------------------------------------------------------------------ */

/** Plane speed this tick as a fraction (bps) of its full move speed (0 while not Alive). */
function planeSpeedBps(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): number {
  const plane = ctx.world.players[p.pilot];
  if (!plane.active || plane.status !== 'Alive') return 0;
  const speed = intSqrt(fxDistSq(plane.x - plane.prevX, plane.y - plane.prevY));
  const full = maxInt(1, ctx.tables.weaponPlanes[p.weaponId].moveSpeedFx);
  return divTrunc(minInt(speed, full) * BPS_ONE, full);
}

/** Slipstream Blades: ease the ring radius toward 22 px (still) → 64 px (full speed) and keep 6 blades up. */
function stepBlades(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, alive: boolean): void {
  const regs = p.overhaulRegs;
  const prm = spreadParams(ctx.tables, FAMILY_FLIGHT, 3);
  const minR = prm.orbitRadiusFx ?? 5_632;
  const maxR = prm.orbitRadiusMaxFx ?? minR;
  const target = minR + divTrunc((maxR - minR) * planeSpeedBps(ctx, p), BPS_ONE);
  const cur = regs[SPREAD_REG.BLADE_RADIUS]! > 0 ? regs[SPREAD_REG.BLADE_RADIUS]! : minR;
  const step = divTrunc(target - cur, 4);
  regs[SPREAD_REG.BLADE_RADIUS] = step === 0 ? target : cur + step;
  if (!alive) {
    // A downed pilot drops the ring; it re-forms on respawn.
    for (const s of ctx.world.pools.playerShots) {
      const b = s as V07ShotSlotView;
      if (b.active && b.pilot === p.pilot && b.shotBehavior === SHOT_BEHAVIOR.ORBIT) b.active = false;
    }
    return;
  }
  const cap = minInt(prm.orbitCap ?? 6, 6);
  for (let n = countPilotOrbiters(ctx, p.pilot); n < cap; n++) {
    // Blades carry 0 shot damage: the shared orbit stepper only moves them and cuts ordnance; `hitBladeAir` hits air.
    const blade = spawnOrbiter(ctx, p, regs[SPREAD_REG.BLADE_RADIUS]!, prm.orbitAngVelAng ?? 12, 0, BLADE_LIFETIME_TICKS, prm.cutsOrdnance === true, BLADE_ORBITER_KIND);
    if (blade === null) break;
    blade.x = p.x + fxMul(fxCos(blade.orbitAngleAng), regs[SPREAD_REG.BLADE_RADIUS]!);
    blade.y = p.y + fxMul(fxSin(blade.orbitAngleAng), regs[SPREAD_REG.BLADE_RADIUS]!);
    blade.prevX = blade.x;
    blade.prevY = blade.y;
  }
}

/** Slipstream Blades: each blade hits stage air it touches for 50% (still) → 100% (full speed) of the tier volley. */
function hitBladeAir(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const prm = spreadParams(ctx.tables, FAMILY_FLIGHT, 3);
  const tierDef = getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel);
  const base = scaleBps(tierTotalSub(tierDef), prm.nearDamageBps ?? 5_000);
  const dmg = scaleBps(base, BPS_ONE + planeSpeedBps(ctx, p));
  const rearm = ctx.world.tick % BLADE_REARM_TICKS === 0;
  for (const s of ctx.world.pools.playerShots) {
    const blade = s as V07ShotSlotView;
    if (!blade.active || blade.pilot !== p.pilot || blade.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
    if (rearm) blade.hitUids.length = 0;
    for (const e of ctx.world.pools.enemies) {
      if (!isStageAir(e) || !e.shutterOpen || blade.hitUids.includes(e.uid)) continue;
      if (!fxWithinRadius(blade.x, blade.y, e.x, e.y, blade.radiusFx + e.radiusFx)) continue;
      if (ctx.damageEnemy(p, e, dmg, 'shot') <= 0) continue;
      pushHitUidRing(blade, e.uid);
    }
  }
}

/** Flak Puffs: plant (or refresh within the puff radius) a puff; a 5th puff replaces the one closest to expiry. */
function plantPuff(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, x: number, y: number): void {
  const regs = p.overhaulRegs;
  const prm = spreadParams(ctx.tables, FAMILY_ROLE, 2);
  const ticks = prm.anchorTicks ?? 90;
  const mergeR = prm.anchorRadiusFx ?? 6_144;
  const cap = clampInt(prm.anchorCap ?? SPREAD_REG.PUFF_COUNT, 1, SPREAD_REG.PUFF_COUNT);
  let slot = -1;
  for (let i = 0; i < cap; i++) {
    const v = regs[SPREAD_REG.PUFF0 + i]!;
    if (v !== 0 && fxWithinRadius(packedXFx(v), packedYFx(v), x, y, mergeR)) {
      slot = i;
      break;
    }
    if (slot < 0 || packedTicks(v) < packedTicks(regs[SPREAD_REG.PUFF0 + slot]!)) slot = i;
  }
  regs[SPREAD_REG.PUFF0 + slot] = packPos(ticks, x, y);
}

/**
 * Flak Screen: every enemy ordnance round with one of `p`'s unspent pellets inside 24 px is cut; that pellet airbursts,
 * blasts stage air within 24 px (Flak Puffs: and leaves a puff), is marked spent and flies on to its full reach. The
 * Breach slug is not a pellet: it never airbursts.
 */
function stepFlakScreen(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, rankRole: number, volleySub: number): void {
  const prm = spreadParams(ctx.tables, FAMILY_ROLE, 1);
  const triggerR = prm.fuseTriggerRadiusFx ?? 0;
  const blastR = prm.splashRadiusFx ?? triggerR;
  const blast = scaleBps(volleySub, prm.nearDamageBps ?? 0);
  const shots = ctx.world.pools.playerShots;
  for (const b of ctx.world.pools.enemyBullets) {
    if (!b.active || b.ordnanceKind === 'none') continue;
    for (const s of shots) {
      const pellet = s as V07ShotSlotView;
      if (!isOwnPellet(pellet, p.pilot) || pellet.shotClass === BREACH_SLUG_CLASS) continue;
      if (pellet.fuseTicksRemaining === FLAK_BURST_SPENT) continue;
      if (!fxWithinRadius(pellet.x, pellet.y, b.x, b.y, triggerR + b.radiusFx)) continue;
      const bx = b.x;
      const by = b.y;
      if (!ctx.cutOrdnance(p, b)) break;
      pellet.fuseTicksRemaining = FLAK_BURST_SPENT;
      ctx.emitProc(p, 'flak_burst', bx, by);
      if (blast > 0) ctx.damageSegment(p, bx, by, bx, by, blastR, blast, SEGMENT_FLAG.AIR);
      if (rankRole >= 2) plantPuff(ctx, p, bx, by);
      break;
    }
  }
}

/** Burns every stage air unit within `r` of the horizontal span `x0..x1` at row `y` (a point when `x0 === x1`). */
function burnAirInSpan(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, x0: number, x1: number, y: number, r: number, dps: number, ticks: number): void {
  if (dps <= 0 || ticks <= 0) return;
  for (const e of ctx.world.pools.enemies) {
    if (!isStageAir(e) || !e.shutterOpen) continue;
    const reach = r + e.radiusFx;
    const dx = e.x < x0 ? x0 - e.x : e.x > x1 ? e.x - x1 : 0;
    const dy = absInt(e.y - y);
    if (dy > reach || dx > reach || dx * dx + dy * dy > reach * reach) continue;
    ctx.applyBurn(e, p.pilot, dps, ticks);
  }
}

/** Flak Puffs: count down, slow enemy bullets inside to 50% and burn air passing through. */
function stepPuffs(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, volleySub: number): void {
  const regs = p.overhaulRegs;
  const prm = spreadParams(ctx.tables, FAMILY_ROLE, 2);
  const radius = prm.anchorRadiusFx ?? 6_144;
  const dps = scaleBps(volleySub, prm.nearDamageBps ?? 0);
  const burnTicks = prm.burnTicks ?? 60;
  for (let i = 0; i < SPREAD_REG.PUFF_COUNT; i++) {
    const v = regs[SPREAD_REG.PUFF0 + i]!;
    if (v === 0) continue;
    regs[SPREAD_REG.PUFF0 + i] = withTicks(v, packedTicks(v) - 1);
    const x = packedXFx(v);
    const y = packedYFx(v);
    pushSlowField(ctx.world, SLOW_FIELD_KIND.CIRCLE, x, y, x, y, radius, prm.slowScaleBps ?? BPS_ONE, p.pilot);
    burnAirInSpan(ctx, p, x, x, y, radius, dps, burnTicks);
  }
}

/**
 * Flak Curtain plant tick of a pellet: the tick its flight crosses the curtain range (`trunc(192 px / speed)`), or its
 * last tick when it fizzles sooner (a choked pellet). The pellet keeps flying after it plants.
 */
function curtainPlantAge(pellet: V07ShotSlotView, curtainRangeFx: number): number {
  const speed = maxInt(1, intSqrt(fxDistSq(pellet.vx, pellet.vy)));
  return minInt(pellet.maxAgeTicks, maxInt(1, divTrunc(curtainRangeFx, speed)));
}

/** Flak Curtain: own pellets crossing 192 px of flight (or ending sooner) plant, then for 8 ticks widen, the flak line. */
function seedCurtain(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const regs = p.overhaulRegs;
  const prm = spreadParams(ctx.tables, FAMILY_ROLE, 3);
  const life = prm.durationTicks ?? 120;
  const range = prm.rangeFx ?? 49_152;
  for (const s of ctx.world.pools.playerShots) {
    const pellet = s as V07ShotSlotView;
    if (!isOwnPellet(pellet, p.pilot) || pellet.shotClass === BREACH_SLUG_CLASS) continue;
    if (pellet.ageTicks !== curtainPlantAge(pellet, range)) continue;
    const v = regs[SPREAD_REG.CURTAIN]!;
    const ticks = packedTicks(v);
    if (ticks === 0) {
      regs[SPREAD_REG.CURTAIN] = packPos(life, pellet.x, pellet.y);
      regs[SPREAD_REG.CURTAIN_X1] = clampInt(pellet.x >> 8, 0, PACK_PX_MASK);
    } else if (ticks > life - CURTAIN_FORM_TICKS && absInt(pellet.y - packedYFx(v)) <= CURTAIN_ROW_SNAP_FX) {
      const xPx = clampInt(pellet.x >> 8, 0, PACK_PX_MASK);
      if (xPx < (v & PACK_PX_MASK)) regs[SPREAD_REG.CURTAIN] = (v & ~PACK_PX_MASK) | xPx;
      if (xPx > regs[SPREAD_REG.CURTAIN_X1]!) regs[SPREAD_REG.CURTAIN_X1] = xPx;
    }
  }
}

/** Curtain span (Fx) into `CURTAIN_SPAN` (`x0`, `x1`, `y`) from the registers. */
const CURTAIN_SPAN = { x0: 0, x1: 0, y: 0 };

function curtainSpan(regs: readonly number[]): void {
  const v = regs[SPREAD_REG.CURTAIN]!;
  CURTAIN_SPAN.y = packedYFx(v);
  CURTAIN_SPAN.x0 = packedXFx(v) - CURTAIN_PAD_FX;
  CURTAIN_SPAN.x1 = regs[SPREAD_REG.CURTAIN_X1]! * FX_PER_PX + (FX_PER_PX >> 1) + CURTAIN_PAD_FX;
}

/**
 * Flak Curtain: count down; the line cuts ordnance, slows enemy bullets to 40% and burns air along it, and (while the
 * Shrike is Alive) marks every partner shot crossing it upward. The mark only pays out on stage foes, at hit time
 * (`partnerHitDamageSub`): the partner's boss damage stays its own calibrated share, even after a boss spawns.
 */
function stepCurtain(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, volleySub: number): void {
  const regs = p.overhaulRegs;
  const v = regs[SPREAD_REG.CURTAIN]!;
  if (v === 0) return;
  regs[SPREAD_REG.CURTAIN] = withTicks(v, packedTicks(v) - 1);
  const prm = spreadParams(ctx.tables, FAMILY_ROLE, 3);
  const half = prm.linkWidthFx ?? 4_096;
  curtainSpan(regs);
  const { x0, x1, y } = CURTAIN_SPAN;
  ctx.damageSegment(p, x0, y, x1, y, half, 0, SEGMENT_FLAG.ORDNANCE);
  pushSlowField(ctx.world, SLOW_FIELD_KIND.SEGMENT, x0, y, x1, y, half, prm.slowScaleBps ?? BPS_ONE, p.pilot);
  const puffs = spreadParams(ctx.tables, FAMILY_ROLE, 2);
  burnAirInSpan(ctx, p, x0, x1, y, half, scaleBps(volleySub, puffs.nearDamageBps ?? 0), prm.burnTicks ?? 60);
  if (ctx.world.players[p.pilot].status !== 'Alive') return;
  for (const s of ctx.world.pools.playerShots) {
    const shot = s as V07ShotSlotView;
    if (!shot.active || shot.pilot === p.pilot || shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD || shot.isInterceptor) continue;
    if (shot.orbitCenterPilot === CURTAIN_BOOSTED_MARK) continue;
    if (shot.prevY <= y || shot.y > y || shot.x < x0 || shot.x > x1) continue;
    shot.orbitCenterPilot = CURTAIN_BOOSTED_MARK;
  }
}

/* ------------------------------------------------------------------ */
/* Boss expectation & condition                                        */
/* ------------------------------------------------------------------ */

/**
 * Wall-Bank return lanes of a pellet leaving (`x0`, `y0`) along `angleAng` with `lifeTicks` of flight: each ricochet
 * clamps it to the wall margin on the tick after its centre crosses it and mirrors `vx`; true when a post-bounce lane
 * (up to `bounces`) lands on `geo`.
 */
function bounceLaneHits(x0: number, y0: number, angleAng: number, em: ProjectileEmitterDef, lifeTicks: number, bounces: number, geo: BossHitGeometry): boolean {
  let x = x0;
  let y = y0;
  let ang = angleAng;
  let life = lifeTicks;
  for (let b = 0; b < bounces; b++) {
    const vx = fxMul(fxCos(ang), em.speedFx);
    if (vx === 0) return false;
    const wall = vx > 0 ? PLAYFIELD_W_FX - WALL_BANK_MARGIN_FX : WALL_BANK_MARGIN_FX;
    const gap = vx > 0 ? wall - x : x - wall;
    if (gap <= 0) return false;
    const speed = absInt(vx);
    const crossTicks = divTrunc(gap + speed - 1, speed);
    if (crossTicks >= life) return false;
    y += crossTicks * fxMul(fxSin(ang), em.speedFx);
    if (y < 0) return false;
    x = wall;
    ang = (512 - ang) & ANGLE_MASK;
    life -= crossTicks;
    if (laneHitsTarget(x, y, ang, em.hitboxRadiusFx, life * em.speedFx, geo)) return true;
  }
  return false;
}

/**
 * Fan expectation: the (choked) cone with the Choke fizzle, the Kinetic Fan lean of an unfocused volley (`leanAng`, the
 * volley's stamp) and the Wall-Bank return lanes.
 */
function cardFanExpectation(tables: V07WeaponTables, tierDef: WeaponTierDef, mask: number, focused: boolean, geo: BossHitGeometry, leanAng: number): number {
  const choked = focused && ownedRank(mask, FAMILY_FOCUS) >= 1;
  const skew = focused || ownedRank(mask, FAMILY_FLIGHT) < 1 ? 0 : leanAng;
  const coneBps = choked ? chokeConeBps(tables, tierDef) : BPS_ONE;
  const bounces = ownedRank(mask, FAMILY_FLIGHT) >= 2 ? (spreadParams(tables, FAMILY_FLIGHT, 2).wallBounces ?? 0) : 0;
  let e = 0;
  for (const em of tierDef.emitters) {
    const spreadAng = scaleBps(em.spreadAng, coneBps);
    const range = cappedPelletRangeFx(tables, mask, focused, em.rangeFx);
    const lifeTicks = maxInt(1, divTrunc(range, maxInt(1, em.speedFx)));
    const reach = laneCenterReachFx(range, em.speedFx, 0, em.hitboxRadiusFx);
    const x0 = geo.cx + (em.offsetXFx ?? 0);
    const y0 = geo.cy - em.muzzleOffsetFx;
    for (let i = 0; i < em.count; i++) {
      const offset = fanOffset(spreadAng, em.count, i);
      const ang = (ANGLE_UP + offset + kineticLeanAng(tierDef, offset, skew)) & ANGLE_MASK;
      if (laneHitsTarget(x0, y0, ang, em.hitboxRadiusFx, reach, geo)) e += em.damageSub * BPS_ONE;
      else if (bounces > 0 && bounceLaneHits(x0, y0, ang, em, lifeTicks, bounces, geo)) e += em.damageSub * BPS_ONE;
    }
  }
  return e;
}

/** The Breach slug's whole per-volley damage (`× BPS_ONE`): ×3 of the tier volley. */
function breachSlugVolleySub(tables: V07WeaponTables, tierDef: WeaponTierDef): number {
  return scaleBps(tierTotalSub(tierDef), breachSlugDamageBps(tables)) * BPS_ONE;
}

/**
 * Geometric Breach slug expectation (−1 when the slug would not fire at this part alone): the ×3 slug on the
 * straight-ahead lane in breach range. A real slug hit never comes here (see `bossVolleyExpectation`).
 */
function breachSlugExpectation(tables: V07WeaponTables, tierDef: WeaponTierDef, geo: BossHitGeometry): number {
  if (geo.ty >= geo.cy || !fxWithinRadius(geo.cx, geo.cy, geo.tx, geo.ty, breachRangeFx(tables) + geo.tr)) return -1;
  const centre = tierDef.emitters[0]!;
  const reach = laneCenterReachFx(breachSlugRangeFx(tables, centre), centre.speedFx, 0, BREACH_SLUG_RADIUS_FX);
  if (!laneHitsTarget(geo.cx, geo.cy - centre.muzzleOffsetFx, ANGLE_UP, BREACH_SLUG_RADIUS_FX, reach, geo)) return 0;
  return breachSlugVolleySub(tables, tierDef);
}

/** Declared condition swing (`Σ peak − Σ floor`, bps) of the owned ranks of `family`. */
function familySwingBps(tables: V07WeaponTables, mask: number, family: number): number {
  let swing = 0;
  for (let r = 1; r <= ownedRank(mask, family); r++) {
    swing += cardBossPeakDeltaBps(tables, 'wpn_spread', family, r) - cardBossFloorDeltaBps(tables, 'wpn_spread', family, r);
  }
  return maxInt(0, swing);
}

/** Distance from the shot's origin to the target's hull (0 inside it). */
function hullDistFx(shot: V07ShotSlotView, e: EnemySlot): number {
  return maxInt(0, fxHypot(e.x - shot.originX, e.y - shot.originY) - e.radiusFx);
}

/**
 * BUCKSHOT condition: a focused hit near the part's hull. Pellets: full within Choke's 64 px edge, tapering to 0 at its
 * 120 px outer edge (balance-v5 ramp). The Breach slug: full within its 96 px trigger.
 */
function buckshotConditionBps(tables: V07WeaponTables, shot: V07ShotSlotView, e: EnemySlot): number {
  if (!shot.firedFocused) return 0;
  if (shot.shotClass === BREACH_SLUG_CLASS) {
    return fxWithinRadius(shot.originX, shot.originY, e.x, e.y, breachRangeFx(tables) + e.radiusFx) ? BPS_ONE : 0;
  }
  return closeRampConditionBps(hullDistFx(shot, e), spreadParams(tables, FAMILY_FOCUS, 1));
}

/** FLAK condition: the part's hull within the Flak Curtain near range of the shot origin. */
function flakConditionBps(tables: V07WeaponTables, shot: V07ShotSlotView, e: EnemySlot): number {
  const range = ownedRank(shot.upgradeMask, FAMILY_ROLE) >= 3 ? (spreadParams(tables, FAMILY_ROLE, 3).nearRangeFx ?? FLAK_NEAR_FALLBACK_FX) : FLAK_NEAR_FALLBACK_FX;
  return fxWithinRadius(shot.originX, shot.originY, e.x, e.y, range + e.radiusFx) ? BPS_ONE : 0;
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export const SPREAD_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    resolveVolleyRanks(volley, p.upgradeMask);
    if (p.focused && volley.rank0 >= 1) volley.coneBps = chokeConeBps(tables, tierDef);
    if (volley.rank1 >= 2) volley.wallBounces = spreadParams(tables, FAMILY_FLIGHT, 2).wallBounces ?? 0;
    if (!p.focused && volley.rank1 >= 1 && p.overhaulRegs[SPREAD_REG.CLIMBING] === 1) {
      volley.speedBps = spreadParams(tables, FAMILY_FLIGHT, 1).reachBps ?? BPS_ONE;
    }
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    SPREAD_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    FIRE_MODS.moving = p.stillTicks === 0 ? BPS_ONE : 0;
    if (p.focused && volley.rank0 >= 3) {
      if (breachTargetAhead(ctx.world, p.x, p.y, breachRangeFx(ctx.tables)) !== null) {
        fireBreachSlug(ctx, p, tierDef, params.dmgBps, params.extraPierce, params.ordnanceBreaker);
        return;
      }
    }
    FIRE_MODS.tables = ctx.tables;
    FIRE_MODS.tier = tierDef;
    FIRE_MODS.mask = p.upgradeMask;
    FIRE_MODS.focused = p.focused;
    FIRE_MODS.skewAng = 0;
    FIRE_MODS.reachBps = volley.speedBps;
    if (!p.focused && volley.rank1 >= 1) {
      FIRE_MODS.skewAng = divTrunc(p.steerBps * (spreadParams(ctx.tables, FAMILY_FLIGHT, 1).steerMaxAng ?? 0), BPS_ONE);
    }
    emitTierVolley(ctx, p, tierDef, params, volley, tagPellet);
    FIRE_MODS.skewAng = 0;
    FIRE_MODS.reachBps = BPS_ONE;
    FIRE_MODS.tables = null;
    FIRE_MODS.tier = null;
  },

  onShotHit(ctx, p, shot, enemy) {
    // Overpressure: focused hits (choked pellets and the Breach slug) within 64 px of the target's hull JAM it (boss
    // parts by the JAM rule; cores never) and shove stage air along the flight, 12 px per full volley (a slug is one).
    if (!shot.firedFocused || !isPrimary(shot)) return;
    if (ownedRank(shot.upgradeMask, FAMILY_FOCUS) < 2) return;
    const prm = spreadParams(ctx.tables, FAMILY_FOCUS, 2);
    if (!fxWithinRadius(shot.originX, shot.originY, enemy.x, enemy.y, (prm.closeRangeFx ?? 0) + enemy.radiusFx)) return;
    ctx.jamEnemy(p, enemy, prm.jamTicks ?? 0, prm.jamScaleBps ?? 0);
    if (!isStageAir(enemy) || enemy.isMiniBoss || enemy.parentEnemyUid >= 0 || enemy.hpSub <= 0) return;
    const volleySub = tierTotalSub(getWeaponTier(ctx.tables.weapons[shot.weaponId], shot.weaponLevel));
    const shove = divTrunc(OVERPRESSURE_SHOVE_FX * minInt(shot.damageSub, volleySub), maxInt(1, volleySub));
    const dy = fxMul(fxSin(shot.angleAng), shove);
    if (enemy.y + dy < SHOVE_MIN_Y_FX) return;
    enemy.x = clampInt(enemy.x + fxMul(fxCos(shot.angleAng), shove), 0, PLAYFIELD_W_FX);
    enemy.y += dy;
  },

  onShotKill() {
    // No spread card keys off kills.
  },

  onFuseTrigger() {
    // Spread tags no fuses (Flak Screen airbursts run in `stepPilot`).
    return true;
  },

  onAnchorPulse() {
    // Spread plants no anchors (Flak Puffs and the Curtain live in the pilot registers).
  },

  stepOrbiters(ctx, p) {
    const blades = ownedRank(p.upgradeMask, FAMILY_FLIGHT) >= 3;
    syncOrStepPilotOrbiters(ctx, p, null, blades ? p.overhaulRegs[SPREAD_REG.BLADE_RADIUS]! : 0);
    if (blades) hitBladeAir(ctx, p);
  },

  stepPilot(ctx, p) {
    const mask = p.upgradeMask;
    if (mask === 0) return;
    const plane = ctx.world.players[p.pilot];
    const alive = plane.active && plane.status === 'Alive';
    const rankFlight = ownedRank(mask, FAMILY_FLIGHT);
    const rankRole = ownedRank(mask, FAMILY_ROLE);
    if (rankFlight >= 1) p.overhaulRegs[SPREAD_REG.CLIMBING] = alive && plane.y < plane.prevY ? 1 : 0;
    if (rankFlight >= 3) stepBlades(ctx, p, alive);
    if (rankRole === 0) return;
    // A downed pilot's planted Flak (puffs, curtain) stops like its orbiters and anchors (W8d).
    const fights = plane.active && (plane.status === 'Alive' || plane.status === 'PendingDeathbomb');
    if (!fights) {
      for (let i = 0; i < SPREAD_REG.PUFF_COUNT; i++) p.overhaulRegs[SPREAD_REG.PUFF0 + i] = 0;
      p.overhaulRegs[SPREAD_REG.CURTAIN] = 0;
    }
    const volleySub = tierTotalSub(getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel));
    // The curtain claims its slow field before the puffs (8 shared slots).
    if (rankRole >= 3) {
      if (fights) seedCurtain(ctx, p);
      stepCurtain(ctx, p, volleySub);
    }
    stepFlakScreen(ctx, p, rankRole, volleySub);
    if (rankRole >= 2) stepPuffs(ctx, p, volleySub);
  },

  onGraze() {
    // No spread card keys off grazes.
  },

  onBomb() {
    // No spread card keys off bombs.
  },

  hitDamageSub(ctx, _p, shot, e, dmgSub) {
    // Stage enemies only: boss parts take the declared floor → peak target through the shared calibration.
    if (e.bossPartId !== null || !isPrimary(shot) || shot.shotClass === BREACH_SLUG_CLASS) return dmgSub;
    const mask = shot.upgradeMask;
    const tables = ctx.tables;
    const r0 = ownedRank(mask, FAMILY_FOCUS);
    const r1 = ownedRank(mask, FAMILY_FLIGHT);
    let dmg = dmgSub;
    if (shot.firedFocused && r0 >= 1) {
      dmg = scaleBps(dmg, closeRampDamageBps(hullDistFx(shot, e), spreadParams(tables, FAMILY_FOCUS, 1)));
    }
    if (r1 >= 2) {
      const prm = spreadParams(tables, FAMILY_FLIGHT, 2);
      const banked = (prm.wallBounces ?? 0) - shot.ricochetRemaining;
      if (banked > 0) dmg = scaleBps(dmg, BPS_ONE + banked * ((prm.bounceDamageBps ?? BPS_ONE) - BPS_ONE));
    }
    return dmg;
  },

  partnerHitDamageSub(ctx, owner, shot, e, dmgSub) {
    // Flak Curtain: a partner shot that crossed your line deals +30% — to stage foes only (every partner bonus is: the
    // partner's boss damage is its own calibrated share), and only while you are Alive to hold the line.
    if (e.bossPartId !== null || shot.orbitCenterPilot !== CURTAIN_BOOSTED_MARK || shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD) return dmgSub;
    if (ctx.world.players[owner.pilot].status !== 'Alive' || ownedRank(owner.upgradeMask, FAMILY_ROLE) < 3) return dmgSub;
    return scaleBps(dmgSub, spreadParams(ctx.tables, FAMILY_ROLE, 3).nearDamageBps ?? BPS_ONE);
  },

  bossConditionBps(ctx, _p, shot, e) {
    // Only pellets and the slug reach boss parts; anything else sits at the peak.
    if (!isPrimary(shot)) return BPS_ONE;
    const tables = ctx.tables;
    const mask = shot.upgradeMask;
    const sw0 = familySwingBps(tables, mask, FAMILY_FOCUS);
    const sw1 = familySwingBps(tables, mask, FAMILY_FLIGHT);
    const sw2 = familySwingBps(tables, mask, FAMILY_ROLE);
    const total = sw0 + sw1 + sw2;
    if (total <= 0) return BPS_ONE;
    let level = sw1 * clampInt(shot.conditionBps, 0, BPS_ONE);
    if (sw0 > 0) level += sw0 * buckshotConditionBps(tables, shot, e);
    if (sw2 > 0) level += sw2 * flakConditionBps(tables, shot, e);
    return divTrunc(level, total);
  },

  bossVolleyVariant(shot) {
    // The Kinetic Fan lean stamp (signed Ang, 0 = none); ORBIT blades use `orbitAngleAng` for their orbit angle.
    return shot.shotBehavior === SHOT_BEHAVIOR.ORBIT ? 0 : shot.orbitAngleAng;
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo, focused, shotClass, leanAng) {
    if (mask === 0) return fanVolleyExpectation(tierDef, BPS_ONE, BPS_ONE, 0, geo);
    if (focused && ownedRank(mask, FAMILY_FOCUS) >= 3) {
      // A real hit models the volley that flew: whatever triggered it (this part or a stage add within 96 px), a slug
      // hit is the whole ×3 slug and a pellet hit is the choked fan. Geometric queries pick by this part's range.
      if (shotClass === BREACH_SLUG_CLASS) return breachSlugVolleySub(tables, tierDef);
      if (shotClass === undefined) {
        const slug = breachSlugExpectation(tables, tierDef, geo);
        if (slug >= 0) return slug;
      }
    }
    return cardFanExpectation(tables, tierDef, mask, focused, geo, leanAng ?? 0);
  },
};
