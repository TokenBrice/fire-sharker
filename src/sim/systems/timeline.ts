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
  ContentRegistry,
  ElasticSubWaveDef,
  ElasticTransitSegmentDef,
  ElasticVariantDef,
  EnemyDef,
  EnemyPathKind,
  SectorId,
  SegmentDef,
  SpawnEventDef,
} from '@content/types';
import { PLAYFIELD_W_FX, SCROLL_BASE_FX, SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import { FX_INV_SQRT2, clampInt, divFloor, divTrunc, fxMul, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { hash32 } from '@sim/math/rng';
import { pushEvent } from '../state/events';
import { allocEnemy, type EnemySlot } from '../state/pools';
import type { WorldState } from '../state/world';
import { applyMirrorStartBonuses, ensureDropInDraftsStarted, mirrorHasVanguardDrop } from './progression';

/** Filler sub-waves give up waiting for stragglers this long after their last spawn. */
const ELASTIC_FILLER_TIMEOUT_TICKS = 240;
/** The final sub-wave waits longer so slow hoverers are given a fair chance to leave. */
const ELASTIC_FINAL_TIMEOUT_TICKS = 360;
const SPAWN_X_FRAC_MIN_BPS = 500;
const SPAWN_X_FRAC_MAX_BPS = 9_500;

export interface TimelineStepResult {
  shouldSpawnBoss: BossId | null;
  sectorFinished: boolean;
}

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
  t.segmentIndex = index;
  t.segmentTick = 0;
  t.elasticSubWaveIndex = 0;
  t.elasticSubWaveCleared = false;
  t.elasticWaitingForSeam = false;
  t.elasticSeamTargetFx = 0;
  t.elasticVariantIndex = 0;
  t.isBossSegment = false;
  const seg: SegmentDef | undefined = registry.sectors[t.sectorId].segments[index];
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
    case 'boss':
      t.scrollSpeedFx = SCROLL_BASE_FX;
      t.isBossSegment = true;
      break;
  }
}

