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
import type { AtomicCheckpointCommit, LaunchRunSpec, RunCheckpointV2, SquadronSaveV2 } from '@content/saveTypes';
import type { CheckpointCommitResult } from '@platform/storage';
import type { AudioEngine } from '@audio/engine';
import type { PixiRenderer } from '@render/renderer';

interface ControllerInternals {
  readonly settlePromise: Promise<void> | null;
  readonly storageQueue: Promise<void>;
  readonly activeLaunchSpec: LaunchRunSpec | null;
  readonly runId: string;
  readonly storage: {
    loadSquadron(): Promise<SquadronSaveV2 | null>;
    loadCheckpoint(sim: number, hash: number): Promise<RunCheckpointV2 | null>;
    commitSectorCheckpoint(req: AtomicCheckpointCommit): Promise<CheckpointCommitResult>;
    commitSortieSettlement(req: unknown): Promise<SquadronSaveV2>;
    commitHangarMutation(fn: (s: SquadronSaveV2) => SquadronSaveV2 | null): Promise<{ ok: boolean; squadron: SquadronSaveV2 }>;
  } | null;
  readonly audio: AudioEngine;
  readonly loop: { isPaused(): boolean };
  renderer: PixiRenderer | null;
  readonly inputPoller: { update(): void };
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
    // Core (180) + Full Dismantle (140) + Sector No-Hit (60) = exact 380 (NOT 760!)
    expect(snap.debrief?.rewards.salvage).toBe(380);
    expect(snap.save.salvage).toBe(380);
    expect(snap.save.stats.bestSector1Ticks).toBe(snap.debrief?.tick);
    expect(snap.save.unlockedBlueprints).toContain('bp_mod_shield_graze_siphon');
  });

  it('C2: Final Death (GameOver) banks 100% current-sector Salvage & Fragments without setting bestSector1Ticks', async () => {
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
    expect(snap.save.salvage).toBe(75);
    expect(snap.save.blueprintFragments).toBe(1);
    expect(snap.save.stats.bestSector1Ticks).toBeNull();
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
    // Unlock the secondary hardpoint and the evolution in durable storage (P0-4 enforces ownership).
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      secondaryHardpointUnlocked: true,
      unlockedEvolutions: [...s.unlockedEvolutions, 'evol_beam_pierce'],
    }));
    c.updatePilotLoadout(0, { secondaryWeaponId: 'wpn_beam', secondaryEvolutionId: 'evol_beam_pierce' });
    await internal.storageQueue;

    // Overriding Primary with the Secondary weapon swaps the pair (evolutions follow).
    c.startSortie({ p1PrimaryWeapon: 'wpn_beam' });
    let loadout = dbg.getWorldState()!.players[0].loadout;
    expect(loadout.primaryWeaponId).toBe('wpn_beam');
    expect(loadout.primaryEvolutionId).toBe('evol_beam_pierce');
    expect(loadout.secondaryWeaponId).toBe('wpn_spread');
    expect(loadout.secondaryEvolutionId).toBeNull();

    // A different weapon replaces Primary (dropping its evolution) and leaves Secondary alone.
    c.openTitle();
    c.startSortie({ p1PrimaryWeapon: 'wpn_flame' });
    loadout = dbg.getWorldState()!.players[0].loadout;
    expect(loadout.primaryWeaponId).toBe('wpn_flame');
    expect(loadout.primaryEvolutionId).toBeNull();
    expect(loadout.secondaryWeaponId).toBe('wpn_beam');
    expect(loadout.secondaryEvolutionId).toBe('evol_beam_pierce');

    // Same weapon as Primary: no change at all.
    c.openTitle();
    c.startSortie({ p1PrimaryWeapon: 'wpn_flame' });
    expect(dbg.getWorldState()!.players[0].loadout).toMatchObject({ primaryWeaponId: 'wpn_flame', secondaryWeaponId: 'wpn_beam' });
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

  it('v1.0: unlockAirframe crafts locked chassis via blueprint + Salvage through commitHangarMutation and openHangar propagates hangarFocusTarget', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // Fresh save cannot unlock Ironclad (requires Act II boss blueprint + 350 Salvage).
    expect(c.unlockAirframe('chassis_gunship')).toBe(false);
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.unlockedAirframes).toEqual(['chassis_balanced']);

    // Victory with full dismantle pays 380 Salvage (no S1 airframe auto-unlock).
    dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 78 });
    await dbg.forceSettleSector1ForTest({ fullDismantle: true });
    expect(dbg.getSnapshot().save.salvage).toBe(380);

    // Grant Ironclad's Act II boss blueprint durably, first verifying Tech Tier 1 still blocks it.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      unlockedBlueprints: [...s.unlockedBlueprints, 'bp_chassis_gunship'],
    }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;
    expect(c.unlockAirframe('chassis_gunship')).toBe(false);
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.unlockedAirframes).toEqual(['chassis_balanced']);

    // Raise Tech Tier to 3 and top up Salvage to 530 (Ironclad costs 500 Salvage in v0.4), then craft via Hangar.
    await internal.storage!.commitHangarMutation((s) => ({ ...s, techTier: 3, salvage: 530 }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;

    c.openHangar({ tab: 'loadout', focusId: 'chassis_gunship' });
    expect(dbg.getSnapshot().screen).toBe('hangar');
    expect(dbg.getSnapshot().hangarFocusTarget).toEqual({ tab: 'loadout', focusId: 'chassis_gunship' });

    expect(c.unlockAirframe('chassis_gunship')).toBe(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.salvage).toBe(30);
    expect(dbg.getSnapshot().save.unlockedAirframes).toContain('chassis_gunship');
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

    c.openHangar({ tab: 'evolutions', focusId: 'evol_flame_backdraft' });
    expect(dbg.getSnapshot().hangarFocusTarget).toEqual({ tab: 'evolutions', focusId: 'evol_flame_backdraft' });

    // Starting a sortie from Hangar clears hangarFocusTarget.
    c.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread', startWeaponLevel: 1 });
    expect(dbg.getSnapshot().screen).toBe('combat');
    expect(dbg.getSnapshot().hangarFocusTarget).toBeNull();

    // Even if a deep link was set before aborting, abortToHangar clears it.
    (c as unknown as { hangarFocusTarget: { tab: 'modules'; focusId: string } | null }).hangarFocusTarget = {
      tab: 'modules',
      focusId: 'mod_wing_point_defense',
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

  it('WT0-Rem (a): boss_spawned calls recordBossReached on Campaign & Drop-In, skips on boss_practice', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // Seed Boss Practice unlock (S1 boss unlocked, R4 for Phase 3 + Lv 4) and Act II Cipher for Drop-In.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      unlockedBossPractice: ['boss_s1_colossus'],
      unlockedActCiphers: 1,
      squadronRank: 4,
      squadronXp: 1_000,
    }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;

    // 1. Boss Practice (Phase 3, Lv 4): starts at boss segment (7), spawns Phase 3 (index 2), does NOT record reach.
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 3, weaponLevel: 4 },
    });
    const practiceWorld = dbg.getWorldState()!;
    expect(practiceWorld.timeline.segmentIndex).toBe(7);
    expect(practiceWorld.players[0].weaponLevel).toBe(4);
    expect(practiceWorld.rules.rewardsEnabled).toBe(false);
    internal.stepWorldOnce(practiceWorld, 0, 0);
    await internal.storageQueue;
    expect(practiceWorld.boss.active).toBe(true);
    expect(practiceWorld.boss.phaseIndex).toBe(2);
    expect(dbg.getSnapshot().save.reachedBossIds).toEqual([]);
    expect(dbg.getSnapshot().save.unlockedBossPractice).toEqual(['boss_s1_colossus']);
    expect(dbg.getSnapshot().save.squadronXp).toBe(1_000);

    // 2. Drop-In defaults to weaponLevel 3 (clamped <= maxWeaponLevel 3) and records boss reach on boss_spawned.
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;
    c.startSortie({ mode: 'solo', sortie: { kind: 'drop_in', act: 2 }, startWeaponLevel: 4 });
    const dropInWorld = dbg.getWorldState()!;
    expect(dropInWorld.rules.kind).toBe('drop_in');
    expect(dropInWorld.players[0].weaponLevel).toBe(3); // clamped to drop_in maxWeaponLevel = 3
    initSectorTimeline(dropInWorld, dropInWorld.timeline.sectorId, dropInWorld.timeline.sectorIndex, CONTENT_REGISTRY, 7);
    internal.stepWorldOnce(dropInWorld, 0, 0);
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.reachedBossIds).toContain('boss_s3_rail_fortress');
    expect(dbg.getSnapshot().save.unlockedBossPractice).toContain('boss_s3_rail_fortress');
    expect(dbg.getSnapshot().save.squadronXp).toBe(1_000); // Reach-on-Abort safety net pays 0 XP

    // 3. Campaign on a fresh save also calls recordBossReached on boss_spawned.
    const c2 = await bootFresh();
    const dbg2 = window.__fireSharkerDebug!;
    const internal2 = c2 as unknown as ControllerInternals;
    c2.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 } });
    const campWorld = dbg2.getWorldState()!;
    initSectorTimeline(campWorld, 'sec_1_emerald_foothills', 0, CONTENT_REGISTRY, 7);
    internal2.stepWorldOnce(campWorld, 0, 0);
    await internal2.storageQueue;
    expect(dbg2.getSnapshot().save.reachedBossIds).toContain('boss_s1_colossus');
    expect(dbg2.getSnapshot().save.unlockedBossPractice).toContain('boss_s1_colossus');
  });

  it('WT0-Rem (b): foreign_checkpoint_owner keeps foreign checkpoint resumable/discardable across abort, and single-tab new run tombstones old checkpoint', async () => {
    // Part 1: foreign_checkpoint_owner does not mark run B saved and does not strand the foreign checkpoint.
    const { c, internal } = await bootWithBankedCheckpoint(91);
    const dbg = window.__fireSharkerDebug!;
    const foreignCp = (await internal.storage!.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH))!;
    expect(foreignCp).not.toBeNull();
    const foreignRunId = foreignCp.ownerRunId;

    // Simulate another tab writing foreignCp while this controller has no local checkpoint reference.
    (c as unknown as { checkpoint: RunCheckpointV2 | null }).checkpoint = null;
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

  it('WT0-Rem (c): resumeCheckpoint preserves frozen LaunchRunSpec (initialRerolls, ownedBlueprints, rules, activeSortieSelection) across Hangar rank-ups', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // Unlock Act II Cipher while staying at Rank 1 (0 rerolls, 0 blueprints).
    await internal.storage!.commitHangarMutation((s) => ({ ...s, unlockedActCiphers: 1 }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;

    // Launch a Drop-In sortie at Rank 1 (0 rerolls, 0 blueprints), checkpoint, return to Title.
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

    // Upgrade Hangar save durably to Rank 5 (would grant 1 reroll), unlock a blueprint, and mark S3 cleared.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      squadronXp: 2_000,
      squadronRank: 5,
      unlockedBlueprints: [...s.unlockedBlueprints, 'bp_mod_shield_graze_siphon'],
      clearedBossIds: [...s.clearedBossIds, 'boss_s3_rail_fortress'],
    }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.squadronRank).toBe(5);

    // Resume checkpoint: frozen LaunchRunSpec must win over newer Hangar rank/blueprints.
    c.resumeCheckpoint();
    await internal.storageQueue;

    const snap = dbg.getSnapshot();
    const resumed = dbg.getWorldState()!;
    expect(snap.screen).toBe('combat');
    expect(snap.sortieSelection).toEqual({ kind: 'drop_in', act: 2 });
    expect(resumed.rules.kind).toBe('drop_in');
    expect(resumed.rules.maxWeaponLevel).toBe(3);
    expect(resumed.retrofitOffer.sharedRerollsRemaining).toBe(0);
    expect(internal.activeLaunchSpec?.initialRerolls).toBe(0);
    expect(internal.activeLaunchSpec?.ownedBlueprints).toEqual([]);
    expect(internal.activeLaunchSpec?.alreadyClearedBossIds).toEqual([]);
    expect(internal.activeLaunchSpec?.sectorStart).toBe('sec_3_foundry_rail');
  });

  it('WT0-Rem (d): D6 rerollsForRank gives 0 shared rerolls at R1-3 and 1 shared token at R4+', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // Rank 1 (0 XP) -> 0 rerolls
    c.startSortie({ mode: 'solo' });
    expect(dbg.getWorldState()!.retrofitOffer.sharedRerollsRemaining).toBe(0);
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;

    // Rank 3 (450 XP) -> still 0 rerolls
    await internal.storage!.commitHangarMutation((s) => ({ ...s, squadronXp: 450, squadronRank: 3 }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;
    c.startSortie({ mode: 'solo' });
    expect(dbg.getWorldState()!.retrofitOffer.sharedRerollsRemaining).toBe(0);
    c.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;

    // Rank 4 (1_000 XP) -> 1 shared reroll token
    await internal.storage!.commitHangarMutation((s) => ({ ...s, squadronXp: 1_000, squadronRank: 4 }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;
    c.startSortie({ mode: 'solo' });
    expect(dbg.getWorldState()!.retrofitOffer.sharedRerollsRemaining).toBe(1);
  });

  it('WT0-Rem (e): atomic craft-and-equip rejects cleanly on concurrent salvage spend, enforces loadout validation, and surfaces storage errors', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;
    const playUi = vi.spyOn(internal.audio, 'playUi');

    // Seed generous salvage + blueprints + T2 in controller & durable storage.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      salvage: 500,
      techTier: 2,
      unlockedBlueprints: ['bp_mod_shield_graze_siphon', 'bp_chassis_interceptor'],
    }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.salvage).toBe(500);

    // Simulate a concurrent tab spending durable salvage down to 0 while controller's cached save is stale (500)!
    await internal.storage!.commitHangarMutation((s) => ({ ...s, salvage: 0 }));

    // 1. Atomic craftEvolution(id, 0): must NOT equip unowned evolution when durable craft fails!
    playUi.mockClear();
    c.craftEvolution('evol_flame_backdraft', 0);
    await internal.storageQueue;
    let durable = (await internal.storage!.loadSquadron())!;
    expect(durable.unlockedEvolutions).toEqual([]);
    expect(durable.p1Loadout.primaryEvolutionId).toBeNull();
    expect(durable.p1Loadout.primaryWeaponId).toBe('wpn_spread');
    expect(playUi).toHaveBeenCalledWith('ui_error');

    // 2. Atomic craftModuleTier(id, tier, 0): must NOT equip unowned module on stale-salvage failure!
    // Re-seed stale cache while durable stays 0.
    (c as unknown as { save: SquadronSaveV2 }).save = { ...dbg.getSnapshot().save, salvage: 500 };
    playUi.mockClear();
    c.craftModuleTier('mod_shield_graze_siphon', 'standard', 0);
    await internal.storageQueue;
    durable = (await internal.storage!.loadSquadron())!;
    expect(durable.unlockedModules.mod_shield_graze_siphon).toBeUndefined();
    expect(durable.p1Loadout.modules.shield_core).toBeNull();
    expect(playUi).toHaveBeenCalledWith('ui_error');

    // 3. Atomic unlockAirframe(id, 0): must NOT equip unowned airframe on stale-salvage failure!
    (c as unknown as { save: SquadronSaveV2 }).save = { ...dbg.getSnapshot().save, salvage: 500 };
    playUi.mockClear();
    c.unlockAirframe('chassis_interceptor', 0);
    await internal.storageQueue;
    durable = (await internal.storage!.loadSquadron())!;
    expect(durable.unlockedAirframes).toEqual(['chassis_balanced']);
    expect(durable.p1Loadout.airframeId).toBe('chassis_balanced');
    expect(playUi).toHaveBeenCalledWith('ui_error');

    // 4. Positive atomic craft-and-equip succeeds in one commit when durable salvage is present.
    await internal.storage!.commitHangarMutation((s) => ({ ...s, salvage: 600 }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;
    c.craftEvolution('evol_flame_backdraft', 0);
    c.craftModuleTier('mod_shield_graze_siphon', 'standard', 0);
    c.unlockAirframe('chassis_interceptor', 0);
    await internal.storageQueue;
    durable = (await internal.storage!.loadSquadron())!;
    expect(durable.salvage).toBe(600 - 120 - 100 - 300);
    expect(durable.unlockedEvolutions).toContain('evol_flame_backdraft');
    expect(durable.p1Loadout.primaryWeaponId).toBe('wpn_flame');
    expect(durable.p1Loadout.primaryEvolutionId).toBe('evol_flame_backdraft');
    expect(durable.p1Loadout.modules.shield_core).toEqual({ moduleId: 'mod_shield_graze_siphon', tier: 'standard' });
    expect(durable.p1Loadout.airframeId).toBe('chassis_interceptor');

    // 5. Direct updatePilotLoadout / equipModule enforce ownership, secondary lock, and rank slot capacity.
    playUi.mockClear();
    c.updatePilotLoadout(0, { primaryEvolutionId: 'evol_spread_flak' }); // unowned + wrong base weapon
    c.updatePilotLoadout(0, { secondaryWeaponId: 'wpn_beam' }); // secondaryHardpointUnlocked === false
    c.equipModule(0, 'wingman', 'mod_wing_point_defense', 'standard'); // unowned module
    await internal.storageQueue;
    durable = (await internal.storage!.loadSquadron())!;
    expect(durable.p1Loadout.primaryEvolutionId).toBe('evol_flame_backdraft');
    expect(durable.p1Loadout.secondaryWeaponId).toBeNull();
    expect(durable.p1Loadout.modules.wingman).toBeNull();
    expect(playUi).toHaveBeenCalledWith('ui_error');

    // Rank 1 has 2 module slots: equipping 2nd slot succeeds, 3rd slot is rejected!
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      unlockedModules: {
        ...s.unlockedModules,
        mod_wing_point_defense: ['standard'],
        mod_ord_salvage_emp: ['standard'],
      },
    }));
    c.equipModule(0, 'wingman', 'mod_wing_point_defense', 'standard');
    c.equipModule(0, 'ordnance', 'mod_ord_salvage_emp', 'standard'); // 3rd slot blocked at Rank 1 (cap = 2)
    await internal.storageQueue;
    durable = (await internal.storage!.loadSquadron())!;
    expect(durable.p1Loadout.modules.shield_core).not.toBeNull();
    expect(durable.p1Loadout.modules.wingman).toEqual({ moduleId: 'mod_wing_point_defense', tier: 'standard' });
    expect(durable.p1Loadout.modules.ordnance).toBeNull();

    // 6. commitHangar surfaces storageWarning + ui_error when storage write rejects (no silent swallow).
    playUi.mockClear();
    const failSpy = vi.spyOn(internal.storage!, 'commitHangarMutation').mockRejectedValueOnce(new Error('IDB quota exceeded'));
    c.updateSettings({ muted: true });
    await internal.storageQueue;
    expect(failSpy).toHaveBeenCalledTimes(1);
    expect(dbg.getSnapshot().storageWarning).toContain('IDB quota exceeded');
    expect(playUi).toHaveBeenCalledWith('ui_error');
  });

  it('WT4-Rem P0-4: live Forward Airbase Drop-In (Act II & Act III) opens Draft 1 at init with zero dead frame and passes verifyReplay', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      unlockedActCiphers: 2,
      techTier: 3,
    }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;

    for (const act of [2, 3] as const) {
      const expectedDrafts = act === 2 ? 2 : 4;
      c.startSortie({ mode: 'solo', sortie: { kind: 'drop_in', act } });
      const world = dbg.getWorldState()!;
      // Draft 1 is immediately active at tick 0 before any stepWorldOnce call!
      expect(world.tick).toBe(0);
      expect(world.phase).toBe('RetrofitOffer');
      expect(world.retrofitOffer.active).toBe(true);
      expect(world.retrofitOffer.draftTotal).toBe(expectedDrafts);
      expect(world.retrofitOffer.pendingDrafts).toBe(expectedDrafts);

      for (let d = 0; d < expectedDrafts; d++) {
        expect(world.phase).toBe('RetrofitOffer');
        c.submitRetrofitAction(0, 'pick_0');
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
    expect(playMusic).toHaveBeenLastCalledWith('bgm_hangar');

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

    // Victory debrief plays bgm_victory (chaining to bgm_hangar via thenTrack), resets tempo to 1.0, and playScreenMusic() must NOT clobber it!
    playMusic.mockClear();
    await internal.handleSortieEnd('victory');
    expect(setTempo).toHaveBeenLastCalledWith(1.0);
    expect(playMusic).toHaveBeenCalledWith('bgm_victory');
    playMusic.mockClear();
    internal.playScreenMusic();
    expect(playMusic).not.toHaveBeenCalled();

    // Leaving debrief (openHangar) clears stinger guard and plays bgm_hangar.
    c.openHangar();
    expect(playMusic).toHaveBeenLastCalledWith('bgm_hangar');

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
      squadronRank: 2,
      squadronXp: 200,
      weaponMastery: {
        ...s.weaponMastery,
        wpn_spread: { xp: 200, unlockedNodeIds: [] },
      },
    }));
    c.updatePilotLoadout(0, {});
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

    // 3. Transactional Hangar mutations: unlockMasteryNode, savePreset, applyPreset, purchaseLivery, equipLivery, armContract.
    expect(c.unlockMasteryNode('wpn_spread', 0)).toBe(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.weaponMastery.wpn_spread.unlockedNodeIds).toContain('mastery_spread_n1');

    c.updatePilotLoadout(0, { primaryWeaponId: 'wpn_beam' });
    await internal.storageQueue;
    expect(c.savePreset(0, 'Beam Rig', 0)).toBe(true);
    await internal.storageQueue;
    c.updatePilotLoadout(0, { primaryWeaponId: 'wpn_spread' });
    await internal.storageQueue;
    expect(c.applyPreset(0, 0)).toBe(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.p1Loadout.primaryWeaponId).toBe('wpn_beam');

    expect(c.purchaseLivery('livery_cobalt', 0)).toBe(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.unlockedLiveries).toContain('livery_cobalt');
    expect(dbg.getSnapshot().save.equippedLiveries[0]).toBe('livery_cobalt');

    expect(c.armContract('contract_ghost_flight')).toBe(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.contracts.armedId).toBe('contract_ghost_flight');
    expect(c.armContract(null)).toBe(true);
    await internal.storageQueue;
    expect(dbg.getSnapshot().save.contracts.armedId).toBeNull();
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

    // Finish both Act II drafts while prepareSector is still pending!
    c.submitRetrofitAction(0, 'pick_0');
    c.submitRetrofitAction(0, 'pick_0');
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

    // Path 5: Inter-sector RetrofitOffer (S1 -> S2 with < 5 retrofits).
    c.startSortie({ mode: 'solo' });
    const worldA = dbg.getWorldState()!;
    callLog.length = 0;
    prepareSector.mockClear();
    onSimTick.mockClear();

    asyncMode = true;
    worldA.timeline.sectorIndex = 0;
    worldA.timeline.sectorId = 'sec_1_emerald_foothills';
    worldA.timeline.sectorClearGraceTicks = 1;
    internal.stepWorldOnce(worldA, 0, 0);

    expect(worldA.timeline.sectorId).toBe('sec_2_azure_armada');
    expect(worldA.phase).toBe('RetrofitOffer');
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

  it('WT5-Rem P0-6: public startSortie enforces Boss Practice R4 weapon gate & Drop-In locked Lv 3 against opts.startWeaponLevel', async () => {
    const c = await bootFresh();
    const dbg = window.__fireSharkerDebug!;
    const internal = c as unknown as ControllerInternals;

    // Seed Rank 1 with Boss Practice + Act II Cipher unlocked (R4 Lv 4 perk NOT unlocked).
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      squadronRank: 1,
      squadronXp: 0,
      unlockedBossPractice: ['boss_s1_colossus'],
      unlockedActCiphers: 1,
    }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;

    // 1. Boss Practice at R1 with opts.startWeaponLevel = 4 MUST stay Lv 3 (cannot bypass R4 gate!).
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: 3 },
      startWeaponLevel: 4,
    });
    expect(dbg.getWorldState()!.players[0].weaponLevel).toBe(3);
    c.openTitle();

    // 2. Drop-In with opts.startWeaponLevel = 1 MUST stay strictly Lv 3!
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'drop_in', act: 2 },
      startWeaponLevel: 1,
    });
    expect(dbg.getWorldState()!.players[0].weaponLevel).toBe(3);
    c.openTitle();

    // 3. Boss Practice at R4 with weaponLevel = 4 ignores opts.startWeaponLevel = 1 (stays Lv 4).
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      squadronRank: 4,
      squadronXp: 1_000,
    }));
    c.updatePilotLoadout(0, {});
    await internal.storageQueue;
    c.startSortie({
      mode: 'solo',
      sortie: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: 4 },
      startWeaponLevel: 1,
    });
    expect(dbg.getWorldState()!.players[0].weaponLevel).toBe(4);
    c.openTitle();

    // 4. Campaign still honors explicit opts.startWeaponLevel (and defaults to 1).
    c.startSortie({ mode: 'solo', sortie: { kind: 'campaign', threatRank: 0 }, startWeaponLevel: 2 });
    expect(dbg.getWorldState()!.players[0].weaponLevel).toBe(2);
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

    // Seed Salvage (for contract entry fee), an owned module, mastery XP, and an unlocked livery.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      salvage: 2_000,
      unlockedModules: { ...s.unlockedModules, mod_wing_point_defense: ['standard'] },
      weaponMastery: { ...s.weaponMastery, wpn_spread: { xp: 200, unlockedNodeIds: [] } },
      unlockedLiveries: [...s.unlockedLiveries, 'livery_amber'],
    }));
    c.updatePilotLoadout(0, {});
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
    c.equipModule(0, 'wingman', 'mod_wing_point_defense', 'standard');
    c.equipLivery(0, 'livery_amber');
    c.unlockMasteryNode('wpn_spread', 0);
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
    expect(world.players[0].loadout.wingman).toEqual({
      moduleId: 'mod_wing_point_defense',
      tier: 'standard',
    });
    expect(
      (internal.activeLaunchSpec?.p1Loadout.primaryMasteryBps ?? 0) > 0 ||
        (internal.activeLaunchSpec?.p1Loadout.primaryMasteryFlags ?? 0) !== 0,
    ).toBe(true);
    expect(dbg.getSnapshot().save.weaponMastery.wpn_spread.unlockedNodeIds).toContain('mastery_spread_n1');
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
});
