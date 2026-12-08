/**
 * Fire Sharker v0.7 — `wpn_seeker` (VX-5 Volt Wasp) Overhaul behaviors, IMPLEMENTATION_PLAN_V0.7 §2.2.
 *
 *   MACROSS I Overlock Swarm (+2 tierTotal-normalized micros, instant kill relock) → II Swarm Echo (kills
 *           spawn a free rebound seeker) → III MIRV Circus (Cruise, or every 4th micro at Lv 1–2, splits 3-way
 *           on N1 proxy 32 px; cap 32 flies unsplit when full).
 *   BREACH  I Hunter-Killer Breach (Cruise, or every 4th micro at Lv 1–2: 25% armor shred + 18 px non-boss
 *           splash) → II Detonator Payload (+20% speed; micros 14 px splash, Cruise 26 px blast) →
 *           III Breach Beacon (impacts plant a 45t 24 px N2 beacon, 16 px merge-refresh, cap 4).
 *   SALVO   I High-Agility Salvo (staggered burst, +8 Ang/t, 5t coast) → II Ripple Overclock (+6% cadence via
 *           `cadenceAccumBps`) → III Wasp Escort Ring (+12% cadence + 24 px N3 orbit drones, cap 6).
 */
import { divTrunc, fxAtan2, fxCos, fxMul, fxSin, maxInt, scaleBps } from '@sim/math/fixed';
import {
  FUSE_MODE,
  FUSE_PAYLOAD,
  ownedRank,
  SEEKER_LAUNCH_COAST_TICKS,
  SHOT_BEHAVIOR,
  cardBossDpsDeltaBps,
  cardParams,
  resetOverhaulVolley,
  type OverhaulVolleyState,
  type V07PilotWeaponView,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type WeaponBehaviorHandler,
} from './behavior';
import {
  ORBIT_HIT_DAMAGE_BPS,
  SPLASH_DAMAGE_BPS,
  emitTierVolley,
  ensureOrbiters,
  normalizedBonusDamageSub,
  plantOrRefreshAnchor,
  spawnShotAt,
  spawnSplitChildren,
  syncOrStepPilotOrbiters,
  tagFuse,
  triggerFusePayload,
} from './shared';

const FAMILY_MACROSS = 0;
const FAMILY_BREACH = 1;
const FAMILY_SALVO = 2;

/** Overlock Swarm extra micros fan 12 Ang outside the widest base emitter. */
const MACROSS_EXTRA_SPREAD_ANG = 12;
/** Lv 1–2 fallback: every 4th micro carries the Cruise-only effect. */
const EVERY_NTH_MICRO = 4;
/** MIRV split children: 50% of the parent each, homing, boss-capable. */
const MIRV_CHILD_BPS = 5_000;
/** Swarm Echo rebound seeker: 50% of the killing hit, 48t fuel, non-boss homing. */
const ECHO_REBOUND_BPS = 5_000;
const ECHO_REBOUND_SPEED_FX = 1_920;
const ECHO_REBOUND_MAX_AGE_TICKS = 48;
const ECHO_REBOUND_TURN_ANG = 22;
const ECHO_REBOUND_RETARGET_TICKS = 4;
/** Ripple Overclock / Wasp Escort Ring cadence bonuses. */
const RIPPLE_CADENCE_BPS = 600;
const ESCORT_CADENCE_BPS = 1_200;
/** Wasp Escort Ring drones persist 10 s and are topped up every volley. */
const ESCORT_DRONE_LIFETIME_TICKS = 600;
const ESCORT_DRONE_KIND = 0;
/** Breach armor penetration (fraction of `e.armorBps`) on eligible missiles. */
const BREACH_ARMOR_PEN_BPS = 2_500;
const ANGLE_UP = 768;

function seekerParams(ctx: V07ShotEmitterContext, family: number, rank: number) {
  return cardParams(ctx.tables, 'wpn_seeker', family, rank);
}

/**
 * Cruise missiles always qualify; while no Cruise emitter exists (Lv 1–2) every 4th micro does instead.
 * The micro ordinal is derived from the volley ordinal so the fallback stays deterministic per pilot.
 */
function isBreachOrMirvEligible(emitter: { readonly shotClass?: number }, volley: OverhaulVolleyState): boolean {
  if (emitter.shotClass === 3) return true;
  if (volley.microsPerVolley === 0) return false;
  const microOrdinal = (volley.volleyOrdinal - 1) * volley.microsPerVolley + volley.microCounter;
  return microOrdinal % EVERY_NTH_MICRO === EVERY_NTH_MICRO - 1;
}

