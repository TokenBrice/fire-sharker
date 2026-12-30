/**
 * Fire Sharker v0.7 — Zero-GC Overhaul primitives shared across all 5 weapons (IMPLEMENTATION_PLAN_V0.7
 * §2.2 "Council-Hardened Primitive & Lv 1–2 Rules" / §3.1, Phase 1 Wave 1.2 Seat 1B).
 *
 *   N1 `FUSE`   — `stepFuseShot` / `triggerFusePayload` (`fuseMode` bitmask, `genDepth ≤ 1`,
 *                 trigger-before-free, `spawnedTick` same-tick child isolation, per-pilot sub-shot caps).
 *   N2 `ANCHOR` — `plantOrRefreshAnchor` / `stepPlantedAnchor` (cap ≤ 4/pilot, 16 px merge-refresh,
 *                 oldest-anchor recycling, air + ground non-boss pulses, on-screen Y clamp).
 *   N3 `ORBIT`  — `syncOrStepPilotOrbiters` (single movement owner, Angle1024 LUT orbit, cap ≤ 6/pilot,
 *                 ordnance cut + non-boss hits, 0 standard-bullet erasure, `hitUids` ring ≤ 8).
 *   Boss rail   — `applyOverhaulBossBudget` (`OVERHAUL_BOSS_BUDGET_BPS` over an exact 60-tick window).
 *   Refit v2    — the generic live-context helpers both contexts delegate to (`jamEnemy` / `markEnemy` /
 *                 `reflectOrdnance` / `damageSegment` / `findEnemyNear` / `nearestOrdnanceToAnyPilot`) and the
 *                 orbit-centre (`orbitCenterPilot`) / per-tick radius override of `syncOrStepPilotOrbiters`.
 *
 * Also hosts the base tier volley emitter every handler reuses (`emitTierVolley`), the standalone
 * zero-GC `V07ShotEmitterContext` implementation used by the dark module + tests, and the
 * `tierTotalDmgSub`-normalized bonus projectile helpers.
 *
 * Import DAG inside `weapons/`: behavior.ts → shared.ts → {spread,flame,beam,seeker,flamer}.ts → index.ts.
 */
