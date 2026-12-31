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
import type { FmTrackDef, WorkletInMessage } from '@audio/types';
import { flushMicrotasks, makeFakeContext, preloadAllTracks, stubWorkletNode } from './harness';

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
    preloadAllTracks(engine);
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
    preloadAllTracks(engine);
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

    // The next play retries without re-registering the override.
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(16),
    }));
    engine.playMusic('bgm_classic_s1');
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
    await engine.suspendForBlur();
    h.rawCtx.currentTime = 20;
    await engine.resumeFromBlur();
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

  it('N27-1: registers bgm_title eagerly, loads other tracks on demand, and guards superseded track switches', async () => {
    stubWorkletNode();
    const h = makeFakeContext();
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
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
    } finally {
      peekSpy.mockRestore();
      loadSpy.mockRestore();
      await engine.dispose();
    }
  });
});

const okAudio = (bytes = 16): Response =>
  ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(bytes) }) as unknown as Response;

const pcm = (duration = 60): AudioBuffer =>
  ({ duration, length: duration * 48_000, numberOfChannels: 2 }) as unknown as AudioBuffer;

const blockedWorklet = () => ({
  addModule: vi.fn(async () => {
    throw new Error('worklet blocked');
  }),
});

const makeEngine = (h: ReturnType<typeof makeFakeContext>): AudioEngine =>
  new AudioEngine({ createContext: () => h.ctx, workletUrl: 'stub', sequencerTimers: null });

/** `AudioWorkletNode` stub that keeps its instances so a test can crash or inspect them. */
function stubTrackedWorkletNode() {
  const nodes: { onprocessorerror: (() => void) | null; closed: boolean; messages: WorkletInMessage[] }[] = [];
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      onprocessorerror: (() => void) | null = null;
      closed = false;
      messages: WorkletInMessage[] = [];
      port = {
        postMessage: (msg: WorkletInMessage) => this.messages.push(msg),
        close: () => {
          this.closed = true;
        },
      };
      constructor() {
        nodes.push(this);
      }
      connect() {}
      disconnect() {}
    },
  );
  return nodes;
}

