/**
 * Canvas presentation: app init, display scale and Slim projection, filter and CRT wiring, shader uniforms and diagnostics.
 */
import {
  Application, type BufferImageSource, type Container, type Filter, type Rectangle, RenderTexture, Texture,
  TexturePool,
} from 'pixi.js';
import {
  type CrtMode, type EffectiveGraphicsQuality, RENDER_H, RENDER_SCALE, RENDER_W, type RenderDiagnostics,
} from '@content/display';
import type { WorldState } from '@sim/state/world';
import { biomeForSector } from '../biomes';
import { FILTERED_LAYERS } from '../filters';
import type { RenderLayerId } from '../palette';
import {
  ATMOSPHERE_LIGHT_FRAG, AtmosphereLightFilter, BALANCED_MAX_LIGHTS, DEFAULT_FILTER_VERT, MAX_DYNAMIC_LIGHTS,
  type PackDynamicLightsInput, packDynamicLights,
} from '../shaders/atmosphereLightFilter';
import {
  CRT_PRESENT_FRAG, CrtPresentFilter, crtLogicalScale, crtPresentParams, crtScaleEligible,
} from '../shaders/crtPresentFilter';
import { isWebGL2Context, probeGlProgram } from '../shaders/glProbe';
import { SHARP_BILINEAR_FRAG, SHARP_BILINEAR_VERT, SharpBilinearFilter } from '../shaders/sharpBilinearFilter';
import { slimRasterHeight } from '../slimProjection';
import { computeSourcesVramBytes } from '../sprites/atlas';
import { consumeV8StagePackBundle, loadV8CorePacks, v8StagePacksPending } from '../sprites/v8Packs';
import { consumeStageTileData, stageTileKitPending } from '../terrain/stageTiles/registry';
import { isStageTileTerrain } from '../terrain/stageTiles/stageTileField';
import { positionAlpha } from './renderHelpers';
import { clearGraphicsIfNonEmpty } from './spritePool';
import type { PixiRenderer } from '../renderer';

const SOFTWARE_GL_RE = /SwiftShader|llvmpipe|Software|Basic Render Driver/i;

function detectSoftwareWebGL(app: Application): boolean {
  try {
    const renderer = app.renderer as unknown as { gl?: WebGLRenderingContext | WebGL2RenderingContext };
    const gl = renderer?.gl;
    if (!gl) return false;
    const baseRenderer = String(gl.getParameter(gl.RENDERER) ?? '');
    if (SOFTWARE_GL_RE.test(baseRenderer)) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const unmasked = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '');
      if (SOFTWARE_GL_RE.test(unmasked)) return true;
    }
  } catch {
    // WebGL context probe unavailable; treat as hardware.
  }
  return false;
}

export interface RendererVramMetrics {
  readonly atlasVramBytes: number;
  readonly coreAtlasVramBytes: number;
  readonly sectorAtlasVramBytes: number;
  readonly terrainRibbonVramBytes: number;
  readonly renderTargetsVramBytes: number;
  readonly filterFboVramBytes: number;
  readonly textCacheVramBytes: number;
  readonly totalVramBytes: number;
}

export type RendererDiagnostics = RenderDiagnostics;

/** Read-only snapshot of one container's active filter chain for diagnostics & headless audits. */
export interface ContainerFilterWiring {
  readonly filters: readonly Filter[];
  readonly count: number;
  readonly hasFilterArea: boolean;
  readonly hasFilteredAncestor: boolean;
}

export type FilterWiringTargetId =
  | RenderLayerId
  | 'L2a_GroundAndBoss'
  | 'L2a_GroundFlash'
  | 'L2b_AirShadows'
  | 'L2c_MidAirClouds';

export type FilterWiringInspection = Readonly<Record<FilterWiringTargetId, ContainerFilterWiring>>;

export type LayerMap = Record<RenderLayerId, Container>;

export function readLatencyMarkerFlag(): boolean {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).get('latencyMarker') === '1';
  } catch {
    return false;
  }
}

// c1: `?crt=off|scanlines|crt` capture override for the CRT present pass.
export function readCrtModeOverride(): CrtMode | null {
  try {
    if (typeof location === 'undefined') return null;
    const raw = new URLSearchParams(location.search).get('crt');
    if (raw === 'off' || raw === 'scanlines' || raw === 'crt') return raw;
    return null;
  } catch {
    return null;
  }
}

export function readGraphicsQualityOverride(): EffectiveGraphicsQuality | null {
  try {
    if (typeof location === 'undefined') return null;
    const raw = new URLSearchParams(location.search).get('graphics');
    if (raw === 'high' || raw === 'balanced' || raw === 'retro') return raw;
    return null;
  } catch {
    return null;
  }
}

function setFilterArea(c: Container, area: Rectangle | null): void {
  // PixiJS v8 Container.filterArea runtime accepts null to clear custom filter bounds
  c.filterArea = area as unknown as Rectangle;
}

