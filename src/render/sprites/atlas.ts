/**
 * Unified `SpriteAtlas` (ARCHITECTURE.md §4.3).
 *
 * Every renderer draw call resolves sprites through `atlas.get(id)`. v0.1 backs the atlas
 * with the headless procedural bakery; later an Aseprite `sprites.png + sprites.json`
 * export can override any id via `loadAsepriteSheet()` with zero renderer or gameplay
 * changes.
 *
 * Textures use `format: 'rgba8unorm'` explicitly (Pixi's `Uint8ClampedArray` default is
 * `bgra8unorm`, which swaps R/B) and `scaleMode: 'nearest'` for crisp integer scaling.
 */

import { Assets, BufferImageSource, Texture, type Spritesheet } from 'pixi.js';
import type { RawBakedSprite, SpriteId } from './proceduralBakery';

export type { RawBakedSprite, SpriteId } from './proceduralBakery';

export interface AtlasEntry {
  readonly texture: Texture;
  readonly width: number;
  readonly height: number;
  readonly anchorX: number;
  readonly anchorY: number;
  /** Where this entry came from (useful for debug overlays). */
  readonly origin: 'procedural' | 'aseprite';
}

export interface SpriteAtlas {
  /** Texture for a sprite id (throws on unknown ids: a missing sprite is a content bug). */
  get(id: SpriteId): Texture;
  /** Full entry including the authored anchor. */
  entry(id: SpriteId): AtlasEntry;
  has(id: string): id is SpriteId;
  readonly ids: readonly SpriteId[];
  /** Replace one entry (Aseprite / hot-reload extension hook). Destroys the replaced texture. */
  override(id: SpriteId, texture: Texture, anchorX?: number, anchorY?: number): void;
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

export function createTextureFromBaked(entry: RawBakedSprite): Texture {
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

class PixiSpriteAtlas implements SpriteAtlas {
  private readonly entries = new Map<SpriteId, AtlasEntry>();
  private destroyed = false;

  constructor(baked: ReadonlyMap<SpriteId, RawBakedSprite>) {
    for (const [id, raw] of baked) {
      this.entries.set(id, {
        texture: createTextureFromBaked(raw),
        width: raw.width,
        height: raw.height,
        anchorX: raw.anchorX,
        anchorY: raw.anchorY,
        origin: 'procedural',
      });
    }
  }

  get ids(): readonly SpriteId[] {
    return [...this.entries.keys()];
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

  override(id: SpriteId, texture: Texture, anchorX?: number, anchorY?: number): void {
    const prev = this.entries.get(id);
    const ax = anchorX ?? prev?.anchorX ?? 0.5;
    const ay = anchorY ?? prev?.anchorY ?? 0.5;
    if (prev && prev.origin === 'procedural') prev.texture.destroy(true);
    this.entries.set(id, {
      texture,
      width: texture.frame.width,
      height: texture.frame.height,
      anchorX: ax,
      anchorY: ay,
      origin: 'aseprite',
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const e of this.entries.values()) {
      // Aseprite textures share one sheet source owned by Pixi Assets; only destroy our own.
      e.texture.destroy(e.origin === 'procedural');
    }
    this.entries.clear();
  }
}

/** Wrap baked RGBA buffers into PixiJS v8 textures (browser builds only). */
export function createPixiAtlas(baked: ReadonlyMap<SpriteId, RawBakedSprite>): SpriteAtlas {
  return new PixiSpriteAtlas(baked);
}

/**
 * Extension hook: overlay an Aseprite "Array/Hash" JSON export onto the atlas.
 * Frames named exactly like a `SpriteId` (optionally with an extension, e.g.
 * `plane_p1_center.png`) replace the procedural sprite; unknown frames are ignored.
 * Frame `anchor`/`pivot` data is honoured when present.
 *
 * @returns ids that were overridden.
 */
export async function loadAsepriteSheet(atlas: SpriteAtlas, jsonUrl: string): Promise<SpriteId[]> {
  const sheet = await Assets.load<Spritesheet>(jsonUrl);
  sheet.textureSource.scaleMode = 'nearest';
  const replaced: SpriteId[] = [];
  for (const [frameName, texture] of Object.entries(sheet.textures)) {
    const id = frameName.replace(/\.(png|aseprite|ase)$/i, '');
    if (!atlas.has(id)) continue;
    const anchor = texture.defaultAnchor;
    atlas.override(id, texture, anchor?.x, anchor?.y);
    replaced.push(id);
  }
  return replaced;
}
