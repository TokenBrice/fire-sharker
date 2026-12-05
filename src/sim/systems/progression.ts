/**
 * Progression: persistent-loadout resolution (airframe + modules + evolutions → immutable
 * sim snapshot), power-budget accounting, in-run Retrofit offers, and pure Hangar crafting.
 */
import { AIRFRAME_UNLOCK_RULES, applyAirframeAutoUnlocks } from '@content/airframes';
import { SLICE_UNLOCK_SECONDARY, V01B_PLAYABLE_EVOLUTIONS, V01B_PLAYABLE_MODULES } from '@content/modules';
import type { BankedRunRewards, EquippedModuleSlot, PilotLoadout, RetrofitCommand, RunMode, SquadronSaveV1 } from '@content/saveTypes';
import {
  LOADOUT_FLAG,
  type AirframeId,
  type BlueprintId,
  type ContentRegistry,
  type EvolutionId,
  type LoadoutTag,
  type ModuleDef,
  type ModuleId,
  type ModuleSlot,
  type ModuleTier,
  type ModuleTierDef,
  type ResolvedModuleSlot,
  type ResolvedPilotLoadout,
  type RetrofitId,
  type WeaponId,
} from '@content/types';
import {
  BOMB_BOSS_DAMAGE_CAP_SUB,
  BOMB_EMP_MAX_BULLETS,
  BPS_ONE,
  MAX_CAPACITOR_BONUS_BPS,
  MAX_PERM_DPS_BONUS_BPS,
  MAX_RETROFITS_PER_SORTIE,
} from '@sim/constants';
import { clampInt, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { LOOT_RNG_SALT, createRng, hash32, nextInt } from '@sim/math/rng';
import { pushEvent } from '@sim/state/events';
import type { PlayerState, WorldState } from '@sim/state/world';

const MODULE_SLOTS: readonly ModuleSlot[] = ['shield_core', 'wingman', 'ordnance', 'avionics'];
const PHANTOM_AIRFRAME = 'chassis_phantom';
/** Hangar mastery is capped at +15% before the global permanent DPS clamp. */
const MAX_MASTERY_BONUS_BPS = 1_500;
/** Prototype Salvage EMP cuts the bomb boss damage cap to 60% (36_000 SubHp). */
const PROTO_SALVAGE_EMP_BOSS_CAP_SUB = 36_000;
const RETROFIT_OFFER_SIZE = 3;

/* ------------------------------------------------------------------ */
/* Loadout resolution                                                  */
/* ------------------------------------------------------------------ */

export interface ResolveLoadoutOpts {
  readonly masteryBps?: number;
  readonly secondaryUnlocked?: boolean;
}

function moduleTierDef(def: ModuleDef, tier: ModuleTier): ModuleTierDef {
  return tier === 'standard' ? def.tiers[0] : tier === 'military' ? def.tiers[1] : def.tiers[2];
}

/** An evolution only resolves when it is bound to the weapon it is equipped on. */
function resolveEvolution(evolutionId: EvolutionId | null, weaponId: WeaponId | null, registry: ContentRegistry): EvolutionId | null {
  if (evolutionId === null || weaponId === null) return null;
  return registry.evolutions[evolutionId].baseWeaponId === weaponId ? evolutionId : null;
}

function resolvedSlots(loadout: ResolvedPilotLoadout): readonly (ResolvedModuleSlot | null)[] {
  return [loadout.shieldCore, loadout.wingman, loadout.ordnance, loadout.avionics];
}

export function resolvePlayerLoadout(
  loadout: PilotLoadout,
  registry: ContentRegistry,
  opts: ResolveLoadoutOpts = {},
): ResolvedPilotLoadout {
  const airframe = registry.airframes[loadout.airframeId];

  let flags = 0;
  let capacitorRateBonusBps = airframe.capacitorRateBonusBps;
  let maxShieldCharges = airframe.maxShieldCharges;
  let maxBombs = airframe.maxBombs;
  let moveSpeedFx = airframe.moveSpeedFx;
  let focusSpeedFx = airframe.focusSpeedFx;
  let avionicsCooldownTicks = 0;
  let bombBossDamageCapSub = BOMB_BOSS_DAMAGE_CAP_SUB;
  // No v0.1 content grants a permanent vertical-progression DPS bonus; reserved (clamped) for the Hangar.
  let verticalDpsBonusBps = 0;
  let empBulletCap = BOMB_EMP_MAX_BULLETS;
  // A module equipped in the wrong slot (malformed save) is ignored entirely, never stacked.
  const resolvedModules: Record<ModuleSlot, EquippedModuleSlot | null> = { ...loadout.modules };

  for (const slot of MODULE_SLOTS) {
    const equipped = loadout.modules[slot];
    if (equipped === null) continue;
    const def: ModuleDef | undefined = registry.modules[equipped.moduleId];
    if (def === undefined || def.slot !== slot) {
      resolvedModules[slot] = null;
      continue;
    }
    const effect = moduleTierDef(def, equipped.tier).effect;
    switch (effect.kind) {
      case 'graze_siphon':
        flags |= LOADOUT_FLAG.GRAZE_SIPHON;
        break;
      case 'reinforced_cell':
        maxShieldCharges += effect.extraCharges;
        if (equipped.tier === 'prototype') flags |= LOADOUT_FLAG.REINFORCED_PROTO;
        break;
      case 'point_defense':
        flags |= LOADOUT_FLAG.POINT_DEFENSE;
        break;
      case 'salvage_emp':
        flags |= LOADOUT_FLAG.SALVAGE_EMP;
        empBulletCap = effect.bulletCap;
        if (equipped.tier === 'prototype') bombBossDamageCapSub = PROTO_SALVAGE_EMP_BOSS_CAP_SUB;
        break;
      case 'afterburner':
        flags |= LOADOUT_FLAG.AFTERBURNER_DASH;
        avionicsCooldownTicks = effect.cooldownTicks;
        break;
      case 'power_retention':
        flags |= LOADOUT_FLAG.POWER_RETENTION;
        break;
    }
    // Drawbacks apply only while the Prototype tier is equipped.
    if (equipped.tier !== 'prototype') continue;
    for (const drawback of def.drawbacks) {
      switch (drawback.kind) {
        case 'move_speed_bps':
          moveSpeedFx = scaleBps(moveSpeedFx, BPS_ONE + drawback.bps);
          focusSpeedFx = scaleBps(focusSpeedFx, BPS_ONE + drawback.bps);
          break;
        case 'capacitor_rate_bps':
          capacitorRateBonusBps += drawback.bps;
          break;
        case 'avionics_cooldown_ticks':
          avionicsCooldownTicks += drawback.ticks;
          break;
        case 'max_shield_charges':
          maxShieldCharges += drawback.delta;
          break;
        case 'max_bombs':
          maxBombs += drawback.delta;
          break;
      }
    }
  }

  if (loadout.airframeId === PHANTOM_AIRFRAME) {
    maxShieldCharges = 1;
    capacitorRateBonusBps = 0;
    flags |= LOADOUT_FLAG.PHANTOM_LOCK;
  }

  const secondaryUnlocked = (opts.secondaryUnlocked ?? SLICE_UNLOCK_SECONDARY) && loadout.secondaryWeaponId !== loadout.primaryWeaponId;
  const secondaryWeaponId = secondaryUnlocked ? loadout.secondaryWeaponId : null;

  return {
    airframeId: loadout.airframeId,
    primaryWeaponId: loadout.primaryWeaponId,
    primaryEvolutionId: resolveEvolution(loadout.primaryEvolutionId, loadout.primaryWeaponId, registry),
    secondaryWeaponId,
    secondaryEvolutionId: resolveEvolution(loadout.secondaryEvolutionId, secondaryWeaponId, registry),
    shieldCore: resolvedModules.shield_core,
    wingman: resolvedModules.wingman,
    ordnance: resolvedModules.ordnance,
    avionics: resolvedModules.avionics,
    weaponMasteryBps: clampInt(opts.masteryBps ?? 0, 0, MAX_MASTERY_BONUS_BPS),
    verticalDpsBonusBps: minInt(verticalDpsBonusBps, MAX_PERM_DPS_BONUS_BPS),
    capacitorRateBonusBps: minInt(capacitorRateBonusBps, MAX_CAPACITOR_BONUS_BPS),
    maxShieldCharges,
    startingBombs: airframe.startingBombs,
    maxBombs,
    moveSpeedFx,
    focusSpeedFx,
    swapRampTicks: airframe.swapRampTicks,
    avionicsCooldownTicks,
    bombBossDamageCapSub,
    empBulletCap,
    shatterLockoutTicks: 0,
    flags,
  };
}

export interface LoadoutPowerBudget {
  readonly dpsBonusBps: number;
  readonly maxDpsBonusBps: number;
  readonly capacitorBonusBps: number;
  readonly maxCapacitorBonusBps: number;
  readonly maxShieldCharges: number;
  readonly hasDrawbackPrototype: boolean;
}

export function computeLoadoutPowerBudget(resolved: ResolvedPilotLoadout): LoadoutPowerBudget {
  return {
    dpsBonusBps: minInt(resolved.weaponMasteryBps + resolved.verticalDpsBonusBps, MAX_PERM_DPS_BONUS_BPS),
    maxDpsBonusBps: MAX_PERM_DPS_BONUS_BPS,
    capacitorBonusBps: minInt(resolved.capacitorRateBonusBps, MAX_CAPACITOR_BONUS_BPS),
    maxCapacitorBonusBps: MAX_CAPACITOR_BONUS_BPS,
    maxShieldCharges: resolved.maxShieldCharges,
    hasDrawbackPrototype: resolvedSlots(resolved).some((slot) => slot !== null && slot.tier === 'prototype'),
  };
}

/* ------------------------------------------------------------------ */
/* Loadout tags & Retrofit eligibility                                 */
/* ------------------------------------------------------------------ */

export function getPilotLoadoutTags(p: PlayerState, mode: RunMode): ReadonlySet<LoadoutTag> {
  const tags = new Set<LoadoutTag>();
  const lo = p.loadout;
  tags.add(lo.airframeId);
  tags.add(lo.primaryWeaponId);
  if (lo.primaryEvolutionId !== null) tags.add(lo.primaryEvolutionId);
  if (lo.secondaryWeaponId !== null) {
    tags.add(lo.secondaryWeaponId);
    tags.add('has_secondary');
  }
  if (lo.secondaryEvolutionId !== null) tags.add(lo.secondaryEvolutionId);
  if (lo.shieldCore !== null) tags.add('has_shield_core');
  if (lo.wingman !== null) tags.add('has_wingman');
  if (lo.ordnance !== null) tags.add('has_ordnance_mod');
  if (lo.avionics !== null) tags.add('has_active_avionics');
  if (mode === 'coop') tags.add('mode_coop');
  return tags;
}

export function filterEligibleRetrofits(p: PlayerState, mode: RunMode, registry: ContentRegistry): RetrofitId[] {
  const tags = getPilotLoadoutTags(p, mode);
  const eligible: RetrofitId[] = [];
  for (const id of Object.keys(registry.retrofits) as RetrofitId[]) {
    const def = registry.retrofits[id];
    if (p.retrofits.includes(id) || !def.requires.every((tag) => tags.has(tag))) continue;
    eligible.push(id);
  }
  return eligible;
}

/** Weighted selection without replacement over the pilot's eligible pool, seeded per (offer, pilot, reroll). */
function rollRetrofitOptions(world: WorldState, pilot: 0 | 1, registry: ContentRegistry): RetrofitId[] {
  const offer = world.retrofitOffer;
  const pool = filterEligibleRetrofits(world.players[pilot], world.mode, registry);
  const rng = createRng(hash32(world.runSeed, offer.pickIndex, pilot, offer.rerollCounts[pilot]), LOOT_RNG_SALT);
  const picked: RetrofitId[] = [];
  while (picked.length < RETROFIT_OFFER_SIZE && pool.length > 0) {
    let total = 0;
    for (const id of pool) total += registry.retrofits[id].weight;
    if (total <= 0) break;
    let roll = nextInt(rng, total);
    let index = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      roll -= registry.retrofits[pool[i] as RetrofitId].weight;
      if (roll < 0) {
        index = i;
        break;
      }
    }
    const chosen = pool[index] as RetrofitId;
    picked.push(chosen);
    pool[index] = pool[pool.length - 1] as RetrofitId;
    pool.pop();
  }
  return picked;
}

