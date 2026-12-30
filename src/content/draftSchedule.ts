// Fire Sharker v0.7 — Refit schedules & par builds (IMPLEMENTATION_PLAN_V0.7 §1.4–1.5, §2.4).
//
// Core Schedule B (D-085): eight post-boss bays, S1–S8. S1, S3, S5 (twice) and S7 grant five Overhauls.
// S2, S4, S6 and S8 grant Modules. Collected Zeppelin crates in S1, S4, S6 and S8 append a Module to
// that bay, for up to eight Module offers. S9 advances directly to S10, whose boss ends the run.
// Zeppelin crates remain enabled across all Threat Ranks (0–5, D-096); Threat 5 narrows Module offers
// to 2 cards and Arcade Pure converts crates to medal caches.
// Classic 10-Stage cadence: post-stage Refit after C1–C9 (odd stages Overhaul, even stages Module; C1 has no
// end boss and opens on `stageClearedCleanly`) → 9 short pauses.
// Pure integer data — zero floats, zero `Math.*`, zero raw `/`.
import { CLASSIC_SECTOR_ORDER, CORE_SECTOR_ORDER } from './campaignIds';
import { MAX_SYSTEM_MODULES } from './systemModules';
import { getThreatRankDef } from './threatRanks';
import type { CampaignSectorId, ClassicSectorId, SectorId, WeaponLevel } from './types';
import type { RefitSlotKind } from './v07SimTypes';

/** What opens a stage's post-stage Refit Bay. */
export type RefitTrigger = 'boss_defeat' | 'stage_cleared_cleanly' | 'none';

export interface RefitScheduleEntry<Id extends CampaignSectorId = CampaignSectorId> {
  readonly sectorId: Id;
  /** 0-based index within its campaign order. */
  readonly sectorIndex: number;
  /** Ordered post-boss / post-stage Refit slots (a deferred crate appends `'crate_module'` at runtime). */
  readonly postBossSlots: readonly RefitSlotKind[];
  /** A collected Zeppelin crate defers into this stage's post-boss Refit Bay (else opens on pickup). */
  readonly deferCrateToPostBoss: boolean;
  readonly refitTrigger: RefitTrigger;
  /** Stage has an end boss (Classic C1 does not). */
  readonly hasEndBoss: boolean;
  /** Stage authors an Armored Zeppelin. */
  readonly zeppelinAuthored: boolean;
  /**
   * v0.9 g1: the stage's Zeppelin drops a (missable) Module crate. `false` on a Zeppelin stage = the spawn
   * authors `guaranteedDrop: 'medal_cache'` instead (pinned by the stage content tests).
   */
  readonly zeppelinCrateModule: boolean;
}

export { CORE_SECTOR_ORDER };

/** One row per Core sector. S5 grants two Overhauls, and S9–S10 have no post-boss bay. */
const CORE_POST_BOSS_SLOTS: readonly (readonly RefitSlotKind[])[] = [
  ['overhaul'], ['module'], ['overhaul'], ['module'], ['overhaul', 'overhaul'],
  ['module'], ['overhaul'], ['module'], [], [],
];
const CORE_CRATE_MODULE_STAGES: readonly SectorId[] = [
  'sec_1_emerald_foothills', 'sec_4_scorched_dune', 'sec_6_sky_citadel', 'sec_8_tempest_trench',
];

export const CORE_REFIT_SCHEDULE: readonly RefitScheduleEntry<SectorId>[] = CORE_SECTOR_ORDER.map((sectorId, sectorIndex) => {
  const postBossSlots = CORE_POST_BOSS_SLOTS[sectorIndex]!;
  const hasBay = postBossSlots.length > 0;
  return {
    sectorId,
    sectorIndex,
    postBossSlots,
    deferCrateToPostBoss: hasBay,
    refitTrigger: hasBay ? 'boss_defeat' : 'none',
    hasEndBoss: true,
    zeppelinAuthored: true,
    zeppelinCrateModule: CORE_CRATE_MODULE_STAGES.includes(sectorId),
  };
});

/** Classic stages that author an Armored Zeppelin (C1, C2, C5, C6, C8). */
const CLASSIC_ZEPPELIN_STAGES: readonly ClassicSectorId[] = ['classic_s1', 'classic_s2', 'classic_s5', 'classic_s6', 'classic_s8'];
/**
 * v0.9 g1: Classic Zeppelins that still drop a Module crate (C1, C5, C6, C8). C2's Zeppelin drops a
 * `medal_cache` instead — the 9th Module offer removed with the smallest, most even change
 * (Modules land after C1 · C2 · C4 · C5 · C6 ×2 · C8 ×2).
 */
const CLASSIC_CRATE_MODULE_STAGES: readonly ClassicSectorId[] = ['classic_s1', 'classic_s5', 'classic_s6', 'classic_s8'];

