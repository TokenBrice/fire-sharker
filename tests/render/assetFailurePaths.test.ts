// @vitest-environment jsdom
/**
 * Wave 11 F4 — P1-A & P1-B regression suite:
 *  - Total sprite resolution with code-painted hazard-striped placeholder (`sprite_missing_placeholder`)
 *    and log-once-per-id (never throws from the render loop).
 *  - Bounded retry with backoff for sprite packs (`v8Packs.ts`) and stage tile kits (`stageTiles/registry.ts`).
 *  - No session-permanent failure caching (retry or re-entry re-attempts load).
 *  - Neutral mid-tone ground fill when a stage tile kit cannot load (never black).
 *  - `GameController` raises `sectorLoadError` overlay state (pausing stage start), recovers on `retrySectorLoad()`,
 *    allows degraded play via `continueWithDegradedAssets()`, and `SectorLoadErrorOverlay` wires all actions.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BufferImageSource, ImageSource, Rectangle, Sprite, Texture } from 'pixi.js';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameController } from '@app/gameController';
import type { GameActions } from '@app/hudStore';
import { MemoryStorageAdapterV4 } from '@platform/storageV4';
import {
  MISSING_SPRITE_PLACEHOLDER_ID,
  PixiRenderer,
  resolveAvailableEnemySprite,
} from '@render/renderer';
import { biomeForSector } from '@render/biomes';
import { rgbToHsv } from '@render/palette';
import { createHybridSpriteAtlas, sliceManifestSprites, type AtlasBakedInput, type SpriteAtlas, type SpriteManifestV1 } from '@render/sprites/atlas';
import { bakeCoreAtlasSprites } from '@render/sprites/proceduralBakery';
import {
  consumeV8StagePackBundle,
  corePackDirs,
  loadV8StagePacks,
  peekV8StagePackBundle,
  prefetchV8StagePacks,
  resetV8PackCacheForTest,
  setV8PackLoaderForTest,
  setV8PackRetryDelayMsForTest,
  stagePackDirsForSector,
  type V8LoadedPack,
  type V8LoadedPackBundle,
} from '@render/sprites/v8Packs';
import {
  loadStageTiles,
  peekStageTileData,
  registerStageTileKit,
  setStageTileRetryDelayMsForTest,
  stageTileKit,
  type StageMapJson,
  type CoreStageMapJson,
  type StageTileKitDef,
  type StageTileSources,
  type StageTilesetJson,
} from '@render/terrain/stageTiles/registry';
import { StageTileOverlay } from '@render/terrain/stageTiles/stageTileOverlay';
import { StageTileField, type StageTileTerrain } from '@render/terrain/stageTiles/stageTileField';
import { paintNeutralGroundRows } from '@render/terrain/terrainRibbon';
import { FX_SCALE } from '@sim/constants';
import { createWorldState } from '@sim/state/world';
import { SectorLoadErrorOverlay } from '../../src/ui/overlays/SectorLoadErrorOverlay';
import { activeOverlay } from '../../src/ui/overlays/visibility';
import { createV07WorldInit } from '../sim/bots/campaignBots';
import { decodePng } from '../../tools/gfx/png.mjs';
import { makeHudSnapshot } from '../ui/hudFixture';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function readJson<T>(rel: string): T {
  return JSON.parse(readFileSync(resolve(__dirname, '../..', rel), 'utf8')) as T;
}

function makeSyntheticPack(dir: string): V8LoadedPack {
  const spriteId = `v8_failtest_${dir}`;
  const manifest: SpriteManifestV1 = {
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

const CLASSIC_S3_SOURCES: StageTileSources = {
  tileset: readJson<StageTilesetJson>('assets/tiles/classic_s3/tileset.json'),
  map: readJson<StageMapJson>('assets/maps/classic_s3.json'),
};

describe('P1-A & P1-B: graceful pack-load and tile-kit failure paths', () => {
  const savedKits = new Map<string, StageTileKitDef>();
  let mountedRoot: Root | null = null;
  let mountedHost: HTMLDivElement | null = null;

  function overrideKit(sectorId: string, load: (signal?: AbortSignal) => Promise<StageTileSources>): void {
    const existing = stageTileKit(sectorId);
    if (existing && !savedKits.has(sectorId)) savedKits.set(sectorId, existing.def);
    if (!existing) throw new Error(`missing builtin kit for ${sectorId}`);
    registerStageTileKit({ ...existing.def, load });
  }

  afterEach(() => {
    setV8PackLoaderForTest(null);
    setV8PackRetryDelayMsForTest(null);
    setStageTileRetryDelayMsForTest(null);
    resetV8PackCacheForTest();
    for (const [, def] of savedKits) registerStageTileKit(def);
    savedKits.clear();
    if (mountedRoot) {
      act(() => mountedRoot!.unmount());
      mountedRoot = null;
    }
    if (mountedHost) {
      mountedHost.remove();
      mountedHost = null;
    }
    vi.restoreAllMocks();
  });

  it('P1-A: resolveAvailableEnemySprite is total (no dead legacy fallbacks) and drawEnemies draws hazard placeholder at unit bounds logging once per id', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const core = bakeCoreAtlasSprites({ includeNormals: false });
    const placeholder = core.get(MISSING_SPRITE_PLACEHOLDER_ID);
    expect(placeholder).toBeDefined();
    expect(placeholder!.width).toBe(32);
    expect(placeholder!.height).toBe(32);

    const hybrid = createHybridSpriteAtlas(core, { includeNormals: false });
    try {
      expect(resolveAvailableEnemySprite(hybrid, 'enemy_tank_light')).toBe(MISSING_SPRITE_PLACEHOLDER_ID);
      expect(resolveAvailableEnemySprite(hybrid, 'enemy_gunboat')).toBe(MISSING_SPRITE_PLACEHOLDER_ID);
      expect(resolveAvailableEnemySprite(hybrid, 'drone_flank')).toBe('drone_flank');
    } finally {
      hybrid.destroy();
    }

    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s3' });
      const world = createWorldState({
        ...createV07WorldInit({
          contentHash: 1,
          seed: 7,
          mode: 'solo',
          sectorId: 'sec_1_emerald_foothills',
          weapons: ['wpn_spread', null],
          startWeaponLevel: 1,
          initialAutofire: [true, true],
        }),
        sectorIndex: 0,
      });
      const groundEn = world.pools.enemies[0]!;
      const airEn = world.pools.enemies[1]!;
      Object.assign(groundEn, {
        active: true,
        uid: 101,
        enemyId: 'enemy_light_tank',
        layer: 'ground',
        bossPartId: null,
        parentEnemyUid: -1,
        x: 100 * FX_SCALE,
        y: 120 * FX_SCALE,
        radiusFx: 12 * FX_SCALE,
        hpSub: 500,
        maxHpSub: 500,
      });
      Object.assign(airEn, {
        active: true,
        uid: 102,
        enemyId: 'enemy_torpedo_bomber',
        layer: 'air',
        bossPartId: null,
        parentEnemyUid: -1,
        x: 160 * FX_SCALE,
        y: 90 * FX_SCALE,
        radiusFx: 16 * FX_SCALE,
        hpSub: 500,
        maxHpSub: 500,
      });
      const priv = renderer as unknown as {
        atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>;
        contactShadowPool: { begin(): void; end(): void };
        groundFlashPool: { begin(): void; end(): void };
        airShadowPool: { begin(): void; end(): void };
        groundUnitPool: { used: number; sprites: { texture: unknown; width: number; height: number }[] };
        airUnitPool: { used: number; sprites: { texture: unknown; width: number; height: number }[] };
        drawEnemies(w: typeof world, alpha: number, atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>): void;
      };
      const atlas = priv.atlas;
      const placeholderTex = atlas.get(MISSING_SPRITE_PLACEHOLDER_ID);

      // Draw twice to assert no throw and log-once-per-id.
      for (let frame = 0; frame < 2; frame++) {
        priv.contactShadowPool.begin();
        priv.groundFlashPool.begin();
        priv.airShadowPool.begin();
        expect(() => priv.drawEnemies(world, 1, atlas)).not.toThrow();
        priv.contactShadowPool.end();
        priv.groundFlashPool.end();
        priv.airShadowPool.end();
      }

      expect(priv.groundUnitPool.used).toBe(1);
      expect(priv.groundUnitPool.sprites[0]!.texture).toBe(placeholderTex);
      expect(priv.groundUnitPool.sprites[0]!.width).toBe(12 * 2 * 2); // radius 12 -> 24 logical -> 48 @ 2x
      expect(priv.airUnitPool.used).toBe(1);
      expect(priv.airUnitPool.sprites[0]!.texture).toBe(placeholderTex);
      expect(priv.airUnitPool.sprites[0]!.width).toBe(16 * 2 * 2); // radius 16 -> 32 logical -> 64 @ 2x
      // Logged once per unique missing sprite id (2 ids across 2 frames = 2 warnings).
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      renderer.dispose();
    }
  });

  it('rejects an invalid manifest version without a backoff retry', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const dir = stagePackDirsForSector('classic_s8')[0]!;
    let calls = 0;
    setV8PackLoaderForTest(async name => {
      const pack = makeSyntheticPack(name);
      if (name === dir) {
        calls++;
        Object.assign(pack.manifest, { version: 2 });
      }
      return pack;
    });
    const bundle = await loadV8StagePacks('classic_s8');
    expect(calls).toBe(1);
    expect(bundle?.dirs).not.toContain(dir);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(dir), expect.objectContaining({ message: 'Unsupported manifest version' }));
  });

  it('rejects zero-size and out-of-sheet frames before creating atlas inputs', () => {
    const { manifest } = makeSyntheticPack('test');
    const bytes = new Uint8ClampedArray(4 * 4 * 4);
    for (const invalid of [{ w: 0 }, { h: 0 }, { x: -1 }, { y: -1 }, { x: 1 }, { y: 1 }, { h: NaN }]) {
      const sprites = [{ ...manifest.sprites[0]!, ...invalid }];
      expect(() => sliceManifestSprites({ ...manifest, sprites }, bytes, 4)).toThrow(/manifest frame/);
    }
  });

  it('P1-A: transient first-attempt pack failure retries and succeeds without raising an error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setV8PackRetryDelayMsForTest(0);
    setStageTileRetryDelayMsForTest(0);
    const attempts = new Map<string, number>();
    setV8PackLoaderForTest(async (dir) => {
      const n = (attempts.get(dir) ?? 0) + 1;
      attempts.set(dir, n);
      if (dir === 's2-ground' && n === 1) throw new Error('transient network drop');
      return makeSyntheticPack(dir);
    });
    overrideKit('classic_s3', async () => CLASSIC_S3_SOURCES);

    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      await expect(Promise.resolve(renderer.prepareSector('classic_s3', 0))).resolves.toBeUndefined();
      expect(attempts.get('s2-ground')).toBe(2);
      expect(renderer.getLastSectorLoadError()).toBeNull();
      expect(peekV8StagePackBundle('classic_s3')?.dirs).toEqual(stagePackDirsForSector('classic_s3'));
    } finally {
      renderer.dispose();
      warn.mockRestore();
    }
  });

  it('caches remapped landmark frames from both sources and releases only owned GPU copies', () => {
    const field = {
      originLogicalPx: 0,
      data: { landmarks: [], sectorId: 'sec_3_foundry_rail', palette32: new Uint32Array(1) },
      kit: { def: {}, options: { animateSea: false } },
      queryVisibleLandmarks(_min: number, _max: number, out: unknown[]) {
        out[0] = { id: 'v8_landmark_test', x: 0, y: 100, w: 1, h: 1 };
        return 1;
      },
    } as unknown as StageTileTerrain;
    const overlay = new StageTileOverlay(field);
    const rgba = [0x26, 0x96, 0x96, 255];
    const page = new Uint8ClampedArray([0, 0, 0, 0, ...rgba]);
    const frame = new Rectangle(1, 0, 1, 1);
    const packed = new Texture({ source: new BufferImageSource({ resource: page, width: 2, height: 1 }), frame });
    const atlas = { has: () => true, get: () => packed, entry: () => ({ pixelScale: 2 }) } as unknown as SpriteAtlas;
    const image = new Image(2, 1);
    const sheet = new ImageSource({ resource: image });
    const own = new Texture({ source: sheet, frame });
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
      drawImage, getImageData: () => ({ data: new Uint8ClampedArray(rgba) }),
    })) as unknown as HTMLCanvasElement['getContext']);
    const priv = overlay as unknown as { packTextures: Map<string, Texture>; landmarkSprites: Sprite[] };
    priv.packTextures = new Map([['v8p_lm_test', own]]);
    const draw = (source: SpriteAtlas | null) => {
      overlay.update(0, 0, source);
      return priv.landmarkSprites[0]!.texture;
    };
    try {
      overlay.setVision('deuteranopia');
      const mapped = draw(atlas);
      expect(mapped).not.toBe(packed);
      expect(mapped.source.scaleMode).toBe('nearest');
      expect(draw(atlas)).toBe(mapped);
      expect([...page.subarray(4)]).toEqual(rgba);
      const fallback = draw(null);
      expect(fallback).not.toBe(own);
      expect(fallback.source.resource).toEqual(mapped.source.resource);
      expect(draw(null)).toBe(fallback);
      expect(drawImage).toHaveBeenCalledExactlyOnceWith(image, 1, 0, 1, 1, 0, 0, 1, 1);
      const sources = overlay.getGpuSources();
      expect(sources).toHaveLength(2);
      overlay.setVision('off');
      expect(sources.every(source => source.destroyed)).toBe(true);
      expect(draw(atlas)).toBe(packed);
      expect(draw(null)).toBe(own);
      overlay.setVision('protanopia');
      const remapped = draw(atlas).source;
      overlay.detachAtlasTextures();
      expect(remapped.destroyed).toBe(true);
      expect(packed.source.destroyed).toBe(false);
    } finally {
      overlay.destroy();
      packed.destroy(true);
      sheet.destroy();
    }
  });

  it('keeps a mounted boss and its load status when a same-sector retry returns a strict subset', async () => {
    const missing = 'classic_s3-landmarks';
    let retry = false;
    setV8PackRetryDelayMsForTest(0);
    setV8PackLoaderForTest(async dir => dir === missing || (retry && dir === 'c3-boss') ? null : makeSyntheticPack(dir));
    overrideKit('classic_s3', async () => CLASSIC_S3_SOURCES);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      await renderer.prepareSector('classic_s3');
      const atlas = renderer.getHybridAtlas()!;
      const boss = atlas.get('v8_failtest_c3-boss');
      const priv = renderer as unknown as { v8StageBundle: V8LoadedPackBundle; executeSectorSwap(): void };
      const bundle = priv.v8StageBundle;
      const swap = vi.spyOn(priv, 'executeSectorSwap');
      retry = true;
      await renderer.prepareSector('classic_s3');
      expect(swap).not.toHaveBeenCalled();
      expect(priv.v8StageBundle).toBe(bundle);
      expect(renderer.getHybridAtlas()!.get('v8_failtest_c3-boss')).toBe(boss);
      expect(renderer.getLastSectorLoadError()?.failedPacks).toEqual([missing]);
    } finally {
      renderer.dispose();
    }
  });

  it('retries only missing core packs and preserves earlier successes in canonical order', async () => {
    const dirs = corePackDirs();
    let missing = dirs[0];
    const resident = makeSyntheticPack(dirs[2]!);
    const calls: string[] = [];
    setV8PackRetryDelayMsForTest(0);
    setV8PackLoaderForTest(async dir => {
      calls.push(dir);
      if (dir === missing) return null;
      return dir === resident.dir ? resident : makeSyntheticPack(dir);
    });
    overrideKit('classic_s3', async () => CLASSIC_S3_SOURCES);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      const priv = renderer as unknown as { v8CoreLoadAttempted: boolean; v8CoreBundle: V8LoadedPackBundle };
      priv.v8CoreLoadAttempted = true;
      await renderer.prepareSector('classic_s3');
      expect(renderer.getLastSectorLoadError()?.failedPacks).toEqual([missing]);
      missing = dirs[1];
      await renderer.prepareSector('classic_s3');
      expect(renderer.getLastSectorLoadError()).toBeNull();
      expect(new Set(priv.v8CoreBundle.dirs)).toEqual(new Set(dirs));
      expect(priv.v8CoreBundle.dirs).toHaveLength(dirs.length);
      for (const dir of dirs) expect(calls.filter(d => d === dir)).toHaveLength(dir === dirs[0] ? 4 : 1);
      expect(priv.v8CoreBundle.packs.find(p => p.dir === resident.dir)).toBe(resident);
      for (const [id, sprite] of resident.sprites) expect(priv.v8CoreBundle.sprites.get(id)).toBe(sprite);
      for (const dir of dirs) expect(renderer.getHybridAtlas()!.has(`v8_failtest_${dir}`)).toBe(true);
    } finally {
      renderer.dispose();
    }
  });

  it('unites alternating same-sector stage pack successes instead of dropping a mounted pack', async () => {
    const sector = 'sec_6_sky_citadel';
    const [first, second] = stagePackDirsForSector(sector);
    expect(first && second).toBeTruthy();
    let missing = first!;
    setV8PackRetryDelayMsForTest(0);
    setV8PackLoaderForTest(async (dir) => (dir === missing ? null : makeSyntheticPack(dir)));
    overrideKit(sector, async () => ({
      tileset: readJson<StageTilesetJson>('assets/tiles/core_s6/tileset.json'),
      map: readJson<CoreStageMapJson>('assets/maps/core_s6.json'),
    }));
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      await renderer.prepareSector(sector);
      expect(renderer.getLastSectorLoadError()?.failedPacks).toEqual([first]);
      expect(renderer.getHybridAtlas()!.has(`v8_failtest_${second}`)).toBe(true);
      missing = second!;
      await renderer.prepareSector(sector);
      expect(renderer.getLastSectorLoadError()).toBeNull();
      expect(renderer.getHybridAtlas()!.has(`v8_failtest_${first}`)).toBe(true);
      expect(renderer.getHybridAtlas()!.has(`v8_failtest_${second}`)).toBe(true);
    } finally {
      renderer.dispose();
    }
  });

  it('mounts the missing Otakebi hull, overlay and directional frames on a same-sector retry', async () => {
    const sector = 'sec_6_sky_citadel';
    const dir = 'core-s6-boss';
    const ids = ['v8b_s6_hull', 'v8b_s6_wing_l_0', 'v8b_s6_gunf_d08'];
    const manifest = readJson<SpriteManifestV1>(`assets/sprites/${dir}/manifest.json`);
    const sheet = decodePng(readFileSync(resolve(__dirname, '../../assets/sprites', dir, manifest.image)));
    const sprites = sliceManifestSprites(manifest, new Uint8ClampedArray(sheet.data), sheet.width);
    let offline = true;
    setV8PackRetryDelayMsForTest(0);
    setV8PackLoaderForTest(async (pack) => {
      if (pack !== dir) return makeSyntheticPack(pack);
      return offline ? null : { dir, manifest, sprites };
    });
    overrideKit(sector, async () => ({
      tileset: readJson<StageTilesetJson>('assets/tiles/core_s6/tileset.json'),
      map: readJson<StageMapJson>('assets/maps/core_s6.json'),
    }));
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      await renderer.prepareSector(sector);
      expect(renderer.getLastSectorLoadError()?.failedPacks).toEqual([dir]);
      expect(renderer.getHybridAtlas()!.has('v8_failtest_s2-ground')).toBe(true);
      for (const id of ids) expect(renderer.getHybridAtlas()!.has(id), id).toBe(false);

      offline = false;
      await renderer.prepareSector(sector);
      expect(renderer.getLastSectorLoadError()).toBeNull();
      for (const id of ids) expect(renderer.getHybridAtlas()!.has(id), id).toBe(true);
    } finally {
      renderer.dispose();
    }
  });

  it('P1-A: permanent pack failure does not throw, raises overlay state in GameController, never caches failure, and recovers on retry', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setV8PackRetryDelayMsForTest(0);
    setStageTileRetryDelayMsForTest(0);
    let failPack = true;
    const attempts = new Map<string, number>();
    setV8PackLoaderForTest(async (dir) => {
      attempts.set(dir, (attempts.get(dir) ?? 0) + 1);
      if (failPack && dir === 's2-ground') return null;
      return makeSyntheticPack(dir);
    });
    overrideKit('classic_s3', async () => CLASSIC_S3_SOURCES);

    let activeRenderer: PixiRenderer | null = null;
    const controller = new GameController({
      storage: new MemoryStorageAdapterV4(),
      createRenderer: () => {
        const r = new PixiRenderer({ latencyMarker: false });
        r.init = async () => {
          r.mountRuntimeResources();
          return true;
        };
        activeRenderer = r;
        return r;
      },
    });
    try {
      await controller.init();
      controller.actions.startSortie({
        mode: 'solo',
        campaignMode: 'classic',
        startSectorId: 'classic_s3',
        weapons: ['wpn_spread', null],
      });
      controller.mountCanvas(document.createElement('div'));
      await vi.waitFor(() => {
        expect(controller.hudStore.getSnapshot().sectorLoadError).not.toBeNull();
      });

      const failedSnap = controller.hudStore.getSnapshot();
      expect(failedSnap.alertBanner).toBe('SECTOR LOAD FAILED');
      expect(failedSnap.sectorLoadError?.failedPacks).toContain('s2-ground');
      expect(failedSnap.sectorLoadError?.tileKitFailed).toBe(false);
      expect(activeOverlay(failedSnap)).toBe('sectorLoadError');
      expect(attempts.get('s2-ground')).toBe(3); // 1 initial + 2 retries
      expect(peekV8StagePackBundle('classic_s3')).toBeNull();

      // Clear injected failure and trigger retry action -> recovers cleanly!
      failPack = false;
      controller.actions.retrySectorLoad();
      await vi.waitFor(() => {
        expect(controller.hudStore.getSnapshot().sectorLoadError).toBeNull();
      });

      expect(attempts.get('s2-ground')).toBe(4);
      expect(controller.hudStore.getSnapshot().alertBanner).not.toBe('SECTOR LOAD FAILED');
      expect(activeOverlay(controller.hudStore.getSnapshot())).toBeNull();
      expect(activeRenderer!.getLastSectorLoadError()).toBeNull();
      expect(peekV8StagePackBundle('classic_s3')?.dirs).toEqual(stagePackDirsForSector('classic_s3'));
    } finally {
      controller.dispose();
      warn.mockRestore();
    }
  });

  it('P1-B: transient tile-kit failure retries and succeeds; permanent failure raises overlay, never caches failure, paints non-black neutral mid-tone ground, and recovers on retry', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setV8PackRetryDelayMsForTest(0);
    setStageTileRetryDelayMsForTest(0);
    setV8PackLoaderForTest(async (dir) => makeSyntheticPack(dir));

    // 1. Neutral mid-tone ground fill paints biome baseMid (never black, V > 0.2).
    const theme = biomeForSector('classic_s3');
    const buf = new Uint8ClampedArray(16 * 8 * 4);
    paintNeutralGroundRows({
      out: buf,
      width: 16,
      bufferHeight: 8,
      minWorldRow2x: 0,
      maxWorldRow2x: 7,
      theme,
    });
    const expectedR = (theme.palette.baseMid >>> 16) & 0xff;
    const expectedG = (theme.palette.baseMid >>> 8) & 0xff;
    const expectedB = theme.palette.baseMid & 0xff;
    expect([buf[0], buf[1], buf[2], buf[3]]).toEqual([expectedR, expectedG, expectedB, 255]);
    expect(rgbToHsv(buf[0]!, buf[1]!, buf[2]!).v).toBeGreaterThan(0.2);

    // 2. First-attempt failure then success recovers on retry without raising error.
    let tileCalls = 0;
    overrideKit('classic_s3', async () => {
      tileCalls++;
      if (tileCalls === 1) throw new Error('HTTP 503');
      return CLASSIC_S3_SOURCES;
    });
    const firstOk = await loadStageTiles('classic_s3');
    expect(firstOk).not.toBeNull();
    expect(tileCalls).toBe(2);

    // 3. Permanent tile-kit failure -> overlay state raised, not cached, retry recovers!
    let failTiles = true;
    let permCalls = 0;
    overrideKit('classic_s3', async () => {
      permCalls++;
      if (failTiles) throw new Error('network offline');
      return CLASSIC_S3_SOURCES;
    });

    let activeRenderer: PixiRenderer | null = null;
    const controller = new GameController({
      storage: new MemoryStorageAdapterV4(),
      createRenderer: () => {
        const r = new PixiRenderer({ latencyMarker: false });
        r.init = async () => {
          r.mountRuntimeResources();
          return true;
        };
        activeRenderer = r;
        return r;
      },
    });
    try {
      await controller.init();
      controller.actions.startSortie({
        mode: 'solo',
        campaignMode: 'classic',
        startSectorId: 'classic_s3',
        weapons: ['wpn_spread', null],
      });
      controller.mountCanvas(document.createElement('div'));
      await vi.waitFor(() => {
        expect(controller.hudStore.getSnapshot().sectorLoadError).not.toBeNull();
      });

      const failedSnap = controller.hudStore.getSnapshot();
      expect(failedSnap.sectorLoadError?.tileKitFailed).toBe(true);
      expect(failedSnap.sectorLoadError?.failedPacks).toEqual([]);
      expect(activeOverlay(failedSnap)).toBe('sectorLoadError');
      expect(permCalls).toBe(3); // 1 initial + 2 retries
      expect(peekStageTileData('classic_s3')).toBeNull();

      // Unblock and retry -> mounts real StageTileField and clears overlay!
      failTiles = false;
      controller.actions.retrySectorLoad();
      await vi.waitFor(() => {
        expect(controller.hudStore.getSnapshot().sectorLoadError).toBeNull();
      });

      expect(permCalls).toBe(4);
      expect(activeRenderer!.getTerrainField()).toBeInstanceOf(StageTileField);
      expect(activeRenderer!.getLastSectorLoadError()).toBeNull();
    } finally {
      controller.dispose();
      warn.mockRestore();
    }
  });

  it('SectorLoadErrorOverlay renders alertdialog and wires retry, continue, and return-to-title actions', () => {
    const actions: GameActions = {
      startSortie: vi.fn(),
      selectWeapon: vi.fn(),
      resumeCheckpoint: vi.fn(),
      discardCheckpoint: vi.fn(),
      restartSortie: vi.fn(),
      retrySectorLoad: vi.fn(),
      continueWithDegradedAssets: vi.fn(),
      abortToFlightDeck: vi.fn(),
      openTitle: vi.fn(),
      setTouchMask: vi.fn(),
      setPaused: vi.fn(),
      submitDraftCommand: vi.fn(),
      setCoopMode: vi.fn(),
      swapCoopInputSources: vi.fn(),
      setCampaignMode: vi.fn(),
      setArcadePureDefault: vi.fn(),
      dismissUpgradeNotice: vi.fn(),
      exportReplayJson: vi.fn(() => null),
      downloadReplay: vi.fn(),
      toggleFullscreen: vi.fn(),
      unlockAudio: vi.fn(),
      updateSettings: vi.fn(),
      playUiCue: vi.fn(),
    };
    const snap = makeHudSnapshot({
      screen: 'combat',
      tick: 0,
      sectorId: 'classic_s3',
      sectorName: 'Archipelago',
      sectorLoadError: {
        sectorId: 'classic_s3',
        failedPacks: ['s2-ground'],
        tileKitFailed: true,
        message: 'Failed to load sprite pack (s2-ground) and stage terrain tile kit after retrying.',
      },
    });
    mountedHost = document.createElement('div');
    document.body.appendChild(mountedHost);
    mountedRoot = createRoot(mountedHost);
    act(() => {
      mountedRoot!.render(createElement(SectorLoadErrorOverlay, { snapshot: snap, actions }));
    });

    const overlay = mountedHost.querySelector('[data-testid="sector-load-error-overlay"]');
    expect(overlay).not.toBeNull();
    expect(overlay!.getAttribute('role')).toBe('alertdialog');
    expect(mountedHost.textContent).toContain('STAGE LOAD FAILED');
    expect(mountedHost.textContent).toContain('s2-ground');

    act(() => {
      (mountedHost!.querySelector('[data-testid="sector-load-retry"]') as HTMLButtonElement).click();
    });
    expect(actions.retrySectorLoad).toHaveBeenCalledTimes(1);

    act(() => {
      (mountedHost!.querySelector('[data-testid="sector-load-continue"]') as HTMLButtonElement).click();
    });
    expect(actions.continueWithDegradedAssets).toHaveBeenCalledTimes(1);

    act(() => {
      (mountedHost!.querySelector('[data-testid="sector-load-title"]') as HTMLButtonElement).click();
    });
    expect(actions.openTitle).toHaveBeenCalledTimes(1);
  });

  it('R5-Neon #1: prepareSector reuses an in-flight prefetchSector tileset fetch without firing a duplicate load and clears failed prefetch state', async () => {
    setV8PackRetryDelayMsForTest(0);
    setStageTileRetryDelayMsForTest(0);
    setV8PackLoaderForTest(async (dir) => makeSyntheticPack(dir));

    let loadCalls = 0;
    let receivedSignal: AbortSignal | undefined;
    let resolveTiles!: (src: StageTileSources) => void;
    overrideKit('classic_s3', (signal) => {
      loadCalls++;
      receivedSignal = signal;
      return new Promise<StageTileSources>((resolve) => {
        resolveTiles = resolve;
      });
    });

    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });

      // Start background prefetch; tileset fetch is still in flight.
      renderer.prefetchSector('classic_s3');
      expect(loadCalls).toBe(1);
      expect(receivedSignal).toBeInstanceOf(AbortSignal);

      // Immediately enter classic_s3 while prefetch is in flight -> must NOT fire a 2nd kit.def.load!
      const prepPromise = Promise.resolve(renderer.prepareSector('classic_s3', 0));
      expect(loadCalls).toBe(1);

      resolveTiles(CLASSIC_S3_SOURCES);
      await prepPromise;

      expect(loadCalls).toBe(1);
      expect(renderer.getTerrainField()).toBeInstanceOf(StageTileField);
      expect(renderer.getLastSectorLoadError()).toBeNull();
    } finally {
      renderer.dispose();
    }

    // Failed prefetch clears prefetchedSectorId so a subsequent prefetchSector can retry.
    let retryCalls = 0;
    let shouldFail = true;
    overrideKit('classic_s3', async () => {
      retryCalls++;
      if (shouldFail) throw new Error('transient prefetch fail');
      return CLASSIC_S3_SOURCES;
    });
    const renderer2 = new PixiRenderer({ latencyMarker: false });
    try {
      renderer2.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      renderer2.prefetchSector('classic_s3');
      await vi.waitFor(() => {
        expect(retryCalls).toBe(1);
      });
      await new Promise((r) => setTimeout(r, 0));
      shouldFail = false;
      renderer2.prefetchSector('classic_s3');
      await vi.waitFor(() => {
        expect(retryCalls).toBe(2);
      });
    } finally {
      renderer2.dispose();
    }
  });

  it('R5-Neon #2: consumeV8StagePackBundle and prepareSector promote prefetched packs and release outgoing stage RGBA bundles', async () => {
    setV8PackRetryDelayMsForTest(0);
    setStageTileRetryDelayMsForTest(0);
    const packLoads = new Map<string, number>();
    setV8PackLoaderForTest(async (dir) => {
      packLoads.set(dir, (packLoads.get(dir) ?? 0) + 1);
      return makeSyntheticPack(dir);
    });
    overrideKit('classic_s3', async () => CLASSIC_S3_SOURCES);

    // 1. Direct v8Packs promotion contract: s1 active -> prefetch s3 -> consume s3 drops s1 and frees prefetch slot.
    const s1Bundle = await loadV8StagePacks('classic_s1');
    expect(s1Bundle).not.toBeNull();
    expect(peekV8StagePackBundle('classic_s1')).toBe(s1Bundle);

    prefetchV8StagePacks('classic_s3');
    await vi.waitFor(() => {
      expect(peekV8StagePackBundle('classic_s3')).not.toBeNull();
    });
    const s3Bundle = peekV8StagePackBundle('classic_s3')!;
    // Prefetch must not disturb active s1 yet.
    expect(peekV8StagePackBundle('classic_s1')).toBe(s1Bundle);

    // Consuming s3 promotes it into decodedStageBundle, replaces s1, and clears the prefetch slot.
    expect(consumeV8StagePackBundle('classic_s3')).toBe(s3Bundle);
    expect(peekV8StagePackBundle('classic_s1')).toBeNull();
    expect(peekV8StagePackBundle('classic_s3')).toBe(s3Bundle);

    // Prefetching a third stage (classic_s2) must preserve s3 in the active slot (proving s3 is no longer in prefetch slot).
    prefetchV8StagePacks('classic_s2');
    await vi.waitFor(() => {
      expect(peekV8StagePackBundle('classic_s2')).not.toBeNull();
    });
    expect(peekV8StagePackBundle('classic_s3')).toBe(s3Bundle);
    expect(peekV8StagePackBundle('classic_s1')).toBeNull();

    // 2. Renderer prepareSector prefetch-hit path promotes s3 and releases s1 without dual-stage pinning.
    resetV8PackCacheForTest();
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      await loadV8StagePacks('classic_s1');
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      expect(peekV8StagePackBundle('classic_s1')).not.toBeNull();

      renderer.prefetchSector('classic_s3');
      await vi.waitFor(() => {
        expect(peekV8StagePackBundle('classic_s3')).not.toBeNull();
      });
      const prefetchedS3 = peekV8StagePackBundle('classic_s3')!;

      await renderer.prepareSector('classic_s3', 0);
      expect(peekV8StagePackBundle('classic_s1')).toBeNull();
      expect(peekV8StagePackBundle('classic_s3')).toBe(prefetchedS3);
      expect(renderer.getLastSectorLoadError()).toBeNull();
    } finally {
      renderer.dispose();
    }
  });
});
