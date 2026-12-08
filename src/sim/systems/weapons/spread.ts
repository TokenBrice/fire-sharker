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
import { absInt, divTrunc, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import {
  FUSE_MODE,
  FUSE_PAYLOAD,
  cardParams,
  ownedRank,
  resetOverhaulVolley,
  type OverhaulVolleyState,
  type V07PilotWeaponView,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type WeaponBehaviorHandler,
} from './behavior';
import {
  SHARD_DAMAGE_BPS,
  SHARD_MAX_AGE_TICKS,
  SPLASH_DAMAGE_BPS,
  ORBIT_HIT_DAMAGE_BPS,
  emitTierVolley,
  ensureOrbiters,
  normalizedBonusDamageSub,
  spawnShardFan,
  spawnShotAt,
  syncOrStepPilotOrbiters,
  tagFuse,
  triggerFusePayload,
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

export const SPREAD_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(_tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    const mask = p.upgradeMask;
    volley.rank0 = ownedRank(mask, FAMILY_FLAK);
    volley.rank1 = ownedRank(mask, FAMILY_BUCKSHOT);
    volley.rank2 = ownedRank(mask, FAMILY_RICOCHET);
    if (volley.rank1 >= 3) volley.coneBps = 7_800;
    if (volley.rank2 >= 1) volley.wallBounces = 1;
    if (volley.rank2 >= 3) volley.wallBounces = 2;
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    SPREAD_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);

    if (volley.rank2 >= 2) {
      // Wide Sweep: +2 tierTotal-normalized outer darts at the outer fan angle (0 % far falloff).
      const outer = tierDef.emitters[tierDef.emitters.length - 1]!;
      const dmg = minInt(scaleBps(outer.damageSub, params.dmgBps), normalizedBonusDamageSub(volley, WIDE_SWEEP_DART_BPS));
      const spread = minInt(280, scaleBps(outer.spreadAng, volley.coneBps) + WIDE_SWEEP_EXTRA_ANG);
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
    if (rankFlak >= 1 && (shot.fuseMode & FUSE_MODE.ON_HIT) !== 0 && triggerFusePayload(ctx, p, shot, SPREAD_BEHAVIOR)) {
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
};
