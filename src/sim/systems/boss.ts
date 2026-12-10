/**
 * Generalized multi-core / staged boss runtime: spawn, per-tick AI (entry, 4 motion
 * variants, core_hp & parts_destroyed phase transitions, activeFromPhase staged part
 * activation, per-armorGroup tick-start snapshots, core/part attacks with capsule beams,
 * encounter-relative spirals, phase adds, optional point-blank thermal flak) and
 * end-of-fight settlement (kill precedence over timeout, full-dismantle & D1/D4 hooks).
 */
import type {
  BossDef,
  BossId,
  BossMotionDef,
  BossPartDef,
  BossPartId,
  BossPhaseDef,
  ContentRegistry,
  EnemyAttackDef,
  EnemyAttackPattern,
  EnemyDef,
  PointBlankHazardDef,
  SpawnEventDef,
} from '@content/types';
import {
  ARCADE_PURE_BOSS_HP_BPS,
  BOSS_DEATH_HITSTOP_TICKS,
  BOSS_HULL_SOURCE_UID,
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  COOP_BOSS_HP_SCALE_BPS,
  DEFAULT_BOSS_HP_MULT_BPS,
  FX_SCALE,
  MAX_WIND_FORCE_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  RESPAWN_IFRAMES_TICKS,
  SECTOR_CLEAR_GRACE_TICKS,
  TICK_NEVER,
} from '@sim/constants';
import {
  absInt,
  clampInt,
  divTrunc,
  fxAimVelocity,
  fxAtan2,
  fxCos,
  fxHypot,
  fxMul,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import {
  allocBossEnemy,
  allocEnemy,
  allocEnemyBullet,
  allocHazard,
  freeSlot,
  type EnemyBulletSlot,
  type EnemySlot,
  type HazardSlot,
} from '@sim/state/pools';
import type { BossRuntimeState, PlayerState, WorldState } from '@sim/state/world';
import { addScore, awardExtend } from './economy';
import { cancelBeamsForSource, computeBeamMaxAgeTicks, populateBeamFields } from './enemies';
import { jamTimerAdvances } from './overhaulCore';
import { grantFullDismantleReroll } from './refitOffer';
import { ENTRY_STEP, pathEntryStep, spawnLeadInTicks } from './spawnLeadIn';
import { initEnemyShutter, initPathVelocity } from './timeline';
import { threatRankDef } from './threat';

type ExtendedEnemyAttackPattern = EnemyAttackPattern | 'beam' | 'rail_line';

/* ------------------------------------------------------------------ */
/* Tunables (boss runtime only; content data lives in @content/bosses) */
/* ------------------------------------------------------------------ */

const BOSS_ENTRY_Y_FX = -12_288;
const BOSS_ENTRY_TICKS = 120;
/** Spiral rotation speed for boss spiral patterns (Angle1024 per encounter tick). */
const SPIRAL_ANG_PER_TICK = 7;
const ANGLE_PERIOD = 1024;
const ANGLE_DOWN = 256;
const HAZARD_ORB_RADIUS_FX = 640;
const MORTAR_BURST_ORB_COUNT = 8;
const THERMAL_AURA_TICK_INTERVAL = 15;
/** The aura is re-armed every burning tick, so 2 ticks is one tick of slack past a missed refresh. */
const THERMAL_AURA_REFRESH_TICKS = 2;
/** Default lifetime for stationary boss ordnance (e.g. cryo-mines with speedFx === 0). */
const STATIC_BOSS_BULLET_MAX_AGE_TICKS = 600;
/** Sentinel for a fully spawned phase spawn event in `boss.attackTimers`. */
const SPAWN_EVENT_DONE = -1;
/** Continuous velocity-bounded phase-motion slew cap (1.5 px/t = 384 fx/t; zero snap-teleports). */
const MAX_BOSS_SLEW_FX = 384;
/** S3 molten slag trough X positions (34 px left / 236 px right). */
const SLAG_TROUGH_LEFT_X_FX = 34 * FX_SCALE;
const SLAG_TROUGH_RIGHT_X_FX = 236 * FX_SCALE;
const SLAG_DEFAULT_Y_FX = 240 * FX_SCALE;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

/** True iff `uid` belongs to one of the active boss's `role: 'core'` parts. */
export function isBossCoreUid(boss: BossRuntimeState, uid: number): boolean {
  if (uid < 0) return false;
  if (boss.coreUids.length > 0) return boss.coreUids.includes(uid);
  return uid === boss.coreUid;
}

const bossSectorHpMultCache = new WeakMap<ContentRegistry, Map<BossId, number>>();

/**
 * `SectorDef.bossHpMultBps` of the boss's canonical campaign stage (Core S1–S6 / Classic C2–C10),
 * so Boss Practice scales against the boss's home stage rather than wherever it is fought.
 */
function canonicalBossHpMultBps(registry: ContentRegistry, bossId: BossId): number {
  let cache = bossSectorHpMultCache.get(registry);
  if (cache === undefined) {
    cache = new Map<BossId, number>();
    for (const id of registry.sectorOrder) {
      const def = registry.sectors[id];
      if (def.bossId !== null) cache.set(def.bossId, def.bossHpMultBps ?? DEFAULT_BOSS_HP_MULT_BPS);
    }
    if (registry.classicSectors !== undefined && registry.classicSectorOrder !== undefined) {
      for (const id of registry.classicSectorOrder) {
        const def = registry.classicSectors[id];
        if (def !== undefined && def.bossId !== null) cache.set(def.bossId, def.bossHpMultBps ?? DEFAULT_BOSS_HP_MULT_BPS);
      }
    }
    bossSectorHpMultCache.set(registry, cache);
  }
  return cache.get(bossId) ?? DEFAULT_BOSS_HP_MULT_BPS;
}

/** Stage + Arcade-Pure boss HP multiplier (identical composition order in both core HP helpers: Threat → stage → pure). */
function stageAndPureHpMultBps(world: WorldState, bossDef: BossDef, registry: ContentRegistry): number {
  const stageBps = canonicalBossHpMultBps(registry, bossDef.id);
  return world.rules.arcadePure ? scaleBps(stageBps, ARCADE_PURE_BOSS_HP_BPS) : stageBps;
}

function soloCoreMaxHpSubForBoss(world: WorldState, bossDef: BossDef, registry: ContentRegistry): number {
  const threatHpBps = threatRankDef(registry, world.rules.threatRank).bossHpBps;
  const stageAndPureBps = stageAndPureHpMultBps(world, bossDef, registry);
  let total = 0;
  for (const part of bossDef.parts) {
    if (part.role === 'core') total += scaleBps(scaleBps(part.maxHpSub, threatHpBps), stageAndPureBps);
  }
  return total;
}

function bossHpScaleBps(world: WorldState, bossDef: BossDef, registry: ContentRegistry): number {
  let baseScale: number = world.mode === 'coop' ? bossDef.coopHpScaleBps : BPS_ONE;
  // Once a co-op boss has been rescaled down for a solo survivor, newly unfolding staged parts
  // (e.g. S6 Otakebi Ph2/Ph3) also spawn at 1.0x solo HP rather than 1.8x.
  if (world.mode === 'coop' && world.boss.active) {
    if (world.boss.coopSoloRescaled) {
      baseScale = BPS_ONE;
    } else if (world.boss.coreMaxHpSub > 0) {
      const soloCoreMax = soloCoreMaxHpSubForBoss(world, bossDef, registry);
      if (world.boss.coreMaxHpSub <= soloCoreMax) baseScale = BPS_ONE;
    }
  }
  const threatHpBps = threatRankDef(registry, world.rules.threatRank).bossHpBps;
  return scaleBps(scaleBps(baseScale, threatHpBps), stageAndPureHpMultBps(world, bossDef, registry));
}

function hasCoopSoloSurvivor(world: WorldState): boolean {
  if (world.mode !== 'coop') return false;
  const p0 = world.players[0];
  const p1 = world.players[1];
  if (!p0.active || !p1.active) return false;
  const p0Out = p0.status === 'SittingOut' || p0.status === 'Eliminated';
  const p1Out = p1.status === 'SittingOut' || p1.status === 'Eliminated';
  return p0Out !== p1Out;
}

/**
 * Co-op SittingOut HP Rescale: when one co-op pilot is (or transitions to) `SittingOut`/`Eliminated`
 * while a boss is active and the other pilot is still fighting, rescale remaining boss part
 * and core HP by `10_000 / 18_000` (`>= 1`) at most once per fight.
 */
export function rescaleCoopBossForSoloSurvivor(world: WorldState, registry: ContentRegistry): boolean {
  const boss = world.boss;
  if (
    world.mode !== 'coop' ||
    !boss.active ||
    boss.defeated ||
    boss.timedOut ||
    boss.bossId === null ||
    boss.coopSoloRescaled
  ) {
    return false;
  }
  const bossDef = registry.bosses[boss.bossId];
  if (bossDef === undefined) return false;
  const soloCoreMax = soloCoreMaxHpSubForBoss(world, bossDef, registry);
  if (boss.coreMaxHpSub <= soloCoreMax) {
    boss.coopSoloRescaled = true;
    return false;
  }

  const enemies = world.pools.enemies;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
    slot.hpSub = maxInt(1, divTrunc(slot.hpSub * BPS_ONE, COOP_BOSS_HP_SCALE_BPS));
    slot.maxHpSub = maxInt(1, divTrunc(slot.maxHpSub * BPS_ONE, COOP_BOSS_HP_SCALE_BPS));
  }
  boss.coopSoloRescaled = true;
  boss.coreMaxHpSub = maxInt(1, divTrunc(boss.coreMaxHpSub * BPS_ONE, COOP_BOSS_HP_SCALE_BPS));
  boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, bossHpScaleBps(world, bossDef, registry));
  return true;
}

function bossAttackCooldownTicks(world: WorldState, registry: ContentRegistry, baseCooldownTicks: number): number {
  const threatCdBps = threatRankDef(registry, world.rules.threatRank).attackCooldownBps;
  return threatCdBps !== BPS_ONE ? maxInt(1, scaleBps(baseCooldownTicks, threatCdBps)) : baseCooldownTicks;
}

function activeBossPhase(boss: BossRuntimeState, bossDef: BossDef): BossPhaseDef {
  if (boss.enrageVariant > 0 && bossDef.enragePhases !== undefined) {
    for (const ep of bossDef.enragePhases) {
      if (ep.variantIndex === boss.enrageVariant) return ep;
    }
  }
  return at(bossDef.phases, clampInt(boss.phaseIndex, 0, maxInt(0, bossDef.phases.length - 1)));
}

function activeBossMotion(boss: BossRuntimeState, bossDef: BossDef): BossMotionDef {
  return activeBossPhase(boss, bossDef).motion ?? bossDef.motion;
}

