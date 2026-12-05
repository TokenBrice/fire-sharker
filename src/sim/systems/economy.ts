/**
 * Economy & pickups (canonical Step 10): the sortie multiplier, score / salvage /
 * blueprint-fragment crediting, power-icon tiering, and pickup flight (tractor
 * magnet, collection, medal chain & raw-medal Extends).
 */
import { LOADOUT_FLAG, type ContentRegistry } from '@content/types';
import {
  BPS_ONE,
  CAPACITOR_MEDAL_BASE,
  EXTEND_RAW_MEDAL_MILESTONES,
  MAX_EXTENDS_PER_SORTIE,
  MAX_WEAPON_LEVEL,
  MEDAL_CHAIN_MAX_BPS,
  MEDAL_CHAIN_STEP_BPS,
  MEDAL_TRACTOR_R_FX,
  PLAYFIELD_H_FX,
  PLAYER_PICKUP_R_FX,
  SORTIE_MULT_MAX_BPS,
  pIconsRequiredForNextTier,
} from '@sim/constants';
import { clampInt, divTrunc, fxAimVelocity, fxWithinRadius, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocPickup, freeSlot, type PickupKind } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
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
/** Hit-stop freeze ticks on weapon level-up (4 t on MAX Lv 4, 2 t on Lv 2/3). */
export const LEVEL_UP_HITSTOP_TICKS = 2;
export const MAX_LEVEL_HITSTOP_TICKS = 4;
/** Each 100 units of sector fragment progress banks one blueprint fragment. */
const FRAGMENT_PROGRESS_PER_FRAGMENT = 100;
/** Tractor pull speed toward the attracting pilot (25 px/tick). */
const MAGNET_PULL_SPEED_FX = 6_400;
const MEDAL_MAGNET_RADIUS_BPS = 15_000;

export function computeSortieMultiplierBps(world: WorldState): number {
  return clampInt(
    BPS_ONE + world.economy.medalChainBps + world.economy.grazeMomentumBps - world.economy.shatterDebtBps,
    BPS_ONE,
    SORTIE_MULT_MAX_BPS,
  );
}

export function addScore(world: WorldState, basePoints: number): void {
  world.economy.score += scaleBps(basePoints, computeSortieMultiplierBps(world));
}

export function addSalvage(world: WorldState, amount: number): void {
  if (amount > 0) world.economy.currentSectorSalvage += amount;
}

/** Ordinary Salvage (enemy kills, Salvage pickups) rides the sortie multiplier; fixed payouts use `addSalvage`. */
export function addScaledSalvage(world: WorldState, rawSalvage: number): void {
  addSalvage(world, scaleBps(rawSalvage, computeSortieMultiplierBps(world)));
}

/**
 * Sector fragment progress accumulates in isolation: nothing is banked until the sector
 * is banked, so a manual abort forfeits it while a clear or final death keeps 100%.
 */
export function addFragmentProgress(world: WorldState, progress: number): void {
  world.economy.currentSectorFragmentProgress += progress;
}

/**
 * Banks the sector's earnings: current Salvage and XP (+ `extraXp`) move to the run rewards
 * and every 100 fragment progress becomes one blueprint fragment; the remainder carries over.
 */
export function bankCurrentSectorRewards(world: WorldState, extraXp = 0): void {
  const economy = world.economy;
  economy.bankedRewards.salvage += economy.currentSectorSalvage;
  economy.bankedRewards.squadronXp += economy.currentSectorXp + extraXp;
  const fragments = divTrunc(economy.currentSectorFragmentProgress, FRAGMENT_PROGRESS_PER_FRAGMENT);
  if (fragments > 0) {
    economy.bankedRewards.blueprintFragments += fragments;
    economy.currentSectorFragmentProgress -= fragments * FRAGMENT_PROGRESS_PER_FRAGMENT;
  }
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

/** Surplus power icons pay the Squadron once (fixed score + Salvage + capacitor credit). */
export function awardPowerSurplus(world: WorldState): void {
  addScore(world, POWER_SURPLUS_SCORE);
  addSalvage(world, POWER_SURPLUS_SALVAGE);
  for (const pl of world.players) {
    if (pl.active && pl.status === 'Alive') {
      creditCapacitor(world, pl, POWER_SURPLUS_CAPACITOR, 'medal');
    }
  }
}

/**
 * Advances the pilot's own power tier using the ramping [1, 2, 3] curve.
 * Icons caught while downed bank on the beacon instead.
 */
export function applyPowerIconToPilot(p: PlayerState): PowerIconOutcome {
  if (p.status === 'DownedBeacon') {
    p.beacon.interveningPIcons += 1;
    return 'banked';
  }
  const required = pIconsRequiredForNextTier(p.weaponLevel);
  if (required <= 0) return 'surplus';
  p.pProgress += 1;
  if (p.pProgress >= required) {
    p.pProgress = 0;
    p.weaponLevel = minInt(MAX_WEAPON_LEVEL, p.weaponLevel + 1) as 1 | 2 | 3 | 4;
    return 'leveled';
  }
  return 'substep';
}

/** Pilots still in the sortie: power icons and kill capacitor credit reach them. */
export function isPilotInSortie(p: PlayerState): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb' || p.status === 'DownedBeacon');
}

