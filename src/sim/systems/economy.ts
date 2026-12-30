/**
 * Economy & pickups (canonical Step 10): the sortie multiplier, pure Score crediting
 * (every reward yield is Score in v0.7), power-icon tiering with surplus payouts,
 * pickup flight (Tractor Focus magnet while focused, collection, medal chain & raw-medal Extends;
 * Gold Rush raises the shared chain cap and resets it on a miss; Salvage Rig shield cells pay their collector;
 * Split Charges bomb pickups add two half-charges).
 */
import type { ContentRegistry, WeaponLevel } from '@content/types';
import {
  BPS_ONE,
  CAPACITOR_MEDAL_BASE,
  EXTEND_RAW_MEDAL_MILESTONES,
  MAX_EXTENDS_PER_SORTIE,
  MAX_WEAPON_LEVEL,
  MEDAL_CHAIN_MAX_BPS,
  MEDAL_CHAIN_STEP_BPS,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_Y_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SHRIKE_CLOSE_AIR_KILL_CAP_MULT,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  WASP_BOMB_PICKUP_CAP_RAW,
  WASP_BOMB_PICKUP_SCORE,
  WASP_BOMB_PICKUP_SCORE_SHIELD_FULL,
  pIconsRequiredForNextTier,
} from '@sim/constants';
import { clampInt, divTrunc, fxAimVelocityInto, fxWithinRadius, maxInt, minInt, scaleBps, type FxVec2 } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocPickup, freeSlot, type PickupKind, type PickupSlot } from '@sim/state/pools';
import {
  effectiveBombStockCap,
  effectivePickupCollectRadiusFx,
  effectiveTractorRadiusFx,
  hasSystemFlag,
  usesHalfCharges,
} from '@sim/state/pilotStats';
import type { PlayerState, WorldState } from '@sim/state/world';
import { creditCapacitor } from './capacitor';
import { isPilotFocused } from './movement';
import { threatRankDef } from './threat';

/** Gentle downward drift for spawned pickups (0.625 px/tick). */
const PICKUP_DRIFT_VY = 160;
/** Pickups this far below the bottom edge are lost. */
const PICKUP_OFFSCREEN_MARGIN_FX = 4_096;
/** v0.8 R2: clamp spawned pickup X into [8 px, 262 px] so edge drops stay reachable under every plane's hull clamp. */
export const PICKUP_SPAWN_EDGE_MARGIN_FX = 2_048;
export const PICKUP_SPAWN_MIN_X_FX = PICKUP_SPAWN_EDGE_MARGIN_FX;
export const PICKUP_SPAWN_MAX_X_FX = PLAYFIELD_W_FX - PICKUP_SPAWN_EDGE_MARGIN_FX;
/** v0.8 R2.2: multi-pickup cluster layout constants (integer Q24.8 Fx). */
export const PICKUP_CLUSTER_SPACING_FX = 2_816; // 11 px horizontal spacing (>= 10 px min centre distance)
export const PICKUP_CLUSTER_ROW_SPACING_FX = 2_560; // 10 px vertical row spacing
export const PICKUP_CLUSTER_LATERAL_BIAS_FX = 4_608; // 18 px off collecting pilot's shot axis
const PICKUP_CLUSTER_ARCH_LIFT_FX = 512; // 2 px upward centre arch on >= 3-coin rows
/** Default payout when a pickup carries no explicit value. */
const MEDAL_DEFAULT_SCORE = 200;
export const POWER_SURPLUS_SCORE = 1_000;
const POWER_SURPLUS_CAPACITOR = 30_000;
/** Volt Wasp (`no_bomb_bay`) bomb pickup conversion: Score (+ more when the shield is already full) and raw Capacitor. */
export {
  WASP_BOMB_PICKUP_SCORE as NO_BAY_BOMB_SCORE,
  WASP_BOMB_PICKUP_SCORE_SHIELD_FULL as NO_BAY_BOMB_SCORE_SHIELD_FULL,
  WASP_BOMB_PICKUP_CAP_RAW as NO_BAY_BOMB_CAPACITOR,
};
/** Hit-stop freeze ticks on weapon level-up (4 t on MAX, 2 t on intermediate levels). */
export const LEVEL_UP_HITSTOP_TICKS = 2;
export const MAX_LEVEL_HITSTOP_TICKS = 4;
/** Tractor pull speed toward the attracting pilot (25 px/tick). */
const MAGNET_PULL_SPEED_FX = 6_400;
/** Gold Rush: medals caught above this line (top third of the playfield) advance the chain twice. */
const GOLD_RUSH_TOP_Y_FX = divTrunc(PLAYFIELD_H_FX, 3);

