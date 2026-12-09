/**
 * Fire Sharker v0.7 — Phase 1 Wave 1.2 Seat 1B Overhaul primitives & weapon behaviors
 * (IMPLEMENTATION_PLAN_V0.7 §2.2 / §3.1).
 *
 *   N1 `FUSE` bitmask (PROXY / TIMER / RANGE_END / ON_HIT), FLAK II/III primary boss-hit preservation,
 *   MIRV cap-32 unsplit fallback, `spawnedTick` same-tick child isolation;
 *   N2 `ANCHOR` cap 4, 16 px merge-refresh anti-thrashing, oldest-anchor recycling, Flamer NOVA Y clamp;
 *   N3 `ORBIT` cap 6, Angle1024 LUT orbit, ordnance + non-boss hits, 0 standard-bullet erasure,
 *   `hitUids ≤ 8` ring overwrite;
 *   Lv 1–2 every-Nth-micro / sweeping-pair fallbacks; Tesla Pylon every-10th-hit across targets;
 *   exact 60-tick boss DPS budget rollover (no 61-tick off-by-one);
 *   smoke firing of all 45 Overhauls across Lv 1..6 + 60 legal end builds with finite integer shots
 *   and rail-bounded single-target boss DPS.
 */
import { describe, expect, it } from 'vitest';
import { PAR_BUILD_BY_SECTOR } from '@content/draftSchedule';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { SYSTEM_MODULES } from '@content/systemModules';
import { getWeaponTier, type WeaponId, type WeaponLevel } from '@content/types';
import { WEAPONS } from '@content/weapons';
import {
  ANCHOR_MERGE_RADIUS_FX as V07_ANCHOR_MERGE_RADIUS_FX,
  ANCHOR_STATE as V07_ANCHOR_STATE,
  FUSE_MODE as V07_FUSE_MODE,
  FUSE_PAYLOAD as V07_FUSE_PAYLOAD,
  MAX_ANCHORS_PER_PILOT as V07_MAX_ANCHORS_PER_PILOT,
  MAX_FUSE_GEN_DEPTH as V07_MAX_FUSE_GEN_DEPTH,
  MAX_ORBITERS_PER_PILOT as V07_MAX_ORBITERS_PER_PILOT,
  ORBITER_HARD_CEILING as V07_ORBITER_HARD_CEILING,
  SHOT_BEHAVIOR as V07_SHOT_BEHAVIOR,
} from '@content/v07SimTypes';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import {
  OVERHAUL_BOSS_BUDGET_BPS as CONTENT_OVERHAUL_BOSS_BUDGET_BPS,
  UPGRADE_MASK_ALL,
  WEAPON_UPGRADES,
  WEAPON_UPGRADES_BY_WEAPON,
  isLegalUpgradeMask,
} from '@content/weaponUpgrades';
import { BPS_ONE, PLAYFIELD_H_FX, PLAYFIELD_W_FX, TICK_HZ } from '@sim/constants';
import { fxAtan2, fxCos, fxMul, fxSin, fxWithinRadius } from '@sim/math/fixed';
import { allocEnemy, allocEnemyBullet, allocBossEnemy, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import { createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import {
  ANCHOR_SCREEN_MARGIN_FX,
  ANCHOR_STATE,
  BOSS_DPS_WINDOW_TICKS,
  FUSE_MODE,
  FUSE_PAYLOAD,
  MAX_ANCHORS_PER_PILOT,
  MAX_ORBITERS_PER_PILOT,
  ORBITER_HARD_CEILING,
  OVERHAUL_BOSS_BUDGET_BPS,
  SHOT_BEHAVIOR,
  WEAPON_BEHAVIORS,
  applyOverhaulBossBudget,
  applyOverhaulCadence,
  baseWeaponDpsSub,
  bossBudgetSubPerWindow,
  cardParams,
  clampAnchorY,
  countPilotAnchors,
  countPilotOrbiters,
  ensureOrbiters,
  getOverhaulContext,
  initV07ShotFields,
  isShotActivated,
  plantOrRefreshAnchor,
  pushHitUidRing,
  resetOverhaulVolley,
  spawnOrbiter,
  spawnShotAt,
  spawnSplitChildren,
  stepFuseShot,
  stepPilotOverhaulShots,
  stepPlantedAnchor,
  syncOrStepPilotOrbiters,
  tagFuse,
  triggerFusePayload,
  upgradeBit,
  upgradeId,
  type OverhaulVolleyState,
  type V07FireParams,
  type V07PilotWeaponView,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
} from '@sim/systems/weapons/index';

const PX = 256;
const WEAPON_IDS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'];
const LEVELS: readonly WeaponLevel[] = [1, 2, 3, 4, 5, 6];
const BOSS_PART_ID = 'boss_s1_colossus_core' as const;
/** Single-target boss probe: 32 px radius, 120 px ahead of the pilot (outside every seeker turning circle). */
const PROBE_RADIUS_FX = 8_192;
const PROBE_DY_FX = -30_720;
const PROBE_HP_SUB = 2_000_000_000;
const MERGE_RADIUS_FX = 4_096;

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const TABLES: V07WeaponTables = {
  weapons: CONTENT_REGISTRY.weapons,
  weaponPlanes: WEAPON_PLANES,
  weaponUpgrades: WEAPON_UPGRADES,
  systemModules: SYSTEM_MODULES,
  draftSchedule: { parBuildBySector: PAR_BUILD_BY_SECTOR },
};

const BASE_PARAMS: V07FireParams = { dmgBps: BPS_ONE, extraPierce: 0, ordnanceBreaker: false, hardRangeCapFx: 0 };

type TestPilot = PlayerState & V07PilotWeaponView;

function makeWorld(weaponId: WeaponId, level: WeaponLevel, mask: number): { world: WorldState; p: TestPilot; ctx: V07ShotEmitterContext } {
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 1,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    registry: CONTENT_REGISTRY,
    weapons: [weaponId, null],
    startWeaponLevel: level,
    initialAutofire: [false, false],
  });
  const p = world.players[0] as TestPilot;
  p.x = PLAYFIELD_W_FX >> 1;
  p.y = 78_000;
  p.weaponLevel = level;
  p.upgradeMask = mask;
  p.volleyCounter = 0;
  p.beamResonanceTargetUid = -1;
  p.beamResonanceHits = 0;
  p.beamHitRemainder = 0;
  p.cadenceAccumBps = 0;
  p.seekerRrIndex = 0;
  p.bossDpsWindowStartTick = -1;
  p.bossDpsWindowDmgSub = 0;
  return { world, p, ctx: getOverhaulContext(world, TABLES) };
}

function freshVolley(p: TestPilot, ordinal = 1): OverhaulVolleyState {
  const volley: OverhaulVolleyState = {
    coneBps: BPS_ONE,
    speedBps: BPS_ONE,
    extraPierce: 0,
    ordnanceBreaker: false,
    armorPenBps: 0,
    wallBounces: 0,
    nozzlePairDelta: 0,
    cadenceBonusBps: 0,
    tierTotalDmgSub: 0,
    volleyOrdinal: ordinal,
    flags: 0,
    sweepPeriodTicks: 0,
    sweepArcBonusAng: 0,
    coastTicks: 0,
    turnRateBonusAng: 0,
    rank0: 0,
    rank1: 0,
    rank2: 0,
    microsPerVolley: 0,
    microCounter: 0,
  };
  resetOverhaulVolley(volley, TABLES.weapons[p.weaponId].tiers[p.weaponLevel - 1]!, ordinal);
  return volley;
}

function fire(ctx: V07ShotEmitterContext, p: TestPilot, params = BASE_PARAMS): OverhaulVolleyState {
  const handler = WEAPON_BEHAVIORS[p.weaponId];
  const tierDef = TABLES.weapons[p.weaponId].tiers[p.weaponLevel - 1]!;
  const volley = freshVolley(p, p.volleyCounter + 1);
  handler.fire(ctx, p, tierDef, params, volley);
  return volley;
}

function liveShots(world: WorldState, pilot: 0 | 1 = 0): V07ShotSlotView[] {
  const out: V07ShotSlotView[] = [];
  for (const s of world.pools.playerShots) {
    const shot = s as V07ShotSlotView;
    if (shot.active && shot.pilot === pilot) out.push(shot);
  }
  return out;
}

function spawnNonBoss(world: WorldState, x: number, y: number, hpSub = 100_000, layer: 'air' | 'ground' = 'air', radiusFx = 1_024): EnemySlot {
  const index = allocEnemy(world);
  expect(index).not.toBe(-1);
  const e = world.pools.enemies[index]!;
  e.enemyId = null;
  e.layer = layer;
  e.x = x;
  e.y = y;
  e.hpSub = hpSub;
  e.maxHpSub = hpSub;
  e.armorBps = 0;
  e.radiusFx = radiusFx;
  e.shutterOpen = true;
  return e;
}

function spawnBossPart(world: WorldState, x: number, y: number, radiusFx = PROBE_RADIUS_FX, hpSub = PROBE_HP_SUB): EnemySlot {
  const index = allocBossEnemy(world);
  expect(index).not.toBe(-1);
  const e = world.pools.enemies[index]!;
  e.bossPartId = BOSS_PART_ID;
  e.layer = 'ground';
  e.x = x;
  e.y = y;
  e.hpSub = hpSub;
  e.maxHpSub = hpSub;
  e.armorBps = 0;
  e.radiusFx = radiusFx;
  e.shutterOpen = true;
  return e;
}

