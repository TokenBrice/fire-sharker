/**
 * Fire Sharker — Headless Balance Measurement & Counterfactual Sweep Harness (`balanceHarness.ts`).
 *
 * Test-side only (zero edits under `src/`). Runs `HumanBotController` (or existing `campaignBots`) across
 * Core 6-sector and Classic 10-stage campaigns, collecting per-stage and per-boss telemetry, enemy TTK
 * distributions, on-screen enemy accumulation, death location distributions, and arrival builds vs par.
 *
 * Counterfactual sweeps override `ContentRegistry` in memory (never mutating `CONTENT_REGISTRY` or `src/`).
 */
import { CLASSIC_PAR_BUILD_BY_STAGE, CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { resolveKitAtPar, type DoctrineKitId } from '@content/doctrineKits';
import { PAR_BUILD_BY_SECTOR, type ParBuild } from '@content/draftSchedule';
import { ENEMIES } from '@content/enemies';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  isClassicSectorId,
  resolveSectorDef,
  type BossDef,
  type BossId,
  type CampaignSectorId,
  type ClassicSectorId,
  type ContentRegistry,
  type EnemyDef,
  type EnemyId,
  type SectorDef,
  type SectorId,
  type SpawnEventDef,
  type WeaponId,
} from '@content/types';
import type { PracticeBuildSnapshot } from '@content/v07SimTypes';
import { PLAYFIELD_H_FX, PLAYFIELD_W_FX, TICK_HZ } from '@sim/constants';
import { stepWorld, type StepOptions } from '@sim/step';
import { OVERHAUL_MASK } from '@sim/state/pilotStats';
import { campaignSectorIndexOf, INPUT_BIT, type WorldState } from '@sim/state/world';
import { createV07WorldInit, createWorldFromV07Init } from './campaignBots';
import {
  HumanBotController,
  pickRefitOfferForHuman,
  resolveHumanParams,
  type HumanBotParams,
  type HumanRunOptions,
  type HumanSkillPreset,
} from './humanBots';

/* ------------------------------------------------------------------ */
/* Shared constants                                                    */
/* ------------------------------------------------------------------ */

export const ALL_WEAPONS: readonly WeaponId[] = [
  'wpn_flamer',
  'wpn_beam',
  'wpn_spread',
  'wpn_seeker',
  'wpn_flame',
  'wpn_chakram',
];

export const ALL_PRESETS: readonly HumanSkillPreset[] = ['novice', 'average', 'skilled'];

export const DEFAULT_SEEDS_12: readonly number[] = [
  101, 202, 303, 404, 505, 606, 707, 808, 909, 1010, 1111, 1212,
];

export const KIT_BY_WEAPON: Readonly<Record<WeaponId, DoctrineKitId>> = {
  wpn_spread: 'kit_spread_buckshot',
  wpn_flame: 'kit_flame_lance',
  wpn_beam: 'kit_beam_rail',
  wpn_seeker: 'kit_seeker_vector',
  wpn_flamer: 'kit_flamer_dragon',
  wpn_chakram: 'kit_chakram_sawlance',
};

export function popcount(mask: number): number {
  let n = 0;
  let m = mask;
  while (m !== 0) {
    m &= m - 1;
    n += 1;
  }
  return n;
}

export function parBuildForSector(sectorId: CampaignSectorId): ParBuild {
  if (isClassicSectorId(sectorId)) {
    const idx = CLASSIC_SECTOR_ORDER.indexOf(sectorId);
    return CLASSIC_PAR_BUILD_BY_STAGE[idx]!;
  }
  const idx = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
  return PAR_BUILD_BY_SECTOR[idx]!;
}

/**
 * Builds a par `PracticeBuildSnapshot` for stage-isolated probes (using the stage's arrival par build).
 * Note: `PAR_BUILD_BY_SECTOR[0]` has `parWeaponLevel: 3` (meant for S1 boss / Drop-In), whereas a fresh
 * campaign starts Sector 1 / Classic Stage 1 at Lv 1. Pass `useCampaignStartForFirstStage: true` to keep Lv 1 on stage 0.
 */
