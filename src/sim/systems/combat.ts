/**
 * Combat resolution (canonical Steps 6-9): bombs & deathbombs (chassis + Warhead modules),
 * core-hitbox collisions with the shield-shatter breaker, co-op rescue beacons, the 16-slot
 * live-safe graze ring, player-shot damage / Overhaul hooks / kill settlement, and the live
 * `V07ShotEmitterContext` the weapon behaviors drive (`secondaryDamage`, non-boss splash,
 * burn, armor shred, arc chain, ordnance cutting) with the `OVERHAUL_BOSS_BUDGET_BPS` rail.
 */
import type { BossGuardDef, BossPartDef, ContentRegistry, GuaranteedDropKind } from '@content/types';
import {
  BEAM_GRAZE_COOLDOWN_TICKS,
  BEAM_GRAZE_RING_SLOTS,
  BOMB_FRAG_GRAZE_DIRECT,
  BOMB_HITSTOP_TICKS,
  BOMB_MAX_HOLD_TICKS,
  BOMB_POST_BLAST_IFRAMES_TICKS,
  BOSS_BOMB_DAMAGE_COOLDOWN_TICKS,
  BOSS_CORE_ARMOR_MULT_BPS,
  BOSS_PART_BREAK_HITSTOP_TICKS,
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  CAPACITOR_GRAZE_BASE,
  CHILL_MAX_TICKS,
  DEATHBOMB_WINDOW_TICKS,
  DEATH_CLEAR_RADIUS_FX,
  FX_SCALE,
  GAUGE_FULL,
  GRAB_ORDNANCE_SHOT_MULT,
  HEAVY_KILL_HITSTOP_TICKS,
  MAX_ENEMIES,
  MAX_ENEMY_BULLETS,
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
  SQUADRON_WIPE_BONUS_SCORE,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  TICK_HZ,
  TICK_NEVER,
  pIconsRequiredForNextTier,
} from '@sim/constants';
import {
  ANGLE_UP,
  absInt,
  clampInt,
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
  type FxVec2,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import {
  allocEnemyBullet,
  allocHazard,
  allocPlayerShot,
  enemyIntangible,
  enemyOnAirLayer,
  freeSlot,
  nextLiveBullet,
  type EnemyBulletSlot,
  type EnemySlot,
  type HitSource,
  type PlayerShotSlot,
} from '@sim/state/pools';
import {
  effectiveGrazeRadiusFx,
  effectiveMaxShieldCharges,
  effectiveMinRechargeTicks,
  effectiveShatterLockoutTicks,
  hasSystemFlag,
  pilotHitboxRadiusFx,
  trophyBoonMagnitude,
  usesHalfCharges,
} from '@sim/state/pilotStats';
import { clearDash, initPilotPodTrail, INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import { stasisGrazeMultAt } from './actives';
import { addBombFragments, creditCapacitor } from './capacitor';
import {
  armBossPartRegrowth,
  fireBossPartBreakRevenge,
  isBossCoreUid,
  isBossPartSurfacing,
  partForm,
  rescaleCoopBossForSoloSurvivor,
} from './boss';
import { isMarkedBy, jamEnemy, markEnemy } from './overhaulCore';
import { cancelBeamsForSource } from './enemies';
import {
  enemyIncomingDamageBps,
  fireEnemyVolleyAt,
  reflectorAnswers,
  segmentHitsSolidWall,
  solidWallBlocksSegment,
  spawnSplitOnDeath,
  staggerShieldRelayRecipients,
  triggerStageOnDeath,
} from './stageMechanics';
import {
  LEVEL_UP_HITSTOP_TICKS,
  MAX_LEVEL_HITSTOP_TICKS,
  POWER_SURPLUS_SCORE,
  addScore,
  applyPowerIconToPilot,
  awardPowerSurplus,
  computeSortieMultiplierBps,
  creditKillCapacitor,
  spawnPickup,
  spawnPickupCluster,
} from './economy';
import { isPilotFocused } from './movement';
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
  damageSegmentWith,
  findEnemyNearIn,
  nearestOrdnanceToAnyPilotIn,
  pushHitUidRing,
  reflectOrdnanceShot,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
} from './weapons/index';
import { aimCommittedReturn, computeReturnSpeedFx, enterApexHover } from './weapons/chakram';
import { interceptBackdraft, lanceArmorPenBps } from './weapons/flame';
import { extendSolarFlare } from './weapons/flamer';
import { cutOrdnanceWith, emitOrdnanceExplosion, emitOrdnanceHolderHit, rangeFalloffDamageSub, staggerOrdnanceHolder } from './weapons/shared';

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
/** Bomb Shrapnel radial shards fly 4 px/tick for 0.5 s (120 px). */
const FULL_TURN_ANG = 1024;
const BOSS_HARDPOINT_SCORE = 2_500;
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
/** Number of individual medals spawned by a `medal_cache` drop. */
const MEDAL_CACHE_COUNT = 5;
/** Close-range-safe Threat Rank >= 2 revenge bullet safeguards. */
const REVENGE_MAX_PER_TICK = 4;
const REVENGE_MIN_PLAYER_DIST_FX = 18_432; // 72 px universal distance backstop
const REVENGE_BULLET_SPEED_FX = 384; // <= 410 (ENEMY_BULLET_SLOW_FX)
const REVENGE_BULLET_RADIUS_FX = 384;
const REVENGE_BULLET_DAMAGE_SUB = 100;
const REVENGE_BULLET_MAX_AGE_TICKS = 600;
/** Cyan Shrike: non-boss air and ground kills within 144 px, with double credit within 64 px. */
const SHRIKE_CLOSE_AIR_RADIUS_FX = 36_864;
const SHRIKE_CLOSE_AIR_KILL_CAP_BPS = 15_000;
const SHRIKE_CLOSE_AIR_DOUBLE_RADIUS_FX = 16_384;
/** Arc boss-part hop ceiling (<= 12% per hop, <= 1 boss hop per chain) matching the v0.6 contract. */
const ARC_BOSS_PART_MAX_BPS = 1_200;
const ARC_SEEN_MAX = 16;
/** A claw-held mine soaks player shots across the whole 16 px grappler grip (its pilot-contact radius stays 3 px). */
const HELD_ORDNANCE_SHOT_RADIUS_FX = 4_096;
/** Friendly-Fire Rail Bait: a hostile `friendlyFire` beam chews × 8 of its own damage into every boss part it crosses. */
const FRIENDLY_FIRE_BOSS_PART_MULT_BPS = 80_000;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

/** Increments pilot kill counter (overdrive windows are retired). */
function recordPilotKill(p: PlayerState): void {
  p.stats.kills += 1;
}

function bossCoreArmorMultBps(world: WorldState, registry: ContentRegistry): number {
  const bossId = world.boss.bossId;
  return bossId === null ? BOSS_CORE_ARMOR_MULT_BPS : (registry.bosses[bossId]?.coreArmorMultBps ?? BOSS_CORE_ARMOR_MULT_BPS);
}

/** True when core slot `e` was guarded by at least one spawned hardpoint in its `armorGroup` at tick start. */
function isCoreArmoredAtTickStart(world: WorldState, e: EnemySlot): boolean {
  if (!isBossCoreUid(world.boss, e.uid)) return false;
  return e.coreArmoredAtTickStart;
}

/** Effective armor after the shot's `armorPenBps` (never bypasses `coreArmorMultBps`). */
function effectiveEnemyArmorBps(e: EnemySlot, shotArmorPenBps: number): number {
  if (e.armorBps <= 0) return 0;
  if (shotArmorPenBps <= 0) return e.armorBps;
  return scaleBps(e.armorBps, maxInt(0, BPS_ONE - minInt(BPS_ONE, shotArmorPenBps)));
}

/** Per-world transient map of dead enemy uid -> killing weapon tier (consumed & cleared in `settleKills`). */
const pendingKillWeaponLevels = new WeakMap<WorldState, Map<number, number>>();

function setPendingKillWeaponLevel(world: WorldState, uid: number, weaponLevel: number): void {
  let map = pendingKillWeaponLevels.get(world);
  if (weaponLevel <= 0) {
    map?.delete(uid);
    return;
  }
  if (map === undefined) {
    map = new Map<number, number>();
    pendingKillWeaponLevels.set(world, map);
  }
  map.set(uid, weaponLevel);
}

function takePendingKillWeaponLevel(world: WorldState, uid: number): number {
  const map = pendingKillWeaponLevels.get(world);
  if (map === undefined) return 0;
  const level = map.get(uid) ?? 0;
  if (level !== 0) map.delete(uid);
  return level;
}

/** Boss-core armor while any hardpoint in that core's `armorGroup` stood at tick start; stops beam pierce. */
function armoredCoreDamage(world: WorldState, e: EnemySlot, damageSub: number, registry: ContentRegistry): number | null {
  if (!isCoreArmoredAtTickStart(world, e)) return null;
  return scaleBps(damageSub, bossCoreArmorMultBps(world, registry));
}

const SECONDARY_DAMAGE_NONE = { applied: false, armored: false, dealt: 0 } as const;
const SECONDARY_DAMAGE_RESULT = { applied: true, armored: false, dealt: 0 };
const COMBAT_AIM_A: FxVec2 = { vx: 0, vy: 0 };
const COMBAT_AIM_B: FxVec2 = { vx: 0, vy: 0 };

/**
 * Secondary damage honoring per-group boss-core armor, `armorBps`, closed shutters, and the
 * `OVERHAUL_BOSS_BUDGET_BPS` 60-tick rail on boss parts (Overhaul procs, arcs, graze sparks).
 * Returns a module-scoped scratch object on hits (every caller reads fields immediately before any next call).
 */
function secondaryDamage(
  world: WorldState,
  e: EnemySlot,
  damageSub: number,
  source: HitSource,
  registry: ContentRegistry,
  shooter?: PlayerState,
  weaponLevel = 0,
): { readonly applied: boolean; readonly armored: boolean; readonly dealt: number } {
  if (damageSub <= 0 || !e.active || e.hpSub <= 0 || enemyIntangible(e)) return SECONDARY_DAMAGE_NONE;
  if (!isBossCoreUid(world.boss, e.uid) && !e.shutterOpen) return SECONDARY_DAMAGE_NONE;
  const coreArmored = armoredCoreDamage(world, e, damageSub, registry);
  let dmg = coreArmored ?? damageSub;
  let armored = coreArmored !== null;
  if (coreArmored === null && e.armorBps > 0) {
    const effectiveArmor = effectiveEnemyArmorBps(e, 0);
    dmg = scaleBps(dmg, BPS_ONE - effectiveArmor);
    if (effectiveArmor > 0) armored = true;
  }
  if (e.bossPartId !== null) {
    if (shooter === undefined) return SECONDARY_DAMAGE_NONE;
    dmg = applyOverhaulBossBudget(shooter, world.tick, bossBudgetSubPerWindow(registry, shooter), dmg);
    if (dmg <= 0) return SECONDARY_DAMAGE_NONE;
  }
  e.hpSub -= dmg;
  e.lastHitSource = source;
  if (shooter !== undefined) e.lastHitPilot = shooter.pilot;
  if (e.hpSub < 0) e.hpSub = 0;
  if (e.hpSub <= 0 && shooter !== undefined) {
    recordPilotKill(shooter);
    setPendingKillWeaponLevel(world, e.uid, weaponLevel);
  }
  SECONDARY_DAMAGE_RESULT.armored = armored;
  SECONDARY_DAMAGE_RESULT.dealt = dmg;
  return SECONDARY_DAMAGE_RESULT;
}

/* ------------------------------------------------------------------ */
/* Live Overhaul emitter context (N1 / N2 / N3 + card procs)            */
/* ------------------------------------------------------------------ */

interface LiveContext extends V07ShotEmitterContext {
  readonly procTick: [number, number];
  readonly procCount: [number[], number[]];
}

const PROC_KEYS = 8;
const ARC_SEEN_UIDS = new Int32Array(ARC_SEEN_MAX);
let arcSeenCount = 0;

function arcSeenReset(): void {
  arcSeenCount = 0;
}

function arcSeenHas(uid: number): boolean {
  for (let i = 0; i < arcSeenCount; i++) if (ARC_SEEN_UIDS[i] === uid) return true;
  return false;
}

function arcSeenPush(uid: number): void {
  if (arcSeenCount < ARC_SEEN_MAX) {
    ARC_SEEN_UIDS[arcSeenCount] = uid;
    arcSeenCount += 1;
  }
}

/** v0.8 R1: a unit still sliding in on its spawn lead-in is intangible until its authored spawn tick. */
function isNonBossTarget(e: EnemySlot): boolean {
  // Core V2: a submerged breach-cycle unit is untouchable until it surfaces.
  return e.active && e.hpSub > 0 && e.bossPartId === null && e.shutterOpen && e.leadInTicks === 0 && !enemyIntangible(e);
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

/** Frees every claw-held mine `holderUid` still carries (its holder is being retired this very tick). */
function retireHeldOrdnanceOf(world: WorldState, holderUid: number): void {
  const bullets = world.pools.enemyBullets;
  for (let i = 0; i < bullets.length; i++) {
    const b = at(bullets, i);
    if (b.active && b.heldByEnemyUid === holderUid) freeSlot(bullets, i);
  }
}

/** Frees every claw-held mine whose holder can no longer carry it: it died, left the field, or submerged. */
function retireOrphanedHeldOrdnance(world: WorldState): void {
  const bullets = world.pools.enemyBullets;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    const b = at(bullets, i);
    if (!b.active || b.heldByEnemyUid < 0) continue;
    const holder = findEnemySlotByUid(world, b.heldByEnemyUid);
    if (holder !== null && !enemyIntangible(holder)) continue;
    // A submerged claw lives on: it drops the mine and may grapple a fresh one once it surfaces.
    if (holder !== null) holder.grabHeldBulletUid = -1;
    freeSlot(bullets, i);
  }
}

function procAllowedFor(ctx: LiveContext, world: WorldState, pilot: 0 | 1, key: number, maxPerTick: number): boolean {
  if (ctx.procTick[pilot] !== world.tick) {
    ctx.procTick[pilot] = world.tick;
    const counts = ctx.procCount[pilot];
    for (let i = 0; i < PROC_KEYS; i++) counts[i] = 0;
  }
  const k = clampInt(key, 0, PROC_KEYS - 1);
  const counts = ctx.procCount[pilot];
  if (at(counts, k) >= maxPerTick) return false;
  counts[k] = at(counts, k) + 1;
  return true;
}

function emitProcEvent(world: WorldState, pilot: 0 | 1, kind: string, xFx: number, yFx: number): void {
  const ev = pushEvent(world.events, 'evolution_proc', world.tick, pilot);
  if (ev === null) return;
  ev.kind = kind;
  ev.xFx = xFx;
  ev.yFx = yFx;
}

function createLiveContext(world: WorldState, registry: ContentRegistry): LiveContext {
  const tables: V07WeaponTables = registry;
  const ctx: LiveContext = {
    world,
    tables,
    procTick: [-1, -1],
    procCount: [[0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0]],
    spawnShot(p, spec) {
      const index = allocPlayerShot(world);
      if (index === -1) return null;
      const shot = at(world.pools.playerShots, index) as V07ShotSlotView;
      shot.pilot = p.pilot;
      shot.weaponId = spec.weaponId;
      shot.weaponLevel = p.weaponLevel;
      shot.x = spec.x;
      shot.y = spec.y;
      shot.prevX = spec.x;
      shot.prevY = spec.y;
      shot.originX = spec.x;
      shot.originY = spec.y;
      shot.vx = fxMul(fxCos(spec.angleAng), spec.speedFx);
      shot.vy = fxMul(fxSin(spec.angleAng), spec.speedFx);
      shot.radiusFx = spec.radiusFx;
      shot.damageSub = spec.damageSub;
      shot.pierceRemaining = spec.pierce;
      shot.maxAgeTicks = spec.maxAgeTicks;
      shot.rangeFx = spec.rangeFx;
      shot.hardRangeCapFx = spec.hardRangeCapFx;
      shot.isShrapnel = spec.isShrapnel;
      shot.ordnanceBreaker = spec.ordnanceBreaker;
      shot.armorPenBps = spec.armorPenBps;
      shot.ricochetRemaining = spec.ricochetRemaining;
      shot.turnRateAng = spec.turnRateAng;
      shot.angleAng = spec.angleAng;
      shot.shotClass = spec.shotClass;
      shot.tendrilIdx = spec.tendrilIdx;
      // Pool defaults already zero every extension field; stamp the owner mask, lineage and spawn tick.
      shot.upgradeMask = p.upgradeMask;
      shot.spawnedTick = world.tick;
      shot.genDepth = spec.genDepth;
      // Refit v2: the boss calibration models the FOCUS state the volley was fired in.
      shot.firedFocused = p.focused;
      return shot;
    },
    nonBossSplash(p, xFx, yFx, radiusFx, damageSub, source, excludeUids, pulseKind) {
      let hits = 0;
      for (const e of world.pools.enemies) {
        if (!isNonBossTarget(e)) continue;
        if (excludeUids !== undefined && excludeUids.includes(e.uid)) continue;
        if (!fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) continue;
        const res = secondaryDamage(world, e, damageSub, source, registry, at(world.players, p.pilot), p.weaponLevel);
        if (!res.applied) continue;
        hits += 1;
        const hit = pushEvent(world.events, 'enemy_hit', world.tick, p.pilot);
        if (hit !== null) {
          hit.armored = res.armored;
          hit.xFx = e.x;
          hit.yFx = e.y;
          hit.chain = p.weaponLevel;
          hit.value = e.uid;
        }
      }
      if (hits > 0) {
        const pulseEv = pushEvent(world.events, 'aoe_pulse', world.tick, p.pilot);
        if (pulseEv !== null) {
          pulseEv.xFx = xFx;
          pulseEv.yFx = yFx;
          pulseEv.value = divTrunc(radiusFx, FX_SCALE);
          pulseEv.kind = pulseKind ?? 'inferno_blast';
        }
      }
      return hits;
    },
    applyBurn(e, pilot, dpsSub, durationTicks) {
      if (e.bossPartId !== null || !e.shutterOpen || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e)) return;
      const wasBurning = e.burnTicks > 0;
      e.burnTicks = maxInt(e.burnTicks, durationTicks);
      if (!wasBurning || dpsSub >= e.burnDpsSub) {
        e.burnDpsSub = dpsSub;
        e.burnPilot = pilot;
      }
    },
    shredArmor(e, bps) {
      if (e.hpSub <= 0 || bps <= 0 || e.armorBps <= 0) return;
      e.armorBps = scaleBps(e.armorBps, maxInt(0, BPS_ONE - minInt(BPS_ONE, bps)));
    },
    damageEnemy(p, e, damageSub, source, result) {
      const res = secondaryDamage(world, e, damageSub, source, registry, at(world.players, p.pilot), p.weaponLevel);
      if (result) result.armored = res.armored;
      return res.applied ? res.dealt : 0;
    },
    cutOrdnance(p, b) {
      return cutOrdnanceWith(ctx, p, b);
    },
    findNonBossEnemy(xFx, yFx, radiusFx, excludeUids) {
      let best: EnemySlot | null = null;
      let bestDistSq = 0;
      for (const e of world.pools.enemies) {
        if (!isNonBossTarget(e)) continue;
        if (excludeUids !== undefined && excludeUids.includes(e.uid)) continue;
        if (e.y < 0 || e.y > PLAYFIELD_H_FX || e.x < 0 || e.x > PLAYFIELD_W_FX) continue;
        if (radiusFx > 0 && !fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) continue;
        const dx = e.x - xFx;
        const dy = e.y - yFx;
        const distSq = dx * dx + dy * dy;
        if (best === null || distSq < bestDistSq) {
          best = e;
          bestDistSq = distSq;
        }
      }
      return best;
    },
    findOrdnance(xFx, yFx, radiusFx) {
      let best: EnemyBulletSlot | null = null;
      let bestDistSq = 0;
      const liveBullets = world.pools.enemyBullets;
      for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
        const b = at(liveBullets, bi);
        if (!b.active || b.ordnanceKind === 'none') continue;
        if (!fxWithinRadius(xFx, yFx, b.x, b.y, radiusFx + b.radiusFx)) continue;
        const dx = b.x - xFx;
        const dy = b.y - yFx;
        const distSq = dx * dx + dy * dy;
        if (best === null || distSq < bestDistSq) {
          best = b;
          bestDistSq = distSq;
        }
      }
      return best;
    },
    arcChain(p, fromXFx, fromYFx, excludeUids, baseDmgSub, hops, rangeFx, hopBps, bossHopsMax, bossHopBps) {
      let fromX = fromXFx;
      let fromY = fromYFx;
      let bolts = 0;
      let bossHops = 0;
      arcSeenReset();
      for (let hop = 0; hop < hops; hop++) {
        let best: EnemySlot | null = null;
        let bestDistSq = 0;
        for (const e of world.pools.enemies) {
          if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e) || arcSeenHas(e.uid) || excludeUids.includes(e.uid)) continue;
          if (e.bossPartId !== null ? bossHops >= bossHopsMax : !e.shutterOpen) continue;
          if (!fxWithinRadius(fromX, fromY, e.x, e.y, rangeFx)) continue;
          const dx = e.x - fromX;
          const dy = e.y - fromY;
          const distSq = dx * dx + dy * dy;
          if (best === null || distSq < bestDistSq) {
            best = e;
            bestDistSq = distSq;
          }
        }
        if (best === null) break;
        arcSeenPush(best.uid);
        const isBoss = best.bossPartId !== null;
        if (isBoss) bossHops += 1;
        const dmg = scaleBps(baseDmgSub, isBoss ? minInt(bossHopBps, ARC_BOSS_PART_MAX_BPS) : hopBps);
        if (ctx.damageEnemy(p, best, dmg, 'arc') <= 0) continue;
        bolts += 1;
        fromX = best.x;
        fromY = best.y;
        const ev = pushEvent(world.events, 'enemy_hit', world.tick, p.pilot);
        if (ev !== null) {
          ev.xFx = best.x;
          ev.yFx = best.y;
          ev.value = best.uid;
          ev.chain = 1;
        }
      }
      return bolts;
    },
    countPilotChildShots(p, payloadKind) {
      let count = 0;
      for (const s of world.pools.playerShots) {
        if (s.active && s.pilot === p.pilot && s.genDepth === 1 && s.fusePayloadKind === payloadKind) count += 1;
      }
      return count;
    },
    procAllowed(p, key, maxPerTick) {
      return procAllowedFor(ctx, world, p.pilot, key, maxPerTick);
    },
    emitProc(p, kind, xFx, yFx) {
      emitProcEvent(world, p.pilot, kind, xFx, yFx);
    },
    jamEnemy(_p, e, ticks, jamScaleBps) {
      return jamEnemy(world, e, ticks, jamScaleBps);
    },
    markEnemy(p, e, ticks) {
      markEnemy(world, e, p.pilot, ticks);
    },
    isMarkedBy(p, e) {
      return isMarkedBy(world, e, p.pilot);
    },
    reflectOrdnance(p, b, damageSub) {
      return reflectOrdnanceShot(ctx, p, b, damageSub);
    },
    damageSegment(p, x0, y0, x1, y1, halfWidthFx, damageSub, flags) {
      return damageSegmentWith(ctx, p, x0, y0, x1, y1, halfWidthFx, damageSub, flags);
    },
    findEnemyNear(xFx, yFx, radiusFx, includeBossParts) {
      return findEnemyNearIn(world, xFx, yFx, radiusFx, includeBossParts);
    },
    nearestOrdnanceToAnyPilot(radiusFx) {
      return nearestOrdnanceToAnyPilotIn(world, radiusFx);
    },
  };
  return ctx;
}

