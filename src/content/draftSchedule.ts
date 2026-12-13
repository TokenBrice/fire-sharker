// Fire Sharker v0.7 — Refit schedules & par builds (IMPLEMENTATION_PLAN_V0.7 §1.4–1.5, §2.4).
//
// Core 10-Sector cadence: post-boss Refit after S1–S9 (odd sectors Overhaul, even sectors Module) with
// deferred Armored Zeppelin crate Modules in S1 / S4 / S6 / S8 -> 5 Overhauls, 8 Modules (4 post-boss + 4 crate;
// 6 bays + 2 late swaps), 9 short pauses; S10 has no post-boss Refit (its Zeppelin drops a medal cache and the
// S10 boss goes straight to Victory). Threat 4–5 (crates disabled) keeps post-boss Modules only (Core 4, Classic 4).
// Classic 10-Stage cadence: post-stage Refit after C1–C9 (odd stages Overhaul, even stages Module; C1 has no
// end boss and opens on `stageClearedCleanly`) → 9 short pauses.
// Pure integer data — zero floats, zero `Math.*`, zero raw `/`.
import { MAX_SYSTEM_MODULES } from './systemModules';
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

export const CORE_REFIT_SCHEDULE: readonly RefitScheduleEntry<SectorId>[] = [
  {
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    postBossSlots: ['overhaul'],
    deferCrateToPostBoss: true,
    refitTrigger: 'boss_defeat',
    hasEndBoss: true,
    zeppelinAuthored: true,
    zeppelinCrateModule: true,
  },
  {
    sectorId: 'sec_2_azure_armada',
    sectorIndex: 1,
    postBossSlots: ['module'],
    deferCrateToPostBoss: true,
    refitTrigger: 'boss_defeat',
    hasEndBoss: true,
    zeppelinAuthored: true,
    zeppelinCrateModule: false,
  },
  {
    sectorId: 'sec_3_foundry_rail',
    sectorIndex: 2,
    postBossSlots: ['overhaul'],
    deferCrateToPostBoss: true,
    refitTrigger: 'boss_defeat',
    hasEndBoss: true,
    zeppelinAuthored: true,
    zeppelinCrateModule: false,
  },
  {
    sectorId: 'sec_4_scorched_dune',
    sectorIndex: 3,
    postBossSlots: ['module'],
    deferCrateToPostBoss: true,
    refitTrigger: 'boss_defeat',
    hasEndBoss: true,
    zeppelinAuthored: true,
    zeppelinCrateModule: true,
  },
  {
    sectorId: 'sec_5_frostbound_perimeter',
    sectorIndex: 4,
    postBossSlots: ['overhaul'],
    deferCrateToPostBoss: true,
    refitTrigger: 'boss_defeat',
    hasEndBoss: true,
    zeppelinAuthored: true,
    zeppelinCrateModule: false,
  },
  {
    sectorId: 'sec_6_sky_citadel',
    sectorIndex: 5,
    postBossSlots: ['module'],
    deferCrateToPostBoss: true,
    refitTrigger: 'boss_defeat',
    hasEndBoss: true,
    zeppelinAuthored: true,
    zeppelinCrateModule: true,
  },
  {
    sectorId: 'sec_7_volcanic_caldera',
    sectorIndex: 6,
    postBossSlots: ['overhaul'],
    deferCrateToPostBoss: true,
    refitTrigger: 'boss_defeat',
    hasEndBoss: true,
    zeppelinAuthored: true,
    zeppelinCrateModule: false,
  },
  {
    sectorId: 'sec_8_tempest_trench',
    sectorIndex: 7,
    postBossSlots: ['module'],
    deferCrateToPostBoss: true,
    refitTrigger: 'boss_defeat',
    hasEndBoss: true,
    zeppelinAuthored: true,
    zeppelinCrateModule: true,
  },
  {
    sectorId: 'sec_9_iron_bastion',
    sectorIndex: 8,
    postBossSlots: ['overhaul'],
    deferCrateToPostBoss: true,
    refitTrigger: 'boss_defeat',
    hasEndBoss: true,
    zeppelinAuthored: true,
    zeppelinCrateModule: false,
  },
  {
    sectorId: 'sec_10_apex_overlord',
    sectorIndex: 9,
    postBossSlots: [],
    deferCrateToPostBoss: false,
    refitTrigger: 'none',
    hasEndBoss: true,
    zeppelinAuthored: true,
    zeppelinCrateModule: false,
  },
];