/** MACROSS ≥ 1: live missiles relock the instant their target dies (consumed by the Wave 3.1A homing step). */
export function seekerInstantRelock(mask: number): boolean {
  return ownedRank(mask, FAMILY_MACROSS) >= 1;
}

function tagPrimary(
  ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: { readonly shotClass?: number },
  volley: OverhaulVolleyState,
): void {
  const eligible = isBreachOrMirvEligible(emitter, volley);
  volley.microCounter += 1;
  if (!eligible) return;
  if (volley.rank0 >= 3) {
    // MIRV Circus: N1 proxy 32 px split (impact splits too — see `onShotHit`).
    const prm = seekerParams(ctx, FAMILY_MACROSS, 3);
    tagFuse(shot, prm.fuseMode ?? FUSE_MODE.PROXY, FUSE_PAYLOAD.SPLIT, prm.fuseTriggerRadiusFx ?? 8_192, 0);
  }
  if (volley.rank1 >= 1) {
    shot.armorPenBps = maxInt(shot.armorPenBps, BREACH_ARMOR_PEN_BPS);
    if (volley.rank1 >= 3 && shot.fuseMode === FUSE_MODE.NONE) {
      // Breach Beacon: impacts plant a beacon (only when no other fuse already owns the shot).
      shot.shotBehavior = SHOT_BEHAVIOR.FUSE;
      shot.fuseMode = FUSE_MODE.ON_HIT;
      shot.fusePayloadKind = FUSE_PAYLOAD.ANCHOR;
    }
  }
}

