import type { BiomeSectorId } from '../biomes';
import { ChunkTerrainField } from './sector7Volcano';
import { smoothstep, type BiomeTerrainField, type SurfaceKind } from './types';

export const S10_DECK_MIN_X = 28;
export const S10_DECK_MAX_X = 242;
export const S10_PROW_LENGTH = 48;

/** Width of the recessed shoulders either side of the Crimson Sovereign's prow. */
export function prowInset(localY: number): number {
  return Math.round(96 * (1 - smoothstep(0, S10_PROW_LENGTH, localY)));
}

export class Sector10ApexField extends ChunkTerrainField implements BiomeTerrainField {
  constructor(sectorId: BiomeSectorId | (string & {}) = 'sec_10_apex_overlord') {
    super(sectorId);
  }

  sampleSurfaceAtWorld(x: number, worldY: number): SurfaceKind {
    const tr = this.transitionAt(worldY);
    if (tr.segmentIndex < 2 || tr.segmentIndex > 5) return 'cloud_abyss';
    const y = worldY - tr.transitionWorldY;
    const inset = tr.segmentIndex === 2 ? prowInset(y) : 0;
    return x >= S10_DECK_MIN_X + inset && x <= S10_DECK_MAX_X - inset ? 'deck' : 'cloud_abyss';
  }
}