function spawnBullet(world: WorldState, x: number, y: number, ordnance: 'none' | 'missile' | 'mine' | 'heavy_rocket'): EnemyBulletSlot {
  const index = allocEnemyBullet(world);
  expect(index).not.toBe(-1);
  const b = world.pools.enemyBullets[index]!;
  b.x = x;
  b.y = y;
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 256;
  b.maxAgeTicks = 600;
  b.ordnanceKind = ordnance;
  if (ordnance !== 'none') {
    b.hpSub = 1_000;
    b.maxHpSub = 1_000;
  }
  return b;
}

function assertFiniteShot(shot: V07ShotSlotView, tick: number): void {
  const metrics = {
    x: shot.x,
    y: shot.y,
    prevX: shot.prevX,
    prevY: shot.prevY,
    vx: shot.vx,
    vy: shot.vy,
    radiusFx: shot.radiusFx,
    damageSub: shot.damageSub,
    rangeFx: shot.rangeFx,
    angleAng: shot.angleAng,
    orbitAngleAng: shot.orbitAngleAng,
    orbitRadiusFx: shot.orbitRadiusFx,
    maxAgeTicks: shot.maxAgeTicks,
    pierceRemaining: shot.pierceRemaining,
    anchorTicksRemaining: shot.anchorTicksRemaining,
    anchorRadiusFx: shot.anchorRadiusFx,
  } as const;
  for (const [name, v] of Object.entries(metrics)) {
    expect(Number.isSafeInteger(v), `${name}=${v}`).toBe(true);
    expect(Number.isNaN(v), `${name}`).toBe(false);
  }
  expect(shot.genDepth === 0 || shot.genDepth === 1).toBe(true);
  expect(shot.hitUids.length).toBeLessThanOrEqual(8);
  expect(shot.spawnedTick).toBeLessThanOrEqual(tick);
  expect(shot.pilot === 0 || shot.pilot === 1).toBe(true);
  expect(shot.spawnedTick >= 0).toBe(true);
}

/**
 * Minimal deterministic combat harness around the dark module: primitive step (trigger-before-free) →
 * generic shot movement (orbiters / planted anchors skipped) → orbiter owner → collision pass with the
 * `isShotActivated` same-tick child guard, the shrapnel 0-boss-damage rule and pierce stop on boss parts.
 */
function stepHarness(world: WorldState, ctx: V07ShotEmitterContext, p: TestPilot): void {
  const handler = WEAPON_BEHAVIORS[p.weaponId];
  world.tick += 1;
  stepPilotOverhaulShots(ctx, p, handler);

  let bossPart: EnemySlot | null = null;
  for (const e of world.pools.enemies) {
    if (e.active && e.bossPartId !== null && e.hpSub > 0) {
      bossPart = e;
      break;
    }
  }

  for (const s of world.pools.playerShots) {
    const shot = s as V07ShotSlotView;
    if (!shot.active || shot.pilot !== p.pilot) continue;
    if (shot.shotBehavior === SHOT_BEHAVIOR.ORBIT) continue;
    if (shot.shotBehavior === SHOT_BEHAVIOR.ANCHOR && shot.anchorState === ANCHOR_STATE.PLANTED) continue;
    if (shot.turnRateAng > 0) {
      if (shot.retargetTimerTicks > 0) shot.retargetTimerTicks -= 1;
      let target: EnemySlot | null = null;
      if (shot.homingTargetUid >= 0) {
        for (const e of world.pools.enemies) {
          if (e.active && e.uid === shot.homingTargetUid) {
            target = e;
            break;
          }
        }
      }
      if (target === null && shot.retargetTimerTicks <= 0 && !shot.isShrapnel && bossPart !== null) {
        target = bossPart;
        shot.homingTargetUid = bossPart.uid;
      }
      if (target !== null && shot.retargetTimerTicks <= 0) {
        const desired = fxAtan2(target.y - shot.y, target.x - shot.x) & 1023;
        let diff = (desired - shot.angleAng) & 1023;
        if (diff >= 512) diff -= 1024;
        // Mirror the v0.6 terminal snap: +12 Ang/t once the missile is 16t old.
        const limit = shot.turnRateAng + (shot.ageTicks >= 16 ? 12 : 0);
        const step = diff > limit ? limit : diff < -limit ? -limit : diff;
        shot.angleAng = (shot.angleAng + step) & 1023;
        const speed = Math.max(Math.abs(shot.vx), Math.abs(shot.vy));
        shot.vx = fxMul(fxCos(shot.angleAng), speed);
        shot.vy = fxMul(fxSin(shot.angleAng), speed);
      }
    }
    shot.prevX = shot.x;
    shot.prevY = shot.y;
    shot.x += shot.vx;
    shot.y += shot.vy;
    shot.ageTicks += 1;
    if (shot.hardRangeCapFx > 0) {
      const minAllowedY = shot.originY - shot.hardRangeCapFx + shot.radiusFx;
      if (shot.y <= minAllowedY) {
        shot.y = minAllowedY;
        shot.ageTicks = Math.max(shot.ageTicks, shot.maxAgeTicks);
      }
    }
    const margin = 4_096;
    if (shot.ageTicks > shot.maxAgeTicks || shot.x < -margin || shot.x > PLAYFIELD_W_FX + margin || shot.y < -margin || shot.y > PLAYFIELD_H_FX + margin) {
      shot.active = false;
    }
  }

  handler.stepOrbiters(ctx, p);

  for (const s of world.pools.playerShots) {
    const shot = s as V07ShotSlotView;
    if (!shot.active || shot.pilot !== p.pilot || shot.shotBehavior === SHOT_BEHAVIOR.ORBIT) continue;
    if (shot.shotBehavior === SHOT_BEHAVIOR.ANCHOR && shot.anchorState === ANCHOR_STATE.PLANTED) continue;
    if (!isShotActivated(shot, world.tick)) continue;
    for (const e of world.pools.enemies) {
      if (!e.active || e.hpSub <= 0 || shot.hitUids.includes(e.uid)) continue;
      if (shot.isShrapnel && e.bossPartId !== null) continue;
      if (!fxWithinRadius(shot.x, shot.y, e.x, e.y, shot.radiusFx + e.radiusFx)) continue;
      const dealt = ctx.damageEnemy(p, e, shot.damageSub, 'shot');
      if (e.bossPartId !== null) shot.pierceRemaining = 0;
      pushHitUidRing(shot, e.uid);
      handler.onShotHit(ctx, p, shot, e, dealt);
      if (!shot.active) break;
      if (e.hpSub <= 0 && e.bossPartId === null) {
        e.active = false;
        handler.onShotKill(ctx, p, shot, e, dealt);
      }
      shot.pierceRemaining -= 1;
      if (shot.pierceRemaining < 0) {
        shot.active = false;
        break;
      }
    }
  }
}

/** Fires through the real handler whenever the cooldown elapses; returns the cadence-adjusted cooldown. */
function fireIfReady(ctx: V07ShotEmitterContext, p: TestPilot, cooldown: number, volley: OverhaulVolleyState): number {
  if (cooldown > 0) return cooldown - 1;
  const tierDef = TABLES.weapons[p.weaponId].tiers[p.weaponLevel - 1]!;
  WEAPON_BEHAVIORS[p.weaponId].fire(ctx, p, tierDef, BASE_PARAMS, volley);
  return applyOverhaulCadence(p, tierDef.cooldownTicks, volley.cadenceBonusBps);
}

/** Single-target boss DPS over `ticks` harness ticks (after a 120t warm-up). */
function measureBossDps(weaponId: WeaponId, level: WeaponLevel, mask: number, ticks = 600): { dpsSub: number; budgetSub: number } {
  const { world, p, ctx } = makeWorld(weaponId, level, mask);
  const boss = spawnBossPart(world, p.x, p.y + PROBE_DY_FX);
  const volley = freshVolley(p, 0);
  let cooldown = 0;
  for (let t = 0; t < 120; t++) {
    cooldown = fireIfReady(ctx, p, cooldown, volley);
    stepHarness(world, ctx, p);
  }
  boss.hpSub = PROBE_HP_SUB;
  p.bossDpsWindowStartTick = -1;
  p.bossDpsWindowDmgSub = 0;
  for (let t = 0; t < ticks; t++) {
    cooldown = fireIfReady(ctx, p, cooldown, volley);
    stepHarness(world, ctx, p);
  }
  const lost = PROBE_HP_SUB - boss.hpSub;
  return { dpsSub: Math.trunc((lost * TICK_HZ) / ticks), budgetSub: bossBudgetSubPerWindow(TABLES, p) };
}

/** The 12 legal 5-pick end builds per plane (≤ 1 Capstone, contiguous ranks). */
function legalEndBuilds(): number[] {
  const masks: number[] = [];
  for (let a = 0; a <= 3; a++) {
    for (let b = 0; b <= 3; b++) {
      for (let c = 0; c <= 3; c++) {
        if (a + b + c !== 5) continue;
        if ((a === 3 ? 1 : 0) + (b === 3 ? 1 : 0) + (c === 3 ? 1 : 0) > 1) continue;
        let mask = 0;
        const ranks = [a, b, c];
        for (let family = 0; family < 3; family++) {
          for (let r = 1; r <= ranks[family]!; r++) mask |= 1 << upgradeBit(family, r);
        }
        masks.push(mask);
      }
    }
  }
  return masks;
}

/* ------------------------------------------------------------------ */
/* Code-table parity                                                   */
/* ------------------------------------------------------------------ */

