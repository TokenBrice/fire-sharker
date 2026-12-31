// @vitest-environment jsdom
/**
 * P1-1 regression suite: overlapping per-stage sprite pack and stage tile kit loads.
 *
 * Verifies that out-of-order async completion (stage A finishes AFTER stage C) can never
 * overwrite stage C's mounted sprite packs or stage tile terrain — across overlapping
 * `prepareSector()` calls, Classic <-> Core campaign switches, pre-mount `prepareSector()`,
 * and rapid dispose / retry / new-sortie renderer lifecycles.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PixiRenderer } from '@render/renderer';
import {
  consumeV8StagePackBundle,
  prefetchV8StagePacks,
  setV8PackRetryDelayMsForTest,
  v8StagePacksPending,
  loadV8CorePacks,
  loadV8StagePacks,
  peekV8StagePackBundle,
  resetV8PackCacheForTest,
  setV8PackLoaderForTest,
  stagePackDirsForSector,
  type V8LoadedPack,
} from '@render/sprites/v8Packs';
import type { AtlasBakedInput, SpriteManifestV1 } from '@render/sprites/atlas';
import {
  consumeStageTileData,
  prefetchStageTiles,
  releaseStageTileCaches,
  setStageTileRetryDelayMsForTest,
  stageTileKitPending,
  stageJsonLoader,
  decodedStageTileSector,
  loadStageTiles,
  peekStageTileData,
  registerStageTileKit,
  stageTileKit,
  type CoreStageMapJson,
  type StageMapJson,
  type StageTileKitDef,
  type StageTileSources,
  type StageTilesetJson,
} from '@render/terrain/stageTiles/registry';
import { StageTileField } from '@render/terrain/stageTiles/stageTileField';
import { CoreStageTileField } from '@render/terrain/stageTiles/coreStageTileField';
import { STAGE_LANDMARK_PACK_MAX_ATTEMPTS, StageTileOverlay } from '@render/terrain/stageTiles/stageTileOverlay';
import { Sector2OceanField } from '@render/terrain/sector2Ocean';

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(err: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function readJson<T>(rel: string): T {
  return JSON.parse(readFileSync(resolve(__dirname, '../..', rel), 'utf8')) as T;
}

/** Build a tiny valid V8LoadedPack for `dir` with a distinguishable sprite id and optional alias. */
function makeSyntheticPack(dir: string, replaces?: string): V8LoadedPack {
  const spriteId = `v8_test_${dir}`;
  const manifest: SpriteManifestV1 & {
    sprites: readonly (SpriteManifestV1['sprites'][number] & { replaces?: string })[];
  } = {
    version: 1,
    generator: 'test',
    image: 'sheet.png',
    sprites: [
      {
        id: spriteId,
        x: 0,
        y: 0,
        w: 4,
        h: 4,
        anchorX: 2,
        anchorY: 2,
        layer: 'L2_GroundUnits',
        pixelScale: 1,
        silhouette: false,
        tags: [],
        ...(replaces ? { replaces } : {}),
      },
    ],
  };
  const input: AtlasBakedInput = {
    id: spriteId,
    width: 4,
    height: 4,
    pixelScale: 1,
    anchorX: 0.5,
    anchorY: 0.5,
    layer: 'L2_GroundUnits',
    silhouette: false,
    rgba: new Uint8ClampedArray(4 * 4 * 4).fill(200),
  };
  return { dir, manifest, sprites: new Map([[spriteId, input]]) };
}

const CLASSIC_S8_SOURCES: StageTileSources = {
  tileset: readJson<StageTilesetJson>('assets/tiles/classic_s8/tileset.json'),
  map: readJson<StageMapJson>('assets/maps/classic_s8.json'),
};
const CORE_S5_SOURCES: StageTileSources = {
  tileset: readJson<StageTilesetJson>('assets/tiles/core_s5/tileset.json'),
  map: readJson<CoreStageMapJson>('assets/maps/core_s5.json'),
};
const CORE_S2_SOURCES: StageTileSources = {
  tileset: readJson<StageTilesetJson>('assets/tiles/core_s2/tileset.json'),
  map: readJson<CoreStageMapJson>('assets/maps/core_s2.json'),
};

