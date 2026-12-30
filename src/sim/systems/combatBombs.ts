/**
 * Step 6 bombs & deathbombs (chassis + Warhead modules, Carpet Run, the D-073 boss bomb budget) and Step 5b
 * Hijack wingmen.
 */
import type { ContentRegistry } from '@content/types';
import {
  BOMB_HITSTOP_TICKS,
  BOMB_MAX_HOLD_TICKS,
  BOMB_POST_BLAST_IFRAMES_TICKS,
  BOSS_BOMB_DAMAGE_COOLDOWN_TICKS,
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  FX_SCALE,
  GAUGE_FULL,
  PLAYER_MAX_X_FX,
  PLAYER_MIN_X_FX,
  PLAYER_MIN_Y_FX,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
} from '@sim/constants';
import {
  clampInt,
  divTrunc,
  fxAimVelocityInto,
  fxAtan2,
  fxSegmentHitsCircle,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
  type FxVec2,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocHazard, allocPlayerShot, enemyIntangible, nextLiveBullet, type EnemySlot } from '@sim/state/pools';
import { hasSystemFlag, usesHalfCharges } from '@sim/state/pilotStats';
import { INPUT_BIT, isInBossVictoryGrace, type PlayerState, type WorldState } from '@sim/state/world';
import { addBombFragments } from './capacitor';
import { isBossCoreUid } from './boss';
import { WEAPON_BEHAVIORS, findEnemyNearIn } from './weapons/index';
import { emitOrdnanceHolderHit } from './weapons/shared';
import { bossCoreArmorMultBps, getLiveOverhaulContext, isCoreArmoredAtTickStart, recordLethalHit } from './combatContext';

/* ------------------------------------------------------------------ */
/* Tunables                                                            */
/* ------------------------------------------------------------------ */

const BOMB_LAUNCH_IFRAMES_TICKS = 12;
const BOMB_HOLD_IFRAMES_TICKS = 4;
const BOMB_BLAST_RADIUS_FX = 46_080; // 180 px
const BOMB_BLAST_TICKS = 18;
/** Cosmetic life of one Carpet Run blast. */
const CARPET_BLAST_TICKS = 12;
const BOMB_ENEMY_DAMAGE_SUB = 60_000;
/** Blast centre projects 2 px forward per held tick (60 px on a full 30 t hold). */
const BOMB_HOLD_PROJECTION_FX = 512;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}
export const COMBAT_AIM_A: FxVec2 = { vx: 0, vy: 0 };
const COMBAT_AIM_B: FxVec2 = { vx: 0, vy: 0 };

/* ------------------------------------------------------------------ */
/* Step 6 — Bombs & deathbombs                                         */
/* ------------------------------------------------------------------ */

/** Armored ricochet cue for a 0-damage bomb (`armored: true`, no weapon tint); false only when the event ring is exhausted. */
function emitArmoredClink(world: WorldState, pilot: 0 | 1, x: number, y: number, uid: number): boolean {
  const clink = pushEvent(world.events, 'enemy_hit', world.tick, pilot);
  if (clink === null) return false;
  clink.armored = true;
  clink.xFx = x;
  clink.yFx = y;
  clink.value = uid;
  return true;
}

/** True when `e` lies inside a blast of `radiusFx` at (`cx`, `cy`); `radiusFx = 0` is a full-screen blast. */
function inBlast(cx: number, cy: number, radiusFx: number, x: number, y: number, bodyRadiusFx: number): boolean {
  return radiusFx === 0 || fxWithinRadius(cx, cy, x, y, radiusFx + bodyRadiusFx);
}

/** Erases every enemy bullet and destructible ordnance round inside the blast (bound beams by their muzzle point). */
function eraseBulletsInBlast(world: WorldState, p: PlayerState, cx: number, cy: number, radiusFx: number): void {
  const liveBullets = world.pools.enemyBullets;
  for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
    const b = at(liveBullets, bi);
    if (!b.active || !inBlast(cx, cy, radiusFx, b.x, b.y, b.radiusFx)) continue;
    if (b.isBeam) {
      const cancelEv = pushEvent(world.events, 'beam_cancelled', world.tick, p.pilot);
      if (cancelEv !== null) {
        cancelEv.xFx = b.x;
        cancelEv.yFx = b.y;
        cancelEv.value = b.uid;
      }
    }
    b.active = false;
  }
}

