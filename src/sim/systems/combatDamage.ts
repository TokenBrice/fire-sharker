/**
 * Step 9 player-shot damage: ordnance intercepts, shots vs enemies with Overhaul hooks and the
 * `OVERHAUL_BOSS_BUDGET_BPS` rail, friendly-fire beams, hazards / burn and kill settlement.
 */
import type { BossGuardDef, BossPartDef, ContentRegistry, GuaranteedDropKind } from '@content/types';
import {
  BOSS_PART_BREAK_HITSTOP_TICKS,
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  GRAB_ORDNANCE_SHOT_MULT,
  HEAVY_KILL_HITSTOP_TICKS,
  MAX_ENEMIES,
  MAX_ENEMY_BULLETS,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SHRIKE_CLOSE_AIR_DOUBLE_RADIUS_FX,
  SHRIKE_CLOSE_AIR_KILL_CAP_BPS,
  SHRIKE_CLOSE_AIR_RADIUS_FX,
  SQUADRON_WIPE_BONUS_SCORE,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  TICK_HZ,
} from '@sim/constants';
import {
  absInt,
  divTrunc,
  fxAimVelocityInto,
  fxAtan2,
  fxCos,
  fxHypot,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  fxWithinRadius,
  intSqrt,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import {
  allocEnemyBullet,
  enemyIntangible,
  freeSlot,
  nextLiveBullet,
  type EnemySlot,
  type PlayerShotSlot,
} from '@sim/state/pools';
import { hasSystemFlag, trophyBoonMagnitude } from '@sim/state/pilotStats';
import type { PlayerState, WorldState } from '@sim/state/world';
import { creditCapacitor } from './capacitor';
import { armBossPartRegrowth, fireBossPartBreakRevenge, isBossCoreUid, partForm } from './boss';
import { nearestAlivePilot, retireHeldOrdnanceOf, segmentNearCircle } from './simQueries';
import { cancelBeamsForSource } from './enemies';
import {
  enemyIncomingDamageBps,
  fireEnemyVolleyAt,
  reflectorAnswers,
  hasLiveSolidWall,
  shotStoppedShortByWall,
  solidWallBlocksSegment,
  spawnSplitOnDeath,
  staggerShieldRelayRecipients,
  triggerStageOnDeath,
} from './stageMechanics';
import { addScore, creditKillCapacitor, spawnPickup, spawnPickupCluster } from './economy';
import { recordFormationKill } from './timeline';
import { threatRankDef } from './threat';
import {
  ANCHOR_STATE,
  SHOT_BEHAVIOR,
  WEAPON_BEHAVIORS,
  applyOverhaulBossBudget,
  bossBudgetSubPerWindow,
  isShotActivated,
  overhaulBossConditionDamageSub,
  overhaulBossHitScaleBps,
  pushHitUidRing,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
} from './weapons/index';
import { aimCommittedReturn, computeReturnSpeedFx, enterApexHover } from './weapons/chakram';
import { interceptBackdraft, lanceArmorPenBps } from './weapons/flame';
import { extendSolarFlare } from './weapons/flamer';
import { rangeFalloffDamageSub } from './weapons/shared';
import {
  armoredCoreDamage,
  effectiveEnemyArmorBps,
  recordLethalHit,
  secondaryDamage,
  takePendingKillWeaponLevel,
} from './combatContext';
import { COMBAT_AIM_A } from './combatBombs';
import { detonateOrdnanceBlast, retireOrphanedHeldOrdnance } from './combatCollisions';

/** Bomb Shrapnel radial shards fly 4 px/tick for 0.5 s (120 px). */
const FULL_TURN_ANG = 1024;
const BOSS_HARDPOINT_SCORE = 2_500;
/** Number of individual medals spawned by a `medal_cache` drop. */
const MEDAL_CACHE_COUNT = 5;
/** Close-range-safe Threat Rank >= 2 revenge bullet safeguards. */
const REVENGE_MAX_PER_TICK = 4;
const REVENGE_MIN_PLAYER_DIST_FX = 18_432; // 72 px universal distance backstop
const REVENGE_BULLET_SPEED_FX = 384; // <= 410 (ENEMY_BULLET_SLOW_FX)
const REVENGE_BULLET_RADIUS_FX = 384;
const REVENGE_BULLET_DAMAGE_SUB = 100;
const REVENGE_BULLET_MAX_AGE_TICKS = 600;
/** A claw-held mine soaks player shots across the whole 16 px grappler grip (its pilot-contact radius stays 3 px). */
const HELD_ORDNANCE_SHOT_RADIUS_FX = 4_096;
/** Friendly-Fire Rail Bait: a hostile `friendlyFire` beam chews × 8 of its own damage into every boss part it crosses. */
const FRIENDLY_FIRE_BOSS_PART_MULT_BPS = 80_000;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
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

function shotHitsCircle(s: PlayerShotSlot, cx: number, cy: number, radiusFx: number): boolean {
  return segmentNearCircle(s.prevX, s.prevY, s.x, s.y, cx, cy, s.radiusFx + radiusFx);
}

/**
 * Planted N2 anchors and N3 orbiters own their hits (`stepPlantedAnchor` pulses, `syncOrStepPilotOrbiters`): the
 * generic shot passes skip them, so a contact can never spend their pierce and free them early.
 */
function isSelfHittingPrimitive(s: PlayerShotSlot): boolean {
  if (s.shotBehavior === SHOT_BEHAVIOR.ORBIT) return true;
  return s.shotBehavior === SHOT_BEHAVIOR.ANCHOR && s.anchorState === ANCHOR_STATE.PLANTED;
}

/** Dense per-pass index of active loose ordnance slots in `enemyBullets` (exact ascending slot order). */
const ACTIVE_ORDNANCE_INDICES = new Int32Array(MAX_ENEMY_BULLETS);
/** Dense per-pass indices of active boss parts and live normal enemies (exact ascending slot order). */
const ACTIVE_BOSS_ENEMY_INDICES = new Int32Array(BOSS_RESERVED_SLOTS);
const ACTIVE_NORMAL_ENEMY_INDICES = new Int32Array(MAX_ENEMIES);

function stepOrdnanceIntercepts(world: WorldState, registry: ContentRegistry, ctx: V07ShotEmitterContext): void {
  const bullets = world.pools.enemyBullets;
  let activeOrdnanceCount = 0;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    const b = at(bullets, i);
    // A claw-held mine is resolved by `stepShotsVsHeldOrdnance` alone (one interception path, one detonation).
    if (b.active && b.ordnanceKind !== 'none' && b.heldByEnemyUid < 0) {
      ACTIVE_ORDNANCE_INDICES[activeOrdnanceCount] = i;
      activeOrdnanceCount += 1;
    }
  }
  if (activeOrdnanceCount === 0) return;
  const solidWallLive = hasLiveSolidWall(world);

  for (const s of world.pools.playerShots) {
    if (!s.active || !s.ordnanceBreaker || isSelfHittingPrimitive(s)) continue;
    const isBastionPrimary = s.weaponId === 'wpn_flame' && !s.isInterceptor && s.genDepth === 0;
    for (let k = 0; k < activeOrdnanceCount; k++) {
      const i = ACTIVE_ORDNANCE_INDICES[k]!;
      const b = at(bullets, i);
      // Re-check `b.active` in case an earlier shot or chain blast retired this slot in the same tick.
      if (!b.active || b.ordnanceKind === 'none' || b.heldByEnemyUid >= 0 || s.hitUids.includes(b.uid)) continue;
      if (!shotHitsCircle(s, b.x, b.y, b.radiusFx)) continue;
      if (solidWallLive && shotStoppedShortByWall(world, s, b.x, b.y, b.radiusFx)) continue;
      if (isBastionPrimary && interceptBackdraft(ctx, at(world.players, s.pilot), b, s as V07ShotSlotView)) {
        pushHitUidRing(s as V07ShotSlotView, b.uid);
        if (spendPierce(s)) break;
        continue;
      }
      const ord = registry.ordnance[b.ordnanceKind];
      const minHitDamage = ord?.minHitDamageSub ?? 0;
      if (s.damageSub >= minHitDamage) {
        b.hpSub -= s.damageSub;
      }
      pushHitUidRing(s as V07ShotSlotView, b.uid);
      if (b.hpSub <= 0 && b.chainRadiusFx > 0) {
        // Intercepting a cluster bomblet safely chains and clears neighboring bomblets without harming pilots.
        detonateOrdnanceBlast(world, b, ord?.blastRadiusFx ?? 0, registry, 1, null, false);
      } else if (b.hpSub <= 0) {
        // Intercepted ordnance pays nothing.
        const bx = b.x;
        const by = b.y;
        const e = pushEvent(world.events, 'enemy_destroyed', world.tick, s.pilot);
        if (e !== null) {
          e.xFx = bx;
          e.yFx = by;
          e.chain = s.isBombShrapnel || s.isInterceptor ? 0 : s.weaponLevel;
        }
        freeSlot(bullets, i);
      }
      if (spendPierce(s)) break;
    }
  }
}

