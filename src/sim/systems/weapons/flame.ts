/**
 * Fire Sharker Refit v2 — `wpn_flame` (HG-9 Torch Bulwark) Overhaul behaviors (docs/plans/refit-v2.md §6).
 *
 *   LANCE     (FOCUS)  I Jet Lance (focused: 50% cone, +40% reach, +1 pierce) → II Pressure Build (each 60 t of
 *                      unbroken Focus: +50 px reach, max +100, +1 pierce) → III Sunspear (after 60 t of Focus the
 *                      center jet flies full-screen with 99 pierce; Lv 4+ trades the outer nozzle pair).
 *   NAPALM    (FLIGHT) I Scorched Earth (180 t burning-ground patches: burn + JAM ground units inside) → II Slag
 *                      Anchors (30 t standing still plants an anchor at the flame's range end, cap 4) → III Firewall
 *                      (consecutive anchors link: air crossing ignites, enemy bullets slow to 65%).
 *   BACKDRAFT (ROLE)   I Ordnance Cutter → II Return to Sender (cut missiles / rockets reflect at their launcher, cut
 *                      mines burst against air) → III Thermal Aegis Ring (6 cutters; partner within 96 px: the ring
 *                      circles the pilots' midpoint, wider).
 *
 * Boss share: only the primary fan reaches boss parts. Patches, anchors, links, mine bursts, reflected rounds and
 * cutters are non-boss, so `bossVolleyExpectation` models the (focused) LANCE fan alone.
 *
 * regs: 0 = next tick a Scorched Earth patch may drop at the flame tip, 1 = `stillTicks` at which the next slag anchor
 * plants (or refreshes).
 */