export const SEEKER_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(_tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    const mask = p.upgradeMask;
    volley.rank0 = ownedRank(mask, FAMILY_MACROSS);
    volley.rank1 = ownedRank(mask, FAMILY_BREACH);
    volley.rank2 = ownedRank(mask, FAMILY_SALVO);
    // Every-Nth-micro fallback only while the tier fields no Cruise emitter (Lv 1–2).
    let micros = 0;
    let hasCruise = false;
    for (const em of tierDef.emitters) {
      if (em.shotClass === 3) hasCruise = true;
      else micros += em.count;
    }
    volley.microsPerVolley = hasCruise ? 0 : micros;
    if (volley.rank1 >= 2) volley.speedBps = 12_000;
    if (volley.rank2 >= 1) {
      volley.turnRateBonusAng = 8;
      volley.coastTicks = 5;
    }
    if (volley.rank2 >= 2) volley.cadenceBonusBps = RIPPLE_CADENCE_BPS;
    if (volley.rank2 >= 3) volley.cadenceBonusBps = ESCORT_CADENCE_BPS;
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    SEEKER_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);

    if (volley.rank0 >= 1) {
      // Overlock Swarm: +2 micro-seekers whose combined share equals the card's declared boss ΔDPS.
      const micro = tierDef.emitters[tierDef.emitters.length - 1]!;
      const dmg = normalizedBonusDamageSub(volley, divTrunc(cardBossDpsDeltaBps(ctx.tables, 'wpn_seeker', FAMILY_MACROSS, 1), 2));
      const maxAgeTicks = maxInt(1, divTrunc(micro.rangeFx, maxInt(1, micro.speedFx)));
      for (let i = 0; i < 2; i++) {
        const ang = (ANGLE_UP + (i === 0 ? -1 : 1) * (divTrunc(micro.spreadAng, 2) + MACROSS_EXTRA_SPREAD_ANG)) & 1023;
        const extra = spawnShotAt(ctx, p, p.x, p.y, ang, micro.speedFx, micro.hitboxRadiusFx, dmg, 0, maxAgeTicks, micro.rangeFx);
        if (extra === null) break;
        extra.turnRateAng = 22 + volley.turnRateBonusAng;
        extra.homingTargetUid = -1;
        extra.retargetTimerTicks = volley.coastTicks > 0 ? volley.coastTicks : SEEKER_LAUNCH_COAST_TICKS;
        extra.shotClass = 0;
      }
    }

    if (volley.rank2 >= 3) {
      const prm = seekerParams(ctx, FAMILY_SALVO, 3);
      ensureOrbiters(ctx, p, prm.orbitCap ?? 6, prm.orbitRadiusFx ?? 6_144, prm.orbitAngVelAng ?? 12, normalizedBonusDamageSub(volley, ORBIT_HIT_DAMAGE_BPS), ESCORT_DRONE_LIFETIME_TICKS, false, ESCORT_DRONE_KIND);
    }
  },

  onShotHit(ctx, p, shot, enemy, dealtDmgSub) {
    if (shot.genDepth > 0 || shot.turnRateAng <= 0) return;
    const rankBreach = ownedRank(shot.upgradeMask, FAMILY_BREACH);
    if (rankBreach >= 1 && enemy.bossPartId === null && shot.hitUids.length <= 1) {
      // Breach splash: 18 px on shredding missiles; every micro 14 px / Cruise 26 px from Detonator Payload.
      const prm = seekerParams(ctx, FAMILY_BREACH, rankBreach);
      const isCruise = shot.shotClass === 3;
      const radiusFx = rankBreach >= 2 ? (isCruise ? (prm.secondaryRadiusFx ?? 6_656) : (prm.splashRadiusFx ?? 3_584)) : shot.armorPenBps > 0 ? (prm.splashRadiusFx ?? 4_608) : 0;
      if (radiusFx > 0) ctx.nonBossSplash(p, enemy.x, enemy.y, radiusFx, scaleBps(dealtDmgSub, SPLASH_DAMAGE_BPS), 'splash', shot.hitUids);
    }
    if (shot.fuseMode !== FUSE_MODE.NONE && triggerFusePayload(ctx, p, shot, SEEKER_BEHAVIOR)) {
      // MIRV missiles split on impact too; Breach Beacons plant on impact. A consumed primary stops here.
      shot.active = false;
    }
  },

  onShotKill(ctx, p, _shot, killed, dealtDmgSub) {
    if (ownedRank(p.upgradeMask, FAMILY_MACROSS) < 2) return;
    // Swarm Echo: a free non-boss rebound seeker launches from the kill toward the next foe.
    const target = ctx.findNonBossEnemy(killed.x, killed.y, 0, [killed.uid]);
    const ang = target !== null ? fxAtan2(target.y - killed.y, target.x - killed.x) & 1023 : ANGLE_UP;
    const rebound = spawnShotAt(ctx, p, killed.x, killed.y, ang, ECHO_REBOUND_SPEED_FX, 640, scaleBps(dealtDmgSub, ECHO_REBOUND_BPS), 0, ECHO_REBOUND_MAX_AGE_TICKS, ECHO_REBOUND_SPEED_FX * ECHO_REBOUND_MAX_AGE_TICKS);
    if (rebound === null) return;
    rebound.genDepth = 1;
    rebound.isShrapnel = true;
    rebound.upgradeMask = p.upgradeMask;
    rebound.turnRateAng = ECHO_REBOUND_TURN_ANG;
    rebound.vx = fxMul(fxCos(ang), ECHO_REBOUND_SPEED_FX);
    rebound.vy = fxMul(fxSin(ang), ECHO_REBOUND_SPEED_FX);
    rebound.homingTargetUid = target !== null ? target.uid : -1;
    rebound.retargetTimerTicks = ECHO_REBOUND_RETARGET_TICKS;
    p.seekerRrIndex += 1;
    ctx.emitProc(p, 'swarm_echo', killed.x, killed.y);
  },

  onFuseTrigger(ctx, p, shot) {
    if (shot.genDepth > 0) return true;
    if (shot.fusePayloadKind === FUSE_PAYLOAD.ANCHOR) {
      const prm = seekerParams(ctx, FAMILY_BREACH, 3);
      const anchor = plantOrRefreshAnchor(ctx, p, shot.x, shot.y, prm.anchorTicks ?? 45, prm.anchorRadiusFx ?? 6_144, prm.anchorPulseTicks ?? 15, scaleBps(shot.damageSub, SPLASH_DAMAGE_BPS), prm.anchorCap ?? 4, prm.mergeRadiusFx ?? 4_096);
      if (anchor !== null) ctx.emitProc(p, 'breach_beacon', anchor.x, anchor.y);
      return false;
    }
    if (shot.fusePayloadKind === FUSE_PAYLOAD.SPLIT) {
      const prm = seekerParams(ctx, FAMILY_MACROSS, 3);
      // MIRV cap 32: with the per-pilot split pool full the missile flies through unsplit, deterministically.
      if (ctx.countPilotChildShots(p, FUSE_PAYLOAD.SPLIT) >= (prm.subShotCap ?? 32)) return true;
      spawnSplitChildren(ctx, p, shot, prm.childCount ?? 3, prm.childSpreadAng ?? 40, MIRV_CHILD_BPS, true, true);
      ctx.emitProc(p, 'mirv_split', shot.x, shot.y);
      return false;
    }
    return true;
  },

  onAnchorPulse() {
    // Breach Beacons pulse through the generic N2 non-boss damage ring only.
  },

  stepOrbiters(ctx, p) {
    syncOrStepPilotOrbiters(ctx, p, null);
  },
};
