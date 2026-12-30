// Types for `enemyHitGeometry.mjs` (v0.8 re-freeze R2, task s2).
export interface MeasuredEnemyArt {
  readonly sprite: string;
  readonly pack: string;
  readonly layer: 'air' | 'ground';
  readonly opaqueW: number;
  readonly opaqueH: number;
  readonly minDimPx: number;
  readonly shotHitRadiusFx: number;
  readonly halfWPx: number;
  readonly halfHPx: number;
}
/** Opaque bounds (inclusive, cell pixels) and anchor of one manifest sprite. */
export interface PackFrame {
  readonly pack: string;
  readonly id: string;
  readonly ax: number;
  readonly ay: number;
  readonly layer: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}
export interface ResolvedPackArt {
  /** Frame drawn for a unit facing down. */
  readonly main: string;
  /** Every direction or bank frame of the set. */
  readonly frames: readonly string[];
}
export interface TableCheckStatus {
  readonly ok: boolean;
  readonly drift: readonly string[];
}
export const ROOT: string;
export const TABLE_PATH: string;
export const AIR_SHADOW_PX: readonly [number, number];
export const GROUND_SHADOW_PX: readonly [number, number];
export const SHOT_HIT_FACTOR_BPS: number;
export function readEnemySpriteMap(root?: string): Record<string, string>;
/** Authored `hitboxRadiusFx` per enemy defined in one content module's source text. */
export function parseEnemyHitboxRadii(src: string): Record<string, number>;
export function readEnemyHitboxRadii(root?: string): Record<string, number>;
export function shotHitRadiusFx(minDimPx: number, hitboxRadiusFx: number): number;
export function loadPackFrames(root?: string): {
  sprites: Map<string, PackFrame>;
  /** Legacy atlas id -> the frames drawn for it. */
  resolved: Map<string, ResolvedPackArt>;
};
export function measureEnemyArt(root?: string): Record<string, MeasuredEnemyArt | null>;
export function renderTable(art: Record<string, MeasuredEnemyArt | null>): string;
export function checkTableStatus(
  current: string,
  art: Record<string, MeasuredEnemyArt | null>,
): TableCheckStatus;
