/**
 * Fire Sharker Overhauls v4 — `wpn_flame` (HG-9 Torch Bulwark) Overhaul behaviors (docs/plans/overhauls-v4.md §3,
 * on the v3 cards of docs/plans/overhauls-v3.md §4). No card takes anything away from the plain Torch.
 *
 *   LANCE     (FOCUS)  I Jet Lance (focused: 50% cone, +40% reach, +1 pierce) → II Heat Build (each 30 t of held
 *                      Focus adds a heat step, max 4: +25% non-boss damage per step; each 60 t unfocused cools one step,
 *                      on one net counter, so a short release costs only its own ticks and a Focus tap barely slows the
 *                      cooling; Afterburner dashes and Strafe Rails keep Focus, so they keep
 *                      heat) → III White Heat (heat climbs to 8 steps, +200%; full-heat LANCE hits ignite non-boss
 *                      targets and burning units burst into 32 px fireballs against non-boss air on death, chaining up
 *                      to a per-pilot per-tick cap). Every jet carries the pilot's current heat, focused or not.
 *   NAPALM    (FLIGHT) I Scorched Earth (240 t, 28 px burning-ground patches: burn both layers, JAM ground) → II Slag
 *                      Anchors (12 t holding still or holding Focus plants an anchor where the centre jet lands — the
 *                      first unit in its path, else the flame tip — cap 4, pulses ×2; a slow focused strafe plants a
 *                      trail) → III Firewall (consecutive anchors link: both layers ignite, enemy bullets slow to 50%).
 *   BACKDRAFT (ROLE)   I Ordnance Cutter (96 px pulses while firing; pulses and flames cut ordnance for air bursts) → II Return
 *                      to Sender (cut missiles / rockets reflect at their launcher for a full volley, cut mines burst)
 *                      → III Thermal Aegis Ring (6 cutters at 56 px that JAM foes and boss guns; partner within 96 px:
 *                      the ring circles the pilots' midpoint, wider).
 *
 * Boss share: only the primary fan reaches boss parts. Patches, anchors, links, cut bursts, reflected rounds,
 * cutters, burns and fireballs are non-boss, so `bossVolleyExpectation` models the fan alone: its cone and its reach
 * (Jet Lance ×1.4 focused). No card scales the fan's damage or cuts its reach (v4). The condition (D-076) combines
 * one level per conditional family, weighted by that family's declared floor-to-peak swing so the boss target is
 * exactly additive:
 *   LANCE II/III  heat, stamped on each primary at fire time (`conditionBps = heat × 10_000 / maxHeat`);
 *   NAPALM III    hit time: a Firewall link across the part 10_000, one of the pilot's anchors on it 5_000;
 *   BACKDRAFT III hit time: the Aegis ring reaching the part 10_000 (point blank).
 * `bossConditionBps` resolves the blend; every non-primary shot sits at the peak.
 *
 * regs: 0 = next tick a Scorched Earth patch may drop at the flame tip, 1 = plant-hold count at which the next slag
 * anchor plants (or refreshes; 0 after a broken hold), 2 = heat steps, 3 = heat phase (twice focused minus unfocused
 * ticks toward the next step: > 0 building, < 0 cooling), 4 = plant-hold ticks (consecutive ticks still or focused), 5 = `tick + 1` of the
 * last per-tick heat / plant-hold advance (`syncPilotTick`, run by `fire` and `stepPilot`, at most once per tick),
 * 6 = next Backdraft pulse tick (0 until first pulse).
 * A pilot that is not Alive or in the deathbomb window drops its heat and plant hold (the orbiter rule).
 */
