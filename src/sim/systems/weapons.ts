/**
 * Player weapons (Step 4): the 6 weapon-bound aircraft fire their Lv 1–6 tier through
 * `WEAPON_BEHAVIORS` (Overhaul plan + N1/N2/N3 primitives), with exact fractional cadence
 * (`cadenceAccumBps`), the +20% fractional Cryo chill cooldown, victory / takeoff ceasefire
 * and the Point-Defense Drone module (ordnance-only interceptor darts). A live Phantom Echo moves the
 * volley origin to the hologram (the drone stays on the plane). Weapon swap and every v0.6 wingman / Swarm
 * module are retired in v0.7.
 */
import { getWeaponTier, type ContentRegistry } from '@content/types';
import { BPS_ONE, CHILL_COOLDOWN_BPS, SYS_FLAG, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import { divTrunc, fxAimVelocity, fxAtan2, fxWithinRadius, maxInt, minInt, fxDistSq } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocPlayerShot, nextLiveBullet, type EnemyBulletSlot } from '@sim/state/pools';
import { hasSystemFlag } from '@sim/state/pilotStats';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import {
  WEAPON_BEHAVIORS,
  applyOverhaulCadence,
  type OverhaulVolleyState,
  type V07ShotEmitterContext,
} from './weapons/index';
import { syncPodState } from './weapons/seeker';
import { runwayLocked } from './weapons/shared';
import { syncSpreadClimb } from './weapons/spread';

/** Point-Defense Drone interceptor dart (12 px/t, 4 px hitbox, 3,000 SubHp, 0.5 s life). */
const DRONE_SPEED_FX = 3_072;
const DRONE_RADIUS_FX = 1_024;
const DRONE_DAMAGE_SUB = 3_000;
const DRONE_MAX_AGE_TICKS = 30;

/** Two preallocated volley plans (one per pilot): `fire` writes into them with zero allocation. */
const VOLLEYS: [OverhaulVolleyState, OverhaulVolleyState] = [
  {
    coneBps: BPS_ONE, speedBps: BPS_ONE, extraPierce: 0, ordnanceBreaker: false, armorPenBps: 0, wallBounces: 0,
    nozzlePairDelta: 0, cadenceBonusBps: 0, tierTotalDmgSub: 0, volleyOrdinal: 0, flags: 0, sweepPeriodTicks: 0,
    sweepArcBonusAng: 0, coastTicks: 0, turnRateBonusAng: 0, rank0: 0, rank1: 0, rank2: 0, microsPerVolley: 0, microCounter: 0,
  },
  {
    coneBps: BPS_ONE, speedBps: BPS_ONE, extraPierce: 0, ordnanceBreaker: false, armorPenBps: 0, wallBounces: 0,
    nozzlePairDelta: 0, cadenceBonusBps: 0, tierTotalDmgSub: 0, volleyOrdinal: 0, flags: 0, sweepPeriodTicks: 0,
    sweepArcBonusAng: 0, coastTicks: 0, turnRateBonusAng: 0, rank0: 0, rank1: 0, rank2: 0, microsPerVolley: 0, microCounter: 0,
  },
];

/** Per-volley fire parameters (module-level scratch, mutated in place): v0.7 weapons carry no mastery / evolution modifiers. */
const FIRE_PARAMS: { dmgBps: number; extraPierce: number; ordnanceBreaker: boolean; hardRangeCapFx: number } = {
  dmgBps: BPS_ONE,
  extraPierce: 0,
  ordnanceBreaker: false,
  hardRangeCapFx: 0,
};

