/**
 * Fire Sharker v0.6 — Phase C (C3): built-in Classic 10-Stage Campaign live simulation gates.
 *
 * Zero ROM plumbing: every gate flies the hand-authored campaign that ships inside
 * `CONTENT_REGISTRY.classicSectors` / `CONTENT_REGISTRY.classicSectorOrder` (`@content/classic`) through the real
 * `stepWorld`, piloted by the deterministic pure-integer `baseline` Campaign AI bot as a zero-unlock Starter MK-I
 * (Lv 1, no modules, no evolution). A per-tick live observer re-verifies every spawn against the landmark
 * tilemap and every linked turret pod against its parent hull on every tick of every flight.
 *
 *  (a) Stage 1 (`COASTAL AIRFIELD`) Lv 1 Spread playtest: clears Stage 1 & Boss 1 (`boss_s1_colossus`) with zero
 *      timeouts, <= 2 deaths, >= 60% stage kills, <= 60 peak stage bullets, zero NaN / out-of-envelope
 *      coordinates, a mid-stage clone / serialize / deserialize / hash round-trip, and bit-identical replay
 *      across 2 independent runs.
 *  (b) Full 10-Stage arc (`classic_s1 -> ... -> classic_s10 -> Victory`) across ALL 5 WEAPONS: every weapon
 *      clears all 10 stages & all 10 bosses into `Victory` + `trueClear` with ZERO boss timeouts, the live
 *      Act I/II/III Salvage ladder (10_000 -> 13_000 -> 16_000 bps) verified on every sector hand-over, and
 *      bit-identical replay determinism on `wpn_spread` & `wpn_seeker`.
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
import { CONTENT_REGISTRY } from '@content/registry';
import type { RetrofitCommand } from '@content/saveTypes';
import {
  isClassicSectorId,
  resolveSectorDef,
  type BossId,
  type ClassicSectorId,
  type WeaponId,
} from '@content/types';
import { BOSS_RESERVED_SLOTS, FX_SCALE, MAX_WEAPON_LEVEL, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { divTrunc, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import type { EnemySlot } from '@sim/state/pools';
import {
  cloneWorldState,
  computeStateHash,
  createWorldState,
  deserializeWorldState,
  serializeWorldState,
  type SerializedWorldState,
  type WorldState,
} from '@sim/state/world';
import { applyRetrofitCommand, resolvePlayerLoadout } from '@sim/systems/progression';
import { initSectorTimeline } from '@sim/systems/timeline';
import { campaignBotInput, createStarterPilotLoadout } from './bots/campaignBots';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const LAST_SECTOR_INDEX = CLASSIC_SECTOR_ORDER.length - 1;
const RUN_SEED = 20261207;
const STAGE1_WEAPON: WeaponId = 'wpn_spread';
const STAGE1_MAX_TICKS = 20_000;
const CAMPAIGN_MAX_TICKS = 120_000;
const SMOKE_TICKS = 300;
const SMOKE_LINKED_WELD_TICKS = 120;
const SMOKE_MAX_TICKS = 4_000;
const ALL_FIVE_WEAPONS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'];
const REPLAY_WEAPONS: readonly WeaponId[] = ['wpn_spread', 'wpn_seeker'];
/** Canonical boss arc: Stage 1 has 2 mini-bosses & NO end boss (`null`); Stages 2–10 each field a unique Classic boss. */
const EXPECTED_BOSS_IDS: readonly (BossId | null)[] = CLASSIC_STAGE_META.map((meta) => meta.bossId);
const UNIQUE_BOSS_IDS: readonly BossId[] = [
  ...new Set(EXPECTED_BOSS_IDS.filter((id): id is BossId => id !== null)),
].sort();
/** Act I (Stages 1-4) -> Act II (Stages 5-7) -> Act III (Stages 8-10) Salvage multipliers in bps. */
const ACT_SALVAGE_LADDER_BPS: readonly number[] = [
  10_000, 10_000, 10_000, 10_000, 13_000, 13_000, 13_000, 16_000, 16_000, 16_000,
];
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
/** Full-Clear Bonus credited alongside the final stage's bank (`FULL_CLEAR_BONUS_SALVAGE` in `sim/step.ts`). */
const FULL_CLEAR_BONUS_SALVAGE = 500;
/** Generous hull envelope: authored off-screen spline entries plus cull margins. */
const COORD_LIMIT_X_FX = PLAYFIELD_W_FX + 256 * FX_SCALE;
const COORD_LIMIT_Y_FX = PLAYFIELD_H_FX + 256 * FX_SCALE;

