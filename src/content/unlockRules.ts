// Fire Sharker v1.0 — Single source of truth for Squadron Rank, Utility-Only Perks,
// Boss Reach/Defeat Milestones, and Loadout Sanitization.
//
// Pure content module: zero DOM, zero Math.*, zero external imports. Shared by
// `src/sim/**`, `src/platform/**`, and `src/ui/**`.
import { AIRFRAMES } from './airframes';
import { MODULES } from './modules';
import type { EquippedModuleSlot, PilotLoadout, PilotLoadoutV3, SquadronSaveV2, SquadronSaveV3 } from './saveTypes';
import type { AirframeId, BossId, ContentRegistry, EvolutionId, ModuleId, ModuleSlot, ModuleTier, TechTier, WeaponId } from './types';
import { EVOLUTIONS, WEAPONS } from './weapons';

/** One-time Squadron XP awarded per first-ever boss reach (paid on non-abort commit only). */
export const BOSS_REACH_XP_BONUS = 40;

/** Starter weapon trinity every v1.0 squadron owns (WT1A switches to all 5 starter weapons). */
export const STARTER_WEAPON_IDS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam'];

/** Canonical v0.4 5-weapon starter roster (all 5 weapons unlocked from Sortie 1). */
export const V04_STARTER_WEAPON_IDS: readonly WeaponId[] = [
  'wpn_spread',
  'wpn_flame',
  'wpn_beam',
  'wpn_seeker',
  'wpn_rail',
];

const MODULE_SLOT_ORDER: readonly ModuleSlot[] = ['shield_core', 'wingman', 'ordnance', 'avionics'];

/* ------------------------------------------------------------------ */
/* Boss milestones (Reach safety net vs. Campaign-only Defeat rewards) */
/* ------------------------------------------------------------------ */

export interface BossMilestoneDef {
  readonly bossId: string;
  readonly sectorNumber: 1 | 2 | 3 | 4 | 5 | 6;
  readonly reach: {
    readonly unlockBossPractice: boolean;
    readonly minTechTier: TechTier;
  };
  readonly defeat: {
    /** Guaranteed airframe/module blueprint dropped on first Campaign clear (null = dynamic tier pool). */
    readonly firstClearBlueprintId: string | null;
    readonly minActCiphers: number;
    readonly unlockSecondaryHardpoint: boolean;
    readonly unlockThreatRanks: boolean;
  };
}

/**
 * Canonical 6-boss milestone table (`CORE_DESIGN.md §5.4` & `IMPLEMENTATION_PLAN_V1.0.md §2 D4, §4.1`).
 *
 * `applyMilestoneUnlocks()` derives Tech Tier & Boss Practice from `reachedBossIds` ONLY.
 * Campaign-only Defeat rewards (Act Ciphers, Secondary Hardpoint, Airframe Blueprints,
 * Threat Ranks) are emitted strictly in-sim at `settleBossOutcome` gated on `rules.kind === 'campaign'`.
 */
export const BOSS_MILESTONES: Readonly<Record<string, BossMilestoneDef>> = {
  boss_s1_colossus: {
    bossId: 'boss_s1_colossus',
    sectorNumber: 1,
    reach: { unlockBossPractice: true, minTechTier: 1 },
    defeat: {
      firstClearBlueprintId: 'bp_mod_shield_graze_siphon',
      minActCiphers: 0,
      unlockSecondaryHardpoint: false,
      unlockThreatRanks: false,
    },
  },
  boss_s2_dreadnought: {
    bossId: 'boss_s2_dreadnought',
    sectorNumber: 2,
    reach: { unlockBossPractice: true, minTechTier: 2 },
    defeat: {
      firstClearBlueprintId: 'bp_chassis_interceptor',
      minActCiphers: 1,
      unlockSecondaryHardpoint: true,
      unlockThreatRanks: false,
    },
  },
  boss_s3_rail_fortress: {
    bossId: 'boss_s3_rail_fortress',
    sectorNumber: 3,
    reach: { unlockBossPractice: true, minTechTier: 2 },
    defeat: {
      firstClearBlueprintId: null,
      minActCiphers: 1,
      unlockSecondaryHardpoint: false,
      unlockThreatRanks: false,
    },
  },
  boss_s4_twin_leviathan: {
    bossId: 'boss_s4_twin_leviathan',
    sectorNumber: 4,
    reach: { unlockBossPractice: true, minTechTier: 3 },
    defeat: {
      firstClearBlueprintId: 'bp_chassis_gunship',
      minActCiphers: 2,
      unlockSecondaryHardpoint: false,
      unlockThreatRanks: false,
    },
  },
  boss_s5_cryo_carrier: {
    bossId: 'boss_s5_cryo_carrier',
    sectorNumber: 5,
    reach: { unlockBossPractice: true, minTechTier: 3 },
    defeat: {
      firstClearBlueprintId: null,
      minActCiphers: 2,
      unlockSecondaryHardpoint: false,
      unlockThreatRanks: false,
    },
  },
  boss_s6_otakebi: {
    bossId: 'boss_s6_otakebi',
    sectorNumber: 6,
    reach: { unlockBossPractice: true, minTechTier: 3 },
    defeat: {
      firstClearBlueprintId: 'bp_chassis_phantom',
      minActCiphers: 2,
      unlockSecondaryHardpoint: false,
      unlockThreatRanks: true,
    },
  },
};