/**
 * Range falloff: full damage within `nearFx`, linearly down to `farBps` at `farFx`. Card damage shaping (distance
 * bands, post-bounce bonuses) happens after it in the handler's `hitDamageSub` (Refit v2).
 */
function applyFalloff(damageSub: number, s: PlayerShotSlot, registry: ContentRegistry): number {
  const dyFx =
    s.hardRangeCapFx > 0 && s.y <= s.originY - s.hardRangeCapFx + s.radiusFx
      ? s.hardRangeCapFx
      : absInt(s.originY - s.y);
  return rangeFalloffDamageSub(registry.weapons[s.weaponId].falloff, damageSub, dyFx);
}

/**
 * Deflects an outbound Kinetic Chakram disc off solid cover (blast wall, closed shutter, frontal guard arc,
 * or shot-blocking enemy) directly into its committed return sweep toward `shooter` (`ANGLE_DOWN` when not Alive),
 * rewinding to `(prevX, prevY)` so the disc never penetrates behind cover (D-083). The return flies at the card-adjusted
 * return speed whatever the outbound speed was, and `apexTicks = 0` marks a deflected disc catch-eligible immediately
 * on the next return tick (a point-blank deflection would otherwise fly past its pilot).
 */
function deflectOutboundChakram(
  tables: V07WeaponTables,
  shot: V07ShotSlotView,
  shooter: Readonly<PlayerState>,
  excludeUid: number,
): void {
  shot.x = shot.prevX;
  shot.y = shot.prevY;
  shot.returnPhase = 2;
  shot.apexTicks = 0;
  shot.hitUids.length = 0;
  if (excludeUid >= 0) pushHitUidRing(shot, excludeUid);
  aimCommittedReturn(shot, shooter, computeReturnSpeedFx(tables, shot));
}

/** Core V2 (e): the frontal guard arc of live boss part `partId`, when it owns one. */
function bossPartGuard(world: WorldState, registry: ContentRegistry, partId: string): BossGuardDef | null {
  const bossId = world.boss.bossId;
  if (bossId === null) return null;
  for (const part of registry.bosses[bossId].parts) {
    if (part.id === partId) return part.guard ?? null;
  }
  return null;
}

/** Core V2 (e): a hit arriving from (`fromXFx`, `fromYFx`) lies inside the part's `± halfAngleAng` guard arc. */
function guardHitsFromFront(e: EnemySlot, guard: BossGuardDef, fromXFx: number, fromYFx: number): boolean {
  let diff = (fxAtan2(fromYFx - e.y, fromXFx - e.x) - e.poseAngle1024) & 1023;
  if (diff >= 512) diff -= 1024;
  return absInt(diff) <= guard.halfAngleAng;
}

/** Iron Grit Trophy: boss hardpoint kills pay this bps of the part's Capacitor value. */
function ironGritCapacitorBps(registry: ContentRegistry, killer: PlayerState | null): number {
  if (killer === null) return BPS_ONE;
  const grit = registry.trophyBoons.trophy_iron_grit;
  return trophyBoonMagnitude(killer, grit.bit, grit) || BPS_ONE;
}

function bossHardpointDef(world: WorldState, registry: ContentRegistry, partId: string): BossPartDef | null {
  const bossId = world.boss.bossId;
  if (bossId === null) return null;
  for (const part of registry.bosses[bossId].parts) {
    if (part.id === partId) return part;
  }
  return null;
}

/** Resolves the live `OVERHAUL_BOSS_BUDGET_BPS` rail for `shooter` on boss-part damage. */
function applyBossBudget(world: WorldState, registry: ContentRegistry, shooter: PlayerState, dmg: number): number {
  return applyOverhaulBossBudget(shooter, world.tick, bossBudgetSubPerWindow(registry, shooter), dmg);
}

/** Scratch of `orderBossHits`: the boss slots one shot crosses this tick and where it enters each of them. */
const BOSS_HIT_ORDER = new Int32Array(BOSS_RESERVED_SLOTS);
const BOSS_HIT_ENTRY = new Int32Array(BOSS_RESERVED_SLOTS);

/** Signed Fx distance along the shot's path at which it enters the circle (negative = already inside at the start). */
function rayEntryFx(s: PlayerShotSlot, cx: number, cy: number, radiusFx: number): number {
  const dx = s.x - s.prevX;
  const dy = s.y - s.prevY;
  const fx = cx - s.prevX;
  const fy = cy - s.prevY;
  const r = s.radiusFx + radiusFx;
  const len = fxHypot(dx, dy);
  if (len === 0) return fxHypot(fx, fy) - r;
  const along = divTrunc(fx * dx + fy * dy, len);
  return along - intSqrt(r * r - (fx * fx + fy * fy - along * along));
}

/**
 * Fills `BOSS_HIT_ORDER` with the reserved boss slots `s` crosses this tick, nearest entry first (slot order on ties),
 * and returns their count. A fast shot then always meets a shield or shutter before the core behind it, whichever
 * slot each part happens to sit in.
 */
function orderBossHits(enemies: readonly EnemySlot[], s: PlayerShotSlot, activeBossCount: number): number {
  if (activeBossCount === 0) return 0;
  let count = 0;
  for (let b = 0; b < activeBossCount; b++) {
    const i = ACTIVE_BOSS_ENEMY_INDICES[b]!;
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0 || !shotHitsCircle(s, e.x, e.y, e.radiusFx)) continue;
    const entry = rayEntryFx(s, e.x, e.y, e.radiusFx);
    let k = count;
    while (k > 0 && BOSS_HIT_ENTRY[k - 1]! > entry) {
      BOSS_HIT_ENTRY[k] = BOSS_HIT_ENTRY[k - 1]!;
      BOSS_HIT_ORDER[k] = BOSS_HIT_ORDER[k - 1]!;
      k -= 1;
    }
    BOSS_HIT_ENTRY[k] = entry;
    BOSS_HIT_ORDER[k] = i;
    count += 1;
  }
  return count;
}

