/**
 * Fire Sharker v1.0 — Weapon Mastery Trees (5 nodes per starter weapon).
 *
 * Pure content data: zero DOM, zero Math.*, zero external imports.
 *  - Thresholds: [120, 300, 600, 1_000, 1_500] XP + modest Salvage unlock.
 *  - 3 Calibration nodes (+500 bps each = max +1_500 bps / +15% = MAX_MASTERY_BONUS_BPS).
 *  - 2 strictly DPS-neutral Horizontal nodes per weapon:
 *      • Swap-ramp trim (-3t) clamped to hard floor >= 6t (max weapon cooldown).
 *      • Shark Fire plume speed strictly respects per-tier hardRangeCapFx (170–260 px; Lv 6 cap 66_560).
 *      • Pickup comfort (+4 px while firing) and focus steer (+8% focus speed) add 0 DPS.
 *  - Unlocking Node 2 (300 XP) is the mastery prerequisite for each weapon's 2nd Evolution branch.
 */
import type { WeaponMasteryEntry } from './saveTypes';
import { MASTERY_FLAG, type EvolutionId, type WeaponId } from './types';

export const MAX_MASTERY_BONUS_BPS = 1_500;
export const MASTERY_XP_THRESHOLDS = [120, 300, 600, 1_000, 1_500] as const;
/** 0-based index of the node that unlocks each weapon's 2nd Evolution branch (Node 2 = 300 XP). */
export const SECOND_EVO_MASTERY_NODE_INDEX = 1 as const;

export type MasteryNodeKind = 'calibration' | 'horizontal';

export interface WeaponMasteryNodeDef {
  readonly id: string;
  readonly index: 0 | 1 | 2 | 3 | 4;
  readonly weaponId: WeaponId;
  readonly kind: MasteryNodeKind;
  readonly name: string;
  readonly description: string;
  readonly xpRequired: number;
  readonly salvageCost: number;
  /** Damage bonus in bps (500 for Calibration nodes, strictly 0 for Horizontal nodes). */
  readonly damageBonusBps: number;
  /** Bitmask from `MASTERY_FLAG` (0 for Calibration nodes, non-zero for Horizontal nodes). */
  readonly flagBit: number;
  /** True on Node 2: unlocks the weapon's Tech Tier 2 Evolution branch. */
  readonly unlocksSecondEvolution: boolean;
}

export interface WeaponMasteryTreeDef {
  readonly weaponId: WeaponId;
  readonly secondEvolutionId: EvolutionId | null;
  readonly secondEvolutionNodeId: string;
  readonly nodes: readonly [
    WeaponMasteryNodeDef,
    WeaponMasteryNodeDef,
    WeaponMasteryNodeDef,
    WeaponMasteryNodeDef,
    WeaponMasteryNodeDef,
  ];
}