export function getBossMilestone(bossId: string): BossMilestoneDef | undefined {
  return BOSS_MILESTONES[bossId];
}

/* ------------------------------------------------------------------ */
/* Squadron Rank & Utility-Only Perks (0 passive combat/DPS/HP stats)  */
/* ------------------------------------------------------------------ */

/** Cumulative XP required to reach Ranks 1..6; Ranks 7+ increment by +1,500 XP each. */
export const SQUADRON_RANK_THRESHOLDS: readonly [number, number, number, number, number, number] = [
  0,     // Rank 1: 2 module slots, 0 rerolls, 0 presets
  150,   // Rank 2: 2 presets + Boss Practice Phase Select
  450,   // Rank 3: 3 module slots
  1_000, // Rank 4: 1 shared Retrofit reroll/sortie + Boss Practice Lv 4 toggle
  1_800, // Rank 5: 4 presets
  3_000, // Rank 6: 4 module slots
];

export const SQUADRON_RANK_STEP_AFTER_6 = 1_500;

/** Deterministic Squadron Rank (1-based) from cumulative XP. */
export function rankFromXp(xp: number): number {
  if (!Number.isFinite(xp) || xp <= 0) return 1;
  const safeXp = xp - (xp % 1);
  if (safeXp < SQUADRON_RANK_THRESHOLDS[1]) return 1;
  if (safeXp < SQUADRON_RANK_THRESHOLDS[2]) return 2;
  if (safeXp < SQUADRON_RANK_THRESHOLDS[3]) return 3;
  if (safeXp < SQUADRON_RANK_THRESHOLDS[4]) return 4;
  if (safeXp < SQUADRON_RANK_THRESHOLDS[5]) return 5;
  const over = safeXp - SQUADRON_RANK_THRESHOLDS[5];
  const extraRanks = (over - (over % SQUADRON_RANK_STEP_AFTER_6)) / SQUADRON_RANK_STEP_AFTER_6;
  return 6 + extraRanks;
}

/** Cumulative XP threshold required to attain `rank` (1-based). */
export function xpThresholdForRank(rank: number): number {
  if (!Number.isFinite(rank) || rank <= 1) return 0;
  const r = rank - (rank % 1);
  if (r <= 6) return SQUADRON_RANK_THRESHOLDS[r - 1] ?? 0;
  return SQUADRON_RANK_THRESHOLDS[5] + (r - 6) * SQUADRON_RANK_STEP_AFTER_6;
}

/** Module slot capacity unlocked by Squadron Rank: R1-2 = 2, R3-5 = 3, R6+ = 4. */
export function moduleSlotCapacityForRank(rank: number): 2 | 3 | 4 {
  if (rank >= 6) return 4;
  if (rank >= 3) return 3;
  return 2;
}

/** Shared Squadron Retrofit reroll tokens per sortie (D6): R1-3 = 0, R4+ = 1. */
export function rerollsForRank(rank: number): 0 | 1 {
  return rank >= 4 ? 1 : 0;
}

