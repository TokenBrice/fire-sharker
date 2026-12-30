/** Classic C1–C5 baseline bot, including the boss-free C1 and a capped C5 Victory. */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { DraftCommand } from '@content/v07SimTypes';
import { stepWorld } from '@sim/step';
import { computeStateHash, createWorldState, serializeWorldState, type WorldState } from '@sim/state/world';
import { initSectorTimeline } from '@sim/systems/timeline';
import { campaignBotInput, createV07WorldInit, pickRefitOfferForBot } from '../sim/bots/campaignBots';
import type { BossId, CampaignSectorId, ContentRegistry, WeaponId } from '@content/types';
import { MAX_WEAPON_LEVEL } from '@sim/constants';

const STAGE_ORDER = ['classic_s1', 'classic_s2', 'classic_s3', 'classic_s4', 'classic_s5'] as const;

interface StageTelemetry {
  readonly sectorId: CampaignSectorId;
  readonly startTick: number;
  readonly bossSpawnTick: number;
  readonly clearTick: number;
  readonly stageTicks: number;
  readonly bossTicks: number;
  readonly bossIdEncountered: BossId | null;
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly weaponLevelAtEnd: number;
  readonly deaths: number;
  readonly lives: number;
  readonly hullsSpawned: number;
  readonly hullKills: number;
  readonly stageSpawned: number;
  readonly stageKills: number;
  readonly heavyTanksSpawned: number;
  readonly heavyTanksKilled: number;
  readonly peakStageBullets: number;
  readonly peakBullets: number;
}

interface RunResult {
  readonly world: WorldState;
  readonly stages: readonly StageTelemetry[];
  readonly draftCommands: readonly DraftCommand[];
  readonly finalHash: number;
  readonly finalSerialized: Readonly<Record<string, unknown>>;
}

function launchClassicRun(registry: ContentRegistry, weaponId: WeaponId, maxSectorIndex: number, seed: number): WorldState {
  const init = createV07WorldInit({
    seed,
    sectorId: 'classic_s1',
    registry,
    weapons: [weaponId, null],
    startWeaponLevel: 1,
    maxSectorIndex,
  });
  const world = createWorldState({ ...init, rules: { ...init.rules, maxWeaponLevel: MAX_WEAPON_LEVEL } });
  initSectorTimeline(world, 'classic_s1', 0, registry);
  return world;
}

