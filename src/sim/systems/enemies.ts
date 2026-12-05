/**
 * Step motion & enemy AI: player-shot flight (with the Shark Fire hard
 * leading-edge clamp), non-boss enemy paths and attacks, enemy bullet /
 * destructible-ordnance flight and hazard countdowns.
 */
import type { ContentRegistry, EnemyAttackDef } from '@content/types';
import { PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { ANGLE_DOWN, clampInt, divTrunc, fxAimVelocity, fxAtan2, fxCos, fxMul, fxSin, fxWithinRadius, maxInt, minInt } from '@sim/math/fixed';
import { allocEnemyBullet, freeSlot, type EnemyBulletSlot, type EnemySlot, type HazardSlot, type PlayerShotSlot } from '../state/pools';
import type { PlayerState, WorldState } from '../state/world';

const SHOT_OFFSCREEN_MARGIN_FX = 8_192;
const BULLET_OFFSCREEN_MARGIN_FX = 4_096;
const ENEMY_BOTTOM_MARGIN_FX = 10_240;
const ENEMY_SIDE_MARGIN_FX = 10_240;
const ENEMY_TOP_MARGIN_FX = 10_240;
/** Enemies spawning just above the top edge must not be culled before entering. */
const ENEMY_OFFSCREEN_MIN_AGE_TICKS = 60;

/** `sine`: +-30 px around the spawn column, 128-tick period. */
const SINE_AMPLITUDE_FX = 7_680;
const SINE_MARGIN_FX = 3_072;
/** `dive`: homing window, then straight down. */
const DIVE_HOMING_TICKS = 45;
const DIVE_HOMING_ACCEL_MAX_FX = 12;
const DIVE_HOMING_LEAD_TICKS = 90;
const DIVE_GRAVITY_FX = 6;
/** `hover_then_leave`: park at 80 px for 4 s, then accelerate back off the top. */
const HOVER_Y_FX = 20_480;
const HOVER_TICKS = 240;
const HOVER_LEAVE_ACCEL_FX = 16;
const HOVER_LEAVE_MAX_SPEED_FX = 1_536;

const ENEMY_BULLET_MAX_AGE_TICKS = 600;
/** `spiral`: the ring rotates by this many Angle1024 units per tick. */
const SPIRAL_ANG_PER_TICK = 5;
const ANGLE_MASK = 1023;

function nearestAlivePilot(world: WorldState, x: number, y: number): PlayerState | null {
  let best: PlayerState | null = null;
  let bestDistSq = 0;
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    const dx = p.x - x;
    const dy = p.y - y;
    const distSq = dx * dx + dy * dy;
    if (best === null || distSq < bestDistSq) {
      best = p;
      bestDistSq = distSq;
    }
  }
  return best;
}

function stepPlayerShots(world: WorldState): void {
  const shots = world.pools.playerShots;
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i] as PlayerShotSlot;
    if (!shot.active) continue;
    shot.prevX = shot.x;
    shot.prevY = shot.y;
    shot.x += shot.vx;
    shot.y += shot.vy;
    shot.ageTicks += 1;
    if (shot.hardRangeCapFx > 0) {
      const minAllowedY = shot.originY - shot.hardRangeCapFx + shot.radiusFx;
      // Pin the plume's leading edge exactly at the cap for one collision pass, then let it expire.
      if (shot.y <= minAllowedY) {
        shot.y = minAllowedY;
        shot.ageTicks = maxInt(shot.ageTicks, shot.maxAgeTicks);
      }
    }
    if (
      shot.ageTicks > shot.maxAgeTicks ||
      shot.x < -SHOT_OFFSCREEN_MARGIN_FX ||
      shot.x > PLAYFIELD_W_FX + SHOT_OFFSCREEN_MARGIN_FX ||
      shot.y < -SHOT_OFFSCREEN_MARGIN_FX ||
      shot.y > PLAYFIELD_H_FX + SHOT_OFFSCREEN_MARGIN_FX
    ) {
      freeSlot(shots, i);
    }
  }
}

