/**
 * Fire Sharker v1.0 — Hybrid Core + Per-Sector Native 2× Hi-Bit Procedural Sprite Bakery.
 *
 * ZERO PixiJS / DOM imports: separates cold-boot Core sprites (`bakeCoreSprites`,
 * `includeNormals: false` by default, dropping legacy `tile_s1_*` fallback tiles) from
 * lazy per-sector packs (`bakeSectorPack(sectorId)`, `includeNormals: false` by default).
 *
 * Every legacy `SpriteId`, `bakeProceduralSprites()`, anchor, and socket constant is preserved
 * for seamless drop-in compatibility with headless Vitest audits and readability tests.
 */
import type { BiomeSectorId } from '../biomes';
import type { RenderLayerId } from '../palette';
import {
  AIRFRAME_PROPULSION,
  AIRFRAME_WING_POD_SOCKETS,
  BANK_TRANSFORMS,
  airframeSpriteId,
  bakeAirframeLivery2x,
  bakeAirframeSprites2x,
  bankSideScale,
  paintAirframe,
  type AirframePropulsionSpec,
  type AirframeShortKey,
  type AirframeSpriteId,
  type BankIdx,
  type BankSuffix,
  type BankTransform,
  type PilotIndex,
} from './bakery/airframes';
import {
  BOSS_S1_CORE_CENTER_2X,
  BOSS_S1_SCAR_SIZE_2X,
  BOSS_S1_TREAD_SIZE_2X,
  BOSS_S1_TURRET_SOCKETS_2X,
  bakeBossS1Sprites2x,
} from './bakery/bossS1';
import { bakeEnemySprites2x } from './bakery/enemies';
import type { BakeOptions, BakedSprite2x } from './bakery/px2x';
import { bakeTerrainAndFxSprites2x } from './bakery/terrainAndFx';
import { bakeWeaponSprites2x } from './bakery/weapons';

export {
  AIRFRAME_PROPULSION,
  AIRFRAME_WING_POD_SOCKETS,
  BANK_TRANSFORMS,
  BOSS_S1_CORE_CENTER_2X,
  BOSS_S1_SCAR_SIZE_2X,
  BOSS_S1_TREAD_SIZE_2X,
  BOSS_S1_TURRET_SOCKETS_2X,
  airframeSpriteId,
  bakeAirframeLivery2x,
  bankSideScale,
  paintAirframe,
  type AirframePropulsionSpec,
  type AirframeShortKey,
  type AirframeSpriteId,
  type BakeOptions,
  type BankIdx,
  type BankSuffix,
  type BankTransform,
  type PilotIndex,
};

// ─────────────────────────────────────────────────────────────────────────────
// Partitioned v1.0 Sprite Manifests (Core 145 + Sector 1 46 + Fallback Tiles 8 = 199)
// ─────────────────────────────────────────────────────────────────────────────

/** Legacy S1 fallback terrain tiles (excluded from runtime Core bake; kept for legacy/readability audits). */
export const FALLBACK_TILE_SPRITE_IDS = [
  'tile_s1_grass_0',
  'tile_s1_grass_1',
  'tile_s1_grass_2',
  'tile_s1_road_v',
  'tile_s1_road_bend',
  'tile_s1_river_0',
  'tile_s1_river_1',
  'tile_s1_bridge',
] as const;