function runBaselineBot(
  registry: ContentRegistry,
  weaponId: WeaponId,
  maxSectorIndex: number,
  seed: number,
  maxTicks: number,
): RunResult {
  const world = launchClassicRun(registry, weaponId, maxSectorIndex, seed);
  const stepOpts = { maxSectorIndex };
  const draftCommands: DraftCommand[] = [];
  const seen = new Set<number>();
  const killed = new Set<number>();
  const stages: StageTelemetry[] = [];
  let sectorId: CampaignSectorId = 'classic_s1';
  let startTick = 0;
  let bossSpawnTick = -1;
  let bossIdEncountered: BossId | null = null;
  let bossDefeated = false;
  let bossTimedOut = false;
  let hullsSpawned = 0;
  let hullKills = 0;
  let heavyTanksSpawned = 0;
  let heavyTanksKilled = 0;
  let peakStageBullets = 0;
  let peakBullets = 0;
  let deathsAtStageStart = world.players[0]!.stats.deaths;

  const flushStage = (clearTick: number): void => {
    expect(hullKills, sectorId + ' hull kills').toBeLessThanOrEqual(hullsSpawned);
    expect(killed.size, sectorId + ' kills including mounts').toBeLessThanOrEqual(seen.size);
    stages.push({
      sectorId,
      startTick,
      bossSpawnTick,
      clearTick,
      stageTicks: bossSpawnTick >= 0 ? bossSpawnTick - startTick : clearTick - startTick,
      bossTicks: bossSpawnTick >= 0 ? clearTick - bossSpawnTick : 0,
      bossIdEncountered,
      bossDefeated,
      bossTimedOut,
      weaponLevelAtEnd: world.players[0]!.weaponLevel,
      deaths: world.players[0]!.stats.deaths - deathsAtStageStart,
      lives: world.players[0]!.lives,
      hullsSpawned,
      hullKills,
      stageSpawned: seen.size,
      stageKills: killed.size,
      heavyTanksSpawned,
      heavyTanksKilled,
      peakStageBullets,
      peakBullets,
    });
  };

  for (let guard = 0; guard < maxTicks && world.phase !== 'Victory' && world.phase !== 'GameOver'; guard++) {
    // Deterministic Refit Bay (Overhaul on odd stages, Module on even ones): the bot picks card 0 for every pilot.
    if (world.phase === 'RefitOffer' && world.refitOffer.active) {
      const applied = pickRefitOfferForBot(world, registry);
      if (applied.length === 0) break;
      draftCommands.push(...applied);
      continue;
    }
    if (world.phase !== 'Playing') break;

    // Snapshot active Stage 1 heavy tank mini-bosses before stepping.
    const preHeavy = new Map<number, { x: number; y: number }>();
    for (const e of world.pools.enemies) {
      if (e.active && e.enemyId === 'enemy_classic_heavy_tank') preHeavy.set(e.uid, { x: e.x, y: e.y });
    }

    const firstNewUid = world.nextUid;
    stepWorld(world, campaignBotInput('baseline', world, 0, 0, registry), 0, registry, stepOpts);

    // Track `enemy_classic_heavy_tank` kills: disappeared while on-screen with a matching ground `enemy_destroyed` event.
    if (preHeavy.size > 0) {
      const stillActive = new Set<number>();
      for (const e of world.pools.enemies) {
        if (e.active && e.enemyId === 'enemy_classic_heavy_tank') stillActive.add(e.uid);
      }
      for (const [uid, pos] of preHeavy) {
        if (stillActive.has(uid)) continue;
        let matchedKill = false;
        for (let i = 0; i < world.events.count; i++) {
          const ev = world.events.events[i]!;
          if (ev.type === 'enemy_destroyed' && ev.kind === 'ground' && ev.size === 'large' && Math.abs(ev.xFx - pos.x) <= 2_048 && Math.abs(ev.yFx - pos.y) <= 2_048) {
            matchedKill = true;
            break;
          }
        }
        if (matchedKill) heavyTanksKilled += 1;
      }
    }

    // freeSlot retains the UID and HP. Include even a spawn destroyed on its first tick,
    // but exclude despawns and the still-healthy mounts freed by a hull's cascade.
    if (bossSpawnTick < 0 && !world.boss.active) {
      for (const e of world.pools.enemies) {
        if (e.bossPartId !== null || e.uid < 0) continue;
        const hull = e.parentEnemyUid < 0;
        if ((e.active || e.uid >= firstNewUid) && !seen.has(e.uid)) {
          seen.add(e.uid);
          if (hull) hullsSpawned++;
          if (e.enemyId === 'enemy_classic_heavy_tank') heavyTanksSpawned++;
        }
        if (!e.active && e.hpSub <= 0 && e.lastHitPilot === 0 && seen.has(e.uid) && !killed.has(e.uid)) {
          killed.add(e.uid);
          if (hull) hullKills++;
        }
      }
    }
    if (bossSpawnTick < 0 && world.boss.active) {
      bossSpawnTick = world.tick;
      bossIdEncountered = world.boss.bossId;
    }
    if (world.boss.defeated) bossDefeated = true;
    if (world.boss.timedOut) bossTimedOut = true;

    let bullets = 0;
    for (const b of world.pools.enemyBullets) if (b.active) bullets += 1;
    if (bullets > peakBullets) peakBullets = bullets;
    if (bossSpawnTick < 0 && bullets > peakStageBullets) peakStageBullets = bullets;

    if (world.timeline.sectorId !== sectorId) {
      flushStage(world.tick);
      sectorId = world.timeline.sectorId as CampaignSectorId;
      startTick = world.tick;
      bossSpawnTick = -1;
      bossIdEncountered = null;
      bossDefeated = false;
      bossTimedOut = false;
      hullsSpawned = 0;
      hullKills = 0;
      killed.clear();
      heavyTanksSpawned = 0;
      heavyTanksKilled = 0;
      peakStageBullets = 0;
      peakBullets = 0;
      deathsAtStageStart = world.players[0]!.stats.deaths;
      seen.clear();
    }
  }
  flushStage(world.tick);
  return { world, stages, draftCommands, finalHash: computeStateHash(world), finalSerialized: serializeWorldState(world) };
}

