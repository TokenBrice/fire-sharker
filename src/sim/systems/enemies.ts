/**
 * Step motion & enemy AI: player-shot flight (with the Shark Fire hard
 * leading-edge clamp), non-boss enemy paths and attacks, enemy bullet /
 * destructible-ordnance flight and hazard countdowns.
 */
import { getThreatRankDef } from '@content/threatRanks';
import type { ContentRegistry, EnemyAttackDef, EnemyAttackPattern, EnemyDef, EnemyPathKind } from '@content/types';
import { BPS_ONE, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import {
  ANGLE_DOWN,
  absInt,
  clampInt,
  divTrunc,
  fxAimVelocity,
  fxAtan2,
  fxCos,
  fxMul,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { pushEvent } from '../state/events';
import { allocEnemyBullet, freeSlot, type EnemyBulletSlot, type EnemySlot, type HazardSlot, type PlayerShotSlot } from '../state/pools';
import type { PlayerState, WorldState } from '../state/world';

type ExtendedEnemyPathKind = EnemyPathKind | 'rail' | 'strafe_h' | 'ace_loop' | 'ace_ambush' | 'sea_drift';
type ExtendedEnemyAttackPattern = EnemyAttackPattern | 'beam' | 'rail_line';

interface EnemyShutterDef {
  readonly openTicks: number;
  readonly closedTicks: number;
}

interface ExtendedEnemyDef extends EnemyDef {
  readonly shutter?: EnemyShutterDef;
}

interface ExtendedEnemyAttackDef extends Omit<EnemyAttackDef, 'pattern'> {
  readonly pattern: ExtendedEnemyAttackPattern;
  readonly beamLengthFx?: number;
  readonly telegraphTicks?: number;
  readonly durationTicks?: number;
}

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
/** `strafe_h`: descend to 96 px, sweep horizontally for 4 s, then depart. */
const STRAFE_Y_FX = 24_576;
const STRAFE_MARGIN_FX = 4_096;
const STRAFE_DURATION_TICKS = 240;
const STRAFE_EXIT_SPEED_FX = 512;
/** `ace_loop`: dive in for 45 t, execute a C1-continuous 128 t loop, then break away. */
const ACE_LOOP_ENTRY_TICKS = 45;
const ACE_LOOP_DURATION_TICKS = 128;
const ACE_LOOP_MIN_SPEED_FX = 256;
/** `ace_ambush`: rapid 30 t dash-in, 120 t weave hold, sharp flank breakaway. */
const ACE_AMBUSH_DASH_TICKS = 30;
const ACE_AMBUSH_HOLD_END_TICKS = 150;
const ACE_AMBUSH_DASH_MULT_FX = 384; // 1.5x in Q24.8
const ACE_AMBUSH_WEAVE_SPEED_FX = 256;
const ACE_AMBUSH_EXIT_MIN_FX = 384;
/** `sea_drift`: gentle +-12 px ocean swell around spawn column, 256 t period. */
const SEA_DRIFT_AMPLITUDE_FX = 3_072;

/** Capsule beam defaults (overridden by optional `beamLengthFx` / `telegraphTicks` / `durationTicks`). */
export const DEFAULT_BEAM_LENGTH_FX = 24_576; // 96 px
export const DEFAULT_BEAM_TELEGRAPH_TICKS = 30;
export const DEFAULT_RAIL_TELEGRAPH_TICKS = 45;
export const DEFAULT_STATIC_BEAM_DURATION_TICKS = 45;
const MIN_RAIL_BEAM_LENGTH_FX = 16_384; // 64 px

const ENEMY_BULLET_MAX_AGE_TICKS = 600;
/** `spiral`: the ring rotates by this many Angle1024 units per tick. */
const SPIRAL_ANG_PER_TICK = 5;
const ANGLE_MASK = 1023;
/** While any active on-screen `enemy_radar_spire` stands, escort cooldowns shrink to 83.33% (~+20% fire cadence). */
const RADAR_SPIRE_COOLDOWN_BPS = 8_333;
const RADAR_SPIRE_ONSCREEN_TOP_FX = -4_096;

/** Populates `isBeam`, `lengthFx`, `telegraphTicks` and `logicalBeamId` for beam / rail_line attacks. */
export function populateBeamFields(b: EnemyBulletSlot, attack: EnemyAttackDef): boolean {
  const ext = attack as ExtendedEnemyAttackDef;
  const isRail = ext.pattern === 'rail_line';
  const isBeam = isRail || ext.pattern === 'beam' || attack.isBeam === true;
  if (!isBeam) {
    b.isBeam = false;
    b.lengthFx = 0;
    b.telegraphTicks = 0;
    b.logicalBeamId = -1;
    return false;
  }
  b.isBeam = true;
  b.logicalBeamId = b.uid;
  if (ext.beamLengthFx !== undefined && ext.beamLengthFx > 0) {
    b.lengthFx = ext.beamLengthFx;
  } else if (isRail) {
    b.lengthFx = minInt(PLAYFIELD_H_FX, maxInt(MIN_RAIL_BEAM_LENGTH_FX, attack.rangeFx));
  } else {
    b.lengthFx = attack.rangeFx > 0 ? minInt(attack.rangeFx, DEFAULT_BEAM_LENGTH_FX) : DEFAULT_BEAM_LENGTH_FX;
  }
  if (ext.telegraphTicks !== undefined && ext.telegraphTicks >= 0) {
    b.telegraphTicks = ext.telegraphTicks;
  } else {
    b.telegraphTicks = isRail ? DEFAULT_RAIL_TELEGRAPH_TICKS : DEFAULT_BEAM_TELEGRAPH_TICKS;
  }
  return true;
}

/** Max lifetime in ticks for an emitted beam (moving vs. stationary sustained). */
export function computeBeamMaxAgeTicks(attack: EnemyAttackDef, speedFx: number, lengthFx: number): number {
  const ext = attack as ExtendedEnemyAttackDef;
  if (ext.durationTicks !== undefined && ext.durationTicks > 0) return ext.durationTicks;
  if (speedFx > 0) return maxInt(1, divTrunc(attack.rangeFx + lengthFx, speedFx));
  return DEFAULT_STATIC_BEAM_DURATION_TICKS;
}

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
  const path = e.path as ExtendedEnemyPathKind;
  switch (path) {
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
    case 'rail':
      // Locked strictly to the spawned track column while rolling relative to terrain scroll.
      e.x = e.spawnX;
      e.y += world.timeline.scrollSpeedFx + e.vy;
      break;
    case 'strafe_h': {
      if (e.ageTicks >= STRAFE_DURATION_TICKS) {
        e.y -= STRAFE_EXIT_SPEED_FX;
        break;
      }
      if (e.y < STRAFE_Y_FX) {
        e.y = minInt(e.y + maxInt(1, absInt(e.vy)), STRAFE_Y_FX);
      } else {
        const stepX = e.vx !== 0 ? e.vx : maxInt(256, absInt(e.vy));
        e.x += stepX;
        if (e.x <= STRAFE_MARGIN_FX) {
          e.x = STRAFE_MARGIN_FX;
          e.vx = absInt(stepX);
        } else if (e.x >= PLAYFIELD_W_FX - STRAFE_MARGIN_FX) {
          e.x = PLAYFIELD_W_FX - STRAFE_MARGIN_FX;
          e.vx = -absInt(stepX);
        }
      }
      break;
    }
    case 'ace_loop': {
      const dir = e.spawnX < divTrunc(PLAYFIELD_W_FX, 2) ? 1 : -1;
      const baseSpeed = maxInt(ACE_LOOP_MIN_SPEED_FX, absInt(e.vy));
      if (e.ageTicks <= ACE_LOOP_ENTRY_TICKS) {
        e.y += baseSpeed;
      } else if (e.ageTicks <= ACE_LOOP_ENTRY_TICKS + ACE_LOOP_DURATION_TICKS) {
        const t = e.ageTicks - ACE_LOOP_ENTRY_TICKS;
        const ang = (t * 8) & ANGLE_MASK;
        e.vx = dir * fxMul(fxSin(ang), baseSpeed);
        e.x = clampInt(e.x + e.vx, SINE_MARGIN_FX, PLAYFIELD_W_FX - SINE_MARGIN_FX);
        e.y += fxMul(fxCos(ang), baseSpeed);
      } else {
        e.vx = dir * divTrunc(baseSpeed, 2);
        e.x += e.vx;
        e.y += baseSpeed;
      }
      break;
    }
    case 'ace_ambush': {
      const baseSpeed = maxInt(ACE_AMBUSH_EXIT_MIN_FX, absInt(e.vy));
      if (e.ageTicks <= ACE_AMBUSH_DASH_TICKS) {
        e.x = clampInt(e.x + e.vx, SINE_MARGIN_FX, PLAYFIELD_W_FX - SINE_MARGIN_FX);
        e.y += fxMul(baseSpeed, ACE_AMBUSH_DASH_MULT_FX);
      } else if (e.ageTicks <= ACE_AMBUSH_HOLD_END_TICKS) {
        e.x = clampInt(
          e.x + fxMul(fxSin((e.ageTicks * 16) & ANGLE_MASK), ACE_AMBUSH_WEAVE_SPEED_FX),
          SINE_MARGIN_FX,
          PLAYFIELD_W_FX - SINE_MARGIN_FX,
        );
      } else {
        const outDir = e.x < divTrunc(PLAYFIELD_W_FX, 2) ? -1 : 1;
        e.vx = outDir * baseSpeed;
        e.x += e.vx;
        e.y += divTrunc(baseSpeed, 2);
      }
      break;
    }
    case 'sea_drift':
      e.y += world.timeline.scrollSpeedFx + divTrunc(e.vy, 2);
      e.x = clampInt(
        e.spawnX + fxMul(fxSin((e.ageTicks * 4) & ANGLE_MASK), SEA_DRIFT_AMPLITUDE_FX),
        SINE_MARGIN_FX,
        PLAYFIELD_W_FX - SINE_MARGIN_FX,
      );
      break;
  }
}

function stepEnemyShutter(e: EnemySlot, def: EnemyDef): void {
  const shutter = (def as ExtendedEnemyDef).shutter;
  if (shutter === undefined) return;
  if (e.stateParam <= 0) {
    e.shutterOpen = shutter.closedTicks <= 0;
    e.stateParam = e.shutterOpen ? maxInt(1, shutter.openTicks) : maxInt(1, shutter.closedTicks);
    return;
  }
  e.stateParam -= 1;
  if (e.stateParam <= 0) {
    e.shutterOpen = !e.shutterOpen;
    e.stateParam = e.shutterOpen ? maxInt(1, shutter.openTicks) : maxInt(1, shutter.closedTicks);
  }
}

function isEnemyOffscreen(e: EnemySlot): boolean {
  if (e.y > PLAYFIELD_H_FX + ENEMY_BOTTOM_MARGIN_FX) return true;
  return (
    e.ageTicks > ENEMY_OFFSCREEN_MIN_AGE_TICKS &&
    (e.x < -ENEMY_SIDE_MARGIN_FX || e.x > PLAYFIELD_W_FX + ENEMY_SIDE_MARGIN_FX || e.y < -ENEMY_TOP_MARGIN_FX)
  );
}

function hasActiveRadarSpire(world: WorldState): boolean {
  const enemies = world.pools.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i] as EnemySlot;
    if (
      e.active &&
      e.bossPartId === null &&
      e.enemyId === 'enemy_radar_spire' &&
      e.hpSub > 0 &&
      e.y >= RADAR_SPIRE_ONSCREEN_TOP_FX &&
      e.y <= PLAYFIELD_H_FX
    ) {
      return true;
    }
  }
  return false;
}