/** Tractor radius in Fx; 0 when the pilot has no medal tractor. */
function magnetRadiusFx(p: PlayerState, registry: ContentRegistry): number {
  let radius = (p.loadout.flags & LOADOUT_FLAG.MEDAL_TRACTOR) !== 0 ? MEDAL_TRACTOR_R_FX : 0;
  if (p.retrofits.includes('rf_medal_magnet')) {
    const effect = registry.retrofits.rf_medal_magnet.effect;
    const radiusBps = effect.kind === 'pickup_magnet' ? effect.radiusBps : MEDAL_MAGNET_RADIUS_BPS;
    radius = maxInt(radius, scaleBps(MEDAL_TRACTOR_R_FX, radiusBps));
  }
  return radius;
}

function collectPickup(world: WorldState, collector: PlayerState, pkIdx: number): boolean {
  const pk = world.pools.pickups[pkIdx];
  if (pk === undefined) return false;
  let openRetrofit = false;
  let scoreValue = 0;

  switch (pk.kind) {
    case 'power': {
      // One icon advances every pilot's own tier; surplus pays the Squadron at most once.
      let surplus = false;
      for (const pl of world.players) {
        if (!isPilotInSortie(pl) || pl.status === 'DownedBeacon') continue;
        const oldLevel = pl.weaponLevel;
        const outcome = applyPowerIconToPilot(pl);
        const activeWeapon =
          pl.activeWeaponSlot === 0
            ? pl.loadout.primaryWeaponId
            : (pl.loadout.secondaryWeaponId ?? pl.loadout.primaryWeaponId);
        if (outcome === 'leveled') {
          const ev = pushEvent(world.events, 'weapon_level_up', world.tick, pl.pilot);
          if (ev !== null) {
            ev.xFx = pl.x;
            ev.yFx = pl.y;
            ev.weapon = activeWeapon;
            ev.chain = oldLevel;
            ev.value = pl.weaponLevel;
            ev.kind = pl.weaponLevel === MAX_WEAPON_LEVEL ? 'max' : 'level';
          }
          world.hitStopTicks = maxInt(
            world.hitStopTicks,
            pl.weaponLevel === MAX_WEAPON_LEVEL ? MAX_LEVEL_HITSTOP_TICKS : LEVEL_UP_HITSTOP_TICKS,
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
            ev.kind = outcome;
          }
        }
      }
      // Downed pilots bank the icon on the beacon — unless it could only ever redeploy as surplus.
      for (const pl of world.players) {
        if (!isPilotInSortie(pl) || pl.status !== 'DownedBeacon') continue;
        if (surplus && pl.beacon.preDeathLevel >= MAX_WEAPON_LEVEL && pl.beacon.touchedByPartner) continue;
        pl.beacon.interveningPIcons += 1;
        if (surplus) pl.beacon.interveningPaidPIcons += 1;
      }
      if (surplus) awardPowerSurplus(world);
      break;
    }
    case 'medal': {
      const economy = world.economy;
      economy.rawMedalsCollected += 1;
      economy.medalChainBps = minInt(MEDAL_CHAIN_MAX_BPS, economy.medalChainBps + MEDAL_CHAIN_STEP_BPS);
      scoreValue = pk.value > 0 ? pk.value : MEDAL_DEFAULT_SCORE;
      addScore(world, scoreValue);
      for (const pl of world.players) creditCapacitor(world, pl, CAPACITOR_MEDAL_BASE, 'medal');
      if (economy.extendsAwarded < MAX_EXTENDS_PER_SORTIE) {
        for (const milestone of EXTEND_RAW_MEDAL_MILESTONES) {
          if (economy.rawMedalsCollected !== milestone) continue;
          economy.extendsAwarded += 1;
          for (const pl of world.players) {
            if (pl.active && pl.status !== 'SittingOut' && pl.status !== 'Eliminated') pl.lives += 1;
          }
          const ext = pushEvent(world.events, 'extend_awarded', world.tick, collector.pilot);
          if (ext !== null) ext.value = 1;
          break;
        }
      }
      break;
    }
    case 'bomb': {
      if (collector.bombs >= collector.loadout.maxBombs) addScore(world, 1000);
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

export function stepPickupsAndEconomy(world: WorldState, registry: ContentRegistry): { openRetrofit: boolean } {
  let openRetrofit = false;
  const pickups = world.pools.pickups;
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
      const radius = magnetRadiusFx(p, registry);
      if (radius > 0 && fxWithinRadius(pk.x, pk.y, p.x, p.y, radius)) {
        const distSq = (p.x - pk.x) * (p.x - pk.x) + (p.y - pk.y) * (p.y - pk.y);
        if (magnet === null || distSq < magnetDistSq) {
          magnet = p;
          magnetDistSq = distSq;
        }
      }
      if (collector === null && fxWithinRadius(pk.x, pk.y, p.x, p.y, PLAYER_PICKUP_R_FX)) collector = p;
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
      if (collectPickup(world, collector, i)) openRetrofit = true;
      continue;
    }

    if (pk.y > PLAYFIELD_H_FX + PICKUP_OFFSCREEN_MARGIN_FX) {
      if (pk.kind === 'medal') {
        world.economy.medalChainBps = maxInt(0, world.economy.medalChainBps - MEDAL_CHAIN_STEP_BPS);
        pushEvent(world.events, 'medal_missed', world.tick);
      }
      freeSlot(pickups, i);
    }
  }
  return { openRetrofit };
}
