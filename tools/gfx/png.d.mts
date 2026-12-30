import type { RgbaImage } from './metrics.mjs';
export interface PngPixelCompareResult {
  equal: boolean;
  reason?: string;
  widthA?: number;
  heightA?: number;
  widthB?: number;
  heightB?: number;
  diffBytes?: number;
}
/** `strict` also verifies chunk CRCs and rejects ancillary chunks and trailing bytes. */
export function decodePng(buf: Buffer, opts?: { strict?: boolean }): RgbaImage;
export function encodePng(img: RgbaImage): Buffer;
export function readPng(path: string): RgbaImage;
/** Creates missing parent directories. */
export function writePng(path: string, img: RgbaImage): void;
export function pngPixelsEqual(bufA: Buffer, bufB: Buffer): PngPixelCompareResult;
export function manifestMatchesWithoutImageSha(diskJsonStr: string, rebuiltJsonStr: string, diskPngBuf: Buffer): { equal: boolean; reason?: string };
export function checkSpriteSheet(pack: string, diskPng: Buffer, rebuiltPng: Buffer, diskManifest: string, rebuiltManifest: string, image?: string): void;
export function resampleNearest(img: RgbaImage, outW: number, outH: number, box?: { x: number; y: number; w: number; h: number }): RgbaImage;
export function scaleNearest(img: RgbaImage, k: number): RgbaImage;
