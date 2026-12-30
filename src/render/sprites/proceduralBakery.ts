/**
 * Fire Sharker — Code-Painted Core Sprite Bakery.
 *
 * ZERO PixiJS / DOM imports. Bakes ONLY the surviving code-painted Core sprites
 * (53 Core 2× sprites: 3 wingman drones, 1 hazard placeholder, 12 L0/L2c atmosphere/clouds, 3 napalm scorches,
 * 2 naval wakes, and 32 sovereign L6 enemy bullets) plus the v0.8 1× FX sprites (`bakery/v8Fx.ts`). All planes,
 * enemies, bosses, pickups, wrecks, and landmarks are served by the committed sprite packs (`assets/sprites/packs.json`).
 */
import type { RenderLayerId } from '../palette';
import { bakeTerrainAndFxSprites2x } from './bakery/terrainAndFx';
import { V8_FX_SPRITE_IDS, V8_FX_SPRITE_ID_SET, bakeV8FxSprites1x, type V8FxSpriteId } from './bakery/v8Fx';
import {
  BANK_SUFFIX,
  BANK_TRANSFORMS,
  DRONE_SPRITE_IDS,
  PLANE_PROPULSION,
  PLANE_SPRITE_IDS,
  PLANE_WING_POD_SOCKETS,
  bakeDroneSprites2x,
  bankSideScale,
  planeSpriteId,
  type BankIdx,
  type BankSuffix,
  type BankTransform,
  type DroneSpriteId,
  type PilotIndex,
  type PlanePropulsionSocketSpec,
  type PlaneSpriteId,
} from './bakery/weaponPlanes';

export { V8_FX_SPRITE_IDS, V8_FX_SPRITE_ID_SET, bakeV8FxSprites1x, type V8FxSpriteId };

export {
  BANK_SUFFIX,
  BANK_TRANSFORMS,
  DRONE_SPRITE_IDS,
  PLANE_PROPULSION,
  PLANE_SPRITE_IDS,
  PLANE_WING_POD_SOCKETS,
  bankSideScale,
  planeSpriteId,
  type BankIdx,
  type BankSuffix,
  type BankTransform,
  type DroneSpriteId,
  type PilotIndex,
  type PlanePropulsionSocketSpec,
  type PlaneSpriteId,
};

/** Code-painted 2× Core Atlas sprites still drawn at runtime (53 sprites). */
export const CORE_SPRITE_IDS = [
  // L3 — Wingman Drones (3)
  ...DRONE_SPRITE_IDS,
  // L2 — Always-present hazard-striped placeholder for unresolved sprite ids (1)
  'sprite_missing_placeholder',
  // L0 — Clouds & Biome L2c Ambient Particles (12)
  'cloud_shadow_0',
  'cloud_wisp_0',
  'cloud_wisp_1',
  'cloud_wisp_2',
  'cloud_wisp_3',
  'cloud_wisp_4',
  'cloud_wisp_5',
  'fx_l2c_sea_spray',
  'fx_l2c_ember',
  'fx_l2c_dust_streak',
  'fx_l2c_snow_mote',
  'fx_l2c_mach_cirrus',
  // L1 — Napalm Scorch & Naval Wakes (5)
  'napalm_scorch_0',
  'napalm_scorch_1',
  'napalm_scorch_2',
  'fx_sea_wake_0',
  'fx_sea_wake_1',
  // L6 — Sovereign UNLIT 2× Enemy Bullets (32: 4 shapes × 4 frames × base + _hc)
  'bullet_enemy_orb',
  'bullet_enemy_orb_1',
  'bullet_enemy_orb_2',
  'bullet_enemy_orb_3',
  'bullet_enemy_orb_hc',
  'bullet_enemy_orb_hc_1',
  'bullet_enemy_orb_hc_2',
  'bullet_enemy_orb_hc_3',
  'bullet_enemy_med',
  'bullet_enemy_med_1',
  'bullet_enemy_med_2',
  'bullet_enemy_med_3',
  'bullet_enemy_med_hc',
  'bullet_enemy_med_hc_1',
  'bullet_enemy_med_hc_2',
  'bullet_enemy_med_hc_3',
  'bullet_enemy_diamond',
  'bullet_enemy_diamond_1',
  'bullet_enemy_diamond_2',
  'bullet_enemy_diamond_3',
  'bullet_enemy_diamond_hc',
  'bullet_enemy_diamond_hc_1',
  'bullet_enemy_diamond_hc_2',
  'bullet_enemy_diamond_hc_3',
  'bullet_enemy_needle',
  'bullet_enemy_needle_1',
  'bullet_enemy_needle_2',
  'bullet_enemy_needle_3',
  'bullet_enemy_needle_hc',
  'bullet_enemy_needle_hc_1',
  'bullet_enemy_needle_hc_2',
  'bullet_enemy_needle_hc_3',
] as const;