/** Sector 1 Pack sprites (baked lazily by `bakeSectorPack('sec_1_emerald_foothills')`, packs into 1024×512). */
export const SECTOR_1_SPRITE_IDS = [
  // L2 — Boss Siege-Tank Colossus (20; split 34×144 treads & 82×136 scars)
  'boss_s1_hull',
  'boss_s1_treads_0',
  'boss_s1_treads_1',
  'boss_s1_treads_2',
  'boss_s1_treads_3',
  'boss_s1_hull_scar_1',
  'boss_s1_hull_scar_2',
  'boss_s1_hull_scar_3',
  'boss_s1_hulk_split',
  'boss_s1_turret_fl',
  'boss_s1_turret_fr',
  'boss_s1_turret_rl',
  'boss_s1_turret_rr',
  'boss_s1_turret_wreck',
  'boss_s1_turret_wreck_1',
  'boss_s1_core_bay',
  'boss_s1_shutter_left',
  'boss_s1_shutter_right',
  'boss_s1_core_locked',
  'boss_s1_core_exposed',
  // L2/L3 — Sector 1 Ground & Air Enemies (18)
  'enemy_infantry',
  'enemy_infantry_1',
  'enemy_tank_light',
  'enemy_tank_light_turret',
  'enemy_tank_heavy',
  'enemy_tank_heavy_turret',
  'enemy_bunker_closed',
  'enemy_bunker_half',
  'enemy_bunker_open',
  'enemy_aa_turret',
  'enemy_aa_turret_gun',
  'enemy_fuel_depot',
  'enemy_bomb_depot',
  'enemy_supply_convoy',
  'enemy_fighter_scout',
  'enemy_flank_interceptor',
  'enemy_missile_corvette',
  'enemy_heavy_gunship',
  // L1/L2 — Sector 1 Charred Husks & Armored Freight Train (8)
  'husk_tank_light',
  'husk_tank_heavy',
  'husk_bunker',
  'husk_depot',
  'husk_convoy',
  'train_loco',
  'train_flatcar_0',
  'train_flatcar_1',
] as const;

