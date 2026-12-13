import type { BiomeSectorId } from '../biomes';
import { ChunkTerrainField } from './sector7Volcano';
import type { BiomeTerrainField, SurfaceKind } from './types';

export const S9_RAIL_TRACK_CENTERS = [68, 135, 202] as const;
export const S9_RAIL_HALF_WIDTH = 8;
export const S9_MOAT_LEFT_MAX_X = 34;
export const S9_MOAT_RIGHT_MIN_X = 236;

/** The same three rail beds cross every plaza, right through the last redoubt. */
export class Sector9BastionField extends ChunkTerrainField implements BiomeTerrainField {
  constructor(sectorId: BiomeSectorId | (string & {}) = 'sec_9_iron_bastion') {
    super(sectorId);
  }

  sampleSurfaceAtWorld(x: number, _worldY: number): SurfaceKind {
    if (x <= S9_MOAT_LEFT_MAX_X || x >= S9_MOAT_RIGHT_MIN_X) return 'water';
    for (const center of S9_RAIL_TRACK_CENTERS) {
      if (Math.abs(x - center) <= S9_RAIL_HALF_WIDTH) return 'rail';
    }
    return 'deck';
  }
}