export async function doInit(ctx: PixiRenderer): Promise<boolean> {
  if (ctx.disposed) return false;
  const app = new Application();
  await app.init({
    preference: 'webgl',
    width: RENDER_W,
    height: RENDER_H,
    resolution: 1,
    autoDensity: false,
    antialias: false,
    roundPixels: true,
    background: 0x000000,
    backgroundAlpha: 1,
    autoStart: false,
    sharedTicker: false,
    powerPreference: 'high-performance',
  });
  if (ctx.disposed) {
    app.destroy({ removeView: true }, { children: true });
    return false;
  }
  ctx.app = app;
  attachContextListeners(ctx, app.canvas);
  ctx.isSoftwareWebGL = detectSoftwareWebGL(app);
  ctx.rendererBackW = RENDER_W;
  ctx.rendererBackH = RENDER_H;
  // Register native `540×720` sceneRT size in Pixi's TexturePool so fractional backbuffers (e.g. `810×1080`)
  // NEVER inflate `resolution: 1` playfield filter FBOs to `810×1024`!
  TexturePool.setScreenSize(ctx.sceneScreenUid, RENDER_W, RENDER_H, 1);

  // Silent pre-attach WebGL2 capability & GLSL ES 3.00 compile/link probe (zero console.error)
  const gl = (app.renderer as unknown as { gl?: WebGLRenderingContext | WebGL2RenderingContext }).gl;
  const shadersOk =
    isWebGL2Context(gl) &&
    probeGlProgram(gl, DEFAULT_FILTER_VERT, ATMOSPHERE_LIGHT_FRAG) &&
    probeGlProgram(gl, SHARP_BILINEAR_VERT, SHARP_BILINEAR_FRAG);
  ctx.shaderFallback = !shadersOk;
  if (shadersOk) {
    initLightingFilters(ctx);
    ctx.sharpBilinearFilter = new SharpBilinearFilter();
    ctx.sceneRT = RenderTexture.create({
      width: RENDER_W,
      height: RENDER_H,
      resolution: 1,
      scaleMode: 'linear',
      antialias: false,
      label: 'sceneRT',
    });
    ctx.sceneRenderOpts.target = ctx.sceneRT;
    ctx.sharpBilinearFilter.setSourceTexture(ctx.sceneRT);
    ctx.presentSprite.label = 'presentSprite';
    ctx.presentSprite.texture = ctx.sceneRT;
    ctx.presentSprite.roundPixels = false;
    ctx.presentSprite.filterArea = ctx.presentFilterArea;
    ctx.presentSprite.filters = [ctx.sharpBilinearFilter];
    ctx.presentStage.addChild(ctx.presentSprite);
  }

  if (!ctx.runtimeMounted) {
    const initSector = ctx.pendingSectorId ?? ctx.activeSectorId;
    const initSeq = ctx.prepareSectorSeq;
    const existingStageBundle =
      ctx.v8StageSectorId === initSector ? ctx.v8StageBundle : consumeV8StagePackBundle(initSector);
    const existingTileData =
      ctx.stageTileSectorId === initSector ? ctx.stageTileData : consumeStageTileData(initSector);
    ctx.v8CoreLoadAttempted = true;
    const [coreBundle, stageBundle, tileData] = await Promise.all([
      loadV8CorePacks(),
      existingStageBundle
        ? Promise.resolve(existingStageBundle)
        : (v8StagePacksPending(initSector) ?? Promise.resolve(null)),
      existingTileData
        ? Promise.resolve(existingTileData)
        : (stageTileKitPending(initSector) ?? Promise.resolve(null)),
    ]);
    if (ctx.disposed) return false;
    ctx.v8CoreBundle = coreBundle;
    // Only commit initSector's bundles if no newer prepareSector() superseded initSector while awaiting.
    if (ctx.prepareSectorSeq === initSeq) {
      if (stageBundle) {
        ctx.v8StageBundle = stageBundle;
        ctx.v8StageSectorId = initSector;
      }
      if (tileData) {
        ctx.stageTileData = tileData;
        ctx.stageTileSectorId = initSector;
      }
      ctx.recordSectorLoadStatus(initSector, stageBundle, tileData);
    }
    const texSys = (app.renderer as unknown as { texture?: { initSource?: (src: unknown) => void } }).texture;
    ctx.mountRuntimeResources({
      ...(texSys?.initSource ? { initSource: (src: BufferImageSource) => texSys.initSource!(src) } : {}),
      onWarmupDraw: () => presentScene(ctx, app),
    });
  }

  // `playerFireRT` is lazily allocated ONLY when `groupAlpha < 0.999` (co-op or dimmed player fire).
  // Default Solo at 1.0 opacity renders `playerFireContainer` directly under `playerFireComposite`!
  app.stage.addChild(ctx.root);
  applyAccessibility(ctx);
  // Pre-paint initial terrain rows, pre-upload atlas/silhouette textures, and warm active
  // WebGL2 filters, Sprite multi-texture batching, playerFireRT FBO + composite blit, and
  // Graphics fill+stroke pipelines BEFORE mounting canvas so frames 0-2 of combat have zero
  // texture-upload, FBO-alloc, or SwiftShader JIT shader-compile latency spikes.
  if (ctx.pendingSectorId !== null) {
    const pendingSector = ctx.pendingSectorId;
    const pendingScroll = ctx.pendingInitialScrollPx;
    const pendingOrigin = ctx.pendingSectorOriginScrollPx;
    ctx.pendingSectorId = null;
    ctx.pendingInitialScrollPx = 0;
    ctx.pendingSectorOriginScrollPx = 0;
    const stageBundle =
      ctx.v8StageSectorId === pendingSector ? ctx.v8StageBundle : consumeV8StagePackBundle(pendingSector);
    const tileData =
      ctx.stageTileSectorId === pendingSector ? ctx.stageTileData : consumeStageTileData(pendingSector);
    ctx.executeSectorSwap(pendingSector, pendingScroll, false, pendingOrigin, stageBundle, tileData);
  }

  // A loss during async loading still needs a mounted canvas for restoration.
  // Pixi will upload the new sources on the first requested paint.
  if (ctx.contextLost) {
    mountCanvas(ctx, app.canvas);
    return true;
  }
  const atlas = ctx.atlas!;
  if (ctx.runtimeInitSourceHook) {
    for (const src of atlas.pageSources) {
      ctx.runtimeInitSourceHook(src);
    }
    if (ctx.terrainRibbon) {
      for (const src of ctx.terrainRibbon.getGpuSources()) {
        ctx.runtimeInitSourceHook(src);
      }
    }
  }

  const warmTex = atlas.has('plane_flamer_p1_b0') ? atlas.get('plane_flamer_p1_b0') : atlas.get('drone_flank');
  const warmShotTex = atlas.get('v8_shot_spread_lv1_0');
  ctx.playerShotPool.begin();
  const warmShot = ctx.playerShotPool.next(warmShotTex);
  warmShot.position.set(16, 16);
  warmShot.scale.set(1, 1);
  ctx.playerShotPool.end();
  ctx.playerFireContainer.visible = true;
  ctx.playerFireSprite.visible = false;

  ctx.playerPool.begin();
  const warmShip = ctx.playerPool.next(warmTex);
  warmShip.position.set(64, 64);
  ctx.playerPool.end();

  ctx.hitboxGraphics
    .rect(0, 0, 2, 2)
    .fill({ color: 0xffffff, alpha: 0.01 })
    .circle(8, 8, 4)
    .stroke({ width: 1, color: 0xffffff, alpha: 0.01 });

  ctx.sharedLights.clear();
  ctx.sharedLights.push(64, 64, 80, 0, 1.0, 0.67, 0.27, 0.5);
  if (ctx.anyLightFilterAttached) ctx.l0LightFilter?.update({
    lightCount: 1,
    sunTintHex: 0xffe4a8,
    sunStrength: 0.25,
    hazeTintHex: 0x7098a8,
    hazeAlpha: 0.14,
    scrollPx: 0,
    time: 0,
    cloudShadowAlpha: 0,
    maxTerrainV: 1.0,
    lightGain: 1,
    shakeXPx: 0,
    shakeYPx: 0,
  });
  ctx.fullPlayfieldFilterArea.set(0, 0, RENDER_W, RENDER_H);
  app.render();

  // Cleanly reset all warmup sprites/graphics before revealing the live canvas
  ctx.playerShotPool.begin();
  ctx.playerShotPool.end();
  ctx.playerPool.begin();
  ctx.playerPool.end();
  ctx.playerFireContainer.visible = false;
  ctx.playerFireSprite.visible = false;
  clearGraphicsIfNonEmpty(ctx.hitboxGraphics);
  ctx.sharedLights.clear();
  // On software WebGL (SwiftShader), wait once for the warmup frame's JIT shader
  // compiles and texture uploads to retire BEFORE mounting `<canvas>` so combat
  // frames 0-2 never stall behind an in-flight init compile.
  if (ctx.isSoftwareWebGL && gl) {
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }
  mountCanvas(ctx, app.canvas);
  return true;
}

