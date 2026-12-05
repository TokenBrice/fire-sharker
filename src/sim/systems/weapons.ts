/**
 * Step weapons: player firing (tier emitters with mastery / evolution / retrofit
 * damage multipliers) and the wingman point-defense drone, which only ever
 * intercepts destructible ordnance — never standard enemy bullets.
 */
import {
  LOADOUT_FLAG,
  type ContentRegistry,
  type EvolutionDef,
  type EvolutionId,
  type ModuleDef,
  type ProjectileEmitterDef,
  type WeaponId,
} from '@content/types';
import { BPS_ONE, MAX_PERM_DPS_BONUS_BPS } from '@sim/constants';
import { ANGLE_UP, divTrunc, fxAimVelocity, fxCos, fxDistSq, fxMul, fxSin, fxWithinRadius, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { pushEvent } from '../state/events';
import { allocPlayerShot, type EnemyBulletSlot, type PlayerShotSlot } from '../state/pools';
import { INPUT_BIT, type PlayerState, type WorldState } from '../state/world';

/** `rf_spread_choke`: Cyan Chevron fans tighten to 75% of their base spread. */
const SPREAD_CHOKE_ANG_BPS = 7_500;

/** Wingman point-defense drone contract (80 px range, 12 px/tick intercept dart). */
const DRONE_RANGE_FX = 20_480;
const DRONE_SPEED_FX = 3_072;
const DRONE_RADIUS_FX = 1_024;
const DRONE_DAMAGE_SUB = 3_000;
const DRONE_COOLDOWN_TICKS = 45;
/** `rf_wingman_sync` keeps 80% of the drone cooldown. */
const DRONE_SYNC_COOLDOWN_BPS = 8_000;
const DRONE_MAX_AGE_TICKS = 30;

/** Symmetric fan offset for shot `i` of `count` across `[-spreadAng/2, +spreadAng/2]`. */
function fanOffset(spreadAng: number, count: number, i: number): number {
  if (count <= 1) return 0;
  return divTrunc(spreadAng * (2 * i - (count - 1)), 2 * (count - 1));
}

function activeWeapon(p: PlayerState): WeaponId {
  return p.activeWeaponSlot === 0 ? p.loadout.primaryWeaponId : (p.loadout.secondaryWeaponId ?? p.loadout.primaryWeaponId);
}

function activeEvolution(p: PlayerState): EvolutionId | null {
  return p.activeWeaponSlot === 0 ? p.loadout.primaryEvolutionId : p.loadout.secondaryEvolutionId;
}

function fireWeapon(world: WorldState, p: PlayerState, weaponId: WeaponId, evolutionId: EvolutionId | null, registry: ContentRegistry): void {
  const weaponDef = registry.weapons[weaponId];
  const tierDef = weaponDef.tiers[p.weaponLevel - 1]!;
  p.fireCooldownTicks = tierDef.cooldownTicks;
  const evolution: EvolutionDef | undefined = evolutionId === null ? undefined : registry.evolutions[evolutionId];

  let dmgBps = BPS_ONE + p.loadout.weaponMasteryBps + p.loadout.verticalDpsBonusBps;
  if (evolution !== undefined) dmgBps = scaleBps(dmgBps, evolution.singleTargetBps);
  // Permanent (Hangar) bonuses cap at +25%; in-run Retrofit `weapon_bonus` stacks on top afterwards.
  dmgBps = minInt(dmgBps, BPS_ONE + MAX_PERM_DPS_BONUS_BPS);
  let choke = false;
  for (const retrofitId of p.retrofits) {
    const effect = registry.retrofits[retrofitId].effect;
    if (effect.kind !== 'weapon_bonus' || effect.weaponId !== weaponId) continue;
    dmgBps += effect.bps;
    if (retrofitId === 'rf_spread_choke') choke = true;
  }

  let extraPierce = 0;
  let ordnanceBreaker = false;
  if (evolution !== undefined) {
    for (const behavior of evolution.behaviors) {
      if (behavior.kind === 'pierce') extraPierce += behavior.extraTargets;
      else if (behavior.kind === 'ordnance_breaker') ordnanceBreaker = true;
    }
  }

  for (const emitter of tierDef.emitters) spawnEmitterShots(world, p, weaponId, evolutionId, weaponDef.hardRangeCapFx ?? 0, emitter, dmgBps, extraPierce, ordnanceBreaker, choke);
  const ev = pushEvent(world.events, 'player_shot_fired', world.tick, p.pilot);
  if (ev === null) return;
  ev.weapon = weaponId;
  ev.xFx = p.x;
  ev.yFx = p.y;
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
  const spreadAng = choke ? scaleBps(emitter.spreadAng, SPREAD_CHOKE_ANG_BPS) : emitter.spreadAng;
  const damageSub = scaleBps(emitter.damageSub, dmgBps);
  const maxAgeTicks = maxInt(1, divTrunc(emitter.rangeFx, maxInt(1, emitter.speedFx)));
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
    shot.originX = originX;
    shot.originY = originY;
    shot.vx = fxMul(fxCos(ang), emitter.speedFx);
    shot.vy = fxMul(fxSin(ang), emitter.speedFx);
    shot.radiusFx = emitter.hitboxRadiusFx;
    shot.damageSub = damageSub;
    shot.pierceRemaining = emitter.pierce + extraPierce;
    shot.maxAgeTicks = maxAgeTicks;
    shot.rangeFx = emitter.rangeFx;
    shot.hardRangeCapFx = hardRangeCapFx;
    shot.ordnanceBreaker = ordnanceBreaker;
  }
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

/** Tier-specific drone contract (cooldown / range) from the equipped wingman module, defaults otherwise. */
function droneStats(p: PlayerState, registry: ContentRegistry): { cooldownTicks: number; rangeFx: number } {
  const equipped = p.loadout.wingman;
  if (equipped !== null) {
    const def: ModuleDef | undefined = registry.modules[equipped.moduleId];
    const tierDef = def === undefined ? undefined : def.tiers[equipped.tier === 'standard' ? 0 : equipped.tier === 'military' ? 1 : 2];
    const effect = tierDef?.effect;
    if (effect !== undefined && effect.kind === 'point_defense') return { cooldownTicks: effect.cooldownTicks, rangeFx: effect.rangeFx };
  }
  return { cooldownTicks: DRONE_COOLDOWN_TICKS, rangeFx: DRONE_RANGE_FX };
}

function stepPointDefense(world: WorldState, p: PlayerState, weaponId: WeaponId, registry: ContentRegistry): void {
  if ((p.loadout.flags & LOADOUT_FLAG.POINT_DEFENSE) === 0 || p.droneCooldownTicks !== 0) return;
  const stats = droneStats(p, registry);
  const target = findInterceptTarget(world, p, stats.rangeFx);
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
  p.droneCooldownTicks = p.retrofits.includes('rf_wingman_sync')
    ? scaleBps(stats.cooldownTicks, DRONE_SYNC_COOLDOWN_BPS)
    : stats.cooldownTicks;
}

export function stepWeaponsAndWingmen(
  world: WorldState,
  held: readonly [number, number],
  registry: ContentRegistry,
): void {
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    const weaponId = activeWeapon(p);
    // Only the weapon is locked out during a swap ramp; the wingman drone keeps intercepting.
    if (p.swapRampTicksRemaining === 0) {
      const firing = (held[p.pilot] & INPUT_BIT.FIRE) !== 0 || p.autofireEnabled;
      if (firing && p.fireCooldownTicks === 0) fireWeapon(world, p, weaponId, activeEvolution(p), registry);
    }
    stepPointDefense(world, p, weaponId, registry);
  }
}
