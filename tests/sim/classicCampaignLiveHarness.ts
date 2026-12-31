/**
 * Fire Sharker v0.7 — Wave 3.2C built-in Classic 10-Stage Campaign live simulation gates.
 *
 * Zero ROM plumbing: every gate flies the hand-authored campaign that ships inside
 * `CONTENT_REGISTRY.classicSectors` / `CONTENT_REGISTRY.classicSectorOrder` (`@content/classic`) through the real
 * `stepWorld`, piloted by the deterministic pure-integer `baseline` Campaign AI bot as a zero-unlock Starter MK-I
 * (Lv 1 weapon-bound plane, no Overhauls, no Modules). Every post-stage Refit Bay is auto-resolved by the
 * deterministic bot picker (`pickRefitOfferForBot`) with each `DraftCommand` recorded, and every recorded
 * `ReplayFileV4` re-verifies bit-identically through BOTH the JSON and the `FSHK` binary codec. A per-tick live
 * observer re-verifies every spawn against the landmark tilemap and every linked turret pod against its parent
 * hull on every tick of every flight.
 *
 *  (a) Stage 1 (`COASTAL AIRFIELD`) Lv 1 Spread playtest: clears Stage 1 (no end boss, 2 mini-bosses) with zero
 *      timeouts, <= 2 deaths, >= 60% stage kills, <= 60 peak stage bullets, zero NaN / out-of-envelope
 *      coordinates, a mid-stage clone / serialize / deserialize / hash round-trip, and bit-identical replay
 *      determinism across 2 independent runs.
 *  (b) Full 10-Stage arc (`classic_s1 -> ... -> classic_s10 -> Victory`) across ALL 6 WEAPON-BOUND PLANES: every
 *      plane clears all 10 stages & all 9 unique bosses into `Victory` + `trueClear` with ZERO boss timeouts,
 *      all 9 Classic Refit Bays auto-resolved, pure Score banked at every sector hand-over, and bit-identical
 *      replay determinism (JSON + FSHK + `verifyReplay`) on `wpn_spread`, `wpn_seeker` & `wpn_beam`.
 *  (c) All-10-Stage Live Tilemap Alignment & Smoke Gate: 300 ticks of every Classic stage with zero NaN, every
 *      live ground spawn sitting on its authored landmark tile (WATER for sea hulls, BRIDGE for destructible
 *      bridges, solid land `>= 2` for vehicles / bunkers / hangars / depots) and every linked multi-turret pod
 *      welded to its parent hull.
 */
