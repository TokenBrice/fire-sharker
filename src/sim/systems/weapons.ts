/**
 * Step weapons: 5-weapon Lv 1-6 firing (Spread, Flame, Beam, Volt-Seeker Swarm,
 * Cobalt Hyper-Rail), 30 Weapon Hammers, Sponsor Boon cadence/damage hooks, exact
 * fractional Cryo chill cooldown, victory ceasefire, Seeker Angle1024 homing & smart
 * boss targeting, Spread wall-bank ricochet, legacy V2 Wingman modules, and all 3
 * simultaneous v0.4 Swarm Boons (Flank Turrets, Micro-Missile Pod, Point-Defense Drone).
 */
import {
  HAMMER_FLAG,
  HAMMERS,
  computeWeaponHammerFlags,
  getActiveBoonValue,
  hasActiveBoon,
  hasActiveHammer,
} from '@content/boons';
import {
  LOADOUT_FLAG,
  getWeaponTier,
  type ContentRegistry,
  type EvolutionDef,
  type EvolutionId,
  type ModuleBehaviorDef,
  type ModuleDef,
  type ProjectileEmitterDef,
  type WeaponId,
  type WingmanKind,
} from '@content/types';
import {
  BPS_ONE,
  CHILL_COOLDOWN_BPS,
  MAX_HADES_WEAPON_DMG_BPS,
  MAX_PERM_DPS_BONUS_BPS,
  PILOT_SENTINEL_ID,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  P_SUBSTEP_CAP_BPS,
  P_SUBSTEP_DMG_BONUS_BPS,
} from '@sim/constants';
import {
  ANGLE_UP,
  absInt,
  clampInt,
  divTrunc,
  fanOffset,
  fxAimVelocity,
  fxAtan2,
  fxCos,
  fxDistSq,
  fxMul,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { pushEvent } from '../state/events';
import { allocPlayerShot, type EnemyBulletSlot, type EnemySlot, type PlayerShotSlot } from '../state/pools';
import { INPUT_BIT, type PlayerState, type WorldState } from '../state/world';
import { isBossCoreUid } from './boss';

/** `rf_spread_choke`: Cyan Chevron fans tighten to 75% of their base spread. */
const SPREAD_CHOKE_ANG_BPS = 7_500;
/** `ham1_flame_jet_lance`: narrows Flame plumes to 50% spread. */
const FLAME_JET_LANCE_SPREAD_BPS = 5_000;

/** Cobalt Hyper-Rail: 50% armor pen strictly on e.armorBps (never coreArmorMultBps). */
const RAIL_ARMOR_PEN_BPS = 5_000;
/** Cobalt Hyper-Rail: 4th-shot Hyper-Sabot center multiplier (+40%, balanced inside emitter table). */
const RAIL_HYPER_SABOT_DMG_BPS = 14_000;
/** `ham2_rail_tungsten_core`: +20% extra Hyper-Sabot center damage. */
const RAIL_TUNGSTEN_CORE_BONUS_BPS = 2_000;

/** Volt-Seeker Swarm steering rates (Angle1024/tick) and retarget cadence. */
const SEEKER_BASE_TURN_ANG = 14;
const SEEKER_SALVO_TURN_ANG = 22;
const SEEKER_RETARGET_TICKS = 4;
const SEEKER_BREACH_ARMOR_PEN_BPS = 2_500;
const SEEKER_PROXIMITY_SPEED_BPS = 12_500;

/** Wall-bank margin for `ham1_spread_ricochet` (4 px). */
const WALL_BANK_MARGIN_FX = 1_024;

/** Wingman Point Defense defaults (80 px range, 12 px/tick intercept dart). */
const DRONE_RANGE_FX = 20_480;
const DRONE_SPEED_FX = 3_072;
const DRONE_RADIUS_FX = 1_024;
const DRONE_DAMAGE_SUB = 3_000;
const DRONE_COOLDOWN_TICKS = 45;
const DRONE_MAX_AGE_TICKS = 30;
const SWARM_PD_OFFSET_Y_FX = 4_096; // +16 px

/** `rf_wingman_sync` keeps 80% of the wingman cooldown. */
const DRONE_SYNC_COOLDOWN_BPS = 8_000;

/** Flank Turrets geometry: ±15,+8 px pods, ±64 Ang default cant, 10 px/t dart. */
const FLANK_POD_OFFSET_X_FX = 3_840; // 15 px
const FLANK_BOON_OFFSET_Y_FX = 2_048; // +8 px
const FLANK_POD_CANT_ANG = 64; // 22.5 deg
const FLANK_PROTO_FAN_SPREAD_ANG = 32;
const FLANK_DART_SPEED_FX = 2_560; // 10 px/t
const FLANK_DART_RADIUS_FX = 512;
const FLANK_DART_MAX_AGE_TICKS = 36;
const SWARM_FLANK_BASE_CD = 18;

/** Micro-Missile defaults: 6 px/t homing missile, re-aimed every 6t, 90t fuel. */
const MICRO_MISSILE_POD_OFFSET_X_FX = 3_840; // 15 px (legacy)
const SWARM_MISSILE_POD_OFFSET_X_FX = 5_632; // 22 px (v0.4 Swarm Boon)
const SWARM_MISSILE_POD_OFFSET_Y_FX = 3_072; // +12 px
const MICRO_MISSILE_SPEED_FX = 1_536; // 6 px/t
const MICRO_MISSILE_RADIUS_FX = 768;
const MICRO_MISSILE_MAX_AGE_TICKS = 90;
const MICRO_MISSILE_RETARGET_TICKS = 6;
const SWARM_MISSILE_BASE_CD = 72;
const SWARM_MISSILE_BASE_DMG_SUB = 900;

/** Centralized sentinel IDs inside `p.beamGrazeCooldowns` (strictly <= -200, never evicted by tick compaction). */
export const STATIC_ARC_COUNTER_SENTINEL_ID = PILOT_SENTINEL_ID.STATIC_ARC_COUNTER;
const QUICKDRAW_SURGE_SENTINEL_ID = PILOT_SENTINEL_ID.QUICKDRAW_SURGE;
const SWARM_MISSILE_CD_SENTINEL_ID = PILOT_SENTINEL_ID.SWARM_MISSILE_CD;
const SWARM_PD_CD_SENTINEL_ID = PILOT_SENTINEL_ID.SWARM_PD_CD;
const SWARM_FLANK_CD_SENTINEL_ID = PILOT_SENTINEL_ID.SWARM_FLANK_CD;
const CADENCE_ACCUM_SENTINEL_ID = PILOT_SENTINEL_ID.CADENCE_ACCUM;
const SEEKER_RR_SENTINEL_ID = PILOT_SENTINEL_ID.SEEKER_RR;
const OVERDRIVE_KILL_EXPIRES_SENTINEL_ID = PILOT_SENTINEL_ID.OVERDRIVE_KILL_EXPIRES;

const ANGLE_MASK = 1023;
const QUICKDRAW_SURGE_BONUS_BPS = 1_500;

function activeWeapon(p: PlayerState): WeaponId {
  return p.activeWeaponSlot === 0 ? p.loadout.primaryWeaponId : (p.loadout.secondaryWeaponId ?? p.loadout.primaryWeaponId);
}

function activeEvolution(p: PlayerState): EvolutionId | null {
  return p.activeWeaponSlot === 0 ? p.loadout.primaryEvolutionId : p.loadout.secondaryEvolutionId;
}

function activeMasteryBps(p: PlayerState): number {
  if (p.activeWeaponSlot === 0) {
    return p.loadout.primaryMasteryBps > 0 ? p.loadout.primaryMasteryBps : p.loadout.weaponMasteryBps;
  }
  return p.loadout.secondaryMasteryBps;
}

function getSentinel(p: PlayerState, id: number): number {
  for (const c of p.beamGrazeCooldowns) {
    if (c.beamId === id) return c.expiresTick;
  }
  return 0;
}

function setSentinel(p: PlayerState, id: number, value: number): void {
  for (const c of p.beamGrazeCooldowns) {
    if (c.beamId === id) {
      c.expiresTick = value;
      return;
    }
  }
  p.beamGrazeCooldowns.push({ beamId: id, expiresTick: value });
}

/* ------------------------------------------------------------------ */
/* Smart Seeker Targeting & Angle1024 Homing                           */
/* ------------------------------------------------------------------ */

function isCoreArmoredForSeeker(world: WorldState, e: EnemySlot): boolean {
  if (e.bossPartId === null || !isBossCoreUid(world.boss, e.uid)) return false;
  if (e.coreArmoredAtTickStart) return true;
  // W0/v1.0 compatibility: before WT2A separates coreArmoredAtTickStart, boss.ts stores !groupGuarded in shutterOpen.
  if (world.boss.aliveHardpointsAtTickStart > 0 && !e.shutterOpen) return true;
  return false;
}

function isEligibleSeekerTarget(world: WorldState, e: EnemySlot, allowBoss: boolean): boolean {
  if (!e.active || e.hpSub <= 0) return false;
  if (e.x < 0 || e.x > PLAYFIELD_W_FX || e.y < 0 || e.y > PLAYFIELD_H_FX) return false;
  if (e.bossPartId === null) {
    return e.shutterOpen;
  }
  if (!allowBoss) return false;
  // Smart boss targeting: skip cores armored by surviving hardpoints in their armorGroup.
  if (isBossCoreUid(world.boss, e.uid)) {
    return !isCoreArmoredForSeeker(world, e);
  }
  return e.shutterOpen;
}

/**
 * Selects a deterministic homing target for `wpn_seeker` (and Swarm Boon missiles).
 *  - Skips boss cores with `coreArmoredAtTickStart === true` while group hardpoints live.
 *  - When multiple unarmored boss cores live (S4 Twin-Hull), prefers the lowest-HP unarmored core.
 *  - When `focusHeld === true`: hard-locks the single target nearest the pilot's nose axis.
 *  - When `focusHeld === false`: round-robins deterministically across visible eligible foes.
 */
function findSeekerTarget(
  world: WorldState,
  originX: number,
  originY: number,
  noseX: number,
  focusHeld: boolean,
  rrIndex: number,
  excludeUid = -1,
  allowBoss = true,
): EnemySlot | null {
  const enemies = world.pools.enemies;
  const eligible: EnemySlot[] = [];
  let unarmoredCores: EnemySlot[] | null = null;

  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]!;
    if (e.uid === excludeUid) continue;
    if (!isEligibleSeekerTarget(world, e, allowBoss)) continue;
    eligible.push(e);
    if (e.bossPartId !== null && isBossCoreUid(world.boss, e.uid)) {
      if (unarmoredCores === null) unarmoredCores = [];
      unarmoredCores.push(e);
    }
  }

  if (eligible.length === 0) return null;

  // S4 Twin-Hull smart targeting: prefer lowest-HP unarmored core when >= 2 unarmored cores exist.
  if (unarmoredCores !== null && unarmoredCores.length >= 2) {
    let lowest = unarmoredCores[0]!;
    for (let i = 1; i < unarmoredCores.length; i++) {
      const c = unarmoredCores[i]!;
      if (c.hpSub < lowest.hpSub || (c.hpSub === lowest.hpSub && c.uid < lowest.uid)) {
        lowest = c;
      }
    }
    return lowest;
  }

  if (focusHeld) {
    let best: EnemySlot = eligible[0]!;
    let bestAxis = absInt(best.x - noseX);
    let bestDistSq = (best.x - originX) * (best.x - originX) + (best.y - originY) * (best.y - originY);
    for (let i = 1; i < eligible.length; i++) {
      const e = eligible[i]!;
      const axis = absInt(e.x - noseX);
      const distSq = (e.x - originX) * (e.x - originX) + (e.y - originY) * (e.y - originY);
      if (axis < bestAxis || (axis === bestAxis && distSq < bestDistSq)) {
        best = e;
        bestAxis = axis;
        bestDistSq = distSq;
      }
    }
    return best;
  }

  const pick = ((rrIndex % eligible.length) + eligible.length) % eligible.length;
  return eligible[pick]!;
}

