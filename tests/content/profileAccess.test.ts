/**
 * Fire Sharker v0.7 — Phase 2 Seat 2B Derived Profile Access Rules (IMPLEMENTATION_PLAN_V0.7.md §2.4, §3.3, §4 Phase 2B).
 *
 * Exhaustive unit matrix over `src/content/profileAccess.ts`:
 *   - fresh profile (Boss Practice / Drop-In / Threat / 36-badge grid / "My Last Build" all empty),
 *   - Drop-In Act II / III derivation strictly from `clearedBossIds` (independent S2 / S4 gates),
 *   - Boss Practice derivation strictly from `reachedBossIds` (canonical order, dedup, Core + Classic),
 *   - Threat Rank single-gate derivation after S10, with grandfathered S6 clears,
 *   - 36-badge grid counting with `storageV4` `maxThreatClearedByPlane` semantics (0..5, no sentinel),
 *   - `BOSS_TO_CORE_SECTOR` / `BOSS_TO_CAMPAIGN_SECTOR` completeness against the live content registry,
 *   - integer purity + import allowlist of the module source itself.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { ALL_SECTOR_IDS, CLASSIC_SECTOR_ORDER, CORE_SECTOR_ORDER, WEAPON_IDS } from '@content/campaignIds';
import { CLASSIC_SECTORS, CLASSIC_STAGE_META } from '@content/classic';
import { CORE_REFIT_SCHEDULE, PAR_BUILD_BY_SECTOR } from '@content/draftSchedule';
import {
  ALL_BOSS_ORDER,
  BOSS_TO_CAMPAIGN_SECTOR,
  BOSS_TO_CORE_SECTOR,
  CAMPAIGN_FINAL_BOSS_ORDER,
  CLASSIC_BOSS_ORDER,
  CORE_BOSS_ORDER,
  DROP_IN_ACTS,
  THREAT_RANK_UNLOCK_BOSS_ID,
  getAllThreatClearBadges,
  getMaxSelectableThreatRank,
  getPlaneThreatBadges,
  getPracticeSnapshotForPlane,
  getUnlockedBossPracticeIds,
  getUnlockedDropInActs,
  isBossPracticeUnlocked,
  isDropInActUnlocked,
  isThreatRankSelectionUnlocked,
  type ProfileAccessProfile,
} from '@content/profileAccess';
import { CONTENT_REGISTRY } from '@content/registry';
import { MAX_THREAT_RANK_V4 } from '@content/saveTypes';
import type { PracticeBuildSnapshot, ProfileSaveV4 } from '@content/saveTypes';
import { THREAT_RANKS } from '@content/threatRanks';
import type { BossId, WeaponId } from '@content/types';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MODULE_REL = 'src/content/profileAccess.ts';
const PLANES: readonly WeaponId[] = WEAPON_PLANE_ORDER;
const SIX_CELLS = [false, false, false, false, false, false] as const;

const S2: BossId = 'boss_s2_dreadnought';
const S4: BossId = 'boss_s4_twin_leviathan';
const S6: BossId = 'boss_s6_otakebi';
const S8: BossId = 'boss_s8_storm_kraken';
const S10: BossId = 'boss_s10_crimson_sovereign';
const C10: BossId = 'boss_c10_mega_fortress';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function threatByPlane(overrides: Partial<Record<WeaponId, number>> = {}): ProfileSaveV4['maxThreatClearedByPlane'] {
  return { wpn_seeker: 0, wpn_beam: 0, wpn_spread: 0, wpn_flamer: 0, wpn_flame: 0, wpn_chakram: 0, ...overrides };
}

/** Minimal `ProfileSaveV4` surface, deep-frozen so any in-place mutation by the rules throws. */
function makeProfile(overrides: Partial<ProfileAccessProfile> = {}): ProfileAccessProfile {
  return deepFreeze({
    reachedBossIds: [],
    clearedBossIds: [],
    maxThreatClearedByPlane: threatByPlane(),
    practiceSnapshots: {},
    ...overrides,
  });
}

function litCount(row: readonly boolean[]): number {
  return row.filter(Boolean).length;
}

