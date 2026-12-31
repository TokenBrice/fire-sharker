/**
 * Sector lifecycle: sprite pack and tile kit loading, the teardown and pre-warm swap, terrain fields and load errors.
 */
import { type BufferImageSource, type Container, TexturePool } from 'pixi.js';
import { RENDER_H, RENDER_W } from '@content/display';
import { ENEMIES } from '@content/enemies';
import { CONTENT_REGISTRY } from '@content/registry';
import { type CampaignSectorId, isClassicSectorId } from '@content/types';
import type { WorldState } from '@sim/state/world';
import { type BiomeSectorId, biomeForSector } from '../biomes';
import { getBossVisualSpecForSector, resetBossOverlayStates } from '../bossVisuals';
import { v8C1Reset } from '../bossVisualsClassic/c1MiniBoss';
import {
  type AtlasBakedInput, type HybridSpriteAtlas, type SpriteAtlas, createHybridSpriteAtlas, createPixiAtlas,
} from '../sprites/atlas';
import type { RawBakedSprite } from '../sprites/proceduralBakery';
import {
  type V8LoadedPackBundle, consumeV8StagePackBundle, corePackDirs, hasV8PackLoaderAvailable, loadV8CorePacks,
  mergePackBundles, missingPackDirs, prefetchV8StagePacks, resolveMergedV8Mapping, stagePackDirsForSector,
  v8StagePacksPending,
} from '../sprites/v8Packs';
import { ChunkTerrainField } from '../terrain/sector7Volcano';
import { AuthoredTileTerrainField, createTerrainFieldForSector } from '../terrain/sectorTerrainField';
import { CoreStageTileField } from '../terrain/stageTiles/coreStageTileField';
import {
  type StageTileData, consumeStageTileData, prefetchStageTiles, stageTileKit, stageTileKitPending,
} from '../terrain/stageTiles/registry';
import { StageTileField, isStageTileTerrain } from '../terrain/stageTiles/stageTileField';
import { TerrainRibbon } from '../terrain/terrainRibbon';
import type { BiomeTerrainField, SectorTilemapDef } from '../terrain/types';
import { isV8AuditQueryEnabled } from '../v8LegacyAudit';
import { releasePlayerFireRT } from './playerFirePass';
import { fx } from './renderHelpers';
import { clearGraphicsIfNonEmpty } from './spritePool';
import type { PixiRenderer } from '../renderer';

/** Optional GPU hooks for `mountRuntimeResources`; headless tests omit them. */
export interface RuntimeMountHooks {
  readonly initSource?: (src: BufferImageSource) => void;
  readonly onWarmupDraw?: () => void;
  readonly initialSectorId?: BiomeSectorId | (string & {});
}

/**
 * Resolve the Sector Pack ID for any Core (`sec_1..sec_6`) or Classic (`classic_s1..classic_s10`)
 * sector directly to itself so every stage mounts its own dedicated v0.8 stage sprite packs.
 */
export function resolveSectorPackId(sectorId: BiomeSectorId | (string & {})): BiomeSectorId | (string & {}) {
  return sectorId;
}

/** Structured failure detail captured by `PixiRenderer` when stage sprite packs or tile kits fail after retries. */
export interface SectorLoadError {
  readonly sectorId: string;
  readonly failedPacks: readonly string[];
  readonly tileKitFailed: boolean;
  readonly message: string;
}

/** Sub-containers under `L0_Terrain` exposed for `TerrainRibbon` integration. */
export interface TerrainContainers {
  readonly terrace: Container;
  readonly canopyAndBridges: Container;
}

/** Clean hook allowing `TerrainRibbon` (WT1B) to take over `L0_Terrain` without touching `renderer.ts` internals. */
export interface TerrainRenderHook {
  attach?(containers: TerrainContainers): void;
  update(world: Readonly<WorldState>, scrollPx: number, alpha: number, atlas: SpriteAtlas): void;
  reset?(sectorId?: WorldState['timeline']['sectorId']): void;
  destroy?(): void;
}

/**
 * Mount the Hybrid Core+Sector Atlas, TerrainRibbon, and initial boss dynamic sub-textures.
 * Called automatically by `doInit()`, and safe to call directly in headless Vitest tests to
 * exercise the real production `prepareSector()` + PixiJS v8 5-step teardown pipeline without WebGL.
 */
