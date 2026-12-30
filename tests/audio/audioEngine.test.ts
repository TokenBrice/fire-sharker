import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, MAX_DECODED_STREAM_CACHE, STREAM_FADE_S, isClassicTrackId } from '@audio/engine';
import { PATCH_BANK } from '@audio/patches';
import { compileStreamTrack, compileTrack } from '@audio/sequencer';
import { CLASSIC_FM_PATCHES } from '@audio/tracks/classic';
import { ALL_TRACK_IDS, CORE_TRACK_IDS, getTrackDef, trackForBoss, trackForSector } from '@audio/tracks/registry';
import { BGM_BOSS_ACT } from '@audio/tracks/bosses';
import { isStreamTrack, type OggTrackOverride, type WorkletInMessage } from '@audio/types';
import {
  SR,
  ev,
  flushMicrotasks,
  makeCore,
  makeFakeContext,
  preloadAllTracks,
  stubWorkletNode,
  type FakeContextOptions,
} from './harness';

afterEach(() => vi.unstubAllGlobals());

describe('AudioEngine StrictMode lifecycle recovery', () => {
  it('allows init() -> dispose() -> init() to create a fresh AudioContext cleanly', async () => {
    const contexts: ReturnType<typeof makeFakeContext>[] = [];
    const createContext = () => {
      const h = makeFakeContext();
      contexts.push(h);
      return h.ctx;
    };
    stubWorkletNode();

    const engine = new AudioEngine({ createContext, workletUrl: 'data:text/javascript,' });
    let latestUnlocked = true;
    engine.onUnlockChange((u) => {
      latestUnlocked = u;
    });
    await engine.init();
    expect(contexts).toHaveLength(1);
    await engine.dispose();
    expect(contexts[0]!.ctx.state).toBe('closed');
    expect(latestUnlocked).toBe(false);

    // StrictMode remount: second init must create a fresh context instead of returning stale promise!
    await engine.init();
    expect(contexts).toHaveLength(2);
    expect(contexts[1]!.ctx.state).toBe('suspended');
    const ok = await engine.unlock();
    expect(ok).toBe(true);
    await engine.dispose();
  });

  it('dispose() resets blur/duck state and notifies unlock listeners with false', async () => {
    stubWorkletNode();

    const engine = new AudioEngine({ createContext: () => makeFakeContext().ctx, workletUrl: 'data:text/javascript,' });
    const events: boolean[] = [];
    engine.onUnlockChange((u) => events.push(u));
    expect(await engine.unlock()).toBe(true);
    expect(engine.isUnlocked).toBe(true);

    await engine.suspendForBlur();
    const internals = engine as unknown as {
      blurred: boolean;
      duckDepthDb: number;
      duckUntil: number;
      duck(d: { db: number; hold: number }): void;
    };
    expect(internals.blurred).toBe(true);
    internals.duck({ db: -6, hold: 0.5 });
    expect(internals.duckDepthDb).toBe(-6);
    expect(internals.duckUntil).toBeGreaterThan(0);
    events.length = 0;

    await engine.dispose();
    expect(internals.blurred).toBe(false);
    expect(internals.duckDepthDb).toBe(0);
    expect(internals.duckUntil).toBe(0);
    expect(engine.isUnlocked).toBe(false);
    expect(events).toEqual([false]);
  });
});