function partPosition(boss: BossRuntimeState, bossDef: BossDef, part: BossPartDef): { x: number; y: number } {
  let x = boss.x + part.offsetXFx;
  let y = boss.y + part.offsetYFx;
  if (
    part.slidePeriodTicks !== undefined &&
    part.slidePeriodTicks > 0 &&
    ((part.slideOffsetXFx !== undefined && part.slideOffsetXFx !== 0) ||
      (part.slideOffsetYFx !== undefined && part.slideOffsetYFx !== 0))
  ) {
    // Raised-cosine oscillation: 0 at phase 0, full slideOffset*Fx at half-period, 0 at full period.
    const rawPhase = (boss.elapsedTicks + (part.slidePhaseOffsetTicks ?? 0)) % part.slidePeriodTicks;
    const phaseTick = rawPhase < 0 ? rawPhase + part.slidePeriodTicks : rawPhase;
    const angle = divTrunc(phaseTick * ANGLE_PERIOD, part.slidePeriodTicks) & (ANGLE_PERIOD - 1);
    const factorFx = divTrunc(FX_SCALE - fxCos(angle), 2);
    if (part.slideOffsetXFx !== undefined && part.slideOffsetXFx !== 0) {
      x = clampInt(x + fxMul(part.slideOffsetXFx, factorFx), 0, PLAYFIELD_W_FX);
    }
    if (part.slideOffsetYFx !== undefined && part.slideOffsetYFx !== 0) {
      y += fxMul(part.slideOffsetYFx, factorFx);
    }
  }
  const motion = activeBossMotion(boss, bossDef);
  if (motion.kind === 'twin_orbit' && motion.separationFx > 0) {
    const period = maxInt(1, motion.periodTicks);
    const angle = divTrunc(boss.motionState.phaseAng * ANGLE_PERIOD, period) & (ANGLE_PERIOD - 1);
    const orbitHalf = divTrunc(motion.separationFx, 2);
    const orbitDx = fxMul(fxSin(angle), orbitHalf);
    const orbitDy = fxMul(fxSin((angle * 2) & (ANGLE_PERIOD - 1)), divTrunc(orbitHalf, 2));
    const sign = (part.armorGroup & 1) === 0 ? -1 : 1;
    x = clampInt(x + sign * orbitDx, 0, PLAYFIELD_W_FX);
    y += -sign * orbitDy;
  }
  return { x, y };
}

function spawnBossPart(
  world: WorldState,
  bossDef: BossDef,
  part: BossPartDef,
  hpScaleBps: number,
  coreHpScaleBps: number,
): boolean {
  const index = allocBossEnemy(world);
  if (index === -1) return false;
  const boss = world.boss;
  const slot = at(world.pools.enemies, index);
  const scaledHp = scaleBps(part.maxHpSub, hpScaleBps);
  const initialHp =
    part.role === 'core' && coreHpScaleBps !== BPS_ONE
      ? maxInt(1, scaleBps(scaledHp, coreHpScaleBps))
      : scaledHp;
  const pos = partPosition(boss, bossDef, part);
  slot.bossPartId = part.id;
  slot.layer = bossDef.layer;
  slot.x = pos.x;
  slot.y = pos.y;
  slot.spawnX = pos.x;
  slot.spawnY = pos.y;
  slot.hpSub = initialHp;
  slot.maxHpSub = scaledHp;
  slot.armorBps = part.armorBps;
  slot.radiusFx = part.hitboxRadiusFx;
  slot.bodyRadiusFx = part.hitboxRadiusFx;
  slot.contactDamageSub = part.contactDamageSub;
  slot.scoreValue = part.scoreReward;
  slot.capacitorValue = part.capacitorValue;
  slot.explosionSize = 'large';
  slot.path = 'straight';
  // Persisted per-part armorGroup; cores keep shutterOpen = true and store tick-start armor in coreArmoredAtTickStart.
  slot.stateParam = part.armorGroup;
  slot.shutterOpen = true;
  slot.coreArmoredAtTickStart = false;
  slot.attackTimers = part.attacks.map((attack) => attack.firstShotDelayTicks);
  if (part.role === 'core') {
    if (boss.coreUid < 0) boss.coreUid = slot.uid;
    boss.coreUids.push(slot.uid);
  } else {
    boss.totalHardpoints += 1;
  }
  return true;
}

/**
 * Total core HP across all living spawned cores plus still-dormant cores (`activeFromPhase > phaseIndex`),
 * so `parts_destroyed` bosses with a Phase-3 core report 100% core HP until the core actually unfolds.
 */
function computeTotalCoreHpSub(world: WorldState, bossDef: BossDef, hpScaleBps: number): number {
  const boss = world.boss;
  let hp = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (slot.active && slot.bossPartId !== null && isBossCoreUid(boss, slot.uid) && slot.hpSub > 0) {
      hp += slot.hpSub;
    }
  }
  for (const part of bossDef.parts) {
    if (part.role === 'core' && (part.activeFromPhase ?? 0) > boss.phaseIndex) {
      hp += scaleBps(part.maxHpSub, hpScaleBps);
    }
  }
  return hp;
}

/** Spawns staged `activeFromPhase` parts strictly once across `(prevPhaseIndex, nextPhaseIndex]`. */
function activateStagedParts(
  world: WorldState,
  bossDef: BossDef,
  prevPhaseIndex: number,
  nextPhaseIndex: number,
  hpScaleBps: number,
): void {
  if (nextPhaseIndex <= prevPhaseIndex) return;
  for (const part of bossDef.parts) {
    const activationPhase = part.activeFromPhase ?? 0;
    if (activationPhase > prevPhaseIndex && activationPhase <= nextPhaseIndex) {
      spawnBossPart(world, bossDef, part, hpScaleBps, BPS_ONE);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Spawn                                                               */
/* ------------------------------------------------------------------ */

export function spawnBoss(world: WorldState, bossId: BossId, registry: ContentRegistry): void {
  const bossDef = registry.bosses[bossId];
  const boss = world.boss;
  boss.coopSoloRescaled = false;
  boss.coreMaxHpSub = 0;
  const hpScaleBps = bossHpScaleBps(world, bossDef, registry);
  const isPractice = world.rules.runKind === 'boss_practice';
  const initialPhaseIndex =
    isPractice && world.rules.practicePhase > 1 && bossDef.phases.length > 0
      ? clampInt(world.rules.practicePhase - 1, 0, bossDef.phases.length - 1)
      : 0;
  const initialCoreHpBps =
    bossDef.phaseTrigger === 'core_hp' && initialPhaseIndex > 0
      ? at(bossDef.phases, initialPhaseIndex).hpThresholdBps
      : BPS_ONE;
  boss.active = true;
  boss.bossId = bossId;
  boss.x = divTrunc(PLAYFIELD_W_FX, 2);
  boss.y = BOSS_ENTRY_Y_FX;
  boss.vx = 0;
  boss.vy = bossDef.entrySpeedFx;
  boss.entryRemainingTicks = BOSS_ENTRY_TICKS;
  boss.elapsedTicks = 0;
  boss.phaseIndex = initialPhaseIndex;
  boss.defeated = false;
  boss.timedOut = false;
  boss.fullDismantled = false;
  boss.phaseAddsPaid = false;
  boss.hazardState = 'idle';
  boss.hazardTicks = 0;
  boss.hazardDwellTicks = 0;
  boss.hazardOriginX = boss.x;
  boss.hazardOriginY = boss.y;
  boss.motionState = { waypointIndex: 0, dwellTicks: 0, phaseAng: 0 };
  boss.attackTimers = [];
  boss.spawnCursor = 0;
  boss.coreUid = -1;
  boss.coreUids = [];
  boss.coreHpSub = 0;
  boss.coreMaxHpSub = 0;
  boss.totalHardpoints = 0;
  boss.destroyedHardpoints = 0;
  boss.aliveHardpointsAtTickStart = 0;
  boss.enrageVariant = 0;
  boss.windForceFx = 0;
  boss.windTelegraphTicks = 0;
  boss.windActiveTicks = 0;
  boss.windCycleTick = 0;
  boss.coopSoloRescaled = false;
  boss.summonTimers = [];
  boss.summonPayoutCount = 0;
  boss.shutterCycleTick = 0;
  boss.lastBombDamageTick = TICK_NEVER;
  // Shared Smart Bomb budget: stage + Arcade-Pure scaled only (never Threat / co-op scaled).
  boss.bombDamageCapSub = scaleBps(bossDef.bombDamageCapSub, stageAndPureHpMultBps(world, bossDef, registry));

  let totalCoreMaxHpSub = 0;
  const initialPhaseDef = bossDef.phases[initialPhaseIndex];
  for (const part of bossDef.parts) {
    if (part.role === 'core') totalCoreMaxHpSub += scaleBps(part.maxHpSub, hpScaleBps);
    const activationPhase = part.activeFromPhase ?? 0;
    if (activationPhase > initialPhaseIndex) continue;
    if (
      bossDef.phaseTrigger === 'parts_destroyed' &&
      initialPhaseIndex > 0 &&
      part.role !== 'core' &&
      activationPhase < initialPhaseIndex &&
      !(initialPhaseDef?.activePartIds.includes(part.id) ?? false)
    ) {
      // Boss Practice starting in a later stage of a parts_destroyed boss skips earlier cleared pods.
      continue;
    }
    spawnBossPart(world, bossDef, part, hpScaleBps, part.role === 'core' ? initialCoreHpBps : BPS_ONE);
  }
  boss.coreMaxHpSub = totalCoreMaxHpSub;
  boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, hpScaleBps);
  boss.destroyedHardpoints = 0;
  // If one co-op pilot is already SittingOut / Eliminated when the boss spawns, apply the
  // 10_000 / 18_000 solo-survivor rescale immediately and mark the fight rescaled.
  if (hasCoopSoloSurvivor(world)) {
    rescaleCoopBossForSoloSurvivor(world, registry);
  }
  snapshotBossArmorAtTickStart(world);

  if (world.rules.rewardsEnabled && !isPractice && !world.economy.bankedRewards.reachedBossIds.includes(bossId)) {
    world.economy.bankedRewards.reachedBossIds.push(bossId);
  }
  pushEvent(world.events, 'boss_spawned', world.tick);
}

/* ------------------------------------------------------------------ */
/* Tick-start per-armorGroup snapshot (Step 6, before bombs or shots)  */
/* ------------------------------------------------------------------ */

export function snapshotBossArmorAtTickStart(world: WorldState): void {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  let totalAliveHardpoints = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (slot.active && slot.bossPartId !== null && !isBossCoreUid(boss, slot.uid) && slot.hpSub > 0) {
      totalAliveHardpoints += 1;
    }
  }
  boss.aliveHardpointsAtTickStart = totalAliveHardpoints;

  // Snapshot armor independently for every spawned core's `armorGroup` (`slot.stateParam`),
  // counting only spawned active non-core hardpoints in that group.
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const core = at(enemies, i);
    if (!core.active || core.bossPartId === null || !isBossCoreUid(boss, core.uid)) continue;
    let groupGuarded = false;
    if (totalAliveHardpoints > 0) {
      const group = core.stateParam;
      for (let j = 0; j < BOSS_RESERVED_SLOTS; j++) {
        const hp = at(enemies, j);
        if (
          hp.active &&
          hp.bossPartId !== null &&
          !isBossCoreUid(boss, hp.uid) &&
          hp.hpSub > 0 &&
          hp.stateParam === group
        ) {
          groupGuarded = true;
          break;
        }
      }
    }
    core.coreArmoredAtTickStart = groupGuarded;
    core.shutterOpen = true;
  }
}

/* ------------------------------------------------------------------ */
/* Origin-Readability Law: post-motion bound beam sync                 */
/* ------------------------------------------------------------------ */

function findEnemyByUid(world: WorldState, uid: number): EnemySlot | null {
  if (uid < 0) return null;
  const enemies = world.pools.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (e.active && e.uid === uid && e.hpSub > 0) return e;
  }
  return null;
}

function isOnScreenFx(x: number, y: number): boolean {
  return x >= 0 && x <= PLAYFIELD_W_FX && y >= 0 && y <= PLAYFIELD_H_FX;
}

