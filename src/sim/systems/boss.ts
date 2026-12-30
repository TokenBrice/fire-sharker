/**
 * Generalized multi-core / staged boss runtime: per-tick AI (entry, motion variants, core_hp & parts_destroyed
 * phase transitions, activeFromPhase staged part activation, shutters, wind, tethers, core / part attack clocks).
 * Import DAG: simQueries → bossRig → bossAttacks → bossLifecycle → boss, which re-exports the public API.
 */
import type { BossDef, BossPartId, BossPhaseDef, ContentRegistry } from '@content/types';
import {
  BOSS_HULL_SOURCE_UID,
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  MAX_WIND_FORCE_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
} from '@sim/constants';
import {
  absInt,
  clampInt,
  divTrunc,
  fxAimVelocityInto,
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
import { allocEnemyBullet, enemyIntangible, type EnemySlot } from '@sim/state/pools';
import type { BossRuntimeState, WorldState } from '@sim/state/world';
import { cancelBeamsForSource } from './enemies';
import { jamTimerAdvances } from './overhaulCore';
import { threatRankDef } from './threat';
import {
  ANGLE_PERIOD,
  BOSS_AIM_SCRATCH,
  MAX_BOSS_SLEW_FX,
  activeBossMotion,
  activeBossPhase,
  emitBossAttackCue,
  findAliveBossPartSlot,
  findPart,
  isBossCoreUid,
  partForm,
  recordBossTrail,
  stepBossPresence,
  stepRigBodies,
  stepTrackPaths,
  syncBossParts,
} from './bossRig';
import {
  allCoresIntangible,
  bossHasFixedAngleBeam,
  fireAttack,
  initSummonTimers,
  isDuelEchoAttack,
  resolveT5TelegraphTicks,
  spawnPhaseAdds,
  stepBossSummons,
  stepDuelAi,
  stepGrabOrdnance,
  stepPhaseAdds,
  stepPointBlankHazard,
} from './bossAttacks';
import {
  activeFormPhaseRange,
  bossHpScaleBps,
  computeTotalCoreHpSub,
  initPhaseTimers,
  onPhaseEntered,
  phaseTetherAt,
  phaseTetherCount,
  spawnBossPart,
  stepPartRegrowth,
} from './bossLifecycle';

export { isBossCoreUid, partForm, snapshotBossArmorAtTickStart, isBossPartSurfacing } from './bossRig';
export { syncBoundBossBeams, computeCatapultSpawnX, fireBossPartBreakRevenge, bossPartBreaksAtThreat } from './bossAttacks';
export { rescaleCoopBossForSoloSurvivor, spawnBoss, settleBossOutcome, armBossPartRegrowth } from './bossLifecycle';

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function bossAttackCooldownTicks(world: WorldState, registry: ContentRegistry, baseCooldownTicks: number): number {
  const threatCdBps = threatRankDef(registry, world.rules.threatRank).attackCooldownBps;
  return threatCdBps !== BPS_ONE ? maxInt(1, scaleBps(baseCooldownTicks, threatCdBps)) : baseCooldownTicks;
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
    if (partForm(bossDef, part) !== world.boss.formIndex) continue;
    const activationPhase = part.activeFromPhase ?? 0;
    if (activationPhase > prevPhaseIndex && activationPhase <= nextPhaseIndex) {
      spawnBossPart(world, bossDef, part, hpScaleBps, BPS_ONE);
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
    const prevY = boss.y;
    boss.y = minInt(bossDef.hoverYFx, boss.y + bossDef.entrySpeedFx);
    boss.entryRemainingTicks -= 1;
    // Hold position once the hover line is reached so the sprite stops extrapolating downward.
    if (boss.y >= bossDef.hoverYFx) boss.vy = 0;
    // The entry glide feeds the trail ring too, so chain links trail the head in from off-screen.
    recordBossTrail(world, bossDef, 0, boss.y - prevY);
    stepRigBodies(world, bossDef);
    syncBossParts(world, bossDef);
    return;
  }

  if (!phaseClockHeld(world, bossDef)) boss.phaseTicks += 1;
  // (a) `duel_ai` drives the root body while its phase is active; every other phase runs the authored motion.
  if (!stepDuelAi(world, registry, bossDef)) stepBossMotion(world, bossDef);
  // Bodies are re-anchored after the root moves, so attached bodies and mounts track it with no one-tick lag.
  stepRigBodies(world, bossDef);
  recordBossTrail(world, bossDef, boss.vx, boss.vy);
  stepTrackPaths(world, bossDef);

  syncBossParts(world, bossDef);

  const phase = updatePhase(world, registry, bossDef);
  syncBossParts(world, bossDef, boss.phaseTicks === 0);
  stepBossShutterCycle(world, bossDef, phase);
  stepBossWind(world, phase);
  stepBossPresence(world, bossDef);
  stepCoreAttacks(world, registry, bossDef, phase);
  stepBossTether(world, registry, bossDef, phase);
  stepPartAttacks(world, registry, bossDef, phase);
  stepGrabOrdnance(world, registry, bossDef);
  stepPhaseAdds(world, registry, bossDef, phase);
  stepBossSummons(world, registry, bossDef, phase);
  stepPointBlankHazard(world, bossDef);
  stepPartRegrowth(world, registry, bossDef);
}

/**
 * A phase-relative dive is authored against the waypoint lap (S6 Otakebi's under-pass). A fixed-angle beam freezes
 * that lap, so it freezes the dive clock for exactly the same ticks and the two never drift apart.
 */
function phaseClockHeld(world: WorldState, bossDef: BossDef): boolean {
  const boss = world.boss;
  if (activeBossMotion(boss, bossDef).kind !== 'waypoints') return false;
  for (const part of bossDef.parts) {
    if (part.presence?.phaseRelative === true && findAliveBossPartSlot(world, part.id) !== null) {
      return bossHasFixedAngleBeam(world);
    }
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
    const vel = fxAimVelocityInto(dx, dy, step, BOSS_AIM_SCRATCH);
    boss.x = clampInt(boss.x + vel.vx, 0, PLAYFIELD_W_FX);
    boss.y = clampInt(boss.y + vel.vy, 0, PLAYFIELD_H_FX);
  }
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
          const vel = fxAimVelocityInto(wp.xFx - boss.x, wp.yFx - boss.y, step, BOSS_AIM_SCRATCH);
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
  registry: ContentRegistry,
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
  onPhaseEntered(world, registry, bossDef, boss.phaseIndex, true);
}

/**
 * Arms a phase's attack / tether / spawn clocks exactly once (the spawn tick and every later tick of a phase
 * whose clocks are still un-armed). An empty `attackTimers` marks "not armed yet"; a phase with no core attacks,
 * spawn events or tethers (e.g. a summon-only phase) leaves it empty for its whole run, so its summon countdowns
 * are only seeded while they are still un-sized and never re-initialized tick after tick.
 */
function armPhaseTimersOnce(boss: BossRuntimeState, phase: BossPhaseDef): void {
  if (boss.attackTimers.length !== 0) return;
  boss.attackTimers = initPhaseTimers(phase);
  if (boss.summonTimers.length !== (phase.summons?.length ?? 0)) boss.summonTimers = initSummonTimers(phase);
}

/** Phase the current core HP has reached under `core_hp` thresholds; never behind `boss.phaseIndex`. */
function coreHpPhaseIndex(boss: BossRuntimeState, bossDef: BossDef): number {
  const formRange = activeFormPhaseRange(bossDef, boss.formIndex);
  const coreHpPctBps = divTrunc(boss.coreHpSub * BPS_ONE, maxInt(1, boss.coreMaxHpSub));
  // Only the active form's thresholds are consulted: the aggregate bar still carries the later forms' full
  // pools, so a later form's (lower) thresholds must not fire while this form still has HP.
  let computedPhaseIndex = formRange.start;
  for (let i = formRange.start; i <= formRange.end; i++) {
    if (at(bossDef.phases, i).hpThresholdBps >= coreHpPctBps) computedPhaseIndex = i;
  }
  return maxInt(boss.phaseIndex, computedPhaseIndex);
}

/**
 * Advances `boss.phaseIndex` monotonically via `core_hp` thresholds or `parts_destroyed`
 * stage gates, activating `activeFromPhase` staged parts strictly once per phase transition,
 * and handles S4 Twin-Hull Leviathan asymmetric surviving-core enrage transitions.
 * Advancement never leaves the active form's phase range: a later form's thresholds only apply once
 * `advanceBossForm` has swapped it in.
 */
function updatePhase(world: WorldState, registry: ContentRegistry, bossDef: BossDef): BossPhaseDef {
  const boss = world.boss;
  const hpScaleBps = bossHpScaleBps(world, bossDef, registry);
  boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, hpScaleBps);

  // S4 asymmetric survivor enrage check: if already enraged, stay on that enrage phase.
  if (boss.enrageVariant > 0 && bossDef.enragePhases !== undefined) {
    const activeEnrage = activeBossPhase(boss, bossDef);
    armPhaseTimersOnce(boss, activeEnrage);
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
          // A burst core kill can cross a `core_hp` threshold on the same tick. The enrage replaces that phase, so
          // its staged hardpoints still spawn (Full Dismantle counts them) and every phase it jumps, including the
          // one it lands on, pays its recovery blimp.
          const prevPhaseIndex = boss.phaseIndex;
          const reachedPhaseIndex = bossDef.phaseTrigger === 'core_hp' ? coreHpPhaseIndex(boss, bossDef) : prevPhaseIndex;
          if (reachedPhaseIndex > prevPhaseIndex) {
            spawnSkippedPhasePowerBlimps(world, registry, bossDef, prevPhaseIndex, reachedPhaseIndex + 1);
            activateStagedParts(world, bossDef, prevPhaseIndex, reachedPhaseIndex, hpScaleBps);
            boss.phaseIndex = reachedPhaseIndex;
          }
          boss.enrageVariant = enragePhase.variantIndex;
          applyPhaseTransitionReset(world, registry, bossDef, prevPhase, enragePhase);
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
    const formRangeEnd = activeFormPhaseRange(bossDef, boss.formIndex).end;
    armPhaseTimersOnce(boss, at(bossDef.phases, boss.phaseIndex));
    // The stage gate stops at the active form's last phase; only the form swap crosses into the next slice.
    const startPhaseIndex = boss.phaseIndex;
    while (boss.phaseIndex < formRangeEnd) {
      if (countAliveRequiredPartsForPhase(world, bossDef, boss.phaseIndex) > 0) break;
      const prevPhaseIndex = boss.phaseIndex;
      const prevPhase = at(bossDef.phases, prevPhaseIndex);
      const nextPhaseIndex = prevPhaseIndex + 1;
      const nextPhase = at(bossDef.phases, nextPhaseIndex);
      boss.phaseIndex = nextPhaseIndex;
      activateStagedParts(world, bossDef, prevPhaseIndex, nextPhaseIndex, hpScaleBps);
      applyPhaseTransitionReset(world, registry, bossDef, prevPhase, nextPhase);
      boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, hpScaleBps);
      const shift = pushEvent(world.events, 'boss_phase_shift', world.tick);
      if (shift !== null) {
        shift.xFx = boss.x;
        shift.yFx = boss.y;
        shift.value = nextPhaseIndex;
      }
    }
    // A single tick can clear several stage gates at once; the phases jumped over still pay their recovery blimps.
    if (boss.phaseIndex > startPhaseIndex + 1) {
      spawnSkippedPhasePowerBlimps(world, registry, bossDef, startPhaseIndex, boss.phaseIndex);
    }
    return at(bossDef.phases, boss.phaseIndex);
  }

  const phaseIndex = coreHpPhaseIndex(boss, bossDef);
  if (phaseIndex !== boss.phaseIndex) {
    const prevPhaseIndex = boss.phaseIndex;
    const prevPhase = at(bossDef.phases, prevPhaseIndex);
    const nextPhase = at(bossDef.phases, phaseIndex);
    spawnSkippedPhasePowerBlimps(world, registry, bossDef, prevPhaseIndex, phaseIndex);
    activateStagedParts(world, bossDef, prevPhaseIndex, phaseIndex, hpScaleBps);
    // The phase-entry hook (duel re-arm, body detach, blast walls, Trophy payouts) must read the phase being entered.
    boss.phaseIndex = phaseIndex;
    applyPhaseTransitionReset(world, registry, bossDef, prevPhase, nextPhase);
    const shift = pushEvent(world.events, 'boss_phase_shift', world.tick);
    if (shift !== null) {
      shift.xFx = boss.x;
      shift.yFx = boss.y;
      shift.value = phaseIndex;
    }
    boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, hpScaleBps);
  } else if (boss.attackTimers.length === 0) {
    // First AI tick of a phase (spawn, or a timer-less phase): arm its clocks once.
    boss.spawnCursor = 0;
    boss.phaseAddsPaid = false;
    armPhaseTimersOnce(boss, at(bossDef.phases, phaseIndex));
  }
  return at(bossDef.phases, phaseIndex);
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
    // syncBoundBossBeams retires closed guns before collisions, keeping live tether anchors.
    slot.shutterOpen = desiredOpen;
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
  const telegraphTicks = resolveT5TelegraphTicks(world, we.telegraphTicks, we.threatTelegraph);
  const cycle = maxInt(telegraphTicks + we.durationTicks + 1, we.intervalTicks);
  const phaseTick = boss.windCycleTick;
  const cycleIdx = divTrunc(phaseTick, cycle);
  const cycleTick = phaseTick % cycle;
  const sign = we.alternating === false ? 1 : (cycleIdx & 1) === 0 ? 1 : -1;
  const forceFx = clampInt(absInt(we.forceFx), 0, MAX_WIND_FORCE_FX) * sign;
  const activeStart = maxInt(0, cycle - we.durationTicks);
  const teleStart = maxInt(0, activeStart - telegraphTicks);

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

