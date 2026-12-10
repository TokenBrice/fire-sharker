/**
 * Fire Sharker v0.7 — `wpn_spread` (FS-2 Cyan Shrike) Overhaul behaviors, IMPLEMENTATION_PLAN_V0.7 §2.2.
 *
 *   FLAK      I Flak Burst (`ON_HIT`, 3 non-boss shards) → II Airburst Fuse (`PROXY` 18 px non-boss, primary
 *             continues to boss) → III Cluster Barrage (`PROXY|TIMER` 26t + 16 px non-boss blast).
 *   BUCKSHOT  I Point-Blank (≤72 px + 16 px non-boss splash) → II Overpressure (inner lanes +1 pierce) →
 *             III Breach Cannon (78% cone, ≤96 px surge).
 *   RICOCHET  I Wall-Bank Fan (1 bounce) → II Wide Sweep (+2 normalized outer darts, 0 falloff) →
 *             III Blade Escort (2 bounces + 22 px N3 orbit blades, cap 6).
 */
import type { WeaponTierDef } from '@content/types';
import { BPS_ONE } from '@sim/constants';
import { absInt, divTrunc, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import {
  FUSE_MODE,
  FUSE_PAYLOAD,
  cardParams,
  ownedRank,
  resetOverhaulVolley,
  type BossHitGeometry,
  type OverhaulVolleyState,
  type V07PilotWeaponView,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
  type WeaponBehaviorHandler,
} from './behavior';
import {
  SHARD_DAMAGE_BPS,
  SHARD_MAX_AGE_TICKS,
  SPLASH_DAMAGE_BPS,
  ORBIT_HIT_DAMAGE_BPS,
  emitTierVolley,
  ensureOrbiters,
  fanVolleyExpectation,
  laneCenterReachFx,
  laneHitsTarget,
  normalizedBonusDamageSub,
  spawnShardFan,
  spawnShotAt,
  syncOrStepPilotOrbiters,
  tagFuse,
  triggerFusePayload,
  createBaseWeaponBehavior,
} from './shared';

const FAMILY_FLAK = 0;
const FAMILY_BUCKSHOT = 1;
const FAMILY_RICOCHET = 2;

/** Wide Sweep outer darts: each capped at 10% of the tier volley (≤ +20% emitted DPS). */
const WIDE_SWEEP_DART_BPS = 1_000;
/** Wide Sweep darts fan 12 Ang wider than the outermost base emitter. */
const WIDE_SWEEP_EXTRA_ANG = 12;
/** Blade Escort orbiters persist 10 s and are topped up every volley. */
const BLADE_ORBIT_LIFETIME_TICKS = 600;
const BLADE_ORBITER_KIND = 0;

function spreadParams(ctx: V07ShotEmitterContext, family: number, rank: number) {
  return cardParams(ctx.tables, 'wpn_spread', family, rank);
}

/** Breach Cannon cone (card `coneBps`; `BPS_ONE` below BUCKSHOT III). */
function breachConeBps(tables: V07WeaponTables, rankBuckshot: number): number {
  return rankBuckshot >= 3 ? (cardParams(tables, 'wpn_spread', FAMILY_BUCKSHOT, 3).coneBps ?? BPS_ONE) : BPS_ONE;
}

/** Side-wall bounces granted by the owned RICOCHET rank (card `wallBounces`). */
function ricochetBounces(tables: V07WeaponTables, rankRicochet: number): number {
  return rankRicochet >= 1 ? (cardParams(tables, 'wpn_spread', FAMILY_RICOCHET, rankRicochet).wallBounces ?? 0) : 0;
}

/** Wide Sweep outer dart damage and fan (shared by `fire` and the boss expectation model). */
function wideSweepDartDamageSub(tierDef: WeaponTierDef, tierTotalDmgSub: number, dmgBps: number): number {
  const outer = tierDef.emitters[tierDef.emitters.length - 1]!;
  return minInt(scaleBps(outer.damageSub, dmgBps), scaleBps(tierTotalDmgSub, WIDE_SWEEP_DART_BPS));
}

function wideSweepDartSpreadAng(tierDef: WeaponTierDef, coneBps: number): number {
  const outer = tierDef.emitters[tierDef.emitters.length - 1]!;
  return minInt(280, scaleBps(outer.spreadAng, coneBps) + WIDE_SWEEP_EXTRA_ANG);
}

function tierTotalSub(tierDef: WeaponTierDef): number {
  let total = 0;
  for (const em of tierDef.emitters) total += em.damageSub * em.count;
  return total;
}

function tagPrimary(
  ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: { readonly shotClass?: number; readonly spreadAng: number },
  volley: OverhaulVolleyState,
): void {
  const mask = shot.upgradeMask;
  // BUCKSHOT II Overpressure Core: inner lanes (heavy spear + razor chevrons) gain +1 non-boss pierce.
  if (volley.rank1 >= 2 && emitter.shotClass !== 3) shot.pierceRemaining += 1;
  if (volley.rank0 >= 1) {
    const prm = spreadParams(ctx, FAMILY_FLAK, ownedRank(mask, FAMILY_FLAK));
    tagFuse(shot, prm.fuseMode ?? 0, FUSE_PAYLOAD.SHARDS, prm.fuseTriggerRadiusFx ?? 0, prm.fuseTicks ?? 0);
  }
}

/* ------------------------------------------------------------------ */
/* LEGACY (pre-Refit v2) card logic — UNREACHABLE, W2 reference only.   */
/* Not registered in `WEAPON_BEHAVIORS`. It reads the OLD family order  */
/* (see the file header) through the NEW catalog keys, so its card      */
/* lookups are meaningless now: read it for primitive usage patterns    */
/* only, and delete it when the spread seat lands its cards.               */
/* ------------------------------------------------------------------ */

/** @deprecated Pre-Refit v2 `spread` card logic (unreachable; W2 reference). */
export const LEGACY_SPREAD_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(_tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    const mask = p.upgradeMask;
    volley.rank0 = ownedRank(mask, FAMILY_FLAK);
    volley.rank1 = ownedRank(mask, FAMILY_BUCKSHOT);
    volley.rank2 = ownedRank(mask, FAMILY_RICOCHET);
    volley.coneBps = breachConeBps(_tables, volley.rank1);
    volley.wallBounces = ricochetBounces(_tables, volley.rank2);
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    LEGACY_SPREAD_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);

    if (volley.rank2 >= 2) {
      // Wide Sweep: +2 tierTotal-normalized outer darts at the outer fan angle (0 % far falloff).
      const outer = tierDef.emitters[tierDef.emitters.length - 1]!;
      const dmg = wideSweepDartDamageSub(tierDef, volley.tierTotalDmgSub, params.dmgBps);
      const spread = wideSweepDartSpreadAng(tierDef, volley.coneBps);
      for (let i = 0; i < 2; i++) {
        const off = divTrunc(spread * (2 * i - 1), 2);
        const ang = (768 + off) & 1023;
        const dart = spawnShotAt(ctx, p, p.x, p.y, ang, outer.speedFx, outer.hitboxRadiusFx, dmg, 0, maxInt(1, divTrunc(outer.rangeFx, maxInt(1, outer.speedFx))), outer.rangeFx);
        if (dart === null) break;
        dart.hardRangeCapFx = params.hardRangeCapFx;
        dart.ordnanceBreaker = params.ordnanceBreaker;
        dart.ricochetRemaining = volley.wallBounces;
        dart.shotClass = 3;
        dart.upgradeMask = p.upgradeMask;
      }
    }

    if (volley.rank2 >= 3) {
      const prm = spreadParams(ctx, FAMILY_RICOCHET, 3);
      ensureOrbiters(
        ctx,
        p,
        prm.orbitCap ?? 6,
        prm.orbitRadiusFx ?? 5_632,
        prm.orbitAngVelAng ?? 12,
        normalizedBonusDamageSub(volley, ORBIT_HIT_DAMAGE_BPS),
        BLADE_ORBIT_LIFETIME_TICKS,
        true,
        BLADE_ORBITER_KIND,
      );
    }
  },

  onShotHit(ctx, p, shot, enemy, dealtDmgSub) {
    const rankFlak = ownedRank(shot.upgradeMask, FAMILY_FLAK);
    if (rankFlak >= 1 && (shot.fuseMode & FUSE_MODE.ON_HIT) !== 0 && triggerFusePayload(ctx, p, shot, LEGACY_SPREAD_BEHAVIOR)) {
      shot.active = false;
    }
    const rankBuckshot = ownedRank(shot.upgradeMask, FAMILY_BUCKSHOT);
    if (rankBuckshot >= 1 && enemy.bossPartId === null && shot.genDepth === 0) {
      const prm = spreadParams(ctx, FAMILY_BUCKSHOT, rankBuckshot);
      const closeRangeFx = prm.closeRangeFx ?? 0;
      const travelled = absInt(shot.y - shot.originY);
      // Close-range non-boss splash on first contact only (no piercing double-dip).
      if (closeRangeFx > 0 && travelled <= closeRangeFx && shot.hitUids.length <= 1) {
        ctx.nonBossSplash(p, enemy.x, enemy.y, prm.splashRadiusFx ?? 4_096, scaleBps(dealtDmgSub, SPLASH_DAMAGE_BPS), 'splash', shot.hitUids);
      }
    }
  },

  onShotKill() {
    // No spread card keys off kills.
  },

  onFuseTrigger(ctx, p, shot) {
    if (shot.genDepth > 0 || shot.fusePayloadKind !== FUSE_PAYLOAD.SHARDS) return true;
    const rank = ownedRank(shot.upgradeMask, FAMILY_FLAK);
    if (rank < 1) return true;
    const prm = spreadParams(ctx, FAMILY_FLAK, rank);
    const speedFx = maxInt(absInt(shot.vx), absInt(shot.vy));
    spawnShardFan(ctx, p, shot, prm.childCount ?? 3, prm.childSpreadAng ?? 24, shot.angleAng, speedFx, scaleBps(shot.damageSub, SHARD_DAMAGE_BPS), SHARD_MAX_AGE_TICKS);
    if (rank >= 3) {
      // Cluster Barrage: 16 px non-boss blast at the trigger point.
      ctx.nonBossSplash(p, shot.x, shot.y, prm.splashRadiusFx ?? 4_096, scaleBps(shot.damageSub, SPLASH_DAMAGE_BPS), 'splash', shot.hitUids);
    }
    ctx.emitProc(p, 'flak_burst', shot.x, shot.y);
    // FLAK II/III: the primary pellet keeps flying and still hits boss parts normally.
    return prm.primaryContinuesToBoss === true;
  },

  onAnchorPulse() {
    // Spread plants no anchors.
  },

  stepOrbiters(ctx, p) {
    syncOrStepPilotOrbiters(ctx, p, null);
  },

  stepPilot() {
    // Legacy cards had no per-tick hook.
  },
  onGraze() {
    // Legacy cards had no graze hook.
  },
  onBomb() {
    // Legacy cards had no bomb hook.
  },

  hitDamageSub(_ctx, _p, _shot, _e, dmgSub) {
    return dmgSub;
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo: BossHitGeometry) {
    // FLAK shards / blasts, BUCKSHOT splash and Blade Escort orbiters are non-boss; boss geometry = the fan
    // (Breach Cannon cone) + Wide Sweep's 2 outer darts.
    const cone = breachConeBps(tables, ownedRank(mask, FAMILY_BUCKSHOT));
    let e = fanVolleyExpectation(tierDef, cone, BPS_ONE, 0, geo);
    if (ownedRank(mask, FAMILY_RICOCHET) >= 2) {
      const outer = tierDef.emitters[tierDef.emitters.length - 1]!;
      const dmg = wideSweepDartDamageSub(tierDef, tierTotalSub(tierDef), BPS_ONE);
      const spread = wideSweepDartSpreadAng(tierDef, cone);
      for (let i = 0; i < 2; i++) {
        const ang = (768 + divTrunc(spread * (2 * i - 1), 2)) & 1023;
        if (laneHitsTarget(geo.cx, geo.cy, ang, outer.hitboxRadiusFx, laneCenterReachFx(outer.rangeFx, outer.speedFx, 0, outer.hitboxRadiusFx), geo)) e += dmg * BPS_ONE;
      }
    }
    return e;
  },
};

/**
 * Live `spread` handler (Refit v2 Wave 1 gate): fires the bare tier volley for every mask; the boss calibration models
 * every mask as the bare tier (so Overhaul boss hits scale by `T(mask)` alone). Replaced by the spread seat in Wave 2.
 */
export const SPREAD_BEHAVIOR: WeaponBehaviorHandler = createBaseWeaponBehavior((tables, tierDef, level, geo) =>
  LEGACY_SPREAD_BEHAVIOR.bossVolleyExpectation(tables, tierDef, level, 0, geo, false),
);
