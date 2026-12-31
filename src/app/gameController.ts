// Fire Sharker v0.7 — integration root: owns the platform services (loop, input, `StorageV4Service`,
// audio, renderer), drives the deterministic sim once per fixed step, routes Refit Bay
// `DraftCommand`s through `applyDraftCommandToWorld`, records `ReplayFileV4`, persists
// `ProfileSaveV4` + `RunCheckpointV4`, and pushes immutable HUD snapshots into `HudStore`.
//
// Pure arcade: no meta-progression or meta-currency of any kind. Picking a
// weapon IS picking the plane.
import type {
  CampaignMode,
  CoopInputBannerState,
  GameActions,
  HudSnapshot,
  StartSortieOptions,
} from '@app/hudStore';
import { HudStore } from '@app/hudStore';
import { isDebugWriteAllowed, mountDebugBridge } from '@app/debugBridge';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import {
  isClassicSectorId,
  resolveSectorDef,
  type BossId,
  type ContentRegistry,
  type TrackId,
  type UiCueType,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import { OnlineRoom, roomEndpoint } from '@platform/onlineRoom';
import { BOSS_TO_CAMPAIGN_SECTOR } from '@content/profileAccess';
import type { UserSettingsSave } from '@content/saveTypes';
import type { DraftAction, DraftCommand, LaunchRunSpecV4 } from '@content/v07SimTypes';
import { trophyBoonForBoss } from '@content/trophyBoons';
import { MAX_WEAPON_LEVEL, SECTOR_CLEAR_GRACE_TICKS, SIM_SCHEMA_VERSION } from '@sim/constants';
import type { WorldState } from '@sim/state/world';
import { computeStateHash } from '@sim/state/world';
import { hasTrophyBoon } from '@sim/state/pilotStats';
import type { SimEvent } from '@sim/state/events';
import { stepWorld } from '@sim/step';
import { applyDraftCommandToWorld } from '@sim/systems/progression';
import { buildWorldFromLaunchSpec, encodeReplayJson } from '@sim/replay';
import { FixedLoop } from '@platform/loop';
import { InputPoller } from '@platform/inputPoller';
import { CLOSE_FLUSH_TIMEOUT_MS, createHostWindowAdapter, type HostWindowAdapter } from '@platform/hostWindow';
import { seedLegacyZeroThreatPlanesV4, type RunCheckpointV4, type StorageV4Service } from '@platform/storageV4';
import type { PixiRenderer } from '@render/renderer';
import type { AudioSimEvent } from '@audio/types';
import { AudioEngine, CLASSIC_MUSIC_CACHE } from '@audio/engine';
import { trackForBoss, trackForSector } from '@audio/tracks/catalog';
import { CLASSIC_OST_OVERRIDES, CLASSIC_OST_OVERRIDE_GAIN } from '@audio/tracks/classic/overrides';
import { buildLaunchSpec, freshSeed, isWeaponId, type SortieLaunch } from './launchSpec';
import { createRunSession, createCombatState, computePeakWeaponLevel, summarizeRun } from './runSession';
import { buildDebrief, HudProjection, projectBanner, projectedEvents } from './hudProjection';
import { errorDetail, StorageCoordinator } from './storageCoordinator';
import { RendererHost, resolvePublicAssetUrl, toRenderA11y, type RendererFactoryOptions } from './rendererHost';
import { createDebugHost } from './debugHost';

export type { DirectCombatOptions, ReplayVerifyReport } from '@app/debugBridge';
export type { RendererFactoryOptions } from './rendererHost';

const HUD_PUSH_TICK_INTERVAL = 2;
const CHECKPOINT_TICK_INTERVAL = 300;

function bossMusic(world: WorldState, registry: ContentRegistry): TrackId {
  const sector = resolveSectorDef(registry, world.timeline.sectorId);
  const bossId = world.boss.bossId ?? sector.bossId;
  return bossId && Object.hasOwn(BOSS_TO_CAMPAIGN_SECTOR, bossId) ? trackForBoss(bossId) : sector.bossTrackId;
}

function bossTempoScaleForPhase(phaseIndex: number): number {
  if (phaseIndex >= 2) return 1.15;
  if (phaseIndex === 1) return 1.07;
  return 1.0;
}

/** Wreck age at which `ArcadeBanners` flips to the clear card and deferred `trophy_unlock` audio fires. */
const TROPHY_UNLOCK_CLEAR_AGE = 76;

/**
 * Authentic 1990 Fire Shark Classic omits Core synthetic boss klaxons / -6 dB approach ducking
 * (`boss_warning`, `boss_phase_shift`, `boss_enrage`) and the Core `sector_cleared` FM arpeggio
 * (replaced on Stages 1–9 by ROM Track 0x07 `bgm_classic_clear` and on Stage 10 by `bgm_classic_victory`).
 */
const CLASSIC_SUPPRESSED_AUDIO_EVENTS: ReadonlySet<SimEvent['type']> = new Set([
  'boss_warning',
  'boss_phase_shift',
  'boss_enrage',
  'sector_cleared',
]);

/** Modules #20–#23 whose installation plays a bespoke audio-only install accent via `avionics_activated`. */
const MODULE_INSTALL_AUDIO_IDS: ReadonlySet<string> = new Set([
  'sys_focus_dive_planes',
  'sys_focus_flywheel',
  'sys_hull_breakaway',
  'sys_warhead_reserve_pump',
]);

export interface GameControllerOptions {
  readonly hostWindow?: HostWindowAdapter;
  /** Optional injected V4 storage (e.g. `MemoryStorageAdapterV4` for tests). */
  readonly storage?: StorageV4Service;
  /**
   * Headless / no-canvas mode for unit tests that run without mounting a canvas.
   * Defaults to `false` so browser/desktop launches keep `FixedLoop` paused until
   * `mountCanvas()` + `prepareSector()` have completed.
   */
  readonly disableRenderer?: boolean;
  /** Optional renderer factory for tests exercising `mountCanvas()` without WebGL. */
  readonly createRenderer?: (opts: RendererFactoryOptions) => PixiRenderer;
}

export class GameController implements GameActions {
  readonly hudStore: HudStore;
  readonly actions: GameActions;

  private online: OnlineRoom | null = null;
  private campaignMode: CampaignMode = 'core';

  private readonly hostWindow: HostWindowAdapter;
  private readonly audio = new AudioEngine(CLASSIC_MUSIC_CACHE);
  private readonly inputPoller: InputPoller;
  private readonly loop: FixedLoop;
  /** Monotonic sequence guard against stale async `prepareSector` / launch / restart completions. */
  private transitionSeq = 0;
  private screen: HudSnapshot['screen'] = 'title';
  private audioUnlocked = false;
  private urlStartWeaponLevel: WeaponLevel = 1;
  private coopInputStatus: CoopInputBannerState = {
    valid: true,
    reason: 'ok',
    p1Source: 'keyboard',
    p2Source: null,
  };
  private coopSwapped = false;
  private initGeneration = 0;
  private initialized = false;
  private readonly disposers: Array<() => void> = [];

  private run = createRunSession();
  private readonly saves: StorageCoordinator;
  private readonly display: RendererHost;
  private readonly projection = new HudProjection();

  constructor(options: GameControllerOptions = {}) {
    this.hostWindow = options.hostWindow ?? createHostWindowAdapter();
    const controller = this;
    this.saves = new StorageCoordinator({
      get run() { return controller.run; },
      get initialized() { return controller.initialized; },
      get generation() { return controller.initGeneration; },
      get online() { return controller.online !== null; },
      get transition() { return controller.transitionSeq; },
      advanceTransition: () => ++this.transitionSeq,
      pushSnapshot: () => this.pushSnapshot(),
      applySettingsToServices: settings => this.applySettingsToServices(settings),
      selectCampaign: mode => { this.campaignMode = mode; },
      onReady: () => {
        this.syncInputCapture();
        this.coopInputStatus = this.inputPoller.validateCoopInputs();
        this.playScreenMusic();
        this.pushSnapshot();
      },
      onLeaseLost: () => {
        this.setPaused(true);
        this.syncLoopRunState();
      },
      playError: () => this.audio.playUi('ui_error'),
      inputsReady: mode => this.inputsReady(mode),
      resume: (cp, world, seq) => this.enterCombat({ spec: cp.launchSpec }, world, seq, cp),
    }, options.storage);
    this.display = new RendererHost({
      get run() { return controller.run; },
      get settings() { return controller.saves.profile.settings; },
      get initialized() { return controller.initialized; },
      get generation() { return controller.initGeneration; },
      get transition() { return controller.transitionSeq; },
      advanceTransition: () => ++this.transitionSeq,
      invalidateRender: () => this.loop.invalidateRender(),
      pushSnapshot: () => this.pushSnapshot(),
      syncLoopRunState: () => this.syncLoopRunState(),
      syncInputCapture: () => this.syncInputCapture(),
      contextChanged: lost => this.onContextChange(lost),
      sectorFailed: () => this.onSectorFailed(),
      sectorReady: () => this.onSectorReady(),
      staleWarning: message => {
        if (message === null) return this.saves.clearScopedStorageWarning('stale_deploy');
        this.saves.setScopedStorageWarning('stale_deploy', message);
        return true;
      },
    }, options.disableRenderer ?? false, options.createRenderer);
    this.registerClassicOstOverrides();
    this.campaignMode = this.saves.profile.lastCampaignMode;
    this.hudStore = new HudStore(this.buildHudSnapshot(0, false));
    this.actions = {
      startSortie: (opts) => this.startSortie(opts),
      selectWeapon: (pilot, weaponId) => this.selectWeapon(pilot, weaponId),
      resumeCheckpoint: () => this.resumeCheckpoint(),
      discardCheckpoint: () => this.discardCheckpoint(),
      restartSortie: () => this.restartSortie(),
      retrySectorLoad: () => this.retrySectorLoad(),
      continueWithDegradedAssets: () => this.continueWithDegradedAssets(),
      abortToFlightDeck: () => this.abortToFlightDeck(),
      saveAndExitToFlightDeck: () => this.saveAndExitToFlightDeck(),
      leaveFailedLoad: () => this.leaveFailedLoad(),
      openTitle: () => this.openTitle(),
      setTouchMask: (mask, readDirection) => this.setTouchMask(mask, readDirection),
      watchTouchZones: zones => {
        this.display.touchZones = zones;
        return () => { if (this.display.touchZones === zones) this.display.touchZones = null; };
      },
      setPaused: (paused) => this.setPaused(paused),
      submitDraftCommand: (pilot, action) => this.submitDraftCommand(pilot, action),
      setCoopMode: (enabled) => this.setCoopMode(enabled),
      swapCoopInputSources: () => this.swapCoopInputSources(),
      setCampaignMode: (mode) => this.setCampaignMode(mode),
      setArcadePureDefault: (enabled) => this.setArcadePureDefault(enabled),
      dismissUpgradeNotice: () => this.dismissUpgradeNotice(),
      exportReplayJson: () => this.exportReplayJson(),
      downloadReplay: () => this.downloadReplay(),
      toggleFullscreen: () => this.toggleFullscreen(),
      unlockAudio: () => this.unlockAudio(),
      updateSettings: (patch) => this.updateSettings(patch),
      playUiCue: (cue) => this.playUiCue(cue),
    };
    this.inputPoller = new InputPoller({
      onPauseToggle: () => this.onPauseToggle(),
      onCoopValidationChange: (validation) => {
        if (this.online) return;
        this.coopInputStatus = {
          valid: validation.valid,
          reason: validation.reason,
          p1Source: validation.p1Source,
          p2Source: validation.p2Source,
        };
        // A pilot losing their pad mid-fight pauses so the warning is read, not flown through.
        if (!validation.valid && this.screen === 'combat' && this.run.world?.mode === 'coop' && this.run.world.phase === 'Playing' && !this.run.paused) {
          this.setPaused(true);
          return;
        }
        this.pushSnapshot();
      },
    });
    this.inputPoller.setKeyBindings(this.saves.profile.settings.keyBindings);
    this.inputPoller.setDeadzone(this.saves.profile.settings.stickDeadzone);
    this.loop = new FixedLoop({
      onFrame: () => this.inputPoller.update(),
      onStep: () => this.onStep(),
      onRender: (alpha) => this.display.onRender(alpha, this.online ? 1 << this.online.view.pilot : 0b11),
      onBlurResetInputs: () => {
        this.inputPoller.clearHeldUntilRelease();
        if (this.online && this.screen === 'combat') {
          // The relay ignores holds once a pilot has finished, so no reply would ever resume the
          // loop. Undo the blur pause and let the trailing pilot drain the remaining inputs.
          if (this.isOnlineFinished()) this.syncLoopRunState();
          else if (!this.run.settling) {
            this.run.combat.manualOrBlurHold = true;
            this.online.hold(true);
          }
          return;
        }
        if (this.screen === 'combat' && this.run.world?.phase === 'Playing' && !this.run.paused) {
          this.run.paused = true;
          this.syncLoopRunState();
          this.syncInputCapture();
          this.pushSnapshot();
        }
      },
      onFatalError: (error) => this.handleLoopFatalError(error),
    });
  }

  private handleLoopFatalError(error: unknown): void {
    console.error('[GameController] Frame error:', error);
    this.inputPoller.clearHeldUntilRelease();
    const detail = errorDetail(error, 'Unexpected frame error.');
    const phase = this.screen === 'combat' ? this.run.world?.phase : undefined;
    if ((phase === 'Victory' || phase === 'GameOver') && !this.run.settling) {
      // The run already ended on this tick. Neither Resume nor Abort could settle it later.
      this.saves.setScopedStorageWarning('runtime_error', `Runtime error at the end of the sortie: ${detail}`);
      void this.handleSortieEnd(phase === 'Victory' ? 'victory' : 'game_over');
      this.pushSnapshot();
      return;
    }
    this.saves.setScopedStorageWarning(
      'runtime_error',
      `Runtime error paused the game: ${detail} Resume or return to Flight Deck.`,
    );
    if (this.screen === 'combat' && this.run.world !== null) {
      if (this.online && !this.isOnlineFinished() && !this.run.settling) {
        this.run.combat.manualOrBlurHold = true;
        if (!this.online.view.held?.[this.online.view.pilot]) this.online.hold(true);
      }
      this.run.paused = true;
      this.audio.setPauseDucked(this.run.world.phase === 'Playing' && !this.run.settling);
      this.syncInputCapture();
    }
    this.pushSnapshot();
  }

  /** The relay ignores holds from the moment either pilot has finished. */
  private isOnlineFinished(): boolean {
    return this.online?.view.finished.some(Boolean) ?? false;
  }

  private clearOnlineHolds(): void {
    const { combat } = this.run;
    combat.manualOrBlurHold = false;
    combat.onlineContextHold = false;
    combat.onlineSectorLoadHold = false;
  }

  /** Lifts the relay hold after a display hold cleared, unless another cause still needs it. */
  private releaseOnlineHold(): void {
    if (!this.online || this.run.settling || this.isOnlineFinished()) return;
    const { manualOrBlurHold, onlineContextHold, onlineSectorLoadHold } = this.run.combat;
    if (manualOrBlurHold || onlineContextHold || onlineSectorLoadHold || this.display.webglContextLost) return;
    if (typeof document !== 'undefined' && document.hidden) {
      // A hidden tab keeps the relay hold, and its pilot resumes from the Room paused dialog.
      this.run.combat.manualOrBlurHold = true;
      return;
    }
    this.online.hold(false);
  }

  private syncInputCapture(): void {
    const inActivePlay =
      this.screen === 'combat' && this.run.world?.phase === 'Playing' && !this.run.paused &&
      !this.display.webglContextLost && !this.run.settling && this.display.sectorLoadError === null;
    this.inputPoller.setCombatCaptureEnabled(inActivePlay);
    const mode = this.run.world?.mode ?? (this.saves.profile.coopModeEnabled ? 'coop' : 'solo');
    this.inputPoller.setMode(this.online ? 'solo' : mode);
    // Live 2P combat keeps each pilot on their own source across hot-plug events.
    this.inputPoller.setCombatSourceLock(!this.online && this.screen === 'combat' && this.run.world?.mode === 'coop');
  }

  private onSectorFailed(): void {
    if (
      this.online &&
      !this.run.combat.onlineSectorLoadHold &&
      !this.isOnlineFinished() &&
      ((!this.online.view.held?.[this.online.view.pilot] && !this.run.combat.manualOrBlurHold) || this.run.combat.onlineContextHold)
    ) {
      this.run.combat.onlineSectorLoadHold = true;
      this.online.hold(true);
    }
  }

  private onSectorReady(): void {
    const hadHold = this.run.combat.onlineSectorLoadHold || (this.run.combat.onlineContextHold && !this.display.webglContextLost);
    this.run.combat.onlineSectorLoadHold = false;
    if (!this.display.webglContextLost) this.run.combat.onlineContextHold = false;
    if (hadHold) this.releaseOnlineHold();
  }

  private onContextChange(lost: boolean): void {
    if (this.online) {
      if (lost) {
        const alreadyHeld = this.run.combat.manualOrBlurHold || this.online.view.held?.[this.online.view.pilot];
        if (!this.run.settling && !this.isOnlineFinished() && (!alreadyHeld || this.run.combat.onlineSectorLoadHold)) {
          this.run.combat.onlineContextHold = true;
          this.online.hold(true);
        }
      } else if (this.run.combat.onlineContextHold) {
        this.run.combat.onlineContextHold = false;
        this.releaseOnlineHold();
      }
    } else if (lost && this.screen === 'combat' && this.run.world?.phase === 'Playing') this.setPaused(true);
  }

  private canRunSimulation(): boolean {
    if (this.screen !== 'combat') return false;
    if (this.run.paused || this.display.webglContextLost || this.saves.lostLeaseRunId === this.run.runId) return false;
    if (this.run.settling) return false;
    if (this.run.world === null || this.run.world.phase !== 'Playing') return false;
    if (this.display.preparingSector) return false;
    if (!this.display.disableRenderer) {
      if (!this.display.isRendererReady()) return false;
      if (this.display.preparedSectorId !== this.run.world.timeline.sectorId) return false;
    }
    return true;
  }

  private syncLoopRunState(): void {
    this.audio.setPauseDucked(this.screen === 'combat' && this.run.paused && !this.run.settling);
    if (this.screen !== 'combat') {
      this.loop.setPaused(false);
      return;
    }
    const shouldPause = !this.canRunSimulation();
    if (shouldPause) this.loop.invalidateRender();
    const wasPaused = this.loop.isPaused();
    this.loop.setPaused(shouldPause);
    if (!shouldPause && !this.online) this.launchCoreMusic();
    if (wasPaused && !shouldPause) {
      // Discard input timestamps captured while paused or awaiting sector pre-warm.
      this.display.lastSeenInputMs = Math.max(this.display.lastSeenInputMs, this.inputPoller.getLastInputEventMs());
      this.display.pendingInputEventMs = -1;
      // Nor may a press made while the stage loaded fire on its first tick.
      this.inputPoller.suppressHeldEdges();
    }
  }

  private registerClassicOstOverrides(): void {
    for (const [trackId, spec] of CLASSIC_OST_OVERRIDES) {
      this.audio.setTrackOverride(trackId, {
        url: resolvePublicAssetUrl(spec.file),
        loop: spec.loop,
        ...(spec.loopStartSec !== undefined ? { loopStartSec: spec.loopStartSec } : {}),
        ...(spec.loopEndSec !== undefined ? { loopEndSec: spec.loopEndSec } : {}),
        gain: CLASSIC_OST_OVERRIDE_GAIN,
      });
    }
  }

  private syncBossTempoScale(world: WorldState): void {
    // Authentic 1990 Fire Shark Classic keeps steady 1.0× stage tempo throughout bosses.
    if (isClassicSectorId(world.timeline.sectorId)) {
      this.audio.setTempoScale(1.0);
      return;
    }
    const effectivePhase = world.boss.enrageVariant > 0 ? 2 : world.boss.phaseIndex;
    const scale = world.boss.active ? bossTempoScaleForPhase(effectivePhase) : 1.0;
    this.audio.setTempoScale(scale);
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
    this.display.latencyProbeEnabled = params.get('latencyProbe') === '1';
    this.display.latencyMarkerEnabled = params.get('latencyMarker') === '1';
    const weaponLevel = isDebugWriteAllowed(window.location) ? Number(params.get('weaponLevel')) : 1;
    this.urlStartWeaponLevel = weaponLevel >= 1 && weaponLevel <= MAX_WEAPON_LEVEL ? (weaponLevel as WeaponLevel) : 1;

    try {
      // Input, audio unlock and the frame loop must not wait for a slow or blocked database.
      this.attachHost();
      await this.saves.hydrateFromStorage(alive);
    } catch (err: unknown) {
      if (alive()) {
        this.saves.setScopedStorageWarning('durability', `Saved progress is unavailable: ${errorDetail(err, 'Startup failed.')}`);
      }
      throw err;
    } finally {
      if (alive()) this.saves.finishHydration();
    }
  }

  private attachHost(): void {
    this.audio.init().catch(() => undefined);
    this.disposers.push(
      this.audio.onUnlockChange((unlocked) => {
        this.audioUnlocked = unlocked;
        // Before the saved volumes are known, `finishHydration` starts the music instead.
        if (unlocked && this.saves.storageReady) this.playScreenMusic();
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
        this.display.showF3Overlay = !this.display.showF3Overlay;
        this.display.renderer?.setCoverageOverlay(this.display.showF3Overlay);
        this.pushSnapshot();
      } else if (event.code === 'F11' || (event.altKey && (event.code === 'Enter' || event.key === 'Enter'))) {
        event.preventDefault();
        if (event.repeat) return;
        this.toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeydown);
    this.disposers.push(() => window.removeEventListener('keydown', onKeydown));

    const onPreloadError = (): void => {
      void this.display.probeStaleDeploy();
    };
    window.addEventListener('vite:preloadError', onPreloadError);
    this.disposers.push(() => window.removeEventListener('vite:preloadError', onPreloadError));

    const detachCloseFlush = this.hostWindow.bindCloseFlush(
      () => this.saves.flushPendingStorage(),
      CLOSE_FLUSH_TIMEOUT_MS,
      () => {
        this.saves.setScopedStorageWarning(
          'close_flush',
          'Saving progress took too long — please wait a moment and try closing again.',
        );
        this.pushSnapshot();
      },
      (err) => {
        this.saves.setScopedStorageWarning(
          'close_flush',
          `Failed to save progress before closing: ${errorDetail(err, 'Storage flush failed.')} Close again to exit anyway.`,
        );
        this.pushSnapshot();
      },
    );
    this.disposers.push(detachCloseFlush);
    this.disposers.push(this.loop.attachLifecycleListeners(window, document));
    const controller = this;
    this.disposers.push(mountDebugBridge(createDebugHost({
      get run() { return controller.run; },
      saves: this.saves,
      display: this.display,
      actions: this.actions,
      inputPoller: this.inputPoller,
      hudStore: this.hudStore,
      readHud: () => this.run.world ? this.buildHudSnapshot(this.run.world.tick, true) : this.hudStore.getSnapshot(),
      launchSortie: launch => this.launchSortie(launch),
      playScreenMusic: () => this.playScreenMusic(),
      pushSnapshot: () => this.pushSnapshot(),
      pauseLoop: () => this.loop.setPaused(true),
      stepWorldOnce: (world, p1, p2) => this.stepWorldOnce(world, p1, p2),
      handleSortieEnd: outcome => this.handleSortieEnd(outcome),
    })));

    this.display.fpsWindowStartMs = performance.now();
    this.loop.start();
    this.pushSnapshot();
  }

  destroy(): void {
    this.dispose();
  }

  dispose(): void {
    this.online?.close();
    this.online = null;
    this.run.localOnlinePilot = null;
    this.clearOnlineHolds();
    this.initGeneration++;
    this.transitionSeq++;
    this.initialized = false;
    for (const dispose of this.disposers.splice(0).reverse()) dispose();
    this.loop.dispose();
    this.inputPoller.detach();
    this.display.dispose();
    this.audio.dispose();
    this.saves.dispose();
  }

  mountCanvas(host: HTMLElement | null): void {
    this.display.mountCanvas(host);
  }

  /* ------------------------------------------------------------------ */
  /* Fixed-loop step / render                                            */
  /* ------------------------------------------------------------------ */

  private onStep(): void {
    const world = this.run.world;
    if (this.display.markerFlashTicks > 0) this.display.markerFlashTicks -= 1;

    if (world === null || world.phase !== 'Playing' || this.run.paused || this.display.preparingSector || this.display.webglContextLost) return;

    const lastInputMs = this.inputPoller.getLastInputEventMs();
    if (lastInputMs > this.display.lastSeenInputMs) {
      this.display.lastSeenInputMs = lastInputMs;
      if (this.display.latencyProbeEnabled) this.display.pendingInputEventMs = lastInputMs;
      this.run.pendingInputFrame = true;
      this.display.markerFlashTicks = 6;
    }

    if (this.online) {
      const pair = this.online.frame(world.tick, () => this.inputPoller.consumeTickInput(0));
      if (!pair) return;
      // The loop can run while the relay is still waiting for the other pilot.
      this.launchCoreMusic();
      this.stepWorldOnce(world, ...pair);
      if (world.tick % CHECKPOINT_TICK_INTERVAL === 0) this.online.hash(world.tick, computeStateHash(world));
      this.applyOnlineDrafts();
      return;
    }
    const p1Mask = this.inputPoller.consumeTickInput(0);
    const p2Mask = world.mode === 'coop' ? this.inputPoller.consumeTickInput(1) : 0;
    this.stepWorldOnce(world, p1Mask, p2Mask);
  }

  private stepWorldOnce(world: WorldState, p1Mask: number, p2Mask: number): void {
    const { combat } = this.run;
    const prevSectorId = world.timeline.sectorId;
    let bannerChanged = false;

    // Decrement the active HUD banner strictly on active sim ticks.
    if (combat.bossWarningTicks > 0) combat.bossWarningTicks -= 1;
    if (combat.activeBanner !== null) {
      const nextRemaining = combat.activeBanner.ticksRemaining - 1;
      if (nextRemaining <= 0) {
        combat.activeBanner = null;
        bannerChanged = true;
      } else {
        combat.activeBanner = { ...combat.activeBanner, ticksRemaining: nextRemaining };
      }
    }

    const registry = CONTENT_REGISTRY;
    this.run.recorder?.recordTick(p1Mask, p2Mask);
    stepWorld(world, p1Mask, p2Mask, registry, { maxSectorIndex: this.run.currentMaxSectorIndex });
    if (world.economy.medalChainBps > this.run.maxMedalChainBps) this.run.maxMedalChainBps = world.economy.medalChainBps;
    for (const p of world.players) {
      if (p.active && p.weaponLevel > this.run.pilotPeakWeaponLevels[p.pilot]) {
        this.run.pilotPeakWeaponLevels[p.pilot] = p.weaponLevel;
      }
    }
    const stepPeak = computePeakWeaponLevel(world);
    if (stepPeak > this.run.peakWeaponLevel) this.run.peakWeaponLevel = stepPeak;
    // Record the 300t checkpoint only outside the Refit Bay so ordering matches `verifyReplay()`;
    // the draft submit path records it once the bay closes.
    if (world.tick % CHECKPOINT_TICK_INTERVAL === 0 && world.phase !== 'RefitOffer') {
      this.run.recorder?.recordCheckpoint(world.tick, computeStateHash(world));
    }

    const evs = projectedEvents(world);
    const isClassicSector = isClassicSectorId(world.timeline.sectorId);
    // Match the renderer's wreck clock even on empty ticks and through hit-stop.
    const grace = world.timeline.sectorClearGraceTicks;
    const wreck = world.boss.defeated && !world.boss.timedOut && grace > 0
      ? { tick: world.tick, age: SECTOR_CLEAR_GRACE_TICKS - grace }
      : null;
    // `bomb_detonated` (kind `'score_emp'`) routes to the `bomb_score_emp` SFX inside the engine.
    // Authentic 1990 Fire Shark Classic suppresses Core boss klaxons / -6 dB approach ducking and Core clear fanfares.
    if (isClassicSector) {
      let needsFilter = false;
      for (const ev of evs) {
        if (CLASSIC_SUPPRESSED_AUDIO_EVENTS.has(ev.type)) {
          needsFilter = true;
          break;
        }
      }
      this.audio.handleEvents(needsFilter ? evs.filter((ev) => !CLASSIC_SUPPRESSED_AUDIO_EVENTS.has(ev.type)) : evs, wreck);
    } else {
      let extraAudioEvents: AudioSimEvent[] | null = null;
      const railFeastBit = registry.trophyBoons.trophy_rail_feast.bit;
      for (const ev of evs) {
        if (
          ev.type === 'boss_defeated' &&
          ev.kind === 'full_dismantle' &&
          world.rules.rewardsEnabled &&
          world.boss.bossId !== null &&
          trophyBoonForBoss(world.boss.bossId) !== null
        ) {
          if (wreck !== null && wreck.age < TROPHY_UNLOCK_CLEAR_AGE) {
            // Defer off the boss-kill tick (buried under priority-10 boss_impact) to the clear-banner age.
            combat.pendingTrophyUnlockAudio = true;
          } else {
            (extraAudioEvents ??= []).push({ type: 'boon_picked', kind: 'trophy_unlock' });
          }
        } else if (
          ev.type === 'boss_phase_shift' &&
          world.players.some(
            (p) => p.active && p.status !== 'SittingOut' && p.status !== 'Eliminated' && hasTrophyBoon(p, railFeastBit),
          )
        ) {
          (extraAudioEvents ??= []).push({ type: 'boon_picked', kind: 'trophy_trigger' });
        }
      }
      if (combat.pendingTrophyUnlockAudio) {
        if (wreck === null) {
          combat.pendingTrophyUnlockAudio = false;
        } else if (wreck.age >= TROPHY_UNLOCK_CLEAR_AGE) {
          combat.pendingTrophyUnlockAudio = false;
          (extraAudioEvents ??= []).push({ type: 'boon_picked', kind: 'trophy_unlock' });
        }
      }
      const timeoutMapped =
        world.boss.timedOut && evs.some((ev) => ev.type === 'sector_cleared')
          ? evs.map((ev) => (ev.type === 'sector_cleared' ? { ...ev, kind: 'timeout' } : ev))
          : null;
      if (timeoutMapped !== null) {
        this.audio.handleEvents(extraAudioEvents ? [...timeoutMapped, ...extraAudioEvents] : timeoutMapped);
      } else if (extraAudioEvents !== null) {
        this.audio.handleEvents([...evs, ...extraAudioEvents], wreck);
      } else {
        this.audio.handleEvents(evs, wreck);
      }
    }

    const sectorChanged =
      world.timeline.sectorId !== prevSectorId || world.timeline.sectorIndex !== this.run.lastSectorIndex;
    const needsSectorPrepare = sectorChanged || this.display.needsPreparation(world);
    if (!needsSectorPrepare && !this.display.preparingSector && this.display.isRendererReady() &&
        this.display.preparedSectorId === world.timeline.sectorId) {
      this.display.renderer!.onSimTick(world);
    }

    if (sectorChanged && (combat.activeBanner !== null || combat.bossWarningTicks > 0)) {
      combat.activeBanner = null;
      combat.bossWarningTicks = 0;
      bannerChanged = true;
    }

    let bossMusicSynced = false;
    for (const ev of evs) {
      if (ev.type === 'boss_warning' || ev.type === 'boss_spawned') {
        if (!bossMusicSynced && (ev.type === 'boss_warning' || world.boss.bossId !== null)) {
          this.audio.playMusic(bossMusic(world, registry));
          bossMusicSynced = true;
        }
        if (ev.type === 'boss_spawned') this.syncBossTempoScale(world);
      }

      const banner = projectBanner(world, ev, combat.activeBanner, isClassicSector);
      if (banner !== null) {
        if (banner.kind === 'boss_warning' && (ev.type === 'boss_warning' || combat.activeBanner?.kind !== 'boss_warning')) {
          combat.bossWarningTicks = banner.totalTicks;
        }
        combat.activeBanner = banner;
        bannerChanged = true;
      }

      if (ev.type === 'boss_spawned' && world.rules.runKind !== 'boss_practice' && world.boss.bossId !== null) {
        this.recordBossReached(world.boss.bossId);
      }
      if (ev.type === 'sector_cleared' && world.rules.runKind !== 'boss_practice') {
        const sector = resolveSectorDef(registry, world.timeline.sectorId);
        if (sector.bossId === null || !world.boss.timedOut) {
          const ticks = Math.max(1, world.tick - this.run.sectorStartTick);
          this.run.sectorClears = [
            ...this.run.sectorClears.filter(c => c.sectorId !== world.timeline.sectorId),
            { sectorId: world.timeline.sectorId, ticks },
          ];
        }
        // Classic plays Carrier Landing over the fly-off and Refit Bay except on the final stage.
        if (isClassicSector && world.timeline.sectorIndex < this.run.currentMaxSectorIndex) this.playScreenMusic();
      }
    }

    if (world.boss.active) {
      if (!this.run.lastBossActive) {
        this.display.maybePrefetchNextSector(world);
      }
      if (
        !this.run.lastBossActive ||
        world.boss.phaseIndex !== combat.lastBossPhaseIndex ||
        world.boss.enrageVariant !== combat.lastBossEnrageVariant
      ) {
        this.syncBossTempoScale(world);
      }
    } else if (this.run.lastBossActive) {
      this.audio.setTempoScale(1.0);
    }

    if (sectorChanged) {
      this.run.lastSectorIndex = world.timeline.sectorIndex;
      this.run.sectorStartTick = world.tick;
      void this.commitSectorCheckpoint(world);
      combat.lastBossPhaseIndex = -1;
      combat.lastBossEnrageVariant = 0;
      combat.pendingTrophyUnlockAudio = false;
      this.audio.setTempoScale(1.0);
      this.cueSectorMusic(world);
    }

    if (needsSectorPrepare) {
      // Pause and run ONE `prepareSector` BEFORE forwarding `onSimTick` for the new sector
      // (covers both the post-boss Refit Bay and skipped-bay paths).
      this.display.prepareWorld(world, ++this.transitionSeq, () => {
        if (this.run.world === world) this.display.renderer?.onSimTick(world);
      });
    }

    const phaseChanged = world.phase !== this.run.lastPhase;
    const bossChanged = world.boss.active !== this.run.lastBossActive;
    const refitChanged = world.refitOffer.active !== this.run.lastRefitActive;
    this.run.lastPhase = world.phase;
    this.run.lastBossActive = world.boss.active;
    combat.lastBossPhaseIndex = world.boss.active ? world.boss.phaseIndex : -1;
    combat.lastBossEnrageVariant = world.boss.active ? world.boss.enrageVariant : 0;
    this.run.lastRefitActive = world.refitOffer.active;

    if (phaseChanged) {
      this.syncLoopRunState();
      this.syncInputCapture();
      if (!sectorChanged && world.phase === 'RefitOffer' && isClassicSectorId(world.timeline.sectorId)) {
        this.playScreenMusic();
      }
    }

    if (phaseChanged || bossChanged || refitChanged || bannerChanged || world.tick % HUD_PUSH_TICK_INTERVAL === 0) {
      this.pushSnapshot();
    }

    if ((world.phase === 'Victory' || world.phase === 'GameOver') && !this.run.settling) {
      void this.handleSortieEnd(world.phase === 'Victory' ? 'victory' : 'game_over');
    }
  }

  /** Commit a sector checkpoint for the current world state. */
  private commitSectorCheckpoint(world: WorldState): void {
    this.saves.commitSectorCheckpoint(world);
  }

  /** Banks a first boss reach immediately (Boss Practice unlock survives an abort). */
  private recordBossReached(bossId: BossId): void {
    if (this.saves.profile.reachedBossIds.includes(bossId)) return;
    this.saves.commitProfile(
      (p) => (p.reachedBossIds.includes(bossId) ? null : { ...p, reachedBossIds: [...p.reachedBossIds, bossId] }),
      { scope: 'boss_reach' },
    );
  }

  /* ------------------------------------------------------------------ */
  /* Sortie lifecycle                                                    */
  /* ------------------------------------------------------------------ */

  private launchSortie(launch: SortieLaunch): void {
    const seq = ++this.transitionSeq;
    const world = buildWorldFromLaunchSpec(launch.spec, CONTENT_REGISTRY, CONTENT_HASH);
    this.enterCombat(launch, world, seq);
  }

  private enterCombat(launch: SortieLaunch, world: WorldState, seq: number, checkpoint?: RunCheckpointV4): void {
    this.audio.setTempoScale(1.0);
    this.loop.setPaused(true);
    this.run = createRunSession({ launch, world, localPilot: this.online?.view.pilot ?? null, checkpoint });
    this.campaignMode = launch.spec.campaignMode;
    this.saves.beginRun(launch.spec, checkpoint !== undefined);
    this.display.resetSector(true);
    this.projection.enterCombat(world);
    this.display.renderer?.resetVfx(launch.spec.seed);
    this.audio.resetSortieAudio(world.mode === 'coop');
    this.screen = 'combat';
    this.syncInputCapture();
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    this.inputPoller.clearHeldUntilRelease();
    this.cueSectorMusic(world);
    this.display.prepareWorld(world, seq);
    this.pushSnapshot();
  }

  private handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void> {
    const world = this.run.world;
    if (world === null) return Promise.resolve();
    const existing = this.saves.settlementFor(this.run.runId);
    if (existing) return existing;
    this.transitionSeq++;
    this.run.combat = createCombatState();
    this.display.preparingSector = false;
    this.projection.endCombat();
    this.audio.setTempoScale(1.0);
    if (outcome === 'abort') this.audio.clearPendingDelayed();
    this.run.settling = true;
    const finalStateHash = computeStateHash(world);
    if (outcome !== 'abort') this.online?.finished(world.tick, finalStateHash >>> 0);
    this.syncLoopRunState();
    this.syncInputCapture();

    this.run.lastReplay = this.run.recorder?.finalize(finalStateHash) ?? null;
    this.run.recorder = null;
    const { settlement, snapshots, weapons } = summarizeRun(this.run, world, outcome);
    const debrief = buildDebrief(this.run, world, settlement, weapons, finalStateHash, this.saves.profile);

    const isClassicSortie = world.rules.campaignMode === 'classic' || isClassicSectorId(world.timeline.sectorId);
    if (outcome === 'victory') {
      const track = isClassicSortie ? 'bgm_classic_victory' : 'bgm_victory';
      this.run.activeStingerTrack = track;
      this.audio.playMusic(track);
    } else if (outcome === 'game_over') {
      const track = isClassicSortie ? 'bgm_classic_gameover' : 'bgm_gameover';
      this.run.activeStingerTrack = track;
      this.audio.playMusic(track);
    } else {
      this.run.activeStingerTrack = null;
      this.audio.playMusic('bgm_debrief');
    }

    return this.saves.settle(settlement, snapshots, debrief);
  }

  private leaveCombat(): void {
    this.transitionSeq++;
    this.display.resetSector(false);
    this.saves.resetRun();
    this.run = createRunSession({ previous: this.run });
    this.audio.setTempoScale(1.0);
    this.audio.clearPendingDelayed();
    this.inputPoller.clearHeldUntilRelease();
    this.screen = 'title';
    this.syncLoopRunState();
    this.syncInputCapture();
    this.playScreenMusic();
    void this.saves.retryPendingFailedSettlements();
    this.pushSnapshot();
  }

  /**
   * A new sector or a restored Refit needs a fresh downbeat. An immediate crate in Core S9/S10
   * keeps the current music playing. Core S6 defers its crate to the post-boss bay.
   */
  private cueSectorMusic(world: WorldState): void {
    this.run.combat.coreMusicPending = !isClassicSectorId(world.timeline.sectorId);
    if (!this.run.combat.coreMusicPending) this.playScreenMusic();
    else if (world.phase === 'RefitOffer') this.audio.playMusic(trackForSector(world.timeline.sectorId), 'refit');
    else this.audio.stopMusic();
  }

  private launchCoreMusic(): void {
    if (!this.run.combat.coreMusicPending) return;
    this.run.combat.coreMusicPending = false;
    this.playScreenMusic();
  }

  private playScreenMusic(): void {
    const world = this.run.world;
    if (this.screen === 'combat') {
      // A late unlock must keep the pending launch, abort music or end-of-run stinger.
      if (this.run.combat.coreMusicPending || this.run.settling || this.run.activeStingerTrack !== null) return;
      if (world !== null && (world.phase === 'Playing' || world.phase === 'RefitOffer')) {
        const sectorDef = resolveSectorDef(CONTENT_REGISTRY, world.timeline.sectorId);
        const isClassic = isClassicSectorId(world.timeline.sectorId);
        // Authentic 1990 Fire Shark Classic: ROM Track 0x07 (Carrier Landing) plays after Stages 1–9 clear
        // and throughout the intermission Refit Bay, then yields to the next stage's theme.
        const inClassicStageClear =
          isClassic &&
          world.rules.runKind !== 'boss_practice' &&
          (world.phase === 'RefitOffer' ||
            (world.timeline.sectorClearGraceTicks > 0 && world.timeline.sectorIndex < this.run.currentMaxSectorIndex));
        if (inClassicStageClear) {
          this.audio.setTempoScale(1.0);
          this.audio.playMusic('bgm_classic_clear');
          return;
        }
        const inBossEncounter =
          (world.boss.active && world.boss.bossId !== null) ||
          (world.timeline.isBossSegment && !world.boss.defeated && !world.boss.timedOut);
        if (inBossEncounter) {
          this.audio.playMusic(bossMusic(world, CONTENT_REGISTRY));
          this.syncBossTempoScale(world);
        } else {
          this.audio.setTempoScale(1.0);
          this.audio.playMusic(isClassic ? sectorDef.trackId : trackForSector(world.timeline.sectorId));
        }
        return;
      }
      this.audio.setTempoScale(1.0);
      this.audio.playMusic('bgm_debrief');
      return;
    }
    this.run.activeStingerTrack = null;
    this.audio.setTempoScale(1.0);
    this.audio.playMusic('bgm_title');
  }

  private onPauseToggle(): void {
    if (this.screen !== 'combat' || this.run.world?.phase !== 'Playing' || this.display.sectorLoadError !== null) return;
    this.setPaused(!this.run.paused);
  }

  /* ------------------------------------------------------------------ */
  /* GameActions                                                         */
  /* ------------------------------------------------------------------ */

  connectRoom(code: string, campaign: CampaignMode): void {
    if (this.screen !== 'title') return;
    this.closeRoom();
    this.transitionSeq++;
    const endpoint = roomEndpoint();
    if (!endpoint) return;
    this.online = new OnlineRoom(endpoint, '1/' + SIM_SCHEMA_VERSION + '/' + CONTENT_HASH, code, campaign, {
      launch: (seed, campaignMode, choices) => {
        const spec = buildLaunchSpec(this.saves.profile, this.campaignMode, this.urlStartWeaponLevel, {
          mode: 'coop',
          campaignMode,
          seed,
          runKind: 'campaign',
          arcadePure: false,
          startWeaponLevel: 1,
          weapons: [choices[0].weapon, choices[1].weapon],
        });
        if (spec) this.launchSortie({ spec: { ...spec, initialAutofire: [choices[0].autofire, choices[1].autofire] } });
        if (typeof document !== 'undefined' && document.hidden) {
          this.run.combat.manualOrBlurHold = true;
          this.online?.hold(true);
        }
      },
      draftAvailable: () => this.applyOnlineDrafts(),
      changed: () => {
        if (this.online && this.run.world && !this.run.settling) {
          const blocked = this.online.blocked;
          if (this.run.paused !== blocked) this.inputPoller.clearHeldUntilRelease();
          this.run.paused = blocked;
          if (!blocked) this.saves.clearScopedStorageWarning('runtime_error');
          this.syncLoopRunState();
          this.syncInputCapture();
        }
        this.pushSnapshot();
      },
      ended: () => {
        if (this.run.world && !this.run.settling) {
          void this.handleSortieEnd('abort');
          this.leaveCombat();
        } else this.pushSnapshot();
      },
    });
    this.online.connect();
    this.pushSnapshot();
  }

  readyRoom(weapon: WeaponId): void {
    this.unlockAudio();
    this.online?.ready(weapon, this.saves.profile.settings.defaultAutofire);
  }

  closeRoom(): void {
    if (!this.online) return;
    this.online.close();
    this.online = null;
    this.clearOnlineHolds();
    if (this.screen === 'title') {
      this.syncInputCapture();
      this.coopInputStatus = this.inputPoller.validateCoopInputs();
    }
    this.pushSnapshot();
  }

  startSortie(opts?: StartSortieOptions): void {
    if (this.online !== null) return;
    const early = this.saves.hydrating;
    if (this.saves.launchReady) {
      this.executeStartSortie(opts);
      return;
    }
    const seq = ++this.transitionSeq;
    const cancelled = (): boolean => seq !== this.transitionSeq || this.online !== null;
    void this.saves.waitForLaunch(cancelled).then(() => {
      if (cancelled()) return;
      // Planes requested before the save was read are flown, never remembered over the saved ones.
      this.executeStartSortie(opts, !early);
    });
  }

  private inputsReady(mode: LaunchRunSpecV4['mode']): boolean {
    if (mode !== 'coop' || this.online) return true;
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    if (this.coopInputStatus.valid) return true;
    this.audio.playUi('ui_error');
    this.pushSnapshot();
    return false;
  }

  private executeStartSortie(opts?: StartSortieOptions, rememberPicks = true): void {
    if (this.online !== null) return;
    const mode = opts?.mode ?? (this.saves.profile.coopModeEnabled ? 'coop' : 'solo');
    if (!this.inputsReady(mode)) return;
    const spec = buildLaunchSpec(this.saves.profile, this.campaignMode, this.urlStartWeaponLevel, { ...(opts ?? {}), mode });
    if (spec === null) {
      this.audio.playUi('ui_error');
      this.pushSnapshot();
      return;
    }
    // Remember the Flight Deck picks (planes, campaign) for the next visit.
    const [w1, w2] = spec.weapons;
    if (
      rememberPicks &&
      (this.saves.profile.lastP1Weapon !== w1 ||
        (w2 !== null && this.saves.profile.lastP2Weapon !== w2) ||
        (spec.runKind === 'campaign' && this.saves.profile.lastCampaignMode !== spec.campaignMode))
    ) {
      this.saves.commitProfile((p) => {
        const seeded = seedLegacyZeroThreatPlanesV4(p);
        return {
          ...seeded,
          lastP1Weapon: w1,
          lastP2Weapon: w2 ?? seeded.lastP2Weapon,
          lastCampaignMode: spec.runKind === 'campaign' ? spec.campaignMode : seeded.lastCampaignMode,
        };
      });
    }
    this.launchSortie({ spec });
  }

  selectWeapon(pilot: 0 | 1, weaponId: WeaponId): void {
    if (!isWeaponId(weaponId)) return;
    const current = pilot === 0 ? this.saves.profile.lastP1Weapon : this.saves.profile.lastP2Weapon;
    if (!this.saves.hydrating && current === weaponId) return;
    this.saves.commitProfile((p) => {
      const seeded = seedLegacyZeroThreatPlanesV4(p);
      return pilot === 0 ? { ...seeded, lastP1Weapon: weaponId } : { ...seeded, lastP2Weapon: weaponId };
    });
  }

  resumeCheckpoint(): void {
    this.saves.resumeCheckpoint();
  }

  discardCheckpoint(): void {
    this.saves.discardCheckpoint();
  }

  retrySectorLoad(): void {
    this.display.retrySectorLoad();
  }

  continueWithDegradedAssets(): void {
    this.display.continueWithDegradedAssets();
  }

  openTitle(): void {
    this.closeRoom();
    this.leaveCombat();
  }

  setTouchMask(mask: number | null, readDirection?: () => number): void {
    this.inputPoller.setTouchMask(mask, readDirection);
  }

  setPaused(paused: boolean): void {
    // Resuming a run that is being settled would hide the pause controls over a frozen loop.
    if (!paused && this.run.settling) return;
    if (!paused && (this.display.webglContextLost || this.run.combat.onlineContextHold || this.run.combat.onlineSectorLoadHold)) return;
    const room = this.online;
    if (room) {
      if (!this.isOnlineFinished()) this.run.combat.manualOrBlurHold = paused;
      if (!paused) {
        this.saves.clearScopedStorageWarning('runtime_error');
        const { status, finished, pilot } = room.view;
        if (this.run.paused && status === 'playing' && finished[pilot === 0 ? 1 : 0]) {
          // The relay stopped answering holds, so only this device can lift its own frame-fault pause.
          this.run.paused = false;
          this.inputPoller.clearHeldUntilRelease();
          this.syncLoopRunState();
          this.syncInputCapture();
        }
        this.pushSnapshot();
      }
      room.hold(paused);
      return;
    }
    if (this.screen !== 'combat' || this.run.world === null || this.run.world.phase !== 'Playing') return;
    if (!paused && this.saves.lostLeaseRunId === this.run.runId) return;
    if (!paused && this.run.world.mode === 'coop' && !this.coopInputStatus.valid) {
      this.audio.playUi('ui_error');
      this.pushSnapshot();
      return;
    }
    this.run.paused = paused;
    if (!paused) this.saves.clearScopedStorageWarning('runtime_error');
    this.syncLoopRunState();
    this.inputPoller.clearHeldUntilRelease();
    this.syncInputCapture();
    this.pushSnapshot();
  }

  restartSortie(): void {
    if (this.online) {
      const campaign = this.online.view.campaign;
      this.abortToFlightDeck();
      this.connectRoom('', campaign);
      return;
    }
    const world = this.run.world;
    const mode = this.run.lastLaunch?.spec.mode ?? 'solo';
    if (!this.inputsReady(mode)) return;
    const active = world !== null && (world.phase === 'Playing' || world.phase === 'RefitOffer');
    const launch = (): void => {
      const last = this.run.lastLaunch;
      if (last === null) {
        this.startSortie();
        return;
      }
      this.launchSortie({ ...last, spec: { ...last.spec, seed: freshSeed() } });
    };
    const runId = this.run.runId;
    if (this.saves.lostLeaseRunId === runId) return;
    const retry = this.saves.needsRetry(runId);
    if (!active && !retry && !this.run.settling) {
      launch();
      return;
    }
    if (this.run.settling && !retry && this.run.debrief === null) return;
    this.loop.setPaused(true);
    const settle = retry ? this.saves.retryForRestart() : this.handleSortieEnd('abort');
    const restartSeq = this.transitionSeq;
    void settle.then(() => {
      if (restartSeq !== this.transitionSeq || this.screen !== 'combat' || this.saves.lostLeaseRunId === runId ||
          this.saves.needsRetry(runId) || !this.inputsReady(mode)) return;
      launch();
    });
  }

  abortToFlightDeck(): void {
    this.closeRoom();
    if (this.saves.lostLeaseRunId !== this.run.runId) this.saves.clearOwnedCheckpoint(this.run.runId);
    if (this.run.world !== null && (this.run.world.phase === 'Playing' || this.run.world.phase === 'RefitOffer')) {
      void this.handleSortieEnd('abort');
    }
    this.leaveCombat();
  }

  /**
   * Save & Exit: leaves an offline campaign run without settling it. Its last sector checkpoint stays on
   * disk and only the lease is released, so nothing is banked until the resumed run ends.
   */
  saveAndExitToFlightDeck(): void {
    const { world, runId, settling } = this.run;
    if (
      this.screen !== 'combat' || this.online || world === null || world.rules.runKind !== 'campaign' || settling ||
      (world.phase !== 'Playing' && world.phase !== 'RefitOffer') ||
      this.saves.lostLeaseRunId === runId || this.saves.needsRetry(runId) || !this.saves.hasCheckpointForRun(runId)
    ) {
      this.audio.playUi('ui_error');
      return;
    }
    this.saves.parkRun(runId);
    this.leaveCombat();
  }

  /**
   * Leaves a sortie whose display or stage failed to load. A run that never stepped in this session has
   * nothing to settle, so a resumed checkpoint stays saved and only its lease is handed back.
   */
  leaveFailedLoad(): void {
    const world = this.run.world;
    if (world !== null && world.tick > this.run.entryTick) {
      this.abortToFlightDeck();
      return;
    }
    if (world !== null) this.saves.releaseRunLock(this.run.runId);
    this.openTitle();
  }

  /** Refit Bay command → `applyDraftCommandToWorld` (validated, replay-recorded). */
  submitDraftCommand(pilot: 0 | 1, action: DraftAction): void {
    if (this.online) {
      if (this.run.world?.phase === 'RefitOffer' && this.online.view.pilot === pilot) this.online.pick(this.run.world.tick, action);
      return;
    }
    this.applyDraft(pilot, action);
  }

  private applyOnlineDrafts(): void {
    if (!this.online || !this.run.world) return;
    for (const cmd of this.online.takeDrafts(this.run.world.tick)) this.applyDraft(cmd.pilot, cmd.action);
  }

  private applyDraft(pilot: 0 | 1, action: DraftAction): void {
    const world = this.run.world;
    if (world === null || world.phase !== 'RefitOffer' || !world.refitOffer.active) return;
    const beforeCount = world.events.count;
    const beforeModules = world.players[pilot].modules.slice();
    const cmd: DraftCommand = { atTick: world.tick, pilot, action };
    const ok = applyDraftCommandToWorld(world, cmd, CONTENT_REGISTRY);
    if (!ok) {
      this.audio.playUi('ui_error');
      this.pushSnapshot();
      return;
    }
    this.run.recorder?.recordDraftCommand(cmd);
    this.run.draftCommands.push({ ...cmd });
    const appended = world.events.events.slice(beforeCount, world.events.count);
    let moduleInstallAudio: AudioSimEvent[] | null = null;
    for (const modId of world.players[pilot].modules) {
      if (!beforeModules.includes(modId) && MODULE_INSTALL_AUDIO_IDS.has(modId)) {
        (moduleInstallAudio ??= []).push({ type: 'avionics_activated', kind: modId, pilot });
      }
    }
    if (appended.length > 0 || moduleInstallAudio !== null) {
      const audioEvents =
        moduleInstallAudio !== null
          ? [...appended.filter((ev) => !(ev.type === 'retrofit_selected' && ev.pilot === pilot)), ...moduleInstallAudio]
          : appended;
      this.audio.handleEvents(audioEvents);
      if (appended.length > 0 && this.display.isRendererReady() && this.display.renderer?.vfx !== undefined) {
        this.display.renderer.vfx.ingestEvents({ events: appended, count: appended.length }, world);
      }
    } else {
      this.audio.playUi('ui_confirm');
    }
    this.run.lastRefitActive = world.refitOffer.active;
    const nextPhase = (world as WorldState).phase;
    this.run.lastPhase = nextPhase;
    if (nextPhase === 'Playing') {
      if (!this.online && world.mode === 'coop') {
        const validation = this.inputPoller.validateCoopInputs();
        this.coopInputStatus = {
          valid: validation.valid,
          reason: validation.reason,
          p1Source: validation.p1Source,
          p2Source: validation.p2Source,
        };
        if (!validation.valid) this.run.paused = true;
      }
      if (!this.online && this.saves.lostLeaseRunId === this.run.runId) {
        this.run.paused = true;
      }
      // Bay closed: record the deferred 300t checkpoint so ordering matches `verifyReplay()`.
      if (world.tick > 0 && world.tick % CHECKPOINT_TICK_INTERVAL === 0) {
        this.run.recorder?.recordCheckpoint(world.tick, computeStateHash(world));
      }
      this.inputPoller.clearHeldUntilRelease();
      if (!this.display.preparingSector && this.display.needsPreparation(world)) {
        this.display.prepareWorld(world, ++this.transitionSeq);
      } else {
        this.syncLoopRunState();
      }
      this.syncInputCapture();
      if (isClassicSectorId(world.timeline.sectorId)) this.playScreenMusic();
    }
    this.pushSnapshot();
  }

  exportReplayJson(): string | null {
    if (this.run.lastReplay === null || this.run.replayTruncated) return null;
    try {
      return encodeReplayJson(this.run.lastReplay);
    } catch {
      return null;
    }
  }

  downloadReplay(): void {
    const json = this.exportReplayJson();
    if (json === null) return;
    void this.hostWindow
      .saveTextFile(`fire_sharker_replay_${this.run.runId}.json`, json, 'application/json')
      .then(() => {
        if (this.saves.clearScopedStorageWarning('replay_export')) this.pushSnapshot();
      })
      .catch((err: unknown) => {
        this.saves.setScopedStorageWarning(
          'replay_export',
          `Failed to export replay: ${errorDetail(err, 'Replay export failed.')}`,
        );
        this.audio.playUi('ui_error');
        this.pushSnapshot();
      });
  }

  toggleFullscreen(): void {
    void this.hostWindow.toggleFullscreen().catch(() => undefined);
  }

  unlockAudio(): void {
    this.audio.unlock().catch(() => undefined);
  }

  setCoopMode(enabled: boolean): void {
    if (!this.saves.hydrating && this.saves.profile.coopModeEnabled === enabled) return;
    this.saves.commitProfile((p) => ({ ...p, coopModeEnabled: enabled }), {
      afterChange: () => {
        this.syncInputCapture();
        this.coopInputStatus = this.inputPoller.validateCoopInputs();
      },
    });
  }

  swapCoopInputSources(): void {
    this.coopSwapped = !this.coopSwapped;
    this.inputPoller.setSwapP1P2(this.coopSwapped);
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    this.audio.playUi('ui_nav');
    this.pushSnapshot();
  }

  playUiCue(cue: UiCueType): void {
    this.audio.playUi(cue);
  }

  /** Both campaigns are built in; the switch steers the next Campaign sortie and is remembered. */
  setCampaignMode(mode: CampaignMode): void {
    if (!this.saves.hydrating && this.campaignMode === mode) return;
    this.campaignMode = mode;
    this.saves.commitProfile((p) => (p.lastCampaignMode === mode ? null : { ...p, lastCampaignMode: mode }), {
      onRevert: () => {
        if (this.campaignMode === mode) this.campaignMode = this.saves.profile.lastCampaignMode;
      },
    });
    this.pushSnapshot();
  }

  setArcadePureDefault(enabled: boolean): void {
    if (!this.saves.hydrating && this.saves.profile.arcadePureDefault === enabled) return;
    this.saves.commitProfile((p) => ({ ...p, arcadePureDefault: enabled }));
  }

  dismissUpgradeNotice(): void {
    if (this.saves.upgradeNotice === null) return;
    this.saves.upgradeNotice = null;
    this.pushSnapshot();
  }

  updateSettings(patch: Partial<UserSettingsSave>): void {
    this.saves.commitProfile((p) => ({ ...p, settings: { ...p.settings, ...patch } }), {
      scope: 'settings',
      afterChange: () => this.applySettingsToServices(this.saves.profile.settings),
    });
  }

  private applySettingsToServices(settings: UserSettingsSave): void {
    this.display.renderer?.setAccessibility(toRenderA11y(settings));
    this.inputPoller.setKeyBindings(settings.keyBindings);
    this.inputPoller.setDeadzone(settings.stickDeadzone);
    this.audio.setVolumes({
      master: settings.masterVolume,
      music: settings.musicVolume,
      sfx: settings.sfxVolume,
      muted: settings.muted,
    });
  }

  private buildHudSnapshot(tick: number, pure: boolean): HudSnapshot {
    return this.projection.buildHudSnapshot({
      run: this.run,
      screen: this.screen,
      campaignMode: this.campaignMode,
      saves: this.saves,
      display: this.display,
      audioUnlocked: this.audioUnlocked,
      online: this.online?.view ?? null,
      coopInputStatus: this.coopInputStatus,
      coopSwapped: this.coopSwapped,
    }, tick, pure);
  }

  private pushSnapshot(): void {
    const tick = this.projection.resolveThrottledHudTick(this.run.world, this.display.showF3Overlay, this.hudStore.getSnapshot());
    this.hudStore.setSnapshot(this.buildHudSnapshot(tick, false));
  }
}