function stepEnemyPath(world: WorldState, e: EnemySlot): void {
  switch (e.path) {
    case 'scroll_ground':
      e.y += world.timeline.scrollSpeedFx;
      e.x += e.vx;
      break;
    case 'straight':
    case 'fly_through':
      e.y += e.vy;
      e.x += e.vx;
      break;
    case 'sine':
      e.y += e.vy;
      e.x = clampInt(
        e.spawnX + fxMul(fxSin((e.ageTicks * 8) & ANGLE_MASK), SINE_AMPLITUDE_FX),
        SINE_MARGIN_FX,
        PLAYFIELD_W_FX - SINE_MARGIN_FX,
      );
      break;
    case 'dive': {
      if (e.ageTicks < DIVE_HOMING_TICKS) {
        const target = nearestAlivePilot(world, e.x, e.y);
        if (target !== null) e.vx += clampInt(divTrunc(target.x - e.x, DIVE_HOMING_LEAD_TICKS), -DIVE_HOMING_ACCEL_MAX_FX, DIVE_HOMING_ACCEL_MAX_FX);
        e.vy += DIVE_GRAVITY_FX;
      } else {
        e.vx = divTrunc(e.vx, 2);
      }
      e.x += e.vx;
      e.y += e.vy;
      break;
    }
    case 'hover_then_leave': {
      if (e.ageTicks >= HOVER_TICKS) {
        e.vy = maxInt(e.vy - HOVER_LEAVE_ACCEL_FX, -HOVER_LEAVE_MAX_SPEED_FX);
        e.y += e.vy;
      } else if (e.y < HOVER_Y_FX) {
        e.y = minInt(e.y + e.vy, HOVER_Y_FX);
      } else {
        e.vy = 0;
      }
      break;
    }
  }
}

function isEnemyOffscreen(e: EnemySlot): boolean {
  if (e.y > PLAYFIELD_H_FX + ENEMY_BOTTOM_MARGIN_FX) return true;
  return (
    e.ageTicks > ENEMY_OFFSCREEN_MIN_AGE_TICKS &&
    (e.x < -ENEMY_SIDE_MARGIN_FX || e.x > PLAYFIELD_W_FX + ENEMY_SIDE_MARGIN_FX || e.y < -ENEMY_TOP_MARGIN_FX)
  );
}

function stepEnemyAttacks(world: WorldState, e: EnemySlot, attacks: readonly EnemyAttackDef[], registry: ContentRegistry): void {
  for (let i = 0; i < attacks.length; i++) {
    const timer = e.attackTimers[i];
    if (timer === undefined) continue;
    const next = timer - 1;
    if (next > 0) {
      e.attackTimers[i] = next;
      continue;
    }
    const attack = attacks[i]!;
    e.attackTimers[i] = attack.cooldownTicks;
    spawnEnemyAttack(world, e.uid, e.x, e.y, attack, false, registry);
  }
}

function stepEnemies(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i] as EnemySlot;
    if (!e.active || e.bossPartId !== null) continue;
    const def = e.enemyId === null ? undefined : registry.enemies[e.enemyId];
    e.ageTicks += 1;
    stepEnemyPath(world, e);
    if (isEnemyOffscreen(e)) {
      freeSlot(enemies, i);
      continue;
    }
    if (def !== undefined) stepEnemyAttacks(world, e, def.attacks, registry);
  }
}

function patternOffset(attack: EnemyAttackDef, i: number): number {
  const count = attack.bulletCount;
  switch (attack.pattern) {
    case 'radial':
      return i * divTrunc(attack.spreadAng, count);
    case 'spiral':
      return i * attack.spreadAng;
    case 'aimed':
    case 'curtain':
      return count <= 1 ? 0 : divTrunc(attack.spreadAng * (2 * i - (count - 1)), 2 * (count - 1));
  }
}

