/**
 * v0.8 Classic Stage 2 (`?v8art=1`): lightweight layer above the tile strip for the 4-frame sea, surf and quay tiles
 * and the decorative landmark set-pieces. Sprites are pooled and moved; the terrace strip is never re-uploaded for
 * animation. Everything sits on whole logical px (2× backbuffer px) and every animated tile shares one global phase,
 * so neighbouring frames always match at tile edges.
 */
import { Assets, BufferImageSource, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { RENDER_SCALE } from '@content/display';
import landmarkPack from '../../../../assets/sprites/pilot-landmarks/manifest.json';
import { PLAYFIELD_H } from '../../palette';
import type { SpriteAtlas } from '../../sprites/atlas';
import { MAP_COLS, ORIGIN_X, TILE } from './geometry';
import type { PilotS2Data, PilotS2TileField } from './pilotS2Field';

const ANIM_POOL = 448; // 17 columns × 26 rows covers the 360 px field plus a row of margin each side
const TICKS_PER_FRAME = 8;
const SHEET_COLS = 32;
const LANDMARK_PACK_URL = new URL('../../../../assets/sprites/pilot-landmarks/landmarks.png', import.meta.url).href;

/** Pack sprite id for a map landmark anchor: `v8_landmark_<type>` → `v8p_lm_<type>`. */
export function landmarkSpriteId(mapId: string): string {
  return `v8p_lm_${mapId.slice('v8_landmark_'.length)}`;
}

/**
 * Landmark art lookup by map id: the sprite-pack entry loaded into the atlas wins (the v0.8 pack loader), otherwise
 * the overlay's own copy of the `pilot-landmarks` pack once it has loaded.
 */
export function resolveLandmarkTexture(
  mapId: string,
  atlas: SpriteAtlas | null,
  ownPack: (spriteId: string) => Texture | null,
): { texture: Texture; scale: number } | null {
  const id = landmarkSpriteId(mapId);
  if (atlas?.has(id)) return { texture: atlas.get(id), scale: RENDER_SCALE / atlas.entry(id).pixelScale };
  const t = ownPack(id);
  return t ? { texture: t, scale: RENDER_SCALE } : null;
}

export class PilotS2Overlay {
  readonly container = new Container({ label: 'L0c_PilotOverlay' });
  readonly field: PilotS2TileField;
  private readonly data: PilotS2Data;
  private readonly tileSource: BufferImageSource;
  private readonly tileTextures = new Map<number, Texture>();
  private readonly animSprites: Sprite[] = [];
  private readonly landmarkSprites: Sprite[] = [];
  private packTextures: Map<string, Texture> | null = null;
  private packLoading = false;
  private destroyed = false;

  constructor(field: PilotS2TileField) {
    this.field = field;
    const data = (this.data = field.data);
    // Only animation frame tiles need a GPU copy: pack them into one small sheet.
    const frameIds: number[] = [];
    for (let id = 0; id < data.tileCount; id++) if (data.animFirst[id]! >= 0) for (let f = 0; f < 4; f++) frameIds.push(data.animFirst[id]! + f);
    const uniq = [...new Set(frameIds)].sort((a, b) => a - b);
    const rows = Math.max(1, Math.ceil(uniq.length / SHEET_COLS));
    const sheetW = SHEET_COLS * TILE;
    const px = new Uint32Array(sheetW * rows * TILE);
    uniq.forEach((id, k) => {
      const ox = (k % SHEET_COLS) * TILE;
      const oy = Math.floor(k / SHEET_COLS) * TILE;
      for (let q = 0; q < 256; q++) px[(oy + (q >> 4)) * sheetW + ox + (q & 15)] = data.palette32[data.tiles[id * 256 + q]!]!;
    });
    this.tileSource = new BufferImageSource({
      resource: new Uint8Array(px.buffer),
      width: sheetW,
      height: rows * TILE,
      format: 'rgba8unorm',
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'nearest',
      antialias: false,
      autoGenerateMipmaps: false,
      label: 'terrain:classicS2AnimTiles',
    });
    uniq.forEach((id, k) => {
      const frame = new Rectangle((k % SHEET_COLS) * TILE, Math.floor(k / SHEET_COLS) * TILE, TILE, TILE);
      this.tileTextures.set(id, new Texture({ source: this.tileSource, frame }));
    });

    for (let i = 0; i < ANIM_POOL; i++) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.scale.set(RENDER_SCALE, RENDER_SCALE);
      sp.visible = false;
      this.animSprites.push(sp);
    }
    for (let i = 0; i < data.landmarks.length; i++) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.anchor.set(0, 0);
      sp.visible = false;
      this.landmarkSprites.push(sp);
    }
    this.container.addChild(...this.animSprites, ...this.landmarkSprites);
  }

  private loadOwnPack(): void {
    if (this.packLoading) return;
    this.packLoading = true;
    Assets.load<Texture>(LANDMARK_PACK_URL)
      .then((sheet) => {
        if (this.destroyed) return;
        sheet.source.scaleMode = 'nearest';
        const map = new Map<string, Texture>();
        for (const s of landmarkPack.sprites) map.set(s.id, new Texture({ source: sheet.source, frame: new Rectangle(s.x, s.y, s.w, s.h) }));
        this.packTextures = map;
      })
      .catch((err: unknown) => console.warn('classic_s2 landmark pack failed to load', err));
  }

  private readonly ownPack = (spriteId: string): Texture | null => {
    if (!this.packTextures) {
      this.loadOwnPack();
      return null;
    }
    return this.packTextures.get(spriteId) ?? null;
  };

  /** `scrollPx` must be the same whole-logical-px scroll the strip uses. */
  update(scrollPx: number, tick: number, atlas: SpriteAtlas | null): void {
    const data = this.data;
    const top = scrollPx - this.field.originLogicalPx; // stage-local worldY at the bottom edge of the screen
    const frame = Math.floor(tick / TICKS_PER_FRAME) & 3;
    // screen logical y of map row r's top edge: top + 352 - 16r
    const rMin = Math.max(0, Math.floor((top - 24) / TILE));
    const rMax = Math.min(data.rows - 1, Math.ceil((top + PLAYFIELD_H) / TILE) + 1);
    let used = 0;
    for (let r = rMin; r <= rMax; r++) {
      const y = (top + PLAYFIELD_H - 8 - TILE * r) * RENDER_SCALE;
      for (let i = 0; i < MAP_COLS && used < ANIM_POOL; i++) {
        const first = data.animFirst[data.cells[r * MAP_COLS + i]!]!;
        if (first < 0) continue;
        const sp = this.animSprites[used++]!;
        sp.texture = this.tileTextures.get(first + frame)!;
        sp.position.set((i * TILE + ORIGIN_X) * RENDER_SCALE, y);
        sp.visible = true;
      }
    }
    for (let i = used; i < ANIM_POOL; i++) {
      const sp = this.animSprites[i]!;
      if (!sp.visible) break;
      sp.visible = false;
    }

    for (let i = 0; i < data.landmarks.length; i++) {
      const l = data.landmarks[i]!;
      const sp = this.landmarkSprites[i]!;
      const y = top + PLAYFIELD_H - 1 - l.y;
      if (y > PLAYFIELD_H + 8 || y + l.h < -8) {
        sp.visible = false;
        continue;
      }
      const art = resolveLandmarkTexture(l.id, atlas, this.ownPack);
      if (!art) {
        sp.visible = false;
        continue;
      }
      sp.texture = art.texture;
      sp.anchor.set(0, 0);
      sp.scale.set(art.scale, art.scale);
      sp.position.set(l.x * RENDER_SCALE, y * RENDER_SCALE);
      sp.visible = true;
    }
  }

  /** Drop references to atlas-owned textures (sector pack unmount). */
  detachAtlasTextures(): void {
    for (const sp of this.landmarkSprites) {
      sp.texture = Texture.EMPTY;
      sp.visible = false;
    }
  }

  getGpuSources(): BufferImageSource[] {
    return [this.tileSource];
  }

  destroy(): void {
    this.destroyed = true;
    this.container.destroy({ children: true });
    for (const t of this.tileTextures.values()) t.destroy(false);
    if (this.packTextures) for (const t of this.packTextures.values()) t.destroy(false);
    this.tileSource.destroy();
  }
}