function cancelBeamSlot(world: WorldState, bullets: EnemyBulletSlot[], index: number, b: EnemyBulletSlot): void {
  const ev = pushEvent(world.events, 'beam_cancelled', world.tick);
  if (ev !== null) {
    ev.xFx = b.x;
    ev.yFx = b.y;
    ev.value = b.uid;
  }
  freeSlot(bullets, index);
}

/**
 * Runs in Step 5 strictly AFTER `stepBossAI` (`stepBossMotion` + `syncBossParts` + `updatePhase`)
 * and BEFORE collisions: snaps every bound beam to its live on-screen emitter, dynamically updates
 * dual-source tethers (`secondarySourceEnemyUid >= 0`), records per-tick source displacement in
 * `(b.vx, b.vy)` without integrating `b.x += b.vx`, advances sweeping beams (`beamAngVelAng`),
 * and instantly cancels any orphaned, off-screen, or shutter-closed non-core beam.
 */
export function syncBoundBossBeams(world: WorldState): void {
  const bullets = world.pools.enemyBullets;
  const boss = world.boss;
  for (let i = 0; i < bullets.length; i++) {
    const b = at(bullets, i);
    if (!b.active || !b.isBeam) continue;

    let srcX = 0;
    let srcY = 0;
    let validPrimary = false;
    if (b.sourceEnemyUid === BOSS_HULL_SOURCE_UID) {
      if (boss.active && !boss.defeated && !boss.timedOut && isOnScreenFx(boss.x, boss.y)) {
        srcX = boss.x;
        srcY = boss.y;
        validPrimary = true;
      }
    } else if (b.sourceEnemyUid >= 0) {
      const src = findEnemyByUid(world, b.sourceEnemyUid);
      if (
        src !== null &&
        isOnScreenFx(src.x, src.y) &&
        (isBossCoreUid(boss, src.uid) || src.shutterOpen)
      ) {
        srcX = src.x;
        srcY = src.y;
        validPrimary = true;
      }
    }

    if (!validPrimary) {
      cancelBeamSlot(world, bullets, i, b);
      continue;
    }

    if (b.secondarySourceEnemyUid >= 0) {
      const srcB = findEnemyByUid(world, b.secondarySourceEnemyUid);
      if (
        srcB === null ||
        !isOnScreenFx(srcB.x, srcB.y) ||
        (!isBossCoreUid(boss, srcB.uid) && !srcB.shutterOpen)
      ) {
        cancelBeamSlot(world, bullets, i, b);
        continue;
      }
      const dx = srcB.x - srcX;
      const dy = srcB.y - srcY;
      b.angleAng = fxAtan2(dy, dx) & (ANGLE_PERIOD - 1);
      b.lengthFx = fxHypot(dx, dy);
    }

    if (b.bindToSource) {
      const oldX = b.x;
      const oldY = b.y;
      const targetX = srcX + b.bindOffsetXFx;
      const targetY = srcY + b.bindOffsetYFx;
      b.x = targetX;
      b.y = targetY;
      b.vx = targetX - oldX;
      b.vy = targetY - oldY;
      if (b.secondarySourceEnemyUid < 0 && b.telegraphTicks === 0 && b.beamAngVelAng !== 0 && b.ageTicks > 0) {
        b.angleAng = (b.angleAng + b.beamAngVelAng) & (ANGLE_PERIOD - 1);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Per-tick AI (Step 5)                                                */
/* ------------------------------------------------------------------ */

export function stepBossAI(world: WorldState, registry: ContentRegistry): void {
  const boss = world.boss;
  if (!boss.active || boss.defeated || boss.timedOut) return;
  const bossId = boss.bossId;
  if (bossId === null) return;
  const bossDef = registry.bosses[bossId];

  if (boss.entryRemainingTicks > 0) {
    boss.y = minInt(bossDef.hoverYFx, boss.y + bossDef.entrySpeedFx);
    boss.entryRemainingTicks -= 1;
    // Hold position once the hover line is reached so the sprite stops extrapolating downward.
    if (boss.y >= bossDef.hoverYFx) boss.vy = 0;
    syncBossParts(world, bossDef);
    return;
  }

  stepBossMotion(world, bossDef);
  syncBossParts(world, bossDef);

  const phase = updatePhase(world, registry, bossDef);
  syncBossParts(world, bossDef);
  stepBossShutterCycle(world, bossDef, phase);
  stepBossWind(world, phase);
  stepCoreAttacks(world, registry, bossDef, phase);
  stepBossTether(world, registry, bossDef, phase);
  stepPartAttacks(world, registry, bossDef, phase);
  stepPhaseAdds(world, registry, bossDef, phase);
  stepBossSummons(world, registry, bossDef, phase);
  stepPointBlankHazard(world, bossDef);
}

/** True while any fixed-angle (`beamAngVelAng === 0`) boss or boss-part beam is telegraphing or active. */
function bossHasFixedAngleBeam(world: WorldState): boolean {
  for (const b of world.pools.enemyBullets) {
    if (!b.active || !b.isBeam || !b.isBoss) continue;
    if (b.secondarySourceEnemyUid >= 0) continue; // S4 dual-core tether tracks both orbiting cores smoothly
    if (b.beamAngVelAng === 0) return true;
  }
  return false;
}

/** Moves boss toward `(targetX, targetY)` bounded by `<= MAX_BOSS_SLEW_FX` per tick (zero phase-transition teleports). */
function slewBossToward(boss: BossRuntimeState, targetX: number, targetY: number, maxStepFx = MAX_BOSS_SLEW_FX): void {
  const clampedX = clampInt(targetX, 0, PLAYFIELD_W_FX);
  const clampedY = clampInt(targetY, 0, PLAYFIELD_H_FX);
  const dx = clampedX - boss.x;
  const dy = clampedY - boss.y;
  const step = minInt(MAX_BOSS_SLEW_FX, maxInt(1, maxStepFx));
  if (fxWithinRadius(boss.x, boss.y, clampedX, clampedY, step)) {
    boss.x = clampedX;
    boss.y = clampedY;
  } else {
    const vel = fxAimVelocity(dx, dy, step);
    boss.x = clampInt(boss.x + vel.vx, 0, PLAYFIELD_W_FX);
    boss.y = clampInt(boss.y + vel.vy, 0, PLAYFIELD_H_FX);
  }
}

function isChargeLungeActive(boss: BossRuntimeState, bossDef: BossDef): boolean {
  const motion = activeBossMotion(boss, bossDef);
  return motion.kind === 'charge_lunge' && boss.motionState.waypointIndex >= 1;
}

function stepBossMotion(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  const prevX = boss.x;
  const prevY = boss.y;
  const motion = activeBossMotion(boss, bossDef);
  const ms = boss.motionState;
  const fixedBeamHold = bossHasFixedAngleBeam(world);

  switch (motion.kind) {
    case 'patrol_sine': {
      if (!fixedBeamHold) ms.phaseAng += 1;
      const period = maxInt(1, motion.periodTicks);
      const angle = divTrunc(ms.phaseAng * ANGLE_PERIOD, period) & (ANGLE_PERIOD - 1);
      const targetX = clampInt(divTrunc(PLAYFIELD_W_FX, 2) + fxMul(fxSin(angle), motion.amplitudeFx), 0, PLAYFIELD_W_FX);
      const targetY =
        motion.verticalAmpFx !== undefined && motion.verticalAmpFx !== 0
          ? bossDef.hoverYFx + fxMul(fxSin((angle * 2) & (ANGLE_PERIOD - 1)), motion.verticalAmpFx)
          : bossDef.hoverYFx;
      if (!fixedBeamHold) slewBossToward(boss, targetX, targetY);
      break;
    }
    case 'rail_traverse': {
      const targetY = bossDef.hoverYFx;
      if (motion.trackXsFx.length === 0) {
        slewBossToward(boss, boss.x, targetY);
        break;
      }
      if (fixedBeamHold) {
        slewBossToward(boss, boss.x, targetY);
        break;
      }
      const idx = clampInt(ms.waypointIndex, 0, motion.trackXsFx.length - 1);
      const targetX = at(motion.trackXsFx, idx);
      if (ms.dwellTicks > 0) {
        ms.dwellTicks -= 1;
        if (ms.dwellTicks === 0) ms.waypointIndex = (idx + 1) % motion.trackXsFx.length;
        slewBossToward(boss, boss.x, targetY);
      } else {
        const step = minInt(MAX_BOSS_SLEW_FX, maxInt(1, motion.speedFx));
        const dx = targetX - boss.x;
        if (absInt(dx) <= step) {
          boss.x = targetX;
          if (motion.dwellTicks > 0) ms.dwellTicks = motion.dwellTicks;
          else ms.waypointIndex = (idx + 1) % motion.trackXsFx.length;
        } else {
          boss.x += dx > 0 ? step : -step;
        }
        slewBossToward(boss, boss.x, targetY);
      }
      break;
    }
    case 'twin_orbit': {
      if (!fixedBeamHold) ms.phaseAng += 1;
      const period = maxInt(1, motion.periodTicks);
      const angle = divTrunc(ms.phaseAng * ANGLE_PERIOD, period) & (ANGLE_PERIOD - 1);
      const targetX = clampInt(divTrunc(PLAYFIELD_W_FX, 2) + fxMul(fxSin(angle), motion.amplitudeFx), 0, PLAYFIELD_W_FX);
      const targetY = bossDef.hoverYFx + fxMul(fxSin((angle * 2) & (ANGLE_PERIOD - 1)), divTrunc(motion.separationFx, 4));
      if (!fixedBeamHold) slewBossToward(boss, targetX, targetY);
      break;
    }
    case 'waypoints': {
      if (motion.points.length === 0) {
        slewBossToward(boss, boss.x, bossDef.hoverYFx);
        break;
      }
      if (fixedBeamHold) break;
      const idx = clampInt(ms.waypointIndex, 0, motion.points.length - 1);
      const wp = at(motion.points, idx);
      if (ms.dwellTicks > 0) {
        ms.dwellTicks -= 1;
        if (ms.dwellTicks === 0) ms.waypointIndex = (idx + 1) % motion.points.length;
      } else {
        const step = minInt(MAX_BOSS_SLEW_FX, maxInt(1, motion.speedFx));
        if (fxWithinRadius(boss.x, boss.y, wp.xFx, wp.yFx, step)) {
          boss.x = wp.xFx;
          boss.y = wp.yFx;
          if (wp.dwellTicks > 0) ms.dwellTicks = wp.dwellTicks;
          else ms.waypointIndex = (idx + 1) % motion.points.length;
        } else {
          const vel = fxAimVelocity(wp.xFx - boss.x, wp.yFx - boss.y, step);
          boss.x += vel.vx;
          boss.y += vel.vy;
        }
      }
      break;
    }
    case 'charge_lunge': {
      // State machine in waypointIndex: 0 = cruise, 1 = warning, 2 = lunge forward, 3 = forward dwell, 4 = retreat.
      const amp = motion.amplitudeFx ?? 0;
      const period = maxInt(1, motion.periodTicks ?? 360);
      const cruiseTicks = maxInt(60, motion.cycleTicks - motion.warningTicks - motion.dwellTicks);
      switch (ms.waypointIndex) {
        case 0: {
          if (!fixedBeamHold) ms.phaseAng += 1;
          const angle = divTrunc(ms.phaseAng * ANGLE_PERIOD, period) & (ANGLE_PERIOD - 1);
          const targetX = clampInt(divTrunc(PLAYFIELD_W_FX, 2) + fxMul(fxSin(angle), amp), 0, PLAYFIELD_W_FX);
          if (!fixedBeamHold) slewBossToward(boss, targetX, bossDef.hoverYFx);
          ms.dwellTicks += 1;
          if (ms.dwellTicks >= cruiseTicks && !fixedBeamHold) {
            ms.waypointIndex = 1;
            ms.dwellTicks = maxInt(1, motion.warningTicks);
            emitBossAttackCue(world, boss.x, boss.y, 'charge_warn', ms.dwellTicks);
          }
          break;
        }
        case 1: {
          // Hold position during exhaust telegraph warning.
          ms.dwellTicks -= 1;
          if (ms.dwellTicks <= 0) {
            ms.waypointIndex = 2;
            emitBossAttackCue(world, boss.x, boss.y, 'charge_lunge');
          }
          break;
        }
        case 2: {
          const step = minInt(MAX_BOSS_SLEW_FX, maxInt(1, motion.chargeSpeedFx));
          if (boss.y + step >= motion.lungeYFx) {
            boss.y = motion.lungeYFx;
            ms.waypointIndex = 3;
            ms.dwellTicks = maxInt(1, motion.dwellTicks);
          } else {
            boss.y += step;
          }
          break;
        }
        case 3: {
          ms.dwellTicks -= 1;
          if (ms.dwellTicks <= 0) {
            ms.waypointIndex = 4;
          }
          break;
        }
        default: {
          const step = minInt(MAX_BOSS_SLEW_FX, maxInt(1, motion.retreatSpeedFx));
          if (boss.y - step <= bossDef.hoverYFx) {
            boss.y = bossDef.hoverYFx;
            ms.waypointIndex = 0;
            ms.dwellTicks = 0;
          } else {
            boss.y -= step;
          }
          break;
        }
      }
      break;
    }
    case 'swoop_figure8': {
      if (!fixedBeamHold) ms.phaseAng += 1;
      const period = maxInt(1, motion.periodTicks);
      const angle = divTrunc(ms.phaseAng * ANGLE_PERIOD, period) & (ANGLE_PERIOD - 1);
      const targetX = clampInt(divTrunc(PLAYFIELD_W_FX, 2) + fxMul(fxSin(angle), motion.amplitudeXFx), 0, PLAYFIELD_W_FX);
      const targetY = clampInt(
        bossDef.hoverYFx + fxMul(fxSin((angle * 2) & (ANGLE_PERIOD - 1)), motion.amplitudeYFx),
        0,
        PLAYFIELD_H_FX,
      );
      if (!fixedBeamHold) slewBossToward(boss, targetX, targetY);
      break;
    }
    case 'apex_weave': {
      if (!fixedBeamHold) ms.phaseAng += 1;
      const period = maxInt(1, motion.periodTicks);
      const harmonic = maxInt(1, motion.harmonic ?? 3);
      const angle = divTrunc(ms.phaseAng * ANGLE_PERIOD, period) & (ANGLE_PERIOD - 1);
      const targetX = clampInt(divTrunc(PLAYFIELD_W_FX, 2) + fxMul(fxSin(angle), motion.amplitudeXFx), 0, PLAYFIELD_W_FX);
      const targetY = clampInt(
        bossDef.hoverYFx + fxMul(fxCos((angle * harmonic) & (ANGLE_PERIOD - 1)), motion.amplitudeYFx),
        0,
        PLAYFIELD_H_FX,
      );
      if (!fixedBeamHold) slewBossToward(boss, targetX, targetY);
      break;
    }
  }

  boss.vx = boss.x - prevX;
  boss.vy = boss.y - prevY;
}

function syncBossParts(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (!slot.active || slot.bossPartId === null) continue;
    const part = findPart(bossDef, slot.bossPartId);
    if (part === undefined) continue;
    const pos = partPosition(boss, bossDef, part);
    slot.x = pos.x;
    slot.y = pos.y;
  }
}

function findPart(bossDef: BossDef, partId: BossPartId): BossPartDef | undefined {
  for (const part of bossDef.parts) {
    if (part.id === partId) return part;
  }
  return undefined;
}

function findAliveBossPartSlot(world: WorldState, partId: BossPartId): EnemySlot | null {
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (slot.active && slot.bossPartId === partId && slot.hpSub > 0) return slot;
  }
  return null;
}

function countAliveRequiredPartsForPhase(world: WorldState, bossDef: BossDef, phaseIndex: number): number {
  const phase = at(bossDef.phases, phaseIndex);
  const enemies = world.pools.enemies;
  const requiredIds: readonly BossPartId[] = phase.activePartIds;
  // Filter to non-core parts so a phase's listed core doesn't block a non-core gate.
  let nonCoreListed = 0;
  for (const id of requiredIds) {
    const def = findPart(bossDef, id);
    if (def !== undefined && def.role !== 'core') nonCoreListed += 1;
  }

  let alive = 0;
  if (nonCoreListed > 0) {
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = at(enemies, i);
      if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
      if (isBossCoreUid(world.boss, slot.uid)) continue;
      if (requiredIds.includes(slot.bossPartId)) alive += 1;
    }
    return alive;
  }

  // Fallback: if `activePartIds` has no non-core parts, check all spawned active non-core parts.
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (slot.active && slot.bossPartId !== null && !isBossCoreUid(world.boss, slot.uid) && slot.hpSub > 0) {
      alive += 1;
    }
  }
  return alive;
}