/**
 * Fires one volley of `attack` from (`originX`, `originY`) toward the nearest alive
 * pilot; does nothing when no pilot is within `attack.rangeFx`. Shared with bosses.
 */
export function spawnEnemyAttack(
  world: WorldState,
  sourceUid: number,
  originX: number,
  originY: number,
  attack: EnemyAttackDef,
  isBoss: boolean,
  registry: ContentRegistry,
): void {
  const target = nearestAlivePilot(world, originX, originY);
  if (target === null || !fxWithinRadius(originX, originY, target.x, target.y, attack.rangeFx)) return;
  let baseAng = fxAtan2(target.y - originY, target.x - originX);
  if (attack.pattern === 'curtain') baseAng = ANGLE_DOWN;
  else if (attack.pattern === 'spiral') baseAng = (world.tick * SPIRAL_ANG_PER_TICK) & ANGLE_MASK;
  // A single aimed shot uses the exact normalized velocity instead of the 10-bit angle table.
  const exact = attack.pattern === 'aimed' && attack.bulletCount === 1
    ? fxAimVelocity(target.x - originX, target.y - originY, attack.bulletSpeedFx)
    : null;
  const ordnance = attack.ordnanceKind === undefined ? undefined : registry.ordnance[attack.ordnanceKind];
  for (let i = 0; i < attack.bulletCount; i++) {
    const index = allocEnemyBullet(world);
    if (index === -1) continue;
    const b = world.pools.enemyBullets[index] as EnemyBulletSlot;
    const ang = (baseAng + patternOffset(attack, i)) & ANGLE_MASK;
    b.x = originX;
    b.y = originY;
    b.vx = exact === null ? fxMul(fxCos(ang), attack.bulletSpeedFx) : exact.vx;
    b.vy = exact === null ? fxMul(fxSin(ang), attack.bulletSpeedFx) : exact.vy;
    b.angleAng = ang;
    b.radiusFx = attack.bulletRadiusFx;
    b.damageSub = attack.bulletDamageSub;
    b.shape = attack.bulletShape;
    b.grazeEligible = attack.grazeEligible;
    b.sourceEnemyUid = sourceUid;
    b.isBoss = isBoss;
    b.isBeam = attack.isBeam ?? false;
    b.maxAgeTicks = ENEMY_BULLET_MAX_AGE_TICKS;
    if (attack.ordnanceKind !== undefined && ordnance !== undefined) {
      b.ordnanceKind = attack.ordnanceKind;
      b.hpSub = ordnance.hpSub;
      b.maxHpSub = ordnance.hpSub;
    }
  }
}

function stepEnemyBullets(world: WorldState): void {
  const bullets = world.pools.enemyBullets;
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i] as EnemyBulletSlot;
    if (!b.active) continue;
    if (b.telegraphTicks > 0) {
      b.telegraphTicks -= 1;
      continue;
    }
    b.x += b.vx;
    b.y += b.vy;
    b.ageTicks += 1;
    if (
      b.ageTicks > b.maxAgeTicks ||
      b.x < -BULLET_OFFSCREEN_MARGIN_FX ||
      b.x > PLAYFIELD_W_FX + BULLET_OFFSCREEN_MARGIN_FX ||
      b.y < -BULLET_OFFSCREEN_MARGIN_FX ||
      b.y > PLAYFIELD_H_FX + BULLET_OFFSCREEN_MARGIN_FX
    ) {
      freeSlot(bullets, i);
    }
  }
}

function stepHazards(world: WorldState): void {
  const hazards = world.pools.hazards;
  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i] as HazardSlot;
    if (!h.active) continue;
    h.remainingTicks -= 1;
    if (h.remainingTicks <= 0) freeSlot(hazards, i);
  }
}

export function stepMotionAndEnemyAI(world: WorldState, registry: ContentRegistry): void {
  stepPlayerShots(world);
  stepEnemies(world, registry);
  stepEnemyBullets(world);
  stepHazards(world);
}
