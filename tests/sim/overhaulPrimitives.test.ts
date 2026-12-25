/**
 * Fire Sharker v0.7 — Phase 1 Wave 1.2 Seat 1B Overhaul primitives & weapon behaviors
 * (IMPLEMENTATION_PLAN_V0.7 §2.2 / §3.1), updated for the Refit v2 Wave 1 gate (docs/plans/refit-v2.md §4):
 * every live handler fires the bare tier for any mask, so the pre-v2 card-behavior cases (FLAK / Napalm / MIRV /
 * Breach / Hydra / Tesla) are retired and the N1/N2/N3 primitives are driven directly or through probe handlers.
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
  OVERHAUL_BOSS_BAND_MAX_BPS,
  OVERHAUL_BOSS_BAND_MIN_BPS,
  OVERHAUL_BOSS_BUDGET_BPS as CONTENT_OVERHAUL_BOSS_BUDGET_BPS,
  UPGRADE_MASK_ALL,
  declaredBossFloorDeltaBps,
  declaredBossPeakDeltaBps,
  type WeaponUpgradeDef,
  type WeaponUpgradeId,
  WEAPON_UPGRADES,
  WEAPON_UPGRADES_BY_WEAPON,
  isLegalUpgradeMask,
} from '@content/weaponUpgrades';
import { BPS_ONE, PLAYFIELD_H_FX, PLAYFIELD_W_FX, TICK_HZ } from '@sim/constants';
import { fxAtan2, fxCos, fxMul, fxSin, fxWithinRadius, scaleBps } from '@sim/math/fixed';
import { allocEnemy, allocEnemyBullet, allocBossEnemy, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import { getEvents } from '@sim/state/events';
import { getLiveOverhaulContext } from '@sim/systems/combat';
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
  OVERHAUL_BOSS_TARGET_MAX_BPS,
  OVERHAUL_BOSS_TARGET_MIN_BPS,
  SEGMENT_FLAG,
  SHARD_DAMAGE_BPS,
  SHARD_MAX_AGE_TICKS,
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
  createBaseWeaponBehavior,
  damageSegmentWith,
  ensureOrbiters,
  findEnemyNearIn,
  getOverhaulContext,
  initV07ShotFields,
  isShotActivated,
  overhaulBossConditionBps,
  overhaulBossConditionDamageSub,
  overhaulBossFloorTargetBps,
  overhaulBossPeakTargetBps,
  overhaulBossTargetBps,
  plantOrRefreshAnchor,
  pushHitUidRing,
  resetOverhaulVolley,
  spawnOrbiter,
  spawnShardFan,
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
  type WeaponBehaviorHandler,
} from '@sim/systems/weapons/index';

const PX = 256;
const WEAPON_IDS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer', 'wpn_chakram'];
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

  handler.stepPilot(ctx, p);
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
    expect(OVERHAUL_BOSS_BUDGET_BPS).toBe(17_500);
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

  it('registry exposes exactly the 6 weapon handlers with the full hook surface', () => {
    expect(Object.keys(WEAPON_BEHAVIORS).sort()).toEqual([...WEAPON_IDS].sort());
    for (const weaponId of WEAPON_IDS) {
      const h = WEAPON_BEHAVIORS[weaponId];
      for (const m of [
        'planVolley',
        'fire',
        'onShotHit',
        'onShotKill',
        'onFuseTrigger',
        'onAnchorPulse',
        'stepOrbiters',
        'stepPilot',
        'onGraze',
        'onBomb',
        'hitDamageSub',
        'bossVolleyExpectation',
      ] as const) {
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
  /**
   * Refit v2: no live card tags fuses in Wave 1, so the primitive is driven through probe handlers whose
   * `onFuseTrigger` spawns a 3-shard fan and either consumes the primary (`CONSUME_PROBE`) or keeps it flying
   * into boss parts (`CONTINUE_PROBE`, the FLAK-style boss continuation).
   */
  function shardProbe(keepFlying: boolean): WeaponBehaviorHandler {
    return {
      ...WEAPON_BEHAVIORS.wpn_spread,
      onFuseTrigger(ctx, p, shot) {
        spawnShardFan(ctx, p, shot, 3, 48, shot.angleAng, 1_024, scaleBps(shot.damageSub, SHARD_DAMAGE_BPS), SHARD_MAX_AGE_TICKS);
        return keepFlying;
      },
    };
  }
  const CONSUME_PROBE = shardProbe(false);
  const CONTINUE_PROBE = shardProbe(true);

  function pellet(ctx: V07ShotEmitterContext, p: TestPilot, mode: number, payload: number, radiusFx = 0, ticks = 0): V07ShotSlotView {
    const shot = spawnShotAt(ctx, p, p.x, p.y, 768, 2_304, 896, 700, 0, 60, 2_304 * 60)!;
    tagFuse(shot, mode, payload, radiusFx, ticks);
    return shot;
  }

  it('PROXY triggers on a non-boss enemy inside the radius but never on a boss part', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 3, 0);
    const handler = CONSUME_PROBE;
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
    const { p, ctx } = makeWorld('wpn_spread', 3, 0);
    const handler = CONSUME_PROBE;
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
    const { p, ctx } = makeWorld('wpn_spread', 3, 0);
    const handler = CONSUME_PROBE;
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
    const { p, ctx } = makeWorld('wpn_spread', 3, 0);
    const handler = CONSUME_PROBE;
    const child = pellet(ctx, p, FUSE_MODE.TIMER | FUSE_MODE.PROXY, FUSE_PAYLOAD.SHARDS, 9_216, 1);
    child.genDepth = 1;
    expect(stepFuseShot(ctx, p, child, handler)).toBe(false);
    expect(child.fuseMode).not.toBe(FUSE_MODE.NONE);
    expect(triggerFusePayload(ctx, p, child, handler)).toBe(false);
  });

  it('boss continuation: a PROXY airburst spawns 3 non-boss shards and a continuing pellet flies on into the boss part', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 3, 0);
    const pelletShot = pellet(ctx, p, FUSE_MODE.PROXY | FUSE_MODE.ON_HIT, FUSE_PAYLOAD.SHARDS, 4_608);
    pelletShot.x = p.x;
    pelletShot.y = p.y - 2_048;
    pelletShot.prevX = pelletShot.x;
    pelletShot.prevY = pelletShot.y;
    pelletShot.vx = 0;
    pelletShot.vy = -2_304;
    // A non-boss foe 15 px to the side (inside the 18 px ring, outside the hitbox) and a boss part 40 px ahead.
    const foe = spawnNonBoss(world, pelletShot.x + 15 * PX, pelletShot.y, 1_000_000, 'air', 512);
    const boss = spawnBossPart(world, p.x, p.y - 40 * PX, 2_048);
    const before = boss.hpSub;
    expect(stepFuseShot(ctx, p, pelletShot, CONTINUE_PROBE)).toBe(false);
    expect(pelletShot.active).toBe(true);
    expect(pelletShot.isShrapnel).toBe(false);
    expect(pelletShot.fuseMode).toBe(FUSE_MODE.NONE);
    const shards = liveShots(world).filter((s) => s.genDepth === 1);
    expect(shards).toHaveLength(3);
    for (const shard of shards) {
      expect(shard.isShrapnel).toBe(true);
      expect(shard.fusePayloadKind).toBe(FUSE_PAYLOAD.SHARDS);
      expect(shard.hitUids).toEqual(pelletShot.hitUids);
      expect(shard.spawnedTick).toBe(world.tick);
    }
    // The pellet travels on and damages the boss part normally (shards never do).
    for (let t = 0; t < 20 && boss.hpSub === before; t++) stepHarness(world, ctx, p);
    expect(boss.hpSub).toBeLessThan(before);
    expect(foe.hpSub).toBe(1_000_000);
  });

  it('split children: non-boss homing children inherit the parent lineage and never fuse again', () => {
    const { world, p, ctx } = makeWorld('wpn_seeker', 3, 0);
    const missile = spawnShotAt(ctx, p, p.x, p.y - 4_096, 768, 1_536, 768, 900, 0, 90, 1_536 * 90)!;
    missile.turnRateAng = 14;
    tagFuse(missile, FUSE_MODE.PROXY, FUSE_PAYLOAD.SPLIT, 8_192, 0);
    expect(spawnSplitChildren(ctx, p, missile, 3, 48, 5_000, false, true)).toBe(3);
    expect(ctx.countPilotChildShots(p, FUSE_PAYLOAD.SPLIT)).toBe(3);
    const children = liveShots(world).filter((s) => s.genDepth === 1);
    expect(children).toHaveLength(3);
    for (const c of children) {
      expect(c.isShrapnel).toBe(true);
      expect(c.turnRateAng).toBe(missile.turnRateAng);
      expect(c.fusePayloadKind).toBe(FUSE_PAYLOAD.SPLIT);
      expect(c.fuseMode).toBe(FUSE_MODE.NONE);
      expect(triggerFusePayload(ctx, p, c, CONSUME_PROBE)).toBe(false);
    }
  });

  it('spawnedTick: children claimed below their parent activate strictly the next tick regardless of pool index', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 3, 0);
    const handler = CONTINUE_PROBE;
    // Claim the lowest pool slots so the pellet sits at a higher index than its children will be.
    for (let i = 0; i < 6; i++) spawnShotAt(ctx, p, 0, 0, 768, 0, 256, 0, 0, 600, 0);
    const pelletShot = pellet(ctx, p, FUSE_MODE.PROXY, FUSE_PAYLOAD.SHARDS, 4_608);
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

  it('stepPlantedAnchor counts down, pulses on its interval (non-boss only) and frees itself at expiry', () => {
    const { world, p, ctx } = makeWorld('wpn_flame', 3, 0);
    const a = plantOrRefreshAnchor(ctx, p, 40_000, 40_000, TICKS, RADIUS, PULSE, DMG, 4, MERGE_RADIUS_FX)!;
    expect(anchors(world)).toEqual([a]);
    const foe = spawnNonBoss(world, a.x + 8 * PX, a.y, 100_000, 'ground', 512);
    const boss = spawnBossPart(world, a.x - 8 * PX, a.y, 512);
    const bossBefore = boss.hpSub;
    let pulses = 0;
    let lastHp = foe.hpSub;
    for (let t = 0; t < TICKS + 2 && a.active; t++) {
      stepPlantedAnchor(ctx, p, a, WEAPON_BEHAVIORS.wpn_flame);
      if (foe.hpSub < lastHp) pulses += 1;
      lastHp = foe.hpSub;
    }
    expect(a.active).toBe(false);
    expect(anchors(world)).toHaveLength(0);
    expect(pulses).toBeGreaterThanOrEqual(Math.floor((TICKS - 1) / PULSE));
    expect(boss.hpSub).toBe(bossBefore);
  });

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

  it('hitsGround false skips ground without spending a hit and defaults to true on the next step', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 3, 0);
    const orb = spawnOrbiter(ctx, p, RADIUS, 0, DMG, 600, false, 0)!;
    const ground = spawnNonBoss(world, orb.x, orb.y, 10_000, 'ground');
    const air = spawnNonBoss(world, orb.x, orb.y, 10_000, 'air');
    syncOrStepPilotOrbiters(ctx, p, null, 0, { hitsGround: false });
    expect(ground.hpSub).toBe(10_000);
    expect(air.hpSub).toBe(10_000 - DMG);
    expect(orb.hitUids).toEqual([air.uid]);
    syncOrStepPilotOrbiters(ctx, p, null);
    expect(ground.hpSub).toBe(10_000 - DMG);
  });

  it('D-086 reports guarded core armor on a cut mine even with zero ordinary armor', () => {
    const { world, p } = makeWorld('wpn_spread', 3, 0);
    const ctx = getLiveOverhaulContext(world, CONTENT_REGISTRY);
    const core = spawnBossPart(world, p.x, p.y + PROBE_DY_FX);
    world.boss.coreUid = core.uid;
    world.boss.coreUids.push(core.uid);
    core.coreArmoredAtTickStart = true;
    const mine = spawnBullet(world, core.x, core.y, 'mine');
    mine.heldByEnemyUid = core.uid;
    mine.grabDamageSub = 1_000;
    core.grabHeldBulletUid = mine.uid;
    expect(ctx.cutOrdnance(p, mine)).toBe(true);
    expect(core.hpSub).toBe(PROBE_HP_SUB - 250);
    expect(getEvents(world.events).find(e => e.type === 'enemy_hit')).toMatchObject({
      armored: true, value: core.uid, chain: 1,
    });
  });

  it('optional hit radius reaches a hull at 6 px and rearms on the next 12-tick cycle', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 3, 0);
    const params = { orbitHitRadiusFx: 1_536, orbitRearmTicks: 12 };
    const orb = spawnOrbiter(ctx, p, RADIUS, 0, DMG, 600, false, 0, params)!;
    const foe = spawnNonBoss(world, orb.x + 1_536 + 256, orb.y, 10_000, 'ground', 256);
    const outside = spawnNonBoss(world, orb.x + 1_536 + 257, orb.y, 10_000, 'air', 256);
    for (let i = 0; i < 12; i++) syncOrStepPilotOrbiters(ctx, p, null, 0, params);
    expect(foe.hpSub).toBe(10_000 - DMG);
    syncOrStepPilotOrbiters(ctx, p, null, 0, params);
    expect(foe.hpSub).toBe(10_000 - 2 * DMG);
    expect(outside.hpSub).toBe(10_000);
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