const liveContextCache = new WeakMap<WorldState, { readonly registry: ContentRegistry; readonly ctx: LiveContext }>();

/** One live context per (world, registry) pair; zero allocation after the first call. */
export function getLiveOverhaulContext(world: WorldState, registry: ContentRegistry): V07ShotEmitterContext {
  const cached = liveContextCache.get(world);
  if (cached !== undefined && cached.registry === registry) return cached.ctx;
  const ctx = createLiveContext(world, registry);
  liveContextCache.set(world, { registry, ctx });
  return ctx;
}

/** Resets per-tick proc-throttle scratch on the cached LiveContext for `world` (in-place snapshot restore determinism). */
export function resetCombatStepScratch(world: WorldState): void {
  const cached = liveContextCache.get(world);
  if (cached === undefined) return;
  const { ctx } = cached;
  ctx.procTick[0] = -1;
  ctx.procTick[1] = -1;
  for (let p = 0; p < 2; p++) {
    const counts = ctx.procCount[p]!;
    for (let i = 0; i < PROC_KEYS; i++) counts[i] = 0;
  }
}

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

function findEnemySlotByUid(world: WorldState, uid: number): EnemySlot | null {
  for (const e of world.pools.enemies) {
    if (e.active && e.uid === uid && e.hpSub > 0) return e;
  }
  return null;
}