/** Launches `sectorIndex` as a zero-unlock Starter MK-I solo run on the built-in Classic registry. */
function launchClassicWorld(sectorIndex: number, weaponId: WeaponId, maxSectorIndex: number, lives?: number): WorldState {
  const sectorId = CLASSIC_SECTOR_ORDER[sectorIndex]!;
  const loadout = resolvePlayerLoadout(createStarterPilotLoadout(weaponId), CONTENT_REGISTRY);
  const world = createWorldState({
    contentHash: CONTENT_REGISTRY.contentHash,
    runSeed: RUN_SEED,
    mode: 'solo',
    sectorId,
    sectorIndex,
    loadouts: [loadout, null],
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: 0,
    rules: { maxWeaponLevel: MAX_WEAPON_LEVEL, startSectorIndex: sectorIndex, maxSectorIndex },
  });
  initSectorTimeline(world, sectorId, sectorIndex, CONTENT_REGISTRY);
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

/** Auto-resolves every open Retrofit / Hades draft with `pick_0`; returns false when nothing progressed. */
function resolveRetrofitOffers(world: WorldState, commands: RetrofitCommand[]): boolean {
  let progressed = false;
  while (world.phase === 'RetrofitOffer' && world.retrofitOffer.active) {
    const hasChoice = world.retrofitOffer.options[0].length > 0 || world.retrofitOffer.draftOptions[0].length > 0;
    if (world.retrofitOffer.confirmed[0] || !hasChoice) break;
    const cmd: RetrofitCommand = { atTick: world.tick, pilot: 0, action: 'pick_0' };
    if (!applyRetrofitCommand(world, cmd, CONTENT_REGISTRY)) break;
    commands.push(cmd);
    progressed = true;
  }
  return progressed;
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

interface FlightHooks {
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
  /** Act Salvage multiplier of the stage as resolved live through the registry at its hand-over. */
  readonly actSalvageBps: number;
  /** Salvage the engine actually banked for this stage at its hand-over. */
  readonly bankedSalvage: number;
  /** `scaleBps(earnings (+ no-hit bonus), actSalvageBps)` (+ Full-Clear Bonus on the final stage) on the banking tick. */
  readonly expectedBankedSalvage: number;
}

interface CampaignFlight {
  readonly world: WorldState;
  readonly stages: readonly StageTelemetry[];
  readonly retrofitCommands: readonly RetrofitCommand[];
  readonly stats: LiveStats;
  readonly stateHash: number;
  readonly serialized: SerializedWorldState;
  readonly totalDeaths: number;
  readonly finalWeaponLevel: number;
  /** Tick of the snapshot round-trip (-1 when the flight never hooked one). */
  readonly snapshotTick: number;
}

/**
 * Flies the built-in Classic campaign from stage `startSectorIndex` (default 1) with the Starter MK-I baseline
 * pilot, resolving every post-boss draft with `pick_0`, until Victory / GameOver / `maxTicks`. The live observer
 * and the finite-world invariant run after every step (the latter every 128 ticks).
 */
function flyClassicCampaign(cfg: FlightConfig): CampaignFlight {
  const maxSectorIndex = cfg.maxSectorIndex ?? LAST_SECTOR_INDEX;
  const maxTicks = cfg.maxTicks ?? CAMPAIGN_MAX_TICKS;
  const stepOpts = { maxSectorIndex };
  let world = launchClassicWorld(cfg.startSectorIndex ?? 0, cfg.weaponId, maxSectorIndex);
  const observer = new LiveObserver();
  const retrofitCommands: RetrofitCommand[] = [];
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
  let actSalvageBps = 0;
  let bankedSalvage = 0;
  let expectedBankedSalvage = 0;
  let snapshotTick = -1;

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
      actSalvageBps,
      bankedSalvage,
      expectedBankedSalvage,
    });
  };

  for (let guard = 0; guard < maxTicks && world.phase !== 'Victory' && world.phase !== 'GameOver'; guard++) {
    if (world.phase === 'RetrofitOffer') {
      if (!resolveRetrofitOffers(world, retrofitCommands)) break;
      continue;
    }
    if (world.phase !== 'Playing') break;
    const sectorDef = resolveSectorDef(CONTENT_REGISTRY, world.timeline.sectorId);
    const preSalvage = world.economy.currentSectorSalvage;
    const preBankedSalvage = world.economy.bankedRewards.salvage;
    const preNoHitSectors = world.economy.noHitSectors;
    stepWorld(world, pilotInput(world), 0, CONTENT_REGISTRY, stepOpts);
    // Live Act Salvage gate: every bank is composed exactly as `scaleBps(earnings (+ no-hit bonus), actSalvageBps)`.
    if (world.economy.bankedRewards.salvage !== preBankedSalvage) {
      const noHitBonus = world.economy.noHitSectors > preNoHitSectors ? sectorDef.clearNoHitBonusSalvage : 0;
      bankedSalvage += world.economy.bankedRewards.salvage - preBankedSalvage;
      expectedBankedSalvage += scaleBps(preSalvage + noHitBonus, sectorDef.actSalvageBps);
      // The final stage's hand-over credits the Full-Clear Bonus on the same tick (outside the Act scale).
      if (world.economy.trueClear) expectedBankedSalvage += FULL_CLEAR_BONUS_SALVAGE;
      actSalvageBps = sectorDef.actSalvageBps;
    }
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
      actSalvageBps = 0;
      bankedSalvage = 0;
      expectedBankedSalvage = 0;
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
    retrofitCommands,
    stats: observer.stats,
    stateHash: computeStateHash(world),
    serialized: serializeWorldState(world),
    totalDeaths: world.players[0].stats.deaths,
    finalWeaponLevel: world.players[0].weaponLevel,
    snapshotTick,
  };
}