function spawnSkippedPhasePowerBlimps(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  prevPhaseIndex: number,
  nextPhaseIndex: number,
): void {
  if (nextPhaseIndex <= prevPhaseIndex + 1) return;
  for (let skipped = prevPhaseIndex + 1; skipped < nextPhaseIndex; skipped++) {
    const skippedPhase = at(bossDef.phases, skipped);
    for (const event of skippedPhase.spawnEvents) {
      const drop = event.guaranteedDrop ?? registry.enemies[event.enemyId].guaranteedDrop ?? null;
      if (event.atTick === 0 && drop === 'power') {
        for (let k = 0; k < event.count; k++) {
          spawnPhaseAdds(world, registry, bossDef, event, k);
        }
      }
    }
  }
}

function initSummonTimers(phase: BossPhaseDef): number[] {
  if (phase.summons === undefined || phase.summons.length === 0) return [];
  return phase.summons.map((s) => maxInt(1, s.initialDelayTicks));
}

/** Cancels hull-bound beams and any beams owned by parts deactivated in `nextPhase`. */
function cancelPhaseTransitionBeams(world: WorldState, nextPhase: BossPhaseDef): void {
  cancelBeamsForSource(world, BOSS_HULL_SOURCE_UID);
  const boss = world.boss;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (!slot.active || slot.bossPartId === null) continue;
    if (!isBossCoreUid(boss, slot.uid) && !nextPhase.activePartIds.includes(slot.bossPartId)) {
      cancelBeamsForSource(world, slot.uid);
    }
  }
}

function applyPhaseTransitionReset(
  world: WorldState,
  bossDef: BossDef,
  prevPhase: BossPhaseDef,
  nextPhase: BossPhaseDef,
): void {
  const boss = world.boss;
  cancelPhaseTransitionBeams(world, nextPhase);
  boss.spawnCursor = 0;
  boss.phaseAddsPaid = false;
  boss.attackTimers = initPhaseTimers(nextPhase);
  boss.summonTimers = initSummonTimers(nextPhase);
  boss.shutterCycleTick = 0;
  boss.windCycleTick = 0;
  boss.windForceFx = 0;
  boss.windTelegraphTicks = 0;
  boss.windActiveTicks = 0;
  const prevMotion = prevPhase.motion ?? bossDef.motion;
  const nextMotion = nextPhase.motion ?? bossDef.motion;
  if (prevMotion.kind !== nextMotion.kind) {
    boss.motionState = { waypointIndex: 0, dwellTicks: 0, phaseAng: 0 };
  }
  if (nextPhase.partShutterCycle === undefined) {
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = at(world.pools.enemies, i);
      if (slot.active && slot.bossPartId !== null) slot.shutterOpen = true;
    }
  }
}

/**
 * Advances `boss.phaseIndex` monotonically via `core_hp` thresholds or `parts_destroyed`
 * stage gates, activating `activeFromPhase` staged parts strictly once per phase transition,
 * and handles S4 Twin-Hull Leviathan asymmetric surviving-core enrage transitions.
 */
function updatePhase(world: WorldState, registry: ContentRegistry, bossDef: BossDef): BossPhaseDef {
  const boss = world.boss;
  const hpScaleBps = bossHpScaleBps(world, bossDef, registry);
  boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, hpScaleBps);

  // S4 asymmetric survivor enrage check: if already enraged, stay on that enrage phase.
  if (boss.enrageVariant > 0 && bossDef.enragePhases !== undefined) {
    const activeEnrage = activeBossPhase(boss, bossDef);
    if (boss.attackTimers.length === 0) {
      boss.attackTimers = initPhaseTimers(activeEnrage);
      boss.summonTimers = initSummonTimers(activeEnrage);
    }
    return activeEnrage;
  }

  if (bossDef.enragePhases !== undefined && bossDef.enragePhases.length > 0) {
    let totalCoreDefs = 0;
    for (const part of bossDef.parts) {
      if (part.role === 'core') totalCoreDefs += 1;
    }
    if (totalCoreDefs >= 2 && boss.coreUids.length >= totalCoreDefs) {
      let aliveCoreCount = 0;
      let survivingCorePartId: BossPartId | null = null;
      for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
        const slot = at(world.pools.enemies, i);
        if (slot.active && slot.bossPartId !== null && isBossCoreUid(boss, slot.uid) && slot.hpSub > 0) {
          aliveCoreCount += 1;
          survivingCorePartId = slot.bossPartId;
        }
      }
      if (aliveCoreCount === 1 && survivingCorePartId !== null) {
        const enragePhase = bossDef.enragePhases.find((ep) => ep.survivingPartId === survivingCorePartId);
        if (enragePhase !== undefined) {
          const prevPhase = activeBossPhase(boss, bossDef);
          boss.enrageVariant = enragePhase.variantIndex;
          applyPhaseTransitionReset(world, bossDef, prevPhase, enragePhase);
          const ev = pushEvent(world.events, 'boss_enrage', world.tick);
          if (ev !== null) {
            ev.xFx = boss.x;
            ev.yFx = boss.y;
            ev.value = enragePhase.variantIndex;
            ev.kind = enragePhase.label ?? enragePhase.survivingPartId;
          }
          return enragePhase;
        }
      }
    }
  }

  if (bossDef.phaseTrigger === 'parts_destroyed') {
    if (boss.attackTimers.length === 0) {
      const cur = at(bossDef.phases, boss.phaseIndex);
      boss.attackTimers = initPhaseTimers(cur);
      boss.summonTimers = initSummonTimers(cur);
    }
    while (boss.phaseIndex < bossDef.phases.length - 1) {
      if (countAliveRequiredPartsForPhase(world, bossDef, boss.phaseIndex) > 0) break;
      const prevPhaseIndex = boss.phaseIndex;
      const prevPhase = at(bossDef.phases, prevPhaseIndex);
      const nextPhaseIndex = prevPhaseIndex + 1;
      const nextPhase = at(bossDef.phases, nextPhaseIndex);
      boss.phaseIndex = nextPhaseIndex;
      activateStagedParts(world, bossDef, prevPhaseIndex, nextPhaseIndex, hpScaleBps);
      applyPhaseTransitionReset(world, bossDef, prevPhase, nextPhase);
      boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, hpScaleBps);
      const shift = pushEvent(world.events, 'boss_phase_shift', world.tick);
      if (shift !== null) {
        shift.xFx = boss.x;
        shift.yFx = boss.y;
        shift.value = nextPhaseIndex;
      }
    }
    return at(bossDef.phases, boss.phaseIndex);
  }

  const coreHpPctBps = divTrunc(boss.coreHpSub * BPS_ONE, maxInt(1, boss.coreMaxHpSub));
  let computedPhaseIndex = 0;
  for (let i = 0; i < bossDef.phases.length; i++) {
    if (at(bossDef.phases, i).hpThresholdBps >= coreHpPctBps) computedPhaseIndex = i;
  }
  const phaseIndex = maxInt(boss.phaseIndex, computedPhaseIndex);
  if (phaseIndex !== boss.phaseIndex || boss.attackTimers.length === 0) {
    const prevPhaseIndex = boss.phaseIndex;
    const prevPhase = at(bossDef.phases, prevPhaseIndex);
    const nextPhase = at(bossDef.phases, phaseIndex);
    if (phaseIndex > prevPhaseIndex) {
      spawnSkippedPhasePowerBlimps(world, registry, bossDef, prevPhaseIndex, phaseIndex);
      activateStagedParts(world, bossDef, prevPhaseIndex, phaseIndex, hpScaleBps);
      applyPhaseTransitionReset(world, bossDef, prevPhase, nextPhase);
      const shift = pushEvent(world.events, 'boss_phase_shift', world.tick);
      if (shift !== null) {
        shift.xFx = boss.x;
        shift.yFx = boss.y;
        shift.value = phaseIndex;
      }
    } else {
      boss.spawnCursor = 0;
      boss.phaseAddsPaid = false;
      boss.attackTimers = initPhaseTimers(nextPhase);
      boss.summonTimers = initSummonTimers(nextPhase);
    }
    boss.phaseIndex = phaseIndex;
    boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, hpScaleBps);
  }
  return at(bossDef.phases, phaseIndex);
}