export function attachContextListeners(ctx: PixiRenderer, canvas: HTMLCanvasElement): void {
  ctx.mountedCanvas = canvas;
  canvas.addEventListener('webglcontextlost', ctx.onContextLost);
  canvas.addEventListener('webglcontextrestored', ctx.onContextRestored);
}

function mountCanvas(ctx: PixiRenderer, canvas: HTMLCanvasElement): void {
  const host = ctx.host;
  canvas.style.display = 'block';
  if (!host) return;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  canvas.style.position = 'absolute';
  host.appendChild(canvas);
  const updateFromHost = (devW: number, devH: number, dpr: number): void => {
    ctx.lastHostDevW = devW;
    ctx.lastHostDevH = devH;
    ctx.lastHostDpr = dpr;
    applyCanvasPresentation(ctx, canvas, devW, devH, dpr);
    ctx.requestPaint?.();
  };
  const initDpr = window.devicePixelRatio || 1;
  const initRect = host.getBoundingClientRect();
  if (initRect.width > 0 && initRect.height > 0) {
    updateFromHost(Math.round(initRect.width * initDpr), Math.round(initRect.height * initDpr), initDpr);
  }
  const ro = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry) return;
    const dpr = window.devicePixelRatio || 1;
    const box = entry.devicePixelContentBoxSize?.[0];
    const expectedW = Math.round(entry.contentRect.width * dpr);
    const expectedH = Math.round(entry.contentRect.height * dpr);
    const useBox =
      box !== undefined &&
      Math.abs(box.inlineSize - expectedW) <= 2 &&
      Math.abs(box.blockSize - expectedH) <= 2;
    const devW = useBox ? box.inlineSize : expectedW;
    const devH = useBox ? box.blockSize : expectedH;
    updateFromHost(devW, devH, dpr);
  });
  try {
    ro.observe(host, { box: 'device-pixel-content-box' });
  } catch {
    ro.observe(host);
  }
  ctx.resizeObserver = ro;
}

function refreshCanvasPresentation(ctx: PixiRenderer): void {
  const canvas = ctx.app?.canvas;
  if (!canvas || ctx.lastHostDevW <= 0 || ctx.lastHostDevH <= 0) return;
  applyCanvasPresentation(ctx, canvas, ctx.lastHostDevW, ctx.lastHostDevH, ctx.lastHostDpr);
}

function effectiveGraphicsQuality(ctx: PixiRenderer): EffectiveGraphicsQuality {
  if (ctx.shaderFallback) return 'retro';
  const req = ctx.urlGraphicsOverride ?? (ctx.settings.graphicsQuality ?? 'auto');
  return req === 'auto' ? (ctx.isSoftwareWebGL ? 'balanced' : 'high') : req;
}

/**
 * Instantiate the 3 WebGL2 AtmosphereLightFilter instances idempotently and sync layer chains.
 * Called by `doInit()` after `probeGlProgram()` succeeds, and safe to invoke headlessly in Vitest
 * to exercise live `[lighting, colorMatrix]` filter wiring without a WebGL context.
 */
export function initLightingFilters(ctx: PixiRenderer): void {
  if (ctx.disposed) return;
  TexturePool.setScreenSize(ctx.sceneScreenUid, RENDER_W, RENDER_H, 1);
  ctx.l0LightFilter ??= new AtmosphereLightFilter(0, ctx.sharedLights);
  ctx.l2aLightFilter ??= new AtmosphereLightFilter(1, ctx.sharedLights);
  ctx.l3LightFilter ??= new AtmosphereLightFilter(2, ctx.sharedLights);
  // Pin explicit resolution: 1 so Pixi TexturePool never upscales pixel-art filter FBOs on fractional displays.
  ctx.l0LightFilter.resolution = 1;
  ctx.l2aLightFilter.resolution = 1;
  ctx.l3LightFilter.resolution = 1;
  syncLayerFilters(ctx);
}

/**
 * Unified filter orchestration across L0..L5 (never touches L2b_AirShadows or L6..L8).
 * - Never attaches `a11yFilter` to parent `L2_GroundUnits` so `L2b_AirShadows` has ZERO
 *   filters and ZERO filtered ancestors.
 * - Guarantees strict `[lighting, colorMatrix]` order on `L0_Terrain`, `L2a_GroundAndBoss`,
 *   and `L3_AirUnits`, and binds shake-compensated `fullPlayfieldFilterArea` on every filtered
 *   layer/sub-container so off-screen particles or clouds never inflate FBO bounds.
 */
