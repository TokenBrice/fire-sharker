// @vitest-environment jsdom
/**
 * Phase C — Built-in, always-unlocked Classic 10-Stage Campaign integration tests for the v0.7
 * `GameController` (`ProfileSaveV4` + `RunCheckpointV4`, one weapon-bound aircraft per pilot):
 *  - immediate availability on boot (zero ROM import step), campaign switching, Classic Stage 1 launch
 *    (`classic_s1`), 60-tick run, HUD stage metadata / banner / music routing,
 *  - Drop-In & Boss Practice staying on Core sectors, Sortie Again staying on Classic, Abort to Flight Deck,
 *  - Classic checkpoint persistence across stages (reload → RESUME → `resumeCheckpoint()`), stale checkpoint
 *    retirement, replay verification against the built-in registry and the multi-tab lease-safe `discardCheckpoint()`.
 *  - `PixiRenderer` heavy 2× sprites, ground husks (`livingWorld.ts`), per-sector authored tilemap binding
 *    (`setActiveSectorTilemap`) with zero extra VRAM, and `'squadron_wiped'` gold callout / ring VFX.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { indexedDB as fakeIndexedDB } from 'fake-indexeddb';
import { GameController, type GameControllerOptions } from '@app/gameController';
import { CLASSIC_SECTOR_ORDER, CLASSIC_STAGE_META } from '@content/classic';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { ClassicSectorId } from '@content/types';
import { PAR_BUILD_BY_SECTOR } from '@content/draftSchedule';
import type { LaunchRunSpecV4, RunCheckpointV4 } from '@content/v07SimTypes';
import { FX_SCALE, SIM_SCHEMA_VERSION } from '@sim/constants';
import { buildWorldFromLaunchSpec } from '@sim/replay';
import { addScore } from '@sim/systems/economy';
import { initSectorTimeline } from '@sim/systems/timeline';
import { pushEvent } from '@sim/state/events';
import type { WorldState } from '@sim/state/world';
import { huskKindForEnemyId } from '@render/livingWorld';
import { ENEMY_SPRITES, PixiRenderer } from '@render/renderer';
import { AuthoredTileTerrainField } from '@render/terrain/sectorTerrainField';
import { ATLAS_VRAM_BUDGET_BYTES, TOTAL_VRAM_BUDGET_BYTES } from '@render/sprites/atlas';
import { RUNTIME_COLORS } from '@render/vfx';
import { IndexedDBStorageV4, MemoryStorageAdapterV4, PROFILE_DB_NAME } from '@platform/storageV4';
import type { AudioEngine } from '@audio/engine';

const CLASSIC_STAGES = CLASSIC_STAGE_META.map((meta, index) => ({
  meta,
  index,
  def: CONTENT_REGISTRY.classicSectors![meta.sectorId],
}));

function stageOf(sectorId: ClassicSectorId): (typeof CLASSIC_STAGES)[number] {
  return CLASSIC_STAGES.find((stage) => stage.meta.sectorId === sectorId)!;
}

interface ControllerInternals {
  readonly storageQueue: Promise<void>;
  readonly profileWriteQueue: Promise<void>;
  readonly settlePromise: Promise<void> | null;
  readonly checkpoint: RunCheckpointV4 | null;
  readonly runId: string;
  readonly audio: AudioEngine;
  commitSectorCheckpoint(world: WorldState): void;
  stepWorldOnce(world: WorldState, p1Mask: number, p2Mask: number): void;
  handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void>;
}

function internalsOf(c: GameController): ControllerInternals {
  return c as unknown as ControllerInternals;
}

const dbg = () => window.__FIRE_SHARKER__!;

async function deleteStorageDatabase(): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(PROFILE_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

/** Minimal `PixiRenderer` double recording tilemap bindings and sector pre-warms. */
function mockRenderer(record: { tilemaps: Map<string, unknown>; prepared: string[] }): PixiRenderer {
  const noop = (): void => undefined;
  return {
    init: () => true,
    setActiveSectorTilemap: (sectorId: string, tilemap?: unknown) => {
      record.tilemaps.set(sectorId, tilemap);
    },
    prepareSector: (sectorId: string) => {
      record.prepared.push(sectorId);
    },
    setCoverageOverlay: noop,
    setAccessibility: noop,
    resetVfx: noop,
    onSimTick: noop,
    render: noop,
    dispose: noop,
  } as unknown as PixiRenderer;
}

// ── 1. GameController built-in Classic 10-Stage Campaign ────────────────────

