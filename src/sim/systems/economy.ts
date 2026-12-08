/**
 * Economy & pickups (canonical Step 10): the sortie multiplier, score / salvage /
 * blueprint-fragment crediting, power-icon tiering, pickup flight (tractor
 * magnet, collection, medal chain & raw-medal Extends), and Challenge Contract evaluation.
 */
import { BOONS, getActiveBoonValue } from '@content/boons';
import { isKnownContractId } from '@content/contracts';
import { getThreatRankDef } from '@content/threatRanks';
import {
  LOADOUT_FLAG,
  MASTERY_FLAG,
  PICKUP_PULL_MASK,
  isClassicSectorId,
  resolveCampaignOrder,
  resolveSectorDef,
  type BossId,
  type ContentRegistry,
  type ContractId,
  type ModuleDef,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import {
  BPS_ONE,
  CAPACITOR_MEDAL_BASE,
  EXTEND_RAW_MEDAL_MILESTONES,
  GAUGE_FULL,
  MAX_EXTENDS_PER_SORTIE,
  MAX_WEAPON_LEVEL,
  MEDAL_CHAIN_MAX_BPS,
  MEDAL_CHAIN_STEP_BPS,
  MEDAL_TRACTOR_R_FX,
  OVERCHARGE_SURPLUS_P_INTERVAL,
  PILOT_SENTINEL_ID,
  PLAYFIELD_H_FX,
  PLAYER_PICKUP_R_FX,
  SALVAGE_MULT_BONUS_DIVISOR,
  SORTIE_MULT_MAX_BPS,
  pIconsRequiredForNextTier,
} from '@sim/constants';
import { clampInt, divTrunc, fxAimVelocity, fxWithinRadius, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { nextInt } from '@sim/math/rng';
import { pushEvent } from '@sim/state/events';
import { allocPickup, freeSlot, type PickupKind } from '@sim/state/pools';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import { creditCapacitor } from './capacitor';

/** Gentle downward drift for spawned pickups (0.625 px/tick). */
const PICKUP_DRIFT_VY = 160;
/** Pickups this far below the bottom edge are lost. */
const PICKUP_OFFSCREEN_MARGIN_FX = 4_096;
/** Default payout when a pickup carries no explicit value. */
const MEDAL_DEFAULT_SCORE = 200;
const SALVAGE_DEFAULT_VALUE = 10;
const FRAGMENT_DEFAULT_VALUE = 100;
export const POWER_SURPLUS_SCORE = 1_000;
const POWER_SURPLUS_SALVAGE = 12;
const POWER_SURPLUS_CAPACITOR = 30_000;
/** v0.4 Pom Overcharge payout (every 3 surplus P at Lv 6 MAX; replaces POWER_SURPLUS_SALVAGE = 12). */
export const POM_OVERCHARGE_SALVAGE = 25;
/** +8% of GAUGE_FULL (600_000) = 48_000 Capacitor units on Pom Overcharge. */
export const POM_OVERCHARGE_CAPACITOR = divTrunc(GAUGE_FULL * 8, 100);
/** v0.6 Volt-Seeker (no bomb bay) bomb pickup conversion: score, Salvage and Capacitor (+20% shield charge). */
export const NO_BAY_BOMB_SCORE = 1_500;
export const NO_BAY_BOMB_SALVAGE = 25;
export const NO_BAY_BOMB_CAPACITOR = 120_000;
/** Mirror V3 tractor salvage bonus bits (matching progression.ts). */
const MIRROR_FLAG_V3 = 1 << 16;
const MIRROR_TRACTOR_SHIFT = 24;
const MIRROR_TRACTOR_SALVAGE_STEP_BPS = 1_000;
/** Hit-stop freeze ticks on weapon level-up (4 t on MAX, 2 t on intermediate levels). */
export const LEVEL_UP_HITSTOP_TICKS = 2;
export const MAX_LEVEL_HITSTOP_TICKS = 4;
/** Each 100 units of sector fragment progress banks one blueprint fragment. */
const FRAGMENT_PROGRESS_PER_FRAGMENT = 100;
/** Tractor pull speed toward the attracting pilot (25 px/tick). */
const MAGNET_PULL_SPEED_FX = 6_400;
const MEDAL_MAGNET_RADIUS_BPS = 15_000;
/** Mastery Node 4 horizontal pickup-while-firing comfort bonus (+4 px, 0 DPS). */
const PICKUP_COMFORT_BONUS_FX = 1_024;
/** Negative sentinel in `beamGrazeCooldowns` storing Prototype Kill Surge's Medal Chain decay grace. */
export const KILL_SURGE_CHAIN_GRACE_ID = PILOT_SENTINEL_ID.KILL_SURGE_CHAIN_GRACE;
export const KILL_SURGE_CHAIN_GRACE_TICKS = 180;
/** Challenge Contract thresholds. */
export const CONTRACT_SPEED_BLITZ_MAX_TICKS = 27_000;
const CONTRACT_GRAZE_MASTER_TARGET = 250;
/** Final sector index of the core 6-sector campaign (S6) and the Classic 10-stage ROM campaign (S10). */
const CORE_FINAL_SECTOR_INDEX = 5;
const CLASSIC_FINAL_SECTOR_INDEX = 9;
/** The final campaign bosses whose defeat counts for the Threat 3 Conqueror contract (Core S6 & Classic S10). */
const FINAL_CAMPAIGN_BOSS_IDS = new Set<BossId>(['boss_s6_otakebi', 'boss_c10_mega_fortress']);

export function threatSalvageBpsForRank(threatRank: number): number {
  return getThreatRankDef(threatRank).salvageBps;
}

export function computeSortieMultiplierBps(world: WorldState): number {
  const threatCapBps = getThreatRankDef(world.rules.threatRank).sortieMultCapBps;
  const ruleCapBps = world.rules.sortieMultCapBps > 0 ? world.rules.sortieMultCapBps : SORTIE_MULT_MAX_BPS;
  const capBps = maxInt(ruleCapBps, threatCapBps);
  return clampInt(
    BPS_ONE + world.economy.medalChainBps + world.economy.grazeMomentumBps - world.economy.shatterDebtBps,
    BPS_ONE,
    capBps,
  );
}

/**
 * Decoupled v0.4 Salvage multiplier (`SALVAGE_MULT_BONUS_DIVISOR = 4`):
 * caps at `1.0x–1.5x` at Threat 0 (vs 3.0x Score) and `1.875x` at Threat 5 (vs 4.5x Score).
 */
export function computeSalvageMultiplierBps(world: WorldState): number {
  const scoreMult = computeSortieMultiplierBps(world);
  const bonus = maxInt(0, scoreMult - BPS_ONE);
  return BPS_ONE + divTrunc(bonus, SALVAGE_MULT_BONUS_DIVISOR);
}

function mirrorTractorSalvageBonusBps(world: WorldState): number {
  if (world.rules.mirrorDisabled) return 0;
  let bestRank = 0;
  for (const p of world.players) {
    if (!p.active || (p.loadout.flags & MIRROR_FLAG_V3) === 0) continue;
    const rank = (p.loadout.flags >>> MIRROR_TRACTOR_SHIFT) & 0x3;
    if (rank > bestRank) bestRank = rank;
  }
  return bestRank * MIRROR_TRACTOR_SALVAGE_STEP_BPS;
}

export function addScore(world: WorldState, basePoints: number): void {
  world.economy.score += scaleBps(basePoints, computeSortieMultiplierBps(world));
}

export function addSalvage(world: WorldState, amount: number): void {
  if (!world.rules.rewardsEnabled || amount <= 0) return;
  world.economy.currentSectorSalvage += amount;
}

/** Ordinary Salvage (enemy kills, Salvage pickups) rides the decoupled Salvage multiplier (1.0x–1.5x at T0). */
export function addScaledSalvage(world: WorldState, rawSalvage: number): void {
  if (!world.rules.rewardsEnabled || rawSalvage <= 0) return;
  addSalvage(world, scaleBps(rawSalvage, computeSalvageMultiplierBps(world)));
}

/**
 * Sector fragment progress accumulates in isolation: nothing is banked until the sector
 * is banked, so a manual abort forfeits it while a clear or final death keeps 100%.
 * Strictly no-ops when `rewardsEnabled === false` (Boss Practice) or `fragmentsEnabled === false` (Drop-In).
 */
export function addFragmentProgress(world: WorldState, progress: number): void {
  if (!world.rules.rewardsEnabled || !world.rules.fragmentsEnabled || progress <= 0) return;
  world.economy.currentSectorFragmentProgress += progress;
}

/**
 * Credits fixed-pool Weapon Mastery XP on a sector clear (50/50 per pilot in 2P co-op;
 * 100% of pilot share to launch-frozen primary, 50% to secondary). Zero-leak gated on `rewardsEnabled`.
 */
export function creditWeaponMasteryXp(world: WorldState, clearXpReward: number): void {
  if (!world.rules.rewardsEnabled || clearXpReward <= 0) return;
  const rewardRateBps = world.rules.rewardRateBps;
  const pool = rewardRateBps !== BPS_ONE ? scaleBps(clearXpReward, rewardRateBps) : clearXpReward;
  if (pool <= 0) return;
  const activeCount = world.mode === 'coop' && world.players[1].active ? 2 : 1;
  const share = divTrunc(pool, activeCount);
  if (share <= 0) return;
  const addMastery = (weaponId: WeaponId, delta: number): void => {
    if (delta <= 0) return;
    world.economy.weaponMasteryXp[weaponId] = (world.economy.weaponMasteryXp[weaponId] ?? 0) + delta;
    world.economy.bankedRewards.weaponMasteryXp[weaponId] = (world.economy.bankedRewards.weaponMasteryXp[weaponId] ?? 0) + delta;
  };
  for (let i = 0; i < activeCount; i++) {
    const lo = world.players[i]!.loadout;
    addMastery(lo.primaryWeaponId, share);
    if (lo.secondaryWeaponId !== null) addMastery(lo.secondaryWeaponId, divTrunc(share, 2));
  }
}

/** Records a completed Challenge Contract strictly when `rules.rewardsEnabled === true`. */
export function recordCompletedContract(world: WorldState, contractId: ContractId): boolean {
  if (!world.rules.rewardsEnabled) return false;
  if (!world.economy.completedContractIds.includes(contractId)) {
    world.economy.completedContractIds.push(contractId);
  }
  if (!world.economy.bankedRewards.completedContractIds.includes(contractId)) {
    world.economy.bankedRewards.completedContractIds.push(contractId);
    return true;
  }
  return false;
}

function isPuristSquadron(world: WorldState): boolean {
  if (world.rules.mirrorDisabled !== true) return false;
  for (const p of world.players) {
    if (!p.active) continue;
    const lo = p.loadout;
    if (lo.airframeId !== 'chassis_balanced') return false;
    if (lo.primaryEvolutionId !== null || lo.secondaryEvolutionId !== null) return false;
    if (lo.shieldCore !== null || lo.wingman !== null || lo.ordnance !== null || lo.avionics !== null) return false;
  }
  return true;
}

function totalBombsUsed(world: WorldState): number {
  let total = 0;
  for (const p of world.players) {
    if (p.active) total += p.stats.bombsUsed;
  }
  return total;
}

/**
 * Deterministic sim-side Challenge Contract evaluator.
 * Strictly gated on `world.rules.rewardsEnabled === true`. `registry` resolves the active campaign order so the
 * "final sector" contracts (Purist Run, Threat III Conqueror) land on Classic Stage 10 as well as core Sector 6;
 * without one, the order is read from the sector id's campaign (core 6 / Classic 10).
 */
export function evaluateArmedContract(
  world: WorldState,
  trigger: 'boss_defeat' | 'graze',
  registry?: ContentRegistry,
): ContractId | null {
  if (!world.rules.rewardsEnabled) return null;
  const contractId = world.rules.armedContractId;
  if (contractId === null || !isKnownContractId(contractId)) return null;
  if (world.economy.completedContractIds.includes(contractId)) return null;

  const bossDefeated = trigger === 'boss_defeat' && world.boss.defeated && !world.boss.timedOut;
  const sectorIdx = world.timeline.sectorIndex;
  const sectorId = world.timeline.sectorId;
  // Last stage of the active campaign order (core S6 at index 5, Classic S10 at index 9).
  const finalSectorIndex =
    registry !== undefined
      ? resolveCampaignOrder(registry, sectorId).length - 1
      : isClassicSectorId(sectorId)
        ? CLASSIC_FINAL_SECTOR_INDEX
        : CORE_FINAL_SECTOR_INDEX;
  let satisfied = false;

  switch (contractId) {
    case 'contract_ghost_flight':
      satisfied = bossDefeated && sectorIdx >= 1 && world.timeline.sectorNoHitValid;
      break;
    case 'contract_surgical_dismantle':
      satisfied =
        bossDefeated &&
        world.boss.fullDismantled &&
        (sectorIdx === 1 || sectorIdx === 3 || sectorIdx === 5);
      break;
    case 'contract_speed_blitz':
      satisfied = bossDefeated && sectorIdx === 1 && world.tick <= CONTRACT_SPEED_BLITZ_MAX_TICKS;
      break;
    case 'contract_graze_master':
      // Strictly >= 250 grazes per individual active pilot (never combined across 2P).
      satisfied = world.players.some((p) => p.active && p.stats.grazes >= CONTRACT_GRAZE_MASTER_TARGET);
      break;
    case 'contract_purist_run':
      satisfied =
        bossDefeated &&
        world.rules.kind === 'campaign' &&
        world.rules.fullClearEligible &&
        sectorIdx >= finalSectorIndex &&
        isPuristSquadron(world);
      break;
    case 'contract_threat3_conqueror':
      // "Defeat the Final Campaign Boss": Core S6 Otakebi or Classic S10 Mega-Fortress.
      satisfied =
        bossDefeated &&
        world.rules.kind === 'campaign' &&
        sectorIdx >= finalSectorIndex &&
        world.rules.threatRank >= 3 &&
        ((world.boss.bossId !== null && FINAL_CAMPAIGN_BOSS_IDS.has(world.boss.bossId)) ||
          world.economy.bossesCleared.some((id) => FINAL_CAMPAIGN_BOSS_IDS.has(id)));
      break;
    case 'contract_iron_armada':
      satisfied =
        bossDefeated &&
        world.rules.startSectorIndex === 0 &&
        sectorIdx === 1 &&
        totalBombsUsed(world) === 0;
      break;
    case 'contract_ace_collector':
      satisfied = bossDefeated && world.economy.medalChainBps >= MEDAL_CHAIN_MAX_BPS;
      break;
  }

  if (!satisfied) return null;
  recordCompletedContract(world, contractId);
  return contractId;
}

/**
 * Single shared Extend gate (D1): both raw-medal milestones (`[30, 75]`) and Act-boss
 * `extendOnDefeat` funnel here, strictly enforcing `MAX_EXTENDS_PER_SORTIE = 2`.
 * Every active pilot not SittingOut/Eliminated (including DownedBeacon pilots) gains +1 life.
 */
export function awardExtend(world: WorldState, pilot: 0 | 1 = 0): boolean {
  const economy = world.economy;
  if (economy.extendsAwarded >= MAX_EXTENDS_PER_SORTIE) return false;
  economy.extendsAwarded += 1;
  for (const pl of world.players) {
    if (pl.active && pl.status !== 'SittingOut' && pl.status !== 'Eliminated') pl.lives += 1;
  }
  const ext = pushEvent(world.events, 'extend_awarded', world.tick, pilot);
  if (ext !== null) ext.value = 1;
  return true;
}

/**
 * Single reward-banking choke point: composes `actSalvageBps × rewardRateBps × threatSalvageBps`
 * via sequential BigInt-safe `scaleBps`, scales XP by `rewardRateBps`, banks whole fragments when
 * `fragmentsEnabled`, and credits Weapon Mastery XP on sector clear. Completely no-ops when
 * `rules.rewardsEnabled === false` (Boss Practice zero-leak contract).
 */
export function bankCurrentSectorRewards(world: WorldState, extraXp: number, registry: ContentRegistry): void {
  const economy = world.economy;
  if (!world.rules.rewardsEnabled) {
    economy.currentSectorSalvage = 0;
    economy.currentSectorXp = 0;
    economy.currentSectorFragmentProgress = 0;
    return;
  }

  // Resolves through the active campaign overlay so Classic Act II (13_000) / Act III (16_000) bank correctly.
  const actSalvageBps = resolveSectorDef(registry, world.timeline.sectorId).actSalvageBps;
  const rewardRateBps = world.rules.rewardRateBps;
  const threatSalvageBps = threatSalvageBpsForRank(world.rules.threatRank);
  const mirrorTractorBps = mirrorTractorSalvageBonusBps(world);

  let scaledSalvage = economy.currentSectorSalvage;
  if (mirrorTractorBps > 0) scaledSalvage = scaleBps(scaledSalvage, BPS_ONE + mirrorTractorBps);
  if (actSalvageBps !== BPS_ONE) scaledSalvage = scaleBps(scaledSalvage, actSalvageBps);
  if (rewardRateBps !== BPS_ONE) scaledSalvage = scaleBps(scaledSalvage, rewardRateBps);
  if (threatSalvageBps !== BPS_ONE) scaledSalvage = scaleBps(scaledSalvage, threatSalvageBps);
  economy.bankedRewards.salvage += scaledSalvage;

  const rawXp = economy.currentSectorXp + extraXp;
  const scaledXp = rewardRateBps !== BPS_ONE ? scaleBps(rawXp, rewardRateBps) : rawXp;
  economy.bankedRewards.squadronXp += scaledXp;

  if (world.rules.fragmentsEnabled) {
    const fragments = divTrunc(economy.currentSectorFragmentProgress, FRAGMENT_PROGRESS_PER_FRAGMENT);
    if (fragments > 0) {
      economy.bankedRewards.blueprintFragments += fragments;
      economy.currentSectorFragmentProgress -= fragments * FRAGMENT_PROGRESS_PER_FRAGMENT;
    }
  } else {
    economy.currentSectorFragmentProgress = 0;
  }

  if (extraXp > 0) creditWeaponMasteryXp(world, extraXp);
  economy.currentSectorSalvage = 0;
  economy.currentSectorXp = 0;
}

export function spawnPickup(world: WorldState, kind: PickupKind, x: number, y: number, value: number): void {
  const index = allocPickup(world);
  if (index === -1) return;
  const pk = world.pools.pickups[index];
  if (pk === undefined) return;
  pk.kind = kind;
  pk.x = x;
  pk.y = y;
  pk.vx = 0;
  pk.vy = PICKUP_DRIFT_VY;
  pk.value = value;
}

export type PowerIconOutcome = 'leveled' | 'substep' | 'surplus' | 'banked';

function killSurgeMedalBonusBps(p: PlayerState, registry?: ContentRegistry): number {
  let bonus = getActiveBoonValue(p.boons, 'boon_volt_kill_surge');
  const equipped = p.loadout.shieldCore;
  if (equipped !== null && equipped.moduleId === 'mod_shield_kill_surge' && registry !== undefined) {
    const def: ModuleDef | undefined = registry.modules[equipped.moduleId];
    if (def !== undefined) {
      const beh = def.tiers[equipped.tier === 'standard' ? 0 : equipped.tier === 'military' ? 1 : 2].behavior;
      if (beh.kind === 'kill_surge') bonus += beh.medalBonusBps;
    }
  }
  return bonus;
}

/** Surplus power icons pay the Squadron once (fixed score + Salvage + capacitor credit). */
export function awardPowerSurplus(world: WorldState, registry?: ContentRegistry): void {
  addScore(world, POWER_SURPLUS_SCORE);
  addSalvage(world, POWER_SURPLUS_SALVAGE);
  for (const pl of world.players) {
    if (pl.active && pl.status === 'Alive') {
      creditCapacitor(world, pl, POWER_SURPLUS_CAPACITOR, 'medal', killSurgeMedalBonusBps(pl, registry));
    }
  }
}

/**
 * v0.4 Pom Overcharge: every 3 surplus P icons at Lv 6 MAX upgrades one owned Core Boon
 * on `collector` by +1 Rank and pays +25 Salvage (replacing POWER_SURPLUS_SALVAGE = 12) + +8% Capacitor.
 */
function triggerPomOvercharge(world: WorldState, collector: PlayerState, registry?: ContentRegistry): void {
  const upgradeable = collector.boons.filter((b) => {
    const def = BOONS[b.boonId];
    return !def.isDuo && b.rank < def.maxRank;
  });
  let upgradedId = '';
  let upgradedRank = 0;
  if (upgradeable.length > 0) {
    const picked = upgradeable[nextInt(world.lootRng, upgradeable.length)]!;
    picked.rank += 1;
    upgradedId = picked.boonId;
    upgradedRank = picked.rank;
  }
  addScore(world, POWER_SURPLUS_SCORE);
  addSalvage(world, POM_OVERCHARGE_SALVAGE);
  for (const pl of world.players) {
    if (pl.active && pl.status === 'Alive') {
      creditCapacitor(world, pl, POM_OVERCHARGE_CAPACITOR, 'medal', killSurgeMedalBonusBps(pl, registry));
    }
  }
  const ev = pushEvent(world.events, 'pom_overcharge', world.tick, collector.pilot);
  if (ev !== null) {
    ev.xFx = collector.x;
    ev.yFx = collector.y;
    ev.kind = upgradedId;
    ev.value = upgradedRank;
  }
}

/**
 * Advances the pilot's own power tier using the ramping [1, 2, 3, 4, 5] curve up to `maxWeaponLevel`
 * (up to Lv 6 MAX in v0.5). Icons caught while downed bank on the beacon instead.
 */
export function applyPowerIconToPilot(
  p: PlayerState,
  maxWeaponLevel: WeaponLevel = MAX_WEAPON_LEVEL,
): PowerIconOutcome {
  if (p.status === 'DownedBeacon') {
    p.beacon.interveningPIcons += 1;
    return 'banked';
  }
  const required = pIconsRequiredForNextTier(p.weaponLevel, maxWeaponLevel);
  if (required <= 0) return 'surplus';
  p.pProgress += 1;
  if (p.pProgress >= required) {
    p.pProgress = 0;
    p.weaponLevel = minInt(maxWeaponLevel, p.weaponLevel + 1) as WeaponLevel;
    return 'leveled';
  }
  return 'substep';
}

/** Pilots still in the sortie: power icons and kill capacitor credit reach them. */
export function isPilotInSortie(p: PlayerState): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb' || p.status === 'DownedBeacon');
}

function pickupPullBit(kind: PickupKind): number {
  switch (kind) {
    case 'medal':
      return PICKUP_PULL_MASK.MEDAL;
    case 'bomb':
      return PICKUP_PULL_MASK.BOMB;
    case 'power':
      return PICKUP_PULL_MASK.POWER;
    default:
      return 0;
  }
}

/** Chain-neutral tractor radius in Fx (`max` of Medal Tractor, Aegis Boon, and `rf_medal_magnet`); 0 when none applies. */
function magnetRadiusForPickup(p: PlayerState, kind: PickupKind, registry: ContentRegistry): number {
  let radius = 0;
  const pullBit = pickupPullBit(kind);
  if ((p.loadout.flags & LOADOUT_FLAG.MEDAL_TRACTOR) !== 0 || p.loadout.medalTractorRadiusFx > 0) {
    const mask = p.loadout.medalTractorPullMask;
    if (mask === 0 || (mask & pullBit) !== 0) {
      radius = p.loadout.medalTractorRadiusFx > 0 ? p.loadout.medalTractorRadiusFx : MEDAL_TRACTOR_R_FX;
    }
  }
  if (pullBit !== 0) {
    const boonTractorFx = getActiveBoonValue(p.boons, 'boon_aegis_medal_tractor');
    if (boonTractorFx > radius) radius = boonTractorFx;
  }
  if (p.retrofits.includes('rf_medal_magnet')) {
    const effect = registry.retrofits.rf_medal_magnet.effect;
    const radiusBps = effect.kind === 'pickup_magnet' ? effect.radiusBps : MEDAL_MAGNET_RADIUS_BPS;
    radius = maxInt(radius, scaleBps(MEDAL_TRACTOR_R_FX, radiusBps));
  }
  return radius;
}

function pickupCollectRadiusFx(p: PlayerState): number {
  const masteryFlags = p.activeWeaponSlot === 0 ? p.loadout.primaryMasteryFlags : p.loadout.secondaryMasteryFlags;
  const firing = (p.prevInputMask & INPUT_BIT.FIRE) !== 0 || p.autofireEnabled;
  if (firing && (masteryFlags & MASTERY_FLAG.PICKUP_COMFORT) !== 0) {
    return PLAYER_PICKUP_R_FX + PICKUP_COMFORT_BONUS_FX;
  }
  return PLAYER_PICKUP_R_FX;
}

function hasActiveChainGrace(world: WorldState): boolean {
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    for (const c of p.beamGrazeCooldowns) {
      if (c.beamId === KILL_SURGE_CHAIN_GRACE_ID && c.expiresTick > world.tick) return true;
    }
  }
  return false;
}

