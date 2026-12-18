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
export function decodePng(buf: Buffer): RgbaImage;
export function encodePng(img: RgbaImage): Buffer;
export function pngPixelsEqual(bufA: Buffer, bufB: Buffer): PngPixelCompareResult;
export function manifestMatchesWithoutImageSha(diskJsonStr: string, rebuiltJsonStr: string, diskPngBuf: Buffer): { equal: boolean; reason?: string };
export function checkSpriteSheet(pack: string, diskPng: Buffer, rebuiltPng: Buffer, diskManifest: string, rebuiltManifest: string): void;
export function resampleNearest(img: RgbaImage, outW: number, outH: number, box?: { x: number; y: number; w: number; h: number }): RgbaImage;
