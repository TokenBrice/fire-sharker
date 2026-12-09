/**
 * Fire Sharker — Code-Painted Core Sprite Bakery.
 *
 * ZERO PixiJS / DOM imports. Bakes ONLY the surviving code-painted Core sprites
 * (48 Core 2× sprites: 3 wingman drones, 7 L0/L2c atmosphere/clouds, 2 napalm scorches,
 * 2 naval wakes, 2 L5 special FX, and 32 sovereign L6 enemy bullets) plus the 143 v0.8
 * 1× FX sprites (`bakery/v8Fx.ts`). All planes, enemies, bosses, pickups, wrecks, and
 * landmarks are served by the committed sprite packs (`assets/sprites/packs.json`).
 */
import { PLANE_HULLS } from '@content/planeHulls';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import type { BiomeSectorId } from '../biomes';
import type { RenderLayerId } from '../palette';
import type { BakeOptions, BakedSprite2x } from './bakery/px2x';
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
  type BakeOptions,
  type BankIdx,
  type BankSuffix,
  type BankTransform,
  type DroneSpriteId,
  type PilotIndex,
  type PlanePropulsionSocketSpec,
  type PlaneSpriteId,
};

/** Code-painted 2× Core Atlas sprites still drawn at runtime (49 sprites). */
export const CORE_SPRITE_IDS = [
  // L3 — Wingman Drones (3)
  ...DRONE_SPRITE_IDS,
  // L2 — Always-present hazard-striped placeholder for unresolved sprite ids (1)
  'sprite_missing_placeholder',
  // L0 — Clouds & Biome L2c Ambient Particles (7)
  'cloud_shadow_0',
  'cloud_wisp_0',
  'fx_l2c_sea_spray',
  'fx_l2c_ember',
  'fx_l2c_dust_streak',
  'fx_l2c_snow_mote',
  'fx_l2c_mach_cirrus',
  // L1 — Napalm Scorch & Naval Wakes (4)
  'napalm_scorch_0',
  'napalm_scorch_1',
  'fx_sea_wake_0',
  'fx_sea_wake_1',
  // L5 — Special FX (2)
  'fx_emp_ring',
  'fx_napalm_barrage_plume',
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

export const CORE_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(CORE_SPRITE_IDS);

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
  /** Optional tangent-space normal map RGBA8 (`width * height * 4` bytes). */
  readonly normalRgba?: Uint8ClampedArray;
  /** Optional emissive mask RGBA8 (`width * height * 4` bytes). */
  readonly emissiveRgba?: Uint8ClampedArray;
}

/**
 * Bake the 48 code-painted 2× Core sprites plus (by default) the 143 v0.8 1× FX sprites.
 */
export function bakeCoreSprites(opts?: {
  readonly includeNormals?: boolean;
  readonly includeV8Fx?: boolean;
}): Map<SpriteId, RawBakedSprite> {
  const includeNormals = opts?.includeNormals ?? false;
  const includeV8Fx = opts?.includeV8Fx ?? true;
  const merged = new Map<string, BakedSprite2x>();
  for (const map of [
    bakeDroneSprites2x({ includeNormals }),
    bakeTerrainAndFxSprites2x({ includeNormals }),
  ]) {
    for (const [k, v] of map) merged.set(k, v);
  }
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of CORE_SPRITE_IDS) {
    const raw = merged.get(id);
    if (!raw) throw new Error(`proceduralBakery: missing Core sprite '${id}'`);
    out.set(id, { ...raw, id });
  }
  if (includeV8Fx) {
    for (const [id, raw] of bakeV8FxSprites1x()) {
      out.set(id as SpriteId, { ...raw, id: id as SpriteId });
    }
  }
  recordCoreMetadata(out);
  return out;
}

/** Runtime Core Atlas sprites mounted by `PixiRenderer` (48 Core 2× + 143 v0.8 1× FX). */
export function bakeCoreAtlasSprites(opts?: {
  readonly includeNormals?: boolean;
  readonly includeV8Fx?: boolean;
}): Map<SpriteId, RawBakedSprite> {
  return bakeCoreSprites(opts);
}

export type SectorPackBaker = (opts: { readonly includeNormals: boolean }) => Map<SpriteId, RawBakedSprite>;

const SECTOR_PACK_BAKERS = new Map<string, SectorPackBaker>();

/** Register a custom per-sector sprite pack baker (used by unit tests). */
export function registerSectorPackBaker(
  sectorId: BiomeSectorId | (string & {}),
  baker: SectorPackBaker,
): void {
  SECTOR_PACK_BAKERS.set(sectorId, baker);
}

/** Unregister a custom per-sector sprite pack baker. */
export function unregisterSectorPackBaker(sectorId: BiomeSectorId | (string & {})): void {
  SECTOR_PACK_BAKERS.delete(sectorId);
}

