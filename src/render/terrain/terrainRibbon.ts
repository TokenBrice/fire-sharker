/**
 * Fire Sharker — `540×720` PixiJS v8 Stage-Tile Terrain Renderer (`TerrainRibbon`).
 *
 * Renders any `BiomeTerrainField` + `BiomeThemeDef` into `L0_Terrain`:
 *  - `L0c_Terrace`          (1.00× toroidal `540×780` incremental row-updated opaque stage-tile strip + `StageTileOverlay`)
 *  - `L0d_CanopyAndBridges` (1.00× zero-GC pooled sprites for destructible bridges)
 */
import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import { RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';
import type { ColorBlindMode } from '../filters';
import type { BiomeThemeDef } from '../biomes';
import { PLAYFIELD_H, V03_LIVING } from '../palette';
import type { SpriteAtlas } from '../sprites/atlas';
import { StageTileOverlay } from './stageTiles/stageTileOverlay';
import { isStageTileTerrain } from './stageTiles/stageTileField';
import {
  BRIDGE_SPAN_H,
  BRIDGE_SPAN_W,
  worldYToScreenY,
} from './sectorTerrainField';
import {
  RIVER_ENVELOPE_MAX_X_2X,
  TERRACE_BUF_H,
  ihash,
  writePx,
  type BiomeTerrainField,
  type BridgeKind,
  type PaintTerraceRowsParams,
  type TerrainBridgeAnchor,
} from './types';

export { RIVER_ENVELOPE_MAX_X_2X, TERRACE_BUF_H };

const BRIDGE_SHADOW_HEX = 0x10181b;
const TERRACE_LOOKAHEAD_ROWS_2X = 4;
const SHAKE_PAD_ROWS_2X = 24;

/** Pre-baked destructible bridge stamp dimensions in native 2× pixels. */
export const BRIDGE_TEX_W = BRIDGE_SPAN_W * RENDER_SCALE + 8; // 84
export const BRIDGE_TEX_H = BRIDGE_SPAN_H * RENDER_SCALE + 8; // 56

const BRIDGE_POOL_SIZE = 8;
const DEFAULT_BRIDGE_KINDS: readonly BridgeKind[] = ['road', 'rail'];
const EMPTY_BRIDGE_KINDS: readonly BridgeKind[] = [];

/**
 * Neutral mid-tone ground fill used when a stage tile kit cannot load so the playfield never
 * renders pure black and remains readable if the player continues.
 */
export function paintNeutralGroundRows(params: PaintTerraceRowsParams): void {
  const { out, width, bufferHeight, minWorldRow2x, maxWorldRow2x, theme, toroidal = false } = params;
  const hex = theme.palette.baseMid;
  const r = (hex >>> 16) & 0xff;
  const g = (hex >>> 8) & 0xff;
  const b = hex & 0xff;
  const abgr = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
  const u32 = new Uint32Array(out.buffer, out.byteOffset, out.length >> 2);
  for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
    const bufRow = toroidal
      ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight
      : maxWorldRow2x - worldRow2x;
    if (bufRow < 0 || bufRow >= bufferHeight) continue;
    const start = bufRow * width;
    u32.fill(abgr, start, start + width);
  }
}

/**
 * Pure headless destructible bridge rasterizer (`84×56` 2× px).
 * Renders all 5 `BridgeKind` spans (`road`, `rail`, `sea_causeway`, `slag_gantry`, `ice_truss`)
 * in intact OR snapped/destroyed ruin states, preserving `'road'` and `'rail'` pixel-for-pixel.
 */
