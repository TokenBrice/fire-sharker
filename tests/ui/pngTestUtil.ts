import { readFileSync } from 'node:fs';
import { decodePng as decodePngBuffer } from '../../tools/gfx/png.mjs';

/** Decode a committed PNG file to RGBA8. */
export const decodePng = (filePath: string) => decodePngBuffer(readFileSync(filePath));

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** The palette law's reserved missing-texture hue band. */
export function isForbiddenMagenta(r: number, g: number, b: number): boolean {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  const s = max === 0 ? 0 : d / max;
  return h >= 280 && h <= 340 && s > 0.55 && max > 0.55;
}