import { getWeaponTier, type ProjectileEmitterDef, type WeaponLevel, type WeaponTierDef } from '@content/types';
import { BPS_ONE, PLAYFIELD_H_FX } from '@sim/constants';
import { divTrunc, fanOffset, fxSegmentHitsCircle, fxWithinRadius, intSqrt, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { allocHazard, freeSlot, SLOW_FIELD_KIND, type EnemySlot, type HazardSlot } from '@sim/state/pools';
import { pushSlowField } from '../overhaulCore';
import {
  ANCHOR_MERGE_RADIUS_FX,
  ANCHOR_STATE,
  SEGMENT_FLAG,
  SHOT_BEHAVIOR,
  VOLLEY_FLAG,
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
  ANCHOR_PULSE_DAMAGE_BPS,
  ORBIT_CENTER,
  SUNSPEAR_DROP_MIN_LEVEL,
  emitTierVolley,
  ensureOrbiters,
  laneCenterReachFx,
  laneHitsTarget,
  normalizedBonusDamageSub,
  plantOrRefreshAnchor,
  pushHitUidRing,
  syncOrStepPilotOrbiters,
} from './shared';

const FAMILY_LANCE = 0;
const FAMILY_NAPALM = 1;
const FAMILY_BACKDRAFT = 2;

const R_PATCH_NEXT_TICK = 0;
const R_ANCHOR_NEXT_STILL = 1;

const ANGLE_UP = 768;
/** Pressure Build: +1 pierce per full `focusHoldTicks` step (2 steps max, like the reach bonus). */
const PRESSURE_PIERCE_PER_STEP = 1;
const PRESSURE_MAX_STEPS = 2;
/** Scorched Earth: at most 8 live patches per pilot (the oldest is recycled); a hit may drop one half a period early. */
const PATCH_CAP = 8;
/** Planted slag anchors never spend out on contact (see `fire`). */
const ANCHOR_CONTACT_PIERCE = 1_000_000;
/** Firewall link damage pulse (same cadence as the slag anchor pulse). */
const LINK_PULSE_TICKS = 15;
/** Return to Sender: reflected rounds and mine bursts carry 50% of the tier volley (non-boss). */
const REFLECT_DAMAGE_BPS = 5_000;
const MINE_BURST_DAMAGE_BPS = 5_000;
/** Thermal Aegis cutters persist 10 s and are topped up every volley. */
const AEGIS_ORBIT_LIFETIME_TICKS = 600;
const AEGIS_ORBITER_KIND = 1;
/** Thermal Aegis cutter burn on non-boss contacts. */
const AEGIS_BURN_DPS_SUB = 2_400;
const AEGIS_BURN_TICKS = 90;

function flameParams(tables: V07WeaponTables, family: number, rank: number) {
  return cardParams(tables, 'wpn_flame', family, rank);
}

/** Pressure Build steps reached after `focusHeldTicks` of unbroken Focus (0 below rank II). */
function pressureSteps(tables: V07WeaponTables, rank: number, focusHeldTicks: number): number {
  if (rank < 2) return 0;
  const hold = maxInt(1, flameParams(tables, FAMILY_LANCE, rank).focusHoldTicks ?? 60);
  return minInt(PRESSURE_MAX_STEPS, divTrunc(focusHeldTicks, hold));
}

/** True when a focused LANCE III pilot has held Focus long enough for the Sunspear. */
function sunspearLive(tables: V07WeaponTables, rank: number, focusHeldTicks: number): boolean {
  return rank >= 3 && focusHeldTicks >= (flameParams(tables, FAMILY_LANCE, 3).focusHoldTicks ?? 60);
}

/** Flat Pressure Build reach bonus for `steps`. */
function pressureReachFx(tables: V07WeaponTables, rank: number, steps: number): number {
  if (steps <= 0) return 0;
  const prm = flameParams(tables, FAMILY_LANCE, rank);
  return minInt(prm.reachBonusMaxFx ?? 0, steps * (prm.reachBonusFx ?? 0));
}

/** Focused LANCE reach of a lane or cap (`reachBps` scale plus the Pressure bonus). */
function lanceReach(baseFx: number, reachBps: number, bonusFx: number): number {
  return scaleBps(baseFx, reachBps) + bonusFx;
}

/** Σ `damageSub × count` of the pilot's current tier (normalization base outside `fire`). */
function tierTotalSub(tierDef: WeaponTierDef): number {
  let total = 0;
  for (const em of tierDef.emitters) total += em.damageSub * em.count;
  return total;
}

function pilotTierTotal(tables: V07WeaponTables, level: WeaponLevel): number {
  return tierTotalSub(getWeaponTier(tables.weapons.wpn_flame, level));
}

/** Emitter index mask the Sunspear drops at Lv 4+ (mirrors `emitTierVolley`). */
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

function isNonBossTarget(e: EnemySlot): boolean {
  return e.active && e.hpSub > 0 && e.bossPartId === null && e.shutterOpen && e.leadInTicks === 0;
}

/** Ignites every non-boss enemy inside `radiusFx` (air + ground; burn never DoTs boss parts). */
function igniteNonBossInRadius(ctx: V07ShotEmitterContext, pilot: 0 | 1, xFx: number, yFx: number, radiusFx: number, dpsSub: number, ticks: number): void {
  for (const e of ctx.world.pools.enemies) {
    if (!isNonBossTarget(e) || !fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) continue;
    ctx.applyBurn(e, pilot, dpsSub, ticks);
  }
}

/** JAMs every live ground unit inside the circle (boss turrets follow the boss-part rule; cores never jam). */
function jamGroundInRadius(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, xFx: number, yFx: number, radiusFx: number, ticks: number, scale: number): void {
  for (const e of ctx.world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.layer !== 'ground' || e.leadInTicks > 0) continue;
    if (fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) ctx.jamEnemy(p, e, ticks, scale);
  }
}

/* ------------------------------------------------------------------ */
/* NAPALM: Scorched Earth patches (ground `napalm` hazards)            */
/* ------------------------------------------------------------------ */

/** True when `h` is one of the pilot's live Scorched Earth patches. */
function isPilotPatch(h: HazardSlot, pilot: 0 | 1): boolean {
  return h.active && h.kind === 'napalm' && h.pilot === pilot;
}

/**
 * Drops (or refreshes) a burning-ground patch at (`xFx`, `yFx`). Patches are `napalm` hazards owned by the pilot:
 * `stepHazardsAndBurn` scrolls them with the terrain and burns non-boss ground units inside; `stepPilot` adds the JAM.
 * A patch inside an existing one refreshes it; past `PATCH_CAP` the oldest one is recycled.
 */
