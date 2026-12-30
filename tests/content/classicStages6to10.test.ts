/** Classic C6–C10 live baseline, welded mounts, movement and campaign completion. */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { DraftCommand } from '@content/v07SimTypes';
import { stepWorld } from '@sim/step';
import { computeStateHash, createWorldState, serializeWorldState, type WorldState } from '@sim/state/world';
import { initSectorTimeline } from '@sim/systems/timeline';
import { campaignBotInput, createV07WorldInit, pickRefitOfferForBot } from '../sim/bots/campaignBots';
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { classicColCenterBps, classicRowToScrollPx, classicTileAtScroll, isClassicSolidLandTile, isClassicWaterTile } from '@content/classic/classicTilemaps';
import type { BossId, ClassicSectorId, ContentRegistry, EnemyId, WeaponId } from '@content/types';
import { FX_SCALE, MAX_WEAPON_LEVEL, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { divTrunc, scaleBps } from '@sim/math/fixed';

const STAGE_IDS: readonly ClassicSectorId[] = ['classic_s6', 'classic_s7', 'classic_s8', 'classic_s9', 'classic_s10'];
const WIDE_FOOTPRINT_IDS: ReadonlySet<EnemyId> = new Set<EnemyId>([
  'enemy_heavy_landship',
  'enemy_heavy_cruiser',
  'enemy_destructible_hangar',
  'enemy_destructible_bridge',
]);
const BRIDGE_TILE = 7;
const LAST_SECTOR_INDEX = CLASSIC_SECTOR_ORDER.length - 1; // classic_s10 sits at campaign index 9
const STEP_OPTS = { maxSectorIndex: LAST_SECTOR_INDEX } as const;
const RUN_SEED = 20261207;
const MAX_RUN_TICKS = 90_000;
const EXPECTED_BOSSES: readonly BossId[] = [
  'boss_c6_super_bomber', 'boss_c7_bomber_trio', 'boss_c8_carrier', 'boss_c9_hovercraft_trio', 'boss_c10_mega_fortress',
];
const ARRIVAL_P_ICONS = 2;

/** Classic S6 drop-in at Lv 5 with 2 P icons banked toward Lv 6 (the par MAX before the first boss). */
function launchWorld(registry: ContentRegistry, weaponId: WeaponId): WorldState {
  const init = createV07WorldInit({
    seed: RUN_SEED,
    sectorId: 'classic_s6',
    registry,
    weapons: [weaponId, null],
    startWeaponLevel: 5,
    maxSectorIndex: LAST_SECTOR_INDEX,
  });
  const world = createWorldState({ ...init, rules: { ...init.rules, maxWeaponLevel: MAX_WEAPON_LEVEL } });
  initSectorTimeline(world, 'classic_s6', 5, registry);
  world.players[0]!.pIconsInTier = ARRIVAL_P_ICONS;
  return world;
}

interface StageTelemetry {
  readonly sectorId: ClassicSectorId;
  readonly startTick: number;
  readonly clearTick: number;
  readonly bossSpawnTick: number;
  readonly bossId: BossId | null;
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly stageSpawns: number;
  readonly groundSpawns: number;
  readonly splineSpawns: number;
  readonly linkedTurretsWelded: number;
  readonly miniBossKilled: number;
  readonly miniBossEscaped: number;
}

class LiveObserver {
  private readonly seen = new Set<number>();
  private readonly miniBoss = new Map<number, { enemyId: string; entered: boolean; offscreen: boolean }>();
  private deferredGunboatUid = -1;
  stageSpawns = 0;
  groundSpawns = 0;
  splineSpawns = 0;
  linkedTurretsWelded = 0;
  miniBossKilled = 0;
  miniBossEscaped = 0;

  resetStage(): void {
    this.stageSpawns = 0;
    this.groundSpawns = 0;
    this.splineSpawns = 0;
    this.linkedTurretsWelded = 0;
    this.miniBossKilled = 0;
    this.miniBossEscaped = 0;
    this.miniBoss.clear();
  }

  observe(world: WorldState, registry: ContentRegistry): void {
    const pool = world.pools.enemies;
    const sectorId = world.timeline.sectorId as ClassicSectorId;
    // A moving hull can outlive the scroll_map segment. Keep its terrain origin through boss entry.
    const scrollPx = divTrunc(world.timeline.totalScrollPxFx - world.timeline.sectorStartScrollPxFx, FX_SCALE);
    const liveMiniBosses = new Set<number>();
    const liveByUid = new Map<number, (typeof pool)[number]>();
    for (let i = 0; i < pool.length; i++) {
      const e = pool[i]!;
      if (e.active) liveByUid.set(e.uid, e);
    }

    for (let i = 0; i < pool.length; i++) {
      const e = pool[i]!;
      if (!e.active || e.bossPartId !== null) continue;
      if (e.isMiniBoss) {
        liveMiniBosses.add(e.uid);
        const record = this.miniBoss.get(e.uid) ?? { enemyId: e.enemyId ?? '?', entered: false, offscreen: false };
        if (e.y >= 0 && e.y <= PLAYFIELD_H_FX) record.entered = true;
        if (record.entered && (e.y < 0 || e.y > PLAYFIELD_H_FX)) record.offscreen = true;
        this.miniBoss.set(e.uid, record);
      }
      if (e.parentEnemyUid >= 0) {
        const parent = liveByUid.get(e.parentEnemyUid);
        if (parent === undefined) throw new Error(`tick ${world.tick} ${sectorId}: orphaned linked turret pod ${e.uid}`);
        if (e.x !== parent.x + e.mountOffsetXFx || e.y !== parent.y + e.mountOffsetYFx) {
          throw new Error(`tick ${world.tick} ${sectorId}: linked turret pod ${e.uid} drifted from hull ${parent.uid}`);
        }
        if (!this.seen.has(e.uid)) {
          this.seen.add(e.uid);
          this.linkedTurretsWelded += 1;
        }
        continue;
      }
      const firstSight = !this.seen.has(e.uid);
      const movingHull = e.path === 'sea_drift' || e.path === 'rail';
      if (!firstSight && (!movingHull || e.y < 0 || e.y >= PLAYFIELD_H_FX)) continue;
      if (firstSight) {
        this.seen.add(e.uid);
        this.stageSpawns += 1;
        // OD-04: identify only the C7 R(152)/C(4) gunboat at spawn, including its off-screen lead-in.
        if (sectorId === 'classic_s7' && e.enemyId === 'enemy_gunboat' && e.path === 'sea_drift' &&
            scrollPx + e.leadInTicks === classicRowToScrollPx(152) && e.spawnX === scaleBps(PLAYFIELD_W_FX, classicColCenterBps(4))) {
          this.deferredGunboatUid = e.uid;
        }
      }
      if (e.enemyId === null || !(e.enemyId in registry.enemies)) throw new Error(`tick ${world.tick}: unknown EnemyId ${e.enemyId}`);
      const def = registry.enemies[e.enemyId!];
      const where = `tick ${world.tick} ${sectorId} ${e.enemyId} uid ${e.uid} (x=${e.x}, y=${e.y})`;
      if (def.layer === 'ground') {
        if (firstSight) this.groundSpawns += 1;
        if (firstSight && world.timeline.segmentKind !== 'scroll_map') throw new Error(`${where}: ground spawn outside a scroll_map`);
        const atScrollPx = scrollPx - divTrunc(e.y, FX_SCALE);
        const xFracBps = divTrunc(e.x * 10_000, PLAYFIELD_W_FX);
        const lanes = WIDE_FOOTPRINT_IDS.has(e.enemyId) ? [xFracBps - 500, xFracBps, xFracBps + 500] : [xFracBps];
        for (const lane of lanes) {
          const tile = classicTileAtScroll(sectorId, lane, atScrollPx);
          const ok =
            e.enemyId === 'enemy_destructible_bridge'
              ? tile === BRIDGE_TILE
              : def.surface === 'sea'
                ? isClassicWaterTile(tile)
                : isClassicSolidLandTile(tile);
          if (!firstSight && e.uid === this.deferredGunboatUid && (tile === 9 || tile === 11)) continue;
          if (!ok) throw new Error(`${where}: ground hull on tile ${tile} (lane=${lane}, atScrollPx=${atScrollPx}, surface=${def.surface ?? 'land'})`);
        }
      } else if (e.path === 'spline') {
        this.splineSpawns += 1;
        const onScreen = e.x >= 0 && e.x <= PLAYFIELD_W_FX && e.y >= 0 && e.y <= PLAYFIELD_H_FX;
        if (onScreen) throw new Error(`${where}: spline member popped in on-screen`);
      }
    }
    for (const [uid, record] of this.miniBoss) {
      if (liveMiniBosses.has(uid)) continue;
      if (record.offscreen) this.miniBossEscaped += 1;
      else this.miniBossKilled += 1;
      this.miniBoss.delete(uid);
    }
  }
}

interface CampaignResult {
  readonly world: WorldState;
  readonly stages: readonly StageTelemetry[];
  readonly draftCommands: readonly DraftCommand[];
  readonly deaths: number;
  readonly finalWeaponLevel: number;
}

function runCampaign(registry: ContentRegistry, weaponId: WeaponId): CampaignResult {
  const world = launchWorld(registry, weaponId);
  const observer = new LiveObserver();
  const draftCommands: DraftCommand[] = [];
  const stages: StageTelemetry[] = [];
  let current: { sectorId: ClassicSectorId; startTick: number; bossSpawnTick: number; bossId: BossId | null; bossDefeated: boolean; bossTimedOut: boolean } = {
    sectorId: 'classic_s6',
    startTick: 0,
    bossSpawnTick: -1,
    bossId: null,
    bossDefeated: false,
    bossTimedOut: false,
  };
  observer.resetStage();
  const settle = (tick: number): void => {
    stages.push({
      sectorId: current.sectorId,
      startTick: current.startTick,
      clearTick: tick,
      bossSpawnTick: current.bossSpawnTick,
      bossId: current.bossId,
      bossDefeated: current.bossDefeated,
      bossTimedOut: current.bossTimedOut,
      stageSpawns: observer.stageSpawns,
      groundSpawns: observer.groundSpawns,
      splineSpawns: observer.splineSpawns,
      linkedTurretsWelded: observer.linkedTurretsWelded,
      miniBossKilled: observer.miniBossKilled,
      miniBossEscaped: observer.miniBossEscaped,
    });
  };
  for (let guard = 0; guard < MAX_RUN_TICKS && world.phase !== 'Victory' && world.phase !== 'GameOver'; guard++) {
    if (world.phase === 'RefitOffer') {
      // Deterministic Refit Bay (C6/C8 Module, C7/C9 Overhaul + each Zeppelin crate): pick card 0, SWAP when full.
      const applied = pickRefitOfferForBot(world, registry);
      if (applied.length === 0) break;
      draftCommands.push(...applied);
      continue;
    }
    if (world.phase !== 'Playing') break;
    const prevSectorIndex = world.timeline.sectorIndex;
    stepWorld(world, campaignBotInput('baseline', world, 0, 0, registry), 0, registry, STEP_OPTS);
    if (current.bossSpawnTick < 0 && world.boss.active) {
      current.bossSpawnTick = world.tick;
      if (world.boss.bossId === null) throw new Error(`active boss without an id in ${current.sectorId}`);
      current.bossId = world.boss.bossId;
    }
    if (world.boss.defeated || world.boss.timedOut) {
      current.bossDefeated = world.boss.defeated;
      current.bossTimedOut = world.boss.timedOut;
    }
    if (world.timeline.sectorIndex !== prevSectorIndex) {
      settle(world.tick);
      const nextId = world.timeline.sectorId as ClassicSectorId;
      if (!(STAGE_IDS as readonly string[]).includes(nextId)) throw new Error(`Classic campaign left the expected stages into ${nextId}`);
      current = { sectorId: nextId, startTick: world.tick, bossSpawnTick: -1, bossId: null, bossDefeated: false, bossTimedOut: false };
      observer.resetStage();
    }
    observer.observe(world, registry);
  }
  settle(world.tick);
  return {
    world,
    stages,
    draftCommands,
    deaths: world.players[0]!.stats.deaths,
    finalWeaponLevel: world.players[0]!.weaponLevel,
  };
}

describe('W2-ClassicStages6to10 — live baseline bot: classic_s6 -> classic_s10 -> Victory', () => {
  const registry = CONTENT_REGISTRY;

  for (const weaponId of ['wpn_spread', 'wpn_beam'] as const) {
    it(`baseline ${weaponId} clears classic_s6..classic_s10 & boss_c6_super_bomber..boss_c10_mega_fortress with ZERO timeouts -> trueClear Victory`, { timeout: 600_000 }, () => {
      const first = runCampaign(registry, weaponId);
      const label = (r: CampaignResult): string =>
        r.stages
          .map(
            (s) =>
              `${s.sectorId}:${s.clearTick - s.startTick}t(boss=${s.bossId}@${s.clearTick - s.bossSpawnTick}t,def=${s.bossDefeated},to=${s.bossTimedOut},spawns=${s.stageSpawns},mb=${s.miniBossKilled}/${s.miniBossEscaped})`,
          )
          .join(', ');
      expect(first.world.phase, `${weaponId} [${label(first)}]`).toBe('Victory');
      expect(first.stages.map((s) => s.sectorId), weaponId).toEqual([...STAGE_IDS]);
      expect(first.world.timeline.sectorIndex, weaponId).toBe(LAST_SECTOR_INDEX);
      expect(first.world.timeline.sectorId, weaponId).toBe('classic_s10');
      expect(first.world.boss.defeated, weaponId).toBe(true);
      expect(first.world.boss.timedOut, weaponId).toBe(false);
      expect(first.world.economy.trueClear, weaponId).toBe(true);
      expect(first.world.boss.bossId, weaponId).toBe('boss_c10_mega_fortress');
      for (const [i, s] of first.stages.entries()) {
        expect(s.bossId, `${weaponId} ${s.sectorId} boss id`).toBe(EXPECTED_BOSSES[i]);
        expect(s.bossDefeated, `${weaponId} ${s.sectorId} boss defeated`).toBe(true);
        expect(s.bossTimedOut, `${weaponId} ${s.sectorId} zero timeout`).toBe(false);
        expect(s.bossSpawnTick, `${weaponId} ${s.sectorId} boss spawned`).toBeGreaterThan(s.startTick);
        expect(s.stageSpawns, `${weaponId} ${s.sectorId} live spawns`).toBeGreaterThan(100);
        expect(s.groundSpawns, `${weaponId} ${s.sectorId} live ground spawns`).toBeGreaterThan(15);
        expect(s.splineSpawns, `${weaponId} ${s.sectorId} live spline spawns`).toBeGreaterThan(60);
        expect(s.linkedTurretsWelded, `${weaponId} ${s.sectorId} welded turret pods`).toBe(4);
        expect(s.miniBossKilled, `${weaponId} ${s.sectorId} elite mini-boss killed`).toBe(1);
        expect(s.miniBossEscaped, `${weaponId} ${s.sectorId} elite mini-boss escaped`).toBe(0);
      }
      expect(first.world.players[0]!.status, weaponId).toBe('Alive');
      expect(first.finalWeaponLevel, `${weaponId} reached Lv 6`).toBe(6);
      expect(first.world.players[0]!.weaponId, `${weaponId} weapon-bound aircraft`).toBe(weaponId);
      expect(first.world.economy.score, `${weaponId} pure Score banked`).toBeGreaterThan(0);
      // C6 Module, C7 Overhaul, C8 Module (+ crate), C9 Overhaul: every post-stage Refit Bay resolved.
      expect(first.draftCommands.length, `${weaponId} post-stage & zeppelin drafts`).toBeGreaterThanOrEqual(4);

      // Bit-identical determinism across 2 independent runs.
      const second = runCampaign(registry, weaponId);
      expect(second.world.phase, weaponId).toBe('Victory');
      expect(second.world.tick, weaponId).toBe(first.world.tick);
      expect(second.stages, weaponId).toEqual(first.stages);
      expect(second.draftCommands, weaponId).toEqual(first.draftCommands);
      expect(second.deaths, weaponId).toBe(first.deaths);
      expect(computeStateHash(second.world), weaponId).toBe(computeStateHash(first.world));
      expect(serializeWorldState(second.world), weaponId).toEqual(serializeWorldState(first.world));

      if (process.env.TEST_TELEMETRY === '1') {
        console.log(
          `[W2-ClassicStages6to10] ${weaponId}: ${first.stages.map((s) => `${s.sectorId} ${s.clearTick - s.startTick}t (${s.bossId} ${s.clearTick - s.bossSpawnTick}t)`).join(' | ')}; total ${first.world.tick}t; deaths ${first.deaths}; Lv ${first.finalWeaponLevel}`,
        );
      }
    });
  }
});