/**
 * Spends up to `budget` of the shared bomb boss-damage budget on the boss parts inside the blast and returns what is
 * left. Pass 1 hits open hardpoints in reserved-slot (declaration) order, Demolition Charges dealing
 * `demolitionHardpointMult` per budget unit and refunding half a bomb (one half-charge under Split Charges, both
 * through the fragment gauge so the pickup cue and full-bay overflow behave alike) when one
 * breaks (once per detonation); pass 2 hits surviving cores under each one's tick-start `armorGroup` armor. Closed shutters are immune.
 */
function spendBombBossBudget(
  world: WorldState,
  p: PlayerState,
  registry: ContentRegistry,
  budget: number,
  cx: number,
  cy: number,
  radiusFx: number,
): number {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  const coreArmorMult = bossCoreArmorMultBps(world, registry);
  const demolition = hasSystemFlag(p, SYS_FLAG.DEMOLITION);
  const hardpointMult = demolition ? SYSTEM_MODULE_PARAMS.demolitionHardpointMult : 1;
  let bossBudget = budget;
  let bossDamageDealt = 0;
  let hardpointBroken = false;
  for (let i = 0; i < BOSS_RESERVED_SLOTS && bossBudget > 0; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0 || e.bossPartId === null || isBossCoreUid(boss, e.uid) || !e.shutterOpen || enemyIntangible(e)) continue;
    if (!inBlast(cx, cy, radiusFx, e.x, e.y, e.radiusFx)) continue;
    const dealt = minInt(bossBudget * hardpointMult, e.hpSub);
    const spent = minInt(bossBudget, divTrunc(dealt + hardpointMult - 1, hardpointMult));
    e.hpSub -= dealt;
    e.lastHitSource = 'bomb';
    e.lastHitPilot = p.pilot;
    bossBudget -= spent;
    bossDamageDealt += spent;
    if (recordLethalHit(world, e, p, 0)) hardpointBroken = true;
  }
  // At most one refund per detonation: a Carpet Run spends its budget over several blasts (`demolitionRefunded`).
  if (demolition && hardpointBroken && !p.demolitionRefunded) {
    p.demolitionRefunded = true;
    addBombFragments(world, p, usesHalfCharges(p) ? GAUGE_FULL : GAUGE_FULL >> 1);
  }
  for (let i = 0; i < BOSS_RESERVED_SLOTS && bossBudget > 0; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0 || e.bossPartId === null || !isBossCoreUid(boss, e.uid) || enemyIntangible(e)) continue;
    if (!inBlast(cx, cy, radiusFx, e.x, e.y, e.radiusFx)) continue;
    const armored = isCoreArmoredAtTickStart(world, e);
    const maxDealt = armored ? scaleBps(bossBudget, coreArmorMult) : bossBudget;
    const dealt = minInt(maxDealt, e.hpSub);
    e.hpSub -= dealt;
    e.lastHitSource = 'bomb';
    e.lastHitPilot = p.pilot;
    bossDamageDealt += dealt;
    recordLethalHit(world, e, p, 0);
    if (e.hpSub > 0) {
      bossBudget = 0;
    } else if (!armored) {
      bossBudget -= dealt;
    } else if (coreArmorMult > 0) {
      const budgetUsed = divTrunc(dealt * BPS_ONE + coreArmorMult - 1, coreArmorMult);
      bossBudget = maxInt(0, bossBudget - budgetUsed);
    } else {
      bossBudget = 0;
    }
  }
  if (bossDamageDealt > 0) boss.lastBombDamageTick = world.tick;
  return bossBudget;
}