/** Universal Core Atlas sprites (baked once at startup, packs into 1024×1024). */
export const CORE_SPRITE_IDS = [
  // L3 — 4 Hangar Airframes × 2 Pilots × 5 Banks (40)
  'airframe_balanced_p1_bm2',
  'airframe_balanced_p1_bm1',
  'airframe_balanced_p1_b0',
  'airframe_balanced_p1_bp1',
  'airframe_balanced_p1_bp2',
  'airframe_balanced_p2_bm2',
  'airframe_balanced_p2_bm1',
  'airframe_balanced_p2_b0',
  'airframe_balanced_p2_bp1',
  'airframe_balanced_p2_bp2',
  'airframe_interceptor_p1_bm2',
  'airframe_interceptor_p1_bm1',
  'airframe_interceptor_p1_b0',
  'airframe_interceptor_p1_bp1',
  'airframe_interceptor_p1_bp2',
  'airframe_interceptor_p2_bm2',
  'airframe_interceptor_p2_bm1',
  'airframe_interceptor_p2_b0',
  'airframe_interceptor_p2_bp1',
  'airframe_interceptor_p2_bp2',
  'airframe_gunship_p1_bm2',
  'airframe_gunship_p1_bm1',
  'airframe_gunship_p1_b0',
  'airframe_gunship_p1_bp1',
  'airframe_gunship_p1_bp2',
  'airframe_gunship_p2_bm2',
  'airframe_gunship_p2_bm1',
  'airframe_gunship_p2_b0',
  'airframe_gunship_p2_bp1',
  'airframe_gunship_p2_bp2',
  'airframe_phantom_p1_bm2',
  'airframe_phantom_p1_bm1',
  'airframe_phantom_p1_b0',
  'airframe_phantom_p1_bp1',
  'airframe_phantom_p1_bp2',
  'airframe_phantom_p2_bm2',
  'airframe_phantom_p2_bm1',
  'airframe_phantom_p2_b0',
  'airframe_phantom_p2_bp1',
  'airframe_phantom_p2_bp2',
  // L3 — Backward-compatible balanced aliases, propulsion, wing pods & drones (17)
  'plane_p1_center',
  'plane_p1_left',
  'plane_p1_right',
  'plane_p2_center',
  'plane_p2_left',
  'plane_p2_right',
  'fx_prop_blur_0',
  'fx_prop_blur_1',
  'fx_prop_blur_2',
  'fx_afterburner_0',
  'fx_afterburner_1',
  'fx_afterburner_2',
  'wing_pod_lv2',
  'wing_pod_lv3',
  'wing_pod_lv4',
  'drone_flank',
  'drone_micro_missile',
  'drone_point_defense',
  // L3/L5 — Universal Blimps, Boss Drone & Destructible Ordnance (6)
  'enemy_boss_drone',
  'blimp_red_carrier',
  'zeppelin_retrofit',
  'ordnance_missile',
  'ordnance_mine',
  'ordnance_heavy_rocket',
  // L4/L5 — Weapon Trinity, Muzzles & Beam Splash (33)
  'shot_flame_lv1',
  'shot_flame_lv2',
  'shot_flame_lv3',
  'shot_flame_lv3_alt',
  'shot_flame_lv4',
  'shot_flame_backdraft_lv1',
  'shot_flame_backdraft_lv2',
  'shot_flame_backdraft_lv3',
  'shot_flame_backdraft_lv4',
  'shot_flame_tip_0',
  'shot_flame_tip_1',
  'shot_beam_lv1',
  'shot_beam_lv2',
  'shot_beam_lv3',
  'shot_beam_lv4',
  'shot_beam_wing',
  'shot_beam_rail',
  'shot_beam_arc',
  'shot_spread_lv1',
  'shot_spread_lv2',
  'shot_spread_lv3',
  'shot_spread_lv4',
  'shot_spread_lv1_side',
  'shot_spread_lv2_side',
  'shot_spread_lv3_side',
  'shot_spread_lv4_side',
  'shot_spread_flak',
  'shot_wingman_dart',
  'shot_wingman_missile',
  'fx_arc_bolt',
  'fx_muzzle_spread',
  'fx_muzzle_flame',
  'fx_muzzle_beam',
  'fx_beam_splash_0',
  'fx_beam_splash_1',
  'fx_beam_splash_2',
  // L0/L1/L5/L6/L7/L8 — Shared Clouds, Decals, Pyro/Water/Debris/Steam FX, Pickups, Bullets & HUD (49)
  'cloud_shadow_0',
  'cloud_wisp_0',
  'crater_sm',
  'crater_lg',
  'napalm_scorch_0',
  'napalm_scorch_1',
  'fx_explosion_sm_0',
  'fx_explosion_sm_1',
  'fx_explosion_sm_2',
  'fx_explosion_sm_3',
  'fx_explosion_sm_4',
  'fx_explosion_lg_0',
  'fx_explosion_lg_1',
  'fx_explosion_lg_2',
  'fx_explosion_lg_3',
  'fx_explosion_lg_4',
  'fx_explosion_lg_5',
  'fx_bomb_ring',
  'fx_emp_ring',
  'fx_napalm_barrage_plume',
  'fx_water_geyser_0',
  'fx_water_geyser_1',
  'fx_water_geyser_2',
  'fx_water_geyser_3',
  'fx_debris_plate_0',
  'fx_debris_plate_1',
  'fx_debris_plate_2',
  'fx_steam_jet_0',
  'fx_steam_jet_1',
  'fx_steam_jet_2',
  'pickup_p',
  'pickup_p_glint',
  'pickup_medal',
  'pickup_bomb',
  'pickup_salvage',
  'pickup_fragment',
  'pickup_blueprint',
  'rescue_beacon_0',
  'rescue_beacon_1',
  'bullet_enemy_orb',
  'bullet_enemy_orb_hc',
  'bullet_enemy_diamond',
  'bullet_enemy_diamond_hc',
  'bullet_enemy_needle',
  'bullet_enemy_needle_hc',
  'hitbox_p1',
  'hitbox_p2',
  'graze_ring',
  'shatter_ring',
  'boss_pip_alive',
  'boss_pip_dead',
] as const;