function findEligibleSeekerByUid(world: WorldState, uid: number, allowBoss = true): EnemySlot | null {
  if (uid < 0) return null;
  for (const e of world.pools.enemies) {
    if (e.uid === uid) return isEligibleSeekerTarget(world, e, allowBoss) ? e : null;
  }
  return null;
}

/** Deterministic Angle1024 angular steering for `wpn_seeker` + wall-bank reflection for `ham1_spread_ricochet`. */
function stepSeekerAndRicochetShots(world: WorldState, held: readonly [number, number]): void {
  for (const shot of world.pools.playerShots) {
    if (!shot.active) continue;

    // `ham1_spread_ricochet`: outer chevrons reflect cleanly off left/right playfield edges.
    if (
      shot.weaponId === 'wpn_spread' &&
      shot.ricochetRemaining > 0 &&
      (shot.hammerFlags & HAMMER_FLAG.SPREAD_RICOCHET) !== 0
    ) {
      if (shot.x <= WALL_BANK_MARGIN_FX && shot.vx < 0) {
        shot.x = WALL_BANK_MARGIN_FX;
        shot.vx = -shot.vx;
        shot.ricochetRemaining -= 1;
        shot.angleAng = fxAtan2(shot.vy, shot.vx) & ANGLE_MASK;
      } else if (shot.x >= PLAYFIELD_W_FX - WALL_BANK_MARGIN_FX && shot.vx > 0) {
        shot.x = PLAYFIELD_W_FX - WALL_BANK_MARGIN_FX;
        shot.vx = -shot.vx;
        shot.ricochetRemaining -= 1;
        shot.angleAng = fxAtan2(shot.vy, shot.vx) & ANGLE_MASK;
      }
    }

    if (shot.isWingman || shot.turnRateAng <= 0) continue;

    const owner = world.players[shot.pilot];
    const focusHeld = (held[shot.pilot] & INPUT_BIT.FOCUS) !== 0;
    const instantRelock = (shot.hammerFlags & HAMMER_FLAG.SEEKER_MACROSS) !== 0;
    // Non-boss-damaging shrapnel seekers (e.g. Swarm Echo rebound) never lock onto boss parts.
    const allowBoss = !shot.isShrapnel;

    let target = findEligibleSeekerByUid(world, shot.homingTargetUid, allowBoss);
    if (shot.retargetTimerTicks > 0) shot.retargetTimerTicks -= 1;
    const needRetarget =
      shot.retargetTimerTicks <= 0 ||
      (instantRelock && target === null) ||
      (focusHeld && shot.retargetTimerTicks <= 0);
    if (needRetarget) {
      shot.retargetTimerTicks = SEEKER_RETARGET_TICKS;
      if (focusHeld || target === null) {
        const rr = getSentinel(owner, SEEKER_RR_SENTINEL_ID);
        target = findSeekerTarget(world, shot.x, shot.y, owner.x, focusHeld, rr, -1, allowBoss);
        setSentinel(owner, SEEKER_RR_SENTINEL_ID, rr + 1);
        shot.homingTargetUid = target !== null ? target.uid : -1;
      }
    }

    if (target !== null) {
      const desiredAng = fxAtan2(target.y - shot.y, target.x - shot.x) & ANGLE_MASK;
      let diff = (desiredAng - shot.angleAng) & ANGLE_MASK;
      if (diff >= 512) diff -= 1024;
      const step = clampInt(diff, -shot.turnRateAng, shot.turnRateAng);
      shot.angleAng = (shot.angleAng + step) & ANGLE_MASK;
      const baseSpeed = 1792;
      const speedFx =
        (shot.hammerFlags & HAMMER_FLAG.SEEKER_PROXIMITY_FUSE) !== 0
          ? scaleBps(baseSpeed, SEEKER_PROXIMITY_SPEED_BPS)
          : baseSpeed;
      shot.vx = fxMul(fxCos(shot.angleAng), speedFx);
      shot.vy = fxMul(fxSin(shot.angleAng), speedFx);
    }
  }
}