/** Cooldown clink: a 0-damage bomb rings off the armored core(s) (or the first live part) so it still reads crisply. */
function emitBombCooldownClink(world: WorldState, p: PlayerState): void {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  let clinked = false;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0 || e.bossPartId === null || !isBossCoreUid(boss, e.uid)) continue;
    clinked = emitArmoredClink(world, p.pilot, e.x, e.y, e.uid) || clinked;
  }
  if (clinked) return;
  let clinkX = boss.x;
  let clinkY = boss.y;
  let clinkUid = boss.coreUid;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0 || e.bossPartId === null) continue;
    clinkX = e.x;
    clinkY = e.y;
    clinkUid = e.uid;
    break;
  }
  emitArmoredClink(world, p.pilot, clinkX, clinkY, clinkUid);
}

/**
 * Flat bomb hit on every vulnerable non-boss enemy inside the blast (closed shutter bunkers are invulnerable, and
 * v0.8 R1 spawn lead-in units do not exist for gameplay until their authored spawn tick).
 */
function hitNonBossInBlast(world: WorldState, p: PlayerState, cx: number, cy: number, radiusFx: number): void {
  const enemies = world.pools.enemies;
  for (let i = BOSS_RESERVED_SLOTS; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0 || !e.shutterOpen || e.leadInTicks > 0 || enemyIntangible(e)) continue;
    if (!inBlast(cx, cy, radiusFx, e.x, e.y, e.radiusFx)) continue;
    e.hpSub -= BOMB_ENEMY_DAMAGE_SUB;
    e.lastHitSource = 'bomb';
    e.lastHitPilot = p.pilot;
    recordLethalHit(world, e, p, 0);
  }
}

function spawnBlastHazard(world: WorldState, p: PlayerState, x: number, y: number, radiusFx: number, ticks: number): void {
  const blastIndex = allocHazard(world);
  if (blastIndex === -1) return;
  const h = at(world.pools.hazards, blastIndex);
  h.kind = 'bomb_blast';
  h.pilot = p.pilot;
  h.x = x;
  h.y = y;
  h.radiusFx = radiusFx;
  h.damageSub = 0;
  h.remainingTicks = ticks;
  h.maxTicks = ticks;
}

/** True when a live, damageable boss part (a core, or a hardpoint with its shutter open) lies inside the blast. */
function bossPartInBlast(world: WorldState, cx: number, cy: number, radiusFx: number): boolean {
  const enemies = world.pools.enemies;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0 || e.bossPartId === null || enemyIntangible(e)) continue;
    if (!e.shutterOpen && !isBossCoreUid(world.boss, e.uid)) continue;
    if (inBlast(cx, cy, radiusFx, e.x, e.y, e.radiusFx)) return true;
  }
  return false;
}

/**
 * One Carpet Run blast (28 px) at the run's current centre: erases bullets, hits non-boss enemies flat and spends the
 * run's remaining boss budget on the parts inside. The run claims the shared boss bomb window (D-055) at its first
 * blast that reaches a boss part: inside another bomb's or ram's 240t window it clinks and deals 0 boss damage for
 * the rest of the run; otherwise it takes the bomb's capped budget (half under Split Charges) and its later blasts
 * spend what is left. Then the centre climbs one step and the next blast waits 8t.
 */
function landCarpetBlast(world: WorldState, p: PlayerState, registry: ContentRegistry): void {
  const prm = SYSTEM_MODULE_PARAMS;
  const x = p.carpetX;
  const y = p.carpetY;
  spawnBlastHazard(world, p, x, y, prm.carpetRadiusFx, CARPET_BLAST_TICKS);
  const ev = pushEvent(world.events, 'aoe_pulse', world.tick, p.pilot);
  if (ev !== null) {
    ev.kind = 'carpet_blast';
    ev.xFx = x;
    ev.yFx = y;
    ev.value = divTrunc(prm.carpetRadiusFx, FX_SCALE);
  }
  eraseBulletsInBlast(world, p, x, y, prm.carpetRadiusFx);
  if (p.carpetBudgetSub < 0 && bossPartInBlast(world, x, y, prm.carpetRadiusFx)) {
    const boss = world.boss;
    if (boss.active && world.tick - boss.lastBombDamageTick < BOSS_BOMB_DAMAGE_COOLDOWN_TICKS) {
      p.carpetBudgetSub = 0;
      emitBombCooldownClink(world, p);
    } else {
      p.carpetBudgetSub = usesHalfCharges(p) ? boss.bombDamageCapSub >> 1 : boss.bombDamageCapSub;
    }
  }
  if (p.carpetBudgetSub > 0) p.carpetBudgetSub = spendBombBossBudget(world, p, registry, p.carpetBudgetSub, x, y, prm.carpetRadiusFx);
  hitNonBossInBlast(world, p, x, y, prm.carpetRadiusFx);
  p.carpetBlastsLeft -= 1;
  p.carpetY -= p.carpetStepFx;
  p.carpetTimer = prm.carpetIntervalTicks;
}