import { describe, expect, it } from 'vitest';
import {
  CLASSIC_SECTOR_ORDER,
  CLASSIC_STAGE_META,
  classicTileAtScroll,
  isClassicSolidLandTile,
  isClassicWaterTile,
} from '@content/classic';
import { ENEMIES } from '@content/enemies';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { DraftCommand } from '@content/v07SimTypes';
import { isClassicSectorId, type BossId, type ClassicSectorId, type WeaponId } from '@content/types';
import { BOSS_RESERVED_SLOTS, FX_SCALE, MAX_WEAPON_LEVEL, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { divTrunc } from '@sim/math/fixed';
import { ReplayRecorder, buildWorldFromLaunchSpec, replayHeaderFromLaunchSpec, type ReplayFileV4 } from '@sim/replay';
import { stepWorld } from '@sim/step';
import type { EnemySlot } from '@sim/state/pools';
import { computeStateHash, serializeWorldState, type SerializedWorldState, type WorldState } from '@sim/state/world';
import { popcount } from './bots/botMath';
import { campaignBotInput, pickRefitOfferForBot } from './bots/campaignBots';
import { expectReplayRoundTrips } from './helpers/replayVerify';
import { createV07WorldInit, launchSpecFromWorldInit } from './helpers/worldInit';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const LAST_SECTOR_INDEX = CLASSIC_SECTOR_ORDER.length - 1;
const RUN_SEED = 20261207;
export const STAGE1_WEAPON: WeaponId = 'wpn_spread';
const CAMPAIGN_MAX_TICKS = 120_000;
export const SMOKE_TICKS = 300;
const SMOKE_LINKED_WELD_TICKS = 120;
const SMOKE_MAX_TICKS = 4_000;
const REPLAY_WEAPONS: readonly WeaponId[] = ['wpn_spread', 'wpn_seeker', 'wpn_beam'];
/** Canonical boss arc: Stage 1 has 2 mini-bosses & NO end boss (`null`); Stages 2–10 each field a unique Classic boss. */
const EXPECTED_BOSS_IDS: readonly (BossId | null)[] = CLASSIC_STAGE_META.map((meta) => meta.bossId);
const UNIQUE_BOSS_IDS: readonly BossId[] = [
  ...new Set(EXPECTED_BOSS_IDS.filter((id): id is BossId => id !== null)),
].sort();
/** Classic cadence: one post-stage Refit Bay after each of C1–C9 (C10 goes straight to Victory). */
const CLASSIC_REFIT_PAUSES = 9;
const BRIDGE_TILE = 7;
/** Wide hulls whose +/-1 column footprint must also sit on the authored surface. */
const WIDE_HULL_IDS: ReadonlySet<string> = new Set([
  'enemy_heavy_landship',
  'enemy_heavy_cruiser',
  'enemy_destructible_hangar',
  'enemy_destructible_bridge',
  'enemy_classic_heavy_tank',
]);
/** Turret-linked heavy vehicles: each welds exactly two `enemy_heavy_turret` pods. */
const LINKED_HULL_IDS: ReadonlySet<string> = new Set(['enemy_heavy_landship', 'enemy_heavy_cruiser']);
/** Deep life reserve for survey-only flights (smoke gate); live playtests fly on stock lives. */
const SURVEY_LIVES = 999;
/** Generous hull envelope: authored off-screen spline entries plus cull margins. */
const COORD_LIMIT_X_FX = PLAYFIELD_W_FX + 256 * FX_SCALE;
const COORD_LIMIT_Y_FX = PLAYFIELD_H_FX + 256 * FX_SCALE;

/** Freezes the solo Starter MK-I `LaunchRunSpecV4` for `sectorIndex` of the built-in Classic campaign. */
function classicLaunchSpec(sectorIndex: number, weaponId: WeaponId, maxSectorIndex: number): ReturnType<typeof launchSpecFromWorldInit> {
  const sectorId = CLASSIC_SECTOR_ORDER[sectorIndex]!;
  return launchSpecFromWorldInit(
    createV07WorldInit({
      seed: RUN_SEED,
      sectorId,
      weapons: [weaponId, null],
      startWeaponLevel: 1,
      maxSectorIndex,
      rules: { maxWeaponLevel: MAX_WEAPON_LEVEL },
    }),
  );
}

/** Launches `sectorIndex` as a zero-unlock Starter MK-I solo run on the built-in Classic registry (same launch path as a recorded flight). */
function launchClassicWorld(sectorIndex: number, weaponId: WeaponId, maxSectorIndex: number, lives?: number): WorldState {
  const world = buildWorldFromLaunchSpec(classicLaunchSpec(sectorIndex, weaponId, maxSectorIndex), CONTENT_REGISTRY, CONTENT_HASH);
  if (lives !== undefined) world.players[0].lives = lives;
  return world;
}

/** Starter MK-I pilot: the pure-integer `baseline` Campaign AI bot (fires, evades, intercepts power drops). */
function pilotInput(world: WorldState): number {
  return campaignBotInput('baseline', world, 0);
}

function classicSectorOf(world: WorldState): ClassicSectorId {
  const sectorId = world.timeline.sectorId;
  if (!isClassicSectorId(sectorId)) {
    throw new Error(`Classic campaign left the 10-stage overlay into ${sectorId} at tick ${world.tick}`);
  }
  return sectorId;
}

function countActiveEnemyBullets(world: WorldState): number {
  let active = 0;
  for (const bullet of world.pools.enemyBullets) if (bullet.active) active += 1;
  return active;
}

/** Fresh phase read (the step pipeline mutates `phase` in place, which control-flow narrowing cannot see). */
function currentPhase(world: WorldState): WorldState['phase'] {
  return world.phase;
}

/** Auto-resolves the open Refit Bay with the deterministic bot picker, recording every applied `DraftCommand`. */
function resolveRefitBay(world: WorldState, commands: DraftCommand[], recorder: ReplayRecorder | null): boolean {
  const applied = pickRefitOfferForBot(world, CONTENT_REGISTRY);
  for (const cmd of applied) {
    commands.push(cmd);
    recorder?.recordDraftCommand(cmd);
  }
  return applied.length > 0;
}

/* --- World invariants                                               --- */

function collectNonFinite(value: unknown, path: string, out: string[]): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) out.push(path);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => collectNonFinite(item, `${path}[${i}]`, out));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) collectNonFinite(item, `${path}.${key}`, out);
  }
}

/** Every number in the authoritative schema (players, boss, timeline, economy, offers, pools) is finite. */
function expectFiniteWorld(world: WorldState, label: string): void {
  const offending: string[] = [];
  collectNonFinite(serializeWorldState(world), 'world', offending);
  expect(offending, label).toEqual([]);
}

/* --- Per-tick live observer                                         --- */

