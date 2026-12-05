/**
 * Combat resolution (canonical Steps 6-9 Pass 1): bombs & deathbombs, core-hitbox
 * collisions with the shield-shatter breaker, co-op rescue beacons, the graze ring,
 * and player-shot damage / kill settlement.
 */
import { LOADOUT_FLAG, type ContentRegistry, type EvolutionBehaviorDef, type ModuleDef, type RetrofitEffectDef } from '@content/types';
import {
  BEAM_GRAZE_COOLDOWN_TICKS,
  BOMB_FRAG_GRAZE_DIRECT,
  BOMB_MAX_HOLD_TICKS,
  BOMB_POST_BLAST_IFRAMES_TICKS,
  BOSS_CORE_ARMOR_MULT_BPS,
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  CAPACITOR_GRAZE_BASE,
  CAPACITOR_LOCKOUT_TICKS,
  DEATHBOMB_WINDOW_TICKS,
  MAX_WEAPON_LEVEL,
  MIN_CHARGE_RECHARGE_TICKS,
  PLAYER_GRAZE_R_FX,
  PLAYER_HITBOX_R_FX,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_Y_FX,
  RESCUE_BEACON_FAST_TICKS,
  RESCUE_BEACON_FULL_TICKS,
  RESCUE_BEACON_TOUCH_R_FX,
  RESPAWN_IFRAMES_TICKS,
  SHATTER_BREAKER_WINDOW_TICKS,
  SHATTER_CHAIN_WINDOW_TICKS,
  SHATTER_IFRAMES_BASE_TICKS,
  SHATTER_IFRAMES_CHAIN_TICKS,
  SHATTER_PULSE_R_FX,
  TICK_HZ,
} from '@sim/constants';
import {
  ANGLE_UP,
  absInt,
  clampInt,
  divFloor,
  divTrunc,
  fxCos,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocHazard, allocPlayerShot, freeSlot, type EnemySlot, type PlayerShotSlot } from '@sim/state/pools';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import { addBombFragments, creditCapacitor } from './capacitor';
import {
  LEVEL_UP_HITSTOP_TICKS,
  MAX_LEVEL_HITSTOP_TICKS,
  POWER_SURPLUS_SCORE,
  addFragmentProgress,
  addSalvage,
  addScaledSalvage,
  addScore,
  applyPowerIconToPilot,
  awardPowerSurplus,
  computeSortieMultiplierBps,
  spawnPickup,
} from './economy';

/* ------------------------------------------------------------------ */
/* Tunables                                                            */
/* ------------------------------------------------------------------ */

const BOMB_LAUNCH_IFRAMES_TICKS = 12;
const BOMB_HOLD_IFRAMES_TICKS = 4;
const BOMB_BLAST_RADIUS_FX = 46_080; // 180 px
const BOMB_BLAST_TICKS = 18;
const BOMB_ENEMY_DAMAGE_SUB = 60_000;
/** Blast centre projects 2 px forward per held tick (60 px on a full 30 t hold). */
const BOMB_HOLD_PROJECTION_FX = 512;
/** `rf_bomb_shrapnel` radial shards fly 4 px/tick for 0.5 s (120 px). */
const BOMB_SHRAPNEL_SPEED_FX = 1_024;
const FULL_TURN_ANG = 1024;
const BOSS_HARDPOINT_SCORE = 2_500;
/** Rescue beacons drift down 0.25 px/tick while waiting for the partner. */
const BEACON_DRIFT_FX = 64;
const SHATTER_PULSE_TICKS = 12;
const GRAZE_SIPHON_UNITS = 1_500;
const GRAZE_MOMENTUM_STEP_BPS = 100;
const GRAZE_MOMENTUM_MAX_BPS = 15_000;
const GRAZE_SCORE = 25;
const ARMOR_BREAKER_BPS = 2_000;
const NAPALM_RADIUS_FX = 4_096;
const SHRAPNEL_MAX_AGE_TICKS = 30;
const SHRAPNEL_RADIUS_FX = 640;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

/* ------------------------------------------------------------------ */
/* Step 6 — Bombs & deathbombs                                         */
/* ------------------------------------------------------------------ */

/**
 * Inline smart-bomb detonation. All damage resolves here, so the blast hazard is
 * purely cosmetic and an exhausted hazard pool can never weaken a bomb. `holdTicks`
 * projects the blast centre forward (0 for an instant deathbomb).
 */
