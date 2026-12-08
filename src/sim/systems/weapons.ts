/**
 * Step weapons: 5-weapon Lv 1-6 firing (Cyan Storm Fan, Shark Plasma Torch,
 * Emerald Prism Laser, Volt-Seeker Swarm, 1989 Fire Shark Flamer), 30 Weapon Hammers,
 * ZERO weapon-narrowing FOCUS (INPUT_BIT.FOCUS is purely the Precision Dodge movement
 * hold handled in movement.ts), proportional zero-dead-pip substep scaling,
 * Sponsor Boon cadence/damage hooks, exact fractional Cryo chill cooldown, victory
 * ceasefire, Seeker on-screen acquisition + Angle1024 homing with 8t launch coast,
 * terminal snap & smart boss targeting, Spread wall-bank ricochet, legacy V2 Wingman
 * modules, and all 3 simultaneous v0.4 Swarm Boons (Flank Turrets, Micro-Missile Pod,
 * Point-Defense Drone).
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
  type WeaponTierDef,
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
  SEEKER_ACQUIRE_MARGIN_FX,
  SEEKER_MIN_ACQUIRE_Y_FX,
  substepBonusBps,
} from '@sim/constants';
import {
  ANGLE_UP,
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
import { INPUT_BIT, remapFlamerSweepTick, type PlayerState, type WorldState } from '../state/world';
export { remapFlamerSweepTick };
import { isBossCoreUid } from './boss';

/** `rf_spread_choke`: legacy Cyan Chevron choke (75% spread). */
const SPREAD_CHOKE_ANG_BPS = 7_500;
/** `ham1_flame_jet_lance`: narrows Flame plumes to 50% spread. */
const FLAME_JET_LANCE_SPREAD_BPS = 5_000;
const FLAME_MIN_SPREAD_BPS = 2_500;

/** 1989 Fire Shark Flamer Hammer constants. */
const FLAMER_HYDRA_PERIOD_TICKS = 100;
const FLAMER_HYDRA_EXTRA_ANG = 28; // +10 deg wider sweep ceiling
const FLAMER_HYDRA_SPARK_SPEED_FX = 1_792;
const FLAMER_TWIN_CORE_ARMOR_PEN_BPS = 2_000; // 20% armorPenBps on e.armorBps
const FLAMER_SOLAR_CROWN_INTERVAL = 8; // Every 8th volley launches Supernova Crown

/** Volt-Seeker Swarm speeds, pod offset, steering rates, acquisition window & terminal snap. */
const SEEKER_MICRO_SPEED_FX = 1_920; // 7.5 px/t
const SEEKER_CRUISE_SPEED_FX = 1_664; // 6.5 px/t
const SEEKER_WING_POD_OFFSET_X_FX = 3_072; // +/-12 px lateral wing-pod launch
const SEEKER_BASE_TURN_ANG = 22;
const SEEKER_SALVO_BONUS_TURN_ANG = 8;
const SEEKER_TERMINAL_SNAP_AGE = 16;
const SEEKER_TERMINAL_SNAP_TURN_ANG = 12;
const SEEKER_RETARGET_TICKS = 4;
const SEEKER_BREACH_ARMOR_PEN_BPS = 2_500;
const SEEKER_PROXIMITY_SPEED_BPS = 12_500;
/** `ham2_seeker_focus_overclock` "Volley Overclock": passive +16% fire cadence (cd=8 -> ~6.9t via accumulator). */
const SEEKER_VOLLEY_OVERCLOCK_BPS = 1_600;
/** `ham1_beam_refraction`: fixed +/-7 deg (40 Ang total fan) slim flanking prism beams, always active. */
const BEAM_REFRACTION_SPREAD_ANG = 40;
/** `ham2_spread_wide_sweep`: each flanking dart is capped at 10% of the tier volley (+20% emitted DPS max). */
const SPREAD_WIDE_SWEEP_DART_BPS = 1_000;
/** Freshly launched primary missiles coast straight along their wing-pod fan angle before homing engages (8t / ~60 px Macross arc). */
const SEEKER_LAUNCH_COAST_TICKS = 8;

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
  return e.bossPartId !== null && isBossCoreUid(world.boss, e.uid) && e.coreArmoredAtTickStart;
}