/* ------------------------------------------------------------------ */
/* Fresh profile                                                       */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 2B — fresh profile', () => {
  const fresh = makeProfile();

  it('Boss Practice: nothing reached → empty roster, every boss locked', () => {
    expect(getUnlockedBossPracticeIds(fresh)).toEqual([]);
    expect(getUnlockedBossPracticeIds(fresh)).toHaveLength(0);
    for (const bossId of ALL_BOSS_ORDER) expect(isBossPracticeUnlocked(fresh, bossId), bossId).toBe(false);
  });

  it('Drop-In: only Act I (Sector 1, index 0) is unlocked', () => {
    const acts = getUnlockedDropInActs(fresh);
    expect(acts.map((a) => a.act)).toEqual([1]);
    expect(acts[0]).toEqual({ act: 1, sectorId: 'sec_1_emerald_foothills', sectorIndex: 0, requiresBossId: null });
    expect(isDropInActUnlocked(fresh, 1)).toBe(true);
    expect(isDropInActUnlocked(fresh, 2)).toBe(false);
    expect(isDropInActUnlocked(fresh, 3)).toBe(false);
  });

  it('Threat Rank: selection locked, max selectable rank 0', () => {
    expect(isThreatRankSelectionUnlocked(fresh)).toBe(false);
    expect(getMaxSelectableThreatRank(fresh)).toBe(0);
  });

  it('36-badge grid: 6 planes × 6 cells, nothing lit, total 0, every plane at the storage floor 0', () => {
    const grid = getAllThreatClearBadges(fresh);
    expect(Object.keys(grid.cleared)).toEqual([...PLANES]);
    expect(Object.keys(grid.highestRankByPlane)).toEqual([...PLANES]);
    for (const weaponId of PLANES) {
      expect(grid.cleared[weaponId], weaponId).toEqual(SIX_CELLS);
      expect(getPlaneThreatBadges(fresh)[weaponId], weaponId).toEqual(SIX_CELLS);
      expect(grid.highestRankByPlane[weaponId], weaponId).toBe(0);
    }
    expect(grid.totalCleared).toBe(0);
  });

  it('"My Last Build": null on every plane', () => {
    for (const weaponId of PLANES) expect(getPracticeSnapshotForPlane(fresh, weaponId), weaponId).toBeNull();
  });

  it('every rule is a pure read: nothing throws on the frozen profile and nothing changes', () => {
    expect(() => {
      getUnlockedBossPracticeIds(fresh);
      getUnlockedDropInActs(fresh);
      isBossPracticeUnlocked(fresh, S6);
      isDropInActUnlocked(fresh, 2);
      isThreatRankSelectionUnlocked(fresh);
      getMaxSelectableThreatRank(fresh);
      getPlaneThreatBadges(fresh);
      getAllThreatClearBadges(fresh);
      getPracticeSnapshotForPlane(fresh, 'wpn_beam');
    }).not.toThrow();
    expect(fresh).toEqual(makeProfile());
  });
});

