// Fire Sharker v0.1 — integration root: owns the platform services (loop, input,
// storage, audio, renderer), drives the deterministic sim once per fixed step and
// pushes immutable HUD snapshots into `HudStore` for React.
import type {
  BossHudSnapshot,
  CoopInputBannerState,
  DebriefSummarySnapshot,
  GameActions,
  HangarDeepLink,
  HudSnapshot,
  LatencyProbeSnapshot,
  PilotHudSnapshot,
  PowerBudgetReadout,
} from '@app/hudStore';
import {
  HudStore,
  computeGaugePercent,
  computeSortieMultiplierBps,
  createEmptyPilotHud,
} from '@app/hudStore';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { SLICE_UNLOCK_SECONDARY } from '@content/modules';
import type {
  AirframeId,
  BlueprintId,
  EvolutionId,
  ModuleId,
  ModuleSlot,
  ModuleTier,
  ResolvedPilotLoadout,
  RetrofitId,
  WeaponId,
} from '@content/types';
import type { GraphicsQuality, RenderDiagnostics } from '@content/display';
import type {
  BankedRunRewards,
  PilotLoadout,
  RetrofitCommand,
  RetrofitCommandAction,
  RunCheckpointV1,
  RunMode,
  SquadronSaveV1,
  UserSettingsSave,
} from '@content/saveTypes';
import { SECTOR1_BOSS_TIMEOUT_TICKS, SIM_SCHEMA_VERSION } from '@sim/constants';
import type { WorldState } from '@sim/state/world';
import {
  computeStateHash,
  createWorldState,
  deserializeWorldState,
  serializeWorldState,
} from '@sim/state/world';
import { getEvents } from '@sim/state/events';
import { stepWorld } from '@sim/step';
import { initSectorTimeline } from '@sim/systems/timeline';
import {
  applyDebriefPayout,
  applyRetrofitCommand,
  computeLoadoutPowerBudget,
  craftEvolution,
  craftModuleTier,
  resolvePlayerLoadout,
  unlockAirframe,
  unlockBlueprintWithFragments,
} from '@sim/systems/progression';
import { settleBossOutcome, spawnBoss } from '@sim/systems/boss';
import type { ReplayFileV1, ReplayHeader } from '@sim/replay';
import { ReplayRecorder, decodeReplayJson, encodeReplayJson, verifyReplay } from '@sim/replay';
import { FixedLoop } from '@platform/loop';
import { InputPoller } from '@platform/inputPoller';
import {
  EMPTY_REWARDS,
  createDefaultSquadronSave,
  createStorageAdapter,
  type StorageAdapter,
} from '@platform/storage';
import type { RenderAccessibilitySettings } from '@render/filters';
import { PixiRenderer, type CoverageReadout } from '@render/renderer';
import { AudioEngine } from '@audio/engine';

export interface DirectCombatOptions {
  readonly mode?: RunMode;
  readonly airframeId?: AirframeId;
  readonly weapon?: WeaponId;
  readonly secondaryWeaponId?: WeaponId | null;
  readonly evolution?: EvolutionId | null;
  readonly startWeaponLevel?: 1 | 2 | 3 | 4;
  readonly seed?: number;
  readonly maxSectorIndex?: number;
  readonly graphicsQuality?: GraphicsQuality;
  readonly segmentIndex?: number;
}

export interface ReplayVerifyReport {
  readonly ok: boolean;
  readonly mismatchTick: number;
  readonly expectedHash: number;
  readonly actualHash: number;
  readonly finalStateHash: number;
  readonly tick: number;
}

export interface FireSharkerDebugApi {
  runReplayJson(json: string): ReplayVerifyReport;
  getSnapshot(): HudSnapshot;
  getWorldState(): WorldState | null;
  getLatencyStats(): LatencyProbeSnapshot;
  getCoverageStats(): CoverageReadout;
  getRenderDiagnostics(): RenderDiagnostics;
  startDirectCombat(opts?: DirectCombatOptions): void;
  forceSettleSector1ForTest(opts?: { readonly fullDismantle?: boolean }): Promise<void>;
  dispatchTestKey(code: string, down: boolean): void;
}

declare module '@app/hudStore' {
  interface PilotHudSnapshot {
    /** Active sortie airframe for this pilot (never stale Hangar save). */
    readonly airframeId?: AirframeId;
  }
}

declare global {
  interface Window {
    __fireSharkerDebug?: FireSharkerDebugApi;
  }
}

const LATENCY_SAMPLE_MAX = 240;
const HUD_PUSH_TICK_INTERVAL = 2;
const CHECKPOINT_TICK_INTERVAL = 300;
const BOSS_WARNING_BANNER_TICKS = 120;
const FPS_WINDOW_MS = 500;
/** Upper bound on manual steps when fast-forwarding the 120t sector-clear grace in tests. */
const SECTOR_CLEAR_GRACE_SAFE_STEPS = 600;
const EMPTY_COVERAGE: CoverageReadout = { coveredPx: 0, coverageRatio: 0 };
const INITIAL_REROLLS: readonly [number, number] = [1, 1];

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function toRenderA11y(settings: UserSettingsSave): RenderAccessibilitySettings {
  return {
    alwaysShowHitbox: settings.alwaysShowHitbox,
    screenShake: settings.screenShake,
    reducedFlash: settings.reducedFlash,
    colorBlindMode: settings.colorBlindMode,
    audioAlertBanners: settings.audioAlertBanners,
    graphicsQuality: settings.graphicsQuality,
    displayScaleMode: settings.displayScaleMode,
  };
}

function emptyBossHud(): BossHudSnapshot {
  return {
    active: false,
    bossId: null,
    coreHpSub: 0,
    coreMaxHpSub: 0,
    aliveHardpoints: 0,
    totalHardpoints: 0,
    armorActive: false,
    phaseIndex: 0,
    elapsedTicks: 0,
    timeoutTicks: SECTOR1_BOSS_TIMEOUT_TICKS,
    warningBannerTicks: 0,
  };
}

function freshRunId(seed: number): string {
  return `run_${seed.toString(36)}_${Date.now().toString(36)}`;
}

function freshSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
}

function toBankedRewards(rewards: BankedRunRewards): BankedRunRewards {
  return {
    salvage: rewards.salvage,
    squadronXp: rewards.squadronXp,
    blueprintFragments: rewards.blueprintFragments,
    blueprintFragmentProgress: { ...rewards.blueprintFragmentProgress },
    newBlueprints: [...rewards.newBlueprints],
    clearedBossIds: [...rewards.clearedBossIds],
    reachedBossIds: [...rewards.reachedBossIds],
  };
}

/** `total − credited`, clamped at zero, so a fallback payout never re-pays banked rewards. */
function uncreditedRewards(total: BankedRunRewards, credited: BankedRunRewards): BankedRunRewards {
  const progress: Partial<Record<BlueprintId, number>> = {};
  for (const id of Object.keys(total.blueprintFragmentProgress) as BlueprintId[]) {
    const gain = Math.max(0, (total.blueprintFragmentProgress[id] ?? 0) - (credited.blueprintFragmentProgress[id] ?? 0));
    if (gain > 0) progress[id] = gain;
  }
  return {
    salvage: Math.max(0, total.salvage - credited.salvage),
    squadronXp: Math.max(0, total.squadronXp - credited.squadronXp),
    blueprintFragments: Math.max(0, total.blueprintFragments - credited.blueprintFragments),
    blueprintFragmentProgress: progress,
    newBlueprints: total.newBlueprints.filter((id) => !credited.newBlueprints.includes(id)),
    clearedBossIds: total.clearedBossIds.filter((id) => !credited.clearedBossIds.includes(id)),
    reachedBossIds: total.reachedBossIds.filter((id) => !credited.reachedBossIds.includes(id)),
  };
}

