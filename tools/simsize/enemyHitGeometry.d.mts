// Types for `enemyHitGeometry.mjs` (v0.8 re-freeze R1, task s1).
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
export interface PinnedArtSnapshot {
  readonly pinned: {
    readonly sprite: string;
    readonly minDimFx: number;
    readonly shotHitRadiusFx: number;
    readonly visHalfWFx: number;
    readonly visHalfHFx: number;
  } | null;
  readonly art: {
    readonly sprite: string;
    readonly opaqueW: number;
    readonly opaqueH: number;
    readonly minDimPx: number;
    readonly shotHitRadiusFx: number;
    readonly halfWPx: number;
    readonly halfHPx: number;
  };
}
export interface TableCheckStatus {
  readonly ok: boolean;
  readonly pinnedRows: readonly string[];
  readonly drift: readonly string[];
}
export const ROOT: string;
export const TABLE_PATH: string;
export const AIR_SHADOW_PX: readonly [number, number];
export const GROUND_SHADOW_PX: readonly [number, number];
export const SHOT_HIT_FACTOR_BPS: number;
export const R1_PINNED_ART_SNAPSHOTS: Readonly<Record<string, PinnedArtSnapshot>>;
export function readEnemySpriteMap(root?: string): Record<string, string>;
export function readEnemyHitboxRadii(root?: string): Record<string, number>;
export function shotHitRadiusFx(minDimPx: number, hitboxRadiusFx: number): number;
export function measureEnemyArt(root?: string): Record<string, MeasuredEnemyArt | null>;
export function renderTable(art: Record<string, MeasuredEnemyArt | null>): string;
export function checkTableStatus(
  current: string,
  art: Record<string, MeasuredEnemyArt | null>,
  snapshots?: Readonly<Record<string, PinnedArtSnapshot>>,
): TableCheckStatus;
