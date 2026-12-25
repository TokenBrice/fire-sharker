/**
 * v0.8 stage tile kits: layer above the tile strip that animates the sea and holds the decorative
 * landmark set-pieces of the stage's kit (Classic Stage 2 first). The sea is one logical-resolution RGBA buffer (272 × 376, drawn at 2×) holding only the
 * pixels whose tile code is a sea code: each is resolved for the current weave/foam frame, then sparse sun glints are
 * stamped over open water. The buffer is shifted on scroll (new rows painted) and fully repainted only when the
 * animation frame or glint step changes; land pixels stay transparent so the strip shows through.
 */
import { BufferImageSource, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { RENDER_SCALE } from '@content/display';
import type { ColorBlindMode } from '../../filters';
import { withLoadTimeout } from '../../loadTimeout';
import { remapRgbaForVision } from './visibility';
import { PLAYFIELD_H } from '../../palette';
import type { SpriteAtlas } from '../../sprites/atlas';
import { V8_PACK_MAX_RETRIES } from '../../sprites/v8Packs';
import { MAP_COLS, ORIGIN_X, SEA_ZONE, SPECIAL_BASE, TILE, forEachGlint, resolveSea } from './geometry';
import type { StageLandmark, StageTileData, StageTileKit } from './registry';
import { stageSeaLight, type SeaLight } from './seaLight';
import type { StageTileTerrain } from './stageTileField'; // b1: accept both Classic StageTileField and CoreStageTileField

const PAD = 8; // logical rows above/below the field (screen shake)
const BUF_W = MAP_COLS * TILE;
const BUF_H = PLAYFIELD_H + 2 * PAD;
const GLINT_ZONES = new Set<number>([SPECIAL_BASE + SEA_ZONE.DEEP, SPECIAL_BASE + SEA_ZONE.DARK, SPECIAL_BASE + SEA_ZONE.SHELF]);
/** Bounded fallback landmark pack load attempts (1 initial + `V8_PACK_MAX_RETRIES` retries). */
export const STAGE_LANDMARK_PACK_MAX_ATTEMPTS = 1 + V8_PACK_MAX_RETRIES;
const PACK_RETRY_BASE_DELAY_MS = 250;

/** Pack sprite id for a map landmark anchor: `v8_landmark_<type>` → `<prefix><type>` (Classic Stage 2: `v8p_lm_`). */
export function landmarkSpriteId(mapId: string, prefix = 'v8p_lm_'): string {
  return `${prefix}${mapId.slice('v8_landmark_'.length)}`;
}

/**
 * Landmark art lookup by map id: the sprite-pack entry loaded into the atlas wins (the v0.8 pack loader), otherwise
 * the overlay's own copy of the kit's landmark pack once it has loaded.
 */
export function resolveLandmarkTexture(
  mapId: string,
  atlas: SpriteAtlas | null,
  ownPack: (spriteId: string) => Texture | null,
  prefix?: string,
): { texture: Texture; scale: number } | null {
  const id = landmarkSpriteId(mapId, prefix);
  if (atlas?.has(id)) return { texture: atlas.get(id), scale: RENDER_SCALE / atlas.entry(id).pixelScale };
  const t = ownPack(id);
  return t ? { texture: t, scale: RENDER_SCALE } : null;
}

// The hybrid atlas uses premultiplied RGBA pages. Assets.load supplies a browser image instead.
function landmarkPixels(texture: Texture): Uint8ClampedArray | null {
  const { source, frame: { x, y, width, height } } = texture;
  const resource = source.resource;
  if (resource instanceof Uint8Array || resource instanceof Uint8ClampedArray) {
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let row = 0; row < height; row++) {
      const start = ((y + row) * source.pixelWidth + x) * 4;
      pixels.set(resource.subarray(start, start + width * 4), row * width * 4);
    }
    if (source.alphaMode === 'premultiplied-alpha') convertLandmarkAlpha(pixels, false);
    return pixels;
  }
  if (typeof document === 'undefined' || !resource) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(resource, x, y, width, height, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height).data;
  } catch {
    // Canvas readback may be unavailable (headless or cross-origin image).
    return null;
  }
}

function convertLandmarkAlpha(pixels: Uint8ClampedArray, premultiply: boolean): void {
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3]!;
    if (a === 0 || a === 255) continue;
    const factor = premultiply ? a / 255 : 255 / a;
    for (let c = i; c < i + 3; c++) pixels[c] = pixels[c]! * factor;
  }
}

