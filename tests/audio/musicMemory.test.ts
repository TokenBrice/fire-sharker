import { afterEach, expect, it, vi } from 'vitest';
import { AudioEngine, CLASSIC_MUSIC_CACHE, type AudioEngineOptions } from '@audio/engine';
import { StreamCache } from '@audio/streamCache';
import { makeFakeContext, stubWorkletNode } from './harness';

const stages = ['bgm_classic_s1', 'bgm_classic_s2', 'bgm_classic_s3', 'bgm_classic_s4', 'bgm_classic_s5'] as const;
const clear = 'bgm_classic_clear';
const endings = ['bgm_classic_victory', 'bgm_classic_gameover'] as const;
const tracks = [...stages, clear] as const;
// Rounded up from the shipped Ogg durations. Model 48 kHz output without allocating PCM in the test.
const durations: Record<string, number> = {
  bgm_classic_s1: 109,
  bgm_classic_s2: 45,
  bgm_classic_s3: 90,
  bgm_classic_s4: 63,
  bgm_classic_s5: 101,
  bgm_classic_clear: 26,
  bgm_classic_victory: 28,
  bgm_classic_gameover: 15,
};
const stereoSecond = 48000 * 2 * Float32Array.BYTES_PER_ELEMENT;

const decodedPcm = (duration: number): AudioBuffer =>
  ({ duration, length: duration * 48000, numberOfChannels: 2 }) as unknown as AudioBuffer;

async function music(
  options: AudioEngineOptions = CLASSIC_MUSIC_CACHE,
  registerEndings = false,
) {
  const started: number[] = [];
  const fetched: string[] = [];
  const { ctx } = makeFakeContext({
    initialState: 'running',
    currentTime: 0,
    onSourceStart: (source) => { started.push(source.buffer!.duration); },
    decodeAudioData: async (bytes) => decodedPcm(bytes.byteLength),
  });
  stubWorkletNode();
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url);
    const duration = durations[url];
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(duration ?? 1) };
  });
  const engine = new AudioEngine({
    ...options, createContext: () => ctx, workletUrl: 'stub', sequencerTimers: null,
  });
  await engine.unlock();
  for (const id of registerEndings ? [...tracks, ...endings] : tracks) {
    engine.setTrackOverride(id, id);
  }
  return { engine, started, fetched };
}

afterEach(() => vi.unstubAllGlobals());

it('plays all ten stages and clear cues from warm buffers after the initial start, including C5 → C6', async () => {
  const { engine, started, fetched } = await music();
  for (const [i, stage] of [...stages, ...stages].entries()) {
    engine.playMusic(stage);
    if (i > 0) expect(started.at(-1)).toBe(durations[stage]); // synchronous cache hit
    await vi.waitFor(() => expect(engine.decodedCacheSize).toBe(3), { interval: 1 });
    expect(engine.decodedCacheBytes).toBeLessThanOrEqual(CLASSIC_MUSIC_CACHE.maxDecodedBytes);
    if (i === 4) {
      expect(engine.decodedCacheBytes).toBe(236 * stereoSecond);
      expect(fetched.filter(url => url === stages[0])).toHaveLength(2);
    }
    if (i < 9) {
      engine.playMusic(clear);
      expect(started.at(-1)).toBe(26);
    }
  }
  expect(fetched.filter(url => url === clear)).toHaveLength(1);
  expect(started).toHaveLength(19);
  await engine.dispose();
  expect(engine.decodedCacheBytes).toBe(0);
});

it('evicts by decoded PCM bytes before the count cap and protects paused music from speculative loads', async () => {
  const { engine, started } = await music({ prewarmClassic: true, maxDecodedCache: 7, maxDecodedBytes: 140 * stereoSecond });
  engine.playMusic(stages[0]);
  await vi.waitFor(() => expect(started).toEqual([109]));
  await engine.suspendForBlur();
  await settle();
  expect(engine.decodedCacheKeys).toEqual([stages[0], clear]);
  expect(engine.decodedCacheBytes).toBe(135 * stereoSecond);
  await engine.resumeFromBlur();
  expect(started).toEqual([109, 109]);
  await engine.dispose();
});