function enemyAttackCooldownTicks(
  world: WorldState,
  e: EnemySlot,
  baseCooldownTicks: number,
  radarBoostActive: boolean,
): number {
  let cd = baseCooldownTicks;
  const threatCdBps = getThreatRankDef(world.rules.threatRank).attackCooldownBps;
  if (threatCdBps !== BPS_ONE) cd = scaleBps(cd, threatCdBps);
  if (radarBoostActive && e.enemyId !== 'enemy_radar_spire') {
    cd = scaleBps(cd, RADAR_SPIRE_COOLDOWN_BPS);
  }
  return maxInt(1, cd);
}

function stepEnemyAttacks(
  world: WorldState,
  e: EnemySlot,
  attacks: readonly EnemyAttackDef[],
  registry: ContentRegistry,
  radarBoostActive: boolean,
): void {
  for (let i = 0; i < attacks.length; i++) {
    const timer = e.attackTimers[i];
    if (timer === undefined) continue;
    const next = timer - 1;
    if (next > 0) {
      e.attackTimers[i] = next;
      continue;
    }
    const attack = attacks[i]!;
    e.attackTimers[i] = enemyAttackCooldownTicks(world, e, attack.cooldownTicks, radarBoostActive);
    spawnEnemyAttack(world, e.uid, e.x, e.y, attack, false, registry, e.isBossAdd);
  }
}