function syncLayerFilters(ctx: PixiRenderer): void {
  const eff = effectiveGraphicsQuality(ctx);
  const shadersAllowed = !ctx.shaderFallback && eff !== 'retro';
  const highTier = shadersAllowed && eff === 'high';

  const a11yFilter: Filter | null =
    ctx.settings.colorBlindMode === 'off' ? null : ctx.a11y.filter;
  if (a11yFilter) {
    a11yFilter.resolution = 1;
    a11yFilter.antialias = 'off';
    a11yFilter.padding = 0;
    a11yFilter.clipToViewport = false;
  }

  const useL0Light = shadersAllowed && ctx.l0LightFilter !== null && (highTier || !ctx.isSoftwareWebGL);
  const useL2aLight = highTier && ctx.l2aLightFilter !== null;
  const useL3Light = highTier && ctx.l3LightFilter !== null;

  ctx.anyLightFilterAttached = useL0Light || useL2aLight || useL3Light;
  const useShaderClouds = useL0Light && (highTier || !ctx.isSoftwareWebGL);
  ctx.l0ShaderActive = useShaderClouds;

  // L0_Terrain: strict [lighting, colorMatrix] order
  if (useL0Light && ctx.l0LightFilter) {
    ctx.layers.L0_Terrain.filters = a11yFilter ? [ctx.l0LightFilter, a11yFilter] : [ctx.l0LightFilter];
    setFilterArea(ctx.layers.L0_Terrain, ctx.fullPlayfieldFilterArea);
  } else {
    ctx.layers.L0_Terrain.filters = a11yFilter ? [a11yFilter] : null;
    setFilterArea(ctx.layers.L0_Terrain, a11yFilter ? ctx.fullPlayfieldFilterArea : null);
  }

  // L1_GroundFX, L4_PlayerFire, L5_ExplosionsPickups: a11y ColorMatrixFilter only
  ctx.layers.L1_GroundFX.filters = a11yFilter ? [a11yFilter] : null;
  setFilterArea(ctx.layers.L1_GroundFX, a11yFilter ? ctx.fullPlayfieldFilterArea : null);
  ctx.layers.L4_PlayerFire.filters = a11yFilter ? [a11yFilter] : null;
  setFilterArea(ctx.layers.L4_PlayerFire, a11yFilter ? ctx.fullPlayfieldFilterArea : null);
  ctx.layers.L5_ExplosionsPickups.filters = a11yFilter ? [a11yFilter] : null;
  setFilterArea(ctx.layers.L5_ExplosionsPickups, a11yFilter ? ctx.fullPlayfieldFilterArea : null);

  // L2_GroundUnits: NEVER attach a11yFilter on parent so L2b_AirShadows stays 100% unfiltered!
  ctx.layers.L2_GroundUnits.filters = null;
  setFilterArea(ctx.layers.L2_GroundUnits, null);

  // L2a_GroundAndBoss: strict [lighting, colorMatrix] order
  if (useL2aLight && ctx.l2aLightFilter) {
    ctx.l2GroundAndBoss.filters = a11yFilter ? [ctx.l2aLightFilter, a11yFilter] : [ctx.l2aLightFilter];
    setFilterArea(ctx.l2GroundAndBoss, ctx.fullPlayfieldFilterArea);
  } else {
    ctx.l2GroundAndBoss.filters = a11yFilter ? [a11yFilter] : null;
    setFilterArea(ctx.l2GroundAndBoss, a11yFilter ? ctx.fullPlayfieldFilterArea : null);
  }

  // L2a_GroundFlash & L2c_MidAirClouds: a11y ColorMatrixFilter only; L2b_AirShadows: ALWAYS null
  ctx.l2GroundFlash.filters = a11yFilter ? [a11yFilter] : null;
  setFilterArea(ctx.l2GroundFlash, a11yFilter ? ctx.fullPlayfieldFilterArea : null);
  ctx.l2AirShadows.filters = null;
  setFilterArea(ctx.l2AirShadows, null);
  ctx.l2MidAirClouds.filters = a11yFilter ? [a11yFilter] : null;
  setFilterArea(ctx.l2MidAirClouds, a11yFilter ? ctx.fullPlayfieldFilterArea : null);

  // L3_AirUnits: strict [lighting, colorMatrix] order
  if (useL3Light && ctx.l3LightFilter) {
    ctx.layers.L3_AirUnits.filters = a11yFilter ? [ctx.l3LightFilter, a11yFilter] : [ctx.l3LightFilter];
    setFilterArea(ctx.layers.L3_AirUnits, ctx.fullPlayfieldFilterArea);
  } else {
    ctx.layers.L3_AirUnits.filters = a11yFilter ? [a11yFilter] : null;
    setFilterArea(ctx.layers.L3_AirUnits, a11yFilter ? ctx.fullPlayfieldFilterArea : null);
  }
}

/** Read-only inspection of live filter chains & ancestor isolation across all canonical layers. */
export function inspectFilterWiring(ctx: PixiRenderer): FilterWiringInspection {
  const inspect = (c: Container): ContainerFilterWiring => {
    const filters = c.filters ? [...c.filters] : [];
    let hasFilteredAncestor = false;
    let p = c.parent;
    while (p) {
      if ((p.filters?.length ?? 0) > 0) {
        hasFilteredAncestor = true;
        break;
      }
      p = p.parent;
    }
    return {
      filters,
      count: filters.length,
      hasFilterArea: c.filterArea !== null && c.filterArea !== undefined,
      hasFilteredAncestor,
    };
  };
  return {
    L0_Terrain: inspect(ctx.layers.L0_Terrain),
    L1_GroundFX: inspect(ctx.layers.L1_GroundFX),
    L2_GroundUnits: inspect(ctx.layers.L2_GroundUnits),
    L2a_GroundAndBoss: inspect(ctx.l2GroundAndBoss),
    L2a_GroundFlash: inspect(ctx.l2GroundFlash),
    L2b_AirShadows: inspect(ctx.l2AirShadows),
    L2c_MidAirClouds: inspect(ctx.l2MidAirClouds),
    L3_AirUnits: inspect(ctx.layers.L3_AirUnits),
    L4_PlayerFire: inspect(ctx.layers.L4_PlayerFire),
    L5_ExplosionsPickups: inspect(ctx.layers.L5_ExplosionsPickups),
    L6_EnemyBullets: inspect(ctx.layers.L6_EnemyBullets),
    L7_PlayerHitboxes: inspect(ctx.layers.L7_PlayerHitboxes),
    L8_InWorldHUD: inspect(ctx.layers.L8_InWorldHUD),
  };
}