/**
 * Return a custom registered sector pack baker's sprites, or an empty map
 * (runtime sector sprites come from the committed per-stage v0.8 sprite packs).
 */
export function bakeSectorPack(
  sectorId: BiomeSectorId | (string & {}),
  opts?: { readonly includeNormals?: boolean },
): Map<SpriteId, RawBakedSprite> {
  const baker = SECTOR_PACK_BAKERS.get(sectorId);
  if (!baker) return new Map();
  return baker({ includeNormals: opts?.includeNormals ?? false });
}

// ─────────────────────────────────────────────────────────────────────────────
// Metadata Cache & Procedural Audit Entrypoint
// ─────────────────────────────────────────────────────────────────────────────

let cachedCoreMetaMap: Map<
  SpriteId,
  { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
> | null = null;
let cachedV8FxMetaMap: Map<
  SpriteId,
  { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
> | null = null;

function cachedV8FxMeta(): Map<
  SpriteId,
  { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
> {
  if (cachedV8FxMetaMap === null) {
    const meta = new Map<
      SpriteId,
      { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
    >();
    for (const [id, s] of bakeV8FxSprites1x()) {
      meta.set(id as SpriteId, {
        size: { width: s.width, height: s.height },
        pixelScale: s.pixelScale ?? 1,
        layer: s.layer,
      });
    }
    cachedV8FxMetaMap = meta;
  }
  return cachedV8FxMetaMap;
}

function recordCoreMetadata(coreMap: ReadonlyMap<SpriteId, RawBakedSprite>): void {
  if (cachedCoreMetaMap !== null) return;
  const meta = new Map<
    SpriteId,
    { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
  >();
  for (const [id, s] of coreMap) {
    meta.set(id, {
      size: { width: s.width, height: s.height },
      pixelScale: s.pixelScale ?? 1,
      layer: s.layer,
    });
  }
  for (const weaponId of WEAPON_PLANE_ORDER) {
    const [w, h] = PLANE_HULLS[weaponId].size2x;
    for (const pilot of [0, 1] as const) {
      for (const bank of [-2, -1, 0, 1, 2] as const) {
        meta.set(planeSpriteId(weaponId, pilot, bank), { size: { width: w, height: h }, pixelScale: 2, layer: 'L3_AirUnits' });
      }
    }
  }
  cachedCoreMetaMap = meta;
}

function cachedCoreMeta(): Map<
  SpriteId,
  { readonly size: { readonly width: number; readonly height: number }; readonly pixelScale: 1 | 2; readonly layer: RenderLayerId }
> {
  if (cachedCoreMetaMap === null) {
    bakeCoreSprites({ includeNormals: false });
  }
  return cachedCoreMetaMap!;
}

/** Fast Core-only metadata query (cached once from `bakeCoreSprites({ includeNormals: false })`). */
export function coreSpriteSize(id: SpriteId): { readonly width: number; readonly height: number } {
  const entry = V8_FX_SPRITE_ID_SET.has(id) ? cachedV8FxMeta().get(id) : cachedCoreMeta().get(id);
  if (!entry) throw new Error(`proceduralBakery: '${id}' is not in Core manifest`);
  return entry.size;
}

/** Fast Core-only pixelScale query (cached once from `bakeCoreSprites({ includeNormals: false })`). */
export function coreSpritePixelScale(id: SpriteId): 1 | 2 {
  const entry = V8_FX_SPRITE_ID_SET.has(id) ? cachedV8FxMeta().get(id) : cachedCoreMeta().get(id);
  if (!entry) throw new Error(`proceduralBakery: '${id}' is not in Core manifest`);
  return entry.pixelScale;
}

export function spriteSize(id: SpriteId): { readonly width: number; readonly height: number } {
  return coreSpriteSize(id);
}

export function spritePixelScale(id: SpriteId): 1 | 2 {
  const entry = V8_FX_SPRITE_ID_SET.has(id) ? cachedV8FxMeta().get(id) : cachedCoreMeta().get(id);
  return entry?.pixelScale ?? 1;
}

export function spriteLayer(id: SpriteId): RenderLayerId {
  const entry = V8_FX_SPRITE_ID_SET.has(id) ? cachedV8FxMeta().get(id) : cachedCoreMeta().get(id);
  if (!entry) throw new Error(`proceduralBakery: '${id}' is not in Core manifest`);
  return entry.layer;
}

/** Bake all surviving code-painted Core + v0.8 FX sprites (deterministic). */
export function bakeProceduralSprites(opts?: {
  readonly includeNormals?: boolean;
  readonly includeV8Fx?: boolean;
}): Map<SpriteId, RawBakedSprite> {
  return bakeCoreSprites(opts);
}