/** Spawns a free rebound seeker missile on kill (`ham2_seeker_swarm_echo`). */
export function spawnReboundSeeker(
  world: WorldState,
  p: PlayerState,
  fromX: number,
  fromY: number,
  killedUid: number,
  damageSub: number,
): void {
  const index = allocPlayerShot(world);
  if (index === -1) return;
  const shot = world.pools.playerShots[index] as PlayerShotSlot;
  // Swarm Echo rebound seekers are shrapnel (non-boss-damaging) so never lock onto boss parts.
  const target = findSeekerTarget(world, fromX, fromY, p.x, false, 0, killedUid, false);
  const ang = target !== null ? (fxAtan2(target.y - fromY, target.x - fromX) & ANGLE_MASK) : ANGLE_UP;
  const speedFx = hasActiveHammer(p.hammers, 'wpn_seeker', 'ham2_seeker_proximity_fuse')
    ? scaleBps(1792, SEEKER_PROXIMITY_SPEED_BPS)
    : 1792;
  shot.pilot = p.pilot;
  shot.weaponId = 'wpn_seeker';
  shot.evolutionId = null;
  shot.weaponLevel = p.weaponLevel;
  shot.x = fromX;
  shot.y = fromY;
  shot.prevX = fromX;
  shot.prevY = fromY;
  shot.originX = fromX;
  shot.originY = fromY;
  shot.vx = fxMul(fxCos(ang), speedFx);
  shot.vy = fxMul(fxSin(ang), speedFx);
  shot.radiusFx = 640;
  shot.damageSub = damageSub;
  shot.pierceRemaining = 0;
  shot.maxAgeTicks = 48;
  shot.rangeFx = speedFx * 48;
  shot.hardRangeCapFx = 0;
  shot.isShrapnel = true;
  shot.homingTargetUid = target !== null ? target.uid : -1;
  shot.retargetTimerTicks = SEEKER_RETARGET_TICKS;
  shot.turnRateAng = hasActiveHammer(p.hammers, 'wpn_seeker', 'ham1_seeker_salvo')
    ? SEEKER_SALVO_TURN_ANG
    : SEEKER_BASE_TURN_ANG;
  shot.angleAng = ang;
  shot.hammerFlags = computeWeaponHammerFlags(p.hammers, 'wpn_seeker');
  shot.hitUids.push(killedUid);
}

/** Spawns a triple Swarm homing salvo for `duo_barrage_protocol` (Bombs & Swaps). */
export function spawnBarrageProtocolSalvo(world: WorldState, p: PlayerState): void {
  const weaponId = activeWeapon(p);
  const syncBps = getActiveBoonValue(p.boons, 'boon_swarm_wingman_sync');
  const dmg = scaleBps(SWARM_MISSILE_BASE_DMG_SUB, BPS_ONE + syncBps);
  const target = findSeekerTarget(world, p.x, p.y, p.x, false, 0);
  const offsets: readonly number[] = [-SWARM_MISSILE_POD_OFFSET_X_FX, 0, SWARM_MISSILE_POD_OFFSET_X_FX];
  for (let i = 0; i < offsets.length; i++) {
    const index = allocPlayerShot(world);
    if (index === -1) break;
    const shot = world.pools.playerShots[index] as PlayerShotSlot;
    const podX = p.x + offsets[i]!;
    const podY = p.y + SWARM_MISSILE_POD_OFFSET_Y_FX;
    const aim =
      target !== null
        ? fxAimVelocity(target.x - podX, target.y - podY, MICRO_MISSILE_SPEED_FX)
        : { vx: 0, vy: -MICRO_MISSILE_SPEED_FX };
    shot.pilot = p.pilot;
    shot.weaponId = weaponId;
    shot.evolutionId = null;
    shot.weaponLevel = p.weaponLevel;
    shot.x = podX;
    shot.y = podY;
    shot.prevX = podX;
    shot.prevY = podY;
    shot.originX = podX;
    shot.originY = podY;
    shot.vx = aim.vx;
    shot.vy = aim.vy;
    shot.radiusFx = MICRO_MISSILE_RADIUS_FX;
    shot.damageSub = dmg;
    shot.pierceRemaining = 0;
    shot.maxAgeTicks = MICRO_MISSILE_MAX_AGE_TICKS;
    shot.rangeFx = MICRO_MISSILE_SPEED_FX * MICRO_MISSILE_MAX_AGE_TICKS;
    shot.hardRangeCapFx = 0;
    shot.isWingman = true;
    shot.ordnanceBreaker = false;
    shot.homingTargetUid = target !== null ? target.uid : -1;
    shot.retargetTimerTicks = MICRO_MISSILE_RETARGET_TICKS;
    shot.hammerFlags = HAMMER_FLAG.SWARM_BOON_SHOT;
  }
  emitWingmanFired(world, p, 'micro_missile');
}

/* ------------------------------------------------------------------ */
/* Primary / Secondary Weapon Firing                                   */
/* ------------------------------------------------------------------ */

function computeEffectiveCooldown(
  world: WorldState,
  p: PlayerState,
  baseCooldown: number,
  weaponId: WeaponId,
  focusHeld: boolean,
): number {
  let cd = baseCooldown;

  // Cadence boosts (`boon_inferno_blazing_overdrive` during active medal/graze streak or rolling kill window & `ham2_seeker_focus_overclock`).
  let speedUpBps = 0;
  const overdriveBps = getActiveBoonValue(p.boons, 'boon_inferno_blazing_overdrive');
  const hasOverdriveStreak =
    world.economy.medalChainBps >= 2_500 ||
    world.economy.grazeMomentumBps >= 2_500 ||
    getSentinel(p, OVERDRIVE_KILL_EXPIRES_SENTINEL_ID) > world.tick;
  if (overdriveBps > 0 && hasOverdriveStreak) {
    speedUpBps += minInt(overdriveBps, 2_000);
  }
  if (focusHeld && weaponId === 'wpn_seeker' && hasActiveHammer(p.hammers, 'wpn_seeker', 'ham2_seeker_focus_overclock')) {
    speedUpBps += 2_000;
  }
  if (speedUpBps > 0) {
    // Fractional reduction: e.g. +20% cadence -> cooldown * (10_000 / 12_000) via accumulator.
    const savedBps = divTrunc(cd * speedUpBps * BPS_ONE, BPS_ONE + speedUpBps);
    let accum = getSentinel(p, CADENCE_ACCUM_SENTINEL_ID) + savedBps;
    const wholeSaved = divTrunc(accum, BPS_ONE);
    accum -= wholeSaved * BPS_ONE;
    setSentinel(p, CADENCE_ACCUM_SENTINEL_ID, accum);
    cd = maxInt(1, cd - wholeSaved);
  }

  // Exact +20% fractional Cryo chill cooldown slow across all 5 weapons (including 3t Beam).
  if (p.chillTicks > 0) {
    const extraBps = cd * (CHILL_COOLDOWN_BPS - BPS_ONE);
    p.chillCdAccumBps += extraBps;
    const wholeExtra = divTrunc(p.chillCdAccumBps, BPS_ONE);
    p.chillCdAccumBps -= wholeExtra * BPS_ONE;
    cd += wholeExtra;
  } else if (p.chillCdAccumBps !== 0) {
    p.chillCdAccumBps = 0;
  }

  return maxInt(1, cd);
}

