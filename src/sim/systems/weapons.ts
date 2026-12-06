/**
 * Step weapons: player firing (tier emitters with per-slot mastery / evolution / retrofit
 * damage multipliers and DPS-neutral horizontal mastery perks) and all 3 Wingman modules
 * (Point Defense, Flank Turrets, Micro-Missiles — 0 boss-part damage, Drone Focus cadence).
 */
import {
  LOADOUT_FLAG,
  type ContentRegistry,
  type EvolutionDef,
  type EvolutionId,
  type ModuleBehaviorDef,
  type ModuleDef,
  type ProjectileEmitterDef,
  type WeaponId,
  type WingmanKind,
} from '@content/types';
import { BPS_ONE, MAX_PERM_DPS_BONUS_BPS, P_SUBSTEP_DMG_BONUS_BPS } from '@sim/constants';
import {
  ANGLE_UP,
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

/** `rf_spread_choke`: Cyan Chevron fans tighten to 75% of their base spread. */
const SPREAD_CHOKE_ANG_BPS = 7_500;
/** `evol_spread_buckshot`: concentrates inner Spread lanes (spreadAng <= 24) to 80% for close-range burst. */
const BUCKSHOT_INNER_MAX_SPREAD_ANG = 24;
const BUCKSHOT_INNER_SPREAD_ANG_BPS = 8_000;

/** Wingman Point Defense defaults (80 px range, 12 px/tick intercept dart). */
const DRONE_RANGE_FX = 20_480;
const DRONE_SPEED_FX = 3_072;
const DRONE_RADIUS_FX = 1_024;
const DRONE_DAMAGE_SUB = 3_000;
const DRONE_COOLDOWN_TICKS = 45;
const DRONE_MAX_AGE_TICKS = 30;

/** `rf_wingman_sync` keeps 80% of the wingman cooldown. */
const DRONE_SYNC_COOLDOWN_BPS = 8_000;

/** Flank Turrets geometry: ±15 px pods (aligned with renderer WINGMAN_POD_LAYOUTS), ±64 Ang default cant, 10 px/t dart. */
const FLANK_POD_OFFSET_X_FX = 3_840; // 15 px
const FLANK_POD_CANT_ANG = 64; // 22.5 deg
const FLANK_PROTO_FAN_SPREAD_ANG = 32;
const FLANK_DART_SPEED_FX = 2_560; // 10 px/t
const FLANK_DART_RADIUS_FX = 512;
const FLANK_DART_MAX_AGE_TICKS = 36;

/** Micro-Missile defaults: 6 px/t homing missile, re-aimed every 6t, 90t fuel. */
const MICRO_MISSILE_POD_OFFSET_X_FX = 3_840; // 15 px
const MICRO_MISSILE_SPEED_FX = 1_536; // 6 px/t
const MICRO_MISSILE_RADIUS_FX = 768;
const MICRO_MISSILE_MAX_AGE_TICKS = 90;
const MICRO_MISSILE_RETARGET_TICKS = 6;

const ANGLE_MASK = 1023;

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

function fireWeapon(world: WorldState, p: PlayerState, weaponId: WeaponId, evolutionId: EvolutionId | null, registry: ContentRegistry): void {
  const weaponDef = registry.weapons[weaponId];
  const tierDef = weaponDef.tiers[p.weaponLevel - 1]!;
  p.fireCooldownTicks = tierDef.cooldownTicks;
  const evolution: EvolutionDef | undefined = evolutionId === null ? undefined : registry.evolutions[evolutionId];
  const masteryBps = activeMasteryBps(p);

  let dmgBps = BPS_ONE + masteryBps + p.loadout.verticalDpsBonusBps;
  if (evolution !== undefined) dmgBps = scaleBps(dmgBps, evolution.singleTargetBps);
  // Permanent (Hangar) bonuses cap at +25%; in-run sub-step overdrive & Retrofits stack on top afterwards.
  dmgBps = minInt(dmgBps, BPS_ONE + MAX_PERM_DPS_BONUS_BPS);
  dmgBps += p.pProgress * P_SUBSTEP_DMG_BONUS_BPS;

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

  for (const emitter of tierDef.emitters) {
    spawnEmitterShots(
      world,
      p,
      weaponId,
      evolutionId,
      weaponDef.hardRangeCapFx ?? 0,
      emitter,
      dmgBps,
      extraPierce,
      ordnanceBreaker,
      choke,
    );
  }
  const ev = pushEvent(world.events, 'player_shot_fired', world.tick, p.pilot);
  if (ev === null) return;
  ev.weapon = weaponId;
  ev.xFx = p.x;
  ev.yFx = p.y;
  ev.value = p.weaponLevel;
}

function spawnEmitterShots(
  world: WorldState,
  p: PlayerState,
  weaponId: WeaponId,
  evolutionId: EvolutionId | null,
  hardRangeCapFx: number,
  emitter: ProjectileEmitterDef,
  dmgBps: number,
  extraPierce: number,
  ordnanceBreaker: boolean,
  choke: boolean,
): void {
  let spreadAng = emitter.spreadAng;
  if (evolutionId === 'evol_spread_buckshot' && spreadAng > 0 && spreadAng <= BUCKSHOT_INNER_MAX_SPREAD_ANG) {
    spreadAng = scaleBps(spreadAng, BUCKSHOT_INNER_SPREAD_ANG_BPS);
  }
  if (choke) spreadAng = scaleBps(spreadAng, SPREAD_CHOKE_ANG_BPS);

  const speedFx = emitter.speedFx;

  const damageSub = scaleBps(emitter.damageSub, dmgBps);
  const maxAgeTicks = maxInt(1, divTrunc(emitter.rangeFx, maxInt(1, speedFx)));
  const originX = p.x + (emitter.offsetXFx ?? 0);
  const originY = p.y - emitter.muzzleOffsetFx;
  for (let i = 0; i < emitter.count; i++) {
    const index = allocPlayerShot(world);
    if (index === -1) continue;
    const shot = world.pools.playerShots[index] as PlayerShotSlot;
    const ang = ANGLE_UP + fanOffset(spreadAng, emitter.count, i);
    shot.pilot = p.pilot;
    shot.weaponId = weaponId;
    shot.evolutionId = evolutionId;
    shot.weaponLevel = p.weaponLevel;
    shot.x = originX;
    shot.y = originY;
    shot.prevX = originX;
    shot.prevY = originY;
    shot.originX = originX;
    shot.originY = originY;
    shot.vx = fxMul(fxCos(ang), speedFx);
    shot.vy = fxMul(fxSin(ang), speedFx);
    shot.radiusFx = emitter.hitboxRadiusFx;
    shot.damageSub = damageSub;
    shot.pierceRemaining = emitter.pierce + extraPierce;
    shot.maxAgeTicks = maxAgeTicks;
    shot.rangeFx = emitter.rangeFx;
    shot.hardRangeCapFx = hardRangeCapFx;
    shot.ordnanceBreaker = ordnanceBreaker;
    // Primary beam shots always keep isArc = false (preserving beam continuity & maxBottom nose-clip).
    shot.isArc = false;
  }
}

/* ------------------------------------------------------------------ */
/* Wingman modules (Point Defense, Flank Turrets, Micro-Missiles)      */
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

function applyWingmanCooldown(p: PlayerState, baseCooldownTicks: number): number {
  let cd = p.retrofits.includes('rf_wingman_sync')
    ? scaleBps(baseCooldownTicks, DRONE_SYNC_COOLDOWN_BPS)
    : baseCooldownTicks;
  if (p.droneFocusTicks > 0) cd = divTrunc(cd, 2);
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

function stepPointDefense(world: WorldState, p: PlayerState, weaponId: WeaponId, registry: ContentRegistry): void {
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
  p.droneCooldownTicks = applyWingmanCooldown(p, cooldownTicks);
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

  // Fire while shooting or whenever a valid non-boss enemy is present.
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
  p.droneCooldownTicks = applyWingmanCooldown(p, cooldownTicks);
  emitWingmanFired(world, p, 'flank_turrets');
}

function stepMicroMissile(world: WorldState, p: PlayerState, weaponId: WeaponId, registry: ContentRegistry): void {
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
  p.droneCooldownTicks = applyWingmanCooldown(p, cooldownTicks);
  emitWingmanFired(world, p, 'micro_missile');
}

/** Re-aims active homing wingman micro-missiles every `retargetTicks` (6t), strictly skipping boss parts. */
function stepHomingWingmanShots(world: WorldState, registry: ContentRegistry): void {
  for (const shot of world.pools.playerShots) {
    if (!shot.active || !shot.isWingman || shot.retargetTimerTicks <= 0) continue;
    shot.retargetTimerTicks -= 1;
    if (shot.retargetTimerTicks > 0) continue;
    const owner = world.players[shot.pilot];
    const beh = wingmanBehavior(owner, registry);
    const retargetTicks = beh?.kind === 'micro_missile' ? beh.retargetTicks : MICRO_MISSILE_RETARGET_TICKS;
    const targetsGround = beh?.kind === 'micro_missile' ? beh.targetsGround : false;
    shot.retargetTimerTicks = maxInt(1, retargetTicks);

    let target = findNonBossEnemyByUid(world, shot.homingTargetUid, targetsGround);
    if (target === null) {
      target = findNearestNonBossEnemy(world, shot.x, shot.y, targetsGround);
      shot.homingTargetUid = target !== null ? target.uid : -1;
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
  stepHomingWingmanShots(world, registry);
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    const weaponId = activeWeapon(p);
    const firing = (held[p.pilot] & INPUT_BIT.FIRE) !== 0 || p.autofireEnabled;
    // Only the weapon is locked out during a swap ramp; the wingman keeps firing/intercepting.
    if (p.swapRampTicksRemaining === 0 && firing && p.fireCooldownTicks === 0) {
      fireWeapon(world, p, weaponId, activeEvolution(p), registry);
    }
    const kind = effectiveWingmanKind(p);
    if (kind === 'point_defense') stepPointDefense(world, p, weaponId, registry);
    else if (kind === 'flank_turrets') stepFlankTurrets(world, p, weaponId, firing, registry);
    else if (kind === 'micro_missile') stepMicroMissile(world, p, weaponId, registry);
  }
}
