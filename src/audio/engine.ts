/// <reference types="vite/client" />
/**
 * `AudioEngine` — the audio layer's facade (read-only consumer of `SimEvent[]`).
 *
 * Graph:  FM worklet ─out0→ musicBus → duckGain ┐
 *                    └out1→ sfxBus ─────────────┴→ master → DynamicsCompressor (soft limiter) → destination
 *
 * - First-gesture unlock (pointer/key/touch) with an observable `isUnlocked` flag so the UI
 *   can show "Click or press any key to enable audio" on gamepad-only boots (gamepad buttons
 *   are not portable user-activation events).
 * - `handleEvents()` routes sim events through `SfxRouter` (graze ≤ 1/50 ms, ≤ 3 explosions,
 *   per-SFX cooldowns) and applies music ducks (−4 dB Shatter, −5 dB Bomb, −6 dB Boss Defeat).
 * - Tab blur / hidden: sequencer halts, queued notes are cancelled, `ctx.suspend()` awaited.
 * - `.ogg` drop-ins per `TrackId` via `setTrackOverride()` (falls back to FM on failure).
 */
import { SfxRouter, type BossWreckFrame } from './sfx';
import { Sequencer, type Arrangement, type SequencerOptions, type SequencerSink, type SequencerTimers } from './sequencer';
import { CLASSIC_FM_PATCHES } from './tracks/classic/classicPatches';
import { classicFallbackGain } from './tracks/classic/fallbackGain';
import { CLASSIC_PSG_DEFAULT_GAIN } from './fmCore';
import { trackLoopMode, trackThenTrack } from './tracks/catalog';
import { BGM_TITLE, loadTrackDef, peekLoadedTrack } from './tracks/loader';
import {
  FM_PROCESSOR_NAME,
  type AudioSimEvent,
  type DuckSpec,
  type OggTrackOverride as BaseOggTrackOverride,
  type TrackId,
  type UiCueType,
  type WorkletInMessage,
} from './types';

/** Streaming override for a `TrackId` (`.ogg`/`.m4a` with optional loop points & linear gain trim). */
export interface OggTrackOverride extends BaseOggTrackOverride {
  /** Linear gain multiplier for this streaming track (`[0, 1.5]`, defaults to `1`). */
  readonly gain?: number;
}

export interface AudioVolumes {
  readonly master: number;
  readonly music: number;
  readonly sfx: number;
  readonly muted: boolean;
}

export interface AudioEngineOptions {
  /** Inject a context (tests / custom sample rate). Defaults to `new AudioContext()`. */
  readonly createContext?: () => AudioContext;
  /** Override the worklet module URL. Defaults to the Vite-bundled `fmWorklet.ts`. */
  readonly workletUrl?: string | URL;
  /** Optional JS source (or async loader) for Blob-URL `addModule()` fallback when primary URL fails. */
  readonly workletFallbackSource?: string | (() => Promise<string>);
  /** Sequencer timers (`null` = manual ticks). */
  readonly sequencerTimers?: SequencerTimers | null;
  readonly volumes?: Partial<AudioVolumes>;
  /** Maximum decoded streaming AudioBuffers retained in RAM (defaults to `MAX_DECODED_STREAM_CACHE`). */
  readonly maxDecodedCache?: number;
  /** Optional hard ceiling on cached float PCM. Active Web Audio sources own their buffers independently. */
  readonly maxDecodedBytes?: number;
  /** Warm the clear cue and following Classic theme once the current stage starts. */
  readonly prewarmClassic?: boolean;
}

export const DEFAULT_VOLUMES: AudioVolumes = { master: 0.8, music: 0.7, sfx: 0.9, muted: false };
/** Maximum decoded streaming AudioBuffers retained in RAM (LRU-2 eviction). */
export const MAX_DECODED_STREAM_CACHE = 2;
// C5 → C6 is the largest pair. With the clear cue, 234.7 s of stereo float PCM is ~86 MiB at 48 kHz.
export const CLASSIC_MUSIC_CACHE = {
  maxDecodedCache: 3,
  maxDecodedBytes: 88 * 1024 * 1024,
  prewarmClassic: true,
} as const;

const NEXT_CLASSIC_THEME: Partial<Record<TrackId, TrackId>> = {
  bgm_classic_s1: 'bgm_classic_s2',
  bgm_classic_s2: 'bgm_classic_s3',
  bgm_classic_s3: 'bgm_classic_s4',
  bgm_classic_s4: 'bgm_classic_s5',
  bgm_classic_s5: 'bgm_classic_s1',
};

function decodedBytes(buffer: AudioBuffer): number {
  return (buffer.length ?? 0) * (buffer.numberOfChannels ?? 0) * Float32Array.BYTES_PER_ELEMENT;
}

/** Every URL that may supply `override`'s audio, in the order they are tried. */
function candidateUrls(override: BaseOggTrackOverride): readonly string[] {
  return [override.url, ...(override.fallbackUrls ?? [])];
}

function matchesUrl(override: BaseOggTrackOverride | null, url: string): boolean {
  return override?.url === url || !!override?.fallbackUrls?.includes(url);
}

/** Click-free fade-out duration when stopping an active streaming track (20 ms). */
export const STREAM_FADE_S = 0.02;
/** Click-free linear fade-in duration when resuming a streaming track mid-waveform (8 ms). */
export const STREAM_RESUME_FADE_S = 0.008;
/** Hard limit on one streaming candidate's fetch + decode before falling back to FM (15 s). */
export const STREAM_FETCH_TIMEOUT_MS = 15_000;

const CLASSIC_ENDING_TRACKS: readonly TrackId[] = ['bgm_classic_victory', 'bgm_classic_gameover'];

const MAX_WORKLET_FAILURES = 3;
const UNLOCK_EVENTS = ['pointerdown', 'mousedown', 'keydown', 'touchend'] as const;

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const clampStreamGain = (v: number | undefined): number =>
  v !== undefined && Number.isFinite(v) ? Math.max(0, Math.min(1.5, v)) : 1;

/** True for authentic 1990 Fire Shark Classic OST tracks (locked to steady 1.0× playback tempo). */
export function isClassicTrackId(id: TrackId | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith('bgm_classic_');
}

interface DecodeWaiter {
  resolve(buffer: AudioBuffer): void;
  reject(err: unknown): void;
}

/** One shared fetch + decode per URL. `waiters` counts the callers that still want the result. */
interface InflightDecode {
  readonly ctx: AudioContext;
  readonly ctrl: AbortController | null;
  readonly waiters: Set<DecodeWaiter>;
  /** Cache generation of the latest caller. */
  epoch: number | undefined;
  /** The encoded bytes are in hand: `decodeAudioData` cannot be cancelled, so later callers reuse it. */
  owned: boolean;
  settle(buffer: AudioBuffer | null, err?: unknown): void;
}

interface GestureListeners {
  arm(): void;
  disarm(): void;
}

function abortError(): Error {
  return new Error('Stream fetch aborted');
}

function isTestEnvironment(): boolean {
  const env = (import.meta as { env?: { MODE?: string; VITEST?: unknown } }).env;
  if (env?.MODE === 'test' || Boolean(env?.VITEST)) return true;
  return typeof globalThis !== 'undefined' && '__vitest_worker__' in globalThis;
}

function warn(message: string, err: unknown): void {
  if (!isTestEnvironment()) console.warn(message, err);
}

async function closeQuietly(ctx: AudioContext): Promise<void> {
  try {
    if (ctx.state !== 'closed') await ctx.close();
  } catch {
    // already closed, or never fully constructed
  }
}

/** Calls `ctx.resume()` synchronously, inside the caller's activation window. */
async function resumeQuietly(ctx: AudioContext): Promise<void> {
  try {
    await ctx.resume();
  } catch {
    // callers inspect `ctx.state`
  }
}

export class AudioEngine {
  readonly sequencer: Sequencer;
  readonly router = new SfxRouter();