/** Canonical full sprite manifest (Core + Sector 1 + Fallback Tiles = 199 entries). */
export const SPRITE_IDS = [
  ...CORE_SPRITE_IDS,
  ...SECTOR_1_SPRITE_IDS,
  ...FALLBACK_TILE_SPRITE_IDS,
] as const;

export type CoreSpriteId = (typeof CORE_SPRITE_IDS)[number];
export type Sector1SpriteId = (typeof SECTOR_1_SPRITE_IDS)[number];
export type FallbackTileSpriteId = (typeof FALLBACK_TILE_SPRITE_IDS)[number];
export type SpriteId = (typeof SPRITE_IDS)[number];

export const CORE_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(CORE_SPRITE_IDS);
export const SECTOR_1_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(SECTOR_1_SPRITE_IDS);
export const FALLBACK_TILE_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(FALLBACK_TILE_SPRITE_IDS);

const CORE_ENEMY_IDS: ReadonlySet<string> = new Set<string>([
  'enemy_boss_drone',
  'blimp_red_carrier',
  'zeppelin_retrofit',
  'ordnance_missile',
  'ordnance_mine',
  'ordnance_heavy_rocket',
]);

const SECTOR_1_ENEMY_IDS: ReadonlySet<string> = new Set<string>([
  'enemy_infantry',
  'enemy_infantry_1',
  'enemy_tank_light',
  'enemy_tank_light_turret',
  'enemy_tank_heavy',
  'enemy_tank_heavy_turret',
  'enemy_bunker_closed',
  'enemy_bunker_half',
  'enemy_bunker_open',
  'enemy_aa_turret',
  'enemy_aa_turret_gun',
  'enemy_fuel_depot',
  'enemy_bomb_depot',
  'enemy_supply_convoy',
  'enemy_fighter_scout',
  'enemy_flank_interceptor',
  'enemy_missile_corvette',
  'enemy_heavy_gunship',
]);

const SECTOR_1_TERRAIN_IDS: ReadonlySet<string> = new Set<string>([
  'husk_tank_light',
  'husk_tank_heavy',
  'husk_bunker',
  'husk_depot',
  'husk_convoy',
  'train_loco',
  'train_flatcar_0',
  'train_flatcar_1',
]);

export interface RawBakedSprite {
  readonly id: SpriteId;
  readonly width: number;
  readonly height: number;
  /** Native pixel multiplier (`2` for all v0.3/v1.0 `540×720` Hi-Bit sprites). */
  readonly pixelScale?: 1 | 2;
  /** Normalized anchor (0–1), PixiJS `Sprite.anchor` convention. */
  readonly anchorX: number;
  readonly anchorY: number;
  /** Draw layer this sprite is authored for (Palette Law auditing). */
  readonly layer: RenderLayerId;
  /** Straight (non-premultiplied) RGBA8, row-major, `width * height * 4` bytes. */
  readonly rgba: Uint8ClampedArray;
  /** Optional tangent-space normal map RGBA8 (`width * height * 4` bytes) — opt-in (`includeNormals: true`). */
  readonly normalRgba?: Uint8ClampedArray;
  /** Optional emissive mask RGBA8 (`width * height * 4` bytes) for cockpits/reactors/engines. */
  readonly emissiveRgba?: Uint8ClampedArray;
}

/** Boss turret socket centres in logical `116×76` hull space (exact half of `BOSS_S1_TURRET_SOCKETS_2X`). */
export const BOSS_S1_TURRET_SOCKETS: Readonly<Record<'fl' | 'fr' | 'rl' | 'rr', readonly [number, number]>> = {
  fl: [BOSS_S1_TURRET_SOCKETS_2X.fl[0] / 2, BOSS_S1_TURRET_SOCKETS_2X.fl[1] / 2],
  fr: [BOSS_S1_TURRET_SOCKETS_2X.fr[0] / 2, BOSS_S1_TURRET_SOCKETS_2X.fr[1] / 2],
  rl: [BOSS_S1_TURRET_SOCKETS_2X.rl[0] / 2, BOSS_S1_TURRET_SOCKETS_2X.rl[1] / 2],
  rr: [BOSS_S1_TURRET_SOCKETS_2X.rr[0] / 2, BOSS_S1_TURRET_SOCKETS_2X.rr[1] / 2],
};

