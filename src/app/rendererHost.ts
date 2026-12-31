import type { TouchZone, SectorLoadErrorHud } from '@app/hudStore';
import { emptyRenderDiagnostics, type DebugRenderDiagnostics } from '@app/debugBridge';
import { CONTENT_REGISTRY } from '@content/registry';
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { resolveCampaignOrder, type CampaignSectorId } from '@content/types';
import { updateTouchZones } from './touchZones';
import type { UserSettingsSave } from '@content/saveTypes';
import type { WorldState } from '@sim/state/world';
import type { RenderAccessibilitySettings } from '@render/filters';
import type { CoverageReadout, PixiRenderer } from '@render/renderer';
import { loadPixiRenderer, peekPixiRenderer, prefetchPixiRenderer } from './rendererLoader';
import type { RunSession } from './runSession';

// Allow all three six-second asset attempts plus backoff and GPU setup before retiring a renderer.
const RENDERER_TIMEOUT_MS = 25_000;
const CANVAS_MOUNT_TIMEOUT_MS = 5_000;
const LATENCY_SAMPLE_MAX = 240;
const FPS_WINDOW_MS = 500;
const EMPTY_COVERAGE: CoverageReadout = { coveredPx: 0, coverageRatio: 0 };
const STALE_DEPLOY_WARNING = 'A newer version of Fire Sharker was deployed — reload this page to update.';
const TRANSIENT_CHUNK_LOAD_MESSAGE =
  'The game display could not be loaded. Check your connection and retry, or reload this page if an update was deployed.';
const STALE_DEPLOY_ERROR_RE =
  /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|text\/html|Unexpected token ['"]?</i;
const MODULE_SCRIPT_SRC_RE =
  /<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+)["']|<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*\btype=["']module["']/i;

function isStaleDeployError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return msg.length > 0 && STALE_DEPLOY_ERROR_RE.test(msg);
}

function currentModuleScriptSrc(): string | null {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  return el?.getAttribute('src') ?? null;
}

export function toRenderA11y(settings: UserSettingsSave): RenderAccessibilitySettings {
  return {
    alwaysShowHitbox: settings.alwaysShowHitbox,
    screenShake: settings.screenShake,
    reducedFlash: settings.reducedFlash,
    playerFireOpacity: settings.playerFireOpacity ?? 1,
    colorBlindMode: settings.colorBlindMode,
    audioAlertBanners: settings.audioAlertBanners,
    graphicsQuality: settings.graphicsQuality,
    displayScaleMode: settings.displayScaleMode,
    crtMode: settings.crtMode ?? 'off', // c1
  };
}

export function resolvePublicAssetUrl(relativePath: string): string {
  const rawBase =
    typeof import.meta !== 'undefined' &&
    typeof (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL === 'string'
      ? (import.meta as { env: { BASE_URL: string } }).env.BASE_URL
      : './';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const cleanRel = relativePath.startsWith('/') ? relativePath.slice(1) : relativePath;
  return `${base}${cleanRel}`;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    'then' in value &&
    typeof (value as PromiseLike<unknown>).then === 'function'
  );
}

interface ContextLossAwareRenderer {
  isContextLost?: () => boolean;
  setContextLossListener?: (listener: ((lost: boolean) => void) | null) => void;
}

export interface RendererFactoryOptions {
  readonly requestPaint: () => void;
  readonly host: HTMLElement;
  readonly accessibility: RenderAccessibilitySettings;
  readonly latencyMarker: boolean;
  readonly runSeed: number;
}

interface RendererCallbacks {
  readonly run: RunSession;
  readonly settings: UserSettingsSave;
  readonly initialized: boolean;
  readonly generation: number;
  readonly transition: number;
  advanceTransition(): number;
  invalidateRender(): void;
  pushSnapshot(): void;
  syncLoopRunState(): void;
  syncInputCapture(): void;
  contextChanged(lost: boolean): void;
  sectorFailed(): void;
  sectorReady(): void;
  staleWarning(message: string | null): boolean;
}