function stepShotsVsEnemies(world: WorldState, registry: ContentRegistry, ctx: V07ShotEmitterContext): void {
  const enemies = world.pools.enemies;
  const reservedSlots = BOSS_HIT_ORDER.length;
  let activeBossCount = 0;
  for (let i = 0; i < reservedSlots; i++) {
    const e = at(enemies, i);
    if (e.active && e.hpSub > 0) {
      ACTIVE_BOSS_ENEMY_INDICES[activeBossCount] = i;
      activeBossCount += 1;
    }
  }
  let activeNormalCount = 0;
  for (let i = reservedSlots; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (e.active && e.hpSub > 0 && e.leadInTicks === 0 && !enemyIntangible(e)) {
      ACTIVE_NORMAL_ENEMY_INDICES[activeNormalCount] = i;
      activeNormalCount += 1;
    }
  }
  const solidWallLive = hasLiveSolidWall(world);
  if (!solidWallLive && activeBossCount === 0 && activeNormalCount === 0) return;

  for (const s of world.pools.playerShots) {
    const shot = s as V07ShotSlotView;
    if (!shot.active || isSelfHittingPrimitive(shot)) continue;
    // Same-tick child isolation: `genDepth === 1` children activate strictly the tick after their spawn.
    if (!isShotActivated(shot, world.tick)) continue;
    const shooter = at(world.players, shot.pilot);
    const handler = WEAPON_BEHAVIORS[shooter.weaponId];
    const weaponDef = registry.weapons[shooter.weaponId];
    const isChakramDisc = shot.weaponId === 'wpn_chakram' && !shot.isShrapnel && !shot.moduleShot && !shot.isInterceptor;
    // A hovering disc only bites through Apex Saw (`CHAKRAM_BEHAVIOR.stepPilot`), never as an ordinary return hit.
    if (isChakramDisc && shot.returnPhase === 1) continue;
    // Core V2 (e): a materialized solid blast wall stops every shot except the Rail Cannon slug (D-083);
    // an outbound Kinetic Chakram deflects cleanly into its return sweep (rewound & re-aimed so it never
    // penetrates behind the wall), while a returning disc hitting a solid wall stops on the wall.
    if (solidWallLive && !shot.coreArmorBypass && solidWallBlocksSegment(world, shot.prevX, shot.prevY, shot.x, shot.y, shot.radiusFx)) {
      if (isChakramDisc && shot.returnPhase === 0) {
        deflectOutboundChakram(ctx.tables, shot, shooter, -1);
      } else {
        shot.active = false;
      }
      const block = pushEvent(world.events, 'boss_attack_cue', world.tick, shot.pilot);
      if (block !== null) {
        block.kind = 'wall_block';
        block.xFx = shot.x;
        block.yFx = shot.y;
      }
      continue;
    }
    // Ordnance-only interceptors (Point-Defense Drone) stop on walls, but never damage or get consumed by hulls or
    // boss parts.
    if (shot.isInterceptor) continue;

    const bossHits = orderBossHits(enemies, shot, activeBossCount);
    // Boss slots first in entry order (k < 0), then the live ordinary slots in ascending pool order.
    for (let k = -bossHits; k < activeNormalCount; k++) {
      const e = at(enemies, k < 0 ? BOSS_HIT_ORDER[bossHits + k]! : ACTIVE_NORMAL_ENEMY_INDICES[k]!);
      // v0.8 R1: spawn lead-in units are intangible until their authored spawn tick.
      // Core V2 (d): hidden / submerged parts and breach-cycle units never absorb shots (the shot flies on).
      if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e) || shot.hitUids.includes(e.uid)) continue;
      // Bomb shrapnel and Overhaul shards / orbiters deal strictly 0 damage to boss parts.
      if ((shot.isBombShrapnel || shot.isShrapnel) && e.bossPartId !== null) continue;
      if (!shotHitsCircle(shot, e.x, e.y, e.radiusFx)) continue;

      // Closed shutter bunkers/boss turret shutters deflect shots with 0 damage and metallic armor clink.
      if (!isBossCoreUid(world.boss, e.uid) && !e.shutterOpen) {
        const deflect = pushEvent(world.events, 'enemy_hit', world.tick, shot.pilot);
        if (deflect !== null) {
          deflect.armored = true;
          deflect.weapon = weaponDef.id;
          deflect.xFx = shot.x;
          deflect.yFx = shot.y;
          deflect.chain = shot.weaponLevel;
          deflect.value = e.uid;
        }
        const clang = pushEvent(world.events, 'boss_attack_cue', world.tick, shot.pilot);
        if (clang !== null) {
          clang.kind = 'shutter_clang';
          clang.xFx = shot.x;
          clang.yFx = shot.y;
        }
        if (isChakramDisc) {
          if (shot.returnPhase === 0) {
            deflectOutboundChakram(ctx.tables, shot, shooter, e.uid);
          } else {
            // A returning disc stops on cover, as it does on a solid wall.
            shot.active = false;
          }
          break;
        }
        shot.pierceRemaining = 0;
        pushHitUidRing(shot, e.uid);
        if (spendPierce(shot)) break;
        continue;
      }

      const wasAlive = e.hpSub > 0;
      // Module shots (Hijack wingman) hit flat and never run the weapon's card hooks.
      let dmg = shot.moduleShot ? shot.damageSub : applyFalloff(shot.damageSub, shot, registry);
      if (!shot.moduleShot) {
        dmg = handler.hitDamageSub(ctx, shooter, shot, e, dmg);
        // Co-op: the partner's cards may amplify this shot (Overhauls v3 `partnerHitDamageSub`).
        const ally = at(world.players, shot.pilot === 0 ? 1 : 0);
        if (ally.active && ally.upgradeMask !== 0) {
          const allyHook = WEAPON_BEHAVIORS[ally.weaponId].partnerHitDamageSub;
          if (allyHook !== undefined) dmg = allyHook(ctx, ally, shot, e, dmg);
        }
        // Overhaul boss condition (D-076): the hit's condition level moves the build target from its floor to its peak.
        if (e.bossPartId !== null && shot.upgradeMask !== 0) dmg = overhaulBossConditionDamageSub(ctx, handler, shooter, shot, e, dmg);
      }

      // Core V2 (e): a shot-blocking part stops even a `bossPartPierce` slug; the Rail Cannon slug walks through it.
      // Kinetic Chakram discs deflect / rebound instead of despawning.
      if (e.blocksShots && !shot.coreArmorBypass && !shot.moduleShot && !isChakramDisc) shot.pierceRemaining = 0;
      // Core V2 (e): directional frontal guard arc. `absorb` eats the hit; `reflect` also answers with a
      // rate-limited counter shot. Rail Cannon slugs ignore guards and keep their full damage.
      if (e.bossPartId !== null && !shot.coreArmorBypass && !shot.moduleShot) {
        const guard = bossPartGuard(world, registry, e.bossPartId);
        if (guard !== null && guardHitsFromFront(e, guard, shot.prevX, shot.prevY)) {
          if (guard.kind === 'reflect') {
            const cooldown = maxInt(1, guard.cooldownTicks ?? 60);
            if (world.tick - e.lastReflectTick >= cooldown) {
              e.lastReflectTick = world.tick;
              if (guard.counterAttack !== undefined) {
                fireEnemyVolleyAt(world, e.uid, e.x, e.y, shooter.x, shooter.y, guard.counterAttack);
              }
              const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
              if (cue !== null) {
                cue.kind = 'guard_reflect';
                cue.xFx = e.x;
                cue.yFx = e.y;
                cue.value = e.uid;
              }
            }
          }
          const clink = pushEvent(world.events, 'enemy_hit', world.tick, shot.pilot);
          if (clink !== null) {
            clink.armored = true;
            clink.weapon = weaponDef.id;
            clink.xFx = shot.x;
            clink.yFx = shot.y;
            clink.chain = shot.weaponLevel;
            clink.value = e.uid;
          }
          if (isChakramDisc) {
            if (shot.returnPhase === 0) {
              deflectOutboundChakram(ctx.tables, shot, shooter, e.uid);
            } else {
              shot.active = false;
            }
            break;
          }
          shot.pierceRemaining = 0;
          pushHitUidRing(shot, e.uid);
          if (spendPierce(shot)) break;
          continue;
        }
      }
      if (e.bossPartId === null) {
        // Core V2 (3)(4): relay shields and open frontal stance armor scale the hit; a reflector stance answers.
        dmg = scaleBps(dmg, enemyIncomingDamageBps(world, registry, e, shot.prevX, shot.prevY));
        // The counter's 48 px point-blank suppression is measured from the shooter's firing origin; the shot's own
        // approach point (one step back along its velocity) still decides the frontal arc.
        const counter = reflectorAnswers(
          world,
          registry,
          e,
          shot.prevX,
          shot.prevY,
          shot.fireOwnerX >= 0 ? shot.fireOwnerX : shooter.x,
          shot.fireOwnerY >= 0 ? shot.fireOwnerY : shooter.y,
        );
        if (counter !== null) fireEnemyVolleyAt(world, e.uid, e.x, e.y, shooter.x, shooter.y, counter);
      } else if (world.boss.duelPunishTicks > 0) {
        // Core V2 (a): the duel punish window takes × `punishDamageMult` on every boss part.
        dmg = scaleBps(dmg, world.boss.duelPunishMultBps);
      }

      let armored = false;
      // Rail Cannon slug (D-072): an armored core takes the full hit and the slug keeps piercing.
      const coreDmg = shot.coreArmorBypass ? null : armoredCoreDamage(world, e, dmg, registry);
      if (coreDmg !== null) {
        // Armored core: `coreArmorMultBps` damage (NEVER bypassed by armorPenBps!) and pierce stops here.
        dmg = coreDmg;
        armored = true;
        if (!isChakramDisc) shot.pierceRemaining = 0;
      } else if (e.armorBps > 0) {
        const pen = shot.weaponId === 'wpn_flame' ? lanceArmorPenBps(ctx.tables, shot, e) : shot.armorPenBps;
        const effectiveArmor = effectiveEnemyArmorBps(e, pen);
        dmg = scaleBps(dmg, BPS_ONE - effectiveArmor);
      }
      // Stop pierce on any boss part so innate pierce shreds waves without double-hitting stacked turrets.
      if (e.bossPartId !== null) {
        // Breach / Rail Cannon slugs pass through `bossPartPierce` boss parts before a part stops them.
        if (!isChakramDisc) {
          if (shot.bossPartPierce > 0) shot.bossPartPierce -= 1;
          else shot.pierceRemaining = 0;
        }
        // Overhaul boss calibration: the volley realizes exactly T(mask) × the bare tier on this part (mask 0 = ×1).
        if (shot.upgradeMask !== 0) dmg = scaleBps(dmg, overhaulBossHitScaleBps(registry, handler, shooter, shot, e, shot.firedFocused));
        // One boss budget per slug: after its first part, a slug only carries the overkill that part could not absorb.
        if (shot.bossCarrySub >= 0) dmg = minInt(dmg, shot.bossCarrySub);
        dmg = applyBossBudget(world, registry, shooter, dmg);
        if (dmg <= 0) {
          // Rail exhausted: the impact lands as a 0-damage clink without consuming the target for later ticks. A slug
          // with no overkill left clinks each part it passes once.
          if (shot.bossCarrySub === 0 || isChakramDisc) pushHitUidRing(shot, e.uid);
          const clink = pushEvent(world.events, 'enemy_hit', world.tick, shot.pilot);
          if (clink !== null) {
            clink.armored = true;
            clink.xFx = shot.x;
            clink.yFx = shot.y;
            clink.value = e.uid;
          }
          if (isChakramDisc) {
            if (shot.returnPhase === 0) {
              if (e.blocksShots) {
                deflectOutboundChakram(ctx.tables, shot, shooter, e.uid);
              } else {
                enterApexHover(ctx, shooter, shot);
              }
              break;
            }
            if (e.blocksShots) {
              shot.active = false;
              break;
            }
            continue;
          }
          if (spendPierce(shot)) break;
          continue;
        }
      }

      // One boss budget per slug: after its first part, a slug only carries the overkill that part could not absorb
      // (D-032) — except a Rail Cannon slug (D-072 / D-083) and an outbound Kinetic Chakram disc (45% out + 55% back).
      if (e.bossPartId !== null && !(isChakramDisc && shot.returnPhase === 0) && !(shot.coreArmorBypass && e.blocksShots && dmg < e.hpSub)) {
        shot.bossCarrySub = maxInt(0, dmg - e.hpSub);
      }
      e.hpSub -= dmg;
      e.lastHitSource = shot.isBombShrapnel ? 'bomb_shrapnel' : (shot.isShrapnel || shot.genDepth > 0) ? 'splash' : 'shot';
      e.lastHitPilot = shot.pilot;
      const killed = wasAlive && recordLethalHit(world, e, shooter, shot.isBombShrapnel ? 0 : shot.weaponLevel);
      pushHitUidRing(shot, e.uid);
      const hit = pushEvent(world.events, 'enemy_hit', world.tick, shot.pilot);
      if (hit !== null) {
        hit.armored = armored;
        hit.weapon = weaponDef.id;
        hit.xFx = shot.x;
        hit.yFx = shot.y;
        hit.chain = shot.weaponLevel;
        hit.value = e.uid;
      }

      if (shot.moduleShot) {
        if (spendPierce(shot)) break;
        continue;
      }
      const wasOutboundChakram = isChakramDisc && shot.returnPhase === 0;
      // Overhaul impact hooks (splash, anchors); a consumed primary stops here. An outbound disc on
      // shot-blocking cover deflects below instead: the hook would park it in an apex hover inside the shield.
      if (!(wasOutboundChakram && e.blocksShots)) {
        handler.onShotHit(ctx, shooter, shot, e, dmg);
      } else if (dmg > 0) {
        shot.pierceRemaining = minInt(shot.pierceRemaining, 98);
      }
      if (!shot.active) break;
      // First-lethal-hit kill attribution (non-boss targets only, exactly once).
      if (killed && e.bossPartId === null) handler.onShotKill(ctx, shooter, shot, e, dmg);
      // Kinetic Chakram boomerang turnaround on boss parts / shot-blocking walls instead of despawning.
      if (isChakramDisc && (e.bossPartId !== null || e.blocksShots)) {
        if (wasOutboundChakram) {
          if (shot.returnPhase === 0) {
            if (e.bossPartId !== null && !e.blocksShots) {
              enterApexHover(ctx, shooter, shot);
            } else {
              deflectOutboundChakram(ctx.tables, shot, shooter, e.uid);
            }
          }
          break;
        }
        if (e.blocksShots) {
          shot.active = false;
          break;
        }
        continue;
      }
      if (spendPierce(shot)) break;
    }
  }
}

