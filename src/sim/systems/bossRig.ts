/**
 * Boss Rig v2 kinematics: part pose solving, detached bodies, rail tracks, the head trail ring, presence cycles and
 * the read-only part / core queries built on them.
 */
import type {
  BossDef,
  BossMotionDef,
  BossPartDef,
  BossPartId,
  BossPhaseDef,
  BossPoseDef,
  BossPresenceCycleDef,
  BossTrackPointDef,
  ContentRegistry,
} from '@content/types';
import {
  BOSS_MAX_BODIES,
  BOSS_PATH_MAX_STEP_FX,
  BOSS_RESERVED_SLOTS,
  BOSS_TRAIL_SAMPLES,
  BOSS_TRAIL_SAMPLE_FX,
  FX_SCALE,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
} from '@sim/constants';
import {
  absInt,
  clampInt,
  divTrunc,
  fxAimVelocityInto,
  fxAtan2,
  fxCos,
  fxHypot,
  fxMul,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  type FxVec2,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { freeSlot, type EnemySlot } from '@sim/state/pools';
import type { BossRuntimeState, WorldState } from '@sim/state/world';
import { cancelBeamsForSource } from './enemies';
import { nearestAlivePilot } from './simQueries';

export const ANGLE_PERIOD = 1024;
export const ANGLE_DOWN = 256;
/** Continuous velocity-bounded phase-motion slew cap (1.5 px/t = 384 fx/t; zero snap-teleports). */
export const MAX_BOSS_SLEW_FX = 384;
/** Core V2 `track_path`: runaway rail cars outspeed their coupled cruise by this multiple once uncoupled. */
const TRACK_RUNAWAY_SPEED_MULT = 2;
/** Floor for an independent body's travel toward its target (2 px/t), so a slow `speedFx` never crawls off its dock. */
const MIN_DETACHED_BODY_STEP_FX = 512;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

/** True iff `uid` belongs to one of the active boss's `role: 'core'` parts. */
export function isBossCoreUid(boss: BossRuntimeState, uid: number): boolean {
  if (uid < 0) return false;
  if (boss.coreUids.length > 0) return boss.coreUids.includes(uid);
  return uid === boss.coreUid;
}
const PART_FORM_CACHE = new WeakMap<BossDef, ReadonlyMap<BossPartId, number>>();

/** Form a part belongs to (0 for a form-less boss; -1 when no form lists it, so it never spawns). */
export function partForm(bossDef: BossDef, part: BossPartDef): number {
  let forms = PART_FORM_CACHE.get(bossDef);
  if (forms === undefined) {
    const map = new Map<BossPartId, number>();
    const listed = bossDef.forms;
    if (listed !== undefined && listed.length > 0) {
      for (let f = 0; f < listed.length; f++) {
        for (const id of (at(listed, f) as { readonly partIds: readonly BossPartId[] }).partIds) map.set(id, f);
      }
    } else {
      for (const part of bossDef.parts) map.set(part.id, 0);
    }
    forms = map;
    PART_FORM_CACHE.set(bossDef, forms);
  }
  return forms.get(part.id) ?? -1;
}

export function activeBossPhase(boss: BossRuntimeState, bossDef: BossDef): BossPhaseDef {
  if (boss.enrageVariant > 0 && bossDef.enragePhases !== undefined) {
    for (const ep of bossDef.enragePhases) {
      if (ep.variantIndex === boss.enrageVariant) return ep;
    }
  }
  return at(bossDef.phases, clampInt(boss.phaseIndex, 0, maxInt(0, bossDef.phases.length - 1)));
}

export function activeBossMotion(boss: BossRuntimeState, bossDef: BossDef): BossMotionDef {
  return activeBossPhase(boss, bossDef).motion ?? bossDef.motion;
}

const PART_POS = { x: 0, y: 0 };
export const BOSS_AIM_SCRATCH: FxVec2 = { vx: 0, vy: 0 };
const PRESENCE_LIVE = { presence: 0, submerged: 0, surfacing: false } as const;
const PRESENCE_DIVE = { presence: 2, submerged: 2, surfacing: false } as const;
const PRESENCE_SUBMERGED = { presence: 3, submerged: 1, surfacing: false } as const;
const PRESENCE_SURFACING = { presence: 2, submerged: 2, surfacing: true } as const;

/** Writes the solved legacy part offset into `PART_POS` (module-private scratch; callers read `.x`/`.y` immediately). */
export function partPosition(boss: BossRuntimeState, bossDef: BossDef, part: BossPartDef): { x: number; y: number } {
  // (S2) A turned root body carries its plain offsets with it (bow-on <-> broadside rotates the whole mount).
  const rootAng = boss.bodyAng1024.length > 0 ? at(boss.bodyAng1024, 0) : 0;
  let x = boss.x + part.offsetXFx;
  let y = boss.y + part.offsetYFx;
  if (rootAng !== 0) {
    const r = rotateFx(part.offsetXFx, part.offsetYFx, rootAng);
    x = boss.x + r.x;
    y = boss.y + r.y;
  }
  if (
    part.slidePeriodTicks !== undefined &&
    part.slidePeriodTicks > 0 &&
    ((part.slideOffsetXFx !== undefined && part.slideOffsetXFx !== 0) ||
      (part.slideOffsetYFx !== undefined && part.slideOffsetYFx !== 0))
  ) {
    // Raised-cosine oscillation: 0 at phase 0, full slideOffset*Fx at half-period, 0 at full period.
    const rawPhase = (boss.elapsedTicks + (part.slidePhaseOffsetTicks ?? 0)) % part.slidePeriodTicks;
    const phaseTick = rawPhase < 0 ? rawPhase + part.slidePeriodTicks : rawPhase;
    const angle = divTrunc(phaseTick * ANGLE_PERIOD, part.slidePeriodTicks) & (ANGLE_PERIOD - 1);
    const factorFx = divTrunc(FX_SCALE - fxCos(angle), 2);
    if (part.slideOffsetXFx !== undefined && part.slideOffsetXFx !== 0) {
      x = clampInt(x + fxMul(part.slideOffsetXFx, factorFx), 0, PLAYFIELD_W_FX);
    }
    if (part.slideOffsetYFx !== undefined && part.slideOffsetYFx !== 0) {
      y += fxMul(part.slideOffsetYFx, factorFx);
    }
  }
  const motion = activeBossMotion(boss, bossDef);
  if (motion.kind === 'twin_orbit' && motion.separationFx > 0) {
    const period = maxInt(1, motion.periodTicks);
    const angle = divTrunc(boss.motionState.phaseAng * ANGLE_PERIOD, period) & (ANGLE_PERIOD - 1);
    const orbitHalf = divTrunc(motion.separationFx, 2);
    const orbitDx = fxMul(fxSin(angle), orbitHalf);
    const orbitDy = fxMul(fxSin((angle * 2) & (ANGLE_PERIOD - 1)), divTrunc(orbitHalf, 2));
    const sign = (part.armorGroup & 1) === 0 ? -1 : 1;
    x = clampInt(x + sign * orbitDx, 0, PLAYFIELD_W_FX);
    y += -sign * orbitDy;
  }
  PART_POS.x = x;
  PART_POS.y = y;
  return PART_POS;
}

/* ------------------------------------------------------------------ */
/* Tick-start per-armorGroup snapshot (Step 6, before bombs or shots)  */
/* ------------------------------------------------------------------ */

export function snapshotBossArmorAtTickStart(world: WorldState): void {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  let totalAliveHardpoints = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (slot.active && slot.bossPartId !== null && !isBossCoreUid(boss, slot.uid) && slot.hpSub > 0) {
      totalAliveHardpoints += 1;
    }
  }
  boss.aliveHardpointsAtTickStart = totalAliveHardpoints;

  // Snapshot armor independently for every spawned core's `armorGroup` (`slot.stateParam`),
  // counting only spawned active non-core hardpoints in that group.
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const core = at(enemies, i);
    if (!core.active || core.bossPartId === null || !isBossCoreUid(boss, core.uid)) continue;
    let groupGuarded = false;
    if (totalAliveHardpoints > 0) {
      const group = core.stateParam;
      for (let j = 0; j < BOSS_RESERVED_SLOTS; j++) {
        const hp = at(enemies, j);
        if (
          hp.active &&
          hp.bossPartId !== null &&
          !isBossCoreUid(boss, hp.uid) &&
          hp.hpSub > 0 &&
          hp.stateParam === group
        ) {
          groupGuarded = true;
          break;
        }
      }
    }
    core.coreArmoredAtTickStart = groupGuarded;
    core.shutterOpen = true;
  }
}

