/**
 * Fire Sharker v1.0 — High-Craft `540×720` PixiJS v8 Multi-Layer Terrain Renderer (`TerrainRibbon`).
 *
 * Renders any `BiomeTerrainField` + `BiomeThemeDef` into 4 canonical `L0_Terrain` child containers:
 *  - `L0a_DeepGorge`        (deepBackdropParallaxRatio toroidal `540×780` deep backdrop / riverbed)
 *  - `L0b_Water`            (waterParallaxRatio toroidal `540×780` layered water/slag/cloud-sea; WaterFilter target)
 *  - `L0c_Terrace`          (1.00× toroidal `540×780` incremental row-updated opaque ground & gorge cliffs)
 *  - `L0d_CanopyAndBridges` (1.00× zero-GC pooled sprites for organic canopies/props & destructible bridges)
 *
 * Pure headless RGBA rasterizers (`paintTerraceStripRgba`, `paintDeepGorgeRgba`, `paintWaterRibbonRgba`,
 * `bakeCanopyStampRgba`, `bakeBridgeStampRgba`) are exported so Vitest can audit every painted pixel
 * against `TERRAIN_LIMITS` (`S <= 0.45, V <= 0.48`; slag `S <= 0.44`) and 0 forbidden-band hits raw + all 4 CVD/HC matrices.
 */
