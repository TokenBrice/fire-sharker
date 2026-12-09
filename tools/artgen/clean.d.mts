export interface PaletteEntry {
  hex: string;
  rgb: [number, number, number];
  lab: [number, number, number];
  hsv: { h: number; s: number; v: number };
}

export function hexToRgb(hex: string): [number, number, number];
export function rgbToHex(r: number, g: number, b: number): string;
export function rgbToOklab(r: number, g: number, b: number): [number, number, number];
export function oklabDistSq(a: readonly number[], b: readonly number[], lWeight?: number): number;
export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number };
export function isForbiddenMagenta(r: number, g: number, b: number): boolean;
export function buildPaletteEntries(hexList: readonly string[]): PaletteEntry[];
export function countOrphanPixels(img: { width: number; height: number; data: Uint8Array }, opts?: { wrap?: boolean }): number;