/** Core bay centre in logical `116×76` hull space (`[58, 38]`). */
export const BOSS_S1_CORE_CENTER = [
  BOSS_S1_CORE_CENTER_2X[0] / 2,
  BOSS_S1_CORE_CENTER_2X[1] / 2,
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Hybrid Core + Per-Sector Pack Bakery (v1.0 Runtime Fast Path)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Bake universal Core Atlas sprites (airframes, weapons, FX, pickups, bullets, HUD, universal blimps/ordnance).
 *
 * Defaults to `includeNormals: false` (skips Sobel normal generation) and omits legacy `tile_s1_*`
 * fallback tiles so cold startup completes in `<= 100 ms` and fits cleanly in one `1024×1024` page.
 */
export function bakeCoreSprites(opts?: { readonly includeNormals?: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts?.includeNormals ?? false;
  const merged = new Map<string, BakedSprite2x>();
  const sources = [
    bakeAirframeSprites2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals, onlyIds: CORE_ENEMY_IDS }),
    bakeWeaponSprites2x(),
    bakeTerrainAndFxSprites2x({
      includeNormals,
      includeFallbackTiles: false,
      excludeIds: SECTOR_1_TERRAIN_IDS,
    }),
  ];
  for (const map of sources) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of CORE_SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing Core sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  return out;
}

export type SectorPackBaker = (opts: { readonly includeNormals: boolean }) => Map<SpriteId, RawBakedSprite>;

function bakeSector1Pack(opts: { readonly includeNormals: boolean }): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts.includeNormals;
  const merged = new Map<string, BakedSprite2x>();
  const sources = [
    bakeBossS1Sprites2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals, onlyIds: SECTOR_1_ENEMY_IDS }),
    bakeTerrainAndFxSprites2x({
      includeNormals,
      includeFallbackTiles: false,
      onlyIds: SECTOR_1_TERRAIN_IDS,
    }),
  ];
  for (const map of sources) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of SECTOR_1_SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing Sector 1 sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  return out;
}

const SECTOR_PACK_BAKERS = new Map<string, SectorPackBaker>([
  ['sec_1_emerald_foothills', bakeSector1Pack],
]);

/** Register a per-sector sprite pack baker (used by Wave 3B/4B S2–S6 packs & unit tests). */
export function registerSectorPackBaker(
  sectorId: BiomeSectorId | (string & {}),
  baker: SectorPackBaker,
): void {
  SECTOR_PACK_BAKERS.set(sectorId, baker);
}

/** Unregister a custom sector pack baker (primarily for test cleanup). */
export function unregisterSectorPackBaker(sectorId: BiomeSectorId | (string & {})): void {
  if (sectorId === 'sec_1_emerald_foothills') {
    SECTOR_PACK_BAKERS.set('sec_1_emerald_foothills', bakeSector1Pack);
    return;
  }
  SECTOR_PACK_BAKERS.delete(sectorId);
}

/**
 * Lazily bake a single sector's enemies, boss, husks, and props (`includeNormals: false` by default).
 * Falls back to Sector 1's pack when a sector's dedicated baker has not yet been registered.
 */
export function bakeSectorPack(
  sectorId: BiomeSectorId | (string & {}),
  opts?: { readonly includeNormals?: boolean },
): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts?.includeNormals ?? false;
  const baker = SECTOR_PACK_BAKERS.get(sectorId) ?? bakeSector1Pack;
  return baker({ includeNormals });
}