function stepHazardsAndBurn(world: WorldState, ctx: V07ShotEmitterContext): void {
  const enemies = world.pools.enemies;
  // Scroll active ground napalm zones with terrain and refresh per-enemy burn (max DPS wins, never stacked).
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== 'napalm') continue;
    if (h.remainingTicks < h.maxTicks) h.y += world.timeline.scrollSpeedFx;
    const zonePilot: 0 | 1 = h.pilot === 1 ? 1 : 0;
    for (const e of enemies) {
      // A submerged / hidden unit is under the surface: napalm never ignites it.
      if (!e.active || e.hpSub <= 0 || enemyIntangible(e) || e.layer !== 'ground' || e.bossPartId !== null || !e.shutterOpen || e.leadInTicks > 0) continue;
      if (!fxWithinRadius(h.x, h.y, e.x, e.y, h.radiusFx + e.radiusFx)) continue;
      if (e.burnTicks <= 0 || h.damageSub > e.burnDpsSub) {
        e.burnDpsSub = h.damageSub;
        e.burnPilot = zonePilot;
      }
      // A weaker crater never prolongs a stronger burn.
      if (h.damageSub >= e.burnDpsSub && h.remainingTicks > e.burnTicks) e.burnTicks = h.remainingTicks;
    }
  }

  for (const e of enemies) {
    if (!e.active || e.hpSub <= 0 || e.burnTicks <= 0) continue;
    if (e.bossPartId !== null) {
      e.burnTicks = 0;
      e.burnDpsSub = 0;
      continue;
    }
    // Submerged / hidden: intangible to burn damage, and going under puts the fire out.
    if (enemyIntangible(e)) {
      e.burnTicks = 0;
      e.burnDpsSub = 0;
      continue;
    }
    if (!e.shutterOpen) {
      e.burnTicks -= 1;
      if (e.burnTicks <= 0) e.burnDpsSub = 0;
      continue;
    }
    const burner = at(world.players, e.burnPilot);
    let burnDmg = divTrunc(e.burnDpsSub, TICK_HZ);
    if (e.armorBps > 0) {
      burnDmg = scaleBps(burnDmg, BPS_ONE - effectiveEnemyArmorBps(e, 0));
    }
    e.hpSub -= burnDmg;
    e.lastHitSource = 'burn';
    e.lastHitPilot = burner.pilot;
    e.burnTicks -= 1;
    if (e.burnTicks <= 0) e.burnDpsSub = 0;
    if (recordLethalHit(world, e, burner, 0)) {
      // Refit v2 burn-kill hook (White Heat fireballs), before `settleKills` frees the slot.
      WEAPON_BEHAVIORS[burner.weaponId].onBurnKill?.(ctx, burner, e);
    }
  }
}