export function bakeBridgeStampRgba(
  theme: BiomeThemeDef,
  kind: BridgeKind,
  destroyed: boolean,
  premultiply = false,
): Uint8ClampedArray {
  const w = BRIDGE_TEX_W;
  const h = BRIDGE_TEX_H;
  const out = new Uint8ClampedArray(w * h * 4);
  const pal = theme.palette;

  const padX = 4;
  const padY = 4;
  const spanW = BRIDGE_SPAN_W * RENDER_SCALE;
  const spanH = BRIDGE_SPAN_H * RENDER_SCALE;
  const x0 = padX;
  const x1 = padX + spanW - 1;
  const y0 = padY;
  const y1 = padY + spanH - 1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inBody = x >= x0 && x <= x1 && y >= y0 && y <= y1;

      if (!inBody) {
        const sx = x - 4;
        const sy = y - 5;
        if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) {
          if (destroyed) {
            const relX = (sx - x0) / spanW;
            const jag = Math.sin(sy * 0.35) * 0.06;
            if (relX > 0.28 + jag && relX < 0.72 + jag) continue;
          }
          writePx(out, idx, BRIDGE_SHADOW_HEX, 150, premultiply);
        }
        continue;
      }

      const lx = x - x0;
      const ly = y - y0;

      if (destroyed) {
        const relX = lx / spanW;
        const jagL = 0.27 + Math.sin(ly * 0.38) * 0.055 + (ihash(ly, 1) - 0.5) * 0.03;
        const jagR = 0.73 + Math.cos(ly * 0.34) * 0.055 + (ihash(ly, 2) - 0.5) * 0.03;
        if (relX > jagL && relX < jagR) {
          continue;
        }
        if (Math.abs(relX - jagL) < 0.035 || Math.abs(relX - jagR) < 0.035) {
          const hex = ihash(x, y) > 0.45 ? V03_LIVING.huskDark : V03_LIVING.huskRim;
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }
      }

      // West & east bridge abutments / piers
      if (lx < 12 || lx >= spanW - 12) {
        const isEdge = lx === 0 || lx === spanW - 1 || ly === 0 || ly === spanH - 1;
        const isBevel = lx === 1 || ly === 1;
        const hex =
          kind === 'sea_causeway' || kind === 'slag_gantry'
            ? isEdge
              ? pal.structDark
              : isBevel
                ? pal.structHi
                : ihash(x >> 1, y >> 1) > 0.5
                  ? pal.structDeck
                  : pal.structMid
            : isEdge
              ? pal.cliffDark
              : isBevel
                ? pal.cliffHi
                : ihash(x >> 1, y >> 1) > 0.5
                  ? pal.cliffLight
                  : pal.cliffMid;
        writePx(out, idx, hex, 255, premultiply);
        continue;
      }

      // Riveted top & bottom truss / guardrail chords
      if (ly < 7 || ly >= spanH - 7) {
        const isOuterEdge = ly === 0 || ly === spanH - 1;
        const isInnerEdge = ly === 6 || ly === spanH - 7;
        const isRivet = (lx % 8 === 4) && (ly === 3 || ly === spanH - 4);
        const hex =
          kind === 'slag_gantry'
            ? isOuterEdge || isInnerEdge
              ? pal.structDark
              : isRivet
                ? pal.accentRust
                : ly < 4 || ly === spanH - 6
                  ? pal.structHi
                  : pal.structMid
            : kind === 'ice_truss'
              ? isOuterEdge || isInnerEdge
                ? pal.structDark
                : isRivet
                  ? pal.roadMark
                  : ly < 4 || ly === spanH - 6
                    ? pal.structHi
                    : pal.structMid
              : isOuterEdge || isInnerEdge
                ? V03_LIVING.bridgeDark
                : isRivet
                  ? V03_LIVING.bridgeHi
                  : ly < 4 || ly === spanH - 6
                    ? V03_LIVING.bridgeLight
                    : V03_LIVING.bridgeMid;
        writePx(out, idx, hex, 255, premultiply);
        continue;
      }

      // Cross-bracing steel truss gussets every 18 hi-bit px
      const trussPhase = lx % 18;
      if (trussPhase === 0 || trussPhase === 1) {
        const hex = trussPhase === 0 ? V03_LIVING.bridgeLight : V03_LIVING.bridgeDark;
        writePx(out, idx, hex, 255, premultiply);
        continue;
      }

      // Interior bridge deck
      if (kind === 'road') {
        const midY = spanH * 0.5;
        const isDash = Math.abs(ly - midY) < 1.2 && (lx % 16) < 9;
        const hex = isDash
          ? pal.roadMark
          : ihash(x, y) > 0.65
            ? pal.roadLight
            : ihash(x, y) > 0.25
              ? pal.roadMid
              : pal.roadDark;
        writePx(out, idx, hex, 255, premultiply);
      } else if (kind === 'sea_causeway') {
        // Naval concrete causeway deck with twin maritime lane stripes & drainage grates
        const isLane = Math.abs(ly - 13) <= 1 || Math.abs(ly - (spanH - 14)) <= 1;
        const isGrate = ((lx % 12) < 3) && Math.abs(ly - spanH * 0.5) < 5;
        const hex = isLane
          ? pal.roadMark
          : isGrate
            ? pal.structDark
            : ihash(x >> 1, y >> 1) > 0.55
              ? pal.structDeck
              : pal.structMid;
        writePx(out, idx, hex, 255, premultiply);
      } else if (kind === 'slag_gantry') {
        // Slotted foundry catwalk grating with weathered rust girder ribs
        const isRib = (lx % 9) < 2;
        const isSlot = ((ly % 4) === 0) && ((lx % 4) < 2);
        const hex = isRib
          ? pal.structHi
          : isSlot
            ? pal.structDark
            : ((lx + ly) & 7) === 0
              ? pal.accentRust
              : pal.structDeck;
        writePx(out, idx, hex, 255, premultiply);
      } else if (kind === 'ice_truss') {
        // Frost-dusted armored plank deck over arctic chasm
        const isRim = Math.abs(ly - spanH * 0.5) < 1.5 && (lx % 14) < 8;
        const drift = ihash(x >> 1, y >> 1);
        const hex = isRim
          ? pal.roadMark
          : drift > 0.65
            ? pal.baseLight
            : drift > 0.25
              ? pal.structDeck
              : pal.structMid;
        writePx(out, idx, hex, 255, premultiply);
      } else {
        // 'rail': exact v0.3 twin glinting horizontal steel rails over dark cross-ties
        const onRail =
          Math.abs(ly - 15) <= 1 ||
          Math.abs(ly - 22) <= 1 ||
          Math.abs(ly - 26) <= 1 ||
          Math.abs(ly - 33) <= 1;
        if (onRail) {
          const isHi = ly === 14 || ly === 21 || ly === 25 || ly === 32;
          writePx(out, idx, isHi ? V03_LIVING.railHi : V03_LIVING.railSteel, 255, premultiply);
        } else if ((lx % 6) < 3) {
          writePx(out, idx, V03_LIVING.sleeperDark, 255, premultiply);
        } else {
          writePx(out, idx, V03_LIVING.bridgeDark, 255, premultiply);
        }
      }
    }
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// PixiJS v8 Texture helper
// ─────────────────────────────────────────────────────────────────────────────

