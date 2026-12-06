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
import type { PlayerState, WorldState } from '@sim/state/world';
import { addFragmentProgress } from './economy';
import { initPathVelocity } from './timeline';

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
const HAZARD_ORB_RADIUS_FX = 640;
const THERMAL_AURA_TICK_INTERVAL = 15;
/** The aura is re-armed every burning tick, so 2 ticks is one tick of slack past a missed refresh. */
const THERMAL_AURA_REFRESH_TICKS = 2;
/** Sentinel for a fully spawned phase spawn event in `boss.attackTimers`. */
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
  const isPractice = world.rules.kind === 'boss_practice';
  const initialPhaseIndex =
    isPractice && world.rules.practicePhase > 1 && bossDef.phases.length > 0
      ? clampInt(world.rules.practicePhase - 1, 0, bossDef.phases.length - 1)
      : 0;
  const initialCoreHpBps =
    initialPhaseIndex > 0 ? at(bossDef.phases, initialPhaseIndex).hpThresholdBps : BPS_ONE;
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

  for (const part of bossDef.parts) {
    const index = allocBossEnemy(world);
    if (index === -1) continue;
    const slot = at(world.pools.enemies, index);
    const scaledHp = scaleBps(part.maxHpSub, hpScaleBps);
    const initialHp =
      part.role === 'core' && initialPhaseIndex > 0
        ? maxInt(1, scaleBps(scaledHp, initialCoreHpBps))
        : scaledHp;
    slot.bossPartId = part.id;
    // The Colossus is a ground siege tank: pilots fly over it without contact death (the
    // thermal flak aura punishes camping) while every player shot still connects.
    slot.layer = 'ground';
    slot.x = boss.x + part.offsetXFx;
    slot.y = boss.y + part.offsetYFx;
    slot.spawnX = slot.x;
    slot.spawnY = slot.y;
    slot.hpSub = initialHp;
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
      boss.coreUids.push(slot.uid);
      boss.coreHpSub = initialHp;
      boss.coreMaxHpSub = scaledHp;
    } else {
      boss.totalHardpoints += 1;
    }
  }
  boss.aliveHardpointsAtTickStart = boss.totalHardpoints;
  boss.destroyedHardpoints = 0;

  if (!isPractice && !world.economy.bankedRewards.reachedBossIds.includes(bossId)) {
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
    // Hold position once the hover line is reached so the sprite stops extrapolating downward.
    if (boss.y >= bossDef.hoverYFx) boss.vy = 0;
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

  const phase = updatePhase(world, registry, bossDef);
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
function updatePhase(world: WorldState, registry: ContentRegistry, bossDef: BossDef): BossPhaseDef {
  const boss = world.boss;
  const coreHpPctBps = divTrunc(boss.coreHpSub * BPS_ONE, maxInt(1, boss.coreMaxHpSub));
  let phaseIndex = 0;
  for (let i = 0; i < bossDef.phases.length; i++) {
    if (at(bossDef.phases, i).hpThresholdBps >= coreHpPctBps) phaseIndex = i;
  }
  if (phaseIndex !== boss.phaseIndex || boss.attackTimers.length === 0) {
    const prevPhaseIndex = boss.phaseIndex;
    if (phaseIndex > prevPhaseIndex + 1) {
      for (let skipped = prevPhaseIndex + 1; skipped < phaseIndex; skipped++) {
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
    boss.phaseIndex = phaseIndex;
    boss.spawnCursor = 0;
    boss.phaseAddsPaid = false;
    boss.attackTimers = initPhaseTimers(at(bossDef.phases, phaseIndex));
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
  slot.y = -event.entryOffsetFx;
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
      if (attack.bulletCount === 1) {
        // A single aimed shot uses the exact normalized velocity instead of the 10-bit angle table.
        const baseAngle = target !== null ? fxAtan2(target.y - y, target.x - x) : ANGLE_DOWN;
        const velocity = target !== null ? fxAimVelocity(target.x - x, target.y - y, attack.bulletSpeedFx) : undefined;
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
  /** Exact velocity; omit to derive it from the 10-bit angle. */
  velocity?: { readonly vx: number; readonly vy: number },
): void {
  const index = allocEnemyBullet(world);
  if (index === -1) return;
  const bullet = at(world.pools.enemyBullets, index);
  bullet.x = x;
  bullet.y = y;
  bullet.vx = velocity === undefined ? fxMul(fxCos(angle), attack.bulletSpeedFx) : velocity.vx;
  bullet.vy = velocity === undefined ? fxMul(fxSin(angle), attack.bulletSpeedFx) : velocity.vy;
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
  if (hazard === null) return;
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
      addFragmentProgress(world, bossDef.fullDismantleFragmentProgress);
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
