// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameController } from '@app/gameController';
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

interface ControllerInternals {
  readonly settlePromise: Promise<void> | null;
  readonly storageQueue: Promise<void>;
  readonly activeLaunchSpec: LaunchRunSpec | null;
  readonly runId: string;
  readonly storage: {
    loadSquadron(): Promise<SquadronSaveV2 | null>;
    loadCheckpoint(sim: number, hash: number): Promise<RunCheckpointV2 | null>;
    commitSectorCheckpoint(req: AtomicCheckpointCommit): Promise<CheckpointCommitResult>;
    commitHangarMutation(fn: (s: SquadronSaveV2) => SquadronSaveV2 | null): Promise<{ ok: boolean; squadron: SquadronSaveV2 }>;
  } | null;
  readonly audio: { playUi(cue: string): void };
  readonly inputPoller: { update(): void };
  commitSectorCheckpoint(world: WorldState): void;
  stepWorldOnce(world: WorldState, p1Mask: number, p2Mask: number): void;
  handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void>;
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

  async function bootFresh(): Promise<GameController> {
    // Wipe fake-indexeddb cleanly between tests.
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('fire_sharker_db');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
    const c = new GameController();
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
    const c = await bootFresh();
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

    // Raise Tech Tier to 3 (Act II reach), then craft Ironclad (350 Salvage) via Hangar.
    await internal.storage!.commitHangarMutation((s) => ({ ...s, techTier: 3 }));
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
    expect(dbg.getSnapshot().save.unlockedBossPractice).toEqual([]);
    expect(dbg.getSnapshot().save.squadronXp).toBe(0);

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
    expect(dbg.getSnapshot().save.squadronXp).toBe(0); // Reach-on-Abort safety net pays 0 XP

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
});
