import { biomeForSector, type BiomeSectorId } from '../biomes';
import type { BiomeTerrainField, SectorTilemapDef } from './types';
import { Sector1TerrainField } from './baseTerrainField';
import { AuthoredTileTerrainField } from './authoredTileField';
import { StageTileField } from './stageTiles/stageTileField';
import { CoreStageTileField } from './stageTiles/coreStageTileField'; // b1
import { coreStageTilesApply, peekStageTileData, stageTilesApply, type StageTileData } from './stageTiles/registry'; // b1
import { Sector2OceanField } from './sector2Ocean';
import { Sector3FoundryField } from './sector3Foundry';
import { Sector4DuneField } from './sector4Dune';
import { Sector5ArcticField } from './sector5Arctic';
import { Sector6SkyField } from './sector6Sky';
import { Sector7VolcanoField } from './sector7Volcano';
import { Sector8TempestField } from './sector8Tempest';
import { Sector9BastionField } from './sector9Bastion';
import { Sector10ApexField } from './sector10Apex';

export { AuthoredTileTerrainField };

// ─────────────────────────────────────────────────────────────────────────────
// Sector Terrain Field Registry / Factory (WT1B)
// ─────────────────────────────────────────────────────────────────────────────

export type TerrainFieldFactory = (sectorId: BiomeSectorId | (string & {})) => BiomeTerrainField;

const BUILTIN_TERRAIN_FIELD_FACTORIES: ReadonlyMap<string, TerrainFieldFactory> = new Map<string, TerrainFieldFactory>([
  ['sec_1_emerald_foothills', (sectorId) => new Sector1TerrainField(sectorId)],
  ['sec_2_azure_armada', (sectorId) => new Sector2OceanField(sectorId)],
  ['sec_3_foundry_rail', (sectorId) => new Sector3FoundryField(sectorId)],
  ['sec_4_scorched_dune', (sectorId) => new Sector4DuneField(sectorId)],
  ['sec_5_frostbound_perimeter', (sectorId) => new Sector5ArcticField(sectorId)],
  ['sec_5_frostbound', (sectorId) => new Sector5ArcticField(sectorId)],
  ['sec_6_sky_citadel', (sectorId) => new Sector6SkyField(sectorId)],
  ['sec_7_volcanic_caldera', (sectorId) => new Sector7VolcanoField(sectorId)],
  ['sec_8_tempest_trench', (sectorId) => new Sector8TempestField(sectorId)],
  ['sec_9_iron_bastion', (sectorId) => new Sector9BastionField(sectorId)],
  ['sec_10_apex_overlord', (sectorId) => new Sector10ApexField(sectorId)],
]);

const TERRAIN_FIELD_FACTORIES = new Map<string, TerrainFieldFactory>(BUILTIN_TERRAIN_FIELD_FACTORIES);

/** Register a dedicated `BiomeTerrainField` implementation for a campaign sector (S2–S6 in W3B/W4B). */
export function registerTerrainFieldFactory(
  sectorId: BiomeSectorId | (string & {}),
  factory: TerrainFieldFactory,
): void {
  TERRAIN_FIELD_FACTORIES.set(sectorId, factory);
}

/** Remove a custom terrain field factory override (restoring built-in S1–S4 factories if registered). */
export function unregisterTerrainFieldFactory(sectorId: BiomeSectorId | (string & {})): void {
  const builtin = BUILTIN_TERRAIN_FIELD_FACTORIES.get(sectorId);
  if (builtin) {
    TERRAIN_FIELD_FACTORIES.set(sectorId, builtin);
  } else {
    TERRAIN_FIELD_FACTORIES.delete(sectorId);
  }
}

/** Instantiate the active `BiomeTerrainField` for any campaign sector (defaults to `Sector1TerrainField`). */
export function getTerrainFieldForSector(
  sectorId: BiomeSectorId | (string & {}),
  tilemap?: SectorTilemapDef,
  explicitTileData?: StageTileData | null,
): BiomeTerrainField {
  if (tilemap !== undefined) {
    // v0.8 stage tile kits: a registered stage's own map drawn from its committed tileset, once
    // its kit is decoded (`stageTileKitPending`, awaited by `prepareSector`).
    const tileData = stageTilesApply(sectorId, tilemap)
      ? explicitTileData !== undefined
        ? explicitTileData?.sectorId === sectorId
          ? explicitTileData
          : null
        : peekStageTileData(sectorId)
      : null;
    if (tileData) return new StageTileField(sectorId, tilemap, tileData, biomeForSector(sectorId));
    return new AuthoredTileTerrainField(sectorId, tilemap, biomeForSector(sectorId));
  }
  const factory = TERRAIN_FIELD_FACTORIES.get(sectorId);
  const inner = factory ? factory(sectorId) : new Sector1TerrainField(sectorId);
  // b1: Core stage tile kit: wrap the analytic field when its Core chunk-map kit is decoded.
  const coreData = coreStageTilesApply(sectorId)
    ? explicitTileData !== undefined
      ? explicitTileData?.sectorId === sectorId
        ? explicitTileData
        : null
      : peekStageTileData(sectorId)
    : null;
  if (coreData?.core) return new CoreStageTileField(inner, coreData);
  // end b1
  return inner;
}

/**
 * Create the active `BiomeTerrainField` for a sector: returns an `AuthoredTileTerrainField`
 * whenever an authored/imported 20-column `tilemap` is supplied, and falls back cleanly to
 * the procedural S1–S6 sector terrain field otherwise.
 */
export function createTerrainFieldForSector(
  sectorId: BiomeSectorId | (string & {}),
  tilemap?: SectorTilemapDef,
  explicitTileData?: StageTileData | null,
): BiomeTerrainField {
  return getTerrainFieldForSector(sectorId, tilemap, explicitTileData);
}