interface LiveStats {
  /** Distinct non-boss, non-pod enemy hulls that reached the field. */
  spawned: number;
  groundSpawned: number;
  seaSpawned: number;
  bridgeSpawned: number;
  splineSpawned: number;
  formationSpawned: number;
  /** Turret-linked parent hulls (landships / cruisers) that rolled twin `enemy_heavy_turret` pods. */
  linkedHulls: number;
  linkedMounts: number;
  /** Ticks with at least one linked pod on the field (every single one checked for an exact weld). */
  weldedTicks: number;
  maxActive: number;
}

/**
 * Per-tick enemy observer. After every step it enforces the live invariants — valid `EnemyId`, finite
 * in-envelope coordinates, linked pods welded to a living parent hull at their authored offset — and on every
 * first sighting re-queries the authored landmark tile directly underneath a fresh ground spawn.
 */
class LiveObserver {
  readonly stats: LiveStats = {
    spawned: 0,
    groundSpawned: 0,
    seaSpawned: 0,
    bridgeSpawned: 0,
    splineSpawned: 0,
    formationSpawned: 0,
    linkedHulls: 0,
    linkedMounts: 0,
    weldedTicks: 0,
    maxActive: 0,
  };
  private readonly seen = new Set<number>();
  private readonly liveByUid = new Map<number, EnemySlot>();

  resetStage(): void {
    this.seen.clear();
  }

  observe(world: WorldState, sectorId: ClassicSectorId): void {
    const pool = world.pools.enemies;
    this.liveByUid.clear();
    for (const e of pool) if (e.active) this.liveByUid.set(e.uid, e);
    const inScrollMap = world.timeline.segmentKind === 'scroll_map';
    const scrollPx = divTrunc(world.timeline.segmentScrollPxFx, FX_SCALE);
    let active = 0;
    let weldedThisTick = false;
    for (let i = BOSS_RESERVED_SLOTS; i < pool.length; i++) {
      const e = pool[i]!;
      if (!e.active || e.bossPartId !== null) continue;
      active += 1;
      const where = `${sectorId} tick=${world.tick} uid=${e.uid} (${e.enemyId})`;
      if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) throw new Error(`${where}: non-finite coordinates`);
      if (e.x < -COORD_LIMIT_X_FX || e.x > COORD_LIMIT_X_FX || e.y < -COORD_LIMIT_Y_FX || e.y > COORD_LIMIT_Y_FX) {
        throw new Error(`${where}: coordinates out of the envelope (${e.x}, ${e.y})`);
      }
      if (e.parentEnemyUid >= 0) {
        // Linked turret pods ride their parent hull (a cruiser's pods legitimately sit over water): they carry
        // no authored tile of their own, so the exact weld below is their whole contract.
        weldedThisTick = true;
        const parent = this.liveByUid.get(e.parentEnemyUid);
        if (parent === undefined) throw new Error(`${where}: linked turret pod orphaned (parent uid ${e.parentEnemyUid})`);
        if (e.x !== parent.x + e.mountOffsetXFx || e.y !== parent.y + e.mountOffsetYFx) {
          throw new Error(`${where}: turret pod drifted from hull uid ${parent.uid} (dx=${e.x - parent.x}, dy=${e.y - parent.y})`);
        }
        if (!this.seen.has(e.uid)) {
          this.seen.add(e.uid);
          this.stats.linkedMounts += 1;
        }
        continue;
      }
      if (this.seen.has(e.uid)) continue;
      this.seen.add(e.uid);
      this.stats.spawned += 1;
      if (e.enemyId === null || !(e.enemyId in ENEMIES)) throw new Error(`${where}: unknown EnemyId`);
      const def = ENEMIES[e.enemyId];
      if (def.layer === 'ground') {
        if (!inScrollMap) throw new Error(`${where}: ground spawn outside a scroll_map`);
        this.stats.groundSpawned += 1;
        // A ground hull's world row is invariant: it entered at the top edge when the scroll sat exactly
        // `atScrollPx` further back than its current screen row, so this is the authored tile underneath it.
        const atScrollPx = scrollPx - divTrunc(e.y, FX_SCALE);
        const xFracBps = divTrunc(e.x * 10_000, PLAYFIELD_W_FX);
        const lanes = WIDE_HULL_IDS.has(e.enemyId) ? [xFracBps - 500, xFracBps, xFracBps + 500] : [xFracBps];
        for (const lane of lanes) {
          const tile = classicTileAtScroll(sectorId, lane, atScrollPx);
          const spot = `${where} lane=${lane} atScrollPx=${atScrollPx} tile=${tile}`;
          if (e.enemyId === 'enemy_destructible_bridge') {
            if (tile !== BRIDGE_TILE) throw new Error(`${spot}: destructible bridge off its BRIDGE tile`);
          } else if (def.surface === 'sea') {
            if (!isClassicWaterTile(tile)) throw new Error(`${spot}: sea hull off water`);
          } else if (!isClassicSolidLandTile(tile)) {
            throw new Error(`${spot}: ground unit off solid land`);
          }
        }
        if (e.enemyId === 'enemy_destructible_bridge') this.stats.bridgeSpawned += 1;
        else if (def.surface === 'sea') this.stats.seaSpawned += 1;
      } else if (e.path === 'spline') {
        this.stats.splineSpawned += 1;
        if (e.splinePathKey === '') throw new Error(`${where}: spline member without a path key`);
      }
      if (e.formationId > 0) this.stats.formationSpawned += 1;
      if (LINKED_HULL_IDS.has(e.enemyId)) this.stats.linkedHulls += 1;
    }
    if (weldedThisTick) this.stats.weldedTicks += 1;
    if (active > this.stats.maxActive) this.stats.maxActive = active;
  }
}