/* ------------------------------------------------------------------ */
/* Drop-In Acts                                                        */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 2B — Drop-In Act derivation from clearedBossIds', () => {
  it('DROP_IN_ACTS is the 5-Act ladder: S1 / S3 after S2 / S5 after S4 / S7 after S6 / S9 after S8', () => {
    expect(DROP_IN_ACTS).toEqual([
      { act: 1, sectorId: 'sec_1_emerald_foothills', sectorIndex: 0, requiresBossId: null },
      { act: 2, sectorId: 'sec_3_foundry_rail', sectorIndex: 2, requiresBossId: 'boss_s2_dreadnought' },
      { act: 3, sectorId: 'sec_5_frostbound_perimeter', sectorIndex: 4, requiresBossId: 'boss_s4_twin_leviathan' },
      { act: 4, sectorId: 'sec_7_volcanic_caldera', sectorIndex: 6, requiresBossId: 'boss_s6_otakebi' },
      { act: 5, sectorId: 'sec_9_iron_bastion', sectorIndex: 8, requiresBossId: 'boss_s8_storm_kraken' },
    ]);
    for (const def of DROP_IN_ACTS) {
      const sector = CONTENT_REGISTRY.sectors[def.sectorId];
      expect(sector.index, def.sectorId).toBe(def.sectorIndex);
      expect(sector.actIndex, def.sectorId).toBe(def.act);
    }
  });

  it('clearing S1 unlocks nothing beyond Act I', () => {
    const profile = makeProfile({ clearedBossIds: ['boss_s1_colossus'] });
    expect(getUnlockedDropInActs(profile).map((a) => a.act)).toEqual([1]);
    expect(isDropInActUnlocked(profile, 2)).toBe(false);
    expect(isDropInActUnlocked(profile, 3)).toBe(false);
  });

  it('clearing S2 unlocks Act II (sec_3_foundry_rail, index 2) only', () => {
    const profile = makeProfile({ clearedBossIds: [S2] });
    const acts = getUnlockedDropInActs(profile);
    expect(acts.map((a) => a.act)).toEqual([1, 2]);
    expect(acts[1]).toEqual(DROP_IN_ACTS[1]);
    expect(isDropInActUnlocked(profile, 1)).toBe(true);
    expect(isDropInActUnlocked(profile, 2)).toBe(true);
    expect(isDropInActUnlocked(profile, 3)).toBe(false);
  });

  it('clearing S4 unlocks Act III (sec_5_frostbound_perimeter, index 4) only — the gates are independent', () => {
    const profile = makeProfile({ clearedBossIds: [S4] });
    expect(getUnlockedDropInActs(profile).map((a) => a.act)).toEqual([1, 3]);
    expect(isDropInActUnlocked(profile, 2)).toBe(false);
    expect(isDropInActUnlocked(profile, 3)).toBe(true);
  });

  it('clearing S2 + S4 + S6 + S8 unlocks all five Acts in act order', () => {
    const profile = makeProfile({ clearedBossIds: [S8, S6, S4, S2, 'boss_s1_colossus'] });
    expect(getUnlockedDropInActs(profile)).toEqual(DROP_IN_ACTS);
    for (const act of [1, 2, 3, 4, 5] as const) expect(isDropInActUnlocked(profile, act)).toBe(true);
  });

  it('derives strictly from clearedBossIds: reaches alone and Classic clears never unlock an Act', () => {
    const reachedOnly = makeProfile({ reachedBossIds: [S2, S4, S6] });
    expect(getUnlockedDropInActs(reachedOnly).map((a) => a.act)).toEqual([1]);
    const classicOnly = makeProfile({ clearedBossIds: [...CLASSIC_BOSS_ORDER], reachedBossIds: [S2, S4] });
    expect(getUnlockedDropInActs(classicOnly).map((a) => a.act)).toEqual([1]);
    const everything = makeProfile({ clearedBossIds: [...ALL_BOSS_ORDER] });
    expect(getUnlockedDropInActs(everything)).toEqual(DROP_IN_ACTS);
  });
});