  private readonly options: AudioEngineOptions;
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private workletFailures = 0;
  private processorCrashes = 0;
  /** Context whose worklet scope already registered the processor. A rebuild must not register it twice. */
  private workletModuleCtx: AudioContext | null = null;
  /** Aborts fetches that belong to the current context. */
  private lifetime: AbortController | null = null;
  private initPromise: Promise<void> | null = null;
  private readonly outbox: WorkletInMessage[] = [];
  private unlocked = false;
  private blurred = false;
  private suspendPromise: Promise<void> | null = null;
  private suspendedByBlur = false;
  private focusSeq = 0;
  private resumePromise: Promise<void> | null = null;
  /** An unlocked context stopped running outside a blur. */
  private interrupted = false;
  private readonly unlockListeners = new Set<(unlocked: boolean) => void>();
  private gestures: GestureListeners | null = null;
  private volumes: AudioVolumes;
  private desiredTrack: TrackId | null = null;
  private desiredArrangement: Arrangement = 'full';
  private trackLoadSeq = 0;
  private deferredFmStart = false;
  private duckDepthDb = 0;
  private duckUntil = 0;
  private stream: AudioBufferSourceNode | null = null;
  private streamGain: GainNode | null = null;
  private streamToken = 0;
  private streamFetchController: AbortController | null = null;
  private streamTrackId: TrackId | null = null;
  private streamOverride: OggTrackOverride | null = null;
  private streamBuffer: AudioBuffer | null = null;
  private streamStartedAt = 0;
  private streamStartOffset = 0;
  private streamPlaybackRate = 1;
  private streamLoop = true;
  private streamLoopStart = 0;
  private streamLoopEnd = 0;
  private streamPaused = false;
  private streamPausedOffset = 0;
  private userMusicPaused = false;
  private pauseDucked = false;
  private streamReady: Promise<void> | null = null;
  /** The paused track changed between FM and streaming, so resume must start the new source. */
  private restartOnResume = false;
  private readonly maxDecodedCache: number;
  private readonly maxDecodedBytes: number;
  private nextClassicTheme: TrackId | null = null;
  private classicEpoch = 0;
  private readonly decoded = new Map<string, AudioBuffer>();
  private readonly classicDecodedUrls = new Set<string>();
  private readonly inflightDecode = new Map<string, InflightDecode>();
  private readonly prefetchedEncoded = new Map<string, ArrayBuffer>();
  private readonly inflightPrefetch = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly backgroundFetchControllers = new Set<AbortController>();

  constructor(options: AudioEngineOptions = {}) {
    this.options = options;
    this.maxDecodedCache =
      options.maxDecodedCache !== undefined && Number.isFinite(options.maxDecodedCache)
        ? Math.max(1, Math.trunc(options.maxDecodedCache))
        : MAX_DECODED_STREAM_CACHE;
    this.maxDecodedBytes =
      options.maxDecodedBytes !== undefined && Number.isFinite(options.maxDecodedBytes)
        ? Math.max(0, Math.trunc(options.maxDecodedBytes))
        : Infinity;
    this.volumes = { ...DEFAULT_VOLUMES, ...options.volumes };
    const sink: SequencerSink = {
      noteOn: (channel, patch, note, velocity, pan, time, generation) => {
        const gain = classicFallbackGain(this.sequencer.currentTrack);
        this.outbox.push({
          type: 'noteOn', time, channel, patch, note, velocity: velocity * gain, pan,
          ...(generation === undefined ? {} : { generation }),
        });
      },
      noteOff: (channel, time, generation) => {
        this.outbox.push({ type: 'noteOff', time, channel, ...(generation === undefined ? {} : { generation }) });
      },
      pitch: (channel, note, time) => {
        this.outbox.push({ type: 'pitch', time, channel, note });
      },
      psgNoise: (att, time, divider, periodic = false) => {
        const gain = CLASSIC_PSG_DEFAULT_GAIN * classicFallbackGain(this.sequencer.currentTrack);
        this.outbox.push(
          divider === undefined
            ? { type: 'psgNoise', time, att, gain, periodic }
            : { type: 'psgNoise', time, att, divider, gain, periodic },
        );
      },
      cancelAll: () => {
        this.outbox.push({ type: 'allNotesOff', scope: 'music', clearQueue: true });
      },
      flush: () => this.flush(),
      playStream: (id, url, _when, override) => {
        this.streamReady = this.startStream(id, (override as OggTrackOverride | undefined) ?? { url }, 0);
      },
      stopStream: () => {
        this.clearStreamState();
        this.stopStream(true, false);
      },
    };
    const seqOptions: SequencerOptions = {
      ...(options.sequencerTimers === undefined ? {} : { timers: options.sequencerTimers }),
      onTrackEnd: (endedId) => this.handleTrackEnded(endedId),
    };
    this.sequencer = new Sequencer(sink, () => this.ctx?.currentTime ?? 0, seqOptions);
    this.sequencer.register(BGM_TITLE);
  }

  // ----- Lifecycle ----------------------------------------------------------