export const CLASSIC_REFIT_SCHEDULE: readonly RefitScheduleEntry<ClassicSectorId>[] = CLASSIC_SECTOR_ORDER.map((sectorId, index) => {
  const isFinal = index === CLASSIC_SECTOR_ORDER.length - 1;
  const slots: readonly RefitSlotKind[] = isFinal ? [] : (index & 1) === 0 ? ['overhaul'] : ['module'];
  return {
    sectorId,
    sectorIndex: index,
    postBossSlots: slots,
    deferCrateToPostBoss: !isFinal,
    refitTrigger: isFinal ? 'none' : index === 0 ? 'stage_cleared_cleanly' : 'boss_defeat',
    hasEndBoss: index !== 0,
    zeppelinAuthored: CLASSIC_ZEPPELIN_STAGES.includes(sectorId),
    zeppelinCrateModule: CLASSIC_CRATE_MODULE_STAGES.includes(sectorId),
  };
});

/** Core modal ceiling (S1–S8 post-boss Refit Bays). */
export const CORE_MAX_REFIT_MODALS = 8;
/** Classic post-stage Refit pauses (C1–C9). */
export const CLASSIC_REFIT_PAUSES = 9;

export function refitScheduleFor(sectorId: CampaignSectorId): RefitScheduleEntry | null {
  for (const e of CORE_REFIT_SCHEDULE) if (e.sectorId === sectorId) return e;
  for (const e of CLASSIC_REFIT_SCHEDULE) if (e.sectorId === sectorId) return e;
  return null;
}

/* ------------------------------------------------------------------ */
/* Par builds (Drop-In / Boss Practice tick-0 injection)               */
/* ------------------------------------------------------------------ */

export interface ParBuild {
  readonly parWeaponLevel: WeaponLevel;
  readonly parOverhaulCount: number;
  readonly parModuleCount: number;
}

/**
 * Core S1–S10 par builds entering each sector (index = sectorIndex). `parModuleCount` is the Modules banked on
 * arrival under the 8-offer 10-sector cadence (post-boss on S2/S4/S6/S8 + Zeppelin crates on S1/S4/S6/S8),
 * capped at the 6 Module Bays: `0, 1, 2, 2, 4, 4, 6, 6, 6, 6`; the 7th and 8th offers (S8 post-boss + S8 crate)
 * are swaps. Overhaul counts on arrival under Schedule B are `0, 1, 1, 2, 2, 4, 4, 5, 5, 5`.
 */
export const PAR_BUILD_BY_SECTOR: readonly ParBuild[] = [
  { parWeaponLevel: 3, parOverhaulCount: 0, parModuleCount: 0 },
  { parWeaponLevel: 4, parOverhaulCount: 1, parModuleCount: 1 },
  { parWeaponLevel: 5, parOverhaulCount: 1, parModuleCount: 2 },
  { parWeaponLevel: 5, parOverhaulCount: 2, parModuleCount: 2 },
  { parWeaponLevel: 6, parOverhaulCount: 2, parModuleCount: 4 },
  { parWeaponLevel: 6, parOverhaulCount: 4, parModuleCount: 4 },
  { parWeaponLevel: 6, parOverhaulCount: 4, parModuleCount: 6 },
  { parWeaponLevel: 6, parOverhaulCount: 5, parModuleCount: 6 },
  { parWeaponLevel: 6, parOverhaulCount: 5, parModuleCount: 6 },
  { parWeaponLevel: 6, parOverhaulCount: 5, parModuleCount: 6 },
];


/**
 * Par Module count for Drop-In / Practice at `sectorIndex` (0-based). Zeppelin crates remain enabled across
 * all shipped Threat Ranks (0–5, D-096), so every rank injects the full par count (capped at 6 bays); if a
 * Threat Rank disables crates, clamp to completed even-sector post-boss offers (`sectorIndex >> 1`).
 */
export function effectiveParModuleCount(sectorIndex: number, threatRank: number): number {
  const idx = sectorIndex < 0 ? 0 : sectorIndex >= PAR_BUILD_BY_SECTOR.length ? PAR_BUILD_BY_SECTOR.length - 1 : sectorIndex;
  const raw = (PAR_BUILD_BY_SECTOR[idx] as ParBuild).parModuleCount;
  const par = raw < MAX_SYSTEM_MODULES ? raw : MAX_SYSTEM_MODULES;
  if (!getThreatRankDef(threatRank).zeppelinCratesEnabled) {
    const postBossModules = idx >> 1;
    return par < postBossModules ? par : postBossModules;
  }
  return par;
}

/** Arcade Pure boss HP multiplier (0 Overhauls, P-levels only; single source of truth in `src/sim/constants.ts`). */
export { ARCADE_PURE_BOSS_HP_BPS } from '../sim/constants';