/** Advances a Carpet Run in flight (Step 6, every tick; the run keeps walking if its pilot goes down). */
function stepCarpetRun(world: WorldState, p: PlayerState, registry: ContentRegistry): void {
  if (p.carpetBlastsLeft <= 0) return;
  if (p.carpetTimer > 0) p.carpetTimer -= 1;
  if (p.carpetTimer === 0) landCarpetBlast(world, p, registry);
}

/**
 * Inline smart-bomb detonation. All damage resolves here, so the blast hazard is purely cosmetic and an exhausted
 * hazard pool can never weaken a bomb. `holdTicks` projects the blast centre forward (0 for an instant deathbomb).
 * Boss parts share the `BossRuntimeState.bombDamageCapSub` budget (stage + Arcade-Pure scaled at spawn; 0 inside the
 * 240t boss bomb cooldown). Warheads reshape the blast:
 *   Split Charges — a half-charge covers 90 px around the centre with half the boss budget.
 *   Carpet Run    — no full-screen wipe: the budget rides a run of 28 px blasts walking from the plane to the top of
 *                   the screen (`landCarpetBlast`, first one now), 6 of them (3 with Split Charges). The run claims
 *                   the boss window when a blast first reaches a boss part, not at the trigger.
 * Weapon `onBomb` hooks run exactly once per detonation.
 */
function detonateSmartBomb(world: WorldState, p: PlayerState, registry: ContentRegistry, holdTicks: number): void {
  const prm = SYSTEM_MODULE_PARAMS;
  // Smart Bomb immediately clears S5 Cryo chill.
  p.chillTicks = 0;
  p.chillCdAccumBps = 0;

  const split = usesHalfCharges(p);
  const carpet = hasSystemFlag(p, SYS_FLAG.CARPET_RUN);
  const blastY = carpet ? p.y : maxInt(PLAYER_MIN_Y_FX, p.y - holdTicks * BOMB_HOLD_PROJECTION_FX);
  // v0.8 D6: the bomb lands with a 4-tick hit-stop.
  world.hitStopTicks = maxInt(world.hitStopTicks, BOMB_HITSTOP_TICKS);
  const ev = pushEvent(world.events, 'bomb_detonated', world.tick, p.pilot);
  if (ev !== null) {
    ev.kind = carpet ? 'carpet' : split ? 'split' : 'standard';
    ev.xFx = p.x;
    ev.yFx = blastY;
  }
  WEAPON_BEHAVIORS[p.weaponId].onBomb(getLiveOverhaulContext(world, registry), p, p.x, blastY);
  p.demolitionRefunded = false;

  // Boss bomb anti-cheese: inside the 240t window after the last bomb damaged a boss part, later bombs keep the
  // bullet wipe & i-frames (and still hit non-boss adds) but deal 0 boss damage.
  const boss = world.boss;
  const bombCooldownActive = boss.active && world.tick - boss.lastBombDamageTick < BOSS_BOMB_DAMAGE_COOLDOWN_TICKS;
  const fullBudget = bombCooldownActive ? 0 : boss.bombDamageCapSub;
  const budget = split ? fullBudget >> 1 : fullBudget;

  if (carpet) {
    const blasts = split ? prm.carpetBlasts >> 1 : prm.carpetBlasts;
    p.carpetBlastsLeft = blasts;
    p.carpetTimer = 0;
    p.carpetX = p.x;
    p.carpetY = p.y;
    p.carpetStepFx = divTrunc(maxInt(0, p.y - prm.carpetRadiusFx), blasts - 1);
    p.carpetBudgetSub = -1;
    landCarpetBlast(world, p, registry);
    return;
  }
  if (bombCooldownActive) emitBombCooldownClink(world, p);

  // Full bomb: erase every bullet and ordnance round on screen; a half-charge only inside its 90 px blast.
  const radiusFx = split ? prm.splitBlastRadiusFx : 0;
  spawnBlastHazard(world, p, p.x, blastY, split ? prm.splitBlastRadiusFx : BOMB_BLAST_RADIUS_FX, BOMB_BLAST_TICKS);
  eraseBulletsInBlast(world, p, p.x, blastY, radiusFx);
  if (budget > 0) spendBombBossBudget(world, p, registry, budget, p.x, blastY, radiusFx);
  hitNonBossInBlast(world, p, p.x, blastY, radiusFx);
}

