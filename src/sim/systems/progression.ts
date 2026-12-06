/**
 * Progression: persistent-loadout resolution (airframe + 12 modules + evolutions + weapon mastery
 * → immutable sim snapshot), power-budget accounting, in-run 21-card Retrofit offers, and pure
 * Hangar mutations (crafting, mastery unlock, contracts, liveries, loadout presets).
 */
import { AIRFRAME_UNLOCK_RULES } from '@content/airframes';
import { getContractDef } from '@content/contracts';
import { LIVERIES, isLiveryId } from '@content/liveries';
import {
  MASTERY_TREES,
  MAX_MASTERY_BONUS_BPS,
  computeWeaponMasterySummary,
  getMasteryNodeDef,
  isSecondBranchEvolution,
} from '@content/mastery';
import type {
  BankedRunRewards,
  EquippedModuleSlot,
  NamedLoadoutPreset,
  PilotLoadout,
  RetrofitCommand,
  RunMode,
  SquadronSaveV2,
  WeaponMasteryEntry,
} from '@content/saveTypes';
import {
  LOADOUT_FLAG,
  type ActiveAvionicsKind,
  type AirframeId,
  type BlueprintId,
  type ContentRegistry,
  type ContractId,
  type EvolutionId,
  type LiveryId,
  type LoadoutTag,
  type ModuleDef,
  type ModuleId,
  type ModuleSlot,
  type ModuleTier,
  type ModuleTierDef,
  type OrdnanceModuleKind,
  type ResolvedModuleSlot,
  type ResolvedPilotLoadout,
  type RetrofitId,
  type WeaponId,
  type WingmanKind,
} from '@content/types';
import { applyMilestoneUnlocks, presetSlotsForRank, rankFromXp, sanitizeLoadout } from '@content/unlockRules';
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
import { addSalvage } from './economy';

const MODULE_SLOTS: readonly ModuleSlot[] = ['shield_core', 'wingman', 'ordnance', 'avionics'];
const PHANTOM_AIRFRAME = 'chassis_phantom';
/** Hard v1.0 shield charge ceiling across all builds. */
const MAX_SHIELD_CHARGES_V1 = 2;
const RETROFIT_OFFER_SIZE = 3;
const MAX_PRESET_NAME_LEN = 24;
/**
 * Fallback Salvage credited per burned Drop-In Retrofit draft when a pilot has already
 * reached `MAX_RETROFITS_PER_SORTIE` or no eligible cards remain, keeping tick-0 draft
 * chains lossless and deterministic without leaking stale `pendingDrafts`.
 */
export const BURNED_DRAFT_FALLBACK_SALVAGE = 50;

/* ------------------------------------------------------------------ */
/* Loadout resolution                                                  */
/* ------------------------------------------------------------------ */