function fireWeapon(
  world: WorldState,
  p: PlayerState,
  weaponId: WeaponId,
  evolutionId: EvolutionId | null,
  focusHeld: boolean,
  registry: ContentRegistry,
): void {
  const weaponDef = registry.weapons[weaponId];
  const tierDef = getWeaponTier(weaponDef, p.weaponLevel);
  p.fireCooldownTicks = computeEffectiveCooldown(world, p, tierDef.cooldownTicks, weaponId, focusHeld);
  const evolution: EvolutionDef | undefined = evolutionId === null ? undefined : registry.evolutions[evolutionId];
  const masteryBps = activeMasteryBps(p);

  let dmgBps = BPS_ONE + masteryBps + p.loadout.verticalDpsBonusBps;
  if (evolution !== undefined) dmgBps = scaleBps(dmgBps, evolution.singleTargetBps);
  // Permanent (Hangar) bonuses cap at +25%; in-run substep overdrive (capped +10%), Retrofits & Boons stack afterwards.
  dmgBps = minInt(dmgBps, BPS_ONE + MAX_PERM_DPS_BONUS_BPS);
  dmgBps += minInt(p.pProgress * P_SUBSTEP_DMG_BONUS_BPS, P_SUBSTEP_CAP_BPS);

  let choke = false;
  let extraPierce = 0;
  for (const retrofitId of p.retrofits) {
    const def = registry.retrofits[retrofitId];
    if (def.behavior !== undefined) {
      if (def.behavior.kind === 'rail_overpierce' && evolutionId === 'evol_beam_pierce') {
        extraPierce += def.behavior.extraPierce;
      }
      continue;
    }
    const effect = def.effect;
    if (effect.kind !== 'weapon_bonus' || effect.weaponId !== weaponId) continue;
    dmgBps += effect.bps;
    if (retrofitId === 'rf_spread_choke') choke = true;
  }

  let ordnanceBreaker = false;
  if (evolution !== undefined) {
    for (const behavior of evolution.behaviors) {
      if (behavior.kind === 'pierce') extraPierce += behavior.extraTargets;
      else if (behavior.kind === 'ordnance_breaker') ordnanceBreaker = true;
    }
  }

  // v0.4 Weapon Hammers (per active weapon slot) & Sponsor Boon direct multipliers.
  const hammerFlags = computeWeaponHammerFlags(p.hammers, weaponId);
  let hadesBonusBps = 0;

  for (const owned of p.hammers) {
    if (owned.weaponId !== weaponId) continue;
    const hdef = HAMMERS[owned.hammerId];
    // Hammers with dedicated conditional/lane bonuses apply those directly instead of flat double-dipping.
    if (
      owned.hammerId === 'ham2_spread_overpressure' ||
      owned.hammerId === 'ham2_flame_wildfire' ||
      owned.hammerId === 'ham2_beam_overpierce' ||
      owned.hammerId === 'ham2_beam_resonance' ||
      owned.hammerId === 'ham2_seeker_focus_overclock' ||
      owned.hammerId === 'ham2_rail_executioner' ||
      owned.hammerId === 'ham2_rail_tungsten_core'
    ) {
      continue;
    }
    if (hdef.singleTargetBps > BPS_ONE) {
      hadesBonusBps += hdef.singleTargetBps - BPS_ONE;
    }
  }

  // Volt Supercharge: +10%..+22% weapon damage while >= 1 shield charge active (capped <= 2_500 bps).
  if (p.shieldCharges > 0) {
    const superchargeBps = getActiveBoonValue(p.boons, 'boon_volt_supercharge');
    if (superchargeBps > 0) hadesBonusBps += minInt(superchargeBps, 2_500);
  }
  // Quickdraw Shockwave temporary damage surge after swap.
  if (getSentinel(p, QUICKDRAW_SURGE_SENTINEL_ID) > world.tick) {
    hadesBonusBps += QUICKDRAW_SURGE_BONUS_BPS;
  }

  if (hadesBonusBps > 0) {
    dmgBps = minInt(dmgBps + hadesBonusBps, MAX_HADES_WEAPON_DMG_BPS);
  }

  if ((hammerFlags & HAMMER_FLAG.FLAME_BACKDRAFT) !== 0 || (hammerFlags & HAMMER_FLAG.RAIL_RUPTURE) !== 0) {
    ordnanceBreaker = true;
  }
  if ((hammerFlags & HAMMER_FLAG.FLAME_JET_LANCE) !== 0) {
    extraPierce += 1;
  }
  if ((hammerFlags & HAMMER_FLAG.BEAM_RAILBEAM) !== 0) {
    extraPierce += 2;
  }
  if ((hammerFlags & HAMMER_FLAG.BEAM_OVERPIERCE) !== 0) {
    extraPierce += 2;
  }

  // Cobalt Hyper-Rail: 4th-shot auto Hyper-Sabot (3rd shot with `ham1_rail_twin_bore`).
  let isHyperVolley = false;
  if (weaponId === 'wpn_rail') {
    const period = (hammerFlags & HAMMER_FLAG.RAIL_TWIN_BORE) !== 0 ? 3 : 4;
    isHyperVolley = p.railShotCounter >= period - 1;
    p.railShotCounter = isHyperVolley ? 0 : p.railShotCounter + 1;
  }

  // Static Arc volley counter: tag every 6th volley with `HAMMER_FLAG.STATIC_ARC_VOLLEY` (gated by volley, not wall clock).
  let volleyHammerFlags = hammerFlags;
  if (hasActiveBoon(p.boons, 'boon_volt_static_arc')) {
    const nextCount = getSentinel(p, STATIC_ARC_COUNTER_SENTINEL_ID) + 1;
    if (nextCount >= 6) {
      setSentinel(p, STATIC_ARC_COUNTER_SENTINEL_ID, 0);
      volleyHammerFlags |= HAMMER_FLAG.STATIC_ARC_VOLLEY;
    } else {
      setSentinel(p, STATIC_ARC_COUNTER_SENTINEL_ID, nextCount);
    }
  }

  for (let emIdx = 0; emIdx < tierDef.emitters.length; emIdx++) {
    const emitter = tierDef.emitters[emIdx]!;
    spawnEmitterShots(
      world,
      p,
      weaponId,
      evolutionId,
      weaponDef.hardRangeCapFx ?? 0,
      emitter,
      emIdx,
      dmgBps,
      extraPierce,
      ordnanceBreaker,
      choke,
      focusHeld,
      volleyHammerFlags,
      isHyperVolley,
    );
  }

  // `ham2_spread_wide_sweep`: +2 flanking darts at outer fan angle.
  if (weaponId === 'wpn_spread' && (hammerFlags & HAMMER_FLAG.SPREAD_WIDE_SWEEP) !== 0) {
    const outer = tierDef.emitters[tierDef.emitters.length - 1]!;
    spawnEmitterShots(
      world,
      p,
      weaponId,
      evolutionId,
      weaponDef.hardRangeCapFx ?? 0,
      { ...outer, count: 2, spreadAng: minInt(160, outer.spreadAng + 24) },
      tierDef.emitters.length,
      dmgBps,
      extraPierce,
      ordnanceBreaker,
      choke,
      focusHeld,
      volleyHammerFlags,
      false,
    );
  }

  // `ham1_beam_refraction`: +/-12 deg (+/-34 Ang) slim flanking beams (<= 4 px) collapsing to +/-8 Ang on FOCUS.
  if (weaponId === 'wpn_beam' && (hammerFlags & HAMMER_FLAG.BEAM_REFRACTION) !== 0) {
    const coreEmitter = tierDef.emitters[0]!;
    const refrDmg = scaleBps(coreEmitter.damageSub, 2_000);
    spawnEmitterShots(
      world,
      p,
      weaponId,
      evolutionId,
      0,
      {
        damageSub: refrDmg,
        speedFx: coreEmitter.speedFx,
        count: 2,
        spreadAng: focusHeld ? 16 : 68,
        muzzleOffsetFx: 0,
        offsetXFx: 0,
        hitboxRadiusFx: 512,
        rangeFx: coreEmitter.rangeFx,
        pierce: 1,
        lingerTicks: 0,
      },
      tierDef.emitters.length,
      dmgBps,
      extraPierce,
      ordnanceBreaker,
      false,
      focusHeld,
      volleyHammerFlags,
      false,
    );
  }

  // `ham1_seeker_macross`: +2 micro-seekers per volley (damage tuned cleanly inside <= 1.35x Hammer #1 cap across Lv 1-6).
  if (weaponId === 'wpn_seeker' && (hammerFlags & HAMMER_FLAG.SEEKER_MACROSS) !== 0) {
    const seekerEm = tierDef.emitters[tierDef.emitters.length - 1]!;
    spawnEmitterShots(
      world,
      p,
      weaponId,
      evolutionId,
      0,
      {
        ...seekerEm,
        damageSub: scaleBps(seekerEm.damageSub, 2_500),
        count: 2,
        spreadAng: minInt(160, seekerEm.spreadAng + 24),
      },
      tierDef.emitters.length,
      dmgBps,
      extraPierce,
      ordnanceBreaker,
      false,
      focusHeld,
      volleyHammerFlags,
      false,
    );
  }

  const ev = pushEvent(world.events, 'player_shot_fired', world.tick, p.pilot);
  if (ev === null) return;
  ev.weapon = weaponId;
  ev.xFx = p.x;
  ev.yFx = p.y;
  ev.value = p.weaponLevel;
  if (isHyperVolley) ev.kind = 'hyper_sabot';
}

