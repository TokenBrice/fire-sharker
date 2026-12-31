/**
 * Analytic boss-DPS algebra: the `OVERHAUL_BOSS_BUDGET_BPS` rail over an exact 60-tick window
 * (`applyOverhaulBossBudget`), declared Overhaul boss targets and conditions, lane / sweep / fan hit expectations
 * and the cached per-pilot boss hit scale (`overhaulBossHitScaleBps`).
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
  TICK_HZ,
} from '@sim/constants';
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
  intSqrt,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import type { EnemySlot } from '@sim/state/pools';
import {
  cardBossFloorDeltaBps,
  cardBossPeakDeltaBps,
  weaponBossTargetCeilingBps,
  ownedRank,
  type BossHitGeometry,
  type V07PilotWeaponView,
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
export const ANGLE_MASK = 1023;

export function tierTotalDmgSub(tier: WeaponTierDef): number {
  let perVolley = 0;
  for (const em of tier.emitters) perVolley += em.damageSub * em.count;
  return perVolley;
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
 * `T + 60` opens a fresh window (no 61-tick off-by-one, as a `tick + 1` start stamp would give).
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
 * every mask whose floor equals its peak. `combatDamage.ts` calls it for every non-Module shot with
 * `upgradeMask !== 0` on a boss part.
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
