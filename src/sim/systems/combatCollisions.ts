/**
 * Step 7 core-hitbox collisions with the shield-shatter breaker, pilot death / redeploy and co-op rescue beacons,
 * and Step 8, the 16-slot live-safe graze ring.
 */
import type { ContentRegistry } from '@content/types';
import {
  BEAM_GRAZE_COOLDOWN_TICKS,
  BEAM_GRAZE_RING_SLOTS,
  BOMB_FRAG_GRAZE_DIRECT,
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  CAPACITOR_GRAZE_BASE,
  CHILL_MAX_TICKS,
  DEATHBOMB_WINDOW_TICKS,
  DEATH_CLEAR_RADIUS_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  PLAYER_MAX_X_FX,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_X_FX,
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
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  TICK_NEVER,
  pIconsRequiredForNextTier,
} from '@sim/constants';
import {
  ANGLE_UP,
  absInt,
  clampInt,
  fxAimVelocityInto,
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
import {
  allocHazard,
  enemyIntangible,
  enemyOnAirLayer,
  freeSlot,
  nextLiveBullet,
  type EnemyBulletSlot,
  type EnemySlot,
} from '@sim/state/pools';
import {
  effectiveGrazeRadiusFx,
  effectiveMaxShieldCharges,
  effectiveMinRechargeTicks,
  effectiveShatterLockoutTicks,
  hasSystemFlag,
  pilotHitboxRadiusFx,
  trophyBoonMagnitude,
} from '@sim/state/pilotStats';
import { clearDash, initPilotPodTrail, type PlayerState, type WorldState } from '@sim/state/world';
import { stasisGrazeMultAt } from './actives';
import { addBombFragments, creditCapacitor } from './capacitor';
import { isBossCoreUid, isBossPartSurfacing, rescaleCoopBossForSoloSurvivor } from './boss';
import { circleHitsBox, findLiveEnemyByUid, nearestAlivePilot, segmentHitsRoundedBox } from './simQueries';
import { despawnPilotAnchors, despawnPilotOrbiters } from './enemies';
import { segmentHitsSolidWall } from './stageMechanics';
import {
  LEVEL_UP_HITSTOP_TICKS,
  MAX_LEVEL_HITSTOP_TICKS,
  POWER_SURPLUS_SCORE,
  addScore,
  applyPowerIconToPilot,
  awardPowerSurplus,
  computeSortieMultiplierBps,
} from './economy';
import { isPilotFocused } from './movement';
import { threatRankDef } from './threat';
import { WEAPON_BEHAVIORS } from './weapons/index';
import { emitOrdnanceExplosion, emitOrdnanceHolderHit, staggerOrdnanceHolder } from './weapons/shared';
import { getLiveOverhaulContext, recordLethalHit, secondaryDamage } from './combatContext';
import { COMBAT_AIM_A, moduleImpactHit, startWingmanRam } from './combatBombs';

/** Rescue beacons drift down 0.25 px/tick while waiting for the partner. */
const BEACON_DRIFT_FX = 64;
const SHATTER_PULSE_TICKS = 12;
const SHATTER_BONUS_KEEP_BPS = 7_500; // -25% sortie bonus trim on Shield Shatter
const GRAZE_MOMENTUM_STEP_BPS = 100;
const GRAZE_SCORE = 25;
/** Shielded airborne ramming: light craft threshold, ram damage (2,500 SubHp), and push distances (Ramming Prow overrides). */
const LIGHT_AIR_MAX_HP_SUB = 12_000;
const SHIELD_RAM_DAMAGE_SUB = 2_500;
const SHIELD_RAM_PUSH_FX = 6_144; // 24 px
const BOSS_PUSH_CLEARANCE_FX = 1_024; // 4 px beyond core hitbox
const ENEMY_PUSH_TOP_MARGIN_FX = 4_096;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

/**
 * A part under a surfacing cue (`3 -> 2 -> 0`) can already be shot, but it never hurts or ejects a ship flying over
 * it until it is fully surfaced. Pre-dive ripples (`0 -> 2 -> 3`) keep contact live; hidden and submerged parts are
 * intangible outright.
 */
function isShipContactSafe(world: WorldState, registry: ContentRegistry, e: EnemySlot): boolean {
  return isBossPartSurfacing(world, registry, e) || enemyIntangible(e);
}

/**
 * Core V2: ship contact with the boss hull is off while every live core part is hidden, submerged or surfacing
 * (`isShipContactSafe`) — the ship neither shatters on the contact box nor is ejected from it. With no live core the
 * box keeps its plain rule.
 */
function bossHullIntangible(world: WorldState, registry: ContentRegistry): boolean {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  let any = false;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0 || !isBossCoreUid(boss, slot.uid)) continue;
    any = true;
    if (!isShipContactSafe(world, registry, slot)) return false;
  }
  return any;
}

/**
 * Core V2: the pilot is in cover behind a live solid blast wall when the segment from the enemy round's origin (a
 * beam's muzzle, a point bullet's position) to the ship crosses one — no contact, no graze.
 */
function bulletCoveredByWall(world: WorldState, p: PlayerState, b: EnemyBulletSlot): boolean {
  return segmentHitsSolidWall(world, b.x, b.y, p.x, p.y);
}

/** Frees every claw-held mine whose holder can no longer carry it: it died, left the field, or submerged. */
export function retireOrphanedHeldOrdnance(world: WorldState): void {
  const bullets = world.pools.enemyBullets;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    const b = at(bullets, i);
    if (!b.active || b.heldByEnemyUid < 0) continue;
    const holder = findLiveEnemyByUid(world, b.heldByEnemyUid);
    if (holder !== null && !enemyIntangible(holder)) continue;
    // A submerged claw lives on: it drops the mine and may grapple a fresh one once it surfaces.
    if (holder !== null) holder.grabHeldBulletUid = -1;
    freeSlot(bullets, i);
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

/** Emits a 48 px zero-credit safety bullet-clear shockwave on hull death / respawn. */
function emitDeathClearShockwave(world: WorldState, p: PlayerState): void {
  const liveBullets = world.pools.enemyBullets;
  for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
    const b = at(liveBullets, bi);
    if (!b.active || b.isBeam) continue;
    if (fxWithinRadius(b.x, b.y, p.x, p.y, DEATH_CLEAR_RADIUS_FX)) b.active = false;
  }
  const idx = allocHazard(world);
  if (idx !== -1) {
    const h = at(world.pools.hazards, idx);
    h.kind = 'shatter_pulse';
    h.pilot = p.pilot;
    h.x = p.x;
    h.y = p.y;
    h.radiusFx = DEATH_CLEAR_RADIUS_FX;
    h.damageSub = 0;
    h.remainingTicks = SHATTER_PULSE_TICKS;
    h.maxTicks = SHATTER_PULSE_TICKS;
  }
}

