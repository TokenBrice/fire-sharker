/**
 * Economy & pickups (canonical Step 10): the sortie multiplier, pure Score crediting
 * (every reward yield is Score in v0.7), power-icon tiering with surplus payouts,
 * pickup flight (single tractor magnet source, collection, medal chain & raw-medal Extends).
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
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  pIconsRequiredForNextTier,
} from '@sim/constants';
import { clampInt, divTrunc, fxAimVelocity, fxWithinRadius, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocPickup, freeSlot, type PickupKind } from '@sim/state/pools';
import {
  effectiveKillCapacitorRateBps,
  effectivePickupCollectRadiusFx,
  effectiveTractorRadiusFx,
  hasSystemFlag,
} from '@sim/state/pilotStats';
import type { PlayerState, WorldState } from '@sim/state/world';
import { creditCapacitor } from './capacitor';
import { threatRankDef } from './threat';

/** Gentle downward drift for spawned pickups (0.625 px/tick). */
const PICKUP_DRIFT_VY = 160;
/** Pickups this far below the bottom edge are lost. */
const PICKUP_OFFSCREEN_MARGIN_FX = 4_096;
/** v0.8 R2: clamp spawned pickup X into [8 px, 262 px] so edge drops stay reachable under every plane's hull clamp. */
const PICKUP_SPAWN_EDGE_MARGIN_FX = 2_048;
/** Default payout when a pickup carries no explicit value. */
const MEDAL_DEFAULT_SCORE = 200;
export const POWER_SURPLUS_SCORE = 1_000;
const POWER_SURPLUS_CAPACITOR = 30_000;
/** Volt Wasp (`no_bomb_bay`) bomb pickup conversion: Score (+ more when the shield is already full) and raw Capacitor. */
export const NO_BAY_BOMB_SCORE = 1_500;
export const NO_BAY_BOMB_SCORE_SHIELD_FULL = 3_000;
export const NO_BAY_BOMB_CAPACITOR = 120_000;
/** Hit-stop freeze ticks on weapon level-up (4 t on MAX, 2 t on intermediate levels). */
export const LEVEL_UP_HITSTOP_TICKS = 2;
export const MAX_LEVEL_HITSTOP_TICKS = 4;
/** Tractor pull speed toward the attracting pilot (25 px/tick). */
const MAGNET_PULL_SPEED_FX = 6_400;

export function computeSortieMultiplierBps(world: WorldState, registry: ContentRegistry): number {
  const threatCapBps = threatRankDef(registry, world.rules.threatRank).sortieMultCapBps;
  const capBps = maxInt(world.rules.sortieMultCapBps, threatCapBps);
  return clampInt(
    BPS_ONE + world.economy.medalChainBps + world.economy.grazeMomentumBps - world.economy.shatterDebtBps,
    BPS_ONE,
    capBps,
  );
}

/** Credits Score through the sortie multiplier (every enemy / boss / sector / pickup payout lands here). */
export function addScore(world: WorldState, basePoints: number, registry: ContentRegistry): void {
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
  pk.x = clampInt(x, PICKUP_SPAWN_EDGE_MARGIN_FX, PLAYFIELD_W_FX - PICKUP_SPAWN_EDGE_MARGIN_FX);
  pk.y = y;
  pk.vx = 0;
  pk.vy = PICKUP_DRIFT_VY;
  pk.value = value;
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

/** Single magnet source (`tractorRadiusFx` from the Tractor Array module) for medals, P icons and bombs; 0 = no magnet. */
function magnetRadiusForPickup(p: PlayerState, kind: PickupKind): number {
  if (kind !== 'medal' && kind !== 'power' && kind !== 'bomb') return 0;
  return effectiveTractorRadiusFx(p);
}

/** Kill Surge `KILL_CHAIN_GRACE`: any Alive pilot inside its grace window keeps the medal chain on a miss. */
function hasActiveChainGrace(world: WorldState): boolean {
  for (const p of world.players) {
    if (p.active && p.status === 'Alive' && hasSystemFlag(p, SYS_FLAG.KILL_CHAIN_GRACE) && p.killChainGraceUntilTick > world.tick) {
      return true;
    }
  }
  return false;
}

/** Credits a kill to the team (Kill Surge bonus on every pilot still in the sortie); refreshes the killer's medal-chain grace. */
export function creditKillCapacitor(world: WorldState, killer: PlayerState | null, capacitorValue: number): void {
  for (const pl of world.players) {
    if (!pl.active || pl.status === 'SittingOut' || pl.status === 'Eliminated') continue;
    creditCapacitor(world, pl, capacitorValue, 'kill', effectiveKillCapacitorRateBps(pl));
  }
  if (killer !== null && killer.active && killer.status === 'Alive' && hasSystemFlag(killer, SYS_FLAG.KILL_CHAIN_GRACE)) {
    killer.killChainGraceUntilTick = world.tick + SYSTEM_MODULE_PARAMS.killChainGraceTicks;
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
      economy.medalChainBps = minInt(MEDAL_CHAIN_MAX_BPS, economy.medalChainBps + MEDAL_CHAIN_STEP_BPS);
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
      const maxBombs = collector.combatStats.maxBombs;
      if (maxBombs <= 0) {
        // No bomb bay (Volt Wasp): never wasted — pays Score and raw Capacitor through the normal gates.
        const shieldFull = collector.shieldCharges >= collector.combatStats.maxShieldCharges;
        addScore(world, shieldFull ? NO_BAY_BOMB_SCORE_SHIELD_FULL : NO_BAY_BOMB_SCORE, registry);
        creditCapacitor(world, collector, NO_BAY_BOMB_CAPACITOR, 'medal');
      } else if (collector.bombs >= maxBombs) {
        addScore(world, 1_000, registry);
      } else {
        collector.bombs = minInt(maxBombs, collector.bombs + 1);
      }
      break;
    }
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
        const radius = magnetRadiusForPickup(p, pk.kind);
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
      if (collectPickup(world, collector, i, registry) === 'crate') {
        cratePickup = true;
        if (inBossVictoryGrace) crateInVictoryGrace = true;
      }
      continue;
    }

    if (pk.y > PLAYFIELD_H_FX + PICKUP_OFFSCREEN_MARGIN_FX) {
      if (pk.kind === 'medal' && !inBossVictoryGrace && !hasActiveChainGrace(world)) {
        world.economy.medalChainBps = maxInt(0, world.economy.medalChainBps - MEDAL_CHAIN_STEP_BPS);
        pushEvent(world.events, 'medal_missed', world.tick);
      }
      // An escaped Zeppelin or an off-screen crate is permanently lost (never queued).
      freeSlot(pickups, i);
    }
  }
  return { cratePickup, crateInVictoryGrace };
}
