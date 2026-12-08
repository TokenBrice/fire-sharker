import type { RgbaImage } from './metrics.mjs';
export function decodePng(buf: Buffer): RgbaImage;
export function encodePng(img: RgbaImage): Buffer;
export function resampleNearest(img: RgbaImage, outW: number, outH: number, box?: { x: number; y: number; w: number; h: number }): RgbaImage;