/** Exact +20% fractional Cryo chill cooldown slow across all 6 weapons (cleared once the chill ends). */
function applyChillCooldown(p: PlayerState, cooldownTicks: number): number {
  let cd = cooldownTicks;
  if (p.chillTicks > 0) {
    p.chillCdAccumBps += cd * (CHILL_COOLDOWN_BPS - BPS_ONE);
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
  registry: ContentRegistry,
  ctx: V07ShotEmitterContext,
): void {
  if (p.weaponId === 'wpn_spread') syncSpreadClimb(p);
  // Before the Echo swap below: pods follow the real plane, and a Focus toggle re-aims them on this very volley.
  else if (p.weaponId === 'wpn_seeker') syncPodState(ctx, p);
  const tierDef = getWeaponTier(registry.weapons[p.weaponId], p.weaponLevel);
  const volley = VOLLEYS[p.pilot];
  volley.volleyOrdinal = p.volleyCounter + 1;
  FIRE_PARAMS.extraPierce = hasSystemFlag(p, SYS_FLAG.SABOT_CORE) ? 1 : 0;
  FIRE_PARAMS.hardRangeCapFx = tierDef.hardRangeCapFx ?? registry.weapons[p.weaponId].hardRangeCapFx ?? 0;
  // Phantom Echo: while the hologram lives the volley leaves from it. `fire()` reads the origin from `p.x` / `p.y`,
  // so they hold the echo position for this one call only (orbiters, rings and links stay on the plane in `stepPilot`).
  const planeX = p.x;
  const planeY = p.y;
  const fromEcho = p.echoTicks > 0;
  if (fromEcho) {
    p.x = p.echoX;
    p.y = p.echoY;
  }
  WEAPON_BEHAVIORS[p.weaponId].fire(ctx, p, tierDef, FIRE_PARAMS, volley);
  const originX = p.x;
  const originY = p.y;
  p.x = planeX;
  p.y = planeY;
  p.fireCooldownTicks = applyChillCooldown(p, applyOverhaulCadence(p, tierDef.cooldownTicks, volley.cadenceBonusBps));
  const ev = pushEvent(world.events, 'player_shot_fired', world.tick, p.pilot);
  if (ev === null) return;
  ev.weapon = p.weaponId;
  ev.xFx = originX;
  ev.yFx = originY;
  ev.value = p.weaponLevel;
  if (fromEcho) ev.kind = 'echo';
}

/** Squared distance from `b` to pilot `g`, or `-1` when `g` is not a live guard or `b` is outside `rangeFx`. */
function guardDistSq(g: PlayerState, b: EnemyBulletSlot, rangeFx: number): number {
  if (!g.active || g.status !== 'Alive' || !fxWithinRadius(g.x, g.y, b.x, b.y, rangeFx)) return -1;
  return fxDistSq(b.x - g.x, b.y - g.y);
}

/** Nearest destructible ordnance round within `rangeFx` of `p` or of its Alive partner (distance to the nearer guard). */
function findInterceptTarget(world: WorldState, p: PlayerState, rangeFx: number): EnemyBulletSlot | null {
  const partner = world.players[p.pilot === 0 ? 1 : 0];
  let best: EnemyBulletSlot | null = null;
  let bestDistSq = rangeFx * rangeFx + 1;
  const liveBullets = world.pools.enemyBullets;
  for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
    const b = liveBullets[bi]!;
    if (!b.active || b.ordnanceKind === 'none' || b.heldByEnemyUid >= 0) continue;
    const own = guardDistSq(p, b, rangeFx);
    const other = guardDistSq(partner, b, rangeFx);
    const distSq = own < 0 ? other : other < 0 ? own : minInt(own, other);
    if (distSq >= 0 && distSq < bestDistSq) {
      bestDistSq = distSq;
      best = b;
    }
  }
  return best;
}

/** `POINT_DEFENSE_DRONE`: every 24t, fires an ordnance-only interceptor dart at the nearest destructible round within 96 px of either pilot. */
function stepPointDefenseDrone(world: WorldState, p: PlayerState): void {
  if (p.droneCooldownTicks !== 0) return;
  const target = findInterceptTarget(world, p, SYSTEM_MODULE_PARAMS.pointDefenseRangeFx);
  if (target === null) return;
  const index = allocPlayerShot(world);
  if (index === -1) return;
  const shot = world.pools.playerShots[index];
  if (shot === undefined) return;
  const aim = fxAimVelocity(target.x - p.x, target.y - p.y, DRONE_SPEED_FX);
  shot.pilot = p.pilot;
  shot.weaponId = p.weaponId;
  shot.weaponLevel = p.weaponLevel;
  shot.x = p.x;
  shot.y = p.y;
  shot.prevX = p.x;
  shot.prevY = p.y;
  shot.originX = p.x;
  shot.originY = p.y;
  shot.vx = aim.vx;
  shot.vy = aim.vy;
  shot.angleAng = fxAtan2(target.y - p.y, target.x - p.x);
  shot.radiusFx = DRONE_RADIUS_FX;
  shot.damageSub = DRONE_DAMAGE_SUB;
  shot.pierceRemaining = 0;
  shot.maxAgeTicks = DRONE_MAX_AGE_TICKS;
  shot.rangeFx = DRONE_SPEED_FX * DRONE_MAX_AGE_TICKS;
  shot.isInterceptor = true;
  shot.ordnanceBreaker = true;
  shot.spawnedTick = world.tick;
  p.droneCooldownTicks = SYSTEM_MODULE_PARAMS.pointDefenseCooldownTicks;
  const ev = pushEvent(world.events, 'wingman_fired', world.tick, p.pilot);
  if (ev === null) return;
  ev.kind = 'point_defense';
  ev.xFx = p.x;
  ev.yFx = p.y;
}

export function stepPlayerWeapons(
  world: WorldState,
  held: readonly [number, number],
  registry: ContentRegistry,
  ctx: V07ShotEmitterContext,
): void {
  // Victory Dance Sim Contract & Runway Takeoff Intro: ceasefire during grace / rollout.
  const inBossVictoryGrace =
    world.timeline.sectorClearInvuln &&
    !world.boss.timedOut &&
    (world.boss.defeated || world.boss.bossId === null);
  const ceasefire = inBossVictoryGrace || runwayLocked(world, registry);

  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    if (!ceasefire) {
      const firing = (held[p.pilot] & INPUT_BIT.FIRE) !== 0 || p.autofireEnabled;
      if (firing && p.fireCooldownTicks === 0) fireWeapon(world, p, registry, ctx);
      if (hasSystemFlag(p, SYS_FLAG.POINT_DEFENSE_DRONE)) stepPointDefenseDrone(world, p);
    }
  }
}