import {
  getWeaponTier,
  type ProjectileEmitterDef,
  type RangeFalloffDef,
  type WeaponDef,
  type WeaponId,
  type WeaponLevel,
  type WeaponTierDef,
} from '@content/types';
import type { OverhaulParams } from '@content/weaponUpgrades';
import {
  BPS_ONE,
  CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS,
  CHAKRAM_TEMPO_DMG_PER_STACK_BPS,
  CHAKRAM_TEMPO_MAX_STACKS,
  CHAKRAM_TEMPO_STACKS_REG,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  TICK_HZ,
} from '@sim/constants';
import {
  ANGLE_UP,
  absInt,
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
import { pushEvent } from '@sim/state/events';
import { allocPlayerShot, enemyIntangible, nextLiveBullet, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { isMarkedBy, jamEnemy, markEnemy } from '../overhaulCore';
import {
  cardBossFloorDeltaBps,
  cardBossPeakDeltaBps,
  weaponBossTargetCeilingBps,
  ANCHOR_SCREEN_MARGIN_FX,
  ANCHOR_STATE,
  FUSE_MODE,
  FUSE_PAYLOAD,
  MAX_ANCHORS_PER_PILOT,
  MAX_FUSE_GEN_DEPTH,
  MAX_ORBITERS_PER_PILOT,
  MAX_SHOT_HIT_UIDS,
  ORBITER_HARD_CEILING,
  SEGMENT_FLAG,
  SHOT_BEHAVIOR,
  VOLLEY_FLAG,
  ownedRank,
  resetOverhaulVolley,
  resolveVolleyRanks,
  type BossHitGeometry,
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

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/** Exact boss DPS window (1 s). `bossDpsWindowStartTick = -1` marks "no window yet". */
export const BOSS_DPS_WINDOW_TICKS = 60;
/** Runtime safety rail on total Overhaul boss-DPS scaling (`1.75×`, D-076; value-level twin of `@content/weaponUpgrades`). */
export const OVERHAUL_BOSS_BUDGET_BPS = 17_500;
/**
 * D-077 boss band `[1.00×, 1.60×]` (value-level twins of `@content/weaponUpgrades`): every build boss target is clamped
 * inside it before the weapon's own `bossTargetCeilingBps` applies.
 */
export const OVERHAUL_BOSS_TARGET_MIN_BPS = 10_000;
export const OVERHAUL_BOSS_TARGET_MAX_BPS = 16_000;

/** Non-boss potency of Overhaul area effects, as a fraction of the triggering hit / volley SubHp. */
export const SPLASH_DAMAGE_BPS = 2_500;
export const SHARD_DAMAGE_BPS = 2_500;
export const SPLIT_CHILD_DAMAGE_BPS = 5_000;
export const ORBIT_HIT_DAMAGE_BPS = 1_000;
export const ANCHOR_PULSE_DAMAGE_BPS = 1_500;
export const ARC_NONBOSS_HOP_BPS = 1_500;
export const TESLA_BOLT_BPS = 300;

/** RICOCHET wall-bank margin (4 px) handled by the v0.6 ricochet reflection in `weapons.ts`. */
export const WALL_BANK_MARGIN_FX = 1_024;
/** Shard / spark lifetime (ticks). */
export const SHARD_MAX_AGE_TICKS = 24;
const SHARD_RADIUS_FX = 512;
const ANGLE_MASK = 1023;
const PROC_KEYS = 8;

/* ------------------------------------------------------------------ */
/* Shot field helpers                                                  */
/* ------------------------------------------------------------------ */

/** Stamps the owner mask and spawn tick on a freshly claimed slot (pool defaults already zero every other extension field). */
export function initV07ShotFields(shot: V07ShotSlotView, tick: number, upgradeMask: number): void {
  shot.upgradeMask = upgradeMask;
  shot.conditionBps = 0;
  shot.genDepth = 0;
  shot.isInterceptor = false;
  shot.shotBehavior = SHOT_BEHAVIOR.STANDARD;
  shot.fuseMode = FUSE_MODE.NONE;
  shot.fuseTicksRemaining = 0;
  shot.fuseTriggerRadiusFx = 0;
  shot.fusePayloadKind = FUSE_PAYLOAD.NONE;
  shot.anchorState = ANCHOR_STATE.FLYING;
  shot.anchorTicksRemaining = 0;
  shot.anchorPulseInterval = 0;
  shot.anchorPulseTimer = 0;
  shot.anchorRadiusFx = 0;
  shot.orbitRadiusFx = 0;
  shot.orbitAngleAng = 0;
  shot.orbitAngVelAng = 0;
  shot.spawnedTick = tick;
  shot.firedFocused = false;
  shot.orbitCenterPilot = -1;
  shot.coreArmorBypass = false;
  shot.bossPartPierce = 0;
  shot.returnPhase = 0;
  shot.apexTicks = 0;
}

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
/* Cadence & boss DPS rail                                             */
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

export function tierTotalDmgSub(tier: WeaponTierDef): number {
  let perVolley = 0;
  for (const em of tier.emitters) perVolley += em.damageSub * em.count;
  return perVolley;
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

/** Emitted SubHp/s of the base weapon tier (Σ damageSub × count × 60 / cooldownTicks). */
export function baseWeaponDpsSub(weaponDef: WeaponDef, level: WeaponLevel): number {
  const tier = getWeaponTier(weaponDef, level);
  return divTrunc(tierTotalDmgSub(tier) * TICK_HZ, maxInt(1, tier.cooldownTicks));
}

/**
 * Per-window boss damage budget for `p` (live bare emitted DPS × `OVERHAUL_BOSS_BUDGET_BPS`).
 * For `wpn_chakram`, base Kinetic Tempo (`0..5` stacks) scales bare live DPS itself, so the 1.75× Overhaul rail
 * tracks bare live Tempo DPS identically at every stack level.
 */
export function bossBudgetSubPerWindow(tables: V07WeaponTables, p: V07PilotWeaponView): number {
  let base = baseWeaponDpsSub(tables.weapons[p.weaponId], p.weaponLevel);
  if (p.weaponId === 'wpn_chakram') {
    const stacks = clampInt(p.overhaulRegs[CHAKRAM_TEMPO_STACKS_REG] ?? 0, 0, CHAKRAM_TEMPO_MAX_STACKS);
    if (stacks > 0) {
      base = scaleBps(
        scaleBps(base, BPS_ONE + stacks * CHAKRAM_TEMPO_DMG_PER_STACK_BPS),
        BPS_ONE + stacks * CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS,
      );
    }
  }
  return scaleBps(base, OVERHAUL_BOSS_BUDGET_BPS);
}

/**
 * Clean 60-tick sliding bucket: a window opened at tick `T` covers exactly `T .. T + 59` and the next hit at
 * `T + 60` opens a fresh window (no 61-tick off-by-one like `combat.ts:408`'s `tick + 1` start stamp).
 * Returns the allowed damage (≤ `proposedDmgSub`) and accumulates it into the window.
 */
export function applyOverhaulBossBudget(
  p: V07PilotWeaponView,
  tick: number,
  budgetSubPerWindow: number,
  proposedDmgSub: number,
): number {
  if (proposedDmgSub <= 0) return 0;
  let start = p.bossDpsWindowStartTick;
  let used = p.bossDpsWindowDmgSub;
  if (start < 0 || tick - start >= BOSS_DPS_WINDOW_TICKS) {
    start = tick;
    used = 0;
    p.bossDpsWindowStartTick = start;
  }
  const allowed = minInt(proposedDmgSub, maxInt(0, budgetSubPerWindow - used));
  p.bossDpsWindowDmgSub = used + allowed;
  return allowed;
}

/* ------------------------------------------------------------------ */
/* Overhaul boss-DPS calibration (realized-base envelope)              */
/* ------------------------------------------------------------------ */

/** Vertical falloff for live hits and boss expectations. */
export function rangeFalloffDamageSub(falloff: RangeFalloffDef, damageSub: number, dyFx: number): number {
  const near = falloff.nearFx;
  const far = falloff.farFx;
  const span = far - near;
  if (dyFx <= near || span <= 0) return damageSub;
  const past = minInt(dyFx, far) - near;
  return scaleBps(damageSub, BPS_ONE - divTrunc((BPS_ONE - falloff.farBps) * past, span));
}

/** Nominal Angle1024 LUT direction length (`FX_ONE`). */
const BOSS_GEO_DIR_LEN = 256;
/**
 * Per-hit calibration never exceeds `4 × T` (guards analytic near-misses against wildly concentrated geometry); a
 * handler with an exact expectation may raise it (`bossHitScaleMaxTMult`).
 */
const BOSS_HIT_SCALE_MAX_T_MULT = 4;
/**
 * Fringe-of-reach fallback: when the analytic model calls the bare tier a miss (`E(0) = 0`) on a part the real volley
 * did hit, both expectations are re-taken on the part's hull widened by 4 px steps (up to 32 px) until both land, so
 * the build's fire-time costs and bonuses stay normalised instead of the target applying to the raw hit. A build-only
 * miss (`E(0) > 0 = E(mask)`) keeps the target as-is.
 */
const BOSS_FRINGE_PAD_FX = 1_024;
const BOSS_FRINGE_PAD_STEPS = 8;

/** Σ declared boss ΔDPS (bps) of every owned card of `mask`: the peak deltas when `peak`, else the floor deltas. */
function declaredBossDeltaSumBps(tables: V07WeaponTables, weaponId: WeaponId, mask: number, peak: boolean): number {
  let sum = 0;
  for (let family = 0; family < 3; family++) {
    const rank = ownedRank(mask, family);
    for (let r = 1; r <= rank; r++) {
      sum += peak ? cardBossPeakDeltaBps(tables, weaponId, family, r) : cardBossFloorDeltaBps(tables, weaponId, family, r);
    }
  }
  return sum;
}

/** Clamp of a build boss target into the D-076 band and under the weapon's `bossTargetCeilingBps`. */
function clampBossTargetBps(tables: V07WeaponTables, weaponId: WeaponId, targetBps: number): number {
  const ceiling = minInt(OVERHAUL_BOSS_TARGET_MAX_BPS, weaponBossTargetCeilingBps(tables, weaponId));
  return clampInt(targetBps, OVERHAUL_BOSS_TARGET_MIN_BPS, maxInt(OVERHAUL_BOSS_TARGET_MIN_BPS, ceiling));
}

/**
 * Peak boss multiplier of a mask (every card condition fully met): `BPS_ONE + Σ bossPeakDeltaBps`, clamped to
 * `[OVERHAUL_BOSS_TARGET_MIN_BPS, bossTargetCeilingBps]`. `mask = 0` is exactly `BPS_ONE`.
 */
export function overhaulBossPeakTargetBps(tables: V07WeaponTables, weaponId: WeaponId, mask: number): number {
  if (mask === 0) return BPS_ONE;
  return clampBossTargetBps(tables, weaponId, BPS_ONE + declaredBossDeltaSumBps(tables, weaponId, mask, true));
}

/**
 * Floor boss multiplier of a mask (every card condition unmet): the peak target less the declared condition swing
 * `Σ peak − Σ floor`, clamped like the peak. Where the ceiling clips the peak, the floor keeps its declared distance
 * below it (so `BPS_ONE + Σ bossFloorDeltaBps` whenever the peak is not clipped). `mask = 0` is exactly `BPS_ONE`.
 */
export function overhaulBossFloorTargetBps(tables: V07WeaponTables, weaponId: WeaponId, mask: number): number {
  if (mask === 0) return BPS_ONE;
  const swing = declaredBossDeltaSumBps(tables, weaponId, mask, true) - declaredBossDeltaSumBps(tables, weaponId, mask, false);
  return clampBossTargetBps(tables, weaponId, overhaulBossPeakTargetBps(tables, weaponId, mask) - swing);
}

/**
 * Honest single-target boss multiplier `T` of a mask at condition level `conditionBps` (`0` = floor, `10_000` = peak):
 * `floor + (peak − floor) × condition / 10_000` (the condition is clamped to `0..10_000`). `mask = 0` is exactly
 * `BPS_ONE` at every condition.
 */
export function overhaulBossTargetBps(tables: V07WeaponTables, weaponId: WeaponId, mask: number, conditionBps: number): number {
  const peak = overhaulBossPeakTargetBps(tables, weaponId, mask);
  const floor = overhaulBossFloorTargetBps(tables, weaponId, mask);
  return lerpBossTargetBps(floor, peak, conditionBps);
}

/**
 * Close-range ramp multiplier (bps) at distance `d` (balance-v5): `nearPeakBps` within `nearInnerFx`, linear to
 * `nearDamageBps` at `nearRangeFx`, linear to ×1.00 at `nearOuterFx`, ×1.00 beyond. A card without the ramp keys keeps
 * the plain step (`nearDamageBps` within `nearRangeFx`).
 */
export function closeRampDamageBps(d: number, prm: OverhaulParams): number {
  const edge = prm.nearRangeFx ?? 0;
  const atEdge = prm.nearDamageBps ?? BPS_ONE;
  const inner = minInt(prm.nearInnerFx ?? edge, edge);
  const peak = maxInt(prm.nearPeakBps ?? atEdge, atEdge);
  const outer = maxInt(prm.nearOuterFx ?? edge, edge);
  if (d <= inner) return peak;
  if (d <= edge) return peak - divTrunc((peak - atEdge) * (d - inner), edge - inner);
  if (d >= outer) return BPS_ONE;
  return atEdge - divTrunc((atEdge - BPS_ONE) * (d - edge), outer - edge);
}

/** Boss condition level (bps) of the same ramp: full within `nearRangeFx`, linear to 0 at `nearOuterFx`. */
export function closeRampConditionBps(d: number, prm: OverhaulParams): number {
  const edge = prm.nearRangeFx ?? 0;
  const outer = maxInt(prm.nearOuterFx ?? edge, edge);
  if (d <= edge) return BPS_ONE;
  if (d >= outer) return 0;
  return divTrunc((outer - d) * BPS_ONE, outer - edge);
}

function lerpBossTargetBps(floor: number, peak: number, conditionBps: number): number {
  if (floor === peak) return peak;
  return floor + divTrunc((peak - floor) * clampInt(conditionBps, 0, BPS_ONE), BPS_ONE);
}

/**
 * Condition level (bps, clamped to `0..10_000`) of `shot` striking boss part `e`: the handler's `bossConditionBps`
 * hook, or the fire-time stamp `shot.conditionBps` when the handler has none.
 */
export function overhaulBossConditionBps(
  ctx: V07ShotEmitterContext,
  handler: WeaponBehaviorHandler,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  e: EnemySlot,
): number {
  const level = handler.bossConditionBps === undefined ? shot.conditionBps : handler.bossConditionBps(ctx, p, shot, e);
  return clampInt(level, 0, BPS_ONE);
}

/**
 * Condition half of the Overhaul boss calibration (D-076). A calibrated boss hit realizes
 * `T(mask, condition) × E(0) / E(mask)` of its emitted damage, applied as two factors so the peak-state factor stays a
 * cacheable function of geometry: this one, `T(condition) / T(peak)`, right after `hitDamageSub` (before armor), and
 * `overhaulBossHitScaleBps` (`T(peak) × E(0) / E(mask)`) after armor. Returns `dmgSub` unchanged at the peak, and for
 * every mask whose floor equals its peak. `combat.ts` calls it for every non-Module shot with `upgradeMask !== 0` on a
 * boss part.
 */
export function overhaulBossConditionDamageSub(
  ctx: V07ShotEmitterContext,
  handler: WeaponBehaviorHandler,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  e: EnemySlot,
  dmgSub: number,
): number {
  const mask = shot.upgradeMask;
  if (mask === 0) return dmgSub;
  const tables = ctx.tables;
  const peak = overhaulBossPeakTargetBps(tables, shot.weaponId, mask);
  const floor = overhaulBossFloorTargetBps(tables, shot.weaponId, mask);
  if (floor === peak) return dmgSub;
  const level = lerpBossTargetBps(floor, peak, overhaulBossConditionBps(ctx, handler, p, shot, e));
  return level === peak ? dmgSub : divTrunc(dmgSub * level, peak);
}

/**
 * Center travel limit of a straight lane: `maxAgeTicks × speed` (the shot's last collision pass), pinned at
 * `hardRangeCapFx - radius` when a hard range cap applies (the plume's leading edge stops exactly at the cap).
 */
export function laneCenterReachFx(rangeFx: number, speedFx: number, hardRangeCapFx: number, radiusFx: number): number {
  const speed = maxInt(1, speedFx);
  const reach = maxInt(1, divTrunc(rangeFx, speed)) * speed;
  return hardRangeCapFx > 0 ? minInt(reach, maxInt(0, hardRangeCapFx - radiusFx)) : reach;
}

/**
 * Straight-lane analytic hit test against a static circle: the lane's center leaves (`x0`, `y0`) along
 * `angleAng` (Angle1024 LUT direction, exactly what `spawnShot` flies) and travels at most `centerReachFx`
 * (0 = unbounded). It lands when that swept segment passes within `laneRadiusFx + tr` of the target center.
 * All products stay below 2^53 for on-screen coordinates.
 */
export function laneHitsTarget(x0: number, y0: number, angleAng: number, laneRadiusFx: number, centerReachFx: number, geo: BossHitGeometry): boolean {
  const c = fxCos(angleAng);
  const s = fxSin(angleAng);
  const dx = geo.tx - x0;
  const dy = geo.ty - y0;
  const r = laneRadiusFx + geo.tr;
  const along = dx * c + dy * s;
  if (along <= -r * BOSS_GEO_DIR_LEN) return false;
  const norm2 = c * c + s * s;
  const cross = dx * s - dy * c;
  const r2n = r * r * norm2;
  if (cross * cross > r2n) return false;
  if (centerReachFx <= 0) return true;
  const dirLen = intSqrt(norm2);
  const over = along - centerReachFx * dirLen;
  return over <= 0 || over * over + cross * cross <= r2n;
}

/**
 * Fraction (bps) of a triangle-wave flamer sweep lane's volleys that land on the target, sampled on the live angle
 * lattice: one volley every `tierDef.cooldownTicks` of the `tierDef.sweepPeriodTicks` triangle, at exactly the offsets
 * `flamerSweepOffsetAng` fires (`[a0, a1 + arcBonusAng]` from `ANGLE_UP` toward the emitter's side, turned by
 * `leanAng`), each lattice point weighted by how often a whole cycle fires it. Each lane flies the live path from
 * (`x0`, `y0`): `maxAgeTicks` steps of the LUT velocity at the emitter's speed, swept against the target like the
 * collision pass (a unit-direction reach drifts ~1 px from it, which decides the edge angles at the fringe of reach).
 */
export function sweepLaneHitBps(
  tierDef: WeaponTierDef,
  emitter: ProjectileEmitterDef,
  x0: number,
  y0: number,
  arcBonusAng: number,
  leanAng: number,
  laneRadiusFx: number,
  geo: BossHitGeometry,
): number {
  const period = maxInt(1, tierDef.sweepPeriodTicks ?? 150);
  const cooldown = maxInt(1, tierDef.cooldownTicks);
  // One whole cycle: `period / gcd(cooldown, period)` volleys visit every lattice point at its live frequency.
  let a = cooldown;
  let b = period;
  while (b !== 0) {
    const r = a % b;
    a = b;
    b = r;
  }
  const volleys = divTrunc(period, a);
  const side = emitter.sweepSide ?? 0;
  const speed = maxInt(1, emitter.speedFx);
  const flightTicks = maxInt(1, divTrunc(emitter.rangeFx, speed));
  const r = laneRadiusFx + geo.tr;
  let hits = 0;
  for (let k = 0; k < volleys; k++) {
    const ang = (ANGLE_UP + side * flamerSweepOffsetAtAng(emitter, period, arcBonusAng, k * cooldown) + leanAng) & ANGLE_MASK;
    const x1 = x0 + flightTicks * fxMul(fxCos(ang), speed);
    const y1 = y0 + flightTicks * fxMul(fxSin(ang), speed);
    if (fxSegmentHitsCircle(x0, y0, x1, y1, geo.tx, geo.ty, r)) hits += 1;
  }
  return divTrunc(hits * BPS_ONE, volleys);
}

/**
 * Σ `damageSub × BPS_ONE` of every fan lane of `tierDef` landing on `geo` with the cone scaled by `coneBps` and the
 * lane speed by `speedBps` (hard range cap `hardRangeCapFx`, 0 = none).
 */
export function fanVolleyExpectation(tierDef: WeaponTierDef, coneBps: number, speedBps: number, hardRangeCapFx: number, geo: BossHitGeometry): number {
  let e = 0;
  for (const em of tierDef.emitters) {
    const spreadAng = scaleBps(em.spreadAng, coneBps);
    const reach = laneCenterReachFx(em.rangeFx, scaleBps(em.speedFx, speedBps), hardRangeCapFx, em.hitboxRadiusFx);
    for (let i = 0; i < em.count; i++) {
      const ang = (ANGLE_UP + fanOffset(spreadAng, em.count, i)) & ANGLE_MASK;
      if (laneHitsTarget(geo.cx + (em.offsetXFx ?? 0), geo.cy - em.muzzleOffsetFx, ang, em.hitboxRadiusFx, reach, geo)) e += em.damageSub * BPS_ONE;
    }
  }
  return e;
}

const BOSS_GEO: BossHitGeometry = { cx: 0, cy: 0, tx: 0, ty: 0, tr: 0 };


interface BossScaleCacheEntry {
  valid: boolean;
  tables: V07WeaponTables | null;
  weaponId: WeaponId;
  level: number;
  mask: number;
  focused: boolean;
  shotClass: number;
  variant: number;
  cx: number;
  cy: number;
  tx: number;
  ty: number;
  tr: number;
  scaleBps: number;
}

const BOSS_SCALE_CACHE: [BossScaleCacheEntry, BossScaleCacheEntry] = [
  { valid: false, tables: null, weaponId: 'wpn_spread', level: 0, mask: 0, focused: false, shotClass: 0, variant: 0, cx: 0, cy: 0, tx: 0, ty: 0, tr: 0, scaleBps: BPS_ONE },
  { valid: false, tables: null, weaponId: 'wpn_spread', level: 0, mask: 0, focused: false, shotClass: 0, variant: 0, cx: 0, cy: 0, tx: 0, ty: 0, tr: 0, scaleBps: BPS_ONE },
];

/** `|shotOrigin - off - owner|` snap: returns the candidate lane offset that best explains the shot's origin. */
function snapLaneOffset(shotOrigin: number, owner: number, best: number, off: number): number {
  return absInt(shotOrigin - off - owner) < absInt(shotOrigin - best - owner) ? off : best;
}

/**
 * Volley-center X of `shot`: its origin minus the tier lane offset that best matches the owner's current X
 * (exact for a stationary pilot, a close estimate while moving). Wing-Pod (`wpn_seeker`) shots leave from
 * dynamic trailing pod coordinates, so they calibrate around the pilot's fire-time center (`ownerX`). Chakram shots
 * stamped with it do too: a Grand Glaive leaves the center line, which no Lv 2 Twin Core lane offset matches.
 */
function volleyCenterX(tierDef: WeaponTierDef, shot: V07ShotSlotView, ownerX: number): number {
  const shotOriginX = shot.originX;
  if (shot.weaponId === 'wpn_seeker' || (shot.weaponId === 'wpn_chakram' && shot.fireOwnerX >= 0)) return ownerX;
  let best = tierDef.emitters[0]?.offsetXFx ?? 0;
  for (const em of tierDef.emitters) best = snapLaneOffset(shotOriginX, ownerX, best, em.offsetXFx ?? 0);
  return shotOriginX - best;
}

/** Canonical 60 px close-range bare reference distance for D-076 convergence capping. */
const CONVERGE_CLOSE_REF_FX = 15_360;
const CLOSE_GEO: BossHitGeometry = { cx: 0, cy: 0, tx: 0, ty: 0, tr: 0 };

/** Zero-allocation Focus Rank I `convergeRefBps` lookup (avoids `upgradeId` string build on every cache miss). */
function focusConvergeRefBps(tables: V07WeaponTables, weaponId: WeaponId): number {
  switch (weaponId) {
    case 'wpn_spread': return tables.weaponUpgrades.wu_spread_buckshot_1?.params.convergeRefBps ?? 0;
    case 'wpn_flamer': return tables.weaponUpgrades.wu_flamer_dragon_1?.params.convergeRefBps ?? 0;
    case 'wpn_flame': return tables.weaponUpgrades.wu_flame_lance_1?.params.convergeRefBps ?? 0;
    case 'wpn_beam': return tables.weaponUpgrades.wu_beam_rail_1?.params.convergeRefBps ?? 0;
    case 'wpn_seeker': return tables.weaponUpgrades.wu_seeker_vector_1?.params.convergeRefBps ?? 0;
    case 'wpn_chakram': return tables.weaponUpgrades.wu_chakram_sawlance_1?.params.convergeRefBps ?? 0;
  }
}

/** Volley-center Y of `shot` (muzzle row; trailing Wing-Pod shots calibrate around `ownerY`). */
function volleyCenterY(weaponId: WeaponId, shotOriginY: number, ownerY: number): number {
  if (weaponId === 'wpn_seeker') return ownerY;
  return shotOriginY;
}

/**
 * Overhaul boss-hit calibration (bps) for a boss-capable Overhaul shot striking boss part `e`:
 * `T_peak(mask) × E(0) / E(mask)`, where `E` is the owner handler's analytic per-volley boss expectation against
 * this exact part. With the condition factor `overhaulBossConditionDamageSub` (`T(condition) / T_peak`, applied
 * before armor) the reference is the bare tier's damage at the same distance. D-076 lets Focus Rank I
 * raise that reference to a share of the full volley, bounded by what the focused volley actually lands.
 * `mask = 0` is exactly `BPS_ONE` (byte-identical v0.6 base). `focused` is the owner's FOCUS state when the
 * shot was fired (`shot.firedFocused`): `E(mask)` models that state's volley while `E(0)` never depends on it.
 * Cached per pilot for the static geometry.
 */
export function overhaulBossHitScaleBps(
  tables: V07WeaponTables,
  handler: WeaponBehaviorHandler,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  e: EnemySlot,
  focused: boolean,
): number {
  const mask = shot.upgradeMask;
  if (mask === 0) return BPS_ONE;
  const weaponDef = tables.weapons[shot.weaponId];
  const tierDef = getWeaponTier(weaponDef, shot.weaponLevel);
  // Snap against where the volley really left from (a Phantom Echo fires away from the plane); unstamped shots fall
  // back to the owner's current position.
  const ownerX = shot.fireOwnerX >= 0 ? shot.fireOwnerX : p.x;
  const ownerY = shot.fireOwnerY >= 0 ? shot.fireOwnerY : p.y;
  const cx = volleyCenterX(tierDef, shot, ownerX);
  const cy = volleyCenterY(shot.weaponId, shot.originY, ownerY);
  const variant = handler.bossVolleyVariant === undefined ? 0 : handler.bossVolleyVariant(shot);
  const entry = BOSS_SCALE_CACHE[p.pilot];
  if (
    entry.valid &&
    entry.tables === tables &&
    entry.weaponId === shot.weaponId &&
    entry.level === shot.weaponLevel &&
    entry.mask === mask &&
    entry.focused === focused &&
    entry.shotClass === shot.shotClass &&
    entry.variant === variant &&
    entry.cx === cx &&
    entry.cy === cy &&
    entry.tx === e.x &&
    entry.ty === e.y &&
    entry.tr === e.radiusFx
  ) {
    return entry.scaleBps;
  }
  BOSS_GEO.cx = cx;
  BOSS_GEO.cy = cy;
  BOSS_GEO.tx = e.x;
  BOSS_GEO.ty = e.y;
  BOSS_GEO.tr = e.radiusFx;
  const target = overhaulBossPeakTargetBps(tables, shot.weaponId, mask);
  const maxScale = target * (handler.bossHitScaleMaxTMult ?? BOSS_HIT_SCALE_MAX_T_MULT);
  let e0 = handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, 0, BOSS_GEO, false);
  let e1 = handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, mask, BOSS_GEO, focused, shot.shotClass, variant);
  // An unfused Fire Shark sweep. The first pose where the bare sweep touches the hull lands one lattice angle of it, so
  // padding (or a tangent search) collapses radial extra-reach hits, while clamping angular misses back to `tr = 0`
  // near the muzzle creates a 15–30× cliff across `e0 > 0 -> 0`. Blend the clamp anchor smoothly between bare's hull
  // edge (angular extra arc, `loC / loH <= 0.72` or `loH - loC >= 3.0× r`) and bare's center-coverage edge (radial
  // extra reach, `loC / loH >= 0.88` and `loH - loC <= 1.6× r`), advancing both searches on `bare > 0` alone so
  // Hydra's leaned flank gap never pulls `lo` inward.
  const sweep = (tierDef.sweepPeriodTicks ?? 0) > 0 && !(focused && (mask & 1) !== 0);
  let sweepScale = -1;
  if (sweep) {
    const e1Real = e1;
    const dx = e.x - cx;
    const dy = e.y - cy;
    const length = maxInt(absInt(dx), absInt(dy));
    let bareCenter = 0;
    if (e0 > 0) {
      BOSS_GEO.tr = 0;
      bareCenter = handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, 0, BOSS_GEO, false);
      BOSS_GEO.tr = e.radiusFx;
    }
    if (bareCenter <= 0 && length > 0) {
      // Bare's true center-coverage edge (`tr = 0`, `bare > 0` alone).
      BOSS_GEO.tx = cx;
      BOSS_GEO.ty = cy;
      BOSS_GEO.tr = 0;
      let loC = 0;
      if (handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, 0, BOSS_GEO, false) > 0) {
        let hiC = length;
        while (hiC - loC > 1) {
          const mid = divTrunc(loC + hiC, 2);
          BOSS_GEO.tx = cx + divTrunc(dx * mid, length);
          BOSS_GEO.ty = cy + divTrunc(dy * mid, length);
          if (handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, 0, BOSS_GEO, false) > 0) loC = mid;
          else hiC = mid;
        }
      }
      // Bare's hull-coverage edge (`tr = e.radiusFx`, `bare > 0` alone; already `length` when `e0 > 0`).
      BOSS_GEO.tr = e.radiusFx;
      let loH = length;
      if (e0 <= 0) {
        loH = loC;
        let hiH = length;
        while (hiH - loH > 1) {
          const mid = divTrunc(loH + hiH, 2);
          BOSS_GEO.tx = cx + divTrunc(dx * mid, length);
          BOSS_GEO.ty = cy + divTrunc(dy * mid, length);
          if (handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, 0, BOSS_GEO, false) > 0) loH = mid;
          else hiH = mid;
        }
      }
      // Radial reach edges satisfy BOTH `loC / loH >= 0.88` (near full range) AND `loH - loC <= 1.6× e.radiusFx`;
      // angular sweep edges fail at least one (`<= 0.72` or `>= 3.0× r`) regardless of target radius or angle.
      const ratioBps = loH > 0 ? divTrunc(loC * BPS_ONE, loH) : 0;
      const wRatio = ratioBps <= 7_200 ? 0 : ratioBps >= 8_800 ? BPS_ONE : divTrunc((ratioBps - 7_200) * BPS_ONE, 1_600);
      const gapOverR = e.radiusFx > 0 ? divTrunc((loH - loC) * BPS_ONE, e.radiusFx) : BPS_ONE;
      const wGap = gapOverR >= 30_000 ? 0 : gapOverR <= 16_000 ? BPS_ONE : divTrunc((30_000 - gapOverR) * BPS_ONE, 14_000);
      const w = minInt(wRatio, wGap);
      if (e0 <= 0 || w > 0) {
        const lo = loH - divTrunc((loH - loC) * w, BPS_ONE);
        BOSS_GEO.tx = cx + divTrunc(dx * lo, length);
        BOSS_GEO.ty = cy + divTrunc(dy * lo, length);
        const e0Clamp = handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, 0, BOSS_GEO, false);
        const e1Clamp = handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, mask, BOSS_GEO, focused, shot.shotClass, variant);
        // Beyond bare's sweep, never inflate a grazing leaned-gap hit past 2× target (or 1× when `lo` sits in a gap).
        const outsideCap = e1Clamp <= 0 && e1Real > 0 ? target : target * 2;
        const e1Ref = maxInt(e1Clamp, e1Real);
        const rawClamp = e0Clamp <= 0 || e1Ref <= 0 ? target : minInt(divTrunc(target * e0Clamp, e1Ref), maxScale);
        const clampScale = minInt(outsideCap, rawClamp);
        if (e0 <= 0) {
          // Smoothly ramp extra-arc bare-miss hits from the grazing hull edge up to a 0.35× target floor
          // as relative distance past bare's hull edge grows (`beyondBps = (length - loH) / length` in [0, 2_500]),
          // preserving 1-Fx continuity at `e0 > 0 -> 0` while preventing 0.02–0.09× collapse deeper past bare's arc.
          const beyondBps = divTrunc((length - loH) * BPS_ONE, length);
          const ramp = beyondBps >= 2_500 ? BPS_ONE : divTrunc(beyondBps * BPS_ONE, 2_500);
          const floorScale = scaleBps(scaleBps(target, 3_500), scaleBps(ramp, ramp));
          sweepScale = maxInt(clampScale, floorScale);
        } else if (e0Clamp > 0 && e0 * 2 < e0Clamp) {
          const g = divTrunc((e0Clamp - e0 * 2) * BPS_ONE, e0Clamp);
          const wg = scaleBps(w, g);
          const realScale = e1Real <= 0 ? target : minInt(divTrunc(target * e0, e1Real), maxScale);
          // Weight the grazing blend by `w` so the radial/angular transition stays smooth as `w -> 0`,
          // while sharing the exact capped `clampScale` ceiling at full radial weight (`w === BPS_ONE`).
          sweepScale = realScale + divTrunc((clampScale - realScale) * wg, BPS_ONE);
        }
      }
    }
  } else {
    // The bare tier's analytic near-miss at the fringe of reach: widen the hull until both volleys land.
    const fringe = e0 <= 0;
    for (let step = 1; fringe && step <= BOSS_FRINGE_PAD_STEPS && (e0 <= 0 || e1 <= 0); step++) {
      BOSS_GEO.tr = e.radiusFx + step * BOSS_FRINGE_PAD_FX;
      e0 = handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, 0, BOSS_GEO, false);
      e1 = handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, mask, BOSS_GEO, focused, shot.shotClass, variant);
    }
    if (e0 <= 0) {
      // D-087: beyond the padded hull, clamp both expectations to the same last reachable point.
      // Parameterize by the longer axis in Fx so the search resolves even a one-unit tangent.
      const dx = e.x - cx;
      const dy = e.y - cy;
      let lo = 0;
      const length = maxInt(absInt(dx), absInt(dy));
      let hi = length;
      BOSS_GEO.tx = cx;
      BOSS_GEO.ty = cy;
      e0 = handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, 0, BOSS_GEO, false);
      e1 = handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, mask, BOSS_GEO, focused, shot.shotClass, variant);
      if (e0 > 0 && e1 > 0 && length > 0) {
        while (hi - lo > 1) {
          const mid = divTrunc(lo + hi, 2);
          BOSS_GEO.tx = cx + divTrunc(dx * mid, length);
          BOSS_GEO.ty = cy + divTrunc(dy * mid, length);
          const bare = handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, 0, BOSS_GEO, false);
          const upg = bare > 0
            ? handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, mask, BOSS_GEO, focused, shot.shotClass, variant)
            : 0;
          if (bare > 0 && upg > 0) {
            lo = mid;
            e0 = bare;
            e1 = upg;
          } else {
            hi = mid;
          }
        }
        BOSS_GEO.tx = cx + divTrunc(dx * lo, length);
        BOSS_GEO.ty = cy + divTrunc(dy * lo, length);
      }
    }
  }
  let num = e0;
  if (focused && (mask & 1) !== 0) {
    const refBps = focusConvergeRefBps(tables, shot.weaponId);
    if (refBps > 0) {
      // Cap the convergence reference by both tierTotalDmgSub * refBps (SubHp × BPS_ONE) and the bare volley
      // at 60 px along the same ray (or at the clamped point when <= 60 px away), so realized focused damage
      // stays <= 1.60x bare close DPS on small (9-12 px) boss parts as well as 20 px parts.
      const rdx = BOSS_GEO.tx - cx;
      const rdy = BOSS_GEO.ty - cy;
      let e0Close = e0;
      const rLen = maxInt(absInt(rdx), absInt(rdy));
      if (rLen > CONVERGE_CLOSE_REF_FX) {
        CLOSE_GEO.cx = cx;
        CLOSE_GEO.cy = cy;
        CLOSE_GEO.tx = cx + divTrunc(rdx * CONVERGE_CLOSE_REF_FX, rLen);
        CLOSE_GEO.ty = cy + divTrunc(rdy * CONVERGE_CLOSE_REF_FX, rLen);
        CLOSE_GEO.tr = BOSS_GEO.tr;
        e0Close = handler.bossVolleyExpectation(tables, tierDef, shot.weaponLevel, 0, CLOSE_GEO, false);
      }
      const refCap = minInt(tierTotalDmgSub(tierDef) * refBps, e0Close);
      num = maxInt(e0, minInt(e1, refCap));
    }
  }
  const scale = sweepScale >= 0
    ? sweepScale
    : num <= 0 || e1 <= 0
      ? target
      : minInt(divTrunc(target * num, e1), maxScale);
  entry.valid = true;
  entry.tables = tables;
  entry.weaponId = shot.weaponId;
  entry.level = shot.weaponLevel;
  entry.mask = mask;
  entry.focused = focused;
  entry.shotClass = shot.shotClass;
  entry.variant = variant;
  entry.cx = cx;
  entry.cy = cy;
  entry.tx = e.x;
  entry.ty = e.y;
  entry.tr = e.radiusFx;
  entry.scaleBps = scale;
  return scale;
}