/** Named loadout preset slots unlocked by Squadron Rank: R1 = 0, R2-4 = 2, R5+ = 4. */
export function presetSlotsForRank(rank: number): 0 | 2 | 4 {
  if (rank >= 5) return 4;
  if (rank >= 2) return 2;
  return 0;
}

export interface PracticePerks {
  readonly phaseSelect: boolean;
  readonly level4Toggle: boolean;
}

/** Boss Practice utility options unlocked by Squadron Rank: R2+ Phase Select, R4+ Lv 4 toggle. */
export function practicePerksForRank(rank: number): PracticePerks {
  return {
    phaseSelect: rank >= 2,
    level4Toggle: rank >= 4,
  };
}

/* ------------------------------------------------------------------ */
/* Milestone derivation (Reach-only Tech Tier & Boss Practice)         */
/* ------------------------------------------------------------------ */

function maxTechTier(a: TechTier, b: TechTier): TechTier {
  return a >= b ? a : b;
}

/**
 * Derives durable progression milestones from `squadronXp`, `reachedBossIds`, and
 * Campaign-only `clearedBossIds`:
 *  - `reachedBossIds` (populated by Campaign AND Forward Airbase Drop-In) unlocks ONLY
 *    the reach-only safety nets: `techTier` and `unlockedBossPractice`.
 *  - `clearedBossIds` (populated strictly in-sim on Campaign boss clears, NEVER Drop-In)
 *    unlocks Act Ciphers (`unlockedActCiphers`), Secondary Hardpoint, Threat Ranks, and
 *    Campaign-clear airframe unlocks.
 *  - `squadronXp` derives `squadronRank` and rank-gated airframes.
 */
export function applyMilestoneUnlocks(save: SquadronSaveV2): SquadronSaveV2 {
  const nextRank = rankFromXp(save.squadronXp);
  let nextTechTier: TechTier = save.techTier;
  let nextActCiphers = save.unlockedActCiphers;
  let nextSecondary = save.secondaryHardpointUnlocked;
  let nextThreatUnlocked = save.threatRankUnlocked;
  const nextPractice: BossId[] = [...save.unlockedBossPractice];
  let practiceChanged = false;

  // Reach-only safety net: Boss Practice + Tech Tier (never Ciphers/Secondary/Threat Ranks).
  for (const bossId of save.reachedBossIds) {
    const milestone = BOSS_MILESTONES[bossId];
    if (milestone === undefined) continue;
    nextTechTier = maxTechTier(nextTechTier, milestone.reach.minTechTier);
    if (milestone.reach.unlockBossPractice && !nextPractice.includes(bossId)) {
      nextPractice.push(bossId);
      practiceChanged = true;
    }
  }

  // Campaign-only defeat milestones: `clearedBossIds` is strictly populated in-sim on Campaign clears.
  for (const bossId of save.clearedBossIds) {
    const milestone = BOSS_MILESTONES[bossId];
    if (milestone === undefined) continue;
    if (milestone.defeat.minActCiphers > nextActCiphers) {
      nextActCiphers = milestone.defeat.minActCiphers;
    }
    if (milestone.defeat.unlockSecondaryHardpoint) {
      nextSecondary = true;
    }
    if (milestone.defeat.unlockThreatRanks) {
      nextThreatUnlocked = true;
    }
  }

  let airframesChanged = false;
  const nextAirframes: AirframeId[] = [...save.unlockedAirframes];
  if (!nextAirframes.includes('chassis_balanced')) {
    nextAirframes.unshift('chassis_balanced');
    airframesChanged = true;
  }

  let weaponsChanged = false;
  const nextWeapons: WeaponId[] = [...save.unlockedWeapons];
  for (const w of STARTER_WEAPON_IDS) {
    if (!nextWeapons.includes(w)) {
      nextWeapons.push(w);
      weaponsChanged = true;
    }
  }

  if (
    nextRank === save.squadronRank &&
    nextTechTier === save.techTier &&
    nextActCiphers === save.unlockedActCiphers &&
    nextSecondary === save.secondaryHardpointUnlocked &&
    nextThreatUnlocked === save.threatRankUnlocked &&
    !practiceChanged &&
    !airframesChanged &&
    !weaponsChanged
  ) {
    return save;
  }

  return {
    ...save,
    squadronRank: nextRank,
    techTier: nextTechTier,
    unlockedActCiphers: nextActCiphers,
    secondaryHardpointUnlocked: nextSecondary,
    threatRankUnlocked: nextThreatUnlocked,
    unlockedBossPractice: practiceChanged ? nextPractice : save.unlockedBossPractice,
    unlockedAirframes: airframesChanged ? nextAirframes : save.unlockedAirframes,
    unlockedWeapons: weaponsChanged ? nextWeapons : save.unlockedWeapons,
  };
}

