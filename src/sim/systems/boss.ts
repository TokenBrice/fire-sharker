/**
 * Sector 1 multi-part boss runtime: spawn, per-tick AI (entry, patrol, phase
 * transitions, core/turret attacks, phase adds, point-blank thermal flak) and
 * end-of-fight settlement (kill precedence over timeout, full-dismantle bonus).
 */
import type {
  BlueprintId,
  BossDef,
  BossId,
  BossPartDef,
  BossPhaseDef,
  ContentRegistry,
  EnemyAttackDef,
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
  clampInt,
  divFloor,
  divTrunc,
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
  type HazardSlot,
} from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';

/* ------------------------------------------------------------------ */
/* Tunables (boss runtime only; content data lives in @content/bosses) */
/* ------------------------------------------------------------------ */

const BOSS_ENTRY_Y_FX = -12_288;
const BOSS_ENTRY_TICKS = 120;
/** Horizontal patrol amplitude: 56 px each side of playfield center. */
const PATROL_AMPLITUDE_FX = 14_336;
/** Angle1024 units advanced per tick: one full sine period every 512 ticks. */
const PATROL_ANG_PER_TICK = 2;
/** Spiral rotation speed for boss spiral patterns (Angle1024 per tick). */
const SPIRAL_ANG_PER_TICK = 7;
const ANGLE_PERIOD = 1024;
const ANGLE_DOWN = 256;
/** Each 100 units of sector fragment progress banks one blueprint fragment. */
const FRAGMENT_PROGRESS_PER_FRAGMENT = 100;
const HAZARD_ORB_RADIUS_FX = 640;
const THERMAL_AURA_TICK_INTERVAL = 15;
/** Sentinel for a fired one-shot phase spawn event in `boss.attackTimers`. */
const SPAWN_EVENT_DONE = -1;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

/* ------------------------------------------------------------------ */
/* Spawn                                                               */
/* ------------------------------------------------------------------ */

export function spawnBoss(world: WorldState, bossId: BossId, registry: ContentRegistry): void {
  const bossDef = registry.bosses[bossId];
  const hpScaleBps = world.mode === 'coop' ? bossDef.coopHpScaleBps : BPS_ONE;
  const boss = world.boss;
  boss.active = true;
  boss.bossId = bossId;
  boss.x = divTrunc(PLAYFIELD_W_FX, 2);
  boss.y = BOSS_ENTRY_Y_FX;
  boss.vx = 0;
  boss.vy = bossDef.entrySpeedFx;
  boss.entryRemainingTicks = BOSS_ENTRY_TICKS;
  boss.elapsedTicks = 0;
  boss.phaseIndex = 0;
  boss.defeated = false;
  boss.timedOut = false;
  boss.fullDismantled = false;
  boss.phaseAddsPaid = false;
  boss.hazardState = 'idle';
  boss.hazardTicks = 0;
  boss.hazardDwellTicks = 0;
  boss.hazardOriginX = boss.x;
  boss.hazardOriginY = boss.y;
  boss.attackTimers = [];
  boss.spawnCursor = 0;
  boss.coreUid = -1;
  boss.coreHpSub = 0;
  boss.coreMaxHpSub = 0;
  boss.totalHardpoints = 0;
  boss.destroyedHardpoints = 0;
  boss.aliveHardpointsAtTickStart = 0;

  for (const part of bossDef.parts) {
    const index = allocBossEnemy(world);
    if (index === -1) continue;
    const slot = at(world.pools.enemies, index);
    const scaledHp = scaleBps(part.maxHpSub, hpScaleBps);
    slot.bossPartId = part.id;
    slot.layer = 'air';
    slot.x = boss.x + part.offsetXFx;
    slot.y = boss.y + part.offsetYFx;
    slot.spawnX = slot.x;
    slot.spawnY = slot.y;
    slot.hpSub = scaledHp;
    slot.maxHpSub = scaledHp;
    slot.armorBps = part.armorBps;
    slot.radiusFx = part.hitboxRadiusFx;
    slot.contactDamageSub = part.contactDamageSub;
    slot.salvageValue = part.salvageReward;
    slot.capacitorValue = part.capacitorValue;
    slot.explosionSize = 'large';
    slot.path = 'straight';
    slot.attackTimers = part.attacks.map((attack) => attack.firstShotDelayTicks);
    if (part.role === 'core') {
      boss.coreUid = slot.uid;
      boss.coreHpSub = scaledHp;
      boss.coreMaxHpSub = scaledHp;
    } else {
      boss.totalHardpoints += 1;
    }
  }
  boss.aliveHardpointsAtTickStart = boss.totalHardpoints;
  boss.destroyedHardpoints = 0;

  if (!world.economy.bankedRewards.reachedBossIds.includes(bossId)) {
    world.economy.bankedRewards.reachedBossIds.push(bossId);
  }
  pushEvent(world.events, 'boss_spawned', world.tick);
}