/** Folds a ping-pong arc length (`[0, 2 * total)`, return leg above `total`) onto the rail position `[0, total]`. */
function foldTrackS(s: number, total: number): number {
  const m = wrapTrackS(s, 2 * total);
  return m > total ? 2 * total - m : m;
}

/** Wraps an arc length into `[0, total)` (negative travel leaves the far end and re-enters at this one). */
function wrapTrackS(s: number, total: number): number {
  if (total <= 0) return s;
  return ((s % total) + total) % total;
}

/**
 * (a) `track_path` rail cars advance exactly once per AI tick (the pose solve itself stays pure, so the
 * post-phase re-sync never double-steps a car). A car with an authored parent runs away once that parent breaks
 * and escapes off the end of its rail with no payout, forfeiting Full Dismantle. Travel is signed (`speedFx < 0`
 * runs the rail backward) and either laps or ping-pongs (`oscillate`) between the rail ends.
 */
export function stepTrackPaths(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  for (let k = 0; k < bossDef.parts.length; k++) {
    const part = at(bossDef.parts, k) as BossPartDef;
    const pose = part.pose;
    if (pose === undefined || pose.kind !== 'track_path' || pose.points === undefined || pose.points.length === 0) continue;
    const slot = findAliveBossPartSlot(world, part.id);
    if (slot === null) continue;
    const total = at(trackLengths(pose), pose.points.length - 1) as number;
    // Junction coupler: a car with an authored parent runs away once that parent breaks (unless the break only
    // opens a junction window, `detachOnParentBreak: false`). Its arc length is re-based onto the current lap (an
    // `oscillate` car on its return leg folds back to where it is drawn), so the runaway starts from the car's
    // real position and always covers the rail that is actually left.
    if (!slot.trackRunaway && pose.parentId !== undefined && pose.parentId !== null && pose.detachOnParentBreak !== false) {
      if (findAliveBossPartSlot(world, pose.parentId) === null) {
        if (total > 0) slot.trackS = pose.oscillate === true ? foldTrackS(slot.trackS, total) : wrapTrackS(slot.trackS, total);
        slot.trackRunaway = true;
        emitBossAttackCue(world, slot.x, slot.y, 'coupler_snap');
      }
    }
    let speed = pose.speedFx ?? MAX_BOSS_SLEW_FX;
    if (slot.trackRunaway) speed = pose.runawaySpeedFx ?? absInt(speed) * TRACK_RUNAWAY_SPEED_MULT;
    slot.trackS += clampInt(speed, -BOSS_PATH_MAX_STEP_FX, BOSS_PATH_MAX_STEP_FX);
    if (slot.trackRunaway) {
      // Runaway escape: the car leaves the rail with no payout and forfeits Full Dismantle.
      if (total > 0 && slot.trackS >= total) {
        if (part.escapeForfeitsDismantle !== false) boss.escaped = true;
        cancelBeamsForSource(world, slot.uid);
        emitBossAttackCue(world, slot.x, slot.y, 'runaway_escape');
        const poolIndex = world.pools.enemies.indexOf(slot);
        if (poolIndex >= 0) freeSlot(world.pools.enemies, poolIndex);
      }
      continue;
    }
    if (total <= 0) continue;
    if (pose.oscillate === true) {
      // Ping-pong: the arc length keeps integrating forward and the pose folds it back at either rail end.
      const span = 2 * total;
      slot.trackS = ((slot.trackS % span) + span) % span;
    } else {
      slot.trackS = wrapTrackS(slot.trackS, total);
    }
  }
}