function finalizeUnshieldedDeath(world: WorldState, p: PlayerState, registry: ContentRegistry): void {
  p.lives = maxInt(0, p.lives - 1);
  p.stats.deaths += 1;
  p.lastShatterTick = TICK_NEVER;
  clearDash(p);
  p.focusPhysicalStreakTicks = 0;
  p.focusCoastTicks = 0;
  p.focused = false;
  p.focusHeldTicks = 0;
  p.shieldCharges = 0;
  p.bombHolding = false;
  p.bombHoldTicks = 0;
  p.deathbombWindowTicks = 0;
  p.chillTicks = 0;
  p.chillCdAccumBps = 0;
  // Solo respawns `Alive` in this same call, so a live Active ends here and not in the "pilot is down" upkeep.
  if (p.stasisActive) {
    p.stasisActive = false;
    p.stasisGauge = 0;
  }
  p.echoTicks = 0;
  if (p.wingmanActive && p.wingmanPhase === 0) startWingmanRam(world, p);
  const hazards = world.pools.hazards;
  for (let i = 0; i < hazards.length; i++) {
    const h = at(hazards, i);
    if (h.active && h.kind === 'swap_shockwave' && h.pilot === p.pilot) freeSlot(hazards, i);
  }
  for (let k = 0; k < p.podAimAng.length; k++) p.podAimAng[k] = ANGLE_UP;
  // A death drops the pilot's Overhaul charge state (Torch heat, Rail and Dragon Breath charges, planted anchors):
  // a solo pilot respawns `Alive` in this same call, so the handlers' downed-pilot reset never sees it (Overhauls v4).
  for (let i = 0; i < p.overhaulRegs.length; i++) p.overhaulRegs[i] = 0;
  despawnPilotAnchors(world, p.pilot);
  despawnPilotOrbiters(world, p.pilot);
  // Zero Hit/Death Power Loss: weaponLevel, P icons, Overhauls, Modules, bombs & capacitor stay 100% intact.
  world.timeline.sectorNoHitValid = false;
  world.economy.medalChainBps = 0;
  world.economy.grazeMomentumBps = 0;
  world.economy.shatterDebtBps = 0;
  emitAt(world, 'player_death', p);

  if (p.lives <= 0) {
    p.status = world.mode === 'coop' ? 'SittingOut' : 'Eliminated';
    if (world.mode === 'coop') {
      rescaleCoopBossForSoloSurvivor(world, registry);
    }
    return;
  }

  if (world.mode === 'solo') {
    p.status = 'Alive';
    p.iFrames = RESPAWN_IFRAMES_TICKS;
    initPilotPodTrail(p);
    emitDeathClearShockwave(world, p);
    emitAt(world, 'player_respawn', p);
    return;
  }

  // Co-op: spawn Rescue Beacon preserving 100% of weaponLevel and P icons on redeploy.
  const beacon = p.beacon;
  p.status = 'DownedBeacon';
  beacon.active = true;
  beacon.x = p.x;
  beacon.y = p.y;
  beacon.remainingTicks = RESCUE_BEACON_FULL_TICKS;
  beacon.touchedByPartner = false;
  beacon.preDeathLevel = p.weaponLevel;
  beacon.preDeathPIcons = p.pIconsInTier;
  beacon.interveningPIcons = 0;
  beacon.interveningPaidPIcons = 0;
  emitAt(world, 'rescue_beacon_spawned', p);
}

/**
 * `REACTIVE_ARMOR`: the shatter detonates a 72 px blast that cuts every ordnance round inside, deals 4_000 SubHp
 * to non-boss enemies and shoves non-boss air 24 px (linked mounts stay welded). Never touches standard bullets.
 */
function detonateReactiveArmor(world: WorldState, p: PlayerState, registry: ContentRegistry): void {
  const prm = SYSTEM_MODULE_PARAMS;
  const liveBullets = world.pools.enemyBullets;
  for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
    const b = at(liveBullets, bi);
    if (!b.active || b.isBeam || b.ordnanceKind === 'none') continue;
    if (!fxWithinRadius(b.x, b.y, p.x, p.y, prm.reactiveArmorRadiusFx)) continue;
    b.active = false;
    // D-086 cuts release and stagger the claw. This ×1 hit comes from a Module, so D-073 caps it.
    const holder = staggerOrdnanceHolder(world, b);
    if (holder !== null) {
      moduleImpactHit(world, registry, p, holder, b.grabDamageSub, true);
      emitOrdnanceExplosion(world, b.x, b.y);
    }
  }
  const enemies = world.pools.enemies;
  for (let i = BOSS_RESERVED_SLOTS; i < enemies.length; i++) {
    const e = at(enemies, i);
    // A submerged / hidden unit is intangible to the blast exactly like a lead-in or closed-shutter unit.
    if (!e.active || e.hpSub <= 0 || enemyIntangible(e) || e.bossPartId !== null || !e.shutterOpen || e.leadInTicks > 0) continue;
    if (!fxWithinRadius(e.x, e.y, p.x, p.y, prm.reactiveArmorRadiusFx + e.bodyRadiusFx)) continue;
    e.hpSub -= prm.reactiveArmorDamageSub;
    e.lastHitSource = 'shockwave';
    e.lastHitPilot = p.pilot;
    recordLethalHit(world, e, p, 0);
    if (e.layer === 'air') shoveEnemyFrom(e, p.x, p.y, prm.reactiveArmorPushFx);
  }
}

function absorbShatter(world: WorldState, p: PlayerState, registry: ContentRegistry): void {
  const wasMax = p.shieldCharges >= effectiveMaxShieldCharges(p);
  p.shieldCharges -= 1;
  p.stats.shatters += 1;
  p.chillTicks = 0;
  p.chillCdAccumBps = 0;
  // From-max shatters arm the recharge floor (`2_400`).
  const minRechargeTicks = effectiveMinRechargeTicks(p);
  if (wasMax && p.chargeMintCooldownTicks === 0) p.chargeMintCooldownTicks = minRechargeTicks;
  p.iFrames =
    world.tick - p.lastShatterTick < SHATTER_CHAIN_WINDOW_TICKS ? SHATTER_IFRAMES_CHAIN_TICKS : SHATTER_IFRAMES_BASE_TICKS;
  p.shatterWindowTicks[0] = p.shatterWindowTicks[1];
  p.shatterWindowTicks[1] = world.tick;
  p.lastShatterTick = world.tick;
  // Shatter Capacitor lockout (`180` base / `120` with Reactive Armor, floor `120`).
  p.capacitorLockoutTicks = effectiveShatterLockoutTicks(p);

  // Immediate zero-credit shatter pulse, before graze or any later pass this tick (standard bullets only).
  const liveBullets = world.pools.enemyBullets;
  for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
    const b = at(liveBullets, bi);
    if (!b.active || b.isBeam || b.ordnanceKind !== 'none') continue;
    if (fxWithinRadius(b.x, b.y, p.x, p.y, SHATTER_PULSE_R_FX)) b.active = false;
  }
  if (hasSystemFlag(p, SYS_FLAG.REACTIVE_ARMOR)) detonateReactiveArmor(world, p, registry);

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
  // Shield Shatter trims the sortie bonus by -25% (keeping 75% of bonus above x1.00) with 0 power loss.
  const curMult = computeSortieMultiplierBps(world, registry);
  const curBonus = maxInt(0, curMult - BPS_ONE);
  const needed = scaleBps(curBonus, SHATTER_BONUS_KEEP_BPS);
  if (world.economy.medalChainBps >= needed) {
    world.economy.grazeMomentumBps = 0;
    world.economy.shatterDebtBps = world.economy.medalChainBps - needed;
  } else {
    world.economy.shatterDebtBps = 0;
    world.economy.grazeMomentumBps = needed - world.economy.medalChainBps;
  }
  emitAt(world, 'shield_shatter', p);
}

type CoreHitOutcome = 'shatter' | 'deathbomb' | 'death' | 'guard';