function resizeBackbufferIfNeeded(ctx: PixiRenderer, w: number, h: number): void {
  const app = ctx.app;
  if (!app) return;
  if (ctx.rendererBackW === w && ctx.rendererBackH === h) return;
  app.renderer.resize(w, h);
  ctx.rendererBackW = w;
  ctx.rendererBackH = h;
}

// c1: CRT / scanline present pass helpers (D12) ────────────────────────────
/**
 * The CRT mode that will actually run: the requested mode (`?crt=` beats the setting) when the present
 * pass is available on this tier (hardware WebGL; never software `'balanced'`, `'retro'` or shader
 * fallback) and the playfield is at least 3 screen px per logical px; otherwise `'off'`.
 */
function resolveCrtPresent(ctx: PixiRenderer, devW: number, devH: number): CrtMode {
  const req = ctx.urlCrtOverride ?? ctx.settings.crtMode ?? 'off';
  if (req === 'off' || ctx.crtShaderFailed) return 'off';
  const eff = effectiveGraphicsQuality(ctx);
  const tierOk = eff === 'high' || (eff === 'balanced' && !ctx.isSoftwareWebGL);
  if (!tierOk || ctx.shaderFallback || ctx.sceneRT === null || ctx.sharpBilinearFilter === null) return 'off';
  if (!crtScaleEligible(crtLogicalScale(devW, devH, RENDER_W / RENDER_SCALE, ctx.rasterH / RENDER_SCALE))) return 'off';
  return req;
}

/** Swap the present sprite between the plain sharp-bilinear filter and the CRT filter (zero cost when off). */
function bindPresentFilter(ctx: PixiRenderer, crtMode: CrtMode, outDevW: number, outDevH: number): void {
  if (crtMode !== 'off' && ctx.crtPresentFilter === null) {
    const gl = (ctx.app?.renderer as unknown as { gl?: WebGLRenderingContext | WebGL2RenderingContext } | undefined)?.gl;
    if (isWebGL2Context(gl) && probeGlProgram(gl, SHARP_BILINEAR_VERT, CRT_PRESENT_FRAG)) {
      ctx.crtPresentFilter = new CrtPresentFilter();
      ctx.crtPresentFilter.setSourceTexture(ctx.sceneRT);
    } else {
      ctx.crtShaderFailed = true;
    }
  }
  const crt = crtMode !== 'off' ? ctx.crtPresentFilter : null;
  if (crt) {
    const logicalH = ctx.rasterH / RENDER_SCALE;
    crt.configure(RENDER_W, ctx.rasterH, outDevW, outDevH, crtPresentParams(crtMode, outDevH, logicalH), logicalH);
    if (!ctx.crtActive) ctx.presentSprite.filters = [crt];
    ctx.crtActive = true;
  } else {
    if (ctx.crtActive && ctx.sharpBilinearFilter) ctx.presentSprite.filters = [ctx.sharpBilinearFilter];
    ctx.crtActive = false;
  }
}

// end c1

/**
 * Unified canvas presentation + 2-stage sharp-bilinear present pass activation:
 * - Exact integer multiple of the `540×720` backbuffer (`540×720`, `1080×1440`), `'integer'` mode, or
 *   `'retro'` at such sizes: bypasses `sceneRT` completely, keeping the native `540×720` backbuffer
 *   with device-pixel origin snapping and CSS `pixelated` scaling.
 * - Whole LOGICAL multiple that is not a backbuffer multiple (`810×1080` = 3× logical = 1.5× backbuffer,
 *   chosen by `'auto'` at 1080p): on hardware WebGL the sharp-bilinear present pass renders it, which maps
 *   each 2×2 backbuffer block (one logical pixel) onto exactly 3×3 screen pixels and only blends
 *   half-logical detail (glow, text). Where that pass is unavailable (software WebGL `'balanced'`,
 *   `'retro'`, shader fallback) the `540×720` backbuffer is CSS-scaled with `pixelated` (nearest), which
 *   also lands every even-aligned logical pixel on exactly `k` screen pixels — never plain bilinear.
 * - Other fractional sizes (`'auto'` / `'sharp_fit'` fills such as `675×900`): resize the renderer to exact
 *   physical `(outDevW, outDevH)` and activate the `sceneRT (540×720) -> SharpBilinearFilter` pass where
 *   the tier allows it, else CSS bilinear.
 */
