/**
 * PixiJS v8 WebGL2 renderer (ARCHITECTURE §4, CORE_DESIGN §8.1, IMPLEMENTATION_PLAN_V0.3.md).
 *
 * - Strict 9-layer hierarchy (`RENDER_LAYERS`) with altitude-separated sub-containers,
 *   read-only consumer of `WorldState`.
 * - 540×720 (`RENDER_W × RENDER_H`, `RENDER_SCALE = 2`) native Hi-Bit backbuffer at
 *   `resolution: 1`, `autoDensity: false`, `antialias: false`, `roundPixels: true`.
 *   Legacy 1× sprites render at `scale = 2`; native 2× sprites render at `scale = 1`.
 * - `L4_PlayerFire` is group-composited as ONE shared layer: every pilot's shots render at
 *   alpha 1.0 into a single 540×720 offscreen `RenderTexture`, which is then displayed ONCE
 *   at the group alpha (1.0 solo, 0.85 local 2P). Overlapping P1 + P2 plumes never stack.
 * - Accessibility colour matrices apply to `FILTERED_LAYERS` only; `L6_EnemyBullets`,
 *   `L7_PlayerHitboxes`, and `L8_InWorldHUD` are never filtered or dimmed.
 * - All cosmetic randomness lives in `VfxSystem` (isolated `vfxRng`).
 *
 * Facade: `PixiRenderer` owns every container, pool and scratch field, the frame order and teardown. The drawing
 * itself lives in `./pipeline/*`, whose functions take the renderer as `ctx` (type-only import, so the module graph is
 * `renderHelpers` + `spritePool` -> passes -> this file, with no value cycle).
 */