interface SortieLaunch {
  readonly mode: RunMode;
  readonly p1: PilotLoadout;
  readonly p2: PilotLoadout;
  readonly startWeaponLevel: 1 | 2 | 3 | 4;
  readonly seed: number;
  readonly maxSectorIndex: number;
  readonly evolution: EvolutionId | null;
  readonly forceSecondaryUnlocked?: boolean;
}

export class GameController implements GameActions {
  readonly hudStore: HudStore;
  readonly actions: GameActions;

  private save: SquadronSaveV1 = createDefaultSquadronSave();
  private storage: StorageAdapter | null = null;
  private checkpoint: RunCheckpointV1 | null = null;
  private readonly audio = new AudioEngine();
  private readonly inputPoller: InputPoller;
  private readonly loop: FixedLoop;
  private renderer: PixiRenderer | null = null;
  private rendererGeneration = 0;

  private world: WorldState | null = null;
  private recorder: ReplayRecorder | null = null;
  private lastReplay: ReplayFileV1 | null = null;
  private replayTruncated = false;
  private inputLog: number[] = [];
  private retrofitCommands: RetrofitCommand[] = [];
  private runId = '';
  private currentSeed = 0;
  private currentMaxSectorIndex = CONTENT_REGISTRY.sectorOrder.length - 1;
  private lastSectorIndex = 0;
  private lastLaunch: SortieLaunch | null = null;
  private debrief: DebriefSummarySnapshot | null = null;
  private settling = false;
  private settlePromise: Promise<void> | null = null;
  /** Serializes every durable write so Hangar edits never interleave with run commits. */
  private storageQueue: Promise<void> = Promise.resolve();

  private screen: HudSnapshot['screen'] = 'title';
  private paused = false;
  private showF3Overlay = false;
  private audioUnlocked = false;
  private latencyProbeEnabled = false;
  private latencyMarkerEnabled = false;
  private urlStartWeaponLevel: 1 | 2 | 3 | 4 = 1;
  private lastSeenInputMs = 0;
  private pendingInputEventMs = -1;
  private lastInputToStepMs = 0;
  private markerFlashTicks = 0;
  private readonly latencySamples: number[] = [];
  private pendingInputFrame = false;
  private runStartUnlockedBlueprints: readonly BlueprintId[] = [];
  private bossWarningTicks = 0;
  private alertBanner: string | null = null;
  private fpsFrames = 0;
  private fpsWindowStartMs = 0;
  private fps = 0;
  private vfxCoveragePx = 0;
  private vfxCoveragePct = 0;
  private tabLockConflict = false;
  private storageWarning: string | null = null;
  private coopInputStatus: CoopInputBannerState = {
    valid: true,
    reason: 'ok',
    p1Source: 'keyboard',
    p2Source: null,
  };
  private coopSwapped = false;
  private lastPhase: HudSnapshot['phase'] = 'Playing';
  private lastBossActive = false;
  private lastRetrofitActive = false;
  private maxMedalChainBps = 0;
  private peakWeaponLevel: 1 | 2 | 3 | 4 = 1;

  private initGeneration = 0;
  private initialized = false;
  private readonly disposers: Array<() => void> = [];

  constructor() {
    this.hudStore = new HudStore(this.buildSnapshot());
    this.actions = {
      startSortie: (opts) => this.startSortie(opts),
      resumeCheckpoint: () => this.resumeCheckpoint(),
      discardCheckpoint: () => this.discardCheckpoint(),
      openHangar: (target) => this.openHangar(target),
      openTitle: () => this.openTitle(),
      setPaused: (paused) => this.setPaused(paused),
      restartSortie: () => this.restartSortie(),
      abortToHangar: () => this.abortToHangar(),
      submitRetrofitAction: (pilot, action) => this.submitRetrofitAction(pilot, action),
      exportReplayJson: () => this.exportReplayJson(),
      downloadReplay: () => this.downloadReplay(),
      toggleFullscreen: () => this.toggleFullscreen(),
      unlockAudio: () => this.unlockAudio(),
      setCoopMode: (enabled) => this.setCoopMode(enabled),
      swapCoopInputSources: () => this.swapCoopInputSources(),
      updatePilotLoadout: (pilot, patch) => this.updatePilotLoadout(pilot, patch),
      equipModule: (pilot, slot, moduleId, tier) => this.equipModule(pilot, slot, moduleId, tier),
      craftEvolution: (evolutionId) => this.craftEvolution(evolutionId),
      craftModuleTier: (moduleId, tier) => this.craftModuleTier(moduleId, tier),
      unlockBlueprintWithFragments: (blueprintId) => this.unlockBlueprintWithFragments(blueprintId),
      unlockAirframe: (airframeId) => this.unlockAirframe(airframeId),
      selectAirframe: (pilot, airframeId) => this.selectAirframe(pilot, airframeId),
      updateSettings: (patch) => this.updateSettings(patch),
      playUiCue: (cue) => this.playUiCue(cue),
    };
    this.inputPoller = new InputPoller({
      onPauseToggle: () => this.onPauseToggle(),
      onCoopValidationChange: (validation) => {
        this.coopInputStatus = {
          valid: validation.valid,
          reason: validation.reason,
          p1Source: validation.p1Source,
          p2Source: validation.p2Source,
        };
        // A pilot losing their pad mid-fight pauses so the warning is read, not flown through.
        if (!validation.valid && this.screen === 'combat' && this.world?.mode === 'coop' && this.world.phase === 'Playing' && !this.paused) {
          this.setPaused(true);
          return;
        }
        this.pushSnapshot();
      },
    });
    this.inputPoller.setKeyBindings(this.save.settings.keyBindings);
    this.inputPoller.setDeadzone(this.save.settings.stickDeadzone);
    this.loop = new FixedLoop({
      onFrame: () => this.inputPoller.update(),
      onStep: () => this.onStep(),
      onRender: (alpha) => this.onRender(alpha),
      onBlurResetInputs: () => {
        this.inputPoller.clearHeldUntilRelease();
        if (this.screen === 'combat' && this.world?.phase === 'Playing' && !this.paused) {
          this.paused = true;
          this.syncInputCapture();
          this.pushSnapshot();
        }
      },
    });
  }

  private syncInputCapture(): void {
    const inActivePlay = this.screen === 'combat' && this.world?.phase === 'Playing' && !this.paused;
    this.inputPoller.setCombatCaptureEnabled(inActivePlay);
    const mode = this.world?.mode ?? (this.save.coopModeEnabled ? 'coop' : 'solo');
    this.inputPoller.setMode(mode);
    // Live 2P combat keeps each pilot on their own source across hot-plug events.
    this.inputPoller.setCombatSourceLock(this.screen === 'combat' && this.world?.mode === 'coop');
  }