function fakePage(visibilityState: DocumentVisibilityState = 'visible') {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState });
  return {
    win,
    doc,
    attach: (engine: AudioEngine) => engine.attachLifecycle(win as unknown as Window, doc as unknown as Document),
    show: (state: DocumentVisibilityState) => {
      doc.visibilityState = state;
      doc.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

describe('BUG-22: Classic streams without a worklet', () => {
  it.each([false, true])('hands S1 -> clear -> S2 off without recursion (warm cache = %s)', async (warm) => {
    vi.stubGlobal('fetch', async () => okAudio());
    const h = makeFakeContext({ audioWorklet: blockedWorklet() });
    const engine = new AudioEngine({
      createContext: () => h.ctx, workletUrl: 'stub', sequencerTimers: null, prewarmClassic: warm, maxDecodedCache: 3,
    });
    for (const id of ['bgm_classic_s1', 'bgm_classic_clear', 'bgm_classic_s2'] as const) {
      engine.setTrackOverride(id, { url: `/${id}.ogg`, loop: true });
    }
    let screenTrack: 'bgm_classic_s1' | 'bgm_classic_clear' | 'bgm_classic_s2' = 'bgm_classic_s1';
    const changes: boolean[] = [];
    engine.onUnlockChange((unlocked) => {
      changes.push(unlocked);
      engine.playMusic(screenTrack); // the controller's playScreenMusic()
    });
    expect(await engine.unlock()).toBe(true);
    expect(h.sources).toHaveLength(1);

    for (const [i, next] of (['bgm_classic_clear', 'bgm_classic_s2'] as const).entries()) {
      if (warm) {
        await flushMicrotasks(20);
        expect(engine.decodedCacheKeys).toContain(`/${next}.ogg`);
      }
      screenTrack = next;
      changes.length = 0;
      expect(() => engine.playMusic(next)).not.toThrow();
      await flushMicrotasks(20);
      expect(engine.sequencer.currentTrack).toBe(next);
      expect(engine.sequencer.state).toBe('playing');
      expect(engine.isUnlocked).toBe(true);
      expect(h.sources).toHaveLength(i + 2);
      expect(h.sources[i]!.stopped).toBe(true);
      expect(h.sources[i + 1]!.stopped).toBe(false);
      // A warm handoff never flashes the unlock prompt.
      expect(changes).toEqual(warm ? [] : [false, true]);
    }
    await engine.dispose();
  });
});

describe('BUG-23: AudioContext construction failure', () => {
  it('rejects instead of throwing, then a later gesture builds the graph', async () => {
    stubWorkletNode();
    const h = makeFakeContext();
    let attempts = 0;
    const engine = new AudioEngine({
      createContext: () => {
        if (attempts++ === 0) throw new Error('no audio hardware');
        return h.ctx;
      },
      workletUrl: 'stub',
      sequencerTimers: null,
    });
    let result!: Promise<void>;
    expect(() => {
      result = engine.init();
    }).not.toThrow();
    await expect(result).rejects.toThrow('no audio hardware');
    expect(engine.context).toBeNull();

    const gestures = new EventTarget();
    engine.attachUnlockListeners(gestures);
    gestures.dispatchEvent(new Event('keydown'));
    await vi.waitFor(() => expect(engine.isUnlocked).toBe(true));
    expect(attempts).toBe(2);
    await engine.dispose();
  });

  it('closes a context whose graph could not be built', async () => {
    stubWorkletNode();
    const broken = makeFakeContext();
    broken.rawCtx.createDynamicsCompressor = () => {
      throw new Error('no compressor');
    };
    const contexts = [broken, makeFakeContext()];
    const engine = new AudioEngine({
      createContext: () => contexts.shift()!.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
    });
    await expect(engine.init()).rejects.toThrow('no compressor');
    expect(broken.rawCtx.state).toBe('closed');
    expect(engine.context).toBeNull();
    await expect(engine.init()).resolves.toBeUndefined();
    await engine.dispose();
  });
});

describe('BUG-25: blur while unlock() is pending', () => {
  it('suspends again when resume() settles in a hidden tab, then plays on focus', async () => {
    stubWorkletNode();
    let settleResume!: () => void;
    let defer = true;
    const h = makeFakeContext({
      resumeImpl: (ctx) =>
        new Promise<void>((resolve) => {
          settleResume = () => {
            ctx.state = 'running';
            resolve();
          };
          if (!defer) settleResume();
        }),
    });
    const engine = makeEngine(h);
    engine.playMusic('bgm_title');
    const unlocking = engine.unlock();
    await engine.suspendForBlur();
    const suspendsBefore = h.suspendCalls;

    settleResume();
    h.rawCtx.dispatchStateChange();
    expect(await unlocking).toBe(false);
    expect(h.suspendCalls).toBe(suspendsBefore + 1);
    expect(h.rawCtx.state).toBe('suspended');
    expect(engine.isUnlocked).toBe(false);
    expect(engine.sequencer.state).toBe('stopped');

    defer = false;
    await engine.resumeFromBlur();
    expect(h.rawCtx.state).toBe('running');
    expect(engine.isUnlocked).toBe(true);
    expect(engine.sequencer.state).toBe('playing');
    await engine.dispose();
  });

  it('does not unlock when the worklet finishes loading in a hidden tab', async () => {
    stubWorkletNode();
    let finishModule!: () => void;
    const h = makeFakeContext({
      audioWorklet: { addModule: () => new Promise<void>((resolve) => { finishModule = resolve; }) },
    });
    const engine = makeEngine(h);
    engine.playMusic('bgm_title');
    const unlocking = engine.unlock();
    await flushMicrotasks();
    await engine.suspendForBlur();
    finishModule();
    expect(await unlocking).toBe(false);
    expect(engine.isUnlocked).toBe(false);
    expect(engine.sequencer.state).toBe('stopped');
    expect(h.rawCtx.state).toBe('suspended');
    await engine.dispose();
  });
});

describe('Classic stream retries and codec detection', () => {
  const id = 'bgm_classic_s1';
  const url = '/classic/s1.ogg';

  async function ready(h = makeFakeContext()) {
    stubWorkletNode();
    const engine = makeEngine(h);
    await engine.unlock();
    preloadAllTracks(engine);
    engine.setTrackOverride(id, url);
    return engine;
  }

  it('plays FM once on network failure and retries the same stage even if its alternate was missing', async () => {
    const fetches = vi.fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValue(okAudio());
    vi.stubGlobal('fetch', fetches);
    const h = makeFakeContext();
    const engine = await ready(h);
    engine.setTrackOverride(id, { url, fallbackUrls: ['/classic/s1.m4a'] });
    engine.playMusic(id);
    await flushMicrotasks(20);
    expect(engine.sequencer.currentTrack).toBe(id);
    expect(engine.sequencer.isStreaming).toBe(false);
    await engine.suspendForBlur();
    await engine.resumeFromBlur();
    expect(fetches).toHaveBeenCalledTimes(2);
    engine.playMusic(id);
    await flushMicrotasks(20);
    expect(fetches.mock.calls.map(([path]) => path)).toEqual([url, '/classic/s1.m4a', url]);
    expect(h.sources).toHaveLength(1);
    await engine.dispose();
  });

  it.each([404, 410, 503])('retains only retryable overrides after HTTP %i', async (status) => {
    const fetches = vi.fn().mockResolvedValueOnce(new Response(null, { status })).mockResolvedValue(okAudio());
    vi.stubGlobal('fetch', fetches);
    const engine = await ready();
    engine.playMusic(id);
    await flushMicrotasks(20);
    expect(engine.sequencer.isStreaming).toBe(false);
    engine.stopMusic();
    engine.playMusic(id);
    await flushMicrotasks(20);
    expect(fetches).toHaveBeenCalledTimes(status === 503 ? 2 : 1);
    expect(engine.sequencer.isStreaming).toBe(status === 503);
    await engine.dispose();
  });

  it.each([404, 410, 503])('cancels the body and aborts the request after HTTP %i', async (status) => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    let signal!: AbortSignal;
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      signal = init.signal!;
      return new Response(new ReadableStream({ cancel }), { status });
    });
    const engine = await ready();
    engine.playMusic(id);
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.sequencer.isStreaming).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await engine.dispose();
  });

  it('stopMusic() cancels a stalled body, and one that arrives after the abort', async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const respond: ((res: Response) => void)[] = [];
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => { respond.push(resolve); }));
    const stalled = (): Response => new Response(new ReadableStream({ cancel }));
    const engine = await ready();
    engine.playMusic(id);
    respond[0]!(stalled());
    await vi.advanceTimersByTimeAsync(0);
    engine.stopMusic();
    await vi.advanceTimersByTimeAsync(0);
    expect(cancel).toHaveBeenCalledTimes(1);

    engine.playMusic(id);
    engine.stopMusic();
    respond[1]!(stalled());
    await vi.advanceTimersByTimeAsync(0);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    await engine.dispose();
  });

  it.each(['NotSupportedError', 'EncodingError'])('handles decoder %s without guessing about truncated bytes', async (name) => {
    vi.stubGlobal('fetch', async () => okAudio());
    const engine = await ready(makeFakeContext({
      decodeAudioData: async () => { throw new DOMException('decode failed', name); },
    }));
    engine.playMusic(id);
    await flushMicrotasks(20);
    expect(engine.sequencer.isStreaming).toBe(false);
    expect(Boolean(engine.sequencer.getOggOverride(id))).toBe(name === 'EncodingError');
    await engine.dispose();
  });

  it('resets the inactivity timer on each chunk and decodes the bytes in order after 28 seconds', async () => {
    vi.useFakeTimers();
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const response = new Response(new ReadableStream<Uint8Array>({ start(c) { body = c; } }));
    vi.stubGlobal('fetch', async () => response);
    const decode = vi.fn(async (_bytes: ArrayBuffer) => pcm());
    const engine = await ready(makeFakeContext({ decodeAudioData: decode }));
    engine.playMusic(id);
    await vi.advanceTimersByTimeAsync(14_000);
    body.enqueue(Uint8Array.of(1, 2));
    await vi.advanceTimersByTimeAsync(14_000);
    body.enqueue(Uint8Array.of(3));
    body.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(decode).toHaveBeenCalledExactlyOnceWith(Uint8Array.of(1, 2, 3).buffer);
    expect(engine.sequencer.isStreaming).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await engine.dispose();
  });

  it('falls back 15 seconds after the last nonempty chunk and keeps the override', async () => {
    vi.useFakeTimers();
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const response = new Response(new ReadableStream<Uint8Array>({ start(c) { body = c; } }));
    vi.stubGlobal('fetch', async () => response);
    const engine = await ready();
    engine.playMusic(id);
    await vi.advanceTimersByTimeAsync(10_000);
    body.enqueue(Uint8Array.of(1));
    await vi.advanceTimersByTimeAsync(STREAM_FETCH_TIMEOUT_MS - 1);
    body.enqueue(new Uint8Array());
    expect(engine.sequencer.isStreaming).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(engine.sequencer.isStreaming).toBe(false);
    expect(engine.sequencer.getOggOverride(id)?.url).toBe(url);
    // The timeout cancelled the body, so the download cannot continue unheard.
    expect(() => body.close()).toThrow('closed');
    await engine.dispose();
  });

  it('shares an ending prefetch timeout with playback and retries only on the next play', async () => {
    vi.useFakeTimers();
    stubWorkletNode();
    const fetches = vi.fn()
      .mockResolvedValueOnce(okAudio())
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValue(okAudio());
    vi.stubGlobal('fetch', fetches);
    const h = makeFakeContext();
    const engine = new AudioEngine({
      createContext: () => h.ctx, workletUrl: 'stub', sequencerTimers: null, prewarmClassic: true,
    });
    await engine.unlock();
    preloadAllTracks(engine);
    const ending = 'bgm_classic_victory';
    engine.setTrackOverride(id, url);
    engine.setTrackOverride(ending, '/victory.ogg');
    engine.playMusic(id);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetches).toHaveBeenCalledTimes(2);
    engine.playMusic(ending);
    await vi.advanceTimersByTimeAsync(STREAM_FETCH_TIMEOUT_MS - 1000);
    expect(engine.sequencer.currentTrack).toBe(ending);
    expect(engine.sequencer.isStreaming).toBe(false);
    expect(fetches).toHaveBeenCalledTimes(2);
    engine.playMusic(ending);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sources).toHaveLength(2);
    expect(fetches).toHaveBeenCalledTimes(3);
    await engine.dispose();
  });

  it('bounds the entire fetch when the body has no reader', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', async () => {
      await new Promise(resolve => setTimeout(resolve, 5000));
      return { ok: true, body: {}, arrayBuffer: () => new Promise(() => {}) };
    });
    const engine = await ready();
    engine.playMusic(id);
    await vi.advanceTimersByTimeAsync(STREAM_FETCH_TIMEOUT_MS);
    expect(engine.sequencer.isStreaming).toBe(false);
    expect(engine.sequencer.getOggOverride(id)?.url).toBe(url);
    await engine.dispose();
  });

  it.each(['audio/mpeg', 'audio/mp4', '', 'audio/ogg; codecs="vorbis"'])(
    'preflights Vorbis when the only positive canPlayType result is "%s"', async (supported) => {
      vi.stubGlobal('Audio', class {
        canPlayType(type: string) { return type === supported ? 'probably' : ''; }
      });
      const fetches = vi.fn(async (_path: string) => okAudio());
      vi.stubGlobal('fetch', fetches);
      const engine = await ready();
      const skip = supported === 'audio/mpeg' || supported === 'audio/mp4';
      engine.playMusic(id);
      await flushMicrotasks(20);
      expect(fetches).toHaveBeenCalledTimes(skip ? 0 : 1);
      expect(engine.sequencer.isStreaming).toBe(!skip);
      expect(engine.sequencer.state).toBe('playing');
      if (skip) {
        engine.setTrackOverride(id, { url: url + '?v=2', fallbackUrls: ['/s1.m4a'] });
        await flushMicrotasks(20);
        expect(fetches.mock.calls.map(([path]) => path)).toEqual(['/s1.m4a']);
        expect(engine.sequencer.isStreaming).toBe(true);
      }
      await engine.dispose();
    },
  );
});