/* ------------------------------------------------------------------ */
/* Tick-start armor snapshot (Step 6, before bombs or shots)           */
/* ------------------------------------------------------------------ */

export function snapshotBossArmorAtTickStart(world: WorldState): void {
  const boss = world.boss;
  let count = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (slot.active && slot.bossPartId !== null && slot.uid !== boss.coreUid && slot.hpSub > 0) count += 1;
  }
  boss.aliveHardpointsAtTickStart = count;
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
    syncBossParts(world, bossDef);
    return;
  }

  const prevX = boss.x;
  const patrolAngle = (boss.elapsedTicks * PATROL_ANG_PER_TICK) & (ANGLE_PERIOD - 1);
  boss.x = divTrunc(PLAYFIELD_W_FX, 2) + fxMul(fxSin(patrolAngle), PATROL_AMPLITUDE_FX);
  boss.y = bossDef.hoverYFx;
  boss.vx = boss.x - prevX;
  boss.vy = 0;
  syncBossParts(world, bossDef);

  const phase = updatePhase(world, bossDef);
  stepCoreAttacks(world, registry, phase);
  stepTurretAttacks(world, registry, bossDef, phase);
  stepPhaseAdds(world, registry, bossDef, phase);
  stepPointBlankHazard(world, bossDef);
}

function syncBossParts(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (!slot.active || slot.bossPartId === null) continue;
    const part = findPart(bossDef, slot.bossPartId);
    if (part === undefined) continue;
    slot.x = boss.x + part.offsetXFx;
    slot.y = boss.y + part.offsetYFx;
  }
}

function findPart(bossDef: BossDef, partId: BossPartDef['id']): BossPartDef | undefined {
  for (const part of bossDef.parts) {
    if (part.id === partId) return part;
  }
  return undefined;
}

/**
 * Picks the deepest phase whose `hpThresholdBps` still covers the core HP
 * percentage (thresholds are declared in descending order).
 */
function updatePhase(world: WorldState, bossDef: BossDef): BossPhaseDef {
  const boss = world.boss;
  const coreHpPctBps = divTrunc(boss.coreHpSub * BPS_ONE, maxInt(1, boss.coreMaxHpSub));
  let phaseIndex = 0;
  for (let i = 0; i < bossDef.phases.length; i++) {
    if (at(bossDef.phases, i).hpThresholdBps >= coreHpPctBps) phaseIndex = i;
  }
  if (phaseIndex !== boss.phaseIndex || boss.attackTimers.length === 0) {
    boss.phaseIndex = phaseIndex;
    boss.spawnCursor = 0;
    boss.phaseAddsPaid = false;
    boss.attackTimers = initPhaseTimers(at(bossDef.phases, phaseIndex));
  }
  return at(bossDef.phases, phaseIndex);
}

/** `[core attack cooldowns..., one-shot spawn event countdowns...]`. */
function initPhaseTimers(phase: BossPhaseDef): number[] {
  const timers = phase.coreAttacks.map((attack) => attack.firstShotDelayTicks);
  for (const event of phase.spawnEvents) timers.push(event.atTick);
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
      boss.attackTimers[i] = attack.cooldownTicks;
    }
  }
}

function stepTurretAttacks(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  phase: BossPhaseDef,
): void {
  const boss = world.boss;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.uid === boss.coreUid || slot.hpSub <= 0) continue;
    if (!phase.activePartIds.includes(slot.bossPartId)) continue;
    const part = findPart(bossDef, slot.bossPartId);
    if (part === undefined) continue;
    for (let t = 0; t < slot.attackTimers.length && t < part.attacks.length; t++) {
      const remaining = at(slot.attackTimers, t) - 1;
      slot.attackTimers[t] = remaining;
      if (remaining <= 0) {
        const attack = at(part.attacks, t);
        fireAttack(world, registry, slot.x, slot.y, attack, slot.uid);
        slot.attackTimers[t] = attack.cooldownTicks;
      }
    }
  }
}

function stepPhaseAdds(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  phase: BossPhaseDef,
): void {
  const boss = world.boss;
  let allDone = true;
  for (let i = 0; i < phase.spawnEvents.length; i++) {
    const timerIndex = phase.coreAttacks.length + i;
    const remaining = at(boss.attackTimers, timerIndex);
    if (remaining === SPAWN_EVENT_DONE) continue;
    const next = remaining - 1;
    if (next <= 0) {
      spawnPhaseAdds(world, registry, bossDef, at(phase.spawnEvents, i));
      boss.attackTimers[timerIndex] = SPAWN_EVENT_DONE;
    } else {
      boss.attackTimers[timerIndex] = next;
      allDone = false;
    }
  }
  if (allDone) boss.phaseAddsPaid = true;
}