export class RendererHost {
  renderer: PixiRenderer | null = null;
  private rendererInitPending = false;
  private rendererGeneration = 0;
  private canvasHost: HTMLElement | null = null;
  touchZones: readonly TouchZone[] | null = null;
  private rendererDeadline: ReturnType<typeof setTimeout> | undefined;
  preparingSector = false;
  preparedSectorId: CampaignSectorId | null = null;
  webglContextLost = false;
  private contextRestoreDeadline: ReturnType<typeof setTimeout> | undefined;
  showF3Overlay = false;
  latencyProbeEnabled = false;
  latencyMarkerEnabled = false;
  lastSeenInputMs = 0;
  pendingInputEventMs = -1;
  lastInputToStepMs = 0;
  markerFlashTicks = 0;
  readonly latencySamples: number[] = [];
  latencyP95Ms = 0;
  // O17-4 report-only next-RAF latency sample alongside the unchanged D-066 input-to-render gate.
  readonly nextRafLatencySamples: number[] = [];
  nextRafLatencyP95Ms = 0;
  private nextRafProbeHandle: number | null = null;
  sectorLoadErrorBanner: string | null = null;
  sectorLoadError: SectorLoadErrorHud | null = null;
  private pendingSectorRetry: {
    readonly sectorId: CampaignSectorId;
    readonly initialScrollPx: number;
    readonly sectorOriginScrollPx: number;
    readonly onPrepared?: () => void;
  } | null = null;
  private fpsFrames = 0;
  fpsWindowStartMs = 0;
  fps = 0;
  vfxCoveragePx = 0;
  vfxCoveragePct = 0;
  private verifiedStaleDeploy = false;
  private staleProbeSeq = 0;
  private appliedStaleProbeSeq = 0;

  constructor(
    private readonly host: RendererCallbacks,
    readonly disableRenderer: boolean,
    private readonly createRenderer?: (opts: RendererFactoryOptions) => PixiRenderer,
  ) {}

  private get run(): RunSession {
    return this.host.run;
  }

  needsPreparation(world: WorldState): boolean {
    return !this.disableRenderer && this.isRendererReady() && this.preparedSectorId !== world.timeline.sectorId;
  }

  resetSector(preparing: boolean): void {
    if (!preparing) {
      clearTimeout(this.contextRestoreDeadline);
      this.clearRendererDeadline();
    } else if (!this.disableRenderer && !this.createRenderer) {
      prefetchPixiRenderer();
    }
    this.preparingSector = preparing;
    this.preparedSectorId = null;
    this.sectorLoadErrorBanner = null;
    this.sectorLoadError = null;
    this.pendingSectorRetry = null;
  }