function canReceiveRetrofitOffer(p: PlayerState): boolean {
  return p.active && p.status === 'Alive' && p.retrofits.length < MAX_RETROFITS_PER_SORTIE;
}

export function openRetrofitOffer(world: WorldState, registry: ContentRegistry): boolean {
  if (!world.players.some(canReceiveRetrofitOffer)) return false;

  const offer = world.retrofitOffer;
  world.phase = 'RetrofitOffer';
  offer.active = true;
  offer.pickIndex += 1;
  offer.confirmed = [false, false];
  offer.chosen = [null, null];
  offer.rerollCounts = [0, 0];

  for (const pilot of [0, 1] as const) {
    // Ineligible pilots auto-confirm so co-op can never deadlock on a missing input.
    if (!canReceiveRetrofitOffer(world.players[pilot])) {
      offer.confirmed[pilot] = true;
      offer.options[pilot] = [];
      continue;
    }
    offer.options[pilot] = rollRetrofitOptions(world, pilot, registry);
    if (offer.options[pilot].length === 0) offer.confirmed[pilot] = true;
  }

  if (offer.confirmed[0] && offer.confirmed[1]) {
    offer.active = false;
    world.phase = 'Playing';
    return false;
  }
  pushEvent(world.events, 'retrofit_offer_opened', world.tick);
  return true;
}