/* ------------------------------------------------------------------ */
/* Tesla Pylon & boss DPS rail                                         */
/* ------------------------------------------------------------------ */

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
    expect(base).toBe(107_820);
    expect(budget).toBe(Math.trunc((107_820 * 17_500) / 10_000));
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

/** Weapons whose W2 seat has landed its cards (covered by `tests/sim/overhauls/<weapon>.test.ts` instead of this gate). */
const W2_LANDED: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer', 'wpn_chakram'];
const GATED_WEAPON_IDS: readonly WeaponId[] = WEAPON_IDS.filter((w) => !W2_LANDED.includes(w));

describe('Refit v2 Wave 1 gate — every live handler fires the bare tier for any mask', () => {
  function volleySignature(weaponId: WeaponId, level: WeaponLevel, mask: number): string {
    const { world, p, ctx } = makeWorld(weaponId, level, mask);
    fire(ctx, p);
    return liveShots(world)
      .map((s) => [s.x, s.y, s.vx, s.vy, s.radiusFx, s.damageSub, s.pierceRemaining, s.maxAgeTicks, s.shotBehavior, s.fuseMode, s.armorPenBps].join(','))
      .join('|');
  }

  it('every legal mask (all partial + end builds) emits exactly the mask-0 volley at every level', () => {
    const masks = new Set<number>();
    for (let m = 1; m <= UPGRADE_MASK_ALL; m++) if (isLegalUpgradeMask(m)) masks.add(m);
    for (const weaponId of GATED_WEAPON_IDS) {
      for (const level of LEVELS) {
        const bare = volleySignature(weaponId, level, 0);
        expect(bare.length, `${weaponId} Lv${level}`).toBeGreaterThan(0);
        for (const mask of masks) expect(volleySignature(weaponId, level, mask), `${weaponId} Lv${level} mask ${mask}`).toBe(bare);
      }
    }
  });

  it('the boss expectation models every mask and FOCUS state as the bare tier; hit damage passes through', () => {
    const cx = PLAYFIELD_W_FX >> 1;
    const geo = { cx, cy: 78_000, tx: cx, ty: 78_000 + PROBE_DY_FX, tr: PROBE_RADIUS_FX };
    for (const weaponId of GATED_WEAPON_IDS) {
      const handler = WEAPON_BEHAVIORS[weaponId];
      for (const level of LEVELS) {
        const tierDef = getWeaponTier(TABLES.weapons[weaponId], level);
        const bare = handler.bossVolleyExpectation(TABLES, tierDef, level, 0, geo, false);
        expect(bare).toBeGreaterThan(0);
        for (const mask of legalEndBuilds()) {
          expect(handler.bossVolleyExpectation(TABLES, tierDef, level, mask, geo, false)).toBe(bare);
          // W2 PL-7: Collimator reshapes focused fire (tests/sim/overhauls/beam.test.ts models it).
          if (weaponId !== 'wpn_beam') expect(handler.bossVolleyExpectation(TABLES, tierDef, level, mask, geo, true)).toBe(bare);
        }
      }
      const { world, p, ctx } = makeWorld(weaponId, 3, 0x1ff);
      const e = spawnNonBoss(world, p.x, p.y - 30 * PX);
      const shot = spawnShotAt(ctx, p, p.x, p.y, 768, 2_304, 896, 700, 0, 60, 2_304 * 60)!;
      expect(handler.hitDamageSub(ctx, p, shot, e, 1_234)).toBe(1_234);
    }
  });
});