function hasOtherLivingOrDormantCore(world: WorldState, deadCoreUid: number, registry: ContentRegistry): boolean {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (slot.active && slot.bossPartId !== null && slot.uid !== deadCoreUid && isBossCoreUid(boss, slot.uid) && slot.hpSub > 0) {
      return true;
    }
  }
  const bossDef = boss.bossId === null ? undefined : registry.bosses[boss.bossId];
  if (bossDef !== undefined) {
    for (const part of bossDef.parts) {
      // Later forms swap in whole through `advanceBossForm`: only the active form's sleeping cores keep it standing.
      if (part.role === 'core' && partForm(bossDef, part) === boss.formIndex && (part.activeFromPhase ?? 0) > boss.phaseIndex) return true;
    }
  }
  return false;
}

function isBossDyingThisTick(world: WorldState, registry: ContentRegistry): boolean {
  const boss = world.boss;
  if (boss.defeated || boss.timedOut) return true;
  if (!boss.active || boss.bossId === null) return false;
  const bossDef = registry.bosses[boss.bossId];
  // Clearing any form but the last swaps the next one in: the boss is not dying.
  if (bossDef === undefined || boss.formIndex + 1 < boss.formCount) return false;
  let totalCoreDefs = 0;
  for (const part of bossDef.parts) {
    if (part.role === 'core' && partForm(bossDef, part) === boss.formIndex) {
      totalCoreDefs += 1;
      if ((part.activeFromPhase ?? 0) > boss.phaseIndex) return false;
    }
  }
  if (totalCoreDefs === 0 || boss.coreUids.length < totalCoreDefs) return false;
  const enemies = world.pools.enemies;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (slot.active && slot.bossPartId !== null && isBossCoreUid(boss, slot.uid) && slot.hpSub > 0) {
      return false;
    }
  }
  return true;
}

/**
 * Spawns one Threat Rank >= 2 close-range-safe revenge bullet obeying ALL 7 Hard Safeguards:
 *  1. Standard recyclable bullet (`isBoss: false`, `ordnanceKind: 'none'`, `grazeEligible: true`, `speedFx <= 410`).
 *  2. Caller enforces world-global `<= 4` revenge bullets per tick.
 *  3. Suppressed for bombs, bomb shrapnel, arc, ram and secondary Overhaul kills (splash, burn, shockwave).
 *  4. Suppressed during `sectorClearInvuln` (`sectorClearGraceTicks > 0`).
 *  5. Universal `r < 72 px` distance backstop from ANY active alive player.
 *  6. Never spawned by boss parts (`bossPartId === null`) or during boss death purge.
 *  7. Never Threat-scaled (plain authored speed; exempt from `bulletSpeedBps`).
 */
function trySpawnRevengeBullet(world: WorldState, e: EnemySlot): boolean {
  if (e.bossPartId !== null) return false;
  if (world.timeline.sectorClearInvuln || world.timeline.sectorClearGraceTicks > 0) return false;
  if (
    e.lastHitSource === 'bomb' ||
    e.lastHitSource === 'bomb_shrapnel' ||
    e.lastHitSource === 'arc' ||
    e.lastHitSource === 'ram' ||
    e.lastHitSource === 'splash' ||
    e.lastHitSource === 'burn' ||
    e.lastHitSource === 'shockwave'
  ) {
    return false;
  }
  if (e.x < 0 || e.x > PLAYFIELD_W_FX || e.y < 0 || e.y > PLAYFIELD_H_FX) return false;

  let target: PlayerState | null = null;
  let bestDistSq = 0;
  for (const pl of world.players) {
    if (!pl.active || pl.status !== 'Alive') continue;
    const dx = pl.x - e.x;
    const dy = pl.y - e.y;
    const dSq = dx * dx + dy * dy;
    if (dSq < REVENGE_MIN_PLAYER_DIST_FX * REVENGE_MIN_PLAYER_DIST_FX) return false;
    if (target === null || dSq < bestDistSq) {
      target = pl;
      bestDistSq = dSq;
    }
  }
  if (target === null) return false;

  const idx = allocEnemyBullet(world);
  if (idx === -1) return false;
  const b = at(world.pools.enemyBullets, idx);
  const vel = fxAimVelocityInto(target.x - e.x, target.y - e.y, REVENGE_BULLET_SPEED_FX, COMBAT_AIM_A);
  b.x = e.x;
  b.y = e.y;
  b.vx = vel.vx;
  b.vy = vel.vy;
  b.radiusFx = REVENGE_BULLET_RADIUS_FX;
  b.lengthFx = 0;
  b.damageSub = REVENGE_BULLET_DAMAGE_SUB;
  b.shape = 'orb';
  b.ordnanceKind = 'none';
  b.sourceEnemyUid = e.uid;
  b.isBoss = false;
  b.isBeam = false;
  b.logicalBeamId = -1;
  b.telegraphTicks = 0;
  b.grazeEligible = true;
  b.maxAgeTicks = REVENGE_BULLET_MAX_AGE_TICKS;
  b.angleAng = fxAtan2(target.y - e.y, target.x - e.x) & (FULL_TURN_ANG - 1);
  return true;
}