export function applyCanvasPresentation(ctx: PixiRenderer, canvas: HTMLCanvasElement, devW: number, devH: number, dpr: number): void {
  if (ctx.contextLost) return;
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const slim = ctx.host?.dataset?.slim === 'true';
  const mode = slim ? 'sharp_fit' : ctx.settings.displayScaleMode ?? 'auto';
  const rasterH = slim ? slimRasterHeight(devW, devH) : RENDER_H;
  if (ctx.rasterH !== rasterH) {
    ctx.rasterH = rasterH;
    ctx.root.scale.y = rasterH / RENDER_H;
    // Pixi caches root.localTransform on the reused scene options after the first draw.
    ctx.root.updateLocalTransform();
    ctx.sceneRT?.resize(RENDER_W, rasterH);
  }
  // c1: a CRT mode needs the present pass, so it overrides the integer snap paths below.
  const crtMode = resolveCrtPresent(ctx, devW, devH);
  // end c1
  const kw = Math.round(devW / RENDER_W);
  const kh = Math.round(devH / RENDER_H);
  const isExactInteger =
    kw >= 1 &&
    kw === kh &&
    Math.abs(devW - kw * RENDER_W) <= 1 &&
    Math.abs(devH - kh * RENDER_H) <= 1;
  const logicalW = RENDER_W / RENDER_SCALE;
  const logicalH = RENDER_H / RENDER_SCALE;
  const klw = Math.round(devW / logicalW);
  const klh = Math.round(devH / logicalH);
  const isIntegerLogical =
    klw >= 1 &&
    klw === klh &&
    Math.abs(devW - klw * logicalW) <= 1 &&
    Math.abs(devH - klh * logicalH) <= 1;

  const eff = effectiveGraphicsQuality(ctx);
  // On software WebGL in 'balanced' auto-tier, bypass the extra sceneRT + SharpBilinear blit
  // so software rasterizers keep <= 2-frame latency headroom (full present pass runs on 'high'
  // and on hardware WebGL in both 'high' & 'balanced').
  const allowPresentForTier = eff === 'high' || (eff === 'balanced' && !ctx.isSoftwareWebGL);
  const presentAvailable =
    allowPresentForTier && !ctx.shaderFallback && ctx.sceneRT !== null && ctx.sharpBilinearFilter !== null;

  const snapK =
    crtMode !== 'off' // c1
      ? 0
      : mode === 'integer' && devW >= RENDER_W && devH >= RENDER_H
      ? Math.max(1, Math.floor(Math.min(devW / RENDER_W, devH / RENDER_H)))
      : isExactInteger
        ? kw
        : 0;
  // Whole logical scale without the present pass: nearest-neighbour CSS scale of the 540×720 backbuffer.
  const snapLogicalK = snapK === 0 && isIntegerLogical && !presentAvailable ? klw : 0;

  // Device-pixel origin snapping: a centred fractional frame (e.g. 675 px in a 1104 px well) can sit
  // on a half pixel, which would resample the whole canvas.
  const host = ctx.host;
  let fracX = 0;
  let fracY = 0;
  if (host) {
    const r = host.getBoundingClientRect();
    const ox = (r.left + host.clientLeft) * safeDpr;
    const oy = (r.top + host.clientTop) * safeDpr;
    fracX = ox - Math.floor(ox);
    fracY = oy - Math.floor(oy);
  }

  if (!slim && (snapK >= 1 || snapLogicalK >= 1)) {
    bindPresentFilter(ctx, 'off', 0, 0);
    TexturePool.setScreenSize(ctx.sceneScreenUid, RENDER_W, RENDER_H, 1);
    ctx.presentPassActive = false;
    resizeBackbufferIfNeeded(ctx, RENDER_W, RENDER_H);

    const outW = snapK >= 1 ? RENDER_W * snapK : logicalW * snapLogicalK;
    const outH = snapK >= 1 ? RENDER_H * snapK : logicalH * snapLogicalK;
    const offX = Math.floor((devW - outW) / 2) - fracX;
    const offY = Math.floor((devH - outH) / 2) - fracY;
    canvas.style.width = `${outW / safeDpr}px`;
    canvas.style.height = `${outH / safeDpr}px`;
    canvas.style.left = `${offX / safeDpr}px`;
    canvas.style.top = `${offY / safeDpr}px`;
    canvas.style.imageRendering = 'pixelated';
    return;
  }

  const outDevW = Math.max(1, Math.round(devW));
  const outDevH = Math.max(1, Math.round(devH));
  const wantPresentPass =
    presentAvailable && (crtMode !== 'off' || (mode !== 'integer' && !isExactInteger)) && outDevW > 0 && outDevH > 0; // c1

  if (wantPresentPass) {
    ctx.presentPassActive = true;
    resizeBackbufferIfNeeded(ctx, outDevW, outDevH);
    TexturePool.setScreenSize(ctx.sceneScreenUid, RENDER_W, ctx.rasterH, 1);
    ctx.sharpBilinearFilter?.setSizes(RENDER_W, ctx.rasterH, outDevW, outDevH);
    const wasCrtFailed = ctx.crtShaderFailed;
    bindPresentFilter(ctx, crtMode, outDevW, outDevH); // c1
    if (!wasCrtFailed && ctx.crtShaderFailed) {
      applyCanvasPresentation(ctx, canvas, devW, devH, dpr);
      return;
    }
  } else {
    bindPresentFilter(ctx, 'off', 0, 0); // c1
    ctx.presentPassActive = false;
    resizeBackbufferIfNeeded(ctx, RENDER_W, ctx.rasterH);
    TexturePool.setScreenSize(ctx.sceneScreenUid, RENDER_W, ctx.rasterH, 1);
  }

  canvas.style.left = `${-fracX / safeDpr}px`;
  canvas.style.top = `${-fracY / safeDpr}px`;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.imageRendering = 'auto';
}

export function applyAccessibility(ctx: PixiRenderer): void {
  ctx.a11y.apply(ctx.settings);
  ctx.terrainRibbon?.setVision(ctx.settings.colorBlindMode);
  ctx.layers.L0_Terrain.tint = ctx.a11y.getTerrainDimTint();
  syncLayerFilters(ctx);
  if (ctx.app) {
    refreshCanvasPresentation(ctx);
  }
}

