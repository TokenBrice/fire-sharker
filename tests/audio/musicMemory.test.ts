import { afterEach, expect, it, vi } from 'vitest';
import { AudioEngine, CLASSIC_MUSIC_CACHE, type AudioEngineOptions } from '@audio/engine';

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

async function music(
  options: AudioEngineOptions = CLASSIC_MUSIC_CACHE,
  registerEndings = false,
) {
  const started: number[] = [];
  const fetched: string[] = [];
  const ctx = {
    state: 'running',
    currentTime: 0,
    addEventListener() {},
    createDynamicsCompressor: () => ({
      threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect() {},
    }),
    createGain: () => ({
      gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} },
      connect() {},
      disconnect() {},
    }),
    createBufferSource: () => ({
      buffer: { duration: 0 }, connect() {}, disconnect() {}, stop() {},
      start() { started.push(this.buffer.duration); },
    }),
    decodeAudioData: async (bytes: ArrayBuffer) => ({
      duration: bytes.byteLength, length: bytes.byteLength * 48000, numberOfChannels: 2,
    }),
    audioWorklet: { addModule: async () => {} },
    close: async () => {},
  };
  vi.stubGlobal('AudioWorkletNode', class {
    port = { postMessage() {} };
    connect() {}
    disconnect() {}
  });
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url);
    const duration = durations[url];
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(duration ?? 1) };
  });
  const engine = new AudioEngine({
    ...options, createContext: () => ctx as unknown as AudioContext, workletUrl: 'stub', sequencerTimers: null,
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
  const { engine, started } = await music({ maxDecodedCache: 7, maxDecodedBytes: 140 * stereoSecond });
  engine.playMusic(stages[0]);
  await vi.waitFor(() => expect(started).toEqual([109]));
  engine.pauseMusic();
  expect(await engine.prewarmTrack(clear)).toBe(true);
  expect(await engine.prewarmTrack(stages[1])).toBe(false);
  expect(engine.decodedCacheKeys).toEqual([stages[0], clear]);
  expect(engine.decodedCacheBytes).toBe(135 * stereoSecond);
  engine.resumeMusic();
  expect(started).toEqual([109, 109]);
  await engine.dispose();
});

it('resumes an oversized stream without caching it or fetching it again', async () => {
  const { engine, started, fetched } = await music({ maxDecodedBytes: stereoSecond });
  engine.playMusic(stages[0]);
  await vi.waitFor(() => expect(started).toEqual([109]));
  engine.pauseMusic();
  engine.resumeMusic();
  expect(engine.decodedCacheBytes).toBe(0);
  expect(started).toEqual([109, 109]);
  expect(fetched).toEqual([stages[0]]);
  await engine.dispose();
});

it('keeps the next theme and clear cue when an unrelated decode completes late', async () => {
  const { engine, started } = await music();
  engine.playMusic(stages[4]);
  await vi.waitFor(() => expect(engine.decodedCacheSize).toBe(3));
  expect(await engine.prewarmTrack(stages[2])).toBe(false);
  engine.playMusic(clear);
  engine.playMusic(stages[0]);
  expect(started).toEqual([101, 26, 109]);
  await engine.dispose();
});

it('evicts multiple older buffers when a larger theme fits only by itself', async () => {
  const { engine } = await music({ maxDecodedCache: 7, maxDecodedBytes: 110 * stereoSecond });
  expect(await engine.prewarmTrack(stages[1])).toBe(true);
  expect(await engine.prewarmTrack(clear)).toBe(true);
  expect(await engine.prewarmTrack(stages[0])).toBe(true);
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