function spawnEmitterShots(
  world: WorldState,
  p: PlayerState,
  weaponId: WeaponId,
  evolutionId: EvolutionId | null,
  hardRangeCapFx: number,
  emitter: ProjectileEmitterDef,
  emitterIndex: number,
  dmgBps: number,
  extraPierce: number,
  ordnanceBreaker: boolean,
  choke: boolean,
  focusHeld: boolean,
  hammerFlags: number,
  isHyperVolley: boolean,
): void {
  let spreadAng = emitter.spreadAng;
  if (choke) spreadAng = scaleBps(spreadAng, SPREAD_CHOKE_ANG_BPS);
  if (weaponId === 'wpn_flame' && (hammerFlags & HAMMER_FLAG.FLAME_JET_LANCE) !== 0) {
    spreadAng = scaleBps(spreadAng, FLAME_JET_LANCE_SPREAD_BPS);
  }

  const isSeekerMissile = weaponId === 'wpn_seeker' && emitter.spreadAng > 0;
  const isRailCenterSabot = weaponId === 'wpn_rail' && emitterIndex === 0 && (emitter.offsetXFx ?? 0) === 0;
  const isHyperSabot = isRailCenterSabot && isHyperVolley;

  let speedFx = emitter.speedFx;
  if (isSeekerMissile && (hammerFlags & HAMMER_FLAG.SEEKER_PROXIMITY_FUSE) !== 0) {
    speedFx = scaleBps(speedFx, SEEKER_PROXIMITY_SPEED_BPS);
  }

  let effectiveDmgBps = dmgBps;
  // `ham2_spread_overpressure`: +20% inner-cone chevron lanes.
  if (weaponId === 'wpn_spread' && (hammerFlags & HAMMER_FLAG.SPREAD_OVERPRESSURE) !== 0 && emitter.spreadAng <= 24) {
    effectiveDmgBps = minInt(effectiveDmgBps + 2_000, MAX_HADES_WEAPON_DMG_BPS);
  }
  // `ham2_beam_overpierce`: +15% core beam damage.
  if (weaponId === 'wpn_beam' && (hammerFlags & HAMMER_FLAG.BEAM_OVERPIERCE) !== 0 && (emitter.offsetXFx ?? 0) === 0) {
    effectiveDmgBps = minInt(effectiveDmgBps + 1_500, MAX_HADES_WEAPON_DMG_BPS);
  }

  let baseDamageSub = emitter.damageSub;
  if (isHyperSabot) {
    const hyperMult =
      RAIL_HYPER_SABOT_DMG_BPS +
      ((hammerFlags & HAMMER_FLAG.RAIL_TUNGSTEN_CORE) !== 0 ? RAIL_TUNGSTEN_CORE_BONUS_BPS : 0);
    baseDamageSub = scaleBps(baseDamageSub, hyperMult);
  }

  const damageSub = scaleBps(baseDamageSub, effectiveDmgBps);
  const maxAgeTicks = maxInt(1, divTrunc(emitter.rangeFx, maxInt(1, speedFx)));

  let offsetXFx = emitter.offsetXFx ?? 0;
  // Cobalt Hyper-Rail: holding FOCUS tightens escort rail darts onto center axis.
  if (weaponId === 'wpn_rail' && focusHeld && offsetXFx !== 0) {
    offsetXFx = divTrunc(offsetXFx, 2);
  }
  const originX = p.x + offsetXFx;
  const originY = p.y - emitter.muzzleOffsetFx;

  let armorPenBps = 0;
  if (weaponId === 'wpn_rail') {
    armorPenBps = RAIL_ARMOR_PEN_BPS;
  } else if (isSeekerMissile && focusHeld && (hammerFlags & HAMMER_FLAG.SEEKER_BREACH) !== 0) {
    armorPenBps = SEEKER_BREACH_ARMOR_PEN_BPS;
  }

  let ricochetRemaining = 0;
  if (weaponId === 'wpn_spread' && (hammerFlags & HAMMER_FLAG.SPREAD_RICOCHET) !== 0 && emitter.spreadAng >= 44) {
    ricochetRemaining = 1;
  } else if (isRailCenterSabot && (hammerFlags & HAMMER_FLAG.RAIL_RICOCHET) !== 0) {
    ricochetRemaining = 2;
  }

  const turnRateAng = isSeekerMissile
    ? (hammerFlags & HAMMER_FLAG.SEEKER_SALVO) !== 0
      ? SEEKER_SALVO_TURN_ANG
      : SEEKER_BASE_TURN_ANG
    : 0;

  for (let i = 0; i < emitter.count; i++) {
    const index = allocPlayerShot(world);
    if (index === -1) continue;
    const shot = world.pools.playerShots[index] as PlayerShotSlot;
    const ang = (ANGLE_UP + fanOffset(spreadAng, emitter.count, i)) & ANGLE_MASK;
    const salvoStaggerY =
      isSeekerMissile && (hammerFlags & HAMMER_FLAG.SEEKER_SALVO) !== 0 && (i & 1) === 1 ? -1_024 : 0;
    shot.pilot = p.pilot;
    shot.weaponId = weaponId;
    shot.evolutionId = evolutionId;
    shot.weaponLevel = p.weaponLevel;
    shot.x = originX;
    shot.y = originY + salvoStaggerY;
    shot.prevX = shot.x;
    shot.prevY = shot.y;
    shot.originX = originX;
    shot.originY = originY;
    shot.vx = fxMul(fxCos(ang), speedFx);
    shot.vy = fxMul(fxSin(ang), speedFx);
    shot.radiusFx = emitter.hitboxRadiusFx;
    shot.damageSub = damageSub;
    shot.pierceRemaining = emitter.pierce + extraPierce + (isHyperSabot ? 1 : 0);
    shot.maxAgeTicks = maxAgeTicks;
    shot.rangeFx = emitter.rangeFx;
    shot.hardRangeCapFx = hardRangeCapFx;
    shot.ordnanceBreaker = ordnanceBreaker;
    shot.isArc = false;
    shot.turnRateAng = turnRateAng;
    shot.angleAng = ang;
    shot.armorPenBps = armorPenBps;
    shot.ricochetRemaining = ricochetRemaining;
    shot.isHyperSabot = isHyperSabot;
    shot.hammerFlags = hammerFlags;
    if (isSeekerMissile) {
      const rr = getSentinel(p, SEEKER_RR_SENTINEL_ID);
      const initialTarget = findSeekerTarget(world, shot.x, shot.y, p.x, focusHeld, rr);
      setSentinel(p, SEEKER_RR_SENTINEL_ID, rr + 1);
      shot.homingTargetUid = initialTarget !== null ? initialTarget.uid : -1;
      shot.retargetTimerTicks = 1;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Legacy Wingman Modules & v0.4 Simultaneous Swarm Boons              */
/* ------------------------------------------------------------------ */

function wingmanBehavior(p: PlayerState, registry: ContentRegistry): ModuleBehaviorDef | undefined {
  const equipped = p.loadout.wingman;
  if (equipped === null) return undefined;
  const def: ModuleDef | undefined = registry.modules[equipped.moduleId];
  if (def === undefined) return undefined;
  return def.tiers[equipped.tier === 'standard' ? 0 : equipped.tier === 'military' ? 1 : 2].behavior;
}

function effectiveWingmanKind(p: PlayerState): WingmanKind {
  if (p.loadout.wingmanKind !== 'none') return p.loadout.wingmanKind;
  if ((p.loadout.flags & LOADOUT_FLAG.POINT_DEFENSE) !== 0) return 'point_defense';
  if ((p.loadout.flags & LOADOUT_FLAG.FLANK_TURRETS) !== 0) return 'flank_turrets';
  if ((p.loadout.flags & LOADOUT_FLAG.MICRO_MISSILE) !== 0) return 'micro_missile';
  return 'none';
}

function applyWingmanCooldown(p: PlayerState, baseCooldownTicks: number, focusHeld: boolean): number {
  let cd = p.retrofits.includes('rf_wingman_sync')
    ? scaleBps(baseCooldownTicks, DRONE_SYNC_COOLDOWN_BPS)
    : baseCooldownTicks;
  const syncBps = getActiveBoonValue(p.boons, 'boon_swarm_wingman_sync');
  if (syncBps > 0) {
    cd = divTrunc(cd * BPS_ONE, BPS_ONE + syncBps);
  }
  if (p.droneFocusTicks > 0) cd = divTrunc(cd, 2);
  if (focusHeld) {
    const focusOverclockBps = getActiveBoonValue(p.boons, 'boon_swarm_focus_overclock');
    if (focusOverclockBps > BPS_ONE) {
      cd = divTrunc(cd * BPS_ONE, focusOverclockBps);
    }
  }
  return maxInt(1, cd);
}

function emitWingmanFired(world: WorldState, p: PlayerState, kind: WingmanKind): void {
  const ev = pushEvent(world.events, 'wingman_fired', world.tick, p.pilot);
  if (ev === null) return;
  ev.kind = kind;
  ev.xFx = p.x;
  ev.yFx = p.y;
}

function findInterceptTarget(world: WorldState, p: PlayerState, rangeFx: number): EnemyBulletSlot | null {
  let best: EnemyBulletSlot | null = null;
  let bestDistSq = rangeFx * rangeFx + 1;
  for (const b of world.pools.enemyBullets) {
    if (!b.active || b.ordnanceKind === 'none') continue;
    if (!fxWithinRadius(p.x, p.y, b.x, b.y, rangeFx)) continue;
    const distSq = fxDistSq(b.x - p.x, b.y - p.y);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = b;
    }
  }
  return best;
}

/** Finds nearest active non-boss enemy (never boss parts; honors shutterOpen & air/ground filter). */
function findNearestNonBossEnemy(
  world: WorldState,
  x: number,
  y: number,
  allowGround: boolean,
  maxRadiusFx = 0,
): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestDistSq = 0;
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.bossPartId !== null || !e.shutterOpen) continue;
    if (!allowGround && e.layer !== 'air') continue;
    if (maxRadiusFx > 0 && !fxWithinRadius(x, y, e.x, e.y, maxRadiusFx)) continue;
    const distSq = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
    if (best === null || distSq < bestDistSq) {
      best = e;
      bestDistSq = distSq;
    }
  }
  return best;
}