/** Solves every live part parent-first (articulated children read a parent solved earlier this same tick). */
export function syncBossParts(world: WorldState, bossDef: BossDef, stateful = true): void {
  const plan = posePlan(bossDef);
  const order = plan.order;
  for (let k = 0; k < order.length; k++) {
    const partIndex = at(order, k);
    const part = at(bossDef.parts, partIndex);
    // A keyframed `path` steers from its previous pose: the post-phase re-sync only re-runs it on a phase entry
    // (where it snaps), never on an ordinary tick.
    if (!stateful && part.pose?.kind === 'path' && part.pose.keyframes !== undefined && part.pose.keyframes.length > 0) continue;
    const slot = findAliveBossPartSlot(world, part.id);
    if (slot === null) {
      // Virtual parent: a dead part that still anchors children keeps solving its own pose from its body / parent,
      // so a hinged child follows the live chain instead of freezing at the parent's death pose forever.
      if (at(plan.hasChildren, partIndex)) solveVirtualPartPose(world, bossDef, partIndex, part);
      continue;
    }
    solvePartPose(world, bossDef, partIndex, part, slot);
  }
}

export function findPart(bossDef: BossDef, partId: BossPartId): BossPartDef | undefined {
  for (const part of bossDef.parts) {
    if (part.id === partId) return part;
  }
  return undefined;
}

export function findAliveBossPartSlot(world: WorldState, partId: BossPartId): EnemySlot | null {
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (slot.active && slot.bossPartId === partId && slot.hpSub > 0) return slot;
  }
  return null;
}

export function emitBossAttackCue(world: WorldState, x: number, y: number, kind: string, value = 0): void {
  const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
  if (cue !== null) {
    cue.xFx = x;
    cue.yFx = y;
    cue.kind = kind;
    cue.value = value;
  }
}

/* ------------------------------------------------------------------ */
/* Core V2 — Boss Rig v2 (D-080)                                       */
/* ------------------------------------------------------------------ */

/** Scratch transform (module-private; never escapes a call). */
interface PoseTransform {
  x: number;
  y: number;
  ang: number;
}
const PARENT_XF: PoseTransform = { x: 0, y: 0, ang: 0 };
const TRAIL_PT: PoseTransform = { x: 0, y: 0, ang: 0 };
const ROT_PT = { x: 0, y: 0 };

/** Signed smallest angular difference `a - b` in Angle1024 units (`-512..511`). */
function angleDiff(a: number, b: number): number {
  let d = (a - b) & (ANGLE_PERIOD - 1);
  if (d >= ANGLE_PERIOD >> 1) d -= ANGLE_PERIOD;
  return d;
}

/** Slews `ang` toward `target` by at most `turn` Angle1024 per tick (a zero slew snaps). */
function slewAngleToward(ang: number, target: number, turn: number): number {
  if (ang === target) return ang;
  if (turn <= 0) return target;
  return (ang + clampInt(angleDiff(target, ang), -turn, turn)) & (ANGLE_PERIOD - 1);
}

/** Rotates (`xFx`, `yFx`) by `ang` (Q24.8 × Q8 sine table). */
function rotateFx(xFx: number, yFx: number, ang: number): { x: number; y: number } {
  ROT_PT.x = fxMul(xFx, fxCos(ang)) - fxMul(yFx, fxSin(ang));
  ROT_PT.y = fxMul(xFx, fxSin(ang)) + fxMul(yFx, fxCos(ang));
  return ROT_PT;
}

export function bossPartDefIndex(bossDef: BossDef, partId: BossPartId): number {
  for (let i = 0; i < bossDef.parts.length; i++) {
    if ((at(bossDef.parts, i) as BossPartDef).id === partId) return i;
  }
  return -1;
}

interface PosePlan {
  /** Part indices sorted parent-first (depth, then declaration order). */
  readonly order: readonly number[];
  /** Articulated depth of each part (0 = mounted straight on a body). */
  readonly depth: readonly number[];
  /** `chain_follow` link rank of each part (authored `chainIndex`, else declaration order). */
  readonly chainRank: readonly number[];
  /** True for every part some other part names as its pose `parentId` (a dead one still anchors children). */
  readonly hasChildren: readonly boolean[];
}
const POSE_PLAN_CACHE = new WeakMap<BossDef, PosePlan>();
const TRACK_LEN_CACHE = new WeakMap<BossPoseDef, readonly number[]>();
const CHAIN_FLAG_CACHE = new WeakMap<BossDef, boolean>();