/** (f) Multi-edge tethers (S4 Twin-Hull Leviathan Energy Tether is edge 0) between live, tangible parts. */
function stepBossTether(world: WorldState, registry: ContentRegistry, _bossDef: BossDef, phase: BossPhaseDef): void {
  const boss = world.boss;
  const tetherCount = phaseTetherCount(phase);
  if (tetherCount === 0) return;
  const baseIndex = phase.coreAttacks.length + 2 * phase.spawnEvents.length;
  for (let edge = 0; edge < tetherCount; edge++) {
  const timerIndex = baseIndex + edge;
  if (timerIndex >= boss.attackTimers.length) return;

  const tether = phaseTetherAt(phase, edge);
  const slotA = findAliveBossPartSlot(world, tether.partAId);
  const slotB = findAliveBossPartSlot(world, tether.partBId);
  if (slotA === null || slotB === null || enemyIntangible(slotA) || enemyIntangible(slotB)) continue;

  const remaining = at(boss.attackTimers, timerIndex) - 1;
  boss.attackTimers[timerIndex] = remaining;
  if (remaining > 0) continue;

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
      bullet.telegraphTicks = resolveT5TelegraphTicks(world, tether.telegraphTicks, tether.threatTelegraph);
      bullet.beamAngVelAng = 0;
      bullet.maxAgeTicks = maxInt(1, tether.durationTicks);
      emitBossAttackCue(world, slotA.x, slotA.y, 'beam_charge');
    }
  }
  boss.attackTimers[timerIndex] = bossAttackCooldownTicks(world, registry, tether.cooldownTicks);
  }
}