describe('1B smoke — 54 Overhauls across Lv 1..6 emit finite integer shots', () => {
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

  it('every weapon × Lv 1..6: baseline + all 12 legal end builds keep single-target boss DPS finite, non-collapsing and inside the 1.75× rail', { timeout: 120_000 }, () => {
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
          // Sanity: no legal build collapses single-target boss DPS. This harness fires raw volleys without the boss
          // calibration, so Overhauls v3 costs show here at full strength (Torch unfocused Heat × Aegis Ring = 0.8 × 0.75
          // = 0.60×); the calibrated [1.00×, 1.60×] band is `tests/sim/v07Balance.test.ts`'s job (D-077).
          expect(overhauled.dpsSub, `${weaponId} Lv${level} mask ${mask}`).toBeGreaterThanOrEqual(baseline.dpsSub * 0.5);
        }
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* Overhauls v3 W8a — two-state boss target and condition level        */
/* ------------------------------------------------------------------ */

describe('W8a — two-state boss target (floor → peak by condition, D-076)', () => {
  /** `TABLES` with some card fields overridden (synthetic floor / peak / ceiling probes). */
  const withCards = (patch: Partial<Record<WeaponUpgradeId, Partial<WeaponUpgradeDef>>>): V07WeaponTables => ({
    ...TABLES,
    weaponUpgrades: Object.fromEntries(
      Object.entries(WEAPON_UPGRADES).map(([id, def]) => [id, { ...def, ...(patch[id as WeaponUpgradeId] ?? {}) }]),
    ) as V07WeaponTables['weaponUpgrades'],
  });
  const fam = (family: number, rank: number): number => {
    let m = 0;
    for (let r = 1; r <= rank; r++) m |= 1 << upgradeBit(family, r);
    return m;
  };
  const probeShot = (weaponId: WeaponId, mask: number, conditionBps: number): V07ShotSlotView =>
    ({ weaponId, upgradeMask: mask, conditionBps, genDepth: 0, shotBehavior: SHOT_BEHAVIOR.STANDARD }) as unknown as V07ShotSlotView;
  /** Torch cards pinned at their W8a values (LANCE II/III 0 → share, the rest unconditional, 13_150 ceiling) so the
   *  arithmetic below does not follow the live seeds. */
  const W8A_TORCH: Partial<Record<WeaponUpgradeId, readonly [floor: number, peak: number]>> = {
    wu_flame_lance_1: [600, 600], wu_flame_lance_2: [0, 600], wu_flame_lance_3: [0, 1_000],
    wu_flame_napalm_1: [400, 400], wu_flame_napalm_2: [500, 500], wu_flame_napalm_3: [800, 800],
    wu_flame_backdraft_1: [500, 500], wu_flame_backdraft_2: [600, 600], wu_flame_backdraft_3: [800, 800],
  };
  const torch = withCards(
    Object.fromEntries(
      Object.entries(W8A_TORCH).map(([id, [floor, peak]]) => [id, { bossFloorDeltaBps: floor, bossPeakDeltaBps: peak, bossTargetCeilingBps: 13_150 }]),
    ),
  );

  it('the sim band clamps are the value twins of the content band [1.00×, 1.60×]', () => {
    expect(OVERHAUL_BOSS_TARGET_MIN_BPS).toBe(OVERHAUL_BOSS_BAND_MIN_BPS);
    expect(OVERHAUL_BOSS_TARGET_MAX_BPS).toBe(OVERHAUL_BOSS_BAND_MAX_BPS);
    expect([OVERHAUL_BOSS_TARGET_MIN_BPS, OVERHAUL_BOSS_TARGET_MAX_BPS]).toEqual([10_000, 16_000]);
  });

  it('mask 0 is exactly BPS_ONE in every state; unclipped masks hit BPS_ONE + Σ floor / Σ peak', () => {
    for (const weaponId of WEAPON_IDS) {
      expect(overhaulBossFloorTargetBps(TABLES, weaponId, 0)).toBe(BPS_ONE);
      expect(overhaulBossPeakTargetBps(TABLES, weaponId, 0)).toBe(BPS_ONE);
      for (const c of [0, 5_000, BPS_ONE]) expect(overhaulBossTargetBps(TABLES, weaponId, 0, c)).toBe(BPS_ONE);
      for (let mask = 1; mask <= UPGRADE_MASK_ALL; mask++) {
        if (!isLegalUpgradeMask(mask)) continue;
        const peak = overhaulBossPeakTargetBps(TABLES, weaponId, mask);
        const floor = overhaulBossFloorTargetBps(TABLES, weaponId, mask);
        expect(overhaulBossTargetBps(TABLES, weaponId, mask, 0)).toBe(floor);
        expect(overhaulBossTargetBps(TABLES, weaponId, mask, BPS_ONE)).toBe(peak);
        if (BPS_ONE + declaredBossPeakDeltaBps(weaponId, mask) <= WEAPON_UPGRADES[upgradeId(weaponId, 0, 1)].bossTargetCeilingBps) {
          expect(peak, `${weaponId} ${mask}`).toBe(BPS_ONE + declaredBossPeakDeltaBps(weaponId, mask));
          expect(floor, `${weaponId} ${mask}`).toBe(BPS_ONE + declaredBossFloorDeltaBps(weaponId, mask));
        }
      }
    }
  });

  it('interpolates linearly from floor to peak, clamps the condition to 0..10_000 and keeps the swing under a clipped peak', () => {
    // Torch LANCE III (pinned W8a values): floor = the Jet Lance share (1.06×), peak = 1.22×.
    const lance = fam(0, 3);
    expect(overhaulBossFloorTargetBps(torch, 'wpn_flame', lance)).toBe(10_600);
    expect(overhaulBossPeakTargetBps(torch, 'wpn_flame', lance)).toBe(12_200);
    expect(overhaulBossTargetBps(torch, 'wpn_flame', lance, 2_500)).toBe(11_000);
    expect(overhaulBossTargetBps(torch, 'wpn_flame', lance, -40)).toBe(10_600);
    expect(overhaulBossTargetBps(torch, 'wpn_flame', lance, 99_999)).toBe(12_200);
    // LANCE III + BACKDRAFT II declares Σ peak 3_300 over the 13_150 ceiling: the floor keeps its 1_600 distance.
    const clipped = lance | fam(2, 2);
    expect(overhaulBossPeakTargetBps(torch, 'wpn_flame', clipped)).toBe(13_150);
    expect(overhaulBossFloorTargetBps(torch, 'wpn_flame', clipped)).toBe(11_550);
    // Signed deltas: a negative declared floor never takes the target under the D-077 1.00× band floor (no live card
    // declares one since Overhauls v4); peaks stop at 1.60×.
    const tables = withCards({
      ...Object.fromEntries(WEAPON_UPGRADES_BY_WEAPON.wpn_spread.map((id) => [id, { bossTargetCeilingBps: 16_000 }])),
      // Pinned here so the arithmetic below does not follow the live Shrike seeds.
      wu_spread_buckshot_1: { bossFloorDeltaBps: 600, bossPeakDeltaBps: 600, bossTargetCeilingBps: 16_000 },
      wu_spread_buckshot_2: { bossFloorDeltaBps: 600, bossPeakDeltaBps: 600, bossTargetCeilingBps: 16_000 },
      wu_spread_buckshot_3: { bossFloorDeltaBps: -2_500, bossPeakDeltaBps: 4_000, bossTargetCeilingBps: 16_000 },
    });
    const buckshot = fam(0, 3);
    expect(overhaulBossFloorTargetBps(tables, 'wpn_spread', buckshot)).toBe(BPS_ONE);
    expect(overhaulBossPeakTargetBps(tables, 'wpn_spread', buckshot)).toBe(BPS_ONE + 600 + 600 + 4_000);
    expect(overhaulBossTargetBps(tables, 'wpn_spread', buckshot, 5_000)).toBe(BPS_ONE + 2_600);
    const deep = withCards({
      ...Object.fromEntries(WEAPON_UPGRADES_BY_WEAPON.wpn_spread.map((id) => [id, { bossTargetCeilingBps: 20_000 }])),
      wu_spread_buckshot_3: { bossFloorDeltaBps: -9_000, bossPeakDeltaBps: 9_000, bossTargetCeilingBps: 20_000 },
    });
    expect(overhaulBossPeakTargetBps(deep, 'wpn_spread', buckshot)).toBe(16_000);
    expect(overhaulBossFloorTargetBps(deep, 'wpn_spread', buckshot)).toBe(BPS_ONE);
  });

  it('condition level: the base handler returns the stamp, a handler without the hook falls back to it, and both clamp', () => {
    const { ctx, p, world } = makeWorld('wpn_spread', 6, 0);
    const part = world.pools.enemies[allocBossEnemy(world)]! as EnemySlot;
    part.bossPartId = BOSS_PART_ID;
    const base = createBaseWeaponBehavior(() => 1);
    expect(typeof base.bossConditionBps).toBe('function');
    const { bossConditionBps: _omit, ...bare } = base;
    const hookless = bare as WeaponBehaviorHandler;
    expect(hookless.bossConditionBps).toBeUndefined();
    for (const [stamp, expected] of [[0, 0], [3_700, 3_700], [BPS_ONE, BPS_ONE], [-5, 0], [12_000, BPS_ONE]] as const) {
      const shot = probeShot('wpn_spread', fam(0, 1), stamp);
      expect(overhaulBossConditionBps(ctx, base, p, shot, part)).toBe(expected);
      expect(overhaulBossConditionBps(ctx, hookless, p, shot, part)).toBe(expected);
    }
    const refined: WeaponBehaviorHandler = { ...base, bossConditionBps: () => 6_000 };
    expect(overhaulBossConditionBps(ctx, refined, p, probeShot('wpn_spread', fam(0, 1), 0), part)).toBe(6_000);
  });

  it('condition damage factor: unchanged at the peak or when floor == peak, else dmg × T(condition) / T(peak)', () => {
    const { p, world } = makeWorld('wpn_flame', 6, 0);
    const ctx = getOverhaulContext(world, torch);
    const part = world.pools.enemies[allocBossEnemy(world)]! as EnemySlot;
    part.bossPartId = BOSS_PART_ID;
    const base = createBaseWeaponBehavior(() => 1);
    // Every unconditional card (floor == peak, pinned W8a Torch values): no change at any condition.
    for (const c of [0, 5_000, BPS_ONE]) {
      expect(overhaulBossConditionDamageSub(ctx, base, p, probeShot('wpn_flame', fam(1, 3), c), part, 12_345)).toBe(12_345);
      expect(overhaulBossConditionDamageSub(ctx, base, p, probeShot('wpn_flame', 0, c), part, 12_345)).toBe(12_345);
    }
    const lance = fam(0, 3);
    expect(overhaulBossConditionDamageSub(ctx, base, p, probeShot('wpn_flame', lance, BPS_ONE), part, 12_200)).toBe(12_200);
    expect(overhaulBossConditionDamageSub(ctx, base, p, probeShot('wpn_flame', lance, 0), part, 12_200)).toBe(10_600);
    expect(overhaulBossConditionDamageSub(ctx, base, p, probeShot('wpn_flame', lance, 5_000), part, 12_200)).toBe(11_400);
  });

  it('every live handler resolves a condition in 0..10_000 (the base default or its own hook)', () => {
    const { ctx, p, world } = makeWorld('wpn_flame', 6, 0);
    const part = world.pools.enemies[allocBossEnemy(world)]! as EnemySlot;
    part.bossPartId = BOSS_PART_ID;
    for (const weaponId of WEAPON_IDS) {
      const c = overhaulBossConditionBps(ctx, WEAPON_BEHAVIORS[weaponId], p, probeShot(weaponId, fam(0, 1), 4_000), part);
      expect(c, weaponId).toBeGreaterThanOrEqual(0);
      expect(c, weaponId).toBeLessThanOrEqual(BPS_ONE);
    }
  });

  it('R1-Minor: intangible enemies (bossPresence = 3) are skipped by isNonBossTarget, damageSegmentWith, findEnemyNearIn, anchors and orbiters', () => {
    const { world, p, ctx } = makeWorld('wpn_spread', 3, 0);
    const intangibleAir = spawnNonBoss(world, p.x, p.y - 10 * PX, 10_000, 'air', 1_024);
    intangibleAir.bossPresence = 3;
    const intangibleBoss = spawnBossPart(world, p.x, p.y - 10 * PX, 1_024, 10_000);
    intangibleBoss.bossPresence = 3;

    expect(ctx.nonBossSplash(p, intangibleAir.x, intangibleAir.y, 4_096, 2_000, 'splash')).toBe(0);
    expect(ctx.findNonBossEnemy(intangibleAir.x, intangibleAir.y, 4_096)).toBeNull();
    expect(findEnemyNearIn(world, intangibleAir.x, intangibleAir.y, 4_096, false)).toBeNull();
    expect(findEnemyNearIn(world, intangibleAir.x, intangibleAir.y, 4_096, true)).toBeNull();
    expect(
      damageSegmentWith(
        ctx,
        p,
        p.x,
        p.y,
        p.x,
        p.y - 20 * PX,
        2_048,
        2_000,
        SEGMENT_FLAG.AIR | SEGMENT_FLAG.GROUND | SEGMENT_FLAG.BOSS_PARTS,
      ),
    ).toBe(0);

    const anchor = plantOrRefreshAnchor(ctx, p, intangibleAir.x, intangibleAir.y, 10, 4_096, 1, 1_000, 4, MERGE_RADIUS_FX)!;
    stepPlantedAnchor(ctx, p, anchor, WEAPON_BEHAVIORS.wpn_spread);
    const orb = spawnOrbiter(ctx, p, 10 * PX, 0, 1_000, 60, false, 0)!;
    orb.orbitAngleAng = 768; // straight up at p.y - 10 * PX
    syncOrStepPilotOrbiters(ctx, p, null);

    expect(intangibleAir.hpSub).toBe(10_000);
    expect(intangibleBoss.hpSub).toBe(10_000);
  });
});