/* ------------------------------------------------------------------ */
/* Standalone zero-GC emitter context                                  */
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

const ARC_SEEN_UIDS = new Int32Array(16);
let arcSeenCount = 0;

function arcSeenReset(): void {
  arcSeenCount = 0;
}

function arcSeenHas(uid: number): boolean {
  for (let i = 0; i < arcSeenCount; i++) if (ARC_SEEN_UIDS[i] === uid) return true;
  return false;
}

function arcSeenPush(uid: number): void {
  if (arcSeenCount < ARC_SEEN_UIDS.length) {
    ARC_SEEN_UIDS[arcSeenCount] = uid;
    arcSeenCount += 1;
  }
}

interface StandaloneContext extends V07ShotEmitterContext {
  readonly shots: readonly V07ShotSlotView[];
  readonly procTick: [number, number];
  readonly procCount: [number[], number[]];
}

/** v0.8 R1: a unit still sliding in on its spawn lead-in or intangible (submerged / phased) is untargetable. */
function isNonBossTarget(e: EnemySlot): boolean {
  return e.active && e.hpSub > 0 && e.bossPartId === null && e.shutterOpen && e.leadInTicks === 0 && !enemyIntangible(e);
}

function createStandaloneContext(world: WorldState, tables: V07WeaponTables): StandaloneContext {
  const shots = world.pools.playerShots as unknown as readonly V07ShotSlotView[];
  const ctx: StandaloneContext = {
    world,
    tables,
    shots,
    procTick: [-1, -1],
    procCount: [[0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0]],
    spawnShot(p, spec) {
      const index = allocPlayerShot(world);
      if (index === -1) return null;
      const shot = shots[index] as V07ShotSlotView;
      shot.pilot = p.pilot;
      shot.weaponId = spec.weaponId;
      shot.weaponLevel = p.weaponLevel;
      shot.x = spec.x;
      shot.y = spec.y;
      shot.prevX = spec.x;
      shot.prevY = spec.y;
      shot.originX = spec.x;
      shot.originY = spec.y;
      shot.vx = fxMul(fxCos(spec.angleAng), spec.speedFx);
      shot.vy = fxMul(fxSin(spec.angleAng), spec.speedFx);
      shot.radiusFx = spec.radiusFx;
      shot.damageSub = spec.damageSub;
      shot.pierceRemaining = spec.pierce;
      shot.maxAgeTicks = spec.maxAgeTicks;
      shot.rangeFx = spec.rangeFx;
      shot.hardRangeCapFx = spec.hardRangeCapFx;
      shot.isShrapnel = spec.isShrapnel;
      shot.ordnanceBreaker = spec.ordnanceBreaker;
      shot.armorPenBps = spec.armorPenBps;
      shot.ricochetRemaining = spec.ricochetRemaining;
      shot.turnRateAng = spec.turnRateAng;
      shot.angleAng = spec.angleAng;
      shot.shotClass = spec.shotClass;
      shot.tendrilIdx = spec.tendrilIdx;
      initV07ShotFields(shot, world.tick, p.upgradeMask);
      shot.genDepth = spec.genDepth;
      shot.firedFocused = p.focused;
      return shot;
    },
    nonBossSplash(p, xFx, yFx, radiusFx, damageSub, source, excludeUids) {
      let hits = 0;
      for (const e of world.pools.enemies) {
        if (!isNonBossTarget(e)) continue;
        if (excludeUids !== undefined && excludeUids.includes(e.uid)) continue;
        if (!fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) continue;
        if (ctx.damageEnemy(p, e, damageSub, source) > 0) hits += 1;
      }
      if (hits > 0) ctx.emitProc(p, 'overhaul_splash', xFx, yFx);
      return hits;
    },
    applyBurn(e, pilot, dpsSub, durationTicks) {
      if (e.bossPartId !== null || !e.shutterOpen || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e)) return;
      // A weaker burn never prolongs a stronger one.
      if (e.burnTicks <= 0 || dpsSub >= e.burnDpsSub) {
        e.burnTicks = maxInt(e.burnTicks, durationTicks);
        e.burnDpsSub = dpsSub;
        e.burnPilot = pilot;
      }
    },
    shredArmor(e, bps) {
      if (e.hpSub <= 0 || bps <= 0 || e.armorBps <= 0) return;
      e.armorBps = scaleBps(e.armorBps, maxInt(0, BPS_ONE - minInt(BPS_ONE, bps)));
    },
    damageEnemy(p, e, damageSub, source, result) {
      if (result) result.armored = e.armorBps > 0;
      if (damageSub <= 0 || !e.active || e.hpSub <= 0) return 0;
      let dmg = damageSub;
      if (e.armorBps > 0) dmg = scaleBps(dmg, BPS_ONE - minInt(BPS_ONE, e.armorBps));
      if (e.bossPartId !== null) {
        dmg = applyOverhaulBossBudget(p, world.tick, bossBudgetSubPerWindow(tables, p), dmg);
        if (dmg <= 0) return 0;
      }
      e.hpSub -= dmg;
      e.lastHitSource = source;
      if (e.hpSub < 0) e.hpSub = 0;
      return dmg;
    },
    cutOrdnance(p, b) {
      return cutOrdnanceWith(ctx, p, b);
    },
    findNonBossEnemy(xFx, yFx, radiusFx, excludeUids) {
      let best: EnemySlot | null = null;
      let bestDistSq = 0;
      for (const e of world.pools.enemies) {
        if (!isNonBossTarget(e)) continue;
        if (excludeUids !== undefined && excludeUids.includes(e.uid)) continue;
        if (e.y < 0 || e.y > PLAYFIELD_H_FX || e.x < 0 || e.x > PLAYFIELD_W_FX) continue;
        if (radiusFx > 0 && !fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) continue;
        const distSq = fxDistSq(e.x - xFx, e.y - yFx);
        if (best === null || distSq < bestDistSq) {
          best = e;
          bestDistSq = distSq;
        }
      }
      return best;
    },
    findOrdnance(xFx, yFx, radiusFx) {
      let best: EnemyBulletSlot | null = null;
      let bestDistSq = 0;
      const liveBullets = world.pools.enemyBullets;
      for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
        const b = liveBullets[bi]!;
        if (!b.active || b.ordnanceKind === 'none') continue;
        if (!fxWithinRadius(xFx, yFx, b.x, b.y, radiusFx + b.radiusFx)) continue;
        const distSq = fxDistSq(b.x - xFx, b.y - yFx);
        if (best === null || distSq < bestDistSq) {
          best = b;
          bestDistSq = distSq;
        }
      }
      return best;
    },
    arcChain(p, fromXFx, fromYFx, excludeUids, baseDmgSub, hops, rangeFx, hopBps, bossHopsMax, bossHopBps) {
      let fromX = fromXFx;
      let fromY = fromYFx;
      let bolts = 0;
      let bossHops = 0;
      arcSeenReset();
      for (let hop = 0; hop < hops; hop++) {
        let best: EnemySlot | null = null;
        let bestDistSq = 0;
        for (const e of world.pools.enemies) {
          if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e) || arcSeenHas(e.uid) || excludeUids.includes(e.uid)) continue;
          if (e.bossPartId !== null ? bossHops >= bossHopsMax : !e.shutterOpen) continue;
          if (!fxWithinRadius(fromX, fromY, e.x, e.y, rangeFx)) continue;
          const distSq = fxDistSq(e.x - fromX, e.y - fromY);
          if (best === null || distSq < bestDistSq) {
            best = e;
            bestDistSq = distSq;
          }
        }
        if (best === null) break;
        arcSeenPush(best.uid);
        const isBoss = best.bossPartId !== null;
        if (isBoss) bossHops += 1;
        const dmg = scaleBps(baseDmgSub, isBoss ? bossHopBps : hopBps);
        if (ctx.damageEnemy(p, best, dmg, 'arc') <= 0) continue;
        bolts += 1;
        fromX = best.x;
        fromY = best.y;
        const ev = pushEvent(world.events, 'enemy_hit', world.tick, p.pilot);
        if (ev !== null) {
          ev.xFx = best.x;
          ev.yFx = best.y;
          ev.value = best.uid;
          ev.chain = 1;
        }
      }
      return bolts;
    },
    countPilotChildShots(p, payloadKind) {
      let count = 0;
      for (const s of shots) {
        if (s.active && s.pilot === p.pilot && s.genDepth === 1 && s.fusePayloadKind === payloadKind) count += 1;
      }
      return count;
    },
    procAllowed(p, key, maxPerTick) {
      const slot = p.pilot;
      if (ctx.procTick[slot] !== world.tick) {
        ctx.procTick[slot] = world.tick;
        const counts = ctx.procCount[slot];
        for (let i = 0; i < PROC_KEYS; i++) counts[i] = 0;
      }
      const k = clampInt(key, 0, PROC_KEYS - 1);
      const counts = ctx.procCount[slot]!;
      if ((counts[k] as number) >= maxPerTick) return false;
      counts[k] = (counts[k] as number) + 1;
      return true;
    },
    emitProc(p, kind, xFx, yFx) {
      const ev = pushEvent(world.events, 'evolution_proc', world.tick, p.pilot);
      if (ev === null) return;
      ev.kind = kind;
      ev.xFx = xFx;
      ev.yFx = yFx;
    },
    jamEnemy(_p, e, ticks, scaleBps) {
      return jamEnemy(world, e, ticks, scaleBps);
    },
    markEnemy(p, e, ticks) {
      markEnemy(world, e, p.pilot, ticks);
    },
    isMarkedBy(p, e) {
      return isMarkedBy(world, e, p.pilot);
    },
    reflectOrdnance(p, b, damageSub) {
      return reflectOrdnanceShot(ctx, p, b, damageSub);
    },
    damageSegment(p, x0, y0, x1, y1, halfWidthFx, damageSub, flags) {
      return damageSegmentWith(ctx, p, x0, y0, x1, y1, halfWidthFx, damageSub, flags);
    },
    findEnemyNear(xFx, yFx, radiusFx, includeBossParts) {
      return findEnemyNearIn(world, xFx, yFx, radiusFx, includeBossParts);
    },
    nearestOrdnanceToAnyPilot(radiusFx) {
      return nearestOrdnanceToAnyPilotIn(world, radiusFx);
    },
  };
  return ctx;
}