export function buildParSnapshot(
  sectorId: CampaignSectorId,
  weaponId: WeaponId,
  useCampaignStartForFirstStage = true,
): PracticeBuildSnapshot {
  const isFirst = sectorId === 'sec_1_emerald_foothills' || sectorId === 'classic_s1';
  if (useCampaignStartForFirstStage && isFirst) {
    return { weaponId, weaponLevel: 1, upgradeMask: 0, modules: [] };
  }
  const par = parBuildForSector(sectorId);
  const build = resolveKitAtPar(KIT_BY_WEAPON[weaponId], par.parOverhaulCount, par.parModuleCount);
  return {
    weaponId,
    weaponLevel: par.parWeaponLevel,
    upgradeMask: build.upgradeMask,
    modules: build.modules,
  };
}

/* ------------------------------------------------------------------ */
/* Per-stage & per-run telemetry types                                 */
/* ------------------------------------------------------------------ */

export interface EnemyTtkStat {
  readonly enemyId: string;
  spawned: number;
  killed: number;
  leaked: number;
  /** Ticks from first damage taken to death (killed units only). */
  readonly hitToKillTicks: number[];
  /** Ticks from first on-screen visibility to death (killed units only). */
  readonly visToKillTicks: number[];
}

export interface StageTelemetry {
  readonly sectorId: CampaignSectorId;
  readonly sectorIndex: number;
  cleared: boolean;
  diedHere: boolean;
  diedInBoss: boolean;
  /** Approximate stage progress [0..1] when death occurred (or 1 if reached boss / cleared). */
  deathStageFraction: number;

  // Build & resources on arrival (first Playing tick after any preceding Refit Bay)
  arrivalWeaponLevel: number;
  arrivalOverhauls: number;
  arrivalModules: number;
  arrivalLives: number;
  arrivalBombs: number;

  // Build & resources at stage exit (clear or death)
  exitWeaponLevel: number;
  exitOverhauls: number;
  exitModules: number;
  exitLives: number;
  exitBombs: number;

  // Stage combat metrics (pre-boss)
  stageTicks: number;
  enemiesSpawned: number;
  enemiesKilled: number;
  enemiesLeaked: number;
  killedPct: number;
  leakedPerMin: number;
  onScreenMean: number;
  onScreenP90: number;
  onScreenMax: number;
  stageShatters: number;
  stageDeaths: number;
  stageHitsPerMin: number;
  stageBombsUsed: number;
  /** Mean weapon level held during stage ticks (weighted by ticks). */
  meanStageWeaponLevel: number;
  /** Per-enemy-type TTK & kill counts for this stage. */
  enemyStats: Record<string, EnemyTtkStat>;

  // Boss metrics
  bossId: BossId | null;
  bossSpawned: boolean;
  bossDefeated: boolean;
  bossTimedOut: boolean;
  bossArrivalWeaponLevel: number;
  bossArrivalOverhauls: number;
  bossArrivalModules: number;
  /** Pure engaged boss fight ticks (`world.boss.elapsedTicks`). */
  bossFightTicks: number;
  /** Total boss encounter wall ticks (spawn -> sector advance/end). */
  bossEncounterTicks: number;
  bossHitStopTicks: number;
  bossShatters: number;
  bossDeaths: number;
  bossBombsUsed: number;
}

export interface RunTelemetry {
  readonly campaign: 'core' | 'classic';
  readonly weaponId: WeaponId;
  readonly preset: HumanSkillPreset;
  readonly seed: number;
  readonly outcome: 'Victory' | 'GameOver' | 'Timeout';
  readonly totalTicks: number;
  readonly score: number;
  readonly totalKills: number;
  readonly totalDeaths: number;
  readonly totalShatters: number;
  readonly totalBombsUsed: number;
  readonly finalWeaponLevel: number;
  readonly finalOverhauls: number;
  readonly finalModules: number;
  readonly livesLeft: number;
  readonly bombsLeft: number;
  readonly deathSectorId: CampaignSectorId | null;
  readonly deathInBoss: boolean;
  readonly deathPhaseLabel: string;
  readonly stages: readonly StageTelemetry[];
}

/* ------------------------------------------------------------------ */
/* Live enemy tracker (for kills, leaks, TTK)                          */
/* ------------------------------------------------------------------ */