/**
 * Resolves a `GuaranteedDropKind` under the active Threat Rank / Arcade Pure rules
 * (Zeppelin crates downgrade to `medal_cache` in Arcade Pure or if a Threat Rank disables crates).
 */
function resolveGuaranteedDropKind(world: WorldState, drop: GuaranteedDropKind, registry: ContentRegistry): GuaranteedDropKind {
  if (drop === 'retrofit_crate' && (world.rules.arcadePure || !threatRankDef(registry, world.rules.threatRank).zeppelinCratesEnabled)) {
    return 'medal_cache';
  }
  return drop;
}

/**
 * Spawns all pickups produced by a single kill event: non-medal guaranteed drops (`power` / `bomb` /
 * `retrofit_crate`) spawn individually via `spawnPickup`, while every medal from `medal_cache` and
 * `medalCount` is laid out as one deterministic non-overlapping cluster biased laterally off the
 * credited pilot's shot axis.
 */
function spawnKillDrops(
  world: WorldState,
  x: number,
  y: number,
  guaranteedDrop: GuaranteedDropKind | null,
  medalCount: number,
  formationBonusDrop: GuaranteedDropKind | null,
  creditPilot: 0 | 1 | -1,
  registry: ContentRegistry,
): void {
  let totalMedals = medalCount;
  if (guaranteedDrop !== null) {
    const kind = resolveGuaranteedDropKind(world, guaranteedDrop, registry);
    if (kind === 'medal_cache') totalMedals += MEDAL_CACHE_COUNT;
    else spawnPickup(world, kind, x, y, 0);
  }
  if (formationBonusDrop !== null) {
    const kind = resolveGuaranteedDropKind(world, formationBonusDrop, registry);
    if (kind === 'medal_cache') totalMedals += MEDAL_CACHE_COUNT;
    else spawnPickup(world, kind, x, y, 0);
  }
  if (totalMedals > 0) {
    spawnPickupCluster(world, 'medal', totalMedals, x, y, 0, creditPilot);
  }
}

/**
 * Sympathetic detonation of every mount still welded to hull `parent`: the pod pays its own score,
 * Capacitor, drops and explosion, but is never a pilot kill and never touches boss hardpoint accounting.
 */
function cascadeDestroyLinkedTurrets(world: WorldState, parent: EnemySlot, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  for (let j = 0; j < enemies.length; j++) {
    const turret = at(enemies, j);
    if (!turret.active || turret.bossPartId !== null || turret.parentEnemyUid !== parent.uid) continue;
    // Shot down on this same tick: its own kill settles later in this pass, with the shooter's full credit.
    if (turret.hpSub <= 0) continue;
    cancelBeamsForSource(world, turret.uid);
    takePendingKillWeaponLevel(world, turret.uid);
    if (!turret.coopOnly) addScore(world, turret.scoreValue, registry);
    addScore(world, turret.score, registry);
    if (turret.lastHitSource !== 'ram') creditKillCapacitor(world, turret.capacitorValue);
    const creditPilot = turret.lastHitPilot >= 0 ? turret.lastHitPilot : parent.lastHitPilot;
    spawnKillDrops(world, turret.x, turret.y, turret.guaranteedDrop, turret.medalCount, null, creditPilot, registry);
    const ev = pushEvent(world.events, 'enemy_destroyed', world.tick);
    if (ev !== null) {
      ev.size = turret.explosionSize;
      ev.kind = turret.layer;
      ev.xFx = turret.x;
      ev.yFx = turret.y;
    }
    freeSlot(enemies, j);
  }
}

/**
 * Salvage Rig drop: a holder's air kills and ground kills with max HP ≥ 200 leave a shield cell worth 1.5× the kill's
 * Capacitor (`capacitorValue`, already trophy-scaled on boss hardpoints). Ram kills pay nothing.
 */
function spawnSalvageCell(world: WorldState, e: EnemySlot, capacitorValue: number): void {
  const prm = SYSTEM_MODULE_PARAMS;
  if (e.lastHitPilot < 0 || e.lastHitSource === 'ram' || capacitorValue <= 0) return;
  if (!hasSystemFlag(at(world.players, e.lastHitPilot), SYS_FLAG.SALVAGE_RIG)) return;
  if (e.layer !== 'air' && e.maxHpSub < prm.salvageHeavyGroundMinHpSub) return;
  spawnPickup(world, 'shield_cell', e.x, e.y, scaleBps(capacitorValue, prm.salvageCellBps));
}

/** Ordinary kills share one payout. Only the killer can trigger a cell drop or close air support. */
function settleKillCapacitor(world: WorldState, registry: ContentRegistry, e: EnemySlot): void {
  if (e.lastHitSource === 'ram' || e.capacitorValue <= 0) return;
  const killer = e.lastHitPilot < 0 ? null : at(world.players, e.lastHitPilot);
  spawnSalvageCell(world, e, e.capacitorValue);
  if (
    killer === null ||
    registry.weaponPlanes[killer.weaponId].chassisRule !== 'close_air_support' ||
    !fxWithinRadius(killer.x, killer.y, e.x, e.y, SHRIKE_CLOSE_AIR_RADIUS_FX)
  ) {
    creditKillCapacitor(world, e.capacitorValue);
    return;
  }
  if (fxWithinRadius(killer.x, killer.y, e.x, e.y, SHRIKE_CLOSE_AIR_DOUBLE_RADIUS_FX)) {
    creditKillCapacitor(world, e.capacitorValue, killer);
    return;
  }
  // Pay the outer band in one credit so rate scaling and full-shield overflow round only once.
  for (const pl of world.players) {
    if (hasSystemFlag(pl, SYS_FLAG.SALVAGE_RIG)) continue;
    if (pl === killer) creditCapacitor(world, pl, scaleBps(e.capacitorValue, SHRIKE_CLOSE_AIR_KILL_CAP_BPS), 'close_kill');
    else creditCapacitor(world, pl, e.capacitorValue, 'kill');
  }
}

