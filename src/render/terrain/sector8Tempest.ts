import type { BiomeSectorId } from '../biomes';
import { ChunkTerrainField } from './sector7Volcano';
import type { BiomeTerrainField, SurfaceKind } from './types';

export const S8_RIG_START = 24;
export const S8_RIG_END = 960;
export const S8_RIG_MIN_X = 16;
export const S8_RIG_MAX_X = 70;

/** Twin breakwaters. Each transit immediately ends the preceding rig, even on short runs. */
export class Sector8TempestField extends ChunkTerrainField implements BiomeTerrainField {
  override readonly supportedBridgeKinds = ['sea_causeway'] as const;

  constructor(sectorId: BiomeSectorId | (string & {}) = 'sec_8_tempest_trench') {
    super(sectorId);
  }

  sampleSurfaceAtWorld(x: number, worldY: number): SurfaceKind {
    const flank = Math.min(x, 270 - x);
    if (flank < S8_RIG_MIN_X || flank > S8_RIG_MAX_X) return 'water';
    const tr = this.transitionAt(worldY);
    const y = worldY - tr.transitionWorldY;
    return tr.segmentIndex % 2 === 0 && y >= S8_RIG_START && y <= S8_RIG_END ? 'deck' : 'water';
  }
}