/** Registry slice the sortie multiplier reads. Weapon contexts carry the live registry behind a narrower type. */
export type ScoreTables = Partial<Pick<ContentRegistry, 'threatRanks'>>;

/** Gold Rush lifts the sortie-multiplier cap by as much as it lifts the medal chain, so the longer chain pays. */
export function computeSortieMultiplierBps(world: WorldState, registry: ScoreTables): number {
  const threatRanks = registry.threatRanks;
  const threatCapBps = threatRanks === undefined ? 0 : threatRankDef({ threatRanks }, world.rules.threatRank).sortieMultCapBps;
  const capBps = maxInt(world.rules.sortieMultCapBps, threatCapBps) + medalChainMaxBps(world) - MEDAL_CHAIN_MAX_BPS;
  return clampInt(
    BPS_ONE + world.economy.medalChainBps + world.economy.grazeMomentumBps - world.economy.shatterDebtBps,
    BPS_ONE,
    capBps,
  );
}

/** Credits Score through the sortie multiplier (every enemy / boss / sector / pickup payout lands here). */
export function addScore(world: WorldState, basePoints: number, registry: ScoreTables): void {
  world.economy.score += scaleBps(basePoints, computeSortieMultiplierBps(world, registry));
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

export function spawnPickup(world: WorldState, kind: PickupKind, x: number, y: number, value: number): void {
  const index = allocPickup(world);
  if (index === -1) return;
  const pk = world.pools.pickups[index];
  if (pk === undefined) return;
  pk.kind = kind;
  pk.x = clampInt(x, PICKUP_SPAWN_MIN_X_FX, PICKUP_SPAWN_MAX_X_FX);
  pk.y = y;
  pk.vx = 0;
  pk.vy = PICKUP_DRIFT_VY;
  pk.value = value;
}

/**
 * Resolves the collecting pilot's X coordinate for lateral cluster placement.
 * In co-op, prefers the pilot credited with the kill (`creditPilot`), falling back to the
 * first Alive/active pilot or playfield centre when no pilot is active.
 */
export function resolvePickupCreditPilotX(world: WorldState, creditPilot: 0 | 1 | -1 = -1): number {
  if (creditPilot === 0 || creditPilot === 1) {
    const credited = world.players[creditPilot];
    if (credited.active && credited.status !== 'SittingOut' && credited.status !== 'Eliminated') {
      return credited.x;
    }
  }
  for (const pl of world.players) {
    if (pl.active && pl.status === 'Alive') return pl.x;
  }
  for (const pl of world.players) {
    if (pl.active) return pl.x;
  }
  return PLAYFIELD_W_FX >> 1;
}

/**
 * Spawns `count` pickups from one event as a deterministic non-overlapping short arc biased laterally
 * off the credited pilot's shot axis (nearest coin at least `PICKUP_CLUSTER_LATERAL_BIAS_FX` to one
 * side inside `[8, 262] px`, coins spaced `>= PICKUP_CLUSTER_SPACING_FX` apart).
 * Single-pickup events (`count === 1`) delegate directly to `spawnPickup`.
 */
export function spawnPickupCluster(
  world: WorldState,
  kind: PickupKind,
  count: number,
  x: number,
  y: number,
  value: number,
  creditPilot: 0 | 1 | -1 = -1,
): void {
  if (count <= 0) return;
  if (count === 1) {
    spawnPickup(world, kind, x, y, value);
    return;
  }

  const pilotX = resolvePickupCreditPilotX(world, creditPilot);
  const rowCap = count <= 6 ? 3 : 4;
  const rows = divTrunc(count + rowCap - 1, rowCap);
  const firstRowCols = minInt(count, rowCap);
  const baseSpanX = (firstRowCols - 1) * PICKUP_CLUSTER_SPACING_FX;
  // Staggered odd rows of equal width extend half a step further than row 0.
  const hasFullOddRow = rows >= 2 && count - rowCap >= rowCap;
  const halfStep = PICKUP_CLUSTER_SPACING_FX >> 1;
  const maxSpanX = baseSpanX + (hasFullOddRow ? halfStep : 0);

  const roomLeft = pilotX - PICKUP_SPAWN_MIN_X_FX;
  const roomRight = PICKUP_SPAWN_MAX_X_FX - pilotX;
  const minSideRoom = PICKUP_CLUSTER_LATERAL_BIAS_FX + maxSpanX;

  let side: 1 | -1;
  if (x >= pilotX + PICKUP_CLUSTER_LATERAL_BIAS_FX + (maxSpanX >> 1) && roomRight >= minSideRoom) {
    side = 1;
  } else if (x <= pilotX - PICKUP_CLUSTER_LATERAL_BIAS_FX - (maxSpanX >> 1) && roomLeft >= minSideRoom) {
    side = -1;
  } else {
    side = roomRight >= roomLeft ? 1 : -1;
  }

  let leftX: number;
  if (side === 1) {
    const minLeft = minInt(pilotX + PICKUP_CLUSTER_LATERAL_BIAS_FX, PICKUP_SPAWN_MAX_X_FX - maxSpanX);
    const maxLeft = maxInt(minLeft, PICKUP_SPAWN_MAX_X_FX - maxSpanX);
    leftX = clampInt(x - (maxSpanX >> 1), minLeft, maxLeft);
  } else {
    const maxRight = maxInt(pilotX - PICKUP_CLUSTER_LATERAL_BIAS_FX, PICKUP_SPAWN_MIN_X_FX + maxSpanX);
    const minRight = minInt(maxRight, PICKUP_SPAWN_MIN_X_FX + maxSpanX);
    const rightX = clampInt(x + (maxSpanX >> 1), minRight, maxRight);
    leftX = rightX - maxSpanX;
  }

  const totalHeight = (rows - 1) * PICKUP_CLUSTER_ROW_SPACING_FX;
  const baseY = clampInt(
    y,
    PLAYER_MIN_Y_FX + PICKUP_CLUSTER_ARCH_LIFT_FX + (totalHeight >> 1),
    PLAYER_MAX_Y_FX - (totalHeight - (totalHeight >> 1)),
  );

  let spawned = 0;
  for (let row = 0; row < rows; row++) {
    const rowCols = minInt(rowCap, count - spawned);
    const rowSpanX = (rowCols - 1) * PICKUP_CLUSTER_SPACING_FX;
    const rowStartX =
      (row & 1) === 1 && rowCols === firstRowCols
        ? leftX + halfStep
        : leftX + ((baseSpanX - rowSpanX) >> 1);
    const rowY = baseY + row * PICKUP_CLUSTER_ROW_SPACING_FX - (totalHeight >> 1);

    for (let col = 0; col < rowCols; col++) {
      const px = rowStartX + col * PICKUP_CLUSTER_SPACING_FX;
      const isInnerArch = row === 0 && rowCols >= 3 && col > 0 && col < rowCols - 1;
      const py = rowY - (isInnerArch ? PICKUP_CLUSTER_ARCH_LIFT_FX : 0);
      spawnPickup(world, kind, px, clampInt(py, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX), value);
      spawned += 1;
    }
  }
}

export type PowerIconOutcome = 'leveled' | 'progress' | 'surplus' | 'banked';

/** Surplus P icons past the tier cap pay the collecting (or reviving) pilot: fixed Score + raw Capacitor credit. */
export function awardPowerSurplus(world: WorldState, collector: PlayerState, registry: ContentRegistry): void {
  addScore(world, POWER_SURPLUS_SCORE, registry);
  creditCapacitor(world, collector, POWER_SURPLUS_CAPACITOR, 'medal');
}

/**
 * Advances the pilot's own power tier using the ramping [1, 2, 3, 4, 5] curve up to `maxWeaponLevel`
 * (Lv 6 MAX). Icons caught while downed bank on the beacon instead.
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
  p.pIconsInTier += 1;
  if (p.pIconsInTier >= required) {
    p.pIconsInTier = 0;
    p.weaponLevel = minInt(maxWeaponLevel, p.weaponLevel + 1) as WeaponLevel;
    return 'leveled';
  }
  return 'progress';
}

/** Pilots still in the sortie: power icons and kill capacitor credit reach them. */
export function isPilotInSortie(p: PlayerState): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb' || p.status === 'DownedBeacon');
}