function settleKills(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  const boss = world.boss;
  let brokenGroupsMask = 0;
  let brokenGroupsOverflow: number[] | null = null;
  const revengeEnabled =
    threatRankDef(registry, world.rules.threatRank).revengeBullets &&
    !world.timeline.sectorClearInvuln &&
    world.timeline.sectorClearGraceTicks === 0 &&
    !isBossDyingThisTick(world, registry);
  let revengeSpawnedThisTick = 0;
  // Fixpoint sweep: a death-AoE can drop a lower-index enemy to 0 HP after this pass has already gone
  // past it. Re-sweep while any slot was freed so every kill settles on this very tick (bounded by the
  // pool size: every further pass frees at least one slot, or is the last one).
  let settledAny = true;
  for (let pass = 0; settledAny && pass < enemies.length; pass++) {
    settledAny = false;
    for (let i = 0; i < enemies.length; i++) {
      const e = at(enemies, i);
      if (!e.active || e.hpSub > 0) continue;

      // Each settled kill pays the credited pilot once. The final core remains in the pool until boss outcome.
      const core = e.bossPartId !== null && isBossCoreUid(boss, e.uid);
      if (!core && e.lastHitPilot >= 0) extendSolarFlare(at(world.players, e.lastHitPilot), world.tick, e.bossPartId !== null);
      if (core) {
        // Leave the final core to `settleBossOutcome`; retire non-final cores in multi-core bosses
        // without ever counting a core as a dismantled hardpoint.
        if (!hasOtherLivingOrDormantCore(world, e.uid, registry)) {
          takePendingKillWeaponLevel(world, e.uid);
          continue;
        }
        const killWeaponLevel = takePendingKillWeaponLevel(world, e.uid);
        cancelBeamsForSource(world, e.uid);
        retireHeldOrdnanceOf(world, e.uid);
        // v0.8 D6: a non-final core breaking off is a boss part break.
        if (e.lastHitPilot >= 0) extendSolarFlare(at(world.players, e.lastHitPilot), world.tick, true);
        world.hitStopTicks = maxInt(world.hitStopTicks, BOSS_PART_BREAK_HITSTOP_TICKS);
        if (e.lastHitSource !== 'ram' && e.lastHitPilot >= 0) {
          creditKillCapacitor(world, e.capacitorValue);
          spawnSalvageCell(world, e, e.capacitorValue);
        }
        const ev = pushEvent(world.events, 'enemy_destroyed', world.tick);
        if (ev !== null) {
          ev.size = 'large';
          ev.kind = e.layer;
          ev.xFx = e.x;
          ev.yFx = e.y;
          ev.chain = killWeaponLevel;
        }
        freeSlot(enemies, i);
        settledAny = true;
        if (boss.coreUid === e.uid) {
          boss.coreUid = -1;
          for (let j = 0; j < BOSS_RESERVED_SLOTS; j++) {
            const other = at(enemies, j);
            if (other.active && other.bossPartId !== null && isBossCoreUid(boss, other.uid) && other.hpSub > 0) {
              boss.coreUid = other.uid;
              break;
            }
          }
        }
        continue;
      }

      if (e.bossPartId !== null) {
        takePendingKillWeaponLevel(world, e.uid);
        cancelBeamsForSource(world, e.uid);
        retireHeldOrdnanceOf(world, e.uid);
        const destroyedGroup = e.stateParam;
        boss.destroyedHardpoints += 1;
        world.hitStopTicks = maxInt(world.hitStopTicks, BOSS_PART_BREAK_HITSTOP_TICKS); // v0.8 D6
        addScore(world, BOSS_HARDPOINT_SCORE + e.scoreValue, registry);
        // Core V2 (f): regrowth arms while its pump lives; D-084 T3+ fires the break-revenge volley here.
        armBossPartRegrowth(world, registry, e.bossPartId);
        const brokenPart = bossHardpointDef(world, registry, e.bossPartId);
        if (brokenPart !== null) fireBossPartBreakRevenge(world, registry, brokenPart, e.x, e.y);
        if (e.lastHitSource !== 'ram' && e.lastHitPilot >= 0) {
          // Iron Grit Trophy: the killer's hardpoint kills pay extra Capacitor.
          const partCapacitor = scaleBps(e.capacitorValue, ironGritCapacitorBps(registry, at(world.players, e.lastHitPilot)));
          creditKillCapacitor(world, partCapacitor);
          spawnSalvageCell(world, e, partCapacitor);
        }
        const ev = pushEvent(world.events, 'boss_hardpoint_destroyed', world.tick);
        if (ev !== null) {
          ev.xFx = e.x;
          ev.yFx = e.y;
        }
        freeSlot(enemies, i);
        settledAny = true;
        let remainingInGroup = 0;
        for (let j = 0; j < BOSS_RESERVED_SLOTS; j++) {
          const part2 = at(enemies, j);
          if (
            part2.active &&
            part2.bossPartId !== null &&
            !isBossCoreUid(boss, part2.uid) &&
            part2.hpSub > 0 &&
            part2.stateParam === destroyedGroup
          ) {
            remainingInGroup += 1;
          }
        }
        // Do not emit `boss_armor_broken` while dormant staged hardpoints remain in the same armorGroup,
        // or when the destroyed armorGroup guards no core part (e.g. standalone rear turrets in armorGroup 1).
        let groupGuardsCore = false;
        const bossDef = boss.bossId === null ? undefined : registry.bosses[boss.bossId];
        if (bossDef !== undefined) {
          for (const candidate of bossDef.parts) {
            if (candidate.armorGroup !== destroyedGroup || partForm(bossDef, candidate) !== boss.formIndex) continue;
            if (candidate.role === 'core') {
              groupGuardsCore = true;
            } else if ((candidate.activeFromPhase ?? 0) > boss.phaseIndex) {
              remainingInGroup += 1;
            }
          }
        }
        if (remainingInGroup === 0 && groupGuardsCore) {
          let alreadyEmitted = false;
          if (destroyedGroup >= 0 && destroyedGroup < 31) {
            const bit = 1 << destroyedGroup;
            if ((brokenGroupsMask & bit) !== 0) {
              alreadyEmitted = true;
            } else {
              brokenGroupsMask |= bit;
            }
          } else {
            if (brokenGroupsOverflow === null) brokenGroupsOverflow = [];
            if (brokenGroupsOverflow.includes(destroyedGroup)) {
              alreadyEmitted = true;
            } else {
              brokenGroupsOverflow.push(destroyedGroup);
            }
          }
          if (!alreadyEmitted) {
            const broken = pushEvent(world.events, 'boss_armor_broken', world.tick);
            if (broken !== null) {
              broken.xFx = boss.x;
              broken.yFx = boss.y;
              broken.value = destroyedGroup;
            }
          }
        }
        continue;
      }

      cancelBeamsForSource(world, e.uid);
      // Core V2 death payloads: relay stagger (3), split-on-death ordnance (5) and destructible prop triggers (7).
      if (e.enemyId !== null) {
        staggerShieldRelayRecipients(world, registry, e);
        spawnSplitOnDeath(world, registry, e);
        const trigger = registry.enemies[e.enemyId].onDeathTrigger;
        if (trigger !== undefined) {
          triggerStageOnDeath(world, trigger, e.x, e.y, e.lastHitPilot === 1 ? 1 : 0);
        }
      }
      if (!e.coopOnly) addScore(world, e.scoreValue, registry);
      addScore(world, e.score, registry);
      settleKillCapacitor(world, registry, e);
      if (revengeEnabled && revengeSpawnedThisTick < REVENGE_MAX_PER_TICK) {
        if (trySpawnRevengeBullet(world, e)) revengeSpawnedThisTick += 1;
      }
      const killWeaponLevel = takePendingKillWeaponLevel(world, e.uid);
      // v0.8 D6: heavy (large-explosion) kills land with a 2-tick hit-stop.
      if (e.explosionSize === 'large') world.hitStopTicks = maxInt(world.hitStopTicks, HEAVY_KILL_HITSTOP_TICKS);
      const ev = pushEvent(world.events, 'enemy_destroyed', world.tick);
      if (ev !== null) {
        ev.size = e.explosionSize;
        ev.kind = e.layer;
        ev.xFx = e.x;
        ev.yFx = e.y;
        ev.chain = killWeaponLevel;
      }
      // v0.6 Squadron-Wipe Bonus: the last member of a fully spawned formation to fall with zero escapes banks
      // the bonus and drops the wave's `formationBonusDrop` right here.
      let formationBonusDrop: GuaranteedDropKind | null = null;
      if (e.formationId > 0 && recordFormationKill(world.timeline, e.formationId)) {
        addScore(world, SQUADRON_WIPE_BONUS_SCORE, registry);
        formationBonusDrop = e.formationDrop ?? 'medal_cache';
        const wiped = pushEvent(world.events, 'squadron_wiped', world.tick);
        if (wiped !== null) {
          wiped.xFx = e.x;
          wiped.yFx = e.y;
          wiped.value = SQUADRON_WIPE_BONUS_SCORE;
        }
      }
      spawnKillDrops(world, e.x, e.y, e.guaranteedDrop, e.medalCount, formationBonusDrop, e.lastHitPilot, registry);
      freeSlot(enemies, i);
      settledAny = true;
      // Linked turret mounts detonate with their hull.
      cascadeDestroyLinkedTurrets(world, e, registry);
    }
  }
}