function stageSummary(stage: StageTelemetry): string {
  return `${stage.sectorId}:${stage.clearTick - stage.startTick}t(boss=${stage.bossTicks}t,lv=${stage.weaponLevelAtBoss},def=${stage.bossDefeated},to=${stage.bossTimedOut},deaths=${stage.deaths},kills=${stage.stageKills}/${stage.stageSpawned},peakStage=${stage.peakStageBullets},act=${stage.actSalvageBps},banked=${stage.bankedSalvage})`;
}

/** Concise per-weapon pacing line: total ticks, deaths, final weapon level, bosses defeated + per-stage detail. */
function telemetryLine(weaponId: WeaponId, flight: CampaignFlight): string {
  const bosses = flight.stages.filter((s) => s.bossDefeated && !s.bossTimedOut).length;
  const stages = flight.stages.map((s) => `${s.sectorId.replace('classic_', '')}:${s.clearTick - s.startTick}t/boss${s.bossTicks}t`).join(' ');
  return `[classicCampaignLive] ${weaponId}: ${flight.world.phase} total=${flight.world.tick}t deaths=${flight.totalDeaths} finalLv=${flight.finalWeaponLevel} bosses=${bosses}/9 salvage=${flight.world.economy.bankedRewards.salvage} | ${stages}`;
}

/* ------------------------------------------------------------------ */
/* 0. Built-in registry wiring                                         */
/* ------------------------------------------------------------------ */