// ─────────────────────────────────────────────────────────────────────────────
// Backwards-Compatible Full Manifest Accessors & Metadata Cache
// ─────────────────────────────────────────────────────────────────────────────

let cachedFullBakedMap: Map<SpriteId, RawBakedSprite> | null = null;
let cachedFastBakedMap: Map<SpriteId, RawBakedSprite> | null = null;
let cachedSizeMap: Map<SpriteId, { readonly width: number; readonly height: number }> | null = null;

function buildAllSprites(includeNormals: boolean): Map<SpriteId, RawBakedSprite> {
  const merged = new Map<string, BakedSprite2x>();
  const sources = [
    bakeAirframeSprites2x({ includeNormals }),
    bakeEnemySprites2x({ includeNormals }),
    bakeBossS1Sprites2x({ includeNormals }),
    bakeWeaponSprites2x(),
    bakeTerrainAndFxSprites2x({ includeNormals, includeFallbackTiles: true }),
  ];
  for (const map of sources) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing 2× sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  return out;
}

function cachedMetaSprites(): Map<SpriteId, RawBakedSprite> {
  if (cachedFullBakedMap) return cachedFullBakedMap;
  cachedFastBakedMap ??= buildAllSprites(false);
  return cachedFastBakedMap;
}

function cachedFullSprites(): Map<SpriteId, RawBakedSprite> {
  cachedFullBakedMap ??= buildAllSprites(true);
  return cachedFullBakedMap;
}

function cachedSizes(): Map<SpriteId, { readonly width: number; readonly height: number }> {
  if (!cachedSizeMap) {
    cachedSizeMap = new Map();
    for (const [id, s] of cachedMetaSprites()) {
      cachedSizeMap.set(id, { width: s.width, height: s.height });
    }
  }
  return cachedSizeMap;
}

export function spriteSize(id: SpriteId): { readonly width: number; readonly height: number } {
  return cachedSizes().get(id)!;
}

export function spritePixelScale(id: SpriteId): 1 | 2 {
  return cachedMetaSprites().get(id)?.pixelScale ?? 1;
}

export function spriteLayer(id: SpriteId): RenderLayerId {
  return cachedMetaSprites().get(id)!.layer;
}

/** Bake a single sprite (deterministic). */
export function bakeSprite(id: SpriteId, opts?: { readonly includeNormals?: boolean }): RawBakedSprite {
  const map = opts?.includeNormals === false ? cachedMetaSprites() : cachedFullSprites();
  const s = map.get(id)!;
  return {
    ...s,
    rgba: new Uint8ClampedArray(s.rgba),
    ...(s.normalRgba ? { normalRgba: new Uint8ClampedArray(s.normalRgba) } : {}),
    ...(s.emissiveRgba ? { emissiveRgba: new Uint8ClampedArray(s.emissiveRgba) } : {}),
  };
}

/**
 * Bake the full manifest (Core + Sector 1 + fallback tiles) for backwards-compatible callers & audits.
 * Defaults `includeNormals = true` when called without arguments; pass `{ includeNormals: false }` to omit normals.
 */
export function bakeProceduralSprites(opts?: {
  readonly includeNormals?: boolean;
  readonly includeFallbackTiles?: boolean;
}): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts?.includeNormals ?? true;
  const includeFallbackTiles = opts?.includeFallbackTiles ?? true;
  const src = includeNormals ? cachedFullSprites() : cachedMetaSprites();
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const [id, s] of src) {
    if (!includeFallbackTiles && FALLBACK_TILE_SPRITE_ID_SET.has(id)) continue;
    out.set(id, {
      ...s,
      rgba: new Uint8ClampedArray(s.rgba),
      ...(s.normalRgba ? { normalRgba: new Uint8ClampedArray(s.normalRgba) } : {}),
      ...(s.emissiveRgba ? { emissiveRgba: new Uint8ClampedArray(s.emissiveRgba) } : {}),
    });
  }
  return out;
}