/** Honest GPU VRAM breakdown across Core+Sector atlases, TerrainRibbon, RTs, filter FBOs & text cache. */
export function getVramMetrics(ctx: PixiRenderer): RendererVramMetrics {
  const coreAtlasVramBytes = ctx.hybridAtlas
    ? ctx.hybridAtlas.coreVramBytes
    : ctx.atlas
      ? computeSourcesVramBytes(ctx.atlas.pageSources)
      : 0;
  const sectorAtlasVramBytes = ctx.hybridAtlas ? ctx.hybridAtlas.sectorVramBytes : 0;
  const atlasVramBytes = coreAtlasVramBytes + sectorAtlasVramBytes;
  const terrainRibbonVramBytes = ctx.terrainRibbon ? ctx.terrainRibbon.getVramBytes() : 0;
  const renderTargetsVramBytes =
    (ctx.playerFireRT ? RENDER_W * RENDER_H * 4 : 0) +
    (ctx.sceneRT ? RENDER_W * ctx.rasterH * 4 : 0);

  const l0Filters = ctx.layers.L0_Terrain.filters ?? [];
  const l2aFilters = ctx.l2GroundAndBoss.filters ?? [];
  const l3Filters = ctx.layers.L3_AirUnits.filters ?? [];
  const l1Filters = ctx.layers.L1_GroundFX.filters ?? [];
  const l4Filters = ctx.layers.L4_PlayerFire.filters ?? [];
  const l5Filters = ctx.layers.L5_ExplosionsPickups.filters ?? [];
  const maxPlayfieldChain = Math.max(
    l0Filters.length,
    l2aFilters.length,
    l3Filters.length,
    l1Filters.length,
    l4Filters.length,
    l5Filters.length,
  );
  const hasPlayfieldFilter = maxPlayfieldChain > 0;

  // Account honestly for PixiJS v8 `TexturePool.getOptimalSize(...)` backing allocations!
  const playfieldRes = ctx.l0LightFilter?.resolution === 'inherit'
    ? 1
    : Math.min(
        typeof ctx.l0LightFilter?.resolution === 'number' ? ctx.l0LightFilter.resolution : 1,
        typeof ctx.a11y.filter?.resolution === 'number' ? ctx.a11y.filter.resolution : 1,
      );
  const playfieldBacking = TexturePool.getOptimalSize(RENDER_W, ctx.rasterH, playfieldRes);

  let filterFboVramBytes = 0;
  if (hasPlayfieldFilter) {
    // PixiJS v8 FilterSystem holds 2 simultaneous textures in the playfield bucket when a layer chains
    // >= 2 filters (e.g. [AtmosphereLightFilter, ColorMatrixFilter]).
    const playfieldFboCount = maxPlayfieldChain >= 2 ? 2 : 1;
    filterFboVramBytes += playfieldFboCount * playfieldBacking.width * playfieldBacking.height * 4;
  }
  if (ctx.presentPassActive) {
    const presentBacking = TexturePool.getOptimalSize(
      Math.max(1, Math.round(ctx.presentFilterArea.width)),
      Math.max(1, Math.round(ctx.presentFilterArea.height)),
      1,
    );
    filterFboVramBytes += presentBacking.width * presentBacking.height * 4;
  }

  let textCacheVramBytes = 0;
  for (const tex of ctx.textTextures.values()) {
    if (!tex.source.destroyed) {
      textCacheVramBytes += tex.source.width * tex.source.height * 4;
    }
  }

  return {
    atlasVramBytes,
    coreAtlasVramBytes,
    sectorAtlasVramBytes,
    terrainRibbonVramBytes,
    renderTargetsVramBytes,
    filterFboVramBytes,
    textCacheVramBytes,
    totalVramBytes:
      atlasVramBytes +
      terrainRibbonVramBytes +
      renderTargetsVramBytes +
      filterFboVramBytes +
      textCacheVramBytes,
  };
}

/** Runtime render, shader & honest GPU VRAM diagnostics (backwards-compatible superset of `RenderDiagnostics`). */
export function getRenderDiagnostics(ctx: PixiRenderer, fps = 0): RendererDiagnostics {
  const req = ctx.urlGraphicsOverride ?? (ctx.settings.graphicsQuality ?? 'auto');
  const eff = effectiveGraphicsQuality(ctx);
  const vram = getVramMetrics(ctx);
  return {
    canvasW: ctx.app?.canvas.width ?? RENDER_W,
    canvasH: ctx.app?.canvas.height ?? RENDER_H,
    requestedQuality: req,
    effectiveQuality: eff,
    displayScaleMode: ctx.settings.displayScaleMode ?? 'auto',
    isSoftwareWebGL: ctx.isSoftwareWebGL,
    shaderFallback: ctx.shaderFallback,
    activeLights: ctx.activeLightsCount,
    presentPassActive: ctx.presentPassActive,
    crtActive: ctx.crtActive, // c1
    v8ArtEnabled: true,
    stageTileTerrainActive: isStageTileTerrain(ctx.terrainField),
    v8LoadedPacks: [
      ...(ctx.v8CoreBundle?.dirs ?? []),
      ...(ctx.v8StageBundle?.dirs ?? []),
    ],
    fps,
    atlasVramBytes: vram.atlasVramBytes,
    totalVramBytes: vram.totalVramBytes,
  };
}

export function presentScene(ctx: PixiRenderer, app: Application): void {
  if (ctx.contextLost) return;
  if (ctx.presentPassActive && ctx.sceneRT && ctx.sharpBilinearFilter) {
    ctx.sceneRenderOpts.target = ctx.sceneRT;
    app.renderer.render(
      ctx.sceneRenderOpts as {
        container: Container;
        target: RenderTexture;
        clear: boolean;
        clearColor: [number, number, number, number];
      },
    );
    app.renderer.render(ctx.presentRenderOpts);
  } else {
    app.render();
  }
}