export type CoreSpriteId = (typeof CORE_SPRITE_IDS)[number];

/** Every sprite id: code-painted Core/FX ids plus manifest-provided pack sprite ids and alias ids. */
export type SpriteId = CoreSpriteId | PlaneSpriteId | V8FxSpriteId | (string & {});

export interface RawBakedSprite {
  readonly id: SpriteId;
  readonly width: number;
  readonly height: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly layer: RenderLayerId;
  /** Baked pixel density per logical playfield pixel (`1` = 1× v0.8 FX, `2` = native 2×). */
  readonly pixelScale?: 1 | 2;
  /** Straight (non-premultiplied) RGBA8, row-major, `width * height * 4` bytes. */
  readonly rgba: Uint8ClampedArray;
  /** Optional emissive mask RGBA8 (`width * height * 4` bytes). */
  readonly emissiveRgba?: Uint8ClampedArray;
}

export interface CoreBakeOptions {
  /** Include the v0.8 1× FX sprites (default `true`). */
  readonly includeV8Fx?: boolean;
  /** Accepted for older callers and ignored: normal maps are no longer baked. */
  readonly includeNormals?: false;
}

const coreSpritesCache = new Map<boolean, ReadonlyMap<SpriteId, RawBakedSprite>>();

function cachedCoreSprites(includeV8Fx: boolean): ReadonlyMap<SpriteId, RawBakedSprite> {
  const cached = coreSpritesCache.get(includeV8Fx);
  if (cached) return cached;
  const core = new Map<string, RawBakedSprite>([...bakeDroneSprites2x(), ...bakeTerrainAndFxSprites2x()]);
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of CORE_SPRITE_IDS) {
    const raw = core.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing Core sprite '${id}'`);
    out.set(id, raw);
  }
  if (includeV8Fx) for (const [id, raw] of bakeV8FxSprites1x()) out.set(id, raw);
  coreSpritesCache.set(includeV8Fx, out);
  return out;
}

/**
 * Bake the 53 code-painted 2× Core sprites plus (by default) the v0.8 1× FX sprites (deterministic).
 * Memoized at module scope by `includeV8Fx` (returns a fresh Map view over shared immutable `RawBakedSprite`
 * entries so callers cannot corrupt the cache).
 */
export function bakeCoreSprites(opts?: CoreBakeOptions): Map<SpriteId, RawBakedSprite> {
  return new Map(cachedCoreSprites(opts?.includeV8Fx ?? true));
}

const spriteSizeCache = new Map<SpriteId, { readonly width: number; readonly height: number }>();

/** Baked size of a code-painted sprite (stable reference, no allocation per repeated call). */
export function coreSpriteSize(id: SpriteId): { readonly width: number; readonly height: number } {
  let size = spriteSizeCache.get(id);
  if (!size) {
    const entry = cachedCoreSprites(true).get(id);
    if (!entry) throw new Error(`proceduralBakery: '${id}' is not in Core manifest`);
    size = { width: entry.width, height: entry.height };
    spriteSizeCache.set(id, size);
  }
  return size;
}

/** Baked pixel density of a code-painted sprite (`1` for unknown ids). */
export function coreSpritePixelScale(id: SpriteId): 1 | 2 {
  return cachedCoreSprites(true).get(id)?.pixelScale ?? 1;
}

/** Aliases kept for existing callers. */
export {
  bakeCoreSprites as bakeCoreAtlasSprites,
  bakeCoreSprites as bakeProceduralSprites,
  coreSpriteSize as spriteSize,
  coreSpritePixelScale as spritePixelScale,
};