export const MASTERY_TREES: Readonly<Record<WeaponId, WeaponMasteryTreeDef>> = {
  wpn_spread: {
    weaponId: 'wpn_spread',
    secondEvolutionId: 'evol_spread_buckshot',
    secondEvolutionNodeId: 'mastery_spread_n2',
    nodes: [
      {
        id: 'mastery_spread_n1',
        index: 0,
        weaponId: 'wpn_spread',
        kind: 'calibration',
        name: 'Calibration I',
        description: '+5% Cyan Chevron Fan base damage.',
        xpRequired: MASTERY_XP_THRESHOLDS[0],
        salvageCost: 40,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_spread_n2',
        index: 1,
        weaponId: 'wpn_spread',
        kind: 'horizontal',
        name: 'Updraft Intake',
        description: '+4 px pickup collection comfort while firing Chevron Fan (0 DPS). Unlocks Buckshot evolution branch.',
        xpRequired: MASTERY_XP_THRESHOLDS[1],
        salvageCost: 80,
        damageBonusBps: 0,
        flagBit: MASTERY_FLAG.PICKUP_COMFORT,
        unlocksSecondEvolution: true,
      },
      {
        id: 'mastery_spread_n3',
        index: 2,
        weaponId: 'wpn_spread',
        kind: 'calibration',
        name: 'Calibration II',
        description: '+5% Cyan Chevron Fan base damage (+10% total).',
        xpRequired: MASTERY_XP_THRESHOLDS[2],
        salvageCost: 120,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_spread_n4',
        index: 3,
        weaponId: 'wpn_spread',
        kind: 'horizontal',
        name: 'Quick-Swap Feed',
        description: '-3t weapon swap ramp time (clamped >= 6t floor, 0 DPS).',
        xpRequired: MASTERY_XP_THRESHOLDS[3],
        salvageCost: 180,
        damageBonusBps: 0,
        flagBit: MASTERY_FLAG.SWAP_RAMP_TRIM,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_spread_n5',
        index: 4,
        weaponId: 'wpn_spread',
        kind: 'calibration',
        name: 'Calibration III',
        description: '+5% Cyan Chevron Fan base damage (+15% max mastery).',
        xpRequired: MASTERY_XP_THRESHOLDS[4],
        salvageCost: 250,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
    ],
  },

  wpn_flame: {
    weaponId: 'wpn_flame',
    secondEvolutionId: 'evol_flame_napalm',
    secondEvolutionNodeId: 'mastery_flame_n2',
    nodes: [
      {
        id: 'mastery_flame_n1',
        index: 0,
        weaponId: 'wpn_flame',
        kind: 'calibration',
        name: 'Calibration I',
        description: '+5% Shark Fire base damage.',
        xpRequired: MASTERY_XP_THRESHOLDS[0],
        salvageCost: 40,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_flame_n2',
        index: 1,
        weaponId: 'wpn_flame',
        kind: 'horizontal',
        name: 'Thermal Stabilizer',
        description: '+8% focus-mode steering speed while Shark Fire is active; strict tier range cap (170–260 px) preserved (0 DPS). Unlocks Napalm evolution branch.',
        xpRequired: MASTERY_XP_THRESHOLDS[1],
        salvageCost: 80,
        damageBonusBps: 0,
        flagBit: MASTERY_FLAG.FOCUS_STEER_COMFORT,
        unlocksSecondEvolution: true,
      },
      {
        id: 'mastery_flame_n3',
        index: 2,
        weaponId: 'wpn_flame',
        kind: 'calibration',
        name: 'Calibration II',
        description: '+5% Shark Fire base damage (+10% total).',
        xpRequired: MASTERY_XP_THRESHOLDS[2],
        salvageCost: 120,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_flame_n4',
        index: 3,
        weaponId: 'wpn_flame',
        kind: 'horizontal',
        name: 'Updraft Intake',
        description: '+4 px pickup collection comfort while firing Shark Fire (0 DPS).',
        xpRequired: MASTERY_XP_THRESHOLDS[3],
        salvageCost: 180,
        damageBonusBps: 0,
        flagBit: MASTERY_FLAG.PICKUP_COMFORT,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_flame_n5',
        index: 4,
        weaponId: 'wpn_flame',
        kind: 'calibration',
        name: 'Calibration III',
        description: '+5% Shark Fire base damage (+15% max mastery).',
        xpRequired: MASTERY_XP_THRESHOLDS[4],
        salvageCost: 250,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
    ],
  },

  wpn_beam: {
    weaponId: 'wpn_beam',
    secondEvolutionId: 'evol_beam_arc',
    secondEvolutionNodeId: 'mastery_beam_n2',
    nodes: [
      {
        id: 'mastery_beam_n1',
        index: 0,
        weaponId: 'wpn_beam',
        kind: 'calibration',
        name: 'Calibration I',
        description: '+5% Emerald Prism Beam base damage.',
        xpRequired: MASTERY_XP_THRESHOLDS[0],
        salvageCost: 40,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_beam_n2',
        index: 1,
        weaponId: 'wpn_beam',
        kind: 'horizontal',
        name: 'Prism Focus Stabilizer',
        description: '+8% focus-mode steering speed while Beam is active (0 DPS). Unlocks Arc evolution branch.',
        xpRequired: MASTERY_XP_THRESHOLDS[1],
        salvageCost: 80,
        damageBonusBps: 0,
        flagBit: MASTERY_FLAG.FOCUS_STEER_COMFORT,
        unlocksSecondEvolution: true,
      },
      {
        id: 'mastery_beam_n3',
        index: 2,
        weaponId: 'wpn_beam',
        kind: 'calibration',
        name: 'Calibration II',
        description: '+5% Emerald Prism Beam base damage (+10% total).',
        xpRequired: MASTERY_XP_THRESHOLDS[2],
        salvageCost: 120,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_beam_n4',
        index: 3,
        weaponId: 'wpn_beam',
        kind: 'horizontal',
        name: 'Quick-Swap Optics',
        description: '-3t weapon swap ramp time (clamped >= 6t floor, 0 DPS).',
        xpRequired: MASTERY_XP_THRESHOLDS[3],
        salvageCost: 180,
        damageBonusBps: 0,
        flagBit: MASTERY_FLAG.SWAP_RAMP_TRIM,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_beam_n5',
        index: 4,
        weaponId: 'wpn_beam',
        kind: 'calibration',
        name: 'Calibration III',
        description: '+5% Emerald Prism Beam base damage (+15% max mastery).',
        xpRequired: MASTERY_XP_THRESHOLDS[4],
        salvageCost: 250,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
    ],
  },

  // Legacy W0 compile-safe shims (retired cleanly at Wave 3 Mirror Hangar cutover).
  wpn_seeker: {
    weaponId: 'wpn_seeker',
    secondEvolutionId: null,
    secondEvolutionNodeId: 'mastery_seeker_n2',
    nodes: [
      {
        id: 'mastery_seeker_n1',
        index: 0,
        weaponId: 'wpn_seeker',
        kind: 'calibration',
        name: 'Calibration I',
        description: '+5% Volt-Seeker Swarm base damage.',
        xpRequired: MASTERY_XP_THRESHOLDS[0],
        salvageCost: 40,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_seeker_n2',
        index: 1,
        weaponId: 'wpn_seeker',
        kind: 'horizontal',
        name: 'Updraft Intake',
        description: '+4 px pickup collection comfort while firing Volt-Seeker (0 DPS).',
        xpRequired: MASTERY_XP_THRESHOLDS[1],
        salvageCost: 80,
        damageBonusBps: 0,
        flagBit: MASTERY_FLAG.PICKUP_COMFORT,
        unlocksSecondEvolution: true,
      },
      {
        id: 'mastery_seeker_n3',
        index: 2,
        weaponId: 'wpn_seeker',
        kind: 'calibration',
        name: 'Calibration II',
        description: '+5% Volt-Seeker Swarm base damage (+10% total).',
        xpRequired: MASTERY_XP_THRESHOLDS[2],
        salvageCost: 120,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_seeker_n4',
        index: 3,
        weaponId: 'wpn_seeker',
        kind: 'horizontal',
        name: 'Quick-Swap Feed',
        description: '-3t weapon swap ramp time (clamped >= 6t floor, 0 DPS).',
        xpRequired: MASTERY_XP_THRESHOLDS[3],
        salvageCost: 180,
        damageBonusBps: 0,
        flagBit: MASTERY_FLAG.SWAP_RAMP_TRIM,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_seeker_n5',
        index: 4,
        weaponId: 'wpn_seeker',
        kind: 'calibration',
        name: 'Calibration III',
        description: '+5% Volt-Seeker Swarm base damage (+15% max mastery).',
        xpRequired: MASTERY_XP_THRESHOLDS[4],
        salvageCost: 250,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
    ],
  },

  wpn_flamer: {
    weaponId: 'wpn_flamer',
    secondEvolutionId: null,
    secondEvolutionNodeId: 'mastery_flamer_n2',
    nodes: [
      {
        id: 'mastery_flamer_n1',
        index: 0,
        weaponId: 'wpn_flamer',
        kind: 'calibration',
        name: 'Calibration I',
        description: '+5% Fire Shark Flamer base damage.',
        xpRequired: MASTERY_XP_THRESHOLDS[0],
        salvageCost: 40,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_flamer_n2',
        index: 1,
        weaponId: 'wpn_flamer',
        kind: 'horizontal',
        name: 'Flamer Focus Stabilizer',
        description: '+8% focus-mode steering speed while Fire Shark Flamer is active (0 DPS).',
        xpRequired: MASTERY_XP_THRESHOLDS[1],
        salvageCost: 80,
        damageBonusBps: 0,
        flagBit: MASTERY_FLAG.FOCUS_STEER_COMFORT,
        unlocksSecondEvolution: true,
      },
      {
        id: 'mastery_flamer_n3',
        index: 2,
        weaponId: 'wpn_flamer',
        kind: 'calibration',
        name: 'Calibration II',
        description: '+5% Fire Shark Flamer base damage (+10% total).',
        xpRequired: MASTERY_XP_THRESHOLDS[2],
        salvageCost: 120,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_flamer_n4',
        index: 3,
        weaponId: 'wpn_flamer',
        kind: 'horizontal',
        name: 'Quick-Swap Igniter',
        description: '-3t weapon swap ramp time (clamped >= 6t floor, 0 DPS).',
        xpRequired: MASTERY_XP_THRESHOLDS[3],
        salvageCost: 180,
        damageBonusBps: 0,
        flagBit: MASTERY_FLAG.SWAP_RAMP_TRIM,
        unlocksSecondEvolution: false,
      },
      {
        id: 'mastery_flamer_n5',
        index: 4,
        weaponId: 'wpn_flamer',
        kind: 'calibration',
        name: 'Calibration III',
        description: '+5% Fire Shark Flamer base damage (+15% max mastery).',
        xpRequired: MASTERY_XP_THRESHOLDS[4],
        salvageCost: 250,
        damageBonusBps: 500,
        flagBit: 0,
        unlocksSecondEvolution: false,
      },
    ],
  },
};

export interface WeaponMasterySummary {
  readonly bonusBps: number;
  readonly flags: number;
  readonly hasSecondEvoNode: boolean;
}

export function getMasteryNodeDef(weaponId: WeaponId, nodeId: string): WeaponMasteryNodeDef | undefined {
  const tree = MASTERY_TREES[weaponId];
  for (const node of tree.nodes) {
    if (node.id === nodeId) return node;
  }
  return undefined;
}

/** Resolves clamped damage bonus (<= 1_500 bps), horizontal flags, and 2nd-evolution mastery gate. */
export function computeWeaponMasterySummary(
  weaponId: WeaponId,
  entry: WeaponMasteryEntry | undefined,
): WeaponMasterySummary {
  if (entry === undefined || entry.unlockedNodeIds.length === 0) {
    return { bonusBps: 0, flags: 0, hasSecondEvoNode: false };
  }
  const tree = MASTERY_TREES[weaponId];
  let bonusBps = 0;
  let flags = 0;
  let hasSecondEvoNode = false;
  for (const node of tree.nodes) {
    if (!entry.unlockedNodeIds.includes(node.id)) continue;
    bonusBps += node.damageBonusBps;
    flags |= node.flagBit;
    if (node.unlocksSecondEvolution) hasSecondEvoNode = true;
  }
  return {
    bonusBps: bonusBps > MAX_MASTERY_BONUS_BPS ? MAX_MASTERY_BONUS_BPS : bonusBps < 0 ? 0 : bonusBps,
    flags,
    hasSecondEvoNode,
  };
}

/** True iff the evolution requires Node 2 Mastery on its base weapon (the 2nd Evolution branch). */
export function isSecondBranchEvolution(evolutionId: EvolutionId): boolean {
  return (
    evolutionId === 'evol_flame_napalm' ||
    evolutionId === 'evol_spread_buckshot' ||
    evolutionId === 'evol_beam_arc'
  );
}