  dispose(): void {
    if (this.nextRafProbeHandle !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.nextRafProbeHandle);
      this.nextRafProbeHandle = null;
    }
    this.preparingSector = false;
    this.preparedSectorId = null;
    this.verifiedStaleDeploy = false;
    this.mountCanvas(null);
  }

  isRendererReady(): boolean {
    return this.renderer !== null && !this.rendererInitPending;
  }

  /** Binds every built-in Classic stage tilemap so any `classic_sN` sector paints its authored landmarks. */
  private syncClassicTilemapsToRenderer(renderer: PixiRenderer | null = this.renderer): void {
    if (renderer === null || typeof renderer.setActiveSectorTilemap !== 'function') return;
    for (const sid of CLASSIC_SECTOR_ORDER) {
      renderer.setActiveSectorTilemap(sid, CONTENT_REGISTRY.classicSectors?.[sid]?.tilemap);
    }
  }

  private clearRendererDeadline(): void {
    clearTimeout(this.rendererDeadline);
    this.rendererDeadline = undefined;
  }

  private releaseRenderer(): void {
    this.clearRendererDeadline();
    this.rendererGeneration++;
    const previous = this.renderer;
    this.renderer = null;
    this.rendererInitPending = false;
    this.preparedSectorId = null;
    (previous as ContextLossAwareRenderer | null)?.setContextLossListener?.(null);
    clearTimeout(this.contextRestoreDeadline);
    this.webglContextLost = false;
    previous?.dispose();
  }

  private watchRenderer(seq: number, timeoutMs = RENDERER_TIMEOUT_MS): void {
    this.clearRendererDeadline();
    const generation = this.rendererGeneration;
    this.rendererDeadline = setTimeout(() => {
      if (generation !== this.rendererGeneration || seq !== this.host.transition) return;
      this.failRenderer('The game display took too long to start.');
    }, timeoutMs);
  }

  private callPrepareSector(
    renderer: PixiRenderer,
    sectorId: CampaignSectorId,
    initialScrollPx: number,
    sectorOriginScrollPx: number,
  ): void | Promise<void> {
    return sectorOriginScrollPx !== initialScrollPx
      ? renderer.prepareSector(sectorId, initialScrollPx, sectorOriginScrollPx)
      : renderer.prepareSector(sectorId, initialScrollPx);
  }

  probeStaleDeploy(seq = this.host.transition): Promise<void> {
    const currentSrc = currentModuleScriptSrc();
    if (currentSrc === null || typeof fetch !== 'function' || typeof window === 'undefined') {
      return Promise.resolve();
    }
    const probe = ++this.staleProbeSeq;
    const generation = this.host.generation;
    const baseUrl = resolvePublicAssetUrl('');
    return fetch(baseUrl, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return;
        const contentType = res.headers?.get?.('content-type') ?? '';
        if (contentType.length > 0 && !contentType.includes('text/html')) return;
        const html = await res.text();
        // A slow older response must not overrule what a newer probe already established.
        if (generation !== this.host.generation || probe < this.appliedStaleProbeSeq) return;
        const match = MODULE_SCRIPT_SRC_RE.exec(html);
        const latestSrc = match?.[1] ?? match?.[2] ?? null;
        if (latestSrc === null) return;
        this.appliedStaleProbeSeq = probe;
        if (latestSrc === currentSrc) {
          this.verifiedStaleDeploy = false;
          if (this.host.staleWarning(null)) this.host.pushSnapshot();
          return;
        }
        this.verifiedStaleDeploy = true;
        this.host.staleWarning(STALE_DEPLOY_WARNING);
        if (seq === this.host.transition && this.sectorLoadError !== null) {
          this.sectorLoadError = { ...this.sectorLoadError, message: STALE_DEPLOY_WARNING };
        }
        this.host.pushSnapshot();
      })
      .catch(() => undefined);
  }

  private failRenderer(
    message = 'The game display could not start. Check that WebGL is available.',
    cause?: unknown,
  ): void {
    this.releaseRenderer();
    if (this.run.world === null) return;
    const chunkFetchError = isStaleDeployError(cause);
    const seq = this.host.transition;
    const { sectorId, totalScrollPxFx, sectorStartScrollPxFx } = this.run.world.timeline;
    this.pendingSectorRetry ??= {
      sectorId,
      initialScrollPx: Math.floor(totalScrollPxFx / 256),
      sectorOriginScrollPx: Math.floor(sectorStartScrollPxFx / 256),
    };
    this.raiseSectorLoadError({
      sectorId,
      kind: 'renderer',
      message: chunkFetchError ? TRANSIENT_CHUNK_LOAD_MESSAGE : message,
      failedPacks: [],
      tileKitFailed: false,
    });
    if (chunkFetchError) void this.probeStaleDeploy(seq);
  }

  private raiseSectorLoadError(error: SectorLoadErrorHud): void {
    this.clearRendererDeadline();
    this.preparedSectorId = null;
    this.preparingSector = true;
    this.sectorLoadErrorBanner = 'SECTOR LOAD FAILED';
    this.sectorLoadError = error;
    this.host.sectorFailed();
    this.host.syncLoopRunState();
    this.host.syncInputCapture();
    this.host.pushSnapshot();
  }

  /** May throw from `onPrepared`; the pause, the holds and the retry state then stay for `failRenderer`. */
  private finishSectorPrewarm(sectorId: CampaignSectorId): void {
    this.pendingSectorRetry?.onPrepared?.();
    this.clearRendererDeadline();
    this.preparedSectorId = sectorId;
    this.preparingSector = false;
    this.host.sectorReady();
    this.sectorLoadErrorBanner = null;
    this.sectorLoadError = null;
    this.pendingSectorRetry = null;
    if (!this.verifiedStaleDeploy) this.host.staleWarning(null);
    this.host.syncLoopRunState();
    this.host.syncInputCapture();
    this.host.pushSnapshot();
  }

  private checkPreparedSector(renderer: PixiRenderer, sectorId: CampaignSectorId): void {
    const loadErr = renderer.getLastSectorLoadError?.();
    if (loadErr) {
      const seq = this.host.transition;
      this.raiseSectorLoadError({
        ...loadErr,
        sectorId,
        kind: 'assets',
        message: loadErr.message,
        failedPacks: [...loadErr.failedPacks],
      });
      void this.probeStaleDeploy(seq);
      return;
    }
    this.finishSectorPrewarm(sectorId);
  }

  prepareWorld(world: WorldState, seq: number, onPrepared?: () => void): void {
    const { sectorId, totalScrollPxFx, sectorStartScrollPxFx } = world.timeline;
    this.runSectorPrewarm(sectorId, Math.floor(totalScrollPxFx / 256), seq, onPrepared, false,
      Math.floor(sectorStartScrollPxFx / 256));
  }

  /** Pause until the current renderer has prepared this transition, including its first sim tick. */
  private runSectorPrewarm(
    sectorId: CampaignSectorId,
    initialScrollPx: number,
    seq: number,
    onPrepared?: () => void,
    preserveErrorWhileRetrying = false,
    sectorOriginScrollPx = initialScrollPx,
  ): void {
    if (seq !== this.host.transition) return;
    const wasPreparing = this.preparingSector;
    this.preparingSector = true;
    this.preparedSectorId = null;
    if (!preserveErrorWhileRetrying) {
      this.sectorLoadErrorBanner = null;
      this.sectorLoadError = null;
    }
    this.pendingSectorRetry = {
      sectorId,
      initialScrollPx,
      sectorOriginScrollPx,
      ...(onPrepared ? { onPrepared } : {}),
    };
    this.host.syncLoopRunState();

    if (this.disableRenderer) {
      try {
        onPrepared?.();
      } catch (err) {
        this.failRenderer('The game display could not prepare this stage.', err);
        return;
      }
      this.preparedSectorId = sectorId;
      this.preparingSector = false;
      this.pendingSectorRetry = null;
      this.host.syncLoopRunState();
      return;
    }

    if (!wasPreparing) this.host.pushSnapshot();

    const renderer = this.renderer;
    if (!renderer || this.rendererInitPending) {
      // React mounts the combat host after the first snapshot. Retry reuses the existing host.
      if (this.canvasHost) this.mountCanvas(this.canvasHost);
      else this.watchRenderer(seq, CANVAS_MOUNT_TIMEOUT_MS);
      return;
    }

    const generation = this.rendererGeneration;
    const current = (): boolean => seq === this.host.transition && generation === this.rendererGeneration;
    const finish = (): void => {
      if (current()) this.checkPreparedSector(renderer, sectorId);
    };
    const fail = (err?: unknown): void => {
      if (current()) this.failRenderer('The game display could not prepare this stage.', err);
    };
    try {
      const result = this.callPrepareSector(renderer, sectorId, initialScrollPx, sectorOriginScrollPx);
      if (!isPromiseLike(result)) {
        finish();
        return;
      }
      this.watchRenderer(seq);
      void Promise.resolve(result).then(finish).catch(fail);
    } catch (err) {
      fail(err);
    }
  }

  private stageMount(world: WorldState) {
    const { sectorId, totalScrollPxFx, sectorStartScrollPxFx } = world.timeline;
    const initialScrollPx = Math.floor(totalScrollPxFx / 256);
    const sectorOriginScrollPx = Math.floor(sectorStartScrollPxFx / 256);
    const wasPreparing = this.preparingSector;
    this.preparingSector = true;
    this.pendingSectorRetry ??= { sectorId, initialScrollPx, sectorOriginScrollPx };
    if (!wasPreparing) this.host.pushSnapshot();
    return { initialScrollPx, sectorOriginScrollPx };
  }

  mountCanvas(host: HTMLElement | null): void {
    this.canvasHost = host;
    this.releaseRenderer();
    this.host.syncLoopRunState();
    const seq = this.host.transition;
    const generation = this.rendererGeneration;
    const world = this.run.world;
    if (host === null) {
      if (this.host.initialized && world && !this.disableRenderer) {
        this.watchRenderer(seq, CANVAS_MOUNT_TIMEOUT_MS);
      }
      return;
    }

    const rendererOpts: RendererFactoryOptions = {
      requestPaint: () => this.host.invalidateRender(),
      host,
      accessibility: toRenderA11y(this.host.settings),
      latencyMarker: this.latencyMarkerEnabled,
      runSeed: this.run.lastLaunch?.spec.seed ?? 0,
    };
    const current = (): boolean => generation === this.rendererGeneration && seq === this.host.transition;
    const fail = (err?: unknown): void => {
      if (current()) this.failRenderer(undefined, err);
    };
    const sectorId = world?.timeline.sectorId;
    const attachRenderer = (renderer: PixiRenderer): void => {
      if (!current()) {
        renderer.dispose();
        return;
      }
      let ready: Promise<unknown>;
      try {
        this.renderer = renderer;
        this.rendererInitPending = true;
        const context = renderer as ContextLossAwareRenderer;
        const onContextChange = (lost: boolean): void => {
          if (generation !== this.rendererGeneration || lost === this.webglContextLost) return;
          this.webglContextLost = lost;
          clearTimeout(this.contextRestoreDeadline);
          if (lost) {
            this.contextRestoreDeadline = setTimeout(() => {
              if (generation !== this.rendererGeneration || !this.webglContextLost || this.run.world === null) return;
              // Remount through normal init and sector prewarm. Keep the peer held until ready.
              this.mountCanvas(this.canvasHost);
            }, 5_000);
          }
          this.host.contextChanged(lost);
          this.host.pushSnapshot();
          this.host.syncLoopRunState();
          this.host.syncInputCapture();
          if (!lost) this.host.invalidateRender();
        };
        context.setContextLossListener?.(onContextChange);
        onContextChange(context.isContextLost?.() ?? false);
        renderer.setCoverageOverlay(this.showF3Overlay);
        this.syncClassicTilemapsToRenderer(renderer);
        // Queue the target before init so the runtime bakes the right sector exactly once.
        let prewarm: void | Promise<void> = undefined;
        if (world && sectorId) {
          const { initialScrollPx, sectorOriginScrollPx } = this.stageMount(world);
          prewarm = this.callPrepareSector(renderer, sectorId, initialScrollPx, sectorOriginScrollPx);
        }
        // Observe prewarm even if init throws synchronously. A false init must fail immediately
        // without waiting for a possibly stalled asset load.
        const init = async (): Promise<void> => {
          if (!(await renderer.init())) throw new Error('Renderer unavailable');
        };
        ready = prewarm ? Promise.all([init(), prewarm]) : init();
      } catch (err) {
        fail(err);
        return;
      }
      this.watchRenderer(seq);
      void ready.then(() => {
        if (!current()) return;
        this.clearRendererDeadline();
        this.rendererInitPending = false;
        if (sectorId && this.run.world !== null) this.checkPreparedSector(renderer, sectorId);
        else this.host.syncLoopRunState();
      }).catch(fail);
    };

    const factory = this.createRenderer;
    const cachedCtor = factory ? null : peekPixiRenderer();
    if (factory || cachedCtor) {
      try {
        if (factory) attachRenderer(factory(rendererOpts));
        else if (cachedCtor) attachRenderer(new cachedCtor(rendererOpts));
      } catch (err) {
        fail(err);
      }
      return;
    }

    this.rendererInitPending = true;
    if (world && sectorId) this.stageMount(world);
    this.watchRenderer(seq);
    void loadPixiRenderer().then((Ctor) => {
      if (!current()) return;
      try {
        attachRenderer(new Ctor(rendererOpts));
      } catch (err) {
        fail(err);
      }
    }, fail);
  }

  /** Prefetches the next campaign sector's assets once when the current sector's boss activates (`O17-6`). */
  maybePrefetchNextSector(world: WorldState): void {
    const sectorId = world.timeline.sectorId;
    if (this.run.combat.prefetchedNextForSector === sectorId) return;
    this.run.combat.prefetchedNextForSector = sectorId;
    const order = resolveCampaignOrder(CONTENT_REGISTRY, sectorId);
    const nextIndex = world.timeline.sectorIndex + 1;
    if (nextIndex > this.run.currentMaxSectorIndex || nextIndex >= order.length) return;
    const nextSectorId = order[nextIndex];
    if (nextSectorId === undefined) return;
    (this.renderer as { prefetchSector?: (id: CampaignSectorId) => void } | null)?.prefetchSector?.(nextSectorId);
  }

  onRender(alpha: number, localPilotMask: number): void {
    const world = this.run.world;
    if (!this.webglContextLost && world !== null && this.isRendererReady() && !this.preparingSector && this.preparedSectorId === world.timeline.sectorId) {
      this.renderer!.render({
        world, alpha, inputFrame: this.run.pendingInputFrame,
        localPilotMask,
      });
      if (this.touchZones) updateTouchZones(this.touchZones, world, alpha);
      this.run.pendingInputFrame = false;
    }
    if (this.latencyProbeEnabled && this.pendingInputEventMs >= 0) {
      const inputEventMs = this.pendingInputEventMs;
      const deltaMs = Math.max(0, performance.now() - inputEventMs);
      this.pendingInputEventMs = -1;
      this.lastInputToStepMs = deltaMs;
      this.latencySamples.push(deltaMs);
      if (this.latencySamples.length > LATENCY_SAMPLE_MAX) this.latencySamples.shift();
      const sorted = this.latencySamples.slice().sort((a, b) => a - b);
      this.latencyP95Ms = sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
      if (this.nextRafProbeHandle === null && typeof requestAnimationFrame === 'function') {
        this.nextRafProbeHandle = requestAnimationFrame(() => {
          this.nextRafProbeHandle = null;
          if (!this.latencyProbeEnabled) return;
          const nextRafDeltaMs = Math.max(0, performance.now() - inputEventMs);
          this.nextRafLatencySamples.push(nextRafDeltaMs);
          if (this.nextRafLatencySamples.length > LATENCY_SAMPLE_MAX) this.nextRafLatencySamples.shift();
          const nextSorted = this.nextRafLatencySamples.slice().sort((a, b) => a - b);
          this.nextRafLatencyP95Ms = nextSorted[Math.ceil(nextSorted.length * 0.95) - 1] ?? 0;
        });
      }
    }
    if (this.showF3Overlay) {
      const stats = this.coverageStats();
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
      if (this.showF3Overlay) this.host.pushSnapshot();
    }
  }

  retrySectorLoad(): void {
    const retry = this.pendingSectorRetry;
    const error = this.sectorLoadError;
    if (this.run.world === null || !retry) return;
    if (!error || error.retrying) {
      // The combat interface is being loaded again: give the new attempt its own full mount deadline.
      if (this.preparingSector && this.canvasHost === null && !this.disableRenderer) {
        this.watchRenderer(this.host.transition, CANVAS_MOUNT_TIMEOUT_MS);
      }
      return;
    }
    this.sectorLoadError = { ...error, retrying: true };
    this.host.pushSnapshot();
    const seq = this.host.advanceTransition();
    this.runSectorPrewarm(retry.sectorId, retry.initialScrollPx, seq, retry.onPrepared, true, retry.sectorOriginScrollPx);
  }

  continueWithDegradedAssets(): void {
    const world = this.run.world;
    const error = this.sectorLoadError;
    if (!world || !this.isRendererReady()) return;
    if (error?.kind !== 'assets' || error.retrying || error.sectorId !== world.timeline.sectorId) return;
    try {
      this.finishSectorPrewarm(error.sectorId);
    } catch (err) {
      this.failRenderer('The game display could not prepare this stage.', err);
    }
  }

  coverageStats(): CoverageReadout {
    return this.renderer?.getLastCoverageStats() ?? EMPTY_COVERAGE;
  }

  renderDiagnostics(): DebugRenderDiagnostics {
    const activeSectorId: string =
      this.renderer?.currentSectorId ?? this.run.world?.timeline.sectorId ?? 'sec_1_emerald_foothills';
    const settings = this.host.settings;
    if (this.renderer === null) {
      return emptyRenderDiagnostics(this.fps, settings.graphicsQuality, settings.displayScaleMode, activeSectorId);
    }
    let airBossVisibleSprites = 0;
    const l3 = this.renderer.getLayer('L3_AirUnits');
    const l3AirBoss = l3.children.find((c) => c.label === 'L3_AirBoss');
    const airBossSprites = l3AirBoss?.children.find((c) => c.label === 'airBoss');
    if (airBossSprites !== undefined && 'children' in airBossSprites) {
      airBossVisibleSprites = airBossSprites.children.filter((s) => s.visible).length;
    }
    return { ...this.renderer.getRenderDiagnostics(this.fps), activeSectorId, airBossVisibleSprites };
  }

}