  /** Runs `op` after every previously queued storage write has settled. */
  private enqueueStorage<T>(op: () => Promise<T>): Promise<T> {
    const run = this.storageQueue.then(op);
    this.storageQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /* ------------------------------------------------------------------ */
  /* Lifecycle                                                           */
  /* ------------------------------------------------------------------ */

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    const generation = ++this.initGeneration;
    const alive = (): boolean => generation === this.initGeneration;

    const params = new URLSearchParams(window.location.search);
    this.latencyProbeEnabled = params.get('latencyProbe') === '1';
    this.latencyMarkerEnabled = params.get('latencyMarker') === '1';
    const weaponLevel = Number(params.get('weaponLevel'));
    this.urlStartWeaponLevel = weaponLevel >= 1 && weaponLevel <= 4 ? (weaponLevel as 1 | 2 | 3 | 4) : 1;

    const storage = await createStorageAdapter();
    if (!alive()) {
      storage.close();
      return;
    }
    this.storage = storage;
    storage.onTabLockConflict = () => {
      this.tabLockConflict = true;
      this.pushSnapshot();
    };
    this.save = (await storage.loadSquadron()) ?? createDefaultSquadronSave();
    if (!alive()) return;
    this.checkpoint = await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH).catch(() => null);
    if (!alive()) return;
    this.storageWarning = storage.durabilityWarning;

    this.applySettingsToServices(this.save.settings);

    this.audio.init().catch(() => undefined);
    this.disposers.push(
      this.audio.onUnlockChange((unlocked) => {
        this.audioUnlocked = unlocked;
        if (unlocked) this.playScreenMusic();
        this.pushSnapshot();
      }),
    );
    const detachUnlock = this.audio.attachUnlockListeners(window);
    const detachAudioLifecycle = this.audio.attachLifecycle(window, document);
    this.disposers.push(detachUnlock, detachAudioLifecycle);

    this.inputPoller.attach(window);
    this.syncInputCapture();
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    const onKeydown = (event: KeyboardEvent): void => {
      if (event.code === 'F3') {
        event.preventDefault();
        this.showF3Overlay = !this.showF3Overlay;
        this.renderer?.setCoverageOverlay(this.showF3Overlay);
        this.pushSnapshot();
      } else if (event.code === 'F11') {
        event.preventDefault();
        this.toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeydown);
    this.disposers.push(() => window.removeEventListener('keydown', onKeydown));

    this.disposers.push(this.loop.attachLifecycleListeners(window, document));

    window.__fireSharkerDebug = this.createDebugApi();
    this.disposers.push(() => {
      delete window.__fireSharkerDebug;
    });

    this.fpsWindowStartMs = performance.now();
    this.loop.start();
    this.pushSnapshot();
  }

  dispose(): void {
    this.initGeneration++;
    this.initialized = false;
    for (const dispose of this.disposers.splice(0).reverse()) dispose();
    this.loop.dispose();
    this.inputPoller.detach();
    this.mountCanvas(null);
    this.audio.dispose();
    this.storage?.close();
    this.storage = null;
  }

