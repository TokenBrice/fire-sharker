/**
 * Fire Sharker v0.7 — `wpn_beam` (PL-7 Prism Lancer) Overhaul behaviors, IMPLEMENTATION_PLAN_V0.7 §2.2.
 *
 *   RAILBEAM  I Shock-Rail (+2 px core width, +2 rail pierce, 14 px non-boss shock-wake at all Lv 1–6) →
 *             II Harmonic Lock (sustained-target ramp +8% max; perpendicular wave pulse every 20 lock hits) →
 *             III Rail Cannon (every 90t a supersonic 28 px/t heavy lance slug inside the +8% ΔDPS share).
 *   ARC       I Arc-Chain Laser (2 hops 56 px, ≤1 boss hop 12%) → II Prism Nova (+1 non-boss hop + 4-way
 *             kill sparks) → III Tesla Pylon (every 10th hit via `beamHitRemainder` plants a 75t 48 px N2
 *             pylon, 16 px merge-refresh, cap 4, dedicated 4-bolt pulse budget).
 *   REFRACTION I Refraction Prism (±7° tierTotal-normalized flank beams) → II Prism Split (`ON_HIT` 2-way
 *             ±18° non-boss split, cap 16) → III Kaleidoscope Array (±14° wide non-boss flanks + piercing splits).
 */
