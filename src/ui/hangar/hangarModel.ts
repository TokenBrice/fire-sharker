// Fire Sharker v0.1 — pure Hangar view-model rules (no React, no DOM; unit-tested).
//
// These only decide what the UI *offers*; `GameActions` (progression.ts) remains the
// authority and may still refuse (returns false → UI plays `ui_error`).
import type { BlueprintId, EvolutionId, ModuleId, ModuleSlot, ModuleTier, WeaponId } from '@content/types';
import type { EquippedModuleSlot, PilotLoadout, SquadronSaveV1 } from '@content/saveTypes';
import { EVOLUTIONS } from '@content/weapons';
import { BLUEPRINTS, MODULES, V01B_PLAYABLE_EVOLUTIONS, V01B_PLAYABLE_MODULES } from '@content/modules';
import { FRAGMENT_EXCHANGE_COST, MODULE_TIER_ORDER } from '../format';

export type CraftState =
  | 'owned'
  | 'craftable'
  | 'insufficient_salvage'
  | 'needs_blueprint'
  | 'needs_previous_tier'
  | 'tier_locked'
  | 'preview';

export const CRAFT_STATE_LABEL: Readonly<Record<CraftState, string>> = {
  owned: 'OWNED',
  craftable: 'CRAFT',
  insufficient_salvage: 'NOT ENOUGH SALVAGE',
  needs_blueprint: 'REQUIRES BLUEPRINT',
  needs_previous_tier: 'CRAFT PREVIOUS TIER',
  tier_locked: 'TECH TIER LOCKED',
  preview: 'PREVIEW',
};

type SaveLike = Pick<
  SquadronSaveV1,
  | 'salvage'
  | 'techTier'
  | 'unlockedBlueprints'
  | 'unlockedEvolutions'
  | 'unlockedModules'
  | 'blueprintFragments'
  | 'blueprintFragmentProgress'
>;

const hasBlueprint = (save: SaveLike, bp: BlueprintId | null): boolean => bp === null || save.unlockedBlueprints.includes(bp);

export function evolutionCraftState(save: SaveLike, id: EvolutionId): CraftState {
  const def = EVOLUTIONS[id];
  if (save.unlockedEvolutions.includes(id)) return 'owned';
  if (!V01B_PLAYABLE_EVOLUTIONS.has(id)) return 'preview';
  if (def.techTier > save.techTier) return 'tier_locked';
  if (!hasBlueprint(save, def.blueprintId)) return 'needs_blueprint';
  if (save.salvage < def.salvageCost) return 'insufficient_salvage';
  return 'craftable';
}

export function isModuleTierOwned(save: SaveLike, id: ModuleId, tier: ModuleTier): boolean {
  return save.unlockedModules[id]?.includes(tier) === true;
}

export function moduleTierCraftState(save: SaveLike, id: ModuleId, tier: ModuleTier): CraftState {
  const def = MODULES[id];
  const tierDef = def.tiers.find((t) => t.tier === tier);
  if (!tierDef) return 'preview';
  if (isModuleTierOwned(save, id, tier)) return 'owned';
  if (!V01B_PLAYABLE_MODULES.has(id)) return 'preview';
  if (!hasBlueprint(save, tierDef.blueprintId)) return 'needs_blueprint';
  const prev = MODULE_TIER_ORDER[MODULE_TIER_ORDER.indexOf(tier) - 1];
  if (prev !== undefined && !isModuleTierOwned(save, id, prev)) return 'needs_previous_tier';
  if (save.salvage < tierDef.salvageCost) return 'insufficient_salvage';
  return 'craftable';
}

export type BlueprintState = 'unlocked' | 'exchangeable' | 'collecting' | 'preview';

/** Whether a blueprint's target can actually be crafted in this (v0.1b) build. */
export function isBlueprintTargetPlayable(id: BlueprintId): boolean {
  const target = BLUEPRINTS[id].target;
  return target.kind === 'module' ? V01B_PLAYABLE_MODULES.has(target.moduleId) : V01B_PLAYABLE_EVOLUTIONS.has(target.evolutionId);
}