/** `[core attack cooldowns..., (spawn countdown, adds remaining) per phase spawn event..., optional tether cooldown]`. */
function initPhaseTimers(phase: BossPhaseDef): number[] {
  const timers = phase.coreAttacks.map((attack) => attack.firstShotDelayTicks);
  for (const event of phase.spawnEvents) timers.push(event.atTick, event.count);
  if (phase.tetherAttack !== undefined) {
    timers.push(maxInt(1, divTrunc(phase.tetherAttack.cooldownTicks, 3)));
  }
  return timers;
}

/** S3 Rail-Fortress alternating Left/Right blast shutters with permanent dead-group bypass. */
function stepBossShutterCycle(world: WorldState, _bossDef: BossDef, phase: BossPhaseDef): void {
  const cycle = phase.partShutterCycle;
  const boss = world.boss;
  if (cycle === undefined) return;

  let aliveA = 0;
  let aliveB = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
    if (cycle.groupA.includes(slot.bossPartId)) aliveA += 1;
    else if (cycle.groupB.includes(slot.bossPartId)) aliveB += 1;
  }

  // Dead-group bypass: once either side is eliminated, permanently unlock all surviving parts.
  const deadGroupBypass = aliveA === 0 || aliveB === 0;
  const period = maxInt(2, cycle.periodTicks);
  const fullCycle = period * 2;
  const phaseTick = boss.shutterCycleTick % fullCycle;
  const groupAOpen = deadGroupBypass || phaseTick < period;
  const groupBOpen = deadGroupBypass || phaseTick >= period;

  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
    if (isBossCoreUid(boss, slot.uid)) {
      slot.shutterOpen = true;
      continue;
    }
    let desiredOpen: boolean | null = null;
    if (cycle.groupA.includes(slot.bossPartId)) desiredOpen = groupAOpen;
    else if (cycle.groupB.includes(slot.bossPartId)) desiredOpen = groupBOpen;
    if (desiredOpen === null) continue;
    const prevOpen = slot.shutterOpen;
    slot.shutterOpen = desiredOpen;
    if (prevOpen && !desiredOpen) {
      cancelBeamsForSource(world, slot.uid);
    }
  }
  boss.shutterCycleTick += 1;
}

/** S5 Cryo-Carrier capped alternating Frost Crosswind (`<= +/-MAX_WIND_FORCE_FX`, `>= 48t` telegraph). */
function stepBossWind(world: WorldState, phase: BossPhaseDef): void {
  const boss = world.boss;
  const we = phase.windEvent;
  if (we === undefined) {
    boss.windForceFx = 0;
    boss.windTelegraphTicks = 0;
    boss.windActiveTicks = 0;
    boss.windCycleTick = 0;
    return;
  }
  const cycle = maxInt(we.telegraphTicks + we.durationTicks + 1, we.intervalTicks);
  const phaseTick = boss.windCycleTick;
  const cycleIdx = divTrunc(phaseTick, cycle);
  const cycleTick = phaseTick % cycle;
  const sign = we.alternating === false ? 1 : (cycleIdx & 1) === 0 ? 1 : -1;
  const forceFx = clampInt(absInt(we.forceFx), 0, MAX_WIND_FORCE_FX) * sign;
  const activeStart = maxInt(0, cycle - we.durationTicks);
  const teleStart = maxInt(0, activeStart - we.telegraphTicks);

  if (cycleTick < teleStart) {
    boss.windTelegraphTicks = 0;
    boss.windActiveTicks = 0;
    boss.windForceFx = 0;
  } else if (cycleTick < activeStart) {
    boss.windTelegraphTicks = activeStart - cycleTick;
    boss.windActiveTicks = 0;
    boss.windForceFx = forceFx;
    if (cycleTick === teleStart) {
      const cue = pushEvent(world.events, 'boss_wind_cue', world.tick);
      if (cue !== null) {
        cue.xFx = boss.x;
        cue.yFx = boss.y;
        cue.value = forceFx;
        cue.kind = forceFx >= 0 ? 'wind_right' : 'wind_left';
      }
    }
  } else {
    boss.windTelegraphTicks = 0;
    boss.windActiveTicks = cycle - cycleTick;
    boss.windForceFx = forceFx;
  }
  boss.windCycleTick += 1;
}

/** S4 Twin-Hull Leviathan live dual-source Energy Tether between `partAId` and `partBId`. */
function stepBossTether(world: WorldState, registry: ContentRegistry, _bossDef: BossDef, phase: BossPhaseDef): void {
  const tether = phase.tetherAttack;
  if (tether === undefined) return;
  const boss = world.boss;
  const timerIndex = phase.coreAttacks.length + 2 * phase.spawnEvents.length;
  if (timerIndex >= boss.attackTimers.length) return;

  const slotA = findAliveBossPartSlot(world, tether.partAId);
  const slotB = findAliveBossPartSlot(world, tether.partBId);
  if (slotA === null || slotB === null) return;

  const remaining = at(boss.attackTimers, timerIndex) - 1;
  boss.attackTimers[timerIndex] = remaining;
  if (remaining > 0) return;

  if (
    slotA.x >= 0 &&
    slotA.x <= PLAYFIELD_W_FX &&
    slotA.y >= 0 &&
    slotA.y <= PLAYFIELD_H_FX &&
    slotB.x >= 0 &&
    slotB.x <= PLAYFIELD_W_FX &&
    slotB.y >= 0 &&
    slotB.y <= PLAYFIELD_H_FX
  ) {
    const idx = allocEnemyBullet(world);
    if (idx !== -1) {
      const bullet = at(world.pools.enemyBullets, idx);
      const dx = slotB.x - slotA.x;
      const dy = slotB.y - slotA.y;
      bullet.x = slotA.x;
      bullet.y = slotA.y;
      bullet.vx = 0;
      bullet.vy = 0;
      bullet.radiusFx = maxInt(256, divTrunc(tether.widthFx, 2));
      bullet.lengthFx = maxInt(256, fxHypot(dx, dy));
      bullet.angleAng = fxAtan2(dy, dx) & (ANGLE_PERIOD - 1);
      bullet.damageSub = tether.damageSub;
      bullet.shape = 'needle';
      bullet.grazeEligible = true;
      bullet.isBoss = true;
      bullet.isBeam = true;
      bullet.bindToSource = true;
      bullet.sourceEnemyUid = slotA.uid;
      bullet.secondarySourceEnemyUid = slotB.uid;
      bullet.logicalBeamId = bullet.uid;
      bullet.telegraphTicks = tether.telegraphTicks;
      bullet.beamAngVelAng = 0;
      bullet.maxAgeTicks = maxInt(1, tether.durationTicks);
      emitBossAttackCue(world, slotA.x, slotA.y, 'beam_charge');
    }
  }
  boss.attackTimers[timerIndex] = bossAttackCooldownTicks(world, registry, tether.cooldownTicks);
}

function stepCoreAttacks(world: WorldState, registry: ContentRegistry, bossDef: BossDef, phase: BossPhaseDef): void {
  const boss = world.boss;
  for (let i = 0; i < phase.coreAttacks.length; i++) {
    const attack = at(phase.coreAttacks, i);
    const remaining = at(boss.attackTimers, i) - 1;
    boss.attackTimers[i] = remaining;
    if (remaining <= 0) {
      fireAttack(world, registry, bossDef, boss.x, boss.y, attack, BOSS_HULL_SOURCE_UID);
      boss.attackTimers[i] = bossAttackCooldownTicks(world, registry, attack.cooldownTicks);
    }
  }
}

function stepPartAttacks(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  phase: BossPhaseDef,
): void {
  const boss = world.boss;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
    const part = findPart(bossDef, slot.bossPartId);
    if (part === undefined || part.attacks.length === 0) continue;
    const isCore = isBossCoreUid(boss, slot.uid);
    if (!isCore && !phase.activePartIds.includes(slot.bossPartId)) continue;
    // Closed non-core turret shutters (e.g. S3 blast shutters) pause attack emission.
    if (!isCore && !slot.shutterOpen) continue;
    // Refit v2 JAM: a jammed part's attack clock runs at its (reduced-duration) `jamScaleBps`; cores never jam.
    if (!isCore && !jamTimerAdvances(world, slot)) continue;
    for (let t = 0; t < slot.attackTimers.length && t < part.attacks.length; t++) {
      const remaining = at(slot.attackTimers, t) - 1;
      slot.attackTimers[t] = remaining;
      if (remaining <= 0) {
        const attack = at(part.attacks, t);
        fireAttack(world, registry, bossDef, slot.x, slot.y, attack, slot.uid);
        slot.attackTimers[t] = bossAttackCooldownTicks(world, registry, attack.cooldownTicks);
      }
    }
  }
}

/** Releases adds one per `spacingTicks` instead of dumping the whole flight on a single tick. */
function stepPhaseAdds(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  phase: BossPhaseDef,
): void {
  const boss = world.boss;
  let allDone = true;
  for (let i = 0; i < phase.spawnEvents.length; i++) {
    const timerIndex = phase.coreAttacks.length + 2 * i;
    const remainingIndex = timerIndex + 1;
    const remaining = at(boss.attackTimers, timerIndex);
    if (remaining === SPAWN_EVENT_DONE) continue;
    const next = remaining - 1;
    if (next > 0) {
      boss.attackTimers[timerIndex] = next;
      allDone = false;
      continue;
    }
    const event = at(phase.spawnEvents, i);
    spawnPhaseAdds(world, registry, bossDef, event, event.count - at(boss.attackTimers, remainingIndex));
    const left = at(boss.attackTimers, remainingIndex) - 1;
    boss.attackTimers[remainingIndex] = left;
    if (left > 0) {
      boss.attackTimers[timerIndex] = maxInt(1, event.spacingTicks);
      allDone = false;
    } else {
      boss.attackTimers[timerIndex] = SPAWN_EVENT_DONE;
    }
  }
  if (allDone) boss.phaseAddsPaid = true;
}