import { getWeaponTier, type ProjectileEmitterDef, type WeaponLevel, type WeaponTierDef } from '@content/types';
import { BPS_ONE } from '@sim/constants';
import { absInt, divTrunc, fanOffset, fxCos, fxMul, fxSegmentHitsCircle, fxSin, fxWithinRadius, intSqrt, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { allocHazard, enemyIntangible, freeSlot, SLOW_FIELD_KIND, type EnemyBulletSlot, type EnemySlot, type HazardSlot } from '@sim/state/pools';
import { INPUT_BIT } from '@sim/state/world';
import { pushSlowField } from '../overhaulCore';
import {
  ANCHOR_MERGE_RADIUS_FX,
  ANCHOR_STATE,
  SHOT_BEHAVIOR,
  cardBossFloorDeltaBps,
  cardBossPeakDeltaBps,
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
  clampAnchorY,
  emitTierVolley,
  ensureOrbiters,
  normalizedBonusDamageSub,
  plantOrRefreshAnchor,
  pushHitUidRing,
  rangeFalloffDamageSub,
  syncOrStepPilotOrbiters,
  runwayLocked,
  tierTotalDmgSub,
} from './shared';

const FAMILY_LANCE = 0;
const FAMILY_NAPALM = 1;
const FAMILY_BACKDRAFT = 2;

const R_PATCH_NEXT_TICK = 0;
const R_ANCHOR_NEXT_HOLD = 1;
const R_HEAT_STEPS = 2;
const R_HEAT_PHASE = 3;
const R_PLANT_HOLD = 4;
const R_SYNC_TICK = 5;
const R_PULSE_NEXT_TICK = 6;
const R_FORWARD_PUSH = 7;

const ANGLE_UP = 768;
/** Heat Build / White Heat: +25% non-boss damage per heat step (`rampMaxBps / HEAT_STEP_DAMAGE_BPS` steps max). */
const HEAT_STEP_DAMAGE_BPS = 2_500;
/** Slag Anchors: the anchor pulse deals ×2 the shared anchor pulse (non-boss). */
const SLAG_PULSE_DAMAGE_BPS = ANCHOR_PULSE_DAMAGE_BPS * 2;
/** Slag Anchors: half-width of the centre-jet column searched for the unit the slag sticks to. */
const SLAG_COLUMN_HALF_WIDTH_FX = 1_024;
/** Firewall boss condition: one of the pilot's anchors on the part (a link across it is the full 10_000). */
const FIREWALL_ANCHOR_CONDITION_BPS = 5_000;
/** Thermal Aegis cutter hit radius (the shared orbiter radius): the ring reaches a part within ring + part + this. */
const AEGIS_CUTTER_RADIUS_FX = 768;
/** White Heat fireball: 50% of the pilot's tier volley to every non-boss air unit inside the radius. */
const FIREBALL_DAMAGE_BPS = 5_000;
/** Per-tick, per-pilot proc throttle key of the White Heat fireballs (flame-local; other flame procs use none). */
const FIREBALL_PROC_KEY = 5;
/** Fireball queue capacity (the per-tick cap `procsPerTick` is clamped to it). */
const FIREBALL_QUEUE_CAP = 8;
/** Fireball VFX: the renderer's flame-tinted fireball pop (`evolution_proc` kind). */
const FIREBALL_PROC_KIND = 'plasma_burst';
/** Scorched Earth: at most 8 live patches per pilot (the oldest is recycled); a hit may drop one half a period early. */
const PATCH_CAP = 8;
/** Planted slag anchors never spend out on contact (see `fire`). */
const ANCHOR_CONTACT_PIERCE = 1_000_000;
/** Firewall link damage pulse (same cadence as the slag anchor pulse). */
const LINK_PULSE_TICKS = 15;
/** Return to Sender: reflected rounds carry a full tier volley (non-boss). */
const REFLECT_DAMAGE_BPS = 10_000;
/** Ordnance Cutter: every cut round bursts against air for 50% of the tier volley (non-boss). */
const CUT_BURST_DAMAGE_BPS = 5_000;
/** Thermal Aegis cutters persist 10 s and are topped up every volley. */
const AEGIS_ORBIT_LIFETIME_TICKS = 600;
const AEGIS_ORBITER_KIND = 1;

function flameParams(tables: V07WeaponTables, family: number, rank: number) {
  return cardParams(tables, 'wpn_flame', family, rank);
}

/** Heat-step ceiling of LANCE rank `rank` (0 below rank II): 4 for Heat Build, 8 for White Heat. */
function heatMaxSteps(tables: V07WeaponTables, rank: number): number {
  if (rank < 2) return 0;
  return maxInt(1, divTrunc(flameParams(tables, FAMILY_LANCE, rank).rampMaxBps ?? HEAT_STEP_DAMAGE_BPS, HEAT_STEP_DAMAGE_BPS));
}

/** Focused ticks per heat step at LANCE rank `rank`. Cooling takes twice as long. */
function heatHoldTicks(tables: V07WeaponTables, rank: number): number {
  return maxInt(1, flameParams(tables, FAMILY_LANCE, rank).focusHoldTicks ?? 30);
}

/** True while the pilot can keep heat and planted systems: active and Alive, or inside the deathbomb window. */
function pilotFights(ctx: V07ShotEmitterContext, pilot: 0 | 1): boolean {
  const plane = ctx.world.players[pilot];
  return plane.active && (plane.status === 'Alive' || plane.status === 'PendingDeathbomb');
}

/**
 * Advances the pilot's heat and plant hold by this tick, at most once per tick (`fire` runs it before reading them,
 * `stepPilot` on every tick the pilot does not fire). Heat uses half-ticks of Focus.
 * Direction changes preserve progress, including an odd half-tick when crossing a step. No banking past either cap.
 * Plant hold counts consecutive ticks the pilot held still or held Focus (0 below NAPALM II); a broken hold also
 * clears the plant deadline. A pilot that does not fight drops both to 0.
 */
function syncPilotTick(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const regs = p.overhaulRegs;
  const stamp = ctx.world.tick + 1;
  if (regs[R_SYNC_TICK] === stamp) return;
  regs[R_SYNC_TICK] = stamp;
  const fights = pilotFights(ctx, p.pilot);
  const lance = ownedRank(p.upgradeMask, FAMILY_LANCE);
  if (!fights || lance < 2) {
    regs[R_HEAT_STEPS] = 0;
    regs[R_HEAT_PHASE] = 0;
  } else {
    const hold = 2 * heatHoldTicks(ctx.tables, lance);
    const max = heatMaxSteps(ctx.tables, lance);
    let steps = minInt(regs[R_HEAT_STEPS]!, max);
    let phase = regs[R_HEAT_PHASE]! + (p.focused ? 2 : -1);
    if (phase >= hold) {
      steps += 1;
      phase -= hold;
    } else if (phase <= -hold) {
      steps -= 1;
      phase += hold;
    }
    if (steps >= max) {
      steps = max;
      phase = minInt(phase, 0);
    } else if (steps <= 0) {
      steps = 0;
      phase = maxInt(phase, 0);
    }
    regs[R_HEAT_STEPS] = steps;
    regs[R_HEAT_PHASE] = phase;
  }
  const holding = fights && ownedRank(p.upgradeMask, FAMILY_NAPALM) >= 2 && (p.focused || p.stillTicks > 0);
  regs[R_PLANT_HOLD] = holding ? regs[R_PLANT_HOLD]! + 1 : 0;
  // A broken hold also drops the previous hold's plant deadline (fire may not have run on the tick it broke).
  if (!holding) regs[R_ANCHOR_NEXT_HOLD] = 0;
  regs[R_FORWARD_PUSH] = fights && (ctx.world.players[p.pilot].prevInputMask & INPUT_BIT.UP) !== 0 ? 1 : 0;
}

/** Heat condition stamp (bps) of `steps` heat at LANCE rank `rank`: `steps × 10_000 / maxSteps` (0 below rank II). */
function heatConditionBps(tables: V07WeaponTables, rank: number, steps: number): number {
  const max = heatMaxSteps(tables, rank);
  return max <= 0 || steps <= 0 ? 0 : divTrunc(minInt(steps, max) * BPS_ONE, max);
}

/** Heat steps a shot carries, decoded from its condition stamp (round-trips `heatConditionBps` exactly). */
function shotHeatSteps(tables: V07WeaponTables, shot: V07ShotSlotView): number {
  if (shot.conditionBps <= 0) return 0;
  const max = heatMaxSteps(tables, ownedRank(shot.upgradeMask, FAMILY_LANCE));
  return divTrunc(shot.conditionBps * max + BPS_ONE - 1, BPS_ONE);
}

/** True when `shot` is a LANCE primary (the only shots that carry heat). */
function isLancePrimary(shot: V07ShotSlotView): boolean {
  return shot.genDepth === 0 && shot.shotBehavior === SHOT_BEHAVIOR.STANDARD;
}

/** Hit-local Jet Lance melt. A piercing jet keeps its original penetration for the next target. */
export function lanceArmorPenBps(tables: V07WeaponTables, shot: V07ShotSlotView, e: EnemySlot): number {
  if (e.bossPartId !== null || !shot.firedFocused || !isLancePrimary(shot) || shot.moduleShot || shot.isShrapnel ||
      ownedRank(shot.upgradeMask, FAMILY_LANCE) < 1) return shot.armorPenBps;
  return maxInt(shot.armorPenBps, flameParams(tables, FAMILY_LANCE, 1).armorPenBps ?? 0);
}

/** True when `shot` is a Bunker Buster BREACH shell fired at full pressure (its hits fracture/ignite). */
function isFullHeatShot(shot: V07ShotSlotView): boolean {
  if (shot.conditionBps < BPS_ONE || !isLancePrimary(shot)) return false;
  return ownedRank(shot.upgradeMask, FAMILY_LANCE) >= 3;
}

function pilotTierTotal(tables: V07WeaponTables, level: WeaponLevel): number {
  return tierTotalDmgSub(getWeaponTier(tables.weapons.wpn_flame, level));
}

/** D-022 hard range ceiling Y for `p`'s current `wpn_flame` tier (0 secondary damage past this line). */
function tierWallY(tables: V07WeaponTables, p: V07PilotWeaponView): number {
  const capFx = getWeaponTier(tables.weapons.wpn_flame, p.weaponLevel).hardRangeCapFx ?? tables.weapons.wpn_flame.hardRangeCapFx ?? 0;
  return p.y - capFx;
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

/** Patches and anchors JAM ground guns. Patches also ignite aircraft for their remaining lifetime. */
function stepSlagZone(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, xFx: number, yFx: number, radiusFx: number, ticks: number, scale: number, patch?: HazardSlot): void {
  for (const e of ctx.world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e) || !fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) continue;
    if (e.layer === 'ground') {
      ctx.jamEnemy(p, e, ticks, scale);
    } else if (patch && patch.remainingTicks > 1 && isNonBossTarget(e)) {
      // Short refresh window (capped by patch remaining life) so brushing a patch never stretches a White Heat burn to 4 s.
      ctx.applyBurn(e, p.pilot, patch.damageSub, minInt(ticks + 1, patch.remainingTicks - 1));
    }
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
 * `stepHazardsAndBurn` scrolls them and burns ground units. The Torch hook adds ground JAM and airborne burn.
 * A patch inside an existing one refreshes it; past `PATCH_CAP` the oldest one is recycled.
 */
function dropPatch(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, xFx: number, yFx: number): void {
  const prm = flameParams(ctx.tables, FAMILY_NAPALM, 1);
  const ticks = prm.durationTicks ?? 240;
  const radiusFx = prm.splashRadiusFx ?? 7_168;
  const y = maxInt(yFx, tierWallY(ctx.tables, p) + radiusFx);
  const hazards = ctx.world.pools.hazards;
  let count = 0;
  let oldest = -1;
  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i]!;
    if (!isPilotPatch(h, p.pilot)) continue;
    if (fxWithinRadius(xFx, y, h.x, h.y, h.radiusFx)) {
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
  h.y = y;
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

/** Firewall: every link registers a slow-field segment, ignites both layers and pulses non-boss damage. */
function stepFirewall(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const prm = flameParams(ctx.tables, FAMILY_NAPALM, 3);
  const halfW = prm.linkWidthFx ?? 2_048;
  const n = collectAnchorsByAge(ctx, p.pilot);
  const pulse = ctx.world.tick % LINK_PULSE_TICKS === 0;
  for (let i = 1; i < n; i++) {
    const a = LINK_ANCHORS[i - 1]!;
    const b = LINK_ANCHORS[i]!;
    pushSlowField(ctx.world, SLOW_FIELD_KIND.SEGMENT, a.x, a.y, b.x, b.y, halfW, prm.slowScaleBps ?? 5_000, p.pilot);
    const minX = minInt(a.x, b.x);
    const maxX = maxInt(a.x, b.x);
    const minY = minInt(a.y, b.y);
    const maxY = maxInt(a.y, b.y);
    for (const e of ctx.world.pools.enemies) {
      if (!isNonBossTarget(e)) continue;
      const r = halfW + e.radiusFx;
      if (e.x + r < minX || e.x - r > maxX || e.y + r < minY || e.y - r > maxY) continue;
      if (!fxSegmentHitsCircle(a.x, a.y, b.x, b.y, e.x, e.y, r)) continue;
      ctx.applyBurn(e, p.pilot, prm.burnDpsSub ?? 2_400, prm.burnTicks ?? 90);
      if (pulse) damageSecondary(ctx, p, e, a.damageSub, 'splash');
    }
  }
  for (let i = 0; i < n; i++) LINK_ANCHORS[i] = null;
}

/* ------------------------------------------------------------------ */
/* BACKDRAFT: Ordnance Cutter bursts + Return to Sender                */
/* ------------------------------------------------------------------ */

/** Secondary kills bypass the primary hit hooks. Fireball chains have their own capped FIFO. */
function damageSecondary(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, e: EnemySlot, damage: number, source: 'shockwave' | 'splash'): void {
  if (ctx.damageEnemy(p, e, damage, source) > 0 && e.hpSub <= 0 && e.burnTicks > 0) {
    FLAME_BEHAVIOR.onBurnKill?.(ctx, p, e);
  }
}

/** A cut round bursts in place against non-boss air only (strictly inside the D-022 hard range wall). */
function burstCutRound(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, xFx: number, yFx: number, radiusFx: number, damageSub: number): void {
  const wallY = tierWallY(ctx.tables, p);
  for (const e of ctx.world.pools.enemies) {
    if (!isNonBossTarget(e) || e.layer !== 'air' || e.y + e.radiusFx < wallY || !fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) continue;
    damageSecondary(ctx, p, e, damageSub, 'splash');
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

/** The first primary or cutter touching a destructible round between pulses. */
function touchingFlame(ctx: V07ShotEmitterContext, pilot: 0 | 1, b: EnemyBulletSlot): V07ShotSlotView | null {
  for (const shot of ctx.world.pools.playerShots) {
    if (!shot.active || shot.pilot !== pilot || !shot.ordnanceBreaker || shot.genDepth > 0 || shot.isInterceptor) continue;
    if (shot.shotBehavior !== SHOT_BEHAVIOR.ANCHOR && flameTouches(shot, b.x, b.y, b.radiusFx)) return shot;
  }
  return null;
}

/** The pulse, jets and moving cutters all use the same Return to Sender rule. */
function interceptBackdraft(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, b: EnemyBulletSlot): void {
  const rank = ownedRank(p.upgradeMask, FAMILY_BACKDRAFT);
  const tierSub = pilotTierTotal(ctx.tables, p.weaponLevel);
  if (rank >= 2 && b.ordnanceKind !== 'mine') {
    ctx.reflectOrdnance(p, b, scaleBps(tierSub, REFLECT_DAMAGE_BPS));
    return;
  }
  const radius = flameParams(ctx.tables, FAMILY_BACKDRAFT, minInt(rank, 2)).splashRadiusFx ?? 6_144;
  const x = b.x;
  const y = b.y;
  if (ctx.cutOrdnance(p, b)) burstCutRound(ctx, p, x, y, radius, scaleBps(tierSub, CUT_BURST_DAMAGE_BPS));
}

/**
 * BACKDRAFT runs before generic ordnance interception. Pulses damage both layers while firing and share the
 * contact cut with the jets and cutters. Rank II returns missiles and rockets to their launcher. Mines still burst.
 */
function stepBackdraft(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, rank: number): void {
  const { world, tables } = ctx;
  const plane = world.players[p.pilot];
  const firing = (plane.prevInputMask & INPUT_BIT.FIRE) !== 0 || plane.autofireEnabled;
  const prm = flameParams(tables, FAMILY_BACKDRAFT, minInt(rank, 2));
  let pulseRadiusFx = 0;
  if (plane.active && plane.status === 'Alive' && firing && !world.timeline.sectorClearInvuln &&
      !runwayLocked(world, tables) && world.tick >= p.overhaulRegs[R_PULSE_NEXT_TICK]!) {
    p.overhaulRegs[R_PULSE_NEXT_TICK] = world.tick + (prm.periodTicks ?? 60);
    pulseRadiusFx = prm.nearRangeFx ?? 24_576;
    const tierSub = pilotTierTotal(tables, p.weaponLevel);
    // damageSegment labels hits as arc. Keep thermal kills attributed to the shockwave.
    const damage = scaleBps(tierSub, prm.nearDamageBps ?? 6_000);
    for (const e of world.pools.enemies) {
      if (!isNonBossTarget(e) || !fxWithinRadius(p.x, p.y, e.x, e.y, pulseRadiusFx + e.radiusFx)) continue;
      damageSecondary(ctx, p, e, damage, 'shockwave');
    }
  }
  for (const b of world.pools.enemyBullets) {
    if (!b.active || b.ordnanceKind === 'none') continue;
    // A pulse intercepts first, so a coincident primary keeps its pierce.
    const pulsed = pulseRadiusFx > 0 && fxWithinRadius(p.x, p.y, b.x, b.y, pulseRadiusFx + b.radiusFx);
    const shot = pulsed ? null : touchingFlame(ctx, p.pilot, b);
    if (!pulsed && shot === null) continue;
    interceptBackdraft(ctx, p, b);
    if (shot !== null && shot.shotBehavior !== SHOT_BEHAVIOR.ORBIT) {
      pushHitUidRing(shot, b.uid);
      shot.pierceRemaining -= 1;
      if (shot.pierceRemaining < 0) shot.active = false;
    }
  }
}

/* ------------------------------------------------------------------ */
/* LANCE: White Heat fireballs                                         */
/* ------------------------------------------------------------------ */

/** Pending fireball centres (module scratch, drained FIFO within one `whiteHeatBurst` call; never retained). */
const FIREBALL_X = new Int32Array(FIREBALL_QUEUE_CAP);
const FIREBALL_Y = new Int32Array(FIREBALL_QUEUE_CAP);

/** Queues a fireball for `p` at (`xFx`, `yFx`) when the per-tick cap allows; returns the new queue tail. */
function queueFireball(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, cap: number, tail: number, xFx: number, yFx: number): number {
  if (tail >= FIREBALL_QUEUE_CAP || !ctx.procAllowed(p, FIREBALL_PROC_KEY, cap)) return tail;
  FIREBALL_X[tail] = xFx;
  FIREBALL_Y[tail] = yFx;
  return tail + 1;
}

/**
 * Bunker Buster: a fractured (burning) unit died at (`xFx`, `yFx`) and detonates into tungsten shrapnel that damages
 * every non-boss air and ground unit inside `splashRadiusFx` (34 px; never boss parts). Fractured units killed by the
 * detonation chain in turn, FIFO in enemy pool order, up to the per-pilot per-tick cap (`procsPerTick`).
 */
function whiteHeatBurst(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, xFx: number, yFx: number): void {
  const prm = flameParams(ctx.tables, FAMILY_LANCE, 3);
  const cap = minInt(FIREBALL_QUEUE_CAP, prm.procsPerTick ?? 6);
  const radiusFx = prm.splashRadiusFx ?? 8_704;
  const damageSub = scaleBps(pilotTierTotal(ctx.tables, p.weaponLevel), FIREBALL_DAMAGE_BPS);
  const wallY = tierWallY(ctx.tables, p);
  let tail = queueFireball(ctx, p, cap, 0, xFx, yFx);
  for (let head = 0; head < tail; head++) {
    const fx = FIREBALL_X[head]!;
    const fy = FIREBALL_Y[head]!;
    ctx.emitProc(p, FIREBALL_PROC_KIND, fx, fy);
    for (const e of ctx.world.pools.enemies) {
      if (!isNonBossTarget(e) || e.y + e.radiusFx < wallY || !fxWithinRadius(fx, fy, e.x, e.y, radiusFx + e.radiusFx)) continue;
      const burning = e.burnTicks > 0;
      ctx.damageEnemy(p, e, damageSub, 'splash');
      if (burning && e.hpSub <= 0) tail = queueFireball(ctx, p, cap, tail, e.x, e.y);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Primary tagging (overpressure stamp, recoil drive variant)          */
/* ------------------------------------------------------------------ */

/** Per-volley plan read by `tagPrimary` (module scratch; set by `fire` right before the emit). `heat` is bps. */
const FIRE_PLAN = { heat: 0, recoilDrive: 0 };

function tagPrimary(
  _ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  _emitter: ProjectileEmitterDef,
  _volley: OverhaulVolleyState,
): void {
  // Overpressure is stamped at fire time as the BREACH condition level (0 below rank II); Recoil Drive forward-push
  // cadence variant is stamped in `orbitAngleAng` (only ORBIT shots read it) for `bossVolleyVariant`.
  // Hard range caps are NEVER stretched under Focus.
  shot.conditionBps = FIRE_PLAN.heat;
  shot.orbitAngleAng = FIRE_PLAN.recoilDrive;
}

/* ------------------------------------------------------------------ */
/* NAPALM II: where the slag sticks                                    */
/* ------------------------------------------------------------------ */

/**
 * Y of the slag anchor: the centre of the nearest live unit (boss parts included) whose body crosses the centre jet
 * within `reachFx` ahead of (`xFx`, `yFx`); the flame tip `yFx − reachFx` when nothing is in the way.
 */
function slagTipY(ctx: V07ShotEmitterContext, xFx: number, yFx: number, reachFx: number): number {
  let tip = yFx - reachFx;
  for (const e of ctx.world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e) || e.y >= yFx || e.y <= tip) continue;
    if (absInt(e.x - xFx) > e.radiusFx + SLAG_COLUMN_HALF_WIDTH_FX) continue;
    tip = e.y;
  }
  return tip;
}

/* ------------------------------------------------------------------ */
/* Boss conditions (NAPALM III links, BACKDRAFT III ring)              */
/* ------------------------------------------------------------------ */

/** Firewall: 10_000 when one of the pilot's links crosses part `e`, 5_000 when only an anchor sits on it, else 0. */
function firewallConditionBps(ctx: V07ShotEmitterContext, pilot: 0 | 1, e: EnemySlot): number {
  const halfW = flameParams(ctx.tables, FAMILY_NAPALM, 3).linkWidthFx ?? 2_048;
  const n = collectAnchorsByAge(ctx, pilot);
  let level = 0;
  for (let i = 0; i < n && level < BPS_ONE; i++) {
    const a = LINK_ANCHORS[i]!;
    if (level === 0 && fxWithinRadius(a.x, a.y, e.x, e.y, a.anchorRadiusFx + e.radiusFx)) level = FIREWALL_ANCHOR_CONDITION_BPS;
    if (i > 0) {
      const prev = LINK_ANCHORS[i - 1]!;
      if (fxSegmentHitsCircle(prev.x, prev.y, a.x, a.y, e.x, e.y, halfW + e.radiusFx)) level = BPS_ONE;
    }
  }
  for (let i = 0; i < n; i++) LINK_ANCHORS[i] = null;
  return level;
}

/** Thermal Aegis: 10_000 when the pilot's cutter ring (owner- or midpoint-centred) reaches part `e`, else 0. */
function aegisConditionBps(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, e: EnemySlot): number {
  const linkRadius = aegisLinkRadiusFx(ctx.tables, ctx.world, p);
  let cx = p.x;
  let cy = p.y;
  let r = flameParams(ctx.tables, FAMILY_BACKDRAFT, 3).orbitRadiusFx ?? 14_336;
  if (linkRadius > 0) {
    const partner = ctx.world.players[p.pilot === 0 ? 1 : 0];
    cx = divTrunc(p.x + partner.x, 2);
    cy = divTrunc(p.y + partner.y, 2);
    r = linkRadius;
  }
  return fxWithinRadius(cx, cy, e.x, e.y, r + e.radiusFx + AEGIS_CUTTER_RADIUS_FX) ? BPS_ONE : 0;
}

/** Declared floor-to-peak boss swing (bps) of ranks I..`rank` of `family`. */
function familySwingBps(tables: V07WeaponTables, family: number, rank: number): number {
  let swing = 0;
  for (let r = 1; r <= rank; r++) swing += cardBossPeakDeltaBps(tables, 'wpn_flame', family, r) - cardBossFloorDeltaBps(tables, 'wpn_flame', family, r);
  return swing;
}

/* ------------------------------------------------------------------ */
/* Thermal Aegis Ring                                                  */
/* ------------------------------------------------------------------ */

/** Thermal Aegis cutter contact (non-boss only: cutters are shrapnel): burn, and a full JAM of the stage enemy. */
function onAegisCutterHit(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, _shot: V07ShotSlotView, e: EnemySlot): void {
  if (e.hpSub <= 0) {
    if (e.burnTicks > 0) FLAME_BEHAVIOR.onBurnKill?.(ctx, p, e);
    return;
  }
  const prm = flameParams(ctx.tables, FAMILY_BACKDRAFT, 3);
  ctx.applyBurn(e, p.pilot, prm.burnDpsSub ?? 6_000, prm.burnTicks ?? 90);
  ctx.jamEnemy(p, e, prm.jamTicks ?? 40, prm.jamScaleBps ?? 0);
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
  const base = prm.orbitRadiusFx ?? 14_336;
  return minInt(prm.orbitRadiusMaxFx ?? 22_528, base + (intSqrt(dx * dx + dy * dy) >> 1));
}

/* ------------------------------------------------------------------ */
/* Boss expectation                                                    */
/* ------------------------------------------------------------------ */

/**
 * Falloff-weighted damage one straight jet lands on the static part `geo`, flown tick by tick exactly as the sim
 * flies it: LUT velocity, `maxAgeTicks` collision passes, the hard range cap pinning the plume's leading edge by
 * vertical distance (`stepPlayerShots`), the swept segment test (`shotHitsCircle`) and the falloff at the hit point.
 * 0 when the lane misses. An analytic reach test would cap angled lanes short and ignore falloff, so the fringe of the
 * wide bare cone (and far hits) would read wrong against the long focused jet.
 */
function laneFalloffDamageSub(
  tables: V07WeaponTables,
  x0: number,
  y0: number,
  ang: number,
  speedFx: number,
  radiusFx: number,
  maxAgeTicks: number,
  capFx: number,
  damageSub: number,
  geo: BossHitGeometry,
): number {
  const vx = fxMul(fxCos(ang), speedFx);
  const vy = fxMul(fxSin(ang), speedFx);
  const r = radiusFx + geo.tr;
  const minY = capFx > 0 ? y0 - capFx + radiusFx : 0;
  let x = x0;
  let y = y0;
  for (let age = 1; age <= maxAgeTicks; age++) {
    const px = x;
    const py = y;
    x += vx;
    y += vy;
    const pinned = capFx > 0 && y <= minY;
    if (pinned) y = minY;
    const inBox = geo.tx + r >= minInt(px, x) && geo.tx - r <= maxInt(px, x) && geo.ty + r >= minInt(py, y) && geo.ty - r <= maxInt(py, y);
    if (inBox && fxSegmentHitsCircle(px, py, x, y, geo.tx, geo.ty, r)) {
      return rangeFalloffDamageSub(tables.weapons.wpn_flame.falloff, damageSub, pinned ? capFx : absInt(y0 - y), 0);
    }
    if (pinned) break;
  }
  return 0;
}

/**
 * Expected boss-part SubHp × bps per volley: the flak fan straight up under `mask` in that FOCUS state — only the
 * focused Shaped Charge cone compression (`coneBps`), never extending the tier's `115–180 px` hard range cap. Each
 * shell is flown and fallen off as the sim does it (`laneFalloffDamageSub`). `mask = 0` is the bare tier.
 */
function flameFanExpectation(tables: V07WeaponTables, tierDef: WeaponTierDef, mask: number, focused: boolean, geo: BossHitGeometry): number {
  const capFx = tierDef.hardRangeCapFx ?? tables.weapons.wpn_flame.hardRangeCapFx ?? 0;
  const lanceRank = focused ? ownedRank(mask, FAMILY_LANCE) : 0;
  const cone = lanceRank >= 1 ? flameParams(tables, FAMILY_LANCE, lanceRank).coneBps ?? BPS_ONE : BPS_ONE;
  let e = 0;
  for (const em of tierDef.emitters) {
    const spreadAng = scaleBps(em.spreadAng, cone);
    const rangeFx = em.rangeFx;
    const maxAge = maxInt(1, divTrunc(rangeFx, maxInt(1, em.speedFx)));
    const x0 = geo.cx + (em.offsetXFx ?? 0);
    for (let i = 0; i < em.count; i++) {
      const ang = (ANGLE_UP + fanOffset(spreadAng, em.count, i)) & 1023;
      e += laneFalloffDamageSub(tables, x0, geo.cy, ang, em.speedFx, em.hitboxRadiusFx, maxAge, capFx, em.damageSub, geo) * BPS_ONE;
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
      volley.extraPierce += prm.pierceBonus ?? 0;
    }
    const rawInput = (p as { readonly prevInputMask?: number }).prevInputMask;
    const pushingForward = rawInput !== undefined ? (rawInput & INPUT_BIT.UP) !== 0 : p.overhaulRegs[R_FORWARD_PUSH] !== 0;
    if (volley.rank1 >= 1 && pushingForward) {
      volley.cadenceBonusBps += flameParams(tables, FAMILY_NAPALM, 1).cadenceBonusBps ?? 1_500;
    }
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    const tables = ctx.tables;
    const regs = p.overhaulRegs;
    syncPilotTick(ctx, p);
    FLAME_BEHAVIOR.planVolley(tables, p, tierDef, volley);
    FIRE_PLAN.heat = volley.rank0 >= 2 ? heatConditionBps(tables, volley.rank0, regs[R_HEAT_STEPS]!) : 0;
    FIRE_PLAN.recoilDrive = volley.rank1 >= 1 && volley.cadenceBonusBps > 0 ? 1 : 0;
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);
    if (volley.rank1 >= 1) {
      // End-cap flak wall: where the center shell detonates (from the fire origin, so Phantom Echo craters follow the echo).
      const tipReach = params.hardRangeCapFx;
      const tipY = p.y - tipReach;
      if (ctx.world.tick >= regs[R_PATCH_NEXT_TICK]!) {
        dropPatch(ctx, p, p.x, tipY);
        regs[R_PATCH_NEXT_TICK] = ctx.world.tick + (flameParams(tables, FAMILY_NAPALM, 1).periodTicks ?? 20);
      }
      if (volley.rank1 >= 2) {
        const prm = flameParams(tables, FAMILY_NAPALM, volley.rank1);
        const hold = maxInt(1, prm.stillHoldTicks ?? 12);
        const held = regs[R_PLANT_HOLD]!;
        if (held < hold) {
          regs[R_ANCHOR_NEXT_HOLD] = hold;
        } else if (held >= regs[R_ANCHOR_NEXT_HOLD]!) {
          // Holding still or holding Focus plants a slag anchor where the centre jet lands (the first unit in its
          // path, boss parts included, else the flame tip); staying put keeps refreshing the same anchor, and a slow
          // focused strafe lays a fresh one every `hold` ticks.
          // At 320 Fx per focused tick the jet moves 15 px per plant. A 12 px merge keeps the trail distinct.
          const anchorRadiusFx = prm.anchorRadiusFx ?? 5_120;
          const y = clampAnchorY(maxInt(slagTipY(ctx, p.x, p.y, tipReach), tierWallY(tables, p) + anchorRadiusFx));
          const merge = prm.mergeRadiusFx ?? ANCHOR_MERGE_RADIUS_FX;
          // A refresh every 12 ticks would otherwise keep resetting the 15-tick pulse before it fires.
          let pulseTimer = prm.anchorPulseTicks ?? 15;
          for (const a of ctx.world.pools.playerShots) {
            if (!a.active || a.pilot !== p.pilot || a.shotBehavior !== SHOT_BEHAVIOR.ANCHOR || a.anchorState !== ANCHOR_STATE.PLANTED) continue;
            if (fxWithinRadius(p.x, y, a.x, a.y, merge)) {
              pulseTimer = a.anchorPulseTimer;
              break;
            }
          }
          const anchor = plantOrRefreshAnchor(
            ctx,
            p,
            p.x,
            y,
            prm.anchorTicks ?? 300,
            anchorRadiusFx,
            prm.anchorPulseTicks ?? 15,
            normalizedBonusDamageSub(volley, SLAG_PULSE_DAMAGE_BPS),
            prm.anchorCap ?? 4,
            merge,
          );
          if (anchor !== null) {
            // The generic shot-vs-enemy pass does not skip planted anchors: a point contact that never runs out of
            // pierce keeps the first unit touching the slag from consuming it (the pulse is the anchor's damage).
            anchor.anchorPulseTimer = pulseTimer;
            anchor.radiusFx = 0;
            anchor.pierceRemaining = ANCHOR_CONTACT_PIERCE;
            ctx.emitProc(p, 'slag_anchor', anchor.x, anchor.y);
          }
          regs[R_ANCHOR_NEXT_HOLD] = held + hold;
        }
      }
    }
    if (volley.rank2 >= 3) {
      const prm = flameParams(tables, FAMILY_BACKDRAFT, 3);
      ensureOrbiters(
        ctx,
        p,
        prm.orbitCap ?? 6,
        prm.orbitRadiusFx ?? 14_336,
        prm.orbitAngVelAng ?? 10,
        normalizedBonusDamageSub(volley, ANCHOR_PULSE_DAMAGE_BPS),
        AEGIS_ORBIT_LIFETIME_TICKS,
        true,
        AEGIS_ORBITER_KIND,
        prm,
      );
    }
  },

  onShotHit(ctx, p, shot, enemy) {
    // White Heat: every full-heat LANCE hit ignites its non-boss target (`applyBurn` never burns boss parts).
    if (enemy.bossPartId === null && isFullHeatShot(shot)) {
      const prm = flameParams(ctx.tables, FAMILY_LANCE, 3);
      ctx.applyBurn(enemy, p.pilot, prm.burnDpsSub ?? 4_800, prm.burnTicks ?? 120);
    }
    // Scorched Earth: flames that strike a ground unit set the ground under it alight (up to half a period early).
    if (shot.genDepth > 0 || shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD || enemy.layer !== 'ground') return;
    if (ownedRank(shot.upgradeMask, FAMILY_NAPALM) < 1) return;
    const regs = p.overhaulRegs;
    const period = flameParams(ctx.tables, FAMILY_NAPALM, 1).periodTicks ?? 20;
    if (ctx.world.tick < regs[R_PATCH_NEXT_TICK]! - (period >> 1)) return;
    dropPatch(ctx, p, enemy.x, enemy.y);
    regs[R_PATCH_NEXT_TICK] = ctx.world.tick + period;
  },

  onShotKill(ctx, p, shot, killed) {
    // White Heat: a burning unit (or one a full-heat jet ignites as it kills) bursts into a fireball.
    if (ownedRank(shot.upgradeMask, FAMILY_LANCE) < 3) return;
    if (killed.burnTicks > 0 || isFullHeatShot(shot)) whiteHeatBurst(ctx, p, killed.x, killed.y);
  },

  onBurnKill(ctx, p, killed) {
    // White Heat: a unit this pilot's burn finishes bursts into a fireball too.
    if (p.weaponId !== 'wpn_flame' || ownedRank(p.upgradeMask, FAMILY_LANCE) < 3) return;
    whiteHeatBurst(ctx, p, killed.x, killed.y);
  },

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
    if (ownedRank(p.upgradeMask, FAMILY_BACKDRAFT) < 3) {
      syncOrStepPilotOrbiters(ctx, p, null);
      return;
    }
    const linkRadius = aegisLinkRadiusFx(ctx.tables, ctx.world, p);
    const centre = linkRadius > 0 ? ORBIT_CENTER.MIDPOINT : ORBIT_CENTER.OWNER;
    for (const o of ctx.world.pools.playerShots) {
      if (o.active && o.pilot === p.pilot && o.shotBehavior === SHOT_BEHAVIOR.ORBIT) o.orbitCenterPilot = centre;
    }
    const ring = flameParams(ctx.tables, FAMILY_BACKDRAFT, 3);
    if (syncOrStepPilotOrbiters(ctx, p, onAegisCutterHit, linkRadius, ring, 0, 0, 0, interceptBackdraft) === 0) return;
    // Only live cutter contacts JAM hardpoints. The shared JAM rule protects cores and enforces immunity.
    for (const e of ctx.world.pools.enemies) {
      if (!e.active || e.bossPartId === null || e.hpSub <= 0 || e.leadInTicks > 0 || !e.shutterOpen || enemyIntangible(e)) continue;
      for (const o of ctx.world.pools.playerShots) {
        if (!o.active || o.pilot !== p.pilot || o.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
        if (!fxWithinRadius(o.x, o.y, e.x, e.y, o.radiusFx + e.radiusFx)) continue;
        ctx.jamEnemy(p, e, ring.jamTicks ?? 40, ring.jamScaleBps ?? 0);
        break;
      }
    }
  },

  stepPilot(ctx, p) {
    // Heat and plant hold advance every tick, fired or not (a no-op on a tick `fire` already synced).
    syncPilotTick(ctx, p);
    const mask = p.upgradeMask;
    const rankNapalm = ownedRank(mask, FAMILY_NAPALM);
    if (rankNapalm >= 1) {
      const prm = flameParams(ctx.tables, FAMILY_NAPALM, rankNapalm);
      const jamTicks = prm.jamTicks ?? 20;
      const jamScale = prm.jamScaleBps ?? 0;
      // Ground units and turrets inside burning ground (and slag anchors) stay jammed while inside.
      for (const h of ctx.world.pools.hazards) {
        if (isPilotPatch(h, p.pilot)) stepSlagZone(ctx, p, h.x, h.y, h.radiusFx, jamTicks, jamScale, h);
      }
      if (rankNapalm >= 2) {
        for (const s of ctx.world.pools.playerShots) {
          const a = s as V07ShotSlotView;
          if (!a.active || a.pilot !== p.pilot || a.shotBehavior !== SHOT_BEHAVIOR.ANCHOR || a.anchorState !== ANCHOR_STATE.PLANTED) continue;
          stepSlagZone(ctx, p, a.x, a.y, a.anchorRadiusFx, jamTicks, jamScale);
        }
      }
      if (rankNapalm >= 3) stepFirewall(ctx, p);
    }
    const rankBackdraft = ownedRank(mask, FAMILY_BACKDRAFT);
    if (rankBackdraft >= 1) stepBackdraft(ctx, p, rankBackdraft);
  },

  onGraze() {},
  onBomb() {},

  hitDamageSub(ctx, _p, shot, e, dmgSub) {
    // Heat Build / White Heat: only the primary fan carries heat (stamped at fire time). Boss parts take the heat
    // through the shared condition calibration (`bossConditionBps`), never here.
    if (!isLancePrimary(shot) || e.bossPartId !== null) return dmgSub;
    if (ownedRank(shot.upgradeMask, FAMILY_LANCE) < 2) return dmgSub;
    const steps = shotHeatSteps(ctx.tables, shot);
    return steps > 0 ? scaleBps(dmgSub, BPS_ONE + steps * HEAT_STEP_DAMAGE_BPS) : dmgSub;
  },

  bossConditionBps(ctx, p, shot, e) {
    // Every non-primary shot sits at the peak. A primary blends one level per conditional family, weighted by that
    // family's declared floor-to-peak swing, so `T(c)` is exactly floor + Σ swing × level: heat (LANCE II/III, stamped),
    // Firewall links on the part (NAPALM III) and the Aegis ring on the part (BACKDRAFT III), both at hit time.
    if (!isLancePrimary(shot)) return BPS_ONE;
    const mask = shot.upgradeMask;
    const tables = ctx.tables;
    const swingLance = familySwingBps(tables, FAMILY_LANCE, ownedRank(mask, FAMILY_LANCE));
    const swingNapalm = familySwingBps(tables, FAMILY_NAPALM, ownedRank(mask, FAMILY_NAPALM));
    const swingBackdraft = familySwingBps(tables, FAMILY_BACKDRAFT, ownedRank(mask, FAMILY_BACKDRAFT));
    const total = swingLance + swingNapalm + swingBackdraft;
    if (total <= 0) return BPS_ONE;
    let acc = swingLance * shot.conditionBps;
    if (swingNapalm > 0) acc += swingNapalm * firewallConditionBps(ctx, p.pilot, e);
    if (swingBackdraft > 0) acc += swingBackdraft * aegisConditionBps(ctx, p, e);
    return divTrunc(acc, total);
  },

  bossVolleyVariant(shot) {
    return shot.shotBehavior === SHOT_BEHAVIOR.ORBIT ? 0 : shot.orbitAngleAng;
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo, focused, _shotClass, variant) {
    let e = flameFanExpectation(tables, tierDef, mask, focused, geo);
    if (mask !== 0 && ownedRank(mask, FAMILY_NAPALM) >= 1 && variant !== undefined && (variant & 1) !== 0) {
      const cadenceBonusBps = flameParams(tables, FAMILY_NAPALM, 1).cadenceBonusBps ?? 1_500;
      e = divTrunc(e * (BPS_ONE + cadenceBonusBps), BPS_ONE);
    }
    return e;
  },
};