export function mountRuntimeResources(ctx: PixiRenderer, hooks?: RuntimeMountHooks): void {
  if (ctx.disposed || ctx.runtimeMounted) return;
  ctx.runtimeMounted = true;
  TexturePool.setScreenSize(ctx.sceneScreenUid, RENDER_W, RENDER_H, 1);
  ctx.runtimeInitSourceHook = hooks?.initSource ?? null;
  ctx.runtimeWarmupDrawHook = hooks?.onWarmupDraw ?? null;

  resetBossOverlayStates();
  v8C1Reset();
  const sectorId = hooks?.initialSectorId ?? ctx.pendingSectorId ?? ctx.activeSectorId;
  const initialScroll = ctx.pendingSectorId !== null ? ctx.pendingInitialScrollPx : 0;
  const initialOriginScroll = ctx.pendingSectorId !== null ? ctx.pendingSectorOriginScrollPx : 0;
  ctx.pendingSectorId = null;
  ctx.pendingInitialScrollPx = 0;
  ctx.pendingSectorOriginScrollPx = 0;
  ctx.activeSectorId = sectorId;

  if (ctx.customBaked) {
    ctx.atlas = createPixiAtlas(ctx.customBaked, {
      emissiveMode: 'runtime',
      buildSilhouettes: true,
      labelPrefix: 'custom',
    });
    ctx.hybridAtlas = null;
  } else {
    const coreBaked = ctx.v8CoreBundle
      ? new Map<string, RawBakedSprite | AtlasBakedInput>([...ctx.bakedCore, ...ctx.v8CoreBundle.sprites])
      : ctx.bakedCore;
    const hybrid = createHybridSpriteAtlas(coreBaked);
    const stageBundle = ctx.v8StageSectorId === sectorId ? ctx.v8StageBundle : consumeV8StagePackBundle(sectorId);
    ctx.v8StageBundle = stageBundle;
    ctx.v8StageSectorId = stageBundle ? sectorId : null;
    mountSectorAtlasWithV8(ctx, hybrid, sectorId, stageBundle);
    if (isV8AuditQueryEnabled()) hybrid.setLegacyLookupTracking(true);
    ctx.coverageDirty = true;
    ctx.hybridAtlas = hybrid;
    ctx.atlas = hybrid;
  }

  ctx.initBossDynamicTextures(ctx.atlas, getBossVisualSpecForSector(resolveSectorPackId(sectorId)));

  if (!ctx.terrainHook) {
    const tileData = ctx.stageTileSectorId === sectorId ? ctx.stageTileData : consumeStageTileData(sectorId);
    ctx.stageTileData = tileData;
    ctx.stageTileSectorId = tileData ? sectorId : null;
    ctx.terrainField = buildTerrainField(ctx, sectorId, tileData);
    applyTerrainScrollOrigin(ctx, ctx.terrainField, initialOriginScroll);
    ctx.vfx.setTerrainSampler(ctx.terrainField);
    const ribbon = new TerrainRibbon(
      ctx.layers.L0_Terrain,
      ctx.terrainField,
      biomeForSector(sectorId),
      ctx.getTerrainContainers(),
    );
    ribbon.setVision(ctx.settings.colorBlindMode);
    ctx.terrainRibbon = ribbon;
    ctx.usesDefaultTerrainHook = true;
    ctx.setTerrainHook({
      update: (world, scrollPx) => {
        if (world.timeline.sectorId !== ctx.activeSectorId) {
          prepareSector(ctx, world.timeline.sectorId, scrollPx, fx(world.timeline.sectorStartScrollPxFx));
        }
        syncAuthoredTerrainScrollOrigin(ctx, world);
        const scratch = ctx.ribbonUpdateScratch;
        scratch.scrollPx = scrollPx;
        scratch.destroyedBridgeIds = ctx.vfx.living.destroyedBridgeIds;
        scratch.atlas = ctx.atlas;
        scratch.animTick = world.tick;
        ribbon.update(scratch);
      },
      reset: (nextSectorId) => {
        const target = nextSectorId ?? ctx.activeSectorId;
        if (target !== ctx.activeSectorId) {
          prepareSector(ctx, target, 0);
        } else {
          ctx.terrainField.reset(ctx.activeSectorId);
          ribbon.invalidate();
        }
      },
      destroy: () => {
        ribbon.destroy();
        ctx.terrainRibbon = null;
        ctx.usesDefaultTerrainHook = false;
      },
    });
    ctx.ribbonUpdateScratch.scrollPx = initialScroll;
    ctx.ribbonUpdateScratch.atlas = ctx.atlas;
    ctx.ribbonUpdateScratch.animTick = 0;
    ribbon.update(ctx.ribbonUpdateScratch);
  }
}