function stepEnemies(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  const radarBoostActive = hasActiveRadarSpire(world);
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
    if (def !== undefined) {
      stepEnemyShutter(e, def);
      if (e.shutterOpen) stepEnemyAttacks(world, e, def.attacks, registry, radarBoostActive);
    }
  }
}

function patternOffset(attack: EnemyAttackDef, i: number): number {
  const count = attack.bulletCount;
  const pattern = attack.pattern as ExtendedEnemyAttackPattern;
  switch (pattern) {
    case 'radial':
      return i * divTrunc(attack.spreadAng, maxInt(1, count));
    case 'spiral':
      return i * attack.spreadAng;
    case 'aimed':
    case 'curtain':
    case 'beam':
    case 'rail_line':
      return count <= 1 ? 0 : divTrunc(attack.spreadAng * (2 * i - (count - 1)), 2 * (count - 1));
  }
}

/**
 * Fires one volley of `attack` from (`originX`, `originY`) toward the nearest alive
 * pilot; does nothing when no pilot is within `attack.rangeFx`. Boss and boss-add spirals
 * clock off encounter-relative `world.boss.elapsedTicks` for exact Boss Practice parity.
 */
export function spawnEnemyAttack(
  world: WorldState,
  sourceUid: number,
  originX: number,
  originY: number,
  attack: EnemyAttackDef,
  isBoss: boolean,
  registry: ContentRegistry,
  isBossAdd = false,
): void {
  const target = nearestAlivePilot(world, originX, originY);
  if (target === null || !fxWithinRadius(originX, originY, target.x, target.y, attack.rangeFx)) return;
  const pattern = attack.pattern as ExtendedEnemyAttackPattern;
  let baseAng = fxAtan2(target.y - originY, target.x - originX);
  if (pattern === 'curtain' || pattern === 'rail_line') baseAng = ANGLE_DOWN;
  else if (pattern === 'spiral') {
    const spiralTick = isBoss || isBossAdd ? world.boss.elapsedTicks : world.tick;
    baseAng = (spiralTick * SPIRAL_ANG_PER_TICK) & ANGLE_MASK;
  }
  const ordnance = attack.ordnanceKind === undefined ? undefined : registry.ordnance[attack.ordnanceKind];
  const speedFx =
    ordnance !== undefined && attack.bulletSpeedFx > 0 && ordnance.speedFx > 0
      ? ordnance.speedFx
      : attack.bulletSpeedFx;
  // A single aimed shot uses the exact normalized velocity instead of the 10-bit angle table.
  const exact = pattern === 'aimed' && attack.bulletCount === 1 && speedFx > 0
    ? fxAimVelocity(target.x - originX, target.y - originY, speedFx)
    : null;
  let spawnedBeam = false;
  let spawnedTelegraphBeam = false;
  let spawnedOrdnance = false;
  for (let i = 0; i < attack.bulletCount; i++) {
    const index = allocEnemyBullet(world);
    if (index === -1) continue;
    const b = world.pools.enemyBullets[index] as EnemyBulletSlot;
    const ang = (baseAng + patternOffset(attack, i)) & ANGLE_MASK;
    b.x = originX;
    b.y = originY;
    b.vx = speedFx === 0 ? 0 : exact === null ? fxMul(fxCos(ang), speedFx) : exact.vx;
    b.vy = speedFx === 0 ? 0 : exact === null ? fxMul(fxSin(ang), speedFx) : exact.vy;
    b.angleAng = ang;
    b.radiusFx = attack.bulletRadiusFx;
    b.damageSub = attack.bulletDamageSub;
    b.shape = attack.bulletShape;
    b.grazeEligible = attack.grazeEligible;
    b.sourceEnemyUid = sourceUid;
    b.isBoss = isBoss;
    const isBeam = populateBeamFields(b, attack);
    if (isBeam) {
      spawnedBeam = true;
      if (b.telegraphTicks > 0) spawnedTelegraphBeam = true;
    }
    b.maxAgeTicks = isBeam ? computeBeamMaxAgeTicks(attack, speedFx, b.lengthFx) : ENEMY_BULLET_MAX_AGE_TICKS;
    if (attack.ordnanceKind !== undefined && ordnance !== undefined) {
      b.ordnanceKind = attack.ordnanceKind;
      b.hpSub = ordnance.hpSub;
      b.maxHpSub = ordnance.hpSub;
      spawnedOrdnance = true;
    }
  }
  if (spawnedBeam) {
    const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
    if (cue !== null) {
      cue.kind = spawnedTelegraphBeam ? 'beam_charge' : 'beam_fire';
      cue.xFx = originX;
      cue.yFx = originY;
    }
  } else if (spawnedOrdnance) {
    const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
    if (cue !== null) {
      cue.kind = 'mine_deploy';
      cue.xFx = originX;
      cue.yFx = originY;
    }
  }
}

