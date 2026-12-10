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
import type { WeaponTierDef } from '@content/types';
import {
  BPS_ONE,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SEEKER_ACQUIRE_MARGIN_FX,
  SEEKER_MIN_ACQUIRE_Y_FX,
} from '@sim/constants';
import {
  clampInt,
  divTrunc,
  fanOffset,
  fxAtan2,
  fxCos,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  intSqrt,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import {
  FUSE_MODE,
  FUSE_PAYLOAD,
  ownedRank,
  SHOT_BEHAVIOR,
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
  ORBIT_HIT_DAMAGE_BPS,
  SPLASH_DAMAGE_BPS,
  emitTierVolley,
  ensureOrbiters,
  normalizedBonusDamageSub,
  SALVO_STAGGER_Y_FX,
  SEEKER_WING_POD_OFFSET_X_FX,
  plantOrRefreshAnchor,
  seekerCoastTicks,
  seekerTurnRateAng,
  spawnShotAt,
  spawnSplitChildren,
  syncOrStepPilotOrbiters,
  tagFuse,
  triggerFusePayload,
  createBaseWeaponBehavior,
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
/** Default Salvo steering / coast / cadence values (card `turnRateBonusAng` / `coastTicks` / `cadenceBonusBps`). */
const SALVO_TURN_BONUS_ANG = 8;
const SALVO_COAST_TICKS = 5;
/** Wasp Escort Ring drones persist 10 s and are topped up every volley. */
const ESCORT_DRONE_LIFETIME_TICKS = 600;
const ESCORT_DRONE_KIND = 0;
/** Breach armor penetration (fraction of `e.armorBps`) on eligible missiles. */
const BREACH_ARMOR_PEN_BPS = 2_500;
const ANGLE_UP = 768;

/**
 * Ghost-flight mirror of the live homing step (`enemies.ts` `stepHomingAndRicochetShots` + `stepPlayerShots`):
 * 4-tick retarget cadence, +12 Ang/t terminal snap from age 16, 64 px homing cull margin.
 */
const GHOST_RETARGET_TICKS = 4;
const GHOST_CULL_MARGIN_FX = 16_384;
/** Terminal snap: +12 Ang/t steering once a missile is 16t old (bare tier). */
const SEEKER_TERMINAL_SNAP_AGE = 16;
const SEEKER_TERMINAL_SNAP_TURN_ANG = 12;

/**
 * Speed a homing shot keeps while steering: its true velocity magnitude at every tier, so a missile never
 * bleeds speed on a diagonal heading (v0.9 fix of the v0.7 bare-tier `max(|vx|, |vy|)` stall). `mask` is kept
 * for the call sites' signature.
 */
export function seekerSteerSpeedFx(_mask: number, vx: number, vy: number): number {
  return intSqrt(vx * vx + vy * vy);
}

/**
 * Terminal snap steering bonus (Angle1024/t) at `ageTicks`. Bare-tier missiles (`mask = 0`) keep the flat +12 from
 * age 16. Overhaul tier missiles tighten their close-range lock instead: the snap escalates by +12 every 16 ticks
 * of flight, so a missile can never settle into an endless orbit around a small or close target (the boss
 * calibration's ghost flight mirrors this exactly, so the better tracking never inflates boss DPS).
 */
function legacySeekerTerminalSnapAng(mask: number, ageTicks: number): number {
  if (ageTicks < SEEKER_TERMINAL_SNAP_AGE) return 0;
  if (mask === 0) return SEEKER_TERMINAL_SNAP_TURN_ANG;
  return SEEKER_TERMINAL_SNAP_TURN_ANG * divTrunc(ageTicks, SEEKER_TERMINAL_SNAP_AGE);
}

/** Kinematic plan of a seeker volley resolved straight from the mask (mirrors `planVolley`). */
interface SeekerKinematics {
  speedBps: number;
  turnRateBonusAng: number;
  coastTicks: number;
  cadenceBonusBps: number;
}

const GHOST_PLAN: OverhaulVolleyState = {
  coneBps: BPS_ONE, speedBps: BPS_ONE, extraPierce: 0, ordnanceBreaker: false, armorPenBps: 0, wallBounces: 0,
  nozzlePairDelta: 0, cadenceBonusBps: 0, tierTotalDmgSub: 0, volleyOrdinal: 0, flags: 0, sweepPeriodTicks: 0,
  sweepArcBonusAng: 0, coastTicks: 0, turnRateBonusAng: 0, rank0: 0, rank1: 0, rank2: 0, microsPerVolley: 0, microCounter: 0,
};

function resolveSeekerKinematics(tables: V07WeaponTables, mask: number, out: SeekerKinematics): void {
  const rankBreach = ownedRank(mask, FAMILY_BREACH);
  const rankSalvo = ownedRank(mask, FAMILY_SALVO);
  out.speedBps = rankBreach >= 2 ? (cardParams(tables, 'wpn_seeker', FAMILY_BREACH, rankBreach).speedBps ?? BPS_ONE) : BPS_ONE;
  if (rankSalvo >= 1) {
    const prm = cardParams(tables, 'wpn_seeker', FAMILY_SALVO, rankSalvo);
    out.turnRateBonusAng = prm.turnRateBonusAng ?? SALVO_TURN_BONUS_ANG;
    out.coastTicks = prm.coastTicks ?? SALVO_COAST_TICKS;
  } else {
    out.turnRateBonusAng = 0;
    out.coastTicks = 0;
  }
  out.cadenceBonusBps = salvoCadenceBps(tables, rankSalvo);
}

const GHOST_KIN: SeekerKinematics = { speedBps: BPS_ONE, turnRateBonusAng: 0, coastTicks: 0, cadenceBonusBps: 0 };

/** On-screen acquisition window of the live seeker (`isEligibleSeekerTarget`) for a static boss part. */
function ghostLockable(geo: BossHitGeometry): boolean {
  return (
    geo.ty >= SEEKER_MIN_ACQUIRE_Y_FX &&
    geo.tx >= SEEKER_ACQUIRE_MARGIN_FX &&
    geo.tx <= PLAYFIELD_W_FX - SEEKER_ACQUIRE_MARGIN_FX &&
    geo.ty <= PLAYFIELD_H_FX - SEEKER_ACQUIRE_MARGIN_FX
  );
}

/**
 * Flies one missile through the exact live tick order (homing step → move / cull → swept-segment collision)
 * against the static target in `geo`; returns true when it lands before its fuel runs out.
 */
function seekerGhostHits(
  x0: number,
  y0: number,
  angleAng: number,
  speedFx: number,
  radiusFx: number,
  maxAgeTicks: number,
  coastTicks: number,
  turnRateAng: number,
  mask: number,
  lockable: boolean,
  geo: BossHitGeometry,
): boolean {
  let x = x0;
  let y = y0;
  let ang = angleAng & 1023;
  let vx = fxMul(fxCos(ang), speedFx);
  let vy = fxMul(fxSin(ang), speedFx);
  let timer = coastTicks;
  let locked = false;
  const r = radiusFx + geo.tr;
  for (let age = 0; age <= maxAgeTicks; age++) {
    if (timer > 0) timer -= 1;
    if (timer <= 0) {
      timer = GHOST_RETARGET_TICKS;
      if (lockable) locked = true;
    }
    if (locked) {
      const desired = fxAtan2(geo.ty - y, geo.tx - x) & 1023;
      let diff = (desired - ang) & 1023;
      if (diff >= 512) diff -= 1024;
      const turn = turnRateAng + legacySeekerTerminalSnapAng(mask, age);
      ang = (ang + clampInt(diff, -turn, turn)) & 1023;
      const speed = seekerSteerSpeedFx(mask, vx, vy);
      vx = fxMul(fxCos(ang), speed);
      vy = fxMul(fxSin(ang), speed);
    }
    const px = x;
    const py = y;
    x += vx;
    y += vy;
    if (age + 1 > maxAgeTicks) return false;
    if (x < -GHOST_CULL_MARGIN_FX || x > PLAYFIELD_W_FX + GHOST_CULL_MARGIN_FX || y < -GHOST_CULL_MARGIN_FX || y > PLAYFIELD_H_FX + GHOST_CULL_MARGIN_FX) return false;
    if (geo.tx + r < minInt(px, x) || geo.tx - r > maxInt(px, x) || geo.ty + r < minInt(py, y) || geo.ty - r > maxInt(py, y)) continue;
    if (fxSegmentHitsCircle(px, py, x, y, geo.tx, geo.ty, r)) return true;
  }
  return false;
}

/** Σ `damageSub × BPS_ONE` of every tier missile whose ghost flight lands on `geo` under `kin`. */
function seekerGhostVolleyExpectation(tierDef: WeaponTierDef, mask: number, kin: SeekerKinematics, geo: BossHitGeometry): number {
  GHOST_PLAN.speedBps = kin.speedBps;
  GHOST_PLAN.turnRateBonusAng = kin.turnRateBonusAng;
  GHOST_PLAN.coastTicks = kin.coastTicks;
  const turn = seekerTurnRateAng(GHOST_PLAN);
  const coast = seekerCoastTicks(GHOST_PLAN);
  const stagger = kin.turnRateBonusAng > 0;
  const lockable = ghostLockable(geo);
  let e = 0;
  for (const em of tierDef.emitters) {
    const speedFx = scaleBps(em.speedFx, kin.speedBps);
    const maxAgeTicks = maxInt(1, divTrunc(em.rangeFx, maxInt(1, speedFx)));
    const half = em.count >> 1;
    for (let i = 0; i < em.count; i++) {
      const x0 = em.count >= 2 ? geo.cx + (i < half ? -SEEKER_WING_POD_OFFSET_X_FX : SEEKER_WING_POD_OFFSET_X_FX) : geo.cx + (em.offsetXFx ?? 0);
      const y0 = geo.cy - em.muzzleOffsetFx + (stagger && (i & 1) === 1 ? -SALVO_STAGGER_Y_FX : 0);
      const ang = (ANGLE_UP + fanOffset(em.spreadAng, em.count, i)) & 1023;
      if (seekerGhostHits(x0, y0, ang, speedFx, em.hitboxRadiusFx, maxAgeTicks, coast, turn, mask, lockable, geo)) e += em.damageSub * BPS_ONE;
    }
  }
  return e;
}

function seekerParams(ctx: V07ShotEmitterContext, family: number, rank: number) {
  return cardParams(ctx.tables, 'wpn_seeker', family, rank);
}

/** Salvo fire-cadence bonus of the owned rank (card `cadenceBonusBps`; 0 below Ripple Overclock). */
function salvoCadenceBps(tables: V07WeaponTables, rankSalvo: number): number {
  return rankSalvo >= 1 ? (cardParams(tables, 'wpn_seeker', FAMILY_SALVO, rankSalvo).cadenceBonusBps ?? 0) : 0;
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
/** @deprecated Pre-Refit v2 Macross instant relock (unreachable; W2 reference). */
export function legacySeekerInstantRelock(mask: number): boolean {
  return ownedRank(mask, FAMILY_MACROSS) >= 1;
}

/** Live relock rule (Refit v2 Wave 1 gate): no card relocks instantly yet. */
export function seekerInstantRelock(_mask: number): boolean {
  return false;
}

/** Live terminal snap (Refit v2 Wave 1 gate): every missile keeps the bare flat +12 from age 16. */
export function seekerTerminalSnapAng(_mask: number, ageTicks: number): number {
  return legacySeekerTerminalSnapAng(0, ageTicks);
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

/* ------------------------------------------------------------------ */
/* LEGACY (pre-Refit v2) card logic — UNREACHABLE, W2 reference only.   */
/* Not registered in `WEAPON_BEHAVIORS`. It reads the OLD family order  */
/* (see the file header) through the NEW catalog keys, so its card      */
/* lookups are meaningless now: read it for primitive usage patterns    */
/* only, and delete it when the seeker seat lands its cards.               */
/* ------------------------------------------------------------------ */

/** @deprecated Pre-Refit v2 `seeker` card logic (unreachable; W2 reference). */
export const LEGACY_SEEKER_BEHAVIOR: WeaponBehaviorHandler = {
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
    // Detonator Payload: faster warheads (card `speedBps`); `seekerTurnRateAng` / `seekerCoastTicks` pair the
    // speed with proportional turn authority and a proportionally shorter coast so close targets still land.
    if (volley.rank1 >= 2) volley.speedBps = cardParams(_tables, 'wpn_seeker', FAMILY_BREACH, volley.rank1).speedBps ?? BPS_ONE;
    if (volley.rank2 >= 1) {
      const prm = cardParams(_tables, 'wpn_seeker', FAMILY_SALVO, volley.rank2);
      volley.turnRateBonusAng = prm.turnRateBonusAng ?? SALVO_TURN_BONUS_ANG;
      volley.coastTicks = prm.coastTicks ?? SALVO_COAST_TICKS;
    }
    volley.cadenceBonusBps = salvoCadenceBps(_tables, volley.rank2);
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    LEGACY_SEEKER_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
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
        extra.turnRateAng = seekerTurnRateAng(volley);
        extra.homingTargetUid = -1;
        extra.retargetTimerTicks = seekerCoastTicks(volley);
        extra.shotClass = 0;
        // The 2 extra micros hunt the swarm (non-boss): the card's boss share is delivered by the honest
        // Overhaul boss calibration on the tier missiles instead.
        extra.isShrapnel = true;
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
    if (shot.fuseMode !== FUSE_MODE.NONE && triggerFusePayload(ctx, p, shot, LEGACY_SEEKER_BEHAVIOR)) {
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
      // MIRV children are non-boss homing crowd-clear (like every N1 split child); MIRV's boss share is
      // delivered by the honest Overhaul boss calibration on the tier missiles.
      spawnSplitChildren(ctx, p, shot, prm.childCount ?? 3, prm.childSpreadAng ?? 40, MIRV_CHILD_BPS, false, true);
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
    // Overlock extras, MIRV children and Swarm Echo rebounds are non-boss; boss delivery = every tier missile's
    // ghost flight under the mask's kinematics (Detonator speed + proportional turn / coast, Salvo agility,
    // coast and stagger), weighted by the Salvo cadence bonus.
    resolveSeekerKinematics(tables, mask, GHOST_KIN);
    const e = seekerGhostVolleyExpectation(tierDef, mask, GHOST_KIN, geo);
    return scaleBps(e, BPS_ONE + GHOST_KIN.cadenceBonusBps);
  },
};

/**
 * Live `seeker` handler (Refit v2 Wave 1 gate): fires the bare tier volley for every mask; the boss calibration models
 * every mask as the bare tier (so Overhaul boss hits scale by `T(mask)` alone). Replaced by the seeker seat in Wave 2.
 */
export const SEEKER_BEHAVIOR: WeaponBehaviorHandler = createBaseWeaponBehavior((tables, tierDef, level, geo) =>
  LEGACY_SEEKER_BEHAVIOR.bossVolleyExpectation(tables, tierDef, level, 0, geo, false),
);