/**
 * Unlocked blueprints stay `unlocked`; otherwise a blueprint whose target is not playable
 * in v0.1b is a `preview` (never `exchangeable`), so Fragments can't be burned on it.
 */
export function blueprintState(save: SaveLike, id: BlueprintId): BlueprintState {
  if (save.unlockedBlueprints.includes(id)) return 'unlocked';
  if (!isBlueprintTargetPlayable(id)) return 'preview';
  return save.blueprintFragments >= FRAGMENT_EXCHANGE_COST ? 'exchangeable' : 'collecting';
}

export function blueprintProgress(save: SaveLike, id: BlueprintId): { readonly have: number; readonly need: number } {
  return { have: save.blueprintFragmentProgress[id] ?? 0, need: BLUEPRINTS[id].fragmentsRequired };
}

/**
 * Patch that mounts `weaponId` as Primary. The same weapon can never sit in both
 * hardpoints, so a collision swaps Primary ⇄ Secondary (evolutions travel with them).
 */
export function primaryWeaponPatch(l: PilotLoadout, weaponId: WeaponId): Partial<PilotLoadout> {
  if (l.primaryWeaponId === weaponId) return {};
  if (l.secondaryWeaponId === weaponId) {
    return {
      primaryWeaponId: weaponId,
      primaryEvolutionId: l.secondaryEvolutionId,
      secondaryWeaponId: l.primaryWeaponId,
      secondaryEvolutionId: l.primaryEvolutionId,
    };
  }
  return { primaryWeaponId: weaponId, primaryEvolutionId: null };
}

/** Patch that mounts `weaponId` (or nothing) as Secondary; refuses to duplicate Primary. */
export function secondaryWeaponPatch(l: PilotLoadout, weaponId: WeaponId | null): Partial<PilotLoadout> {
  if (weaponId === l.secondaryWeaponId || weaponId === l.primaryWeaponId) return {};
  return { secondaryWeaponId: weaponId, secondaryEvolutionId: null };
}

/**
 * Patch that equips an Evolution on whichever hardpoint carries its base weapon;
 * if neither does, the base weapon is mounted as Primary first.
 */
export function equipEvolutionPatch(l: PilotLoadout, id: EvolutionId | null, hardpoint?: 'primary' | 'secondary'): Partial<PilotLoadout> {
  if (id === null) {
    return hardpoint === 'secondary' ? { secondaryEvolutionId: null } : { primaryEvolutionId: null };
  }
  const base = EVOLUTIONS[id].baseWeaponId;
  if (l.primaryWeaponId === base && hardpoint !== 'secondary') return { primaryEvolutionId: id };
  if (l.secondaryWeaponId === base) return { secondaryEvolutionId: id };
  return { ...primaryWeaponPatch(l, base), primaryEvolutionId: id };
}

export function isEvolutionEquipped(l: PilotLoadout, id: EvolutionId): boolean {
  return l.primaryEvolutionId === id || l.secondaryEvolutionId === id;
}

/** Every owned (module, tier) combination that fits `slot`, in content order. */
export function ownedModuleOptions(save: SaveLike, slot: ModuleSlot): EquippedModuleSlot[] {
  const out: EquippedModuleSlot[] = [];
  for (const def of Object.values(MODULES)) {
    if (def.slot !== slot) continue;
    for (const tier of MODULE_TIER_ORDER) if (isModuleTierOwned(save, def.id, tier)) out.push({ moduleId: def.id, tier });
  }
  return out;
}

/** Gamepad-friendly slot cycling: NONE → option 0 → option 1 → … → NONE. */
export function nextModuleOption(
  current: EquippedModuleSlot | null,
  options: readonly EquippedModuleSlot[],
): EquippedModuleSlot | null {
  if (options.length === 0) return null;
  if (current === null) return options[0] ?? null;
  const i = options.findIndex((o) => o.moduleId === current.moduleId && o.tier === current.tier);
  return options[i + 1] ?? null;
}