function posePlan(bossDef: BossDef): PosePlan {
  let plan = POSE_PLAN_CACHE.get(bossDef);
  if (plan !== undefined) return plan;
  const parts = bossDef.parts;
  const depth: number[] = [];
  for (let i = 0; i < parts.length; i++) {
    let d = 0;
    let cur = at(parts, i) as BossPartDef;
    for (let guard = 0; guard < parts.length; guard++) {
      const parentId = cur.pose?.parentId;
      if (parentId === undefined || parentId === null) break;
      const pi = bossPartDefIndex(bossDef, parentId);
      if (pi < 0 || pi === i) break;
      cur = at(parts, pi) as BossPartDef;
      d += 1;
    }
    depth.push(d);
  }
  let maxDepth = 0;
  for (const d of depth) maxDepth = maxInt(maxDepth, d);
  const order: number[] = [];
  for (let level = 0; level <= maxDepth; level++) {
    for (let i = 0; i < parts.length; i++) {
      if (at(depth, i) === level) order.push(i);
    }
  }
  const chainRank: number[] = [];
  const hasChildren: boolean[] = [];
  let chainSeen = 0;
  for (const part of parts) {
    if (part.pose?.kind === 'chain_follow') {
      chainRank.push(part.pose.chainIndex ?? chainSeen);
      chainSeen += 1;
    } else {
      chainRank.push(0);
    }
    hasChildren.push(false);
  }
  for (const part of parts) {
    const parentId = part.pose?.parentId;
    if (parentId === undefined || parentId === null) continue;
    const pi = bossPartDefIndex(bossDef, parentId);
    if (pi >= 0) hasChildren[pi] = true;
  }
  plan = { order, depth, chainRank, hasChildren };
  POSE_PLAN_CACHE.set(bossDef, plan);
  return plan;
}

function trackLengths(pose: BossPoseDef): readonly number[] {
  let cum = TRACK_LEN_CACHE.get(pose);
  if (cum !== undefined) return cum;
  const pts = pose.points ?? [];
  const out: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = at(pts, i - 1) as BossTrackPointDef;
    const b = at(pts, i) as BossTrackPointDef;
    out.push((out[i - 1] as number) + fxHypot(b.xFx - a.xFx, b.yFx - a.yFx));
  }
  cum = out;
  TRACK_LEN_CACHE.set(pose, cum);
  return cum;
}

/** Writes the polyline point at arc length `s` (relative to the root body) into `TRAIL_PT`. */
function trackPointAt(pose: BossPoseDef, cum: readonly number[], s: number): void {
  const pts = pose.points ?? [];
  if (pts.length === 0) {
    TRAIL_PT.x = 0;
    TRAIL_PT.y = 0;
    TRAIL_PT.ang = 0;
    return;
  }
  if (pts.length === 1 || s <= 0) {
    const p0 = at(pts, 0) as BossTrackPointDef;
    TRAIL_PT.x = p0.xFx;
    TRAIL_PT.y = p0.yFx;
    TRAIL_PT.ang = pose.angle1024 ?? 0;
    return;
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const segLen = (at(cum, i + 1) as number) - (at(cum, i) as number);
    if (s < (at(cum, i + 1) as number)) {
      const a = at(pts, i) as BossTrackPointDef;
      const b = at(pts, i + 1) as BossTrackPointDef;
      // Exact to 1 fx along the segment (a 256-step parameter would quantize a 160 px rail to 0.6 px).
      const alongFx = s - (at(cum, i) as number);
      TRAIL_PT.x = a.xFx + divTrunc((b.xFx - a.xFx) * alongFx, segLen);
      TRAIL_PT.y = a.yFx + divTrunc((b.yFx - a.yFx) * alongFx, segLen);
      TRAIL_PT.ang = fxAtan2(b.yFx - a.yFx, b.xFx - a.xFx) & (ANGLE_PERIOD - 1);
      return;
    }
  }
  const last = at(pts, pts.length - 1) as BossTrackPointDef;
  const prev = at(pts, pts.length - 2) as BossTrackPointDef;
  TRAIL_PT.x = last.xFx;
  TRAIL_PT.y = last.yFx;
  TRAIL_PT.ang = fxAtan2(last.yFx - prev.yFx, last.xFx - prev.xFx) & (ANGLE_PERIOD - 1);
}

/** (b) Root travel sample at `distanceFx` behind the head, interpolated between 2 px ring samples. */
function trailPointAt(boss: BossRuntimeState, distanceFx: number): void {
  const n = BOSS_TRAIL_SAMPLES;
  // The newest ring sample already sits `trailResidualFx` behind the head, so the index counts from there.
  const r = maxInt(0, maxInt(0, distanceFx) - boss.trailResidualFx);
  let k = divTrunc(r, BOSS_TRAIL_SAMPLE_FX);
  let rem = r - k * BOSS_TRAIL_SAMPLE_FX;
  if (k > n - 1) {
    k = n - 1;
    rem = 0;
  }
  const iA = (((boss.trailHead - k) % n) + n) % n;
  if (k >= n - 1) {
    // Oldest sample: the ring holds nothing behind it (one step back wraps onto the newest), so the tangent comes
    // from the segment just ahead.
    const iNewer = (iA + 1) % n;
    const x = at(boss.trailXFx, iA);
    const y = at(boss.trailYFx, iA);
    const dx = at(boss.trailXFx, iNewer) - x;
    const dy = at(boss.trailYFx, iNewer) - y;
    TRAIL_PT.x = x;
    TRAIL_PT.y = y;
    TRAIL_PT.ang = dx === 0 && dy === 0 ? 0 : fxAtan2(dy, dx) & (ANGLE_PERIOD - 1);
    return;
  }
  const iB = (iA - 1 + n) % n;
  const ax = at(boss.trailXFx, iA);
  const ay = at(boss.trailYFx, iA);
  const bx = at(boss.trailXFx, iB);
  const by = at(boss.trailYFx, iB);
  TRAIL_PT.x = ax + divTrunc((bx - ax) * rem, BOSS_TRAIL_SAMPLE_FX);
  TRAIL_PT.y = ay + divTrunc((by - ay) * rem, BOSS_TRAIL_SAMPLE_FX);
  TRAIL_PT.ang = ax === bx && ay === by ? 0 : fxAtan2(ay - by, ax - bx) & (ANGLE_PERIOD - 1);
}