function isBulletOffscreen(b: EnemyBulletSlot): boolean {
  if (b.isBeam && b.lengthFx > 0) {
    const margin = BULLET_OFFSCREEN_MARGIN_FX + maxInt(0, b.radiusFx);
    const endX = b.x + fxMul(fxCos(b.angleAng), b.lengthFx);
    const endY = b.y + fxMul(fxSin(b.angleAng), b.lengthFx);
    const minX = minInt(b.x, endX);
    const maxX = maxInt(b.x, endX);
    const minY = minInt(b.y, endY);
    const maxY = maxInt(b.y, endY);
    return (
      maxX < -margin ||
      minX > PLAYFIELD_W_FX + margin ||
      maxY < -margin ||
      minY > PLAYFIELD_H_FX + margin
    );
  }
  return (
    b.x < -BULLET_OFFSCREEN_MARGIN_FX ||
    b.x > PLAYFIELD_W_FX + BULLET_OFFSCREEN_MARGIN_FX ||
    b.y < -BULLET_OFFSCREEN_MARGIN_FX ||
    b.y > PLAYFIELD_H_FX + BULLET_OFFSCREEN_MARGIN_FX
  );
}

function stepEnemyBullets(world: WorldState, deferTelegraphFromUid: number): void {
  const bullets = world.pools.enemyBullets;
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i] as EnemyBulletSlot;
    if (!b.active) continue;
    if (b.telegraphTicks > 0) {
      // Beams emitted during `stepEnemies` on this tick keep their full telegraph count
      // through this tick's collision pass, matching boss beams emitted in `stepBossAI`.
      if (b.uid < deferTelegraphFromUid) {
        b.telegraphTicks -= 1;
        if (b.telegraphTicks === 0 && b.isBeam) {
          const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
          if (cue !== null) {
            cue.kind = 'beam_fire';
            cue.xFx = b.x;
            cue.yFx = b.y;
          }
        }
      }
      continue;
    }
    b.x += b.vx;
    b.y += b.vy;
    b.ageTicks += 1;
    if (b.ageTicks > b.maxAgeTicks || isBulletOffscreen(b)) {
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
  const uidBeforeEnemies = world.nextUid;
  stepEnemies(world, registry);
  stepEnemyBullets(world, uidBeforeEnemies);
  stepHazards(world);
}