export function applyRetrofitCommand(world: WorldState, cmd: RetrofitCommand, registry: ContentRegistry): boolean {
  const offer = world.retrofitOffer;
  if (!offer.active || offer.confirmed[cmd.pilot]) return false;
  const p = world.players[cmd.pilot];

  if (cmd.action === 'reroll') {
    if (p.retrofitRerollsRemaining <= 0) return false;
    p.retrofitRerollsRemaining -= 1;
    offer.rerollCounts[cmd.pilot] += 1;
    offer.options[cmd.pilot] = rollRetrofitOptions(world, cmd.pilot, registry);
    return true;
  }

  const index = cmd.action === 'pick_0' ? 0 : cmd.action === 'pick_1' ? 1 : 2;
  const choice = offer.options[cmd.pilot][index];
  if (choice === undefined || p.retrofits.includes(choice)) return false;
  p.retrofits.push(choice);
  offer.chosen[cmd.pilot] = choice;
  offer.confirmed[cmd.pilot] = true;
  const e = pushEvent(world.events, 'retrofit_selected', world.tick, cmd.pilot);
  if (e !== null) e.kind = choice;

  if (offer.confirmed[0] && offer.confirmed[1]) {
    offer.active = false;
    world.phase = 'Playing';
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Hangar crafting (pure)                                              */
/* ------------------------------------------------------------------ */

function union<T>(a: readonly T[], b: readonly T[]): T[] {
  const out = [...a];
  for (const v of b) if (!out.includes(v)) out.push(v);
  return out;
}

function blueprintUnlocked(save: SquadronSaveV1, blueprintId: BlueprintId | null): boolean {
  return blueprintId === null || save.unlockedBlueprints.includes(blueprintId);
}

export function craftEvolution(save: SquadronSaveV1, evolutionId: EvolutionId, registry: ContentRegistry): SquadronSaveV1 | null {
  const def = registry.evolutions[evolutionId];
  if (
    !V01B_PLAYABLE_EVOLUTIONS.has(evolutionId) ||
    def.techTier > save.techTier ||
    save.unlockedEvolutions.includes(evolutionId) ||
    save.salvage < def.salvageCost ||
    !blueprintUnlocked(save, def.blueprintId)
  ) {
    return null;
  }
  return {
    ...save,
    salvage: save.salvage - def.salvageCost,
    unlockedEvolutions: [...save.unlockedEvolutions, evolutionId],
  };
}

export function craftModuleTier(
  save: SquadronSaveV1,
  moduleId: ModuleId,
  tier: ModuleTier,
  registry: ContentRegistry,
): SquadronSaveV1 | null {
  const def = registry.modules[moduleId];
  const tierDef = moduleTierDef(def, tier);
  const unlocked = save.unlockedModules[moduleId] ?? [];
  // Tiers are a ladder: Military requires Standard, Prototype requires Military.
  const previousTierUnlocked = tier === 'standard' || (tier === 'military' ? unlocked.includes('standard') : unlocked.includes('military'));
  if (
    !V01B_PLAYABLE_MODULES.has(moduleId) ||
    !previousTierUnlocked ||
    unlocked.includes(tier) ||
    save.salvage < tierDef.salvageCost ||
    !blueprintUnlocked(save, tierDef.blueprintId)
  ) {
    return null;
  }
  return {
    ...save,
    salvage: save.salvage - tierDef.salvageCost,
    unlockedModules: { ...save.unlockedModules, [moduleId]: [...unlocked, tier] },
  };
}

export function unlockBlueprintWithFragments(
  save: SquadronSaveV1,
  blueprintId: BlueprintId,
  registry: ContentRegistry,
): SquadronSaveV1 | null {
  const def = registry.blueprints[blueprintId];
  const playable = def.target.kind === 'module' ? V01B_PLAYABLE_MODULES.has(def.target.moduleId) : V01B_PLAYABLE_EVOLUTIONS.has(def.target.evolutionId);
  if (!playable || save.unlockedBlueprints.includes(blueprintId) || save.blueprintFragments < def.fragmentsRequired) return null;
  return {
    ...save,
    blueprintFragments: save.blueprintFragments - def.fragmentsRequired,
    unlockedBlueprints: [...save.unlockedBlueprints, blueprintId],
  };
}

/**
 * Pure Hangar airframe unlock using `AIRFRAME_UNLOCK_RULES` (deducting `salvageCost`
 * and/or `fragmentCost` when locked and affordable).
 */
export function unlockAirframe(save: SquadronSaveV1, airframeId: AirframeId): SquadronSaveV1 | null {
  if (save.unlockedAirframes.includes(airframeId)) return null;
  const rule = AIRFRAME_UNLOCK_RULES[airframeId];
  if (rule.kind === 'starter' || (rule.salvageCost <= 0 && rule.fragmentCost <= 0)) return null;
  if (save.salvage < rule.salvageCost || save.blueprintFragments < rule.fragmentCost) return null;
  return {
    ...save,
    salvage: save.salvage - rule.salvageCost,
    blueprintFragments: save.blueprintFragments - rule.fragmentCost,
    unlockedAirframes: [...save.unlockedAirframes, airframeId],
  };
}

/** Credits banked run rewards and sortie stats; `updatedAtIso` is left for the platform layer to stamp. */
export function applyDebriefPayout(
  save: SquadronSaveV1,
  rewards: BankedRunRewards,
  statsUpdate: { mode: RunMode; score: number; sector1Ticks: number | null; fullDismantled: boolean },
): SquadronSaveV1 {
  const progress: Partial<Record<BlueprintId, number>> = { ...save.blueprintFragmentProgress };
  for (const id of Object.keys(rewards.blueprintFragmentProgress) as BlueprintId[]) {
    const gain = rewards.blueprintFragmentProgress[id] ?? 0;
    if (gain > 0) progress[id] = (progress[id] ?? 0) + gain;
  }
  const prevBestSector1 = save.stats.bestSector1Ticks;
  const bestSector1Ticks =
    statsUpdate.sector1Ticks === null
      ? prevBestSector1
      : prevBestSector1 === null
        ? statsUpdate.sector1Ticks
        : minInt(prevBestSector1, statsUpdate.sector1Ticks);
  const solo = statsUpdate.mode === 'solo';
  return applyAirframeAutoUnlocks({
    ...save,
    salvage: save.salvage + rewards.salvage,
    squadronXp: save.squadronXp + rewards.squadronXp,
    blueprintFragments: save.blueprintFragments + rewards.blueprintFragments,
    blueprintFragmentProgress: progress,
    unlockedBlueprints: union(save.unlockedBlueprints, rewards.newBlueprints),
    clearedBossIds: union(save.clearedBossIds, rewards.clearedBossIds),
    reachedBossIds: union(save.reachedBossIds, rewards.reachedBossIds),
    stats: {
      totalSorties: save.stats.totalSorties + 1,
      bestScoreSolo: solo ? maxInt(save.stats.bestScoreSolo, statsUpdate.score) : save.stats.bestScoreSolo,
      bestScoreCoop: solo ? save.stats.bestScoreCoop : maxInt(save.stats.bestScoreCoop, statsUpdate.score),
      bestSector1Ticks,
      totalFullDismantles: save.stats.totalFullDismantles + (statsUpdate.fullDismantled ? 1 : 0),
    },
  });
}