/**
 * Sovereign Trophy (D-083): once (twice under Synergy Overclock) per boss fight a fatal hit is negated instead.
 * Shared by the direct hit path and the expired deathbomb window, so a bomb held in stock never skips the guard.
 */
function trySovereignGuard(world: WorldState, p: PlayerState): boolean {
  if (p.trophyGuardUses <= 0) return false;
  p.trophyGuardUses -= 1;
  // The negated hit still landed: like a shield shatter, it ends the no-hit sector.
  world.timeline.sectorNoHitValid = false;
  p.status = 'Alive';
  p.deathbombWindowTicks = 0;
  p.iFrames = RESPAWN_IFRAMES_TICKS;
  const guard = pushEvent(world.events, 'shield_shatter', world.tick, p.pilot);
  if (guard !== null) {
    guard.xFx = p.x;
    guard.yFx = p.y;
    guard.kind = 'sovereign_guard';
  }
  return true;
}

function resolveCoreHit(world: WorldState, p: PlayerState, registry: ContentRegistry): CoreHitOutcome {
  // 2-Shatter Breaker: a third shatter inside 10 s cannot be absorbed.
  const recentA = world.tick - p.shatterWindowTicks[0] < SHATTER_BREAKER_WINDOW_TICKS ? 1 : 0;
  const recentB = world.tick - p.shatterWindowTicks[1] < SHATTER_BREAKER_WINDOW_TICKS ? 1 : 0;
  if (p.shieldCharges > 0 && recentA + recentB < 2) {
    absorbShatter(world, p, registry);
    return 'shatter';
  }
  if (p.bombs > 0) {
    // Frozen: Step 6 of T+1..T+3 still accepts the deathbomb.
    p.status = 'PendingDeathbomb';
    p.deathbombWindowTicks = DEATHBOMB_WINDOW_TICKS;
    return 'deathbomb';
  }
  if (trySovereignGuard(world, p)) return 'guard';
  finalizeUnshieldedDeath(world, p, registry);
  return 'death';
}

/** Room a rescue beacon keeps to an S10 trench wall: 16 px, wider than any plane's hitbox and well inside the 64 px minimum corridor. */
const BEACON_TRENCH_CLEARANCE_FX = 4_096;

/** Keeps a beacon inside the open corridor between live S10 trench walls, so neither rescue nor redeploy is lethal. */
function clampBeaconToTrench(world: WorldState, p: PlayerState): void {
  let minX = PLAYER_MIN_X_FX;
  let maxX = PLAYER_MAX_X_FX;
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== 'trench_wall') continue;
    // `budgetRemainingSub` carries the wall's side: -1 left, +1 right.
    if (h.budgetRemainingSub < 0) minX = maxInt(minX, h.x + h.halfWFx + BEACON_TRENCH_CLEARANCE_FX);
    else maxX = minInt(maxX, h.x - h.halfWFx - BEACON_TRENCH_CLEARANCE_FX);
  }
  if (minX <= maxX) p.beacon.x = clampInt(p.beacon.x, minX, maxX);
}

/**
 * Brings a `DownedBeacon` pilot back at (`xFx`, `yFx`): no free shield, bombs untouched, 0 power loss, and the P icons
 * banked while down are replayed (unpaid ones may pay surplus, paid ones never pay twice).
 */
export function redeployDownedPilot(world: WorldState, p: PlayerState, xFx: number, yFx: number, registry: ContentRegistry): void {
  const beacon = p.beacon;
  p.x = xFx;
  p.y = yFx;
  p.prevX = p.x;
  p.prevY = p.y;
  p.status = 'Alive';
  p.lastShatterTick = TICK_NEVER;
  clearDash(p);
  initPilotPodTrail(p);
  p.focusPhysicalStreakTicks = 0;
  p.focusCoastTicks = 0;
  beacon.active = false;
  p.iFrames = RESPAWN_IFRAMES_TICKS;
  p.shieldCharges = 0;
  p.chillTicks = 0;
  p.chillCdAccumBps = 0;
  const maxLevel = world.rules.maxWeaponLevel;
  const preDeathLevel = minInt(maxLevel, beacon.preDeathLevel) as PlayerState['weaponLevel'];
  p.weaponLevel = preDeathLevel;
  p.pIconsInTier = p.weaponLevel >= maxLevel ? 0 : beacon.preDeathPIcons;
  const startLevel = p.weaponLevel;
  const totalIcons = beacon.interveningPIcons;
  const paidIcons = minInt(totalIcons, beacon.interveningPaidPIcons);
  const unpaidIcons = totalIcons - paidIcons;
  beacon.interveningPIcons = 0;
  beacon.interveningPaidPIcons = 0;
  let replayedProgress = false;
  let unpaidSurplusCount = 0;
  // Process unpaid icons first (advancing toward maxLevel before triggering surplus), then paid icons
  // (which already paid the surplus bonus at pickup time and must never trigger a second payout).
  for (let k = 0; k < unpaidIcons; k++) {
    const outcome = applyPowerIconToPilot(p, maxLevel);
    if (outcome === 'surplus') unpaidSurplusCount += 1;
    else if (outcome === 'progress') replayedProgress = true;
  }
  for (let k = 0; k < paidIcons; k++) {
    const outcome = applyPowerIconToPilot(p, maxLevel);
    if (outcome === 'progress') replayedProgress = true;
  }
  // Unpaid surplus settles on the reviving pilot.
  for (let k = 0; k < unpaidSurplusCount; k++) awardPowerSurplus(world, p, registry);

  if (p.weaponLevel > startLevel) {
    const reachedMax = p.weaponLevel >= maxLevel;
    const up = pushEvent(world.events, 'weapon_level_up', world.tick, p.pilot);
    if (up !== null) {
      up.xFx = p.x;
      up.yFx = p.y;
      up.weapon = p.weaponId;
      up.chain = startLevel;
      up.value = p.weaponLevel;
      up.kind = reachedMax ? 'max' : 'level';
    }
    world.hitStopTicks = maxInt(
      world.hitStopTicks,
      reachedMax ? MAX_LEVEL_HITSTOP_TICKS : LEVEL_UP_HITSTOP_TICKS,
    );
  } else if (unpaidSurplusCount > 0) {
    const pk = pushEvent(world.events, 'power_pickup', world.tick, p.pilot);
    if (pk !== null) {
      pk.xFx = p.x;
      pk.yFx = p.y;
      pk.weapon = p.weaponId;
      pk.chain = p.pIconsInTier;
      pk.value = POWER_SURPLUS_SCORE;
      pk.kind = 'surplus';
    }
  } else if (replayedProgress) {
    const pk = pushEvent(world.events, 'power_pickup', world.tick, p.pilot);
    if (pk !== null) {
      pk.xFx = p.x;
      pk.yFx = p.y;
      pk.weapon = p.weaponId;
      pk.chain = p.pIconsInTier;
      pk.value = p.weaponLevel;
      const req = pIconsRequiredForNextTier(p.weaponLevel, maxLevel);
      pk.kind = req > 1 && p.pIconsInTier === req - 1 ? 'substep_near' : 'substep';
    }
  }
  emitAt(world, 'player_respawn', p);
}

function stepRescueBeacons(world: WorldState, registry: ContentRegistry): void {
  for (const p of world.players) {
    if (!p.active || p.status !== 'DownedBeacon') continue;
    const beacon = p.beacon;
    beacon.y = clampInt(beacon.y + BEACON_DRIFT_FX, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX);
    clampBeaconToTrench(world, p);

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

    // Redeploy in place behind a 48 px safety bullet-clear shockwave.
    redeployDownedPilot(world, p, beacon.x, beacon.y, registry);
    emitDeathClearShockwave(world, p);
  }
}