/* ------------------------------------------------------------------ */
/* Boss Practice                                                       */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 2B — Boss Practice derivation from reachedBossIds', () => {
  it('scrambled + duplicated reaches come back in canonical order, deduplicated', () => {
    const profile = makeProfile({ reachedBossIds: [S2, 'boss_s1_colossus', S2, S6] });
    expect(getUnlockedBossPracticeIds(profile)).toEqual(['boss_s1_colossus', S2, S6]);
  });

  it('all 15 reached → CORE_BOSS_ORDER then CLASSIC_BOSS_ORDER (Core + Classic)', () => {
    const scrambled: BossId[] = [C10, S6, 'boss_c2_gantry', 'boss_s1_colossus', 'boss_c5_hover_tank', S2];
    expect(getUnlockedBossPracticeIds(makeProfile({ reachedBossIds: [...ALL_BOSS_ORDER].reverse() }))).toEqual([...ALL_BOSS_ORDER]);
    expect(getUnlockedBossPracticeIds(makeProfile({ reachedBossIds: scrambled }))).toEqual([
      'boss_s1_colossus',
      S2,
      S6,
      'boss_c2_gantry',
      'boss_c5_hover_tank',
      C10,
    ]);
  });

  it('Classic-only reaches order by stage (c2 … c10)', () => {
    const profile = makeProfile({ reachedBossIds: [C10, 'boss_c2_gantry', 'boss_c7_bomber_trio'] });
    expect(getUnlockedBossPracticeIds(profile)).toEqual(['boss_c2_gantry', 'boss_c7_bomber_trio', C10]);
  });

  it('derives strictly from reachedBossIds: clearedBossIds alone unlock nothing', () => {
    const clearedOnly = makeProfile({ clearedBossIds: [...ALL_BOSS_ORDER] });
    expect(getUnlockedBossPracticeIds(clearedOnly)).toEqual([]);
    expect(isBossPracticeUnlocked(clearedOnly, S6)).toBe(false);
  });

  it('isBossPracticeUnlocked is exactly reachedBossIds membership for every BossId', () => {
    for (const bossId of ALL_BOSS_ORDER) {
      const profile = makeProfile({ reachedBossIds: [bossId] });
      for (const other of ALL_BOSS_ORDER) expect(isBossPracticeUnlocked(profile, other), `${bossId} → ${other}`).toBe(other === bossId);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Threat Rank selection                                               */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 2B — Threat Rank selection after boss_s10_crimson_sovereign (with legacy S6 grandfather flag)', () => {
  it('stays locked through every Core clear before S10 on a fresh profile (including S6 without legacy flag)', () => {
    const profile = makeProfile({
      clearedBossIds: [
        'boss_s1_colossus',
        S2,
        'boss_s3_rail_fortress',
        S4,
        'boss_s5_cryo_carrier',
        S6,
        'boss_s7_magma_behemoth',
        S8,
        'boss_s9_aegis_monolith',
      ],
    });
    expect(isThreatRankSelectionUnlocked(profile)).toBe(false);
    expect(getMaxSelectableThreatRank(profile)).toBe(0);
  });

  it('the first Core S10 clear unlocks every rank 0..5 at once', () => {
    const profile = makeProfile({ clearedBossIds: [S10] });
    expect(isThreatRankSelectionUnlocked(profile)).toBe(true);
    expect(getMaxSelectableThreatRank(profile)).toBe(MAX_THREAT_RANK_V4);
    expect(getMaxSelectableThreatRank(profile)).toBe(5);
  });

  it('a migrated legacy profile with legacyThreatUnlocked and S6 cleared stays grandfathered', () => {
    const grandfathered = makeProfile({ clearedBossIds: [S6], legacyThreatUnlocked: true });
    expect(isThreatRankSelectionUnlocked(grandfathered)).toBe(true);
    expect(getMaxSelectableThreatRank(grandfathered)).toBe(5);
    // The flag alone without an S6 clear never unlocks Threat Ranks.
    expect(isThreatRankSelectionUnlocked(makeProfile({ legacyThreatUnlocked: true }))).toBe(false);
  });

  it('only S10 unlocks Threat Ranks on a fresh profile; every other Core & Classic boss leaves them locked', () => {
    expect(THREAT_RANK_UNLOCK_BOSS_ID).toBe(S10);
    for (const bossId of [...CORE_BOSS_ORDER, ...CLASSIC_BOSS_ORDER]) {
      expect(isThreatRankSelectionUnlocked(makeProfile({ clearedBossIds: [bossId] })), bossId).toBe(bossId === S10);
    }
  });

  it('a Classic full-campaign clear (C10) never unlocks Threat Ranks', () => {
    const profile = makeProfile({ clearedBossIds: [...CLASSIC_BOSS_ORDER] });
    expect(isThreatRankSelectionUnlocked(profile)).toBe(false);
    expect(getMaxSelectableThreatRank(profile)).toBe(0);
  });

  it('reaching (not clearing) S10 leaves Threat Rank selection locked', () => {
    const profile = makeProfile({ reachedBossIds: [...ALL_BOSS_ORDER] });
    expect(isThreatRankSelectionUnlocked(profile)).toBe(false);
  });

  it('per-plane clears never gate the ceiling: unlocked with every plane at 0, and a T5 plane clear does not exceed 5', () => {
    const flat = makeProfile({ clearedBossIds: [S10] });
    expect(getMaxSelectableThreatRank(flat)).toBe(5);
    const t5 = makeProfile({ clearedBossIds: [S10], maxThreatClearedByPlane: threatByPlane({ wpn_seeker: 5 }) });
    expect(getMaxSelectableThreatRank(t5)).toBe(5);
    const unclearedT5 = makeProfile({ maxThreatClearedByPlane: threatByPlane({ wpn_seeker: 5 }) });
    expect(getMaxSelectableThreatRank(unclearedT5)).toBe(0);
  });

  it('the unlocked ceiling spans every live THREAT_RANKS entry (Flight Deck renders all pills once unlocked)', () => {
    expect(MAX_THREAT_RANK_V4).toBe(5);
    expect(THREAT_RANKS.map((def) => def.rank)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(getMaxSelectableThreatRank(makeProfile({ clearedBossIds: [S10] }))).toBe(THREAT_RANKS[THREAT_RANKS.length - 1]!.rank);
  });
});

/* ------------------------------------------------------------------ */
/* 36-badge Threat grid                                                */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 2B — 36-badge Threat grid (6 planes × Threat Ranks 0..5)', () => {
  it.each([S10, C10])('credits only the recorded plane for a Threat 0 clear of %s', (boss) => {
    const profile = makeProfile({ clearedBossIds: [boss], clearedCampaignPlanes: ['wpn_beam'], lastP1Weapon: 'wpn_flame' });
    const grid = getAllThreatClearBadges(profile);
    expect(grid.totalCleared).toBe(1);
    expect(grid.cleared.wpn_beam).toEqual([true, false, false, false, false, false]);
    expect(getAllThreatClearBadges({ ...profile, clearedCampaignPlanes: [] }).totalCleared).toBe(0);
    expect(getAllThreatClearBadges({ ...profile, clearedBossIds: [] }).totalCleared).toBe(0);
    expect(getAllThreatClearBadges({ ...profile, maxThreatClearedByPlane: threatByPlane({ wpn_seeker: 2 }) }).totalCleared).toBe(4);
  });

  it('credits the last P1 plane for legacy all-zero clears, unless a positive rank identifies the clearing plane', () => {
    const profile = makeProfile({ clearedBossIds: [S6], legacyThreatUnlocked: true, lastP1Weapon: 'wpn_seeker' });
    const grid = getAllThreatClearBadges(profile);
    expect(grid.totalCleared).toBe(1);
    expect(grid.cleared.wpn_seeker[0]).toBe(true);
    const positive = getAllThreatClearBadges({ ...profile, maxThreatClearedByPlane: threatByPlane({ wpn_beam: 1 }) });
    expect(positive.totalCleared).toBe(2);
    expect(positive.cleared.wpn_seeker[0]).toBe(false);
  });

  it('preserves the six legacy zero badges only for partial profiles without any plane history', () => {
    for (const profile of [
      makeProfile({ clearedBossIds: [S10] }),
      makeProfile({ clearedBossIds: [S6], legacyThreatUnlocked: true }),
    ]) {
      const grid = getAllThreatClearBadges(profile);
      for (const weaponId of PLANES) expect(grid.cleared[weaponId], weaponId).toEqual([true, false, false, false, false, false]);
      expect(grid.totalCleared).toBe(6);
    }
    // Fresh S6 clear without legacy flag lights 0 badges.
    expect(getAllThreatClearBadges(makeProfile({ clearedBossIds: [S6] })).totalCleared).toBe(0);
  });

  it('per-plane ladder: a plane at rank k lights ranks 0..k (k + 1 badges)', () => {
    const profile = makeProfile({
      clearedBossIds: [S10],
      maxThreatClearedByPlane: threatByPlane({ wpn_seeker: 3, wpn_beam: 5 }),
    });
    const rows = getPlaneThreatBadges(profile);
    expect(rows.wpn_seeker).toEqual([true, true, true, true, false, false]);
    expect(rows.wpn_beam).toEqual([true, true, true, true, true, true]);
    expect(rows.wpn_spread).toEqual(SIX_CELLS);
    expect(rows.wpn_flamer).toEqual(SIX_CELLS);
    expect(rows.wpn_flame).toEqual(SIX_CELLS);
    const grid = getAllThreatClearBadges(profile);
    expect(grid.totalCleared).toBe(4 + 6);
    expect(grid.highestRankByPlane).toEqual(threatByPlane({ wpn_seeker: 3, wpn_beam: 5 }));
  });

  it('every plane at Threat 5 fills the grid to 36', () => {
    const full = threatByPlane({ wpn_seeker: 5, wpn_beam: 5, wpn_spread: 5, wpn_flamer: 5, wpn_flame: 5, wpn_chakram: 5 });
    const grid = getAllThreatClearBadges(makeProfile({ clearedBossIds: [S10], maxThreatClearedByPlane: full }));
    for (const weaponId of PLANES) expect(grid.cleared[weaponId]).toEqual([true, true, true, true, true, true]);
    expect(grid.totalCleared).toBe(36);
  });

  it('a Classic full-campaign clear (C10) also puts the grid on record', () => {
    const grid = getAllThreatClearBadges(makeProfile({ clearedBossIds: [C10], maxThreatClearedByPlane: threatByPlane({ wpn_flamer: 2 }) }));
    expect(grid.cleared.wpn_flamer).toEqual([true, true, true, false, false, false]);
    expect(grid.totalCleared).toBe(3);
    expect(CAMPAIGN_FINAL_BOSS_ORDER).toEqual([S10, C10]);
  });

  it('without any full-campaign clear the grid stays empty even if the table carries values (storage floor is not a badge)', () => {
    const profile = makeProfile({ clearedBossIds: ['boss_s5_cryo_carrier', S6], maxThreatClearedByPlane: threatByPlane({ wpn_seeker: 5 }) });
    const grid = getAllThreatClearBadges(profile);
    for (const weaponId of PLANES) expect(grid.cleared[weaponId]).toEqual(SIX_CELLS);
    expect(grid.totalCleared).toBe(0);
    // The raw per-plane value is still mirrored verbatim (0..5, no sentinel).
    expect(grid.highestRankByPlane.wpn_seeker).toBe(5);
  });

  it('every row has exactly 6 cells over the 6 planes in WEAPON_PLANE_ORDER and the total is the lit-cell sum within 0..36', () => {
    const profile = makeProfile({
      clearedBossIds: [S10, C10],
      maxThreatClearedByPlane: threatByPlane({ wpn_seeker: 1, wpn_beam: 2, wpn_spread: 3, wpn_flamer: 4, wpn_flame: 5 }),
    });
    const grid = getAllThreatClearBadges(profile);
    expect(Object.keys(grid.cleared)).toEqual([...PLANES]);
    let sum = 0;
    for (const weaponId of PLANES) {
      expect(grid.cleared[weaponId]).toHaveLength(MAX_THREAT_RANK_V4 + 1);
      sum += litCount(grid.cleared[weaponId]);
    }
    expect(grid.totalCleared).toBe(sum);
    expect(grid.totalCleared).toBe(2 + 3 + 4 + 5 + 6);
    expect(grid.totalCleared).toBeGreaterThanOrEqual(0);
    expect(grid.totalCleared).toBeLessThanOrEqual(PLANES.length * (MAX_THREAT_RANK_V4 + 1));
    expect(PLANES.length * (MAX_THREAT_RANK_V4 + 1)).toBe(36);
  });
});