function hasChainFollow(bossDef: BossDef): boolean {
  let flag = CHAIN_FLAG_CACHE.get(bossDef);
  if (flag === undefined) {
    flag = bossDef.parts.some((part) => part.pose?.kind === 'chain_follow');
    CHAIN_FLAG_CACHE.set(bossDef, flag);
  }
  return flag;
}

/** (b) Records root travel into the 256 × 2 px trail ring; a stationary head never collapses the tail. */
export function recordBossTrail(world: WorldState, bossDef: BossDef, dx: number, dy: number): void {
  if (!hasChainFollow(bossDef)) return;
  const boss = world.boss;
  const dist = fxHypot(dx, dy);
  if (dist <= 0) return;
  boss.trailResidualFx += dist;
  while (boss.trailResidualFx >= BOSS_TRAIL_SAMPLE_FX) {
    // The sample lies `back` Fx behind the head along this tick's travel.
    const back = boss.trailResidualFx - BOSS_TRAIL_SAMPLE_FX;
    const sampleX = boss.x - divTrunc(dx * back, dist);
    const sampleY = boss.y - divTrunc(dy * back, dist);
    boss.trailHead = (boss.trailHead + 1) % BOSS_TRAIL_SAMPLES;
    boss.trailXFx[boss.trailHead] = sampleX;
    boss.trailYFx[boss.trailHead] = sampleY;
    boss.trailResidualFx -= BOSS_TRAIL_SAMPLE_FX;
  }
}

/**
 * (b) Pre-seeds the trail ring behind the spawn entry vector (one 2 px sample per slot, receding above the
 * spawn point) so articulated wyrm segments trail the drill head into the arena instead of collapsing at the
 * spawn line until the first samples arrive.
 */
export function seedBossEntryTrail(world: WorldState, bossDef: BossDef): void {
  if (!hasChainFollow(bossDef)) return;
  const boss = world.boss;
  for (let k = 0; k < BOSS_TRAIL_SAMPLES; k++) {
    const index = (boss.trailHead - k + BOSS_TRAIL_SAMPLES) % BOSS_TRAIL_SAMPLES;
    boss.trailXFx[index] = boss.x;
    boss.trailYFx[index] = boss.y - k * BOSS_TRAIL_SAMPLE_FX;
  }
}

/** Live chain links ranked ahead of `part` (a dead link is skipped, so the chain visibly recompacts). */
function aliveChainRankBefore(world: WorldState, bossDef: BossDef, plan: PosePlan, partIndex: number): number {
  const myRank = at(plan.chainRank, partIndex);
  let rank = 0;
  for (let j = 0; j < bossDef.parts.length; j++) {
    if (j === partIndex) continue;
    const other = at(bossDef.parts, j) as BossPartDef;
    if (other.pose?.kind !== 'chain_follow' || at(plan.chainRank, j) >= myRank) continue;
    if (findAliveBossPartSlot(world, other.id) !== null) rank += 1;
  }
  return rank;
}

/** Parent transform of `part`: a live parent solved earlier this tick, else its last (virtual) transform, else the body. */
function parentTransform(world: WorldState, bossDef: BossDef, part: BossPartDef): void {
  const boss = world.boss;
  const parentId = part.pose?.parentId;
  if (parentId !== undefined && parentId !== null) {
    const parentSlot = findAliveBossPartSlot(world, parentId);
    if (parentSlot !== null) {
      PARENT_XF.x = parentSlot.x;
      PARENT_XF.y = parentSlot.y;
      PARENT_XF.ang = parentSlot.poseAngle1024;
      return;
    }
    const pi = bossPartDefIndex(bossDef, parentId);
    if (pi >= 0 && pi < boss.poseXFx.length) {
      // Virtual parent: a broken link keeps the chain anchored to its last transform.
      PARENT_XF.x = at(boss.poseXFx, pi);
      PARENT_XF.y = at(boss.poseYFx, pi);
      PARENT_XF.ang = at(boss.poseAngle1024, pi);
      return;
    }
  }
  const bodyIndex = clampInt(part.bodyIndex ?? 0, 0, boss.bodyXFx.length - 1);
  PARENT_XF.x = at(boss.bodyXFx, bodyIndex);
  PARENT_XF.y = at(boss.bodyYFx, bodyIndex);
  PARENT_XF.ang = at(boss.bodyAng1024, bodyIndex);
}

/** Scratch for one solved part transform (module-private; never escapes a call). */
const PART_XF: PoseTransform = { x: 0, y: 0, ang: 0 };

/**
 * Solves `part`'s declarative pose into `PART_XF`. `trackS` / `trackRunaway` carry a live rail car's state (a
 * virtual dead car falls back to its authored offset, still coupled).
 */