  /** A running context has a ready synth or a playable Classic buffer. Blur suspends preserve readiness. */
  get isUnlocked(): boolean {
    return this.unlocked;
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  get decodedCacheSize(): number {
    return this.decoded.size;
  }

  get decodedCacheBytes(): number {
    let bytes = 0;
    for (const buffer of this.decoded.values()) bytes += decodedBytes(buffer);
    return bytes;
  }

  get decodedCacheKeys(): readonly string[] {
    return Array.from(this.decoded.keys());
  }

  get prefetchedEncodedSize(): number {
    return this.prefetchedEncoded.size;
  }

  get prefetchedEncodedKeys(): readonly string[] {
    return Array.from(this.prefetchedEncoded.keys());
  }

  /** Current playback offset (seconds) of an active or paused streaming track. */
  get streamOffsetSec(): number {
    if (this.streamPaused) return this.streamPausedOffset;
    if (this.stream && this.ctx) return this.computeStreamOffset(this.ctx.currentTime);
    return 0;
  }

  /** Subscribe to unlock-state changes; called immediately with the current value. */
  onUnlockChange(listener: (unlocked: boolean) => void): () => void {
    this.unlockListeners.add(listener);
    listener(this.unlocked);
    return () => this.unlockListeners.delete(listener);
  }

  private createDefaultContext(): AudioContext {
    try {
      return new AudioContext({ latencyHint: 'interactive', sampleRate: 48_000 });
    } catch {
      try {
        return new AudioContext({ latencyHint: 'interactive' });
      } catch {
        return new AudioContext();
      }
    }
  }

  /** Create the context + graph and load the worklet. Idempotent; retries cleanly if a prior init failed. */
  init(): Promise<void> {
    if (this.ctx?.state === 'closed') this.discardClosedContext();
    if (this.initPromise) return this.initPromise;
    if (!this.options.createContext && typeof AudioContext === 'undefined') {
      return Promise.resolve();
    }
    let ctx = this.ctx;
    if (!ctx) {
      try {
        // Create the context synchronously so a gesture handler can `resume()` it immediately.
        ctx = this.options.createContext ? this.options.createContext() : this.createDefaultContext();
        this.buildGraph(ctx);
      } catch (err) {
        this.releaseGraph();
        this.ctx = null;
        this.initPromise = null;
        if (ctx) void closeQuietly(ctx);
        return Promise.reject(err);
      }
    }

    const activeCtx = ctx;
    const musicBus = this.musicBus as GainNode;
    const sfxBus = this.sfxBus as GainNode;
    let run: Promise<void> | null = null;
    run = (async () => {
      try {
        const url = this.options.workletUrl ?? (await import('./fmWorklet?worker&url')).default;
        if (this.ctx !== activeCtx) return;
        if (this.workletModuleCtx !== activeCtx) {
          await this.loadWorkletModule(activeCtx, url);
          if (this.ctx !== activeCtx) return;
          this.workletModuleCtx = activeCtx;
        }
        const node = new AudioWorkletNode(activeCtx, FM_PROCESSOR_NAME, {
          numberOfInputs: 0,
          numberOfOutputs: 2,
          outputChannelCount: [2, 2],
        });
        try {
          node.connect(musicBus, 0);
          node.connect(sfxBus, 1);
          node.port.postMessage({ type: 'registerPatches', patches: CLASSIC_FM_PATCHES } satisfies WorkletInMessage);
          node.port.postMessage({ type: 'setMix', music: 1, sfx: 1 } satisfies WorkletInMessage);
        } catch (err) {
          this.releaseNode(node);
          throw err;
        }
        node.onprocessorerror = () => this.handleProcessorError(node);
        this.node = node;
        this.workletFailures = 0;
        this.refreshUnlocked();
      } catch (err) {
        // Cache the final rejection until dispose so a blocked worklet cannot reload on every keypress.
        if (this.initPromise === run && ++this.workletFailures < MAX_WORKLET_FAILURES) this.initPromise = null;
        throw err;
      }
    })();
    this.initPromise = run;
    return run;
  }

  private buildGraph(ctx: AudioContext): void {
    this.ctx = ctx;
    this.lifetime = typeof AbortController !== 'undefined' ? new AbortController() : null;
    ctx.addEventListener('statechange', () => this.handleStateChange(ctx));

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 12;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.15;
    compressor.connect(ctx.destination);
    const master = ctx.createGain();
    master.connect(compressor);
    const duck = ctx.createGain();
    duck.connect(master);
    const musicBus = ctx.createGain();
    musicBus.connect(duck);
    const sfxBus = ctx.createGain();
    sfxBus.connect(master);
    this.master = master;
    this.duckGain = duck;
    this.musicBus = musicBus;
    this.sfxBus = sfxBus;
    this.applyVolumes(true);
  }

  private releaseNode(node: AudioWorkletNode): void {
    node.onprocessorerror = null;
    try {
      node.disconnect();
    } catch {
      // already disconnected
    }
    node.port.close?.();
  }

  /** Drop every reference into the current context and cancel the work that depends on it. */
  private releaseGraph(): void {
    this.lifetime?.abort();
    this.lifetime = null;
    for (const entry of [...this.inflightDecode.values()]) {
      entry.ctrl?.abort();
      entry.settle(null, abortError());
    }
    this.inflightDecode.clear();
    if (this.node) this.releaseNode(this.node);
    this.node = null;
    this.master = null;
    this.duckGain = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.workletModuleCtx = null;
    this.initPromise = null;
    this.workletFailures = 0;
    this.processorCrashes = 0;
    this.suspendPromise = null;
    this.suspendedByBlur = false;
    this.focusSeq++;
    this.resumePromise = null;
    this.interrupted = false;
    this.duckDepthDb = 0;
    this.duckUntil = 0;
  }

  /** The host closed the context. Clear everything tied to its clock so `init()` can build a new one. */
  private discardClosedContext(): void {
    this.clearStreamState();
    this.stopStream(true, true);
    this.sequencer.stop();
    this.router.reset();
    this.releaseGraph();
    this.ctx = null;
    this.deferredFmStart = this.desiredTrack !== null && !this.userMusicPaused;
    this.setUnlocked(false);
  }

  /** The audio thread dropped our processor. Rebuild the node, giving up if it keeps crashing. */
  private handleProcessorError(node: AudioWorkletNode): void {
    if (this.node !== node) return;
    this.releaseNode(node);
    this.node = null;
    // Keep the FM position. `refreshUnlocked()` resumes it once the new node is ready.
    if (!this.sequencer.isStreaming) this.sequencer.pause();
    if (++this.processorCrashes >= MAX_WORKLET_FAILURES) {
      this.workletFailures = MAX_WORKLET_FAILURES;
      this.initPromise = Promise.reject(new Error('Audio worklet processor crashed repeatedly'));
      this.initPromise.catch(() => undefined);
      this.updateUnlockedState();
      return;
    }
    this.initPromise = null;
    this.init().catch(() => {
      this.updateUnlockedState();
      if (this.workletFailures < MAX_WORKLET_FAILURES) this.gestures?.arm();
    });
  }

  private async loadWorkletModule(ctx: AudioContext, url: string | URL): Promise<void> {
    if (typeof ctx.audioWorklet?.addModule !== 'function') {
      throw new Error('AudioWorklet is unavailable in this AudioContext');
    }
    try {
      await ctx.audioWorklet.addModule(url);
      return;
    } catch (primaryErr) {
      if (this.ctx !== ctx) throw primaryErr;
      const source = await this.resolveWorkletFallbackSource(url, this.lifetime?.signal).catch(() => null);
      if (
        this.ctx !== ctx ||
        source === null ||
        typeof Blob === 'undefined' ||
        typeof URL === 'undefined' ||
        typeof URL.createObjectURL !== 'function' ||
        typeof URL.revokeObjectURL !== 'function'
      ) {
        throw primaryErr;
      }
      const blobUrl = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
      try {
        await ctx.audioWorklet.addModule(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    }
  }

  private async resolveWorkletFallbackSource(url: string | URL, signal?: AbortSignal): Promise<string | null> {
    const fallback = this.options.workletFallbackSource;
    if (typeof fallback === 'function') return fallback();
    if (typeof fallback === 'string') return fallback;
    const urlStr = String(url);
    if (urlStr.startsWith('data:')) {
      const comma = urlStr.indexOf(',');
      if (comma < 0) return null;
      const meta = urlStr.slice(5, comma);
      const body = urlStr.slice(comma + 1);
      return meta.includes(';base64') && typeof atob === 'function' ? atob(body) : decodeURIComponent(body);
    }
    if (typeof fetch !== 'function') return null;
    const res = await (signal ? fetch(urlStr, { signal }) : fetch(urlStr));
    if (!res.ok) return null;
    return res.text();
  }

  /**
   * Resume the context from a user gesture. Resolves with the unlock state.
   * Pass `retryWorklet = false` to resume without spending another worklet attempt.
   */
  async unlock(retryWorklet = true): Promise<boolean> {
    const needsInit = retryWorklet || !this.ctx || this.ctx.state === 'closed';
    // Observe rejection immediately, even if resume() remains pending until a later gesture.
    const pending = (needsInit ? this.init() : (this.initPromise ?? Promise.resolve())).catch(() => undefined);
    const ctx = this.ctx;
    if (ctx && ctx.state !== 'running' && !this.blurred && typeof ctx.resume === 'function') {
      // Call resume() synchronously inside the gesture's activation window.
      await resumeQuietly(ctx);
      if (this.ctx !== ctx) return false;
      // Do not wait for the worklet: a hidden tab must stop running right away.
      if (this.blurred) {
        await this.holdBlurred(ctx);
        return false;
      }
    }
    await pending;
    if (this.ctx !== ctx) return false;
    if (ctx && this.blurred) {
      await this.holdBlurred(ctx);
      return false;
    }
    if (ctx && ctx.state !== 'running') {
      this.markInterrupted();
      return false;
    }
    if (!this.suspendPromise) this.suspendedByBlur = false;
    this.refreshUnlocked();
    if (!this.node) {
      if (!this.blurred && !this.userMusicPaused) {
        if (this.sequencer.state === 'paused') this.resumeMusic();
        else this.startDesiredMusic();
      }
      await this.streamReady;
    }
    return this.ctx === ctx && this.unlocked;
  }

  /** Listen for the first pointer/key/touch gesture and unlock. Returns a detach function. */
  attachUnlockListeners(target: EventTarget = globalThis as unknown as EventTarget): () => void {
    this.gestures?.disarm();
    // Once a target dispatches `pointerdown`, ignore the trailing compatibility `mousedown`
    // and `touchend` so a single click or tap never burns two worklet retries.
    let sawPointerDown = false;
    let armed = false;
    const handler = (ev?: Event): void => {
      if (ev?.type === 'pointerdown') {
        sawPointerDown = true;
      } else if (ev?.type === 'mousedown' && sawPointerDown) {
        return;
      } else if (ev?.type === 'touchend' && sawPointerDown) {
        // Browsers grant touch activation on release, not on `pointerdown`. Resume a context
        // that is still waiting for it, without a second worklet attempt.
        if (this.ctx && this.ctx.state !== 'running') void this.unlock(false).catch(() => undefined);
        return;
      }
      void this.unlock().catch(() => undefined);
    };
    const gestures: GestureListeners = {
      arm: () => {
        if (armed) return;
        armed = true;
        for (const type of UNLOCK_EVENTS) target.addEventListener(type, handler, { capture: true });
      },
      disarm: () => {
        if (!armed) return;
        armed = false;
        for (const type of UNLOCK_EVENTS) target.removeEventListener(type, handler, { capture: true });
      },
    };
    this.gestures = gestures;
    if (this.ctx?.state !== 'running' || (!this.node && this.workletFailures < MAX_WORKLET_FAILURES)) gestures.arm();
    return () => {
      gestures.disarm();
      if (this.gestures === gestures) this.gestures = null;
    };
  }

  /** Wire `visibilitychange` + window `blur`/`focus` to suspend/resume. Returns a detach function. */
  attachLifecycle(win: Window = window, doc: Document = document): () => void {
    const onVisibility = (): void => {
      void (doc.visibilityState === 'hidden' ? this.suspendForBlur() : this.resumeFromBlur());
    };
    const onBlur = (): void => {
      void this.suspendForBlur();
    };
    const onFocus = (): void => {
      if (doc.visibilityState === 'hidden') return;
      if (this.blurred) void this.resumeFromBlur();
      else if (this.ctx && this.ctx.state !== 'running' && !this.resumePromise) {
        void this.unlock(false).catch(() => undefined);
      }
    };
    doc.addEventListener('visibilitychange', onVisibility);
    win.addEventListener('blur', onBlur);
    win.addEventListener('focus', onFocus);
    // A tab opened in the background never fires `visibilitychange` on the way in.
    if (doc.visibilityState === 'hidden') void this.suspendForBlur();
    return () => {
      doc.removeEventListener('visibilitychange', onVisibility);
      win.removeEventListener('blur', onBlur);
      win.removeEventListener('focus', onFocus);
    };
  }

  /** Halt the scheduler, cancel every queued note/SFX, then await `ctx.suspend()`. */
  async suspendForBlur(): Promise<void> {
    if (this.blurred) return this.suspendPromise ?? undefined;
    this.blurred = true;
    if (this.sequencer.state === 'playing') {
      if (this.sequencer.isStreaming) this.pauseStream(true);
      this.sequencer.pause();
    }
    this.outbox.push({ type: 'allNotesOff', scope: 'all', clearQueue: true });
    this.flush();
    const ctx = this.ctx;
    if (ctx && ctx.state !== 'closed') {
      if (this.unlocked || this.interrupted || ctx.state === 'running') {
        this.suspendedByBlur = true;
      }
      await this.suspendContext(ctx);
    }
  }

  private suspendContext(ctx: AudioContext): Promise<void> {
    if (this.suspendPromise) return this.suspendPromise;
    if (typeof ctx.suspend !== 'function') return Promise.resolve();
    const p = Promise.resolve(ctx.suspend())
      .catch(() => undefined)
      .finally(() => {
        if (this.suspendPromise === p) this.suspendPromise = null;
      });
    this.suspendPromise = p;
    return p;
  }

  /** A `resume()` settled after the tab blurred: suspend again, and remember to resume on focus. */
  private async holdBlurred(ctx: AudioContext): Promise<void> {
    this.suspendedByBlur = true;
    while (this.suspendPromise) await this.suspendPromise;
    if (this.blurred && this.ctx === ctx && ctx.state === 'running') await this.suspendContext(ctx);
  }

  /** Overlapping focus and visibility events share one attempt. A new blur supersedes it. */
  resumeFromBlur(): Promise<void> {
    if (!this.blurred) return this.resumePromise ?? Promise.resolve();
    this.blurred = false;
    const p = this.runFocusResume(++this.focusSeq).finally(() => {
      if (this.resumePromise === p) this.resumePromise = null;
    });
    this.resumePromise = p;
    return p;
  }

  private async runFocusResume(seq: number): Promise<void> {
    const ctx = this.ctx;
    const isStale = (): boolean => this.blurred || seq !== this.focusSeq || this.ctx !== ctx;
    while (this.suspendPromise) {
      await this.suspendPromise;
      if (isStale()) return;
    }
    if (ctx && ctx.state !== 'closed' && (this.suspendedByBlur || this.unlocked)) {
      if (typeof ctx.resume === 'function') {
        // Some hosts leave resume() pending until a gesture, so listen for one meanwhile.
        if (ctx.state !== 'running') this.gestures?.arm();
        await resumeQuietly(ctx);
      }
      if (isStale()) return;
      if (ctx.state !== 'running') {
        this.markInterrupted();
        return;
      }
      this.suspendedByBlur = false;
    }
    this.refreshUnlocked();
    if (this.blurred || this.userMusicPaused) return; // re-blurred while resuming or explicitly paused
    this.resumeMusic();
  }

  private handleStateChange(ctx: AudioContext): void {
    if (this.ctx !== ctx) return;
    const state: string = ctx.state;
    if (state === 'running') {
      if (this.blurred) void this.holdBlurred(ctx);
      else this.refreshUnlocked();
      return;
    }
    if (state !== 'closed') {
      if (this.blurred) return;
      // The `suspended` event of a finished blur can arrive while focus is already resuming.
      if (state === 'suspended' && (this.suspendPromise || this.resumePromise)) return;
    }
    this.markInterrupted();
  }

  /** The context cannot run without help: surface the unlock prompt and accept the next gesture. */
  private markInterrupted(): void {
    this.suspendedByBlur = false;
    this.interrupted ||= this.unlocked;
    this.gestures?.arm();
    this.setUnlocked(false);
  }

  async dispose(): Promise<void> {
    this.gestures?.disarm();
    this.gestures = null;
    this.trackLoadSeq++;
    this.abortStreamFetch();
    this.abortBackgroundFetches();
    this.router.reset();
    this.router.setCoopMode(false);
    this.sequencer.stop();
    this.clearStreamState();
    this.stopStream(true, true);
    this.decoded.clear();
    this.classicDecodedUrls.clear();
    this.prefetchedEncoded.clear();
    this.inflightPrefetch.clear();
    this.nextClassicTheme = null;
    this.classicEpoch++;
    this.releaseGraph();
    this.unlocked = false;
    this.blurred = false;
    this.userMusicPaused = false;
    this.deferredFmStart = false;
    this.pauseDucked = false;
    for (const l of this.unlockListeners) l(false);
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) await closeQuietly(ctx);
  }

  // ----- SFX -------------------------------------------------------------------

  /** Route one tick's `SimEvent[]` to SFX. Silently ignored while locked or blurred. */
  handleEvents(events: readonly AudioSimEvent[], wreck?: BossWreckFrame | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.node || !this.unlocked || this.blurred || ctx.state !== 'running') return;
    if (events.length === 0 && !this.router.hasPendingWreck) return;
    const res = this.router.route(events, ctx.currentTime, wreck);
    for (const t of res.triggers) {
      this.outbox.push({ type: 'sfxTrigger', time: 0, sfx: t.sfx, gain: t.gain, pitch: t.pitch, pan: t.pan });
    }
    for (const d of res.ducks) this.duck(d);
    this.flush();
  }

  playUi(cue: UiCueType): void {
    this.handleEvents([{ type: cue }]);
  }

  /** Cancel pending wreck accents and the Core fanfare when aborting/exiting a sortie. */
  clearPendingDelayed(): void {
    this.router.clearPendingDelayed();
  }

  /** Configure 1P/2P proc slot budgeting on the SFX router. */
  setCoopMode(coop: boolean): void {
    this.router.setCoopMode(coop);
  }

  /** Reset sortie-scoped SFX state (cooldowns, proc windows, wreck queue) and apply 1P/2P mode. */
  resetSortieAudio(coop: boolean): void {
    this.router.reset();
    this.router.setCoopMode(coop);
  }

  // ----- Music ----------------------------------------------------------------

  getCurrentTrack(): TrackId | null {
    return this.desiredTrack;
  }

  playMusic(id: TrackId, arrangement: Arrangement = 'full'): void {
    this.desiredTrack = id;
    this.desiredArrangement = arrangement;
    if (!isClassicTrackId(id)) this.evictClassicCache();
    // Warm non-streaming tracks even while locked/blurred so unlock/resume starts synchronously.
    if (
      !this.hasRegisteredTrack(id) &&
      !peekLoadedTrack(id) &&
      !(arrangement === 'full' && this.sequencer.getOggOverride(id))
    ) {
      void loadTrackDef(id).catch(() => undefined);
    }
    this.resumeMusic();
  }

  /** Pause music cleanly (preserving exact FM tick or streaming `.ogg` buffer offset). */
  pauseMusic(): void {
    this.userMusicPaused = true;
    this.deferredFmStart = false;
    if (this.sequencer.state !== 'playing') return;
    if (this.sequencer.isStreaming) this.pauseStream(false);
    this.sequencer.pause();
  }

  /** Resume music cleanly from the saved FM tick or streaming `.ogg` buffer offset. */
  resumeMusic(): void {
    this.userMusicPaused = false;
    const ctx = this.ctx;
    if (this.blurred || !ctx) return;
    if (ctx.state !== 'running') {
      if (this.desiredTrack !== null && this.sequencer.state === 'stopped') {
        this.deferredFmStart = true;
      }
      return;
    }
    this.deferredFmStart = false;
    if (
      this.sequencer.state === 'paused' &&
      !this.restartOnResume &&
      this.sequencer.matches(this.desiredTrack, this.desiredArrangement)
    ) {
      this.sequencer.resume();
      if (this.sequencer.isStreaming) this.resumeStream();
    } else {
      if (this.sequencer.state === 'paused') {
        this.clearStreamState();
        this.sequencer.stop();
      }
      this.startDesiredMusic();
    }
  }

  stopMusic(): void {
    this.desiredTrack = null;
    this.userMusicPaused = false;
    this.deferredFmStart = false;
    this.trackLoadSeq++;
    this.clearStreamState();
    this.sequencer.stop();
    this.refreshUnlocked();
  }

  /** Scale music playback tempo (clamped to `[0.75, 1.25]`) for boss phase escalation. Classic tracks stay locked at `1.0×`. */
  setTempoScale(scale: number): number {
    const clamped = this.sequencer.setTempoScale(scale);
    if (this.stream && this.stream.playbackRate) {
      const targetRate = this.effectiveStreamRate(this.streamTrackId);
      if (this.ctx && targetRate !== this.streamPlaybackRate) {
        this.streamStartOffset = this.computeStreamOffset(this.ctx.currentTime);
        this.streamStartedAt = this.ctx.currentTime;
        this.streamPlaybackRate = targetRate;
      }
      this.stream.playbackRate.value = targetRate;
    }
    return clamped;
  }

  get tempoScale(): number {
    return this.sequencer.tempoScale;
  }

  /** Use a composed `.ogg`/`.m4a` override for `id` instead of the FM sequence (`null` restores FM). */
  setTrackOverride(id: TrackId, override: string | OggTrackOverride | null): void {
    this.sequencer.setOggOverride(id, override);
    if (this.sequencer.currentTrack === id) {
      // Refit is always FM. Its next full arrangement picks up the override.
      if (this.sequencer.matches(id, 'refit')) return;
      if (this.sequencer.state === 'paused') {
        this.replacePausedSource(id);
        return;
      }
      this.clearStreamState();
      this.sequencer.stop();
      this.startDesiredMusic();
    } else if (!this.node && this.desiredTrack === id) {
      // Without a worklet the track had nothing to play until this stream arrived.
      this.startDesiredMusic();
    }
  }

  /** Swap streams in place at the paused offset. Resume restarts when the source kind changed. */
  private replacePausedSource(id: TrackId): void {
    const next = this.sequencer.getOggOverride(id) as OggTrackOverride | null;
    const prev = this.streamOverride;
    if (!next || !prev || !this.streamPaused || this.streamTrackId !== id) {
      this.restartOnResume = this.sequencer.isStreaming || next !== null;
      return;
    }
    // The kept buffer may have come from any candidate, so it survives only while the whole ordered list does.
    const urls = candidateUrls(next);
    const prevUrls = candidateUrls(prev);
    if (urls.length !== prevUrls.length || urls.some((url, i) => url !== prevUrls[i])) this.streamBuffer = null;
    this.streamOverride = next;
    this.restartOnResume = false;
  }

  /** Pre-warm and cache a registered `.ogg` track override's decoded `AudioBuffer` without starting playback. */
  async prewarmTrack(id: TrackId): Promise<boolean> {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return false;
    const override = this.sequencer.getOggOverride(id) as OggTrackOverride | null;
    if (!override) return false;
    try {
      if (this.getCachedOverrideBuffer(override)) return true;
      const buffer = await this.decodeWithFallbacks(ctx, id, override, this.lifetime?.signal);
      return this.ctx === ctx && this.getCachedOverrideBuffer(override) === buffer;
    } catch {
      return false;
    }
  }

  private hasRegisteredTrack(id: TrackId): boolean {
    return Boolean(this.sequencer.getTrack(id) ?? this.sequencer.getStreamTrack(id));
  }

  private handleTrackEnded(endedId: TrackId): void {
    const registered = this.sequencer.getTrack(endedId) ?? this.sequencer.getStreamTrack(endedId);
    const nextTrack = registered ? (registered.thenTrack ?? null) : trackThenTrack(endedId);
    const wasDesired = this.desiredTrack === endedId;
    if (wasDesired) {
      this.desiredTrack = nextTrack;
    }
    if (this.sequencer.isStreaming) {
      this.clearStreamState();
      this.sequencer.stop();
      // Start the successor first so a cached handoff never reports a locked frame.
      this.startDesiredMusic();
      this.updateUnlockedState();
    } else if (wasDesired && nextTrack) {
      this.startDesiredMusic();
    }
  }

  private startDesiredMusic(): void {
    const id = this.desiredTrack;
    const arrangement = this.desiredArrangement;
    if (id && !isClassicTrackId(id)) this.evictClassicCache();
    const ctx = this.ctx;
    if (!id || !ctx || this.blurred || this.userMusicPaused) return;
    if (ctx.state !== 'running') {
      this.deferredFmStart = true;
      return;
    }
    this.deferredFmStart = false;
    this.restartOnResume = false;
    const hasStreamOverride = arrangement === 'full' && Boolean(this.sequencer.getOggOverride(id));
    // Only a registered Classic stream can produce audio without the worklet.
    if (!this.node && !(isClassicTrackId(id) && hasStreamOverride)) {
      this.sequencer.stop();
      this.updateUnlockedState();
      return;
    }
    if (hasStreamOverride) {
      this.trackLoadSeq++;
      // `play()` stops the outgoing stream before it launches this one.
      this.sequencer.play(id, arrangement);
      if (!this.node) this.updateUnlockedState();
      return;
    }
    if (!this.hasRegisteredTrack(id)) {
      const cached = peekLoadedTrack(id);
      if (cached !== undefined) {
        this.sequencer.register(cached);
      } else {
        if (this.sequencer.state !== 'stopped' && !this.sequencer.matches(id, arrangement)) {
          this.clearStreamState();
          this.sequencer.stop();
        }
        const loadSeq = ++this.trackLoadSeq;
        loadTrackDef(id)
          .then((def) => {
            if (!this.hasRegisteredTrack(id)) this.sequencer.register(def);
            if (
              loadSeq !== this.trackLoadSeq ||
              this.desiredTrack !== id ||
              this.desiredArrangement !== arrangement ||
              this.blurred ||
              this.userMusicPaused ||
              !this.ctx ||
              !this.node
            ) {
              return;
            }
            if (this.ctx.state !== 'running') {
              this.deferredFmStart = true;
              return;
            }
            this.deferredFmStart = false;
            this.sequencer.play(id, arrangement);
          })
          .catch((err: unknown) => warn(`[audio] could not start ${id}:`, err));
        return;
      }
    }
    this.trackLoadSeq++;
    this.sequencer.play(id, arrangement);
  }

  private effectiveStreamRate(id: TrackId | null): number {
    return isClassicTrackId(id) ? 1 : this.sequencer.tempoScale;
  }

  private computeStreamOffset(now: number): number {
    const elapsed = Math.max(0, (now - this.streamStartedAt) * this.streamPlaybackRate);
    let pos = this.streamStartOffset + elapsed;
    const dur = this.streamBuffer?.duration ?? 0;
    if (this.streamLoop) {
      const loopStart = Math.max(0, this.streamLoopStart);
      const loopEnd = this.streamLoopEnd > loopStart ? this.streamLoopEnd : dur;
      const loopLen = loopEnd - loopStart;
      if (loopLen > 0 && pos >= loopEnd) {
        pos = loopStart + ((pos - loopStart) % loopLen);
      }
    } else if (dur > 0) {
      pos = Math.min(pos, dur);
    }
    return Number.isFinite(pos) ? Math.max(0, pos) : 0;
  }

  private abortStreamFetch(): void {
    const ctrl = this.streamFetchController;
    this.streamFetchController = null;
    if (ctrl) ctrl.abort();
  }

  private abortBackgroundFetches(): void {
    for (const ctrl of this.backgroundFetchControllers) ctrl.abort();
    this.backgroundFetchControllers.clear();
  }

  private clearStreamState(): void {
    this.abortStreamFetch();
    this.restartOnResume = false;
    this.streamReady = null;
    this.streamTrackId = null;
    this.streamOverride = null;
    this.streamBuffer = null;
    this.streamStartedAt = 0;
    this.streamStartOffset = 0;
    this.streamPlaybackRate = 1;
    this.streamLoop = true;
    this.streamLoopStart = 0;
    this.streamLoopEnd = 0;
    this.streamPaused = false;
    this.streamPausedOffset = 0;
  }

  private pauseStream(immediate: boolean): void {
    if (this.stream && this.ctx) {
      this.streamPausedOffset = this.computeStreamOffset(this.ctx.currentTime);
    }
    this.streamPaused = true;
    this.stopStream(true, immediate);
  }

  private resumeStream(): void {
    if (!this.streamPaused) return;
    const id = this.streamTrackId;
    const override = this.streamOverride;
    const offset = this.streamPausedOffset;
    const ctx = this.ctx;
    if (!ctx || !this.musicBus || this.blurred || this.userMusicPaused || ctx.state !== 'running') return;
    this.streamPaused = false;
    if (!id || !override) return;
    this.streamReady = this.startStream(id, override, offset);
  }

  private getCachedBuffer(url: string): AudioBuffer | undefined {
    const existing = this.decoded.get(url);
    if (existing !== undefined) {
      // Refresh recency for LRU eviction.
      this.decoded.delete(url);
      this.decoded.set(url, existing);
    }
    return existing;
  }

  // Preserve LRU order within each priority, including when a stale decode finishes last.
  private cachePriority(url: string): number {
    if (!this.options.prewarmClassic && this.maxDecodedBytes === Infinity) return 0;
    if (matchesUrl(this.streamOverride, url)) return 3;
    if (!this.options.prewarmClassic) return 0;
    if (this.nextClassicTheme && matchesUrl(this.sequencer.getOggOverride('bgm_classic_clear'), url)) return 2;
    if (this.nextClassicTheme && matchesUrl(this.sequencer.getOggOverride(this.nextClassicTheme), url)) return 1;
    return 0;
  }

  private deleteDecodedUrl(url: string): void {
    this.decoded.delete(url);
    this.classicDecodedUrls.delete(url);
  }

  private putCachedBuffer(url: string, buffer: AudioBuffer, isClassic: boolean): void {
    if (decodedBytes(buffer) > this.maxDecodedBytes) return;
    this.decoded.delete(url);
    this.decoded.set(url, buffer);
    if (isClassic) this.classicDecodedUrls.add(url);
    let bytes = this.decodedCacheBytes;
    if (this.decoded.size <= this.maxDecodedCache && bytes <= this.maxDecodedBytes) return;
    const oldestFirst = [...this.decoded].sort(([a], [b]) => this.cachePriority(a) - this.cachePriority(b));
    // Plan the eviction first. A prewarm that cannot fit alongside playback should
    // leave the previously warm buffers intact.
    let count = 0;
    for (const [key, victim] of oldestFirst) {
      if (this.decoded.size - count <= this.maxDecodedCache && bytes <= this.maxDecodedBytes) break;
      if (key === url) {
        this.deleteDecodedUrl(url);
        return;
      }
      bytes -= decodedBytes(victim);
      count++;
    }
    for (const [key] of oldestFirst.slice(0, count)) this.deleteDecodedUrl(key);
  }

  private evictClassicCache(): void {
    this.nextClassicTheme = null;
    this.classicEpoch++;
    this.abortBackgroundFetches();
    this.prefetchedEncoded.clear();
    this.inflightPrefetch.clear();
    for (const url of [...this.classicDecodedUrls]) {
      this.deleteDecodedUrl(url);
    }
  }

  private warmClassicTransition(id: TrackId): void {
    if (!this.options.prewarmClassic) return;
    if (id !== 'bgm_classic_clear') this.nextClassicTheme = NEXT_CLASSIC_THEME[id] ?? null;
    // Release stale Classic stage/clear buffers before returning on Victory/Game Over or allocating the next stage.
    for (const url of [...this.decoded.keys()]) {
      if (this.cachePriority(url) === 0) this.deleteDecodedUrl(url);
    }
    if (!this.nextClassicTheme) {
      this.classicEpoch++;
      this.abortBackgroundFetches();
      return;
    }
    const epoch = this.classicEpoch;
    if (id !== 'bgm_classic_clear') void this.prewarmClassicBackground('bgm_classic_clear', epoch);
    void this.prewarmClassicBackground(this.nextClassicTheme, epoch);
    void this.prefetchClassicEndings(epoch);
  }

  private async prewarmClassicBackground(id: TrackId, epoch: number): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed' || epoch !== this.classicEpoch) return;
    const override = this.sequencer.getOggOverride(id) as OggTrackOverride | null;
    if (!override || this.getCachedOverrideBuffer(override)) return;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (ctrl) this.backgroundFetchControllers.add(ctrl);
    try {
      await this.decodeWithFallbacks(ctx, id, override, ctrl?.signal, epoch);
    } catch {
      // Background prewarm failures stay silent; playback falls back on demand.
    } finally {
      if (ctrl) this.backgroundFetchControllers.delete(ctrl);
    }
  }