/* ------------------------------------------------------------------ */
/* Boss → Sector canon                                                 */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 2B — BOSS_TO_CORE_SECTOR & BOSS_TO_CAMPAIGN_SECTOR completeness', () => {
  it('CORE_BOSS_ORDER is the live Core Sector order of end bosses', () => {
    expect([...CORE_BOSS_ORDER]).toEqual(CONTENT_REGISTRY.sectorOrder.map((id) => CONTENT_REGISTRY.sectors[id].bossId));
    expect(CORE_BOSS_ORDER).toEqual([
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
    ]);
  });

  it('BOSS_TO_CORE_SECTOR covers exactly the 10 Core bosses and points at each boss\'s home Sector', () => {
    expect(Object.keys(BOSS_TO_CORE_SECTOR).sort()).toEqual([...CORE_BOSS_ORDER].sort());
    CORE_BOSS_ORDER.forEach((bossId, i) => {
      const sectorId = BOSS_TO_CORE_SECTOR[bossId];
      expect(CONTENT_REGISTRY.sectors[sectorId].bossId, bossId).toBe(bossId);
      expect(CONTENT_REGISTRY.sectors[sectorId].index, bossId).toBe(i);
      expect(CONTENT_REGISTRY.sectorOrder[i], bossId).toBe(sectorId);
    });
    expect(BOSS_TO_CORE_SECTOR.boss_s6_otakebi).toBe('sec_6_sky_citadel');
    expect(BOSS_TO_CORE_SECTOR.boss_s10_crimson_sovereign).toBe('sec_10_apex_overlord');
  });

  it('BOSS_TO_CORE_SECTOR aligns with the Core Refit schedule and par builds (Boss Practice bossHpMultBps resolution, §2.4)', () => {
    expect(CORE_REFIT_SCHEDULE).toHaveLength(10);
    expect(PAR_BUILD_BY_SECTOR).toHaveLength(10);
    CORE_BOSS_ORDER.forEach((bossId, i) => {
      expect(CORE_REFIT_SCHEDULE[i]?.sectorId, bossId).toBe(BOSS_TO_CORE_SECTOR[bossId]);
      expect(CORE_REFIT_SCHEDULE[i]?.sectorIndex, bossId).toBe(i);
      expect(PAR_BUILD_BY_SECTOR[i]).toBeDefined();
    });
  });

  it('CLASSIC_BOSS_ORDER and BOSS_TO_CAMPAIGN_SECTOR cover the 9 Classic bosses at classic_s2..classic_s10', () => {
    const withBoss = CLASSIC_STAGE_META.filter((meta) => meta.bossId !== null);
    expect(withBoss.map((meta) => meta.bossId)).toEqual([...CLASSIC_BOSS_ORDER]);
    expect(withBoss.map((meta) => meta.sectorId)).toEqual([
      'classic_s2',
      'classic_s3',
      'classic_s4',
      'classic_s5',
      'classic_s6',
      'classic_s7',
      'classic_s8',
      'classic_s9',
      'classic_s10',
    ]);
    for (const meta of withBoss) {
      const bossId = meta.bossId as BossId;
      expect(BOSS_TO_CAMPAIGN_SECTOR[bossId], bossId).toBe(meta.sectorId);
      expect(CLASSIC_SECTORS[meta.sectorId].bossId, meta.sectorId).toBe(bossId);
    }
  });

  it('BOSS_TO_CAMPAIGN_SECTOR is the complete BossId → stage map: 10 Core + 9 Classic = 19, Core entries identical to BOSS_TO_CORE_SECTOR', () => {
    expect(Object.keys(BOSS_TO_CAMPAIGN_SECTOR).sort()).toEqual(Object.keys(CONTENT_REGISTRY.bosses).sort());
    expect(Object.keys(BOSS_TO_CAMPAIGN_SECTOR)).toHaveLength(19);
    expect(new Set(ALL_BOSS_ORDER).size).toBe(19);
    expect([...ALL_BOSS_ORDER]).toEqual([...CORE_BOSS_ORDER, ...CLASSIC_BOSS_ORDER]);
    for (const bossId of CORE_BOSS_ORDER) expect(BOSS_TO_CAMPAIGN_SECTOR[bossId]).toBe(BOSS_TO_CORE_SECTOR[bossId]);
    for (const bossId of ALL_BOSS_ORDER) expect(CONTENT_REGISTRY.bosses[bossId]?.id, bossId).toBe(bossId);
    // Classic stage ids are the exact c2..c10 span.
    expect(CLASSIC_BOSS_ORDER.map((bossId) => BOSS_TO_CAMPAIGN_SECTOR[bossId])).toEqual([
      'classic_s2',
      'classic_s3',
      'classic_s4',
      'classic_s5',
      'classic_s6',
      'classic_s7',
      'classic_s8',
      'classic_s9',
      'classic_s10',
    ]);
  });
});