/** Initializes the timeline at `startSegmentIndex` (default 0) of `sectorId`. */
export function initSectorTimeline(
  world: WorldState,
  sectorId: SectorId,
  sectorIndex: number,
  registry: ContentRegistry,
  startSegmentIndex = 0,
): void {
  const t = world.timeline;
  const segments = registry.sectors[sectorId].segments;
  const clampedStart = segments.length > 0 ? clampInt(startSegmentIndex, 0, segments.length - 1) : 0;
  t.sectorId = sectorId;
  t.sectorIndex = sectorIndex;
  t.spawnCursor = 0;
  t.sectorClearGraceTicks = 0;
  t.sectorClearInvuln = false;
  t.sectorNoHitValid = true;
  enterSegment(world, registry, clampedStart);

  // Apply Mirror start-of-sortie bonuses (reserve lives, shared rerolls) once at tick 0.
  if (world.tick === 0) {
    applyMirrorStartBonuses(world);
    const hasInitialQueue = (world.rules.initialDraftQueue?.length ?? 0) > 0;
    const hasVanguard = world.rules.kind === 'campaign' && clampedStart === 0 && !t.isBossSegment && mirrorHasVanguardDrop(world);
    if (hasInitialQueue || hasVanguard) {
      ensureDropInDraftsStarted(world, registry);
    } else if (world.rules.kind === 'drop_in') {
      if (clampedStart === 0 && !t.isBossSegment) {
        ensureDropInDraftsStarted(world, registry);
      } else {
        world.retrofitOffer.active = false;
        world.retrofitOffer.draftTotal = 0;
        world.retrofitOffer.pendingDrafts = 0;
        if (world.phase === 'RetrofitOffer') world.phase = 'Playing';
      }
    }
  }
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

/** Spawns the `spawnIndex`-th enemy of a wave event into a normal (non-boss) slot. */
export function spawnEnemyFromEvent(
  world: WorldState,
  ev: SpawnEventDef,
  spawnIndex: number,
  registry: ContentRegistry,
): void {
  const def = registry.enemies[ev.enemyId];
  const index = allocEnemy(world);
  if (index === -1) return;
  const e = world.pools.enemies[index] as EnemySlot;
  const x = scaleBps(
    PLAYFIELD_W_FX,
    clampInt(ev.xFracBps + spawnIndex * ev.xStepBps, SPAWN_X_FRAC_MIN_BPS, SPAWN_X_FRAC_MAX_BPS),
  );
  // `0 - x` keeps +0 for ground spawns (unary minus on 0 yields -0).
  const y = 0 - ev.entryOffsetFx;
  const hpSub = scaleBps(def.maxHpSub, ev.hpScaleBps);
  e.enemyId = ev.enemyId;
  e.layer = def.layer;
  e.x = x;
  e.y = y;
  e.spawnX = x;
  e.spawnY = y;
  e.hpSub = hpSub;
  e.maxHpSub = hpSub;
  e.armorBps = def.armorBps;
  e.radiusFx = ev.isMiniBoss === true ? scaleBps(def.hitboxRadiusFx, 12_500) : def.hitboxRadiusFx;
  e.contactDamageSub = def.contactDamageSub;
  // Co-op-only escorts are pressure, never payout: 0 Salvage and 0 Capacitor.
  e.coopOnly = ev.coopOnly === true;
  e.isMiniBoss = ev.isMiniBoss === true;
  e.salvageValue = e.coopOnly ? 0 : def.salvageValue;
  e.capacitorValue = e.coopOnly ? 0 : def.capacitorValue;
  e.score = def.score;
  e.explosionSize = ev.isMiniBoss === true ? 'large' : def.explosionSize;
  e.path = ev.path;
  e.guaranteedDrop = ev.guaranteedDrop ?? def.guaranteedDrop ?? null;
  e.medalCount = def.medalCount ?? 0;
  e.attackTimers.length = 0;
  for (const attack of def.attacks) e.attackTimers.push(attack.firstShotDelayTicks);
  initEnemyShutter(e, def);
  initPathVelocity(e, def, ev.path);
  if (ev.isMiniBoss === true) {
    const warn = pushEvent(world.events, 'miniboss_warning', world.tick);
    if (warn !== null) {
      warn.xFx = x;
      warn.yFx = y;
      warn.kind = ev.enemyId;
    }
  }
}

function eventActiveInWorld(ev: SpawnEventDef, coop: boolean, threatRank: number): boolean {
  if (!coop && ev.coopOnly === true) return false;
  if (ev.minThreatRank !== undefined && threatRank < ev.minThreatRank) return false;
  return true;
}

/** Dispatches every spawn of `events` whose expanded tick equals the current segment tick. */
function dispatchSpawnEvents(world: WorldState, events: readonly SpawnEventDef[], registry: ContentRegistry): void {
  const tick = world.timeline.segmentTick;
  const coop = world.mode === 'coop';
  const threatRank = world.rules.threatRank;
  for (const ev of events) {
    if (!eventActiveInWorld(ev, coop, threatRank)) continue;
    for (let i = 0; i < ev.count; i++) {
      if (tick === ev.atTick + i * ev.spacingTicks) spawnEnemyFromEvent(world, ev, i, registry);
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
  const t = world.timeline;
  if (t.sectorClearGraceTicks > 0) {
    // Emit `victory_flyoff` at exact tick 40 remaining (age 140 of 180) during genuine boss victory dance.
    if (
      t.sectorClearGraceTicks === 40 &&
      t.sectorClearInvuln &&
      world.boss.defeated &&
      !world.boss.timedOut
    ) {
      pushEvent(world.events, 'victory_flyoff', world.tick);
    }
    t.sectorClearGraceTicks -= 1;
    return { shouldSpawnBoss: null, sectorFinished: t.sectorClearGraceTicks === 0 };
  }
  const seg: SegmentDef | undefined = registry.sectors[t.sectorId].segments[t.segmentIndex];
  if (seg === undefined) {
    t.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;
    t.sectorClearInvuln = true;
    pushEvent(world.events, 'sector_cleared', world.tick);
    return { shouldSpawnBoss: null, sectorFinished: false };
  }
  // Emit `sector_start` strictly once per eligible sector start (campaign / drop-in seg 0 tick 1; never in boss practice).
  if (
    t.segmentIndex === 0 &&
    t.segmentTick === 0 &&
    t.elasticSubWaveIndex === 0 &&
    !t.isBossSegment &&
    seg.kind !== 'boss' &&
    world.rules.kind !== 'boss_practice'
  ) {
    const startEv = pushEvent(world.events, 'sector_start', world.tick);
    if (startEv !== null) {
      startEv.kind = t.sectorId;
      startEv.value = t.sectorIndex;
    }
  }
  switch (seg.kind) {
    case 'fixed_set_piece':
      stepFixedSetPiece(world, seg, registry);
      break;
    case 'elastic_transit':
      stepElasticTransit(world, seg, registry);
      break;
    case 'boss':
      return { shouldSpawnBoss: stepBoss(world, seg, registry), sectorFinished: false };
  }
  return { shouldSpawnBoss: null, sectorFinished: false };
}