  private async prefetchClassicEndings(epoch: number): Promise<void> {
    const isActive = (): boolean => epoch === this.classicEpoch && this.ctx !== null && this.ctx.state !== 'closed';
    for (const endingId of CLASSIC_ENDING_TRACKS) {
      if (!isActive()) return;
      const override = this.sequencer.getOggOverride(endingId) as OggTrackOverride | null;
      if (!override || this.getCachedOverrideBuffer(override)) continue;
      const candidates = candidateUrls(override);
      if (candidates.some((u) => this.prefetchedEncoded.has(u))) continue;
      for (const candidateUrl of candidates) {
        if (!isActive()) return;
        const bytes = await this.prefetchEncodedCandidate(candidateUrl, epoch);
        if (bytes) break;
      }
    }
  }

  private prefetchEncodedCandidate(candidateUrl: string, epoch: number): Promise<ArrayBuffer | null> {
    const existing = this.prefetchedEncoded.get(candidateUrl);
    if (existing) return Promise.resolve(existing);
    const inflight = this.inflightPrefetch.get(candidateUrl);
    if (inflight) return inflight;
    if (typeof fetch !== 'function') return Promise.resolve(null);
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (ctrl) this.backgroundFetchControllers.add(ctrl);
    const p = (async (): Promise<ArrayBuffer | null> => {
      try {
        const bytes = await this.fetchArrayBufferWithTimeout(candidateUrl, ctrl?.signal);
        if (epoch === this.classicEpoch && this.ctx && this.ctx.state !== 'closed') {
          this.prefetchedEncoded.set(candidateUrl, bytes);
          return bytes;
        }
        return null;
      } catch {
        return null;
      } finally {
        if (ctrl) this.backgroundFetchControllers.delete(ctrl);
      }
    })();
    this.inflightPrefetch.set(candidateUrl, p);
    void p.finally(() => {
      if (this.inflightPrefetch.get(candidateUrl) === p) this.inflightPrefetch.delete(candidateUrl);
    });
    return p;
  }

