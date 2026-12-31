// @vitest-environment jsdom
/**
 * Fire Sharker v0.7 — `GameController` regression suite over `ProfileSaveV4` + `RunCheckpointV4`
 * (one weapon-bound aircraft per pilot, Score as the only currency, Refit Bay instead of Retrofits).
 *
 * Covers: settlement → profile (Victory / Game Over / Abort / Boss Practice zero-diff), the V4 checkpoint
 * lifecycle (abort / discard / restart / foreign owner / resume / tombstone), launch gates (Threat, Drop-In,
 * Boss Practice), Doctrine Kits / Arcade Pure / My Last Build, boss reach recording, the Refit Bay
 * (`submitDraftCommand`), multi-tab checkpoint lease, storage failure + close-flush, renderer gating,
 * host window wiring, OST routing, banners, replay verification and the HUD pilot snapshot.
 * ZERO Hangar / Salvage / Livery / Contract / Mirror / Airframe assertions.
 */
import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDebugWriteAllowed, mountDebugBridge, type DebugHost } from '@app/debugBridge';
import { GameController, type GameControllerOptions } from '@app/gameController';
import * as rendererLoader from '@app/rendererLoader';
import type { BossHudSnapshot } from '@app/hudStore';
import type { HostWindowAdapter } from '@platform/hostWindow';
import { DOCTRINE_KITS } from '@content/doctrineKits';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { MIN_CHARGE_RECHARGE_TICKS_V4, SYSTEM_MODULE_ORDER, isModuleEligibleForPlane, moduleMaskOf, type SystemModuleId } from '@content/systemModules';
import { PROFILE_SAVE_SCHEMA_VERSION, RETIRED_LEGACY_CHECKPOINT_NOTICE_V4 } from '@content/saveTypes';
import type { DraftAction, LaunchRunSpecV4, RunCheckpointV4 } from '@content/v07SimTypes';
import { resolveSectorDef, type CampaignSectorId, type WeaponId } from '@content/types';
import { SECTOR_CLEAR_GRACE_TICKS, SIM_SCHEMA_VERSION, SYS_FLAG, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import { MAX_REPLAY_TICKS, decodeReplayJson } from '@sim/replay';
import { addScore } from '@sim/systems/economy';
import { isBossCoreUid, spawnBoss } from '@sim/systems/boss';
import { openSectorRefitOffer } from '@sim/systems/progression';
import { initSectorTimeline, spawnLeadIn } from '@sim/systems/timeline';
import { INPUT_BIT, computeStateHash, campaignSectorIndexOf, type WorldState } from '@sim/state/world';
import type { GamepadLike } from '@platform/inputPoller';
import { IndexedDBStorageV4, MemoryStorageAdapterV4, NewerBuildDetectedError, RunLeaseConflictError, PROFILE_DB_NAME, PROFILE_STORE_NAME, PROFILE_V4_KEY, RUN_CHECKPOINT_KEY } from '@platform/storageV4';
import type { AudioEngine } from '@audio/engine';
import type { PixiRenderer } from '@render/renderer';
import { CombatOverlays } from '@ui/overlays/CombatOverlays';

interface ControllerInternals {
  readonly display: {
    raiseSectorLoadError(error: unknown): void;
    finishSectorPrewarm(id: string): void;
    probeStaleDeploy(): Promise<void>;
  };
  setScopedStorageWarning(scope: string, message: string): void;
  paused: boolean;
  maxMedalChainBps: number;
  sectorClears: { sectorId: CampaignSectorId; ticks: number }[];
  lastReplay: { inputs: number[] } | null;
  flushPendingStorage(): Promise<void>;
  readonly settlePromise: Promise<void> | null;
  readonly queuedWrites: Promise<void>;
  readonly profileWriteQueue: Promise<void>;
  readonly activeLaunchSpec: LaunchRunSpecV4 | null;
  checkpoint: RunCheckpointV4 | null;
  readonly runId: string;
  readonly storage: MemoryStorageAdapterV4 | null;
  readonly pendingFailedSettlements: ReadonlyMap<string, unknown>;
  readonly lostLeaseRunId: string | null;
  readonly audio: AudioEngine;
  readonly loop: { advanceFrame(ms: number): void; isPaused(): boolean; setPaused(p: boolean): void };
  readonly inputPoller: { update(): void; setDeadzone(v: number): void; setKeyBindings(b: unknown): void };
  renderer: PixiRenderer | null;
  readonly preparedSectorId: string | null;
  readonly preparingSector: boolean;
  commitSectorCheckpoint(world: WorldState): void;
  stepWorldOnce(world: WorldState, p1Mask: number, p2Mask: number): void;
  bossHud(world: WorldState | null): BossHudSnapshot;
  handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void>;
  playScreenMusic(): void;
}

function internalsOf(c: GameController): ControllerInternals {
  // Keep live reads across launch, resume and return to the Flight Deck.
  type Services = Pick<ControllerInternals,
    'audio' | 'loop' | 'inputPoller' | 'commitSectorCheckpoint' | 'stepWorldOnce' | 'handleSortieEnd' | 'playScreenMusic'
  >;
  const host = c as unknown as Services & {
    readonly run: Pick<ControllerInternals, 'runId' | 'paused' | 'maxMedalChainBps' | 'sectorClears' | 'lastReplay'> & {
      readonly lastLaunch: { spec: LaunchRunSpecV4 } | null;
    };
    readonly saves: Pick<ControllerInternals,
      'queuedWrites' | 'profileWriteQueue' | 'settlePromise' | 'checkpoint' | 'storage' | 'pendingFailedSettlements' |
      'lostLeaseRunId' | 'flushPendingStorage' | 'setScopedStorageWarning'
    >;
    readonly display: ControllerInternals['display'] & Pick<ControllerInternals, 'renderer' | 'preparingSector' | 'preparedSectorId'>;
    readonly projection: Pick<ControllerInternals, 'bossHud'>;
  };
  const { saves } = host;
  return {
    audio: host.audio,
    display: host.display,
    setScopedStorageWarning: (scope, message) => saves.setScopedStorageWarning(scope, message),
    get paused() { return host.run.paused; },
    set paused(value) { host.run.paused = value; },
    get runId() { return host.run.runId; },
    get checkpoint() { return saves.checkpoint; },
    get queuedWrites() { return saves.queuedWrites; },
    get profileWriteQueue() { return saves.profileWriteQueue; },
    get settlePromise() { return saves.settlePromise; },
    commitSectorCheckpoint: world => host.commitSectorCheckpoint(world),
    stepWorldOnce: (world, p1, p2) => host.stepWorldOnce(world, p1, p2),
    handleSortieEnd: outcome => host.handleSortieEnd(outcome),
    loop: host.loop,
    inputPoller: host.inputPoller,
    playScreenMusic: () => host.playScreenMusic(),
    get maxMedalChainBps() { return host.run.maxMedalChainBps; },
    set maxMedalChainBps(value) { host.run.maxMedalChainBps = value; },
    get sectorClears() { return host.run.sectorClears; },
    set sectorClears(value) { host.run.sectorClears = value; },
    get lastReplay() { return host.run.lastReplay; },
    get activeLaunchSpec() { return host.run.lastLaunch?.spec ?? null; },
    get storage() { return saves.storage; },
    get pendingFailedSettlements() { return saves.pendingFailedSettlements; },
    get lostLeaseRunId() { return saves.lostLeaseRunId; },
    set checkpoint(value) { saves.checkpoint = value; },
    flushPendingStorage: () => saves.flushPendingStorage(),
    get renderer() { return host.display.renderer; },
    set renderer(value) { host.display.renderer = value; },
    get preparedSectorId() { return host.display.preparedSectorId; },
    get preparingSector() { return host.display.preparingSector; },
    bossHud: world => host.projection.bossHud(world),
  };
}

function makePad(index: number): GamepadLike {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  return { index, connected: true, buttons, axes: [0, 0] };
}

const dbg = () => window.__FIRE_SHARKER__!;

/**
 * v0.8 R1: the sector's mini-boss dispatches `spawnLeadIn` ticks before its authored `atTick` (sliding in from
 * off-screen), so a harness that jumps `segmentTick` straight to it must land on that dispatch tick.
 */
function miniBossDispatchTick(world: WorldState, sectorId: CampaignSectorId, segIdx: number): number {
  const seg = resolveSectorDef(CONTENT_REGISTRY, sectorId).segments[segIdx]!;
  const ev = 'events' in seg ? seg.events.find((e) => e.isMiniBoss === true && 'atTick' in e) : undefined;
  expect(ev, `${sectorId} seg ${segIdx} mini-boss`).toBeDefined();
  const atTick = ev && 'atTick' in ev ? ev.atTick : 0;
  return atTick - Math.min(spawnLeadIn(world, ev!, 0, CONTENT_REGISTRY), atTick);
}

/** v0.7 par build (weapon level / Overhaul bits / Modules) injected at a 0-based Core sector index. */
const parOf = (sectorIndex: number): { parWeaponLevel: number; parOverhaulCount: number; parModuleCount: number } => CONTENT_REGISTRY.draftSchedule.parBuildBySector[sectorIndex]!;

describe('GameController v0.7 regression suite (ProfileSaveV4 + RunCheckpointV4)', () => {
  const controllers: GameController[] = [];

  afterEach(() => {
    for (const c of controllers.splice(0)) c.dispose();
    vi.restoreAllMocks();
  });

  async function wipeDb(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(PROFILE_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error(`deleteDatabase(${PROFILE_DB_NAME}) blocked by an open connection`));
    });
  }

  async function bootFresh(options?: GameControllerOptions): Promise<GameController> {
    if (!(options?.storage instanceof MemoryStorageAdapterV4)) await wipeDb();
    return bootOverDb(options);
  }

  /** Boots WITHOUT wiping the database (a caller-owned IndexedDB adapter is already open over it). */
  async function bootOverDb(options?: GameControllerOptions): Promise<GameController> {
    const c = new GameController(options);
    controllers.push(c);
    await c.init();
    return c;
  }

  /**
   * In-memory store WITHOUT the private-browsing durability banner, so `storageWarning` reflects only
   * flow-specific errors (the fallback banner itself is covered by the storage V4 suite).
   */
  class QuietMemoryStorageV4 extends MemoryStorageAdapterV4 {
    override readonly durabilityWarning: string | null = null;
  }
  const memStorage = (): MemoryStorageAdapterV4 => new QuietMemoryStorageV4();

  /** Overwrites one record straight inside the live IndexedDB (behind the adapter's back). */
  async function seedRawRecord(key: string, raw: unknown): Promise<void> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(PROFILE_DB_NAME);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROFILE_STORE_NAME, 'readwrite');
      tx.objectStore(PROFILE_STORE_NAME).put(raw, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  const seedRawCheckpoint = (raw: unknown): Promise<void> => seedRawRecord(RUN_CHECKPOINT_KEY, raw);

  /** Flight Deck launch: awaits the in-flight profile commit a `setCampaignMode` / `selectWeapon` enqueued. */
  async function launch(c: GameController, opts: Parameters<GameController['startSortie']>[0]): Promise<WorldState> {
    const internal = internalsOf(c);
    c.actions.startSortie(opts);
    await internal.profileWriteQueue;
    await internal.queuedWrites;
    for (let i = 0; i < 20 && dbg().getWorldState() === null; i++) await Promise.resolve();
    const world = dbg().getWorldState();
    if (world === null) throw new Error('sortie did not launch');
    return world;
  }

  /** Direct combat, one recorded tick, then a durable V4 sector checkpoint (what a real sector hand-off writes). */
  async function bootWithBankedCheckpoint(options?: GameControllerOptions & { readonly seed?: number }): Promise<{ c: GameController; internal: ControllerInternals; world: WorldState }> {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage(), ...options });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: options?.seed ?? 46 });
    const world = dbg().getWorldState()!;
    addScore(world, 1_000, CONTENT_REGISTRY);
    internal.stepWorldOnce(world, 0, 0);
    internal.commitSectorCheckpoint(world);
    await internal.queuedWrites;
    expect(dbg().getSnapshot().hasCheckpoint).toBe(true);
    return { c, internal, world };
  }

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Settlement → ProfileSaveV4                                             */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('C2: Victory banks Score ONCE (no 2x double-credit) with the high score, Best Sector ticks, boss clear and dismantle on the profile', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 42 });
    const world = dbg().getWorldState()!;
    addScore(world, 2_500, CONTENT_REGISTRY);
    // Jump to the Sector 1 boss segment: the warning fires and Colossus spawns on the very next tick.
    initSectorTimeline(world, 'sec_1_emerald_foothills', 0, CONTENT_REGISTRY, 7);
    internal.stepWorldOnce(world, 0, 0);
    expect(world.boss.active).toBe(true);
    expect(world.boss.bossId).toBe('boss_s1_colossus');
    // Drop the core into its last phase so the staged tender parts unfold, then destroy every boss part at once
    // (full dismantle); S1 is the final sector, so the clear settles to Victory.
    world.boss.entryRemainingTicks = 0;
    for (const slot of world.pools.enemies) if (slot.active && isBossCoreUid(world.boss, slot.uid)) slot.hpSub = 1;
    for (let i = 0; i < 60 && world.boss.phaseIndex < 2; i++) internal.stepWorldOnce(world, 0, 0);
    expect(world.boss.phaseIndex).toBe(2);
    for (let i = 0; i < 60 && world.hitStopTicks > 0; i++) internal.stepWorldOnce(world, 0, 0);
    for (const slot of world.pools.enemies) {
      if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
    }
    internal.stepWorldOnce(world, 0, 0);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.fullDismantled).toBe(true);
    expect(c.hudStore.getSnapshot().banner?.kind).toBe('sector_clear');
    for (let i = 0; i < 400 && world.phase !== 'Victory'; i++) internal.stepWorldOnce(world, 0, 0);
    expect(world.phase).toBe('Victory');
    await internal.settlePromise;
    await internal.queuedWrites;

    const snap = dbg().getSnapshot();
    expect(snap.debrief?.outcome).toBe('victory');
    expect(snap.debrief?.bossFullDismantled).toBe(true);
    expect(snap.debrief?.fullDismantles).toBe(1);
    expect(snap.debrief?.rewardsBanked).toBe(true);
    expect(snap.debrief?.highScoreRank).toBe(1);
    expect(snap.debrief?.threatBadgesLit).toBe(0); // Sector 1 is not a Threat-badge boss
    expect(snap.debrief?.newThreatBadge).toBe(false);
    expect(snap.debrief?.builds[0]).toMatchObject({ pilot: 0, weaponId: 'wpn_spread', weaponLevel: 1, overhauls: [], modules: [] });

    const p = snap.profileV4;
    expect(p.schemaVersion).toBe(PROFILE_SAVE_SCHEMA_VERSION);
    expect(p.highScores).toHaveLength(1);
    expect(p.highScores[0]).toMatchObject({ score: snap.debrief!.score, sector: 1, weaponId: 'wpn_spread' });
    expect(p.stats.bestScoreSolo).toBe(snap.debrief!.score);
    expect(p.stats.totalSorties).toBe(1);
    expect(p.stats.totalFullDismantles).toBe(1);
    // The real `sector_cleared` event is what banks the Sector 1 clear time (HUD, stats and best table agree).
    expect(snap.debrief?.sectorClearTicks).toHaveLength(1);
    expect(snap.debrief?.sectorClearTicks[0]).toMatchObject({ sectorId: 'sec_1_emerald_foothills' });
    expect(p.stats.bestSector1Ticks).toBe(snap.debrief!.sectorClearTicks[0]?.ticks);
    expect(p.bestSectorTicks.sec_1_emerald_foothills).toBe(snap.debrief!.sectorClearTicks[0]?.ticks);
    expect(p.stats.bestSector1Ticks).toBeGreaterThan(0);
    expect(p.clearedBossIds).toEqual(['boss_s1_colossus']);
    expect(p.reachedBossIds).toEqual(['boss_s1_colossus']);
    expect(p.settledRunIds).toHaveLength(1);
    expect(p.maxThreatClearedByPlane.wpn_spread).toBe(0);
    expect(snap.debrief?.bestSectorTicks).toBe(p.bestSectorTicks.sec_1_emerald_foothills);
    for (const key of ['salvage', 'mirrorRanks', 'contracts', 'unlockedAirframes', 'weaponMastery']) expect(p).not.toHaveProperty(key);

    // Idempotent: re-settling the same runId never doubles anything, and the durable record matches the HUD.
    await internalsOf(c).handleSortieEnd('victory');
    expect(dbg().getSnapshot().profileV4).toEqual(p);
    expect(await dbg().getPersistedProfile()).toEqual(p);
    expect(await internalsOf(c).storage!.loadCheckpoint({ simSchemaVersion: SIM_SCHEMA_VERSION, contentHash: CONTENT_HASH })).toBeNull();
    // The recording exports, but the tampered run (segment jump + scripted kill) can never verify.
    expect(snap.debrief?.hasReplay).toBe(true);
    const json = c.exportReplayJson();
    expect(json).not.toBeNull();
    expect(dbg().runReplayJson(json!)).toMatchObject({ ok: false });
  });

  it.each([true, false])('forceSettleSector1ForTest({ fullDismantle: %s }) reports exactly that dismantle on the debrief', async (fullDismantle) => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_flame', startWeaponLevel: 1, seed: 42 });
    await dbg().forceSettleSector1ForTest({ fullDismantle });
    const { debrief } = c.hudStore.getSnapshot();
    expect(debrief).toMatchObject({ outcome: 'victory', bossFullDismantled: fullDismantle, fullDismantles: fullDismantle ? 1 : 0 });
  });

  it('C2: Final Death (GameOver) banks the current-sector Score without setting bestSector1Ticks', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_beam', startWeaponLevel: 1, seed: 43 });
    const world = dbg().getWorldState()!;
    addScore(world, 750, CONTENT_REGISTRY);
    for (const p of world.players) {
      p.lives = 0;
      p.status = p.active ? 'Eliminated' : p.status;
    }
    world.players[0].active = true;
    await internalsOf(c).handleSortieEnd('game_over');
    await internalsOf(c).queuedWrites;

    const snap = dbg().getSnapshot();
    expect(snap.debrief?.outcome).toBe('game_over');
    expect(snap.profileV4.highScores[0]).toMatchObject({ score: 750, sector: 1, weaponId: 'wpn_beam' });
    expect(snap.profileV4.stats.bestScoreSolo).toBe(750);
    expect(snap.profileV4.stats.bestSector1Ticks).toBeNull();
    expect(snap.profileV4.bestSectorTicks).toEqual({});
    expect(snap.profileV4.settledRunIds).toHaveLength(1);
    expect(snap.profileV4.lastP1Weapon).toBe('wpn_beam');
  });

  it('C2: Manual Abort banks the Score earned so far, returns to the Flight Deck and leaves bestSector1Ticks untouched', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 44 });
    addScore(dbg().getWorldState()!, 900, CONTENT_REGISTRY);
    c.actions.abortToFlightDeck();
    await internalsOf(c).settlePromise;
    await internalsOf(c).queuedWrites;

    const snap = dbg().getSnapshot();
    expect(snap.screen).toBe('title');
    expect(dbg().getWorldState()).toBeNull();
    expect(snap.hasCheckpoint).toBe(false);
    expect(snap.profileV4.highScores[0]?.score).toBe(900);
    expect(snap.profileV4.stats.totalSorties).toBe(1);
    expect(snap.profileV4.stats.bestSector1Ticks).toBeNull();
    expect(snap.profileV4.settledRunIds).toHaveLength(1);
    expect(await internalsOf(c).storage!.peekCheckpoint()).toBeNull();
  });

  it('Boss Practice (rewardsEnabled: false) produces ZERO profile diff and a NOT BANKED debrief', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    await dbg().setProfileV4({ reachedBossIds: ['boss_s1_colossus'] });
    const before = JSON.stringify(dbg().getProfileV4());
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 45, sectorId: 'sec_1_emerald_foothills' });
    const world = dbg().getWorldState()!;
    world.rules = { ...world.rules, runKind: 'boss_practice', practiceBossId: 'boss_s1_colossus', rewardsEnabled: false, maxSectorIndex: 0 };
    addScore(world, 5_000, CONTENT_REGISTRY);
    await internalsOf(c).handleSortieEnd('victory');
    await internalsOf(c).queuedWrites;
    const snap = dbg().getSnapshot();
    expect(snap.debrief).toMatchObject({ outcome: 'victory', runKind: 'boss_practice', rewardsBanked: false, highScoreRank: null, score: 5_000 });
    expect(JSON.stringify(snap.profileV4)).toBe(before);
    expect(JSON.stringify(await dbg().getPersistedProfile())).toBe(before);
  });

  it('Arcade Pure campaign runs still bank Score and never record a My Last Build snapshot (no Overhauls / Modules)', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_flamer', startWeaponLevel: 3, seed: 47, arcadePure: true });
    const world = dbg().getWorldState()!;
    expect(world.rules.arcadePure).toBe(true);
    expect(world.players[0].upgradeMask).toBe(0);
    expect(world.players[0].moduleRerollsRemaining).toBe(0);
    addScore(world, 3_000, CONTENT_REGISTRY);
    await internalsOf(c).handleSortieEnd('victory');
    await internalsOf(c).queuedWrites;
    const snap = dbg().getSnapshot();
    expect(snap.debrief?.arcadePure).toBe(true);
    expect(snap.profileV4.highScores[0]).toMatchObject({ score: 3_000, weaponId: 'wpn_flamer', sector: 1 });
    expect(snap.profileV4.practiceSnapshots).toEqual({});
  });

  it('a real Drop-In run records My Last Build per plane from the live build (overhauls + modules) and banks its Score', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    await dbg().setProfileV4({ clearedBossIds: ['boss_s2_dreadnought'] });
    const world = await launch(c, { mode: 'solo', runKind: 'drop_in', startSectorId: 'sec_3_foundry_rail', weapons: ['wpn_spread', null], doctrineKits: ['kit_spread_flak', null] });
    expect(world.players[0].upgradeMask).not.toBe(0);
    expect(world.players[0].modules.length).toBeGreaterThan(0);
    addScore(world, 4_000, CONTENT_REGISTRY);
    await internalsOf(c).handleSortieEnd('abort');
    await internalsOf(c).queuedWrites;
    const snap = dbg().getSnapshot();
    expect(snap.profileV4.practiceSnapshots.wpn_spread).toEqual({
      weaponId: 'wpn_spread',
      weaponLevel: world.players[0].weaponLevel,
      upgradeMask: world.players[0].upgradeMask,
      modules: [...world.players[0].modules],
    });
    expect(snap.profileV4.highScores[0]?.score).toBe(4_000);
    expect(snap.debrief?.rewardsBanked).toBe(true);
    expect(snap.debrief?.highScoreRank).toBe(1);
  });

  it('v0.7 DebriefSummarySnapshot populates kills, grazes, maxMedalChainBps, peakWeaponLevel, build summary and sector clear ticks from the live run', async () => {
    const c = await bootFresh({ disableRenderer: true });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_flamer', startWeaponLevel: 2, seed: 77 });
    const world = dbg().getWorldState()!;
    const internal = internalsOf(c);
    world.players[0].stats.kills = 12;
    world.players[0].stats.grazes = 34;
    world.economy.medalChainBps = 3_500;
    world.players[0].weaponLevel = 4;
    world.players[0].upgradeMask = 0b001;
    world.players[0].modules.push('sys_focus_tractor');
    internal.stepWorldOnce(world, 0, 0);
    await internal.handleSortieEnd('abort');
    const d = dbg().getSnapshot().debrief!;
    expect(d).toMatchObject({ kills: 12, grazes: 34, maxMedalChainBps: 3_500, peakWeaponLevel: 4, tick: 1, mode: 'solo', campaignMode: 'core' });
    expect(d.builds[0]).toEqual({ pilot: 0, weaponId: 'wpn_flamer', weaponLevel: 4, upgradeMask: 0b001, overhauls: ['wu_flamer_dragon_1'], modules: ['sys_focus_tractor'] });
    expect(d.sectorClearTicks).toEqual([]);
    expect(d.finalStateHash).toBeGreaterThan(0);
    expect(d.hasReplay).toBe(true);
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* RunCheckpointV4 lifecycle                                              */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('a sector hand-off persists a V4 checkpoint (launchSpec + inputLog + draftCommands) and publishes it on the HUD', async () => {
    const { c, internal, world } = await bootWithBankedCheckpoint({ seed: 48 });
    const stored = (await internal.storage!.peekCheckpoint())!;
    expect(stored.schemaVersion).toBe(4);
    expect(stored.simSchemaVersion).toBe(SIM_SCHEMA_VERSION);
    expect(stored.contentHash).toBe(CONTENT_HASH);
    expect(stored.ownerRunId).toBe(internal.runId);
    expect(stored.launchSpec).toEqual(internal.activeLaunchSpec);
    expect(stored.inputLog).toEqual([]);
    expect(stored.draftCommands).toEqual([]);
    expect(stored.reachedBossIds).toEqual([]);
    expect(stored.maxSectorIndex).toBe(0); // direct combat from Sector 1 caps the run at S1
    expect(stored.worldSnapshot).toHaveProperty('tick', 1); // the single recorded tick
    const snap = c.hudStore.getSnapshot();
    expect(snap.hasCheckpoint).toBe(true);
    expect(snap.runCheckpoint).toMatchObject({ runId: internal.runId, nextSectorId: 'sec_1_emerald_foothills', sectorName: 'Emerald Foothills', sectorIndex: 0, campaignMode: 'core', mode: 'solo', weapons: ['wpn_spread', null] });
    expect(snap.tabLockConflict).toBe(false);
    expect(snap.storageWarning).toBeNull();
    // Checkpoints never bank anything into the profile in v0.7 (Score is paid once, at settlement).
    expect((await internal.storage!.loadProfile())!.stats.totalSorties).toBe(0);
    expect(world.economy.score).toBe(1_000);
  });

  it('abort awaits the REAL settlement, deletes the owned checkpoint and pays the full run Score', async () => {
    const { c, internal, world } = await bootWithBankedCheckpoint({ seed: 49 });
    addScore(world, 900, CONTENT_REGISTRY); // earned after the checkpoint: still part of the SAME run
    c.actions.abortToFlightDeck();
    expect(c.hudStore.getSnapshot().screen).toBe('title');
    const settle = internal.settlePromise;
    expect(settle).not.toBeNull();
    await settle;
    await internal.queuedWrites;
    const snap = c.hudStore.getSnapshot();
    expect(snap.screen).toBe('title');
    expect(snap.hasCheckpoint).toBe(false);
    expect(snap.runCheckpoint).toBeNull();
    expect(snap.profileV4.highScores[0]?.score).toBe(1_900);
    expect(snap.profileV4.stats.totalSorties).toBe(1);
    expect(snap.profileV4.settledRunIds).toHaveLength(1);
    expect(await internal.storage!.peekCheckpoint()).toBeNull();
    expect(internal.checkpoint).toBeNull();
  });

  it('discardCheckpoint deletes the durable run_checkpoint record and tombstones only the owner run (profile otherwise untouched)', async () => {
    const { c, internal } = await bootWithBankedCheckpoint({ seed: 50 });
    const before = (await internal.storage!.loadProfile())!;
    expect(await internal.storage!.peekCheckpoint()).not.toBeNull();
    c.actions.discardCheckpoint();
    expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(false);
    await internal.queuedWrites;
    expect(await internal.storage!.peekCheckpoint()).toBeNull();
    // The discarded run is tombstoned so it can never be paid later; nothing else moves.
    const after = (await internal.storage!.loadProfile())!;
    expect(after.settledRunIds).toEqual([internal.runId]);
    expect({ ...after, settledRunIds: [] }).toEqual({ ...before, settledRunIds: [] });
    expect(after.highScores).toEqual([]);
    expect(after.stats.totalSorties).toBe(0);
    expect(c.hudStore.getSnapshot().storageWarning).toBeNull();
  });

  it('restarting mid-run settles the abandoned run before launching the new one (ledger +1, checkpoint retired)', async () => {
    const { c, internal } = await bootWithBankedCheckpoint({ seed: 52 });
    const firstRunId = internal.runId;
    c.actions.restartSortie();
    await internal.settlePromise;
    await internal.queuedWrites;
    await Promise.resolve();
    const snap = c.hudStore.getSnapshot();
    expect(snap.screen).toBe('combat');
    expect(dbg().getWorldState()).not.toBeNull();
    expect(snap.profileV4.settledRunIds).toEqual([firstRunId]);
    expect(snap.profileV4.stats.totalSorties).toBe(1);
    expect(snap.profileV4.highScores[0]?.score).toBe(1_000);
    expect(await internal.storage!.peekCheckpoint()).toBeNull();
    expect(internal.runId).not.toBe(firstRunId);
  });

  it.each([true, false])('refreshes Resume and allows Discard after a lease conflict (abort first %s)', async abortFirst => {
    const { c, internal } = await bootWithBankedCheckpoint();
    const storage = internal.storage!;
    vi.spyOn(storage, 'commitSortieSettlement').mockRejectedValueOnce(new RunLeaseConflictError(internal.runId));
    if (!abortFirst) {
      await internal.handleSortieEnd('game_over');
      await internal.queuedWrites;
    }
    c.abortToFlightDeck();
    await internal.flushPendingStorage();
    expect(c.hudStore.getSnapshot()).toMatchObject({ screen: 'title', hasCheckpoint: true });
    c.discardCheckpoint();
    await internal.queuedWrites;
    expect(await storage.peekCheckpoint()).toBeNull();
    expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(false);
  });

  it('recomputes debrief records and badges when a retry banks rewards', async () => {
    const { c, internal, world } = await bootWithBankedCheckpoint();
    world.economy.trueClear = true;
    world.economy.bankedRewards.clearedBossIds.push('boss_s10_crimson_sovereign');
    internal.sectorClears = [{ sectorId: 'sec_1_emerald_foothills', ticks: 123 }];
    vi.spyOn(internal.storage!, 'commitSortieSettlement').mockRejectedValueOnce(new Error('disk full'));
    await internal.handleSortieEnd('victory');
    expect(c.hudStore.getSnapshot().debrief).toMatchObject({ rewardsBanked: false, highScores: [], newThreatBadge: false });
    await internal.flushPendingStorage();
    expect(c.hudStore.getSnapshot().debrief).toMatchObject({
      rewardsBanked: true, highScoreRank: 1, highScores: [{ score: 1000 }],
      bestSectorTicks: 123, bestCampaignTicks: world.tick, threatBadgesLit: 1, newThreatBadge: true,
    });
  });

  it('blocks failed restart until retry banks the run and an unmodified build together', async () => {
    const { c, internal, world } = await bootWithBankedCheckpoint();
    const storage = internal.storage!;
    const runId = internal.runId;
    const discard = vi.spyOn(storage, 'deleteCheckpoint');
    const mutation = vi.spyOn(storage, 'commitProfileMutation');
    vi.spyOn(storage, 'commitSortieSettlement').mockRejectedValueOnce(new Error('disk full'));
    c.actions.restartSortie();
    await internal.settlePromise;
    await internal.queuedWrites;
    expect(dbg().getWorldState()).toBe(world);
    expect(dbg().getSnapshot().storageWarning).toContain('disk full');
    expect(dbg().getSnapshot().debrief?.rewardsBanked).toBe(false);
    expect((await storage.peekCheckpoint())?.runId).toBe(runId);
    expect((await storage.loadProfile())?.settledRunIds).not.toContain(runId);
    expect(discard).not.toHaveBeenCalled();

    c.actions.restartSortie();
    await internal.flushPendingStorage();
    const saved = (await storage.loadProfile())!;
    expect(internal.runId).not.toBe(runId);
    expect(saved.settledRunIds).toEqual([runId]);
    expect(saved.highScores[0]?.score).toBe(1000);
    expect(saved.practiceSnapshots.wpn_spread).toMatchObject({ upgradeMask: 0, modules: [], weaponLevel: 1 });
    expect(mutation).not.toHaveBeenCalled();
    expect(await storage.peekCheckpoint()).toBeNull();
  });

  it('Save & Exit keeps the checkpoint, banks nothing and resumes to a single payout', async () => {
    const { c, internal, world } = await bootWithBankedCheckpoint({ seed: 61 });
    const storage = internal.storage!;
    const runId = internal.runId;
    const saved = await storage.peekCheckpoint();
    const settle = vi.spyOn(storage, 'commitSortieSettlement');
    const release = vi.spyOn(storage, 'releaseRunLock');
    // Progress after the checkpoint is not saved.
    addScore(world, 5_000, CONTENT_REGISTRY);
    c.actions.setPaused(true);
    c.actions.saveAndExitToFlightDeck!();
    await internal.queuedWrites;
    expect(settle).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledExactlyOnceWith(runId);
    expect(dbg().getWorldState()).toBeNull();
    expect(c.hudStore.getSnapshot()).toMatchObject({
      screen: 'title', debrief: null, hasCheckpoint: true, runCheckpoint: { runId }, storageWarning: null,
    });
    expect(await storage.peekCheckpoint()).toEqual(saved);
    const parked = (await storage.loadProfile())!;
    expect(parked).toMatchObject({ settledRunIds: [], highScores: [] });
    expect(parked.stats.totalSorties).toBe(0);

    c.actions.resumeCheckpoint();
    await internal.queuedWrites;
    expect(internal.runId).toBe(runId);
    expect(dbg().getWorldState()!.economy.score).toBe(1_000);
    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    await internal.queuedWrites;
    expect(settle).toHaveBeenCalledOnce();
    const paid = (await storage.loadProfile())!;
    expect(paid.settledRunIds).toEqual([runId]);
    expect(paid.highScores.map((h) => h.score)).toEqual([1_000]);
    expect(paid.stats.totalSorties).toBe(1);
    expect(await storage.peekCheckpoint()).toBeNull();
  });

  it('Save & Exit during a checkpoint write parks the new checkpoint and frees the lease for another tab', async () => {
    await wipeDb();
    const tabA = await IndexedDBStorageV4.open();
    const tabB = await IndexedDBStorageV4.open();
    try {
      const c = await bootOverDb({ disableRenderer: true, storage: tabA });
      const internal = internalsOf(c);
      dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 62 });
      const world = dbg().getWorldState()!;
      const runId = internal.runId;
      internal.commitSectorCheckpoint(world);
      await internal.queuedWrites;
      expect(await tabB.consumeCheckpointForResume(runId)).toBeNull();
      initSectorTimeline(world, 'sec_3_foundry_rail', 2, CONTENT_REGISTRY);
      internal.commitSectorCheckpoint(world);
      c.actions.saveAndExitToFlightDeck!();
      await internal.queuedWrites;
      await tabA.flush();
      expect(c.hudStore.getSnapshot().storageWarning).toBeNull();
      expect(c.hudStore.getSnapshot().runCheckpoint).toMatchObject({ runId, nextSectorId: 'sec_3_foundry_rail' });
      await vi.waitFor(async () => expect((await tabB.consumeCheckpointForResume(runId))?.nextSectorId).toBe('sec_3_foundry_rail'));
    } finally {
      tabA.close();
      tabB.close();
    }
  });

  it('Save & Exit refuses a run without its own checkpoint, Boss Practice and the Flight Deck', async () => {
    const { c, internal } = await bootWithBankedCheckpoint({ seed: 63 });
    const saved = internal.checkpoint!;
    const release = vi.spyOn(internal.storage!, 'releaseRunLock');
    const playUi = vi.spyOn(internal.audio, 'playUi');
    const refused = (times: number, screen: 'combat' | 'title'): void => {
      c.actions.saveAndExitToFlightDeck!();
      expect(playUi.mock.calls.filter(([cue]) => cue === 'ui_error')).toHaveLength(times);
      expect(release).not.toHaveBeenCalled();
      expect(c.hudStore.getSnapshot().screen).toBe(screen);
    };
    internal.checkpoint = null;
    refused(1, 'combat');
    internal.checkpoint = { ...saved, runId: 'run_foreign', ownerRunId: 'run_foreign' };
    refused(2, 'combat');
    internal.checkpoint = saved;
    c.actions.openTitle();
    refused(3, 'title');
    await dbg().setProfileV4({ reachedBossIds: ['boss_s1_colossus'] });
    await launch(c, { mode: 'solo', runKind: 'boss_practice', practiceBossId: 'boss_s1_colossus', practicePhase: 1, practiceWeaponLevel: 3 });
    refused(4, 'combat');
    expect((await internal.storage!.peekCheckpoint())?.ownerRunId).toBe(saved.ownerRunId);
  });

  it('a bomb pressed and held while the stage loads does not fire on tick 0; held fire carries over', async () => {
    let ready!: () => void;
    const prepareSector = vi.fn(() => new Promise<void>((resolve) => { ready = resolve; }));
    const c = await bootFresh({
      storage: memStorage(),
      createRenderer: () => ({
        init: async () => true, prepareSector, setCoverageOverlay: vi.fn(), resetVfx: vi.fn(),
        onSimTick: vi.fn(), render: vi.fn(), dispose: vi.fn(),
      }) as unknown as PixiRenderer,
    });
    const internal = internalsOf(c);
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null], seed: 64 });
    c.mountCanvas(document.createElement('div'));
    await vi.waitFor(() => expect(prepareSector).toHaveBeenCalled());
    const key = (type: string, code: string) => window.dispatchEvent(new KeyboardEvent(type, { code, cancelable: true }));
    key('keydown', 'KeyX');
    key('keydown', 'KeyZ');
    expect(internal.loop.isPaused()).toBe(true);
    ready();
    await vi.waitFor(() => expect(internal.loop.isPaused()).toBe(false));
    const poller = internal.inputPoller as unknown as { consumeTickInput(pilot: 0 | 1): number };
    expect(poller.consumeTickInput(0)).toBe(INPUT_BIT.FIRE);
    key('keyup', 'KeyX');
    key('keydown', 'KeyX');
    expect(poller.consumeTickInput(0)).toBe(INPUT_BIT.FIRE | INPUT_BIT.BOMB);
  });

  it('cancels a pending Resume when Discard wins before the claim returns', async () => {
    const { c, internal } = await bootWithBankedCheckpoint();
    c.actions.openTitle();
    const storage = internal.storage!;
    const original = storage.consumeCheckpointForResume.bind(storage);
    let resolve!: () => void;
    const gate = new Promise<void>((done) => { resolve = done; });
    const claim = vi.spyOn(storage, 'consumeCheckpointForResume').mockImplementationOnce(async (...args) => {
      const cp = await original(...args);
      await gate;
      return cp;
    });
    c.actions.resumeCheckpoint();
    await Promise.resolve();
    expect(claim).toHaveBeenCalled();
    c.actions.discardCheckpoint();
    resolve();
    await internal.queuedWrites;
    expect(dbg().getSnapshot()).toMatchObject({ screen: 'title', hasCheckpoint: false });
    expect(dbg().getWorldState()).toBeNull();
    expect(await storage.peekCheckpoint()).toBeNull();
    expect((await storage.loadProfile())?.settledRunIds).toContain(internal.runId);
  });

  it('retires an unreadable world and preserves the checkpoint on transient read errors', async () => {
    const { c, internal } = await bootWithBankedCheckpoint();
    c.actions.openTitle();
    const storage = internal.storage!;
    vi.spyOn(storage, 'consumeCheckpointForResume')
      .mockRejectedValueOnce(new Error('read failure'))
      .mockResolvedValueOnce({ ...internal.checkpoint!, worldSnapshot: {} });
    c.actions.resumeCheckpoint();
    await internal.queuedWrites;
    expect(await storage.peekCheckpoint()).not.toBeNull();
    expect(dbg().getSnapshot().hasCheckpoint).toBe(true);
    c.actions.resumeCheckpoint();
    await internal.queuedWrites;
    expect(await storage.peekCheckpoint()).toBeNull();
    expect((await storage.loadProfile())?.settledRunIds).toContain(internal.runId);
    expect(dbg().getSnapshot().hasCheckpoint).toBe(false);
  });

  it('launching a new run tombstones the previous checkpoint so it can never be paid twice', async () => {
    const { c, internal } = await bootWithBankedCheckpoint({ seed: 53 });
    const oldRunId = internal.runId;
    c.actions.openTitle();
    expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(true);
    await launch(c, { mode: 'solo', weapons: ['wpn_beam', null], seed: 99 });
    await internal.queuedWrites;
    expect(await internal.storage!.peekCheckpoint()).toBeNull();
    expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(false);
    const profile = (await internal.storage!.loadProfile())!;
    expect(profile.settledRunIds).toContain(oldRunId);
    expect(profile.stats.totalSorties).toBe(0); // tombstoned, not paid
    expect(profile.highScores).toEqual([]);
  });

  it('foreign_checkpoint_owner keeps a foreign checkpoint resumable / discardable across abort, and the conflict surfaces', async () => {
    // Durable IndexedDB store so the stored record can be swapped for a foreign owner WITHOUT tombstoning the live run.
    const c = await bootFresh({ disableRenderer: true });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 54 });
    const world = dbg().getWorldState()!;
    addScore(world, 1_000, CONTENT_REGISTRY);
    internal.stepWorldOnce(world, 0, 0);
    internal.commitSectorCheckpoint(world);
    await internal.queuedWrites;
    // Replace the stored record with a foreign owner's checkpoint behind the controller's back.
    const mine = (await internal.storage!.peekCheckpoint())!;
    const foreign: RunCheckpointV4 = { ...mine, ownerRunId: 'run_foreign', runId: 'run_foreign', paidThroughSector: 1, nextSectorId: 'sec_2_azure_armada' };
    await seedRawCheckpoint(foreign);
    internal.checkpoint = foreign;

    // The live run tries to checkpoint → rejected with the explicit conflict, never overwriting the foreign record.
    internal.commitSectorCheckpoint(world);
    await internal.queuedWrites;
    expect(await internal.storage!.peekCheckpoint()).toMatchObject({ ownerRunId: 'run_foreign' });
    expect(c.hudStore.getSnapshot().storageWarning).toMatch(/older run checkpoint is still saved/);
    expect(internal.checkpoint?.ownerRunId).toBe('run_foreign');
    expect((await internal.storage!.loadProfile())!.settledRunIds).not.toContain(internal.runId);

    // Aborting the live run pays it but leaves the foreign checkpoint intact and resumable.
    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(true);
    expect(c.hudStore.getSnapshot().runCheckpoint?.nextSectorId).toBe('sec_2_azure_armada');
    expect(await internal.storage!.peekCheckpoint()).toMatchObject({ ownerRunId: 'run_foreign' });
    expect((await internal.storage!.loadProfile())!.settledRunIds).not.toContain('run_foreign');

    // Discarding retires the foreign record explicitly.
    c.actions.discardCheckpoint();
    await internal.queuedWrites;
    expect(await internal.storage!.peekCheckpoint()).toBeNull();
    expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(false);
    expect(c.hudStore.getSnapshot().tabLockConflict).toBe(false);
  });

  it('resumeCheckpoint restores the world, frozen LaunchRunSpec, sortie selection and run id; the live replay is marked truncated', async () => {
    const storage = memStorage();
    const c1 = await bootFresh({ disableRenderer: true, storage });
    await dbg().setProfileV4({ clearedBossIds: ['boss_s2_dreadnought'], lastP1Weapon: 'wpn_flamer' });
    const internal1 = internalsOf(c1);
    const world1 = await launch(c1, { mode: 'solo', runKind: 'drop_in', startSectorId: 'sec_3_foundry_rail', doctrineKits: ['kit_flame_lance', null] });
    for (let t = 0; t < 20; t++) internal1.stepWorldOnce(world1, 0, 0);
    addScore(world1, 1_234, CONTENT_REGISTRY);
    internal1.maxMedalChainBps = 7890;
    internal1.sectorClears = [{ sectorId: 'sec_3_foundry_rail', ticks: 1234 }];
    initSectorTimeline(world1, 'sec_4_scorched_dune', 3, CONTENT_REGISTRY);
    internal1.stepWorldOnce(world1, 0, 0);
    await internal1.queuedWrites;
    const stored = (await storage.peekCheckpoint())!;
    const runId = internal1.runId;
    c1.dispose();

    const c2 = await bootFresh({ disableRenderer: true, storage });
    const internal2 = internalsOf(c2);
    const before = c2.hudStore.getSnapshot();
    expect(before.hasCheckpoint).toBe(true);
    expect(before.runCheckpoint).toMatchObject({ runId, sectorName: 'Scorched Dune Bastion', sectorIndex: 3, campaignMode: 'core', weapons: ['wpn_flamer', null] });
    c2.actions.resumeCheckpoint();
    await internal2.queuedWrites;
    const world2 = dbg().getWorldState()!;
    expect(c2.hudStore.getSnapshot().screen).toBe('combat');
    expect(internal2.runId).toBe(runId);
    expect(internal2.checkpoint?.ownerRunId).toBe(runId);
    expect(world2.timeline.sectorId).toBe('sec_4_scorched_dune');
    expect(internal2.sectorClears).toEqual(internal1.sectorClears);
    expect(internal2.maxMedalChainBps).toBe(7890);
    expect(world2.tick).toBe(21);
    expect(world2.economy.score).toBe(1_234);
    expect(world2.players[0].weaponId).toBe('wpn_flamer');
    expect(world2.players[0].upgradeMask).toBe(stored.launchSpec.doctrineKits[0] === null ? 0 : world2.players[0].upgradeMask);
    expect(internal2.activeLaunchSpec).toEqual(stored.launchSpec);
    expect(c2.hudStore.getSnapshot()).toMatchObject({ campaignMode: 'core', sortieSelection: { kind: 'drop_in', act: 2 }, hasCheckpoint: true });
    expect(c2.hudStore.getSnapshot().storageWarning).toBeNull();
    expect(c2.exportReplayJson()).toBeNull(); // restored mid-run: cannot verify from tick 0
    // Retry after a resume relaunches the same (frozen) launch spec with a fresh seed.
    c2.actions.restartSortie();
    await internal2.settlePromise;
    await internal2.queuedWrites;
    const relaunched = dbg().getWorldState()!;
    expect(relaunched.timeline.sectorId).toBe('sec_3_foundry_rail');
    expect(relaunched.players[0].weaponId).toBe('wpn_flamer');
    expect(c2.hudStore.getSnapshot().profileV4.settledRunIds).toContain(runId);
  });

  it('WT5-Rem P0-5: launching, restarting, and exiting Boss Practice preserves a resumable Campaign checkpoint', async () => {
    const { c, internal } = await bootWithBankedCheckpoint({ seed: 505 });
    const campaignRunId = internal.runId;
    await dbg().setProfileV4({ reachedBossIds: ['boss_s1_colossus'] });
    c.actions.openTitle();
    const practice = { mode: 'solo' as const, runKind: 'boss_practice' as const, practiceBossId: 'boss_s1_colossus' as const, practicePhase: 1 as const, practiceWeaponLevel: 3 as const };
    const assertIntact = async (): Promise<void> => {
      expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(true);
      expect(c.hudStore.getSnapshot().runCheckpoint?.nextSectorId).toBe('sec_1_emerald_foothills');
      expect(c.hudStore.getSnapshot().profileV4.settledRunIds).not.toContain(campaignRunId);
      expect((await internal.storage!.peekCheckpoint())?.ownerRunId).toBe(campaignRunId);
    };

    // 1. Launch Boss Practice → the Campaign checkpoint remains intact.
    await launch(c, practice);
    await assertIntact();
    // 2. Restart Boss Practice → still preserved.
    c.actions.restartSortie();
    await internal.settlePromise;
    await internal.queuedWrites;
    await Promise.resolve();
    await assertIntact();
    // 3. Abort Boss Practice to the Flight Deck → still resumable.
    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    await internal.queuedWrites;
    await assertIntact();
    // 4. Resuming the preserved Campaign checkpoint succeeds cleanly.
    c.actions.resumeCheckpoint();
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().screen).toBe('combat');
    expect(internal.runId).toBe(campaignRunId);
    expect(dbg().getWorldState()!.players[0].weaponId).toBe('wpn_spread');
  });

  it('a legacy (V3) checkpoint on disk is retired on boot with the upgrade notice instead of blocking the next run', async () => {
    // Durable IndexedDB store: the legacy record is planted straight into the live database.
    const c = await bootFresh({ disableRenderer: true });
    // Launch once to obtain a genuine record, then rewrite it as a v0.5-shaped checkpoint.
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 56 });
    const internal = internalsOf(c);
    internal.commitSectorCheckpoint(dbg().getWorldState()!);
    await internal.queuedWrites;
    const live = (await internal.storage!.peekCheckpoint())!;
    const { schemaVersion: _schema, ...rest } = live;
    const legacy = { ...rest, schemaVersion: 3, retrofitCommands: [], bankedRewards: {} };
    c.dispose();
    controllers.pop();
    await seedRawCheckpoint(legacy);

    const c2 = await bootOverDb({ disableRenderer: true });
    const storage2 = internalsOf(c2).storage!;
    const snap = c2.hudStore.getSnapshot();
    expect(snap.hasCheckpoint).toBe(false);
    expect(snap.upgradeNotice).toBe(RETIRED_LEGACY_CHECKPOINT_NOTICE_V4);
    expect(snap.runCheckpoint).toBeNull();
    expect(await storage2.peekCheckpoint()).toBeNull();
    expect((await storage2.loadProfile())!.settledRunIds).toContain(live.ownerRunId);
    // Dismissing the notice clears it from the HUD only, and the next run launches normally.
    c2.actions.dismissUpgradeNotice();
    expect(c2.hudStore.getSnapshot().upgradeNotice).toBeNull();
    expect((await launch(c2, { mode: 'solo', weapons: ['wpn_spread', null], seed: 57 })).timeline.sectorId).toBe('sec_1_emerald_foothills');
  });

  it('a damaged profile is reported in plain words, without the schema diagnostic', async () => {
    const c = await bootFresh({ disableRenderer: true });
    c.dispose();
    controllers.pop();
    await seedRawRecord(PROFILE_V4_KEY, { schemaVersion: 'four' });

    const c2 = await bootOverDb({ disableRenderer: true });
    expect(internalsOf(c2).storage!.upgradeNotices).toMatchObject([{ kind: 'corrupt_reset' }]);
    expect(c2.hudStore.getSnapshot().upgradeNotice).toBe('Your save was damaged and has been reset. A backup copy was kept.');
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Launch gates, Doctrine Kits, Arcade Pure                              */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('fresh save: Threat > 0, locked Drop-In Acts and locked Boss Practice are refused with ui_error and never launch', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const playUi = vi.spyOn(internalsOf(c).audio, 'playUi');
    c.actions.startSortie({ mode: 'solo', weapons: ['wpn_spread', null], threatRank: 1 });
    expect(dbg().getWorldState()).toBeNull();
    c.actions.startSortie({ mode: 'solo', weapons: ['wpn_spread', null], runKind: 'drop_in', startSectorId: 'sec_3_foundry_rail' });
    expect(dbg().getWorldState()).toBeNull();
    c.actions.startSortie({ mode: 'solo', weapons: ['wpn_spread', null], runKind: 'boss_practice', practiceBossId: 'boss_s1_colossus' });
    expect(dbg().getWorldState()).toBeNull();
    c.actions.startSortie({ mode: 'solo', weapons: ['not_a_plane' as WeaponId, null] });
    expect(dbg().getWorldState()).not.toBeNull(); // unknown plane falls back to the profile plane
    expect(playUi).toHaveBeenCalledTimes(3);
    expect(playUi).toHaveBeenCalledWith('ui_error');
    expect(dbg().getWorldState()!.players[0].weaponId).toBe('wpn_spread');
  });

  it('gates open with boss clears: Threat 3, Drop-In Act III and Boss Practice launch through the public action', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    await dbg().setProfileV4({ clearedBossIds: ['boss_s4_twin_leviathan', 'boss_s6_otakebi', 'boss_s10_crimson_sovereign'], reachedBossIds: ['boss_s4_twin_leviathan'] });
    const threat = await launch(c, { mode: 'solo', weapons: ['wpn_beam', null], threatRank: 3, seed: 1 });
    expect(threat.rules.threatRank).toBe(3);
    expect(threat.rules.sortieMultCapBps).toBeGreaterThanOrEqual(30_000);
    expect(c.hudStore.getSnapshot()).toMatchObject({ campaignMode: 'core', sortieSelection: { kind: 'campaign', threatRank: 3 } });
    c.actions.openTitle();
    const dropIn = await launch(c, { mode: 'solo', runKind: 'drop_in', startSectorId: 'sec_5_frostbound_perimeter', weapons: ['wpn_spread', null], seed: 2 });
    expect(dropIn.timeline.sectorId).toBe('sec_5_frostbound_perimeter');
    expect(dropIn.rules.runKind).toBe('drop_in');
    expect(dropIn.rules.maxSectorIndex).toBe(9);
    expect(dropIn.players[0].weaponLevel).toBe(parOf(4).parWeaponLevel);
    c.actions.openTitle();
    const practice = await launch(c, { mode: 'solo', runKind: 'boss_practice', practiceBossId: 'boss_s4_twin_leviathan', practicePhase: 3, weapons: ['wpn_spread', null], seed: 3 });
    expect(practice.timeline.sectorId).toBe('sec_4_scorched_dune');
    expect(practice.rules).toMatchObject({ runKind: 'boss_practice', practicePhase: 3, practiceBossId: 'boss_s4_twin_leviathan', rewardsEnabled: false, threatRank: 0, campaignMode: 'core' });
    expect(practice.players[0].weaponLevel).toBe(parOf(3).parWeaponLevel);
    expect(c.hudStore.getSnapshot()).toMatchObject({ sortieSelection: { kind: 'boss_practice', bossId: 'boss_s4_twin_leviathan', phase: 3, weaponLevel: 5 } });
  });

  it('Doctrine Kits inject at tick 0 (0 modals): Drop-In takes the first par bits + par modules, a foreign-plane kit is ignored, Arcade Pure takes none', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    await dbg().setProfileV4({ clearedBossIds: ['boss_s4_twin_leviathan'] });
    const kitRun = await launch(c, { mode: 'solo', runKind: 'drop_in', startSectorId: 'sec_5_frostbound_perimeter', weapons: ['wpn_spread', null], doctrineKits: ['kit_spread_slipstream', null], seed: 4 });
    const kit = DOCTRINE_KITS.kit_spread_slipstream;
    const parOverhauls = parOf(4).parOverhaulCount;
    const parModules = parOf(4).parModuleCount;
    let expectedMask = 0;
    for (let i = 0; i < parOverhauls; i++) expectedMask |= 1 << kit.overhaulBitOrder[i]!;
    expect(kitRun.tick).toBe(0);
    expect(kitRun.phase).toBe('Playing');
    expect(kitRun.players[0].upgradeMask).toBe(expectedMask);
    expect(kitRun.players[0].modules).toEqual(kit.moduleOrder.slice(0, parModules));
    expect(kitRun.refitOffer.active).toBe(false);
    expect(internalsOf(c).activeLaunchSpec?.doctrineKits).toEqual(['kit_spread_slipstream', null]);
    c.actions.openTitle();

    // A kit authored for another plane is dropped (null) rather than injected onto the wrong aircraft.
    const mismatch = await launch(c, { mode: 'solo', runKind: 'drop_in', startSectorId: 'sec_5_frostbound_perimeter', weapons: ['wpn_beam', null], doctrineKits: ['kit_spread_slipstream', null], seed: 5 });
    expect(mismatch.players[0].upgradeMask).toBe(0);
    expect(mismatch.players[0].modules).toEqual([]);
    expect(internalsOf(c).activeLaunchSpec?.doctrineKits).toEqual([null, null]);
    c.actions.openTitle();

    // Arcade Pure: no kits, no modules, zero rerolls — P-levels only.
    const pure = await launch(c, { mode: 'solo', runKind: 'drop_in', startSectorId: 'sec_5_frostbound_perimeter', weapons: ['wpn_spread', null], doctrineKits: ['kit_spread_slipstream', null], arcadePure: true, seed: 6 });
    expect(pure.rules.arcadePure).toBe(true);
    expect(pure.players[0].upgradeMask).toBe(0);
    expect(pure.players[0].modules).toEqual([]);
    expect(pure.players[0].moduleRerollsRemaining).toBe(0);
    expect(internalsOf(c).activeLaunchSpec?.doctrineKits).toEqual([null, null]);
    expect(c.hudStore.getSnapshot().arcadePure).toBe(true);
    c.actions.openTitle();
    // A Refit Bay never opens in Arcade Pure.
    expect(openSectorRefitOffer(pure, CONTENT_REGISTRY, pure.timeline.sectorIndex)).toBe(false);
    expect(pure.phase).toBe('Playing');
  });

  it('Boss Practice honours MY LAST BUILD per plane (snapshot wins over the kit) and floors the weapon level at the sector par', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    await dbg().setProfileV4({
      reachedBossIds: ['boss_s1_colossus'],
      practiceSnapshots: { wpn_spread: { weaponId: 'wpn_spread', weaponLevel: 6, upgradeMask: 0b001_011, modules: ['sys_focus_knife_edge', 'sys_active_afterburner'] } },
    });
    const world = await launch(c, {
      mode: 'solo',
      runKind: 'boss_practice',
      practiceBossId: 'boss_s1_colossus',
      practicePhase: 2,
      practiceWeaponLevel: 1,
      weapons: ['wpn_spread', null],
      doctrineKits: ['kit_spread_flak', null],
      useLastBuild: true,
      seed: 7,
    });
    expect(internalsOf(c).activeLaunchSpec?.startWeaponLevel).toBe(parOf(0).parWeaponLevel); // the spec floor stays at par (S1 par = 3)
    expect(c.hudStore.getSnapshot().sortieSelection).toMatchObject({ weaponLevel: 6 });
    expect(world.players[0].weaponLevel).toBe(6); // the snapshot's own level wins over the kit AND the par floor
    expect(world.players[0].upgradeMask).toBe(0b001_011);
    expect(world.players[0].modules).toEqual(['sys_focus_knife_edge', 'sys_active_afterburner']);
    expect(world.rules.practicePhase).toBe(2);
    internalsOf(c).stepWorldOnce(world, 0, 0);
    expect(world.boss.active).toBe(true); // the boss spawns on the first tick of the practice segment
    expect(internalsOf(c).activeLaunchSpec?.practiceSnapshot[0]).toEqual({ weaponId: 'wpn_spread', weaponLevel: 6, upgradeMask: 0b001_011, modules: ['sys_focus_knife_edge', 'sys_active_afterburner'] });
    // Without MY LAST BUILD the kit is injected at the sector par instead.
    c.actions.openTitle();
    const kitWorld = await launch(c, { mode: 'solo', runKind: 'boss_practice', practiceBossId: 'boss_s1_colossus', practicePhase: 1, weapons: ['wpn_spread', null], doctrineKits: ['kit_spread_flak', null], useLastBuild: false, seed: 8 });
    const kit = DOCTRINE_KITS.kit_spread_flak;
    let kitMask = 0;
    for (let i = 0; i < parOf(0).parOverhaulCount; i++) kitMask |= 1 << kit.overhaulBitOrder[i]!;
    expect(kitWorld.players[0].weaponLevel).toBe(parOf(0).parWeaponLevel);
    expect(kitWorld.players[0].upgradeMask).toBe(kitMask);
    expect(kitWorld.players[0].modules).toEqual(kit.moduleOrder.slice(0, parOf(0).parModuleCount));
    // Per-pilot `useLastBuild` tuple: P2 (null plane) is irrelevant in solo.
    c.actions.openTitle();
    const tupleWorld = await launch(c, { mode: 'solo', runKind: 'boss_practice', practiceBossId: 'boss_s1_colossus', weapons: ['wpn_spread', null], useLastBuild: [true, false], seed: 9 });
    expect(tupleWorld.players[0].upgradeMask).toBe(0b001_011);
  });

  it('selectWeapon / setCampaignMode / setArcadePureDefault / setCoopMode persist onto the profile and the Flight Deck remembers the planes', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    c.actions.selectWeapon(0, 'wpn_flamer');
    c.actions.selectWeapon(1, 'wpn_seeker');
    c.actions.setCampaignMode('classic');
    c.actions.setArcadePureDefault(true);
    await internal.queuedWrites;
    const p = c.hudStore.getSnapshot().profileV4;
    expect(p).toMatchObject({ lastP1Weapon: 'wpn_flamer', lastP2Weapon: 'wpn_seeker', lastCampaignMode: 'classic', arcadePureDefault: true });
    expect(c.hudStore.getSnapshot()).toMatchObject({ campaignMode: 'classic', arcadePure: true, pilots: [{ weaponId: 'wpn_flamer' }, { weaponId: 'wpn_seeker' }] });
    expect(await dbg().getPersistedProfile()).toEqual(p);
    c.actions.selectWeapon(0, 'not_a_plane' as WeaponId); // ignored
    expect(c.hudStore.getSnapshot().profileV4.lastP1Weapon).toBe('wpn_flamer');

    c.actions.setCoopMode(true);
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().profileV4.coopModeEnabled).toBe(true);
    expect(c.hudStore.getSnapshot().mode).toBe('coop');
    expect(c.hudStore.getSnapshot().coopInputStatus.valid).toBe(false); // no second source in jsdom
    // Launching the Classic campaign with the remembered planes updates the durable picks.
    c.actions.setCoopMode(false);
    await internal.queuedWrites;
    await launch(c, { mode: 'solo', weapons: ['wpn_beam', null], campaignMode: 'classic', seed: 10 });
    expect(c.hudStore.getSnapshot().profileV4).toMatchObject({ lastP1Weapon: 'wpn_beam', lastCampaignMode: 'classic' });
    // `profileV4` identity is stable across pushes, and the retired aliases stay unset.
    const s1 = c.hudStore.getSnapshot();
    internal.stepWorldOnce(dbg().getWorldState()!, 0, 0);
    const s2 = c.hudStore.getSnapshot();
    expect(s2.profileV4).toBe(s1.profileV4);
    expect(s2).not.toHaveProperty('settings');
    expect(s2).not.toHaveProperty('worldPhase');
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Co-op input gating                                                     */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('startSortie is blocked in coop mode without a valid 2P pair; the debug hook still launches headless 2P', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    c.actions.setCoopMode(true);
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().coopInputStatus.valid).toBe(false);
    const playUi = vi.spyOn(internal.audio, 'playUi');
    c.actions.startSortie({ mode: 'coop', weapons: ['wpn_spread', 'wpn_beam'] });
    expect(playUi).toHaveBeenCalledWith('ui_error');
    expect(c.hudStore.getSnapshot().screen).toBe('title');
    expect(dbg().getWorldState()).toBeNull();

    dbg().startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', p2Weapon: 'wpn_beam', startWeaponLevel: 1, seed: 50 });
    expect(c.hudStore.getSnapshot().screen).toBe('combat');
    expect(c.hudStore.getSnapshot().mode).toBe('coop');
    expect(dbg().getWorldState()!.players[1].weaponId).toBe('wpn_beam');
    expect(dbg().getWorldState()!.players[1].active).toBe(true);
    expect(c.hudStore.getSnapshot().coopInputStatus.valid).toBe(false);
  });

  it('a pad disconnect mid-combat auto-pauses 2P, refuses unpause, and reconnecting restores control', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    let pads: GamepadLike[] = [makePad(0)];
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
    try {
      dbg().startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', p2Weapon: 'wpn_beam', startWeaponLevel: 1, seed: 51 });
      internal.inputPoller.update();
      expect(c.hudStore.getSnapshot().coopInputStatus).toMatchObject({ valid: true, p1Source: 'keyboard', p2Source: 'gamepad:0' });
      expect(c.hudStore.getSnapshot().paused).toBe(false);

      pads = [];
      internal.inputPoller.update();
      const snap = c.hudStore.getSnapshot();
      expect(snap.paused).toBe(true);
      expect(snap.screen).toBe('combat');
      expect(snap.coopInputStatus).toMatchObject({ valid: false, reason: 'missing_p2_source', p1Source: 'keyboard', p2Source: null });

      // Escape / setPaused(false) cannot unpause until the pad is back.
      const playUi = vi.spyOn(internal.audio, 'playUi');
      c.actions.setPaused(false);
      expect(c.hudStore.getSnapshot().paused).toBe(true);
      expect(playUi).toHaveBeenCalledWith('ui_error');

      pads = [makePad(0)];
      internal.inputPoller.update();
      expect(c.hudStore.getSnapshot().coopInputStatus.valid).toBe(true);
      c.actions.setPaused(false);
      expect(c.hudStore.getSnapshot().paused).toBe(false);
      c.actions.swapCoopInputSources();
      expect(c.hudStore.getSnapshot().coopInputsSwapped).toBe(true);
      expect(c.hudStore.getSnapshot().coopInputStatus.p1Source).toBe('gamepad:0');
      expect(c.hudStore.getSnapshot().coopInputStatus.p2Source).toBe('keyboard');
    } finally {
      delete (navigator as unknown as Record<string, unknown>).getGamepads;
    }
  });

  it('Final Council P0-1: co-op Refit Bay completion auto-pauses before advancing combat if P1 pad disconnected during the bay', async () => {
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
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
    try {
      const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
      const internal = internalsOf(c);
      internal.inputPoller.update();
      dbg().startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', p2Weapon: 'wpn_flamer', startWeaponLevel: 1, seed: 52 });
      const world = dbg().getWorldState()!;
      c.actions.swapCoopInputSources(); // P1 = pad0, P2 = keyboard
      internal.inputPoller.update();
      expect(c.hudStore.getSnapshot().coopInputStatus).toMatchObject({ valid: true, p1Source: 'gamepad:0', p2Source: 'keyboard' });
      // Open the post-boss Refit Bay on both pilots (overhaul + module for each).
      expect(openSectorRefitOffer(world, CONTENT_REGISTRY, 0)).toBe(true);
      expect(world.phase).toBe('RefitOffer');
      internal.stepWorldOnce(world, 0, 0);
      expect(c.hudStore.getSnapshot().phase).toBe('RefitOffer');
      expect(c.hudStore.getSnapshot().refitOffer.active).toBe(true);
      const tickAtBay = world.tick;

      // P1 takes card 0 on the pad, then the pad is unplugged while P2 is still choosing on the keyboard.
      c.actions.submitDraftCommand(0, 'pick_0');
      expect(world.phase).toBe('RefitOffer');
      pads = [null];
      internal.inputPoller.update();
      expect(c.hudStore.getSnapshot().coopInputStatus).toMatchObject({ valid: false, p1Source: 'none', p2Source: 'keyboard' });

      // P2 finishes the bay on the keyboard → combat enters the paused state immediately (zero ticks advance).
      c.actions.submitDraftCommand(1, 'pick_0');
      c.actions.submitDraftCommand(1, 'pick_0');
      c.actions.submitDraftCommand(0, 'pick_0');
      const snap = c.hudStore.getSnapshot();
      expect(snap.phase).toBe('Playing');
      expect(snap.paused).toBe(true);
      expect(snap.coopInputStatus.valid).toBe(false);
      expect(world.tick).toBe(tickAtBay);
    } finally {
      delete (navigator as unknown as Record<string, unknown>).getGamepads;
    }
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Refit Bay (submitDraftCommand)                                         */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('the post-boss Refit Bay routes DraftActions replay-safely: HUD offer mirrors the sim, picks advance steps, invalid picks are rejected, the loop resumes', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 53 });
    const world = dbg().getWorldState()!;
    const internal = internalsOf(c);
    world.refitOffer.deferredCrateCount = 1;
    expect(openSectorRefitOffer(world, CONTENT_REGISTRY, 0)).toBe(true);
    expect(world.phase).toBe('RefitOffer');
    expect(world.refitOffer.pilots[0].slotQueue).toEqual(['overhaul', 'crate_module']);
    internal.stepWorldOnce(world, 0, 0);
    const snap = c.hudStore.getSnapshot();
    expect(snap.phase).toBe('RefitOffer');
    expect(snap.refitOffer.active).toBe(true);
    expect(snap.refitOffer.pilots[0]).toMatchObject({ slotIndex: 0, slotQueue: ['overhaul', 'crate_module'] });
    expect(snap.refitOffer.pilots[0].overhaulOptions).toHaveLength(3);
    expect(snap.refitOffer.pilots[0].overhaulOptions).toEqual(world.refitOffer.pilots[0].overhaulOptions);
    expect(internal.loop.isPaused()).toBe(true);

    // Overhaul: pick_1 installs exactly that bit and advances to the Module step; reroll is illegal on Overhaul.
    const options = [...world.refitOffer.pilots[0].overhaulOptions];
    const playUi = vi.spyOn(internal.audio, 'playUi');
    c.actions.submitDraftCommand(0, 'reroll');
    expect(playUi).toHaveBeenCalledWith('ui_error');
    expect(world.refitOffer.pilots[0].slotIndex).toBe(0);
    c.actions.submitDraftCommand(0, 'pick_1');
    expect(world.players[0].upgradeMask).toBe(1 << CONTENT_REGISTRY.weaponUpgrades[options[1]!].bit);
    expect(world.refitOffer.pilots[0].slotIndex).toBe(1);
    expect(c.hudStore.getSnapshot().refitOffer.pilots[0].slotIndex).toBe(1);
    expect(c.hudStore.getSnapshot().refitOffer.pilots[0].overhaulOptions).toEqual([]);
    // Module (3 cards on Threat 0): reroll regenerates the cards (recorded), an out-of-range pick is rejected, then pick_0 installs.
    expect(world.refitOffer.pilots[0].moduleOptions).toHaveLength(3);
    c.actions.submitDraftCommand(0, 'reroll');
    expect(world.refitOffer.pilots[0].moduleRerollCount).toBe(1);
    c.actions.submitDraftCommand(0, 'pick_3' as DraftAction);
    expect(world.players[0].modules).toEqual([]);
    expect(world.refitOffer.pilots[0].slotIndex).toBe(1);
    const offeredModule = world.refitOffer.pilots[0].moduleOptions[0]!;
    c.actions.submitDraftCommand(0, 'pick_0');
    expect(world.players[0].modules).toEqual([offeredModule]);
    expect(world.phase).toBe('Playing');
    expect(world.refitOffer.active).toBe(false);
    expect(internal.loop.isPaused()).toBe(false);
    expect(c.hudStore.getSnapshot()).toMatchObject({ phase: 'Playing', refitOffer: { active: false } });
    expect(c.hudStore.getSnapshot().pilots[0].modules).toEqual(world.players[0].modules);
    expect(c.hudStore.getSnapshot().pilots[0].upgradeMask).toBe(world.players[0].upgradeMask);

    // Commands are recorded: the exported replay carries every accepted DraftCommand in order.
    await internal.handleSortieEnd('abort');
    const replay = decodeReplayJson(c.exportReplayJson()!);
    expect(replay.draftCommands.map((cmd) => `${cmd.pilot}:${cmd.action}`)).toEqual(['0:pick_1', '0:reroll', '0:pick_0']);
  });

  it('Astra P0-5: submitDraftCommand dispatches ONLY the newly appended retrofit_selected event to audio & VFX (even for P1 while P2 is still choosing)', async () => {
    const ingested: Array<{ pilot: number; type: string }> = [];
    const fakeVfx = {
      ingestEvents: vi.fn((ring: { events: ReadonlyArray<{ type: string; pilot: number }>; count: number }) => {
        for (let i = 0; i < ring.count; i++) ingested.push({ pilot: ring.events[i]!.pilot, type: ring.events[i]!.type });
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
      getLastCoverageStats: vi.fn(() => ({ coveredPx: 0, coverageRatio: 0 })),
      dispose: vi.fn(),
    } as unknown as PixiRenderer;
    const c = await bootFresh({ createRenderer: () => fakeRenderer });
    c.mountCanvas(document.createElement('div'));
    await Promise.resolve();
    await Promise.resolve();
    dbg().startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', p2Weapon: 'wpn_flamer', startWeaponLevel: 1, seed: 99 });
    const world = dbg().getWorldState()!;
    expect(openSectorRefitOffer(world, CONTENT_REGISTRY, 0)).toBe(true);
    internalsOf(c).stepWorldOnce(world, 0, 0);
    const before = world.events.count;
    const handleEvents = vi.spyOn(internalsOf(c).audio, 'handleEvents');

    // P1 picks while P2 is still choosing: only P1's `retrofit_selected` is dispatched.
    c.actions.submitDraftCommand(0, 'pick_0');
    expect(world.phase).toBe('RefitOffer');
    expect(handleEvents).toHaveBeenCalledTimes(1);
    expect(handleEvents.mock.calls[0]?.[0].map((e) => `${e.pilot}:${e.type}:${e.kind}`)).toEqual(['0:retrofit_selected:pick_0']);
    expect(fakeVfx.ingestEvents).toHaveBeenCalledTimes(1);
    expect(ingested).toEqual([{ pilot: 0, type: 'retrofit_selected' }]);
    expect(world.events.count).toBeGreaterThan(before);
  });

  it('a full Module bay opens the inline SWAP drawer: swap_N installs into that bay, swap_cancel is replay-recorded and drawer-illegal picks are rejected', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 54 });
    const world = dbg().getWorldState()!;
    const internal = internalsOf(c);
    // A legal full build: 1 Active + 5 passives (6 bays).
    const full: SystemModuleId[] = [
      'sys_active_afterburner',
      ...SYSTEM_MODULE_ORDER.filter((m) => isModuleEligibleForPlane(m, 'wpn_spread') && !m.startsWith('sys_active_')).slice(0, 5),
    ];
    world.players[0].modules.push(...full);
    world.players[0].moduleMask = moduleMaskOf(full);
    world.refitOffer.deferredCrateCount = 1;
    expect(openSectorRefitOffer(world, CONTENT_REGISTRY, 0)).toBe(true);
    c.actions.submitDraftCommand(0, 'pick_0'); // Overhaul
    expect(world.refitOffer.pilots[0].slotIndex).toBe(1);
    // A non-Active card (an Active would replace the held Afterburner in place instead).
    const passive = (['pick_0', 'pick_1', 'pick_2'] as const)[world.refitOffer.pilots[0].moduleOptions.findIndex((m) => !m.startsWith('sys_active_'))]!;
    c.actions.submitDraftCommand(0, passive); // Module with all 6 bays full → SWAP drawer
    const offered = world.refitOffer.pilots[0].pendingSwapModuleId;
    expect(offered).not.toBeNull();
    expect(c.hudStore.getSnapshot().refitOffer.pilots[0].pendingSwapModuleId).toBe(offered);
    // Only swap_* / swap_cancel / swap_skip are legal inside the drawer: a pick is rejected and NOT recorded.
    c.actions.submitDraftCommand(0, passive === 'pick_1' ? 'pick_0' : 'pick_1');
    expect(world.refitOffer.pilots[0].pendingSwapModuleId).toBe(offered);
    c.actions.submitDraftCommand(0, 'swap_cancel');
    expect(world.refitOffer.pilots[0].pendingSwapModuleId).toBeNull();
    expect(world.refitOffer.pilots[0].slotIndex).toBe(1); // still on the Module step
    c.actions.submitDraftCommand(0, passive);
    expect(world.refitOffer.pilots[0].pendingSwapModuleId).toBe(offered);
    c.actions.submitDraftCommand(0, 'swap_3');
    expect(world.players[0].modules[3]).toBe(offered);
    expect(world.players[0].modules).toHaveLength(6);
    expect(world.players[0].modules).toEqual([...full.slice(0, 3), offered, ...full.slice(4)]);
    expect(world.phase).toBe('Playing');
    await internal.handleSortieEnd('abort');
    const replay = decodeReplayJson(c.exportReplayJson()!);
    expect(replay.draftCommands.map((cmd) => cmd.action)).toEqual(['pick_0', passive, 'swap_cancel', passive, 'swap_3']);
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Boss reach + replay                                                   */
  /* ──────────────────────────────────────────────────────────────────────── */

  it.each([
    ['boss_s6_otakebi', 3, 'UNDERPASS'],
    ['boss_s7_magma_behemoth', 1, 'SUBMERGED'],
    ['boss_s8_storm_kraken', 1, 'SUBMERGED'],
    ['boss_s10_crimson_sovereign', 1, 'UNDERPASS'],
  ] as const)('D-091: labels only the submerged hull of %s', async (practiceBossId, practicePhase, presenceLabel) => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const ctrl = internalsOf(c);
    expect(ctrl.bossHud(null)).toMatchObject({ presence: 0, presenceLabel: null });
    await dbg().setProfileV4({ reachedBossIds: [practiceBossId] });
    const world = await launch(c, { mode: 'solo', runKind: 'boss_practice', practiceBossId, practicePhase, seed: 91 });
    ctrl.stepWorldOnce(world, 0, 0);
    const parts = world.pools.enemies.filter(slot => slot.active && slot.bossPartId !== null);
    expect(parts.some(slot => slot.uid === world.boss.coreUid)).toBe(true);
    for (const slot of parts) slot.bossPresence = 3;
    expect(ctrl.bossHud(world)).toMatchObject({ presence: 3, presenceLabel });
    for (const slot of parts) slot.bossPresence = 0;
    expect(ctrl.bossHud(world)).toMatchObject({ presence: 0, presenceLabel: null });
  });

  it('D-091: prioritizes live cores and falls back to surviving parts when both S4 cores are gone', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const ctrl = internalsOf(c);
    dbg().startDirectCombat({ sectorId: 'sec_4_scorched_dune', segmentIndex: 7 });
    const world = dbg().getWorldState()!;
    const parts = world.pools.enemies.filter(slot => slot.active && slot.bossPartId !== null);
    const left = parts.find(slot => slot.bossPartId === 'boss_s4_twin_leviathan_core_l')!;
    const right = parts.find(slot => slot.bossPartId === 'boss_s4_twin_leviathan_core_r')!;
    left.bossPresence = 3;
    right.bossPresence = 0;
    expect(ctrl.bossHud(world)).toMatchObject({ presence: 0, presenceLabel: null });
    right.bossPresence = 2;
    expect(ctrl.bossHud(world)).toMatchObject({ presence: 2, presenceLabel: null });
    right.bossPresence = 1;
    expect(ctrl.bossHud(world)).toMatchObject({ presence: 3, presenceLabel: 'SUBMERGED' });
    left.bossPresence = 1;
    expect(ctrl.bossHud(world)).toMatchObject({ presence: 1, presenceLabel: null });
    left.hpSub = right.hpSub = 0;
    for (const slot of parts) if (slot.hpSub > 0) slot.bossPresence = 3;
    expect(ctrl.bossHud(world)).toMatchObject({ presence: 3, presenceLabel: 'SUBMERGED' });
  });

  it('keeps an optional C3 hatch visible without reporting core armor', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ weapon: 'wpn_spread', sectorId: 'classic_s3', segmentIndex: 1 });
    const w = dbg().getWorldState()!;
    const ctrl = internalsOf(c);
    ctrl.stepWorldOnce(w, 0, 0);
    expect(c.hudStore.getSnapshot().boss.armorActive).toBe(true);
    for (const slot of w.pools.enemies) {
      if (slot.active && slot.bossPartId?.includes('_flak_')) slot.hpSub = 0;
    }
    for (let i = 0; i < 10; i++) ctrl.stepWorldOnce(w, 0, 0);
    const boss = c.hudStore.getSnapshot().boss;
    expect(boss.aliveHardpoints).toBe(1);
    expect(boss.armorActive).toBe(false);
    expect(boss.cores[0]?.armorActive).toBe(false);
  });

  it('Council 2 P0: S7–S9 hardpoint chips are explicit unique compact labels (never colliding L/R tails or long STINGER/LANCE chips)', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const ctrl = internalsOf(c);
    const cases: ReadonlyArray<readonly [CampaignSectorId, string, readonly string[]]> = [
      ['sec_7_volcanic_caldera', 'boss_s7_magma_behemoth_core', ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'TAIL']],
      ['sec_8_tempest_trench', 'boss_s8_storm_kraken_core', ['LL', 'LR', 'GL', 'GR', 'SL', 'SR']],
      ['sec_9_iron_bastion', 'boss_s9_aegis_monolith_core', ['SL', 'SR', 'CL', 'CR', 'GL', 'GC', 'GR']],
    ];
    for (const [sectorId, coreId, expected] of cases) {
      dbg().startDirectCombat({ weapon: 'wpn_spread', sectorId, segmentIndex: 7, seed: 2_007 });
      const hud = ctrl.bossHud(dbg().getWorldState());
      expect(hud.active, sectorId).toBe(true);
      expect(hud.cores.map((core) => core.id), sectorId).toEqual([coreId]);
      const labels = hud.parts.filter((part) => part.role !== 'core').map((part) => part.label);
      expect(labels, sectorId).toEqual(expected);
      expect(new Set(labels).size, `${sectorId} unique labels`).toBe(labels.length);
      for (const label of labels) expect(label.length, `${sectorId} chip ${label}`).toBeLessThanOrEqual(4);
    }
    // S1–S6 and Classic bosses keep the tail splitter (C3 `flak_fl` -> FL, `hatch` -> HATCH).
    dbg().startDirectCombat({ weapon: 'wpn_spread', sectorId: 'classic_s3', segmentIndex: 1, seed: 2_007 });
    const c3 = ctrl.bossHud(dbg().getWorldState());
    expect(c3.parts.find((part) => part.id === 'boss_c3_battleship_flak_fl')?.label).toBe('FL');
    expect(c3.parts.find((part) => part.id === 'boss_c3_battleship_hatch')?.label).toBe('HATCH');
  });

  it('Council 2 P0: the S10 Crimson Sovereign strip carries only the active form (flagship -> prisms -> fins) with the Wave 2 phase headlines', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ weapon: 'wpn_spread', sectorId: 'sec_10_apex_overlord', segmentIndex: 7, seed: 2_010 });
    const w = dbg().getWorldState()!;
    const ctrl = internalsOf(c);
    const labels = (hud: BossHudSnapshot): string[] => hud.parts.filter((part) => part.role !== 'core').map((part) => part.label);
    const killCore = (): void => {
      for (const slot of w.pools.enemies) {
        if (slot.active && slot.uid === w.boss.coreUid) slot.hpSub = 0;
      }
    };
    /** Kills the active form's core and steps through the part-break hit-stop until the form swaps in. */
    const advanceToForm = (formIndex: number): void => {
      killCore();
      for (let t = 0; t < 16 && w.boss.formIndex !== formIndex; t++) ctrl.stepWorldOnce(w, 0, 0);
      expect(w.boss.formIndex).toBe(formIndex);
    };
    ctrl.stepWorldOnce(w, 0, 0);
    expect(w.boss.active).toBe(true);
    expect(w.boss.formCount).toBe(3);

    // Form 0: one Bridge Tower core + the 7 flagship mounts (zero dormant PH2/PH3 chips leaking in from later forms).
    let hud = c.hudStore.getSnapshot().boss;
    expect(w.boss.formIndex).toBe(0);
    expect(hud.formIndex).toBe(0);
    expect(hud.formCount).toBe(3);
    expect(hud.cores.map((core) => core.id)).toEqual(['boss_s10_crimson_sovereign_core']);
    expect(hud.parts).toHaveLength(8);
    expect(labels(hud)).toEqual(['FL', 'FR', 'RL', 'RR', 'LNC', 'NL', 'NR']);
    expect(hud.parts.some((part) => part.state === 'dormant')).toBe(false);

    // Form 1: Peeling Aegis Core + the 6 Royal Prism satellites.
    advanceToForm(1);
    hud = c.hudStore.getSnapshot().boss;
    expect(c.hudStore.getSnapshot().banner).toMatchObject({ kind: 'boss_phase', headline: 'PHASE 2 // AEGIS PRISM CORE' });
    expect(hud.formIndex).toBe(1);
    expect(hud.cores.map((core) => core.id)).toEqual(['boss_s10_aegis_core']);
    expect(hud.parts).toHaveLength(7);
    expect(labels(hud)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5', 'P6']);

    // Form 2: Sovereign Ace + the two shot-blocking wing-fins.
    advanceToForm(2);
    hud = c.hudStore.getSnapshot().boss;
    expect(c.hudStore.getSnapshot().banner).toMatchObject({ kind: 'boss_phase', headline: 'PHASE 3 // SOVEREIGN DUEL' });
    expect(hud.formIndex).toBe(2);
    expect(hud.cores.map((core) => core.id)).toEqual(['boss_s10_sovereign_ace']);
    expect(hud.parts).toHaveLength(3);
    expect(labels(hud)).toEqual(['FL', 'FR']);
  });

  it('routes an escaped Core boss to a retreat signal without changing simulation events', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ weapon: 'wpn_spread', segmentIndex: 7 });
    const w = dbg().getWorldState()!;
    const ctrl = internalsOf(c);
    ctrl.stepWorldOnce(w, 0, 0);
    w.boss.entryRemainingTicks = 0;
    w.boss.elapsedTicks = CONTENT_REGISTRY.bosses.boss_s1_colossus.timeoutTicks - 1;
    const audio = vi.spyOn(ctrl.audio, 'handleEvents');
    ctrl.stepWorldOnce(w, 0, 0);
    expect(w.boss.timedOut).toBe(true);
    expect(audio).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ type: 'sector_cleared', kind: 'timeout' })]));
    expect(c.hudStore.getSnapshot().banner?.audioCaption).toBe('[RETREAT]');
  });

  it('boss_spawned records reachedBossIds on Campaign & Drop-In and skips on boss_practice (zero rank gate)', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    await dbg().setProfileV4({ reachedBossIds: ['boss_s1_colossus'] });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 55 });
    const world = dbg().getWorldState()!;
    expect(world.boss.active).toBe(false);
    initSectorTimeline(world, 'sec_2_azure_armada', 1, CONTENT_REGISTRY, CONTENT_REGISTRY.sectors.sec_2_azure_armada.segments.findIndex((s) => s.kind === 'boss'));
    internalsOf(c).stepWorldOnce(world, 0, 0);
    expect(world.boss.active).toBe(true);
    expect(world.boss.bossId).toBe('boss_s2_dreadnought');
    expect(world.economy.bankedRewards.reachedBossIds).toContain('boss_s2_dreadnought');
    expect(c.hudStore.getSnapshot().boss.active).toBe(true);
    expect(c.hudStore.getSnapshot().banner?.kind).toBe('boss_warning');
    await internalsOf(c).handleSortieEnd('abort');
    await internalsOf(c).queuedWrites;
    expect(c.hudStore.getSnapshot().profileV4.reachedBossIds).toContain('boss_s2_dreadnought');
    expect(c.hudStore.getSnapshot().profileV4.clearedBossIds).not.toContain('boss_s2_dreadnought');
    c.actions.openTitle();

    // Boss Practice: no banked ids on the world, no new reaches on the profile.
    const practice = await launch(c, { mode: 'solo', runKind: 'boss_practice', practiceBossId: 'boss_s1_colossus', weapons: ['wpn_spread', null], seed: 56 });
    expect(practice.boss.active).toBe(false); // the practice boss spawns on the first tick of its segment
    internalsOf(c).stepWorldOnce(practice, 0, 0);
    expect(practice.boss.active).toBe(true);
    expect(practice.economy.bankedRewards.reachedBossIds).toEqual([]);
    expect(c.hudStore.getSnapshot().banner?.kind).toBe('boss_warning');
    expect(c.hudStore.getSnapshot().banner?.subtitle).not.toContain('ENEMY_');
  });

  it('runReplayJson rejects a mismatched simSchemaVersion / contentHash before stepping and flags a rejected draft command', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 57 });
    const world = dbg().getWorldState()!;
    for (let i = 0; i < 30; i++) internalsOf(c).stepWorldOnce(world, 0, 0);
    await internalsOf(c).handleSortieEnd('abort');
    const json = c.exportReplayJson()!;
    expect(dbg().runReplayJson(json)).toMatchObject({ ok: true, tick: 30, mismatchTick: -1 });

    const parsed = JSON.parse(json) as Record<string, unknown>;
    // A foreign sim schema is refused by the strict V4 decoder before any stepping ever happens.
    expect(() => dbg().runReplayJson(JSON.stringify({ ...parsed, simSchemaVersion: 99 }))).toThrow(/not a ReplayFileV4/);
    expect(dbg().runReplayJson(JSON.stringify({ ...parsed, contentHash: 123 }))).toMatchObject({ ok: false, mismatchTick: 0, reason: 'schema_or_content_mismatch' });
    expect(dbg().runReplayJson(JSON.stringify({ ...parsed, finalStateHash: 7 }))).toMatchObject({ ok: false, mismatchTick: 30, expectedHash: 7 });
    const replay = decodeReplayJson(json);
    expect(replay.launchSpec).toEqual(internalsOf(c).activeLaunchSpec);
    // A recorded but unappliable draft command (no Refit Bay open at tick 5) fails verification with the reason.
    expect(dbg().runReplayJson(JSON.stringify({ ...parsed, draftCommands: [{ atTick: 5, pilot: 0, action: 'pick_0' }] }))).toMatchObject({ ok: false, mismatchTick: 5, reason: expect.stringContaining('rejected draft command') });
    // An unknown command action never passes the strict V4 decoder at all.
    expect(() => dbg().runReplayJson(JSON.stringify({ ...parsed, draftCommands: [{ atTick: 5, pilot: 0, action: 'bogus' }] }))).toThrow(/not a ReplayFileV4/);
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Multi-tab checkpoint lease                                            */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('Tab B can neither discard nor overwrite Tab A’s live checkpoint; Tab A keeps its lease and settles in full', async () => {
    const storages: IndexedDBStorageV4[] = [];
    try {
      // Two durable adapters over the same database (two tabs). `bootOverDb` never wipes it: a
      // `deleteDatabase` would fire `onversionchange` and close the adapters' connections.
      await wipeDb();
      const storageA = await IndexedDBStorageV4.open({ arbitrationMs: 5 });
      storages.push(storageA);
      const tabA = await bootOverDb({ disableRenderer: true, storage: storageA });
      const internalA = internalsOf(tabA);
      dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 61 });
      const worldA = dbg().getWorldState()!;
      addScore(worldA, 1_200, CONTENT_REGISTRY);
      internalA.commitSectorCheckpoint(worldA);
      await internalA.queuedWrites;
      const ownerRunId = internalA.runId;
      expect(await storageA.peekCheckpoint()).toMatchObject({ ownerRunId, nextSectorId: 'sec_1_emerald_foothills' });
      const dbgA = dbg(); // Tab A's own bridge (Tab B re-mounts the global alias below)

      const storageB = await IndexedDBStorageV4.open({ arbitrationMs: 5 });
      storages.push(storageB);
      const tabB = await bootOverDb({ disableRenderer: true, storage: storageB });
      const internalB = internalsOf(tabB);
      const snapB0 = tabB.hudStore.getSnapshot();
      expect(snapB0.hasCheckpoint).toBe(true);
      expect(snapB0.runCheckpoint?.nextSectorId).toBe('sec_1_emerald_foothills');

      tabB.actions.discardCheckpoint();
      await internalB.queuedWrites;
      expect(await storageB.peekCheckpoint()).toMatchObject({ ownerRunId });
      expect((await storageB.loadProfile())!.settledRunIds).not.toContain(ownerRunId);
      const snapB = tabB.hudStore.getSnapshot();
      expect(snapB.tabLockConflict).toBe(true);
      expect(snapB.storageWarning).toMatch(/Another tab is currently flying this sortie/);
      expect(snapB.hasCheckpoint).toBe(true);
      expect(internalB.checkpoint?.ownerRunId).toBe(ownerRunId);
      // Tab B cannot resume the lease either.
      tabB.actions.resumeCheckpoint();
      await internalB.queuedWrites;
      expect(tabB.hudStore.getSnapshot().screen).toBe('title');
      expect(tabB.hudStore.getSnapshot().tabLockConflict).toBe(true);

      // Tab A keeps its lease (a further checkpoint write stays clean) and settles with the FULL payout.
      internalA.commitSectorCheckpoint(worldA);
      await internalA.queuedWrites;
      expect(tabA.hudStore.getSnapshot().storageWarning).toBeNull();
      expect(tabA.hudStore.getSnapshot().tabLockConflict).toBe(false);
      addScore(worldA, 800, CONTENT_REGISTRY);
      await dbgA.forceSettleSector1ForTest({ fullDismantle: true });
      await internalA.settlePromise;
      await internalA.queuedWrites;
      const snapA = tabA.hudStore.getSnapshot();
      expect(snapA.debrief?.outcome).toBe('victory');
      expect(snapA.debrief?.score).toBeGreaterThanOrEqual(2_000);
      expect(snapA.profileV4.highScores[0]?.score).toBe(snapA.debrief?.score);
      expect(snapA.profileV4.settledRunIds).toContain(ownerRunId);
      expect(await storageA.peekCheckpoint()).toBeNull();
      // Tab B now sees the settled save (no checkpoint) after its next refresh.
      tabB.actions.discardCheckpoint();
      await internalB.queuedWrites;
      expect(tabB.hudStore.getSnapshot().tabLockConflict).toBe(false);
      expect(tabB.hudStore.getSnapshot().hasCheckpoint).toBe(false);
    } finally {
      for (const storage of storages) storage.close();
    }
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Storage failure + close-flush                                         */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('WT5-Rem P0-1: a failed settlement stays unresolved across unrelated writes, rejects desktop close-flush, and is retried once storage recovers', async () => {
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
    const c = await bootFresh({ hostWindow, disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    expect(hostWindow.bindCloseFlush).toHaveBeenCalledTimes(1);
    expect(closeHandler).not.toBeNull();

    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 501 });
    addScore(dbg().getWorldState()!, 2_500, CONTENT_REGISTRY);
    const firstRunId = internal.runId;
    const realCommit = internal.storage!.commitSortieSettlement.bind(internal.storage!);
    const settleSpy = vi.spyOn(internal.storage!, 'commitSortieSettlement');
    settleSpy.mockRejectedValue(new Error('disk full on payout'));
    await internal.handleSortieEnd('victory');
    expect(c.hudStore.getSnapshot().profileV4.highScores).toEqual([]);
    expect(c.hudStore.getSnapshot().storageWarning).toContain('disk full on payout');

    // Unrelated succeeding writes (a settings toggle, a plane pick) never clear the unresolved payout error.
    c.actions.updateSettings({ muted: true });
    c.actions.selectWeapon(0, 'wpn_beam');
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().profileV4.settings.muted).toBe(true);
    expect(c.hudStore.getSnapshot().storageWarning).toContain('disk full on payout');
    await expect(closeHandler!()).rejects.toThrow('disk full on payout');

    // A different run settling (or failing) never wipes Run 1's retained payout request.
    settleSpy.mockImplementation(async (req) => {
      if ((req as { readonly runId?: string }).runId === firstRunId) throw new Error('disk full on payout');
      return realCommit(req);
    });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 502 });
    await internal.handleSortieEnd('abort');
    expect(c.hudStore.getSnapshot().profileV4.settledRunIds).not.toContain(firstRunId);
    await expect(closeHandler!()).rejects.toThrow('disk full on payout');

    // Once storage recovers, close-flush retries Run 1's retained settlement and only then resolves.
    settleSpy.mockRestore();
    await expect(closeHandler!()).resolves.toBeUndefined();
    const persisted = (await internal.storage!.loadProfile())!;
    expect(persisted.settledRunIds).toContain(firstRunId);
    expect(persisted.highScores.some((h) => h.score >= 2_500)).toBe(true);
    expect(persisted.practiceSnapshots.wpn_spread).toMatchObject({ upgradeMask: 0, modules: [] });
    expect(c.hudStore.getSnapshot().storageWarning).toBeNull();

    c.destroy();
    expect(unbindClose).toHaveBeenCalledTimes(1);
  });

  it('WT5-Rem P0-2: close-flush drains newly enqueued writes while an earlier write is in flight', async () => {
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
    const c = await bootFresh({ hostWindow, disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    const realCommit = internal.storage!.commitProfileMutation.bind(internal.storage!);
    let resolveA!: () => void;
    let resolveB!: () => void;
    const gateA = new Promise<void>((res) => {
      resolveA = res;
    });
    const gateB = new Promise<void>((res) => {
      resolveB = res;
    });
    let callCount = 0;
    vi.spyOn(internal.storage!, 'commitProfileMutation').mockImplementation(async (fn) => {
      callCount += 1;
      if (callCount === 1) await gateA;
      else if (callCount === 2) await gateB;
      return realCommit(fn);
    });

    c.actions.selectWeapon(0, 'wpn_flamer'); // write A
    let flushDone = false;
    const flushPromise = closeHandler!().then(() => {
      flushDone = true;
    });
    c.actions.updateSettings({ muted: true }); // write B enqueued while A is in flight
    resolveA();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(flushDone).toBe(false);
    resolveB();
    await flushPromise;
    expect(flushDone).toBe(true);
    const persisted = (await internal.storage!.loadProfile())!;
    expect(persisted.lastP1Weapon).toBe('wpn_flamer');
    expect(persisted.settings.muted).toBe(true);
  });

  it.each(['lands', 'fails'])('close-flush started on an idle queue waits for an abort settlement queued a microtask later (write %s)', async (result) => {
    let closeHandler!: () => Promise<void>;
    const hostWindow: HostWindowAdapter = {
      toggleFullscreen: vi.fn(async () => true),
      isFullscreen: vi.fn(async () => false),
      saveTextFile: vi.fn(async () => undefined),
      bindCloseFlush: vi.fn((fn) => {
        closeHandler = fn;
        return () => undefined;
      }),
    };
    const c = await bootFresh({ hostWindow, disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 503 });
    const runId = internal.runId;
    await internal.queuedWrites;

    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const realCommit = internal.storage!.commitSortieSettlement.bind(internal.storage!);
    const commit = vi.spyOn(internal.storage!, 'commitSortieSettlement').mockImplementation(async (req) => {
      await gate;
      if (result === 'fails') throw new Error('disk full on close');
      return realCommit(req);
    });

    let closed = false;
    const close = closeHandler().finally(() => { closed = true; });
    close.catch(() => undefined);
    queueMicrotask(() => c.abortToFlightDeck());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(closed).toBe(false);

    release();
    if (result === 'fails') {
      await expect(close).rejects.toThrow('disk full on close');
      expect(commit).toHaveBeenCalledTimes(2); // the settlement itself, then one bounded retry
    } else {
      await close;
      expect((await internal.storage!.loadProfile())!.settledRunIds).toContain(runId);
    }
  });

  it('WT3-Rem P1-3: interleaved profile mutation + updateSettings stays monotonic (no toggle flicker) and a failed trailing write rolls back HUD & services', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    const realCommit = internal.storage!.commitProfileMutation.bind(internal.storage!);
    let resolveFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      resolveFirst = r;
    });
    let resolveSecond!: () => void;
    const secondGate = new Promise<void>((r) => {
      resolveSecond = r;
    });
    let callIdx = 0;
    let resolveFirstDone!: () => void;
    const firstDone = new Promise<void>((r) => {
      resolveFirstDone = r;
    });
    const commitSpy = vi.spyOn(internal.storage!, 'commitProfileMutation').mockImplementation(async (fn) => {
      callIdx += 1;
      if (callIdx === 1) {
        await firstGate;
        const res = await realCommit(fn);
        resolveFirstDone();
        return res;
      }
      if (callIdx === 2) await secondGate;
      return realCommit(fn);
    });

    // A plane pick is in flight while the user toggles reducedFlash: true.
    c.actions.selectWeapon(0, 'wpn_flamer');
    const observed: boolean[] = [];
    const unsubscribe = c.hudStore.subscribe(() => {
      observed.push(c.hudStore.getSnapshot().profileV4.settings.reducedFlash);
    });
    c.actions.updateSettings({ reducedFlash: true });
    expect(observed).toEqual([true]);

    // The pick write completes FIRST with the stale `reducedFlash: false` from storage: no flicker.
    resolveFirst();
    await firstDone;
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(c.hudStore.getSnapshot().profileV4.lastP1Weapon).toBe('wpn_flamer');
    expect(c.hudStore.getSnapshot().profileV4.settings.reducedFlash).toBe(true);
    expect(observed).toEqual([true, true]);
    resolveSecond();
    await internal.queuedWrites;
    unsubscribe();
    expect(observed).toEqual([true, true, true]);
    const persisted = (await internal.storage!.loadProfile())!;
    expect(persisted.settings.reducedFlash).toBe(true);
    expect(persisted.lastP1Weapon).toBe('wpn_flamer');
    commitSpy.mockRestore();

    // A failed trailing settings write rolls back the HUD and re-applies to renderer, audio and inputPoller.
    const setAccessibility = vi.fn();
    internal.renderer = { setAccessibility, dispose: vi.fn() } as unknown as PixiRenderer;
    const setVolumes = vi.spyOn(internal.audio, 'setVolumes');
    const setDeadzone = vi.spyOn(internal.inputPoller, 'setDeadzone');
    const setKeyBindings = vi.spyOn(internal.inputPoller, 'setKeyBindings');
    const prevDeadzone = c.hudStore.getSnapshot().profileV4.settings.stickDeadzone;
    vi.spyOn(internal.storage!, 'commitProfileMutation').mockRejectedValueOnce(new Error('settings boom'));
    c.actions.updateSettings({ muted: true, stickDeadzone: 0.35, reducedFlash: false });
    await internal.queuedWrites;
    const afterFail = c.hudStore.getSnapshot().profileV4.settings;
    expect(afterFail.muted).toBe(false);
    expect(afterFail.reducedFlash).toBe(true);
    expect(afterFail.stickDeadzone).toBe(prevDeadzone);
    expect(setAccessibility).toHaveBeenLastCalledWith(expect.objectContaining({ reducedFlash: true }));
    expect(setVolumes).toHaveBeenLastCalledWith(expect.objectContaining({ muted: false }));
    expect(setDeadzone).toHaveBeenLastCalledWith(prevDeadzone);
    expect(setKeyBindings).toHaveBeenCalled();
    expect(c.hudStore.getSnapshot().storageWarning).toContain('settings boom');
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Renderer gating                                                         */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('WT5-Rem P0-3: Launch and Resume stay paused until mountCanvas + prepareSector complete; setPaused(false) cannot unpause early', async () => {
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
      storage: memStorage(),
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
          resetVfx: vi.fn(),
          onSimTick: vi.fn(),
          render: vi.fn(),
          dispose: vi.fn(),
        }) as unknown as PixiRenderer,
    });
    const internal = internalsOf(c);
    // Launching from Title BEFORE mountCanvas keeps FixedLoop paused (zero pre-mount tick).
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    expect(c.hudStore.getSnapshot().screen).toBe('combat');
    expect(internal.loop.isPaused()).toBe(true);
    c.actions.setPaused(false);
    expect(internal.loop.isPaused()).toBe(true);

    // Mounting with async init + async prepareSector keeps the loop paused until BOTH resolve.
    deferInit = true;
    deferPrepare = true;
    const host = document.createElement('div');
    c.mountCanvas(host);
    expect(prepareSectorSpy).toHaveBeenCalledTimes(1);
    expect(prepareSectorSpy).toHaveBeenCalledWith('sec_1_emerald_foothills', 0);
    expect(internal.loop.isPaused()).toBe(true);
    c.actions.setPaused(false);
    expect(internal.loop.isPaused()).toBe(true);
    resolveInit(true);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(internal.loop.isPaused()).toBe(true); // prepareSector still pending
    resolvePrepare();
    await new Promise<void>((res) => setTimeout(res, 0));
    expect(internal.loop.isPaused()).toBe(false);

    // Checkpoint Resume from Title (after unmount) stays paused until mountCanvas + prepareSector finish.
    addScore(dbg().getWorldState()!, 500, CONTENT_REGISTRY);
    internal.commitSectorCheckpoint(dbg().getWorldState()!);
    await internal.queuedWrites;
    c.mountCanvas(null);
    c.actions.openTitle();
    expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(true);
    prepareSectorSpy.mockClear();
    c.actions.resumeCheckpoint();
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().screen).toBe('combat');
    expect(internal.loop.isPaused()).toBe(true);
    deferInit = false;
    deferPrepare = true;
    c.mountCanvas(host);
    expect(prepareSectorSpy).toHaveBeenCalledTimes(1);
    expect(internal.loop.isPaused()).toBe(true);
    resolvePrepare();
    await new Promise<void>((res) => setTimeout(res, 0));
    expect(internal.loop.isPaused()).toBe(false);
  });

  it('WT5-Rem P0-4: both inter-sector paths (post-boss Refit Bay & skipped bay) call prepareSector ONCE before onSimTick ever sees the next sector', async () => {
    const c = await bootFresh({ storage: memStorage() });
    const internal = internalsOf(c);
    let activeSectorId: string | null = null;
    const callLog: string[] = [];
    let pendingPrepare: (() => void) | null = null;
    let asyncMode = false;
    const prepareSector = vi.fn((sectorId: string) => {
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
      if (w.timeline.sectorId !== activeSectorId) prepareSector(w.timeline.sectorId);
    });
    internal.renderer = { prepareSector, resetVfx: vi.fn(), onSimTick, render: vi.fn(), dispose: vi.fn() } as unknown as PixiRenderer;

    // Path 5: S1 boss defeated → S2 opens the post-boss Refit Bay.
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    const worldA = dbg().getWorldState()!;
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
    expect(worldA.phase).toBe('RefitOffer');
    expect(c.hudStore.getSnapshot().refitOffer.active).toBe(true);
    expect(internal.loop.isPaused()).toBe(true);
    expect(onSimTick).not.toHaveBeenCalled();
    expect(prepareSector).toHaveBeenCalledTimes(1);
    expect(prepareSector).toHaveBeenCalledWith('sec_2_azure_armada', 0);
    pendingPrepare!();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(callLog).toEqual(['prepare:start:sec_2_azure_armada', 'prepare:end:sec_2_azure_armada', 'onSimTick:sec_2_azure_armada']);
    expect(internal.loop.isPaused()).toBe(true); // bay still open
    // Closing the bay (Overhaul + Module for P1) resumes play WITHOUT a second prepareSector(S2).
    c.actions.submitDraftCommand(0, 'pick_0');
    c.actions.submitDraftCommand(0, 'pick_0');
    expect(worldA.phase).toBe('Playing');
    expect(internal.loop.isPaused()).toBe(false);
    expect(prepareSector).toHaveBeenCalledTimes(1);
    // The hand-off checkpoint is durable: the HUD publishes it once the queued write lands.
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot()).toMatchObject({ hasCheckpoint: true, runCheckpoint: { nextSectorId: 'sec_2_azure_armada' } });

    // Path 6: a skipped bay (Arcade Pure) advances S1 → S2 straight to Playing with the same single pre-warm.
    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    await internal.queuedWrites;
    asyncMode = false;
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null], arcadePure: true, seed: 60 });
    const worldB = dbg().getWorldState()!;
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
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(callLog).toEqual(['prepare:start:sec_2_azure_armada', 'prepare:end:sec_2_azure_armada', 'onSimTick:sec_2_azure_armada']);
    expect(prepareSector).toHaveBeenCalledTimes(1);
    expect(internal.loop.isPaused()).toBe(false);
  });

  it('Final Council P1: a failed prepareSector (sync throw or async reject) keeps combat paused and never forwards onSimTick', async () => {
    const onSimTick = vi.fn();
    let failMode: 'throw' | 'reject' | 'ok' = 'throw';
    const prepareSector = vi.fn(() => {
      if (failMode === 'throw') throw new Error('sector texture missing');
      if (failMode === 'reject') return Promise.reject(new Error('sector texture missing'));
      return undefined;
    });
    const c = await bootFresh({ storage: memStorage(), createRenderer: () => ({ init: async () => true, prepareSector, onSimTick, render: vi.fn(), resetVfx: vi.fn(), setCoverageOverlay: vi.fn(), dispose: vi.fn() }) as unknown as PixiRenderer });
    const internal = internalsOf(c);
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    c.mountCanvas(document.createElement('div'));
    await new Promise<void>((res) => setTimeout(res, 0));
    expect(internal.loop.isPaused()).toBe(true);
    expect(c.hudStore.getSnapshot().alertBanner).toBe('SECTOR LOAD FAILED');
    expect(internal.preparedSectorId).toBeNull();
    expect(internal.preparingSector).toBe(true);
    expect(onSimTick).not.toHaveBeenCalled();
    failMode = 'reject';
    c.mountCanvas(null);
    c.mountCanvas(document.createElement('div'));
    await new Promise<void>((res) => setTimeout(res, 0));
    expect(internal.loop.isPaused()).toBe(true);
    expect(c.hudStore.getSnapshot().alertBanner).toBe('SECTOR LOAD FAILED');
    expect(onSimTick).not.toHaveBeenCalled();
    failMode = 'ok';
    c.mountCanvas(null);
    c.mountCanvas(document.createElement('div'));
    await new Promise<void>((res) => setTimeout(res, 0));
    expect(internal.loop.isPaused()).toBe(false);
    expect(internal.preparedSectorId).toBe('sec_1_emerald_foothills');
    expect(internal.preparingSector).toBe(false);
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Host window + audio                                                  */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('WT5A (1): HostWindow wiring — F11/Alt+Enter fullscreen, Escape stays Pause, saveTextFile replay export, bindCloseFlush + destroy cleanup', async () => {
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
    const c = await bootFresh({ hostWindow, disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    expect(hostWindow.bindCloseFlush).toHaveBeenCalledTimes(1);
    expect(closeHandler).not.toBeNull();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F11', code: 'F11', cancelable: true }));
    // A held F11 auto-repeat is ignored (event.repeat) while still preventing default.
    const repeat = new KeyboardEvent('keydown', { key: 'F11', code: 'F11', cancelable: true });
    Object.defineProperty(repeat, 'repeat', { value: true });
    window.dispatchEvent(repeat);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', altKey: true, cancelable: true }));
    // F11 (first press) + Alt+Enter route through toggleFullscreen; the held F11 repeat is ignored.
    expect(hostWindow.toggleFullscreen).toHaveBeenCalledTimes(2);

    // Escape NEVER toggles fullscreen (strictly Pause).
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 62 });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', cancelable: true }));
    expect(hostWindow.toggleFullscreen).toHaveBeenCalledTimes(2);
    expect(c.hudStore.getSnapshot().paused).toBe(true);

    // downloadReplay routes through saveTextFile with a replay JSON payload.
    internal.stepWorldOnce(dbg().getWorldState()!, 0, 0);
    await internal.handleSortieEnd('abort');
    c.downloadReplay();
    expect(hostWindow.saveTextFile).toHaveBeenCalledTimes(1);
    const [fileName, payload] = (hostWindow.saveTextFile as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(fileName).toMatch(/^fire_sharker_replay_.*\.json$/);
    expect(JSON.parse(payload).finalStateHash).toBeDefined();
    expect(closeHandler).not.toBeNull();
    await expect(closeHandler!()).resolves.toBeUndefined();

    c.destroy();
    expect(unbindClose).toHaveBeenCalledTimes(1);
  });

  it('WT5A (2): OST routing, Victory/GameOver stingers not clobbered by playScreenMusic, boss phase tempo escalation, abort → bgm_debrief', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    const playMusic = vi.spyOn(internal.audio, 'playMusic');
    const setTempo = vi.spyOn(internal.audio, 'setTempoScale');

    c.actions.openTitle();
    expect(playMusic).toHaveBeenLastCalledWith('bgm_title');
    expect(internal.activeLaunchSpec).toBeNull();

    // Campaign launch plays the Sector 1 track and resets tempo to 1.0.
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    expect(playMusic).toHaveBeenLastCalledWith('bgm_sector1');
    expect(setTempo).toHaveBeenLastCalledWith(1.0);

    // The S1 boss segment opens: the warning fires and the boss spawns, switching to bgm_boss1 with phase tempo 1.0 → 1.07 → 1.15.
    const world = dbg().getWorldState()!;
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

    // Victory plays bgm_victory (chaining to bgm_debrief), resets tempo, and playScreenMusic() must NOT clobber it.
    playMusic.mockClear();
    await internal.handleSortieEnd('victory');
    expect(setTempo).toHaveBeenLastCalledWith(1.0);
    expect(playMusic).toHaveBeenCalledWith('bgm_victory');
    playMusic.mockClear();
    internal.playScreenMusic();
    expect(playMusic).not.toHaveBeenCalled();
    // Leaving the debrief (openTitle) clears the stinger guard and plays bgm_title.
    c.actions.openTitle();
    expect(playMusic).toHaveBeenLastCalledWith('bgm_title');

    // Game Over plays bgm_gameover; an abort plays bgm_debrief directly; Classic runs use the Classic stingers.
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null], seed: 63 });
    await internal.handleSortieEnd('game_over');
    expect(playMusic).toHaveBeenCalledWith('bgm_gameover');
    c.actions.openTitle();
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null], campaignMode: 'classic', seed: 64 });
    expect(playMusic).toHaveBeenLastCalledWith('bgm_classic_s1');
    await internal.handleSortieEnd('victory');
    expect(playMusic).toHaveBeenCalledWith('bgm_classic_victory');
    c.actions.openTitle();
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null], seed: 65 });
    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    expect(playMusic).toHaveBeenCalledWith('bgm_debrief');
  });

  it('WT1-Rem Audio P1: abortToFlightDeck and restartSortie clear pending delayed SFX so sector_clear never leaks into the debrief / title', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    const clearSpy = vi.spyOn(internal.audio, 'clearPendingDelayed');
    c.actions.restartSortie();
    await internal.settlePromise;
    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockClear();
    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    expect(clearSpy).toHaveBeenCalled();
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Banners                                                               */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('WT3A (5): Arcade Banner HUD lifecycle (sector_start, miniboss_caution, boss_warning, boss_phase, sector_clear) + audioAlertBanners toggle + Boss Practice skip', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    const world = dbg().getWorldState()!;
    internal.stepWorldOnce(world, 0, 0);
    expect(c.hudStore.getSnapshot().banner).toMatchObject({ kind: 'sector_start', headline: 'EMERALD FOOTHILLS', subtitle: 'ACT I // SECTOR 01', ticksRemaining: 135, totalTicks: 135, audioCaption: '[CHIME]' });
    expect(c.hudStore.getSnapshot().alertBanner).toBe('[CHIME] EMERALD FOOTHILLS');

    // Disabling `audioAlertBanners` hides `alertBanner` while keeping the visual banner active.
    c.actions.updateSettings({ audioAlertBanners: false });
    expect(c.hudStore.getSnapshot().banner?.kind).toBe('sector_start');
    expect(c.hudStore.getSnapshot().alertBanner).toBeNull();
    c.actions.updateSettings({ audioAlertBanners: true });
    expect(c.hudStore.getSnapshot().alertBanner).toBe('[CHIME] EMERALD FOOTHILLS');
    for (let t = 0; t < 135; t++) internal.stepWorldOnce(world, 0, 0);
    expect(c.hudStore.getSnapshot().banner).toBeNull();
    expect(c.hudStore.getSnapshot().alertBanner).toBeNull();

    // Mini-boss segment → `miniboss_caution` (90t, [CHIME]) with a humanized callsign.
    initSectorTimeline(world, 'sec_1_emerald_foothills', 0, CONTENT_REGISTRY, 4);
    world.timeline.segmentTick = miniBossDispatchTick(world, 'sec_1_emerald_foothills', 4);
    internal.stepWorldOnce(world, 0, 0);
    expect(c.hudStore.getSnapshot().banner).toMatchObject({ kind: 'miniboss_caution', headline: 'CAUTION // ELITE UNIT', subtitle: 'IRON VANGUARD GUNSHIP', ticksRemaining: 90, totalTicks: 90, audioCaption: '[CHIME]' });
    expect(c.hudStore.getSnapshot().alertBanner).toBe('[CHIME] CAUTION // ELITE UNIT');

    // Boss segment → `boss_warning` (120t, [KLAXON]) with the codename subtitle.
    initSectorTimeline(world, 'sec_1_emerald_foothills', 0, CONTENT_REGISTRY, 7);
    internal.stepWorldOnce(world, 0, 0);
    expect(c.hudStore.getSnapshot().banner).toMatchObject({ kind: 'boss_warning', headline: 'WARNING!', subtitle: 'COLOSSUS // SIEGE CHARGER', ticksRemaining: 120, totalTicks: 120, audioCaption: '[KLAXON]' });
    expect(c.hudStore.getSnapshot().alertBanner).toBe('[KLAXON] WARNING!');

    // Boss phase shift → `boss_phase` (48t, [KLAXON]).
    for (let t = 0; t < 125; t++) internal.stepWorldOnce(world, 0, 0);
    const core = world.pools.enemies.find((e) => e.active && e.uid === world.boss.coreUid)!;
    core.hpSub = Math.floor(core.maxHpSub * 0.6);
    internal.stepWorldOnce(world, 0, 0);
    expect(c.hudStore.getSnapshot().banner).toMatchObject({ kind: 'boss_phase', ticksRemaining: 48, totalTicks: 48, audioCaption: '[KLAXON]' });

    // Boss defeat → `sector_clear` (164t, [FANFARE]).
    core.hpSub = 0;
    internal.stepWorldOnce(world, 0, 0);
    expect(c.hudStore.getSnapshot().banner).toMatchObject({ kind: 'sector_clear', headline: 'SECTOR 01 CLEAR', ticksRemaining: 164, totalTicks: 164, audioCaption: '[FANFARE]' });
    expect(c.hudStore.getSnapshot().alertBanner).toBe('[FANFARE] SECTOR 01 CLEAR');

    // Boss Practice skips `sector_start` (the boss warning is the first banner).
    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    await internal.queuedWrites;
    await dbg().setProfileV4({ reachedBossIds: ['boss_s1_colossus'] });
    const pw = await launch(c, { mode: 'solo', runKind: 'boss_practice', practiceBossId: 'boss_s1_colossus', weapons: ['wpn_spread', null] });
    internal.stepWorldOnce(pw, 0, 0);
    expect(c.hudStore.getSnapshot().banner?.kind).toBe('boss_warning');
    expect(c.hudStore.getSnapshot().banner?.kind).not.toBe('sector_start');
  });

  it('WT3-Rem P1-2: miniboss_warning maps every sector mini-boss to a human-readable callsign (never raw ENEMY_* ids)', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 1201 });
    const world = dbg().getWorldState()!;
    const cases: ReadonlyArray<readonly [CampaignSectorId, number, string]> = [
      ['sec_1_emerald_foothills', 4, 'IRON VANGUARD GUNSHIP'],
      ['sec_2_azure_armada', 3, 'ARMADA COMMAND DESTROYER'],
      ['sec_3_foundry_rail', 4, 'ARMORED SIEGE LOCOMOTIVE'],
      ['sec_4_scorched_dune', 4, 'DUNE FORTRESS GUNSHIP'],
      ['sec_5_frostbound_perimeter', 4, 'PERMAFROST INTERCEPTOR'],
      ['sec_6_sky_citadel', 4, 'CITADEL ESCORT FRIGATE'],
    ];
    for (const [sectorId, segIdx, expectedSubtitle] of cases) {
      const sectorIndex = campaignSectorIndexOf(CONTENT_REGISTRY, sectorId);
      initSectorTimeline(world, sectorId, sectorIndex, CONTENT_REGISTRY, segIdx);
      world.timeline.segmentTick = miniBossDispatchTick(world, sectorId, segIdx);
      internal.stepWorldOnce(world, 0, 0);
      const banner = c.hudStore.getSnapshot().banner;
      expect(banner, sectorId).toMatchObject({ kind: 'miniboss_caution', headline: 'CAUTION // ELITE UNIT', subtitle: expectedSubtitle });
      expect(banner?.subtitle).not.toContain('ENEMY_');
    }
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Restart cancellation + HUD pilot snapshot                             */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('WT5-Rem P1-1: abortToFlightDeck / openTitle cancels a pending async restartSortie continuation', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    const realSettle = internal.storage!.commitSortieSettlement.bind(internal.storage!);
    let releaseSettle!: () => void;
    const settleGate = new Promise<void>((res) => {
      releaseSettle = res;
    });
    vi.spyOn(internal.storage!, 'commitSortieSettlement').mockImplementationOnce(async (req) => {
      await settleGate;
      return realSettle(req);
    });
    c.actions.restartSortie();
    c.actions.abortToFlightDeck();
    expect(c.hudStore.getSnapshot().screen).toBe('title');
    releaseSettle();
    await internal.settlePromise;
    await internal.queuedWrites;
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(c.hudStore.getSnapshot().screen).toBe('title');
    expect(dbg().getWorldState()).toBeNull();
    expect(c.hudStore.getSnapshot().profileV4.settledRunIds).toHaveLength(1);

    // Same for openTitle while a restart settlement is in flight.
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null], seed: 66 });
    let releaseSecond!: () => void;
    let markSecondStarted!: () => void;
    const secondStarted = new Promise<void>((res) => {
      markSecondStarted = res;
    });
    vi.spyOn(internal.storage!, 'commitSortieSettlement').mockImplementationOnce(async (req) => {
      markSecondStarted();
      await new Promise<void>((res) => {
        releaseSecond = res;
      });
      return realSettle(req);
    });
    c.actions.restartSortie();
    await secondStarted; // the restart settlement is in flight before the user leaves
    c.actions.openTitle();
    releaseSecond();
    await internal.settlePromise;
    await internal.queuedWrites;
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(c.hudStore.getSnapshot().screen).toBe('title');
    expect(dbg().getWorldState()).toBeNull();
  });

  it('WT5-Rem P1-2: startSortie awaits pending profile commits before freezing LaunchRunSpec and respects transitionSeq cancellation', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    await dbg().setProfileV4({ clearedBossIds: ['boss_s4_twin_leviathan'] });
    const realCommit = internal.storage!.commitProfileMutation.bind(internal.storage!);
    let releasePick!: () => void;
    const pickGate = new Promise<void>((res) => {
      releasePick = res;
    });
    const spy = vi.spyOn(internal.storage!, 'commitProfileMutation').mockImplementationOnce(async (fn) => {
      await pickGate;
      return realCommit(fn);
    });
    // Pick a plane and immediately launch before the commit settles.
    c.actions.selectWeapon(0, 'wpn_flamer');
    c.actions.startSortie({ mode: 'solo', runKind: 'drop_in', startSectorId: 'sec_5_frostbound_perimeter' });
    expect(dbg().getWorldState()).toBeNull();
    releasePick();
    await internal.queuedWrites;
    for (let i = 0; i < 4; i++) await Promise.resolve();
    const world = dbg().getWorldState()!;
    expect(world.players[0].weaponId).toBe('wpn_flamer');
    expect(world.timeline.sectorId).toBe('sec_5_frostbound_perimeter');
    expect(internal.activeLaunchSpec?.weapons).toEqual(['wpn_flamer', null]);

    // Cancellation: navigating away while startSortie awaits a commit cancels the launch.
    c.actions.openTitle();
    let releaseSecond!: () => void;
    let markSecondStarted!: () => void;
    const secondStarted = new Promise<void>((res) => {
      markSecondStarted = res;
    });
    spy.mockImplementationOnce(async (fn) => {
      markSecondStarted();
      await new Promise<void>((res) => {
        releaseSecond = res;
      });
      return realCommit(fn);
    });
    c.actions.selectWeapon(0, 'wpn_beam');
    c.actions.startSortie({ mode: 'solo', weapons: ['wpn_beam', null] });
    expect(dbg().getWorldState()).toBeNull();
    await secondStarted; // the pick commit is in flight, startSortie is parked behind it
    c.actions.openTitle();
    releaseSecond();
    await internal.queuedWrites;
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(c.hudStore.getSnapshot().screen).toBe('title');
    expect(dbg().getWorldState()).toBeNull();
  });

  it('Final Council P1-1 & P1-2: PilotHudSnapshot publishes the live weapon-bound plane, Overhaul / Module build and the shield-charge recharge in Boss Practice', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    await dbg().setProfileV4({ reachedBossIds: ['boss_s1_colossus'], practiceSnapshots: { wpn_flamer: { weaponId: 'wpn_flamer', weaponLevel: 6, upgradeMask: 0b011, modules: ['sys_focus_tractor'] } } });
    const world = await launch(c, { mode: 'solo', runKind: 'boss_practice', practiceBossId: 'boss_s1_colossus', practicePhase: 1, weapons: ['wpn_flamer', null], useLastBuild: true });
    internalsOf(c).stepWorldOnce(world, 0, 0);
    internalsOf(c).stepWorldOnce(world, 0, 0);
    const snap = c.hudStore.getSnapshot();
    expect(snap.pilots[0]).toMatchObject({
      pilot: 0,
      active: true,
      weaponId: 'wpn_flamer',
      weaponLevel: 6, // MY LAST BUILD level (the par floor only applies to the launch spec)
      maxWeaponLevel: 6,
      upgradeMask: 0b011,
      modules: ['sys_focus_tractor'],
      moduleRerollsRemaining: 1,
    });
    expect(snap.pilots[0].combatStats).toEqual(world.players[0].combatStats);
    expect(snap.pilots[0].minChargeRechargeTicks).toBe(MIN_CHARGE_RECHARGE_TICKS_V4); // base 40s recharge (no Mirror in v0.7)
    expect(snap.pilots[0].shieldCharges).toBe(world.players[0].shieldCharges);
    expect(snap.pilots[0].maxShieldCharges).toBe(world.players[0].combatStats.maxShieldCharges);
    expect(snap.pilots[1].active).toBe(false);
    expect(snap.pilots[1].status).toBe('SittingOut');
  });

  it('v0.5: PilotHudSnapshot.focusHeld tracks live DODGE input and immediately clears to false when paused', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_flamer', startWeaponLevel: 4, seed: 505 });
    const w = dbg().getWorldState()!;
    internal.stepWorldOnce(w, 0, 0);
    internal.stepWorldOnce(w, 0, 0);
    expect(c.hudStore.getSnapshot().pilots[0].focusHeld).toBe(false);
    internal.stepWorldOnce(w, INPUT_BIT.FOCUS | INPUT_BIT.FIRE, 0);
    internal.stepWorldOnce(w, INPUT_BIT.FOCUS | INPUT_BIT.FIRE, 0);
    expect((w.players[0].prevInputMask & INPUT_BIT.FOCUS) !== 0).toBe(true);
    expect(c.hudStore.getSnapshot().pilots[0].focusHeld).toBe(true);
    c.actions.setPaused(true);
    expect(c.hudStore.getSnapshot().pilots[0].focusHeld).toBe(false);
    c.actions.setPaused(false);
    internal.stepWorldOnce(w, INPUT_BIT.FIRE, 0);
    internal.stepWorldOnce(w, INPUT_BIT.FIRE, 0);
    expect(c.hudStore.getSnapshot().pilots[0].focusHeld).toBe(false);
  });

  it('WT3A (2): accepts injected StorageV4Service via GameControllerOptions.storage and leaves caller-owned storage open on dispose', async () => {
    const storage = memStorage();
    const c = new GameController({ disableRenderer: true, storage });
    controllers.push(c);
    await c.init();
    expect(c.hudStore.getSnapshot().profileV4.schemaVersion).toBe(4);
    await dbg().setProfileV4({ lastP1Weapon: 'wpn_beam' });
    expect((await storage.loadProfile())!.lastP1Weapon).toBe('wpn_beam');
    const closeSpy = vi.spyOn(storage, 'close');
    c.dispose();
    expect(closeSpy).not.toHaveBeenCalled();
    storage.close();
  });

  it('HUD snapshot publishes refitOffer as a deep copy (never aliasing the live sim arrays)', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 70 });
    const world = dbg().getWorldState()!;
    expect(openSectorRefitOffer(world, CONTENT_REGISTRY, 0)).toBe(true);
    internalsOf(c).stepWorldOnce(world, 0, 0);
    const offer = c.hudStore.getSnapshot().refitOffer;
    expect(offer.pilots[0].overhaulOptions).not.toBe(world.refitOffer.pilots[0].overhaulOptions);
    expect(offer.pilots[0].overhaulOptions).toEqual(world.refitOffer.pilots[0].overhaulOptions);
    expect(offer.pilots[0].slotQueue).not.toBe(world.refitOffer.pilots[0].slotQueue);
  });

  it('the controller owns no retired actions (Hangar / Retrofit / Mirror / Contract / Airframe / Livery)', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const actions = c.actions as unknown as Record<string, unknown>;
    for (const gone of [
      'openHangar',
      'abortToHangar',
      'submitRetrofitAction',
      'submitDraftPick',
      'upgradeMirrorNode',
      'setLoadout',
      'clearContract',
      'armContract',
      'updatePilotLoadout',
      'equipModule',
      'craftEvolution',
      'unlockAirframe',
      'selectAirframe',
      'unlockMasteryNode',
      'savePreset',
      'applyPreset',
      'purchaseLivery',
      'equipLivery',
      'importClassicRom',
    ]) {
      expect(actions[gone], gone).toBeUndefined();
    }
    const snap = c.hudStore.getSnapshot() as unknown as Record<string, unknown>;
    for (const gone of ['save', 'saveV3', 'hangarFocusTarget', 'draftOffer', 'retrofitOffer', 'mirrorNodes', 'hasResumableCheckpoint', 'checkpointSectorName']) {
      expect(snap[gone], gone).toBeUndefined();
    }
  });

  it('reports the final tick and unsigned simulation hash to the relay', async () => {
    const { c, internal, world } = await bootWithBankedCheckpoint();
    const finished = vi.fn();
    Object.assign(c, { online: { finished, close: vi.fn(), view: { pilot: 1 } } });
    const hash = computeStateHash(world);
    await internal.handleSortieEnd('victory');
    expect(finished).toHaveBeenCalledWith(world.tick, hash >>> 0);
    expect(finished).toHaveBeenCalledOnce();
  });

  it('returns null and skips download for an over-limit marathon replay', async () => {
    const { c, internal } = await bootWithBankedCheckpoint();
    await internal.handleSortieEnd('victory');
    expect(c.exportReplayJson()).toBeTruthy();
    internal.lastReplay!.inputs.length = (MAX_REPLAY_TICKS + 1) * 2;
    expect(c.exportReplayJson()).toBeNull();
    expect(() => c.downloadReplay()).not.toThrow();
  });

  it('keeps local co-op on the current screen when a second input source is missing', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ mode: 'coop', p2Weapon: 'wpn_beam' });
    const internal = internalsOf(c);
    internal.commitSectorCheckpoint(dbg().getWorldState()!);
    await internal.queuedWrites;
    c.actions.restartSortie();
    expect(internal.settlePromise).toBeNull();
    c.actions.openTitle();
    c.actions.resumeCheckpoint();
    await internal.queuedWrites;
    expect(dbg().getSnapshot()).toMatchObject({ screen: 'title', hasCheckpoint: true, coopInputStatus: { valid: false } });
  });

  it('uses Classic practice par, S7 boss music, and live pilot and escaped railgun HUD fields', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    await dbg().setProfileV4({ reachedBossIds: ['boss_c2_gantry', 'boss_s7_magma_behemoth', 'boss_s3_rail_fortress'] });
    const classic = await launch(c, { runKind: 'boss_practice', practiceBossId: 'boss_c2_gantry' });
    expect(classic.players[0].weaponLevel).toBe(3);
    internal.stepWorldOnce(classic, 0, 0);
    const labels = internal.bossHud(classic).parts.map((part) => part.label);
    expect(labels).toEqual(expect.arrayContaining(['TL', 'TR', 'DL', 'DR']));
    c.actions.openTitle();
    const music = vi.spyOn(internal.audio, 'playMusic');
    const caldera = await launch(c, { runKind: 'boss_practice', practiceBossId: 'boss_s7_magma_behemoth' });
    internal.stepWorldOnce(caldera, 0, 0);
    internal.playScreenMusic();
    expect(music).toHaveBeenCalledWith('bgm_boss_act');
    c.actions.openTitle();
    const rail = await launch(c, { runKind: 'boss_practice', practiceBossId: 'boss_s3_rail_fortress', practicePhase: 2 });
    internal.stepWorldOnce(rail, 0, 0);
    rail.boss.escaped = true;
    const car = rail.pools.enemies.find((e) => e.bossPartId === 'boss_s3_rail_fortress_turret_rl')!;
    car.active = false;
    Object.assign(rail.players[0], { trophyGuardUses: 1, focusCoastTicks: 8, iFrames: 22 });
    c.setPaused(true);
    const snap = dbg().getSnapshot();
    expect(snap.boss.parts.find((part) => part.label === 'RAIL')?.state).toBe('escaped');
    expect(snap.pilots[0]).toMatchObject({ trophyGuardUses: 1, focusCoastTicks: 8, iFrames: 22 });
  });

  it('reports only the remaining post-shatter Breakaway window independently of invulnerability', async () => {
    const { c, world } = await bootWithBankedCheckpoint();
    const pilot = world.players[0];
    Object.assign(pilot, { lastShatterTick: world.tick, iFrames: 0 });
    Object.assign(pilot.combatStats, { systemFlags: pilot.combatStats.systemFlags | SYS_FLAG.BREAKAWAY_MOUNTS });
    c.setPaused(true);
    expect(c.hudStore.getSnapshot().pilots[0].breakawayTicks).toBe(SYSTEM_MODULE_PARAMS.breakawayDurationTicks);
    world.tick += SYSTEM_MODULE_PARAMS.breakawayDurationTicks;
    pilot.iFrames = 30;
    c.setPaused(false);
    expect(c.hudStore.getSnapshot().pilots[0].breakawayTicks).toBe(0);
  });

  it('pauses on context loss, repaints on restore, and sends the online pilot mask', async () => {
    let change!: (lost: boolean) => void;
    const render = vi.fn();
    const setContextLossListener = vi.fn((cb) => { change = cb; });
    const c = await bootFresh({
      storage: memStorage(),
      createRenderer: () => ({
        init: async () => true, prepareSector: vi.fn(), setCoverageOverlay: vi.fn(), resetVfx: vi.fn(),
        onSimTick: vi.fn(), render, dispose: vi.fn(), setContextLossListener, isContextLost: () => false,
      }) as unknown as PixiRenderer,
    });
    const world = await launch(c, { mode: 'solo' });
    c.mountCanvas(document.createElement('div'));
    await new Promise<void>((done) => setTimeout(done, 0));
    const internal = internalsOf(c);
    const tick = world.tick;
    render.mockClear();
    change(true);
    internal.loop.advanceFrame(0);
    internal.loop.advanceFrame(500);
    expect(world.tick).toBe(tick);
    expect(dbg().getSnapshot()).toMatchObject({ paused: true, webglContextLost: true });
    c.setPaused(false);
    expect(dbg().getSnapshot().paused).toBe(true);
    expect(render).not.toHaveBeenCalled();
    change(false);
    internal.loop.advanceFrame(600);
    expect(render).toHaveBeenCalledOnce();
    expect(internal.loop.isPaused()).toBe(true);
    c.setPaused(false);
    const hold = vi.fn();
    Object.assign(c, { online: { close: vi.fn(), hold, view: { pilot: 1, held: [false, false], finished: [false, false] } } });
    change(true);
    expect(internal.loop.isPaused()).toBe(true);
    expect(dbg().getSnapshot().paused).toBe(false);
    expect(hold).toHaveBeenLastCalledWith(true);
    change(false);
    expect(hold).toHaveBeenLastCalledWith(false);
    expect(dbg().getSnapshot().webglContextLost).toBe(false);
    // A pre-existing hold (e.g. pause/blur before GPU loss) must not be lifted by context restore.
    hold.mockClear();
    Object.assign(c, { online: { close: vi.fn(), hold, view: { pilot: 1, held: [false, true], finished: [false, false] } } });
    change(true);
    change(false);
    expect(hold).not.toHaveBeenCalled();
    internal.loop.advanceFrame(700);
    expect(render).toHaveBeenLastCalledWith(expect.objectContaining({ localPilotMask: 2 }));
    c.mountCanvas(null);
    expect(setContextLossListener).toHaveBeenLastCalledWith(null);
  });

  it('remounts a lost display after five seconds and cancels recovery on restore or exit', async () => {
    let change!: (lost: boolean) => void;
    const dispose = vi.fn();
    const prepareSector = vi.fn();
    const createRenderer = vi.fn(() => ({
      init: async () => true, prepareSector, setCoverageOverlay: vi.fn(), resetVfx: vi.fn(),
      onSimTick: vi.fn(), render: vi.fn(), dispose,
      setContextLossListener: (cb: typeof change) => { change = cb; },
    }) as unknown as PixiRenderer);
    const c = await bootFresh({ storage: memStorage(), createRenderer });
    const world = await launch(c, { mode: 'solo' });
    c.mountCanvas(document.createElement('div'));
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      change(true);
      change(false);
      await vi.advanceTimersByTimeAsync(5000);
      expect(dispose).not.toHaveBeenCalled();
      change(true);
      await vi.advanceTimersByTimeAsync(4999);
      expect(dispose).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(dispose).toHaveBeenCalledOnce();
      expect(createRenderer).toHaveBeenCalledTimes(2);
      expect(prepareSector).toHaveBeenCalledTimes(2);
      expect(internalsOf(c).preparedSectorId).toBe(world.timeline.sectorId);
      expect(c.hudStore.getSnapshot()).toMatchObject({ paused: true, webglContextLost: false });
      change(true);
      c.openTitle();
      await vi.advanceTimersByTimeAsync(5000);
      expect(createRenderer).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a trailing online pilot flying through blur after the wingmate finished', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ mode: 'coop', p2Weapon: 'wpn_beam' });
    const { loop } = internalsOf(c);
    const hold = vi.fn();
    const online = (finished: [boolean, boolean]) => ({ online: { close: vi.fn(), hold, view: { pilot: 0, held: [false, false], finished } } });
    loop.setPaused(false);

    // Both pilots still flying: blur stops the loop at once and holds the room.
    Object.assign(c, online([false, false]));
    window.dispatchEvent(new Event('blur'));
    expect(hold.mock.calls).toEqual([[true]]);
    expect(loop.isPaused()).toBe(true);

    hold.mockClear();
    loop.setPaused(false);
    Object.assign(c, online([false, true]));
    window.dispatchEvent(new Event('blur'));
    expect(hold).not.toHaveBeenCalled();
    expect(loop.isPaused()).toBe(false);
    expect(dbg().getSnapshot().paused).toBe(false);

    // Solo still pauses itself.
    Object.assign(c, { online: null });
    dbg().startDirectCombat({ mode: 'solo' });
    expect(loop.isPaused()).toBe(false);
    window.dispatchEvent(new Event('blur'));
    expect(loop.isPaused()).toBe(true);
    expect(dbg().getSnapshot().paused).toBe(true);
  });

  it('lets an online pilot resume after the display remounts in a hidden tab', async () => {
    let change!: (lost: boolean) => void;
    const createRenderer = vi.fn(() => ({
      init: async () => true, prepareSector: vi.fn(), setCoverageOverlay: vi.fn(), resetVfx: vi.fn(),
      onSimTick: vi.fn(), render: vi.fn(), dispose: vi.fn(),
      setContextLossListener: (cb: typeof change) => { change = cb; },
    }) as unknown as PixiRenderer);
    const c = await bootFresh({ storage: memStorage(), createRenderer });
    await launch(c, { mode: 'solo' });
    c.mountCanvas(document.createElement('div'));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const view = { pilot: 0, held: [false, false], finished: [false, false] };
    const hold = vi.fn((value: boolean) => { view.held = [value, false]; });
    Object.assign(c, { online: { close: vi.fn(), hold, view } });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      change(true);
      c.setPaused(false);
      expect(hold.mock.calls).toEqual([[true]]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(createRenderer).toHaveBeenCalledTimes(2);
      expect(internalsOf(c).preparingSector).toBe(false);
      // The absent pilot stays held until they come back and press Resume flight.
      expect(hold.mock.calls).toEqual([[true]]);
      hidden.mockReturnValue(false);
      c.setPaused(false);
      expect(hold).toHaveBeenLastCalledWith(false);

      // A visible tab releases its own hold as soon as the display is back.
      change(true);
      expect(hold).toHaveBeenLastCalledWith(true);
      await vi.advanceTimersByTimeAsync(5000);
      expect(createRenderer).toHaveBeenCalledTimes(3);
      expect(hold).toHaveBeenLastCalledWith(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the display error instead of Room paused when an online remount fails', async () => {
    let change!: (lost: boolean) => void;
    let works = true;
    const c = await bootFresh({
      storage: memStorage(),
      createRenderer: () => ({
        init: async () => works, prepareSector: vi.fn(), setCoverageOverlay: vi.fn(), resetVfx: vi.fn(),
        onSimTick: vi.fn(), render: vi.fn(), dispose: vi.fn(),
        setContextLossListener: (cb: typeof change) => { change = cb; },
      }) as unknown as PixiRenderer,
    });
    await launch(c, { mode: 'solo' });
    c.mountCanvas(document.createElement('div'));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const view = {
      pilot: 0, held: [true, false], finished: [false, false], connected: [true, true],
      status: 'playing', message: '', rttMs: null, reconnectUntil: null,
    };
    internalsOf(c).paused = true;
    Object.assign(c, { online: { close: vi.fn(), hold: vi.fn(), view } });
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const draw = () => act(() => root.render(createElement(CombatOverlays, { snapshot: c.hudStore.getSnapshot(), actions: c.actions })));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      change(true);
      draw();
      expect(host.querySelector('[aria-label="Room paused"]')).not.toBeNull();
      works = false;
      await vi.advanceTimersByTimeAsync(5000);
      draw();
      expect(host.querySelector('[aria-label="Room paused"]')).toBeNull();
      const retry = host.querySelector<HTMLButtonElement>('[data-testid="sector-load-retry"]');
      expect(retry?.disabled).toBe(false);
      expect(host.querySelector('[data-testid="sector-load-title"]')).not.toBeNull();
      works = true;
      c.actions.retrySectorLoad();
      await vi.advanceTimersByTimeAsync(0);
      draw();
      expect(host.querySelector('[data-testid="sector-load-error-overlay"]')).toBeNull();
      expect(host.querySelector('[aria-label="Room paused"]')).not.toBeNull();
    } finally {
      vi.useRealTimers();
      act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  });

  it('keeps both desktop origins read-only unless debug writes are explicitly enabled', () => {
    vi.stubEnv('DEV', false);
    vi.stubGlobal('__TAURI__', {
      core: { invoke: vi.fn() },
      window: { getCurrentWindow: () => ({
        setFullscreen: vi.fn(), isFullscreen: vi.fn(), destroy: vi.fn(), close: vi.fn(), onCloseRequested: vi.fn(),
      }) },
    });
    try {
      for (const origin of ['tauri://localhost', 'http://tauri.localhost', 'http://localhost']) {
        expect(isDebugWriteAllowed(new URL(origin) as unknown as Location)).toBe(false);
        expect(isDebugWriteAllowed(new URL(origin + '/?debug=1') as unknown as Location)).toBe(true);
      }
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it.each([false, true])('gates the campaign weaponLevel query on public builds (debug %s)', async debug => {
    const { jsdom } = globalThis as unknown as { jsdom: { reconfigure(opts: { url: string }): void } };
    const url = window.location.href;
    vi.stubEnv('DEV', false);
    try {
      jsdom.reconfigure({ url: 'https://public.example/?weaponLevel=6' + (debug ? '&debug=1' : '') });
      const c = await bootFresh({ storage: memStorage(), disableRenderer: true });
      const world = await launch(c, { mode: 'solo' });
      expect(world.rules.rewardsEnabled).toBe(true);
      expect(world.players[0].weaponLevel).toBe(debug ? 6 : 1);
    } finally {
      jsdom.reconfigure({ url });
      vi.unstubAllEnvs();
    }
  });

  it('keeps diagnostics isolated on public builds and permits explicit debug or local hosts', () => {
    vi.stubEnv('DEV', false);
    try {
      const target = { location: new URL('https://public.example/game') } as unknown as Window;
      const startDirectCombat = vi.fn();
      const world = { tick: 1 };
      const host = { startDirectCombat, getWorld: () => world, getHud: () => world } as unknown as DebugHost;
      const dispose = mountDebugBridge(host, target);
      const api = target.__FIRE_SHARKER__!;
      expect(api.getSnapshot().tick).toBe(1);
      api.getWorld()!.tick = 42;
      expect(world.tick).toBe(1);
      expect(() => api.startDirectCombat()).toThrow(/Debug writes are disabled/);
      expect(() => api.setProfileV4({})).toThrow(/Debug writes are disabled/);
      expect(startDirectCombat).not.toHaveBeenCalled();
      dispose();
      for (const url of ['http://localhost', 'http://127.0.0.1', 'http://[::1]', 'https://public.example/?debug=1']) {
        expect(isDebugWriteAllowed(new URL(url) as unknown as Location)).toBe(true);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('routes Phase 2 audio hooks: pause ducking, Module #20-23 install accent, and Trophy unlock/trigger cues', async () => {
    const c = await bootFresh({ storage: memStorage() });
    const internal = internalsOf(c);
    const duckSpy = vi.spyOn(internal.audio, 'setPauseDucked');
    const handleEventsSpy = vi.spyOn(internal.audio, 'handleEvents');

    const world = await launch(c, { mode: 'solo', weapons: ['wpn_spread', null] });
    duckSpy.mockClear();
    c.setPaused(true);
    expect(duckSpy).toHaveBeenLastCalledWith(true);
    c.setPaused(false);
    expect(duckSpy).toHaveBeenLastCalledWith(false);

    // Module #20-23 install emits audio-only avionics_activated and suppresses overlapping retrofit_selected audio
    // without mutating sim events.
    expect(openSectorRefitOffer(world, CONTENT_REGISTRY, 7)).toBe(true);
    expect(world.refitOffer.pilots[0].slotQueue[world.refitOffer.pilots[0].slotIndex]).toBe('module');
    world.refitOffer.pilots[0].moduleOptions = ['sys_focus_flywheel', 'sys_hull_heavy_plating', 'sys_tac_gold_rush'];
    const beforeSimEvents = world.events.count;
    handleEventsSpy.mockClear();
    c.actions.submitDraftCommand(0, 'pick_0');
    const draftAudioCalls = handleEventsSpy.mock.calls.flatMap(([evs]) => evs);
    expect(draftAudioCalls).toContainEqual({ type: 'avionics_activated', kind: 'sys_focus_flywheel', pilot: 0 });
    expect(draftAudioCalls.some((e) => e.type === 'retrofit_selected')).toBe(false);
    expect(world.events.events.slice(beforeSimEvents, world.events.count).some((e) => e.type === 'avionics_activated')).toBe(false);
    expect(world.events.events.slice(beforeSimEvents, world.events.count).some((e) => e.type === 'retrofit_selected')).toBe(true);

    // Rail Feast phase shift emits audio-only trophy_trigger; full dismantle on trophy boss defers trophy_unlock
    // from the boss-kill tick (buried under priority-10 boss_impact) to clear-banner age 76.
    world.players[0].upgradeMask |= 1 << CONTENT_REGISTRY.trophyBoons.trophy_rail_feast.bit;
    spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    let coreSlot = null;
    for (const en of world.pools.enemies) {
      if (!en.active || en.bossPartId === null) continue;
      if (en.bossPartId === 'boss_s1_colossus_core') {
        coreSlot = en;
      } else {
        en.hpSub = 0;
      }
    }
    expect(coreSlot).not.toBeNull();
    // Drop core below phase-2 threshold (and clear hardpoints) so stepping emits boss_phase_shift.
    coreSlot!.hpSub = Math.floor(coreSlot!.maxHpSub * 0.4);
    handleEventsSpy.mockClear();
    internal.stepWorldOnce(world, 0, 0);
    const phaseAudioCalls = handleEventsSpy.mock.calls.flatMap(([evs]) => evs);
    expect(phaseAudioCalls).toContainEqual({ type: 'boon_picked', kind: 'trophy_trigger' });
    // Now clear hit-stop & finish the core (with all hardpoints already stripped) to trigger full_dismantle.
    world.hitStopTicks = 0;
    for (const en of world.pools.enemies) {
      if (en.active && en.bossPartId !== null && en.bossPartId !== 'boss_s1_colossus_core') en.hpSub = 0;
    }
    coreSlot!.hpSub = 0;
    handleEventsSpy.mockClear();
    internal.stepWorldOnce(world, 0, 0);
    const killAudioCalls = handleEventsSpy.mock.calls.flatMap(([evs]) => evs);
    expect(killAudioCalls).not.toContainEqual({ type: 'boon_picked', kind: 'trophy_unlock' });

    // Step through hit-stop and wreck chain; trophy_unlock fires exactly once at clear-banner age 76.
    let trophyDispatchCount = 0;
    let trophyDispatchAge = -1;
    for (let i = 0; i < 120; i++) {
      handleEventsSpy.mockClear();
      internal.stepWorldOnce(world, 0, 0);
      const calls = handleEventsSpy.mock.calls.flatMap(([evs]) => evs);
      if (calls.some((e) => e.type === 'boon_picked' && e.kind === 'trophy_unlock')) {
        trophyDispatchCount++;
        trophyDispatchAge = SECTOR_CLEAR_GRACE_TICKS - world.timeline.sectorClearGraceTicks;
      }
    }
    expect(trophyDispatchCount).toBe(1);
    expect(trophyDispatchAge).toBe(76);

    c.setPaused(true);
    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    expect(duckSpy).toHaveBeenLastCalledWith(false);
  });

  it('P3-A: sets Classic OST override gain to 0.96, accelerates Core S4 boss enrage to 1.15x tempo, and cancels deferred trophy_unlock on abort', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    const classicS1Override = internal.audio.sequencer.getOggOverride('bgm_classic_s1') as { gain?: number } | null;
    expect(classicS1Override?.gain).toBeCloseTo(0.96, 6);

    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 42 });
    const world = dbg().getWorldState()!;
    const setTempoSpy = vi.spyOn(internal.audio, 'setTempoScale');
    const handleEventsSpy = vi.spyOn(internal.audio, 'handleEvents');

    // S4 boss enrageVariant > 0 accelerates tempo immediately to 1.15x even when phaseIndex < 2.
    spawnBoss(world, 'boss_s4_twin_leviathan', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    world.boss.phaseIndex = 0;
    world.boss.enrageVariant = 0;
    internal.stepWorldOnce(world, 0, 0);
    expect(internal.audio.tempoScale).toBeCloseTo(1.0, 6);

    setTempoSpy.mockClear();
    world.boss.enrageVariant = 1;
    internal.stepWorldOnce(world, 0, 0);
    expect(setTempoSpy).toHaveBeenCalledWith(1.15);
    expect(internal.audio.tempoScale).toBeCloseTo(1.15, 6);

    // Abort before clear-banner age 76 cancels any pending deferred trophy_unlock audio.
    spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    let coreSlot = null;
    for (const en of world.pools.enemies) {
      if (!en.active || en.bossPartId === null) continue;
      if (en.bossPartId === 'boss_s1_colossus_core') coreSlot = en;
      else en.hpSub = 0;
    }
    world.hitStopTicks = 0;
    coreSlot!.hpSub = 0;
    handleEventsSpy.mockClear();
    internal.stepWorldOnce(world, 0, 0);
    expect(handleEventsSpy.mock.calls.flatMap(([evs]) => evs)).not.toContainEqual({
      type: 'boon_picked',
      kind: 'trophy_unlock',
    });

    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 43 });
    const nextWorld = dbg().getWorldState()!;
    nextWorld.boss.defeated = true;
    nextWorld.boss.timedOut = false;
    nextWorld.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 76;
    handleEventsSpy.mockClear();
    internal.stepWorldOnce(nextWorld, 0, 0);
    expect(handleEventsSpy.mock.calls.flatMap(([evs]) => evs)).not.toContainEqual({
      type: 'boon_picked',
      kind: 'trophy_unlock',
    });
  });

  it('R3-Astra #1/#2: GameController resets sortie audio and configures router co-op mode across co-op and solo sorties', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    const router = internal.audio.router;

    // 2P co-op sortie: reserves 1 proc slot per pilot from tick 0 (even when only P1 procs first).
    dbg().startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', p2Weapon: 'wpn_beam', startWeaponLevel: 1, seed: 71 });
    expect(
      router.route(
        [
          { type: 'evolution_proc', kind: 'apex_saw', pilot: 0 },
          { type: 'evolution_proc', kind: 'plasma_burst', pilot: 0 },
        ],
        0,
      ).triggers,
    ).toHaveLength(1);
    expect(router.route([{ type: 'evolution_proc', kind: 'tesla_node', pilot: 1 }], 0.03).triggers).toHaveLength(1);

    // Subsequent solo sortie on the same controller/engine: resets proc history and admits 2 simultaneous P1 procs.
    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 72 });
    const soloBurst = router.route(
      [
        { type: 'evolution_proc', kind: 'apex_saw', pilot: 0 },
        { type: 'evolution_proc', kind: 'plasma_burst', pilot: 0 },
      ],
      0.04,
    );
    expect(soloBurst.triggers.map((t) => t.sfx)).toEqual(['wingman_flank_dart', 'shot_flame_max']);
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Phase 4-C Hardening regressions                                          */
  /* ──────────────────────────────────────────────────────────────────────── */

  it('O12-4 / N22-3: retries failed settlements on openTitle, startSortie, commitSectorCheckpoint and restores checkpoint on failed abort', async () => {
    const { c, internal } = await bootWithBankedCheckpoint({ seed: 901 });
    const storage = internal.storage!;
    const run1 = internal.runId;
    const settleSpy = vi.spyOn(storage, 'commitSortieSettlement').mockRejectedValueOnce(new Error('disk offline'));
    c.actions.abortToFlightDeck();
    await internal.settlePromise;
    await internal.queuedWrites;
    await Promise.resolve();
    // Non-lease failure on abort restores the resumable checkpoint on the Flight Deck.
    expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(true);
    expect(c.hudStore.getSnapshot().storageWarning).toContain('disk offline');

    // Recover storage: launching a new sortie retries the pending settlement BEFORE executeStartSortie.
    settleSpy.mockRestore();
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null], seed: 902 });
    const persisted = (await storage.loadProfile())!;
    expect(persisted.settledRunIds).toContain(run1);
    expect(c.hudStore.getSnapshot().storageWarning).toBeNull();

    // Now fail a Debrief settlement and verify openTitle() retries it when returning to the Flight Deck.
    const run2 = internal.runId;
    addScore(dbg().getWorldState()!, 3_300, CONTENT_REGISTRY);
    const spy2 = vi.spyOn(storage, 'commitSortieSettlement').mockRejectedValueOnce(new Error('io glitch'));
    await internal.handleSortieEnd('victory');
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().debrief?.rewardsBanked).toBe(false);
    spy2.mockRestore();
    c.actions.openTitle();
    await internal.queuedWrites;
    expect((await storage.loadProfile())?.settledRunIds).toContain(run2);
    expect(c.hudStore.getSnapshot().storageWarning).toBeNull();
  });

  it('N22-4 & O06-5: credits local online pilot weapon/build only, prefers P1 on same-plane local 2P, and preserves peakWeaponLevel', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    // 1. Local 2P on same plane prefers P1 build and preserves true peakWeaponLevel after level drop.
    dbg().startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', p2Weapon: 'wpn_spread', startWeaponLevel: 1, seed: 903 });
    const world = dbg().getWorldState()!;
    world.players[0].weaponLevel = 5;
    world.players[0].upgradeMask = 0b001;
    world.players[1].weaponLevel = 3;
    world.players[1].upgradeMask = 0b010;
    internal.stepWorldOnce(world, 0, 0);
    // Simulate death dropping P1 back to Lv 1 before settlement.
    world.players[0].weaponLevel = 1;
    await internal.handleSortieEnd('game_over');
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().profileV4.practiceSnapshots.wpn_spread).toMatchObject({
      weaponId: 'wpn_spread',
      weaponLevel: 5,
      upgradeMask: 0b001,
    });

    // 2. Online launch as pilot 1 (wpn_chakram) with partner pilot 0 (wpn_beam) credits [wpn_chakram, wpn_beam]
    //    and ONLY pilot 1's practice build (never overwriting partner's plane snapshot).
    const c2 = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const int2 = internalsOf(c2);
    (c2 as unknown as { online: { view: { pilot: 0 | 1; finished: [boolean, boolean]; held: [boolean, boolean]; campaign: 'core' }; hold: () => void; finished: () => void; close: () => void } }).online = {
      view: { pilot: 1, finished: [false, false], held: [false, false], campaign: 'core' },
      hold: vi.fn(),
      finished: vi.fn(),
      close: vi.fn(),
    };
    dbg().startDirectCombat({ mode: 'coop', weapon: 'wpn_beam', p2Weapon: 'wpn_chakram', startWeaponLevel: 2, seed: 904 });
    const w2 = dbg().getWorldState()!;
    w2.players[0].upgradeMask = 0b001;
    w2.players[1].upgradeMask = 0b100;
    w2.players[1].weaponLevel = 4;
    int2.stepWorldOnce(w2, 0, 0);
    w2.players[1].weaponLevel = 2;
    addScore(w2, 5_000, CONTENT_REGISTRY);
    await int2.handleSortieEnd('victory');
    await int2.queuedWrites;
    const p2 = c2.hudStore.getSnapshot().profileV4;
    expect(p2.lastP1Weapon).toBe('wpn_chakram');
    expect(p2.highScores[0]?.weaponId).toBe('wpn_chakram');
    expect(p2.practiceSnapshots.wpn_chakram).toMatchObject({ weaponId: 'wpn_chakram', weaponLevel: 4, upgradeMask: 0b100 });
    expect(p2.practiceSnapshots.wpn_beam).toBeUndefined();
  });

  it('N08-1: debrief sectorNoHit is true only on victory without boss timeout', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    // Game over with sectorNoHitValid === true still yields sectorNoHit: false.
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 905 });
    const w1 = dbg().getWorldState()!;
    w1.timeline.sectorNoHitValid = true;
    await internal.handleSortieEnd('game_over');
    expect(c.hudStore.getSnapshot().debrief?.sectorNoHit).toBe(false);

    // Victory with boss.timedOut === true yields sectorNoHit: false.
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 906 });
    const w2 = dbg().getWorldState()!;
    w2.timeline.sectorNoHitValid = true;
    w2.boss.timedOut = true;
    await internal.handleSortieEnd('victory');
    expect(c.hudStore.getSnapshot().debrief?.sectorNoHit).toBe(false);

    // Victory with sectorNoHitValid === true and !boss.timedOut yields sectorNoHit: true.
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 907 });
    const w3 = dbg().getWorldState()!;
    w3.timeline.sectorNoHitValid = true;
    w3.boss.timedOut = false;
    await internal.handleSortieEnd('victory');
    expect(c.hudStore.getSnapshot().debrief?.sectorNoHit).toBe(true);
  });

  it('O12-6: hung settlement surfaces Debrief with rewardsBanked=false after 4 s and upgrades cleanly when it settles', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
      const internal = internalsOf(c);
      const storage = internal.storage!;
      const realCommit = storage.commitSortieSettlement.bind(storage);
      let releaseCommit!: () => void;
      const gate = new Promise<void>((resolve) => { releaseCommit = resolve; });
      vi.spyOn(storage, 'commitSortieSettlement').mockImplementationOnce(async (req) => {
        await gate;
        return realCommit(req);
      });
      dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 908 });
      addScore(dbg().getWorldState()!, 4_400, CONTENT_REGISTRY);
      const endPromise = internal.handleSortieEnd('victory');
      expect(c.hudStore.getSnapshot().debrief).toBeNull();
      await vi.advanceTimersByTimeAsync(4_000);
      expect(c.hudStore.getSnapshot().debrief).toMatchObject({ outcome: 'victory', rewardsBanked: false, score: 4_400 });
      expect(c.hudStore.getSnapshot().storageWarning).toContain('longer than expected');
      releaseCommit();
      await endPromise;
      await internal.queuedWrites;
      expect(c.hudStore.getSnapshot().debrief).toMatchObject({ outcome: 'victory', rewardsBanked: true, highScoreRank: 1 });
      expect(c.hudStore.getSnapshot().storageWarning).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('O12-8, O12-9, O13-3, O15-5, N15-6, N22-7, N22-8, N23-3, O18-4: hardening invariants across settings, Refit lease loss, Drop-In default, kineticTempo, caching & preload errors', async () => {
    // 1. N22-7: loadProfile() failure during init() surfaces warning and continues cleanly with defaults.
    const failingStorage = memStorage();
    vi.spyOn(failingStorage, 'loadProfile').mockRejectedValueOnce(new Error('idb read glitch'));
    const cInit = await bootOverDb({ disableRenderer: true, storage: failingStorage });
    expect(cInit.hudStore.getSnapshot().storageWarning).toContain('idb read glitch');
    expect(cInit.hudStore.getSnapshot().screen).toBe('title');

    // 2. O12-9 & O13-3: non-settlement failure clears on next same-scope success and does NOT block flushPendingStorage.
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    const storage = internal.storage!;
    vi.spyOn(storage, 'commitProfileMutation').mockRejectedValueOnce(new Error('settings io error'));
    c.actions.updateSettings({ muted: true });
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().storageWarning).toContain('settings io error');
    // O13-3: non-settlement error must NOT reject flushPendingStorage.
    await expect(internal.flushPendingStorage()).resolves.toBeUndefined();
    // Next settings save clears the scoped settings warning.
    c.actions.updateSettings({ muted: true });
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().storageWarning).toBeNull();

    // N23-3: updateSettings surfaces res.reason === 'newer_build'.
    vi.spyOn(storage, 'commitProfileMutation').mockResolvedValueOnce({
      ok: false,
      profile: c.hudStore.getSnapshot().profileV4,
      reason: 'newer_build',
    });
    c.actions.updateSettings({ reducedFlash: true });
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().storageWarning).toContain('newer build');

    // 3. O13-2 / N23-1: selectWeapon materializes legacy Threat-0 clearedCampaignPlanes before changing lastP1Weapon.
    await dbg().setProfileV4({
      lastP1Weapon: 'wpn_beam',
      clearedBossIds: ['boss_s10_crimson_sovereign'],
      reachedBossIds: ['boss_s10_crimson_sovereign'],
    });
    c.actions.selectWeapon(0, 'wpn_spread');
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().profileV4.lastP1Weapon).toBe('wpn_spread');
    expect(c.hudStore.getSnapshot().profileV4.clearedCampaignPlanes).toEqual(['wpn_beam']);

    // 4. N15-6: Drop-In without startSectorId defaults cleanly to DROP_IN_ACTS[0] (always unlocked).
    const dropInWorld = await launch(c, { mode: 'solo', runKind: 'drop_in', weapons: ['wpn_chakram', null], seed: 909 });
    expect(dropInWorld.timeline.sectorId).toBe('sec_1_emerald_foothills');

    // 5. O15-5: kineticTempo exposes overhaulRegs[2] for wpn_chakram and 0 for other planes.
    dropInWorld.players[0].overhaulRegs[2] = 4;
    dropInWorld.players[1].weaponId = 'wpn_spread';
    dropInWorld.players[1].overhaulRegs[2] = 4;
    c.actions.setPaused(true);
    c.actions.setPaused(false);
    expect(c.hudStore.getSnapshot().pilots[0].kineticTempo).toBe(4);
    expect(c.hudStore.getSnapshot().pilots[1].kineticTempo).toBe(0);

    // 6. O12-8: losing save lease while in RefitOffer sets paused=true when bay closes into Playing.
    openSectorRefitOffer(dropInWorld, CONTENT_REGISTRY, 0);
    storage.onTabLockConflict?.(internal.runId);
    expect(c.hudStore.getSnapshot().paused).toBe(false);
    while (dropInWorld.phase === 'RefitOffer') {
      c.actions.submitDraftCommand(0, 'pick_0');
    }
    expect(dropInWorld.phase).toBe('Playing');
    expect(c.hudStore.getSnapshot().paused).toBe(true);

    // 7. N22-8: runCheckpoint HUD object is cached while checkpoint ref is unchanged.
    internal.commitSectorCheckpoint(dropInWorld);
    await internal.queuedWrites;
    const cpHud1 = c.hudStore.getSnapshot().runCheckpoint;
    c.actions.setPaused(true);
    const cpHud2 = c.hudStore.getSnapshot().runCheckpoint;
    expect(cpHud1).not.toBeNull();
    expect(cpHud2).toBe(cpHud1);

    // 8. O18-4 / R4-Opus #3: vite:preloadError does not preventDefault and only warns when deployed script differs.
    const scriptEl = document.createElement('script');
    scriptEl.type = 'module';
    scriptEl.setAttribute('src', '/assets/index-old.js');
    document.head.appendChild(scriptEl);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const warningBefore = c.hudStore.getSnapshot().storageWarning;
      fetchSpy.mockResolvedValue({
        ok: true,
        headers: { get: () => 'text/html; charset=utf-8' },
        text: async () => '<html><script type="module" src="/assets/index-old.js"></script></html>',
      } as unknown as Response);
      const sameEvent = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(sameEvent);
      expect(sameEvent.defaultPrevented).toBe(false);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      expect(c.hudStore.getSnapshot().storageWarning).toBe(warningBefore);

      fetchSpy.mockResolvedValue({
        ok: true,
        headers: { get: () => 'text/html; charset=utf-8' },
        text: async () => '<html><script type="module" src="/assets/index-new.js"></script></html>',
      } as unknown as Response);
      const staleEvent = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(staleEvent);
      expect(staleEvent.defaultPrevented).toBe(false);
      await vi.waitFor(() => {
        expect(c.hudStore.getSnapshot().storageWarning).toContain('newer version');
      });
    } finally {
      fetchSpy.mockRestore();
      scriptEl.remove();
    }
  });

  it('N22-5 & O12-7: connectRoom cancels pending local launch and raiseSectorLoadError holds online room until resolved', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    // Block profileWriteQueue so startSortie waits asynchronously, then call connectRoom.
    const realCommit = internal.storage!.commitProfileMutation.bind(internal.storage!);
    let releaseProfile!: () => void;
    const gate = new Promise<void>((resolve) => { releaseProfile = resolve; });
    vi.spyOn(internal.storage!, 'commitProfileMutation').mockImplementationOnce(async (fn) => {
      await gate;
      return realCommit(fn);
    });
    c.actions.selectWeapon(0, 'wpn_beam');
    c.actions.startSortie({ mode: 'solo', weapons: ['wpn_beam', null] });
    // Connect online room while local startSortie is queued: transitionSeq++ cancels the local launch.
    const origWs = globalThis.WebSocket;
    (globalThis as unknown as { WebSocket: unknown }).WebSocket = class {
      readyState = 0;
      close() {}
      send() {}
    };
    try {
      c.connectRoom('', 'core');
      releaseProfile();
      await internal.queuedWrites;
      await Promise.resolve();
      expect(c.hudStore.getSnapshot().screen).toBe('title');
      expect(dbg().getWorldState()).toBeNull();
      // Local startSortie and resumeCheckpoint bail out while online !== null.
      c.actions.startSortie({ mode: 'solo', weapons: ['wpn_spread', null] });
      expect(c.hudStore.getSnapshot().screen).toBe('title');
    } finally {
      c.closeRoom();
      (globalThis as unknown as { WebSocket: unknown }).WebSocket = origWs;
    }

    // O12-7: raiseSectorLoadError calls online.hold(true) and finishSectorPrewarm releases with online.hold(false).
    const holdSpy = vi.fn();
    (c as unknown as { online: { view: { pilot: 0 | 1; finished: [boolean, boolean]; held: [boolean, boolean]; campaign: 'core' }; hold: typeof holdSpy; close: () => void } }).online = {
      view: { pilot: 0, finished: [false, false], held: [false, false], campaign: 'core' },
      hold: holdSpy,
      close: vi.fn(),
    };
    dbg().startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', p2Weapon: 'wpn_beam', seed: 910 });
    internal.display.raiseSectorLoadError({
      sectorId: 'sec_1_emerald_foothills',
      kind: 'assets',
      message: 'missing pack',
      failedPacks: ['core'],
      tileKitFailed: false,
    });
    expect(holdSpy).toHaveBeenCalledWith(true);
    internal.display.finishSectorPrewarm('sec_1_emerald_foothills');
    expect(holdSpy).toHaveBeenCalledWith(false);

    // R4-Opus #4: raiseSectorLoadError does not hold/unhold when the local pilot already manually paused.
    holdSpy.mockClear();
    (c as unknown as { online: { view: { pilot: 0 | 1; finished: [boolean, boolean]; held: [boolean, boolean]; campaign: 'core' }; hold: typeof holdSpy; close: () => void } }).online = {
      view: { pilot: 0, finished: [false, false], held: [true, false], campaign: 'core' },
      hold: holdSpy,
      close: vi.fn(),
    };
    internal.display.raiseSectorLoadError({
      sectorId: 'sec_1_emerald_foothills',
      kind: 'assets',
      message: 'missing pack',
      failedPacks: ['core'],
      tileKitFailed: false,
    });
    expect(holdSpy).not.toHaveBeenCalled();
    internal.display.finishSectorPrewarm('sec_1_emerald_foothills');
    expect(holdSpy).not.toHaveBeenCalled();

    // R4b-Opus #1: pack failure during WebGL context loss still takes onlineSectorLoadHold so context restore
    // does not send hold(false) before finishSectorPrewarm completes.
    let contextListener: ((lost: boolean) => void) | null = null;
    const cOverlap = await bootFresh({
      storage: memStorage(),
      createRenderer: () =>
        ({
          init: async () => true,
          prepareSector: vi.fn(),
          setCoverageOverlay: vi.fn(),
          setContextLossListener: (cb: (lost: boolean) => void) => {
            contextListener = cb;
          },
          isContextLost: () => false,
          resetVfx: vi.fn(),
          onSimTick: vi.fn(),
          render: vi.fn(),
          dispose: vi.fn(),
        }) as unknown as PixiRenderer,
    });
    const internalOverlap = internalsOf(cOverlap);
    const overlapHoldSpy = vi.fn((val: boolean) => {
      overlapOnline.view.held[0] = val;
    });
    const overlapOnline = {
      view: { pilot: 0 as const, finished: [false, false] as [boolean, boolean], held: [false, false] as [boolean, boolean], campaign: 'core' as const },
      blocked: false,
      hold: overlapHoldSpy,
      close: vi.fn(),
    };
    (cOverlap as unknown as { online: typeof overlapOnline }).online = overlapOnline;
    dbg().startDirectCombat({ mode: 'coop', weapon: 'wpn_spread', p2Weapon: 'wpn_beam', seed: 915 });
    cOverlap.mountCanvas(document.createElement('div'));
    await new Promise<void>((res) => setTimeout(res, 0));
    expect(contextListener).not.toBeNull();
    // 1. WebGL context lost -> sets onlineContextHold and holds room.
    contextListener!(true);
    expect(overlapHoldSpy).toHaveBeenLastCalledWith(true);
    expect(overlapOnline.view.held[0]).toBe(true);
    // 2. Sector pack failure during context loss -> takes onlineSectorLoadHold too.
    internalOverlap.display.raiseSectorLoadError({
      sectorId: 'sec_1_emerald_foothills',
      kind: 'assets',
      message: 'missing pack',
      failedPacks: ['core'],
      tileKitFailed: false,
    });
    overlapHoldSpy.mockClear();
    // 3. Context restores while SECTOR LOAD FAILED is still open -> must NOT send hold(false) yet.
    contextListener!(false);
    expect(overlapHoldSpy).not.toHaveBeenCalledWith(false);
    // 4. Sector prewarm succeeds -> now releases the hold.
    internalOverlap.display.finishSectorPrewarm('sec_1_emerald_foothills');
    expect(overlapHoldSpy).toHaveBeenCalledWith(false);

    // R4b-Opus #3 & R4b-Neon #1: setPaused(false) in online mode clears runtime_error warning before online.hold(false).
    internalOverlap.setScopedStorageWarning(
      'runtime_error',
      'Runtime error paused the game (kaboom).',
    );
    (cOverlap as unknown as { pushSnapshot(): void }).pushSnapshot();
    expect(cOverlap.hudStore.getSnapshot().storageWarning).toContain('kaboom');
    overlapHoldSpy.mockClear();
    cOverlap.actions.setPaused(false);
    expect(overlapHoldSpy).toHaveBeenCalledWith(false);
    expect(cOverlap.hudStore.getSnapshot().storageWarning).toBeNull();
  });

  it('R4-Opus #1, #2, #5 & R4-Neon #3: close_flush onFlushError/clear, loadProfile failure recovery, lease-conflict clearing & loop fatal error handling', async () => {
    // 1. R4-Opus #1: bindCloseFlush wires onFlushError and clears close_flush warning on successful flush.
    let boundFlush: (() => Promise<void>) | undefined;
    let boundOnFlushError: ((err: unknown) => void) | undefined;
    const mockHostWindow = {
      toggleFullscreen: vi.fn(async () => false),
      isFullscreen: vi.fn(async () => false),
      saveTextFile: vi.fn(async () => undefined),
      bindCloseFlush: vi.fn((flushFn: () => Promise<void>, _timeout?: number, _onTimeout?: () => void, onError?: (err: unknown) => void) => {
        boundFlush = flushFn;
        boundOnFlushError = onError;
        return () => undefined;
      }),
    };
    const cFlush = await bootFresh({ disableRenderer: true, storage: memStorage(), hostWindow: mockHostWindow });
    expect(boundOnFlushError).toBeDefined();
    boundOnFlushError?.(new Error('disk full'));
    expect(cFlush.hudStore.getSnapshot().storageWarning).toContain('disk full');
    await boundFlush?.();
    expect(cFlush.hudStore.getSnapshot().storageWarning).toBeNull();

    // 2. R4-Opus #2: loadProfile() failure uses epoch fallback and re-reads stored profile before first merge.
    const preSeeded = memStorage();
    const savedBase = (await preSeeded.loadProfile()) ?? (await preSeeded.commitProfileMutation((p) => p)).profile;
    await preSeeded.saveProfile({
      ...savedBase,
      updatedAtIso: '2026-12-20T00:00:00.000Z',
      lastP1Weapon: 'wpn_beam',
      lastP2Weapon: 'wpn_flamer',
      coopModeEnabled: true,
      lastCampaignMode: 'classic',
      arcadePureDefault: true,
      settings: { ...savedBase.settings, muted: true, alwaysShowHitbox: true },
    });
    vi.spyOn(preSeeded, 'loadProfile').mockRejectedValueOnce(new Error('transient read error'));
    const cRecover = await bootOverDb({ disableRenderer: true, storage: preSeeded });
    const internalRecover = internalsOf(cRecover);
    expect(cRecover.hudStore.getSnapshot().profileV4.updatedAtIso).toBe(new Date(0).toISOString());
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 911 });
    internalRecover.commitSectorCheckpoint(dbg().getWorldState()!);
    await internalRecover.queuedWrites;
    const afterMerge = (await preSeeded.loadProfile())!;
    expect(afterMerge.lastP1Weapon).toBe('wpn_beam');
    expect(afterMerge.lastP2Weapon).toBe('wpn_flamer');
    expect(afterMerge.coopModeEnabled).toBe(true);
    expect(afterMerge.lastCampaignMode).toBe('classic');
    expect(afterMerge.arcadePureDefault).toBe(true);
    expect(afterMerge.settings.muted).toBe(true);
    expect(afterMerge.settings.alwaysShowHitbox).toBe(true);

    // Even if re-reading also fails before merge, the epoch updatedAtIso keeps stored settings intact.
    const preSeededEpoch = memStorage();
    await preSeededEpoch.saveProfile({
      ...savedBase,
      updatedAtIso: '2026-12-20T00:00:00.000Z',
      settings: { ...savedBase.settings, muted: true, alwaysShowHitbox: true },
    });
    const loadSpyEpoch = vi.spyOn(preSeededEpoch, 'loadProfile')
      .mockRejectedValueOnce(new Error('init read error'))
      .mockRejectedValueOnce(new Error('re-read error'));
    const cEpoch = await bootOverDb({ disableRenderer: true, storage: preSeededEpoch });
    const internalEpoch = internalsOf(cEpoch);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 913 });
    internalEpoch.commitSectorCheckpoint(dbg().getWorldState()!);
    await internalEpoch.queuedWrites;
    loadSpyEpoch.mockRestore();
    const afterEpochMerge = (await preSeededEpoch.loadProfile())!;
    expect(afterEpochMerge.settings.muted).toBe(true);
    expect(afterEpochMerge.settings.alwaysShowHitbox).toBe(true);

    // 3. R4-Opus #5: RunLeaseConflictError warning clears on leaveCombat and on successful resumeCheckpoint.
    const { c: cLease, internal: internalLease } = await bootWithBankedCheckpoint();
    const leaseStorage = internalLease.storage!;
    vi.spyOn(leaseStorage, 'commitSortieSettlement').mockRejectedValueOnce(new RunLeaseConflictError(internalLease.runId));
    await internalLease.handleSortieEnd('game_over');
    await internalLease.queuedWrites;
    expect(cLease.hudStore.getSnapshot().storageWarning).toContain('Checkpoint ownership changed');
    cLease.actions.openTitle();
    expect(cLease.hudStore.getSnapshot().storageWarning).toBeNull();

    // Resume clears a lease-conflict warning raised on Flight Deck after abort.
    cLease.actions.resumeCheckpoint();
    await internalLease.queuedWrites;
    expect(cLease.hudStore.getSnapshot().screen).toBe('combat');
    vi.spyOn(leaseStorage, 'commitSortieSettlement').mockRejectedValueOnce(new RunLeaseConflictError(internalLease.runId));
    cLease.actions.abortToFlightDeck();
    await internalLease.flushPendingStorage();
    expect(cLease.hudStore.getSnapshot().screen).toBe('title');
    expect(cLease.hudStore.getSnapshot().storageWarning).toContain('Checkpoint ownership changed');
    cLease.actions.resumeCheckpoint();
    await internalLease.queuedWrites;
    expect(cLease.hudStore.getSnapshot().screen).toBe('combat');
    expect(cLease.hudStore.getSnapshot().storageWarning).toBeNull();

    // 4. R4-Neon #3: FixedLoop onFatalError pauses combat cleanly and surfaces a recoverable warning.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const cFatal = await bootFresh({ disableRenderer: true, storage: memStorage() });
      const internalFatal = cFatal;
      dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 912 });
      const loop = (internalFatal as unknown as { loop: { frame: (t: number) => void; isPaused: () => boolean } }).loop;
      const origStep = (internalFatal as unknown as { onStep: () => void }).onStep;
      (internalFatal as unknown as { onStep: () => void }).onStep = () => {
        throw new Error('sim kaboom');
      };
      // Prime timestamp then trigger a step throw inside loop.frame().
      loop.frame(0);
      loop.frame(20);
      expect(loop.isPaused()).toBe(true);
      expect(cFatal.hudStore.getSnapshot().paused).toBe(true);
      expect(cFatal.hudStore.getSnapshot().storageWarning).toContain('sim kaboom');
      expect(errorSpy).toHaveBeenCalled();

      // Restoring onStep and unpausing clears the warning cleanly.
      (internalFatal as unknown as { onStep: () => void }).onStep = origStep;
      cFatal.actions.setPaused(false);
      expect(cFatal.hudStore.getSnapshot().paused).toBe(false);
      expect(cFatal.hudStore.getSnapshot().storageWarning).toBeNull();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('P5-C (O17-6, N22-8, N26-2): prefetches next sector once on boss activation, caches checkpointHud, and suppresses idle combat HudStore churn', async () => {
    const prefetchSector = vi.fn();
    const fakeRenderer = {
      init: vi.fn(async () => true),
      prepareSector: vi.fn(),
      prefetchSector,
      setAccessibility: vi.fn(),
      setCoverageOverlay: vi.fn(),
      setActiveSectorTilemap: vi.fn(),
      resetVfx: vi.fn(),
      onSimTick: vi.fn(),
      render: vi.fn(),
      dispose: vi.fn(),
      getLastCoverageStats: () => ({ coveredPx: 0, coverageRatio: 0 }),
      getLastSectorLoadError: () => null,
    };
    const storage = memStorage();
    const c = await bootFresh({
      disableRenderer: false,
      createRenderer: () => fakeRenderer as unknown as PixiRenderer,
      storage,
    });
    const internal = internalsOf(c);
    const hostEl = document.createElement('div');
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', sectorId: 'sec_1_emerald_foothills', maxSectorIndex: 2, seed: 301 });
    c.mountCanvas(hostEl);
    await Promise.resolve();
    await Promise.resolve();

    const world = dbg().getWorldState()!;
    // Advance past takeoff and sector start banner so combat HUD is idle.
    for (let i = 0; i < 300 && (c.hudStore.getSnapshot().banner !== null || world.players[0].iFrames > 0 || world.tick < 200); i++) {
      internal.stepWorldOnce(world, 0, 0);
    }
    // Clear transient entities and lock segment progression so no pickups/waves perturb idle ticks.
    for (const e of world.pools.enemies) e.active = false;
    for (const b of world.pools.enemyBullets) b.active = false;
    for (const p of world.pools.pickups) p.active = false;
    world.players[0].iFrames = 0;
    world.players[0].chargeMintCooldownTicks = 0;
    internal.stepWorldOnce(world, 0, 0);
    internal.stepWorldOnce(world, 0, 0);

    let notifications = 0;
    const unsub = c.hudStore.subscribe(() => {
      notifications++;
    });
    const tickBefore = world.tick;
    for (let i = 0; i < 20; i++) internal.stepWorldOnce(world, 0, 0);
    // Idle combat ticks do NOT churn React subscribers, while debugBridge still reports live world.tick!
    expect(notifications).toBe(0);
    expect(dbg().getHud().tick).toBe(tickBefore + 20);

    // Weapon level-up re-engages snapshot.tick updates so CombatFrame's level-up flash expires cleanly.
    world.players[0].weaponLevel = 2;
    internal.stepWorldOnce(world, 0, 0);
    internal.stepWorldOnce(world, 0, 0);
    expect(notifications).toBeGreaterThan(0);
    expect(c.hudStore.getSnapshot().tick).toBe(world.tick);
    unsub();

    // Boss activation prefetches the next sector ONCE for sec_1 -> sec_2_azure_armada.
    expect(prefetchSector).not.toHaveBeenCalled();
    spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
    internal.stepWorldOnce(world, 0, 0);
    internal.stepWorldOnce(world, 0, 0);
    expect(prefetchSector).toHaveBeenCalledTimes(1);
    expect(prefetchSector).toHaveBeenCalledWith('sec_2_azure_armada');

    // Boss Practice (maxSectorIndex === sectorIndex) never prefetches a subsequent sector.
    prefetchSector.mockClear();
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', sectorId: 'sec_2_azure_armada', maxSectorIndex: 1, seed: 302 });
    const practiceWorld = dbg().getWorldState()!;
    spawnBoss(practiceWorld, 'boss_s2_dreadnought', CONTENT_REGISTRY);
    internal.stepWorldOnce(practiceWorld, 0, 0);
    expect(prefetchSector).not.toHaveBeenCalled();
  });

  it('R5-Astra #5: debugBridge.getHud() returns live odd-tick values without perturbing React 30 Hz HudStore throttling', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 941 });
    const world = dbg().getWorldState()!;

    // Step to an even tick first so hudStore pushes, ensuring an active banner and non-zero iFrames.
    world.players[0].iFrames = 20;
    internal.stepWorldOnce(world, 0, 0);
    internal.stepWorldOnce(world, 0, 0);
    expect(world.tick % 2).toBe(0);
    const evenSnap = c.hudStore.getSnapshot();
    expect(evenSnap.banner).not.toBeNull();
    const evenIFrames = world.players[0].iFrames;
    const evenBannerRem = evenSnap.banner!.ticksRemaining;
    expect(evenSnap.pilots[0].iFrames).toBe(evenIFrames);

    // Step ONE tick to an odd tick: React HudStore does NOT push (30 Hz throttle),
    // while world.players[0].iFrames and activeBanner.ticksRemaining both decremented!
    let notifications = 0;
    const unsub = c.hudStore.subscribe(() => {
      notifications += 1;
    });
    internal.stepWorldOnce(world, 0, 0);
    expect(world.tick % 2).toBe(1);
    expect(notifications).toBe(0);

    // HudStore remains on the even-tick values, while debugBridge.getHud() returns exact live odd-tick values!
    expect(c.hudStore.getSnapshot().pilots[0].iFrames).toBe(evenIFrames);
    expect(c.hudStore.getSnapshot().banner?.ticksRemaining).toBe(evenBannerRem);
    const liveHud = dbg().getHud();
    expect(liveHud.tick).toBe(world.tick);
    expect(liveHud.pilots[0].iFrames).toBe(world.players[0].iFrames);
    expect(liveHud.pilots[0].iFrames).toBe(evenIFrames - 1);
    expect(liveHud.banner?.ticksRemaining).toBe(evenBannerRem - 1);
    // Calling getHud() must be 100% pure (zero subscriber notifications).
    expect(notifications).toBe(0);
    unsub();
  });

  it('R5-Astra #6: transient renderer import failure does not permanently stick stale_deploy and retry clears sectorLoadError + storageWarning', async () => {
    const fakeRendererInstance = {
      init: vi.fn(async () => true),
      prepareSector: vi.fn(),
      setAccessibility: vi.fn(),
      setCoverageOverlay: vi.fn(),
      setActiveSectorTilemap: vi.fn(),
      resetVfx: vi.fn(),
      onSimTick: vi.fn(),
      render: vi.fn(),
      dispose: vi.fn(),
      getLastCoverageStats: () => ({ coveredPx: 0, coverageRatio: 0 }),
      getLastSectorLoadError: () => null,
    };
    class FakePixiRenderer {
      constructor() {
        return fakeRendererInstance;
      }
    }

    const scriptEl = document.createElement('script');
    scriptEl.type = 'module';
    scriptEl.setAttribute('src', '/assets/index-same.js');
    document.head.appendChild(scriptEl);

    const peekSpy = vi.spyOn(rendererLoader, 'peekPixiRenderer').mockReturnValue(null);
    let importCalls = 0;
    const loadSpy = vi.spyOn(rendererLoader, 'loadPixiRenderer').mockImplementation(() => {
      importCalls += 1;
      if (importCalls === 1) {
        return Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/render-core-abc.js'));
      }
      return Promise.resolve(FakePixiRenderer as unknown as rendererLoader.PixiRendererCtor);
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      headers: { get: () => 'text/html; charset=utf-8' },
      text: async () => '<html><script type="module" src="/assets/index-same.js"></script></html>',
    } as unknown as Response);

    try {
      const c = await bootFresh({ disableRenderer: false, storage: memStorage() });
      dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 942 });
      const host = document.createElement('div');
      c.mountCanvas(host);

      await vi.waitFor(() => {
        expect(c.hudStore.getSnapshot().sectorLoadError).not.toBeNull();
      });
      // Transient failure with matching index.html script hash must NOT set stale_deploy storageWarning!
      await new Promise<void>((res) => setTimeout(res, 10));
      expect(c.hudStore.getSnapshot().sectorLoadError?.kind).toBe('renderer');
      expect(c.hudStore.getSnapshot().storageWarning).toBeNull();

      // Successful retry clears BOTH sectorLoadError and storageWarning!
      c.actions.retrySectorLoad();
      await vi.waitFor(() => {
        expect(c.hudStore.getSnapshot().sectorLoadError).toBeNull();
        expect(c.hudStore.getSnapshot().preparingSector).toBe(false);
      });
      expect(c.hudStore.getSnapshot().storageWarning).toBeNull();
      expect(importCalls).toBe(2);
    } finally {
      peekSpy.mockRestore();
      loadSpy.mockRestore();
      fetchSpy.mockRestore();
      scriptEl.remove();
    }
  });

  /* ──────────────────────────────────────────────────────────────────────── */
  /* Boot, checkpoint, settlement and lifecycle races                         */
  /* ──────────────────────────────────────────────────────────────────────── */

  /** A promise the test settles by hand. */
  function gate(): { readonly opened: Promise<void>; open(): void } {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    return { opened, open };
  }

  /** Macrotask turn: every microtask chain queued so far has run. */
  const settleTasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  /** Saved Beam profile plus a resumable checkpoint, left behind by a controller that is gone. */
  async function savedGame(seed: number): Promise<{ storage: MemoryStorageAdapterV4; runId: string }> {
    const { c, internal } = await bootWithBankedCheckpoint({ seed });
    const storage = internal.storage!;
    const runId = internal.runId;
    await dbg().setProfileV4({ lastP1Weapon: 'wpn_beam' });
    c.dispose();
    return { storage, runId };
  }

  /** Starts `init()` and holds the profile read until `open()`. */
  function bootSlowly(storage: MemoryStorageAdapterV4): { c: GameController; booting: Promise<void>; open(): void } {
    const read = gate();
    const load = storage.loadProfile.bind(storage);
    vi.spyOn(storage, 'loadProfile').mockImplementationOnce(async () => {
      await read.opened;
      return load();
    });
    const c = new GameController({ disableRenderer: true, storage });
    controllers.push(c);
    return { c, booting: c.init(), open: read.open };
  }

  it('BUG-01: host wiring runs before storage opens, and the saved plane and checkpoint appear once it does', async () => {
    const { storage, runId } = await savedGame(1101);
    const { c, booting, open } = bootSlowly(storage);
    expect(c.hudStore.getSnapshot().storageReady).toBe(false);
    expect(window.__FIRE_SHARKER__).toBeDefined();
    expect(internalsOf(c).loop.isPaused()).toBe(false);

    open();
    await booting;
    expect(c.hudStore.getSnapshot()).toMatchObject({
      storageReady: true,
      hasCheckpoint: true,
      runCheckpoint: { runId },
      profileV4: { lastP1Weapon: 'wpn_beam' },
    });
  });

  it('BUG-01: a launch pressed before storage opens waits, flies the requested plane and never overwrites the saved one', async () => {
    const { storage } = await savedGame(1102);
    const { c, booting, open } = bootSlowly(storage);
    c.actions.startSortie({ mode: 'solo', weapons: ['wpn_flamer', null], seed: 1 });
    await settleTasks();
    expect(dbg().getWorldState()).toBeNull();
    expect(internalsOf(c).loop.isPaused()).toBe(false);

    open();
    await booting;
    await settleTasks();
    expect(dbg().getWorldState()?.players[0].weaponId).toBe('wpn_flamer');
    expect(c.hudStore.getSnapshot().profileV4.lastP1Weapon).toBe('wpn_beam');
    expect((await storage.loadProfile())?.lastP1Weapon).toBe('wpn_beam');
  });

  it('BUG-01: edits made before storage opens are kept and written over the saved profile', async () => {
    const { storage } = await savedGame(1103);
    const { c, booting, open } = bootSlowly(storage);
    c.actions.updateSettings({ muted: true });
    c.actions.selectWeapon(1, 'wpn_flamer');
    expect(c.hudStore.getSnapshot().profileV4.settings.muted).toBe(true);
    open();
    await booting;
    await internalsOf(c).queuedWrites;
    const expected = { lastP1Weapon: 'wpn_beam', lastP2Weapon: 'wpn_flamer', settings: { muted: true } };
    expect(c.hudStore.getSnapshot().profileV4).toMatchObject(expected);
    expect(await storage.loadProfile()).toMatchObject(expected);
  });

  it('BUG-02: leaving a resumed sortie that never stepped keeps its checkpoint, frees the lease and can resume again', async () => {
    const { c, internal, world } = await bootWithBankedCheckpoint({ seed: 1201 });
    const storage = internal.storage!;
    initSectorTimeline(world, 'sec_3_foundry_rail', 2, CONTENT_REGISTRY);
    world.tick = 9_000;
    internal.commitSectorCheckpoint(world);
    await internal.queuedWrites;
    const runId = internal.runId;
    c.dispose();

    const prepareSector = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('GPU upload failed'));
    const c2 = await bootFresh({
      storage,
      createRenderer: () => ({
        init: async () => true, prepareSector, setCoverageOverlay: vi.fn(), resetVfx: vi.fn(),
        onSimTick: vi.fn(), render: vi.fn(), dispose: vi.fn(),
      }) as unknown as PixiRenderer,
    });
    const settle = vi.spyOn(storage, 'commitSortieSettlement');
    const release = vi.spyOn(storage, 'releaseRunLock');
    c2.actions.resumeCheckpoint();
    await internalsOf(c2).queuedWrites;
    c2.mountCanvas(document.createElement('div'));
    await vi.waitFor(() => expect(c2.hudStore.getSnapshot().sectorLoadError).not.toBeNull());
    expect(c2.hudStore.getSnapshot()).toMatchObject({ tick: 9_000, hasSteppedCombat: false });

    c2.leaveFailedLoad();
    c2.mountCanvas(null);
    await settleTasks();
    expect(settle).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith(runId);
    expect(c2.hudStore.getSnapshot()).toMatchObject({ screen: 'title', hasCheckpoint: true, runCheckpoint: { runId } });
    expect((await storage.peekCheckpoint())?.ownerRunId).toBe(runId);

    c2.actions.resumeCheckpoint();
    await internalsOf(c2).queuedWrites;
    expect(dbg().getWorldState()?.tick).toBe(9_000);
    expect(internalsOf(c2).runId).toBe(runId);

    // Once a tick ran, leaving is a normal abort: it settles and spends the checkpoint.
    internalsOf(c2).stepWorldOnce(dbg().getWorldState()!, 0, 0);
    c2.leaveFailedLoad();
    await internalsOf(c2).settlePromise;
    await internalsOf(c2).queuedWrites;
    expect(settle).toHaveBeenCalledOnce();
    expect(await storage.peekCheckpoint()).toBeNull();
  });

  it('BUG-03: a failed discard hands the lease back, so another tab can resume at once', async () => {
    await wipeDb();
    const tabA = await IndexedDBStorageV4.open();
    const tabB = await IndexedDBStorageV4.open();
    try {
      const first = await bootOverDb({ disableRenderer: true, storage: tabA });
      dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 1301 });
      const internal = internalsOf(first);
      const runId = internal.runId;
      internal.stepWorldOnce(dbg().getWorldState()!, 0, 0);
      internal.commitSectorCheckpoint(dbg().getWorldState()!);
      await internal.queuedWrites;
      tabA.releaseRunLock(runId);
      first.dispose();

      const c = await bootOverDb({ disableRenderer: true, storage: tabA });
      expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(true);
      const release = vi.spyOn(tabA, 'releaseRunLock');
      vi.spyOn(tabA, 'deleteCheckpoint').mockRejectedValueOnce(new Error('disk offline'));
      c.actions.discardCheckpoint();
      await internalsOf(c).queuedWrites;
      await settleTasks();
      expect(release).toHaveBeenCalledWith(runId);
      expect((tabA as unknown as { lease: unknown }).lease).toBeNull();
      expect(c.hudStore.getSnapshot().storageWarning).toContain('disk offline');

      const resumed = await tabB.consumeCheckpointForResume(runId, { simSchemaVersion: SIM_SCHEMA_VERSION, contentHash: CONTENT_HASH });
      expect(resumed?.ownerRunId).toBe(runId);
      expect(tabB.lastResumeRejection).toBe('none');
    } finally {
      for (const c of controllers.splice(0)) c.dispose();
      tabA.close();
      tabB.close();
    }
  });

  it('BUG-08: a launch right after an abort waits for that settlement and sees what it unlocked', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    const storage = internal.storage!;
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 1401 });
    const abortedRun = internal.runId;
    dbg().getWorldState()!.economy.bankedRewards.reachedBossIds.push('boss_s1_colossus');
    const write = gate();
    const commit = storage.commitSortieSettlement.bind(storage);
    vi.spyOn(storage, 'commitSortieSettlement').mockImplementationOnce(async (req) => {
      await write.opened;
      return commit(req);
    });

    c.actions.abortToFlightDeck();
    const aborting = internal.settlePromise!;
    c.actions.startSortie({ mode: 'solo', runKind: 'boss_practice', practiceBossId: 'boss_s1_colossus', weapons: ['wpn_spread', null], seed: 1402 });
    await settleTasks();
    expect(dbg().getWorldState()).toBeNull();
    expect(internal.settlePromise).toBe(aborting);

    write.open();
    await aborting;
    await settleTasks();
    expect(dbg().getWorldState()?.rules).toMatchObject({ runKind: 'boss_practice', practiceBossId: 'boss_s1_colossus' });
    expect(internal.runId).not.toBe(abortedRun);
    expect((await storage.loadProfile())?.settledRunIds).toContain(abortedRun);
    // The finished settlement belongs to the old run, so the new one can still settle.
    c.actions.abortToFlightDeck();
    expect(internal.settlePromise).not.toBe(aborting);
    await internal.settlePromise;
    expect(c.hudStore.getSnapshot().screen).toBe('title');
  });

  it('BUG-08: leaving the queue while the abort settles cancels the pending launch', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 1403 });
    c.actions.abortToFlightDeck();
    c.actions.startSortie({ mode: 'solo', weapons: ['wpn_spread', null], seed: 1404 });
    c.actions.openTitle();
    await internal.settlePromise;
    await settleTasks();
    expect(dbg().getWorldState()).toBeNull();
  });

  it('BUG-09: every failed settlement is retried, in order, before a new checkpoint is written', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    const storage = internal.storage!;
    const settle = storage.commitSortieSettlement.bind(storage);
    const spy = vi.spyOn(storage, 'commitSortieSettlement').mockRejectedValue(new Error('disk offline'));
    const runs: string[] = [];
    for (const seed of [1501, 1502]) {
      dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed });
      runs.push(internal.runId);
      await internal.handleSortieEnd('game_over');
    }
    expect([...internal.pendingFailedSettlements.keys()]).toEqual(runs);

    const log: string[] = [];
    spy.mockImplementation(async (req) => {
      log.push(req.runId);
      return settle(req);
    });
    const checkpoint = storage.commitSectorCheckpoint.bind(storage);
    vi.spyOn(storage, 'commitSectorCheckpoint').mockImplementation(async (req) => {
      log.push('checkpoint');
      return checkpoint(req);
    });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 1503 });
    internal.stepWorldOnce(dbg().getWorldState()!, 0, 0);
    internal.commitSectorCheckpoint(dbg().getWorldState()!);
    await internal.queuedWrites;
    expect(log).toEqual([...runs, 'checkpoint']);
    expect(internal.pendingFailedSettlements.size).toBe(0);
  });

  it('BUG-09: a checkpoint refused by another tab freezes the run; one for a settled run only warns', async () => {
    const { c, internal, world } = await bootWithBankedCheckpoint({ seed: 1504 });
    const storage = internal.storage!;
    const profile = c.hudStore.getSnapshot().profileV4;
    const commit = vi.spyOn(storage, 'commitSectorCheckpoint');
    commit.mockResolvedValueOnce({ ok: false, conflict: 'already_settled', profile } as never);
    internal.commitSectorCheckpoint(world);
    await internal.queuedWrites;
    await settleTasks();
    expect(c.hudStore.getSnapshot().storageWarning).toContain('already settled');
    expect(internal.lostLeaseRunId).toBeNull();
    expect(c.hudStore.getSnapshot().paused).toBe(false);

    commit.mockResolvedValueOnce({ ok: false, conflict: 'tab_lock', profile } as never);
    internal.commitSectorCheckpoint(world);
    await internal.queuedWrites;
    await settleTasks();
    expect(internal.lostLeaseRunId).toBe(internal.runId);
    expect(internal.loop.isPaused()).toBe(true);
    expect(c.hudStore.getSnapshot()).toMatchObject({ paused: true, tabLockConflict: true });
    expect(c.hudStore.getSnapshot().storageWarning).toContain('Another tab owns this sortie');
  });

  it.each<[string, (world: WorldState) => void]>([
    ['an unknown weapon', (w) => { (w.players[0] as { weaponId: string }).weaponId = 'wpn_ghost'; }],
    ['a Refit phase without an offer', (w) => { w.phase = 'RefitOffer'; w.refitOffer.active = false; }],
    ['an exhausted Refit offer', (w) => { w.phase = 'RefitOffer'; w.refitOffer.active = true; }],
    ['a Refit offer only an inactive pilot could finish', (w) => {
      openSectorRefitOffer(w, CONTENT_REGISTRY, 0);
      const [p1, p2] = w.refitOffer.pilots;
      p2.slotQueue = [...p1.slotQueue];
      p1.slotIndex = p1.slotQueue.length;
    }],
    ['a stale nextUid', (w) => { Object.assign(w.pools.enemies[0]!, { active: true, enemyId: null, uid: 900 }); w.nextUid = 900; }],
    ['two enemies sharing a uid', (w) => {
      for (const slot of w.pools.enemies.slice(0, 2)) Object.assign(slot, { active: true, enemyId: null, uid: 900 });
      w.nextUid = 901;
    }],
  ])('BUG-12: a checkpoint with %s is retired instead of flown', async (_what, tamper) => {
    const storage = memStorage();
    const c = await bootFresh({ disableRenderer: true, storage });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 1601 });
    const world = dbg().getWorldState()!;
    internal.stepWorldOnce(world, 0, 0);
    tamper(world);
    internal.commitSectorCheckpoint(world);
    await internal.queuedWrites;
    c.dispose();

    const c2 = await bootFresh({ disableRenderer: true, storage });
    expect(c2.hudStore.getSnapshot().hasCheckpoint).toBe(true);
    c2.actions.resumeCheckpoint();
    await internalsOf(c2).queuedWrites;
    expect(dbg().getWorldState()).toBeNull();
    expect(c2.hudStore.getSnapshot()).toMatchObject({ screen: 'title', hasCheckpoint: false });
    expect(c2.hudStore.getSnapshot().storageWarning).toContain('could not be restored');
    expect(await storage.peekCheckpoint()).toBeNull();
  });

  /** One request against the live store, behind the adapter's back. */
  async function withProfileStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(PROFILE_DB_NAME);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      return await new Promise<T>((resolve, reject) => {
        const req = run(db.transaction(PROFILE_STORE_NAME, mode).objectStore(PROFILE_STORE_NAME));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  }

  it.each(['first attempt', 'retry'])('a newer build that refuses the settlement for good (%s) frees the lease and drops Resume, but keeps the checkpoint bytes', async (when) => {
    const setTimer = vi.spyOn(globalThis, 'setInterval');
    const clearTimer = vi.spyOn(globalThis, 'clearInterval');
    const c = await bootFresh({ disableRenderer: true });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 1711 });
    internal.stepWorldOnce(dbg().getWorldState()!, 0, 0);
    internal.commitSectorCheckpoint(dbg().getWorldState()!);
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(true);
    const adapter = internal.storage as unknown as { lease: { runId: string } | null; heartbeat: unknown };
    const storedLease = () => withProfileStore('readonly', (store) => store.get('run_checkpoint_lease'));
    const storedCheckpoint = () => withProfileStore('readonly', (store) => store.get(RUN_CHECKPOINT_KEY));
    expect(adapter.lease?.runId).toBe(internal.runId);
    const heartbeat = adapter.heartbeat;
    expect(setTimer.mock.results.map((r) => r.value)).toContain(heartbeat);
    const checkpoint = await storedCheckpoint();
    expect(checkpoint).toMatchObject({ ownerRunId: internal.runId });

    if (when === 'retry') {
      vi.spyOn(internal.storage!, 'commitSortieSettlement').mockRejectedValueOnce(new Error('disk offline'));
      await internal.handleSortieEnd('victory');
      // A disk error can still be retried, so nothing is given up yet.
      expect(internal.pendingFailedSettlements.size).toBe(1);
      expect(adapter.lease?.runId).toBe(internal.runId);
      expect(clearTimer).not.toHaveBeenCalledWith(heartbeat);
      expect(await storedLease()).toMatchObject({ runId: internal.runId });
    }
    const newer = { ...c.hudStore.getSnapshot().profileV4, schemaVersion: 5, fromTheFuture: true };
    await withProfileStore('readwrite', (store) => store.put(newer, PROFILE_V4_KEY));
    if (when === 'first attempt') await internal.handleSortieEnd('victory');
    c.actions.openTitle();
    await internal.queuedWrites;
    await settleTasks();

    expect(internal.pendingFailedSettlements.size).toBe(0);
    expect(c.hudStore.getSnapshot()).toMatchObject({ screen: 'title', hasCheckpoint: false, runCheckpoint: null });
    expect(c.hudStore.getSnapshot().storageWarning).toContain('newer build');
    expect(adapter.lease).toBeNull();
    expect(clearTimer).toHaveBeenCalledWith(heartbeat);
    expect(await storedLease()).toBeUndefined();
    expect(await storedCheckpoint()).toEqual(checkpoint);
    expect(await withProfileStore('readonly', (store) => store.get(PROFILE_V4_KEY))).toEqual(newer);
  });

  it.each(['abort settlement', 'Sector 3 checkpoint'])('an edit refused after an earlier %s is never saved by it', async (earlier) => {
    const { c, internal, world } = await bootWithBankedCheckpoint({ seed: 1721 });
    const storage = internal.storage!;
    const write = vi.spyOn(storage, earlier === 'abort settlement' ? 'commitSortieSettlement' : 'commitSectorCheckpoint');
    vi.spyOn(storage, 'commitProfileMutation').mockRejectedValueOnce(new Error('disk offline'));
    if (earlier === 'abort settlement') {
      c.actions.abortToFlightDeck();
    } else {
      initSectorTimeline(world, 'sec_3_foundry_rail', 2, CONTENT_REGISTRY);
      internal.commitSectorCheckpoint(world);
    }
    c.actions.setCoopMode(true);
    // The edit shows at once, before either write has run.
    expect(c.hudStore.getSnapshot().profileV4.coopModeEnabled).toBe(true);
    await internal.settlePromise;
    await internal.queuedWrites;
    await settleTasks();

    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]![0].profile.coopModeEnabled).toBe(false);
    expect((await storage.loadProfile())?.coopModeEnabled).toBe(false);
    expect(c.hudStore.getSnapshot().profileV4.coopModeEnabled).toBe(false);
    expect(c.hudStore.getSnapshot().storageWarning).toContain('Failed to save profile');

    // The same edit sticks once its own write lands.
    c.actions.setCoopMode(true);
    await internal.queuedWrites;
    expect((await storage.loadProfile())?.coopModeEnabled).toBe(true);
  });

  it('BUG-46: a settlement refused by a newer build is final: not banked, not queued, and the newer save is untouched', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 1701 });
    addScore(dbg().getWorldState()!, 2_000, CONTENT_REGISTRY);
    const newer = { ...c.hudStore.getSnapshot().profileV4, schemaVersion: 5, fromTheFuture: true };
    await withProfileStore('readwrite', (store) => store.put(newer, PROFILE_V4_KEY));

    await internal.handleSortieEnd('victory');
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().debrief).toMatchObject({ rewardsBanked: false, highScoreRank: null, score: 2_000 });
    expect(c.hudStore.getSnapshot().storageWarning).toContain('newer build');
    expect(internal.pendingFailedSettlements.size).toBe(0);
    expect(await withProfileStore('readonly', (store) => store.get(PROFILE_V4_KEY))).toEqual(newer);
  });

  it('BUG-46: a queued retry that meets a newer build is dropped', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    const settle = vi.spyOn(internal.storage!, 'commitSortieSettlement')
      .mockRejectedValueOnce(new Error('disk offline'))
      .mockRejectedValueOnce(new NewerBuildDetectedError('schemaVersion 5', 5));
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 1702 });
    await internal.handleSortieEnd('game_over');
    expect(internal.pendingFailedSettlements.size).toBe(1);
    c.actions.openTitle();
    await internal.queuedWrites;
    await settleTasks();
    expect(settle).toHaveBeenCalledTimes(2);
    expect(internal.pendingFailedSettlements.size).toBe(0);
    expect(c.hudStore.getSnapshot().storageWarning).toContain('newer build');
  });

  it('BUG-47: a late failure rolls back only its own edit and keeps newer ones', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    const storage = internal.storage!;
    const write = gate();
    vi.spyOn(storage, 'commitProfileMutation').mockImplementationOnce(async () => {
      await write.opened;
      throw new Error('disk offline');
    });
    c.actions.setCoopMode(true);
    c.actions.updateSettings({ muted: true });
    c.actions.updateSettings({ audioAlertBanners: false });
    expect(c.hudStore.getSnapshot().profileV4).toMatchObject({ coopModeEnabled: true, settings: { muted: true, audioAlertBanners: false } });

    const seen: boolean[] = [];
    const unsubscribe = c.hudStore.subscribe(() => seen.push(c.hudStore.getSnapshot().profileV4.settings.muted));
    write.open();
    await internal.queuedWrites;
    unsubscribe();
    expect(seen).not.toContain(false);
    const expected = { coopModeEnabled: false, settings: { muted: true, audioAlertBanners: false } };
    expect(c.hudStore.getSnapshot().profileV4).toMatchObject(expected);
    expect(await storage.loadProfile()).toMatchObject(expected);

    // With no later write to correct it, the refused edit still has to leave the deck by itself.
    vi.spyOn(storage, 'commitProfileMutation').mockRejectedValueOnce(new Error('disk offline'));
    c.actions.setCoopMode(true);
    await internal.queuedWrites;
    await settleTasks();
    expect(c.hudStore.getSnapshot().profileV4.coopModeEnabled).toBe(false);
  });

  it('BUG-47: a late success never reverts a newer toggle', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    const storage = internal.storage!;
    const write = gate();
    const commit = storage.commitProfileMutation.bind(storage);
    vi.spyOn(storage, 'commitProfileMutation').mockImplementationOnce(async (mutate) => {
      const result = await commit(mutate);
      await write.opened;
      return result;
    });
    c.actions.setCoopMode(true);
    c.actions.updateSettings({ muted: true });
    c.actions.setArcadePureDefault(true);
    const seen: boolean[] = [];
    const unsubscribe = c.hudStore.subscribe(() => {
      const { settings, arcadePureDefault } = c.hudStore.getSnapshot().profileV4;
      seen.push(settings.muted && arcadePureDefault);
    });
    write.open();
    await internal.queuedWrites;
    unsubscribe();
    expect(seen).not.toContain(false);
    expect(c.hudStore.getSnapshot().profileV4).toMatchObject({ coopModeEnabled: true, arcadePureDefault: true, settings: { muted: true } });
  });

  it('BUG-48: a throw from the first frame after prewarm surfaces the display error, and Retry recovers', async () => {
    const onSimTick = vi.fn();
    const c = await bootFresh({
      storage: memStorage(),
      createRenderer: () => ({
        init: async () => true, prepareSector: async () => undefined, setCoverageOverlay: vi.fn(), resetVfx: vi.fn(),
        onSimTick, render: vi.fn(), dispose: vi.fn(),
      }) as unknown as PixiRenderer,
    });
    const internal = internalsOf(c);
    const world = await launch(c, { mode: 'solo', weapons: ['wpn_spread', null], seed: 1801 });
    c.mountCanvas(document.createElement('div'));
    await vi.waitFor(() => expect(internal.preparingSector).toBe(false));
    onSimTick.mockImplementationOnce(() => { throw new Error('lost buffer'); });
    initSectorTimeline(world, 'sec_2_azure_armada', 1, CONTENT_REGISTRY);
    internal.stepWorldOnce(world, 0, 0);
    await vi.waitFor(() => expect(c.hudStore.getSnapshot().sectorLoadError).not.toBeNull());
    expect(internal.loop.isPaused()).toBe(true);

    c.actions.retrySectorLoad();
    await vi.waitFor(() => expect(c.hudStore.getSnapshot()).toMatchObject({ sectorLoadError: null, preparingSector: false }));
    expect(internal.loop.isPaused()).toBe(false);
  });

  it('BUG-48: losing the GPU online and closing the room leaves no hold behind', async () => {
    let change!: (lost: boolean) => void;
    const c = await bootFresh({
      storage: memStorage(),
      createRenderer: () => ({
        init: async () => true, prepareSector: vi.fn(), setCoverageOverlay: vi.fn(), resetVfx: vi.fn(),
        onSimTick: vi.fn(), render: vi.fn(), dispose: vi.fn(),
        setContextLossListener: (cb: typeof change) => { change = cb ?? change; },
      }) as unknown as PixiRenderer,
    });
    const internal = internalsOf(c);
    await launch(c, { mode: 'solo', weapons: ['wpn_spread', null], seed: 1802 });
    c.mountCanvas(document.createElement('div'));
    await vi.waitFor(() => expect(internal.preparingSector).toBe(false));
    const hold = vi.fn();
    Object.assign(c, { online: { close: vi.fn(), hold, view: { pilot: 0, held: [false, false], finished: [false, false], status: 'playing' } } });
    change(true);
    expect(hold).toHaveBeenLastCalledWith(true);
    // The room closes while the GPU is still lost, so nobody is left to answer the hold.
    c.closeRoom();
    change(false);
    c.actions.setPaused(true);
    c.actions.setPaused(false);
    expect(c.hudStore.getSnapshot().paused).toBe(false);

    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 1803 });
    await vi.waitFor(() => expect(internal.preparingSector).toBe(false));
    c.actions.setPaused(true);
    expect(internal.loop.isPaused()).toBe(true);
    c.actions.setPaused(false);
    expect(internal.loop.isPaused()).toBe(false);
    expect(c.hudStore.getSnapshot().paused).toBe(false);
  });

  it('BUG-49: a frame error on the final tick still settles the finished run', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 1901 });
    const world = dbg().getWorldState()!;
    addScore(world, 1_500, CONTENT_REGISTRY);
    world.phase = 'Victory';
    (c as unknown as { handleLoopFatalError(err: unknown): void }).handleLoopFatalError(new Error('kaboom'));
    await internal.settlePromise;
    await internal.queuedWrites;
    expect(c.hudStore.getSnapshot().debrief).toMatchObject({ outcome: 'victory', rewardsBanked: true, score: 1_500 });
    expect((await internal.storage!.loadProfile())?.settledRunIds).toContain(internal.runId);
  });

  it('BUG-49: Resume is ignored while the run is being settled', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 1902 });
    const write = gate();
    const commit = internal.storage!.commitSortieSettlement.bind(internal.storage);
    vi.spyOn(internal.storage!, 'commitSortieSettlement').mockImplementationOnce(async (req) => {
      await write.opened;
      return commit(req);
    });
    c.actions.setPaused(true);
    c.actions.restartSortie();
    c.actions.setPaused(false);
    expect(c.hudStore.getSnapshot().paused).toBe(true);
    expect(internal.loop.isPaused()).toBe(true);
    write.open();
    await internal.settlePromise;
    await settleTasks();
    expect(c.hudStore.getSnapshot()).toMatchObject({ screen: 'combat', paused: false });
  });

  it('BUG-49: a frame error after the wingmate finished pauses locally, and Resume lifts it without the relay', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'coop', p2Weapon: 'wpn_beam', seed: 1903 });
    const hold = vi.fn();
    Object.assign(c, { online: { close: vi.fn(), hold, view: { pilot: 0, held: [false, false], finished: [false, true], status: 'playing' } } });
    (c as unknown as { handleLoopFatalError(err: unknown): void }).handleLoopFatalError(new Error('kaboom'));
    expect(hold).not.toHaveBeenCalled();
    expect(c.hudStore.getSnapshot()).toMatchObject({ screen: 'combat', paused: true });
    expect(c.hudStore.getSnapshot().storageWarning).toContain('kaboom');
    c.actions.setPaused(false);
    expect(c.hudStore.getSnapshot()).toMatchObject({ paused: false, storageWarning: null });
    expect(internal.loop.isPaused()).toBe(false);
  });

  it('BUG-50: two equal-seed launches in one millisecond get their own run ids and both bank', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    const runs: string[] = [];
    for (let i = 0; i < 2; i++) {
      dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 2001 });
      runs.push(internal.runId);
      addScore(dbg().getWorldState()!, 1_000 + i, CONTENT_REGISTRY);
      await internal.handleSortieEnd('game_over');
    }
    expect(new Set(runs).size).toBe(2);
    const saved = (await internal.storage!.loadProfile())!;
    expect(saved.settledRunIds).toEqual(expect.arrayContaining(runs));
    expect(saved.stats.totalSorties).toBe(2);
  });

  it('BUG-85: dispose lets a queued settlement reach the store and publishes no late Debrief', async () => {
    const c = await bootFresh({ disableRenderer: true });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 2101 });
    const runId = internal.runId;
    addScore(dbg().getWorldState()!, 3_100, CONTENT_REGISTRY);
    const storage = internal.storage!;
    const closed = vi.spyOn(storage, 'close');
    const ending = internal.handleSortieEnd('victory');
    c.dispose();
    expect(closed).not.toHaveBeenCalled();
    await ending;
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(c.hudStore.getSnapshot().debrief).toBeNull();

    const reader = await IndexedDBStorageV4.open();
    try {
      expect((await reader.loadProfile())?.settledRunIds).toContain(runId);
    } finally {
      reader.close();
    }
  });

  it('BUG-85: a slow older deploy probe cannot clear what a newer probe established', async () => {
    const script = document.createElement('script');
    script.type = 'module';
    script.setAttribute('src', '/assets/index-old.js');
    document.head.appendChild(script);
    const page = (src: string) => ({
      ok: true,
      headers: { get: () => 'text/html' },
      text: async () => `<html><script type="module" src="${src}"></script></html>`,
    }) as unknown as Response;
    const replies: Array<(res: Response) => void> = [];
    try {
      const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
      vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((resolve) => replies.push(resolve)));
      const probe = () => internalsOf(c).display.probeStaleDeploy();
      const older = probe();
      const newer = probe();
      replies[1]!(page('/assets/index-new.js'));
      await newer;
      expect(c.hudStore.getSnapshot().storageWarning).toContain('newer version');
      replies[0]!(page('/assets/index-old.js'));
      await older;
      expect(c.hudStore.getSnapshot().storageWarning).toContain('newer version');
    } finally {
      script.remove();
    }
  });

  it('BUG-85: a failed settlement claims no high-score rank', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    const internal = internalsOf(c);
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 2102 });
    addScore(dbg().getWorldState()!, 5_000, CONTENT_REGISTRY);
    await internal.handleSortieEnd('victory');
    expect(c.hudStore.getSnapshot().debrief?.highScoreRank).toBe(1);

    // The same score, plane and sector match the entry above, but this run was never written.
    vi.spyOn(internal.storage!, 'commitSortieSettlement').mockRejectedValueOnce(new Error('disk offline'));
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 2103 });
    addScore(dbg().getWorldState()!, 5_000, CONTENT_REGISTRY);
    await internal.handleSortieEnd('victory');
    expect(c.hudStore.getSnapshot().debrief).toMatchObject({ rewardsBanked: false, highScoreRank: null });
  });

  it('BUG-85: only the live run\'s own checkpoint counts as one an abort would clear', async () => {
    const { c, internal } = await bootWithBankedCheckpoint({ seed: 2104 });
    const push = () => (c as unknown as { pushSnapshot(): void }).pushSnapshot();
    expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(true);
    internal.checkpoint = { ...internal.checkpoint!, runId: 'run_other', ownerRunId: 'run_other' };
    push();
    expect(c.hudStore.getSnapshot().hasCheckpoint).toBe(false);
  });

  it('BUG-85: unchanged boss lists keep their reference while the boss clock runs', async () => {
    const c = await bootFresh({ disableRenderer: true, storage: memStorage() });
    dbg().startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 2105 });
    const world = dbg().getWorldState()!;
    spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
    const push = () => (c as unknown as { pushSnapshot(): void }).pushSnapshot();
    push();
    const before = c.hudStore.getSnapshot().boss;
    expect(before.parts.length).toBeGreaterThan(0);
    world.boss.elapsedTicks += 60;
    push();
    const after = c.hudStore.getSnapshot().boss;
    expect(after.elapsedTicks).not.toBe(before.elapsedTicks);
    expect(after.parts).toBe(before.parts);
    expect(after.cores).toBe(before.cores);
  });
});