  mountCanvas(host: HTMLElement | null): void {
    const generation = ++this.rendererGeneration;
    const previous = this.renderer;
    this.renderer = null;
    previous?.dispose();
    if (host === null) return;

    const renderer = new PixiRenderer({
      host,
      accessibility: toRenderA11y(this.save.settings),
      latencyMarker: this.latencyMarkerEnabled,
      runSeed: this.currentSeed,
    });
    renderer.setCoverageOverlay(this.showF3Overlay);
    this.renderer = renderer;
    void renderer.init().then((ok) => {
      if (generation !== this.rendererGeneration) {
        renderer.dispose();
        return;
      }
      if (!ok) this.renderer = null;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Fixed-loop step / render                                            */
  /* ------------------------------------------------------------------ */

  private onStep(): void {
    const world = this.world;
    if (this.bossWarningTicks > 0) this.bossWarningTicks -= 1;
    if (this.markerFlashTicks > 0) this.markerFlashTicks -= 1;
    if (this.bossWarningTicks === 0) this.alertBanner = null;

    if (world === null || world.phase !== 'Playing' || this.paused) return;

    const lastInputMs = this.inputPoller.getLastInputEventMs();
    if (lastInputMs > this.lastSeenInputMs) {
      this.lastSeenInputMs = lastInputMs;
      this.pendingInputEventMs = lastInputMs;
      this.pendingInputFrame = true;
      this.markerFlashTicks = 6;
    }

    const p1Mask = this.inputPoller.consumeTickInput(0);
    const p2Mask = world.mode === 'coop' ? this.inputPoller.consumeTickInput(1) : 0;
    this.stepWorldOnce(world, p1Mask, p2Mask);
  }

  private stepWorldOnce(world: WorldState, p1Mask: number, p2Mask: number): void {
    this.recorder?.recordTick(p1Mask, p2Mask);
    this.inputLog.push(p1Mask, p2Mask);
    stepWorld(world, p1Mask, p2Mask, CONTENT_REGISTRY, {
      alreadyUnlockedBlueprints: this.runStartUnlockedBlueprints,
      maxSectorIndex: this.currentMaxSectorIndex,
    });
    if (world.economy.medalChainBps > this.maxMedalChainBps) {
      this.maxMedalChainBps = world.economy.medalChainBps;
    }
    const stepPeak = this.computePeakWeaponLevel(world);
    if (stepPeak > this.peakWeaponLevel) this.peakWeaponLevel = stepPeak;
    // Record 300t checkpoint AFTER RetrofitOffer resolves so order matches verifyReplay().
    if (world.tick % CHECKPOINT_TICK_INTERVAL === 0 && world.phase !== 'RetrofitOffer') {
      this.recorder?.recordCheckpoint(world.tick, computeStateHash(world));
    }

    const evs = getEvents(world.events);
    this.audio.handleEvents(evs);
    this.renderer?.onSimTick(world);
    for (const ev of evs) {
      if (ev.type === 'boss_spawned') {
        this.audio.playMusic('bgm_boss1');
      } else if (ev.type === 'boss_warning') {
        this.bossWarningTicks = BOSS_WARNING_BANNER_TICKS;
        this.alertBanner = 'WARNING — CAPITAL SIGNATURE';
      }
    }

    if (world.timeline.sectorIndex !== this.lastSectorIndex) {
      this.lastSectorIndex = world.timeline.sectorIndex;
      this.commitSectorCheckpoint(world);
      // Sector music resumes once the previous act's boss track has ended.
      this.playScreenMusic();
    }

    const phaseChanged = world.phase !== this.lastPhase;
    const bossChanged = world.boss.active !== this.lastBossActive;
    const retrofitChanged = world.retrofitOffer.active !== this.lastRetrofitActive;
    this.lastPhase = world.phase;
    this.lastBossActive = world.boss.active;
    this.lastRetrofitActive = world.retrofitOffer.active;

    if (phaseChanged) {
      this.syncInputCapture();
    }

    if (phaseChanged || bossChanged || retrofitChanged || world.tick % HUD_PUSH_TICK_INTERVAL === 0) {
      this.pushSnapshot();
    }

    if ((world.phase === 'Victory' || world.phase === 'GameOver') && !this.settling) {
      void this.handleSortieEnd(world.phase === 'Victory' ? 'victory' : 'game_over');
    }
  }

  private onRender(alpha: number): void {
    const world = this.world;
    if (world !== null && this.renderer !== null) {
      this.renderer.render({ world, alpha, inputFrame: this.pendingInputFrame });
      this.pendingInputFrame = false;
    }
    if (this.pendingInputEventMs >= 0) {
      const deltaMs = Math.max(0, performance.now() - this.pendingInputEventMs);
      this.pendingInputEventMs = -1;
      this.lastInputToStepMs = deltaMs;
      this.latencySamples.push(deltaMs);
      if (this.latencySamples.length > LATENCY_SAMPLE_MAX) this.latencySamples.shift();
    }
    if (this.showF3Overlay) {
      const stats = this.renderer?.getLastCoverageStats() ?? EMPTY_COVERAGE;
      this.vfxCoveragePx = stats.coveredPx;
      this.vfxCoveragePct = stats.coverageRatio * 100;
    }
    this.fpsFrames++;
    const nowMs = performance.now();
    const elapsed = nowMs - this.fpsWindowStartMs;
    if (elapsed >= FPS_WINDOW_MS) {
      this.fps = Math.round((this.fpsFrames * 1000) / elapsed);
      this.fpsFrames = 0;
      this.fpsWindowStartMs = nowMs;
      if (this.showF3Overlay) this.pushSnapshot();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Sortie lifecycle                                                    */
  /* ------------------------------------------------------------------ */

  private resolveLaunchLoadout(
    loadout: PilotLoadout,
    evolution: EvolutionId | null,
    forceSecondaryUnlocked = false,
  ): ResolvedPilotLoadout {
    const resolved = resolvePlayerLoadout(loadout, CONTENT_REGISTRY, {
      secondaryUnlocked: forceSecondaryUnlocked || SLICE_UNLOCK_SECONDARY || this.save.secondaryHardpointUnlocked,
    });
    return evolution === null ? resolved : { ...resolved, primaryEvolutionId: evolution };
  }

  private buildWorld(launch: SortieLaunch): { readonly world: WorldState; readonly header: ReplayHeader } {
    const sectorStart = CONTENT_REGISTRY.sectorOrder[0] ?? 'sec_1_emerald_foothills';
    const forceSec = launch.forceSecondaryUnlocked === true;
    const p1 = this.resolveLaunchLoadout(launch.p1, launch.evolution, forceSec);
    const p2 = this.resolveLaunchLoadout(launch.p2, launch.evolution, forceSec);
    const loadouts: readonly [ResolvedPilotLoadout, ResolvedPilotLoadout | null] =
      launch.mode === 'coop' ? [p1, p2] : [p1, null];
    const initialAutofire: readonly [boolean, boolean] = [
      this.save.settings.defaultAutofire,
      this.save.settings.defaultAutofire,
    ];
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: launch.seed,
      mode: launch.mode,
      sectorId: sectorStart,
      sectorIndex: 0,
      loadouts,
      startWeaponLevel: launch.startWeaponLevel,
      initialAutofire,
      initialRerolls: INITIAL_REROLLS,
    });
    initSectorTimeline(world, sectorStart, 0, CONTENT_REGISTRY);
    return {
      world,
      header: {
        simSchemaVersion: SIM_SCHEMA_VERSION,
        contentHash: CONTENT_HASH,
        runSeed: launch.seed,
        mode: launch.mode,
        sectorStart,
        finalSectorIndex: launch.maxSectorIndex,
        startWeaponLevel: launch.startWeaponLevel,
        initialAutofire,
        initialRerolls: INITIAL_REROLLS,
        alreadyUnlockedBlueprints: [...this.runStartUnlockedBlueprints],
        loadouts,
      },
    };
  }

  private launchSortie(launch: SortieLaunch): void {
    this.loop.setPaused(false);
    this.paused = false;
    this.tabLockConflict = false;
    this.settling = false;
    this.settlePromise = null;
    this.debrief = null;
    this.lastReplay = null;
    this.replayTruncated = false;
    this.inputLog = [];
    this.retrofitCommands = [];
    this.checkpoint = null;
    this.bossWarningTicks = 0;
    this.alertBanner = null;
    this.pendingInputFrame = false;
    this.lastPhase = 'Playing';
    this.lastBossActive = false;
    this.lastRetrofitActive = false;
    this.maxMedalChainBps = 0;
    this.peakWeaponLevel = launch.startWeaponLevel;
    this.lastSectorIndex = 0;
    this.currentSeed = launch.seed;
    this.currentMaxSectorIndex = launch.maxSectorIndex;
    this.runStartUnlockedBlueprints = [...this.save.unlockedBlueprints];
    this.runId = freshRunId(launch.seed);
    this.lastLaunch = launch;

    const { world, header } = this.buildWorld(launch);
    this.world = world;
    this.recorder = new ReplayRecorder(header);
    this.renderer?.resetVfx(launch.seed);
    this.screen = 'combat';
    this.syncInputCapture();
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    this.inputPoller.clearHeldUntilRelease();
    this.playScreenMusic();
    this.pushSnapshot();
  }

  private handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void> {
    const world = this.world;
    if (world === null) return Promise.resolve();
    if (this.settlePromise !== null) return this.settlePromise;
    this.settling = true;
    this.loop.setPaused(true);
    this.syncInputCapture();

    const finalStateHash = computeStateHash(world);
    this.lastReplay = this.recorder?.finalize(finalStateHash) ?? null;
    this.recorder = null;
    const rewards = outcome === 'abort' ? EMPTY_REWARDS : toBankedRewards(world.economy.bankedRewards);
    const sector1Ticks = outcome === 'victory' && world.timeline.sectorIndex === 0 ? world.tick : null;
    const statsUpdate = {
      mode: world.mode,
      score: world.economy.score,
      sector1Ticks,
      fullDismantled: world.boss.fullDismantled,
    };
    const runId = this.runId;
    const nowIso = new Date().toISOString();
    // Apply only run statistics onto the pre-settlement save; `commitSortieSettlement`
    // performs the single atomic reward credit so rewards are never double-counted.
    const statsOnlyBase: SquadronSaveV1 = {
      ...applyDebriefPayout(this.save, EMPTY_REWARDS, statsUpdate),
      updatedAtIso: nowIso,
    };
    // Storage-less fallback: banked checkpoint rewards were already applied to `this.save`
    // by `commitSectorCheckpoint`, so only the uncredited remainder may be paid here.
    const alreadyBanked =
      this.checkpoint !== null && this.checkpoint.runId === runId ? this.checkpoint.bankedRewards : EMPTY_REWARDS;
    const fallbackRewards = uncreditedRewards(rewards, alreadyBanked);
    const buildFallbackSave = (base: SquadronSaveV1): SquadronSaveV1 => ({
      ...applyDebriefPayout(base, fallbackRewards, statsUpdate),
      updatedAtIso: nowIso,
      settledRunIds: base.settledRunIds.includes(runId) ? base.settledRunIds : [...base.settledRunIds, runId],
    });
    const memoryFallbackSave = buildFallbackSave(this.save);
    const activePilots = world.players.filter((p) => p.active);
    const totalKills = activePilots.reduce((sum, p) => sum + p.stats.kills, 0);
    const totalGrazes = activePilots.reduce((sum, p) => sum + p.stats.grazes, 0);
    const retrofitsTaken: RetrofitId[] = [];
    for (const p of activePilots) {
      for (const rf of p.retrofits) {
        if (!retrofitsTaken.includes(rf)) retrofitsTaken.push(rf);
      }
    }
    const peakWeaponLevel = Math.max(this.peakWeaponLevel, this.computePeakWeaponLevel(world)) as 1 | 2 | 3 | 4;
    const maxMedalChainBps = Math.max(this.maxMedalChainBps, world.economy.medalChainBps);
    const debrief: DebriefSummarySnapshot = {
      outcome,
      mode: world.mode,
      tick: world.tick,
      score: world.economy.score,
      finalStateHash,
      bossDefeated: world.boss.defeated,
      bossTimedOut: world.boss.timedOut,
      bossFullDismantled: world.boss.fullDismantled,
      sectorNoHit: world.timeline.sectorNoHitValid,
      rewards,
      hasReplay: this.lastReplay !== null && !this.replayTruncated,
      kills: totalKills,
      grazes: totalGrazes,
      maxMedalChainBps,
      peakWeaponLevel,
      retrofitsTaken,
    };
    this.audio.playMusic('bgm_hangar');

    const storage = this.storage;
    // The save is assigned inside the queued op so the next queued write never persists a
    // pre-settlement snapshot over the payout that just landed.
    const commit: Promise<SquadronSaveV1> =
      storage === null
        ? Promise.resolve(memoryFallbackSave)
        : this.enqueueStorage(async () => {
            try {
              const next = await storage.commitSortieSettlement({
                kind: 'settlement',
                runId,
                rewards,
                squadron: statsOnlyBase,
                deleteCheckpointRunId: runId,
                outcome,
              });
              this.save = next;
              return next;
            } catch {
              const fallback = buildFallbackSave(this.save);
              this.save = fallback;
              return fallback;
            }
          });
    const promise = commit.then(() => {
      if (this.runId === runId) this.checkpoint = null;
      if (this.runId === runId && this.screen === 'combat') this.debrief = debrief;
      this.pushSnapshot();
    });
    this.settlePromise = promise;
    return promise;
  }

  private commitSectorCheckpoint(world: WorldState): void {
    const storage = this.storage;
    if (storage === null) return;
    const checkpoint: RunCheckpointV1 = {
      schemaVersion: 1,
      runId: this.runId,
      savedAtIso: new Date().toISOString(),
      simSchemaVersion: SIM_SCHEMA_VERSION,
      contentHash: CONTENT_HASH,
      paidThroughSector: world.timeline.sectorIndex,
      mode: world.mode,
      nextSectorId: world.timeline.sectorId,
      seed: this.currentSeed,
      p1LoadoutSnapshot: at(world.players, 0).loadout,
      p2LoadoutSnapshot: world.mode === 'coop' ? at(world.players, 1).loadout : null,
      worldSnapshot: serializeWorldState(world),
      inputLog: [...this.inputLog],
      retrofitCommands: [...this.retrofitCommands],
      bankedRewards: toBankedRewards(world.economy.bankedRewards),
      maxSectorIndex: this.currentMaxSectorIndex,
    };
    void this.enqueueStorage(async () => {
      const next = await storage.commitSectorCheckpoint({ kind: 'checkpoint', checkpoint, squadron: this.save });
      this.save = next;
      return next;
    })
      .then(() => {
        if (this.runId === checkpoint.runId && this.world === world) this.checkpoint = checkpoint;
        this.pushSnapshot();
      })
      .catch(() => undefined);
  }

  private leaveCombat(screen: 'title' | 'hangar'): void {
    this.world = null;
    this.recorder = null;
    this.lastReplay = null;
    this.debrief = null;
    // An in-flight settlement keeps tracked via `settlePromise` so awaiters get the real commit.
    this.paused = false;
    this.loop.setPaused(false);
    this.inputPoller.clearHeldUntilRelease();
    this.screen = screen;
    this.syncInputCapture();
    this.playScreenMusic();
    this.pushSnapshot();
  }

  private playScreenMusic(): void {
    const world = this.world;
    if (this.screen === 'combat' && world !== null && (world.phase === 'Playing' || world.phase === 'RetrofitOffer')) {
      this.audio.playMusic(world.boss.active ? 'bgm_boss1' : 'bgm_sector1');
    } else {
      this.audio.playMusic('bgm_hangar');
    }
  }

  private onPauseToggle(): void {
    if (this.screen !== 'combat' || this.world?.phase !== 'Playing') return;
    this.setPaused(!this.paused);
  }

  /* ------------------------------------------------------------------ */
  /* GameActions                                                         */
  /* ------------------------------------------------------------------ */

  startSortie(opts?: { readonly mode?: RunMode; readonly p1PrimaryWeapon?: WeaponId; readonly startWeaponLevel?: 1 | 2 | 3 | 4 }): void {
    const mode = opts?.mode ?? (this.save.coopModeEnabled ? 'coop' : 'solo');
    if (mode === 'coop') {
      this.coopInputStatus = this.inputPoller.validateCoopInputs();
      if (!this.coopInputStatus.valid) {
        this.audio.playUi('ui_error');
        this.pushSnapshot();
        return;
      }
    }
    const p1Base = this.save.p1Loadout;
    let p1: PilotLoadout = p1Base;
    const override = opts?.p1PrimaryWeapon;
    if (override !== undefined && override !== p1Base.primaryWeaponId) {
      // Primary and Secondary must never be the same weapon: swap, or replace and drop the evolution.
      p1 =
        override === p1Base.secondaryWeaponId
          ? {
              ...p1Base,
              primaryWeaponId: override,
              primaryEvolutionId: p1Base.secondaryEvolutionId,
              secondaryWeaponId: p1Base.primaryWeaponId,
              secondaryEvolutionId: p1Base.primaryEvolutionId,
            }
          : { ...p1Base, primaryWeaponId: override, primaryEvolutionId: null };
    }
    this.hangarFocusTarget = null;
    this.launchSortie({
      mode,
      p1,
      p2: this.save.p2Loadout,
      startWeaponLevel: opts?.startWeaponLevel ?? this.urlStartWeaponLevel,
      seed: freshSeed(),
      maxSectorIndex: 0,
      evolution: null,
    });
  }

  resumeCheckpoint(): void {
    const storage = this.storage;
    const checkpoint = this.checkpoint;
    if (storage === null || checkpoint === null) return;
    const runId = checkpoint.runId;
    void storage
      .consumeCheckpointForResume(runId)
      .then((cp) => {
        if (cp === null) {
          if (storage.lastResumeRejection === 'tab_lock') {
            // Another tab is live on this run: keep the checkpoint for a later retry.
            this.tabLockConflict = true;
          } else {
            this.checkpoint = null;
          }
          this.storageWarning = storage.durabilityWarning;
          this.pushSnapshot();
          return;
        }
        const world = deserializeWorldState(cp.worldSnapshot);
        this.loop.setPaused(false);
        this.paused = false;
        this.tabLockConflict = false;
        this.settling = false;
        this.settlePromise = null;
        this.debrief = null;
        this.lastReplay = null;
        this.replayTruncated = true;
        this.inputLog = [...cp.inputLog];
        this.retrofitCommands = [...cp.retrofitCommands];
        this.bossWarningTicks = 0;
        this.alertBanner = null;
        this.lastPhase = world.phase;
        this.lastBossActive = world.boss.active;
        this.lastRetrofitActive = world.retrofitOffer.active;
        this.maxMedalChainBps = world.economy.medalChainBps;
        this.peakWeaponLevel = this.computePeakWeaponLevel(world);
        this.lastSectorIndex = world.timeline.sectorIndex;
        this.currentSeed = cp.seed;
        this.currentMaxSectorIndex = cp.maxSectorIndex ?? Math.max(0, world.timeline.sectorIndex);
        this.runStartUnlockedBlueprints = [...this.save.unlockedBlueprints];
        this.runId = cp.runId;
        this.lastLaunch = null;
        this.world = world;
        this.recorder = new ReplayRecorder({
          simSchemaVersion: SIM_SCHEMA_VERSION,
          contentHash: CONTENT_HASH,
          runSeed: cp.seed,
          mode: cp.mode,
          sectorStart: CONTENT_REGISTRY.sectorOrder[0] ?? 'sec_1_emerald_foothills',
          finalSectorIndex: world.timeline.sectorIndex,
          startWeaponLevel: at(world.players, 0).weaponLevel,
          initialAutofire: [this.save.settings.defaultAutofire, this.save.settings.defaultAutofire],
          initialRerolls: INITIAL_REROLLS,
          alreadyUnlockedBlueprints: [...this.runStartUnlockedBlueprints],
          loadouts: [at(world.players, 0).loadout, world.mode === 'coop' ? at(world.players, 1).loadout : null],
        });
        this.renderer?.resetVfx(cp.seed);
        this.screen = 'combat';
        this.syncInputCapture();
        this.coopInputStatus = this.inputPoller.validateCoopInputs();
        this.inputPoller.clearHeldUntilRelease();
        this.playScreenMusic();
        this.pushSnapshot();
      })
      .catch(() => {
        // A corrupt snapshot must not leak this tab's lease on the run.
        storage.releaseRunLock(runId);
        this.checkpoint = null;
        this.pushSnapshot();
      });
  }

  discardCheckpoint(): void {
    const storage = this.storage;
    const checkpoint = this.checkpoint;
    this.checkpoint = null;
    this.tabLockConflict = false;
    this.pushSnapshot();
    if (storage === null || checkpoint === null) return;
    void this.enqueueStorage(() => storage.deleteCheckpoint(checkpoint.runId)).catch(() => undefined);
  }

  private hangarFocusTarget: HangarDeepLink | null = null;

  openHangar(target?: HangarDeepLink): void {
    this.hangarFocusTarget = target ?? null;
    this.leaveCombat('hangar');
  }

  openTitle(): void {
    this.hangarFocusTarget = null;
    this.leaveCombat('title');
  }

  setPaused(paused: boolean): void {
    if (this.screen !== 'combat' || this.world === null || this.world.phase !== 'Playing') return;
    if (!paused && this.world.mode === 'coop' && !this.coopInputStatus.valid) {
      this.audio.playUi('ui_error');
      this.pushSnapshot();
      return;
    }
    this.paused = paused;
    this.loop.setPaused(paused);
    this.inputPoller.clearHeldUntilRelease();
    this.syncInputCapture();
    this.pushSnapshot();
  }

  restartSortie(): void {
    const world = this.world;
    const active = world !== null && (world.phase === 'Playing' || world.phase === 'RetrofitOffer');
    const launch = (): void => {
      const last = this.lastLaunch;
      if (last === null) {
        this.startSortie();
        return;
      }
      this.launchSortie({ ...last, seed: freshSeed() });
    };
    if (!active) {
      launch();
      return;
    }
    if (this.settling) return; // an in-flight restart launches once its settlement lands
    // The abandoned run is settled atomically (payout, checkpoint delete, tab-lock release) first.
    this.loop.setPaused(true);
    void this.handleSortieEnd('abort').then(launch, launch);
  }

  abortToHangar(): void {
    this.hangarFocusTarget = null;
    this.checkpoint = null;
    if (this.world !== null && (this.world.phase === 'Playing' || this.world.phase === 'RetrofitOffer')) {
      void this.handleSortieEnd('abort');
    }
    this.leaveCombat('hangar');
  }

  submitRetrofitAction(pilot: 0 | 1, action: RetrofitCommandAction): void {
    const world = this.world;
    if (world === null || world.phase !== 'RetrofitOffer') return;
    const cmd: RetrofitCommand = { atTick: world.tick, pilot, action };
    const ok = applyRetrofitCommand(world, cmd, CONTENT_REGISTRY);
    if (!ok) {
      this.audio.playUi('ui_error');
      return;
    }
    this.recorder?.recordRetrofitCommand(cmd);
    this.retrofitCommands.push(cmd);
    this.audio.playUi('ui_confirm');
    this.lastRetrofitActive = world.retrofitOffer.active;
    const nextPhase = (world as WorldState).phase;
    this.lastPhase = nextPhase;
    if (nextPhase === 'Playing') {
      if (world.tick > 0 && world.tick % CHECKPOINT_TICK_INTERVAL === 0) {
        this.recorder?.recordCheckpoint(world.tick, computeStateHash(world));
      }
      this.inputPoller.clearHeldUntilRelease();
      this.loop.setPaused(this.paused);
      this.syncInputCapture();
    }
    this.pushSnapshot();
  }

  exportReplayJson(): string | null {
    if (this.lastReplay === null || this.replayTruncated) return null;
    return encodeReplayJson(this.lastReplay);
  }

  downloadReplay(): void {
    const json = this.exportReplayJson();
    if (json === null) return;
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `fire_sharker_replay_${this.runId}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  toggleFullscreen(): void {
    if (document.fullscreenElement !== null) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    }
  }

  unlockAudio(): void {
    this.audio.unlock().catch(() => undefined);
  }

  setCoopMode(enabled: boolean): void {
    this.updateSave({ ...this.save, coopModeEnabled: enabled });
    this.syncInputCapture();
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    this.pushSnapshot();
  }

  swapCoopInputSources(): void {
    this.coopSwapped = !this.coopSwapped;
    this.inputPoller.setSwapP1P2(this.coopSwapped);
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    this.audio.playUi('ui_nav');
    this.pushSnapshot();
  }

  playUiCue(cue: 'ui_nav' | 'ui_confirm' | 'ui_cancel' | 'ui_error'): void {
    this.audio.playUi(cue);
  }

  updatePilotLoadout(pilot: 0 | 1, patch: Partial<PilotLoadout>): void {
    const key = pilot === 0 ? 'p1Loadout' : 'p2Loadout';
    this.updateSave({ ...this.save, [key]: { ...this.save[key], ...patch } });
  }

  equipModule(pilot: 0 | 1, slot: ModuleSlot, moduleId: ModuleId | null, tier?: ModuleTier): void {
    const key = pilot === 0 ? 'p1Loadout' : 'p2Loadout';
    const current = this.save[key];
    const resolvedTier = tier ?? (moduleId === null ? undefined : this.save.unlockedModules[moduleId]?.[0]) ?? 'standard';
    this.updateSave({
      ...this.save,
      [key]: {
        ...current,
        modules: { ...current.modules, [slot]: moduleId === null ? null : { moduleId, tier: resolvedTier } },
      },
    });
  }

  craftEvolution(evolutionId: EvolutionId): boolean {
    return this.craft((save) => craftEvolution(save, evolutionId, CONTENT_REGISTRY));
  }

  craftModuleTier(moduleId: ModuleId, tier: ModuleTier): boolean {
    return this.craft((save) => craftModuleTier(save, moduleId, tier, CONTENT_REGISTRY));
  }

  unlockBlueprintWithFragments(blueprintId: BlueprintId): boolean {
    return this.craft((save) => unlockBlueprintWithFragments(save, blueprintId, CONTENT_REGISTRY));
  }

  unlockAirframe(airframeId: AirframeId): boolean {
    return this.craft((save) => unlockAirframe(save, airframeId));
  }

  private computePeakWeaponLevel(world: WorldState): 1 | 2 | 3 | 4 {
    let peak: 1 | 2 | 3 | 4 = 1;
    for (const p of world.players) {
      if (p.active && p.weaponLevel > peak) peak = p.weaponLevel;
    }
    return peak;
  }

  selectAirframe(pilot: 0 | 1, airframeId: AirframeId): void {
    if (!this.save.unlockedAirframes.includes(airframeId)) {
      this.audio.playUi('ui_error');
      return;
    }
    this.updatePilotLoadout(pilot, { airframeId });
  }

  updateSettings(patch: Partial<UserSettingsSave>): void {
    const next: UserSettingsSave = { ...this.save.settings, ...patch };
    this.applySettingsToServices(next);
    this.updateSave({ ...this.save, settings: next });
  }

  private craft(craftFn: (save: SquadronSaveV1) => SquadronSaveV1 | null): boolean {
    const next = craftFn(this.save);
    if (next === null) {
      this.audio.playUi('ui_error');
      return false;
    }
    this.updateSave(next);
    this.audio.playUi('ui_confirm');
    return true;
  }

  private updateSave(next: SquadronSaveV1): void {
    this.save = next;
    this.persistSave();
    this.pushSnapshot();
  }

  /** Persists the current save after any in-flight run commit, so edits never clobber payouts. */
  private persistSave(): void {
    const storage = this.storage;
    if (storage === null) return;
    void this.enqueueStorage(() => storage.saveSquadron(this.save)).catch(() => undefined);
  }

  private applySettingsToServices(settings: UserSettingsSave): void {
    this.renderer?.setAccessibility(toRenderA11y(settings));
    this.inputPoller.setKeyBindings(settings.keyBindings);
    this.inputPoller.setDeadzone(settings.stickDeadzone);
    this.audio.setVolumes({
      master: settings.masterVolume,
      music: settings.musicVolume,
      sfx: settings.sfxVolume,
      muted: settings.muted,
    });
  }

  /* ------------------------------------------------------------------ */
  /* Debug API (Playwright / E2E)                                        */
  /* ------------------------------------------------------------------ */

  private createDebugApi(): FireSharkerDebugApi {
    return {
      runReplayJson: (json) => {
        const replay = decodeReplayJson(json);
        if (replay.simSchemaVersion !== SIM_SCHEMA_VERSION || replay.contentHash !== CONTENT_HASH) {
          return {
            ok: false,
            mismatchTick: 0,
            expectedHash: replay.finalStateHash,
            actualHash: 0,
            finalStateHash: replay.finalStateHash,
            tick: 0,
          };
        }
        const result = verifyReplay(
          replay,
          (world, p1Mask, p2Mask) =>
            stepWorld(world, p1Mask, p2Mask, CONTENT_REGISTRY, {
              alreadyUnlockedBlueprints: replay.alreadyUnlockedBlueprints ?? [],
              maxSectorIndex: replay.finalSectorIndex,
            }),
          (file) => this.buildWorldFromHeader(file),
          (world, cmd) => {
            applyRetrofitCommand(world, cmd, CONTENT_REGISTRY);
          },
        );
        return {
          ok: result.ok,
          mismatchTick: result.mismatchTick,
          expectedHash: result.expectedHash,
          actualHash: result.actualHash,
          finalStateHash: replay.finalStateHash,
          tick: Math.floor(replay.inputs.length / 2),
        };
      },
      getSnapshot: () => this.hudStore.getSnapshot(),
      getWorldState: () => this.world,
      getLatencyStats: () => this.hudStore.getSnapshot().latency,
      getCoverageStats: () => this.renderer?.getLastCoverageStats() ?? EMPTY_COVERAGE,
      getRenderDiagnostics: () =>
        this.renderer?.getRenderDiagnostics(this.fps) ?? {
          canvasW: 0,
          canvasH: 0,
          requestedQuality: this.save.settings.graphicsQuality,
          effectiveQuality: this.save.settings.graphicsQuality === 'auto' ? 'high' : this.save.settings.graphicsQuality,
          displayScaleMode: this.save.settings.displayScaleMode,
          isSoftwareWebGL: false,
          shaderFallback: false,
          activeLights: 0,
          presentPassActive: false,
          fps: this.fps,
        },
      startDirectCombat: (opts) => {
        const seed = opts?.seed ?? freshSeed();
        if (opts?.graphicsQuality !== undefined) {
          this.updateSettings({ graphicsQuality: opts.graphicsQuality });
        }
        const patchLoadout = (base: PilotLoadout): PilotLoadout => {
          const primaryWeaponId = opts?.weapon ?? base.primaryWeaponId;
          const rawSecondary = opts?.secondaryWeaponId !== undefined ? opts.secondaryWeaponId : base.secondaryWeaponId;
          const secondaryWeaponId = rawSecondary === primaryWeaponId ? null : rawSecondary;
          return {
            ...base,
            airframeId: opts?.airframeId ?? base.airframeId,
            primaryWeaponId,
            secondaryWeaponId,
          };
        };
        const p1 = patchLoadout(this.save.p1Loadout);
        const p2 = patchLoadout(this.save.p2Loadout);
        this.launchSortie({
          mode: opts?.mode ?? 'solo',
          p1,
          p2,
          startWeaponLevel: opts?.startWeaponLevel ?? 1,
          seed,
          maxSectorIndex: opts?.maxSectorIndex ?? 0,
          evolution: opts?.evolution ?? null,
          forceSecondaryUnlocked: opts?.secondaryWeaponId !== undefined && opts.secondaryWeaponId !== null,
        });
        if (opts?.segmentIndex !== undefined && this.world !== null) {
          const sector = CONTENT_REGISTRY.sectors[this.world.timeline.sectorId];
          const seg = sector?.segments[opts.segmentIndex];
          if (sector && seg) {
            if (opts.segmentIndex !== 0) {
              this.replayTruncated = true;
            }
            this.world.timeline.segmentIndex = opts.segmentIndex;
            this.world.timeline.segmentKind = seg.kind;
            this.world.timeline.segmentTick = 0;
            this.world.timeline.isBossSegment = seg.kind === 'boss';
            this.world.timeline.scrollSpeedFx =
              seg.kind === 'fixed_set_piece'
                ? seg.scrollSpeedFx
                : seg.kind === 'elastic_transit'
                  ? seg.baseScrollSpeedFx
                  : 256;
            if (seg.kind === 'boss') {
              if (sector.bossId !== null && !this.world.boss.active) {
                spawnBoss(this.world, sector.bossId, CONTENT_REGISTRY);
              }
              this.lastBossActive = this.world.boss.active;
              this.playScreenMusic();
            }
            this.pushSnapshot();
          }
        }
      },
      forceSettleSector1ForTest: async (opts) => {
        const world = this.world;
        if (world === null || this.settling) return;
        this.loop.setPaused(true);
        // The forced kill is not in the input log, so the recording can no longer verify.
        this.replayTruncated = true;
        if (!world.boss.active && !world.boss.defeated && world.phase === 'Playing') {
          spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
        }
        const fullDismantle = opts?.fullDismantle ?? false;
        for (const slot of world.pools.enemies) {
          if (!slot.active || slot.bossPartId === null) continue;
          const isCore = slot.uid === world.boss.coreUid;
          if (isCore || fullDismantle) slot.hpSub = 0;
        }
        settleBossOutcome(world, CONTENT_REGISTRY, this.save.unlockedBlueprints);
        this.lastPhase = world.phase;
        this.pushSnapshot();
        for (let i = 0; i < 2 * SECTOR_CLEAR_GRACE_SAFE_STEPS && world.phase !== 'Victory' && world.phase !== 'GameOver'; i++) {
          this.stepWorldOnce(world, 0, 0);
        }
        if (world.phase === 'Victory' || world.phase === 'GameOver') {
          await this.handleSortieEnd(world.phase === 'Victory' ? 'victory' : 'game_over');
        }
      },
      dispatchTestKey: (code, down) => {
        if (down) this.inputPoller.onKeyDown(code);
        else this.inputPoller.onKeyUp(code);
      },
    };
  }

  private buildWorldFromHeader(header: ReplayHeader): WorldState {
    const world = createWorldState({
      contentHash: header.contentHash,
      runSeed: header.runSeed,
      mode: header.mode,
      sectorId: header.sectorStart,
      sectorIndex: 0,
      loadouts: header.loadouts,
      startWeaponLevel: header.startWeaponLevel,
      initialAutofire: header.initialAutofire,
      initialRerolls: header.initialRerolls,
    });
    initSectorTimeline(world, header.sectorStart, 0, CONTENT_REGISTRY);
    return world;
  }

  /* ------------------------------------------------------------------ */
  /* HUD snapshot                                                        */
  /* ------------------------------------------------------------------ */

  private pilotHud(p: WorldState['players'][number]): PilotHudSnapshot {
    const loadout = p.loadout;
    const activePrimary = p.activeWeaponSlot === 0;
    const activeWeaponId = activePrimary ? loadout.primaryWeaponId : (loadout.secondaryWeaponId ?? loadout.primaryWeaponId);
    const activeEvolutionId = activePrimary ? loadout.primaryEvolutionId : loadout.secondaryEvolutionId;
    return {
      pilot: p.pilot,
      active: p.active,
      status: p.status,
      airframeId: loadout.airframeId,
      lives: p.lives,
      bombs: p.bombs,
      maxBombs: loadout.maxBombs,
      shieldCharges: p.shieldCharges,
      maxShieldCharges: loadout.maxShieldCharges,
      capacitorPercent: computeGaugePercent(p.capacitorGauge),
      bombFragmentPercent: computeGaugePercent(p.bombFragmentGauge),
      capacitorLockoutTicks: p.capacitorLockoutTicks,
      chargeMintCooldownTicks: p.chargeMintCooldownTicks,
      activeWeaponId,
      activeEvolutionId,
      secondaryWeaponId: loadout.secondaryWeaponId,
      weaponLevel: p.weaponLevel,
      pProgress: p.pProgress,
      swapRampTicksRemaining: p.swapRampTicksRemaining,
      avionicsCooldownRemaining: p.avionicsCooldownRemaining,
      autofireEnabled: p.autofireEnabled,
      retrofits: [...p.retrofits],
      beaconRemainingTicks: p.beacon.remainingTicks,
      beaconTouched: p.beacon.touchedByPartner,
      stats: { ...p.stats },
    };
  }

  private bossHud(world: WorldState | null): BossHudSnapshot {
    if (world === null) return emptyBossHud();
    const boss = world.boss;
    const bossDef = boss.bossId === null ? null : CONTENT_REGISTRY.bosses[boss.bossId];
    let fl = false;
    let fr = false;
    let rl = false;
    let rr = false;
    let aliveHardpoints = 0;
    for (const slot of world.pools.enemies) {
      if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0 || slot.uid === boss.coreUid) continue;
      aliveHardpoints += 1;
      if (slot.bossPartId.endsWith('_fl')) fl = true;
      else if (slot.bossPartId.endsWith('_fr')) fr = true;
      else if (slot.bossPartId.endsWith('_rl')) rl = true;
      else if (slot.bossPartId.endsWith('_rr')) rr = true;
    }
    return {
      active: boss.active,
      bossId: boss.bossId,
      coreHpSub: boss.coreHpSub,
      coreMaxHpSub: boss.coreMaxHpSub,
      aliveHardpoints,
      totalHardpoints: boss.totalHardpoints,
      hardpointsAlive: [fl, fr, rl, rr],
      armorActive: boss.active && aliveHardpoints > 0,
      phaseIndex: boss.phaseIndex,
      elapsedTicks: boss.elapsedTicks,
      timeoutTicks: bossDef?.timeoutTicks ?? SECTOR1_BOSS_TIMEOUT_TICKS,
      warningBannerTicks: this.bossWarningTicks,
    };
  }

  private budgetHud(loadout: PilotLoadout): PowerBudgetReadout {
    return computeLoadoutPowerBudget(
      resolvePlayerLoadout(loadout, CONTENT_REGISTRY, {
        secondaryUnlocked: SLICE_UNLOCK_SECONDARY || this.save.secondaryHardpointUnlocked,
      }),
    );
  }

  private buildSnapshot(): HudSnapshot {
    const world = this.world;
    const latency = this.latencySamples.slice().sort((a, b) => a - b);
    const p95Ms = latency.length === 0 ? 0 : at(latency, Math.max(0, Math.ceil(latency.length * 0.95) - 1));
    const latencyProbe: LatencyProbeSnapshot = {
      enabled: this.latencyProbeEnabled,
      markerEnabled: this.latencyMarkerEnabled,
      lastInputToStepMs: this.latencyProbeEnabled ? this.lastInputToStepMs : 0,
      p95Frames: this.latencyProbeEnabled ? p95Ms / (1000 / 60) : 0,
      sampleCount: this.latencyProbeEnabled ? latency.length : 0,
      markerFlash: this.latencyMarkerEnabled && (this.pendingInputFrame || this.markerFlashTicks > 0),
    };
    const retrofit = world?.retrofitOffer ?? null;
    return {
      screen: this.screen,
      phase: world?.phase ?? 'Playing',
      paused: this.paused,
      mode: world?.mode ?? (this.save.coopModeEnabled ? 'coop' : 'solo'),
      sectorId: world?.timeline.sectorId ?? (CONTENT_REGISTRY.sectorOrder[0] ?? 'sec_1_emerald_foothills'),
      sectorIndex: world?.timeline.sectorIndex ?? 0,
      tick: world?.tick ?? 0,
      score: world?.economy.score ?? 0,
      medalChainBps: world?.economy.medalChainBps ?? 0,
      sortieMultiplierBps:
        world === null
          ? 10_000
          : computeSortieMultiplierBps(world.economy.medalChainBps, world.economy.grazeMomentumBps, world.economy.shatterDebtBps),
      rawMedals: world?.economy.rawMedalsCollected ?? 0,
      extendsAwarded: world?.economy.extendsAwarded ?? 0,
      currentSectorSalvage: world?.economy.currentSectorSalvage ?? 0,
      pilots:
        world === null
          ? [
              { ...createEmptyPilotHud(0), airframeId: 'chassis_balanced' },
              { ...createEmptyPilotHud(1), airframeId: 'chassis_balanced' },
            ]
          : [this.pilotHud(at(world.players, 0)), this.pilotHud(at(world.players, 1))],
      boss: this.bossHud(world),
      retrofitOffer: {
        active: retrofit?.active ?? false,
        pickIndex: retrofit?.pickIndex ?? 0,
        options: [[...(retrofit?.options[0] ?? [])], [...(retrofit?.options[1] ?? [])]],
        confirmed: [retrofit?.confirmed[0] ?? false, retrofit?.confirmed[1] ?? false],
        rerollsRemaining: [
          world?.players[0]?.retrofitRerollsRemaining ?? 0,
          world?.players[1]?.retrofitRerollsRemaining ?? 0,
        ],
        chosen: [retrofit?.chosen[0] ?? null, retrofit?.chosen[1] ?? null],
      },
      debrief: this.debrief,
      save: this.save,
      hasResumableCheckpoint: this.checkpoint !== null,
      checkpointSectorId: this.checkpoint?.nextSectorId ?? null,
      tabLockConflict: this.tabLockConflict,
      storageWarning: this.storageWarning,
      audioUnlocked: this.audioUnlocked,
      coopInputStatus: this.coopInputStatus,
      showF3Overlay: this.showF3Overlay,
      vfxCoveragePx: this.vfxCoveragePx,
      vfxCoveragePct: this.vfxCoveragePct,
      fps: this.fps,
      latency: latencyProbe,
      alertBanner: this.alertBanner,
      p1Budget: this.budgetHud(this.save.p1Loadout),
      p2Budget: this.budgetHud(this.save.p2Loadout),
      hangarFocusTarget: this.hangarFocusTarget,
    };
  }

  private pushSnapshot(): void {
    this.hudStore.setSnapshot(this.buildSnapshot());
  }
}