import { BufferImageSource, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';
import type { BiomeThemeDef } from '../biomes';
import { PLAYFIELD_H, V03_LIVING } from '../palette';
import type { SpriteAtlas } from '../sprites/atlas';
import {
  GORGE_SHADOW_HEX,
  RIVER_ENVELOPE_MAX_X_2X,
  TERRACE_BUF_H,
  WATER_BUF_H,
  bayerAt,
  ihash,
  paintDeepGorgeRgba,
  paintWaterRibbonRgba,
  pickRamp5,
  writePx,
} from './backdropRaster';
import { StageTileOverlay } from './stageTiles/stageTileOverlay'; // t0: generic stage tile kits
import { isStageTileTerrain } from './stageTiles/stageTileField'; // b1: Classic + Core stage tile terrain
import {
  BRIDGE_SPAN_H,
  BRIDGE_SPAN_W,
  worldYToScreenY,
} from './sectorTerrainField';
import type {
  BiomeTerrainField,
  BridgeKind,
  PaintTerraceRowsParams,
  TerrainBridgeAnchor,
  TerrainStamp,
  WaterCorridorBounds2x,
} from './types';

export {
  RIVER_ENVELOPE_MAX_X_2X,
  TERRACE_BUF_H,
  WATER_BUF_H,
  paintDeepGorgeRgba,
  paintWaterRibbonRgba,
};

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

/** Small incremental lookahead batch (4 render rows = ~0.3ms CPU, 50% fewer WebGL uploads, zero burst spike). */
const TERRACE_LOOKAHEAD_ROWS_2X = 4;

/** Extra offscreen rows painted above/below viewport so camera shake never reveals black gaps. */
const SHAKE_PAD_ROWS_2X = 24;

/** Pre-baked stamp dimensions in native 2× pixels. */
export const CANOPY_TEX_SIZE = 64;
export const BRIDGE_TEX_W = BRIDGE_SPAN_W * RENDER_SCALE + 8; // 84
export const BRIDGE_TEX_H = BRIDGE_SPAN_H * RENDER_SCALE + 8; // 56

/** Fixed zero-GC sprite pool capacities for `L0d_CanopyAndBridges` & S2 `L0b_Water` glints. */
const BRIDGE_POOL_SIZE = 8;
const CANOPY_POOL_SIZE = 80;
/** Zero-VRAM S2 software-WebGL ocean shimmer glint pool (`12–18` sprites). */
export const S2_GLINT_POOL_SIZE = 16;

/** Non-owning `stamp.kind` -> Sector Pack sprite ID candidates (never destroyed by `TerrainRibbon`). */
export function resolveStampSpriteCandidates(
  kind: TerrainStamp['kind'],
  variant: 0 | 1,
  charred: boolean,
): readonly string[] | null {
  switch (kind) {
    case undefined:
    case 'canopy':
      return null;
    case 'island_palm':
      return charred
        ? ['prop_s2_palm_char', `prop_s2_palm_${variant}`, 'prop_s2_palm_0']
        : [`prop_s2_palm_${variant}`, 'prop_s2_palm_0'];
    case 'foundry_gantry':
      return [`prop_s3_gantry_${variant}`, 'prop_s3_gantry_0'];
    case 'foundry_vat':
      return [`prop_s3_vat_${variant}`, 'prop_s3_vat_0'];
    case 'desert_ruin':
      return [`prop_s4_ruin_${variant}`, 'prop_s4_ruin_0'];
    case 'ice_spire':
      return charred
        ? ['prop_s5_ice_spire_shatter', `prop_s5_ice_spire_${variant}`, 'prop_s5_ice_spire_0']
        : [`prop_s5_ice_spire_${variant}`, 'prop_s5_ice_spire_0'];
    case 'deck_pylon':
      return [`prop_s6_pylon_${variant}`, 'prop_s6_pylon_0'];
    case 'aerial_arch':
      return [`prop_s6_arch_${variant}`, 'prop_s6_arch_0'];
    case 'rock':
      return [`prop_rock_${variant}`, 'prop_rock_0'];
  }
}

function lookupExternalStampTexture(
  atlas: SpriteAtlas | null | undefined,
  stamp: Readonly<TerrainStamp>,
  charred: boolean,
): Texture | null {
  if (!atlas) return null;
  const candidates = resolveStampSpriteCandidates(stamp.kind, stamp.variant, charred);
  if (!candidates) return null;
  for (let i = 0; i < candidates.length; i++) {
    const id = candidates[i]!;
    if (atlas.has(id)) return atlas.get(id);
  }
  return null;
}

/** Discrete pre-baked pine canopy size tiers (rendered at exact `scale = 1`, zero fractional distortion). */
export type CanopySizeTier = 'small' | 'mid' | 'large';
const CANOPY_SIZE_TIERS: readonly CanopySizeTier[] = ['small', 'mid', 'large'];
const CANOPY_SIZE_SCALES: Readonly<Record<CanopySizeTier, number>> = {
  small: 0.68,
  mid: 0.84,
  large: 1.0,
};

const DEFAULT_BRIDGE_KINDS: readonly BridgeKind[] = ['road', 'rail'];
const EMPTY_BRIDGE_KINDS: readonly BridgeKind[] = [];

// ─────────────────────────────────────────────────────────────────────────────
// Exported Pure Headless RGBA Rasterizers (Audited by `terrainField.test.ts`)
// ─────────────────────────────────────────────────────────────────────────────

export interface PaintTerraceStripParams {
  readonly out: Uint8ClampedArray;
  readonly width: number;
  readonly bufferHeight: number;
  readonly minWorldRow2x: number;
  readonly maxWorldRow2x: number;
  readonly field: BiomeTerrainField;
  readonly theme: BiomeThemeDef;
  /** Map worldRow2x toroidally into `[0, bufferHeight)`. Default `false` (linear top→bottom). */
  readonly toroidal?: boolean;
  /** Premultiply RGB by alpha for GPU upload. Default `false` (straight RGBA for audits). */
  readonly premultiply?: boolean;
}

/**
 * Pure headless `L0c_Terrace` rasterizer delegating to `params.field.paintTerraceRows(...)`.
 */
export function paintTerraceStripRgba(params: PaintTerraceStripParams): void {
  params.field.paintTerraceRows({
    out: params.out,
    width: params.width,
    bufferHeight: params.bufferHeight,
    minWorldRow2x: params.minWorldRow2x,
    maxWorldRow2x: params.maxWorldRow2x,
    theme: params.theme,
    toroidal: params.toroidal ?? false,
    premultiply: params.premultiply ?? false,
  });
}

/**
 * Pure headless organic multi-circle pine canopy / charred stump rasterizer (`64×64` 2× px).
 * Never draws square blocks — builds scalloped conifer bough clusters in 3 discrete pre-baked
 * size tiers (`small`, `mid`, `large`) rendered at exact `scale = 1`, with soft drop shadows
 * matching top-left directional sunlight (`theme.sunDir`).
 */
export function bakeCanopyStampRgba(
  theme: BiomeThemeDef,
  variant: 0 | 1,
  charred: boolean,
  premultiply = false,
  sizeTier: CanopySizeTier = 'large',
): Uint8ClampedArray {
  const size = CANOPY_TEX_SIZE;
  const out = new Uint8ClampedArray(size * size * 4);
  const pal = theme.palette;
  const sunDir = theme.sunDir;
  const sizeScale = CANOPY_SIZE_SCALES[sizeTier];
  const cx = size * 0.5;
  const cy = size * 0.5;

  if (charred) {
    const stumpR = 6.5 * sizeScale;
    const coreR = 3.0 * sizeScale;
    const ashR = 18.0 * sizeScale;
    const ashSpan = Math.max(4, ashR - stumpR);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        const ragged = Math.sin(angle * (variant === 0 ? 7 : 9) + variant) * 2.2 * sizeScale;
        const idx = (y * size + x) * 4;
        if (dist <= stumpR + ragged * 0.45) {
          const lit = dx * sunDir[0] + dy * sunDir[1] > 0.5;
          const hex =
            dist < coreR
              ? pal.accentRust
              : lit
                ? V03_LIVING.huskRim
                : V03_LIVING.huskMid;
          writePx(out, idx, hex, 255, premultiply);
        } else if (dist <= ashR + ragged) {
          const falloff = 1 - (dist - stumpR) / ashSpan;
          const alpha = Math.max(0, Math.min(185, Math.round(falloff * 185)));
          const hex = ihash(x >> 1, y >> 1) > 0.62 ? V03_LIVING.huskMid : V03_LIVING.huskDark;
          if (alpha > 12) writePx(out, idx, hex, alpha, premultiply);
        }
      }
    }
    return out;
  }

  const baseLobes: readonly (readonly [number, number, number])[] =
    variant === 0
      ? [
          [0, 0, 17],
          [-10, -7, 13],
          [11, -6, 12],
          [-9, 9, 12],
          [9, 8, 13],
          [1, -12, 11],
        ]
      : [
          [0, 0, 16],
          [-11, -3, 13],
          [10, -9, 12],
          [-6, 10, 13],
          [11, 6, 12],
          [-2, -11, 11],
        ];
  const lobes: readonly (readonly [number, number, number])[] = baseLobes.map(([lx, ly, lr]) => [
    lx * sizeScale,
    ly * sizeScale,
    lr * sizeScale,
  ]);

  const shadowOffX = -sunDir[0] * 7.8 * sizeScale;
  const shadowOffY = -sunDir[1] * 7.8 * sizeScale;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dxC = x - cx;
      const dyC = y - cy;

      let bestDepth = -1;
      let bestLobeDx = 0;
      let bestLobeDy = 0;
      for (let i = 0; i < lobes.length; i++) {
        const [lx, ly, lr] = lobes[i]!;
        const ddx = dxC - lx;
        const ddy = dyC - ly;
        const d = Math.hypot(ddx, ddy);
        const ang = Math.atan2(ddy, ddx);
        const needle = Math.sin(ang * 9 + i * 1.7 + variant) * 1.35 * sizeScale;
        const effR = lr + needle;
        if (d <= effR) {
          const depth = 1 - d / effR;
          if (depth > bestDepth) {
            bestDepth = depth;
            bestLobeDx = ddx / Math.max(1, effR);
            bestLobeDy = ddy / Math.max(1, effR);
          }
        }
      }

      if (bestDepth >= 0) {
        const sunDot = bestLobeDx * sunDir[0] + bestLobeDy * sunDir[1];
        const domeLight =
          0.34 +
          bestDepth * 0.42 +
          sunDot * 0.32 +
          (ihash(x >> 1, y >> 1) - 0.5) * 0.1;
        const hex = pickRamp5(
          domeLight,
          x,
          y,
          pal.canopyDeep,
          pal.canopyMid,
          pal.canopyTop,
          pal.canopyHi,
          pal.canopyTip,
        );
        writePx(out, idx, hex, 255, premultiply);
        continue;
      }

      let bestShadow = 0;
      for (let i = 0; i < lobes.length; i++) {
        const [lx, ly, lr] = lobes[i]!;
        const ddx = dxC - (lx + shadowOffX);
        const ddy = dyC - (ly + shadowOffY);
        const d2 = ddx * ddx + ddy * ddy;
        const coreR = lr * 0.96;
        const penumbraR = lr * 1.1;
        if (d2 <= coreR * coreR) {
          bestShadow = 2;
          break;
        } else if (d2 <= penumbraR * penumbraR) {
          bestShadow = 1;
        }
      }
      if (bestShadow === 2) {
        writePx(out, idx, pal.canopyFloor, 136, premultiply);
      } else if (bestShadow === 1 && bayerAt(x, y) < 0.55) {
        writePx(out, idx, pal.canopyFloor, 72, premultiply);
      }
    }
  }
  return out;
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
          writePx(out, idx, GORGE_SHADOW_HEX, 150, premultiply);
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
// TerrainRibbon (PixiJS v8 Multi-Layer Terrain Renderer)
// ─────────────────────────────────────────────────────────────────────────────