describe('Phase C — GameController built-in Classic 10-Stage Campaign', () => {
  const controllers: GameController[] = [];

  afterEach(() => {
    for (const c of controllers.splice(0)) c.dispose();
  });

  async function bootFresh(options?: GameControllerOptions): Promise<GameController> {
    const c = new GameController({ disableRenderer: true, storage: new MemoryStorageAdapterV4(), ...options });
    controllers.push(c);
    await c.init();
    return c;
  }

  /**
   * `startSortie` waits for in-flight profile commits (e.g. a `setCampaignMode` write) before launching,
   * so tests await the write queues and then read the live world.
   */
  async function launchAndWait(c: GameController, opts: Parameters<GameController['startSortie']>[0]): Promise<WorldState> {
    const internal = internalsOf(c);
    c.actions.startSortie(opts);
    await internal.profileWriteQueue;
    await internal.storageQueue;
    await Promise.resolve();
    const world = dbg().getWorldState();
    if (world === null) throw new Error('sortie did not launch');
    return world;
  }

  it('boots with Classic built in and always unlocked: setCampaignMode("classic") applies immediately with zero import step', async () => {
    const c = await bootFresh();
    const boot = c.hudStore.getSnapshot();
    expect(boot.screen).toBe('title');
    expect(boot.campaignMode).toBe('core');
    expect(boot.hasCheckpoint).toBe(false);
    expect(boot.runCheckpoint).toBeNull();
    expect(boot.profileV4.schemaVersion).toBe(4);

    // No ROM library state is published anywhere on the HUD anymore.
    const deprecated = boot as unknown as Record<string, unknown>;
    for (const key of [
      'classicRomReady',
      'classicRomTitle',
      'classicRomStageCount',
      'classicRomSpawnCount',
      'classicRomError',
      'hasDiscardableCheckpoint',
      'hasResumableCheckpoint',
      'checkpointSectorId',
      'checkpointSectorName',
      'saveV3',
      'salvage',
    ]) {
      expect(deprecated[key]).toBeUndefined();
    }
    const actions = c.actions as unknown as Record<string, unknown>;
    expect('importClassicRom' in actions).toBe(false);
    expect('removeClassicRom' in actions).toBe(false);
    expect('abortToHangar' in actions).toBe(false);

    // The switch is immediate, idempotent, and never launches a sortie by itself.
    c.actions.setCampaignMode('classic');
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');
    expect(c.hudStore.getSnapshot().profileV4.lastCampaignMode).toBe('classic');
    c.actions.setCampaignMode('classic');
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');
    expect(c.hudStore.getSnapshot().screen).toBe('title');
    c.actions.setCampaignMode('core');
    expect(c.hudStore.getSnapshot().campaignMode).toBe('core');
    c.actions.setCampaignMode('classic');
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');
    expect(dbg().getWorldState()).toBeNull();
  });

  it('launches Classic Stage 1 (AIRBASE ASSAULT) straight from a fresh boot, runs deterministic takeoff rollout and publishes banner, HUD metadata & Classic OST', async () => {
    const c = await bootFresh();
    const internal = internalsOf(c);
    const playMusic = vi.spyOn(internal.audio, 'playMusic');
    c.actions.setCampaignMode('classic');

    const world = await launchAndWait(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    expect(world.timeline.sectorId).toBe('classic_s1');
    expect(world.timeline.sectorIndex).toBe(0);
    expect(world.timeline.segmentKind).toBe('scroll_map');
    expect(world.timeline.takeoffTotalTicks).toBe(180);
    expect(world.timeline.takeoffTicksRemaining).toBe(180);
    expect(world.rules.runKind).toBe('campaign');
    expect(world.rules.campaignMode).toBe('classic');
    expect(world.rules.maxSectorIndex).toBe(9);
    expect(world.contentHash).toBe(CONTENT_HASH);
    expect(world.schemaVersion).toBe(SIM_SCHEMA_VERSION);
    expect(world.players[0].weaponId).toBe('wpn_spread');
    expect(playMusic).toHaveBeenLastCalledWith('bgm_classic_s1');

    // Step 60 ticks cleanly during stationary hangar blast-wall rollout, then 30 more ticks into runway liftoff scroll.
    for (let t = 0; t < 60; t++) internal.stepWorldOnce(world, 0, 0);
    expect(world.tick).toBe(60);
    expect(world.timeline.totalScrollPxFx).toBe(0);
    for (let t = 0; t < 30; t++) internal.stepWorldOnce(world, 0, 0);
    expect(world.tick).toBe(90);
    expect(world.timeline.totalScrollPxFx).toBeGreaterThan(0);

    const snap = c.hudStore.getSnapshot();
    expect(snap.screen).toBe('combat');
    expect(snap.campaignMode).toBe('classic');
    expect(snap.sectorId).toBe('classic_s1');
    expect(snap.sectorIndex).toBe(0);
    expect(snap.sectorName).toBe('AIRBASE ASSAULT');
    expect(snap.sectorActIndex).toBe(1);
    // v0.7 removed the Act Salvage multiplier badge (Score is the only currency).
    expect(snap).not.toHaveProperty('sectorActSalvageBps');
    // Classic Stage 01 banner (`CLASSIC // STAGE 01` kicker from the built-in `actLabel`).
    expect(snap.banner).toMatchObject({
      kind: 'sector_start',
      headline: 'AIRBASE ASSAULT',
      subtitle: 'CLASSIC // STAGE 01',
    });
    expect(snap.pilots[0].weaponId).toBe('wpn_spread');
  });

  it('binds every built-in Classic stage tilemap (classic_s1..classic_s10) to the renderer as soon as it mounts', async () => {
    const record = { tilemaps: new Map<string, unknown>(), prepared: [] as string[] };
    const c = await bootFresh({ createRenderer: () => mockRenderer(record) });
    expect(record.tilemaps.size).toBe(0);

    c.mountCanvas(document.createElement('div'));
    expect([...record.tilemaps.keys()].sort()).toEqual([...CLASSIC_SECTOR_ORDER].sort());
    for (const sid of CLASSIC_SECTOR_ORDER) {
      expect(record.tilemaps.get(sid)).toBe(CONTENT_REGISTRY.classicSectors![sid].tilemap);
    }
  });

  it('routes HUD stage name / Act index and the stage music for all ten Classic stages (classic_s1..classic_s10)', async () => {
    const c = await bootFresh();
    const playMusic = vi.spyOn(internalsOf(c).audio, 'playMusic');

    expect(CLASSIC_STAGE_META.map((m) => m.displayName)).toEqual([
      'AIRBASE ASSAULT', 'SWAMP & HARBOR BASE', 'AZURE ARCHIPELAGO', 'CHASM & RAIL YARDS', 'OLIVE MILITARY COMPLEX',
      'DUNES & TRENCH MAZE', 'METROPOLIS & CANAL', 'REEF ARMADA', 'GLACIER & PIPELINES', 'CITADEL STRONGHOLD',
    ]);
    expect(CLASSIC_STAGE_META.map((m) => m.trackId)).toEqual([
      'bgm_classic_s1', 'bgm_classic_s2', 'bgm_classic_s3', 'bgm_classic_s4', 'bgm_classic_s5',
      'bgm_classic_s1', 'bgm_classic_s2', 'bgm_classic_s3', 'bgm_classic_s4', 'bgm_classic_s5',
    ]);
    expect(CLASSIC_STAGES.map((stage) => stage.def.actIndex)).toEqual([1, 1, 1, 1, 2, 2, 2, 3, 3, 3]);

    for (const { meta, index, def } of CLASSIC_STAGES) {
      dbg().startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        startWeaponLevel: 1,
        seed: 5,
        sectorId: meta.sectorId,
        maxSectorIndex: 9,
      });
      const snap = c.hudStore.getSnapshot();
      expect(snap.sectorId, meta.sectorId).toBe(meta.sectorId);
      expect(snap.sectorIndex, meta.sectorId).toBe(index);
      expect(snap.sectorName, meta.sectorId).toBe(meta.displayName);
      expect(snap.sectorActIndex, meta.sectorId).toBe(def.actIndex);
      expect(playMusic, meta.sectorId).toHaveBeenLastCalledWith(meta.trackId);
      expect(dbg().getWorldState()!.rules.maxSectorIndex, meta.sectorId).toBe(9);
      expect(dbg().getWorldState()!.rules.campaignMode, meta.sectorId).toBe('classic');
    }

    // Core sectors keep resolving through the shared strings table.
    dbg().startDirectCombat({
      mode: 'solo',
      weapon: 'wpn_spread',
      startWeaponLevel: 1,
      seed: 5,
      sectorId: 'sec_3_foundry_rail',
    });
    const core = c.hudStore.getSnapshot();
    expect(core.sectorId).toBe('sec_3_foundry_rail');
    expect(core.sectorName).toBe('Foundry Rail Corridor');
    expect(core.sectorActIndex).toBe(2);
    expect(playMusic).toHaveBeenLastCalledWith('bgm_sector3');
  });

  it('keeps Sortie Again on the Classic campaign and returns to the Flight Deck cleanly on Abort', async () => {
    const storage = new MemoryStorageAdapterV4();
    const c = await bootFresh({ storage });
    const internal = internalsOf(c);
    c.actions.setCampaignMode('classic');

    await launchAndWait(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    expect(dbg().getWorldState()!.timeline.sectorId).toBe('classic_s1');

    // Sortie Again relaunches Stage 1 of the Classic campaign, never Core Sector 1.
    c.actions.restartSortie();
    await internal.settlePromise;
    await internal.storageQueue;
    const again = dbg().getWorldState()!;
    expect(again.timeline.sectorId).toBe('classic_s1');
    expect(again.timeline.sectorIndex).toBe(0);
    expect(again.rules.maxSectorIndex).toBe(9);
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');

    // Abort to Flight Deck settles the run (Score banked) and leaves a clean title with no checkpoint left behind.
    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    await internal.storageQueue;
    const deck = c.hudStore.getSnapshot();
    expect(deck.screen).toBe('title');
    expect(deck.campaignMode).toBe('classic');
    expect(deck.hasCheckpoint).toBe(false);
    expect(deck.runCheckpoint).toBeNull();
    expect(dbg().getWorldState()).toBeNull();
    expect(await storage.peekCheckpoint()).toBeNull();
    // The aborted run was settled once: two sorties (restart + abort) are on the ledger.
    const profile = (await storage.loadProfile())!;
    expect(profile.stats.totalSorties).toBe(2);
    expect(profile.settledRunIds).toHaveLength(2);
    expect(profile.lastCampaignMode).toBe('classic');
  });

  it('keeps Drop-In and Boss Practice on the Core sectors while Classic is selected, and switches back to Core on request', async () => {
    const c = await bootFresh();
    const internal = internalsOf(c);
    c.actions.setCampaignMode('classic');
    await dbg().setProfileV4({ reachedBossIds: ['boss_s1_colossus'], clearedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought'] });
    await internal.storageQueue;

    const dropIn = await launchAndWait(c, { mode: 'solo', runKind: 'drop_in', startSectorId: 'sec_3_foundry_rail' });
    expect(dropIn.timeline.sectorId).toBe('sec_3_foundry_rail');
    expect(dropIn.timeline.sectorIndex).toBe(2);
    expect(dropIn.rules.runKind).toBe('drop_in');
    expect(dropIn.rules.campaignMode).toBe('core');
    expect(dropIn.rules.maxSectorIndex).toBe(5);
    expect(c.hudStore.getSnapshot().sectorName).toBe('Foundry Rail Corridor');

    const practice = await launchAndWait(c, {
      mode: 'solo',
      runKind: 'boss_practice',
      practiceBossId: 'boss_s1_colossus',
      practicePhase: 1,
      practiceWeaponLevel: PAR_BUILD_BY_SECTOR[0]!.parWeaponLevel,
    });
    expect(practice.timeline.sectorId).toBe('sec_1_emerald_foothills');
    expect(practice.rules.runKind).toBe('boss_practice');
    expect(practice.rules.maxSectorIndex).toBe(0);
    expect(practice.rules.rewardsEnabled).toBe(false);
    // Flying a Core-only mode never changes the pilot's DURABLE campaign selection (the live Flight Deck
    // selection follows the launched spec, so a Campaign launch without a pill press resumes the Core order).
    expect(c.hudStore.getSnapshot().profileV4.lastCampaignMode).toBe('classic');
    const coreAfterPractice = await launchAndWait(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    expect(coreAfterPractice.timeline.sectorId).toBe('sec_1_emerald_foothills');
    // Re-selecting CLASSIC · 10 STAGES (an explicit `campaignMode`) launches Stage 1 of the Classic order again.
    const classicAgain = await launchAndWait(c, { mode: 'solo', weapons: ['wpn_spread', null], campaignMode: 'classic' });
    expect(classicAgain.timeline.sectorId).toBe('classic_s1');
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');
    expect(c.hudStore.getSnapshot().profileV4.lastCampaignMode).toBe('classic');

    c.actions.setCampaignMode('core');
    const core = await launchAndWait(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    expect(core.timeline.sectorId).toBe('sec_1_emerald_foothills');
    expect(core.rules.maxSectorIndex).toBe(5);
    expect(c.hudStore.getSnapshot().sectorName).toBe('Emerald Foothills');
  });

  const RESUME_STAGES = [
    { sectorId: 'classic_s2' as ClassicSectorId, index: 1 },
    { sectorId: 'classic_s3' as ClassicSectorId, index: 2 },
  ];

  for (const { sectorId, index } of RESUME_STAGES) {
    it(`persists a Classic checkpoint at ${sectorId} across a reload and resumes it in Classic mode with the real stage name`, async () => {
      const { meta, def } = stageOf(sectorId);
      const storage = new MemoryStorageAdapterV4();

      // Session 1: launch Classic Stage 1, bank Score, hand off to the next stage (the controller
      // commits the checkpoint on the sector change).
      const c1 = await bootFresh({ storage });
      const internal1 = internalsOf(c1);
      c1.actions.setCampaignMode('classic');
      const world1 = await launchAndWait(c1, { mode: 'solo', weapons: ['wpn_spread', null], seed: 77 });
      expect(world1.timeline.sectorId).toBe('classic_s1');
      for (let t = 0; t < 30; t++) internal1.stepWorldOnce(world1, 0, 0);
      addScore(world1, 1_200, CONTENT_REGISTRY);
      initSectorTimeline(world1, sectorId, index, CONTENT_REGISTRY);
      // The controller detects the sector hand-off on the next step and commits the checkpoint itself.
      internal1.stepWorldOnce(world1, 0, 0);
      await internal1.storageQueue;

      const stored = (await storage.peekCheckpoint())!;
      expect(stored.schemaVersion).toBe(4);
      expect(stored).toMatchObject({ nextSectorId: sectorId, contentHash: CONTENT_HASH, paidThroughSector: index, simSchemaVersion: SIM_SCHEMA_VERSION });
      expect(stored.launchSpec.campaignMode).toBe('classic');
      expect(stored.launchSpec.maxSectorIndex).toBe(9);
      expect(stored.launchSpec.weapons).toEqual(['wpn_spread', null]);
      expect((stored.worldSnapshot as { tick: number }).tick).toBe(31);
      expect(c1.hudStore.getSnapshot()).toMatchObject({
        hasCheckpoint: true,
        runCheckpoint: { runId: stored.ownerRunId, nextSectorId: sectorId, sectorName: meta.displayName, sectorIndex: index, campaignMode: 'classic' },
      });
      // Checkpoints carry no banked meta rewards in v0.7: Score stays on the world until settlement.
      expect((await storage.loadProfile())!.stats.totalSorties).toBe(0);

      // Reload: a fresh controller on the same save is immediately resumable (no ROM / hydration step).
      c1.dispose();
      const c2 = await bootFresh({ storage });
      const internal2 = internalsOf(c2);
      const playMusic = vi.spyOn(internalsOf(c2).audio, 'playMusic');
      const reloaded = c2.hudStore.getSnapshot();
      expect(reloaded.screen).toBe('title');
      expect(reloaded.hasCheckpoint).toBe(true);
      expect(reloaded.runCheckpoint?.nextSectorId).toBe(sectorId);
      expect(reloaded.runCheckpoint?.sectorName).toBe(meta.displayName);
      expect(reloaded.profileV4.lastCampaignMode).toBe('classic');
      expect(reloaded.campaignMode).toBe('classic');

      c2.actions.resumeCheckpoint();
      await internal2.storageQueue;
      const resumed = c2.hudStore.getSnapshot();
      const world2 = dbg().getWorldState()!;
      expect(resumed.screen).toBe('combat');
      expect(resumed.campaignMode).toBe('classic');
      expect(resumed.sectorId).toBe(sectorId);
      expect(resumed.sectorName).toBe(meta.displayName);
      expect(resumed.sectorActIndex).toBe(def.actIndex);
      expect(playMusic).toHaveBeenLastCalledWith(meta.trackId);
      expect(world2.timeline.sectorId).toBe(sectorId);
      expect(world2.timeline.sectorIndex).toBe(index);
      expect(world2.tick).toBe(31);
      expect(world2.economy.score).toBe(1_200);
      expect(world2.rules.maxSectorIndex).toBe(9);
      // The lease follows the resumed run and the live recording can no longer verify from tick 0.
      expect(internalsOf(c2).runId).toBe(stored.ownerRunId);
      expect(resumed.hasCheckpoint).toBe(true);

      // Sortie Again after a resume relaunches the Classic campaign from Stage 1.
      c2.actions.restartSortie();
      await internal2.settlePromise;
      await internal2.storageQueue;
      expect(dbg().getWorldState()!.timeline.sectorId).toBe('classic_s1');
      expect(c2.hudStore.getSnapshot().campaignMode).toBe('classic');

      c2.actions.abortToFlightDeck();
      await internal2.settlePromise;
      await internal2.storageQueue;
      expect(c2.hudStore.getSnapshot().screen).toBe('title');
      expect(await storage.peekCheckpoint()).toBeNull();
    });
  }

  it('retires a stale Classic checkpoint left by an older build on boot instead of letting it block the next run', async () => {
    const storage = new MemoryStorageAdapterV4();
    const c1 = await bootFresh({ storage });
    const internal1 = internalsOf(c1);
    dbg().startDirectCombat({
      mode: 'solo',
      weapon: 'wpn_spread',
      startWeaponLevel: 1,
      seed: 65,
      sectorId: 'classic_s3',
      maxSectorIndex: 9,
    });
    const world = dbg().getWorldState()!;
    addScore(world, 700, CONTENT_REGISTRY);
    internal1.commitSectorCheckpoint(world);
    await internal1.storageQueue;
    const live = (await storage.peekCheckpoint())!;

    // Rewrite the record as an older build's Classic checkpoint: same stage, foreign content hash + owner.
    const staleOwner = 'run_stale_classic';
    await storage.deleteCheckpoint(live.ownerRunId);
    await storage.commitSectorCheckpoint({
      checkpoint: { ...live, ownerRunId: staleOwner, runId: staleOwner, contentHash: (CONTENT_HASH ^ 1) >>> 0 },
      profile: c1.hudStore.getSnapshot().profileV4,
    });
    expect(await storage.peekCheckpoint()).toMatchObject({ ownerRunId: staleOwner });
    c1.dispose();

    const c2 = await bootFresh({ storage });
    expect(c2.hudStore.getSnapshot().hasCheckpoint).toBe(false);
    expect(c2.hudStore.getSnapshot().runCheckpoint).toBeNull();
    expect(await storage.peekCheckpoint()).toBeNull();
    // The stale run was tombstoned so it can never be paid twice.
    expect((await storage.loadProfile())!.settledRunIds).toContain(staleOwner);
  });

  it('records and verifies a Classic replay against the built-in registry', async () => {
    const c = await bootFresh();
    const internal = internalsOf(c);
    c.actions.setCampaignMode('classic');
    const world = await launchAndWait(c, { mode: 'solo', weapons: ['wpn_spread', null], seed: 21 });
    expect(world.timeline.sectorId).toBe('classic_s1');
    for (let t = 0; t < 120; t++) internal.stepWorldOnce(world, 0, 0);
    expect(world.tick).toBe(120);

    await internal.handleSortieEnd('abort');
    const json = c.exportReplayJson();
    expect(json).not.toBeNull();
    const replay = JSON.parse(json!) as { contentHash: number; simSchemaVersion: number; launchSpec: LaunchRunSpecV4 };
    expect(replay.contentHash).toBe(CONTENT_HASH);
    expect(replay.simSchemaVersion).toBe(SIM_SCHEMA_VERSION);
    expect(replay.launchSpec.campaignMode).toBe('classic');
    expect(replay.launchSpec.startSectorId).toBe('classic_s1');
    expect(dbg().runReplayJson(json!)).toMatchObject({ ok: true, tick: 120, mismatchTick: -1 });
  });

  it('never lets Tab B discard a live Classic checkpoint Tab A is flying (lease-safe), and Tab A still settles with full payout', async () => {
    // Two genuine IndexedDB tabs sharing one save: BroadcastChannel arbitration makes the lease real.
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = fakeIndexedDB;
    const storages: IndexedDBStorageV4[] = [];
    try {
      await deleteStorageDatabase();
      const storageA = await IndexedDBStorageV4.open({ arbitrationMs: 5 });
      storages.push(storageA);
      const tabA = await bootFresh({ storage: storageA });
      const internalA = internalsOf(tabA);
      const dbgA = dbg(); // Tab A's own bridge (Tab B re-mounts the global alias below)
      tabA.actions.setCampaignMode('classic');
      await internalA.profileWriteQueue;
      dbgA.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        startWeaponLevel: 1,
        seed: 61,
        sectorId: 'classic_s2',
        maxSectorIndex: 9,
      });
      const worldA = dbgA.getWorldState()!;
      expect(worldA.timeline.sectorId).toBe('classic_s2');
      addScore(worldA, 1_200, CONTENT_REGISTRY);
      internalA.commitSectorCheckpoint(worldA);
      await internalA.storageQueue;
      const ownerRunId = internalA.runId;
      expect(await storageA.peekCheckpoint()).toMatchObject({
        ownerRunId,
        nextSectorId: 'classic_s2',
        contentHash: CONTENT_HASH,
      });
      expect(tabA.hudStore.getSnapshot()).toMatchObject({ hasCheckpoint: true, runCheckpoint: { sectorName: 'SWAMP & HARBOR BASE' } });

      // Tab B opens on the same save while Tab A is still flying `ownerRunId` and holding its lease.
      const storageB = await IndexedDBStorageV4.open({ arbitrationMs: 5 });
      storages.push(storageB);
      const tabB = await bootFresh({ storage: storageB });
      const internalB = internalsOf(tabB);
      const snapB0 = tabB.hudStore.getSnapshot();
        expect(snapB0.hasCheckpoint).toBe(true);
      expect(snapB0.runCheckpoint?.nextSectorId).toBe('classic_s2');
      expect(snapB0.runCheckpoint?.sectorName).toBe('SWAMP & HARBOR BASE');

      tabB.actions.discardCheckpoint();
      await internalB.storageQueue;

      // Neither deleted nor tombstoned: Tab B is told the sortie is live in another tab and keeps seeing it.
      expect(await storageB.peekCheckpoint()).toMatchObject({
        ownerRunId,
        nextSectorId: 'classic_s2',
      });
      expect((await storageB.loadProfile())!.settledRunIds).not.toContain(ownerRunId);
      const snapB = tabB.hudStore.getSnapshot();
      expect(snapB.tabLockConflict).toBe(true);
      expect(snapB.storageWarning).toMatch(/Another tab is currently flying this sortie/);
      expect(snapB.hasCheckpoint).toBe(true);
      expect(snapB.runCheckpoint?.nextSectorId).toBe('classic_s2');
      expect(snapB.runCheckpoint?.sectorName).toBe('SWAMP & HARBOR BASE');
      expect(internalsOf(tabB).checkpoint?.ownerRunId).toBe(ownerRunId);

      // Tab A keeps its lease (a further checkpoint write stays clean) and settles with the FULL payout.
      internalA.commitSectorCheckpoint(worldA);
      await internalA.storageQueue;
      expect(tabA.hudStore.getSnapshot().storageWarning).toBeNull();
      expect(tabA.hudStore.getSnapshot().tabLockConflict).toBe(false);
      expect(tabA.hudStore.getSnapshot().hasCheckpoint).toBe(true);

      await dbgA.forceSettleSector1ForTest({ fullDismantle: true });
      await internalA.settlePromise;
      const snapA = tabA.hudStore.getSnapshot();
      expect(snapA.debrief?.outcome).toBe('victory');
      // Every Score point earned in the run (banked 1,200 + the boss / dismantle remainder) lands once.
      expect(snapA.debrief?.score).toBeGreaterThan(1_200);
      expect(snapA.profileV4.highScores[0]?.score).toBe(snapA.debrief?.score);
      expect(snapA.profileV4.stats.bestScoreSolo).toBe(snapA.debrief?.score);
      expect(snapA.profileV4.clearedBossIds).toContain('boss_s1_colossus');
      expect(snapA.profileV4.settledRunIds).toContain(ownerRunId);
      expect(await storageA.peekCheckpoint()).toBeNull();
      expect(internalsOf(tabA).checkpoint).toBeNull();
    } finally {
      for (const storage of storages) storage.close();
      delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    }
  });

  it('publishes the Live ProfileSaveV4 on the HUD and round-trips it through export / import', async () => {
    const c = await bootFresh();
    await dbg().setProfileV4({ lastP1Weapon: 'wpn_flamer', lastP2Weapon: 'wpn_beam', arcadePureDefault: true });
    const snap = c.hudStore.getSnapshot();
    expect(snap.profileV4.lastP1Weapon).toBe('wpn_flamer');
    expect(snap.profileV4.lastP2Weapon).toBe('wpn_beam');
    expect(snap.profileV4.arcadePureDefault).toBe(true);
    expect(snap.arcadePure).toBe(true);
    expect(snap.settings).toBe(snap.profileV4.settings); // `settings` aliases `profileV4.settings`
    expect(snap.pilots[0].weaponId).toBe('wpn_flamer');
    const json = dbg().exportProfileJson();
    expect(dbg().importProfileJson(json)).toEqual(snap.profileV4);
    expect(await dbg().getPersistedProfile()).toEqual(snap.profileV4);
  });

  it('keeps ROM-faithful Classic boss audio: uninterrupted stage BGM at 1.0x, zero Core klaxon/ducking, while Core bosses keep klaxon + boss theme', async () => {
    const c = await bootFresh();
    const internal = internalsOf(c);
    const playMusic = vi.spyOn(internal.audio, 'playMusic');
    const setTempo = vi.spyOn(internal.audio, 'setTempoScale');
    const routedTypes: string[] = [];
    vi.spyOn(internal.audio, 'handleEvents').mockImplementation((evs) => {
      for (const ev of evs) routedTypes.push(ev.type);
    });

    // Classic Stage 2 (`classic_s2`, boss `boss_c2_gantry`)
    dbg().startDirectCombat({
      mode: 'solo',
      weapon: 'wpn_spread',
      startWeaponLevel: 3,
      seed: 11,
      sectorId: 'classic_s2',
      maxSectorIndex: 9,
    });
    const classicWorld = dbg().getWorldState()!;
    const classicBossSegIdx = CONTENT_REGISTRY.classicSectors!.classic_s2.segments.findIndex((s) => s.kind === 'boss');
    expect(classicBossSegIdx).toBeGreaterThanOrEqual(0);
    initSectorTimeline(classicWorld, 'classic_s2', 1, CONTENT_REGISTRY, classicBossSegIdx);

    playMusic.mockClear();
    setTempo.mockClear();
    routedTypes.length = 0;

    // Tick 1: boss_warning fires in sim -> stage BGM stays `bgm_classic_s2`, Core klaxon/ducking suppressed.
    internal.stepWorldOnce(classicWorld, 0, 0);
    expect(playMusic).toHaveBeenLastCalledWith('bgm_classic_s2');
    expect(routedTypes).not.toContain('boss_warning');
    const warnSnap = c.hudStore.getSnapshot();
    expect(warnSnap.banner).toMatchObject({ kind: 'boss_warning', headline: 'WARNING!' });
    expect(warnSnap.banner?.audioCaption).toBeUndefined();

    // Tick 2: boss_spawned fires -> combat rumble routes, tempo stays locked at 1.0x.
    internal.stepWorldOnce(classicWorld, 0, 0);
    expect(classicWorld.boss.active).toBe(true);
    expect(routedTypes).toContain('boss_spawned');
    expect(playMusic).toHaveBeenLastCalledWith('bgm_classic_s2');
    expect(setTempo.mock.calls.every(([s]) => s === 1.0)).toBe(true);

    // Trigger Phase 2 shift by finishing entry and dropping core HP below phase 2 threshold.
    classicWorld.boss.entryRemainingTicks = 0;
    for (const e of classicWorld.pools.enemies) {
      if (e.active && e.bossPartId !== null) e.hpSub = Math.max(1, Math.floor(e.maxHpSub * 0.45));
    }
    routedTypes.length = 0;
    internal.stepWorldOnce(classicWorld, 0, 0);
    expect(classicWorld.boss.phaseIndex).toBeGreaterThanOrEqual(1);
    expect(routedTypes).not.toContain('boss_phase_shift');
    expect(routedTypes).not.toContain('boss_enrage');
    expect(setTempo.mock.calls.every(([s]) => s === 1.0)).toBe(true);
    expect(playMusic).toHaveBeenLastCalledWith('bgm_classic_s2');

    // Regression guard: Core Sector 1 boss STILL receives Core `boss_warning` klaxon, switches to `bgm_boss1`, and shows `[KLAXON]`.
    dbg().startDirectCombat({
      mode: 'solo',
      weapon: 'wpn_spread',
      startWeaponLevel: 3,
      seed: 12,
      sectorId: 'sec_1_emerald_foothills',
    });
    const coreWorld = dbg().getWorldState()!;
    const coreBossSegIdx = CONTENT_REGISTRY.sectors.sec_1_emerald_foothills.segments.findIndex((s) => s.kind === 'boss');
    initSectorTimeline(coreWorld, 'sec_1_emerald_foothills', 0, CONTENT_REGISTRY, coreBossSegIdx);
    playMusic.mockClear();
    routedTypes.length = 0;
    internal.stepWorldOnce(coreWorld, 0, 0);
    expect(routedTypes).toContain('boss_warning');
    expect(playMusic).toHaveBeenLastCalledWith('bgm_boss1');
    expect(c.hudStore.getSnapshot().banner).toMatchObject({
      kind: 'boss_warning',
      headline: 'WARNING!',
      audioCaption: '[KLAXON]',
    });
  });

  it('plays ROM Track 0x07 (bgm_classic_clear) across Classic Stages 1-9 clear & Refit Bay, then yields to next stage BGM, while Stage 10 plays bgm_classic_victory', async () => {
    const c = await bootFresh();
    const internal = internalsOf(c);
    const playMusic = vi.spyOn(internal.audio, 'playMusic');
    const routedTypes: string[] = [];
    vi.spyOn(internal.audio, 'handleEvents').mockImplementation((evs) => {
      for (const ev of evs) routedTypes.push(ev.type);
    });

    // 1. Classic Stage 2 boss defeat -> immediately switches to `bgm_classic_clear`, stays on it through Refit Bay,
    //    then transitions cleanly to `bgm_classic_s3` once Refit Bay closes.
    dbg().startDirectCombat({
      mode: 'solo',
      weapon: 'wpn_spread',
      startWeaponLevel: 3,
      seed: 19,
      sectorId: 'classic_s2',
      maxSectorIndex: 9,
    });
    const s2 = dbg().getWorldState()!;
    const s2BossSegIdx = CONTENT_REGISTRY.classicSectors!.classic_s2.segments.findIndex((s) => s.kind === 'boss');
    initSectorTimeline(s2, 'classic_s2', 1, CONTENT_REGISTRY, s2BossSegIdx);
    internal.stepWorldOnce(s2, 0, 0);
    internal.stepWorldOnce(s2, 0, 0);
    expect(s2.boss.active).toBe(true);

    // Defeat boss cleanly: kill all active boss parts/cores.
    s2.boss.entryRemainingTicks = 0;
    for (const e of s2.pools.enemies) {
      if (e.active && e.bossPartId !== null) e.hpSub = 0;
    }
    playMusic.mockClear();
    routedTypes.length = 0;
    internal.stepWorldOnce(s2, 0, 0);
    expect(s2.boss.defeated).toBe(true);
    expect(routedTypes).toContain('boss_defeated');
    expect(routedTypes).not.toContain('sector_cleared');
    expect(playMusic).toHaveBeenLastCalledWith('bgm_classic_clear');

    // Step through boss-death hitstop + the 180-tick Stage Clear fly-off into the Refit Bay (`RefitOffer`).
    for (let t = 0; t < 240 && s2.phase === 'Playing'; t++) internal.stepWorldOnce(s2, 0, 0);
    expect(s2.phase).toBe('RefitOffer');
    expect(s2.timeline.sectorId).toBe('classic_s3');
    expect(playMusic).toHaveBeenLastCalledWith('bgm_classic_clear');

    // Complete Refit Bay choices -> phase returns to `Playing` on Stage 3 with `bgm_classic_s3`.
    let guard = 0;
    while (s2.phase === 'RefitOffer' && guard++ < 8) {
      c.actions.submitDraftCommand(0, 'pick_0');
    }
    expect(s2.phase).toBe('Playing');
    expect(playMusic).toHaveBeenLastCalledWith('bgm_classic_s3');

    // 1b. Classic Stage 1 (no end boss) map finish -> immediately switches to `bgm_classic_clear`.
    dbg().startDirectCombat({
      mode: 'solo',
      weapon: 'wpn_spread',
      startWeaponLevel: 1,
      seed: 21,
      sectorId: 'classic_s1',
      maxSectorIndex: 9,
    });
    const s1 = dbg().getWorldState()!;
    s1.timeline.takeoffTicksRemaining = 0;
    s1.timeline.segmentIndex = CONTENT_REGISTRY.classicSectors!.classic_s1.segments.length;
    playMusic.mockClear();
    internal.stepWorldOnce(s1, 0, 0);
    expect(s1.timeline.sectorClearGraceTicks).toBeGreaterThan(0);
    expect(playMusic).toHaveBeenLastCalledWith('bgm_classic_clear');

    // 2. Classic Stage 10 (final stage) boss defeat -> skips `bgm_classic_clear` and plays `bgm_classic_victory` (Track 0x06) on Victory.
    dbg().startDirectCombat({
      mode: 'solo',
      weapon: 'wpn_spread',
      startWeaponLevel: 6,
      seed: 23,
      sectorId: 'classic_s10',
      maxSectorIndex: 9,
    });
    const s10 = dbg().getWorldState()!;
    const s10BossSegIdx = CONTENT_REGISTRY.classicSectors!.classic_s10.segments.findIndex((s) => s.kind === 'boss');
    initSectorTimeline(s10, 'classic_s10', 9, CONTENT_REGISTRY, s10BossSegIdx);
    internal.stepWorldOnce(s10, 0, 0);
    internal.stepWorldOnce(s10, 0, 0);
    expect(s10.boss.active).toBe(true);
    s10.boss.entryRemainingTicks = 0;
    for (const e of s10.pools.enemies) {
      if (e.active && e.bossPartId !== null) e.hpSub = 0;
    }
    playMusic.mockClear();
    internal.stepWorldOnce(s10, 0, 0);
    expect(s10.boss.defeated).toBe(true);
    expect(playMusic).not.toHaveBeenCalledWith('bgm_classic_clear');

    for (let t = 0; t < 240 && s10.phase === 'Playing'; t++) internal.stepWorldOnce(s10, 0, 0);
    expect(s10.phase).toBe('Victory');
    await internal.settlePromise;
    expect(playMusic).toHaveBeenLastCalledWith('bgm_classic_victory');
  });
});

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveV8Mapping, type V8MappingManifest } from '@render/sprites/v8Packs';

// ── 2. Renderer Heavy Sprites, Tilemap Wiring & Squadron-Wipe VFX ────────────

describe('Phase C — Renderer Heavy Sprites, Authored Tilemap Wiring & Squadron-Wipe VFX', () => {
  it('maps all 6 Wave 2 heavy enemies and ground husks to committed v0.8 pack sprites', () => {
    const expectedEnemySprites = {
      enemy_heavy_landship: 'enemy_heavy_landship',
      enemy_heavy_cruiser: 'enemy_heavy_cruiser',
      enemy_super_bomber: 'enemy_super_bomber',
      enemy_heavy_turret: 'enemy_heavy_turret',
      enemy_destructible_hangar: 'enemy_destructible_hangar',
      enemy_destructible_bridge: 'enemy_destructible_bridge',
    } as const;

    for (const [enemyId, spriteId] of Object.entries(expectedEnemySprites)) {
      expect(ENEMY_SPRITES[enemyId]).toBe(spriteId);
    }

    expect(huskKindForEnemyId('enemy_heavy_landship')).toBe('husk_heavy_landship');
    expect(huskKindForEnemyId('enemy_destructible_hangar')).toBe('husk_destructible_hangar');
    expect(huskKindForEnemyId('enemy_destructible_bridge')).toBe('husk_destructible_bridge');

    const root = resolve(__dirname, '../..');
    const packs = (JSON.parse(readFileSync(resolve(root, 'assets/sprites/packs.json'), 'utf8')) as { packs: string[] }).packs;
    const manifests: V8MappingManifest[] = [];
    const spriteIds = new Set<string>();
    for (const dir of packs) {
      const f = resolve(root, 'assets/sprites', dir, 'manifest.json');
      if (!existsSync(f)) continue;
      const m = JSON.parse(readFileSync(f, 'utf8')) as V8MappingManifest;
      manifests.push(m);
      for (const s of m.sprites) spriteIds.add(s.id);
    }
    const mapping = resolveV8Mapping(manifests, (id) => Object.hasOwn(CONTENT_REGISTRY.enemies, id));
    for (const spriteId of Object.values(expectedEnemySprites)) {
      const target = mapping.aliases.get(spriteId);
      expect(target, `v0.8 packs map ${spriteId}`).toBeDefined();
      expect(spriteIds.has(target!), `${spriteId} -> ${target}`).toBe(true);
    }
    for (const enemyId of ['enemy_heavy_landship', 'enemy_destructible_hangar', 'enemy_destructible_bridge'] as const) {
      const husk = huskKindForEnemyId(enemyId);
      const wreck = mapping.wrecks.get(enemyId) ?? mapping.aliases.get(husk);
      expect(wreck, `v0.8 packs map wreck for ${enemyId} (${husk})`).toBeDefined();
      expect(spriteIds.has(wreck!), `${enemyId} -> ${wreck}`).toBe(true);
    }
  });

  it('binds per-sector AuthoredTileTerrainField via setActiveSectorTilemap across classic_s1 -> classic_s2 with ZERO extra VRAM', async () => {
    const s1Tilemap = CONTENT_REGISTRY.classicSectors!.classic_s1.tilemap!;
    const s2Tilemap = CONTENT_REGISTRY.classicSectors!.classic_s2.tilemap!;
    expect(s1Tilemap).not.toBe(s2Tilemap);

    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources();
      const baselineVram = renderer.getVramMetrics();

      renderer.setActiveSectorTilemap('classic_s1', s1Tilemap);
      renderer.setActiveSectorTilemap('classic_s2', s2Tilemap);

      const TIGHT_ATLAS_SENTINEL_BYTES = 40 * 1024 * 1024;
      const TIGHT_TOTAL_SENTINEL_BYTES = 56 * 1024 * 1024;

      await renderer.prepareSector('classic_s1', 0);
      expect(renderer.currentSectorId).toBe('classic_s1');
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);
      const s1Vram = renderer.getVramMetrics();
      expect(s1Vram.terrainRibbonVramBytes).toBeLessThanOrEqual(baselineVram.terrainRibbonVramBytes);
      expect(s1Vram.atlasVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);
      expect(s1Vram.totalVramBytes).toBeLessThanOrEqual(TOTAL_VRAM_BUDGET_BYTES);
      expect(s1Vram.atlasVramBytes).toBeLessThanOrEqual(TIGHT_ATLAS_SENTINEL_BYTES);
      expect(s1Vram.totalVramBytes).toBeLessThanOrEqual(TIGHT_TOTAL_SENTINEL_BYTES);

      await renderer.prepareSector('classic_s2', 0);
      expect(renderer.currentSectorId).toBe('classic_s2');
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);
      const s2Vram = renderer.getVramMetrics();
      expect(s2Vram.terrainRibbonVramBytes).toBeLessThanOrEqual(baselineVram.terrainRibbonVramBytes);
      expect(s2Vram.atlasVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);
      expect(s2Vram.totalVramBytes).toBeLessThanOrEqual(TOTAL_VRAM_BUDGET_BYTES);
      expect(s2Vram.atlasVramBytes).toBeLessThanOrEqual(TIGHT_ATLAS_SENTINEL_BYTES);
      expect(s2Vram.totalVramBytes).toBeLessThanOrEqual(TIGHT_TOTAL_SENTINEL_BYTES);

      // Swapping back to classic_s1 reproduces exact s1Vram (zero leaked VRAM)
      await renderer.prepareSector('classic_s1', 0);
      expect(renderer.getVramMetrics().terrainRibbonVramBytes).toBe(s1Vram.terrainRibbonVramBytes);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('emits crisp gold SQUADRON CLEAR callout + gold shock ring on squadron_wiped sim events without affecting L4 coverage', () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources();
      const spec: LaunchRunSpecV4 = {
        seed: 77,
        mode: 'solo',
        campaignMode: 'core',
        runKind: 'campaign',
        weapons: ['wpn_spread', null],
        startSectorId: 'sec_1_emerald_foothills',
        startSegmentIndex: 0,
        maxSectorIndex: 5,
        startWeaponLevel: 1,
        practicePhase: 1,
        practiceBossId: null,
        threatRank: 0,
        arcadePure: false,
        doctrineKits: [null, null],
        practiceSnapshot: [null, null],
        initialAutofire: [true, true],
      };
      const world = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);

      const ev = pushEvent(world.events, 'squadron_wiped', 42);
      expect(ev).not.toBeNull();
      ev!.xFx = 135 * FX_SCALE;
      ev!.yFx = 140 * FX_SCALE;
      ev!.value = 1500;

      renderer.onSimTick(world);

      const activeCallouts = renderer.vfx.callouts.filter((c) => c.active);
      expect(activeCallouts.some((c) => c.text === 'SQUADRON CLEAR +1500')).toBe(true);
      const clearCallout = activeCallouts.find((c) => c.text === 'SQUADRON CLEAR +1500')!;
      expect(clearCallout.layer).toBe('L5_ExplosionsPickups');
      expect(clearCallout.color).toBe(RUNTIME_COLORS.calloutPower.color);

      const activeGoldRings = renderer.vfx.rings.filter(
        (r) => r.active && r.kind === 'power_level' && r.color === RUNTIME_COLORS.powerRing.color,
      );
      expect(activeGoldRings.length).toBeGreaterThanOrEqual(1);
      expect(renderer.vfx.sparks.some((p) => p.active)).toBe(true);
      // Zero L4 coverage impact
      expect(renderer.getLastCoverageStats().coverageRatio).toBe(0);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
      window.history.replaceState(null, '', '/');
    }
  });
});
