/**
 * Step timeline: sector segment sequencing and spawn-event dispatch.
 *
 * Fixed set pieces run for `durationTicks`. Elastic transits follow the
 * Wave-Bound Seam-Crossing Law: a sub-wave ends when its air enemies are gone
 * (or times out), and the segment itself only ends once the scrolling terrain
 * has actually crossed the next seam tile — never on an exact frame boundary.
 */
import type {
  BossId,
  CampaignSectorId,
  ContentRegistry,
  ElasticSubWaveDef,
  ElasticTransitSegmentDef,
  ElasticVariantDef,
  EnemyDef,
  EnemyId,
  EnemyPathKind,
  LinkedTurretMountDef,
  ScrollSpawnEventDef,
  SegmentDef,
  SpawnEventDef,
} from '@content/types';
import { resolveSectorDef } from '@content/types';
import type { SplinePathDef, SplineStepDef } from '@content/flightPaths';
import { FX_SCALE, PLAYFIELD_H_FX, PLAYFIELD_W_FX, RESPAWN_IFRAMES_TICKS, SCROLL_BASE_FX, SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import {
  FX_INV_SQRT2,
  clampInt,
  divFloor,
  divTrunc,
  fxCos,
  fxMul,
  fxSin,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { hash32 } from '@sim/math/rng';
import { pushEvent } from '../state/events';
import { ENEMY_DEFAULTS, allocEnemy, freeSlot, nextLiveBullet, type EnemySlot } from '../state/pools';
import { initPilotPodTrail, type FormationSlot, type TimelineState, type WorldState } from '../state/world';
import { ENTRY_STEP, pathEntryStep, spawnLeadInTicks } from './spawnLeadIn';

/** Filler sub-waves give up waiting for stragglers this long after their last spawn. */
const ELASTIC_FILLER_TIMEOUT_TICKS = 240;
/** The final sub-wave waits longer so slow hoverers are given a fair chance to leave. */
const ELASTIC_FINAL_TIMEOUT_TICKS = 360;
const SPAWN_X_FRAC_MIN_BPS = 500;
const SPAWN_X_FRAC_MAX_BPS = 9_500;
const ANGLE_MASK = 1023;
/** Spline cruise speed for hosts without a base flight speed (static structures placed on a path). */
const SPLINE_FALLBACK_SPEED_FX = 384;
/** Maximum ticks a no-end-boss scroll stage holds at the finish line waiting for remaining mini-bosses. */
const NO_BOSS_MINIBOSS_WAIT_CAP_TICKS = 600;
/** Extra post-takeoff i-frame cushion so control handoff never suffers an unfair frame-1 collision. */
const TAKEOFF_POST_IFRAMES_TICKS = 30;
const LINKED_TURRET_ENEMY_ID: EnemyId = 'enemy_heavy_turret';

export interface TimelineStepResult {
  readonly shouldSpawnBoss: BossId | null;
  readonly sectorFinished: boolean;
}

const TIMELINE_RESULT_IDLE: TimelineStepResult = { shouldSpawnBoss: null, sectorFinished: false };
const TIMELINE_RESULT_FINISHED: TimelineStepResult = { shouldSpawnBoss: null, sectorFinished: true };

function subWaveAt(seg: ElasticTransitSegmentDef, index: number): ElasticSubWaveDef {
  return index < seg.fillerSubWaves.length ? (seg.fillerSubWaves[index] as ElasticSubWaveDef) : seg.finalSubWave;
}

/**
 * Deterministic weighted variant pick per sub-wave. Purely hash-based so earlier
 * player timing (which consumes `simRng`) can never shift elastic variants.
 */
function pickVariantIndex(world: WorldState, subWave: ElasticSubWaveDef, subWaveIdx: number): number {
  let total = 0;
  for (const variant of subWave.variants) total += variant.weight;
  if (total <= 0) return 0;
  const t = world.timeline;
  const roll = hash32(world.runSeed, t.sectorIndex, t.segmentIndex, subWaveIdx) % total;
  let acc = 0;
  let idx = 0;
  for (const variant of subWave.variants) {
    acc += variant.weight;
    if (roll < acc) return idx;
    idx += 1;
  }
  return subWave.variants.length - 1;
}

function enterSegment(world: WorldState, registry: ContentRegistry, index: number): void {
  const t = world.timeline;
  // A wave still mid-spawn when its segment ends can never complete: clamp it to what actually spawned (never
  // paying a wipe for the unspawned tail) and release any slot whose members have all left the field.
  for (const slot of t.formations) {
    if (slot.id === 0) continue;
    if (slot.totalExpected > slot.spawned) {
      slot.totalExpected = slot.spawned;
      slot.killedByPlayer = -1;
    }
    if (slot.remaining === 0) releaseFormation(slot);
  }
  t.segmentIndex = index;
  t.segmentTick = 0;
  t.elasticSubWaveIndex = 0;
  t.elasticSubWaveCleared = false;
  t.elasticWaitingForSeam = false;
  t.elasticSeamTargetFx = 0;
  t.elasticVariantIndex = 0;
  t.isBossSegment = false;
  t.segmentScrollPxFx = 0;
  t.scrollSpawnCursor = 0;
  const seg: SegmentDef | undefined = resolveSectorDef(registry, t.sectorId).segments[index];
  if (seg === undefined) return;
  t.segmentKind = seg.kind;
  switch (seg.kind) {
    case 'fixed_set_piece':
      t.scrollSpeedFx = seg.scrollSpeedFx;
      break;
    case 'elastic_transit':
      t.scrollSpeedFx = seg.baseScrollSpeedFx;
      t.elasticVariantIndex = pickVariantIndex(world, subWaveAt(seg, 0), 0);
      break;
    case 'scroll_map':
      t.scrollSpeedFx = seg.scrollSpeedFx;
      break;
    case 'boss':
      t.scrollSpeedFx = SCROLL_BASE_FX;
      t.isBossSegment = true;
      break;
  }
}

/** Initializes the timeline at `startSegmentIndex` (default 0) of `sectorId`. */
export function initSectorTimeline(
  world: WorldState,
  sectorId: CampaignSectorId,
  sectorIndex: number,
  registry: ContentRegistry,
  startSegmentIndex = 0,
): void {
  const t = world.timeline;
  const sectorDef = resolveSectorDef(registry, sectorId);
  const segments = sectorDef.segments;
  const clampedStart = segments.length > 0 ? clampInt(startSegmentIndex, 0, segments.length - 1) : 0;
  // Classic ids are first-class `CampaignSectorId`s; every lookup goes through `resolveSectorDef`.
  t.sectorId = sectorId;
  t.sectorIndex = sectorIndex;
  // Stage-local terrain origin: every stage (and every checkpoint inside it) measures scroll from this offset.
  t.sectorStartScrollPxFx = t.totalScrollPxFx;
  t.spawnCursor = 0;
  t.sectorClearGraceTicks = 0;
  t.sectorClearInvuln = false;
  t.sectorNoHitValid = true;
  t.noBossMiniBossWaitTicks = 0;
  clearFormations(t);
  enterSegment(world, registry, clampedStart);

  // Deterministic runway takeoff intro (e.g. Classic Stage 1 rollout from under hangar blast wall).
  const intro = clampedStart === 0 && world.rules.runKind !== 'boss_practice' ? sectorDef.takeoffIntro : undefined;
  if (intro !== undefined && intro.totalTicks > 0) {
    t.takeoffTotalTicks = intro.totalTicks;
    t.takeoffTicksRemaining = intro.totalTicks;
    t.scrollSpeedFx = 0;
    for (const p of world.players) {
      if (!p.active || p.status !== 'Alive') continue;
      p.y = intro.startYFx;
      p.prevY = p.y;
      // Pods line up behind the plane on the runway instead of streaming in from the previous position.
      initPilotPodTrail(p);
      p.iFrames = maxInt(p.iFrames, intro.totalTicks + TAKEOFF_POST_IFRAMES_TICKS);
    }
  } else {
    t.takeoffTotalTicks = 0;
    t.takeoffTicksRemaining = 0;
  }
}

/* ------------------------------------------------------------------ */
/* Squadron formation tracker (Squadron-Wipe Bonus)                    */
/* ------------------------------------------------------------------ */

function findFormation(t: TimelineState, id: number): FormationSlot | null {
  for (const slot of t.formations) {
    if (slot.id === id) return slot;
  }
  return null;
}

function releaseFormation(slot: FormationSlot): void {
  slot.id = 0;
  slot.spawned = 0;
  slot.remaining = 0;
  slot.killedByPlayer = 0;
  slot.totalExpected = 0;
}

/** Resets every formation tracker slot for a fresh sector. */
export function clearFormations(t: TimelineState): void {
  for (const slot of t.formations) releaseFormation(slot);
}

/** True once every member the wave announced has registered and none is left alive on the field. */
function formationResolved(slot: FormationSlot): boolean {
  return slot.remaining === 0 && slot.spawned >= slot.totalExpected;
}

/** Opens a free tracker slot for formation `id` announcing `count` members; null when the tracker is full. */
function openFormation(t: TimelineState, id: number, count: number): FormationSlot | null {
  for (const slot of t.formations) {
    if (slot.id !== 0) continue;
    slot.id = id;
    slot.totalExpected = count;
    return slot;
  }
  return null;
}

/**
 * Registers a member of a wave announcing `count` members in formation `id`. A new tracker slot is only opened when
 * `allowOpen` is true (the earliest scheduled dispatch across every active event sharing `id`), so when all 16 slots
 * were full on the first dispatch a freed slot later in the wave never leaks an unresolvable partial tracker.
 * Returns false when the member cannot be tracked (it still flies, just without a squadron bonus).
 */
export function registerFormationMember(
  t: TimelineState,
  id: number,
  count: number,
  _spawnIndex: number,
  allowOpen = true,
): boolean {
  // Only a freshly opened slot takes the announced total: the first member already receives the whole segment total,
  // and re-applying it on later members would undo a mid-wave pool-exhaustion shrink.
  const slot = findFormation(t, id) ?? (allowOpen ? openFormation(t, id, count) : null);
  if (slot === null) return false;
  slot.spawned += 1;
  slot.remaining += 1;
  return true;
}

/** An alive member left the field: resolved without a kill, which permanently disqualifies this wave's wipe bonus. */
export function recordFormationEscape(t: TimelineState, id: number): void {
  const slot = findFormation(t, id);
  if (slot === null) return;
  slot.remaining = maxInt(0, slot.remaining - 1);
  if (formationResolved(slot)) releaseFormation(slot);
}

/**
 * A wave member the enemy pool could not spawn. The squadron shrinks so it can still resolve, but a wave that
 * lost a member can never be a full wipe (`killedByPlayer` is pinned below zero, out of reach of `spawned`). A drop
 * on the first scheduled dispatch (`allowOpen === true`) opens the slot if capacity exists, so later members inherit
 * the shrunken total (N17-9); later drops never open a fresh slot after earlier tracker exhaustion.
 */
export function recordFormationSpawnDropped(t: TimelineState, id: number, count: number, allowOpen = true): void {
  const slot = findFormation(t, id) ?? (allowOpen ? openFormation(t, id, count) : null);
  if (slot === null) return;
  slot.totalExpected = maxInt(slot.spawned, slot.totalExpected - 1);
  slot.killedByPlayer = -1;
  if (formationResolved(slot)) releaseFormation(slot);
}

/** A member was destroyed by the player; returns true when that completes a full squadron wipe (zero escapes). */
export function recordFormationKill(t: TimelineState, id: number): boolean {
  const slot = findFormation(t, id);
  if (slot === null) return false;
  slot.remaining = maxInt(0, slot.remaining - 1);
  if (slot.killedByPlayer < 0) {
    // Truncated wave (pool exhaustion or segment cutoff): resolves, but never pays.
    if (formationResolved(slot)) releaseFormation(slot);
    return false;
  }
  slot.killedByPlayer += 1;
  const wiped = slot.killedByPlayer === slot.spawned && slot.spawned >= slot.totalExpected;
  if (wiped || formationResolved(slot)) releaseFormation(slot);
  return wiped;
}

/** Forward-compatible movement path union until W3A widens `EnemyPathKind` in content/types.ts. */
type ExtendedEnemyPathKind = EnemyPathKind | 'rail' | 'strafe_h' | 'ace_loop' | 'ace_ambush' | 'sea_drift';

interface EnemyShutterDef {
  readonly openTicks: number;
  readonly closedTicks: number;
}

interface ExtendedEnemyDef extends EnemyDef {
  readonly shutter?: EnemyShutterDef;
}

/** Initializes `shutterOpen` + `stateParam` from optional `EnemyDef.shutter` cadence. */
export function initEnemyShutter(e: EnemySlot, def: EnemyDef): void {
  const shutter = (def as ExtendedEnemyDef).shutter;
  if (shutter === undefined) {
    e.shutterOpen = true;
    e.stateParam = 0;
    return;
  }
  if (shutter.closedTicks > 0) {
    e.shutterOpen = false;
    e.stateParam = shutter.closedTicks;
  } else {
    e.shutterOpen = true;
    e.stateParam = maxInt(1, shutter.openTicks);
  }
}

/** Initial velocity for `path` so freshly spawned enemies actually move onto the playfield. */
export function initPathVelocity(e: EnemySlot, def: EnemyDef, path: EnemyPathKind): void {
  const p = path as ExtendedEnemyPathKind;
  switch (p) {
    case 'scroll_ground':
      e.vx = def.moveSpeedFx;
      e.vy = 0;
      break;
    case 'straight':
    case 'sine':
    case 'dive':
    case 'hover_then_leave':
    case 'rail':
    case 'ace_loop':
    case 'sea_drift':
      e.vx = 0;
      e.vy = def.moveSpeedFx;
      break;
    case 'strafe_h':
      e.vx = e.x < divTrunc(PLAYFIELD_W_FX, 2) ? def.moveSpeedFx : -def.moveSpeedFx;
      e.vy = def.moveSpeedFx;
      break;
    case 'ace_ambush':
      e.vx = e.x < divTrunc(PLAYFIELD_W_FX, 2) ? divTrunc(def.moveSpeedFx, 2) : -divTrunc(def.moveSpeedFx, 2);
      e.vy = def.moveSpeedFx;
      break;
    case 'fly_through': {
      const diag = fxMul(def.moveSpeedFx, FX_INV_SQRT2);
      e.vx = e.x < divTrunc(PLAYFIELD_W_FX, 2) ? diag : -diag;
      e.vy = diag;
      break;
    }
  }
}

/** Cruise speed a spline host flies at before per-leg `speedBps` scaling. */
export function splineBaseSpeedFx(def: EnemyDef | undefined): number {
  return def !== undefined && def.moveSpeedFx > 0 ? def.moveSpeedFx : SPLINE_FALLBACK_SPEED_FX;
}

/**
 * Applies one spline leg: exact `Angle1024` heading at `speedBps` of the host's cruise speed (held still on
 * `pause`) and the leg's weapon gate. An undefined step (unresolvable path) descends straight down so the
 * unit still leaves the field.
 */
export function applySplineStep(e: EnemySlot, baseSpeedFx: number, step: SplineStepDef | undefined): void {
  if (step === undefined) {
    e.vx = 0;
    e.vy = baseSpeedFx;
    e.splineFireActive = true;
    return;
  }
  if (step.pause === true) {
    e.vx = 0;
    e.vy = 0;
  } else {
    const spd = step.speedBps !== undefined ? scaleBps(baseSpeedFx, step.speedBps) : baseSpeedFx;
    e.vx = fxMul(fxCos(step.angle1024 & ANGLE_MASK), spd);
    e.vy = fxMul(fxSin(step.angle1024 & ANGLE_MASK), spd);
  }
  // Omitted `fireActive` is a cold leg: only an explicit `fireActive: true` opens the weapon gate.
  e.splineFireActive = step.fireActive === true;
}

/** Def-derived stats shared by wave spawns and linked-turret mounts; id, position, velocity and path are the caller's. */
function initEnemyStats(e: EnemySlot, def: EnemyDef, hpScaleBps: number): void {
  const hpSub = scaleBps(def.maxHpSub, hpScaleBps);
  e.layer = def.layer;
  e.hpSub = hpSub;
  e.maxHpSub = hpSub;
  e.armorBps = def.armorBps;
  // v0.8 D5: player shots hit the drawn sprite; rams keep the pre-v0.8 body radius.
  e.radiusFx = def.shotHitRadiusFx ?? def.hitboxRadiusFx;
  e.bodyRadiusFx = def.hitboxRadiusFx;
  e.contactDamageSub = def.contactDamageSub;
  e.scoreValue = def.bonusScore;
  e.capacitorValue = def.capacitorValue;
  e.score = def.score;
  e.explosionSize = def.explosionSize;
  e.guaranteedDrop = def.guaranteedDrop ?? null;
  e.medalCount = def.medalCount ?? 0;
  // Core V2: an authored altitude override lets a ground unit strike on the air layer while surfaced.
  e.layerOverride = def.layerOverride ?? null;
  e.attackTimers.length = 0;
  for (const attack of def.attacks) e.attackTimers.push(attack.firstShotDelayTicks);
  initEnemyShutter(e, def);
}

/** Resolves a sector's spline library (built-ins plus the sector's own `'custom:N'` paths). */
export function sectorCustomFlightPaths(registry: ContentRegistry, sectorId: CampaignSectorId): readonly SplinePathDef[] | undefined {
  return resolveSectorDef(registry, sectorId).customFlightPaths;
}

const CUSTOM_PATH_PREFIX = 'custom:';
const CUSTOM_INDEX_PATTERN = /^\d+$/;

/**
 * Spline reference resolution through the hashed registry: named built-in ids hit
 * `registry.flightPaths`, `'custom:N'` indexes the sector's own `customFlightPaths`.
 * Out-of-range, malformed, or unknown references resolve to `undefined`.
 */
export function resolveSplinePath(registry: ContentRegistry, sectorId: CampaignSectorId, id: string): SplinePathDef | undefined {
  if (!id.startsWith(CUSTOM_PATH_PREFIX)) {
    return Object.prototype.hasOwnProperty.call(registry.flightPaths, id) ? registry.flightPaths[id as keyof typeof registry.flightPaths] : undefined;
  }
  const key = id.slice(CUSTOM_PATH_PREFIX.length);
  if (!CUSTOM_INDEX_PATTERN.test(key)) return undefined;
  return sectorCustomFlightPaths(registry, sectorId)?.[Number(key)];
}

/**
 * Tick-anchored (`fixed_set_piece` / `elastic_transit`) or scroll-anchored (`scroll_map`) wave; both spawn identically.
 */
export type AnySpawnEventDef = SpawnEventDef | ScrollSpawnEventDef;

/**
 * Members a squadron announces across its whole segment (or elastic variant): every active event sharing
 * `ev.formationId` contributes its full `count`, so a multi-event squadron stays open until the last member of
 * its last event has spawned.
 */
function formationSegmentTotal(
  events: readonly AnySpawnEventDef[],
  ev: AnySpawnEventDef,
  coop: boolean,
  threatRank: number,
): number {
  const formationId = ev.formationId;
  if (formationId === undefined || formationId <= 0) return ev.count;
  let segmentTotal = 0;
  for (const candidate of events) {
    if (candidate.formationId === formationId && eventActiveInWorld(candidate, coop, threatRank)) segmentTotal += candidate.count;
  }
  return maxInt(segmentTotal, ev.count);
}

/**
 * An authored spawn coordinate beyond the `[0, extentFx]` playfield edge is pushed out so a hull of `radiusFx`
 * clears that edge by 1 Fx (strictly outside); coordinates inside the playfield are returned unchanged.
 */
function clearPlayfieldEdgeFx(centerFx: number, radiusFx: number, extentFx: number): number {
  if (centerFx < 0) return minInt(centerFx, -radiusFx - 1);
  if (centerFx > extentFx) return maxInt(centerFx, extentFx + radiusFx + 1);
  return centerFx;
}

/**
 * Spawns the `spawnIndex`-th enemy of a wave event into a normal (non-boss) slot. `totalExpected` is the number
 * of members the wave's squadron will have registered once fully spawned (defaults to this event's `count`).
 * `allowOpenFormation` gates whether this dispatch is permitted to open a new formation tracker slot (true only for
 * the earliest scheduled dispatch across every active event sharing `ev.formationId`).
 */
export function spawnEnemyFromEvent(
  world: WorldState,
  ev: AnySpawnEventDef,
  spawnIndex: number,
  registry: ContentRegistry,
  totalExpected = ev.count,
  leadInTicks = 0,
  allowOpenFormation = spawnIndex === 0,
): void {
  const index = allocEnemy(world);
  if (index === -1) {
    // Pool exhausted: the squadron loses this member so its tracker can still resolve (never as a full wipe).
    if (ev.formationId !== undefined && ev.formationId > 0) {
      recordFormationSpawnDropped(world.timeline, ev.formationId, totalExpected, allowOpenFormation);
    }
    return;
  }
  const e = world.pools.enemies[index] as EnemySlot;
  placeSpawnedEnemy(world, e, ev, spawnIndex, registry);
  const x = e.x;
  const y = e.y;
  if (leadInTicks > 0) {
    // v0.8 R1 lead-in: start `leadInTicks` first steps back, fully off-screen (see `spawnLeadIn.ts`).
    pathEntryStep(e, world.timeline.scrollSpeedFx);
    e.leadInTicks = leadInTicks;
    e.leadInDxFx = ENTRY_STEP.dxFx;
    e.leadInDyFx = ENTRY_STEP.dyFx;
    e.x = x - leadInTicks * ENTRY_STEP.dxFx;
    e.y = y - leadInTicks * ENTRY_STEP.dyFx;
  }
  if (ev.formationId !== undefined && ev.formationId > 0) {
    e.formationId = registerFormationMember(world.timeline, ev.formationId, totalExpected, spawnIndex, allowOpenFormation) ? ev.formationId : 0;
    e.formationDrop = ev.formationBonusDrop ?? null;
  }
  if (ev.linkedTurrets !== undefined && ev.linkedTurrets.length > 0) {
    spawnLinkedTurrets(world, registry, e, ev.hpScaleBps, ev.linkedTurrets);
  }
  if (ev.isMiniBoss === true) {
    const warn = pushEvent(world.events, 'miniboss_warning', world.tick);
    if (warn !== null) {
      warn.xFx = x;
      warn.yFx = y;
      warn.kind = ev.enemyId;
    }
  }
}

/**
 * Initialises `e` as member `spawnIndex` of `ev` at its authored spawn point with its first-step velocity
 * (stats, position, path). Touches nothing but `e`, so the lead-in planner can run it on a scratch slot.
 */
function placeSpawnedEnemy(
  world: WorldState,
  e: EnemySlot,
  ev: AnySpawnEventDef,
  spawnIndex: number,
  registry: ContentRegistry,
): void {
  const def = registry.enemies[ev.enemyId];
  const spline = ev.path === 'spline' ? resolveSplinePath(registry, world.timeline.sectorId, ev.splineId ?? '') : undefined;
  e.enemyId = ev.enemyId;
  initEnemyStats(e, def, ev.hpScaleBps);
  if (ev.isMiniBoss === true) {
    // Elite 1.25x body; the shot radius keeps that floor but otherwise follows the (unscaled) sprite (v0.8 D5).
    e.bodyRadiusFx = scaleBps(def.hitboxRadiusFx, 12_500);
    e.radiusFx = maxInt(e.radiusFx, e.bodyRadiusFx);
    e.explosionSize = 'large';
  }
  let x = scaleBps(
    PLAYFIELD_W_FX,
    clampInt(ev.xFracBps + spawnIndex * ev.xStepBps, SPAWN_X_FRAC_MIN_BPS, SPAWN_X_FRAC_MAX_BPS),
  );
  // `0 - x` keeps +0 for ground spawns (unary minus on 0 yields -0).
  let y = 0 - ev.entryOffsetFx;
  // `xFracBps < 0` hands the spawn point to the path's authored start (e.g. ROM splines); `xStepBps` then staggers
  // the flock in Fx around it. Either axis may be authored alone. An authored start beyond a playfield edge is pushed
  // out until the whole body radius clears that edge by 1 Fx (zero pop-in: the 12-16 px library margins are narrower than
  // some hulls — torpedo bomber 13 px, slag minelayer 14 px, super bomber 24 px). On-screen starts are untouched.
  // v0.8 R2: edge clearance uses the body radius (`e.bodyRadiusFx`), keeping v0.7 spline trajectories intact while
  // spawn lead-in clears the whole drawn box.
  if (spline !== undefined && ev.xFracBps < 0) {
    if (spline.startXFx !== undefined) x = clearPlayfieldEdgeFx(spline.startXFx + spawnIndex * ev.xStepBps, e.bodyRadiusFx, PLAYFIELD_W_FX);
    if (spline.startYFx !== undefined) y = clearPlayfieldEdgeFx(spline.startYFx, e.bodyRadiusFx, PLAYFIELD_H_FX);
  }
  e.x = x;
  e.y = y;
  e.spawnX = x;
  e.spawnY = y;
  // Co-op-only escorts are pressure, never payout: 0 Score and 0 Capacitor.
  e.coopOnly = ev.coopOnly === true;
  e.isMiniBoss = ev.isMiniBoss === true;
  if (e.coopOnly) {
    e.scoreValue = 0;
    e.capacitorValue = 0;
  }
  if (ev.guaranteedDrop !== undefined) e.guaranteedDrop = ev.guaranteedDrop;
  e.path = ev.path;
  if (ev.path === 'spline') {
    e.splinePathKey = ev.splineId ?? '';
    applySplineStep(e, splineBaseSpeedFx(def), spline?.steps[0]);
  } else {
    initPathVelocity(e, def, ev.path);
  }
}

/** Scratch slot for the lead-in planner (never part of world state). */
const LEAD_IN_SCRATCH: EnemySlot = { ...ENEMY_DEFAULTS, attackTimers: [] };

interface LeadInPlan {
  readonly registry: ContentRegistry;
  readonly sectorId: CampaignSectorId;
  readonly scrollSpeedFx: number;
  readonly ticks: readonly number[];
}

/** Lead-in plans per spawn event: pure functions of content (event, registry, sector splines, segment scroll). */
const LEAD_IN_PLANS = new WeakMap<AnySpawnEventDef, LeadInPlan>();

/**
 * v0.8 R1: lead-in ticks for member `spawnIndex` of `ev` (0 when it needs none or its enemy has no v0.8 art
 * extents). Only depends on content and the segment's constant scroll speed, so it is cached per event.
 * Exported read-only for harnesses that jump `segmentTick` straight to an authored spawn (the dispatch tick is
 * `atTick − min(spawnLeadIn, atTick)`).
 */
export function spawnLeadIn(world: WorldState, ev: AnySpawnEventDef, spawnIndex: number, registry: ContentRegistry): number {
  const t = world.timeline;
  let plan = LEAD_IN_PLANS.get(ev);
  if (plan === undefined || plan.registry !== registry || plan.sectorId !== t.sectorId || plan.scrollSpeedFx !== t.scrollSpeedFx) {
    const def = registry.enemies[ev.enemyId];
    const ticks: number[] = [];
    for (let i = 0; i < ev.count; i++) {
      if (def.visHalfWFx === undefined || def.visHalfHFx === undefined) {
        ticks.push(0);
        continue;
      }
      const e = LEAD_IN_SCRATCH;
      placeSpawnedEnemy(world, e, ev, i, registry);
      pathEntryStep(e, t.scrollSpeedFx);
      ticks.push(spawnLeadInTicks(e.x, e.y, ENTRY_STEP.dxFx, ENTRY_STEP.dyFx, def.visHalfWFx, def.visHalfHFx));
    }
    plan = { registry, sectorId: t.sectorId, scrollSpeedFx: t.scrollSpeedFx, ticks };
    LEAD_IN_PLANS.set(ev, plan);
  }
  return plan.ticks[spawnIndex] ?? 0;
}

/** Welds one destructible `enemy_heavy_turret` pod per mount onto `parent`; each tracks the hull until it dies. */
function spawnLinkedTurrets(
  world: WorldState,
  registry: ContentRegistry,
  parent: EnemySlot,
  hpScaleBps: number,
  mounts: readonly LinkedTurretMountDef[],
): void {
  const def = registry.enemies[LINKED_TURRET_ENEMY_ID];
  for (const mount of mounts) {
    const index = allocEnemy(world);
    if (index === -1) return;
    const turret = world.pools.enemies[index] as EnemySlot;
    turret.enemyId = LINKED_TURRET_ENEMY_ID;
    initEnemyStats(turret, def, mount.hpScaleBps ?? hpScaleBps);
    turret.layer = parent.layer;
    turret.path = parent.path;
    // A co-op-only hull's pods are pressure too: zero Score / Capacitor, never a payout.
    turret.coopOnly = parent.coopOnly;
    if (turret.coopOnly) {
      turret.scoreValue = 0;
      turret.capacitorValue = 0;
    }
    turret.parentEnemyUid = parent.uid;
    turret.mountOffsetXFx = mount.offsetXFx;
    turret.mountOffsetYFx = mount.offsetYFx;
    turret.x = parent.x + mount.offsetXFx;
    turret.y = parent.y + mount.offsetYFx;
    turret.spawnX = parent.spawnX + mount.offsetXFx;
    turret.spawnY = parent.spawnY + mount.offsetYFx;
    turret.vx = parent.vx;
    turret.vy = parent.vy;
    // Welded through the hull's lead-in: the pod waits (no age, no fire) until the hull reaches its spawn point.
    turret.leadInTicks = parent.leadInTicks;
  }
}

function eventActiveInWorld(ev: { readonly coopOnly?: boolean; readonly minThreatRank?: number }, coop: boolean, threatRank: number): boolean {
  if (!coop && ev.coopOnly === true) return false;
  if (ev.minThreatRank !== undefined && threatRank < ev.minThreatRank) return false;
  return true;
}

/**
 * True iff `(targetEvIdx, targetMemberIdx)` is the earliest scheduled dispatch across all active tick-anchored
 * events sharing its `formationId` (ordered by `(dispatchTick, evIdx, memberIdx)` after lead-in shift).
 */
function isFirstTickFormationDispatch(
  world: WorldState,
  events: readonly SpawnEventDef[],
  targetEvIdx: number,
  targetMemberIdx: number,
  targetDispatchTick: number,
  coop: boolean,
  threatRank: number,
  registry: ContentRegistry,
): boolean {
  const formationId = (events[targetEvIdx] as SpawnEventDef).formationId;
  if (formationId === undefined || formationId <= 0) return false;
  for (let evIdx = 0; evIdx < events.length; evIdx++) {
    const candidate = events[evIdx] as SpawnEventDef;
    if (candidate.formationId !== formationId || !eventActiveInWorld(candidate, coop, threatRank)) continue;
    for (let i = 0; i < candidate.count; i++) {
      const at = candidate.atTick + i * candidate.spacingTicks;
      const leadIn = at < 0 ? 0 : minInt(spawnLeadIn(world, candidate, i, registry), at);
      const dispatchTick = at - leadIn;
      if (dispatchTick < 0) continue;
      if (
        dispatchTick < targetDispatchTick ||
        (dispatchTick === targetDispatchTick && (evIdx < targetEvIdx || (evIdx === targetEvIdx && i < targetMemberIdx)))
      ) {
        return false;
      }
    }
  }
  return true;
}

/**
 * True iff `(targetEvIdx, targetMemberIdx)` is the earliest scheduled dispatch across all active scroll-anchored
 * events sharing its `formationId` (ordered by `(scrollTick, evIdx, memberIdx)` after lead-in shift).
 */
function isFirstScrollFormationDispatch(
  world: WorldState,
  seg: Extract<SegmentDef, { kind: 'scroll_map' }>,
  targetEvIdx: number,
  targetMemberIdx: number,
  targetScrollTick: number,
  coop: boolean,
  threatRank: number,
  registry: ContentRegistry,
): boolean {
  const formationId = (seg.events[targetEvIdx] as ScrollSpawnEventDef).formationId;
  if (formationId === undefined || formationId <= 0) return false;
  const speed = seg.scrollSpeedFx;
  for (let evIdx = 0; evIdx < seg.events.length; evIdx++) {
    const candidate = seg.events[evIdx] as ScrollSpawnEventDef;
    if (candidate.formationId !== formationId || !eventActiveInWorld(candidate, coop, threatRank)) continue;
    for (let i = 0; i < candidate.count; i++) {
      const authoredScrollFx = candidate.atScrollPx * FX_SCALE + i * candidate.spacingTicks * speed;
      const leadIn = authoredScrollFx < 0 ? 0 : minInt(spawnLeadIn(world, candidate, i, registry), divTrunc(authoredScrollFx, speed));
      const atScrollFx = authoredScrollFx - leadIn * speed;
      if (atScrollFx < 0) continue;
      const scrollTick = divFloor(atScrollFx, speed);
      if (
        scrollTick < targetScrollTick ||
        (scrollTick === targetScrollTick && (evIdx < targetEvIdx || (evIdx === targetEvIdx && i < targetMemberIdx)))
      ) {
        return false;
      }
    }
  }
  return true;
}

/** Dispatches every spawn of `events` whose expanded tick equals the current segment tick. */
function dispatchSpawnEvents(world: WorldState, events: readonly SpawnEventDef[], registry: ContentRegistry): void {
  const tick = world.timeline.segmentTick;
  const coop = world.mode === 'coop';
  const threatRank = world.rules.threatRank;
  for (let evIdx = 0; evIdx < events.length; evIdx++) {
    const ev = events[evIdx] as SpawnEventDef;
    if (!eventActiveInWorld(ev, coop, threatRank)) continue;
    for (let i = 0; i < ev.count; i++) {
      // v0.8 R1: a member with a lead-in is dispatched that many ticks early (never before the segment starts).
      const at = ev.atTick + i * ev.spacingTicks;
      const leadIn = at < 0 ? 0 : minInt(spawnLeadIn(world, ev, i, registry), at);
      if (tick !== at - leadIn) continue;
      const totalExpected = formationSegmentTotal(events, ev, coop, threatRank);
      const allowOpen = isFirstTickFormationDispatch(world, events, evIdx, i, tick, coop, threatRank, registry);
      spawnEnemyFromEvent(world, ev, i, registry, totalExpected, leadIn, allowOpen);
    }
  }
}

/** Last tick on which `events` spawns anything in the current mode; -1 when nothing spawns. */
function lastSpawnTick(events: readonly SpawnEventDef[], coop: boolean, threatRank: number): number {
  let last = -1;
  for (const ev of events) {
    if (!eventActiveInWorld(ev, coop, threatRank)) continue;
    const end = ev.atTick + (ev.count - 1) * ev.spacingTicks;
    if (end > last) last = end;
  }
  return last;
}

function countAirEnemies(world: WorldState): number {
  let count = 0;
  for (const e of world.pools.enemies) {
    if (e.active && e.bossPartId === null && e.layer === 'air') count += 1;
  }
  return count;
}

function stepFixedSetPiece(
  world: WorldState,
  seg: Extract<SegmentDef, { kind: 'fixed_set_piece' }>,
  registry: ContentRegistry,
): void {
  const t = world.timeline;
  t.scrollSpeedFx = seg.scrollSpeedFx;
  t.totalScrollPxFx += seg.scrollSpeedFx;
  dispatchSpawnEvents(world, seg.events, registry);
  t.segmentTick += 1;
  if (t.segmentTick >= seg.durationTicks) enterSegment(world, registry, t.segmentIndex + 1);
}

/**
 * Scroll-Y-anchored map segment: every wave fires on the exact tick its authored scroll distance is reached
 * (stateless uniform half-open window `prev <= at < next`, so restores and replays can never re-fire or skip a
 * wave, and an `atScrollPx: 0` anchor trails its spaced members by exactly `spacingTicks` ticks), and the
 * segment hands over to the next one once the map has fully scrolled through.
 */
function hasActiveMiniBoss(world: WorldState): boolean {
  for (const e of world.pools.enemies) {
    if (e.active && e.bossPartId === null && e.isMiniBoss) return true;
  }
  return false;
}

function stepScrollMap(
  world: WorldState,
  seg: Extract<SegmentDef, { kind: 'scroll_map' }>,
  registry: ContentRegistry,
): void {
  const t = world.timeline;
  // A map with nothing to scroll (or no scroll speed) hands over at once, before any wave can spawn into it.
  if (seg.totalScrollPx <= 0 || seg.scrollSpeedFx <= 0) {
    enterSegment(world, registry, t.segmentIndex + 1);
    return;
  }
  const totalScrollFx = seg.totalScrollPx * FX_SCALE;
  // On no-end-boss stages (e.g. Classic Stage 1 with 2 mini-bosses), hold cleanly at the map finish
  // until any surviving mini-boss is destroyed (or the safety cap expires).
  if (t.segmentScrollPxFx >= totalScrollFx) {
    t.scrollSpeedFx = 0;
    t.segmentTick += 1;
    t.noBossMiniBossWaitTicks += 1;
    if (!hasActiveMiniBoss(world) || t.noBossMiniBossWaitTicks >= NO_BOSS_MINIBOSS_WAIT_CAP_TICKS) {
      enterSegment(world, registry, t.segmentIndex + 1);
    }
    return;
  }
  const prevScrollFx = t.segmentScrollPxFx;
  t.scrollSpeedFx = seg.scrollSpeedFx;
  const nextScrollFx = prevScrollFx + seg.scrollSpeedFx;
  t.segmentScrollPxFx = nextScrollFx;
  t.totalScrollPxFx += seg.scrollSpeedFx;
  const coop = world.mode === 'coop';
  const threatRank = world.rules.threatRank;
  for (let evIdx = 0; evIdx < seg.events.length; evIdx++) {
    const ev = seg.events[evIdx] as ScrollSpawnEventDef;
    if (!eventActiveInWorld(ev, coop, threatRank)) continue;
    for (let i = 0; i < ev.count; i++) {
      // Members of one wave trail each other by `spacingTicks` worth of scroll behind the anchor.
      const authoredScrollFx = ev.atScrollPx * FX_SCALE + i * ev.spacingTicks * seg.scrollSpeedFx;
      // v0.8 R1: a lead-in moves the trigger back by that many ticks of scroll (never before the map starts).
      const leadIn = authoredScrollFx < 0 ? 0 : minInt(spawnLeadIn(world, ev, i, registry), divTrunc(authoredScrollFx, seg.scrollSpeedFx));
      const atScrollFx = authoredScrollFx - leadIn * seg.scrollSpeedFx;
      if (!(prevScrollFx <= atScrollFx && atScrollFx < nextScrollFx)) continue;
      const totalExpected = formationSegmentTotal(seg.events, ev, coop, threatRank);
      const allowOpen = isFirstScrollFormationDispatch(world, seg, evIdx, i, divFloor(atScrollFx, seg.scrollSpeedFx), coop, threatRank, registry);
      spawnEnemyFromEvent(world, ev, i, registry, totalExpected, leadIn, allowOpen);
      t.scrollSpawnCursor += 1;
    }
  }
  t.segmentTick += 1;
  if (t.segmentScrollPxFx >= totalScrollFx) {
    const sectorDef = resolveSectorDef(registry, t.sectorId);
    const isFinalNoBossSegment =
      sectorDef.bossId === null && t.segmentIndex + 1 >= sectorDef.segments.length;
    if (isFinalNoBossSegment && hasActiveMiniBoss(world)) {
      t.scrollSpeedFx = 0;
      t.noBossMiniBossWaitTicks = 0;
    } else {
      enterSegment(world, registry, t.segmentIndex + 1);
    }
  }
}

function stepElasticTransit(
  world: WorldState,
  seg: Extract<SegmentDef, { kind: 'elastic_transit' }>,
  registry: ContentRegistry,
): void {
  const t = world.timeline;
  if (t.elasticWaitingForSeam) {
    t.scrollSpeedFx = minInt(seg.maxScrollSpeedFx, t.scrollSpeedFx + seg.scrollRampFxPerTick);
    t.totalScrollPxFx += t.scrollSpeedFx;
    // `>=` on purpose: the ramp overshoots the seam between ticks; the remainder carries over.
    if (t.totalScrollPxFx >= t.elasticSeamTargetFx) enterSegment(world, registry, t.segmentIndex + 1);
    return;
  }
  t.scrollSpeedFx = seg.baseScrollSpeedFx;
  t.totalScrollPxFx += t.scrollSpeedFx;
  const isFinal = t.elasticSubWaveIndex >= seg.fillerSubWaves.length;
  const subWave = subWaveAt(seg, t.elasticSubWaveIndex);
  const variant = subWave.variants[t.elasticVariantIndex] as ElasticVariantDef;
  dispatchSpawnEvents(world, variant.events, registry);
  const lastTick = lastSpawnTick(variant.events, world.mode === 'coop', world.rules.threatRank);
  const timeout = isFinal ? ELASTIC_FINAL_TIMEOUT_TICKS : ELASTIC_FILLER_TIMEOUT_TICKS;
  const cleared = t.segmentTick > lastTick && (countAirEnemies(world) === 0 || t.segmentTick >= lastTick + timeout);
  if (!cleared) {
    t.segmentTick += 1;
    return;
  }
  if (!isFinal) {
    t.elasticSubWaveIndex += 1;
    t.segmentTick = 0;
    t.elasticVariantIndex = pickVariantIndex(world, subWaveAt(seg, t.elasticSubWaveIndex), t.elasticSubWaveIndex);
    return;
  }
  t.elasticWaitingForSeam = true;
  t.elasticSubWaveCleared = true;
  // Strictly the next seam ahead of the current scroll position (never the one underfoot).
  t.elasticSeamTargetFx = (divFloor(t.totalScrollPxFx, seg.seamTileHeightFx) + 1) * seg.seamTileHeightFx;
}

function stepBoss(world: WorldState, seg: Extract<SegmentDef, { kind: 'boss' }>, registry: ContentRegistry): BossId | null {
  const t = world.timeline;
  const boss = world.boss;
  t.isBossSegment = true;
  t.scrollSpeedFx = SCROLL_BASE_FX;
  t.totalScrollPxFx += SCROLL_BASE_FX;
  if (t.segmentTick === 0) pushEvent(world.events, 'boss_warning', world.tick);
  t.segmentTick += 1;
  if (t.segmentTick === 1 && !boss.active && !boss.defeated && !boss.timedOut) return seg.bossId;
  // The boss system owns the fight; the segment ends once a resolved boss has left the field.
  if ((boss.defeated || boss.timedOut) && !boss.active) enterSegment(world, registry, t.segmentIndex + 1);
  return null;
}

export function stepTimeline(world: WorldState, registry: ContentRegistry): TimelineStepResult {
  // The last slide reaches the spawn point one tick before entry. Arm hulls and mounts
  // together before this tick's targeting, just like an event with no lead-in.
  for (const e of world.pools.enemies) {
    if (e.active && e.leadInTicks === 1 && e.x === e.spawnX && e.y === e.spawnY) e.leadInTicks = 0;
  }
  const t = world.timeline;
  const sectorDef = resolveSectorDef(registry, t.sectorId);
  if (t.sectorClearGraceTicks > 0) {
    // Emit `victory_flyoff` at exact tick 40 remaining (age 140 of 180) during genuine victory dance
    // (both boss defeats and no-end-boss stages like Classic Stage 1).
    if (
      t.sectorClearGraceTicks === 40 &&
      t.sectorClearInvuln &&
      !world.boss.timedOut &&
      (world.boss.defeated || world.boss.bossId === null)
    ) {
      pushEvent(world.events, 'victory_flyoff', world.tick);
    }
    t.sectorClearGraceTicks -= 1;
    return t.sectorClearGraceTicks === 0 ? TIMELINE_RESULT_FINISHED : TIMELINE_RESULT_IDLE;
  }
  const seg: SegmentDef | undefined = sectorDef.segments[t.segmentIndex];
  if (seg === undefined) {
    t.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;
    t.sectorClearInvuln = true;
    // On no-end-boss stages (e.g. Classic Stage 1), freeze terrain scroll speed and cancel any stray enemy bullets cleanly as Stage Clear starts.
    if (sectorDef.bossId === null) {
      t.scrollSpeedFx = 0;
      const bullets = world.pools.enemyBullets;
      for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) freeSlot(bullets, i);
      // As on a boss defeat, a pilot frozen in the deathbomb window flies the clear instead of dying after it.
      for (const p of world.players) {
        if (p.status !== 'PendingDeathbomb') continue;
        p.status = 'Alive';
        p.deathbombWindowTicks = 0;
        p.iFrames = maxInt(p.iFrames, RESPAWN_IFRAMES_TICKS);
        // The death is forgiven, the hit is not.
        t.sectorNoHitValid = false;
      }
    }
    pushEvent(world.events, 'sector_cleared', world.tick);
    return TIMELINE_RESULT_IDLE;
  }
  // Emit `sector_start` strictly once per eligible sector start (campaign / drop-in seg 0 tick 0; never in boss practice).
  const isFirstTakeoffTick = t.takeoffTotalTicks > 0 && t.takeoffTicksRemaining === t.takeoffTotalTicks;
  const isFirstNormalTick = t.takeoffTotalTicks === 0 && t.segmentTick === 0;
  if (
    t.segmentIndex === 0 &&
    t.elasticSubWaveIndex === 0 &&
    !t.isBossSegment &&
    seg.kind !== 'boss' &&
    world.rules.runKind !== 'boss_practice' &&
    (isFirstTakeoffTick || isFirstNormalTick)
  ) {
    const startEv = pushEvent(world.events, 'sector_start', world.tick);
    if (startEv !== null) {
      startEv.kind = t.sectorId;
      startEv.value = t.sectorIndex;
    }
  }
  // Deterministic runway takeoff sequence (e.g. Classic Stage 1 rollout from under blast wall).
  if (t.takeoffTicksRemaining > 0) {
    const intro = sectorDef.takeoffIntro;
    const elapsed = t.takeoffTotalTicks - t.takeoffTicksRemaining;
    t.takeoffTicksRemaining -= 1;
    if (intro !== undefined) {
      const nextElapsed = elapsed + 1;
      const climbSpan = maxInt(1, intro.liftoffEndTick);
      const progress = minInt(nextElapsed, climbSpan);
      const targetYFx = intro.startYFx + divTrunc((intro.endYFx - intro.startYFx) * progress, climbSpan);
      for (const p of world.players) {
        if (!p.active || p.status !== 'Alive') continue;
        p.y = targetYFx;
        p.iFrames = maxInt(p.iFrames, 2);
      }
      if (elapsed < intro.scrollStartTick) {
        t.scrollSpeedFx = 0;
        return TIMELINE_RESULT_IDLE;
      }
      // On tick-anchored `fixed_set_piece` sectors (e.g. Core S1 Emerald Foothills airbase takeoff),
      // scroll the runway smoothly beneath the climbing plane during ticks `scrollStartTick..totalTicks-1`
      // without advancing `seg0`'s combat spawns until takeoff control handoff completes.
      if (seg.kind === 'fixed_set_piece') {
        t.scrollSpeedFx = seg.scrollSpeedFx;
        t.totalScrollPxFx += seg.scrollSpeedFx;
        return TIMELINE_RESULT_IDLE;
      }
    }
  }
  switch (seg.kind) {
    case 'fixed_set_piece':
      stepFixedSetPiece(world, seg, registry);
      break;
    case 'elastic_transit':
      stepElasticTransit(world, seg, registry);
      break;
    case 'scroll_map':
      stepScrollMap(world, seg, registry);
      break;
    case 'boss': {
      const bossId = stepBoss(world, seg, registry);
      return bossId === null ? TIMELINE_RESULT_IDLE : { shouldSpawnBoss: bossId, sectorFinished: false };
    }
  }
  return TIMELINE_RESULT_IDLE;
}
