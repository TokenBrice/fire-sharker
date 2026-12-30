/**
 * v0.8 stage tile kits: layer above the tile strip that animates the sea and holds the decorative
 * landmark set-pieces of the stage's kit (Classic Stage 2 first). The sea is one logical-resolution toroidal RGBA
 * ring buffer (272 × 376, drawn at 2× via two wrapped sprites) holding only the pixels whose tile code is a sea
 * code: each is resolved for the current weave/foam frame, then sparse sun glints are stamped over open water.
 * Scroll updates paint and upload ONLY the newly scrolled rows (zero 409 KB copyWithin shift); glint-only steps
 * restore and restamp ONLY the sparse glint pixels; land pixels stay transparent so the strip shows through.
 */
import { BufferImageSource, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { RENDER_SCALE } from '@content/display';
import type { ColorBlindMode } from '../../filters';
import { withLoadTimeout } from '../../loadTimeout';
import { remapRgbaForVision } from './visibility';
import { PLAYFIELD_H } from '../../palette';
import type { SpriteAtlas } from '../../sprites/atlas';
import { V8_PACK_MAX_RETRIES, decodePngSheet } from '../../sprites/v8Packs';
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

const mod = (a: number, n: number): number => ((a % n) + n) % n;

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

/** Zero-allocation scratch-writing variant of `resolveLandmarkTexture` for the per-frame overlay loop. */
function resolveLandmarkTextureInto(
  spriteId: string,
  atlas: SpriteAtlas | null,
  ownPack: (spriteId: string) => Texture | null,
  out: { texture: Texture; scale: number },
): boolean {
  if (atlas?.has(spriteId)) {
    out.texture = atlas.get(spriteId);
    out.scale = RENDER_SCALE / atlas.entry(spriteId).pixelScale;
    return true;
  }
  const t = ownPack(spriteId);
  if (!t) return false;
  out.texture = t;
  out.scale = RENDER_SCALE;
  return true;
}

// The hybrid atlas and fallback pack use premultiplied RGBA BufferImageSources; tests may supply browser images.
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
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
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

type ReusableLandmarkField = {
  queryVisibleLandmarks(minWy: number, maxWy: number, out: StageLandmark[], reuse?: boolean): number;
};

export class StageTileOverlay {
  readonly container = new Container({ label: 'L0c_StageTileOverlay' });
  readonly field: StageTileTerrain;
  private readonly data: StageTileData;
  private readonly kit: StageTileKit;
  private readonly seaPx: Uint32Array | null = null;
  private light: SeaLight | null;
  private palette: Uint32Array;
  private readonly seaSource: BufferImageSource | null = null;
  private readonly seaTexture: Texture | null = null;
  private readonly seaSprite: Sprite | null = null;
  private readonly seaSpriteWrap: Sprite | null = null;
  private readonly landmarkSprites: Sprite[] = [];
  private readonly landmarkScratch: StageLandmark[] = []; // b1: dynamic visible landmark query
  private readonly landmarkIdCache = new Map<string, string>();
  private readonly landmarkArtScratch: { texture: Texture; scale: number } = { texture: Texture.EMPTY, scale: RENDER_SCALE };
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
  /** Stamp bounds for the current `forEachGlint` pass (inclusive stage-local worldY). */
  private stampLoWy = 0;
  private stampHiWy = -1;
  /** Compact undo log of currently stamped glint pixels so glint-only steps restamp ONLY glint pixels. */
  private glintUndoIdx: Int32Array | null = null;
  private glintUndoWy: Int32Array | null = null;
  private glintUndoColor: Uint32Array | null = null;
  private glintUndoCount = 0;
  private glintDirtyMinIdx = BUF_W * BUF_H;
  private glintDirtyMaxIdx = -1;

  constructor(field: StageTileTerrain) {
    this.field = field;
    const data = (this.data = field.data);
    this.kit = field.kit;
    this.palette = field.displayPalette ?? data.palette32;
    this.light = null;
    if (this.kit.options.animateSea) {
      this.seaPx = new Uint32Array(BUF_W * BUF_H);
      this.glintUndoIdx = new Int32Array(128);
      this.glintUndoWy = new Int32Array(128);
      this.glintUndoColor = new Uint32Array(128);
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
      this.seaTexture = new Texture({ source: this.seaSource });
      this.seaSprite = new Sprite({ texture: this.seaTexture, roundPixels: true });
      this.seaSprite.scale.set(RENDER_SCALE, RENDER_SCALE);
      this.seaSprite.position.set(ORIGIN_X * RENDER_SCALE, -PAD * RENDER_SCALE);
      this.seaSpriteWrap = new Sprite({ texture: this.seaTexture, roundPixels: true });
      this.seaSpriteWrap.scale.set(RENDER_SCALE, RENDER_SCALE);
      this.seaSpriteWrap.position.set(ORIGIN_X * RENDER_SCALE, -PAD * RENDER_SCALE);
      this.seaSpriteWrap.visible = false;
      this.container.addChild(this.seaSprite, this.seaSpriteWrap);
    }
    const initialPool = Math.max(data.landmarks.length, data.core ? 16 : 0);
    for (let i = 0; i < initialPool; i++) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.anchor.set(0, 0);
      sp.visible = false;
      this.landmarkSprites.push(sp);
    }
    if (initialPool) this.container.addChild(...this.landmarkSprites);
  }

  /** Paint base sea pixels (no glints) for inclusive world-row range `[wyLo, wyHi]` into canonical toroidal buffer rows. */
  private paintBaseWorldRows(wyLo: number, wyHi: number, frame: number): void {
    const data = this.data;
    const px = this.seaPx!;
    const pal = this.palette;
    const dryFromY = this.field.dryFromY ?? Infinity;
    for (let wy = wyLo; wy <= wyHi; wy++) {
      const bufRow = mod(-wy, BUF_H);
      const dst = bufRow * BUF_W;
      if (wy >= dryFromY) {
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
  }

  private pushGlintUndo(idx: number, wy: number, origColor: number): void {
    const n = this.glintUndoCount;
    if (n >= this.glintUndoIdx!.length) {
      const nextCap = this.glintUndoIdx!.length << 1;
      const nextIdx = new Int32Array(nextCap);
      const nextWy = new Int32Array(nextCap);
      const nextCol = new Uint32Array(nextCap);
      nextIdx.set(this.glintUndoIdx!);
      nextWy.set(this.glintUndoWy!);
      nextCol.set(this.glintUndoColor!);
      this.glintUndoIdx = nextIdx;
      this.glintUndoWy = nextWy;
      this.glintUndoColor = nextCol;
    }
    this.glintUndoIdx![n] = idx;
    this.glintUndoWy![n] = wy;
    this.glintUndoColor![n] = origColor;
    this.glintUndoCount = n + 1;
  }

  private readonly stampGlint = (gx: number, gwy: number, code: number): void => {
    if (gwy < this.stampLoWy || gwy > this.stampHiWy) return;
    if (gwy >= (this.field.dryFromY ?? Infinity)) return;
    if (gx < 0 || gx >= BUF_W) return;
    if (!GLINT_ZONES.has(this.field.rowCodesAt(gwy)[gx]!)) return;
    const idx = mod(-gwy, BUF_H) * BUF_W + gx;
    const prev = this.seaPx![idx]!;
    this.pushGlintUndo(idx, gwy, prev);
    this.seaPx![idx] = this.palette[code]!;
    if (idx < this.glintDirtyMinIdx) this.glintDirtyMinIdx = idx;
    if (idx > this.glintDirtyMaxIdx) this.glintDirtyMaxIdx = idx;
  };

  private stampGlintsForRange(wyLo: number, wyHi: number, glintStep: number): void {
    if (!this.kit.options.glints || wyHi < wyLo) return;
    this.stampLoWy = wyLo;
    this.stampHiWy = wyHi;
    forEachGlint(this.data.sea, 0, BUF_W - 1, wyLo, wyHi, glintStep, this.stampGlint);
  }

  private pruneGlintUndoOutside(visBotWy: number, visTopWy: number): void {
    let write = 0;
    const count = this.glintUndoCount;
    for (let i = 0; i < count; i++) {
      const wy = this.glintUndoWy![i]!;
      if (wy < visBotWy || wy > visTopWy) continue;
      if (write !== i) {
        this.glintUndoIdx![write] = this.glintUndoIdx![i]!;
        this.glintUndoWy![write] = wy;
        this.glintUndoColor![write] = this.glintUndoColor![i]!;
      }
      write++;
    }
    this.glintUndoCount = write;
  }

  private uploadWorldRowRange(wyLo: number, wyHi: number): void {
    if (wyHi < wyLo) return;
    if (wyHi - wyLo + 1 >= BUF_H) {
      this.seaSource!.update();
      return;
    }
    const bufLo = mod(-wyHi, BUF_H);
    const bufHi = mod(-wyLo, BUF_H);
    if (bufLo <= bufHi) {
      this.seaSource!.update(bufLo * BUF_W, (bufHi + 1) * BUF_W);
    } else {
      this.seaSource!.update(0, (bufHi + 1) * BUF_W);
      this.seaSource!.update(bufLo * BUF_W, BUF_H * BUF_W);
    }
  }

  private positionSeaSprites(top: number): void {
    const topWy = top + PLAYFIELD_H - 1 + PAD;
    const topBufRow = mod(-topWy, BUF_H);
    this.seaSprite!.position.set(ORIGIN_X * RENDER_SCALE, (-PAD - topBufRow) * RENDER_SCALE);
    if (topBufRow > 0) {
      this.seaSpriteWrap!.position.set(ORIGIN_X * RENDER_SCALE, (-PAD + BUF_H - topBufRow) * RENDER_SCALE);
      this.seaSpriteWrap!.visible = true;
    } else {
      this.seaSpriteWrap!.visible = false;
    }
  }

  /** Bring the toroidal sea ring buffer to (`top`, `tick`): incremental row paint+upload on scroll, glint-only restamp on glint steps. */
  private updateSea(top: number, tick: number): void {
    if (!this.seaSource || !this.seaSprite || !this.seaSpriteWrap || !this.seaPx) return;
    const palette = this.field.displayPalette ?? this.data.palette32;
    if (palette !== this.palette) {
      this.palette = palette;
      this.light = stageSeaLight(this.data.sectorId, palette, this.light);
      this.paintedTop = Number.NaN;
    }
    const visible = top - PAD < (this.field.dryFromY ?? Infinity);
    this.seaSprite.visible = visible;
    if (!visible) {
      this.seaSpriteWrap.visible = false;
      return;
    }
    const frame = Math.floor(tick / this.kit.options.seaTicksPerFrame) & 3;
    const glint = this.kit.options.glints ? Math.floor(tick / this.kit.options.glintTicksPerStep) : 0;
    const ledgerRev = this.field.getLedgerRevision();
    const d = top - this.paintedTop;
    if (frame === this.paintedFrame && glint === this.paintedGlint && ledgerRev === this.paintedLedgerRev && d === 0) {
      this.positionSeaSprites(top);
      return;
    }

    const botWy = top - PAD;
    const topWy = top + PLAYFIELD_H - 1 + PAD;
    const needFullBase =
      frame !== this.paintedFrame || ledgerRev !== this.paintedLedgerRev || !(Math.abs(d) < BUF_H);

    if (needFullBase) {
      this.glintUndoCount = 0;
      this.paintBaseWorldRows(botWy, topWy, frame);
      this.stampGlintsForRange(botWy, topWy, glint);
      this.seaSource.update();
    } else if (glint !== this.paintedGlint) {
      // Glint-only step (same waveFrame & ledgerRev, small scroll): restore ONLY previous glint pixels,
      // paint any newly scrolled rows, and restamp ONLY the new glint pixels!
      this.glintDirtyMinIdx = BUF_W * BUF_H;
      this.glintDirtyMaxIdx = -1;
      for (let i = this.glintUndoCount - 1; i >= 0; i--) {
        const idx = this.glintUndoIdx![i]!;
        this.seaPx[idx] = this.glintUndoColor![i]!;
        if (idx < this.glintDirtyMinIdx) this.glintDirtyMinIdx = idx;
        if (idx > this.glintDirtyMaxIdx) this.glintDirtyMaxIdx = idx;
      }
      this.glintUndoCount = 0;
      const prevBotWy = this.paintedTop - PAD;
      const prevTopWy = this.paintedTop + PLAYFIELD_H - 1 + PAD;
      let scrollLo = 0;
      let scrollHi = -1;
      if (d > 0) {
        scrollLo = prevTopWy + 1;
        scrollHi = topWy;
        this.paintBaseWorldRows(scrollLo, scrollHi, frame);
      } else if (d < 0) {
        scrollLo = botWy;
        scrollHi = prevBotWy - 1;
        this.paintBaseWorldRows(scrollLo, scrollHi, frame);
      }
      this.stampGlintsForRange(botWy, topWy, glint);
      if (scrollHi >= scrollLo) {
        this.uploadWorldRowRange(scrollLo, scrollHi);
      }
      if (this.glintDirtyMaxIdx >= this.glintDirtyMinIdx) {
        this.seaSource.update(this.glintDirtyMinIdx, this.glintDirtyMaxIdx + 1);
      }
    } else if (d > 0) {
      // Scrolled forward: paint & upload ONLY the d newly entered north rows (zero copyWithin!)
      const prevTopWy = this.paintedTop + PLAYFIELD_H - 1 + PAD;
      const newLo = prevTopWy + 1;
      this.paintBaseWorldRows(newLo, topWy, frame);
      if (this.glintUndoCount > 0) this.pruneGlintUndoOutside(botWy, topWy);
      this.stampGlintsForRange(newLo, topWy, glint);
      this.uploadWorldRowRange(newLo, topWy);
    } else {
      // Scrolled backward: paint & upload ONLY the -d newly entered south rows
      const prevBotWy = this.paintedTop - PAD;
      const newHi = prevBotWy - 1;
      this.paintBaseWorldRows(botWy, newHi, frame);
      if (this.glintUndoCount > 0) this.pruneGlintUndoOutside(botWy, topWy);
      this.stampGlintsForRange(botWy, newHi, glint);
      this.uploadWorldRowRange(botWy, newHi);
    }

    this.paintedTop = top;
    this.paintedFrame = frame;
    this.paintedGlint = glint;
    this.paintedLedgerRev = ledgerRev;
    this.positionSeaSprites(top);
  }

  /** Force the animated sea buffer to repaint from scratch and reset landmark pack retry backoff on the next `update()`. */
  invalidate(): void {
    this.paintedTop = Number.NaN;
    this.glintUndoCount = 0;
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
          decodePngSheet(lm.imageUrl, controller.signal),
          lm.manifest(),
        ]);
        convertLandmarkAlpha(sheet.data, true);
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

  private cachedLandmarkSpriteId(mapId: string): string {
    let id = this.landmarkIdCache.get(mapId);
    if (id === undefined) {
      id = landmarkSpriteId(mapId, this.kit.def.landmarks?.spritePrefix);
      this.landmarkIdCache.set(mapId, id);
    }
    return id;
  }

  /** `scrollPx` must be the same whole-logical-px scroll the strip uses. */
  update(scrollPx: number, tick: number, atlas: SpriteAtlas | null): void {
    const top = scrollPx - this.field.originLogicalPx; // stage-local worldY at the bottom edge of the screen
    this.updateSea(top, tick);

    const visibleCount = (this.field as unknown as ReusableLandmarkField).queryVisibleLandmarks(
      top - 8,
      top + PLAYFIELD_H + 8,
      this.landmarkScratch,
      true,
    );
    while (this.landmarkSprites.length < visibleCount) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.anchor.set(0, 0);
      sp.visible = false;
      this.landmarkSprites.push(sp);
      this.container.addChild(sp);
    }
    let used = 0;
    const art = this.landmarkArtScratch;
    for (let i = 0; i < visibleCount; i++) {
      const l = this.landmarkScratch[i]!;
      const y = top + PLAYFIELD_H - 1 - l.y;
      if (y > PLAYFIELD_H + 8 || y + l.h < -8) continue;
      const spriteId = this.cachedLandmarkSpriteId(l.id);
      if (!resolveLandmarkTextureInto(spriteId, atlas, this.ownPack, art)) continue;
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
    this.landmarkArtScratch.texture = Texture.EMPTY;
    for (const sp of this.landmarkSprites) {
      sp.texture = Texture.EMPTY;
      sp.visible = false;
    }
    for (const texture of this.remapped.values()) texture?.destroy(true);
    this.remapped.clear();
  }

  getGpuSources(): BufferImageSource[] {
    const sources = this.seaSource ? [this.seaSource] : [];
    if (this.packSource) sources.push(this.packSource);
    for (const texture of this.remapped.values()) if (texture) sources.push(texture.source);
    return sources;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.destroyAbort.abort();
    this.detachAtlasTextures();
    if (this.seaSprite) this.seaSprite.texture = Texture.EMPTY;
    if (this.seaSpriteWrap) this.seaSpriteWrap.texture = Texture.EMPTY;
    this.seaTexture?.destroy(true);
    this.container.destroy({ children: true });
    if (this.packTextures) {
      for (const t of this.packTextures.values()) t.destroy(false);
      this.packTextures = null;
    }
    this.packSource?.destroy();
    this.packSource = null;
    if (this.seaSource && !this.seaSource.destroyed) this.seaSource.destroy();
  }
}
