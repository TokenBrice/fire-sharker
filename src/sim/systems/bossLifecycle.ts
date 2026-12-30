/**
 * Boss encounter lifecycle: spawn and HP scaling, phase-entry hooks, form swaps, part regrowth and end-of-fight
 * settlement (kill precedence over timeout, full-dismantle & D1/D4 hooks). Settlement swaps forms, which respawns parts
 * and re-enters a phase, so they stay in one module.
 */
import type {
  BossDef,
  BossId,
  BossPartDef,
  BossPartId,
  BossPhaseDef,
  BossTetherAttackDef,
  ContentRegistry,
  DuelAiDef,
} from '@content/types';
import {
  ARCADE_PURE_BOSS_HP_BPS,
  BOSS_DEATH_HITSTOP_TICKS,
  BOSS_HULL_SOURCE_UID,
  BOSS_MAX_BODIES,
  BOSS_RESERVED_SLOTS,
  BOSS_TRAIL_SAMPLES,
  BPS_ONE,
  COOP_BOSS_HP_SCALE_BPS,
  DEFAULT_BOSS_HP_MULT_BPS,
  DUEL_LAG_MAX_TICKS,
  PLAYFIELD_W_FX,
  RESPAWN_IFRAMES_TICKS,
  SECTOR_CLEAR_GRACE_TICKS,
  TICK_NEVER,
} from '@sim/constants';
import { clampInt, divTrunc, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocBossEnemy, freeSlot, nextLiveBullet } from '@sim/state/pools';
import { trophyBoonMagnitude } from '@sim/state/pilotStats';
import { BOSS_DUEL_STATE, type BossRuntimeState, type WorldState } from '@sim/state/world';
import { grantFullBombFractionFragments } from './capacitor';
import { addScore, awardExtend } from './economy';
import { cancelBeamsForSource } from './enemies';
import { grantFullDismantleReroll } from './refitOffer';
import { grantFullDismantleTrophies } from './progression';
import { nearestAlivePilot, retireHeldOrdnanceOf } from './simQueries';
import { clearSolidWalls, spawnSolidWall } from './stageMechanics';
import { threatRankDef } from './threat';
import {
  activeBossPhase,
  bossPartDefIndex,
  emitBossAttackCue,
  findAliveBossPartSlot,
  isBossCoreUid,
  partForm,
  partPosition,
  partPresenceAt,
  seedBossEntryTrail,
  snapshotBossArmorAtTickStart,
  solvePartPose,
  syncBossParts,
} from './bossRig';
import { initSummonTimers, releaseThermalAura } from './bossAttacks';

/* ------------------------------------------------------------------ */
/* Tunables (boss runtime only; content data lives in @content/bosses) */
/* ------------------------------------------------------------------ */

const BOSS_ENTRY_Y_FX = -12_288;
const BOSS_ENTRY_TICKS = 120;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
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

/* ------------------------------------------------------------------ */
/* Core V2 forms (c): sequential HP pools with a hull / part swap      */
/* ------------------------------------------------------------------ */

const FORM_STARTS_CACHE = new WeakMap<BossDef, readonly number[]>();

/** `forms[f]` owns `BossDef.phases[starts[f] .. starts[f] + phaseCount)`; `[0]` for a form-less boss. */
function formPhaseStarts(bossDef: BossDef): readonly number[] {
  let starts = FORM_STARTS_CACHE.get(bossDef);
  if (starts === undefined) {
    const forms = bossDef.forms;
    if (forms === undefined || forms.length === 0) {
      starts = [0];
    } else {
      const out = [0];
      for (const form of forms) out.push((out[out.length - 1] as number) + maxInt(0, form.phaseCount));
      starts = out;
    }
    FORM_STARTS_CACHE.set(bossDef, starts);
  }
  return starts;
}