function collectPickup(world: WorldState, collector: PlayerState, pkIdx: number, registry: ContentRegistry): boolean {
  const pk = world.pools.pickups[pkIdx];
  if (pk === undefined) return false;
  let openRetrofit = false;
  let scoreValue = 0;

  switch (pk.kind) {
    case 'power': {
      // One icon advances every pilot's own tier up to `rules.maxWeaponLevel`; surplus pays once.
      const maxLevel = world.rules.maxWeaponLevel;
      let surplus = false;
      for (const pl of world.players) {
        if (!isPilotInSortie(pl) || pl.status === 'DownedBeacon') continue;
        const oldLevel = pl.weaponLevel;
        const outcome = applyPowerIconToPilot(pl, maxLevel);
        const activeWeapon =
          pl.activeWeaponSlot === 0
            ? pl.loadout.primaryWeaponId
            : (pl.loadout.secondaryWeaponId ?? pl.loadout.primaryWeaponId);
        if (outcome === 'leveled') {
          const reachedMax = pl.weaponLevel >= maxLevel;
          const ev = pushEvent(world.events, 'weapon_level_up', world.tick, pl.pilot);
          if (ev !== null) {
            ev.xFx = pl.x;
            ev.yFx = pl.y;
            ev.weapon = activeWeapon;
            ev.chain = oldLevel;
            ev.value = pl.weaponLevel;
            ev.kind = reachedMax ? 'max' : 'level';
          }
          world.hitStopTicks = maxInt(
            world.hitStopTicks,
            reachedMax ? MAX_LEVEL_HITSTOP_TICKS : LEVEL_UP_HITSTOP_TICKS,
          );
        } else if (outcome === 'substep' || outcome === 'surplus') {
          if (outcome === 'surplus') surplus = true;
          const ev = pushEvent(world.events, 'power_pickup', world.tick, pl.pilot);
          if (ev !== null) {
            ev.xFx = pl.x;
            ev.yFx = pl.y;
            ev.weapon = activeWeapon;
            ev.chain = pl.pProgress;
            ev.value = outcome === 'surplus' ? POWER_SURPLUS_SCORE : pl.weaponLevel;
            if (outcome === 'substep') {
              const req = pIconsRequiredForNextTier(pl.weaponLevel, maxLevel);
              ev.kind = req > 1 && pl.pProgress === req - 1 ? 'substep_near' : 'substep';
            } else {
              ev.kind = 'surplus';
            }
          }
        }
      }
      // Downed pilots bank the icon on the beacon — unless it could only ever redeploy as surplus.
      for (const pl of world.players) {
        if (!isPilotInSortie(pl) || pl.status !== 'DownedBeacon') continue;
        if (surplus && pl.beacon.preDeathLevel >= maxLevel) continue;
        pl.beacon.interveningPIcons += 1;
        if (surplus) pl.beacon.interveningPaidPIcons += 1;
      }
      if (surplus) {
        // At Lv 6 MAX, every 3 surplus P icons on the collecting pilot triggers Pom Overcharge (+25 Salvage replacing +12).
        if (maxLevel >= 6 && collector.weaponLevel >= maxLevel) {
          collector.surplusPCount += 1;
          if (collector.surplusPCount >= OVERCHARGE_SURPLUS_P_INTERVAL) {
            collector.surplusPCount = 0;
            triggerPomOvercharge(world, collector, registry);
          } else {
            awardPowerSurplus(world, registry);
          }
        } else {
          awardPowerSurplus(world, registry);
        }
      }
      break;
    }
    case 'medal': {
      const economy = world.economy;
      economy.rawMedalsCollected += 1;
      economy.medalChainBps = minInt(MEDAL_CHAIN_MAX_BPS, economy.medalChainBps + MEDAL_CHAIN_STEP_BPS);
      scoreValue = pk.value > 0 ? pk.value : MEDAL_DEFAULT_SCORE;
      addScore(world, scoreValue);
      for (const pl of world.players) {
        creditCapacitor(world, pl, CAPACITOR_MEDAL_BASE, 'medal', killSurgeMedalBonusBps(pl, registry));
      }
      for (const milestone of EXTEND_RAW_MEDAL_MILESTONES) {
        if (economy.rawMedalsCollected !== milestone) continue;
        awardExtend(world, collector.pilot);
        break;
      }
      break;
    }
    case 'bomb': {
      if (collector.loadout.maxBombs <= 0) {
        // No bomb bay (Volt-Seeker): never wasted - converts into score, Salvage and Capacitor.
        addScore(world, NO_BAY_BOMB_SCORE);
        addScaledSalvage(world, NO_BAY_BOMB_SALVAGE);
        creditCapacitor(world, collector, NO_BAY_BOMB_CAPACITOR, 'medal');
      } else if (collector.bombs >= collector.loadout.maxBombs) addScore(world, 1000);
      else collector.bombs = minInt(collector.loadout.maxBombs, collector.bombs + 1);
      break;
    }
    case 'salvage': {
      scoreValue = pk.value > 0 ? pk.value : SALVAGE_DEFAULT_VALUE;
      addScaledSalvage(world, scoreValue);
      break;
    }
    case 'blueprint_fragment': {
      scoreValue = pk.value > 0 ? pk.value : FRAGMENT_DEFAULT_VALUE;
      addFragmentProgress(world, scoreValue);
      break;
    }
    case 'retrofit_crate': {
      openRetrofit = true;
      break;
    }
  }

  const e = pushEvent(world.events, 'pickup_collected', world.tick, collector.pilot);
  if (e !== null) {
    e.kind = pk.kind;
    e.xFx = pk.x;
    e.yFx = pk.y;
    if (pk.kind === 'medal') e.chain = divTrunc(world.economy.medalChainBps, MEDAL_CHAIN_STEP_BPS);
    else if (scoreValue > 0) e.value = scoreValue;
  }
  freeSlot(world.pools.pickups, pkIdx);
  return openRetrofit;
}