it('resumes an oversized stream without caching it or fetching it again', async () => {
  const { engine, started, fetched } = await music({ maxDecodedBytes: stereoSecond });
  engine.playMusic(stages[0]);
  await vi.waitFor(() => expect(started).toEqual([109]));
  await engine.suspendForBlur();
  await engine.resumeFromBlur();
  expect(engine.decodedCacheBytes).toBe(0);
  expect(started).toEqual([109, 109]);
  expect(fetched).toEqual([stages[0]]);
  await engine.dispose();
});

it('keeps the next theme and clear cue when an unrelated decode completes late', async () => {
  const { engine, h, fetches, decodes } = await heldMusic();
  for (const id of tracks) engine.setTrackOverride(id, id);
  engine.playMusic(stages[2]);
  fetches[0]!.respond();
  await settle();
  engine.playMusic(stages[4]);
  fetches[1]!.respond();
  await settle();
  decodes[1]!(decodedPcm(101));
  await settle();
  for (const f of fetches.slice(2)) f.respond();
  await settle();
  decodes[2]!(decodedPcm(26));
  decodes[3]!(decodedPcm(109));
  await settle();
  decodes[0]!(decodedPcm(90));
  await settle();
  expect(engine.decodedCacheKeys).not.toContain(stages[2]);
  engine.playMusic(clear);
  engine.playMusic(stages[0]);
  expect(h.sources.map(s => s.buffer!.duration)).toEqual([101, 26, 109]);
  await engine.dispose();
});

it('evicts multiple older buffers when a larger theme fits only by itself', async () => {
  const { engine } = await music({ maxDecodedCache: 7, maxDecodedBytes: 110 * stereoSecond });
  for (const id of [stages[1], clear, stages[0]] as const) {
    engine.playMusic(id);
    await settle();
    expect(engine.decodedCacheKeys).toContain(id);
  }
  expect(engine.decodedCacheKeys).toEqual([stages[0]]);
  expect(engine.decodedCacheBytes).toBe(109 * stereoSecond);
  await engine.dispose();
});

it('evicts Classic ~86 MiB PCM cache and prefetched ending bytes when switching to Core/Title/Debrief', async () => {
  const { engine } = await music(CLASSIC_MUSIC_CACHE, true);
  engine.playMusic('bgm_classic_s5');
  await vi.waitFor(() => {
    expect(engine.decodedCacheSize).toBe(3);
    expect(engine.prefetchedEncodedSize).toBe(2);
  }, { interval: 1 });
  expect(engine.decodedCacheBytes).toBe(236 * stereoSecond);

  // Switching to Core, Title, or Debrief immediately releases all Classic PCM and prefetched bytes.
  engine.playMusic('bgm_title');
  expect(engine.decodedCacheSize).toBe(0);
  expect(engine.decodedCacheBytes).toBe(0);
  expect(engine.prefetchedEncodedSize).toBe(0);

  engine.playMusic('bgm_classic_s1');
  await vi.waitFor(() => expect(engine.decodedCacheSize).toBe(3), { interval: 1 });
  engine.playMusic('bgm_sector1');
  expect(engine.decodedCacheSize).toBe(0);
  expect(engine.decodedCacheBytes).toBe(0);

  engine.playMusic('bgm_classic_s2');
  await vi.waitFor(() => expect(engine.decodedCacheSize).toBe(3), { interval: 1 });
  engine.playMusic('bgm_debrief');
  expect(engine.decodedCacheSize).toBe(0);
  expect(engine.decodedCacheBytes).toBe(0);
  await engine.dispose();
});

