export interface PaletteEntry {
  hex: string;
  rgb: [number, number, number];
  lab: [number, number, number];
  hsv: { h: number; s: number; v: number };
}

export interface CleanRgbaImg {
  width: number;
  height: number;
  data: Uint8Array;
}

export function hexToRgb(hex: string): [number, number, number];
export function rgbToHex(r: number, g: number, b: number): string;
export function rgbToOklab(r: number, g: number, b: number): [number, number, number];
export function oklabDistSq(a: readonly number[], b: readonly number[], lWeight?: number): number;
export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number };
export function isForbiddenMagenta(r: number, g: number, b: number): boolean;
export function loadPaletteFile(palettePath: string): Record<string, unknown>;
export function buildPaletteEntries(hexList: readonly string[]): PaletteEntry[];
export function selectPaletteColors(
  paletteObj: Record<string, unknown>,
  opts?: { subPalettes?: readonly string[] | null; includeShared?: boolean; extraColors?: readonly string[] },
): PaletteEntry[];
export function detectPixelGridScale(img: CleanRgbaImg): { scale: number; edgeRatio: number };
export function snapDownscale(
  img: CleanRgbaImg,
  targetW?: number | null,
  targetH?: number | null,
  opts?: { alphaThreshold?: number; trimBBox?: boolean; padPx?: number },
): CleanRgbaImg;
export function measureSeamError(img: CleanRgbaImg): Record<string, number>;
export function repairTileSeams(img: CleanRgbaImg, blendPx?: number): CleanRgbaImg;
export interface QuantiseOptions {
  /** Per-pixel index into `maskPalettes`. */
  materialMask?: Uint8Array | null;
  maskPalettes?: readonly (readonly PaletteEntry[] | null)[] | null;
  normalizeL?: boolean;
  lWeight?: number;
  maxColors?: number | null;
}
export function quantiseToPalette(
  img: CleanRgbaImg,
  paletteEntries: readonly PaletteEntry[],
  opts?: QuantiseOptions,
): CleanRgbaImg;
export function countOrphanPixels(img: CleanRgbaImg, opts?: { wrap?: boolean }): number;
export function removeOrphanPixels(
  img: CleanRgbaImg,
  opts?: { wrap?: boolean; passes?: number; removeStraySpecks?: boolean },
): CleanRgbaImg;
export function measureDarkEdgeFraction(img: CleanRgbaImg, darkVThreshold?: number): number;
export function applySelectiveOutline(
  img: CleanRgbaImg,
  paletteEntries: readonly PaletteEntry[],
  opts?: { outlineHex?: string; shadowThreshold?: number },
): CleanRgbaImg;
export function addHardCastShadow(
  img: CleanRgbaImg,
  opts?: { dx?: number; dy?: number; shadowHex?: string; shadowAlpha?: number; minRowRatio?: number },
): CleanRgbaImg;
export function analyzeImage(
  img: CleanRgbaImg,
  allowedPalette?: readonly PaletteEntry[] | null,
  opts?: { wrap?: boolean },
): Record<string, unknown>;
export interface CleanImageOptions extends QuantiseOptions {
  /** Required: `cleanImage` quantises to these entries. */
  paletteEntries: readonly PaletteEntry[];
  targetW?: number | null;
  targetH?: number | null;
  autoUnscale?: boolean;
  trimBBox?: boolean;
  padPx?: number;
  seamless?: boolean;
  seamBlendPx?: number;
  orphanPasses?: number;
  removeStraySpecks?: boolean;
  selectiveOutline?: boolean;
  outlineHex?: string;
  shadowThreshold?: number;
}
export function cleanImage(
  img: CleanRgbaImg,
  opts: CleanImageOptions,
): { image: CleanRgbaImg; report: Record<string, unknown> };