interface LiveEnemyTrack {
  readonly enemyId: string;
  readonly slotIndex: number;
  readonly spawnTick: number;
  visTick: number;
  firstHitTick: number;
  lastHpSub: number;
  seenTick: number;
}

function approxStageDurationTicks(sector: SectorDef<CampaignSectorId>): number {
  let ticks = 0;
  for (const seg of sector.segments) {
    if (seg.kind === 'fixed_set_piece') ticks += seg.durationTicks;
    else if (seg.kind === 'scroll_map') ticks += Math.round((seg.totalScrollPx * 256) / Math.max(1, seg.scrollSpeedFx));
    else if (seg.kind === 'elastic_transit') ticks += 900;
  }
  return Math.max(1, ticks);
}

function percentileSorted(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx]!;
}

/* ------------------------------------------------------------------ */
/* Main telemetry runner                                               */
/* ------------------------------------------------------------------ */

export function runHumanTelemetry(
  opts: HumanRunOptions,
  observeInput?: (world: Readonly<WorldState>, mask: number) => void,
): RunTelemetry {
  const registry = opts.registry ?? CONTENT_REGISTRY;
  const params: HumanBotParams = resolveHumanParams(opts.preset, opts.paramsOverride);
  const startIdx = campaignSectorIndexOf(registry, opts.startSectorId);
  const maxSectorIndex = opts.maxSectorIndex ?? startIdx;
  const maxTicks = opts.maxTicks ?? (maxSectorIndex - startIdx + 1) * 18_000;
  const isClassic = isClassicSectorId(opts.startSectorId);

  const init = createV07WorldInit({
    seed: opts.seed,
    sectorId: opts.startSectorId,
    registry,
    weapons: [opts.p1WeaponId, null],
    startWeaponLevel: opts.startWeaponLevel ?? 1,
    maxSectorIndex,
    threatRank: opts.threatRank ?? 0,
    practiceSnapshot: opts.practiceSnapshot,
    rules: opts.startSegmentIndex !== undefined ? { startSegmentIndex: opts.startSegmentIndex } : undefined,
  });
  const world = createWorldFromV07Init(init, registry);
  const stepOpts: StepOptions = { maxSectorIndex };
  const bot = new HumanBotController(params, opts.seed);

  const stages: StageTelemetry[] = [];

  // Per-stage mutable accumulators
  let curStage: StageTelemetry | null = null;
  let stageStartTick = 0;
  let stageExpectedTicks = 1;
  let stageWeaponLevelSum = 0;
  let onScreenCounts: number[] = [];
  let stageTracks = new Map<number, LiveEnemyTrack>();
  let stageStartShatters = 0;
  let stageStartDeaths = 0;
  let stageStartBombs = 0;
  let bossSpawnTick = -1;
  let bossStartShatters = 0;
  let bossStartDeaths = 0;
  let bossStartBombs = 0;
  let curBossHitStop = 0;
  let curBossDefeated = false;
  let curBossTimedOut = false;
  let curBossElapsed = 0;

  const ensureEnemyStat = (st: StageTelemetry, enemyId: string): EnemyTtkStat => {
    let s = st.enemyStats[enemyId];
    if (!s) {
      s = { enemyId, spawned: 0, killed: 0, leaked: 0, hitToKillTicks: [], visToKillTicks: [] };
      st.enemyStats[enemyId] = s;
    }
    return s;
  };

  const openStage = (w: WorldState): StageTelemetry => {
    const p = w.players[0];
    const sid = w.timeline.sectorId;
    const def = resolveSectorDef(registry, sid);
    curStage = {
      sectorId: sid,
      sectorIndex: w.timeline.sectorIndex,
      cleared: false,
      diedHere: false,
      diedInBoss: false,
      deathStageFraction: 1,
      arrivalWeaponLevel: p.weaponLevel,
      arrivalOverhauls: popcount(p.upgradeMask & OVERHAUL_MASK),
      arrivalModules: p.modules.length,
      arrivalLives: p.lives,
      arrivalBombs: p.bombs,
      exitWeaponLevel: p.weaponLevel,
      exitOverhauls: popcount(p.upgradeMask & OVERHAUL_MASK),
      exitModules: p.modules.length,
      exitLives: p.lives,
      exitBombs: p.bombs,
      stageTicks: 0,
      enemiesSpawned: 0,
      enemiesKilled: 0,
      enemiesLeaked: 0,
      killedPct: 0,
      leakedPerMin: 0,
      onScreenMean: 0,
      onScreenP90: 0,
      onScreenMax: 0,
      stageShatters: 0,
      stageDeaths: 0,
      stageHitsPerMin: 0,
      stageBombsUsed: 0,
      meanStageWeaponLevel: p.weaponLevel,
      enemyStats: {},
      bossId: def.bossId,
      bossSpawned: false,
      bossDefeated: false,
      bossTimedOut: false,
      bossArrivalWeaponLevel: p.weaponLevel,
      bossArrivalOverhauls: popcount(p.upgradeMask & OVERHAUL_MASK),
      bossArrivalModules: p.modules.length,
      bossFightTicks: 0,
      bossEncounterTicks: 0,
      bossHitStopTicks: 0,
      bossShatters: 0,
      bossDeaths: 0,
      bossBombsUsed: 0,
    };
    stageStartTick = w.tick;
    stageExpectedTicks = approxStageDurationTicks(def);
    stageWeaponLevelSum = 0;
    onScreenCounts = [];
    stageTracks = new Map<number, LiveEnemyTrack>();
    stageStartShatters = p.stats.shatters;
    stageStartDeaths = p.stats.deaths;
    stageStartBombs = p.stats.bombsUsed;
    bossSpawnTick = -1;
    bossStartShatters = p.stats.shatters;
    bossStartDeaths = p.stats.deaths;
    bossStartBombs = p.stats.bombsUsed;
    curBossHitStop = 0;
    curBossDefeated = false;
    curBossTimedOut = false;
    curBossElapsed = 0;
    return curStage;
  };

  const closeStage = (w: WorldState, cleared: boolean, died: boolean): void => {
    if (!curStage) return;
    const p = w.players[0];
    curStage.cleared = cleared;
    curStage.diedHere = died;
    curStage.diedInBoss = died && bossSpawnTick >= 0;
    curStage.exitWeaponLevel = p.weaponLevel;
    curStage.exitOverhauls = popcount(p.upgradeMask & OVERHAUL_MASK);
    curStage.exitModules = p.modules.length;
    curStage.exitLives = p.lives;
    curStage.exitBombs = p.bombs;

    const endTick = w.tick;
    const stTicks = bossSpawnTick >= 0 ? bossSpawnTick - stageStartTick : endTick - stageStartTick;
    curStage.stageTicks = Math.max(0, stTicks);
    curStage.deathStageFraction =
      !died ? 1 : bossSpawnTick >= 0 ? 1 : Math.min(1, curStage.stageTicks / stageExpectedTicks);

    // Flush any remaining live tracks (if stage ended due to death, they were neither killed nor leaked yet)
    if (cleared) {
      for (const tr of stageTracks.values()) {
        const slot = w.pools.enemies[tr.slotIndex];
        const wasKilled = tr.lastHpSub <= 0 || (slot !== undefined && slot.uid === -1);
        if (wasKilled) {
          curStage.enemiesKilled += 1;
          ensureEnemyStat(curStage, tr.enemyId).killed += 1;
        }
      }
    }
    stageTracks.clear();

    const stageMins = curStage.stageTicks / (TICK_HZ * 60);
    curStage.killedPct = curStage.enemiesSpawned > 0 ? (curStage.enemiesKilled / curStage.enemiesSpawned) * 100 : 100;
    curStage.leakedPerMin = stageMins > 0 ? curStage.enemiesLeaked / stageMins : 0;

    if (onScreenCounts.length > 0) {
      let sum = 0;
      let maxV = 0;
      for (let i = 0; i < onScreenCounts.length; i++) {
        const v = onScreenCounts[i]!;
        sum += v;
        if (v > maxV) maxV = v;
      }
      onScreenCounts.sort((a, b) => a - b);
      curStage.onScreenMean = sum / onScreenCounts.length;
      curStage.onScreenP90 = percentileSorted(onScreenCounts, 0.9);
      curStage.onScreenMax = maxV;
    }

    if (bossSpawnTick >= 0) {
      curStage.stageShatters = bossStartShatters - stageStartShatters;
      curStage.stageDeaths = bossStartDeaths - stageStartDeaths;
      curStage.stageBombsUsed = bossStartBombs - stageStartBombs;
      curStage.bossShatters = p.stats.shatters - bossStartShatters;
      curStage.bossDeaths = p.stats.deaths - bossStartDeaths;
      curStage.bossBombsUsed = p.stats.bombsUsed - bossStartBombs;
      curStage.bossDefeated = curBossDefeated || w.boss.defeated;
      curStage.bossTimedOut = curBossTimedOut || w.boss.timedOut;
      curStage.bossFightTicks = Math.max(curBossElapsed, w.boss.elapsedTicks);
      curStage.bossEncounterTicks = endTick - bossSpawnTick;
      curStage.bossHitStopTicks = curBossHitStop;
    } else {
      curStage.stageShatters = p.stats.shatters - stageStartShatters;
      curStage.stageDeaths = p.stats.deaths - stageStartDeaths;
      curStage.stageBombsUsed = p.stats.bombsUsed - stageStartBombs;
    }

    curStage.stageHitsPerMin = stageMins > 0 ? (curStage.stageShatters + curStage.stageDeaths) / stageMins : 0;
    curStage.meanStageWeaponLevel =
      onScreenCounts.length > 0 ? stageWeaponLevelSum / onScreenCounts.length : curStage.arrivalWeaponLevel;

    stages.push(curStage);
    curStage = null;
  };

  while (world.tick < maxTicks) {
    if (world.phase === 'RefitOffer' && world.refitOffer.active) {
      const applied = pickRefitOfferForHuman(world, opts.seed, registry);
      if (applied.length === 0) break;
      continue;
    }
    if (world.phase !== 'Playing') break;

    const activeStage = curStage ?? openStage(world);

    const prevSectorIndex = world.timeline.sectorIndex;
    const frozenStep = world.hitStopTicks > 0;
    const input = bot.nextInput(world, 0, registry);
    const mask = opts.firePolicy === 'continuous' ? input | INPUT_BIT.FIRE : input;
    observeInput?.(world, mask);
    stepWorld(world, mask, 0, registry, stepOpts);

    if (frozenStep && bossSpawnTick >= 0) curBossHitStop += 1;

    // Detect boss spawn
    if (bossSpawnTick < 0 && world.boss.active) {
      bossSpawnTick = world.tick;
      const p = world.players[0];
      bossStartShatters = p.stats.shatters;
      bossStartDeaths = p.stats.deaths;
      bossStartBombs = p.stats.bombsUsed;
      activeStage.bossSpawned = true;
      activeStage.bossId = world.boss.bossId;
      activeStage.bossArrivalWeaponLevel = p.weaponLevel;
      activeStage.bossArrivalOverhauls = popcount(p.upgradeMask & OVERHAUL_MASK);
      activeStage.bossArrivalModules = p.modules.length;
    }

    if (world.boss.active || world.boss.defeated || world.boss.timedOut) {
      if (world.boss.elapsedTicks > curBossElapsed) curBossElapsed = world.boss.elapsedTicks;
      if (world.boss.defeated) curBossDefeated = true;
      if (world.boss.timedOut) curBossTimedOut = true;
    }

    // Track pre-boss stage enemies (on-screen accumulation, kills, leaks, per-enemy TTK)
    if (bossSpawnTick < 0) {
      const enemies = world.pools.enemies;
      const nowTick = world.tick;
      let visibleCount = 0;

      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i]!;
        if (!e.active || e.bossPartId !== null || e.isBossAdd) continue;

        const isVis = e.x >= 0 && e.x <= PLAYFIELD_W_FX && e.y >= 0 && e.y <= PLAYFIELD_H_FX && e.leadInTicks <= 0;
        if (isVis) visibleCount += 1;

        let tr = stageTracks.get(e.uid);
        if (!tr) {
          const id = e.enemyId ?? 'unknown';
          tr = {
            enemyId: id,
            slotIndex: i,
            spawnTick: nowTick,
            visTick: isVis ? nowTick : -1,
            firstHitTick: e.hpSub < e.maxHpSub ? nowTick : -1,
            lastHpSub: e.hpSub,
            seenTick: nowTick,
          };
          stageTracks.set(e.uid, tr);
          activeStage.enemiesSpawned += 1;
          ensureEnemyStat(activeStage, id).spawned += 1;
        } else {
          tr.seenTick = nowTick;
          if (isVis && tr.visTick < 0) tr.visTick = nowTick;
          if (tr.firstHitTick < 0 && e.hpSub < tr.lastHpSub) tr.firstHitTick = nowTick;
          tr.lastHpSub = e.hpSub;
        }
      }

      // Check despawned enemies (killed vs leaked)
      for (const [uid, tr] of stageTracks) {
        if (tr.seenTick === nowTick) continue;
        const slot = enemies[tr.slotIndex];
        const killed = tr.lastHpSub <= 0 || (slot !== undefined && slot.uid === uid && slot.hpSub <= 0);
        const stat = ensureEnemyStat(activeStage, tr.enemyId);
        if (killed) {
          activeStage.enemiesKilled += 1;
          stat.killed += 1;
          // A lethal first hit removes the slot before the next live-enemy scan.
          stat.hitToKillTicks.push(tr.firstHitTick < 0 ? 1 : Math.max(1, nowTick - tr.firstHitTick));
          if (tr.visTick >= 0) stat.visToKillTicks.push(Math.max(1, nowTick - tr.visTick));
        } else {
          activeStage.enemiesLeaked += 1;
          stat.leaked += 1;
        }
        stageTracks.delete(uid);
      }

      onScreenCounts.push(visibleCount);
      stageWeaponLevelSum += world.players[0].weaponLevel;
    }

    // Sector advanced! Close the just-cleared stage; the new stage opens on its first Playing tick (after Refit Bay).
    if (world.timeline.sectorIndex !== prevSectorIndex) {
      closeStage(world, true, false);
    }
  }

  const outcome: 'Victory' | 'GameOver' | 'Timeout' =
    world.phase === 'Victory' ? 'Victory' : world.phase === 'GameOver' ? 'GameOver' : 'Timeout';

  if (curStage !== null) {
    closeStage(world, outcome === 'Victory', outcome === 'GameOver');
  }

  const p = world.players[0];
  const lastStage = stages[stages.length - 1];
  const deathSectorId = outcome === 'GameOver' && lastStage ? lastStage.sectorId : null;
  const deathInBoss = outcome === 'GameOver' && lastStage ? lastStage.diedInBoss : false;
  let deathPhaseLabel = 'Cleared';
  if (outcome === 'GameOver' && lastStage) {
    if (lastStage.diedInBoss) deathPhaseLabel = `${lastStage.sectorId}:boss`;
    else if (lastStage.deathStageFraction < 0.34) deathPhaseLabel = `${lastStage.sectorId}:early`;
    else if (lastStage.deathStageFraction < 0.67) deathPhaseLabel = `${lastStage.sectorId}:mid`;
    else deathPhaseLabel = `${lastStage.sectorId}:late`;
  } else if (outcome === 'Timeout') {
    deathPhaseLabel = `${lastStage?.sectorId ?? 'unknown'}:timeout`;
  }

  return {
    campaign: isClassic ? 'classic' : 'core',
    weaponId: opts.p1WeaponId,
    preset: opts.preset,
    seed: opts.seed,
    outcome,
    totalTicks: world.tick,
    score: world.economy.score,
    totalKills: p.stats.kills,
    totalDeaths: p.stats.deaths,
    totalShatters: p.stats.shatters,
    totalBombsUsed: p.stats.bombsUsed,
    finalWeaponLevel: p.weaponLevel,
    finalOverhauls: popcount(p.upgradeMask & OVERHAUL_MASK),
    finalModules: p.modules.length,
    livesLeft: p.lives,
    bombsLeft: p.bombs,
    deathSectorId,
    deathInBoss,
    deathPhaseLabel,
    stages,
  };
}