/* ------------------------------------------------------------------ */
/* Refit v2 generic context helpers (live + standalone delegate here)  */
/* ------------------------------------------------------------------ */

/** `reflectOrdnance` return shot: 6 px/t, 3 px hitbox, 1.5 s life. */
export const REFLECT_SPEED_FX = 1_536;
const REFLECT_RADIUS_FX = 768;
const REFLECT_MAX_AGE_TICKS = 90;

/** Live launcher of a reflected round (`null` when gone or a hull-sourced boss round). */
function findLiveEnemyByUid(world: WorldState, uid: number): EnemySlot | null {
  if (uid < 0) return null;
  for (const e of world.pools.enemies) if (e.active && e.uid === uid && e.hpSub > 0) return e;
  return null;
}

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

/** AABB pre-check before the BigInt swept segment-circle test. */
function segmentNearCircle(x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, r: number): boolean {
  if (cx + r < minInt(x0, x1) || cx - r > maxInt(x0, x1) || cy + r < minInt(y0, y1) || cy - r > maxInt(y0, y1)) return false;
  return fxSegmentHitsCircle(x0, y0, x1, y1, cx, cy, r);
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

/** `findEnemyNear`: nearest live on-screen enemy (boss parts only when asked); `radiusFx = 0` = anywhere on-screen. */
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

/** `nearestOrdnanceToAnyPilot`: nearest destructible ordnance within `radiusFx` of either Alive pilot. */
export function nearestOrdnanceToAnyPilotIn(world: WorldState, radiusFx: number): EnemyBulletSlot | null {
  let best: EnemyBulletSlot | null = null;
  let bestDistSq = 0;
  const liveBullets = world.pools.enemyBullets;
  for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
    const b = liveBullets[bi]!;
    if (!b.active || b.ordnanceKind === 'none') continue;
    for (const pl of world.players) {
      if (!pl.active || pl.status !== 'Alive') continue;
      if (!fxWithinRadius(pl.x, pl.y, b.x, b.y, radiusFx + b.radiusFx)) continue;
      const distSq = fxDistSq(b.x - pl.x, b.y - pl.y);
      if (best === null || distSq < bestDistSq) {
        best = b;
        bestDistSq = distSq;
      }
    }
  }
  return best;
}