/**
 * Single magnet source (`tractorRadiusFx` from Tractor Focus) for medals, P icons, bombs and shield cells,
 * live only while the pilot is focused; 0 = no magnet.
 */
function magnetRadiusForPickup(world: WorldState, p: PlayerState, kind: PickupKind): number {
  if (kind !== 'medal' && kind !== 'power' && kind !== 'bomb' && kind !== 'shield_cell') return 0;
  if (!isPilotFocused(world, p)) return 0;
  return effectiveTractorRadiusFx(p);
}

/** Gold Rush is shared world state: live while any living or deathbomb-eligible pilot carries `GOLD_RUSH`. */
export function isGoldRushActive(world: WorldState): boolean {
  for (const p of world.players) {
    if (p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb') && hasSystemFlag(p, SYS_FLAG.GOLD_RUSH)) return true;
  }
  return false;
}

/** Medal chain ceiling (`MEDAL_CHAIN_MAX_BPS`, or `goldRushChainMaxBps` while Gold Rush is live). */
export function medalChainMaxBps(world: WorldState): number {
  return isGoldRushActive(world) ? SYSTEM_MODULE_PARAMS.goldRushChainMaxBps : MEDAL_CHAIN_MAX_BPS;
}

/** Settles the medal chain and its shatter debt under the current ceiling (a swapped-out Gold Rush lowers it). */
export function clampMedalChainToCap(world: WorldState): void {
  const max = medalChainMaxBps(world);
  const economy = world.economy;
  economy.medalChainBps = minInt(economy.medalChainBps, max);
  economy.shatterDebtBps = minInt(economy.shatterDebtBps, max);
}

/** Pay each pilot once. Close air support doubles only the shooter's raw share, before chassis scaling. */
export function creditKillCapacitor(world: WorldState, capacitorValue: number, closeAirShooter: PlayerState | null = null): void {
  for (const pl of world.players) {
    if (hasSystemFlag(pl, SYS_FLAG.SALVAGE_RIG)) continue;
    const close = pl === closeAirShooter;
    const raw = close ? capacitorValue * SHRIKE_CLOSE_AIR_KILL_CAP_MULT : capacitorValue;
    creditCapacitor(world, pl, raw, close ? 'close_kill' : 'kill');
  }
}

/** Returns `'crate'` when the collected pickup was a Zeppelin module crate (the caller decides defer vs. immediate offer). */
function collectPickup(world: WorldState, collector: PlayerState, pkIdx: number, registry: ContentRegistry): 'crate' | null {
  const pk = world.pools.pickups[pkIdx];
  if (pk === undefined) return null;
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
        if (outcome === 'leveled') {
          const reachedMax = pl.weaponLevel >= maxLevel;
          const ev = pushEvent(world.events, 'weapon_level_up', world.tick, pl.pilot);
          if (ev !== null) {
            ev.xFx = pl.x;
            ev.yFx = pl.y;
            ev.weapon = pl.weaponId;
            ev.chain = oldLevel;
            ev.value = pl.weaponLevel;
            ev.kind = reachedMax ? 'max' : 'level';
          }
          world.hitStopTicks = maxInt(
            world.hitStopTicks,
            reachedMax ? MAX_LEVEL_HITSTOP_TICKS : LEVEL_UP_HITSTOP_TICKS,
          );
        } else if (outcome === 'progress' || outcome === 'surplus') {
          if (outcome === 'surplus') surplus = true;
          const ev = pushEvent(world.events, 'power_pickup', world.tick, pl.pilot);
          if (ev !== null) {
            ev.xFx = pl.x;
            ev.yFx = pl.y;
            ev.weapon = pl.weaponId;
            ev.chain = pl.pIconsInTier;
            ev.value = outcome === 'surplus' ? POWER_SURPLUS_SCORE : pl.weaponLevel;
            if (outcome === 'progress') {
              const req = pIconsRequiredForNextTier(pl.weaponLevel, maxLevel);
              ev.kind = req > 1 && pl.pIconsInTier === req - 1 ? 'substep_near' : 'substep';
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
      if (surplus) awardPowerSurplus(world, collector, registry);
      break;
    }
    case 'medal': {
      const economy = world.economy;
      economy.rawMedalsCollected += 1;
      // Gold Rush: a Gold Rush pilot's catch in the top third of the playfield advances the chain twice.
      const steps =
        hasSystemFlag(collector, SYS_FLAG.GOLD_RUSH) && pk.y < GOLD_RUSH_TOP_Y_FX ? SYSTEM_MODULE_PARAMS.goldRushTopSteps : 1;
      economy.medalChainBps = minInt(medalChainMaxBps(world), economy.medalChainBps + steps * MEDAL_CHAIN_STEP_BPS);
      scoreValue = pk.value > 0 ? pk.value : MEDAL_DEFAULT_SCORE;
      addScore(world, scoreValue, registry);
      for (const pl of world.players) {
        creditCapacitor(world, pl, CAPACITOR_MEDAL_BASE, 'medal');
      }
      for (const milestone of EXTEND_RAW_MEDAL_MILESTONES) {
        if (economy.rawMedalsCollected !== milestone) continue;
        awardExtend(world, collector.pilot);
        break;
      }
      break;
    }
    case 'bomb': {
      // Split Charges: the stock counts half-charges, so a bomb pickup is worth two.
      const maxBombs = effectiveBombStockCap(collector);
      const units = usesHalfCharges(collector) ? 2 : 1;
      if (maxBombs <= 0) {
        // No bomb bay (Volt Wasp): never wasted — pays Score and raw Capacitor through the normal gates.
        const shieldFull = collector.shieldCharges >= collector.combatStats.maxShieldCharges;
        addScore(world, shieldFull ? WASP_BOMB_PICKUP_SCORE_SHIELD_FULL : WASP_BOMB_PICKUP_SCORE, registry);
        creditCapacitor(world, collector, WASP_BOMB_PICKUP_CAP_RAW, 'medal');
      } else if (collector.bombs >= maxBombs) {
        addScore(world, 1_000, registry);
      } else {
        collector.bombs = minInt(maxBombs, collector.bombs + units);
      }
      break;
    }
    case 'shield_cell':
      // Salvage Rig cell: whoever collects it banks its Capacitor through the normal gates.
      creditCapacitor(world, collector, pk.value, 'cell');
      break;
    case 'retrofit_crate': {
      const e = pushEvent(world.events, 'pickup_collected', world.tick, collector.pilot);
      if (e !== null) {
        e.kind = pk.kind;
        e.xFx = pk.x;
        e.yFx = pk.y;
      }
      freeSlot(world.pools.pickups, pkIdx);
      return 'crate';
    }
    case 'medal_cache':
      break;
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
  return null;
}

export interface PickupEconomyStepResult {
  /** A Zeppelin crate was collected this tick (the caller defers it or opens the Refit Bay). */
  readonly cratePickup: boolean;
  /** Collected during the Victory Dance grace (never interrupt the dance with a modal). */
  readonly crateInVictoryGrace: boolean;
}

const PICKUP_AIM_SCRATCH: FxVec2 = { vx: 0, vy: 0 };
const ECONOMY_RES_NONE: PickupEconomyStepResult = { cratePickup: false, crateInVictoryGrace: false };
const ECONOMY_RES_CRATE: PickupEconomyStepResult = { cratePickup: true, crateInVictoryGrace: false };
const ECONOMY_RES_CRATE_GRACE: PickupEconomyStepResult = { cratePickup: true, crateInVictoryGrace: true };

function releaseMagnet(pk: PickupSlot): void {
  pk.vx = 0;
  pk.vy = PICKUP_DRIFT_VY;
  pk.magnetizedBy = -1;
}

export function stepPickupsAndEconomy(world: WorldState, registry: ContentRegistry): PickupEconomyStepResult {
  let cratePickup = false;
  let crateInVictoryGrace = false;
  const pickups = world.pools.pickups;
  const inBossVictoryGrace =
    world.timeline.sectorClearInvuln &&
    !world.boss.timedOut &&
    (world.boss.defeated || world.boss.bossId === null);

  for (let i = 0; i < pickups.length; i++) {
    const pk = pickups[i];
    if (pk === undefined || !pk.active) continue;
    // Drop the previous tick's pull before either movement or snap on physical Focus release.
    const magnetPilot = pk.magnetizedBy === -1 ? undefined : world.players[pk.magnetizedBy];
    const pulling = magnetPilot !== undefined && magnetPilot.active && magnetPilot.status === 'Alive' &&
      (inBossVictoryGrace || magnetRadiusForPickup(world, magnetPilot, pk.kind) > 0);
    if (pk.magnetizedBy !== -1 && !pulling) releaseMagnet(pk);
    // Within one pull step, snap to avoid overshooting the 12 px collection radius.
    if (pulling && fxWithinRadius(pk.x, pk.y, magnetPilot.x, magnetPilot.y, MAGNET_PULL_SPEED_FX)) {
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
        const radius = magnetRadiusForPickup(world, p, pk.kind);
        if (radius > 0 && fxWithinRadius(pk.x, pk.y, p.x, p.y, radius)) {
          if (magnet === null || distSq < magnetDistSq) {
            magnet = p;
            magnetDistSq = distSq;
          }
        }
      }
      if (collector === null && fxWithinRadius(pk.x, pk.y, p.x, p.y, effectivePickupCollectRadiusFx(p))) collector = p;
    }

    if (magnet !== null && collector === null) {
      const pull = fxAimVelocityInto(magnet.x - pk.x, magnet.y - pk.y, MAGNET_PULL_SPEED_FX, PICKUP_AIM_SCRATCH);
      pk.vx = pull.vx;
      pk.vy = pull.vy;
      pk.magnetizedBy = magnet.pilot;
    } else if (pk.magnetizedBy !== -1 && magnet === null) {
      // Pilot left the tractor field: resume the gentle drift.
      releaseMagnet(pk);
    }

    if (collector !== null) {
      if (collectPickup(world, collector, i, registry) === 'crate') {
        cratePickup = true;
        if (inBossVictoryGrace) crateInVictoryGrace = true;
      }
      continue;
    }

    // Even with both pilots down, a clean clear banks all surviving crates in the hand-off sweep.
    if (inBossVictoryGrace && pk.kind === 'retrofit_crate') continue;
    if (pk.y > PLAYFIELD_H_FX + PICKUP_OFFSCREEN_MARGIN_FX) {
      if (pk.kind === 'medal' && !inBossVictoryGrace) {
        // Gold Rush: a missed medal resets the chain to x1 instead of stepping it down.
        world.economy.medalChainBps = isGoldRushActive(world) ? 0 : maxInt(0, world.economy.medalChainBps - MEDAL_CHAIN_STEP_BPS);
        // Shatter debt is cut from the chain's own bonus: it never outlives the chain it came from.
        world.economy.shatterDebtBps = minInt(world.economy.shatterDebtBps, world.economy.medalChainBps);
        pushEvent(world.events, 'medal_missed', world.tick);
      }
      // An escaped Zeppelin or an off-screen crate is permanently lost (never queued).
      freeSlot(pickups, i);
    }
  }
  if (!cratePickup) return ECONOMY_RES_NONE;
  return crateInVictoryGrace ? ECONOMY_RES_CRATE_GRACE : ECONOMY_RES_CRATE;
}