/* --- Campaign driver                                                --- */

export interface FlightHooks {
  /** Called after every step; the first `true` triggers `snapshot` exactly once. */
  readonly snapshotWhen?: (world: WorldState) => boolean;
  /** Performs the mid-flight snapshot round-trip and returns the world the flight continues on. */
  readonly snapshot?: (world: WorldState) => WorldState;
}

interface FlightConfig {
  readonly weaponId: WeaponId;
  /** Campaign index of the first stage flown (default: Stage 1). */
  readonly startSectorIndex?: number;
  /** Inclusive final stage index of the run (default: the whole 10-stage arc). */
  readonly maxSectorIndex?: number;
  readonly maxTicks?: number;
  /** Records every input / draft command into a `ReplayFileV4` (null when omitted). */
  readonly recordReplay?: boolean;
  readonly hooks?: FlightHooks;
}

interface StageTelemetry {
  readonly sectorId: ClassicSectorId;
  readonly bossId: BossId | null;
  readonly startTick: number;
  readonly bossSpawnTick: number;
  readonly clearTick: number;
  readonly stageTicks: number;
  readonly bossTicks: number;
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly deaths: number;
  readonly weaponLevelAtBoss: number;
  /** Non-boss hulls (turret pods excluded) that spawned during the scroll_map segment. */
  readonly stageSpawned: number;
  /** Pilot kills banked by the time the boss entered (boss summons excluded). */
  readonly stageKills: number;
  readonly peakStageBullets: number;
  readonly peakBullets: number;
  /** Pure Score banked when the stage handed over (every former Salvage yield is Score in v0.7). */
  readonly scoreAtEnd: number;
  /** Refit Bays opened for this stage (0 or 1; Classic opens one after each of C1–C9). */
  readonly refitBays: number;
}

export interface CampaignFlight {
  readonly world: WorldState;
  readonly stages: readonly StageTelemetry[];
  readonly draftCommands: readonly DraftCommand[];
  readonly stats: LiveStats;
  readonly stateHash: number;
  readonly serialized: SerializedWorldState;
  readonly totalDeaths: number;
  readonly finalWeaponLevel: number;
  /** Tick of the snapshot round-trip (-1 when the flight never hooked one). */
  readonly snapshotTick: number;
  /** Number of post-stage Refit Bays the flight resolved. */
  readonly refitBays: number;
  /** Recorded replay (`null` unless `recordReplay`). */
  readonly replay: ReplayFileV4 | null;
}

/**
 * Flies the built-in Classic campaign from stage `startSectorIndex` (default: 1) with the Starter MK-I baseline
 * pilot, resolving every post-stage Refit Bay with the deterministic bot picker, until Victory / GameOver /
 * `maxTicks`. The live observer and the finite-world invariant run after every step (the latter every 128 ticks).
 */
