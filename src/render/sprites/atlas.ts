/**
 * Unified Hybrid Core + Lazy Sector `SpriteAtlas` & Premultiplied White `SilhouetteAtlas` (v1.0 WT1B).
 *
 * Key v1.0 VRAM & Performance Architecture (`<= 10 MB` Sprite/Atlas VRAM):
 *  1. **Right-Sized Pages:**
 *     - Core Albedo: `1024×1024` (`4.0 MB`, baked once at startup with `includeNormals: false`)
 *     - Sector Albedo: `1024×512` (`2.0 MB`, mounted lazily per sector via `mountSectorPack`)
 *  2. **Opt-in GPU Normals (`includeNormals: false` at runtime, `true` in unit audits):**
 *     - Zero `atlas:normal:p*` pages uploaded at runtime (`-8 MB` VRAM savings).
 *  3. **Split Premultiplied-Alpha White Silhouette Atlases (`2.0 MB` total):**
 *     - Core Silhouette `512×512` (`1.0 MB`, automatically deduplicating identical P1/P2 airframe shapes!)
 *     - Sector Silhouette `512×512` (`1.0 MB`)
 *     - Uses `alphaMode: 'premultiplied-alpha'` + `1 px` gutter extrusion; serves BOTH white hit-flashes
 *       (`tint = 0xffffff`) and dark shadows (`tint = 0x000000; alpha = AIR_SHADOW_ALPHA * callerAlpha`).
 *  4. **Decoupled Runtime Emissive Sheet (`256×256` = `0.25 MB` per sector pack):**
 *     - Independently shelf-packs ONLY runtime-rendered emissives (`boss_*_core_*`), keeping Core at `0 B`
 *       and Sector 1 at `0.25 MB` instead of mirroring full albedo pages!
 */

import { Assets, BufferImageSource, Rectangle, Texture, type Spritesheet, type TextureSource } from 'pixi.js';
import type { RawBakedSprite, SpriteId } from './proceduralBakery';
import { isV8BeamSeekerEmissiveId } from './bakery/v8Fx'; // x1
// a1: dev-only legacy sprite lookup audit helper
import { isV8NativeSpriteId, LEGACY_AUDIT_LAYERS, type LegacyLookupRecord } from '../v8LegacyAudit';
// end a1

export type { RawBakedSprite, SpriteId } from './proceduralBakery';

/** Right-sized WebGL2 shelf-atlas page dimensions & edge-extrusion gutter width (px). */
export const CORE_ATLAS_PAGE_W = 1024;
export const CORE_ATLAS_PAGE_H = 1024;
export const SECTOR_ATLAS_PAGE_W = 1024;
export const SECTOR_ATLAS_PAGE_H = 512;
export const SILHOUETTE_PAGE_W = 512;
export const SILHOUETTE_PAGE_H = 512;
export const EMISSIVE_PAGE_W = 256;
export const EMISSIVE_PAGE_H = 256;
/** Dedicated Core runtime emissive sheet (`512×512` = `1.0 MB`) for weapon cores, muzzles, explosion flashes, coronas & afterburners. */
export const CORE_EMISSIVE_PAGE_W = 512;
export const CORE_EMISSIVE_PAGE_H = 512;

/**
 * v0.8 graphics envelope ceilings (IMPLEMENTATION_PLAN_V0.8.md §4). Packing still uses the page sizes
 * above; these are the upper bounds budget tests assert against (`<=`), not exact byte counts.
 */
export const ATLAS_MAX_PAGE_DIM = 2048;
export const ATLAS_VRAM_BUDGET_BYTES = 64 * 1024 * 1024;
export const SECTOR_ATLAS_VRAM_BUDGET_BYTES = 24 * 1024 * 1024;
export const TOTAL_VRAM_BUDGET_BYTES = 128 * 1024 * 1024;

/** Default shelf-atlas page dimensions (`1024×1024`). */
export const ATLAS_PAGE_W = CORE_ATLAS_PAGE_W;
export const ATLAS_PAGE_H = CORE_ATLAS_PAGE_H;
export const ATLAS_GUTTER_PX = 1;

/** Structural input accepted by `createPixiAtlas` (matches both `RawBakedSprite` & `BakedSprite2x`). */
export type AtlasBakedInput = Omit<RawBakedSprite, 'id'> & {
  readonly id: string;
  /** Optional manifest override (`false` suppresses shadow/flash silhouette for art with baked cast shadows). */
  readonly silhouette?: boolean;
};

export interface AtlasEntry {
  readonly texture: Texture;
  readonly width: number;
  readonly height: number;
  readonly pixelScale: 1 | 2;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly normalTexture: Texture | null;
  readonly emissiveTexture: Texture | null;
  /** Where this entry came from (useful for debug overlays). */
  readonly origin: 'procedural' | 'aseprite';
  // a1: authored render layer for dev-only legacy lookup audit
  readonly layer?: RawBakedSprite['layer'];
  // end a1
}

export interface AtlasOverrideOptions {
  readonly anchorX?: number;
  readonly anchorY?: number;
  readonly pixelScale?: 1 | 2;
  readonly normalTexture?: Texture | null;
  readonly emissiveTexture?: Texture | null;
  /**
   * Whether this atlas exclusively owns the override texture's underlying `source`.
   * Set `false` for shared external sheets (e.g. Pixi `Assets` spritesheets).
   */
  readonly ownsSource?: boolean;
}

export interface LoadAsepriteSheetOptions {
  readonly normalJsonUrl?: string;
  readonly emissiveJsonUrl?: string;
  readonly pixelScale?: 1 | 2;
}

export interface PixiAtlasOptions {
  readonly pageW?: number;
  readonly pageH?: number;
  readonly emissivePageW?: number;
  readonly emissivePageH?: number;
  /**
   * `'runtime'` shelf-packs ONLY runtime-rendered emissives (`boss_*_core_*`) into independent `256×256` pages.
   * `'all'` shelf-packs every sprite carrying `emissiveRgba` into independent emissive pages.
   * `'none'` skips emissive pages entirely.
   */
  readonly emissiveMode?: 'runtime' | 'all' | 'none';
  /** Upload tangent-space normal pages if `normalRgba` is present (default `true` for standalone; `false` in runtime Hybrid). */
  readonly includeNormals?: boolean;
  /** Label prefix for GPU `BufferImageSource`s (e.g. `'core'` or `'sector:sec_1_emerald_foothills'`). */
  readonly labelPrefix?: string;
  /** Build a paired deduplicated premultiplied-alpha white `SilhouetteAtlas` (default `false` for standalone; `true` in Hybrid). */
  readonly buildSilhouettes?: boolean;
  readonly silhouettePageW?: number;
  readonly silhouettePageH?: number;
}