/** Periodic boss summons (e.g. S2 Azure Dreadnought flight-deck catapults gated by `requiresPartId`). */
/**
 * v0.8 R2: slides an off-screen boss add or top-edge boss summon in from beyond the playfield edge,
 * keeping it intangible (`leadInTicks > 0`) until it reaches its authored entry point `(spawnX, spawnY)`.
 *
 * Arrival timing note (SIM_R2_AUDIT P2-3): unlike stage timeline spawns (which dispatch early by `L` ticks
 * and arrive on their authored tick), boss phase adds and top-edge summons begin their slide-in on the
 * authored trigger tick and therefore arrive up to 53 ticks later (e.g. `enemy_red_blimp` +53 t,
 * `enemy_missile_corvette` +36 t). Sliding adds count toward `maxAlive`, skip culling until landing, and
 * are freed on boss death. Deck catapult summons (`spawnFromPart: true`) bypass this and keep `leadInTicks = 0`.
 */
function applyBossAddLeadIn(world: WorldState, slot: EnemySlot, def: EnemyDef): void {
  if (def.visHalfWFx === undefined || def.visHalfHFx === undefined) return;
  pathEntryStep(slot, world.timeline.scrollSpeedFx);
  const leadIn = spawnLeadInTicks(slot.x, slot.y, ENTRY_STEP.dxFx, ENTRY_STEP.dyFx, def.visHalfWFx, def.visHalfHFx);
  if (leadIn <= 0) return;
  slot.leadInTicks = leadIn;
  slot.leadInDxFx = ENTRY_STEP.dxFx;
  slot.leadInDyFx = ENTRY_STEP.dyFx;
  slot.x -= leadIn * ENTRY_STEP.dxFx;
  slot.y -= leadIn * ENTRY_STEP.dyFx;
}

function stepBossSummons(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  phase: BossPhaseDef,
): void {
  const summons = phase.summons;
  if (summons === undefined || summons.length === 0) return;
  const boss = world.boss;
  if (boss.summonTimers.length !== summons.length) {
    boss.summonTimers = initSummonTimers(phase);
  }
  for (let i = 0; i < summons.length; i++) {
    const summon = at(summons, i);
    const rem = at(boss.summonTimers, i) - 1;
    boss.summonTimers[i] = rem;
    if (rem > 0) continue;
    boss.summonTimers[i] = maxInt(1, summon.intervalTicks);

    let reqSlot: EnemySlot | null = null;
    if (summon.requiresPartId !== undefined) {
      reqSlot = findAliveBossPartSlot(world, summon.requiresPartId);
      if (reqSlot === null) continue;
    }

    let alive = 0;
    for (let j = BOSS_RESERVED_SLOTS; j < world.pools.enemies.length; j++) {
      const e = at(world.pools.enemies, j);
      if (e.active && e.isBossAdd && e.enemyId === summon.enemyId) alive += 1;
    }
    const room = maxInt(0, summon.maxAlive - alive);
    const toSpawn = minInt(summon.count, room);
    if (toSpawn <= 0) continue;

    const def = registry.enemies[summon.enemyId];
    const payoutCap = minInt(bossDef.phaseAddScoreCap, summon.phaseAddScoreCap);
    for (let k = 0; k < toSpawn; k++) {
      const idx = allocEnemy(world);
      if (idx === -1) break;
      const slot = at(world.pools.enemies, idx);
      const hp = scaleBps(def.maxHpSub, summon.hpScaleBps);
      const partSlot = summon.spawnFromPart === true ? reqSlot : null;
      const spawnX =
        partSlot !== null
          ? clampInt(partSlot.x + (k - divTrunc(toSpawn - 1, 2)) * 2_048, 2_048, PLAYFIELD_W_FX - 2_048)
          : clampInt(divTrunc(PLAYFIELD_W_FX * (k + 1), toSpawn + 1), 2_048, PLAYFIELD_W_FX - 2_048);
      const spawnY = partSlot !== null ? clampInt(partSlot.y, 2_048, PLAYFIELD_H_FX - 8_192) : 0;
      slot.enemyId = summon.enemyId;
      slot.layer = def.layer;
      slot.x = spawnX;
      slot.y = spawnY;
      slot.spawnX = spawnX;
      slot.spawnY = spawnY;
      slot.hpSub = hp;
      slot.maxHpSub = hp;
      slot.armorBps = def.armorBps;
      slot.radiusFx = def.shotHitRadiusFx ?? def.hitboxRadiusFx;
      slot.bodyRadiusFx = def.hitboxRadiusFx;
      slot.contactDamageSub = def.contactDamageSub;
      slot.coopOnly = false;
      const unpaid = boss.summonPayoutCount >= payoutCap;
      slot.scoreValue = unpaid ? 0 : def.bonusScore;
      slot.capacitorValue = unpaid ? 0 : def.capacitorValue;
      if (!unpaid) boss.summonPayoutCount += 1;
      slot.score = def.score;
      slot.explosionSize = def.explosionSize;
      slot.path = summon.path;
      slot.attackTimers = def.attacks.map((attack) => attack.firstShotDelayTicks);
      slot.isBossAdd = true;
      slot.guaranteedDrop = def.guaranteedDrop ?? null;
      initEnemyShutter(slot, def);
      initPathVelocity(slot, def, summon.path);
      if (partSlot === null) applyBossAddLeadIn(world, slot, def);
    }
  }
}

/** Spawns the `spawnIndex`-th add of `event` into a normal slot and sets it moving onto the field. */
function spawnPhaseAdds(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  event: SpawnEventDef,
  spawnIndex: number,
): void {
  if (event.coopOnly === true && world.mode !== 'coop') return;
  if (event.minThreatRank !== undefined && world.rules.threatRank < event.minThreatRank) return;
  const def = registry.enemies[event.enemyId];
  const baseX = scaleBps(PLAYFIELD_W_FX, event.xFracBps);
  const stepX = scaleBps(PLAYFIELD_W_FX, event.xStepBps);
  const boss = world.boss;
  const index = allocEnemy(world);
  if (index === -1) return;
  const slot = at(world.pools.enemies, index);
  const hp = scaleBps(def.maxHpSub, event.hpScaleBps);
  slot.enemyId = event.enemyId;
  slot.layer = def.layer;
  slot.x = clampInt(baseX + stepX * spawnIndex, 0, PLAYFIELD_W_FX);
  slot.y = 0 - event.entryOffsetFx;
  slot.spawnX = slot.x;
  slot.spawnY = slot.y;
  slot.hpSub = hp;
  slot.maxHpSub = hp;
  slot.armorBps = def.armorBps;
  slot.radiusFx = def.shotHitRadiusFx ?? def.hitboxRadiusFx;
  slot.bodyRadiusFx = def.hitboxRadiusFx;
  slot.contactDamageSub = def.contactDamageSub;
  // Co-op flank escorts and adds past the per-phase cap are worth 0 Score and 0 Capacitor.
  slot.coopOnly = event.coopOnly === true;
  const unpaid = slot.coopOnly || boss.spawnCursor >= bossDef.phaseAddScoreCap;
  slot.scoreValue = unpaid ? 0 : def.bonusScore;
  slot.capacitorValue = unpaid ? 0 : def.capacitorValue;
  slot.score = def.score;
  slot.explosionSize = def.explosionSize;
  slot.path = event.path;
  // Co-op flank escorts never fire: boss bullet counts stay identical to solo across the fight.
  slot.attackTimers = slot.coopOnly ? [] : def.attacks.map((attack) => attack.firstShotDelayTicks);
  slot.isBossAdd = true;
  slot.guaranteedDrop = event.guaranteedDrop ?? def.guaranteedDrop ?? null;
  initEnemyShutter(slot, def);
  initPathVelocity(slot, def, event.path);
  applyBossAddLeadIn(world, slot, def);
  if (!slot.coopOnly) boss.spawnCursor += 1;
}

/* ------------------------------------------------------------------ */
/* Bullet & zone emission (self-contained; identical in solo and coop) */
/* ------------------------------------------------------------------ */

function nearestAlivePilot(world: WorldState, x: number, y: number): PlayerState | null {
  let best: PlayerState | null = null;
  let bestDistSq = 0;
  for (const pilot of world.players) {
    if (!pilot.active || pilot.status !== 'Alive') continue;
    const dx = pilot.x - x;
    const dy = pilot.y - y;
    const distSq = dx * dx + dy * dy;
    if (best === null || distSq < bestDistSq) {
      best = pilot;
      bestDistSq = distSq;
    }
  }
  return best;
}

function emitBossAttackCue(world: WorldState, x: number, y: number, kind: string, value = 0): void {
  const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
  if (cue !== null) {
    cue.xFx = x;
    cue.yFx = y;
    cue.kind = kind;
    cue.value = value;
  }
}