describe('Classic 10-Stage Campaign — built-in CONTENT_REGISTRY wiring', () => {
  it('ships the authored classic_s1..classic_s10 arc with the canonical stage meta, boss arc, 20-col tilemaps and Act salvage ladder', () => {
    expect(CONTENT_REGISTRY.classicSectorOrder).toEqual([...CLASSIC_SECTOR_ORDER]);
    expect(CLASSIC_SECTOR_ORDER).toHaveLength(10);
    expect(CLASSIC_STAGE_META.map((meta) => meta.sectorId)).toEqual([...CLASSIC_SECTOR_ORDER]);
    expect(ACT_SALVAGE_LADDER_BPS).toHaveLength(CLASSIC_SECTOR_ORDER.length);
    CLASSIC_SECTOR_ORDER.forEach((sectorId, i) => {
      const meta = CLASSIC_STAGE_META[i]!;
      const sector = CONTENT_REGISTRY.classicSectors![sectorId];
      const label = `${sectorId} (${meta.displayName})`;
      expect(sector.id, label).toBe(sectorId);
      expect(sector.index, label).toBe(i);
      expect(sector.displayName, label).toBe(meta.displayName);
      expect(sector.bossId, label).toBe(meta.bossId);
      expect(sector.trackId, label).toBe(meta.trackId);
      expect(sector.actIndex, label).toBe(i < 4 ? 1 : i < 7 ? 2 : 3);
      expect(sector.actSalvageBps, label).toBe(ACT_SALVAGE_LADDER_BPS[i]);
      const [map, boss] = sector.segments;
      expect(map?.kind, label).toBe('scroll_map');
      if (meta.bossId === null) {
        expect(sector.segments, label).toHaveLength(1);
        expect(boss, label).toBeUndefined();
      } else {
        expect(sector.segments, label).toHaveLength(2);
        expect(boss?.kind, label).toBe('boss');
        expect(boss?.kind === 'boss' ? boss.bossId : null, label).toBe(meta.bossId);
      }
      expect(sector.tilemap?.cols, label).toBe(20);
      expect(sector.tilemap?.biomeId, label).toBe(meta.biomeId);
      expect(map?.kind === 'scroll_map' ? map.totalScrollPx : 0, label).toBe(
        sector.tilemap!.rows * sector.tilemap!.rowHeightPx,
      );
      expect(sector.tilemap?.tiles, label).toHaveLength(sector.tilemap!.rows * 20);
    });
  });
});

/* ------------------------------------------------------------------ */
/* (a) Stage 1 — Starter MK-I Lv 1 Spread live playtest               */
/* ------------------------------------------------------------------ */

