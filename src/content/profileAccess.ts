// Profile access is derived from persisted milestones. Boss Practice uses reached bosses,
// while Drop-In and Threat unlocks require campaign clears. A per-plane Threat 0 badge
// needs a recorded clear because the default highest rank is also 0.
import {
  ALL_BOSS_ORDER,
  CAMPAIGN_FINAL_BOSS_BY_MODE,
  CAMPAIGN_MODES,
  CLASSIC_BOSS_ORDER,
  CLASSIC_SECTOR_ORDER,
  CORE_BOSS_ORDER,
  CORE_SECTOR_ORDER,
  type CoreBossId,
} from './campaignIds';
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

export { ALL_BOSS_ORDER, CLASSIC_BOSS_ORDER, CORE_BOSS_ORDER, type CoreBossId };

/**
 * Canonical home Sector of each Core boss. Boss Practice resolves `bossHpMultBps` for a boss from
 * THIS Sector (plan §2.4), regardless of the Campaign the practice sortie was launched from.
 */
export const BOSS_TO_CORE_SECTOR = Object.fromEntries(
  CORE_BOSS_ORDER.map((id, index) => [id, CORE_SECTOR_ORDER[index]]),
) as Readonly<Record<CoreBossId, SectorId>>;

/** Classic Stage 1 has no end boss, so Classic boss index 0 belongs to Stage 2. */
export const BOSS_TO_CAMPAIGN_SECTOR = {
  ...BOSS_TO_CORE_SECTOR,
  ...Object.fromEntries(CLASSIC_BOSS_ORDER.map((id, index) => [id, CLASSIC_SECTOR_ORDER[index + 1]])),
} as Readonly<Record<BossId, CampaignSectorId>>;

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
export const DROP_IN_ACTS: readonly DropInActDef[] = ([0, 2, 4, 6, 8] as const).map((sectorIndex, index) => ({
  act: (index + 1) as DropInActNumber,
  sectorId: CORE_SECTOR_ORDER[sectorIndex],
  sectorIndex,
  requiresBossId: sectorIndex === 0 ? null : CORE_BOSS_ORDER[sectorIndex - 1]!,
}));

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
export const THREAT_RANK_UNLOCK_BOSS_ID: CoreBossId = CAMPAIGN_FINAL_BOSS_BY_MODE.core;
const LEGACY_THREAT_RANK_UNLOCK_BOSS_ID: CoreBossId = 'boss_s6_otakebi';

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
export const CAMPAIGN_FINAL_BOSS_ORDER: readonly BossId[] = CAMPAIGN_MODES.map((mode) => CAMPAIGN_FINAL_BOSS_BY_MODE[mode]);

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