function nearestAlivePilotTo(world: WorldState, x: number, y: number): PlayerState | null {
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
    if (e.hpSub <= 0) {
      hardpointBroken = true;
      recordPilotKill(p);
      setPendingKillWeaponLevel(world, e.uid, 0);
    }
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
    if (e.hpSub <= 0) {
      recordPilotKill(p);
      setPendingKillWeaponLevel(world, e.uid, 0);
    }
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
    if (e.hpSub <= 0) {
      recordPilotKill(p);
      setPendingKillWeaponLevel(world, e.uid, 0);
    }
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

/** Victory Dance grace after a boss kill or a no-end-boss clear (never after a boss timeout). */
function inBossVictoryGrace(world: WorldState): boolean {
  return world.timeline.sectorClearInvuln && !world.boss.timedOut && (world.boss.defeated || world.boss.bossId === null);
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
  const victoryGrace = inBossVictoryGrace(world);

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
function moduleImpactHit(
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
  if (e.hpSub <= 0) {
    recordPilotKill(p);
    setPendingKillWeaponLevel(world, e.uid, 0);
  }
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
function startWingmanRam(world: WorldState, p: PlayerState): void {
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
  const ceasefire = inBossVictoryGrace(world);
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
    if (e.hpSub <= 0) {
      recordPilotKill(p);
      setPendingKillWeaponLevel(world, e.uid, 0);
    }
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

function circleHitsBox(
  px: number,
  py: number,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  radiusFx: number,
): boolean {
  const nx = clampInt(px, cx - halfW, cx + halfW);
  const ny = clampInt(py, cy - halfH, cy + halfH);
  return fxWithinRadius(px, py, nx, ny, radiusFx);
}

/**
 * Exact circle-vs-AABB contact test (swept across dash segment while dashing).
 * Evaluates true rounded-corner distance (`distance(segment, AABB) <= radiusFx`) via
 * endpoint containment, the 4 offset AABB edges, and the 4 corner circles in BigInt
 * fixed-point arithmetic so diagonal dashes passing outside a corner never falsely shatter.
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
  if (circleHitsBox(p.prevX, p.prevY, cx, cy, halfW, halfH, radiusFx)) return true;
  const bx0 = cx - halfW;
  const bx1 = cx + halfW;
  const by0 = cy - halfH;
  const by1 = cy + halfH;
  const ax = p.prevX;
  const ay = p.prevY;
  const bx = p.x;
  const by = p.y;
  return (
    segmentsIntersect(ax, ay, bx, by, bx0, by0 - radiusFx, bx1, by0 - radiusFx) ||
    segmentsIntersect(ax, ay, bx, by, bx0, by1 + radiusFx, bx1, by1 + radiusFx) ||
    segmentsIntersect(ax, ay, bx, by, bx0 - radiusFx, by0, bx0 - radiusFx, by1) ||
    segmentsIntersect(ax, ay, bx, by, bx1 + radiusFx, by0, bx1 + radiusFx, by1) ||
    fxSegmentHitsCircle(ax, ay, bx, by, bx0, by0, radiusFx) ||
    fxSegmentHitsCircle(ax, ay, bx, by, bx1, by0, radiusFx) ||
    fxSegmentHitsCircle(ax, ay, bx, by, bx1, by1, radiusFx) ||
    fxSegmentHitsCircle(ax, ay, bx, by, bx0, by1, radiusFx)
  );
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
  if (e.hpSub <= 0) {
    recordPilotKill(p);
    setPendingKillWeaponLevel(world, e.uid, 0);
  }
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
function detonateOrdnanceBlast(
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
    const shooter = credited ?? nearestAlivePilotTo(world, holder.x, holder.y);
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

/** Plain-integer AABB pre-check before BigInt swept segment-circle intersection. */
function shotHitsCircle(s: PlayerShotSlot, cx: number, cy: number, radiusFx: number): boolean {
  const r = s.radiusFx + radiusFx;
  const minX = s.prevX < s.x ? s.prevX : s.x;
  const maxX = s.prevX > s.x ? s.prevX : s.x;
  const minY = s.prevY < s.y ? s.prevY : s.y;
  const maxY = s.prevY > s.y ? s.prevY : s.y;
  if (cx + r < minX || cx - r > maxX || cy + r < minY || cy - r > maxY) return false;
  return fxSegmentHitsCircle(s.prevX, s.prevY, s.x, s.y, cx, cy, r);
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

function hasLiveSolidWall(world: WorldState): boolean {
  const hazards = world.pools.hazards;
  for (let i = 0; i < hazards.length; i++) {
    const h = at(hazards, i);
    if (h.active && h.kind === 'solid_wall' && h.telegraphTicks <= 0) return true;
  }
  return false;
}

function stepOrdnanceIntercepts(world: WorldState, registry: ContentRegistry, ctx: V07ShotEmitterContext): void {
  const bullets = world.pools.enemyBullets;
  let activeOrdnanceCount = 0;
  for (let i = 0; i < bullets.length; i++) {
    const b = at(bullets, i);
    // A claw-held mine is resolved by `stepShotsVsHeldOrdnance` alone (one interception path, one detonation).
    if (b.active && b.ordnanceKind !== 'none' && b.heldByEnemyUid < 0) {
      ACTIVE_ORDNANCE_INDICES[activeOrdnanceCount] = i;
      activeOrdnanceCount += 1;
    }
  }
  if (activeOrdnanceCount === 0) return;

  for (const s of world.pools.playerShots) {
    if (!s.active || !s.ordnanceBreaker || isSelfHittingPrimitive(s)) continue;
    const isBastionPrimary = s.weaponId === 'wpn_flame' && !s.isInterceptor && s.genDepth === 0;
    for (let k = 0; k < activeOrdnanceCount; k++) {
      const i = ACTIVE_ORDNANCE_INDICES[k]!;
      const b = at(bullets, i);
      // Re-check `b.active` in case an earlier shot or chain blast retired this slot in the same tick.
      if (!b.active || b.ordnanceKind === 'none' || b.heldByEnemyUid >= 0 || s.hitUids.includes(b.uid)) continue;
      if (!shotHitsCircle(s, b.x, b.y, b.radiusFx)) continue;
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
    // Ordnance-only interceptors (Point-Defense Drone) never damage or get consumed by hulls or boss parts.
    if (!shot.active || shot.isInterceptor || isSelfHittingPrimitive(shot)) continue;
    // Same-tick child isolation: `genDepth === 1` children activate strictly the tick after their spawn.
    if (!isShotActivated(shot, world.tick)) continue;
    const shooter = at(world.players, shot.pilot);
    const handler = WEAPON_BEHAVIORS[shooter.weaponId];
    const weaponDef = registry.weapons[shooter.weaponId];
    const isChakramDisc = shot.weaponId === 'wpn_chakram' && !shot.isShrapnel && !shot.moduleShot;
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
            break;
          }
          pushHitUidRing(shot, e.uid);
          continue;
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
              break;
            }
            pushHitUidRing(shot, e.uid);
            continue;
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
      const killed = wasAlive && e.hpSub <= 0;
      if (killed) {
        recordPilotKill(shooter);
        setPendingKillWeaponLevel(world, e.uid, shot.isBombShrapnel ? 0 : shot.weaponLevel);
      }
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
      // Overhaul impact hooks (N1 ON_HIT fuses, splash, anchors); a consumed primary stops here. An outbound disc on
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
    if (e.hpSub <= 0) {
      recordPilotKill(burner);
      setPendingKillWeaponLevel(world, e.uid, 0);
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
      if (part.role === 'core' && (part.activeFromPhase ?? 0) > boss.phaseIndex) return true;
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
      const shooter = nearestAlivePilotTo(world, e.x, e.y);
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