interface BakedTexHandle {
  readonly source: BufferImageSource;
  readonly texture: Texture;
}

function createBufferTexture(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  label: string,
): BakedTexHandle {
  const source = new BufferImageSource({
    resource: rgba,
    width,
    height,
    format: 'rgba8unorm',
    alphaMode: 'premultiplied-alpha',
    scaleMode: 'nearest',
    antialias: false,
    autoGenerateMipmaps: false,
    label,
  });
  const texture = new Texture({ source, label });
  return { source, texture };
}

interface BridgeStampPair {
  readonly intact: BakedTexHandle;
  readonly destroyed: BakedTexHandle;
}


// ─────────────────────────────────────────────────────────────────────────────
// TerrainRibbon (PixiJS v8 Stage-Tile Terrain Renderer)
// ─────────────────────────────────────────────────────────────────────────────

export interface TerrainRibbonUpdateOptions {
  /** Accumulated logical scroll position (`scrollPx`). */
  readonly scrollPx: number;
  /** Optional set of canopy stamp IDs charred into burnt stumps by combat (kept for caller compat). */
  readonly charredCanopyIds?: ReadonlySet<number>;
  /** Optional set of bridge anchor IDs snapped into ruins by combat. */
  readonly destroyedBridgeIds?: ReadonlySet<number>;
  /** Non-owning `SpriteAtlas` for stage-tile landmark lookups. */
  readonly atlas?: SpriteAtlas | null;
  /** Deterministic animation tick for stage-tile sea weave & sun glints. */
  readonly animTick?: number;
}