function solvePartTransform(
  world: WorldState,
  bossDef: BossDef,
  partIndex: number,
  part: BossPartDef,
  trackS: number,
  trackRunaway: boolean,
): void {
  const boss = world.boss;
  const pose = part.pose;
  let x: number;
  let y: number;
  let ang: number;
  if (pose === undefined) {
    const bodyIndex = clampInt(part.bodyIndex ?? 0, 0, boss.bodyXFx.length - 1);
    if (bodyIndex === 0) {
      const pos = partPosition(boss, bossDef, part);
      x = pos.x;
      y = pos.y;
      // (S2) A plain root mount faces the root body (0 until the root turns).
      ang = boss.bodyAng1024.length > 0 ? at(boss.bodyAng1024, 0) : 0;
    } else {
      const bodyAng = at(boss.bodyAng1024, bodyIndex);
      const r = rotateFx(part.offsetXFx, part.offsetYFx, bodyAng);
      x = clampInt(at(boss.bodyXFx, bodyIndex) + r.x, 0, PLAYFIELD_W_FX);
      y = at(boss.bodyYFx, bodyIndex) + r.y;
      ang = bodyAng;
    }
  } else {
    const plan = posePlan(bossDef);
    switch (pose.kind) {
      case 'mount':
      case 'joint': {
        parentTransform(world, bossDef, part);
        ang = (PARENT_XF.ang + (pose.angle1024 ?? 0)) & (ANGLE_PERIOD - 1);
        const r = rotateFx(pose.offsetXFx, pose.offsetYFx, PARENT_XF.ang);
        x = clampInt(PARENT_XF.x + r.x, 0, PLAYFIELD_W_FX);
        y = PARENT_XF.y + r.y;
        break;
      }
      case 'arc_limb': {
        parentTransform(world, bossDef, part);
        // Travelling sine bulge: each link deeper in the chain lags by `bulgePhaseStepAng`.
        const period = maxInt(1, pose.bulgePeriodTicks ?? 60);
        const wave =
          (divTrunc(boss.elapsedTicks * ANGLE_PERIOD, period) + at(plan.depth, partIndex) * (pose.bulgePhaseStepAng ?? 0)) &
          (ANGLE_PERIOD - 1);
        ang = (PARENT_XF.ang + (pose.angle1024 ?? 0) + fxMul(pose.bulgeAng ?? 0, fxSin(wave))) & (ANGLE_PERIOD - 1);
        const r = rotateFx(pose.offsetXFx, pose.offsetYFx, PARENT_XF.ang);
        x = clampInt(PARENT_XF.x + r.x, 0, PLAYFIELD_W_FX);
        y = PARENT_XF.y + r.y;
        break;
      }
      case 'orbit': {
        parentTransform(world, bossDef, part);
        const period = maxInt(1, pose.periodTicks ?? 120);
        const a = ((pose.startAng ?? 0) + divTrunc(boss.elapsedTicks * ANGLE_PERIOD * (pose.dir ?? 1), period)) & (ANGLE_PERIOD - 1);
        let rx = pose.rxFx ?? 0;
        const amp = pose.radiusAmpFx ?? 0;
        if (amp !== 0) {
          const radiusPeriod = maxInt(1, pose.radiusPeriodTicks ?? period);
          rx += fxMul(amp, fxSin(divTrunc(boss.elapsedTicks * ANGLE_PERIOD, radiusPeriod)));
          if (rx < 0) rx = 0;
        }
        x = clampInt(PARENT_XF.x + fxMul(fxCos(a), rx), 0, PLAYFIELD_W_FX);
        y = PARENT_XF.y + fxMul(fxSin(a), pose.ryFx ?? rx);
        ang = a;
        break;
      }
      case 'chain_follow': {
        const rank = aliveChainRankBefore(world, bossDef, plan, partIndex);
        const segmentLenFx = maxInt(256, pose.segmentLenFx ?? BOSS_TRAIL_SAMPLE_FX);
        trailPointAt(boss, (rank + 1) * segmentLenFx);
        x = TRAIL_PT.x;
        y = TRAIL_PT.y;
        ang = TRAIL_PT.ang;
        break;
      }
      case 'track_path': {
        const pts = pose.points;
        if (pts === undefined || pts.length === 0) {
          parentTransform(world, bossDef, part);
          ang = (PARENT_XF.ang + (pose.angle1024 ?? 0)) & (ANGLE_PERIOD - 1);
          const r = rotateFx(pose.offsetXFx, pose.offsetYFx, PARENT_XF.ang);
          x = clampInt(PARENT_XF.x + r.x, 0, PLAYFIELD_W_FX);
          y = PARENT_XF.y + r.y;
          break;
        }
        const cum = trackLengths(pose);
        const total = at(cum, cum.length - 1) as number;
        // Pure placement from the car's arc length; `stepTrackPaths` advances it exactly once per tick.
        let s = trackS;
        if (total > 0 && !trackRunaway) {
          if (pose.oscillate === true) {
            // Triangle wave: the second half of the span walks back from the far end to the near one.
            const span = 2 * total;
            s = ((s % span) + span) % span;
            if (s > total) s = span - s;
          } else {
            s = wrapTrackS(s, total);
          }
        }
        trackPointAt(pose, cum, s);
        x = clampInt(at(boss.bodyXFx, 0) + TRAIL_PT.x, 0, PLAYFIELD_W_FX);
        y = at(boss.bodyYFx, 0) + TRAIL_PT.y;
        ang = TRAIL_PT.ang;
        break;
      }
      case 'path': {
        const kfs = pose.keyframes;
        if (kfs === undefined || kfs.length === 0) {
          parentTransform(world, bossDef, part);
          ang = (PARENT_XF.ang + (pose.angle1024 ?? 0)) & (ANGLE_PERIOD - 1);
          const r = rotateFx(pose.offsetXFx, pose.offsetYFx, PARENT_XF.ang);
          x = clampInt(PARENT_XF.x + r.x, 0, PLAYFIELD_W_FX);
          y = PARENT_XF.y + r.y;
          break;
        }
        // Phase-relative world-space keyframes; travel is capped at 6 px per tick (not the 1.5 px slew).
        const t = boss.phaseTicks;
        let targetX = at(kfs, 0).xFx;
        let targetY = at(kfs, 0).yFx;
        for (let i = 0; i + 1 < kfs.length; i++) {
          const a = at(kfs, i);
          const b = at(kfs, i + 1);
          const span = b.atTick - a.atTick;
          if (t < b.atTick) {
            // Exact to 1 fx between keyframes (a 256-step parameter would quantize a 20-tick leg to 0.4 px).
            // Before the first keyframe the anchor holds (never extrapolates back past the leg it opens).
            const legFx = maxInt(0, t - a.atTick);
            targetX = a.xFx + divTrunc((b.xFx - a.xFx) * legFx, span);
            targetY = a.yFx + divTrunc((b.yFx - a.yFx) * legFx, span);
            break;
          }
          targetX = b.xFx;
          targetY = b.yFx;
        }
        targetX = clampInt(targetX, 0, PLAYFIELD_W_FX);
        targetY = clampInt(targetY, 0, PLAYFIELD_H_FX);
        if (boss.phaseTicks <= 1 || partIndex >= boss.poseXFx.length) {
          x = targetX;
          y = targetY;
        } else {
          const fromX = at(boss.poseXFx, partIndex);
          const fromY = at(boss.poseYFx, partIndex);
          const dx = targetX - fromX;
          const dy = targetY - fromY;
          if (fxWithinRadius(fromX, fromY, targetX, targetY, BOSS_PATH_MAX_STEP_FX)) {
            x = targetX;
            y = targetY;
          } else {
            const vel = fxAimVelocityInto(dx, dy, BOSS_PATH_MAX_STEP_FX, BOSS_AIM_SCRATCH);
            x = clampInt(fromX + vel.vx, 0, PLAYFIELD_W_FX);
            y = clampInt(fromY + vel.vy, 0, PLAYFIELD_H_FX);
          }
        }
        ang = (pose.angle1024 ?? 0) & (ANGLE_PERIOD - 1);
        break;
      }
    }
  }
  PART_XF.x = x;
  PART_XF.y = y;
  PART_XF.ang = ang & (ANGLE_PERIOD - 1);
}