/* ------------------------------------------------------------------ */
/* "My Last Build"                                                     */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 2B — Boss Practice "My Last Build" snapshot lookup', () => {
  const seekerSnapshot: PracticeBuildSnapshot = {
    weaponId: 'wpn_seeker',
    weaponLevel: 6,
    upgradeMask: 0b001_011_011,
    modules: ['sys_tac_point_defense', 'sys_tac_gold_rush'],
  };
  const bulwarkSnapshot: PracticeBuildSnapshot = {
    weaponId: 'wpn_flame',
    weaponLevel: 4,
    upgradeMask: 0,
    modules: ['sys_hull_ram_prow'],
  };

  it('returns the plane\'s own snapshot (by reference) and null for every other plane', () => {
    const profile = makeProfile({ practiceSnapshots: { wpn_seeker: seekerSnapshot } });
    expect(getPracticeSnapshotForPlane(profile, 'wpn_seeker')).toBe(seekerSnapshot);
    expect(getPracticeSnapshotForPlane(profile, 'wpn_seeker')).toEqual(seekerSnapshot);
    for (const weaponId of PLANES) {
      if (weaponId !== 'wpn_seeker') expect(getPracticeSnapshotForPlane(profile, weaponId), weaponId).toBeNull();
    }
  });

  it('snapshots are keyed per plane (at most one each) and keep weaponLevel / upgradeMask / modules intact', () => {
    const profile = makeProfile({ practiceSnapshots: { wpn_seeker: seekerSnapshot, wpn_flame: bulwarkSnapshot } });
    expect(getPracticeSnapshotForPlane(profile, 'wpn_beam')).toBeNull();
    expect(getPracticeSnapshotForPlane(profile, 'wpn_flame')).toEqual(bulwarkSnapshot);
    expect(getPracticeSnapshotForPlane(profile, 'wpn_seeker')).toMatchObject({ weaponLevel: 6, upgradeMask: 0b001_011_011 });
  });
});