/* ------------------------------------------------------------------ */
/* Loadout sanitization (ownership + slot capacity + registry check)   */
/* ------------------------------------------------------------------ */

function isValidEvolutionForWeapon(
  evolutionId: EvolutionId | null,
  weaponId: WeaponId | null,
  save: SquadronSaveV2,
  evolutions: ContentRegistry['evolutions'],
): EvolutionId | null {
  if (evolutionId === null || weaponId === null) return null;
  const def = evolutions[evolutionId];
  if (def === undefined || def.baseWeaponId !== weaponId) return null;
  if (!save.unlockedEvolutions.includes(evolutionId)) return null;
  return evolutionId;
}

/**
 * Enforces ownership, slot/registry validity, primary != secondary, secondary hardpoint
 * lock, and Squadron Rank module-slot capacity on a persistent `PilotLoadout`.
 */
export function sanitizeLoadout(
  save: SquadronSaveV2,
  loadout: PilotLoadout,
  registry?: Pick<ContentRegistry, 'airframes' | 'weapons' | 'evolutions' | 'modules'>,
): PilotLoadout {
  const airframes = registry?.airframes ?? AIRFRAMES;
  const weapons = registry?.weapons ?? WEAPONS;
  const evolutions = registry?.evolutions ?? EVOLUTIONS;
  const modulesTable = registry?.modules ?? MODULES;

  const airframeId: AirframeId =
    airframes[loadout.airframeId] !== undefined && save.unlockedAirframes.includes(loadout.airframeId)
      ? loadout.airframeId
      : 'chassis_balanced';

  const primaryWeaponId: WeaponId =
    weapons[loadout.primaryWeaponId] !== undefined && save.unlockedWeapons.includes(loadout.primaryWeaponId)
      ? loadout.primaryWeaponId
      : 'wpn_spread';

  const primaryEvolutionId = isValidEvolutionForWeapon(loadout.primaryEvolutionId, primaryWeaponId, save, evolutions);

  let secondaryWeaponId: WeaponId | null = null;
  if (
    save.secondaryHardpointUnlocked &&
    loadout.secondaryWeaponId !== null &&
    loadout.secondaryWeaponId !== primaryWeaponId &&
    weapons[loadout.secondaryWeaponId] !== undefined &&
    save.unlockedWeapons.includes(loadout.secondaryWeaponId)
  ) {
    secondaryWeaponId = loadout.secondaryWeaponId;
  }
  const secondaryEvolutionId = isValidEvolutionForWeapon(loadout.secondaryEvolutionId, secondaryWeaponId, save, evolutions);

  const slotCap = moduleSlotCapacityForRank(rankFromXp(save.squadronXp));
  const modules: Record<ModuleSlot, EquippedModuleSlot | null> = {
    shield_core: null,
    wingman: null,
    ordnance: null,
    avionics: null,
  };
  let equippedCount = 0;
  for (const slot of MODULE_SLOT_ORDER) {
    if (equippedCount >= slotCap) continue;
    const eq = loadout.modules[slot];
    if (eq === null) continue;
    const def = modulesTable[eq.moduleId as ModuleId];
    if (def === undefined || def.slot !== slot) continue;
    const ownedTiers = save.unlockedModules[eq.moduleId];
    if (ownedTiers === undefined || !ownedTiers.includes(eq.tier as ModuleTier)) continue;
    modules[slot] = { moduleId: eq.moduleId, tier: eq.tier };
    equippedCount += 1;
  }

  return {
    airframeId,
    primaryWeaponId,
    primaryEvolutionId,
    secondaryWeaponId,
    secondaryEvolutionId,
    modules,
  };
}