function dropPatch(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, xFx: number, yFx: number): void {
  const prm = flameParams(ctx.tables, FAMILY_NAPALM, 1);
  const ticks = prm.durationTicks ?? 180;
  const radiusFx = prm.splashRadiusFx ?? 5_120;
  const hazards = ctx.world.pools.hazards;
  let count = 0;
  let oldest = -1;
  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i]!;
    if (!isPilotPatch(h, p.pilot)) continue;
    if (fxWithinRadius(xFx, yFx, h.x, h.y, h.radiusFx)) {
      h.remainingTicks = h.maxTicks;
      return;
    }
    count += 1;
    if (oldest < 0 || h.remainingTicks < hazards[oldest]!.remainingTicks) oldest = i;
  }
  if (count >= PATCH_CAP && oldest >= 0) freeSlot(hazards, oldest);
  const idx = allocHazard(ctx.world);
  if (idx < 0) return;
  const h = hazards[idx]!;
  h.kind = 'napalm';
  h.pilot = p.pilot;
  h.x = xFx;
  h.y = yFx;
  h.radiusFx = radiusFx;
  h.damageSub = prm.burnDpsSub ?? 2_400;
  h.remainingTicks = ticks;
  h.maxTicks = ticks;
}

/* ------------------------------------------------------------------ */
/* NAPALM: Slag Anchors + Firewall links                               */
/* ------------------------------------------------------------------ */

/** Live planted anchors of the pilot in plant (refresh) order; module scratch, never retained. */
const LINK_ANCHORS: (V07ShotSlotView | null)[] = [null, null, null, null];

/** Collects the pilot's planted anchors oldest → newest into `LINK_ANCHORS`; returns the count. */
function collectAnchorsByAge(ctx: V07ShotEmitterContext, pilot: 0 | 1): number {
  let n = 0;
  for (const s of ctx.world.pools.playerShots) {
    const a = s as V07ShotSlotView;
    if (!a.active || a.pilot !== pilot || a.shotBehavior !== SHOT_BEHAVIOR.ANCHOR || a.anchorState !== ANCHOR_STATE.PLANTED) continue;
    if (n >= LINK_ANCHORS.length) break;
    let i = n;
    while (i > 0 && LINK_ANCHORS[i - 1]!.spawnedTick > a.spawnedTick) {
      LINK_ANCHORS[i] = LINK_ANCHORS[i - 1]!;
      i -= 1;
    }
    LINK_ANCHORS[i] = a;
    n += 1;
  }
  return n;
}

/** Firewall: every link registers a slow-field segment, ignites air crossing it and pulses non-boss air damage. */
function stepFirewall(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const prm = flameParams(ctx.tables, FAMILY_NAPALM, 3);
  const halfW = prm.linkWidthFx ?? 2_048;
  const n = collectAnchorsByAge(ctx, p.pilot);
  const pulse = ctx.world.tick % LINK_PULSE_TICKS === 0;
  for (let i = 1; i < n; i++) {
    const a = LINK_ANCHORS[i - 1]!;
    const b = LINK_ANCHORS[i]!;
    pushSlowField(ctx.world, SLOW_FIELD_KIND.SEGMENT, a.x, a.y, b.x, b.y, halfW, prm.slowScaleBps ?? 6_500, p.pilot);
    const minX = minInt(a.x, b.x);
    const maxX = maxInt(a.x, b.x);
    const minY = minInt(a.y, b.y);
    const maxY = maxInt(a.y, b.y);
    for (const e of ctx.world.pools.enemies) {
      if (!isNonBossTarget(e) || e.layer !== 'air') continue;
      const r = halfW + e.radiusFx;
      if (e.x + r < minX || e.x - r > maxX || e.y + r < minY || e.y - r > maxY) continue;
      if (fxSegmentHitsCircle(a.x, a.y, b.x, b.y, e.x, e.y, r)) ctx.applyBurn(e, p.pilot, prm.burnDpsSub ?? 2_400, prm.burnTicks ?? 90);
    }
    if (pulse) ctx.damageSegment(p, a.x, a.y, b.x, b.y, halfW, a.damageSub, SEGMENT_FLAG.AIR);
  }
  for (let i = 0; i < n; i++) LINK_ANCHORS[i] = null;
}

