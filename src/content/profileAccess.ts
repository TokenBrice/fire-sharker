// Fire Sharker v0.7 — Derived Profile Access Rules (IMPLEMENTATION_PLAN_V0.7.md §1, §2.4, §3.3, Phase 2B).
//
// Pure read-only derivations over `ProfileSaveV4` (SSoT: `saveTypes.ts` + `platform/storageV4.ts`).
// The Flight Deck, Boss Practice and Drop-In launch paths read these rules instead of re-deriving
// unlocks from raw id lists:
//   - Boss Practice roster   ← `reachedBossIds`, exactly `unlockRules.applyMilestoneUnlocks` (every
//                               `storageV4` write path unions `clearedBossIds` into `reachedBossIds`,
//                               so a Campaign clear is always reachable too).
//   - Drop-In Acts           ← `clearedBossIds` (Campaign-only clears): S2 → Act II, S4 → Act III,
//                               S6 → Act IV, S8 → Act V.
//   - Threat Rank selection  ← `clearedBossIds ∋ boss_s10_crimson_sovereign` (or an explicit
//                               persisted `legacyThreatUnlocked: true` flag from a pre-expansion
//                               legacy save that cleared `boss_s6_otakebi`): ONE gate that unlocks
//                               every rank 0..5 at once. Per-plane clears are badge telemetry, never a gate.
//   - 36-badge Threat grid   ← `maxThreatClearedByPlane` (6 planes × ranks 0..5).
//   - "My Last Build"        ← `practiceSnapshots[weaponId]`.
//
// `maxThreatClearedByPlane` keeps `storageV4.ts` semantics: an integer clamped to `0..5` whose fresh
// default (`createDefaultThreatByPlane`) is `0` — there is NO `-1` / `null` "never cleared" sentinel.
// `storageV4` only bumps the table when a full-campaign boss (`boss_s10_crimson_sovereign` /
// `boss_c10_mega_fortress`) is cleared and guards its legacy grandfather on `legacyThreatUnlocked`,
// so the grid also needs a campaign clear on record. clearedCampaignPlanes distinguishes
// a Threat 0 clear from a plane that has never cleared a campaign.
//
// Pure deterministic TypeScript: zero `Math.*`, zero float literals, zero raw `/`, zero DOM/PixiJS,
// zero imports of retired V1–V3 modules.
import { MAX_THREAT_RANK_V4, type PracticeBuildSnapshot, type ProfileSaveV4 } from './saveTypes';
import type { BossId, CampaignSectorId, SectorId, WeaponId } from './types';
import { WEAPON_PLANE_ORDER } from './weaponPlanes';

/* ------------------------------------------------------------------ */
/* Profile surface                                                     */
/* ------------------------------------------------------------------ */

/** Profile fields the access rules read (a full `ProfileSaveV4` is always assignable). */
export type ProfileAccessProfile = Readonly<
  Pick<ProfileSaveV4, 'reachedBossIds' | 'clearedBossIds' | 'maxThreatClearedByPlane' | 'practiceSnapshots' | 'legacyThreatUnlocked' | 'clearedCampaignPlanes'>
> & {
  readonly lastP1Weapon?: WeaponId;
};

/* ------------------------------------------------------------------ */
/* Boss → sector canon                                                 */
/* ------------------------------------------------------------------ */

/** The 10 Core bosses in canonical Sector order. */
export const CORE_BOSS_ORDER = [
  'boss_s1_colossus',
  'boss_s2_dreadnought',
  'boss_s3_rail_fortress',
  'boss_s4_twin_leviathan',
  'boss_s5_cryo_carrier',
  'boss_s6_otakebi',
  'boss_s7_magma_behemoth',
  'boss_s8_storm_kraken',
  'boss_s9_aegis_monolith',
  'boss_s10_crimson_sovereign',
] as const;
export type CoreBossId = (typeof CORE_BOSS_ORDER)[number];