  private fetchArrayBufferWithTimeout(url: string, callerSignal?: AbortSignal): Promise<ArrayBuffer> {
    if (typeof fetch !== 'function') {
      return Promise.reject(new Error('fetch unavailable'));
    }
    const fetchCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (callerSignal?.aborted) return Promise.reject(abortError());
    const onCallerAbort = (): void => {
      fetchCtrl?.abort();
    };
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
    return new Promise<ArrayBuffer>((resolve, reject) => {
      let settled = false;
      const cleanup = (): void => {
        clearTimeout(timeoutId);
        callerSignal?.removeEventListener('abort', onCallerAbort);
      };
      const finishResolve = (bytes: ArrayBuffer): void => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(bytes);
      };
      const finishReject = (err: unknown): void => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };
      const timeoutId = setTimeout(() => {
        fetchCtrl?.abort();
        finishReject(new Error(`Stream fetch timed out after ${STREAM_FETCH_TIMEOUT_MS}ms: ${url}`));
      }, STREAM_FETCH_TIMEOUT_MS);
      try {
        const req = fetchCtrl ? fetch(url, { signal: fetchCtrl.signal }) : fetch(url);
        req.then((res) => {
          if (!res.ok) {
            finishReject(new Error(`HTTP ${res.status}`));
            return;
          }
          res.arrayBuffer().then(finishResolve, finishReject);
        }).catch(finishReject);
      } catch (err) {
        finishReject(err);
      }
    });
  }

  private getCachedOverrideBuffer(override: OggTrackOverride): AudioBuffer | undefined {
    const candidates = candidateUrls(override);
    for (const url of candidates) {
      const cached = this.getCachedBuffer(url);
      if (cached) return cached;
    }
    return undefined;
  }

  private decodeCandidate(
    ctx: AudioContext,
    id: TrackId,
    candidateUrl: string,
    callerSignal?: AbortSignal,
    expectedClassicEpoch?: number,
  ): Promise<AudioBuffer> {
    if (callerSignal?.aborted) return Promise.reject(abortError());
    const cached = this.getCachedBuffer(candidateUrl);
    if (cached) return Promise.resolve(cached);
    const isClassic = isClassicTrackId(id);
    const epoch = expectedClassicEpoch ?? (isClassic ? this.classicEpoch : undefined);
    let entry = this.inflightDecode.get(candidateUrl);
    if (entry && entry.ctx === ctx) {
      entry.epoch = epoch;
    } else {
      if (!this.prefetchedEncoded.has(candidateUrl) && !this.inflightPrefetch.has(candidateUrl) && typeof fetch !== 'function') {
        return Promise.reject(new Error('fetch unavailable'));
      }
      entry = this.beginDecode(ctx, candidateUrl, isClassic, epoch);
    }
    return this.joinDecode(candidateUrl, entry, callerSignal);
  }

  /** Wait on a shared decode. The last caller to abort cancels the fetch, but not a running decode. */
  private joinDecode(url: string, entry: InflightDecode, callerSignal?: AbortSignal): Promise<AudioBuffer> {
    return new Promise<AudioBuffer>((resolve, reject) => {
      const onAbort = (): void => {
        if (!entry.waiters.delete(waiter)) return;
        if (entry.waiters.size === 0 && !entry.owned) {
          if (this.inflightDecode.get(url) === entry) this.inflightDecode.delete(url);
          entry.ctrl?.abort();
        }
        reject(abortError());
      };
      const waiter: DecodeWaiter = {
        resolve: (buffer) => {
          callerSignal?.removeEventListener('abort', onAbort);
          resolve(buffer);
        },
        reject: (err) => {
          callerSignal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      };
      entry.waiters.add(waiter);
      callerSignal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private beginDecode(ctx: AudioContext, url: string, isClassic: boolean, epoch: number | undefined): InflightDecode {
    let settled = false;
    const entry: InflightDecode = {
      ctx,
      epoch,
      ctrl: typeof AbortController !== 'undefined' ? new AbortController() : null,
      waiters: new Set(),
      owned: false,
      settle: (buffer, err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        if (this.inflightDecode.get(url) === entry) this.inflightDecode.delete(url);
        if (buffer && this.ctx === ctx && (entry.epoch === undefined || entry.epoch === this.classicEpoch)) {
          this.putCachedBuffer(url, buffer, isClassic);
        }
        const waiters = [...entry.waiters];
        entry.waiters.clear();
        for (const waiter of waiters) {
          if (buffer) waiter.resolve(buffer);
          else waiter.reject(err);
        }
      },
    };
    // One deadline covers the fetch and the decode: a wedged codec must still reach the FM fallback.
    const timeoutId = setTimeout(() => {
      entry.ctrl?.abort();
      entry.settle(null, new Error(`Stream load timed out after ${STREAM_FETCH_TIMEOUT_MS}ms: ${url}`));
    }, STREAM_FETCH_TIMEOUT_MS);
    this.inflightDecode.set(url, entry);
    this.fetchAndDecode(url, entry).then(entry.settle, (err: unknown) => entry.settle(null, err));
    return entry;
  }

  private async fetchAndDecode(url: string, entry: InflightDecode): Promise<AudioBuffer> {
    let bytes = this.prefetchedEncoded.get(url);
    const pendingPrefetch = bytes ? undefined : this.inflightPrefetch.get(url);
    if (pendingPrefetch) {
      bytes = (await pendingPrefetch) ?? undefined;
      if (entry.ctrl?.signal.aborted) throw abortError();
    }
    const rawBytes = bytes ? bytes.slice(0) : await this.fetchArrayBufferWithTimeout(url, entry.ctrl?.signal);
    if (this.ctx !== entry.ctx) throw abortError();
    // An abort can lose the race with a finished download. Publish these bytes again unless
    // a newer load has replaced them.
    const current = this.inflightDecode.get(url);
    if (current && current !== entry) throw abortError();
    if (entry.waiters.size === 0 && entry.epoch !== undefined && entry.epoch !== this.classicEpoch) throw abortError();
    this.inflightDecode.set(url, entry);
    entry.owned = true;
    return entry.ctx.decodeAudioData(rawBytes);
  }

  private async decodeWithFallbacks(
    ctx: AudioContext,
    id: TrackId,
    override: OggTrackOverride,
    callerSignal?: AbortSignal,
    expectedClassicEpoch?: number,
  ): Promise<AudioBuffer> {
    const candidates = candidateUrls(override);
    let lastErr: unknown = new Error('No stream URL candidates');
    for (const candidateUrl of candidates) {
      if (callerSignal?.aborted || this.ctx !== ctx) throw abortError();
      try {
        return await this.decodeCandidate(ctx, id, candidateUrl, callerSignal, expectedClassicEpoch);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  private launchStreamBuffer(
    ctx: AudioContext,
    bus: GainNode,
    id: TrackId,
    override: OggTrackOverride,
    buffer: AudioBuffer,
    token: number,
    offsetSec: number,
  ): void {
    this.stopStream(false);
    const trackDef = this.sequencer.getTrack(id) ?? this.sequencer.getStreamTrack(id);
    const loop = override.loop ?? (trackDef ? trackDef.loopMode !== 'once' : trackLoopMode(id) !== 'once');
    const dur = Number.isFinite(buffer.duration) && buffer.duration > 0 ? buffer.duration : 0;
    const finiteSec = (sec: number | undefined): number =>
      sec !== undefined && Number.isFinite(sec) ? Math.min(Math.max(0, sec), dur || Infinity) : 0;
    let loopStart = finiteSec(override.loopStartSec);
    if (dur > 0 && loopStart >= dur) loopStart = 0;
    let loopEnd = finiteSec(override.loopEndSec);
    // Web Audio ignores loopStart unless loopEnd is past it.
    if (loopEnd <= loopStart) loopEnd = loopStart > 0 ? dur : 0;
    let startOffset = Number.isFinite(offsetSec) ? Math.max(0, offsetSec) : 0;
    if (loop) {
      const effectiveLoopEnd = loopEnd > loopStart ? loopEnd : dur;
      const loopLen = effectiveLoopEnd - loopStart;
      if (loopLen > 0 && startOffset >= effectiveLoopEnd) {
        startOffset = loopStart + ((startOffset - loopStart) % loopLen);
      }
    } else if (dur > 0 && startOffset >= dur) {
      this.clearStreamState();
      override.onended?.();
      if (token === this.streamToken) this.handleTrackEnded(id);
      return;
    }

    const rate = this.effectiveStreamRate(id);
    const targetGain = clampStreamGain(override.gain);
    const streamGain = ctx.createGain();
    if (startOffset > 0) {
      const g = streamGain.gain;
      const now = ctx.currentTime;
      if (typeof g.setValueAtTime === 'function' && typeof g.linearRampToValueAtTime === 'function') {
        g.value = 0;
        g.setValueAtTime(0, now);
        g.linearRampToValueAtTime(targetGain, now + STREAM_RESUME_FADE_S);
      } else {
        g.value = targetGain;
      }
    } else {
      streamGain.gain.value = targetGain;
    }
    streamGain.connect(bus);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    src.loopStart = loopStart;
    src.loopEnd = loopEnd;
    if (src.playbackRate) src.playbackRate.value = rate;
    src.connect(streamGain);
    src.onended = (): void => {
      try {
        src.disconnect();
      } catch {
        // already disconnected
      }
      try {
        streamGain.disconnect();
      } catch {
        // already disconnected
      }
      if (this.stream !== src) return;
      this.stream = null;
      this.streamGain = null;
      if (token !== this.streamToken) return;
      this.clearStreamState();
      override.onended?.();
      // `onended` may have started or stopped music itself.
      if (!loop && token === this.streamToken) this.handleTrackEnded(id);
    };
    if (startOffset > 0) src.start(0, startOffset);
    else src.start();
    this.stream = src;
    this.streamGain = streamGain;
    this.streamTrackId = id;
    this.streamOverride = override;
    this.streamBuffer = buffer;
    this.streamStartedAt = ctx.currentTime;
    this.streamStartOffset = startOffset;
    this.streamPlaybackRate = rate;
    this.streamLoop = loop;
    this.streamLoopStart = loopStart;
    this.streamLoopEnd = loopEnd;
    this.streamPaused = false;
    this.streamPausedOffset = startOffset;
    this.warmClassicTransition(id);
    this.refreshUnlocked();
  }

  private async startStream(id: TrackId, override: OggTrackOverride, offsetSec = 0): Promise<void> {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus || ctx.state !== 'running') {
      if (this.sequencer.state === 'playing' && this.sequencer.isStreaming && this.sequencer.currentTrack === id) {
        this.streamTrackId = id;
        this.streamOverride = override;
        this.streamPaused = true;
        this.streamPausedOffset = offsetSec;
        this.sequencer.pause();
      }
      return;
    }
    this.abortStreamFetch();
    const retained = this.streamTrackId === id && this.streamOverride === override ? this.streamBuffer : null;
    this.streamTrackId = id;
    this.streamOverride = override;
    this.streamPaused = false;
    this.streamPausedOffset = offsetSec;
    const token = ++this.streamToken;
    const fetchCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    this.streamFetchController = fetchCtrl;

    try {
      // Keep cache hits synchronous, including instant resume from pause.
      const buffer =
        this.getCachedOverrideBuffer(override) ??
        retained ??
        (await this.decodeWithFallbacks(ctx, id, override, fetchCtrl?.signal));
      if (this.streamFetchController === fetchCtrl) this.streamFetchController = null;
      if (token !== this.streamToken || this.ctx !== ctx || this.desiredTrack !== id) {
        return;
      }
      if (this.blurred || this.streamPaused || this.userMusicPaused || ctx.state !== 'running') {
        // Keep stream + sequencer paused so resuming `ctx` does not wedge the sequencer in `'playing'`.
        this.streamTrackId = id;
        this.streamOverride = override;
        this.streamBuffer = buffer;
        this.streamPaused = true;
        this.streamPausedOffset = offsetSec;
        if (this.sequencer.state === 'playing' && this.sequencer.isStreaming) {
          this.sequencer.pause();
        }
        return;
      }
      this.launchStreamBuffer(ctx, bus, id, override, buffer, token, offsetSec);
    } catch (err) {
      if (this.streamFetchController === fetchCtrl) this.streamFetchController = null;
      if (token !== this.streamToken || this.ctx !== ctx || this.desiredTrack !== id) return;
      warn(`[audio] .ogg override for ${id} failed, falling back to FM:`, err);
      this.clearStreamState();
      this.sequencer.setOggOverride(id, null);
      // The FM version still replaces the previous stage, so release that stage's PCM.
      this.warmClassicTransition(id);
      if (this.desiredTrack === id && !this.blurred && !this.userMusicPaused) {
        this.sequencer.stop();
        this.startDesiredMusic();
      }
    }
  }

  private stopStream(invalidate = true, immediate = false): void {
    if (invalidate) {
      this.streamToken++;
      this.abortStreamFetch();
    }
    const src = this.stream;
    const gainNode = this.streamGain;
    this.stream = null;
    this.streamGain = null;
    if (!src) {
      try {
        gainNode?.disconnect();
      } catch {
        // already disconnected
      }
      return;
    }
    const ctx = this.ctx;
    if (!immediate && ctx && ctx.state === 'running' && gainNode) {
      const now = ctx.currentTime;
      const g = gainNode.gain;
      if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(now);
      if (typeof g.setValueAtTime === 'function') g.setValueAtTime(g.value, now);
      if (typeof g.linearRampToValueAtTime === 'function') {
        g.linearRampToValueAtTime(0, now + STREAM_FADE_S);
      } else if (typeof g.setTargetAtTime === 'function') {
        g.setTargetAtTime(0, now, STREAM_FADE_S / 3);
      } else {
        g.value = 0;
      }
      src.onended = (): void => {
        try {
          src.disconnect();
        } catch {
          // already disconnected
        }
        try {
          gainNode.disconnect();
        } catch {
          // already disconnected
        }
      };
      try {
        src.stop(now + STREAM_FADE_S);
      } catch {
        // already stopped
      }
      return;
    }
    src.onended = null;
    try {
      src.stop();
    } catch {
      // already stopped
    }
    try {
      src.disconnect();
    } catch {
      // already disconnected
    }
    try {
      gainNode?.disconnect();
    } catch {
      // already disconnected
    }
  }

  // ----- Mix ------------------------------------------------------------------

  getVolumes(): AudioVolumes {
    return { ...this.volumes };
  }

  setVolumes(v: Partial<AudioVolumes>): void {
    this.volumes = {
      master: v.master !== undefined ? clamp01(v.master) : this.volumes.master,
      music: v.music !== undefined ? clamp01(v.music) : this.volumes.music,
      sfx: v.sfx !== undefined ? clamp01(v.sfx) : this.volumes.sfx,
      muted: v.muted ?? this.volumes.muted,
    };
    this.applyVolumes(false);
  }

  setMuted(muted: boolean): void {
    this.setVolumes({ muted });
  }

  /** Game pause keeps the score running quietly. Transport pauseMusic() still freezes the playhead. */
  setPauseDucked(paused: boolean): void {
    if (this.pauseDucked === paused) return;
    this.pauseDucked = paused;
    const ctx = this.ctx;
    if (ctx && this.musicBus) {
      const g = this.musicBus.gain;
      const level = this.musicLevel();
      if (ctx.state !== 'running' || typeof g.setTargetAtTime !== 'function') {
        if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(ctx.currentTime);
        g.value = level;
      } else {
        g.setTargetAtTime(level, ctx.currentTime, paused ? 0.06 : 0.09);
      }
    }
  }

  private musicLevel(): number {
    return this.volumes.music * (this.pauseDucked ? dbToGain(-8) : 1);
  }

  private applyVolumes(immediate: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.musicBus || !this.sfxBus) return;
    const now = ctx.currentTime;
    const applyImmediate = immediate || ctx.state !== 'running';
    const set = (p: AudioParam, v: number): void => {
      if (applyImmediate || typeof p.setTargetAtTime !== 'function') {
        if (typeof p.cancelScheduledValues === 'function') p.cancelScheduledValues(now);
        p.value = v;
      } else {
        p.setTargetAtTime(v, now, 0.02);
      }
    };
    set(this.master.gain, this.volumes.muted ? 0 : this.volumes.master);
    set(this.musicBus.gain, this.musicLevel());
    set(this.sfxBus.gain, this.volumes.sfx);
  }

  /** Music duck: the deepest active duck wins; the longest hold wins. */
  private duck(d: DuckSpec): void {
    const ctx = this.ctx;
    const g = this.duckGain?.gain;
    if (!ctx || !g) return;
    const now = ctx.currentTime;
    const active = now < this.duckUntil;
    const depth = active ? Math.min(this.duckDepthDb, d.db) : d.db;
    const until = Math.max(active ? this.duckUntil : 0, now + d.hold);
    g.cancelScheduledValues(now);
    g.setTargetAtTime(dbToGain(depth), now, 0.015);
    g.setTargetAtTime(1, until, 0.25);
    this.duckDepthDb = depth;
    this.duckUntil = until;
  }

  // ----- Plumbing -------------------------------------------------------------

  private setUnlocked(value: boolean): void {
    if (this.unlocked === value) return;
    this.unlocked = value;
    for (const l of [...this.unlockListeners]) {
      if (this.unlocked !== value) return; // a listener changed it and everyone has heard the newer value
      l(value);
    }
  }

  /** Recompute and publish readiness only. Never starts, stops or resumes playback. */
  private updateUnlockedState(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.blurred) return;
    this.interrupted = false;
    // A decoded Classic source can play independently, but keep gestures for FM/SFX retries.
    const ready = !!this.node || (!!this.streamBuffer && this.streamTrackId === this.desiredTrack &&
      isClassicTrackId(this.streamTrackId) && (!!this.stream || this.streamPaused));
    if (this.node || this.workletFailures >= MAX_WORKLET_FAILURES) this.gestures?.disarm();
    this.setUnlocked(ready);
  }

  /** Publish readiness, then reconcile playback with the desired track. */
  private refreshUnlocked(): void {
    const wasUnlocked = this.unlocked;
    this.updateUnlockedState();
    if (this.ctx?.state !== 'running' || this.blurred) return;
    if (!wasUnlocked && this.unlocked && this.node && !this.userMusicPaused) this.resumeMusic();
    if (!this.blurred && !this.suspendedByBlur && !this.userMusicPaused) {
      const needsResume =
        this.sequencer.state === 'paused' ||
        (this.desiredTrack !== null &&
          this.sequencer.state === 'playing' &&
          !this.sequencer.matches(this.desiredTrack, this.desiredArrangement));
      const needsDeferredStart =
        this.deferredFmStart &&
        this.desiredTrack !== null &&
        this.sequencer.state === 'stopped' &&
        (Boolean(this.node) ||
          (this.desiredArrangement === 'full' &&
            isClassicTrackId(this.desiredTrack) &&
            Boolean(this.sequencer.getOggOverride(this.desiredTrack))));
      if (needsResume || needsDeferredStart) {
        this.deferredFmStart = false;
        this.resumeMusic();
      }
    }
  }

  private flush(): void {
    if (this.outbox.length === 0) return;
    const node = this.node;
    if (!node) {
      this.outbox.length = 0;
      return;
    }
    const msg: WorkletInMessage =
      this.outbox.length === 1
        ? (this.outbox[0] as WorkletInMessage)
        : { type: 'batch', messages: this.outbox.slice() };
    this.outbox.length = 0;
    node.port.postMessage(msg);
  }
}