/* ------------------------------------------------------------------ */
/* BACKDRAFT: Return to Sender                                         */
/* ------------------------------------------------------------------ */

/** Cut mine: bursts in place against non-boss air only. */
function burstMine(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, xFx: number, yFx: number, radiusFx: number, damageSub: number): void {
  for (const e of ctx.world.pools.enemies) {
    if (!isNonBossTarget(e) || e.layer !== 'air' || !fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) continue;
    ctx.damageEnemy(p, e, damageSub, 'splash');
  }
  ctx.emitProc(p, 'cinder_burst', xFx, yFx);
}

/** True when the pilot's flame `s` (a moving primary or a cutter) touches ordnance at (`bx`, `by`) this tick. */
function flameTouches(s: V07ShotSlotView, bx: number, by: number, br: number): boolean {
  const r = s.radiusFx + br;
  if (s.shotBehavior === SHOT_BEHAVIOR.ORBIT) return fxWithinRadius(s.x, s.y, bx, by, r);
  if (bx + r < minInt(s.prevX, s.x) || bx - r > maxInt(s.prevX, s.x) || by + r < minInt(s.prevY, s.y) || by - r > maxInt(s.prevY, s.y)) return false;
  return fxSegmentHitsCircle(s.prevX, s.prevY, s.x, s.y, bx, by, r);
}

/**
 * Return to Sender (runs before the generic ordnance cutter): every missile / rocket a flame or cutter of `p` touches is
 * cut and reflected at its launcher; every touched mine is cut and bursts against air. A primary spends pierce on it
 * exactly like the generic cutter.
 */