/** The 9 unique Classic bosses in canonical Stage order (Classic Stage 1 has no end boss). */
export const CLASSIC_BOSS_ORDER = [
  'boss_c2_gantry',
  'boss_c3_battleship',
  'boss_c4_rail_dome',
  'boss_c5_hover_tank',
  'boss_c6_super_bomber',
  'boss_c7_bomber_trio',
  'boss_c8_carrier',
  'boss_c9_hovercraft_trio',
  'boss_c10_mega_fortress',
] as const;
export type ClassicBossId = (typeof CLASSIC_BOSS_ORDER)[number];

/** Every practice-able boss: Core first, then Classic, each in canonical order. */
export const ALL_BOSS_ORDER: readonly BossId[] = [...CORE_BOSS_ORDER, ...CLASSIC_BOSS_ORDER];

/**
 * Canonical home Sector of each Core boss. Boss Practice resolves `bossHpMultBps` for a boss from
 * THIS Sector (plan §2.4), regardless of the Campaign the practice sortie was launched from.
 */
export const BOSS_TO_CORE_SECTOR: Readonly<Record<CoreBossId, SectorId>> = {
  boss_s1_colossus: 'sec_1_emerald_foothills',
  boss_s2_dreadnought: 'sec_2_azure_armada',
  boss_s3_rail_fortress: 'sec_3_foundry_rail',
  boss_s4_twin_leviathan: 'sec_4_scorched_dune',
  boss_s5_cryo_carrier: 'sec_5_frostbound_perimeter',
  boss_s6_otakebi: 'sec_6_sky_citadel',
  boss_s7_magma_behemoth: 'sec_7_volcanic_caldera',
  boss_s8_storm_kraken: 'sec_8_tempest_trench',
  boss_s9_aegis_monolith: 'sec_9_iron_bastion',
  boss_s10_crimson_sovereign: 'sec_10_apex_overlord',
};

/** Home stage of every boss in the game: the 10 Core bosses (above) + the 9 Classic bosses (`classic_s2..classic_s10`). */
export const BOSS_TO_CAMPAIGN_SECTOR: Readonly<Record<BossId, CampaignSectorId>> = {
  ...BOSS_TO_CORE_SECTOR,
  boss_c2_gantry: 'classic_s2',
  boss_c3_battleship: 'classic_s3',
  boss_c4_rail_dome: 'classic_s4',
  boss_c5_hover_tank: 'classic_s5',
  boss_c6_super_bomber: 'classic_s6',
  boss_c7_bomber_trio: 'classic_s7',
  boss_c8_carrier: 'classic_s8',
  boss_c9_hovercraft_trio: 'classic_s9',
  boss_c10_mega_fortress: 'classic_s10',
};

/* ------------------------------------------------------------------ */
/* Boss Practice (derived from `reachedBossIds`)                       */
/* ------------------------------------------------------------------ */

/** True iff `bossId` has been reached (Campaign OR Drop-In) — `profile.reachedBossIds` membership only. */
export function isBossPracticeUnlocked(profile: ProfileAccessProfile, bossId: BossId): boolean {
  return profile.reachedBossIds.includes(bossId);
}

/** Reached bosses in canonical order (`CORE_BOSS_ORDER`, then `CLASSIC_BOSS_ORDER`), deduplicated. */
export function getUnlockedBossPracticeIds(profile: ProfileAccessProfile): readonly BossId[] {
  const unlocked: BossId[] = [];
  for (const bossId of ALL_BOSS_ORDER) {
    if (profile.reachedBossIds.includes(bossId)) unlocked.push(bossId);
  }
  return unlocked;
}

/* ------------------------------------------------------------------ */
/* Drop-In Acts (derived from `clearedBossIds`)                        */
/* ------------------------------------------------------------------ */

export type DropInActNumber = 1 | 2 | 3 | 4 | 5;