function stepPendingDeathbombs(world: WorldState, registry: ContentRegistry): void {
  for (const p of world.players) {
    if (!p.active || p.status !== 'PendingDeathbomb') continue;
    p.deathbombWindowTicks -= 1;
    // The window ran out: the Sovereign guard is consulted before the death settles, exactly like on a direct hit.
    if (p.deathbombWindowTicks <= 0 && !trySovereignGuard(world, p)) finalizeUnshieldedDeath(world, p, registry);
  }
}

/** BigInt 2D orientation cross product `(a - o) x (b - o)` for exact segment intersection. */
function crossBig(ox: bigint, oy: bigint, ax: bigint, ay: bigint, bx: bigint, by: bigint): bigint {
  return (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
}

function onSegmentBig(ax: bigint, ay: bigint, bx: bigint, by: bigint, px: bigint, py: bigint): boolean {
  const minX = ax < bx ? ax : bx;
  const maxX = ax > bx ? ax : bx;
  const minY = ay < by ? ay : by;
  const maxY = ay > by ? ay : by;
  return px >= minX && px <= maxX && py >= minY && py <= maxY;
}

/** Exact closed-segment intersection (proper or improper) in BigInt integer arithmetic. */
function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const Ax = BigInt(ax);
  const Ay = BigInt(ay);
  const Bx = BigInt(bx);
  const By = BigInt(by);
  const Cx = BigInt(cx);
  const Cy = BigInt(cy);
  const Dx = BigInt(dx);
  const Dy = BigInt(dy);
  const d1 = crossBig(Cx, Cy, Dx, Dy, Ax, Ay);
  const d2 = crossBig(Cx, Cy, Dx, Dy, Bx, By);
  const d3 = crossBig(Ax, Ay, Bx, By, Cx, Cy);
  const d4 = crossBig(Ax, Ay, Bx, By, Dx, Dy);
  if (((d1 > 0n && d2 < 0n) || (d1 < 0n && d2 > 0n)) && ((d3 > 0n && d4 < 0n) || (d3 < 0n && d4 > 0n))) {
    return true;
  }
  if (d1 === 0n && onSegmentBig(Cx, Cy, Dx, Dy, Ax, Ay)) return true;
  if (d2 === 0n && onSegmentBig(Cx, Cy, Dx, Dy, Bx, By)) return true;
  if (d3 === 0n && onSegmentBig(Ax, Ay, Bx, By, Cx, Cy)) return true;
  if (d4 === 0n && onSegmentBig(Ax, Ay, Bx, By, Dx, Dy)) return true;
  return false;
}

/** Swept test while dashing (`fxSegmentHitsCircle` handles integer AABB reject), point test otherwise. */
function touchesPilot(p: PlayerState, x: number, y: number, radiusFx: number): boolean {
  if (p.dashTicksRemaining > 0) {
    return fxSegmentHitsCircle(p.prevX, p.prevY, p.x, p.y, x, y, radiusFx);
  }
  return fxWithinRadius(p.x, p.y, x, y, radiusFx);
}

/**
 * Bullet / capsule-beam intersection test against pilot circle (radius `combinedRadiusFx`).
 * Capsule beams (`b.isBeam && b.lengthFx > 0`) test the segment along `(b.angleAng, b.lengthFx)`
 * via `fxSegmentHitsCircle`, and when `swept` is true (Afterburner dash) perform exact
 * segment-vs-segment distance <= radius so dashing across a beam midpoint can never tunnel.
 * Plain integer AABB bounds reject non-overlapping swept beams before `segmentsIntersect`.
 */
function bulletTouchesPilot(
  p: PlayerState,
  b: EnemyBulletSlot,
  combinedRadiusFx: number,
  swept: boolean,
): boolean {
  if (!b.isBeam || b.lengthFx <= 0) {
    if (swept) {
      return fxSegmentHitsCircle(p.prevX, p.prevY, p.x, p.y, b.x, b.y, combinedRadiusFx);
    }
    return fxWithinRadius(p.x, p.y, b.x, b.y, combinedRadiusFx);
  }
  const endX = b.x + fxMul(fxCos(b.angleAng), b.lengthFx);
  const endY = b.y + fxMul(fxSin(b.angleAng), b.lengthFx);
  if (!swept || (p.prevX === p.x && p.prevY === p.y)) {
    return fxSegmentHitsCircle(b.x, b.y, endX, endY, p.x, p.y, combinedRadiusFx);
  }
  const r = absInt(combinedRadiusFx);
  const bMinX = minInt(b.x, endX);
  const bMaxX = maxInt(b.x, endX);
  const bMinY = minInt(b.y, endY);
  const bMaxY = maxInt(b.y, endY);
  const pMinX = minInt(p.prevX, p.x);
  const pMaxX = maxInt(p.prevX, p.x);
  const pMinY = minInt(p.prevY, p.y);
  const pMaxY = maxInt(p.prevY, p.y);
  if (pMaxX + r < bMinX || pMinX - r > bMaxX || pMaxY + r < bMinY || pMinY - r > bMaxY) return false;
  return (
    segmentsIntersect(p.prevX, p.prevY, p.x, p.y, b.x, b.y, endX, endY) ||
    fxSegmentHitsCircle(b.x, b.y, endX, endY, p.prevX, p.prevY, combinedRadiusFx) ||
    fxSegmentHitsCircle(b.x, b.y, endX, endY, p.x, p.y, combinedRadiusFx) ||
    fxSegmentHitsCircle(p.prevX, p.prevY, p.x, p.y, b.x, b.y, combinedRadiusFx) ||
    fxSegmentHitsCircle(p.prevX, p.prevY, p.x, p.y, endX, endY, combinedRadiusFx)
  );
}

/**
 * Exact circle-vs-AABB contact test (swept across the dash segment while dashing, `segmentHitsRoundedBox`), so a
 * diagonal dash passing outside a corner never falsely shatters.
 */
function pilotTouchesBox(
  p: PlayerState,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  radiusFx: number,
): boolean {
  if (circleHitsBox(p.x, p.y, cx, cy, halfW, halfH, radiusFx)) return true;
  if (p.dashTicksRemaining <= 0 || (p.prevX === p.x && p.prevY === p.y)) return false;
  return segmentHitsRoundedBox(p.prevX, p.prevY, p.x, p.y, cx, cy, halfW, halfH, radiusFx);
}

function isInsidePlayfield(x: number, y: number): boolean {
  return x >= PLAYER_MIN_X_FX && x <= PLAYER_MAX_X_FX && y >= PLAYER_MIN_Y_FX && y <= PLAYER_MAX_Y_FX;
}

function placePushedPilot(p: PlayerState, x: number, y: number): void {
  p.x = x;
  p.y = y;
  p.prevX = x;
  p.prevY = y;
  p.dashTicksRemaining = 0;
}

