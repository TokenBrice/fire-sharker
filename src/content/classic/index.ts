// Fire Sharker v0.6 — Built-in 10-Stage Classic Arcade Campaign (`src/content/classic/index.ts`).
//
// Pure deterministic integer-only authored content: zero external imports, zero `Math.*`, zero DOM/PixiJS.
// Combines the 20-column landmark tilemaps (`classicTilemaps.ts`) with the hand-crafted, balanced
// 10-stage Toaplan encounter scripts (`classicStages1to5.ts` & `classicStages6to10.ts`).
import { CLASSIC_SECTOR_ORDER } from '../campaignIds';
import { CLASSIC_STAGES_1_TO_5 } from './classicStages1to5';
import { CLASSIC_STAGES_6_TO_10 } from './classicStages6to10';
import type { ParBuild } from '../draftSchedule';
import type { BossId, CampaignSectorId, ClassicSectorId, SectorDef, TrackId } from '../types';

export { CLASSIC_SECTOR_ORDER };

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

export const CLASSIC_STAGE_META: readonly ClassicStageMeta[] = CLASSIC_SECTOR_ORDER.map((sectorId) => {
  const { displayName, tilemap, trackId, bossId } = CLASSIC_SECTORS[sectorId];
  if (displayName === undefined || tilemap === undefined) throw new Error(`Missing Classic stage metadata for ${sectorId}`);
  return { sectorId, displayName, biomeId: tilemap.biomeId, trackId, bossId };
});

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

export { classicTileAtScroll, isClassicSolidLandTile, isClassicWaterTile } from './classicTilemaps';