describe('1B — mirrored code tables match @content/v07SimTypes and @content/weaponUpgrades', () => {
  it('SHOT_BEHAVIOR / FUSE_MODE / FUSE_PAYLOAD / ANCHOR_STATE literals are identical', () => {
    expect(SHOT_BEHAVIOR).toEqual(V07_SHOT_BEHAVIOR);
    expect(FUSE_MODE).toEqual(V07_FUSE_MODE);
    expect(FUSE_PAYLOAD).toEqual(V07_FUSE_PAYLOAD);
    expect(ANCHOR_STATE).toEqual(V07_ANCHOR_STATE);
    expect(FUSE_MODE.PROXY | FUSE_MODE.TIMER | FUSE_MODE.RANGE_END | FUSE_MODE.ON_HIT).toBe(15);
  });

  it('primitive caps and the boss budget constant are identical', () => {
    expect(MAX_ANCHORS_PER_PILOT).toBe(V07_MAX_ANCHORS_PER_PILOT);
    expect(MAX_ORBITERS_PER_PILOT).toBe(V07_MAX_ORBITERS_PER_PILOT);
    expect(ORBITER_HARD_CEILING).toBe(V07_ORBITER_HARD_CEILING);
    expect(V07_MAX_FUSE_GEN_DEPTH).toBe(1);
    expect(ANCHOR_MERGE_RADIUS_FX_ORACLE).toBe(V07_ANCHOR_MERGE_RADIUS_FX);
    expect(OVERHAUL_BOSS_BUDGET_BPS).toBe(CONTENT_OVERHAUL_BOSS_BUDGET_BPS);
    expect(OVERHAUL_BOSS_BUDGET_BPS).toBe(14_500);
    expect(BOSS_DPS_WINDOW_TICKS).toBe(TICK_HZ);
  });

  it('upgradeId resolves every bit of every weapon to the real catalog card', () => {
    for (const weaponId of WEAPON_IDS) {
      const ids = WEAPON_UPGRADES_BY_WEAPON[weaponId];
      expect(ids).toHaveLength(9);
      for (let bit = 0; bit < 9; bit++) {
        const family = Math.floor(bit / 3);
        const rank = (bit % 3) + 1;
        expect(upgradeId(weaponId, family, rank)).toBe(ids[bit]);
        expect(cardParams(TABLES, weaponId, family, rank)).toBe(WEAPON_UPGRADES[ids[bit]!].params);
      }
    }
  });

  it('registry exposes exactly the 5 weapon handlers with the full hook surface', () => {
    expect(Object.keys(WEAPON_BEHAVIORS).sort()).toEqual([...WEAPON_IDS].sort());
    for (const weaponId of WEAPON_IDS) {
      const h = WEAPON_BEHAVIORS[weaponId];
      for (const m of ['planVolley', 'fire', 'onShotHit', 'onShotKill', 'onFuseTrigger', 'onAnchorPulse', 'stepOrbiters'] as const) {
        expect(typeof h[m], `${weaponId}.${m}`).toBe('function');
      }
    }
  });

  it('initV07ShotFields resets every extension field', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 1, 0);
    const shot = spawnShotAt(ctx, p, p.x, p.y, 768, 2_304, 896, 700, 0, 60, 2_304 * 60)!;
    expect(shot).toBeDefined();
    initV07ShotFields(shot, 42, 0b101);
    expect(shot.upgradeMask).toBe(0b101);
    expect(shot.genDepth).toBe(0);
    expect(shot.isInterceptor).toBe(false);
    expect(shot.shotBehavior).toBe(SHOT_BEHAVIOR.STANDARD);
    expect(shot.fuseMode).toBe(FUSE_MODE.NONE);
    expect(shot.fuseTicksRemaining).toBe(0);
    expect(shot.fuseTriggerRadiusFx).toBe(0);
    expect(shot.fusePayloadKind).toBe(FUSE_PAYLOAD.NONE);
    expect(shot.anchorState).toBe(ANCHOR_STATE.FLYING);
    expect(shot.anchorTicksRemaining).toBe(0);
    expect(shot.anchorPulseInterval).toBe(0);
    expect(shot.anchorPulseTimer).toBe(0);
    expect(shot.anchorRadiusFx).toBe(0);
    expect(shot.orbitRadiusFx).toBe(0);
    expect(shot.orbitAngleAng).toBe(0);
    expect(shot.orbitAngVelAng).toBe(0);
    expect(shot.spawnedTick).toBe(42);
    expect(world.pools.playerShots.filter((s) => s.active)).toHaveLength(1);
  });

  it('12 legal end builds per plane (≤ 1 Capstone) and every single card is legal', () => {
    expect(legalEndBuilds()).toHaveLength(12);
    for (const mask of legalEndBuilds()) expect(isLegalUpgradeMask(mask)).toBe(true);
    for (let family = 0; family < 3; family++) {
      for (let rank = 1; rank <= 3; rank++) {
        let mask = 0;
        for (let r = 1; r <= rank; r++) mask |= 1 << upgradeBit(family, r);
        expect(isLegalUpgradeMask(mask), `family ${family} rank ${rank}`).toBe(true);
      }
      // Rank III without I + II is never a legal mask (contiguous ranks).
      expect(isLegalUpgradeMask(1 << upgradeBit(family, 3))).toBe(false);
    }
    expect(UPGRADE_MASK_ALL).toBe(0x1ff);
  });
});
const ANCHOR_MERGE_RADIUS_FX_ORACLE = 4_096;

/* ------------------------------------------------------------------ */
/* N1 FUSE                                                             */
/* ------------------------------------------------------------------ */