export interface DropInActDef {
  readonly act: DropInActNumber;
  /** Core Sector the Drop-In sortie starts from. */
  readonly sectorId: SectorId;
  /** 0-based Core sector index of `sectorId`. */
  readonly sectorIndex: 0 | 2 | 4 | 6 | 8;
  /** Campaign boss whose clear unlocks the act (`null` = always unlocked). */
  readonly requiresBossId: CoreBossId | null;
}

/** The five Drop-In Acts in act order (S2 -> Act II, S4 -> Act III, S6 -> Act IV, S8 -> Act V). */
export const DROP_IN_ACTS: readonly DropInActDef[] = [
  { act: 1, sectorId: 'sec_1_emerald_foothills', sectorIndex: 0, requiresBossId: null },
  { act: 2, sectorId: 'sec_3_foundry_rail', sectorIndex: 2, requiresBossId: 'boss_s2_dreadnought' },
  { act: 3, sectorId: 'sec_5_frostbound_perimeter', sectorIndex: 4, requiresBossId: 'boss_s4_twin_leviathan' },
  { act: 4, sectorId: 'sec_7_volcanic_caldera', sectorIndex: 6, requiresBossId: 'boss_s6_otakebi' },
  { act: 5, sectorId: 'sec_9_iron_bastion', sectorIndex: 8, requiresBossId: 'boss_s8_storm_kraken' },
];

/** True iff the Act's prerequisite boss is in `clearedBossIds` (Act I has none). */
export function isDropInActUnlocked(profile: ProfileAccessProfile, act: DropInActNumber): boolean {
  for (const def of DROP_IN_ACTS) {
    if (def.act !== act) continue;
    return def.requiresBossId === null || profile.clearedBossIds.includes(def.requiresBossId);
  }
  return false;
}

/** Unlocked Drop-In Acts in act order. Act I is always present. */
export function getUnlockedDropInActs(profile: ProfileAccessProfile): readonly DropInActDef[] {
  return DROP_IN_ACTS.filter((def) => isDropInActUnlocked(profile, def.act));
}

/* ------------------------------------------------------------------ */
/* Threat Rank selection (derived from `clearedBossIds`)               */
/* ------------------------------------------------------------------ */

/** Clearing Core S10 is the canonical Threat Rank gate; legacy pre-expansion saves that cleared S6 are grandfathered via `legacyThreatUnlocked`. */
export const THREAT_RANK_UNLOCK_BOSS_ID: CoreBossId = 'boss_s10_crimson_sovereign';
export const LEGACY_THREAT_RANK_UNLOCK_BOSS_ID: CoreBossId = 'boss_s6_otakebi';

/** True iff Core S10 has been cleared, OR a migrated legacy save holds `legacyThreatUnlocked` with S6 cleared. */
export function isThreatRankSelectionUnlocked(profile: ProfileAccessProfile): boolean {
  return (
    profile.clearedBossIds.includes(THREAT_RANK_UNLOCK_BOSS_ID) ||
    (profile.legacyThreatUnlocked === true && profile.clearedBossIds.includes(LEGACY_THREAT_RANK_UNLOCK_BOSS_ID))
  );
}

/**
 * Highest Threat Rank the Flight Deck may select: `0` before the first Core clear, every rank
 * `0..5` after it. Per-plane clears never raise or lower this ceiling.
 */
export function getMaxSelectableThreatRank(profile: ProfileAccessProfile): 0 | typeof MAX_THREAT_RANK_V4 {
  return isThreatRankSelectionUnlocked(profile) ? MAX_THREAT_RANK_V4 : 0;
}

/* ------------------------------------------------------------------ */
/* 36-badge Threat grid (derived from `clearedBossIds` + `maxThreatClearedByPlane`) */
/* ------------------------------------------------------------------ */

/** Full-campaign bosses whose clear records a per-plane Threat clear (`storageV4` settlement). */
export const CAMPAIGN_FINAL_BOSS_ORDER: readonly BossId[] = [
  'boss_s10_crimson_sovereign',
  'boss_c10_mega_fortress',
];