/* ------------------------------------------------------------------ */
/* Module purity                                                       */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 2B — profileAccess module purity', () => {
  const code = readFileSync(path.join(ROOT, MODULE_REL), 'utf8');
  const sf = ts.createSourceFile(MODULE_REL, code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);

  it('zero Math.*, zero float literals, zero raw / or **, zero DOM/host globals', () => {
    const violations: string[] = [];
    const bannedGlobals = new Set(['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB', 'performance', 'Date']);
    const visit = (node: ts.Node): void => {
      if (ts.isNumericLiteral(node) && (node.text.includes('.') || /[eE]/.test(node.text))) violations.push(`float ${node.text}`);
      if (
        ts.isBinaryExpression(node) &&
        [ts.SyntaxKind.SlashToken, ts.SyntaxKind.SlashEqualsToken, ts.SyntaxKind.AsteriskAsteriskToken].includes(node.operatorToken.kind)
      ) {
        violations.push(`division ${node.getText(sf)}`);
      }
      if (ts.isIdentifier(node) && (node.text === 'Math' || bannedGlobals.has(node.text))) violations.push(`global ${node.text}`);
      ts.forEachChild(node, visit);
    };
    visit(sf);
    expect(violations).toEqual([]);
  });

  it('keeps the persistence ID tables free of runtime imports and re-exports', () => {
    const file = 'src/content/campaignIds.ts';
    const ids = ts.createSourceFile(file, readFileSync(path.join(ROOT, file), 'utf8'), ts.ScriptTarget.ES2022, true);
    for (const statement of ids.statements) {
      if (ts.isImportDeclaration(statement)) expect(statement.importClause?.isTypeOnly).toBe(true);
      if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) expect(statement.isTypeOnly).toBe(true);
    }
  });

  it('exposes the same ordered sectors and weapon membership as the live registry', () => {
    expect(CONTENT_REGISTRY.sectorOrder).toBe(CORE_SECTOR_ORDER);
    expect(CONTENT_REGISTRY.classicSectorOrder).toBe(CLASSIC_SECTOR_ORDER);
    expect(ALL_SECTOR_IDS).toEqual([...Object.keys(CONTENT_REGISTRY.sectors), ...Object.keys(CLASSIC_SECTORS)]);
    expect([...WEAPON_IDS].sort()).toEqual(Object.keys(CONTENT_REGISTRY.weapons).sort());
  });

  it('imports only the live V4 SSoT modules (./campaignIds, ./types, ./saveTypes, ./weaponPlanes) — never a retired V1–V3 module', () => {
    const specs: string[] = [];
    for (const statement of sf.statements) {
      if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) specs.push(statement.moduleSpecifier.text);
      if (ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined && ts.isStringLiteral(statement.moduleSpecifier)) {
        specs.push(statement.moduleSpecifier.text);
      }
    }
    expect(specs.sort()).toEqual(['./campaignIds', './saveTypes', './types', './weaponPlanes']);
  });
});

describe('profile lookups read own keys only', () => {
  it('an inherited property name has no practice snapshot', () => {
    const profile = makeProfile();
    for (const id of ['toString', 'constructor', 'hasOwnProperty']) expect(getPracticeSnapshotForPlane(profile, id as WeaponId), id).toBeNull();
  });

  it('clearedCampaignPlanes [] means "no plane cleared"; undefined means a legacy save that never recorded planes', () => {
    const cleared = { clearedBossIds: [S10], maxThreatClearedByPlane: threatByPlane() };
    // Recorded and empty: no badge, even with a campaign clear on the profile.
    expect(getAllThreatClearBadges(makeProfile({ ...cleared, clearedCampaignPlanes: [] })).totalCleared).toBe(0);
    // Legacy: the last P1 plane is credited, and without that hint every plane keeps its Threat 0 badge.
    const hinted = getPlaneThreatBadges(makeProfile({ ...cleared, lastP1Weapon: 'wpn_beam' }));
    for (const id of PLANES) expect(litCount(hinted[id]), id).toBe(id === 'wpn_beam' ? 1 : 0);
    expect(getAllThreatClearBadges(makeProfile(cleared)).totalCleared).toBe(PLANES.length);
  });
});