/**
 * Register or clear a 20-column authored/imported tilemap for `sectorId` (`classic_s1..classic_s10`
 * or Wave 3 authored core sectors). When `sectorId` is currently active, immediately binds the
 * resulting `AuthoredTileTerrainField` (or restores the built-in Classic tilemap / procedural field
 * when `tilemap` is omitted) into `TerrainRibbon` & `LivingWorld` with ZERO extra VRAM.
 */
export function setActiveSectorTilemap(ctx: PixiRenderer, sectorId: BiomeSectorId | (string & {}), tilemap?: SectorTilemapDef): void {
  const prev = ctx.sectorTilemaps.get(sectorId);
  if (prev === tilemap) return;
  if (tilemap !== undefined) {
    ctx.sectorTilemaps.set(sectorId, tilemap);
  } else {
    ctx.sectorTilemaps.delete(sectorId);
  }
  if (ctx.disposed || sectorId !== ctx.activeSectorId) return;
  const tileData = ctx.stageTileSectorId === sectorId ? ctx.stageTileData : consumeStageTileData(sectorId);
  ctx.terrainField = buildTerrainField(ctx, sectorId, tileData);
  applyTerrainScrollOrigin(ctx, ctx.terrainField, ctx.terrainOriginPx);
  ctx.vfx.setTerrainSampler(ctx.terrainField);
  if (ctx.terrainRibbon) {
    const scrollPx = ctx.hasScrollSample ? ctx.currActualScrollPx : ctx.pendingInitialScrollPx;
    ctx.terrainRibbon.setFieldAndTheme(ctx.terrainField, biomeForSector(sectorId), scrollPx, ctx.atlas);
  }
}

function resolveTilemapForSector(ctx: PixiRenderer, sectorId: BiomeSectorId | (string & {})): SectorTilemapDef | undefined {
  return (
    ctx.sectorTilemaps.get(sectorId) ??
    (isClassicSectorId(sectorId) ? CONTENT_REGISTRY.classicSectors?.[sectorId]?.tilemap : undefined)
  );
}

function buildTerrainField(
  ctx: PixiRenderer,
  sectorId: BiomeSectorId | (string & {}),
  tileData?: StageTileData | null,
): BiomeTerrainField {
  const field = createTerrainFieldForSector(sectorId, resolveTilemapForSector(ctx, sectorId), tileData);
  if (field instanceof CoreStageTileField || field instanceof StageTileField) field.setVision(ctx.settings.colorBlindMode);
  return field;
}

export function recordSectorLoadStatus(
  ctx: PixiRenderer,
  sectorId: string,
  stageBundle: V8LoadedPackBundle | null,
  tileData: StageTileData | null,
): void {
  const failedPacks: string[] = [];
  if (!ctx.customBaked && hasV8PackLoaderAvailable()) {
    if (ctx.v8CoreLoadAttempted || ctx.v8CoreBundle !== null) {
      for (const dir of missingPackDirs(corePackDirs(), ctx.v8CoreBundle)) failedPacks.push(dir);
    }
    for (const dir of missingPackDirs(stagePackDirsForSector(sectorId), stageBundle)) failedPacks.push(dir);
  }
  const tileKitFailed = stageTileKit(sectorId) !== null && tileData === null;
  if (failedPacks.length === 0 && !tileKitFailed) {
    ctx.lastSectorLoadError = null;
    return;
  }
  const parts: string[] = [];
  if (failedPacks.length > 0) {
    parts.push(`sprite ${failedPacks.length === 1 ? 'pack' : 'packs'} (${failedPacks.join(', ')})`);
  }
  if (tileKitFailed) {
    parts.push('stage terrain tile kit');
  }
  ctx.lastSectorLoadError = {
    sectorId,
    failedPacks,
    tileKitFailed,
    message: `Failed to load ${parts.join(' and ')} after retrying.`,
  };
}