/** Spawns a telegraphed boss zone hazard (`mortar_zone`, `slag_pool`, `cryo_zone`). */
function emitBossZoneAttack(
  world: WorldState,
  bossDef: BossDef,
  x: number,
  y: number,
  attack: EnemyAttackDef,
  sourceUid: number,
): void {
  const zoneKind = attack.zoneKind;
  if (zoneKind === undefined) return;
  const target = nearestAlivePilot(world, x, y);
  const telegraphTicks = maxInt(48, attack.zoneTelegraphTicks ?? 48);
  const count = maxInt(1, attack.bulletCount);

  if (zoneKind === 'slag_pool') {
    // S3 Rail-Fortress molten trough lanes at x = 34 px (8,704) / 236 px (60,416).
    const durTicks = maxInt(1, attack.zoneDurationTicks ?? 120);
    const halfW = attack.zoneHalfWFx ?? 6_144; // 24 px half-width
    const halfH = attack.zoneHalfHFx ?? 28_672; // 112 px half-height
    const sideFlip = (divTrunc(world.boss.elapsedTicks, maxInt(1, attack.cooldownTicks)) & 1) === 0;
    for (let i = 0; i < count; i++) {
      const idx = allocHazard(world);
      if (idx === -1) break;
      const h = at(world.pools.hazards, idx);
      const isLeft = count === 1 ? sideFlip : (i & 1) === 0;
      h.kind = 'slag_pool';
      h.shape = attack.zoneShape ?? 'rect';
      h.pilot = -1;
      h.x = isLeft ? SLAG_TROUGH_LEFT_X_FX : SLAG_TROUGH_RIGHT_X_FX;
      h.y = SLAG_DEFAULT_Y_FX;
      h.radiusFx = attack.zoneRadiusFx ?? halfW;
      h.halfWFx = halfW;
      h.halfHFx = halfH;
      h.damageSub = attack.bulletDamageSub;
      h.telegraphTicks = telegraphTicks;
      h.remainingTicks = durTicks;
      h.maxTicks = durTicks;
      h.tickInterval = 1;
      h.budgetRemainingSub = sourceUid;
    }
    emitBossAttackCue(world, x, y, 'slag_pool');
    return;
  }

  if (zoneKind === 'cryo_zone') {
    // S5 Cryo-Carrier non-lethal chill fields: keep 1 active zone per source emitter so destroying pylons drops 3 -> 1.
    for (const existing of world.pools.hazards) {
      if (existing.active && existing.kind === 'cryo_zone' && existing.budgetRemainingSub === sourceUid) {
        return;
      }
    }
    const durTicks = maxInt(1, attack.zoneDurationTicks ?? 180);
    const radiusFx = attack.zoneRadiusFx ?? 9_216; // 36 px
    const baseY = clampInt(target !== null ? target.y : 64_000, 46_080, 81_920);
    const baseX =
      sourceUid === BOSS_HULL_SOURCE_UID
        ? clampInt(target !== null ? target.x : divTrunc(PLAYFIELD_W_FX, 2), 14_336, PLAYFIELD_W_FX - 14_336)
        : clampInt(x, 12_288, PLAYFIELD_W_FX - 12_288);
    for (let i = 0; i < count; i++) {
      const idx = allocHazard(world);
      if (idx === -1) break;
      const h = at(world.pools.hazards, idx);
      const offsetX = count > 1 ? (i - divTrunc(count - 1, 2)) * 18_432 : 0;
      h.kind = 'cryo_zone';
      h.shape = attack.zoneShape ?? 'circle';
      h.pilot = -1;
      h.x = clampInt(baseX + offsetX, 10_240, PLAYFIELD_W_FX - 10_240);
      h.y = baseY;
      h.radiusFx = radiusFx;
      h.halfWFx = attack.zoneHalfWFx ?? radiusFx;
      h.halfHFx = attack.zoneHalfHFx ?? radiusFx;
      h.damageSub = 0;
      h.telegraphTicks = telegraphTicks;
      h.remainingTicks = durTicks;
      h.maxTicks = durTicks;
      h.tickInterval = 1;
      h.budgetRemainingSub = sourceUid;
    }
    emitBossAttackCue(world, x, y, 'cryo_zone');
    return;
  }

  // `mortar_zone` (S1 Colossus): 48t landing ring -> detonation blast + 8-orb radial burst.
  const radiusFx = attack.zoneRadiusFx ?? 6_144; // 24 px
  const durTicks = maxInt(1, attack.zoneDurationTicks ?? 12);
  const aimX = target !== null ? target.x : divTrunc(PLAYFIELD_W_FX, 2);
  const aimY = clampInt(
    target !== null ? target.y : 66_560,
    bossDef.hoverYFx + 16_384,
    PLAYFIELD_H_FX - 8_192,
  );
  for (let i = 0; i < count; i++) {
    const idx = allocHazard(world);
    if (idx === -1) break;
    const h = at(world.pools.hazards, idx);
    const offsetX = count > 1 ? (i - divTrunc(count - 1, 2)) * 16_384 : 0;
    h.kind = 'mortar_zone';
    h.shape = 'circle';
    h.pilot = -1;
    h.x = clampInt(aimX + offsetX, 8_192, PLAYFIELD_W_FX - 8_192);
    h.y = aimY;
    h.radiusFx = radiusFx;
    h.halfWFx = radiusFx;
    h.halfHFx = radiusFx;
    h.damageSub = attack.bulletDamageSub;
    h.telegraphTicks = telegraphTicks;
    h.remainingTicks = durTicks;
    h.maxTicks = telegraphTicks;
    h.tickInterval = durTicks;
    h.budgetRemainingSub = MORTAR_BURST_ORB_COUNT;
  }
  emitBossAttackCue(world, x, y, 'mortar_zone');
}

function fireAttack(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  x: number,
  y: number,
  attack: EnemyAttackDef,
  sourceUid: number,
): void {
  if (attack.zoneKind !== undefined) {
    emitBossZoneAttack(world, bossDef, x, y, attack, sourceUid);
    return;
  }
  if (x < 0 || x > PLAYFIELD_W_FX || y < 0 || y > PLAYFIELD_H_FX) return;

  const pattern = attack.pattern as ExtendedEnemyAttackPattern;
  const uidBefore = world.nextUid;
  switch (pattern) {
    case 'aimed': {
      const target = nearestAlivePilot(world, x, y);
      const ordnance = attack.ordnanceKind === undefined ? undefined : registry.ordnance[attack.ordnanceKind];
      const aimedBrake = attack.brakeAfterTicks !== undefined && attack.brakeAfterTicks > 0;
      const aimedSpeedBps =
        ordnance === undefined && !aimedBrake ? threatRankDef(registry, world.rules.threatRank).bulletSpeedBps : BPS_ONE;
      const aimedBaseFx =
        ordnance !== undefined && !aimedBrake && attack.bulletSpeedFx > 0 && ordnance.speedFx > 0
          ? ordnance.speedFx
          : attack.bulletSpeedFx;
      const speedFx = aimedSpeedBps === BPS_ONE ? aimedBaseFx : scaleBps(aimedBaseFx, aimedSpeedBps);
      if (attack.bulletCount === 1 && speedFx > 0) {
        // A single aimed shot uses the exact normalized velocity instead of the 10-bit angle table.
        const baseAngle = target !== null ? fxAtan2(target.y - y, target.x - x) : ANGLE_DOWN;
        const velocity = target !== null ? fxAimVelocity(target.x - x, target.y - y, speedFx) : undefined;
        emitBullet(world, registry, x, y, baseAngle, attack, sourceUid, velocity);
        break;
      }
      emitFan(world, registry, x, y, attack, sourceUid, target !== null ? fxAtan2(target.y - y, target.x - x) : ANGLE_DOWN);
      break;
    }
    case 'curtain':
      emitFan(world, registry, x, y, attack, sourceUid, ANGLE_DOWN);
      break;
    case 'radial': {
      const step = attack.bulletCount > 0 ? divTrunc(attack.spreadAng, attack.bulletCount) : 0;
      for (let i = 0; i < attack.bulletCount; i++) {
        emitBullet(world, registry, x, y, step * i, attack, sourceUid);
      }
      break;
    }
    case 'spiral': {
      // Encounter-relative `elapsedTicks` guarantees exact Boss Practice parity.
      const angPerTick = attack.spiralAngPerTick ?? SPIRAL_ANG_PER_TICK;
      const dir = attack.spiralDir ?? 1;
      const baseAngle = (world.boss.elapsedTicks * angPerTick * dir) & (ANGLE_PERIOD - 1);
      for (let i = 0; i < attack.bulletCount; i++) {
        emitBullet(world, registry, x, y, baseAngle + attack.spreadAng * i, attack, sourceUid);
      }
      break;
    }
    case 'beam': {
      const target = nearestAlivePilot(world, x, y);
      const baseAngle = target !== null ? fxAtan2(target.y - y, target.x - x) : ANGLE_DOWN;
      emitFan(world, registry, x, y, attack, sourceUid, baseAngle);
      break;
    }
    case 'rail_line': {
      emitFan(world, registry, x, y, attack, sourceUid, ANGLE_DOWN);
      break;
    }
  }
  if (world.nextUid === uidBefore) return;
  const isBeamAttack = pattern === 'beam' || pattern === 'rail_line' || attack.isBeam === true;
  if (isBeamAttack) {
    let hasTelegraph = false;
    for (const b of world.pools.enemyBullets) {
      if (b.active && b.uid >= uidBefore && b.isBeam && b.telegraphTicks > 0) {
        hasTelegraph = true;
        break;
      }
    }
    emitBossAttackCue(world, x, y, hasTelegraph ? 'beam_charge' : 'beam_fire');
  } else if (attack.ordnanceKind !== undefined && registry.ordnance[attack.ordnanceKind] !== undefined) {
    emitBossAttackCue(world, x, y, 'mine_deploy');
  }
}

function emitFan(
  world: WorldState,
  registry: ContentRegistry,
  x: number,
  y: number,
  attack: EnemyAttackDef,
  sourceUid: number,
  baseAngle: number,
): void {
  const half = divTrunc(attack.spreadAng, 2);
  const step = attack.bulletCount > 1 ? divTrunc(attack.spreadAng, attack.bulletCount - 1) : 0;
  for (let i = 0; i < attack.bulletCount; i++) {
    emitBullet(world, registry, x, y, baseAngle - half + step * i, attack, sourceUid);
  }
}

function emitBullet(
  world: WorldState,
  registry: ContentRegistry,
  x: number,
  y: number,
  angle: number,
  attack: EnemyAttackDef,
  sourceUid: number,
  /** Exact velocity; omit to derive it from the 10-bit angle. */
  velocity?: { readonly vx: number; readonly vy: number },
): void {
  const index = allocEnemyBullet(world);
  if (index === -1) return;
  const bullet = at(world.pools.enemyBullets, index);
  const ordnance = attack.ordnanceKind === undefined ? undefined : registry.ordnance[attack.ordnanceKind];
  const hasBrake = attack.brakeAfterTicks !== undefined && attack.brakeAfterTicks > 0;
  const isBeamAttack = attack.pattern === 'beam' || attack.pattern === 'rail_line' || attack.isBeam === true;
  // Threat bullet speed applies to plain standard bullets only (never ordnance, beams or braking orbs;
  // thermal-flak orbs come from `fireHazardOrbs` and stay exempt).
  const threatSpeedBps =
    ordnance === undefined && !isBeamAttack && !hasBrake ? threatRankDef(registry, world.rules.threatRank).bulletSpeedBps : BPS_ONE;
  const baseSpeedFx =
    ordnance !== undefined && !hasBrake && attack.bulletSpeedFx > 0 && ordnance.speedFx > 0
      ? ordnance.speedFx
      : attack.bulletSpeedFx;
  const speedFx = threatSpeedBps === BPS_ONE ? baseSpeedFx : scaleBps(baseSpeedFx, threatSpeedBps);
  bullet.x = x;
  bullet.y = y;
  bullet.vx = speedFx === 0 ? 0 : velocity === undefined ? fxMul(fxCos(angle), speedFx) : velocity.vx;
  bullet.vy = speedFx === 0 ? 0 : velocity === undefined ? fxMul(fxSin(angle), speedFx) : velocity.vy;
  bullet.radiusFx = attack.bulletRadiusFx;
  bullet.damageSub = attack.bulletDamageSub;
  bullet.shape = attack.bulletShape;
  bullet.grazeEligible = attack.grazeEligible;
  bullet.isBoss = true;
  bullet.sourceEnemyUid = sourceUid;
  bullet.secondarySourceEnemyUid = -1;
  bullet.angleAng = angle & (ANGLE_PERIOD - 1);
  const isBeam = populateBeamFields(bullet, attack);
  bullet.bindToSource = isBeam ? (attack.bindToSource ?? true) : false;
  bullet.beamAngVelAng = isBeam ? (attack.beamAngVelAng ?? 0) : 0;
  bullet.brakeAfterTicks = attack.brakeAfterTicks ?? 0;
  if (isBeam && bullet.bindToSource) {
    bullet.vx = 0;
    bullet.vy = 0;
  }
  bullet.maxAgeTicks = isBeam
    ? computeBeamMaxAgeTicks(attack, speedFx, bullet.lengthFx)
    : attack.brakeAfterTicks !== undefined && attack.brakeAfterTicks > 0
      ? maxInt(attack.brakeAfterTicks + 120, STATIC_BOSS_BULLET_MAX_AGE_TICKS)
      : speedFx > 0
        ? maxInt(1, divTrunc(attack.rangeFx, speedFx))
        : STATIC_BOSS_BULLET_MAX_AGE_TICKS;
  if (attack.ordnanceKind !== undefined && ordnance !== undefined) {
    bullet.ordnanceKind = ordnance.kind;
    bullet.hpSub = ordnance.hpSub;
    bullet.maxHpSub = ordnance.hpSub;
  }
}

