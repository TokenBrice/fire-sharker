// Fire Sharker v0.2 — pure Hangar view-model rules (no React, no DOM; unit-tested).
//
// These only decide what the UI *offers*; `GameActions` (progression.ts) remains the
// authority and may still refuse (returns false → UI plays `ui_error`).
import type { HangarTabId } from '@app/hudStore';
import type { AirframeId, BlueprintId, EvolutionId, LiveryId, ModuleId, ModuleSlot, ModuleTier, WeaponId } from '@content/types';
import type { EquippedModuleSlot, PilotLoadout, SquadronSaveV2 } from '@content/saveTypes';
import type { KnownContractId } from '@content/contracts';
import { AIRFRAMES, AIRFRAME_UNLOCK_RULES } from '@content/airframes';
import { MASTERY_TREES } from '@content/mastery';
import { EVOLUTIONS } from '@content/weapons';
import { BLUEPRINTS, MODULES } from '@content/modules';
import { MAX_SHIELD_CHARGES_CAP, MODULE_TIER_ORDER, WEAPON_ORDER, formatCount } from '../format';
import { craftableNow } from '../progressModel';

export type CraftState =
  | 'owned'
  | 'craftable'
  | 'insufficient_salvage'
  | 'needs_blueprint'
  | 'needs_previous_tier'
  | 'tier_locked';

export const CRAFT_STATE_LABEL: Readonly<Record<CraftState, string>> = {
  owned: 'OWNED',
  craftable: 'CRAFT',
  insufficient_salvage: 'NOT ENOUGH SALVAGE',
  needs_blueprint: 'REQUIRES BLUEPRINT',
  needs_previous_tier: 'CRAFT PREVIOUS TIER',
  tier_locked: 'TECH TIER LOCKED',
};

type SaveLike = Pick<
  SquadronSaveV2,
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
  if (!tierDef) return 'tier_locked';
  if (isModuleTierOwned(save, id, tier)) return 'owned';
  if (tierDef.techTier > save.techTier) return 'tier_locked';
  if (!hasBlueprint(save, tierDef.blueprintId)) return 'needs_blueprint';
  const prev = MODULE_TIER_ORDER[MODULE_TIER_ORDER.indexOf(tier) - 1];
  if (prev !== undefined && !isModuleTierOwned(save, id, prev)) return 'needs_previous_tier';
  if (save.salvage < tierDef.salvageCost) return 'insufficient_salvage';
  return 'craftable';
}

export type BlueprintState = 'unlocked' | 'exchangeable' | 'collecting' | 'tier_locked';

/**
 * Unlocked blueprints stay `unlocked`; otherwise a blueprint above the squadron's
 * current `techTier` is `tier_locked` (never `exchangeable`), and airframe blueprints
 * are strictly Campaign boss drops (never exchangeable for Fragments).
 */
