/**
 * v0.8 Classic Stage 2 (`?v8art=1`): layer above the tile strip that animates the sea and holds the decorative
 * landmark set-pieces. The sea is one logical-resolution RGBA buffer (272 × 376, drawn at 2×) holding only the
 * pixels whose tile code is a sea code: each is resolved for the current weave/foam frame, then sparse sun glints are
 * stamped over open water. The buffer is shifted on scroll (new rows painted) and fully repainted only when the
 * animation frame or glint step changes; land pixels stay transparent so the strip shows through.
 */
import { Assets, BufferImageSource, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { RENDER_SCALE } from '@content/display';
import landmarkPack from '../../../../assets/sprites/pilot-landmarks/manifest.json';
import { PLAYFIELD_H } from '../../palette';
import type { SpriteAtlas } from '../../sprites/atlas';
import { MAP_COLS, ORIGIN_X, SEA_ZONE, SPECIAL_BASE, TILE, forEachGlint, resolveSea } from './geometry';
import { pilotRowAt, type PilotS2Data, type PilotS2TileField } from './pilotS2Field';

/** Sim ticks per weave/foam frame (4 frames) and per glint twinkle step. */
export const SEA_TICKS_PER_FRAME = 10;
export const GLINT_TICKS_PER_STEP = 14;
const PAD = 8; // logical rows above/below the field (screen shake)
const BUF_W = MAP_COLS * TILE;
const BUF_H = PLAYFIELD_H + 2 * PAD;
const LANDMARK_PACK_URL = new URL('../../../../assets/sprites/pilot-landmarks/landmarks.png', import.meta.url).href;
const GLINT_ZONES = new Set<number>([SPECIAL_BASE + SEA_ZONE.DEEP, SPECIAL_BASE + SEA_ZONE.DARK, SPECIAL_BASE + SEA_ZONE.SHELF]);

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
  private readonly seaPx = new Uint32Array(BUF_W * BUF_H);
  private readonly seaSource: BufferImageSource;
  private readonly seaSprite: Sprite;
  private readonly landmarkSprites: Sprite[] = [];
  private packTextures: Map<string, Texture> | null = null;
  private packLoading = false;
  private destroyed = false;
  private paintedTop = Number.NaN;
  private paintedFrame = -1;
  private paintedGlint = -1;
  /** Glint step of the current paint (read by the glint stamp callback). */
  private glintStep = 0;
  private glintTop = 0;

  constructor(field: PilotS2TileField) {
    this.field = field;
    const data = (this.data = field.data);
    this.seaSource = new BufferImageSource({
      resource: new Uint8Array(this.seaPx.buffer),
      width: BUF_W,
      height: BUF_H,
      format: 'rgba8unorm',
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'nearest',
      antialias: false,
      autoGenerateMipmaps: false,
      label: 'terrain:classicS2Sea',
    });
    this.seaSprite = new Sprite({ texture: new Texture({ source: this.seaSource }), roundPixels: true });
    this.seaSprite.scale.set(RENDER_SCALE, RENDER_SCALE);
    this.seaSprite.position.set(ORIGIN_X * RENDER_SCALE, -PAD * RENDER_SCALE);
    for (let i = 0; i < data.landmarks.length; i++) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.anchor.set(0, 0);
      sp.visible = false;
      this.landmarkSprites.push(sp);
    }
    this.container.addChild(this.seaSprite, ...this.landmarkSprites);
  }

  /** Paint buffer rows [y0, y1) for screen top `top` (stage-local worldY of the bottom screen row) and `frame`. */
  private paintRows(top: number, frame: number, y0: number, y1: number): void {
    const data = this.data;
    const px = this.seaPx;
    const pal = data.palette32;
    for (let y = y0; y < y1; y++) {
      const wy = top + PLAYFIELD_H - 1 - (y - PAD);
      const { row, ly } = pilotRowAt(wy, data.rows);
      const line = this.field.composedRow(row);
      const src = ly * BUF_W;
      const dst = y * BUF_W;
      for (let x = 0; x < BUF_W; x++) {
        const code = line[src + x]!;
        px[dst + x] = code >= SPECIAL_BASE ? pal[resolveSea(data.sea, code, x, wy, frame)]! : 0;
      }
    }
    // glints whose pixels fall in the painted rows, only over open water
    const wyHi = top + PLAYFIELD_H - 1 - (y0 - PAD);
    const wyLo = top + PLAYFIELD_H - 1 - (y1 - 1 - PAD);
    this.glintTop = top;
    forEachGlint(data.sea, 0, BUF_W - 1, wyLo, wyHi, this.glintStep, this.stampGlint);
  }

  private readonly stampGlint = (gx: number, gwy: number, code: number): void => {
    const y = this.glintTop + PLAYFIELD_H - 1 - gwy + PAD;
    if (gx < 0 || gx >= BUF_W || y < 0 || y >= BUF_H) return;
    const { row, ly } = pilotRowAt(gwy, this.data.rows);
    if (!GLINT_ZONES.has(this.field.composedRow(row)[ly * BUF_W + gx]!)) return;
    this.seaPx[y * BUF_W + gx] = this.data.palette32[code]!;
  };

  /** Bring the sea buffer to (`top`, `tick`): shift on scroll, repaint fully on a frame or glint step change. */
  private updateSea(top: number, tick: number): void {
    const frame = Math.floor(tick / SEA_TICKS_PER_FRAME) & 3;
    const glint = Math.floor(tick / GLINT_TICKS_PER_STEP);
    this.glintStep = glint;
    const d = top - this.paintedTop;
    if (frame === this.paintedFrame && glint === this.paintedGlint && d === 0) return;
    if (frame !== this.paintedFrame || glint !== this.paintedGlint || !(Math.abs(d) < BUF_H)) {
      this.paintRows(top, frame, 0, BUF_H);
    } else if (d > 0) {
      // scrolled forward: the world moves down the buffer by d rows
      this.seaPx.copyWithin(d * BUF_W, 0, (BUF_H - d) * BUF_W);
      this.paintRows(top, frame, 0, d);
    } else {
      this.seaPx.copyWithin(0, -d * BUF_W, BUF_H * BUF_W);
      this.paintRows(top, frame, BUF_H + d, BUF_H);
    }
    this.paintedTop = top;
    this.paintedFrame = frame;
    this.paintedGlint = glint;
    this.seaSource.update();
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
    this.updateSea(top, tick);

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
    return [this.seaSource];
  }

  destroy(): void {
    this.destroyed = true;
    this.container.destroy({ children: true });
    if (this.packTextures) for (const t of this.packTextures.values()) t.destroy(false);
    this.seaSource.destroy();
  }
}