function findNonBossEnemyByUid(world: WorldState, uid: number, allowGround: boolean): EnemySlot | null {
  if (uid < 0) return null;
  for (const e of world.pools.enemies) {
    if (!e.active || e.uid !== uid || e.hpSub <= 0 || e.bossPartId !== null || !e.shutterOpen) continue;
    if (!allowGround && e.layer !== 'air') return null;
    return e;
  }
  return null;
}

function stepPointDefense(
  world: WorldState,
  p: PlayerState,
  weaponId: WeaponId,
  focusHeld: boolean,
  registry: ContentRegistry,
): void {
  if (p.droneCooldownTicks !== 0) return;
  const beh = wingmanBehavior(p, registry);
  const cooldownTicks = beh?.kind === 'point_defense' ? beh.cooldownTicks : DRONE_COOLDOWN_TICKS;
  const rangeFx = beh?.kind === 'point_defense' ? beh.rangeFx : DRONE_RANGE_FX;
  const target = findInterceptTarget(world, p, rangeFx);
  if (target === null) return;
  const index = allocPlayerShot(world);
  if (index === -1) return;
  const shot = world.pools.playerShots[index] as PlayerShotSlot;
  const aim = fxAimVelocity(target.x - p.x, target.y - p.y, DRONE_SPEED_FX);
  shot.pilot = p.pilot;
  shot.weaponId = weaponId;
  shot.evolutionId = null;
  shot.weaponLevel = p.weaponLevel;
  shot.x = p.x;
  shot.y = p.y;
  shot.prevX = p.x;
  shot.prevY = p.y;
  shot.originX = p.x;
  shot.originY = p.y;
  shot.vx = aim.vx;
  shot.vy = aim.vy;
  shot.radiusFx = DRONE_RADIUS_FX;
  shot.damageSub = DRONE_DAMAGE_SUB;
  shot.pierceRemaining = 0;
  shot.maxAgeTicks = DRONE_MAX_AGE_TICKS;
  shot.rangeFx = DRONE_SPEED_FX * DRONE_MAX_AGE_TICKS;
  shot.hardRangeCapFx = 0;
  shot.isWingman = true;
  shot.ordnanceBreaker = true;
  p.droneCooldownTicks = applyWingmanCooldown(p, cooldownTicks, focusHeld);
  emitWingmanFired(world, p, 'point_defense');
}

function droneFocusLocksFlankForward(p: PlayerState, registry: ContentRegistry): boolean {
  if (p.droneFocusTicks <= 0) return false;
  const avio = p.loadout.avionics;
  if (avio === null || avio.moduleId !== 'mod_avio_drone_focus') return false;
  const def = registry.modules[avio.moduleId];
  const tierDef = def.tiers[avio.tier === 'standard' ? 0 : avio.tier === 'military' ? 1 : 2];
  return tierDef.behavior.kind === 'drone_focus' && tierDef.behavior.locksFlankForward;
}

function stepFlankTurrets(
  world: WorldState,
  p: PlayerState,
  weaponId: WeaponId,
  firing: boolean,
  focusHeld: boolean,
  registry: ContentRegistry,
): void {
  if (p.droneCooldownTicks !== 0) return;
  const beh = wingmanBehavior(p, registry);
  const damageSub = beh?.kind === 'flank_turrets' ? beh.damageSub : 120;
  const cooldownTicks = beh?.kind === 'flank_turrets' ? beh.cooldownTicks : 12;
  const dartsPerPod = beh?.kind === 'flank_turrets' ? beh.dartsPerPod : 1;
  const tracksRadiusFx = beh?.kind === 'flank_turrets' ? beh.tracksAirborneRadiusFx : 0;

  const trackedAir =
    tracksRadiusFx > 0 ? findNearestNonBossEnemy(world, p.x, p.y, false, tracksRadiusFx) : null;
  if (!firing && trackedAir === null && findNearestNonBossEnemy(world, p.x, p.y, true) === null) return;

  const lockForward = droneFocusLocksFlankForward(p, registry);
  const pods: readonly (readonly [number, number])[] = [
    [-FLANK_POD_OFFSET_X_FX, ANGLE_UP - FLANK_POD_CANT_ANG],
    [FLANK_POD_OFFSET_X_FX, ANGLE_UP + FLANK_POD_CANT_ANG],
  ];

  let spawned = false;
  for (const [offsetX, defaultAng] of pods) {
    const podX = p.x + offsetX;
    const podY = p.y;
    const baseAng = lockForward
      ? ANGLE_UP
      : trackedAir !== null
        ? fxAtan2(trackedAir.y - podY, trackedAir.x - podX)
        : defaultAng;
    const spreadAng = dartsPerPod > 1 ? FLANK_PROTO_FAN_SPREAD_ANG : 0;
    for (let i = 0; i < dartsPerPod; i++) {
      const index = allocPlayerShot(world);
      if (index === -1) continue;
      const shot = world.pools.playerShots[index] as PlayerShotSlot;
      const ang = (baseAng + fanOffset(spreadAng, dartsPerPod, i)) & ANGLE_MASK;
      shot.pilot = p.pilot;
      shot.weaponId = weaponId;
      shot.evolutionId = null;
      shot.weaponLevel = p.weaponLevel;
      shot.x = podX;
      shot.y = podY;
      shot.prevX = podX;
      shot.prevY = podY;
      shot.originX = podX;
      shot.originY = podY;
      shot.vx = fxMul(fxCos(ang), FLANK_DART_SPEED_FX);
      shot.vy = fxMul(fxSin(ang), FLANK_DART_SPEED_FX);
      shot.radiusFx = FLANK_DART_RADIUS_FX;
      shot.damageSub = damageSub;
      shot.pierceRemaining = 0;
      shot.maxAgeTicks = FLANK_DART_MAX_AGE_TICKS;
      shot.rangeFx = FLANK_DART_SPEED_FX * FLANK_DART_MAX_AGE_TICKS;
      shot.hardRangeCapFx = 0;
      shot.isWingman = true;
      shot.ordnanceBreaker = false;
      spawned = true;
    }
  }
  if (!spawned) return;
  p.droneCooldownTicks = applyWingmanCooldown(p, cooldownTicks, focusHeld);
  emitWingmanFired(world, p, 'flank_turrets');
}

