// Fire Sharker v0.4 — pure progression affordability & next-upgrade selector.
// Computes readiness strictly from `SquadronSaveV3` and `MirrorHudNode[]` across the
// 3 active Hangar tabs (`loadout`, `tech_tree`, `squadron`). Zero V2 XP/Rank/Fragment clutter.
import { buildMirrorHudNodes, type HangarTabIdV3, type MirrorHudNode } from '@app/hudStore';
import { AIRFRAME_SALVAGE_COSTS } from '@content/airframes';
import { LIVERIES, LIVERY_ORDER } from '@content/liveries';
import type { SquadronSaveV3 } from '@content/saveTypes';
import { STRINGS_EN } from '@content/strings.en';
import type { AirframeId, LiveryId, MirrorNodeId } from '@content/types';

export type CraftableEntry =
  | {
      readonly kind: 'mirror';
      readonly id: MirrorNodeId;
      readonly name: string;
      readonly tab: HangarTabIdV3;
      readonly focusId: string;
      readonly cost: number;
      readonly currency: 'salvage';
    }
  | {
      readonly kind: 'airframe';
      readonly id: AirframeId;
      readonly name: string;
      readonly tab: HangarTabIdV3;
      readonly focusId: string;
      readonly cost: number;
      readonly currency: 'salvage';
    }
  | {
      readonly kind: 'livery';
      readonly id: LiveryId;
      readonly name: string;
      readonly tab: HangarTabIdV3;
      readonly focusId: string;
      readonly cost: number;
      readonly currency: 'salvage';
    };

export interface NextUpgradeGoal {
  readonly name: string;
  readonly tab: HangarTabIdV3;
  readonly focusId: string;
  readonly cost: number;
  readonly have: number;
  readonly missing: number;
  readonly currency: 'salvage';
}

export type ProgressSaveV3 = Pick<SquadronSaveV3, 'salvage' | 'mirrorRanks' | 'unlockedAirframes' | 'unlockedLiveries'>;

const AIRFRAME_IDS: readonly AirframeId[] = [
  'chassis_balanced',
  'chassis_interceptor',
  'chassis_gunship',
  'chassis_phantom',
];

function resolveNodes(save: ProgressSaveV3, mirrorNodes?: readonly MirrorHudNode[]): readonly MirrorHudNode[] {
  if (mirrorNodes !== undefined) return mirrorNodes;
  return buildMirrorHudNodes(save as SquadronSaveV3);
}

/** Lists every Mirror node, Airframe, and Livery affordable right now using single-currency Salvage. */
export function craftableNow(
  save: ProgressSaveV3,
  mirrorNodes?: readonly MirrorHudNode[],
): CraftableEntry[] {
  const ready: CraftableEntry[] = [];
  const nodes = resolveNodes(save, mirrorNodes);

  for (const node of nodes) {
    if (node.nextCost === null || !node.canAfford) continue;
    ready.push({
      kind: 'mirror',
      id: node.id,
      name: node.name,
      tab: 'tech_tree',
      focusId: node.id,
      cost: node.nextCost,
      currency: 'salvage',
    });
  }

  for (const id of AIRFRAME_IDS) {
    if (save.unlockedAirframes.includes(id)) continue;
    const cost = AIRFRAME_SALVAGE_COSTS[id];
    if (cost > 0 && save.salvage >= cost) {
      ready.push({
        kind: 'airframe',
        id,
        name: STRINGS_EN.airframes[id].name,
        tab: 'loadout',
        focusId: id,
        cost,
        currency: 'salvage',
      });
    }
  }

  for (const id of LIVERY_ORDER) {
    if (save.unlockedLiveries.includes(id)) continue;
    const def = LIVERIES[id];
    if (def.salvageCost > 0 && save.salvage >= def.salvageCost) {
      ready.push({
        kind: 'livery',
        id,
        name: def.name,
        tab: 'squadron',
        focusId: `livery-${id}`,
        cost: def.salvageCost,
        currency: 'salvage',
      });
    }
  }

  return ready;
}

/** Closest currently-unaffordable Mirror node or Airframe (falls back to Livery once combat meta is complete). */
export function nextUpgradeGoal(
  save: ProgressSaveV3,
  mirrorNodes?: readonly MirrorHudNode[],
): NextUpgradeGoal | null {
  const nodes = resolveNodes(save, mirrorNodes);
  let bestCore: NextUpgradeGoal | null = null;
  let bestCosmetic: NextUpgradeGoal | null = null;

  const considerCore = (goal: NextUpgradeGoal): void => {
    if (goal.missing <= 0) return;
    if (bestCore === null || goal.missing < bestCore.missing) bestCore = goal;
  };
  const considerCosmetic = (goal: NextUpgradeGoal): void => {
    if (goal.missing <= 0) return;
    if (bestCosmetic === null || goal.missing < bestCosmetic.missing) bestCosmetic = goal;
  };

  for (const node of nodes) {
    if (node.nextCost === null) continue;
    considerCore({
      name: node.name,
      tab: 'tech_tree',
      focusId: node.id,
      cost: node.nextCost,
      have: save.salvage,
      missing: node.nextCost - save.salvage,
      currency: 'salvage',
    });
  }

  for (const id of AIRFRAME_IDS) {
    if (save.unlockedAirframes.includes(id)) continue;
    const cost = AIRFRAME_SALVAGE_COSTS[id];
    if (cost <= 0) continue;
    considerCore({
      name: STRINGS_EN.airframes[id].name,
      tab: 'loadout',
      focusId: id,
      cost,
      have: save.salvage,
      missing: cost - save.salvage,
      currency: 'salvage',
    });
  }

  if (bestCore !== null) return bestCore;

  for (const id of LIVERY_ORDER) {
    if (save.unlockedLiveries.includes(id)) continue;
    const def = LIVERIES[id];
    if (def.salvageCost <= 0) continue;
    considerCosmetic({
      name: def.name,
      tab: 'squadron',
      focusId: `livery-${id}`,
      cost: def.salvageCost,
      have: save.salvage,
      missing: def.salvageCost - save.salvage,
      currency: 'salvage',
    });
  }

  return bestCosmetic;
}