/**
 * Non-blocking background fetch/decode of the upcoming sector's tileset JSON + required sprite packs.
 * NEVER mounts or evicts the active sector's VRAM packs; silently ignores errors (real `prepareSector`
 * handles retries & error reporting on transition).
 */
export function prefetchSector(ctx: PixiRenderer, sectorId: CampaignSectorId): void {
  if (ctx.disposed || ctx.customBaked !== null) return;
  if (sectorId === ctx.activeSectorId) return;
  prefetchV8StagePacks(sectorId);
  prefetchStageTiles(sectorId);
}

/**
 * Universal Zero-Hitch Sector Pre-Warm (IMPLEMENTATION_PLAN_V1.0.md §4.3).
 *
 * Queues `pendingSectorId` if `init()` is still in flight; once runtime resources are mounted,
 * executes the strict 5-step PixiJS v8 teardown & pre-warm sequence:
 *  (a) `clearTextures()` on all affected `SpritePool`s (resetting to `Texture.EMPTY`)
 *  (b) `destroy(false)` & null dynamic boss sub-textures (split hulk + per-core shutters)
 *  (c) clear sector-scoped `vfx` & `vfx.living` aftermath (`husks`, `bossWreck`, `train`, `decals`, bridges, canopies)
 *  (d) `destroy(true)` old Sector Pack textures & `BufferImageSource`s (`unmountSectorPack()`)
 *  (e) mount & GPU-upload new Sector Pack + rebuild dynamic boss sub-textures + `terrainRibbon.setFieldAndTheme`
 *      (with synchronous `update(initialScrollPx)`) + `texSys.initSource(...)` + 1 warmup draw.
 */