function isEligibleSeekerTarget(world: WorldState, e: EnemySlot, allowBoss: boolean): boolean {
  if (!e.active || e.hpSub <= 0) return false;
  // On-screen acquisition only: never spawn-camp foes still above the top edge or hugging the playfield border.
  if (
    e.y < SEEKER_MIN_ACQUIRE_Y_FX ||
    e.x < SEEKER_ACQUIRE_MARGIN_FX ||
    e.x > PLAYFIELD_W_FX - SEEKER_ACQUIRE_MARGIN_FX ||
    e.y > PLAYFIELD_H_FX - SEEKER_ACQUIRE_MARGIN_FX
  ) {
    return false;
  }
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
 *  - Round-robins deterministically across on-screen eligible foes (zero FOCUS nose-axis override).
 */
function findSeekerTarget(
  world: WorldState,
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

/**
 * Deterministic Angle1024 angular steering for `wpn_seeker` + wall-bank reflection for `ham1_spread_ricochet`.
 * Freshly launched primary missiles (`isShrapnel === false`, `ageTicks < SEEKER_LAUNCH_COAST_TICKS`) fly straight
 * along their wing-pod fan angle; retargeting and steering only engage once the coast has elapsed.
 * Rebound shrapnel seekers (`isShrapnel`) home immediately.
 */
function stepSeekerAndRicochetShots(world: WorldState): void {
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
    if (shot.retargetTimerTicks > 0) shot.retargetTimerTicks -= 1;
    // Launch coast: arc outward along the wing-pod fan angle for 8t before homing may retarget or steer
    // (the spawn-time retarget timer counts the coast down so acquisition engages right as it ends).
    if (!shot.isShrapnel && shot.ageTicks < SEEKER_LAUNCH_COAST_TICKS) continue;

    const owner = world.players[shot.pilot];
    const instantRelock = (shot.hammerFlags & HAMMER_FLAG.SEEKER_MACROSS) !== 0;
    // Non-boss-damaging shrapnel seekers (e.g. Swarm Echo rebound) never lock onto boss parts.
    const allowBoss = !shot.isShrapnel;

    let target = findEligibleSeekerByUid(world, shot.homingTargetUid, allowBoss);
    const needRetarget = shot.retargetTimerTicks <= 0 || (instantRelock && target === null);
    if (needRetarget) {
      shot.retargetTimerTicks = SEEKER_RETARGET_TICKS;
      if (target === null) {
        const rr = getSentinel(owner, SEEKER_RR_SENTINEL_ID);
        target = findSeekerTarget(world, rr, -1, allowBoss);
        setSentinel(owner, SEEKER_RR_SENTINEL_ID, rr + 1);
        shot.homingTargetUid = target !== null ? target.uid : -1;
      }
    }

    if (target !== null) {
      const desiredAng = fxAtan2(target.y - shot.y, target.x - shot.x) & ANGLE_MASK;
      let diff = (desiredAng - shot.angleAng) & ANGLE_MASK;
      if (diff >= 512) diff -= 1024;
      const salvoBonus = (shot.hammerFlags & HAMMER_FLAG.SEEKER_SALVO) !== 0 ? SEEKER_SALVO_BONUS_TURN_ANG : 0;
      const terminalSnap = shot.ageTicks >= SEEKER_TERMINAL_SNAP_AGE ? SEEKER_TERMINAL_SNAP_TURN_ANG : 0;
      const effectiveTurnRate = SEEKER_BASE_TURN_ANG + salvoBonus + terminalSnap;
      const step = clampInt(diff, -effectiveTurnRate, effectiveTurnRate);
      shot.angleAng = (shot.angleAng + step) & ANGLE_MASK;
      const baseSpeed = shot.shotClass === 3 ? SEEKER_CRUISE_SPEED_FX : SEEKER_MICRO_SPEED_FX;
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
  const target = findSeekerTarget(world, 0, killedUid, false);
  const ang = target !== null ? (fxAtan2(target.y - fromY, target.x - fromX) & ANGLE_MASK) : ANGLE_UP;
  const speedFx = hasActiveHammer(p.hammers, 'wpn_seeker', 'ham2_seeker_proximity_fuse')
    ? scaleBps(SEEKER_MICRO_SPEED_FX, SEEKER_PROXIMITY_SPEED_BPS)
    : SEEKER_MICRO_SPEED_FX;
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
  shot.turnRateAng =
    SEEKER_BASE_TURN_ANG +
    (hasActiveHammer(p.hammers, 'wpn_seeker', 'ham1_seeker_salvo') ? SEEKER_SALVO_BONUS_TURN_ANG : 0);
  shot.angleAng = ang;
  shot.shotClass = 0;
  shot.tendrilIdx = -1;
  shot.hammerFlags = computeWeaponHammerFlags(p.hammers, 'wpn_seeker');
  shot.hitUids.push(killedUid);
}

/**
 * Spawns a triple Swarm homing salvo for `duo_barrage_protocol` (Bombs & Swaps). A bomb detonated inside
 * the boss bomb-damage cooldown passes `allowBossDamage = false`: its salvo still launches and seeks, but as
 * non-boss shrapnel it can only lock onto and damage regular adds (0 boss-part damage, like the parent bomb).
 */
export function spawnBarrageProtocolSalvo(world: WorldState, p: PlayerState, allowBossDamage = true): void {
  const weaponId = activeWeapon(p);
  const syncBps = getActiveBoonValue(p.boons, 'boon_swarm_wingman_sync');
  const dmg = scaleBps(SWARM_MISSILE_BASE_DMG_SUB, BPS_ONE + syncBps);
  const target = findSeekerTarget(world, 0, -1, allowBossDamage);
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
    // Cooldown-guarded salvos are shrapnel: they keep the Swarm Boon shot identity but never damage boss parts.
    shot.isShrapnel = !allowBossDamage;
    shot.homingTargetUid = target !== null ? target.uid : -1;
    shot.retargetTimerTicks = MICRO_MISSILE_RETARGET_TICKS;
    shot.hammerFlags = HAMMER_FLAG.SWARM_BOON_SHOT;
  }
  emitWingmanFired(world, p, 'micro_missile');
}

/* ------------------------------------------------------------------ */
/* Primary / Secondary Weapon Firing                                   */
/* ------------------------------------------------------------------ */

function computeEffectiveCooldown(world: WorldState, p: PlayerState, baseCooldown: number, weaponId: WeaponId): number {
  let cd = baseCooldown;

  // Cadence boosts (`boon_inferno_blazing_overdrive` during active medal/graze streak or rolling kill window
  // & passive `ham2_seeker_focus_overclock` "Volley Overclock" +16% on wpn_seeker, zero FOCUS check).
  let speedUpBps = 0;
  const overdriveBps = getActiveBoonValue(p.boons, 'boon_inferno_blazing_overdrive');
  const hasOverdriveStreak =
    world.economy.medalChainBps >= 2_500 ||
    world.economy.grazeMomentumBps >= 2_500 ||
    getSentinel(p, OVERDRIVE_KILL_EXPIRES_SENTINEL_ID) > world.tick;
  if (overdriveBps > 0 && hasOverdriveStreak) {
    speedUpBps += minInt(overdriveBps, 2_000);
  }
  if (weaponId === 'wpn_seeker' && hasActiveHammer(p.hammers, 'wpn_seeker', 'ham2_seeker_focus_overclock')) {
    speedUpBps += SEEKER_VOLLEY_OVERCLOCK_BPS;
  }
  if (speedUpBps > 0) {
    // Fractional reduction: e.g. +16% cadence -> cooldown * (10_000 / 11_600) via accumulator.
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
  registry: ContentRegistry,
): void {
  const weaponDef = registry.weapons[weaponId];
  const tierDef = getWeaponTier(weaponDef, p.weaponLevel);
  p.fireCooldownTicks = computeEffectiveCooldown(world, p, tierDef.cooldownTicks, weaponId);
  const evolution: EvolutionDef | undefined = evolutionId === null ? undefined : registry.evolutions[evolutionId];
  const masteryBps = activeMasteryBps(p);

  let dmgBps = BPS_ONE + masteryBps + p.loadout.verticalDpsBonusBps;
  if (evolution !== undefined) dmgBps = scaleBps(dmgBps, evolution.singleTargetBps);
  // Permanent (Hangar) bonuses cap at +25%; proportional zero-dead-pip substep (capped +10%), Retrofits & Boons stack afterwards.
  dmgBps = minInt(dmgBps, BPS_ONE + MAX_PERM_DPS_BONUS_BPS);
  dmgBps += substepBonusBps(p.pProgress, p.weaponLevel, world.rules.maxWeaponLevel);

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

  // v0.4/v0.5 Weapon Hammers (per active weapon slot) & Sponsor Boon direct multipliers.
  const hammerFlags = computeWeaponHammerFlags(p.hammers, weaponId);
  let hadesBonusBps = 0;

  for (const owned of p.hammers) {
    if (owned.weaponId !== weaponId) continue;
    const hdef = HAMMERS[owned.hammerId];
    // Hammers with dedicated conditional/lane/core bonuses apply those directly instead of flat double-dipping.
    if (
      owned.hammerId === 'ham2_spread_overpressure' ||
      owned.hammerId === 'ham2_flame_wildfire' ||
      owned.hammerId === 'ham2_beam_overpierce' ||
      owned.hammerId === 'ham2_beam_resonance' ||
      owned.hammerId === 'ham2_seeker_focus_overclock' ||
      owned.hammerId === 'ham1_flamer_crown_nova' ||
      owned.hammerId === 'ham1_flamer_twin_core' ||
      owned.hammerId === 'ham2_flamer_dragon_focus'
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

  if ((hammerFlags & HAMMER_FLAG.FLAME_BACKDRAFT) !== 0) {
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

  // 1989 Fire Shark Flamer: phase-continuous sweep remap across period changes (Lv 3 120 -> Lv 4 150, Hammer 150 <-> 100)
  // & 8th-volley Supernova Crown counter.
  if (weaponId === 'wpn_flamer' && tierDef.sweepPeriodTicks !== undefined) {
    const nextPeriod =
      (hammerFlags & HAMMER_FLAG.FLAMER_HYDRA_SWEEP) !== 0
        ? FLAMER_HYDRA_PERIOD_TICKS
        : tierDef.sweepPeriodTicks;
    if (p.flamerSweepPeriod > 0 && p.flamerSweepPeriod !== nextPeriod) {
      p.flamerTick = remapFlamerSweepTick(p.flamerTick, p.flamerSweepPeriod, nextPeriod);
    }
    p.flamerSweepPeriod = nextPeriod;
  }
  const flamerTickForVolley = p.flamerTick;
  let isSuperCrownVolley = false;
  if (weaponId === 'wpn_flamer') {
    p.flamerVolleyCounter += 1;
    isSuperCrownVolley =
      (hammerFlags & HAMMER_FLAG.FLAMER_SOLAR_CROWN) !== 0 &&
      p.flamerVolleyCounter % FLAMER_SOLAR_CROWN_INTERVAL === 0;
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

  const tierHardRangeCapFx = tierDef.hardRangeCapFx ?? weaponDef.hardRangeCapFx ?? 0;

  for (let emIdx = 0; emIdx < tierDef.emitters.length; emIdx++) {
    const emitter = tierDef.emitters[emIdx]!;
    spawnEmitterShots(
      world,
      p,
      weaponId,
      evolutionId,
      tierDef,
      tierHardRangeCapFx,
      emitter,
      dmgBps,
      extraPierce,
      ordnanceBreaker,
      choke,
      volleyHammerFlags,
      flamerTickForVolley,
      isSuperCrownVolley,
    );
  }

  if (weaponId === 'wpn_flamer') {
    // `ham1_flamer_hydra_sweep`: shed periodic non-boss flanking ember micro-darts (0 boss dmg).
    if ((hammerFlags & HAMMER_FLAG.FLAMER_HYDRA_SWEEP) !== 0 && p.flamerVolleyCounter % 3 === 0) {
      spawnFlamerHydraSparks(world, p, tierDef, flamerTickForVolley, dmgBps, volleyHammerFlags);
    }
    p.flamerTick += tierDef.cooldownTicks;
  }

  // `ham2_spread_wide_sweep`: +2 flanking darts at the outer fan angle, each capped at 10% of the tier volley
  // (<= +20% emitted DPS, strictly inside the <= 1.35x Hammer cap across Lv 1-6).
  if (weaponId === 'wpn_spread' && (hammerFlags & HAMMER_FLAG.SPREAD_WIDE_SWEEP) !== 0) {
    const outer = tierDef.emitters[tierDef.emitters.length - 1]!;
    let tierTotalDmgSub = 0;
    for (const em of tierDef.emitters) tierTotalDmgSub += em.damageSub * em.count;
    spawnEmitterShots(
      world,
      p,
      weaponId,
      evolutionId,
      tierDef,
      tierHardRangeCapFx,
      {
        ...outer,
        damageSub: minInt(outer.damageSub, scaleBps(tierTotalDmgSub, SPREAD_WIDE_SWEEP_DART_BPS)),
        count: 2,
        spreadAng: minInt(280, outer.spreadAng + 24),
      },
      dmgBps,
      extraPierce,
      ordnanceBreaker,
      choke,
      volleyHammerFlags,
      flamerTickForVolley,
      false,
    );
  }

  // `ham1_beam_refraction`: fixed +/-7 deg slim flanking prism beams, always active (<= 1.35x across Lv 1-6).
  if (weaponId === 'wpn_beam' && (hammerFlags & HAMMER_FLAG.BEAM_REFRACTION) !== 0) {
    const coreEmitter = tierDef.emitters[0]!;
    let tierTotalDmgSub = 0;
    for (const em of tierDef.emitters) tierTotalDmgSub += em.damageSub * em.count;
    const refrDmg = scaleBps(tierTotalDmgSub, 1_000);
    spawnEmitterShots(
      world,
      p,
      weaponId,
      evolutionId,
      tierDef,
      0,
      {
        damageSub: refrDmg,
        speedFx: coreEmitter.speedFx,
        count: 2,
        spreadAng: BEAM_REFRACTION_SPREAD_ANG,
        muzzleOffsetFx: 0,
        offsetXFx: 0,
        hitboxRadiusFx: 512,
        rangeFx: coreEmitter.rangeFx,
        pierce: 1,
        lingerTicks: 0,
        shotClass: 3,
      },
      dmgBps,
      extraPierce,
      ordnanceBreaker,
      false,
      volleyHammerFlags,
      flamerTickForVolley,
      false,
    );
  }

  // `ham1_seeker_macross`: +2 micro-seekers per volley (tuned cleanly inside <= 1.35x Hammer #1 cap across Lv 1-6).
  if (weaponId === 'wpn_seeker' && (hammerFlags & HAMMER_FLAG.SEEKER_MACROSS) !== 0) {
    const seekerEm = tierDef.emitters[tierDef.emitters.length - 1]!;
    spawnEmitterShots(
      world,
      p,
      weaponId,
      evolutionId,
      tierDef,
      0,
      {
        ...seekerEm,
        damageSub: scaleBps(seekerEm.damageSub, 2_000),
        speedFx: SEEKER_MICRO_SPEED_FX,
        count: 2,
        spreadAng: minInt(456, seekerEm.spreadAng + 24),
        shotClass: 0,
      },
      dmgBps,
      extraPierce,
      ordnanceBreaker,
      false,
      volleyHammerFlags,
      flamerTickForVolley,
      false,
    );
  }

  const ev = pushEvent(world.events, 'player_shot_fired', world.tick, p.pilot);
  if (ev === null) return;
  ev.weapon = weaponId;
  ev.xFx = p.x;
  ev.yFx = p.y;
  ev.value = p.weaponLevel;
  if (isSuperCrownVolley) ev.kind = 'super_crown';
}

function computeFlamerSweepOffsetAng(
  tierDef: WeaponTierDef,
  emitter: ProjectileEmitterDef,
  flamerTick: number,
  hammerFlags: number,
): number {
  const basePeriod = tierDef.sweepPeriodTicks ?? 150;
  const period = (hammerFlags & HAMMER_FLAG.FLAMER_HYDRA_SWEEP) !== 0 ? FLAMER_HYDRA_PERIOD_TICKS : basePeriod;
  const half = period >> 1;
  const phaseOffset = (emitter.sweepPhaseTicks ?? 0) > 0 ? half : 0;
  const cyc = (flamerTick + phaseOffset) % period;
  const tri = cyc < half ? cyc : period - cyc;
  const a0 = emitter.sweepStartAng ?? 22;
  let a1 = emitter.sweepEndAng ?? 171;
  if ((hammerFlags & HAMMER_FLAG.FLAMER_HYDRA_SWEEP) !== 0) {
    a1 += FLAMER_HYDRA_EXTRA_ANG;
  }
  return a0 + divTrunc(tri * (a1 - a0), maxInt(1, half));
}

/** Spawns 2 trailing non-boss ember micro-darts along flanking angles for `ham1_flamer_hydra_sweep`. */
function spawnFlamerHydraSparks(
  world: WorldState,
  p: PlayerState,
  tierDef: WeaponTierDef,
  flamerTick: number,
  dmgBps: number,
  hammerFlags: number,
): void {
  const coreEm = tierDef.emitters[0]!;
  const sideEm = tierDef.emitters.find((em) => (em.sweepSide ?? 0) !== 0);
  const offAng =
    sideEm !== undefined ? computeFlamerSweepOffsetAng(tierDef, sideEm, flamerTick, hammerFlags) : 120;
  const sparkDmg = scaleBps(scaleBps(coreEm.damageSub, 3_500), dmgBps);
  for (const side of [-1, 1] as const) {
    const idx = allocPlayerShot(world);
    if (idx === -1) break;
    const shot = world.pools.playerShots[idx] as PlayerShotSlot;
    const ang = (ANGLE_UP + side * offAng) & ANGLE_MASK;
    const ox = p.x + side * 2_048;
    const oy = p.y;
    shot.pilot = p.pilot;
    shot.weaponId = 'wpn_flamer';
    shot.evolutionId = null;
    shot.weaponLevel = p.weaponLevel;
    shot.x = ox;
    shot.y = oy;
    shot.prevX = ox;
    shot.prevY = oy;
    shot.originX = ox;
    shot.originY = oy;
    shot.vx = fxMul(fxCos(ang), FLAMER_HYDRA_SPARK_SPEED_FX);
    shot.vy = fxMul(fxSin(ang), FLAMER_HYDRA_SPARK_SPEED_FX);
    shot.radiusFx = 512;
    shot.damageSub = sparkDmg;
    shot.pierceRemaining = 0;
    shot.maxAgeTicks = 24;
    shot.rangeFx = FLAMER_HYDRA_SPARK_SPEED_FX * 24;
    shot.hardRangeCapFx = 0;
    shot.isShrapnel = true;
    shot.angleAng = ang;
    shot.shotClass = 2;
    shot.tendrilIdx = -1;
    shot.hammerFlags = hammerFlags;
  }
}

function spawnEmitterShots(
  world: WorldState,
  p: PlayerState,
  weaponId: WeaponId,
  evolutionId: EvolutionId | null,
  tierDef: WeaponTierDef,
  hardRangeCapFx: number,
  emitter: ProjectileEmitterDef,
  dmgBps: number,
  extraPierce: number,
  ordnanceBreaker: boolean,
  choke: boolean,
  hammerFlags: number,
  flamerTick: number,
  isSuperCrownVolley: boolean,
): void {
  let spreadAng = emitter.spreadAng;
  const offsetXFx = emitter.offsetXFx ?? 0;

  if (weaponId === 'wpn_spread') {
    if (choke) spreadAng = scaleBps(spreadAng, SPREAD_CHOKE_ANG_BPS);
  } else if (weaponId === 'wpn_flame') {
    let flameSpreadBps = BPS_ONE;
    if ((hammerFlags & HAMMER_FLAG.FLAME_JET_LANCE) !== 0) {
      flameSpreadBps = scaleBps(flameSpreadBps, FLAME_JET_LANCE_SPREAD_BPS);
    }
    if (flameSpreadBps < BPS_ONE) {
      spreadAng = scaleBps(spreadAng, maxInt(FLAME_MIN_SPREAD_BPS, flameSpreadBps));
    }
  }

  const isSeekerMissile = weaponId === 'wpn_seeker';
  const isFlamer = weaponId === 'wpn_flamer';
  const flamerSide = emitter.sweepSide ?? 0;
  const isFlamerCore = isFlamer && (emitter.shotClass === 1 || flamerSide === 0);
  const isSuperCrown = isFlamerCore && isSuperCrownVolley;

  let speedFx = emitter.speedFx;
  if (isSeekerMissile && (hammerFlags & HAMMER_FLAG.SEEKER_PROXIMITY_FUSE) !== 0) {
    speedFx = scaleBps(speedFx, SEEKER_PROXIMITY_SPEED_BPS);
  }

  let effectiveDmgBps = dmgBps;
  let laneExtraPierce = 0;

  // `ham2_spread_overpressure`: +20% damage & +1 non-boss pierce on inner-cone lanes.
  if (
    weaponId === 'wpn_spread' &&
    (hammerFlags & HAMMER_FLAG.SPREAD_OVERPRESSURE) !== 0 &&
    (emitter.shotClass === 1 || emitter.spreadAng <= 40)
  ) {
    effectiveDmgBps = minInt(effectiveDmgBps + 2_000, MAX_HADES_WEAPON_DMG_BPS);
    laneExtraPierce += 1;
  }
  // `ham2_beam_overpierce`: +15% core beam damage (`shotClass === 1`, including Lv 2 twin cores).
  if (weaponId === 'wpn_beam' && (hammerFlags & HAMMER_FLAG.BEAM_OVERPIERCE) !== 0 && emitter.shotClass === 1) {
    effectiveDmgBps = minInt(effectiveDmgBps + 1_500, MAX_HADES_WEAPON_DMG_BPS);
  }
  // 1989 Fire Shark Flamer core Hammers (Crown Nova +10%, Twin Core +18% & +1 pierce).
  // `ham2_flamer_dragon_focus` close-range bonus is applied on impact in combat.ts.
  if (isFlamerCore) {
    let flamerCoreBonusBps = 0;
    if ((hammerFlags & HAMMER_FLAG.FLAMER_CROWN_NOVA) !== 0) flamerCoreBonusBps += 1_000;
    if ((hammerFlags & HAMMER_FLAG.FLAMER_TWIN_CORE) !== 0) {
      flamerCoreBonusBps += 1_800;
      laneExtraPierce += 1;
    }
    if (flamerCoreBonusBps > 0) {
      effectiveDmgBps = minInt(effectiveDmgBps + flamerCoreBonusBps, MAX_HADES_WEAPON_DMG_BPS);
    }
  }

  const damageSub = scaleBps(emitter.damageSub, effectiveDmgBps);
  const maxAgeTicks = maxInt(1, divTrunc(emitter.rangeFx, maxInt(1, speedFx)));

  const defaultOriginX = p.x + offsetXFx;
  const originY = p.y - emitter.muzzleOffsetFx;

  let armorPenBps = 0;
  if (isFlamerCore && (hammerFlags & HAMMER_FLAG.FLAMER_TWIN_CORE) !== 0) {
    armorPenBps = FLAMER_TWIN_CORE_ARMOR_PEN_BPS;
  } else if (
    isSeekerMissile &&
    (hammerFlags & HAMMER_FLAG.SEEKER_BREACH) !== 0 &&
    // `ham1_seeker_breach`: Heavy Cruise Seekers, or every seeker at Lv 1-2 where no C3 exists.
    ((emitter.shotClass ?? 0) === 3 || !tierDef.emitters.some((em) => em.shotClass === 3))
  ) {
    armorPenBps = SEEKER_BREACH_ARMOR_PEN_BPS;
  }

  let ricochetRemaining = 0;
  if (weaponId === 'wpn_spread' && (hammerFlags & HAMMER_FLAG.SPREAD_RICOCHET) !== 0 && emitter.spreadAng >= 44) {
    ricochetRemaining = 1;
  }

  const turnRateAng = isSeekerMissile
    ? SEEKER_BASE_TURN_ANG + ((hammerFlags & HAMMER_FLAG.SEEKER_SALVO) !== 0 ? SEEKER_SALVO_BONUS_TURN_ANG : 0)
    : 0;

  const halfCount = emitter.count >> 1;
  const radiusFx = isSuperCrown ? emitter.hitboxRadiusFx + 512 : emitter.hitboxRadiusFx;

  for (let i = 0; i < emitter.count; i++) {
    const index = allocPlayerShot(world);
    if (index === -1) continue;
    const shot = world.pools.playerShots[index] as PlayerShotSlot;
    let ang: number;
    if (isFlamer) {
      if (flamerSide === 0) {
        ang = ANGLE_UP;
      } else {
        const offAng = computeFlamerSweepOffsetAng(tierDef, emitter, flamerTick, hammerFlags);
        ang = (ANGLE_UP + flamerSide * offAng) & ANGLE_MASK;
      }
    } else {
      ang = (ANGLE_UP + fanOffset(spreadAng, emitter.count, i)) & ANGLE_MASK;
    }

    const launchX =
      isSeekerMissile && emitter.count >= 2
        ? p.x + (i < halfCount ? -SEEKER_WING_POD_OFFSET_X_FX : SEEKER_WING_POD_OFFSET_X_FX)
        : defaultOriginX;
    const salvoStaggerY =
      isSeekerMissile && (hammerFlags & HAMMER_FLAG.SEEKER_SALVO) !== 0 && (i & 1) === 1 ? -1_024 : 0;

    shot.pilot = p.pilot;
    shot.weaponId = weaponId;
    shot.evolutionId = evolutionId;
    shot.weaponLevel = p.weaponLevel;
    shot.x = launchX;
    shot.y = originY + salvoStaggerY;
    shot.prevX = shot.x;
    shot.prevY = shot.y;
    shot.originX = launchX;
    shot.originY = originY;
    shot.vx = fxMul(fxCos(ang), speedFx);
    shot.vy = fxMul(fxSin(ang), speedFx);
    shot.radiusFx = radiusFx;
    shot.damageSub = damageSub;
    shot.pierceRemaining = emitter.pierce + extraPierce + laneExtraPierce + (isSuperCrown ? 1 : 0);
    shot.maxAgeTicks = maxAgeTicks;
    shot.rangeFx = emitter.rangeFx;
    shot.hardRangeCapFx = hardRangeCapFx;
    shot.ordnanceBreaker = ordnanceBreaker;
    shot.isArc = false;
    shot.turnRateAng = turnRateAng;
    shot.angleAng = ang;
    shot.armorPenBps = armorPenBps;
    shot.ricochetRemaining = ricochetRemaining;
    shot.isSuperCrown = isSuperCrown;
    shot.shotClass = emitter.shotClass ?? 0;
    shot.tendrilIdx = emitter.tendrilIdx ?? -1;
    shot.hammerFlags = hammerFlags;
    if (isSeekerMissile) {
      // Launch coast: no target yet; homing acquires once `ageTicks >= SEEKER_LAUNCH_COAST_TICKS`.
      shot.homingTargetUid = -1;
      shot.retargetTimerTicks = SEEKER_LAUNCH_COAST_TICKS;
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

function applyWingmanCooldown(p: PlayerState, baseCooldownTicks: number, firing: boolean): number {
  let cd = p.retrofits.includes('rf_wingman_sync')
    ? scaleBps(baseCooldownTicks, DRONE_SYNC_COOLDOWN_BPS)
    : baseCooldownTicks;
  const syncBps = getActiveBoonValue(p.boons, 'boon_swarm_wingman_sync');
  if (syncBps > 0) {
    cd = divTrunc(cd * BPS_ONE, BPS_ONE + syncBps);
  }
  if (p.droneFocusTicks > 0) cd = divTrunc(cd, 2);
  // `boon_swarm_focus_overclock` "Swarm Overclock": cadence multiplier only while the pilot is actively firing.
  if (firing) {
    const swarmOverclockBps = getActiveBoonValue(p.boons, 'boon_swarm_focus_overclock');
    if (swarmOverclockBps > BPS_ONE) {
      cd = divTrunc(cd * BPS_ONE, swarmOverclockBps);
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
  firing: boolean,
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
  p.droneCooldownTicks = applyWingmanCooldown(p, cooldownTicks, firing);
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
  p.droneCooldownTicks = applyWingmanCooldown(p, cooldownTicks, firing);
  emitWingmanFired(world, p, 'flank_turrets');
}

function stepMicroMissile(
  world: WorldState,
  p: PlayerState,
  weaponId: WeaponId,
  firing: boolean,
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
  p.droneCooldownTicks = applyWingmanCooldown(p, cooldownTicks, firing);
  emitWingmanFired(world, p, 'micro_missile');
}

/**
 * v0.4 Swarm Boons: Flank Turrets, Micro-Missile Pod, and Point-Defense Drone can all be
 * owned and fire simultaneously, scaling with Wingman Sync & the firing-gated Swarm Overclock (boss-part dmg <= 10%).
 */
function stepSwarmBoons(world: WorldState, p: PlayerState, weaponId: WeaponId, firing: boolean): void {
  const syncBps = getActiveBoonValue(p.boons, 'boon_swarm_wingman_sync');
  const flankDmgBase = getActiveBoonValue(p.boons, 'boon_swarm_flank_turrets');
  const missileCount = getActiveBoonValue(p.boons, 'boon_swarm_micro_missile');
  const pdBaseCd = getActiveBoonValue(p.boons, 'boon_swarm_point_defense');

  // 1. Flank Turrets (±15,+8 px auto-tracking pods) using dedicated sentinel cooldown (independent from legacy wingman).
  if (flankDmgBase > 0) {
    const nextReadyTick = getSentinel(p, SWARM_FLANK_CD_SENTINEL_ID);
    if (world.tick >= nextReadyTick) {
      const target = findSeekerTarget(world, 0);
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
          const cd = applyWingmanCooldown(p, SWARM_FLANK_BASE_CD, firing);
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
      const target = findSeekerTarget(world, 0);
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
          const cd = applyWingmanCooldown(p, SWARM_MISSILE_BASE_CD, firing);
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
          const cd = applyWingmanCooldown(p, pdBaseCd, firing);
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
      // Non-boss-damaging salvos (e.g. a cooldown-guarded Barrage Protocol salvo) never lock onto boss parts.
      const allowBoss = !shot.isShrapnel;
      target = findEligibleSeekerByUid(world, shot.homingTargetUid, allowBoss);
      if (target === null) {
        target = findSeekerTarget(world, 0, -1, allowBoss);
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
  stepSeekerAndRicochetShots(world);
  stepHomingWingmanShots(world, registry);

  // Victory Dance Sim Contract & Runway Takeoff Intro: ceasefire during grace / rollout.
  const inBossVictoryGrace =
    world.timeline.sectorClearInvuln &&
    !world.boss.timedOut &&
    (world.boss.defeated || world.boss.bossId === null);
  if (inBossVictoryGrace || world.timeline.takeoffTicksRemaining > 0) return;

  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    const weaponId = activeWeapon(p);
    const firing = (held[p.pilot] & INPUT_BIT.FIRE) !== 0 || p.autofireEnabled;

    // Only the weapon is locked out during a swap ramp; wingmen/Swarm keep firing/intercepting.
    if (p.swapRampTicksRemaining === 0 && firing && p.fireCooldownTicks === 0) {
      fireWeapon(world, p, weaponId, activeEvolution(p), registry);
    }

    const hasSwarmBoons =
      hasActiveBoon(p.boons, 'boon_swarm_flank_turrets') ||
      hasActiveBoon(p.boons, 'boon_swarm_micro_missile') ||
      hasActiveBoon(p.boons, 'boon_swarm_point_defense');
    if (hasSwarmBoons) {
      stepSwarmBoons(world, p, weaponId, firing);
    }

    const kind = effectiveWingmanKind(p);
    if (kind === 'point_defense') stepPointDefense(world, p, weaponId, firing, registry);
    else if (kind === 'flank_turrets') stepFlankTurrets(world, p, weaponId, firing, registry);
    else if (kind === 'micro_missile') stepMicroMissile(world, p, weaponId, firing, registry);
  }
}