function detonateSmartBomb(world: WorldState, p: PlayerState, registry: ContentRegistry, holdTicks: number): void {
  const blastY = maxInt(PLAYER_MIN_Y_FX, p.y - holdTicks * BOMB_HOLD_PROJECTION_FX);
  const ev = pushEvent(world.events, 'bomb_detonated', world.tick, p.pilot);
  if (ev !== null) {
    ev.xFx = p.x;
    ev.yFx = blastY;
  }
  const blastIndex = allocHazard(world);
  if (blastIndex !== -1) {
    const h = at(world.pools.hazards, blastIndex);
    h.kind = 'bomb_blast';
    h.pilot = p.pilot;
    h.x = p.x;
    h.y = blastY;
    h.radiusFx = BOMB_BLAST_RADIUS_FX;
    h.damageSub = 0;
    h.remainingTicks = BOMB_BLAST_TICKS;
    h.maxTicks = BOMB_BLAST_TICKS;
  }

  // Erase every bullet and destructible ordnance round (never touches the medal chain).
  const salvageEmp = (p.loadout.flags & LOADOUT_FLAG.SALVAGE_EMP) !== 0;
  let empConverted = 0;
  for (const b of world.pools.enemyBullets) {
    if (!b.active) continue;
    if (salvageEmp && empConverted < p.loadout.empBulletCap && b.ordnanceKind === 'none' && !b.isBeam) {
      addSalvage(world, 1);
      empConverted += 1;
    }
    b.active = false;
  }

  // Regular enemies take a flat hit; boss parts share one capped damage budget.
  const boss = world.boss;
  const shrapnel = p.retrofits.includes('rf_bomb_shrapnel') ? registry.retrofits.rf_bomb_shrapnel.effect : null;
  const shrapnelBonusSub =
    shrapnel !== null && shrapnel.kind === 'bomb_shrapnel'
      ? shrapnel.count * scaleBps(BOMB_ENEMY_DAMAGE_SUB, shrapnel.damageBps)
      : 0;
  let bossBudget = minInt(p.loadout.bombBossDamageCapSub, BOMB_ENEMY_DAMAGE_SUB + shrapnelBonusSub);
  const enemies = world.pools.enemies;
  const isCore = (e: EnemySlot): boolean => e.bossPartId !== null && e.uid === boss.coreUid;
  const isHardpoint = (e: EnemySlot): boolean => e.bossPartId !== null && e.uid !== boss.coreUid;

  // Pass 1 — hardpoints. Reserved slots are allocated in `bossDef.parts` declaration
  // order, so this spends the budget in the canonical deterministic turret order.
  for (let i = 0; i < BOSS_RESERVED_SLOTS && bossBudget > 0; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0 || !isHardpoint(e)) continue;
    const spent = minInt(bossBudget, e.hpSub);
    e.hpSub -= spent;
    bossBudget -= spent;
    if (e.hpSub <= 0) p.stats.kills += 1;
  }
  // Pass 2 — whatever budget is left hits the core, obeying the tick-start armor
  // snapshot (25% damage while any hardpoint still stands).
  if (bossBudget > 0) {
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const e = at(enemies, i);
      if (!e.active || e.hpSub <= 0 || !isCore(e)) continue;
      e.hpSub -= boss.aliveHardpointsAtTickStart > 0 ? scaleBps(bossBudget, BOSS_CORE_ARMOR_MULT_BPS) : bossBudget;
      break;
    }
  }
  // Pass 3 — every other enemy takes a flat hit.
  for (let i = BOSS_RESERVED_SLOTS; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0) continue;
    e.hpSub -= BOMB_ENEMY_DAMAGE_SUB;
    if (e.hpSub <= 0) p.stats.kills += 1;
  }

  // `rf_bomb_shrapnel`: radial shards that only damage non-boss enemies (the boss budget
  // above already enforces the strict per-bomb cap).
  if (shrapnel !== null && shrapnel.kind === 'bomb_shrapnel') spawnBombShrapnel(world, p, blastY, shrapnel);
}

function spawnBombShrapnel(
  world: WorldState,
  p: PlayerState,
  blastY: number,
  effect: Extract<RetrofitEffectDef, { kind: 'bomb_shrapnel' }>,
): void {
  const step = effect.count > 0 ? divTrunc(FULL_TURN_ANG, effect.count) : 0;
  for (let i = 0; i < effect.count; i++) {
    const index = allocPlayerShot(world);
    if (index === -1) return;
    const shard = at(world.pools.playerShots, index);
    const angle = step * i;
    shard.pilot = p.pilot;
    shard.weaponLevel = p.weaponLevel;
    shard.x = p.x;
    shard.y = blastY;
    shard.prevX = p.x;
    shard.prevY = blastY;
    shard.originX = p.x;
    shard.originY = blastY;
    shard.vx = fxMul(fxCos(angle), BOMB_SHRAPNEL_SPEED_FX);
    shard.vy = fxMul(fxSin(angle), BOMB_SHRAPNEL_SPEED_FX);
    shard.radiusFx = SHRAPNEL_RADIUS_FX;
    shard.damageSub = scaleBps(BOMB_ENEMY_DAMAGE_SUB, effect.damageBps);
    shard.maxAgeTicks = SHRAPNEL_MAX_AGE_TICKS;
    shard.rangeFx = BOMB_SHRAPNEL_SPEED_FX * SHRAPNEL_MAX_AGE_TICKS;
    shard.isShrapnel = true;
    shard.isBombShrapnel = true;
  }
}