it('prefetches Classic Victory/Game Over encoded bytes during Classic play and sweeps stage + clear PCM on ending start', async () => {
  const { engine, started, fetched } = await music(CLASSIC_MUSIC_CACHE, true);
  engine.playMusic('bgm_classic_s5');
  await vi.waitFor(() => {
    expect(engine.decodedCacheSize).toBe(3);
    expect(engine.prefetchedEncodedSize).toBe(2);
  }, { interval: 1 });

  // Encoded ending bytes were prefetched without inflating decoded PCM cache.
  expect(engine.prefetchedEncodedKeys).toEqual(['bgm_classic_victory', 'bgm_classic_gameover']);
  expect(engine.decodedCacheKeys).not.toContain('bgm_classic_victory');
  expect(engine.decodedCacheKeys).not.toContain('bgm_classic_gameover');

  // Playing Victory decodes from prefetched bytes with ZERO new network fetch,
  // and sweeps both bgm_classic_s5 and bgm_classic_clear before returning on nextClassicTheme === null!
  const fetchesBeforeEnding = fetched.length;
  engine.playMusic('bgm_classic_victory');
  await vi.waitFor(() => expect(started.at(-1)).toBe(28), { interval: 1 });
  expect(fetched.length).toBe(fetchesBeforeEnding);
  expect(engine.decodedCacheKeys).toEqual(['bgm_classic_victory']);
  expect(engine.decodedCacheBytes).toBe(28 * stereoSecond);

  // Same for Game Over after a Classic stage: zero new fetch and stage/clear swept!
  engine.playMusic('bgm_classic_s4');
  await vi.waitFor(() => expect(engine.decodedCacheSize).toBe(3), { interval: 1 });
  const fetchesBeforeGameOver = fetched.length;
  engine.playMusic('bgm_classic_gameover');
  await vi.waitFor(() => expect(started.at(-1)).toBe(15), { interval: 1 });
  expect(fetched.length).toBe(fetchesBeforeGameOver);
  expect(engine.decodedCacheKeys).toEqual(['bgm_classic_gameover']);
  expect(engine.decodedCacheBytes).toBe(15 * stereoSecond);
  await engine.dispose();
});

it('R3-Opus #1/#4: does not repopulate cache when a foreground Classic decodeAudioData settles after playMusic(bgm_title)', async () => {
  const s1Dur = durations.bgm_classic_s1!;
  const heldDecodes = new Map<number, () => void>();
  const started: number[] = [];
  const { ctx } = makeFakeContext({
    initialState: 'running',
    currentTime: 0,
    onSourceStart: (source) => { started.push(source.buffer!.duration); },
    decodeAudioData: (bytes) =>
      new Promise<AudioBuffer>((resolve) => {
        const dur = bytes.byteLength;
        const finish = () => resolve(decodedPcm(dur));
        if (dur === s1Dur) {
          heldDecodes.set(dur, finish);
        } else {
          finish();
        }
      }),
  });
  stubWorkletNode();
  vi.stubGlobal('fetch', async (url: string) => ({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(durations[url] ?? 1),
  }));

  const engine = new AudioEngine({
    ...CLASSIC_MUSIC_CACHE,
    createContext: () => ctx,
    workletUrl: 'stub',
    sequencerTimers: null,
  });
  await engine.unlock();
  for (const id of [...tracks, ...endings]) engine.setTrackOverride(id, id);

  // Start foreground Classic decode and wait until fetch has finished and decodeAudioData is open.
  engine.playMusic('bgm_classic_s1');
  await vi.waitFor(() => expect(heldDecodes.has(s1Dur)).toBe(true), { interval: 1 });

  // Switch to Title while foreground Classic decodeAudioData is still pending.
  engine.playMusic('bgm_title');
  expect(engine.decodedCacheSize).toBe(0);

  // Now resolve the stale foreground Classic decode: classicEpoch advanced so it must NOT cache!
  heldDecodes.get(s1Dur)!();
  for (let i = 0; i < 8; i++) await Promise.resolve();
  expect(engine.decodedCacheSize).toBe(0);
  expect(engine.decodedCacheBytes).toBe(0);
  expect(engine.decodedCacheKeys).toEqual([]);
  expect(started).toEqual([]);
  await engine.dispose();
});

