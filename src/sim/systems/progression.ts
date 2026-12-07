/**
 * Progression: persistent-loadout resolution (airframe + 12 modules + evolutions + weapon mastery
 * → immutable sim snapshot), power-budget accounting, in-run 21-card Retrofit offers, and pure
 * Hangar mutations (crafting, mastery unlock, contracts, liveries, loadout presets).
 */
import { AIRFRAME_SALVAGE_COSTS, AIRFRAME_UNLOCK_RULES } from '@content/airframes';
import {
  BOONS,
  CORE_BOON_ORDER,
  HAMMERS,
  getEligibleDuoIds,
  getHammersForWeapon,
  isBoonId,
  isHammerId,
} from '@content/boons';
import { getContractDef } from '@content/contracts';
import { LIVERIES, isLiveryId } from '@content/liveries';
import {
  MASTERY_TREES,
  MAX_MASTERY_BONUS_BPS,
  computeWeaponMasterySummary,
  getMasteryNodeDef,
  isSecondBranchEvolution,
} from '@content/mastery';
import { MIRROR_NODES, getMirrorNodeCost } from '@content/mirror';
import type {
  BankedRunRewards,
  EquippedModuleSlot,
  NamedLoadoutPreset,
  PilotLoadout,
  PilotLoadoutV3,
  RetrofitCommand,
  RunMode,
  SquadronSaveV2,
  SquadronSaveV3,
  WeaponMasteryEntry,
} from '@content/saveTypes';
import {
  LOADOUT_FLAG,
  PAR_BUILD_BY_SECTOR,
  PICKUP_PULL_MASK,
  type ActiveAvionicsKind,
  type AirframeId,
  type BlueprintId,
  type BoonId,
  type BoonRarity,
  type ContentRegistry,
  type ContractId,
  type DraftKind,
  type DraftOption,
  type EvolutionId,
  type LiveryId,
  type LoadoutTag,
  type MirrorNodeId,
  type ModuleDef,
  type ModuleId,
  type ModuleSlot,
  type ModuleTier,
  type ModuleTierDef,
  type OrdnanceModuleKind,
  type ResolvedModuleSlot,
  type ResolvedPilotLoadout,
  type RetrofitId,
  type SponsorId,
  type WeaponId,
  type WingmanKind,
} from '@content/types';
import { resolveSectorDef } from '@content/types';
import {
  applyMilestoneUnlocks,
  applyMilestoneUnlocksV3,
  presetSlotsForRank,
  rankFromXp,
  sanitizeLoadout,
} from '@content/unlockRules';
import {
  BASE_STARTING_LIVES,
  BOMB_BOSS_DAMAGE_CAP_SUB,
  BOMB_EMP_MAX_BULLETS,
  BPS_ONE,
  MAX_BOONS_PER_PILOT,
  MAX_CAPACITOR_BONUS_BPS,
  MAX_PERM_DPS_BONUS_BPS,
  MAX_RETROFITS_PER_SORTIE,
  MIN_CHARGE_RECHARGE_TICKS,
  MIN_CHARGE_RECHARGE_TICKS_V4,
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
  // Volt-Seeker hard tradeoff: NO BOMBS - the bay is locked to 0/0 regardless of chassis or modules.
  if (loadout.primaryWeaponId === 'wpn_seeker') maxBombs = 0;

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

/* ------------------------------------------------------------------ */
/* v0.4 Mirror of Night V3 bit-packing & loadout resolution            */
/* ------------------------------------------------------------------ */

/** Upper bits of `ResolvedPilotLoadout.flags` (bits 16..29, disjoint from LOADOUT_FLAG 0..12). */
const MIRROR_FLAG_V3 = 1 << 16;
const MIRROR_RESERVE_HULL_SHIFT = 17; // 2 bits (0..2)
const MIRROR_SHIELD_CAP_R1_BIT = 1 << 19; // 1 bit (40s -> 32s min recharge)
const MIRROR_REQUISITION_SHIFT = 20; // 2 bits (0..3)
const MIRROR_DUO_RESONANCE_SHIFT = 22; // 2 bits (0..2)
const MIRROR_TRACTOR_SHIFT = 24; // 2 bits (0..2)
const MIRROR_VANGUARD_DROP_BIT = 1 << 26; // 1 bit
const MIRROR_REROLLS_SHIFT = 27; // 2 bits (0..3)
const MIRROR_GRAZE_COLLECTOR_BIT = 1 << 29; // 1 bit (+4 px graze ring & +15% Capacitor rate)

/** `mirror_graze_collector` R1 bonuses (+4 px graze ring, +15% Capacitor charge rate). */
export const MIRROR_GRAZE_COLLECTOR_RADIUS_FX = 1_024;
export const MIRROR_GRAZE_COLLECTOR_CAP_BPS = 1_500;
/** Shield-cap R1 reduces V4 minimum shield recharge from 40 s (2,400t) to 32 s (1,920t). */
export const MIRROR_SHIELD_CAP_R1_RECHARGE_TICKS = 1_920;
/** Passive pickup magnet radii for `mirror_tractor_array` Ranks 1 & 2 (28 px / 44 px). */
const MIRROR_TRACTOR_R1_FX = 7_168;
const MIRROR_TRACTOR_R2_FX = 11_264;
/** `mirror_thrusters` flight speed bonus (+6% / +12%). */
const MIRROR_THRUSTERS_STEP_BPS = 600;
/** `mirror_tractor_array` Salvage bonus (+10% / +20%). */
const MIRROR_TRACTOR_SALVAGE_STEP_BPS = 1_000;
/** `mirror_requisition` Rare & Heroic Boon odds bonus (+10% / +20% / +30%). */
const MIRROR_REQUISITION_STEP_BPS = 1_000;
/** `mirror_duo_resonance` Duo Synergy offer odds bonus (+10% / +20%). */
const MIRROR_DUO_RESONANCE_STEP_BPS = 1_000;

export interface MirrorRunBonuses {
  readonly grazeRadiusBonusFx: number;
  readonly capacitorRateBonusBps: number;
  readonly extraLives: number;
  readonly minChargeRechargeTicks: number;
  readonly extraShieldCharges: number;
  readonly sharedRerolls: number;
  readonly requisitionBonusBps: number;
  readonly duoOddsBonusBps: number;
  readonly vanguardDrop: boolean;
  readonly moveSpeedBonusBps: number;
  readonly tractorRadiusFx: number;
  readonly salvageBonusBps: number;
  readonly extraMaxBombs: number;
  readonly extraStartingBombs: number;
}

function mirrorRank(
  ranks: Readonly<Partial<Record<MirrorNodeId, number>>>,
  id: MirrorNodeId,
  disabled: boolean,
): number {
  if (disabled) return 0;
  const maxRank = MIRROR_NODES[id].maxRank;
  return clampInt(ranks[id] ?? 0, 0, maxRank);
}

/** Pure derivation of all 10 Mirror of Night node effects (all 0 when `mirrorDisabled === true`). */
export function computeMirrorRunBonuses(
  mirrorRanks: Readonly<Partial<Record<MirrorNodeId, number>>>,
  mirrorDisabled = false,
): MirrorRunBonuses {
  const grazeCollector = mirrorRank(mirrorRanks, 'mirror_graze_collector', mirrorDisabled);
  const reserve = mirrorRank(mirrorRanks, 'mirror_reserve_hull', mirrorDisabled);
  const shieldCap = mirrorRank(mirrorRanks, 'mirror_shield_cap', mirrorDisabled);
  const rerolls = mirrorRank(mirrorRanks, 'mirror_rerolls', mirrorDisabled);
  const requisition = mirrorRank(mirrorRanks, 'mirror_requisition', mirrorDisabled);
  const duoRes = mirrorRank(mirrorRanks, 'mirror_duo_resonance', mirrorDisabled);
  const vanguard = mirrorRank(mirrorRanks, 'mirror_vanguard_drop', mirrorDisabled);
  const thrusters = mirrorRank(mirrorRanks, 'mirror_thrusters', mirrorDisabled);
  const tractor = mirrorRank(mirrorRanks, 'mirror_tractor_array', mirrorDisabled);
  const ordnance = mirrorRank(mirrorRanks, 'mirror_ordnance_bay', mirrorDisabled);

  return {
    grazeRadiusBonusFx: grazeCollector >= 1 ? MIRROR_GRAZE_COLLECTOR_RADIUS_FX : 0,
    capacitorRateBonusBps: grazeCollector >= 1 ? MIRROR_GRAZE_COLLECTOR_CAP_BPS : 0,
    extraLives: reserve,
    minChargeRechargeTicks: shieldCap >= 1 ? MIRROR_SHIELD_CAP_R1_RECHARGE_TICKS : MIN_CHARGE_RECHARGE_TICKS_V4,
    extraShieldCharges: shieldCap >= 2 ? 1 : 0,
    sharedRerolls: rerolls,
    requisitionBonusBps: requisition * MIRROR_REQUISITION_STEP_BPS,
    duoOddsBonusBps: duoRes * MIRROR_DUO_RESONANCE_STEP_BPS,
    vanguardDrop: vanguard >= 1,
    moveSpeedBonusBps: thrusters * MIRROR_THRUSTERS_STEP_BPS,
    tractorRadiusFx: tractor >= 2 ? MIRROR_TRACTOR_R2_FX : tractor === 1 ? MIRROR_TRACTOR_R1_FX : 0,
    salvageBonusBps: tractor * MIRROR_TRACTOR_SALVAGE_STEP_BPS,
    extraMaxBombs: ordnance >= 1 ? 1 : 0,
    extraStartingBombs: ordnance >= 2 ? 1 : 0,
  };
}

export function isMirrorV3Loadout(loadout: ResolvedPilotLoadout): boolean {
  return (loadout.flags & MIRROR_FLAG_V3) !== 0;
}

export function mirrorGrazeRadiusBonusFx(loadout: ResolvedPilotLoadout, mirrorDisabled = false): number {
  if (mirrorDisabled || !isMirrorV3Loadout(loadout)) return 0;
  return (loadout.flags & MIRROR_GRAZE_COLLECTOR_BIT) !== 0 ? MIRROR_GRAZE_COLLECTOR_RADIUS_FX : 0;
}

export function mirrorReserveHullBonus(loadout: ResolvedPilotLoadout, mirrorDisabled = false): number {
  if (mirrorDisabled || !isMirrorV3Loadout(loadout)) return 0;
  return (loadout.flags >>> MIRROR_RESERVE_HULL_SHIFT) & 0x3;
}

export function mirrorMinChargeRechargeTicks(loadout: ResolvedPilotLoadout, mirrorDisabled = false): number {
  if (!isMirrorV3Loadout(loadout)) return MIN_CHARGE_RECHARGE_TICKS;
  if (!mirrorDisabled && (loadout.flags & MIRROR_SHIELD_CAP_R1_BIT) !== 0) {
    return MIRROR_SHIELD_CAP_R1_RECHARGE_TICKS;
  }
  return MIN_CHARGE_RECHARGE_TICKS_V4;
}

export function mirrorRequisitionBonusBps(loadout: ResolvedPilotLoadout, mirrorDisabled = false): number {
  if (mirrorDisabled || !isMirrorV3Loadout(loadout)) return 0;
  return ((loadout.flags >>> MIRROR_REQUISITION_SHIFT) & 0x3) * MIRROR_REQUISITION_STEP_BPS;
}

export function mirrorDuoOddsBonusBps(loadout: ResolvedPilotLoadout, mirrorDisabled = false): number {
  if (mirrorDisabled || !isMirrorV3Loadout(loadout)) return 0;
  return ((loadout.flags >>> MIRROR_DUO_RESONANCE_SHIFT) & 0x3) * MIRROR_DUO_RESONANCE_STEP_BPS;
}

export function mirrorSalvageBonusBps(world: WorldState): number {
  if (world.rules.mirrorDisabled) return 0;
  let bestRank = 0;
  for (const p of world.players) {
    if (!p.active || !isMirrorV3Loadout(p.loadout)) continue;
    const r = (p.loadout.flags >>> MIRROR_TRACTOR_SHIFT) & 0x3;
    if (r > bestRank) bestRank = r;
  }
  return bestRank * MIRROR_TRACTOR_SALVAGE_STEP_BPS;
}

export function mirrorHasVanguardDrop(world: WorldState): boolean {
  if (world.rules.mirrorDisabled) return false;
  for (const p of world.players) {
    if (p.active && isMirrorV3Loadout(p.loadout) && (p.loadout.flags & MIRROR_VANGUARD_DROP_BIT) !== 0) {
      return true;
    }
  }
  return false;
}

export function mirrorSharedRerollsFromWorld(world: WorldState): number {
  if (world.rules.mirrorDisabled) return 0;
  let best = 0;
  for (const p of world.players) {
    if (!p.active || !isMirrorV3Loadout(p.loadout)) continue;
    const r = (p.loadout.flags >>> MIRROR_REROLLS_SHIFT) & 0x3;
    if (r > best) best = r;
  }
  return best;
}

/**
 * Resolves a v0.4 `PilotLoadoutV3` + 10-node Mirror of Night ranks into an immutable
 * `ResolvedPilotLoadout`. Zero Mirror DPS bonuses, zero innate Dash (`Afterburner Thrusters`
 * is strictly an opt-in Aegis Boon), Phantom hard-locked to 1 Shield Charge & 0 cap bonus,
 * and all 10 Mirror nodes suppressed to 0 when `mirrorDisabled === true`.
 */
export function resolvePilotLoadoutV3(
  loadout: PilotLoadoutV3,
  mirrorRanks: Readonly<Partial<Record<MirrorNodeId, number>>>,
  registry: ContentRegistry,
  opts: { readonly mirrorDisabled?: boolean } = {},
): ResolvedPilotLoadout {
  const disabled = opts.mirrorDisabled === true;
  const airframe = registry.airframes[loadout.airframeId];
  const bonuses = computeMirrorRunBonuses(mirrorRanks, disabled);

  const reserveRank = mirrorRank(mirrorRanks, 'mirror_reserve_hull', disabled);
  const shieldCapRank = mirrorRank(mirrorRanks, 'mirror_shield_cap', disabled);
  const reqRank = mirrorRank(mirrorRanks, 'mirror_requisition', disabled);
  const duoRank = mirrorRank(mirrorRanks, 'mirror_duo_resonance', disabled);
  const tractorRank = mirrorRank(mirrorRanks, 'mirror_tractor_array', disabled);
  const rerollRank = mirrorRank(mirrorRanks, 'mirror_rerolls', disabled);

  let flags = MIRROR_FLAG_V3;
  flags |= (reserveRank & 0x3) << MIRROR_RESERVE_HULL_SHIFT;
  if (shieldCapRank >= 1) flags |= MIRROR_SHIELD_CAP_R1_BIT;
  flags |= (reqRank & 0x3) << MIRROR_REQUISITION_SHIFT;
  flags |= (duoRank & 0x3) << MIRROR_DUO_RESONANCE_SHIFT;
  flags |= (tractorRank & 0x3) << MIRROR_TRACTOR_SHIFT;
  if (bonuses.vanguardDrop) flags |= MIRROR_VANGUARD_DROP_BIT;
  flags |= (rerollRank & 0x3) << MIRROR_REROLLS_SHIFT;
  if (bonuses.grazeRadiusBonusFx > 0) flags |= MIRROR_GRAZE_COLLECTOR_BIT;

  if (bonuses.tractorRadiusFx > 0) flags |= LOADOUT_FLAG.MEDAL_TRACTOR;

  let maxShieldCharges = airframe.maxShieldCharges + bonuses.extraShieldCharges;
  let capacitorRateBonusBps = airframe.capacitorRateBonusBps + bonuses.capacitorRateBonusBps;
  if (loadout.airframeId === PHANTOM_AIRFRAME) {
    maxShieldCharges = 1;
    capacitorRateBonusBps = minInt(0, capacitorRateBonusBps);
    flags |= LOADOUT_FLAG.PHANTOM_LOCK;
  } else {
    maxShieldCharges = clampInt(maxShieldCharges, 1, MAX_SHIELD_CHARGES_V1);
  }

  const moveSpeedFx =
    bonuses.moveSpeedBonusBps > 0
      ? scaleBps(airframe.moveSpeedFx, BPS_ONE + bonuses.moveSpeedBonusBps)
      : airframe.moveSpeedFx;
  const focusSpeedFx =
    bonuses.moveSpeedBonusBps > 0
      ? scaleBps(airframe.focusSpeedFx, BPS_ONE + bonuses.moveSpeedBonusBps)
      : airframe.focusSpeedFx;

  // Single focused weapon per sortie (v0.4+): V3 sorties never mount a secondary weapon.
  const secondaryWeaponId: WeaponId | null = null;

  // Volt-Seeker hard tradeoff: NO BOMBS - the bay is locked to 0/0 even on Ironclad or with Ordnance Bay ranks.
  const noBombBay = loadout.primaryWeaponId === 'wpn_seeker';
  const maxBombs = noBombBay ? 0 : maxInt(1, airframe.maxBombs + bonuses.extraMaxBombs);
  const startingBombs = noBombBay ? 0 : minInt(maxBombs, airframe.startingBombs + bonuses.extraStartingBombs);

  return {
    airframeId: loadout.airframeId,
    primaryWeaponId: loadout.primaryWeaponId,
    primaryEvolutionId: null,
    secondaryWeaponId,
    secondaryEvolutionId: null,
    shieldCore: null,
    wingman: null,
    ordnance: null,
    avionics: null,
    weaponMasteryBps: 0,
    primaryMasteryBps: 0,
    secondaryMasteryBps: 0,
    primaryMasteryFlags: 0,
    secondaryMasteryFlags: 0,
    verticalDpsBonusBps: 0,
    capacitorRateBonusBps: minInt(capacitorRateBonusBps, MAX_CAPACITOR_BONUS_BPS),
    grazeCapacitorDrawbackBps: 0,
    maxShieldCharges,
    startingBombs,
    maxBombs,
    moveSpeedFx,
    focusSpeedFx,
    swapRampTicks: airframe.swapRampTicks,
    avionicsCooldownTicks: 0,
    activeKind: 'none',
    dashTicks: 0,
    dashSpeedFx: 0,
    droneFocusDurationTicks: 0,
    droneFocusResetsWingmanCooldown: false,
    bombBossDamageCapSub: BOMB_BOSS_DAMAGE_CAP_SUB,
    empBulletCap: BOMB_EMP_MAX_BULLETS,
    empSalvagePerBullet: 0,
    empOrdnanceSalvage: 0,
    powerRetentionSubProgressBps: 0,
    powerRetentionDropsShard: false,
    shatterLockoutTicks: 0,
    shatterClearsOrdnance: false,
    shatterRamBoost: false,
    wingmanKind: 'none',
    ordnanceKind: 'none',
    medalTractorRadiusFx: bonuses.tractorRadiusFx,
    medalTractorPullMask:
      bonuses.tractorRadiusFx > 0
        ? PICKUP_PULL_MASK.MEDAL | PICKUP_PULL_MASK.BOMB | PICKUP_PULL_MASK.POWER
        : 0,
    flags,
  };
}

/** Applies start-of-sortie Mirror bonuses (reserve hull lives, shared rerolls, and PAR parPips) once at tick 0. */
export function applyMirrorStartBonuses(world: WorldState): void {
  if (world.tick !== 0) return;
  const disabled = world.rules.mirrorDisabled === true;
  const par =
    world.rules.kind === 'drop_in' || world.rules.kind === 'boss_practice'
      ? PAR_BUILD_BY_SECTOR[clampInt(world.timeline.sectorIndex, 0, PAR_BUILD_BY_SECTOR.length - 1)]
      : undefined;
  for (const p of world.players) {
    if (!p.active || !isMirrorV3Loadout(p.loadout)) continue;
    const extraLives = mirrorReserveHullBonus(p.loadout, disabled);
    if (extraLives > 0 && p.lives === BASE_STARTING_LIVES) {
      p.lives = BASE_STARTING_LIVES + extraLives;
    }
    if (par !== undefined && par.parPips > 0 && p.weaponLevel === par.parWeaponLevel && p.pProgress === 0) {
      p.pProgress = par.parPips;
    }
  }
  const rerolls = mirrorSharedRerollsFromWorld(world);
  if (rerolls > world.retrofitOffer.sharedRerollsRemaining) {
    world.retrofitOffer.sharedRerollsRemaining = rerolls;
    world.players[0].retrofitRerollsRemaining = rerolls;
    world.players[1].retrofitRerollsRemaining = rerolls;
  }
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

/* ------------------------------------------------------------------ */
/* v0.4 Hades-Style Buildcraft Drafts (Boons, Duos, Hammers #1 & #2)   */
/* ------------------------------------------------------------------ */

const RARITY_ORDER: Readonly<Record<BoonRarity, number>> = {
  common: 0,
  rare: 1,
  heroic: 2,
  duo: 3,
};

const BASE_DUO_OFFER_BPS = 2_000;
const BOSS_DUO_OFFER_BPS = 3_500;

/**
 * Canonical post-boss draft kind per cleared stage (0-based). Core S1..S6: Hammer #1 after S1 and Hammer #2 after
 * S4; Classic 10-stage: Hammer #1 after Stage 2 and Hammer #2 after Stage 6. Every other clear drafts a Boon.
 */
export function postBossDraftKindForSector(sectorIndex: number, classicCampaign = false): DraftKind {
  if (classicCampaign) {
    if (sectorIndex === 1) return 'hammer_1';
    if (sectorIndex === 5) return 'hammer_2';
    return 'boon';
  }
  if (sectorIndex === 0) return 'hammer_1';
  if (sectorIndex === 3) return 'hammer_2';
  return 'boon';
}

/** True when this world uses the v0.4 Hades Boon/Hammer draft system rather than legacy V2 Retrofits. */
export function isHadesBuildcraftWorld(world: WorldState): boolean {
  if (isMirrorV3Loadout(world.players[0].loadout)) return true;
  if (world.rules.maxWeaponLevel >= 6) return true;
  if ((world.rules.initialDraftQueue?.length ?? 0) > 0) return true;
  if (world.retrofitOffer.pendingQueue.length > 0) return true;
  if (world.players[0].boons.length > 0 || world.players[0].hammers.length > 0) return true;
  if (world.players[1].boons.length > 0 || world.players[1].hammers.length > 0) return true;
  return false;
}

/** Appends a guaranteed v0.4 draft (`'boon' | 'hammer_1' | 'hammer_2'`) to `offer.pendingQueue` (strictly gated on Hades worlds). */
export function queueDraft(world: WorldState, kind: DraftKind): void {
  if (!isHadesBuildcraftWorld(world)) return;
  world.retrofitOffer.pendingQueue.push(kind);
}

function pilotActiveWeapon(p: PlayerState): WeaponId {
  return p.activeWeaponSlot === 0
    ? p.loadout.primaryWeaponId
    : (p.loadout.secondaryWeaponId ?? p.loadout.primaryWeaponId);
}

/** In Hades co-op, DownedBeacon pilots remain eligible for Boon/Hammer drafts (only Eliminated/SittingOut are excluded). */
function canReceiveHadesDraft(p: PlayerState): boolean {
  return p.active && p.status !== 'Eliminated' && p.status !== 'SittingOut';
}

function rollBoonRarity(
  rng: ReturnType<typeof createRng>,
  p: PlayerState,
  mirrorDisabled: boolean,
  isBossDraft: boolean,
): BoonRarity {
  const bonusBps = mirrorRequisitionBonusBps(p.loadout, mirrorDisabled);
  const baseCommon = isBossDraft ? 4_000 : 6_500;
  const commonWeight = maxInt(500, baseCommon - bonusBps);
  const upgradedPool = BPS_ONE - commonWeight;
  // Rare gets 65% of the non-common pool, Heroic gets 35%.
  const heroicWeight = scaleBps(upgradedPool, 3_500);
  const rareWeight = upgradedPool - heroicWeight;
  const roll = nextInt(rng, BPS_ONE);
  if (roll < heroicWeight) return 'heroic';
  if (roll < heroicWeight + rareWeight) return 'rare';
  return 'common';
}

function rollHammerOptions(
  world: WorldState,
  pilot: 0 | 1,
  tier: 1 | 2,
): DraftOption[] {
  const p = world.players[pilot];
  const offer = world.retrofitOffer;
  const weaponId = pilotActiveWeapon(p);
  const candidates = getHammersForWeapon(weaponId, tier).filter(
    (h) => !p.hammers.some((owned) => owned.weaponId === weaponId && owned.hammerId === h.id),
  );
  if (candidates.length === 0) return [];
  const pool = [...candidates];
  const rng = createRng(hash32(world.runSeed, offer.pickIndex, pilot, offer.rerollCounts[pilot] + tier * 17), LOOT_RNG_SALT);
  const picked: DraftOption[] = [];
  while (picked.length < RETROFIT_OFFER_SIZE && pool.length > 0) {
    const idx = nextInt(rng, pool.length);
    const ham = pool[idx]!;
    picked.push({
      kind: tier === 1 ? 'hammer_1' : 'hammer_2',
      id: ham.id,
      rarity: 'heroic',
      sponsorId: null,
      weaponId,
      nextRank: 1,
    });
    pool[idx] = pool[pool.length - 1]!;
    pool.pop();
  }
  return picked;
}

function rollBoonOptions(
  world: WorldState,
  pilot: 0 | 1,
  isBossDraft: boolean,
): DraftOption[] {
  const p = world.players[pilot];
  const offer = world.retrofitOffer;
  const mirrorDisabled = world.rules.mirrorDisabled === true;
  const rng = createRng(hash32(world.runSeed, offer.pickIndex, pilot, offer.rerollCounts[pilot]), LOOT_RNG_SALT);

  const ownedMap = new Map<BoonId, { rarity: BoonRarity; rank: number }>();
  const ownedSponsors = new Set<SponsorId>();
  for (const entry of p.boons) {
    ownedMap.set(entry.boonId, { rarity: entry.rarity, rank: entry.rank });
    const def = BOONS[entry.boonId];
    if (!def.isDuo) ownedSponsors.add(def.sponsorId);
  }
  const ownedIds = new Set<BoonId>(ownedMap.keys());
  const atCap = p.boons.length >= MAX_BOONS_PER_PILOT;

  const picked: DraftOption[] = [];

  // 1. Check cross-Sponsor Duo eligibility (occupies 1 of the 3 draft slots when rolled).
  if (!atCap) {
    const eligibleDuos = getEligibleDuoIds(ownedSponsors, ownedIds);
    if (eligibleDuos.length > 0) {
      const duoChanceBps = minInt(
        8_500,
        (isBossDraft ? BOSS_DUO_OFFER_BPS : BASE_DUO_OFFER_BPS) + mirrorDuoOddsBonusBps(p.loadout, mirrorDisabled),
      );
      if (nextInt(rng, BPS_ONE) < duoChanceBps) {
        const duoId = eligibleDuos[nextInt(rng, eligibleDuos.length)]!;
        const def = BOONS[duoId];
        picked.push({
          kind: 'boon',
          id: duoId,
          rarity: 'duo',
          sponsorId: def.sponsorId,
          weaponId: null,
          nextRank: 1,
        });
      }
    }
  }

  // 2. Build eligible Core Boon pool (either new Boon if < MAX_BOONS_PER_PILOT or upgradeable rank < maxRank).
  const pool: BoonId[] = [];
  for (const id of CORE_BOON_ORDER) {
    const existing = ownedMap.get(id);
    if (existing !== undefined) {
      if (existing.rank < BOONS[id].maxRank) pool.push(id);
    } else if (!atCap) {
      pool.push(id);
    }
  }

  while (picked.length < RETROFIT_OFFER_SIZE && pool.length > 0) {
    const idx = nextInt(rng, pool.length);
    const id = pool[idx]!;
    pool[idx] = pool[pool.length - 1]!;
    pool.pop();
    const def = BOONS[id];
    const existing = ownedMap.get(id);
    const rolledRarity = rollBoonRarity(rng, p, mirrorDisabled, isBossDraft);
    const finalRarity: BoonRarity =
      existing !== undefined && RARITY_ORDER[existing.rarity] > RARITY_ORDER[rolledRarity]
        ? existing.rarity
        : rolledRarity;
    picked.push({
      kind: 'boon',
      id,
      rarity: finalRarity,
      sponsorId: def.sponsorId,
      weaponId: null,
      nextRank: existing !== undefined ? minInt(def.maxRank, existing.rank + 1) : 1,
    });
  }

  return picked;
}

function rollHadesDraftOptions(
  world: WorldState,
  pilot: 0 | 1,
  draftKind: DraftKind,
  isBossDraft: boolean,
): DraftOption[] {
  if (draftKind === 'hammer_1' || draftKind === 'hammer_2') {
    const tier: 1 | 2 = draftKind === 'hammer_1' ? 1 : 2;
    const hammers = rollHammerOptions(world, pilot, tier);
    if (hammers.length > 0) return hammers;
    // Fallback to Boon draft if pilot already owns all 3 Hammers of this tier for their active weapon.
    return rollBoonOptions(world, pilot, true);
  }
  return rollBoonOptions(world, pilot, isBossDraft);
}

/** Opens a v0.4 Hades Boon or Weapon Hammer draft offer (`'boon' | 'hammer_1' | 'hammer_2'`). */
export function openDraftOffer(
  world: WorldState,
  draftKind: DraftKind,
  isBossDraft = false,
): boolean {
  if (!world.players.some(canReceiveHadesDraft)) return false;

  const offer = world.retrofitOffer;
  world.phase = 'RetrofitOffer';
  offer.active = true;
  offer.draftKind = draftKind;
  offer.isBossDraft = isBossDraft;
  offer.pickIndex += 1;
  offer.confirmed = [false, false];
  offer.chosen = [null, null];
  offer.rerollCounts = [0, 0];
  offer.options = [[], []];
  offer.draftOptions = [[], []];

  for (const pilot of [0, 1] as const) {
    if (!canReceiveHadesDraft(world.players[pilot])) {
      offer.confirmed[pilot] = true;
      continue;
    }
    const cards = rollHadesDraftOptions(world, pilot, draftKind, isBossDraft);
    offer.draftOptions[pilot] = cards;
    if (cards.length === 0) offer.confirmed[pilot] = true;
  }

  if (offer.confirmed[0] && offer.confirmed[1]) {
    offer.active = false;
    offer.isBossDraft = false;
    world.phase = 'Playing';
    return false;
  }
  pushEvent(world.events, 'retrofit_offer_opened', world.tick);
  return true;
}

function openNextQueuedDraft(world: WorldState, registry: ContentRegistry, isBossDraft = false): boolean {
  const offer = world.retrofitOffer;
  while (offer.pendingQueue.length > 0) {
    const nextKind = offer.pendingQueue.shift()!;
    if (openDraftOffer(world, nextKind, isBossDraft)) {
      offer.pendingDrafts = offer.pendingQueue.length + 1;
      return true;
    }
  }
  offer.pendingDrafts = 0;
  offer.draftTotal = 0;
  offer.active = false;
  offer.isBossDraft = false;
  if (world.phase === 'RetrofitOffer') world.phase = 'Playing';
  // Never leave unused registry arg flagged.
  void registry;
  return false;
}

/** Drains `offer.pendingQueue` (e.g. post-boss Hammer/Boon + missed mid-sector crates) without adding an extra crate Boon. */
export function openQueuedDrafts(
  world: WorldState,
  registry: ContentRegistry,
  isBossDraft = false,
): boolean {
  if (!isHadesBuildcraftWorld(world) || world.retrofitOffer.pendingQueue.length === 0) return false;
  if (world.retrofitOffer.draftTotal === 0) {
    world.retrofitOffer.draftTotal = world.retrofitOffer.pendingQueue.length;
  }
  return openNextQueuedDraft(world, registry, isBossDraft);
}

function canReceiveRetrofitOffer(p: PlayerState): boolean {
  return p.active && p.status === 'Alive' && p.retrofits.length < MAX_RETROFITS_PER_SORTIE;
}

export function openRetrofitOffer(
  world: WorldState,
  registry: ContentRegistry,
  draftKind?: DraftKind,
  isBossDraft = false,
): boolean {
  if (draftKind !== undefined) {
    return openDraftOffer(world, draftKind, isBossDraft);
  }
  if (isHadesBuildcraftWorld(world)) {
    if (world.retrofitOffer.pendingQueue.length > 0) {
      // Mid-sector crate pickup while drafts are already queued: preserve all queued drafts and append this crate's Boon.
      world.retrofitOffer.pendingQueue.push('boon');
      world.retrofitOffer.draftTotal = world.retrofitOffer.pendingQueue.length;
      return openNextQueuedDraft(world, registry, isBossDraft);
    }
    return openDraftOffer(world, 'boon', isBossDraft);
  }

  if (!world.players.some(canReceiveRetrofitOffer)) return false;

  const offer = world.retrofitOffer;
  world.phase = 'RetrofitOffer';
  offer.active = true;
  offer.draftKind = 'boon';
  offer.isBossDraft = false;
  offer.draftOptions = [[], []];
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
  const sectorDef = resolveSectorDef(registry, world.timeline.sectorId);
  const actIndex = sectorDef.actIndex;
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
  const burned = maxInt(0, maxInt(offer.pendingDrafts, offer.pendingQueue.length));
  const payout = burned * BURNED_DRAFT_FALLBACK_SALVAGE;
  if (payout > 0) addSalvage(world, payout);
  offer.pendingDrafts = 0;
  offer.pendingQueue.length = 0;
  offer.draftTotal = 0;
  offer.active = false;
  offer.isBossDraft = false;
  if (world.phase === 'RetrofitOffer') world.phase = 'Playing';
  return payout;
}

/**
 * Initializes tick-0 draft queues (`rules.initialDraftQueue` for Vanguard Drop, Drop-In &
 * Boss Practice `PAR_BUILD_BY_SECTOR`, Mirror Vanguard Drop, or legacy Drop-In drafts)
 * and opens the first draft offer cleanly.
 */
export function ensureDropInDraftsStarted(world: WorldState, registry: ContentRegistry): boolean {
  if (world.tick !== 0) return false;
  const offer = world.retrofitOffer;
  if (offer.active) return true;
  if (offer.pickIndex > 0) return false;

  const initialQueue = world.rules.initialDraftQueue;
  if (initialQueue !== undefined && initialQueue.length > 0) {
    offer.pendingQueue = [...initialQueue];
    offer.draftTotal = initialQueue.length;
    offer.pendingDrafts = initialQueue.length;
    if (openNextQueuedDraft(world, registry, false)) return true;
    burnDraftsToSalvage(world);
    return false;
  }

  // Mirror Vanguard Drop: Campaign tick-0 starter Sponsor Boon draft.
  if (
    world.rules.kind === 'campaign' &&
    world.timeline.segmentIndex === 0 &&
    !world.timeline.isBossSegment &&
    mirrorHasVanguardDrop(world)
  ) {
    offer.pendingQueue = ['boon'];
    offer.draftTotal = 1;
    offer.pendingDrafts = 1;
    if (openNextQueuedDraft(world, registry, false)) return true;
    burnDraftsToSalvage(world);
    return false;
  }

  if (
    world.rules.kind !== 'drop_in' ||
    world.timeline.segmentIndex !== 0 ||
    world.timeline.isBossSegment
  ) {
    return false;
  }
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
  // Replay verification executes tick-0 Drop-In/Vanguard/Practice commands before stepWorld(tick 0).
  if (
    !offer.active &&
    world.tick === 0 &&
    (world.rules.kind === 'drop_in' ||
      (world.rules.initialDraftQueue?.length ?? 0) > 0 ||
      mirrorHasVanguardDrop(world))
  ) {
    ensureDropInDraftsStarted(world, registry);
  }
  if (!offer.active || offer.confirmed[cmd.pilot]) return false;
  const p = world.players[cmd.pilot];

  const isHadesOffer = offer.draftOptions[0].length > 0 || offer.draftOptions[1].length > 0;

  if (cmd.action === 'reroll') {
    if (offer.sharedRerollsRemaining <= 0) return false;
    offer.sharedRerollsRemaining -= 1;
    world.players[0].retrofitRerollsRemaining = offer.sharedRerollsRemaining;
    world.players[1].retrofitRerollsRemaining = offer.sharedRerollsRemaining;
    offer.rerollCounts[cmd.pilot] += 1;
    if (isHadesOffer) {
      offer.draftOptions[cmd.pilot] = rollHadesDraftOptions(world, cmd.pilot, offer.draftKind, offer.isBossDraft);
    } else {
      offer.options[cmd.pilot] = rollRetrofitOptions(world, cmd.pilot, registry);
    }
    return true;
  }

  const index = cmd.action === 'pick_0' ? 0 : cmd.action === 'pick_1' ? 1 : 2;

  if (isHadesOffer) {
    const card = offer.draftOptions[cmd.pilot][index];
    if (card === undefined) return false;
    if ((card.kind === 'hammer_1' || card.kind === 'hammer_2') && isHammerId(card.id)) {
      const weaponId = card.weaponId ?? pilotActiveWeapon(p);
      if (p.hammers.some((h) => h.weaponId === weaponId && h.hammerId === card.id)) return false;
      p.hammers.push({ weaponId, hammerId: card.id });
      const ev = pushEvent(world.events, 'hammer_picked', world.tick, cmd.pilot);
      if (ev !== null) {
        ev.kind = card.id;
        ev.weapon = weaponId;
        ev.value = HAMMERS[card.id].tier;
        ev.xFx = p.x;
        ev.yFx = p.y;
      }
    } else if (isBoonId(card.id)) {
      const def = BOONS[card.id];
      const existing = p.boons.find((b) => b.boonId === card.id);
      let newRank = 1;
      let effectiveRarity: BoonRarity = card.rarity;
      if (existing !== undefined) {
        if (existing.rank >= def.maxRank) return false;
        existing.rank = minInt(def.maxRank, existing.rank + 1);
        if (RARITY_ORDER[card.rarity] > RARITY_ORDER[existing.rarity]) {
          existing.rarity = card.rarity;
        }
        effectiveRarity = existing.rarity;
        newRank = existing.rank;
      } else {
        if (p.boons.length >= MAX_BOONS_PER_PILOT) return false;
        p.boons.push({ boonId: card.id, rarity: card.rarity, rank: 1 });
      }
      const ev = pushEvent(world.events, 'boon_picked', world.tick, cmd.pilot);
      if (ev !== null) {
        ev.kind = card.id;
        ev.value = newRank;
        ev.chain = RARITY_ORDER[effectiveRarity];
        ev.xFx = p.x;
        ev.yFx = p.y;
      }
    } else {
      return false;
    }

    offer.confirmed[cmd.pilot] = true;
    if (offer.confirmed[0] && offer.confirmed[1]) {
      offer.active = false;
      offer.isBossDraft = false;
      world.phase = 'Playing';
      if (offer.pendingQueue.length > 0) {
        if (!openNextQueuedDraft(world, registry, false)) {
          burnDraftsToSalvage(world);
        }
      } else {
        offer.pendingDrafts = 0;
        offer.draftTotal = 0;
      }
    }
    return true;
  }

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
    wpn_flamer: { ...(save.weaponMastery.wpn_flamer ?? emptyMastery) },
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
  let contractBonusSalvage = 0;
  for (const cid of rewards.completedContractIds ?? []) {
    const cdef = getContractDef(cid);
    if (cdef === undefined) continue;
    if (cdef.rewardLiveryId !== null) contractLiveries.push(cdef.rewardLiveryId);
    // First-completion Salvage bounty strictly from set-difference vs stored `completedIds`.
    if (!save.contracts.completedIds.includes(cid)) {
      contractBonusSalvage += cdef.rewardSalvage;
    }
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
    salvage: save.salvage + rewards.salvage + contractBonusSalvage,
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

/* ------------------------------------------------------------------ */
/* v0.4 V3 Hangar Pure Mutations (Mirror, Airframes, Free Contracts)   */
/* ------------------------------------------------------------------ */

export function upgradeMirrorNodeV3(save: SquadronSaveV3, nodeId: MirrorNodeId): SquadronSaveV3 | null {
  const currentRank = save.mirrorRanks[nodeId] ?? 0;
  const cost = getMirrorNodeCost(nodeId, currentRank);
  if (cost === null || save.salvage < cost) return null;
  return {
    ...save,
    salvage: save.salvage - cost,
    mirrorRanks: {
      ...save.mirrorRanks,
      [nodeId]: currentRank + 1,
    },
  };
}

export function unlockAirframeV3(save: SquadronSaveV3, airframeId: AirframeId): SquadronSaveV3 | null {
  if (save.unlockedAirframes.includes(airframeId)) return null;
  const cost = AIRFRAME_SALVAGE_COSTS[airframeId];
  if (cost <= 0 || save.salvage < cost) return null;
  return {
    ...save,
    salvage: save.salvage - cost,
    unlockedAirframes: [...save.unlockedAirframes, airframeId],
  };
}

export function armContractV3(save: SquadronSaveV3, contractId: ContractId | null): SquadronSaveV3 | null {
  if (contractId === null) {
    return save.contracts.armedId === null ? null : { ...save, contracts: { ...save.contracts, armedId: null } };
  }
  const def = getContractDef(contractId);
  if (def === undefined) return null;
  if (save.contracts.completedIds.includes(def.id)) return null;
  if (save.contracts.armedId === def.id) return null;
  return {
    ...save,
    contracts: { ...save.contracts, armedId: def.id },
  };
}

/** Purchases a cosmetic Squadron Livery for Salvage on a v0.4 V3 save (0 combat impact). */
export function purchaseLiveryV3(save: SquadronSaveV3, liveryId: LiveryId): SquadronSaveV3 | null {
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

/** Equips an unlocked cosmetic Squadron Livery for pilot 0 (1P) or 1 (2P) on a v0.4 V3 save. */
export function equipLiveryV3(save: SquadronSaveV3, pilot: 0 | 1, liveryId: LiveryId): SquadronSaveV3 | null {
  if (!isLiveryId(liveryId)) return null;
  if (!save.unlockedLiveries.includes(liveryId)) return null;
  const next: readonly [LiveryId, LiveryId] =
    pilot === 0 ? [liveryId, save.equippedLiveries[1]] : [save.equippedLiveries[0], liveryId];
  return {
    ...save,
    equippedLiveries: next,
  };
}

export function applyDebriefPayoutV3(
  save: SquadronSaveV3,
  rewards: BankedRunRewards,
  statsUpdate: { mode: RunMode; score: number; sector1Ticks: number | null; fullDismantled: boolean },
): SquadronSaveV3 {
  const completedContracts = union(save.contracts.completedIds, rewards.completedContractIds ?? []);
  const armedId =
    save.contracts.armedId !== null && completedContracts.includes(save.contracts.armedId)
      ? null
      : save.contracts.armedId;

  const contractLiveries: LiveryId[] = [];
  let contractBonusSalvage = 0;
  for (const cid of rewards.completedContractIds ?? []) {
    const cdef = getContractDef(cid);
    if (cdef === undefined) continue;
    if (cdef.rewardLiveryId !== null) contractLiveries.push(cdef.rewardLiveryId);
    if (!save.contracts.completedIds.includes(cid)) {
      contractBonusSalvage += cdef.rewardSalvage;
    }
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

  return applyMilestoneUnlocksV3({
    ...save,
    salvage: save.salvage + rewards.salvage + contractBonusSalvage,
    clearedBossIds: union(save.clearedBossIds, rewards.clearedBossIds),
    reachedBossIds: union(save.reachedBossIds, rewards.reachedBossIds),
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
