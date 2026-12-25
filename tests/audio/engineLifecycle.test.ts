import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AudioEngine,
  STREAM_FETCH_TIMEOUT_MS,
  STREAM_RESUME_FADE_S,
} from '@audio/engine';
import {
  Sequencer,
  compileStreamTrack,
  type CompiledStreamEvent,
  type SequencerSink,
} from '@audio/sequencer';
import { BGM_CLASSIC_S3, BGM_CLASSIC_S4 } from '@audio/tracks/classic';
import * as trackLoader from '@audio/tracks/loader';
import { BGM_BOSS1, BGM_SECTOR1 } from '@audio/tracks/sector1';
import { BGM_SECTOR2 } from '@audio/tracks/sector2';
import type { FmTrackDef } from '@audio/types';

interface RecordedGainParam {
  value: number;
  setValueAtTimeCalls: [number, number][];
  linearRampCalls: [number, number][];
  setTargetAtTimeCalls: [number, number, number][];
  cancelCalls: number[];
  setValueAtTime(v: number, t: number): void;
  linearRampToValueAtTime(v: number, t: number): void;
  setTargetAtTime(v: number, t: number, tc: number): void;
  cancelScheduledValues(t: number): void;
}

interface RecordedGainNode {
  gain: RecordedGainParam;
  disconnected: boolean;
  connect(): void;
  disconnect(): void;
}

interface RecordedBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  playbackRate: { value: number };
  onended: (() => void) | null;
  startArgs: [number | undefined, number | undefined][];
  stopped: boolean;
  stoppedAt: number | undefined;
  disconnected: boolean;
  connect(): void;
  disconnect(): void;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

function makeFakeContext(opts: {
  initialState?: AudioContextState;
  audioWorklet?: { addModule?: (url: string | URL) => Promise<void> } | undefined;
  hasWorklet?: boolean;
  suspendImpl?: (ctx: { state: AudioContextState }) => Promise<void>;
  resumeImpl?: (ctx: { state: AudioContextState }) => Promise<void>;
  decodeAudioData?: (buf: ArrayBuffer) => Promise<AudioBuffer>;
} = {}) {
  const events = new EventTarget();
  const gains: RecordedGainNode[] = [];
  const sources: RecordedBufferSource[] = [];
  let suspendCalls = 0;
  let resumeCalls = 0;

  const makeGain = (): RecordedGainNode => {
    const g: RecordedGainNode = {
      gain: {
        value: 1,
        setValueAtTimeCalls: [],
        linearRampCalls: [],
        setTargetAtTimeCalls: [],
        cancelCalls: [],
        setValueAtTime(v, t) {
          this.setValueAtTimeCalls.push([v, t]);
        },
        linearRampToValueAtTime(v, t) {
          this.linearRampCalls.push([v, t]);
        },
        setTargetAtTime(v, t, tc) {
          this.setTargetAtTimeCalls.push([v, t, tc]);
        },
        cancelScheduledValues(t) {
          this.cancelCalls.push(t);
        },
      },
      disconnected: false,
      connect() {},
      disconnect() {
        this.disconnected = true;
      },
    };
    gains.push(g);
    return g;
  };

  const comp = {
    threshold: { value: 0 },
    knee: { value: 0 },
    ratio: { value: 0 },
    attack: { value: 0 },
    release: { value: 0 },
    connect() {},
  };

  const rawCtx: {
    state: AudioContextState;
    currentTime: number;
    destination: Record<string, never>;
    addEventListener: EventTarget['addEventListener'];
    dispatchStateChange(): void;
    createDynamicsCompressor(): typeof comp;
    createGain(): RecordedGainNode;
    createBufferSource(): RecordedBufferSource;
    decodeAudioData(buf: ArrayBuffer): Promise<AudioBuffer>;
    audioWorklet?: { addModule?: (url: string | URL) => Promise<void> };
    suspend(): Promise<void>;
    resume(): Promise<void>;
    close(): Promise<void>;
  } = {
    state: opts.initialState ?? 'suspended',
    currentTime: 2,
    destination: {},
    addEventListener: events.addEventListener.bind(events),
    dispatchStateChange: () => {
      events.dispatchEvent(new Event('statechange'));
    },
    createDynamicsCompressor: () => comp,
    createGain: makeGain,
    createBufferSource: (): RecordedBufferSource => {
      const src: RecordedBufferSource = {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: { value: 1 },
        onended: null,
        startArgs: [],
        stopped: false,
        stoppedAt: undefined,
        disconnected: false,
        connect() {},
        disconnect() {
          this.disconnected = true;
        },
        start(when?: number, offset?: number) {
          this.startArgs.push([when, offset]);
        },
        stop(when?: number) {
          this.stopped = true;
          this.stoppedAt = when;
        },
      };
      sources.push(src);
      return src;
    },
    decodeAudioData:
      opts.decodeAudioData ??
      (async (buf: ArrayBuffer) =>
        ({ duration: 60, length: Math.max(1, buf.byteLength) * 48_000, numberOfChannels: 2 }) as unknown as AudioBuffer),
    ...(opts.hasWorklet === false
      ? {}
      : { audioWorklet: opts.audioWorklet ?? { addModule: async () => {} } }),
    suspend: async () => {
      suspendCalls++;
      if (opts.suspendImpl) return opts.suspendImpl(rawCtx);
      rawCtx.state = 'suspended';
    },
    resume: async () => {
      resumeCalls++;
      if (opts.resumeImpl) return opts.resumeImpl(rawCtx);
      rawCtx.state = 'running';
    },
    close: async () => {
      rawCtx.state = 'closed';
    },
  };

  return {
    ctx: rawCtx as unknown as AudioContext,
    rawCtx,
    gains,
    sources,
    get suspendCalls() {
      return suspendCalls;
    },
    get resumeCalls() {
      return resumeCalls;
    },
  };
}

