// Types for the plain-JS harness modules, so tests can import them under `strict`.
export interface RgbaImage { width: number; height: number; data: Uint8Array }
export interface FrameMetrics {
  meanS: number; p90S: number; p05V: number; p95V: number; fracV60: number; colors95: number; uniqueColors: number;
  macroV: number; microV: number; ratio: number; macroChroma: number;
}
export function computeMetrics(img: RgbaImage, opts?: { block?: number; mask?: Uint8Array }): FrameMetrics;
export function checkFrame(m: FrameMetrics, tag: { type: string; bright?: boolean; industrial?: boolean }): string[];
export function frameTag(name: string): { type: string; bright?: boolean; industrial?: boolean };