describe('BUG-26: stream loading limits and disposal', () => {
  it('clears the load timer when fetch() throws synchronously', async () => {
    vi.useFakeTimers();
    stubWorkletNode();
    vi.stubGlobal('fetch', () => {
      throw new TypeError('bad URL');
    });
    const engine = makeEngine(makeFakeContext());
    await engine.unlock();
    engine.setTrackOverride('bgm_classic_s1', '/s1.ogg');
    const timersBefore = vi.getTimerCount();
    engine.playMusic('bgm_classic_s1');
    await flushMicrotasks(20);
    expect(vi.getTimerCount()).toBe(timersBefore);
    await engine.dispose();
  });

  it('falls back to FM when decodeAudioData never settles', async () => {
    vi.useFakeTimers();
    stubWorkletNode();
    vi.stubGlobal('fetch', async () => okAudio());
    let finishDecode!: (buffer: AudioBuffer) => void;
    const h = makeFakeContext({ decodeAudioData: () => new Promise((resolve) => { finishDecode = resolve; }) });
    const engine = makeEngine(h);
    await engine.unlock();
    preloadAllTracks(engine);
    engine.setTrackOverride('bgm_classic_s1', '/s1.ogg');
    engine.playMusic('bgm_classic_s1');
    await vi.advanceTimersByTimeAsync(STREAM_FETCH_TIMEOUT_MS - 1);
    expect(engine.sequencer.isStreaming).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(engine.sequencer.isStreaming).toBe(false);
    expect(engine.sequencer.state).toBe('playing');
    expect(engine.sequencer.currentTrack).toBe('bgm_classic_s1');

    // A decode that finishes after the deadline is dropped.
    finishDecode(pcm());
    await flushMicrotasks(20);
    expect(engine.decodedCacheSize).toBe(0);
    expect(h.sources).toHaveLength(0);
    await engine.dispose();
  });

  it('dispose() aborts the worklet fallback fetch and never loads its result', async () => {
    let signal: AbortSignal | undefined;
    let respond!: (res: Response) => void;
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>((resolve) => { respond = resolve; });
    });
    const createUrl = vi.spyOn(URL, 'createObjectURL');
    const audioWorklet = blockedWorklet();
    const engine = new AudioEngine({
      createContext: () => makeFakeContext({ audioWorklet }).ctx,
      workletUrl: '/worklet.js',
      sequencerTimers: null,
    });
    const init = engine.init().catch(() => undefined);
    await vi.waitFor(() => expect(signal).toBeDefined());
    await engine.dispose();
    expect(signal!.aborted).toBe(true);
    respond({ ok: true, text: async () => '// late' } as unknown as Response);
    await init;
    expect(createUrl).not.toHaveBeenCalled();
    expect(audioWorklet.addModule).toHaveBeenCalledTimes(1);
  });

  it('dispose() aborts a pending stream without trying its fallback or leaking a timer', async () => {
    vi.useFakeTimers();
    stubWorkletNode();
    let signal: AbortSignal | undefined;
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });
    const engine = makeEngine(makeFakeContext());
    await engine.unlock();
    engine.setTrackOverride('bgm_classic_s1', { url: '/s1.ogg', fallbackUrls: ['/s1.m4a'] });
    const fetches = vi.fn(fetch);
    vi.stubGlobal('fetch', fetches);
    engine.playMusic('bgm_classic_s1');
    await flushMicrotasks();
    await engine.dispose();
    await flushMicrotasks(20);
    expect(signal!.aborted).toBe(true);
    expect(fetches).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('BUG-67: interrupted contexts recover', () => {
  it.each(['suspended', 'interrupted'])('re-arms one click when the OS leaves the context %s', async (state) => {
    stubWorkletNode();
    const h = makeFakeContext();
    const engine = makeEngine(h);
    const gestures = new EventTarget();
    engine.attachUnlockListeners(gestures);
    engine.playMusic('bgm_title');
    await engine.unlock();
    const changes: boolean[] = [];
    engine.onUnlockChange((unlocked) => changes.push(unlocked));
    const unlock = vi.spyOn(engine, 'unlock');
    gestures.dispatchEvent(new Event('pointerdown'));
    expect(unlock).not.toHaveBeenCalled(); // disarmed while healthy

    h.rawCtx.state = state as AudioContextState;
    h.rawCtx.dispatchStateChange();
    expect(engine.isUnlocked).toBe(false);

    gestures.dispatchEvent(new Event('pointerdown'));
    expect(await unlock.mock.results[0]!.value).toBe(true);
    expect(h.rawCtx.state).toBe('running');
    expect(engine.sequencer.state).toBe('playing');
    expect(changes).toEqual([true, false, true]);
    gestures.dispatchEvent(new Event('keydown'));
    expect(unlock).toHaveBeenCalledTimes(1);
    await engine.dispose();
  });

  it('surfaces a rejected focus resume and continues from the paused position after one click', async () => {
    stubWorkletNode();
    let reject = false;
    const h = makeFakeContext({
      resumeImpl: async (ctx) => {
        if (reject) throw new Error('interrupted');
        ctx.state = 'running';
      },
    });
    const engine = makeEngine(h);
    const gestures = new EventTarget();
    engine.attachUnlockListeners(gestures);
    await engine.unlock();
    engine.playMusic('bgm_title');
    for (let i = 0; i < 40; i++) {
      h.rawCtx.currentTime += 0.05;
      engine.sequencer.tick();
    }
    const page = fakePage();
    page.attach(engine);
    page.win.dispatchEvent(new Event('blur'));
    await flushMicrotasks();
    const position = engine.sequencer.position;
    expect(position).toBeGreaterThan(4);

    reject = true;
    page.win.dispatchEvent(new Event('focus'));
    await flushMicrotasks(20);
    expect(engine.isUnlocked).toBe(false);
    expect(engine.sequencer.state).toBe('paused');

    reject = false;
    gestures.dispatchEvent(new Event('pointerdown'));
    await flushMicrotasks(20);
    expect(engine.isUnlocked).toBe(true);
    expect(engine.sequencer.state).toBe('playing');
    expect(engine.sequencer.position).toBeGreaterThanOrEqual(position);
    await engine.dispose();
  });

  it('retries on the next focus and coalesces the visibility + focus pair', async () => {
    stubWorkletNode();
    const h = makeFakeContext();
    const engine = makeEngine(h);
    await engine.unlock();
    engine.playMusic('bgm_title');
    const page = fakePage();
    page.attach(engine);
    page.show('hidden');
    await flushMicrotasks();
    expect(h.rawCtx.state).toBe('suspended');
    const resumes = h.resumeCalls;
    page.show('visible');
    page.win.dispatchEvent(new Event('focus'));
    await flushMicrotasks(20);
    expect(h.resumeCalls).toBe(resumes + 1);
    expect(engine.sequencer.state).toBe('playing');

    h.rawCtx.state = 'suspended';
    h.rawCtx.dispatchStateChange();
    expect(engine.isUnlocked).toBe(false);
    page.win.dispatchEvent(new Event('focus'));
    await flushMicrotasks(20);
    expect(engine.isUnlocked).toBe(true);
    await engine.dispose();
  });

  it('starts blurred in a background tab and does not spend worklet retries on focus', async () => {
    stubWorkletNode();
    const h = makeFakeContext({ initialState: 'running' });
    const engine = makeEngine(h);
    const page = fakePage('hidden');
    engine.playMusic('bgm_title');
    const init = engine.init();
    page.attach(engine);
    await init;
    await flushMicrotasks();
    expect(h.rawCtx.state).toBe('suspended');
    expect(engine.isUnlocked).toBe(false);
    page.show('visible');
    await flushMicrotasks(20);
    expect(engine.isUnlocked).toBe(true);
    expect(engine.sequencer.state).toBe('playing');
    await engine.dispose();

    const audioWorklet = blockedWorklet();
    const locked = makeFakeContext({ audioWorklet, resumeImpl: async () => undefined });
    const lockedEngine = makeEngine(locked);
    await lockedEngine.init().catch(() => undefined);
    const lockedPage = fakePage();
    lockedPage.attach(lockedEngine);
    for (let i = 0; i < 5; i++) {
      lockedPage.win.dispatchEvent(new Event('focus'));
      await flushMicrotasks(20);
    }
    expect(audioWorklet.addModule).toHaveBeenCalledTimes(1);
    await lockedEngine.dispose();
  });
});

