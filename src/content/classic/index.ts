// Fire Sharker v0.6 — Built-in 10-Stage Classic Arcade Campaign (`src/content/classic/index.ts`).
//
// Pure deterministic integer-only authored content: zero external imports, zero `Math.*`, zero DOM/PixiJS.
// Combines the 20-column landmark tilemaps (`classicTilemaps.ts`) with the hand-crafted, balanced
// 10-stage Toaplan encounter scripts (`classicStages1to5.ts` & `classicStages6to10.ts`).
import { CLASSIC_STAGES_1_TO_5 } from './classicStages1to5';
import { CLASSIC_STAGES_6_TO_10 } from './classicStages6to10';
import type { ParBuild } from '../draftSchedule';
import type { BossId, CampaignSectorId, ClassicSectorId, SectorDef, TrackId } from '../types';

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
  /** Biome sector id paired with this stage's landmark tilemap. */
  readonly biomeId: CampaignSectorId;
  /** Authentic 1990 Fire Shark YM2612+PSG stage theme (5-track cycle S1..S5, S6..S10). */
  readonly trackId: TrackId;
  /** Authentic boss arc: Stage 1 has 2 Heavy Super-Tank mini-bosses & NO end boss (`null`); Stages 2–10 each have a unique Classic boss. */
  readonly bossId: BossId | null;
}

export const CLASSIC_STAGE_META: readonly ClassicStageMeta[] = [
  { sectorId: 'classic_s1', displayName: 'AIRBASE ASSAULT', biomeId: 'classic_s1', trackId: 'bgm_classic_s1', bossId: null },
  { sectorId: 'classic_s2', displayName: 'SWAMP & HARBOR BASE', biomeId: 'classic_s2', trackId: 'bgm_classic_s2', bossId: 'boss_c2_gantry' },
  { sectorId: 'classic_s3', displayName: 'AZURE ARCHIPELAGO', biomeId: 'classic_s3', trackId: 'bgm_classic_s3', bossId: 'boss_c3_battleship' },
  { sectorId: 'classic_s4', displayName: 'CHASM & RAIL YARDS', biomeId: 'classic_s4', trackId: 'bgm_classic_s4', bossId: 'boss_c4_rail_dome' },
  { sectorId: 'classic_s5', displayName: 'OLIVE MILITARY COMPLEX', biomeId: 'classic_s5', trackId: 'bgm_classic_s5', bossId: 'boss_c5_hover_tank' },
  { sectorId: 'classic_s6', displayName: 'DUNES & TRENCH MAZE', biomeId: 'classic_s6', trackId: 'bgm_classic_s1', bossId: 'boss_c6_super_bomber' },
  { sectorId: 'classic_s7', displayName: 'METROPOLIS & CANAL', biomeId: 'classic_s7', trackId: 'bgm_classic_s2', bossId: 'boss_c7_bomber_trio' },
  { sectorId: 'classic_s8', displayName: 'REEF ARMADA', biomeId: 'classic_s8', trackId: 'bgm_classic_s3', bossId: 'boss_c8_carrier' },
  { sectorId: 'classic_s9', displayName: 'GLACIER & PIPELINES', biomeId: 'classic_s9', trackId: 'bgm_classic_s4', bossId: 'boss_c9_hovercraft_trio' },
  { sectorId: 'classic_s10', displayName: 'CITADEL STRONGHOLD', biomeId: 'classic_s10', trackId: 'bgm_classic_s5', bossId: 'boss_c10_mega_fortress' },
] as const;

/**
 * Classic C1–C10 par builds entering each stage's boss (index = stage index; IMPLEMENTATION_PLAN_V0.7 §2.4).
 *
 * - `parWeaponLevel` assumes 1 missed stage blimp + the boss blimp: `2, 3, 4, 5, 5, 6, 6, 6, 6, 6`.
 * - `parOverhaulCount` = Overhauls banked before the boss (odd-stage Refits after C1/C3/C5/C7/C9): `0, 1, 1, 2, 2, 3, 3, 4, 4, 5`.
 * - `parModuleCount` = guaranteed Modules banked before the boss (even-stage Refits after C2/C4/C6/C8; optional
 *   Zeppelin crate Modules excluded): `0, 0, 1, 1, 2, 2, 3, 3, 4, 4`.
 *   v0.9 g1: unchanged — the 8-Module cadence keeps these 4 post-stage Modules; the other 4 are the C1 / C5 / C6 / C8
 *   crates (C2's Zeppelin now drops a medal cache), still excluded here as optional.
 */
export const CLASSIC_PAR_BUILD_BY_STAGE: readonly ParBuild[] = [
  { parWeaponLevel: 2, parOverhaulCount: 0, parModuleCount: 0 },
  { parWeaponLevel: 3, parOverhaulCount: 1, parModuleCount: 0 },
  { parWeaponLevel: 4, parOverhaulCount: 1, parModuleCount: 1 },
  { parWeaponLevel: 5, parOverhaulCount: 2, parModuleCount: 1 },
  { parWeaponLevel: 5, parOverhaulCount: 2, parModuleCount: 2 },
  { parWeaponLevel: 6, parOverhaulCount: 3, parModuleCount: 2 },
  { parWeaponLevel: 6, parOverhaulCount: 3, parModuleCount: 3 },
  { parWeaponLevel: 6, parOverhaulCount: 4, parModuleCount: 3 },
  { parWeaponLevel: 6, parOverhaulCount: 4, parModuleCount: 4 },
  { parWeaponLevel: 6, parOverhaulCount: 5, parModuleCount: 4 },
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