describe('Classic 10-Stage Campaign — (a) Stage 1 AIRBASE ASSAULT Starter MK-I Lv 1 Spread playtest (Takeoff + 2 Mini-Bosses, No End Boss)', () => {
  const stage1 = (hooks?: FlightHooks): CampaignFlight =>
    flyClassicCampaign({ weaponId: STAGE1_WEAPON, maxSectorIndex: 0, maxTicks: STAGE1_MAX_TICKS, ...(hooks !== undefined ? { hooks } : {}) });
  let plain: CampaignFlight | null = null;

  it('clears Stage 1 (no end boss, 2 Heavy Super-Tank mini-bosses) with zero timeouts, <= 2 deaths, >= 60% stage kills, <= 60 peak bullets, zero NaN — bit-identical across 2 runs', { timeout: 120_000 }, () => {
    const first = stage1();
    plain = first;
    const { world } = first;
    const stage = first.stages[0]!;
    const summary = stageSummary(stage);
    console.log(`[classicCampaignLive] stage1 ${STAGE1_WEAPON}: total=${world.tick}t ${summary} peakBullets=${stage.peakBullets}`);
    expect(world.phase, summary).toBe('Victory');
    expect(first.snapshotTick).toBe(-1);
    expect(first.stages, summary).toHaveLength(1);
    expect(stage.sectorId, summary).toBe('classic_s1');
    expect(stage.bossId, summary).toBeNull();
    expect(stage.bossDefeated, summary).toBe(false);
    expect(stage.bossTimedOut, summary).toBe(false);
    expect(stage.bossTicks, summary).toBe(0);
    expect(world.boss.bossId, summary).toBeNull();
    // Zero deaths, or at most two deaths with positive lives remaining.
    expect(stage.deaths, summary).toBeLessThanOrEqual(2);
    expect(world.players[0].status, summary).toBe('Alive');
    expect(world.players[0].lives, summary).toBeGreaterThan(0);
    // Lv 1 Spread melts Stage 1: strong stage clear rate and clean bullet density.
    expect(stage.stageSpawned, summary).toBeGreaterThan(60);
    expect(stage.stageKills / stage.stageSpawned, summary).toBeGreaterThanOrEqual(0.6);
    expect(stage.peakStageBullets, summary).toBeLessThanOrEqual(60);
    expect(stage.peakBullets, summary).toBeLessThanOrEqual(75);
    // Power curve: early Red Blimps lift the starter to at least Lv 2 during Stage 1.
    expect(stage.weaponLevelAtBoss, summary).toBeGreaterThanOrEqual(2);
    // Act I Salvage: Stage 1 banks its earnings at the 10_000 bps multiplier.
    expect(stage.actSalvageBps, summary).toBe(10_000);
    expect(stage.bankedSalvage, summary).toBeGreaterThan(0);
    expect(stage.bankedSalvage, summary).toBe(stage.expectedBankedSalvage);
    // Stage 1 authors exactly 1 linked Heavy Landship (r108) with 2 welded turret pods.
    expect(first.stats.linkedHulls, summary).toBe(1);
    expect(first.stats.linkedMounts, summary).toBe(2);
    expect(first.stats.groundSpawned, summary).toBeGreaterThan(20);

    // The whole stage is a pure function of the content and the pilot policy.
    const second = stage1();
    const twinSummary = stageSummary(second.stages[0]!);
    expect(second.world.phase, twinSummary).toBe('Victory');
    expect(second.world.tick, twinSummary).toBe(world.tick);
    expect(second.stages, twinSummary).toEqual(first.stages);
    expect(second.retrofitCommands, twinSummary).toEqual(first.retrofitCommands);
    expect(second.stats, twinSummary).toEqual(first.stats);
    expect(second.stateHash, twinSummary).toBe(first.stateHash);
    expect(second.serialized, twinSummary).toEqual(first.serialized);
  });

  it('clone / serialize / deserialize / hash round-trip mid-stage (linked landship pods + spline flock live) continues bit-identically to the plain run', { timeout: 120_000 }, () => {
    let podsAtSnapshot = 0;
    const hooks: FlightHooks = {
      snapshotWhen: (world): boolean => {
        if (world.boss.active || world.timeline.segmentKind !== 'scroll_map') return false;
        let pods = 0;
        let spliners = 0;
        for (const e of world.pools.enemies) {
          if (!e.active || e.bossPartId !== null) continue;
          if (e.parentEnemyUid >= 0) pods += 1;
          else if (e.path === 'spline') spliners += 1;
        }
        if (pods >= 2 && spliners >= 1) podsAtSnapshot = pods;
        return podsAtSnapshot > 0;
      },
      snapshot: (world): WorldState => {
        const hash = computeStateHash(world);
        const serialized = serializeWorldState(world);
        const clone = cloneWorldState(world);
        expect(clone).not.toBe(world);
        expect(computeStateHash(clone)).toBe(hash);
        expect(serializeWorldState(clone)).toEqual(serialized);
        const restored = deserializeWorldState(JSON.parse(JSON.stringify(serialized)) as unknown);
        expect(computeStateHash(restored)).toBe(hash);
        expect(serializeWorldState(restored)).toEqual(serialized);
        expect(restored.timeline.sectorId).toBe('classic_s1');
        expect(restored.timeline.segmentKind).toBe('scroll_map');
        // The flight continues on the deserialized copy.
        return restored;
      },
    };
    const roundTripped = stage1(hooks);
    const stage = roundTripped.stages[0]!;
    const summary = `snapshotTick=${roundTripped.snapshotTick} ${stageSummary(stage)}`;
    expect(roundTripped.snapshotTick, 'mid-stage round-trip actually happened').toBeGreaterThan(0);
    expect(podsAtSnapshot, summary).toBeGreaterThanOrEqual(2);
    expect(roundTripped.world.phase, summary).toBe('Victory');
    expect(roundTripped.world.boss.timedOut, summary).toBe(false);
    expect(roundTripped.stats.linkedHulls, summary).toBe(1);
    expect(roundTripped.stats.linkedMounts, summary).toBe(2);

    // Bit-identical to a plain flight that never round-tripped.
    const reference = plain ?? stage1();
    expect(roundTripped.world.tick, summary).toBe(reference.world.tick);
    expect(roundTripped.stages, summary).toEqual(reference.stages);
    expect(roundTripped.stats, summary).toEqual(reference.stats);
    expect(roundTripped.stateHash, summary).toBe(reference.stateHash);
    expect(roundTripped.serialized, summary).toEqual(reference.serialized);
  });
});

/* ------------------------------------------------------------------ */
/* (b) Full 10-Stage arc — Starter MK-I baseline across ALL 5 WEAPONS */
/* ------------------------------------------------------------------ */

