/**
 * Fire Sharker v0.7 — `wpn_flamer` (MK-I Fire Shark) Overhaul behaviors, IMPLEMENTATION_PLAN_V0.7 §2.2.
 *
 *   HYDRA I Hydra Sweep (Lv 1–2 adds a lightweight sweeping pair; Lv 3–6 sweeps in 100t with +10° arc and
 *         ember darts) → II Scorch Trail (sweeping flanks + Hydra darts ignite 24 HP/s non-boss burn at all
 *         Lv 1–6) → III Fire-Ring Whirls (flank +1 pierce + 28 px N3 orbit fireballs, cap 6).
 *   NOVA  I Crown Nova (26 px non-boss core splash, 1/tick/pilot) → II Supernova Crown (every 8th volley an
 *         oversized orb with N1 `TIMER` 22t / impact 4-way split clamped on-screen) → III Solar Flare Anchor
 *         (every 6th volley + 60t 26 px N2 anchor at 22t/impact, 16 px merge-refresh, cap 4).
 *   DRAGON I Dragon Core (core +1 pierce, 20% armor pen) → II Dragon Lance (twin cores fuse into a wide
 *         white-hot beam, ≤120 px bonus) → III Dragon Breath (every 5 s locks all tendrils forward for 1.2 s).
 */