export function prepareSector(
  ctx: PixiRenderer,
  sectorId: BiomeSectorId | (string & {}),
  initialScrollPx = 0,
  sectorOriginScrollPx = initialScrollPx,
): void | Promise<void> {
  if (ctx.disposed) return;
  // t0 + Phase 6: v0.8 stage tile kits and per-stage sprite packs load lazily in parallel; each call carries
  // its own awaited results and guards completion with `prepareSectorSeq` so out-of-order loads are ignored.
  const seq = ++ctx.prepareSectorSeq;
  let loadedTileData = consumeStageTileData(sectorId) ??
    (ctx.stageTileSectorId === sectorId ? ctx.stageTileData : null);
  let loadedPackBundle = ctx.customBaked ? null : consumeV8StagePackBundle(sectorId) ??
    (ctx.v8StageSectorId === sectorId ? ctx.v8StageBundle : null);
  const coreMissingBefore =
    !ctx.customBaked &&
    hasV8PackLoaderAvailable() &&
    (ctx.v8CoreLoadAttempted || ctx.v8CoreBundle !== null) &&
    missingPackDirs(corePackDirs(), ctx.v8CoreBundle).length > 0;
  let loadedCoreBundle: V8LoadedPackBundle | null = ctx.v8CoreBundle;
  let coreUpdated = false;
  const kitLoad = loadedTileData ? null : stageTileKitPending(sectorId);
  const packLoad =
    ctx.customBaked ||
    (loadedPackBundle !== null && missingPackDirs(stagePackDirsForSector(sectorId), loadedPackBundle).length === 0)
      ? null
      : v8StagePacksPending(sectorId);
  const coreLoad = coreMissingBefore ? loadV8CorePacks() : null;
  const pending: Promise<unknown>[] = [];
  if (coreLoad) {
    pending.push(
      coreLoad.then((b) => {
        if (b && b.dirs.some(dir => !loadedCoreBundle?.dirs.includes(dir))) {
          loadedCoreBundle = mergePackBundles(loadedCoreBundle, b);
          coreUpdated = true;
        }
      }),
    );
  }
  if (kitLoad) {
    pending.push(
      kitLoad.then((d) => {
        loadedTileData = d;
      }),
    );
  }
  if (packLoad) {
    pending.push(
      packLoad.then((b) => {
        loadedPackBundle = b;
      }),
    );
  }
  const asyncLoad = pending.length > 0 ? Promise.all(pending).then(() => undefined) : null;
  const afterLoad = (): void => {
    if (seq !== ctx.prepareSectorSeq || ctx.disposed) return;
    if (coreUpdated && loadedCoreBundle) {
      ctx.v8CoreBundle = loadedCoreBundle;
    }
    // Union earlier same-sector successes so a transient retry never drops a mounted pack.
    const mounted = ctx.v8MountedStageSectorId === sectorId ? ctx.v8MountedStageBundle : null;
    const covered = mounted !== null && (!loadedPackBundle || loadedPackBundle.dirs.every(dir => mounted.dirs.includes(dir)));
    if (mounted !== null) {
      loadedPackBundle = covered || !loadedPackBundle ? mounted : mergePackBundles(mounted, loadedPackBundle);
    }
    if (loadedPackBundle) {
      ctx.v8StageBundle = loadedPackBundle;
      ctx.v8StageSectorId = sectorId;
    }
    if (loadedTileData) {
      ctx.stageTileData = loadedTileData;
      ctx.stageTileSectorId = sectorId;
    }
    recordSectorLoadStatus(ctx, sectorId, loadedPackBundle, loadedTileData);
    if (!ctx.runtimeMounted || !ctx.atlas) {
      if (loadedTileData && !isStageTileTerrain(ctx.terrainField)) {
        ctx.terrainField = buildTerrainField(ctx, sectorId, loadedTileData);
        applyTerrainScrollOrigin(ctx, ctx.terrainField, sectorOriginScrollPx);
        ctx.vfx.setTerrainSampler(ctx.terrainField);
      }
      return;
    }
    const tileReady = loadedTileData === null || isStageTileTerrain(ctx.terrainField);
    const packsReady = ctx.customBaked !== null || loadedPackBundle === null || covered;
    if (!coreUpdated && ctx.activeSectorId === sectorId && tileReady && packsReady) return;
    ctx.executeSectorSwap(
      sectorId,
      initialScrollPx,
      true,
      sectorOriginScrollPx,
      loadedPackBundle,
      loadedTileData,
      coreUpdated,
    );
  };
  if (asyncLoad && ctx.runtimeMounted && ctx.atlas) return asyncLoad.then(afterLoad);
  if (!ctx.runtimeMounted || !ctx.atlas) {
    ctx.pendingSectorId = sectorId;
    ctx.pendingInitialScrollPx = initialScrollPx;
    ctx.pendingSectorOriginScrollPx = sectorOriginScrollPx;
    ctx.activeSectorId = sectorId;
    if (loadedPackBundle) {
      ctx.v8StageBundle = loadedPackBundle;
      ctx.v8StageSectorId = sectorId;
    }
    if (loadedTileData) {
      ctx.stageTileData = loadedTileData;
      ctx.stageTileSectorId = sectorId;
    }
    ctx.terrainField = buildTerrainField(ctx, sectorId, loadedTileData);
    applyTerrainScrollOrigin(ctx, ctx.terrainField, sectorOriginScrollPx);
    ctx.vfx.setTerrainSampler(ctx.terrainField);
    if (!asyncLoad) recordSectorLoadStatus(ctx, sectorId, loadedPackBundle, loadedTileData);
    return asyncLoad ? asyncLoad.then(afterLoad) : undefined;
  }
  recordSectorLoadStatus(ctx, sectorId, loadedPackBundle, loadedTileData);
  ctx.executeSectorSwap(
    sectorId,
    initialScrollPx,
    true,
    sectorOriginScrollPx,
    loadedPackBundle,
    loadedTileData,
    coreUpdated,
  );
}

function mountSectorAtlasWithV8(
  ctx: PixiRenderer,
  hybrid: HybridSpriteAtlas,
  sectorId: string,
  stageBundle: V8LoadedPackBundle | null,
): void {
  const sectorSprites = stageBundle ? stageBundle.sprites : new Map<string, AtlasBakedInput>();
  hybrid.mountSectorPack(sectorId, sectorSprites, stageBundle ? { pageW: 1024, pageH: 1024 } : undefined);
  ctx.v8MountedStageSectorId = stageBundle ? sectorId : null;
  ctx.v8MountedStageBundle = stageBundle;
  if (ctx.v8CoreBundle || stageBundle) {
    const mapping = resolveMergedV8Mapping(ctx.v8CoreBundle, stageBundle, (id) => Object.hasOwn(ENEMIES, id));
    const allSprites = new Map<string, AtlasBakedInput>();
    if (ctx.v8CoreBundle) for (const [id, s] of ctx.v8CoreBundle.sprites) allSprites.set(id, s);
    if (stageBundle) for (const [id, s] of stageBundle.sprites) allSprites.set(id, s);
    ctx.v8Pack = { sprites: allSprites, ...mapping };
    hybrid.setAliases(mapping.aliases);
    hybrid.setV8SpriteIds(new Set(allSprites.keys()));
  } else {
    ctx.v8Pack = null;
    hybrid.setAliases(new Map());
    hybrid.setV8SpriteIds(new Set());
  }
}