export function stepBombsAndDeathbombs(
  world: WorldState,
  pressed: readonly [number, number],
  held: readonly [number, number],
  registry: ContentRegistry,
): void {
  for (const p of world.players) {
    if (!p.active) continue;

    if (p.status === 'PendingDeathbomb') {
      // Deathbomb save: no hold projection, the bomb fires immediately.
      if ((pressed[p.pilot] & INPUT_BIT.BOMB) !== 0 && p.bombs > 0) {
        p.bombs -= 1;
        p.status = 'Alive';
        p.deathbombWindowTicks = 0;
        p.iFrames = maxInt(p.iFrames, BOMB_POST_BLAST_IFRAMES_TICKS);
        p.stats.bombsUsed += 1;
        p.stats.deathbombs += 1;
        const save = pushEvent(world.events, 'deathbomb_save', world.tick, p.pilot);
        if (save !== null) {
          save.xFx = p.x;
          save.yFx = p.y;
        }
        detonateSmartBomb(world, p, registry, 0);
      }
      continue;
    }

    if (p.status !== 'Alive') continue;
    if ((pressed[p.pilot] & INPUT_BIT.BOMB) !== 0 && !p.bombHolding && p.bombs > 0) {
      p.bombs -= 1;
      p.bombHolding = true;
      p.bombHoldTicks = 0;
      p.stats.bombsUsed += 1;
      p.iFrames = maxInt(p.iFrames, BOMB_LAUNCH_IFRAMES_TICKS);
      pushEvent(world.events, 'bomb_launched', world.tick, p.pilot);
    }
    if (!p.bombHolding) continue;

    p.bombHoldTicks += 1;
    p.iFrames = maxInt(p.iFrames, BOMB_HOLD_IFRAMES_TICKS);
    if ((held[p.pilot] & INPUT_BIT.BOMB) === 0 || p.bombHoldTicks >= BOMB_MAX_HOLD_TICKS) {
      p.bombHolding = false;
      p.iFrames = maxInt(p.iFrames, BOMB_POST_BLAST_IFRAMES_TICKS);
      detonateSmartBomb(world, p, registry, p.bombHoldTicks);
      p.bombHoldTicks = 0;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Step 7 — Collisions, shatters & rescue beacons                      */
/* ------------------------------------------------------------------ */

function emitAt(world: WorldState, type: 'shield_shatter' | 'player_death' | 'player_respawn' | 'rescue_beacon_spawned', p: PlayerState): void {
  const e = pushEvent(world.events, type, world.tick, p.pilot);
  if (e === null) return;
  e.xFx = p.x;
  e.yFx = p.y;
}

function finalizeUnshieldedDeath(world: WorldState, p: PlayerState): void {
  p.lives = maxInt(0, p.lives - 1);
  p.stats.deaths += 1;
  p.shieldCharges = 0;
  p.bombHolding = false;
  p.bombHoldTicks = 0;
  p.deathbombWindowTicks = 0;
  // Bombs, shield and capacitor gauge are deliberately left as they are.
  world.timeline.sectorNoHitValid = false;
  world.economy.medalChainBps = 0;
  world.economy.grazeMomentumBps = 0;
  world.economy.shatterDebtBps = 0;
  emitAt(world, 'player_death', p);

  if (p.lives <= 0) {
    p.status = world.mode === 'coop' ? 'SittingOut' : 'Eliminated';
    return;
  }

  if (world.mode === 'solo') {
    const powerRetention = (p.loadout.flags & LOADOUT_FLAG.POWER_RETENTION) !== 0 && !p.powerRetentionUsedThisAct;
    if (powerRetention) {
      p.powerRetentionUsedThisAct = true;
    } else {
      const oldLevel = p.weaponLevel;
      p.weaponLevel = maxInt(1, p.weaponLevel - 1) as 1 | 2 | 3 | 4;
      p.pProgress = 0;
      if (p.weaponLevel < oldLevel) {
        const down = pushEvent(world.events, 'weapon_level_down', world.tick, p.pilot);
        if (down !== null) {
          down.xFx = p.x;
          down.yFx = p.y;
          down.value = p.weaponLevel;
        }
      }
    }
    p.status = 'Alive';
    p.iFrames = RESPAWN_IFRAMES_TICKS;
    emitAt(world, 'player_respawn', p);
    return;
  }

  // Co-op: the tier penalty is deferred to the Step 7a redeploy (never applied twice).
  const beacon = p.beacon;
  p.status = 'DownedBeacon';
  beacon.active = true;
  beacon.x = p.x;
  beacon.y = p.y;
  beacon.remainingTicks = RESCUE_BEACON_FULL_TICKS;
  beacon.touchedByPartner = false;
  beacon.preDeathLevel = p.weaponLevel;
  beacon.preDeathPProgress = p.pProgress;
  beacon.interveningPIcons = 0;
  beacon.interveningPaidPIcons = 0;
  emitAt(world, 'rescue_beacon_spawned', p);
}

function absorbShatter(world: WorldState, p: PlayerState): void {
  const wasMax = p.shieldCharges >= p.loadout.maxShieldCharges;
  p.shieldCharges -= 1;
  p.stats.shatters += 1;
  if (wasMax && p.chargeMintCooldownTicks === 0) p.chargeMintCooldownTicks = MIN_CHARGE_RECHARGE_TICKS;
  p.iFrames =
    world.tick - p.lastShatterTick < SHATTER_CHAIN_WINDOW_TICKS ? SHATTER_IFRAMES_CHAIN_TICKS : SHATTER_IFRAMES_BASE_TICKS;
  p.shatterWindowTicks = [p.shatterWindowTicks[1], world.tick];
  p.lastShatterTick = world.tick;
  p.capacitorLockoutTicks = CAPACITOR_LOCKOUT_TICKS;

  // Immediate zero-credit shatter pulse, before graze or any later pass this tick.
  for (const b of world.pools.enemyBullets) {
    if (b.active && !b.isBeam && fxWithinRadius(b.x, b.y, p.x, p.y, SHATTER_PULSE_R_FX)) b.active = false;
  }
  const pulseIndex = allocHazard(world);
  if (pulseIndex !== -1) {
    const h = at(world.pools.hazards, pulseIndex);
    h.kind = 'shatter_pulse';
    h.pilot = p.pilot;
    h.x = p.x;
    h.y = p.y;
    h.radiusFx = SHATTER_PULSE_R_FX;
    h.damageSub = 0;
    h.remainingTicks = SHATTER_PULSE_TICKS;
    h.maxTicks = SHATTER_PULSE_TICKS;
  }

  world.timeline.sectorNoHitValid = false;
  // Halve the sortie multiplier through the debt so the medal chain stays visible; when the
  // medal chain alone cannot absorb the halving, the remainder comes out of graze momentum
  // (so a graze-only x2.50 halves to x1.25 as well).
  const curMult = computeSortieMultiplierBps(world);
  const targetMult = maxInt(BPS_ONE, divFloor(curMult, 2));
  const needed = maxInt(0, targetMult - BPS_ONE);
  if (world.economy.medalChainBps >= needed) {
    world.economy.grazeMomentumBps = 0;
    world.economy.shatterDebtBps = world.economy.medalChainBps - needed;
  } else {
    world.economy.shatterDebtBps = 0;
    world.economy.grazeMomentumBps = needed - world.economy.medalChainBps;
  }
  emitAt(world, 'shield_shatter', p);
}

function resolveCoreHit(world: WorldState, p: PlayerState): void {
  // 2-Shatter Breaker: a third shatter inside 10 s cannot be absorbed.
  const recentA = world.tick - p.shatterWindowTicks[0] < SHATTER_BREAKER_WINDOW_TICKS ? 1 : 0;
  const recentB = world.tick - p.shatterWindowTicks[1] < SHATTER_BREAKER_WINDOW_TICKS ? 1 : 0;
  if (p.shieldCharges > 0 && recentA + recentB < 2) {
    absorbShatter(world, p);
    return;
  }
  if (p.bombs > 0) {
    // Frozen: Step 6 of T+1..T+3 still accepts the deathbomb.
    p.status = 'PendingDeathbomb';
    p.deathbombWindowTicks = DEATHBOMB_WINDOW_TICKS;
    return;
  }
  finalizeUnshieldedDeath(world, p);
}

function stepRescueBeacons(world: WorldState): void {
  for (const p of world.players) {
    if (!p.active || p.status !== 'DownedBeacon') continue;
    const beacon = p.beacon;
    beacon.y = clampInt(beacon.y + BEACON_DRIFT_FX, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX);

    const other = at(world.players, p.pilot === 0 ? 1 : 0);
    if (
      other.active &&
      other.status === 'Alive' &&
      !beacon.touchedByPartner &&
      fxWithinRadius(other.x, other.y, beacon.x, beacon.y, RESCUE_BEACON_TOUCH_R_FX)
    ) {
      beacon.touchedByPartner = true;
      beacon.remainingTicks = minInt(beacon.remainingTicks, RESCUE_BEACON_FAST_TICKS);
      const e = pushEvent(world.events, 'rescue_beacon_touched', world.tick, p.pilot);
      if (e !== null) {
        e.xFx = beacon.x;
        e.yFx = beacon.y;
      }
    }

    beacon.remainingTicks -= 1;
    if (beacon.remainingTicks > 0) continue;

    // Redeploy in place: no free shield, bombs untouched.
    p.x = beacon.x;
    p.y = beacon.y;
    p.prevX = p.x;
    p.prevY = p.y;
    p.status = 'Alive';
    beacon.active = false;
    p.iFrames = RESPAWN_IFRAMES_TICKS;
    p.shieldCharges = 0;
    const powerRetention = (p.loadout.flags & LOADOUT_FLAG.POWER_RETENTION) !== 0 && !p.powerRetentionUsedThisAct;
    const preDeathLevel = beacon.preDeathLevel;
    if (beacon.touchedByPartner || powerRetention) {
      if (!beacon.touchedByPartner && powerRetention) p.powerRetentionUsedThisAct = true;
      p.weaponLevel = beacon.preDeathLevel;
      p.pProgress = beacon.preDeathPProgress;
    } else {
      // Lv -1 exactly once.
      p.weaponLevel = maxInt(1, beacon.preDeathLevel - 1) as 1 | 2 | 3 | 4;
      p.pProgress = 0;
    }
    const startLevel = p.weaponLevel;
    const totalIcons = beacon.interveningPIcons;
    const paidIcons = minInt(totalIcons, beacon.interveningPaidPIcons);
    const unpaidIcons = totalIcons - paidIcons;
    beacon.interveningPIcons = 0;
    beacon.interveningPaidPIcons = 0;
    let replayedSubstep = false;
    let unpaidSurplusCount = 0;
    // Process unpaid icons first (advancing toward MAX before triggering surplus), then paid icons
    // (which already paid Squadron surplus at pickup time and must never trigger a second payout).
    for (let k = 0; k < unpaidIcons; k++) {
      const outcome = applyPowerIconToPilot(p);
      if (outcome === 'surplus') unpaidSurplusCount += 1;
      else if (outcome === 'substep') replayedSubstep = true;
    }
    for (let k = 0; k < paidIcons; k++) {
      const outcome = applyPowerIconToPilot(p);
      if (outcome === 'substep') replayedSubstep = true;
    }
    for (let k = 0; k < unpaidSurplusCount; k++) awardPowerSurplus(world);

    const activeWeapon =
      p.activeWeaponSlot === 0
        ? p.loadout.primaryWeaponId
        : (p.loadout.secondaryWeaponId ?? p.loadout.primaryWeaponId);
    if (p.weaponLevel < preDeathLevel) {
      const down = pushEvent(world.events, 'weapon_level_down', world.tick, p.pilot);
      if (down !== null) {
        down.xFx = p.x;
        down.yFx = p.y;
        down.value = p.weaponLevel;
      }
    }
    if (p.weaponLevel > startLevel) {
      const up = pushEvent(world.events, 'weapon_level_up', world.tick, p.pilot);
      if (up !== null) {
        up.xFx = p.x;
        up.yFx = p.y;
        up.weapon = activeWeapon;
        up.chain = startLevel;
        up.value = p.weaponLevel;
        up.kind = p.weaponLevel === MAX_WEAPON_LEVEL ? 'max' : 'level';
      }
      world.hitStopTicks = maxInt(
        world.hitStopTicks,
        p.weaponLevel === MAX_WEAPON_LEVEL ? MAX_LEVEL_HITSTOP_TICKS : LEVEL_UP_HITSTOP_TICKS,
      );
    } else if (unpaidSurplusCount > 0) {
      const pk = pushEvent(world.events, 'power_pickup', world.tick, p.pilot);
      if (pk !== null) {
        pk.xFx = p.x;
        pk.yFx = p.y;
        pk.weapon = activeWeapon;
        pk.chain = p.pProgress;
        pk.value = POWER_SURPLUS_SCORE;
        pk.kind = 'surplus';
      }
    } else if (replayedSubstep) {
      const pk = pushEvent(world.events, 'power_pickup', world.tick, p.pilot);
      if (pk !== null) {
        pk.xFx = p.x;
        pk.yFx = p.y;
        pk.weapon = activeWeapon;
        pk.chain = p.pProgress;
        pk.value = p.weaponLevel;
        pk.kind = 'substep';
      }
    }
    emitAt(world, 'player_respawn', p);
  }
}

function stepPendingDeathbombs(world: WorldState): void {
  for (const p of world.players) {
    if (!p.active || p.status !== 'PendingDeathbomb') continue;
    p.deathbombWindowTicks -= 1;
    if (p.deathbombWindowTicks <= 0) finalizeUnshieldedDeath(world, p);
  }
}

/** Swept test while dashing, point test otherwise. */
function touchesPilot(p: PlayerState, x: number, y: number, radiusFx: number): boolean {
  if (p.dashTicksRemaining > 0) return fxSegmentHitsCircle(p.prevX, p.prevY, p.x, p.y, x, y, radiusFx);
  return fxWithinRadius(p.x, p.y, x, y, radiusFx);
}

function stepCoreHitboxCollisions(world: WorldState): void {
  if (world.timeline.sectorClearInvuln) return;
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive' || p.iFrames !== 0) continue;
    let hit = false;

    const bullets = world.pools.enemyBullets;
    for (let i = 0; i < bullets.length; i++) {
      const b = at(bullets, i);
      if (!b.active || b.telegraphTicks !== 0) continue;
      if (!touchesPilot(p, b.x, b.y, PLAYER_HITBOX_R_FX + b.radiusFx)) continue;
      if (!b.isBeam) freeSlot(bullets, i);
      hit = true;
      break;
    }
    if (hit) {
      resolveCoreHit(world, p);
      continue;
    }

    // Only air-layer bodies collide with the ship; ground units never do.
    const enemies = world.pools.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = at(enemies, i);
      if (!e.active || e.hpSub <= 0 || e.layer !== 'air') continue;
      if (!touchesPilot(p, e.x, e.y, PLAYER_HITBOX_R_FX + e.radiusFx)) continue;
      hit = true;
      break;
    }
    if (hit) {
      resolveCoreHit(world, p);
      continue;
    }

    for (const h of world.pools.hazards) {
      if (h.active && h.kind === 'thermal_aura' && touchesPilot(p, h.x, h.y, PLAYER_HITBOX_R_FX + h.radiusFx)) {
        hit = true;
        break;
      }
    }
    if (hit) resolveCoreHit(world, p);
  }
}

export function stepCollisionsShatterAndBeacons(world: WorldState, _registry: ContentRegistry): void {
  stepRescueBeacons(world);
  stepPendingDeathbombs(world);
  stepCoreHitboxCollisions(world);
}

/* ------------------------------------------------------------------ */
/* Step 8 — Graze ring                                                 */
/* ------------------------------------------------------------------ */

function grazeRadiusFx(p: PlayerState, registry: ContentRegistry): number {
  if (!p.retrofits.includes('rf_graze_radar')) return PLAYER_GRAZE_R_FX;
  const effect = registry.retrofits.rf_graze_radar.effect;
  return scaleBps(PLAYER_GRAZE_R_FX, effect.kind === 'graze_radar' ? effect.radiusBps : BPS_ONE);
}

function beamGrazeOnCooldown(p: PlayerState, beamId: number, tick: number): boolean {
  for (const c of p.beamGrazeCooldowns) {
    if (c.beamId === beamId) {
      if (c.expiresTick > tick) return true;
      c.expiresTick = tick + BEAM_GRAZE_COOLDOWN_TICKS;
      return false;
    }
  }
  p.beamGrazeCooldowns.push({ beamId, expiresTick: tick + BEAM_GRAZE_COOLDOWN_TICKS });
  return false;
}

/** Tier-specific Graze Siphon units from the equipped shield core (default when unresolvable). */
function grazeSiphonUnits(p: PlayerState, registry: ContentRegistry): number {
  const equipped = p.loadout.shieldCore;
  if (equipped === null) return GRAZE_SIPHON_UNITS;
  const def: ModuleDef | undefined = registry.modules[equipped.moduleId];
  const tierDef = def === undefined ? undefined : def.tiers[equipped.tier === 'standard' ? 0 : equipped.tier === 'military' ? 1 : 2];
  const effect = tierDef?.effect;
  return effect !== undefined && effect.kind === 'graze_siphon' ? effect.gaugeUnits : GRAZE_SIPHON_UNITS;
}

export function stepGrazeRing(world: WorldState, registry: ContentRegistry): void {
  // Sector-clear invulnerability: zero graze, zero bomb fragments, zero score.
  if (world.timeline.sectorClearInvuln) return;
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive' || p.iFrames !== 0) continue;
    const grazeR = grazeRadiusFx(p, registry);
    const pilotBit = 1 << p.pilot;
    // Graze Siphon rides the capacitor rate bonus (so the +50% ceiling and the Phantom lock apply).
    const siphonBonusBps = (p.loadout.flags & LOADOUT_FLAG.GRAZE_SIPHON) !== 0
      ? divTrunc(grazeSiphonUnits(p, registry) * BPS_ONE, CAPACITOR_GRAZE_BASE)
      : 0;
    for (const b of world.pools.enemyBullets) {
      if (!b.active || b.telegraphTicks !== 0 || !b.grazeEligible) continue;
      if (!fxWithinRadius(p.x, p.y, b.x, b.y, grazeR + b.radiusFx)) continue;
      if (b.isBeam) {
        if (beamGrazeOnCooldown(p, b.logicalBeamId, world.tick)) continue;
      } else {
        if ((b.grazedMask & pilotBit) !== 0) continue;
        b.grazedMask |= pilotBit;
      }
      // Grazing while out of shield charges charges the capacitor twice as fast.
      const grazeUnits = p.shieldCharges === 0 ? CAPACITOR_GRAZE_BASE * 2 : CAPACITOR_GRAZE_BASE;
      creditCapacitor(world, p, grazeUnits, 'graze', siphonBonusBps);
      addBombFragments(world, p, BOMB_FRAG_GRAZE_DIRECT);
      world.economy.grazeMomentumBps = minInt(GRAZE_MOMENTUM_MAX_BPS, world.economy.grazeMomentumBps + GRAZE_MOMENTUM_STEP_BPS);
      p.stats.grazes += 1;
      addScore(world, GRAZE_SCORE);
      const e = pushEvent(world.events, 'graze', world.tick, p.pilot);
      if (e !== null) {
        e.xFx = b.x;
        e.yFx = b.y;
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Step 9 Pass 1 — Player damage & kills                               */
/* ------------------------------------------------------------------ */

/** Spends one pierce charge; returns true when the shot is spent. */
function spendPierce(s: PlayerShotSlot): boolean {
  s.pierceRemaining -= 1;
  if (s.pierceRemaining < 0) {
    s.active = false;
    return true;
  }
  return false;
}

/** Plain-integer AABB pre-check before BigInt swept segment-circle intersection. */
function shotHitsCircle(s: PlayerShotSlot, cx: number, cy: number, radiusFx: number): boolean {
  const r = s.radiusFx + radiusFx;
  const minX = s.prevX < s.x ? s.prevX : s.x;
  const maxX = s.prevX > s.x ? s.prevX : s.x;
  const minY = s.prevY < s.y ? s.prevY : s.y;
  const maxY = s.prevY > s.y ? s.prevY : s.y;
  if (cx + r < minX || cx - r > maxX || cy + r < minY || cy - r > maxY) return false;
  return fxSegmentHitsCircle(s.prevX, s.prevY, s.x, s.y, cx, cy, r);
}

function stepOrdnanceIntercepts(world: WorldState): void {
  const bullets = world.pools.enemyBullets;
  for (const s of world.pools.playerShots) {
    if (!s.active || !s.ordnanceBreaker) continue;
    for (let i = 0; i < bullets.length; i++) {
      const b = at(bullets, i);
      if (!b.active || b.ordnanceKind === 'none' || s.hitUids.includes(b.uid)) continue;
      if (!shotHitsCircle(s, b.x, b.y, b.radiusFx)) continue;
      b.hpSub -= s.damageSub;
      s.hitUids.push(b.uid);
      if (b.hpSub <= 0) {
        // Intercepted ordnance pays nothing.
        const e = pushEvent(world.events, 'enemy_destroyed', world.tick, s.pilot);
        if (e !== null) {
          e.xFx = b.x;
          e.yFx = b.y;
        }
        freeSlot(bullets, i);
      }
      if (spendPierce(s)) break;
    }
  }
}

/** Range falloff: full damage within `nearFx`, linearly down to `farBps` at `farFx`. */
function applyFalloff(damageSub: number, s: PlayerShotSlot, registry: ContentRegistry): number {
  const falloff = registry.weapons[s.weaponId].falloff;
  const dy = absInt(s.originY - s.y);
  const span = falloff.farFx - falloff.nearFx;
  if (dy <= falloff.nearFx || span <= 0) return damageSub;
  const past = minInt(dy, falloff.farFx) - falloff.nearFx;
  return scaleBps(damageSub, BPS_ONE - divTrunc((BPS_ONE - falloff.farBps) * past, span));
}

/** Boss-core armor while any hardpoint stood at tick start; stops beam pierce. */
function armoredCoreDamage(world: WorldState, e: EnemySlot, damageSub: number): number | null {
  if (e.uid !== world.boss.coreUid || world.boss.aliveHardpointsAtTickStart <= 0) return null;
  return scaleBps(damageSub, BOSS_CORE_ARMOR_MULT_BPS);
}

function spawnCosmeticHazard(world: WorldState, kind: 'napalm', pilot: 0 | 1, x: number, y: number, ticks: number, damageSub: number): void {
  const index = allocHazard(world);
  if (index === -1) return;
  const h = at(world.pools.hazards, index);
  h.kind = kind;
  h.pilot = pilot;
  h.x = x;
  h.y = y;
  h.radiusFx = NAPALM_RADIUS_FX;
  h.damageSub = damageSub;
  h.remainingTicks = ticks;
  h.maxTicks = ticks;
}

function applyBurn(world: WorldState, e: EnemySlot, s: PlayerShotSlot, behavior: Extract<EvolutionBehaviorDef, { kind: 'burn' }>): void {
  // Boss parts are ground-layer for contact purposes only; napalm never DoTs them.
  if (e.layer !== 'ground' || e.bossPartId !== null) return;
  e.burnTicks = behavior.durationTicks;
  e.burnDpsSub = behavior.dpsSubByLevel !== undefined ? at(behavior.dpsSubByLevel, s.weaponLevel - 1) : behavior.dpsSub;
  e.burnPilot = s.pilot;
  spawnCosmeticHazard(world, 'napalm', s.pilot, e.x, e.y, behavior.durationTicks, e.burnDpsSub);
}

function spawnFlakShrapnel(
  world: WorldState,
  s: PlayerShotSlot,
  primaryUid: number,
  behavior: Extract<EvolutionBehaviorDef, { kind: 'shrapnel' }>,
): void {
  const speedFx = maxInt(absInt(s.vx), absInt(s.vy));
  for (let i = 0; i < behavior.count; i++) {
    const index = allocPlayerShot(world);
    if (index === -1) return;
    const shard = at(world.pools.playerShots, index);
    const offset = behavior.count > 1 ? divTrunc(behavior.spreadAng * (2 * i - (behavior.count - 1)), 2 * (behavior.count - 1)) : 0;
    shard.pilot = s.pilot;
    shard.weaponId = s.weaponId;
    shard.evolutionId = s.evolutionId;
    shard.weaponLevel = s.weaponLevel;
    shard.x = s.x;
    shard.y = s.y;
    shard.prevX = s.x;
    shard.prevY = s.y;
    shard.originX = s.x;
    shard.originY = s.y;
    shard.vx = fxMul(fxCos(ANGLE_UP + offset), speedFx);
    shard.vy = fxMul(fxSin(ANGLE_UP + offset), speedFx);
    shard.radiusFx = SHRAPNEL_RADIUS_FX;
    shard.damageSub = scaleBps(s.damageSub, behavior.damageBps);
    shard.maxAgeTicks = SHRAPNEL_MAX_AGE_TICKS;
    shard.rangeFx = speedFx * SHRAPNEL_MAX_AGE_TICKS;
    shard.isShrapnel = true;
    // Lateral flak shards damage adjacent targets only (never double-dipping the primary hit).
    shard.hitUids.push(primaryUid);
  }
}

/** Secondary splash / arc damage honors the boss-core armor multiplier. */
function secondaryDamage(world: WorldState, e: EnemySlot, damageSub: number): void {
  const armored = armoredCoreDamage(world, e, damageSub);
  e.hpSub -= armored ?? damageSub;
}

function applySplash(world: WorldState, primary: EnemySlot, damageSub: number, behavior: Extract<EvolutionBehaviorDef, { kind: 'splash' }>): void {
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.uid === primary.uid) continue;
    if (!fxWithinRadius(primary.x, primary.y, e.x, e.y, behavior.radiusFx)) continue;
    secondaryDamage(world, e, damageSub);
  }
}

function applyArc(world: WorldState, primary: EnemySlot, damageSub: number, behavior: Extract<EvolutionBehaviorDef, { kind: 'arc' }>): void {
  // Chains to the nearest neighbours, one scan per hop, never repeating a target.
  const hit: EnemySlot[] = [];
  for (let hop = 0; hop < behavior.chainTargets; hop++) {
    let best: EnemySlot | null = null;
    let bestDistSq = 0;
    for (const e of world.pools.enemies) {
      if (!e.active || e.hpSub <= 0 || e.uid === primary.uid || hit.includes(e)) continue;
      if (!fxWithinRadius(primary.x, primary.y, e.x, e.y, behavior.chainRangeFx)) continue;
      const distSq = (e.x - primary.x) * (e.x - primary.x) + (e.y - primary.y) * (e.y - primary.y);
      if (best === null || distSq < bestDistSq) {
        best = e;
        bestDistSq = distSq;
      }
    }
    if (best === null) return;
    secondaryDamage(world, best, damageSub);
    hit.push(best);
  }
}

function stepShotsVsEnemies(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  for (const s of world.pools.playerShots) {
    // Wingman darts are ordnance-only: they never damage, nor are consumed by, regular hulls.
    if (!s.active || (s.isWingman && s.ordnanceBreaker)) continue;
    const shooter = at(world.players, s.pilot);
    const weaponDef = registry.weapons[s.weaponId];
    const evolution = s.evolutionId === null ? undefined : registry.evolutions[s.evolutionId];
    for (let i = 0; i < enemies.length; i++) {
      const e = at(enemies, i);
      if (!e.active || e.hpSub <= 0 || s.hitUids.includes(e.uid)) continue;
      if (s.isBombShrapnel && e.bossPartId !== null) continue;
      if (!shotHitsCircle(s, e.x, e.y, e.radiusFx)) continue;

      let dmg = s.isWingman ? s.damageSub : applyFalloff(s.damageSub, s, registry);
      let armored = false;
      const coreDmg = armoredCoreDamage(world, e, dmg);
      if (coreDmg !== null) {
        // Armored core: 25% damage and the beam pierce stops here.
        dmg = coreDmg;
        armored = true;
        s.pierceRemaining = 0;
      } else if (e.armorBps > 0) {
        const effectiveArmor = maxInt(0, e.armorBps - (shooter.retrofits.includes('rf_armor_breaker') ? ARMOR_BREAKER_BPS : 0));
        dmg = scaleBps(dmg, BPS_ONE - effectiveArmor);
      }
      // Stop pierce on any boss part so innate pierce shreds waves without double-hitting stacked turrets.
      if (e.bossPartId !== null) s.pierceRemaining = 0;

      e.hpSub -= dmg;
      if (e.hpSub <= 0) shooter.stats.kills += 1;
      s.hitUids.push(e.uid);
      const hit = pushEvent(world.events, 'enemy_hit', world.tick, s.pilot);
      if (hit !== null) {
        hit.armored = armored;
        hit.weapon = weaponDef.id;
        hit.xFx = s.x;
        hit.yFx = s.y;
        hit.chain = s.weaponLevel;
        hit.value = e.uid;
      }

      if (evolution !== undefined) {
        for (const behavior of evolution.behaviors) {
          switch (behavior.kind) {
            case 'burn':
              applyBurn(world, e, s, behavior);
              break;
            case 'shrapnel':
              if (!s.isShrapnel) spawnFlakShrapnel(world, s, e.uid, behavior);
              break;
            case 'splash':
              applySplash(world, e, scaleBps(s.damageSub, behavior.splashBps), behavior);
              break;
            case 'arc':
              if (!s.isArc) applyArc(world, e, scaleBps(s.damageSub, behavior.chainBps), behavior);
              break;
            default:
              break;
          }
        }
      }

      if (spendPierce(s)) break;
    }
  }
}

function stepHazardsAndBurn(world: WorldState): void {
  const enemies = world.pools.enemies;
  for (const e of enemies) {
    if (!e.active || e.hpSub <= 0 || e.burnTicks <= 0) continue;
    e.hpSub -= divTrunc(e.burnDpsSub, TICK_HZ);
    e.burnTicks -= 1;
  }
  for (const h of world.pools.hazards) {
    // Swap shockwaves are created in Step 1 and already counted down once by now,
    // so exactly one elapsed tick identifies their spawn tick.
    if (!h.active || h.kind !== 'swap_shockwave' || h.maxTicks - h.remainingTicks !== 1) continue;
    for (const e of enemies) {
      if (e.active && e.hpSub > 0 && fxWithinRadius(h.x, h.y, e.x, e.y, h.radiusFx)) secondaryDamage(world, e, h.damageSub);
    }
  }
}

function settleKills(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  const boss = world.boss;
  for (let i = 0; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub > 0 || e.uid === boss.coreUid) continue;

    if (e.bossPartId !== null) {
      boss.destroyedHardpoints += 1;
      addSalvage(world, e.salvageValue);
      const bossDef = boss.bossId === null ? undefined : registry.bosses[boss.bossId];
      const part = bossDef === undefined ? undefined : bossDef.parts.find((candidate) => candidate.id === e.bossPartId);
      addFragmentProgress(world, part === undefined ? 0 : part.fragmentProgress);
      addScore(world, BOSS_HARDPOINT_SCORE);
      for (const pl of world.players) creditCapacitor(world, pl, e.capacitorValue, 'kill');
      const ev = pushEvent(world.events, 'boss_hardpoint_destroyed', world.tick);
      if (ev !== null) {
        ev.xFx = e.x;
        ev.yFx = e.y;
      }
      freeSlot(enemies, i);
      let remainingTurrets = 0;
      for (let j = 0; j < BOSS_RESERVED_SLOTS; j++) {
        const part2 = at(enemies, j);
        if (part2.active && part2.bossPartId !== null && part2.uid !== boss.coreUid && part2.hpSub > 0) remainingTurrets += 1;
      }
      if (remainingTurrets === 0) {
        const broken = pushEvent(world.events, 'boss_armor_broken', world.tick);
        if (broken !== null) {
          broken.xFx = boss.x;
          broken.yFx = boss.y;
        }
      }
      continue;
    }

    if (!e.coopOnly) addScaledSalvage(world, e.salvageValue);
    addScore(world, e.score);
    for (const pl of world.players) creditCapacitor(world, pl, e.capacitorValue, 'kill');
    if (e.guaranteedDrop === 'power' || e.guaranteedDrop === 'bomb' || e.guaranteedDrop === 'retrofit_crate' || e.guaranteedDrop === 'blueprint_fragment') {
      spawnPickup(world, e.guaranteedDrop, e.x, e.y, 0);
    }
    for (let m = 0; m < e.medalCount; m++) spawnPickup(world, 'medal', e.x, e.y, 0);
    const ev = pushEvent(world.events, 'enemy_destroyed', world.tick);
    if (ev !== null) {
      ev.size = e.explosionSize;
      ev.kind = e.layer;
      ev.xFx = e.x;
      ev.yFx = e.y;
    }
    freeSlot(enemies, i);
  }
}

export function stepPlayerDamageAndKills(world: WorldState, registry: ContentRegistry): void {
  stepOrdnanceIntercepts(world);
  stepShotsVsEnemies(world, registry);
  stepHazardsAndBurn(world);
  settleKills(world, registry);
}