/** True iff `(x, y)` lies inside the playfield and clears the hull box, struck pod, and all active air boss parts. */
function isClearOfAirBossObstacles(
  world: WorldState,
  x: number,
  y: number,
  bossX: number,
  bossY: number,
  hitR: number,
  hullBox?: { readonly halfW: number; readonly halfH: number },
  struckPart?: EnemySlot,
): boolean {
  if (!isInsidePlayfield(x, y)) return false;
  if (hullBox !== undefined && circleHitsBox(x, y, bossX, bossY, hullBox.halfW, hullBox.halfH, hitR)) {
    return false;
  }
  if (struckPart !== undefined && fxWithinRadius(x, y, struckPart.x, struckPart.y, struckPart.bodyRadiusFx + hitR)) {
    return false;
  }
  const enemies = world.pools.enemies;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (!slot.active || slot.hpSub <= 0 || slot.bossPartId === null || !enemyOnAirLayer(slot)) continue;
    if (fxWithinRadius(x, y, slot.x, slot.y, slot.bodyRadiusFx + hitR)) return false;
  }
  return true;
}

/**
 * Deterministic post-shatter push-out placing `p` strictly inside the playfield and strictly
 * outside the airborne boss hull AABB, the struck pod's world circle (if any), and every active
 * airborne boss part. Handles exact-center and playfield-edge overlaps cleanly.
 */