describe('1B N1 FUSE — bitmask, boss continuation, sub-shot cap, same-tick isolation', () => {
/** FLAK I mask: the handler consumes the pellet on every fuse trigger (unambiguous step signal). */
const FLAK1_MASK = 1 << upgradeBit(0, 1);

  function pellet(ctx: V07ShotEmitterContext, p: TestPilot, mode: number, payload: number, radiusFx = 0, ticks = 0): V07ShotSlotView {
    const shot = spawnShotAt(ctx, p, p.x, p.y, 768, 2_304, 896, 700, 0, 60, 2_304 * 60)!;
    tagFuse(shot, mode, payload, radiusFx, ticks);
    return shot;
  }

  it('PROXY triggers on a non-boss enemy inside the radius but never on a boss part', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 3, FLAK1_MASK);
    const handler = WEAPON_BEHAVIORS.wpn_spread;
    const boss = pellet(ctx, p, FUSE_MODE.PROXY, FUSE_PAYLOAD.SHARDS, 4_608);
    spawnBossPart(world, boss.x, boss.y - 3_000, 1_024);
    expect(stepFuseShot(ctx, p, boss, handler)).toBe(false);
    expect(boss.fuseMode).toBe(FUSE_MODE.PROXY);
    expect(boss.active).toBe(true);
    const near = pellet(ctx, p, FUSE_MODE.PROXY, FUSE_PAYLOAD.SHARDS, 4_608);
    near.y -= 10_000;
    spawnNonBoss(world, near.x, near.y - 3_000);
    expect(stepFuseShot(ctx, p, near, handler)).toBe(true);
    expect(near.fuseMode).toBe(FUSE_MODE.NONE);
    expect(liveShots(world).filter((s) => s.genDepth === 1)).toHaveLength(3);
    // The per-tick driver consumes the primary when the step reports a spent fuse.
    expect(stepPilotOverhaulShots(ctx, p, handler)).toBeUndefined();
    near.fuseMode = FUSE_MODE.PROXY;
    stepPilotOverhaulShots(ctx, p, handler);
    expect(near.active).toBe(false);
  });

  it('TIMER fires exactly when the countdown reaches 0 and disarms', () => {
    const { p, ctx } = makeWorld('wpn_spread', 3, FLAK1_MASK);
    const handler = WEAPON_BEHAVIORS.wpn_spread;
    const shot = pellet(ctx, p, FUSE_MODE.TIMER, FUSE_PAYLOAD.SHARDS, 0, 5);
    for (let i = 0; i < 4; i++) {
      expect(stepFuseShot(ctx, p, shot, handler)).toBe(false);
      expect(shot.fuseTicksRemaining).toBe(4 - i);
    }
    expect(stepFuseShot(ctx, p, shot, handler)).toBe(true);
    expect(shot.fuseTicksRemaining).toBe(0);
    expect(shot.fuseMode).toBe(FUSE_MODE.NONE);
  });

  it('RANGE_END fires at age / range exhaustion; ON_HIT only through the impact hook', () => {
    const { p, ctx } = makeWorld('wpn_spread', 3, FLAK1_MASK);
    const handler = WEAPON_BEHAVIORS.wpn_spread;
    const range = pellet(ctx, p, FUSE_MODE.RANGE_END, FUSE_PAYLOAD.SHARDS);
    expect(stepFuseShot(ctx, p, range, handler)).toBe(false);
    range.ageTicks = range.maxAgeTicks;
    expect(stepFuseShot(ctx, p, range, handler)).toBe(true);
    const travelled = pellet(ctx, p, FUSE_MODE.RANGE_END, FUSE_PAYLOAD.SHARDS);
    travelled.y = travelled.originY - travelled.rangeFx;
    expect(stepFuseShot(ctx, p, travelled, handler)).toBe(true);
    const onHit = pellet(ctx, p, FUSE_MODE.ON_HIT, FUSE_PAYLOAD.SHARDS);
    onHit.x -= 5_000;
    expect(stepFuseShot(ctx, p, onHit, handler)).toBe(false);
    expect(onHit.fuseMode).toBe(FUSE_MODE.ON_HIT);
    expect(triggerFusePayload(ctx, p, onHit, handler)).toBe(true);
    expect(onHit.fuseMode).toBe(FUSE_MODE.NONE);
    // Disarmed fuses never re-fire.
    expect(triggerFusePayload(ctx, p, onHit, handler)).toBe(false);
  });

  it('children (genDepth 1) never fuse again even when tagged', () => {
    const { p, ctx } = makeWorld('wpn_spread', 3, FLAK1_MASK);
    const handler = WEAPON_BEHAVIORS.wpn_spread;
    const child = pellet(ctx, p, FUSE_MODE.TIMER | FUSE_MODE.PROXY, FUSE_PAYLOAD.SHARDS, 9_216, 1);
    child.genDepth = 1;
    expect(stepFuseShot(ctx, p, child, handler)).toBe(false);
    expect(child.fuseMode).not.toBe(FUSE_MODE.NONE);
    expect(triggerFusePayload(ctx, p, child, handler)).toBe(false);
  });

  it('FLAK II: a PROXY airburst spawns 3 non-boss shards and the pellet keeps flying into the boss part', () => {
    const mask = 1 << upgradeBit(0, 2);
    const { world, p, ctx } = makeWorld('wpn_spread', 3, mask);
    const handler = WEAPON_BEHAVIORS.wpn_spread;
    const volley = fire(ctx, p);
    expect(volley.rank0).toBe(2);
    const pellets = liveShots(world);
    expect(pellets.length).toBeGreaterThan(0);
    for (const s of pellets) {
      expect(s.shotBehavior).toBe(SHOT_BEHAVIOR.FUSE);
      expect(s.fuseMode).toBe(FUSE_MODE.PROXY | FUSE_MODE.ON_HIT);
      expect(s.fusePayloadKind).toBe(FUSE_PAYLOAD.SHARDS);
      expect(s.fuseTriggerRadiusFx).toBe(4_608);
      expect(s.isShrapnel).toBe(false);
      expect(s.upgradeMask).toBe(mask);
    }
    // Isolate one pellet: a non-boss foe 15 px to its side (inside the 18 px ring, outside its hitbox) and
    // a boss part 40 px straight ahead.
    const pelletShot = pellets[0]!;
    for (const s of pellets) if (s !== pelletShot) s.active = false;
    pelletShot.x = p.x;
    pelletShot.y = p.y - 2_048;
    pelletShot.prevX = pelletShot.x;
    pelletShot.prevY = pelletShot.y;
    pelletShot.vx = 0;
    pelletShot.vy = -2_304;
    const foe = spawnNonBoss(world, pelletShot.x + 15 * PX, pelletShot.y, 1_000_000, 'air', 512);
    const boss = spawnBossPart(world, p.x, p.y - 40 * PX, 2_048);
    const before = boss.hpSub;
    expect(stepFuseShot(ctx, p, pelletShot, handler)).toBe(false);
    expect(pelletShot.active).toBe(true);
    expect(pelletShot.isShrapnel).toBe(false);
    expect(pelletShot.fuseMode).toBe(FUSE_MODE.NONE);
    const shards = liveShots(world).filter((s) => s.genDepth === 1);
    expect(shards).toHaveLength(3);
    for (const shard of shards) {
      expect(shard.isShrapnel).toBe(true);
      expect(shard.fusePayloadKind).toBe(FUSE_PAYLOAD.SHARDS);
      expect(shard.upgradeMask).toBe(mask);
      expect(shard.hitUids).toEqual(pelletShot.hitUids);
      expect(shard.spawnedTick).toBe(world.tick);
    }
    // The pellet travels on and damages the boss part normally (shards never do).
    for (let t = 0; t < 20 && boss.hpSub === before; t++) stepHarness(world, ctx, p);
    expect(boss.hpSub).toBeLessThan(before);
    expect(foe.hpSub).toBe(1_000_000);
  });

  it('FLAK I: an ON_HIT impact bursts into shards and consumes the pellet', () => {
    const mask = 1 << upgradeBit(0, 1);
    const { world, p, ctx } = makeWorld('wpn_spread', 3, mask);
    fire(ctx, p);
    const pelletShot = liveShots(world)[0]!;
    for (const s of liveShots(world)) if (s !== pelletShot) s.active = false;
    const foe = spawnNonBoss(world, pelletShot.x, pelletShot.y - 2_048, 1_000_000, 'air', 2_048);
    const before = foe.hpSub;
    pelletShot.pierceRemaining = 5;
    stepHarness(world, ctx, p);
    expect(foe.hpSub).toBeLessThan(before);
    expect(pelletShot.active).toBe(false);
    expect(liveShots(world).filter((s) => s.genDepth === 1)).toHaveLength(3);
  });

  it('Cluster Barrage (FLAK III) adds a 16 px non-boss blast at the trigger point', () => {
    const mask = 1 << upgradeBit(0, 3);
    const { world, p, ctx } = makeWorld('wpn_spread', 3, mask);
    const handler = WEAPON_BEHAVIORS.wpn_spread;
    fire(ctx, p);
    const pelletShot = liveShots(world)[0]!;
    for (const s of liveShots(world)) if (s !== pelletShot) s.active = false;
    pelletShot.x = p.x;
    pelletShot.y = p.y - 2_048;
    // Neighbour exactly on the 16 px blast rim (17 px centre distance with a 1 px radius) and a proxy
    // trigger just inside the 18 px ring but outside the blast.
    const neighbour = spawnNonBoss(world, pelletShot.x + 17 * PX, pelletShot.y, 1_000_000, 'ground', 256);
    const trigger = spawnNonBoss(world, pelletShot.x + 10 * PX, pelletShot.y + 14 * PX, 1_000_000, 'air', 256);
    const before = neighbour.hpSub;
    expect(fxWithinRadius(pelletShot.x, pelletShot.y, trigger.x, trigger.y, 4_608 + 256)).toBe(true);
    expect(stepFuseShot(ctx, p, pelletShot, handler)).toBe(false);
    expect(pelletShot.active).toBe(true);
    expect(neighbour.hpSub).toBeLessThan(before);
    expect(trigger.hpSub).toBe(1_000_000);
    expect(liveShots(world).filter((s) => s.genDepth === 1)).toHaveLength(3);
  });

  it('MIRV cap 32: with the per-pilot split pool full the missile flies through unsplit; otherwise 3 non-boss homing children', () => {
    const mask = 1 << upgradeBit(0, 3);
    const { world, p, ctx } = makeWorld('wpn_seeker', 3, mask);
    const handler = WEAPON_BEHAVIORS.wpn_seeker;
    fire(ctx, p);
    const cruise = liveShots(world).filter((s) => s.shotClass === 3 && s.genDepth === 0);
    expect(cruise).toHaveLength(2);
    for (const s of liveShots(world)) if (!cruise.includes(s)) s.active = false;
    const missile = cruise[0]!;
    expect(missile.fuseMode).toBe(FUSE_MODE.PROXY);
    expect(missile.fusePayloadKind).toBe(FUSE_PAYLOAD.SPLIT);
    expect(missile.fuseTriggerRadiusFx).toBe(8_192);

    // Fill the pool with 32 live split children of this pilot.
    const filler = cruise[1]!;
    spawnSplitChildren(ctx, p, filler, 11, 0, 5_000, true, false);
    spawnSplitChildren(ctx, p, filler, 11, 0, 5_000, true, false);
    spawnSplitChildren(ctx, p, filler, 10, 0, 5_000, true, false);
    expect(ctx.countPilotChildShots(p, FUSE_PAYLOAD.SPLIT)).toBe(32);
    const foe = spawnNonBoss(world, missile.x + 10 * PX, missile.y, 1_000_000);
    expect(stepFuseShot(ctx, p, missile, handler)).toBe(false);
    expect(ctx.countPilotChildShots(p, FUSE_PAYLOAD.SPLIT)).toBe(32);
    expect(missile.active).toBe(true);
    expect(missile.fuseMode).toBe(FUSE_MODE.NONE);
    expect(foe.hpSub).toBe(1_000_000);

    // Free the pool, re-arm the fuse: now it splits into 3 non-boss homing children (MIRV's boss share rides the
    // calibrated tier missile).
    for (const s of liveShots(world)) if (s.genDepth === 1) s.active = false;
    tagFuse(missile, FUSE_MODE.PROXY, FUSE_PAYLOAD.SPLIT, 8_192, 0);
    expect(stepFuseShot(ctx, p, missile, handler)).toBe(true);
    expect(missile.fuseMode).toBe(FUSE_MODE.NONE);
    const children = liveShots(world).filter((s) => s.genDepth === 1);
    expect(children).toHaveLength(3);
    for (const c of children) {
      expect(c.isShrapnel).toBe(true);
      expect(c.turnRateAng).toBe(missile.turnRateAng);
      expect(c.fusePayloadKind).toBe(FUSE_PAYLOAD.SPLIT);
      expect(c.fuseMode).toBe(FUSE_MODE.NONE);
      expect(c.hitUids).toEqual([]);
    }
  });

  it('spawnedTick: children claimed below their parent activate strictly the next tick regardless of pool index', () => {
    const mask = 1 << upgradeBit(0, 2);
    const { world, p, ctx } = makeWorld('wpn_spread', 3, mask);
    const handler = WEAPON_BEHAVIORS.wpn_spread;
    // Claim the lowest pool slots so the pellet sits at a higher index than its children will be.
    for (let i = 0; i < 6; i++) spawnShotAt(ctx, p, 0, 0, 768, 0, 256, 0, 0, 600, 0);
    fire(ctx, p);
    const pelletShot = liveShots(world).find((s) => s.genDepth === 0 && s.shotBehavior === SHOT_BEHAVIOR.FUSE)!;
    const pelletIndex = world.pools.playerShots.indexOf(pelletShot);
    expect(pelletIndex).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < 6; i++) world.pools.playerShots[i]!.active = false;
    spawnNonBoss(world, pelletShot.x + 10 * PX, pelletShot.y, 1_000_000, 'air', 256);
    expect(stepFuseShot(ctx, p, pelletShot, handler)).toBe(false);
    const children = liveShots(world).filter((s) => s.genDepth === 1);
    expect(children).toHaveLength(3);
    const tick = world.tick;
    for (const c of children) {
      expect(world.pools.playerShots.indexOf(c)).toBeLessThan(pelletIndex);
      expect(c.spawnedTick).toBe(tick);
      expect(isShotActivated(c, tick)).toBe(false);
      expect(isShotActivated(c, tick + 1)).toBe(true);
    }
    expect(isShotActivated(pelletShot, tick)).toBe(true);
    // The same-tick driver pass leaves the fresh children untouched.
    const x0 = children.map((c) => c.x);
    stepPilotOverhaulShots(ctx, p, handler);
    expect(children.map((c) => c.x)).toEqual(x0);
  });
});