function stepMicroMissile(
  world: WorldState,
  p: PlayerState,
  weaponId: WeaponId,
  focusHeld: boolean,
  registry: ContentRegistry,
): void {
  if (p.droneCooldownTicks !== 0) return;
  const beh = wingmanBehavior(p, registry);
  const missileCount = beh?.kind === 'micro_missile' ? beh.missileCount : 2;
  const damageSub = beh?.kind === 'micro_missile' ? beh.damageSub : 600;
  const cooldownTicks = beh?.kind === 'micro_missile' ? beh.cooldownTicks : 60;
  const retargetTicks = beh?.kind === 'micro_missile' ? beh.retargetTicks : MICRO_MISSILE_RETARGET_TICKS;
  const targetsGround = beh?.kind === 'micro_missile' ? beh.targetsGround : false;

  const target = findNearestNonBossEnemy(world, p.x, p.y, targetsGround);
  if (target === null) return;

  let spawned = false;
  for (let i = 0; i < missileCount; i++) {
    const index = allocPlayerShot(world);
    if (index === -1) continue;
    const shot = world.pools.playerShots[index] as PlayerShotSlot;
    const side = (i & 1) === 0 ? -1 : 1;
    const podX = p.x + side * MICRO_MISSILE_POD_OFFSET_X_FX;
    const podY = p.y;
    const aim = fxAimVelocity(target.x - podX, target.y - podY, MICRO_MISSILE_SPEED_FX);
    shot.pilot = p.pilot;
    shot.weaponId = weaponId;
    shot.evolutionId = null;
    shot.weaponLevel = p.weaponLevel;
    shot.x = podX;
    shot.y = podY;
    shot.prevX = podX;
    shot.prevY = podY;
    shot.originX = podX;
    shot.originY = podY;
    shot.vx = aim.vx;
    shot.vy = aim.vy;
    shot.radiusFx = MICRO_MISSILE_RADIUS_FX;
    shot.damageSub = damageSub;
    shot.pierceRemaining = 0;
    shot.maxAgeTicks = MICRO_MISSILE_MAX_AGE_TICKS;
    shot.rangeFx = MICRO_MISSILE_SPEED_FX * MICRO_MISSILE_MAX_AGE_TICKS;
    shot.hardRangeCapFx = 0;
    shot.isWingman = true;
    shot.ordnanceBreaker = false;
    shot.homingTargetUid = target.uid;
    shot.retargetTimerTicks = retargetTicks;
    spawned = true;
  }
  if (!spawned) return;
  p.droneCooldownTicks = applyWingmanCooldown(p, cooldownTicks, focusHeld);
  emitWingmanFired(world, p, 'micro_missile');
}

/**
 * v0.4 Swarm Boons: Flank Turrets, Micro-Missile Pod, and Point-Defense Drone can all be
 * owned and fire simultaneously, scaling with Wingman Sync & Focus Overclock (boss-part dmg <= 10%).
 */