describe('P1-1: overlapping stage-pack & stage-tile-kit load race', () => {
  const savedKits = new Map<string, StageTileKitDef>();

  function overrideKit(sectorId: string, load: () => Promise<StageTileSources>): void {
    const existing = stageTileKit(sectorId);
    if (existing && !savedKits.has(sectorId)) savedKits.set(sectorId, existing.def);
    if (!existing) throw new Error(`missing builtin kit for ${sectorId}`);
    registerStageTileKit({ ...existing.def, load });
  }

  afterEach(() => {
    releaseStageTileCaches();
    setStageTileRetryDelayMsForTest(null);
    setV8PackRetryDelayMsForTest(null);
    setV8PackLoaderForTest(null);
    resetV8PackCacheForTest();
    for (const [, def] of savedKits) registerStageTileKit(def);
    savedKits.clear();
    vi.restoreAllMocks();
  });

  it.each(['consume', 'pending'])('keeps promoted packs after a delayed stage resolves via %s', async mode => {
    const gate = deferred<void>();
    setV8PackLoaderForTest(async dir => {
      if (dir === 'c8-boss') await gate.promise;
      return makeSyntheticPack(dir);
    });
    const slow = loadV8StagePacks('classic_s8');
    const id = 'classic_s3';
    prefetchV8StagePacks(id);
    await vi.waitFor(() => expect(peekV8StagePackBundle(id)).not.toBeNull());
    const warm = peekV8StagePackBundle(id);
    if (mode === 'consume') expect(consumeV8StagePackBundle(id)).toBe(warm);
    else expect(v8StagePacksPending(id)).toBeNull();
    gate.resolve();
    await slow;
    expect(peekV8StagePackBundle(id)).toBe(warm);
    const renderer = new PixiRenderer({ baked: new Map() });
    renderer.dispose();
    expect(peekV8StagePackBundle(id)).toBeNull();
  });

  it('reuses successful non-shared sheets when a partial prefetch needs a retry', async () => {
    const calls = new Map<string, number>();
    setV8PackRetryDelayMsForTest(0);
    setV8PackLoaderForTest(async dir => {
      const n = (calls.get(dir) ?? 0) + 1;
      calls.set(dir, n);
      return dir === 'c8-boss' && n <= 3 ? null : makeSyntheticPack(dir);
    });
    prefetchV8StagePacks('classic_s8');
    const bundle = await loadV8StagePacks('classic_s8');
    expect(bundle?.dirs).toEqual(stagePackDirsForSector('classic_s8'));
    expect(calls.get('c8-boss')).toBe(4);
    expect(calls.get('classic_s8-landmarks')).toBe(1);
  });

  it('releases c1-boss between its two stages instead of pinning it', async () => {
    const load = vi.fn(async (dir: string) => makeSyntheticPack(dir));
    setV8PackLoaderForTest(load);
    for (const id of ['classic_s1', 'classic_s2', 'classic_s6']) await loadV8StagePacks(id);
    expect(stagePackDirsForSector('classic_s1')).toContain('c1-boss');
    expect(stagePackDirsForSector('classic_s6')).toContain('c1-boss');
    expect(load.mock.calls.filter(([dir]) => dir === 'c1-boss')).toHaveLength(2);
  });

  it('promotes prefetched terrain, evicts outgoing data, and blocks superseded retries', async () => {
    const gate = deferred<StageTileSources>();
    const slow = vi.fn(() => gate.promise);
    const load = vi.fn(async () => CORE_S2_SOURCES);
    const id = 'sec_2_azure_armada';
    overrideKit('classic_s8', async () => CLASSIC_S8_SOURCES);
    overrideKit('sec_5_frostbound_perimeter', slow);
    overrideKit(id, load);
    await loadStageTiles('classic_s8');
    const delayed = loadStageTiles('sec_5_frostbound_perimeter');
    prefetchStageTiles(id);
    await vi.waitFor(() => expect(consumeStageTileData(id)).not.toBeNull());
    expect(stageTileKitPending(id)).toBeNull();
    expect(peekStageTileData('classic_s8')).toBeNull();
    gate.reject(new Error('superseded'));
    expect(await delayed).toBeNull();
    expect(slow).toHaveBeenCalledOnce();
    expect(await loadStageTiles(id)).toBe(peekStageTileData(id));
    expect(load).toHaveBeenCalledOnce();
    releaseStageTileCaches();
    expect(decodedStageTileSector()).toBeNull();
  });

  it('rejects an empty palette in both cache paths and retries the same sector with valid data', async () => {
    const id = 'classic_s8';
    const bad = { ...CLASSIC_S8_SOURCES, tileset: { ...CLASSIC_S8_SOURCES.tileset, colors: [] } };
    const load = vi.fn<StageTileKitDef['load']>().mockResolvedValue(bad);
    overrideKit(id, load);
    setStageTileRetryDelayMsForTest(0);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    prefetchStageTiles(id);
    expect(await loadStageTiles(id)).toBeNull();
    expect(consumeStageTileData(id)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();

    load.mockResolvedValue(CLASSIC_S8_SOURCES);
    const recovered = await loadStageTiles(id);
    expect(recovered?.palette32.length).toBe(CLASSIC_S8_SOURCES.tileset.colors.length + 1);
    expect(peekStageTileData(id)).toBe(recovered);
  });

  it('ignores unknown kits and aborts the sibling fetch on a fast failure', async () => {
    overrideKit('classic_s8', async () => CLASSIC_S8_SOURCES);
    const pending = loadStageTiles('classic_s8');
    await loadStageTiles('unknown');
    expect(await pending).toBe(peekStageTileData('classic_s8'));
    const fetchMock = vi.fn((url: string, _opts: RequestInit) => url === '/bad'
      ? Promise.resolve({ ok: false, status: 404 }) : new Promise<never>(() => {}));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(stageJsonLoader('/bad', '/pending')()).rejects.toThrow('HTTP 404');
      expect(fetchMock.mock.calls[1]![1].signal!.aborted).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not let a released stage request overwrite a new renderer loading the same ID', async () => {
    const id = 'classic_s8';
    const gate = deferred<void>();
    let old = true;
    setV8PackLoaderForTest(async dir => {
      if (old) await gate.promise;
      return makeSyntheticPack(dir);
    });
    const delayed = loadV8StagePacks(id);
    const renderer = new PixiRenderer({ baked: new Map() });
    renderer.dispose();
    old = false;
    const winner = await loadV8StagePacks(id);
    gate.resolve();
    await delayed;
    expect(winner).not.toBeNull();
    expect(peekV8StagePackBundle(id)).toBe(winner);
  });

  it('v8Packs: out-of-order loadV8StagePacks(A) finishing after loadV8StagePacks(C) does not overwrite C', async () => {
    const gateA = deferred<void>();
    setV8PackLoaderForTest(async (dir) => {
      if (dir === 'c8-boss' || dir === 'classic_s8-landmarks') await gateA.promise;
      return makeSyntheticPack(dir);
    });

    const pA = loadV8StagePacks('classic_s8');
    const pC = loadV8StagePacks('sec_5_frostbound_perimeter');

    const bundleC = await pC;
    expect(bundleC?.dirs).toEqual(stagePackDirsForSector('sec_5_frostbound_perimeter'));
    expect(peekV8StagePackBundle('sec_5_frostbound_perimeter')).toBe(bundleC);

    // Older stage A now resolves LAST.
    gateA.resolve();
    const bundleA = await pA;
    expect(bundleA?.dirs).toEqual(stagePackDirsForSector('classic_s8'));

    // The shared decoded-stage slot must still belong to C, never overwritten by stale A.
    expect(peekV8StagePackBundle('sec_5_frostbound_perimeter')).toBe(bundleC);
    expect(peekV8StagePackBundle('classic_s8')).toBeNull();
  });

  it('stageTiles/registry: out-of-order loadStageTiles(A) finishing after loadStageTiles(C) does not overwrite C', async () => {
    const gateA = deferred<StageTileSources>();
    const gateC = deferred<StageTileSources>();
    overrideKit('classic_s8', () => gateA.promise);
    overrideKit('sec_5_frostbound_perimeter', () => gateC.promise);

    const pA = loadStageTiles('classic_s8');
    const pC = loadStageTiles('sec_5_frostbound_perimeter');

    gateC.resolve(CORE_S5_SOURCES);
    const dataC = await pC;
    expect(dataC?.sectorId).toBe('sec_5_frostbound_perimeter');
    expect(decodedStageTileSector()).toBe('sec_5_frostbound_perimeter');

    gateA.resolve(CLASSIC_S8_SOURCES);
    const dataA = await pA;
    expect(dataA?.sectorId).toBe('classic_s8');

    // Module-global decoded tile slot must remain C.
    expect(decodedStageTileSector()).toBe('sec_5_frostbound_perimeter');
    expect(peekStageTileData('sec_5_frostbound_perimeter')).toBe(dataC);
    expect(peekStageTileData('classic_s8')).toBeNull();
  });

  it('PixiRenderer.prepareSector: overlapping Classic S8 -> Core S5 with A packs finishing before C tiles still mounts ALL C packs and CoreStageTileField', async () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const gateAPacks = deferred<void>();
    const gateCTiles = deferred<StageTileSources>();

    setV8PackLoaderForTest(async (dir) => {
      if (dir === 'c8-boss' || dir === 'classic_s8-landmarks') await gateAPacks.promise;
      return makeSyntheticPack(dir, dir === 'core-s5-boss' ? 'enemy_cryo_interceptor' : undefined);
    });
    overrideKit('classic_s8', async () => CLASSIC_S8_SOURCES);
    overrideKit('sec_5_frostbound_perimeter', () => gateCTiles.promise);

    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s10' });

      // Start overlapping prepares: A (classic_s8) then C (sec_5_frostbound_perimeter).
      const pA = Promise.resolve(renderer.prepareSector('classic_s8', 0));
      const pC = Promise.resolve(renderer.prepareSector('sec_5_frostbound_perimeter', 0));

      // Let C's packs resolve immediately while C's tile kit is still pending.
      await Promise.resolve();
      await Promise.resolve();

      // Now release A's slow packs so A finishes completely while C is still waiting on its tile kit.
      gateAPacks.resolve();
      await pA;

      // Finally release C's tile kit so C's executeSectorSwap runs.
      gateCTiles.resolve(CORE_S5_SOURCES);
      await pC;

      expect(renderer.currentSectorId).toBe('sec_5_frostbound_perimeter');
      expect(renderer.getTerrainField()).toBeInstanceOf(CoreStageTileField);
      const diag = renderer.getRenderDiagnostics();
      expect(diag.stageTileTerrainActive).toBe(true);
      expect(diag.v8LoadedPacks).toEqual(stagePackDirsForSector('sec_5_frostbound_perimeter'));
      const hybrid = renderer.getHybridAtlas()!;
      expect(hybrid.activeSectorId).toBe('sec_5_frostbound_perimeter');
      expect(hybrid.has('v8_test_core-s5-boss')).toBe(true);
      expect(hybrid.has('v8_test_core_s5-landmarks')).toBe(true);
      expect(hybrid.has('enemy_cryo_interceptor')).toBe(true);
      expect(hybrid.has('v8_test_c8-boss')).toBe(false);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('PixiRenderer.prepareSector: reverse tile-kit race (Core S5 -> Classic S8 where S5 tiles land after S8 tiles) mounts Classic StageTileField and S8 packs', async () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const gateATiles = deferred<StageTileSources>();
    const gateCPacks = deferred<void>();

    setV8PackLoaderForTest(async (dir) => {
      if (dir === 'c8-boss') await gateCPacks.promise;
      return makeSyntheticPack(dir);
    });
    overrideKit('sec_5_frostbound_perimeter', () => gateATiles.promise);
    overrideKit('classic_s8', async () => CLASSIC_S8_SOURCES);

    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'sec_1_emerald_foothills' });

      const pCore = Promise.resolve(renderer.prepareSector('sec_5_frostbound_perimeter', 0));
      const pClassic = Promise.resolve(renderer.prepareSector('classic_s8', 0));

      // Classic S8 tiles resolve first, then Core S5 tiles resolve while Classic S8 is still awaiting packs.
      await Promise.resolve();
      await Promise.resolve();
      gateATiles.resolve(CORE_S5_SOURCES);
      await pCore;

      // Now Classic S8 packs resolve and swap runs.
      gateCPacks.resolve();
      await pClassic;

      expect(renderer.currentSectorId).toBe('classic_s8');
      expect(renderer.getTerrainField()).toBeInstanceOf(StageTileField);
      const diag = renderer.getRenderDiagnostics();
      expect(diag.stageTileTerrainActive).toBe(true);
      expect(diag.v8LoadedPacks).toEqual(stagePackDirsForSector('classic_s8'));
      const hybrid = renderer.getHybridAtlas()!;
      expect(hybrid.has('v8_test_c8-boss')).toBe(true);
      expect(hybrid.has('v8_test_classic_s8-landmarks')).toBe(true);
      expect(hybrid.has('v8_test_core-s5-boss')).toBe(false);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('pre-mount prepareSector supersede & rapid dispose + new sortie mount the winning stage cleanly', async () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const gateA = deferred<void>();
    const gateATiles = deferred<StageTileSources>();

    setV8PackLoaderForTest(async (dir) => {
      if (dir === 'c8-boss') await gateA.promise;
      return makeSyntheticPack(dir);
    });
    overrideKit('classic_s8', () => gateATiles.promise);
    overrideKit('sec_5_frostbound_perimeter', async () => CORE_S5_SOURCES);
    overrideKit('sec_2_azure_armada', async () => CORE_S2_SOURCES);

    // 1. Pre-mount supersede: prepare(A) then prepare(C) before mountRuntimeResources(); C resolves before A.
    const r1 = new PixiRenderer({ latencyMarker: false });
    try {
      const pA = Promise.resolve(r1.prepareSector('classic_s8', 0));
      const pC = Promise.resolve(r1.prepareSector('sec_5_frostbound_perimeter', 0));
      await pC;
      r1.mountRuntimeResources();
      expect(r1.currentSectorId).toBe('sec_5_frostbound_perimeter');
      expect(r1.getTerrainField()).toBeInstanceOf(CoreStageTileField);
      expect(r1.getRenderDiagnostics().v8LoadedPacks).toEqual(stagePackDirsForSector('sec_5_frostbound_perimeter'));

      // Abort / dispose r1 while classic_s8 is still in flight, then launch a fresh renderer for sec_2_azure_armada.
      r1.dispose();

      const r2 = new PixiRenderer({ latencyMarker: false });
      try {
        r2.mountRuntimeResources({ initialSectorId: 'classic_s1' });
        const pNew = Promise.resolve(r2.prepareSector('sec_2_azure_armada', 0));
        // Now release old r1's pending classic_s8 loads mid-flight.
        gateA.resolve();
        gateATiles.resolve(CLASSIC_S8_SOURCES);
        await Promise.all([pA, pNew]);

        expect(r2.currentSectorId).toBe('sec_2_azure_armada');
        expect(r2.getTerrainField()).toBeInstanceOf(CoreStageTileField);
        expect(r2.getRenderDiagnostics().stageTileTerrainActive).toBe(true);
        expect(r2.getRenderDiagnostics().v8LoadedPacks).toEqual(stagePackDirsForSector('sec_2_azure_armada'));
        expect(r2.getHybridAtlas()!.has('v8_test_core-s2-boss')).toBe(true);
      } finally {
        r2.dispose();
      }
    } finally {
      r1.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('P2-4: transient failures in sharedPackCache and coreBundlePromise are not memoized and recover on retry', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      let failTransient = true;
      setV8PackLoaderForTest(async (dir) => {
        if (failTransient && (dir === 's2-ground' || dir === 'v7-planes-jets' || dir === 'v7-planes-props' || dir === 's2-small')) {
          return null;
        }
        return makeSyntheticPack(dir);
      });

      // 1. Core bundle fails completely -> returns null and does NOT memoize null.
      expect(await loadV8CorePacks()).toBeNull();

      // 2. Stage load encounters transient failure in shared pack `s2-ground` -> partial bundle returned, NOT pinned.
      const partial = await loadV8StagePacks('classic_s2');
      expect(partial?.dirs).not.toContain('s2-ground');
      expect(peekV8StagePackBundle('classic_s2')).toBeNull();

      // 3. Transient network error clears -> both core and shared stage packs retry and succeed cleanly.
      failTransient = false;
      const coreOk = await loadV8CorePacks();
      expect(coreOk?.dirs).toEqual(['s2-small', 'v7-planes-jets', 'v7-planes-props']);

      const stageOk = await loadV8StagePacks('classic_s2');
      expect(stageOk?.dirs).toEqual(stagePackDirsForSector('classic_s2'));
      expect(peekV8StagePackBundle('classic_s2')).toBe(stageOk);
    } finally {
      warn.mockRestore();
    }
  });

  it('N07-6: threads AbortSignal from withLoadTimeout into pack loader attempts', async () => {
    const signals: Array<AbortSignal | undefined> = [];
    setV8PackLoaderForTest(async (dir, signal) => {
      signals.push(signal);
      return makeSyntheticPack(dir);
    });
    const bundle = await loadV8StagePacks('classic_s2');
    expect(bundle).not.toBeNull();
    expect(signals.length).toBeGreaterThan(0);
    for (const sig of signals) {
      expect(sig).toBeInstanceOf(AbortSignal);
      expect(sig!.aborted).toBe(false);
    }
  });

  it('R2-Opus #2: StageTileOverlay caps persistent 404 landmark pack retries with backoff and resets on invalidate/reset', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let nowMs = 10_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => nowMs);
    overrideKit('sec_2_azure_armada', async () => CORE_S2_SOURCES);
    const data = (await loadStageTiles('sec_2_azure_armada'))!;
    const fetchMock = vi.fn(async () => ({ ok: false, status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    const field = new CoreStageTileField(new Sector2OceanField('sec_2_azure_armada'), data);
    field.observeTimeline('sec_2_azure_armada', 0, 0);
    const overlay = new StageTileOverlay(field);
    const flush = async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
    };
    try {
      // Attempt 1 fails immediately
      overlay.update(0, 0, null);
      await flush();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledTimes(1);

      // Rapid subsequent frames inside backoff window must NOT re-fetch
      for (let f = 1; f <= 10; f++) {
        nowMs += 16;
        overlay.update(0, f, null);
      }
      await flush();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Advance past backoffs across 300 frames -> stays strictly capped at STAGE_LANDMARK_PACK_MAX_ATTEMPTS (3)
      for (let f = 11; f <= 310; f++) {
        nowMs += 1_000;
        overlay.update(0, f, null);
        await flush();
      }
      expect(fetchMock).toHaveBeenCalledTimes(STAGE_LANDMARK_PACK_MAX_ATTEMPTS);
      expect(warn).toHaveBeenCalledTimes(STAGE_LANDMARK_PACK_MAX_ATTEMPTS);

      // Explicit reset()/invalidate() clears retry counter and allows a fresh attempt
      overlay.reset();
      overlay.update(0, 311, null);
      await flush();
      expect(fetchMock).toHaveBeenCalledTimes(STAGE_LANDMARK_PACK_MAX_ATTEMPTS + 1);
    } finally {
      overlay.destroy();
      nowSpy.mockRestore();
      warn.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
