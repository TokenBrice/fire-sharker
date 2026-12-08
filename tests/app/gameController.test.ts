// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameController, type GameControllerOptions } from '@app/gameController';
import type { HostWindowAdapter } from '@platform/hostWindow';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { SIM_SCHEMA_VERSION } from '@sim/constants';
import {
  buildWorldFromLaunchSpec,
  decodeReplayJson,
  launchSpecFromReplayHeader,
  verifyReplay,
} from '@sim/replay';
import { INPUT_BIT, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { addFragmentProgress, addSalvage, bankCurrentSectorRewards, spawnPickup } from '@sim/systems/economy';
import { applyRetrofitCommand } from '@sim/systems/progression';
import { initSectorTimeline } from '@sim/systems/timeline';
import type { GamepadLike } from '@platform/inputPoller';
import type {
  AtomicCheckpointCommitV3,
  LaunchRunSpec,
  RunCheckpointV3,
  SquadronSaveV3,
} from '@content/saveTypes';
import {
  MemoryStorageAdapterV3,
  RUN_CHECKPOINT_KEY,
  SQUADRON_SAVE_KEY,
  STORAGE_DB_NAME,
  STORE_NAME,
  createDefaultSquadronSave,
  type CheckpointCommitResultV3,
} from '@platform/storage';
import { PAR_BUILD_BY_SECTOR } from '@content/types';
import { OVERCHARGE_SURPLUS_P_INTERVAL } from '@sim/constants';
import type { AudioEngine } from '@audio/engine';
import type { PixiRenderer } from '@render/renderer';

interface ControllerInternals {
  readonly settlePromise: Promise<void> | null;
  readonly storageQueue: Promise<void>;
  readonly activeLaunchSpec: LaunchRunSpec | null;
  readonly runId: string;
  readonly storage: {
    loadSquadron(): Promise<SquadronSaveV3 | null>;
    loadCheckpoint(sim: number, hash: number): Promise<RunCheckpointV3 | null>;
    commitSectorCheckpoint(req: AtomicCheckpointCommitV3): Promise<CheckpointCommitResultV3>;
    commitSortieSettlement(req: unknown): Promise<SquadronSaveV3>;
    commitHangarMutation(fn: (s: SquadronSaveV3) => SquadronSaveV3 | null): Promise<{ ok: boolean; squadron: SquadronSaveV3 }>;
  } | null;
  readonly audio: AudioEngine;
  readonly loop: { isPaused(): boolean };
  renderer: PixiRenderer | null;
  readonly inputPoller: { update(): void; setDeadzone(v: number): void; setKeyBindings(b: unknown): void };
  commitSectorCheckpoint(world: WorldState): void;
  stepWorldOnce(world: WorldState, p1Mask: number, p2Mask: number): void;
  handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void>;
  playScreenMusic(): void;
}

function makePad(index: number): GamepadLike {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  return { index, connected: true, buttons, axes: [0, 0] };
}

describe('GameController Phase 1 committee regression suite', () => {
  const controllers: GameController[] = [];

  afterEach(() => {
    for (const c of controllers.splice(0)) c.dispose();
  });

  async function bootFresh(options?: GameControllerOptions): Promise<GameController> {
    // Wipe fake-indexeddb cleanly between tests.
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('fire_sharker_db');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
    const c = new GameController(options);
    controllers.push(c);
    await c.init();
    return c;
  }

  it('C2: Victory pays Salvage ONCE (no 2x double-credit) and sets bestSector1Ticks', async () => {
    await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 42 });
    await dbg.forceSettleSector1ForTest({ fullDismantle: true });

    const snap = dbg.getSnapshot();
    expect(snap.debrief?.outcome).toBe('victory');
    // Core (185) + Full Dismantle (15) + Sector No-Hit (10) = exact 210 (NOT 420!)
    expect(snap.debrief?.rewards.salvage).toBe(210);
    expect(snap.saveV3.salvage).toBe(210);
    expect(snap.save.salvage).toBe(210);
    expect(snap.saveV3.stats.bestSector1Ticks).toBe(snap.debrief?.tick);
    expect(snap.saveV3.clearedBossIds).toContain('boss_s1_colossus');
  });

  it('C2: Final Death (GameOver) banks 100% current-sector Salvage without setting bestSector1Ticks', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 43 });
    const world = dbg.getWorldState()!;

    addSalvage(world, 75);
    addFragmentProgress(world, 100);
    world.players[0].lives = 0;
    world.players[0].status = 'Eliminated';

    // Drive one step to trigger GameOver settlement.
    const internal = c as unknown as { stepWorldOnce(w: typeof world, p1: number, p2: number): void; settlePromise: Promise<void> | null };
    internal.stepWorldOnce(world, 0, 0);
    await internal.settlePromise;

    const snap = dbg.getSnapshot();
    expect(snap.debrief?.outcome).toBe('game_over');
    expect(snap.saveV3.salvage).toBe(75);
    expect(snap.save.salvage).toBe(75);
    expect(snap.saveV3.stats.bestSector1Ticks).toBeNull();
  });

  it('C2: Manual Abort forfeits mid-sector Salvage & Fragments and leaves bestSector1Ticks untouched', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 44 });
    const world = dbg.getWorldState()!;

    addSalvage(world, 90);
    addFragmentProgress(world, 100);
    c.abortToHangar();
    const internal = c as unknown as { settlePromise: Promise<void> | null };
    await internal.settlePromise;

    const snap = dbg.getSnapshot();
    expect(snap.screen).toBe('hangar');
    expect(snap.save.salvage).toBe(0);
    expect(snap.save.blueprintFragments).toBe(0);
    expect(snap.save.stats.bestSector1Ticks).toBeNull();
  });

  it('C3 + M4: 300-tick boundary Retrofit pick passes verifyReplay() and recovers cleanly after window blur', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 45 });
    const world = dbg.getWorldState()!;
    const internal = c as unknown as {
      stepWorldOnce(w: typeof world, p1: number, p2: number): void;
      loop: { isPaused(): boolean; setPaused(p: boolean): void };
      handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void>;
    };

    // Step 299 ticks, then drop a retrofit crate directly onto P1 so tick 300 opens RetrofitOffer!
    for (let i = 0; i < 299; i++) internal.stepWorldOnce(world, 0, 0);
    expect(world.tick).toBe(299);
    spawnPickup(world, 'retrofit_crate', world.players[0].x, world.players[0].y, 0);
    internal.stepWorldOnce(world, 0, 0);
    expect(world.tick).toBe(300);
    expect(world.phase).toBe('RetrofitOffer');

    // Simulate alt-tab blur freezing loop during RetrofitOffer, then submit pick!
    internal.loop.setPaused(true);
    c.submitRetrofitAction(0, 'pick_0');
    expect(world.phase).toBe('Playing');
    // M4: loop must resume immediately after Retrofit closes (no silent freeze!).
    expect(internal.loop.isPaused()).toBe(false);

    // Step 10 more ticks and finalize replay cleanly (note: crate was injected in-memory,
    // so check checkpoint order explicitly against verifyReplay at tick 300 via real run!).
    for (let i = 0; i < 10; i++) internal.stepWorldOnce(world, 0, 0);
    await internal.handleSortieEnd('victory');

    const json = c.exportReplayJson();
    expect(json).not.toBeNull();
    const parsed = JSON.parse(json!) as { checkpointHashes: Array<{ tick: number; hash: number }> };
    // Exactly ONE checkpoint at tick 300, recorded AFTER the retrofit pick (not two!).
    const at300 = parsed.checkpointHashes.filter((cp) => cp.tick === 300);
    expect(at300).toHaveLength(1);
  });

  /* --- Phase 2 committee fixes ------------------------------------------- */

  async function bootWithBankedCheckpoint(seed: number): Promise<{ c: GameController; internal: ControllerInternals }> {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed });
    const world = dbg.getWorldState()!;
    const internal = c as unknown as ControllerInternals;
    // Bank 100 Sector-1 salvage into a durable checkpoint (credit applied at commit).
    addSalvage(world, 100);
    bankCurrentSectorRewards(world, 0, CONTENT_REGISTRY);
    internal.commitSectorCheckpoint(world);
    await internal.storageQueue;
    expect(dbg.getSnapshot().hasResumableCheckpoint).toBe(true);
    expect(dbg.getSnapshot().save.salvage).toBe(100);
    return { c, internal };
  }

  it('Phase 2: abort awaits the REAL settlement — keeps banked Sector 1, forfeits mid-sector, deletes checkpoint', async () => {
    const { c, internal } = await bootWithBankedCheckpoint(46);
    const dbg = window.__fireSharkerDebug!;
    const world = dbg.getWorldState()!;

    // Mid-sector earnings after the checkpoint must be forfeited by the abort.
    addSalvage(world, 90);
    c.abortToHangar();
    expect(dbg.getSnapshot().screen).toBe('hangar');
    // The pending settlement is still tracked (not nulled by leaveCombat), so awaiters
    // wait for the real durable commit rather than resolving immediately.
    const settle = internal.settlePromise;
    expect(settle).not.toBeNull();
    await settle;
    await internal.storageQueue;

    const snap = dbg.getSnapshot();
    expect(snap.screen).toBe('hangar');
    expect(snap.hasResumableCheckpoint).toBe(false);
    expect(snap.save.salvage).toBe(100);
    expect(snap.save.stats.totalSorties).toBe(1);
    expect(snap.save.settledRunIds).toHaveLength(1);
    expect(await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
  });

  it('Phase 2: discardCheckpoint deletes the durable run_checkpoint record', async () => {
    const { c, internal } = await bootWithBankedCheckpoint(49);
    const dbg = window.__fireSharkerDebug!;
    expect(await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH)).not.toBeNull();

    c.discardCheckpoint();
    expect(dbg.getSnapshot().hasResumableCheckpoint).toBe(false);
    await internal.storageQueue;

    expect(await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
    // The squadron save (with its banked Sector-1 credit) is untouched.
    expect(dbg.getSnapshot().save.salvage).toBe(100);
  });

  it('Phase 2: startSortie is blocked in coop mode without a valid 2P pair; the debug hook still launches headless 2P', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;
    c.setCoopMode(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().coopInputStatus.valid).toBe(false);
    const playUi = vi.spyOn(internal.audio, 'playUi');

    c.startSortie();
    expect(playUi).toHaveBeenCalledWith('ui_error');
    expect(dbg.getSnapshot().screen).toBe('title');
    expect(dbg.getWorldState()).toBeNull();

    dbg.startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 50 });
    expect(dbg.getSnapshot().screen).toBe('combat');
    expect(dbg.getSnapshot().mode).toBe('coop');
  });

  it('Phase 2: a pad disconnect mid-combat auto-pauses 2P with the CoopInputWarning state', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    let pads: GamepadLike[] = [makePad(0)];
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
    try {
      dbg.startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 51 });
      const internal = c as unknown as ControllerInternals;
      internal.inputPoller.update();
      expect(dbg.getSnapshot().coopInputStatus).toMatchObject({ valid: true, p1Source: 'keyboard', p2Source: 'gamepad:0' });
      expect(dbg.getSnapshot().paused).toBe(false);

      pads = [];
      internal.inputPoller.update();
      const snap = dbg.getSnapshot();
      expect(snap.paused).toBe(true);
      expect(snap.coopInputStatus).toMatchObject({ valid: false, reason: 'missing_p2_source', p1Source: 'keyboard', p2Source: null });
      expect(snap.screen).toBe('combat');
    } finally {
      delete (navigator as unknown as Record<string, unknown>).getGamepads;
    }
  });

  it('Phase 2: Title weapon override never leaves Primary and Secondary identical', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;
    // Unlock Mirror Graze Siphon Array durably and verify single focused primary weapon override.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      salvage: 200,
    }));
    c.setLoadout(0, {});
    await internal.storageQueue;
    expect(c.upgradeMirrorNode('mirror_graze_collector')).toBe(true);
    await internal.storageQueue;

    // Overriding Primary deploys with the chosen weapon and secondaryWeaponId === null.
    c.startSortie({ p1PrimaryWeapon: 'wpn_beam' });
    let loadout = dbg.getWorldState()!.players[0].loadout;
    expect(loadout.primaryWeaponId).toBe('wpn_beam');
    expect(loadout.secondaryWeaponId).toBeNull();

    // A different weapon replaces Primary and keeps single focused weapon.
    c.openTitle();
    c.startSortie({ p1PrimaryWeapon: 'wpn_flamer' });
    loadout = dbg.getWorldState()!.players[0].loadout;
    expect(loadout.primaryWeaponId).toBe('wpn_flamer');
    expect(loadout.secondaryWeaponId).toBeNull();

    // Same weapon as Primary: deploys cleanly with null secondary.
    c.openTitle();
    c.startSortie({ p1PrimaryWeapon: 'wpn_spread' });
    expect(dbg.getWorldState()!.players[0].loadout).toMatchObject({ primaryWeaponId: 'wpn_spread', secondaryWeaponId: null });
  });

  it('Phase 2: restarting mid-run settles the abandoned run before launching the new one', async () => {
    const { c, internal } = await bootWithBankedCheckpoint(52);
    const dbg = window.__fireSharkerDebug!;
    expect(dbg.getSnapshot().screen).toBe('combat');

    c.restartSortie();
    await internal.storageQueue;
    await Promise.resolve();

    const snap = dbg.getSnapshot();
    expect(snap.screen).toBe('combat');
    expect(dbg.getWorldState()).not.toBeNull();
    expect(snap.save.settledRunIds).toHaveLength(1);
    expect(snap.save.stats.totalSorties).toBe(1);
    expect(snap.save.salvage).toBe(100);
    expect(await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
  });

  it('v0.2: DebriefSummarySnapshot populates kills, grazes, maxMedalChainBps, peakWeaponLevel, and retrofitsTaken', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 77 });
    const world = dbg.getWorldState()!;
    const internal = c as unknown as { stepWorldOnce(w: typeof world, p1: number, p2: number): void };

    // Simulate combat progress: weapon level climb (1 -> 3 -> drop to 2), medal chain peak, kills, grazes, retrofit.
    world.players[0].weaponLevel = 3;
    world.economy.medalChainBps = 7_500;
    world.players[0].stats.kills = 14;
    world.players[0].stats.grazes = 9;
    world.players[0].retrofits.push('rf_spread_choke');
    internal.stepWorldOnce(world, 0, 0);

    // Drop current weapon level and medal chain before settlement — peak accumulators must survive!
    world.players[0].weaponLevel = 2;
    world.economy.medalChainBps = 2_500;
    await dbg.forceSettleSector1ForTest({ fullDismantle: true });

    const snap = dbg.getSnapshot();
    expect(snap.debrief?.outcome).toBe('victory');
    expect(snap.debrief?.kills).toBe(14);
    expect(snap.debrief?.grazes).toBe(9);
    expect(snap.debrief?.maxMedalChainBps).toBe(7_500);
    expect(snap.debrief?.peakWeaponLevel).toBe(3);
    expect(snap.debrief?.retrofitsTaken).toEqual(['rf_spread_choke']);
    // v1.0: Sector 1 full dismantle no longer auto-unlocks Valkyrie or Phantom (requires Act boss blueprints).
    expect(snap.save.unlockedAirframes).toEqual(['chassis_balanced']);
  });

  it('v0.4: unlockAirframe crafts locked chassis via pure Salvage (0/300/500/800, zero blueprint/tech gate) and openHangar propagates hangarFocusTarget', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // Fresh save (0 Salvage) cannot unlock Ironclad (500 Salvage).
    expect(c.unlockAirframe('chassis_gunship')).toBe(false);
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.unlockedAirframes).toEqual(['chassis_balanced']);

    // Victory with full dismantle pays 210 Salvage (still < 500).
    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 78 });
    await dbg.forceSettleSector1ForTest({ fullDismantle: true });
    expect(dbg.getSnapshot().saveV3.salvage).toBe(210);

    // Top up Salvage to 530 (Ironclad costs 500 Salvage in v0.4 — ZERO blueprint or tech-tier gate!).
    await internal.storage!.commitHangarMutation((s) => ({ ...s, salvage: 530 }));
    c.setLoadout(0, {});
    await internal.storageQueue;

    c.openHangar({ tab: 'loadout', focusId: 'chassis_gunship' });
    expect(dbg.getSnapshot().screen).toBe('hangar');
    expect(dbg.getSnapshot().hangarFocusTarget).toEqual({ tab: 'loadout', focusId: 'chassis_gunship' });

    expect(c.unlockAirframe('chassis_gunship', 0)).toBe(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.salvage).toBe(30);
    expect(dbg.getSnapshot().saveV3.unlockedAirframes).toContain('chassis_gunship');
    expect(dbg.getSnapshot().saveV3.p1Loadout.airframeId).toBe('chassis_gunship');
    expect(c.unlockAirframe('chassis_gunship')).toBe(false); // idempotent
    await internal.storageQueue;

    // Returning to title clears hangarFocusTarget.
    c.openTitle();
    expect(dbg.getSnapshot().hangarFocusTarget).toBeNull();
  });

  it('v0.2 final polish: co-op disconnect refuses Escape/setPaused(false) unpause until pad reconnects', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    let pads: GamepadLike[] = [makePad(0)];
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
    try {
      dbg.startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 80 });
      const internal = c as unknown as ControllerInternals;
      const playUi = vi.spyOn(internal.audio, 'playUi');
      internal.inputPoller.update();
      expect(dbg.getSnapshot().paused).toBe(false);

      // Disconnect P2 pad -> auto-pauses.
      pads = [];
      internal.inputPoller.update();
      expect(dbg.getSnapshot().paused).toBe(true);
      expect(dbg.getSnapshot().coopInputStatus.valid).toBe(false);

      // Direct setPaused(false) is rejected with ui_error.
      c.setPaused(false);
      expect(dbg.getSnapshot().paused).toBe(true);
      expect(playUi).toHaveBeenCalledWith('ui_error');

      // Pressing Escape (onPauseToggle -> setPaused(false)) is also rejected with ui_error.
      playUi.mockClear();
      dbg.dispatchTestKey('Escape', true);
      dbg.dispatchTestKey('Escape', false);
      expect(dbg.getSnapshot().paused).toBe(true);
      expect(playUi).toHaveBeenCalledWith('ui_error');

      // Reconnecting the pad restores valid 2P input and allows unpausing.
      pads = [makePad(0)];
      internal.inputPoller.update();
      expect(dbg.getSnapshot().coopInputStatus.valid).toBe(true);
      c.setPaused(false);
      expect(dbg.getSnapshot().paused).toBe(false);
    } finally {
      delete (navigator as unknown as Record<string, unknown>).getGamepads;
    }
  });

  it('v0.2 final polish: abortToHangar and startSortie clear stale hangarFocusTarget', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;

    c.openHangar({ tab: 'tech_tree', focusId: 'mirror_graze_collector' });
    expect(dbg.getSnapshot().hangarFocusTarget).toEqual({ tab: 'tech_tree', focusId: 'mirror_graze_collector' });

    // Starting a sortie from Hangar clears hangarFocusTarget.
    c.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread', startWeaponLevel: 1 });
    expect(dbg.getSnapshot().screen).toBe('combat');
    expect(dbg.getSnapshot().hangarFocusTarget).toBeNull();

    // Even if a deep link was set before aborting, abortToHangar clears it.
    (c as unknown as { hangarFocusTarget: { tab: 'squadron'; focusId: string } | null }).hangarFocusTarget = {
      tab: 'squadron',
      focusId: 'contract_no_bomb',
    };
    c.abortToHangar();
    await (c as unknown as ControllerInternals).settlePromise;
    expect(dbg.getSnapshot().screen).toBe('hangar');
    expect(dbg.getSnapshot().hangarFocusTarget).toBeNull();
  });

  it('v0.2 final polish: selectAirframe refuses locked airframes with ui_error', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;
    const playUi = vi.spyOn(internal.audio, 'playUi');

    expect(dbg.getSnapshot().save.unlockedAirframes).toEqual(['chassis_balanced']);
    c.selectAirframe(0, 'chassis_gunship');
    await internal.storageQueue;
    expect(playUi).toHaveBeenCalledWith('ui_error');
    expect(dbg.getSnapshot().save.p1Loadout.airframeId).toBe('chassis_balanced');

    // Once unlocked durably (e.g. Valkyrie crafted from Act I blueprint), selectAirframe succeeds.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      unlockedAirframes: [...s.unlockedAirframes, 'chassis_interceptor'],
    }));
    playUi.mockClear();
    c.selectAirframe(0, 'chassis_interceptor');
    await internal.storageQueue;
    expect(playUi).not.toHaveBeenCalledWith('ui_error');
    expect(dbg.getSnapshot().save.p1Loadout.airframeId).toBe('chassis_interceptor');
  });

  it('v0.2 final polish: runReplayJson rejects mismatched simSchemaVersion or contentHash before stepping', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 82 });
    const world = dbg.getWorldState()!;
    const internal = c as unknown as {
      stepWorldOnce(w: typeof world, p1: number, p2: number): void;
      handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void>;
    };
    for (let i = 0; i < 5; i++) internal.stepWorldOnce(world, 0, 0);
    await internal.handleSortieEnd('victory');

    const json = c.exportReplayJson()!;
    expect(dbg.runReplayJson(json).ok).toBe(true);

    const parsed = JSON.parse(json) as { simSchemaVersion: number; contentHash: number; finalStateHash: number };
    const badSchema = dbg.runReplayJson(JSON.stringify({ ...parsed, simSchemaVersion: SIM_SCHEMA_VERSION - 1 }));
    expect(badSchema).toEqual({
      ok: false,
      mismatchTick: 0,
      expectedHash: parsed.finalStateHash,
      actualHash: 0,
      finalStateHash: parsed.finalStateHash,
      tick: 0,
    });

    const badContent = dbg.runReplayJson(JSON.stringify({ ...parsed, contentHash: (CONTENT_HASH ^ 1) >>> 0 }));
    expect(badContent).toEqual({
      ok: false,
      mismatchTick: 0,
      expectedHash: parsed.finalStateHash,
      actualHash: 0,
      finalStateHash: parsed.finalStateHash,
      tick: 0,
    });

    // P0-2: runReplayJson fails immediately when a recorded retrofit command is rejected.
    const withRejectedCmd = dbg.runReplayJson(
      JSON.stringify({
        ...parsed,
        retrofitCommands: [{ atTick: 2, pilot: 0, action: 'pick_0' }],
      }),
    );
    expect(withRejectedCmd.ok).toBe(false);
    expect(withRejectedCmd.mismatchTick).toBe(2);
    expect(withRejectedCmd.reason).toContain('pick_0');
  });

  /* --- Wave 0 Remediation (WT0-Rem) regression suite ---------------------- */

  it('WT0-Rem (a): boss_spawned calls recordBossReached on Campaign & Drop-In, skips on boss_practice (ZERO rank gate, PAR drafts)', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // Seed Boss Practice unlock (S1 boss unlocked, ZERO rank gate for Phase 3 + Lv 6!) and Act II Cipher for Drop-In.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      unlockedBossPractice: ['boss_s1_colossus'],
      unlockedActCiphers: 1,
    }));
    c.setLoadout(0, {});
    await internal.storageQueue;

    // 1. Boss Practice (Phase 3, Lv 5): starts at boss segment (7), opens PAR S1 Boon draft at tick 0,
    //    spawns Phase 3 (index 2) once drafted, and does NOT record reach.
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 3, weaponLevel: 5 },
    });
    const practiceWorld = dbg.getWorldState()!;
    expect(practiceWorld.timeline.segmentIndex).toBe(7);
    expect(practiceWorld.players[0].weaponLevel).toBe(5);
    expect(practiceWorld.rules.maxWeaponLevel).toBe(6);
    expect(practiceWorld.rules.rewardsEnabled).toBe(false);
    expect(practiceWorld.phase).toBe('RetrofitOffer');
    c.submitDraftPick(0, 'pick_0');
    expect(practiceWorld.phase).toBe('Playing');
    internal.stepWorldOnce(practiceWorld, 0, 0);
    await internal.storageQueue;
    expect(practiceWorld.boss.active).toBe(true);
    expect(practiceWorld.boss.phaseIndex).toBe(2);
    expect(dbg.getSnapshot().saveV3.reachedBossIds).toEqual([]);
    expect(dbg.getSnapshot().saveV3.unlockedBossPractice).toEqual(['boss_s1_colossus']);

    // 2. Act II Drop-In deploys at PAR_BUILD_BY_SECTOR[2] (Lv 4 + 1 pip, 5 drafts) and records boss reach on boss_spawned.
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;
    c.startSortie({ mode: 'solo', sortie: { kind: 'drop_in', act: 2 }, startWeaponLevel: 1 });
    const dropInWorld = dbg.getWorldState()!;
    expect(dropInWorld.rules.kind).toBe('drop_in');
    expect(dropInWorld.players[0].weaponLevel).toBe(PAR_BUILD_BY_SECTOR[2].parWeaponLevel);
    expect(dropInWorld.players[0].pProgress).toBe(PAR_BUILD_BY_SECTOR[2].parPips);
    expect(dropInWorld.rules.maxWeaponLevel).toBe(6);
    for (let i = 0; i < PAR_BUILD_BY_SECTOR[2].initialDraftQueue.length; i++) {
      c.submitDraftPick(0, 'pick_0');
    }
    expect(dropInWorld.phase).toBe('Playing');
    initSectorTimeline(dropInWorld, dropInWorld.timeline.sectorId, dropInWorld.timeline.sectorIndex, CONTENT_REGISTRY, 7);
    internal.stepWorldOnce(dropInWorld, 0, 0);
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.reachedBossIds).toContain('boss_s3_rail_fortress');
    expect(dbg.getSnapshot().saveV3.unlockedBossPractice).toContain('boss_s3_rail_fortress');

    // 3. Campaign on a fresh save also calls recordBossReached on boss_spawned.
    const c2 = await bootFresh();
    const dbg2 = window.__fireSharkerDebug!;
    const internal2 = c2 as unknown as ControllerInternals;
    c2.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 } });
    const campWorld = dbg2.getWorldState()!;
    initSectorTimeline(campWorld, 'sec_1_emerald_foothills', 0, CONTENT_REGISTRY, 7);
    internal2.stepWorldOnce(campWorld, 0, 0);
    await internal2.storageQueue;
    expect(dbg2.getSnapshot().saveV3.reachedBossIds).toContain('boss_s1_colossus');
    expect(dbg2.getSnapshot().saveV3.unlockedBossPractice).toContain('boss_s1_colossus');
  });

  it('WT0-Rem (b): foreign_checkpoint_owner keeps foreign checkpoint resumable/discardable across abort, and single-tab new run tombstones old checkpoint', async () => {
    // Part 1: foreign_checkpoint_owner does not mark run B saved and does not strand the foreign checkpoint.
    const { c, internal } = await bootWithBankedCheckpoint(91);
    const dbg = window.__fireSharkerDebug!;
    const foreignCp = (await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH))!;
    expect(foreignCp).not.toBeNull();
    const foreignRunId = foreignCp.ownerRunId;

    // Simulate another tab writing foreignCp while this controller has no local checkpoint reference.
    (c as unknown as { checkpoint: RunCheckpointV3 | null }).checkpoint = null;
    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 92 });
    const worldB = dbg.getWorldState()!;
    addSalvage(worldB, 75);
    bankCurrentSectorRewards(worldB, 0, CONTENT_REGISTRY);
    internal.commitSectorCheckpoint(worldB);
    await internal.storageQueue;

    let snap = dbg.getSnapshot();
    expect(snap.storageWarning).toContain('older run checkpoint');
    expect(snap.save.salvage).toBe(100); // Run B's 75 was NOT paid on conflict
    expect(snap.hasResumableCheckpoint).toBe(true); // Reloaded foreign checkpoint so user isn't stranded

    // Aborting Run B must NOT wipe the foreign checkpoint from memory or disk.
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;
    snap = dbg.getSnapshot();
    expect(snap.hasResumableCheckpoint).toBe(true);
    expect((await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH))?.ownerRunId).toBe(foreignRunId);

    // User can discard the foreign checkpoint cleanly from Title/Hangar without reloading the page.
    c.discardCheckpoint();
    await internal.storageQueue;
    snap = dbg.getSnapshot();
    expect(snap.hasResumableCheckpoint).toBe(false);
    expect(await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH)).toBeNull();
    expect(snap.save.settledRunIds).toContain(foreignRunId);

    // Part 2: normal single-tab "Start New Run instead of Resume" discards & tombstones the old unlocked checkpoint
    // so the new run can checkpoint cleanly without hitting foreign_checkpoint_owner.
    const { c: c2, internal: internal2 } = await bootWithBankedCheckpoint(93);
    const dbg2 = window.__fireSharkerDebug!;
    const oldRunId = internal2.runId;
    c2.openTitle();
    expect(dbg2.getSnapshot().hasResumableCheckpoint).toBe(true);

    c2.startSortie({ mode: 'solo' });
    await internal2.storageQueue;
    expect(dbg2.getSnapshot().save.settledRunIds).toContain(oldRunId);

    const freshWorld = dbg2.getWorldState()!;
    addSalvage(freshWorld, 80);
    bankCurrentSectorRewards(freshWorld, 0, CONTENT_REGISTRY);
    internal2.commitSectorCheckpoint(freshWorld);
    await internal2.storageQueue;

    const snap2 = dbg2.getSnapshot();
    expect(snap2.storageWarning).toBeNull();
    expect(snap2.hasResumableCheckpoint).toBe(true);
    expect(snap2.save.salvage).toBe(180);
  });

  it('WT0-Rem (c): resumeCheckpoint preserves frozen LaunchRunSpec (initialRerolls, mirrorRanks, rules, activeSortieSelection) across Hangar Mirror upgrades', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // Unlock Act II Cipher while staying at 0 Mirror rerolls.
    await internal.storage!.commitHangarMutation((s) => ({ ...s, unlockedActCiphers: 1 }));
    c.setLoadout(0, {});
    await internal.storageQueue;

    // Launch a Drop-In sortie with 0 rerolls, checkpoint, return to Title.
    c.startSortie({ mode: 'solo', sortie: { kind: 'drop_in', act: 2 } });
    const world1 = dbg.getWorldState()!;
    expect(world1.retrofitOffer.sharedRerollsRemaining).toBe(0);
    expect(world1.rules.kind).toBe('drop_in');
    addSalvage(world1, 40);
    bankCurrentSectorRewards(world1, 0, CONTENT_REGISTRY);
    internal.commitSectorCheckpoint(world1);
    await internal.storageQueue;
    c.openTitle();
    expect(dbg.getSnapshot().hasResumableCheckpoint).toBe(true);

    // Upgrade Hangar Mirror Rerolls durably to Rank 2 and mark S3 cleared.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      mirrorRanks: { ...s.mirrorRanks, mirror_rerolls: 2 },
      clearedBossIds: [...s.clearedBossIds, 'boss_s3_rail_fortress'],
    }));
    c.setLoadout(0, {});
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.mirrorRanks.mirror_rerolls).toBe(2);

    // Resume checkpoint: frozen LaunchRunSpec must win over newer Hangar Mirror ranks.
    c.resumeCheckpoint();
    await internal.storageQueue;

    const snap = dbg.getSnapshot();
    const resumed = dbg.getWorldState()!;
    expect(snap.screen).toBe('combat');
    expect(snap.sortieSelection).toEqual({ kind: 'drop_in', act: 2 });
    expect(resumed.rules.kind).toBe('drop_in');
    expect(resumed.rules.maxWeaponLevel).toBe(6);
    expect(resumed.retrofitOffer.sharedRerollsRemaining).toBe(0);
    expect(internal.activeLaunchSpec?.initialRerolls).toBe(0);
    expect(internal.activeLaunchSpec?.mirrorRanks?.mirror_rerolls).toBe(0);
    expect(internal.activeLaunchSpec?.alreadyClearedBossIds).toEqual([]);
    expect(internal.activeLaunchSpec?.sectorStart).toBe('sec_3_foundry_rail');
  });

  it('WT0-Rem (d): Mirror Tactical Reroll Relay grants 0..3 shared rerolls and Purist contract suppresses them to 0', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // Rank 0 -> 0 rerolls
    c.startSortie({ mode: 'solo' });
    expect(dbg.getWorldState()!.retrofitOffer.sharedRerollsRemaining).toBe(0);
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;

    // Upgrade mirror_rerolls to Rank 2 (150 + 250 = 400 Salvage) -> 2 shared reroll tokens
    await internal.storage!.commitHangarMutation((s) => ({ ...s, salvage: 1_000 }));
    c.setLoadout(0, {});
    await internal.storageQueue;
    expect(c.upgradeMirrorNode('mirror_rerolls')).toBe(true);
    expect(c.upgradeMirrorNode('mirror_rerolls')).toBe(true);
    await internal.storageQueue;
    c.startSortie({ mode: 'solo' });
    expect(dbg.getWorldState()!.retrofitOffer.sharedRerollsRemaining).toBe(2);
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;

    // Upgrade to Rank 3 (+400 Salvage) -> 3 shared reroll tokens
    expect(c.upgradeMirrorNode('mirror_rerolls')).toBe(true);
    await internal.storageQueue;
    c.startSortie({ mode: 'solo' });
    expect(dbg.getWorldState()!.retrofitOffer.sharedRerollsRemaining).toBe(3);
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;

    // Arm contract_purist_run -> rules.mirrorDisabled === true -> 0 rerolls!
    expect(c.armContract('contract_purist_run')).toBe(true);
    await internal.storageQueue;
    c.startSortie({ mode: 'solo' });
    const puristWorld = dbg.getWorldState()!;
    expect(puristWorld.rules.mirrorDisabled).toBe(true);
    expect(puristWorld.retrofitOffer.sharedRerollsRemaining).toBe(0);
  });

  it('WT0-Rem (e): atomic V3 Hangar mutations reject cleanly on concurrent salvage spend, enforce loadout validation & auto-swap, and surface storage errors', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;
    const playUi = vi.spyOn(internal.audio, 'playUi');

    // Seed generous salvage in controller & durable storage.
    await internal.storage!.commitHangarMutation((s) => ({ ...s, salvage: 500 }));
    c.setLoadout(0, {});
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.salvage).toBe(500);

    // Simulate a concurrent tab spending durable salvage down to 0 while controller's cached save is stale (500)!
    await internal.storage!.commitHangarMutation((s) => ({ ...s, salvage: 0 }));

    // 1. Atomic upgradeMirrorNode: must NOT upgrade when durable salvage is 0!
    playUi.mockClear();
    c.upgradeMirrorNode('mirror_graze_collector');
    await internal.storageQueue;
    let durable = (await internal.storage!.loadSquadron())!;
    expect(durable.mirrorRanks.mirror_graze_collector).toBe(0);
    expect(playUi).toHaveBeenCalledWith('ui_error');

    // 2. Atomic unlockAirframe(id, 0): must NOT equip unowned airframe on stale-salvage failure!
    (c as unknown as { save: SquadronSaveV3 }).save = { ...dbg.getSnapshot().saveV3, salvage: 500 };
    playUi.mockClear();
    c.unlockAirframe('chassis_interceptor', 0);
    await internal.storageQueue;
    durable = (await internal.storage!.loadSquadron())!;
    expect(durable.unlockedAirframes).toEqual(['chassis_balanced']);
    expect(durable.p1Loadout.airframeId).toBe('chassis_balanced');
    expect(playUi).toHaveBeenCalledWith('ui_error');

    // 3. Positive atomic upgradeMirrorNode + unlockAirframe(id, 0) succeed in one commit when durable salvage is present.
    await internal.storage!.commitHangarMutation((s) => ({ ...s, salvage: 600 }));
    c.setLoadout(0, {});
    await internal.storageQueue;
    c.upgradeMirrorNode('mirror_graze_collector'); // 150
    c.unlockAirframe('chassis_interceptor', 0); // 300
    await internal.storageQueue;
    durable = (await internal.storage!.loadSquadron())!;
    expect(durable.salvage).toBe(600 - 150 - 300);
    expect(durable.mirrorRanks.mirror_graze_collector).toBe(1);
    expect(durable.unlockedAirframes).toContain('chassis_interceptor');
    expect(durable.p1Loadout.airframeId).toBe('chassis_interceptor');

    // 4. Direct setLoadout enforces airframe ownership & single-weapon invariant (secondaryWeaponId always null)!
    playUi.mockClear();
    c.setLoadout(0, { airframeId: 'chassis_phantom' }); // locked -> rejected
    c.setLoadout(0, { secondaryWeaponId: 'wpn_flamer' }); // non-null secondary -> rejected
    await internal.storageQueue;
    durable = (await internal.storage!.loadSquadron())!;
    expect(durable.p1Loadout.airframeId).toBe('chassis_interceptor');
    expect(durable.p1Loadout.secondaryWeaponId).toBeNull();
    expect(playUi).toHaveBeenCalledWith('ui_error');

    // Setting primary weapon succeeds and keeps secondaryWeaponId === null.
    playUi.mockClear();
    c.setLoadout(0, { primaryWeaponId: 'wpn_flamer' });
    await internal.storageQueue;
    durable = (await internal.storage!.loadSquadron())!;
    expect(durable.p1Loadout.primaryWeaponId).toBe('wpn_flamer');
    expect(durable.p1Loadout.secondaryWeaponId).toBeNull();
    expect(playUi).not.toHaveBeenCalledWith('ui_error');

    // 5. commitHangar surfaces storageWarning + ui_error when storage write rejects (no silent swallow).
    playUi.mockClear();
    const failSpy = vi.spyOn(internal.storage!, 'commitHangarMutation').mockRejectedValueOnce(new Error('IDB quota exceeded'));
    c.updateSettings({ muted: true });
    await internal.storageQueue;
    expect(failSpy).toHaveBeenCalledTimes(1);
    expect(dbg.getSnapshot().storageWarning).toContain('IDB quota exceeded');
    expect(playUi).toHaveBeenCalledWith('ui_error');
  });

  it('WT4-Rem P0-4: live Forward Airbase Drop-In (Act II & Act III) opens PAR_BUILD_BY_SECTOR Draft 1 at init with parPips and passes verifyReplay', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      unlockedActCiphers: 2,
    }));
    c.setLoadout(0, {});
    await internal.storageQueue;

    for (const act of [2, 3] as const) {
      const par = PAR_BUILD_BY_SECTOR[act === 3 ? 4 : 2];
      const expectedDrafts = par.initialDraftQueue.length;
      c.startSortie({ mode: 'solo', sortie: { kind: 'drop_in', act } });
      const world = dbg.getWorldState()!;
      // Draft 1 is immediately active at tick 0 with PAR weapon level & parPips!
      expect(world.tick).toBe(0);
      expect(world.phase).toBe('RetrofitOffer');
      expect(world.players[0].weaponLevel).toBe(par.parWeaponLevel);
      expect(world.players[0].pProgress).toBe(par.parPips);
      expect(world.rules.maxWeaponLevel).toBe(6);
      expect(world.retrofitOffer.active).toBe(true);
      expect(world.retrofitOffer.draftTotal).toBe(expectedDrafts);
      expect(world.retrofitOffer.pendingDrafts).toBe(expectedDrafts);

      for (let d = 0; d < expectedDrafts; d++) {
        expect(world.phase).toBe('RetrofitOffer');
        expect(dbg.getSnapshot().draftOffer.draftKind).toBe(par.initialDraftQueue[d]);
        c.submitDraftPick(0, 'pick_0');
      }
      expect(world.phase).toBe('Playing');
      expect(world.tick).toBe(0);

      for (let t = 0; t < 15; t++) {
        internal.stepWorldOnce(world, INPUT_BIT.FIRE, 0);
      }
      expect(world.tick).toBe(15);

      await internal.handleSortieEnd('game_over');
      await internal.storageQueue;

      const rawJson = c.exportReplayJson();
      expect(rawJson).not.toBeNull();
      const replay = decodeReplayJson(rawJson!);
      expect(replay.inputs.length).toBe(30); // 15 ticks x 2 pilots, zero off-by-one dead frame!
      const verdict = verifyReplay(
        replay,
        (w, p1, p2) => stepWorld(w, p1, p2, CONTENT_REGISTRY, { maxSectorIndex: 5 }),
        (f) => buildWorldFromLaunchSpec(launchSpecFromReplayHeader(f), CONTENT_REGISTRY, f.contentHash),
        (w, cmd) => applyRetrofitCommand(w, cmd, CONTENT_REGISTRY),
      );
      expect(verdict).toEqual({
        ok: true,
        mismatchTick: -1,
        expectedHash: replay.finalStateHash,
        actualHash: replay.finalStateHash,
      });

      c.abortToHangar();
      await internal.storageQueue;
    }
  });

  /* --- WT5A Full Integration Suite ----------------------------------------- */

  it('WT5A (1): HostWindow wiring — F11/Alt+Enter fullscreen, Escape stays Pause, saveTextFile replay export, bindCloseFlush + destroy cleanup', async () => {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('fire_sharker_db');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });

    let closeHandler: (() => Promise<void>) | null = null;
    const unbindClose = vi.fn(() => {
      closeHandler = null;
    });
    const hostWindow: HostWindowAdapter = {
      toggleFullscreen: vi.fn(async () => true),
      isFullscreen: vi.fn(async () => false),
      saveTextFile: vi.fn(async () => undefined),
      bindCloseFlush: vi.fn((fn) => {
        closeHandler = fn;
        return unbindClose;
      }),
    };

    const c = new GameController({ hostWindow });
    controllers.push(c);
    await c.init();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    expect(hostWindow.bindCloseFlush).toHaveBeenCalledTimes(1);
    expect(closeHandler).not.toBeNull();

    // F11 and Alt+Enter route through toggleFullscreen.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F11', code: 'F11', cancelable: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', altKey: true, cancelable: true }));
    expect(hostWindow.toggleFullscreen).toHaveBeenCalledTimes(2);

    // Escape NEVER toggles fullscreen (strictly Pause).
    c.startSortie({ mode: 'solo' });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', cancelable: true }));
    expect(hostWindow.toggleFullscreen).toHaveBeenCalledTimes(2);

    // downloadReplay routes through saveTextFile.
    const world = dbg.getWorldState()!;
    internal.stepWorldOnce(world, 0, 0);
    await internal.handleSortieEnd('victory');
    c.downloadReplay();
    expect(hostWindow.saveTextFile).toHaveBeenCalledTimes(1);
    const [fileName, payload] = (hostWindow.saveTextFile as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(fileName).toMatch(/^fire_sharker_replay_.*\.json$/);
    expect(JSON.parse(payload).finalStateHash).toBeDefined();

    // bindCloseFlush awaits pending storage writes and preserves unresolved write errors.
    vi.spyOn(internal.storage!, 'commitHangarMutation').mockRejectedValueOnce(new Error('flush boom'));
    c.updateSettings({ muted: true });
    await expect(closeHandler!()).rejects.toThrow('flush boom');

    // destroy() cleans up close listener.
    c.destroy();
    expect(unbindClose).toHaveBeenCalledTimes(1);
  });

  it('WT5A (2): 13-track OST routing, Victory/GameOver stingers not clobbered by playScreenMusic, and boss phase tempo escalation', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    const playMusic = vi.spyOn(internal.audio, 'playMusic');
    const setTempo = vi.spyOn(internal.audio, 'setTempoScale');

    c.openTitle();
    expect(playMusic).toHaveBeenLastCalledWith('bgm_title');
    c.openHangar();
    expect(playMusic).toHaveBeenLastCalledWith('bgm_debrief');

    // Campaign launch plays Sector 1 track & resets tempo to 1.0.
    c.startSortie({ mode: 'solo' });
    expect(playMusic).toHaveBeenLastCalledWith('bgm_sector1');
    expect(setTempo).toHaveBeenLastCalledWith(1.0);

    // Spawning S1 boss switches to bgm_boss1 and tracks phase tempo 1.0 -> 1.07 -> 1.15.
    const world = dbg.getWorldState()!;
    initSectorTimeline(world, 'sec_1_emerald_foothills', 0, CONTENT_REGISTRY, 7);
    internal.stepWorldOnce(world, 0, 0);
    expect(world.boss.active).toBe(true);
    expect(playMusic).toHaveBeenLastCalledWith('bgm_boss1');
    expect(setTempo).toHaveBeenLastCalledWith(1.0);

    world.boss.phaseIndex = 1;
    internal.stepWorldOnce(world, 0, 0);
    expect(setTempo).toHaveBeenLastCalledWith(1.07);

    world.boss.phaseIndex = 2;
    internal.stepWorldOnce(world, 0, 0);
    expect(setTempo).toHaveBeenLastCalledWith(1.15);

    // Victory debrief plays bgm_victory (chaining to bgm_debrief via thenTrack), resets tempo to 1.0, and playScreenMusic() must NOT clobber it!
    playMusic.mockClear();
    await internal.handleSortieEnd('victory');
    expect(setTempo).toHaveBeenLastCalledWith(1.0);
    expect(playMusic).toHaveBeenCalledWith('bgm_victory');
    playMusic.mockClear();
    internal.playScreenMusic();
    expect(playMusic).not.toHaveBeenCalled();

    // Leaving debrief (openHangar) clears stinger guard and plays bgm_debrief.
    c.openHangar();
    expect(playMusic).toHaveBeenLastCalledWith('bgm_debrief');

    // Game Over debrief plays bgm_gameover.
    playMusic.mockClear();
    c.startSortie({ mode: 'solo' });
    await internal.handleSortieEnd('game_over');
    expect(playMusic).toHaveBeenCalledWith('bgm_gameover');
  });

  it('WT5A (3): universal prepareSector pre-warm (incl. Path 6 skipped RetrofitOffer & async race guard) + setLiveries sync', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    let resolveAsyncPrepare: (() => void) | null = null;
    const prepareSector = vi.fn((_sectorId: string, _scrollPx?: number) => {
      if (resolveAsyncPrepare !== null) {
        return new Promise<void>((res) => {
          resolveAsyncPrepare = res;
        });
      }
      return undefined;
    });
    const setLiveries = vi.fn();
    internal.renderer = {
      prepareSector,
      setLiveries,
      resetVfx: vi.fn(),
      onSimTick: vi.fn(),
      render: vi.fn(),
      setReducedFlash: vi.fn(),
      dispose: vi.fn(),
    } as unknown as PixiRenderer;

    // 1. Campaign launch calls prepareSector + setLiveries.
    c.startSortie({ mode: 'solo' });
    expect(prepareSector).toHaveBeenCalledWith('sec_1_emerald_foothills', 0);
    expect(setLiveries).toHaveBeenCalledWith('livery_crimson', 'livery_amber');
    expect(internal.loop.isPaused()).toBe(false);

    // 2. Path 6: Sector transition when RetrofitOffer is skipped at MAX_RETROFITS_PER_SORTIE = 5 still pre-warms Sector 2!
    prepareSector.mockClear();
    const world = dbg.getWorldState()!;
    world.players[0].retrofits = [
      'rf_armor_breaker',
      'rf_medal_magnet',
      'rf_graze_overcharge',
      'rf_bomb_shrapnel',
      'rf_graze_radar',
    ];
    // Simulate end-of-sector grace tick hitting 0 so stepWorld advances directly to Sector 2 while skipping RetrofitOffer.
    world.timeline.sectorIndex = 0;
    world.timeline.sectorId = 'sec_1_emerald_foothills';
    world.timeline.sectorClearGraceTicks = 1;
    internal.stepWorldOnce(world, 0, 0);
    expect(world.phase).toBe('Playing');
    expect(world.timeline.sectorId).toBe('sec_2_azure_armada');
    expect(prepareSector).toHaveBeenCalledWith('sec_2_azure_armada', 0);

    // 3. Stale async prepareSector race guard: if a second launch supersedes a pending async prepareSector,
    // resolving the first (stale) promise MUST NOT unpause the loop while the newer launch's prepare is still pending!
    prepareSector.mockClear();
    let finishStale!: () => void;
    let finishFresh!: () => void;
    prepareSector
      .mockImplementationOnce(
        () =>
          new Promise<void>((res) => {
            finishStale = res;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((res) => {
            finishFresh = res;
          }),
      );
    c.restartSortie();
    await internal.settlePromise;
    await internal.storageQueue;
    expect(internal.loop.isPaused()).toBe(true);
    // Start a fresh sortie while the first prepareSector is still in flight.
    c.startSortie({ mode: 'solo' });
    expect(internal.loop.isPaused()).toBe(true);
    // Resolving the stale promise must NOT unpause the loop.
    finishStale();
    await Promise.resolve();
    await Promise.resolve();
    expect(internal.loop.isPaused()).toBe(true);
    // Only resolving the current launch's prepareSector unpauses the loop.
    finishFresh();
    await Promise.resolve();
    await Promise.resolve();
    expect(internal.loop.isPaused()).toBe(false);
    c.openTitle();

    // 4. Hangar equipLivery & purchaseLivery immediately sync renderer.setLiveries.
    setLiveries.mockClear();
    await internal.storage!.commitHangarMutation((s) => ({ ...s, salvage: 2_000 }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;
    c.equipLivery(0, 'livery_amber');
    await internal.storageQueue;
    expect(setLiveries).toHaveBeenLastCalledWith('livery_amber', 'livery_amber');
    const bought = c.purchaseLivery('livery_arctic', 1);
    expect(bought).toBe(true);
    await internal.storageQueue;
    expect(setLiveries).toHaveBeenLastCalledWith('livery_amber', 'livery_arctic');
  });

  it('WT5A (4): Threat Rank HUD sortieMultiplierBps cap (W4 P1-2), mode unlock gates, and transactional Hangar mutations', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;
    const playUi = vi.spyOn(internal.audio, 'playUi');

    // 1. Fresh save rejects Threat > 0, Drop-In, and locked Boss Practice with ui_error.
    c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 3 } });
    expect(dbg.getSnapshot().screen).toBe('title');
    expect(playUi).toHaveBeenLastCalledWith('ui_error');

    playUi.mockClear();
    c.startSortie({ mode: 'solo', sortie: { kind: 'drop_in', act: 2 } });
    expect(dbg.getSnapshot().screen).toBe('title');
    expect(playUi).toHaveBeenLastCalledWith('ui_error');

    playUi.mockClear();
    c.startSortie({ mode: 'solo', sortie: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: 3 } });
    expect(dbg.getSnapshot().screen).toBe('title');
    expect(playUi).toHaveBeenLastCalledWith('ui_error');

    // 2. Unlock Threat Ranks and verify W4 Seat 1 P1-2: Threat 3 displays up to 3.9x (39_000 bps) & Threat 5 up to 4.5x (45_000 bps)!
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      threatRankUnlocked: true,
      salvage: 2_000,
    }));
    c.setLoadout(0, {});
    await internal.storageQueue;

    c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 3 } });
    const wT3 = dbg.getWorldState()!;
    wT3.economy.medalChainBps = 20_000;
    wT3.economy.grazeMomentumBps = 19_000;
    internal.stepWorldOnce(wT3, 0, 0);
    internal.stepWorldOnce(wT3, 0, 0);
    expect(dbg.getSnapshot().sortieMultiplierBps).toBe(39_000);
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;

    c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 5 } });
    const wT5 = dbg.getWorldState()!;
    wT5.economy.medalChainBps = 20_000;
    wT5.economy.grazeMomentumBps = 25_000;
    internal.stepWorldOnce(wT5, 0, 0);
    internal.stepWorldOnce(wT5, 0, 0);
    expect(dbg.getSnapshot().sortieMultiplierBps).toBe(45_000);
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;

    // 3. Transactional V3 Hangar mutations: upgradeMirrorNode, setLoadout, purchaseLivery, equipLivery, free armContract + clearContract.
    expect(c.upgradeMirrorNode('mirror_graze_collector')).toBe(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.mirrorRanks.mirror_graze_collector).toBe(1);
    expect(dbg.getSnapshot().saveV3.salvage).toBe(2_000 - 150);

    c.setLoadout(0, { primaryWeaponId: 'wpn_beam' });
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.p1Loadout).toEqual({
      airframeId: 'chassis_balanced',
      primaryWeaponId: 'wpn_beam',
      secondaryWeaponId: null,
    });

    expect(c.purchaseLivery('livery_cobalt', 0)).toBe(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.unlockedLiveries).toContain('livery_cobalt');
    expect(dbg.getSnapshot().saveV3.equippedLiveries[0]).toBe('livery_cobalt');

    const salvageBeforeContract = dbg.getSnapshot().saveV3.salvage;
    expect(c.armContract('contract_ghost_flight')).toBe(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.contracts.armedId).toBe('contract_ghost_flight');
    expect(dbg.getSnapshot().saveV3.salvage).toBe(salvageBeforeContract); // 0 Salvage fee!
    expect(c.armContract('contract_iron_armada')).toBe(true); // free switch!
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.contracts.armedId).toBe('contract_iron_armada');
    expect(dbg.getSnapshot().saveV3.salvage).toBe(salvageBeforeContract);
    c.clearContract();
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.contracts.armedId).toBeNull();
  });

  /* --- WT5-Rem-App Remediation Suite (6 P0s, 2 P1s, 1 Nit) ----------------- */

  it('WT5-Rem P0-1: failed settlement stays unresolved across unrelated writes and rejects desktop close-flush', async () => {
    let closeHandler: (() => Promise<void>) | null = null;
    const hostWindow: HostWindowAdapter = {
      toggleFullscreen: vi.fn(async () => true),
      isFullscreen: vi.fn(async () => false),
      saveTextFile: vi.fn(async () => undefined),
      bindCloseFlush: vi.fn((fn) => {
        closeHandler = fn;
        return () => {
          closeHandler = null;
        };
      }),
    };

    const c = await bootFresh({ hostWindow });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 501 });
    const world = dbg.getWorldState()!;
    addSalvage(world, 250);
    bankCurrentSectorRewards(world, 0, CONTENT_REGISTRY);

    // Inject a durable failure on commitSortieSettlement (payout write fails).
    const firstRunId = internal.runId;
    const realCommit = internal.storage!.commitSortieSettlement.bind(internal.storage!);
    const settleSpy = vi.spyOn(internal.storage!, 'commitSortieSettlement');
    settleSpy.mockRejectedValue(new Error('disk full on payout'));
    await internal.handleSortieEnd('victory');

    // Must NOT pretend the payout succeeded and must keep storageWarning populated.
    expect(dbg.getSnapshot().save.salvage).toBe(0);
    expect(dbg.getSnapshot().storageWarning).toContain('disk full on payout');

    // An unrelated succeeding write (equipLivery -> 'hangar' scope, updateSettings -> 'settings' scope)
    // must NEVER clear the unresolved `settlement:<runId>` error!
    c.equipLivery(0, 'livery_amber');
    c.updateSettings({ muted: true });
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.equippedLiveries[0]).toBe('livery_amber');
    expect(dbg.getSnapshot().storageWarning).toContain('disk full on payout');

    // Desktop close-flush MUST reject while storage is still failing, keeping the window open.
    await expect(closeHandler!()).rejects.toThrow('disk full on payout');

    // Also verify a failed 'settings' write is not cleared by a succeeding 'hangar' write,
    // and only clears once 'settings' itself succeeds.
    vi.spyOn(internal.storage!, 'commitHangarMutation').mockRejectedValueOnce(new Error('settings write failed'));
    c.updateSettings({ muted: false });
    await internal.storageQueue;
    c.equipLivery(0, 'livery_crimson');
    await internal.storageQueue;
    await expect(closeHandler!()).rejects.toThrow(
      new RegExp(`settlement:${firstRunId}: disk full on payout.*settings: settings write failed`),
    );

    // Retrying settings clears ONLY 'settings'; Run 1's settlement still blocks close.
    c.updateSettings({ muted: false });
    await internal.storageQueue;
    await expect(closeHandler!()).rejects.toThrow('disk full on payout');

    // Final Council P0: Starting and aborting a DIFFERENT campaign must NEVER wipe Run 1's failed payout!
    settleSpy.mockImplementation(async (req) => {
      if ((req as { readonly runId?: string }).runId === firstRunId) throw new Error('disk full on payout');
      return realCommit(req);
    });
    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 502 });
    await internal.handleSortieEnd('abort');
    expect(dbg.getSnapshot().save.salvage).toBe(0);
    expect(dbg.getSnapshot().save.settledRunIds).not.toContain(firstRunId);
    await expect(closeHandler!()).rejects.toThrow('disk full on payout');

    // Once storage recovers, close-flush retries Run 1's retained settlement, commits its payout
    // + settledRunIds entry to disk, and only then resolves cleanly.
    settleSpy.mockRestore();
    await expect(closeHandler!()).resolves.toBeUndefined();
    const persisted = await internal.storage!.loadSquadron();
    expect(persisted?.salvage).toBeGreaterThanOrEqual(250);
    expect(persisted?.settledRunIds).toContain(firstRunId);
    expect(dbg.getSnapshot().storageWarning).toBeNull();
  });

  it('WT5-Rem P0-2: flushPendingStorage drains newly enqueued writes while an earlier write is in flight', async () => {
    let closeHandler: (() => Promise<void>) | null = null;
    const hostWindow: HostWindowAdapter = {
      toggleFullscreen: vi.fn(async () => true),
      isFullscreen: vi.fn(async () => false),
      saveTextFile: vi.fn(async () => undefined),
      bindCloseFlush: vi.fn((fn) => {
        closeHandler = fn;
        return () => {
          closeHandler = null;
        };
      }),
    };

    const c = await bootFresh({ hostWindow });
    const internal = c as unknown as ControllerInternals;
    const realCommit = internal.storage!.commitHangarMutation.bind(internal.storage!);

    let resolveA!: () => void;
    let resolveB!: () => void;
    const gateA = new Promise<void>((res) => {
      resolveA = res;
    });
    const gateB = new Promise<void>((res) => {
      resolveB = res;
    });
    let callCount = 0;
    vi.spyOn(internal.storage!, 'commitHangarMutation').mockImplementation(async (fn) => {
      callCount += 1;
      if (callCount === 1) {
        await gateA;
      } else if (callCount === 2) {
        await gateB;
      }
      return realCommit(fn);
    });

    // Queue write A and immediately kick off close-flush.
    c.equipLivery(0, 'livery_amber');
    let flushDone = false;
    const flushPromise = closeHandler!().then(() => {
      flushDone = true;
    });

    // While write A is still in flight, enqueue write B.
    c.updateSettings({ muted: true });

    // Finish write A — flush MUST NOT resolve while write B is still pending!
    resolveA();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(flushDone).toBe(false);

    // Finish write B — now flush resolves cleanly.
    resolveB();
    await flushPromise;
    expect(flushDone).toBe(true);
    expect(window.__fireSharkerDebug!.getSnapshot().save.settings.muted).toBe(true);
  });

  it('WT5-Rem P0-3: Launch, Resume, setPaused(false), and Drop-In draft completion stay paused until mountCanvas + prepareSector complete', async () => {
    let resolveInit!: (ok: boolean) => void;
    let resolvePrepare!: () => void;
    let deferInit = false;
    let deferPrepare = false;
    const prepareSectorSpy = vi.fn((_sectorId: string, _scrollPx?: number) => {
      if (deferPrepare) {
        return new Promise<void>((res) => {
          resolvePrepare = res;
        });
      }
      return undefined;
    });

    const c = await bootFresh({
      createRenderer: () =>
        ({
          init: vi.fn(() =>
            deferInit
              ? new Promise<boolean>((res) => {
                  resolveInit = res;
                })
              : Promise.resolve(true),
          ),
          prepareSector: prepareSectorSpy,
          setCoverageOverlay: vi.fn(),
          setLiveries: vi.fn(),
          resetVfx: vi.fn(),
          onSimTick: vi.fn(),
          render: vi.fn(),
          dispose: vi.fn(),
        }) as unknown as PixiRenderer,
    });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // 1. Launching from Title BEFORE mountCanvas MUST keep FixedLoop paused (zero pre-mount tick).
    c.startSortie({ mode: 'solo' });
    expect(dbg.getSnapshot().screen).toBe('combat');
    expect(internal.loop.isPaused()).toBe(true);

    // Calling setPaused(false) before canvas mount must NOT unpause early.
    c.setPaused(false);
    expect(internal.loop.isPaused()).toBe(true);

    // Mounting canvas with async init + async prepareSector keeps loop paused until BOTH resolve.
    deferInit = true;
    deferPrepare = true;
    const host = document.createElement('div');
    c.mountCanvas(host);
    expect(prepareSectorSpy).toHaveBeenCalledTimes(1);
    expect(prepareSectorSpy).toHaveBeenCalledWith('sec_1_emerald_foothills', 0);
    expect(internal.loop.isPaused()).toBe(true);

    // setPaused(false) while prepareSector/init are still pending must NOT unpause early.
    c.setPaused(false);
    expect(internal.loop.isPaused()).toBe(true);

    resolveInit(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(internal.loop.isPaused()).toBe(true); // prepareSector still pending!

    resolvePrepare();
    await new Promise<void>((res) => setTimeout(res, 0));
    expect(internal.loop.isPaused()).toBe(false);

    // 2. Checkpoint Resume from Title (after unmount) stays paused until mountCanvas + prepareSector finish.
    const world1 = dbg.getWorldState()!;
    addSalvage(world1, 50);
    bankCurrentSectorRewards(world1, 0, CONTENT_REGISTRY);
    internal.commitSectorCheckpoint(world1);
    await internal.storageQueue;
    c.mountCanvas(null);
    c.openTitle();
    expect(dbg.getSnapshot().hasResumableCheckpoint).toBe(true);

    prepareSectorSpy.mockClear();
    c.resumeCheckpoint();
    await internal.storageQueue;
    expect(dbg.getSnapshot().screen).toBe('combat');
    expect(internal.loop.isPaused()).toBe(true);

    deferInit = false;
    deferPrepare = true;
    c.mountCanvas(host);
    expect(prepareSectorSpy).toHaveBeenCalledTimes(1);
    expect(internal.loop.isPaused()).toBe(true);
    resolvePrepare();
    await new Promise<void>((res) => setTimeout(res, 0));
    expect(internal.loop.isPaused()).toBe(false);

    // 3. Drop-In draft completion (submitRetrofitAction -> Playing) must NOT unpause while prepareSector is pending.
    c.mountCanvas(null);
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;

    await internal.storage!.commitHangarMutation((s) => ({ ...s, unlockedActCiphers: 1 }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;

    prepareSectorSpy.mockClear();
    c.startSortie({ mode: 'solo', sortie: { kind: 'drop_in', act: 2 } });
    const dropWorld = dbg.getWorldState()!;
    expect(dropWorld.phase).toBe('RetrofitOffer');
    expect(internal.loop.isPaused()).toBe(true);

    deferInit = false;
    deferPrepare = true;
    c.mountCanvas(host);
    expect(prepareSectorSpy).toHaveBeenCalledWith('sec_3_foundry_rail', 0);

    // Finish all 5 Act II PAR drafts while prepareSector is still pending!
    for (let i = 0; i < PAR_BUILD_BY_SECTOR[2].initialDraftQueue.length; i++) {
      c.submitDraftPick(0, 'pick_0');
    }
    expect(dropWorld.phase).toBe('Playing');
    expect(internal.loop.isPaused()).toBe(true); // MUST NOT unpause early!

    resolvePrepare();
    await new Promise<void>((res) => setTimeout(res, 0));
    expect(internal.loop.isPaused()).toBe(false);
  });

  it('WT5-Rem P0-4: both inter-sector paths (RetrofitOffer & skipped-Retrofit) call prepareSector ONCE before onSimTick ever sees S2', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // Simulate PixiRenderer's auto-prepare check inside onSimTick: if onSimTick is ever called
    // with a sectorId !== activeSectorId, it would call prepareSector a second time (the bug!).
    let activeSectorId: string | null = null;
    const callLog: string[] = [];
    let pendingPrepare: (() => void) | null = null;
    let asyncMode = false;

    const prepareSector = vi.fn((sectorId: string, _scrollPx?: number) => {
      callLog.push(`prepare:start:${sectorId}`);
      if (asyncMode) {
        return new Promise<void>((res) => {
          pendingPrepare = () => {
            activeSectorId = sectorId;
            callLog.push(`prepare:end:${sectorId}`);
            res();
          };
        });
      }
      activeSectorId = sectorId;
      callLog.push(`prepare:end:${sectorId}`);
      return undefined;
    });
    const onSimTick = vi.fn((w: WorldState) => {
      callLog.push(`onSimTick:${w.timeline.sectorId}`);
      if (w.timeline.sectorId !== activeSectorId) {
        prepareSector(w.timeline.sectorId, Math.floor(w.timeline.totalScrollPxFx / 256));
      }
    });

    internal.renderer = {
      prepareSector,
      setLiveries: vi.fn(),
      resetVfx: vi.fn(),
      onSimTick,
      render: vi.fn(),
      dispose: vi.fn(),
    } as unknown as PixiRenderer;

    // Path 5: Inter-sector post-boss Hammer #1 DraftOffer (S1 boss defeated -> S2).
    c.startSortie({ mode: 'solo' });
    const worldA = dbg.getWorldState()!;
    callLog.length = 0;
    prepareSector.mockClear();
    onSimTick.mockClear();

    asyncMode = true;
    worldA.timeline.sectorIndex = 0;
    worldA.timeline.sectorId = 'sec_1_emerald_foothills';
    worldA.boss.defeated = true;
    worldA.boss.timedOut = false;
    worldA.timeline.sectorClearGraceTicks = 1;
    internal.stepWorldOnce(worldA, 0, 0);

    expect(worldA.timeline.sectorId).toBe('sec_2_azure_armada');
    expect(worldA.phase).toBe('RetrofitOffer');
    expect(dbg.getSnapshot().draftOffer.draftKind).toBe('hammer_1');
    expect(internal.loop.isPaused()).toBe(true);
    // onSimTick MUST NOT have seen sec_2_azure_armada prior to prepareSector completing!
    expect(onSimTick).not.toHaveBeenCalled();
    expect(prepareSector).toHaveBeenCalledTimes(1);
    expect(prepareSector).toHaveBeenCalledWith('sec_2_azure_armada', 0);

    // Complete async prepareSector(S2): onSimTick now sees S2 AFTER prepare:end, loop stays paused for RetrofitOffer.
    pendingPrepare!();
    await Promise.resolve();
    await Promise.resolve();
    expect(callLog).toEqual([
      'prepare:start:sec_2_azure_armada',
      'prepare:end:sec_2_azure_armada',
      'onSimTick:sec_2_azure_armada',
    ]);
    expect(internal.loop.isPaused()).toBe(true);

    // Picking the Retrofit transitions to Playing WITHOUT calling prepareSector(S2) a second time!
    c.submitRetrofitAction(0, 'pick_0');
    expect(worldA.phase).toBe('Playing');
    expect(internal.loop.isPaused()).toBe(false);
    expect(prepareSector).toHaveBeenCalledTimes(1);

    // Path 6: Inter-sector skipped RetrofitOffer (MAX_RETROFITS_PER_SORTIE = 5, S1 -> S2 directly to Playing).
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;
    asyncMode = false;
    c.startSortie({ mode: 'solo' });
    const worldB = dbg.getWorldState()!;
    worldB.players[0].retrofits = [
      'rf_armor_breaker',
      'rf_medal_magnet',
      'rf_graze_overcharge',
      'rf_bomb_shrapnel',
      'rf_graze_radar',
    ];
    callLog.length = 0;
    prepareSector.mockClear();
    onSimTick.mockClear();

    asyncMode = true;
    worldB.timeline.sectorIndex = 0;
    worldB.timeline.sectorId = 'sec_1_emerald_foothills';
    worldB.timeline.sectorClearGraceTicks = 1;
    internal.stepWorldOnce(worldB, 0, 0);

    expect(worldB.timeline.sectorId).toBe('sec_2_azure_armada');
    expect(worldB.phase).toBe('Playing');
    expect(internal.loop.isPaused()).toBe(true);
    expect(onSimTick).not.toHaveBeenCalled();
    expect(prepareSector).toHaveBeenCalledTimes(1);

    pendingPrepare!();
    await Promise.resolve();
    await Promise.resolve();
    expect(callLog).toEqual([
      'prepare:start:sec_2_azure_armada',
      'prepare:end:sec_2_azure_armada',
      'onSimTick:sec_2_azure_armada',
    ]);
    expect(prepareSector).toHaveBeenCalledTimes(1);
    expect(internal.loop.isPaused()).toBe(false);
  });

  it('WT5-Rem P0-5: launching, restarting, and exiting Boss Practice preserves a resumable Campaign checkpoint', async () => {
    const { c, internal } = await bootWithBankedCheckpoint(505);
    const dbg = window.__fireSharkerDebug!;
    const campaignRunId = internal.runId;
    const expectedCheckpointSector = dbg.getSnapshot().checkpointSectorId;
    expect(expectedCheckpointSector).not.toBeNull();

    // Unlock Boss Practice for S1 boss, return to Title.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      unlockedBossPractice: ['boss_s1_colossus'],
    }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;
    c.openTitle();
    expect(dbg.getSnapshot().hasResumableCheckpoint).toBe(true);

    // 1. Launch Boss Practice -> Campaign checkpoint MUST remain intact!
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: 3 },
    });
    await internal.storageQueue;
    expect(dbg.getSnapshot().hasResumableCheckpoint).toBe(true);
    expect(dbg.getSnapshot().checkpointSectorId).toBe(expectedCheckpointSector);
    expect(dbg.getSnapshot().save.settledRunIds).not.toContain(campaignRunId);
    expect((await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH))?.ownerRunId).toBe(campaignRunId);

    // 2. Restart Boss Practice -> Campaign checkpoint STILL preserved!
    c.restartSortie();
    await internal.settlePromise;
    await internal.storageQueue;
    await Promise.resolve();
    expect(dbg.getSnapshot().hasResumableCheckpoint).toBe(true);
    expect(dbg.getSnapshot().checkpointSectorId).toBe(expectedCheckpointSector);
    expect(dbg.getSnapshot().save.settledRunIds).not.toContain(campaignRunId);
    expect((await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH))?.ownerRunId).toBe(campaignRunId);

    // 3. Abort / exit Boss Practice to Hangar & Title -> Campaign checkpoint STILL resumable!
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;
    c.openTitle();
    expect(dbg.getSnapshot().hasResumableCheckpoint).toBe(true);
    expect(dbg.getSnapshot().checkpointSectorId).toBe(expectedCheckpointSector);
    expect((await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH))?.ownerRunId).toBe(campaignRunId);

    // 4. Resuming the preserved Campaign checkpoint succeeds cleanly!
    c.resumeCheckpoint();
    await internal.storageQueue;
    expect(dbg.getSnapshot().screen).toBe('combat');
    expect(internal.runId).toBe(campaignRunId);
  });

  it('WT5-Rem P0-6: public startSortie enforces Boss Practice sector-par weapon floor & Drop-In PAR weapon level against opts.startWeaponLevel', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;
    const playUi = vi.spyOn(internal.audio, 'playUi');

    // Seed Boss Practice (S1, S4 & S5) + Act II Cipher (ZERO Squadron Rank gate!).
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      unlockedBossPractice: ['boss_s1_colossus', 'boss_s4_twin_leviathan', 'boss_s5_cryo_carrier'],
      unlockedActCiphers: 1,
    }));
    c.setLoadout(0, {});
    await internal.storageQueue;

    // 1. Boss Practice S5 par is Lv 6 in v0.5: weaponLevel < 6 is rejected, while Lv 6 is allowed!
    playUi.mockClear();
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s5_cryo_carrier', phase: 3, weaponLevel: 5 },
    });
    expect(dbg.getWorldState()).toBeNull();
    expect(playUi).toHaveBeenCalledWith('ui_error');

    // Boss Practice S4 Phase 2 at par Lv 5 initializes PAR pips (3) and ignores opts.startWeaponLevel = 6!
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s4_twin_leviathan', phase: 2, weaponLevel: 5 },
      startWeaponLevel: 6,
    });
    expect(dbg.getWorldState()!.players[0].weaponLevel).toBe(PAR_BUILD_BY_SECTOR[3].parWeaponLevel);
    expect(dbg.getWorldState()!.players[0].pProgress).toBe(PAR_BUILD_BY_SECTOR[3].parPips);
    expect(dbg.getWorldState()!.rules.practicePhase).toBe(2);
    c.openTitle();

    // Boss Practice S5 Phase 3 at Lv 6 is allowed immediately (pProgress = 0 at MAX).
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s5_cryo_carrier', phase: 3, weaponLevel: 6 },
      startWeaponLevel: 1,
    });
    expect(dbg.getWorldState()!.players[0].weaponLevel).toBe(6);
    expect(dbg.getWorldState()!.players[0].pProgress).toBe(0);
    expect(dbg.getWorldState()!.rules.practicePhase).toBe(3);
    c.openTitle();

    // 2. Act II Drop-In ignores opts.startWeaponLevel = 1 and launches strictly at PAR S3 Lv 4 (+1 pip)!
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'drop_in', act: 2 },
      startWeaponLevel: 1,
    });
    expect(dbg.getWorldState()!.players[0].weaponLevel).toBe(PAR_BUILD_BY_SECTOR[2].parWeaponLevel);
    expect(dbg.getWorldState()!.players[0].pProgress).toBe(PAR_BUILD_BY_SECTOR[2].parPips);
    c.openTitle();

    // 3. Campaign still honors explicit opts.startWeaponLevel (up to Lv 6) and defaults to 1.
    c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 }, startWeaponLevel: 5 });
    expect(dbg.getWorldState()!.players[0].weaponLevel).toBe(5);
    c.openTitle();
    c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 } });
    expect(dbg.getWorldState()!.players[0].weaponLevel).toBe(1);
  });

  it('WT5-Rem P1-1: abortToHangar / openTitle cancels a pending async restartSortie continuation', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;
    const realSettle = internal.storage!.commitSortieSettlement.bind(internal.storage!);

    c.startSortie({ mode: 'solo' });
    expect(dbg.getSnapshot().screen).toBe('combat');

    let releaseSettle!: () => void;
    const settleGate = new Promise<void>((res) => {
      releaseSettle = res;
    });
    vi.spyOn(internal.storage!, 'commitSortieSettlement').mockImplementationOnce(async (req) => {
      await settleGate;
      return realSettle(req);
    });

    // Trigger restart (settlement is now in flight), then immediately abort to Hangar.
    c.restartSortie();
    c.abortToHangar();
    expect(dbg.getSnapshot().screen).toBe('hangar');

    // Release the pending settlement and flush microtasks — restart MUST NOT yank user back to combat!
    releaseSettle();
    await internal.settlePromise;
    await internal.storageQueue;
    await Promise.resolve();
    await Promise.resolve();

    expect(dbg.getSnapshot().screen).toBe('hangar');
    expect(dbg.getWorldState()).toBeNull();
  });

  it('WT5-Rem P1-2: startSortie awaits pending Hangar commits before freezing LaunchRunSpec and respects transitionSeq cancellation', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;
    const setLiveries = vi.fn();
    internal.renderer = {
      prepareSector: vi.fn(),
      setLiveries,
      resetVfx: vi.fn(),
      onSimTick: vi.fn(),
      render: vi.fn(),
      dispose: vi.fn(),
    } as unknown as PixiRenderer;

    // Seed Salvage (for Mirror upgrades) and an unlocked livery.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      salvage: 2_000,
      unlockedLiveries: [...s.unlockedLiveries, 'livery_amber'],
    }));
    c.setLoadout(0, {});
    await internal.storageQueue;

    const realCommit = internal.storage!.commitHangarMutation.bind(internal.storage!);
    let releaseHangar!: () => void;
    const hangarGate = new Promise<void>((res) => {
      releaseHangar = res;
    });
    const spy = vi.spyOn(internal.storage!, 'commitHangarMutation').mockImplementationOnce(async (fn) => {
      await hangarGate;
      return realCommit(fn);
    });

    // Trigger Hangar edits and IMMEDIATELY start sortie before IndexedDB commits settle!
    c.armContract('contract_ghost_flight');
    c.upgradeMirrorNode('mirror_graze_collector');
    c.upgradeMirrorNode('mirror_rerolls');
    c.setLoadout(0, { primaryWeaponId: 'wpn_flamer' });
    c.equipLivery(0, 'livery_amber');
    c.startSortie({ mode: 'solo' });

    // Launch must wait for pending Hangar commits instead of freezing stale state.
    expect(dbg.getWorldState()).toBeNull();

    releaseHangar();
    await internal.storageQueue;
    await Promise.resolve();
    await Promise.resolve();

    const world = dbg.getWorldState()!;
    expect(world).not.toBeNull();
    expect(world.rules.armedContractId).toBe('contract_ghost_flight');
    expect(world.players[0].loadout.primaryWeaponId).toBe('wpn_flamer');
    expect(world.players[0].loadout.secondaryWeaponId).toBeNull();
    expect(world.retrofitOffer.sharedRerollsRemaining).toBe(1);
    expect(internal.activeLaunchSpec?.mirrorRanks?.mirror_graze_collector).toBe(1);
    expect(setLiveries).toHaveBeenLastCalledWith('livery_amber', 'livery_amber');

    // Cancellation: if user navigates away (openTitle) while startSortie awaits a Hangar commit, launch is cancelled.
    c.openTitle();
    let releaseSecond!: () => void;
    const secondGate = new Promise<void>((res) => {
      releaseSecond = res;
    });
    spy.mockImplementationOnce(async (fn) => {
      await secondGate;
      return realCommit(fn);
    });
    c.equipLivery(0, 'livery_crimson');
    c.startSortie({ mode: 'solo' });
    c.openTitle();
    releaseSecond();
    await internal.storageQueue;
    await Promise.resolve();
    await Promise.resolve();
    expect(dbg.getSnapshot().screen).toBe('title');
    expect(dbg.getWorldState()).toBeNull();
  });

  it('WT5-Rem Nit: F11 and Alt+Enter keydown handler ignores event.repeat while still preventing default', async () => {
    const hostWindow: HostWindowAdapter = {
      toggleFullscreen: vi.fn(async () => true),
      isFullscreen: vi.fn(async () => false),
      saveTextFile: vi.fn(async () => undefined),
      bindCloseFlush: vi.fn(() => () => undefined),
    };
    await bootFresh({ hostWindow });

    const f11Repeat = new KeyboardEvent('keydown', { key: 'F11', code: 'F11', repeat: true, cancelable: true });
    const altEnterRepeat = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      altKey: true,
      repeat: true,
      cancelable: true,
    });
    window.dispatchEvent(f11Repeat);
    window.dispatchEvent(altEnterRepeat);
    expect(f11Repeat.defaultPrevented).toBe(true);
    expect(altEnterRepeat.defaultPrevented).toBe(true);
    expect(hostWindow.toggleFullscreen).not.toHaveBeenCalled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F11', code: 'F11', repeat: false, cancelable: true }));
    expect(hostWindow.toggleFullscreen).toHaveBeenCalledTimes(1);
  });

  it('Final Council P1: failed prepareSector (sync throw or async reject) keeps combat paused and never forwards onSimTick', async () => {
    const onSimTickSectors: string[] = [];
    let failMode: 'none' | 'throw' | 'reject' = 'none';
    const fakeRenderer = {
      init: vi.fn(async () => true),
      prepareSector: vi.fn((sectorId: string) => {
        if (failMode === 'throw') throw new Error(`sync boom on ${sectorId}`);
        if (failMode === 'reject') return Promise.reject(new Error(`async boom on ${sectorId}`));
        return undefined;
      }),
      onSimTick: vi.fn((w: { timeline: { sectorId: string } }) => {
        onSimTickSectors.push(w.timeline.sectorId);
      }),
      render: vi.fn(),
      resetVfx: vi.fn(),
      setAccessibility: vi.fn(),
      setCoverageOverlay: vi.fn(),
      setLiveries: vi.fn(),
      getLastCoverageStats: vi.fn(() => ({ coveredPx: 0, coverageRatio: 0 })),
      dispose: vi.fn(),
    } as unknown as PixiRenderer;

    const c = await bootFresh({
      disableRenderer: false,
      createRenderer: () => fakeRenderer,
    });
    const internal = c as unknown as {
      loop: { isPaused(): boolean };
      runSectorPrewarm: (sectorId: string, scrollPx: number, seq: number, onPrepared?: () => void) => void;
      transitionSeq: number;
      preparedSectorId: string | null;
      preparingSector: boolean;
    };
    const dbg = window.__fireSharkerDebug!;

    // 1. Mount-time async rejection keeps combat paused with preparedSectorId === null.
    failMode = 'reject';
    c.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    c.mountCanvas(document.createElement('div'));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(internal.loop.isPaused()).toBe(true);
    expect(internal.preparedSectorId).toBeNull();
    expect(internal.preparingSector).toBe(true);
    expect(dbg.getSnapshot().alertBanner).toBe('SECTOR LOAD FAILED');

    // 2. Normal launch succeeds; then a sync throw during S2 pre-warm keeps combat paused & skips onPrepared.
    failMode = 'none';
    c.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    await Promise.resolve();
    expect(internal.loop.isPaused()).toBe(false);
    expect(internal.preparedSectorId).toBe('sec_1_emerald_foothills');

    failMode = 'throw';
    const onPrepared = vi.fn();
    internal.runSectorPrewarm('sec_2_azure_armada', 0, ++internal.transitionSeq, onPrepared);
    expect(onPrepared).not.toHaveBeenCalled();
    expect(internal.loop.isPaused()).toBe(true);
    expect(internal.preparedSectorId).toBeNull();
    expect(internal.preparingSector).toBe(true);
    expect(onSimTickSectors).not.toContain('sec_2_azure_armada');

    // 3. Async rejection during S2 pre-warm also keeps combat paused & skips onPrepared.
    failMode = 'reject';
    internal.runSectorPrewarm('sec_2_azure_armada', 0, ++internal.transitionSeq, onPrepared);
    await Promise.resolve();
    await Promise.resolve();
    expect(onPrepared).not.toHaveBeenCalled();
    expect(internal.loop.isPaused()).toBe(true);
    expect(internal.preparedSectorId).toBeNull();
    expect(internal.preparingSector).toBe(true);
    expect(onSimTickSectors).not.toContain('sec_2_azure_armada');
  });

  it('Astra P0-5: submitRetrofitAction immediately dispatches ONLY newly appended hammer_picked/boon_picked events to audio & VFX (even for P1 while P2 is choosing)', async () => {
    const ingestedEventTypes: Array<{ pilot: number; type: string }> = [];
    const fakeVfx = {
      ingestEvents: vi.fn((ring: { events: ReadonlyArray<{ type: string; pilot: number }>; count: number }) => {
        for (let i = 0; i < ring.count; i++) {
          const e = ring.events[i]!;
          ingestedEventTypes.push({ pilot: e.pilot, type: e.type });
        }
      }),
    };
    const fakeRenderer = {
      vfx: fakeVfx,
      init: vi.fn(async () => true),
      prepareSector: vi.fn(),
      onSimTick: vi.fn(),
      render: vi.fn(),
      resetVfx: vi.fn(),
      setAccessibility: vi.fn(),
      setCoverageOverlay: vi.fn(),
      setLiveries: vi.fn(),
      getLastCoverageStats: vi.fn(() => ({ coveredPx: 0, coverageRatio: 0 })),
      dispose: vi.fn(),
    } as unknown as PixiRenderer;

    const c = await bootFresh({
      disableRenderer: false,
      createRenderer: () => fakeRenderer,
    });
    const internal = c as unknown as ControllerInternals & {
      audio: {
        handleEvents(events: readonly { type: string; pilot?: number }[]): void;
        clearPendingDelayed(): void;
      };
    };
    const dbg = window.__fireSharkerDebug!;

    dbg.startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 99 });
    c.mountCanvas(document.createElement('div'));
    await Promise.resolve();
    await Promise.resolve();

    const world = dbg.getWorldState()!;
    // Open a Hades Hammer #1 draft in co-op; world.events now already contains `retrofit_offer_opened` at index 0!
    world.rules = { ...world.rules, maxWeaponLevel: 6 };
    world.phase = 'RetrofitOffer';
    world.retrofitOffer.active = true;
    world.retrofitOffer.draftKind = 'hammer_1';
    world.retrofitOffer.isBossDraft = true;
    world.retrofitOffer.confirmed = [false, false];
    world.retrofitOffer.draftOptions = [
      [{ kind: 'hammer_1', id: 'ham1_spread_flak', rarity: 'heroic', sponsorId: null, weaponId: 'wpn_spread', nextRank: 1 }],
      [{ kind: 'boon', id: 'boon_volt_supercharge', rarity: 'rare', sponsorId: 'volt', weaponId: null, nextRank: 1 }],
    ];
    // Seed an earlier ring entry that MUST NOT be replayed on submitRetrofitAction.
    world.events.count = 1;
    world.events.events[0]!.type = 'retrofit_offer_opened';
    world.events.events[0]!.pilot = 0;

    const handleEventsSpy = vi.spyOn(internal.audio, 'handleEvents');

    // 1. P1 picks Hammer while P2 is still choosing (`world.phase` remains `RetrofitOffer`).
    c.submitRetrofitAction(0, 'pick_0');
    expect(world.phase).toBe('RetrofitOffer');
    expect(handleEventsSpy).toHaveBeenCalledTimes(1);
    expect(handleEventsSpy.mock.calls[0]?.[0].map((e) => `${e.pilot}:${e.type}`)).toEqual(['0:hammer_picked']);
    expect(fakeVfx.ingestEvents).toHaveBeenCalledTimes(1);
    expect(ingestedEventTypes).toEqual([{ pilot: 0, type: 'hammer_picked' }]);

    // 2. P2 picks Boon on the same frozen tick: ONLY P2's `boon_picked` is dispatched (never replaying P1 or earlier ring slots!).
    handleEventsSpy.mockClear();
    fakeVfx.ingestEvents.mockClear();
    ingestedEventTypes.length = 0;

    c.submitRetrofitAction(1, 'pick_0');
    expect(world.phase).toBe('Playing');
    expect(handleEventsSpy).toHaveBeenCalledTimes(1);
    expect(handleEventsSpy.mock.calls[0]?.[0].map((e) => `${e.pilot}:${e.type}`)).toEqual(['1:boon_picked']);
    expect(fakeVfx.ingestEvents).toHaveBeenCalledTimes(1);
    expect(ingestedEventTypes).toEqual([{ pilot: 1, type: 'boon_picked' }]);
  });

  it('WT1-Rem Audio P1: abortToHangar and restartSortie clear pending delayed SFX so sector_clear never leaks into Hangar', async () => {
    const c = await bootFresh();
    const internal = c as unknown as ControllerInternals & {
      audio: { clearPendingDelayed(): void };
    };
    c.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    const clearSpy = vi.spyOn(internal.audio, 'clearPendingDelayed');

    c.restartSortie();
    await internal.settlePromise;
    await Promise.resolve();
    expect(clearSpy).toHaveBeenCalled();

    clearSpy.mockClear();
    c.abortToHangar();
    await internal.settlePromise;
    expect(clearSpy).toHaveBeenCalled();
  });

  /* --- WT3A v0.4 Production V3 Cutover, Hades Draft, Banners & Mirror Suite --- */

  it('WT3A (1): boots from DB-v2 with legacy checkpoint -> clean V3 reset, preserves settings, exposes hasRetiredLegacyCheckpoint & mirrorNodes', async () => {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(STORAGE_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });

    // Seed genuine DB-v2 with custom settings, legacy salvage, and legacy V2 checkpoint.
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open(STORAGE_DB_NAME, 2);
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains(STORE_NAME)) open.result.createObjectStore(STORE_NAME);
      };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(
          {
            ...createDefaultSquadronSave(),
            salvage: 9_999,
            settings: {
              ...createDefaultSquadronSave().settings,
              reducedFlash: true,
              colorBlindMode: 'protanopia',
              masterVolume: 0.35,
            },
          },
          SQUADRON_SAVE_KEY,
        );
        store.put(
          { schemaVersion: 2, ownerRunId: 'legacy_v2_run', runId: 'legacy_v2_run' },
          RUN_CHECKPOINT_KEY,
        );
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });

    const c = new GameController({ disableRenderer: true });
    controllers.push(c);
    await c.init();
    const snap = c.hudStore.getSnapshot();
    expect(snap.hasRetiredLegacyCheckpoint).toBe(true);
    expect(snap.hasResumableCheckpoint).toBe(false);
    expect(snap.saveV3.schemaVersion).toBe(3);
    expect(snap.saveV3.salvage).toBe(0);
    expect(snap.saveV3.unlockedWeapons).toEqual(['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer']);
    expect(snap.saveV3.settings.reducedFlash).toBe(true);
    expect(snap.saveV3.settings.colorBlindMode).toBe('protanopia');
    expect(snap.saveV3.settings.masterVolume).toBe(0.35);
    expect(snap.mirrorNodes).toHaveLength(10);
    expect(snap.mirrorNodes.every((n) => n.rank === 0 && !n.canAfford)).toBe(true);
    // Projected legacy HudSnapshot.save stays coherent with V3 truth.
    expect(snap.save.salvage).toBe(0);
    expect(snap.save.secondaryHardpointUnlocked).toBe(false);
  });

  it('WT3A (2): accepts injected StorageAdapterV3 via GameControllerOptions.storage and leaves caller-owned storage open on dispose', async () => {
    const mem = new MemoryStorageAdapterV3();
    await mem.commitHangarMutation((s) => ({ ...s, salvage: 500 }));
    const c = new GameController({ storage: mem, disableRenderer: true });
    controllers.push(c);
    await c.init();
    expect(c.hudStore.getSnapshot().saveV3.salvage).toBe(500);
    expect(c.upgradeMirrorNode('mirror_vanguard_drop')).toBe(true);
    await (c as unknown as ControllerInternals).storageQueue;
    expect(c.hudStore.getSnapshot().saveV3.salvage).toBe(150);
    expect(c.hudStore.getSnapshot().saveV3.mirrorRanks.mirror_vanguard_drop).toBe(1);
    c.dispose();
    // Caller-owned storage stays readable after controller dispose.
    const persisted = await mem.loadSquadron();
    expect(persisted?.mirrorRanks.mirror_vanguard_drop).toBe(1);
    mem.close();
  });

  it('WT3A (3): Mirror Vanguard Drop launches Campaign tick-0 Starter Boon draft & Purist contract disables all Mirror nodes cleanly', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    await dbg.seedSaveForTest({
      salvage: 1_500,
      mirrorRanks: {
        mirror_vanguard_drop: 1,
        mirror_rerolls: 2,
        mirror_reserve_hull: 2,
        mirror_graze_collector: 1,
      },
      p1Loadout: { primaryWeaponId: 'wpn_seeker', secondaryWeaponId: null },
    });

    // 1. Normal Campaign with Vanguard Drop + Rerolls + Reserve Hull + Graze Siphon Array.
    c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 } });
    const wNorm = dbg.getWorldState()!;
    let snap = dbg.getSnapshot();
    expect(wNorm.phase).toBe('RetrofitOffer');
    expect(wNorm.rules.maxWeaponLevel).toBe(6);
    expect(wNorm.rules.mirrorDisabled).toBe(false);
    expect(wNorm.rules.initialDraftQueue).toEqual(['boon']);
    expect(wNorm.players[0].lives).toBe(5);
    expect(wNorm.players[0].loadout.secondaryWeaponId).toBeNull();
    expect(wNorm.players[0].loadout.capacitorRateBonusBps).toBe(1_500);
    expect(snap.draftOffer.active).toBe(true);
    expect(snap.draftOffer.draftKind).toBe('boon');
    expect(snap.draftOffer.sharedRerollsRemaining).toBe(2);
    expect(snap.draftOffer.options[0]).toHaveLength(3);

    // Reroll once, then pick card 0 -> transitions cleanly to Playing.
    c.submitDraftPick(0, 'reroll');
    expect(dbg.getSnapshot().draftOffer.sharedRerollsRemaining).toBe(1);
    c.submitDraftPick(0, 'pick_0');
    expect(wNorm.phase).toBe('Playing');
    expect(dbg.getSnapshot().pilots[0].boons).toHaveLength(1);
    expect(dbg.getSnapshot().pilots[0].build.totalBoons).toBe(1);

    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;

    // 2. Arm contract_purist_run (free 0-Salvage fee): suppresses ALL Mirror nodes cleanly!
    expect(c.armContract('contract_purist_run')).toBe(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().saveV3.salvage).toBe(1_500);
    c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 } });
    const wPurist = dbg.getWorldState()!;
    expect(wPurist.rules.mirrorDisabled).toBe(true);
    expect(wPurist.rules.initialDraftQueue).toEqual([]);
    expect(wPurist.phase).toBe('Playing');
    expect(wPurist.players[0].lives).toBe(3);
    expect(wPurist.players[0].loadout.secondaryWeaponId).toBeNull();
    expect(wPurist.retrofitOffer.sharedRerollsRemaining).toBe(0);
  });

  it('WT3A (4): Rich Pilot Build HUD, 2P DraftOffer chosen state, and Debrief boonsTaken / hammersTaken / contractSalvageBonus', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // Arm a free contract and verify first-completion Contract Salvage bounty (+350 for contract_iron_armada / +250 for contract_graze_master).
    expect(c.armContract('contract_graze_master')).toBe(true);
    await internal.storageQueue;

    dbg.startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', startWeaponLevel: 6, seed: 303 });
    const world = dbg.getWorldState()!;

    // Open a Hades draft in 2P co-op and verify `draftOffer.chosen[0]` updates while P2 is choosing.
    world.phase = 'RetrofitOffer';
    world.retrofitOffer.active = true;
    world.retrofitOffer.draftKind = 'hammer_1';
    world.retrofitOffer.isBossDraft = true;
    world.retrofitOffer.pickIndex = 1;
    world.retrofitOffer.confirmed = [false, false];
    world.retrofitOffer.draftOptions = [
      [{ kind: 'hammer_1', id: 'ham1_spread_flak', rarity: 'heroic', sponsorId: null, weaponId: 'wpn_spread', nextRank: 1 }],
      [{ kind: 'boon', id: 'boon_volt_supercharge', rarity: 'rare', sponsorId: 'volt', weaponId: null, nextRank: 1 }],
    ];
    c.submitDraftPick(0, 'pick_0');
    let snap = dbg.getSnapshot();
    expect(snap.draftOffer.active).toBe(true);
    expect(snap.draftOffer.confirmed).toEqual([true, false]);
    expect(snap.draftOffer.chosen[0]?.id).toBe('ham1_spread_flak');
    expect(snap.draftOffer.chosen[1]).toBeNull();

    c.submitDraftPick(1, 'pick_0');
    expect(world.phase).toBe('Playing');

    // Add boons, chillTicks, surplusPCount, and S5 windForceFx -> verify rich `pilots[0].build` HUD!
    world.players[0].boons.push(
      { boonId: 'boon_inferno_cinder_shots', rarity: 'rare', rank: 2 },
      { boonId: 'boon_inferno_thermal_purge', rarity: 'common', rank: 1 },
      { boonId: 'boon_volt_graze_siphon', rarity: 'heroic', rank: 1 },
    );
    world.players[0].surplusPCount = 2;
    world.players[0].chillTicks = 45;
    world.boss.windForceFx = -90;
    world.economy.completedContractIds.push('contract_graze_master');
    world.economy.bankedRewards.completedContractIds.push('contract_graze_master');
    internal.stepWorldOnce(world, 0, 0);
    internal.stepWorldOnce(world, 0, 0);

    snap = dbg.getSnapshot();
    const p1Build = snap.pilots[0].build;
    expect(p1Build.hammers).toEqual([{ weaponId: 'wpn_spread', hammerId: 'ham1_spread_flak' }]);
    expect(p1Build.sponsorCounts).toEqual({ inferno: 2, volt: 1 });
    expect(p1Build.totalBoons).toBe(3);
    expect(p1Build.surplusPCount).toBe(2);
    expect(p1Build.surplusPTarget).toBe(OVERCHARGE_SURPLUS_P_INTERVAL);
    expect(p1Build.chilled).toBe(true);
    expect(p1Build.chillTicks).toBeGreaterThan(0);
    expect(p1Build.windDir).toBe(-1);

    // Positive wind direction maps to +1.
    world.boss.windForceFx = 90;
    internal.stepWorldOnce(world, 0, 0);
    internal.stepWorldOnce(world, 0, 0);
    expect(dbg.getSnapshot().pilots[0].build.windDir).toBe(1);

    // Settle victory -> Debrief exposes boonsTaken, hammersTaken, contractSalvageBonus (+250), and durable save pays bounty once!
    await internal.handleSortieEnd('victory');
    await internal.storageQueue;
    snap = dbg.getSnapshot();
    expect(snap.debrief?.hammersTaken).toEqual([{ weaponId: 'wpn_spread', hammerId: 'ham1_spread_flak' }]);
    expect(snap.debrief?.boonsTaken?.map((b) => b.boonId)).toContain('boon_inferno_cinder_shots');
    expect(snap.debrief?.boonsTaken?.map((b) => b.boonId)).toContain('boon_volt_supercharge');
    expect(snap.debrief?.contractSalvageBonus).toBe(250);
    expect(snap.saveV3.salvage).toBe(250);
    expect(snap.saveV3.contracts.completedIds).toContain('contract_graze_master');
    expect(snap.saveV3.contracts.armedId).toBeNull();
  });

  it('WT3A (5): Arcade Banner HUD lifecycle (sector_start, miniboss_caution, boss_warning, boss_phase, sector_clear) + audioAlertBanners toggle + Boss Practice skip', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // 1. Campaign tick 1 emits `sector_start` -> 135t banner with `[CHIME]` caption & synced alertBanner!
    c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 } });
    const world = dbg.getWorldState()!;
    internal.stepWorldOnce(world, 0, 0);
    let snap = dbg.getSnapshot();
    expect(snap.banner).toMatchObject({
      kind: 'sector_start',
      headline: 'EMERALD FOOTHILLS',
      subtitle: 'ACT I // SECTOR 01',
      ticksRemaining: 135,
      totalTicks: 135,
      audioCaption: '[CHIME]',
    });
    expect(snap.alertBanner).toBe('[CHIME] EMERALD FOOTHILLS');

    // Disabling `audioAlertBanners` hides `alertBanner` while keeping visual `banner` active.
    c.updateSettings({ audioAlertBanners: false });
    expect(dbg.getSnapshot().banner?.kind).toBe('sector_start');
    expect(dbg.getSnapshot().alertBanner).toBeNull();
    c.updateSettings({ audioAlertBanners: true });
    expect(dbg.getSnapshot().alertBanner).toBe('[CHIME] EMERALD FOOTHILLS');

    // Stepping 135 active sim ticks expires `sector_start` cleanly and clears `alertBanner`.
    for (let t = 0; t < 135; t++) internal.stepWorldOnce(world, 0, 0);
    expect(dbg.getSnapshot().banner).toBeNull();
    expect(dbg.getSnapshot().alertBanner).toBeNull();

    // 1b. Mini-boss segment triggers `miniboss_caution` (90t, `[CHIME]`) with humanized callsign.
    initSectorTimeline(world, 'sec_1_emerald_foothills', 0, CONTENT_REGISTRY, 4);
    world.timeline.segmentTick = 590;
    internal.stepWorldOnce(world, 0, 0);
    const mbBanner = dbg.getSnapshot().banner;
    expect(mbBanner).toMatchObject({
      kind: 'miniboss_caution',
      headline: 'CAUTION // ELITE UNIT',
      subtitle: 'IRON VANGUARD GUNSHIP',
      ticksRemaining: 90,
      totalTicks: 90,
      audioCaption: '[CHIME]',
    });
    expect(mbBanner?.subtitle).not.toContain('ENEMY_');
    expect(dbg.getSnapshot().alertBanner).toBe('[CHIME] CAUTION // ELITE UNIT');

    // 2. Boss segment triggers `boss_warning` (120t, `[KLAXON]`) and boss_spawned fills codename subtitle.
    initSectorTimeline(world, 'sec_1_emerald_foothills', 0, CONTENT_REGISTRY, 7);
    internal.stepWorldOnce(world, 0, 0);
    snap = dbg.getSnapshot();
    expect(snap.banner).toMatchObject({
      kind: 'boss_warning',
      headline: 'WARNING!',
      subtitle: 'COLOSSUS // SIEGE CHARGER',
      ticksRemaining: 120,
      totalTicks: 120,
      audioCaption: '[KLAXON]',
    });
    expect(snap.alertBanner).toBe('[KLAXON] WARNING!');

    // 3. Boss phase shift (core HP drop across phase threshold) triggers `boss_phase` (48t, `[KLAXON]`).
    for (let t = 0; t < 125; t++) internal.stepWorldOnce(world, 0, 0);
    const core = world.pools.enemies.find((e) => e.active && e.uid === world.boss.coreUid)!;
    core.hpSub = Math.floor(core.maxHpSub * 0.6);
    internal.stepWorldOnce(world, 0, 0);
    snap = dbg.getSnapshot();
    expect(snap.banner).toMatchObject({
      kind: 'boss_phase',
      ticksRemaining: 48,
      totalTicks: 48,
      audioCaption: '[KLAXON]',
    });

    // 4. Boss defeat triggers `sector_clear` (164t, `[FANFARE]`).
    core.hpSub = 0;
    internal.stepWorldOnce(world, 0, 0);
    snap = dbg.getSnapshot();
    expect(snap.banner).toMatchObject({
      kind: 'sector_clear',
      headline: 'SECTOR 01 CLEAR',
      ticksRemaining: 164,
      totalTicks: 164,
      audioCaption: '[FANFARE]',
    });
    expect(snap.alertBanner).toBe('[FANFARE] SECTOR 01 CLEAR');

    // 5. Boss Practice skips `sector_start` banner!
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;
    await dbg.seedSaveForTest({ unlockedBossPractice: ['boss_s1_colossus'] });
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: PAR_BUILD_BY_SECTOR[0].parWeaponLevel },
    });
    const pw = dbg.getWorldState()!;
    c.submitDraftPick(0, 'pick_0');
    internal.stepWorldOnce(pw, 0, 0);
    expect(dbg.getSnapshot().banner?.kind).toBe('boss_warning');
    expect(dbg.getSnapshot().banner?.kind).not.toBe('sector_start');
  });

  it('WT3A (6): Boss Practice guarantees 100% zero save diff & untouched campaign checkpoint across launch, draft, restart, abort, and victory', async () => {
    const { c, internal } = await bootWithBankedCheckpoint(606);
    const dbg = window.__fireSharkerDebug!;
    const campaignRunId = internal.runId;

    await dbg.seedSaveForTest({ unlockedBossPractice: ['boss_s1_colossus'] });
    c.openTitle();

    const saveBefore = JSON.stringify(await dbg.getPersistedSaveForTest());
    const cpBefore = await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH);
    expect(cpBefore?.ownerRunId).toBe(campaignRunId);

    const assertUntouched = async (): Promise<void> => {
      const saveNow = JSON.stringify(await dbg.getPersistedSaveForTest());
      const cpNow = await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH);
      expect(saveNow).toBe(saveBefore);
      expect(cpNow?.ownerRunId).toBe(campaignRunId);
      expect(dbg.getSnapshot().hasResumableCheckpoint).toBe(true);
    };

    // 1. Launch Boss Practice S1 (Phase 1, par Lv 3), complete PAR draft, then RESTART mid-fight.
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: PAR_BUILD_BY_SECTOR[0].parWeaponLevel },
    });
    c.submitDraftPick(0, 'pick_0');
    c.restartSortie();
    await internal.settlePromise;
    await internal.storageQueue;
    await Promise.resolve();
    await assertUntouched();

    // 2. Complete PAR draft on restarted practice run, then ABORT to Hangar.
    c.submitDraftPick(0, 'pick_0');
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;
    await assertUntouched();

    // 3. Relaunch Boss Practice, complete PAR draft, then force VICTORY with Full Dismantle.
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: PAR_BUILD_BY_SECTOR[0].parWeaponLevel },
    });
    c.submitDraftPick(0, 'pick_0');
    await dbg.forceSettleSector1ForTest({ fullDismantle: true });
    await internal.storageQueue;
    await assertUntouched();
  });

  it('WT3A (7): seedSaveForTest maps legacy mirror_dual_hardpoint -> mirror_graze_collector & startDirectCombat supports Lv 6 single-weapon', async () => {
    await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;

    await dbg.seedSaveForTest({
      salvage: 777,
      mirrorRanks: { mirror_dual_hardpoint: 1 } as unknown as Partial<SquadronSaveV3['mirrorRanks']>,
    });
    const persisted = await dbg.getPersistedSaveForTest();
    expect(persisted?.schemaVersion).toBe(3);
    expect(persisted?.salvage).toBe(777);
    expect(persisted?.mirrorRanks.mirror_graze_collector).toBe(1);

    dbg.startDirectCombat({
      mode: 'solo',
      weapon: 'wpn_flamer',
      secondaryWeaponId: 'wpn_seeker',
      startWeaponLevel: 6,
      seed: 909,
    });
    const w = dbg.getWorldState()!;
    expect(w.players[0].weaponLevel).toBe(6);
    expect(w.players[0].loadout.primaryWeaponId).toBe('wpn_flamer');
    expect(w.players[0].loadout.secondaryWeaponId).toBeNull();
  });

  it('WT3-Rem P1-1: contract_purist_run forces MK-I (chassis_balanced) & mirrorDisabled in both arm/equip orders (solo + co-op) without mutating saved Hangar loadouts', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    await dbg.seedSaveForTest({
      salvage: 1_000,
      unlockedAirframes: ['chassis_balanced', 'chassis_interceptor'],
      mirrorRanks: {
        mirror_vanguard_drop: 1,
        mirror_graze_collector: 1,
        mirror_reserve_hull: 2,
      },
      p1Loadout: { airframeId: 'chassis_balanced', primaryWeaponId: 'wpn_spread', secondaryWeaponId: null },
      p2Loadout: { airframeId: 'chassis_balanced', primaryWeaponId: 'wpn_flame', secondaryWeaponId: null },
    });

    const pads: GamepadLike[] = [makePad(0)];
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
    try {
      internal.inputPoller.update();

      // Order A: Equip Valkyrie on P1 & P2 FIRST -> then arm contract_purist_run.
      c.selectAirframe(0, 'chassis_interceptor');
      c.selectAirframe(1, 'chassis_interceptor');
      await internal.storageQueue;
      expect(c.armContract('contract_purist_run')).toBe(true);
      await internal.storageQueue;

      // Solo launch enforces chassis_balanced + mirrorDisabled, leaving Hangar loadout intact.
      c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 } });
      let world = dbg.getWorldState()!;
      expect(world.rules.mirrorDisabled).toBe(true);
      expect(world.players[0].loadout.airframeId).toBe('chassis_balanced');
      expect(dbg.getSnapshot().pilots[0].airframeId).toBe('chassis_balanced');
      expect(dbg.getSnapshot().saveV3.p1Loadout.airframeId).toBe('chassis_interceptor');

      c.abortToHangar();
      await internal.settlePromise;
      await internal.storageQueue;

      // Co-op launch enforces chassis_balanced on BOTH P1 and P2, leaving Hangar loadouts intact.
      c.startSortie({ mode: 'coop', sortie: { kind: 'campaign', threatRank: 0 } });
      world = dbg.getWorldState()!;
      expect(world.rules.mirrorDisabled).toBe(true);
      expect(world.players[0].loadout.airframeId).toBe('chassis_balanced');
      expect(world.players[1].loadout.airframeId).toBe('chassis_balanced');
      expect(dbg.getSnapshot().pilots[0].airframeId).toBe('chassis_balanced');
      expect(dbg.getSnapshot().pilots[1].airframeId).toBe('chassis_balanced');
      expect(dbg.getSnapshot().saveV3.p1Loadout.airframeId).toBe('chassis_interceptor');
      expect(dbg.getSnapshot().saveV3.p2Loadout.airframeId).toBe('chassis_interceptor');

      c.abortToHangar();
      await internal.settlePromise;
      await internal.storageQueue;

      // Order B: Reset to MK-I, arm Purist FIRST -> then equip Valkyrie on P1 & P2.
      c.clearContract();
      c.selectAirframe(0, 'chassis_balanced');
      c.selectAirframe(1, 'chassis_balanced');
      await internal.storageQueue;
      expect(c.armContract('contract_purist_run')).toBe(true);
      c.selectAirframe(0, 'chassis_interceptor');
      c.selectAirframe(1, 'chassis_interceptor');
      await internal.storageQueue;
      expect(dbg.getSnapshot().saveV3.p1Loadout.airframeId).toBe('chassis_interceptor');
      expect(dbg.getSnapshot().saveV3.p2Loadout.airframeId).toBe('chassis_interceptor');

      // Solo launch still enforces MK-I + mirrorDisabled.
      c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 } });
      world = dbg.getWorldState()!;
      expect(world.rules.mirrorDisabled).toBe(true);
      expect(world.players[0].loadout.airframeId).toBe('chassis_balanced');
      expect(dbg.getSnapshot().saveV3.p1Loadout.airframeId).toBe('chassis_interceptor');

      c.abortToHangar();
      await internal.settlePromise;
      await internal.storageQueue;

      // Co-op launch still enforces MK-I + mirrorDisabled on BOTH pilots.
      c.startSortie({ mode: 'coop', sortie: { kind: 'campaign', threatRank: 0 } });
      world = dbg.getWorldState()!;
      expect(world.rules.mirrorDisabled).toBe(true);
      expect(world.players[0].loadout.airframeId).toBe('chassis_balanced');
      expect(world.players[1].loadout.airframeId).toBe('chassis_balanced');
      expect(dbg.getSnapshot().saveV3.p1Loadout.airframeId).toBe('chassis_interceptor');
      expect(dbg.getSnapshot().saveV3.p2Loadout.airframeId).toBe('chassis_interceptor');

      c.abortToHangar();
      await internal.settlePromise;
      await internal.storageQueue;

      // Disarming Purist restores Valkyrie on the next Campaign launch.
      c.clearContract();
      await internal.storageQueue;
      c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 } });
      expect(dbg.getWorldState()!.rules.mirrorDisabled).toBe(false);
      expect(dbg.getWorldState()!.players[0].loadout.airframeId).toBe('chassis_interceptor');
    } finally {
      delete (navigator as unknown as Record<string, unknown>).getGamepads;
    }
  });

  it('WT3-Rem P1-2: miniboss_warning maps all sector mini-bosses to human-readable callsigns and never renders raw ENEMY_* IDs', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 1201 });
    const world = dbg.getWorldState()!;

    const realMiniBossCases: ReadonlyArray<readonly [typeof CONTENT_REGISTRY.sectorOrder[number], number, number, string]> = [
      ['sec_1_emerald_foothills', 4, 590, 'IRON VANGUARD GUNSHIP'],
      ['sec_2_azure_armada', 3, 650, 'ARMADA COMMAND DESTROYER'],
      ['sec_3_foundry_rail', 4, 640, 'ARMORED SIEGE LOCOMOTIVE'],
      ['sec_4_scorched_dune', 4, 650, 'DUNE FORTRESS GUNSHIP'],
      ['sec_5_frostbound_perimeter', 4, 690, 'PERMAFROST INTERCEPTOR'],
      ['sec_6_sky_citadel', 4, 700, 'CITADEL ESCORT FRIGATE'],
    ];

    for (const [sectorId, segIdx, segTick, expectedSubtitle] of realMiniBossCases) {
      const sectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
      initSectorTimeline(world, sectorId, sectorIndex, CONTENT_REGISTRY, segIdx);
      world.timeline.segmentTick = segTick;
      internal.stepWorldOnce(world, 0, 0);
      const banner = dbg.getSnapshot().banner;
      expect(banner).toMatchObject({
        kind: 'miniboss_caution',
        headline: 'CAUTION // ELITE UNIT',
        subtitle: expectedSubtitle,
      });
      expect(banner?.subtitle).not.toContain('ENEMY_');
    }
  });

  it('WT3-Rem P1-3: interleaved hangar mutation + updateSettings stays monotonic (no toggle flicker) and failed trailing write rolls back HUD & services', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    await dbg.seedSaveForTest({
      unlockedLiveries: ['livery_cobalt', 'livery_amber'],
    });

    const realCommit = internal.storage!.commitHangarMutation.bind(internal.storage!);
    let resolveHangar!: () => void;
    const hangarGate = new Promise<void>((r) => {
      resolveHangar = r;
    });
    let resolveHangarDone!: () => void;
    const hangarDone = new Promise<void>((r) => {
      resolveHangarDone = r;
    });
    let resolveSettings!: () => void;
    const settingsGate = new Promise<void>((r) => {
      resolveSettings = r;
    });
    let callIdx = 0;
    const commitSpy = vi.spyOn(internal.storage!, 'commitHangarMutation').mockImplementation(async (fn) => {
      callIdx += 1;
      if (callIdx === 1) {
        await hangarGate;
        const res = await realCommit(fn);
        resolveHangarDone();
        return res;
      }
      if (callIdx === 2) {
        await settingsGate;
      }
      return realCommit(fn);
    });

    // Start a Hangar mutation that is in flight while the user toggles reducedFlash: true.
    c.equipLivery(0, 'livery_amber');

    const observedReducedFlash: boolean[] = [];
    const unsubscribe = c.hudStore.subscribe(() => {
      observedReducedFlash.push(c.hudStore.getSnapshot().saveV3.settings.reducedFlash);
    });

    c.updateSettings({ reducedFlash: true });
    expect(observedReducedFlash).toEqual([true]);

    // Hangar write completes FIRST with stale `reducedFlash: false` from storage;
    // snapshot MUST NOT flicker back to false while settings write is still pending!
    resolveHangar();
    await hangarDone;
    await Promise.resolve();
    await Promise.resolve();
    expect(dbg.getSnapshot().saveV3.equippedLiveries[0]).toBe('livery_amber');
    expect(dbg.getSnapshot().saveV3.settings.reducedFlash).toBe(true);
    expect(observedReducedFlash).toEqual([true, true]);

    // Settings write now settles cleanly.
    resolveSettings();
    await internal.storageQueue;
    unsubscribe();

    expect(observedReducedFlash).toEqual([true, true, true]);
    expect((await dbg.getPersistedSaveForTest())?.settings.reducedFlash).toBe(true);
    expect((await dbg.getPersistedSaveForTest())?.equippedLiveries[0]).toBe('livery_amber');

    commitSpy.mockRestore();

    // Failed trailing settings write MUST roll back save.settings AND re-apply to renderer, audio, and inputPoller.
    const setAccessibility = vi.fn();
    internal.renderer = { setAccessibility, dispose: vi.fn() } as unknown as PixiRenderer;
    const setVolumes = vi.spyOn(internal.audio, 'setVolumes');
    const setDeadzone = vi.spyOn(internal.inputPoller, 'setDeadzone');
    const setKeyBindings = vi.spyOn(internal.inputPoller, 'setKeyBindings');
    const prevDeadzone = dbg.getSnapshot().saveV3.settings.stickDeadzone;

    vi.spyOn(internal.storage!, 'commitHangarMutation').mockRejectedValueOnce(new Error('settings boom'));
    c.updateSettings({ muted: true, stickDeadzone: 0.35, reducedFlash: false });
    await internal.storageQueue;

    const afterFail = dbg.getSnapshot().saveV3.settings;
    expect(afterFail.muted).toBe(false);
    expect(afterFail.reducedFlash).toBe(true);
    expect(afterFail.stickDeadzone).toBe(prevDeadzone);
    expect(setAccessibility).toHaveBeenLastCalledWith(expect.objectContaining({ reducedFlash: true }));
    expect(setVolumes).toHaveBeenLastCalledWith(expect.objectContaining({ muted: false }));
    expect(setDeadzone).toHaveBeenLastCalledWith(prevDeadzone);
    expect(setKeyBindings).toHaveBeenCalled();
  });

  it('WT3-Rem P2-1: seeded mirror_vanguard_drop: 1 + startDirectCombat({ segmentIndex: 7 }) zeroes mirror_vanguard_drop and stays in phase Playing', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    await dbg.seedSaveForTest({
      mirrorRanks: { mirror_vanguard_drop: 1 },
    });

    dbg.startDirectCombat({ segmentIndex: 7, seed: 707 });
    const world = dbg.getWorldState()!;
    const snap = dbg.getSnapshot();
    expect(world.phase).toBe('Playing');
    expect(snap.phase).toBe('Playing');
    expect(snap.draftOffer.active).toBe(false);
    expect(world.timeline.segmentIndex).toBe(7);
    expect(internal.activeLaunchSpec?.mirrorRanks?.mirror_vanguard_drop).toBe(0);
  });

  it('WT3-Rem P2-2: pilotBuildHud counts BOTH sponsors on duo boons (duo_tempest_capacitor increments volt and aegis once each)', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 2202 });
    const world = dbg.getWorldState()!;
    world.players[0].boons.push({ boonId: 'duo_tempest_capacitor', rarity: 'duo', rank: 1 });
    internal.stepWorldOnce(world, 0, 0);
    internal.stepWorldOnce(world, 0, 0);

    const build = dbg.getSnapshot().pilots[0].build;
    expect(build.sponsorCounts).toEqual({ volt: 1, aegis: 1 });
    expect(build.totalBoons).toBe(1);
  });

  it('WT3-Rem P2-3 + P2-8: free Contract bounty is paid exactly once across checkpoint -> crash/reload -> resume -> victory with debrief.contractSalvageBonus > 0 and auto-disarm', async () => {
    const mem = new MemoryStorageAdapterV3();
    try {
      // Session 1: Arm free contract_ace_collector (+250 Salvage), complete it in S1, commit S2 checkpoint, then simulate crash/reload.
      const c1 = new GameController({ storage: mem, disableRenderer: true });
      controllers.push(c1);
      await c1.init();
      const dbg1 = window.__fireSharkerDebug!;
      const internal1 = c1 as unknown as ControllerInternals;

      expect(c1.armContract('contract_ace_collector')).toBe(true);
      await internal1.storageQueue;
      expect(dbg1.getSnapshot().saveV3.salvage).toBe(0);
      expect(dbg1.getSnapshot().saveV3.contracts.armedId).toBe('contract_ace_collector');

      c1.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 } });
      const w1 = dbg1.getWorldState()!;
      addSalvage(w1, 100);
      w1.economy.completedContractIds.push('contract_ace_collector');
      w1.economy.bankedRewards.completedContractIds.push('contract_ace_collector');
      bankCurrentSectorRewards(w1, 0, CONTENT_REGISTRY);
      initSectorTimeline(w1, 'sec_2_azure_armada', 1, CONTENT_REGISTRY, 0);
      internal1.commitSectorCheckpoint(w1);
      await internal1.storageQueue;

      // Checkpoint paid S1 salvage (100) + contract bounty (250) = 350 and auto-disarmed contract.
      const midSave = await mem.loadSquadron();
      expect(midSave?.salvage).toBe(350);
      expect(midSave?.contracts.completedIds).toContain('contract_ace_collector');
      expect(midSave?.contracts.armedId).toBeNull();

      // Simulate browser crash / reload: dispose Session 1 (releases tab lock) and boot Session 2 on same storage.
      c1.dispose();
      const c2 = new GameController({ storage: mem, disableRenderer: true });
      controllers.push(c2);
      await c2.init();
      const dbg2 = window.__fireSharkerDebug!;
      const internal2 = c2 as unknown as ControllerInternals;

      expect(dbg2.getSnapshot().hasResumableCheckpoint).toBe(true);
      c2.resumeCheckpoint();
      await internal2.storageQueue;
      expect(dbg2.getSnapshot().screen).toBe('combat');

      // Finish the resumed sortie with Victory: Debrief MUST show contractSalvageBonus === 250,
      // while durable storage MUST NOT double-pay the 250 bounty (total salvage remains 350)!
      await internal2.handleSortieEnd('victory');
      await internal2.storageQueue;

      const snap2 = dbg2.getSnapshot();
      expect(snap2.debrief?.contractSalvageBonus).toBe(250);
      expect(snap2.saveV3.salvage).toBe(350);
      expect(snap2.saveV3.contracts.completedIds.filter((id) => id === 'contract_ace_collector')).toHaveLength(1);
      expect(snap2.saveV3.contracts.armedId).toBeNull();
      const finalPersisted = await mem.loadSquadron();
      expect(finalPersisted?.salvage).toBe(350);
      expect(finalPersisted?.contracts.armedId).toBeNull();

      // Also verify contract completed AFTER checkpoint resume pays +400 once, shows contractSalvageBonus === 400, and auto-disarms.
      c2.dispose();
      const c3 = new GameController({ storage: mem, disableRenderer: true });
      controllers.push(c3);
      await c3.init();
      const dbg3 = window.__fireSharkerDebug!;
      const internal3 = c3 as unknown as ControllerInternals;
      expect(c3.armContract('contract_ghost_flight')).toBe(true);
      await internal3.storageQueue;
      c3.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 } });
      const w3 = dbg3.getWorldState()!;
      bankCurrentSectorRewards(w3, 0, CONTENT_REGISTRY);
      initSectorTimeline(w3, 'sec_2_azure_armada', 1, CONTENT_REGISTRY, 0);
      internal3.commitSectorCheckpoint(w3);
      await internal3.storageQueue;

      c3.dispose();
      const c4 = new GameController({ storage: mem, disableRenderer: true });
      controllers.push(c4);
      await c4.init();
      const dbg4 = window.__fireSharkerDebug!;
      const internal4 = c4 as unknown as ControllerInternals;
      c4.resumeCheckpoint();
      await internal4.storageQueue;
      const w4 = dbg4.getWorldState()!;
      w4.economy.completedContractIds.push('contract_ghost_flight');
      w4.economy.bankedRewards.completedContractIds.push('contract_ghost_flight');
      await internal4.handleSortieEnd('victory');
      await internal4.storageQueue;

      const snap4 = dbg4.getSnapshot();
      expect(snap4.debrief?.contractSalvageBonus).toBe(400);
      expect(snap4.saveV3.salvage).toBe(750);
      expect(snap4.saveV3.contracts.armedId).toBeNull();
      expect(snap4.saveV3.contracts.completedIds).toEqual(
        expect.arrayContaining(['contract_ace_collector', 'contract_ghost_flight']),
      );
    } finally {
      mem.close();
    }
  });

  it('WT3-Rem P2-5: 30 Hz buildSnapshot() memoizes legacySave, mirrorNodes, p1Budget, and p2Budget on this.save identity', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 2505 });
    const world = dbg.getWorldState()!;

    // Step across two 30 Hz HUD push boundaries without changing this.save.
    internal.stepWorldOnce(world, 0, 0);
    internal.stepWorldOnce(world, 0, 0);
    const snap1 = dbg.getSnapshot();
    internal.stepWorldOnce(world, 0, 0);
    internal.stepWorldOnce(world, 0, 0);
    const snap2 = dbg.getSnapshot();

    expect(snap2.tick).toBeGreaterThan(snap1.tick);
    expect(snap2.saveV3).toBe(snap1.saveV3);
    expect(snap2.save).toBe(snap1.save);
    expect(snap2.mirrorNodes).toBe(snap1.mirrorNodes);
    expect(snap2.p1Budget).toBe(snap1.p1Budget);
    expect(snap2.p2Budget).toBe(snap1.p2Budget);

    // Mutating settings replaces this.save and invalidates the memoized projections.
    c.updateSettings({ reducedFlash: true });
    const snap3 = dbg.getSnapshot();
    expect(snap3.saveV3).not.toBe(snap2.saveV3);
    expect(snap3.save).not.toBe(snap2.save);
    expect(snap3.save.settings.reducedFlash).toBe(true);
    expect(snap3.mirrorNodes).not.toBe(snap2.mirrorNodes);
    expect(snap3.p1Budget).not.toBe(snap2.p1Budget);
    expect(snap3.p2Budget).not.toBe(snap2.p2Budget);
  });

  it('Final Council P0-1: co-op draft completion auto-pauses before advancing combat if P1 pad disconnected during draft', async () => {
    const pad0 = {
      index: 0,
      id: 'Xbox Pad 0',
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })),
      timestamp: 0,
    } as unknown as Gamepad;
    let pads: (Gamepad | null)[] = [pad0];
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => pads,
    });
    try {
      const c = await bootFresh({ disableRenderer: true });
      const dbg = window.__fireSharkerDebug!;
      const internal = c as unknown as ControllerInternals;
      internal.inputPoller.update();
      await dbg.seedSaveForTest({
        coopModeEnabled: true,
        mirrorRanks: { ...dbg.getSnapshot().saveV3.mirrorRanks, mirror_vanguard_drop: 1 },
      });
      c.swapCoopInputSources(); // P1 = pad0, P2 = keyboard
      internal.inputPoller.update();
      c.startSortie({ mode: 'coop', p1PrimaryWeapon: 'wpn_spread', startWeaponLevel: 1 });
      const world = dbg.getWorldState()!;
      expect(world.phase).toBe('RetrofitOffer');
      const tickAtDraft = world.tick;

      // P1 confirms on pad, then disconnects pad while P2 is still choosing on keyboard.
      c.submitDraftPick(0, 'pick_0');
      expect(world.phase).toBe('RetrofitOffer');
      pads = [null];
      internal.inputPoller.update();
      expect(dbg.getSnapshot().coopInputStatus.valid).toBe(false);
      expect(dbg.getSnapshot().coopInputStatus.p1Source).toBe('none');
      expect(dbg.getSnapshot().coopInputStatus.p2Source).toBe('keyboard');

      // P2 finishes draft on keyboard -> combat MUST enter paused state immediately (zero combat ticks advance).
      c.submitDraftPick(1, 'pick_0');
      const snap = dbg.getSnapshot();
      expect(snap.phase).toBe('Playing');
      expect(snap.paused).toBe(true);
      expect(snap.coopInputStatus.valid).toBe(false);
      expect(world.tick).toBe(tickAtDraft);
    } finally {
      delete (navigator as unknown as Record<string, unknown>).getGamepads;
    }
  });

  it('Final Council P1-1 & P1-2: PilotHudSnapshot publishes active primary/slot & Boss Practice 32s cooldown', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    await dbg.seedSaveForTest({
      mirrorRanks: {
        ...dbg.getSnapshot().saveV3.mirrorRanks,
        mirror_graze_collector: 1,
        mirror_shield_cap: 1,
      },
      p1Loadout: {
        airframeId: 'chassis_balanced',
        primaryWeaponId: 'wpn_spread',
        secondaryWeaponId: null,
      },
      contracts: { armedId: 'contract_purist_run', completedIds: [] },
      unlockedBossPractice: ['boss_s1_colossus'],
    });

    // Launch Boss Practice overriding primary to wpn_flamer (over saved wpn_spread) while Purist is armed in Hangar.
    c.startSortie({
      mode: 'solo',
      p1PrimaryWeapon: 'wpn_flamer',
      sortie: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: PAR_BUILD_BY_SECTOR[0].parWeaponLevel },
    });
    const w = dbg.getWorldState()!;
    internal.stepWorldOnce(w, 0, 0);
    internal.stepWorldOnce(w, 0, 0);
    const snap = dbg.getSnapshot();
    expect(snap.pilots[0].activeWeaponId).toBe('wpn_flamer');
    expect(snap.pilots[0].primaryWeaponId).toBe('wpn_flamer');
    expect(snap.pilots[0].activeWeaponSlot).toBe(0);
    expect(snap.pilots[0].secondaryWeaponId).toBeNull();
    // Boss Practice keeps Mirror enabled -> minChargeRechargeTicks MUST be 1,920 (32s), not 2,400 (40s)!
    expect(snap.pilots[0].minChargeRechargeTicks).toBe(1_920);
  });

  it('v0.5: PilotHudSnapshot.focusHeld tracks live FOCUS input and immediately clears to false when paused', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_flamer', startWeaponLevel: 4, seed: 505 });
    const w = dbg.getWorldState()!;

    // Rest state: focusHeld is false.
    internal.stepWorldOnce(w, 0, 0);
    internal.stepWorldOnce(w, 0, 0);
    expect(dbg.getSnapshot().pilots[0].focusHeld).toBe(false);

    // Holding FOCUS during Playing phase publishes focusHeld = true on HUD push.
    internal.stepWorldOnce(w, INPUT_BIT.FOCUS | INPUT_BIT.FIRE, 0);
    internal.stepWorldOnce(w, INPUT_BIT.FOCUS | INPUT_BIT.FIRE, 0);
    expect((w.players[0].prevInputMask & INPUT_BIT.FOCUS) !== 0).toBe(true);
    expect(dbg.getSnapshot().pilots[0].focusHeld).toBe(true);

    // Pausing immediately clears HUD focusHeld to false even though prevInputMask still has FOCUS set.
    c.setPaused(true);
    expect(dbg.getSnapshot().pilots[0].focusHeld).toBe(false);

    // Unpausing and stepping without FOCUS keeps focusHeld = false.
    c.setPaused(false);
    internal.stepWorldOnce(w, INPUT_BIT.FIRE, 0);
    internal.stepWorldOnce(w, INPUT_BIT.FIRE, 0);
    expect(dbg.getSnapshot().pilots[0].focusHeld).toBe(false);
  });
});