/** Writes a solved transform into the per-part virtual table a child reads back when its parent is dead. */
function storeVirtualPose(boss: BossRuntimeState, partIndex: number): void {
  if (partIndex >= boss.poseXFx.length) return;
  boss.poseXFx[partIndex] = PART_XF.x;
  boss.poseYFx[partIndex] = PART_XF.y;
  boss.poseAngle1024[partIndex] = PART_XF.ang;
}

/** Solves one live part's declarative pose and writes it to the slot and the virtual-transform table. */
export function solvePartPose(world: WorldState, bossDef: BossDef, partIndex: number, part: BossPartDef, slot: EnemySlot): void {
  solvePartTransform(world, bossDef, partIndex, part, slot.trackS, slot.trackRunaway);
  slot.x = PART_XF.x;
  slot.y = PART_XF.y;
  slot.poseAngle1024 = PART_XF.ang;
  storeVirtualPose(world.boss, partIndex);
}

/**
 * Virtual parent (Council 3 P0-2): a dead part with live children keeps evaluating its pose from its body /
 * parent every tick, so the children read a live anchor instead of the pose frozen at the moment it broke. A dead
 * rail car has no slot state left, so it solves coupled at its authored track offset.
 */
function solveVirtualPartPose(world: WorldState, bossDef: BossDef, partIndex: number, part: BossPartDef): void {
  solvePartTransform(world, bossDef, partIndex, part, part.pose?.trackOffsetFx ?? 0, false);
  storeVirtualPose(world.boss, partIndex);
}