function stepSwarmBoons(
  world: WorldState,
  p: PlayerState,
  weaponId: WeaponId,
  firing: boolean,
  focusHeld: boolean,
): void {
  const syncBps = getActiveBoonValue(p.boons, 'boon_swarm_wingman_sync');
  const flankDmgBase = getActiveBoonValue(p.boons, 'boon_swarm_flank_turrets');
  const missileCount = getActiveBoonValue(p.boons, 'boon_swarm_micro_missile');
  const pdBaseCd = getActiveBoonValue(p.boons, 'boon_swarm_point_defense');

  // 1. Flank Turrets (±15,+8 px auto-tracking pods) using dedicated sentinel cooldown (independent from legacy wingman).
  if (flankDmgBase > 0) {
    const nextReadyTick = getSentinel(p, SWARM_FLANK_CD_SENTINEL_ID);
    if (world.tick >= nextReadyTick) {
      const target = findSeekerTarget(world, p.x, p.y, p.x, focusHeld, 0);
      if (firing || target !== null) {
        const dartDmg = scaleBps(flankDmgBase, BPS_ONE + syncBps);
        const pods: readonly (readonly [number, number])[] = [
          [-FLANK_POD_OFFSET_X_FX, ANGLE_UP - FLANK_POD_CANT_ANG],
          [FLANK_POD_OFFSET_X_FX, ANGLE_UP + FLANK_POD_CANT_ANG],
        ];
        let spawned = false;
        for (const [offsetX, defaultAng] of pods) {
          const index = allocPlayerShot(world);
          if (index === -1) continue;
          const shot = world.pools.playerShots[index] as PlayerShotSlot;
          const podX = p.x + offsetX;
          const podY = p.y + FLANK_BOON_OFFSET_Y_FX;
          const ang =
            target !== null ? (fxAtan2(target.y - podY, target.x - podX) & ANGLE_MASK) : defaultAng;
          shot.pilot = p.pilot;
          shot.weaponId = weaponId;
          shot.evolutionId = null;
          shot.weaponLevel = p.weaponLevel;
          shot.x = podX;
          shot.y = podY;
          shot.prevX = podX;
          shot.prevY = podY;
          shot.originX = podX;
          shot.originY = podY;
          shot.vx = fxMul(fxCos(ang), FLANK_DART_SPEED_FX);
          shot.vy = fxMul(fxSin(ang), FLANK_DART_SPEED_FX);
          shot.radiusFx = FLANK_DART_RADIUS_FX;
          shot.damageSub = dartDmg;
          shot.pierceRemaining = 0;
          shot.maxAgeTicks = FLANK_DART_MAX_AGE_TICKS;
          shot.rangeFx = FLANK_DART_SPEED_FX * FLANK_DART_MAX_AGE_TICKS;
          shot.hardRangeCapFx = 0;
          shot.isWingman = true;
          shot.ordnanceBreaker = false;
          shot.hammerFlags = HAMMER_FLAG.SWARM_BOON_SHOT;
          spawned = true;
        }
        if (spawned) {
          const cd = applyWingmanCooldown(p, SWARM_FLANK_BASE_CD, focusHeld);
          setSentinel(p, SWARM_FLANK_CD_SENTINEL_ID, world.tick + cd);
          emitWingmanFired(world, p, 'flank_turrets');
        }
      }
    }
  }

  // 2. Micro-Missile Pod (±22,+12 px) using independent sentinel cooldown.
  if (missileCount > 0) {
    const nextReadyTick = getSentinel(p, SWARM_MISSILE_CD_SENTINEL_ID);
    if (world.tick >= nextReadyTick) {
      const target = findSeekerTarget(world, p.x, p.y, p.x, focusHeld, 0);
      if (target !== null) {
        const dmg = scaleBps(SWARM_MISSILE_BASE_DMG_SUB, BPS_ONE + syncBps);
        let spawned = false;
        for (let i = 0; i < missileCount; i++) {
          const index = allocPlayerShot(world);
          if (index === -1) continue;
          const shot = world.pools.playerShots[index] as PlayerShotSlot;
          const side = (i & 1) === 0 ? -1 : 1;
          const podX = p.x + side * SWARM_MISSILE_POD_OFFSET_X_FX;
          const podY = p.y + SWARM_MISSILE_POD_OFFSET_Y_FX;
          const aim = fxAimVelocity(target.x - podX, target.y - podY, MICRO_MISSILE_SPEED_FX);
          shot.pilot = p.pilot;
          shot.weaponId = weaponId;
          shot.evolutionId = null;
          shot.weaponLevel = p.weaponLevel;
          shot.x = podX;
          shot.y = podY;
          shot.prevX = podX;
          shot.prevY = podY;
          shot.originX = podX;
          shot.originY = podY;
          shot.vx = aim.vx;
          shot.vy = aim.vy;
          shot.radiusFx = MICRO_MISSILE_RADIUS_FX;
          shot.damageSub = dmg;
          shot.pierceRemaining = 0;
          shot.maxAgeTicks = MICRO_MISSILE_MAX_AGE_TICKS;
          shot.rangeFx = MICRO_MISSILE_SPEED_FX * MICRO_MISSILE_MAX_AGE_TICKS;
          shot.hardRangeCapFx = 0;
          shot.isWingman = true;
          shot.ordnanceBreaker = false;
          shot.homingTargetUid = target.uid;
          shot.retargetTimerTicks = MICRO_MISSILE_RETARGET_TICKS;
          shot.hammerFlags = HAMMER_FLAG.SWARM_BOON_SHOT;
          spawned = true;
        }
        if (spawned) {
          const cd = applyWingmanCooldown(p, SWARM_MISSILE_BASE_CD, focusHeld);
          setSentinel(p, SWARM_MISSILE_CD_SENTINEL_ID, world.tick + cd);
          emitWingmanFired(world, p, 'micro_missile');
        }
      }
    }
  }

  // 3. Point-Defense Drone (0,+16 px) using independent sentinel cooldown.
  if (pdBaseCd > 0) {
    const nextReadyTick = getSentinel(p, SWARM_PD_CD_SENTINEL_ID);
    if (world.tick >= nextReadyTick) {
      const target = findInterceptTarget(world, p, DRONE_RANGE_FX);
      if (target !== null) {
        const index = allocPlayerShot(world);
        if (index !== -1) {
          const shot = world.pools.playerShots[index] as PlayerShotSlot;
          const podX = p.x;
          const podY = p.y + SWARM_PD_OFFSET_Y_FX;
          const aim = fxAimVelocity(target.x - podX, target.y - podY, DRONE_SPEED_FX);
          shot.pilot = p.pilot;
          shot.weaponId = weaponId;
          shot.evolutionId = null;
          shot.weaponLevel = p.weaponLevel;
          shot.x = podX;
          shot.y = podY;
          shot.prevX = podX;
          shot.prevY = podY;
          shot.originX = podX;
          shot.originY = podY;
          shot.vx = aim.vx;
          shot.vy = aim.vy;
          shot.radiusFx = DRONE_RADIUS_FX;
          shot.damageSub = DRONE_DAMAGE_SUB;
          shot.pierceRemaining = 0;
          shot.maxAgeTicks = DRONE_MAX_AGE_TICKS;
          shot.rangeFx = DRONE_SPEED_FX * DRONE_MAX_AGE_TICKS;
          shot.hardRangeCapFx = 0;
          shot.isWingman = true;
          shot.ordnanceBreaker = true;
          shot.hammerFlags = HAMMER_FLAG.SWARM_BOON_SHOT;
          const cd = applyWingmanCooldown(p, pdBaseCd, focusHeld);
          setSentinel(p, SWARM_PD_CD_SENTINEL_ID, world.tick + cd);
          emitWingmanFired(world, p, 'point_defense');
        }
      }
    }
  }
}

/** Re-aims active homing wingman micro-missiles every `retargetTicks` (6t). */
function stepHomingWingmanShots(world: WorldState, registry: ContentRegistry): void {
  for (const shot of world.pools.playerShots) {
    if (!shot.active || !shot.isWingman || shot.retargetTimerTicks <= 0) continue;
    shot.retargetTimerTicks -= 1;
    if (shot.retargetTimerTicks > 0) continue;
    const owner = world.players[shot.pilot];
    const isSwarmBoon = (shot.hammerFlags & HAMMER_FLAG.SWARM_BOON_SHOT) !== 0;
    const beh = wingmanBehavior(owner, registry);
    const retargetTicks = isSwarmBoon
      ? MICRO_MISSILE_RETARGET_TICKS
      : beh?.kind === 'micro_missile'
        ? beh.retargetTicks
        : MICRO_MISSILE_RETARGET_TICKS;
    const targetsGround = isSwarmBoon ? true : beh?.kind === 'micro_missile' ? beh.targetsGround : false;
    shot.retargetTimerTicks = maxInt(1, retargetTicks);

    let target: EnemySlot | null;
    if (isSwarmBoon) {
      target = findEligibleSeekerByUid(world, shot.homingTargetUid);
      if (target === null) {
        target = findSeekerTarget(world, shot.x, shot.y, owner.x, false, 0);
        shot.homingTargetUid = target !== null ? target.uid : -1;
      }
    } else {
      target = findNonBossEnemyByUid(world, shot.homingTargetUid, targetsGround);
      if (target === null) {
        target = findNearestNonBossEnemy(world, shot.x, shot.y, targetsGround);
        shot.homingTargetUid = target !== null ? target.uid : -1;
      }
    }
    if (target !== null) {
      const aim = fxAimVelocity(target.x - shot.x, target.y - shot.y, MICRO_MISSILE_SPEED_FX);
      shot.vx = aim.vx;
      shot.vy = aim.vy;
    }
  }
}

export function stepWeaponsAndWingmen(
  world: WorldState,
  held: readonly [number, number],
  registry: ContentRegistry,
): void {
  stepSeekerAndRicochetShots(world, held);
  stepHomingWingmanShots(world, registry);

  // Victory Dance Sim Contract: ceasefire during genuine boss-defeat grace.
  const inBossVictoryGrace =
    world.timeline.sectorClearInvuln && world.boss.defeated && !world.boss.timedOut;
  if (inBossVictoryGrace) return;

  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    const weaponId = activeWeapon(p);
    const firing = (held[p.pilot] & INPUT_BIT.FIRE) !== 0 || p.autofireEnabled;
    const focusHeld = (held[p.pilot] & INPUT_BIT.FOCUS) !== 0;

    // Only the weapon is locked out during a swap ramp; wingmen/Swarm keep firing/intercepting.
    if (p.swapRampTicksRemaining === 0 && firing && p.fireCooldownTicks === 0) {
      fireWeapon(world, p, weaponId, activeEvolution(p), focusHeld, registry);
    }

    const hasSwarmBoons =
      hasActiveBoon(p.boons, 'boon_swarm_flank_turrets') ||
      hasActiveBoon(p.boons, 'boon_swarm_micro_missile') ||
      hasActiveBoon(p.boons, 'boon_swarm_point_defense');
    if (hasSwarmBoons) {
      stepSwarmBoons(world, p, weaponId, firing, focusHeld);
    }

    const kind = effectiveWingmanKind(p);
    if (kind === 'point_defense') stepPointDefense(world, p, weaponId, focusHeld, registry);
    else if (kind === 'flank_turrets') stepFlankTurrets(world, p, weaponId, firing, focusHeld, registry);
    else if (kind === 'micro_missile') stepMicroMissile(world, p, weaponId, focusHeld, registry);
  }
}