/**
 * Derives durable v0.4 V3 progression milestones from `reachedBossIds` and Campaign-only
 * `clearedBossIds`:
 *  - `reachedBossIds` unlocks Boss Practice immediately (all phases & par weapon level).
 *  - `clearedBossIds` derives `unlockedActCiphers` (S2 -> 1, S4 -> 2) and `threatRankUnlocked` (S6).
 *  - Ensures MK-I airframe and all 5 v0.4 starter weapons are always unlocked.
 */
export function applyMilestoneUnlocksV3(save: SquadronSaveV3): SquadronSaveV3 {
  let nextActCiphers = save.unlockedActCiphers;
  let nextThreatUnlocked = save.threatRankUnlocked;
  const nextPractice: BossId[] = [...save.unlockedBossPractice];
  let practiceChanged = false;

  for (const bossId of save.reachedBossIds) {
    const milestone = BOSS_MILESTONES[bossId];
    if (milestone === undefined) continue;
    if (milestone.reach.unlockBossPractice && !nextPractice.includes(bossId)) {
      nextPractice.push(bossId);
      practiceChanged = true;
    }
  }

  for (const bossId of save.clearedBossIds) {
    const milestone = BOSS_MILESTONES[bossId];
    if (milestone === undefined) continue;
    if (milestone.defeat.minActCiphers > nextActCiphers) {
      nextActCiphers = milestone.defeat.minActCiphers;
    }
    if (milestone.defeat.unlockThreatRanks) {
      nextThreatUnlocked = true;
    }
  }

  let airframesChanged = false;
  const nextAirframes: AirframeId[] = [...save.unlockedAirframes];
  if (!nextAirframes.includes('chassis_balanced')) {
    nextAirframes.unshift('chassis_balanced');
    airframesChanged = true;
  }

  let weaponsChanged = false;
  const nextWeapons: WeaponId[] = [...save.unlockedWeapons];
  for (const w of V04_STARTER_WEAPON_IDS) {
    if (!nextWeapons.includes(w)) {
      nextWeapons.push(w);
      weaponsChanged = true;
    }
  }

  if (
    nextActCiphers === save.unlockedActCiphers &&
    nextThreatUnlocked === save.threatRankUnlocked &&
    !practiceChanged &&
    !airframesChanged &&
    !weaponsChanged
  ) {
    return save;
  }

  return {
    ...save,
    unlockedActCiphers: nextActCiphers,
    threatRankUnlocked: nextThreatUnlocked,
    unlockedBossPractice: practiceChanged ? nextPractice : save.unlockedBossPractice,
    unlockedAirframes: airframesChanged ? nextAirframes : save.unlockedAirframes,
    unlockedWeapons: weaponsChanged ? nextWeapons : save.unlockedWeapons,
  };
}

/** Sanitizes a persistent v0.4 `PilotLoadoutV3` against ownership and `mirror_dual_hardpoint`. */
export function sanitizeLoadoutV3(
  save: SquadronSaveV3,
  loadout: PilotLoadoutV3,
  registry?: Pick<ContentRegistry, 'airframes' | 'weapons'>,
): PilotLoadoutV3 {
  const airframes = registry?.airframes ?? AIRFRAMES;
  const weapons = registry?.weapons ?? WEAPONS;

  const airframeId: AirframeId =
    airframes[loadout.airframeId] !== undefined && save.unlockedAirframes.includes(loadout.airframeId)
      ? loadout.airframeId
      : 'chassis_balanced';

  const primaryWeaponId: WeaponId =
    weapons[loadout.primaryWeaponId] !== undefined && save.unlockedWeapons.includes(loadout.primaryWeaponId)
      ? loadout.primaryWeaponId
      : 'wpn_spread';

  const dualUnlocked = (save.mirrorRanks.mirror_dual_hardpoint ?? 0) >= 1;
  let secondaryWeaponId: WeaponId | null = null;
  if (
    dualUnlocked &&
    loadout.secondaryWeaponId !== null &&
    loadout.secondaryWeaponId !== primaryWeaponId &&
    weapons[loadout.secondaryWeaponId] !== undefined &&
    save.unlockedWeapons.includes(loadout.secondaryWeaponId)
  ) {
    secondaryWeaponId = loadout.secondaryWeaponId;
  }

  return { airframeId, primaryWeaponId, secondaryWeaponId };
}