function pushPilotOutOfAirBoss(
  world: WorldState,
  p: PlayerState,
  bossX: number,
  bossY: number,
  hullBox?: { readonly halfW: number; readonly halfH: number },
  struckPart?: EnemySlot,
): void {
  const hitR = pilotHitboxRadiusFx(p);
  const pad = hitR + BOSS_PUSH_CLEARANCE_FX;
  const clampedX = clampInt(p.x, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
  const clampedY = clampInt(p.y, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX);

  if (struckPart !== undefined) {
    const requiredR = struckPart.bodyRadiusFx + pad;
    const dx = p.x - struckPart.x;
    const dy = p.y - struckPart.y;
    const vel = fxAimVelocityInto(dx, dy, requiredR, COMBAT_AIM_A);
    const candX = clampInt(struckPart.x + vel.vx, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
    const candY = clampInt(struckPart.y + vel.vy, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX);
    if (isClearOfAirBossObstacles(world, candX, candY, bossX, bossY, hitR, hullBox, struckPart)) {
      placePushedPilot(p, candX, candY);
      return;
    }
  }

  const exactCenter =
    struckPart !== undefined
      ? p.x === struckPart.x && p.y === struckPart.y
      : p.x === bossX && p.y === bossY;
  let bestX = clampedX;
  let bestY = clampedY;
  let bestDist = -1;

  const tryCandidate = (tx: number, ty: number): boolean => {
    if (!isClearOfAirBossObstacles(world, tx, ty, bossX, bossY, hitR, hullBox, struckPart)) return false;
    if (exactCenter) {
      bestX = tx;
      bestY = ty;
      bestDist = 0;
      return true;
    }
    const dist = absInt(tx - p.x) + absInt(ty - p.y);
    if (bestDist < 0 || dist < bestDist) {
      bestDist = dist;
      bestX = tx;
      bestY = ty;
    }
    return false;
  };

  // Priority order on tie or exact-center overlap: Down (+Y), Left (-X), Right (+X), Up (-Y).
  if (struckPart !== undefined) {
    const r = struckPart.bodyRadiusFx + pad;
    const px = struckPart.x;
    const py = struckPart.y;
    const podCandidates: readonly (readonly [number, number])[] = [
      [clampedX, py + r],
      [px, py + r],
      [px - r, clampedY],
      [px - r, py],
      [px + r, clampedY],
      [px + r, py],
      [clampedX, py - r],
      [px, py - r],
      [clampInt(px - r, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(py + r, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(px + r, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(py + r, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(px - r, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(py - r, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(px + r, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(py - r, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
    ];
    for (const [tx, ty] of podCandidates) {
      if (tryCandidate(tx, ty)) {
        placePushedPilot(p, bestX, bestY);
        return;
      }
    }
  }

  if (hullBox !== undefined) {
    const downY = bossY + hullBox.halfH + pad;
    const upY = bossY - hullBox.halfH - pad;
    const leftX = bossX - hullBox.halfW - pad;
    const rightX = bossX + hullBox.halfW + pad;
    const hullCandidates: readonly (readonly [number, number])[] = [
      [clampedX, downY],
      [leftX, clampedY],
      [rightX, clampedY],
      [clampedX, upY],
      [clampInt(leftX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(downY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(rightX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(downY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(leftX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(upY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(rightX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(upY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
    ];
    for (const [tx, ty] of hullCandidates) {
      if (tryCandidate(tx, ty)) {
        placePushedPilot(p, bestX, bestY);
        return;
      }
    }
  }

  if (bestDist < 0) {
    // Union AABB enclosing hull + struck pod + all active airborne boss parts guarantees clearance.
    let minX = hullBox !== undefined ? bossX - hullBox.halfW : struckPart !== undefined ? struckPart.x - struckPart.bodyRadiusFx : bossX;
    let maxX = hullBox !== undefined ? bossX + hullBox.halfW : struckPart !== undefined ? struckPart.x + struckPart.bodyRadiusFx : bossX;
    let minY = hullBox !== undefined ? bossY - hullBox.halfH : struckPart !== undefined ? struckPart.y - struckPart.bodyRadiusFx : bossY;
    let maxY = hullBox !== undefined ? bossY + hullBox.halfH : struckPart !== undefined ? struckPart.y + struckPart.bodyRadiusFx : bossY;
    if (struckPart !== undefined) {
      minX = minInt(minX, struckPart.x - struckPart.bodyRadiusFx);
      maxX = maxInt(maxX, struckPart.x + struckPart.bodyRadiusFx);
      minY = minInt(minY, struckPart.y - struckPart.bodyRadiusFx);
      maxY = maxInt(maxY, struckPart.y + struckPart.bodyRadiusFx);
    }
    const enemies = world.pools.enemies;
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = at(enemies, i);
      if (!slot.active || slot.hpSub <= 0 || slot.bossPartId === null || !enemyOnAirLayer(slot)) continue;
      minX = minInt(minX, slot.x - slot.bodyRadiusFx);
      maxX = maxInt(maxX, slot.x + slot.bodyRadiusFx);
      minY = minInt(minY, slot.y - slot.bodyRadiusFx);
      maxY = maxInt(maxY, slot.y + slot.bodyRadiusFx);
    }
    const uDownY = maxY + pad;
    const uUpY = minY - pad;
    const uLeftX = minX - pad;
    const uRightX = maxX + pad;
    const unionCandidates: readonly (readonly [number, number])[] = [
      [clampedX, uDownY],
      [uLeftX, clampedY],
      [uRightX, clampedY],
      [clampedX, uUpY],
      [clampInt(uLeftX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(uDownY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(uRightX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(uDownY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(uLeftX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(uUpY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(uRightX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(uUpY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [PLAYER_MIN_X_FX, PLAYER_MAX_Y_FX],
      [PLAYER_MAX_X_FX, PLAYER_MAX_Y_FX],
      [PLAYER_MIN_X_FX, PLAYER_MIN_Y_FX],
      [PLAYER_MAX_X_FX, PLAYER_MIN_Y_FX],
    ];
    for (const [tx, ty] of unionCandidates) {
      if (tryCandidate(tx, ty)) {
        placePushedPilot(p, bestX, bestY);
        return;
      }
    }
  }

  placePushedPilot(p, bestX, bestY);
}

/** Shoves a non-boss enemy `pushFx` straight away from `(x, y)` (straight up when centred); linked mounts stay welded. */
function shoveEnemyFrom(e: EnemySlot, x: number, y: number, pushFx: number): void {
  if (e.parentEnemyUid >= 0) return;
  const dx = e.x - x;
  const dy = e.y - y;
  let vx = 0;
  let vy = -pushFx;
  if (dx !== 0 || dy !== 0) {
    const push = fxAimVelocityInto(dx, dy, pushFx, COMBAT_AIM_A);
    vx = push.vx;
    vy = push.vy;
  }
  e.x = clampInt(e.x + vx, 0, PLAYFIELD_W_FX);
  e.y = clampInt(e.y + vy, -ENEMY_PUSH_TOP_MARGIN_FX, PLAYFIELD_H_FX);
}

/**
 * Shielded airborne ram: pushes light airborne craft (≤ 12_000 SubHp) 24 px and deals 2,500 SubHp with
 * `lastHitSource = 'ram'` (0 Capacitor on ram kills). Ramming Prow (`RAM_PROW`): non-boss air ≤ 20_000 SubHp takes
 * 20_000 (a kill) and heavier craft are shoved 48 px.
 */
function applyShieldedAirborneRam(world: WorldState, p: PlayerState, e: EnemySlot): void {
  if (e.bossPartId !== null || e.layer !== 'air') return;
  const maxHp = maxInt(e.maxHpSub, e.hpSub);
  const prm = SYSTEM_MODULE_PARAMS;
  const prow = hasSystemFlag(p, SYS_FLAG.RAM_PROW);
  if (prow && maxHp > prm.ramProwLightAirMaxHpSub) {
    shoveEnemyFrom(e, p.x, p.y, prm.ramProwPushFx);
    return;
  }
  if (!prow && maxHp > LIGHT_AIR_MAX_HP_SUB) return;
  e.hpSub -= prow ? prm.ramProwDamageSub : SHIELD_RAM_DAMAGE_SUB;
  e.lastHitSource = 'ram';
  e.lastHitPilot = p.pilot;
  recordLethalHit(world, e, p, 0);
  // A linked mount is welded to its hull: the ram damages it but never displaces it off its mount offset.
  shoveEnemyFrom(e, p.x, p.y, prow ? prm.ramProwPushFx : SHIELD_RAM_PUSH_FX);
}

/**
 * Ramming Prow + Afterburner: a dash that shattered (on craft `struck`, if any) also rams every other non-boss air craft its
 * swept segment touches this tick, and on every later tick of the same dash (the one shatter pays for the whole path;
 * `struck` is null on those later ticks).
 */
function applyProwDashRams(world: WorldState, p: PlayerState, struck: EnemySlot | null): void {
  if (p.dashTicksRemaining <= 0 || !hasSystemFlag(p, SYS_FLAG.RAM_PROW)) return;
  const hitR = pilotHitboxRadiusFx(p);
  const enemies = world.pools.enemies;
  for (let i = BOSS_RESERVED_SLOTS; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (e === struck || !e.active || e.hpSub <= 0 || enemyIntangible(e) || e.layer !== 'air' || e.bossPartId !== null || e.leadInTicks > 0) continue;
    if (!touchesPilot(p, e.x, e.y, hitR + e.bodyRadiusFx)) continue;
    applyShieldedAirborneRam(world, p, e);
  }
}

/** Lockout and dash both count live ticks, so hit-stop cannot move the shatter outside this dash. */
function isProwDashPaid(p: PlayerState): boolean {
  if (p.dashTicksRemaining <= 0 || !hasSystemFlag(p, SYS_FLAG.RAM_PROW) || p.lastShatterTick === TICK_NEVER) return false;
  const dashAge = SYSTEM_MODULE_PARAMS.afterburnerDashTicks - p.dashTicksRemaining;
  const shatterAge = effectiveShatterLockoutTicks(p) - p.capacitorLockoutTicks;
  return shatterAge > 0 && shatterAge <= dashAge;
}

/**
 * Detonates a mine / heavy_rocket, hitting every vulnerable pilot inside its blast. Core V2: a round held in a
 * boss claw (`heldByEnemyUid`) also deals `grabDamageSub` × `heldDamageMult` (× 3 when shot) to its holder outside
 * the bomb cap, and a cluster round chain-detonates every other loose round inside `chainRadiusFx`.
 */
export function detonateOrdnanceBlast(
  world: WorldState,
  b: EnemyBulletSlot,
  blastRadiusFx: number,
  registry: ContentRegistry,
  heldDamageMult = 1,
  credited: PlayerState | null = null,
  harmPilots = true,
): void {
  const bx = b.x;
  const by = b.y;
  const chainRadiusFx = b.chainRadiusFx;
  const holderDamageSub = b.grabDamageSub * maxInt(1, heldDamageMult);
  b.active = false;
  const holder = staggerOrdnanceHolder(world, b);
  if (holder !== null) {
    const shooter = credited ?? nearestAlivePilot(world, holder.x, holder.y);
    // Credited as player damage (Overhaul budget rail applies; the Smart Bomb cap never does).
    if (shooter !== null) {
      const res = secondaryDamage(world, holder, holderDamageSub, 'shot', registry, shooter, 0);
      if (res.applied) emitOrdnanceHolderHit(world, holder, shooter.pilot, res.armored, heldDamageMult);
    }
  }
  if (chainRadiusFx > 0) {
    const others = world.pools.enemyBullets;
    for (let i = nextLiveBullet(others, 0); i < others.length; i = nextLiveBullet(others, i + 1)) {
      const other = at(others, i);
      if (!other.active || other === b || other.ordnanceKind === 'none' || other.heldByEnemyUid >= 0) continue;
      if (!fxWithinRadius(bx, by, other.x, other.y, chainRadiusFx)) continue;
      detonateOrdnanceBlast(world, other, registry.ordnance[other.ordnanceKind]?.blastRadiusFx ?? 0, registry, 1, null, harmPilots);
    }
  }
  emitOrdnanceExplosion(world, bx, by);
  if (harmPilots && !world.timeline.sectorClearInvuln && world.timeline.sectorClearGraceTicks <= 0) {
    for (const pl of world.players) {
      if (!pl.active || pl.status !== 'Alive' || pl.iFrames !== 0) continue;
      if (touchesPilot(pl, bx, by, pilotHitboxRadiusFx(pl) + blastRadiusFx)) {
        resolveCoreHit(world, pl, registry);
      }
    }
  }
}

function stepCoreHitboxCollisions(world: WorldState, registry: ContentRegistry): void {
  if (world.timeline.sectorClearInvuln) return;
  // No claw-held mine outlives a holder that died, despawned or submerged before it can touch the ship.
  retireOrphanedHeldOrdnance(world);

  // Snapshot pre-collision i-frame eligibility so a living pilot who shatters on this tick
  // (from a bullet, beam, ordnance blast, hull, pod, or hazard) is always ejected out of
  // any overlapping airborne boss hull/pod without ever taking a second hit on the same tick.
  const p0HadZeroIFrames = world.players[0].iFrames === 0;
  const p1HadZeroIFrames = world.players[1].iFrames === 0;

  // Fuse-expired ordnance with blastRadiusFx > 0 detonates before per-pilot checks.
  const bullets = world.pools.enemyBullets;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    const b = at(bullets, i);
    if (!b.active || b.telegraphTicks !== 0 || b.ordnanceKind === 'none') continue;
    if (b.ageTicks < b.maxAgeTicks) continue;
    const ord = registry.ordnance[b.ordnanceKind];
    if (ord !== undefined && ord.blastRadiusFx > 0) {
      detonateOrdnanceBlast(world, b, ord.blastRadiusFx, registry);
    }
  }

  const boss = world.boss;
  const bossDef = boss.active && boss.bossId !== null ? registry.bosses[boss.bossId] : undefined;
  const airBossHullBox = bossDef !== undefined && bossDef.layer === 'air' ? bossDef.hullContactBox : undefined;
  const hullIntangible = airBossHullBox !== undefined ? bossHullIntangible(world, registry) : false;

  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    const hitR = pilotHitboxRadiusFx(p);
    const swept = p.dashTicksRemaining > 0;
    let hitResolved = false;
    let struckCraft: EnemySlot | null = null;

    if (p.iFrames === 0) {
      let hitBullet: EnemyBulletSlot | null = null;
      let hitBulletIndex = -1;
      for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
        const b = at(bullets, i);
        if (!b.active || b.telegraphTicks !== 0) continue;
        if (!bulletTouchesPilot(p, b, hitR + b.radiusFx, swept)) continue;
        // Solid blast walls are real cover: a beam or bullet arriving through a live one never reaches the ship.
        if (bulletCoveredByWall(world, p, b)) continue;
        hitBullet = b;
        hitBulletIndex = i;
        break;
      }
      if (hitBullet !== null) {
        const ord = hitBullet.ordnanceKind === 'none' ? undefined : registry.ordnance[hitBullet.ordnanceKind];
        if (!hitBullet.isBeam) {
          if (ord !== undefined && ord.blastRadiusFx > 0) {
            detonateOrdnanceBlast(world, hitBullet, ord.blastRadiusFx, registry);
            hitResolved = true;
          } else {
            freeSlot(bullets, hitBulletIndex);
          }
        }
        if (!hitResolved) {
          resolveCoreHit(world, p, registry);
          hitResolved = true;
        }
      }

      // Airborne boss hull contact box (independent of destructible wing/pylon pods); intangible while every
      // live core is hidden / submerged.
      if (
        !hitResolved &&
        airBossHullBox !== undefined &&
        !hullIntangible &&
        pilotTouchesBox(p, boss.x, boss.y, airBossHullBox.halfW, airBossHullBox.halfH, hitR)
      ) {
        resolveCoreHit(world, p, registry);
        hitResolved = true;
      }

      // Only air-layer bodies collide with the ship; ground units never do.
      // Preserve struck body identity for deterministic post-shatter push-out and shielded ramming.
      if (!hitResolved) {
        const enemies = world.pools.enemies;
        let struckEnemy: EnemySlot | null = null;
        for (let i = 0; i < enemies.length; i++) {
          const e = at(enemies, i);
          // Core V2: only the air layer collides with the ship (`layerOverride` lifts a surfaced ground part into it).
          if (!e.active || e.hpSub <= 0 || !enemyOnAirLayer(e) || isShipContactSafe(world, registry, e) || e.leadInTicks > 0) continue;
          if (!touchesPilot(p, e.x, e.y, hitR + e.bodyRadiusFx)) continue;
          struckEnemy = e;
          break;
        }
        if (struckEnemy !== null) {
          const outcome = resolveCoreHit(world, p, registry);
          if (outcome === 'shatter' && struckEnemy.bossPartId === null) {
            // Reactive Armor's shatter blast may already have killed the struck craft: never ram (or credit) it twice.
            if (struckEnemy.hpSub > 0) applyShieldedAirborneRam(world, p, struckEnemy);
            struckCraft = struckEnemy;
          }
          hitResolved = true;
        }
      }

      if (!hitResolved) {
        let hitHazard = false;
        for (const h of world.pools.hazards) {
          if (!h.active || h.telegraphTicks > 0) continue;
          if (h.kind === 'thermal_aura' && touchesPilot(p, h.x, h.y, hitR + h.radiusFx)) {
            hitHazard = true;
            break;
          }
          // Core V2: lethal trench walls (D-083) and live stage slag / lightning columns are rect contacts.
          if (
            (h.kind === 'trench_wall' || ((h.kind === 'slag_jet' || h.kind === 'lightning_column') && h.damageSub > 0)) &&
            h.shape === 'rect' &&
            pilotTouchesBox(p, h.x, h.y, h.halfWFx, h.halfHFx, hitR)
          ) {
            hitHazard = true;
            break;
          }
          if (h.kind === 'slag_pool') {
            const touched =
              h.shape === 'rect'
                ? pilotTouchesBox(p, h.x, h.y, h.halfWFx, h.halfHFx, hitR)
                : touchesPilot(p, h.x, h.y, hitR + h.radiusFx);
            if (touched) {
              hitHazard = true;
              break;
            }
          }
          if (
            h.kind === 'mortar_zone' &&
            h.tickInterval > 0 &&
            h.remainingTicks === h.tickInterval &&
            touchesPilot(p, h.x, h.y, hitR + h.radiusFx)
          ) {
            hitHazard = true;
            break;
          }
        }
        if (hitHazard) {
          resolveCoreHit(world, p, registry);
          hitResolved = true;
        }
      }
    } else if (isProwDashPaid(p)) {
      // Ramming Prow: the rest of a dash that already shattered rams its swept path (no extra shield or i-frames).
      applyProwDashRams(world, p, null);
    }
    // Whatever broke the shield (craft, bullet, blast, boss or hazard), the shatter pays for this dash from this tick on.
    if (p.status === 'Alive' && p.lastShatterTick === world.tick) applyProwDashRams(world, p, struckCraft);

    // S5 Cryo-zone: non-lethal debuff (never breaks sectorNoHitValid, never triggers shatter/death).
    if (p.status === 'Alive') {
      let inCryoZone = false;
      for (const h of world.pools.hazards) {
        if (!h.active || h.kind !== 'cryo_zone' || h.telegraphTicks > 0) continue;
        const touched =
          h.shape === 'rect'
            ? pilotTouchesBox(p, h.x, h.y, h.halfWFx, h.halfHFx, hitR)
            : touchesPilot(p, h.x, h.y, hitR + h.radiusFx);
        if (touched) {
          inCryoZone = true;
          break;
        }
      }
      if (inCryoZone) {
        const wasChilled = p.chillTicks > 0;
        p.chillTicks = minInt(CHILL_MAX_TICKS, p.chillTicks + 3);
        if (!wasChilled) {
          const chillEv = pushEvent(world.events, 'player_chilled', world.tick, p.pilot);
          if (chillEv !== null) {
            chillEv.xFx = p.x;
            chillEv.yFx = p.y;
          }
        }
      }
    }

    // Eject any living pilot who shattered a shield on this tick (including via a simultaneous
    // bullet, beam, or ordnance blast) outside any overlapping airborne boss hull or live air-layer part. The
    // eject runs for every boss layer: a breached ground part lifted into the air layer (`layerOverride`) is as
    // solid as an airborne boss's pod.
    if (bossDef !== undefined && p.status === 'Alive' && (p.pilot === 0 ? p0HadZeroIFrames : p1HadZeroIFrames) && p.iFrames > 0) {
      const enemies = world.pools.enemies;
      let overlapPart: EnemySlot | undefined;
      for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
        const e = at(enemies, i);
        if (!e.active || e.hpSub <= 0 || !enemyOnAirLayer(e) || isShipContactSafe(world, registry, e) || e.bossPartId === null) continue;
        if (touchesPilot(p, e.x, e.y, hitR + e.bodyRadiusFx)) {
          overlapPart = e;
          break;
        }
      }
      const overlapsHull =
        airBossHullBox !== undefined &&
        !hullIntangible &&
        pilotTouchesBox(p, boss.x, boss.y, airBossHullBox.halfW, airBossHullBox.halfH, hitR);
      if (overlapPart !== undefined || overlapsHull) {
        pushPilotOutOfAirBoss(world, p, boss.x, boss.y, airBossHullBox, overlapPart);
      }
    }
  }
}

export function stepCollisionsShatterAndBeacons(world: WorldState, registry: ContentRegistry): void {
  stepRescueBeacons(world, registry);
  stepPendingDeathbombs(world, registry);
  stepCoreHitboxCollisions(world, registry);
}

/* ------------------------------------------------------------------ */
/* Step 8 — Graze ring                                                 */
/* ------------------------------------------------------------------ */

/**
 * 16-slot live-safe beam graze ring: scans `0..15` for the matching `beamKey`; when absent, claims the
 * first expired (`expiresTick <= tick`) slot; when all 16 entries are live, extra graze credit is
 * suppressed rather than evicting a live beam (100% preserving the 30-tick per-logical-beam cap).
 */
function beamGrazeOnCooldown(p: PlayerState, beamKey: number, tick: number): boolean {
  const ids = p.beamGrazeBeamIds;
  const expires = p.beamGrazeExpiresTicks;
  for (let i = 0; i < BEAM_GRAZE_RING_SLOTS; i++) {
    if (at(ids, i) !== beamKey) continue;
    if (at(expires, i) > tick) return true;
    expires[i] = tick + BEAM_GRAZE_COOLDOWN_TICKS;
    return false;
  }
  for (let i = 0; i < BEAM_GRAZE_RING_SLOTS; i++) {
    if (at(expires, i) > tick) continue;
    ids[i] = beamKey;
    expires[i] = tick + BEAM_GRAZE_COOLDOWN_TICKS;
    return false;
  }
  return true;
}

/**
 * Graze Battery co-op hand-off: an Alive, shieldless partner within 64 px receives `p`'s graze Capacitor credit;
 * otherwise (or while the partner cannot bank credit: i-frames or a shatter lockout) `p` keeps it.
 */
function grazeCreditTarget(world: WorldState, p: PlayerState): PlayerState {
  // A shatter lockout zeroes the grazer's credit; it is never dodged by handing it to the partner.
  if (!hasSystemFlag(p, SYS_FLAG.GRAZE_BATTERY) || p.capacitorLockoutTicks > 0) return p;
  const partner = at(world.players, p.pilot === 0 ? 1 : 0);
  if (!partner.active || partner.status !== 'Alive' || partner.shieldCharges !== 0) return p;
  if (partner.iFrames > 0 || partner.capacitorLockoutTicks > 0) return p;
  return fxWithinRadius(p.x, p.y, partner.x, partner.y, SYSTEM_MODULE_PARAMS.grazeBatteryPartnerRangeFx) ? partner : p;
}

/**
 * Step 8: every grazed bullet pays Capacitor, bomb fragments, graze momentum and Score once per pilot (beams on
 * the 16-slot ring). Knife-Edge (focused): 8 px ring, 3× Capacitor / fragments / Score. Stasis Field: a bullet inside
 * any live bubble (either pilot's: the bubble shelters a partner) pays 2× on top (6× with Knife-Edge). Graze Battery: 3× Capacitor, handed to a nearby
 * shieldless partner in co-op.
 */
export function stepGrazeRing(world: WorldState, registry: ContentRegistry): void {
  // Sector-clear invulnerability: zero graze, zero bomb fragments, zero score.
  if (world.timeline.sectorClearInvuln) return;
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive' || p.iFrames !== 0) continue;
    const prm = SYSTEM_MODULE_PARAMS;
    const knifeEdge = hasSystemFlag(p, SYS_FLAG.KNIFE_EDGE) && isPilotFocused(world, p);
    const grazeR = knifeEdge ? prm.knifeEdgeGrazeRadiusFx : effectiveGrazeRadiusFx(p);
    const payMult = knifeEdge ? prm.knifeEdgeGrazeMult : 1;
    const capMult = payMult * (hasSystemFlag(p, SYS_FLAG.GRAZE_BATTERY) ? prm.grazeBatteryMult : 1);
    // Citadel Trophy (`trophy_gatekeeper`, D-083): beam grazes pay its magnitude of the Capacitor credit.
    const gatekeeper = registry.trophyBoons.trophy_gatekeeper;
    const beamCapBps = trophyBoonMagnitude(p, gatekeeper.bit, gatekeeper);
    const capTarget = grazeCreditTarget(world, p);
    const pilotBit = 1 << p.pilot;
    const grazeMaxBps = maxInt(world.rules.grazeMomentumMaxBps, threatRankDef(registry, world.rules.threatRank).grazeMomentumMaxBps);
    const moved = p.prevX !== p.x || p.prevY !== p.y;
    const liveBullets = world.pools.enemyBullets;
    for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
      const b = at(liveBullets, bi);
      if (!b.active || b.telegraphTicks !== 0 || !b.grazeEligible) continue;
      if (!bulletTouchesPilot(p, b, grazeR + b.radiusFx, b.isBeam && moved)) continue;
      // Solid blast walls are real cover: a beam or bullet arriving through a live one pays no graze.
      if (bulletCoveredByWall(world, p, b)) continue;
      if (b.isBeam) {
        const beamKey = b.logicalBeamId >= 0 ? b.logicalBeamId : b.uid;
        if (beamGrazeOnCooldown(p, beamKey, world.tick)) continue;
      } else {
        if ((b.grazedMask & pilotBit) !== 0) continue;
        b.grazedMask |= pilotBit;
      }
      // Grazing while out of shield charges charges the capacitor twice as fast.
      const grazeUnits = p.shieldCharges === 0 ? CAPACITOR_GRAZE_BASE * 2 : CAPACITOR_GRAZE_BASE;
      // Stasis Field: a bullet inside any live bubble pays 2× (multiplied with Knife-Edge's 3× when both apply).
      const stasisMult = stasisGrazeMultAt(world, b.x, b.y);
      const baseUnits = grazeUnits * capMult * stasisMult;
      // Gatekeeper Trophy (D-083): a beam graze pays its magnitude of the whole graze credit.
      creditCapacitor(world, capTarget, b.isBeam && beamCapBps > 0 ? scaleBps(baseUnits, beamCapBps) : baseUnits, 'graze');
      // Direct graze bomb fragments never bypass a shatter lockout.
      if (p.capacitorLockoutTicks === 0) addBombFragments(world, p, BOMB_FRAG_GRAZE_DIRECT * payMult * stasisMult);
      world.economy.grazeMomentumBps = minInt(grazeMaxBps, world.economy.grazeMomentumBps + GRAZE_MOMENTUM_STEP_BPS);
      p.stats.grazes += 1;
      addScore(world, GRAZE_SCORE * payMult * stasisMult, registry);
      const e = pushEvent(world.events, 'graze', world.tick, p.pilot);
      if (e !== null) {
        e.xFx = b.x;
        e.yFx = b.y;
      }
      WEAPON_BEHAVIORS[p.weaponId].onGraze(getLiveOverhaulContext(world, registry), p, b);
    }
  }
}