export function applyTerrainScrollOrigin(ctx: PixiRenderer, field: BiomeTerrainField, originPx: number): boolean {
  ctx.terrainOriginPx = originPx;
  const inner = field instanceof CoreStageTileField ? field.inner : field;
  let changed = false;
  if (inner instanceof ChunkTerrainField) changed = inner.setScrollOriginPx(originPx);
  else if (inner instanceof AuthoredTileTerrainField) {
    changed = inner.getScrollOriginPx() !== originPx;
    inner.setScrollOriginPx(originPx);
  }
  if (field instanceof CoreStageTileField) changed = field.setFoundryOrigin(originPx) || changed;
  return changed;
}

export function syncAuthoredTerrainScrollOrigin(ctx: PixiRenderer, world: Readonly<WorldState>): void {
  const t = world.timeline;
  const field = ctx.terrainField;
  const changed = applyTerrainScrollOrigin(ctx, field, fx(t.sectorStartScrollPxFx));
  const aligned = field instanceof StageTileField && field.alignBossOrigin(
    t.isBossSegment, t.segmentTick, fx(t.totalScrollPxFx), t.sectorClearGraceTicks > 0 || t.sectorClearInvuln,
  );
  const recolored = (field instanceof StageTileField || field instanceof CoreStageTileField) &&
    field.setVision(ctx.settings.colorBlindMode);
  if (changed || aligned || recolored) ctx.terrainRibbon?.invalidate();
}

export function executeSectorSwap(
  ctx: PixiRenderer,
  sectorId: BiomeSectorId | (string & {}),
  initialScrollPx: number,
  doWarmupDraw: boolean,
  sectorOriginScrollPx = initialScrollPx,
  explicitStageBundle?: V8LoadedPackBundle | null,
  explicitTileData?: StageTileData | null,
  rebuildCoreAtlas = false,
): void {
  let atlas = ctx.atlas;
  if (!atlas) return;

  resetBossOverlayStates();
  v8C1Reset();
  // Step (a): Detach every affected SpritePool to Texture.EMPTY (cancels dynamic:true listeners)
  clearSectorSpritePools(ctx);
  if (rebuildCoreAtlas && ctx.hybridAtlas) {
    ctx.cloudPool.clearTextures();
    ctx.playerPool.clearTextures();
    ctx.playerShotPool.clearTextures();
    ctx.playerMuzzlePool.clearTextures();
    ctx.playerFireEmissivePool.clearTextures();
    ctx.bulletPool.clearTextures();
    ctx.hudPool.clearTextures();
  }

  // Step (b): destroy(false) & null dynamic split-hulk and sliding-shutter sub-textures
  ctx.destroyBossDynamicTextures();
  releasePlayerFireRT(ctx);

  // Step (c): Purge sector-scoped decals & living-world aftermath
  ctx.vfx.clearSectorAftermath();
  ctx.slagFragments.clear();
  ctx.napalmHazardScroll.clear();
  ctx.takeoffOverpassGraphics.visible = false;

  // Step (d): destroy(true) old Sector Pack textures & BufferImageSources (or rebuild Core atlas on recovery)
  if (rebuildCoreAtlas && ctx.hybridAtlas && !ctx.customBaked) {
    ctx.hybridAtlas.destroy();
    const coreBaked = ctx.v8CoreBundle
      ? new Map<string, RawBakedSprite | AtlasBakedInput>([...ctx.bakedCore, ...ctx.v8CoreBundle.sprites])
      : ctx.bakedCore;
    const rebuilt = createHybridSpriteAtlas(coreBaked);
    if (isV8AuditQueryEnabled()) rebuilt.setLegacyLookupTracking(true);
    ctx.hybridAtlas = rebuilt;
    ctx.atlas = rebuilt;
    atlas = rebuilt;
  } else if (ctx.hybridAtlas) {
    ctx.hybridAtlas.unmountSectorPack();
  }
  ctx.v8MountedStageSectorId = null;
  ctx.v8MountedStageBundle = null;

  // Step (e): Mount new Sector Pack, rebuild boss dynamic sub-textures, swap terrain field & ribbon, pre-upload & warm
  ctx.activeSectorId = sectorId;
  const biome = biomeForSector(sectorId);
  const packSectorId = resolveSectorPackId(sectorId);
  const bossSpec = getBossVisualSpecForSector(packSectorId);

  if (ctx.hybridAtlas) {
    const stageBundle =
      explicitStageBundle !== undefined
        ? explicitStageBundle
        : ctx.v8StageSectorId === sectorId
          ? ctx.v8StageBundle
          : consumeV8StagePackBundle(sectorId);
    ctx.v8StageBundle = stageBundle;
    ctx.v8StageSectorId = stageBundle ? sectorId : null;
    mountSectorAtlasWithV8(ctx, ctx.hybridAtlas, sectorId, stageBundle);
    ctx.coverageDirty = true;
  }

  ctx.initBossDynamicTextures(atlas, bossSpec);

  const tileData =
    explicitTileData !== undefined
      ? explicitTileData
      : ctx.stageTileSectorId === sectorId
        ? ctx.stageTileData
        : consumeStageTileData(sectorId);
  ctx.stageTileData = tileData;
  ctx.stageTileSectorId = tileData ? sectorId : null;
  ctx.terrainField = buildTerrainField(ctx, sectorId, tileData);
  applyTerrainScrollOrigin(ctx, ctx.terrainField, sectorOriginScrollPx);
  ctx.vfx.setTerrainSampler(ctx.terrainField);
  if (ctx.terrainRibbon) {
    ctx.terrainRibbon.setFieldAndTheme(ctx.terrainField, biome, initialScrollPx, atlas);
  }

  if (ctx.contextLost) return;
  if (ctx.runtimeInitSourceHook) {
    if (ctx.hybridAtlas) {
      if (rebuildCoreAtlas) {
        for (const src of ctx.hybridAtlas.getCoreGpuSources()) {
          ctx.runtimeInitSourceHook(src);
        }
      }
      for (const src of ctx.hybridAtlas.getSectorGpuSources()) {
        ctx.runtimeInitSourceHook(src);
      }
    }
    if (ctx.terrainRibbon) {
      for (const src of ctx.terrainRibbon.getGpuSources()) {
        ctx.runtimeInitSourceHook(src);
      }
    }
  }

  if (doWarmupDraw && ctx.runtimeWarmupDrawHook) {
    ctx.runtimeWarmupDrawHook();
  }
}

