/**
 * v0.8 Phase 1 pilot (`?v8art=1`): lightweight layer above the Classic Stage 2 tile strip for the 4-frame surf and
 * open-water glint tiles and the landmark set-pieces. Sprites are pooled and moved; the terrace strip is never
 * re-uploaded for animation. Everything sits on whole logical px (2× backbuffer px).
 */
import { BufferImageSource, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { RENDER_SCALE } from '@content/display';
import { PLAYFIELD_H } from '../../palette';
import type { SpriteAtlas } from '../../sprites/atlas';
import { CELL } from './geometry';
import { PILOT_MOTIF_CODE, PILOT_SHADOW_CODE, type PilotS2Data, type PilotS2TileField } from './pilotS2Field';

const ANIM_POOL = 320;
const TICKS_PER_FRAME = 8;
const SHEET_COLS = 32;

function rgbaOf(data: PilotS2Data, code: number): number {
  if (code === 0 || code === PILOT_MOTIF_CODE) return 0;
  if (code === PILOT_SHADOW_CODE) return ((data.shadowAlpha << 24) | (data.palette32[1]! & 0xffffff)) >>> 0;
  return data.palette32[code]!;
}

function makeSource(w: number, h: number, rgba: Uint32Array, label: string): BufferImageSource {
  // premultiplied alpha for upload
  const bytes = new Uint8Array(rgba.buffer);
  for (let i = 0; i < bytes.length; i += 4) {
    const a = bytes[i + 3]!;
    if (a === 255) continue;
    bytes[i] = Math.round((bytes[i]! * a) / 255);
    bytes[i + 1] = Math.round((bytes[i + 1]! * a) / 255);
    bytes[i + 2] = Math.round((bytes[i + 2]! * a) / 255);
  }
  return new BufferImageSource({
    resource: bytes,
    width: w,
    height: h,
    format: 'rgba8unorm',
    alphaMode: 'premultiplied-alpha',
    scaleMode: 'nearest',
    antialias: false,
    autoGenerateMipmaps: false,
    label,
  });
}

/**
 * Landmark art lookup by id: a sprite pack entry with the same id (e.g. `assets/sprites/pilot-landmarks/` once
 * loaded into the atlas) wins; otherwise the tilegen placeholder art.
 */
export function resolveLandmarkTexture(
  id: string,
  atlas: SpriteAtlas | null,
  placeholder: (id: string) => Texture | null,
): { texture: Texture; scale: number } | null {
  if (atlas?.has(id)) return { texture: atlas.get(id), scale: RENDER_SCALE / atlas.entry(id).pixelScale };
  const t = placeholder(id);
  return t ? { texture: t, scale: RENDER_SCALE } : null;
}

export class PilotS2Overlay {
  readonly container = new Container({ label: 'L0c_PilotOverlay' });
  readonly field: PilotS2TileField;
  private readonly data: PilotS2Data;
  private readonly tileSource: BufferImageSource;
  private readonly tileTextures = new Map<number, Texture>();
  private readonly landmarkSources: BufferImageSource[] = [];
  private readonly landmarkTextures = new Map<string, Texture>();
  private readonly animSprites: Sprite[] = [];
  private readonly landmarkSprites: Sprite[] = [];
  private readonly animRowFirst: Int32Array;

  constructor(field: PilotS2TileField) {
    this.field = field;
    const data = (this.data = field.data);
    const rows = Math.ceil(data.tileCount / SHEET_COLS);
    const sheetW = SHEET_COLS * CELL;
    const px = new Uint32Array(sheetW * rows * CELL);
    for (let id = 0; id < data.tileCount; id++) {
      const ox = (id % SHEET_COLS) * CELL;
      const oy = Math.floor(id / SHEET_COLS) * CELL;
      for (let q = 0; q < 64; q++) px[(oy + (q >> 3)) * sheetW + ox + (q & 7)] = rgbaOf(data, data.tiles[id * 64 + q]!);
    }
    this.tileSource = makeSource(sheetW, rows * CELL, px, 'terrain:pilotS2Tiles');

    // first anim entry index per cell row (entries are sorted by row)
    this.animRowFirst = new Int32Array(data.cellRows + 1).fill(-1);
    const n = data.anim.length >> 2;
    for (let k = n - 1; k >= 0; k--) this.animRowFirst[data.anim[k * 4]!] = k;
    let next = n;
    for (let r = data.cellRows; r >= 0; r--) {
      if (this.animRowFirst[r]! < 0) this.animRowFirst[r] = next;
      else next = this.animRowFirst[r]!;
    }

    for (let i = 0; i < ANIM_POOL; i++) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.scale.set(RENDER_SCALE, RENDER_SCALE);
      sp.visible = false;
      this.animSprites.push(sp);
    }
    for (let i = 0; i < data.landmarks.length; i++) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.visible = false;
      this.landmarkSprites.push(sp);
    }
    this.container.addChild(...this.animSprites, ...this.landmarkSprites);
  }

  private tileTexture(id: number): Texture {
    let t = this.tileTextures.get(id);
    if (!t) {
      t = new Texture({ source: this.tileSource, frame: new Rectangle((id % SHEET_COLS) * CELL, Math.floor(id / SHEET_COLS) * CELL, CELL, CELL) });
      this.tileTextures.set(id, t);
    }
    return t;
  }

  private readonly placeholder = (id: string): Texture | null => {
    let t = this.landmarkTextures.get(id);
    if (t) return t;
    const spec = this.data.sprites.find((s) => s.id === id);
    const pix = this.data.landmarkPixels[id];
    if (!spec || !pix) return null;
    const rgba = new Uint32Array(spec.w * spec.h);
    for (let i = 0; i < rgba.length; i++) rgba[i] = rgbaOf(this.data, pix[i]!);
    const src = makeSource(spec.w, spec.h, rgba, `terrain:${id}`);
    this.landmarkSources.push(src);
    t = new Texture({ source: src });
    this.landmarkTextures.set(id, t);
    return t;
  };

  /** `scrollPx` must be the same whole-logical-px scroll the strip uses. */
  update(scrollPx: number, tick: number, atlas: SpriteAtlas | null): void {
    const data = this.data;
    const originL = this.field.originLogicalPx;
    const top = scrollPx - originL; // stage-local worldY at the bottom edge of the screen
    const frameBase = Math.floor(tick / TICKS_PER_FRAME);
    // screen logical y of a cell row's top edge: scroll + 356 - 8r - origin
    const rMin = Math.max(0, Math.floor((top - 12) / CELL));
    const rMax = Math.min(data.cellRows - 1, Math.floor((top + PLAYFIELD_H + 4) / CELL) + 1);
    let used = 0;
    for (let k = this.animRowFirst[rMin]!; k < this.animRowFirst[rMax + 1]! && used < ANIM_POOL; k++) {
      const r = data.anim[k * 4]!;
      const sp = this.animSprites[used++]!;
      sp.texture = this.tileTexture(data.anim[k * 4 + 2]! + ((frameBase + data.anim[k * 4 + 3]!) & 3));
      sp.position.set((data.anim[k * 4 + 1]! * CELL - 1) * RENDER_SCALE, (top + PLAYFIELD_H - 4 - CELL * r) * RENDER_SCALE);
      sp.visible = true;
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
      const art = resolveLandmarkTexture(l.id, atlas, this.placeholder);
      if (!art) {
        sp.visible = false;
        continue;
      }
      sp.texture = art.texture;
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
    return [this.tileSource, ...this.landmarkSources];
  }

  destroy(): void {
    this.container.destroy({ children: true });
    for (const t of this.tileTextures.values()) t.destroy(false);
    for (const t of this.landmarkTextures.values()) t.destroy(false);
    this.tileSource.destroy();
    for (const s of this.landmarkSources) s.destroy();
  }
}