/** `cleared[plane][rank]` — one 6-cell row (Threat Ranks 0..5) per plane, in `WEAPON_PLANE_ORDER`. */
export type ThreatBadgeRows = Readonly<Record<WeaponId, readonly boolean[]>>;

export interface ThreatBadgeGrid {
  /** The 6 × 6 badge matrix. */
  readonly cleared: ThreatBadgeRows;
  /**
   * Highest Threat rank cleared per plane — clamped to `0..5` (defaulting missing/invalid entries to `0`).
   * `0` is the storage floor (`createDefaultThreatByPlane`), NOT a distinct "never cleared" state; read
   * `cleared` to know whether any badge is on record.
   */
  readonly highestRankByPlane: Readonly<Record<WeaponId, number>>;
  /** Lit cells across all 6 planes, `0..36`. */
  readonly totalCleared: number;
}

function clampThreatRank(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  if (raw <= 0) return 0;
  if (raw >= MAX_THREAT_RANK_V4) return MAX_THREAT_RANK_V4;
  return raw | 0;
}

function perPlane<T>(build: (weaponId: WeaponId) => T): Readonly<Record<WeaponId, T>> {
  const out = {} as Record<WeaponId, T>;
  for (const weaponId of WEAPON_PLANE_ORDER) out[weaponId] = build(weaponId);
  return out;
}

function hasThreatClearOnRecord(profile: ProfileAccessProfile): boolean {
  for (const bossId of CAMPAIGN_FINAL_BOSS_ORDER) {
    if (profile.clearedBossIds.includes(bossId)) return true;
  }
  return profile.legacyThreatUnlocked === true && profile.clearedBossIds.includes(LEGACY_THREAT_RANK_UNLOCK_BOSS_ID);
}

/**
 * A positive rank proves a clear. For legacy all-zero saves, credit the last P1 plane.
 * Only old partial profiles lacking even that hint retain the original all-plane lit cells.
 */
export function getPlaneThreatBadges(profile: ProfileAccessProfile): ThreatBadgeRows {
  const onRecord = hasThreatClearOnRecord(profile);
  const planes = profile.clearedCampaignPlanes;
  const legacyZero = planes === undefined && !WEAPON_PLANE_ORDER.some((id) => clampThreatRank(profile.maxThreatClearedByPlane[id]) > 0);
  return perPlane((weaponId) => {
    const highest = clampThreatRank(profile.maxThreatClearedByPlane[weaponId]);
    const cleared = highest > 0 || planes?.includes(weaponId) ||
      (legacyZero && (profile.lastP1Weapon === undefined || profile.lastP1Weapon === weaponId));
    const row: boolean[] = [];
    for (let rank = 0; rank <= MAX_THREAT_RANK_V4; rank += 1) row.push(onRecord && cleared && rank <= highest);
    return row;
  });
}

/** Full 36-badge grid: rows, per-plane highest cleared rank and the lit-cell total. */
export function getAllThreatClearBadges(profile: ProfileAccessProfile): ThreatBadgeGrid {
  const cleared = getPlaneThreatBadges(profile);
  let totalCleared = 0;
  for (const weaponId of WEAPON_PLANE_ORDER) {
    for (const lit of cleared[weaponId]) if (lit) totalCleared += 1;
  }
  return {
    cleared,
    highestRankByPlane: perPlane((weaponId) => clampThreatRank(profile.maxThreatClearedByPlane[weaponId])),
    totalCleared,
  };
}

/* ------------------------------------------------------------------ */
/* Boss Practice "My Last Build"                                       */
/* ------------------------------------------------------------------ */

/** The plane's last Boss Practice build snapshot (at most one per plane), or `null` if it never practised. */
export function getPracticeSnapshotForPlane(profile: ProfileAccessProfile, weaponId: WeaponId): PracticeBuildSnapshot | null {
  return Object.hasOwn(profile.practiceSnapshots, weaponId) ? (profile.practiceSnapshots[weaponId] ?? null) : null;
}