function firstAliveCoreSlot(world: WorldState): EnemySlot | null {
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (slot.active && slot.bossPartId !== null && slot.hpSub > 0 && isBossCoreUid(world.boss, slot.uid)) return slot;
  }
  return null;
}

function stepCoreAttacks(world: WorldState, registry: ContentRegistry, bossDef: BossDef, phase: BossPhaseDef): void {
  const boss = world.boss;
  // Core V2: hull attacks wait while every live core is hidden / submerged.
  if (allCoresIntangible(world)) return;
  // D-017: once a twin is dead its half of the hull is a wreck, so an enraged survivor fires from its own core.
  const survivor = boss.enrageVariant > 0 ? firstAliveCoreSlot(world) : null;
  const originX = survivor === null ? boss.x : survivor.x;
  const originY = survivor === null ? boss.y : survivor.y;
  // Bound beams snap to their source every tick, so the survivor also owns them.
  const originUid = survivor === null ? BOSS_HULL_SOURCE_UID : survivor.uid;
  for (let i = 0; i < phase.coreAttacks.length; i++) {
    const attack = at(phase.coreAttacks, i);
    // D-084 T4: a phase-exclusive attack never fires (and its clock never runs) below its Threat Rank.
    if (attack.minThreatRank !== undefined && world.rules.threatRank < attack.minThreatRank) continue;
    const remaining = at(boss.attackTimers, i) - 1;
    boss.attackTimers[i] = remaining;
    if (remaining <= 0) {
      fireAttack(world, registry, bossDef, originX, originY, attack, originUid);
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
    // Core V2: a hidden / submerged part never fires.
    if (enemyIntangible(slot)) continue;
    // Refit v2 JAM: a jammed part's attack clock runs at its (reduced-duration) `jamScaleBps`; cores never jam.
    if (!isCore && !jamTimerAdvances(world, slot)) continue;
    for (let t = 0; t < slot.attackTimers.length && t < part.attacks.length; t++) {
      const attack = at(part.attacks, t);
      // The duel echo volley rides the crescent finisher (`fireDuelFinisher`); its clock never runs here.
      if (isCore && isDuelEchoAttack(phase, attack)) continue;
      // D-084 T4: a phase-exclusive attack never fires (and its clock never runs) below its Threat Rank.
      if (attack.minThreatRank !== undefined && world.rules.threatRank < attack.minThreatRank) continue;
      const remaining = at(slot.attackTimers, t) - 1;
      slot.attackTimers[t] = remaining;
      if (remaining <= 0) {
        fireAttack(world, registry, bossDef, slot.x, slot.y, attack, slot.uid);
        slot.attackTimers[t] = bossAttackCooldownTicks(world, registry, attack.cooldownTicks);
      }
    }
  }
}
