// Types for the plain-JS harness modules, so tests can import them under `strict`.
export interface RgbaImage { width: number; height: number; data: Uint8Array }
export interface FrameMetrics {
  meanS: number; p90S: number; p05V: number; p95V: number; fracV60: number; colors95: number; uniqueColors: number;
  macroV: number; microV: number; ratio: number; macroChroma: number;
}
export interface FrameTag { type: 'mixed-land' | 'open-sea' | 'skip'; bright?: boolean; industrial?: boolean }
export interface CombatDiagnostics {
  changedFraction: number;
  meanAbsDeltaV: number | null;
  clearBlocks: number;
  background: { macroV: number; microV: number } | null;
}
export interface MetricRow {
  name: string;
  kind: 'ours' | 'ref';
  scope: 'composite' | 'terrain' | 'reference';
  metrics: FrameMetrics;
  /** Composite rows of a paired measurement only. */
  combat?: CombatDiagnostics;
}
export interface SummaryRow { name: string; kind: 'mean'; metrics: FrameMetrics }
export const LOGICAL_W: 270;
export const LOGICAL_H: 360;
export const METRIC_HEADERS: string[];
export function computeMetrics(img: RgbaImage, opts?: { block?: number; mask?: Uint8Array }): FrameMetrics;
export function checkFrame(m: FrameMetrics, tag: { type: string; bright?: boolean; industrial?: boolean }, lit?: boolean): string[];
export function frameTag(name: string): FrameTag;
export function loadPlayfield(path: string, kind: 'ours' | 'ref'): RgbaImage;
/** Problems that make `files` unfit for `--assert`, from the capture manifests next to them. */
export function manifestProblems(files: readonly string[], dirs: readonly string[], selects: (name: string) => boolean): string[];
export function measureFiles(files: readonly string[], kind: 'ours' | 'ref', paired?: boolean): MetricRow[];
export function metricCells(m: FrameMetrics): string[];
export function summaryRows(rows: readonly { name: string; kind: string; metrics: FrameMetrics }[]): SummaryRow[];
export function toMarkdown(rows: readonly { name: string; metrics: FrameMetrics }[]): string;