export function flyClassicCampaign(cfg: FlightConfig): CampaignFlight {
  const maxSectorIndex = cfg.maxSectorIndex ?? LAST_SECTOR_INDEX;
  const maxTicks = cfg.maxTicks ?? CAMPAIGN_MAX_TICKS;
  const stepOpts = { maxSectorIndex };
  const spec = classicLaunchSpec(cfg.startSectorIndex ?? 0, cfg.weaponId, maxSectorIndex);
  let world = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);
  const recorder = cfg.recordReplay ? new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH)) : null;
  const observer = new LiveObserver();
  const draftCommands: DraftCommand[] = [];
  const stages: StageTelemetry[] = [];
  let sectorId = classicSectorOf(world);
  let sectorIndex = world.timeline.sectorIndex;
  let startTick = world.tick;
  let bossSpawnTick = -1;
  let bossId: BossId | null = null;
  let bossDefeated = false;
  let bossTimedOut = false;
  let weaponLevelAtBoss = world.players[0].weaponLevel;
  let stageSpawned = 0;
  let stageKills = 0;
  let killsAtStageStart = world.players[0].stats.kills;
  let deathsAtStageStart = world.players[0].stats.deaths;
  let peakStageBullets = 0;
  let peakBullets = 0;
  let snapshotTick = -1;
  let refitBays = 0;
  let stageRefitBays = 0;

  const flushStage = (): void => {
    const finalStageKills = bossSpawnTick >= 0 ? stageKills : world.players[0].stats.kills - killsAtStageStart;
    const finalWeaponLevelAtEnd = bossSpawnTick >= 0 ? weaponLevelAtBoss : world.players[0].weaponLevel;
    stages.push({
      sectorId,
      bossId,
      startTick,
      bossSpawnTick,
      clearTick: world.tick,
      stageTicks: bossSpawnTick >= 0 ? bossSpawnTick - startTick : world.tick - startTick,
      bossTicks: bossSpawnTick >= 0 ? world.tick - bossSpawnTick : 0,
      bossDefeated,
      bossTimedOut,
      deaths: world.players[0].stats.deaths - deathsAtStageStart,
      weaponLevelAtBoss: finalWeaponLevelAtEnd,
      stageSpawned,
      stageKills: finalStageKills,
      peakStageBullets,
      peakBullets,
      scoreAtEnd: world.economy.score,
      refitBays: stageRefitBays,
    });
  };

  for (let guard = 0; guard < maxTicks && world.phase !== 'Victory' && world.phase !== 'GameOver'; guard++) {
    if (world.phase === 'RefitOffer') {
      if (!resolveRefitBay(world, draftCommands, recorder)) break;
      continue;
    }
    if (world.phase !== 'Playing') break;
    const mask = pilotInput(world);
    recorder?.recordTick(mask, 0);
    stepWorld(world, mask, 0, CONTENT_REGISTRY, stepOpts);
    if (bossSpawnTick < 0 && world.boss.active) {
      bossSpawnTick = world.tick;
      if (world.boss.bossId === null) throw new Error(`active boss without an id in ${sectorId}`);
      bossId = world.boss.bossId;
      weaponLevelAtBoss = world.players[0].weaponLevel;
      stageKills = world.players[0].stats.kills - killsAtStageStart;
    }
    if (world.boss.defeated) bossDefeated = true;
    if (world.boss.timedOut) bossTimedOut = true;
    const bullets = countActiveEnemyBullets(world);
    if (bullets > peakBullets) peakBullets = bullets;
    if (bossSpawnTick < 0 && bullets > peakStageBullets) peakStageBullets = bullets;
    const spawnedBefore = observer.stats.spawned;
    observer.observe(world, classicSectorOf(world));
    if (bossSpawnTick < 0) stageSpawned += observer.stats.spawned - spawnedBefore;
    if (world.tick % 128 === 0) expectFiniteWorld(world, `${sectorId} tick=${world.tick}`);
    // Classic C1–C9 open their post-stage Refit Bay on the very hand-over tick, so it belongs to the stage
    // being left (`refitOffer.sectorIndex`) even though the timeline already mounted the next stage.
    const phaseAfterStep = currentPhase(world);
    if (phaseAfterStep === 'RefitOffer' && world.refitOffer.active) {
      if (world.refitOffer.sectorIndex !== sectorIndex) throw new Error(`${sectorId}: Refit Bay opened for sector ${world.refitOffer.sectorIndex}`);
      refitBays += 1;
      stageRefitBays += 1;
    }

    if (world.timeline.sectorIndex !== sectorIndex) {
      flushStage();
      sectorIndex = world.timeline.sectorIndex;
      sectorId = classicSectorOf(world);
      observer.resetStage();
      startTick = world.tick;
      bossSpawnTick = -1;
      bossId = null;
      bossDefeated = false;
      bossTimedOut = false;
      weaponLevelAtBoss = world.players[0].weaponLevel;
      stageSpawned = 0;
      stageKills = 0;
      killsAtStageStart = world.players[0].stats.kills;
      deathsAtStageStart = world.players[0].stats.deaths;
      peakStageBullets = 0;
      peakBullets = 0;
      stageRefitBays = 0;
    }

    if (snapshotTick < 0 && cfg.hooks?.snapshotWhen?.(world) === true) {
      const snapshot = cfg.hooks.snapshot;
      if (snapshot === undefined) throw new Error('FlightHooks.snapshotWhen triggered without FlightHooks.snapshot');
      snapshotTick = world.tick;
      world = snapshot(world);
    }
  }
  flushStage();
  expectFiniteWorld(world, 'flight end');
  return {
    world,
    stages,
    draftCommands,
    stats: observer.stats,
    stateHash: computeStateHash(world),
    serialized: serializeWorldState(world),
    totalDeaths: world.players[0].stats.deaths,
    finalWeaponLevel: world.players[0].weaponLevel,
    snapshotTick,
    refitBays,
    replay: recorder?.finalize(computeStateHash(world)) ?? null,
  };
}