/** (a) Root body follows the hull; attached bodies ride their offset, detached ones steer with a slew-limited turn. */
export function stepRigBodies(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  boss.bodyXFx[0] = boss.x;
  boss.bodyYFx[0] = boss.y;
  // (S2) Root turn: the active motion's facing target slews the root (bow-on <-> broadside) and every mount
  // on body 0 rotates with it. Omitted = the root keeps facing 0.
  const motion = activeBossMotion(boss, bossDef);
  const rootAng = slewAngleToward(at(boss.bodyAng1024, 0), (motion.turnAngle1024 ?? 0) & (ANGLE_PERIOD - 1), motion.turnSpeedAng ?? 0);
  boss.bodyAng1024[0] = rootAng;
  const bodies = bossDef.bodies;
  if (bodies === undefined) return;
  const count = minInt(minInt(bodies.length, BOSS_MAX_BODIES - 1), boss.bodyXFx.length - 1);
  for (let i = 1; i <= count; i++) {
    const def = at(bodies, i - 1);
    if ((boss.bodyDetachedMask & (1 << i)) === 0) {
      // Attached: the offset rides the root frame, so a turned root carries the body around with it.
      if (rootAng === 0) {
        boss.bodyXFx[i] = boss.x + def.offsetXFx;
        boss.bodyYFx[i] = boss.y + def.offsetYFx;
      } else {
        const r = rotateFx(def.offsetXFx, def.offsetYFx, rootAng);
        boss.bodyXFx[i] = boss.x + r.x;
        boss.bodyYFx[i] = boss.y + r.y;
      }
      boss.bodyAng1024[i] = slewAngleToward(
        at(boss.bodyAng1024, i),
        (rootAng + (def.turnAngle1024 ?? 0)) & (ANGLE_PERIOD - 1),
        def.turnSpeedAng ?? 0,
      );
      continue;
    }
    const bodyX = at(boss.bodyXFx, i);
    const bodyY = at(boss.bodyYFx, i);
    const bodyAng = at(boss.bodyAng1024, i);
    if (def.mode === 'orbit_root') {
      // Detached orbiters chase a point circling the root on the authored ellipse. The orbit is phase-relative, so
      // every entry into the phase (live shift or Boss Practice) opens on the same orbit angle, and travel is capped
      // like every other independent body: the detach tick itself never teleports the body onto the ellipse.
      const period = maxInt(1, def.orbitPeriodTicks ?? 240);
      const a = ((def.orbitStartAng ?? 0) + divTrunc(boss.phaseTicks * ANGLE_PERIOD, period)) & (ANGLE_PERIOD - 1);
      const targetX = clampInt(at(boss.bodyXFx, 0) + fxMul(fxCos(a), def.orbitRxFx ?? 0), 0, PLAYFIELD_W_FX);
      const targetY = at(boss.bodyYFx, 0) + fxMul(fxSin(a), def.orbitRyFx ?? def.orbitRxFx ?? 0);
      const step = minInt(BOSS_PATH_MAX_STEP_FX, maxInt(MIN_DETACHED_BODY_STEP_FX, def.speedFx));
      if (fxHypot(targetX - bodyX, targetY - bodyY) <= step) {
        boss.bodyXFx[i] = targetX;
        boss.bodyYFx[i] = targetY;
      } else {
        const vel = fxAimVelocityInto(targetX - bodyX, targetY - bodyY, step, BOSS_AIM_SCRATCH);
        boss.bodyXFx[i] = clampInt(bodyX + vel.vx, 0, PLAYFIELD_W_FX);
        boss.bodyYFx[i] = clampInt(bodyY + vel.vy, 0, PLAYFIELD_H_FX);
      }
      // Facing = direction of travel around the orbit, slewed in from the docked facing at `turnRateAng` per tick.
      boss.bodyAng1024[i] = slewAngleToward(bodyAng, (a + ANGLE_DOWN) & (ANGLE_PERIOD - 1), maxInt(1, def.turnRateAng));
      continue;
    }
    const target = nearestAlivePilot(world, bodyX, bodyY);
    const targetX = target === null ? at(boss.bodyXFx, 0) : target.x;
    const targetY = target === null ? at(boss.bodyYFx, 0) : target.y;
    const dx = targetX - bodyX;
    const dy = targetY - bodyY;
    const turn = maxInt(0, def.turnRateAng);
    const nextAng = (bodyAng + clampInt(angleDiff(fxAtan2(dy, dx), bodyAng), -turn, turn)) & (ANGLE_PERIOD - 1);
    boss.bodyAng1024[i] = nextAng;
    const speed = minInt(BOSS_PATH_MAX_STEP_FX, maxInt(0, def.speedFx));
    if (fxHypot(dx, dy) <= speed) {
      boss.bodyXFx[i] = targetX;
      boss.bodyYFx[i] = targetY;
    } else {
      boss.bodyXFx[i] = clampInt(bodyX + fxMul(fxCos(nextAng), speed), 0, PLAYFIELD_W_FX);
      boss.bodyYFx[i] = clampInt(bodyY + fxMul(fxSin(nextAng), speed), 0, PLAYFIELD_H_FX);
    }
  }
}

/** (d) Presence phase of a `presence` cycle on the authored clock: live, warning ripple / sonar, or submerged. */
export function partPresenceAt(
  boss: BossRuntimeState,
  cycle: BossPresenceCycleDef,
): { readonly presence: 0 | 2 | 3; readonly submerged: 0 | 1 | 2; readonly surfacing: boolean } {
  const warning = maxInt(0, cycle.warningTicks);
  const total = maxInt(1, cycle.surfaceTicks + warning + cycle.submergedTicks + warning);
  let t = (cycle.phaseRelative === true ? boss.phaseTicks : boss.elapsedTicks) % total;
  if (t < 0) t += total;
  if (t < cycle.surfaceTicks) return PRESENCE_LIVE;
  t -= cycle.surfaceTicks;
  if (t < warning) return PRESENCE_DIVE; // dive ripple
  if (t - warning < cycle.submergedTicks) return PRESENCE_SUBMERGED; // submerged
  return PRESENCE_SURFACING; // surfacing sonar
}

/**
 * True only when `e` is a boss part in the surfacing half (`3 -> 2 -> 0`) of its authored `presence` cycle
 * (`bossPresence === 2` and `cyclePos >= surfaceTicks + warningTicks + submergedTicks`). During the pre-dive
 * warning ripple (`0 -> 2 -> 3`) this returns false so ship contact remains live until the part submerges.
 */
export function isBossPartSurfacing(world: WorldState, registry: ContentRegistry, e: Readonly<EnemySlot>): boolean {
  if (e.bossPresence !== 2 || e.bossPartId === null || world.boss.bossId === null) return false;
  const part = findPart(registry.bosses[world.boss.bossId], e.bossPartId);
  const cycle = part?.presence;
  if (cycle === undefined) return false;
  return partPresenceAt(world.boss, cycle).surfacing;
}

/** (d) Submerge cycle of every part authored with `presence` → `bossPresence` / `submergedState`. */
export function stepBossPresence(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
    const part = findPart(bossDef, slot.bossPartId);
    const cycle = part?.presence;
    if (cycle === undefined) continue;
    const presence = partPresenceAt(boss, cycle).presence;
    if (presence !== slot.bossPresence) {
      // A diving part drops its beams; nothing stale re-appears when it surfaces.
      if (presence === 3 || slot.bossPresence === 3) cancelBeamsForSource(world, slot.uid);
      slot.bossPresence = presence;
    }
    slot.submergedState = presence === 3 ? 1 : presence === 2 ? 2 : 0;
  }
}