describe('Track Registry — 18-Track Core + 8-Track Classic Catalog, Sector & Boss Mapping', () => {
  it('maps all 10 Core sectors and all 10 Core bosses cleanly with safe fallbacks', () => {
    expect(trackForSector('sec_1_emerald_foothills')).toBe('bgm_sector1');
    expect(trackForSector('sec_2_azure_armada')).toBe('bgm_sector2');
    expect(trackForSector('sec_3_foundry_rail')).toBe('bgm_sector3');
    expect(trackForSector('sec_4_scorched_dune')).toBe('bgm_sector4');
    expect(trackForSector('sec_5_frostbound_perimeter')).toBe('bgm_sector5');
    expect(trackForSector('sec_6_sky_citadel')).toBe('bgm_sector6');
    expect(trackForSector('sec_7_volcanic_caldera')).toBe('bgm_sector7');
    expect(trackForSector('sec_8_tempest_trench')).toBe('bgm_sector8');
    expect(trackForSector('sec_9_iron_bastion')).toBe('bgm_sector9');
    expect(trackForSector('sec_10_apex_overlord')).toBe('bgm_sector10');
    expect(trackForSector('unknown_sector')).toBe('bgm_sector1');

    expect(trackForBoss('boss_s1_colossus')).toBe('bgm_boss1');
    expect(trackForBoss('boss_s2_dreadnought')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s3_rail_fortress')).toBe('bgm_boss1');
    expect(trackForBoss('boss_s4_twin_leviathan')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s5_cryo_carrier')).toBe('bgm_boss1');
    expect(trackForBoss('boss_s6_otakebi')).toBe('bgm_boss_otakebi');
    expect(trackForBoss('boss_s7_magma_behemoth')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s8_storm_kraken')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s9_aegis_monolith')).toBe('bgm_boss_otakebi');
    expect(trackForBoss('boss_s10_crimson_sovereign')).toBe('bgm_boss_sovereign');
    expect(trackForBoss('unknown_boss')).toBe('bgm_boss1');

    // Authentic 1990 Fire Shark Classic: stages and bosses share uninterrupted stage themes.
    expect(trackForSector('classic_s1')).toBe('bgm_classic_s1');
    expect(trackForSector('classic_s2')).toBe('bgm_classic_s2');
    expect(trackForSector('classic_s10')).toBe('bgm_classic_s5');
    expect(trackForBoss('boss_c2_gantry')).toBe('bgm_classic_s2');
    expect(trackForBoss('boss_c6_super_bomber')).toBe('bgm_classic_s1');
    expect(trackForBoss('boss_c10_mega_fortress')).toBe('bgm_classic_s5');
  });

  it('provides a valid compilable FmTrackDef for all 26 canonical TrackIds (18 Core + 8 Classic) with zero missing patches', () => {
    expect(CORE_TRACK_IDS).toHaveLength(18);
    expect(ALL_TRACK_IDS).toHaveLength(26);
    for (const id of ALL_TRACK_IDS) {
      const def = getTrackDef(id);
      expect(def.id).toBe(id);
      if (isStreamTrack(def)) {
        const compiled = compileStreamTrack(def);
        expect(compiled.events.length).toBeGreaterThan(0);
        for (const p of def.patchTable) {
          expect(CLASSIC_FM_PATCHES[p], `${id} → ${p}`).toBeDefined();
        }
      } else {
        const compiled = compileTrack(def);
        expect(compiled.totalSteps).toBeGreaterThan(0);
        for (const step of compiled.byStep) {
          for (const n of step) {
            expect(PATCH_BANK[n.patch], `${id} → ${n.patch}`).toBeDefined();
          }
        }
      }
    }
    expect(getTrackDef('bgm_victory').loopMode).toBe('once');
    expect(getTrackDef('bgm_victory').thenTrack).toBe('bgm_debrief');
    expect(getTrackDef('bgm_gameover').loopMode).toBe('once');
    expect(getTrackDef('bgm_gameover').thenTrack).toBe('bgm_debrief');
  });
});

describe('AudioEngine v1.0 — LRU-2 .ogg Streaming, 20ms Fade, Zero Speculative 404 & Blob-URL Fallback', () => {
  const makeStreamHarness = (opts: Pick<FakeContextOptions, 'decodeAudioData'> & {
    addModule?: (url: string | URL) => Promise<void>;
  } = {}) =>
    makeFakeContext({
      currentTime: 5,
      ...(opts.addModule ? { audioWorklet: { addModule: opts.addModule } } : {}),
      ...(opts.decodeAudioData ? { decodeAudioData: opts.decodeAudioData } : {}),
    });

  it('makes ZERO speculative 404 fetches across all 26 TrackIds by default (100% FM)', async () => {
    const fetchedUrls: string[] = [];
    stubWorkletNode();
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      fetchedUrls.push(String(input));
      return new Response(null, { status: 404 });
    });

    const h = makeStreamHarness();
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'data:text/javascript,',
      sequencerTimers: null,
    });
    await engine.unlock();
    for (const id of ALL_TRACK_IDS) {
      engine.playMusic(id);
      engine.sequencer.tick();
    }
    await flushMicrotasks(10);
    expect(fetchedUrls).toEqual([]);
    expect(engine.decodedCacheSize).toBe(0);
    await engine.dispose();
  });

  it('LRU-2 decoded AudioBuffer cache evicts oldest beyond 2 tracks, supports .ogg -> .m4a fallbackUrls, 20ms fade, loop points & onended', async () => {
    const fetchedUrls: string[] = [];
    stubWorkletNode();
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input);
      fetchedUrls.push(url);
      if (url.endsWith('.ogg') && url.includes('sector2')) {
        return new Response(null, { status: 404 });
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16),
      } as unknown as Response;
    });

    expect(MAX_DECODED_STREAM_CACHE).toBe(2);
    expect(STREAM_FADE_S).toBe(0.02);
    const h = makeStreamHarness();
    const engine = new AudioEngine({
      createContext: () => h.ctx,
      workletUrl: 'data:text/javascript,',
      sequencerTimers: null,
    });
    await engine.unlock();

    // Track 1: .ogg succeeds and enters LRU-2 cache.
    engine.setTrackOverride('bgm_sector1', {
      url: '/audio/sector1.ogg',
      loop: true,
      loopStartSec: 1.5,
      loopEndSec: 32.0,
    });
    engine.playMusic('bgm_sector1');
    await flushMicrotasks(10);
    expect(engine.decodedCacheKeys).toEqual(['/audio/sector1.ogg']);
    expect(h.sources[0]?.loop).toBe(true);
    expect(h.sources[0]?.loopStart).toBe(1.5);
    expect(h.sources[0]?.loopEnd).toBe(32.0);
    const s1Gain = h.gains[h.gains.length - 1]!;

    // Track 2: .ogg returns 404 -> falls back cleanly to .m4a! Also fades Track 1 over 20 ms!
    engine.setTrackOverride('bgm_sector2', {
      url: '/audio/sector2.ogg',
      fallbackUrls: ['/audio/sector2.m4a'],
      loop: true,
    });
    h.rawCtx.currentTime = 10;
    engine.playMusic('bgm_sector2');
    await flushMicrotasks(10);
    expect(fetchedUrls).toEqual(['/audio/sector1.ogg', '/audio/sector2.ogg', '/audio/sector2.m4a']);
    expect(engine.decodedCacheKeys).toEqual(['/audio/sector1.ogg', '/audio/sector2.m4a']);
    // Track 1 faded over 20ms (`10 + 0.02`) before stopping!
    expect(s1Gain.gain.linearRampCalls).toEqual([[0, 10.02]]);
    expect(h.sources[0]?.stoppedAt).toBeCloseTo(10.02, 6);

    // Re-access Track 1 so Track 1 becomes MRU and Track 2 becomes LRU (no re-fetch!).
    const fetchCountBeforeReuse = fetchedUrls.length;
    h.rawCtx.currentTime = 12;
    engine.playMusic('bgm_sector1');
    await flushMicrotasks(10);
    expect(fetchedUrls.length).toBe(fetchCountBeforeReuse);
    expect(engine.decodedCacheKeys).toEqual(['/audio/sector2.m4a', '/audio/sector1.ogg']);

    // Track 3 (one-shot with onended): evicts LRU Track 2 (/audio/sector2.m4a), retaining Track 1 + Track 3!
    let onendedFired = 0;
    const victoryOverride: OggTrackOverride = {
      url: '/audio/victory.ogg',
      loop: false,
      onended: () => {
        onendedFired++;
      },
    };
    engine.setTrackOverride('bgm_victory', victoryOverride);
    engine.setTempoScale(1.2);
    h.rawCtx.currentTime = 15;
    engine.playMusic('bgm_victory');
    await flushMicrotasks(10);
    expect(engine.decodedCacheSize).toBe(2);
    expect(engine.decodedCacheKeys).toEqual(['/audio/sector1.ogg', '/audio/victory.ogg']);

    const victorySrc = h.sources[h.sources.length - 1]!;
    expect(victorySrc.loop).toBe(false);
    expect(victorySrc.playbackRate.value).toBe(1.2);
    // Natural end triggers onended and transitions automatically to bgm_debrief (FM)!
    victorySrc.onended?.();
    expect(onendedFired).toBe(1);
    expect(engine.sequencer.currentTrack).toBe('bgm_debrief');
    expect(engine.sequencer.isStreaming).toBe(false);

    await engine.dispose();
    expect(engine.decodedCacheSize).toBe(0);
  });

  it('keeps gesture listeners after both worklet URLs fail, then starts pending music on the next gesture', async () => {
    const calls: string[] = [];
    const h = makeStreamHarness({
      addModule: async url => {
        calls.push(String(url));
        if (calls.length <= 2) throw new Error('transient module failure');
      },
    });
    // Browsers can fire statechange before either addModule promise settles.
    const events = new EventTarget();
    h.ctx.addEventListener = events.addEventListener.bind(events);
    h.rawCtx.resume = async () => {
      h.rawCtx.state = 'running';
      events.dispatchEvent(new Event('statechange'));
    };
    const posted: WorkletInMessage[] = [];
    stubWorkletNode((msg) => posted.push(msg));
    const engine = new AudioEngine({
      createContext: () => h.ctx, workletUrl: '/worklet.js', workletFallbackSource: '// fallback', sequencerTimers: null,
    });
    const gestures = new EventTarget();
    const detach = vi.spyOn(gestures, 'removeEventListener');
    const unlock = vi.spyOn(engine, 'unlock');
    const changes: boolean[] = [];
    engine.onUnlockChange(state => changes.push(state));
    engine.attachUnlockListeners(gestures);
    engine.playMusic('bgm_sector1');
    try {
      gestures.dispatchEvent(new Event('pointerdown'));
      expect(await unlock.mock.results[0]!.value).toBe(false);
      expect(h.ctx.state).toBe('running');
      expect(calls).toEqual(['/worklet.js', expect.stringMatching(/^blob:/)]);
      expect(engine.isUnlocked).toBe(false);
      expect(changes).toEqual([false]);
      expect(detach).not.toHaveBeenCalled();
      expect(engine.sequencer.state).toBe('stopped');
      expect(posted).toEqual([]);

      gestures.dispatchEvent(new Event('keydown'));
      expect(await unlock.mock.results[1]!.value).toBe(true);
      expect(changes).toEqual([false, true]);
      expect(detach).toHaveBeenCalledTimes(4);
      expect(engine.sequencer.state).toBe('playing');
      expect(engine.sequencer.currentTrack).toBe('bgm_sector1');
      expect(posted.some(m => m.type === 'batch' && m.messages.some(n => n.type === 'noteOn'))).toBe(true);
      gestures.dispatchEvent(new Event('touchend'));
      expect(unlock).toHaveBeenCalledTimes(2);
      expect(calls).toHaveLength(3);
    } finally {
      await engine.dispose();
    }
  });

  it('caps permanent worklet failures while Classic audio keeps playing', async () => {
    const addModule = vi.fn(async () => { throw new Error('worklet blocked'); });
    const h = makeStreamHarness({ addModule, decodeAudioData: async () => ({ duration: 10 }) as AudioBuffer });
    vi.stubGlobal('fetch', async () => new Response(new ArrayBuffer(2)));
    const engine = new AudioEngine({
      createContext: () => h.ctx, workletUrl: '/worklet.js', workletFallbackSource: '// fallback', sequencerTimers: null,
    });
    const gestures = new EventTarget();
    const unlock = vi.spyOn(engine, 'unlock');
    engine.attachUnlockListeners(gestures);
    try {
      engine.setTrackOverride('bgm_classic_s1', '/stage.ogg');
      engine.playMusic('bgm_classic_s1');
      for (let i = 0; i < 10; i++) {
        gestures.dispatchEvent(new Event('keydown'));
        await unlock.mock.results.at(-1)!.value;
      }
      expect(unlock).toHaveBeenCalledTimes(3);
      expect(await engine.unlock()).toBe(true);
      expect(addModule).toHaveBeenCalledTimes(6); // primary + Blob for each attempt
      expect(engine.sequencer.isStreaming).toBe(true);
      expect(h.sources.some(src => src.startArgs.length > 0)).toBe(true);
    } finally {
      await engine.dispose();
    }
  });

  it.each([true, false])('unlocks without a worklet only when Classic playback starts (decode succeeds = %s)', async success => {
    const h = makeStreamHarness({
      addModule: async () => { throw new Error('worklet unavailable'); },
      decodeAudioData: async () => {
        if (!success) throw new Error('codec unavailable');
        return { duration: 10 } as AudioBuffer;
      },
    });
    vi.stubGlobal('fetch', async () => new Response(new ArrayBuffer(2)));
    const engine = new AudioEngine({
      createContext: () => h.ctx, workletUrl: 'data:text/javascript,', sequencerTimers: null,
    });
    try {
      engine.setTrackOverride('bgm_classic_s1', '/stage.ogg');
      engine.playMusic('bgm_classic_s1');
      expect(await engine.unlock()).toBe(success);
      expect(h.sources.some(src => src.startArgs.length > 0)).toBe(success);
      expect(engine.sequencer.isStreaming).toBe(success);
      engine.playMusic('bgm_sector1');
      expect(engine.isUnlocked).toBe(false);
      expect(engine.sequencer.state).toBe('stopped');
    } finally {
      await engine.dispose();
    }
  });

  it('ignores the previous boss note key-off after acceleration but releases its successor on time', async () => {
    const h = makeStreamHarness();
    h.rawCtx.currentTime = 0;
    const core = makeCore();
    stubWorkletNode((msg) => core.handleMessage(msg));
    const engine = new AudioEngine({ createContext: () => h.ctx, workletUrl: 'stub', sequencerTimers: null });
    try {
      await engine.unlock();
      engine.sequencer.register({
        ...BGM_BOSS_ACT, bpm: 120, intro: [], stepsPerBar: 16,
        channels: [{ channel: 0, patch: 'brass_harmony', volume: 1, pan: 0 }],
        loop: [{ name: 'hold', bars: 1, patterns: { 0: 'C4 - - - D4 - - - . . . . . . . .' } }],
      });
      engine.playMusic('bgm_boss_act');
      engine.setTempoScale(1.25);
      const advance = (ticks: number) => {
        for (let i = 0; i < ticks; i++) {
          core.render(SR / 40);
          h.rawCtx.currentTime = core.frame / SR;
          engine.sequencer.tick();
        }
      };
      advance(22); // D4 at 475 ms, stale C4 key-off at 538 ms
      expect(core.voices[0]).toMatchObject({ active: true, note: 62, generation: 2, released: false });
      advance(13); // D4 key-off at 863 ms
      expect(core.voices[0]!.released).toBe(true);
    } finally {
      await engine.dispose();
    }
  });

  it('Blob-URL audioWorklet.addModule() fallback revokes Blob URL on both success & failure and clears rejected initPromise for retry', async () => {
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    stubWorkletNode();

    const createdBlobs: string[] = [];
    const revokedBlobs: string[] = [];
    URL.createObjectURL = (() => {
      const id = `blob:test-${createdBlobs.length + 1}`;
      createdBlobs.push(id);
      return id;
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = ((u: string) => {
      revokedBlobs.push(u);
    }) as typeof URL.revokeObjectURL;

    try {
      // Case 1: primary fails, Blob fallback succeeds -> Blob URL revoked after resolve.
      const calls1: string[] = [];
      const h1 = makeStreamHarness({
        addModule: async (url) => {
          const s = String(url);
          calls1.push(s);
          if (!s.startsWith('blob:')) throw new Error('protocol blocked');
        },
      });
      const engine1 = new AudioEngine({
        createContext: () => h1.ctx,
        workletUrl: 'tauri://localhost/fmWorklet.js',
        workletFallbackSource: 'registerProcessor("fire-sharker-fm", class {});',
        sequencerTimers: null,
      });
      await engine1.init();
      expect(calls1).toEqual(['tauri://localhost/fmWorklet.js', 'blob:test-1']);
      expect(revokedBlobs).toEqual(['blob:test-1']);
      await engine1.dispose();

      // Case 2: BOTH primary and Blob fail on attempt 1 -> Blob URL revoked AND rejected initPromise cleared so retry succeeds!
      let attempt = 0;
      const h2 = makeStreamHarness({
        addModule: async (url) => {
          const s = String(url);
          if (attempt === 0) {
            throw new Error(`transient fail on ${s}`);
          }
          if (!s.startsWith('blob:')) throw new Error('primary still blocked');
        },
      });
      const engine2 = new AudioEngine({
        createContext: () => h2.ctx,
        workletUrl: 'tauri://localhost/fmWorklet.js',
        workletFallbackSource: 'registerProcessor("fire-sharker-fm", class {});',
        sequencerTimers: null,
      });
      await expect(engine2.init()).rejects.toThrow('transient fail');
      expect(revokedBlobs).toEqual(['blob:test-1', 'blob:test-2']);

      // Retry after cleared initPromise succeeds cleanly!
      attempt = 1;
      await engine2.init();
      expect(revokedBlobs).toEqual(['blob:test-1', 'blob:test-2', 'blob:test-3']);
      await engine2.dispose();
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('Classic OST streaming: enforces 1.0x playbackRate lock, override gain, stale-fetch race guard, pause/resume offset preservation, prewarm cache, and silent FM fallback', async () => {
    expect(isClassicTrackId('bgm_classic_s1')).toBe(true);
    expect(isClassicTrackId('bgm_classic_clear')).toBe(true);
    expect(isClassicTrackId('bgm_classic_gameover')).toBe(true);
    expect(isClassicTrackId('bgm_sector1')).toBe(false);
    expect(isClassicTrackId('bgm_victory')).toBe(false);
    expect(isClassicTrackId(null)).toBe(false);

    const { ctx, rawCtx, sources, gains } = makeFakeContext({
      currentTime: 0,
      decodeAudioData: async (buf) => ({ byteLength: buf.byteLength, duration: 100 }) as unknown as AudioBuffer,
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchedUrls: string[] = [];
    const slowResolvers: ((res: Response) => void)[] = [];

    stubWorkletNode();

    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      const url = String(input);
      fetchedUrls.push(url);
      if (url.includes('missing')) {
        return Promise.resolve(new Response(null, { status: 404 }));
      }
      if (url.includes('slow_s1')) {
        return new Promise<Response>((resolve) => {
          slowResolvers.push(resolve);
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(32),
      } as unknown as Response);
    });

    try {
      const engine = new AudioEngine({
        createContext: () => ctx,
        workletUrl: 'data:text/javascript,',
        sequencerTimers: null,
        maxDecodedCache: 7,
      });
      await engine.unlock();

      // 1. Stale-fetch race guard: slow bgm_classic_s1 starts fetching, then caller rapidly switches to bgm_classic_s2.
      engine.setTrackOverride('bgm_classic_s1', {
        url: '/audio/classic/slow_s1.ogg',
        loop: true,
        loopStartSec: 10,
        loopEndSec: 90,
        gain: 0.82,
      });
      engine.setTrackOverride('bgm_classic_s2', {
        url: '/audio/classic/bgm_classic_s2.ogg',
        loop: true,
        loopStartSec: 2,
        loopEndSec: 45,
        gain: 0.82,
      });
      engine.setTrackOverride('bgm_classic_s3', {
        url: '/audio/classic/missing_s3.ogg',
        loop: true,
        gain: 0.82,
      });

      rawCtx.currentTime = 1.0;
      engine.playMusic('bgm_classic_s1');
      // Switch to s2 BEFORE slow_s1 resolves!
      rawCtx.currentTime = 1.5;
      engine.playMusic('bgm_classic_s2');
      await flushMicrotasks(10);
      expect(sources).toHaveLength(1);
      const s2Src = sources[0]!;
      expect(s2Src.loop).toBe(true);
      expect(s2Src.loopStart).toBe(2);
      expect(s2Src.loopEnd).toBe(45);
      // Override gain (0.82) applied cleanly on streamGain.
      expect(gains[gains.length - 1]!.gain.value).toBeCloseTo(0.82, 6);

      // Now let the stale slow_s1 fetch resolve — it MUST NOT start a new AudioBufferSourceNode or stop s2!
      expect(slowResolvers).toHaveLength(1);
      slowResolvers[0]!({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(64),
      } as unknown as Response);
      await flushMicrotasks(10);
      expect(sources).toHaveLength(1);
      expect(s2Src.stopped).toBe(false);

      // 2. Classic 1.0x playbackRate lock: calling setTempoScale(1.25) NEVER speeds up Classic streaming audio!
      engine.setTempoScale(1.25);
      expect(s2Src.playbackRate.value).toBe(1);

      // Switching to s1 now hits the decoded cache instantaneously (zero re-fetch!) and STILL stays locked at 1.0x!
      const fetchesBeforeS1Reuse = fetchedUrls.length;
      rawCtx.currentTime = 5.0;
      engine.playMusic('bgm_classic_s1');
      await flushMicrotasks(10);
      expect(fetchedUrls.length).toBe(fetchesBeforeS1Reuse);
      expect(sources).toHaveLength(2);
      const s1Src = sources[1]!;
      expect(s1Src.playbackRate.value).toBe(1);
      expect(s1Src.loopStart).toBe(10);
      expect(s1Src.loopEnd).toBe(90);

      // 3. Pause / resume exact offset preservation (including wrap across loopEndSec -> loopStartSec)!
      // s1 started at currentTime=5.0 (offset 0), advance to currentTime=100.0 => elapsed=95.0s
      // With loop [10..90] (length 80s): 10 + ((95 - 10) % 80) = 15.0s!
      rawCtx.currentTime = 100.0;
      engine.pauseMusic();
      expect(s1Src.stopped).toBe(true);
      expect(engine.streamOffsetSec).toBeCloseTo(15.0, 6);

      // Advance clock 30s while paused — resume MUST start from exact saved offset 15.0s!
      rawCtx.currentTime = 130.0;
      engine.resumeMusic();
      await flushMicrotasks(10);
      expect(sources).toHaveLength(3);
      const resumedSrc = sources[2]!;
      expect(resumedSrc.startArgs).toEqual([[0, 15]]);
      expect(resumedSrc.playbackRate.value).toBe(1);

      // Blur suspend/resume also preserves exact offset!
      rawCtx.currentTime = 134.25; // +4.25s => 19.25s
      await engine.suspendForBlur();
      expect(engine.streamOffsetSec).toBeCloseTo(19.25, 6);
      rawCtx.currentTime = 150.0;
      await engine.resumeFromBlur();
      await flushMicrotasks(10);
      expect(sources).toHaveLength(4);
      expect(sources[3]!.startArgs).toEqual([[0, 19.25]]);

      // 3b. Council P1 regression: switching tracks while blurred MUST start the newly requested track cleanly once on focus!
      rawCtx.currentTime = 155.0;
      await engine.suspendForBlur();
      const sourcesBeforeBlurSwitch = sources.length;
      engine.playMusic('bgm_classic_s2'); // requested while suspended/blurred
      await flushMicrotasks(10);
      expect(sources.length).toBe(sourcesBeforeBlurSwitch); // stays silent while blurred
      rawCtx.currentTime = 160.0;
      await engine.resumeFromBlur();
      await flushMicrotasks(10);
      expect(sources.length).toBe(sourcesBeforeBlurSwitch + 1); // bgm_classic_s2 started EXACTLY once!
      expect(engine.sequencer.currentTrack).toBe('bgm_classic_s2');
      expect(engine.sequencer.state).toBe('playing');
      expect(engine.sequencer.isStreaming).toBe(true);
      expect(sources[sources.length - 1]!.startArgs).toEqual([[undefined, undefined]]);
      expect(sources[sources.length - 1]!.playbackRate.value).toBe(1);

      // 4. Clean automatic FM fallback on fetch 404 with ZERO noisy console.warn in Vitest!
      engine.playMusic('bgm_classic_s3');
      await flushMicrotasks(10);
      expect(warnSpy).not.toHaveBeenCalled();
      expect(engine.sequencer.currentTrack).toBe('bgm_classic_s3');
      expect(engine.sequencer.isStreaming).toBe(false);
      expect(engine.sequencer.state).toBe('playing');

      // 5. prewarmTrack() caches a track without starting playback, and maxDecodedCache: 7 retains all cached buffers!
      engine.setTrackOverride('bgm_classic_s4', { url: '/audio/classic/bgm_classic_s4.ogg', loop: true });
      const sourcesBeforePrewarm = sources.length;
      expect(await engine.prewarmTrack('bgm_classic_s4')).toBe(true);
      expect(sources.length).toBe(sourcesBeforePrewarm);
      expect(engine.decodedCacheKeys).toContain('/audio/classic/bgm_classic_s4.ogg');
      expect(engine.decodedCacheKeys).toContain('/audio/classic/slow_s1.ogg');
      expect(engine.decodedCacheKeys).toContain('/audio/classic/bgm_classic_s2.ogg');

      await engine.dispose();
    } finally {
      warnSpy.mockRestore();
    }
  });
});

describe('AudioEngine event routing, pause ducking & wreck clock', () => {
  const sfxCues = (posted: readonly WorkletInMessage[]) =>
    posted.flatMap(m => m.type === 'batch' ? m.messages : [m]).filter(m => m.type === 'sfxTrigger');

  async function withWorklet(check: (
    engine: AudioEngine, posted: WorkletInMessage[], fakeCtx: { currentTime: number }, gains: { value: number }[],
  ) => Promise<void>): Promise<void> {
    const posted: WorkletInMessage[] = [];
    stubWorkletNode((msg) => posted.push(msg));
    const h = makeFakeContext({ currentTime: 10 });
    const engine = new AudioEngine({ createContext: () => h.ctx, workletUrl: 'stub', sequencerTimers: null });
    await engine.unlock();
    preloadAllTracks(engine);
    try {
      await check(engine, posted, h.rawCtx, h.gains.map((g) => g.gain));
    } finally {
      await engine.dispose();
    }
  }

  it('ducks only the music during game pause, preserving transport, mute and live volume changes', async () => {
    await withWorklet(async (engine, _posted, _ctx, gains) => {
      const [master, , music, sfx] = gains;
      engine.playMusic('bgm_sector1');
      engine.setPauseDucked(true);
      expect(engine.sequencer.state).toBe('playing');
      expect(music!.value).toBeCloseTo(0.7 * 10 ** (-8 / 20));
      expect(sfx!.value).toBe(0.9);
      engine.setVolumes({ muted: true, music: 0.5 });
      expect(music!.value).toBeCloseTo(0.5 * 10 ** (-8 / 20));
      engine.setPauseDucked(false);
      expect(master!.value).toBe(0);
      expect(music!.value).toBe(0.5);
    });
  });

  it('keeps proc variants on the normal muted and reduced SFX path and ignores blurred events', async () => {
    await withWorklet(async (engine, posted, _ctx, gains) => {
      const [master, , , sfx] = gains;
      const event = ev('evolution_proc', { kind: 'breach_beacon' });
      engine.setMuted(true);
      engine.handleEvents([event]);
      expect(master?.value).toBe(0);
      engine.setVolumes({ muted: false, sfx: 0.25 });
      engine.handleEvents([event]);
      expect(master?.value).toBeGreaterThan(0);
      expect(sfx?.value).toBe(0.25);
      const cues = sfxCues(posted);
      expect(cues).toMatchObject([{ sfx: 'sector_start', pitch: -5 }, { sfx: 'sector_start', pitch: -5 }]);
      await engine.suspendForBlur();
      posted.length = 0;
      engine.handleEvents([ev('boss_attack_cue', { kind: 'charge_lunge' })]);
      expect(posted).toEqual([]);
    });
  });

  it('keeps UI and blur off the wreck clock and resumes without replaying skipped beats', async () => {
    await withWorklet(async (engine, posted, ctx) => {
      engine.handleEvents([ev('boss_defeated'), ev('sector_cleared')], { tick: 100, age: 0 });
      ctx.currentTime += 20;
      engine.playUi('ui_nav');
      engine.handleEvents([], { tick: 120, age: 12 });
      engine.handleEvents([], { tick: 121, age: 12 });
      await engine.suspendForBlur();
      engine.handleEvents([], { tick: 136, age: 28 });
      await engine.resumeFromBlur();
      engine.handleEvents([], { tick: 137, age: 29 });
      engine.handleEvents([], { tick: 152, age: 44 });
      engine.handleEvents([], { tick: 176, age: 68 });
      engine.handleEvents([], { tick: 184, age: 76 });
      const cues = sfxCues(posted);
      expect(cues.map(m => m.sfx)).toEqual(['boss_impact', 'ui_nav', 'boss_blast_1', 'boss_blast_3', 'boss_reactor', 'sector_clear']);
    });
  });

  it('AudioEngine.clearPendingDelayed() cancels the reactor and fanfare on abort', async () => {
    await withWorklet(async (engine, posted, ctx) => {
      engine.handleEvents([ev('boss_defeated'), ev('sector_cleared')], { tick: 1, age: 0 });
      engine.clearPendingDelayed();
      ctx.currentTime += 2;
      engine.playUi('ui_nav');
      engine.handleEvents([], { tick: 77, age: 68 });
      engine.handleEvents([], { tick: 85, age: 76 });
      const cues = sfxCues(posted);
      expect(cues.map(m => m.sfx)).toEqual(['boss_impact', 'ui_nav']);
    });
  });
});
