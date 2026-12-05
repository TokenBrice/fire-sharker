// Fire Sharker v0.2 — pure progression affordability & next-upgrade selector.
// Shared cleanly by Title, Debrief, and Squadron Hangar without importing @sim/systems or @platform.
import type { HangarTabId } from '@app/hudStore';
import { AIRFRAME_UNLOCK_RULES } from '@content/airframes';
import { BLUEPRINTS, MODULES, V01B_PLAYABLE_EVOLUTIONS, V01B_PLAYABLE_MODULES } from '@content/modules';
import type { SquadronSaveV1 } from '@content/saveTypes';
import { STRINGS_EN } from '@content/strings.en';
import type { AirframeId, BlueprintId, EvolutionId, ModuleId, ModuleTier } from '@content/types';
import { EVOLUTIONS } from '@content/weapons';

const TIER_ORDER: readonly ModuleTier[] = ['standard', 'military', 'prototype'];

export type CraftableEntry =
  | {
      readonly kind: 'evolution';
      readonly id: EvolutionId;
      readonly name: string;
      readonly tab: HangarTabId;
      readonly focusId: string;
      readonly cost: number;
      readonly currency: 'salvage';
    }
  | {
      readonly kind: 'module';
      readonly id: ModuleId;
      readonly tier: ModuleTier;
      readonly name: string;
      readonly tab: HangarTabId;
      readonly focusId: string;
      readonly cost: number;
      readonly currency: 'salvage';
    }
  | {
      readonly kind: 'blueprint';
      readonly id: BlueprintId;
      readonly name: string;
      readonly tab: HangarTabId;
      readonly focusId: string;
      readonly cost: number;
      readonly currency: 'fragments';
    }
  | {
      readonly kind: 'airframe';
      readonly id: AirframeId;
      readonly name: string;
      readonly tab: HangarTabId;
      readonly focusId: string;
      readonly cost: number;
      readonly currency: 'salvage' | 'fragments';
    };

export interface NextUpgradeGoal {
  readonly name: string;
  readonly tab: HangarTabId;
  readonly focusId: string;
  readonly cost: number;
  readonly have: number;
  readonly missing: number;
  readonly currency: 'salvage' | 'fragments';
}

type ProgressSave = Pick<
  SquadronSaveV1,
  | 'salvage'
  | 'techTier'
  | 'blueprintFragments'
  | 'unlockedBlueprints'
  | 'unlockedEvolutions'
  | 'unlockedModules'
  | 'unlockedAirframes'
>;

function hasBp(save: ProgressSave, bp: BlueprintId | null): boolean {
  return bp === null || save.unlockedBlueprints.includes(bp);
}