describe('Classic Stages 1–5 — live baseline playtest (FS-2 Cyan Shrike)', () => {
  it('Stage 1 (AIRBASE ASSAULT) clears with ZERO boss segment, both Heavy Olive Super-Tanks destroyed, <= 2 deaths & >= 60% kills', { timeout: 180_000 }, () => {
    const run = runBaselineBot(CONTENT_REGISTRY, 'wpn_spread', 0, 20261207, 20_000);
    const { world } = run;
    const stage = run.stages[0]!;
    const summary = `${stage.sectorId} clear=${stage.clearTick}t stage=${stage.stageTicks}t heavyTanks=${stage.heavyTanksKilled}/${stage.heavyTanksSpawned} lv=${stage.weaponLevelAtEnd} deaths=${stage.deaths} hulls=${stage.hullKills}/${stage.hullsSpawned} kills=${stage.stageKills}/${stage.stageSpawned} peakBullets=${stage.peakBullets}`;
    if (process.env.TEST_TELEMETRY === '1') {
      console.log(`[classicStages1to5] ${summary}`);
    }
    expect(world.phase, summary).toBe('Victory');
    expect(run.stages, summary).toHaveLength(1);
    // Stage 1 has NO end-stage boss!
    expect(stage.bossIdEncountered, summary).toBeNull();
    expect(stage.bossTicks, summary).toBe(0);
    expect(stage.bossTimedOut, summary).toBe(false);
    // Both Stage 1 Heavy Olive Super-Tank mini-bosses spawned & destroyed cleanly!
    expect(stage.heavyTanksSpawned, summary).toBe(2);
    expect(stage.heavyTanksKilled, summary).toBe(2);
    expect(stage.deaths, summary).toBeLessThanOrEqual(2);
    expect(stage.lives, summary).toBeGreaterThan(0);
    expect(world.players[0]!.status, summary).toBe('Alive');
    expect(stage.peakBullets, summary).toBeLessThanOrEqual(90);
    expect(stage.hullsSpawned, summary).toBeGreaterThan(70);
    expect(stage.hullKills / stage.hullsSpawned, summary).toBeGreaterThanOrEqual(0.6);
    expect(stage.stageKills / stage.stageSpawned, summary).toBeGreaterThanOrEqual(0.6);
    expect(stage.weaponLevelAtEnd, summary).toBeGreaterThanOrEqual(2);
    // Pure Score: the stage banks Score only.
    expect(world.economy.score, summary).toBeGreaterThan(0);
    expect(world.players[0]!.weaponId, 'weapon-bound aircraft').toBe('wpn_spread');
    expect(world.players[0]!.combatStats.hitboxRadiusFx, 'Shrike hitbox').toBe(448);
  });

  for (const weaponId of ['wpn_spread', 'wpn_beam'] as const) {
    it(`continuous Stage 1 -> Stage 5 (baseline ${weaponId}) clears all 5 stages, both S1 mini-bosses & all 4 bosses with ZERO timeouts, bit-identical across 2 runs`, { timeout: 300_000 }, () => {
      const first = runBaselineBot(CONTENT_REGISTRY, weaponId, 4, 20261207, 70_000);
      const summary = first.stages
        .map(
          (s) =>
            `${s.sectorId}:${s.clearTick - s.startTick}t(boss=${s.bossIdEncountered ?? 'none'}:${s.bossTicks}t,def=${s.bossDefeated},to=${s.bossTimedOut},ht=${s.heavyTanksKilled}/${s.heavyTanksSpawned},lv=${s.weaponLevelAtEnd},deaths=${s.deaths},hulls=${s.hullKills}/${s.hullsSpawned} kills=${s.stageKills}/${s.stageSpawned},peak=${s.peakBullets})`,
        )
        .join(' ');
      if (process.env.TEST_TELEMETRY === '1') {
        console.log(`[classicStages1to5] ${weaponId} total=${first.world.tick}t ${summary}`);
      }
      expect(first.world.phase, `${weaponId} ${summary}`).toBe('Victory');
      expect(first.world.timeline.sectorId, weaponId).toBe('classic_s5');
      expect(first.world.economy.trueClear, weaponId).toBe(false);
      expect(first.stages.map((s) => s.sectorId), `${weaponId} ${summary}`).toEqual([...STAGE_ORDER]);

      // Stage 1: no end boss, both Heavy Olive Super-Tanks killed
      const s1 = first.stages[0]!;
      expect(s1.bossIdEncountered, `${weaponId} ${summary}`).toBeNull();
      expect(s1.bossTimedOut, `${weaponId} ${summary}`).toBe(false);
      expect(s1.heavyTanksSpawned, `${weaponId} ${summary}`).toBe(2);
      expect(s1.heavyTanksKilled, `${weaponId} ${summary}`).toBe(2);

      // Stages 2–5: each unique Classic boss defeated with zero timeouts
      const expectedBosses: readonly BossId[] = [
        'boss_c2_gantry',
        'boss_c3_battleship',
        'boss_c4_rail_dome',
        'boss_c5_hover_tank',
      ];
      for (let i = 1; i < first.stages.length; i++) {
        const stage = first.stages[i]!;
        expect(stage.bossIdEncountered, `${weaponId} ${stage.sectorId} bossId`).toBe(expectedBosses[i - 1]);
        expect(stage.bossDefeated, `${weaponId} ${stage.sectorId} boss defeated`).toBe(true);
        expect(stage.bossTimedOut, `${weaponId} ${stage.sectorId} zero boss timeout`).toBe(false);
        expect(stage.bossTicks, `${weaponId} ${stage.sectorId} boss ticks`).toBeGreaterThan(0);
      }
      expect(first.world.players[0]!.status, `${weaponId} ${summary}`).toBe('Alive');
      expect(first.world.economy.score, `${weaponId} pure Score banked`).toBeGreaterThan(0);
      // C1 Overhaul, C2 Module, C3 Overhaul, C4 Module + each Zeppelin crate: the deterministic Refit Bays all resolved.
      expect(first.draftCommands.length, `${weaponId} Refit Bay commands`).toBeGreaterThanOrEqual(4);

      // Bit-identical determinism check
      const second = runBaselineBot(CONTENT_REGISTRY, weaponId, 4, 20261207, 70_000);
      expect(second.world.phase, `${weaponId} ${summary}`).toBe('Victory');
      expect(second.world.tick, `${weaponId} deterministic clear tick`).toBe(first.world.tick);
      expect(second.stages, `${weaponId} deterministic telemetry`).toEqual(first.stages);
      expect(second.finalHash, `${weaponId} deterministic final hash`).toBe(first.finalHash);
      expect(second.finalSerialized, `${weaponId} deterministic serialized state`).toEqual(first.finalSerialized);
    });
  }
});
