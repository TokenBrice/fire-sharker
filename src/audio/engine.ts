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
import { Sequencer, type SequencerOptions, type SequencerSink, type SequencerTimers } from './sequencer';
import { SfxRouter } from './sfx';
import { BGM_HANGAR } from './tracks/hangar';
import { BGM_BOSS1, BGM_SECTOR1 } from './tracks/sector1';
import {
  FM_PROCESSOR_NAME,
  type AudioSimEvent,
  type DuckSpec,
  type SfxId,
  type TrackId,
  type UiCueType,
  type WorkletInMessage,
} from './types';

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
  /** Sequencer timers (`null` = manual ticks). */
  readonly sequencerTimers?: SequencerTimers | null;
  readonly volumes?: Partial<AudioVolumes>;
}

export const DEFAULT_VOLUMES: AudioVolumes = { master: 0.8, music: 0.7, sfx: 0.9, muted: false };

const UNLOCK_EVENTS = ['pointerdown', 'mousedown', 'keydown', 'touchend'] as const;

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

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
  private initPromise: Promise<void> | null = null;
  private readonly outbox: WorkletInMessage[] = [];
  private unlocked = false;
  private blurred = false;
  private readonly unlockListeners = new Set<(unlocked: boolean) => void>();
  private detachGestures: (() => void) | null = null;
  private volumes: AudioVolumes;
  private desiredTrack: TrackId | null = null;
  private duckDepthDb = 0;
  private duckUntil = 0;
  private stream: AudioBufferSourceNode | null = null;
  private streamToken = 0;
  private readonly decoded = new Map<string, AudioBuffer>();

  constructor(options: AudioEngineOptions = {}) {
    this.options = options;
    this.volumes = { ...DEFAULT_VOLUMES, ...options.volumes };
    const sink: SequencerSink = {
      noteOn: (channel, patch, note, velocity, pan, time) => {
        this.outbox.push({ type: 'noteOn', time, channel, patch, note, velocity, pan });
      },
      noteOff: (channel, time) => {
        this.outbox.push({ type: 'noteOff', time, channel });
      },
      cancelAll: () => {
        this.outbox.push({ type: 'allNotesOff', scope: 'music', clearQueue: true });
      },
      flush: () => this.flush(),
      playStream: (id, url) => {
        void this.startStream(id, url);
      },
      stopStream: () => this.stopStream(),
    };
    const seqOptions: SequencerOptions =
      options.sequencerTimers === undefined ? {} : { timers: options.sequencerTimers };
    this.sequencer = new Sequencer(sink, () => this.ctx?.currentTime ?? 0, seqOptions);
    this.sequencer.register(BGM_SECTOR1);
    this.sequencer.register(BGM_BOSS1);
    this.sequencer.register(BGM_HANGAR);
  }

  // ----- Lifecycle ----------------------------------------------------------

  /** True once the AudioContext has run after a user gesture (stays true across blur suspends). */
  get isUnlocked(): boolean {
    return this.unlocked;
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Subscribe to unlock-state changes; called immediately with the current value. */
  onUnlockChange(listener: (unlocked: boolean) => void): () => void {
    this.unlockListeners.add(listener);
    listener(this.unlocked);
    return () => this.unlockListeners.delete(listener);
  }

  /** Create the context + graph and load the worklet. Idempotent. */
  init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    if (!this.options.createContext && typeof AudioContext === 'undefined') {
      return Promise.resolve();
    }
    // Create the context synchronously so a gesture handler can `resume()` it immediately.
    const ctx = this.options.createContext
      ? this.options.createContext()
      : new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    ctx.addEventListener('statechange', () => this.refreshUnlocked());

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

    this.initPromise = (async () => {
      const url = this.options.workletUrl ?? (await import('./fmWorklet?worker&url')).default;
      if (this.ctx !== ctx) return;
      await ctx.audioWorklet.addModule(url);
      if (this.ctx !== ctx) return;
      const node = new AudioWorkletNode(ctx, FM_PROCESSOR_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 2,
        outputChannelCount: [2, 2],
      });
      node.connect(musicBus, 0);
      node.connect(sfxBus, 1);
      this.node = node;
      node.port.postMessage({ type: 'setMix', music: 1, sfx: 1 } satisfies WorkletInMessage);
      this.refreshUnlocked();
      this.startDesiredMusic();
    })();
    return this.initPromise;
  }

  /** Resume the context from a user gesture. Resolves with the unlock state. */
  async unlock(): Promise<boolean> {
    const pending = this.init();
    const ctx = this.ctx;
    if (ctx && ctx.state !== 'running' && !this.blurred) {
      // Call resume() synchronously inside the gesture's activation window.
      await ctx.resume().catch(() => undefined);
    }
    await pending.catch(() => undefined);
    if (this.ctx !== ctx) return false;
    this.refreshUnlocked();
    return this.unlocked;
  }

  /** Listen for the first pointer/key/touch gesture and unlock. Returns a detach function. */
  attachUnlockListeners(target: EventTarget = globalThis as unknown as EventTarget): () => void {
    this.detachGestures?.();
    const handler = (): void => {
      void this.unlock().catch(() => undefined);
    };
    for (const type of UNLOCK_EVENTS) target.addEventListener(type, handler, { capture: true });
    const detach = (): void => {
      for (const type of UNLOCK_EVENTS) target.removeEventListener(type, handler, { capture: true });
      if (this.detachGestures === detach) this.detachGestures = null;
    };
    this.detachGestures = detach;
    if (this.unlocked) detach();
    return detach;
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
      if (doc.visibilityState !== 'hidden') void this.resumeFromBlur();
    };
    doc.addEventListener('visibilitychange', onVisibility);
    win.addEventListener('blur', onBlur);
    win.addEventListener('focus', onFocus);
    return () => {
      doc.removeEventListener('visibilitychange', onVisibility);
      win.removeEventListener('blur', onBlur);
      win.removeEventListener('focus', onFocus);
    };
  }

  /** Halt the scheduler, cancel every queued note/SFX, then await `ctx.suspend()`. */
  async suspendForBlur(): Promise<void> {
    if (this.blurred) return;
    this.blurred = true;
    this.sequencer.pause();
    this.outbox.push({ type: 'allNotesOff', scope: 'all', clearQueue: true });
    this.flush();
    const ctx = this.ctx;
    if (ctx && ctx.state === 'running') await ctx.suspend().catch(() => undefined);
  }

  async resumeFromBlur(): Promise<void> {
    if (!this.blurred) return;
    this.blurred = false;
    const ctx = this.ctx;
    if (ctx && this.unlocked && ctx.state !== 'running') await ctx.resume().catch(() => undefined);
    if (this.blurred) return; // re-blurred while resuming
    if (this.sequencer.state === 'paused') this.sequencer.resume();
    else this.startDesiredMusic();
  }

  async dispose(): Promise<void> {
    this.detachGestures?.();
    this.sequencer.stop();
    this.stopStream();
    this.node?.disconnect();
    this.node = null;
    this.initPromise = null;
    this.unlocked = false;
    this.blurred = false;
    this.duckDepthDb = 0;
    this.duckUntil = 0;
    for (const l of this.unlockListeners) l(false);
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') await ctx.close().catch(() => undefined);
  }

  // ----- SFX -------------------------------------------------------------------

  /** Route one tick's `SimEvent[]` to SFX. Silently ignored while locked or blurred. */
  handleEvents(events: readonly AudioSimEvent[]): void {
    const ctx = this.ctx;
    if (!ctx || !this.node || !this.unlocked || this.blurred || ctx.state !== 'running') return;
    if (events.length === 0) return;
    const res = this.router.route(events, ctx.currentTime);
    for (const t of res.triggers) {
      // v0.2 ids (`SfxIdV2`) are plain SFX_BANK keys in the worklet; the message type predates them.
      this.outbox.push({ type: 'sfxTrigger', time: 0, sfx: t.sfx as SfxId, gain: t.gain, pitch: t.pitch, pan: t.pan });
    }
    for (const d of res.ducks) this.duck(d);
    this.flush();
  }

  playUi(cue: UiCueType): void {
    this.handleEvents([{ type: cue }]);
  }

  // ----- Music ----------------------------------------------------------------

  playMusic(id: TrackId): void {
    this.desiredTrack = id;
    this.startDesiredMusic();
  }

  stopMusic(): void {
    this.desiredTrack = null;
    this.sequencer.stop();
  }

  /** Use a composed `.ogg` loop for `id` instead of the FM sequence (`null` restores FM). */
  setTrackOverride(id: TrackId, url: string | null): void {
    this.sequencer.setOggOverride(id, url);
    if (this.sequencer.currentTrack === id) {
      this.sequencer.stop();
      this.startDesiredMusic();
    }
  }

  private startDesiredMusic(): void {
    const id = this.desiredTrack;
    const ctx = this.ctx;
    if (!id || !ctx || !this.node || !this.unlocked || this.blurred || ctx.state !== 'running') return;
    if (this.sequencer.currentTrack === id && this.sequencer.state === 'playing') return;
    this.sequencer.play(id);
  }

  private async startStream(id: TrackId, url: string): Promise<void> {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus) return;
    const token = ++this.streamToken;
    try {
      let buffer = this.decoded.get(url);
      if (!buffer) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        buffer = await ctx.decodeAudioData(await res.arrayBuffer());
        this.decoded.set(url, buffer);
      }
      if (token !== this.streamToken || this.ctx !== ctx) return;
      this.stopStream(false);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(bus);
      src.start();
      this.stream = src;
    } catch (err) {
      if (token !== this.streamToken) return;
      console.warn(`[audio] .ogg override for ${id} failed, falling back to FM:`, err);
      this.sequencer.setOggOverride(id, null);
      if (this.desiredTrack === id) {
        this.sequencer.stop();
        this.startDesiredMusic();
      }
    }
  }

  private stopStream(invalidate = true): void {
    if (invalidate) this.streamToken++;
    const src = this.stream;
    this.stream = null;
    if (!src) return;
    try {
      src.stop();
    } catch {
      // already stopped
    }
    src.disconnect();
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

  private applyVolumes(immediate: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.musicBus || !this.sfxBus) return;
    const now = ctx.currentTime;
    const set = (p: AudioParam, v: number): void => {
      if (immediate) p.value = v;
      else p.setTargetAtTime(v, now, 0.02);
    };
    set(this.master.gain, this.volumes.muted ? 0 : this.volumes.master);
    set(this.musicBus.gain, this.volumes.music);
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

  private refreshUnlocked(): void {
    const ctx = this.ctx;
    if (this.unlocked || !ctx || ctx.state !== 'running') return;
    this.unlocked = true;
    this.detachGestures?.();
    for (const l of this.unlockListeners) l(true);
    this.startDesiredMusic();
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