describe('BUG-68: worklet crash, closed context, overrides and lazy tracks', () => {
  it('rebuilds a crashed processor, keeps the FM position, and gives up after repeated crashes', async () => {
    const nodes = stubTrackedWorkletNode();
    const addModule = vi.fn(async () => {});
    const h = makeFakeContext({ audioWorklet: { addModule } });
    const engine = makeEngine(h);
    await engine.unlock();
    engine.playMusic('bgm_title');
    for (let i = 0; i < 40; i++) {
      h.rawCtx.currentTime += 0.05;
      engine.sequencer.tick();
    }
    nodes[0]!.onprocessorerror!();
    const position = engine.sequencer.position;
    expect(position).toBeGreaterThan(4);
    await flushMicrotasks(20);
    expect(nodes).toHaveLength(2);
    expect(nodes[0]!.closed).toBe(true);
    expect(addModule).toHaveBeenCalledTimes(1); // the scope already has the processor
    expect(engine.isUnlocked).toBe(true);
    expect(engine.sequencer.state).toBe('playing');
    expect(engine.sequencer.position).toBeGreaterThanOrEqual(position);
    for (let i = 0; i < 40; i++) {
      h.rawCtx.currentTime += 0.05;
      engine.sequencer.tick();
    }
    expect(nodes[1]!.messages.some((m) => m.type === 'batch' && m.messages.some((n) => n.type === 'noteOn'))).toBe(true);

    nodes[1]!.onprocessorerror!();
    await flushMicrotasks(20);
    nodes[2]!.onprocessorerror!();
    await flushMicrotasks(20);
    expect(nodes).toHaveLength(3);
    expect(engine.isUnlocked).toBe(false);
    await engine.dispose();
  });

  it('dispose() closes the worklet port', async () => {
    const nodes = stubTrackedWorkletNode();
    const engine = makeEngine(makeFakeContext());
    await engine.init();
    await engine.dispose();
    expect(nodes[0]!.closed).toBe(true);
    expect(nodes[0]!.onprocessorerror).toBeNull();
  });

  it('builds a new context after the host closes the old one', async () => {
    const nodes = stubTrackedWorkletNode();
    const contexts = [makeFakeContext({ currentTime: 500 }), makeFakeContext({ currentTime: 0 })];
    const [first, second] = contexts;
    const engine = new AudioEngine({
      createContext: () => contexts.shift()!.ctx,
      workletUrl: 'stub',
      sequencerTimers: null,
    });
    const gestures = new EventTarget();
    engine.attachUnlockListeners(gestures);
    await engine.unlock();
    engine.playMusic('bgm_title');
    engine.playUi('ui_nav');

    first!.rawCtx.state = 'closed';
    first!.rawCtx.dispatchStateChange();
    expect(engine.isUnlocked).toBe(false);
    gestures.dispatchEvent(new Event('keydown'));
    await flushMicrotasks(20);
    expect(engine.context).toBe(second!.ctx);
    expect(nodes[0]!.closed).toBe(true);
    expect(engine.isUnlocked).toBe(true);
    expect(engine.sequencer.state).toBe('playing');
    // The new clock starts at zero, so old SFX cooldowns must not carry over.
    nodes[1]!.messages.length = 0;
    engine.playUi('ui_nav');
    expect(nodes[1]!.messages).toMatchObject([{ type: 'sfxTrigger', sfx: 'ui_nav' }]);
    await engine.dispose();
  });

  it('sanitizes loop points before they reach the source node', async () => {
    stubWorkletNode();
    vi.stubGlobal('fetch', async () => okAudio());
    const h = makeFakeContext();
    const engine = makeEngine(h);
    await engine.unlock();
    engine.setTrackOverride('bgm_classic_s1', { url: '/s1.ogg', loop: true, loopStartSec: -3, loopEndSec: Number.NaN });
    engine.setTrackOverride('bgm_classic_s2', { url: '/s2.ogg', loop: true, loopStartSec: 10, loopEndSec: 900 });
    engine.playMusic('bgm_classic_s1');
    await flushMicrotasks(20);
    engine.playMusic('bgm_classic_s2');
    await flushMicrotasks(20);
    expect(h.sources.map((s) => [s.loopStart, s.loopEnd])).toEqual([[0, 0], [10, 60]]);
    await engine.dispose();
  });

  it('setTrackOverride() leaves a Refit arrangement and paused music alone', async () => {
    stubWorkletNode();
    vi.stubGlobal('fetch', async () => okAudio());
    const h = makeFakeContext();
    const engine = makeEngine(h);
    await engine.unlock();
    preloadAllTracks(engine);
    engine.playMusic('bgm_sector1', 'refit');
    h.rawCtx.currentTime += 1;
    engine.sequencer.tick();
    const refitPosition = engine.sequencer.position;
    expect(refitPosition).toBeGreaterThan(0);
    engine.setTrackOverride('bgm_sector1', '/sector1.ogg');
    expect(engine.sequencer.matches('bgm_sector1', 'refit')).toBe(true);
    expect(engine.sequencer.position).toBe(refitPosition);
    expect(engine.sequencer.isStreaming).toBe(false);

    engine.playMusic('bgm_sector1');
    await flushMicrotasks(20);
    h.rawCtx.currentTime += 5;
    await engine.suspendForBlur();
    // Same source kind: swap in place and keep the offset.
    engine.setTrackOverride('bgm_sector1', '/remaster.ogg');
    await flushMicrotasks(20);
    expect(engine.sequencer.state).toBe('paused');
    expect(engine.streamOffsetSec).toBeCloseTo(5, 6);
    expect(h.sources).toHaveLength(1);
    await engine.resumeFromBlur();
    await flushMicrotasks(20);
    expect(h.sources).toHaveLength(2);
    expect(h.sources[1]!.startArgs).toEqual([[0, 5]]);
    expect(engine.decodedCacheKeys).toContain('/remaster.ogg');

    // Back to FM while paused: still paused, and resume plays the FM score.
    await engine.suspendForBlur();
    engine.setTrackOverride('bgm_sector1', null);
    expect(engine.sequencer.state).toBe('paused');
    await engine.resumeFromBlur();
    expect(engine.sequencer.state).toBe('playing');
    expect(engine.sequencer.isStreaming).toBe(false);
    expect(h.sources).toHaveLength(2);
    await engine.dispose();
  });

  it('replacing only the fallback list while blurred fetches the new fallback at the paused offset', async () => {
    stubWorkletNode();
    const fetched: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url);
      return url === '/s1.ogg' ? { ok: false, status: 404 } : okAudio();
    });
    const h = makeFakeContext({ decodeAudioData: async () => pcm() });
    const engine = makeEngine(h);
    await engine.unlock();
    preloadAllTracks(engine);
    engine.setTrackOverride('bgm_classic_s1', { url: '/s1.ogg', fallbackUrls: ['/old.m4a'] });
    engine.playMusic('bgm_classic_s1');
    await flushMicrotasks(20);
    expect(fetched).toEqual(['/s1.ogg', '/old.m4a']);
    h.rawCtx.currentTime += 5;

    await engine.suspendForBlur();
    engine.setTrackOverride('bgm_classic_s1', { url: '/s1.ogg', fallbackUrls: ['/new.m4a'] });
    await engine.resumeFromBlur();
    await flushMicrotasks(20);
    expect(fetched).toEqual(['/s1.ogg', '/old.m4a', '/s1.ogg', '/new.m4a']);
    expect(h.sources).toHaveLength(2);
    expect(h.sources[1]!.buffer).not.toBe(h.sources[0]!.buffer);
    expect(h.sources[1]!.startArgs).toEqual([[0, 5]]);

    // Same candidates, new gain: the buffer is reused and nothing is fetched.
    await engine.suspendForBlur();
    engine.setTrackOverride('bgm_classic_s1', { url: '/s1.ogg', fallbackUrls: ['/new.m4a'], gain: 0.5 });
    await engine.resumeFromBlur();
    await flushMicrotasks(20);
    expect(fetched).toHaveLength(4);
    expect(h.sources).toHaveLength(3);
    expect(h.sources[2]!.buffer).toBe(h.sources[1]!.buffer);
    expect(h.sources[2]!.startArgs).toEqual([[0, 5]]);
    await engine.dispose();
  });

  it('setTrackOverride() starts the wanted Classic track when there is no worklet', async () => {
    vi.stubGlobal('fetch', async () => okAudio());
    const h = makeFakeContext({ audioWorklet: blockedWorklet() });
    const engine = makeEngine(h);
    engine.playMusic('bgm_classic_s1');
    expect(await engine.unlock()).toBe(false);
    engine.setTrackOverride('bgm_classic_s1', '/s1.ogg');
    await flushMicrotasks(20);
    expect(h.sources).toHaveLength(1);
    expect(engine.isUnlocked).toBe(true);
    await engine.dispose();
  });

  it('contains a throw from play() after a lazy track load', async () => {
    stubWorkletNode();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const engine = makeEngine(makeFakeContext());
    try {
      await engine.unlock();
      const play = vi.spyOn(engine.sequencer, 'play').mockImplementation(() => {
        throw new Error('bad score');
      });
      vi.spyOn(trackLoader, 'peekLoadedTrack').mockReturnValue(undefined);
      vi.spyOn(trackLoader, 'loadTrackDef').mockResolvedValue(BGM_SECTOR2);
      engine.playMusic('bgm_sector2');
      await vi.waitFor(() => expect(play).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
      await engine.dispose();
    }
  });
});