/* ------------------------------------------------------------------ */
/* Test-side counterfactual ContentRegistry builders (ZERO src edits)  */
/* ------------------------------------------------------------------ */

function isExemptFromCoreHpScale(ev: SpawnEventDef): boolean {
  const def = ENEMIES[ev.enemyId];
  const drop = ev.guaranteedDrop ?? def.guaranteedDrop;
  if (ev.enemyId === 'enemy_retrofit_zeppelin') return true;
  if (drop === 'power' || drop === 'retrofit_crate') return true;
  if (def.tags.includes('supply')) return true;
  return (
    drop === 'medal_cache' &&
    (ev.path === 'hover_then_leave' || (ev.enemyId === 'enemy_rail_locomotive' && ev.path === 'rail' && ev.xFracBps === 5_000))
  );
}

export interface CoreSweepOverrides {
  /** Combat `hpScaleBps` per Core sector (replaces non-exempt, non-miniBoss combat waves). */
  readonly sectorHpScaleBps?: Partial<Record<SectorId, number>>;
  /** Optional explicit override for Core S1 seg0 (default: keeps 6_000 if unset, or scales proportionally if specified). */
  readonly s1Seg0HpScaleBps?: number;
  /** Optional mini-boss `hpScaleBps` per Core sector. */
  readonly miniBossHpScaleBps?: Partial<Record<SectorId, number>>;
  /** Optional boss `bossHpMultBps` per Core or Classic sector. */
  readonly bossHpMultBps?: Partial<Record<CampaignSectorId, number>>;
  /** Optional boss `timeoutTicks` override (for testing longer Classic boss fights without hitting 90s timeout). */
  readonly bossTimeoutTicks?: Partial<Record<BossId, number>>;
  /** Optional enemy fire cooldown multiplier (bps; e.g. 12_000 = 20% slower enemy fire rate). */
  readonly enemyFireCooldownMultBps?: number;
  /** Optional stage enemy count multiplier (bps; e.g. 8_000 = 20% fewer spawned units in count>1 waves). */
  readonly waveCountMultBps?: number;
  /** Optional extra `power` drop added to early fixed segment per Core sector (for testing P-drop pacing). */
  readonly extraPowerDropsPerSector?: number;
}

