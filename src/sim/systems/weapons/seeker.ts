/**
 * Fire Sharker Roster v2 — `wpn_seeker` (VX-5 Volt Wasp — Volt Wing-Pods) weapon & Overhaul behaviors
 * (docs/plans/roster-v2-pods-chakram.md §1–§2).
 *
 * Non-homing active-positioning weapon: a forward hull twin cannon plus 1..4 trailing swivel wing-pods
 * sampled from a 16-entry movement trail ring buffer (`podTrailX/Y`, 4 px spacing; pods lag 3/6/9/12 samples
 * = 12/24/36/48 px along the flight path). Unfocused strafing counter-swivels pod aim up to ±25° (±72 Ang;
 * ±36° / ±102 Ang with Pendulum Whip). Holding Focus on bare Wasp locks every pod's relative offset and
 * swivel angle (Option 1 Focus Lock, D-023) without pushing new trail samples, preserving sculpted formations
 * during micro-dodges while keeping stationary Focused vs Unfocused volleys 100% identical. The trail keeps the
 * exact frozen offsets (D-097); only the drawn / firing `podPosX` is clamped on-screen (`[4, 266] px`).
 *
 * Families (grammar order 0 FOCUS / 1 FLIGHT / 2 ROLE):
 *   0 VECTOR — Pincer Lock (Focus focal convergence + pod pierce), Crossfire Lattice (focal crossfire +
 *              40% armor pen + stage armor shred), Focus Array (0.75 s Focus hold → 3 s forward volt array).
 *   1 WHIP   — Pendulum Whip (±36° swivel + 15% bolt speed), Brake Snap (move → stop 8t volt burst + JAM),
 *              Volt Overdrive (graze → 2 s +15% cadence + non-boss volt arcs every 12t).
 *   2 ESCORT — Pod Cutters (56 px ordnance cut + stage zap), Static Screen (pod-to-pod 55% slow + ordnance cut),
 *              Wingmate Link (4 N3 ORBIT escort pods: 2+2 on Alive partner within 112 px, or 4 solo + 45% slow).
 *
 * `overhaulRegs` map (8 slots, zeroed on sector start):
 *   0 ARRAY_TICKS          — Focus Array remaining active ticks (`0..180`).
 *   1 OVERDRIVE_TICKS      — Volt Overdrive remaining active ticks (`0..120`).
 *   2 BRAKE_ARMED          — Brake Snap arming flag (`0` = disarmed, `1` = moved since last snap).
 *   3 LAST_REAL_X          — Last synced real plane X (Fx) for Phantom Echo pod origin translation.
 *   4 LAST_REAL_Y          — Last synced real plane Y (Fx) for Phantom Echo pod origin translation.
 *   5 LAST_SYNC_TICK       — `world.tick + 1` of last pod trail/aim sync (`0` = needs trail seed).
 *   6 OVERDRIVE_ARC_TIMER  — Volt Overdrive volt-arc cadence countdown (`periodTicks = 12`).
 *   7 ARRAY_PULSE_TIMER    — Focus Array non-boss segment damage cadence countdown (`12` ticks).
 *
 * Per-shot marks: primary shots pack `(swivelOffsetAng << 1) | overdriveBit` into `orbitAngleAng` (a field
 * only ORBIT shots read) and stamp fire-time boss condition into `conditionBps`; `bossVolleyVariant` hands
 * `orbitAngleAng` to `bossVolleyExpectation` so boss calibration models the exact volley geometry and cadence.
 */