/**
 * Core V2 (f): a mine held in a boss claw is destructible by any player shot. Destroying it detonates the mine
 * for × `GRAB_ORDNANCE_SHOT_MULT` (3) of its `damageSub` on the holder, credited to the shooter outside the bomb cap,
 * and staggers the claw (`staggerOrdnanceHolder`). The mine soaks shots across the whole grappler grip
 * (`HELD_ORDNANCE_SHOT_RADIUS_FX`), so every shot that would reach the holder part reaches the mine first.
 * This is the single interception path for held ordnance, and a detonated mine is gone before any other (piercing)
 * shot can reach it, so one mine always detonates exactly once.
 */
function stepShotsVsHeldOrdnance(world: WorldState, registry: ContentRegistry): void {
  const bullets = world.pools.enemyBullets;
  const shots = world.pools.playerShots;
  retireOrphanedHeldOrdnance(world);
  let solidWallChecked = false;
  let solidWallLive = false;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    const b = at(bullets, i);
    if (!b.active || b.heldByEnemyUid < 0 || b.ordnanceKind === 'none') continue;
    if (!solidWallChecked) {
      solidWallLive = hasLiveSolidWall(world);
      solidWallChecked = true;
    }
    for (let j = 0; j < shots.length; j++) {
      const shot = at(shots, j) as V07ShotSlotView;
      if (!shot.active || shot.isInterceptor || shot.isBombShrapnel || shot.isShrapnel || isSelfHittingPrimitive(shot)) continue;
      // A hovering disc only bites through Apex Saw, as in `stepShotsVsEnemies`.
      if (shot.weaponId === 'wpn_chakram' && !shot.moduleShot && shot.returnPhase === 1) continue;
      if (!isShotActivated(shot, world.tick) || shot.hitUids.includes(b.uid)) continue;
      if (!shotHitsCircle(shot, b.x, b.y, HELD_ORDNANCE_SHOT_RADIUS_FX)) continue;
      // A solid blast wall stops the shot here exactly as it does in `stepShotsVsEnemies`.
      if (solidWallLive && !shot.coreArmorBypass && solidWallBlocksSegment(world, shot.prevX, shot.prevY, shot.x, shot.y, shot.radiusFx)) continue;
      b.hpSub -= shot.damageSub;
      pushHitUidRing(shot, b.uid);
      const hit = pushEvent(world.events, 'enemy_hit', world.tick, shot.pilot);
      if (hit !== null) {
        hit.xFx = b.x;
        hit.yFx = b.y;
        hit.value = b.uid;
      }
      if (b.hpSub > 0) {
        // The intact mine soaks the shot: it never carries through into the claw on the same hit.
        pushHitUidRing(shot, b.heldByEnemyUid);
        spendPierce(shot);
        continue;
      }
      detonateOrdnanceBlast(
        world,
        b,
        registry.ordnance[b.ordnanceKind]?.blastRadiusFx ?? 0,
        registry,
        GRAB_ORDNANCE_SHOT_MULT,
        at(world.players, shot.pilot),
        false,
      );
      // The mine is gone: this shot pays its pierce and no other shot reaches the round again this tick.
      spendPierce(shot);
      break;
    }
  }
}

/**
 * Core V2 (f) Friendly-Fire Rail Bait: every live (non-telegraphing) beam authored `friendlyFire` damages each boss
 * part its capsule crosses (never its own emitter part, never through a solid blast wall) for ×
 * `FRIENDLY_FIRE_BOSS_PART_MULT_BPS` of its own damage, so baiting a boss rail across its own portcullis or carriage
 * pays a real chunk. The damage is credited to the nearest Alive pilot as ordinary player damage (Overhaul budget
 * rail applies, the Smart Bomb cap never does).
 */
export function stepFriendlyFireBeams(world: WorldState, registry: ContentRegistry): void {
  const boss = world.boss;
  if (!boss.active || boss.bossId === null) return;
  const bullets = world.pools.enemyBullets;
  const enemies = world.pools.enemies;
  let solidWallChecked = false;
  let solidWallLive = false;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    const b = at(bullets, i);
    if (!b.active || !b.isBeam || !b.friendlyFire || b.telegraphTicks > 0 || b.ageTicks <= 0) continue;
    if (!solidWallChecked) {
      solidWallLive = hasLiveSolidWall(world);
      solidWallChecked = true;
    }
    const endX = b.x + fxMul(fxCos(b.angleAng), b.lengthFx);
    const endY = b.y + fxMul(fxSin(b.angleAng), b.lengthFx);
    for (let j = 0; j < BOSS_RESERVED_SLOTS; j++) {
      const e = at(enemies, j);
      if (!e.active || e.hpSub <= 0 || e.bossPartId === null || enemyIntangible(e)) continue;
      // The emitting part is never hit by its own beam.
      if (e.uid === b.sourceEnemyUid || e.uid === b.secondarySourceEnemyUid) continue;
      if (fxWithinRadius(b.x, b.y, e.x, e.y, e.radiusFx)) continue;
      if (!fxSegmentHitsCircle(b.x, b.y, endX, endY, e.x, e.y, b.radiusFx + e.radiusFx)) continue;
      // Solid blast walls cut friendly-fire beams before they reach the part.
      if (solidWallLive && solidWallBlocksSegment(world, b.x, b.y, e.x, e.y, b.radiusFx)) continue;
      const shooter = nearestAlivePilot(world, e.x, e.y);
      if (shooter === null) continue;
      const res = secondaryDamage(world, e, scaleBps(b.damageSub, FRIENDLY_FIRE_BOSS_PART_MULT_BPS), 'shot', registry, shooter, 0);
      if (!res.applied) continue;
      const hit = pushEvent(world.events, 'enemy_hit', world.tick, shooter.pilot);
      if (hit !== null) {
        hit.armored = res.armored;
        hit.xFx = e.x;
        hit.yFx = e.y;
        hit.value = e.uid;
        hit.kind = 'friendly_fire';
      }
    }
  }
}

export function stepPlayerDamageAndKills(world: WorldState, registry: ContentRegistry, ctx: V07ShotEmitterContext): void {
  stepOrdnanceIntercepts(world, registry, ctx);
  stepShotsVsHeldOrdnance(world, registry);
  stepShotsVsEnemies(world, registry, ctx);
  stepHazardsAndBurn(world, ctx);
  settleKills(world, registry);
}