/**
 * Returns a shallow-cloned `ContentRegistry` with test-side balance overrides applied.
 * Never mutates `CONTENT_REGISTRY`.
 */
export function buildCounterfactualRegistry(
  overrides: CoreSweepOverrides,
  base: ContentRegistry = CONTENT_REGISTRY,
): ContentRegistry {
  const sectors: Record<SectorId, SectorDef<SectorId>> = { ...base.sectors };
  const classicSectors: Record<ClassicSectorId, SectorDef<ClassicSectorId>> = {
    ...(base.classicSectors ?? CLASSIC_SECTORS),
  };
  let bosses: Record<BossId, BossDef> = { ...base.bosses };
  let enemies: Record<EnemyId, EnemyDef> = { ...base.enemies };

  if (overrides.enemyFireCooldownMultBps !== undefined && overrides.enemyFireCooldownMultBps !== 10_000) {
    const mult = overrides.enemyFireCooldownMultBps;
    const nextEnemies: Record<string, EnemyDef> = {};
    for (const [id, def] of Object.entries(base.enemies)) {
      nextEnemies[id] = {
        ...def,
        attacks: def.attacks.map((a) => ({
          ...a,
          cooldownTicks: Math.max(15, Math.round((a.cooldownTicks * mult) / 10_000)),
        })),
      };
    }
    enemies = nextEnemies as Record<EnemyId, EnemyDef>;
  }

  if (overrides.bossTimeoutTicks !== undefined) {
    const nextBosses: Record<string, BossDef> = { ...bosses };
    for (const [bossId, timeoutTicks] of Object.entries(overrides.bossTimeoutTicks)) {
      if (timeoutTicks === undefined) continue;
      const b = nextBosses[bossId];
      if (b) nextBosses[bossId] = { ...b, timeoutTicks };
    }
    bosses = nextBosses as Record<BossId, BossDef>;
  }

  const rewriteEvents = (
    events: readonly SpawnEventDef[],
    sectorId: SectorId,
    segIndex: number,
  ): SpawnEventDef[] => {
    const scaleTarget =
      sectorId === 'sec_1_emerald_foothills' && segIndex === 0 && overrides.s1Seg0HpScaleBps !== undefined
        ? overrides.s1Seg0HpScaleBps
        : overrides.sectorHpScaleBps?.[sectorId];
    const miniTarget = overrides.miniBossHpScaleBps?.[sectorId];
    const countMult = overrides.waveCountMultBps;

    let addedPower = 0;
    const extraPowerGoal = segIndex === 0 ? (overrides.extraPowerDropsPerSector ?? 0) : 0;

    return events.map((ev) => {
      let nextEv: SpawnEventDef = ev;
      if (ev.isMiniBoss === true) {
        if (miniTarget !== undefined) nextEv = { ...nextEv, hpScaleBps: miniTarget };
      } else if (scaleTarget !== undefined && !isExemptFromCoreHpScale(ev)) {
        // Keep S1 seg0 at its authored 6_000 if caller did not explicitly override s1Seg0HpScaleBps and scaleTarget > 6_000
        if (
          sectorId === 'sec_1_emerald_foothills' &&
          segIndex === 0 &&
          overrides.s1Seg0HpScaleBps === undefined &&
          ev.hpScaleBps === 6_000
        ) {
          // preserve seg0 softening unless scaleTarget is even lower
          if (scaleTarget < 6_000) nextEv = { ...nextEv, hpScaleBps: scaleTarget };
        } else {
          nextEv = { ...nextEv, hpScaleBps: scaleTarget };
        }
      }
      if (
        countMult !== undefined &&
        countMult !== 10_000 &&
        !isExemptFromCoreHpScale(ev) &&
        ev.isMiniBoss !== true &&
        ev.count > 1
      ) {
        const newCount = Math.max(1, Math.round((ev.count * countMult) / 10_000));
        if (newCount !== ev.count) nextEv = { ...nextEv, count: newCount };
      }
      if (
        addedPower < extraPowerGoal &&
        nextEv.enemyId === 'enemy_scout_fighter' &&
        nextEv.guaranteedDrop === undefined
      ) {
        addedPower += 1;
        nextEv = { ...nextEv, guaranteedDrop: 'power' };
      }
      return nextEv;
    });
  };

  for (const sectorId of base.sectorOrder) {
    const sec = base.sectors[sectorId];
    const hasHpChange =
      overrides.sectorHpScaleBps?.[sectorId] !== undefined ||
      (sectorId === 'sec_1_emerald_foothills' && overrides.s1Seg0HpScaleBps !== undefined) ||
      overrides.miniBossHpScaleBps?.[sectorId] !== undefined ||
      overrides.waveCountMultBps !== undefined ||
      (overrides.extraPowerDropsPerSector ?? 0) > 0;
    const bossMult = overrides.bossHpMultBps?.[sectorId];

    if (!hasHpChange && bossMult === undefined) continue;

    const newSegments = hasHpChange
      ? sec.segments.map((seg) => {
          if (seg.kind === 'fixed_set_piece') {
            return { ...seg, events: rewriteEvents(seg.events, sectorId, seg.index) };
          }
          if (seg.kind === 'elastic_transit') {
            const mapSw = (sw: (typeof seg.fillerSubWaves)[number]) => ({
              ...sw,
              variants: sw.variants.map((v) => ({ ...v, events: rewriteEvents(v.events, sectorId, seg.index) })),
            });
            return {
              ...seg,
              fillerSubWaves: seg.fillerSubWaves.map(mapSw),
              finalSubWave: mapSw(seg.finalSubWave),
            };
          }
          return seg;
        })
      : sec.segments;

    sectors[sectorId] = {
      ...sec,
      segments: newSegments,
      ...(bossMult !== undefined ? { bossHpMultBps: bossMult } : {}),
    };
  }

  if (overrides.bossHpMultBps !== undefined) {
    for (const cid of CLASSIC_SECTOR_ORDER) {
      const bossMult = overrides.bossHpMultBps[cid];
      if (bossMult === undefined) continue;
      const csec = classicSectors[cid];
      classicSectors[cid] = { ...csec, bossHpMultBps: bossMult };
    }
  }

  return {
    ...base,
    sectors,
    classicSectors,
    bosses,
    enemies,
  };
}