function stepReturnToSender(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  let tierSub = -1;
  const burstRadiusFx = flameParams(ctx.tables, FAMILY_BACKDRAFT, 2).splashRadiusFx ?? 6_144;
  for (const b of ctx.world.pools.enemyBullets) {
    if (!b.active || b.ordnanceKind === 'none') continue;
    for (const s of ctx.world.pools.playerShots) {
      const shot = s as V07ShotSlotView;
      if (!shot.active || shot.pilot !== p.pilot || !shot.ordnanceBreaker || shot.genDepth > 0 || shot.isInterceptor) continue;
      if (shot.shotBehavior === SHOT_BEHAVIOR.ANCHOR) continue;
      if (!flameTouches(shot, b.x, b.y, b.radiusFx)) continue;
      if (tierSub < 0) tierSub = pilotTierTotal(ctx.tables, p.weaponLevel);
      if (b.ordnanceKind === 'mine') {
        const x = b.x;
        const y = b.y;
        if (ctx.cutOrdnance(p, b)) burstMine(ctx, p, x, y, burstRadiusFx, scaleBps(tierSub, MINE_BURST_DAMAGE_BPS));
      } else {
        ctx.reflectOrdnance(p, b, scaleBps(tierSub, REFLECT_DAMAGE_BPS));
      }
      if (shot.shotBehavior !== SHOT_BEHAVIOR.ORBIT) {
        pushHitUidRing(shot, b.uid);
        shot.pierceRemaining -= 1;
        if (shot.pierceRemaining < 0) shot.active = false;
      }
      break;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Primary tagging (focused LANCE reach)                               */
/* ------------------------------------------------------------------ */

/** Per-volley LANCE reach plan read by `tagPrimary` (module scratch; set by `fire` right before the emit). */
const LANCE_FIRE = { active: false, reachBps: BPS_ONE, bonusFx: 0, sunspear: false };

function tagPrimary(
  _ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  emitterIndex: number,
  emitter: ProjectileEmitterDef,
  volley: OverhaulVolleyState,
): void {
  if (!LANCE_FIRE.active) return;
  // The Sunspear center jet already flies full-screen without a cap.
  if (LANCE_FIRE.sunspear && emitterIndex === 0 && emitter.count === 1 && emitter.spreadAng === 0) return;
  shot.rangeFx = lanceReach(shot.rangeFx, LANCE_FIRE.reachBps, LANCE_FIRE.bonusFx);
  if (shot.hardRangeCapFx > 0) shot.hardRangeCapFx = lanceReach(shot.hardRangeCapFx, LANCE_FIRE.reachBps, LANCE_FIRE.bonusFx);
  shot.maxAgeTicks = maxInt(1, divTrunc(shot.rangeFx, maxInt(1, scaleBps(emitter.speedFx, volley.speedBps))));
}

/* ------------------------------------------------------------------ */
/* Thermal Aegis Ring                                                  */
/* ------------------------------------------------------------------ */

function onAegisCutterHit(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, _shot: V07ShotSlotView, e: EnemySlot): void {
  ctx.applyBurn(e, p.pilot, AEGIS_BURN_DPS_SUB, AEGIS_BURN_TICKS);
}

/**
 * Thermal Aegis partner link: the ring radius around the pilots' midpoint while the partner is Alive within
 * `partnerRangeFx` of `p` (half their distance plus the base ring, capped at `orbitRadiusMaxFx`); 0 when unlinked.
 */
function aegisLinkRadiusFx(tables: V07WeaponTables, world: V07ShotEmitterContext['world'], p: V07PilotWeaponView): number {
  if (ownedRank(p.upgradeMask, FAMILY_BACKDRAFT) < 3) return 0;
  const self = world.players[p.pilot];
  const partner = world.players[p.pilot === 0 ? 1 : 0];
  if (!self.active || self.status !== 'Alive' || !partner.active || partner.status !== 'Alive') return 0;
  const prm = flameParams(tables, FAMILY_BACKDRAFT, 3);
  const dx = partner.x - p.x;
  const dy = partner.y - p.y;
  if (!fxWithinRadius(p.x, p.y, partner.x, partner.y, prm.partnerRangeFx ?? 24_576)) return 0;
  const base = prm.orbitRadiusFx ?? 6_144;
  return minInt(prm.orbitRadiusMaxFx ?? 18_432, base + (intSqrt(dx * dx + dy * dy) >> 1));
}

/* ------------------------------------------------------------------ */
/* Boss expectation                                                    */
/* ------------------------------------------------------------------ */

/**
 * Expected boss-part SubHp × bps per volley: the nozzle fan straight up (bare tier when unfocused or without LANCE).
 * Focused LANCE models the narrowed cone, the scaled reach at the steady-state Pressure bonus, and the Sunspear volley
 * (full-screen center jet, Lv 4+ outer-pair trade).
 */
function flameFanExpectation(tables: V07WeaponTables, tierDef: WeaponTierDef, level: WeaponLevel, lanceRank: number, geo: BossHitGeometry): number {
  const cap = tierDef.hardRangeCapFx ?? tables.weapons.wpn_flame.hardRangeCapFx ?? 0;
  let cone = BPS_ONE;
  let reachBps = BPS_ONE;
  let bonusFx = 0;
  let skipMask = 0;
  const sunspear = lanceRank >= 3;
  if (lanceRank >= 1) {
    const prm = flameParams(tables, FAMILY_LANCE, lanceRank);
    cone = prm.coneBps ?? BPS_ONE;
    reachBps = prm.reachBps ?? BPS_ONE;
    bonusFx = pressureReachFx(tables, lanceRank, PRESSURE_MAX_STEPS);
    if (sunspear && level >= SUNSPEAR_DROP_MIN_LEVEL) skipMask = sunspearSkipMask(tierDef, -(prm.nozzlePairDelta ?? -1));
  }
  let e = 0;
  for (let emIdx = 0; emIdx < tierDef.emitters.length; emIdx++) {
    if ((skipMask & (1 << emIdx)) !== 0) continue;
    const em = tierDef.emitters[emIdx]!;
    const spreadAng = scaleBps(em.spreadAng, cone);
    const isSpecialCore = sunspear && emIdx === 0 && em.count === 1 && em.spreadAng === 0;
    const reach = isSpecialCore
      ? laneCenterReachFx(PLAYFIELD_H_FX, em.speedFx, 0, em.hitboxRadiusFx)
      : lanceRank >= 1
        ? laneCenterReachFx(lanceReach(em.rangeFx, reachBps, bonusFx), em.speedFx, cap > 0 ? lanceReach(cap, reachBps, bonusFx) : 0, em.hitboxRadiusFx)
        : laneCenterReachFx(em.rangeFx, em.speedFx, cap, em.hitboxRadiusFx);
    const x0 = geo.cx + (em.offsetXFx ?? 0);
    for (let i = 0; i < em.count; i++) {
      const ang = (ANGLE_UP + fanOffset(spreadAng, em.count, i)) & 1023;
      if (laneHitsTarget(x0, geo.cy, ang, em.hitboxRadiusFx, reach, geo)) e += em.damageSub * BPS_ONE;
    }
  }
  return e;
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export const FLAME_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    resolveVolleyRanks(volley, p.upgradeMask);
    if (volley.rank2 >= 1) volley.ordnanceBreaker = true;
    if (volley.rank0 >= 1 && p.focused) {
      const prm = flameParams(tables, FAMILY_LANCE, volley.rank0);
      volley.coneBps = prm.coneBps ?? BPS_ONE;
      volley.extraPierce += (prm.pierceBonus ?? 0) + PRESSURE_PIERCE_PER_STEP * pressureSteps(tables, volley.rank0, p.focusHeldTicks);
      if (sunspearLive(tables, volley.rank0, p.focusHeldTicks)) {
        volley.flags |= VOLLEY_FLAG.SPECIAL;
        volley.nozzlePairDelta = prm.nozzlePairDelta ?? -1;
      }
    }
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    FLAME_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);
    const tables = ctx.tables;
    LANCE_FIRE.active = volley.rank0 >= 1 && p.focused;
    LANCE_FIRE.reachBps = BPS_ONE;
    LANCE_FIRE.bonusFx = 0;
    LANCE_FIRE.sunspear = (volley.flags & VOLLEY_FLAG.SPECIAL) !== 0;
    if (LANCE_FIRE.active) {
      LANCE_FIRE.reachBps = flameParams(tables, FAMILY_LANCE, volley.rank0).reachBps ?? BPS_ONE;
      LANCE_FIRE.bonusFx = pressureReachFx(tables, volley.rank0, pressureSteps(tables, volley.rank0, p.focusHeldTicks));
    }
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);
    const regs = p.overhaulRegs;
    if (volley.rank1 >= 1) {
      // The flame tip: where the center jet's range ends (from the fire origin, so Phantom Echo patches follow the echo).
      const tipReach = LANCE_FIRE.active ? lanceReach(params.hardRangeCapFx, LANCE_FIRE.reachBps, LANCE_FIRE.bonusFx) : params.hardRangeCapFx;
      const tipY = p.y - tipReach;
      if (ctx.world.tick >= regs[R_PATCH_NEXT_TICK]!) {
        dropPatch(ctx, p, p.x, tipY);
        regs[R_PATCH_NEXT_TICK] = ctx.world.tick + (flameParams(tables, FAMILY_NAPALM, 1).periodTicks ?? 20);
      }
      if (volley.rank1 >= 2) {
        const prm = flameParams(tables, FAMILY_NAPALM, volley.rank1);
        const hold = maxInt(1, prm.stillHoldTicks ?? 30);
        if (p.stillTicks < hold) {
          regs[R_ANCHOR_NEXT_STILL] = hold;
        } else if (p.stillTicks >= regs[R_ANCHOR_NEXT_STILL]!) {
          // Standing still plants a slag anchor at the flame tip; staying put keeps refreshing the same anchor.
          const anchor = plantOrRefreshAnchor(
            ctx,
            p,
            p.x,
            tipY,
            prm.anchorTicks ?? 300,
            prm.anchorRadiusFx ?? 5_120,
            prm.anchorPulseTicks ?? 15,
            normalizedBonusDamageSub(volley, ANCHOR_PULSE_DAMAGE_BPS),
            prm.anchorCap ?? 4,
            ANCHOR_MERGE_RADIUS_FX,
          );
          if (anchor !== null) {
            // The generic shot-vs-enemy pass does not skip planted anchors: a point contact that never runs out of
            // pierce keeps the first unit touching the slag from consuming it (the pulse is the anchor's damage).
            anchor.radiusFx = 0;
            anchor.pierceRemaining = ANCHOR_CONTACT_PIERCE;
            ctx.emitProc(p, 'slag_anchor', anchor.x, anchor.y);
          }
          regs[R_ANCHOR_NEXT_STILL] = p.stillTicks + hold;
        }
      }
    }
    if (volley.rank2 >= 3) {
      const prm = flameParams(tables, FAMILY_BACKDRAFT, 3);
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

  onShotHit(ctx, p, shot, enemy) {
    // Scorched Earth: flames that strike a ground unit set the ground under it alight (up to half a period early).
    if (shot.genDepth > 0 || shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD || enemy.layer !== 'ground') return;
    if (ownedRank(shot.upgradeMask, FAMILY_NAPALM) < 1) return;
    const regs = p.overhaulRegs;
    const period = flameParams(ctx.tables, FAMILY_NAPALM, 1).periodTicks ?? 20;
    if (ctx.world.tick < regs[R_PATCH_NEXT_TICK]! - (period >> 1)) return;
    dropPatch(ctx, p, enemy.x, enemy.y);
    regs[R_PATCH_NEXT_TICK] = ctx.world.tick + period;
  },

  onShotKill() {},

  onFuseTrigger() {
    return true;
  },

  onAnchorPulse(ctx, p, shot) {
    const rank = ownedRank(shot.upgradeMask, FAMILY_NAPALM);
    if (rank < 2) return;
    const prm = flameParams(ctx.tables, FAMILY_NAPALM, rank);
    igniteNonBossInRadius(ctx, p.pilot, shot.x, shot.y, shot.anchorRadiusFx, prm.burnDpsSub ?? 2_400, prm.burnTicks ?? 90);
  },

  stepOrbiters(ctx, p) {
    const linkRadius = aegisLinkRadiusFx(ctx.tables, ctx.world, p);
    if (ownedRank(p.upgradeMask, FAMILY_BACKDRAFT) >= 3) {
      const centre = linkRadius > 0 ? ORBIT_CENTER.MIDPOINT : ORBIT_CENTER.OWNER;
      for (const s of ctx.world.pools.playerShots) {
        const o = s as V07ShotSlotView;
        if (o.active && o.pilot === p.pilot && o.shotBehavior === SHOT_BEHAVIOR.ORBIT) o.orbitCenterPilot = centre;
      }
    }
    syncOrStepPilotOrbiters(ctx, p, onAegisCutterHit, linkRadius);
  },

  stepPilot(ctx, p) {
    const mask = p.upgradeMask;
    const rankNapalm = ownedRank(mask, FAMILY_NAPALM);
    if (rankNapalm >= 1) {
      const prm = flameParams(ctx.tables, FAMILY_NAPALM, rankNapalm);
      const jamTicks = prm.jamTicks ?? 20;
      const jamScale = prm.jamScaleBps ?? 0;
      // Ground units and turrets inside burning ground (and slag anchors) stay jammed while inside.
      for (const h of ctx.world.pools.hazards) {
        if (isPilotPatch(h, p.pilot)) jamGroundInRadius(ctx, p, h.x, h.y, h.radiusFx, jamTicks, jamScale);
      }
      if (rankNapalm >= 2) {
        for (const s of ctx.world.pools.playerShots) {
          const a = s as V07ShotSlotView;
          if (!a.active || a.pilot !== p.pilot || a.shotBehavior !== SHOT_BEHAVIOR.ANCHOR || a.anchorState !== ANCHOR_STATE.PLANTED) continue;
          jamGroundInRadius(ctx, p, a.x, a.y, a.anchorRadiusFx, jamTicks, jamScale);
        }
      }
      if (rankNapalm >= 3) stepFirewall(ctx, p);
    }
    if (ownedRank(mask, FAMILY_BACKDRAFT) >= 2) stepReturnToSender(ctx, p);
  },

  onGraze() {},
  onBomb() {},

  hitDamageSub(_ctx, _p, _shot, _e, dmgSub) {
    return dmgSub;
  },

  bossVolleyExpectation(tables, tierDef, level, mask, geo, focused) {
    return flameFanExpectation(tables, tierDef, level, focused ? ownedRank(mask, FAMILY_LANCE) : 0, geo);
  },
};