/* ------------------------------------------------------------------ */
/* N2 ANCHOR                                                           */
/* ------------------------------------------------------------------ */

describe('1B N2 ANCHOR — cap 4, merge-refresh, oldest recycling, Y clamp, pulses', () => {
  const TICKS = 20;
  const RADIUS = 5_120;
  const PULSE = 5;
  const DMG = 300;

  function anchors(world: WorldSet): V07ShotSlotView[] {
    return liveShots(world).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ANCHOR && s.anchorState === ANCHOR_STATE.PLANTED);
  }
  type WorldSet = WorldState;

  it('caps at 4 distinct locations and recycles the oldest anchor for the 5th', () => {
    const { world, p, ctx } = makeWorld('wpn_flame', 3, 0);
    const planted: V07ShotSlotView[] = [];
    for (let i = 0; i < 4; i++) {
      const a = plantOrRefreshAnchor(ctx, p, 10_000 + i * 10_000, 40_000, TICKS, RADIUS, PULSE, DMG, 4, MERGE_RADIUS_FX);
      expect(a).not.toBeNull();
      planted.push(a!);
      stepHarness(world, ctx, p);
    }
    expect(countPilotAnchors(ctx, 0)).toBe(4);
    expect(new Set(planted).size).toBe(4);
    const fifth = plantOrRefreshAnchor(ctx, p, 60_000, 60_000, TICKS, RADIUS, PULSE, DMG, 4, MERGE_RADIUS_FX)!;
    expect(countPilotAnchors(ctx, 0)).toBe(4);
    expect(fifth).toBe(planted[0]);
    expect(fifth.x).toBe(60_000);
    expect(fifth.anchorTicksRemaining).toBe(TICKS);
    expect(fifth.spawnedTick).toBe(world.tick);
    // A cap argument above the hard ceiling is clamped to 4.
    const sixth = plantOrRefreshAnchor(ctx, p, 70_000, 70_000, TICKS, RADIUS, PULSE, DMG, 99, MERGE_RADIUS_FX)!;
    expect(sixth).toBe(planted[1]);
    expect(countPilotAnchors(ctx, 0)).toBe(4);
  });

  it('16 px merge-refresh: a new anchor inside 4_096 Fx refreshes the existing one instead of thrashing the cap', () => {
    const { world, p, ctx } = makeWorld('wpn_flame', 3, 0);
    const first = plantOrRefreshAnchor(ctx, p, 30_000, 40_000, TICKS, RADIUS, PULSE, DMG, 4, MERGE_RADIUS_FX)!;
    stepHarness(world, ctx, p);
    stepHarness(world, ctx, p);
    expect(first.anchorTicksRemaining).toBe(TICKS - 2);
    const refreshed = plantOrRefreshAnchor(ctx, p, 30_000 + 10 * PX, 40_000 + 5 * PX, TICKS, RADIUS, PULSE, DMG, 4, MERGE_RADIUS_FX)!;
    expect(refreshed).toBe(first);
    expect(refreshed.anchorTicksRemaining).toBe(TICKS);
    expect(refreshed.x).toBe(30_000 + 10 * PX);
    expect(refreshed.hitUids).toHaveLength(0);
    expect(countPilotAnchors(ctx, 0)).toBe(1);
    // Exactly 16 px away still merges; just outside plants a distinct anchor.
    const rimX = first.x + 16 * PX;
    const rim = plantOrRefreshAnchor(ctx, p, rimX, 40_000 + 5 * PX, TICKS, RADIUS, PULSE, DMG, 4, MERGE_RADIUS_FX)!;
    expect(rim).toBe(first);
    expect(first.x).toBe(rimX);
    const distinct = plantOrRefreshAnchor(ctx, p, rimX + 17 * PX, 40_000 + 5 * PX, TICKS, RADIUS, PULSE, DMG, 4, MERGE_RADIUS_FX)!;
    expect(distinct).not.toBe(first);
    expect(countPilotAnchors(ctx, 0)).toBe(2);
  });

  it('clamps Flamer anchors inside [16 px, PLAYFIELD_H_PX - 16 px] (Solar Flare never plants off-screen)', () => {
    expect(clampAnchorY(-5_000)).toBe(16 * PX);
    expect(clampAnchorY(PLAYFIELD_H_FX + 5_000)).toBe(PLAYFIELD_H_FX - 16 * PX);
    expect(clampAnchorY(50_000)).toBe(50_000);
    expect(ANCHOR_SCREEN_MARGIN_FX).toBe(4_096);
    const mask = 1 << upgradeBit(1, 3);
    const { p, ctx } = makeWorld('wpn_flamer', 3, mask);
    const top = plantOrRefreshAnchor(ctx, p, 30_000, -5_000, TICKS, RADIUS, PULSE, DMG, 4, MERGE_RADIUS_FX)!;
    expect(top.y).toBe(16 * PX);
    const bottom = plantOrRefreshAnchor(ctx, p, 60_000, PLAYFIELD_H_FX + 9_999, TICKS, RADIUS, PULSE, DMG, 4, MERGE_RADIUS_FX)!;
    expect(bottom.y).toBe(PLAYFIELD_H_FX - 16 * PX);
  });

  it('pulses hit air + ground non-boss targets (never boss parts), clear hitUids every pulse and expire on time', () => {
    const { world, p, ctx } = makeWorld('wpn_flame', 3, 0);
    const handler = WEAPON_BEHAVIORS.wpn_flame;
    const anchor = plantOrRefreshAnchor(ctx, p, 30_000, 40_000, TICKS, RADIUS, PULSE, DMG, 4, MERGE_RADIUS_FX)!;
    const air = spawnNonBoss(world, 30_000 + 3_000, 40_000, 10_000, 'air', 256);
    const ground = spawnNonBoss(world, 30_000 - 3_000, 40_000, 10_000, 'ground', 256);
    const outside = spawnNonBoss(world, 30_000 + RADIUS + 2_000, 40_000, 10_000, 'air', 256);
    const boss = spawnBossPart(world, 30_000, 40_000 + 3_000, 256);
    for (let t = 0; t < PULSE; t++) stepHarness(world, ctx, p);
    expect(air.hpSub).toBe(10_000 - DMG);
    expect(ground.hpSub).toBe(10_000 - DMG);
    expect(outside.hpSub).toBe(10_000);
    expect(boss.hpSub).toBe(PROBE_HP_SUB);
    expect(anchor.hitUids).toHaveLength(2);
    for (let t = 0; t < PULSE; t++) stepHarness(world, ctx, p);
    expect(air.hpSub).toBe(10_000 - 2 * DMG);
    expect(anchor.hitUids).toHaveLength(2);
    // Pulses land on ticks 5 / 10 / 15; the lifetime end on tick 20 preempts a 4th pulse.
    for (let t = 0; t < TICKS; t++) stepHarness(world, ctx, p);
    expect(anchor.active).toBe(false);
    expect(air.hpSub).toBe(10_000 - 3 * DMG);
    expect(countPilotAnchors(ctx, 0)).toBe(0);
    void handler;
  });

  it('Napalm II plants a 20 px slag anchor at flame range end (cap 4, merge 16 px) via RANGE_END', () => {
    const mask = 1 << upgradeBit(0, 2);
    const { world, p, ctx } = makeWorld('wpn_flame', 5, mask);
    fire(ctx, p);
    const flames = liveShots(world);
    expect(flames.length).toBeGreaterThan(0);
    for (const s of flames) {
      expect(s.shotBehavior).toBe(SHOT_BEHAVIOR.FUSE);
      expect(s.fuseMode).toBe(FUSE_MODE.RANGE_END);
      expect(s.fusePayloadKind).toBe(FUSE_PAYLOAD.ANCHOR);
    }
    const air = spawnNonBoss(world, p.x, p.y - 180 * PX, 10_000, 'air', 2_048);
    for (let t = 0; t < 120; t++) stepHarness(world, ctx, p);
    const anchorsNow = anchors(world);
    expect(anchorsNow.length).toBeGreaterThanOrEqual(1);
    expect(anchorsNow.length).toBeLessThanOrEqual(MAX_ANCHORS_PER_PILOT);
    for (const a of anchorsNow) {
      expect(a.anchorRadiusFx).toBe(5_120);
      expect(a.anchorPulseInterval).toBe(15);
      expect(a.anchorTicksRemaining).toBeLessThanOrEqual(90);
      // Planted at the Lv 5 hard range cap (244 px), never past it.
      expect(a.y).toBeGreaterThanOrEqual(p.y - 62_464);
      expect(a.y).toBeLessThanOrEqual(p.y - 62_464 + 4_096);
    }
    expect(air.hpSub).toBeLessThan(10_000);
  });
});

/* ------------------------------------------------------------------ */
/* N3 ORBIT                                                            */
/* ------------------------------------------------------------------ */