describe('BUG-88: gesture and stream-end edges', () => {
  const tap = (target: EventTarget): void => {
    for (const type of ['pointerdown', 'touchend', 'mousedown']) target.dispatchEvent(new Event(type));
  };

  it('one mobile tap spends one worklet attempt', async () => {
    const audioWorklet = blockedWorklet();
    const engine = makeEngine(makeFakeContext({ audioWorklet }));
    const gestures = new EventTarget();
    engine.attachUnlockListeners(gestures);
    for (let taps = 1; taps <= 3; taps++) {
      gestures.dispatchEvent(new Event('pointerdown'));
      await flushMicrotasks(20); // the first attempt has already failed when the finger lifts
      gestures.dispatchEvent(new Event('touchend'));
      gestures.dispatchEvent(new Event('mousedown'));
      await flushMicrotasks(20);
      expect(audioWorklet.addModule).toHaveBeenCalledTimes(taps);
    }
    await engine.dispose();
  });

  it('still resumes on touchend when pointerdown carried no user activation', async () => {
    stubWorkletNode();
    let activated = false;
    const h = makeFakeContext({
      resumeImpl: async (ctx) => {
        if (activated) ctx.state = 'running';
        else throw new DOMException('no activation', 'NotAllowedError');
      },
    });
    const engine = makeEngine(h);
    const gestures = new EventTarget();
    engine.attachUnlockListeners(gestures);
    gestures.dispatchEvent(new Event('pointerdown'));
    await flushMicrotasks(20);
    expect(engine.isUnlocked).toBe(false);
    activated = true;
    gestures.dispatchEvent(new Event('touchend'));
    await flushMicrotasks(20);
    expect(engine.isUnlocked).toBe(true);
    tap(gestures); // disarmed again
    expect(h.resumeCalls).toBe(2);
    await engine.dispose();
  });

  it('keeps music that a stream onended callback started', async () => {
    stubWorkletNode();
    vi.stubGlobal('fetch', async () => okAudio());
    const h = makeFakeContext();
    const engine = makeEngine(h);
    await engine.unlock();
    preloadAllTracks(engine);
    engine.setTrackOverride('bgm_sector1', { url: '/sector1.ogg', loop: true });
    engine.playMusic('bgm_sector1');
    await flushMicrotasks(20);
    engine.setTrackOverride('bgm_victory', {
      url: '/victory.ogg',
      loop: false,
      onended: () => engine.playMusic('bgm_sector1'),
    });
    engine.playMusic('bgm_victory');
    await flushMicrotasks(20);
    h.sources[1]!.onended!();
    await flushMicrotasks(20);
    expect(engine.getCurrentTrack()).toBe('bgm_sector1');
    expect(engine.sequencer.currentTrack).toBe('bgm_sector1');
    expect(engine.sequencer.state).toBe('playing');
    // Started once, by the callback, and not stopped or relaunched by the track-end handler.
    expect(h.sources).toHaveLength(3);
    expect(h.sources[2]!.stopped).toBe(false);
    await engine.dispose();
  });
});
