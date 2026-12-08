// @vitest-environment jsdom
/**
 * Phase C — Built-in, always-unlocked Classic 10-Stage Campaign integration tests for:
 *  - `GameController`: immediate availability on boot (zero ROM import step), campaign switching,
 *    Classic Stage 1 launch (`classic_s1`), 60-tick run, HUD stage metadata / banner / music routing,
 *    Drop-In & Boss Practice staying on Core sectors, Sortie Again staying on Classic, Abort to Hangar,
 *    Classic checkpoint persistence across stages (reload -> Continue -> `resumeCheckpoint()`), replay
 *    verification against the built-in registry, and multi-tab lease-safe `discardCheckpoint()`.
 *  - `PixiRenderer` heavy 2× sprites, ground husks (`livingWorld.ts`), per-sector authored tilemap
 *    binding (`setActiveSectorTilemap`) with zero extra VRAM, and `'squadron_wiped'` gold callout / ring VFX.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { indexedDB as fakeIndexedDB } from 'fake-indexeddb';
import { GameController, type GameControllerOptions } from '@app/gameController';
import { CLASSIC_SECTOR_ORDER, CLASSIC_STAGE_META } from '@content/classic';
import { createDefaultMirrorRanks } from '@content/mirror';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { RunCheckpointV3 } from '@content/saveTypes';
import type { ClassicSectorId } from '@content/types';
import { PAR_BUILD_BY_SECTOR } from '@content/types';
import { FX_SCALE, SIM_SCHEMA_VERSION } from '@sim/constants';
import { addSalvage, bankCurrentSectorRewards } from '@sim/systems/economy';
import { initSectorTimeline } from '@sim/systems/timeline';
import { pushEvent } from '@sim/state/events';
import { createWorldState, type WorldState } from '@sim/state/world';
import { resolvePilotLoadoutV3 } from '@sim/systems/progression';
import { huskKindForEnemyId } from '@render/livingWorld';
import { ENEMY_SPRITES, PixiRenderer } from '@render/renderer';
import { AuthoredTileTerrainField } from '@render/terrain/sectorTerrainField';
import { RUNTIME_COLORS } from '@render/vfx';
import {
  IndexedDBStorageV3,
  MemoryStorageAdapterV3,
  STORAGE_DB_NAME,
} from '@platform/storage';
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
  readonly settlePromise: Promise<void> | null;
  readonly checkpoint: RunCheckpointV3 | null;
  readonly runId: string;
  readonly audio: AudioEngine;
  commitSectorCheckpoint(world: WorldState): void;
  stepWorldOnce(world: WorldState, p1Mask: number, p2Mask: number): void;
  handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void>;
}

function internalsOf(c: GameController): ControllerInternals {
  return c as unknown as ControllerInternals;
}

async function deleteStorageDatabase(): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(STORAGE_DB_NAME);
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
    setLiveries: noop,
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
    const c = new GameController({ disableRenderer: true, storage: new MemoryStorageAdapterV3(), ...options });
    controllers.push(c);
    await c.init();
    return c;
  }

  it('boots with Classic built in and always unlocked: setCampaignMode("classic") applies immediately with zero import step', async () => {
    const c = await bootFresh();
    const boot = c.hudStore.getSnapshot();
    expect(boot.screen).toBe('title');
    expect(boot.campaignMode).toBe('core');
    expect(boot.hasResumableCheckpoint).toBe(false);

    // No ROM library state is published anywhere on the HUD anymore.
    const deprecated = boot as unknown as Record<string, unknown>;
    for (const key of [
      'classicRomReady',
      'classicRomTitle',
      'classicRomStageCount',
      'classicRomSpawnCount',
      'classicRomError',
      'hasDiscardableCheckpoint',
    ]) {
      expect(deprecated[key]).toBeUndefined();
    }
    expect('importClassicRom' in c.actions).toBe(false);
    expect('removeClassicRom' in c.actions).toBe(false);

    // The switch is immediate, idempotent, and never launches a sortie by itself.
    c.actions.setCampaignMode('classic');
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');
    c.actions.setCampaignMode('classic');
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');
    expect(c.hudStore.getSnapshot().screen).toBe('title');
    c.actions.setCampaignMode('core');
    expect(c.hudStore.getSnapshot().campaignMode).toBe('core');
    c.actions.setCampaignMode('classic');
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');
    expect(window.__fireSharkerDebug!.getWorldState()).toBeNull();
  });

  it('launches Classic Stage 1 (AIRBASE ASSAULT) straight from a fresh boot, runs deterministic takeoff rollout and publishes banner, HUD metadata & Classic OST', async () => {
    const c = await bootFresh();
    const internal = internalsOf(c);
    const playMusic = vi.spyOn(internal.audio, 'playMusic');
    c.actions.setCampaignMode('classic');

    c.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    const world = window.__fireSharkerDebug!.getWorldState()!;
    expect(world.timeline.sectorId).toBe('classic_s1');
    expect(world.timeline.sectorIndex).toBe(0);
    expect(world.timeline.segmentKind).toBe('scroll_map');
    expect(world.timeline.takeoffTotalTicks).toBe(180);
    expect(world.timeline.takeoffTicksRemaining).toBe(180);
    expect(world.rules.kind).toBe('campaign');
    expect(world.rules.maxSectorIndex).toBe(9);
    expect(world.contentHash).toBe(CONTENT_HASH);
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
    expect(snap.sectorActSalvageBps).toBe(10_000);
    // Classic Stage 01 banner (`CLASSIC // STAGE 01` kicker from the built-in `actLabel`).
    expect(snap.banner).toMatchObject({
      kind: 'sector_start',
      headline: 'AIRBASE ASSAULT',
      subtitle: 'CLASSIC // STAGE 01',
    });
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

  it('routes HUD stage name / Act index / Act salvage and the stage music for all ten Classic stages (classic_s1..classic_s10)', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const playMusic = vi.spyOn(internalsOf(c).audio, 'playMusic');

    expect(CLASSIC_STAGE_META.map((m) => m.displayName)).toEqual([
      'AIRBASE ASSAULT', 'SWAMP & HARBOR BASE', 'AZURE ARCHIPELAGO', 'CHASM & RAIL YARDS', 'OLIVE MILITARY COMPLEX',
      'DUNES & TRENCH MAZE', 'METROPOLIS & CANAL', 'REEF ARMADA', 'GLACIER & PIPELINES', 'CITADEL STRONGHOLD',
    ]);
    expect(CLASSIC_STAGE_META.map((m) => m.trackId)).toEqual([
      'bgm_classic_s1', 'bgm_classic_s2', 'bgm_classic_s3', 'bgm_classic_s4', 'bgm_classic_s5',
      'bgm_classic_s1', 'bgm_classic_s2', 'bgm_classic_s3', 'bgm_classic_s4', 'bgm_classic_s5',
    ]);
    expect(CLASSIC_STAGES.map((stage) => [stage.def.actIndex, stage.def.actSalvageBps])).toEqual([
      [1, 10_000], [1, 10_000], [1, 10_000], [1, 10_000], [2, 13_000],
      [2, 13_000], [2, 13_000], [3, 16_000], [3, 16_000], [3, 16_000],
    ]);

    for (const { meta, index, def } of CLASSIC_STAGES) {
      dbg.startDirectCombat({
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
      expect(snap.sectorActSalvageBps, meta.sectorId).toBe(def.actSalvageBps);
      expect(playMusic, meta.sectorId).toHaveBeenLastCalledWith(meta.trackId);
      expect(dbg.getWorldState()!.rules.maxSectorIndex, meta.sectorId).toBe(9);
    }

    // Core sectors keep resolving through the shared strings table and core Act salvage multipliers.
    dbg.startDirectCombat({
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
    expect(core.sectorActSalvageBps).toBe(13_000);
    expect(playMusic).toHaveBeenLastCalledWith('bgm_sector3');
  });

  it('keeps Sortie Again on the Classic campaign and returns to the Hangar cleanly on Abort', async () => {
    const storage = new MemoryStorageAdapterV3();
    const c = await bootFresh({ storage });
    const dbg = window.__fireSharkerDebug!;
    const internal = internalsOf(c);
    c.actions.setCampaignMode('classic');

    c.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    expect(dbg.getWorldState()!.timeline.sectorId).toBe('classic_s1');

    // Sortie Again relaunches Stage 1 of the Classic campaign, never Core Sector 1.
    c.actions.restartSortie();
    await internal.settlePromise;
    await internal.storageQueue;
    const again = dbg.getWorldState()!;
    expect(again.timeline.sectorId).toBe('classic_s1');
    expect(again.timeline.sectorIndex).toBe(0);
    expect(again.rules.maxSectorIndex).toBe(9);
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');

    // Abort to Hangar settles the run and leaves a clean Hangar with no checkpoint left behind.
    c.actions.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;
    const hangar = c.hudStore.getSnapshot();
    expect(hangar.screen).toBe('hangar');
    expect(hangar.campaignMode).toBe('classic');
    expect(hangar.hasResumableCheckpoint).toBe(false);
    expect(hangar.checkpointSectorName).toBeNull();
    expect(dbg.getWorldState()).toBeNull();
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toBeNull();
  });

  it('keeps Drop-In and Boss Practice on the Core sectors while Classic is selected, and switches back to Core on request', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = internalsOf(c);
    c.actions.setCampaignMode('classic');
    await dbg.seedSaveForTest({ unlockedActCiphers: 1, unlockedBossPractice: ['boss_s1_colossus'] });
    await internal.storageQueue;

    c.actions.startSortie({ mode: 'solo', sortie: { kind: 'drop_in', act: 2 } });
    const dropIn = dbg.getWorldState()!;
    expect(dropIn.timeline.sectorId).toBe('sec_3_foundry_rail');
    expect(dropIn.timeline.sectorIndex).toBe(2);
    expect(dropIn.rules.kind).toBe('drop_in');
    expect(dropIn.rules.maxSectorIndex).toBe(5);
    expect(c.hudStore.getSnapshot().sectorName).toBe('Foundry Rail Corridor');

    c.actions.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: PAR_BUILD_BY_SECTOR[0].parWeaponLevel },
    });
    const practice = dbg.getWorldState()!;
    expect(practice.timeline.sectorId).toBe('sec_1_emerald_foothills');
    expect(practice.rules.kind).toBe('boss_practice');
    expect(practice.rules.maxSectorIndex).toBe(0);
    // Flying a Core-only mode never changes the pilot's campaign selection.
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');

    c.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    expect(dbg.getWorldState()!.timeline.sectorId).toBe('classic_s1');

    c.actions.setCampaignMode('core');
    c.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    const core = dbg.getWorldState()!;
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
      const storage = new MemoryStorageAdapterV3();

      // Session 1: launch Classic Stage 1, bank the stage, hand off to the next stage (the controller
      // commits the checkpoint on the sector change).
      const c1 = await bootFresh({ storage });
      const internal1 = internalsOf(c1);
      c1.actions.setCampaignMode('classic');
      c1.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
      const world1 = window.__fireSharkerDebug!.getWorldState()!;
      expect(world1.timeline.sectorId).toBe('classic_s1');
      for (let t = 0; t < 30; t++) internal1.stepWorldOnce(world1, 0, 0);
      addSalvage(world1, 120);
      bankCurrentSectorRewards(world1, 0, CONTENT_REGISTRY);
      initSectorTimeline(world1, sectorId, index, CONTENT_REGISTRY);
      internal1.stepWorldOnce(world1, 0, 0);
      await internal1.storageQueue;

      const stored = (await storage.peekCheckpoint(SIM_SCHEMA_VERSION))!;
      expect(stored).toMatchObject({ nextSectorId: sectorId, contentHash: CONTENT_HASH, paidThroughSector: index });
      expect(stored.launchSpec.rules.maxSectorIndex).toBe(9);
      expect(c1.hudStore.getSnapshot()).toMatchObject({
        hasResumableCheckpoint: true,
        checkpointSectorId: sectorId,
        checkpointSectorName: meta.displayName,
      });
      expect(c1.hudStore.getSnapshot().saveV3.salvage).toBe(120);

      // Reload: a fresh controller on the same save is immediately resumable (no ROM / hydration step).
      c1.dispose();
      const c2 = await bootFresh({ storage });
      const internal2 = internalsOf(c2);
      const playMusic = vi.spyOn(internalsOf(c2).audio, 'playMusic');
      const reloaded = c2.hudStore.getSnapshot();
      expect(reloaded.screen).toBe('title');
      expect(reloaded.hasResumableCheckpoint).toBe(true);
      expect(reloaded.checkpointSectorId).toBe(sectorId);
      expect(reloaded.checkpointSectorName).toBe(meta.displayName);
      expect(reloaded.saveV3.salvage).toBe(120);

      c2.actions.resumeCheckpoint();
      await internal2.storageQueue;
      const resumed = c2.hudStore.getSnapshot();
      const world2 = window.__fireSharkerDebug!.getWorldState()!;
      expect(resumed.screen).toBe('combat');
      expect(resumed.campaignMode).toBe('classic');
      expect(resumed.sectorId).toBe(sectorId);
      expect(resumed.sectorName).toBe(meta.displayName);
      expect(resumed.sectorActIndex).toBe(def.actIndex);
      expect(resumed.sectorActSalvageBps).toBe(def.actSalvageBps);
      expect(playMusic).toHaveBeenLastCalledWith(meta.trackId);
      expect(world2.timeline.sectorId).toBe(sectorId);
      expect(world2.timeline.sectorIndex).toBe(index);
      expect(world2.tick).toBe(31);
      expect(world2.rules.maxSectorIndex).toBe(9);
      expect(world2.economy.bankedRewards.salvage).toBe(120);

      // Sortie Again after a resume relaunches the Classic campaign from Stage 1.
      c2.actions.restartSortie();
      await internal2.settlePromise;
      await internal2.storageQueue;
      expect(window.__fireSharkerDebug!.getWorldState()!.timeline.sectorId).toBe('classic_s1');
      expect(c2.hudStore.getSnapshot().campaignMode).toBe('classic');

      c2.actions.abortToHangar();
      await internal2.settlePromise;
      await internal2.storageQueue;
      expect(c2.hudStore.getSnapshot().screen).toBe('hangar');
      expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toBeNull();
    });
  }

  it('retires a stale Classic checkpoint left by an older build on boot instead of letting it block the next run', async () => {
    const storage = new MemoryStorageAdapterV3();
    const c1 = await bootFresh({ storage });
    const internal1 = internalsOf(c1);
    window.__fireSharkerDebug!.startDirectCombat({
      mode: 'solo',
      weapon: 'wpn_spread',
      startWeaponLevel: 1,
      seed: 65,
      sectorId: 'classic_s3',
      maxSectorIndex: 9,
    });
    const world = window.__fireSharkerDebug!.getWorldState()!;
    addSalvage(world, 70);
    bankCurrentSectorRewards(world, 0, CONTENT_REGISTRY);
    internal1.commitSectorCheckpoint(world);
    await internal1.storageQueue;
    const live = (await storage.peekCheckpoint(SIM_SCHEMA_VERSION))!;

    // Rewrite the record as an older build's Classic checkpoint: same stage, foreign content hash.
    const staleOwner = 'run_stale_classic';
    await storage.deleteCheckpoint(live.ownerRunId);
    await storage.commitSectorCheckpoint({
      kind: 'checkpoint',
      squadron: c1.hudStore.getSnapshot().saveV3,
      checkpoint: { ...live, ownerRunId: staleOwner, runId: staleOwner, contentHash: (CONTENT_HASH ^ 1) >>> 0 },
    });
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({ ownerRunId: staleOwner });
    c1.dispose();

    const c2 = await bootFresh({ storage });
    expect(c2.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);
    expect(c2.hudStore.getSnapshot().checkpointSectorName).toBeNull();
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toBeNull();
    expect((await storage.loadSquadron())!.settledRunIds).toContain(staleOwner);
  });

  it('records and verifies a Classic replay against the built-in registry', async () => {
    const c = await bootFresh();
    const internal = internalsOf(c);
    const dbg = window.__fireSharkerDebug!;
    c.actions.setCampaignMode('classic');
    c.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    const world = dbg.getWorldState()!;
    expect(world.timeline.sectorId).toBe('classic_s1');
    for (let t = 0; t < 120; t++) internal.stepWorldOnce(world, 0, 0);
    expect(world.tick).toBe(120);

    await internal.handleSortieEnd('abort');
    const json = c.exportReplayJson();
    expect(json).not.toBeNull();
    expect((JSON.parse(json!) as { contentHash: number }).contentHash).toBe(CONTENT_HASH);
    expect(dbg.runReplayJson(json!)).toMatchObject({ ok: true, tick: 120 });
  });

  it('never lets Tab B discard a live Classic checkpoint Tab A is flying (lease-safe), and Tab A still settles with full payout', async () => {
    // Two genuine IndexedDB tabs sharing one save: BroadcastChannel arbitration makes the lease real.
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = fakeIndexedDB;
    const storages: IndexedDBStorageV3[] = [];
    try {
      await deleteStorageDatabase();
      const storageA = await IndexedDBStorageV3.open({ arbitrationMs: 5 });
      storages.push(storageA);
      const tabA = await bootFresh({ storage: storageA });
      const dbgA = window.__fireSharkerDebug!;
      const internalA = internalsOf(tabA);
      tabA.actions.setCampaignMode('classic');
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
      addSalvage(worldA, 120);
      bankCurrentSectorRewards(worldA, 0, CONTENT_REGISTRY);
      internalA.commitSectorCheckpoint(worldA);
      await internalA.storageQueue;
      const ownerRunId = internalA.runId;
      expect(await storageA.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({
        ownerRunId,
        nextSectorId: 'classic_s2',
        contentHash: CONTENT_HASH,
      });
      expect(tabA.hudStore.getSnapshot().saveV3.salvage).toBe(120);

      // Tab B opens on the same save while Tab A is still flying `ownerRunId` and holding its lease.
      const storageB = await IndexedDBStorageV3.open({ arbitrationMs: 5 });
      storages.push(storageB);
      const tabB = await bootFresh({ storage: storageB });
      const internalB = internalsOf(tabB);
      const snapB0 = tabB.hudStore.getSnapshot();
      expect(snapB0.hasResumableCheckpoint).toBe(true);
      expect(snapB0.checkpointSectorId).toBe('classic_s2');
      expect(snapB0.checkpointSectorName).toBe('SWAMP & HARBOR BASE');

      tabB.actions.discardCheckpoint();
      await internalB.storageQueue;

      // Neither deleted nor tombstoned: Tab B is told the sortie is live in another tab and keeps seeing it.
      expect(await storageB.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({
        ownerRunId,
        nextSectorId: 'classic_s2',
      });
      expect((await storageB.loadSquadron())!.settledRunIds).not.toContain(ownerRunId);
      const snapB = tabB.hudStore.getSnapshot();
      expect(snapB.tabLockConflict).toBe(true);
      expect(snapB.storageWarning).toMatch(/Another tab is currently flying this sortie/);
      expect(snapB.hasResumableCheckpoint).toBe(true);
      expect(snapB.checkpointSectorId).toBe('classic_s2');
      expect(snapB.checkpointSectorName).toBe('SWAMP & HARBOR BASE');
      expect(internalB.checkpoint?.ownerRunId).toBe(ownerRunId);

      // Tab A keeps its lease (a further checkpoint write stays clean) and settles with the FULL payout.
      internalA.commitSectorCheckpoint(worldA);
      await internalA.storageQueue;
      expect(tabA.hudStore.getSnapshot().storageWarning).toBeNull();
      expect(tabA.hudStore.getSnapshot().tabLockConflict).toBe(false);
      expect(tabA.hudStore.getSnapshot().hasResumableCheckpoint).toBe(true);

      await dbgA.forceSettleSector1ForTest({ fullDismantle: true });
      await internalA.settlePromise;
      const snapA = tabA.hudStore.getSnapshot();
      expect(snapA.debrief?.outcome).toBe('victory');
      // Banked 120 was credited at checkpoint time; the settlement pays the boss remainder on top.
      expect(snapA.debrief?.rewards.salvage).toBeGreaterThan(120);
      expect(snapA.saveV3.salvage).toBe(snapA.debrief?.rewards.salvage);
      expect(snapA.saveV3.settledRunIds).toContain(ownerRunId);
      expect(await storageA.peekCheckpoint(SIM_SCHEMA_VERSION)).toBeNull();
    } finally {
      for (const storage of storages) storage.close();
      delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    }
  });
});

// ── 2. Renderer Heavy Sprites, Tilemap Wiring & Squadron-Wipe VFX ────────────

describe('Phase C — Renderer Heavy Sprites, Authored Tilemap Wiring & Squadron-Wipe VFX', () => {
  it('maps all 6 Wave 2 heavy enemies to real 2× baked Core sprites and maps ground husks in livingWorld.ts', () => {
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

    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources();
      const hybrid = renderer.getHybridAtlas()!;
      for (const spriteId of [
        ...Object.values(expectedEnemySprites),
        'husk_heavy_landship',
        'husk_destructible_hangar',
        'husk_destructible_bridge',
      ] as const) {
        expect(hybrid.has(spriteId), `Core atlas contains ${spriteId}`).toBe(true);
      }
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('binds per-sector AuthoredTileTerrainField via setActiveSectorTilemap across classic_s1 -> classic_s2 with ZERO extra VRAM', () => {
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

      renderer.prepareSector('classic_s1', 0);
      expect(renderer.currentSectorId).toBe('classic_s1');
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);
      const s1Vram = renderer.getVramMetrics();
      expect(s1Vram.terrainRibbonVramBytes).toBeLessThanOrEqual(baselineVram.terrainRibbonVramBytes);
      expect(s1Vram.atlasVramBytes).toBeLessThanOrEqual(10 * 1024 * 1024);
      expect(s1Vram.totalVramBytes).toBeLessThanOrEqual(22 * 1024 * 1024);

      renderer.prepareSector('classic_s2', 0);
      expect(renderer.currentSectorId).toBe('classic_s2');
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);
      const s2Vram = renderer.getVramMetrics();
      expect(s2Vram.terrainRibbonVramBytes).toBeLessThanOrEqual(baselineVram.terrainRibbonVramBytes);
      expect(s2Vram.atlasVramBytes).toBeLessThanOrEqual(10 * 1024 * 1024);
      expect(s2Vram.totalVramBytes).toBeLessThanOrEqual(22 * 1024 * 1024);

      // Swapping back to classic_s1 reproduces exact s1Vram (zero leaked VRAM)
      renderer.prepareSector('classic_s1', 0);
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
      const p1Loadout = resolvePilotLoadoutV3(
        {
          airframeId: 'chassis_balanced',
          primaryWeaponId: 'wpn_spread',
          secondaryWeaponId: null,
        },
        createDefaultMirrorRanks(),
        CONTENT_REGISTRY,
      );
      const world = createWorldState({
        contentHash: CONTENT_REGISTRY.contentHash,
        runSeed: 77,
        mode: 'solo',
        sectorId: 'sec_1_emerald_foothills',
        sectorIndex: 0,
        loadouts: [p1Loadout, null],
        startWeaponLevel: 1,
        initialAutofire: [true, true],
        initialRerolls: 0,
      });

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
    }
  });
});