function spawnPhaseAdds(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  event: SpawnEventDef,
): void {
  if (event.coopOnly === true && world.mode !== 'coop') return;
  const def = registry.enemies[event.enemyId];
  const baseX = scaleBps(PLAYFIELD_W_FX, event.xFracBps);
  const stepX = scaleBps(PLAYFIELD_W_FX, event.xStepBps);
  const boss = world.boss;
  for (let i = 0; i < event.count; i++) {
    const index = allocEnemy(world);
    if (index === -1) return;
    const slot = at(world.pools.enemies, index);
    const hp = scaleBps(def.maxHpSub, event.hpScaleBps);
    slot.enemyId = event.enemyId;
    slot.layer = def.layer;
    slot.x = clampInt(baseX + stepX * i, 0, PLAYFIELD_W_FX);
    slot.y = -event.entryOffsetFx;
    slot.spawnX = slot.x;
    slot.spawnY = slot.y;
    slot.hpSub = hp;
    slot.maxHpSub = hp;
    slot.armorBps = def.armorBps;
    slot.radiusFx = def.hitboxRadiusFx;
    slot.contactDamageSub = def.contactDamageSub;
    // Co-op flank escorts and adds past the per-phase cap are worth 0 Salvage.
    slot.coopOnly = event.coopOnly === true;
    slot.salvageValue = slot.coopOnly
      ? 0
      : boss.spawnCursor < bossDef.phaseAddSalvageCap
        ? def.salvageValue
        : 0;
    slot.capacitorValue = def.capacitorValue;
    slot.score = def.score;
    slot.explosionSize = def.explosionSize;
    slot.path = event.path;
    slot.attackTimers = def.attacks.map((attack) => attack.firstShotDelayTicks);
    slot.isBossAdd = true;
    slot.guaranteedDrop = event.guaranteedDrop ?? null;
    if (!slot.coopOnly) boss.spawnCursor += 1;
  }
}

/* ------------------------------------------------------------------ */
/* Bullet emission (self-contained; identical counts in solo and coop) */
/* ------------------------------------------------------------------ */