/** Zero-GC per-frame shader uniform & shake-compensated filterArea update. */
export function updateShaders(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, shakeXPx: number, shakeYPx: number): void {
  // Always keep shake-compensated full-playfield filterArea synced (even in 'retro' with a11yFilter active)
  ctx.fullPlayfieldFilterArea.x = -shakeXPx;
  ctx.fullPlayfieldFilterArea.y = -shakeYPx;
  ctx.fullPlayfieldFilterArea.width = RENDER_W;
  ctx.fullPlayfieldFilterArea.height = RENDER_H;

  const eff = effectiveGraphicsQuality(ctx);
  if (!ctx.anyLightFilterAttached || ctx.shaderFallback || eff === 'retro') {
    ctx.activeLightsCount = 0;
    return;
  }

  const biome = biomeForSector(ctx.activeSectorId);
  const highContrast = ctx.settings.colorBlindMode === 'high_contrast';
  const reducedFlash = ctx.settings.reducedFlash;

  // Deterministic interpolated sim time wrapped modulo 3600s (never performance.now())
  const simTime = (((world.tick + alpha) / 60) % 3600 + 3600) % 3600;

  const livingBoss = ctx.vfx.living.boss;
  const ps = ctx.packLightsScratch;
  ps.world = world;
  ps.scrollPx = ctx.scrollPxScratch;
  ps.vfxTick = ctx.vfx.vfxTick;
  ps.bossShutterOpenT = livingBoss.shutterAnimRemainingTicks > 0 ? livingBoss.shutterOpenT : 0;
  ps.bossCores = livingBoss.cores;
  ps.alpha = positionAlpha(ctx, world, alpha);
  ps.shakeXPx = shakeXPx;
  ps.shakeYPx = shakeYPx;
  ps.maxLights = eff === 'high' ? MAX_DYNAMIC_LIGHTS : BALANCED_MAX_LIGHTS;
  ps.reducedFlash = reducedFlash;
  ctx.activeLightsCount = packDynamicLights(ctx.sharedLights, ps as PackDynamicLightsInput);

  const ls = ctx.lightUpdateScratch;
  ls.lightCount = ctx.activeLightsCount;
  ls.sunTintHex = biome.palette.sunTint;
  ls.sunStrength = biome.sunStrength;
  ls.hazeTintHex = biome.palette.hazeTint;
  // v0.8 §4: atmospheric haze is off by default (it only washed contrast out of the top of the field).
  ls.hazeAlpha = 0;
  const cloudDrift =
    biome.id === 'sky_armada'
      ? (world.tick + alpha) * 0.62
      : biome.id === 'stratosphere_apex'
        ? (world.tick + alpha) * 0.75
        : 0;
  ls.scrollPx = (((ctx.scrollPxScratch * RENDER_SCALE * 1.35 + cloudDrift) % 2048) + 2048) % 2048;
  ls.time = simTime;
  ls.cloudShadowAlpha = ctx.l0ShaderActive ? biome.cloudShadowAlpha : 0;
  // v0.8 §4: no terrain value cap; only `high_contrast` keeps 0.85.
  ls.maxTerrainV = highContrast ? 0.85 : 1.0;
  ls.lightGain = 1.0;
  ls.shakeXPx = shakeXPx;
  ls.shakeYPx = shakeYPx;
  ls.inverseCameraY = 1 / ctx.root.scale.y;

  if (ctx.l0LightFilter) {
    // The tiles carry their own light. Only the Sky Citadel and Stratosphere Apex use shader clouds.
    if (isStageTileTerrain(ctx.terrainField)) {
      ls.sunStrength = 0;
      const usesShaderClouds = biome.id === 'sky_armada' || biome.id === 'stratosphere_apex';
      ls.cloudShadowAlpha = usesShaderClouds && !reducedFlash && ctx.settings.screenShake !== 'off' ? 0.14 : 0;
      ctx.l0LightFilter.update(ls);
      ls.sunStrength = biome.sunStrength;
      ls.cloudShadowAlpha = ctx.l0ShaderActive ? biome.cloudShadowAlpha : 0;
    } else {
      ctx.l0LightFilter.update(ls);
    }
  }
  if (eff === 'high') {
    ctx.l2aLightFilter?.update(ls);
    ctx.l3LightFilter?.update(ls);
  }
}

export function handleContextLost(ctx: PixiRenderer, event: Event): void {
  event.preventDefault();
  if (ctx.contextLost) return;
  ctx.contextLost = true;
  ctx.contextLossListener?.(true);
}

export function handleContextRestored(ctx: PixiRenderer): void {
  if (!ctx.contextLost) return;
  ctx.contextLost = false;
  // Pixi restores texture sources. Rebind our cached passes to the new screen target.
  const resize = ctx.app && ctx.lastHostDevW > 0 && ctx.lastHostDevH > 0;
  ctx.rendererBackW = resize ? 0 : ctx.app?.canvas.width ?? RENDER_W;
  ctx.rendererBackH = resize ? 0 : ctx.app?.canvas.height ?? RENDER_H;
  ctx.sceneRenderOpts.target = ctx.sceneRT;
  delete ctx.presentRenderOpts.target;
  ctx.terrainRibbon?.invalidate();
  refreshCanvasPresentation(ctx);
  ctx.contextLossListener?.(false);
  ctx.requestPaint?.();
}

/** Presentation half of `PixiRenderer.dispose()`: filters, present pass, scene target and accessibility chain. */
export function disposePresentation(ctx: PixiRenderer): void {
  for (const id of FILTERED_LAYERS) {
    ctx.layers[id].filters = null;
    setFilterArea(ctx.layers[id], null);
  }
  ctx.l2GroundAndBoss.filters = null;
  setFilterArea(ctx.l2GroundAndBoss, null);
  ctx.l2GroundFlash.filters = null;
  setFilterArea(ctx.l2GroundFlash, null);
  ctx.l2AirShadows.filters = null;
  setFilterArea(ctx.l2AirShadows, null);
  ctx.l2MidAirClouds.filters = null;
  setFilterArea(ctx.l2MidAirClouds, null);
  ctx.sceneRenderOpts.target = null;
  ctx.presentSprite.filters = null;
  ctx.presentSprite.texture = Texture.EMPTY;
  ctx.sharpBilinearFilter?.setSourceTexture(null);
  ctx.l0LightFilter?.destroy();
  ctx.l0LightFilter = null;
  ctx.l2aLightFilter?.destroy();
  ctx.l2aLightFilter = null;
  ctx.l3LightFilter?.destroy();
  ctx.l3LightFilter = null;
  ctx.sharpBilinearFilter?.destroy();
  ctx.sharpBilinearFilter = null;
  // c1
  ctx.crtPresentFilter?.setSourceTexture(null);
  ctx.crtPresentFilter?.destroy();
  ctx.crtPresentFilter = null;
  ctx.crtActive = false;
  // end c1
  ctx.sceneRT?.destroy(true);
  ctx.sceneRT = null;
  ctx.presentSprite.destroy();
  ctx.presentStage.destroy({ children: true });
  ctx.a11y.destroy();
}