it('R3-Opus #2/#4: does not repopulate cache when an in-flight Classic prewarm decodeAudioData settles after playMusic(bgm_classic_gameover)', async () => {
  const s1Dur = durations.bgm_classic_s1!;
  const heldDecodes = new Map<number, () => void>();
  const started: number[] = [];
  let holdS1Decode = true;
  const { ctx } = makeFakeContext({
    initialState: 'running',
    currentTime: 0,
    onSourceStart: (source) => { started.push(source.buffer!.duration); },
    decodeAudioData: (bytes) =>
      new Promise<AudioBuffer>((resolve) => {
        const dur = bytes.byteLength;
        const finish = () => resolve(decodedPcm(dur));
        if (holdS1Decode && dur === s1Dur) {
          heldDecodes.set(dur, finish);
        } else {
          finish();
        }
      }),
  });
  stubWorkletNode();
  vi.stubGlobal('fetch', async (url: string) => ({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(durations[url] ?? 1),
  }));

  const engine = new AudioEngine({
    ...CLASSIC_MUSIC_CACHE,
    createContext: () => ctx,
    workletUrl: 'stub',
    sequencerTimers: null,
  });
  await engine.unlock();
  for (const id of [...tracks, ...endings]) engine.setTrackOverride(id, id);

  // Play Classic S5 -> kicks off bgm_classic_clear + bgm_classic_s1 prewarms and ending prefetches.
  // Hold bgm_classic_s1 inside decodeAudioData across the transition to Game Over.
  engine.playMusic('bgm_classic_s5');
  await vi.waitFor(() => {
    expect(started).toEqual([101]);
    expect(heldDecodes.has(s1Dur)).toBe(true);
    expect(engine.prefetchedEncodedSize).toBe(2);
  }, { interval: 1 });

  // Transition to Classic Game Over: sweeps s5 + clear, bumps classicEpoch, and aborts background fetches.
  engine.playMusic('bgm_classic_gameover');
  await vi.waitFor(() => expect(started.at(-1)).toBe(15), { interval: 1 });
  expect(engine.decodedCacheKeys).toEqual(['bgm_classic_gameover']);
  expect(engine.decodedCacheBytes).toBe(15 * stereoSecond);

  // Stale bgm_classic_s1 prewarm decodeAudioData settles AFTER Game Over sweep -> must NOT repopulate cache!
  holdS1Decode = false;
  heldDecodes.get(s1Dur)!();
  for (let i = 0; i < 8; i++) await Promise.resolve();
  expect(engine.decodedCacheKeys).toEqual(['bgm_classic_gameover']);
  expect(engine.decodedCacheBytes).toBe(15 * stereoSecond);
  await engine.dispose();
});

/** An unlocked engine whose fetches and decodes settle by hand. */
async function heldMusic(options: AudioEngineOptions = CLASSIC_MUSIC_CACHE) {
  const fetches: { url: string; signal: AbortSignal; respond(): void }[] = [];
  const decodes: ((buffer: AudioBuffer) => void)[] = [];
  const h = makeFakeContext({
    initialState: 'running',
    decodeAudioData: () => new Promise<AudioBuffer>((resolve) => { decodes.push(resolve); }),
  });
  stubWorkletNode();
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    new Promise((resolve, reject) => {
      const signal = init.signal!;
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      fetches.push({
        url, signal,
        respond: () => resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(durations[url] ?? 1) }),
      });
    }));
  const engine = new AudioEngine({
    ...options, createContext: () => h.ctx, workletUrl: 'stub', sequencerTimers: null,
  });
  await engine.unlock();
  return { engine, h, fetches, decodes };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

it('BUG-26: blur and focus during a decode reuse the same fetch and AudioBuffer', async () => {
  const { engine, h, fetches, decodes } = await heldMusic({});
  engine.setTrackOverride(stages[0], stages[0]);
  engine.playMusic(stages[0]);
  fetches[0]!.respond();
  await settle();
  expect(decodes).toHaveLength(1);

  await engine.suspendForBlur();
  await engine.resumeFromBlur();
  await settle();
  const buffer = decodedPcm(109);
  decodes[0]!(buffer);
  await settle();
  expect(fetches).toHaveLength(1);
  expect(decodes).toHaveLength(1);
  expect(h.sources.map((source) => source.buffer)).toEqual([buffer]);
  await engine.dispose();
});

it('BUG-26: one caller aborting does not cancel a fetch another caller still needs', async () => {
  const { engine, fetches, decodes } = await heldMusic();
  for (const id of [stages[4], stages[0], stages[1]] as const) engine.setTrackOverride(id, id);
  engine.playMusic(stages[4]);
  fetches[0]!.respond();
  await settle();
  decodes[0]!(decodedPcm(101));
  await settle();
  expect(fetches[1]!.url).toBe(stages[0]); // S5 starts the next-stage prewarm.
  engine.playMusic(stages[0]);
  expect(fetches).toHaveLength(2);
  engine.playMusic(stages[1]); // drops the foreground caller only
  expect(fetches[1]!.signal.aborted).toBe(false);
  fetches[1]!.respond();
  await settle();
  decodes[1]!(decodedPcm(109));
  await settle();
  expect(engine.decodedCacheKeys).toContain(stages[0]);

  // Nobody else wants S2, so leaving it cancels the download.
  engine.stopMusic();
  expect(fetches[2]!.signal.aborted).toBe(true);
  await engine.dispose();
});