export interface TerrainRibbonUpdateOptions {
  /** Accumulated logical scroll position (`scrollPx`). */
  readonly scrollPx: number;
  /** Optional set of canopy stamp IDs charred into burnt stumps by combat. */
  readonly charredCanopyIds?: ReadonlySet<number>;
  /** Optional set of bridge anchor IDs snapped into ruins by combat. */
  readonly destroyedBridgeIds?: ReadonlySet<number>;
  /** Non-owning `SpriteAtlas` for biome `stamp.kind` props & optional S2 `s2_wave_glint_0/1` sprites. */
  readonly atlas?: SpriteAtlas | null;
  /** True when GPU `WaterFilter` is active on `L0b_Water` (hides software-WebGL S2 glint pool). */
  readonly useWaterFilter?: boolean;
  /** Deterministic animation tick for S2 software-WebGL glint sine drift & 12t frame swap. */
  readonly animTick?: number;
}

const EMPTY_ID_SET: ReadonlySet<number> = new Set<number>();

export class TerrainRibbon {
  readonly deepGorgeContainer: Container;
  readonly waterContainer: Container;
  readonly terraceContainer: Container;
  readonly canopyAndBridgesContainer: Container;

  private readonly ownsContainers: boolean;
  private field: BiomeTerrainField;
  private theme: BiomeThemeDef;

  // L0a_DeepGorge (`540×780`, deepBackdropParallaxRatio)
  private readonly gorgeRgba: Uint8ClampedArray;
  private readonly gorgeSource: BufferImageSource;
  private readonly gorgeTexture: Texture;
  private gorgeCorridorTexture: Texture | null = null;
  private readonly gorgeSpriteA: Sprite;
  private readonly gorgeSpriteB: Sprite;
  private activeCorridorX = 0;
  private lastCorridorMinX = -1;
  private lastCorridorMaxX = -1;

  // L0b_Water (`540×780`, waterParallaxRatio) + zero-VRAM S2 software-WebGL glint sprite pool
  private readonly waterRgba: Uint8ClampedArray;
  private readonly waterSource: BufferImageSource;
  private readonly waterTexture: Texture;
  private waterCorridorTexture: Texture | null = null;
  private readonly waterSpriteA: Sprite;
  private readonly waterSpriteB: Sprite;
  private readonly glintSprites: Sprite[] = [];

  // L0c_Terrace (`540×780`, 1.00× incrementally row-updated toroidal strip)
  private readonly terraceRgba: Uint8ClampedArray;
  private readonly terraceSource: BufferImageSource;
  private readonly terraceTexture: Texture;
  private readonly terraceSpriteA: Sprite;
  private readonly terraceSpriteB: Sprite;
  private paintedMinRow2x = 1;
  private paintedMaxRow2x = 0;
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

  // L0d_CanopyAndBridges (1.00× zero-GC pre-baked pine textures on S1 ONLY; null on S2–S6 saves 192 KiB!)
  private canopyIntactTex:
    | readonly [
        readonly [BakedTexHandle, BakedTexHandle],
        readonly [BakedTexHandle, BakedTexHandle],
        readonly [BakedTexHandle, BakedTexHandle],
      ]
    | null = null;
  private canopyCharredTex:
    | readonly [
        readonly [BakedTexHandle, BakedTexHandle],
        readonly [BakedTexHandle, BakedTexHandle],
        readonly [BakedTexHandle, BakedTexHandle],
      ]
    | null = null;
  private bridgeTexByKind = new Map<BridgeKind, BridgeStampPair>();

  private readonly bridgeSprites: Sprite[] = [];
  private readonly canopySprites: Sprite[] = [];
  private readonly bridgeScratch: TerrainBridgeAnchor[] = [];
  private readonly canopyScratch: TerrainStamp[] = [];