/** Lists every playable Evolution, Module tier, Blueprint exchange, and Airframe unlock affordable right now. */
export function craftableNow(save: ProgressSave): CraftableEntry[] {
  const ready: CraftableEntry[] = [];

  for (const id of Object.keys(EVOLUTIONS) as EvolutionId[]) {
    if (!V01B_PLAYABLE_EVOLUTIONS.has(id) || save.unlockedEvolutions.includes(id)) continue;
    const def = EVOLUTIONS[id];
    if (def.techTier > save.techTier || !hasBp(save, def.blueprintId) || save.salvage < def.salvageCost) continue;
    ready.push({
      kind: 'evolution',
      id,
      name: STRINGS_EN.evolutions[id].name,
      tab: 'evolutions',
      focusId: id,
      cost: def.salvageCost,
      currency: 'salvage',
    });
  }

  for (const id of Object.keys(MODULES) as ModuleId[]) {
    if (!V01B_PLAYABLE_MODULES.has(id)) continue;
    const def = MODULES[id];
    const owned = save.unlockedModules[id] ?? [];
    for (let i = 0; i < TIER_ORDER.length; i++) {
      const tier = TIER_ORDER[i]!;
      if (owned.includes(tier)) continue;
      if (i > 0 && !owned.includes(TIER_ORDER[i - 1]!)) continue;
      const tierDef = def.tiers.find((t) => t.tier === tier);
      if (!tierDef || !hasBp(save, tierDef.blueprintId) || save.salvage < tierDef.salvageCost) continue;
      ready.push({
        kind: 'module',
        id,
        tier,
        name: `${STRINGS_EN.modules[id].name} (${tier.toUpperCase()})`,
        tab: 'modules',
        focusId: `${id}-${tier}`,
        cost: tierDef.salvageCost,
        currency: 'salvage',
      });
    }
  }

  for (const id of Object.keys(BLUEPRINTS) as BlueprintId[]) {
    if (save.unlockedBlueprints.includes(id)) continue;
    const bp = BLUEPRINTS[id];
    const playable =
      bp.target.kind === 'module'
        ? V01B_PLAYABLE_MODULES.has(bp.target.moduleId)
        : V01B_PLAYABLE_EVOLUTIONS.has(bp.target.evolutionId);
    if (!playable || save.blueprintFragments < bp.fragmentsRequired) continue;
    const targetName =
      bp.target.kind === 'module'
        ? STRINGS_EN.modules[bp.target.moduleId].name
        : STRINGS_EN.evolutions[bp.target.evolutionId].name;
    ready.push({
      kind: 'blueprint',
      id,
      name: `${targetName} Blueprint`,
      tab: 'blueprints',
      focusId: id,
      cost: bp.fragmentsRequired,
      currency: 'fragments',
    });
  }

  for (const id of Object.keys(AIRFRAME_UNLOCK_RULES) as AirframeId[]) {
    if (save.unlockedAirframes.includes(id)) continue;
    const rule = AIRFRAME_UNLOCK_RULES[id];
    if (rule.salvageCost > 0 && save.salvage >= rule.salvageCost) {
      ready.push({
        kind: 'airframe',
        id,
        name: STRINGS_EN.airframes[id].name,
        tab: 'loadout',
        focusId: id,
        cost: rule.salvageCost,
        currency: 'salvage',
      });
    } else if (rule.fragmentCost > 0 && save.blueprintFragments >= rule.fragmentCost) {
      ready.push({
        kind: 'airframe',
        id,
        name: STRINGS_EN.airframes[id].name,
        tab: 'loadout',
        focusId: id,
        cost: rule.fragmentCost,
        currency: 'fragments',
      });
    }
  }

  return ready;
}

/** Closest currently-unaffordable Salvage upgrade (for Debrief progress bar when `craftableNow` is empty). */
export function nextUpgradeGoal(save: ProgressSave): NextUpgradeGoal | null {
  let best: NextUpgradeGoal | null = null;
  const consider = (goal: NextUpgradeGoal): void => {
    if (goal.missing <= 0) return;
    if (best === null || goal.missing < best.missing) best = goal;
  };

  for (const id of Object.keys(EVOLUTIONS) as EvolutionId[]) {
    if (!V01B_PLAYABLE_EVOLUTIONS.has(id) || save.unlockedEvolutions.includes(id)) continue;
    const def = EVOLUTIONS[id];
    if (def.techTier > save.techTier || !hasBp(save, def.blueprintId)) continue;
    consider({
      name: STRINGS_EN.evolutions[id].name,
      tab: 'evolutions',
      focusId: id,
      cost: def.salvageCost,
      have: save.salvage,
      missing: def.salvageCost - save.salvage,
      currency: 'salvage',
    });
  }

  for (const id of Object.keys(MODULES) as ModuleId[]) {
    if (!V01B_PLAYABLE_MODULES.has(id)) continue;
    const def = MODULES[id];
    const owned = save.unlockedModules[id] ?? [];
    for (let i = 0; i < TIER_ORDER.length; i++) {
      const tier = TIER_ORDER[i]!;
      if (owned.includes(tier)) continue;
      if (i > 0 && !owned.includes(TIER_ORDER[i - 1]!)) continue;
      const tierDef = def.tiers.find((t) => t.tier === tier);
      if (!tierDef || !hasBp(save, tierDef.blueprintId)) continue;
      consider({
        name: STRINGS_EN.modules[id].name,
        tab: 'modules',
        focusId: `${id}-${tier}`,
        cost: tierDef.salvageCost,
        have: save.salvage,
        missing: tierDef.salvageCost - save.salvage,
        currency: 'salvage',
      });
    }
  }

  return best;
}