export interface ResolveLoadoutOpts {
  /** Legacy alias for `primaryMasteryBps`. */
  readonly masteryBps?: number;
  readonly primaryMasteryBps?: number;
  readonly secondaryMasteryBps?: number;
  readonly primaryMasteryFlags?: number;
  readonly secondaryMasteryFlags?: number;
  /** Optional squadron weapon mastery table; explicit BPS/flags override derived values. */
  readonly weaponMastery?: SquadronSaveV2['weaponMastery'];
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
  let grazeCapacitorDrawbackBps = 0;
  let maxShieldCharges = airframe.maxShieldCharges;
  let maxBombs = airframe.maxBombs;
  let moveSpeedFx = airframe.moveSpeedFx;
  let focusSpeedFx = airframe.focusSpeedFx;
  let avionicsCooldownTicks = 0;
  let avionicsCooldownDrawbackTicks = 0;
  let activeKind: ActiveAvionicsKind = 'none';
  let dashTicks = 0;
  let dashSpeedFx = 0;
  let droneFocusDurationTicks = 0;
  let droneFocusResetsWingmanCooldown = false;
  let bombBossDamageCapSub = BOMB_BOSS_DAMAGE_CAP_SUB;
  const verticalDpsBonusBps = 0;
  let empBulletCap = BOMB_EMP_MAX_BULLETS;
  let empSalvagePerBullet = 0;
  let empOrdnanceSalvage = 0;
  let powerRetentionSubProgressBps = 0;
  let powerRetentionDropsShard = false;
  let shatterLockoutTicks = 0;
  let shatterClearsOrdnance = false;
  let shatterRamBoost = false;
  let wingmanKind: WingmanKind = 'none';
  let ordnanceKind: OrdnanceModuleKind = 'none';
  let medalTractorRadiusFx = 0;
  let medalTractorPullMask = 0;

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
    const behavior = moduleTierDef(def, equipped.tier).behavior;
    switch (behavior.kind) {
      case 'graze_siphon':
        flags |= LOADOUT_FLAG.GRAZE_SIPHON;
        break;
      case 'kill_surge':
        break;
      case 'reinforced_cell':
        maxShieldCharges += behavior.extraCharges;
        shatterLockoutTicks = behavior.shatterLockoutTicks;
        shatterClearsOrdnance = behavior.clearsOrdnance;
        shatterRamBoost = behavior.ramBoost;
        break;
      case 'point_defense':
        flags |= LOADOUT_FLAG.POINT_DEFENSE;
        wingmanKind = 'point_defense';
        break;
      case 'flank_turrets':
        flags |= LOADOUT_FLAG.FLANK_TURRETS;
        wingmanKind = 'flank_turrets';
        break;
      case 'micro_missile':
        flags |= LOADOUT_FLAG.MICRO_MISSILE;
        wingmanKind = 'micro_missile';
        break;
      case 'salvage_emp':
        flags |= LOADOUT_FLAG.SALVAGE_EMP;
        ordnanceKind = 'salvage_emp';
        empBulletCap = minInt(behavior.bulletCap, BOMB_EMP_MAX_BULLETS);
        empSalvagePerBullet = behavior.salvagePerBullet;
        empOrdnanceSalvage = behavior.ordnanceSalvage;
        break;
      case 'napalm_barrage':
        ordnanceKind = 'napalm_barrage';
        break;
      case 'afterburner':
        flags |= LOADOUT_FLAG.AFTERBURNER_DASH;
        activeKind = 'afterburner';
        dashTicks = behavior.dashTicks;
        dashSpeedFx = behavior.speedFx;
        avionicsCooldownTicks = behavior.cooldownTicks;
        break;
      case 'power_retention':
        flags |= LOADOUT_FLAG.POWER_RETENTION;
        powerRetentionSubProgressBps = behavior.subProgressRetentionBps;
        powerRetentionDropsShard = behavior.dropsRecoveryShard;
        break;
      case 'medal_tractor':
        flags |= LOADOUT_FLAG.MEDAL_TRACTOR;
        medalTractorRadiusFx = behavior.radiusFx;
        medalTractorPullMask = behavior.pullMask;
        break;
      case 'drone_focus':
        flags |= LOADOUT_FLAG.DRONE_FOCUS;
        activeKind = 'drone_focus';
        droneFocusDurationTicks = behavior.durationTicks;
        droneFocusResetsWingmanCooldown = behavior.resetsWingmanCooldown;
        avionicsCooldownTicks = behavior.cooldownTicks;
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
        case 'graze_capacitor_bps':
          grazeCapacitorDrawbackBps += drawback.bps;
          break;
        case 'bomb_boss_cap_bps':
          bombBossDamageCapSub = scaleBps(bombBossDamageCapSub, maxInt(0, BPS_ONE + drawback.bps));
          break;
        case 'avionics_cooldown_ticks':
          avionicsCooldownDrawbackTicks += drawback.ticks;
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

  avionicsCooldownTicks += avionicsCooldownDrawbackTicks;
  maxBombs = maxInt(1, maxBombs);

  if (loadout.airframeId === PHANTOM_AIRFRAME) {
    maxShieldCharges = 1;
    // Phantom hard-blocks positive Capacitor bonuses while still honoring negative Prototype drawbacks.
    capacitorRateBonusBps = minInt(0, capacitorRateBonusBps);
    flags |= LOADOUT_FLAG.PHANTOM_LOCK;
  } else {
    maxShieldCharges = clampInt(maxShieldCharges, 1, MAX_SHIELD_CHARGES_V1);
  }

  const secondaryUnlocked = (opts.secondaryUnlocked ?? true) && loadout.secondaryWeaponId !== loadout.primaryWeaponId;
  const secondaryWeaponId = secondaryUnlocked ? loadout.secondaryWeaponId : null;

  const derivedPrimary =
    opts.weaponMastery !== undefined
      ? computeWeaponMasterySummary(loadout.primaryWeaponId, opts.weaponMastery[loadout.primaryWeaponId])
      : { bonusBps: 0, flags: 0, hasSecondEvoNode: false };
  const derivedSecondary =
    secondaryWeaponId !== null && opts.weaponMastery !== undefined
      ? computeWeaponMasterySummary(secondaryWeaponId, opts.weaponMastery[secondaryWeaponId])
      : { bonusBps: 0, flags: 0, hasSecondEvoNode: false };

  const primaryMasteryBps = clampInt(
    opts.primaryMasteryBps ?? opts.masteryBps ?? derivedPrimary.bonusBps,
    0,
    MAX_MASTERY_BONUS_BPS,
  );
  const secondaryMasteryBps = clampInt(
    opts.secondaryMasteryBps ?? derivedSecondary.bonusBps,
    0,
    MAX_MASTERY_BONUS_BPS,
  );
  const primaryMasteryFlags = opts.primaryMasteryFlags ?? derivedPrimary.flags;
  const secondaryMasteryFlags = opts.secondaryMasteryFlags ?? derivedSecondary.flags;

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
    weaponMasteryBps: primaryMasteryBps,
    primaryMasteryBps,
    secondaryMasteryBps,
    primaryMasteryFlags,
    secondaryMasteryFlags,
    verticalDpsBonusBps: minInt(verticalDpsBonusBps, MAX_PERM_DPS_BONUS_BPS),
    capacitorRateBonusBps: minInt(capacitorRateBonusBps, MAX_CAPACITOR_BONUS_BPS),
    grazeCapacitorDrawbackBps,
    maxShieldCharges,
    startingBombs: minInt(airframe.startingBombs, maxBombs),
    maxBombs,
    moveSpeedFx,
    focusSpeedFx,
    swapRampTicks: airframe.swapRampTicks,
    avionicsCooldownTicks,
    activeKind,
    dashTicks,
    dashSpeedFx,
    droneFocusDurationTicks,
    droneFocusResetsWingmanCooldown,
    bombBossDamageCapSub,
    empBulletCap,
    empSalvagePerBullet,
    empOrdnanceSalvage,
    powerRetentionSubProgressBps,
    powerRetentionDropsShard,
    shatterLockoutTicks,
    shatterClearsOrdnance,
    shatterRamBoost,
    wingmanKind,
    ordnanceKind,
    medalTractorRadiusFx,
    medalTractorPullMask,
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
  const peakMastery = maxInt(maxInt(resolved.primaryMasteryBps, resolved.secondaryMasteryBps), resolved.weaponMasteryBps);
  return {
    dpsBonusBps: minInt(peakMastery + resolved.verticalDpsBonusBps, MAX_PERM_DPS_BONUS_BPS),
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

function pilotHasEquippedModule(p: PlayerState, moduleId: ModuleId): boolean {
  const lo = p.loadout;
  return (
    lo.shieldCore?.moduleId === moduleId ||
    lo.wingman?.moduleId === moduleId ||
    lo.ordnance?.moduleId === moduleId ||
    lo.avionics?.moduleId === moduleId
  );
}

export function filterEligibleRetrofits(p: PlayerState, mode: RunMode, registry: ContentRegistry): RetrofitId[] {
  const tags = getPilotLoadoutTags(p, mode);
  const eligible: RetrofitId[] = [];
  for (const id of Object.keys(registry.retrofits) as RetrofitId[]) {
    const def = registry.retrofits[id];
    if (p.retrofits.includes(id)) continue;
    if (!def.requires.every((tag) => tags.has(tag))) continue;
    if (def.requiresModuleId !== undefined && !pilotHasEquippedModule(p, def.requiresModuleId)) continue;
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

/** Returns the canonical tick-0 Retrofit draft count for a Drop-In run (2 for Act II, 4 for Act III). */
export function dropInDraftCount(world: WorldState, registry: ContentRegistry): number {
  if (world.rules.kind !== 'drop_in') return 0;
  const sectorDef = registry.sectors[world.timeline.sectorId];
  const actIndex =
    sectorDef !== undefined
      ? sectorDef.actIndex
      : world.rules.startSectorIndex >= 4
        ? 3
        : world.rules.startSectorIndex >= 2
          ? 2
          : 1;
  if (actIndex >= 3) return 4;
  if (actIndex >= 2) return 2;
  return 0;
}

/**
 * Pays clean fallback Salvage for any unopenable remaining Drop-In drafts and clears
 * `pendingDrafts` & `draftTotal` to 0 so no stale draft count ever leaks.
 */
export function burnDraftsToSalvage(world: WorldState): number {
  const offer = world.retrofitOffer;
  const burned = maxInt(0, offer.pendingDrafts);
  const payout = burned * BURNED_DRAFT_FALLBACK_SALVAGE;
  if (payout > 0) addSalvage(world, payout);
  offer.pendingDrafts = 0;
  offer.draftTotal = 0;
  offer.active = false;
  if (world.phase === 'RetrofitOffer') world.phase = 'Playing';
  return payout;
}

/**
 * Initializes `pendingDrafts` & `draftTotal` on a tick-0 Forward Airbase Drop-In start
 * (2 for Act II / S3, 4 for Act III / S5) and opens the first Retrofit offer.
 * Falls back cleanly to `burnDraftsToSalvage` if no eligible cards exist.
 */
export function ensureDropInDraftsStarted(world: WorldState, registry: ContentRegistry): boolean {
  if (
    world.tick !== 0 ||
    world.rules.kind !== 'drop_in' ||
    world.timeline.segmentIndex !== 0 ||
    world.timeline.isBossSegment
  ) {
    return false;
  }
  const offer = world.retrofitOffer;
  if (offer.active) return true;
  if (offer.pickIndex > 0) return false;
  if (offer.pendingDrafts === 0 && offer.draftTotal === 0) {
    const count = dropInDraftCount(world, registry);
    if (count <= 0) return false;
    offer.draftTotal = count;
    offer.pendingDrafts = count;
  }
  if (offer.pendingDrafts > 0) {
    if (openRetrofitOffer(world, registry)) return true;
    burnDraftsToSalvage(world);
  }
  return false;
}

export function applyRetrofitCommand(world: WorldState, cmd: RetrofitCommand, registry: ContentRegistry): boolean {
  const offer = world.retrofitOffer;
  // Replay verification executes tick-0 Drop-In commands before stepWorld(tick 0); ensure Draft 1 is open.
  if (!offer.active && world.tick === 0 && world.rules.kind === 'drop_in') {
    ensureDropInDraftsStarted(world, registry);
  }
  if (!offer.active || offer.confirmed[cmd.pilot]) return false;
  const p = world.players[cmd.pilot];

  if (cmd.action === 'reroll') {
    if (offer.sharedRerollsRemaining <= 0) return false;
    offer.sharedRerollsRemaining -= 1;
    world.players[0].retrofitRerollsRemaining = offer.sharedRerollsRemaining;
    world.players[1].retrofitRerollsRemaining = offer.sharedRerollsRemaining;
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
    if (offer.pendingDrafts > 0) {
      offer.pendingDrafts -= 1;
      if (offer.pendingDrafts > 0) {
        if (!openRetrofitOffer(world, registry)) {
          burnDraftsToSalvage(world);
        }
      } else {
        offer.draftTotal = 0;
      }
    } else {
      offer.draftTotal = 0;
    }
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Hangar crafting, mastery, contracts, liveries & presets (pure)      */
/* ------------------------------------------------------------------ */

function union<T>(a: readonly T[], b: readonly T[]): T[] {
  const out = [...a];
  for (const v of b) if (!out.includes(v)) out.push(v);
  return out;
}

function blueprintUnlocked(save: SquadronSaveV2, blueprintId: BlueprintId | null): boolean {
  return blueprintId === null || save.unlockedBlueprints.includes(blueprintId);
}

export function craftEvolution(save: SquadronSaveV2, evolutionId: EvolutionId, registry: ContentRegistry): SquadronSaveV2 | null {
  const def = registry.evolutions[evolutionId];
  if (
    def.techTier > save.techTier ||
    save.unlockedEvolutions.includes(evolutionId) ||
    save.salvage < def.salvageCost ||
    !blueprintUnlocked(save, def.blueprintId)
  ) {
    return null;
  }
  // 2nd Evolution branch requires Node 2 Weapon Mastery on its base weapon.
  if (isSecondBranchEvolution(evolutionId)) {
    const mastery = computeWeaponMasterySummary(def.baseWeaponId, save.weaponMastery[def.baseWeaponId]);
    if (!mastery.hasSecondEvoNode) return null;
  }
  return {
    ...save,
    salvage: save.salvage - def.salvageCost,
    unlockedEvolutions: [...save.unlockedEvolutions, evolutionId],
  };
}

export function craftModuleTier(
  save: SquadronSaveV2,
  moduleId: ModuleId,
  tier: ModuleTier,
  registry: ContentRegistry,
): SquadronSaveV2 | null {
  const def = registry.modules[moduleId];
  const tierDef = moduleTierDef(def, tier);
  const unlocked = save.unlockedModules[moduleId] ?? [];
  // Tiers are a ladder: Military requires Standard, Prototype requires Military AND Tech Tier 3.
  const previousTierUnlocked = tier === 'standard' || (tier === 'military' ? unlocked.includes('standard') : unlocked.includes('military'));
  const requiredTechTier = tier === 'prototype' ? maxInt(tierDef.techTier, 3) : tierDef.techTier;
  if (
    requiredTechTier > save.techTier ||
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
  save: SquadronSaveV2,
  blueprintId: BlueprintId,
  registry: ContentRegistry,
): SquadronSaveV2 | null {
  const def = registry.blueprints[blueprintId];
  // Airframe blueprints are strictly Campaign Act-boss drops — never purchasable via Fragment Exchange.
  if (
    def.target.kind === 'airframe' ||
    def.techTier > save.techTier ||
    save.unlockedBlueprints.includes(blueprintId) ||
    save.blueprintFragments < def.fragmentsRequired
  ) {
    return null;
  }
  return {
    ...save,
    blueprintFragments: save.blueprintFragments - def.fragmentsRequired,
    unlockedBlueprints: [...save.unlockedBlueprints, blueprintId],
  };
}

/**
 * Pure Hangar airframe unlock using `AIRFRAME_UNLOCK_RULES` (requiring Tech Tier + boss blueprint
 * when specified and deducting `salvageCost` / `fragmentCost`).
 */
export function unlockAirframe(save: SquadronSaveV2, airframeId: AirframeId): SquadronSaveV2 | null {
  if (save.unlockedAirframes.includes(airframeId)) return null;
  const rule = AIRFRAME_UNLOCK_RULES[airframeId];
  if (rule.kind === 'starter') return null;
  if (rule.techTier > save.techTier) return null;
  if (rule.blueprintId !== null && !save.unlockedBlueprints.includes(rule.blueprintId)) return null;
  if (save.salvage < rule.salvageCost || save.blueprintFragments < rule.fragmentCost) return null;
  return {
    ...save,
    salvage: save.salvage - rule.salvageCost,
    blueprintFragments: save.blueprintFragments - rule.fragmentCost,
    unlockedAirframes: [...save.unlockedAirframes, airframeId],
  };
}

/**
 * Unlocks one Weapon Mastery node sequentially once XP threshold & Salvage cost are met.
 * Returns null when invalid, already owned, prerequisite missing, or insufficient XP/Salvage.
 */
export function unlockMasteryNode(
  save: SquadronSaveV2,
  weaponId: WeaponId,
  nodeId: string,
): SquadronSaveV2 | null {
  const tree = MASTERY_TREES[weaponId];
  const node = getMasteryNodeDef(weaponId, nodeId);
  if (node === undefined) return null;
  const entry = save.weaponMastery[weaponId];
  if (entry.unlockedNodeIds.includes(node.id)) return null;
  if (node.index > 0) {
    const prevNode = tree.nodes[node.index - 1]!;
    if (!entry.unlockedNodeIds.includes(prevNode.id)) return null;
  }
  if (entry.xp < node.xpRequired || save.salvage < node.salvageCost) return null;
  return {
    ...save,
    salvage: save.salvage - node.salvageCost,
    weaponMastery: {
      ...save.weaponMastery,
      [weaponId]: {
        xp: entry.xp,
        unlockedNodeIds: [...entry.unlockedNodeIds, node.id],
      },
    },
  };
}

/**
 * Arms a Challenge Contract by charging its non-refundable Salvage entry fee once.
 * Rejects unknown, already-completed, already-armed, or unaffordable contracts.
 */
export function armContract(save: SquadronSaveV2, contractId: ContractId): SquadronSaveV2 | null {
  const def = getContractDef(contractId);
  if (def === undefined) return null;
  if (save.contracts.completedIds.includes(def.id)) return null;
  if (save.contracts.armedId === def.id) return null;
  if (save.salvage < def.entryFeeSalvage) return null;
  return {
    ...save,
    salvage: save.salvage - def.entryFeeSalvage,
    contracts: {
      ...save.contracts,
      armedId: def.id,
    },
  };
}

/** Purchases a cosmetic Squadron Livery for Salvage (0 combat impact). */
export function purchaseLivery(save: SquadronSaveV2, liveryId: LiveryId): SquadronSaveV2 | null {
  if (!isLiveryId(liveryId)) return null;
  const def = LIVERIES[liveryId];
  if (save.unlockedLiveries.includes(liveryId)) return null;
  if (def.salvageCost <= 0 || save.salvage < def.salvageCost) return null;
  return {
    ...save,
    salvage: save.salvage - def.salvageCost,
    unlockedLiveries: [...save.unlockedLiveries, liveryId],
  };
}

/** Equips an unlocked cosmetic Squadron Livery for pilot 0 (1P) or 1 (2P). */
export function equipLivery(save: SquadronSaveV2, pilot: 0 | 1, liveryId: LiveryId): SquadronSaveV2 | null {
  if (!isLiveryId(liveryId)) return null;
  if (!save.unlockedLiveries.includes(liveryId)) return null;
  const next: readonly [LiveryId, LiveryId] =
    pilot === 0 ? [liveryId, save.equippedLiveries[1]] : [save.equippedLiveries[0], liveryId];
  return {
    ...save,
    equippedLiveries: next,
  };
}

function parsePresetSlotIndex(id: string): number {
  const match = /^preset_(\d+)$/.exec(id);
  if (match === null) return Number.MAX_SAFE_INTEGER;
  return Number.parseInt(match[1]!, 10) - 1;
}

/** Saves a sanitized named loadout preset into `slotIndex` within Squadron Rank capacity. */
export function saveLoadoutPreset(
  save: SquadronSaveV2,
  slotIndex: number,
  name: string,
  loadout: PilotLoadout,
  registry?: Pick<ContentRegistry, 'airframes' | 'weapons' | 'evolutions' | 'modules'>,
): SquadronSaveV2 | null {
  const maxSlots = presetSlotsForRank(rankFromXp(save.squadronXp));
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= maxSlots) return null;
  const presetId = `preset_${slotIndex + 1}`;
  const trimmed = name.trim().slice(0, MAX_PRESET_NAME_LEN);
  const finalName = trimmed.length > 0 ? trimmed : `PRESET ${slotIndex + 1}`;
  const sanitized = sanitizeLoadout(save, loadout, registry);
  const entry: NamedLoadoutPreset = { id: presetId, name: finalName, loadout: sanitized };
  const next = [...save.loadoutPresets];
  const existingIdx = next.findIndex((p) => p.id === presetId);
  if (existingIdx >= 0) {
    next[existingIdx] = entry;
  } else {
    next.push(entry);
  }
  next.sort((a, b) => parsePresetSlotIndex(a.id) - parsePresetSlotIndex(b.id));
  return {
    ...save,
    loadoutPresets: next.slice(0, maxSlots),
  };
}

/** Applies a saved named loadout preset (by canonical id or 0-based slot index) to pilot 0 or 1, re-sanitized. */
export function applyLoadoutPreset(
  save: SquadronSaveV2,
  pilot: 0 | 1,
  presetIdOrIndex: string | number,
  registry?: Pick<ContentRegistry, 'airframes' | 'weapons' | 'evolutions' | 'modules'>,
): SquadronSaveV2 | null {
  const maxSlots = presetSlotsForRank(rankFromXp(save.squadronXp));
  if (maxSlots <= 0) return null;
  let found: NamedLoadoutPreset | undefined;
  if (typeof presetIdOrIndex === 'number') {
    if (!Number.isInteger(presetIdOrIndex) || presetIdOrIndex < 0 || presetIdOrIndex >= maxSlots) return null;
    const canonicalId = `preset_${presetIdOrIndex + 1}`;
    found = save.loadoutPresets.find((p) => p.id === canonicalId);
  } else {
    const slotIdx = parsePresetSlotIndex(presetIdOrIndex);
    if (slotIdx !== Number.MAX_SAFE_INTEGER && (slotIdx < 0 || slotIdx >= maxSlots)) return null;
    found = save.loadoutPresets.find((p) => p.id === presetIdOrIndex);
  }
  if (found === undefined) return null;
  const sanitized = sanitizeLoadout(save, found.loadout, registry);
  return pilot === 0
    ? { ...save, p1Loadout: sanitized }
    : { ...save, p2Loadout: sanitized };
}

/** Credits banked run rewards and sortie stats; `updatedAtIso` is left for the platform layer to stamp. */
export function applyDebriefPayout(
  save: SquadronSaveV2,
  rewards: BankedRunRewards,
  statsUpdate: { mode: RunMode; score: number; sector1Ticks: number | null; fullDismantled: boolean },
): SquadronSaveV2 {
  const progress: Partial<Record<BlueprintId, number>> = { ...save.blueprintFragmentProgress };
  for (const id of Object.keys(rewards.blueprintFragmentProgress) as BlueprintId[]) {
    const gain = rewards.blueprintFragmentProgress[id] ?? 0;
    if (gain > 0) progress[id] = (progress[id] ?? 0) + gain;
  }
  const emptyMastery: WeaponMasteryEntry = { xp: 0, unlockedNodeIds: [] };
  const mastery: Record<WeaponId, WeaponMasteryEntry> = {
    wpn_spread: { ...save.weaponMastery.wpn_spread },
    wpn_flame: { ...save.weaponMastery.wpn_flame },
    wpn_beam: { ...save.weaponMastery.wpn_beam },
    wpn_seeker: { ...(save.weaponMastery.wpn_seeker ?? emptyMastery) },
    wpn_rail: { ...(save.weaponMastery.wpn_rail ?? emptyMastery) },
  };
  if (rewards.weaponMasteryXp !== undefined) {
    for (const id of Object.keys(rewards.weaponMasteryXp) as WeaponId[]) {
      const gain = rewards.weaponMasteryXp[id] ?? 0;
      if (gain > 0 && mastery[id] !== undefined) {
        mastery[id] = { ...mastery[id], xp: mastery[id].xp + gain };
      }
    }
  }
  const completedContracts = union(save.contracts.completedIds, rewards.completedContractIds ?? []);
  const armedId =
    save.contracts.armedId !== null && completedContracts.includes(save.contracts.armedId)
      ? null
      : save.contracts.armedId;

  const contractLiveries: LiveryId[] = [];
  for (const cid of rewards.completedContractIds ?? []) {
    const cdef = getContractDef(cid);
    if (cdef !== undefined && cdef.rewardLiveryId !== null) contractLiveries.push(cdef.rewardLiveryId);
  }
  const unlockedLiveries =
    contractLiveries.length > 0 ? union(save.unlockedLiveries, contractLiveries) : save.unlockedLiveries;

  const prevBestSector1 = save.stats.bestSector1Ticks;
  const bestSector1Ticks =
    statsUpdate.sector1Ticks === null
      ? prevBestSector1
      : prevBestSector1 === null
        ? statsUpdate.sector1Ticks
        : minInt(prevBestSector1, statsUpdate.sector1Ticks);
  const bestSectorTicks =
    bestSector1Ticks === null
      ? { ...save.bestSectorTicks }
      : { ...save.bestSectorTicks, sec_1_emerald_foothills: bestSector1Ticks };
  const solo = statsUpdate.mode === 'solo';
  return applyMilestoneUnlocks({
    ...save,
    salvage: save.salvage + rewards.salvage,
    squadronXp: save.squadronXp + rewards.squadronXp,
    blueprintFragments: save.blueprintFragments + rewards.blueprintFragments,
    blueprintFragmentProgress: progress,
    unlockedBlueprints: union(save.unlockedBlueprints, rewards.newBlueprints),
    clearedBossIds: union(save.clearedBossIds, rewards.clearedBossIds),
    reachedBossIds: union(save.reachedBossIds, rewards.reachedBossIds),
    weaponMastery: mastery,
    unlockedLiveries,
    contracts: { armedId, completedIds: completedContracts },
    bestSectorTicks,
    threatRankUnlocked: save.threatRankUnlocked || rewards.trueClear === true,
    stats: {
      totalSorties: save.stats.totalSorties + 1,
      bestScoreSolo: solo ? maxInt(save.stats.bestScoreSolo, statsUpdate.score) : save.stats.bestScoreSolo,
      bestScoreCoop: solo ? save.stats.bestScoreCoop : maxInt(save.stats.bestScoreCoop, statsUpdate.score),
      bestSector1Ticks,
      totalFullDismantles: save.stats.totalFullDismantles + (statsUpdate.fullDismantled ? 1 : 0),
    },
  });
}