/** Index of the form owning `phaseIndex` (the last form once past its phases). */
function formIndexOfPhase(bossDef: BossDef, phaseIndex: number): number {
  const starts = formPhaseStarts(bossDef);
  let form = 0;
  for (let f = 0; f + 1 < starts.length; f++) {
    if (at(starts, f) <= phaseIndex) form = f;
  }
  return form;
}

function bossFormCount(bossDef: BossDef): number {
  return bossDef.forms === undefined || bossDef.forms.length === 0 ? 1 : bossDef.forms.length;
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

export function bossHpScaleBps(world: WorldState, bossDef: BossDef, registry: ContentRegistry): number {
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
    slot.maxHpSub = maxInt(1, divTrunc(slot.maxHpSub * BPS_ONE, COOP_BOSS_HP_SCALE_BPS));
    slot.hpSub = clampInt(divTrunc(slot.hpSub * BPS_ONE, COOP_BOSS_HP_SCALE_BPS), 1, slot.maxHpSub);
  }
  boss.coopSoloRescaled = true;
  boss.coreMaxHpSub = maxInt(1, divTrunc(boss.coreMaxHpSub * BPS_ONE, COOP_BOSS_HP_SCALE_BPS));
  boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, bossHpScaleBps(world, bossDef, registry));
  return true;
}
const FORM_PHASE_RANGE = { start: 0, end: 0 };

export function spawnBossPart(
  world: WorldState,
  bossDef: BossDef,
  part: BossPartDef,
  hpScaleBps: number,
  coreHpScaleBps: number,
  /** A regrown hardpoint re-occupies a slot it already holds in the hardpoint tally (never a new one). */
  isRegrow = false,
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
  // Core V2 rig fields: altitude override, pose / track state and the always-live presence.
  slot.layerOverride = part.layerOverride ?? null;
  slot.blocksShots = part.blocksShots === true;
  slot.trackS = part.pose?.trackOffsetFx ?? 0;
  slot.trackRunaway = false;
  slot.poseAngle1024 = part.pose?.angle1024 ?? 0;
  if (part.role === 'core') {
    if (boss.coreUid < 0) boss.coreUid = slot.uid;
    boss.coreUids.push(slot.uid);
  } else if (isRegrow) {
    // The tally counts authored hardpoints once: a regrown part un-destroys its slot instead of adding a new one.
    boss.destroyedHardpoints = maxInt(0, boss.destroyedHardpoints - 1);
  } else {
    boss.totalHardpoints += 1;
  }
  return true;
}

/**
 * Total core HP across all living spawned cores plus still-dormant cores (`activeFromPhase > phaseIndex`),
 * so `parts_destroyed` bosses with a Phase-3 core report 100% core HP until the core actually unfolds.
 */