import type { ProjectileEmitterDef, WeaponTierDef } from '@content/types';
import { BPS_ONE } from '@sim/constants';
import { absInt, divTrunc, intSqrt, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import type { EnemySlot } from '@sim/state/pools';
import {
  FUSE_MODE,
  FUSE_PAYLOAD,
  ownedRank,
  PROC_KEY,
  VOLLEY_FLAG,
  cardParams,
  resetOverhaulVolley,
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
  ORBIT_HIT_DAMAGE_BPS,
  SPLASH_DAMAGE_BPS,
  clampAnchorY,
  emitTierVolley,
  ensureOrbiters,
  flamerSweepOffsetAng,
  laneCenterReachFx,
  laneHitsTarget,
  normalizedBonusDamageSub,
  plantOrRefreshAnchor,
  spawnShotAt,
  spawnSplitChildren,
  sweepLaneHitBps,
  syncOrStepPilotOrbiters,
  tagFuse,
  triggerFusePayload,
} from './shared';

const FAMILY_HYDRA = 0;
const FAMILY_NOVA = 1;
const FAMILY_DRAGON = 2;

/** Hydra Sweep: Lv 1–2 fallback sweeping pair geometry (mirrors the Lv 3 flanks). */
const HYDRA_FALLBACK_SPEED_FX = 2_304;
const HYDRA_FALLBACK_RADIUS_FX = 1_152;
const HYDRA_FALLBACK_RANGE_FX = 71_424;
const HYDRA_FALLBACK_DAMAGE_SUB = 250;
const HYDRA_FALLBACK_PERIOD_TICKS = 150;
const HYDRA_FALLBACK_START_ANG = 22;
const HYDRA_FALLBACK_END_ANG = 137;
/** Hydra ember darts: every 3rd volley, 35% of a core emitter, 7 px/t, 24t, non-boss. */
const HYDRA_DART_EVERY_NTH = 3;
const HYDRA_DART_CORE_BPS = 3_500;
const HYDRA_DART_SPEED_FX = 1_792;
const HYDRA_DART_MAX_AGE_TICKS = 24;
/** Scorch Trail / Fire-Ring burn on non-boss contacts (24 HP/s for 90t). */
const SCORCH_BURN_DPS_SUB = 2_400;
const SCORCH_BURN_TICKS = 90;
/** Fire-Ring Whirls fireballs persist 10 s and are topped up every volley. */
const FIRE_RING_LIFETIME_TICKS = 600;
const FIRE_RING_ORBITER_KIND = 2;
/** Dragon Core armor penetration (fraction of `e.armorBps`). */
const DRAGON_CORE_ARMOR_PEN_BPS = 2_000;
/** Dragon Lance: wide fused cores (+2 px) and the ≤120 px close bonus. */
const DRAGON_LANCE_WIDTH_BONUS_FX = 512;
const DRAGON_LANCE_CLOSE_RANGE_FX = 30_720;
const DRAGON_LANCE_CLOSE_BPS = 2_000;
/** Dragon Breath: every 5 s (100 volleys at cd 3) all tendrils lock forward for 1.2 s (24 volleys). */
const DRAGON_BREATH_PERIOD_VOLLEYS = 100;
const DRAGON_BREATH_LOCK_VOLLEYS = 24;
/** Supernova / Solar Flare default orb cadence (card `everyNth`) and the non-boss split share. */
const SUPERNOVA_EVERY_NTH = 8;
const SOLAR_EVERY_NTH = 6;
const SUPERNOVA_SPLIT_CHILD_BPS = 5_000;
/** Oversized Supernova / Solar orb width bonus on the core lanes (mirrors `emitTierVolley`). */
const OVERSIZED_CORE_RADIUS_BONUS_FX = 512;
const ANGLE_UP = 768;

function flamerParams(tables: V07WeaponTables, family: number, rank: number) {
  return cardParams(tables, 'wpn_flamer', family, rank);
}

function supernovaEveryNth(tables: V07WeaponTables): number {
  return maxInt(1, flamerParams(tables, FAMILY_NOVA, 2).everyNth ?? SUPERNOVA_EVERY_NTH);
}

function solarEveryNth(tables: V07WeaponTables): number {
  return maxInt(1, flamerParams(tables, FAMILY_NOVA, 3).everyNth ?? SOLAR_EVERY_NTH);
}

/** Fraction (bps) of volleys that fire the oversized Supernova / Solar orb for the owned NOVA rank. */
function oversizedVolleyBps(tables: V07WeaponTables, rankNova: number): number {
  if (rankNova < 2) return 0;
  const nova = supernovaEveryNth(tables);
  const solar = rankNova >= 3 ? solarEveryNth(tables) : 1;
  const cycle = nova * solar;
  let count = 0;
  for (let v = 1; v <= cycle; v++) {
    if (v % nova === 0 || (rankNova >= 3 && v % solar === 0)) count += 1;
  }
  return divTrunc(count * BPS_ONE, cycle);
}

/**
 * Muzzle travel of a vertical core lane on the tick it first touches the target: the first whole-tick step
 * (`k × speed`, k ≥ 1) reaching the circle-contact point (what Dragon Lance's ≤120 px check reads at impact).
 */
function coreHitTravelFx(x0: number, speedFx: number, radiusFx: number, geo: BossHitGeometry): number {
  const r = radiusFx + geo.tr;
  const lat = absInt(geo.tx - x0);
  const contact = geo.cy - geo.ty - intSqrt(maxInt(0, r * r - lat * lat));
  const speed = maxInt(1, speedFx);
  return maxInt(1, divTrunc(contact + speed - 1, speed)) * speed;
}

function tierHasSweepEmitters(tierDef: WeaponTierDef): boolean {
  for (const em of tierDef.emitters) if ((em.sweepSide ?? 0) !== 0) return true;
  return false;
}

/** Triangle-wave flank offset from `ANGLE_UP` for the Lv 1–2 fallback pair. */
function hydraFallbackOffsetAng(volley: OverhaulVolleyState, cooldownTicks: number): number {
  const period = HYDRA_FALLBACK_PERIOD_TICKS;
  const tick = ((volley.volleyOrdinal - 1) * cooldownTicks) % period;
  const tri = tick < (period >> 1) ? tick : period - tick;
  return HYDRA_FALLBACK_START_ANG + divTrunc(tri * (HYDRA_FALLBACK_END_ANG - HYDRA_FALLBACK_START_ANG), period >> 1);
}

function spawnHydraDart(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, tierDef: WeaponTierDef, volley: OverhaulVolleyState, params: V07FireParams, side: -1 | 1): void {
  const core = tierDef.emitters[0]!;
  const sideEmitter = tierDef.emitters[tierDef.emitters.length - 1]!;
  const offAng = tierHasSweepEmitters(tierDef) ? flamerSweepOffsetAng(tierDef, sideEmitter, volley) : 120;
  const ang = (ANGLE_UP + side * offAng) & 1023;
  const dmg = scaleBps(scaleBps(core.damageSub, HYDRA_DART_CORE_BPS), params.dmgBps);
  const dart = spawnShotAt(ctx, p, p.x + side * 2_048, p.y, ang, HYDRA_DART_SPEED_FX, 512, dmg, 0, HYDRA_DART_MAX_AGE_TICKS, HYDRA_DART_SPEED_FX * HYDRA_DART_MAX_AGE_TICKS);
  if (dart === null) return;
  dart.genDepth = 1;
  dart.isShrapnel = true;
  dart.shotClass = 2;
  dart.upgradeMask = p.upgradeMask;
}

function onFireRingHit(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, _shot: V07ShotSlotView, e: EnemySlot): void {
  ctx.applyBurn(e, p.pilot, SCORCH_BURN_DPS_SUB, SCORCH_BURN_TICKS);
}

function tagPrimary(
  ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: ProjectileEmitterDef,
  volley: OverhaulVolleyState,
): void {
  const isCoreLane = emitter.shotClass === 1 || (emitter.sweepSide ?? 0) === 0;
  if (volley.rank0 >= 3 && emitter.shotClass === 2) shot.pierceRemaining += 1;
  if (volley.rank2 >= 1 && isCoreLane) {
    shot.pierceRemaining += 1;
    shot.armorPenBps = maxInt(shot.armorPenBps, DRAGON_CORE_ARMOR_PEN_BPS);
  }
  if (volley.rank2 >= 2 && isCoreLane) shot.radiusFx += DRAGON_LANCE_WIDTH_BONUS_FX;
  if (volley.rank1 >= 2 && (volley.flags & VOLLEY_FLAG.OVERSIZED_CORE) !== 0 && isCoreLane && emitter.count === 1) {
    // Supernova Crown: 22t timer / impact 4-way split; Solar Flare orbs additionally carry anchor intent
    // in their (otherwise unused) anchor fields, consumed by `onFuseTrigger`.
    const prm = flamerParams(ctx.tables, FAMILY_NOVA, 2);
    tagFuse(shot, prm.fuseMode ?? (FUSE_MODE.TIMER | FUSE_MODE.ON_HIT), FUSE_PAYLOAD.SPLIT, 0, prm.fuseTicks ?? 22);
    if ((volley.flags & VOLLEY_FLAG.SOLAR) !== 0) {
      const solarPrm = flamerParams(ctx.tables, FAMILY_NOVA, 3);
      shot.anchorTicksRemaining = solarPrm.anchorTicks ?? 60;
      shot.anchorRadiusFx = solarPrm.anchorRadiusFx ?? 6_656;
      shot.anchorPulseInterval = solarPrm.anchorPulseTicks ?? 15;
    }
  }
}

export const FLAMER_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    const mask = p.upgradeMask;
    volley.rank0 = ownedRank(mask, FAMILY_HYDRA);
    volley.rank1 = ownedRank(mask, FAMILY_NOVA);
    volley.rank2 = ownedRank(mask, FAMILY_DRAGON);
    if (volley.rank0 >= 1 && tierHasSweepEmitters(tierDef)) {
      const prm = flamerParams(tables, FAMILY_HYDRA, 1);
      volley.sweepPeriodTicks = prm.periodTicks ?? 100;
      volley.sweepArcBonusAng = prm.sweepArcBonusAng ?? 28;
    }
    if (volley.rank1 >= 2 && volley.volleyOrdinal % supernovaEveryNth(tables) === 0) volley.flags |= VOLLEY_FLAG.SPECIAL;
    if (volley.rank1 >= 3 && volley.volleyOrdinal % solarEveryNth(tables) === 0) volley.flags |= VOLLEY_FLAG.SOLAR;
    if ((volley.flags & (VOLLEY_FLAG.SPECIAL | VOLLEY_FLAG.SOLAR)) !== 0) volley.flags |= VOLLEY_FLAG.OVERSIZED_CORE;
    if (volley.rank2 >= 3 && volley.volleyOrdinal % DRAGON_BREATH_PERIOD_VOLLEYS < DRAGON_BREATH_LOCK_VOLLEYS) {
      volley.flags |= VOLLEY_FLAG.LOCK_FORWARD;
    }
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    FLAMER_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);

    if (volley.rank0 >= 1) {
      if (!tierHasSweepEmitters(tierDef)) {
        // Hydra Sweep Lv 1–2 fallback: a lightweight sweeping pair with no sweep tier to accelerate.
        const offAng = hydraFallbackOffsetAng(volley, tierDef.cooldownTicks);
        const maxAgeTicks = maxInt(1, divTrunc(HYDRA_FALLBACK_RANGE_FX, HYDRA_FALLBACK_SPEED_FX));
        for (let side = -1; side <= 1; side += 2) {
          const ang = (ANGLE_UP + side * offAng) & 1023;
          const pair = spawnShotAt(ctx, p, p.x + side * 2_048, p.y, ang, HYDRA_FALLBACK_SPEED_FX, HYDRA_FALLBACK_RADIUS_FX, scaleBps(HYDRA_FALLBACK_DAMAGE_SUB, params.dmgBps), 1, maxAgeTicks, HYDRA_FALLBACK_RANGE_FX);
          if (pair === null) break;
          pair.shotClass = 2;
          pair.tendrilIdx = side < 0 ? 2 : 3;
          if (volley.rank0 >= 3) pair.pierceRemaining += 1;
        }
      } else if (volley.volleyOrdinal % HYDRA_DART_EVERY_NTH === 0) {
        // Lv 3–6: periodic ember darts trail the flanking sweep angles (non-boss, igniting with Scorch Trail).
        spawnHydraDart(ctx, p, tierDef, volley, params, -1);
        spawnHydraDart(ctx, p, tierDef, volley, params, 1);
      }
    }

    if (volley.rank0 >= 3) {
      const ring = flamerParams(ctx.tables, FAMILY_HYDRA, 3);
      ensureOrbiters(ctx, p, ring.orbitCap ?? 6, ring.orbitRadiusFx ?? 7_168, ring.orbitAngVelAng ?? 10, normalizedBonusDamageSub(volley, ORBIT_HIT_DAMAGE_BPS), FIRE_RING_LIFETIME_TICKS, false, FIRE_RING_ORBITER_KIND);
    }
  },

  onShotHit(ctx, p, shot, enemy, dealtDmgSub) {
    const isFlankOrDart = shot.shotClass === 2;
    if (shot.genDepth > 0 && !isFlankOrDart) return;
    const mask = shot.upgradeMask;
    // Scorch Trail: sweeping flanks and Hydra darts ignite non-boss foes at every level.
    if (ownedRank(mask, FAMILY_HYDRA) >= 2 && enemy.bossPartId === null && isFlankOrDart && shot.hitUids.length <= 1) {
      const prm = flamerParams(ctx.tables, FAMILY_HYDRA, 2);
      ctx.applyBurn(enemy, p.pilot, prm.burnDpsSub ?? SCORCH_BURN_DPS_SUB, prm.burnTicks ?? SCORCH_BURN_TICKS);
    }
    // Crown Nova: 26 px non-boss core splash, 1/tick/pilot.
    if (ownedRank(mask, FAMILY_NOVA) >= 1 && enemy.bossPartId === null && shot.genDepth === 0 && shot.shotClass === 1 && shot.hitUids.length <= 1) {
      const prm = flamerParams(ctx.tables, FAMILY_NOVA, 1);
      if (ctx.procAllowed(p, PROC_KEY.CROWN_NOVA, prm.procsPerTick ?? 1) && ctx.nonBossSplash(p, enemy.x, enemy.y, prm.splashRadiusFx ?? 6_656, scaleBps(dealtDmgSub, SPLASH_DAMAGE_BPS), 'splash', shot.hitUids) > 0) {
        ctx.emitProc(p, 'crown_nova', enemy.x, enemy.y);
      }
    }
    // Dragon Lance: white-hot fused cores gain +20% within 120 px of the muzzle (boss rail-gated).
    if (ownedRank(mask, FAMILY_DRAGON) >= 2 && shot.genDepth === 0 && shot.shotClass === 1 && absInt(shot.y - shot.originY) <= DRAGON_LANCE_CLOSE_RANGE_FX) {
      ctx.damageEnemy(p, enemy, scaleBps(dealtDmgSub, DRAGON_LANCE_CLOSE_BPS), 'shot');
    }
    if (shot.fuseMode !== FUSE_MODE.NONE && shot.genDepth === 0 && triggerFusePayload(ctx, p, shot, FLAMER_BEHAVIOR)) shot.active = false;
  },

  onShotKill() {
    // No flamer card keys off kills.
  },

  onFuseTrigger(ctx, p, shot) {
    if (shot.genDepth > 0 || shot.fusePayloadKind !== FUSE_PAYLOAD.SPLIT) return true;
    const novaPrm = flamerParams(ctx.tables, FAMILY_NOVA, 2);
    // Supernova Crown: 4-way non-boss crowd-clear shards (0 boss-part damage, like every N1 split child);
    // children are clamped on-screen so the ring never leaves the field.
    spawnSplitChildren(ctx, p, shot, novaPrm.childCount ?? 4, novaPrm.childSpreadAng ?? 256, SUPERNOVA_SPLIT_CHILD_BPS, false, false);
    for (const s of ctx.world.pools.playerShots) {
      const child = s as V07ShotSlotView;
      if (child.active && child.pilot === p.pilot && child.genDepth === 1 && child.spawnedTick === ctx.world.tick) child.y = clampAnchorY(child.y);
    }
    ctx.emitProc(p, 'supernova_split', shot.x, shot.y);
    if (ownedRank(shot.upgradeMask, FAMILY_NOVA) >= 3 && shot.anchorTicksRemaining > 0) {
      // Solar Flare Anchor: the burst plants a 26 px solar anchor for 60t at the clamped burst point.
      const solarPrm = flamerParams(ctx.tables, FAMILY_NOVA, 3);
      const anchor = plantOrRefreshAnchor(ctx, p, shot.x, clampAnchorY(shot.y), shot.anchorTicksRemaining, shot.anchorRadiusFx, shot.anchorPulseInterval, scaleBps(shot.damageSub, SPLASH_DAMAGE_BPS), minInt(solarPrm.anchorCap ?? 4, 4), solarPrm.mergeRadiusFx ?? 4_096);
      if (anchor !== null) ctx.emitProc(p, 'solar_flare', anchor.x, anchor.y);
    }
    // The oversized core orb keeps flying after its 22t timer burst (like FLAK II/III pellets) and still
    // hits boss parts normally, so a far boss never loses the primary hit; an impact burst is consumed by
    // the regular boss pierce stop.
    return true;
  },

  onAnchorPulse() {
    // Solar anchors pulse through the generic N2 non-boss damage ring only.
  },

  stepOrbiters(ctx, p) {
    syncOrStepPilotOrbiters(ctx, p, onFireRingHit);
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo: BossHitGeometry) {
    // Hydra darts, Scorch burns, Fire-Ring orbiters, Crown Nova splash, Supernova shards and Solar anchors are
    // non-boss; boss geometry = core lanes (Dragon width, oversized orb volleys, Dragon Lance ≤120 px bonus),
    // the triangle-wave flank sweeps (Hydra arc bonus, Dragon Breath forward lock) and the Lv 1–2 Hydra pair.
    const rankHydra = ownedRank(mask, FAMILY_HYDRA);
    const rankNova = ownedRank(mask, FAMILY_NOVA);
    const rankDragon = ownedRank(mask, FAMILY_DRAGON);
    const sweep = tierHasSweepEmitters(tierDef);
    const arcBonus = rankHydra >= 1 && sweep ? (flamerParams(tables, FAMILY_HYDRA, 1).sweepArcBonusAng ?? 28) : 0;
    const widthBonus = rankDragon >= 2 ? DRAGON_LANCE_WIDTH_BONUS_FX : 0;
    const oversizedW = oversizedVolleyBps(tables, rankNova);
    const lockW = rankDragon >= 3 ? divTrunc(DRAGON_BREATH_LOCK_VOLLEYS * BPS_ONE, DRAGON_BREATH_PERIOD_VOLLEYS) : 0;
    let e = 0;
    for (const em of tierDef.emitters) {
      const side = em.sweepSide ?? 0;
      const x0 = geo.cx + (em.offsetXFx ?? 0);
      if (side === 0) {
        const radius = em.hitboxRadiusFx + widthBonus;
        const hitNormal = laneHitsTarget(x0, geo.cy, ANGLE_UP, radius, laneCenterReachFx(em.rangeFx, em.speedFx, 0, radius), geo);
        const bigRadius = radius + OVERSIZED_CORE_RADIUS_BONUS_FX;
        const hitOversized = oversizedW > 0 ? laneHitsTarget(x0, geo.cy, ANGLE_UP, bigRadius, laneCenterReachFx(em.rangeFx, em.speedFx, 0, bigRadius), geo) : hitNormal;
        const w = (hitNormal ? BPS_ONE - oversizedW : 0) + (hitOversized ? oversizedW : 0);
        let dmg = em.damageSub * em.count;
        if (rankDragon >= 2 && em.shotClass === 1 && hitNormal && coreHitTravelFx(x0, em.speedFx, radius, geo) <= DRAGON_LANCE_CLOSE_RANGE_FX) {
          dmg = scaleBps(dmg, BPS_ONE + DRAGON_LANCE_CLOSE_BPS);
        }
        e += dmg * w;
      } else {
        const a0 = em.sweepStartAng ?? 22;
        const a1 = (em.sweepEndAng ?? 171) + arcBonus;
        const reach = laneCenterReachFx(em.rangeFx, em.speedFx, 0, em.hitboxRadiusFx);
        const sweepBps = sweepLaneHitBps(x0, geo.cy, side, a0, a1, em.hitboxRadiusFx, reach, geo);
        const lockHit = lockW > 0 && laneHitsTarget(x0, geo.cy, ANGLE_UP, em.hitboxRadiusFx, reach, geo);
        e += em.damageSub * (scaleBps(sweepBps, BPS_ONE - lockW) + (lockHit ? lockW : 0));
      }
    }
    if (rankHydra >= 1 && !sweep) {
      for (let side = -1; side <= 1; side += 2) {
        const w = sweepLaneHitBps(geo.cx + side * 2_048, geo.cy, side, HYDRA_FALLBACK_START_ANG, HYDRA_FALLBACK_END_ANG, HYDRA_FALLBACK_RADIUS_FX, laneCenterReachFx(HYDRA_FALLBACK_RANGE_FX, HYDRA_FALLBACK_SPEED_FX, 0, HYDRA_FALLBACK_RADIUS_FX), geo);
        e += HYDRA_FALLBACK_DAMAGE_SUB * w;
      }
    }
    return e;
  },
};