describe('1B N3 ORBIT — cap 6, LUT orbit, ordnance + non-boss hits, 0 standard bullets, hitUids ≤ 8', () => {
  const RADIUS = 5_632;
  const ANG_VEL = 12;
  const DMG = 250;

  it('spawns at most 6 orbiters per pilot (hard ceiling 12) with evenly spread initial angles', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 3, 0);
    expect(ensureOrbiters(ctx, p, 20, RADIUS, ANG_VEL, DMG, 600, true, 0)).toBe(MAX_ORBITERS_PER_PILOT);
    expect(countPilotOrbiters(ctx, 0)).toBe(6);
    expect(spawnOrbiter(ctx, p, RADIUS, ANG_VEL, DMG, 600, true, 0)).toBeNull();
    expect(countPilotOrbiters(ctx, 0)).toBe(6);
    const orbiters = liveShots(world).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
    expect(orbiters.map((o) => o.orbitAngleAng).sort((a, b) => a - b)).toEqual([0, 170, 341, 512, 682, 853]);
    for (const o of orbiters) {
      expect(o.orbitRadiusFx).toBe(RADIUS);
      expect(o.orbitAngVelAng).toBe(ANG_VEL);
      expect(o.isShrapnel).toBe(true);
      expect(o.isInterceptor).toBe(false);
      expect(o.ordnanceBreaker).toBe(true);
      expect(o.vx).toBe(0);
      expect(o.vy).toBe(0);
    }
    expect(ORBITER_HARD_CEILING).toBe(12);
  });

  it('moves strictly on the Angle1024 LUT orbit around its owner (single movement owner)', () => {
    const { p, ctx } = makeWorld('wpn_spread', 3, 0);
    const orbiter = spawnOrbiter(ctx, p, RADIUS, ANG_VEL, DMG, 600, true, 0)!;
    const startX = orbiter.x;
    for (let t = 1; t <= 40; t++) {
      expect(syncOrStepPilotOrbiters(ctx, p, null)).toBe(1);
      expect(orbiter.orbitAngleAng).toBe((ANG_VEL * t) & 1023);
      expect(orbiter.x).toBe(p.x + fxMul(fxCos(orbiter.orbitAngleAng), RADIUS));
      expect(orbiter.y).toBe(p.y + fxMul(fxSin(orbiter.orbitAngleAng), RADIUS));
      expect(orbiter.ageTicks).toBe(t);
    }
    expect(orbiter.x).not.toBe(startX);
    // The generic primitive driver never moves orbiters (owner-only movement).
    const x0 = orbiter.x;
    const y0 = orbiter.y;
    stepPilotOverhaulShots(ctx, p, WEAPON_BEHAVIORS.wpn_spread);
    expect(orbiter.x).toBe(x0);
    expect(orbiter.y).toBe(y0);
  });

  it('cuts destructible ordnance and non-boss enemies, never standard bullets or boss parts', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 3, 0);
    const orbiter = spawnOrbiter(ctx, p, RADIUS, ANG_VEL, DMG, 600, true, 0)!;
    orbiter.orbitAngleAng = 0;
    // Next step lands at angle ANG_VEL: place every probe exactly there.
    const nx = p.x + fxMul(fxCos(ANG_VEL), RADIUS);
    const ny = p.y + fxMul(fxSin(ANG_VEL), RADIUS);
    const missile = spawnBullet(world, nx, ny, 'missile');
    const mine = spawnBullet(world, nx, ny, 'mine');
    const standard = spawnBullet(world, nx, ny, 'none');
    const foe = spawnNonBoss(world, nx, ny, 10_000, 'air', 256);
    const boss = spawnBossPart(world, nx, ny, 256);
    expect(syncOrStepPilotOrbiters(ctx, p, null)).toBe(1);
    expect(orbiter.x).toBe(nx);
    expect(orbiter.y).toBe(ny);
    expect(missile.active).toBe(false);
    expect(mine.active).toBe(false);
    expect(standard.active).toBe(true);
    expect(foe.hpSub).toBe(10_000 - DMG);
    expect(boss.hpSub).toBe(PROBE_HP_SUB);
    expect(orbiter.hitUids).toEqual([foe.uid]);
    // Same ring pass: the foe is already in hitUids → no double dip.
    syncOrStepPilotOrbiters(ctx, p, null);
    expect(foe.hpSub).toBe(10_000 - DMG);
  });

  it('ring-overwrites hitUids strictly ≤ 8 on persistent orbiters', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 3, 0);
    for (let i = 0; i < 6; i++) spawnOrbiter(ctx, p, RADIUS, ANG_VEL, DMG, 600, false, 0);
    // 12 foes spread around the ring: every orbiter crosses all of them over a full turn (85 ticks).
    for (let i = 0; i < 12; i++) {
      const ang = (i * 85) & 1023;
      spawnNonBoss(world, p.x + fxMul(fxCos(ang), RADIUS), p.y + fxMul(fxSin(ang), RADIUS), 1_000_000, 'air', 256);
    }
    for (let t = 0; t < 90; t++) {
      syncOrStepPilotOrbiters(ctx, p, null);
      for (const o of liveShots(world)) {
        expect(o.hitUids.length).toBeLessThanOrEqual(8);
        expect(new Set(o.hitUids).size).toBe(o.hitUids.length);
      }
    }
    // 6 orbiters × 12 foes each, ring keeps the last 8 → 48 recorded hits, every ring exactly full.
    const orbiters = liveShots(world);
    expect(orbiters).toHaveLength(6);
    for (const o of orbiters) expect(o.hitUids).toHaveLength(8);
    expect(orbiters.reduce((n, o) => n + o.hitUids.length, 0)).toBe(48);
  });

  it('expires at maxAge and the hard-ceiling guard frees anything past 12', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 3, 0);
    const orbiter = spawnOrbiter(ctx, p, RADIUS, ANG_VEL, DMG, 3, false, 0)!;
    for (let t = 0; t < 3; t++) expect(syncOrStepPilotOrbiters(ctx, p, null)).toBe(1);
    expect(syncOrStepPilotOrbiters(ctx, p, null)).toBe(1);
    expect(orbiter.active).toBe(false);
    expect(syncOrStepPilotOrbiters(ctx, p, null)).toBe(0);
    // Smuggle 13 orbiters past the spawner cap: the stepper keeps only the first 12 and frees the 13th.
    for (let i = 0; i < 13; i++) {
      const s = spawnShotAt(ctx, p, p.x, p.y, 768, 0, 256, 0, 0, 600, 0)!;
      s.shotBehavior = SHOT_BEHAVIOR.ORBIT;
      s.orbitRadiusFx = RADIUS;
      s.orbitAngVelAng = ANG_VEL;
      s.isShrapnel = true;
    }
    expect(syncOrStepPilotOrbiters(ctx, p, null)).toBe(12);
    expect(countPilotOrbiters(ctx, 0)).toBe(12);
    expect(world.pools.playerShots.filter((s) => s.active)).toHaveLength(12);
  });
});

/* ------------------------------------------------------------------ */
/* Lv 1–2 fallbacks                                                    */
/* ------------------------------------------------------------------ */

