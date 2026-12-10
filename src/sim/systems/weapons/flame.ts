/**
 * Fire Sharker v0.7 — `wpn_flame` (HG-9 Torch Bulwark) Overhaul behaviors, IMPLEMENTATION_PLAN_V0.7 §2.2.
 *
 *   NAPALM    I Napalm Carpet (burn DoT + 16 px air+ground non-boss pool) → II Anchored Slag (N2 90t 20 px
 *             range-end anchor, 16 px merge-refresh, cap 4) → III Wildfire Furnace (24 px anchor + 44 px burn leap).
 *   BACKDRAFT I Ordnance Cutter → II Cinder Burst (≤128 px kill 6-shard ring) → III Thermal Aegis Ring
 *             (24 px N3 ordnance-cutting orbiters, cap 6).
 *   LANCE     I Jet Lance (50% cone, 1.25× speed, +1 pierce) → II Plasma Bolt (every 4th volley: long orb
 *             bursting at 290 px into a 7-plume ring) → III Sunspear (full-screen piercing center jet, −1 pair).
 */
import type { WeaponTierDef } from '@content/types';
import { BPS_ONE, PLAYFIELD_H_FX } from '@sim/constants';
import { absInt, divTrunc, fanOffset, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import type { EnemySlot } from '@sim/state/pools';
import {
  FUSE_MODE,
  FUSE_PAYLOAD,
  cardParams,
  ownedRank,
  resetOverhaulVolley,
  VOLLEY_FLAG,
  type BossHitGeometry,
  type OverhaulVolleyState,
  type V07FireParams,
  type V07PilotWeaponView,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
  type WeaponBehaviorHandler,
} from './behavior';
import {
  ANCHOR_PULSE_DAMAGE_BPS,
  SHARD_DAMAGE_BPS,
  SPLASH_DAMAGE_BPS,
  SUNSPEAR_DROP_MIN_LEVEL,
  emitTierVolley,
  ensureOrbiters,
  laneCenterReachFx,
  laneHitsTarget,
  normalizedBonusDamageSub,
  plantOrRefreshAnchor,
  spawnRadialShards,
  spawnShotAt,
  syncOrStepPilotOrbiters,
  tagAnchorOnRangeEnd,
  tagFuse,
  triggerFusePayload,
  createBaseWeaponBehavior,
} from './shared';

const FAMILY_NAPALM = 0;
const FAMILY_BACKDRAFT = 1;
const FAMILY_LANCE = 2;

/** Plasma Bolt orb: 25% of the tier volley, every 4th volley (≤ +6.25% emitted DPS). */
const PLASMA_ORB_BPS = 2_500;
/** Plasma Bolt burst distance (290 px) — deliberately past every tier range cap. */
const PLASMA_ORB_RANGE_FX = 74_240;
const PLASMA_ORB_RADIUS_FX = 1_024;
/** Default every-Nth volley for Plasma Bolt / Sunspear (card `everyNth`). */
const LANCE_SPECIAL_EVERY_NTH = 4;
/** Plasma Bolt orb launch speed (8 px/t) before the Jet Lance speed bonus. */
const PLASMA_ORB_SPEED_FX = 2_048;
/** Cinder Burst ring shard speed (6 px/t). */
const CINDER_SHARD_SPEED_FX = 1_536;
/** Thermal Aegis cutters persist 10 s and are topped up every volley. */
const AEGIS_ORBIT_LIFETIME_TICKS = 600;
const AEGIS_ORBITER_KIND = 1;
/** Thermal Aegis cutter burn on non-boss contacts. */
const AEGIS_BURN_DPS_SUB = 2_400;
const AEGIS_BURN_TICKS = 90;

function flameParams(ctx: V07ShotEmitterContext, family: number, rank: number) {
  return cardParams(ctx.tables, 'wpn_flame', family, rank);
}

function lanceParams(tables: V07WeaponTables, rank: number) {
  return cardParams(tables, 'wpn_flame', FAMILY_LANCE, rank);
}

function lanceEveryNth(tables: V07WeaponTables, rank: number): number {
  return rank >= 2 ? maxInt(1, lanceParams(tables, rank).everyNth ?? LANCE_SPECIAL_EVERY_NTH) : LANCE_SPECIAL_EVERY_NTH;
}

function tierTotalSub(tierDef: WeaponTierDef): number {
  let total = 0;
  for (const em of tierDef.emitters) total += em.damageSub * em.count;
  return total;
}

/** Emitter index range Sunspear drops on its special volley (mirrors `emitTierVolley`), as a bit mask. */
function sunspearSkipMask(tierDef: WeaponTierDef, pairs: number): number {
  let skipMask = 0;
  let dropped = 0;
  for (let i = tierDef.emitters.length - 1; i >= 0 && dropped < pairs; i--) {
    if (tierDef.emitters[i]!.count >= 2) {
      skipMask |= 1 << i;
      dropped += 1;
    }
  }
  return skipMask;
}

/** Ignites every non-boss enemy inside `radiusFx` (air + ground; burn never DoTs boss parts). */
function igniteNonBossInRadius(
  ctx: V07ShotEmitterContext,
  pilot: 0 | 1,
  xFx: number,
  yFx: number,
  radiusFx: number,
  dpsSub: number,
  ticks: number,
): void {
  for (const e of ctx.world.pools.enemies) {
    if (e.bossPartId !== null || !e.shutterOpen || e.hpSub <= 0 || e.leadInTicks > 0) continue;
    const dx = e.x - xFx;
    const dy = e.y - yFx;
    const r = radiusFx + e.radiusFx;
    if (dx * dx + dy * dy > r * r) continue;
    ctx.applyBurn(e, pilot, dpsSub, ticks);
  }
}

function onAegisCutterHit(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, _shot: V07ShotSlotView, e: EnemySlot): void {
  ctx.applyBurn(e, p.pilot, AEGIS_BURN_DPS_SUB, AEGIS_BURN_TICKS);
}

function spawnPlasmaOrb(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, params: V07FireParams, volley: OverhaulVolleyState): void {
  const prm = flameParams(ctx, FAMILY_LANCE, 2);
  const speedFx = scaleBps(PLASMA_ORB_SPEED_FX, volley.speedBps);
  const maxAgeTicks = maxInt(1, divTrunc(PLASMA_ORB_RANGE_FX, maxInt(1, speedFx)));
  const orb = spawnShotAt(ctx, p, p.x, p.y, 768, speedFx, PLASMA_ORB_RADIUS_FX, normalizedBonusDamageSub(volley, PLASMA_ORB_BPS), params.extraPierce + volley.extraPierce, maxAgeTicks, PLASMA_ORB_RANGE_FX);
  if (orb === null) return;
  orb.ordnanceBreaker = params.ordnanceBreaker || volley.ordnanceBreaker;
  orb.shotClass = 1;
  tagFuse(orb, prm.fuseMode ?? (FUSE_MODE.RANGE_END | FUSE_MODE.ON_HIT), FUSE_PAYLOAD.SHARDS, 0, 0);
}

function tagPrimary(
  _ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  _emitter: { readonly shotClass?: number },
  volley: OverhaulVolleyState,
): void {
  if (volley.rank0 >= 2) tagAnchorOnRangeEnd(shot);
}

/* ------------------------------------------------------------------ */
/* LEGACY (pre-Refit v2) card logic — UNREACHABLE, W2 reference only.   */
/* Not registered in `WEAPON_BEHAVIORS`. It reads the OLD family order  */
/* (see the file header) through the NEW catalog keys, so its card      */
/* lookups are meaningless now: read it for primitive usage patterns    */
/* only, and delete it when the flame seat lands its cards.               */
/* ------------------------------------------------------------------ */

/** @deprecated Pre-Refit v2 `flame` card logic (unreachable; W2 reference). */
export const LEGACY_FLAME_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(_tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    const mask = p.upgradeMask;
    volley.rank0 = ownedRank(mask, FAMILY_NAPALM);
    volley.rank1 = ownedRank(mask, FAMILY_BACKDRAFT);
    volley.rank2 = ownedRank(mask, FAMILY_LANCE);
    if (volley.rank1 >= 1) volley.ordnanceBreaker = true;
    if (volley.rank2 >= 1) {
      const prm = lanceParams(_tables, volley.rank2);
      volley.coneBps = prm.coneBps ?? BPS_ONE;
      volley.speedBps = prm.speedBps ?? BPS_ONE;
      volley.extraPierce += prm.pierceBonus ?? 0;
    }
    if (volley.rank2 >= 2 && volley.volleyOrdinal % lanceEveryNth(_tables, volley.rank2) === 0) volley.flags |= VOLLEY_FLAG.SPECIAL;
    if (volley.rank2 >= 3) volley.nozzlePairDelta = lanceParams(_tables, 3).nozzlePairDelta ?? -1;
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    LEGACY_FLAME_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);
    if ((volley.flags & VOLLEY_FLAG.SPECIAL) !== 0 && volley.rank2 >= 2) spawnPlasmaOrb(ctx, p, params, volley);
    if (volley.rank1 >= 3) {
      const prm = flameParams(ctx, FAMILY_BACKDRAFT, 3);
      ensureOrbiters(
        ctx,
        p,
        prm.orbitCap ?? 6,
        prm.orbitRadiusFx ?? 6_144,
        prm.orbitAngVelAng ?? 10,
        normalizedBonusDamageSub(volley, ANCHOR_PULSE_DAMAGE_BPS),
        AEGIS_ORBIT_LIFETIME_TICKS,
        true,
        AEGIS_ORBITER_KIND,
      );
    }
  },

  onShotHit(ctx, p, shot, enemy, dealtDmgSub) {
    if (enemy.bossPartId !== null || shot.genDepth > 0) return;
    const rankNapalm = ownedRank(shot.upgradeMask, FAMILY_NAPALM);
    if (rankNapalm >= 1) {
      const prm = flameParams(ctx, FAMILY_NAPALM, rankNapalm);
      // Napalm Carpet: ignite the victim + 16 px air+ground burn pool (non-boss neighbours).
      if (shot.hitUids.length <= 1) {
        ctx.nonBossSplash(p, enemy.x, enemy.y, prm.splashRadiusFx ?? 4_096, scaleBps(dealtDmgSub, SPLASH_DAMAGE_BPS), 'splash', shot.hitUids);
        igniteNonBossInRadius(ctx, p.pilot, enemy.x, enemy.y, prm.splashRadiusFx ?? 4_096, prm.burnDpsSub ?? 2_400, prm.burnTicks ?? 90);
      }
      // Wildfire Furnace: hitting a burning foe leaps the burn to the nearest non-boss within 44 px.
      if (rankNapalm >= 3 && enemy.burnTicks > 0) {
        const leap = ctx.findNonBossEnemy(enemy.x, enemy.y, prm.secondaryRadiusFx ?? 11_264, shot.hitUids);
        if (leap !== null) ctx.applyBurn(leap, p.pilot, prm.burnDpsSub ?? 2_400, prm.burnTicks ?? 90);
      }
    }
    if (shot.fusePayloadKind === FUSE_PAYLOAD.SHARDS && (shot.fuseMode & FUSE_MODE.ON_HIT) !== 0 && triggerFusePayload(ctx, p, shot, LEGACY_FLAME_BEHAVIOR)) {
      shot.active = false;
    }
  },

  onShotKill(ctx, p, shot, killed, dealtDmgSub) {
    if (ownedRank(shot.upgradeMask, FAMILY_BACKDRAFT) < 2) return;
    const prm = flameParams(ctx, FAMILY_BACKDRAFT, 2);
    const dx = killed.x - p.x;
    const dy = killed.y - p.y;
    const close = prm.closeRangeFx ?? 32_768;
    if (dx * dx + dy * dy > close * close) return;
    // Cinder Burst: 6-shard non-boss ring from the kill.
    spawnRadialShards(ctx, p, killed.x, killed.y, prm.childCount ?? 6, CINDER_SHARD_SPEED_FX, scaleBps(dealtDmgSub, SHARD_DAMAGE_BPS), killed.uid, FUSE_PAYLOAD.SHARDS);
    ctx.emitProc(p, 'cinder_burst', killed.x, killed.y);
  },

  onFuseTrigger(ctx, p, shot) {
    if (shot.genDepth > 0) return true;
    if (shot.fusePayloadKind === FUSE_PAYLOAD.ANCHOR) {
      const rank = ownedRank(shot.upgradeMask, FAMILY_NAPALM);
      const prm = flameParams(ctx, FAMILY_NAPALM, maxInt(2, rank));
      const anchor = plantOrRefreshAnchor(
        ctx,
        p,
        shot.x,
        shot.y,
        prm.anchorTicks ?? 90,
        prm.anchorRadiusFx ?? 5_120,
        prm.anchorPulseTicks ?? 15,
        scaleBps(shot.damageSub, ANCHOR_PULSE_DAMAGE_BPS),
        minInt(prm.anchorCap ?? 4, 4),
        prm.mergeRadiusFx ?? 4_096,
      );
      if (anchor !== null) ctx.emitProc(p, 'slag_anchor', anchor.x, anchor.y);
      return false;
    }
    if (shot.fusePayloadKind === FUSE_PAYLOAD.SHARDS) {
      // Plasma Bolt: 7-plume non-boss ring at 290 px or on impact.
      const prm = flameParams(ctx, FAMILY_LANCE, 2);
      const speedFx = maxInt(absInt(shot.vx), absInt(shot.vy));
      spawnRadialShards(ctx, p, shot.x, shot.y, prm.childCount ?? 7, speedFx, scaleBps(shot.damageSub, SHARD_DAMAGE_BPS), -1, shot.fusePayloadKind);
      ctx.emitProc(p, 'plasma_burst', shot.x, shot.y);
      return false;
    }
    return true;
  },

  onAnchorPulse(ctx, p, shot) {
    const rank = ownedRank(shot.upgradeMask, FAMILY_NAPALM);
    if (rank < 2) return;
    const prm = flameParams(ctx, FAMILY_NAPALM, rank);
    // Slag anchors keep the pool burning: every pulse re-ignites non-boss foes inside the anchor radius.
    igniteNonBossInRadius(ctx, p.pilot, shot.x, shot.y, shot.anchorRadiusFx, prm.burnDpsSub ?? 2_400, prm.burnTicks ?? 90);
  },

  stepOrbiters(ctx, p) {
    syncOrStepPilotOrbiters(ctx, p, onAegisCutterHit);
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

  bossVolleyExpectation(tables, tierDef, level, mask, geo: BossHitGeometry) {
    // NAPALM pools / anchors, BACKDRAFT shards / cutters and Plasma plumes are non-boss; boss geometry =
    // the nozzle fan (Jet Lance cone), Sunspear's special volley (full-screen center jet, Lv 4+ outer-pair
    // trade) and the Plasma Bolt orb, averaged over the every-Nth special cycle.
    const rankLance = ownedRank(mask, FAMILY_LANCE);
    const cone = rankLance >= 1 ? (lanceParams(tables, rankLance).coneBps ?? BPS_ONE) : BPS_ONE;
    const speedBps = rankLance >= 1 ? (lanceParams(tables, rankLance).speedBps ?? BPS_ONE) : BPS_ONE;
    const cap = tierDef.hardRangeCapFx ?? tables.weapons.wpn_flame.hardRangeCapFx ?? 0;
    const nth = lanceEveryNth(tables, rankLance);
    const specialW = rankLance >= 2 ? divTrunc(BPS_ONE, nth) : 0;
    const normalW = BPS_ONE - specialW;
    const sunspear = rankLance >= 3;
    const skipMask = sunspear && level >= SUNSPEAR_DROP_MIN_LEVEL ? sunspearSkipMask(tierDef, -(lanceParams(tables, 3).nozzlePairDelta ?? -1)) : 0;
    let e = 0;
    for (let emIdx = 0; emIdx < tierDef.emitters.length; emIdx++) {
      const em = tierDef.emitters[emIdx]!;
      const spreadAng = scaleBps(em.spreadAng, cone);
      const speedFx = scaleBps(em.speedFx, speedBps);
      const reach = laneCenterReachFx(em.rangeFx, speedFx, cap, em.hitboxRadiusFx);
      const isSpecialCore = sunspear && emIdx === 0 && em.count === 1 && em.spreadAng === 0;
      const x0 = geo.cx + (em.offsetXFx ?? 0);
      for (let i = 0; i < em.count; i++) {
        const ang = (768 + fanOffset(spreadAng, em.count, i)) & 1023;
        const hitNormal = laneHitsTarget(x0, geo.cy, ang, em.hitboxRadiusFx, reach, geo);
        let w = hitNormal ? normalW : 0;
        if (specialW > 0 && (skipMask & (1 << emIdx)) === 0) {
          // The Sunspear jet escapes the hard range cap and flies the full playfield height.
          const hitSpecial = isSpecialCore ? laneHitsTarget(x0, geo.cy, ang, em.hitboxRadiusFx, laneCenterReachFx(PLAYFIELD_H_FX, speedFx, 0, em.hitboxRadiusFx), geo) : hitNormal;
          if (hitSpecial) w += specialW;
        }
        e += em.damageSub * w;
      }
    }
    const orbReach = laneCenterReachFx(PLASMA_ORB_RANGE_FX, scaleBps(PLASMA_ORB_SPEED_FX, speedBps), 0, PLASMA_ORB_RADIUS_FX);
    if (rankLance >= 2 && laneHitsTarget(geo.cx, geo.cy, 768, PLASMA_ORB_RADIUS_FX, orbReach, geo)) {
      e += scaleBps(tierTotalSub(tierDef), PLASMA_ORB_BPS) * specialW;
    }
    return e;
  },
};

/** Exported for the Wave 3.1A ordnance-breaker pass (Cinder Burst ring on cut) — mirrors `onShotKill`. */
export function cinderBurstRingAt(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, x: number, y: number, damageSub: number): number {
  if (ownedRank(p.upgradeMask, FAMILY_BACKDRAFT) < 2) return 0;
  return spawnRadialShards(ctx, p, x, y, 6, CINDER_SHARD_SPEED_FX, scaleBps(damageSub, SHARD_DAMAGE_BPS), -1, FUSE_PAYLOAD.SHARDS);
}

/**
 * Live `flame` handler (Refit v2 Wave 1 gate): fires the bare tier volley for every mask; the boss calibration models
 * every mask as the bare tier (so Overhaul boss hits scale by `T(mask)` alone). Replaced by the flame seat in Wave 2.
 */
export const FLAME_BEHAVIOR: WeaponBehaviorHandler = createBaseWeaponBehavior((tables, tierDef, level, geo) =>
  LEGACY_FLAME_BEHAVIOR.bossVolleyExpectation(tables, tierDef, level, 0, geo, false),
);