export interface PickupEconomyStepResult {
  readonly openRetrofit: boolean;
  readonly cratePickups: number;
  readonly queuedVictoryCrates: number;
  readonly missedCrates: number;
}

export function stepPickupsAndEconomy(world: WorldState, registry: ContentRegistry): PickupEconomyStepResult {
  let openRetrofit = false;
  let cratePickups = 0;
  let queuedVictoryCrates = 0;
  let missedCrates = 0;
  const pickups = world.pools.pickups;
  const inBossVictoryGrace =
    world.timeline.sectorClearInvuln &&
    !world.boss.timedOut &&
    (world.boss.defeated || world.boss.bossId === null);

  for (let i = 0; i < pickups.length; i++) {
    const pk = pickups[i];
    if (pk === undefined || !pk.active) continue;
    // Magnet clamp: a 25 px pull step must never overshoot the attracting pilot (12 px pickup
    // radius), or the pickup would oscillate at +-12.5 px forever. Within one step, snap instead.
    const magnetPilot = pk.magnetizedBy === -1 ? undefined : world.players[pk.magnetizedBy];
    if (
      magnetPilot !== undefined &&
      magnetPilot.active &&
      magnetPilot.status === 'Alive' &&
      fxWithinRadius(pk.x, pk.y, magnetPilot.x, magnetPilot.y, MAGNET_PULL_SPEED_FX)
    ) {
      pk.x = magnetPilot.x;
      pk.y = magnetPilot.y;
    } else {
      pk.x += pk.vx;
      pk.y += pk.vy;
    }
    pk.ageTicks += 1;

    let collector: PlayerState | null = null;
    let magnet: PlayerState | null = null;
    let magnetDistSq = 0;
    for (const p of world.players) {
      if (!p.active || p.status !== 'Alive') continue;
      const distSq = (p.x - pk.x) * (p.x - pk.x) + (p.y - pk.y) * (p.y - pk.y);
      if (inBossVictoryGrace) {
        // Victory Dance Sim Contract: auto-vacuum all active pickups toward nearest Alive pilot.
        if (magnet === null || distSq < magnetDistSq) {
          magnet = p;
          magnetDistSq = distSq;
        }
      } else {
        const radius = magnetRadiusForPickup(p, pk.kind, registry);
        if (radius > 0 && fxWithinRadius(pk.x, pk.y, p.x, p.y, radius)) {
          if (magnet === null || distSq < magnetDistSq) {
            magnet = p;
            magnetDistSq = distSq;
          }
        }
      }
      if (collector === null && fxWithinRadius(pk.x, pk.y, p.x, p.y, pickupCollectRadiusFx(p))) collector = p;
    }

    if (magnet !== null && collector === null) {
      const pull = fxAimVelocity(magnet.x - pk.x, magnet.y - pk.y, MAGNET_PULL_SPEED_FX);
      pk.vx = pull.vx;
      pk.vy = pull.vy;
      pk.magnetizedBy = magnet.pilot;
    } else if (pk.magnetizedBy !== -1 && magnet === null) {
      // Pilot left the tractor field: resume the gentle drift.
      pk.vx = 0;
      pk.vy = PICKUP_DRIFT_VY;
      pk.magnetizedBy = -1;
    }

    if (collector !== null) {
      if (collectPickup(world, collector, i, registry)) {
        if (inBossVictoryGrace) {
          // Never interrupt the 180t victory dance with a crate modal: queue its Boon cleanly for post-flyoff!
          queuedVictoryCrates += 1;
        } else {
          openRetrofit = true;
          cratePickups += 1;
        }
      }
      continue;
    }

    if (pk.y > PLAYFIELD_H_FX + PICKUP_OFFSCREEN_MARGIN_FX) {
      if (pk.kind === 'medal' && !inBossVictoryGrace && !hasActiveChainGrace(world)) {
        world.economy.medalChainBps = maxInt(0, world.economy.medalChainBps - MEDAL_CHAIN_STEP_BPS);
        pushEvent(world.events, 'medal_missed', world.tick);
      } else if (pk.kind === 'retrofit_crate') {
        // Guaranteed Draft Queue (gated on `isHadesBuildcraftWorld` in `step.ts` so legacy V2 never switches mode).
        missedCrates += 1;
      }
      freeSlot(pickups, i);
    }
  }
  return { openRetrofit, cratePickups, queuedVictoryCrates, missedCrates };
}