import type { WeaponTierDef } from '@content/types';
import { BPS_ONE, PLAYFIELD_H_FX } from '@sim/constants';
import { divTrunc, fanOffset, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import {
  FUSE_MODE,
  FUSE_PAYLOAD,
  ownedRank,
  PROC_KEY,
  VOLLEY_FLAG,
  cardBossDpsDeltaBps,
  cardParams,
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
  ARC_NONBOSS_HOP_BPS,
  SHARD_DAMAGE_BPS,
  SPLASH_DAMAGE_BPS,
  TESLA_BOLT_BPS,
  clampAnchorY,
  emitTierVolley,
  laneCenterReachFx,
  laneHitsTarget,
  normalizedBonusDamageSub,
  plantOrRefreshAnchor,
  spawnRadialShards,
  spawnShotAt,
  spawnSplitChildren,
  syncOrStepPilotOrbiters,
  tagFuse,
  triggerFusePayload,
  createBaseWeaponBehavior,
} from './shared';

const FAMILY_RAIL = 0;
const FAMILY_ARC = 1;
const FAMILY_REFR = 2;

/** Shock-Rail core width bonus (+2 px) on every core lane. */
const RAIL_CORE_WIDTH_BONUS_FX = 512;
/** Harmonic Lock ramp: +40 bps per lock hit up to 20 hits (+8% max), pulse every 20 hits. */
const HARMONIC_RAMP_MAX_HITS = 20;
/** Harmonic wave pulse: perpendicular non-boss rays (6 px/t, 48 px reach). */
const HARMONIC_PULSE_SPEED_FX = 1_536;
const HARMONIC_PULSE_RANGE_FX = 12_288;
const HARMONIC_PULSE_MAX_AGE_TICKS = 8;
/** Rail Cannon slug geometry (28 px/t heavy lance, full playfield reach). */
const RAIL_SLUG_SPEED_FX = 7_168;
const RAIL_SLUG_RADIUS_FX = 1_024;
/** Harmonic Lock default ramp ceiling (card `rampMaxBps`). */
const HARMONIC_RAMP_MAX_BPS = 800;
/** Prism Split children carry 50% of the beam hit each (non-boss). */
const PRISM_SPLIT_CHILD_BPS = 5_000;
/** Prism Nova kill sparks (8 px/t). */
const NOVA_SPARK_SPEED_FX = 2_048;
/** Tesla Pylon: every Nth primary beam hit plants / refreshes a pylon. */
const TESLA_EVERY_NTH_HIT = 10;
const ANGLE_UP = 768;
const ANGLE_RIGHT = 0;
const ANGLE_LEFT = 512;

const NO_UIDS: readonly number[] = [];

function beamParams(tables: V07WeaponTables, family: number, rank: number) {
  return cardParams(tables, 'wpn_beam', family, rank);
}

/** Shock-Rail core width bonus (card `coreWidthBonusFx`). */
function railWidthBonusFx(tables: V07WeaponTables, rankRail: number): number {
  return rankRail >= 1 ? (beamParams(tables, FAMILY_RAIL, rankRail).coreWidthBonusFx ?? RAIL_CORE_WIDTH_BONUS_FX) : 0;
}

/** Harmonic Lock ramp ceiling (card `rampMaxBps`) and the per-hit step that reaches it over `everyNth` lock hits. */
function harmonicRampMaxBps(tables: V07WeaponTables, rankRail: number): number {
  return rankRail >= 2 ? (beamParams(tables, FAMILY_RAIL, rankRail).rampMaxBps ?? HARMONIC_RAMP_MAX_BPS) : 0;
}

function harmonicRampHits(tables: V07WeaponTables, rankRail: number): number {
  return rankRail >= 2 ? maxInt(1, beamParams(tables, FAMILY_RAIL, rankRail).everyNth ?? HARMONIC_RAMP_MAX_HITS) : HARMONIC_RAMP_MAX_HITS;
}

/** Rail Cannon period in volleys at the tier cadence. */
function railPeriodVolleys(tables: V07WeaponTables, tierCooldownTicks: number): number {
  return maxInt(1, divTrunc(beamParams(tables, FAMILY_RAIL, 3).periodTicks ?? 90, maxInt(1, tierCooldownTicks)));
}

/** Rail Cannon slug: the card's declared boss ΔDPS share of the period's base volley damage. */
function railSlugDamageSub(tables: V07WeaponTables, tierTotalDmgSub: number, periodVolleys: number): number {
  return scaleBps(tierTotalDmgSub * periodVolleys, cardBossDpsDeltaBps(tables, 'wpn_beam', FAMILY_RAIL, 3));
}

/** Refraction flank beam: each flank carries Refraction Prism's declared share of the tier volley. */
function refrFlankBps(tables: V07WeaponTables): number {
  return cardBossDpsDeltaBps(tables, 'wpn_beam', FAMILY_REFR, 1);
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
  emitter: { readonly shotClass?: number },
  volley: OverhaulVolleyState,
): void {
  if (volley.rank0 >= 1 && emitter.shotClass === 1) shot.radiusFx += railWidthBonusFx(ctx.tables, volley.rank0);
  if (volley.rank2 >= 2) tagFuse(shot, FUSE_MODE.ON_HIT, FUSE_PAYLOAD.SPLIT, 0, 0);
}

/** Spawns a Rail Cannon lance slug (every `periodTicks`, converted to volleys at the tier cadence). */
function spawnRailSlug(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, tierCooldownTicks: number, volley: OverhaulVolleyState): void {
  const prm = beamParams(ctx.tables, FAMILY_RAIL, 3);
  const dmg = railSlugDamageSub(ctx.tables, volley.tierTotalDmgSub, railPeriodVolleys(ctx.tables, tierCooldownTicks));
  const slug = spawnShotAt(ctx, p, p.x, p.y, ANGLE_UP, prm.projectileSpeedFx ?? RAIL_SLUG_SPEED_FX, RAIL_SLUG_RADIUS_FX, dmg, 99, 60, PLAYFIELD_H_FX);
  if (slug === null) return;
  slug.shotClass = 1;
  ctx.emitProc(p, 'rail_slug', p.x, p.y);
}

/** Two perpendicular non-boss rays leaving the hit point (Harmonic wave pulse). */
function spawnWavePulse(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, enemyX: number, enemyY: number, dealtDmgSub: number): void {
  for (let side = 0; side < 2; side++) {
    const ang = side === 0 ? ANGLE_RIGHT : ANGLE_LEFT;
    const ray = spawnShotAt(ctx, p, enemyX, enemyY, ang, HARMONIC_PULSE_SPEED_FX, 512, scaleBps(dealtDmgSub, SHARD_DAMAGE_BPS), 0, HARMONIC_PULSE_MAX_AGE_TICKS, HARMONIC_PULSE_RANGE_FX);
    if (ray === null) return;
    ray.genDepth = 1;
    ray.isShrapnel = true;
    ray.upgradeMask = shot.upgradeMask;
    ray.shotClass = 3;
  }
  ctx.emitProc(p, 'harmonic_pulse', enemyX, enemyY);
}

/* ------------------------------------------------------------------ */
/* LEGACY (pre-Refit v2) card logic — UNREACHABLE, W2 reference only.   */
/* Not registered in `WEAPON_BEHAVIORS`. It reads the OLD family order  */
/* (see the file header) through the NEW catalog keys, so its card      */
/* lookups are meaningless now: read it for primitive usage patterns    */
/* only, and delete it when the beam seat lands its cards.               */
/* ------------------------------------------------------------------ */

/** @deprecated Pre-Refit v2 `beam` card logic (unreachable; W2 reference). */
export const LEGACY_BEAM_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    const mask = p.upgradeMask;
    volley.rank0 = ownedRank(mask, FAMILY_RAIL);
    volley.rank1 = ownedRank(mask, FAMILY_ARC);
    volley.rank2 = ownedRank(mask, FAMILY_REFR);
    if (volley.rank0 >= 1) volley.extraPierce += beamParams(tables, FAMILY_RAIL, volley.rank0).pierceBonus ?? 2;
    if (volley.rank0 >= 3 && volley.volleyOrdinal % railPeriodVolleys(tables, tierDef.cooldownTicks) === 0) volley.flags |= VOLLEY_FLAG.SPECIAL;
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    LEGACY_BEAM_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);
    if ((volley.flags & VOLLEY_FLAG.SPECIAL) !== 0 && volley.rank0 >= 3) spawnRailSlug(ctx, p, tierDef.cooldownTicks, volley);

    if (volley.rank2 >= 1) {
      const prm = beamParams(ctx.tables, FAMILY_REFR, volley.rank2);
      const core = tierDef.emitters[0]!;
      const dmg = normalizedBonusDamageSub(volley, refrFlankBps(ctx.tables));
      const maxAgeTicks = maxInt(1, divTrunc(core.rangeFx, maxInt(1, core.speedFx)));
      for (let side = 0; side < 2; side++) {
        const ang = (ANGLE_UP + (side === 0 ? -1 : 1) * (prm.flankAng ?? 20)) & 1023;
        const flank = spawnShotAt(ctx, p, p.x, p.y, ang, core.speedFx, 512, dmg, 1, maxAgeTicks, core.rangeFx);
        if (flank === null) break;
        flank.shotClass = 3;
        // Kaleidoscope Array: flanks widen to ±14° and become non-boss-only.
        flank.isShrapnel = volley.rank2 >= 3;
      }
    }
  },

  onShotHit(ctx, p, shot, enemy, dealtDmgSub) {
    if (shot.genDepth > 0) return;
    const mask = shot.upgradeMask;
    const rankRail = ownedRank(mask, FAMILY_RAIL);
    if (rankRail >= 1 && enemy.bossPartId === null && shot.hitUids.length <= 1 && ctx.procAllowed(p, PROC_KEY.SHOCK_WAKE, 1)) {
      // Shock-Rail: 14 px non-boss shock-wake at every level.
      const prm = beamParams(ctx.tables, FAMILY_RAIL, 1);
      if (ctx.nonBossSplash(p, enemy.x, enemy.y, prm.splashRadiusFx ?? 3_584, scaleBps(dealtDmgSub, SPLASH_DAMAGE_BPS), 'splash', shot.hitUids) > 0) {
        ctx.emitProc(p, 'shock_wake', enemy.x, enemy.y);
      }
    }
    if (rankRail >= 2) {
      // Harmonic Lock: sustained target ramp (+8% at 20 lock hits) + wave pulse every 20 lock hits.
      if (p.beamResonanceTargetUid === enemy.uid) p.beamResonanceHits = minInt(p.beamResonanceHits + 1, 120);
      else {
        p.beamResonanceTargetUid = enemy.uid;
        p.beamResonanceHits = 1;
      }
      const rampHits = harmonicRampHits(ctx.tables, rankRail);
      const rampBps = divTrunc(minInt(p.beamResonanceHits, rampHits) * harmonicRampMaxBps(ctx.tables, rankRail), rampHits);
      if (rampBps > 0) ctx.damageEnemy(p, enemy, scaleBps(dealtDmgSub, rampBps), 'arc');
      if (p.beamResonanceHits % rampHits === 0) spawnWavePulse(ctx, p, shot, enemy.x, enemy.y, dealtDmgSub);
    }

    const rankArc = ownedRank(mask, FAMILY_ARC);
    // One arc per shot: the first impact only (the hit ring already holds exactly this target).
    if (rankArc >= 1 && shot.hitUids.length === 1) {
      const prm = beamParams(ctx.tables, FAMILY_ARC, rankArc);
      ctx.arcChain(p, enemy.x, enemy.y, shot.hitUids, dealtDmgSub, prm.arcHops ?? 2, prm.arcRangeFx ?? 14_336, ARC_NONBOSS_HOP_BPS, prm.arcBossHopsMax ?? 1, prm.arcBossHopBps ?? 1_200);
    }
    if (rankArc >= 3) {
      // Tesla Pylon: every 10th beam hit (across targets) plants / refreshes a pylon at the hit point.
      p.beamHitRemainder = (p.beamHitRemainder + 1) % TESLA_EVERY_NTH_HIT;
      if (p.beamHitRemainder === 0) {
        const prm = beamParams(ctx.tables, FAMILY_ARC, 3);
        const anchor = plantOrRefreshAnchor(
          ctx,
          p,
          enemy.x,
          clampAnchorY(enemy.y),
          prm.anchorTicks ?? 75,
          prm.anchorRadiusFx ?? 12_288,
          prm.anchorPulseTicks ?? 15,
          scaleBps(dealtDmgSub, TESLA_BOLT_BPS),
          prm.anchorCap ?? 4,
          prm.mergeRadiusFx ?? 4_096,
        );
        if (anchor !== null) ctx.emitProc(p, 'tesla_pylon', anchor.x, anchor.y);
      }
    }

    if (shot.fusePayloadKind === FUSE_PAYLOAD.SPLIT && (shot.fuseMode & FUSE_MODE.ON_HIT) !== 0 && triggerFusePayload(ctx, p, shot, LEGACY_BEAM_BEHAVIOR)) {
      shot.active = false;
    }
  },

  onShotKill(ctx, p, shot, killed, dealtDmgSub) {
    if (ownedRank(shot.upgradeMask, FAMILY_ARC) < 2) return;
    spawnRadialShards(ctx, p, killed.x, killed.y, 4, NOVA_SPARK_SPEED_FX, scaleBps(dealtDmgSub, SHARD_DAMAGE_BPS), killed.uid, FUSE_PAYLOAD.SHARDS);
    ctx.emitProc(p, 'prism_nova', killed.x, killed.y);
  },

  onFuseTrigger(ctx, p, shot) {
    if (shot.genDepth > 0 || shot.fusePayloadKind !== FUSE_PAYLOAD.SPLIT) return true;
    const rank = ownedRank(shot.upgradeMask, FAMILY_REFR);
    const prm = beamParams(ctx.tables, FAMILY_REFR, maxInt(2, rank));
    // Prism Split cap 16: with the per-pilot split pool full the beam flies on unsplit, deterministically.
    if (ctx.countPilotChildShots(p, FUSE_PAYLOAD.SPLIT) >= (prm.subShotCap ?? 16)) return true;
    const spawned = spawnSplitChildren(ctx, p, shot, prm.childCount ?? 2, prm.childSpreadAng ?? 51, PRISM_SPLIT_CHILD_BPS, false, false);
    if (spawned > 0 && rank >= 3) {
      // Kaleidoscope: split rays pierce.
      for (const s of ctx.world.pools.playerShots) {
        const child = s as V07ShotSlotView;
        if (child.active && child.pilot === p.pilot && child.genDepth === 1 && child.fusePayloadKind === FUSE_PAYLOAD.SPLIT && child.spawnedTick === ctx.world.tick) {
          child.pierceRemaining = prm.pierceBonus ?? 1;
        }
      }
    }
    // The beam itself keeps travelling and hitting (boss parts included).
    return true;
  },

  onAnchorPulse(ctx, p, shot) {
    if (ownedRank(p.upgradeMask, FAMILY_ARC) < 3) return;
    const prm = beamParams(ctx.tables, FAMILY_ARC, 3);
    if (shot.anchorRadiusFx !== (prm.anchorRadiusFx ?? 12_288)) return;
    // Tesla Pylon: dedicated 4-bolt arc budget per pulse (≤ 1 boss hop at 12%).
    ctx.arcChain(p, shot.x, shot.y, NO_UIDS, shot.damageSub, prm.arcBoltsPerTick ?? 4, shot.anchorRadiusFx, BPS_ONE, prm.arcBossHopsMax ?? 1, prm.arcBossHopBps ?? 1_200);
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
    // ARC hops (other parts only), Prism Split rays, wave pulses and Kaleidoscope flanks are non-boss on the
    // struck part; boss geometry = the vertical lanes (Shock-Rail core width), Refraction flanks (ranks I–II),
    // the Rail Cannon slug (averaged over its period) and the steady-state Harmonic Lock ramp.
    const rankRail = ownedRank(mask, FAMILY_RAIL);
    const rankRefr = ownedRank(mask, FAMILY_REFR);
    const widthBonus = railWidthBonusFx(tables, rankRail);
    let e = 0;
    for (const em of tierDef.emitters) {
      const radius = em.hitboxRadiusFx + (em.shotClass === 1 ? widthBonus : 0);
      for (let i = 0; i < em.count; i++) {
        const ang = (ANGLE_UP + fanOffset(em.spreadAng, em.count, i)) & 1023;
        const reach = laneCenterReachFx(em.rangeFx, em.speedFx, 0, radius);
        if (laneHitsTarget(geo.cx + (em.offsetXFx ?? 0), geo.cy - em.muzzleOffsetFx, ang, radius, reach, geo)) e += em.damageSub * BPS_ONE;
      }
    }
    const total = tierTotalSub(tierDef);
    if (rankRail >= 3 && laneHitsTarget(geo.cx, geo.cy, ANGLE_UP, RAIL_SLUG_RADIUS_FX, 0, geo)) {
      const periodVolleys = railPeriodVolleys(tables, tierDef.cooldownTicks);
      e += divTrunc(railSlugDamageSub(tables, total, periodVolleys) * BPS_ONE, periodVolleys);
    }
    if (rankRefr >= 1 && rankRefr < 3) {
      const core = tierDef.emitters[0]!;
      const flankAng = beamParams(tables, FAMILY_REFR, rankRefr).flankAng ?? 20;
      const dmg = scaleBps(total, refrFlankBps(tables));
      for (let side = -1; side <= 1; side += 2) {
        if (laneHitsTarget(geo.cx, geo.cy, (ANGLE_UP + side * flankAng) & 1023, 512, laneCenterReachFx(core.rangeFx, core.speedFx, 0, 512), geo)) e += dmg * BPS_ONE;
      }
    }
    return rankRail >= 2 ? scaleBps(e, BPS_ONE + harmonicRampMaxBps(tables, rankRail)) : e;
  },
};

/**
 * Live `beam` handler (Refit v2 Wave 1 gate): fires the bare tier volley for every mask; the boss calibration models
 * every mask as the bare tier (so Overhaul boss hits scale by `T(mask)` alone). Replaced by the beam seat in Wave 2.
 */
export const BEAM_BEHAVIOR: WeaponBehaviorHandler = createBaseWeaponBehavior((tables, tierDef, level, geo) =>
  LEGACY_BEAM_BEHAVIOR.bossVolleyExpectation(tables, tierDef, level, 0, geo, false),
);