/** Post-blast i-frames: 90t, or 45t for a Split Charges half-charge. */
function postBlastIframes(p: PlayerState): number {
  return usesHalfCharges(p) ? SYSTEM_MODULE_PARAMS.splitIframeTicks : BOMB_POST_BLAST_IFRAMES_TICKS;
}

export function stepBombsAndDeathbombs(
  world: WorldState,
  pressed: readonly [number, number],
  held: readonly [number, number],
  registry: ContentRegistry,
): void {
  const victoryGrace = isInBossVictoryGrace(world);

  for (const p of world.players) {
    if (!p.active) continue;
    stepCarpetRun(world, p, registry);

    if (p.status === 'PendingDeathbomb') {
      // Deathbomb save: no hold projection, the bomb fires immediately.
      if ((pressed[p.pilot] & INPUT_BIT.BOMB) !== 0 && p.bombs > 0) {
        p.bombs -= 1;
        p.status = 'Alive';
        p.deathbombWindowTicks = 0;
        p.iFrames = maxInt(p.iFrames, postBlastIframes(p));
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
    // Victory Dance Sim Contract: lock out new bomb launches during boss victory grace.
    // A press while the pilot's own Carpet Run is still walking does nothing and spends nothing (it would cut the run
    // short). The run always ends inside the bomb's post-blast i-frames, so the deathbomb path never needs this guard.
    if (
      !victoryGrace &&
      (pressed[p.pilot] & INPUT_BIT.BOMB) !== 0 &&
      !p.bombHolding &&
      p.bombs > 0 &&
      p.carpetBlastsLeft <= 0
    ) {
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
      p.iFrames = maxInt(p.iFrames, postBlastIframes(p));
      detonateSmartBomb(world, p, registry, p.bombHoldTicks);
      p.bombHoldTicks = 0;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Step 5b — Hijack Tether wingman (actives.ts captures it)            */
/* ------------------------------------------------------------------ */

/** Hijack escort shot: 3 px hitbox, 1.5 s life; the volley's two rounds fly 4 px apart. */
const WINGMAN_SHOT_RADIUS_FX = 768;
const WINGMAN_SHOT_MAX_AGE_TICKS = 90;
const WINGMAN_SHOT_PAIR_OFFSET_FX = 512;
/** A ram that leaves the top edge by this margin is spent. */
const WINGMAN_RAM_EXIT_MARGIN_FX = 4_096;

/**
 * A Module hit (Hijack ram or Reactive Armor mine cut) on `e`. Non-boss craft take `damageSub` flat. Boss parts take it through the bomb
 * boss-damage cap and cooldown (D-073): nothing inside the 240t window after the last bomb-budget hit, else at most
 * `bombDamageCapSub`, core armor applied, and the hit restarts the window. Closed shutters ring off. Returns the damage.
 */
export function moduleImpactHit(
  world: WorldState, registry: ContentRegistry, p: PlayerState, e: EnemySlot, damageSub: number, heldMine = false,
): number {
  const boss = world.boss;
  let dealt = damageSub;
  if (e.bossPartId !== null) {
    const core = isBossCoreUid(boss, e.uid);
    if ((!core && !e.shutterOpen) || world.tick - boss.lastBombDamageTick < BOSS_BOMB_DAMAGE_COOLDOWN_TICKS) dealt = 0;
    else dealt = minInt(dealt, boss.bombDamageCapSub);
    if (dealt > 0 && core && isCoreArmoredAtTickStart(world, e)) dealt = scaleBps(dealt, bossCoreArmorMultBps(world, registry));
    if (dealt > 0) boss.lastBombDamageTick = world.tick;
  } else if (!e.shutterOpen) {
    dealt = 0;
  }
  if (dealt <= 0) {
    emitArmoredClink(world, p.pilot, e.x, e.y, e.uid);
    return 0;
  }
  dealt = minInt(dealt, e.hpSub);
  e.hpSub -= dealt;
  e.lastHitSource = 'shot';
  e.lastHitPilot = p.pilot;
  recordLethalHit(world, e, p, 0);
  if (heldMine) {
    emitOrdnanceHolderHit(world, e, p.pilot, isCoreArmoredAtTickStart(world, e), 1);
    return dealt;
  }
  const hit = pushEvent(world.events, 'enemy_hit', world.tick, p.pilot);
  if (hit !== null) {
    hit.xFx = e.x;
    hit.yFx = e.y;
    hit.value = e.uid;
  }
  return dealt;
}

/** Wing slot x: 24 px off the plane, on the side away from an Alive partner (right side solo). */
function wingSlotX(world: WorldState, p: PlayerState): number {
  const partner = at(world.players, p.pilot === 0 ? 1 : 0);
  const side = partner.active && partner.status === 'Alive' && partner.x > p.x ? -1 : 1;
  return clampInt(p.x + side * SYSTEM_MODULE_PARAMS.hijackWingOffsetFx, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
}

function fireWingmanShot(world: WorldState, p: PlayerState, x: number, y: number, vx: number, vy: number, ang: number): void {
  const index = allocPlayerShot(world);
  if (index === -1) return;
  const shot = at(world.pools.playerShots, index);
  shot.pilot = p.pilot;
  shot.weaponId = p.weaponId;
  shot.weaponLevel = p.weaponLevel;
  shot.x = x;
  shot.y = y;
  shot.prevX = x;
  shot.prevY = y;
  shot.originX = x;
  shot.originY = y;
  shot.vx = vx;
  shot.vy = vy;
  shot.angleAng = ang;
  shot.radiusFx = WINGMAN_SHOT_RADIUS_FX;
  shot.damageSub = SYSTEM_MODULE_PARAMS.hijackShotDamageSub;
  shot.pierceRemaining = 0;
  shot.maxAgeTicks = WINGMAN_SHOT_MAX_AGE_TICKS;
  shot.rangeFx = SYSTEM_MODULE_PARAMS.hijackShotSpeedFx * WINGMAN_SHOT_MAX_AGE_TICKS;
  // Non-boss only (`isShrapnel`): the escort deals 0 boss damage.
  shot.isShrapnel = true;
  shot.moduleShot = true;
  shot.spawnedTick = world.tick;
}

/** Escort volley: two parallel rounds at the nearest live non-boss enemy (boss parts are never targeted or hit). */
function fireEscortVolley(world: WorldState, p: PlayerState): boolean {
  const target = findEnemyNearIn(world, p.wingmanX, p.wingmanY, 0, false);
  if (target === null) return false;
  const dx = target.x - p.wingmanX;
  const dy = target.y - p.wingmanY;
  const aim = fxAimVelocityInto(dx, dy, SYSTEM_MODULE_PARAMS.hijackShotSpeedFx, COMBAT_AIM_A);
  const ang = fxAtan2(dy, dx);
  // The pair sits 2 px either side of the aim line.
  const side = fxAimVelocityInto(-aim.vy, aim.vx, WINGMAN_SHOT_PAIR_OFFSET_FX >> 1, COMBAT_AIM_B);
  fireWingmanShot(world, p, p.wingmanX + side.vx, p.wingmanY + side.vy, aim.vx, aim.vy, ang);
  fireWingmanShot(world, p, p.wingmanX - side.vx, p.wingmanY - side.vy, aim.vx, aim.vy, ang);
  const ev = pushEvent(world.events, 'wingman_fired', world.tick, p.pilot);
  if (ev !== null) {
    ev.kind = 'hijack';
    ev.xFx = p.wingmanX;
    ev.yFx = p.wingmanY;
  }
  return true;
}

/** First live boss part or non-boss air craft the ram's swept path touches this tick (lowest slot wins). */
function findRamContact(world: WorldState, x0: number, y0: number, x1: number, y1: number): EnemySlot | null {
  const r = SYSTEM_MODULE_PARAMS.hijackRamRadiusFx;
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e)) continue;
    if (e.bossPartId === null && e.layer !== 'air') continue;
    if (fxSegmentHitsCircle(x0, y0, x1, y1, e.x, e.y, r + e.radiusFx)) return e;
  }
  return null;
}

function endWingman(p: PlayerState): void {
  p.wingmanActive = false;
  p.wingmanTicks = 0;
  p.wingmanFireTimer = 0;
  p.wingmanPhase = 0;
}

/** Sends an escorting wingman into its ram (escort spent, or its pilot died). */
export function startWingmanRam(world: WorldState, p: PlayerState): void {
  p.wingmanPhase = 1;
  p.wingmanTicks = 0;
  const ev = pushEvent(world.events, 'avionics_activated', world.tick, p.pilot);
  if (ev === null) return;
  ev.kind = 'hijack_ram';
  ev.xFx = p.wingmanX;
  ev.yFx = p.wingmanY;
}

/**
 * Per-tick Hijack wingman (after enemy and boss motion, before bombs). Escort phase: swing into the wing slot at
 * 8 px/t, fire a volley every `hijackFirePeriodTicks` while a non-boss target exists (ceasefire during victory grace,
 * like the pilots' own weapons), count down `wingmanTicks`; the whole escort freezes while its pilot is
 * `PendingDeathbomb`. Ram phase (also as soon as its pilot dies): climb straight up and spend itself on the first craft or
 * boss part it touches (`moduleImpactHit`), or leave the top edge. The wingman is never a target and ignores bullets.
 */
export function stepHijackWingmen(world: WorldState, registry: ContentRegistry): void {
  const prm = SYSTEM_MODULE_PARAMS;
  const ceasefire = isInBossVictoryGrace(world);
  for (const p of world.players) {
    if (!p.active || !p.wingmanActive) continue;
    if (p.wingmanPhase === 0 && p.status === 'PendingDeathbomb') continue;
    if (p.wingmanPhase === 0 && (p.status !== 'Alive' || p.wingmanTicks <= 0)) startWingmanRam(world, p);
    if (p.wingmanPhase === 0) {
      const tx = wingSlotX(world, p);
      const ty = p.y;
      if (fxWithinRadius(p.wingmanX, p.wingmanY, tx, ty, prm.hijackFlySpeedFx)) {
        p.wingmanX = tx;
        p.wingmanY = ty;
      } else {
        const step = fxAimVelocityInto(tx - p.wingmanX, ty - p.wingmanY, prm.hijackFlySpeedFx, COMBAT_AIM_A);
        p.wingmanX += step.vx;
        p.wingmanY += step.vy;
      }
      p.wingmanTicks -= 1;
      if (p.wingmanFireTimer > 0) p.wingmanFireTimer -= 1;
      if (!ceasefire && p.wingmanFireTimer === 0 && fireEscortVolley(world, p)) p.wingmanFireTimer = prm.hijackFirePeriodTicks;
      continue;
    }
    const y0 = p.wingmanY;
    p.wingmanY -= prm.hijackRamSpeedFx;
    const hit = findRamContact(world, p.wingmanX, y0, p.wingmanX, p.wingmanY);
    if (hit !== null) {
      moduleImpactHit(world, registry, p, hit, prm.hijackRamDamageSub);
      endWingman(p);
    } else if (p.wingmanY < -WINGMAN_RAM_EXIT_MARGIN_FX) {
      endWingman(p);
    }
  }
}
