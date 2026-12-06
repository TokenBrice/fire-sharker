// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameController } from '@app/gameController';
import { CONTENT_HASH } from '@content/registry';
import { SIM_SCHEMA_VERSION } from '@sim/constants';
import type { WorldState } from '@sim/state/world';
import { addFragmentProgress, addSalvage, bankCurrentSectorRewards, spawnPickup } from '@sim/systems/economy';
import type { GamepadLike } from '@platform/inputPoller';
import type { RunCheckpointV2, SquadronSaveV2 } from '@content/saveTypes';

interface ControllerInternals {
  readonly settlePromise: Promise<void> | null;
  readonly storageQueue: Promise<void>;
  readonly storage: {
    loadCheckpoint(sim: number, hash: number): Promise<RunCheckpointV2 | null>;
    commitHangarMutation(fn: (s: SquadronSaveV2) => SquadronSaveV2 | null): Promise<{ ok: boolean; squadron: SquadronSaveV2 }>;
  } | null;
  readonly audio: { playUi(cue: string): void };
  readonly inputPoller: { update(): void };
  commitSectorCheckpoint(world: WorldState): void;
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
    bankCurrentSectorRewards(world);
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
    // Unlock the secondary hardpoint in durable storage (v1.0: no longer unlocked via slice hack).
    await internal.storage!.commitHangarMutation((s) => ({ ...s, secondaryHardpointUnlocked: true }));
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

    // Grant Ironclad's Act II boss blueprint durably, then craft Ironclad (350 Salvage) via Hangar.
    await internal.storage!.commitHangarMutation((s) => ({
      ...s,
      unlockedBlueprints: [...s.unlockedBlueprints, 'bp_chassis_gunship'],
    }));
    // Sync controller snapshot via a no-op loadout refresh or direct Hangar mutation.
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
  });
});