describe('Classic 10-Stage Campaign — (b) Full 10-Stage Starter MK-I baseline playtest across ALL 5 WEAPONS', () => {
  const flights = new Map<WeaponId, CampaignFlight>();
  const flightFor = (weaponId: WeaponId): CampaignFlight => {
    const cached = flights.get(weaponId);
    if (cached !== undefined) return cached;
    const flight = flyClassicCampaign({ weaponId });
    flights.set(weaponId, flight);
    return flight;
  };

  for (const weaponId of ALL_FIVE_WEAPONS) {
    it(`${weaponId}: clears classic_s1 -> ... -> classic_s10 -> Victory (trueClear), all 9 unique bosses (S1 no-boss), ZERO timeouts, Act I/II/III Salvage 10_000 -> 13_000 -> 16_000 bps`, { timeout: 180_000 }, () => {
      const flight = flightFor(weaponId);
      const { world } = flight;
      console.log(telemetryLine(weaponId, flight));
      const summary = `${weaponId} [${flight.stages.map(stageSummary).join(' ')}]`;
      expect(world.phase, summary).toBe('Victory');
      expect(flight.snapshotTick).toBe(-1);
      expect(flight.stages.map((s) => s.sectorId), summary).toEqual([...CLASSIC_SECTOR_ORDER]);
      expect(flight.stages.map((s) => s.bossId), summary).toEqual(EXPECTED_BOSS_IDS);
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
        // Act I -> II -> III Salvage ladder resolved live on every sector hand-over.
        expect(stage.actSalvageBps, `${label} Act Salvage bps`).toBe(ACT_SALVAGE_LADDER_BPS[i]);
        expect(stage.bankedSalvage, `${label} banked Act-scaled Salvage`).toBeGreaterThan(0);
        expect(stage.bankedSalvage, `${label} live Act Salvage composition`).toBe(stage.expectedBankedSalvage);
      }
      expect(world.timeline.sectorIndex, summary).toBe(LAST_SECTOR_INDEX);
      expect(world.timeline.sectorId, summary).toBe('classic_s10');
      expect(world.boss.defeated, summary).toBe(true);
      expect(world.boss.timedOut, summary).toBe(false);
      expect(world.boss.bossId, summary).toBe('boss_c10_mega_fortress');
      expect(world.economy.trueClear, summary).toBe(true);
      expect(world.economy.bankedRewards.trueClear, summary).toBe(true);
      expect([...world.economy.bankedRewards.clearedBossIds].sort(), summary).toEqual([...UNIQUE_BOSS_IDS]);
      expect(world.players[0].status, summary).toBe('Alive');
      expect(flight.finalWeaponLevel, `${summary} final weapon level`).toBeGreaterThanOrEqual(5);
      expect(flight.finalWeaponLevel, `${summary} final weapon level`).toBeLessThanOrEqual(MAX_WEAPON_LEVEL);
      // Nine post-stage drafts (one per non-final stage) plus in-stage Zeppelin / Bomb Depot crates.
      expect(flight.retrofitCommands.length, summary).toBeGreaterThanOrEqual(9);
      expect(flight.retrofitCommands.every((cmd) => cmd.action === 'pick_0' && cmd.pilot === 0), summary).toBe(true);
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
  }

  for (const weaponId of REPLAY_WEAPONS) {
    it(`${weaponId}: replays the whole 10-stage arc bit-identically across 2 independent runs`, { timeout: 180_000 }, () => {
      const first = flightFor(weaponId);
      const second = flyClassicCampaign({ weaponId });
      const summary = `${weaponId} total=${first.world.tick}t vs ${second.world.tick}t`;
      expect(second.world.phase, summary).toBe('Victory');
      expect(second.world.tick, `${summary} deterministic clear tick`).toBe(first.world.tick);
      expect(second.stages, `${summary} deterministic telemetry`).toEqual(first.stages);
      expect(second.retrofitCommands, `${summary} deterministic drafts`).toEqual(first.retrofitCommands);
      expect(second.stats, `${summary} deterministic live stats`).toEqual(first.stats);
      expect(second.totalDeaths, summary).toBe(first.totalDeaths);
      expect(second.finalWeaponLevel, summary).toBe(first.finalWeaponLevel);
      expect(second.stateHash, `${summary} deterministic final hash`).toBe(first.stateHash);
      expect(second.serialized, `${summary} deterministic serialized state`).toEqual(first.serialized);
    });
  }
});

/* ------------------------------------------------------------------ */
/* (c) All-10-Stage Live Tilemap Alignment & Smoke Gate               */
/* ------------------------------------------------------------------ */

interface SmokeFlight {
  readonly world: WorldState;
  readonly stats: LiveStats;
  readonly tickAfterSmoke: number;
  readonly sectorAfterSmoke: ClassicSectorId;
  readonly segmentKindAfterSmoke: string;
  readonly retrofitCommands: readonly RetrofitCommand[];
}

/**
 * Flies 300 ticks of `sectorIndex` on a deep life reserve with the full live observer, then keeps flying until
 * the stage's first turret-linked hull and both of its pods have been welded for `SMOKE_LINKED_WELD_TICKS`
 * ticks (the stages field their first linked vehicle anywhere between 144 px (S8) and 2_648 px (S2) of scroll).
 */
function flySmokeStage(sectorIndex: number): SmokeFlight {
  const sectorId = CLASSIC_SECTOR_ORDER[sectorIndex]!;
  const world = launchClassicWorld(sectorIndex, STAGE1_WEAPON, LAST_SECTOR_INDEX, SURVEY_LIVES);
  const observer = new LiveObserver();
  const retrofitCommands: RetrofitCommand[] = [];
  const step = (): void => {
    if (world.phase === 'RetrofitOffer') {
      if (!resolveRetrofitOffers(world, retrofitCommands)) throw new Error(`${sectorId}: stuck RetrofitOffer at tick ${world.tick}`);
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
  return { world, stats: observer.stats, tickAfterSmoke, sectorAfterSmoke, segmentKindAfterSmoke, retrofitCommands };
}

describe('Classic 10-Stage Campaign — (c) All-10-Stage Live Tilemap Alignment & Smoke Gate', () => {
  for (const [stageIndex, sectorId] of CLASSIC_SECTOR_ORDER.entries()) {
    const meta = CLASSIC_STAGE_META[stageIndex]!;
    it(`${sectorId} (${meta.displayName}): 300 ticks zero NaN, every ground spawn on its authored tile, linked turret pods welded`, { timeout: 60_000 }, () => {
      const smoke = flySmokeStage(stageIndex);
      const { stats } = smoke;
      const label = `${sectorId} tick=${smoke.world.tick} ${JSON.stringify(stats)}`;
      // 300 live ticks of the real stage: still Playing the same scroll_map, zero NaN / out-of-envelope coords.
      expect(smoke.tickAfterSmoke, label).toBeGreaterThanOrEqual(SMOKE_TICKS);
      expect(smoke.sectorAfterSmoke, label).toBe(sectorId);
      expect(smoke.segmentKindAfterSmoke, label).toBe('scroll_map');
      expect(smoke.world.phase, label).toBe('Playing');
      expect(smoke.world.timeline.sectorId, label).toBe(sectorId);
      expect(smoke.world.timeline.isBossSegment, label).toBe(false);
      // Every live ground spawn sat on its authored landmark surface (the observer throws on the first miss).
      expect(stats.spawned, label).toBeGreaterThan(0);
      expect(stats.groundSpawned, label).toBeGreaterThanOrEqual(1);
      expect(stats.splineSpawned, label).toBeGreaterThan(0);
      // Linked multi-turret vehicle: exactly two pods welded to their parent hull on every live tick.
      expect(stats.linkedHulls, label).toBeGreaterThanOrEqual(1);
      expect(stats.linkedMounts, label).toBe(stats.linkedHulls * 2);
      expect(stats.weldedTicks, label).toBeGreaterThanOrEqual(60);
      expect(stats.maxActive, label).toBeGreaterThan(0);
      expect(smoke.world.boss.active, label).toBe(false);
      console.log(
        `[classicCampaignLive] smoke ${sectorId} (${meta.displayName}): tick=${smoke.world.tick} spawned=${stats.spawned} ground=${stats.groundSpawned} (sea=${stats.seaSpawned}, bridge=${stats.bridgeSpawned}) spline=${stats.splineSpawned} linkedHulls=${stats.linkedHulls} linkedMounts=${stats.linkedMounts} weldedTicks=${stats.weldedTicks} maxActive=${stats.maxActive}`,
      );
    });
  }
});