  /** v0.8 stage tile kits (`?v8art=1`): surf/glint/landmark layer above the tile strip. */
  private pilotOverlay: StageTileOverlay | null = null;

  private destroyed = false;

  constructor(
    parentL0: Container,
    field: BiomeTerrainField,
    theme: BiomeThemeDef,
    existingContainers?: {
      readonly deepGorge: Container;
      readonly water: Container;
      readonly terrace: Container;
      readonly canopyAndBridges: Container;
    },
  ) {
    this.field = field;
    this.theme = theme;
    this.ownsContainers = existingContainers === undefined;

    if (existingContainers) {
      this.deepGorgeContainer = existingContainers.deepGorge;
      this.waterContainer = existingContainers.water;
      this.terraceContainer = existingContainers.terrace;
      this.canopyAndBridgesContainer = existingContainers.canopyAndBridges;
    } else {
      this.deepGorgeContainer = new Container({ label: 'L0a_DeepGorge' });
      this.waterContainer = new Container({ label: 'L0b_Water' });
      this.terraceContainer = new Container({ label: 'L0c_Terrace' });
      this.canopyAndBridgesContainer = new Container({ label: 'L0d_CanopyAndBridges' });

      parentL0.addChild(
        this.deepGorgeContainer,
        this.waterContainer,
        this.terraceContainer,
        this.canopyAndBridgesContainer,
      );
    }

    // Allocate toroidal RGBA buffers ONCE
    this.gorgeRgba = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    this.waterRgba = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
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

    field.paintDeepBackdrop(this.gorgeRgba, theme, true);
    field.paintWaterBackdrop(this.waterRgba, theme, true);

    const gorgeTex = createBufferTexture(this.gorgeRgba, RENDER_W, WATER_BUF_H, 'terrain:L0a_DeepGorge');
    this.gorgeSource = gorgeTex.source;
    this.gorgeTexture = gorgeTex.texture;
    this.gorgeSpriteA = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
    this.gorgeSpriteB = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
    this.deepGorgeContainer.addChild(this.gorgeSpriteA, this.gorgeSpriteB);

    const waterTex = createBufferTexture(this.waterRgba, RENDER_W, WATER_BUF_H, 'terrain:L0b_Water');
    this.waterSource = waterTex.source;
    this.waterTexture = waterTex.texture;
    this.waterSpriteA = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
    this.waterSpriteB = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
    this.waterContainer.addChild(this.waterSpriteA, this.waterSpriteB);
    for (let i = 0; i < S2_GLINT_POOL_SIZE; i++) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.anchor.set(0.5, 0.5);
      sp.visible = false;
      this.glintSprites.push(sp);
    }
    this.syncGlintParent();

    this.applyWaterCorridorBounds(field.waterCorridorBounds2x());
    this.syncGlintParent();

    const terraceTex = createBufferTexture(this.terraceRgba, RENDER_W, TERRACE_BUF_H, 'terrain:L0c_Terrace');
    this.terraceSource = terraceTex.source;
    this.terraceTexture = terraceTex.texture;
    this.terraceSpriteA = new Sprite({ texture: this.terraceTexture, roundPixels: true });
    this.terraceSpriteB = new Sprite({ texture: this.terraceTexture, roundPixels: true });
    this.terraceContainer.addChild(this.terraceSpriteA, this.terraceSpriteB);

    // Pre-bake L0d pine canopy textures ONLY on Sector 1 (`emerald_foothills`); S2–S6 skip them (saves 192 KiB!)
    if (theme.id === 'emerald_foothills') {
      this.canopyIntactTex = this.bakeCanopySet(theme, false);
      this.canopyCharredTex = this.bakeCanopySet(theme, true);
    }
    this.rebuildBridgeTextures(field, theme);