export function blueprintState(save: SaveLike, id: BlueprintId): BlueprintState {
  if (save.unlockedBlueprints.includes(id)) return 'unlocked';
  const bp = BLUEPRINTS[id];
  if (bp.techTier > save.techTier) return 'tier_locked';
  if (bp.target.kind === 'airframe') return 'collecting';
  return save.blueprintFragments >= bp.fragmentsRequired ? 'exchangeable' : 'collecting';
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

// ─────────────────────────────────────────────────────────────────────────────
// v0.2 Command Deck view-model (inspector subjects, ship stats, ribbons, unlocks)
// ─────────────────────────────────────────────────────────────────────────────

export const AIRFRAME_ORDER: readonly AirframeId[] = ['chassis_balanced', 'chassis_interceptor', 'chassis_gunship', 'chassis_phantom'];

/** Anything the live Inspector can describe (driven by keyboard / gamepad / pointer focus). */
export type HangarSubject =
  | { readonly kind: 'airframe'; readonly id: AirframeId }
  | { readonly kind: 'weapon'; readonly id: WeaponId | null; readonly hardpoint: 'primary' | 'secondary' }
  | { readonly kind: 'evolution'; readonly id: EvolutionId }
  | { readonly kind: 'module'; readonly id: ModuleId; readonly tier: ModuleTier }
  | { readonly kind: 'slot'; readonly slot: ModuleSlot }
  | { readonly kind: 'blueprint'; readonly id: BlueprintId }
  | { readonly kind: 'mastery'; readonly weaponId: WeaponId; readonly nodeIndex: 0 | 1 | 2 | 3 | 4 }
  | { readonly kind: 'rank'; readonly rank: number }
  | { readonly kind: 'preset'; readonly slotIndex: number }
  | { readonly kind: 'livery'; readonly id: LiveryId }
  | { readonly kind: 'contract'; readonly id: KnownContractId };

/**
 * Stable focus key of a subject. Matches `CraftableEntry.focusId` from `progressModel` for evolutions
 * (`evol_*`), module tiers (`mod_*-tier`), blueprints (`bp_*`) and airframes (`chassis_*`).
 */
export function subjectFocusId(s: HangarSubject): string {
  switch (s.kind) {
    case 'airframe':
    case 'evolution':
    case 'blueprint':
      return s.id;
    case 'module':
      return `${s.id}-${s.tier}`;
    case 'weapon':
      return `${s.hardpoint}-${s.id ?? 'none'}`;
    case 'slot':
      return `slot-${s.slot}`;
    case 'mastery':
      return `mastery-${s.weaponId}-${s.nodeIndex}`;
    case 'rank':
      return `rank-${s.rank}`;
    case 'preset':
      return `preset-${s.slotIndex}`;
    case 'livery':
      return `livery-${s.id}`;
    case 'contract':
      return `contract-${s.id}`;
  }
}

export const sameSubject = (a: HangarSubject | null, b: HangarSubject | null): boolean =>
  a === b || (a !== null && b !== null && a.kind === b.kind && subjectFocusId(a) === subjectFocusId(b));

/** Display-only mirror of `resolvePlayerLoadout`'s chassis + module stat math (no @sim import). */
export interface ShipStats {
  readonly moveSpeedFx: number;
  readonly focusSpeedFx: number;
  readonly maxShieldCharges: number;
  readonly startingBombs: number;
  readonly maxBombs: number;
  readonly swapRampTicks: number;
  readonly capacitorRateBonusBps: number;
}

export function shipStats(airframeId: AirframeId, modules: Readonly<Record<ModuleSlot, EquippedModuleSlot | null>>): ShipStats {
  const af = AIRFRAMES[airframeId];
  let moveSpeedFx = af.moveSpeedFx;
  let focusSpeedFx = af.focusSpeedFx;
  let maxShieldCharges = af.maxShieldCharges;
  let maxBombs = af.maxBombs;
  let capacitorRateBonusBps = af.capacitorRateBonusBps;
  for (const slot of Object.keys(modules) as ModuleSlot[]) {
    const eq = modules[slot];
    if (eq === null) continue;
    const def = MODULES[eq.moduleId];
    if (def.slot !== slot) continue;
    const behavior = def.tiers.find((t) => t.tier === eq.tier)?.behavior;
    if (behavior?.kind === 'reinforced_cell') maxShieldCharges += behavior.extraCharges;
    if (eq.tier !== 'prototype') continue;
    for (const d of def.drawbacks) {
      if (d.kind === 'move_speed_bps') {
        moveSpeedFx = Math.round((moveSpeedFx * (10_000 + d.bps)) / 10_000);
        focusSpeedFx = Math.round((focusSpeedFx * (10_000 + d.bps)) / 10_000);
      } else if (d.kind === 'capacitor_rate_bps') capacitorRateBonusBps += d.bps;
      else if (d.kind === 'max_shield_charges') maxShieldCharges += d.delta;
      else if (d.kind === 'max_bombs') maxBombs += d.delta;
    }
  }
  maxBombs = Math.max(1, maxBombs);
  if (airframeId === 'chassis_phantom') {
    maxShieldCharges = 1;
    capacitorRateBonusBps = Math.min(0, capacitorRateBonusBps);
  } else {
    maxShieldCharges = Math.max(1, Math.min(MAX_SHIELD_CHARGES_CAP, maxShieldCharges));
  }
  return {
    moveSpeedFx,
    focusSpeedFx,
    maxShieldCharges,
    startingBombs: Math.min(af.startingBombs, maxBombs),
    maxBombs,
    swapRampTicks: af.swapRampTicks,
    capacitorRateBonusBps,
  };
}

export type StatKey = 'speed' | 'focus' | 'shields' | 'bombs' | 'swap' | 'gauge';

export interface StatRow {
  readonly key: StatKey;
  readonly label: string;
  /** Segment value (fractional; StatBar rounds). Higher is always better. */
  readonly value: number;
  readonly segments: number;
  readonly text: string;
}

const pxPerSecond = (fx: number): number => Math.round((fx * 60) / 256);

/** Human-readable stat rows (SPEED · FOCUS SPEED · SHIELDS · BOMBS · SWAP TIME · GAUGE CHARGE). */
export function shipStatRows(s: ShipStats): StatRow[] {
  const gaugePct = 100 + s.capacitorRateBonusBps / 100;
  return [
    { key: 'speed', label: 'SPEED', value: (s.moveSpeedFx / 768) * 12, segments: 12, text: `${pxPerSecond(s.moveSpeedFx)} PX/S` },
    { key: 'focus', label: 'FOCUS SPEED', value: (s.focusSpeedFx / 384) * 12, segments: 12, text: `${pxPerSecond(s.focusSpeedFx)} PX/S` },
    { key: 'shields', label: 'SHIELDS', value: s.maxShieldCharges, segments: MAX_SHIELD_CHARGES_CAP, text: `${s.maxShieldCharges} MAX` },
    { key: 'bombs', label: 'BOMBS', value: s.maxBombs, segments: 6, text: `${s.startingBombs}/${s.maxBombs}` },
    { key: 'swap', label: 'SWAP TIME', value: 120 / Math.max(1, s.swapRampTicks), segments: 12, text: `${(s.swapRampTicks / 60).toFixed(2)}s` },
    { key: 'gauge', label: 'GAUGE CHARGE', value: gaugePct / 12.5, segments: 12, text: `${Math.round(gaugePct)}%` },
  ];
}

/** −1 worse · 0 same · +1 better (raw, before segment rounding). */
export function statDelta(cur: StatRow, next: StatRow | undefined): -1 | 0 | 1 {
  if (next === undefined) return 0;
  const d = next.value - cur.value;
  return Math.abs(d) < 1e-6 ? 0 : d > 0 ? 1 : -1;
}

export type RibbonTone = 'emerald' | 'cyan' | 'amber' | 'crimson' | 'violet' | 'off';

export interface Ribbon {
  readonly label: string;
  readonly tone: RibbonTone;
}

/** Crisp card state ribbon: EQUIPPED · OWNED · CRAFTABLE · NEED X · NEEDS BLUEPRINT · … */
export function craftRibbon(state: CraftState, equipped: boolean, salvageShort: number): Ribbon {
  switch (state) {
    case 'owned':
      return equipped ? { label: 'EQUIPPED', tone: 'emerald' } : { label: 'OWNED', tone: 'cyan' };
    case 'craftable':
      return { label: 'CRAFTABLE', tone: 'amber' };
    case 'insufficient_salvage':
      return { label: `NEED ${formatCount(salvageShort)}`, tone: 'crimson' };
    case 'needs_blueprint':
      return { label: 'NEEDS BLUEPRINT', tone: 'violet' };
    case 'needs_previous_tier':
      return { label: 'CRAFT PREVIOUS TIER', tone: 'off' };
    case 'tier_locked':
      return { label: 'TECH LOCKED', tone: 'off' };
  }
}

export type AirframeUnlockState = 'unlocked' | 'affordable' | 'locked';

export interface AirframeUnlockInfo {
  readonly state: AirframeUnlockState;
  /** Exact rule from `AIRFRAME_UNLOCK_RULES`. */
  readonly summary: string;
  readonly cost: number;
  readonly currency: 'salvage' | 'fragments' | null;
  readonly have: number;
  readonly needsBlueprint: boolean;
}

type UnlockSave = Pick<SquadronSaveV2, 'salvage' | 'techTier' | 'blueprintFragments' | 'unlockedAirframes' | 'unlockedBlueprints'>;

export function airframeUnlockInfo(save: UnlockSave, id: AirframeId): AirframeUnlockInfo {
  const rule = AIRFRAME_UNLOCK_RULES[id];
  const currency = rule.salvageCost > 0 ? 'salvage' : rule.fragmentCost > 0 ? 'fragments' : null;
  const cost = currency === 'salvage' ? rule.salvageCost : currency === 'fragments' ? rule.fragmentCost : 0;
  const have = currency === 'fragments' ? save.blueprintFragments : save.salvage;
  const needsBlueprint = rule.blueprintId !== null && !save.unlockedBlueprints.includes(rule.blueprintId);
  const needsTechTier = rule.techTier > save.techTier;
  const state: AirframeUnlockState = save.unlockedAirframes.includes(id)
    ? 'unlocked'
    : !needsTechTier && !needsBlueprint && currency !== null && have >= cost
      ? 'affordable'
      : 'locked';
  return { state, summary: rule.summary, cost, currency, have, needsBlueprint };
}

export type MasteryNodeState =
  | 'unlocked'
  | 'unlockable'
  | 'insufficient_salvage'
  | 'insufficient_xp'
  | 'needs_previous';

export function masteryNodeState(
  save: Pick<SquadronSaveV2, 'salvage' | 'weaponMastery'>,
  weaponId: WeaponId,
  nodeIndex: 0 | 1 | 2 | 3 | 4,
): MasteryNodeState {
  const tree = MASTERY_TREES[weaponId];
  const node = tree.nodes[nodeIndex];
  const entry = save.weaponMastery[weaponId];
  if (entry.unlockedNodeIds.includes(node.id)) return 'unlocked';
  if (nodeIndex > 0) {
    const prev = tree.nodes[nodeIndex - 1]!;
    if (!entry.unlockedNodeIds.includes(prev.id)) return 'needs_previous';
  }
  if (entry.xp < node.xpRequired) return 'insufficient_xp';
  if (save.salvage < node.salvageCost) return 'insufficient_salvage';
  return 'unlockable';
}

/** Live "READY" badge counts per Hangar tab, from the shared `craftableNow(save)` selector + Mastery nodes. */
export function readyCountByTab(
  save: Parameters<typeof craftableNow>[0] & { readonly weaponMastery?: SquadronSaveV2['weaponMastery'] },
): Readonly<Record<HangarTabId, number>> {
  const out: Record<HangarTabId, number> = {
    loadout: 0,
    tech_tree: 0,
    evolutions: 0,
    modules: 0,
    blueprints: 0,
    mastery: 0,
    squadron: 0,
  };
  for (const e of craftableNow(save)) out[e.tab] += 1;
  if (save.weaponMastery !== undefined) {
    const ms = { salvage: save.salvage, weaponMastery: save.weaponMastery };
    for (const w of WEAPON_ORDER) {
      for (const idx of [0, 1, 2, 3, 4] as const) {
        if (masteryNodeState(ms, w, idx) === 'unlockable') out.mastery += 1;
      }
    }
  }
  return out;
}

/** Salvage still missing for a craft (0 when affordable). */
export const salvageShort = (save: Pick<SquadronSaveV2, 'salvage'>, cost: number): number => Math.max(0, cost - save.salvage);
