/**
 * Fire Sharker v0.3 — Native 2× Hi-Bit Procedural Sprite Bakery Facade (Approach E).
 *
 * ZERO PixiJS / DOM imports: assembles all 199 native `pixelScale: 2` (`540×720`) sprites
 * across the 5 modular `bakery/*.ts` sub-bakers (airframes, enemies, Boss Colossus, weapons,
 * terrain/husks/train/FX/bullets) with bake-time directional normal-to-ramp shading, paired
 * tangent-space normal maps (`normalRgba`), and optional emissive masks (`emissiveRgba`).
 *
 * Every legacy v0.1/v0.2 `SpriteId`, anchor, and socket constant is preserved for seamless
 * drop-in compatibility with `PixiRenderer`, `VfxSystem`, `SpriteAtlas`, and headless Vitest.
 */
import type { RenderLayerId } from '../palette';
import {
  AIRFRAME_PROPULSION,
  AIRFRAME_WING_POD_SOCKETS,
  BANK_TRANSFORMS,
  airframeSpriteId,
  bakeAirframeSprites2x,
  bankSideScale,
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
  BOSS_S1_TURRET_SOCKETS_2X,
  bakeBossS1Sprites2x,
} from './bakery/bossS1';
import { bakeEnemySprites2x } from './bakery/enemies';
import type { BakedSprite2x } from './bakery/px2x';
import { bakeTerrainAndFxSprites2x } from './bakery/terrainAndFx';
import { bakeWeaponSprites2x } from './bakery/weapons';

export {
  AIRFRAME_PROPULSION,
  AIRFRAME_WING_POD_SOCKETS,
  BANK_TRANSFORMS,
  BOSS_S1_CORE_CENTER_2X,
  BOSS_S1_TURRET_SOCKETS_2X,
  airframeSpriteId,
  bankSideScale,
  type AirframePropulsionSpec,
  type AirframeShortKey,
  type AirframeSpriteId,
  type BankIdx,
  type BankSuffix,
  type BankTransform,
  type PilotIndex,
};

// ─────────────────────────────────────────────────────────────────────────────
// Canonical 199-Entry v0.3 Sprite Manifest
// ─────────────────────────────────────────────────────────────────────────────

export const SPRITE_IDS = [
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
  'drone_point_defense',
  // L2/L3/L5 — Enemies & Destructible Ordnance (24)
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
  'enemy_boss_drone',
  'blimp_red_carrier',
  'zeppelin_retrofit',
  'ordnance_missile',
  'ordnance_mine',
  'ordnance_heavy_rocket',
  // L2 — Boss Siege-Tank Colossus (20)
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
  'fx_muzzle_spread',
  'fx_muzzle_flame',
  'fx_muzzle_beam',
  'fx_beam_splash_0',
  'fx_beam_splash_1',
  'fx_beam_splash_2',
  // L0/L1/L2/L5/L6/L7/L8 — Terrain Fallback, Husks, Freight Train, FX, Pickups, Bullets & HUD (65)
  'tile_s1_grass_0',
  'tile_s1_grass_1',
  'tile_s1_grass_2',
  'tile_s1_road_v',
  'tile_s1_road_bend',
  'tile_s1_river_0',
  'tile_s1_river_1',
  'tile_s1_bridge',
  'cloud_shadow_0',
  'cloud_wisp_0',
  'crater_sm',
  'crater_lg',
  'napalm_scorch_0',
  'napalm_scorch_1',
  'husk_tank_light',
  'husk_tank_heavy',
  'husk_bunker',
  'husk_depot',
  'husk_convoy',
  'train_loco',
  'train_flatcar_0',
  'train_flatcar_1',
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

export type SpriteId = (typeof SPRITE_IDS)[number];

export interface RawBakedSprite {
  readonly id: SpriteId;
  readonly width: number;
  readonly height: number;
  /** Native pixel multiplier (`2` for all v0.3 `540×720` Hi-Bit sprites). */
  readonly pixelScale?: 1 | 2;
  /** Normalized anchor (0–1), PixiJS `Sprite.anchor` convention. */
  readonly anchorX: number;
  readonly anchorY: number;
  /** Draw layer this sprite is authored for (Palette Law auditing). */
  readonly layer: RenderLayerId;
  /** Straight (non-premultiplied) RGBA8, row-major, `width * height * 4` bytes. */
  readonly rgba: Uint8ClampedArray;
  /** Optional tangent-space normal map RGBA8 (`width * height * 4` bytes) for v0.3 2× sprites. */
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

let cachedBakedMap: Map<SpriteId, RawBakedSprite> | null = null;
let cachedSizeMap: Map<SpriteId, { readonly width: number; readonly height: number }> | null = null;

function buildAllSprites(): Map<SpriteId, RawBakedSprite> {
  const merged = new Map<string, BakedSprite2x>();
  const sources = [
    bakeAirframeSprites2x(),
    bakeEnemySprites2x(),
    bakeBossS1Sprites2x(),
    bakeWeaponSprites2x(),
    bakeTerrainAndFxSprites2x(),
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

function cachedSprites(): Map<SpriteId, RawBakedSprite> {
  cachedBakedMap ??= buildAllSprites();
  return cachedBakedMap;
}

function cachedSizes(): Map<SpriteId, { readonly width: number; readonly height: number }> {
  if (!cachedSizeMap) {
    cachedSizeMap = new Map();
    for (const [id, s] of cachedSprites()) {
      cachedSizeMap.set(id, { width: s.width, height: s.height });
    }
  }
  return cachedSizeMap;
}

export function spriteSize(id: SpriteId): { readonly width: number; readonly height: number } {
  return cachedSizes().get(id)!;
}

export function spritePixelScale(id: SpriteId): 1 | 2 {
  return cachedSprites().get(id)?.pixelScale ?? 1;
}

export function spriteLayer(id: SpriteId): RenderLayerId {
  return cachedSprites().get(id)!.layer;
}

/** Bake a single sprite (deterministic). */
export function bakeSprite(id: SpriteId): RawBakedSprite {
  const s = cachedSprites().get(id)!;
  return {
    ...s,
    rgba: new Uint8ClampedArray(s.rgba),
    ...(s.normalRgba ? { normalRgba: new Uint8ClampedArray(s.normalRgba) } : {}),
    ...(s.emissiveRgba ? { emissiveRgba: new Uint8ClampedArray(s.emissiveRgba) } : {}),
  };
}

/** Bake every v0.3 native 2× Hi-Bit sprite into straight-alpha RGBA + normal/emissive buffers. */
export function bakeProceduralSprites(): Map<SpriteId, RawBakedSprite> {
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const [id, s] of cachedSprites()) {
    out.set(id, {
      ...s,
      rgba: new Uint8ClampedArray(s.rgba),
      ...(s.normalRgba ? { normalRgba: new Uint8ClampedArray(s.normalRgba) } : {}),
      ...(s.emissiveRgba ? { emissiveRgba: new Uint8ClampedArray(s.emissiveRgba) } : {}),
    });
  }
  return out;
}