describe('1B Lv 1–2 fallback activation (no Cruise / no sweep tier yet)', () => {
  it('wu_seeker_breach_1: every 4th micro shreds armor at Lv 1–2; Cruise missiles carry it at Lv 3+', () => {
    const mask = 1 << upgradeBit(1, 1);
    for (const level of [1, 2] as const) {
      const { world, p, ctx } = makeWorld('wpn_seeker', level, mask);
      const perVolley = TABLES.weapons.wpn_seeker.tiers[level - 1]!.emitters.reduce((n, em) => n + em.count, 0);
      const taggedPerVolley: number[] = [];
      let ordinal = 0;
      for (let v = 0; v < 8; v++) {
        fire(ctx, p);
        const micros = liveShots(world).filter((s) => s.genDepth === 0 && s.spawnedTick === world.tick);
        expect(micros).toHaveLength(perVolley);
        let tagged = 0;
        for (const s of micros) {
          expect(s.shotClass).toBe(0);
          const expected = ordinal % 4 === 3 ? 2_500 : 0;
          expect(s.armorPenBps, `Lv${level} micro ${ordinal}`).toBe(expected);
          if (s.armorPenBps > 0) tagged += 1;
          ordinal += 1;
        }
        taggedPerVolley.push(tagged);
        for (const s of micros) s.active = false;
      }
      expect(taggedPerVolley.reduce((a, b) => a + b, 0)).toBe(2 * perVolley);
    }
    const lv3 = makeWorld('wpn_seeker', 3, mask);
    fire(lv3.ctx, lv3.p);
    const cruise = liveShots(lv3.world).filter((s) => s.shotClass === 3);
    const micros = liveShots(lv3.world).filter((s) => s.shotClass === 0);
    expect(cruise).toHaveLength(2);
    expect(micros).toHaveLength(6);
    for (const s of cruise) expect(s.armorPenBps).toBe(2_500);
    for (const s of micros) expect(s.armorPenBps).toBe(0);
  });

  it('wu_seeker_macross_3: every 4th micro is a MIRV at Lv 1–2; only Cruise missiles MIRV at Lv 3+', () => {
    const mask = 1 << upgradeBit(0, 3);
    for (const level of [1, 2] as const) {
      const { world, p, ctx } = makeWorld('wpn_seeker', level, mask);
      const perVolley = TABLES.weapons.wpn_seeker.tiers[level - 1]!.emitters.reduce((n, em) => n + em.count, 0);
      const taggedPerVolley: number[] = [];
      let ordinal = 0;
      for (let v = 0; v < 8; v++) {
        fire(ctx, p);
        // MIRV Circus owns Overlock Swarm: the 2 bonus micros spawn last and are never MIRV-tagged.
        const spawned = liveShots(world).filter((s) => s.genDepth === 0 && s.spawnedTick === world.tick).sort((a, b) => world.pools.playerShots.indexOf(a) - world.pools.playerShots.indexOf(b));
        const micros = spawned.slice(0, perVolley);
        const bonus = spawned.slice(perVolley);
        expect(spawned).toHaveLength(perVolley + 2);
        for (const s of bonus) expect(s.fuseMode).toBe(FUSE_MODE.NONE);
        let tagged = 0;
        for (const s of micros) {
          if (ordinal % 4 === 3) {
            expect(s.fuseMode, `Lv${level} micro ${ordinal}`).toBe(FUSE_MODE.PROXY);
            expect(s.fusePayloadKind).toBe(FUSE_PAYLOAD.SPLIT);
            expect(s.fuseTriggerRadiusFx).toBe(8_192);
            expect(s.shotBehavior).toBe(SHOT_BEHAVIOR.FUSE);
            tagged += 1;
          } else {
            expect(s.fuseMode, `Lv${level} micro ${ordinal}`).toBe(FUSE_MODE.NONE);
            expect(s.shotBehavior).toBe(SHOT_BEHAVIOR.STANDARD);
          }
          ordinal += 1;
        }
        taggedPerVolley.push(tagged);
        for (const s of spawned) s.active = false;
      }
      // Every group of 4 consecutive base micros holds exactly one MIRV.
      expect(taggedPerVolley.reduce((a, b) => a + b, 0)).toBe(2 * perVolley);
    }
    const lv3 = makeWorld('wpn_seeker', 3, mask);
    fire(lv3.ctx, lv3.p);
    for (const s of liveShots(lv3.world)) {
      const isCruise = s.shotClass === 3;
      expect(s.fuseMode, `shotClass ${s.shotClass}`).toBe(isCruise ? FUSE_MODE.PROXY : FUSE_MODE.NONE);
    }
  });

  it('wu_flamer_hydra_1/2: every tier sweeps from Lv 1 (v0.9), so Hydra Sweep is a faster sweep (+10°) at every level (no fallback pair)', () => {
    const hydra1 = 1 << upgradeBit(0, 1);
    const hydra2 = 1 << upgradeBit(0, 2);
    for (const mask of [hydra1, hydra2]) {
      const lv1 = makeWorld('wpn_flamer', 1, mask);
      const volley1 = fire(lv1.ctx, lv1.p);
      const shots1 = liveShots(lv1.world);
      expect(shots1.filter((s) => s.shotClass === 1)).toHaveLength(1);
      const pair1 = shots1.filter((s) => s.shotClass === 2);
      expect(pair1).toHaveLength(2);
      expect(shots1).toHaveLength(3);
      expect(pair1.map((s) => s.tendrilIdx).sort()).toEqual([2, 3]);
      expect(pair1[0]!.angleAng).not.toBe(pair1[1]!.angleAng);
      expect(pair1[0]!.isShrapnel).toBe(false);
      // "Faster sweep" holds at every level: Hydra's period is shorter than the tier's own base period.
      const base1 = getWeaponTier(WEAPONS.wpn_flamer, 1).sweepPeriodTicks!;
      expect(volley1.sweepPeriodTicks).toBe(60);
      expect(volley1.sweepPeriodTicks).toBeLessThan(base1);

      const lv2 = makeWorld('wpn_flamer', 2, mask);
      fire(lv2.ctx, lv2.p);
      expect(liveShots(lv2.world).filter((s) => s.shotClass === 2)).toHaveLength(2);

      const lv4 = makeWorld('wpn_flamer', 4, mask);
      const volley4 = fire(lv4.ctx, lv4.p);
      expect(volley4.sweepPeriodTicks).toBeLessThan(getWeaponTier(WEAPONS.wpn_flamer, 4).sweepPeriodTicks!);

      const lv3 = makeWorld('wpn_flamer', 3, mask);
      const volley3 = fire(lv3.ctx, lv3.p);
      expect(volley3.sweepPeriodTicks).toBe(60);
      expect(volley3.sweepArcBonusAng).toBe(28);
      // No extra pair: exactly the tier's own 2 flanks on a non-dart volley.
      expect(liveShots(lv3.world).filter((s) => s.shotClass === 2)).toHaveLength(2);
      expect(liveShots(lv3.world).filter((s) => s.genDepth === 1)).toHaveLength(0);
      // The sweep reaches +10° further than the base tier ceiling (100 → 128 Ang from vertical), and a full
      // in-and-out cycle takes 60 ticks: the widest angle recurs every 60 / 3 = 20 volleys.
      let maxOffset = 0;
      const peakVolleys: number[] = [];
      for (let v = 0; v < 100; v++) {
        fire(lv3.ctx, lv3.p);
        for (const s of liveShots(lv3.world)) {
          if (s.shotClass === 2 && s.genDepth === 0 && s.spawnedTick === lv3.world.tick) {
            const off = Math.abs(s.angleAng - 768);
            maxOffset = Math.max(maxOffset, off);
            if (off === 128 && peakVolleys[peakVolleys.length - 1] !== v) peakVolleys.push(v);
          }
          s.active = false;
        }
      }
      expect(maxOffset).toBe(128);
      expect(peakVolleys.length).toBeGreaterThanOrEqual(4);
      for (let i = 1; i < peakVolleys.length; i++) expect(peakVolleys[i]! - peakVolleys[i - 1]!).toBe(20);
    }
  });

  it('Scorch Trail (wu_flamer_hydra_2) ignites non-boss foes from flanks and Hydra darts at every level', () => {
    const mask = 1 << upgradeBit(0, 2);
    for (const level of LEVELS) {
      const { world, p, ctx } = makeWorld('wpn_flamer', level, mask);
      fire(ctx, p);
      const flank = liveShots(world).find((s) => s.shotClass === 2)!;
      const foe = spawnNonBoss(world, flank.x, flank.y, 1_000_000);
      WEAPON_BEHAVIORS.wpn_flamer.onShotHit(ctx, p, flank, foe, 500);
      expect(foe.burnTicks, `Lv ${level}`).toBe(90);
      expect(foe.burnDpsSub).toBe(2_400);
      expect(foe.burnPilot).toBe(0);
      // Core hits never ignite through Scorch Trail.
      const core = liveShots(world).find((s) => s.shotClass === 1)!;
      const coreFoe = spawnNonBoss(world, core.x, core.y - 1_000, 1_000_000);
      WEAPON_BEHAVIORS.wpn_flamer.onShotHit(ctx, p, core, coreFoe, 500);
      expect(coreFoe.burnTicks).toBe(0);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Tesla Pylon & boss DPS rail                                         */
/* ------------------------------------------------------------------ */

describe('1B ARC family — Tesla Pylon every-10th-hit across targets', () => {
  it('plants exactly one 48 px pylon per 10 primary hits, wherever the 10th hit lands (cap 4, merge 16 px)', () => {
    const mask = 1 << upgradeBit(1, 3);
    const { world, p, ctx } = makeWorld('wpn_beam', 3, mask);
    const handler = WEAPON_BEHAVIORS.wpn_beam;
    const targets = [
      spawnNonBoss(world, 20_000, 30_000, 5_000_000),
      spawnNonBoss(world, 40_000, 30_000, 5_000_000),
      spawnNonBoss(world, 60_000, 30_000, 5_000_000),
    ];
    const beam = spawnShotAt(ctx, p, p.x, p.y, 768, 3_584, 1_024, 1_000, 0, 10, 3_584 * 10)!;
    const plantedAfter: number[] = [];
    for (let hit = 1; hit <= 30; hit++) {
      const target = targets[(hit - 1) % 3]!;
      handler.onShotHit(ctx, p, beam, target, 1_000);
      plantedAfter.push(countPilotAnchors(ctx, 0));
      expect(p.beamHitRemainder).toBe(hit % 10);
    }
    expect(plantedAfter.slice(0, 9)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(plantedAfter[9]).toBe(1);
    expect(plantedAfter.slice(10, 19)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(plantedAfter[19]).toBe(2);
    expect(plantedAfter.slice(20, 29)).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2]);
    expect(plantedAfter[29]).toBe(3);
    const pylons = liveShots(world).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ANCHOR);
    expect(pylons).toHaveLength(3);
    for (const py of pylons) {
      expect(py.anchorRadiusFx).toBe(12_288);
      expect(py.anchorTicksRemaining).toBe(75);
      expect(py.anchorPulseInterval).toBe(15);
      expect(py.damageSub).toBe(30);
    }
    expect(pylons.map((a) => a.x).sort((a, b) => a - b)).toEqual([20_000, 40_000, 60_000]);
  });

  it('pylon pulses hit every non-boss inside 48 px and chain up to 4 bolts (≤ 1 boss hop at 12%)', () => {
    const mask = 1 << upgradeBit(1, 3);
    const { world, p, ctx } = makeWorld('wpn_beam', 6, mask);
    const handler = WEAPON_BEHAVIORS.wpn_beam;
    const boss = spawnBossPart(world, 60_000, 30_000, 2_048);
    const beam = spawnShotAt(ctx, p, p.x, p.y, 768, 3_584, 1_024, 2_850, 0, 10, 3_584 * 10)!;
    for (let hit = 0; hit < 10; hit++) handler.onShotHit(ctx, p, beam, boss, 2_850);
    const pylon = liveShots(world).find((s) => s.shotBehavior === SHOT_BEHAVIOR.ANCHOR);
    expect(pylon).toBeDefined();
    const foes = [
      spawnNonBoss(world, 60_000 + 3_000, 30_000, 5_000_000),
      spawnNonBoss(world, 60_000 - 3_000, 30_000, 5_000_000),
      spawnNonBoss(world, 60_000, 30_000 + 3_000, 5_000_000),
      spawnNonBoss(world, 60_000, 30_000 - 3_000, 5_000_000),
      spawnNonBoss(world, 60_000 + 8_000, 30_000, 5_000_000),
    ];
    const bossBefore = boss.hpSub;
    const foeBefore = foes.map((f) => f.hpSub);
    for (let t = 0; t < 15; t++) stepPlantedAnchor(ctx, p, pylon!, handler);
    const boltBase = 85; // trunc(2_850 × 300 / 10_000)
    // Generic pulse hit every non-boss inside 48 px once at the bolt base…
    for (let i = 0; i < 5; i++) expect(foeBefore[i]! - foes[i]!.hpSub).toBeGreaterThanOrEqual(boltBase);
    // …and the dedicated 4-bolt budget chained through up to 4 of them a second time.
    const doubleHit = foes.filter((f, i) => foeBefore[i]! - f.hpSub >= 2 * boltBase).length;
    expect(doubleHit).toBeGreaterThanOrEqual(3);
    expect(doubleHit).toBeLessThanOrEqual(4);
    // Boss part: only the ≤ 1 bolt hop at 12 % (never the generic non-boss pulse).
    const bossLost = bossBefore - boss.hpSub;
    expect(bossLost).toBeLessThanOrEqual(10);
  });
});

describe('1B boss DPS safety rail — exact 60-tick window (no 61-tick off-by-one)', () => {
  it('a window opened at tick T covers exactly T..T+59 and the next hit at T+60 opens a fresh window', () => {
    const { p } = makeWorld('wpn_beam', 1, 0);
    const budget = 1_000;
    expect(p.bossDpsWindowStartTick).toBe(-1);
    // Tick 0 is a real window start (distinct from the -1 "unset" sentinel).
    expect(applyOverhaulBossBudget(p, 0, budget, 600)).toBe(600);
    expect(p.bossDpsWindowStartTick).toBe(0);
    expect(applyOverhaulBossBudget(p, 1, budget, 600)).toBe(400);
    for (let tick = 2; tick < 60; tick++) expect(applyOverhaulBossBudget(p, tick, budget, 600), `tick ${tick}`).toBe(0);
    expect(p.bossDpsWindowDmgSub).toBe(1_000);
    expect(applyOverhaulBossBudget(p, 59, budget, 600)).toBe(0);
    expect(p.bossDpsWindowStartTick).toBe(0);
    // The buggy `start = tick + 1` stamp would still be inside its 61-tick window here (60 - 1 = 59 < 60).
    expect(applyOverhaulBossBudget(p, 60, budget, 600)).toBe(600);
    expect(p.bossDpsWindowStartTick).toBe(60);
    // The second window still holds 400: tick 61 spends them, 62..119 are exhausted…
    expect(applyOverhaulBossBudget(p, 61, budget, 600)).toBe(400);
    for (let tick = 62; tick < 120; tick++) expect(applyOverhaulBossBudget(p, tick, budget, 600), `tick ${tick}`).toBe(0);
    expect(p.bossDpsWindowDmgSub).toBe(1_000);
    expect(p.bossDpsWindowStartTick).toBe(60);
    // …and 120 opens the third window.
    expect(applyOverhaulBossBudget(p, 120, budget, 600)).toBe(600);
    expect(p.bossDpsWindowStartTick).toBe(120);
    expect(BOSS_DPS_WINDOW_TICKS).toBe(60);
  });

  it('caps total boss damage over any 60-tick span at base DPS × OVERHAUL_BOSS_BUDGET_BPS and never goes negative', () => {
    const { world, p, ctx } = makeWorld('wpn_beam', 6, 0);
    const budget = bossBudgetSubPerWindow(TABLES, p);
    const base = baseWeaponDpsSub(TABLES.weapons.wpn_beam, 6);
    expect(base).toBe(98_000);
    expect(budget).toBe(Math.trunc((98_000 * 14_500) / 10_000));
    const boss = spawnBossPart(world, p.x, p.y - 10_000);
    for (let tick = 0; tick < 200; tick++) {
      world.tick = tick;
      ctx.damageEnemy(p, boss, 10_000, 'shot');
    }
    // 200 ticks = 3 full windows + 20 ticks of a 4th: exactly 4 budgets of 10_000 hits.
    const lost = PROBE_HP_SUB - boss.hpSub;
    expect(lost).toBe(4 * budget);
    expect(p.bossDpsWindowStartTick).toBe(180);
    expect(applyOverhaulBossBudget(p, 1_000, budget, 0)).toBe(0);
    expect(applyOverhaulBossBudget(p, 1_000, budget, -5)).toBe(0);
  });

  it('cadence bonus is exact through cadenceAccumBps (+6% on cd 8 averages ~7.55t) and resets without a bonus', () => {
    const { p } = makeWorld('wpn_seeker', 1, 0);
    let total = 0;
    for (let v = 0; v < 1_000; v++) total += applyOverhaulCadence(p, 8, 600);
    const avg = total / 1_000;
    expect(avg).toBeGreaterThan(7.4);
    expect(avg).toBeLessThan(7.7);
    expect(p.cadenceAccumBps).toBeGreaterThanOrEqual(0);
    expect(p.cadenceAccumBps).toBeLessThan(BPS_ONE);
    expect(applyOverhaulCadence(p, 8, 0)).toBe(8);
    expect(p.cadenceAccumBps).toBe(0);
    expect(applyOverhaulCadence(p, 1, 9_000)).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* Smoke: all 45 Overhauls × Lv 1..6 + 60 legal end builds            */
/* ------------------------------------------------------------------ */

describe('1B smoke — 45 Overhauls across Lv 1..6 emit finite integer shots', () => {
  it('every single card fires cleanly at every level with a boss part, non-boss foes and ordnance on the field', { timeout: 120_000 }, () => {
    for (const weaponId of WEAPON_IDS) {
      for (let bit = 0; bit < 9; bit++) {
        for (const level of LEVELS) {
          const mask = 1 << bit;
          const { world, p, ctx } = makeWorld(weaponId, level, mask);
          const boss = spawnBossPart(world, p.x, p.y + PROBE_DY_FX);
          spawnNonBoss(world, p.x - 12 * PX, p.y - 30 * PX, 50_000);
          spawnNonBoss(world, p.x + 14 * PX, p.y - 45 * PX, 50_000, 'ground');
          spawnBullet(world, p.x + 20 * PX, p.y - 25 * PX, 'missile');
          const volley = freshVolley(p, 0);
          let cooldown = 0;
          let maxShots = 0;
          for (let t = 0; t < 150; t++) {
            cooldown = fireIfReady(ctx, p, cooldown, volley);
            stepHarness(world, ctx, p);
            maxShots = Math.max(maxShots, liveShots(world).length);
            if (t % 15 === 0) {
              for (const s of liveShots(world)) assertFiniteShot(s, world.tick);
              expect(liveShots(world).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ANCHOR && s.anchorState === ANCHOR_STATE.PLANTED)).toHaveLength(
                Math.min(countPilotAnchors(ctx, 0), MAX_ANCHORS_PER_PILOT),
              );
              expect(countPilotOrbiters(ctx, 0)).toBeLessThanOrEqual(MAX_ORBITERS_PER_PILOT);
            }
          }
          expect(maxShots).toBeGreaterThan(0);
          expect(maxShots).toBeLessThanOrEqual(1024);
          expect(boss.hpSub, `${weaponId} bit ${bit} Lv${level}`).toBeLessThan(PROBE_HP_SUB);
          expect(p.volleyCounter).toBeGreaterThan(0);
          expect(Number.isInteger(p.volleyCounter)).toBe(true);
          expect(Number.isInteger(p.beamHitRemainder)).toBe(true);
          for (const e of world.pools.enemies) {
            expect(Number.isFinite(e.hpSub), `${weaponId} bit ${bit} Lv${level} hpSub`).toBe(true);
            expect(Number.isInteger(e.hpSub)).toBe(true);
          }
        }
      }
    }
  });

  it('every weapon × Lv 1..6: baseline + all 12 legal end builds keep single-target boss DPS finite, non-collapsing and inside the 1.45× rail', { timeout: 120_000 }, () => {
    const builds = legalEndBuilds();
    for (const weaponId of WEAPON_IDS) {
      for (const level of LEVELS) {
        const baseline = measureBossDps(weaponId, level, 0);
        expect(Number.isFinite(baseline.dpsSub), `${weaponId} Lv${level} baseline`).toBe(true);
        expect(Number.isInteger(baseline.dpsSub)).toBe(true);
        expect(baseline.dpsSub, `${weaponId} Lv${level} baseline`).toBeGreaterThan(0);
        expect(baseline.dpsSub).toBeLessThanOrEqual(baseline.budgetSub);
        for (const mask of builds) {
          const overhauled = measureBossDps(weaponId, level, mask);
          expect(Number.isFinite(overhauled.dpsSub), `${weaponId} Lv${level} mask ${mask}`).toBe(true);
          expect(Number.isInteger(overhauled.dpsSub)).toBe(true);
          // Hard rail: total boss damage never exceeds base emitted DPS × OVERHAUL_BOSS_BUDGET_BPS.
          expect(overhauled.dpsSub, `${weaponId} Lv${level} mask ${mask}`).toBeLessThanOrEqual(overhauled.budgetSub);
          // Sanity: no legal build collapses single-target boss DPS below 90 % of baseline.
          expect(overhauled.dpsSub, `${weaponId} Lv${level} mask ${mask}`).toBeGreaterThanOrEqual(baseline.dpsSub * 0.9);
        }
      }
    }
  });
});