const contextCache = new WeakMap<WorldState, StandaloneContext>();

/** One context per (world, tables) pair; zero allocation after the first call. */
export function getOverhaulContext(world: WorldState, tables: V07WeaponTables): V07ShotEmitterContext {
  let ctx = contextCache.get(world);
  if (ctx === undefined || ctx.tables !== tables) {
    ctx = createStandaloneContext(world, tables);
    contextCache.set(world, ctx);
  }
  return ctx;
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
export function stampFireOwner(shot: V07ShotSlotView | null, p: V07PilotWeaponView): V07ShotSlotView | null {
  if (shot === null) return null;
  shot.fireOwnerX = p.x;
  shot.fireOwnerY = p.y;
  return shot;
}

/** `tierTotalDmgSub`-normalized bonus damage so multi-shot Overhauls land their exact declared share. */
export function normalizedBonusDamageSub(volley: OverhaulVolleyState, bps: number): number {
  return scaleBps(volley.tierTotalDmgSub, bps);
}

/** Non-boss shard fan around `headingAng` (Flak Burst, Plasma plumes, Prism Split rays). Inherits the parent lineage. */
export function spawnShardFan(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  from: V07ShotSlotView,
  count: number,
  spreadAng: number,
  headingAng: number,
  speedFx: number,
  damageSub: number,
  maxAgeTicks: number,
): number {
  let spawned = 0;
  for (let i = 0; i < count; i++) {
    const ang = (headingAng + fanOffset(spreadAng, count, i)) & ANGLE_MASK;
    const shard = spawnShotAt(ctx, p, from.x, from.y, ang, speedFx, SHARD_RADIUS_FX, damageSub, 0, maxAgeTicks, speedFx * maxAgeTicks);
    if (shard === null) break;
    shard.genDepth = MAX_FUSE_GEN_DEPTH;
    shard.isShrapnel = true;
    shard.fusePayloadKind = from.fusePayloadKind;
    shard.upgradeMask = from.upgradeMask;
    shard.shotClass = from.shotClass;
    for (const uid of from.hitUids) shard.hitUids.push(uid);
    spawned += 1;
  }
  return spawned;
}

/** Radial non-boss ring (Cinder Burst, Prism Nova kill sparks). */
export function spawnRadialShards(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  x: number,
  y: number,
  count: number,
  speedFx: number,
  damageSub: number,
  excludeUid: number,
  payloadKind: number,
): number {
  const step = divTrunc(1024, maxInt(1, count));
  let spawned = 0;
  for (let i = 0; i < count; i++) {
    const ang = (step * i) & ANGLE_MASK;
    const shard = spawnShotAt(ctx, p, x, y, ang, speedFx, SHARD_RADIUS_FX, damageSub, 0, SHARD_MAX_AGE_TICKS, speedFx * SHARD_MAX_AGE_TICKS);
    if (shard === null) break;
    shard.genDepth = MAX_FUSE_GEN_DEPTH;
    shard.isShrapnel = true;
    shard.fusePayloadKind = payloadKind;
    if (excludeUid >= 0) shard.hitUids.push(excludeUid);
    spawned += 1;
  }
  return spawned;
}

/**
 * N1 split children (MIRV, Supernova Crown, Prism Split). Children inherit lineage (`fusePayloadKind`),
 * the owner mask and (optionally) homing; they never fuse again (`genDepth = 1`).
 */
export function spawnSplitChildren(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  from: V07ShotSlotView,
  count: number,
  spreadAng: number,
  damageBps: number,
  bossCapable: boolean,
  homing: boolean,
): number {
  const speedFx = maxInt(absInt(from.vx), absInt(from.vy));
  const dmg = scaleBps(from.damageSub, damageBps);
  let spawned = 0;
  for (let i = 0; i < count; i++) {
    const ang = (from.angleAng + fanOffset(spreadAng, count, i)) & ANGLE_MASK;
    const child = spawnShotAt(ctx, p, from.x, from.y, ang, speedFx, from.radiusFx, dmg, bossCapable ? from.pierceRemaining : 0, from.maxAgeTicks, from.rangeFx);
    if (child === null) break;
    child.genDepth = MAX_FUSE_GEN_DEPTH;
    child.hardRangeCapFx = from.hardRangeCapFx;
    child.isShrapnel = !bossCapable;
    child.fusePayloadKind = from.fusePayloadKind;
    child.upgradeMask = from.upgradeMask;
    // A split child keeps its parent's Overhaul condition level (D-076).
    child.conditionBps = from.conditionBps;
    child.shotClass = from.shotClass;
    child.armorPenBps = from.armorPenBps;
    if (homing) {
      child.turnRateAng = from.turnRateAng;
      child.homingTargetUid = from.homingTargetUid;
      child.retargetTimerTicks = 0;
    }
    spawned += 1;
  }
  return spawned;
}

/* ------------------------------------------------------------------ */
/* Base tier volley emitter (replaces v0.6 `spawnEmitterShots`)        */
/* ------------------------------------------------------------------ */

/**
 * Triangle-wave Flamer flank sweep offset from `ANGLE_UP` of `emitter` at `flamerTick` (`(volleyOrdinal - 1) ×
 * cooldown`) over a `period`-tick triangle `[a0, a1 + arcBonusAng]`. The one formula the live volley and the boss
 * expectation's lattice (`sweepLaneHitBps`) both read.
 */
export function flamerSweepOffsetAtAng(emitter: ProjectileEmitterDef, period: number, arcBonusAng: number, flamerTick: number): number {
  const half = period >> 1;
  const phaseOffset = (emitter.sweepPhaseTicks ?? 0) > 0 ? half : 0;
  const cyc = (flamerTick + phaseOffset) % period;
  const tri = cyc < half ? cyc : period - cyc;
  const a0 = emitter.sweepStartAng ?? 22;
  const a1 = (emitter.sweepEndAng ?? 171) + arcBonusAng;
  return a0 + divTrunc(tri * (a1 - a0), maxInt(1, half));
}

/** Triangle-wave Flamer flank sweep offset from `ANGLE_UP` for one emitter under the Overhaul plan. */
export function flamerSweepOffsetAng(tierDef: WeaponTierDef, emitter: ProjectileEmitterDef, volley: OverhaulVolleyState): number {
  const basePeriod = tierDef.sweepPeriodTicks ?? 150;
  const period = volley.sweepPeriodTicks > 0 ? volley.sweepPeriodTicks : basePeriod;
  return flamerSweepOffsetAtAng(emitter, period, volley.sweepArcBonusAng, (volley.volleyOrdinal - 1) * tierDef.cooldownTicks);
}

/** Primary tag hook that tags nothing (the bare tier volley). */
export function noPrimaryTag(): void {}

/** Bare-tier boss expectation model (`mask = 0`) a base handler delegates to. */
export type BareVolleyExpectationFn = (
  tables: V07WeaponTables,
  tierDef: WeaponTierDef,
  level: WeaponLevel,
  geo: BossHitGeometry,
) => number;

/**
 * Refit v2 Wave 1 gate: a handler that fires the bare tier volley for ANY mask (cards resolve their ranks into the
 * volley plan but add nothing yet), runs no per-tick or hit-time card logic and models every mask as the bare tier
 * for the boss calibration. Each weapon seat replaces its handler with the real card set in Wave 2.
 */
export function createBaseWeaponBehavior(bareExpectation: BareVolleyExpectationFn): WeaponBehaviorHandler {
  const handler: WeaponBehaviorHandler = {
    planVolley(_tables, p, tierDef, volley) {
      resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
      resolveVolleyRanks(volley, p.upgradeMask);
    },
    fire(ctx, p, tierDef, params, volley) {
      p.volleyCounter += 1;
      volley.volleyOrdinal = p.volleyCounter;
      handler.planVolley(ctx.tables, p, tierDef, volley);
      emitTierVolley(ctx, p, tierDef, params, volley, noPrimaryTag);
    },
    onShotHit() {},
    onShotKill() {},
    onFuseTrigger() {
      return true;
    },
    onAnchorPulse() {},
    stepOrbiters(ctx, p) {
      syncOrStepPilotOrbiters(ctx, p, null);
    },
    stepPilot() {},
    onGraze() {},
    onBomb() {},
    hitDamageSub(_ctx, _p, _shot, _e, dmgSub) {
      return dmgSub;
    },
    bossConditionBps(_ctx, _p, shot) {
      return shot.conditionBps;
    },
    bossVolleyExpectation(tables, tierDef, level, _mask, geo) {
      return bareExpectation(tables, tierDef, level, geo);
    },
  };
  return handler;
}

/**
 * Spawns every base tier emitter for `p` with the Overhaul plan applied (cone / speed / pierce / bounces /
 * flamer sweep / seeker coast) and tags each primary through `tag`. Returns the number
 * of primaries spawned.
 */
export function emitTierVolley(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  tierDef: WeaponTierDef,
  params: V07FireParams,
  volley: OverhaulVolleyState,
  tag: V07PrimaryTagFn,
): number {
  const weaponId = p.weaponId;
  const isSeeker = weaponId === 'wpn_seeker';
  const isFlamer = weaponId === 'wpn_flamer';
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
    const halfCount = emitter.count >> 1;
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
      const launchX =
        isSeeker && shotClass === 1 && emitter.count === 2
          ? p.x + (i < halfCount ? -1_536 : 1_536)
          : p.x + (emitter.offsetXFx ?? 0);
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
/* N1 FUSE                                                             */
/* ------------------------------------------------------------------ */

/**
 * Advances one FUSE shot for this tick (call before the generic expiry free). Returns `true` when the fuse
 * fired and the primary was consumed by its payload. `PROXY` only sees non-boss enemies; `TIMER` counts
 * `fuseTicksRemaining` down; `RANGE_END` fires at range / age end; `ON_HIT` is raised by `onShotHit`.
 */
export function stepFuseShot(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, handler: WeaponBehaviorHandler): boolean {
  if (shot.genDepth >= MAX_FUSE_GEN_DEPTH || shot.fuseMode === FUSE_MODE.NONE) return false;
  const mode = shot.fuseMode;
  let trigger = false;
  if ((mode & FUSE_MODE.TIMER) !== 0) {
    if (shot.fuseTicksRemaining > 0) shot.fuseTicksRemaining -= 1;
    if (shot.fuseTicksRemaining <= 0) trigger = true;
  }
  if (!trigger && (mode & FUSE_MODE.RANGE_END) !== 0) {
    const travelledSq = fxDistSq(shot.x - shot.originX, shot.y - shot.originY);
    if (shot.ageTicks >= shot.maxAgeTicks || travelledSq >= shot.rangeFx * shot.rangeFx) trigger = true;
  }
  if (!trigger && (mode & FUSE_MODE.PROXY) !== 0 && shot.fuseTriggerRadiusFx > 0) {
    trigger = ctx.findNonBossEnemy(shot.x, shot.y, shot.fuseTriggerRadiusFx, shot.hitUids) !== null;
  }
  if (!trigger) return false;
  return triggerFusePayload(ctx, p, shot, handler);
}

/**
 * Fires the payload through `handler.onFuseTrigger` and disarms the fuse (one-shot). Returns `true` when
 * the primary is consumed (`false` = keeps flying, e.g. FLAK pellets continuing on to boss parts).
 */
export function triggerFusePayload(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, handler: WeaponBehaviorHandler): boolean {
  if (shot.fuseMode === FUSE_MODE.NONE || shot.genDepth >= MAX_FUSE_GEN_DEPTH) return false;
  shot.fuseMode = FUSE_MODE.NONE;
  return !handler.onFuseTrigger(ctx, p, shot);
}

/** Tags a primary with an N1 fuse. */
export function tagFuse(shot: V07ShotSlotView, mode: number, payloadKind: number, triggerRadiusFx: number, fuseTicks: number): void {
  shot.shotBehavior = SHOT_BEHAVIOR.FUSE;
  shot.fuseMode = mode;
  shot.fusePayloadKind = payloadKind;
  shot.fuseTriggerRadiusFx = triggerRadiusFx;
  shot.fuseTicksRemaining = fuseTicks;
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

/** Tags a primary so its range end plants an anchor (Napalm II/III, Breach Beacon). */
export function tagAnchorOnRangeEnd(shot: V07ShotSlotView): void {
  shot.shotBehavior = SHOT_BEHAVIOR.FUSE;
  shot.fuseMode = FUSE_MODE.RANGE_END;
  shot.fusePayloadKind = FUSE_PAYLOAD.ANCHOR;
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
export function resolveOrbitCentre(world: WorldState, p: V07PilotWeaponView, which: number): void {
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
 * Advances every N1 fuse and N2 planted anchor of `p` for this tick. Must run before the generic shot
 * movement frees expired slots (trigger-before-free) and before the shot-vs-enemy collision pass so
 * `spawnedTick === tick` children are skipped exactly once by `isShotActivated`.
 */
export function stepPilotOverhaulShots(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, handler: WeaponBehaviorHandler): void {
  for (const s of ctx.world.pools.playerShots) {
    const shot = s as V07ShotSlotView;
    if (!shot.active || shot.pilot !== p.pilot) continue;
    if (shot.shotBehavior === SHOT_BEHAVIOR.FUSE) {
      if (stepFuseShot(ctx, p, shot, handler)) shot.active = false;
    } else if (shot.shotBehavior === SHOT_BEHAVIOR.ANCHOR && shot.anchorState === ANCHOR_STATE.PLANTED) {
      stepPlantedAnchor(ctx, p, shot, handler);
    }
  }
}