export interface SilhouetteAtlas {
  get(id: string): Texture | null;
  has(id: string): boolean;
  readonly pageSources: readonly BufferImageSource[];
  /** Total sprites mapped into this silhouette atlas (including deduplicated P1/P2 aliases). */
  readonly spriteCount: number;
  /** Unique alpha shapes physically packed onto GPU silhouette pages. */
  readonly uniqueShapeCount: number;
  readonly vramBytes: number;
  destroy(): void;
}

export interface SpriteAtlas {
  /** Texture for a sprite id (throws on unknown ids: a missing sprite is a content bug). */
  get(id: SpriteId): Texture;
  /** Full entry including authored anchor, pixelScale, and optional normal/emissive textures. */
  entry(id: SpriteId): AtlasEntry;
  has(id: string): id is SpriteId;
  readonly ids: readonly SpriteId[];
  /** Shared shelf-packed `BufferImageSource` pages owned by this atlas (albedo + optional normal/emissive/silhouette). */
  readonly pageSources: readonly BufferImageSource[];
  /** Optional premultiplied-alpha white silhouette texture for hit-flash & shadow drawing. */
  silhouette?(id: SpriteId): Texture | null;
  /** Exact RGBA8 GPU VRAM across all active `pageSources` (bytes). */
  readonly vramBytes?: number;
  /**
   * Replace one entry (Aseprite / hot-reload extension hook).
   * Calls `prev.texture.destroy(false)` so shared shelf pages remain intact for sibling frames;
   * destroys `prev.texture.source` ONLY if `prev` was itself an unshared override.
   */
  override(
    id: SpriteId,
    texture: Texture,
    optsOrAnchorX?: number | AtlasOverrideOptions,
    anchorY?: number,
  ): void;
  destroy(): void;
}

export interface HybridSpriteAtlas extends SpriteAtlas {
  silhouette(id: SpriteId): Texture | null;
  readonly activeSectorId: string | null;
  readonly corePageSources: readonly BufferImageSource[];
  readonly sectorPageSources: readonly BufferImageSource[];
  readonly coreVramBytes: number;
  readonly sectorVramBytes: number;
  readonly atlasVramBytes: number;
  readonly vramBytes: number;
  readonly coreSilhouetteSpriteCount: number;
  readonly coreSilhouetteUniqueCount: number;
  readonly sectorSilhouetteSpriteCount: number;
  readonly sectorSilhouetteUniqueCount: number;
  getCoreGpuSources(): readonly BufferImageSource[];
  getSectorGpuSources(): readonly BufferImageSource[];
  /** v0.8: resolve legacy ids to Core or Sector pack sprites (`has`, `entry`, `get`, `silhouette`). */
  setAliases(aliases: ReadonlyMap<string, string>): void;
  // a1: dev-only legacy sprite lookup audit on layers L1-L6 (zero cost when disabled)
  setV8SpriteIds(ids: ReadonlySet<string>): void;
  setLegacyLookupTracking(enabled: boolean): void;
  getLegacyLookups(): Record<string, LegacyLookupRecord>;
  resetLegacyLookups(): void;
  // end a1
  mountSectorPack(
    sectorId: string,
    sectorBaked: ReadonlyMap<string, AtlasBakedInput>,
    opts?: { readonly pageW?: number; readonly pageH?: number },
  ): void;
  unmountSectorPack(): void;
}

/** Returns true for sprites whose emissive sheet is sampled at runtime (boss cores, weapon cores, muzzles, explosion flash frames, coronas, afterburners). */
export function isRuntimeEmissiveSpriteId(id: string): boolean {
  return (
    (id.startsWith('boss_') && id.includes('_core_')) ||
    isV8BeamSeekerEmissiveId(id) || // x1
    id.startsWith('shot_') ||
    id === 'fx_arc_bolt' ||
    id.startsWith('fx_flamer_bulb_') ||
    id.startsWith('fx_muzzle_') ||
    id === 'fx_explosion_sm_0' ||
    id === 'fx_explosion_sm_1' ||
    id === 'fx_explosion_sm_2' ||
    id === 'fx_explosion_lg_0' ||
    id === 'fx_explosion_lg_1' ||
    id === 'fx_explosion_lg_2' ||
    id.startsWith('fx_flamer_burn_') ||
    id.startsWith('fx_beam_corona_') ||
    id.startsWith('fx_flame_sear_') ||
    id.startsWith('fx_spread_hit_') ||
    id.startsWith('fx_seeker_pop_') ||
    id.startsWith('fx_beam_splash_') ||
    id.startsWith('fx_afterburner_') ||
    id.startsWith('v8_shot_torch_') || // x2
    id.startsWith('v8_fx_muzzle_torch_') || // x2
    id.startsWith('v8_shot_flamer_') ||
    id.startsWith('v8_shot_spread_') ||
    id.startsWith('v8_fx_flamer_') ||
    id.startsWith('v8_fx_muzzle_flamer_') ||
    id.startsWith('v8_fx_muzzle_spread_') ||
    id.startsWith('v8_fx_fire_') ||
    id.startsWith('v8_fx_enemy_muzzle_') ||
    id.startsWith('v8_fx_hit_flash_') ||
    id === 'v8_fx_spark_sm' ||
    id === 'v8_fx_spark_lg' ||
    id === 'v8_fx_shockwave_0' ||
    id === 'v8_fx_shockwave_1' ||
    id === 'v8_fx_exp_sm_0' ||
    id === 'v8_fx_exp_sm_1' ||
    id === 'v8_fx_exp_md_0' ||
    id === 'v8_fx_exp_md_1' ||
    id === 'v8_fx_exp_md_2' ||
    id === 'v8_fx_exp_lg_0' ||
    id === 'v8_fx_exp_lg_1' ||
    id === 'v8_fx_exp_lg_2'
  );
}

/** Returns true for L2/L3 unit sprites that require a white silhouette for hit-flashes or shadows. */
export function needsSilhouetteSprite(raw: AtlasBakedInput): boolean {
  if (raw.silhouette === false) return false;
  if (raw.layer !== 'L2_GroundUnits' && raw.layer !== 'L3_AirUnits') return false;
  const id = raw.id;
  if (
    id.startsWith('fx_prop_blur_') ||
    id.startsWith('fx_afterburner_') ||
    id.startsWith('wing_pod_lv') ||
    id.startsWith('husk_') ||
    id.includes('_hull_scar_') ||
    id.includes('_treads_') ||
    id.includes('_wake_') ||
    id.includes('_bogie_') ||
    id.includes('_thruster_') ||
    id.includes('_turret_wreck')
  ) {
    return false;
  }
  return true;
}

