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
 */
import { Application, BufferImageSource, Container, Graphics, Rectangle, RenderTexture, Sprite, Texture, TexturePool, type Filter } from 'pixi.js';
// Tauri's strict CSP (src-tauri/tauri.conf.json) omits 'unsafe-eval'. This side-effect import swaps
// Pixi's `new Function` shader/uniform codegen for polyfills; without it `Application.init` throws.
import 'pixi.js/unsafe-eval';
import { BOSSES } from '@content/bosses';
import { fitActor, slimRasterHeight } from './slimProjection';
import {
  computeCapsuleBeamEndpoints,
  resolveBossHullPresence,
  type CapsuleBeamGeometry,
  type V8BossRuntimeRead,
  type V8EnemyPartRead,
} from './simGeometry';
import { ArmorResponse, ThermalCrossings } from './combatReadability';
import {
  drawBeamEdges,
  drawDamageZone,
  drawSearchlightCone,
  drawShieldRelayLink,
  drawStageHazard,
  drawSubmergedRippleCue,
  isPointInsideSearchlightCone,
  isV8StageHazardKind,
  resolveSolidWallRectPx,
  SlagFragments,
  type SearchlightOccluderBox,
  type SubsurfaceCueMode,
} from './hazardCues';
import { DreadnoughtWake } from './bossVisualsCore/dreadnoughtWake';
import {
  RENDER_H,
  RENDER_SCALE,
  RENDER_TILE_SIZE,
  RENDER_W,
  type EffectiveGraphicsQuality,
  type RenderDiagnostics,
} from '@content/display';
import { ENEMIES } from '@content/enemies';
import { PLANE_HULLS } from '@content/planeHulls';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  isClassicSectorId,
  resolveSectorDef,
  type CampaignSectorId,
  type SectorId,
  type SectorTakeoffIntroDef,
  type WeaponId,
} from '@content/types';
import { SYS_FLAG, SYSTEM_MODULE_PARAMS } from '@content/systemModules';
import { FUSE_MODE } from '@content/v07SimTypes';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { FX_SCALE, INPUT_BIT } from '@sim/constants';
import {
  effectiveGrazeRadiusFx,
  hasSystemFlag,
  trophyBoonMagnitude,
  pilotHitboxRadiusFx,
  type PilotStatsView,
} from '@sim/state/pilotStats';
import { fxWithinRadius, scaleBps } from '@sim/math/fixed';
import {
  enemyIntangible, enemyJammedAt, enemyMarkedByAt, SLOW_FIELD_MIN_SCALE_BPS, slowFieldScaleAt,
  type EnemyBulletSlot, type EnemySlot, type HazardSlot, type PickupKind, type PlayerShotSlot,
} from '@sim/state/pools';
import { setFireRingTrack } from './overhauls/flamer';
import { drawJamSparks, drawMarkReticle, drawSlowedBulletUnderlay, drawWeaponOverhauls, type OverhaulRenderFrame } from './overhauls/index';
import type { PlayerState, WorldState } from '@sim/state/world';
import { hasActiveEnemyBullets, type ActiveBannerView } from './arcadeBanners';
import { drawRegionalAir, type AirStamp } from './regionalAir';
import { biomeForSector, bossBackdropTint, type BiomeSectorId } from './biomes';
import {
  getBossVisualSpec,
  getBossVisualSpecForSector,
  type BossOverlayLayer,
  type BossOverlaySprite,
  type BossOverlayState,
  type BossOverlayPartInfo, // b7
  resolveBossPartVisualState,
  resolveBossThrusterTickShift,
  type BossVisualSpec,
} from './bossVisuals';
import {
  DEFAULT_RENDER_ACCESSIBILITY,
  FILTERED_LAYERS,
  createAccessibilityFilterController,
  type AccessibilityFilterController,
  type RenderAccessibilitySettings,
} from './filters';
import { CONTRAIL_DRIFT_PX, shutterBunkerPose } from './livingWorld';
import { rasterizeText } from './pixelFont';
import {
  ENEMY_BULLET,
  FX,
  HUD,
  PLAYER_FIRE_GROUP_ALPHA,
  PLAYER_FIRE_OPACITY_RANGE,
  PLAYFIELD_H,
  PLAYFIELD_W,
  RENDER_LAYERS,
  TILE_SIZE,
  V03_LIVING,
  V04_PRESENTATION,
  WEAPON,
  type RenderLayerId,
} from './palette';
import {
  ATMOSPHERE_LIGHT_FRAG,
  AtmosphereLightFilter,
  BALANCED_MAX_LIGHTS,
  DEFAULT_FILTER_VERT,
  MAX_DYNAMIC_LIGHTS,
  SharedLightBuffer,
  packDynamicLights,
  type AtmosphereLightUpdate,
  type PackDynamicLightsInput,
} from './shaders/atmosphereLightFilter';
import { isWebGL2Context, probeGlProgram } from './shaders/glProbe';
import { SHARP_BILINEAR_FRAG, SHARP_BILINEAR_VERT, SharpBilinearFilter } from './shaders/sharpBilinearFilter';
// c1: optional CRT / scanline present pass (D12)
import { CRT_PRESENT_FRAG, CrtPresentFilter, crtLogicalScale, crtPresentParams, crtScaleEligible } from './shaders/crtPresentFilter';
import type { CrtMode } from '@content/display';
// end c1
import { AuthoredTileTerrainField, createTerrainFieldForSector, worldYToScreenY } from './terrain/sectorTerrainField';
import { ChunkTerrainField } from './terrain/sector7Volcano';
import { CoreStageTileField } from './terrain/stageTiles/coreStageTileField';
import { TerrainRibbon } from './terrain/terrainRibbon';
import {
  consumeV8StagePackBundle,
  corePackDirs,
  hasV8PackLoaderAvailable,
  loadV8CorePacks,
  mergePackBundles,
  missingPackDirs,
  peekV8StagePackBundle,
  prefetchV8StagePacks,
  resolveMergedV8Mapping,
  stagePackDirsForSector,
  v8DirIndex,
  v8Frame,
  v8StagePacksPending,
  V8_UNIT_RIGS,
  type V8LoadedPackBundle,
  type V8SpritePack,
  type V8UnitRig,
} from './sprites/v8Packs';
import { withLoadTimeout } from './loadTimeout';
import { v8JetAttachments, v8PlaneRig, type JetAttachments } from './sprites/v8PlaneRigs'; // p2: v0.8 plane attach points (props, sockets)
import { V7_JET_EXHAUST, v7JetExhaustFrame } from './sprites/v7PlanesJets'; // p1 (v7-planes-jets)
import { WASP_MUZZLE_DY, v8SeekerTrailSpriteId } from './v8BeamSeeker'; // x1
import { drawV8FloatBanner } from './v8FloatBanner'; // h1: v0.8 floating stencil banners (end h1)
// a1: v0.8 warm-ivory hit-flash & dev-only legacy sprite lookup audit
import { resolveHitFlashStyle } from './v8HitFlash';
import { isV8AuditQueryEnabled, type LegacyLookupRecord } from './v8LegacyAudit';
// end a1
import { isStageTileTerrain, StageTileField } from './terrain/stageTiles/stageTileField'; // b1: Classic + Core stage tile kits
import { decodeStageTiles, peekStageTileData, stageTileKit, stageTileKitPending, type StageTileData } from './terrain/stageTiles/registry'; // t0
import { V8_C1_ENEMY_ID, v8C1Overlay, type V8C1Sprite } from './bossVisualsClassic/c1MiniBoss'; // b1
import { isNonSolidSurface, type BiomeTerrainField, type SectorTilemapDef } from './terrain/types';
import {
  computeSourcesVramBytes,
  createHybridSpriteAtlas,
  createPixiAtlas,
  type AtlasBakedInput,
  type HybridSpriteAtlas,
  type SpriteAtlas,
} from './sprites/atlas';
import { bakeCoreAtlasSprites, type RawBakedSprite, type SpriteId } from './sprites/proceduralBakery';
import {
  PLANE_PROPULSION,
  PLANE_WING_POD_SOCKETS,
  bankSideScale,
  planeBankMask,
  planeSpriteId,
  type BankIdx,
} from './sprites/bakery/weaponPlanes';
import { OVERHAUL_BITS, isLiveFuse, isOrbiter, isPlantedAnchor } from './overhaulVisuals';
import { drawModuleFx, type ModuleFxFrame } from './moduleFx';
import { x2V8AnchorSpriteId } from './v8OverhaulFx'; // x2
import {
  V8_AFTERBURNER_IDS, // p1
  V8_BOW_WAKE_IDS,
  V8_ENEMY_MUZZLE_LG_IDS,
  V8_ENEMY_MUZZLE_SM_IDS,
  V8_FIRE_IDS,
  V8_ORDNANCE_IDS, // p1
  V8_SHOCKWAVE_IDS,
  V8_SMOKE_LG_IDS,
  V8_SMOKE_SM_IDS,
  V8_STEAM_JET_IDS, // p1
  V8_WING_POD_IDS, // p1
  V8_STERN_WAKE_IDS,
  V8_WATER_RIPPLE_IDS,
  V8_WATER_SPLASH_LG_IDS,
  V8_WATER_SPLASH_SM_IDS,
  V8_WASP_POD_IDS,
  V8_WASP_POD_MUZZLE_IDS,
} from './sprites/bakery/v8Fx';
import {
  ORDNANCE_OUTLINE_ALPHA,
  ORDNANCE_OUTLINE_OFFSETS,
  ROTATING_ENEMIES,
  RUNTIME_COLORS,
  V8_WRECK_BURN_TICKS,
  VfxSystem,
  appendArcBoltSamples,
  appendMuzzleSamples,
  appendV8FlamerRibbonStitches,
  computePlayerRingGeometry,
  enemyDamageTier,
  measurePlayerVfxCoverage,
  placeScoreCallout,
  samplePlayerShots,
  v8DebrisSpriteId,
  v8WreckFireOffsets,
  type PlayerRingGeometry,
  type PlayerShotRenderSample,
  type RingFx,
} from './vfx';

// Reusable hot-path stroke/fill styles & Graphics helpers (zero per-frame GC allocations)
const POD_LINK_STROKE = { width: RENDER_SCALE, color: 0, alpha: 0.2 };
const POD_CHEVRON_STROKE = { width: 1.5 * RENDER_SCALE, color: 0, alpha: 0.68 };
const CHAKRAM_TRAIL_FILL = { color: 0, alpha: 0.62 };
const GFX_FILL = { color: 0, alpha: 1 };
const GFX_STROKE: { width: number; color: number; alpha: number } = { width: RENDER_SCALE, color: 0, alpha: 1 };
const GFX_STROKE_ROUND: { width: number; color: number; alpha: number; cap: 'round' } = {
  width: RENDER_SCALE,
  color: 0,
  alpha: 1,
  cap: 'round',
};

function gfxFill(color: number, alpha: number) {
  GFX_FILL.color = color;
  GFX_FILL.alpha = alpha;
  return GFX_FILL;
}

function gfxStroke(width: number, color: number, alpha: number) {
  GFX_STROKE.width = width;
  GFX_STROKE.color = color;
  GFX_STROKE.alpha = alpha;
  return GFX_STROKE;
}

function gfxStrokeRound(width: number, color: number, alpha: number) {
  GFX_STROKE_ROUND.width = width;
  GFX_STROKE_ROUND.color = color;
  GFX_STROKE_ROUND.alpha = alpha;
  return GFX_STROKE_ROUND;
}

/** Skip `Graphics.clear()` when empty so idle Graphics never mark Pixi contexts dirty every frame. */
function clearGraphicsIfNonEmpty(g: Graphics): void {
  if (g.context.instructions.length > 0) g.clear();
}

/** Cached `${base}_d00`..`${base}_d15` sprite ids (zero per-frame template string allocations). */
const DIR_FRAME_ID_CACHE = new Map<string, readonly SpriteId[]>();

function getDirFrameId(base: string, idx: number): SpriteId {
  let list = DIR_FRAME_ID_CACHE.get(base);
  if (!list) {
    const arr: SpriteId[] = new Array(16);
    for (let i = 0; i < 16; i++) arr[i] = `${base}_d${v8Frame(i)}` as SpriteId;
    DIR_FRAME_ID_CACHE.set(base, arr);
    list = arr;
  }
  return list[idx]!;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers (headless-testable)
// ─────────────────────────────────────────────────────────────────────────────

/** Toroidal terrain grid: 9 columns × 13 rows (one spare row for sub-tile scrolling). */
export const TERRAIN_GRID_COLS = PLAYFIELD_W / TILE_SIZE; // 9
export const TERRAIN_GRID_ROWS = PLAYFIELD_H / TILE_SIZE + 1; // 13

/** Clamp user-configured player-fire opacity multiplier into `[0.5, 1.0]` (default `1.0`). */
export function clampPlayerFireOpacity(opacity: number | undefined): number {
  if (opacity === undefined || !Number.isFinite(opacity)) return PLAYER_FIRE_OPACITY_RANGE.default;
  return Math.min(PLAYER_FIRE_OPACITY_RANGE.max, Math.max(PLAYER_FIRE_OPACITY_RANGE.min, opacity));
}

/**
 * Group alpha of the SINGLE shared player-fire composite. Both pilots' shots are
 * drawn at 1.0 into one offscreen RenderTexture, which is composited onto
 * L4_PlayerFire exactly once at this alpha (1.0 solo, 0.85 local 2P), multiplied
 * by the user's `playerFireOpacity` setting (50–100%).
 */
export function playerFireGroupAlpha(
  mode: WorldState['mode'],
  userOpacity: number | undefined = PLAYER_FIRE_OPACITY_RANGE.default,
): number {
  const base = mode === 'coop' ? PLAYER_FIRE_GROUP_ALPHA.coop2p : PLAYER_FIRE_GROUP_ALPHA.solo;
  return base * clampPlayerFireOpacity(userOpacity);
}

/**
 * Final on-screen opacity of player fire at a pixel covered by `overlappingShots`
 * opaque shot sprites (any mix of P1 / P2). Because every shot lands in the same
 * RenderTexture at full alpha, the RT pixel saturates at 1.0 and the one group
 * composite caps the result at `playerFireGroupAlpha(mode, userOpacity)`.
 */
export function compositedPlayerFireOpacity(
  mode: WorldState['mode'],
  overlappingShots: number,
  userOpacity: number | undefined = PLAYER_FIRE_OPACITY_RANGE.default,
): number {
  return overlappingShots > 0 ? playerFireGroupAlpha(mode, userOpacity) : 0;
}

/** Deterministic 4-frame enemy bullet strobe phase driven strictly by interpolated sim time (never `performance.now()`). */
export const ENEMY_BULLET_ANIM_TICKS_PER_FRAME = 3;
export const MEDIUM_ORB_RADIUS_FX = 512;

export function enemyBulletAnimFrame(worldTick: number, alpha: number, reducedFlash: boolean): 0 | 1 | 2 | 3 {
  if (reducedFlash) return 0;
  const simTime = Math.max(0, worldTick + alpha);
  return (Math.floor(simTime / ENEMY_BULLET_ANIM_TICKS_PER_FRAME) & 3) as 0 | 1 | 2 | 3;
}

export function enemyBulletSpriteId(
  shape: EnemyBulletSlot['shape'],
  radiusFx: number,
  highContrast: boolean,
  frame: 0 | 1 | 2 | 3,
): SpriteId {
  const key = shape === 'orb' && radiusFx >= MEDIUM_ORB_RADIUS_FX ? 'med' : shape;
  return BULLET_SPRITES[key][highContrast ? 1 : 0][frame];
}

function hash2(a: number, b: number): number {
  let h = Math.imul(a ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul(b ^ 0x9e3779b9, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 0x1_0000_0000;
}

const RIVER_COL = 1;
const ROAD_COL = 6;
const BRIDGE_PERIOD_ROWS = 18;

/** Deterministic Sector 1 terrain tile at grid column / world row (row grows "ahead"). */
export function terrainTileAt(col: number, worldRow: number, animTick = 0): SpriteId {
  if (col === RIVER_COL) {
    if (((worldRow % BRIDGE_PERIOD_ROWS) + BRIDGE_PERIOD_ROWS) % BRIDGE_PERIOD_ROWS === 7) return 'tile_s1_bridge';
    return ((animTick >> 4) & 1) === 0 ? 'tile_s1_river_0' : 'tile_s1_river_1';
  }
  if (col === ROAD_COL) return 'tile_s1_road_v';
  // forest clusters: low-frequency cell noise + per-tile jitter
  const cluster = hash2(col >> 1, Math.floor(worldRow / 3));
  const jitter = hash2(col, worldRow);
  if (cluster > 0.62 && jitter > 0.2) return 'tile_s1_grass_1';
  if (jitter > 0.86) return 'tile_s1_grass_2';
  return 'tile_s1_grass_0';
}

export const ENEMY_SPRITES: Readonly<Partial<Record<string, SpriteId>>> = {
  // Sector 1 + Universal
  enemy_infantry_squad: 'enemy_infantry',
  enemy_light_tank: 'enemy_tank_light',
  enemy_heavy_tank: 'enemy_tank_heavy',
  enemy_shutter_bunker: 'enemy_bunker_closed',
  enemy_aa_turret: 'enemy_aa_turret',
  enemy_fuel_depot: 'enemy_fuel_depot',
  enemy_bomb_depot: 'enemy_bomb_depot',
  enemy_supply_convoy_truck: 'enemy_supply_convoy',
  enemy_scout_fighter: 'enemy_fighter_scout',
  enemy_flank_interceptor: 'enemy_flank_interceptor',
  enemy_missile_corvette: 'enemy_missile_corvette',
  enemy_heavy_gunship: 'enemy_heavy_gunship',
  enemy_red_blimp: 'blimp_red_carrier',
  enemy_retrofit_zeppelin: 'zeppelin_retrofit',
  enemy_boss_drone: 'enemy_boss_drone',
  // Sector 2 — Azure Armada
  enemy_gunboat: 'enemy_gunboat',
  enemy_destroyer: 'enemy_destroyer',
  enemy_sea_convoy: 'enemy_sea_convoy',
  enemy_torpedo_bomber: 'enemy_torpedo_bomber',
  enemy_coastal_battery: 'enemy_coastal_battery',
  enemy_carrier_ace: 'enemy_carrier_ace',
  // Sector 3 — Foundry Rail Corridor
  enemy_rail_locomotive: 'enemy_rail_locomotive',
  enemy_rail_flak_car: 'enemy_rail_flak_car',
  enemy_rail_cannon_car: 'enemy_rail_cannon_car',
  enemy_heavy_crawler: 'enemy_heavy_crawler',
  enemy_slag_minelayer: 'enemy_slag_minelayer',
  enemy_foundry_interceptor: 'enemy_foundry_interceptor',
  // Sector 4 — Scorched Dune Bastion
  enemy_desert_shutter_bunker: 'enemy_desert_bunker_closed',
  enemy_desert_convoy: 'enemy_desert_convoy',
  enemy_dune_skimmer: 'enemy_dune_skimmer',
  enemy_mirage_ace: 'enemy_mirage_ace',
  enemy_rocket_battery: 'enemy_rocket_battery',
  // Sector 5 — Frostbound Perimeter
  enemy_radar_spire: 'enemy_radar_spire',
  enemy_turret_grid_node: 'enemy_turret_grid_node',
  enemy_cryo_interceptor: 'enemy_cryo_interceptor',
  enemy_glacier_gunship: 'enemy_glacier_gunship',
  enemy_cryo_mine_drone: 'enemy_cryo_mine_drone',
  // Sector 6 — Sky Citadel "Otakebi"
  enemy_sky_frigate: 'enemy_sky_frigate',
  enemy_citadel_flak_turret: 'enemy_citadel_flak_turret',
  enemy_aegis_ace: 'enemy_aegis_ace',
  enemy_citadel_rail_drone: 'enemy_citadel_rail_drone',
  // v0.6 Toaplan Heavy Set-Piece Vehicles & Destructible Landmarks (baked 2× Core sprites)
  enemy_heavy_landship: 'enemy_heavy_landship',
  enemy_heavy_cruiser: 'enemy_heavy_cruiser',
  enemy_super_bomber: 'enemy_super_bomber',
  enemy_heavy_turret: 'enemy_heavy_turret',
  enemy_destructible_hangar: 'enemy_destructible_hangar',
  enemy_destructible_bridge: 'enemy_destructible_bridge',
  enemy_classic_heavy_tank: 'enemy_classic_heavy_tank',
  // Core V2 Sector 7 — Volcanic Caldera (`core-s7-units`)
  enemy_caldera_phalanx: 'enemy_caldera_phalanx',
  enemy_slag_burrower: 'enemy_slag_burrower',
  enemy_cinder_kamikaze: 'enemy_cinder_kamikaze',
  enemy_pyro_cluster_pod: 'enemy_pyro_cluster_pod',
  enemy_slag_valve: 'enemy_slag_valve',
  enemy_ignis_drill_head: 'enemy_ignis_drill_head',
  enemy_ignis_drill_seg: 'enemy_ignis_drill_seg',
  // Core V2 Sector 8 — Tempest Trench (`core-s8-units`)
  enemy_abyssal_sub: 'v8u_s8_abyssal_sub',
  enemy_arc_link_pylon: 'v8u_s8_arc_link_pylon',
  enemy_squall_vortex_pod: 'v8u_s8_squall_vortex_pod_0',
  enemy_aegis_rig_projector: 'v8u_s8_aegis_rig_projector',
  enemy_storm_buoy: 'v8u_s8_storm_buoy_0',
  enemy_hydro_carrier: 'v8u_s8_hydro_carrier',
  enemy_storm_skiff: 'v8u_s8_storm_skiff_b0',
  // Core V2 Sector 9 — Iron Bastion (`core-s9-units`)
  enemy_rail_mortar_wagon: 'v8u_s9_rail_mortar_wagon',
  enemy_mirror_escort: 'v8u_s9_mirror_escort',
  enemy_bastille_drone: 'v8u_s9_bastille_drone',
  enemy_rail_hound: 'v8u_s9_rail_hound',
  enemy_searchlight_tower: 'v8u_s9_searchlight_tower',
  enemy_conduit_relay: 'v8u_s9_conduit_relay',
  enemy_bastion_aegis_projector: 'v8u_s9_aegis_projector_0',
  enemy_blast_door_l: 'v8u_s9_blast_door_l',
  enemy_blast_door_r: 'v8u_s9_blast_door_r',
  enemy_ironwake_loco: 'v8u_s9_ironwake_loco',
  enemy_ironwake_armor: 'v8u_s9_ironwake_armor',
  enemy_ironwake_flak: 'v8u_s9_ironwake_flak',
  enemy_ironwake_cannon: 'v8u_s9_ironwake_cannon',
  enemy_ironwake_coupler: 'v8u_s9_coupler',
  // Core V2 Sector 10 — Apex Overlord (`core-s10-units`)
  enemy_sovereign_royal_guard: 'v8u_s10_royal_guard_b0',
  enemy_sovereign_prism_relay: 'v8u_s10_prism_relay_0',
  enemy_sovereign_catapult_silo: 'v8u_s10_catapult_silo_closed',
  enemy_sovereign_aegis_warden: 'v8u_s10_aegis_warden',
  enemy_sovereign_warden_shield: 'v8u_s10_warden_shield',
  enemy_triarchy_ace: 'v8u_s10_triarchy_ace_b0',
  enemy_deck_supercannon: 'v8u_s10_deck_supercannon_closed',
};

/**
 * Resolve the Sector Pack ID for any Core (`sec_1..sec_6`) or Classic (`classic_s1..classic_s10`)
 * sector directly to itself so every stage mounts its own dedicated v0.8 stage sprite packs.
 */
export function resolveSectorPackId(sectorId: BiomeSectorId | (string & {})): BiomeSectorId | (string & {}) {
  return sectorId;
}

/** Always-present code-painted Core sprite drawn as a hazard-striped box when any sprite id cannot resolve. */
export const MISSING_SPRITE_PLACEHOLDER_ID: SpriteId = 'sprite_missing_placeholder';

/** Structured failure detail captured by `PixiRenderer` when stage sprite packs or tile kits fail after retries. */
export interface SectorLoadError {
  readonly sectorId: string;
  readonly failedPacks: readonly string[];
  readonly tileKitFailed: boolean;
  readonly message: string;
}

/**
 * Total enemy sprite resolver: returns `primary` if present in `atlas`, otherwise falls back to
 * the always-present code-painted hazard-striped placeholder (`MISSING_SPRITE_PLACEHOLDER_ID`).
 * Dead legacy procedural id fallbacks were removed in Phase 6.
 */
export function resolveAvailableEnemySprite(
  atlas: Pick<SpriteAtlas, 'has'>,
  primary: SpriteId,
): SpriteId {
  return atlas.has(primary) ? primary : MISSING_SPRITE_PLACEHOLDER_ID;
}

/** Resolve live stance and shutter frames only when the stage pack supplies them. */
export function enemyStateSprite(
  atlas: Pick<SpriteAtlas, 'has'>,
  en: Readonly<EnemySlot>,
  tick: number,
  enemies?: readonly EnemySlot[],
): SpriteId {
  const base = ENEMY_SPRITES[en.enemyId ?? ''] ?? 'enemy_tank_light';
  let variant: SpriteId | undefined;
  switch (en.enemyId) {
    case 'enemy_slag_burrower':
      if (en.submergedState === 2) variant = 'v8u_s7_slag_burrower_emerge';
      break;
    case 'enemy_slag_valve':
      if (en.maxHpSub > 0 && en.hpSub * 2 <= en.maxHpSub) variant = 'v8u_s7_slag_valve_open';
      break;
    case 'enemy_arc_link_pylon':
      if (en.linkPartnerEnemyUid >= 0) variant = 'v8u_s8_arc_link_pylon_charged';
      break;
    case 'enemy_aegis_rig_projector':
      if (!enemies) break;
      for (let i = 0; i < enemies.length; i++) {
        const ally = enemies[i]!;
        if (ally.active && ally.shieldedByUid === en.uid) {
          variant = 'v8u_s8_aegis_rig_projector_active';
          break;
        }
      }
      break;
    case 'enemy_abyssal_sub':
      if (en.submergedState === 2) variant = 'v8u_s8_abyssal_sub_surface';
      else if (en.submergedState === 1) variant = 'v8u_s8_abyssal_sub_submerged';
      break;
    case 'enemy_hydro_carrier':
      if (en.submergedState === 1) variant = 'v8u_s8_hydro_carrier_submerged';
      break;
    case 'enemy_bastille_drone':
      if (en.stanceTicks <= 0) variant = 'v8u_s9_bastille_drone_unlocked';
      break;
    case 'enemy_rail_hound':
      if (Math.abs(en.vx) >= 64) variant = 'v8u_s9_rail_hound_hop';
      break;
    case 'enemy_sovereign_royal_guard':
      if (en.vx * en.vx + en.vy * en.vy >= 600 * 600) variant = 'v8u_s10_royal_guard_dash';
      break;
    case 'enemy_sovereign_catapult_silo':
      if (en.shutterOpen) variant = 'v8u_s10_catapult_silo_open';
      break;
    case 'enemy_deck_supercannon':
      if (en.shutterOpen) variant = 'v8u_s10_deck_supercannon_open';
      break;
    case 'enemy_caldera_phalanx':
      if (en.stanceTicks > 0) variant = 'v8u_s7_caldera_phalanx_open';
      break;
    case 'enemy_mirror_escort': {
      // One counter per stance. The spent mirror vents even if the stance timer is still running.
      const def = ENEMIES[en.enemyId];
      const spent = tick - en.lastReflectTick < (def.directionalArmor?.stanceHoldTicks ?? 30);
      if (en.stanceTicks > 0 && !spent) variant = 'v8u_s9_mirror_escort_reflect';
      else if (spent || (en.attackTimers[0] ?? 0) > def.attacks[0]!.firstShotDelayTicks) variant = 'v8u_s9_mirror_escort_vent';
      break;
    }
  }
  return variant && atlas.has(variant) ? variant : base;
}

/** Optional authored state overlay composited over an enemy's hull (e.g. S10 Triarchy Binder halo crest). */
export function enemyOverlaySprite(
  atlas: Pick<SpriteAtlas, 'has'>,
  en: Readonly<EnemySlot>,
): SpriteId | null {
  if (
    en.enemyId === 'enemy_triarchy_ace' &&
    (en.splinePathKey === 'custom:11' ||
      en.splinePathKey === 'triarchy_binder' ||
      (Math.abs(en.vx) >= 512 && Math.abs(en.vy) <= 256)) &&
    atlas.has('v8u_s10_triarchy_ace_binder_crest')
  ) {
    return 'v8u_s10_triarchy_ace_binder_crest';
  }
  return null;
}

/** Sea surface vessels that emit animated V-shaped bow/stern wake ripples. */
export const SEA_WAKE_ENEMIES: ReadonlySet<string> = new Set<string>([
  'enemy_gunboat',
  'enemy_destroyer',
  'enemy_sea_convoy',
  'enemy_abyssal_sub',
  'enemy_hydro_carrier',
]);

const PICKUP_SPRITES: Readonly<Record<PickupKind, SpriteId>> = {
  power: 'pickup_p',
  medal: 'pickup_medal',
  bomb: 'pickup_bomb',
  retrofit_crate: 'pickup_blueprint',
  medal_cache: 'pickup_medal',
  // Refit v2 Salvage Rig cell: the P icon frame, tinted cyan and shrunk at draw time, until its bespoke sprite lands.
  shield_cell: 'pickup_p',
};

type BulletVisualKey = EnemyBulletSlot['shape'] | 'med';
type BulletFrameTuple = readonly [SpriteId, SpriteId, SpriteId, SpriteId];

const BULLET_SPRITES = {
  orb: [
    ['bullet_enemy_orb', 'bullet_enemy_orb_1', 'bullet_enemy_orb_2', 'bullet_enemy_orb_3'],
    ['bullet_enemy_orb_hc', 'bullet_enemy_orb_hc_1', 'bullet_enemy_orb_hc_2', 'bullet_enemy_orb_hc_3'],
  ],
  med: [
    ['bullet_enemy_med', 'bullet_enemy_med_1', 'bullet_enemy_med_2', 'bullet_enemy_med_3'],
    ['bullet_enemy_med_hc', 'bullet_enemy_med_hc_1', 'bullet_enemy_med_hc_2', 'bullet_enemy_med_hc_3'],
  ],
  diamond: [
    ['bullet_enemy_diamond', 'bullet_enemy_diamond_1', 'bullet_enemy_diamond_2', 'bullet_enemy_diamond_3'],
    ['bullet_enemy_diamond_hc', 'bullet_enemy_diamond_hc_1', 'bullet_enemy_diamond_hc_2', 'bullet_enemy_diamond_hc_3'],
  ],
  needle: [
    ['bullet_enemy_needle', 'bullet_enemy_needle_1', 'bullet_enemy_needle_2', 'bullet_enemy_needle_3'],
    ['bullet_enemy_needle_hc', 'bullet_enemy_needle_hc_1', 'bullet_enemy_needle_hc_2', 'bullet_enemy_needle_hc_3'],
  ],
} as const satisfies Record<BulletVisualKey, readonly [BulletFrameTuple, BulletFrameTuple]>;

/** Victory/takeoff tail afterburner socket for prop planes (just aft of each plane's tail, logical px). */
const PROP_TAIL_JET_OFFSETS: Readonly<Record<WeaponId, readonly (readonly [number, number])[]>> = Object.freeze(
  Object.fromEntries(
    WEAPON_PLANE_ORDER.map((w) => [w, Object.freeze([Object.freeze([0, (PLANE_HULLS[w].size2x[1] >> 2) - 1] as const)])]),
  ) as Record<WeaponId, readonly (readonly [number, number])[]>,
);

/** N2 anchor hazards never exceed 40% alpha on L5 (keeps the L4 player-fire budget untouched). */
const ANCHOR_MAX_ALPHA = 0.4;

/** `[base, hot]` per-weapon tints for N2 anchors & N1 fuse pips (audited palette tokens). */
const ANCHOR_COLORS: Readonly<Record<WeaponId, readonly [number, number]>> = {
  wpn_flame: [WEAPON.flame.outer, WEAPON.flame.bright],
  wpn_flamer: [WEAPON.flamer.mid, WEAPON.flamer.hot],
  wpn_beam: [WEAPON.beam.mid, WEAPON.beam.core],
  wpn_seeker: [WEAPON.seeker.bright, WEAPON.seeker.core],
  wpn_spread: [WEAPON.spread.bright, WEAPON.spread.core],
  wpn_chakram: [WEAPON.chakram.bright, WEAPON.chakram.hot],
};

/** Dash count of the L7 focus graze ring. */
const GRAZE_RING_DASHES = 16;
// Last, mask the overlapping mint silhouettes under a translucent hull to preserve its livery.
const PILOT_RIM_OFFSETS = [...ORDNANCE_OUTLINE_OFFSETS, [0, 0]] as const;

export interface SplitTurretSpec {
  readonly id: SpriteId;
  /** Local turret ring offset along hull forward (+Y) in logical px. */
  readonly offsetY: number;
}

export const ENEMY_SPLIT_TURRETS: Readonly<Partial<Record<string, SplitTurretSpec>>> = {
  enemy_light_tank: { id: 'enemy_tank_light_turret', offsetY: 0.5 },
  enemy_heavy_tank: { id: 'enemy_tank_heavy_turret', offsetY: 0.5 },
  enemy_aa_turret: { id: 'enemy_aa_turret_gun', offsetY: 0 },
  enemy_destroyer: { id: 'enemy_destroyer_turret', offsetY: 7.5 },
  enemy_coastal_battery: { id: 'enemy_coastal_battery_gun', offsetY: 0 },
  enemy_rail_flak_car: { id: 'enemy_rail_flak_turret', offsetY: 0 },
  enemy_rail_cannon_car: { id: 'enemy_rail_cannon_turret', offsetY: 0.5 },
  enemy_heavy_crawler: { id: 'enemy_heavy_crawler_turret', offsetY: 0.5 },
  enemy_rocket_battery: { id: 'enemy_rocket_battery_pod', offsetY: 0 },
  enemy_turret_grid_node: { id: 'enemy_turret_grid_node_gun', offsetY: 0 },
  enemy_citadel_flak_turret: { id: 'enemy_citadel_flak_turret_gun', offsetY: 0 },
};

// ─────────────────────────────────────────────────────────────────────────────
// Ship wingtip power lights (L3, zero L4 coverage cost)
// ─────────────────────────────────────────────────────────────────────────────

export interface WingtipPip {
  /** Offset from the ship sprite anchor (playfield px, integer). */
  readonly dx: number;
  readonly dy: number;
  /** Pip width in px (Lv 4 gold wing lights are 2 px wide). */
  readonly w: 1 | 2;
  readonly gold: boolean;
}

interface BankWingPipRow {
  /** Left tip pip `dx` (logical px); right tip rightmost logical px (`tipR` shifts left by `w - 1` for Lv 4). */
  readonly tipL: number;
  readonly tipR: number;
  readonly innerL: number;
  readonly innerR: number;
}

interface PlaneWingPipSpec {
  readonly dy: number;
  readonly banks: Readonly<Record<BankIdx, BankWingPipRow>>;
}

const EMPTY_WINGTIP_PIPS: readonly WingtipPip[] = Object.freeze([]);
const BANK_INDICES: readonly BankIdx[] = [-2, -1, 0, 1, 2];

/** True when the full native 2×2 block of logical pixel `(lx, ly)` is opaque hull on a centre-anchored plane mask. */
function planeMaskSolid(mask: ReturnType<typeof planeBankMask>, lx: number, ly: number, w = 1): boolean {
  const cx = mask.w >> 1;
  const cy = mask.h >> 1;
  for (let k = 0; k < w; k++) {
    const x0 = cx + (lx + k) * 2;
    const y0 = cy + ly * 2;
    if (x0 < 0 || y0 < 0 || x0 + 1 >= mask.w || y0 + 1 >= mask.h) return false;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        if (mask.data[(y0 + dy) * mask.w + x0 + dx] !== 1) return false;
      }
    }
  }
  return true;
}

/**
 * Derive per-plane, per-bank wing pip rows straight from the `PLANE_HULLS` bank masks: the pip row is
 * the widest fully-opaque logical wing row, tips sit on its outermost 2-px-solid columns and inner pips
 * halfway in (clear of `PLANE_WING_POD_SOCKETS` when the pod shares the row), so every native 2×2 pixel
 * of every Lv 2–6 pip lands on opaque hull art across all 5 banks.
 */
function derivePlaneWingPipSpec(weaponId: WeaponId): PlaneWingPipSpec {
  const hull = PLANE_HULLS[weaponId];
  const b0 = planeBankMask(weaponId, 0);
  const halfH = (hull.size2x[1] >> 2) - 1;
  let bestDy = 0;
  let bestSpan = -1;
  for (let ly = -halfH; ly <= halfH; ly++) {
    let l = 0;
    while (planeMaskSolid(b0, l - 1, ly, 2)) l--;
    let r = -1;
    while (planeMaskSolid(b0, r + 1, ly, 2)) r++;
    const span = r - l;
    if (span > bestSpan) {
      bestSpan = span;
      bestDy = ly;
    }
  }
  const pod = PLANE_WING_POD_SOCKETS[weaponId][1];
  const podShareRow = Math.abs(pod[1] - bestDy) < 2;
  const banks = {} as Record<BankIdx, BankWingPipRow>;
  for (const bank of BANK_INDICES) {
    const m = planeBankMask(weaponId, bank);
    let tipL = 0;
    while (planeMaskSolid(m, tipL - 1, bestDy, 2)) tipL--;
    // The hard-right Lancer frame cuts one pixel inside the analytic port wing.
    if (weaponId === 'wpn_beam' && bank === 2) tipL++;
    let tipR = -1;
    while (planeMaskSolid(m, tipR, bestDy, 2)) tipR++;
    const podL = Math.round(-Math.abs(pod[0]) * bankSideScale(-1, bank));
    const podR = Math.round(Math.abs(pod[0]) * bankSideScale(1, bank));
    const pickInner = (tip: number, side: -1 | 1, podX: number): number => {
      // Narrow wing rows (Volt Wasp) have no room for a separate inner light: stack it on the tip.
      if (tipR - tipL < 8) return tip;
      const target = Math.round(tip * 0.5);
      for (let d = 0; d <= Math.abs(tip); d++) {
        for (const c of [target + d, target - d]) {
          if (side < 0 ? c <= tip + 1 || c > -1 : c >= tip - 1 || c < 1) continue;
          if (podShareRow && Math.abs(c - podX) <= 1) continue;
          if (planeMaskSolid(m, side < 0 ? c : c - 1, bestDy, 2)) return c;
        }
      }
      return side < 0 ? Math.min(-1, tip + 1) : Math.max(1, tip - 1);
    };
    banks[bank] = { tipL, tipR, innerL: pickInner(tipL, -1, podL), innerR: pickInner(tipR, 1, podR) };
  }
  return { dy: bestDy, banks };
}

type WingtipPipBankTable = Readonly<Record<BankIdx, Readonly<Record<2 | 3 | 4 | 5 | 6, readonly WingtipPip[]>>>>;

function buildWingtipPipTable(): Readonly<Record<WeaponId, WingtipPipBankTable>> {
  const table = {} as Record<WeaponId, WingtipPipBankTable>;
  for (const weaponId of WEAPON_PLANE_ORDER) {
    const spec = derivePlaneWingPipSpec(weaponId);
    const perBank = {} as Record<BankIdx, Readonly<Record<2 | 3 | 4 | 5 | 6, readonly WingtipPip[]>>>;
    for (const bank of BANK_INDICES) {
      const row = spec.banks[bank];
      const lv2: readonly WingtipPip[] = Object.freeze([
        Object.freeze({ dx: row.tipL, dy: spec.dy, w: 1 as const, gold: false }),
        Object.freeze({ dx: row.tipR, dy: spec.dy, w: 1 as const, gold: false }),
      ]);
      const lv3: readonly WingtipPip[] = Object.freeze([
        Object.freeze({ dx: row.tipL, dy: spec.dy, w: 1 as const, gold: false }),
        Object.freeze({ dx: row.tipR, dy: spec.dy, w: 1 as const, gold: false }),
        Object.freeze({ dx: row.innerL, dy: spec.dy, w: 1 as const, gold: false }),
        Object.freeze({ dx: row.innerR, dy: spec.dy, w: 1 as const, gold: false }),
      ]);
      const lv4: readonly WingtipPip[] = Object.freeze([
        Object.freeze({ dx: row.tipL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.tipR - 1, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerR - 1, dy: spec.dy, w: 2 as const, gold: true }),
      ]);
      const lv5: readonly WingtipPip[] = Object.freeze([
        Object.freeze({ dx: row.tipL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.tipR - 1, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerR - 1, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: -1, dy: spec.dy - 2, w: 2 as const, gold: false }),
      ]);
      const lv6: readonly WingtipPip[] = Object.freeze([
        Object.freeze({ dx: row.tipL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.tipR - 1, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerR - 1, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: -2, dy: spec.dy - 2, w: 1 as const, gold: true }),
        Object.freeze({ dx: 1, dy: spec.dy - 2, w: 1 as const, gold: true }),
      ]);
      perBank[bank] = Object.freeze({ 2: lv2, 3: lv3, 4: lv4, 5: lv5, 6: lv6 });
    }
    table[weaponId] = Object.freeze(perBank);
  }
  return Object.freeze(table);
}

/** Module-load precomputed per-plane wingtip pip lookup table (zero per-frame allocation). */
const WINGTIP_PIP_TABLE: Readonly<Record<WeaponId, WingtipPipBankTable>> = buildWingtipPipTable();

/**
 * Wingtip energy pips for a weapon level: Lv 1 none, Lv 2 two tip lights, Lv 3 four lights
 * (tips + inner), Lv 4 four 2 px gold wings, Lv 5 five luminous pips (4 gold + central overdrive),
 * Lv 6 six gold-tipped luminous pips. `bank`: negative = left wing low, positive = right wing low.
 */
export function wingtipPips(
  weaponLevel: number,
  bank: BankIdx = 0,
  weaponId: WeaponId = 'wpn_flamer',
): readonly WingtipPip[] {
  if (weaponLevel <= 1) return EMPTY_WINGTIP_PIPS;
  const tier: 2 | 3 | 4 | 5 | 6 =
    weaponLevel >= 6 ? 6 : weaponLevel === 5 ? 5 : weaponLevel === 4 ? 4 : weaponLevel === 3 ? 3 : 2;
  return WINGTIP_PIP_TABLE[weaponId][bank][tier];
}

/** Socketed wing weapon pod sprite for weapon levels Lv 2..6 (`null` at Lv 1). */
export function wingPodSpriteId(weaponLevel: number): SpriteId | null {
  if (weaponLevel < 2) return null;
  const podLv = Math.max(2, Math.min(6, Math.trunc(weaponLevel))) as 2 | 3 | 4 | 5 | 6;
  return V8_WING_POD_IDS[podLv];
}

/** Thermal flak ring radii (logical px). */
export const FLAK_WARNING_RING_R = 38;
export const FLAK_BURN_RING_R = 24;
export const LATENCY_MARKER_SIZE = 16;

/** Tight ground-unit / Boss Colossus contact shadow offset (logical px). */
export const CONTACT_SHADOW_OFFSET_X = 3;
export const CONTACT_SHADOW_OFFSET_Y = 4;
/** v0.8: ticks for a ship wreck to fade out as it sinks. */
const V8_SINK_TICKS = 240;
/** Airborne enemy & player cast shadow offset onto L2b_AirShadows (logical px). */
export const AIR_SHADOW_OFFSET_X = 22;
export const AIR_SHADOW_OFFSET_Y = 26;
/** Classic Stage 1 foreground hangar blast wall overpass bounds (logical px, cols 2..17, rows 0..2). */
export const TAKEOFF_OVERPASS_X = 27;
export const TAKEOFF_OVERPASS_Y = 312;
export const TAKEOFF_OVERPASS_W = 216;
export const TAKEOFF_OVERPASS_H = 48;
export const TAKEOFF_OVERPASS_MAX_SCROLL_PX = 72;
/** Player tarmac scale & tight landing-gear shadow offset before liftoff climb. */
export const TAKEOFF_TARMAC_SCALE = 0.76;
export const TAKEOFF_TARMAC_SHADOW_OFFSET_X = 2;
export const TAKEOFF_TARMAC_SHADOW_OFFSET_Y = 3;

export interface TakeoffVisualState {
  readonly inTakeoff: boolean;
  readonly climbT: number;
  readonly playerScale: number;
  readonly shadowOffsetX: number;
  readonly shadowOffsetY: number;
  readonly afterburnerScale: number;
  readonly afterburnerAlpha: number;
  readonly overpassVisible: boolean;
  readonly overpassY: number;
}

/**
 * Pure headless computation of Stage 1 runway takeoff climb scale (`0.76× -> 1.00×`),
 * shadow separation (`(2, 3) -> (AIR_SHADOW_OFFSET_X, AIR_SHADOW_OFFSET_Y)`),
 * afterburner warm-up, and foreground hangar blast wall overpass position (`y = 312 + localScrollPx`).
 */
export function computeTakeoffVisualState(
  timeline: Readonly<
    Pick<
      WorldState['timeline'],
      'totalScrollPxFx' | 'sectorStartScrollPxFx' | 'takeoffTotalTicks' | 'takeoffTicksRemaining'
    >
  >,
  intro: SectorTakeoffIntroDef | undefined,
  localScrollPxOverride?: number,
): TakeoffVisualState {
  if (intro === undefined) {
    return {
      inTakeoff: false,
      climbT: 1,
      playerScale: 1,
      shadowOffsetX: AIR_SHADOW_OFFSET_X,
      shadowOffsetY: AIR_SHADOW_OFFSET_Y,
      afterburnerScale: 1,
      afterburnerAlpha: 1,
      overpassVisible: false,
      overpassY: TAKEOFF_OVERPASS_Y,
    };
  }
  const localScrollPx =
    localScrollPxOverride !== undefined
      ? localScrollPxOverride
      : fx(timeline.totalScrollPxFx - timeline.sectorStartScrollPxFx);
  const overpassVisible =
    localScrollPx >= -TAKEOFF_OVERPASS_H && localScrollPx < TAKEOFF_OVERPASS_MAX_SCROLL_PX;
  const overpassY = TAKEOFF_OVERPASS_Y + localScrollPx;
  if (timeline.takeoffTicksRemaining <= 0) {
    return {
      inTakeoff: false,
      climbT: 1,
      playerScale: 1,
      shadowOffsetX: AIR_SHADOW_OFFSET_X,
      shadowOffsetY: AIR_SHADOW_OFFSET_Y,
      afterburnerScale: 1,
      afterburnerAlpha: 1,
      overpassVisible,
      overpassY,
    };
  }
  const elapsed = timeline.takeoffTotalTicks - timeline.takeoffTicksRemaining;
  const climbSpan = Math.max(1, intro.liftoffEndTick - intro.liftoffStartTick);
  const rawT = (elapsed - intro.liftoffStartTick) / climbSpan;
  const climbT = rawT <= 0 ? 0 : rawT >= 1 ? 1 : rawT;
  return {
    inTakeoff: true,
    climbT,
    playerScale: TAKEOFF_TARMAC_SCALE + (1 - TAKEOFF_TARMAC_SCALE) * climbT,
    shadowOffsetX:
      TAKEOFF_TARMAC_SHADOW_OFFSET_X + (AIR_SHADOW_OFFSET_X - TAKEOFF_TARMAC_SHADOW_OFFSET_X) * climbT,
    shadowOffsetY:
      TAKEOFF_TARMAC_SHADOW_OFFSET_Y + (AIR_SHADOW_OFFSET_Y - TAKEOFF_TARMAC_SHADOW_OFFSET_Y) * climbT,
    afterburnerScale: 0.38 + 0.62 * climbT,
    afterburnerAlpha: 0.45 + 0.55 * climbT,
    overpassVisible,
    overpassY,
  };
}
/** Pre-baked silhouette shadow alpha (pure black at 0.62, v0.8 §3.1: solid air shadows 0.60–0.70). */
export const AIR_SHADOW_ALPHA = 0.62;
/** Mid-air cloud shadow alpha cap (never muddies ground contrast). */
export const CLOUD_SHADOW_MAX_ALPHA = 0.18;
/** Attack-timer countdown threshold (ticks) that renders L6a_Telegraphs. */
export const TELEGRAPH_WINDOW_TICKS = 12;
/** Freight train car spacing (logical px) sized for 2× `train_loco` (32 logical H) + `train_flatcar_*` (28 logical H). */
const FREIGHT_LOCO_HALF_H = 16;
const FREIGHT_CAR_HALF_H = 14;
const FREIGHT_COUPLER_GAP = 3;
function freightCarWorldOffset(carIdx: number): number {
  if (carIdx <= 0) return 0;
  return FREIGHT_LOCO_HALF_H + FREIGHT_CAR_HALF_H + FREIGHT_COUPLER_GAP + (carIdx - 1) * (FREIGHT_CAR_HALF_H * 2 + FREIGHT_COUPLER_GAP);
}

const QUARTER_TURN = Math.PI / 2;
const TWO_PI = Math.PI * 2;
const DIR16 = TWO_PI / 16;

function quantize16(rad: number): number {
  return Math.round(rad / DIR16) * DIR16;
}

/** Rotation for a sprite authored facing DOWN (+y) to face the given velocity. */
function faceVelocity(vx: number, vy: number): number {
  return Math.atan2(vy, vx) - QUARTER_TURN;
}

/** Wrap an angle into `(-π, π]`. */
export function wrapAngle(rad: number): number {
  let a = rad % TWO_PI;
  if (a <= -Math.PI) a += TWO_PI;
  else if (a > Math.PI) a -= TWO_PI;
  return a;
}

// ─────────────────────────────────────────────────────────────────────────────
// Core V2 / SIM_SCHEMA_VERSION 8 narrow structural readers & pure helpers
// (compile-clean standalone on v7 AND light up seamlessly with Lane 0A v8 fields)
// ─────────────────────────────────────────────────────────────────────────────

export {
  computeCapsuleBeamEndpoints,
  resolveBossHullPresence,
  type CapsuleBeamGeometry,
  type V8BossRuntimeRead,
  type V8EnemyPartRead,
};

const SOLID_WALL_SLAB_ID = 'v8b_s9_blast_wall_slab' as SpriteId;
const SOLID_WALL_SHADOW_ID = 'v8b_s9_blast_wall_shadow' as SpriteId;
const SOLID_WALL_SHADOW_OFFSET_X = 6;
const SOLID_WALL_SHADOW_OFFSET_Y = 8;

/** Internal zero-GC scratch-writing variant of `resolveBossOverlaySpriteFrame` for the render loop. */
function resolveBossOverlaySpriteFrameInto(
  atlas: { has(id: string): boolean },
  o: Readonly<Pick<BossOverlaySprite, 'id' | 'rotation' | 'dir16Base' | 'dir8Base'>>,
  out: { id: SpriteId; rotation: number },
): boolean {
  const rawRot = o.rotation ?? 0;
  if (o.dir16Base) {
    const dirId = getDirFrameId(o.dir16Base, v8DirIndex(16, rawRot));
    if (atlas.has(dirId)) {
      out.id = dirId;
      out.rotation = 0;
      return true;
    }
  }
  if (o.dir8Base) {
    const dirId = getDirFrameId(o.dir8Base, v8DirIndex(8, rawRot));
    if (atlas.has(dirId)) {
      out.id = dirId;
      out.rotation = 0;
      return true;
    }
  }
  if (atlas.has(o.id)) {
    out.id = o.id;
    out.rotation = rawRot;
    return true;
  }
  return false;
}

/**
 * Resolve an overlay sprite's atlas frame & runtime rotation (D-081):
 * when `o.dir16Base` or `o.dir8Base` is set, looks up pre-lit `${base}_d${dd}` via `v8DirIndex(16 | 8, rotation ?? 0)`
 * and draws at `rotation = 0` to preserve NW key light; falls back to `o.id` + `rotation` when absent.
 */
export function resolveBossOverlaySpriteFrame(
  atlas: { has(id: string): boolean },
  o: Readonly<Pick<BossOverlaySprite, 'id' | 'rotation' | 'dir16Base' | 'dir8Base'>>,
): { readonly id: SpriteId; readonly rotation: number } | null {
  const rawRot = o.rotation ?? 0;
  if (o.dir16Base) {
    const dirId = getDirFrameId(o.dir16Base, v8DirIndex(16, rawRot));
    if (atlas.has(dirId)) return { id: dirId, rotation: 0 };
  }
  if (o.dir8Base) {
    const dirId = getDirFrameId(o.dir8Base, v8DirIndex(8, rawRot));
    if (atlas.has(dirId)) return { id: dirId, rotation: 0 };
  }
  if (atlas.has(o.id)) return { id: o.id, rotation: rawRot };
  return null;
}

/** Select lava-crack glow for volcanic/caldera/foundry sectors vs crisp water/sonar ripples elsewhere. */
export function resolveSubsurfaceCueMode(sectorId: string): SubsurfaceCueMode {
  return sectorId.includes('volcan') || sectorId.includes('caldera') || sectorId.includes('foundry')
    ? 'lava'
    : 'water';
}

/** Slim top D-045 boss bar height budget in logical px (form pips sit strictly inside `0..28`). */
export const BOSS_FORM_PIP_BAND_MAX_Y_LOGICAL = 28;

/**
 * Draw crisp multi-form boss HP pip segments strictly inside the existing slim `D-045` top boss bar
 * (`y = 24..27` logical px, zero added bar height). No-op for single-form bosses (`formCount <= 1`).
 */
export function drawBossFormPips(
  g: Graphics,
  formIndex: number,
  formCount: number,
  hpFrac: number,
  reducedFlash: boolean,
  vfxTick: number,
): void {
  const total = Math.max(1, Math.min(8, Math.trunc(formCount)));
  if (total <= 1) return;
  const active = Math.max(0, Math.min(total - 1, Math.trunc(formIndex)));
  const clampedHp = Math.max(0, Math.min(1, Number.isFinite(hpFrac) ? hpFrac : 1));
  const pipW = 10 * RENDER_SCALE;
  const pipH = 3 * RENDER_SCALE;
  const gap = 3 * RENDER_SCALE;
  const totalW = total * pipW + (total - 1) * gap;
  const startX = Math.round((PLAYFIELD_W * RENDER_SCALE - totalW) / 2);
  const topY = 24 * RENDER_SCALE;
  const pulse = reducedFlash ? 0.85 : 0.72 + 0.28 * (0.5 + 0.5 * Math.sin((vfxTick * TWO_PI) / 18));

  for (let i = 0; i < total; i++) {
    const px = startX + i * (pipW + gap);
    // Crisp dark outline bezel
    g.rect(px - RENDER_SCALE, topY - RENDER_SCALE, pipW + 2 * RENDER_SCALE, pipH + 2 * RENDER_SCALE).fill(
      gfxFill(HUD.pipOutline, 0.92),
    );
    if (i < active) {
      // Defeated form pip
      g.rect(px, topY, pipW, pipH).fill(gfxFill(HUD.pipDead, 0.55));
    } else if (i === active) {
      // Active form pip: crimson fill proportional to current form HP + highlight glint
      g.rect(px, topY, pipW, pipH).fill(gfxFill(HUD.pipDead, 0.7));
      const fillW = Math.max(RENDER_SCALE, Math.round(pipW * clampedHp));
      g.rect(px, topY, fillW, pipH).fill(gfxFill(V04_PRESENTATION.warningVermilion, 0.96));
      g.rect(px, topY, fillW, RENDER_SCALE).fill(gfxFill(HUD.pipAliveHi, 0.65 * pulse));
    } else {
      // Remaining future form pip: solid gold with crisp top specular
      g.rect(px, topY, pipW, pipH).fill(gfxFill(HUD.pipAlive, 0.95));
      g.rect(px, topY, pipW, RENDER_SCALE).fill(gfxFill(HUD.pipAliveHi, 0.72));
    }
  }
}

/**
 * Boss turret barrel rotation toward a target `(dx, dy)` px away. The barrel is authored
 * pointing DOWN (rest = `π/2` world angle), so the aim is taken relative to that rest
 * direction, wrapped into `(-π, π]` FIRST and only then quantized + clamped to the
 * `±π/2` traverse arc. A target above the turret therefore pins the barrel to the nearer
 * side stop instead of snapping it backwards across the arc.
 */
export function turretBarrelRotation(dx: number, dy: number, fullCircle = false): number {
  const rel = wrapAngle(Math.atan2(dy, dx) - QUARTER_TURN);
  // Only authored full-circle sets can traverse past the mechanical stops.
  return fullCircle ? quantize16(rel) : Math.max(-QUARTER_TURN, Math.min(QUARTER_TURN, quantize16(rel)));
}

function fx(v: number): number {
  return v / FX_SCALE;
}

/**
 * Interpolated terrain scroll (px) for a frame at `alpha` between the previous and the
 * current tick. `L0_Terrain`, `L1_GroundFX` decals and ground-anchored explosions all use
 * this SAME value so nothing slides against the terrain at 120/144 Hz.
 */
export function interpScrollPx(timeline: Readonly<Pick<WorldState['timeline'], 'totalScrollPxFx' | 'scrollSpeedFx'>>, alpha: number): number {
  return fx(timeline.totalScrollPxFx - timeline.scrollSpeedFx * (1 - alpha));
}

type EnemyBank = -1 | 0 | 1;

interface EnemyMotion {
  uid: number;
  tick: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  bank: EnemyBank;
}

/** Enter at the authored threshold (24 fx/tick), release below two thirds (16 fx/tick). */
function enemyBank(vx: number, minVx: number, previous: EnemyBank): EnemyBank {
  if (Math.abs(vx) >= minVx) return vx > 0 ? 1 : -1;
  return vx * previous * 3 >= minVx * 2 ? previous : 0;
}

/**
 * One reusable sample per pool slot. Ships drift independently of vx, and both rail and sea
 * mini-bosses can brake or hold despite a nonzero scroll speed. Observe settled positions once
 * per sim tick so high-refresh draws and secondary passes all see the same displacement and bank.
 */
export class EnemyMotionHistory {
  private readonly slots = new WeakMap<Readonly<EnemySlot>, EnemyMotion>();

  observe(world: Readonly<WorldState>): void {
    for (const en of world.pools.enemies) {
      if (!en.active || en.enemyId === null || en.bossPartId !== null) continue;
      const bank = V8_UNIT_RIGS[en.enemyId]?.bank;
      if (!bank && en.layer !== 'ground') continue;
      let m = this.slots.get(en);
      if (!m) {
        m = { uid: -1, tick: -1, x: 0, y: 0, dx: 0, dy: 0, bank: 0 };
        this.slots.set(en, m);
      }
      if (m.uid === en.uid && m.tick === world.tick) continue;
      const consecutive = m.uid === en.uid && m.tick + 1 === world.tick;
      m.dx = consecutive ? en.x - m.x : 0;
      m.dy = consecutive ? en.y - m.y : 0;
      m.bank = bank ? enemyBank(en.vx, bank.minVx, consecutive ? m.bank : 0) : 0;
      m.x = en.x;
      m.y = en.y;
      m.tick = world.tick;
      m.uid = en.uid;
    }
  }

  sample(en: Readonly<EnemySlot>, tick: number): Readonly<EnemyMotion> | undefined {
    const m = this.slots.get(en);
    return m?.uid === en.uid && m.tick === tick ? m : undefined;
  }
}

/** A direction frame is already canonical. A plain hull may still be its legacy atlas alias. */
export function enemyHullFrame(
  id: SpriteId, aliases: ReadonlyMap<string, string>, rig: V8UnitRig, bank: EnemyBank, atlas: Pick<SpriteAtlas, 'has'>,
): SpriteId {
  const frame = aliases.get(id) ?? id;
  if (rig.bank && frame === rig.bank.from && bank !== 0) {
    const rolled = `${rig.bank.base}${bank > 0 ? 'bp1' : 'bm1'}`;
    if (atlas.has(rolled)) return rolled;
  }
  return frame;
}

export function enemyPropFrame(id: SpriteId, props: NonNullable<V8UnitRig['props']>, tick: number, uid: number): SpriteId | null {
  if (!id.startsWith(props.base)) return null;
  return `${props.overlay}${id.slice(props.base.length)}_${((tick >> props.shift) + uid) % props.count}`;
}

/** Interpolate in fixed-point space, falling back to normal path motion before the first observation. */
export function interpEnemyX(en: Readonly<Pick<EnemySlot, 'x' | 'vx'>>, alpha: number, motion?: Readonly<EnemyMotion>): number {
  return fx(en.x - (motion?.dx ?? en.vx) * (1 - alpha));
}

export function interpEnemyY(
  en: Readonly<Pick<EnemySlot, 'y' | 'vy' | 'path'>>, scrollSpeedFx: number, alpha: number, motion?: Readonly<EnemyMotion>,
): number {
  const dy = motion?.dy ?? (en.path === 'scroll_ground' ? scrollSpeedFx
    : en.path === 'rail' ? scrollSpeedFx + en.vy
    : en.path === 'sea_drift' ? scrollSpeedFx + Math.trunc(en.vy / 2)
    : en.vy);
  return fx(en.y - dy * (1 - alpha));
}

/** Interpolated, pixel-snapped boss anchor (shared by the hull, turrets and the thermal flak ring). */
export function interpBossCoord(pos: number, vel: number, alpha: number): number {
  return Math.round(fx(pos - vel * (1 - alpha)));
}

/**
 * Logical X centers of the port and starboard halves of the split blackened Colossus hulk
 * (`boss_s1_hulk_split` is 116 logical px wide → `halfLogicalW = 58`). Separation between
 * halves widens strictly by `2 * splitGapPx`.
 */
export function bossSplitHalfPositions(
  wx: number,
  splitGapPx: number,
  halfLogicalW = 58,
): readonly [number, number] {
  return [wx - halfLogicalW / 2 - splitGapPx, wx + halfLogicalW / 2 + splitGapPx];
}

/** Escort pod kinds still rendered by v0.7 (only the Point-Defense Drone System Module is live). */
export type WingmanPodKind = 'flank_turrets' | 'micro_missile' | 'point_defense';

export interface WingmanPodLayout {
  readonly kind: WingmanPodKind;
  readonly spriteId: SpriteId;
  /** Logical offsets `(dx, dy)` relative to the pilot's anchor. */
  readonly offsets: readonly (readonly [number, number])[];
}

const WINGMAN_POD_LAYOUTS: Readonly<Record<WingmanPodKind, WingmanPodLayout>> = {
  flank_turrets: {
    kind: 'flank_turrets',
    spriteId: 'drone_flank',
    offsets: [
      [-15, 8],
      [15, 8],
    ],
  },
  micro_missile: {
    kind: 'micro_missile',
    spriteId: 'drone_micro_missile',
    offsets: [
      [-22, 12],
      [22, 12],
    ],
  },
  point_defense: {
    kind: 'point_defense',
    spriteId: 'drone_point_defense',
    offsets: [[0, 16]],
  },
};

const NO_WINGMAN_PODS: readonly WingmanPodLayout[] = Object.freeze([]);
const POINT_DEFENSE_PODS: readonly WingmanPodLayout[] = Object.freeze([WINGMAN_POD_LAYOUTS.point_defense]);

/**
 * Resolve the escort pod layouts for a v0.7 pilot: the `sys_tac_point_defense` System Module
 * (`SYS_FLAG.POINT_DEFENSE_DRONE`) mounts the `drone_point_defense` pod at `0,+16` (zero allocation).
 */
export function resolvePilotWingmanPods(p: Readonly<PilotStatsView>): readonly WingmanPodLayout[] {
  return hasSystemFlag(p, SYS_FLAG.POINT_DEFENSE_DRONE) ? POINT_DEFENSE_PODS : NO_WINGMAN_PODS;
}

/** Encloses the opaque corners of all three baked PixelLab scorch masks. */
export const NAPALM_SCORCH_RADIUS_PX = 15;

export interface NapalmDecalPlacement {
  x: number;
  y: number;
  r: number;
}

/**
 * True when placing a `napalm_scorch` decal of visual radius `r` at `(x, y)` does not overlap
 * any already-placed decal this frame (guaranteeing combined ground scorch alpha stays `<= 70%`).
 */
export function canPlaceNonOverlappingNapalmDecal(
  placed: readonly Readonly<NapalmDecalPlacement>[],
  count: number,
  x: number,
  y: number,
  r: number,
): boolean {
  for (let i = 0; i < count; i++) {
    const p = placed[i]!;
    const dx = x - p.x;
    const dy = y - p.y;
    const minDist = r + p.r;
    if (dx * dx + dy * dy < minDist * minDist) return false;
  }
  return true;
}

/** Infantry squad trooper offsets (px) around the squad anchor. */
const INFANTRY_OFFSETS: readonly (readonly [number, number])[] = [
  [-5, 2],
  [5, 2],
  [0, -4],
];
const TRANSPARENT_CLEAR: [number, number, number, number] = [0, 0, 0, 0];
const OPAQUE_BLACK_CLEAR: [number, number, number, number] = [0, 0, 0, 1];

function premultiplied(src: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] ?? 0;
    out[i] = (((src[i] ?? 0) * a + 127) / 255) | 0;
    out[i + 1] = (((src[i + 1] ?? 0) * a + 127) / 255) | 0;
    out[i + 2] = (((src[i + 2] ?? 0) * a + 127) / 255) | 0;
    out[i + 3] = a;
  }
  return out;
}

function textureFromRgba(rgba: Uint8ClampedArray, width: number, height: number, label: string): Texture {
  const source = new BufferImageSource({
    resource: premultiplied(rgba),
    width,
    height,
    format: 'rgba8unorm',
    alphaMode: 'premultiplied-alpha',
    scaleMode: 'nearest',
    antialias: false,
    autoGenerateMipmaps: false,
    label,
  });
  return new Texture({ source, label });
}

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

// ─────────────────────────────────────────────────────────────────────────────
// Sprite pooling
// ─────────────────────────────────────────────────────────────────────────────

/** Weapon-bound aircraft id of a pilot (v0.7: picking the weapon IS picking the plane). */
export function resolvePilotActiveWeaponId(pilot: Readonly<Pick<PlayerState, 'weaponId'>>): WeaponId {
  return pilot.weaponId;
}

/**
 * Area-based hit-flash attenuation (O10-1): small enemies/turrets (<= 40×40 logical px) keep full 1.0
 * (~0.36 peak alpha), scaling smoothly down to ~0.417 (~0.15 peak alpha) on boss-hull-sized frames
 * (>= 96×96 logical px) so large boss hulls keep crisp internal shadow and surface detail when struck.
 */
export function hitFlashAreaScale(logicalAreaPx2: number): number {
  const smallArea = 1600;
  const largeArea = 9216;
  const minScale = 0.15 / 0.36;
  if (!(logicalAreaPx2 > smallArea)) return 1;
  if (logicalAreaPx2 >= largeArea) return minScale;
  const t = (logicalAreaPx2 - smallArea) / (largeArea - smallArea);
  return 1 - t * (1 - minScale);
}

/** Point-Blank Dragon Core (`ham2_flamer_dragon_focus`) white-hot inner spine cutoff: 120 px (`30_720 Fx`). */
export const FLAMER_DRAGON_CORE_RANGE_FX = 30_720;
const FLAMER_DRAGON_CORE_RANGE_PX = FLAMER_DRAGON_CORE_RANGE_FX / FX_SCALE;
const FLAMER_DRAGON_CORE_RANGE_SQ_FX = FLAMER_DRAGON_CORE_RANGE_FX * FLAMER_DRAGON_CORE_RANGE_FX;

/**
 * Pure v0.7 predicate for the Dragon Core Overhaul (`wu_flamer_dragon_1`, Point-Blank Dragon Core):
 * static center Flamer shots (`shotClass === 1`, standard primary, non-interceptor, non-shrapnel) whose
 * `upgradeMask` carries Dragon Core within `120 px` (`30_720 Fx`) of `(originX, originY)`
 * — strictly distance-gated (zero `focusHeld` requirement).
 */
export function isFlamerDragonCoreShot(shot: Readonly<PlayerShotSlot>): boolean {
  if (
    !shot.active ||
    shot.isInterceptor ||
    shot.isShrapnel ||
    shot.genDepth !== 0 ||
    isLiveFuse(shot) ||
    isOrbiter(shot) ||
    isPlantedAnchor(shot) ||
    shot.weaponId !== 'wpn_flamer' ||
    shot.shotClass !== 1 ||
    (shot.upgradeMask & OVERHAUL_BITS.flamerDragonCore) === 0
  ) {
    return false;
  }
  const dx = shot.x - shot.originX;
  const dy = shot.y - shot.originY;
  return dx * dx + dy * dy <= FLAMER_DRAGON_CORE_RANGE_SQ_FX;
}

/** Resolve signed S5 Frost Crosswind direction (`-1` left, `+1` right) during telegraph & active gusts. */
export function resolveBossWindDirection(
  boss: Readonly<Pick<WorldState['boss'], 'windForceFx'>>,
  lastWindCueSign: -1 | 0 | 1 = 0,
): -1 | 1 {
  if (boss.windForceFx < 0) return -1;
  if (boss.windForceFx > 0) return 1;
  if (lastWindCueSign < 0) return -1;
  return 1;
}

// Borrowed by the draw pass until the next resolveWindCue call.
const windCue = { forceFx: 0, active: false };

/** Signed crosswind for both the streaks and regional rain. A queued gust is still a preview
 * on the last warning tick, when the sim has decremented the timer but applies zero force.
 * Returns a shared borrowed scratch object overwritten on the next call; do not retain references across calls. */
export function resolveWindCue(world: Readonly<WorldState>, lastWindCueSign: -1 | 0 | 1) {
  const { boss, stageMech, stageWindForceFx } = world;
  if (boss.active && (boss.windTelegraphTicks > 0 || boss.windActiveTicks > 0 || boss.windForceFx !== 0)) {
    windCue.forceFx = boss.windForceFx || resolveBossWindDirection(boss, lastWindCueSign) * 64;
    windCue.active = boss.windActiveTicks > 0 || (boss.windTelegraphTicks === 0 && boss.windForceFx !== 0);
  } else if (world.timeline.sectorClearGraceTicks > 0) {
    return null;
  } else if (stageWindForceFx !== 0) {
    windCue.forceFx = stageWindForceFx;
    windCue.active = true;
  } else if (stageMech.windTelegraphTicks > 0 || stageMech.windActiveTicks > 0) {
    windCue.forceFx = stageMech.windPendingFx;
    windCue.active = false;
  } else {
    return null;
  }
  return windCue;
}

class SpritePool {
  private readonly sprites: Sprite[] = [];
  private used = 0;

  constructor(
    readonly parent: Container,
    private readonly defaultBlendMode: 'normal' | 'add' = 'normal',
  ) {}

  begin(): void {
    this.used = 0;
  }

  next(texture: Texture): Sprite {
    let s = this.sprites[this.used];
    if (!s) {
      s = new Sprite(texture);
      s.roundPixels = true;
      s.blendMode = this.defaultBlendMode;
      this.parent.addChild(s);
      this.sprites.push(s);
    } else {
      s.texture = texture;
    }
    this.used++;
    s.visible = true;
    s.alpha = 1;
    s.tint = 0xffffff;
    s.rotation = 0;
    if (s.skew.x !== 0 || s.skew.y !== 0) s.skew.set(0, 0);
    s.scale.set(1, 1);
    s.anchor.set(0.5, 0.5);
    if (s.blendMode !== this.defaultBlendMode) s.blendMode = this.defaultBlendMode;
    return s;
  }

  end(): void {
    for (let i = this.used; i < this.sprites.length; i++) {
      const s = this.sprites[i];
      if (s) s.visible = false;
    }
  }

  get count(): number { return this.used; }

  /** Fit a submerged plate or multi-sprite bay around the boss origin, including its local offsets. */
  dimSubmerged(first: number, spec: BossVisualSpec, bx: number, by: number): void {
    const scale = spec.submergedHullScale ?? 1;
    const x = bx * RENDER_SCALE;
    const y = by * RENDER_SCALE;
    for (let i = first; i < this.used; i++) {
      const s = this.sprites[i]!;
      s.alpha *= spec.submergedHullAlpha ?? 0;
      if (spec.submergedHullTint !== undefined) s.tint = spec.submergedHullTint;
      s.scale.set(s.scale.x * scale, s.scale.y * scale);
      s.position.set(Math.round(x + (s.x - x) * scale), Math.round(y + (s.y - y) * scale));
    }
  }

  /** Positions are submitted in simulation space each frame, so scale never accumulates. */
  fitActors(scale: number, first = 0, anchorY?: number): void {
    if (scale === 1) return;
    for (let i = first; i < this.used; i++) {
      const s = this.sprites[i]!;
      fitActor(s, scale, anchorY ?? s.y);
    }
  }

  /** Keep mounts and wakes attached to a free unit before fitting the whole pool. */
  alignAttachments(scale: number, first: number, anchorY: number): void {
    for (let i = first; i < this.used; i++) {
      const s = this.sprites[i]!;
      s.y = anchorY + (s.y - anchorY) / scale;
    }
  }

  /** Detach only pooled sprites backed by `source` without resetting `used` mid-frame. */
  detachTextureSource(source: unknown): void {
    for (const s of this.sprites) {
      if (s.destroyed || s.texture == null) continue;
      if (s.texture.source === source) {
        s.texture = Texture.EMPTY;
        s.visible = false;
      }
    }
  }

  /** Detach every pooled sprite from its texture (PixiJS v8 safe teardown before destroying TextureSources). */
  clearTextures(): void {
    this.used = 0;
    for (const s of this.sprites) {
      s.texture = Texture.EMPTY;
      s.visible = false;
    }
  }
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

export interface RendererDiagnostics extends RenderDiagnostics {
  /** c1: true while the CRT / scanline present filter is bound. */
  readonly crtActive?: boolean;
  /** Phase 6: unconditionally true (v0.8 art is the sole rendering path). */
  readonly v8ArtEnabled?: boolean;
  /** Phase 6: true when the active terrain field is a v0.8 stage tile kit (`StageTileField` / `CoreStageTileField`). */
  readonly stageTileTerrainActive?: boolean;
  /** Phase 6: currently mounted v0.8 sprite pack directories (core + active stage). */
  readonly v8LoadedPacks?: readonly string[];
  readonly atlasVramBytes: number;
  readonly totalVramBytes: number;
}

interface BossCoreShutterSubTex {
  readonly leftSubTex: Texture;
  readonly rightSubTex: Texture;
}

interface NapalmHazardTrack {
  readonly spawnScrollPx: number;
  readonly initialYFx: number;
  simMovesY: boolean;
  seenFrame: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Renderer
// ─────────────────────────────────────────────────────────────────────────────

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

export interface RenderFrameInput {
  readonly world: Readonly<WorldState>;
  /** Interpolation factor `[0, 1]` between the previous and current sim tick. */
  readonly alpha: number;
  /** True on the first frame presenting a tick that consumed a new input edge. */
  readonly inputFrame?: boolean;
  /** Refit v2: bit `p` set when pilot `p` is played on this screen (default both: solo / local co-op). */
  readonly localPilotMask?: number;
}

export interface CoverageReadout {
  readonly coveredPx: number;
  readonly coverageRatio: number;
}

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

type LayerMap = Record<RenderLayerId, Container>;

function readLatencyMarkerFlag(): boolean {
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

function readGraphicsQualityOverride(): EffectiveGraphicsQuality | null {
  try {
    if (typeof location === 'undefined') return null;
    const raw = new URLSearchParams(location.search).get('graphics');
    if (raw === 'high' || raw === 'balanced' || raw === 'retro') return raw;
    return null;
  } catch {
    return null;
  }
}

export class PixiRenderer {
  readonly vfx: VfxSystem;

  private app: Application | null = null;
  private disposed = false;
  private initPromise: Promise<boolean> | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private atlas: SpriteAtlas | null = null;
  private hybridAtlas: HybridSpriteAtlas | null = null;
  private readonly customBaked: ReadonlyMap<SpriteId, RawBakedSprite> | null;
  private readonly bakedCore: ReadonlyMap<SpriteId, RawBakedSprite>;
  /** v0.8 sprite packs: core packs stay in Core atlas; stage packs load lazily into Sector atlas per stage. */
  private v8CoreBundle: V8LoadedPackBundle | null = null;
  private v8StageBundle: V8LoadedPackBundle | null = null;
  private v8StageSectorId: string | null = null;
  private v8MountedStageSectorId: string | null = null;
  private v8MountedStageBundle: V8LoadedPackBundle | null = null;
  private v8Pack: V8SpritePack | null = null;
  /** Per-renderer decoded stage tile kit paired with `prepareSector` so stale loads never clobber the active stage. */
  private stageTileData: StageTileData | null = null;
  private stageTileSectorId: string | null = null;
  /** Single-slot non-blocking next-sector prefetch (fetch/decode only; never evicts active VRAM). */
  private prefetchedSectorId: string | null = null;
  private prefetchedTileData: StageTileData | null = null;
  private prefetchedTilePromise: Promise<StageTileData | null> | null = null;
  private readonly baked = new Map<SpriteId, RawBakedSprite>();
  private readonly host: HTMLElement | null;
  private settings: RenderAccessibilitySettings;
  private readonly a11y: AccessibilityFilterController;
  private readonly latencyMarkerEnabled: boolean;
  private urlGraphicsOverride: EffectiveGraphicsQuality | null;
  private isSoftwareWebGL = false;
  private shaderFallback = false;
  private lastHostDevW = 0;
  private lastHostDevH = 0;
  private lastHostDpr = 1;
  private pendingSectorId: BiomeSectorId | (string & {}) | null = null;
  /** t0: monotonic `prepareSector` call counter (stale stage-tile-kit loads are dropped). */
  private prepareSectorSeq = 0;
  private pendingInitialScrollPx = 0;
  private pendingSectorOriginScrollPx = 0;
  private runtimeInitSourceHook: ((src: BufferImageSource) => void) | null = null;
  private runtimeWarmupDrawHook: (() => void) | null = null;
  private runtimeMounted = false;

  // WebGL2 custom shaders & 2-stage sharp-bilinear present pass
  private readonly sharedLights = new SharedLightBuffer();
  private l0LightFilter: AtmosphereLightFilter | null = null;
  private l2aLightFilter: AtmosphereLightFilter | null = null;
  private l3LightFilter: AtmosphereLightFilter | null = null;
  private sharpBilinearFilter: SharpBilinearFilter | null = null;
  private sceneRT: RenderTexture | null = null;
  private rasterH: number = RENDER_H;
  private readonly presentStage = new Container({ label: 'presentStage' });
  private readonly presentSprite = new Sprite(Texture.EMPTY);
  private readonly presentFilterArea = new Rectangle(0, 0, 4, 4);
  private presentPassActive = false;
  // c1: CRT present pass (created lazily the first time a CRT mode becomes active; null = never used)
  private crtPresentFilter: CrtPresentFilter | null = null;
  private crtShaderFailed = false;
  private crtActive = false;
  private urlCrtOverride: CrtMode | null = readCrtModeOverride();
  // end c1
  // h1: bound predicate matching drawPlayers() so VFX rigs only activate when the v0.8 plane pack loaded (MERGE_REVIEW P2-4).
  private readonly isV8PlaneDrawn = (weaponId: WeaponId, pilot: 0 | 1): boolean =>
    this.v8Pack?.aliases.has(planeSpriteId(weaponId, pilot, 0)) === true;
  // end h1
  private readonly loggedMissingSpriteIds = new Set<string>();
  private lastSectorLoadError: SectorLoadError | null = null;
  private v8CoreLoadAttempted = false;
  private rendererBackW: number = RENDER_W;
  private rendererBackH: number = RENDER_H;
  private activeLightsCount = 0;
  private l0ShaderActive = false;
  /** Unique negative virtual-screen UID registering the native `540×720` `sceneRT` size in Pixi's `TexturePool`. */
  private static nextSceneScreenUid = -1000;
  private readonly sceneScreenUid = PixiRenderer.nextSceneScreenUid--;

  // Preallocated shake-compensated filter area (zero per-frame GC)
  private readonly fullPlayfieldFilterArea = new Rectangle(0, 0, RENDER_W, RENDER_H);

  // Preallocated render pass options (zero per-frame GC)
  private readonly sceneRenderOpts: {
    container: Container;
    target: RenderTexture | null;
    clear: boolean;
    clearColor: [number, number, number, number];
  };
  private readonly presentRenderOpts: {
    target?: RenderTexture;
    container: Container;
    clear: boolean;
    clearColor: [number, number, number, number];
  };

  // Preallocated uniform update scratch objects (zero per-frame GC)
  private readonly lightUpdateScratch: { -readonly [K in keyof AtmosphereLightUpdate]: AtmosphereLightUpdate[K] } = {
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
  private readonly packLightsScratch: {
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
  private readonly root = new Container({ label: 'playfield' });
  private readonly layers: LayerMap;
  private readonly subContainers = new Map<string, Container>();

  // L0 — altitude-separated terrain sub-containers
  private readonly l0Terrace: Container;
  private readonly l0CanopyAndBridges: Container;
  private readonly fallbackTerrainContainer: Container;
  private readonly terrainPool: SpritePool;
  private readonly cloudPool: SpritePool;
  private terrainField: BiomeTerrainField;
  private terrainRibbon: TerrainRibbon | null = null;
  private activeSectorId: BiomeSectorId | (string & {}) = 'sec_1_emerald_foothills';
  /** Per-sector authored/imported 20-column tilemaps (`classic_s1..classic_s10` & Wave 3 core maps). */
  private readonly sectorTilemaps = new Map<string, SectorTilemapDef>();
  private terrainHook: TerrainRenderHook | null = null;
  private usesDefaultTerrainHook = false;

  // L1 — Ground FX
  private readonly contactShadowPool: SpritePool;
  private readonly treadRutGraphics = new Graphics({ label: 'L1a_TreadRuts' });
  private readonly groundFxPool: SpritePool;
  private readonly huskPool: SpritePool;
  private readonly groundSmokePool: SpritePool;
  // L2 — Ground Units, Ground Bosses, Air Shadows (over Ground Boss!), Mid-Air Clouds
  private readonly l2GroundAndBoss: Container;
  private readonly l2GroundFlash: Container;
  private readonly l2AirShadows: Container;
  private readonly l2MidAirClouds: Container;
  private readonly subsurfaceGraphics = new Graphics({ label: 'L2a_SubsurfaceCues' });
  private readonly trainGraphics = new Graphics({ label: 'L2a_TrainCouplers' });
  private readonly trainPool: SpritePool;
  private readonly groundUnitPool: SpritePool;
  private readonly bossPool: SpritePool;
  private readonly dreadnoughtWake = new DreadnoughtWake();
  private readonly armorResponse = new ArmorResponse();
  private readonly thermalCrossings = new ThermalCrossings();
  private readonly bossDamageGraphics = new Graphics({ label: 'L2a_BossDamage' });
  private readonly groundFlashPool: SpritePool;
  private readonly airShadowPool: SpritePool;
  private readonly windGraphics = new Graphics({ label: 'L2c_FrostCrosswind' });
  // L3 — Airborne Boss (prepended first under L3_AirUnits!), Contrails, Airborne Units & Players
  private readonly airBossPool: SpritePool;
  private readonly airBossFlashPool: SpritePool;
  private readonly airBossDamageGraphics = new Graphics({ label: 'L3_AirBossDamage' });
  private readonly contrailGraphics = new Graphics({ label: 'L3a_ContrailsGfx' });
  private readonly airUnitPool: SpritePool;
  private readonly airFlashPool: SpritePool;
  private readonly playerPool: SpritePool;
  /** Translucent trailing pod links & Focus Lock chevron highlights for VX-5 Volt Wing-Pods (L3d, under pods/ships). */
  private readonly podLinkGraphics = new Graphics({ label: 'L3d_WaspPodLinks' });
  /** Cached procedural 2× foreground hangar blast wall overpass (L3, above players, 0 extra texture VRAM). */
  private readonly takeoffOverpassGraphics = new Graphics({ label: 'L3d_TakeoffOverpass' });
  private takeoffOverpassBuilt = false;
  // L4 (direct container in Solo 1.0 opacity; lazily allocated offscreen RT when groupAlpha < 0.999)
  private readonly playerFireComposite = new Container({ label: 'playerFireComposite' });
  private readonly playerFireContainer = new Container({ label: 'playerFire' });
  private readonly playerShotPool: SpritePool;
  private playerFireRT: RenderTexture | null = null;
  private playerFireCropTex: Texture | null = null;
  private readonly playerFireSprite = new Sprite(Texture.EMPTY);
  private readonly playerMuzzlePool: SpritePool;
  private readonly playerFireEmissivePool: SpritePool;
  /** Refit v2 per-weapon Overhaul draw hooks (L4d, above the player-fire composite). */
  private readonly overhaulFxGraphics = new Graphics({ label: 'L4d_OverhaulFx' });
  private overhaulFrame: OverhaulRenderFrame | null = null;
  /** Refit v2 Module cues (Stasis bubble, Echo tether, Hijack beam) on L5, above every other L5 child. */
  private readonly moduleFxGraphics = new Graphics({ label: 'L5_moduleFx' });
  /** Echo holograms and Hijack wingmen: first child of L3b_AirUnits (under live enemies, under the planes). */
  private readonly moduleSpritePool: SpritePool;
  private moduleFrame: ModuleFxFrame | null = null;
  private moduleAtlas: SpriteAtlas | null = null;
  private localPilotMask = 0b11;
  // L5
  private readonly flakGraphics = new Graphics({ label: 'L5_flak' });
  private readonly searchlightGraphics = new Graphics({ label: 'L5_searchlight' });
  private readonly hazardWallPool: SpritePool;
  private readonly waterDebrisGraphics = new Graphics({ label: 'L5a_WaterAndDebrisGfx' });
  private readonly waterDebrisPool: SpritePool;
  private readonly fxPool: SpritePool;
  private readonly fxEmissivePool: SpritePool;
  private readonly fxGraphics = new Graphics({ label: 'L5_rings' });
  private readonly l5BannerGraphics = new Graphics({ label: 'L5_bannerBg' });
  private readonly l5BannerPool: SpritePool;
  private readonly bombFlash = new Sprite(Texture.WHITE);
  // L6 (UNFILTERED, UNLIT)
  private readonly telegraphGraphics = new Graphics({ label: 'L6a_Telegraphs' });
  private readonly enemyBeamGraphics = new Graphics({ label: 'L6b_EnemyBeams' });
  private readonly bulletPool: SpritePool;
  // L7 (UNFILTERED, UNLIT)
  private readonly hitboxGraphics = new Graphics({ label: 'L7_halo' });
  // L8 (UNFILTERED, UNSHAKEN)
  private readonly hudGraphics = new Graphics({ label: 'L8_rings' });
  private readonly hudPool: SpritePool;
  private readonly latencyMarker = new Sprite(Texture.WHITE);

  private readonly textTextures = new Map<string, Texture>();
  private bossHulkLeftTex: Texture | null = null;
  private bossHulkRightTex: Texture | null = null;
  private bossHulkLeftShadowTex: Texture | null = null;
  private bossHulkRightShadowTex: Texture | null = null;
  private readonly coreShutterSubTex: Array<BossCoreShutterSubTex | null> = [];
  private dynamicTexBossId: string | null = null;
  private readonly slagFragments = new SlagFragments();
  private readonly napalmHazardScroll = new Map<number, NapalmHazardTrack>();
  private napalmFrameSeq = 0;
  private readonly placedNapalmScratch: NapalmDecalPlacement[] = [];
  private readonly shotRectScratch = { left: 0, top: 0, width: 0, height: 0 };
  private readonly shotSamples: PlayerShotRenderSample[] = [];
  private readonly muzzleSamples: PlayerShotRenderSample[] = [];
  private coverageOverlay = false;
  private lastCoverage: CoverageReadout = { coveredPx: 0, coverageRatio: 0 };
  private coverageDirty = true;
  private lastCoverageHudTick = -1000;
  private lastCoverageHudText = '';
  /** Per-frame scratch (zero allocation in the hot path). */
  private readonly bossPartsScratch = new Map<string, Readonly<EnemySlot>>();
  private readonly placeDirScratch: { s: Sprite; id: SpriteId } = { s: null as unknown as Sprite, id: '' as SpriteId };
  private readonly bossOverlayFrameScratch: { id: SpriteId; rotation: number } = { id: '' as SpriteId, rotation: 0 };
  private readonly ribbonUpdateScratch: {
    scrollPx: number;
    destroyedBridgeIds: ReadonlySet<number>;
    atlas: SpriteAtlas | null;
    animTick: number;
  };
  private prevActualScrollPx = 0;
  private currActualScrollPx = 0;
  private enemyMotion = new EnemyMotionHistory();
  private finalHitStopTick = -1;
  private lastScrollTick = -1;
  private hasScrollSample = false;
  private scrollPxScratch = 0;
  private aimX = 0;
  private aimY = 0;
  /** Per-pilot interpolated ship centre of the current frame (power aura rings follow it). */
  private readonly shipX: [number, number] = [0, 0];
  private readonly shipY: [number, number] = [0, 0];
  private readonly shipDrawn: [boolean, boolean] = [false, false];
  private readonly jetMuzzles = [{ active: false, x: 0, y: 0 }, { active: false, x: 0, y: 0 }];
  // Render-only previous/current Volt Wing-Pod positions for smooth sub-tick interpolation (zero GC).
  private readonly podInterpTick: [number, number] = [-1, -1];
  private readonly podPrevX: readonly [Float64Array, Float64Array] = [new Float64Array(4), new Float64Array(4)];
  private readonly podPrevY: readonly [Float64Array, Float64Array] = [new Float64Array(4), new Float64Array(4)];
  private readonly podCurrX: readonly [Float64Array, Float64Array] = [new Float64Array(4), new Float64Array(4)];
  private readonly podCurrY: readonly [Float64Array, Float64Array] = [new Float64Array(4), new Float64Array(4)];
  private readonly podInterpX = new Float64Array(4);
  private readonly podInterpY = new Float64Array(4);

  private readonly requestPaint: (() => void) | undefined;

  constructor(options: PixiRendererOptions = {}) {
    this.requestPaint = options.requestPaint;
    this.host = options.host ?? null;
    this.customBaked = options.baked ?? null;
    this.bakedCore = options.baked ?? bakeCoreAtlasSprites({ includeNormals: false });
    for (const [id, raw] of this.bakedCore) {
      this.baked.set(id, raw);
    }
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
    this.fallbackTerrainContainer = new Container({ label: 'tiles' });
    this.l0Terrace.addChild(this.fallbackTerrainContainer);
    this.terrainPool = new SpritePool(this.fallbackTerrainContainer);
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
    if (hook) {
      this.terrainPool.begin();
      this.terrainPool.end();
      this.fallbackTerrainContainer.visible = false;
      hook.attach?.(this.getTerrainContainers());
    } else {
      this.fallbackTerrainContainer.visible = true;
    }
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
    this.initPromise ??= this.doInit();
    return this.initPromise;
  }

  private async doInit(): Promise<boolean> {
    if (this.disposed) return false;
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
    if (this.disposed) {
      app.destroy({ removeView: true }, { children: true });
      return false;
    }
    this.app = app;
    this.attachContextListeners(app.canvas);
    this.isSoftwareWebGL = detectSoftwareWebGL(app);
    this.rendererBackW = RENDER_W;
    this.rendererBackH = RENDER_H;
    // Register native `540×720` sceneRT size in Pixi's TexturePool so fractional backbuffers (e.g. `810×1080`)
    // NEVER inflate `resolution: 1` playfield filter FBOs to `810×1024`!
    TexturePool.setScreenSize(this.sceneScreenUid, RENDER_W, RENDER_H, 1);

    // Silent pre-attach WebGL2 capability & GLSL ES 3.00 compile/link probe (zero console.error)
    const gl = (app.renderer as unknown as { gl?: WebGLRenderingContext | WebGL2RenderingContext }).gl;
    const shadersOk =
      isWebGL2Context(gl) &&
      probeGlProgram(gl, DEFAULT_FILTER_VERT, ATMOSPHERE_LIGHT_FRAG) &&
      probeGlProgram(gl, SHARP_BILINEAR_VERT, SHARP_BILINEAR_FRAG);
    this.shaderFallback = !shadersOk;
    if (shadersOk) {
      this.initLightingFilters();
      this.sharpBilinearFilter = new SharpBilinearFilter();
      this.sceneRT = RenderTexture.create({
        width: RENDER_W,
        height: RENDER_H,
        resolution: 1,
        scaleMode: 'linear',
        antialias: false,
        label: 'sceneRT',
      });
      this.sceneRenderOpts.target = this.sceneRT;
      this.sharpBilinearFilter.setSourceTexture(this.sceneRT);
      this.presentSprite.label = 'presentSprite';
      this.presentSprite.texture = this.sceneRT;
      this.presentSprite.roundPixels = false;
      this.presentSprite.filterArea = this.presentFilterArea;
      this.presentSprite.filters = [this.sharpBilinearFilter];
      this.presentStage.addChild(this.presentSprite);
    }

    if (!this.runtimeMounted) {
      const initSector = this.pendingSectorId ?? this.activeSectorId;
      const initSeq = this.prepareSectorSeq;
      const existingStageBundle =
        this.v8StageSectorId === initSector ? this.v8StageBundle : peekV8StagePackBundle(initSector);
      const existingTileData =
        this.stageTileSectorId === initSector ? this.stageTileData : peekStageTileData(initSector);
      this.v8CoreLoadAttempted = true;
      const [coreBundle, stageBundle, tileData] = await Promise.all([
        loadV8CorePacks(),
        existingStageBundle
          ? Promise.resolve(existingStageBundle)
          : (v8StagePacksPending(initSector) ?? Promise.resolve(null)),
        existingTileData
          ? Promise.resolve(existingTileData)
          : (stageTileKitPending(initSector) ?? Promise.resolve(null)),
      ]);
      if (this.disposed) return false;
      this.v8CoreBundle = coreBundle;
      // Only commit initSector's bundles if no newer prepareSector() superseded initSector while awaiting.
      if (this.prepareSectorSeq === initSeq) {
        if (stageBundle) {
          this.v8StageBundle = stageBundle;
          this.v8StageSectorId = initSector;
        }
        if (tileData) {
          this.stageTileData = tileData;
          this.stageTileSectorId = initSector;
        }
        this.recordSectorLoadStatus(initSector, stageBundle, tileData);
      }
      const texSys = (app.renderer as unknown as { texture?: { initSource?: (src: unknown) => void } }).texture;
      this.mountRuntimeResources({
        ...(texSys?.initSource ? { initSource: (src: BufferImageSource) => texSys.initSource!(src) } : {}),
        onWarmupDraw: () => this.presentScene(app),
      });
    }

    // `playerFireRT` is lazily allocated ONLY when `groupAlpha < 0.999` (co-op or dimmed player fire).
    // Default Solo at 1.0 opacity renders `playerFireContainer` directly under `playerFireComposite`!
    app.stage.addChild(this.root);
    this.applyAccessibility();
    // Pre-paint initial terrain rows, pre-upload atlas/silhouette textures, and warm active
    // WebGL2 filters, Sprite multi-texture batching, playerFireRT FBO + composite blit, and
    // Graphics fill+stroke pipelines BEFORE mounting canvas so frames 0-2 of combat have zero
    // texture-upload, FBO-alloc, or SwiftShader JIT shader-compile latency spikes.
    if (this.pendingSectorId !== null) {
      const pendingSector = this.pendingSectorId;
      const pendingScroll = this.pendingInitialScrollPx;
      const pendingOrigin = this.pendingSectorOriginScrollPx;
      this.pendingSectorId = null;
      this.pendingInitialScrollPx = 0;
      this.pendingSectorOriginScrollPx = 0;
      const stageBundle =
        this.v8StageSectorId === pendingSector ? this.v8StageBundle : peekV8StagePackBundle(pendingSector);
      const tileData =
        this.stageTileSectorId === pendingSector ? this.stageTileData : peekStageTileData(pendingSector);
      this.executeSectorSwap(pendingSector, pendingScroll, false, pendingOrigin, stageBundle, tileData);
    }

    // A loss during async loading still needs a mounted canvas for restoration.
    // Pixi will upload the new sources on the first requested paint.
    if (this.contextLost) {
      this.mountCanvas(app.canvas);
      return true;
    }
    const atlas = this.atlas!;
    if (this.runtimeInitSourceHook) {
      for (const src of atlas.pageSources) {
        this.runtimeInitSourceHook(src);
      }
      if (this.terrainRibbon) {
        for (const src of this.terrainRibbon.getGpuSources()) {
          this.runtimeInitSourceHook(src);
        }
      }
    }

    const warmTex = atlas.has('plane_flamer_p1_b0') ? atlas.get('plane_flamer_p1_b0') : atlas.get('drone_flank');
    const warmShotTex = atlas.get('v8_shot_spread_lv1_0');
    this.playerShotPool.begin();
    const warmShot = this.playerShotPool.next(warmShotTex);
    warmShot.position.set(16, 16);
    warmShot.scale.set(1, 1);
    this.playerShotPool.end();
    this.playerFireContainer.visible = true;
    this.playerFireSprite.visible = false;

    this.playerPool.begin();
    const warmShip = this.playerPool.next(warmTex);
    warmShip.position.set(64, 64);
    this.playerPool.end();

    this.hitboxGraphics
      .rect(0, 0, 2, 2)
      .fill({ color: 0xffffff, alpha: 0.01 })
      .circle(8, 8, 4)
      .stroke({ width: 1, color: 0xffffff, alpha: 0.01 });

    this.sharedLights.clear();
    this.sharedLights.push(64, 64, 80, 0, 1.0, 0.67, 0.27, 0.5);
    this.l0LightFilter?.update({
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
    this.fullPlayfieldFilterArea.set(0, 0, RENDER_W, RENDER_H);
    app.render();

    // Cleanly reset all warmup sprites/graphics before revealing the live canvas
    this.playerShotPool.begin();
    this.playerShotPool.end();
    this.playerPool.begin();
    this.playerPool.end();
    this.playerFireContainer.visible = false;
    this.playerFireSprite.visible = false;
    clearGraphicsIfNonEmpty(this.hitboxGraphics);
    this.sharedLights.clear();
    // On software WebGL (SwiftShader), wait once for the warmup frame's JIT shader
    // compiles and texture uploads to retire BEFORE mounting `<canvas>` so combat
    // frames 0-2 never stall behind an in-flight init compile.
    if (this.isSoftwareWebGL && gl) {
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    }
    this.mountCanvas(app.canvas);
    return true;
  }

  /**
   * Mount the Hybrid Core+Sector Atlas, TerrainRibbon, and initial boss dynamic sub-textures.
   * Called automatically by `doInit()`, and safe to call directly in headless Vitest tests to
   * exercise the real production `prepareSector()` + PixiJS v8 5-step teardown pipeline without WebGL.
   */
  mountRuntimeResources(hooks?: {
    readonly initSource?: (src: BufferImageSource) => void;
    readonly onWarmupDraw?: () => void;
    readonly initialSectorId?: BiomeSectorId | (string & {});
  }): void {
    if (this.disposed || this.runtimeMounted) return;
    this.runtimeMounted = true;
    TexturePool.setScreenSize(this.sceneScreenUid, RENDER_W, RENDER_H, 1);
    this.runtimeInitSourceHook = hooks?.initSource ?? null;
    this.runtimeWarmupDrawHook = hooks?.onWarmupDraw ?? null;

    const sectorId = hooks?.initialSectorId ?? this.pendingSectorId ?? this.activeSectorId;
    const initialScroll = this.pendingSectorId !== null ? this.pendingInitialScrollPx : 0;
    const initialOriginScroll = this.pendingSectorId !== null ? this.pendingSectorOriginScrollPx : 0;
    this.pendingSectorId = null;
    this.pendingInitialScrollPx = 0;
    this.pendingSectorOriginScrollPx = 0;
    this.activeSectorId = sectorId;

    if (this.customBaked) {
      this.atlas = createPixiAtlas(this.customBaked, {
        includeNormals: false,
        emissiveMode: 'runtime',
        buildSilhouettes: true,
        labelPrefix: 'custom',
      });
      this.hybridAtlas = null;
    } else {
      const coreBaked = this.v8CoreBundle
        ? new Map<string, RawBakedSprite | AtlasBakedInput>([...this.bakedCore, ...this.v8CoreBundle.sprites])
        : this.bakedCore;
      const hybrid = createHybridSpriteAtlas(coreBaked, { includeNormals: false });
      const stageBundle = this.v8StageSectorId === sectorId ? this.v8StageBundle : peekV8StagePackBundle(sectorId);
      this.v8StageBundle = stageBundle;
      this.v8StageSectorId = stageBundle ? sectorId : null;
      this.mountSectorAtlasWithV8(hybrid, sectorId, stageBundle);
      if (isV8AuditQueryEnabled()) hybrid.setLegacyLookupTracking(true);
      this.syncMergedBakedView();
      this.hybridAtlas = hybrid;
      this.atlas = hybrid;
    }

    this.initBossDynamicTextures(this.atlas, getBossVisualSpecForSector(resolveSectorPackId(sectorId)));

    if (!this.terrainHook) {
      const tileData = this.stageTileSectorId === sectorId ? this.stageTileData : peekStageTileData(sectorId);
      this.stageTileData = tileData;
      this.stageTileSectorId = tileData ? sectorId : null;
      this.terrainField = this.buildTerrainField(sectorId, tileData);
      if (this.terrainField instanceof AuthoredTileTerrainField) {
        this.terrainField.setScrollOriginPx(initialOriginScroll);
      } else if (this.terrainField instanceof CoreStageTileField) {
        this.terrainField.setFoundryOrigin(initialOriginScroll);
      }
      this.vfx.setTerrainSampler(this.terrainField);
      const ribbon = new TerrainRibbon(
        this.layers.L0_Terrain,
        this.terrainField,
        biomeForSector(sectorId),
        this.getTerrainContainers(),
      );
      ribbon.setVision(this.settings.colorBlindMode);
      this.terrainRibbon = ribbon;
      this.usesDefaultTerrainHook = true;
      this.setTerrainHook({
        update: (world, scrollPx) => {
          if (world.timeline.sectorId !== this.activeSectorId) {
            this.prepareSector(world.timeline.sectorId, scrollPx, fx(world.timeline.sectorStartScrollPxFx));
          }
          this.syncAuthoredTerrainScrollOrigin(world);
          const scratch = this.ribbonUpdateScratch;
          scratch.scrollPx = scrollPx;
          scratch.destroyedBridgeIds = this.vfx.living.destroyedBridgeIds;
          scratch.atlas = this.atlas;
          scratch.animTick = world.tick;
          ribbon.update(scratch);
        },
        reset: (nextSectorId) => {
          const target = nextSectorId ?? this.activeSectorId;
          if (target !== this.activeSectorId) {
            this.prepareSector(target, 0);
          } else {
            this.terrainField.reset(this.activeSectorId);
            ribbon.invalidate();
          }
        },
        destroy: () => {
          ribbon.destroy();
          this.terrainRibbon = null;
          this.usesDefaultTerrainHook = false;
        },
      });
      this.ribbonUpdateScratch.scrollPx = initialScroll;
      this.ribbonUpdateScratch.atlas = this.atlas;
      this.ribbonUpdateScratch.animTick = 0;
      ribbon.update(this.ribbonUpdateScratch);
    }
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

  /**
   * Register or clear a 20-column authored/imported tilemap for `sectorId` (`classic_s1..classic_s10`
   * or Wave 3 authored core sectors). When `sectorId` is currently active, immediately binds the
   * resulting `AuthoredTileTerrainField` (or restores the built-in Classic tilemap / procedural field
   * when `tilemap` is omitted) into `TerrainRibbon` & `LivingWorld` with ZERO extra VRAM.
   */
  setActiveSectorTilemap(sectorId: BiomeSectorId | (string & {}), tilemap?: SectorTilemapDef): void {
    const prev = this.sectorTilemaps.get(sectorId);
    if (prev === tilemap) return;
    if (tilemap !== undefined) {
      this.sectorTilemaps.set(sectorId, tilemap);
    } else {
      this.sectorTilemaps.delete(sectorId);
    }
    if (this.disposed || sectorId !== this.activeSectorId) return;
    const prevOriginPx =
      this.terrainField instanceof AuthoredTileTerrainField
        ? this.terrainField.getScrollOriginPx()
        : this.pendingSectorOriginScrollPx;
    const tileData = this.stageTileSectorId === sectorId ? this.stageTileData : peekStageTileData(sectorId);
    this.terrainField = this.buildTerrainField(sectorId, tileData);
    if (this.terrainField instanceof AuthoredTileTerrainField) {
      this.terrainField.setScrollOriginPx(prevOriginPx);
    }
    this.vfx.setTerrainSampler(this.terrainField);
    if (this.terrainRibbon) {
      const scrollPx = this.hasScrollSample ? this.currActualScrollPx : this.pendingInitialScrollPx;
      this.terrainRibbon.setFieldAndTheme(this.terrainField, biomeForSector(sectorId), scrollPx, this.atlas);
    }
  }

  private resolveTilemapForSector(sectorId: BiomeSectorId | (string & {})): SectorTilemapDef | undefined {
    return (
      this.sectorTilemaps.get(sectorId) ??
      (isClassicSectorId(sectorId) ? CONTENT_REGISTRY.classicSectors?.[sectorId]?.tilemap : undefined)
    );
  }

  private buildTerrainField(
    sectorId: BiomeSectorId | (string & {}),
    tileData?: StageTileData | null,
  ): BiomeTerrainField {
    const field = createTerrainFieldForSector(sectorId, this.resolveTilemapForSector(sectorId), tileData);
    if (field instanceof CoreStageTileField || field instanceof StageTileField) field.setVision(this.settings.colorBlindMode);
    return field;
  }

  /** Structured failure detail from the most recent stage preparation, or `null` if all assets loaded. */
  getLastSectorLoadError(): SectorLoadError | null {
    return this.lastSectorLoadError;
  }

  private recordSectorLoadStatus(
    sectorId: string,
    stageBundle: V8LoadedPackBundle | null,
    tileData: StageTileData | null,
  ): void {
    const failedPacks: string[] = [];
    if (!this.customBaked && hasV8PackLoaderAvailable()) {
      if (this.v8CoreLoadAttempted || this.v8CoreBundle !== null) {
        for (const dir of missingPackDirs(corePackDirs(), this.v8CoreBundle)) failedPacks.push(dir);
      }
      for (const dir of missingPackDirs(stagePackDirsForSector(sectorId), stageBundle)) failedPacks.push(dir);
    }
    const tileKitFailed = stageTileKit(sectorId) !== null && tileData === null;
    if (failedPacks.length === 0 && !tileKitFailed) {
      this.lastSectorLoadError = null;
      return;
    }
    const parts: string[] = [];
    if (failedPacks.length > 0) {
      parts.push(`sprite ${failedPacks.length === 1 ? 'pack' : 'packs'} (${failedPacks.join(', ')})`);
    }
    if (tileKitFailed) {
      parts.push('stage terrain tile kit');
    }
    this.lastSectorLoadError = {
      sectorId,
      failedPacks,
      tileKitFailed,
      message: `Failed to load ${parts.join(' and ')} after retrying.`,
    };
  }

  /** Active `HybridSpriteAtlas` (if initialized without custom baked map), for diagnostics & tests. */
  getHybridAtlas(): HybridSpriteAtlas | null {
    return this.hybridAtlas;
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
  /**
   * Non-blocking background fetch/decode of the upcoming sector's tileset JSON + required sprite packs.
   * NEVER mounts or evicts the active sector's VRAM packs; silently ignores errors (real `prepareSector`
   * handles retries & error reporting on transition).
   */
  prefetchSector(sectorId: CampaignSectorId): void {
    if (this.disposed || this.customBaked !== null) return;
    if (sectorId === this.activeSectorId || sectorId === this.prefetchedSectorId) return;
    this.prefetchedSectorId = sectorId;
    this.prefetchedTileData = null;
    this.prefetchedTilePromise = null;
    prefetchV8StagePacks(sectorId);
    if (!peekStageTileData(sectorId)) {
      const kit = stageTileKit(sectorId);
      if (kit) {
        const req = withLoadTimeout((signal) => kit.def.load(signal))
          .then((src) => {
            if (this.disposed || stageTileKit(sectorId) !== kit) return null;
            const decoded = decodeStageTiles(kit, src);
            if (this.prefetchedSectorId === sectorId && this.prefetchedTilePromise === req) {
              this.prefetchedTileData = decoded;
              this.prefetchedTilePromise = null;
            }
            return decoded;
          })
          .catch(() => {
            if (this.prefetchedTilePromise === req) {
              this.prefetchedTilePromise = null;
              this.prefetchedSectorId = null;
            }
            return null;
          });
        this.prefetchedTilePromise = req;
      }
    }
  }

  prepareSector(
    sectorId: BiomeSectorId | (string & {}),
    initialScrollPx = 0,
    sectorOriginScrollPx = initialScrollPx,
  ): void | Promise<void> {
    if (this.disposed) return;
    // t0 + Phase 6: v0.8 stage tile kits and per-stage sprite packs load lazily in parallel; each call carries
    // its own awaited results and guards completion with `prepareSectorSeq` so out-of-order loads are ignored.
    const seq = ++this.prepareSectorSeq;
    const prefetchedTile = this.prefetchedSectorId === sectorId ? this.prefetchedTileData : null;
    const prefetchedTileInflight =
      prefetchedTile === null && this.prefetchedSectorId === sectorId ? this.prefetchedTilePromise : null;
    if (this.prefetchedSectorId === sectorId) {
      this.prefetchedSectorId = null;
      this.prefetchedTileData = null;
      this.prefetchedTilePromise = null;
    }
    let loadedTileData: StageTileData | null =
      this.stageTileSectorId === sectorId ? this.stageTileData : (prefetchedTile ?? peekStageTileData(sectorId));
    let loadedPackBundle: V8LoadedPackBundle | null = this.customBaked
      ? null
      : this.v8StageSectorId === sectorId
        ? this.v8StageBundle
        : consumeV8StagePackBundle(sectorId);
    const coreMissingBefore =
      !this.customBaked &&
      hasV8PackLoaderAvailable() &&
      (this.v8CoreLoadAttempted || this.v8CoreBundle !== null) &&
      missingPackDirs(corePackDirs(), this.v8CoreBundle).length > 0;
    let loadedCoreBundle: V8LoadedPackBundle | null = this.v8CoreBundle;
    let coreUpdated = false;
    const kitLoad = loadedTileData
      ? null
      : prefetchedTileInflight
        ? prefetchedTileInflight.then((d) => d ?? (stageTileKitPending(sectorId) ?? null))
        : stageTileKitPending(sectorId);
    const packLoad =
      this.customBaked ||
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
      if (seq !== this.prepareSectorSeq || this.disposed) return;
      if (coreUpdated && loadedCoreBundle) {
        this.v8CoreBundle = loadedCoreBundle;
      }
      // Union earlier same-sector successes so a transient retry never drops a mounted pack.
      const mounted = this.v8MountedStageSectorId === sectorId ? this.v8MountedStageBundle : null;
      const covered = mounted !== null && (!loadedPackBundle || loadedPackBundle.dirs.every(dir => mounted.dirs.includes(dir)));
      if (mounted !== null) {
        loadedPackBundle = covered || !loadedPackBundle ? mounted : mergePackBundles(mounted, loadedPackBundle);
      }
      if (loadedPackBundle) {
        this.v8StageBundle = loadedPackBundle;
        this.v8StageSectorId = sectorId;
      }
      if (loadedTileData) {
        this.stageTileData = loadedTileData;
        this.stageTileSectorId = sectorId;
      }
      this.recordSectorLoadStatus(sectorId, loadedPackBundle, loadedTileData);
      if (!this.runtimeMounted || !this.atlas) return;
      const tileReady = loadedTileData === null || isStageTileTerrain(this.terrainField);
      const packsReady = this.customBaked !== null || loadedPackBundle === null || covered;
      if (!coreUpdated && this.activeSectorId === sectorId && tileReady && packsReady) return;
      this.executeSectorSwap(
        sectorId,
        initialScrollPx,
        true,
        sectorOriginScrollPx,
        loadedPackBundle,
        loadedTileData,
        coreUpdated,
      );
    };
    if (asyncLoad && this.runtimeMounted && this.atlas) return asyncLoad.then(afterLoad);
    if (!this.runtimeMounted || !this.atlas) {
      this.pendingSectorId = sectorId;
      this.pendingInitialScrollPx = initialScrollPx;
      this.pendingSectorOriginScrollPx = sectorOriginScrollPx;
      this.activeSectorId = sectorId;
      if (loadedPackBundle) {
        this.v8StageBundle = loadedPackBundle;
        this.v8StageSectorId = sectorId;
      }
      if (loadedTileData) {
        this.stageTileData = loadedTileData;
        this.stageTileSectorId = sectorId;
      }
      this.terrainField = this.buildTerrainField(sectorId, loadedTileData);
      if (this.terrainField instanceof AuthoredTileTerrainField) {
        this.terrainField.setScrollOriginPx(sectorOriginScrollPx);
      }
      this.vfx.setTerrainSampler(this.terrainField);
      if (!asyncLoad) this.recordSectorLoadStatus(sectorId, loadedPackBundle, loadedTileData);
      return asyncLoad ? asyncLoad.then(afterLoad) : undefined;
    }
    this.recordSectorLoadStatus(sectorId, loadedPackBundle, loadedTileData);
    this.executeSectorSwap(
      sectorId,
      initialScrollPx,
      true,
      sectorOriginScrollPx,
      loadedPackBundle,
      loadedTileData,
      coreUpdated,
    );
  }

  private mountSectorAtlasWithV8(
    hybrid: HybridSpriteAtlas,
    sectorId: string,
    stageBundle: V8LoadedPackBundle | null,
  ): void {
    const sectorSprites = stageBundle ? stageBundle.sprites : new Map<string, AtlasBakedInput>();
    hybrid.mountSectorPack(sectorId, sectorSprites, stageBundle ? { pageW: 1024, pageH: 1024 } : undefined);
    this.v8MountedStageSectorId = stageBundle ? sectorId : null;
    this.v8MountedStageBundle = stageBundle;
    if (this.v8CoreBundle || stageBundle) {
      const mapping = resolveMergedV8Mapping(this.v8CoreBundle, stageBundle, (id) => Object.hasOwn(ENEMIES, id));
      const allSprites = new Map<string, AtlasBakedInput>();
      if (this.v8CoreBundle) for (const [id, s] of this.v8CoreBundle.sprites) allSprites.set(id, s);
      if (stageBundle) for (const [id, s] of stageBundle.sprites) allSprites.set(id, s);
      this.v8Pack = { sprites: allSprites, ...mapping };
      hybrid.setAliases(mapping.aliases);
      hybrid.setV8SpriteIds(new Set(allSprites.keys()));
    } else {
      this.v8Pack = null;
      hybrid.setAliases(new Map());
      hybrid.setV8SpriteIds(new Set());
    }
  }

  private resolveChunkTerrainField(): ChunkTerrainField | null {
    if (this.terrainField instanceof ChunkTerrainField) return this.terrainField;
    if (this.terrainField instanceof CoreStageTileField && this.terrainField.inner instanceof ChunkTerrainField) {
      return this.terrainField.inner;
    }
    return null;
  }

  private syncAuthoredTerrainScrollOrigin(world: Readonly<WorldState>): void {
    const originPx = fx(world.timeline.sectorStartScrollPxFx);
    const chunkField = this.resolveChunkTerrainField();
    if (chunkField || this.terrainField instanceof CoreStageTileField) {
      const recolored = this.terrainField instanceof CoreStageTileField &&
        this.terrainField.setVision(this.settings.colorBlindMode);
      const foundryChanged = this.terrainField instanceof CoreStageTileField && this.terrainField.setFoundryOrigin(originPx);
      const changed = chunkField !== null && chunkField.getScrollOriginPx() !== originPx;
      if (changed) chunkField.setScrollOriginPx(originPx);
      if (changed || foundryChanged || recolored) this.terrainRibbon?.invalidate();
      return;
    }
    if (!(this.terrainField instanceof AuthoredTileTerrainField)) return;
    const changed = this.terrainField.getScrollOriginPx() !== originPx;
    if (changed) this.terrainField.setScrollOriginPx(originPx);
    const t = world.timeline;
    if (this.terrainField instanceof StageTileField) {
      const aligned = this.terrainField.alignBossOrigin(t.isBossSegment, t.segmentTick, fx(t.totalScrollPxFx));
      const recolored = this.terrainField.setVision(this.settings.colorBlindMode);
      if (changed || aligned || recolored) this.terrainRibbon?.invalidate();
    } else if (changed) this.terrainRibbon?.invalidate();
  }

  private executeSectorSwap(
    sectorId: BiomeSectorId | (string & {}),
    initialScrollPx: number,
    doWarmupDraw: boolean,
    sectorOriginScrollPx = initialScrollPx,
    explicitStageBundle?: V8LoadedPackBundle | null,
    explicitTileData?: StageTileData | null,
    rebuildCoreAtlas = false,
  ): void {
    let atlas = this.atlas;
    if (!atlas) return;

    // Step (a): Detach every affected SpritePool to Texture.EMPTY (cancels dynamic:true listeners)
    this.clearSectorSpritePools();
    if (rebuildCoreAtlas && this.hybridAtlas) {
      this.terrainPool.clearTextures();
      this.cloudPool.clearTextures();
      this.playerPool.clearTextures();
      this.playerShotPool.clearTextures();
      this.playerMuzzlePool.clearTextures();
      this.playerFireEmissivePool.clearTextures();
      this.bulletPool.clearTextures();
      this.hudPool.clearTextures();
    }

    // Step (b): destroy(false) & null dynamic split-hulk and sliding-shutter sub-textures
    this.destroyBossDynamicTextures();

    // Step (c): Purge sector-scoped decals & living-world aftermath
    this.vfx.clearSectorAftermath();
    this.slagFragments.clear();
    this.napalmHazardScroll.clear();
    this.takeoffOverpassGraphics.visible = false;

    // Step (d): destroy(true) old Sector Pack textures & BufferImageSources (or rebuild Core atlas on recovery)
    if (rebuildCoreAtlas && this.hybridAtlas && !this.customBaked) {
      this.hybridAtlas.destroy();
      const coreBaked = this.v8CoreBundle
        ? new Map<string, RawBakedSprite | AtlasBakedInput>([...this.bakedCore, ...this.v8CoreBundle.sprites])
        : this.bakedCore;
      const rebuilt = createHybridSpriteAtlas(coreBaked, { includeNormals: false });
      if (isV8AuditQueryEnabled()) rebuilt.setLegacyLookupTracking(true);
      this.hybridAtlas = rebuilt;
      this.atlas = rebuilt;
      atlas = rebuilt;
    } else if (this.hybridAtlas) {
      this.hybridAtlas.unmountSectorPack();
    }
    this.v8MountedStageSectorId = null;
    this.v8MountedStageBundle = null;

    // Step (e): Mount new Sector Pack, rebuild boss dynamic sub-textures, swap terrain field & ribbon, pre-upload & warm
    this.activeSectorId = sectorId;
    const biome = biomeForSector(sectorId);
    const packSectorId = resolveSectorPackId(sectorId);
    const bossSpec = getBossVisualSpecForSector(packSectorId);

    if (this.hybridAtlas) {
      const stageBundle =
        explicitStageBundle !== undefined
          ? explicitStageBundle
          : this.v8StageSectorId === sectorId
            ? this.v8StageBundle
            : peekV8StagePackBundle(sectorId);
      this.v8StageBundle = stageBundle;
      this.v8StageSectorId = stageBundle ? sectorId : null;
      this.mountSectorAtlasWithV8(this.hybridAtlas, sectorId, stageBundle);
      this.syncMergedBakedView();
    }

    this.initBossDynamicTextures(atlas, bossSpec);

    const tileData =
      explicitTileData !== undefined
        ? explicitTileData
        : this.stageTileSectorId === sectorId
          ? this.stageTileData
          : peekStageTileData(sectorId);
    this.stageTileData = tileData;
    this.stageTileSectorId = tileData ? sectorId : null;
    this.terrainField = this.buildTerrainField(sectorId, tileData);
    if (this.terrainField instanceof AuthoredTileTerrainField) {
      this.terrainField.setScrollOriginPx(sectorOriginScrollPx);
    } else {
      this.resolveChunkTerrainField()?.setScrollOriginPx(sectorOriginScrollPx);
      if (this.terrainField instanceof CoreStageTileField) this.terrainField.setFoundryOrigin(sectorOriginScrollPx);
    }
    this.vfx.setTerrainSampler(this.terrainField);
    if (this.terrainRibbon) {
      this.terrainRibbon.setFieldAndTheme(this.terrainField, biome, initialScrollPx, atlas);
    }

    if (this.contextLost) return;
    if (this.runtimeInitSourceHook) {
      if (this.hybridAtlas) {
        if (rebuildCoreAtlas) {
          for (const src of this.hybridAtlas.getCoreGpuSources()) {
            this.runtimeInitSourceHook(src);
          }
        }
        for (const src of this.hybridAtlas.getSectorGpuSources()) {
          this.runtimeInitSourceHook(src);
        }
      }
      if (this.terrainRibbon) {
        for (const src of this.terrainRibbon.getGpuSources()) {
          this.runtimeInitSourceHook(src);
        }
      }
    }

    if (doWarmupDraw && this.runtimeWarmupDrawHook) {
      this.runtimeWarmupDrawHook();
    }
  }

  private clearSectorSpritePools(): void {
    // Detach TerrainRibbon's external atlas-backed L0d biome prop & S2 glint sprites STRICTLY BEFORE Step (d) unmountSectorPack()!
    this.terrainRibbon?.detachExternalStampSprites();
    this.moduleSpritePool.clearTextures();
    this.huskPool.clearTextures();
    this.groundFxPool.clearTextures();
    this.groundSmokePool.clearTextures();
    this.trainPool.clearTextures();
    this.groundUnitPool.clearTextures();
    this.bossPool.clearTextures();
    this.groundFlashPool.clearTextures();
    this.contactShadowPool.clearTextures();
    this.airShadowPool.clearTextures();
    this.airBossPool.clearTextures();
    this.airBossFlashPool.clearTextures();
    this.airUnitPool.clearTextures();
    this.airFlashPool.clearTextures();
    this.waterDebrisPool.clearTextures();
    this.hazardWallPool.clearTextures();
    this.fxPool.clearTextures();
    this.fxEmissivePool.clearTextures();
    clearGraphicsIfNonEmpty(this.bossDamageGraphics);
    clearGraphicsIfNonEmpty(this.airBossDamageGraphics);
    clearGraphicsIfNonEmpty(this.treadRutGraphics);
    clearGraphicsIfNonEmpty(this.trainGraphics);
    clearGraphicsIfNonEmpty(this.waterDebrisGraphics);
    clearGraphicsIfNonEmpty(this.flakGraphics);
    clearGraphicsIfNonEmpty(this.l5BannerGraphics);
    this.l5BannerPool.clearTextures();
    clearGraphicsIfNonEmpty(this.windGraphics);
  }

  private syncMergedBakedView(): void {
    this.baked.clear();
    for (const [id, raw] of this.bakedCore) {
      this.baked.set(id, raw);
    }
    this.coverageDirty = true;
  }

  /** Destroy & null all dynamic boss sub-textures (PixiJS v8 teardown step b — NEVER destroys shared atlas sources). */
  private destroyBossDynamicTextures(): void {
    this.dreadnoughtWake.dispose();
    this.lastBossPartOffsets.clear();
    this.lastBossBodyPoses.length = 0;
    this.lastBossPartBossId = null;
    this.bossHulkLeftTex?.destroy(false);
    this.bossHulkLeftTex = null;
    this.bossHulkRightTex?.destroy(false);
    this.bossHulkRightTex = null;
    this.bossHulkLeftShadowTex?.destroy(false);
    this.bossHulkLeftShadowTex = null;
    this.bossHulkRightShadowTex?.destroy(false);
    this.bossHulkRightShadowTex = null;
    for (let i = 0; i < this.coreShutterSubTex.length; i++) {
      const pair = this.coreShutterSubTex[i];
      if (pair) {
        pair.leftSubTex.destroy(false);
        pair.rightSubTex.destroy(false);
      }
    }
    this.coreShutterSubTex.length = 0;
    this.dynamicTexBossId = null;
  }

  /** Pre-create atlas-local split-hulk half textures & per-core reusable 1:1 sliding shutter sub-textures from `BossVisualSpec`. */
  private initBossDynamicTextures(atlas: SpriteAtlas, spec: BossVisualSpec | null): void {
    this.destroyBossDynamicTextures();
    if (!spec) return;
    this.dynamicTexBossId = spec.bossId;
    if (spec.bossId === 'boss_s2_dreadnought') this.dreadnoughtWake.mount(atlas);

    // v0.8 b3: `hulkWhole` specs draw their hulk unsplit (no left/right halves), see the split-hulk pass in drawBoss.
    if (atlas.has(spec.splitHulkSpriteId) && !spec.hulkWhole) {
      const hulkEntry = atlas.entry(spec.splitHulkSpriteId);
      const hf = hulkEntry.texture.frame;
      const halfW = hf.width >> 1;
      this.bossHulkLeftTex = new Texture({
        source: hulkEntry.texture.source,
        frame: new Rectangle(hf.x, hf.y, halfW, hf.height),
        label: `${spec.splitHulkSpriteId}:left`,
      });
      this.bossHulkRightTex = new Texture({
        source: hulkEntry.texture.source,
        frame: new Rectangle(hf.x + halfW, hf.y, hf.width - halfW, hf.height),
        label: `${spec.splitHulkSpriteId}:right`,
      });

      const hulkSilhouette = atlas.silhouette?.(spec.splitHulkSpriteId) ?? null;
      if (hulkSilhouette) {
        const sf = hulkSilhouette.frame;
        const sHalfW = sf.width >> 1;
        this.bossHulkLeftShadowTex = new Texture({
          source: hulkSilhouette.source,
          frame: new Rectangle(sf.x, sf.y, sHalfW, sf.height),
          label: `shadow:${spec.splitHulkSpriteId}:left`,
        });
        this.bossHulkRightShadowTex = new Texture({
          source: hulkSilhouette.source,
          frame: new Rectangle(sf.x + sHalfW, sf.y, sf.width - sHalfW, sf.height),
          label: `shadow:${spec.splitHulkSpriteId}:right`,
        });
      }
    }

    for (let c = 0; c < spec.cores.length; c++) {
      const shutter = spec.cores[c]!.shutter;
      if (shutter && atlas.has(shutter.leftSpriteId) && atlas.has(shutter.rightSpriteId)) {
        const leftShutter = atlas.entry(shutter.leftSpriteId);
        const lsf = leftShutter.texture.frame;
        const leftSubTex = new Texture({
          source: leftShutter.texture.source,
          frame: new Rectangle(lsf.x, lsf.y, lsf.width, lsf.height),
          dynamic: true,
          label: `${shutter.leftSpriteId}:crop:${c}`,
        });
        const rightShutter = atlas.entry(shutter.rightSpriteId);
        const rsf = rightShutter.texture.frame;
        const rightSubTex = new Texture({
          source: rightShutter.texture.source,
          frame: new Rectangle(rsf.x, rsf.y, rsf.width, rsf.height),
          dynamic: true,
          label: `${shutter.rightSpriteId}:crop:${c}`,
        });
        this.coreShutterSubTex.push({ leftSubTex, rightSubTex });
      } else {
        this.coreShutterSubTex.push(null);
      }
    }
  }

  private contextLost = false;
  private contextLossListener: ((lost: boolean) => void) | null = null;
  private mountedCanvas: HTMLCanvasElement | null = null;

  isContextLost(): boolean {
    return this.contextLost;
  }

  setContextLossListener(listener: ((lost: boolean) => void) | null): void {
    this.contextLossListener = listener;
  }

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    if (this.contextLost) return;
    this.contextLost = true;
    this.contextLossListener?.(true);
  };

  private readonly onContextRestored = (): void => {
    if (!this.contextLost) return;
    this.contextLost = false;
    // Pixi restores texture sources. Rebind our cached passes to the new screen target.
    this.rendererBackW = this.rendererBackH = 0;
    this.sceneRenderOpts.target = this.sceneRT;
    delete this.presentRenderOpts.target;
    this.terrainRibbon?.invalidate();
    this.refreshCanvasPresentation();
    this.contextLossListener?.(false);
    this.requestPaint?.();
  };

  private attachContextListeners(canvas: HTMLCanvasElement): void {
    this.mountedCanvas = canvas;
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private mountCanvas(canvas: HTMLCanvasElement): void {
    const host = this.host;
    canvas.style.display = 'block';
    if (!host) return;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    canvas.style.position = 'absolute';
    host.appendChild(canvas);
    const updateFromHost = (devW: number, devH: number, dpr: number): void => {
      this.lastHostDevW = devW;
      this.lastHostDevH = devH;
      this.lastHostDpr = dpr;
      this.applyCanvasPresentation(canvas, devW, devH, dpr);
      this.requestPaint?.();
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
    this.resizeObserver = ro;
  }

  private refreshCanvasPresentation(): void {
    const canvas = this.app?.canvas;
    if (!canvas || this.lastHostDevW <= 0 || this.lastHostDevH <= 0) return;
    this.applyCanvasPresentation(canvas, this.lastHostDevW, this.lastHostDevH, this.lastHostDpr);
  }

  private effectiveGraphicsQuality(): EffectiveGraphicsQuality {
    if (this.shaderFallback) return 'retro';
    const req = this.urlGraphicsOverride ?? (this.settings.graphicsQuality ?? 'auto');
    return req === 'auto' ? (this.isSoftwareWebGL ? 'balanced' : 'high') : req;
  }

  /**
   * Instantiate the 3 WebGL2 AtmosphereLightFilter instances idempotently and sync layer chains.
   * Called by `doInit()` after `probeGlProgram()` succeeds, and safe to invoke headlessly in Vitest
   * to exercise live `[lighting, colorMatrix]` filter wiring without a WebGL context.
   */
  initLightingFilters(): void {
    if (this.disposed) return;
    TexturePool.setScreenSize(this.sceneScreenUid, RENDER_W, RENDER_H, 1);
    this.l0LightFilter ??= new AtmosphereLightFilter(0, this.sharedLights);
    this.l2aLightFilter ??= new AtmosphereLightFilter(1, this.sharedLights);
    this.l3LightFilter ??= new AtmosphereLightFilter(2, this.sharedLights);
    // Pin explicit resolution: 1 so Pixi TexturePool never upscales pixel-art filter FBOs on fractional displays.
    this.l0LightFilter.resolution = 1;
    this.l2aLightFilter.resolution = 1;
    this.l3LightFilter.resolution = 1;
    this.syncLayerFilters();
  }

  /**
   * Unified filter orchestration across L0..L5 (never touches L2b_AirShadows or L6..L8).
   * - Never attaches `a11yFilter` to parent `L2_GroundUnits` so `L2b_AirShadows` has ZERO
   *   filters and ZERO filtered ancestors.
   * - Guarantees strict `[lighting, colorMatrix]` order on `L0_Terrain`, `L2a_GroundAndBoss`,
   *   and `L3_AirUnits`, and binds shake-compensated `fullPlayfieldFilterArea` on every filtered
   *   layer/sub-container so off-screen particles or clouds never inflate FBO bounds.
   */
  private syncLayerFilters(): void {
    const eff = this.effectiveGraphicsQuality();
    const shadersAllowed = !this.shaderFallback && eff !== 'retro';
    const highTier = shadersAllowed && eff === 'high';

    const a11yFilter: Filter | null =
      this.settings.colorBlindMode === 'off' ? null : this.a11y.filter;
    if (a11yFilter) {
      a11yFilter.resolution = 1;
      a11yFilter.antialias = 'off';
      a11yFilter.padding = 0;
      a11yFilter.clipToViewport = false;
    }

    const useL0Light = shadersAllowed && this.l0LightFilter !== null && (highTier || !this.isSoftwareWebGL);
    const useL2aLight = highTier && this.l2aLightFilter !== null;
    const useL3Light = highTier && this.l3LightFilter !== null;

    const useShaderClouds = useL0Light && (highTier || !this.isSoftwareWebGL);
    this.l0ShaderActive = useShaderClouds;

    // L0_Terrain: strict [lighting, colorMatrix] order
    if (useL0Light && this.l0LightFilter) {
      this.layers.L0_Terrain.filters = a11yFilter ? [this.l0LightFilter, a11yFilter] : [this.l0LightFilter];
      setFilterArea(this.layers.L0_Terrain, this.fullPlayfieldFilterArea);
    } else {
      this.layers.L0_Terrain.filters = a11yFilter ? [a11yFilter] : null;
      setFilterArea(this.layers.L0_Terrain, a11yFilter ? this.fullPlayfieldFilterArea : null);
    }

    // L1_GroundFX, L4_PlayerFire, L5_ExplosionsPickups: a11y ColorMatrixFilter only
    this.layers.L1_GroundFX.filters = a11yFilter ? [a11yFilter] : null;
    setFilterArea(this.layers.L1_GroundFX, a11yFilter ? this.fullPlayfieldFilterArea : null);
    this.layers.L4_PlayerFire.filters = a11yFilter ? [a11yFilter] : null;
    setFilterArea(this.layers.L4_PlayerFire, a11yFilter ? this.fullPlayfieldFilterArea : null);
    this.layers.L5_ExplosionsPickups.filters = a11yFilter ? [a11yFilter] : null;
    setFilterArea(this.layers.L5_ExplosionsPickups, a11yFilter ? this.fullPlayfieldFilterArea : null);

    // L2_GroundUnits: NEVER attach a11yFilter on parent so L2b_AirShadows stays 100% unfiltered!
    this.layers.L2_GroundUnits.filters = null;
    setFilterArea(this.layers.L2_GroundUnits, null);

    // L2a_GroundAndBoss: strict [lighting, colorMatrix] order
    if (useL2aLight && this.l2aLightFilter) {
      this.l2GroundAndBoss.filters = a11yFilter ? [this.l2aLightFilter, a11yFilter] : [this.l2aLightFilter];
      setFilterArea(this.l2GroundAndBoss, this.fullPlayfieldFilterArea);
    } else {
      this.l2GroundAndBoss.filters = a11yFilter ? [a11yFilter] : null;
      setFilterArea(this.l2GroundAndBoss, a11yFilter ? this.fullPlayfieldFilterArea : null);
    }

    // L2a_GroundFlash & L2c_MidAirClouds: a11y ColorMatrixFilter only; L2b_AirShadows: ALWAYS null
    this.l2GroundFlash.filters = a11yFilter ? [a11yFilter] : null;
    setFilterArea(this.l2GroundFlash, a11yFilter ? this.fullPlayfieldFilterArea : null);
    this.l2AirShadows.filters = null;
    setFilterArea(this.l2AirShadows, null);
    this.l2MidAirClouds.filters = a11yFilter ? [a11yFilter] : null;
    setFilterArea(this.l2MidAirClouds, a11yFilter ? this.fullPlayfieldFilterArea : null);

    // L3_AirUnits: strict [lighting, colorMatrix] order
    if (useL3Light && this.l3LightFilter) {
      this.layers.L3_AirUnits.filters = a11yFilter ? [this.l3LightFilter, a11yFilter] : [this.l3LightFilter];
      setFilterArea(this.layers.L3_AirUnits, this.fullPlayfieldFilterArea);
    } else {
      this.layers.L3_AirUnits.filters = a11yFilter ? [a11yFilter] : null;
      setFilterArea(this.layers.L3_AirUnits, a11yFilter ? this.fullPlayfieldFilterArea : null);
    }
  }

  /** Read-only inspection of live filter chains & ancestor isolation across all canonical layers. */
  inspectFilterWiring(): FilterWiringInspection {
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
      L0_Terrain: inspect(this.layers.L0_Terrain),
      L1_GroundFX: inspect(this.layers.L1_GroundFX),
      L2_GroundUnits: inspect(this.layers.L2_GroundUnits),
      L2a_GroundAndBoss: inspect(this.l2GroundAndBoss),
      L2a_GroundFlash: inspect(this.l2GroundFlash),
      L2b_AirShadows: inspect(this.l2AirShadows),
      L2c_MidAirClouds: inspect(this.l2MidAirClouds),
      L3_AirUnits: inspect(this.layers.L3_AirUnits),
      L4_PlayerFire: inspect(this.layers.L4_PlayerFire),
      L5_ExplosionsPickups: inspect(this.layers.L5_ExplosionsPickups),
      L6_EnemyBullets: inspect(this.layers.L6_EnemyBullets),
      L7_PlayerHitboxes: inspect(this.layers.L7_PlayerHitboxes),
      L8_InWorldHUD: inspect(this.layers.L8_InWorldHUD),
    };
  }

  private resizeBackbufferIfNeeded(w: number, h: number): void {
    const app = this.app;
    if (!app) return;
    if (this.rendererBackW === w && this.rendererBackH === h) return;
    app.renderer.resize(w, h);
    this.rendererBackW = w;
    this.rendererBackH = h;
  }

  // c1: CRT / scanline present pass helpers (D12) ────────────────────────────
  /**
   * The CRT mode that will actually run: the requested mode (`?crt=` beats the setting) when the present
   * pass is available on this tier (hardware WebGL; never software `'balanced'`, `'retro'` or shader
   * fallback) and the playfield is at least 3 screen px per logical px; otherwise `'off'`.
   */
  private resolveCrtPresent(devW: number, devH: number): CrtMode {
    const req = this.urlCrtOverride ?? this.settings.crtMode ?? 'off';
    if (req === 'off' || this.crtShaderFailed) return 'off';
    const eff = this.effectiveGraphicsQuality();
    const tierOk = eff === 'high' || (eff === 'balanced' && !this.isSoftwareWebGL);
    if (!tierOk || this.shaderFallback || this.sceneRT === null || this.sharpBilinearFilter === null) return 'off';
    if (!crtScaleEligible(crtLogicalScale(devW, devH, RENDER_W / RENDER_SCALE, this.rasterH / RENDER_SCALE))) return 'off';
    return req;
  }

  /** Swap the present sprite between the plain sharp-bilinear filter and the CRT filter (zero cost when off). */
  private bindPresentFilter(crtMode: CrtMode, outDevW: number, outDevH: number): void {
    if (crtMode !== 'off' && this.crtPresentFilter === null) {
      const gl = (this.app?.renderer as unknown as { gl?: WebGLRenderingContext | WebGL2RenderingContext } | undefined)?.gl;
      if (isWebGL2Context(gl) && probeGlProgram(gl, SHARP_BILINEAR_VERT, CRT_PRESENT_FRAG)) {
        this.crtPresentFilter = new CrtPresentFilter();
        this.crtPresentFilter.setSourceTexture(this.sceneRT);
      } else {
        this.crtShaderFailed = true;
      }
    }
    const crt = crtMode !== 'off' ? this.crtPresentFilter : null;
    if (crt) {
      const logicalH = this.rasterH / RENDER_SCALE;
      crt.configure(RENDER_W, this.rasterH, outDevW, outDevH, crtPresentParams(crtMode, outDevH, logicalH), logicalH);
      if (!this.crtActive) this.presentSprite.filters = [crt];
      this.crtActive = true;
    } else {
      if (this.crtActive && this.sharpBilinearFilter) this.presentSprite.filters = [this.sharpBilinearFilter];
      this.crtActive = false;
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
  private applyCanvasPresentation(canvas: HTMLCanvasElement, devW: number, devH: number, dpr: number): void {
    if (this.contextLost) return;
    const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
    const slim = this.host?.dataset?.slim === 'true';
    const mode = slim ? 'sharp_fit' : this.settings.displayScaleMode ?? 'auto';
    const rasterH = slim ? slimRasterHeight(devW, devH) : RENDER_H;
    if (this.rasterH !== rasterH) {
      this.rasterH = rasterH;
      this.root.scale.y = rasterH / RENDER_H;
      // Pixi caches root.localTransform on the reused scene options after the first draw.
      this.root.updateLocalTransform();
      this.sceneRT?.resize(RENDER_W, rasterH);
    }
    // c1: a CRT mode needs the present pass, so it overrides the integer snap paths below.
    const crtMode = this.resolveCrtPresent(devW, devH);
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

    const eff = this.effectiveGraphicsQuality();
    // On software WebGL in 'balanced' auto-tier, bypass the extra sceneRT + SharpBilinear blit
    // so software rasterizers keep <= 2-frame latency headroom (full present pass runs on 'high'
    // and on hardware WebGL in both 'high' & 'balanced').
    const allowPresentForTier = eff === 'high' || (eff === 'balanced' && !this.isSoftwareWebGL);
    const presentAvailable =
      allowPresentForTier && !this.shaderFallback && this.sceneRT !== null && this.sharpBilinearFilter !== null;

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
    const host = this.host;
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
      this.bindPresentFilter('off', 0, 0);
      TexturePool.setScreenSize(this.sceneScreenUid, RENDER_W, RENDER_H, 1);
      this.presentPassActive = false;
      this.resizeBackbufferIfNeeded(RENDER_W, RENDER_H);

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
      this.presentPassActive = true;
      this.resizeBackbufferIfNeeded(outDevW, outDevH);
      TexturePool.setScreenSize(this.sceneScreenUid, RENDER_W, this.rasterH, 1);
      this.sharpBilinearFilter?.setSizes(RENDER_W, this.rasterH, outDevW, outDevH);
      const wasCrtFailed = this.crtShaderFailed;
      this.bindPresentFilter(crtMode, outDevW, outDevH); // c1
      if (!wasCrtFailed && this.crtShaderFailed) {
        this.applyCanvasPresentation(canvas, devW, devH, dpr);
        return;
      }
    } else {
      this.bindPresentFilter('off', 0, 0); // c1
      this.presentPassActive = false;
      this.resizeBackbufferIfNeeded(RENDER_W, this.rasterH);
      TexturePool.setScreenSize(this.sceneScreenUid, RENDER_W, this.rasterH, 1);
    }

    canvas.style.left = `${-fracX / safeDpr}px`;
    canvas.style.top = `${-fracY / safeDpr}px`;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.imageRendering = 'auto';
  }

  // ───────────────────────────── settings ─────────────────────────────

  setAccessibility(next: Readonly<RenderAccessibilitySettings>): void {
    if (next.graphicsQuality !== undefined && next.graphicsQuality !== this.settings.graphicsQuality) {
      this.urlGraphicsOverride = null;
    }
    if (next.crtMode !== undefined && next.crtMode !== this.settings.crtMode) this.urlCrtOverride = null; // c1
    this.requestPaint?.();
    this.settings = { ...next };
    this.vfx.setSettings({ screenShake: next.screenShake, reducedFlash: next.reducedFlash });
    this.applyAccessibility();
  }

  private applyAccessibility(): void {
    this.a11y.apply(this.settings);
    this.terrainRibbon?.setVision(this.settings.colorBlindMode);
    this.layers.L0_Terrain.tint = this.a11y.getTerrainDimTint();
    this.syncLayerFilters();
    if (this.app) {
      this.refreshCanvasPresentation();
    }
  }

  /** Capture the composed L0 terrain without measuring actors or additive fire as terrain colors. */
  setTerrainOnlyForCapture(enabled: boolean): void {
    for (const id of RENDER_LAYERS) {
      if (id !== 'L0_Terrain') this.layers[id].visible = !enabled;
    }
    // The capture clock is frozen. Reuse the current scene graph and uniforms,
    // including fractional/CRT presentation, without advancing any VFX.
    if (this.app && !this.disposed) this.presentScene(this.app);
  }

  /** F3 live coverage readout. */
  setCoverageOverlay(enabled: boolean): void {
    this.requestPaint?.();
    this.coverageOverlay = enabled;
    this.coverageDirty = true;
    this.lastCoverageHudTick = -1000;
    this.lastCoverageHudText = '';
  }

  /** Last measured L4 coverage (recomputed on demand when the F3 overlay is off). */
  getLastCoverageStats(): CoverageReadout {
    if (this.coverageDirty) {
      const s = measurePlayerVfxCoverage(this.shotSamples, this.baked);
      this.lastCoverage = { coveredPx: s.coveredPx, coverageRatio: s.coverageRatio };
      this.coverageDirty = false;
    }
    return this.lastCoverage;
  }

  /** Honest GPU VRAM breakdown across Core+Sector atlases, TerrainRibbon, RTs, filter FBOs & text cache. */
  getVramMetrics(): RendererVramMetrics {
    const coreAtlasVramBytes = this.hybridAtlas
      ? this.hybridAtlas.coreVramBytes
      : this.atlas
        ? computeSourcesVramBytes(this.atlas.pageSources)
        : 0;
    const sectorAtlasVramBytes = this.hybridAtlas ? this.hybridAtlas.sectorVramBytes : 0;
    const atlasVramBytes = coreAtlasVramBytes + sectorAtlasVramBytes;
    const terrainRibbonVramBytes = this.terrainRibbon ? this.terrainRibbon.getVramBytes() : 0;
    const renderTargetsVramBytes =
      (this.playerFireRT ? RENDER_W * RENDER_H * 4 : 0) +
      (this.sceneRT ? RENDER_W * this.rasterH * 4 : 0);

    const l0Filters = this.layers.L0_Terrain.filters ?? [];
    const l2aFilters = this.l2GroundAndBoss.filters ?? [];
    const l3Filters = this.layers.L3_AirUnits.filters ?? [];
    const l1Filters = this.layers.L1_GroundFX.filters ?? [];
    const l4Filters = this.layers.L4_PlayerFire.filters ?? [];
    const l5Filters = this.layers.L5_ExplosionsPickups.filters ?? [];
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
    const playfieldRes = this.l0LightFilter?.resolution === 'inherit'
      ? 1
      : Math.min(
          typeof this.l0LightFilter?.resolution === 'number' ? this.l0LightFilter.resolution : 1,
          typeof this.a11y.filter?.resolution === 'number' ? this.a11y.filter.resolution : 1,
        );
    const playfieldBacking = TexturePool.getOptimalSize(RENDER_W, this.rasterH, playfieldRes);

    let filterFboVramBytes = 0;
    if (hasPlayfieldFilter) {
      // PixiJS v8 FilterSystem holds 2 simultaneous textures in the playfield bucket when a layer chains
      // >= 2 filters (e.g. [AtmosphereLightFilter, ColorMatrixFilter]).
      const playfieldFboCount = maxPlayfieldChain >= 2 ? 2 : 1;
      filterFboVramBytes += playfieldFboCount * playfieldBacking.width * playfieldBacking.height * 4;
    }
    if (this.presentPassActive) {
      const presentBacking = TexturePool.getOptimalSize(
        Math.max(1, Math.round(this.presentFilterArea.width)),
        Math.max(1, Math.round(this.presentFilterArea.height)),
        1,
      );
      filterFboVramBytes += presentBacking.width * presentBacking.height * 4;
    }

    let textCacheVramBytes = 0;
    for (const tex of this.textTextures.values()) {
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
  getRenderDiagnostics(fps = 0): RendererDiagnostics {
    const req = this.urlGraphicsOverride ?? (this.settings.graphicsQuality ?? 'auto');
    const eff = this.effectiveGraphicsQuality();
    const vram = this.getVramMetrics();
    return {
      canvasW: this.app?.canvas.width ?? RENDER_W,
      canvasH: this.app?.canvas.height ?? RENDER_H,
      requestedQuality: req,
      effectiveQuality: eff,
      displayScaleMode: this.settings.displayScaleMode ?? 'auto',
      isSoftwareWebGL: this.isSoftwareWebGL,
      shaderFallback: this.shaderFallback,
      activeLights: this.activeLightsCount,
      presentPassActive: this.presentPassActive,
      crtActive: this.crtActive, // c1
      v8ArtEnabled: true,
      stageTileTerrainActive: isStageTileTerrain(this.terrainField),
      v8LoadedPacks: [
        ...(this.v8CoreBundle?.dirs ?? []),
        ...(this.v8StageBundle?.dirs ?? []),
      ],
      fps,
      atlasVramBytes: vram.atlasVramBytes,
      totalVramBytes: vram.totalVramBytes,
    };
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
    this.slagFragments.observe(world);
    this.terrainField.observeTimeline(world.timeline.sectorId, world.timeline.segmentIndex, actualScrollPx);
    this.syncAuthoredTerrainScrollOrigin(world);
    if (world.boss.active && world.boss.bossId === 'boss_s2_dreadnought') {
      this.dreadnoughtWake.sample(world.tick, fx(world.boss.x));
    }
    this.armorResponse.observe(world);
    this.vfx.ingestEvents(world.events, world);
    this.handleSquadronWipedEvents(world);
    this.vfx.observeWorld(world, this.isV8PlaneDrawn);
    this.vfx.step();
  }

  /** Emit crisp gold L5 shock ring, burst sparks & floating callout on `'squadron_wiped'` sim events (zero L4 cost). */
  private handleSquadronWipedEvents(world: Readonly<WorldState>): void {
    const ring = world.events;
    const n = Math.min(ring.count, ring.events.length);
    for (let i = 0; i < n; i++) {
      const ev = ring.events[i];
      if (!ev || ev.type !== 'squadron_wiped') continue;
      const x = fx(ev.xFx);
      const y = fx(ev.yFx);
      const bonus = ev.value > 0 ? ev.value : 1500;
      const label = `SQUADRON CLEAR +${bonus}`;
      const pos = placeScoreCallout(x, y, label, world, this.vfx.callouts, 18, 1);
      this.vfx.spawnPowerRing('power_level', x, y, 28, 16, RUNTIME_COLORS.powerRing.color, 0, -1, 4);
      this.vfx.spawnSparks(
        x,
        y,
        this.settings.reducedFlash ? 5 : 8,
        2.1,
        14,
        false,
        RUNTIME_COLORS.powerRing.color,
        RUNTIME_COLORS.powerSpark.color,
      );
      this.vfx.spawnCallout(label, RUNTIME_COLORS.calloutPower.color, pos.x, pos.y, false, 44, 'L5_ExplosionsPickups', 1);
    }
  }

  resetVfx(runSeed: number, sectorId?: BiomeSectorId | (string & {})): void {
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

  // ───────────────────────────── frame ─────────────────────────────

  /** Settle world positions on impact, keeping the sub-tick clock for decorative animation. */
  private positionAlpha(world: Readonly<WorldState>, alpha: number): number {
    return world.hitStopTicks > 0 || world.tick === this.finalHitStopTick ? 1 : alpha;
  }

  private pilotPoses(world: Readonly<WorldState>, alpha: number) {
    // Choreography samples forward from the current tick, unlike velocity interpolation.
    return this.vfx.victoryDance.sample(world, world.tick === this.finalHitStopTick ? 0 : alpha);
  }

  render(frame: RenderFrameInput): void {
    if (this.contextLost) return;
    const app = this.app;
    const atlas = this.atlas;
    if (!app || !atlas || this.disposed) return;
    const { world } = frame;
    const timeAlpha = Math.min(1, Math.max(0, frame.alpha));
    const alpha = this.positionAlpha(world, timeAlpha);
    this.localPilotMask = frame.localPilotMask ?? 0b11;
    if (this.textTextures.size > 96) this.flushTextTextures();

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
    this.syncAuthoredTerrainScrollOrigin(world);

    if (this.hasScrollSample && world.tick === this.lastScrollTick) {
      this.scrollPxScratch = this.prevActualScrollPx + (this.currActualScrollPx - this.prevActualScrollPx) * alpha;
    } else {
      this.scrollPxScratch = interpScrollPx(world.timeline, alpha);
    }

    this.drawTerrain(world, timeAlpha, atlas);
    this.drawGroundFx(world, alpha, atlas);
    this.drawLivingGroundAftermath(world, alpha, atlas);

    // Cross-pass altitude pools: ground contact shadows (L1a), ground+boss flashes (L2a), air shadows (L2b).
    this.contactShadowPool.begin();
    this.groundFlashPool.begin();
    this.airShadowPool.begin();

    this.drawFreightTrain(atlas);
    this.drawEnemies(world, timeAlpha, atlas);
    // Free units keep square pixels. The large multi-part boss and its
    // emplacements remain in world coordinates alongside the attack sockets.
    const sy = this.root.scale.y;
    this.groundUnitPool.fitActors(sy);
    this.groundFlashPool.fitActors(sy);
    this.contactShadowPool.fitActors(sy);
    this.airUnitPool.fitActors(sy);
    this.airFlashPool.fitActors(sy);
    this.airShadowPool.fitActors(sy);
    this.drawBoss(world, timeAlpha, atlas);

    this.contactShadowPool.end();
    this.groundFlashPool.end();

    this.drawContrails(world, timeAlpha);
    this.drawPlayers(world, alpha, atlas);
    this.airShadowPool.end();

    this.drawPlayerFire(world, alpha, atlas, app);
    this.drawOverhaulHooks(world, alpha);
    this.drawModuleHooks(world, alpha, atlas);
    this.drawLivingWaterAndDebris(atlas);
    this.drawFxAndPickups(world, alpha, atlas);
    this.drawEnemyBullets(world, timeAlpha, atlas);
    this.drawHitboxes(world, alpha, atlas);
    this.drawHud(frame);
    this.bulletPool.fitActors(sy);
    this.moduleSpritePool.fitActors(sy);
    this.hudPool.fitActors(sy);
    this.l5BannerPool.fitActors(sy);

    this.updateShaders(world, timeAlpha, shakeXPx, shakeYPx);
    this.presentScene(app);
  }

  private presentScene(app: Application): void {
    if (this.contextLost) return;
    if (this.presentPassActive && this.sceneRT && this.sharpBilinearFilter) {
      this.sceneRenderOpts.target = this.sceneRT;
      app.renderer.render(
        this.sceneRenderOpts as {
          container: Container;
          target: RenderTexture;
          clear: boolean;
          clearColor: [number, number, number, number];
        },
      );
      app.renderer.render(this.presentRenderOpts);
    } else {
      app.render();
    }
  }

  /** Zero-GC per-frame shader uniform & shake-compensated filterArea update. */
  private updateShaders(world: Readonly<WorldState>, alpha: number, shakeXPx: number, shakeYPx: number): void {
    // Always keep shake-compensated full-playfield filterArea synced (even in 'retro' with a11yFilter active)
    this.fullPlayfieldFilterArea.x = -shakeXPx;
    this.fullPlayfieldFilterArea.y = -shakeYPx;
    this.fullPlayfieldFilterArea.width = RENDER_W;
    this.fullPlayfieldFilterArea.height = RENDER_H;

    const eff = this.effectiveGraphicsQuality();
    if (this.shaderFallback || eff === 'retro') {
      this.activeLightsCount = 0;
      return;
    }

    const biome = biomeForSector(this.activeSectorId);
    const highContrast = this.settings.colorBlindMode === 'high_contrast';
    const reducedFlash = this.settings.reducedFlash;

    // Deterministic interpolated sim time wrapped modulo 3600s (never performance.now())
    const simTime = (((world.tick + alpha) / 60) % 3600 + 3600) % 3600;

    const livingBoss = this.vfx.living.boss;
    const ps = this.packLightsScratch;
    ps.world = world;
    ps.scrollPx = this.scrollPxScratch;
    ps.vfxTick = this.vfx.vfxTick;
    ps.bossShutterOpenT = livingBoss.shutterAnimRemainingTicks > 0 ? livingBoss.shutterOpenT : 0;
    ps.bossCores = livingBoss.cores;
    ps.alpha = this.positionAlpha(world, alpha);
    ps.shakeXPx = shakeXPx;
    ps.shakeYPx = shakeYPx;
    ps.maxLights = eff === 'high' ? MAX_DYNAMIC_LIGHTS : BALANCED_MAX_LIGHTS;
    ps.reducedFlash = reducedFlash;
    this.activeLightsCount = packDynamicLights(this.sharedLights, ps as PackDynamicLightsInput);

    const ls = this.lightUpdateScratch;
    ls.lightCount = this.activeLightsCount;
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
    ls.scrollPx = (((this.scrollPxScratch * RENDER_SCALE * 1.35 + cloudDrift) % 2048) + 2048) % 2048;
    ls.time = simTime;
    ls.cloudShadowAlpha = this.l0ShaderActive ? biome.cloudShadowAlpha : 0;
    // v0.8 §4: no terrain value cap; only `high_contrast` keeps 0.85.
    ls.maxTerrainV = highContrast ? 0.85 : 1.0;
    ls.lightGain = 1.0;
    ls.shakeXPx = shakeXPx;
    ls.shakeYPx = shakeYPx;
    ls.inverseCameraY = 1 / this.root.scale.y;

    if (this.l0LightFilter) {
      // The tiles carry their own light. Only the Sky Citadel and Stratosphere Apex use shader clouds.
      if (isStageTileTerrain(this.terrainField)) {
        ls.sunStrength = 0;
        const usesShaderClouds = biome.id === 'sky_armada' || biome.id === 'stratosphere_apex';
        ls.cloudShadowAlpha = usesShaderClouds && !reducedFlash && this.settings.screenShake !== 'off' ? 0.14 : 0;
        this.l0LightFilter.update(ls);
        ls.sunStrength = biome.sunStrength;
        ls.cloudShadowAlpha = this.l0ShaderActive ? biome.cloudShadowAlpha : 0;
      } else {
        this.l0LightFilter.update(ls);
      }
    }
    if (eff === 'high') {
      this.l2aLightFilter?.update(ls);
      this.l3LightFilter?.update(ls);
    }
  }

  private spritePixelScale(id: SpriteId): 1 | 2 {
    const entry = this.atlas?.entry(id) as ({ readonly pixelScale?: 1 | 2 } | undefined);
    return entry?.pixelScale ?? this.baked.get(id)?.pixelScale ?? 1;
  }

  /**
   * v0.8 ring geometry for the hull actually drawn for this pilot at bank 0: the pilot's plane id,
   * which resolves to a v0.8 pack frame when one `replaces` it (p2: the interim `v8s_player_*` stand-in is retired).
   */
  private v8PlayerRingGeometry(p: Readonly<PlayerState>, atlas: SpriteAtlas | undefined): PlayerRingGeometry | null {
    const shipId: SpriteId = planeSpriteId(p.weaponId, p.pilot, 0);
    if (!atlas || !atlas.has(shipId)) return null;
    const e = atlas.entry(shipId);
    const ps = this.spritePixelScale(shipId);
    return computePlayerRingGeometry(e.width / ps, e.height / ps);
  }

  /**
   * `place()` for a sprite authored facing down and turned by `rotation`. A manifest direction set
   * for `id` picks the pre-lit frame instead of rotating pixels; 9-frame sets are relative to `hullRotation` and
   * follow the hull. Returns a shared scratch `{ s, id }` object overwritten on the next call.
   */
  private placeDir(
    pool: SpritePool,
    atlas: SpriteAtlas,
    id: SpriteId,
    x: number,
    y: number,
    rotation: number,
    hullRotation = 0,
    rig?: V8UnitRig,
    bank: EnemyBank = 0,
  ): { s: Sprite; id: SpriteId } {
    const set = this.v8Pack?.dirSets.get(id);
    if (set) {
      const frame = getDirFrameId(set.base, v8DirIndex(set.count, set.count === 9 ? rotation - hullRotation : rotation));
      if (atlas.has(frame)) {
        id = frame;
        rotation = set.count === 9 ? hullRotation : 0;
      }
    }
    // Select the canonical hull once, before placement, shadow, flash and prop overlay.
    if (rig?.bank && this.v8Pack) id = enemyHullFrame(id, this.v8Pack.aliases, rig, bank, atlas);
    const s = this.place(pool, atlas, id, x, y);
    s.rotation = rotation;
    this.placeDirScratch.s = s;
    this.placeDirScratch.id = id;
    return this.placeDirScratch;
  }

  private warnMissingSpriteOnce(id: string): void {
    if (this.loggedMissingSpriteIds.has(id)) return;
    this.loggedMissingSpriteIds.add(id);
    console.warn(`PixiRenderer: missing sprite '${id}'; drawing hazard placeholder`);
  }

  private safeAtlasEntry(atlas: SpriteAtlas, id: SpriteId): ReturnType<SpriteAtlas['entry']> | null {
    if (atlas.has(id)) return atlas.entry(id);
    this.warnMissingSpriteOnce(id);
    return atlas.has(MISSING_SPRITE_PLACEHOLDER_ID) ? atlas.entry(MISSING_SPRITE_PLACEHOLDER_ID) : null;
  }

  private place(pool: SpritePool, atlas: SpriteAtlas, id: SpriteId, x: number, y: number): Sprite {
    let resolvedId: SpriteId = id;
    if (!atlas.has(id)) {
      this.warnMissingSpriteOnce(id);
      if (atlas.has(MISSING_SPRITE_PLACEHOLDER_ID)) {
        resolvedId = MISSING_SPRITE_PLACEHOLDER_ID;
      } else {
        const s = pool.next(Texture.WHITE);
        s.anchor.set(0.5, 0.5);
        s.width = 16 * RENDER_SCALE;
        s.height = 16 * RENDER_SCALE;
        s.tint = 0xd8a020;
        s.position.set(Math.round(x * RENDER_SCALE), Math.round(y * RENDER_SCALE));
        return s;
      }
    }
    const e = atlas.entry(resolvedId);
    const s = pool.next(e.texture);
    const sc = RENDER_SCALE / this.spritePixelScale(resolvedId);
    s.anchor.set(e.anchorX, e.anchorY);
    s.scale.set(sc, sc);
    s.position.set(Math.round(x * RENDER_SCALE), Math.round(y * RENDER_SCALE));
    return s;
  }

  private flashTexture(id: SpriteId): Texture | null {
    return this.atlas?.silhouette?.(id) ?? null;
  }

  private shadowTexture(id: SpriteId): Texture | null {
    return this.atlas?.silhouette?.(id) ?? null;
  }

  /** Overlay a premultiplied-alpha white silhouette matching `base` when the uid is flashing. */
  private overlayFlash(pool: SpritePool, id: SpriteId, base: Sprite, uid: number): void {
    const a = this.vfx.hitFlashAlpha(uid);
    if (a <= 0) return;
    const t = this.flashTexture(id);
    if (!t) return;
    const s = pool.next(t);
    s.anchor.copyFrom(base.anchor);
    s.position.copyFrom(base.position);
    s.rotation = base.rotation;
    s.scale.copyFrom(base.scale);
    const style = resolveHitFlashStyle(a, true, this.settings.reducedFlash);
    const logicalW = (t.width * Math.abs(base.scale.x)) / RENDER_SCALE;
    const logicalH = (t.height * Math.abs(base.scale.y)) / RENDER_SCALE;
    s.tint = style.tint;
    s.alpha = style.alpha * hitFlashAreaScale(logicalW * logicalH);
    // end a1
  }

  /**
   * Place a dark shadow using the shared premultiplied-alpha white `SilhouetteAtlas` with
   * explicit `tint = 0x000000` and `alpha = AIR_SHADOW_ALPHA * callerAlpha`.
   */
  private placeShadow(pool: SpritePool, id: SpriteId, base: Sprite, dxLogical: number, dyLogical: number, alpha = 1): void {
    const t = this.shadowTexture(id);
    if (!t) return;
    const sh = pool.next(t);
    sh.anchor.copyFrom(base.anchor);
    sh.position.set(
      base.position.x + Math.round(dxLogical * RENDER_SCALE),
      base.position.y + Math.round(dyLogical * RENDER_SCALE),
    );
    sh.rotation = base.rotation;
    sh.scale.copyFrom(base.scale);
    sh.tint = 0x000000;
    sh.alpha = AIR_SHADOW_ALPHA * alpha;
  }

  private textTexture(text: string, color: number, scale: 1 | 2 = 1): Texture {
    const key = `${text}|${color}|${scale}`;
    let t = this.textTextures.get(key);
    if (!t) {
      const r = rasterizeText(text, color, RUNTIME_COLORS.calloutOutline.color, RENDER_SCALE * scale);
      t = textureFromRgba(r.rgba, r.width, r.height, `text:${text}`);
      this.textTextures.set(key, t);
    }
    return t;
  }

  private flushTextTextures(): void {
    this.hudPool.clearTextures();
    this.fxPool.clearTextures();
    this.l5BannerPool.clearTextures();
    for (const t of this.textTextures.values()) t.destroy(true);
    this.textTextures.clear();
  }

  // L0 regional air stays below ground decals, hulls and unfiltered air shadows.
  private readonly stampAir: AirStamp = (id, x, y, w, h, alpha, tint = 0xffffff) => {
    if (!this.atlas?.has(id)) return;
    const s = this.cloudPool.next(this.atlas.get(id));
    s.anchor.set(0);
    s.position.set(Math.round(x - w / 2) * RENDER_SCALE, Math.round(y - h / 2) * RENDER_SCALE);
    s.scale.set(w * RENDER_SCALE / s.texture.width, h * RENDER_SCALE / s.texture.height);
    s.alpha = Math.min(CLOUD_SHADOW_MAX_ALPHA, alpha);
    s.tint = tint;
  };

  private drawTerrain(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const scrollPx = this.scrollPxScratch;
    const biome = biomeForSector(world.timeline.sectorId);
    this.l0Terrace.tint = world.boss.bossId !== null ? bossBackdropTint(biome.id, world.boss.entryRemainingTicks) : 0xffffff;
    if (this.terrainHook) {
      this.terrainHook.update(world, scrollPx, alpha, atlas);
    } else {
      const baseRow = Math.floor(scrollPx / TILE_SIZE);
      const offsetRenderPx = Math.round((scrollPx - baseRow * TILE_SIZE) * RENDER_SCALE);
      const pool = this.terrainPool;
      pool.begin();
      for (let j = 0; j < TERRAIN_GRID_ROWS; j++) {
        const worldRow = baseRow + (TERRAIN_GRID_ROWS - 1 - j);
        const yRenderPx = (j - 1) * RENDER_TILE_SIZE + offsetRenderPx;
        for (let col = 0; col < TERRAIN_GRID_COLS; col++) {
          const id = terrainTileAt(col, worldRow, world.tick);
          const e = this.safeAtlasEntry(atlas, id);
          if (!e) continue;
          const s = pool.next(e.texture);
          const sc = RENDER_SCALE / this.spritePixelScale(atlas.has(id) ? id : MISSING_SPRITE_PLACEHOLDER_ID);
          s.anchor.set(e.anchorX, e.anchorY);
          s.scale.set(sc, sc);
          s.position.set(col * RENDER_TILE_SIZE, yRenderPx);
        }
      }
      pool.end();
    }

    const tick = world.tick + alpha;
    const wind = resolveWindCue(world, this.vfx.living.boss.lastWindCueSign);
    this.cloudPool.begin();
    drawRegionalAir(this.stampAir, biome.id, tick, scrollPx, this.settings, this.l0ShaderActive, world.boss.active, wind?.forceFx);
    this.cloudPool.end();

    // Boss and stage crosswinds share the lighter warning streaks on L2c_MidAirClouds.
    const wg = this.windGraphics;
    clearGraphicsIfNonEmpty(wg);
    const boss = world.boss;
    if (wind?.forceFx) {
      const dir = Math.sign(wind.forceFx);
      const bossSpec = boss.active && boss.bossId !== null ? getBossVisualSpec(boss.bossId) : null;
      const streakColor = bossSpec?.cryoAura?.windStreakColor ?? RUNTIME_COLORS.windStreak.color;
      const activeGust = wind.active;
      const streakCount = activeGust ? 10 : 5;
      const streakAlpha = activeGust ? 0.36 : 0.22;
      const speed = activeGust ? 7.5 : 3.2;
      for (let i = 0; i < streakCount; i++) {
        const len = (activeGust ? 34 + (i % 3) * 14 : 18) * RENDER_SCALE;
        const rawX = (i * 71 + tick * speed * dir) % (PLAYFIELD_W + 60);
        const lx = ((rawX + PLAYFIELD_W + 60) % (PLAYFIELD_W + 60)) - 30;
        const ly = 28 + ((i * 37) % (PLAYFIELD_H - 56));
        const rx = Math.round(lx * RENDER_SCALE);
        const ry = Math.round(ly * RENDER_SCALE);
        wg.moveTo(rx, ry).lineTo(rx + dir * len, ry + 4 * RENDER_SCALE);
      }
      wg.stroke(gfxStrokeRound((activeGust ? 1.5 : 1) * RENDER_SCALE, streakColor, streakAlpha));
    }
  }

  // L1 ───────────────────────────────────────────────────────────────
  private drawGroundFx(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const pool = this.groundFxPool;
    pool.begin();
    // Same interpolated scroll as L0_Terrain: craters & napalm scorches stay glued to solid ground.
    const scrollPx = this.scrollPxScratch;
    for (const d of this.vfx.decals) {
      if (!d.active) continue;
      const y = VfxSystem.groundAnchoredY(d.y, d.scrollAtSpawnPx, scrollPx);
      if (y > PLAYFIELD_H + 32) continue;
      const s = this.place(pool, atlas, d.spriteId, d.x, y);
      s.alpha = 1.0; // v0.8 §4: craters are opaque
    }

    const frameSeq = ++this.napalmFrameSeq;
    const scrollSpeedFx = world.timeline.scrollSpeedFx;
    let placedNapalmCount = 0;
    for (const h of world.pools.hazards) {
      if (!h.active) continue;
      if (h.kind !== 'napalm' && h.kind !== 'bomb_blast') continue;

      let rec = this.napalmHazardScroll.get(h.uid);
      if (!rec) {
        rec = { spawnScrollPx: scrollPx, initialYFx: h.y, simMovesY: false, seenFrame: frameSeq };
        this.napalmHazardScroll.set(h.uid, rec);
      } else {
        rec.seenFrame = frameSeq;
        if (h.y !== rec.initialYFx) rec.simMovesY = true;
      }

      const hx = Math.round(fx(h.x) * RENDER_SCALE) / RENDER_SCALE;
      // Scroll napalm hazards cleanly with terrain (adapting automatically if sim already scrolls h.y).
      const rawY = rec.simMovesY
        ? fx(h.y - scrollSpeedFx * (1 - alpha))
        : VfxSystem.groundAnchoredY(fx(h.y), rec.spawnScrollPx, scrollPx);
      // Check spacing at the same pixel-snapped centres used by place().
      const hy = Math.round(rawY * RENDER_SCALE) / RENDER_SCALE;
      if (hy < -32 || hy > PLAYFIELD_H + 32) continue;

      // Gate scorch decals strictly to solid land/deck surfaces (never water, slag, or cloud_abyss).
      const surface = this.terrainField.sampleSurface(hx, hy, scrollPx);
      if (isNonSolidSurface(surface)) continue;

      // Enforce non-overlapping spacing so combined scorch alpha stays strictly <= 70% (`NAPALM_MAX_ALPHA`).
      const largeZone = fx(h.radiusFx) >= 20;
      const visualRadius = NAPALM_SCORCH_RADIUS_PX * (largeZone ? 2 : 1);
      if (!canPlaceNonOverlappingNapalmDecal(this.placedNapalmScratch, placedNapalmCount, hx, hy, visualRadius)) {
        continue;
      }
      let slot = this.placedNapalmScratch[placedNapalmCount];
      if (!slot) {
        slot = { x: hx, y: hy, r: visualRadius };
        this.placedNapalmScratch.push(slot);
      } else {
        slot.x = hx;
        slot.y = hy;
        slot.r = visualRadius;
      }
      placedNapalmCount++;

      const id = `napalm_scorch_${((h.uid % 3) + 3) % 3}` as SpriteId;
      const s = this.place(pool, atlas, id, hx, hy);
      const life = h.maxTicks > 0 ? Math.min(1, (h.remainingTicks / h.maxTicks) * 1.5) : 1;
      // `napalm_scorch_{0,1,2}` are already baked at <= NAPALM_MAX_ALPHA (alpha <= 178); never double-alpha!
      s.alpha = life;
      if (largeZone) s.scale.set(s.scale.x * 2, s.scale.y * 2);
    }
    // Prune expired napalm hazard records cleanly
    if (this.napalmHazardScroll.size > 0) {
      for (const [uid, rec] of this.napalmHazardScroll) {
        if (rec.seenFrame !== frameSeq) this.napalmHazardScroll.delete(uid);
      }
    }
    pool.end();
  }

  // L2 / L3 enemies ──────────────────────────────────────────────────
  private drawEnemies(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    clearGraphicsIfNonEmpty(this.subsurfaceGraphics);
    const gp = this.groundUnitPool;
    const gf = this.groundFlashPool;
    const ap = this.airUnitPool;
    const af = this.airFlashPool;
    const enemies = world.pools.enemies;
    const scrollSpeedFx = world.timeline.scrollSpeedFx;
    gp.begin();
    ap.begin();
    af.begin();
    // Pass 1: free enemies & parent carrier hulls (`parentEnemyUid < 0`)
    for (let i = 0; i < enemies.length; i++) {
      const en = enemies[i]!;
      if (!en.active || en.bossPartId !== null || en.enemyId === null || en.parentEnemyUid >= 0) continue;
      const ground = en.layer === 'ground';
      this.drawEnemy(world, en, alpha, scrollSpeedFx, atlas, ground, ground ? gp : ap, ground ? gf : af);
    }
    // Pass 2: linked mounted turrets (`parentEnemyUid >= 0`) strictly AFTER parent hulls so a turret
    // occupying a lower pool index never renders hidden underneath its carrier hull.
    for (let i = 0; i < enemies.length; i++) {
      const en = enemies[i]!;
      if (!en.active || en.bossPartId !== null || en.enemyId === null || en.parentEnemyUid < 0) continue;
      const ground = en.layer === 'ground';
      this.drawEnemy(world, en, alpha, scrollSpeedFx, atlas, ground, ground ? gp : ap, ground ? gf : af);
    }
    // Pass 3: 1–2 tick incandescent white death-silhouette flash for dying medium/large enemies before explosion
    {
      const scrollPx = this.scrollPxScratch;
      const peak = this.settings.reducedFlash ? 0.5 : 1.0;
      for (const df of this.vfx.deathFlashes) {
        if (!df.active) continue;
        const dy = df.groundAnchored ? VfxSystem.groundAnchoredY(df.y, df.scrollAtSpawnPx, scrollPx) : df.y;
        if (dy < -80 || dy > PLAYFIELD_H + 80) continue;
        const rawId: SpriteId = ENEMY_SPRITES[df.enemyId] ?? 'enemy_tank_light';
        const availId = resolveAvailableEnemySprite(atlas, rawId);
        if (availId === MISSING_SPRITE_PLACEHOLDER_ID && rawId !== MISSING_SPRITE_PLACEHOLDER_ID) {
          this.warnMissingSpriteOnce(rawId);
          continue;
        }
        const dirSet = this.v8Pack?.dirSets.get(availId);
        const targetId: SpriteId =
          dirSet !== undefined ? (`${dirSet.base}_d${v8Frame(v8DirIndex(dirSet.count, df.rotation))}` as SpriteId) : availId;
        const resolvedFlashId: SpriteId = atlas.has(targetId) ? targetId : availId;
        if (!atlas.has(resolvedFlashId)) continue;
        const tex = this.flashTexture(resolvedFlashId) ?? this.flashTexture(availId);
        if (!tex) continue;
        const entry = atlas.entry(resolvedFlashId);
        const sc = RENDER_SCALE / this.spritePixelScale(resolvedFlashId);
        const fPool = df.groundAnchored ? gf : af;
        const sp = fPool.next(tex);
        sp.anchor.set(entry.anchorX, entry.anchorY);
        sp.scale.set(sc, sc);
        sp.position.set(Math.round(df.x * RENDER_SCALE), Math.round(dy * RENDER_SCALE));
        sp.rotation = dirSet !== undefined ? 0 : df.rotation;
        sp.tint = 0xffffff;
        sp.alpha = peak * (df.ageTicks === 0 ? 1.0 : 0.78);
      }
    }
    gp.end();
    ap.end();
    af.end();
  }

  private drawEnemy(
    world: Readonly<WorldState>,
    en: Readonly<EnemySlot>,
    timeAlpha: number,
    scrollSpeedFx: number,
    atlas: SpriteAtlas,
    ground: boolean,
    pool: SpritePool,
    flashPool: SpritePool,
  ): void {
    const enemyId = en.enemyId;
    if (enemyId === null) return;
    const enemyIdStr: string = enemyId;
    let id = enemyStateSprite(atlas, en, world.tick, world.pools.enemies);
    if (enemyIdStr === 'enemy_shutter_bunker' || enemyIdStr === 'enemy_desert_shutter_bunker') {
      const enemyDef = (ENEMIES as Readonly<Record<string, { readonly shutter?: unknown } | undefined>>)[enemyIdStr];
      const hasShutter = enemyDef?.shutter !== undefined || enemyIdStr === 'enemy_desert_shutter_bunker';
      const pose = shutterBunkerPose(en.attackTimers[0], en.shutterOpen, hasShutter);
      if (enemyIdStr === 'enemy_desert_shutter_bunker') {
        id =
          pose === 'closed'
            ? 'enemy_desert_bunker_closed'
            : pose === 'half'
              ? 'enemy_desert_bunker_half'
              : 'enemy_desert_bunker_open';
      } else {
        id = pose === 'closed' ? 'enemy_bunker_closed' : pose === 'half' ? 'enemy_bunker_half' : 'enemy_bunker_open';
      }
    }
    const recoil = this.vfx.living.getRecoilOffset(en.uid);
    const rig = this.v8Pack ? V8_UNIT_RIGS[enemyIdStr] : undefined;
    const splitTurret = ENEMY_SPLIT_TURRETS[enemyIdStr] ?? (rig?.turret !== undefined ? { id: rig.turret, offsetY: 0 } : undefined);
    const hasSplitTurret = splitTurret !== undefined && atlas.has(splitTurret.id);
    // b1: v0.8 C1 mini-boss (assets/sprites/c1-boss): its gun recoils in the overlay, so the hull itself does not jolt.
    const v8C1 = this.v8Pack !== null && enemyIdStr === V8_C1_ENEMY_ID && atlas.has('v8b_c1_turret_d08');
    const motion = this.enemyMotion.sample(en, world.tick);
    const alpha = this.positionAlpha(world, timeAlpha);
    const baseX = interpEnemyX(en, alpha, motion) + (ground && !hasSplitTurret && !v8C1 ? recoil.x : 0);
    const baseY = interpEnemyY(en, scrollSpeedFx, alpha, motion) + (ground && !hasSplitTurret && !v8C1 ? recoil.y : 0);
    // Core V2 StageMechanics: submerged enemy ripple / sonar rings below surface (`submergedState === 1 | 2`)
    const subState = (en as Readonly<EnemySlot> & V8EnemyPartRead).submergedState ?? 0;
    if (subState === 1 || subState === 2) {
      const subRadius = Math.max(10, fx(en.radiusFx) || 12);
      drawSubmergedRippleCue(
        this.subsurfaceGraphics,
        baseX,
        baseY,
        subRadius,
        subState === 2 ? 'warning' : 'submerged',
        resolveSubsurfaceCueMode(world.timeline.sectorId),
        this.vfx.vfxTick,
        this.settings.reducedFlash,
      );
      if (subState === 1) {
        const baseSprite = ENEMY_SPRITES[enemyIdStr] ?? 'enemy_tank_light';
        if (id !== baseSprite && atlas.has(id)) {
          const subSp = this.place(pool, atlas, id, baseX, baseY);
          subSp.alpha = 0.78;
        }
        return;
      }
    }
    const rotation =
      enemyIdStr === 'enemy_heavy_turret'
        ? this.nearestPlayer(world, baseX, baseY)
          ? quantize16(faceVelocity(this.aimX - baseX, this.aimY - baseY))
          : 0
        : ROTATING_ENEMIES.has(enemyIdStr) && (en.vx !== 0 || en.vy !== 0)
          ? quantize16(faceVelocity(en.vx, en.vy))
          : 0;
    // a1: wire v8s_infantry_squad_0/1 (22x18 composite squad in s2-small)
    if (this.v8Pack !== null && enemyId === 'enemy_infantry_squad' && atlas.has('v8s_infantry_squad_0')) {
      const squadId = ((((world.tick >> 3) + en.uid) & 1) === 0 ? 'v8s_infantry_squad_0' : 'v8s_infantry_squad_1') as SpriteId;
      const s = this.place(pool, atlas, squadId, baseX, baseY);
      if (ground) this.placeShadow(this.contactShadowPool, squadId, s, CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y, 0.85);
      this.overlayFlash(flashPool, squadId, s, en.uid);
      return;
    }
    // end a1
    if (enemyId === 'enemy_infantry_squad' && atlas.has('enemy_infantry')) {
      for (let idx = 0; idx < INFANTRY_OFFSETS.length; idx++) {
        const [ox, oy] = INFANTRY_OFFSETS[idx]!;
        const frameId: SpriteId = (((world.tick >> 3) + idx) & 1) === 0 ? 'enemy_infantry' : 'enemy_infantry_1';
        const s = this.place(pool, atlas, frameId, baseX + ox, baseY + oy);
        if (ground) this.placeShadow(this.contactShadowPool, frameId, s, CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y, 0.85);
        this.overlayFlash(flashPool, frameId, s, en.uid);
      }
      return;
    }
    const requestedId: SpriteId = id;
    id = resolveAvailableEnemySprite(atlas, requestedId);
    if (id === MISSING_SPRITE_PLACEHOLDER_ID && requestedId !== MISSING_SPRITE_PLACEHOLDER_ID) {
      this.warnMissingSpriteOnce(requestedId);
      const enemyDef = (ENEMIES as Readonly<Record<string, { readonly hitboxRadiusFx?: number } | undefined>>)[enemyIdStr];
      const radiusPx = Math.max(8, Math.round(fx(en.radiusFx > 0 ? en.radiusFx : (enemyDef?.hitboxRadiusFx ?? 2_048))));
      const boxPx = radiusPx * 2;
      const s = this.place(pool, atlas, MISSING_SPRITE_PLACEHOLDER_ID, baseX, baseY);
      s.width = Math.round(boxPx * RENDER_SCALE);
      s.height = Math.round(boxPx * RENDER_SCALE);
      if (ground) {
        this.placeShadow(this.contactShadowPool, MISSING_SPRITE_PLACEHOLDER_ID, s, CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y, 0.85);
      } else if (baseY >= -Math.min(8, radiusPx)) {
        this.placeShadow(this.airShadowPool, MISSING_SPRITE_PLACEHOLDER_ID, s, AIR_SHADOW_OFFSET_X, AIR_SHADOW_OFFSET_Y, 1);
      }
      this.overlayFlash(flashPool, MISSING_SPRITE_PLACEHOLDER_ID, s, en.uid);
      return;
    }
    // u4: v0.8 looping frame set (rig.pulse), e.g. the c-small mine drone's lamp pulse.
    if (rig?.pulse) {
      const frame = `${rig.pulse.base}${((world.tick >> rig.pulse.shift) + en.uid) % rig.pulse.count}` as SpriteId;
      if (atlas.has(frame)) id = frame;
    }
    if (this.v8Pack && en.parentEnemyUid >= 0 && this.drawV8LinkedTurret(world, en, alpha, scrollSpeedFx, id, atlas, pool, flashPool)) return;
    const shadows = ground ? this.contactShadowPool : this.airShadowPool;
    const firstPart = pool.count, firstShadow = shadows.count, firstFlash = flashPool.count;
    if (subState === 0 && ((ground && SEA_WAKE_ENEMIES.has(enemyIdStr)) || rig?.wakeY !== undefined)) {
      const wakeFrame = (world.tick >> 3) & 1;
      const v8Wake = atlas.has(V8_STERN_WAKE_IDS[0]);
      const wakeId: SpriteId = v8Wake
        ? V8_STERN_WAKE_IDS[wakeFrame]!
        : wakeFrame === 0
          ? 'fx_sea_wake_0'
          : 'fx_sea_wake_1';
      if (atlas.has(wakeId)) {
        const wakeOffsetY = rig?.wakeY ?? (enemyIdStr === 'enemy_destroyer' ? -22 : enemyIdStr === 'enemy_sea_convoy' ? -19 : -13);
        const wake =
          rig?.wakeY !== undefined
            ? this.place(pool, atlas, wakeId, baseX - Math.sin(rotation) * wakeOffsetY, baseY + Math.cos(rotation) * wakeOffsetY)
            : this.place(pool, atlas, wakeId, baseX, baseY + wakeOffsetY);
        wake.rotation = rotation;
        if (v8Wake && rig?.wakeScale !== undefined && rig.wakeScale !== 1) {
          wake.scale.set(wake.scale.x * rig.wakeScale, wake.scale.y * rig.wakeScale);
        }
        wake.alpha = v8Wake ? 0.92 : 0.85;
      }
      // v0.8 ship V-shaped foaming bow wake curling cleanly from the prow
      if (v8Wake && rig?.bowWakeY !== undefined && atlas.has(V8_BOW_WAKE_IDS[0])) {
        const bowId = V8_BOW_WAKE_IDS[wakeFrame]!;
        const bow = this.place(
          pool,
          atlas,
          bowId,
          baseX - Math.sin(rotation) * rig.bowWakeY,
          baseY + Math.cos(rotation) * rig.bowWakeY,
        );
        bow.rotation = rotation;
        if (rig.wakeScale !== undefined && rig.wakeScale !== 1) {
          bow.scale.set(bow.scale.x * rig.wakeScale, bow.scale.y * rig.wakeScale);
        }
        bow.alpha = 0.92;
      }
    }
    // b1: v0.8 C1 mini-boss render-only overlay (dust under the hull).
    const c1Overlay = v8C1 ? this.collectV8C1Overlay(world, en, timeAlpha, baseX, baseY) : null;
    if (c1Overlay) this.drawV8C1Layer(c1Overlay, 'under', pool, flashPool, atlas, baseX, baseY, en.uid);
    const bank = motion?.bank ?? (rig?.bank ? enemyBank(en.vx, rig.bank.minVx, 0) : 0);
    const hull = this.placeDir(pool, atlas, id, baseX, baseY, rotation, 0, rig, bank);
    const s = hull.s;
    id = hull.id;
    const shadowX = rig?.shadow?.[0] ?? CONTACT_SHADOW_OFFSET_X;
    const shadowY = rig?.shadow?.[1] ?? CONTACT_SHADOW_OFFSET_Y;
    const shadowAlpha = rig?.shadowAlpha ?? 0.85;
    if (ground) {
      this.placeShadow(this.contactShadowPool, id, s, shadowX, shadowY, shadowAlpha);
    } else {
      // Airborne enemy shadow on L2b_AirShadows: glides over terrain, tanks, and Boss Colossus.
      // Skip casting shadows while the owning air unit is still above the top playfield edge so
      // off-screen air units never project orphan shadows into the upper playfield before entering view.
      const enemyRadiusPx = en.radiusFx > 0 ? fx(en.radiusFx) : 8;
      if (baseY >= -Math.min(8, enemyRadiusPx)) {
        this.placeShadow(this.airShadowPool, id, s, AIR_SHADOW_OFFSET_X, AIR_SHADOW_OFFSET_Y, 1);
      }
    }
    this.overlayFlash(flashPool, id, s, en.uid);
    if (rig?.props) {
      const propId = enemyPropFrame(id, rig.props, world.tick, en.uid);
      if (propId && atlas.has(propId)) this.place(pool, atlas, propId, baseX, baseY);
    }
    const overlayId = enemyOverlaySprite(atlas, en);
    if (overlayId !== null) this.place(pool, atlas, overlayId, baseX, baseY);
    // b1: v0.8 C1 mini-boss overlay: treads, damage, turret shadow, then gun, turret and FX.
    if (c1Overlay) {
      this.drawV8C1Layer(c1Overlay, 'over', pool, flashPool, atlas, baseX, baseY, en.uid);
      this.drawV8C1Layer(c1Overlay, 'top', pool, flashPool, atlas, baseX, baseY, en.uid);
    }

    // Split rotating gun turret (tanks & AA emplacement): tracks nearest player & takes barrel recoil independently!
    // A v0.8 unit rig may move the ring or add rings (one turret per ring).
    if (hasSplitTurret && splitTurret) {
      const cosR = Math.cos(rotation);
      const sinR = Math.sin(rotation);
      const rings = rig?.turretRings;
      for (let r = 0; r < (rings ? rings.length : 1); r++) {
        const rx = rings ? rings[r]![0] : 0;
        const ry = rings ? rings[r]![1] : splitTurret.offsetY;
        const tx = baseX + cosR * rx - sinR * ry + recoil.x;
        const ty = baseY + sinR * rx + cosR * ry + recoil.y;
        const aim = this.nearestPlayer(world, tx, ty) ? quantize16(faceVelocity(this.aimX - tx, this.aimY - ty)) : rotation;
        const turret = this.placeDir(pool, atlas, splitTurret.id, tx, ty, aim, rotation);
        if (ground) {
          this.placeShadow(this.contactShadowPool, turret.id, turret.s, shadowX, shadowY, 0.72);
        }
        this.overlayFlash(flashPool, turret.id, turret.s, en.uid);
      }
    }
    const sy = this.root.scale.y;
    if (sy !== 1) {
      pool.alignAttachments(sy, firstPart, s.y);
      shadows.alignAttachments(sy, firstShadow, s.y);
      flashPool.alignAttachments(sy, firstFlash, s.y);
    }
  }

  /**
   * v0.8: a sim-linked turret pod (`enemy_heavy_turret` welded onto a landship or cruiser) drawn on the
   * enlarged hull's socket nearest its mount, from the rig's turret art. False when the parent has no rig sockets.
   */
  private drawV8LinkedTurret(
    world: Readonly<WorldState>,
    en: Readonly<EnemySlot>,
    alpha: number,
    scrollSpeedFx: number,
    id: SpriteId,
    atlas: SpriteAtlas,
    pool: SpritePool,
    flashPool: SpritePool,
  ): boolean {
    let parent: Readonly<EnemySlot> | null = null;
    for (const p of world.pools.enemies) {
      if (p.active && p.uid === en.parentEnemyUid) {
        parent = p;
        break;
      }
    }
    const rig = parent?.enemyId ? V8_UNIT_RIGS[parent.enemyId] : undefined;
    if (!parent || !rig?.linkedSockets?.length) return false;
    const k = rig.linkedScale ?? 1;
    const mx = (en.mountOffsetXFx / FX_SCALE) * k;
    const my = (en.mountOffsetYFx / FX_SCALE) * k;
    let socket = rig.linkedSockets[0]!;
    for (const c of rig.linkedSockets) {
      if (Math.hypot(c[0] - mx, c[1] - my) < Math.hypot(socket[0] - mx, socket[1] - my)) socket = c;
    }
    const recoil = this.vfx.living.getRecoilOffset(en.uid);
    const motion = this.enemyMotion.sample(parent, world.tick);
    const tx = interpEnemyX(parent, alpha, motion) + socket[0] + recoil.x;
    const ty = interpEnemyY(parent, scrollSpeedFx, alpha, motion) + (socket[1] + recoil.y) / this.root.scale.y;
    const aim = this.nearestPlayer(world, tx, ty) ? quantize16(faceVelocity(this.aimX - tx, this.aimY - ty)) : 0;
    const turretId = rig.linkedTurret !== undefined && atlas.has(rig.linkedTurret) ? rig.linkedTurret : id;
    const turret = this.placeDir(pool, atlas, turretId, tx, ty, aim);
    const shadow = rig.shadow ?? [CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y];
    this.placeShadow(this.contactShadowPool, turret.id, turret.s, shadow[0], shadow[1], 0.72);
    this.overlayFlash(flashPool, turret.id, turret.s, en.uid);
    return true;
  }

  // ── b1: v0.8 C1 mini-boss (`enemy_classic_heavy_tank`) render-only overlay (src/render/bossVisualsClassic/c1MiniBoss.ts)
  private readonly v8C1Out: V8C1Sprite[] = [];

  private collectV8C1Overlay(world: Readonly<WorldState>, en: Readonly<EnemySlot>, alpha: number, x: number, y: number): readonly V8C1Sprite[] {
    const out = this.v8C1Out;
    out.length = 0;
    v8C1Overlay(
      {
        uid: en.uid,
        time: world.tick + alpha,
        hpFrac: en.maxHpSub > 0 ? en.hpSub / en.maxHpSub : 1,
        attackTimers: en.attackTimers,
        aimRotation: this.nearestPlayer(world, x, y) ? faceVelocity(this.aimX - x, this.aimY - y) : null,
        groundY: y - this.scrollPxScratch,
      },
      out,
    );
    return out;
  }

  private drawV8C1Layer(
    list: readonly V8C1Sprite[], layer: BossOverlayLayer, pool: SpritePool, flashPool: SpritePool, atlas: SpriteAtlas, bx: number, by: number, uid: number,
  ): void {
    for (let i = 0; i < list.length; i++) {
      const o = list[i]!;
      if (o.layer !== layer || !atlas.has(o.id)) continue;
      const s = this.place(pool, atlas, o.id, bx + o.x, by + o.y);
      s.alpha = o.alpha;
      s.tint = o.tint;
      if (o.additive) s.blendMode = 'add';
      if (o.flash) this.overlayFlash(flashPool, o.id, s, uid);
    }
  }
  // ── end b1

  private readonly bossOverlayOut: BossOverlaySprite[] = [];
  private readonly bossOverlayState: BossOverlayState = {
    time: 0, tick: 0, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 0,
    partAlive: (id) => this.bossPartsScratch.has(id),
    partInfo: (id) => this.b7PartInfo(id), // b7
    bossVx: () => (this.b7Boss.live ? this.b7Boss.vx / FX_SCALE : 0), // b7
    partShutterOpen: (id) => this.bossPartsScratch.get(id)?.shutterOpen ?? false, // b8
    partHoldingMine: (id) => (this.bossPartsScratch.get(id)?.grabHeldBulletUid ?? -1) >= 0,
    // b9: live part poses for per-craft overlays (C9 hovercraft trio); `bossOverlayOriginFx` is the boss origin (fx).
    y: 0,
    partPose: (id, out) => {
      const en = this.bossPartsScratch.get(id);
      if (!en) return false;
      out.dx = (en.x - this.bossOverlayOriginFx[0]) / FX_SCALE;
      out.dy = (en.y - this.bossOverlayOriginFx[1]) / FX_SCALE;
      out.hpSub = en.hpSub;
      return true;
    },
    lastPartOffset: (id) => {
      const cached = this.bossPartOffset(id, this.v8BossOverlayRead?.bodyAng1024?.[0] ?? 0, this.v8BossOverlayRead);
      return cached ? [cached.dx, cached.dy] : null;
    },
    partAngle1024: (id) =>
      (this.bossPartsScratch.get(id) as (Readonly<EnemySlot> & V8EnemyPartRead) | undefined)?.poseAngle1024 ?? 0,
    partPresence: (id) =>
      (this.bossPartsScratch.get(id) as (Readonly<EnemySlot> & V8EnemyPartRead) | undefined)?.bossPresence ?? 0,
    formIndex: 0,
    formCount: 1,
    phaseTicks: 0,
    duelState: 0,
    bodyPose: (bodyIndex) => this.resolveBodyPose(this.v8BossOverlayRead, bodyIndex),
    trailPose: (sampleOffset, out) => {
      const b = this.v8BossOverlayRead;
      if (!b || !b.trailXFx || !b.trailYFx) return false;
      const n = Math.min(b.trailXFx.length, b.trailYFx.length);
      if (n <= 0 || !Number.isFinite(sampleOffset)) return false;
      const k = Math.trunc(sampleOffset);
      if (k < 0 || k >= n) return false;
      const head = (((b.trailHead ?? 0) % n) + n) % n;
      const idx = (((head - k) % n) + n) % n;
      out[0] = (b.trailXFx[idx]! - this.bossOverlayOriginFx[0]) / FX_SCALE;
      out[1] = (b.trailYFx[idx]! - this.bossOverlayOriginFx[1]) / FX_SCALE;
      return true;
    },
  };
  private readonly solidWallScratch: SearchlightOccluderBox[] = [];
  private readonly v8BodyPoseScratch: readonly [number, number, number][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  private v8BossOverlayRead: V8BossRuntimeRead | null = null;
  private readonly wreckBossV8Scratch: {
    bodyXFx: number[];
    bodyYFx: number[];
    bodyAng1024: number[];
  } = { bodyXFx: [0], bodyYFx: [0], bodyAng1024: [0] };
  private readonly lastBossBodyPoses: { dxFx: number; dyFx: number; ang1024: number }[] = [];
  private readonly lastBossPartOffsets = new Map<
    string,
    { localDx: number; localDy: number; bodyIndex: number; worldDx: number; worldDy: number; worldAng1024: number }
  >();
  private readonly rotatedPartOffset = { dx: 0, dy: 0, rot: 0 };

  private resolveBodyPose(
    b: V8BossRuntimeRead | null,
    bodyIndex: number,
  ): readonly [number, number, number] | null {
    if (!b || bodyIndex < 0 || !b.bodyXFx || !b.bodyYFx) return null;
    if (bodyIndex >= b.bodyXFx.length || bodyIndex >= b.bodyYFx.length) return null;
    const dx = (b.bodyXFx[bodyIndex]! - this.bossOverlayOriginFx[0]) / FX_SCALE;
    const dy = (b.bodyYFx[bodyIndex]! - this.bossOverlayOriginFx[1]) / FX_SCALE;
    const ang = b.bodyAng1024?.[bodyIndex] ?? 0;
    const slot = this.v8BodyPoseScratch[bodyIndex];
    if (slot) {
      slot[0] = dx;
      slot[1] = dy;
      slot[2] = ang;
      return slot;
    }
    return [dx, dy, ang] as const;
  }

  // Freeze articulation in the owning body's local frame, then re-project via `bodyPose(bodyIndex)`
  // so destroyed/detached parts ride their parent body cleanly even on multi-body bosses (N01-5).
  // Callers consume the scratch result before the next lookup.
  private bossPartOffset(id: string, fallbackAng1024: number, bossV8: V8BossRuntimeRead | null = this.v8BossOverlayRead) {
    const last = this.lastBossPartOffsets.get(id);
    if (!last) return undefined;
    if (last.bodyIndex > 0) {
      const bp = this.resolveBodyPose(bossV8, last.bodyIndex);
      if (!bp) {
        this.rotatedPartOffset.dx = last.worldDx;
        this.rotatedPartOffset.dy = last.worldDy;
        this.rotatedPartOffset.rot = last.worldAng1024 !== 0 ? (last.worldAng1024 / 1024) * TWO_PI : 0;
        return this.rotatedPartOffset;
      }
      const rot = bp[2] !== 0 ? (bp[2] / 1024) * TWO_PI : 0;
      if (rot === 0) {
        this.rotatedPartOffset.dx = bp[0] + last.localDx;
        this.rotatedPartOffset.dy = bp[1] + last.localDy;
        this.rotatedPartOffset.rot = 0;
      } else {
        const cos = Math.cos(rot), sin = Math.sin(rot);
        this.rotatedPartOffset.dx = bp[0] + last.localDx * cos - last.localDy * sin;
        this.rotatedPartOffset.dy = bp[1] + last.localDx * sin + last.localDy * cos;
        this.rotatedPartOffset.rot = rot;
      }
      return this.rotatedPartOffset;
    }
    const ang1024 = bossV8?.bodyAng1024?.[0] ?? fallbackAng1024;
    const rot = ang1024 !== 0 ? (ang1024 / 1024) * TWO_PI : 0;
    if (rot === 0) {
      this.rotatedPartOffset.dx = last.localDx;
      this.rotatedPartOffset.dy = last.localDy;
      this.rotatedPartOffset.rot = 0;
    } else {
      const cos = Math.cos(rot), sin = Math.sin(rot);
      this.rotatedPartOffset.dx = last.localDx * cos - last.localDy * sin;
      this.rotatedPartOffset.dy = last.localDx * sin + last.localDy * cos;
      this.rotatedPartOffset.rot = rot;
    }
    return this.rotatedPartOffset;
  }

  private lastBossPartBossId: string | null = null;
  // b7: boss fixed-point position / velocity behind `BossOverlayState.partInfo` and `bossVx` (live overlay call only)
  private readonly b7Boss = { x: 0, y: 0, vx: 0, live: false };
  private readonly b7PartScratch: BossOverlayPartInfo = { dx: 0, dy: 0, hpFrac: 1 };
  private b7PartInfo(id: string): BossOverlayPartInfo | null {
    const en = this.b7Boss.live ? this.bossPartsScratch.get(id) : undefined;
    if (!en) return null;
    const o = this.b7PartScratch;
    o.dx = (en.x - this.b7Boss.x) / FX_SCALE;
    o.dy = (en.y - this.b7Boss.y) / FX_SCALE;
    o.hpFrac = en.maxHpSub > 0 ? Math.max(0, Math.min(1, en.hpSub / en.maxHpSub)) : 1;
    return o;
  }
  // ── end b7
  /** b9: boss origin (fx) for `bossOverlayState.partPose`. */
  private readonly bossOverlayOriginFx: [number, number] = [0, 0];

  /** v0.8 boss overlay sprites for this frame (empty unless the spec carries an `overlay` hook). */
  private collectBossOverlay(
    spec: BossVisualSpec, tick: number, time: number, phaseIndex: number, scarTier: number, entryTicksLeft: number, wreckAge: number, x: number,
    y = 0, // b9
    bossV8: V8BossRuntimeRead | null = null,
    hullPresence = 0,
  ): readonly BossOverlaySprite[] {
    const out = this.bossOverlayOut;
    out.length = 0;
    if (!spec.overlay) return out;
    const st = this.bossOverlayState;
    st.tick = tick; st.time = time; st.phaseIndex = phaseIndex; st.scarTier = scarTier;
    st.entryTicksLeft = entryTicksLeft; st.wreckAge = wreckAge; st.x = x;
    st.y = y; // b9
    st.hullPresence = hullPresence;
    st.formIndex = bossV8?.formIndex ?? 0;
    st.formCount = Math.max(1, bossV8?.formCount ?? 1);
    st.phaseTicks = bossV8?.phaseTicks ?? 0;
    st.duelState = bossV8?.duelState ?? 0;
    this.v8BossOverlayRead = bossV8;
    spec.overlay(st, out);
    this.v8BossOverlayRead = null;
    return out;
  }

  private drawBossOverlay(
    list: readonly BossOverlaySprite[],
    layer: BossOverlayLayer,
    pool: SpritePool,
    shadowPool: SpritePool,
    atlas: SpriteAtlas,
    bx: number,
    by: number,
    alpha = 1,
    flashPool?: SpritePool,
  ): void {
    const resolved = this.bossOverlayFrameScratch;
    for (let i = 0; i < list.length; i++) {
      const o = list[i]!;
      if (o.layer !== layer) continue;
      if (!resolveBossOverlaySpriteFrameInto(atlas, o, resolved)) continue;
      const sx = o.scaleX ?? 1;
      const sy = o.scaleY ?? 1;
      if (layer === 'shadow') {
        const t = this.shadowTexture(resolved.id);
        if (!t) continue;
        const sh = shadowPool.next(t);
        const e = atlas.entry(resolved.id);
        const sc = RENDER_SCALE / this.spritePixelScale(resolved.id);
        sh.anchor.set(e.anchorX, e.anchorY);
        sh.scale.set(sc * sx, sc * sy);
        sh.rotation = resolved.rotation;
        sh.position.set(Math.round((bx + o.x) * RENDER_SCALE), Math.round((by + o.y) * RENDER_SCALE));
        sh.tint = 0x000000;
        sh.alpha = AIR_SHADOW_ALPHA * o.alpha;
        continue;
      }
      if (layer === 'under' && Math.abs(resolved.rotation) < 1e-4 && this.dreadnoughtWake.draw(resolved.id, pool, bx, by, o.alpha, alpha)) continue;
      const s = this.place(pool, atlas, resolved.id, bx + o.x, by + o.y);
      if (sx !== 1 || sy !== 1) s.scale.set(s.scale.x * sx, s.scale.y * sy);
      s.rotation = resolved.rotation;
      s.alpha = o.alpha;
      s.tint = o.tint;
      if (o.additive) s.blendMode = 'add';
      if (o.flashPartId !== undefined && flashPool !== undefined) {
        const flashPart = this.bossPartsScratch.get(o.flashPartId);
        if (flashPart) this.overlayFlash(flashPool, resolved.id, s, flashPart.uid);
      }
    }
  }

  // Data-driven Boss Renderer (`L2a_GroundAndBoss` for ground/sea bosses; `L3_AirBoss` + `L3_AirBossFlash` for air bosses)
  private drawBoss(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const motion = this.positionAlpha(world, alpha);
    this.bossPool.begin();
    clearGraphicsIfNonEmpty(this.bossDamageGraphics);
    this.airBossPool.begin();
    this.airBossFlashPool.begin();
    clearGraphicsIfNonEmpty(this.airBossDamageGraphics);

    const boss = world.boss;
    const livingBoss = this.vfx.living.boss;
    const wreck = this.vfx.living.bossWreck;

    if (boss.active && boss.bossId !== null) {
      const spec = getBossVisualSpec(boss.bossId);
      if (spec) {
        if (this.dynamicTexBossId !== spec.bossId) {
          this.bossPool.clearTextures();
          this.airBossPool.clearTextures();
          this.initBossDynamicTextures(atlas, spec);
        }
        const isAir = spec.layer === 'air';
        const pool = isAir ? this.airBossPool : this.bossPool;
        const flashPool = isAir ? this.airBossFlashPool : this.groundFlashPool;
        const dmg = isAir ? this.airBossDamageGraphics : this.bossDamageGraphics;
        const shadowPool = isAir ? this.airShadowPool : this.contactShadowPool;
        const defaultShadowDx = isAir ? AIR_SHADOW_OFFSET_X : CONTACT_SHADOW_OFFSET_X;
        const defaultShadowDy = isAir ? AIR_SHADOW_OFFSET_Y : CONTACT_SHADOW_OFFSET_Y;

        const bx = interpBossCoord(boss.x, boss.vx, motion);
        const by = interpBossCoord(boss.y, boss.vy, motion);

        const bossV8 = boss as Readonly<WorldState['boss']> & V8BossRuntimeRead;
        const rootAng1024 = bossV8.bodyAng1024?.[0] ?? 0;
        const contentBossDef = boss.bossId in BOSSES ? BOSSES[boss.bossId] : undefined;
        // Index active boss parts up front so part-bound animated layers & shadows track live movement & hide on death.
        if (this.lastBossPartBossId !== boss.bossId) {
          this.lastBossPartOffsets.clear();
          this.lastBossBodyPoses.length = 0;
          this.lastBossPartBossId = boss.bossId;
        }
        const parts = this.bossPartsScratch;
        parts.clear();
        const bodyCount = bossV8.bodyXFx ? Math.min(bossV8.bodyXFx.length, bossV8.bodyYFx?.length ?? 0) : 0;
        this.lastBossBodyPoses.length = bodyCount;
        for (let bi = 0; bi < bodyCount; bi++) {
          let slot = this.lastBossBodyPoses[bi];
          if (!slot) {
            slot = { dxFx: 0, dyFx: 0, ang1024: 0 };
            this.lastBossBodyPoses[bi] = slot;
          }
          slot.dxFx = bossV8.bodyXFx![bi]! - boss.x;
          slot.dyFx = bossV8.bodyYFx![bi]! - boss.y;
          slot.ang1024 = bossV8.bodyAng1024?.[bi] ?? rootAng1024;
        }
        for (const en of world.pools.enemies) {
          if (en.active && en.bossPartId !== null) {
            parts.set(en.bossPartId, en);
            let bodyIndex = 0;
            if (contentBossDef !== undefined) {
              for (let j = 0; j < contentBossDef.parts.length; j++) {
                const pDef = contentBossDef.parts[j]!;
                if (pDef.id === en.bossPartId) {
                  bodyIndex = pDef.bodyIndex ?? 0;
                  break;
                }
              }
            }
            if (bodyCount > 0) bodyIndex = Math.max(0, Math.min(bodyCount - 1, bodyIndex));
            else bodyIndex = 0;
            const bodyXFx = bodyIndex > 0 && bodyCount > 0 ? bossV8.bodyXFx![bodyIndex]! : boss.x;
            const bodyYFx = bodyIndex > 0 && bodyCount > 0 ? bossV8.bodyYFx![bodyIndex]! : boss.y;
            const bodyAng1024 = bossV8.bodyAng1024?.[bodyIndex] ?? rootAng1024;
            const wdx = (en.x - bodyXFx) / FX_SCALE;
            const wdy = (en.y - bodyYFx) / FX_SCALE;
            let localDx = wdx;
            let localDy = wdy;
            if (bodyAng1024 !== 0) {
              const a = (bodyAng1024 / 1024) * TWO_PI;
              const cos = Math.cos(a), sin = Math.sin(a);
              localDx = wdx * cos + wdy * sin;
              localDy = -wdx * sin + wdy * cos;
            }
            let pose = this.lastBossPartOffsets.get(en.bossPartId);
            if (!pose) {
              pose = { localDx: 0, localDy: 0, bodyIndex: 0, worldDx: 0, worldDy: 0, worldAng1024: 0 };
              this.lastBossPartOffsets.set(en.bossPartId, pose);
            }
            pose.localDx = localDx;
            pose.localDy = localDy;
            pose.bodyIndex = bodyIndex;
            pose.worldDx = (en.x - boss.x) / FX_SCALE;
            pose.worldDy = (en.y - boss.y) / FX_SCALE;
            pose.worldAng1024 = bodyAng1024;
          }
        }
        // v0.8 b10: nearest-pilot offset for overlays that track the player (C10 searchlights); only overlay hooks read it
        if (spec.overlay) {
          const ost = this.bossOverlayState;
          const found = this.nearestPlayer(world, bx, by);
          ost.targetDx = found ? this.aimX - bx : undefined;
          ost.targetDy = found ? this.aimY - by : undefined;
        }
        // v0.8 render-only overlay (machinery, smoke, fire, lamps, entrance cues); empty for specs without the hook
        const hullPresence = resolveBossHullPresence(bossV8, spec, parts);
        const dimHull = hullPresence === 3 && (spec.submergedHullAlpha ?? 0) > 0;
        const hideHull = hullPresence === 1 || (hullPresence === 3 && !dimHull);
        const genericCue = spec.subsurfaceCue !== false && !spec.overlayDrawsLiveParts;
        const cueMode = resolveSubsurfaceCueMode(world.timeline.sectorId);
        let drewSubsurfaceCue = false;

        this.b7Boss.x = boss.x; this.b7Boss.y = boss.y; this.b7Boss.vx = boss.vx; this.b7Boss.live = true; // b7
        this.bossOverlayOriginFx[0] = boss.x; this.bossOverlayOriginFx[1] = boss.y; // b9
        const overlay = this.collectBossOverlay(spec, world.tick, world.tick + alpha, boss.phaseIndex, livingBoss.scarTier, boss.entryRemainingTicks, -1, bx, by, bossV8, hullPresence);
        this.b7Boss.live = false; // b7
        this.drawBossOverlay(overlay, 'shadow', pool, shadowPool, atlas, bx, by);
        this.drawBossOverlay(overlay, 'under', pool, shadowPool, atlas, bx, by, alpha, flashPool);

        // 1. Under-hull animated layers (e.g. tight-cropped mirrored L/R treads, wakes, or S6 jet-mode thrusters)
        for (let i = 0; i < spec.animatedLayers.length; i++) {
          const anim = spec.animatedLayers[i]!;
          if (anim.placement === 'over_hull' || anim.frames.length === 0) continue;
          let ax = bx + anim.offsetX;
          let ay = by + anim.offsetY;
          if (anim.partId !== undefined) {
            const boundPart = parts.get(anim.partId);
            if (!boundPart) continue;
            const bp = (boundPart as Readonly<EnemySlot> & V8EnemyPartRead).bossPresence ?? 0;
            if (bp === 1 || bp === 3) continue;
            ax = bx + (boundPart.x - boss.x) / FX_SCALE + anim.offsetX;
            ay = by + (boundPart.y - boss.y) / FX_SCALE + anim.offsetY;
          } else if (hideHull) {
            continue;
          }
          const shift = resolveBossThrusterTickShift(spec, anim.tickShift ?? 2, boss.phaseIndex);
          const frameId = anim.frames[(world.tick >> shift) % anim.frames.length]!;
          if (!atlas.has(frameId)) continue;
          const s = this.place(pool, atlas, frameId, ax, ay);
          if (anim.mirrorX) s.scale.x = -s.scale.x;
          if (dimHull && anim.partId === undefined) pool.dimSubmerged(pool.count - 1, spec, bx, by);
        }

        const rootRot = rootAng1024 !== 0 ? (rootAng1024 / 1024) * Math.PI * 2 : 0;
        const cosRoot = rootRot !== 0 ? Math.cos(rootRot) : 1;
        const sinRoot = rootRot !== 0 ? Math.sin(rootRot) : 0;
        let hasOverlayShadow = false;
        if (rootRot !== 0) {
          for (let i = 0; i < overlay.length; i++) {
            if (overlay[i]!.layer === 'shadow') {
              hasOverlayShadow = true;
              break;
            }
          }
        }

        // 2. Main hull (submerged visibility is opt-in)
        if (!hideHull && atlas.has(spec.hullSpriteId)) {
          const hx = rootRot !== 0 ? spec.hullOffsetX * cosRoot - spec.hullOffsetY * sinRoot : spec.hullOffsetX;
          const hy = rootRot !== 0 ? spec.hullOffsetX * sinRoot + spec.hullOffsetY * cosRoot : spec.hullOffsetY;
          const hullSpr = this.place(pool, atlas, spec.hullSpriteId, bx + hx, by + hy);
          if (rootRot !== 0) hullSpr.rotation = rootRot;
          if (dimHull) pool.dimSubmerged(pool.count - 1, spec, bx, by);
          if (hullPresence === 2 && spec.subsurfaceCue === false && !this.settings.reducedFlash) {
            hullSpr.alpha = 0.94 + 0.06 * Math.cos(this.vfx.vfxTick * TWO_PI / 24);
          }
        }

        // 3. Non-overlapping shadow silhouette pieces (ground -> L1 contactShadowPool; air -> L2b_AirShadows)
        for (let i = 0; i < spec.shadowParts.length; i++) {
          const sp = spec.shadowParts[i]!;
          let sx = bx + sp.offsetX;
          let sy = by + sp.offsetY;
          let rotateShadow = false;
          if (sp.partId !== undefined) {
            const boundPart = parts.get(sp.partId);
            if (!boundPart) continue;
            const bp = (boundPart as Readonly<EnemySlot> & V8EnemyPartRead).bossPresence ?? 0;
            if (bp === 1 || bp === 3) continue;
            sx = bx + (boundPart.x - boss.x) / FX_SCALE;
            sy = by + (boundPart.y - boss.y) / FX_SCALE;
          } else {
            if (hullPresence === 1 || hullPresence === 3) continue;
            if (rootRot !== 0) {
              if (hasOverlayShadow) continue;
              sx = bx + (sp.offsetX * cosRoot - sp.offsetY * sinRoot);
              sy = by + (sp.offsetX * sinRoot + sp.offsetY * cosRoot);
              rotateShadow = true;
            }
          }
          const t = this.shadowTexture(sp.spriteId);
          if (!t) continue;
          const sh = shadowPool.next(t);
          const sc = RENDER_SCALE / this.spritePixelScale(sp.spriteId);
          const entry = atlas.has(sp.spriteId) ? atlas.entry(sp.spriteId) : null;
          sh.anchor.set(entry?.anchorX ?? 0.5, entry?.anchorY ?? 0.5);
          sh.scale.set(sp.mirrorX ? -sc : sc, sc);
          if (rotateShadow) sh.rotation = rootRot;
          const dx = sp.shadowDx ?? defaultShadowDx;
          const dy = sp.shadowDy ?? defaultShadowDy;
          sh.position.set(
            Math.round((sx + dx) * RENDER_SCALE),
            Math.round((sy + dy) * RENDER_SCALE),
          );
          sh.tint = 0x000000;
          sh.alpha = AIR_SHADOW_ALPHA * (sp.alphaScale ?? 0.9);
        }

        // 4. Over-hull animated layers (e.g. rotors / vents)
        for (let i = 0; i < spec.animatedLayers.length; i++) {
          const anim = spec.animatedLayers[i]!;
          if (anim.placement !== 'over_hull' || anim.frames.length === 0) continue;
          let ax = bx + anim.offsetX;
          let ay = by + anim.offsetY;
          if (anim.partId !== undefined) {
            const boundPart = parts.get(anim.partId);
            if (!boundPart) continue;
            const bp = (boundPart as Readonly<EnemySlot> & V8EnemyPartRead).bossPresence ?? 0;
            if (bp === 1 || bp === 3) continue;
            ax = bx + (boundPart.x - boss.x) / FX_SCALE + anim.offsetX;
            ay = by + (boundPart.y - boss.y) / FX_SCALE + anim.offsetY;
          } else if (hideHull) {
            continue;
          }
          const shift = resolveBossThrusterTickShift(spec, anim.tickShift ?? 2, boss.phaseIndex);
          const frameId = anim.frames[(world.tick >> shift) % anim.frames.length]!;
          if (!atlas.has(frameId)) continue;
          const s = this.place(pool, atlas, frameId, ax, ay);
          if (anim.mirrorX) s.scale.x = -s.scale.x;
          if (dimHull && anim.partId === undefined) pool.dimSubmerged(pool.count - 1, spec, bx, by);
        }

        // 5. Progressive baked 2× battle scars (tier 1..3, supporting mirrored half-hull strips)
        if (!hideHull && livingBoss.scarTier >= 1) {
          const tierIdx = Math.min(2, livingBoss.scarTier - 1) as 0 | 1 | 2;
          for (let i = 0; i < spec.scarLayers.length; i++) {
            const scar = spec.scarLayers[i]!;
            const scarId = scar.tierSprites[tierIdx];
            if (!atlas.has(scarId)) continue;
            const scx = rootRot !== 0 ? scar.offsetX * cosRoot - scar.offsetY * sinRoot : scar.offsetX;
            const scy = rootRot !== 0 ? scar.offsetX * sinRoot + scar.offsetY * cosRoot : scar.offsetY;
            const s = this.place(pool, atlas, scarId, bx + scx, by + scy);
            if (scar.mirrorX) s.scale.x = -s.scale.x;
            if (dimHull) pool.dimSubmerged(pool.count - 1, spec, bx, by);
            if (rootRot !== 0) s.rotation = rootRot;
          }
        }
        this.drawBossOverlay(overlay, 'over', pool, shadowPool, atlas, bx, by, 1, flashPool);

        // 6. Variable-length hardpoints / turrets
        let hardpointsAlive = 0;
        for (let i = 0; i < spec.parts.length; i++) {
          const partSpec = spec.parts[i]!;
          const part = parts.get(partSpec.partId);
          if (part) {
            const liveDx = (part.x - boss.x) / FX_SCALE;
            const liveDy = (part.y - boss.y) / FX_SCALE;
            const tx = bx + liveDx;
            const ty = by + liveDy;
            hardpointsAlive++;
            const partPresence = (part as Readonly<EnemySlot> & V8EnemyPartRead).bossPresence ?? 0;
            if (partPresence === 2 || partPresence === 3) {
              drewSubsurfaceCue = true;
              if (genericCue) {
                drawSubmergedRippleCue(
                  this.subsurfaceGraphics,
                  tx,
                  ty,
                  Math.max(12, fx(part.radiusFx) || 16),
                  partPresence === 2 ? 'warning' : 'submerged',
                  cueMode,
                  this.vfx.vfxTick,
                  this.settings.reducedFlash,
                );
              }
            }
            if (partPresence === 1 || partPresence === 3) continue;
            const partVisual = resolveBossPartVisualState(
              spec,
              partSpec.partId,
              boss.phaseIndex,
              true,
              part.shutterOpen,
            );
            const isShuttered = partVisual.state === 'shuttered' || !part.shutterOpen;
            if (!spec.overlayDrawsLiveParts && atlas.has(partSpec.liveSpriteId) && (!isShuttered || !spec.overlayDrawsShutteredParts)) {
              const rec = this.vfx.living.getRecoilOffset(part.uid);
              const aims = !isShuttered && !partSpec.spinRadPerTick && partSpec.aimsAtPlayer !== false && this.nearestPlayer(world, tx, ty);
              const placed = this.placeDir(
                pool,
                atlas,
                partSpec.liveSpriteId,
                tx + rec.x,
                ty + rec.y,
                aims ? turretBarrelRotation(
                  this.aimX - tx, this.aimY - ty, this.v8Pack?.dirSets.get(partSpec.liveSpriteId)?.count === 16,
                ) : rootRot,
              );
              const s = placed.s;
              if (isShuttered) {
                const closedTint =
                  partVisual.state === 'shuttered'
                    ? partVisual.tint
                    : (spec.turretShutterCue?.closedTint ?? 0x6f757c);
                s.tint = closedTint;
                const rx = Math.round((tx + rec.x) * RENDER_SCALE);
                const ry = Math.round((ty + rec.y) * RENDER_SCALE);
                const half = 9 * RENDER_SCALE;
                dmg.roundRect(rx - half, ry - half, half * 2, half * 2, 3)
                  .fill({ color: closedTint, alpha: 0.72 })
                  .stroke({ width: 1.5 * RENDER_SCALE, color: V03_LIVING.huskDark, alpha: 0.92 });
                dmg.moveTo(rx - half + 2, ry)
                  .lineTo(rx + half - 2, ry)
                  .stroke({ width: RENDER_SCALE, color: V03_LIVING.huskDark, alpha: 0.9 });
              } else if (partSpec.spinRadPerTick) {
                s.rotation = (world.tick + alpha) * partSpec.spinRadPerTick;
              }
              this.overlayFlash(flashPool, placed.id, s, part.uid);
            }
            // Small brass corners on live, hittable guards. Never point at an optional
            // dismantle target, a dormant core's group or a closed shutter.
            if (!isShuttered) {
              for (const coreSpec of spec.cores) {
                const core = parts.get(coreSpec.corePartId);
                if (!core || !core.coreArmoredAtTickStart || core.stateParam !== part.stateParam) continue;
                const strength = this.armorResponse.intensity(core.uid);
                if (!strength) continue;
                const x = Math.round(tx * RENDER_SCALE);
                const y = Math.round(ty * RENDER_SCALE);
                const r = Math.round(Math.max(7, part.radiusFx / FX_SCALE) * RENDER_SCALE);
                const a = strength * (this.settings.reducedFlash ? 0.48 : 0.84);
                for (let sign = -1; sign <= 1; sign += 2) {
                  const u = x + sign * r;
                  const v = y + sign * r;
                  dmg.moveTo(u - sign * 9, v).lineTo(u, v).lineTo(u, v - sign * 9)
                    .stroke({ width: 4, color: V03_LIVING.huskDark, alpha: a });
                  dmg.moveTo(u - sign * 8, v).lineTo(u, v).lineTo(u, v - sign * 8)
                    .stroke({ width: 2, color: RUNTIME_COLORS.wingGoldHi.color, alpha: a });
                }
                break;
              }
            }
          } else {
            const last = this.bossPartOffset(partSpec.partId, rootAng1024, bossV8);
            const wx = last?.dx ?? (partSpec.offsetX * cosRoot - partSpec.offsetY * sinRoot);
            const wy = last?.dy ?? (partSpec.offsetX * sinRoot + partSpec.offsetY * cosRoot);
            const wrRot = last ? last.rot : rootRot;
            const tx = bx + wx;
            const ty = by + wy;
            let activationPhase = partSpec.activeFromPhase;
            if (activationPhase === undefined && contentBossDef !== undefined) {
              for (let j = 0; j < contentBossDef.parts.length; j++) {
                const pDef = contentBossDef.parts[j]!;
                if (pDef.id === partSpec.partId) {
                  activationPhase = pDef.activeFromPhase ?? 0;
                  break;
                }
              }
            }
            if (!hideHull && !partSpec.hideWhenWrecked && (activationPhase ?? 0) <= boss.phaseIndex && atlas.has(partSpec.wreckedSpriteId)) {
              const wr = this.place(pool, atlas, partSpec.wreckedSpriteId, tx, ty);
              if (wrRot !== 0) wr.rotation = wrRot;
              if (dimHull) pool.dimSubmerged(pool.count - 1, spec, bx, by);
            }
          }
        }

        // 7. Single- or multi-core reactor bays + retracting blast shutters + emissive glows
        const globalExposed =
          boss.totalHardpoints > 0 ? boss.destroyedHardpoints >= boss.totalHardpoints : hardpointsAlive === 0;
        const pulse = 0.5 + 0.5 * Math.sin((this.vfx.vfxTick * 2 * Math.PI) / 24);
        for (let c = 0; c < spec.cores.length; c++) {
          const coreSpec = spec.cores[c]!;
          const liveCore = c < livingBoss.cores.length ? livingBoss.cores[c] : undefined;
          const coreAlive = !liveCore || liveCore.alive;
          const coreSlot = parts.get(coreSpec.corePartId);
          const pose = this.bossPartOffset(coreSpec.corePartId, rootAng1024, bossV8);
          const coreX = bx + (pose?.dx ?? (coreSpec.offsetX * cosRoot - coreSpec.offsetY * sinRoot));
          const coreY = by + (pose?.dy ?? (coreSpec.offsetX * sinRoot + coreSpec.offsetY * cosRoot));
          const corePresence = (coreSlot as (Readonly<EnemySlot> & V8EnemyPartRead) | undefined)?.bossPresence ?? hullPresence;
          if (corePresence === 2 || corePresence === 3) {
            drewSubsurfaceCue = true;
            if (genericCue) {
              drawSubmergedRippleCue(
                this.subsurfaceGraphics,
                coreX,
                coreY,
                Math.max(18, coreSlot ? fx(coreSlot.radiusFx) || 20 : 22),
                corePresence === 2 ? 'warning' : 'submerged',
                cueMode,
                this.vfx.vfxTick,
                this.settings.reducedFlash,
              );
            }
          }
          if (corePresence === 1 || (corePresence === 3 && !dimHull)) continue;
          const firstCoreSprite = pool.count;
          const coreExposed = liveCore ? liveCore.armorBroken : globalExposed;
          const openT = liveCore
            ? coreExposed
              ? liveCore.shutterAnimRemainingTicks > 0
                ? liveCore.shutterOpenT
                : 1
              : liveCore.shutterOpenT
            : coreExposed
              ? livingBoss.shutterAnimRemainingTicks > 0
                ? livingBoss.shutterOpenT
                : 1
              : livingBoss.shutterOpenT;

          let coreSprite: Sprite | null = null;
          let coreFlashId: SpriteId = coreSpec.lockedSpriteId;

          if (openT <= 0.01) {
            coreFlashId = coreSpec.lockedSpriteId;
            if (atlas.has(coreFlashId)) {
              coreSprite = this.place(pool, atlas, coreFlashId, coreX, coreY);
              if (rootRot !== 0) coreSprite.rotation = rootRot;
            }
          } else if (openT < 0.99) {
            coreFlashId = coreSpec.baySpriteId;
            if (atlas.has(coreFlashId)) {
              coreSprite = this.place(pool, atlas, coreFlashId, coreX, coreY);
              if (rootRot !== 0) coreSprite.rotation = rootRot;
              if (coreAlive) {
                const coreEntry = atlas.entry(coreFlashId);
                const glow = pool.next(coreEntry.emissiveTexture ?? coreEntry.texture);
                const coreSc = RENDER_SCALE / this.spritePixelScale(coreFlashId);
                glow.anchor.set(coreEntry.anchorX, coreEntry.anchorY);
                glow.scale.set(coreSc, coreSc);
                glow.position.copyFrom(coreSprite.position);
                if (rootRot !== 0) glow.rotation = rootRot;
                glow.blendMode = 'add';
                glow.alpha = (0.22 + 0.34 * pulse) * Math.min(1, openT * 1.4);
              }
            }

            // Retract left & right blast shutters at 1:1 native pixels into bay pockets
            const shutterSpec = coreSpec.shutter;
            const subPair = this.coreShutterSubTex[c];
            if (
              shutterSpec &&
              subPair &&
              atlas.has(shutterSpec.leftSpriteId) &&
              atlas.has(shutterSpec.rightSpriteId)
            ) {
              const leftEntry = atlas.entry(shutterSpec.leftSpriteId);
              const rightEntry = atlas.entry(shutterSpec.rightSpriteId);
              const leftSub = subPair.leftSubTex;
              const rightSub = subPair.rightSubTex;

              const leftFrame = leftEntry.texture.frame;
              const leftScale = RENDER_SCALE / this.spritePixelScale(shutterSpec.leftSpriteId);
              const leftVisibleW = Math.max(1, Math.round(leftEntry.width * (1 - openT * shutterSpec.retractFactor)));
              const leftVisibleH = Math.min(leftEntry.height, Math.round(shutterSpec.maxVisibleH2x / leftScale));
              leftSub.frame.x = leftFrame.x + leftEntry.width - leftVisibleW;
              leftSub.frame.y = leftFrame.y + ((leftEntry.height - leftVisibleH) >> 1);
              leftSub.frame.width = leftVisibleW;
              leftSub.frame.height = leftVisibleH;
              leftSub.updateUvs();
              leftSub.emit('update', leftSub);
              const leftDoor = pool.next(leftSub);
              leftDoor.anchor.set(0.5, 0.5);
              leftDoor.scale.set(leftScale, leftScale);
              const leftLocalDx = -shutterSpec.pocketHalfWPx + (leftVisibleW * leftScale) / (2 * RENDER_SCALE);
              leftDoor.position.set(
                Math.round((coreX + leftLocalDx * cosRoot) * RENDER_SCALE),
                Math.round((coreY + leftLocalDx * sinRoot) * RENDER_SCALE),
              );
              if (rootRot !== 0) leftDoor.rotation = rootRot;

              const rightFrame = rightEntry.texture.frame;
              const rightScale = RENDER_SCALE / this.spritePixelScale(shutterSpec.rightSpriteId);
              const rightVisibleW = Math.max(1, Math.round(rightEntry.width * (1 - openT * shutterSpec.retractFactor)));
              const rightVisibleH = Math.min(rightEntry.height, Math.round(shutterSpec.maxVisibleH2x / rightScale));
              rightSub.frame.x = rightFrame.x;
              rightSub.frame.y = rightFrame.y + ((rightEntry.height - rightVisibleH) >> 1);
              rightSub.frame.width = rightVisibleW;
              rightSub.frame.height = rightVisibleH;
              rightSub.updateUvs();
              rightSub.emit('update', rightSub);
              const rightDoor = pool.next(rightSub);
              rightDoor.anchor.set(0.5, 0.5);
              rightDoor.scale.set(rightScale, rightScale);
              const rightLocalDx = shutterSpec.pocketHalfWPx - (rightVisibleW * rightScale) / (2 * RENDER_SCALE);
              rightDoor.position.set(
                Math.round((coreX + rightLocalDx * cosRoot) * RENDER_SCALE),
                Math.round((coreY + rightLocalDx * sinRoot) * RENDER_SCALE),
              );
              if (rootRot !== 0) rightDoor.rotation = rootRot;
            }
          } else if (coreAlive) {
            coreFlashId = coreSpec.exposedSpriteId;
            if (atlas.has(coreFlashId)) {
              coreSprite = this.place(pool, atlas, coreFlashId, coreX, coreY);
              if (rootRot !== 0) coreSprite.rotation = rootRot;
              const coreEntry = atlas.entry(coreFlashId);
              const glow = pool.next(coreEntry.emissiveTexture ?? coreEntry.texture);
              const coreSc = RENDER_SCALE / this.spritePixelScale(coreFlashId);
              glow.anchor.set(coreEntry.anchorX, coreEntry.anchorY);
              glow.scale.set(coreSc, coreSc);
              glow.position.copyFrom(coreSprite.position);
              if (rootRot !== 0) glow.rotation = rootRot;
              glow.blendMode = 'add';
              glow.alpha = 0.25 + 0.35 * pulse;
            }
          }

          const coreUid = liveCore && liveCore.uid > 0 ? liveCore.uid : c === 0 ? boss.coreUid : -1;
          if (corePresence === 3) {
            pool.dimSubmerged(firstCoreSprite, spec, bx, by);
          } else if (coreSprite && coreUid > 0) {
            this.overlayFlash(flashPool, coreFlashId, coreSprite, coreUid);
          }
        }
        if (genericCue && !drewSubsurfaceCue && (hullPresence === 2 || hullPresence === 3)) {
          drawSubmergedRippleCue(
            this.subsurfaceGraphics,
            bx,
            by,
            28,
            hullPresence === 2 ? 'warning' : 'submerged',
            cueMode,
            this.vfx.vfxTick,
            this.settings.reducedFlash,
          );
        }
        this.drawBossOverlay(overlay, 'top', pool, shadowPool, atlas, bx, by, 1, flashPool);

        parts.clear();
      }
    } else if (wreck.active) {
      // 0–119 tick data-driven Boss Chain-Detonation & Split Blackened Hulk aftermath actor
      const spec = getBossVisualSpec(wreck.bossId);
      if (spec) {
        if (this.dynamicTexBossId !== spec.bossId) {
          this.bossPool.clearTextures();
          this.airBossPool.clearTextures();
          this.initBossDynamicTextures(atlas, spec);
        }
        const isAir = spec.layer === 'air';
        const pool = isAir ? this.airBossPool : this.bossPool;
        const dmg = isAir ? this.airBossDamageGraphics : this.bossDamageGraphics;
        const shadowPool = isAir ? this.airShadowPool : this.contactShadowPool;
        const shadowDx = isAir ? AIR_SHADOW_OFFSET_X : CONTACT_SHADOW_OFFSET_X;
        const shadowDy = isAir ? AIR_SHADOW_OFFSET_Y : CONTACT_SHADOW_OFFSET_Y;

        const hasPoses = this.lastBossPartBossId === wreck.bossId;
        const wx = wreck.x;
        const wy = wreck.y;
        const wreckAng1024 = wreck.rootAng1024;
        const wreckRot = wreckAng1024 !== 0 ? (wreckAng1024 / 1024) * Math.PI * 2 : 0;
        const cosWreck = wreckRot !== 0 ? Math.cos(wreckRot) : 1;
        const sinWreck = wreckRot !== 0 ? Math.sin(wreckRot) : 0;
        const wxFx = Math.round(wx * FX_SCALE);
        const wyFx = Math.round(wy * FX_SCALE);
        this.bossOverlayOriginFx[0] = wxFx;
        this.bossOverlayOriginFx[1] = wyFx;
        const wreckV8 = this.wreckBossV8Scratch;
        const wreckBodyCount = Math.max(1, hasPoses ? this.lastBossBodyPoses.length : 0);
        wreckV8.bodyXFx.length = wreckBodyCount;
        wreckV8.bodyYFx.length = wreckBodyCount;
        wreckV8.bodyAng1024.length = wreckBodyCount;
        wreckV8.bodyXFx[0] = wxFx;
        wreckV8.bodyYFx[0] = wyFx;
        wreckV8.bodyAng1024[0] = wreckAng1024;
        for (let bi = 1; bi < wreckBodyCount; bi++) {
          const bp = this.lastBossBodyPoses[bi]!;
          wreckV8.bodyXFx[bi] = wxFx + bp.dxFx;
          wreckV8.bodyYFx[bi] = wyFx + bp.dyFx;
          wreckV8.bodyAng1024[bi] = bp.ang1024;
        }
        if (!wreck.showSplitHulk) {
          const wreckTint = wreck.phase === 'implosion' ? 0xfff0cc : 0xb8b2a8;
          const overlay = this.collectBossOverlay(spec, world.tick, world.tick + alpha, 0, 3, 0, wreck.ageTicks, wx, wy, wreckV8); // b9: + wy
          let hasWreckOverlayShadow = false;
          if (wreckRot !== 0) {
            for (let i = 0; i < overlay.length; i++) {
              if (overlay[i]!.layer === 'shadow') {
                hasWreckOverlayShadow = true;
                break;
              }
            }
          }
          this.drawBossOverlay(overlay, 'shadow', pool, shadowPool, atlas, wx, wy);
          this.drawBossOverlay(overlay, 'under', pool, shadowPool, atlas, wx, wy);
          for (let i = 0; i < spec.animatedLayers.length; i++) {
            const anim = spec.animatedLayers[i]!;
            if (anim.placement === 'over_hull' || anim.frames.length === 0) continue;
            if (anim.partId && (wreck.ageTicks >= 18 || wreck.wreckedPartIds.has(anim.partId))) continue;
            const frameId = anim.frames[0]!;
            if (!atlas.has(frameId)) continue;
            let localX = anim.offsetX;
            let localY = anim.offsetY;
            if (anim.partId) {
              const boundSpec = spec.parts.find((p) => p.partId === anim.partId);
              if (boundSpec) {
                localX += boundSpec.offsetX;
                localY += boundSpec.offsetY;
              }
            }
            const ax = wreckRot !== 0 ? localX * cosWreck - localY * sinWreck : localX;
            const ay = wreckRot !== 0 ? localX * sinWreck + localY * cosWreck : localY;
            const s = this.place(pool, atlas, frameId, wx + ax, wy + ay);
            if (anim.mirrorX) s.scale.x = -s.scale.x;
            if (wreckRot !== 0) s.rotation = wreckRot;
            s.tint = wreckTint;
          }
          if (atlas.has(spec.hullSpriteId)) {
            const hx = wreckRot !== 0 ? spec.hullOffsetX * cosWreck - spec.hullOffsetY * sinWreck : spec.hullOffsetX;
            const hy = wreckRot !== 0 ? spec.hullOffsetX * sinWreck + spec.hullOffsetY * cosWreck : spec.hullOffsetY;
            const hull = this.place(pool, atlas, spec.hullSpriteId, wx + hx, wy + hy);
            if (wreckRot !== 0) hull.rotation = wreckRot;
            hull.tint = wreckTint;
          }
          for (let i = 0; i < spec.shadowParts.length; i++) {
            const sp = spec.shadowParts[i]!;
            if (sp.partId && (wreck.ageTicks >= 18 || wreck.wreckedPartIds.has(sp.partId))) continue;
            if (!sp.partId && wreckRot !== 0 && hasWreckOverlayShadow) continue;
            const t = this.shadowTexture(sp.spriteId);
            if (!t) continue;
            const sh = shadowPool.next(t);
            const sc = RENDER_SCALE / this.spritePixelScale(sp.spriteId);
            const entry = atlas.has(sp.spriteId) ? atlas.entry(sp.spriteId) : null;
            sh.anchor.set(entry?.anchorX ?? 0.5, entry?.anchorY ?? 0.5);
            sh.scale.set(sp.mirrorX ? -sc : sc, sc);
            const ox = wreckRot !== 0 ? sp.offsetX * cosWreck - sp.offsetY * sinWreck : sp.offsetX;
            const oy = wreckRot !== 0 ? sp.offsetX * sinWreck + sp.offsetY * cosWreck : sp.offsetY;
            if (wreckRot !== 0) sh.rotation = wreckRot;
            sh.position.set(
              Math.round((wx + ox + (sp.shadowDx ?? shadowDx)) * RENDER_SCALE),
              Math.round((wy + oy + (sp.shadowDy ?? shadowDy)) * RENDER_SCALE),
            );
            sh.tint = 0x000000;
            sh.alpha = AIR_SHADOW_ALPHA * (sp.alphaScale ?? 0.8);
          }
          for (let i = 0; i < spec.scarLayers.length; i++) {
            const scar = spec.scarLayers[i]!;
            const scarId = scar.tierSprites[2];
            if (!atlas.has(scarId)) continue;
            const scx = wreckRot !== 0 ? scar.offsetX * cosWreck - scar.offsetY * sinWreck : scar.offsetX;
            const scy = wreckRot !== 0 ? scar.offsetX * sinWreck + scar.offsetY * cosWreck : scar.offsetY;
            const s = this.place(pool, atlas, scarId, wx + scx, wy + scy);
            if (scar.mirrorX) s.scale.x = -s.scale.x;
            if (wreckRot !== 0) s.rotation = wreckRot;
            s.tint = wreckTint;
          }
          this.drawBossOverlay(overlay, 'over', pool, shadowPool, atlas, wx, wy);
          for (let i = 0; i < spec.parts.length; i++) {
            const partSpec = spec.parts[i]!;
            const isWrecked = wreck.ageTicks >= 18 || wreck.wreckedPartIds.has(partSpec.partId);
            if (isWrecked && partSpec.hideWhenWrecked) continue;
            const partSpriteId = isWrecked ? partSpec.wreckedSpriteId : partSpec.liveSpriteId;
            if (!atlas.has(partSpriteId)) continue;
            const pose = hasPoses ? this.bossPartOffset(partSpec.partId, wreckAng1024, wreckV8) : undefined;
            const px = pose?.dx ?? (partSpec.offsetX * cosWreck - partSpec.offsetY * sinWreck);
            const py = pose?.dy ?? (partSpec.offsetX * sinWreck + partSpec.offsetY * cosWreck);
            const partSprite = this.place(pool, atlas, partSpriteId, wx + px, wy + py);
            const partRot = pose ? pose.rot : wreckRot;
            if (partRot !== 0) partSprite.rotation = partRot;
            partSprite.tint = wreckTint;
          }
          for (let c = 0; c < spec.cores.length; c++) {
            const coreSpec = spec.cores[c]!;
            if (!atlas.has(coreSpec.exposedSpriteId)) continue;
            const pose = hasPoses ? this.bossPartOffset(coreSpec.corePartId, wreckAng1024, wreckV8) : undefined;
            const cx = pose?.dx ?? (coreSpec.offsetX * cosWreck - coreSpec.offsetY * sinWreck);
            const cy = pose?.dy ?? (coreSpec.offsetX * sinWreck + coreSpec.offsetY * cosWreck);
            const core = this.place(pool, atlas, coreSpec.exposedSpriteId, wx + cx, wy + cy);
            if (wreckRot !== 0) core.rotation = wreckRot;
            core.tint = wreckTint;
            core.alpha = 0.9;
          }
          this.drawBossOverlay(overlay, 'top', pool, shadowPool, atlas, wx, wy);
        } else if (atlas.has(spec.splitHulkSpriteId)) {
          // Baked 2× split blackened hulk drifting downward & splitting apart across ticks 82..154 (fading to 0 by age 155)
          const hulkAlpha = Math.max(0, Math.min(1, wreck.splitHulkAlpha));
          // v0.8 b3: `hulkWhole` specs keep their render-only overlay through the sinking pass (oil, fires, foam).
          const hulkOverlay = spec.hulkWhole ? this.collectBossOverlay(spec, world.tick, world.tick + alpha, 0, 3, 0, wreck.ageTicks, wx, wy, wreckV8) : null; // b9: + wy
          if (hulkOverlay) {
            this.drawBossOverlay(hulkOverlay, 'shadow', pool, shadowPool, atlas, wx, wy);
            this.drawBossOverlay(hulkOverlay, 'under', pool, shadowPool, atlas, wx, wy);
          }
          if (hulkAlpha > 0) {
            const hulkEntry = atlas.entry(spec.splitHulkSpriteId);
            const hulkScale = RENDER_SCALE / this.spritePixelScale(spec.splitHulkSpriteId);
            const halfLogicalW = (hulkEntry.width / this.spritePixelScale(spec.splitHulkSpriteId)) / 2;
            const hx = wreckRot !== 0 ? spec.hullOffsetX * cosWreck - spec.hullOffsetY * sinWreck : spec.hullOffsetX;
            const hy = wreckRot !== 0 ? spec.hullOffsetX * sinWreck + spec.hullOffsetY * cosWreck : spec.hullOffsetY;
            const hullX = wx + hx;
            const hullY = wy + hy;
            const [leftX, rightX] = bossSplitHalfPositions(hullX, wreck.splitGapPx, halfLogicalW);
            const ry = Math.round(hullY * RENDER_SCALE);
            const shadowOffX = Math.round(shadowDx * RENDER_SCALE);
            const shadowOffY = Math.round(shadowDy * RENDER_SCALE);
            if (this.bossHulkLeftTex && this.bossHulkRightTex) {
              const ldx = leftX - hullX;
              const rdx = rightX - hullX;
              const leftHalf = pool.next(this.bossHulkLeftTex);
              leftHalf.anchor.set(0.5, 0.5);
              leftHalf.scale.set(hulkScale, hulkScale);
              leftHalf.position.set(
                Math.round((hullX + ldx * cosWreck) * RENDER_SCALE),
                Math.round((hullY + ldx * sinWreck) * RENDER_SCALE),
              );
              if (wreckRot !== 0) leftHalf.rotation = wreckRot;
              leftHalf.alpha = hulkAlpha;
              if (!spec.hulkOverlayOwnsShadow && this.bossHulkLeftShadowTex) {
                const leftSh = shadowPool.next(this.bossHulkLeftShadowTex);
                leftSh.anchor.set(0.5, 0.5);
                leftSh.scale.set(hulkScale, hulkScale);
                leftSh.position.set(leftHalf.position.x + shadowOffX, leftHalf.position.y + shadowOffY);
                if (wreckRot !== 0) leftSh.rotation = wreckRot;
                leftSh.tint = 0x000000;
                leftSh.alpha = AIR_SHADOW_ALPHA * 0.78 * hulkAlpha;
              }

              const rightHalf = pool.next(this.bossHulkRightTex);
              rightHalf.anchor.set(0.5, 0.5);
              rightHalf.scale.set(hulkScale, hulkScale);
              rightHalf.position.set(
                Math.round((hullX + rdx * cosWreck) * RENDER_SCALE),
                Math.round((hullY + rdx * sinWreck) * RENDER_SCALE),
              );
              if (wreckRot !== 0) rightHalf.rotation = wreckRot;
              rightHalf.alpha = hulkAlpha;
              if (!spec.hulkOverlayOwnsShadow && this.bossHulkRightShadowTex) {
                const rightSh = shadowPool.next(this.bossHulkRightShadowTex);
                rightSh.anchor.set(0.5, 0.5);
                rightSh.scale.set(hulkScale, hulkScale);
                rightSh.position.set(rightHalf.position.x + shadowOffX, rightHalf.position.y + shadowOffY);
                if (wreckRot !== 0) rightSh.rotation = wreckRot;
                rightSh.tint = 0x000000;
                rightSh.alpha = AIR_SHADOW_ALPHA * 0.78 * hulkAlpha;
              }
            } else {
              const hulk = this.place(pool, atlas, spec.splitHulkSpriteId, hullX, hullY);
              if (wreckRot !== 0) hulk.rotation = wreckRot;
              hulk.alpha = hulkAlpha;
              if (!spec.hulkOverlayOwnsShadow) {
                this.placeShadow(shadowPool, spec.splitHulkSpriteId, hulk, shadowDx, shadowDy, 0.78 * hulkAlpha);
              }
            }
            if (hulkOverlay) {
              this.drawBossOverlay(hulkOverlay, 'over', pool, shadowPool, atlas, wx, wy);
              this.drawBossOverlay(hulkOverlay, 'top', pool, shadowPool, atlas, wx, wy);
            }
            // Subtle cooling molten slag embers pulsing down the torn central chasm (attenuated by hulkAlpha)
            const rx = Math.round(hullX * RENDER_SCALE);
            const cool = Math.max(0.15, 1 - (wreck.ageTicks - 82) / 45) * hulkAlpha;
            const pulse = 0.65 + 0.35 * Math.sin((this.vfx.vfxTick * Math.PI) / 6);
            dmg.circle(rx, ry - 4, 8).fill({ color: V03_LIVING.huskEmber, alpha: 0.48 * cool * pulse });
            dmg.circle(rx - 4, ry + 14, 5).fill({ color: V03_LIVING.huskEmber, alpha: 0.38 * cool });
          }
        }
      }
    }

    this.bossPool.end();
    this.airBossPool.end();
    this.airBossFlashPool.end();
    this.drawThermalFlak(world, motion, atlas);
  }

  /** L1a tread ruts (data-driven via `BossVisualSpec.trackRuts`), L1b charred husks & L1c rising ground smoke. */
  private drawLivingGroundAftermath(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const scrollPx = this.scrollPxScratch;
    // 1. L1a — Dark ground scuff tread marks trailing BELOW (+Y) tracked bosses
    const ruts = this.treadRutGraphics;
    clearGraphicsIfNonEmpty(ruts);
    const boss = world.boss;
    const wreck = this.vfx.living.bossWreck;
    const liveSpec = boss.active && boss.bossId !== null ? getBossVisualSpec(boss.bossId) : null;
    const wreckSpec = !liveSpec && wreck.active && !wreck.showSplitHulk ? getBossVisualSpec(wreck.bossId) : null;
    const rutSpec = liveSpec ?? wreckSpec;
    if (rutSpec && rutSpec.trackRuts.length > 0) {
      const bx = liveSpec ? interpBossCoord(boss.x, boss.vx, alpha) : Math.round(wreck.x);
      const by = liveSpec ? interpBossCoord(boss.y, boss.vy, alpha) : Math.round(wreck.y);
      const bossV8 = liveSpec ? (boss as Readonly<WorldState['boss']> & V8BossRuntimeRead) : null;
      const cleatPitch = 12;
      const scrollMod = ((Math.round(scrollPx * RENDER_SCALE) % cleatPitch) + cleatPitch) % cleatPitch;
      for (let rIdx = 0; rIdx < rutSpec.trackRuts.length; rIdx++) {
        const track = rutSpec.trackRuts[rIdx]!;
        let anchorX = bx;
        let anchorY = by;
        if (track.partId !== undefined && liveSpec) {
          let boundPart: Readonly<EnemySlot> | null = null;
          for (let ei = 0; ei < world.pools.enemies.length; ei++) {
            const en = world.pools.enemies[ei]!;
            if (en.active && en.bossPartId === track.partId) {
              boundPart = en;
              break;
            }
          }
          if (!boundPart) continue;
          const bp = (boundPart as Readonly<EnemySlot> & V8EnemyPartRead).bossPresence ?? 0;
          if (bp !== 0) continue;
          anchorX = bx + (boundPart.x - boss.x) / FX_SCALE;
          anchorY = by + (boundPart.y - boss.y) / FX_SCALE;
        }
        if (track.bodyIndex !== undefined) {
          const bi = track.bodyIndex;
          if (bi === 0) {
            anchorX = bx;
            anchorY = by;
          } else if (bossV8?.bodyXFx && bossV8.bodyYFx && bi > 0 && bi < bossV8.bodyXFx.length && bi < bossV8.bodyYFx.length) {
            anchorX = bx + (bossV8.bodyXFx[bi]! - boss.x) / FX_SCALE;
            anchorY = by + (bossV8.bodyYFx[bi]! - boss.y) / FX_SCALE;
          } else if (
            !bossV8 &&
            wreckSpec &&
            this.lastBossPartBossId === wreck.bossId &&
            bi > 0 &&
            bi < this.lastBossBodyPoses.length
          ) {
            const bp = this.lastBossBodyPoses[bi]!;
            anchorX = bx + bp.dxFx / FX_SCALE;
            anchorY = by + bp.dyFx / FX_SCALE;
          }
        }
        let centerLogicalX = anchorX + track.offsetX;
        if (track.clampX !== undefined) {
          centerLogicalX = Math.max(track.clampX[0], Math.min(track.clampX[1], centerLogicalX));
        }
        const treadW = track.widthPx * RENDER_SCALE;
        const leftX = Math.round(centerLogicalX * RENDER_SCALE) - treadW / 2;
        const startY = Math.round((anchorY + track.startOffsetY) * RENDER_SCALE);
        const maxLen = track.maxLengthPx * RENDER_SCALE;
        const endY = Math.min(RENDER_H + 24, startY + maxLen);
        if (endY <= startY) continue;
        const span = endY - startY;
        const segments = 9;
        const segH = span / segments;
        for (let i = 0; i < segments; i++) {
          const sy = Math.round(startY + i * segH);
          const nextY = Math.round(startY + (i + 1) * segH);
          const h = nextY - sy;
          if (h <= 0) continue;
          const t = (sy + h * 0.5 - startY) / maxLen;
          const fade = Math.max(0, 1 - t * t);
          const stripAlpha = 0.38 * fade;
          ruts.rect(leftX, sy, treadW, h).fill({ color: V03_LIVING.concreteSeam, alpha: stripAlpha });
          const edgeAlpha = stripAlpha * 0.85;
          ruts.rect(leftX, sy, 3, h).fill({ color: V03_LIVING.huskDark, alpha: edgeAlpha });
          ruts.rect(leftX + treadW - 3, sy, 3, h).fill({ color: V03_LIVING.huskDark, alpha: edgeAlpha });
        }
        const startMod = ((startY % cleatPitch) + cleatPitch) % cleatPitch;
        const firstCleat = startY + ((scrollMod - startMod + cleatPitch) % cleatPitch);
        for (let y = firstCleat; y < endY - 2; y += cleatPitch) {
          const t = (y - startY) / maxLen;
          const fade = Math.max(0, 1 - t * t);
          const cleatAlpha = 0.34 * fade;
          if (cleatAlpha <= 0.02) continue;
          ruts.rect(leftX + 4, y, treadW - 8, 3).fill({ color: V03_LIVING.huskDark, alpha: cleatAlpha });
        }
      }
    }

    // 2. L1b — Dedicated 48-slot baked charred ground husks (anchored to scrollPx)
    const syScale = this.root.scale.y;
    const hp = this.huskPool;
    const gsp = this.groundSmokePool;
    hp.begin();
    gsp.begin();
    const fireBaseTick = this.vfx.vfxTick >> 2;
    for (let hi = 0; hi < this.vfx.living.husks.length; hi++) {
      const h = this.vfx.living.husks[hi]!;
      if (!h.active) continue;
      const sy = VfxSystem.groundAnchoredY(h.y, h.scrollAtSpawnPx, scrollPx);
      if (sy < -40 || sy > PLAYFIELD_H + 40) continue;
      const huskId = (h.enemyId !== null ? this.v8Pack?.wrecks.get(h.enemyId) : undefined) ?? h.kind;
      if (!atlas.has(huskId)) continue;
      const s = this.place(hp, atlas, huskId, h.x, sy);
      s.alpha = h.sinking ? 0.96 * Math.max(0, 1 - h.ageTicks / V8_SINK_TICKS) : 0.96;
      // Burning wreck treatment: works with ANY wreck sprite supplied by unit packs (scales from actual bounds)
      if (!h.sinking && h.ageTicks < V8_WRECK_BURN_TICKS && atlas.has(V8_FIRE_IDS[0])) {
        const entry = atlas.entry(huskId);
        const ps = this.spritePixelScale(huskId);
        const offsets = v8WreckFireOffsets(entry.width / ps, entry.height / ps);
        const fade = h.ageTicks > V8_WRECK_BURN_TICKS - 40 ? (V8_WRECK_BURN_TICKS - h.ageTicks) / 40 : 1;
        const firstFire = gsp.count;
        for (let oi = 0; oi < offsets.length; oi++) {
          const [ox, oy] = offsets[oi]!;
          const fireId = V8_FIRE_IDS[(fireBaseTick + hi + oi * 2) & 3]!;
          const f = this.place(gsp, atlas, fireId, h.x + ox, sy + oy);
          f.alpha = fade;
        }
        gsp.fitActors(syScale, firstFire, s.y);
      }
    }
    hp.fitActors(syScale);
    hp.end();

    // 3. L1c — Rising dark smoke plumes & fresh crater flames
    const smokeAndCraterStart = gsp.count;
    // Fresh burning craters (and large burning oil slicks) dance with 4-frame pixel fire
    if (atlas.has(V8_FIRE_IDS[0])) {
      for (let di = 0; di < this.vfx.decals.length; di++) {
        const d = this.vfx.decals[di]!;
        if (!d.active || d.burnTicks <= 0 || d.ageTicks >= d.burnTicks) continue;
        const dy = VfxSystem.groundAnchoredY(d.y, d.scrollAtSpawnPx, scrollPx);
        if (dy < -32 || dy > PLAYFIELD_H + 32) continue;
        const fade = d.ageTicks > d.burnTicks - 36 ? (d.burnTicks - d.ageTicks) / 36 : 1;
        const isLg = d.spriteId === 'v8_crater_40' || d.spriteId === 'v8_crater_40_b' || d.spriteId === 'v8_water_slick_40';
        const fireId = V8_FIRE_IDS[(fireBaseTick + di) & 3]!;
        const f = this.place(gsp, atlas, fireId, d.x + (isLg ? -4 : 0), dy + 2);
        f.alpha = fade;
        if (isLg) {
          const f2 = this.place(gsp, atlas, V8_FIRE_IDS[(fireBaseTick + di + 2) & 3]!, d.x + 5, dy - 2);
          f2.alpha = fade * 0.92;
          f2.scale.set(f2.scale.x * 0.85, f2.scale.y * 0.85);
        }
      }
    }
    // 4-frame pixel-art smoke puffs (2 sizes)
    for (const sm of this.vfx.smokePuffs) {
      if (!sm.active) continue;
      const sy = sm.groundAnchored ? VfxSystem.groundAnchoredY(sm.y, sm.scrollAtSpawnPx, scrollPx) : sm.y;
      if (sy < -40 || sy > PLAYFIELD_H + 40) continue;
      const t = sm.ageTicks / Math.max(1, sm.maxTicks);
      const frame = Math.min(3, Math.floor(t * 4)) as 0 | 1 | 2 | 3;
      const smokeId = sm.maxRadius > 8 ? V8_SMOKE_LG_IDS[frame]! : V8_SMOKE_SM_IDS[frame]!;
      if (!atlas.has(smokeId)) continue;
      const p = this.place(gsp, atlas, smokeId, sm.x, sy);
      const life = 1 - t;
      p.alpha = Math.min(0.7, sm.alpha * (0.45 + 0.55 * life));
    }
    gsp.fitActors(syScale, smokeAndCraterStart);
    gsp.end();
  }

  /** L2a decorative 2× Armored Freight Train rolling through Sector 1 Seg 5–6 rail corridor. */
  private drawFreightTrain(atlas: SpriteAtlas): void {
    const g = this.trainGraphics;
    const pool = this.trainPool;
    clearGraphicsIfNonEmpty(g);
    pool.begin();
    const tr = this.vfx.living.train;
    if (!tr.active) {
      pool.end();
      return;
    }
    const scrollPx = this.scrollPxScratch;
    const cx = Math.round(tr.x * RENDER_SCALE);

    // Draw steel couplers strictly between adjacent cars (i = 0..cars-2; zero dangling bar behind caboose)
    for (let i = 0; i < tr.cars - 1; i++) {
      const syA = worldYToScreenY(tr.worldY + freightCarWorldOffset(i), scrollPx);
      const syB = worldYToScreenY(tr.worldY + freightCarWorldOffset(i + 1), scrollPx);
      if (syA < -48 && syB < -48) continue;
      if (syA > PLAYFIELD_H + 48 && syB > PLAYFIELD_H + 48) continue;
      const cyA = Math.round(syA * RENDER_SCALE);
      const cyB = Math.round(syB * RENDER_SCALE);
      const hhA = (i === 0 ? FREIGHT_LOCO_HALF_H : FREIGHT_CAR_HALF_H) * RENDER_SCALE;
      const hhB = FREIGHT_CAR_HALF_H * RENDER_SCALE;
      const couplerTop = cyB + hhB - 2;
      const couplerBot = cyA - hhA + 2;
      const couplerH = couplerBot - couplerTop;
      if (couplerH > 0) {
        g.rect(cx - 2, couplerTop, 4, couplerH).fill(gfxFill(V03_LIVING.huskRim, 0.95));
      }
    }

    for (let i = 0; i < tr.cars; i++) {
      const sy = worldYToScreenY(tr.worldY + freightCarWorldOffset(i), scrollPx);
      if (sy < -48 || sy > PLAYFIELD_H + 48) continue;
      const carId: SpriteId = i === 0 ? 'train_loco' : (i & 1) === 1 ? 'train_flatcar_0' : 'train_flatcar_1';
      const s = this.place(pool, atlas, carId, tr.x, sy);
      this.placeShadow(this.contactShadowPool, carId, s, CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y, 0.82);
    }
    pool.fitActors(this.root.scale.y);
    pool.end();
  }

  /** L3a subtle muted cool-silver wingtip contrails (or bright golden helical ribbons during S6 Victory Salute & Mach Climb; zero GC). */
  private drawContrails(world: Readonly<WorldState>, alpha: number): void {
    const g = this.contrailGraphics;
    clearGraphicsIfNonEmpty(g);
    const dancePoses = this.pilotPoses(world, alpha);
    const rootRewind = 1 - this.positionAlpha(world, alpha);
    for (let pilot = 0; pilot < 2; pilot++) {
      const golden = dancePoses[pilot]!.goldenContrails;
      const color = golden ? RUNTIME_COLORS.victoryGold.color : V03_LIVING.contrail;
      const maxAlpha = golden ? 0.72 : 0.28;
      const pair = this.vfx.living.wingtipContrails(pilot as 0 | 1);
      const p = world.players[pilot]!;
      const rewind = golden ? 0 : 1 - alpha;
      const dx = golden ? 0 : fx(p.x - p.prevX) * rootRewind;
      const dy = golden ? 0 : fx(p.y - p.prevY) * rootRewind;
      for (let side = 0; side < 2; side++) {
        const ribbon = pair[side]!;
        if (ribbon.activeCount === 0) continue;
        const nodes = ribbon.nodes;
        for (let ni = 0; ni < nodes.length; ni++) {
          const node = nodes[ni]!;
          if (!node.active || node.alpha <= 0.01) continue;
          const life = 1 - node.ageTicks / Math.max(1, node.maxTicks);
          // The tick has already advanced the new node once. Keep its root on the interpolated
          // wingtip during a dash, then let the detached trail drift independently.
          const fresh = node.ageTicks === 1;
          const rx = Math.round((node.x - (fresh ? dx : 0)) * RENDER_SCALE);
          const ry = Math.round((node.y - (fresh ? dy : 0) - CONTRAIL_DRIFT_PX * rewind) * RENDER_SCALE);
          const r = Math.max(1.5, life * (golden ? 3.5 : 2.5));
          const a = Math.min(maxAlpha, node.alpha * (golden ? 1.8 : 1));
          g.circle(rx, ry, r).fill(gfxFill(color, a));
          if (golden && life > 0.25) {
            g.circle(rx, ry, Math.max(1, r * 0.48)).fill(
              gfxFill(RUNTIME_COLORS.victoryGoldHot.color, Math.min(0.85, a * 1.1)),
            );
          }
        }
      }
    }
  }

  /** L5a 2× water geysers/ripples, baked tumbling armor debris, dark-brass casings, steam jets/arcs, enemy muzzles. */
  private drawLivingWaterAndDebris(atlas: SpriteAtlas): void {
    const g = this.waterDebrisGraphics;
    const pool = this.waterDebrisPool;
    clearGraphicsIfNonEmpty(g);
    pool.begin();
    const scrollPx = this.scrollPxScratch;

    // 1. Water geysers, splashes, concentric ripples & muted amber-copper slag splashes
    const waterList = this.vfx.waterFx;
    for (let i = 0; i < waterList.length; i++) {
      const wf = waterList[i]!;
      if (!wf.active) continue;
      const sy = wf.groundAnchored ? VfxSystem.groundAnchoredY(wf.y, wf.scrollAtSpawnPx, scrollPx) : wf.y;
      if (sy < -48 || sy > PLAYFIELD_H + 48) continue;
      const t = wf.ageTicks / Math.max(1, wf.maxTicks);
      const fade = 1 - t;
      if (wf.kind === 'ripple') {
        if (atlas.has(V8_WATER_RIPPLE_IDS[0])) {
          const rFrame = Math.min(3, Math.floor(t * 4)) as 0 | 1 | 2 | 3;
          const rSp = this.place(pool, atlas, V8_WATER_RIPPLE_IDS[rFrame]!, wf.x, sy);
          rSp.alpha = 0.88 * Math.min(1, fade * 1.6);
        }
      } else if (wf.kind === 'splash_sm') {
        if (atlas.has(V8_WATER_SPLASH_SM_IDS[0])) {
          const sFrame = Math.min(3, Math.floor(t * 4)) as 0 | 1 | 2 | 3;
          const sp = this.place(pool, atlas, V8_WATER_SPLASH_SM_IDS[sFrame]!, wf.x, sy);
          sp.alpha = 0.95 * Math.min(1, fade * 1.8);
        }
      } else if (wf.kind === 'slag_splash') {
        const rx = Math.round(wf.x * RENDER_SCALE);
        const ry = Math.round(sy * RENDER_SCALE);
        const colH = Math.max(4, Math.round(wf.height * RENDER_SCALE));
        const baseR = Math.max(4, Math.round((4 + wf.radius * 0.65) * RENDER_SCALE));
        // Viscous muted amber-copper molten splash plume + ring + heavy droplets
        g.circle(rx, ry, baseR).stroke(gfxStroke(2, V03_LIVING.slagBase, 0.72 * fade));
        g.roundRect(rx - 5, ry - colH, 10, colH, 4).fill(gfxFill(wf.color, 0.82 * fade));
        g.circle(rx, ry - colH, 5 * fade + 2).fill(gfxFill(wf.foamColor, 0.85 * fade));
        const spread = Math.round((6 + t * 14) * RENDER_SCALE);
        const dropY = ry - Math.round(colH * 0.7) + Math.round(t * t * 14);
        g.circle(rx - spread, dropY, 3).fill(gfxFill(wf.foamColor, 0.8 * fade));
        g.circle(rx + spread, dropY, 3).fill(gfxFill(wf.color, 0.8 * fade));
      } else if (atlas.has(V8_WATER_SPLASH_LG_IDS[0])) {
        const frame = Math.min(5, Math.floor(t * 6)) as 0 | 1 | 2 | 3 | 4 | 5;
        const s = this.place(pool, atlas, V8_WATER_SPLASH_LG_IDS[frame]!, wf.x, sy);
        s.alpha = t > 0.75 ? Math.max(0.2, (1 - t) / 0.25) : 1.0;
      }
    }

    // 2. Tumbling debris shards (4 types × 4 tumbling frames)
    for (let i = 0; i < this.vfx.debris.length; i++) {
      const db = this.vfx.debris[i]!;
      if (!db.active) continue;
      const sy = db.groundAnchored ? VfxSystem.groundAnchoredY(db.y, db.scrollAtSpawnPx, scrollPx) : db.y;
      if (sy < -32 || sy > PLAYFIELD_H + 32) continue;
      const fade = Math.min(1, (1 - db.ageTicks / Math.max(1, db.maxTicks)) * 2);
      const shardId = v8DebrisSpriteId(db.kind, db.ageTicks, i);
      if (atlas.has(shardId)) {
        const s = this.place(pool, atlas, shardId, db.x, sy);
        if (db.scale !== 1) s.scale.set(s.scale.x * db.scale, s.scale.y * db.scale);
        s.alpha = fade;
      }
    }

    // 3. Dark tarnished brass casings
    const casings = this.vfx.casings;
    for (let i = 0; i < casings.length; i++) {
      const cs = casings[i]!;
      if (!cs.active) continue;
      const fade = 1 - cs.ageTicks / Math.max(1, cs.maxTicks);
      g.rect(Math.round(cs.x * RENDER_SCALE) - 2, Math.round(cs.y * RENDER_SCALE) - 1, 4, 3).fill(
        gfxFill(cs.color, 0.9 * fade),
      );
    }

    // 4. Pressurized 1× steam jets & blue electrical arcs
    const steamArcs = this.vfx.steamArcs;
    for (let i = 0; i < steamArcs.length; i++) {
      const sa = steamArcs[i]!;
      if (!sa.active) continue;
      const t = sa.ageTicks / Math.max(1, sa.maxTicks);
      const fade = 1 - t;
      if (sa.kind === 'electric_arc') {
        const rx = Math.round(sa.x * RENDER_SCALE);
        const ry = Math.round(sa.y * RENDER_SCALE);
        const ex = Math.round(sa.endX * RENDER_SCALE);
        const ey = Math.round(sa.endY * RENDER_SCALE);
        const isWildfire = sa.color === RUNTIME_COLORS.wildfireOuter.color;
        const mx = Math.round((rx + ex) * 0.5 + (((sa.ageTicks & 1) === 0 ? 1 : -1) * (isWildfire ? 5 : 4)));
        const my = Math.round(
          (ry + ey) * 0.5 - (isWildfire ? 6 * RENDER_SCALE : 0) + (((sa.ageTicks & 2) === 0 ? 1 : -1) * 4),
        );
        g.moveTo(rx, ry).lineTo(mx, my).lineTo(ex, ey).stroke(
          gfxStroke(Math.max(2, sa.width * RENDER_SCALE), sa.color, 0.85 * fade),
        );
        g.moveTo(rx, ry).lineTo(mx, my).lineTo(ex, ey).stroke(gfxStroke(isWildfire ? 2 : 1.5, sa.coreColor, 0.95 * fade));
      } else {
        const steamIdx = Math.min(2, Math.floor(t * 3));
        const steamId: SpriteId = V8_STEAM_JET_IDS[steamIdx]!;
        if (!atlas.has(steamId)) continue;
        const s = this.place(pool, atlas, steamId, sa.x, sa.y);
        if (sa.vx !== 0 || sa.vy !== 0) s.rotation = Math.atan2(sa.vy, sa.vx);
        const sc = 0.7 + 0.55 * t;
        s.scale.set(s.scale.x * sc, s.scale.y * sc);
        s.alpha = 0.65 * fade;
      }
    }

    // 5. Brief <= 4-tick enemy muzzle flashes (3-frame oriented sprite in 2 sizes)
    const enemyMuzzles = this.vfx.enemyMuzzles;
    for (let i = 0; i < enemyMuzzles.length; i++) {
      const mf = enemyMuzzles[i]!;
      if (!mf.active) continue;
      if (atlas.has(V8_ENEMY_MUZZLE_SM_IDS[0])) {
        const f = Math.min(2, Math.floor((mf.ageTicks / Math.max(1, mf.maxTicks)) * 3)) as 0 | 1 | 2;
        const mId = mf.large ? V8_ENEMY_MUZZLE_LG_IDS[f]! : V8_ENEMY_MUZZLE_SM_IDS[f]!;
        const s = this.place(pool, atlas, mId, mf.x, mf.y);
        s.rotation = Math.atan2(mf.dirY, mf.dirX) + QUARTER_TURN;
      }
    }
    pool.fitActors(this.root.scale.y);
    pool.end();
  }

  /**
   * Boss thermal flak warning / burn ring, centred on the SAME interpolated, pixel-snapped
   * boss anchor as the hull (the sim keeps `hazardOriginX/Y` synced to the boss), and drawn
   * on shaken `L5` so screen shake can never decouple the ring from the boss.
   */
  private drawThermalFlak(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas | null = this.atlas): void {
    const g = this.flakGraphics;
    clearGraphicsIfNonEmpty(g);
    clearGraphicsIfNonEmpty(this.searchlightGraphics);
    this.hazardWallPool.begin();
    const useSolidWallSprite = atlas !== null && atlas.has(SOLID_WALL_SLAB_ID);
    const boss = world.boss;
    const pulse = this.settings.reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((this.vfx.vfxTick * 2 * Math.PI) / 14);

    // 1. Boss point-blank thermal flak ring
    if (boss.active && (boss.hazardState === 'warning' || boss.hazardState === 'burning')) {
      const bossDef = boss.bossId !== null ? BOSSES[boss.bossId] : undefined;
      if (!bossDef || bossDef.pointBlankHazard !== null) {
        const warningRadiusPx = bossDef?.pointBlankHazard ? fx(bossDef.pointBlankHazard.warningRadiusFx) : FLAK_WARNING_RING_R;
        const burnRadiusPx = bossDef?.pointBlankHazard ? fx(bossDef.pointBlankHazard.burnRadiusFx) : FLAK_BURN_RING_R;
        const hx = interpBossCoord(boss.x, boss.vx, alpha) * RENDER_SCALE;
        const hy = interpBossCoord(boss.y, boss.vy, alpha) * RENDER_SCALE;
        if (boss.hazardState === 'warning') {
          const hot = !this.settings.reducedFlash && ((world.tick >> 2) & 1) === 0;
          g.circle(hx, hy, warningRadiusPx * RENDER_SCALE).stroke(
            gfxStroke(2 * RENDER_SCALE, hot ? RUNTIME_COLORS.flakWarningHi.color : RUNTIME_COLORS.flakWarning.color, 0.9),
          );
        } else {
          g.circle(hx, hy, burnRadiusPx * RENDER_SCALE).fill(gfxFill(RUNTIME_COLORS.flakBurn.color, 0.16));
          g.circle(hx, hy, burnRadiusPx * RENDER_SCALE).stroke(gfxStroke(2 * RENDER_SCALE, RUNTIME_COLORS.flakBurn.color, 0.85));
        }
      }
    }

    // 2. v0.4 Boss Hazard Renderers (`mortar_zone`, `slag_pool`, `cryo_zone`) on shaken L5 (under L6 bullets!)
    const reducedMotion = this.settings.screenShake !== 'full';
    this.slagFragments.draw(g, world.tick, reducedMotion);
    this.solidWallScratch.length = 0;
    for (const h of world.pools.hazards) {
      if (h.active && h.kind === 'solid_wall' && h.telegraphTicks <= 0) {
        this.solidWallScratch.push(h);
      }
    }
    for (const h of world.pools.hazards) {
      if (!h.active) continue;
      if (h.kind === 'mortar_zone' || h.kind === 'slag_pool') {
        drawDamageZone(g, h, pulse, reducedMotion);
      } else if (h.kind === 'cryo_zone') {
        const hx = Math.round(fx(h.x) * RENDER_SCALE);
        const hy = Math.round(fx(h.y) * RENDER_SCALE);
        const rPx = Math.max(8, fx(h.radiusFx)) * RENDER_SCALE;
        // Unified 1 px frost perimeter (no inner ring, no crossing arcs over the player)
        const steps = 48;
        const stepAng = TWO_PI / steps;
        const hazards = world.pools.hazards;
        const hIdx = hazards.indexOf(h);
        if (h.telegraphTicks > 0) {
          const teleAlpha = 0.42 + 0.14 * pulse;
          for (let i = 0; i < steps; i += 2) {
            const a0 = i * stepAng;
            const a1 = (i + 1) * stepAng;
            const am = a0 + stepAng * 0.5;
            const mx = hx + Math.cos(am) * rPx;
            const my = hy + Math.sin(am) * rPx;
            let covered = false;
            for (let j = 0; j < hazards.length; j++) {
              const o = hazards[j]!;
              if (!o.active || o.kind !== 'cryo_zone' || o === h) continue;
              if (o.telegraphTicks > 0 && j > hIdx) continue;
              const ox = Math.round(fx(o.x) * RENDER_SCALE);
              const oy = Math.round(fx(o.y) * RENDER_SCALE);
              const or = Math.max(8, fx(o.radiusFx)) * RENDER_SCALE - 0.5;
              const dx = mx - ox;
              const dy = my - oy;
              if (dx * dx + dy * dy < or * or) {
                covered = true;
                break;
              }
            }
            if (covered) continue;
            g.moveTo(hx + Math.cos(a0) * rPx, hy + Math.sin(a0) * rPx)
              .lineTo(hx + Math.cos(a1) * rPx, hy + Math.sin(a1) * rPx);
          }
          g.stroke(gfxStroke(RENDER_SCALE, RUNTIME_COLORS.cryoRing.color, teleAlpha));
        } else {
          const fade = Math.min(1, h.remainingTicks / Math.max(1, Math.min(24, h.maxTicks)));
          g.circle(hx, hy, rPx).fill(gfxFill(RUNTIME_COLORS.cryoFill.color, 0.08 * fade));
          for (let i = 0; i < steps; i++) {
            const a0 = i * stepAng;
            const a1 = (i + 1) * stepAng;
            const am = a0 + stepAng * 0.5;
            const mx = hx + Math.cos(am) * rPx;
            const my = hy + Math.sin(am) * rPx;
            let covered = false;
            for (let j = 0; j < hazards.length; j++) {
              const o = hazards[j]!;
              if (!o.active || o.kind !== 'cryo_zone' || o.telegraphTicks > 0 || o === h) continue;
              const ox = Math.round(fx(o.x) * RENDER_SCALE);
              const oy = Math.round(fx(o.y) * RENDER_SCALE);
              const or = Math.max(8, fx(o.radiusFx)) * RENDER_SCALE;
              const dx = mx - ox;
              const dy = my - oy;
              const d2 = dx * dx + dy * dy;
              const rLim = or - (j < hIdx ? -0.5 : 0.5);
              if (d2 < rLim * rLim) {
                covered = true;
                break;
              }
            }
            if (covered) continue;
            g.moveTo(hx + Math.cos(a0) * rPx, hy + Math.sin(a0) * rPx)
              .lineTo(hx + Math.cos(a1) * rPx, hy + Math.sin(a1) * rPx);
          }
          g.stroke(gfxStroke(RENDER_SCALE, RUNTIME_COLORS.cryoRing.color, 0.62 * fade));
        }
      } else if (h.kind === 'searchlight_cone') {
        let lockTicks = 30;
        if (h.ownerUid >= 0) {
          for (const en of world.pools.enemies) {
            if (en.active && en.uid === h.ownerUid) {
              const def = en.enemyId ? CONTENT_REGISTRY.enemies[en.enemyId] : undefined;
              if (def?.searchlight) lockTicks = Math.max(1, def.searchlight.lockTicks);
              break;
            }
          }
        }
        let lockProgressBps = 0;
        const spotTicksArr = world.stageMech.searchlightSpotTicks;
        for (const p of world.players) {
          if (!isDrawnPilot(p) || !isPointInsideSearchlightCone(h, p.x, p.y)) continue;
          const spotTicks = spotTicksArr[p.pilot] ?? 0;
          if (spotTicks > 0) {
            const bps = Math.min(10_000, Math.round((spotTicks / lockTicks) * 10_000));
            if (bps > lockProgressBps) lockProgressBps = bps;
          }
        }
        drawSearchlightCone(
          this.searchlightGraphics,
          h,
          world.tick,
          this.settings.reducedFlash,
          lockProgressBps,
          this.solidWallScratch,
        );
      } else if (isV8StageHazardKind(h.kind)) {
        drawStageHazard(g, h, world.tick, pulse, reducedMotion, this.settings.reducedFlash, useSolidWallSprite);
      }
    }

    // 2a. S9 Sliding Blast-Walls (`solid_wall`): composite NB3 shadow + slab sprites cleanly over L5_flak rails (strictly below L6_EnemyBullets).
    if (useSolidWallSprite && atlas && this.solidWallScratch.length > 0) {
      const slabEntry = atlas.entry(SOLID_WALL_SLAB_ID);
      const hasWallShadow = atlas.has(SOLID_WALL_SHADOW_ID);
      const shadowEntry = hasWallShadow ? atlas.entry(SOLID_WALL_SHADOW_ID) : slabEntry;
      const shadowTex = hasWallShadow
        ? (this.shadowTexture(SOLID_WALL_SHADOW_ID) ?? shadowEntry.texture)
        : this.shadowTexture(SOLID_WALL_SLAB_ID);
      if (shadowTex) {
        const shW = Math.max(1, shadowEntry.width);
        const shH = Math.max(1, shadowEntry.height);
        for (let i = 0; i < this.solidWallScratch.length; i++) {
          const rect = resolveSolidWallRectPx(this.solidWallScratch[i]!);
          const sh = this.hazardWallPool.next(shadowTex);
          sh.anchor.set(shadowEntry.anchorX, shadowEntry.anchorY);
          sh.scale.set(rect.widthPx / shW, rect.heightPx / shH);
          sh.position.set(
            rect.cx + SOLID_WALL_SHADOW_OFFSET_X * RENDER_SCALE,
            rect.cy + SOLID_WALL_SHADOW_OFFSET_Y * RENDER_SCALE,
          );
          sh.tint = 0x000000;
          sh.alpha = AIR_SHADOW_ALPHA * 0.85;
        }
      }
      const slabW = Math.max(1, slabEntry.width);
      const slabH = Math.max(1, slabEntry.height);
      for (let i = 0; i < this.solidWallScratch.length; i++) {
        const rect = resolveSolidWallRectPx(this.solidWallScratch[i]!);
        const slab = this.hazardWallPool.next(slabEntry.texture);
        slab.anchor.set(slabEntry.anchorX, slabEntry.anchorY);
        slab.scale.set(rect.widthPx / slabW, rect.heightPx / slabH);
        slab.position.set(rect.cx, rect.cy);
      }
    }
    this.hazardWallPool.end();

    // 2b. Core V2 Shield Relay links (thin cyan/gold energy tether from projector `shieldedByUid` to shielded ally + hex aura)
    const enemiesForShield = world.pools.enemies;
    const scrollSpeedFx = world.timeline.scrollSpeedFx;
    for (let i = 0; i < enemiesForShield.length; i++) {
      const en = enemiesForShield[i]!;
      if (!en.active || en.hpSub <= 0) continue;
      const projUid = (en as Readonly<EnemySlot> & V8EnemyPartRead).shieldedByUid;
      if (projUid === undefined || projUid < 0) continue;
      const tMotion = this.enemyMotion.sample(en, world.tick);
      const tx = interpEnemyX(en, alpha, tMotion);
      const ty = interpEnemyY(en, scrollSpeedFx, alpha, tMotion);
      let proj: Readonly<EnemySlot> | null = null;
      for (let j = 0; j < enemiesForShield.length; j++) {
        const cand = enemiesForShield[j]!;
        if (cand.active && cand.hpSub > 0 && cand.uid === projUid) {
          proj = cand;
          break;
        }
      }
      if (proj) {
        const pMotion = this.enemyMotion.sample(proj, world.tick);
        const px = interpEnemyX(proj, alpha, pMotion);
        const py = interpEnemyY(proj, scrollSpeedFx, alpha, pMotion);
        drawShieldRelayLink(g, px, py, tx, ty, fx(en.radiusFx) || 10, this.vfx.vfxTick, this.settings.reducedFlash, true);
      } else {
        drawShieldRelayLink(g, tx, ty, tx, ty, fx(en.radiusFx) || 10, this.vfx.vfxTick, this.settings.reducedFlash, false);
      }
    }

    // 3. S4 Twin-Hull Leviathan live dual-core Energy Tether glow (L5 aura under L6b_EnemyBeams)
    // Strictly gated on an active dual-source tether bullet (dark during safe cooldown; dim vs bright for telegraph vs active!).
    if (boss.active) {
      let tetherBullet: Readonly<EnemyBulletSlot> | null = null;
      for (const b of world.pools.enemyBullets) {
        if (b.active && b.secondarySourceEnemyUid >= 0) {
          tetherBullet = b;
          break;
        }
      }
      if (tetherBullet !== null) {
        let c0: Readonly<EnemySlot> | null = null;
        let c1: Readonly<EnemySlot> | null = null;
        for (const en of world.pools.enemies) {
          if (!en.active || en.hpSub <= 0) continue;
          if (en.uid === tetherBullet.sourceEnemyUid) c0 = en;
          else if (en.uid === tetherBullet.secondarySourceEnemyUid) c1 = en;
        }
        if (c0 && c1) {
          const isTelegraph = tetherBullet.telegraphTicks > 0;
          const x0 = Math.round(fx(c0.x) * RENDER_SCALE);
          const y0 = Math.round(fx(c0.y) * RENDER_SCALE);
          const x1 = Math.round(fx(c1.x) * RENDER_SCALE);
          const y1 = Math.round(fx(c1.y) * RENDER_SCALE);
          g.moveTo(x0, y0).lineTo(x1, y1).stroke(
            gfxStrokeRound(
              (isTelegraph ? 2.5 + pulse : 5 + 2 * pulse) * RENDER_SCALE,
              RUNTIME_COLORS.tetherOuter.color,
              isTelegraph ? 0.14 + 0.1 * pulse : 0.28 + 0.18 * pulse,
            ),
          );
          g.moveTo(x0, y0).lineTo(x1, y1).stroke(
            gfxStrokeRound(
              (isTelegraph ? 1 : 1.5) * RENDER_SCALE,
              RUNTIME_COLORS.tetherCore.color,
              isTelegraph ? 0.35 + 0.15 * pulse : 0.65 + 0.25 * pulse,
            ),
          );
          const tetherNodeR = (isTelegraph ? 3.5 + pulse : 6 + 2 * pulse) * RENDER_SCALE;
          g.circle(x0, y0, tetherNodeR)
            .circle(x1, y1, tetherNodeR)
            .fill(gfxFill(RUNTIME_COLORS.tetherOuter.color, isTelegraph ? 0.18 : 0.32));
        }
      }
    }
  }

  /** Nearest drawn pilot to `(x, y)` → `aimX/aimY` scratch (no allocation). */
  private nearestPlayer(world: Readonly<WorldState>, x: number, y: number): boolean {
    let found = false;
    let bestD = Infinity;
    for (const p of world.players) {
      if (!isDrawnPilot(p)) continue;
      const px = fx(p.x);
      const py = fx(p.y);
      const d = (px - x) ** 2 + (py - y) ** 2;
      if (d < bestD) {
        bestD = d;
        this.aimX = px;
        this.aimY = py;
        found = true;
      }
    }
    return found;
  }

  /**
   * Build the cached procedural 2× concrete hangar blast wall overpass ONCE (`432×96` native 2× px,
   * spanning logical `x = 27..243`, `y = 312..360`). Uses Palette-Law-audited concrete stops and
   * leaves 100% transparent vertical grille slots between dark iron bars so the red player fighter
   * glints through as it taxis out onto the open runway! Zero extra texture VRAM (< 0.1 MB).
   */
  private ensureTakeoffOverpassGraphics(): void {
    if (this.takeoffOverpassBuilt) return;
    this.takeoffOverpassBuilt = true;
    const g = this.takeoffOverpassGraphics;
    g.clear();

    const SEAM = 0x1b1e20;
    const DARK = 0x282c2e;
    const MID = 0x353a3c;
    const LIGHT = 0x454b4d;
    const BEVEL = 0x585f61;
    const SHADOW = 0x10181b;
    const W = TAKEOFF_OVERPASS_W * RENDER_SCALE; // 432 native 2× px
    const BAY_W = 12 * RENDER_SCALE; // 24 native 2× px (18 exact bays across 432 px)

    // 1. Upper cornice rail (logical y = 312..328 -> local 2× y = 0..31)
    g.rect(0, 0, W, 32).fill(MID);
    g.rect(0, 0, W, 2).fill(SEAM);
    g.rect(0, 2, W, 2).fill(BEVEL);

    // Ribbed concrete parapet with vertical buttress ribs every 12 logical px (24 native 2× px)
    for (let bx = 0; bx < W; bx += BAY_W) {
      // Recessed fluted concrete bay between buttress ribs
      g.rect(bx + 6, 4, BAY_W - 6, 2).fill(SEAM);
      g.rect(bx + 6, 6, BAY_W - 6, 16).fill(DARK);
      g.rect(bx + 6, 22, BAY_W - 6, 2).fill(LIGHT);
      // Raised vertical buttress rib with crisp NW highlight & SE shadow
      g.rect(bx, 4, 1, 20).fill(SEAM);
      g.rect(bx + 1, 4, 2, 20).fill(BEVEL);
      g.rect(bx + 3, 4, 2, 20).fill(LIGHT);
      g.rect(bx + 5, 4, 1, 20).fill(DARK);
    }
    g.rect(W - 2, 4, 2, 20).fill(SEAM);

    // Projecting horizontal concrete cornice ledge (y = 24..31)
    g.rect(0, 24, W, 2).fill(BEVEL);
    g.rect(0, 26, W, 3).fill(LIGHT);
    g.rect(0, 29, W, 2).fill(DARK);
    g.rect(0, 31, W, 1).fill(SEAM);

    // 2. Lower grille bay (logical y = 328..350 -> local 2× y = 32..75):
    //    solid concrete pillars framing TRANSPARENT vertical rectangular steel grille slots!
    for (let bx = 0; bx < W; bx += BAY_W) {
      // Solid concrete support pillar (10 native 2× px wide)
      g.rect(bx, 32, 1, 44).fill(SEAM);
      g.rect(bx + 1, 32, 2, 44).fill(BEVEL);
      g.rect(bx + 3, 32, 4, 44).fill(LIGHT);
      g.rect(bx + 7, 32, 2, 44).fill(MID);
      g.rect(bx + 9, 32, 1, 44).fill(DARK);
      g.rect(bx + 1, 32, 8, 2).fill(DARK);
      g.rect(bx + 1, 74, 8, 2).fill(SEAM);

      // Transparent grille opening (bx + 10 .. bx + 24): NO background fill so fighter glints through!
      g.rect(bx + 10, 32, BAY_W - 10, 3).fill({ color: SHADOW, alpha: 0.7 });
      // Three thin dark vertical iron bars leaving four crisp transparent vertical slots per bay
      for (const barOff of [12, 16, 20]) {
        g.rect(bx + barOff, 32, 1, 44).fill(DARK);
        g.rect(bx + barOff + 1, 32, 1, 44).fill(SEAM);
      }
      // Subtle horizontal iron tie-bar across mid-bay
      g.rect(bx + 10, 52, BAY_W - 10, 2).fill(SEAM);
    }
    g.rect(W - 2, 32, 2, 44).fill(SEAM);

    // 3. Lower dark ribbed concrete hangar mouth apron (logical y = 350..360 -> local 2× y = 76..95)
    g.rect(0, 76, W, 2).fill(SEAM);
    g.rect(0, 78, W, 2).fill(MID);
    g.rect(0, 80, W, 2).fill(DARK);
    g.rect(0, 82, W, 14).fill(DARK);
    for (let bx = 0; bx < W; bx += BAY_W) {
      g.rect(bx, 82, 1, 14).fill(SEAM);
      g.rect(bx + 1, 82, 1, 14).fill(LIGHT);
      g.rect(bx + 2, 82, 4, 14).fill(MID);
      g.rect(bx + 6, 82, BAY_W - 6, 2).fill(SHADOW);
      g.rect(bx + 6, 84, BAY_W - 6, 12).fill(SEAM);
    }
    g.rect(W - 2, 82, 2, 14).fill(SEAM);
  }

  // L3d players ──────────────────────────────────────────────────────
  private drawPlayers(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const pool = this.playerPool;
    pool.begin();
    clearGraphicsIfNonEmpty(this.podLinkGraphics);
    this.shipDrawn[0] = false;
    this.shipDrawn[1] = false;
    const propFrame = (this.vfx.vfxTick >> 1) % 3;
    const dancePoses = this.pilotPoses(world, alpha);
    const takeoffIntro = resolveSectorDef(CONTENT_REGISTRY, world.timeline.sectorId).takeoffIntro;
    const totalScrollPx =
      this.hasScrollSample && world.tick === this.lastScrollTick
        ? this.prevActualScrollPx + (this.currActualScrollPx - this.prevActualScrollPx) * alpha
        : interpScrollPx(world.timeline, alpha);
    const localScrollPx = totalScrollPx - fx(world.timeline.sectorStartScrollPxFx);
    const takeoff = computeTakeoffVisualState(world.timeline, takeoffIntro, localScrollPx);
    if (takeoff.overpassVisible) {
      this.ensureTakeoffOverpassGraphics();
      this.takeoffOverpassGraphics.visible = true;
      this.takeoffOverpassGraphics.position.set(
        TAKEOFF_OVERPASS_X * RENDER_SCALE,
        Math.round(takeoff.overpassY * RENDER_SCALE),
      );
    } else {
      this.takeoffOverpassGraphics.visible = false;
    }

    for (const p of world.players) {
      if (!isDrawnPilot(p)) continue;
      const pose = dancePoses[p.pilot]!;
      if (pose.overrideActive && !pose.visible) continue;
      const x = pose.overrideActive ? pose.x : fx(p.prevX + (p.x - p.prevX) * alpha);
      const y = pose.overrideActive ? pose.y : fx(p.prevY + (p.y - p.prevY) * alpha);
      const firstSprite = pool.count;
      const firstShadow = this.airShadowPool.count;
      this.shipX[p.pilot] = x;
      this.shipY[p.pilot] = y;
      this.shipDrawn[p.pilot] = true;
      const bank5: BankIdx = pose.overrideActive ? pose.bankIdx : this.vfx.living.pilotBankIndex(p.pilot);
      const weaponId = p.weaponId;
      // Both liveries share the same attach points on their respective bank frames.
      const id: SpriteId = planeSpriteId(weaponId, p.pilot, bank5);
      const rig = this.v8Pack?.aliases.has(id) ? v8PlaneRig(weaponId) : undefined;
      const propRig = rig && 'props' in rig ? rig : undefined;
      const socketScale = propRig?.socketScale ?? 1;
      const inTakeoff = !pose.overrideActive && takeoff.inTakeoff;
      const unitScale = inTakeoff ? takeoff.playerScale : 1;
      const nose = rig && 'banks' in rig ? rig.banks[bank5].nose : undefined;
      const muzzle = this.jetMuzzles[p.pilot]!;
      muzzle.active = !!nose;
      if (nose) {
        muzzle.x = x + nose[0] * pose.scaleX * unitScale;
        muzzle.y = y + (weaponId === 'wpn_seeker' ? -WASP_MUZZLE_DY : nose[1]) * unitScale;
      }
      const isInvuln = !pose.overrideActive && !inTakeoff && p.iFrames > 0;
      const dim = isInvuln && (this.settings.reducedFlash || ((world.tick >> 2) & 1) === 1);
      const unitAlpha = dim ? 0.65 : 1;

      // Point-Defense Drone escort pod (`sys_tac_point_defense`, 0,+16): glows while the drone is armed
      const wingmanLayouts = resolvePilotWingmanPods(p);
      if (wingmanLayouts.length > 0) {
        const focusActive = p.droneCooldownTicks <= 0;
        const focusPulse = focusActive
          ? this.settings.reducedFlash
            ? 0.5
            : 0.5 + 0.5 * Math.sin((this.vfx.vfxTick * 2 * Math.PI) / 14)
          : 0;
        for (let lIdx = 0; lIdx < wingmanLayouts.length; lIdx++) {
          const wingmanLayout = wingmanLayouts[lIdx]!;
          const pod = wingmanLayout.spriteId;
          for (let wIdx = 0; wIdx < wingmanLayout.offsets.length; wIdx++) {
            const [ox, oy] = wingmanLayout.offsets[wIdx]!;
            const bob = Math.round(Math.sin(((world.tick + p.pilot * 20 + (lIdx * 2 + wIdx) * 15) * 2 * Math.PI) / 60));
            const pxPod = x + ox * unitScale;
            const pyPod = y + (oy + bob) * unitScale;
            if (focusActive) {
              const glowSil = this.flashTexture(pod);
              if (glowSil) {
                const gPod = pool.next(glowSil);
                const podSc = (RENDER_SCALE / this.spritePixelScale(pod)) * 1.18 * unitScale;
                gPod.anchor.set(0.5, 0.5);
                gPod.scale.set(podSc, podSc);
                gPod.position.set(Math.round(pxPod * RENDER_SCALE), Math.round(pyPod * RENDER_SCALE));
                gPod.tint = RUNTIME_COLORS.droneFocusGlow.color;
                gPod.blendMode = 'add';
                gPod.alpha = (0.24 + 0.18 * focusPulse) * unitAlpha;
              }
            }
            const d = this.place(pool, atlas, pod, pxPod, pyPod);
            if (unitScale !== 1) d.scale.set(d.scale.x * unitScale, d.scale.y * unitScale);
            if (unitAlpha < 1) d.alpha = unitAlpha;
            this.placeShadow(
              this.airShadowPool,
              pod,
              d,
              inTakeoff ? takeoff.shadowOffsetX : AIR_SHADOW_OFFSET_X,
              inTakeoff ? takeoff.shadowOffsetY : AIR_SHADOW_OFFSET_Y,
              unitAlpha * pose.shadowAlpha,
            );
          }
        }
      }

      // Jet afterburners render beneath the fuselage nozzle before the hull (boosted on Victory Squat/Mach Climb, warmed up during Takeoff!)
      const prop = PLANE_PROPULSION[weaponId];
      // Afterburner dash (`sys_active_afterburner`): every nozzle flares hot for the dash window
      const abScale = !pose.overrideActive && p.dashTicksRemaining > 0 ? Math.max(1.6, pose.afterburnerScale) : pose.afterburnerScale;
      const v7Jet = nose ? V7_JET_EXHAUST[weaponId] : undefined;
      if ((prop.kind === 'jet' || abScale > 1.2) && !v7Jet) {
        const jetId: SpriteId = V8_AFTERBURNER_IDS[propFrame]!;
        const jetEntry = this.safeAtlasEntry(atlas, jetId);
        if (!jetEntry) continue;
        const offsets = prop.kind === 'jet' ? prop.offsets : PROP_TAIL_JET_OFFSETS[weaponId];
        const jetTakeoffScaleX = inTakeoff ? 0.65 + 0.35 * takeoff.climbT : 1;
        const jetTakeoffScaleY = inTakeoff ? takeoff.afterburnerScale : 1;
        const jetTakeoffAlpha = inTakeoff ? takeoff.afterburnerAlpha : 1;
        for (const [ox, oy] of offsets) {
          const sx = ox === 0 ? 0 : ox * bankSideScale(ox < 0 ? -1 : 1, bank5);
          const jet = this.place(pool, atlas, jetId, x + sx * unitScale, y + oy * unitScale);
          if (abScale !== 1 || inTakeoff) {
            jet.scale.set(
              jet.scale.x * Math.min(1.5, abScale) * jetTakeoffScaleX,
              jet.scale.y * abScale * jetTakeoffScaleY,
            );
          }
          jet.alpha = 0.96 * unitAlpha * jetTakeoffAlpha;
          if (jetEntry.emissiveTexture) {
            const jetGlow = pool.next(jetEntry.emissiveTexture);
            jetGlow.anchor.copyFrom(jet.anchor);
            jetGlow.position.copyFrom(jet.position);
            jetGlow.scale.copyFrom(jet.scale);
            jetGlow.blendMode = 'add';
            jetGlow.alpha = (this.settings.reducedFlash ? 0.32 : 0.72) * unitAlpha * jetTakeoffAlpha;
          }
        }
      }

      // p1 (v7-planes-jets): the jets' 1× hulls (pack `replaces`) get their own afterburner flicker
      // at the nozzles of the bank frame drawn; drawn before the hull so the plume starts under the nozzle. The v0.7
      // plume above sits inside the larger hull and stays hidden.
      if (v7Jet && atlas.has(`${v7Jet.base}0`)) {
        const exId = v7JetExhaustFrame(v7Jet, this.vfx.vfxTick, p.pilot) as SpriteId;
        const exScaleY = (inTakeoff ? takeoff.afterburnerScale : 1) * abScale;
        const exAlpha = (inTakeoff ? takeoff.afterburnerAlpha : 1) * unitAlpha;
        for (const [ox, oy] of v7Jet.nozzles[bank5]) {
          const ex = this.place(pool, atlas, exId, x + ox * pose.scaleX * unitScale, y + oy * unitScale);
          ex.scale.set(ex.scale.x * unitScale, ex.scale.y * unitScale * exScaleY);
          ex.alpha = exAlpha;
        }
      }
      // end p1
      // 5-angle banked v0.8 1× player hull + Core Silhouette air shadow
      const drawId: SpriteId = atlas.has(id) ? id : atlas.has('plane_flamer_p1_b0') ? 'plane_flamer_p1_b0' : 'drone_flank';
      // A steady mint contour hugs the banked hull. Keep shields, Focus and true-scale core on L7.
      const rim = isInvuln ? this.flashTexture(drawId) : null;
      if (rim) {
        const e = atlas.entry(drawId);
        const scale = RENDER_SCALE / this.spritePixelScale(drawId);
        for (const [dx, dy] of PILOT_RIM_OFFSETS) {
          const center = dx === 0 && dy === 0;
          if (center && !dim) continue;
          const edge = pool.next(rim);
          edge.anchor.set(e.anchorX, e.anchorY);
          edge.scale.set(scale, scale);
          edge.position.set(Math.round((x + dx) * RENDER_SCALE), Math.round((y + dy) * RENDER_SCALE));
          edge.tint = center ? HUD.pipOutline : RUNTIME_COLORS.wingPip.color;
          edge.alpha = 0.78;
        }
      }
      const s = this.place(pool, atlas, drawId, x, y);
      s.scale.set(s.scale.x * pose.scaleX * unitScale, s.scale.y * unitScale);
      if (unitAlpha < 1) s.alpha = unitAlpha;
      const shTex = this.shadowTexture(drawId);
      if (shTex && pose.shadowAlpha > 0.01) {
        const sh = this.airShadowPool.next(shTex);
        const shadowDx = inTakeoff ? takeoff.shadowOffsetX : AIR_SHADOW_OFFSET_X * pose.shadowScale;
        const shadowDy = inTakeoff ? takeoff.shadowOffsetY : AIR_SHADOW_OFFSET_Y * pose.shadowScale;
        sh.anchor.copyFrom(s.anchor);
        sh.position.set(
          s.position.x + Math.round(shadowDx * RENDER_SCALE),
          s.position.y + Math.round(shadowDy * RENDER_SCALE),
        );
        sh.rotation = s.rotation;
        sh.scale.set(s.scale.x * pose.shadowScale, s.scale.y * pose.shadowScale);
        sh.tint = 0x000000;
        sh.alpha = AIR_SHADOW_ALPHA * unitAlpha * pose.shadowAlpha;
      }

      // Socketed wing weapon pods at Lv 2..6 (foreshortened cleanly with roll angle & takeoff scale).
      // VX-5 Volt Wasp (`wpn_seeker`) deploys 1..4 active trailing Wing-Pods after hull fitActors so each pod
      // fits around its own world Y under slim portrait scaling.
      const podId = weaponId === 'wpn_seeker' ? null : wingPodSpriteId(p.weaponLevel);
      if (podId !== null) {
        const sockets = PLANE_WING_POD_SOCKETS[weaponId];
        for (const [ox, oy] of sockets) {
          const sx = ox * socketScale * bankSideScale(ox < 0 ? -1 : 1, bank5) * pose.scaleX * unitScale;
          const pod = this.place(pool, atlas, podId, x + sx, y + oy * unitScale);
          pod.scale.set(pod.scale.x * pose.scaleX * unitScale, pod.scale.y * unitScale);
          if (unitAlpha < 1) pod.alpha = unitAlpha;
        }
      }

      // Propeller discs render over the nose / nacelle spinners (foreshortened horizontally on banks)
      const rigPropId = propRig ? `${propRig.propBase}${(this.vfx.vfxTick >> 1) % propRig.propFrames}` : null;
      if (prop.kind === 'prop' && propRig && rigPropId && atlas.has(rigPropId)) {
        const discScaleX = (bankSideScale(-1, bank5) + bankSideScale(1, bank5)) * 0.5;
        for (const [ox, oy] of propRig.props[bank5]) {
          const disc = this.place(pool, atlas, rigPropId, x + ox * pose.scaleX * unitScale, y + oy * unitScale);
          disc.scale.set(disc.scale.x * discScaleX * pose.scaleX * unitScale, disc.scale.y * unitScale);
          if (unitAlpha < 1) disc.alpha = unitAlpha;
        }
      }

      const jetTips = rig && 'banks' in rig ? v8JetAttachments(weaponId, bank5) : undefined;
      this.drawWingtipPips(
        pool,
        p.weaponLevel,
        bank5,
        weaponId,
        s.position.x,
        s.position.y,
        unitAlpha,
        pose.scaleX * unitScale * (propRig?.pipScale ?? socketScale), // p2
        unitScale,
        jetTips,
      );

      // S5 Cryo-zone pale frost rim on chilled pilots (`p.chillTicks > 0`)
      if (p.chillTicks > 0) {
        const frostSil = this.flashTexture(drawId);
        if (frostSil) {
          const fr = pool.next(frostSil);
          const frostPulse = this.settings.reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((this.vfx.vfxTick * 2 * Math.PI) / 18);
          fr.anchor.copyFrom(s.anchor);
          fr.position.copyFrom(s.position);
          fr.scale.set(s.scale.x * 1.08, s.scale.y * 1.08);
          fr.tint = RUNTIME_COLORS.cryoFrost.color;
          fr.alpha = (0.24 + 0.16 * frostPulse) * unitAlpha;
        }
      }

      // Level-up white silhouette flash (6 ticks, reduced-flash aware).
      const fa = this.vfx.pilotFlashAlpha(p.pilot);
      if (fa > 0) {
        const t = this.flashTexture(drawId);
        if (t) {
          const f = pool.next(t);
          f.anchor.copyFrom(s.anchor);
          f.position.copyFrom(s.position);
          f.scale.copyFrom(s.scale);
          f.alpha = fa;
        }
      }
      pool.fitActors(this.root.scale.y, firstSprite, y * RENDER_SCALE);
      this.airShadowPool.fitActors(this.root.scale.y, firstShadow, y * RENDER_SCALE);

      // Roster v2 VX-5 Volt Wasp: 1..4 active trailing Wing-Pods (`min(weaponLevel, 4)`) on L3d_Players.
      // Rendered outside the hull fitActors pass so each pod, muzzle flash and shadow fits around its own world Y.
      if (weaponId === 'wpn_seeker' && p.status === 'Alive' && !pose.overrideActive && !inTakeoff && atlas.has(V8_WASP_POD_IDS[0])) {
        const podCount = Math.min(4, Math.max(1, p.weaponLevel));
        const podSpriteId = V8_WASP_POD_IDS[(this.vfx.vfxTick >> 2) & 3]!;
        const podMuzzle = this.vfx.muzzles[p.pilot];
        const podMuzzleId = podMuzzle.active && podMuzzle.kind === 'seeker' ? V8_WASP_POD_MUZZLE_IDS[(this.vfx.vfxTick >> 1) % 3]! : null;
        const pi = p.pilot;
        const prevXArr = this.podPrevX[pi];
        const prevYArr = this.podPrevY[pi];
        const currXArr = this.podCurrX[pi];
        const currYArr = this.podCurrY[pi];
        const interpX = this.podInterpX;
        const interpY = this.podInterpY;
        const tickAdvanced = this.podInterpTick[pi] !== world.tick;
        const consecutiveTick = this.podInterpTick[pi] === world.tick - 1;
        const hullDx = x - fx(p.x);
        const hullDy = y - fx(p.y);
        for (let k = 0; k < podCount; k++) {
          const rawX = p.podPosX[k] ?? 0;
          const rawY = p.podPosY[k] ?? 0;
          const isFallback = rawX === 0 && rawY === 0;
          const curX = isFallback ? x : fx(rawX);
          const curY = isFallback ? y + (k + 1) * 12 : fx(rawY);
          if (tickAdvanced) {
            if (consecutiveTick) {
              prevXArr[k] = currXArr[k]!;
              prevYArr[k] = currYArr[k]!;
            } else {
              prevXArr[k] = curX;
              prevYArr[k] = curY;
            }
            currXArr[k] = curX;
            currYArr[k] = curY;
          }
          if (isFallback) {
            interpX[k] = curX;
            interpY[k] = curY;
          } else if (p.focused) {
            // Focus Lock holds pod offsets rigid to the hull: carry hull interpolation offset directly.
            interpX[k] = Math.max(4, Math.min(266, curX + hullDx));
            interpY[k] = curY + hullDy;
          } else {
            const pxPrev = prevXArr[k]!;
            const pyPrev = prevYArr[k]!;
            const jumpSq = (curX - pxPrev) * (curX - pxPrev) + (curY - pyPrev) * (curY - pyPrev);
            if (jumpSq > 48 * 48) {
              interpX[k] = curX;
              interpY[k] = curY;
            } else {
              interpX[k] = pxPrev + (curX - pxPrev) * alpha;
              interpY[k] = pyPrev + (curY - pyPrev) * alpha;
            }
          }
        }
        if (tickAdvanced) this.podInterpTick[pi] = world.tick;

        const gLinks = this.podLinkGraphics;
        const invSy = 1 / this.root.scale.y;
        let prevLinkX = x;
        let prevLinkY = y;
        // Pass 1: batch translucent pod-trail links (`ship -> pod 0 -> ...`)
        for (let k = 0; k < podCount; k++) {
          const podX = interpX[k]!;
          const podY = interpY[k]!;
          gLinks
            .moveTo(prevLinkX * RENDER_SCALE, prevLinkY * RENDER_SCALE)
            .lineTo(podX * RENDER_SCALE, podY * RENDER_SCALE);
          prevLinkX = podX;
          prevLinkY = podY;
        }
        POD_LINK_STROKE.color = p.focused ? RUNTIME_COLORS.sparkSeekerHot.color : RUNTIME_COLORS.sparkSeeker.color;
        POD_LINK_STROKE.alpha = (p.focused ? 0.36 : 0.2) * unitAlpha;
        gLinks.stroke(POD_LINK_STROKE);
        // Pass 2: batch Focus Lock chevrons rotated by aimRad (Slim Y-compensated) + bottom-edge pip when podY > 356
        let drewChevrons = false;
        if (p.focused) {
          const cr = 7 * RENDER_SCALE;
          for (let k = 0; k < podCount; k++) {
            const podX = interpX[k]!;
            const podY = interpY[k]!;
            const aimRad = ((p.podAimAng[k] ?? 768) / 1024) * TWO_PI + QUARTER_TURN;
            const fxDir = Math.sin(aimRad);
            const fyDir = -Math.cos(aimRad);
            const rxDir = Math.cos(aimRad);
            const ryDir = Math.sin(aimRad);
            const cx = podX * RENDER_SCALE;
            const cy = podY * RENDER_SCALE;
            const lx = cx + (-rxDir * cr + fxDir * cr * 0.35);
            const ly = cy + (-ryDir * cr + fyDir * cr * 0.35) * invSy;
            const tx = cx + fxDir * cr;
            const ty = cy + fyDir * cr * invSy;
            const rxp = cx + (rxDir * cr + fxDir * cr * 0.35);
            const ryp = cy + (ryDir * cr + fyDir * cr * 0.35) * invSy;
            gLinks.moveTo(lx, ly).lineTo(tx, ty).lineTo(rxp, ryp);
            drewChevrons = true;
          }
        }
        for (let k = 0; k < podCount; k++) {
          const podY = interpY[k]!;
          if (podY <= 356) continue;
          const pipX = Math.max(6, Math.min(264, interpX[k]!)) * RENDER_SCALE;
          const pipY = 357 * RENDER_SCALE;
          const pipW = 3 * RENDER_SCALE;
          const pipH = 3 * RENDER_SCALE * invSy;
          gLinks
            .moveTo(pipX - pipW, pipY)
            .lineTo(pipX, pipY - pipH)
            .lineTo(pipX + pipW, pipY);
          drewChevrons = true;
        }
        if (drewChevrons) {
          POD_CHEVRON_STROKE.color = p.focused ? RUNTIME_COLORS.sparkSeekerHot.color : RUNTIME_COLORS.sparkSeeker.color;
          POD_CHEVRON_STROKE.alpha = 0.68 * unitAlpha;
          gLinks.stroke(POD_CHEVRON_STROKE);
        }
        // Pass 3: place each pod, shadow and muzzle flash fitted around the pod's own world Y
        for (let k = 0; k < podCount; k++) {
          const podX = interpX[k]!;
          const podY = interpY[k]!;
          const aimRad = ((p.podAimAng[k] ?? 768) / 1024) * TWO_PI + QUARTER_TURN;
          const podFirstSprite = pool.count;
          const podFirstShadow = this.airShadowPool.count;
          const podSp = this.place(pool, atlas, podSpriteId, podX, podY);
          podSp.rotation = aimRad;
          if (unitAlpha < 1) podSp.alpha = unitAlpha;
          this.placeShadow(
            this.airShadowPool,
            podSpriteId,
            podSp,
            AIR_SHADOW_OFFSET_X,
            AIR_SHADOW_OFFSET_Y,
            unitAlpha * pose.shadowAlpha,
          );
          if (podMuzzleId !== null && atlas.has(podMuzzleId)) {
            const mx = podX + Math.sin(aimRad) * 5;
            const my = podY - Math.cos(aimRad) * 5;
            const mp = this.place(pool, atlas, podMuzzleId, mx, my);
            mp.rotation = aimRad;
            mp.alpha = 0.9 * unitAlpha;
          }
          const podAnchorY = podY * RENDER_SCALE;
          pool.fitActors(this.root.scale.y, podFirstSprite, podAnchorY);
          this.airShadowPool.fitActors(this.root.scale.y, podFirstShadow, podAnchorY);
        }
      } else {
        this.podInterpTick[p.pilot] = -1;
      }
    }
    pool.end();
  }

  /** Crisp glowing wingtip power lights on L3 (Lv 2: 2, Lv 3: 4, Lv 4: gold wings), scaled 2× and foreshortened with roll `scaleX`. */
  private drawWingtipPips(
    pool: SpritePool,
    weaponLevel: number,
    bank: BankIdx,
    weaponId: WeaponId,
    xRenderPx: number,
    yRenderPx: number,
    unitAlpha: number,
    scaleX = 1,
    scaleY = 1,
    jetTips?: JetAttachments,
  ): void {
    if (weaponLevel <= 1) return;
    const pulse = this.settings.reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((this.vfx.vfxTick * 2 * Math.PI) / 24);
    const hot = pulse > 0.7;
    const absScaleX = Math.abs(scaleX);
    const alpha = (0.75 + 0.25 * pulse) * unitAlpha;
    const placePip = (dx: number, dy: number, w: number, gold: boolean): void => {
      const s = pool.next(Texture.WHITE);
      s.anchor.set(0, 0);
      const dxScaled = (scaleX < 0 ? dx + w : dx) * scaleX;
      s.position.set(
        xRenderPx + Math.round(dxScaled * RENDER_SCALE),
        yRenderPx + Math.round(dy * scaleY * RENDER_SCALE),
      );
      s.width = Math.max(1, Math.round(w * absScaleX * RENDER_SCALE));
      s.height = Math.max(1, Math.round(scaleY * RENDER_SCALE));
      s.tint = gold
        ? hot
          ? RUNTIME_COLORS.wingGoldHi.color
          : RUNTIME_COLORS.wingGold.color
        : hot
          ? RUNTIME_COLORS.wingPipHi.color
          : RUNTIME_COLORS.wingPip.color;
      s.alpha = alpha;
    };
    if (jetTips) {
      const tipL = Math.floor(jetTips.left[0]);
      const tipLy = jetTips.left[1] - 1;
      const tipR = Math.floor(jetTips.right[0]);
      const tipRy = jetTips.right[1] - 1;
      const w = weaponLevel >= 4 ? 2 : 1;
      const gold = weaponLevel >= 4;
      placePip(tipL, tipLy, w, gold);
      placePip(tipR - (w - 1), tipRy, w, gold);
      if (weaponLevel >= 3) {
        const innerL = Math.round(tipL * 0.55);
        const innerR = Math.round(tipR * 0.55) - (w - 1);
        placePip(innerL, tipLy, w, gold);
        placePip(innerR, tipRy, w, gold);
      }
      if (weaponLevel === 5) {
        placePip(Math.round(jetTips.nose[0]) - 1, Math.min(tipLy, tipRy) - 2, 2, false);
      } else if (weaponLevel >= 6) {
        placePip(Math.round(jetTips.nose[0]) - 2, Math.min(tipLy, tipRy) - 2, 1, true);
        placePip(Math.round(jetTips.nose[0]) + 1, Math.min(tipLy, tipRy) - 2, 1, true);
      }
      return;
    }
    const pips = wingtipPips(weaponLevel, bank, weaponId);
    for (const pip of pips) placePip(pip.dx, pip.dy, pip.w, pip.gold);
  }

  // L4 group-composited player fire + un-dimmed muzzles + additive emissive cores ────
  private drawPlayerFire(world: Readonly<WorldState>, shotAlpha: number, atlas: SpriteAtlas, app: Application): void {
    const dancePoses = this.pilotPoses(world, shotAlpha);
    const samples = samplePlayerShots(world.pools.playerShots, shotAlpha, this.shotSamples, world.players, true, this.isV8PlaneDrawn, dancePoses);
    appendV8FlamerRibbonStitches(world.pools.playerShots, world.players, shotAlpha, samples);
    appendArcBoltSamples(this.vfx, samples);
    const thermalPair = world.mode === 'coop' && (
      (world.players[0].weaponId === 'wpn_flame' && world.players[1].weaponId === 'wpn_flamer') ||
      (world.players[1].weaponId === 'wpn_flame' && world.players[0].weaponId === 'wpn_flamer')
    );
    if (thermalPair) this.thermalCrossings.markTorch(samples);
    // Muzzle flares move out of the dimmed L4 RT onto `L4b_PlayerMuzzles` + `L4c_PlayerFireEmissive`.
    this.muzzleSamples.length = 0;
    appendMuzzleSamples(this.vfx, world, shotAlpha, this.muzzleSamples, true, this.isV8PlaneDrawn);
    this.coverageDirty = true;

    const userOpacity = clampPlayerFireOpacity(this.settings.playerFireOpacity);
    const coreAddAlpha =
      (this.settings.reducedFlash ? 0.24 : world.mode === 'coop' ? 0.36 : 0.48) * userOpacity;
    const muzzleAddAlpha = (this.settings.reducedFlash ? 0.34 : 0.72) * userOpacity;

    const pool = this.playerShotPool;
    const muzzlePool = this.playerMuzzlePool;
    const emissivePool = this.playerFireEmissivePool;
    pool.begin();
    muzzlePool.begin();
    emissivePool.begin();

    const r = this.shotRectScratch;
    let minX: number = RENDER_W;
    let minY: number = RENDER_H;
    let maxX = 0;
    let maxY = 0;
    for (const sample of samples) {
      const e = this.safeAtlasEntry(atlas, sample.spriteId);
      if (!e) continue;
      const ps = this.spritePixelScale(atlas.has(sample.spriteId) ? sample.spriteId : MISSING_SPRITE_PLACEHOLDER_ID);
      const logicalW = e.width / ps;
      const logicalH = e.height / ps;
      const width = Math.max(1, Math.round(logicalW * sample.scaleX));
      let height = Math.max(1, Math.round(logicalH * sample.scaleY));
      // Fit the near end of beams and flamer ribbons to the projected nose.
      // Leave old segments and the far end of the shot where the sim put them.
      let maxBottom = sample.maxBottom;
      if (maxBottom !== null && this.root.scale.y !== 1 && this.shipDrawn[sample.pilot]) {
        const gap = this.shipY[sample.pilot]! - maxBottom;
        if (gap > 0 && gap <= 24) maxBottom += gap * (1 - 1 / this.root.scale.y);
      }
      const crossed = thermalPair && this.thermalCrossings.crosses(sample);
      const sa = (sample.alpha ?? 1) * (crossed && (sample.alpha ?? 1) < 1 ? 0.74 : 1);
      const glowAlpha = coreAddAlpha * sa * sa * (crossed ? 0.32 : 1);
      const rot = sample.rotation ?? 0;
      if (rot !== 0) {
        const cx = Math.round(sample.x * RENDER_SCALE);
        let cy = Math.round(sample.y * RENDER_SCALE);
        let rw = width * RENDER_SCALE;
        let rh = height * RENDER_SCALE;
        const cos = Math.abs(Math.cos(rot));
        const sin = Math.abs(Math.sin(rot));
        let boundY = (sin * rw + cos * rh) * 0.5;
        if (Number.isFinite(sample.minTop)) {
          const minTopPx = sample.minTop * RENDER_SCALE;
          if (cy - boundY < minTopPx) {
            const bottom = cy + boundY;
            const availH = bottom - minTopPx;
            if (availH <= 0) continue;
            const k = Math.min(1, availH / Math.max(1e-6, boundY * 2));
            rw = Math.max(1, rw * k);
            rh = Math.max(1, rh * k);
            boundY = (sin * rw + cos * rh) * 0.5;
            cy = Math.ceil(minTopPx + boundY);
          }
        }
        if (maxBottom !== null) {
          const maxBotPx = maxBottom * RENDER_SCALE;
          if (cy + boundY > maxBotPx) {
            const top = cy - boundY;
            const availH = maxBotPx - top;
            if (availH <= 0) continue;
            const k = Math.min(1, availH / Math.max(1e-6, boundY * 2));
            rw = Math.max(1, rw * k);
            rh = Math.max(1, rh * k);
            boundY = (sin * rw + cos * rh) * 0.5;
            cy = Math.floor(maxBotPx - boundY);
          }
        }
        const halfW = Math.ceil((cos * rw + sin * rh) * 0.5);
        const halfH = Math.ceil(boundY);
        if (cx - halfW < minX) minX = cx - halfW;
        if (cy - halfH < minY) minY = cy - halfH;
        if (cx + halfW > maxX) maxX = cx + halfW;
        if (cy + halfH > maxY) maxY = cy + halfH;
        const s = pool.next(e.texture);
        s.anchor.set(0.5, 0.5);
        s.position.set(cx, cy);
        s.rotation = rot;
        s.scale.set(rw / e.width, rh / e.height);
        s.alpha = sa; // p1
        if (e.emissiveTexture) {
          const glow = emissivePool.next(e.emissiveTexture);
          glow.anchor.set(0.5, 0.5);
          glow.position.set(cx, cy);
          glow.rotation = rot;
          glow.scale.set(rw / e.width, rh / e.height);
          glow.alpha = glowAlpha; // p1: scale additive glow with faded tail/side alpha
        }
        continue;
      }
      let top = Math.round(sample.y - e.anchorY * height);
      if (top < sample.minTop) {
        height = Math.max(1, top + height - sample.minTop);
        top = sample.minTop;
      }
      if (maxBottom !== null && top + height > maxBottom) {
        height = maxBottom - top;
      }
      if (width <= 0 || height <= 0) continue; // fully clipped behind the nose
      r.left = Math.round(sample.x - e.anchorX * width);
      r.top = top;
      r.width = width;
      r.height = height;
      const rx = Math.round(r.left * RENDER_SCALE);
      const ry = Math.round(r.top * RENDER_SCALE);
      const rw = Math.ceil(r.width * RENDER_SCALE);
      const rh = Math.ceil(r.height * RENDER_SCALE);
      if (rx < minX) minX = rx;
      if (ry < minY) minY = ry;
      if (rx + rw > maxX) maxX = rx + rw;
      if (ry + rh > maxY) maxY = ry + rh;
      const s = pool.next(e.texture);
      s.anchor.set(0, 0);
      s.position.set(rx, ry);
      s.scale.set((r.width * RENDER_SCALE) / e.width, (r.height * RENDER_SCALE) / e.height);
      s.alpha = sa; // p1
      if (e.emissiveTexture) {
        const glow = emissivePool.next(e.emissiveTexture);
        glow.anchor.set(0, 0);
        glow.position.set(rx, ry);
        glow.scale.set((r.width * RENDER_SCALE) / e.width, (r.height * RENDER_SCALE) / e.height);
        glow.alpha = glowAlpha; // p1
      }
    }

    // Muzzle flares render ABOVE the player-fire RT at full opacity (scaled by user opacity) + additive emissive core!
    const muzzleList = this.muzzleSamples;
    for (let mi = 0; mi < muzzleList.length; mi++) {
      const ms = muzzleList[mi]!;
      const e = this.safeAtlasEntry(atlas, ms.spriteId);
      if (!e) continue;
      const ps = this.spritePixelScale(atlas.has(ms.spriteId) ? ms.spriteId : MISSING_SPRITE_PLACEHOLDER_ID);
      const width = Math.max(1, Math.round((e.width / ps) * ms.scaleX));
      const height = Math.max(1, Math.round((e.height / ps) * ms.scaleY));
      const nose = this.jetMuzzles[ms.pilot]!;
      const atNose = this.shipDrawn[ms.pilot] && nose.active;
      const rx = Math.round(((atNose ? nose.x : ms.x) - e.anchorX * width) * RENDER_SCALE);
      const ry = Math.round(((atNose ? nose.y : ms.y) - e.anchorY * height) * RENDER_SCALE);
      const sx = (width * RENDER_SCALE) / e.width;
      const sy = (height * RENDER_SCALE) / e.height;
      const ma = ms.alpha ?? 1; // p1
      const muzzleAnchorY = (this.shipDrawn[ms.pilot] ? this.shipY[ms.pilot]! : ms.y) * RENDER_SCALE;
      const m = muzzlePool.next(e.texture);
      m.anchor.set(0, 0);
      m.position.set(rx, ry);
      m.scale.set(sx, sy);
      m.alpha = userOpacity * ma; // p1
      fitActor(m, this.root.scale.y, muzzleAnchorY);
      if (e.emissiveTexture) {
        const glow = emissivePool.next(e.emissiveTexture);
        glow.anchor.set(0, 0);
        glow.position.set(rx, ry);
        glow.scale.set(sx, sy);
        glow.alpha = muzzleAddAlpha * ma * ma; // p1
        fitActor(glow, this.root.scale.y, muzzleAnchorY);
      }
    }

    // v0.6 Point-Blank Dragon Core (`ham2_flamer_dragon_focus`): crisp white-hot inner spine on
    // static center Flamer shots within 120 px (`30_720 Fx`) of `(originX, originY)` (zero FOCUS gate,
    // stays strictly inside the Flamer ribbon silhouette so L4 coverage budget is untouched).
    let hasDragonCoreSpine = false;
    for (const shot of world.pools.playerShots) {
      if (!isFlamerDragonCoreShot(shot)) continue;
      const xFx = shot.x - shot.vx * (1 - shotAlpha);
      const yFx = shot.y - shot.vy * (1 - shotAlpha);
      const dxFx = xFx - shot.originX;
      const dyFx = yFx - shot.originY;
      const distSqFx = dxFx * dxFx + dyFx * dyFx;
      if (distSqFx > FLAMER_DRAGON_CORE_RANGE_SQ_FX) continue;
      const lx = xFx / FX_SCALE;
      const ly = yFx / FX_SCALE;
      const originYPx = shot.originY / FX_SCALE;
      const halfH = 12;
      const topPx = Math.max(originYPx - FLAMER_DRAGON_CORE_RANGE_PX, ly - halfH);
      const bottomPx = Math.min(originYPx, ly + halfH);
      const spineH = bottomPx - topPx;
      if (spineH <= 1) continue;
      const distFrac = Math.sqrt(distSqFx) / FLAMER_DRAGON_CORE_RANGE_FX;
      const intensity = 1 - 0.3 * distFrac * distFrac;
      const cx = Math.round(lx * RENDER_SCALE);
      const ty = Math.round(topPx * RENDER_SCALE);
      const rh = Math.max(RENDER_SCALE, Math.round(spineH * RENDER_SCALE));
      const haloW = 3 * RENDER_SCALE;
      const coreW = RENDER_SCALE;
      const halo = pool.next(Texture.WHITE);
      halo.anchor.set(0.5, 0);
      halo.position.set(cx, ty);
      halo.width = haloW;
      halo.height = rh;
      halo.tint = WEAPON.flamer.hot;
      halo.alpha = 0.72 * intensity;
      const spine = pool.next(Texture.WHITE);
      spine.anchor.set(0.5, 0);
      spine.position.set(cx, ty);
      spine.width = coreW;
      spine.height = rh;
      spine.tint = WEAPON.flamer.white;
      spine.alpha = 0.96 * intensity;
      const halfHalo = Math.ceil(haloW * 0.5);
      if (cx - halfHalo < minX) minX = cx - halfHalo;
      if (ty < minY) minY = ty;
      if (cx + halfHalo > maxX) maxX = cx + halfHalo;
      if (ty + rh > maxY) maxY = ty + rh;
      hasDragonCoreSpine = true;
    }
    pool.end();
    muzzlePool.end();
    emissivePool.end();

    // When groupAlpha >= 0.999 (default Solo at 1.0 opacity), bypass the offscreen playerFireRT FBO
    // and render `playerFireContainer` directly under `playerFireComposite`. Only lazily allocate
    // `playerFireRT` when groupAlpha < 0.999 (co-op or dimmed player fire) so overlapping plumes never stack.
    const bx0 = Math.max(0, minX - 2);
    const by0 = Math.max(0, minY - 2);
    const bx1 = Math.min(RENDER_W, maxX + 2);
    const by1 = Math.min(RENDER_H, maxY + 2);
    if ((samples.length === 0 && !hasDragonCoreSpine) || bx1 <= bx0 || by1 <= by0) {
      this.playerFireSprite.visible = false;
      this.playerFireContainer.visible = false;
    } else {
      const groupAlpha = playerFireGroupAlpha(world.mode, this.settings.playerFireOpacity);
      if (groupAlpha >= 0.999 || !app?.renderer) {
        if (this.playerFireContainer.parent !== this.playerFireComposite) {
          this.playerFireComposite.addChild(this.playerFireContainer);
        }
        this.playerFireContainer.alpha = app?.renderer ? 1 : groupAlpha;
        this.playerFireContainer.visible = true;
        this.playerFireSprite.visible = false;
      } else {
        const rt = this.ensurePlayerFireRT();
        if (this.playerFireContainer.parent === this.playerFireComposite) {
          this.playerFireComposite.removeChild(this.playerFireContainer);
        }
        this.playerFireContainer.alpha = 1;
        this.playerFireContainer.visible = true;
        this.playerFireSprite.visible = true;
        app.renderer.render({ container: this.playerFireContainer, target: rt, clear: true, clearColor: TRANSPARENT_CLEAR });
        if (this.playerFireCropTex) {
          this.playerFireCropTex.frame.set(bx0, by0, bx1 - bx0, by1 - by0);
          this.playerFireCropTex.update();
          this.playerFireSprite.position.set(bx0, by0);
        } else {
          this.playerFireSprite.position.set(0, 0);
        }
        this.playerFireSprite.alpha = groupAlpha;
      }
    }

    if (
      this.coverageOverlay &&
      (this.lastCoverageHudText === '' || world.tick < this.lastCoverageHudTick || world.tick - this.lastCoverageHudTick >= 15)
    ) {
      this.getLastCoverageStats();
    }
  }

  /** Lazily allocate the shared 540×720 offscreen RT for dimmed or co-op player fire compositing. */
  private ensurePlayerFireRT(): RenderTexture {
    if (!this.playerFireRT) {
      this.playerFireRT = RenderTexture.create({
        width: RENDER_W,
        height: RENDER_H,
        resolution: 1,
        scaleMode: 'nearest',
        antialias: false,
        label: 'playerFireRT',
      });
      this.playerFireCropTex = new Texture({
        source: this.playerFireRT.source,
        frame: new Rectangle(0, 0, RENDER_W, RENDER_H),
        dynamic: true,
        label: 'playerFireComposite:crop',
      });
      this.playerFireSprite.texture = this.playerFireCropTex;
    }
    return this.playerFireRT;
  }

  // L5 ───────────────────────────────────────────────────────────────
  private drawFxAndPickups(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const pool = this.fxPool;
    const emissivePool = this.fxEmissivePool;
    const g = this.fxGraphics;
    pool.begin();
    emissivePool.begin();
    clearGraphicsIfNonEmpty(g);

    const fxAddAlpha = this.settings.reducedFlash ? 0.3 : 0.78;
    const scrollPx = this.scrollPxScratch;
    const explosions = this.vfx.explosions;
    for (let i = 0; i < explosions.length; i++) {
      const e = explosions[i]!;
      const frame = VfxSystem.explosionFrame(e);
      if (!frame) continue;
      const ey = VfxSystem.explosionScreenY(e, scrollPx);
      const s = this.place(pool, atlas, frame, e.x, ey);
      s.scale.set(s.scale.x * e.scale, s.scale.y * e.scale);
      const entry = this.safeAtlasEntry(atlas, frame);
      if (entry?.emissiveTexture) {
        const glow = emissivePool.next(entry.emissiveTexture);
        glow.anchor.copyFrom(s.anchor);
        glow.position.copyFrom(s.position);
        glow.scale.copyFrom(s.scale);
        glow.alpha = fxAddAlpha;
      }
    }
    // Isolated L5 weapon impact/burn coronas (never in `vfx.explosions`, never emit explosion lights).
    const coronas = this.vfx.coronas;
    for (let i = 0; i < coronas.length; i++) {
      const c = coronas[i]!;
      const frame = VfxSystem.explosionFrame(c);
      if (!frame) continue;
      const cy = VfxSystem.explosionScreenY(c, scrollPx);
      const s = this.place(pool, atlas, frame, c.x, cy);
      s.scale.set(s.scale.x * c.scale, s.scale.y * c.scale);
      const entry = this.safeAtlasEntry(atlas, frame);
      if (entry?.emissiveTexture) {
        const glow = emissivePool.next(entry.emissiveTexture);
        glow.anchor.copyFrom(s.anchor);
        glow.position.copyFrom(s.position);
        glow.scale.copyFrom(s.scale);
        glow.alpha = fxAddAlpha * 0.75;
      }
    }
    // L5 trail pips (Afterburner dash streaks, returning Kinetic Chakram trails & seeker ion/vapor pips).
    const seekerTrails = this.vfx.seekerTrails;
    for (let i = 0; i < seekerTrails.length; i++) {
      const st = seekerTrails[i]!;
      if (!st.active) continue;
      const v8TrailId = v8SeekerTrailSpriteId(st.color, st.ageTicks, st.maxTicks);
      if (v8TrailId !== null && atlas.has(v8TrailId)) {
        const ts = this.place(pool, atlas, v8TrailId, st.x, st.y);
        ts.alpha = Math.min(0.56, 0.72 * (1 - st.ageTicks / Math.max(1, st.maxTicks)));
      } else {
        const life = 1 - st.ageTicks / Math.max(1, st.maxTicks);
        const rx = st.x * RENDER_SCALE;
        const ry = st.y * RENDER_SCALE;
        CHAKRAM_TRAIL_FILL.color = st.color;
        CHAKRAM_TRAIL_FILL.alpha = (this.settings.reducedFlash ? 0.35 : 0.62) * life;
        g.circle(rx, ry, Math.max(1, st.radius * life) * RENDER_SCALE).fill(CHAKRAM_TRAIL_FILL);
      }
    }
    // Enemy Inferno burn embers (`e.burnTicks > 0`), <25% HP flames, Beam Resonance halos, and Seeker lock brackets on L5.
    this.drawEnemyStatusAndLockFx(world, alpha, atlas);
    this.x2DrawV8Anchors(world, atlas);
    this.drawOverhaulPrimitives(world, alpha);
    // Heavy-kill 10-tick sprite shockwave rings (5 frames × 2t)
    if (atlas.has(V8_SHOCKWAVE_IDS[0])) {
      const shockwaves = this.vfx.shockwaves;
      for (let i = 0; i < shockwaves.length; i++) {
        const sw = shockwaves[i]!;
        if (!sw.active) continue;
        const sy = sw.groundAnchored ? VfxSystem.groundAnchoredY(sw.y, sw.scrollAtSpawnPx, scrollPx) : sw.y;
        if (sy < -48 || sy > PLAYFIELD_H + 48) continue;
        const f = Math.min(4, Math.floor((sw.ageTicks / Math.max(1, sw.maxTicks)) * 5)) as 0 | 1 | 2 | 3 | 4;
        const swId = V8_SHOCKWAVE_IDS[f]!;
        const s = this.place(pool, atlas, swId, sw.x, sy);
        const entry = this.safeAtlasEntry(atlas, swId);
        if (entry?.emissiveTexture) {
          const glow = emissivePool.next(entry.emissiveTexture);
          glow.anchor.copyFrom(s.anchor);
          glow.position.copyFrom(s.position);
          glow.scale.copyFrom(s.scale);
          glow.alpha = fxAddAlpha * 0.72;
        }
      }
    }
    if (atlas.has('v8_fx_spark_sm')) {
      const sparks = this.vfx.sparks;
      for (let i = 0; i < sparks.length; i++) {
        const sp = sparks[i]!;
        if (!sp.active) continue;
        const sparkId: SpriteId = sp.size >= 2 ? 'v8_fx_spark_lg' : 'v8_fx_spark_sm';
        const s = this.place(pool, atlas, sparkId, sp.x, sp.y);
        if (sp.vx !== 0 || sp.vy !== 0) {
          s.rotation = Math.atan2(sp.vy, sp.vx) + QUARTER_TURN;
        }
        s.tint = sp.color;
        s.alpha = Math.min(1, (sp.life / sp.maxLife) * 1.8);
      }
    }
    const syScale = this.root.scale.y;
    pool.fitActors(syScale, 0);

    const pickups = world.pools.pickups;
    for (let i = 0; i < pickups.length; i++) {
      const pk = pickups[i]!;
      if (!pk.active) continue;
      const px = fx(pk.x - pk.vx * (1 - alpha));
      const py = fx(pk.y - pk.vy * (1 - alpha));
      const bob = this.vfx.powerPickupBob(pk.uid);
      let pid: SpriteId = PICKUP_SPRITES[pk.kind];
      if (pk.kind === 'medal' || pk.kind === 'medal_cache') {
        const mf = ((this.vfx.vfxTick >> 2) + pk.uid) % 6;
        const cand = `v8s_pickup_medal_${mf}` as SpriteId;
        if (atlas.has(cand)) pid = cand;
      } else if (pk.kind === 'power') {
        const pf = ((this.vfx.vfxTick >> 2) + pk.uid) & 3;
        const cand = `v8s_pickup_power_${pf}` as SpriteId;
        pid = atlas.has(cand) ? cand : this.vfx.powerPickupGlint(pk.uid) ? 'pickup_p_glint' : 'pickup_p';
      } else if (pk.kind === 'bomb' || pk.kind === 'retrofit_crate') {
        const base = pk.kind === 'bomb' ? 'v8s_pickup_bomb' : 'v8s_pickup_blueprint';
        const f4 = ((this.vfx.vfxTick >> 3) + pk.uid) & 3;
        const cand = `${base}_${f4}` as SpriteId;
        if (atlas.has(cand)) pid = cand;
      } else if (pk.kind === 'shield_cell') {
        const sf = ((this.vfx.vfxTick >> 3) + pk.uid) & 3;
        const cand = `v8s_pickup_fragment_${sf}` as SpriteId;
        if (atlas.has(cand)) pid = cand;
      }
      // Visibility plate: dark backing disc on bright terrain + pulsing ring on dark terrain or over player fire.
      let overlapsFire = false;
      for (let si = 0; si < this.shotSamples.length; si++) {
        const sm = this.shotSamples[si]!;
        if ((sm.alpha ?? 1) < 0.45) continue;
        if (Math.abs(px - sm.x) <= 13 && Math.abs(py + bob - sm.y) <= 18) {
          overlapsFire = true;
          break;
        }
      }
      const firstPickup = pool.count;
      if (pk.kind === 'medal') {
        if (overlapsFire && atlas.has('v8_fx_pickup_back')) {
          const bk = this.place(pool, atlas, 'v8_fx_pickup_back', px, py + bob);
          bk.scale.set(bk.scale.x * 0.56, bk.scale.y * 0.56);
          bk.alpha = 0.68;
          const rf = ((this.vfx.vfxTick >> 2) + pk.uid) & 3;
          const rg = this.place(pool, atlas, `v8_fx_pickup_ring_${rf}` as SpriteId, px, py + bob);
          rg.scale.set(rg.scale.x * 0.56, rg.scale.y * 0.56);
          rg.alpha = 0.48 + 0.24 * ((this.vfx.vfxTick >> 2) & 1);
        } else {
          const sh = this.place(pool, atlas, pid, px + 2, py + bob + 2);
          sh.tint = 0x000000;
          sh.alpha = 0.44;
        }
      } else if (atlas.has('v8_fx_pickup_back')) {
        this.place(pool, atlas, 'v8_fx_pickup_back', px, py + bob).alpha = overlapsFire ? 0.78 : 0.55;
        const rf = ((this.vfx.vfxTick >> 3) + pk.uid) & 3;
        this.place(pool, atlas, `v8_fx_pickup_ring_${rf}` as SpriteId, px, py + bob);
      }
      const icon = this.place(pool, atlas, pid, px, py + bob);
      if (pk.kind === 'shield_cell' && !pid.startsWith('v8s_pickup_fragment_')) {
        // Fallback when core pack fragments are absent in headless tests.
        icon.tint = RUNTIME_COLORS.salvageCell.color;
        icon.scale.set(icon.scale.x * 0.75, icon.scale.y * 0.75);
      }
      pool.fitActors(syScale, firstPickup, (py + bob) * RENDER_SCALE);
    }

    // Rescue Beacons: pulsing aura + countdown ring.
    const players = world.players;
    for (let pi = 0; pi < players.length; pi++) {
      const p = players[pi]!;
      const b = p.beacon;
      if (!b.active) continue;
      const bxLogical = fx(b.x);
      const byLogical = fx(b.y);
      const bx = Math.round(bxLogical * RENDER_SCALE);
      const by = Math.round(byLogical * RENDER_SCALE);
      const pulse = this.vfx.beaconPulse();
      g.circle(bx, by, (11 + Math.round(pulse * 3)) * RENDER_SCALE).stroke(
        gfxStroke(RENDER_SCALE, RUNTIME_COLORS.beaconRingDark.color, 0.35 + 0.35 * pulse),
      );
      const frac = VfxSystem.beaconFraction(b.remainingTicks);
      if (frac > 0) {
        const start = -QUARTER_TURN;
        const arcR = 14 * RENDER_SCALE;
        g.moveTo(bx + Math.cos(start) * arcR, by + Math.sin(start) * arcR)
          .arc(bx, by, arcR, start, start + frac * Math.PI * 2)
          .stroke(gfxStroke(2 * RENDER_SCALE, RUNTIME_COLORS.beaconRing.color, 0.9));
      }
      const firstBeacon = pool.count;
      this.place(pool, atlas, ((this.vfx.vfxTick >> 3) & 1) === 0 ? 'rescue_beacon_0' : 'rescue_beacon_1', bxLogical, byLogical);
      pool.fitActors(syScale, firstBeacon, byLogical * RENDER_SCALE);
    }

    // Destructible Ordnance (above player fire, ice-white warhead, never magenta/amber).
    // A dark 1 px silhouette outline (the sprite tinted dark at 4 cardinal offsets) goes down first so the light
    // gunmetal round reads over dark sea by its body and over pale ground by its contour (ordnanceContrast.test.ts).
    const enemyBullets = world.pools.enemyBullets;
    for (let bi = 0; bi < enemyBullets.length; bi++) {
      const b = enemyBullets[bi]!;
      if (!b.active || b.ordnanceKind === 'none') continue;
      const id: SpriteId = V8_ORDNANCE_IDS[b.ordnanceKind];
      const x = fx(b.x - b.vx * (1 - alpha));
      const y = fx(b.y - b.vy * (1 - alpha));
      const moving = b.vx !== 0 || b.vy !== 0;
      const rot = b.ordnanceKind !== 'mine' && moving ? quantize16(faceVelocity(b.vx, b.vy)) : 0;
      const firstOrd = pool.count;
      for (let oi = 0; oi < ORDNANCE_OUTLINE_OFFSETS.length; oi++) {
        const off = ORDNANCE_OUTLINE_OFFSETS[oi]!;
        const o = this.place(pool, atlas, id, x + off[0], y + off[1]);
        o.rotation = rot;
        o.tint = RUNTIME_COLORS.ordnanceOutline.color;
        o.alpha = ORDNANCE_OUTLINE_ALPHA;
      }
      const s = this.place(pool, atlas, id, x, y);
      s.rotation = rot;
      // Pulsing warhead highlight at the nose (forward = sprite +y rotated); normalize height by pixelScale.
      const e = this.safeAtlasEntry(atlas, id);
      const logicalH = e ? e.height / this.spritePixelScale(atlas.has(id) ? id : MISSING_SPRITE_PLACEHOLDER_ID) : 16;
      const nose = b.ordnanceKind === 'mine' ? 0 : logicalH / 2 - 3;
      const fwd = s.rotation + QUARTER_TURN;
      const pulse = this.vfx.warheadPulse(b.uid);
      const w = pool.next(Texture.WHITE);
      w.anchor.set(0.5, 0.5);
      w.position.set(
        Math.round((x + Math.cos(fwd) * nose) * RENDER_SCALE),
        Math.round((y + Math.sin(fwd) * nose) * RENDER_SCALE),
      );
      w.width = 2 * RENDER_SCALE;
      w.height = 2 * RENDER_SCALE;
      w.tint = pulse > 0.75 ? RUNTIME_COLORS.warheadFlash.color : RUNTIME_COLORS.warheadPulse.color;
      w.alpha = 0.5 + 0.5 * pulse;
      pool.fitActors(syScale, firstOrd, y * RENDER_SCALE);
    }

    const rings = this.vfx.rings;
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i]!;
      if (!r.active) continue;
      if (r.kind === 'bomb' || r.kind === 'boss_shockwave') {
        if (r.delayTicks > 0) continue;
        const { radius, alpha: ra } = VfxSystem.ringState(r);
        const rx = Math.round(r.x * RENDER_SCALE);
        const ry = Math.round(r.y * RENDER_SCALE);
        const outerCol = r.kind === 'boss_shockwave' ? r.color : RUNTIME_COLORS.bombRingWarm.color;
        g.circle(rx, ry, radius * RENDER_SCALE).stroke(gfxStroke(3 * RENDER_SCALE, outerCol, ra * 0.65));
        g.circle(rx, ry, Math.max(1, radius - 3) * RENDER_SCALE).stroke(
          gfxStroke(RENDER_SCALE, RUNTIME_COLORS.bombRing.color, ra),
        );
      } else if (r.kind !== 'shatter' && r.kind !== 'emp') {
        this.drawPowerRing(r);
      }
    }

    // Power callouts (POWER +1!, LV n!, MAX POWER!, OVERCHARGE +1000!, POM OVERCHARGE!) live on L5: crisp 2× outline, never above L6 bullets.
    const firstCallout = pool.count;
    const callouts = this.vfx.callouts;
    for (let i = 0; i < callouts.length; i++) {
      const c = callouts[i]!;
      if (!c.active || c.layer !== 'L5_ExplosionsPickups') continue;
      const texScale: 1 | 2 = c.scale >= 2 ? 2 : 1;
      const s = pool.next(this.textTexture(c.text, c.color, texScale));
      const minY = world.boss.active ? 28 + Math.ceil(6 * c.scale) : 0;
      const cy = Math.max(minY, c.y); // a6 (end a6)
      s.position.set(Math.round(c.x * RENDER_SCALE), Math.round(cy * RENDER_SCALE));
      if (texScale === 1 && c.scale !== 1) {
        s.scale.set(c.scale, c.scale);
      }
      s.alpha = Math.min(1, ((c.maxTicks - c.ageTicks) / c.maxTicks) * 3);
    }
    pool.fitActors(syScale, firstCallout);
    emissivePool.fitActors(syScale);

    // Live-combat arcade banners (`sector_start`, `miniboss`, `boss_phase`, AND bullet-demoted `boss_warning`)
    // strictly on L5 (under L6 bullets!) with dedicated backdrop Graphics strictly BEFORE banner text sprites!
    clearGraphicsIfNonEmpty(this.l5BannerGraphics);
    this.l5BannerPool.begin();
    const hasLiveBullets = hasActiveEnemyBullets(world);
    const l5Banner = this.vfx.banners.getLayerBanner('L5_ExplosionsPickups', this.settings.reducedFlash, hasLiveBullets);
    if (l5Banner) {
      this.drawArcadeBanner(l5Banner, this.l5BannerGraphics, this.l5BannerPool);
    }
    this.l5BannerPool.end();
    pool.end();
    emissivePool.end();

    this.bombFlash.visible = this.vfx.bombFlashAlpha > 0;
    this.bombFlash.alpha = this.vfx.bombFlashAlpha;
  }

  /**
   * v0.7 Overhaul primitives on L5 (zero L4 coverage cost):
   *  - N2 `ANCHOR` hazards — Napalm Slag pools, Solar Flare anchors, Tesla Pylons (with electric arcs) and
   *    Breach Beacons — at `<= 40%` alpha with an expanding pulse ring timed to `anchorPulseTimer`.
   *  - N1 `FUSE` primaries in flight — glowing blinking fuse pips riding the shot (proximity fuses add a
   *    faint trigger ring).
   * N3 `ORBIT` satellites render as sprites in the shared L4 composite (`samplePlayerShots`).
   */
  private drawOverhaulPrimitives(world: Readonly<WorldState>, alpha: number): void {
    const g = this.fxGraphics;
    const reduced = this.settings.reducedFlash;
    const tick = this.vfx.vfxTick;
    const dancePoses = this.pilotPoses(world, alpha);
    const playerShots = world.pools.playerShots;
    for (let si = 0; si < playerShots.length; si++) {
      const s = playerShots[si]!;
      if (!s.active) continue;
      if (isPlantedAnchor(s)) {
        // `render/overhauls/chakram.ts` owns the single Slipstream Wake pass (O09-7).
        if (s.weaponId === 'wpn_chakram') continue;
        const ax = Math.round(fx(s.x) * RENDER_SCALE);
        const ay = Math.round(fx(s.y) * RENDER_SCALE);
        const r = Math.max(6, fx(s.anchorRadiusFx)) * RENDER_SCALE;
        const life = s.maxAgeTicks > 0 ? Math.min(1, s.anchorTicksRemaining / Math.min(30, s.maxAgeTicks)) : 1;
        const fade = Math.max(0.25, life);
        const [base, hot] = ANCHOR_COLORS[s.weaponId];
        // Pulse ring: expands to the full damage radius right after each pulse, then fades.
        const t = s.anchorPulseInterval > 0 ? 1 - s.anchorPulseTimer / s.anchorPulseInterval : 1;
        const ringR = r * (0.55 + 0.45 * (reduced ? 1 : 1 - t));
        g.circle(ax, ay, ringR).stroke(
          gfxStroke(RENDER_SCALE, hot, ANCHOR_MAX_ALPHA * (reduced ? 0.6 : 1 - 0.6 * t) * fade),
        );
        switch (s.weaponId) {
          case 'wpn_flame': {
            if (this.x2AnchorSprites) break; // x2: drawn as a v0.8 sprite
            // Napalm Slag pool: molten disc + bubbling crust ring
            g.circle(ax, ay, r).fill(gfxFill(base, 0.22 * fade));
            g.circle(ax, ay, r * 0.55).fill(gfxFill(hot, 0.16 * fade));
            break;
          }
          case 'wpn_flamer': {
            if (this.x2AnchorSprites) break; // x2: drawn as a v0.8 sprite
            // Solar Flare anchor: corona disc + 4 slowly rotating flare rays
            g.circle(ax, ay, r * 0.7).fill(gfxFill(base, 0.2 * fade));
            const rot = reduced ? 0 : tick * 0.05;
            for (let k = 0; k < 4; k++) {
              const ang = rot + k * QUARTER_TURN;
              g.moveTo(ax + Math.cos(ang) * r * 0.35, ay + Math.sin(ang) * r * 0.35).lineTo(ax + Math.cos(ang) * r, ay + Math.sin(ang) * r);
            }
            g.stroke(gfxStroke(RENDER_SCALE, hot, ANCHOR_MAX_ALPHA * fade));
            break;
          }
          case 'wpn_beam': {
            // Tesla Pylon: bright pylon core + 3 jagged electric arcs (deterministic cosmetic jitter)
            const core = 2 * RENDER_SCALE;
            g.rect(ax - core, ay - core, core * 2, core * 2).fill(gfxFill(hot, ANCHOR_MAX_ALPHA * fade));
            const frame = reduced ? 0 : tick >> 2;
            for (let k = 0; k < 3; k++) {
              const ang = ((s.uid * 37 + frame * 53 + k * 341) % 1024) * (TWO_PI / 1024);
              const ex = ax + Math.cos(ang) * r;
              const ey = ay + Math.sin(ang) * r;
              g.moveTo(ax, ay);
              for (let seg = 1; seg <= 3; seg++) {
                const f = seg / 4;
                const jit = (((s.uid + frame + k * 7 + seg * 13) % 5) - 2) * RENDER_SCALE;
                g.lineTo(ax + (ex - ax) * f - Math.sin(ang) * jit, ay + (ey - ay) * f + Math.cos(ang) * jit);
              }
              g.lineTo(ex, ey);
            }
            g.stroke(gfxStroke(RENDER_SCALE, base, ANCHOR_MAX_ALPHA * fade));
            break;
          }
          case 'wpn_seeker': {
            // Breach Beacon: strike crosshair + blinking centre light
            const arm = r * 0.45;
            g.moveTo(ax - r, ay).lineTo(ax - r + arm, ay).moveTo(ax + r - arm, ay).lineTo(ax + r, ay)
              .moveTo(ax, ay - r).lineTo(ax, ay - r + arm).moveTo(ax, ay + r - arm).lineTo(ax, ay + r)
              .stroke(gfxStroke(RENDER_SCALE, base, ANCHOR_MAX_ALPHA * fade));
            const blink = reduced || ((tick >> 3) & 1) === 0;
            g.circle(ax, ay, 2 * RENDER_SCALE).fill(gfxFill(hot, (blink ? ANCHOR_MAX_ALPHA : 0.18) * fade));
            break;
          }
          default: {
            g.circle(ax, ay, r).fill(gfxFill(base, 0.18 * fade));
            break;
          }
        }
      } else if (isLiveFuse(s)) {
        // N1 fuse pip (cluster munitions / MIRV / splitting orbs) riding the in-flight primary: a blinking
        // DIAMOND (never a square — squares are N2 pylons) with a short burning fuse spark trailing the shot.
        const px = Math.round(fx(s.x - s.vx * (1 - alpha)) * RENDER_SCALE);
        const py = Math.round(fx(s.y - s.vy * (1 - alpha)) * RENDER_SCALE);
        const [, hot] = ANCHOR_COLORS[s.weaponId];
        const lit = reduced || ((tick + s.uid) & 4) === 0;
        const pip = RENDER_SCALE * 1.5;
        const speed = Math.hypot(s.vx, s.vy);
        if (speed > 0) {
          const tail = 4 * RENDER_SCALE;
          g.moveTo(px, py)
            .lineTo(Math.round(px - (s.vx / speed) * tail), Math.round(py - (s.vy / speed) * tail))
            .stroke(gfxStroke(RENDER_SCALE, hot, 0.45));
        }
        g.moveTo(px, py - pip)
          .lineTo(px + pip, py)
          .lineTo(px, py + pip)
          .lineTo(px - pip, py)
          .closePath()
          .fill(gfxFill(lit ? 0xffffff : hot, lit ? 0.92 : 0.65));
        if ((s.fuseMode & FUSE_MODE.PROXY) !== 0 && s.fuseTriggerRadiusFx > 0) {
          g.circle(px, py, fx(s.fuseTriggerRadiusFx) * RENDER_SCALE).stroke(gfxStroke(RENDER_SCALE, hot, 0.16));
        }
      } else if (isOrbiter(s) && s.weaponId !== 'wpn_spread') {
        // Shrike already draws its live blade track in overhauls/spread.ts.
        const owner = world.players[s.pilot];
        if (!owner || dancePoses[s.pilot]?.hideHitboxAndRings) continue;
        if (s.weaponId === 'wpn_flamer') {
          const track = this.orbitTracks[s.pilot * 3 + s.pilot]!;
          if (track.radius === 0 && isDrawnPilot(owner)) {
            setFireRingTrack(track, owner, alpha);
            track.weapon = s.weaponId;
          }
          continue;
        }
        const target = s.orbitCenterPilot;
        const partner = world.players[s.pilot === 0 ? 1 : 0];
        const partnerAlive = partner.active && partner.status === 'Alive' && !dancePoses[partner.pilot]?.hideHitboxAndRings;
        const midpoint = target === 2 && partnerAlive && owner.status === 'Alive';
        const center = midpoint ? 2 : partnerAlive && target === partner.pilot ? target : s.pilot;
        if (center === 2 ? !isDrawnPilot(owner) || !isDrawnPilot(partner) : !isDrawnPilot(world.players[center]!)) continue;
        const track = this.orbitTracks[s.pilot * 3 + center]!;
        const p = center === 2 ? owner : world.players[center]!;
        let x = p.prevX + (p.x - p.prevX) * alpha;
        let y = p.prevY + (p.y - p.prevY) * alpha;
        if (midpoint) {
          x = (x + partner.prevX + (partner.x - partner.prevX) * alpha) / 2;
          y = (y + partner.prevY + (partner.y - partner.prevY) * alpha) / 2;
        }
        // Match the prev/current interpolation used for the actual L4 satellite.
        const dx = s.prevX + (s.x - s.prevX) * alpha - x;
        const dy = s.prevY + (s.y - s.prevY) * alpha - y;
        const radius = Math.hypot(dx, dy);
        if (radius > track.radius) {
          track.radius = radius;
          track.x = x;
          track.y = y;
          track.weapon = s.weaponId;
        }
      }
    }
    this.drawOrbitTracks();
  }

  // x2 BEGIN: v0.8 N2 anchor sprites (Napalm Slag pool / Solar Flare) on L5, faded like the vector pass (<= 40% alpha).
  private x2AnchorSprites = false;
  private x2DrawV8Anchors(world: Readonly<WorldState>, atlas: SpriteAtlas): void {
    this.x2AnchorSprites = atlas.has('v8_fx_torch_slag_0') && atlas.has('v8_fx_flamer_solar_0');
    if (!this.x2AnchorSprites) return;
    const tick = this.settings.reducedFlash ? 0 : this.vfx.vfxTick;
    const playerShots = world.pools.playerShots;
    for (let i = 0; i < playerShots.length; i++) {
      const s = playerShots[i]!;
      if (!s.active || !isPlantedAnchor(s)) continue;
      const id = x2V8AnchorSpriteId(s.weaponId, s.anchorRadiusFx, tick, s.uid);
      if (id === null) continue;
      const life = s.maxAgeTicks > 0 ? Math.min(1, s.anchorTicksRemaining / Math.min(30, s.maxAgeTicks)) : 1;
      const sp = this.place(this.fxPool, atlas, id, Math.round(fx(s.x)), Math.round(fx(s.y)));
      sp.alpha = ANCHOR_MAX_ALPHA * Math.max(0.25, life);
    }
  }
  // x2 END

  /** One track per owner and live centre (P1, P2, midpoint), reused each frame. */
  private readonly orbitTracks = Array.from({ length: 6 }, () => ({
    x: 0, y: 0, radius: 0, weapon: 'wpn_spread' as WeaponId,
  }));

  /** N3 dashed tracks on L5 (zero L4 cost). */
  private drawOrbitTracks(): void {
    const g = this.fxGraphics;
    const reduced = this.settings.reducedFlash;
    for (const track of this.orbitTracks) {
      if (track.radius <= 0) continue;
      const cx = Math.round(fx(track.x) * RENDER_SCALE);
      const cy = Math.round(fx(track.y) * RENDER_SCALE);
      const r = fx(track.radius) * RENDER_SCALE;
      track.radius = 0;
      const [base] = ANCHOR_COLORS[track.weapon];
      const dashes = 12;
      const dashArc = TWO_PI / (dashes * 2);
      const spin = reduced ? 0 : -(this.vfx.vfxTick * 0.015) % TWO_PI;
      for (let d = 0; d < dashes; d++) {
        const a0 = spin + d * 2 * dashArc;
        g.moveTo(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r).arc(cx, cy, r, a0, a0 + dashArc);
      }
      g.stroke(gfxStroke(RENDER_SCALE, base, 0.22));
    }
  }

  /**
   * L5 per-enemy burn embers (`e.burnTicks > 0`), beam target-lock resonance tightening emerald-gold
   * target halo rings, and Seeker Salvo lime-gold lock-reticle brackets.
   */
  /** Refit v2: clears the L4d overhaul layer and runs every weapon seat's draw hook once. */
  private drawOverhaulHooks(world: Readonly<WorldState>, alpha: number): void {
    const g = this.overhaulFxGraphics;
    clearGraphicsIfNonEmpty(g);
    const dancePoses = this.pilotPoses(world, alpha);
    const hide0 = dancePoses[0]!.hideHitboxAndRings;
    const hide1 = dancePoses[1]!.hideHitboxAndRings;
    if ((!world.players[0].active || hide0) && (!world.players[1].active || hide1)) return;
    let f = this.overhaulFrame;
    if (f === null) {
      f = {
        world,
        alpha,
        vfxTick: 0,
        g,
        scale: RENDER_SCALE,
        colors: RUNTIME_COLORS,
        reducedFlash: false,
        reducedMotion: false,
        localPilotMask: 0b11,
      };
      this.overhaulFrame = f;
    }
    f.world = world;
    f.alpha = alpha;
    f.vfxTick = this.vfx.vfxTick;
    f.reducedFlash = this.settings.reducedFlash;
    f.reducedMotion = this.settings.screenShake === 'off';
    f.localPilotMask = this.localPilotMask & (hide0 ? ~1 : ~0) & (hide1 ? ~2 : ~0);
    drawWeaponOverhauls(f);
  }

  private drawModuleHooks(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const g = this.moduleFxGraphics;
    clearGraphicsIfNonEmpty(g);
    this.moduleSpritePool.begin();
    const dancePoses = this.pilotPoses(world, alpha);
    const hide0 = dancePoses[0]!.hideHitboxAndRings;
    const hide1 = dancePoses[1]!.hideHitboxAndRings;
    if ((!world.players[0].active || hide0) && (!world.players[1].active || hide1)) {
      this.moduleSpritePool.end();
      return;
    }
    this.moduleAtlas = atlas;
    let f = this.moduleFrame;
    if (f === null) {
      f = {
        world,
        alpha,
        vfxTick: 0,
        g,
        scale: RENDER_SCALE,
        reducedFlash: false,
        reducedMotion: false,
        placePlane: (p, x, y) => {
          const a = this.moduleAtlas;
          return a ? this.place(this.moduleSpritePool, a, planeSpriteId(p.weaponId, p.pilot, 0), x, y) : null;
        },
        placeEnemy: (enemyId, x, y, rotation) => {
          const a = this.moduleAtlas;
          if (!a) return null;
          const id = resolveAvailableEnemySprite(a, ENEMY_SPRITES[enemyId] ?? 'enemy_tank_light');
          return this.placeDir(this.moduleSpritePool, a, id, x, y, rotation).s;
        },
      };
      this.moduleFrame = f;
    }
    f.world = world;
    f.alpha = alpha;
    f.vfxTick = this.vfx.vfxTick;
    f.reducedFlash = this.settings.reducedFlash;
    f.reducedMotion = this.settings.screenShake === 'off';
    drawModuleFx(f);
    this.moduleSpritePool.end();
  }

  private drawEnemyStatusAndLockFx(world: Readonly<WorldState>, alpha: number, atlas?: SpriteAtlas): void {
    const pool = this.fxPool;
    const g = this.fxGraphics;
    const scrollSpeedFx = world.timeline.scrollSpeedFx;
    const reduced = this.settings.reducedFlash;
    const tick = this.vfx.vfxTick;

    // 0. v0.8 damage-state small flames on critically damaged enemies (< 25% HP)
    if (atlas && atlas.has(V8_FIRE_IDS[0])) {
      const fireFrameBase = tick >> 2;
      for (const en of world.pools.enemies) {
        if (!en.active || en.hpSub <= 0 || enemyIntangible(en)) continue;
        if (enemyDamageTier(en.hpSub, en.maxHpSub) < 2) continue;
        if (en.enemyId === V8_C1_ENEMY_ID && this.v8Pack && atlas.has('v8b_c1_turret_d08')) continue; // b1: burns in its own overlay
        const motion = this.enemyMotion.sample(en, world.tick);
        const ex = interpEnemyX(en, alpha, motion);
        const ey = interpEnemyY(en, scrollSpeedFx, alpha, motion);
        if (ex < -24 || ex > PLAYFIELD_W + 24 || ey < -24 || ey > PLAYFIELD_H + 24) continue;
        const fireId = V8_FIRE_IDS[(fireFrameBase + en.uid) & 3]!;
        const f = this.place(pool, atlas, fireId, ex, ey);
        const sc = fx(en.radiusFx) >= 14 ? 1.0 : 0.8;
        if (sc !== 1) f.scale.set(f.scale.x * sc, f.scale.y * sc);
        const entry = this.safeAtlasEntry(atlas, fireId);
        if (entry?.emissiveTexture) {
          const glow = this.fxEmissivePool.next(entry.emissiveTexture);
          glow.anchor.copyFrom(f.anchor);
          glow.position.copyFrom(f.position);
          glow.scale.copyFrom(f.scale);
          glow.alpha = reduced ? 0.28 : 0.65;
        }
      }
    }

    // 1. Flickering burn / fracture embers over any active burning enemy (`e.burnTicks > 0`),
    //    batched via `fxPool.next(Texture.WHITE)` BEFORE pickups/callouts (zero style objects, zero circle tessellation).
    //    Brass fracture sparks when `burnPilot` flies HG-9 Iron Bastion (`wpn_flame`); amber-orange embers for Fire Shark.
    for (const en of world.pools.enemies) {
      if (!en.active || en.hpSub <= 0 || enemyIntangible(en) || en.burnTicks <= 0) continue;
      const motion = this.enemyMotion.sample(en, world.tick);
      const ex = interpEnemyX(en, alpha, motion);
      const ey = interpEnemyY(en, scrollSpeedFx, alpha, motion);
      if (ex < -24 || ex > PLAYFIELD_W + 24 || ey < -24 || ey > PLAYFIELD_H + 24) continue;
      const isFlakFracture = world.players[en.burnPilot]?.weaponId === 'wpn_flame';
      const emberTint = isFlakFracture ? WEAPON.flame.bright : RUNTIME_COLORS.burnEmber.color;
      const emberHotTint = isFlakFracture ? WEAPON.flame.core : RUNTIME_COLORS.burnEmberHot.color;
      const r = Math.max(6, Math.min(20, fx(en.radiusFx)));
      for (let k = 0; k < 4; k++) {
        const phase = (tick + en.uid * 7 + k * 4) % 14;
        const t = phase / 14;
        const ox = Math.sin(en.uid * 1.7 + k * 2.1 + t * 4) * (r * 0.68);
        const oy = r * 0.35 - t * (r * 1.15 + 4);
        const hot = !reduced && ((k + (tick >> 1)) & 1) === 0;
        const emSize = hot ? 4 : 3;
        const em = pool.next(Texture.WHITE);
        em.anchor.set(0.5, 0.5);
        em.position.set(Math.round((ex + ox) * RENDER_SCALE), Math.round((ey + oy) * RENDER_SCALE));
        em.width = emSize;
        em.height = emSize;
        em.tint = hot ? emberHotTint : emberTint;
        em.alpha = (1 - t) * (reduced ? 0.55 : 0.88);
      }
    }

    // 1b. Refit v2 status cues: sparking muzzle on jammed enemies, volt reticle on enemies a local pilot marked.
    const markTick = world.tick;
    const localMask = this.localPilotMask;
    for (const en of world.pools.enemies) {
      if (!en.active || en.hpSub <= 0 || enemyIntangible(en)) continue;
      const jammed = enemyJammedAt(en, markTick);
      const marked =
        ((localMask & 1) !== 0 && enemyMarkedByAt(en, 0, markTick)) || ((localMask & 2) !== 0 && enemyMarkedByAt(en, 1, markTick));
      if (!jammed && !marked) continue;
      const motion = this.enemyMotion.sample(en, world.tick);
      const ex = interpEnemyX(en, alpha, motion);
      const ey = interpEnemyY(en, scrollSpeedFx, alpha, motion);
      if (ex < -24 || ex > PLAYFIELD_W + 24 || ey < -24 || ey > PLAYFIELD_H + 24) continue;
      const rx = Math.round(ex * RENDER_SCALE);
      const ry = Math.round(ey * RENDER_SCALE);
      const rPx = fx(en.radiusFx);
      if (jammed) drawJamSparks(g, rx, ry, rPx, RENDER_SCALE, tick, en.uid, reduced);
      if (marked) drawMarkReticle(g, rx, ry, rPx, RENDER_SCALE, tick, this.settings.screenShake === 'off');
    }

    // 2. Pilot-driven Hammer target telemetry (`ham2_beam_resonance` & `ham2_seeker_focus_overclock`)
    for (const p of world.players) {
      if (!isDrawnPilot(p)) continue;
      const activeWeaponId = resolvePilotActiveWeaponId(p);

      // 2a. Beam target-lock resonance (Harmonic Lock ramp): tightening emerald-gold halo rings around the
      //     locked target, read straight from the typed v0.7 `beamResonanceTargetUid` / `beamResonanceHits`.
      if (activeWeaponId === 'wpn_beam' && p.beamResonanceTargetUid > 0 && p.beamResonanceHits > 0) {
        const targetUid = p.beamResonanceTargetUid;
        const hits = p.beamResonanceHits;
        {
          let target: Readonly<EnemySlot> | null = null;
          for (const en of world.pools.enemies) {
            if (en.active && en.hpSub > 0 && en.uid === targetUid && !enemyIntangible(en)) {
              target = en;
              break;
            }
          }
          if (target !== null) {
            const motion = this.enemyMotion.sample(target, world.tick);
            const ex = interpEnemyX(target, alpha, motion);
            const ey = interpEnemyY(target, scrollSpeedFx, alpha, motion);
            const rx = Math.round(ex * RENDER_SCALE);
            const ry = Math.round(ey * RENDER_SCALE);
            const stacks = Math.min(6, Math.floor(hits / 20));
            const rampT = Math.min(1, hits / 120);
            const baseR = Math.max(8, Math.min(28, fx(target.radiusFx)));
            const outerR = Math.round((baseR + 10 - 6 * rampT) * RENDER_SCALE);
            const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin((tick * 2 * Math.PI) / 14);
            const ringCol = stacks >= 3 ? RUNTIME_COLORS.resonanceGold.color : RUNTIME_COLORS.resonanceEmerald.color;
            const ringAlpha = reduced ? 0.42 : 0.45 + 0.35 * pulse;
            g.circle(rx, ry, outerR).stroke(gfxStroke(RENDER_SCALE, ringCol, ringAlpha));
            if (stacks >= 2) {
              const innerR = Math.max(4 * RENDER_SCALE, outerR - 4 * RENDER_SCALE);
              g.circle(rx, ry, innerR).stroke(
                gfxStroke(
                  RENDER_SCALE,
                  stacks >= 5 ? RUNTIME_COLORS.resonanceGold.color : RUNTIME_COLORS.resonanceEmerald.color,
                  ringAlpha * 0.72,
                ),
              );
            }
            const rot = (tick * 0.06) % TWO_PI;
            const tickLen = 3 * RENDER_SCALE;
            for (let k = 0; k < 4; k++) {
              const ang = rot + k * QUARTER_TURN;
              const ca = Math.cos(ang);
              const sa = Math.sin(ang);
              g.moveTo(rx + ca * (outerR - 2), ry + sa * (outerR - 2)).lineTo(rx + ca * (outerR + tickLen), ry + sa * (outerR + tickLen));
            }
            g.stroke(gfxStroke(RENDER_SCALE, RUNTIME_COLORS.resonanceGold.color, ringAlpha));
          }
        }
      }
    }
  }

  /** Gold `power_step`, weapon-tinted `power_level`, staggered `power_max`, `aoe_pulse`, and pilot-following MAX aura. */
  private drawPowerRing(r: Readonly<RingFx>): void {
    if (r.delayTicks > 0) return;
    const g = this.fxGraphics;
    const reduced = this.settings.reducedFlash;
    if (r.kind === 'power_aura') {
      if (r.pilot === -1) return;
      const p: 0 | 1 = r.pilot;
      if (!this.shipDrawn[p]) return;
      const x = Math.round(this.shipX[p] * RENDER_SCALE);
      const y = Math.round(this.shipY[p] * RENDER_SCALE);
      const pulse = reduced ? 0.5 : this.vfx.auraPulse();
      const fade = Math.min(1, (r.maxTicks - r.ageTicks) / 15);
      const auraAlpha = reduced ? Math.min(0.42, (0.3 + 0.4 * pulse) * fade) : (0.3 + 0.4 * pulse) * fade;
      g.circle(x, y, (r.maxRadius + (!reduced && pulse > 0.75 ? 1 : 0)) * RENDER_SCALE).stroke(
        gfxStroke(RENDER_SCALE, r.color, auraAlpha),
      );
      return;
    }
    const { radius, alpha: ra } = VfxSystem.ringState(r);
    const followPilot = r.kind === 'power_step' && r.pilot !== -1 && this.shipDrawn[r.pilot];
    const x = Math.round((followPilot ? this.shipX[r.pilot as 0 | 1] : r.x) * RENDER_SCALE);
    const y = Math.round((followPilot ? this.shipY[r.pilot as 0 | 1] : r.y) * RENDER_SCALE);
    const maxAlpha = reduced ? 0.45 : 0.85;
    if (r.kind === 'aoe_pulse') {
      g.circle(x, y, radius * RENDER_SCALE).stroke(gfxStroke(2 * RENDER_SCALE, r.color, Math.min(maxAlpha, ra * 0.8)));
      if (radius > 4) {
        g.circle(x, y, Math.max(2, radius - 2) * RENDER_SCALE).stroke(
          gfxStroke(RENDER_SCALE, RUNTIME_COLORS.sparkHot.color, Math.min(maxAlpha * 0.7, ra * 0.45)),
        );
      }
      return;
    }
    const width = (r.kind === 'power_step' ? 1 : 2) * RENDER_SCALE;
    g.circle(x, y, radius * RENDER_SCALE).stroke(gfxStroke(width, r.color, Math.min(maxAlpha, ra * maxAlpha)));
    if (r.kind !== 'power_step') {
      const innerMax = reduced ? 0.3 : 0.5;
      g.circle(x, y, Math.max(1, radius - 3) * RENDER_SCALE).stroke(
        gfxStroke(RENDER_SCALE, RUNTIME_COLORS.powerRingHi.color, Math.min(innerMax, ra * innerMax)),
      );
    }
  }

  // L6 (UNFILTERED, UNLIT) ───────────────────────────────────────────
  // Reuse only the active thermal zones, avoiding a full hazard scan per bullet.
  private readonly thermalZones: HazardSlot[] = [];
  private readonly thermalScales: number[] = [];

  private drawEnemyBullets(world: Readonly<WorldState>, timeAlpha: number, atlas: SpriteAtlas): void {
    const alpha = this.positionAlpha(world, timeAlpha);
    this.drawTelegraphs(world, alpha);
    const pool = this.bulletPool;
    const beamG = this.enemyBeamGraphics;
    pool.begin();
    clearGraphicsIfNonEmpty(beamG);
    const hc = this.a11y.useHighContrastBullets(this.settings.colorBlindMode) ? 1 : 0;
    // Hand-built test worlds may predate the v7 slow-field pool.
    const slowFields = (world.slowFields as Readonly<WorldState>['slowFields'] | undefined) ?? NO_SLOW_FIELDS;
    collectThermalZones(world, this.thermalZones, this.thermalScales);
    for (const b of world.pools.enemyBullets) {
      if (!b.active || b.ordnanceKind !== 'none') continue;
      if (b.isBeam || b.lengthFx > 0) {
        // Telegraphed beams render their warning line in `drawTelegraphs`; active beams render oriented capsules + emitter muzzle orb here!
        if (b.telegraphTicks > 0) continue;
        const geom = computeCapsuleBeamEndpoints(b, alpha);
        const x0 = Math.round(geom.x0 * RENDER_SCALE);
        const y0 = Math.round(geom.y0 * RENDER_SCALE);
        const x1 = Math.round(geom.x1 * RENDER_SCALE);
        const y1 = Math.round(geom.y1 * RENDER_SCALE);
        const outerW = (geom.radiusPx * 2 + (hc ? 4 : 2)) * RENDER_SCALE;
        const bodyW = geom.radiusPx * 2 * RENDER_SCALE;
        const coreW = Math.max(2, geom.radiusPx * 0.9) * RENDER_SCALE;
        const beamPulse = this.settings.reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((this.vfx.vfxTick * 2 * Math.PI) / 10);
        beamG.moveTo(x0, y0).lineTo(x1, y1).stroke(gfxStrokeRound(outerW, ENEMY_BULLET.outline, 0.96));
        beamG.moveTo(x0, y0).lineTo(x1, y1).stroke(gfxStrokeRound(bodyW, ENEMY_BULLET.body, 1));
        beamG.moveTo(x0, y0).lineTo(x1, y1).stroke(gfxStrokeRound(coreW, ENEMY_BULLET.core, 1));
        // Origin-Readability Law: pulsing emitter muzzle core + converging charge halo at (x0, y0) during active fire
        const muzzleR = (geom.radiusPx + 3.5 + 1.5 * beamPulse) * RENDER_SCALE;
        beamG.circle(x0, y0, muzzleR + 2 * RENDER_SCALE).stroke(
          gfxStroke(1.5 * RENDER_SCALE, ENEMY_BULLET.telegraph, 0.55 + 0.35 * beamPulse),
        );
        beamG.circle(x0, y0, muzzleR * 0.85).fill(gfxFill(ENEMY_BULLET.body, 0.95));
        beamG.circle(x0, y0, Math.max(2.5, geom.radiusPx * 0.75) * RENDER_SCALE).fill(gfxFill(ENEMY_BULLET.core, 1));
        // Dual-source Energy Tether (S4 Twin-Hull): mirror emitter orb at (x1, y1)
        if (b.secondarySourceEnemyUid >= 0) {
          beamG.circle(x1, y1, muzzleR + 2 * RENDER_SCALE).stroke(
            gfxStroke(1.5 * RENDER_SCALE, ENEMY_BULLET.telegraph, 0.55 + 0.35 * beamPulse),
          );
          beamG.circle(x1, y1, muzzleR * 0.85).fill(gfxFill(ENEMY_BULLET.body, 0.95));
          beamG.circle(x1, y1, Math.max(2.5, geom.radiusPx * 0.75) * RENDER_SCALE).fill(gfxFill(ENEMY_BULLET.core, 1));
        }
        continue;
      }
      const animFrame = enemyBulletAnimFrame(world.tick, timeAlpha, this.settings.reducedFlash);
      const id = enemyBulletSpriteId(b.shape, b.radiusFx, hc === 1, animFrame);
      // Refit v2 slow fields: interpolate along the scaled step; a faint cool L5 underlay sits under the L6 sprite.
      let slowBps = b.telegraphTicks > 0 ? 10_000 : slowFieldScaleAt(slowFields, b.x, b.y);
      if (b.telegraphTicks <= 0) {
        for (let i = 0; i < this.thermalZones.length; i++) {
          if (insideThermalZone(this.thermalZones[i]!, b.x, b.y)) slowBps = Math.min(slowBps, this.thermalScales[i]!);
        }
      }
      const bx = fx(b.x - scaleBps(b.vx, slowBps) * (1 - alpha));
      const by = fx(b.y - scaleBps(b.vy, slowBps) * (1 - alpha));
      if (slowBps < 10_000) drawSlowedBulletUnderlay(this.fxGraphics, Math.round(bx * RENDER_SCALE), Math.round(by * RENDER_SCALE), fx(b.radiusFx), RENDER_SCALE);
      const s = this.place(pool, atlas, id, bx, by);
      if (b.shape === 'needle') {
        s.rotation = b.vx !== 0 || b.vy !== 0 ? faceVelocity(b.vx, b.vy * this.root.scale.y) : (b.angleAng / 1024) * Math.PI * 2 - QUARTER_TURN;
      }
      if (b.telegraphTicks > 0) {
        // Under `reducedFlash`, non-beam bullet telegraphs hold steady readable opacity instead of rapid blinking!
        s.alpha = this.settings.reducedFlash ? 0.55 : ((world.tick >> 1) & 1) === 0 ? 0.55 : 0.3;
      }
    }
    pool.end();
  }

  private isInRangeOfPilot(world: Readonly<WorldState>, oxFx: number, oyFx: number, rangeFx: number): boolean {
    const rSq = rangeFx * rangeFx;
    for (const p of world.players) {
      if (!isDrawnPilot(p)) continue;
      const dx = p.x - oxFx;
      const dy = p.y - oyFx;
      if (dx * dx + dy * dy <= rSq) return true;
    }
    return false;
  }

  private drawTelegraphRing(g: Graphics, lx: number, ly: number, timer: number, large: boolean): void {
    // Amber/white converging corner brackets + small charge pip (stays strictly outside the enemy-bullet magenta band).
    const progress = 1 - (timer - 1) / TELEGRAPH_WINDOW_TICKS;
    const rx = Math.round(lx * RENDER_SCALE);
    const ry = Math.round(ly * RENDER_SCALE);
    const minR = large ? 6 : 4;
    const spanR = large ? 8 : 5;
    const rad = Math.round((minR + (1 - progress) * spanR) * RENDER_SCALE);
    const arm = (large ? 4 : 3) * RENDER_SCALE;
    const bracketCol = timer <= 4 ? FX.flashWhite : V04_PRESENTATION.cautionAmber;
    const alpha = 0.4 + 0.5 * progress;
    g.moveTo(rx - rad, ry - rad + arm).lineTo(rx - rad, ry - rad).lineTo(rx - rad + arm, ry - rad)
      .moveTo(rx + rad - arm, ry - rad).lineTo(rx + rad, ry - rad).lineTo(rx + rad, ry - rad + arm)
      .moveTo(rx - rad, ry + rad - arm).lineTo(rx - rad, ry + rad).lineTo(rx - rad + arm, ry + rad)
      .moveTo(rx + rad - arm, ry + rad).lineTo(rx + rad, ry + rad).lineTo(rx + rad, ry + rad - arm)
      .stroke(gfxStroke(RENDER_SCALE, bracketCol, alpha));
    g.circle(rx, ry, (1.2 + progress * (large ? 1.8 : 1.0)) * RENDER_SCALE).fill(
      gfxFill(bracketCol, 0.45 + 0.45 * progress),
    );
  }

  /**
   * Pre-shot converging magenta telegraphs on `L6a_Telegraphs` (using `ENEMY_BULLET.telegraph`
   * directly, never `RUNTIME_COLORS`) for on-screen enemies & active Boss Colossus parts whose
   * `attackTimers` are <= `TELEGRAPH_WINDOW_TICKS` (12 ticks) while a drawn pilot is in range.
   */
  private drawTelegraphs(world: Readonly<WorldState>, alpha: number): void {
    const g = this.telegraphGraphics;
    clearGraphicsIfNonEmpty(g);

    // Origin-Readability Law: oriented beam telegraphs, pulsing emitter muzzle/charge halos & sweep-arc indicators
    // ALWAYS render ABOVE `!shipDrawn` so players never miss a charging beam during respawn or death!
    const chargePulse = this.settings.reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((this.vfx.vfxTick * 2 * Math.PI) / 10);
    for (const b of world.pools.enemyBullets) {
      if (!b.active || b.ordnanceKind !== 'none' || b.telegraphTicks <= 0) continue;
      if (!b.isBeam && b.lengthFx <= 0) continue;
      const geom = computeCapsuleBeamEndpoints(b, alpha);
      const x0 = Math.round(geom.x0 * RENDER_SCALE);
      const y0 = Math.round(geom.y0 * RENDER_SCALE);
      const x1 = Math.round(geom.x1 * RENDER_SCALE);
      const y1 = Math.round(geom.y1 * RENDER_SCALE);
      const pulse = this.settings.reducedFlash ? 0.72 : ((world.tick >> 1) & 1) === 0 ? 0.8 : 0.45;
      const urgent = b.telegraphTicks <= 4;
      drawBeamEdges(g, x0, y0, x1, y1, geom.radiusPx * RENDER_SCALE);
      g.moveTo(x0, y0).lineTo(x1, y1).stroke(gfxStrokeRound(2 * RENDER_SCALE, ENEMY_BULLET.telegraph, urgent ? 0.92 : pulse));
      // Pulsing emitter muzzle core + converging charge halo at (x0, y0)
      const chargeR = (4 + Math.min(10, b.telegraphTicks * 0.45) + 1.5 * chargePulse) * RENDER_SCALE;
      g.circle(x0, y0, chargeR).stroke(
        gfxStroke(1.5 * RENDER_SCALE, ENEMY_BULLET.telegraph, urgent ? 0.95 : 0.55 + 0.35 * chargePulse),
      );
      g.circle(x0, y0, (urgent ? 4.5 : 3.5) * RENDER_SCALE).fill(gfxFill(ENEMY_BULLET.body, urgent ? 0.95 : 0.78));
      g.circle(x0, y0, (urgent ? 2.5 : 1.8) * RENDER_SCALE).fill(gfxFill(ENEMY_BULLET.core, 0.95));
      // Explicit sweep-arc indicator when `beamAngVelAng !== 0`
      if (b.beamAngVelAng !== 0) {
        const baseRad = (b.angleAng / 1024) * TWO_PI;
        const sweepDir = b.beamAngVelAng > 0 ? 1 : -1;
        const sweepSpan = Math.min(Math.PI * 0.5, Math.max(0.28, (Math.abs(b.beamAngVelAng) * 32 * TWO_PI) / 1024));
        const endRad = baseRad + sweepDir * sweepSpan;
        const arcR = Math.min(54, Math.max(22, Math.hypot(geom.x1 - geom.x0, geom.y1 - geom.y0) * 0.35)) * RENDER_SCALE;
        const startA = sweepDir > 0 ? baseRad : endRad;
        const endA = sweepDir > 0 ? endRad : baseRad;
        g.moveTo(x0 + Math.cos(startA) * arcR, y0 + Math.sin(startA) * arcR)
          .arc(x0, y0, arcR, startA, endA)
          .stroke(gfxStroke(1.5 * RENDER_SCALE, ENEMY_BULLET.telegraph, 0.78));
        // Directional arrow tip at sweep end
        const tipX = x0 + Math.cos(endRad) * arcR;
        const tipY = y0 + Math.sin(endRad) * arcR;
        const tang = endRad + sweepDir * (Math.PI * 0.5);
        g.moveTo(tipX, tipY)
          .lineTo(tipX - Math.cos(tang - 0.55) * 6 * RENDER_SCALE, tipY - Math.sin(tang - 0.55) * 6 * RENDER_SCALE)
          .moveTo(tipX, tipY)
          .lineTo(tipX - Math.cos(tang + 0.55) * 6 * RENDER_SCALE, tipY - Math.sin(tang + 0.55) * 6 * RENDER_SCALE)
          .stroke(gfxStrokeRound(1.5 * RENDER_SCALE, ENEMY_BULLET.core, 0.9));
      }
    }

    if (!this.shipDrawn[0] && !this.shipDrawn[1]) return;

    // Regular on-screen enemies
    const scrollSpeedFx = world.timeline.scrollSpeedFx;
    for (const en of world.pools.enemies) {
      if (!en.active || en.bossPartId !== null || en.enemyId === null) continue;
      const def = ENEMIES[en.enemyId];
      if (!def || def.attacks.length === 0) continue;
      const motion = this.enemyMotion.sample(en, world.tick);
      const ex = interpEnemyX(en, alpha, motion);
      const ey = interpEnemyY(en, scrollSpeedFx, alpha, motion);
      if (ex < -8 || ex > PLAYFIELD_W + 8 || ey < -8 || ey > PLAYFIELD_H + 8) continue;
      let soonest = TELEGRAPH_WINDOW_TICKS + 1;
      for (let i = 0; i < def.attacks.length; i++) {
        const t = en.attackTimers[i];
        const atk = def.attacks[i];
        if (t === undefined || atk === undefined || t <= 0 || t > TELEGRAPH_WINDOW_TICKS) continue;
        if (t < soonest && this.isInRangeOfPilot(world, en.x, en.y, atk.rangeFx)) soonest = t;
      }
      if (soonest <= TELEGRAPH_WINDOW_TICKS) this.drawTelegraphRing(g, ex, ey, soonest, false);
    }

    // Active Boss core(s) & parts (data-driven via `BossVisualSpec`, only once entry is complete)
    const boss = world.boss;
    if (boss.active && !boss.defeated && !boss.timedOut && boss.entryRemainingTicks === 0 && boss.bossId !== null) {
      const bossDef = BOSSES[boss.bossId];
      if (!bossDef) return;
      const bossSpec = getBossVisualSpec(boss.bossId);
      const bx = interpBossCoord(boss.x, boss.vx, alpha);
      const by = interpBossCoord(boss.y, boss.vy, alpha);
      const phase = bossDef.phases[boss.phaseIndex];
      if (phase) {
        let soonestCore = TELEGRAPH_WINDOW_TICKS + 1;
        for (let i = 0; i < phase.coreAttacks.length; i++) {
          const t = boss.attackTimers[i];
          const atk = phase.coreAttacks[i];
          if (t === undefined || atk === undefined || t <= 0 || t > TELEGRAPH_WINDOW_TICKS) continue;
          if (t < soonestCore && this.isInRangeOfPilot(world, boss.x, boss.y, atk.rangeFx)) soonestCore = t;
        }
        if (soonestCore <= TELEGRAPH_WINDOW_TICKS) {
          if (bossSpec && bossSpec.cores.length > 0) {
            const dormantSingleCore = bossSpec.cores.length === 1 && boss.coreUid === -1 && boss.coreHpSub > 0;
            for (let c = 0; c < bossSpec.cores.length; c++) {
              const coreSpec = bossSpec.cores[c]!;
              const liveCore = this.vfx.living.boss.cores[c];
              if (!coreSpec.emitsTelegraph || (liveCore && !liveCore.alive && !dormantSingleCore)) continue;
              let cx = bx + coreSpec.offsetX;
              let cy = by + coreSpec.offsetY;
              for (let ei = 0; ei < world.pools.enemies.length; ei++) {
                const slot = world.pools.enemies[ei]!;
                if (slot.active && slot.bossPartId === coreSpec.corePartId) {
                  cx = bx + (slot.x - boss.x) / FX_SCALE;
                  cy = by + (slot.y - boss.y) / FX_SCALE;
                  break;
                }
              }
              this.drawTelegraphRing(g, cx, cy, soonestCore, true);
            }
          } else {
            this.drawTelegraphRing(g, bx, by, soonestCore, true);
          }
        }
      }

      for (const en of world.pools.enemies) {
        if (!en.active || en.bossPartId === null) continue;
        if (en.uid === boss.coreUid || boss.coreUids.includes(en.uid)) continue;
        let partDef = null;
        for (let p = 0; p < bossDef.parts.length; p++) {
          const candidate = bossDef.parts[p];
          if (candidate && candidate.id === en.bossPartId) {
            partDef = candidate;
            break;
          }
        }
        if (!partDef || partDef.attacks.length === 0) continue;
        let soonestPart = TELEGRAPH_WINDOW_TICKS + 1;
        for (let i = 0; i < partDef.attacks.length; i++) {
          const t = en.attackTimers[i];
          const atk = partDef.attacks[i];
          if (t === undefined || atk === undefined || t <= 0 || t > TELEGRAPH_WINDOW_TICKS) continue;
          if (t < soonestPart && this.isInRangeOfPilot(world, en.x, en.y, atk.rangeFx)) soonestPart = t;
        }
        if (soonestPart <= TELEGRAPH_WINDOW_TICKS) {
          const tx = bx + (en.x - boss.x) / FX_SCALE;
          const ty = by + (en.y - boss.y) / FX_SCALE;
          this.drawTelegraphRing(g, tx, ty, soonestPart, false);
        }
      }
    }
  }

  // L7 (UNFILTERED, UNLIT) ───────────────────────────────────────────
  /**
   * Dynamic L7 `Graphics` (IMPLEMENTATION_PLAN_V0.7 §3.2): true-scale hitbox core disc
   * (`pilotHitboxRadiusFx(p) / 256` = `1.50..2.25 px`) with crisp P1/P2 rim, the 45-tick calibration pulse
   * (driven by `VfxSystem` on the `status → 'Alive'` edge / `sector_start`, never by `iFrames`), Precision
   * Dodge Focus corner brackets at `r + 4 px`, dynamic shield rings (`max(13, halfSpanPx + 3)` and `+2` for
   * the second charge) and the dashed graze ring at `effectiveGrazeRadiusFx(p) / 256` (`16..24 px`).
   */
  private drawHitboxes(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const g = this.hitboxGraphics;
    clearGraphicsIfNonEmpty(g);
    const reduced = this.settings.reducedFlash;
    const dancePoses = this.pilotPoses(world, alpha);
    for (const p of world.players) {
      if (!isDrawnPilot(p)) continue;
      const pose = dancePoses[p.pilot]!;
      // Hide L7 hitboxes, graze rings & shield halos cleanly during Stage 1 runway takeoff rollout
      // (so the halo never bleeds over the foreground blast wall) and once Victory Dance implosion lock starts.
      if (pose.hideHitboxAndRings || world.timeline.takeoffTicksRemaining > 0) continue;
      const lx = pose.overrideActive ? pose.x : fx(p.prevX + (p.x - p.prevX) * alpha);
      const ly = pose.overrideActive ? pose.y : fx(p.prevY + (p.y - p.prevY) * alpha);
      const rx = Math.round(lx * RENDER_SCALE);
      const ry = Math.round(ly * RENDER_SCALE);
      const focus = (p.prevInputMask & INPUT_BIT.FOCUS) !== 0;
      const hull = PLANE_HULLS[p.weaponId];
      const v8Rings = this.v8PlayerRingGeometry(p, atlas);

      // Shield rings sized to the plane's wingspan (2-shield Bulwark / `sys_hull_heavy_plating` adds ring 2 at +2 px).
      // 1 vs 2 charges must read at a glance: ring 2 is near-full strength and a crisp charge-pip row sits on
      // the 12 o'clock apex of ring 1 (one pip per held charge, never confused with the graze dashes).
      if (p.shieldCharges > 0) {
        const ring1 = v8Rings ? Math.max(v8Rings.shieldRadius, hull.halfSpanPx + 3) : Math.max(13, hull.halfSpanPx + 3);
        const ring2 = ring1 + (v8Rings ? v8Rings.shieldOuterRadius - v8Rings.shieldRadius : 2);
        // p6: match P2's cool white/steel + cyan livery
        const shieldCol = v8Rings && p.pilot === 1 ? 0x3ad4f5 : RUNTIME_COLORS.shieldHalo.color;
        // end p6
        if (v8Rings) {
          const r1 = ring1 * RENDER_SCALE;
          const ha = v8Rings.shieldArcHalfAngle;
          g.moveTo(rx + Math.cos(-ha) * r1, ry + Math.sin(-ha) * r1)
            .arc(rx, ry, r1, -ha, ha)
            .moveTo(rx + Math.cos(Math.PI - ha) * r1, ry + Math.sin(Math.PI - ha) * r1)
            .arc(rx, ry, r1, Math.PI - ha, Math.PI + ha)
            .stroke(gfxStroke(RENDER_SCALE, shieldCol, 0.6));
          const pipSize = 2 * RENDER_SCALE;
          const pipHalf = RENDER_SCALE;
          const dx1 = Math.cos(ha) * r1;
          const dy1 = Math.sin(ha) * r1;
          g.rect(Math.round(rx + dx1 - pipHalf), Math.round(ry - dy1 - pipHalf), pipSize, pipSize)
            .rect(Math.round(rx - dx1 - pipHalf), Math.round(ry - dy1 - pipHalf), pipSize, pipSize)
            .fill(gfxFill(shieldCol, 0.92));
          if (p.shieldCharges > 1) {
            const r2 = ring2 * RENDER_SCALE;
            const ha2 = v8Rings.shieldOuterArcHalfAngle;
            g.moveTo(rx + Math.cos(-ha2) * r2, ry + Math.sin(-ha2) * r2)
              .arc(rx, ry, r2, -ha2, ha2)
              .moveTo(rx + Math.cos(Math.PI - ha2) * r2, ry + Math.sin(Math.PI - ha2) * r2)
              .arc(rx, ry, r2, Math.PI - ha2, Math.PI + ha2)
              .stroke(gfxStroke(RENDER_SCALE, shieldCol, 0.42));
            const dx2 = Math.cos(ha2) * r2;
            const dy2 = Math.sin(ha2) * r2;
            g.rect(Math.round(rx + dx2 - pipHalf), Math.round(ry - dy2 - pipHalf), pipSize, pipSize)
              .rect(Math.round(rx - dx2 - pipHalf), Math.round(ry - dy2 - pipHalf), pipSize, pipSize)
              .fill(gfxFill(shieldCol, 0.92));
          }
        } else {
          g.circle(rx, ry, ring1 * RENDER_SCALE).stroke(gfxStroke(RENDER_SCALE, shieldCol, 0.6));
          if (p.shieldCharges > 1) {
            g.circle(rx, ry, ring2 * RENDER_SCALE).stroke(gfxStroke(RENDER_SCALE, shieldCol, 0.42));
          }
          const pips = Math.min(2, p.shieldCharges);
          const pipY = ry - (pips > 1 ? ring2 : ring1) * RENDER_SCALE - RENDER_SCALE;
          for (let k = 0; k < pips; k++) {
            const pipX = rx + (pips > 1 ? (k === 0 ? -3 : 1) : -1) * RENDER_SCALE;
            g.rect(pipX, pipY, 2 * RENDER_SCALE, 2 * RENDER_SCALE);
          }
          g.fill(gfxFill(shieldCol, 0.92));
        }
      }

      const r = pilotHitboxRadiusFx(p) / FX_SCALE;
      const rPx = r * RENDER_SCALE;
      if (focus) {
        // Dashed graze ring at the pilot's effective graze radius (Graze Radar widens it)
        const radiusFx = hasSystemFlag(p, SYS_FLAG.KNIFE_EDGE) ? SYSTEM_MODULE_PARAMS.knifeEdgeGrazeRadiusFx : effectiveGrazeRadiusFx(p);
        const grazeR = (radiusFx / FX_SCALE) * RENDER_SCALE;
        // Dark under-track keeps the dashes legible over bright terrain / explosions.
        g.circle(rx, ry, grazeR).stroke(gfxStroke(2 * RENDER_SCALE, HUD.pipOutline, 0.26));
        const dashArc = TWO_PI / (GRAZE_RING_DASHES * 2);
        const spin = reduced ? 0 : (this.vfx.vfxTick * 0.02) % TWO_PI;
        for (let k = 0; k < GRAZE_RING_DASHES; k++) {
          const a0 = spin + k * 2 * dashArc;
          g.moveTo(rx + Math.cos(a0) * grazeR, ry + Math.sin(a0) * grazeR).arc(rx, ry, grazeR, a0, a0 + dashArc);
        }
        g.stroke(gfxStroke(RENDER_SCALE, HUD.graze, reduced ? 0.66 : 0.72));

        // Crisp 4-corner Precision Dodge brackets hugging the true hitbox at `r + 4 px`
        const br = Math.round((r + 4) * RENDER_SCALE);
        const arm = 2 * RENDER_SCALE;
        const bAlpha = reduced ? 0.72 : 0.86;
        // p6: match P2's cool cyan identity on focus brackets
        const bCol = v8Rings && p.pilot === 1 ? 0x58e4ff : RUNTIME_COLORS.focusBracket.color;
        // end p6
        g.moveTo(rx - br, ry - br + arm).lineTo(rx - br, ry - br).lineTo(rx - br + arm, ry - br)
          .moveTo(rx + br - arm, ry - br).lineTo(rx + br, ry - br).lineTo(rx + br, ry - br + arm)
          .moveTo(rx - br, ry + br - arm).lineTo(rx - br, ry + br).lineTo(rx - br + arm, ry + br)
          .moveTo(rx + br - arm, ry + br).lineTo(rx + br, ry + br).lineTo(rx + br, ry + br - arm)
          .stroke(gfxStroke(RENDER_SCALE, bCol, bAlpha));
      }

      // 45-tick calibration pulse (respawn / sector start): an expanding rim ring that collapses onto the core
      const pulse = this.vfx.hitboxCalibrationPulse(p.pilot);
      if (pulse > 0) {
        const ringR = rPx + (reduced ? 3 : 2 + 10 * pulse) * RENDER_SCALE;
        const pulseAlpha = reduced ? 0.6 : 0.35 + 0.55 * pulse;
        g.circle(rx, ry, ringR).stroke(gfxStroke(RENDER_SCALE, HUD.hitboxCore, pulseAlpha));
        // 4 calibration ticks converging on the true hitbox with the ring (pixel-snapped crosshair)
        const tIn = Math.round(ringR + RENDER_SCALE);
        const tOut = tIn + 2 * RENDER_SCALE;
        g.moveTo(rx - tOut, ry).lineTo(rx - tIn, ry)
          .moveTo(rx + tIn, ry).lineTo(rx + tOut, ry)
          .moveTo(rx, ry - tOut).lineTo(rx, ry - tIn)
          .moveTo(rx, ry + tIn).lineTo(rx, ry + tOut)
          .stroke(gfxStroke(RENDER_SCALE, HUD.hitboxCore, pulseAlpha));
      }

      if (focus || pulse > 0 || this.settings.alwaysShowHitbox) {
        // p6: cool deep teal hitbox rim for P2
        const rim = p.pilot === 0 ? HUD.hitboxP1Rim : v8Rings ? 0x0c4a62 : HUD.hitboxP2Rim;
        // end p6
        g.circle(rx, ry, rPx + RENDER_SCALE * 0.5).stroke(gfxStroke(RENDER_SCALE, rim, 1));
        g.circle(rx, ry, rPx).fill(gfxFill(HUD.hitboxCore, 1));
      }
    }
  }

  /** Draw a floating stencil arcade banner (L5 combat alerts or L8 WARNING!/SECTOR CLEAR). */
  private drawArcadeBanner(view: ActiveBannerView, g: Graphics, pool: SpritePool): void {
    drawV8FloatBanner(view, g, pool, (text, color, scale) => this.textTexture(text, color, scale));
  }

  // L8 (UNFILTERED, UNSHAKEN) ────────────────────────────────────────
  private drawHud(frame: RenderFrameInput): void {
    const pool = this.hudPool;
    const g = this.hudGraphics;
    pool.begin();
    clearGraphicsIfNonEmpty(g);
    const rings = this.vfx.rings;
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i]!;
      if (!r.active || r.kind !== 'shatter') continue;
      const { radius, alpha: ra } = VfxSystem.ringState(r);
      const rx = Math.round(r.x * RENDER_SCALE);
      const ry = Math.round(r.y * RENDER_SCALE);
      g.circle(rx, ry, radius * RENDER_SCALE).stroke(
        gfxStroke(2 * RENDER_SCALE, RUNTIME_COLORS.shatterRing.color, ra * 0.8),
      );
      g.circle(rx, ry, Math.max(1, radius - 2) * RENDER_SCALE).stroke(
        gfxStroke(RENDER_SCALE, RUNTIME_COLORS.shatterCore.color, ra),
      );
    }
    // Zero-bullet ceremonial arcade banners (`boss_warning` ONLY when bullet-clear, `sector_clear`) on L8 upper-mid band
    const hasLiveBullets = hasActiveEnemyBullets(frame.world);
    const l8Banner = this.vfx.banners.getLayerBanner('L8_InWorldHUD', this.settings.reducedFlash, hasLiveBullets);
    if (l8Banner) {
      this.drawArcadeBanner(l8Banner, g, pool);
    }
    const suppressLegacyBanner = l8Banner !== null || this.vfx.banners.isBossWarningActive();
    const callouts = this.vfx.callouts;
    for (let i = 0; i < callouts.length; i++) {
      const c = callouts[i]!;
      if (!c.active || c.layer !== 'L8_InWorldHUD') continue;
      if (c.banner && suppressLegacyBanner) continue;
      // Strictly respect `settings.reducedFlash` (zero unconditional blink!).
      if (c.banner && !this.settings.reducedFlash && ((c.ageTicks >> 3) & 1) === 1) continue;
      const texScale: 1 | 2 = c.scale >= 2 ? 2 : 1;
      const s = pool.next(this.textTexture(c.text, c.color, texScale));
      const minY = frame.world.boss.active ? 28 + Math.ceil(6 * c.scale) : 0;
      const cy = c.banner ? c.y : Math.max(minY, c.y); // a6 (end a6)
      s.position.set(Math.round(c.x * RENDER_SCALE), Math.round(cy * RENDER_SCALE));
      if (texScale === 1 && c.scale !== 1) {
        s.scale.set(c.scale, c.scale);
      }
      const fade = c.banner ? 1 : Math.min(1, ((c.maxTicks - c.ageTicks) / c.maxTicks) * 3);
      s.alpha = fade;
    }
    if (this.coverageOverlay) {
      // Throttle F3 coverage readout text texture refresh to ~4 Hz (every 15 ticks or on toggle)
      // so the 96-entry text cache does not thrash every frame.
      if (
        this.lastCoverageHudText === '' ||
        frame.world.tick < this.lastCoverageHudTick ||
        frame.world.tick - this.lastCoverageHudTick >= 15
      ) {
        this.lastCoverageHudTick = frame.world.tick;
        const cov = this.lastCoverage;
        this.lastCoverageHudText = `COV ${(cov.coverageRatio * 100).toFixed(1)}% ${cov.coveredPx}`;
      }
      const s = pool.next(this.textTexture(this.lastCoverageHudText, RUNTIME_COLORS.debugReadout.color));
      s.anchor.set(1, 0);
      s.position.set(RENDER_W - 2 * RENDER_SCALE, 2 * RENDER_SCALE);
    }
    this.latencyMarker.visible = this.latencyMarkerEnabled && frame.inputFrame === true;
    pool.end();
  }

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
    this.prefetchedSectorId = null;
    this.prefetchedTileData = null;
    this.prefetchedTilePromise = null;
    this.terrainHook?.destroy?.();
    this.terrainHook = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    for (const id of FILTERED_LAYERS) {
      this.layers[id].filters = null;
      setFilterArea(this.layers[id], null);
    }
    this.l2GroundAndBoss.filters = null;
    setFilterArea(this.l2GroundAndBoss, null);
    this.l2GroundFlash.filters = null;
    setFilterArea(this.l2GroundFlash, null);
    this.l2AirShadows.filters = null;
    setFilterArea(this.l2AirShadows, null);
    this.l2MidAirClouds.filters = null;
    setFilterArea(this.l2MidAirClouds, null);
    this.sceneRenderOpts.target = null;
    this.presentSprite.filters = null;
    this.presentSprite.texture = Texture.EMPTY;
    this.sharpBilinearFilter?.setSourceTexture(null);
    this.l0LightFilter?.destroy();
    this.l0LightFilter = null;
    this.l2aLightFilter?.destroy();
    this.l2aLightFilter = null;
    this.l3LightFilter?.destroy();
    this.l3LightFilter = null;
    this.sharpBilinearFilter?.destroy();
    this.sharpBilinearFilter = null;
    // c1
    this.crtPresentFilter?.setSourceTexture(null);
    this.crtPresentFilter?.destroy();
    this.crtPresentFilter = null;
    this.crtActive = false;
    // end c1
    this.sceneRT?.destroy(true);
    this.sceneRT = null;
    this.presentStage.destroy({ children: true });
    this.a11y.destroy();
    const app = this.app;
    this.app = null;
    if (app) {
      app.stage.removeChild(this.root);
    }
    this.clearSectorSpritePools();
    this.groundFxPool.clearTextures();
    this.groundSmokePool.clearTextures();
    this.playerPool.clearTextures();
    this.playerShotPool.clearTextures();
    this.playerMuzzlePool.clearTextures();
    this.playerFireEmissivePool.clearTextures();
    this.waterDebrisPool.clearTextures();
    this.hazardWallPool.clearTextures();
    this.fxPool.clearTextures();
    this.fxEmissivePool.clearTextures();
    this.l5BannerPool.clearTextures();
    this.bulletPool.clearTextures();
    this.hudPool.clearTextures();
    this.cloudPool.clearTextures();
    this.terrainPool.clearTextures();
    this.destroyBossDynamicTextures();
    this.slagFragments.clear();
    this.napalmHazardScroll.clear();
    this.playerFireSprite.texture = Texture.EMPTY;
    this.playerFireCropTex?.destroy(false);
    this.playerFireCropTex = null;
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

function setFilterArea(c: Container, area: Rectangle | null): void {
  // PixiJS v8 Container.filterArea runtime accepts null to clear custom filter bounds
  c.filterArea = area as unknown as Rectangle;
}

// Read-only mirror of stageMechanics.trophyThermalSlowBpsAt. Render cannot import sim systems.
function insideThermalZone(h: Readonly<HazardSlot>, x: number, y: number, pad = 0): boolean {
  return h.shape === 'rect'
    ? Math.abs(x - h.x) <= h.halfWFx + pad && Math.abs(y - h.y) <= h.halfHFx + pad
    : fxWithinRadius(x, y, h.x, h.y, h.radiusFx + pad);
}

function collectThermalZones(world: Readonly<WorldState>, zones: HazardSlot[], scales: number[]): void {
  zones.length = scales.length = 0;
  const kiln = CONTENT_REGISTRY.trophyBoons.trophy_kiln_heart;
  for (const p of world.players) {
    if (!p.active) continue;
    const value = trophyBoonMagnitude(p, kiln.bit, kiln);
    if (!value) continue;
    for (const h of world.pools.hazards) {
      if (!h.active || h.telegraphTicks > 0) continue;
      const own = h.kind === 'napalm' || h.kind === 'shatter_pulse';
      const slag = h.kind === 'slag_pool' || h.kind === 'slag_jet';
      if (own ? h.pilot !== p.pilot : !slag || !insideThermalZone(h, p.x, p.y, 96 * FX_SCALE)) continue;
      zones.push(h);
      scales.push(Math.max(SLOW_FIELD_MIN_SCALE_BPS, value));
    }
  }
}

const NO_SLOW_FIELDS: Readonly<WorldState>['slowFields'] = [];

function isDrawnPilot(p: Readonly<PlayerState>): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb');
}