/* ------------------------------------------------------------------ */
/* Anti-camp point-blank thermal flak                                  */
/* ------------------------------------------------------------------ */

function stepPointBlankHazard(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  const hazard = bossDef.pointBlankHazard;
  if (hazard === null) return;
  // Suspend point-blank thermal flak during Colossus Phase 3 charge lunge so forward surge never cheap-shots.
  if (isChargeLungeActive(boss, bossDef)) {
    if (boss.hazardState === 'burning' || boss.hazardState === 'warning') {
      boss.hazardState = 'idle';
      boss.hazardTicks = 0;
      boss.hazardDwellTicks = 0;
      releaseThermalAura(world);
    }
    return;
  }
  let pilotInside = false;
  for (const pilot of world.players) {
    if (pilot.active && pilot.status === 'Alive' && fxWithinRadius(pilot.x, pilot.y, boss.x, boss.y, hazard.triggerRadiusFx)) {
      pilotInside = true;
      break;
    }
  }
  boss.hazardDwellTicks = pilotInside ? boss.hazardDwellTicks + 1 : 0;

  switch (boss.hazardState) {
    case 'idle':
      if (pilotInside) {
        boss.hazardState = 'warning';
        boss.hazardTicks = hazard.warningTicks;
        boss.hazardOriginX = boss.x;
        boss.hazardOriginY = boss.y;
      }
      break;
    case 'warning':
      boss.hazardTicks -= 1;
      // The ring tracks the patrolling boss every tick instead of freezing at the warning origin.
      boss.hazardOriginX = boss.x;
      boss.hazardOriginY = boss.y;
      if (boss.hazardTicks <= 0) {
        boss.hazardState = 'burning';
        boss.hazardTicks = hazard.burnTicks;
        fireHazardOrbs(world, hazard);
        refreshThermalAura(world, hazard);
      }
      break;
    case 'burning':
      boss.hazardTicks -= 1;
      boss.hazardOriginX = boss.x;
      boss.hazardOriginY = boss.y;
      if (boss.hazardTicks <= 0) {
        // Instant cleanup: no invisible lingering burn once the state leaves 'burning'.
        boss.hazardState = 'cooldown';
        boss.hazardTicks = hazard.cooldownTicks;
        releaseThermalAura(world);
        break;
      }
      refreshThermalAura(world, hazard);
      break;
    case 'cooldown':
      boss.hazardTicks -= 1;
      if (boss.hazardTicks <= 0) boss.hazardState = 'idle';
      break;
  }
}

function fireHazardOrbs(world: WorldState, hazard: PointBlankHazardDef): void {
  const boss = world.boss;
  const step = hazard.orbCount > 0 ? divTrunc(ANGLE_PERIOD, hazard.orbCount) : 0;
  for (let i = 0; i < hazard.orbCount; i++) {
    const index = allocEnemyBullet(world);
    if (index === -1) return;
    const bullet = at(world.pools.enemyBullets, index);
    const angle = step * i;
    bullet.x = boss.x;
    bullet.y = boss.y;
    bullet.vx = fxMul(fxCos(angle), hazard.orbSpeedFx);
    bullet.vy = fxMul(fxSin(angle), hazard.orbSpeedFx);
    bullet.radiusFx = HAZARD_ORB_RADIUS_FX;
    bullet.damageSub = hazard.orbDamageSub;
    bullet.shape = 'orb';
    bullet.grazeEligible = false;
    bullet.isBoss = true;
    bullet.sourceEnemyUid = BOSS_HULL_SOURCE_UID;
    bullet.angleAng = angle & (ANGLE_PERIOD - 1);
    bullet.maxAgeTicks = maxInt(1, divTrunc(PLAYFIELD_H_FX, maxInt(1, hazard.orbSpeedFx)));
  }
}

/** Spawns or refreshes the single thermal aura anchored to the boss during 'burning'. */
function refreshThermalAura(world: WorldState, hazard: PointBlankHazardDef): void {
  const boss = world.boss;
  let aura: HazardSlot | null = null;
  for (const slot of world.pools.hazards) {
    if (slot.active && slot.kind === 'thermal_aura') {
      aura = slot;
      break;
    }
  }
  if (aura === null) {
    const index = allocHazard(world);
    if (index === -1) return;
    aura = at(world.pools.hazards, index);
    aura.kind = 'thermal_aura';
    aura.pilot = -1;
    aura.tickInterval = THERMAL_AURA_TICK_INTERVAL;
    aura.budgetRemainingSub = hazard.orbDamageSub * hazard.burnTicks;
  }
  aura.x = boss.x;
  aura.y = boss.y;
  aura.radiusFx = hazard.burnRadiusFx;
  aura.damageSub = hazard.orbDamageSub;
  // Short leash re-armed every burning tick: the aura dies with the state, never lingers 30 t.
  aura.remainingTicks = THERMAL_AURA_REFRESH_TICKS;
  aura.maxTicks = THERMAL_AURA_REFRESH_TICKS;
}

/** Deactivates the thermal aura on the exact tick 'burning' ends. */
function releaseThermalAura(world: WorldState): void {
  const hazards = world.pools.hazards;
  for (let i = 0; i < hazards.length; i++) {
    const slot = at(hazards, i);
    if (slot.active && slot.kind === 'thermal_aura') freeSlot(hazards, i);
  }
}

/** Full boss-outcome arena cleanup: beams, boss adds, boss hazards, wind, and Cryo chill. */
function cleanupBossEncounterArena(world: WorldState): void {
  const bullets = world.pools.enemyBullets;
  for (let i = 0; i < bullets.length; i++) {
    const b = at(bullets, i);
    if (!b.active) continue;
    if (b.isBeam) {
      const ev = pushEvent(world.events, 'beam_cancelled', world.tick);
      if (ev !== null) {
        ev.xFx = b.x;
        ev.yFx = b.y;
        ev.value = b.uid;
      }
    }
    freeSlot(bullets, i);
  }
  const enemies = world.pools.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (!e.active) continue;
    if (e.bossPartId !== null || e.isBossAdd) freeSlot(enemies, i);
  }
  const hazards = world.pools.hazards;
  for (let i = 0; i < hazards.length; i++) {
    const h = at(hazards, i);
    if (!h.active) continue;
    if (h.kind === 'thermal_aura' || h.kind === 'cryo_zone' || h.kind === 'slag_pool' || h.kind === 'mortar_zone') {
      freeSlot(hazards, i);
    }
  }
  world.boss.windForceFx = 0;
  world.boss.windTelegraphTicks = 0;
  world.boss.windActiveTicks = 0;
  world.boss.windCycleTick = 0;
  world.boss.hazardState = 'idle';
  world.boss.hazardTicks = 0;
  for (const p of world.players) {
    p.chillTicks = 0;
    p.chillCdAccumBps = 0;
  }
}

/* ------------------------------------------------------------------ */
/* Settlement (Step 9 passes 2 & 3)                                    */
/* ------------------------------------------------------------------ */

export function settleBossOutcome(world: WorldState, registry: ContentRegistry): void {
  const boss = world.boss;
  if (!boss.active || boss.defeated || boss.timedOut) return;
  const bossId = boss.bossId;
  if (bossId === null) return;
  const bossDef = registry.bosses[bossId];
  const hpScaleBps = bossHpScaleBps(world, bossDef, registry);

  let totalCoreDefs = 0;
  let dormantCoreHpSub = 0;
  for (const part of bossDef.parts) {
    if (part.role === 'core') {
      totalCoreDefs += 1;
      if ((part.activeFromPhase ?? 0) > boss.phaseIndex) {
        dormantCoreHpSub += scaleBps(part.maxHpSub, hpScaleBps);
      }
    }
  }

  let liveCoreHpSub = 0;
  let anyCoreAlive = false;
  let firstAliveCoreUid = -1;
  let remainingHardpoints = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
    if (isBossCoreUid(boss, slot.uid)) {
      anyCoreAlive = true;
      liveCoreHpSub += slot.hpSub;
      if (firstAliveCoreUid < 0) firstAliveCoreUid = slot.uid;
    } else {
      remainingHardpoints += 1;
    }
  }
  boss.coreHpSub = liveCoreHpSub + dormantCoreHpSub;
  if (firstAliveCoreUid >= 0) boss.coreUid = firstAliveCoreUid;

  const allCoresSpawned = totalCoreDefs > 0 && boss.coreUids.length >= totalCoreDefs && dormantCoreHpSub === 0;

  // Pass 2 — boss defeat (ALL role:'core' parts dead) always outranks timeout.
  if (allCoresSpawned && !anyCoreAlive) {
    boss.defeated = true;
    boss.timedOut = false;
    boss.active = false;
    world.hitStopTicks = maxInt(world.hitStopTicks, BOSS_DEATH_HITSTOP_TICKS); // v0.8 D6
    cleanupBossEncounterArena(world);
    for (const pilot of world.players) {
      if (pilot.status === 'PendingDeathbomb') {
        pilot.status = 'Alive';
        pilot.deathbombWindowTicks = 0;
        pilot.iFrames = maxInt(pilot.iFrames, RESPAWN_IFRAMES_TICKS);
      }
    }
    world.timeline.sectorClearInvuln = true;
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;

    addScore(world, bossDef.scoreReward, registry);

    // Full Dismantle: every spawned non-core hardpoint across all armorGroups destroyed on/before final core death.
    if (boss.totalHardpoints > 0 && remainingHardpoints === 0) {
      boss.fullDismantled = true;
      if (world.rules.rewardsEnabled) {
        world.economy.fullDismantles += 1;
        addScore(world, bossDef.fullDismantleBonusScore, registry);
      }
      // Team credit: +1 Module reroll (cap 3) for every eligible pilot; 0 in Arcade Pure.
      grantFullDismantleReroll(world);
    }

    if (world.rules.rewardsEnabled) {
      // D4: Drop-In records reachedBossIds only (never clearedBossIds); Campaign banks the clear for the profile.
      if (world.rules.runKind === 'campaign' && !world.economy.bankedRewards.clearedBossIds.includes(bossId)) {
        world.economy.bankedRewards.clearedBossIds.push(bossId);
      }
    }

    // D1: Act-boss Extend funnels through the shared MAX_EXTENDS_PER_SORTIE = 2 gate.
    if (bossDef.extendOnDefeat) awardExtend(world, 0);

    const bd = pushEvent(world.events, 'boss_defeated', world.tick);
    if (bd !== null) {
      bd.xFx = boss.x;
      bd.yFx = boss.y;
      bd.kind = boss.fullDismantled ? 'full_dismantle' : '';
    }
    pushEvent(world.events, 'sector_cleared', world.tick);
    return;
  }

  // Pass 3 — timeout only while at least one core still stands (or remains dormant).
  if (boss.entryRemainingTicks === 0) {
    boss.elapsedTicks += 1;
    if (boss.elapsedTicks >= bossDef.timeoutTicks) {
      boss.timedOut = true;
      boss.defeated = false;
      boss.active = false;
      cleanupBossEncounterArena(world);
      addScore(world, bossDef.timeoutScoreReward, registry);
      world.timeline.sectorClearInvuln = true;
      world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;
      pushEvent(world.events, 'sector_cleared', world.tick);
    }
  }
}
