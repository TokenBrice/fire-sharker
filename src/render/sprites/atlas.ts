/**
 * Unified shelf-packed `SpriteAtlas` (ARCHITECTURE.md §4.3, IMPLEMENTATION_PLAN_V0.3.md).
 *
 * Every renderer draw call resolves sprites through `atlas.get(id)` / `atlas.entry(id)`.
 * Procedural sprites are shelf-packed into shared `2048×1024` premultiplied WebGL2
 * `BufferImageSource` pages with a `>= 1 px` edge-extrusion gutter around every frame
 * (preventing rotation bleed on quantized 16-angle sprites). Paired tangent-space
 * `normalRgba` and `emissiveRgba` sidecar pages are packed identically when present.
 *
 * Later, an Aseprite `sprites.png + sprites.json` export (with optional normal/emissive
 * sidecar sheets) can override any id via `loadAsepriteSheet()` with zero renderer or
 * gameplay changes. Single-frame `override()` calls `prev.texture.destroy(false)` so
 * shared shelf pages stay 100% live for every sibling frame.
 */

import { Assets, BufferImageSource, Rectangle, Texture, type Spritesheet, type TextureSource } from 'pixi.js';
import type { RawBakedSprite, SpriteId } from './proceduralBakery';

export type { RawBakedSprite, SpriteId } from './proceduralBakery';

/** Default WebGL2 shelf-atlas page dimensions & edge-extrusion gutter width (px). */
export const ATLAS_PAGE_W = 2048;
export const ATLAS_PAGE_H = 1024;
export const ATLAS_GUTTER_PX = 1;

/** Structural input accepted by `createPixiAtlas` (matches both `RawBakedSprite` & `BakedSprite2x`). */
export type AtlasBakedInput = Omit<RawBakedSprite, 'id'> & { readonly id: string };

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