function dataUrlToBlob(url: string): Blob {
  const comma = url.indexOf(',');
  const header = comma >= 0 ? url.slice(5, comma) : '';
  const mime = header.split(';')[0] || 'image/png';
  const body = comma >= 0 ? url.slice(comma + 1) : '';
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

async function decodeLandmarkSheet(
  url: string,
  signal: AbortSignal,
): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  let blob: Blob;
  if (url.startsWith('data:')) {
    blob = dataUrlToBlob(url);
  } else {
    const response = await fetch(url, { signal });
    if (signal.aborted) throw signal.reason ?? new Error('Aborted');
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    blob = await response.blob();
  }
  if (signal.aborted) throw signal.reason ?? new Error('Aborted');
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  try {
    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(bmp.width, bmp.height)
        : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('StageTileOverlay: no 2D context to decode landmark pack');
    ctx.drawImage(bmp, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    convertLandmarkAlpha(data, true);
    return { data, width: canvas.width, height: canvas.height };
  } finally {
    bmp.close();
  }
}

export class StageTileOverlay {
  readonly container = new Container({ label: 'L0c_StageTileOverlay' });
  readonly field: StageTileTerrain;
  private readonly data: StageTileData;
  private readonly kit: StageTileKit;
  private readonly seaPx = new Uint32Array(BUF_W * BUF_H);
  private light: SeaLight | null;
  private palette: Uint32Array;
  private readonly seaSource: BufferImageSource;
  private readonly seaSprite: Sprite;
  private readonly landmarkSprites: Sprite[] = [];
  private readonly landmarkScratch: StageLandmark[] = []; // b1: dynamic visible landmark query
  private packTextures: Map<string, Texture> | null = null;
  private packSource: BufferImageSource | null = null;
  private readonly destroyAbort = new AbortController();
  private visionMode: ColorBlindMode = 'off';
  // Null caches a failed readback or a frame with no relevant colours.
  private readonly remapped = new Map<Texture, Texture<BufferImageSource> | null>();
  private packLoading = false;
  private packAttempts = 0;
  private packFailedAtMs = 0;
  private packRetryDelayMs = 0;
  private packUrlKey: string | null = null;
  private destroyed = false;
  private paintedTop = Number.NaN;
  private paintedFrame = -1;
  private paintedGlint = -1;
  private paintedLedgerRev = -1; // b1: refresh sea buffer when Core timeline ledger advances
  /** Glint step of the current paint (read by the glint stamp callback). */
  private glintStep = 0;
  private glintTop = 0;

  constructor(field: StageTileTerrain) {
    this.field = field;
    const data = (this.data = field.data);
    this.kit = field.kit;
    this.palette = field.displayPalette ?? data.palette32;
    this.light = stageSeaLight(data.sectorId, this.palette);
    this.seaSource = new BufferImageSource({
      resource: new Uint8Array(this.seaPx.buffer),
      width: BUF_W,
      height: BUF_H,
      format: 'rgba8unorm',
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'nearest',
      antialias: false,
      autoGenerateMipmaps: false,
      label: `terrain:${data.sectorId}:sea`,
    });
    this.seaSprite = new Sprite({ texture: new Texture({ source: this.seaSource }), roundPixels: true });
    this.seaSprite.scale.set(RENDER_SCALE, RENDER_SCALE);
    this.seaSprite.position.set(ORIGIN_X * RENDER_SCALE, -PAD * RENDER_SCALE);
    this.seaSprite.visible = this.kit.options.animateSea;
    const initialPool = Math.max(data.landmarks.length, data.core ? 16 : 0);
    for (let i = 0; i < initialPool; i++) {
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
    const pal = this.palette;
    for (let y = y0; y < y1; y++) {
      const wy = top + PLAYFIELD_H - 1 - (y - PAD);
      const dst = y * BUF_W;
      if (wy >= (this.field.dryFromY ?? Infinity)) {
        px.fill(0, dst, dst + BUF_W);
        continue;
      }
      const line = this.field.rowCodesAt(wy);
      if (this.light) {
        this.light.paintRow(data.sea, pal, line, wy, frame, px, dst);
        continue;
      }
      for (let x = 0; x < BUF_W; x++) {
        const code = line[x]!;
        px[dst + x] = code >= SPECIAL_BASE ? pal[resolveSea(data.sea, code, x, wy, frame)]! : 0;
      }
    }
    // glints whose pixels fall in the painted rows, only over open water
    if (!this.kit.options.glints) return;
    const wyHi = top + PLAYFIELD_H - 1 - (y0 - PAD);
    const wyLo = top + PLAYFIELD_H - 1 - (y1 - 1 - PAD);
    this.glintTop = top;
    forEachGlint(data.sea, 0, BUF_W - 1, wyLo, wyHi, this.glintStep, this.stampGlint);
  }

  private readonly stampGlint = (gx: number, gwy: number, code: number): void => {
    if (gwy >= (this.field.dryFromY ?? Infinity)) return;
    const y = this.glintTop + PLAYFIELD_H - 1 - gwy + PAD;
    if (gx < 0 || gx >= BUF_W || y < 0 || y >= BUF_H) return;
    if (!GLINT_ZONES.has(this.field.rowCodesAt(gwy)[gx]!)) return;
    this.seaPx[y * BUF_W + gx] = this.palette[code]!;
  };

  /** Bring the sea buffer to (`top`, `tick`): shift on scroll, repaint fully on a frame, glint, or ledger change. */
  private updateSea(top: number, tick: number): void {
    if (!this.kit.options.animateSea) return;
    const palette = this.field.displayPalette ?? this.data.palette32;
    if (palette !== this.palette) {
      this.palette = palette;
      this.light = stageSeaLight(this.data.sectorId, palette);
      this.paintedTop = Number.NaN;
    }
    this.seaSprite.visible = top - PAD < (this.field.dryFromY ?? Infinity);
    if (!this.seaSprite.visible) return;
    const frame = Math.floor(tick / this.kit.options.seaTicksPerFrame) & 3;
    const glint = Math.floor(tick / this.kit.options.glintTicksPerStep);
    const ledgerRev = this.field.getLedgerRevision();
    this.glintStep = glint;
    const d = top - this.paintedTop;
    if (frame === this.paintedFrame && glint === this.paintedGlint && ledgerRev === this.paintedLedgerRev && d === 0) return;
    if (frame !== this.paintedFrame || glint !== this.paintedGlint || ledgerRev !== this.paintedLedgerRev || !(Math.abs(d) < BUF_H)) {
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
    this.paintedLedgerRev = ledgerRev;
    this.seaSource.update();
  }

  /** Force the animated sea buffer to repaint from scratch and reset landmark pack retry backoff on the next `update()`. */
  invalidate(): void {
    this.paintedTop = Number.NaN;
    this.packAttempts = 0;
    this.packFailedAtMs = 0;
    this.packRetryDelayMs = 0;
  }

  /** Reset cached sea rows and landmark pack retry backoff. */
  reset(): void {
    this.invalidate();
  }

  private loadOwnPack(): void {
    const lm = this.kit.def.landmarks;
    if (this.packLoading || !lm || this.destroyed) return;
    if (this.packUrlKey !== lm.imageUrl) {
      this.packUrlKey = lm.imageUrl;
      this.packAttempts = 0;
      this.packFailedAtMs = 0;
      this.packRetryDelayMs = 0;
    }
    if (this.packAttempts >= STAGE_LANDMARK_PACK_MAX_ATTEMPTS) return;
    if (this.packRetryDelayMs > 0) {
      const elapsed = Date.now() - this.packFailedAtMs;
      if (elapsed >= 0 && elapsed < this.packRetryDelayMs) return;
    }
    this.packLoading = true;
    this.packAttempts += 1;
    withLoadTimeout(async (timeoutSignal) => {
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      if (this.destroyAbort.signal.aborted || timeoutSignal.aborted) {
        controller.abort();
      } else {
        this.destroyAbort.signal.addEventListener('abort', onAbort, { once: true });
        timeoutSignal.addEventListener('abort', onAbort, { once: true });
      }
      try {
        const [sheet, manifest] = await Promise.all([
          decodeLandmarkSheet(lm.imageUrl, controller.signal),
          lm.manifest(),
        ]);
        return { sheet, manifest };
      } finally {
        this.destroyAbort.signal.removeEventListener('abort', onAbort);
        timeoutSignal.removeEventListener('abort', onAbort);
      }
    })
      .then(({ sheet, manifest }) => {
        this.packLoading = false;
        if (this.destroyed) return;
        this.packAttempts = 0;
        this.packFailedAtMs = 0;
        this.packRetryDelayMs = 0;
        const source = new BufferImageSource({
          resource: sheet.data,
          width: sheet.width,
          height: sheet.height,
          format: 'rgba8unorm',
          alphaMode: 'premultiplied-alpha',
          scaleMode: 'nearest',
          antialias: false,
          autoGenerateMipmaps: false,
          label: `terrain:${this.data.sectorId}:landmarks`,
        });
        this.packSource = source;
        const map = new Map<string, Texture>();
        for (const s of manifest.sprites) {
          map.set(s.id, new Texture({ source, frame: new Rectangle(s.x, s.y, s.w, s.h) }));
        }
        this.packTextures = map;
      })
      .catch((err: unknown) => {
        this.packLoading = false;
        if (!this.destroyed) {
          this.packFailedAtMs = Date.now();
          this.packRetryDelayMs = PACK_RETRY_BASE_DELAY_MS * (1 << Math.max(0, this.packAttempts - 1));
          console.warn(`${this.data.sectorId} landmark pack failed to load`, err);
        }
      });
  }

  private readonly ownPack = (spriteId: string): Texture | null => {
    if (!this.packTextures) {
      this.loadOwnPack();
      return null;
    }
    return this.packTextures.get(spriteId) ?? null;
  };

  setVision(mode: ColorBlindMode): void {
    if (this.visionMode === mode) return;
    this.detachAtlasTextures();
    this.visionMode = mode;
  }

  private landmarkTexture(original: Texture): Texture {
    if (this.visionMode === 'off' || this.visionMode === 'high_contrast') return original;
    const cached = this.remapped.get(original);
    if (cached !== undefined) return cached ?? original;
    const pixels = landmarkPixels(original);
    if (!pixels || !remapRgbaForVision(pixels, this.visionMode)) {
      this.remapped.set(original, null);
      return original;
    }
    convertLandmarkAlpha(pixels, true);
    const source = new BufferImageSource({
      resource: pixels, width: original.frame.width, height: original.frame.height,
      format: 'rgba8unorm', alphaMode: 'premultiplied-alpha', scaleMode: 'nearest',
      antialias: false, autoGenerateMipmaps: false,
    });
    const texture = new Texture({ source });
    this.remapped.set(original, texture);
    return texture;
  }

  /** `scrollPx` must be the same whole-logical-px scroll the strip uses. */
  update(scrollPx: number, tick: number, atlas: SpriteAtlas | null): void {
    const top = scrollPx - this.field.originLogicalPx; // stage-local worldY at the bottom edge of the screen
    this.updateSea(top, tick);

    const visibleCount = this.field.queryVisibleLandmarks(top - 8, top + PLAYFIELD_H + 8, this.landmarkScratch);
    while (this.landmarkSprites.length < visibleCount) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.anchor.set(0, 0);
      sp.visible = false;
      this.landmarkSprites.push(sp);
      this.container.addChild(sp);
    }
    let used = 0;
    for (let i = 0; i < visibleCount; i++) {
      const l = this.landmarkScratch[i]!;
      const y = top + PLAYFIELD_H - 1 - l.y;
      if (y > PLAYFIELD_H + 8 || y + l.h < -8) continue;
      const art = resolveLandmarkTexture(l.id, atlas, this.ownPack, this.kit.def.landmarks?.spritePrefix);
      if (!art) continue;
      const sp = this.landmarkSprites[used++]!;
      sp.texture = this.landmarkTexture(art.texture);
      sp.anchor.set(0, 0);
      sp.scale.set(art.scale, art.scale);
      sp.position.set(l.x * RENDER_SCALE, y * RENDER_SCALE);
      sp.visible = true;
    }
    for (let i = used; i < this.landmarkSprites.length; i++) {
      this.landmarkSprites[i]!.visible = false;
    }
  }

  /** Drop references to atlas-owned textures (sector pack unmount). */
  detachAtlasTextures(): void {
    for (const sp of this.landmarkSprites) {
      sp.texture = Texture.EMPTY;
      sp.visible = false;
    }
    for (const texture of this.remapped.values()) texture?.destroy(true);
    this.remapped.clear();
  }

  getGpuSources(): BufferImageSource[] {
    const sources = [this.seaSource];
    if (this.packSource) sources.push(this.packSource);
    for (const texture of this.remapped.values()) if (texture) sources.push(texture.source);
    return sources;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.destroyAbort.abort();
    this.detachAtlasTextures();
    const seaTexture = this.seaSprite.texture;
    this.seaSprite.texture = Texture.EMPTY;
    seaTexture.destroy(true);
    this.container.destroy({ children: true });
    if (this.packTextures) {
      for (const t of this.packTextures.values()) t.destroy(false);
      this.packTextures = null;
    }
    this.packSource?.destroy();
    this.packSource = null;
    if (!this.seaSource.destroyed) this.seaSource.destroy();
  }
}
