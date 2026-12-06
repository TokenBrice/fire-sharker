/**
 * Generalized multi-core / staged boss runtime: spawn, per-tick AI (entry, 4 motion
 * variants, core_hp & parts_destroyed phase transitions, activeFromPhase staged part
 * activation, per-armorGroup tick-start snapshots, core/part attacks with capsule beams,
 * encounter-relative spirals, phase adds, optional point-blank thermal flak) and
 * end-of-fight settlement (kill precedence over timeout, full-dismantle & D1/D4 hooks).
 */
import { getThreatRankDef } from '@content/threatRanks';
import type {
  BlueprintId,
  BossDef,
  BossId,
  BossPartDef,
  BossPartId,
  BossPhaseDef,
  ContentRegistry,
  EnemyAttackDef,
  EnemyAttackPattern,
  PointBlankHazardDef,
  SpawnEventDef,
} from '@content/types';
import {
  BPS_ONE,
  BOSS_RESERVED_SLOTS,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  RESPAWN_IFRAMES_TICKS,
  SECTOR_CLEAR_GRACE_TICKS,
} from '@sim/constants';
import {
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
import { pushEvent } from '@sim/state/events';
import {
  allocBossEnemy,
  allocEnemy,
  allocEnemyBullet,
  allocHazard,
  freeSlot,
  type HazardSlot,
} from '@sim/state/pools';
import type { BossRuntimeState, PlayerState, WorldState } from '@sim/state/world';
import { addFragmentProgress, addSalvage, awardExtend, evaluateArmedContract } from './economy';
import { computeBeamMaxAgeTicks, populateBeamFields } from './enemies';
import { initEnemyShutter, initPathVelocity } from './timeline';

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
const THERMAL_AURA_TICK_INTERVAL = 15;
/** The aura is re-armed every burning tick, so 2 ticks is one tick of slack past a missed refresh. */
const THERMAL_AURA_REFRESH_TICKS = 2;
/** Default lifetime for stationary boss ordnance (e.g. cryo-mines with speedFx === 0). */
const STATIC_BOSS_BULLET_MAX_AGE_TICKS = 600;
/** Sentinel for a fully spawned phase spawn event in `boss.attackTimers`. */
const SPAWN_EVENT_DONE = -1;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

/** True iff `uid` belongs to one of the active boss's `role: 'core'` parts. */
export function isBossCoreUid(boss: BossRuntimeState, uid: number): boolean {
  if (uid < 0) return false;
  if (boss.coreUids.length > 0) return boss.coreUids.includes(uid);
  return uid === boss.coreUid;
}

function bossHpScaleBps(world: WorldState, bossDef: BossDef): number {
  const baseScale = world.mode === 'coop' ? bossDef.coopHpScaleBps : BPS_ONE;
  const threatHpBps = getThreatRankDef(world.rules.threatRank).bossHpBps;
  return threatHpBps !== BPS_ONE ? scaleBps(baseScale, threatHpBps) : baseScale;
}

function bossAttackCooldownTicks(world: WorldState, baseCooldownTicks: number): number {
  const threatCdBps = getThreatRankDef(world.rules.threatRank).attackCooldownBps;
  return threatCdBps !== BPS_ONE ? maxInt(1, scaleBps(baseCooldownTicks, threatCdBps)) : baseCooldownTicks;
}

function partPosition(boss: BossRuntimeState, bossDef: BossDef, part: BossPartDef): { x: number; y: number } {
  let x = boss.x + part.offsetXFx;
  let y = boss.y + part.offsetYFx;
  if (bossDef.motion.kind === 'twin_orbit' && bossDef.motion.separationFx > 0) {
    const angle = boss.motionState.phaseAng & (ANGLE_PERIOD - 1);
    const orbitHalf = divTrunc(bossDef.motion.separationFx, 2);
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
  slot.contactDamageSub = part.contactDamageSub;
  slot.salvageValue = part.salvageReward;
  slot.capacitorValue = part.capacitorValue;
  slot.explosionSize = 'large';
  slot.path = 'straight';
  // Persisted per-part armorGroup; on cores, `shutterOpen` holds the tick-start unarmored snapshot.
  slot.stateParam = part.armorGroup;
  slot.shutterOpen = true;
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
  const hpScaleBps = bossHpScaleBps(world, bossDef);
  const isPractice = world.rules.kind === 'boss_practice';
  const initialPhaseIndex =
    isPractice && world.rules.practicePhase > 1 && bossDef.phases.length > 0
      ? clampInt(world.rules.practicePhase - 1, 0, bossDef.phases.length - 1)
      : 0;
  const initialCoreHpBps =
    bossDef.phaseTrigger === 'core_hp' && initialPhaseIndex > 0
      ? at(bossDef.phases, initialPhaseIndex).hpThresholdBps
      : BPS_ONE;
  const boss = world.boss;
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
    core.shutterOpen = !groupGuarded;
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
  stepCoreAttacks(world, registry, phase);
  stepPartAttacks(world, registry, bossDef, phase);
  stepPhaseAdds(world, registry, bossDef, phase);
  stepPointBlankHazard(world, bossDef);
}

function stepBossMotion(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  const prevX = boss.x;
  const prevY = boss.y;
  const motion = bossDef.motion;
  const ms = boss.motionState;

  switch (motion.kind) {
    case 'patrol_sine': {
      const period = maxInt(1, motion.periodTicks);
      const angle = divTrunc(boss.elapsedTicks * ANGLE_PERIOD, period) & (ANGLE_PERIOD - 1);
      ms.phaseAng = angle;
      boss.x = clampInt(divTrunc(PLAYFIELD_W_FX, 2) + fxMul(fxSin(angle), motion.amplitudeFx), 0, PLAYFIELD_W_FX);
      if (motion.verticalAmpFx !== undefined && motion.verticalAmpFx !== 0) {
        boss.y = bossDef.hoverYFx + fxMul(fxSin((angle * 2) & (ANGLE_PERIOD - 1)), motion.verticalAmpFx);
      } else {
        boss.y = bossDef.hoverYFx;
      }
      break;
    }
    case 'rail_traverse': {
      boss.y = bossDef.hoverYFx;
      if (motion.trackXsFx.length === 0) break;
      const idx = clampInt(ms.waypointIndex, 0, motion.trackXsFx.length - 1);
      const targetX = at(motion.trackXsFx, idx);
      if (ms.dwellTicks > 0) {
        ms.dwellTicks -= 1;
        if (ms.dwellTicks === 0) ms.waypointIndex = (idx + 1) % motion.trackXsFx.length;
      } else {
        const step = maxInt(1, motion.speedFx);
        const dx = targetX - boss.x;
        if (absInt(dx) <= step) {
          boss.x = targetX;
          if (motion.dwellTicks > 0) ms.dwellTicks = motion.dwellTicks;
          else ms.waypointIndex = (idx + 1) % motion.trackXsFx.length;
        } else {
          boss.x += dx > 0 ? step : -step;
        }
      }
      break;
    }
    case 'twin_orbit': {
      const period = maxInt(1, motion.periodTicks);
      const angle = divTrunc(boss.elapsedTicks * ANGLE_PERIOD, period) & (ANGLE_PERIOD - 1);
      ms.phaseAng = angle;
      boss.x = clampInt(divTrunc(PLAYFIELD_W_FX, 2) + fxMul(fxSin(angle), motion.amplitudeFx), 0, PLAYFIELD_W_FX);
      boss.y = bossDef.hoverYFx + fxMul(fxSin((angle * 2) & (ANGLE_PERIOD - 1)), divTrunc(motion.separationFx, 4));
      break;
    }
    case 'waypoints': {
      if (motion.points.length === 0) {
        boss.y = bossDef.hoverYFx;
        break;
      }
      const idx = clampInt(ms.waypointIndex, 0, motion.points.length - 1);
      const wp = at(motion.points, idx);
      if (ms.dwellTicks > 0) {
        ms.dwellTicks -= 1;
        if (ms.dwellTicks === 0) ms.waypointIndex = (idx + 1) % motion.points.length;
      } else {
        const step = maxInt(1, motion.speedFx);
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
    case 'charge_lunge':
    case 'swoop_figure8':
    case 'apex_weave': {
      // W0 compile-safe stub; WT2A implements full v0.4 boss motion profiles.
      boss.y = bossDef.hoverYFx;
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

function countAliveRequiredPartsForPhase(world: WorldState, bossDef: BossDef, phaseIndex: number): number {
  const phase = at(bossDef.phases, phaseIndex);
  const enemies = world.pools.enemies;
  let requiredIds: readonly BossPartId[] = phase.activePartIds;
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

/**
 * Advances `boss.phaseIndex` monotonically via `core_hp` thresholds or `parts_destroyed`
 * stage gates, activating `activeFromPhase` staged parts strictly once per phase transition.
 */
function updatePhase(world: WorldState, registry: ContentRegistry, bossDef: BossDef): BossPhaseDef {
  const boss = world.boss;
  const hpScaleBps = bossHpScaleBps(world, bossDef);
  boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, hpScaleBps);

  if (bossDef.phaseTrigger === 'parts_destroyed') {
    if (boss.attackTimers.length === 0) {
      boss.attackTimers = initPhaseTimers(at(bossDef.phases, boss.phaseIndex));
    }
    while (boss.phaseIndex < bossDef.phases.length - 1) {
      if (countAliveRequiredPartsForPhase(world, bossDef, boss.phaseIndex) > 0) break;
      const prevPhaseIndex = boss.phaseIndex;
      const nextPhaseIndex = prevPhaseIndex + 1;
      boss.phaseIndex = nextPhaseIndex;
      activateStagedParts(world, bossDef, prevPhaseIndex, nextPhaseIndex, hpScaleBps);
      boss.spawnCursor = 0;
      boss.phaseAddsPaid = false;
      boss.attackTimers = initPhaseTimers(at(bossDef.phases, nextPhaseIndex));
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
    if (phaseIndex > prevPhaseIndex) {
      spawnSkippedPhasePowerBlimps(world, registry, bossDef, prevPhaseIndex, phaseIndex);
      activateStagedParts(world, bossDef, prevPhaseIndex, phaseIndex, hpScaleBps);
      const shift = pushEvent(world.events, 'boss_phase_shift', world.tick);
      if (shift !== null) {
        shift.xFx = boss.x;
        shift.yFx = boss.y;
        shift.value = phaseIndex;
      }
    }
    boss.phaseIndex = phaseIndex;
    boss.spawnCursor = 0;
    boss.phaseAddsPaid = false;
    boss.attackTimers = initPhaseTimers(at(bossDef.phases, phaseIndex));
    boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, hpScaleBps);
  }
  return at(bossDef.phases, phaseIndex);
}

/** `[core attack cooldowns..., (spawn countdown, adds remaining) per phase spawn event...]`. */
function initPhaseTimers(phase: BossPhaseDef): number[] {
  const timers = phase.coreAttacks.map((attack) => attack.firstShotDelayTicks);
  for (const event of phase.spawnEvents) timers.push(event.atTick, event.count);
  return timers;
}

function stepCoreAttacks(world: WorldState, registry: ContentRegistry, phase: BossPhaseDef): void {
  const boss = world.boss;
  for (let i = 0; i < phase.coreAttacks.length; i++) {
    const attack = at(phase.coreAttacks, i);
    const remaining = at(boss.attackTimers, i) - 1;
    boss.attackTimers[i] = remaining;
    if (remaining <= 0) {
      fireAttack(world, registry, boss.x, boss.y, attack, boss.coreUid);
      boss.attackTimers[i] = bossAttackCooldownTicks(world, attack.cooldownTicks);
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
    if (!isBossCoreUid(boss, slot.uid) && !phase.activePartIds.includes(slot.bossPartId)) continue;
    for (let t = 0; t < slot.attackTimers.length && t < part.attacks.length; t++) {
      const remaining = at(slot.attackTimers, t) - 1;
      slot.attackTimers[t] = remaining;
      if (remaining <= 0) {
        const attack = at(part.attacks, t);
        fireAttack(world, registry, slot.x, slot.y, attack, slot.uid);
        slot.attackTimers[t] = bossAttackCooldownTicks(world, attack.cooldownTicks);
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
  slot.radiusFx = def.hitboxRadiusFx;
  slot.contactDamageSub = def.contactDamageSub;
  // Co-op flank escorts and adds past the per-phase cap are worth 0 Salvage and 0 Capacitor.
  slot.coopOnly = event.coopOnly === true;
  const unpaid = slot.coopOnly || boss.spawnCursor >= bossDef.phaseAddSalvageCap;
  slot.salvageValue = unpaid ? 0 : def.salvageValue;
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
  if (!slot.coopOnly) boss.spawnCursor += 1;
}

/* ------------------------------------------------------------------ */
/* Bullet emission (self-contained; identical counts in solo and coop) */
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

function emitBossAttackCue(world: WorldState, x: number, y: number, kind: string): void {
  const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
  if (cue !== null) {
    cue.xFx = x;
    cue.yFx = y;
    cue.kind = kind;
  }
}

function fireAttack(
  world: WorldState,
  registry: ContentRegistry,
  x: number,
  y: number,
  attack: EnemyAttackDef,
  sourceUid: number,
): void {
  const pattern = attack.pattern as ExtendedEnemyAttackPattern;
  const uidBefore = world.nextUid;
  switch (pattern) {
    case 'aimed': {
      const target = nearestAlivePilot(world, x, y);
      const ordnance = attack.ordnanceKind === undefined ? undefined : registry.ordnance[attack.ordnanceKind];
      const speedFx =
        ordnance !== undefined && attack.bulletSpeedFx > 0 && ordnance.speedFx > 0
          ? ordnance.speedFx
          : attack.bulletSpeedFx;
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
      const baseAngle = (world.boss.elapsedTicks * SPIRAL_ANG_PER_TICK) & (ANGLE_PERIOD - 1);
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
  const speedFx =
    ordnance !== undefined && attack.bulletSpeedFx > 0 && ordnance.speedFx > 0
      ? ordnance.speedFx
      : attack.bulletSpeedFx;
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
  bullet.angleAng = angle & (ANGLE_PERIOD - 1);
  const isBeam = populateBeamFields(bullet, attack);
  bullet.maxAgeTicks = isBeam
    ? computeBeamMaxAgeTicks(attack, speedFx, bullet.lengthFx)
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

/* ------------------------------------------------------------------ */
/* Settlement (Step 9 passes 2 & 3)                                    */
/* ------------------------------------------------------------------ */

export function settleBossOutcome(
  world: WorldState,
  registry: ContentRegistry,
  alreadyUnlockedBlueprints: readonly BlueprintId[],
  alreadyClearedBossIds: readonly BossId[] = [],
): void {
  const boss = world.boss;
  if (!boss.active || boss.defeated || boss.timedOut) return;
  const bossId = boss.bossId;
  if (bossId === null) return;
  const bossDef = registry.bosses[bossId];
  const hpScaleBps = bossHpScaleBps(world, bossDef);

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
    deactivateBossParts(world);
    clearEnemyBullets(world);
    releaseThermalAura(world);
    for (const pilot of world.players) {
      if (pilot.status === 'PendingDeathbomb') {
        pilot.status = 'Alive';
        pilot.deathbombWindowTicks = 0;
        pilot.iFrames = maxInt(pilot.iFrames, RESPAWN_IFRAMES_TICKS);
      }
    }
    world.timeline.sectorClearInvuln = true;
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;

    // Full Dismantle: every spawned non-core hardpoint across all armorGroups destroyed on/before final core death.
    if (boss.totalHardpoints > 0 && remainingHardpoints === 0) {
      boss.fullDismantled = true;
      if (world.rules.rewardsEnabled) {
        world.economy.fullDismantles += 1;
        addSalvage(world, bossDef.fullDismantleBonusSalvage);
        addFragmentProgress(world, bossDef.fullDismantleFragmentProgress);
      }
    }

    addSalvage(world, bossDef.salvageReward);
    if (world.rules.rewardsEnabled) {
      if (world.rules.kind === 'drop_in') {
        // D4: Drop-In writes reachedBossIds only (never clearedBossIds / newBlueprints)
        // and always pays duplicateBlueprintSalvage (scaled 50% at banking via rewardRateBps).
        addSalvage(world, bossDef.duplicateBlueprintSalvage);
      } else if (world.rules.kind === 'campaign') {
        const isFirstClear =
          !alreadyClearedBossIds.includes(bossId) &&
          !world.economy.bankedRewards.clearedBossIds.includes(bossId);
        let awardedBlueprint: BlueprintId | null = null;
        if (isFirstClear) {
          const pool = bossDef.firstClearBlueprintPool ?? [bossDef.firstClearBlueprintId];
          for (const bpId of pool) {
            if (
              !alreadyUnlockedBlueprints.includes(bpId) &&
              !world.economy.bankedRewards.newBlueprints.includes(bpId)
            ) {
              awardedBlueprint = bpId;
              break;
            }
          }
        }
        if (awardedBlueprint !== null) {
          world.economy.bankedRewards.newBlueprints.push(awardedBlueprint);
        } else {
          addSalvage(world, bossDef.duplicateBlueprintSalvage);
        }
        if (!world.economy.bankedRewards.clearedBossIds.includes(bossId)) {
          world.economy.bankedRewards.clearedBossIds.push(bossId);
        }
        if (!world.economy.bossesCleared.includes(bossId)) {
          world.economy.bossesCleared.push(bossId);
        }
      }
    }

    // D1: Act-boss Extend funnels through the shared MAX_EXTENDS_PER_SORTIE = 2 gate.
    if (bossDef.extendOnDefeat) awardExtend(world, 0);

    // Evaluate armed Challenge Contract strictly when rewardsEnabled === true.
    evaluateArmedContract(world, 'boss_defeat');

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
      deactivateBossParts(world);
      clearEnemyBullets(world);
      releaseThermalAura(world);
      addSalvage(world, bossDef.timeoutSalvageReward);
      world.timeline.sectorClearInvuln = true;
      world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;
      pushEvent(world.events, 'sector_cleared', world.tick);
    }
  }
}

function deactivateBossParts(world: WorldState): void {
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (slot.active && slot.bossPartId !== null) slot.active = false;
  }
}

function clearEnemyBullets(world: WorldState): void {
  for (const bullet of world.pools.enemyBullets) bullet.active = false;
}