const EMPTY_ID_SET: ReadonlySet<number> = new Set<number>();

export class TerrainRibbon {
  readonly terraceContainer: Container;
  readonly canopyAndBridgesContainer: Container;

  private readonly ownsContainers: boolean;
  private field: BiomeTerrainField;
  private theme: BiomeThemeDef;

  // L0c_Terrace (`540×780`, 1.00× incrementally row-updated toroidal strip)
  private readonly terraceRgba: Uint8ClampedArray;
  private readonly terraceSource: BufferImageSource;
  private readonly terraceTexture: Texture;
  private readonly terraceSpriteA: Sprite;
  private readonly terraceSpriteB: Sprite;
  private paintedMinRow2x = 1;
  private paintedMaxRow2x = 0;
  private lastVisibleTopRow2x = Number.NEGATIVE_INFINITY;
  private lastLedgerRevision = -1;
  private lastResetGeneration = -1;
  private readonly terracePaintScratch: {
    out: Uint8ClampedArray;
    width: number;
    bufferHeight: number;
    minWorldRow2x: number;
    maxWorldRow2x: number;
    theme: BiomeThemeDef;
    toroidal: boolean;
    premultiply: boolean;
  };

  // L0d_CanopyAndBridges (destructible bridges)
  private bridgeTexByKind = new Map<BridgeKind, BridgeStampPair>();
  private readonly bridgeSprites: Sprite[] = [];
  private readonly bridgeScratch: TerrainBridgeAnchor[] = [];

  /** v0.8 stage tile kits: surf/glint/landmark layer above the tile strip. */
  private visionMode: ColorBlindMode = 'off';
  private pilotOverlay: StageTileOverlay | null = null;

  private destroyed = false;