const CLASSIC_IDS: readonly ClassicSectorId[] = [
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
];

/** Classic stages that author an Armored Zeppelin (C1, C2, C5, C6, C8). */
const CLASSIC_ZEPPELIN_STAGES: readonly ClassicSectorId[] = ['classic_s1', 'classic_s2', 'classic_s5', 'classic_s6', 'classic_s8'];
/**
 * v0.9 g1: Classic Zeppelins that still drop a Module crate (C1, C5, C6, C8). C2's Zeppelin drops a
 * `medal_cache` instead — the 9th Module offer removed with the smallest, most even change
 * (Modules land after C1 · C2 · C4 · C5 · C6 ×2 · C8 ×2).
 */
const CLASSIC_CRATE_MODULE_STAGES: readonly ClassicSectorId[] = ['classic_s1', 'classic_s5', 'classic_s6', 'classic_s8'];

function classicEntry(index: number): RefitScheduleEntry<ClassicSectorId> {
  const sectorId = CLASSIC_IDS[index] as ClassicSectorId;
  const isFinal = index === 9;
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
}

export const CLASSIC_REFIT_SCHEDULE: readonly RefitScheduleEntry<ClassicSectorId>[] = [
  classicEntry(0),
  classicEntry(1),
  classicEntry(2),
  classicEntry(3),
  classicEntry(4),
  classicEntry(5),
  classicEntry(6),
  classicEntry(7),
  classicEntry(8),
  classicEntry(9),
];

/** Core modal ceiling (S1–S9 post-boss Refit Bays; S10 goes straight to Victory). */
export const CORE_MAX_REFIT_MODALS = 9;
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
 * are swaps. Overhauls arrive after odd sectors (S1/S3/S5/S7/S9): `0, 1, 1, 2, 2, 3, 3, 4, 4, 5`.
 */
export const PAR_BUILD_BY_SECTOR: readonly ParBuild[] = [
  { parWeaponLevel: 3, parOverhaulCount: 0, parModuleCount: 0 },
  { parWeaponLevel: 4, parOverhaulCount: 1, parModuleCount: 1 },
  { parWeaponLevel: 5, parOverhaulCount: 1, parModuleCount: 2 },
  { parWeaponLevel: 5, parOverhaulCount: 2, parModuleCount: 2 },
  { parWeaponLevel: 6, parOverhaulCount: 2, parModuleCount: 4 },
  { parWeaponLevel: 6, parOverhaulCount: 3, parModuleCount: 4 },
  { parWeaponLevel: 6, parOverhaulCount: 3, parModuleCount: 6 },
  { parWeaponLevel: 6, parOverhaulCount: 4, parModuleCount: 6 },
  { parWeaponLevel: 6, parOverhaulCount: 4, parModuleCount: 6 },
  { parWeaponLevel: 6, parOverhaulCount: 5, parModuleCount: 6 },
];


/** Threat rank at which Zeppelin crates stop dropping (T4–T5). */
export const CRATE_DISABLED_THREAT_RANK = 4;

/**
 * Par Module count for Drop-In / Practice at `sectorIndex` (0-based). On Threat 4–5 (no Zeppelin crates)
 * clamp to completed even-sector post-boss Module offers (`sectorIndex >> 1`: 0, 0, 1, 1, 2, 2, 3, 3, 4, 4),
 * never injecting disabled crate modules.
 */
export function effectiveParModuleCount(sectorIndex: number, threatRank: number): number {
  const idx = sectorIndex < 0 ? 0 : sectorIndex >= PAR_BUILD_BY_SECTOR.length ? PAR_BUILD_BY_SECTOR.length - 1 : sectorIndex;
  const raw = (PAR_BUILD_BY_SECTOR[idx] as ParBuild).parModuleCount;
  const par = raw < MAX_SYSTEM_MODULES ? raw : MAX_SYSTEM_MODULES;
  if (threatRank >= CRATE_DISABLED_THREAT_RANK) {
    const postBossModules = idx >> 1;
    return par < postBossModules ? par : postBossModules;
  }
  return par;
}

/** Arcade Pure boss HP multiplier (0 Overhauls, P-levels only). */
export const ARCADE_PURE_BOSS_HP_BPS = 8_500;