import {
  type Application, type BufferImageSource, Container, Graphics, Rectangle, type RenderTexture, Sprite, Texture,
  TexturePool,
} from 'pixi.js';
// Tauri's strict CSP (src-tauri/tauri.conf.json) omits 'unsafe-eval'. This side-effect import swaps
// Pixi's `new Function` shader/uniform codegen for polyfills; without it `Application.init` throws.
import 'pixi.js/unsafe-eval';
import { type CrtMode, type EffectiveGraphicsQuality, RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';
import type { CampaignSectorId, SectorId, WeaponId } from '@content/types';
import type { EnemySlot, HazardSlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import type { ActiveBannerView } from './arcadeBanners';
import type { BiomeSectorId } from './biomes';
import { type BossOverlayPartInfo, type BossOverlaySprite, type BossVisualSpec, resetBossOverlayStates } from './bossVisuals';
import { type V8C1Sprite, v8C1Reset } from './bossVisualsClassic/c1MiniBoss';
import { DreadnoughtWake } from './bossVisualsCore/dreadnoughtWake';
import { ArmorResponse, ThermalCrossings } from './combatReadability';
import {
  type AccessibilityFilterController, DEFAULT_RENDER_ACCESSIBILITY, type RenderAccessibilitySettings,
  createAccessibilityFilterController,
} from './filters';
import { type SearchlightOccluderBox, SlagFragments, type resolveSolidWallRectPx } from './hazardCues';
import type { ModuleFxFrame } from './moduleFx';
import type { OverhaulRenderFrame } from './overhauls/index';
import { RENDER_LAYERS, type RenderLayerId } from './palette';
import {
  type BossCoreShutterSubTex, createBossOverlayState, destroyBossDynamicTextures, drawBoss, initBossDynamicTextures,
} from './pipeline/bossRenderer';
import {
  drawEnemyBullets, drawFxAndPickups, drawModuleHooks, drawOverhaulPrimitives, drawTelegraphs, drawThermalFlak,
} from './pipeline/combatPassRenderer';
import { type CoverageReadout, drawOverhaulHooks, drawPlayerFire, getLastCoverageStats } from './pipeline/playerFirePass';
import {
  type FilterWiringInspection, type LayerMap, type RendererDiagnostics, type RendererVramMetrics, applyAccessibility,
  applyCanvasPresentation, attachContextListeners, disposePresentation, doInit, getRenderDiagnostics, getVramMetrics,
  handleContextLost, handleContextRestored, initLightingFilters, inspectFilterWiring, presentScene,
  readCrtModeOverride, readGraphicsQualityOverride, readLatencyMarkerFlag, updateShaders,
} from './pipeline/presentation';
import {
  EnemyMotionHistory, OPAQUE_BLACK_CLEAR, type RenderFrameInput, TRANSPARENT_CLEAR, fx, interpScrollPx, positionAlpha,
} from './pipeline/renderHelpers';
import {
  type RuntimeMountHooks, type SectorLoadError, type TerrainContainers, type TerrainRenderHook,
  applyTerrainScrollOrigin, clearSectorSpritePools, executeSectorSwap, mountRuntimeResources, prefetchSector,
  prepareSector, recordSectorLoadStatus, setActiveSectorTilemap, syncAuthoredTerrainScrollOrigin,
} from './pipeline/sectorLifecycle';
import { SpritePool, flushTextTextures, textTexture } from './pipeline/spritePool';
import { drawContrails, drawEnemies, drawEnemy, drawFreightTrain, drawPlayers, observePodPoses } from './pipeline/unitRenderer';
import {
  LATENCY_MARKER_SIZE, type NapalmDecalPlacement, type NapalmHazardTrack, createAirStamp, drawArcadeBanner,
  drawGroundFx, drawHitboxes, drawHud, drawLivingGroundAftermath, drawLivingWaterAndDebris, drawTerrain,
  handleSquadronWipedEvents,
} from './pipeline/worldAndHudRenderer';
import {
  type AtmosphereLightFilter, type AtmosphereLightUpdate, MAX_DYNAMIC_LIGHTS, type PackDynamicLightsInput,
  SharedLightBuffer,
} from './shaders/atmosphereLightFilter';
import type { CrtPresentFilter } from './shaders/crtPresentFilter';
import type { SharpBilinearFilter } from './shaders/sharpBilinearFilter';
import type { V8BossRuntimeRead } from './simGeometry';
import type { HybridSpriteAtlas, SpriteAtlas } from './sprites/atlas';
import { planeSpriteId } from './sprites/bakery/weaponPlanes';
import { type RawBakedSprite, type SpriteId, bakeCoreSprites } from './sprites/proceduralBakery';
import { type V8LoadedPackBundle, type V8SpritePack, releaseV8StagePackCaches } from './sprites/v8Packs';
import { createTerrainFieldForSector } from './terrain/sectorTerrainField';
import { type StageTileData, releaseStageTileCaches } from './terrain/stageTiles/registry';
import type { TerrainRibbon } from './terrain/terrainRibbon';
import type { BiomeTerrainField, SectorTilemapDef } from './terrain/types';
import type { LegacyLookupRecord } from './v8LegacyAudit';
import { type PlayerRingGeometry, type PlayerShotRenderSample, VfxSystem, type v8WreckFireOffsets } from './vfx';

// Public surface: callers import these from the renderer entry, wherever the pipeline keeps them.
export {
  computeCapsuleBeamEndpoints, resolveBossHullPresence,
  type CapsuleBeamGeometry, type V8BossRuntimeRead, type V8EnemyPartRead,
} from './simGeometry';
export {
  AIR_SHADOW_ALPHA, AIR_SHADOW_OFFSET_X, AIR_SHADOW_OFFSET_Y, CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y,
  DESERT_BUNKER_POSES, ENEMY_SPLIT_TURRETS, ENEMY_SPRITES, EnemyMotionHistory, MISSING_SPRITE_PLACEHOLDER_ID,
  type RenderFrameInput, type SplitTurretSpec, enemyHullFrame, enemyPropFrame, interpBossCoord, interpEnemyX,
  interpEnemyY, interpScrollPx, resolveAvailableEnemySprite, resolveSubsurfaceCueMode, turretBarrelRotation, wrapAngle,
} from './pipeline/renderHelpers';
export { hitFlashAreaScale } from './pipeline/spritePool';
export {
  type ContainerFilterWiring, type FilterWiringInspection, type FilterWiringTargetId, type RendererDiagnostics,
  type RendererVramMetrics, readCrtModeOverride,
} from './pipeline/presentation';
export {
  type SectorLoadError, type TerrainContainers, type TerrainRenderHook, resolveSectorPackId,
} from './pipeline/sectorLifecycle';
export { bossSplitHalfPositions, resolveBossOverlaySpriteFrame } from './pipeline/bossRenderer';
export {
  SEA_WAKE_ENEMIES, TAKEOFF_OVERPASS_H, TAKEOFF_OVERPASS_MAX_SCROLL_PX, TAKEOFF_OVERPASS_W, TAKEOFF_OVERPASS_X,
  TAKEOFF_OVERPASS_Y, TAKEOFF_TARMAC_SCALE, TAKEOFF_TARMAC_SHADOW_OFFSET_X, TAKEOFF_TARMAC_SHADOW_OFFSET_Y,
  type TakeoffVisualState, type WingmanPodLayout, type WingtipPip, computeTakeoffVisualState, enemyOverlaySprite,
  enemyStateSprite, resolvePilotWingmanPods, wingPodSpriteId, wingtipPips,
} from './pipeline/unitRenderer';
export {
  type CoverageReadout, FLAMER_DRAGON_CORE_RANGE_FX, clampPlayerFireOpacity, compositedPlayerFireOpacity,
  isFlamerDragonCoreShot, playerFireGroupAlpha,
} from './pipeline/playerFirePass';
export {
  ENEMY_BULLET_ANIM_TICKS_PER_FRAME, FLAK_BURN_RING_R, FLAK_WARNING_RING_R, MEDIUM_ORB_RADIUS_FX,
  TELEGRAPH_WINDOW_TICKS, enemyBulletAnimFrame, enemyBulletSpriteId,
} from './pipeline/combatPassRenderer';
export {
  CLOUD_SHADOW_MAX_ALPHA, LATENCY_MARKER_SIZE, NAPALM_SCORCH_RADIUS_PX, type NapalmDecalPlacement,
  canPlaceNonOverlappingNapalmDecal, resolveBossWindDirection, resolveWindCue,
} from './pipeline/worldAndHudRenderer';

export interface PixiRendererOptions {
  /** Resize or settings changes can require a new canvas frame while paused. */
  readonly requestPaint?: () => void;
  /** Element the canvas is mounted into (sized by the app; the canvas centers inside it). */
  readonly host?: HTMLElement | null;
  /** Pre-baked sprites (default: bake the procedural set). */
  readonly baked?: ReadonlyMap<SpriteId, RawBakedSprite>;
  readonly accessibility?: Readonly<RenderAccessibilitySettings>;
  /** `?latencyMarker=1`: flash a 16×16 white square top-left on input frames. */
  readonly latencyMarker?: boolean;
  readonly runSeed?: number;
}

/** Members without a doc-comment contract are internal state shared with `./pipeline/*`; app code uses the documented API. */
export class PixiRenderer {
  readonly vfx: VfxSystem;

  app: Application | null = null;
  disposed = false;
  initPromise: Promise<boolean> | null = null;
  resizeObserver: ResizeObserver | null = null;
  atlas: SpriteAtlas | null = null;
  hybridAtlas: HybridSpriteAtlas | null = null;
  readonly customBaked: ReadonlyMap<SpriteId, RawBakedSprite> | null;
  readonly bakedCore: ReadonlyMap<SpriteId, RawBakedSprite>;
  /** v0.8 sprite packs: core packs stay in Core atlas; stage packs load lazily into Sector atlas per stage. */
  v8CoreBundle: V8LoadedPackBundle | null = null;
  v8StageBundle: V8LoadedPackBundle | null = null;
  v8StageSectorId: string | null = null;
  v8MountedStageSectorId: string | null = null;
  v8MountedStageBundle: V8LoadedPackBundle | null = null;
  v8Pack: V8SpritePack | null = null;
  /** Per-renderer decoded stage tile kit paired with `prepareSector` so stale loads never clobber the active stage. */
  stageTileData: StageTileData | null = null;
  stageTileSectorId: string | null = null;
  readonly host: HTMLElement | null;
  settings: RenderAccessibilitySettings;
  readonly a11y: AccessibilityFilterController;
  readonly latencyMarkerEnabled: boolean;
  urlGraphicsOverride: EffectiveGraphicsQuality | null;
  isSoftwareWebGL = false;
  shaderFallback = false;
  lastHostDevW = 0;
  lastHostDevH = 0;
  lastHostDpr = 1;
  pendingSectorId: BiomeSectorId | (string & {}) | null = null;
  /** t0: monotonic `prepareSector` call counter (stale stage-tile-kit loads are dropped). */
  prepareSectorSeq = 0;
  pendingInitialScrollPx = 0;
  pendingSectorOriginScrollPx = 0;
  runtimeInitSourceHook: ((src: BufferImageSource) => void) | null = null;
  runtimeWarmupDrawHook: (() => void) | null = null;
  runtimeMounted = false;

  // WebGL2 custom shaders & 2-stage sharp-bilinear present pass
  readonly sharedLights = new SharedLightBuffer();
  l0LightFilter: AtmosphereLightFilter | null = null;
  l2aLightFilter: AtmosphereLightFilter | null = null;
  l3LightFilter: AtmosphereLightFilter | null = null;
  sharpBilinearFilter: SharpBilinearFilter | null = null;
  sceneRT: RenderTexture | null = null;
  rasterH: number = RENDER_H;
  readonly presentStage = new Container({ label: 'presentStage' });
  readonly presentSprite = new Sprite(Texture.EMPTY);
  readonly presentFilterArea = new Rectangle(0, 0, 4, 4);
  presentPassActive = false;
  // c1: CRT present pass (created lazily the first time a CRT mode becomes active; null = never used)
  crtPresentFilter: CrtPresentFilter | null = null;
  crtShaderFailed = false;
  crtActive = false;
  urlCrtOverride: CrtMode | null = readCrtModeOverride();
  // end c1
  // h1: bound predicate matching drawPlayers() so VFX rigs only activate when the v0.8 plane pack loaded (MERGE_REVIEW P2-4).
  readonly isV8PlaneDrawn = (weaponId: WeaponId, pilot: 0 | 1): boolean =>
    this.v8Pack?.aliases.has(planeSpriteId(weaponId, pilot, 0)) === true;
  // end h1
  readonly loggedMissingSpriteIds = new Set<string>();
  lastSectorLoadError: SectorLoadError | null = null;
  v8CoreLoadAttempted = false;
  rendererBackW: number = RENDER_W;
  rendererBackH: number = RENDER_H;
  activeLightsCount = 0;
  anyLightFilterAttached = false;
  l0ShaderActive = false;
  /** Unique negative virtual-screen UID registering the native `540×720` `sceneRT` size in Pixi's `TexturePool`. */
  private static nextSceneScreenUid = -1000;
  readonly sceneScreenUid = PixiRenderer.nextSceneScreenUid--;

  // Preallocated shake-compensated filter area (zero per-frame GC)
  readonly fullPlayfieldFilterArea = new Rectangle(0, 0, RENDER_W, RENDER_H);

  // Preallocated render pass options (zero per-frame GC)
  readonly sceneRenderOpts: {
    container: Container;
    target: RenderTexture | null;
    clear: boolean;
    clearColor: [number, number, number, number];
  };
  readonly presentRenderOpts: {
    target?: RenderTexture;
    container: Container;
    clear: boolean;
    clearColor: [number, number, number, number];
  };

  // Preallocated uniform update scratch objects (zero per-frame GC)
  readonly lightUpdateScratch: { -readonly [K in keyof AtmosphereLightUpdate]: AtmosphereLightUpdate[K] } = {
    lightCount: 0,
    sunTintHex: 0x786e56,
    sunStrength: 0.12,
    hazeTintHex: 0x24343b,
    hazeAlpha: 0.09,
    scrollPx: 0,
    time: 0,
    cloudShadowAlpha: 0.15,
    maxTerrainV: 1.0,
    lightGain: 1.0,
    shakeXPx: 0,
    shakeYPx: 0,
  };
  readonly packLightsScratch: {
    world: Readonly<WorldState> | null;
    explosions: PackDynamicLightsInput['explosions'];
    scrollPx: number;
    vfxTick: number;
    bossShutterOpenT: number;
    bossCores: PackDynamicLightsInput['bossCores'];
    alpha: number;
    shakeXPx: number;
    shakeYPx: number;
    maxLights: number;
    reducedFlash: boolean;
  };

  /** Shaken playfield (L0..L7) + steady HUD layer (L8), in strict order. */
  readonly root = new Container({ label: 'playfield' });
  readonly layers: LayerMap;
  readonly subContainers = new Map<string, Container>();

  // L0 — altitude-separated terrain sub-containers
  readonly l0Terrace: Container;
  readonly l0CanopyAndBridges: Container;
  readonly cloudPool: SpritePool;
  terrainField: BiomeTerrainField;
  terrainOriginPx = 0;
  terrainRibbon: TerrainRibbon | null = null;
  activeSectorId: BiomeSectorId | (string & {}) = 'sec_1_emerald_foothills';
  /** Per-sector authored/imported 20-column tilemaps (`classic_s1..classic_s10` & Wave 3 core maps). */
  readonly sectorTilemaps = new Map<string, SectorTilemapDef>();
  terrainHook: TerrainRenderHook | null = null;
  usesDefaultTerrainHook = false;

  // L1 — Ground FX
  readonly contactShadowPool: SpritePool;
  readonly treadRutGraphics = new Graphics({ label: 'L1a_TreadRuts' });
  readonly groundFxPool: SpritePool;
  readonly huskPool: SpritePool;
  readonly groundSmokePool: SpritePool;
  // L2 — Ground Units, Ground Bosses, Air Shadows (over Ground Boss!), Mid-Air Clouds
  readonly l2GroundAndBoss: Container;
  readonly l2GroundFlash: Container;
  readonly l2AirShadows: Container;
  readonly l2MidAirClouds: Container;
  readonly subsurfaceGraphics = new Graphics({ label: 'L2a_SubsurfaceCues' });
  readonly trainGraphics = new Graphics({ label: 'L2a_TrainCouplers' });
  readonly trainPool: SpritePool;
  readonly groundUnitPool: SpritePool;
  readonly bossPool: SpritePool;
  readonly dreadnoughtWake = new DreadnoughtWake();
  readonly armorResponse = new ArmorResponse();
  readonly thermalCrossings = new ThermalCrossings();
  readonly bossDamageGraphics = new Graphics({ label: 'L2a_BossDamage' });
  readonly groundFlashPool: SpritePool;
  readonly airShadowPool: SpritePool;
  readonly windGraphics = new Graphics({ label: 'L2c_FrostCrosswind' });
  // L3 — Airborne Boss (prepended first under L3_AirUnits!), Contrails, Airborne Units & Players
  readonly airBossPool: SpritePool;
  readonly airBossFlashPool: SpritePool;
  readonly airBossDamageGraphics = new Graphics({ label: 'L3_AirBossDamage' });
  readonly contrailGraphics = new Graphics({ label: 'L3a_ContrailsGfx' });
  readonly airUnitPool: SpritePool;
  readonly airFlashPool: SpritePool;
  readonly playerPool: SpritePool;
  /** Translucent trailing pod links & Focus Lock chevron highlights for VX-5 Volt Wing-Pods (L3d, under pods/ships). */
  readonly podLinkGraphics = new Graphics({ label: 'L3d_WaspPodLinks' });
  /** Cached procedural 2× foreground hangar blast wall overpass (L3, above players, 0 extra texture VRAM). */
  readonly takeoffOverpassGraphics = new Graphics({ label: 'L3d_TakeoffOverpass' });
  takeoffOverpassBuilt = false;
  // L4 (direct container in Solo 1.0 opacity; lazily allocated offscreen RT when groupAlpha < 0.999)
  readonly playerFireComposite = new Container({ label: 'playerFireComposite' });
  readonly playerFireContainer = new Container({ label: 'playerFire' });
  readonly playerFireRenderOpts = {
    container: this.playerFireContainer, target: Texture.EMPTY, clear: true, clearColor: TRANSPARENT_CLEAR,
  };
  readonly playerShotPool: SpritePool;
  playerFireRT: RenderTexture | null = null;
  playerFireCropTex: Texture | null = null;
  readonly playerFireSprite = new Sprite(Texture.EMPTY);
  readonly playerMuzzlePool: SpritePool;
  readonly playerFireEmissivePool: SpritePool;
  /** Refit v2 per-weapon Overhaul draw hooks (L4d, above the player-fire composite). */
  readonly overhaulFxGraphics = new Graphics({ label: 'L4d_OverhaulFx' });
  overhaulFrame: OverhaulRenderFrame | null = null;
  /** Refit v2 Module cues (Stasis bubble, Echo tether, Hijack beam) on L5, above every other L5 child. */
  readonly moduleFxGraphics = new Graphics({ label: 'L5_moduleFx' });
  /** Echo holograms and Hijack wingmen: first child of L3b_AirUnits (under live enemies, under the planes). */
  readonly moduleSpritePool: SpritePool;
  moduleFrame: ModuleFxFrame | null = null;
  moduleAtlas: SpriteAtlas | null = null;
  localPilotMask = 0b11;
  // L5
  readonly flakGraphics = new Graphics({ label: 'L5_flak' });
  readonly searchlightGraphics = new Graphics({ label: 'L5_searchlight' });
  readonly hazardWallPool: SpritePool;
  readonly waterDebrisGraphics = new Graphics({ label: 'L5a_WaterAndDebrisGfx' });
  readonly waterDebrisPool: SpritePool;
  readonly fxPool: SpritePool;
  readonly fxEmissivePool: SpritePool;
  readonly fxGraphics = new Graphics({ label: 'L5_rings' });
  readonly l5BannerGraphics = new Graphics({ label: 'L5_bannerBg' });
  readonly l5BannerPool: SpritePool;
  readonly bombFlash = new Sprite(Texture.WHITE);
  // L6 (UNFILTERED, UNLIT)
  readonly telegraphGraphics = new Graphics({ label: 'L6a_Telegraphs' });
  readonly enemyBeamGraphics = new Graphics({ label: 'L6b_EnemyBeams' });
  readonly bulletPool: SpritePool;
  // L7 (UNFILTERED, UNLIT)
  readonly hitboxGraphics = new Graphics({ label: 'L7_halo' });
  // L8 (UNFILTERED, UNSHAKEN)
  readonly hudGraphics = new Graphics({ label: 'L8_rings' });
  readonly hudPool: SpritePool;
  readonly latencyMarker = new Sprite(Texture.WHITE);

  readonly textTextures = new Map<string, Texture>();
  bossHulkLeftTex: Texture | null = null;
  bossHulkRightTex: Texture | null = null;
  bossHulkLeftShadowTex: Texture | null = null;
  bossHulkRightShadowTex: Texture | null = null;
  readonly coreShutterSubTex: Array<BossCoreShutterSubTex | null> = [];
  dynamicTexBossId: string | null = null;
  readonly slagFragments = new SlagFragments();
  readonly napalmHazardScroll = new Map<number, NapalmHazardTrack>();
  napalmFrameSeq = 0;
  readonly placedNapalmScratch: NapalmDecalPlacement[] = [];
  readonly shotRectScratch = { left: 0, top: 0, width: 0, height: 0 };
  readonly shotSamples: PlayerShotRenderSample[] = [];
  readonly muzzleSamples: PlayerShotRenderSample[] = [];
  readonly shotCursor = { count: 0 };
  readonly muzzleCursor = { count: 0 };
  coverageOverlay = false;
  lastCoverage: CoverageReadout = { coveredPx: 0, coverageRatio: 0 };
  coverageDirty = true;
  lastCoverageHudTick = -1000;
  lastCoverageHudText = '';
  /** Per-frame scratch (zero allocation in the hot path). */
  readonly bossPartsScratch = new Map<string, Readonly<EnemySlot>>();
  readonly placeDirScratch: { s: Sprite; id: SpriteId } = { s: null as unknown as Sprite, id: '' as SpriteId };
  readonly bossOverlayFrameScratch: { id: SpriteId; rotation: number } = { id: '' as SpriteId, rotation: 0 };
  readonly ribbonUpdateScratch: {
    scrollPx: number;
    destroyedBridgeIds: ReadonlySet<number>;
    atlas: SpriteAtlas | null;
    animTick: number;
  };
  prevActualScrollPx = 0;
  currActualScrollPx = 0;
  enemyMotion = new EnemyMotionHistory();
  finalHitStopTick = -1;
  lastScrollTick = -1;
  hasScrollSample = false;
  scrollPxScratch = 0;
  aimX = 0;
  aimY = 0;
  /** Per-pilot interpolated ship centre of the current frame (power aura rings follow it). */
  readonly shipX: [number, number] = [0, 0];
  readonly shipY: [number, number] = [0, 0];
  readonly shipDrawn: [boolean, boolean] = [false, false];
  readonly jetMuzzles = [{ active: false, x: 0, y: 0 }, { active: false, x: 0, y: 0 }];
  // Render-only previous/current Volt Wing-Pod positions for smooth sub-tick interpolation (zero GC).
  readonly podInterpTick: [number, number] = [-1, -1];
  readonly podPrevX: readonly [Float64Array, Float64Array] = [new Float64Array(4), new Float64Array(4)];
  readonly podPrevY: readonly [Float64Array, Float64Array] = [new Float64Array(4), new Float64Array(4)];
  readonly podCurrX: readonly [Float64Array, Float64Array] = [new Float64Array(4), new Float64Array(4)];
  readonly podCurrY: readonly [Float64Array, Float64Array] = [new Float64Array(4), new Float64Array(4)];
  readonly podPositions = [
    { x: new Float64Array(4), y: new Float64Array(4) },
    { x: new Float64Array(4), y: new Float64Array(4) },
  ] as const;
  readonly framePods: (typeof this.podPositions[number] | undefined)[] = [undefined, undefined];
  readonly ringGeometry = new WeakMap<object, PlayerRingGeometry>();
  readonly wreckOffsets = new WeakMap<object, ReturnType<typeof v8WreckFireOffsets>>();

  readonly requestPaint: (() => void) | undefined;

  contextLost = false;
  contextLossListener: ((lost: boolean) => void) | null = null;
  mountedCanvas: HTMLCanvasElement | null = null;
  readonly onContextLost = (event: Event): void => handleContextLost(this, event);
  readonly onContextRestored = (): void => handleContextRestored(this);

  readonly stampAir = createAirStamp(this);
  // ── b1: v0.8 C1 mini-boss (`enemy_classic_heavy_tank`) render-only overlay (src/render/bossVisualsClassic/c1MiniBoss.ts)
  readonly v8C1Out: V8C1Sprite[] = [];
  readonly bossOverlayOut: BossOverlaySprite[] = [];
  readonly bossPartFrames = new Map<string, SpriteId>();
  readonly bossOverlayState = createBossOverlayState(this);
  readonly wallRects: ReturnType<typeof resolveSolidWallRectPx>[] = [];
  readonly solidWallScratch: SearchlightOccluderBox[] = [];
  readonly v8BodyPoseScratch: readonly [number, number, number][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  v8BossOverlayRead: V8BossRuntimeRead | null = null;
  readonly wreckBossV8Scratch: {
    bodyXFx: number[];
    bodyYFx: number[];
    bodyAng1024: number[];
  } = { bodyXFx: [0], bodyYFx: [0], bodyAng1024: [0] };
  readonly lastBossBodyPoses: { dxFx: number; dyFx: number; ang1024: number }[] = [];
  readonly lastBossPartOffsets = new Map<
    string,
    { localDx: number; localDy: number; bodyIndex: number; worldDx: number; worldDy: number; worldAng1024: number }
  >();
  readonly rotatedPartOffset = { dx: 0, dy: 0, rot: 0 };
  lastBossPartBossId: string | null = null;
  // b7: boss fixed-point position / velocity behind `BossOverlayState.partInfo` and `bossVx` (live overlay call only)
  readonly b7Boss = { x: 0, y: 0, vx: 0, live: false };
  readonly b7PartScratch: BossOverlayPartInfo = { dx: 0, dy: 0, hpFrac: 1 };
  /** b9: boss origin (fx) for `bossOverlayState.partPose`. */
  readonly bossOverlayOriginFx: [number, number] = [0, 0];

  // x2: v0.8 N2 anchor sprites (Napalm Slag pool / Solar Flare) on L5, faded like the vector pass (<= 40% alpha).
  x2AnchorSprites = false;
  /** One track per owner and live centre (P1, P2, midpoint), reused each frame. */
  readonly orbitTracks = Array.from({ length: 6 }, () => ({
    x: 0, y: 0, radius: 0, weapon: 'wpn_spread' as WeaponId,
  }));

  // L6 (UNFILTERED, UNLIT) ───────────────────────────────────────────
  // Reuse only the active thermal zones, avoiding a full hazard scan per bullet.
  readonly thermalZones: HazardSlot[] = [];
  readonly thermalScales: number[] = [];
  readonly resolveTextTexture = (text: string, color: number, scale?: 1 | 2): Texture => textTexture(this, text, color, scale);

  constructor(options: PixiRendererOptions = {}) {
    this.requestPaint = options.requestPaint;
    this.host = options.host ?? null;
    this.customBaked = options.baked ?? null;
    this.bakedCore = options.baked ?? bakeCoreSprites();
    this.settings = { ...(options.accessibility ?? DEFAULT_RENDER_ACCESSIBILITY) };
    this.latencyMarkerEnabled = options.latencyMarker ?? readLatencyMarkerFlag();
    this.urlGraphicsOverride = readGraphicsQualityOverride();
    this.terrainField = createTerrainFieldForSector('sec_1_emerald_foothills');
    this.vfx = new VfxSystem(
      options.runSeed ?? 0,
      {
        screenShake: this.settings.screenShake,
        reducedFlash: this.settings.reducedFlash,
      },
      this.terrainField,
    );
    this.packLightsScratch = {
      world: null,
      explosions: this.vfx.explosions,
      scrollPx: 0,
      vfxTick: 0,
      bossShutterOpenT: 0,
      bossCores: this.vfx.living.boss.cores,
      alpha: 0,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: MAX_DYNAMIC_LIGHTS,
      reducedFlash: this.settings.reducedFlash,
    };
    this.ribbonUpdateScratch = {
      scrollPx: 0,
      destroyedBridgeIds: this.vfx.living.destroyedBridgeIds,
      atlas: null,
      animTick: 0,
    };
    this.sceneRenderOpts = {
      container: this.root,
      target: null,
      clear: true,
      clearColor: OPAQUE_BLACK_CLEAR,
    };
    this.presentRenderOpts = {
      container: this.presentStage,
      clear: true,
      clearColor: OPAQUE_BLACK_CLEAR,
    };
    this.a11y = createAccessibilityFilterController({ ...this.settings, colorBlindMode: 'off' });

    const layers = {} as LayerMap;
    for (const id of RENDER_LAYERS) {
      const c = new Container({ label: id });
      layers[id] = c;
      this.root.addChild(c);
    }
    this.layers = layers;

    const addSub = (parent: Container, label: string): Container => {
      const c = new Container({ label });
      parent.addChild(c);
      this.subContainers.set(label, c);
      return c;
    };

    // L0_Terrain: L0c_Terrace, L0d_CanopyAndBridges, L0e_RegionalAir
    this.l0Terrace = addSub(layers.L0_Terrain, 'L0c_Terrace');
    this.l0CanopyAndBridges = addSub(layers.L0_Terrain, 'L0d_CanopyAndBridges');
    this.cloudPool = new SpritePool(addSub(layers.L0_Terrain, 'L0e_RegionalAir'));

    // L1_GroundFX: L1a_ContactShadows, L1b_GroundDecals, L1c_GroundSmoke
    const l1ContactShadows = addSub(layers.L1_GroundFX, 'L1a_ContactShadows');
    l1ContactShadows.addChild(this.treadRutGraphics);
    const l1Decals = addSub(layers.L1_GroundFX, 'L1b_GroundDecals');
    const l1Craters = new Container({ label: 'craters' });
    const l1Husks = new Container({ label: 'husks' });
    l1Decals.addChild(l1Craters, l1Husks);
    const l1Smoke = addSub(layers.L1_GroundFX, 'L1c_GroundSmoke');
    this.contactShadowPool = new SpritePool(l1ContactShadows);
    this.groundFxPool = new SpritePool(l1Craters);
    this.huskPool = new SpritePool(l1Husks);
    this.groundSmokePool = new SpritePool(l1Smoke);

    // L2_GroundUnits: L2a_GroundAndBoss (ground + Boss Colossus), L2a_GroundFlash, L2b_AirShadows, L2c_MidAirClouds
    const l2GroundAndBoss = addSub(layers.L2_GroundUnits, 'L2a_GroundAndBoss');
    this.l2GroundAndBoss = l2GroundAndBoss;
    const l2Train = new Container({ label: 'train' });
    const l2Ground = new Container({ label: 'ground' });
    const l2Boss = new Container({ label: 'boss' });
    l2GroundAndBoss.addChild(this.subsurfaceGraphics, this.trainGraphics, l2Train, l2Ground, l2Boss, this.bossDamageGraphics);
    this.trainPool = new SpritePool(l2Train);
    this.groundUnitPool = new SpritePool(l2Ground);
    this.bossPool = new SpritePool(l2Boss);
    const l2GroundFlash = addSub(layers.L2_GroundUnits, 'L2a_GroundFlash');
    this.l2GroundFlash = l2GroundFlash;
    this.groundFlashPool = new SpritePool(l2GroundFlash);
    const l2AirShadows = addSub(layers.L2_GroundUnits, 'L2b_AirShadows');
    this.l2AirShadows = l2AirShadows;
    this.airShadowPool = new SpritePool(l2AirShadows);
    const l2MidAirClouds = addSub(layers.L2_GroundUnits, 'L2c_MidAirClouds');
    this.l2MidAirClouds = l2MidAirClouds;
    l2MidAirClouds.addChild(this.windGraphics);

    // L3_AirUnits: L3_AirBoss + L3_AirBossFlash prepended FIRST (above L2b_AirShadows & L2c_MidAirClouds,
    // strictly below L3a_Contrails, L3b_AirUnits, L3c_AirFlash & L3d_Players for airborne S6 Otakebi!)
    const l3AirBoss = addSub(layers.L3_AirUnits, 'L3_AirBoss');
    const l3AirBossSprites = new Container({ label: 'airBoss' });
    l3AirBoss.addChild(l3AirBossSprites, this.airBossDamageGraphics);
    this.airBossPool = new SpritePool(l3AirBossSprites);
    const l3AirBossFlash = addSub(layers.L3_AirUnits, 'L3_AirBossFlash');
    this.airBossFlashPool = new SpritePool(l3AirBossFlash);

    const l3Contrails = addSub(layers.L3_AirUnits, 'L3a_Contrails');
    l3Contrails.addChild(this.contrailGraphics);
    const l3AirUnits = addSub(layers.L3_AirUnits, 'L3b_AirUnits');
    const l3ModuleSprites = new Container({ label: 'moduleSprites' });
    l3AirUnits.addChild(l3ModuleSprites);
    this.moduleSpritePool = new SpritePool(l3ModuleSprites);
    const l3AirFlash = addSub(layers.L3_AirUnits, 'L3c_AirFlash');
    const l3Players = addSub(layers.L3_AirUnits, 'L3d_Players');
    l3Players.sortableChildren = true;
    this.airUnitPool = new SpritePool(l3AirUnits);
    this.airFlashPool = new SpritePool(l3AirFlash);
    this.playerPool = new SpritePool(l3Players);
    this.podLinkGraphics.zIndex = -1;
    l3Players.addChild(this.podLinkGraphics);
    this.takeoffOverpassGraphics.zIndex = 100;
    this.takeoffOverpassGraphics.visible = false;
    l3Players.addChild(this.takeoffOverpassGraphics);

    // L4_PlayerFire: shared playerFireComposite (blendMode: 'normal'), un-dimmed L4b_PlayerMuzzles, and additive L4c_PlayerFireEmissive core sub-pass
    this.playerShotPool = new SpritePool(this.playerFireContainer);
    this.playerFireComposite.blendMode = 'normal';
    this.playerFireSprite.label = 'playerFireRTComposite';
    this.playerFireSprite.roundPixels = true;
    this.playerFireSprite.blendMode = 'normal';
    this.playerFireSprite.visible = false;
    this.playerFireComposite.addChild(this.playerFireSprite, this.playerFireContainer);
    layers.L4_PlayerFire.addChild(this.playerFireComposite);
    const l4Muzzles = addSub(layers.L4_PlayerFire, 'L4b_PlayerMuzzles');
    this.playerMuzzlePool = new SpritePool(l4Muzzles);
    const l4Emissive = addSub(layers.L4_PlayerFire, 'L4c_PlayerFireEmissive');
    this.playerFireEmissivePool = new SpritePool(l4Emissive, 'add');
    layers.L4_PlayerFire.addChild(this.overhaulFxGraphics);

    // L5_ExplosionsPickups: L5_flak (MUST stay child [0]), L5_searchlight (additive wedges under L6), L5_hazardWalls, L5a_WaterAndDebris, fx, L5_fxEmissive, L5_rings, L5_bannerBg -> L5_bannerText, bombFlash
    layers.L5_ExplosionsPickups.addChild(this.flakGraphics);
    this.searchlightGraphics.blendMode = 'add';
    layers.L5_ExplosionsPickups.addChild(this.searchlightGraphics);
    const l5HazardWalls = addSub(layers.L5_ExplosionsPickups, 'L5_hazardWalls');
    this.hazardWallPool = new SpritePool(l5HazardWalls);
    const l5WaterAndDebris = addSub(layers.L5_ExplosionsPickups, 'L5a_WaterAndDebris');
    const l5WaterDebrisSprites = new Container({ label: 'waterDebrisSprites' });
    l5WaterAndDebris.addChild(this.waterDebrisGraphics, l5WaterDebrisSprites);
    this.waterDebrisPool = new SpritePool(l5WaterDebrisSprites);
    const l5Fx = addSub(layers.L5_ExplosionsPickups, 'fx');
    this.fxPool = new SpritePool(l5Fx);
    const l5FxEmissive = addSub(layers.L5_ExplosionsPickups, 'L5_fxEmissive');
    this.fxEmissivePool = new SpritePool(l5FxEmissive, 'add');
    layers.L5_ExplosionsPickups.addChild(this.fxGraphics);
    // Dedicated L5 banner graphics STRICTLY BEFORE L5 banner text sprites (restores 100% text contrast over backdrop!)
    layers.L5_ExplosionsPickups.addChild(this.l5BannerGraphics);
    const l5BannerText = addSub(layers.L5_ExplosionsPickups, 'L5_bannerText');
    this.l5BannerPool = new SpritePool(l5BannerText);
    this.bombFlash.label = 'bombFlash';
    this.bombFlash.width = RENDER_W;
    this.bombFlash.height = RENDER_H;
    this.bombFlash.visible = false;
    // Above explosions/pickups, below enemy bullets and hitboxes: never washes out L6/L7.
    layers.L5_ExplosionsPickups.addChild(this.bombFlash);
    layers.L5_ExplosionsPickups.addChild(this.moduleFxGraphics);

    // L6_EnemyBullets: L6a_Telegraphs, L6b_EnemyBeams, bullets (UNFILTERED, UNLIT)
    layers.L6_EnemyBullets.addChild(this.telegraphGraphics, this.enemyBeamGraphics);
    const l6Bullets = addSub(layers.L6_EnemyBullets, 'bullets');
    this.bulletPool = new SpritePool(l6Bullets);

    // L7_PlayerHitboxes: L7_halo, hitboxes (UNFILTERED, UNLIT)
    layers.L7_PlayerHitboxes.addChild(this.hitboxGraphics);

    // L8_InWorldHUD: L8_rings, callouts, latencyMarker (UNFILTERED, UNSHAKEN)
    layers.L8_InWorldHUD.addChild(this.hudGraphics);
    const l8Callouts = addSub(layers.L8_InWorldHUD, 'callouts');
    this.hudPool = new SpritePool(l8Callouts);
    this.latencyMarker.label = 'latencyMarker';
    this.latencyMarker.width = LATENCY_MARKER_SIZE * RENDER_SCALE;
    this.latencyMarker.height = LATENCY_MARKER_SIZE * RENDER_SCALE;
    this.latencyMarker.visible = false;
    layers.L8_InWorldHUD.addChild(this.latencyMarker);
  }

  /** Layer labels in actual draw order (bottom → top), read from the live container tree. */
  getLayerNames(): readonly RenderLayerId[] {
    return this.root.children.map((c) => c.label as RenderLayerId);
  }

  getLayer(id: RenderLayerId): Container {
    return this.layers[id];
  }

  /** Lookup any named altitude sub-container (`L0a_DeepGorge`, `L2a_GroundAndBoss`, `L3a_Contrails`, etc.). */
  getSubContainer(label: string): Container | null {
    return this.subContainers.get(label) ?? null;
  }

  /** Direct access to the `L0_Terrain` altitude sub-containers for `TerrainRibbon` wiring. */
  getTerrainContainers(): TerrainContainers {
    return {
      terrace: this.l0Terrace,
      canopyAndBridges: this.l0CanopyAndBridges,
    };
  }

  /** Attach or detach a custom terrain renderer (e.g. `TerrainRibbon` in Wave 1 integration). */
  setTerrainHook(hook: TerrainRenderHook | null): void {
    if (this.terrainHook === hook) return;
    this.terrainHook?.destroy?.();
    this.terrainHook = hook;
    hook?.attach?.(this.getTerrainContainers());
  }

  get ready(): boolean {
    return this.app !== null && !this.disposed;
  }

  get canvas(): HTMLCanvasElement | null {
    return this.app?.canvas ?? null;
  }

  /**
   * Async WebGL2 init. Safe under React StrictMode double-mount: if `dispose()` ran while
   * `app.init()` was pending, the freshly created app is destroyed immediately and `false`
   * is returned.
   */
  init(): Promise<boolean> {
    this.initPromise ??= this.doInit().catch(err => {
      this.initPromise = null;
      throw err;
    });
    return this.initPromise;
  }

  /** Pending sector pre-warm queued before `init()` completed, or `null` if none. */
  getPendingSectorPreparation(): { readonly sectorId: BiomeSectorId | (string & {}); readonly initialScrollPx: number } | null {
    if (this.pendingSectorId === null) return null;
    return { sectorId: this.pendingSectorId, initialScrollPx: this.pendingInitialScrollPx };
  }

  /** Currently mounted sector ID. */
  get currentSectorId(): BiomeSectorId | (string & {}) {
    return this.activeSectorId;
  }

  /** Currently bound `BiomeTerrainField` (procedural S1–S6 or `AuthoredTileTerrainField`). */
  getTerrainField(): BiomeTerrainField {
    return this.terrainField;
  }

  /** Structured failure detail from the most recent stage preparation, or `null` if all assets loaded. */
  getLastSectorLoadError(): SectorLoadError | null {
    return this.lastSectorLoadError;
  }

  /** Active `HybridSpriteAtlas` (if initialized without custom baked map), for diagnostics & tests. */
  getHybridAtlas(): HybridSpriteAtlas | null {
    return this.hybridAtlas;
  }

  isContextLost(): boolean {
    return this.contextLost;
  }

  setContextLossListener(listener: ((lost: boolean) => void) | null): void {
    this.contextLossListener = listener;
  }

  /**
   * Mount the Hybrid Core+Sector Atlas, TerrainRibbon, and initial boss dynamic sub-textures.
   * Called automatically by `doInit()`, and safe to call directly in headless Vitest tests to
   * exercise the real production `prepareSector()` + PixiJS v8 5-step teardown pipeline without WebGL.
   */
  mountRuntimeResources(hooks?: RuntimeMountHooks): void { mountRuntimeResources(this, hooks); }

  /** Register or clear an authored/imported tilemap for `sectorId`, rebinding the terrain when that sector is active. */
  setActiveSectorTilemap(sectorId: BiomeSectorId | (string & {}), tilemap?: SectorTilemapDef): void {
    setActiveSectorTilemap(this, sectorId, tilemap);
  }

  /** Non-blocking background fetch/decode of the upcoming sector; never mounts or evicts the active sector. */
  prefetchSector(sectorId: CampaignSectorId): void { prefetchSector(this, sectorId); }

  /** Universal Zero-Hitch Sector Pre-Warm: queues until `init()` completes, then runs the 5-step teardown & pre-warm swap. */
  prepareSector(
    sectorId: BiomeSectorId | (string & {}),
    initialScrollPx?: number,
    sectorOriginScrollPx?: number,
  ): void | Promise<void> {
    return prepareSector(this, sectorId, initialScrollPx, sectorOriginScrollPx);
  }

  /** Instantiate the 3 AtmosphereLightFilters idempotently and sync layer chains (safe headlessly). */
  initLightingFilters(): void { initLightingFilters(this); }

  /** Read-only inspection of live filter chains & ancestor isolation across all canonical layers. */
  inspectFilterWiring(): FilterWiringInspection { return inspectFilterWiring(this); }

  /** Last measured L4 coverage (recomputed on demand when the F3 overlay is off). */
  getLastCoverageStats(): CoverageReadout { return getLastCoverageStats(this); }

  /** Honest GPU VRAM breakdown across Core+Sector atlases, TerrainRibbon, RTs, filter FBOs & text cache. */
  getVramMetrics(): RendererVramMetrics { return getVramMetrics(this); }

  /** Runtime render, shader & honest GPU VRAM diagnostics (superset of `RenderDiagnostics`). */
  getRenderDiagnostics(fps?: number): RendererDiagnostics { return getRenderDiagnostics(this, fps); }

  // ───────────────────────────── settings ─────────────────────────────

  setAccessibility(next: Readonly<RenderAccessibilitySettings>): void {
    if (next.graphicsQuality !== undefined && next.graphicsQuality !== this.settings.graphicsQuality) {
      this.urlGraphicsOverride = null;
    }
    if (next.crtMode !== undefined && next.crtMode !== this.settings.crtMode) this.urlCrtOverride = null; // c1
    this.requestPaint?.();
    this.settings = { ...next };
    this.vfx.setSettings({ screenShake: next.screenShake, reducedFlash: next.reducedFlash });
    applyAccessibility(this);
  }

  /** Capture the composed L0 terrain without measuring actors or additive fire as terrain colors. */
  setTerrainOnlyForCapture(enabled: boolean): void {
    for (const id of RENDER_LAYERS) {
      if (id !== 'L0_Terrain') this.layers[id].visible = !enabled;
    }
    // The capture clock is frozen. Reuse the current scene graph and uniforms,
    // including fractional/CRT presentation, without advancing any VFX.
    if (this.app && !this.disposed) presentScene(this, this.app);
  }

  /** F3 live coverage readout. */
  setCoverageOverlay(enabled: boolean): void {
    this.requestPaint?.();
    this.coverageOverlay = enabled;
    this.coverageDirty = true;
    this.lastCoverageHudTick = -1000;
    this.lastCoverageHudText = '';
  }

  // a1: dev-only legacy sprite lookup audit helpers exposed via the debug bridge (zero cost when off)
  setLegacyLookupTracking(enabled: boolean): void {
    this.hybridAtlas?.setLegacyLookupTracking(enabled);
  }

  getLegacyLookups(): Record<string, LegacyLookupRecord> {
    return this.hybridAtlas?.getLegacyLookups() ?? {};
  }

  resetLegacyLookups(): void {
    this.hybridAtlas?.resetLegacyLookups();
  }
  // end a1

  // ───────────────────────────── sim hooks ─────────────────────────────

  /** Call once after every sim tick: consumes the tick's events and advances VFX by one tick. */
  onSimTick(world: Readonly<WorldState>): void {
    // stepWorld decrements before returning. The tick that reaches zero still skipped all motion.
    if (world.hitStopTicks > 0) this.finalHitStopTick = world.tick + world.hitStopTicks;
    else if (world.tick < this.lastScrollTick) this.finalHitStopTick = -1;
    const actualScrollPx = fx(world.timeline.totalScrollPxFx);
    if (!this.hasScrollSample || world.tick <= this.lastScrollTick || actualScrollPx < this.currActualScrollPx) {
      this.prevActualScrollPx = actualScrollPx;
      this.currActualScrollPx = actualScrollPx;
      this.hasScrollSample = true;
    } else {
      this.prevActualScrollPx = this.currActualScrollPx;
      this.currActualScrollPx = actualScrollPx;
    }
    this.lastScrollTick = world.tick;
    if (world.timeline.sectorId !== this.activeSectorId) {
      this.enemyMotion = new EnemyMotionHistory();
      this.prepareSector(world.timeline.sectorId, actualScrollPx, fx(world.timeline.sectorStartScrollPxFx));
    }
    this.enemyMotion.observe(world);
    observePodPoses(this, world);
    this.slagFragments.observe(world);
    this.terrainField.observeTimeline(world.timeline.sectorId, world.timeline.segmentIndex, actualScrollPx);
    syncAuthoredTerrainScrollOrigin(this, world);
    if (world.boss.active && world.boss.bossId === 'boss_s2_dreadnought') {
      this.dreadnoughtWake.sample(world.tick, fx(world.boss.x));
    }
    this.armorResponse.observe(world);
    this.vfx.ingestEvents(world.events, world);
    handleSquadronWipedEvents(this, world);
    this.vfx.observeWorld(world);
    this.vfx.step();
  }

  resetVfx(runSeed: number, sectorId?: BiomeSectorId | (string & {})): void {
    resetBossOverlayStates();
    v8C1Reset();
    this.vfx.reset(runSeed);
    this.dreadnoughtWake.reset();
    this.lastBossPartOffsets.clear();
    this.lastBossBodyPoses.length = 0;
    this.lastBossPartBossId = null;
    this.armorResponse.reset();
    this.slagFragments.clear();
    this.napalmHazardScroll.clear();
    this.takeoffOverpassGraphics.visible = false;
    this.shotSamples.length = 0;
    this.coverageDirty = true;
    if (sectorId !== undefined && sectorId !== this.activeSectorId) {
      this.prepareSector(sectorId, 0);
    } else {
      this.terrainField.reset(this.activeSectorId);
      if (this.usesDefaultTerrainHook && this.terrainRibbon) {
        this.terrainRibbon.invalidate();
      } else {
        this.terrainHook?.reset?.(this.activeSectorId as SectorId);
      }
    }
    this.prevActualScrollPx = 0;
    this.currActualScrollPx = 0;
    this.enemyMotion = new EnemyMotionHistory();
    this.finalHitStopTick = -1;
    this.lastScrollTick = -1;
    this.hasScrollSample = false;
    this.podInterpTick[0] = -1;
    this.podInterpTick[1] = -1;
  }

  render(frame: RenderFrameInput): void {
    if (this.contextLost) return;
    const app = this.app;
    const atlas = this.atlas;
    if (!app || !atlas || this.disposed) return;
    const { world } = frame;
    const timeAlpha = Math.min(1, Math.max(0, frame.alpha));
    const alpha = positionAlpha(this, world, timeAlpha);
    this.localPilotMask = frame.localPilotMask ?? 0b11;
    if (this.textTextures.size > 96) flushTextTextures(this);

    // Shake rounded consistently to native 540×720 render pixels: L0..L7 move as one grid; L8 stays steady.
    const shakeXPx = Math.round(this.vfx.shakeX * RENDER_SCALE);
    const shakeYPx = Math.round(this.vfx.shakeY * RENDER_SCALE);
    for (const id of RENDER_LAYERS) {
      const c = this.layers[id];
      if (id === 'L8_InWorldHUD') c.position.set(0, 0);
      else c.position.set(shakeXPx, shakeYPx);
    }

    if (world.timeline.sectorId !== this.activeSectorId) {
      this.prepareSector(
        world.timeline.sectorId,
        fx(world.timeline.totalScrollPxFx),
        fx(world.timeline.sectorStartScrollPxFx),
      );
    }
    if (world.tick !== this.lastScrollTick) {
      // Un-ticked first frame or debug jump: always pass exact settled scrollPx, never interpolated!
      this.terrainField.observeTimeline(
        world.timeline.sectorId,
        world.timeline.segmentIndex,
        fx(world.timeline.totalScrollPxFx),
      );
    }
    syncAuthoredTerrainScrollOrigin(this, world);

    if (this.hasScrollSample && world.tick === this.lastScrollTick) {
      this.scrollPxScratch = this.prevActualScrollPx + (this.currActualScrollPx - this.prevActualScrollPx) * alpha;
    } else {
      this.scrollPxScratch = interpScrollPx(world.timeline, alpha);
    }

    drawTerrain(this, world, timeAlpha, atlas);
    drawGroundFx(this, world, alpha, atlas);
    drawLivingGroundAftermath(this, world, alpha, atlas);

    // Cross-pass altitude pools: ground contact shadows (L1a), ground+boss flashes (L2a), air shadows (L2b).
    this.contactShadowPool.begin();
    this.groundFlashPool.begin();
    this.airShadowPool.begin();

    drawFreightTrain(this, atlas);
    drawEnemies(this, world, timeAlpha, atlas);
    // Free units keep square pixels. The large multi-part boss and its
    // emplacements remain in world coordinates alongside the attack sockets.
    const sy = this.root.scale.y;
    this.groundUnitPool.fitActors(sy);
    this.groundFlashPool.fitActors(sy);
    this.contactShadowPool.fitActors(sy);
    this.airUnitPool.fitActors(sy);
    this.airFlashPool.fitActors(sy);
    this.airShadowPool.fitActors(sy);
    drawBoss(this, world, timeAlpha, atlas);

    this.contactShadowPool.end();
    this.groundFlashPool.end();

    drawContrails(this, world, timeAlpha);
    drawPlayers(this, world, alpha, atlas);
    this.airShadowPool.end();

    drawPlayerFire(this, world, alpha, atlas, app);
    drawOverhaulHooks(this, world, alpha);
    drawModuleHooks(this, world, alpha, atlas);
    drawLivingWaterAndDebris(this, atlas);
    drawFxAndPickups(this, world, alpha, atlas);
    drawEnemyBullets(this, world, timeAlpha, atlas);
    drawHitboxes(this, world, alpha, atlas);
    drawHud(this, frame);
    this.bulletPool.fitActors(sy);
    this.moduleSpritePool.fitActors(sy);
    this.hudPool.fitActors(sy);
    this.l5BannerPool.fitActors(sy);

    updateShaders(this, world, timeAlpha, shakeXPx, shakeYPx);
    presentScene(this, app);
  }

  // ───────────────────────────── pass entry points ─────────────────────────────
  // Passes never import each other: they cross the DAG through these, and headless tests drive one pass at a time.

  doInit(): Promise<boolean> { return doInit(this); }
  recordSectorLoadStatus(sectorId: string, stageBundle: V8LoadedPackBundle | null, tileData: StageTileData | null): void {
    recordSectorLoadStatus(this, sectorId, stageBundle, tileData);
  }
  applyTerrainScrollOrigin(field: BiomeTerrainField, originPx: number): boolean {
    return applyTerrainScrollOrigin(this, field, originPx);
  }
  executeSectorSwap(
    sectorId: BiomeSectorId | (string & {}),
    initialScrollPx: number,
    doWarmupDraw: boolean,
    sectorOriginScrollPx?: number,
    explicitStageBundle?: V8LoadedPackBundle | null,
    explicitTileData?: StageTileData | null,
    rebuildCoreAtlas?: boolean,
  ): void {
    executeSectorSwap(this, sectorId, initialScrollPx, doWarmupDraw, sectorOriginScrollPx, explicitStageBundle, explicitTileData, rebuildCoreAtlas);
  }
  destroyBossDynamicTextures(): void { destroyBossDynamicTextures(this); }
  initBossDynamicTextures(atlas: SpriteAtlas, spec: BossVisualSpec | null): void { initBossDynamicTextures(this, atlas, spec); }
  attachContextListeners(canvas: HTMLCanvasElement): void { attachContextListeners(this, canvas); }
  applyCanvasPresentation(canvas: HTMLCanvasElement, devW: number, devH: number, dpr: number): void {
    applyCanvasPresentation(this, canvas, devW, devH, dpr);
  }
  presentScene(app: Application): void { presentScene(this, app); }
  updateShaders(world: Readonly<WorldState>, alpha: number, shakeXPx: number, shakeYPx: number): void {
    updateShaders(this, world, alpha, shakeXPx, shakeYPx);
  }
  drawTerrain(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void { drawTerrain(this, world, alpha, atlas); }
  drawGroundFx(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void { drawGroundFx(this, world, alpha, atlas); }
  drawEnemies(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void { drawEnemies(this, world, alpha, atlas); }
  drawEnemy(
    world: Readonly<WorldState>,
    en: Readonly<EnemySlot>,
    timeAlpha: number,
    scrollSpeedFx: number,
    atlas: SpriteAtlas,
    ground: boolean,
    pool: SpritePool,
    flashPool: SpritePool,
  ): void {
    drawEnemy(this, world, en, timeAlpha, scrollSpeedFx, atlas, ground, pool, flashPool);
  }
  drawBoss(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void { drawBoss(this, world, alpha, atlas); }
  drawLivingGroundAftermath(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    drawLivingGroundAftermath(this, world, alpha, atlas);
  }
  drawFreightTrain(atlas: SpriteAtlas): void { drawFreightTrain(this, atlas); }
  drawContrails(world: Readonly<WorldState>, alpha: number): void { drawContrails(this, world, alpha); }
  drawLivingWaterAndDebris(atlas: SpriteAtlas): void { drawLivingWaterAndDebris(this, atlas); }
  drawThermalFlak(world: Readonly<WorldState>, alpha: number, atlas?: SpriteAtlas | null): void {
    drawThermalFlak(this, world, alpha, atlas);
  }
  drawPlayers(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void { drawPlayers(this, world, alpha, atlas); }
  drawPlayerFire(world: Readonly<WorldState>, shotAlpha: number, atlas: SpriteAtlas, app: Application): void {
    drawPlayerFire(this, world, shotAlpha, atlas, app);
  }
  drawFxAndPickups(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    drawFxAndPickups(this, world, alpha, atlas);
  }
  drawOverhaulPrimitives(world: Readonly<WorldState>, alpha: number): void { drawOverhaulPrimitives(this, world, alpha); }
  drawOverhaulHooks(world: Readonly<WorldState>, alpha: number): void { drawOverhaulHooks(this, world, alpha); }
  drawModuleHooks(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    drawModuleHooks(this, world, alpha, atlas);
  }
  drawEnemyBullets(world: Readonly<WorldState>, timeAlpha: number, atlas: SpriteAtlas): void {
    drawEnemyBullets(this, world, timeAlpha, atlas);
  }
  drawTelegraphs(world: Readonly<WorldState>, alpha: number): void { drawTelegraphs(this, world, alpha); }
  drawHitboxes(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void { drawHitboxes(this, world, alpha, atlas); }
  drawArcadeBanner(view: ActiveBannerView, g: Graphics, pool: SpritePool): void { drawArcadeBanner(this, view, g, pool); }
  drawHud(frame: RenderFrameInput): void { drawHud(this, frame); }

  // ───────────────────────────── teardown ─────────────────────────────

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mountedCanvas?.removeEventListener('webglcontextlost', this.onContextLost);
    this.mountedCanvas?.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.mountedCanvas = null;
    this.contextLossListener = null;
    this.contextLost = false;
    this.prepareSectorSeq++;
    this.v8StageBundle = null;
    this.v8StageSectorId = null;
    this.v8MountedStageSectorId = null;
    this.v8MountedStageBundle = null;
    this.v8CoreBundle = null;
    this.v8Pack = null;
    this.stageTileData = null;
    this.stageTileSectorId = null;
    releaseV8StagePackCaches();
    releaseStageTileCaches();
    this.terrainHook?.destroy?.();
    this.terrainHook = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    disposePresentation(this);
    const app = this.app;
    this.app = null;
    if (app) {
      app.stage.removeChild(this.root);
    }
    clearSectorSpritePools(this);
    this.playerPool.clearTextures();
    this.playerShotPool.clearTextures();
    this.playerMuzzlePool.clearTextures();
    this.playerFireEmissivePool.clearTextures();
    this.bulletPool.clearTextures();
    this.hudPool.clearTextures();
    this.cloudPool.clearTextures();
    destroyBossDynamicTextures(this);
    this.slagFragments.clear();
    this.napalmHazardScroll.clear();
    this.playerFireSprite.texture = Texture.EMPTY;
    this.playerFireCropTex?.destroy(false);
    this.playerFireCropTex = null;
    this.playerFireRenderOpts.target = Texture.EMPTY;
    this.playerFireRT?.destroy(true);
    this.playerFireRT = null;
    this.playerFireContainer.removeFromParent();
    this.root.destroy({ children: true });
    if (!this.playerFireContainer.destroyed) {
      this.playerFireContainer.destroy({ children: true });
    }
    for (const t of this.textTextures.values()) t.destroy(true);
    this.textTextures.clear();
    this.subContainers.clear();
    this.atlas?.destroy();
    this.atlas = null;
    this.hybridAtlas = null;
    this.runtimeMounted = false;
    this.runtimeInitSourceHook = null;
    this.runtimeWarmupDrawHook = null;
    TexturePool.removeScreen(this.sceneScreenUid);
    app?.destroy({ removeView: true }, { children: true });
  }
}