export function computeTotalCoreHpSub(world: WorldState, bossDef: BossDef, hpScaleBps: number): number {
  const boss = world.boss;
  let hp = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (slot.active && slot.bossPartId !== null && isBossCoreUid(boss, slot.uid) && slot.hpSub > 0) {
      hp += slot.hpSub;
    }
  }
  for (const part of bossDef.parts) {
    if (part.role !== 'core') continue;
    const form = partForm(bossDef, part);
    // A later form's cores are still to come at full HP; the active form's dormant cores keep their staged HP.
    if (form > boss.formIndex || (form === boss.formIndex && (part.activeFromPhase ?? 0) > boss.phaseIndex)) {
      hp += scaleBps(part.maxHpSub, hpScaleBps);
    }
  }
  // Rounding future forms at solo scale can exceed the rescaled aggregate by a few units.
  return minInt(hp, boss.coreMaxHpSub);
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
  initBossRig(world, registry, bossDef, initialPhaseIndex);
  seedBossEntryTrail(world, bossDef);

  let totalCoreMaxHpSub = 0;
  let currentFormCoreHpSub = 0;
  let futureFormCoreHpSub = 0;
  const initialPhaseDef = bossDef.phases[initialPhaseIndex];
  for (const part of bossDef.parts) {
    if (part.role !== 'core') continue;
    const scaledHp = scaleBps(part.maxHpSub, hpScaleBps);
    totalCoreMaxHpSub += scaledHp;
    const form = partForm(bossDef, part);
    if (form > boss.formIndex) futureFormCoreHpSub += scaledHp;
    else if (form === boss.formIndex) currentFormCoreHpSub += scaledHp;
  }
  // Boss Practice: a phase's `hpThresholdBps` is a fraction of the whole multi-form bar, so the active form's
  // cores start at that share minus the future forms' full pools (never the aggregate fraction applied twice).
  // A form-less boss owns the whole bar, so its threshold is already its own HP fraction.
  let initialCoreHpBps = BPS_ONE;
  if (bossDef.phaseTrigger === 'core_hp' && initialPhaseIndex > 0) {
    const thresholdBps = at(bossDef.phases, initialPhaseIndex).hpThresholdBps;
    const thresholdHpSub = scaleBps(totalCoreMaxHpSub, thresholdBps);
    initialCoreHpBps =
      boss.formCount <= 1 || currentFormCoreHpSub <= 0
        ? thresholdBps
        : clampInt(divTrunc((thresholdHpSub - futureFormCoreHpSub) * BPS_ONE, currentFormCoreHpSub), 0, BPS_ONE);
  }
  for (const part of bossDef.parts) {
    const activationPhase = part.activeFromPhase ?? 0;
    if (activationPhase > initialPhaseIndex) continue;
    if (partForm(bossDef, part) !== boss.formIndex) continue;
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
  onPhaseEntered(world, registry, bossDef, initialPhaseIndex, false);

  if (world.rules.rewardsEnabled && !isPractice && !world.economy.bankedRewards.reachedBossIds.includes(bossId)) {
    world.economy.bankedRewards.reachedBossIds.push(bossId);
  }
  pushEvent(world.events, 'boss_spawned', world.tick);
}

/**
 * `[phaseStart, phaseEnd]`: the active form's contiguous slice of the concatenated `phases` table. Only
 * `advanceBossForm` crosses from one form's slice into the next.
 */
export function activeFormPhaseRange(bossDef: BossDef, formIndex: number): { readonly start: number; readonly end: number } {
  const starts = formPhaseStarts(bossDef);
  const start = at(starts, clampInt(formIndex, 0, starts.length - 1)) as number;
  const end = formIndex + 1 < starts.length ? (at(starts, formIndex + 1) as number) - 1 : bossDef.phases.length - 1;
  FORM_PHASE_RANGE.start = start;
  FORM_PHASE_RANGE.end = end;
  return FORM_PHASE_RANGE;
}

/** `[core attack cooldowns..., (spawn countdown, adds remaining) per phase spawn event..., optional tether cooldown]`. */
export function initPhaseTimers(phase: BossPhaseDef): number[] {
  const timers = phase.coreAttacks.map((attack) => attack.firstShotDelayTicks);
  for (const event of phase.spawnEvents) timers.push(event.atTick, event.count);
  const tetherCount = phaseTetherCount(phase);
  for (let i = 0; i < tetherCount; i++) {
    timers.push(maxInt(1, divTrunc(phaseTetherAt(phase, i).cooldownTicks, 3)));
  }
  return timers;
}

/** (f) Multi-edge tethers: the legacy single `tetherAttack` is edge 0, `tethers[]` follow. */
export function phaseTetherCount(phase: BossPhaseDef): number {
  return (phase.tetherAttack !== undefined ? 1 : 0) + (phase.tethers?.length ?? 0);
}

export function phaseTetherAt(phase: BossPhaseDef, index: number): BossTetherAttackDef {
  if (phase.tetherAttack !== undefined) {
    if (index === 0) return phase.tetherAttack;
    return at(phase.tethers as readonly BossTetherAttackDef[], index - 1);
  }
  return at(phase.tethers as readonly BossTetherAttackDef[], index);
}