it('BUG-26: a caller aborted during a pending prefetch neither decodes nor caches', async () => {
  const { engine, fetches, decodes } = await heldMusic();
  const [victory] = endings;
  for (const id of [stages[0], victory]) engine.setTrackOverride(id, id);
  engine.playMusic(stages[0]);
  fetches[0]!.respond();
  await settle();
  decodes[0]!(decodedPcm(109));
  await settle();
  const prefetch = fetches.find((f) => f.url === victory)!;
  expect(prefetch).toBeDefined();

  engine.playMusic(victory); // waits on the prefetch
  engine.stopMusic();
  prefetch.respond();
  await settle();
  expect(decodes).toHaveLength(1);
  expect(engine.decodedCacheKeys).not.toContain(victory);
  expect(fetches.filter((f) => f.url === victory)).toHaveLength(1);
  await engine.dispose();
});

it('BUG-68: a failed Game Over decode still releases the previous stage PCM', async () => {
  const { engine, h, fetches, decodes } = await heldMusic();
  const gameover = endings[1];
  for (const id of [...tracks, gameover]) engine.setTrackOverride(id, id);
  h.rawCtx.decodeAudioData = async (bytes: ArrayBuffer) => {
    if (bytes.byteLength === durations[gameover]) throw new Error('corrupt ogg');
    return decodedPcm(bytes.byteLength);
  };
  const pump = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      for (const f of fetches) f.respond();
      await settle();
    }
  };
  engine.playMusic(stages[4]);
  await pump();
  expect(engine.decodedCacheBytes).toBe(236 * stereoSecond);
  engine.playMusic(gameover);
  await pump();
  expect(engine.sequencer.isStreaming).toBe(false);
  expect(engine.getCurrentTrack()).toBe(gameover);
  expect(engine.decodedCacheBytes).toBe(0);
  expect(decodes).toHaveLength(0);
  await engine.dispose();
});

/** A bare cache over bodies that stall forever and a fetch that ignores its abort signal. */
function stalledCache() {
  const signals: AbortSignal[] = [];
  const cancelled: number[] = [];
  let stall = true;
  const { ctx } = makeFakeContext({ decodeAudioData: async (bytes) => decodedPcm(bytes.byteLength) });
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const index = signals.push(init.signal!) - 1;
    return new Response(stall
      ? new ReadableStream<Uint8Array>({ cancel: () => { cancelled.push(index); } })
      : new Uint8Array(28));
  });
  const cache = new StreamCache(3, Infinity, () => ctx, () => 0);
  return { cache, ctx, signals, cancelled, recover: () => { stall = false; } };
}

it('W4F-A: a play right after cancelBackground() ignores the cancelled prefetch and fetches again', async () => {
  const { cache, ctx, signals, cancelled, recover } = stalledCache();
  const prefetch = cache.prefetchEncodedCandidate(endings[0], cache.epoch).catch((err: Error) => err.message);
  await settle();
  recover();
  cache.cancelBackground();
  const buffer = await cache.decodeCandidate(ctx, endings[0], true);
  expect(buffer.duration).toBe(28);
  expect(await prefetch).toBe('Stream fetch aborted');
  expect(signals).toHaveLength(2);
  expect(signals[0]!.aborted).toBe(true);
  expect(cancelled).toEqual([0]);
});

it('W4F-A: a play already waiting on a prefetch survives cancelBackground(), unless it was aborted too', async () => {
  const { cache, ctx, signals, recover } = stalledCache();
  void cache.prefetchEncodedCandidate(endings[0], cache.epoch).catch(() => undefined);
  const play = cache.decodeCandidate(ctx, endings[0], true);
  await settle();
  expect(signals).toHaveLength(1);
  recover();
  cache.cancelBackground();
  expect((await play).duration).toBe(28);
  expect(signals).toHaveLength(2);

  const aborted = stalledCache();
  const caller = new AbortController();
  void aborted.cache.prefetchEncodedCandidate(endings[0], aborted.cache.epoch).catch(() => undefined);
  const dropped = aborted.cache.decodeCandidate(aborted.ctx, endings[0], true, caller.signal);
  const rejected = expect(dropped).rejects.toThrow('Stream fetch aborted');
  await settle();
  caller.abort();
  aborted.cache.cancelBackground();
  await rejected;
  await settle();
  expect(aborted.signals).toHaveLength(1);
});