export interface SpriteAtlas {
  /** Texture for a sprite id (throws on unknown ids: a missing sprite is a content bug). */
  get(id: SpriteId): Texture;
  /** Full entry including authored anchor, pixelScale, and optional normal/emissive textures. */
  entry(id: SpriteId): AtlasEntry;
  has(id: string): id is SpriteId;
  readonly ids: readonly SpriteId[];
  /** Shared shelf-packed `BufferImageSource` pages owned by this atlas. */
  readonly pageSources: readonly BufferImageSource[];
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

/**
 * Premultiply straight alpha on the CPU, then declare `premultiplied-alpha`: identical
 * results on WebGL2 and WebGPU (WebGPU never applies upload-time premultiplication to
 * typed-array uploads).
 */
function premultiply(src: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] ?? 0;
    out[i] = ((src[i] ?? 0) * a + 127) / 255;
    out[i + 1] = ((src[i + 1] ?? 0) * a + 127) / 255;
    out[i + 2] = ((src[i + 2] ?? 0) * a + 127) / 255;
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

interface Placement {
  readonly raw: AtlasBakedInput;
  /** Interior top-left X inside the page (already inset by `ATLAS_GUTTER_PX`). */
  readonly x: number;
  /** Interior top-left Y inside the page (already inset by `ATLAS_GUTTER_PX`). */
  readonly y: number;
}

interface PackedPage {
  readonly width: number;
  readonly height: number;
  readonly shelves: Shelf[];
  readonly placements: Placement[];
  nextShelfY: number;
  hasNormal: boolean;
  hasEmissive: boolean;
}

function packIntoShelves(items: readonly AtlasBakedInput[]): PackedPage[] {
  // Deterministic descending-height sort for tight shelf packing
  const sorted = [...items].sort((a, b) => b.height - a.height || b.width - a.width || a.id.localeCompare(b.id));
  const pages: PackedPage[] = [];

  const openPage = (minW: number, minH: number): PackedPage => {
    const page: PackedPage = {
      width: Math.max(ATLAS_PAGE_W, minW),
      height: Math.max(ATLAS_PAGE_H, minH),
      shelves: [],
      placements: [],
      nextShelfY: 0,
      hasNormal: false,
      hasEmissive: false,
    };
    pages.push(page);
    return page;
  };

  for (const raw of sorted) {
    const pw = raw.width + ATLAS_GUTTER_PX * 2;
    const ph = raw.height + ATLAS_GUTTER_PX * 2;
    let placed = false;

    for (const page of pages) {
      // 1. Try existing shelves on this page
      for (const shelf of page.shelves) {
        if (shelf.h >= ph && shelf.nextX + pw <= page.width) {
          page.placements.push({ raw, x: shelf.nextX + ATLAS_GUTTER_PX, y: shelf.y + ATLAS_GUTTER_PX });
          shelf.nextX += pw;
          if (raw.normalRgba) page.hasNormal = true;
          if (raw.emissiveRgba) page.hasEmissive = true;
          placed = true;
          break;
        }
      }
      if (placed) break;
      // 2. Open a new shelf on this page if room remains
      if (page.nextShelfY + ph <= page.height && pw <= page.width) {
        const shelf: Shelf = { y: page.nextShelfY, h: ph, nextX: pw };
        page.shelves.push(shelf);
        page.nextShelfY += ph;
        page.placements.push({ raw, x: ATLAS_GUTTER_PX, y: shelf.y + ATLAS_GUTTER_PX });
        if (raw.normalRgba) page.hasNormal = true;
        if (raw.emissiveRgba) page.hasEmissive = true;
        placed = true;
        break;
      }
    }

    if (!placed) {
      const page = openPage(pw, ph);
      const shelf: Shelf = { y: 0, h: ph, nextX: pw };
      page.shelves.push(shelf);
      page.nextShelfY = ph;
      page.placements.push({ raw, x: ATLAS_GUTTER_PX, y: ATLAS_GUTTER_PX });
      if (raw.normalRgba) page.hasNormal = true;
      if (raw.emissiveRgba) page.hasEmissive = true;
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
        dst[doff] = ((src[so] ?? 0) * a + 127) / 255;
        dst[doff + 1] = ((src[so + 1] ?? 0) * a + 127) / 255;
        dst[doff + 2] = ((src[so + 2] ?? 0) * a + 127) / 255;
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

class PixiSpriteAtlas implements SpriteAtlas {
  private readonly entries = new Map<SpriteId, AtlasEntry>();
  private readonly _pageSources: BufferImageSource[] = [];
  private readonly pageSourceSet = new Set<TextureSource>();
  private readonly unsharedOverrideSources = new Set<TextureSource>();
  private readonly sharedExternalSources = new Set<TextureSource>();
  private destroyed = false;

  constructor(baked: ReadonlyMap<string, AtlasBakedInput>) {
    const pages = packIntoShelves([...baked.values()]);

    pages.forEach((page, pageIdx) => {
      const byteLen = page.width * page.height * 4;
      const albedoBuf = new Uint8ClampedArray(byteLen);
      const normalBuf = page.hasNormal ? new Uint8ClampedArray(byteLen) : null;
      const emissiveBuf = page.hasEmissive ? new Uint8ClampedArray(byteLen) : null;

      for (const p of page.placements) {
        blitWithGutter(albedoBuf, page.width, p.raw.rgba, p.raw.width, p.raw.height, p.x, p.y, true);
        if (normalBuf && p.raw.normalRgba) {
          blitWithGutter(normalBuf, page.width, p.raw.normalRgba, p.raw.width, p.raw.height, p.x, p.y, false);
        }
        if (emissiveBuf && p.raw.emissiveRgba) {
          blitWithGutter(emissiveBuf, page.width, p.raw.emissiveRgba, p.raw.width, p.raw.height, p.x, p.y, true);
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
        label: `atlas:albedo:p${pageIdx}`,
      });
      this._pageSources.push(albedoSource);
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
          label: `atlas:normal:p${pageIdx}`,
        });
        this._pageSources.push(normalSource);
        this.pageSourceSet.add(normalSource);
      }

      let emissiveSource: BufferImageSource | null = null;
      if (emissiveBuf) {
        emissiveSource = new BufferImageSource({
          resource: emissiveBuf,
          width: page.width,
          height: page.height,
          format: 'rgba8unorm',
          alphaMode: 'premultiplied-alpha',
          scaleMode: 'nearest',
          antialias: false,
          autoGenerateMipmaps: false,
          label: `atlas:emissive:p${pageIdx}`,
        });
        this._pageSources.push(emissiveSource);
        this.pageSourceSet.add(emissiveSource);
      }

      for (const p of page.placements) {
        const raw = p.raw;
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
        const emissiveTexture =
          raw.emissiveRgba && emissiveSource
            ? new Texture({
                source: emissiveSource,
                frame: new Rectangle(p.x, p.y, raw.width, raw.height),
                label: `${raw.id}:emissive`,
                defaultAnchor: anchor,
              })
            : null;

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
        });
      }
    });
  }

  get ids(): readonly SpriteId[] {
    return [...this.entries.keys()];
  }

  get pageSources(): readonly BufferImageSource[] {
    return this._pageSources;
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

  private isSourceUsedElsewhere(src: TextureSource, ignoreId: SpriteId): boolean {
    for (const [k, e] of this.entries) {
      if (k === ignoreId) continue;
      if (e.texture.source === src || e.normalTexture?.source === src || e.emissiveTexture?.source === src) {
        return true;
      }
    }
    return false;
  }

  private registerOverrideSource(src: TextureSource, id: SpriteId, ownsSource: boolean | undefined): void {
    if (this.pageSourceSet.has(src)) return;
    if (ownsSource === false) {
      this.unsharedOverrideSources.delete(src);
      this.sharedExternalSources.add(src);
      return;
    }
    if (this.sharedExternalSources.has(src)) return;
    if (this.isSourceUsedElsewhere(src, id)) {
      this.unsharedOverrideSources.delete(src);
      this.sharedExternalSources.add(src);
      return;
    }
    this.unsharedOverrideSources.add(src);
  }

  private destroyUnsharedSourceIfOwned(src: TextureSource | undefined, keepSources: ReadonlySet<TextureSource>, id: SpriteId): void {
    if (!src) return;
    if (keepSources.has(src)) return;
    if (this.pageSourceSet.has(src)) return;
    if (!this.unsharedOverrideSources.has(src)) return;
    if (this.isSourceUsedElsewhere(src, id)) {
      this.unsharedOverrideSources.delete(src);
      this.sharedExternalSources.add(src);
      return;
    }
    this.unsharedOverrideSources.delete(src);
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
    const nextNormal = opts.normalTexture !== undefined ? opts.normalTexture : null;
    const nextEmissive = opts.emissiveTexture !== undefined ? opts.emissiveTexture : null;

    const keepSources = new Set<TextureSource>([texture.source]);
    if (nextNormal) keepSources.add(nextNormal.source);
    if (nextEmissive) keepSources.add(nextEmissive.source);

    if (prev) {
      const prevMainSrc = prev.texture.source;
      const prevNormSrc = prev.normalTexture?.source;
      const prevEmisSrc = prev.emissiveTexture?.source;

      // NEVER destroy(true) on a shared shelf page — destroy only the Texture wrapper
      if (prev.texture !== texture) prev.texture.destroy(false);
      if (prev.normalTexture && prev.normalTexture !== nextNormal) prev.normalTexture.destroy(false);
      if (prev.emissiveTexture && prev.emissiveTexture !== nextEmissive) prev.emissiveTexture.destroy(false);

      // Only destroy underlying source if `prev` was itself an unshared override
      this.destroyUnsharedSourceIfOwned(prevMainSrc, keepSources, id);
      this.destroyUnsharedSourceIfOwned(prevNormSrc, keepSources, id);
      this.destroyUnsharedSourceIfOwned(prevEmisSrc, keepSources, id);
    }

    this.registerOverrideSource(texture.source, id, opts.ownsSource);
    if (nextNormal) this.registerOverrideSource(nextNormal.source, id, opts.ownsSource);
    if (nextEmissive) this.registerOverrideSource(nextEmissive.source, id, opts.ownsSource);

    this.entries.set(id, {
      texture,
      width: texture.frame.width,
      height: texture.frame.height,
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

    for (const src of this._pageSources) {
      if (!src.destroyed) src.destroy();
    }
    this._pageSources.length = 0;
    this.pageSourceSet.clear();

    for (const src of this.unsharedOverrideSources) {
      if (!src.destroyed) src.destroy();
    }
    this.unsharedOverrideSources.clear();
    this.sharedExternalSources.clear();
  }
}

/** Shelf-pack baked RGBA (+ optional normal/emissive) buffers into PixiJS v8 WebGL2 atlas pages. */
export function createPixiAtlas<K extends string = SpriteId>(baked: ReadonlyMap<K, AtlasBakedInput>): SpriteAtlas {
  return new PixiSpriteAtlas(baked);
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

/**
 * Extension hook: overlay an Aseprite "Array/Hash" JSON export (plus optional paired
 * `normalJsonUrl` and `emissiveJsonUrl` sidecar sheets) onto the atlas.
 * Frames named like a `SpriteId` (optionally with `.png`/`.aseprite`/`.ase`) replace the
 * procedural sprite; unknown frames are ignored. Frame `anchor`/`pivot` data is honoured.
 *
 * @returns ids that were overridden.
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
    atlas.override(id, texture, {
      ...(anchor ? { anchorX: anchor.x, anchorY: anchor.y } : {}),
      ...(opts?.pixelScale !== undefined ? { pixelScale: opts.pixelScale } : {}),
      normalTexture: normalMap?.get(id) ?? null,
      emissiveTexture: emissiveMap?.get(id) ?? null,
      ownsSource: false,
    });
    replaced.push(id);
  }
  return replaced;
}