/** Sovereign Trophy guard charges are strictly per boss fight: none carry past the fight's outcome. */
function clearTrophyGuardUses(world: WorldState): void {
  for (const p of world.players) p.trophyGuardUses = 0;
}

/**
 * A pilot frozen in the deathbomb window when the clock runs out can no longer bomb: they return to `Alive` before
 * the guard charges are cleared. A fatal hit forgiven by timeout always voids the no-hit clear; an available
 * Sovereign guard is also spent on the hit.
 */
function rescuePendingPilotsOnTimeout(world: WorldState): void {
  for (const p of world.players) {
    if (p.status !== 'PendingDeathbomb') continue;
    p.status = 'Alive';
    p.deathbombWindowTicks = 0;
    p.iFrames = maxInt(p.iFrames, RESPAWN_IFRAMES_TICKS);
    world.timeline.sectorNoHitValid = false;
    if (p.trophyGuardUses <= 0) continue;
    p.trophyGuardUses -= 1;
    const guard = pushEvent(world.events, 'shield_shatter', world.tick, p.pilot);
    if (guard !== null) {
      guard.xFx = p.x;
      guard.yFx = p.y;
      guard.kind = 'sovereign_guard';
    }
  }
}

/** Full boss-outcome arena cleanup: beams, boss adds, boss hazards, wind, and Cryo chill. */
function cleanupBossEncounterArena(world: WorldState): void {
  const bullets = world.pools.enemyBullets;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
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
  // Core V2: the fight's blast walls fall with it and the duel state machine stands down.
  clearSolidWalls(world, BOSS_HULL_SOURCE_UID);
  world.boss.duelState = BOSS_DUEL_STATE.IDLE;
  world.boss.duelPunishTicks = 0;
  world.boss.duelPunishMultBps = BPS_ONE;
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
  let laterFormCoreHpSub = 0;
  let dormantHardpoints = 0;
  for (const part of bossDef.parts) {
    const form = partForm(bossDef, part);
    if (part.role !== 'core') {
      if (form === boss.formIndex && (part.activeFromPhase ?? 0) > boss.phaseIndex) dormantHardpoints += 1;
      continue;
    }
    // (c) A later form's cores stand at full HP until their form swaps in; earlier forms are spent.
    if (form > boss.formIndex) {
      laterFormCoreHpSub += scaleBps(part.maxHpSub, hpScaleBps);
      continue;
    }
    if (form < boss.formIndex) continue;
    totalCoreDefs += 1;
    if ((part.activeFromPhase ?? 0) > boss.phaseIndex) {
      dormantCoreHpSub += scaleBps(part.maxHpSub, hpScaleBps);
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
  boss.coreHpSub = minInt(boss.coreMaxHpSub, liveCoreHpSub + dormantCoreHpSub + laterFormCoreHpSub);
  if (firstAliveCoreUid >= 0) boss.coreUid = firstAliveCoreUid;

  const allCoresSpawned = totalCoreDefs > 0 && boss.coreUids.length >= totalCoreDefs && dormantCoreHpSub === 0;

  // (c) Sequential forms: the spent form swaps out for the next one; only the final form's cores end the fight.
  if (allCoresSpawned && !anyCoreAlive && boss.formIndex + 1 < boss.formCount) {
    advanceBossForm(world, registry, bossDef);
    return;
  }

  // Pass 2 — boss defeat (ALL role:'core' parts dead) always outranks timeout.
  if (allCoresSpawned && !anyCoreAlive) {
    boss.defeated = true;
    boss.timedOut = false;
    boss.active = false;
    world.hitStopTicks = maxInt(world.hitStopTicks, BOSS_DEATH_HITSTOP_TICKS); // v0.8 D6
    cleanupBossEncounterArena(world);
    clearTrophyGuardUses(world);
    for (const pilot of world.players) {
      if (pilot.status === 'PendingDeathbomb') {
        pilot.status = 'Alive';
        pilot.deathbombWindowTicks = 0;
        pilot.iFrames = maxInt(pilot.iFrames, RESPAWN_IFRAMES_TICKS);
        // The death is forgiven, the hit is not (as on a timeout).
        world.timeline.sectorNoHitValid = false;
      }
    }
    world.timeline.sectorClearInvuln = true;
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;

    addScore(world, bossDef.scoreReward, registry);

    // Full Dismantle: every non-core hardpoint across all armorGroups destroyed on/before final core death.
    // A hardpoint that left the field alive (runaway rail car, hull swap) forfeits it (`BossRuntimeState.escaped`),
    // and so does one a burst kill never let unfold (`activeFromPhase` still ahead).
    if (boss.totalHardpoints > 0 && remainingHardpoints === 0 && dormantHardpoints === 0 && !boss.escaped) {
      boss.fullDismantled = true;
      if (world.rules.rewardsEnabled) {
        world.economy.fullDismantles += 1;
        addScore(world, bossDef.fullDismantleBonusScore, registry);
        // D-083: the boss's Trophy Boon is auto-granted to every pilot still in the sortie.
        grantFullDismantleTrophies(world, registry, bossId);
      }
      // Team credit: +1 Module reroll (cap 3) for every eligible pilot; 0 in Arcade Pure.
      grantFullDismantleReroll(world);
    }

    if (world.rules.rewardsEnabled) {
      // D4: Drop-In records reachedBossIds only (never clearedBossIds); Campaign banks the clear for the profile.
      if (world.rules.runKind === 'campaign' && !world.economy.bankedRewards.clearedBossIds.includes(bossId)) {
        world.economy.bankedRewards.clearedBossIds.push(bossId);
      }
      // D1: the shared two-Extend cap applies to boss rewards. Practice pays none.
      if (bossDef.extendOnDefeat) awardExtend(world, 0);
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

  // Pass 3 — timeout only while at least one core still stands (or remains dormant).
  if (boss.entryRemainingTicks === 0) {
    boss.elapsedTicks += 1;
    if (boss.elapsedTicks >= bossDef.timeoutTicks) {
      boss.timedOut = true;
      boss.defeated = false;
      boss.active = false;
      cleanupBossEncounterArena(world);
      rescuePendingPilotsOnTimeout(world);
      clearTrophyGuardUses(world);
      addScore(world, bossDef.timeoutScoreReward, registry);
      world.timeline.sectorClearInvuln = true;
      world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;
      pushEvent(world.events, 'sector_cleared', world.tick);
    }
  }
}

/**
 * Resets every Boss Rig v2 structure for a fresh fight and sizes the per-part tables from the boss def:
 * forms, bodies, the trail ring, the virtual pose table, regrowth timers, the duel state machine and the
 * Sovereign Trophy guard charges.
 */
function initBossRig(world: WorldState, registry: ContentRegistry, bossDef: BossDef, initialPhaseIndex: number): void {
  const boss = world.boss;
  boss.formCount = bossFormCount(bossDef);
  boss.formIndex = clampInt(formIndexOfPhase(bossDef, initialPhaseIndex), 0, boss.formCount - 1);
  boss.phaseTicks = 0;
  boss.escaped = false;
  boss.bodyXFx = [];
  boss.bodyYFx = [];
  boss.bodyAng1024 = [];
  const bodyCount = clampInt(1 + (bossDef.bodies?.length ?? 0), 1, BOSS_MAX_BODIES);
  for (let i = 0; i < bodyCount; i++) {
    boss.bodyXFx.push(boss.x);
    boss.bodyYFx.push(boss.y);
    boss.bodyAng1024.push(0);
  }
  boss.bodyDetachedMask = 0;
  if (boss.trailXFx.length !== BOSS_TRAIL_SAMPLES || boss.trailYFx.length !== BOSS_TRAIL_SAMPLES) {
    boss.trailXFx = [];
    boss.trailYFx = [];
    for (let i = 0; i < BOSS_TRAIL_SAMPLES; i++) {
      boss.trailXFx.push(boss.x);
      boss.trailYFx.push(boss.y);
    }
  } else {
    for (let i = 0; i < BOSS_TRAIL_SAMPLES; i++) {
      boss.trailXFx[i] = boss.x;
      boss.trailYFx[i] = boss.y;
    }
  }
  boss.trailHead = 0;
  boss.trailResidualFx = 0;
  boss.poseXFx = [];
  boss.poseYFx = [];
  boss.poseAngle1024 = [];
  boss.regrowTimers = [];
  for (const part of bossDef.parts) {
    boss.poseXFx.push(boss.x);
    boss.poseYFx.push(boss.y);
    boss.poseAngle1024.push(part.pose?.angle1024 ?? 0);
    boss.regrowTimers.push(0);
  }
  boss.duelState = BOSS_DUEL_STATE.IDLE;
  boss.duelTimer = 0;
  boss.duelCombo = 0;
  boss.duelTargetPilot = -1;
  boss.duelLockXFx = 0;
  boss.duelLockYFx = 0;
  boss.duelLockAng = 0;
  boss.duelPunishTicks = 0;
  boss.duelPunishMultBps = BPS_ONE;
  boss.duelLagXFx = [];
  boss.duelLagHead = 0;
  // Sovereign Trophy: one (two under Synergy Overclock) negated fatal hits per boss fight.
  const sovereign = registry.trophyBoons.trophy_sovereign;
  for (const p of world.players) {
    const fighting = p.active && p.status !== 'SittingOut' && p.status !== 'Eliminated';
    p.trophyGuardUses = fighting ? trophyBoonMagnitude(p, sovereign.bit, sovereign) : 0;
  }
}

function initDuelAi(world: WorldState, duel: DuelAiDef): void {
  const boss = world.boss;
  const target = nearestAlivePilot(world, boss.x, boss.y);
  const lagTicks = clampInt(duel.lagTicks, 1, DUEL_LAG_MAX_TICKS);
  boss.duelLagXFx = [];
  for (let i = 0; i < lagTicks; i++) boss.duelLagXFx.push(target === null ? boss.x : target.x);
  boss.duelLagHead = 0;
  boss.duelState = BOSS_DUEL_STATE.STRAFE;
  boss.duelTimer = maxInt(1, duel.strafeTicks);
  boss.duelCombo = 0;
  boss.duelTargetPilot = target === null ? -1 : target.pilot;
  boss.duelPunishTicks = 0;
  boss.duelPunishMultBps = BPS_ONE;
}

/** Marks every listed body (index >= 1) as detached. */
function detachBossBodies(boss: BossRuntimeState, bodyDetach: readonly number[] | undefined): void {
  if (bodyDetach === undefined) return;
  for (const index of bodyDetach) {
    if (index >= 1 && index < boss.bodyXFx.length) boss.bodyDetachedMask |= 1 << index;
  }
}

/**
 * Phase-entry hook (spawn, phase shift, enrage, form swap): resets the phase clock, swaps the phase's solid
 * blast walls in, detaches bodies, (re)arms `duel_ai`, and pays the Rail Feast Trophy when `isTransition` (a live
 * phase shift, enrage or form swap; never the phase a fight spawns into).
 */
export function onPhaseEntered(world: WorldState, registry: ContentRegistry, bossDef: BossDef, phaseIndex: number, isTransition: boolean): void {
  const boss = world.boss;
  const phase = activeBossPhase(boss, bossDef);
  boss.phaseTicks = 0;
  clearSolidWalls(world, BOSS_HULL_SOURCE_UID);
  if (phase.solidWalls !== undefined) {
    for (const wall of phase.solidWalls) spawnSolidWall(world, wall, BOSS_HULL_SOURCE_UID);
  }
  // Every `bodyDetach` from the form's opening phase through the one being entered applies, so Boss Practice P3
  // (or a burst that skips P2 outright) still releases the bodies the skipped phases uncoupled.
  const formRange = activeFormPhaseRange(bossDef, boss.formIndex);
  for (let p = formRange.start; p <= phaseIndex; p++) {
    detachBossBodies(boss, at(bossDef.phases, p).bodyDetach);
  }
  // An enrage phase sits outside `phases[]`; its own detach list applies on top of the phases it was reached from.
  detachBossBodies(boss, phase.bodyDetach);
  if (phase.duel !== undefined) {
    initDuelAi(world, phase.duel);
  } else {
    boss.duelState = BOSS_DUEL_STATE.IDLE;
    boss.duelPunishTicks = 0;
    boss.duelPunishMultBps = BPS_ONE;
  }
  // Rail Feast Trophy: every boss phase / form shift mints bomb fragments for the pilots who hold it.
  if (isTransition) {
    const feast = registry.trophyBoons.trophy_rail_feast;
    for (const p of world.players) {
      const bps = trophyBoonMagnitude(p, feast.bit, feast);
      if (bps > 0 && p.active && p.status === 'Alive') {
        grantFullBombFractionFragments(world, p, bps);
      }
    }
  }
}

/**
 * (c) Form swap: the spent form's parts leave with it (a live hardpoint forfeits Full Dismantle), the next form's
 * parts spawn at full HP and its first phase begins. Every hull-bound and old-form beam, held mine, blast wall
 * and thermal hazard goes with the spent form, and the new form's opening phase is armed exactly once.
 */
function advanceBossForm(world: WorldState, registry: ContentRegistry, bossDef: BossDef): void {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  cancelBeamsForSource(world, BOSS_HULL_SOURCE_UID);
  releaseThermalAura(world);
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (!slot.active || slot.bossPartId === null) continue;
    const live = slot.hpSub > 0;
    if (live && !isBossCoreUid(boss, slot.uid)) boss.escaped = true;
    cancelBeamsForSource(world, slot.uid);
    if (slot.grabHeldBulletUid >= 0) retireHeldOrdnanceOf(world, slot.uid);
    if (live) {
      const ev = pushEvent(world.events, 'enemy_destroyed', world.tick);
      if (ev !== null) {
        ev.size = 'large';
        ev.kind = 'form_swap';
        ev.xFx = slot.x;
        ev.yFx = slot.y;
      }
    }
    freeSlot(enemies, i);
  }
  clearSolidWalls(world, BOSS_HULL_SOURCE_UID);
  boss.formIndex += 1;
  const starts = formPhaseStarts(bossDef);
  boss.phaseIndex = boss.formIndex < starts.length ? (at(starts, boss.formIndex) as number) : bossDef.phases.length - 1;
  boss.coreUid = -1;
  boss.coreUids = [];
  boss.attackTimers = [];
  boss.summonTimers = [];
  boss.spawnCursor = 0;
  boss.phaseAddsPaid = false;
  boss.enrageVariant = 0;
  boss.shutterCycleTick = 0;
  boss.windForceFx = 0;
  boss.windTelegraphTicks = 0;
  boss.windActiveTicks = 0;
  boss.windCycleTick = 0;
  boss.hazardState = 'idle';
  boss.hazardTicks = 0;
  boss.hazardDwellTicks = 0;
  boss.motionState = { waypointIndex: 0, dwellTicks: 0, phaseAng: 0 };
  // The spent form's detached bodies and pending regrowths go with it; `onPhaseEntered` detaches the new form's own.
  boss.bodyDetachedMask = 0;
  boss.regrowTimers.fill(0);
  boss.duelPunishTicks = 0;
  boss.duelPunishMultBps = BPS_ONE;
  const hpScaleBps = bossHpScaleBps(world, bossDef, registry);
  for (const part of bossDef.parts) {
    if (partForm(bossDef, part) !== boss.formIndex) continue;
    if ((part.activeFromPhase ?? 0) > boss.phaseIndex) continue;
    spawnBossPart(world, bossDef, part, hpScaleBps, BPS_ONE);
  }
  // The opening phase is armed here; `updatePhase` never re-seeds a clock that is already running.
  boss.attackTimers = initPhaseTimers(at(bossDef.phases, boss.phaseIndex));
  boss.summonTimers = initSummonTimers(at(bossDef.phases, boss.phaseIndex));
  boss.coreHpSub = computeTotalCoreHpSub(world, bossDef, hpScaleBps);
  snapshotBossArmorAtTickStart(world);
  onPhaseEntered(world, registry, bossDef, boss.phaseIndex, true);
  syncBossParts(world, bossDef);
  const shift = pushEvent(world.events, 'boss_phase_shift', world.tick);
  if (shift !== null) {
    shift.xFx = boss.x;
    shift.yFx = boss.y;
    shift.value = boss.formIndex;
    shift.kind = 'form';
  }
}

/** (f) Part regrowth: a broken part comes back after `delayTicks` while its `parentPartId` pump lives. */
export function stepPartRegrowth(world: WorldState, registry: ContentRegistry, bossDef: BossDef): void {
  const boss = world.boss;
  const timers = boss.regrowTimers;
  if (timers.length !== bossDef.parts.length) return;
  let any = false;
  for (let i = 0; i < timers.length; i++) {
    if (at(timers, i) > 0) {
      any = true;
      break;
    }
  }
  if (!any) return;
  const hpScaleBps = bossHpScaleBps(world, bossDef, registry);
  for (let i = 0; i < timers.length; i++) {
    if (at(timers, i) <= 0) continue;
    const part = at(bossDef.parts, i) as BossPartDef;
    const regrow = part.regrow;
    if (regrow === undefined) {
      timers[i] = 0;
      continue;
    }
    // Snipe the pump first and the part stays broken.
    if (findAliveBossPartSlot(world, regrow.parentPartId) === null) {
      timers[i] = 0;
      continue;
    }
    const remaining = at(timers, i) - 1;
    timers[i] = remaining;
    if (remaining > 0) continue;
    if (findAliveBossPartSlot(world, part.id) !== null || boss.formIndex !== partForm(bossDef, part)) continue;
    spawnBossPart(world, bossDef, part, hpScaleBps, BPS_ONE, true);
    const slot = findAliveBossPartSlot(world, part.id);
    if (slot !== null) {
      slot.hpSub = maxInt(1, scaleBps(slot.maxHpSub, clampInt(regrow.hpBps, 0, BPS_ONE)));
      // Solve the pose and presence on the regrow tick itself: an orbiter reappears on its orbit (never at the
      // legacy spawn offset for a tick) and a regrown part that lands inside its submerged window is already intangible.
      solvePartPose(world, bossDef, i, part, slot);
      if (part.presence !== undefined) {
        const state = partPresenceAt(boss, part.presence);
        slot.bossPresence = state.presence;
        slot.submergedState = state.submerged;
      }
      emitBossAttackCue(world, slot.x, slot.y, 'part_regrow');
    }
  }
}

/** (f) A hardpoint with `regrow` starts its regrowth countdown when it breaks (`combat.ts` kill settlement). */
export function armBossPartRegrowth(world: WorldState, registry: ContentRegistry, partId: BossPartId): void {
  const boss = world.boss;
  if (boss.bossId === null) return;
  const bossDef = registry.bosses[boss.bossId];
  const index = bossPartDefIndex(bossDef, partId);
  if (index < 0 || boss.regrowTimers.length !== bossDef.parts.length) return;
  const regrow = (at(bossDef.parts, index) as BossPartDef).regrow;
  if (regrow === undefined) return;
  boss.regrowTimers[index] = maxInt(1, regrow.delayTicks);
}