export function clearSectorSpritePools(ctx: PixiRenderer): void {
  // Detach TerrainRibbon's external atlas-backed L0d biome prop & S2 glint sprites STRICTLY BEFORE Step (d) unmountSectorPack()!
  ctx.terrainRibbon?.detachExternalStampSprites();
  ctx.moduleSpritePool.clearTextures();
  ctx.huskPool.clearTextures();
  ctx.groundFxPool.clearTextures();
  ctx.groundSmokePool.clearTextures();
  ctx.trainPool.clearTextures();
  ctx.groundUnitPool.clearTextures();
  ctx.bossPool.clearTextures();
  ctx.groundFlashPool.clearTextures();
  ctx.contactShadowPool.clearTextures();
  ctx.airShadowPool.clearTextures();
  ctx.airBossPool.clearTextures();
  ctx.airBossFlashPool.clearTextures();
  ctx.airUnitPool.clearTextures();
  ctx.airFlashPool.clearTextures();
  ctx.waterDebrisPool.clearTextures();
  ctx.hazardWallPool.clearTextures();
  ctx.fxPool.clearTextures();
  ctx.fxEmissivePool.clearTextures();
  clearGraphicsIfNonEmpty(ctx.bossDamageGraphics);
  clearGraphicsIfNonEmpty(ctx.airBossDamageGraphics);
  clearGraphicsIfNonEmpty(ctx.treadRutGraphics);
  clearGraphicsIfNonEmpty(ctx.trainGraphics);
  clearGraphicsIfNonEmpty(ctx.waterDebrisGraphics);
  clearGraphicsIfNonEmpty(ctx.flakGraphics);
  clearGraphicsIfNonEmpty(ctx.l5BannerGraphics);
  ctx.l5BannerPool.clearTextures();
  clearGraphicsIfNonEmpty(ctx.windGraphics);
}
