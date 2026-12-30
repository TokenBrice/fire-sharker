import type { PaletteEntry } from './clean.mjs';

export interface RgbaImg {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface AssetAudit {
  width: number;
  height: number;
  opaquePixels: number;
  semiAlphaPixels: number;
  uniqueColors: number;
  colors: string[];
  forbiddenMagenta: number;
  orphans: number;
}

export const REPO_ROOT: string;
export const NB3_RAW_ROOT: string;

export function decodeImageAny(filePath: string): RgbaImg;
export function cropToAlpha(img: RgbaImg, opts?: { alphaThreshold?: number; pad?: number }): RgbaImg;
export function cropRect(img: RgbaImg, x: number, y: number, w: number, h: number): RgbaImg;
export function floodKeyBackground(img: RgbaImg, opts?: { tol?: number; seedRgb?: readonly [number, number, number] | null }): RgbaImg;
export function eliminateAllOrphans(img: RgbaImg, opts?: { maxPasses?: number; protectedMask?: ArrayLike<number | boolean> | null }): RgbaImg;
export function chromaSalientSnap(
  img: RgbaImg,
  targetW: number,
  targetH: number,
  paletteEntries: readonly PaletteEntry[],
  opts?: {
    lWeight?: number;
    chromaWeight?: number;
    saliencyChroma?: number;
    saliencyLuma?: number;
    saliencyFrac?: number;
    alphaThreshold?: number;
    alphaCoverage?: number;
    zeroOrphans?: boolean;
  },
): RgbaImg;
export function auditAsset(img: RgbaImg): AssetAudit;
export function wrapRivetedBezel(
  innerImg: RgbaImg,
  opts?: {
    theme?: 'steel' | 'brass' | 'gold' | 'aegis' | 'thrusters' | 'ordnance' | 'cap_graze' | 'utility';
    rank?: 1 | 2 | 3;
    bgHex?: string;
  },
): RgbaImg;
export function fuseTrackLBossHull(
  trackLHull: RgbaImg,
  nb3Painted: RgbaImg,
  paletteEntries: readonly PaletteEntry[],
  opts?: {
    bgTol?: number;
    bgSeedRgb?: readonly [number, number, number] | null;
    preserveBoundaryPx?: number;
    maxColors?: number;
    lWeight?: number;
    chromaWeight?: number;
  },
): AssetAudit & { img: RgbaImg; rawIoU: number };
export function extractDiffScarOverlay(
  cleanHull: RgbaImg,
  damagedNb3: RgbaImg,
  trackLMask: RgbaImg,
  paletteEntries: readonly PaletteEntry[],
  opts?: {
    diffThreshold?: number;
    minClusterNeighbors?: number;
    maxColors?: number;
    lWeight?: number;
    chromaWeight?: number;
    zeroOrphans?: boolean;
  },
): AssetAudit & { img: RgbaImg };
export function castDepthFieldShadow(
  bodyImg: RgbaImg,
  depthImg?: RgbaImg | null,
  opts?: {
    maxShadowLen?: number;
    minShadowLen?: number;
    fallbackLen?: number;
    shadowRgb?: readonly [number, number, number];
    shadowAlpha?: number;
    heightK?: number;
  },
): RgbaImg;
export function quiltSeamlessTile(srcImg: RgbaImg, targetW: number, targetH: number): RgbaImg;
export function snapSeamlessPalette(
  rawImg: RgbaImg,
  targetW: number,
  targetH: number,
  paletteEntries: readonly PaletteEntry[],
  opts?: {
    overlap?: number;
    borderTrimFrac?: number;
    lWeight?: number;
    chromaWeight?: number;
    zeroOrphans?: boolean;
  },
): AssetAudit & { img: RgbaImg };
export function recolorSpriteByRamps(img: RgbaImg, hexMap: Readonly<Record<string, string>>): RgbaImg;
export function callNanoBanana3Api(opts?: {
  prompt?: string;
  model?: string;
  background?: string;
  aspectRatio?: string;
  imageSize?: string;
  /** File paths, or in-memory images (default `image/png`). */
  referenceImages?: readonly (string | { buffer: Uint8Array; mimeType?: string })[];
  includeVisualMaps?: readonly string[];
  timeoutMs?: number;
}): Promise<{ images: { mimeType: string; buffer: Buffer }[]; rawMeta: { model: string; count: number } }>;
