import type { V8MappingManifest } from '../../src/render/sprites/v8Packs';

export const CORE_PACKS: readonly string[];
export const SECTOR_BOSS_PACK: Readonly<Record<string, string>>;
export const SHUTTER_POSE_SPRITES: Readonly<Record<string, readonly string[]>>;

export interface LoadedManifestEntry {
  readonly dir: string;
  readonly manifest: V8MappingManifest & {
    readonly version: 1;
    readonly image: string;
  };
}

export interface StagePackMapResult {
  readonly raw: {
    readonly note?: string;
    readonly packs: readonly string[];
    readonly corePacks?: readonly string[];
    readonly stagePacks?: Readonly<Record<string, readonly string[]>>;
  };
  readonly corePacks: string[];
  readonly stagePacks: Record<string, string[]>;
  readonly formatted: string;
}

export function readEnemySpriteMap(): Record<string, string>;
export function readEnemySplitTurretMap(): Record<string, string>;
export function readV8UnitRigSpriteTargets(): Record<string, string[]>;
export function readEnemyHuskMap(): Record<string, string>;
export function readLandmarkPacksBySector(): Record<string, string>;
export function loadAllManifests(packList: readonly string[]): LoadedManifestEntry[];
export function collectSectorEnemyIds(
  sectorDef: unknown,
  bosses: Readonly<Record<string, unknown>>,
): Set<string>;
export function formatPacksJson(
  raw: { readonly packs: readonly string[] },
  corePacks: readonly string[],
  stagePacks: Readonly<Record<string, readonly string[]>>,
): string;
export function computeStagePackMap(registryOverride?: unknown): Promise<StagePackMapResult>;