export function stageSummary(stage: StageTelemetry): string {
  return `${stage.sectorId}:${stage.clearTick - stage.startTick}t(boss=${stage.bossTicks}t,lv=${stage.weaponLevelAtBoss},def=${stage.bossDefeated},to=${stage.bossTimedOut},deaths=${stage.deaths},kills=${stage.stageKills}/${stage.stageSpawned},peakStage=${stage.peakStageBullets},score=${stage.scoreAtEnd},bays=${stage.refitBays})`;
}

/** Concise per-weapon pacing line: total ticks, deaths, final weapon level, bosses defeated + per-stage detail. */
function telemetryLine(weaponId: WeaponId, flight: CampaignFlight): string {
  const bosses = flight.stages.filter((s) => s.bossDefeated && !s.bossTimedOut).length;
  const stages = flight.stages.map((s) => `${s.sectorId.replace('classic_', '')}:${s.clearTick - s.startTick}t/boss${s.bossTicks}t`).join(' ');
  return `[classicCampaignLive] ${weaponId}: ${flight.world.phase} total=${flight.world.tick}t deaths=${flight.totalDeaths} finalLv=${flight.finalWeaponLevel} bosses=${bosses}/9 score=${flight.world.economy.score} bays=${flight.refitBays} cmds=${flight.draftCommands.length} | ${stages}`;
}

/** A recorded flight must re-verify bit-identically through BOTH codecs and land on the live final hash. */
export function expectReplayVerifies(flight: CampaignFlight, label: string): void {
  const replay = flight.replay;
  if (replay === null) throw new Error(`${label}: flight was not recorded`);
  expect(replay.formatVersion, `${label} formatVersion`).toBe(4);
  expect(replay.simSchemaVersion, `${label} simSchemaVersion`).toBe(10);
  expect(replay.launchSpec.campaignMode, `${label} campaignMode`).toBe('classic');
  expect(replay.launchSpec.startSectorId, `${label} startSectorId`).toBe(flight.stages[0]!.sectorId);
  expect(replay.launchSpec.weapons, `${label} weapons`).toEqual([flight.world.players[0].weaponId, null]);
  expect(replay.finalSectorIndex, `${label} finalSectorIndex`).toBe(flight.world.timeline.sectorIndex);
  expect(replay.inputs, `${label} one paired input per tick`).toHaveLength(2 * flight.world.tick);
  expect(replay.draftCommands, `${label} draft commands`).toEqual(flight.draftCommands);
  expect(replay.finalStateHash, `${label} finalStateHash`).toBe(flight.stateHash);

  expectReplayRoundTrips(replay, label);
}

function testForPlane(weaponId: WeaponId) {
  // Verify the first recording once per plane, even when only its determinism test is selected.
  // Each test receives a private copy of the finished flight, including its world and replay.
  return it.extend('copyFlight', { scope: 'file' }, () => {
    const flight = flyClassicCampaign({ weaponId, recordReplay: true });
    expectReplayVerifies(flight, `${weaponId} run 1`);
    return () => structuredClone(flight);
  });
}

// Balance the three double-recorded planes across workers and keep the full roster covered.
const SHARD_A: readonly WeaponId[] = ['wpn_spread', 'wpn_flamer', 'wpn_chakram'];