import { getWeaponTier, type WeaponLevel } from '@content/types';
import {
  BPS_ONE,
  MAX_WING_PODS,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  POD_TRAIL_SAMPLES,
  POD_TRAIL_STEP_FX,
} from '@sim/constants';
import {
  ANGLE_UP,
  clampInt,
  divTrunc,
  fxAtan2,
  fxCos,
  fxHypot,
  fxMul,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { SLOW_FIELD_KIND, enemyIntangible, nextLiveBullet, type EnemySlot } from '@sim/state/pools';
import type { PlayerState } from '@sim/state/world';
import { pushSlowField } from '../overhaulCore';
import {
  FAMILY_FLIGHT,
  FAMILY_FOCUS,
  FAMILY_ROLE,
  MAX_ORBITERS_PER_PILOT,
  SEGMENT_FLAG,
  SHOT_BEHAVIOR,
  cardBossFloorDeltaBps,
  cardBossPeakDeltaBps,
  cardParams,
  ownedRank,
  resetOverhaulVolley,
  resolveVolleyRanks,
  type V07PilotWeaponView,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
  type WeaponBehaviorHandler,
} from './behavior';
import {
  ORBIT_CENTER,
  ORBIT_HIT_DAMAGE_BPS,
  availablePilotSlowFields,
  countPilotOrbiters,
  laneCenterReachFx,
  laneHitsTarget,
  runwayLocked,
  spawnOrbiter,
  spawnShotAt,
  syncOrStepPilotOrbiters,
  tierTotalDmgSub,
} from './shared';

/** Per-pilot `overhaulRegs` indices for `wpn_seeker` (see file header). */
export const SEEKER_REG = {
  ARRAY_TICKS: 0,
  OVERDRIVE_TICKS: 1,
  BRAKE_ARMED: 2,
  LAST_REAL_X: 3,
  LAST_REAL_Y: 4,
  LAST_SYNC_TICK: 5,
  OVERDRIVE_ARC_TIMER: 6,
  ARRAY_PULSE_TIMER: 7,
} as const;

const ANGLE_MASK = 1023;
const POD_TRAIL_MASK = POD_TRAIL_SAMPLES - 1;
/** Trail sample lag stride per pod: pods 0..3 sample lags 3, 6, 9, 12 (12, 24, 36, 48 px). */
const POD_LAG_STEP = 3;
const POD_STATIONARY_STEP_FX = POD_LAG_STEP * POD_TRAIL_STEP_FX;
/** Base unfocused pod counter-swivel ceiling (±25° = ±72 Angle1024). */
const BASE_SWIVEL_MAX_ANG = 72;
/** Drawn / firing pod X clamp (`[4, 266] px`): pods never fire off-screen when a locked formation meets a wall. */
const POD_EDGE_MARGIN_FX = 1_024;
/** Hull twin cannon horizontal muzzle offset (±6 px). */
const HULL_TWIN_OFFSET_X_FX = 1_536;
/** Lv 5–6 twin pod bolt lateral offset perpendicular to aim (±3 px). */
const TWIN_POD_BOLT_OFFSET_FX = 768;
/** Default Focus convergence focal range (160 px). */
const DEFAULT_RETICLE_RANGE_FX = 40_960;

/** Focus Array non-boss segment pulse cadence and normalized damage shares. */
const ARRAY_PULSE_PERIOD_TICKS = 12;
const ARRAY_FORWARD_TOTAL_BPS = 2_500;
const ARRAY_TETHER_TOTAL_BPS = 1_500;

/** Brake Snap normalized total non-boss splash share split across active pods. */
const BRAKE_SNAP_SPLASH_BPS = 8_000;

/** Volt Overdrive non-boss arc chain tuning (0 boss hops). */
const OVERDRIVE_ARC_HOPS = 3;
const OVERDRIVE_ARC_RANGE_FX = 28_672;
const OVERDRIVE_ARC_HOP_BPS = 2_000;

/** Pod Cutters non-boss stage zap cadence and normalized total share across active pods. */
const POD_CUTTER_ZAP_PERIOD_TICKS = 15;
const POD_CUTTER_ZAP_TOTAL_BPS = 2_000;

/** Wingmate Link persistent orbiter lifetime and kind tag. */
const ESCORT_ORBITER_LIFETIME_TICKS = 36_000;
const ESCORT_ORBITER_KIND = 1;

const EMPTY_UIDS: readonly number[] = [];

/** Number of active Volt Wing-Pods for weapon level 1..6 (`1 / 2 / 3 / 4 / 4 / 4`). */
export function activeWaspPodCount(level: WeaponLevel): number {
  return minInt(level, MAX_WING_PODS);
}

function seekerParams(tables: V07WeaponTables, family: number, rank: number) {
  return cardParams(tables, 'wpn_seeker', family, rank);
}

function isPrimary(s: V07ShotSlotView): boolean {
  return s.genDepth === 0 && s.shotBehavior === SHOT_BEHAVIOR.STANDARD && !s.isShrapnel && !s.isInterceptor && !s.moduleShot;
}

/** Same-tick dedupe for Crossfire Lattice stage armor shred so simultaneous pod bolts shred once per target. */
const LATTICE_SHRED_KEYS_P0 = new Int32Array(32);
const LATTICE_SHRED_KEYS_P1 = new Int32Array(32);
const latticeShredWorld: [object | null, object | null] = [null, null];
const latticeShredTick: [number, number] = [-1, -1];
const latticeShredCount: [number, number] = [0, 0];

/** Unconditionally resets `pilot`'s shred dedupe before collisions (keeps in-place `restoreWorldState` replays deterministic). */
function resetLatticeShredForPilot(world: { readonly tick: number }, pilot: 0 | 1): void {
  latticeShredWorld[pilot] = world;
  latticeShredTick[pilot] = world.tick;
  latticeShredCount[pilot] = 0;
}

/** Releases both pilots' shred dedupe, so a finished run's world is not kept alive by this module. */
export function resetSeekerStepScratch(): void {
  latticeShredWorld[0] = null;
  latticeShredWorld[1] = null;
}

function claimLatticeShred(world: { readonly tick: number }, pilot: 0 | 1, enemyUid: number): boolean {
  if (world !== latticeShredWorld[pilot] || world.tick !== latticeShredTick[pilot]) {
    resetLatticeShredForPilot(world, pilot);
  }
  const keys = pilot === 0 ? LATTICE_SHRED_KEYS_P0 : LATTICE_SHRED_KEYS_P1;
  const count = latticeShredCount[pilot];
  for (let i = 0; i < count; i++) {
    if (keys[i] === enemyUid) return false;
  }
  if (count < keys.length) {
    keys[count] = enemyUid;
    latticeShredCount[pilot] = count + 1;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Pod trail ring buffer, swivel & Focus Lock                          */
/* ------------------------------------------------------------------ */

/** Seeds the 16-entry ring buffer in `(head - lag) & 15` order straight aft behind `(x, y)`. */
function seedPodTrailAt(p: V07PilotWeaponView, x: number, y: number): void {
  p.podTrailHead = 0;
  p.podTrailResidualFx = 0;
  for (let lag = 0; lag < POD_TRAIL_SAMPLES; lag++) {
    const idx = (0 - lag) & POD_TRAIL_MASK;
    p.podTrailX[idx] = x;
    p.podTrailY[idx] = y + lag * POD_TRAIL_STEP_FX;
  }
  for (let k = 0; k < MAX_WING_PODS; k++) {
    p.podPosX[k] = x;
    p.podPosY[k] = y + (k + 1) * POD_STATIONARY_STEP_FX;
    p.podAimAng[k] = ANGLE_UP;
  }
}

function clampPodX(x: number): number {
  return clampInt(x, POD_EDGE_MARGIN_FX, PLAYFIELD_W_FX - POD_EDGE_MARGIN_FX);
}

/** Samples every pod's drawn / firing position from its trail slot, clamped on-screen (the trail stays unclamped). */
function samplePodPositions(p: V07PilotWeaponView): void {
  for (let k = 0; k < MAX_WING_PODS; k++) {
    const sampleIdx = (p.podTrailHead - (k + 1) * POD_LAG_STEP) & POD_TRAIL_MASK;
    p.podPosX[k] = clampPodX(p.podTrailX[sampleIdx]!);
    p.podPosY[k] = p.podTrailY[sampleIdx]!;
  }
}

/**
 * Crossfire Lattice focused focal X offset (8 px = 2_048 Fx): inner pods aim dead center through
 * `(focusX, focusY)`, while outer pods cross symmetrically across the focal zone (`±8 px` at `160 px`)
 * so their crossing rays land on `r >= 9 px` boss parts at both 60 px and 140 px without calibration inflation.
 */
const LATTICE_CROSS_OFFSET_FX = 2_048;
/** Brake Snap vanguard snap offsets (Fx) relative to pilot center when pods snap forward. */
const BRAKE_SNAP_X_FX: readonly [number, number, number, number] = [-2_560, 2_560, -5_120, 5_120];
const BRAKE_SNAP_Y_FX: readonly [number, number, number, number] = [-2_560, -2_560, -1_024, -1_024];
const BRAKE_SNAP_CLAMP_MARGIN_FX = 2_048;

function focusedPodTargetX(focusX: number, podIdx: number, podCount: number, rankFocus: number, flankAng: number): number {
  if (rankFocus < 2 || flankAng === 0) return focusX;
  if (podCount >= 4) {
    if (podIdx === 2) return focusX - LATTICE_CROSS_OFFSET_FX;
    if (podIdx === 3) return focusX + LATTICE_CROSS_OFFSET_FX;
    return focusX;
  }
  if (podCount === 3) {
    if (podIdx === 1) return focusX - LATTICE_CROSS_OFFSET_FX;
    if (podIdx === 2) return focusX + LATTICE_CROSS_OFFSET_FX;
    return focusX;
  }
  if (podCount === 2) {
    const half = LATTICE_CROSS_OFFSET_FX >> 1;
    return podIdx === 0 ? focusX - half : podIdx === 1 ? focusX + half : focusX;
  }
  return focusX;
}

/**
 * Synchronizes the pilot's wing-pod trail ring buffer, pod coordinates, and pod aim angles once per tick.
 * Guarded by `LAST_SYNC_TICK` so calling it before `fire()` (Step 4) and again in `stepPilot()` (Step 5) never
 * double-steps movement or trail samples. Reads the real plane position, so `fireWeapon` calls it before it swaps
 * `p.x` / `p.y` to a Phantom Echo.
 */
export function syncPodState(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const plane = ctx.world.players[p.pilot];
  const regs = p.overhaulRegs;
  const syncStamp = ctx.world.tick + 1;
  if (regs[SEEKER_REG.LAST_SYNC_TICK] === syncStamp) return;

  const fights = plane.active && (plane.status === 'Alive' || plane.status === 'PendingDeathbomb');
  if (!fights) {
    regs[SEEKER_REG.LAST_SYNC_TICK] = 0;
    return;
  }
  if (plane.status !== 'Alive') return;

  const firstSync = regs[SEEKER_REG.LAST_SYNC_TICK] === 0;
  if (firstSync) {
    seedPodTrailAt(p, plane.prevX, plane.prevY);
  }

  const prevRealX = firstSync ? plane.prevX : regs[SEEKER_REG.LAST_REAL_X]!;
  const prevRealY = firstSync ? plane.prevY : regs[SEEKER_REG.LAST_REAL_Y]!;
  const dx = plane.x - prevRealX;
  const dy = plane.y - prevRealY;
  const rankFocus = ownedRank(p.upgradeMask, FAMILY_FOCUS);
  const rankFlight = ownedRank(p.upgradeMask, FAMILY_FLIGHT);

  if (!p.focused) {
    const dist = fxHypot(dx, dy);
    if (dist > 0) {
      const rem0 = p.podTrailResidualFx;
      const rem = rem0 + dist;
      if (rem >= POD_TRAIL_STEP_FX) {
        const totalSteps = divTrunc(rem, POD_TRAIL_STEP_FX);
        const steps = minInt(totalSteps, POD_TRAIL_SAMPLES);
        const startStep = totalSteps - steps + 1;
        let head = p.podTrailHead;
        for (let s = startStep; s <= totalSteps; s++) {
          const dStep = s * POD_TRAIL_STEP_FX - rem0;
          head = (head + 1) & POD_TRAIL_MASK;
          p.podTrailX[head] = prevRealX + divTrunc(dx * dStep, dist);
          p.podTrailY[head] = prevRealY + divTrunc(dy * dStep, dist);
        }
        p.podTrailHead = head;
        p.podTrailResidualFx = rem - totalSteps * POD_TRAIL_STEP_FX;
      } else {
        p.podTrailResidualFx = rem;
      }
    }
    const maxSwivelAng =
      rankFlight >= 1 ? (seekerParams(ctx.tables, FAMILY_FLIGHT, 1).steerMaxAng ?? BASE_SWIVEL_MAX_ANG) : BASE_SWIVEL_MAX_ANG;
    const swivelAng = (ANGLE_UP - divTrunc(p.steerBps * maxSwivelAng, BPS_ONE)) & ANGLE_MASK;
    samplePodPositions(p);
    for (let k = 0; k < MAX_WING_PODS; k++) p.podAimAng[k] = swivelAng;
  } else {
    // Option 1 Focus Lock (D-023): translate sculpted formation rigidly with the pilot without pushing new trail samples.
    if (dx !== 0 || dy !== 0) {
      for (let i = 0; i < POD_TRAIL_SAMPLES; i++) {
        p.podTrailX[i] = p.podTrailX[i]! + dx;
        p.podTrailY[i] = p.podTrailY[i]! + dy;
      }
      samplePodPositions(p);
    }
    // Base Wasp keeps podAimAng[k] frozen; VECTOR Rank I+ aims focused pods onto the focal zone.
    if (rankFocus >= 1) {
      const reticleRangeFx = seekerParams(ctx.tables, FAMILY_FOCUS, 1).reticleRangeFx ?? DEFAULT_RETICLE_RANGE_FX;
      const flankAng = rankFocus >= 2 ? (seekerParams(ctx.tables, FAMILY_FOCUS, 2).flankAng ?? 0) : 0;
      const focusX = plane.x;
      const focusY = plane.y - reticleRangeFx;
      const podCount = activeWaspPodCount(p.weaponLevel);
      for (let k = 0; k < MAX_WING_PODS; k++) {
        const tx = focusedPodTargetX(focusX, k, podCount, rankFocus, flankAng);
        p.podAimAng[k] = fxAtan2(focusY - p.podPosY[k]!, tx - p.podPosX[k]!) & ANGLE_MASK;
      }
    }
  }

  regs[SEEKER_REG.LAST_REAL_X] = plane.x;
  regs[SEEKER_REG.LAST_REAL_Y] = plane.y;
  regs[SEEKER_REG.LAST_SYNC_TICK] = syncStamp;
}

/* ------------------------------------------------------------------ */
/* Boss condition weighting                                            */
/* ------------------------------------------------------------------ */

function rankSwingBps(tables: V07WeaponTables, family: number, rank: number): number {
  return maxInt(0, cardBossPeakDeltaBps(tables, 'wpn_seeker', family, rank) - cardBossFloorDeltaBps(tables, 'wpn_seeker', family, rank));
}

/**
 * Computes the weighted D-076 boss condition (`0..10_000`) at fire time from VECTOR (focused + Focus Array)
 * and WHIP (Volt Overdrive active), weighted by each card's declared condition swing (`peak - floor`).
 */
function computeSeekerConditionBps(
  tables: V07WeaponTables,
  mask: number,
  focused: boolean,
  arrayActive: boolean,
  overdriveActive: boolean,
): number {
  const rank0 = ownedRank(mask, FAMILY_FOCUS);
  const rank1 = ownedRank(mask, FAMILY_FLIGHT);
  let totalSwing = 0;
  let metSwing = 0;
  if (rank0 >= 1) {
    const s1 = rankSwingBps(tables, FAMILY_FOCUS, 1);
    totalSwing += s1;
    if (focused) metSwing += s1;
  }
  if (rank0 >= 2) {
    const s2 = rankSwingBps(tables, FAMILY_FOCUS, 2);
    totalSwing += s2;
    if (focused) metSwing += s2;
  }
  if (rank0 >= 3) {
    const s3 = rankSwingBps(tables, FAMILY_FOCUS, 3);
    totalSwing += s3;
    if (arrayActive) metSwing += s3;
  }
  if (rank1 >= 3) {
    const sw = rankSwingBps(tables, FAMILY_FLIGHT, 3);
    totalSwing += sw;
    if (overdriveActive) metSwing += sw;
  }
  if (totalSwing <= 0) return BPS_ONE;
  return divTrunc(metSwing * BPS_ONE, totalSwing);
}

/* ------------------------------------------------------------------ */
/* Per-tick Overhaul helpers                                           */
/* ------------------------------------------------------------------ */

function clearPilotOrbiters(ctx: V07ShotEmitterContext, pilot: 0 | 1): void {
  for (const s of ctx.world.pools.playerShots) {
    const o = s as V07ShotSlotView;
    if (o.active && o.pilot === pilot && o.shotBehavior === SHOT_BEHAVIOR.ORBIT) o.active = false;
  }
}

function stepFocusArray(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, alive: boolean, volleySub: number): void {
  const regs = p.overhaulRegs;
  const prm = seekerParams(ctx.tables, FAMILY_FOCUS, 3);
  const holdTicks = prm.focusHoldTicks ?? 45;
  const durationTicks = prm.durationTicks ?? 180;
  const reticleRangeFx = prm.reticleRangeFx ?? DEFAULT_RETICLE_RANGE_FX;
  const linkWidthFx = prm.linkWidthFx ?? 1_536;
  const plane = ctx.world.players[p.pilot];

  if (alive && p.focused && p.focusHeldTicks >= holdTicks) {
    if (regs[SEEKER_REG.ARRAY_TICKS]! <= 0) {
      regs[SEEKER_REG.ARRAY_PULSE_TIMER] = 1;
      ctx.emitProc(p, 'focus_array', plane.x, plane.y);
    }
    regs[SEEKER_REG.ARRAY_TICKS] = durationTicks;
  }

  if (regs[SEEKER_REG.ARRAY_TICKS]! <= 0) return;
  regs[SEEKER_REG.ARRAY_TICKS] = regs[SEEKER_REG.ARRAY_TICKS]! - 1;
  regs[SEEKER_REG.ARRAY_PULSE_TIMER] = regs[SEEKER_REG.ARRAY_PULSE_TIMER]! - 1;
  let doDamage = false;
  if (regs[SEEKER_REG.ARRAY_PULSE_TIMER]! <= 0) {
    regs[SEEKER_REG.ARRAY_PULSE_TIMER] = ARRAY_PULSE_PERIOD_TICKS;
    doDamage = !runwayLocked(ctx.world, ctx.tables) && !ctx.world.timeline.sectorClearInvuln;
  }

  const podCount = activeWaspPodCount(p.weaponLevel);
  const focusX = plane.x;
  const focusY = plane.y - reticleRangeFx;
  const fwdDmg = doDamage ? maxInt(1, divTrunc(scaleBps(volleySub, ARRAY_FORWARD_TOTAL_BPS), podCount)) : 0;
  const tetherDmg = doDamage ? maxInt(1, divTrunc(scaleBps(volleySub, ARRAY_TETHER_TOTAL_BPS), podCount)) : 0;
  const flags = doDamage ? SEGMENT_FLAG.AIR | SEGMENT_FLAG.GROUND | SEGMENT_FLAG.ORDNANCE : SEGMENT_FLAG.ORDNANCE;

  for (let k = 0; k < podCount; k++) {
    const px = p.podPosX[k]!;
    const py = p.podPosY[k]!;
    const prevX = k === 0 ? plane.x : p.podPosX[k - 1]!;
    const prevY = k === 0 ? plane.y : p.podPosY[k - 1]!;
    ctx.damageSegment(p, prevX, prevY, px, py, linkWidthFx, tetherDmg, flags);
    ctx.damageSegment(p, px, py, focusX, focusY, linkWidthFx, fwdDmg, flags);
  }
}

/** Brake Snap vanguard position of pod `k` around the plane, clamped inside the playfield. */
function brakeSnapX(plane: Readonly<PlayerState>, k: number, podCount: number): number {
  const offX = podCount === 1 ? 0 : BRAKE_SNAP_X_FX[k]!;
  return clampInt(plane.x + offX, BRAKE_SNAP_CLAMP_MARGIN_FX, PLAYFIELD_W_FX - BRAKE_SNAP_CLAMP_MARGIN_FX);
}

function brakeSnapY(plane: Readonly<PlayerState>, k: number, podCount: number): number {
  const offY = podCount === 1 ? -3_072 : BRAKE_SNAP_Y_FX[k]!;
  return clampInt(plane.y + offY, BRAKE_SNAP_CLAMP_MARGIN_FX, PLAYFIELD_H_FX - BRAKE_SNAP_CLAMP_MARGIN_FX);
}

/**
 * Rebuilds all 16 trail slots as one continuous path: the plane (lag 0) through every snapped pod at its own lag
 * (3 / 6 / 9 / 12), holding the last pod's position beyond it. Pods then glide along it when the pilot flies again.
 */
function rebuildSnappedTrail(p: V07PilotWeaponView, plane: Readonly<PlayerState>, podCount: number): void {
  const head = p.podTrailHead;
  for (let lag = 0; lag < POD_TRAIL_SAMPLES; lag++) {
    const seg = minInt(divTrunc(lag, POD_LAG_STEP), podCount);
    const next = minInt(seg + 1, podCount);
    const t = lag - seg * POD_LAG_STEP;
    const x0 = seg === 0 ? plane.x : brakeSnapX(plane, seg - 1, podCount);
    const y0 = seg === 0 ? plane.y : brakeSnapY(plane, seg - 1, podCount);
    const x1 = brakeSnapX(plane, next - 1, podCount);
    const y1 = brakeSnapY(plane, next - 1, podCount);
    const idx = (head - lag) & POD_TRAIL_MASK;
    p.podTrailX[idx] = x0 + divTrunc((x1 - x0) * t, POD_LAG_STEP);
    p.podTrailY[idx] = y0 + divTrunc((y1 - y0) * t, POD_LAG_STEP);
  }
  p.podTrailResidualFx = 0;
}

function stepBrakeSnap(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, alive: boolean, volleySub: number): void {
  const regs = p.overhaulRegs;
  // Runway rollout and the victory lock disarm the snap, so it needs a real move and stop once combat is open.
  if (!alive || runwayLocked(ctx.world, ctx.tables) || ctx.world.timeline.sectorClearInvuln) {
    regs[SEEKER_REG.BRAKE_ARMED] = 0;
    return;
  }
  const prm = seekerParams(ctx.tables, FAMILY_FLIGHT, 2);
  const stillHoldTicks = prm.stillHoldTicks ?? 8;
  if (p.stillTicks === 0) {
    regs[SEEKER_REG.BRAKE_ARMED] = 1;
    return;
  }
  if (regs[SEEKER_REG.BRAKE_ARMED] !== 1 || p.stillTicks < stillHoldTicks) return;

  regs[SEEKER_REG.BRAKE_ARMED] = 0;
  const plane = ctx.world.players[p.pilot];
  ctx.emitProc(p, 'brake_snap', plane.x, plane.y);

  const splashRadiusFx = prm.splashRadiusFx ?? 12_288;
  const jamTicks = prm.jamTicks ?? 60;
  const jamScaleBps = prm.jamScaleBps ?? 0;
  const podCount = activeWaspPodCount(p.weaponLevel);
  const perPodDmg = maxInt(1, divTrunc(scaleBps(volleySub, BRAKE_SNAP_SPLASH_BPS), podCount));

  // Physically snap trailing pods forward into a vanguard arc ahead of the pilot and rebuild the trail through them
  // so they hold the snapped-forward formation cleanly until the pilot flies again.
  rebuildSnappedTrail(p, plane, podCount);
  samplePodPositions(p);
  for (let k = 0; k < podCount; k++) {
    const snapX = p.podPosX[k]!;
    const snapY = p.podPosY[k]!;
    p.podAimAng[k] = ANGLE_UP;

    ctx.nonBossSplash(p, snapX, snapY, splashRadiusFx, perPodDmg, 'splash', undefined, 'volt_blast');
    for (const e of ctx.world.pools.enemies) {
      if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || !e.shutterOpen || enemyIntangible(e)) continue;
      if (!fxWithinRadius(snapX, snapY, e.x, e.y, splashRadiusFx + e.radiusFx)) continue;
      ctx.jamEnemy(p, e, jamTicks, jamScaleBps);
    }
  }
}

function stepVoltOverdrive(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, volleySub: number): void {
  const regs = p.overhaulRegs;
  if (regs[SEEKER_REG.OVERDRIVE_TICKS]! <= 0) return;
  regs[SEEKER_REG.OVERDRIVE_TICKS] = regs[SEEKER_REG.OVERDRIVE_TICKS]! - 1;
  regs[SEEKER_REG.OVERDRIVE_ARC_TIMER] = regs[SEEKER_REG.OVERDRIVE_ARC_TIMER]! - 1;
  if (regs[SEEKER_REG.OVERDRIVE_ARC_TIMER]! > 0) return;

  const prm = seekerParams(ctx.tables, FAMILY_FLIGHT, 3);
  regs[SEEKER_REG.OVERDRIVE_ARC_TIMER] = prm.periodTicks ?? 12;
  if (runwayLocked(ctx.world, ctx.tables) || ctx.world.timeline.sectorClearInvuln) return;

  const podCount = activeWaspPodCount(p.weaponLevel);
  const startPod = p.seekerRrIndex % podCount;
  p.seekerRrIndex = (p.seekerRrIndex + 1) & 1023;
  for (let i = 0; i < podCount; i++) {
    const k = (startPod + i) % podCount;
    const bolts = ctx.arcChain(
      p,
      p.podPosX[k]!,
      p.podPosY[k]!,
      EMPTY_UIDS,
      volleySub,
      OVERDRIVE_ARC_HOPS,
      OVERDRIVE_ARC_RANGE_FX,
      OVERDRIVE_ARC_HOP_BPS,
      0,
      0,
    );
    if (bolts > 0) break;
  }
}

function stepPodCutters(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, volleySub: number): void {
  const prm = seekerParams(ctx.tables, FAMILY_ROLE, 1);
  const rangeFx = prm.interceptRangeFx ?? 14_336;
  const podCount = activeWaspPodCount(p.weaponLevel);
  const doZap =
    ctx.world.tick % POD_CUTTER_ZAP_PERIOD_TICKS === 0 &&
    !runwayLocked(ctx.world, ctx.tables) &&
    !ctx.world.timeline.sectorClearInvuln;
  const zapDmg = doZap ? maxInt(1, divTrunc(scaleBps(volleySub, POD_CUTTER_ZAP_TOTAL_BPS), podCount)) : 0;

  for (let k = 0; k < podCount; k++) {
    const px = p.podPosX[k]!;
    const py = p.podPosY[k]!;
    if (prm.cutsOrdnance === true) {
      const liveBullets = ctx.world.pools.enemyBullets;
      for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
        const b = liveBullets[bi]!;
        if (!b.active || b.ordnanceKind === 'none') continue;
        if (fxWithinRadius(px, py, b.x, b.y, rangeFx + b.radiusFx)) ctx.cutOrdnance(p, b);
      }
    }
    if (doZap) {
      const target = ctx.findNonBossEnemy(px, py, rangeFx);
      if (target !== null && ctx.damageEnemy(p, target, zapDmg, 'arc') > 0) {
        ctx.emitProc(p, 'pod_cutter', target.x, target.y);
      }
    }
  }
}

function stepStaticScreen(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, slowSlotsLeft: number): number {
  const prm = seekerParams(ctx.tables, FAMILY_ROLE, 2);
  const halfW = prm.linkWidthFx ?? 2_560;
  const slowScale = prm.slowScaleBps ?? 5_500;
  const podCount = activeWaspPodCount(p.weaponLevel);
  const plane = ctx.world.players[p.pilot];
  let slots = slowSlotsLeft;

  for (let k = 0; k < podCount; k++) {
    const x0 = k === 0 ? plane.x : p.podPosX[k - 1]!;
    const y0 = k === 0 ? plane.y : p.podPosY[k - 1]!;
    const x1 = p.podPosX[k]!;
    const y1 = p.podPosY[k]!;
    if (prm.cutsOrdnance === true) {
      ctx.damageSegment(p, x0, y0, x1, y1, halfW, 0, SEGMENT_FLAG.ORDNANCE);
    }
    if (slots > 0 && pushSlowField(ctx.world, SLOW_FIELD_KIND.SEGMENT, x0, y0, x1, y1, halfW, slowScale, p.pilot)) {
      slots -= 1;
    }
  }
  return slots;
}

function stepWingmateLink(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  alive: boolean,
  volleySub: number,
  slowSlotsLeft: number,
): number {
  const prm = seekerParams(ctx.tables, FAMILY_ROLE, 3);
  const plane = ctx.world.players[p.pilot];
  const partner = ctx.world.players[p.pilot === 0 ? 1 : 0];
  const orbitCap = clampInt(prm.orbitCap ?? 4, 1, MAX_ORBITERS_PER_PILOT);
  const orbitRadiusFx = prm.orbitRadiusFx ?? 10_240;
  const orbitAngVelAng = prm.orbitAngVelAng ?? 12;
  const partnerRangeFx = prm.partnerRangeFx ?? 28_672;
  const partnerOrbitCount = clampInt(prm.partnerOrbitCount ?? 2, 0, orbitCap);
  const slowScaleBps = prm.slowScaleBps ?? 4_500;
  const orbiterDmgSub = maxInt(1, scaleBps(volleySub, ORBIT_HIT_DAMAGE_BPS));

  const partnerLinked =
    alive &&
    partner.active &&
    partner.status === 'Alive' &&
    fxWithinRadius(plane.x, plane.y, partner.x, partner.y, partnerRangeFx);

  let slots = slowSlotsLeft;
  if (!partnerLinked && slots > 0) {
    if (pushSlowField(ctx.world, SLOW_FIELD_KIND.CIRCLE, plane.x, plane.y, plane.x, plane.y, orbitRadiusFx, slowScaleBps, p.pilot)) {
      slots -= 1;
    }
  }

  if (alive) {
    for (let n = countPilotOrbiters(ctx, p.pilot); n < orbitCap; n++) {
      const orbiter = spawnOrbiter(
        ctx,
        p,
        orbitRadiusFx,
        orbitAngVelAng,
        orbiterDmgSub,
        ESCORT_ORBITER_LIFETIME_TICKS,
        prm.cutsOrdnance === true,
        ESCORT_ORBITER_KIND,
        prm,
      );
      if (orbiter === null) break;
      const ang = divTrunc(1024 * n, orbitCap) & ANGLE_MASK;
      orbiter.orbitAngleAng = ang;
      orbiter.x = plane.x + fxMul(fxCos(ang), orbitRadiusFx);
      orbiter.y = plane.y + fxMul(fxSin(ang), orbitRadiusFx);
      orbiter.prevX = orbiter.x;
      orbiter.prevY = orbiter.y;
    }
  }

  // Assign even-indexed orbiters to the linked partner (180° opposite) and the remainder to self.
  let idx = 0;
  let partnerAssigned = 0;
  for (const s of ctx.world.pools.playerShots) {
    const o = s as V07ShotSlotView;
    if (!o.active || o.pilot !== p.pilot || o.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
    o.maxAgeTicks = o.ageTicks + ESCORT_ORBITER_LIFETIME_TICKS;
    o.damageSub = orbiterDmgSub;
    const assignPartner = partnerLinked && (idx & 1) === 0 && partnerAssigned < partnerOrbitCount;
    if (assignPartner) {
      o.orbitCenterPilot = partner.pilot;
      partnerAssigned += 1;
    } else {
      o.orbitCenterPilot = ORBIT_CENTER.OWNER;
    }
    idx += 1;
  }

  return slots;
}

function onEscortOrbiterHit(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, _shot: V07ShotSlotView, e: EnemySlot): void {
  const prm = seekerParams(ctx.tables, FAMILY_ROLE, 3);
  ctx.jamEnemy(p, e, prm.jamTicks ?? 40, prm.jamScaleBps ?? 0);
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export const SEEKER_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    resolveVolleyRanks(volley, p.upgradeMask);
    if (volley.rank1 >= 1) {
      volley.speedBps = seekerParams(tables, FAMILY_FLIGHT, 1).speedBps ?? BPS_ONE;
    }
    if (volley.rank1 >= 3 && p.overhaulRegs[SEEKER_REG.OVERDRIVE_TICKS]! > 0) {
      volley.cadenceBonusBps += seekerParams(tables, FAMILY_FLIGHT, 3).cadenceBonusBps ?? 1_500;
    }
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    SEEKER_BEHAVIOR.planVolley(ctx.tables, p, tierDef, volley);

    const fromEcho = p.echoTicks > 0;
    if (!fromEcho) syncPodState(ctx, p);

    const regs = p.overhaulRegs;
    const plane = ctx.world.players[p.pilot];
    const hasReal = regs[SEEKER_REG.LAST_SYNC_TICK]! > 0;
    const realX = hasReal ? regs[SEEKER_REG.LAST_REAL_X]! : plane.prevX;
    const realY = hasReal ? regs[SEEKER_REG.LAST_REAL_Y]! : plane.prevY;
    const echoDx = fromEcho ? p.x - realX : 0;
    const echoDy = fromEcho ? p.y - realY : 0;

    const overdriveActive = volley.rank1 >= 3 && regs[SEEKER_REG.OVERDRIVE_TICKS]! > 0;
    const arrayActive = volley.rank0 >= 3 && regs[SEEKER_REG.ARRAY_TICKS]! > 0;
    const condBps = computeSeekerConditionBps(ctx.tables, p.upgradeMask, p.focused, arrayActive, overdriveActive);
    // Variant tracks only Volt Overdrive cadence (never unfocused swivel, so dynamic pod positions cannot inflate E(0)/E(mask)).
    const volleyVariant = overdriveActive ? 1 : 0;

    const podFocusPierce = p.focused && volley.rank0 >= 1 ? (seekerParams(ctx.tables, FAMILY_FOCUS, 1).pierceBonus ?? 1) : 0;
    const podFocusArmorPen = p.focused && volley.rank0 >= 2 ? (seekerParams(ctx.tables, FAMILY_FOCUS, 2).armorPenBps ?? 4_000) : 0;
    const ordnanceBreaker = params.ordnanceBreaker || volley.ordnanceBreaker;
    const basePierceBonus = params.extraPierce + volley.extraPierce;
    const podCount = activeWaspPodCount(p.weaponLevel);

    for (const emitter of tierDef.emitters) {
      const speedFx = scaleBps(emitter.speedFx, volley.speedBps);
      const damageSub = scaleBps(emitter.damageSub, params.dmgBps);
      const rangeFx = emitter.rangeFx;
      const maxAgeTicks = maxInt(1, divTrunc(rangeFx, maxInt(1, speedFx)));
      const radiusFx = emitter.hitboxRadiusFx;
      const shotClass = emitter.shotClass ?? 0;
      const tendrilIdx = emitter.tendrilIdx ?? -1;

      if (shotClass === 1) {
        const halfCount = emitter.count >> 1;
        const pierce = emitter.pierce + basePierceBonus;
        for (let i = 0; i < emitter.count; i++) {
          const launchX =
            emitter.count === 2
              ? p.x + (i < halfCount ? -HULL_TWIN_OFFSET_X_FX : HULL_TWIN_OFFSET_X_FX)
              : p.x + (emitter.offsetXFx ?? 0);
          const launchY = p.y - emitter.muzzleOffsetFx;
          const shot = spawnShotAt(ctx, p, launchX, launchY, ANGLE_UP, speedFx, radiusFx, damageSub, pierce, maxAgeTicks, rangeFx);
          if (shot === null) continue;
          shot.hardRangeCapFx = params.hardRangeCapFx;
          shot.ordnanceBreaker = ordnanceBreaker;
          shot.armorPenBps = volley.armorPenBps;
          shot.ricochetRemaining = volley.wallBounces;
          shot.turnRateAng = 0;
          shot.shotClass = shotClass;
          shot.tendrilIdx = tendrilIdx;
          shot.conditionBps = condBps;
          shot.orbitAngleAng = volleyVariant;
        }
      } else {
        const podIdx = tendrilIdx >= 0 ? tendrilIdx : 0;
        if (podIdx >= podCount) continue;
        const podX = clampPodX(p.podPosX[podIdx]! + echoDx);
        const podY = p.podPosY[podIdx]! + echoDy;
        const aimAng = p.podAimAng[podIdx]! & ANGLE_MASK;
        const pierce = emitter.pierce + basePierceBonus + podFocusPierce;
        const armorPen = maxInt(volley.armorPenBps, podFocusArmorPen);
        for (let i = 0; i < emitter.count; i++) {
          let launchX = podX;
          let launchY = podY;
          if (emitter.count === 2) {
            const sign = i === 0 ? -1 : 1;
            launchX += fxMul(-fxSin(aimAng), sign * TWIN_POD_BOLT_OFFSET_FX);
            launchY += fxMul(fxCos(aimAng), sign * TWIN_POD_BOLT_OFFSET_FX);
          }
          const shot = spawnShotAt(ctx, p, launchX, launchY, aimAng, speedFx, radiusFx, damageSub, pierce, maxAgeTicks, rangeFx);
          if (shot === null) continue;
          shot.hardRangeCapFx = params.hardRangeCapFx;
          shot.ordnanceBreaker = ordnanceBreaker;
          shot.armorPenBps = armorPen;
          shot.ricochetRemaining = volley.wallBounces;
          shot.turnRateAng = 0;
          shot.shotClass = shotClass;
          shot.tendrilIdx = podIdx;
          shot.conditionBps = condBps;
          shot.orbitAngleAng = volleyVariant;
        }
      }
    }
  },

  onShotHit(ctx, p, shot, enemy) {
    if (!shot.firedFocused || !isPrimary(shot) || shot.shotClass !== 2) return;
    if (enemy.bossPartId !== null) return;
    if (ownedRank(shot.upgradeMask, FAMILY_FOCUS) < 2) return;
    if (!claimLatticeShred(ctx.world, p.pilot, enemy.uid)) return;
    ctx.shredArmor(enemy, seekerParams(ctx.tables, FAMILY_FOCUS, 2).armorPenBps ?? 4_000);
  },

  onShotKill() {
    // No Wasp card keys off kills.
  },

  onFuseTrigger() {
    return true;
  },

  onAnchorPulse() {
    // No Wasp card plants N2 anchors.
  },

  stepOrbiters(ctx, p) {
    if (ownedRank(p.upgradeMask, FAMILY_ROLE) < 3) {
      syncOrStepPilotOrbiters(ctx, p, null);
      return;
    }
    const prm = seekerParams(ctx.tables, FAMILY_ROLE, 3);
    const volleySub = tierTotalDmgSub(getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel));
    const dmgSub = maxInt(1, scaleBps(volleySub, ORBIT_HIT_DAMAGE_BPS));
    syncOrStepPilotOrbiters(ctx, p, onEscortOrbiterHit, 0, prm, 0, 0, dmgSub);
  },

  stepPilot(ctx, p) {
    resetLatticeShredForPilot(ctx.world, p.pilot);
    syncPodState(ctx, p);
    const mask = p.upgradeMask;
    if (mask === 0) return;

    const plane = ctx.world.players[p.pilot];
    const alive = plane.active && plane.status === 'Alive';
    const fights = plane.active && (plane.status === 'Alive' || plane.status === 'PendingDeathbomb');
    const regs = p.overhaulRegs;

    if (!fights) {
      regs[SEEKER_REG.ARRAY_TICKS] = 0;
      regs[SEEKER_REG.OVERDRIVE_TICKS] = 0;
      regs[SEEKER_REG.BRAKE_ARMED] = 0;
      regs[SEEKER_REG.OVERDRIVE_ARC_TIMER] = 0;
      regs[SEEKER_REG.ARRAY_PULSE_TIMER] = 0;
      clearPilotOrbiters(ctx, p.pilot);
      return;
    }

    const rankFocus = ownedRank(mask, FAMILY_FOCUS);
    const rankFlight = ownedRank(mask, FAMILY_FLIGHT);
    const rankRole = ownedRank(mask, FAMILY_ROLE);
    const volleySub = tierTotalDmgSub(getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel));

    if (rankFocus >= 3) stepFocusArray(ctx, p, alive, volleySub);
    if (rankFlight >= 2) stepBrakeSnap(ctx, p, alive, volleySub);
    if (rankFlight >= 3) stepVoltOverdrive(ctx, p, volleySub);

    if (rankRole === 0) return;
    let slowSlots = ctx.world.players[1].active
      ? availablePilotSlowFields(ctx.world, p.pilot)
      : ctx.world.slowFields.length;
    // Wingmate Link claims its stronger 45% solo cage slow field before Static Screen's 55% tether segments.
    if (rankRole >= 3) slowSlots = stepWingmateLink(ctx, p, alive, volleySub, slowSlots);
    stepPodCutters(ctx, p, volleySub);
    if (rankRole >= 2) stepStaticScreen(ctx, p, slowSlots);
  },

  onGraze(ctx, p) {
    if (ownedRank(p.upgradeMask, FAMILY_FLIGHT) < 3) return;
    const plane = ctx.world.players[p.pilot];
    if (!plane.active || plane.status !== 'Alive') return;
    const prm = seekerParams(ctx.tables, FAMILY_FLIGHT, 3);
    const regs = p.overhaulRegs;
    const wasOff = regs[SEEKER_REG.OVERDRIVE_TICKS]! <= 0;
    regs[SEEKER_REG.OVERDRIVE_TICKS] = prm.durationTicks ?? 120;
    if (wasOff) {
      regs[SEEKER_REG.OVERDRIVE_ARC_TIMER] = 1;
      ctx.emitProc(p, 'volt_overdrive', plane.x, plane.y);
    }
  },

  onBomb() {
    // VX-5 Volt Wasp carries no bomb bay (no_bomb_bay).
  },

  hitDamageSub(_ctx, _p, _shot, _e, dmgSub) {
    return dmgSub;
  },

  bossConditionBps(_ctx, _p, shot) {
    return isPrimary(shot) ? shot.conditionBps : BPS_ONE;
  },

  bossVolleyVariant(shot) {
    return shot.shotBehavior === SHOT_BEHAVIOR.ORBIT ? 0 : shot.orbitAngleAng;
  },

  bossVolleyExpectation(tables, tierDef, level, mask, geo, focused, _shotClass, variant) {
    const podCount = activeWaspPodCount(level);
    const rankFocus = mask === 0 ? 0 : ownedRank(mask, FAMILY_FOCUS);
    const rankFlight = mask === 0 ? 0 : ownedRank(mask, FAMILY_FLIGHT);
    const speedBps =
      rankFlight >= 1 ? (seekerParams(tables, FAMILY_FLIGHT, 1).speedBps ?? BPS_ONE) : BPS_ONE;
    const overdriveActive = mask !== 0 && rankFlight >= 3 && variant !== undefined && (variant & 1) !== 0;
    const reticleRangeFx =
      focused && rankFocus >= 1
        ? (seekerParams(tables, FAMILY_FOCUS, 1).reticleRangeFx ?? DEFAULT_RETICLE_RANGE_FX)
        : 0;
    const flankAng = focused && rankFocus >= 2 ? (seekerParams(tables, FAMILY_FOCUS, 2).flankAng ?? 0) : 0;
    const focusX = geo.cx;
    const focusY = geo.cy - reticleRangeFx;

    let e = 0;
    for (const em of tierDef.emitters) {
      const speedFx = scaleBps(em.speedFx, speedBps);
      const reach = laneCenterReachFx(em.rangeFx, speedFx, 0, em.hitboxRadiusFx);
      const shotClass = em.shotClass ?? 0;
      if (shotClass === 1) {
        const halfCount = em.count >> 1;
        for (let i = 0; i < em.count; i++) {
          const x0 =
            em.count === 2
              ? geo.cx + (i < halfCount ? -HULL_TWIN_OFFSET_X_FX : HULL_TWIN_OFFSET_X_FX)
              : geo.cx + (em.offsetXFx ?? 0);
          const y0 = geo.cy - em.muzzleOffsetFx;
          if (laneHitsTarget(x0, y0, ANGLE_UP, em.hitboxRadiusFx, reach, geo)) {
            e += em.damageSub * BPS_ONE;
          }
        }
      } else {
        const podIdx = em.tendrilIdx ?? 0;
        if (podIdx < 0 || podIdx >= podCount) continue;
        const podX = geo.cx;
        const podY = geo.cy + (podIdx + 1) * POD_STATIONARY_STEP_FX;
        let aimAng: number;
        if (focused && rankFocus >= 1) {
          const tx = focusedPodTargetX(focusX, podIdx, podCount, rankFocus, flankAng);
          aimAng = fxAtan2(focusY - podY, tx - podX) & ANGLE_MASK;
        } else {
          aimAng = ANGLE_UP;
        }
        for (let i = 0; i < em.count; i++) {
          let x0 = podX;
          let y0 = podY;
          if (em.count === 2) {
            const sign = i === 0 ? -1 : 1;
            x0 += fxMul(-fxSin(aimAng), sign * TWIN_POD_BOLT_OFFSET_FX);
            y0 += fxMul(fxCos(aimAng), sign * TWIN_POD_BOLT_OFFSET_FX);
          }
          if (laneHitsTarget(x0, y0, aimAng, em.hitboxRadiusFx, reach, geo)) {
            e += em.damageSub * BPS_ONE;
          }
        }
      }
    }

    if (overdriveActive) {
      const cadenceBonusBps = seekerParams(tables, FAMILY_FLIGHT, 3).cadenceBonusBps ?? 1_500;
      e = divTrunc(e * (BPS_ONE + cadenceBonusBps), BPS_ONE);
    }
    return e;
  },
};
