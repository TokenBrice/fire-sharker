/**
 * Combat damage core: the live `V07ShotEmitterContext` the weapon behaviors drive (`secondaryDamage`, non-boss splash,
 * burn, armor shred, arc chain, ordnance cutting), core armor and lethal-hit weapon-level credit.
 */
import type { ContentRegistry } from '@content/types';
import { BOSS_CORE_ARMOR_MULT_BPS, BPS_ONE, FX_SCALE, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import {
  clampInt,
  divTrunc,
  fxCos,
  fxMul,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocPlayerShot, enemyIntangible, type EnemySlot, type HitSource } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import { isBossCoreUid } from './boss';
import { jamEnemy } from './overhaulCore';
import { isNonBossTarget } from './simQueries';
import {
  applyOverhaulBossBudget,
  bossBudgetSubPerWindow,
  damageSegmentWith,
  reflectOrdnanceShot,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
} from './weapons/index';
import { cutOrdnanceWith } from './weapons/shared';

/** Arc boss-part hop ceiling (<= 12% per hop, <= 1 boss hop per chain) matching the v0.6 contract. */
const ARC_BOSS_PART_MAX_BPS = 1_200;
const ARC_SEEN_MAX = 16;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

export function bossCoreArmorMultBps(world: WorldState, registry: ContentRegistry): number {
  const bossId = world.boss.bossId;
  return bossId === null ? BOSS_CORE_ARMOR_MULT_BPS : (registry.bosses[bossId]?.coreArmorMultBps ?? BOSS_CORE_ARMOR_MULT_BPS);
}

/** True when core slot `e` was guarded by at least one spawned hardpoint in its `armorGroup` at tick start. */
export function isCoreArmoredAtTickStart(world: WorldState, e: EnemySlot): boolean {
  if (!isBossCoreUid(world.boss, e.uid)) return false;
  return e.coreArmoredAtTickStart;
}

/** Effective armor after the shot's `armorPenBps` (never bypasses `coreArmorMultBps`). */
export function effectiveEnemyArmorBps(e: EnemySlot, shotArmorPenBps: number): number {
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

/**
 * Lethal-hit attribution, once the hit has landed: when `e` is at 0 HP, `p` takes the kill and `settleKills` reads the
 * killing `weaponLevel`. Returns whether `e` is dead.
 */
export function recordLethalHit(world: WorldState, e: EnemySlot, p: PlayerState, weaponLevel: number): boolean {
  if (e.hpSub > 0) return false;
  p.stats.kills += 1;
  setPendingKillWeaponLevel(world, e.uid, weaponLevel);
  return true;
}

export function takePendingKillWeaponLevel(world: WorldState, uid: number): number {
  const map = pendingKillWeaponLevels.get(world);
  if (map === undefined) return 0;
  const level = map.get(uid) ?? 0;
  if (level !== 0) map.delete(uid);
  return level;
}

/** Boss-core armor while any hardpoint in that core's `armorGroup` stood at tick start; stops beam pierce. */
export function armoredCoreDamage(world: WorldState, e: EnemySlot, damageSub: number, registry: ContentRegistry): number | null {
  if (!isCoreArmoredAtTickStart(world, e)) return null;
  return scaleBps(damageSub, bossCoreArmorMultBps(world, registry));
}

const SECONDARY_DAMAGE_NONE = { applied: false, armored: false, dealt: 0 } as const;
const SECONDARY_DAMAGE_RESULT = { applied: true, armored: false, dealt: 0 };

/**
 * Secondary damage honoring per-group boss-core armor, `armorBps`, closed shutters, and the
 * `OVERHAUL_BOSS_BUDGET_BPS` 60-tick rail on boss parts (Overhaul procs, arcs, graze sparks).
 * Returns a module-scoped scratch object on hits (every caller reads fields immediately before any next call).
 */
export function secondaryDamage(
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
  if (shooter !== undefined) recordLethalHit(world, e, shooter, weaponLevel);
  SECONDARY_DAMAGE_RESULT.armored = armored;
  SECONDARY_DAMAGE_RESULT.dealt = dmg;
  return SECONDARY_DAMAGE_RESULT;
}

/* ------------------------------------------------------------------ */
/* Live Overhaul emitter context (N2 / N3 + card procs)                 */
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
      // A weaker burn never prolongs a stronger one.
      if (e.burnTicks <= 0 || dpsSub >= e.burnDpsSub) {
        e.burnTicks = maxInt(e.burnTicks, durationTicks);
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
    reflectOrdnance(p, b, damageSub) {
      return reflectOrdnanceShot(ctx, p, b, damageSub);
    },
    damageSegment(p, x0, y0, x1, y1, halfWidthFx, damageSub, flags) {
      return damageSegmentWith(ctx, p, x0, y0, x1, y1, halfWidthFx, damageSub, flags);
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