export function describeClassicFlights(shard: 'A' | 'B'): void {
  const weapons = WEAPON_PLANE_ORDER.filter((weaponId) => SHARD_A.includes(weaponId) === (shard === 'A'));
  const cases = weapons.map((weaponId) => ({ weaponId, flightTest: testForPlane(weaponId) }));
  describe('Classic 10-Stage Campaign — (b) Full 10-Stage Starter MK-I baseline playtest across ALL 6 WEAPON-BOUND PLANES', () => {
    for (const { weaponId, flightTest } of cases) {
      flightTest(`${weaponId}: clears classic_s1 -> ... -> classic_s10 -> Victory (trueClear), all 9 unique bosses (S1 no-boss), ZERO timeouts, all 9 Refit Bays auto-resolved, pure Score banked at every hand-over`, { timeout: 180_000 }, ({ copyFlight }) => {
        const flight = copyFlight();
        const { world } = flight;
        if (process.env.TEST_TELEMETRY === '1') {
          console.log(telemetryLine(weaponId, flight));
        }
        const summary = `${weaponId} [${flight.stages.map(stageSummary).join(' ')}]`;
        expect(world.phase, summary).toBe('Victory');
        expect(flight.snapshotTick).toBe(-1);
        expect(flight.stages.map((s) => s.sectorId), summary).toEqual([...CLASSIC_SECTOR_ORDER]);
        expect(flight.stages.map((s) => s.bossId), summary).toEqual(EXPECTED_BOSS_IDS);
        let previousScore = 0;
        for (const [i, stage] of flight.stages.entries()) {
          const label = `${weaponId} ${stage.sectorId}`;
          if (EXPECTED_BOSS_IDS[i] === null) {
            expect(stage.bossId, `${label} no end-stage boss`).toBeNull();
            expect(stage.bossTimedOut, `${label} zero boss timeout`).toBe(false);
            expect(stage.bossTicks, `${label} zero boss ticks`).toBe(0);
          } else {
            expect(stage.bossDefeated, `${label} boss defeated`).toBe(true);
            expect(stage.bossTimedOut, `${label} zero boss timeout`).toBe(false);
            expect(stage.bossSpawnTick, `${label} boss spawned`).toBeGreaterThan(stage.startTick);
            expect(stage.bossTicks, `${label} boss fight length`).toBeGreaterThan(0);
          }
          expect(stage.stageSpawned, `${label} live stage wave`).toBeGreaterThan(50);
          // Pure Score economy: every stage hand-over banks a strictly larger Score (no Salvage ladder in v0.7).
          expect(stage.scoreAtEnd, `${label} banked Score`).toBeGreaterThan(previousScore);
          previousScore = stage.scoreAtEnd;
          // Classic cadence: exactly one post-stage Refit Bay after each of C1–C9, none after the final stage.
          expect(stage.refitBays, `${label} Refit Bays`).toBe(i === LAST_SECTOR_INDEX ? 0 : 1);
        }
        expect(world.timeline.sectorIndex, summary).toBe(LAST_SECTOR_INDEX);
        expect(world.timeline.sectorId, summary).toBe('classic_s10');
        expect(world.boss.defeated, summary).toBe(true);
        expect(world.boss.timedOut, summary).toBe(false);
        expect(world.boss.bossId, summary).toBe('boss_c10_mega_fortress');
        expect(world.economy.trueClear, summary).toBe(true);
        expect(world.economy.bankedRewards.trueClear, summary).toBe(true);
        expect([...world.economy.bankedRewards.clearedBossIds].sort(), summary).toEqual([...UNIQUE_BOSS_IDS]);
        expect(world.economy.score, summary).toBe(previousScore);
        expect(world.players[0].status, summary).toBe('Alive');
        expect(flight.finalWeaponLevel, `${summary} final weapon level`).toBeGreaterThanOrEqual(5);
        expect(flight.finalWeaponLevel, `${summary} final weapon level`).toBeLessThanOrEqual(MAX_WEAPON_LEVEL);
        // Nine post-stage Refit Bays (C1–C9), each auto-resolved by the deterministic picker; Zeppelin crates
        // on C1/C2/C5/C6/C8 add a Module step, so 9+ pick commands per arc.
        expect(flight.refitBays, summary).toBe(CLASSIC_REFIT_PAUSES);
        expect(flight.draftCommands.length, summary).toBeGreaterThanOrEqual(9);
        expect(flight.draftCommands.every((cmd) => cmd.pilot === 0 && (cmd.action === 'pick_0' || cmd.action === 'swap_0')), summary).toBe(true);
        // Odd stages (1,3,5,7,9) each paid exactly one Overhaul; even stages + crates paid Modules into the 8 bays.
        expect(popcount(world.players[0].upgradeMask), `${summary} overhauls`).toBe(5);
        expect(world.players[0].modules.length, `${summary} modules`).toBeGreaterThanOrEqual(4);
        expect(world.players[0].modules.length, `${summary} modules`).toBeLessThanOrEqual(8);
        expect(world.players[0].weaponId, summary).toBe(weaponId);
        // Live field invariants held across the whole arc (the observer throws on the first violation).
        expect(flight.stats.spawned, summary).toBeGreaterThanOrEqual(300);
        expect(flight.stats.groundSpawned, summary).toBeGreaterThanOrEqual(150);
        expect(flight.stats.splineSpawned, summary).toBeGreaterThanOrEqual(80);
        expect(flight.stats.formationSpawned, summary).toBeGreaterThanOrEqual(40);
        expect(flight.stats.seaSpawned, summary).toBeGreaterThan(0);
        expect(flight.stats.bridgeSpawned, summary).toBeGreaterThanOrEqual(2);
        expect(flight.stats.linkedHulls, summary).toBeGreaterThanOrEqual(8);
        expect(flight.stats.linkedMounts, summary).toBe(flight.stats.linkedHulls * 2);
        expect(flight.stats.weldedTicks, summary).toBeGreaterThan(0);
      });

      if (!REPLAY_WEAPONS.includes(weaponId)) continue;
      flightTest(`${weaponId}: replays the whole 10-stage arc bit-identically across 2 independent runs (inputs, drafts, telemetry, hash)`, { timeout: 240_000 }, ({ copyFlight }) => {
        const first = copyFlight();
        const second = flyClassicCampaign({ weaponId, recordReplay: true });
        const summary = `${weaponId} total=${first.world.tick}t vs ${second.world.tick}t`;
        expect(second.world.phase, summary).toBe('Victory');
        expect(second.world.tick, `${summary} deterministic clear tick`).toBe(first.world.tick);
        expect(second.stages, `${summary} deterministic telemetry`).toEqual(first.stages);
        expect(second.draftCommands, `${summary} deterministic drafts`).toEqual(first.draftCommands);
        expect(second.stats, `${summary} deterministic live stats`).toEqual(first.stats);
        expect(second.refitBays, `${summary} deterministic bays`).toBe(first.refitBays);
        expect(second.totalDeaths, summary).toBe(first.totalDeaths);
        expect(second.finalWeaponLevel, summary).toBe(first.finalWeaponLevel);
        expect(second.stateHash, `${summary} deterministic final hash`).toBe(first.stateHash);
        expect(second.serialized, `${summary} deterministic serialized state`).toEqual(first.serialized);
        expect(second.replay?.inputs, `${summary} deterministic input stream`).toEqual(first.replay?.inputs);
        expect(second.replay?.draftCommands, `${summary} deterministic draft stream`).toEqual(first.replay?.draftCommands);
        expect(second.replay?.finalStateHash, `${summary} deterministic replay hash`).toBe(first.replay?.finalStateHash);
        // Both independent recordings re-verify to the same live hash through JSON + FSHK.
        expectReplayVerifies(second, `${weaponId} run 2`);
      });
    }
  });
}