function nearestAlivePilot(world: WorldState, x: number, y: number): PlayerState | null {
  let best: PlayerState | null = null;
  let bestDistSq = 0;
  for (const pilot of world.players) {
    if (pilot.status !== 'Alive') continue;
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

function fireAttack(
  world: WorldState,
  registry: ContentRegistry,
  x: number,
  y: number,
  attack: EnemyAttackDef,
  sourceUid: number,
): void {
  switch (attack.pattern) {
    case 'aimed': {
      const target = nearestAlivePilot(world, x, y);
      const baseAngle = target !== null ? fxAtan2(target.y - y, target.x - x) : ANGLE_DOWN;
      emitFan(world, registry, x, y, attack, sourceUid, baseAngle);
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
      const baseAngle = (world.tick * SPIRAL_ANG_PER_TICK) & (ANGLE_PERIOD - 1);
      for (let i = 0; i < attack.bulletCount; i++) {
        emitBullet(world, registry, x, y, baseAngle + attack.spreadAng * i, attack, sourceUid);
      }
      break;
    }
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
): void {
  const index = allocEnemyBullet(world);
  if (index === -1) return;
  const bullet = at(world.pools.enemyBullets, index);
  bullet.x = x;
  bullet.y = y;
  bullet.vx = fxMul(fxCos(angle), attack.bulletSpeedFx);
  bullet.vy = fxMul(fxSin(angle), attack.bulletSpeedFx);
  bullet.radiusFx = attack.bulletRadiusFx;
  bullet.damageSub = attack.bulletDamageSub;
  bullet.shape = attack.bulletShape;
  bullet.grazeEligible = attack.grazeEligible;
  bullet.isBoss = true;
  bullet.sourceEnemyUid = sourceUid;
  bullet.angleAng = angle & (ANGLE_PERIOD - 1);
  bullet.maxAgeTicks = maxInt(1, divTrunc(attack.rangeFx, maxInt(1, attack.bulletSpeedFx)));
  if (attack.ordnanceKind !== undefined) {
    const ordnance = registry.ordnance[attack.ordnanceKind];
    if (ordnance !== undefined) {
      bullet.ordnanceKind = ordnance.kind;
      bullet.hpSub = ordnance.hpSub;
      bullet.maxHpSub = ordnance.hpSub;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Anti-camp point-blank thermal flak                                  */
/* ------------------------------------------------------------------ */

function stepPointBlankHazard(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  const hazard = bossDef.pointBlankHazard;
  let pilotInside = false;
  for (const pilot of world.players) {
    if (pilot.status === 'Alive' && fxWithinRadius(pilot.x, pilot.y, boss.x, boss.y, hazard.triggerRadiusFx)) {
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
      if (boss.hazardTicks <= 0) {
        boss.hazardState = 'burning';
        boss.hazardTicks = hazard.burnTicks;
        fireHazardOrbs(world, hazard);
        refreshThermalAura(world, hazard);
      }
      break;
    case 'burning':
      boss.hazardTicks -= 1;
      refreshThermalAura(world, hazard);
      if (boss.hazardTicks <= 0) {
        boss.hazardState = 'cooldown';
        boss.hazardTicks = hazard.cooldownTicks;
      }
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
  aura.remainingTicks = hazard.burnTicks;
  aura.maxTicks = hazard.burnTicks;
}

/* ------------------------------------------------------------------ */
/* Settlement (Step 9 passes 2 & 3)                                    */
/* ------------------------------------------------------------------ */

export function settleBossOutcome(
  world: WorldState,
  registry: ContentRegistry,
  alreadyUnlockedBlueprints: readonly BlueprintId[],
): void {
  const boss = world.boss;
  if (!boss.active || boss.defeated || boss.timedOut) return;
  const bossId = boss.bossId;
  if (bossId === null) return;
  const bossDef = registry.bosses[bossId];

  let coreHpSub = 0;
  let remainingHardpoints = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
    if (slot.uid === boss.coreUid) coreHpSub = slot.hpSub;
    else remainingHardpoints += 1;
  }
  boss.coreHpSub = coreHpSub;

  // Pass 2 — boss kill always wins over the timeout.
  if (boss.coreHpSub <= 0) {
    boss.defeated = true;
    boss.timedOut = false;
    boss.active = false;
    deactivateBossParts(world);
    clearEnemyBullets(world);
    for (const pilot of world.players) {
      if (pilot.status === 'PendingDeathbomb') {
        pilot.status = 'Alive';
        pilot.deathbombWindowTicks = 0;
        pilot.iFrames = maxInt(pilot.iFrames, RESPAWN_IFRAMES_TICKS);
      }
    }
    world.timeline.sectorClearInvuln = true;
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;
    world.economy.currentSectorSalvage += bossDef.salvageReward;
    const firstClear = bossDef.firstClearBlueprintId;
    if (!alreadyUnlockedBlueprints.includes(firstClear) && !world.economy.bankedRewards.newBlueprints.includes(firstClear)) {
      world.economy.bankedRewards.newBlueprints.push(firstClear);
    } else {
      world.economy.currentSectorSalvage += bossDef.duplicateBlueprintSalvage;
    }
    if (remainingHardpoints === 0) {
      boss.fullDismantled = true;
      world.economy.currentSectorSalvage += bossDef.fullDismantleBonusSalvage;
      bankFragmentProgress(world, bossDef.fullDismantleFragmentProgress);
    }
    if (!world.economy.bankedRewards.clearedBossIds.includes(bossId)) {
      world.economy.bankedRewards.clearedBossIds.push(bossId);
    }
    const bd = pushEvent(world.events, 'boss_defeated', world.tick);
    if (bd !== null) {
      bd.xFx = boss.x;
      bd.yFx = boss.y;
      bd.kind = boss.fullDismantled ? 'full_dismantle' : '';
    }
    pushEvent(world.events, 'sector_cleared', world.tick);
    return;
  }

  // Pass 3 — timeout only while the core still stands.
  if (boss.entryRemainingTicks === 0) {
    boss.elapsedTicks += 1;
    if (boss.elapsedTicks >= bossDef.timeoutTicks) {
      boss.timedOut = true;
      boss.defeated = false;
      boss.active = false;
      deactivateBossParts(world);
      clearEnemyBullets(world);
      world.economy.currentSectorSalvage += bossDef.timeoutSalvageReward;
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

function bankFragmentProgress(world: WorldState, progress: number): void {
  const economy = world.economy;
  economy.currentSectorFragmentProgress += progress;
  const fragments = divFloor(economy.currentSectorFragmentProgress, FRAGMENT_PROGRESS_PER_FRAGMENT);
  if (fragments > 0) {
    // `blueprintFragments` is readonly on the persisted rewards type; banking mutates it in place.
    (economy.bankedRewards as { blueprintFragments: number }).blueprintFragments += fragments;
    economy.currentSectorFragmentProgress -= fragments * FRAGMENT_PROGRESS_PER_FRAGMENT;
  }
}