/** Compute exact RGBA8 GPU byte footprint of an array of `BufferImageSource`s. */
export function computeSourcesVramBytes(sources: readonly BufferImageSource[]): number {
  let bytes = 0;
  for (let i = 0; i < sources.length; i++) {
    const src = sources[i]!;
    if (!src.destroyed) bytes += src.width * src.height * 4;
  }
  return bytes;
}

/**
 * Premultiply straight alpha on the CPU, then declare `premultiplied-alpha`: identical
 * results on WebGL2 and WebGPU (WebGPU never applies upload-time premultiplication to
 * typed-array uploads).
 */
function premultiply(src: Uint8ClampedArray): Uint8ClampedArray {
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

/** Create a standalone single-sprite PixiJS texture from a raw baked buffer. */
export function createTextureFromBaked(entry: AtlasBakedInput): Texture {
  const source = new BufferImageSource({
    resource: premultiply(entry.rgba),
    width: entry.width,
    height: entry.height,
    format: 'rgba8unorm',
    alphaMode: 'premultiplied-alpha',
    scaleMode: 'nearest',
    antialias: false,
    autoGenerateMipmaps: false,
    label: `sprite:${entry.id}`,
  });
  return new Texture({ source, label: entry.id, defaultAnchor: { x: entry.anchorX, y: entry.anchorY } });
}

interface Shelf {
  readonly y: number;
  readonly h: number;
  nextX: number;
}

interface ShelfItem {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

interface GenericPlacement<T extends ShelfItem> {
  readonly item: T;
  /** Interior top-left X inside the page (already inset by `ATLAS_GUTTER_PX`). */
  readonly x: number;
  /** Interior top-left Y inside the page (already inset by `ATLAS_GUTTER_PX`). */
  readonly y: number;
}

interface GenericPackedPage<T extends ShelfItem> {
  readonly width: number;
  readonly height: number;
  readonly shelves: Shelf[];
  readonly placements: GenericPlacement<T>[];
  nextShelfY: number;
}

function packItemsIntoShelves<T extends ShelfItem>(
  items: readonly T[],
  pageW: number,
  pageH: number,
): GenericPackedPage<T>[] {
  const sorted = [...items].sort((a, b) => b.height - a.height || b.width - a.width || a.id.localeCompare(b.id));
  const pages: GenericPackedPage<T>[] = [];

  const openPage = (minW: number, minH: number): GenericPackedPage<T> => {
    const page: GenericPackedPage<T> = {
      width: Math.max(pageW, minW),
      height: Math.max(pageH, minH),
      shelves: [],
      placements: [],
      nextShelfY: 0,
    };
    pages.push(page);
    return page;
  };

  for (const item of sorted) {
    const pw = item.width + ATLAS_GUTTER_PX * 2;
    const ph = item.height + ATLAS_GUTTER_PX * 2;
    let placed = false;

    for (const page of pages) {
      for (const shelf of page.shelves) {
        if (shelf.h >= ph && shelf.nextX + pw <= page.width) {
          page.placements.push({ item, x: shelf.nextX + ATLAS_GUTTER_PX, y: shelf.y + ATLAS_GUTTER_PX });
          shelf.nextX += pw;
          placed = true;
          break;
        }
      }
      if (placed) break;
      if (page.nextShelfY + ph <= page.height && pw <= page.width) {
        const shelf: Shelf = { y: page.nextShelfY, h: ph, nextX: pw };
        page.shelves.push(shelf);
        page.nextShelfY += ph;
        page.placements.push({ item, x: ATLAS_GUTTER_PX, y: shelf.y + ATLAS_GUTTER_PX });
        placed = true;
        break;
      }
    }

    if (!placed) {
      const page = openPage(pw, ph);
      const shelf: Shelf = { y: 0, h: ph, nextX: pw };
      page.shelves.push(shelf);
      page.nextShelfY = ph;
      page.placements.push({ item, x: ATLAS_GUTTER_PX, y: ATLAS_GUTTER_PX });
    }
  }

  return pages;
}

/**
 * Blit a sprite buffer into a packed page at `(dstX, dstY)` with `ATLAS_GUTTER_PX` clamped
 * edge extrusion on all 4 sides and 4 corners (preventing rotation/bilinear edge bleed).
 */
function blitWithGutter(
  dst: Uint8ClampedArray,
  pageW: number,
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstX: number,
  dstY: number,
  doPremultiply: boolean,
): void {
  const g = ATLAS_GUTTER_PX;
  for (let y = -g; y < srcH + g; y++) {
    const sy = y < 0 ? 0 : y >= srcH ? srcH - 1 : y;
    const dy = dstY + y;
    for (let x = -g; x < srcW + g; x++) {
      const sx = x < 0 ? 0 : x >= srcW ? srcW - 1 : x;
      const dx = dstX + x;
      const so = (sy * srcW + sx) * 4;
      const doff = (dy * pageW + dx) * 4;
      const a = src[so + 3] ?? 0;
      if (doPremultiply) {
        dst[doff] = (((src[so] ?? 0) * a + 127) / 255) | 0;
        dst[doff + 1] = (((src[so + 1] ?? 0) * a + 127) / 255) | 0;
        dst[doff + 2] = (((src[so + 2] ?? 0) * a + 127) / 255) | 0;
        dst[doff + 3] = a;
      } else {
        dst[doff] = src[so] ?? 0;
        dst[doff + 1] = src[so + 1] ?? 0;
        dst[doff + 2] = src[so + 2] ?? 0;
        dst[doff + 3] = a;
      }
    }
  }
}

/**
 * Blit a single-channel alpha mask as premultiplied-alpha white (`R = A, G = A, B = A, A = A`)
 * with `ATLAS_GUTTER_PX` clamped edge extrusion on all 4 sides & 4 corners.
 */
function blitWhiteSilhouetteWithGutter(
  dst: Uint8ClampedArray,
  pageW: number,
  alphaMask: Uint8Array,
  srcW: number,
  srcH: number,
  dstX: number,
  dstY: number,
): void {
  const g = ATLAS_GUTTER_PX;
  for (let y = -g; y < srcH + g; y++) {
    const sy = y < 0 ? 0 : y >= srcH ? srcH - 1 : y;
    const dy = dstY + y;
    for (let x = -g; x < srcW + g; x++) {
      const sx = x < 0 ? 0 : x >= srcW ? srcW - 1 : x;
      const dx = dstX + x;
      const a = alphaMask[sy * srcW + sx] ?? 0;
      const doff = (dy * pageW + dx) * 4;
      dst[doff] = a;
      dst[doff + 1] = a;
      dst[doff + 2] = a;
      dst[doff + 3] = a;
    }
  }
}

function extractAlphaMaskAndHash(raw: AtlasBakedInput): { alpha: Uint8Array; hash: number } {
  const count = raw.width * raw.height;
  const alpha = new Uint8Array(count);
  let h = 0x811c9dc5;
  h = Math.imul(h ^ raw.width, 0x01000193);
  h = Math.imul(h ^ raw.height, 0x01000193);
  const rgba = raw.rgba;
  for (let i = 0; i < count; i++) {
    const a = rgba[i * 4 + 3] ?? 0;
    alpha[i] = a;
    h = Math.imul(h ^ a, 0x01000193);
  }
  return { alpha, hash: h >>> 0 };
}

function alphaMasksEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

interface UniqueSilhouetteShape extends ShelfItem {
  readonly alpha: Uint8Array;
  readonly members: AtlasBakedInput[];
}

/**
 * Build a deduplicated premultiplied-alpha white `SilhouetteAtlas` (`512×512` default pages,
 * `1 px` extruded gutter). Automatically collapses identical alpha masks (e.g. the P1/P2 banks of each
 * weapon-bound plane) onto the same packed silhouette frame.
 */
export function createSilhouetteAtlas(
  baked: ReadonlyMap<string, AtlasBakedInput>,
  opts?: {
    readonly pageW?: number;
    readonly pageH?: number;
    readonly labelPrefix?: string;
    readonly filter?: (raw: AtlasBakedInput) => boolean;
  },
): SilhouetteAtlas {
  const pageW = opts?.pageW ?? SILHOUETTE_PAGE_W;
  const pageH = opts?.pageH ?? SILHOUETTE_PAGE_H;
  const prefix = opts?.labelPrefix ?? 'atlas';
  const filter = opts?.filter ?? needsSilhouetteSprite;

  const uniqueShapes: UniqueSilhouetteShape[] = [];
  const buckets = new Map<number, UniqueSilhouetteShape[]>();
  let totalSprites = 0;

  // Deterministic ordering by sprite id
  const candidates = [...baked.values()]
    .filter(filter)
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const raw of candidates) {
    totalSprites++;
    const { alpha, hash } = extractAlphaMaskAndHash(raw);
    let bucket = buckets.get(hash);
    let match: UniqueSilhouetteShape | null = null;
    if (bucket) {
      for (let i = 0; i < bucket.length; i++) {
        const candidate = bucket[i]!;
        if (
          candidate.width === raw.width &&
          candidate.height === raw.height &&
          alphaMasksEqual(candidate.alpha, alpha)
        ) {
          match = candidate;
          break;
        }
      }
    }
    if (match) {
      match.members.push(raw);
    } else {
      const shape: UniqueSilhouetteShape = {
        id: raw.id,
        width: raw.width,
        height: raw.height,
        alpha,
        members: [raw],
      };
      uniqueShapes.push(shape);
      if (!bucket) {
        bucket = [];
        buckets.set(hash, bucket);
      }
      bucket.push(shape);
    }
  }

  const packedPages = packItemsIntoShelves(uniqueShapes, pageW, pageH);
  const pageSources: BufferImageSource[] = [];
  const textures = new Map<string, Texture>();

  packedPages.forEach((page, pageIdx) => {
    const buf = new Uint8ClampedArray(page.width * page.height * 4);
    for (const p of page.placements) {
      blitWhiteSilhouetteWithGutter(buf, page.width, p.item.alpha, p.item.width, p.item.height, p.x, p.y);
    }
    const source = new BufferImageSource({
      resource: buf,
      width: page.width,
      height: page.height,
      format: 'rgba8unorm',
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'nearest',
      antialias: false,
      autoGenerateMipmaps: false,
      label: `${prefix}:silhouette:p${pageIdx}`,
    });
    pageSources.push(source);

    for (const p of page.placements) {
      for (const member of p.item.members) {
        const tex = new Texture({
          source,
          frame: new Rectangle(p.x, p.y, member.width, member.height),
          label: `silhouette:${member.id}`,
          defaultAnchor: { x: member.anchorX, y: member.anchorY },
        });
        textures.set(member.id, tex);
      }
    }
  });

  let destroyed = false;
  return {
    get(id: string): Texture | null {
      if (destroyed) return null;
      return textures.get(id) ?? null;
    },
    has(id: string): boolean {
      return !destroyed && textures.has(id);
    },
    get pageSources(): readonly BufferImageSource[] {
      return pageSources;
    },
    get spriteCount(): number {
      return totalSprites;
    },
    get uniqueShapeCount(): number {
      return uniqueShapes.length;
    },
    get vramBytes(): number {
      return computeSourcesVramBytes(pageSources);
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      for (const tex of textures.values()) {
        tex.destroy(false);
      }
      textures.clear();
      for (const src of pageSources) {
        if (!src.destroyed) src.destroy();
      }
      pageSources.length = 0;
    },
  };
}

function wrapExternalTexture(tex: Texture, anchorX?: number, anchorY?: number): Texture {
  return new Texture({
    source: tex.source,
    frame: tex.frame.clone(),
    orig: tex.orig.clone(),
    ...(tex.trim ? { trim: tex.trim.clone() } : {}),
    rotate: tex.rotate,
    ...(tex.label ? { label: tex.label } : {}),
    ...(anchorX !== undefined && anchorY !== undefined
      ? { defaultAnchor: { x: anchorX, y: anchorY } }
      : tex.defaultAnchor
        ? { defaultAnchor: { x: tex.defaultAnchor.x, y: tex.defaultAnchor.y } }
        : {}),
  });
}

class PixiSpriteAtlas implements SpriteAtlas {
  private readonly entries = new Map<SpriteId, AtlasEntry>();
  private readonly _albedoSources: BufferImageSource[] = [];
  private readonly _normalSources: BufferImageSource[] = [];
  private readonly _emissiveSources: BufferImageSource[] = [];
  private readonly _allPageSources: BufferImageSource[] = [];
  private readonly pageSourceSet = new Set<TextureSource>();
  private readonly ownedSources = new Set<TextureSource>();
  private readonly externalSources = new Set<TextureSource>();
  readonly silhouetteAtlas: SilhouetteAtlas | null;
  private destroyed = false;

  constructor(baked: ReadonlyMap<string, AtlasBakedInput>, opts?: PixiAtlasOptions) {
    const pageW = opts?.pageW ?? ATLAS_PAGE_W;
    const pageH = opts?.pageH ?? ATLAS_PAGE_H;
    const includeNormals = opts?.includeNormals ?? true;
    const emissiveMode = opts?.emissiveMode ?? 'all';
    const emissivePageW = opts?.emissivePageW ?? (emissiveMode === 'runtime' ? CORE_EMISSIVE_PAGE_W : 512);
    const emissivePageH = opts?.emissivePageH ?? (emissiveMode === 'runtime' ? CORE_EMISSIVE_PAGE_H : 512);
    const prefix = opts?.labelPrefix ?? 'atlas';

    const items = [...baked.values()];

    // 1. Independently shelf-pack emissive sprites into compact decoupled pages (never mirrored 1:1 with albedo!)
    const emissiveTextures = new Map<string, Texture>();
    if (emissiveMode !== 'none') {
      const emissiveItems = items.filter(
        (raw) =>
          raw.emissiveRgba !== undefined &&
          (emissiveMode === 'all' || isRuntimeEmissiveSpriteId(raw.id)),
      );
      if (emissiveItems.length > 0) {
        const emissivePages = packItemsIntoShelves(emissiveItems, emissivePageW, emissivePageH);
        emissivePages.forEach((ep, epIdx) => {
          const buf = new Uint8ClampedArray(ep.width * ep.height * 4);
          for (const p of ep.placements) {
            blitWithGutter(buf, ep.width, p.item.emissiveRgba!, p.item.width, p.item.height, p.x, p.y, true);
          }
          const emissiveSource = new BufferImageSource({
            resource: buf,
            width: ep.width,
            height: ep.height,
            format: 'rgba8unorm',
            alphaMode: 'premultiplied-alpha',
            scaleMode: 'nearest',
            antialias: false,
            autoGenerateMipmaps: false,
            label: `${prefix}:emissive:p${epIdx}`,
          });
          this._emissiveSources.push(emissiveSource);
          this._allPageSources.push(emissiveSource);
          this.pageSourceSet.add(emissiveSource);

          for (const p of ep.placements) {
            const raw = p.item;
            emissiveTextures.set(
              raw.id,
              new Texture({
                source: emissiveSource,
                frame: new Rectangle(p.x, p.y, raw.width, raw.height),
                label: `${raw.id}:emissive`,
                defaultAnchor: { x: raw.anchorX, y: raw.anchorY },
              }),
            );
          }
        });
      }
    }

    // 2. Shelf-pack Albedo (+ optional Normal pages ONLY when `includeNormals` and sprites carry `normalRgba`)
    const albedoPages = packItemsIntoShelves(items, pageW, pageH);
    albedoPages.forEach((page, pageIdx) => {
      const byteLen = page.width * page.height * 4;
      const albedoBuf = new Uint8ClampedArray(byteLen);
      const hasNormal = includeNormals && page.placements.some((p) => p.item.normalRgba !== undefined);
      const normalBuf = hasNormal ? new Uint8ClampedArray(byteLen) : null;

      for (const p of page.placements) {
        blitWithGutter(albedoBuf, page.width, p.item.rgba, p.item.width, p.item.height, p.x, p.y, true);
        if (normalBuf && p.item.normalRgba) {
          blitWithGutter(normalBuf, page.width, p.item.normalRgba, p.item.width, p.item.height, p.x, p.y, false);
        }
      }

      const albedoSource = new BufferImageSource({
        resource: albedoBuf,
        width: page.width,
        height: page.height,
        format: 'rgba8unorm',
        alphaMode: 'premultiplied-alpha',
        scaleMode: 'nearest',
        antialias: false,
        autoGenerateMipmaps: false,
        label: `${prefix}:albedo:p${pageIdx}`,
      });
      this._albedoSources.push(albedoSource);
      this._allPageSources.push(albedoSource);
      this.pageSourceSet.add(albedoSource);

      let normalSource: BufferImageSource | null = null;
      if (normalBuf) {
        normalSource = new BufferImageSource({
          resource: normalBuf,
          width: page.width,
          height: page.height,
          format: 'rgba8unorm',
          alphaMode: 'no-premultiply-alpha',
          scaleMode: 'nearest',
          antialias: false,
          autoGenerateMipmaps: false,
          label: `${prefix}:normal:p${pageIdx}`,
        });
        this._normalSources.push(normalSource);
        this._allPageSources.push(normalSource);
        this.pageSourceSet.add(normalSource);
      }

      for (const p of page.placements) {
        const raw = p.item;
        const anchor = { x: raw.anchorX, y: raw.anchorY };
        const texture = new Texture({
          source: albedoSource,
          frame: new Rectangle(p.x, p.y, raw.width, raw.height),
          label: raw.id,
          defaultAnchor: anchor,
        });
        const normalTexture =
          raw.normalRgba && normalSource
            ? new Texture({
                source: normalSource,
                frame: new Rectangle(p.x, p.y, raw.width, raw.height),
                label: `${raw.id}:normal`,
                defaultAnchor: anchor,
              })
            : null;
        const emissiveTexture = emissiveTextures.get(raw.id) ?? null;

        this.entries.set(raw.id as SpriteId, {
          texture,
          width: raw.width,
          height: raw.height,
          pixelScale: raw.pixelScale ?? 1,
          anchorX: raw.anchorX,
          anchorY: raw.anchorY,
          normalTexture,
          emissiveTexture,
          origin: 'procedural',
          layer: raw.layer, // a1
        });
      }
    });

    // 3. Optional paired premultiplied-alpha white SilhouetteAtlas
    if (opts?.buildSilhouettes) {
      this.silhouetteAtlas = createSilhouetteAtlas(baked, {
        pageW: opts.silhouettePageW ?? SILHOUETTE_PAGE_W,
        pageH: opts.silhouettePageH ?? SILHOUETTE_PAGE_H,
        labelPrefix: prefix,
      });
      for (const src of this.silhouetteAtlas.pageSources) {
        this._allPageSources.push(src);
        this.pageSourceSet.add(src);
      }
    } else {
      this.silhouetteAtlas = null;
    }
  }

  get ids(): readonly SpriteId[] {
    return [...this.entries.keys()];
  }

  get pageSources(): readonly BufferImageSource[] {
    return this._allPageSources;
  }

  get albedoPageSources(): readonly BufferImageSource[] {
    return this._albedoSources;
  }

  get normalPageSources(): readonly BufferImageSource[] {
    return this._normalSources;
  }

  get emissivePageSources(): readonly BufferImageSource[] {
    return this._emissiveSources;
  }

  get vramBytes(): number {
    return computeSourcesVramBytes(this._allPageSources);
  }

  has(id: string): id is SpriteId {
    return this.entries.has(id as SpriteId);
  }

  entry(id: SpriteId): AtlasEntry {
    if (this.destroyed) throw new Error('SpriteAtlas used after destroy()');
    const e = this.entries.get(id);
    if (!e) throw new Error(`SpriteAtlas: unknown sprite id '${id}'`);
    return e;
  }

  get(id: SpriteId): Texture {
    return this.entry(id).texture;
  }

  silhouette(id: SpriteId): Texture | null {
    if (this.destroyed || !this.silhouetteAtlas) return null;
    return this.silhouetteAtlas.get(id);
  }

  private isSourceUsedElsewhere(src: TextureSource, ignoreId: SpriteId): boolean {
    for (const [k, e] of this.entries) {
      if (k === ignoreId) continue;
      if (e.texture.source === src || e.normalTexture?.source === src || e.emissiveTexture?.source === src) {
        return true;
      }
    }
    return false;
  }

  private registerOverrideSource(src: TextureSource, ownsSource: boolean | undefined): void {
    if (this.pageSourceSet.has(src)) return;
    if (ownsSource === false) {
      this.ownedSources.delete(src);
      this.externalSources.add(src);
      return;
    }
    if (ownsSource === true) {
      this.externalSources.delete(src);
      this.ownedSources.add(src);
      return;
    }
    if (this.externalSources.has(src)) return;
    this.ownedSources.add(src);
  }

  private destroyOwnedSourceIfUnused(src: TextureSource | undefined, keepSources: ReadonlySet<TextureSource>, id: SpriteId): void {
    if (!src) return;
    if (keepSources.has(src)) return;
    if (this.pageSourceSet.has(src)) return;
    if (!this.ownedSources.has(src)) return;
    if (this.isSourceUsedElsewhere(src, id)) return;
    this.ownedSources.delete(src);
    if (!src.destroyed) src.destroy();
  }

  override(
    id: SpriteId,
    texture: Texture,
    optsOrAnchorX?: number | AtlasOverrideOptions,
    anchorY?: number,
  ): void {
    if (this.destroyed) throw new Error('SpriteAtlas used after destroy()');
    const opts: AtlasOverrideOptions =
      typeof optsOrAnchorX === 'number'
        ? { anchorX: optsOrAnchorX, ...(anchorY !== undefined ? { anchorY } : {}) }
        : (optsOrAnchorX ?? {});

    const prev = this.entries.get(id);
    const ax = opts.anchorX ?? prev?.anchorX ?? texture.defaultAnchor?.x ?? 0.5;
    const ay = opts.anchorY ?? prev?.anchorY ?? texture.defaultAnchor?.y ?? 0.5;
    const pixelScale = opts.pixelScale ?? prev?.pixelScale ?? 1;
    const rawNormal = opts.normalTexture !== undefined ? opts.normalTexture : null;
    const rawEmissive = opts.emissiveTexture !== undefined ? opts.emissiveTexture : null;

    const nextTexture = opts.ownsSource === false ? wrapExternalTexture(texture, ax, ay) : texture;
    const nextNormal = rawNormal ? (opts.ownsSource === false ? wrapExternalTexture(rawNormal, ax, ay) : rawNormal) : null;
    const nextEmissive = rawEmissive
      ? opts.ownsSource === false
        ? wrapExternalTexture(rawEmissive, ax, ay)
        : rawEmissive
      : null;

    const keepSources = new Set<TextureSource>([nextTexture.source]);
    if (nextNormal) keepSources.add(nextNormal.source);
    if (nextEmissive) keepSources.add(nextEmissive.source);

    if (prev) {
      const prevMainSrc = prev.texture.source;
      const prevNormSrc = prev.normalTexture?.source;
      const prevEmisSrc = prev.emissiveTexture?.source;

      if (prev.texture !== nextTexture) prev.texture.destroy(false);
      if (prev.normalTexture && prev.normalTexture !== nextNormal) prev.normalTexture.destroy(false);
      if (prev.emissiveTexture && prev.emissiveTexture !== nextEmissive) prev.emissiveTexture.destroy(false);

      this.destroyOwnedSourceIfUnused(prevMainSrc, keepSources, id);
      this.destroyOwnedSourceIfUnused(prevNormSrc, keepSources, id);
      this.destroyOwnedSourceIfUnused(prevEmisSrc, keepSources, id);
    }

    this.registerOverrideSource(nextTexture.source, opts.ownsSource);
    if (nextNormal) this.registerOverrideSource(nextNormal.source, opts.ownsSource);
    if (nextEmissive) this.registerOverrideSource(nextEmissive.source, opts.ownsSource);

    this.entries.set(id, {
      texture: nextTexture,
      width: nextTexture.frame.width,
      height: nextTexture.frame.height,
      pixelScale,
      anchorX: ax,
      anchorY: ay,
      normalTexture: nextNormal,
      emissiveTexture: nextEmissive,
      origin: 'aseprite',
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const e of this.entries.values()) {
      e.texture.destroy(false);
      e.normalTexture?.destroy(false);
      e.emissiveTexture?.destroy(false);
    }
    this.entries.clear();

    this.silhouetteAtlas?.destroy();

    for (const src of this._albedoSources) {
      if (!src.destroyed) src.destroy();
    }
    for (const src of this._normalSources) {
      if (!src.destroyed) src.destroy();
    }
    for (const src of this._emissiveSources) {
      if (!src.destroyed) src.destroy();
    }
    this._albedoSources.length = 0;
    this._normalSources.length = 0;
    this._emissiveSources.length = 0;
    this._allPageSources.length = 0;
    this.pageSourceSet.clear();

    for (const src of this.ownedSources) {
      if (!src.destroyed) src.destroy();
    }
    this.ownedSources.clear();
    this.externalSources.clear();
  }
}

/** Shelf-pack baked RGBA (+ optional normal/emissive/silhouette) buffers into PixiJS v8 WebGL2 atlas pages. */
export function createPixiAtlas<K extends string = SpriteId>(
  baked: ReadonlyMap<K, AtlasBakedInput>,
  opts?: PixiAtlasOptions,
): SpriteAtlas {
  return new PixiSpriteAtlas(baked, opts);
}

/**
 * Runtime Hybrid Core + Lazy Sector Pack `SpriteAtlas` (`<= 10 MB` Sprite/Atlas VRAM):
 *  - Core stays resident across the entire session (`1024×1024` albedo + `512×512` deduped silhouette = `5.0 MB`).
 *  - Active Sector Pack mounts/unmounts cleanly per sector (`1024×512` albedo + `512×512` silhouette + `256×256` emissive = `3.25 MB`).
 *  - Total active Sprite/Atlas VRAM `<= 8.53 MB <= 10.0 MB`!
 */
class HybridPixiSpriteAtlas implements HybridSpriteAtlas {
  private readonly core: PixiSpriteAtlas;
  private sector: PixiSpriteAtlas | null = null;
  private _activeSectorId: string | null = null;
  private readonly includeNormals: boolean;
  private destroyed = false;
  private rawAliases: ReadonlyMap<string, string> = new Map();
  private aliases: ReadonlyMap<string, string> = new Map();
  // a1: dev-only legacy lookup audit state (null when disabled -> zero overhead)
  private v8SpriteIds: ReadonlySet<string> | null = null;
  private legacyLookups: Map<string, { count: number; layer: string }> | null = null;
  // end a1

  constructor(
    coreBaked: ReadonlyMap<string, AtlasBakedInput>,
    opts?: { readonly includeNormals?: boolean },
  ) {
    this.includeNormals = opts?.includeNormals ?? false;
    this.core = new PixiSpriteAtlas(coreBaked, {
      pageW: CORE_ATLAS_PAGE_W,
      pageH: CORE_ATLAS_PAGE_H,
      emissiveMode: 'runtime',
      emissivePageW: CORE_EMISSIVE_PAGE_W,
      emissivePageH: CORE_EMISSIVE_PAGE_H,
      includeNormals: this.includeNormals,
      buildSilhouettes: true,
      silhouettePageW: SILHOUETTE_PAGE_W,
      silhouettePageH: SILHOUETTE_PAGE_H,
      labelPrefix: 'core',
    });
  }

  get activeSectorId(): string | null {
    return this._activeSectorId;
  }

  get ids(): readonly SpriteId[] {
    if (!this.sector) return this.core.ids;
    const seen = new Set<SpriteId>(this.core.ids);
    for (const id of this.sector.ids) seen.add(id);
    return [...seen];
  }

  get corePageSources(): readonly BufferImageSource[] {
    return this.core.pageSources;
  }

  get sectorPageSources(): readonly BufferImageSource[] {
    return this.sector ? this.sector.pageSources : [];
  }

  get pageSources(): readonly BufferImageSource[] {
    const out: BufferImageSource[] = [...this.core.pageSources];
    if (this.sector) out.push(...this.sector.pageSources);
    return out;
  }

  get coreVramBytes(): number {
    return this.core.vramBytes;
  }

  get sectorVramBytes(): number {
    return this.sector ? this.sector.vramBytes : 0;
  }

  get atlasVramBytes(): number {
    return this.coreVramBytes + this.sectorVramBytes;
  }

  get vramBytes(): number {
    return this.atlasVramBytes;
  }

  get coreSilhouetteSpriteCount(): number {
    return this.core.silhouetteAtlas?.spriteCount ?? 0;
  }

  get coreSilhouetteUniqueCount(): number {
    return this.core.silhouetteAtlas?.uniqueShapeCount ?? 0;
  }

  get sectorSilhouetteSpriteCount(): number {
    return this.sector?.silhouetteAtlas?.spriteCount ?? 0;
  }

  get sectorSilhouetteUniqueCount(): number {
    return this.sector?.silhouetteAtlas?.uniqueShapeCount ?? 0;
  }

  getCoreGpuSources(): readonly BufferImageSource[] {
    return this.core.pageSources;
  }

  getSectorGpuSources(): readonly BufferImageSource[] {
    return this.sector ? this.sector.pageSources : [];
  }

  private rebuildActiveAliases(): void {
    const active = new Map<string, string>();
    for (const [legacyId, target] of this.rawAliases) {
      if ((this.sector?.has(target) ?? false) || this.core.has(target)) {
        active.set(legacyId, target);
      }
    }
    this.aliases = active;
  }

  setAliases(aliases: ReadonlyMap<string, string>): void {
    this.rawAliases = new Map(aliases);
    this.rebuildActiveAliases();
  }

  // a1: dev-only legacy lookup audit on layers L1-L6 (zero cost when disabled)
  setV8SpriteIds(ids: ReadonlySet<string>): void {
    this.v8SpriteIds = ids;
  }

  setLegacyLookupTracking(enabled: boolean): void {
    if (!enabled) {
      this.legacyLookups = null;
    } else if (this.legacyLookups === null) {
      this.legacyLookups = new Map();
    }
  }

  getLegacyLookups(): Record<string, LegacyLookupRecord> {
    if (this.legacyLookups === null) return {};
    const out: Record<string, LegacyLookupRecord> = {};
    for (const [k, v] of this.legacyLookups) out[k] = { count: v.count, layer: v.layer };
    return out;
  }

  resetLegacyLookups(): void {
    this.legacyLookups?.clear();
  }
  // end a1

  has(id: string): id is SpriteId {
    if (this.destroyed) return false;
    if (this.aliases.has(id)) return true;
    return (this.sector?.has(id) ?? false) || this.core.has(id);
  }

  entry(id: SpriteId): AtlasEntry {
    if (this.destroyed) throw new Error('HybridSpriteAtlas used after destroy()');
    const alias = this.aliases.get(id);
    if (alias !== undefined) {
      return this.sector?.has(alias) ? this.sector.entry(alias as SpriteId) : this.core.entry(alias as SpriteId);
    }
    const e = this.sector?.has(id) ? this.sector.entry(id) : this.core.entry(id);
    // a1: record unaliased legacy lookups on L1-L6 only when tracking is explicitly enabled
    if (
      this.legacyLookups !== null &&
      e.layer !== undefined &&
      LEGACY_AUDIT_LAYERS.has(e.layer) &&
      !isV8NativeSpriteId(id, this.v8SpriteIds)
    ) {
      const prev = this.legacyLookups.get(id);
      if (prev !== undefined) prev.count += 1;
      else this.legacyLookups.set(id, { count: 1, layer: e.layer });
    }
    // end a1
    return e;
  }

  get(id: SpriteId): Texture {
    return this.entry(id).texture;
  }

  silhouette(id: SpriteId): Texture | null {
    if (this.destroyed) return null;
    const alias = this.aliases.get(id);
    if (alias !== undefined) {
      if (this.sector?.has(alias)) return this.sector.silhouette(alias as SpriteId);
      return this.core.silhouette(alias as SpriteId);
    }
    if (this.sector) {
      const s = this.sector.silhouette(id);
      if (s) return s;
    }
    return this.core.silhouette(id);
  }

  /**
   * Unmount & destroy all GPU textures and `BufferImageSource`s belonging to the active Sector Pack.
   * Callers MUST first detach all `SpritePool` textures (`Texture.EMPTY`) and destroy dynamic sub-textures!
   */
  unmountSectorPack(): void {
    if (this.sector) {
      this.sector.destroy();
      this.sector = null;
    }
    this._activeSectorId = null;
    this.rebuildActiveAliases();
  }

  /**
   * Mount a freshly baked Sector Pack (`1024×512` albedo + `512×512` silhouette + `256×256` runtime emissive;
   * v0.8 stage packs may supply `pageH: 1024` for large boss wash sprites).
   * Automatically destroys any previously mounted Sector Pack if still active.
   */
  mountSectorPack(
    sectorId: string,
    sectorBaked: ReadonlyMap<string, AtlasBakedInput>,
    opts?: { readonly pageW?: number; readonly pageH?: number },
  ): void {
    if (this.destroyed) throw new Error('HybridSpriteAtlas used after destroy()');
    this.unmountSectorPack();
    this.sector = new PixiSpriteAtlas(sectorBaked, {
      pageW: opts?.pageW ?? SECTOR_ATLAS_PAGE_W,
      pageH: opts?.pageH ?? SECTOR_ATLAS_PAGE_H,
      emissiveMode: 'runtime',
      emissivePageW: EMISSIVE_PAGE_W,
      emissivePageH: EMISSIVE_PAGE_H,
      includeNormals: this.includeNormals,
      buildSilhouettes: true,
      silhouettePageW: SILHOUETTE_PAGE_W,
      silhouettePageH: SILHOUETTE_PAGE_H,
      labelPrefix: `sector:${sectorId}`,
    });
    this._activeSectorId = sectorId;
    this.rebuildActiveAliases();
  }

  override(
    id: SpriteId,
    texture: Texture,
    optsOrAnchorX?: number | AtlasOverrideOptions,
    anchorY?: number,
  ): void {
    if (this.destroyed) throw new Error('HybridSpriteAtlas used after destroy()');
    if (this.sector?.has(id)) {
      this.sector.override(id, texture, optsOrAnchorX, anchorY);
    } else {
      this.core.override(id, texture, optsOrAnchorX, anchorY);
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unmountSectorPack();
    this.core.destroy();
  }
}

/** Create the runtime Hybrid Core + Lazy Sector Pack `SpriteAtlas`. */
export function createHybridSpriteAtlas<K extends string = SpriteId>(
  coreBaked: ReadonlyMap<K, AtlasBakedInput>,
  opts?: { readonly includeNormals?: boolean },
): HybridSpriteAtlas {
  return new HybridPixiSpriteAtlas(coreBaked, opts);
}

function stripFrameExt(frameName: string): string {
  return frameName.replace(/\.(png|aseprite|ase)$/i, '');
}

function indexSheetFrames(sheet: Spritesheet): Map<string, Texture> {
  const out = new Map<string, Texture>();
  for (const [frameName, tex] of Object.entries(sheet.textures)) {
    out.set(stripFrameExt(frameName), tex);
  }
  return out;
}

function rectsEqual(a: Rectangle | undefined, b: Rectangle | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function isSidecarFrameCompatible(albedo: Texture, sidecar: Texture | undefined): sidecar is Texture {
  if (!sidecar) return false;
  if (sidecar.frame.width !== albedo.frame.width || sidecar.frame.height !== albedo.frame.height) return false;
  if (!rectsEqual(sidecar.orig, albedo.orig)) return false;
  if (!rectsEqual(sidecar.trim, albedo.trim)) return false;
  if (sidecar.rotate !== albedo.rotate) return false;
  return true;
}

/**
 * Extension hook: overlay an Aseprite "Array/Hash" JSON export (plus optional paired
 * `normalJsonUrl` and `emissiveJsonUrl` sidecar sheets) onto the atlas.
 */
export async function loadAsepriteSheet(
  atlas: SpriteAtlas,
  jsonUrl: string,
  opts?: LoadAsepriteSheetOptions,
): Promise<SpriteId[]> {
  const [sheet, normalSheet, emissiveSheet] = await Promise.all([
    Assets.load<Spritesheet>(jsonUrl),
    opts?.normalJsonUrl ? Assets.load<Spritesheet>(opts.normalJsonUrl) : Promise.resolve(null),
    opts?.emissiveJsonUrl ? Assets.load<Spritesheet>(opts.emissiveJsonUrl) : Promise.resolve(null),
  ]);

  sheet.textureSource.scaleMode = 'nearest';
  if (normalSheet) normalSheet.textureSource.scaleMode = 'nearest';
  if (emissiveSheet) emissiveSheet.textureSource.scaleMode = 'nearest';

  const normalMap = normalSheet ? indexSheetFrames(normalSheet) : null;
  const emissiveMap = emissiveSheet ? indexSheetFrames(emissiveSheet) : null;

  const replaced: SpriteId[] = [];
  for (const [frameName, texture] of Object.entries(sheet.textures)) {
    const id = stripFrameExt(frameName);
    if (!atlas.has(id)) continue;
    const anchor = texture.defaultAnchor;
    const rawNormal = normalMap?.get(id);
    const rawEmissive = emissiveMap?.get(id);
    atlas.override(id, texture, {
      ...(anchor ? { anchorX: anchor.x, anchorY: anchor.y } : {}),
      ...(opts?.pixelScale !== undefined ? { pixelScale: opts.pixelScale } : {}),
      normalTexture: isSidecarFrameCompatible(texture, rawNormal) ? rawNormal : null,
      emissiveTexture: isSidecarFrameCompatible(texture, rawEmissive) ? rawEmissive : null,
      ownsSource: false,
    });
    replaced.push(id);
  }
  return replaced;
}

/** v0.8 committed sprite pack manifest (schema v1, `assets/sprites/<pack>/manifest.json`). */
export interface SpriteManifestV1 {
  readonly version: 1;
  readonly generator: string;
  readonly image: string;
  readonly sprites: readonly {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
    /** Integer pixel anchor inside the frame (normalised on load). */
    readonly anchorX: number;
    readonly anchorY: number;
    readonly layer: RawBakedSprite['layer'];
    readonly pixelScale: 1;
    readonly silhouette: boolean;
    readonly tags: readonly string[];
  }[];
}

/**
 * Slice a decoded manifest sheet (straight RGBA8, `sheetW` wide) into atlas inputs at `pixelScale: 1`.
 * Merge the result into the baked map handed to `createHybridSpriteAtlas`; silhouettes (shadows, hit-flash)
 * then follow the usual `needsSilhouetteSprite` layer rule (L2/L3 sprites), exactly like baked sprites.
 */
export function sliceManifestSprites(
  manifest: SpriteManifestV1,
  sheetRgba: Uint8ClampedArray,
  sheetW: number,
): Map<string, AtlasBakedInput> {
  const out = new Map<string, AtlasBakedInput>();
  for (const s of manifest.sprites) {
    const rgba = new Uint8ClampedArray(s.w * s.h * 4);
    for (let row = 0; row < s.h; row++) {
      const src = ((s.y + row) * sheetW + s.x) * 4;
      rgba.set(sheetRgba.subarray(src, src + s.w * 4), row * s.w * 4);
    }
    out.set(s.id, {
      id: s.id,
      width: s.w,
      height: s.h,
      pixelScale: 1,
      anchorX: s.anchorX / s.w,
      anchorY: s.anchorY / s.h,
      layer: s.layer,
      silhouette: s.silhouette,
      rgba,
    });
  }
  return out;
}
