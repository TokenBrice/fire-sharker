// Fire Sharker v0.6 — Built-in 10-Stage Classic Arcade Campaign (`src/content/classic/index.ts`).
//
// Pure deterministic integer-only authored content: zero external imports, zero `Math.*`, zero DOM/PixiJS.
// Combines the 20-column landmark tilemaps (`classicTilemaps.ts`) with the hand-crafted, balanced
// 10-stage Toaplan encounter scripts (`classicStages1to5.ts` & `classicStages6to10.ts`).
import { CLASSIC_STAGES_1_TO_5 } from './classicStages1to5';
import { CLASSIC_STAGES_6_TO_10 } from './classicStages6to10';
import type { BossId, ClassicSectorId, SectorDef, SectorId, TrackId } from '../types';

export const CLASSIC_SECTOR_ORDER: readonly ClassicSectorId[] = [
  'classic_s1',
  'classic_s2',
  'classic_s3',
  'classic_s4',
  'classic_s5',
  'classic_s6',
  'classic_s7',
  'classic_s8',
  'classic_s9',
  'classic_s10',
] as const;

export const CLASSIC_SECTORS: Readonly<Record<ClassicSectorId, SectorDef<ClassicSectorId>>> = {
  ...CLASSIC_STAGES_1_TO_5,
  ...CLASSIC_STAGES_6_TO_10,
} as const;

export interface ClassicStageMeta {
  readonly sectorId: ClassicSectorId;
  /** HUD / banner stage name. */
  readonly displayName: string;
  /** Core biome palette + terrain theme paired with this stage's landmark tilemap. */
  readonly biomeId: SectorId;
  readonly trackId: TrackId;
  /** Monotonic rematch arc across 6 bosses, closing with Sky Fortress Otakebi. */
  readonly bossId: BossId;
}

export const CLASSIC_STAGE_META: readonly ClassicStageMeta[] = [
  { sectorId: 'classic_s1', displayName: 'COASTAL AIRFIELD', biomeId: 'sec_1_emerald_foothills', trackId: 'bgm_sector1', bossId: 'boss_s1_colossus' },
  { sectorId: 'classic_s2', displayName: 'SCORCHED CANYON', biomeId: 'sec_4_scorched_dune', trackId: 'bgm_sector4', bossId: 'boss_s1_colossus' },
  { sectorId: 'classic_s3', displayName: 'AZURE ARMADA', biomeId: 'sec_2_azure_armada', trackId: 'bgm_sector2', bossId: 'boss_s2_dreadnought' },
  { sectorId: 'classic_s4', displayName: 'ARMORED HIGHWAY', biomeId: 'sec_3_foundry_rail', trackId: 'bgm_sector3', bossId: 'boss_s3_rail_fortress' },
  { sectorId: 'classic_s5', displayName: 'JUNGLE RIVERFRONT', biomeId: 'sec_1_emerald_foothills', trackId: 'bgm_sector1', bossId: 'boss_s2_dreadnought' },
  { sectorId: 'classic_s6', displayName: 'IRON HARBOR', biomeId: 'sec_2_azure_armada', trackId: 'bgm_sector2', bossId: 'boss_s3_rail_fortress' },
  { sectorId: 'classic_s7', displayName: 'FROZEN AIRBASE', biomeId: 'sec_5_frostbound_perimeter', trackId: 'bgm_sector5', bossId: 'boss_s4_twin_leviathan' },
  { sectorId: 'classic_s8', displayName: 'FOUNDRY CITADEL', biomeId: 'sec_3_foundry_rail', trackId: 'bgm_sector3', bossId: 'boss_s4_twin_leviathan' },
  { sectorId: 'classic_s9', displayName: 'DREADNOUGHT FLEET', biomeId: 'sec_2_azure_armada', trackId: 'bgm_sector2', bossId: 'boss_s5_cryo_carrier' },
  { sectorId: 'classic_s10', displayName: 'SKY FORTRESS', biomeId: 'sec_6_sky_citadel', trackId: 'bgm_sector6', bossId: 'boss_s6_otakebi' },
] as const;

export { CLASSIC_STAGES_1_TO_5 } from './classicStages1to5';
export { CLASSIC_STAGES_6_TO_10 } from './classicStages6to10';
export {
  CLASSIC_LANDMARK_CORRIDORS,
  CLASSIC_STAGE_ROWS,
  CLASSIC_TILEMAPS,
  CLASSIC_TILEMAP_BIOME_IDS,
  CLASSIC_TILEMAP_COLS,
  CLASSIC_TILEMAP_ROW_HEIGHT_PX,
  classicColCenterBps,
  classicRowToScrollPx,
  classicTileAtScroll,
  isClassicSolidLandTile,
  isClassicWaterTile,
} from './classicTilemaps';