  constructor(
    parentL0: Container,
    field: BiomeTerrainField,
    theme: BiomeThemeDef,
    existingContainers?: {
      readonly deepGorge?: Container;
      readonly water?: Container;
      readonly terrace: Container;
      readonly canopyAndBridges: Container;
    },
  ) {
    this.field = field;
    this.theme = theme;
    this.ownsContainers = existingContainers === undefined;

    if (existingContainers) {
      this.terraceContainer = existingContainers.terrace;
      this.canopyAndBridgesContainer = existingContainers.canopyAndBridges;
    } else {
      this.terraceContainer = new Container({ label: 'L0c_Terrace' });
      this.canopyAndBridgesContainer = new Container({ label: 'L0d_CanopyAndBridges' });
      parentL0.addChild(this.terraceContainer, this.canopyAndBridgesContainer);
    }

    this.terraceRgba = new Uint8ClampedArray(RENDER_W * TERRACE_BUF_H * 4);
    this.terracePaintScratch = {
      out: this.terraceRgba,
      width: RENDER_W,
      bufferHeight: TERRACE_BUF_H,
      minWorldRow2x: 0,
      maxWorldRow2x: 0,
      theme: this.theme,
      toroidal: true,
      premultiply: true,
    };

    const terraceTex = createBufferTexture(this.terraceRgba, RENDER_W, TERRACE_BUF_H, 'terrain:L0c_Terrace');
    this.terraceSource = terraceTex.source;
    this.terraceTexture = terraceTex.texture;
    this.terraceSpriteA = new Sprite({ texture: this.terraceTexture, roundPixels: true });
    this.terraceSpriteB = new Sprite({ texture: this.terraceTexture, roundPixels: true });
    this.terraceContainer.addChild(this.terraceSpriteA, this.terraceSpriteB);

    this.rebuildBridgeTextures(field, theme);

    for (let i = 0; i < BRIDGE_POOL_SIZE; i++) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.anchor.set(0.5, 0.5);
      sp.visible = false;
      this.canopyAndBridgesContainer.addChild(sp);
      this.bridgeSprites.push(sp);
    }
    this.syncPilotOverlay();
  }

  setVision(mode: ColorBlindMode): void {
    this.visionMode = mode;
    this.pilotOverlay?.setVision(mode);
  }

  private syncPilotOverlay(): void {
    const field = isStageTileTerrain(this.field) ? this.field : null;
    if (this.pilotOverlay && this.pilotOverlay.field === field) return;
    this.pilotOverlay?.destroy();
    this.pilotOverlay = field ? new StageTileOverlay(field) : null;
    this.pilotOverlay?.setVision(this.visionMode);
    if (this.pilotOverlay) this.terraceContainer.addChild(this.pilotOverlay.container);
  }

  get currentField(): BiomeTerrainField {
    return this.field;
  }

  get currentTheme(): BiomeThemeDef {
    return this.theme;
  }

  setFieldAndTheme(field: BiomeTerrainField, theme: BiomeThemeDef, initialScrollPx = 0, atlas: SpriteAtlas | null = null): void {
    if (this.destroyed) return;
    this.field = field;
    this.theme = theme;
    this.terracePaintScratch.theme = theme;

    this.detachStampSprites();
    this.destroyStampTextures();
    this.rebuildBridgeTextures(field, theme);
    this.syncPilotOverlay();

    this.lastLedgerRevision = -1;
    this.lastResetGeneration = -1;
    this.invalidate();
    this.update({ scrollPx: initialScrollPx, atlas });
  }

  setTheme(theme: BiomeThemeDef): void {
    if (this.destroyed || theme === this.theme) return;
    this.theme = theme;
    this.terracePaintScratch.theme = theme;

    this.detachStampSprites();
    this.destroyStampTextures();
    this.rebuildBridgeTextures(this.field, theme);
    this.invalidate();
  }

  detachExternalStampSprites(): void {
    this.pilotOverlay?.detachAtlasTextures();
  }

  getGpuSources(): BufferImageSource[] {
    const out: BufferImageSource[] = [this.terraceSource];
    if (this.pilotOverlay) out.push(...this.pilotOverlay.getGpuSources());
    for (const pair of this.bridgeTexByKind.values()) {
      out.push(pair.intact.source, pair.destroyed.source);
    }
    return out;
  }

  getVramBytes(): number {
    let bytes = RENDER_W * TERRACE_BUF_H * 4;
    if (this.pilotOverlay) {
      for (const src of this.pilotOverlay.getGpuSources()) {
        bytes += src.width * src.height * 4;
      }
    }
    bytes += this.bridgeTexByKind.size * 2 * BRIDGE_TEX_W * BRIDGE_TEX_H * 4;
    return bytes;
  }

  invalidate(): void {
    this.paintedMinRow2x = 1;
    this.paintedMaxRow2x = 0;
    this.lastVisibleTopRow2x = Number.NEGATIVE_INFINITY;
    this.pilotOverlay?.invalidate();
  }

  readVisibleTerraceRgba(scrollPx: number, out = new Uint8ClampedArray(RENDER_W * RENDER_H * 4)): Uint8ClampedArray {
    const scroll2x = this.pilotOverlay ? Math.round(scrollPx) * RENDER_SCALE : Math.round(scrollPx * RENDER_SCALE);
    const rowBytes = RENDER_W * 4;
    for (let screenRow = 0; screenRow < RENDER_H; screenRow++) {
      const worldRow2x = scroll2x + (RENDER_H - 1 - screenRow);
      const bufRow = (((-worldRow2x) % TERRACE_BUF_H) + TERRACE_BUF_H) % TERRACE_BUF_H;
      const srcOff = bufRow * rowBytes;
      out.set(this.terraceRgba.subarray(srcOff, srcOff + rowBytes), screenRow * rowBytes);
    }
    return out;
  }

  update(opts: TerrainRibbonUpdateOptions): void {
    if (this.destroyed) return;

    const scrollPx = opts.scrollPx;
    const destroyedBridgeIds = opts.destroyedBridgeIds ?? EMPTY_ID_SET;

    const scroll2x = this.pilotOverlay ? Math.round(scrollPx) * RENDER_SCALE : Math.round(scrollPx * RENDER_SCALE);
    const desiredMin = scroll2x - SHAKE_PAD_ROWS_2X;
    const desiredMax = scroll2x + RENDER_H - 1 + SHAKE_PAD_ROWS_2X;

    const resetGen = this.field.getResetGeneration();
    const rev = this.field.getLedgerRevision();
    if (resetGen !== this.lastResetGeneration) {
      this.lastResetGeneration = resetGen;
      this.lastLedgerRevision = rev;
      this.invalidate();
    } else if (rev !== this.lastLedgerRevision) {
      this.lastLedgerRevision = rev;
      if (this.field.wasLastTransitionJump()) {
        this.invalidate();
      } else {
        const safeMaxRow2x = Math.min(this.lastVisibleTopRow2x, scroll2x + RENDER_H - 1);
        if (this.paintedMaxRow2x > safeMaxRow2x) {
          this.paintedMaxRow2x = safeMaxRow2x;
        }
      }
    }

    // L0c_Terrace (1.00× incremental toroidal strip)
    let dirtyFull = false;
    let dirtyFromRow = 0;
    let dirtyToRow = -1;
    const hasValidWindow = this.paintedMinRow2x <= this.paintedMaxRow2x;
    const alreadyCovered =
      hasValidWindow && desiredMin >= this.paintedMinRow2x && desiredMax <= this.paintedMaxRow2x;
    const isContiguousForward =
      hasValidWindow &&
      desiredMin >= this.paintedMinRow2x &&
      desiredMax > this.paintedMaxRow2x &&
      desiredMax + TERRACE_LOOKAHEAD_ROWS_2X - this.paintedMaxRow2x < TERRACE_BUF_H;

    if (alreadyCovered) {
      // Cached
    } else if (isContiguousForward) {
      const fromRow = this.paintedMaxRow2x + 1;
      const paintTo = desiredMax + TERRACE_LOOKAHEAD_ROWS_2X;
      this.terracePaintScratch.minWorldRow2x = fromRow;
      this.terracePaintScratch.maxWorldRow2x = paintTo;
      if (this.field.paintTerraceRows) {
        this.field.paintTerraceRows(this.terracePaintScratch as PaintTerraceRowsParams);
      } else {
        paintNeutralGroundRows(this.terracePaintScratch as PaintTerraceRowsParams);
      }
      this.paintedMaxRow2x = paintTo;
      this.paintedMinRow2x = Math.max(this.paintedMinRow2x, paintTo - TERRACE_BUF_H + 1);
      dirtyFromRow = fromRow;
      dirtyToRow = paintTo;
    } else {
      const paintTo = desiredMax + TERRACE_LOOKAHEAD_ROWS_2X;
      this.terracePaintScratch.minWorldRow2x = desiredMin;
      this.terracePaintScratch.maxWorldRow2x = paintTo;
      if (this.field.paintTerraceRows) {
        this.field.paintTerraceRows(this.terracePaintScratch as PaintTerraceRowsParams);
      } else {
        paintNeutralGroundRows(this.terracePaintScratch as PaintTerraceRowsParams);
      }
      this.paintedMinRow2x = desiredMin;
      this.paintedMaxRow2x = paintTo;
      dirtyFull = true;
    }

    if (dirtyFull) {
      this.terraceSource.update();
    } else if (dirtyToRow >= dirtyFromRow) {
      const bufHi = (((-dirtyFromRow) % TERRACE_BUF_H) + TERRACE_BUF_H) % TERRACE_BUF_H;
      const bufLo = (((-dirtyToRow) % TERRACE_BUF_H) + TERRACE_BUF_H) % TERRACE_BUF_H;
      if (bufLo <= bufHi) {
        this.terraceSource.update(bufLo * RENDER_W, (bufHi + 1) * RENDER_W);
      } else {
        this.terraceSource.update(0, (bufHi + 1) * RENDER_W);
        this.terraceSource.update(bufLo * RENDER_W, TERRACE_BUF_H * RENDER_W);
      }
    }

    const topWorldRow2x = scroll2x + RENDER_H - 1;
    this.lastVisibleTopRow2x = topWorldRow2x;
    const topBufRow = (((-topWorldRow2x) % TERRACE_BUF_H) + TERRACE_BUF_H) % TERRACE_BUF_H;
    this.terraceSpriteA.position.set(0, -topBufRow);
    const secondY = topBufRow < SHAKE_PAD_ROWS_2X ? -topBufRow - TERRACE_BUF_H : TERRACE_BUF_H - topBufRow;
    this.terraceSpriteB.position.set(0, secondY);
    this.pilotOverlay?.update(Math.round(scrollPx), opts.animTick ?? 0, opts.atlas ?? null);

    // L0d_CanopyAndBridges (destructible bridges)
    const visMinWorldY = scrollPx - 36;
    const visMaxWorldY = scrollPx + PLAYFIELD_H + 36;
    const bridgeCount = this.field.queryBridgesInWorldYRange(
      visMinWorldY,
      visMaxWorldY,
      this.bridgeScratch,
    );
    const usedBridges = Math.min(bridgeCount, this.bridgeSprites.length);
    for (let i = 0; i < usedBridges; i++) {
      const anchor = this.bridgeScratch[i]!;
      const sp = this.bridgeSprites[i]!;
      const isBroken = destroyedBridgeIds.has(anchor.id);
      const texPair = this.getOrBakeBridgePair(anchor.kind);
      sp.texture = isBroken ? texPair.destroyed.texture : texPair.intact.texture;
      sp.position.set(
        Math.round(anchor.centerX * RENDER_SCALE),
        Math.round(worldYToScreenY(anchor.worldY, scroll2x / RENDER_SCALE) * RENDER_SCALE),
      );
      sp.visible = true;
    }
    for (let i = usedBridges; i < this.bridgeSprites.length; i++) {
      this.bridgeSprites[i]!.visible = false;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    this.detachStampSprites();
    this.terraceSpriteA.texture = Texture.EMPTY;
    this.terraceSpriteB.texture = Texture.EMPTY;
    this.terraceTexture.destroy(true);
    this.destroyStampTextures();
    this.pilotOverlay?.destroy();
    this.pilotOverlay = null;

    if (this.ownsContainers) {
      this.terraceContainer.destroy({ children: true });
      this.canopyAndBridgesContainer.destroy({ children: true });
    } else {
      this.terraceSpriteA.destroy();
      this.terraceSpriteB.destroy();
      for (const sp of this.bridgeSprites) sp.destroy();
      this.bridgeSprites.length = 0;
    }
  }

  private detachStampSprites(): void {
    for (let i = 0; i < this.bridgeSprites.length; i++) {
      const sp = this.bridgeSprites[i]!;
      sp.texture = Texture.EMPTY;
      sp.visible = false;
    }
    this.detachExternalStampSprites();
  }

  private rebuildBridgeTextures(field: BiomeTerrainField, theme: BiomeThemeDef): void {
    const kinds =
      field.supportedBridgeKinds ??
      (theme.hasDestructibleBridges ? DEFAULT_BRIDGE_KINDS : EMPTY_BRIDGE_KINDS);
    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[i]!;
      if (!this.bridgeTexByKind.has(kind)) {
        this.bridgeTexByKind.set(kind, {
          intact: this.bakeBridgeTex(theme, kind, false),
          destroyed: this.bakeBridgeTex(theme, kind, true),
        });
      }
    }
  }

  private getOrBakeBridgePair(kind: BridgeKind): BridgeStampPair {
    let pair = this.bridgeTexByKind.get(kind);
    if (!pair) {
      pair = {
        intact: this.bakeBridgeTex(this.theme, kind, false),
        destroyed: this.bakeBridgeTex(this.theme, kind, true),
      };
      this.bridgeTexByKind.set(kind, pair);
    }
    return pair;
  }

  private bakeBridgeTex(theme: BiomeThemeDef, kind: BridgeKind, destroyed: boolean): BakedTexHandle {
    const rgba = bakeBridgeStampRgba(theme, kind, destroyed, true);
    return createBufferTexture(
      rgba,
      BRIDGE_TEX_W,
      BRIDGE_TEX_H,
      `terrain:bridge_${kind}_${destroyed ? 'ruin' : 'intact'}`,
    );
  }

  private destroyStampTextures(): void {
    for (const pair of this.bridgeTexByKind.values()) {
      pair.intact.texture.destroy(true);
      pair.destroyed.texture.destroy(true);
    }
    this.bridgeTexByKind.clear();
  }
}