function stubWorkletNode(): void {
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = { postMessage() {} };
      connect() {}
      disconnect() {}
    },
  );
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AudioEngine lifecycle, streaming & sequencer hardening (P3-A)', () => {
  it('O11-1/N19-1: serializes async blur suspend() before focus resume() even when ctx.state is still running synchronously', async () => {
    stubWorkletNode();
    let resolveSuspend!: () => void;
    const order: string[] = [];
    const h = makeFakeContext({
      suspendImpl: (ctx) =>
        new Promise<void>((resolve) => {
          order.push('suspend:start');
          resolveSuspend = () => {
            ctx.state = 'suspended';
            order.push('suspend:end');
            resolve();
          };
        }),
      resumeImpl: async (ctx) => {
        order.push('resume');
        ctx.state = 'running';
      },
    });
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
    });
    await engine.unlock();
    engine.playMusic('bgm_sector1');
    expect(engine.sequencer.state).toBe('playing');

    // Focus arrives BEFORE suspend() resolves (ctx.state is still synchronously 'running').
    const blurP = engine.suspendForBlur();
    expect(h.rawCtx.state).toBe('running');
    const focusP = engine.resumeFromBlur();

    // resume() must NOT have fired before suspend() completes!
    await flushMicrotasks();
    expect(order).toEqual(['resume', 'suspend:start']);

    resolveSuspend();
    await Promise.all([blurP, focusP]);

    expect(order).toEqual(['resume', 'suspend:start', 'suspend:end', 'resume']);
    expect(h.rawCtx.state).toBe('running');
    expect(engine.sequencer.state).toBe('playing');
    await engine.dispose();
  });

  it('O11-1/N19-1: permanent worklet-failure blur recovery resumes ctx via suspendedByBlur even when !isUnlocked', async () => {
    const h = makeFakeContext({
      audioWorklet: {
        addModule: async () => {
          throw new Error('worklet permanently blocked');
        },
      },
    });
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(16),
    }));
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
    });

    // Worklet fails, no Classic stream playing yet -> ctx is 'running', unlocked is false.
    await engine.unlock();
    expect(h.rawCtx.state).toBe('running');
    expect(engine.isUnlocked).toBe(false);

    await engine.suspendForBlur();
    expect(h.rawCtx.state).toBe('suspended');

    // Classic track is selected while blurred, then focus returns: ctx must resume via suspendedByBlur!
    engine.setTrackOverride('bgm_classic_s1', '/classic/s1.ogg');
    engine.playMusic('bgm_classic_s1');
    await engine.resumeFromBlur();
    await flushMicrotasks();

    expect(h.rawCtx.state).toBe('running');
    expect(engine.sequencer.state).toBe('playing');
    expect(engine.sequencer.isStreaming).toBe(true);
    expect(h.sources).toHaveLength(1);
    expect(engine.isUnlocked).toBe(true);
    await engine.dispose();
  });

  it('O11-1/N19-1: gates resumeMusic/resumeStream on running ctx and keeps stream/sequencer paused if startStream sees suspended ctx', async () => {
    stubWorkletNode();
    let resolveFetch!: (res: Response) => void;
    vi.stubGlobal(
      'fetch',
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const h = makeFakeContext();
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
    });
    await engine.unlock();
    engine.setTrackOverride('bgm_classic_s1', '/classic/s1.ogg');
    engine.playMusic('bgm_classic_s1');

    // External OS interruption suspends ctx while fetch is in flight.
    h.rawCtx.state = 'suspended';
    resolveFetch({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(16),
    } as unknown as Response);
    await flushMicrotasks();

    // Must NOT wedge sequencer in 'playing' with no active source!
    expect(h.sources).toHaveLength(0);
    expect(engine.sequencer.state).toBe('paused');

    // Calling resumeMusic() while ctx is still suspended must keep sequencer paused.
    engine.resumeMusic();
    expect(engine.sequencer.state).toBe('paused');
    expect(h.sources).toHaveLength(0);

    // Once ctx returns to running, resumeMusic() starts playback immediately from the decoded buffer.
    h.rawCtx.state = 'running';
    engine.resumeMusic();
    await flushMicrotasks();
    expect(engine.sequencer.state).toBe('playing');
    expect(h.sources).toHaveLength(1);
    await engine.dispose();
  });

  it('R3-Opus #3: OS-suspended mid-fetch track switch resumes desiredTrack automatically on statechange to running', async () => {
    stubWorkletNode();
    let resolveS1Fetch!: (res: Response) => void;
    vi.stubGlobal('fetch', (url: string) => {
      if (url === '/classic/s1.ogg') {
        return new Promise<Response>((resolve) => {
          resolveS1Fetch = resolve;
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16),
      } as unknown as Response);
    });
    const h = makeFakeContext();
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
    });
    await engine.unlock();
    engine.setTrackOverride('bgm_classic_s1', '/classic/s1.ogg');
    engine.setTrackOverride('bgm_classic_s2', '/classic/s2.ogg');
    engine.playMusic('bgm_classic_s1');

    // OS suspends ctx while s1 fetch is in flight -> sequencer pauses on s1.
    h.rawCtx.state = 'suspended';
    resolveS1Fetch({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(16),
    } as unknown as Response);
    await flushMicrotasks();
    expect(engine.sequencer.state).toBe('paused');
    expect(engine.sequencer.currentTrack).toBe('bgm_classic_s1');

    // Game switches track while ctx is still OS-suspended -> desiredTrack is s2 while sequencer stays paused on s1.
    engine.playMusic('bgm_classic_s2');
    expect(engine.sequencer.state).toBe('paused');
    expect(engine.sequencer.currentTrack).toBe('bgm_classic_s1');

    // OS resumes ctx -> statechange fires refreshUnlocked() which must resume desiredTrack (s2) despite mismatch!
    h.rawCtx.state = 'running';
    h.rawCtx.dispatchStateChange();
    await flushMicrotasks();
    expect(engine.sequencer.currentTrack).toBe('bgm_classic_s2');
    expect(engine.sequencer.state).toBe('playing');
    expect(h.sources).toHaveLength(1);
    await engine.dispose();
  });

  it('R3-Opus #4: handles overlapping blur -> focus -> blur -> focus with deferred suspend() and resume()', async () => {
    stubWorkletNode();
    const suspendResolvers: (() => void)[] = [];
    const resumeResolvers: (() => void)[] = [];
    const order: string[] = [];
    let deferResume = false;
    const h = makeFakeContext({
      suspendImpl: (ctx) =>
        new Promise<void>((resolve) => {
          const idx = suspendResolvers.length + 1;
          order.push(`suspend${idx}:start`);
          suspendResolvers.push(() => {
            ctx.state = 'suspended';
            order.push(`suspend${idx}:end`);
            resolve();
          });
        }),
      resumeImpl: (ctx) => {
        if (!deferResume) {
          ctx.state = 'running';
          return Promise.resolve();
        }
        return new Promise<void>((resolve) => {
          const idx = resumeResolvers.length + 1;
          order.push(`resume${idx}:start`);
          resumeResolvers.push(() => {
            ctx.state = 'running';
            order.push(`resume${idx}:end`);
            resolve();
          });
        });
      },
    });
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
    });
    await engine.unlock();
    deferResume = true;
    engine.playMusic('bgm_sector1');
    expect(engine.sequencer.state).toBe('playing');

    // Case 1: blur1 -> focus1 -> resolve suspend1 -> resume1 starts -> blur2 arrives mid-resume1 -> focus2.
    const blur1 = engine.suspendForBlur();
    const focus1 = engine.resumeFromBlur();
    await flushMicrotasks();
    expect(order).toEqual(['suspend1:start']);

    // Finish suspend1 -> focus1 starts deferred resume1.
    suspendResolvers[0]!();
    await blur1;
    await flushMicrotasks();
    expect(order).toEqual(['suspend1:start', 'suspend1:end', 'resume1:start']);
    expect(engine.sequencer.state).toBe('paused');

    // Re-blur BEFORE resume1 settles -> suspend2 starts while resume1 is still pending.
    const blur2 = engine.suspendForBlur();
    await flushMicrotasks();
    expect(order).toEqual(['suspend1:start', 'suspend1:end', 'resume1:start', 'suspend2:start']);

    // Stale resume1 resolves while blurred -> MUST NOT resume music or drop suspendedByBlur!
    resumeResolvers[0]!();
    await focus1;
    await flushMicrotasks();
    expect(engine.sequencer.state).toBe('paused');

    // Finish suspend2 -> ctx is cleanly suspended and music remains paused.
    suspendResolvers[1]!();
    await blur2;
    expect(h.rawCtx.state).toBe('suspended');
    expect(engine.sequencer.state).toBe('paused');

    // Final focus2 restores running state and resumes playback cleanly.
    const focus2 = engine.resumeFromBlur();
    await flushMicrotasks();
    expect(order).toEqual([
      'suspend1:start', 'suspend1:end', 'resume1:start',
      'suspend2:start', 'resume1:end', 'suspend2:end', 'resume2:start',
    ]);
    resumeResolvers[1]!();
    await focus2;
    expect(h.rawCtx.state).toBe('running');
    expect(engine.sequencer.state).toBe('playing');

    // Case 2: blur3 -> focus3 -> blur4 BEFORE suspend3 even settles -> focus3 must bail without calling resume()!
    const resumeCountBefore = resumeResolvers.length;
    const blur3 = engine.suspendForBlur();
    const focus3 = engine.resumeFromBlur();
    const blur4 = engine.suspendForBlur();
    suspendResolvers[2]!();
    await Promise.all([blur3, focus3, blur4]);
    expect(resumeResolvers.length).toBe(resumeCountBefore);
    expect(h.rawCtx.state).toBe('suspended');
    expect(engine.sequencer.state).toBe('paused');

    // Final focus recovers cleanly.
    const focus4 = engine.resumeFromBlur();
    await flushMicrotasks();
    resumeResolvers.at(-1)!();
    await focus4;
    expect(h.rawCtx.state).toBe('running');
    expect(engine.sequencer.state).toBe('playing');
    await engine.dispose();
  });

  it('O11-3: passes { sampleRate: 48_000 } when creating default AudioContext with safe fallback', async () => {
    stubWorkletNode();
    const seenOpts: (AudioContextOptions | undefined)[] = [];
    const h = makeFakeContext({ initialState: 'running' });
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor(options?: AudioContextOptions) {
          seenOpts.push(options);
          if (options && 'sampleRate' in options) {
            throw new RangeError('unsupported sampleRate');
          }
          return h.ctx;
        }
      },
    );

    const engine = new AudioEngine({ workletUrl: 'stub', sequencerTimers: null });
    await engine.init();
    expect(seenOpts).toEqual([
      { latencyHint: 'interactive', sampleRate: 48_000 },
      { latencyHint: 'interactive' },
    ]);
    await engine.dispose();
  });

  it('O11-2: times out hung Classic .ogg fetch after 15s, clears inflightDecode, and falls back to FM', async () => {
    vi.useFakeTimers();
    stubWorkletNode();
    const signals: AbortSignal[] = [];
    vi.stubGlobal(
      'fetch',
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal) {
            signals.push(signal);
            signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
          }
        }),
    );

    const h = makeFakeContext();
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
    });
    await engine.unlock();
    engine.setTrackOverride('bgm_classic_s1', '/classic/hung.ogg');
    engine.playMusic('bgm_classic_s1');
    expect(signals).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(STREAM_FETCH_TIMEOUT_MS);
    await flushMicrotasks();

    expect(signals[0]!.aborted).toBe(true);
    // Clean FM fallback after timeout.
    expect(engine.sequencer.currentTrack).toBe('bgm_classic_s1');
    expect(engine.sequencer.isStreaming).toBe(false);
    expect(engine.sequencer.state).toBe('playing');

    // Re-registering override retries cleanly (inflightDecode was cleared).
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(16),
    }));
    engine.setTrackOverride('bgm_classic_s1', '/classic/hung.ogg');
    await flushMicrotasks();
    expect(engine.sequencer.isStreaming).toBe(true);
    expect(h.sources).toHaveLength(1);
    await engine.dispose();
  });

  it('O11-2: aborts superseded non-prewarm fetch when switching tracks rapidly and allows clean retry later', async () => {
    stubWorkletNode();
    const signalsByUrl = new Map<string, AbortSignal[]>();
    let failFirstS1 = true;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const list = signalsByUrl.get(url) ?? [];
      if (init?.signal) list.push(init.signal);
      signalsByUrl.set(url, list);
      if (url === '/classic/s1.ogg' && failFirstS1) {
        failFirstS1 = false;
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16),
      } as unknown as Response);
    });

    const h = makeFakeContext();
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
    });
    await engine.unlock();
    engine.setTrackOverride('bgm_classic_s1', '/classic/s1.ogg');
    engine.setTrackOverride('bgm_classic_s2', '/classic/s2.ogg');

    engine.playMusic('bgm_classic_s1');
    engine.playMusic('bgm_classic_s2');
    await flushMicrotasks();

    // First s1 fetch was aborted on track switch, s2 is playing cleanly, and s1 override is preserved for retry!
    expect(signalsByUrl.get('/classic/s1.ogg')?.[0]?.aborted).toBe(true);
    expect(engine.sequencer.currentTrack).toBe('bgm_classic_s2');
    expect(h.sources).toHaveLength(1);

    // Switching back to s1 retries cleanly without being stuck on the aborted inflight promise.
    engine.playMusic('bgm_classic_s1');
    await flushMicrotasks();
    expect(signalsByUrl.get('/classic/s1.ogg')).toHaveLength(2);
    expect(engine.sequencer.currentTrack).toBe('bgm_classic_s1');
    expect(engine.sequencer.isStreaming).toBe(true);
    expect(h.sources).toHaveLength(2);
    await engine.dispose();
  });

  it('N19-4: applies an 8 ms linear fade-in ramp when resuming mid-waveform (startOffset > 0) and immediate stop/gain when suspended', async () => {
    stubWorkletNode();
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(16),
    }));
    const h = makeFakeContext();
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
    });
    await engine.unlock();
    const [masterGain, , musicGain, sfxGain] = h.gains;
    engine.setTrackOverride('bgm_classic_s1', { url: '/classic/s1.ogg', gain: 0.96, loop: true });

    // Cold start at offset 0 -> direct gain assignment (no fade-in ramp).
    h.rawCtx.currentTime = 10;
    engine.playMusic('bgm_classic_s1');
    await flushMicrotasks();
    const initialStreamGain = h.gains.at(-1)!;
    expect(initialStreamGain.gain.value).toBeCloseTo(0.96, 6);
    expect(initialStreamGain.gain.linearRampCalls).toEqual([]);

    // Pause at +5s, then resume mid-waveform -> 8 ms linear fade-in from 0 to 0.96!
    h.rawCtx.currentTime = 15;
    engine.pauseMusic();
    h.rawCtx.currentTime = 20;
    engine.resumeMusic();
    await flushMicrotasks();
    const resumeStreamGain = h.gains.at(-1)!;
    expect(resumeStreamGain.gain.setValueAtTimeCalls).toEqual([[0, 20]]);
    expect(resumeStreamGain.gain.linearRampCalls).toEqual([[0.96, 20 + STREAM_RESUME_FADE_S]]);
    expect(STREAM_RESUME_FADE_S).toBeGreaterThanOrEqual(0.008);
    expect(STREAM_RESUME_FADE_S).toBeLessThanOrEqual(0.01);

    // While ctx is suspended: stopStream stops immediately (no future stop time),
    // and setVolumes/setPauseDucked assign gain.value immediately without queueing setTargetAtTime.
    const activeSrc = h.sources.at(-1)!;
    h.rawCtx.state = 'suspended';
    masterGain!.gain.setTargetAtTimeCalls.length = 0;
    musicGain!.gain.setTargetAtTimeCalls.length = 0;
    sfxGain!.gain.setTargetAtTimeCalls.length = 0;

    engine.setVolumes({ master: 0.5, music: 0.4, sfx: 0.6 });
    expect(masterGain!.gain.setTargetAtTimeCalls).toEqual([]);
    expect(musicGain!.gain.setTargetAtTimeCalls).toEqual([]);
    expect(sfxGain!.gain.setTargetAtTimeCalls).toEqual([]);
    expect(masterGain!.gain.value).toBeCloseTo(0.5, 6);
    expect(musicGain!.gain.value).toBeCloseTo(0.4, 6);
    expect(sfxGain!.gain.value).toBeCloseTo(0.6, 6);

    engine.setPauseDucked(true);
    expect(musicGain!.gain.setTargetAtTimeCalls).toEqual([]);
    expect(musicGain!.gain.value).toBeCloseTo(0.4 * 10 ** (-8 / 20), 6);

    engine.stopMusic();
    expect(activeSrc.stopped).toBe(true);
    expect(activeSrc.stoppedAt).toBeUndefined();
    await engine.dispose();
  });

  it('N19-5: loadWorkletModule fails fast with zero fetch/Blob URL when audioWorklet.addModule is missing', async () => {
    const fetchSpy = vi.fn();
    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL');
    vi.stubGlobal('fetch', fetchSpy);

    const h = makeFakeContext({ hasWorklet: false });
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: '/worklet.js',
      workletFallbackSource: '// fallback',
      sequencerTimers: null,
    });
    await expect(engine.init()).rejects.toThrow(/AudioWorklet/);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(createObjectUrlSpy).not.toHaveBeenCalled();
    await engine.dispose();
  });

  it('N19-5: deduplicates pointerdown + trailing mousedown so one click never burns two unlock retries', async () => {
    const addModule = vi.fn(async () => {
      throw new Error('blocked');
    });
    const h = makeFakeContext({ audioWorklet: { addModule } });
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
    });
    const gestures = new EventTarget();
    const unlockSpy = vi.spyOn(engine, 'unlock');
    engine.attachUnlockListeners(gestures);

    // One browser click dispatches pointerdown followed by compatibility mousedown.
    gestures.dispatchEvent(new Event('pointerdown'));
    gestures.dispatchEvent(new Event('mousedown'));
    await unlockSpy.mock.results[0]!.value;
    expect(unlockSpy).toHaveBeenCalledTimes(1);

    // Trailing mousedown after promise settles is still ignored on a PointerEvent-capable target.
    gestures.dispatchEvent(new Event('mousedown'));
    expect(unlockSpy).toHaveBeenCalledTimes(1);

    // Legacy mousedown-only target (never fires pointerdown) still unlocks cleanly.
    const legacyTarget = new EventTarget();
    engine.attachUnlockListeners(legacyTarget);
    legacyTarget.dispatchEvent(new Event('mousedown'));
    expect(unlockSpy).toHaveBeenCalledTimes(2);
    await unlockSpy.mock.results[1]!.value;
    await engine.dispose();
  });

  it('N19-5: Sequencer.play() computes refitScore() before mutating trackId/arrangement so a throw leaves previous state intact', () => {
    let now = 0;
    const cancels: number[] = [];
    const sink: SequencerSink = {
      noteOn() {},
      noteOff() {},
      cancelAll: () => {
        cancels.push(now);
      },
    };
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(BGM_BOSS1);
    seq.register(BGM_SECTOR1);
    seq.register(BGM_SECTOR2);

    seq.play('bgm_sector2', 'full');
    expect(seq.currentTrack).toBe('bgm_sector2');
    expect(seq.state).toBe('playing');
    const cancelsBefore = cancels.length;

    // bgm_boss1 has no Refit arrangement -> refitScore() throws before mutating state or stopping bgm_sector2.
    expect(() => seq.play('bgm_boss1', 'refit')).toThrow(/No Refit score/);
    expect(seq.currentTrack).toBe('bgm_sector2');
    expect(seq.matches('bgm_sector2', 'full')).toBe(true);
    expect(seq.state).toBe('playing');
    expect(cancels.length).toBe(cancelsBefore);

    // Unregistered track throw also preserves active track state.
    expect(() => seq.play('bgm_sector3', 'full')).toThrow(/not registered/);
    expect(seq.currentTrack).toBe('bgm_sector2');
    expect(seq.state).toBe('playing');
  });

  it('N21-6: Classic S3 & S4 PSG3 loop tails wrap cleanly with wrapOnly without colliding at loopEndTick - 1', () => {
    for (const track of [BGM_CLASSIC_S3, BGM_CLASSIC_S4]) {
      const compiled = compileStreamTrack(track);
      const psgEndMinus1 = compiled.events.filter(
        (ev): ev is Extract<CompiledStreamEvent, { kind: 'psgNoise' }> =>
          ev.kind === 'psgNoise' && ev.tick === track.loopEndTick - 1,
      );
      // No colliding att: 15 appended onto loopEndTick - 1!
      expect(psgEndMinus1, `${track.id} tick ${track.loopEndTick - 1}`).toHaveLength(1);
      expect(psgEndMinus1[0]!.att, `${track.id} non-truncated tail`).toBeLessThan(15);
    }

    // S4 last hit is at tick 3093 (env 0: [0,0, 1,5, 2,10, 3,15]) with loop [65, 3095):
    // 3094 stays att=5, 3095 wraps to 65 (att=10, wrapOnly), 3096 wraps to 66 (att=15, wrapOnly).
    const s4 = compileStreamTrack(BGM_CLASSIC_S4);
    const s4WrapSteps = s4.events.filter(
      (ev): ev is Extract<CompiledStreamEvent, { kind: 'psgNoise' }> =>
        ev.kind === 'psgNoise' && ev.wrapOnly === true,
    );
    expect(s4WrapSteps.map((e) => [e.tick, e.att])).toEqual([
      [65, 10],
      [66, 15],
    ]);

    // S3 last hit is at tick 4537 (env 1: [0,0, 1,4, 2,8, 3,12, 4,15]) with loop [13, 4541):
    // 4540 stays att=12, 4541 wraps to 13 (att=15, wrapOnly).
    const s3 = compileStreamTrack(BGM_CLASSIC_S3);
    const s3WrapSteps = s3.events.filter(
      (ev): ev is Extract<CompiledStreamEvent, { kind: 'psgNoise' }> =>
        ev.kind === 'psgNoise' && ev.wrapOnly === true,
    );
    expect(s3WrapSteps.map((e) => [e.tick, e.att])).toEqual([[13, 15]]);

    // Verify Sequencer skips wrapOnly PSG steps on pass 0 and emits them on pass 1+.
    let now = 0;
    const psgFired: { step: number; att: number }[] = [];
    const seq = new Sequencer(
      {
        noteOn() {},
        noteOff() {},
        psgNoise: (att) => psgFired.push({ step: seq.position, att }),
        cancelAll() {},
      },
      () => now,
      { timers: null },
    );
    seq.register(BGM_CLASSIC_S4);
    seq.play('bgm_classic_s4');

    // Pass 0 through tick 70: tick 65/66 wrapOnly steps must NOT fire.
    const tickDur = 1 / BGM_CLASSIC_S4.tickRateHz;
    while (now < 0.05 + 70 * tickDur) {
      now += 0.02;
      seq.tick();
    }
    expect(psgFired.some((p) => p.step === 65 || p.step === 66)).toBe(false);

    // Jump right before loopEndTick (3095) and cross into pass 1: ticks 3093, 3094, 65, 66 fire cleanly!
    psgFired.length = 0;
    now = 0.05 + 3090 * tickDur;
    seq.tick();
    for (let i = 0; i < 15; i++) {
      now += 0.02;
      seq.tick();
    }
    const boundaryPairs = psgFired
      .filter((p) => p.step === 3093 || p.step === 3094 || p.step === 65 || p.step === 66)
      .map((p) => [p.step, p.att]);
    expect(boundaryPairs).toEqual([
      [3093, 0],
      [3094, 5],
      [65, 10],
      [66, 15],
    ]);
  });

  it('N27-1: lazyTracks registers bgm_title eagerly, loads other tracks on demand, and guards superseded track switches', async () => {
    stubWorkletNode();
    const h = makeFakeContext();
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
      lazyTracks: true,
    });
    await engine.unlock();

    // bgm_title is registered eagerly and starts synchronously.
    expect(engine.sequencer.getTrack('bgm_title')).toBeDefined();
    expect(engine.sequencer.getTrack('bgm_sector7')).toBeUndefined();
    engine.playMusic('bgm_title');
    expect(engine.getCurrentTrack()).toBe('bgm_title');
    expect(engine.sequencer.state).toBe('playing');
    expect(engine.sequencer.currentTrack).toBe('bgm_title');

    // Rapid switch across unloaded tracks preserves desiredTrack synchronously and settles on the latest track.
    engine.playMusic('bgm_sector7');
    expect(engine.getCurrentTrack()).toBe('bgm_sector7');
    engine.playMusic('bgm_sector8');
    expect(engine.getCurrentTrack()).toBe('bgm_sector8');
    await vi.waitFor(() => {
      expect(engine.sequencer.currentTrack).toBe('bgm_sector8');
      expect(engine.sequencer.state).toBe('playing');
    });

    // Stopping while a lazy load is requested cancels playback cleanly.
    engine.playMusic('bgm_sector9');
    engine.stopMusic();
    await flushMicrotasks();
    expect(engine.getCurrentTrack()).toBeNull();
    expect(engine.sequencer.state).toBe('stopped');
    await engine.dispose();
  });

  it('R5-Astra #1: lazy FM ending tracks (bgm_victory, bgm_gameover, bgm_classic_victory) transition into bgm_debrief on a fresh lazy engine', async () => {
    stubWorkletNode();
    for (const endingId of ['bgm_victory', 'bgm_gameover', 'bgm_classic_victory'] as const) {
      const h = makeFakeContext();
      const engine = new AudioEngine({
        createContext: () => h.ctx,
        workletUrl: 'stub',
        sequencerTimers: null,
        lazyTracks: true,
      });
      await engine.unlock();
      // Fresh lazy engine has NOT registered bgm_debrief yet.
      expect(engine.sequencer.getTrack('bgm_debrief')).toBeUndefined();

      engine.playMusic(endingId);
      await vi.waitFor(() => {
        expect(engine.sequencer.currentTrack).toBe(endingId);
        expect(engine.sequencer.state).toBe('playing');
      });

      // Manually advance the AudioContext clock and tick the sequencer through end-of-track.
      for (let i = 0; i < 4000 && engine.getCurrentTrack() === endingId; i++) {
        h.rawCtx.currentTime += 0.05;
        engine.sequencer.tick();
      }
      expect(engine.getCurrentTrack(), `${endingId} should transition desiredTrack to bgm_debrief`).toBe('bgm_debrief');

      await vi.waitFor(() => {
        expect(engine.sequencer.currentTrack, `${endingId} -> bgm_debrief active track`).toBe('bgm_debrief');
        expect(engine.sequencer.state, `${endingId} -> bgm_debrief playing`).toBe('playing');
      });
      expect(engine.sequencer.getTrack('bgm_debrief')).toBeDefined();
      await engine.dispose();
    }
  });

  it('R5-Astra #4: lazy FM load completing while OS-suspended resumes automatically when ctx returns to running', async () => {
    stubWorkletNode();
    const h = makeFakeContext();
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
      lazyTracks: true,
    });
    await engine.unlock();
    engine.playMusic('bgm_title');
    expect(engine.isUnlocked).toBe(true);
    expect(engine.sequencer.state).toBe('playing');

    let resolveDeferredTrack!: (def: FmTrackDef) => void;
    const deferredTrack = new Promise<FmTrackDef>((resolve) => {
      resolveDeferredTrack = resolve;
    });
    const peekSpy = vi.spyOn(trackLoader, 'peekLoadedTrack').mockImplementation((id) =>
      id === 'bgm_sector6' ? undefined : BGM_SECTOR2,
    );
    const loadSpy = vi.spyOn(trackLoader, 'loadTrackDef').mockImplementation((id) =>
      id === 'bgm_sector6' ? deferredTrack : Promise.resolve(BGM_SECTOR2),
    );
    try {
      // Request an unloaded lazy FM track; sequencer stops while loadTrackDef is in flight.
      engine.playMusic('bgm_sector6');
      expect(engine.sequencer.state).toBe('stopped');

      // OS suspends ctx externally while the lazy FM import is still in flight.
      h.rawCtx.state = 'suspended';

      // Lazy FM import completes while OS-suspended: track is registered, playback stays deferred.
      resolveDeferredTrack({ ...BGM_SECTOR2, id: 'bgm_sector6' });
      await flushMicrotasks();
      expect(engine.sequencer.getTrack('bgm_sector6')).toBeDefined();
      expect(engine.sequencer.state).toBe('stopped');

      // OS resumes ctx -> statechange fires refreshUnlocked() which must start the deferred FM track!
      h.rawCtx.state = 'running';
      h.rawCtx.dispatchStateChange();
      await flushMicrotasks();
      expect(engine.sequencer.currentTrack).toBe('bgm_sector6');
      expect(engine.sequencer.state).toBe('playing');

      // Guard: stopMusic() while OS-suspended must NOT restart on subsequent ctx statechange.
      h.rawCtx.state = 'suspended';
      engine.stopMusic();
      h.rawCtx.state = 'running';
      h.rawCtx.dispatchStateChange();
      await flushMicrotasks();
      expect(engine.getCurrentTrack()).toBeNull();
      expect(engine.sequencer.state).toBe('stopped');

      // Guard: pauseMusic() while OS-suspended with deferred load must NOT restart on ctx statechange.
      h.rawCtx.state = 'suspended';
      engine.playMusic('bgm_sector6');
      engine.pauseMusic();
      h.rawCtx.state = 'running';
      h.rawCtx.dispatchStateChange();
      await flushMicrotasks();
      expect(engine.sequencer.state).toBe('stopped');
    } finally {
      peekSpy.mockRestore();
      loadSpy.mockRestore();
      await engine.dispose();
    }
  });
});