    // Pre-allocate zero-GC sprite pools for bridges (under) and canopies (over)
    for (let i = 0; i < BRIDGE_POOL_SIZE; i++) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.anchor.set(0.5, 0.5);
      sp.visible = false;
      this.canopyAndBridgesContainer.addChild(sp);
      this.bridgeSprites.push(sp);
    }
    for (let i = 0; i < CANOPY_POOL_SIZE; i++) {
      const sp = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
      sp.anchor.set(0.5, 0.5);
      sp.visible = false;
      this.canopyAndBridgesContainer.addChild(sp);
      this.canopySprites.push(sp);
    }
    this.syncPilotOverlay();
  }

  /** Create/drop the v0.8 stage tile overlay to match the current field (Classic `StageTileField` or Core `CoreStageTileField`). */
  private syncPilotOverlay(): void {
    const field = isStageTileTerrain(this.field) ? this.field : null; // b1
    if (this.pilotOverlay && this.pilotOverlay.field === field) return;
    this.pilotOverlay?.destroy();
    this.pilotOverlay = field ? new StageTileOverlay(field) : null;
    if (this.pilotOverlay) this.terraceContainer.addChild(this.pilotOverlay.container);
  } // end b1

  get currentField(): BiomeTerrainField {
    return this.field;
  }

  get currentTheme(): BiomeThemeDef {
    return this.theme;
  }

  /**
   * Switch active `BiomeTerrainField` + `BiomeThemeDef`, safely detaching all pooled sprites to
   * `Texture.EMPTY` before destroying old stamp textures, repainting deep/water backdrops, and
   * synchronously executing `update({ scrollPx: initialScrollPx })` so zero frame hitch occurs.
   */
  setFieldAndTheme(field: BiomeTerrainField, theme: BiomeThemeDef, initialScrollPx = 0): void {
    if (this.destroyed) return;
    this.field = field;
    this.theme = theme;
    this.terracePaintScratch.theme = theme;

    // 1. Detach all L0d sprites to Texture.EMPTY BEFORE destroying old stamp textures (PixiJS v8 safe!)
    this.detachStampSprites();

    // 2. Repaint L0a deep backdrop & L0b water/slag/cloud-sea backdrop
    field.paintDeepBackdrop(this.gorgeRgba, theme, true);
    this.gorgeSource.update();
    field.paintWaterBackdrop(this.waterRgba, theme, true);
    this.waterSource.update();
    this.applyWaterCorridorBounds(field.waterCorridorBounds2x());
    this.syncGlintParent();

    // 3. Destroy old stamp textures & bake new sector's canopy (S1 only) + bridge stamps
    this.destroyStampTextures();
    if (theme.id === 'emerald_foothills') {
      this.canopyIntactTex = this.bakeCanopySet(theme, false);
      this.canopyCharredTex = this.bakeCanopySet(theme, true);
    }
    this.rebuildBridgeTextures(field, theme);
    this.syncPilotOverlay();

    // 4. Force full synchronous L0c repaint at `initialScrollPx`
    this.lastLedgerRevision = -1;
    this.lastResetGeneration = -1;
    this.invalidate();
    this.update({ scrollPx: initialScrollPx });
  }

  /** Switch active biome palette while keeping the current field instance (backwards-compatible). */
  setTheme(theme: BiomeThemeDef): void {
    if (this.destroyed || theme === this.theme) return;
    this.theme = theme;
    this.terracePaintScratch.theme = theme;

    this.detachStampSprites();

    this.field.paintDeepBackdrop(this.gorgeRgba, theme, true);
    this.gorgeSource.update();
    this.field.paintWaterBackdrop(this.waterRgba, theme, true);
    this.waterSource.update();
    this.applyWaterCorridorBounds(this.field.waterCorridorBounds2x());
    this.syncGlintParent();

    this.destroyStampTextures();
    if (theme.id === 'emerald_foothills') {
      this.canopyIntactTex = this.bakeCanopySet(theme, false);
      this.canopyCharredTex = this.bakeCanopySet(theme, true);
    }
    this.rebuildBridgeTextures(this.field, theme);

    this.invalidate();
  }

  /**
   * PixiJS v8 safe teardown hook invoked by `PixiRenderer.clearSectorSpritePools()` (Step a)
   * strictly BEFORE Step d `unmountSectorPack()`. Detaches all `L0d` biome prop sprites and
   * `L0b` S2 software-WebGL glint sprites to `Texture.EMPTY` without destroying external atlas textures.
   */
  detachExternalStampSprites(): void {
    this.pilotOverlay?.detachAtlasTextures();
    for (let i = 0; i < this.canopySprites.length; i++) {
      const sp = this.canopySprites[i]!;
      sp.texture = Texture.EMPTY;
      sp.visible = false;
    }
    for (let i = 0; i < this.glintSprites.length; i++) {
      const sp = this.glintSprites[i]!;
      sp.texture = Texture.EMPTY;
      sp.visible = false;
    }
  }

  /** Number of currently visible S2 software-WebGL ocean glint sprites (headless test inspection). */
  get activeGlintCount(): number {
    let n = 0;
    for (let i = 0; i < this.glintSprites.length; i++) {
      if (this.glintSprites[i]!.visible) n++;
    }
    return n;
  }

  /** True if S1 pine canopy textures are currently baked & resident in VRAM. */
  get hasBakedPineCanopies(): boolean {
    return this.canopyIntactTex !== null;
  }

  /** Collect every active GPU `BufferImageSource` owned by this ribbon for `texSys.initSource` pre-warm. */
  getGpuSources(): BufferImageSource[] {
    const out: BufferImageSource[] = [this.gorgeSource, this.waterSource, this.terraceSource];
    if (this.pilotOverlay) out.push(...this.pilotOverlay.getGpuSources());
    if (this.canopyIntactTex) {
      for (const pair of this.canopyIntactTex) {
        out.push(pair[0].source, pair[1].source);
      }
    }
    if (this.canopyCharredTex) {
      for (const pair of this.canopyCharredTex) {
        out.push(pair[0].source, pair[1].source);
      }
    }
    for (const pair of this.bridgeTexByKind.values()) {
      out.push(pair.intact.source, pair.destroyed.source);
    }
    return out;
  }

  /** Exact GPU texture VRAM (RGBA8) owned by this `TerrainRibbon` (3 toroidal ribbons + owned stamps). */
  getVramBytes(): number {
    let bytes =
      RENDER_W * WATER_BUF_H * 4 + // L0a_DeepGorge
      RENDER_W * WATER_BUF_H * 4 + // L0b_Water
      RENDER_W * TERRACE_BUF_H * 4; // L0c_Terrace
    if (this.canopyIntactTex) {
      bytes += 12 * CANOPY_TEX_SIZE * CANOPY_TEX_SIZE * 4;
    }
    bytes += this.bridgeTexByKind.size * 2 * BRIDGE_TEX_W * BRIDGE_TEX_H * 4;
    return bytes;
  }

  /** Force a full repaint of `L0c_Terrace` on the next `update()`. */
  invalidate(): void {
    this.paintedMinRow2x = 1;
    this.paintedMaxRow2x = 0;
  }

  /**
   * Read-only view of the visible `RENDER_W × RENDER_H` (`540×720`, 388,800 px) terrace
   * viewport unpacked top→bottom from the toroidal buffer for the given `scrollPx`.
   */
  readVisibleTerraceRgba(scrollPx: number, out = new Uint8ClampedArray(RENDER_W * RENDER_H * 4)): Uint8ClampedArray {
    const scroll2x = Math.round(scrollPx * RENDER_SCALE);
    const rowBytes = RENDER_W * 4;
    for (let screenRow = 0; screenRow < RENDER_H; screenRow++) {
      const worldRow2x = scroll2x + (RENDER_H - 1 - screenRow);
      const bufRow = (((-worldRow2x) % TERRACE_BUF_H) + TERRACE_BUF_H) % TERRACE_BUF_H;
      const srcOff = bufRow * rowBytes;
      out.set(this.terraceRgba.subarray(srcOff, srcOff + rowBytes), screenRow * rowBytes);
    }
    return out;
  }

  /**
   * Update all 4 `L0` terrain sublayers for the current `scrollPx` with ZERO per-frame
   * heap allocations during normal scrolling.
   */
  update(opts: TerrainRibbonUpdateOptions): void {
    if (this.destroyed) return;

    const scrollPx = opts.scrollPx;
    const charredCanopyIds = opts.charredCanopyIds ?? EMPTY_ID_SET;
    const destroyedBridgeIds = opts.destroyedBridgeIds ?? EMPTY_ID_SET;

    // v0.8 pilot tiles move in whole logical px (each art px is a 2x2 block of the strip).
    const scroll2x = this.pilotOverlay ? Math.round(scrollPx) * RENDER_SCALE : Math.round(scrollPx * RENDER_SCALE);
    const desiredMin = scroll2x - SHAKE_PAD_ROWS_2X;
    const desiredMax = scroll2x + RENDER_H - 1 + SHAKE_PAD_ROWS_2X;

    // Sync reset/ledger revision + dynamic water corridor bounds BEFORE positioning L0a/L0b sprites
    // so S4 oasis -> dry bastion transitions (Seg 4 -> 5) snap `activeCorridorX` to 0 on frame 0!
    const resetGen = this.field.getResetGeneration();
    const rev = this.field.getLedgerRevision();
    if (resetGen !== this.lastResetGeneration) {
      this.lastResetGeneration = resetGen;
      this.lastLedgerRevision = rev;
      this.syncDynamicWaterCorridorBounds();
      this.invalidate();
    } else if (rev !== this.lastLedgerRevision) {
      this.lastLedgerRevision = rev;
      this.syncDynamicWaterCorridorBounds();
      if (this.field.wasLastTransitionJump()) {
        this.invalidate();
      } else if (this.paintedMaxRow2x >= scroll2x + RENDER_H) {
        this.paintedMaxRow2x = scroll2x + RENDER_H - 1;
      }
    }

    // ── 1. L0a_DeepGorge & L0b_Water (split zero-drift parallax, shake-safe [-24, 744) wrap) ──
    const deepPx2x = scrollPx * RENDER_SCALE * this.theme.deepBackdropParallaxRatio;
    const deepPy = ((Math.round(deepPx2x) % WATER_BUF_H) + WATER_BUF_H) % WATER_BUF_H;
    const deepBaseY = deepPy >= WATER_BUF_H - SHAKE_PAD_ROWS_2X ? deepPy - WATER_BUF_H : deepPy;
    this.gorgeSpriteA.position.set(this.activeCorridorX, deepBaseY - WATER_BUF_H);
    this.gorgeSpriteB.position.set(this.activeCorridorX, deepBaseY);

    const waterPx2x = scrollPx * RENDER_SCALE * this.theme.waterParallaxRatio;
    const waterPy = ((Math.round(waterPx2x) % WATER_BUF_H) + WATER_BUF_H) % WATER_BUF_H;
    const waterBaseY = waterPy >= WATER_BUF_H - SHAKE_PAD_ROWS_2X ? waterPy - WATER_BUF_H : waterPy;
    this.waterSpriteA.position.set(this.activeCorridorX, waterBaseY - WATER_BUF_H);
    this.waterSpriteB.position.set(this.activeCorridorX, waterBaseY);

    // ── 1b. Zero-VRAM S2 software-WebGL ocean shimmer glint pool (hidden when WaterFilter is active!) ──
    const atlas = opts.atlas ?? null;
    const showS2Glints =
      !this.pilotOverlay && // b1: stage-tile sea overlay draws its own 1x glints
      this.theme.waterMode === 'ocean' &&
      !opts.useWaterFilter &&
      atlas !== null &&
      atlas.has('s2_wave_glint_0');
    if (showS2Glints && atlas) {
      const tick = opts.animTick ?? 0;
      const stepFrame = ((Math.floor(tick) / 12) | 0) & 1;
      const tex0 = atlas.get('s2_wave_glint_0');
      const tex1 = atlas.has('s2_wave_glint_1') ? atlas.get('s2_wave_glint_1') : tex0;
      const spanY = RENDER_H + 64;
      for (let i = 0; i < this.glintSprites.length; i++) {
        const sp = this.glintSprites[i]!;
        const frameTex = ((i + stepFrame) & 1) === 0 ? tex0 : tex1;
        const baseX = 36 + ((i * 97 + ((i >> 2) * 31)) % (RENDER_W - 72));
        const driftX = Math.round(Math.sin(tick * 0.045 + i * 1.37) * 10);
        const yOff = ((Math.round(waterPx2x) + i * 49) % spanY + spanY) % spanY - 32;
        sp.texture = frameTex;
        sp.position.set(baseX + driftX, yOff);
        sp.alpha = 0.68;
        sp.visible = true;
      }
    } else {
      for (let i = 0; i < this.glintSprites.length; i++) {
        const sp = this.glintSprites[i]!;
        if (sp.visible) sp.visible = false;
      }
    }

    // ── 2. L0c_Terrace (1.00× incremental toroidal strip) ────────────────────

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
      // Every visible + shake-padded row is already cached (0 CPU, 0 GPU upload).
    } else if (isContiguousForward) {
      const fromRow = this.paintedMaxRow2x + 1;
      const paintTo = desiredMax + TERRACE_LOOKAHEAD_ROWS_2X;
      this.terracePaintScratch.minWorldRow2x = fromRow;
      this.terracePaintScratch.maxWorldRow2x = paintTo;
      this.field.paintTerraceRows(this.terracePaintScratch as PaintTerraceRowsParams);
      this.paintedMaxRow2x = paintTo;
      this.paintedMinRow2x = Math.max(this.paintedMinRow2x, paintTo - TERRACE_BUF_H + 1);
      dirtyFromRow = fromRow;
      dirtyToRow = paintTo;
    } else {
      const paintTo = desiredMax + TERRACE_LOOKAHEAD_ROWS_2X;
      this.terracePaintScratch.minWorldRow2x = desiredMin;
      this.terracePaintScratch.maxWorldRow2x = paintTo;
      this.field.paintTerraceRows(this.terracePaintScratch as PaintTerraceRowsParams);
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
    const topBufRow = (((-topWorldRow2x) % TERRACE_BUF_H) + TERRACE_BUF_H) % TERRACE_BUF_H;
    this.terraceSpriteA.position.set(0, -topBufRow);
    const secondY = topBufRow < SHAKE_PAD_ROWS_2X ? -topBufRow - TERRACE_BUF_H : TERRACE_BUF_H - topBufRow;
    this.terraceSpriteB.position.set(0, secondY);
    this.pilotOverlay?.update(Math.round(scrollPx), opts.animTick ?? 0, opts.atlas ?? null);

    // ── 3. L0d_CanopyAndBridges (1.00× pooled sprites) ───────────────────────
    const visMinWorldY = scrollPx - 36;
    const visMaxWorldY = scrollPx + PLAYFIELD_H + 36;

    // Destructible bridges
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
        Math.round(worldYToScreenY(anchor.worldY, scrollPx) * RENDER_SCALE),
      );
      sp.visible = true;
    }
    for (let i = usedBridges; i < this.bridgeSprites.length; i++) {
      this.bridgeSprites[i]!.visible = false;
    }

    // Organic pine canopy / biome `stamp.kind` prop stamps (non-owning atlas lookup for S2–S6 props)
    const canopyCount = this.field.queryCanopiesInWorldYRange(
      visMinWorldY,
      visMaxWorldY,
      this.canopyScratch,
    );
    const usedCanopies = Math.min(canopyCount, this.canopySprites.length);
    for (let i = 0; i < usedCanopies; i++) {
      const stamp = this.canopyScratch[i]!;
      const sp = this.canopySprites[i]!;
      const isCharred = charredCanopyIds.has(stamp.id);
      const kind = stamp.kind;
      if (kind !== undefined && kind !== 'canopy') {
        const extTex = lookupExternalStampTexture(atlas, stamp, isCharred);
        if (!extTex) {
          sp.visible = false;
          continue;
        }
        sp.texture = extTex;
        sp.scale.set(1, 1);
        sp.position.set(
          Math.round(stamp.x * RENDER_SCALE),
          Math.round(worldYToScreenY(stamp.worldY, scrollPx) * RENDER_SCALE),
        );
        sp.visible = true;
        continue;
      }
      // Sector 1 pine canopies (lazily baked if an S1 field is ever mounted under another theme)
      if (!this.canopyIntactTex || !this.canopyCharredTex) {
        this.canopyIntactTex = this.bakeCanopySet(this.theme, false);
        this.canopyCharredTex = this.bakeCanopySet(this.theme, true);
      }
      const sizeIdx: 0 | 1 | 2 = stamp.radius <= 8 ? 0 : stamp.radius <= 10 ? 1 : 2;
      sp.texture = isCharred
        ? this.canopyCharredTex[sizeIdx][stamp.variant].texture
        : this.canopyIntactTex[sizeIdx][stamp.variant].texture;
      sp.scale.set(1, 1);
      sp.position.set(
        Math.round(stamp.x * RENDER_SCALE),
        Math.round(worldYToScreenY(stamp.worldY, scrollPx) * RENDER_SCALE),
      );
      sp.visible = true;
    }
    for (let i = usedCanopies; i < this.canopySprites.length; i++) {
      this.canopySprites[i]!.visible = false;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    this.detachStampSprites();
    this.gorgeSpriteA.texture = Texture.EMPTY;
    this.gorgeSpriteB.texture = Texture.EMPTY;
    this.waterSpriteA.texture = Texture.EMPTY;
    this.waterSpriteB.texture = Texture.EMPTY;
    this.terraceSpriteA.texture = Texture.EMPTY;
    this.terraceSpriteB.texture = Texture.EMPTY;

    this.gorgeCorridorTexture?.destroy(false);
    this.gorgeCorridorTexture = null;
    this.gorgeTexture.destroy(true);
    this.waterCorridorTexture?.destroy(false);
    this.waterCorridorTexture = null;
    this.waterTexture.destroy(true);
    this.terraceTexture.destroy(true);
    this.destroyStampTextures();
    this.pilotOverlay?.destroy();
    this.pilotOverlay = null;

    if (this.ownsContainers) {
      this.deepGorgeContainer.destroy({ children: true });
      this.waterContainer.destroy({ children: true });
      this.terraceContainer.destroy({ children: true });
      this.canopyAndBridgesContainer.destroy({ children: true });
      for (const sp of this.glintSprites) {
        if (!sp.destroyed) sp.destroy();
      }
      this.glintSprites.length = 0;
    } else {
      this.gorgeSpriteA.destroy();
      this.gorgeSpriteB.destroy();
      this.waterSpriteA.destroy();
      this.waterSpriteB.destroy();
      this.terraceSpriteA.destroy();
      this.terraceSpriteB.destroy();
      for (const sp of this.bridgeSprites) sp.destroy();
      for (const sp of this.canopySprites) sp.destroy();
      for (const sp of this.glintSprites) sp.destroy();
      this.bridgeSprites.length = 0;
      this.canopySprites.length = 0;
      this.glintSprites.length = 0;
    }
  }

  private syncDynamicWaterCorridorBounds(): void {
    const bounds = this.field.waterCorridorBounds2x();
    const minX = bounds !== null ? Math.max(0, Math.min(RENDER_W - 1, Math.floor(bounds.minX2x))) : -1;
    const maxX = bounds !== null ? Math.max(minX + 1, Math.min(RENDER_W, Math.ceil(bounds.maxX2x))) : -1;
    if (minX !== this.lastCorridorMinX || maxX !== this.lastCorridorMaxX) {
      this.applyWaterCorridorBounds(bounds);
    }
  }

  private applyWaterCorridorBounds(bounds: WaterCorridorBounds2x): void {
    // Detach sprites before destroying old corridor sub-textures (PixiJS v8 safe!)
    this.gorgeSpriteA.texture = Texture.EMPTY;
    this.gorgeSpriteB.texture = Texture.EMPTY;
    this.waterSpriteA.texture = Texture.EMPTY;
    this.waterSpriteB.texture = Texture.EMPTY;

    this.gorgeCorridorTexture?.destroy(false);
    this.gorgeCorridorTexture = null;
    this.waterCorridorTexture?.destroy(false);
    this.waterCorridorTexture = null;

    if (bounds !== null) {
      const minX = Math.max(0, Math.min(RENDER_W - 1, Math.floor(bounds.minX2x)));
      const maxX = Math.max(minX + 1, Math.min(RENDER_W, Math.ceil(bounds.maxX2x)));
      this.lastCorridorMinX = minX;
      this.lastCorridorMaxX = maxX;
      const w = maxX - minX;
      this.activeCorridorX = minX;
      this.gorgeCorridorTexture = new Texture({
        source: this.gorgeSource,
        frame: new Rectangle(minX, 0, w, WATER_BUF_H),
        label: 'terrain:L0a_DeepGorge:corridor',
      });
      this.waterCorridorTexture = new Texture({
        source: this.waterSource,
        frame: new Rectangle(minX, 0, w, WATER_BUF_H),
        label: 'terrain:L0b_Water:corridor',
      });
      this.gorgeSpriteA.texture = this.gorgeCorridorTexture;
      this.gorgeSpriteB.texture = this.gorgeCorridorTexture;
      this.waterSpriteA.texture = this.waterCorridorTexture;
      this.waterSpriteB.texture = this.waterCorridorTexture;
    } else {
      this.lastCorridorMinX = -1;
      this.lastCorridorMaxX = -1;
      this.activeCorridorX = 0;
      this.gorgeSpriteA.texture = this.gorgeTexture;
      this.gorgeSpriteB.texture = this.gorgeTexture;
      this.waterSpriteA.texture = this.waterTexture;
      this.waterSpriteB.texture = this.waterTexture;
    }
  }

  private syncGlintParent(): void {
    const attach = this.theme.waterMode === 'ocean';
    for (let i = 0; i < this.glintSprites.length; i++) {
      const sp = this.glintSprites[i]!;
      if (attach) {
        if (sp.parent !== this.waterContainer) this.waterContainer.addChild(sp);
      } else {
        sp.visible = false;
        sp.texture = Texture.EMPTY;
        if (sp.parent === this.waterContainer) this.waterContainer.removeChild(sp);
      }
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

  private bakeCanopySet(
    theme: BiomeThemeDef,
    charred: boolean,
  ): readonly [
    readonly [BakedTexHandle, BakedTexHandle],
    readonly [BakedTexHandle, BakedTexHandle],
    readonly [BakedTexHandle, BakedTexHandle],
  ] {
    return [
      [this.bakeCanopyTex(theme, 0, charred, CANOPY_SIZE_TIERS[0]!), this.bakeCanopyTex(theme, 1, charred, CANOPY_SIZE_TIERS[0]!)],
      [this.bakeCanopyTex(theme, 0, charred, CANOPY_SIZE_TIERS[1]!), this.bakeCanopyTex(theme, 1, charred, CANOPY_SIZE_TIERS[1]!)],
      [this.bakeCanopyTex(theme, 0, charred, CANOPY_SIZE_TIERS[2]!), this.bakeCanopyTex(theme, 1, charred, CANOPY_SIZE_TIERS[2]!)],
    ];
  }

  private bakeCanopyTex(theme: BiomeThemeDef, variant: 0 | 1, charred: boolean, sizeTier: CanopySizeTier): BakedTexHandle {
    const rgba = bakeCanopyStampRgba(theme, variant, charred, true, sizeTier);
    return createBufferTexture(
      rgba,
      CANOPY_TEX_SIZE,
      CANOPY_TEX_SIZE,
      `terrain:canopy_${sizeTier}_${variant}_${charred ? 'char' : 'intact'}`,
    );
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
    // Only destroy TerrainRibbon-owned textures; NEVER destroy external SpriteAtlas textures!
    if (this.canopyIntactTex) {
      for (const pair of this.canopyIntactTex) {
        pair[0].texture.destroy(true);
        pair[1].texture.destroy(true);
      }
      this.canopyIntactTex = null;
    }
    if (this.canopyCharredTex) {
      for (const pair of this.canopyCharredTex) {
        pair[0].texture.destroy(true);
        pair[1].texture.destroy(true);
      }
      this.canopyCharredTex = null;
    }
    for (const pair of this.bridgeTexByKind.values()) {
      pair.intact.texture.destroy(true);
      pair.destroyed.texture.destroy(true);
    }
    this.bridgeTexByKind.clear();
  }
}