/* ------------------------------------------------------------------ */
/* (c) All-10-Stage Live Tilemap Alignment & Smoke Gate               */
/* ------------------------------------------------------------------ */

interface SmokeFlight {
  readonly world: WorldState;
  readonly stats: LiveStats;
  readonly tickAfterSmoke: number;
  readonly sectorAfterSmoke: ClassicSectorId;
  readonly segmentKindAfterSmoke: string;
  readonly draftCommands: readonly DraftCommand[];
}

/**
 * Flies 300 ticks of `sectorIndex` on a deep life reserve with the full live observer, then keeps flying until
 * the stage's first turret-linked hull and both of its pods have been welded for `SMOKE_LINKED_WELD_TICKS`
 * ticks (the stages field their first linked vehicle anywhere between 144 px (S8) and 2_648 px (S2) of scroll).
 */
export function flySmokeStage(sectorIndex: number): SmokeFlight {
  const sectorId = CLASSIC_SECTOR_ORDER[sectorIndex]!;
  const world = launchClassicWorld(sectorIndex, STAGE1_WEAPON, LAST_SECTOR_INDEX, SURVEY_LIVES);
  const observer = new LiveObserver();
  const draftCommands: DraftCommand[] = [];
  const step = (): void => {
    if (world.phase === 'RefitOffer') {
      if (!resolveRefitBay(world, draftCommands, null)) throw new Error(`${sectorId}: stuck RefitOffer at tick ${world.tick}`);
      return;
    }
    if (world.phase !== 'Playing') throw new Error(`${sectorId}: smoke flight left Playing into ${world.phase} at tick ${world.tick}`);
    stepWorld(world, pilotInput(world), 0, CONTENT_REGISTRY, { maxSectorIndex: LAST_SECTOR_INDEX });
    if (classicSectorOf(world) !== sectorId) throw new Error(`${sectorId}: smoke flight drifted into ${world.timeline.sectorId}`);
    observer.observe(world, sectorId);
    if (world.tick % 64 === 0) expectFiniteWorld(world, `${sectorId} tick=${world.tick}`);
  };
  while (world.tick < SMOKE_TICKS) step();
  const tickAfterSmoke = world.tick;
  const sectorAfterSmoke = classicSectorOf(world);
  const segmentKindAfterSmoke = world.timeline.segmentKind;
  for (let guard = 0; guard < SMOKE_MAX_TICKS && observer.stats.weldedTicks < SMOKE_LINKED_WELD_TICKS && !world.boss.active; guard++) step();
  expectFiniteWorld(world, `${sectorId} smoke end`);
  return { world, stats: observer.stats, tickAfterSmoke, sectorAfterSmoke, segmentKindAfterSmoke, draftCommands };
}
