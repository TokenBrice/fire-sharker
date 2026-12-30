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
  BossPoseDef,
  BossPresenceCycleDef,
  BossTelegraphTightenDef,
  BossTetherAttackDef,
  BossTrackPointDef,
  ContentRegistry,
  DuelAiDef,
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
  BOSS_MAX_BODIES,
  BOSS_PATH_MAX_STEP_FX,
  BOSS_RESERVED_SLOTS,
  BOSS_TRAIL_SAMPLES,
  BOSS_TRAIL_SAMPLE_FX,
  BPS_ONE,
  COOP_BOSS_HP_SCALE_BPS,
  DEFAULT_BOSS_HP_MULT_BPS,
  DUEL_LAG_MAX_TICKS,
  FX_SCALE,
  MAX_WIND_FORCE_FX,
  MIN_TELEGRAPH_TICKS_T5,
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
  type FxVec2,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import {
  allocBossEnemy,
  allocEnemy,
  allocEnemyBullet,
  allocHazard,
  enemyIntangible,
  freeSlot,
  nextLiveBullet,
  type EnemyBulletSlot,
  type EnemySlot,
  type HazardSlot,
} from '@sim/state/pools';
import { trophyBoonMagnitude } from '@sim/state/pilotStats';
import { BOSS_DUEL_STATE, type BossRuntimeState, type PlayerState, type WorldState } from '@sim/state/world';
import { grantFullBombFractionFragments } from './capacitor';
import { addScore, awardExtend } from './economy';
import {
  STRAFE_Y_FX,
  attackBaseTelegraphTicks,
  cancelBeamsForSource,
  computeBeamMaxAgeTicks,
  populateBeamFields,
  resolveAttackTelegraphTicks,
} from './enemies';
import { jamTimerAdvances } from './overhaulCore';
import { grantFullDismantleReroll } from './refitOffer';
import { grantFullDismantleTrophies } from './progression';
import { clearSolidWalls, spawnSolidWall } from './stageMechanics';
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
/** Core V2 duel AI: a 120° crescent sweep in Angle1024 units. */
const DUEL_CRESCENT_SWEEP_ANG = 341;
/** Core V2 duel AI: hold after the crescent / mirror volley before the next strafe. */
const DUEL_CRESCENT_HOLD_TICKS = 36;
/** Core V2 `track_path`: runaway rail cars outspeed their coupled cruise by this multiple once uncoupled. */
const TRACK_RUNAWAY_SPEED_MULT = 2;
/** D-084 T3 break-revenge point-blank backstop: no volley while an alive pilot sits closer than 48 px to the break. */
const BOSS_BREAK_REVENGE_MIN_DIST_FX = 12_288;
/** D-084 T5 chaining part-break: the secondary burst detonates this many ticks after the break (telegraph ring). */
const BREAK_CHAIN_BURST_DELAY_TICKS = 30;
/** D-084 T5 chaining part-break: detonation ring radius (24 px) and its fragment linger after the burst. */
const BREAK_CHAIN_BURST_RADIUS_FX = 6_144;
const BREAK_CHAIN_BURST_LINGER_TICKS = 12;
/** Floor for an independent body's travel toward its target (2 px/t), so a slow `speedFx` never crawls off its dock. */
const MIN_DETACHED_BODY_STEP_FX = 512;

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

/* ------------------------------------------------------------------ */
/* Core V2 forms (c): sequential HP pools with a hull / part swap      */
/* ------------------------------------------------------------------ */

const FORM_STARTS_CACHE = new WeakMap<BossDef, readonly number[]>();
const PART_FORM_CACHE = new WeakMap<BossDef, ReadonlyMap<BossPartId, number>>();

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

/** Form a part belongs to (0 for a form-less boss; -1 when no form lists it, so it never spawns). */
export function partForm(bossDef: BossDef, part: BossPartDef): number {
  let forms = PART_FORM_CACHE.get(bossDef);
  if (forms === undefined) {
    const map = new Map<BossPartId, number>();
    const listed = bossDef.forms;
    if (listed !== undefined && listed.length > 0) {
      for (let f = 0; f < listed.length; f++) {
        for (const id of (at(listed, f) as { readonly partIds: readonly BossPartId[] }).partIds) map.set(id, f);
      }
    } else {
      for (const part of bossDef.parts) map.set(part.id, 0);
    }
    forms = map;
    PART_FORM_CACHE.set(bossDef, forms);
  }
  return forms.get(part.id) ?? -1;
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
    slot.maxHpSub = maxInt(1, divTrunc(slot.maxHpSub * BPS_ONE, COOP_BOSS_HP_SCALE_BPS));
    slot.hpSub = clampInt(divTrunc(slot.hpSub * BPS_ONE, COOP_BOSS_HP_SCALE_BPS), 1, slot.maxHpSub);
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

const PART_POS = { x: 0, y: 0 };
const BOSS_AIM_SCRATCH: FxVec2 = { vx: 0, vy: 0 };
const FORM_PHASE_RANGE = { start: 0, end: 0 };
const PRESENCE_LIVE = { presence: 0, submerged: 0, surfacing: false } as const;
const PRESENCE_DIVE = { presence: 2, submerged: 2, surfacing: false } as const;
const PRESENCE_SUBMERGED = { presence: 3, submerged: 1, surfacing: false } as const;
const PRESENCE_SURFACING = { presence: 2, submerged: 2, surfacing: true } as const;

/** Writes the solved legacy part offset into `PART_POS` (module-private scratch; callers read `.x`/`.y` immediately). */
function partPosition(boss: BossRuntimeState, bossDef: BossDef, part: BossPartDef): { x: number; y: number } {
  // (S2) A turned root body carries its plain offsets with it (bow-on <-> broadside rotates the whole mount).
  const rootAng = boss.bodyAng1024.length > 0 ? at(boss.bodyAng1024, 0) : 0;
  let x = boss.x + part.offsetXFx;
  let y = boss.y + part.offsetYFx;
  if (rootAng !== 0) {
    const r = rotateFx(part.offsetXFx, part.offsetYFx, rootAng);
    x = boss.x + r.x;
    y = boss.y + r.y;
  }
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
  PART_POS.x = x;
  PART_POS.y = y;
  return PART_POS;
}

function spawnBossPart(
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
 * and cancels orphaned or off-screen beams. Shutters cover guns, not boss tether anchors.
 */
export function syncBoundBossBeams(world: WorldState): void {
  const bullets = world.pools.enemyBullets;
  const boss = world.boss;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    const b = at(bullets, i);
    if (!b.active || !b.isBeam) continue;

    const bossTether = b.isBoss && b.secondarySourceEnemyUid >= 0;
    let srcX = 0;
    let srcY = 0;
    let validPrimary = false;
    if (b.sourceEnemyUid === BOSS_HULL_SOURCE_UID) {
      if (boss.active && !boss.defeated && !boss.timedOut && isOnScreenFx(boss.x, boss.y) && !allCoresIntangible(world)) {
        srcX = boss.x;
        srcY = boss.y;
        validPrimary = true;
      }
    } else if (b.sourceEnemyUid >= 0) {
      const src = findEnemyByUid(world, b.sourceEnemyUid);
      if (
        src !== null &&
        isOnScreenFx(src.x, src.y) &&
        (bossTether || isBossCoreUid(boss, src.uid) || src.shutterOpen) &&
        !enemyIntangible(src)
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
        (!bossTether && !isBossCoreUid(boss, srcB.uid) && !srcB.shutterOpen) ||
        enemyIntangible(srcB)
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
      // The drawn muzzle must be on-screen too: a wing emitter past the field edge never keeps firing.
      if (!isOnScreenFx(targetX, targetY)) {
        cancelBeamSlot(world, bullets, i, b);
        continue;
      }
      b.x = targetX;
      b.y = targetY;
      b.vx = targetX - oldX;
      b.vy = targetY - oldY;
    }
    if (b.secondarySourceEnemyUid < 0 && b.telegraphTicks === 0 && b.beamAngVelAng !== 0 && b.ageTicks > 0) {
      b.angleAng = (b.angleAng + b.beamAngVelAng) & (ANGLE_PERIOD - 1);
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

/** True while any fixed-angle (`beamAngVelAng === 0`) boss or boss-part beam is telegraphing or active. */
function bossHasFixedAngleBeam(world: WorldState): boolean {
  const liveBullets = world.pools.enemyBullets;
  for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
    const b = at(liveBullets, bi);
    if (!b.active || !b.isBeam || !b.isBoss) continue;
    if (b.secondarySourceEnemyUid >= 0) continue; // S4 dual-core tether tracks both orbiting cores smoothly
    if (b.beamAngVelAng === 0) return true;
  }
  return false;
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

/** Folds a ping-pong arc length (`[0, 2 * total)`, return leg above `total`) onto the rail position `[0, total]`. */
function foldTrackS(s: number, total: number): number {
  const m = wrapTrackS(s, 2 * total);
  return m > total ? 2 * total - m : m;
}

/** Wraps an arc length into `[0, total)` (negative travel leaves the far end and re-enters at this one). */
function wrapTrackS(s: number, total: number): number {
  if (total <= 0) return s;
  return ((s % total) + total) % total;
}

/**
 * (a) `track_path` rail cars advance exactly once per AI tick (the pose solve itself stays pure, so the
 * post-phase re-sync never double-steps a car). A car with an authored parent runs away once that parent breaks
 * and escapes off the end of its rail with no payout, forfeiting Full Dismantle. Travel is signed (`speedFx < 0`
 * runs the rail backward) and either laps or ping-pongs (`oscillate`) between the rail ends.
 */
function stepTrackPaths(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  for (let k = 0; k < bossDef.parts.length; k++) {
    const part = at(bossDef.parts, k) as BossPartDef;
    const pose = part.pose;
    if (pose === undefined || pose.kind !== 'track_path' || pose.points === undefined || pose.points.length === 0) continue;
    const slot = findAliveBossPartSlot(world, part.id);
    if (slot === null) continue;
    const total = at(trackLengths(pose), pose.points.length - 1) as number;
    // Junction coupler: a car with an authored parent runs away once that parent breaks (unless the break only
    // opens a junction window, `detachOnParentBreak: false`). Its arc length is re-based onto the current lap (an
    // `oscillate` car on its return leg folds back to where it is drawn), so the runaway starts from the car's
    // real position and always covers the rail that is actually left.
    if (!slot.trackRunaway && pose.parentId !== undefined && pose.parentId !== null && pose.detachOnParentBreak !== false) {
      if (findAliveBossPartSlot(world, pose.parentId) === null) {
        if (total > 0) slot.trackS = pose.oscillate === true ? foldTrackS(slot.trackS, total) : wrapTrackS(slot.trackS, total);
        slot.trackRunaway = true;
        emitBossAttackCue(world, slot.x, slot.y, 'coupler_snap');
      }
    }
    let speed = pose.speedFx ?? MAX_BOSS_SLEW_FX;
    if (slot.trackRunaway) speed = pose.runawaySpeedFx ?? absInt(speed) * TRACK_RUNAWAY_SPEED_MULT;
    slot.trackS += clampInt(speed, -BOSS_PATH_MAX_STEP_FX, BOSS_PATH_MAX_STEP_FX);
    if (slot.trackRunaway) {
      // Runaway escape: the car leaves the rail with no payout and forfeits Full Dismantle.
      if (total > 0 && slot.trackS >= total) {
        if (part.escapeForfeitsDismantle !== false) boss.escaped = true;
        cancelBeamsForSource(world, slot.uid);
        emitBossAttackCue(world, slot.x, slot.y, 'runaway_escape');
        const poolIndex = world.pools.enemies.indexOf(slot);
        if (poolIndex >= 0) freeSlot(world.pools.enemies, poolIndex);
      }
      continue;
    }
    if (total <= 0) continue;
    if (pose.oscillate === true) {
      // Ping-pong: the arc length keeps integrating forward and the pose folds it back at either rail end.
      const span = 2 * total;
      slot.trackS = ((slot.trackS % span) + span) % span;
    } else {
      slot.trackS = wrapTrackS(slot.trackS, total);
    }
  }
}

/** Solves every live part parent-first (articulated children read a parent solved earlier this same tick). */
function syncBossParts(world: WorldState, bossDef: BossDef, stateful = true): void {
  const plan = posePlan(bossDef);
  const order = plan.order;
  for (let k = 0; k < order.length; k++) {
    const partIndex = at(order, k);
    const part = at(bossDef.parts, partIndex);
    // A keyframed `path` steers from its previous pose: the post-phase re-sync only re-runs it on a phase entry
    // (where it snaps), never on an ordinary tick.
    if (!stateful && part.pose?.kind === 'path' && part.pose.keyframes !== undefined && part.pose.keyframes.length > 0) continue;
    const slot = findAliveBossPartSlot(world, part.id);
    if (slot === null) {
      // Virtual parent: a dead part that still anchors children keeps solving its own pose from its body / parent,
      // so a hinged child follows the live chain instead of freezing at the parent's death pose forever.
      if (at(plan.hasChildren, partIndex)) solveVirtualPartPose(world, bossDef, partIndex, part);
      continue;
    }
    solvePartPose(world, bossDef, partIndex, part, slot);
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

/**
 * `[phaseStart, phaseEnd]`: the active form's contiguous slice of the concatenated `phases` table. Only
 * `advanceBossForm` crosses from one form's slice into the next.
 */
function activeFormPhaseRange(bossDef: BossDef, formIndex: number): { readonly start: number; readonly end: number } {
  const starts = formPhaseStarts(bossDef);
  const start = at(starts, clampInt(formIndex, 0, starts.length - 1)) as number;
  const end = formIndex + 1 < starts.length ? (at(starts, formIndex + 1) as number) - 1 : bossDef.phases.length - 1;
  FORM_PHASE_RANGE.start = start;
  FORM_PHASE_RANGE.end = end;
  return FORM_PHASE_RANGE;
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

/** `[core attack cooldowns..., (spawn countdown, adds remaining) per phase spawn event..., optional tether cooldown]`. */
function initPhaseTimers(phase: BossPhaseDef): number[] {
  const timers = phase.coreAttacks.map((attack) => attack.firstShotDelayTicks);
  for (const event of phase.spawnEvents) timers.push(event.atTick, event.count);
  const tetherCount = phaseTetherCount(phase);
  for (let i = 0; i < tetherCount; i++) {
    timers.push(maxInt(1, divTrunc(phaseTetherAt(phase, i).cooldownTicks, 3)));
  }
  return timers;
}

/** (f) Multi-edge tethers: the legacy single `tetherAttack` is edge 0, `tethers[]` follow. */
function phaseTetherCount(phase: BossPhaseDef): number {
  return (phase.tetherAttack !== undefined ? 1 : 0) + (phase.tethers?.length ?? 0);
}

function phaseTetherAt(phase: BossPhaseDef, index: number): BossTetherAttackDef {
  if (phase.tetherAttack !== undefined) {
    if (index === 0) return phase.tetherAttack;
    return at(phase.tethers as readonly BossTetherAttackDef[], index - 1);
  }
  return at(phase.tethers as readonly BossTetherAttackDef[], index);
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

const CATAPULT_MARGIN_FX = 2_048;

/**
 * Computes symmetric deck-catapult X placement for sibling `index` of `count`, keeping
 * `min(7_168, max(4_096, hullRFx * 2 + 1_024))` Fx between adjacent siblings (capped to fit
 * the playfield width) and shifting the formation center inward near edges so siblings never collapse.
 */
export function computeCatapultSpawnX(
  partXFx: number,
  count: number,
  index: number,
  hullRFx: number,
): { readonly anchorXFx: number; readonly spawnXFx: number } {
  if (count <= 1) {
    const x = clampInt(partXFx, CATAPULT_MARGIN_FX, PLAYFIELD_W_FX - CATAPULT_MARGIN_FX);
    return { anchorXFx: x, spawnXFx: x };
  }
  const desiredStepFx = minInt(7_168, maxInt(4_096, hullRFx * 2 + 1_024));
  const maxFitStepFx = divTrunc(PLAYFIELD_W_FX - CATAPULT_MARGIN_FX * 2, count - 1);
  const spanStepFx = minInt(desiredStepFx, maxFitStepFx);
  const halfTotalSpan = divTrunc((count - 1) * spanStepFx, 2);
  const minAnchor = CATAPULT_MARGIN_FX + halfTotalSpan;
  const maxAnchor = PLAYFIELD_W_FX - CATAPULT_MARGIN_FX - halfTotalSpan;
  const anchorXFx =
    minAnchor <= maxAnchor
      ? clampInt(partXFx, minAnchor, maxAnchor)
      : divTrunc(PLAYFIELD_W_FX, 2);
  const spawnXFx = clampInt(
    anchorXFx + divTrunc((2 * index - (count - 1)) * spanStepFx, 2),
    CATAPULT_MARGIN_FX,
    PLAYFIELD_W_FX - CATAPULT_MARGIN_FX,
  );
  return { anchorXFx, spawnXFx };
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
    const reqSlot = summon.requiresPartId === undefined ? null : findAliveBossPartSlot(world, summon.requiresPartId);
    // A hidden / submerged launcher (or hull) holds a due summon until the tick it surfaces.
    if (reqSlot !== null ? enemyIntangible(reqSlot) : allCoresIntangible(world)) {
      boss.summonTimers[i] = 1;
      continue;
    }
    boss.summonTimers[i] = maxInt(1, summon.intervalTicks);
    if (summon.requiresPartId !== undefined && reqSlot === null) continue;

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
      const hullR = def.shotHitRadiusFx ?? def.hitboxRadiusFx;
      let spawnX: number;
      let spawnY = partSlot !== null ? clampInt(partSlot.y, CATAPULT_MARGIN_FX, PLAYFIELD_H_FX - 8_192) : 0;
      if (partSlot !== null) {
        const placement = computeCatapultSpawnX(partSlot.x, toSpawn, k, hullR);
        spawnX = placement.spawnXFx;
        if (toSpawn > 1 && summon.path === 'dive') {
          // Vertical echelon stagger keeps diving siblings separated even while homing toward the same pilot.
          const diveStepYFx = maxInt(6_144, hullR * 2 + 2_048);
          spawnY = clampInt(spawnY - k * diveStepYFx, -12_288, PLAYFIELD_H_FX - 8_192);
        }
      } else {
        spawnX = clampInt(divTrunc(PLAYFIELD_W_FX * (k + 1), toSpawn + 1), CATAPULT_MARGIN_FX, PLAYFIELD_W_FX - CATAPULT_MARGIN_FX);
      }
      slot.enemyId = summon.enemyId;
      slot.layer = def.layer;
      slot.x = spawnX;
      slot.y = spawnY;
      slot.spawnX = spawnX;
      slot.spawnY = spawnY;
      slot.hpSub = hp;
      slot.maxHpSub = hp;
      slot.armorBps = def.armorBps;
      slot.radiusFx = hullR;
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
      if (partSlot !== null && toSpawn > 1 && summon.path === 'strafe_h') {
        // Assign distinct horizontal strafe altitudes and outward headings so catapult wingmates peel into
        // separate lanes instead of collapsing onto y = STRAFE_Y_FX and colliding after wall bounces.
        const strafeLaneStepYFx = maxInt(5_120, hullR * 2 + 1_536);
        slot.stateParam = clampInt(
          maxInt(STRAFE_Y_FX, spawnY) + k * strafeLaneStepYFx,
          STRAFE_Y_FX,
          PLAYFIELD_H_FX - 12_288,
        );
        slot.vx = (k & 1) === 0 ? -def.moveSpeedFx : def.moveSpeedFx;
      }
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
  const telegraphTicks = resolveZoneTelegraphTicks(world, attack);
  const count = maxInt(1, attack.bulletCount);

  if (zoneKind === 'slag_pool') {
    // S3 Rail-Fortress molten trough lanes at x = 34 px (8,704) / 236 px (60,416).
    const durTicks = maxInt(1, attack.zoneDurationTicks ?? 120);
    const halfW = attack.zoneHalfWFx ?? 6_144; // 24 px half-width
    const halfH = attack.zoneHalfHFx ?? 28_672; // 112 px half-height
    // Single-lane shots strictly alternate troughs. The core slot's flip bit is the shared toggle, so Threat-scaled
    // cooldowns, dive pauses and several slag emitters can never repeat a side.
    const toggle = count === 1 ? (findEnemyByUid(world, world.boss.coreUid) ?? findEnemyByUid(world, sourceUid)) : null;
    const leftNext = toggle === null || (toggle.emitterFlipMask & 1) === 0;
    for (let i = 0; i < count; i++) {
      const idx = allocHazard(world);
      if (idx === -1) break;
      const h = at(world.pools.hazards, idx);
      const isLeft = count === 1 ? leftNext : (i & 1) === 0;
      if (toggle !== null) toggle.emitterFlipMask ^= 1;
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
  /** Aim target for aimed / beam volleys; omit to pick the nearest alive pilot. */
  lockedTarget: PlayerState | null = null,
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
      const target = lockedTarget ?? nearestAlivePilot(world, x, y);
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
        const velocity = target !== null ? fxAimVelocityInto(target.x - x, target.y - y, speedFx, BOSS_AIM_SCRATCH) : undefined;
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
      const target = lockedTarget ?? nearestAlivePilot(world, x, y);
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
    const liveBullets = world.pools.enemyBullets;
    for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
      const b = at(liveBullets, bi);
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
  bullet.spawnXFx = x;
  bullet.spawnYFx = y;
  bullet.returnAfterTicks = attack.returnAfterTicks ?? 0;
  bullet.chainRadiusFx = attack.chainRadiusFx ?? 0;
  bullet.friendlyFire = attack.friendlyFire === true;
  const isBeam = populateBeamFields(
    bullet,
    attack,
    resolveAttackTelegraphTicks(world, attack, attackBaseTelegraphTicks(attack)),
  );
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
  // Suspend point-blank thermal flak during Colossus Phase 3 charge lunge so forward surge never cheap-shots, and
  // while every live core is hidden / submerged (an untouchable hull never burns the water above it).
  if (isChargeLungeActive(boss, bossDef) || allCoresIntangible(world)) {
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

/** Frees every mine a boss claw was holding (a hull swap never leaves a live mine behind with a dead holder). */
function releaseHeldMines(world: WorldState, holderUid: number): void {
  const bullets = world.pools.enemyBullets;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    if (at(bullets, i).heldByEnemyUid === holderUid) freeSlot(bullets, i);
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

/* ------------------------------------------------------------------ */
/* Core V2 — Boss Rig v2 (D-080)                                       */
/* ------------------------------------------------------------------ */

/** Scratch transform (module-private; never escapes a call). */
interface PoseTransform {
  x: number;
  y: number;
  ang: number;
}
const PARENT_XF: PoseTransform = { x: 0, y: 0, ang: 0 };
const TRAIL_PT: PoseTransform = { x: 0, y: 0, ang: 0 };
const ROT_PT = { x: 0, y: 0 };

/** Signed smallest angular difference `a - b` in Angle1024 units (`-512..511`). */
function angleDiff(a: number, b: number): number {
  let d = (a - b) & (ANGLE_PERIOD - 1);
  if (d >= ANGLE_PERIOD >> 1) d -= ANGLE_PERIOD;
  return d;
}

/** Slews `ang` toward `target` by at most `turn` Angle1024 per tick (a zero slew snaps). */
function slewAngleToward(ang: number, target: number, turn: number): number {
  if (ang === target) return ang;
  if (turn <= 0) return target;
  return (ang + clampInt(angleDiff(target, ang), -turn, turn)) & (ANGLE_PERIOD - 1);
}

/** Rotates (`xFx`, `yFx`) by `ang` (Q24.8 × Q8 sine table). */
function rotateFx(xFx: number, yFx: number, ang: number): { x: number; y: number } {
  ROT_PT.x = fxMul(xFx, fxCos(ang)) - fxMul(yFx, fxSin(ang));
  ROT_PT.y = fxMul(xFx, fxSin(ang)) + fxMul(yFx, fxCos(ang));
  return ROT_PT;
}

function bossPartDefIndex(bossDef: BossDef, partId: BossPartId): number {
  for (let i = 0; i < bossDef.parts.length; i++) {
    if ((at(bossDef.parts, i) as BossPartDef).id === partId) return i;
  }
  return -1;
}

interface PosePlan {
  /** Part indices sorted parent-first (depth, then declaration order). */
  readonly order: readonly number[];
  /** Articulated depth of each part (0 = mounted straight on a body). */
  readonly depth: readonly number[];
  /** `chain_follow` link rank of each part (authored `chainIndex`, else declaration order). */
  readonly chainRank: readonly number[];
  /** True for every part some other part names as its pose `parentId` (a dead one still anchors children). */
  readonly hasChildren: readonly boolean[];
}
const POSE_PLAN_CACHE = new WeakMap<BossDef, PosePlan>();
const TRACK_LEN_CACHE = new WeakMap<BossPoseDef, readonly number[]>();
const CHAIN_FLAG_CACHE = new WeakMap<BossDef, boolean>();

function posePlan(bossDef: BossDef): PosePlan {
  let plan = POSE_PLAN_CACHE.get(bossDef);
  if (plan !== undefined) return plan;
  const parts = bossDef.parts;
  const depth: number[] = [];
  for (let i = 0; i < parts.length; i++) {
    let d = 0;
    let cur = at(parts, i) as BossPartDef;
    for (let guard = 0; guard < parts.length; guard++) {
      const parentId = cur.pose?.parentId;
      if (parentId === undefined || parentId === null) break;
      const pi = bossPartDefIndex(bossDef, parentId);
      if (pi < 0 || pi === i) break;
      cur = at(parts, pi) as BossPartDef;
      d += 1;
    }
    depth.push(d);
  }
  let maxDepth = 0;
  for (const d of depth) maxDepth = maxInt(maxDepth, d);
  const order: number[] = [];
  for (let level = 0; level <= maxDepth; level++) {
    for (let i = 0; i < parts.length; i++) {
      if (at(depth, i) === level) order.push(i);
    }
  }
  const chainRank: number[] = [];
  const hasChildren: boolean[] = [];
  let chainSeen = 0;
  for (const part of parts) {
    if (part.pose?.kind === 'chain_follow') {
      chainRank.push(part.pose.chainIndex ?? chainSeen);
      chainSeen += 1;
    } else {
      chainRank.push(0);
    }
    hasChildren.push(false);
  }
  for (const part of parts) {
    const parentId = part.pose?.parentId;
    if (parentId === undefined || parentId === null) continue;
    const pi = bossPartDefIndex(bossDef, parentId);
    if (pi >= 0) hasChildren[pi] = true;
  }
  plan = { order, depth, chainRank, hasChildren };
  POSE_PLAN_CACHE.set(bossDef, plan);
  return plan;
}

function trackLengths(pose: BossPoseDef): readonly number[] {
  let cum = TRACK_LEN_CACHE.get(pose);
  if (cum !== undefined) return cum;
  const pts = pose.points ?? [];
  const out: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = at(pts, i - 1) as BossTrackPointDef;
    const b = at(pts, i) as BossTrackPointDef;
    out.push((out[i - 1] as number) + fxHypot(b.xFx - a.xFx, b.yFx - a.yFx));
  }
  cum = out;
  TRACK_LEN_CACHE.set(pose, cum);
  return cum;
}

/** Writes the polyline point at arc length `s` (relative to the root body) into `TRAIL_PT`. */
function trackPointAt(pose: BossPoseDef, cum: readonly number[], s: number): void {
  const pts = pose.points ?? [];
  if (pts.length === 0) {
    TRAIL_PT.x = 0;
    TRAIL_PT.y = 0;
    TRAIL_PT.ang = 0;
    return;
  }
  if (pts.length === 1 || s <= 0) {
    const p0 = at(pts, 0) as BossTrackPointDef;
    TRAIL_PT.x = p0.xFx;
    TRAIL_PT.y = p0.yFx;
    TRAIL_PT.ang = pose.angle1024 ?? 0;
    return;
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const segLen = (at(cum, i + 1) as number) - (at(cum, i) as number);
    if (s < (at(cum, i + 1) as number)) {
      const a = at(pts, i) as BossTrackPointDef;
      const b = at(pts, i + 1) as BossTrackPointDef;
      // Exact to 1 fx along the segment (a 256-step parameter would quantize a 160 px rail to 0.6 px).
      const alongFx = s - (at(cum, i) as number);
      TRAIL_PT.x = a.xFx + divTrunc((b.xFx - a.xFx) * alongFx, segLen);
      TRAIL_PT.y = a.yFx + divTrunc((b.yFx - a.yFx) * alongFx, segLen);
      TRAIL_PT.ang = fxAtan2(b.yFx - a.yFx, b.xFx - a.xFx) & (ANGLE_PERIOD - 1);
      return;
    }
  }
  const last = at(pts, pts.length - 1) as BossTrackPointDef;
  const prev = at(pts, pts.length - 2) as BossTrackPointDef;
  TRAIL_PT.x = last.xFx;
  TRAIL_PT.y = last.yFx;
  TRAIL_PT.ang = fxAtan2(last.yFx - prev.yFx, last.xFx - prev.xFx) & (ANGLE_PERIOD - 1);
}

/** (b) Root travel sample at `distanceFx` behind the head, interpolated between 2 px ring samples. */
function trailPointAt(boss: BossRuntimeState, distanceFx: number): void {
  const n = BOSS_TRAIL_SAMPLES;
  // The newest ring sample already sits `trailResidualFx` behind the head, so the index counts from there.
  const r = maxInt(0, maxInt(0, distanceFx) - boss.trailResidualFx);
  let k = divTrunc(r, BOSS_TRAIL_SAMPLE_FX);
  let rem = r - k * BOSS_TRAIL_SAMPLE_FX;
  if (k > n - 1) {
    k = n - 1;
    rem = 0;
  }
  const iA = (((boss.trailHead - k) % n) + n) % n;
  if (k >= n - 1) {
    // Oldest sample: the ring holds nothing behind it (one step back wraps onto the newest), so the tangent comes
    // from the segment just ahead.
    const iNewer = (iA + 1) % n;
    const x = at(boss.trailXFx, iA);
    const y = at(boss.trailYFx, iA);
    const dx = at(boss.trailXFx, iNewer) - x;
    const dy = at(boss.trailYFx, iNewer) - y;
    TRAIL_PT.x = x;
    TRAIL_PT.y = y;
    TRAIL_PT.ang = dx === 0 && dy === 0 ? 0 : fxAtan2(dy, dx) & (ANGLE_PERIOD - 1);
    return;
  }
  const iB = (iA - 1 + n) % n;
  const ax = at(boss.trailXFx, iA);
  const ay = at(boss.trailYFx, iA);
  const bx = at(boss.trailXFx, iB);
  const by = at(boss.trailYFx, iB);
  TRAIL_PT.x = ax + divTrunc((bx - ax) * rem, BOSS_TRAIL_SAMPLE_FX);
  TRAIL_PT.y = ay + divTrunc((by - ay) * rem, BOSS_TRAIL_SAMPLE_FX);
  TRAIL_PT.ang = ax === bx && ay === by ? 0 : fxAtan2(ay - by, ax - bx) & (ANGLE_PERIOD - 1);
}

function hasChainFollow(bossDef: BossDef): boolean {
  let flag = CHAIN_FLAG_CACHE.get(bossDef);
  if (flag === undefined) {
    flag = bossDef.parts.some((part) => part.pose?.kind === 'chain_follow');
    CHAIN_FLAG_CACHE.set(bossDef, flag);
  }
  return flag;
}

/** (b) Records root travel into the 256 × 2 px trail ring; a stationary head never collapses the tail. */
function recordBossTrail(world: WorldState, bossDef: BossDef, dx: number, dy: number): void {
  if (!hasChainFollow(bossDef)) return;
  const boss = world.boss;
  const dist = fxHypot(dx, dy);
  if (dist <= 0) return;
  boss.trailResidualFx += dist;
  while (boss.trailResidualFx >= BOSS_TRAIL_SAMPLE_FX) {
    // The sample lies `back` Fx behind the head along this tick's travel.
    const back = boss.trailResidualFx - BOSS_TRAIL_SAMPLE_FX;
    const sampleX = boss.x - divTrunc(dx * back, dist);
    const sampleY = boss.y - divTrunc(dy * back, dist);
    boss.trailHead = (boss.trailHead + 1) % BOSS_TRAIL_SAMPLES;
    boss.trailXFx[boss.trailHead] = sampleX;
    boss.trailYFx[boss.trailHead] = sampleY;
    boss.trailResidualFx -= BOSS_TRAIL_SAMPLE_FX;
  }
}

/**
 * (b) Pre-seeds the trail ring behind the spawn entry vector (one 2 px sample per slot, receding above the
 * spawn point) so articulated wyrm segments trail the drill head into the arena instead of collapsing at the
 * spawn line until the first samples arrive.
 */
function seedBossEntryTrail(world: WorldState, bossDef: BossDef): void {
  if (!hasChainFollow(bossDef)) return;
  const boss = world.boss;
  for (let k = 0; k < BOSS_TRAIL_SAMPLES; k++) {
    const index = (boss.trailHead - k + BOSS_TRAIL_SAMPLES) % BOSS_TRAIL_SAMPLES;
    boss.trailXFx[index] = boss.x;
    boss.trailYFx[index] = boss.y - k * BOSS_TRAIL_SAMPLE_FX;
  }
}

/** Live chain links ranked ahead of `part` (a dead link is skipped, so the chain visibly recompacts). */
function aliveChainRankBefore(world: WorldState, bossDef: BossDef, plan: PosePlan, partIndex: number): number {
  const myRank = at(plan.chainRank, partIndex);
  let rank = 0;
  for (let j = 0; j < bossDef.parts.length; j++) {
    if (j === partIndex) continue;
    const other = at(bossDef.parts, j) as BossPartDef;
    if (other.pose?.kind !== 'chain_follow' || at(plan.chainRank, j) >= myRank) continue;
    if (findAliveBossPartSlot(world, other.id) !== null) rank += 1;
  }
  return rank;
}

/** Parent transform of `part`: a live parent solved earlier this tick, else its last (virtual) transform, else the body. */
function parentTransform(world: WorldState, bossDef: BossDef, part: BossPartDef): void {
  const boss = world.boss;
  const parentId = part.pose?.parentId;
  if (parentId !== undefined && parentId !== null) {
    const parentSlot = findAliveBossPartSlot(world, parentId);
    if (parentSlot !== null) {
      PARENT_XF.x = parentSlot.x;
      PARENT_XF.y = parentSlot.y;
      PARENT_XF.ang = parentSlot.poseAngle1024;
      return;
    }
    const pi = bossPartDefIndex(bossDef, parentId);
    if (pi >= 0 && pi < boss.poseXFx.length) {
      // Virtual parent: a broken link keeps the chain anchored to its last transform.
      PARENT_XF.x = at(boss.poseXFx, pi);
      PARENT_XF.y = at(boss.poseYFx, pi);
      PARENT_XF.ang = at(boss.poseAngle1024, pi);
      return;
    }
  }
  const bodyIndex = clampInt(part.bodyIndex ?? 0, 0, boss.bodyXFx.length - 1);
  PARENT_XF.x = at(boss.bodyXFx, bodyIndex);
  PARENT_XF.y = at(boss.bodyYFx, bodyIndex);
  PARENT_XF.ang = at(boss.bodyAng1024, bodyIndex);
}

/** Scratch for one solved part transform (module-private; never escapes a call). */
const PART_XF: PoseTransform = { x: 0, y: 0, ang: 0 };

/**
 * Solves `part`'s declarative pose into `PART_XF`. `trackS` / `trackRunaway` carry a live rail car's state (a
 * virtual dead car falls back to its authored offset, still coupled).
 */
function solvePartTransform(
  world: WorldState,
  bossDef: BossDef,
  partIndex: number,
  part: BossPartDef,
  trackS: number,
  trackRunaway: boolean,
): void {
  const boss = world.boss;
  const pose = part.pose;
  let x: number;
  let y: number;
  let ang: number;
  if (pose === undefined) {
    const bodyIndex = clampInt(part.bodyIndex ?? 0, 0, boss.bodyXFx.length - 1);
    if (bodyIndex === 0) {
      const pos = partPosition(boss, bossDef, part);
      x = pos.x;
      y = pos.y;
      // (S2) A plain root mount faces the root body (0 until the root turns).
      ang = boss.bodyAng1024.length > 0 ? at(boss.bodyAng1024, 0) : 0;
    } else {
      const bodyAng = at(boss.bodyAng1024, bodyIndex);
      const r = rotateFx(part.offsetXFx, part.offsetYFx, bodyAng);
      x = clampInt(at(boss.bodyXFx, bodyIndex) + r.x, 0, PLAYFIELD_W_FX);
      y = at(boss.bodyYFx, bodyIndex) + r.y;
      ang = bodyAng;
    }
  } else {
    const plan = posePlan(bossDef);
    switch (pose.kind) {
      case 'mount':
      case 'joint': {
        parentTransform(world, bossDef, part);
        ang = (PARENT_XF.ang + (pose.angle1024 ?? 0)) & (ANGLE_PERIOD - 1);
        const r = rotateFx(pose.offsetXFx, pose.offsetYFx, PARENT_XF.ang);
        x = clampInt(PARENT_XF.x + r.x, 0, PLAYFIELD_W_FX);
        y = PARENT_XF.y + r.y;
        break;
      }
      case 'arc_limb': {
        parentTransform(world, bossDef, part);
        // Travelling sine bulge: each link deeper in the chain lags by `bulgePhaseStepAng`.
        const period = maxInt(1, pose.bulgePeriodTicks ?? 60);
        const wave =
          (divTrunc(boss.elapsedTicks * ANGLE_PERIOD, period) + at(plan.depth, partIndex) * (pose.bulgePhaseStepAng ?? 0)) &
          (ANGLE_PERIOD - 1);
        ang = (PARENT_XF.ang + (pose.angle1024 ?? 0) + fxMul(pose.bulgeAng ?? 0, fxSin(wave))) & (ANGLE_PERIOD - 1);
        const r = rotateFx(pose.offsetXFx, pose.offsetYFx, PARENT_XF.ang);
        x = clampInt(PARENT_XF.x + r.x, 0, PLAYFIELD_W_FX);
        y = PARENT_XF.y + r.y;
        break;
      }
      case 'orbit': {
        parentTransform(world, bossDef, part);
        const period = maxInt(1, pose.periodTicks ?? 120);
        const a = ((pose.startAng ?? 0) + divTrunc(boss.elapsedTicks * ANGLE_PERIOD * (pose.dir ?? 1), period)) & (ANGLE_PERIOD - 1);
        let rx = pose.rxFx ?? 0;
        const amp = pose.radiusAmpFx ?? 0;
        if (amp !== 0) {
          const radiusPeriod = maxInt(1, pose.radiusPeriodTicks ?? period);
          rx += fxMul(amp, fxSin(divTrunc(boss.elapsedTicks * ANGLE_PERIOD, radiusPeriod)));
          if (rx < 0) rx = 0;
        }
        x = clampInt(PARENT_XF.x + fxMul(fxCos(a), rx), 0, PLAYFIELD_W_FX);
        y = PARENT_XF.y + fxMul(fxSin(a), pose.ryFx ?? rx);
        ang = a;
        break;
      }
      case 'chain_follow': {
        const rank = aliveChainRankBefore(world, bossDef, plan, partIndex);
        const segmentLenFx = maxInt(256, pose.segmentLenFx ?? BOSS_TRAIL_SAMPLE_FX);
        trailPointAt(boss, (rank + 1) * segmentLenFx);
        x = TRAIL_PT.x;
        y = TRAIL_PT.y;
        ang = TRAIL_PT.ang;
        break;
      }
      case 'track_path': {
        const pts = pose.points;
        if (pts === undefined || pts.length === 0) {
          parentTransform(world, bossDef, part);
          ang = (PARENT_XF.ang + (pose.angle1024 ?? 0)) & (ANGLE_PERIOD - 1);
          const r = rotateFx(pose.offsetXFx, pose.offsetYFx, PARENT_XF.ang);
          x = clampInt(PARENT_XF.x + r.x, 0, PLAYFIELD_W_FX);
          y = PARENT_XF.y + r.y;
          break;
        }
        const cum = trackLengths(pose);
        const total = at(cum, cum.length - 1) as number;
        // Pure placement from the car's arc length; `stepTrackPaths` advances it exactly once per tick.
        let s = trackS;
        if (total > 0 && !trackRunaway) {
          if (pose.oscillate === true) {
            // Triangle wave: the second half of the span walks back from the far end to the near one.
            const span = 2 * total;
            s = ((s % span) + span) % span;
            if (s > total) s = span - s;
          } else {
            s = wrapTrackS(s, total);
          }
        }
        trackPointAt(pose, cum, s);
        x = clampInt(at(boss.bodyXFx, 0) + TRAIL_PT.x, 0, PLAYFIELD_W_FX);
        y = at(boss.bodyYFx, 0) + TRAIL_PT.y;
        ang = TRAIL_PT.ang;
        break;
      }
      case 'path': {
        const kfs = pose.keyframes;
        if (kfs === undefined || kfs.length === 0) {
          parentTransform(world, bossDef, part);
          ang = (PARENT_XF.ang + (pose.angle1024 ?? 0)) & (ANGLE_PERIOD - 1);
          const r = rotateFx(pose.offsetXFx, pose.offsetYFx, PARENT_XF.ang);
          x = clampInt(PARENT_XF.x + r.x, 0, PLAYFIELD_W_FX);
          y = PARENT_XF.y + r.y;
          break;
        }
        // Phase-relative world-space keyframes; travel is capped at 6 px per tick (not the 1.5 px slew).
        const t = boss.phaseTicks;
        let targetX = at(kfs, 0).xFx;
        let targetY = at(kfs, 0).yFx;
        for (let i = 0; i + 1 < kfs.length; i++) {
          const a = at(kfs, i);
          const b = at(kfs, i + 1);
          const span = b.atTick - a.atTick;
          if (t < b.atTick) {
            // Exact to 1 fx between keyframes (a 256-step parameter would quantize a 20-tick leg to 0.4 px).
            // Before the first keyframe the anchor holds (never extrapolates back past the leg it opens).
            const legFx = maxInt(0, t - a.atTick);
            targetX = a.xFx + divTrunc((b.xFx - a.xFx) * legFx, span);
            targetY = a.yFx + divTrunc((b.yFx - a.yFx) * legFx, span);
            break;
          }
          targetX = b.xFx;
          targetY = b.yFx;
        }
        targetX = clampInt(targetX, 0, PLAYFIELD_W_FX);
        targetY = clampInt(targetY, 0, PLAYFIELD_H_FX);
        if (boss.phaseTicks <= 1 || partIndex >= boss.poseXFx.length) {
          x = targetX;
          y = targetY;
        } else {
          const fromX = at(boss.poseXFx, partIndex);
          const fromY = at(boss.poseYFx, partIndex);
          const dx = targetX - fromX;
          const dy = targetY - fromY;
          if (fxWithinRadius(fromX, fromY, targetX, targetY, BOSS_PATH_MAX_STEP_FX)) {
            x = targetX;
            y = targetY;
          } else {
            const vel = fxAimVelocityInto(dx, dy, BOSS_PATH_MAX_STEP_FX, BOSS_AIM_SCRATCH);
            x = clampInt(fromX + vel.vx, 0, PLAYFIELD_W_FX);
            y = clampInt(fromY + vel.vy, 0, PLAYFIELD_H_FX);
          }
        }
        ang = (pose.angle1024 ?? 0) & (ANGLE_PERIOD - 1);
        break;
      }
    }
  }
  PART_XF.x = x;
  PART_XF.y = y;
  PART_XF.ang = ang & (ANGLE_PERIOD - 1);
}

/** Writes a solved transform into the per-part virtual table a child reads back when its parent is dead. */
function storeVirtualPose(boss: BossRuntimeState, partIndex: number): void {
  if (partIndex >= boss.poseXFx.length) return;
  boss.poseXFx[partIndex] = PART_XF.x;
  boss.poseYFx[partIndex] = PART_XF.y;
  boss.poseAngle1024[partIndex] = PART_XF.ang;
}

/** Solves one live part's declarative pose and writes it to the slot and the virtual-transform table. */
function solvePartPose(world: WorldState, bossDef: BossDef, partIndex: number, part: BossPartDef, slot: EnemySlot): void {
  solvePartTransform(world, bossDef, partIndex, part, slot.trackS, slot.trackRunaway);
  slot.x = PART_XF.x;
  slot.y = PART_XF.y;
  slot.poseAngle1024 = PART_XF.ang;
  storeVirtualPose(world.boss, partIndex);
}

/**
 * Virtual parent (Council 3 P0-2): a dead part with live children keeps evaluating its pose from its body /
 * parent every tick, so the children read a live anchor instead of the pose frozen at the moment it broke. A dead
 * rail car has no slot state left, so it solves coupled at its authored track offset.
 */
function solveVirtualPartPose(world: WorldState, bossDef: BossDef, partIndex: number, part: BossPartDef): void {
  solvePartTransform(world, bossDef, partIndex, part, part.pose?.trackOffsetFx ?? 0, false);
  storeVirtualPose(world.boss, partIndex);
}

/** (a) Root body follows the hull; attached bodies ride their offset, detached ones steer with a slew-limited turn. */
function stepRigBodies(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  boss.bodyXFx[0] = boss.x;
  boss.bodyYFx[0] = boss.y;
  // (S2) Root turn: the active motion's facing target slews the root (bow-on <-> broadside) and every mount
  // on body 0 rotates with it. Omitted = the root keeps facing 0.
  const motion = activeBossMotion(boss, bossDef);
  const rootAng = slewAngleToward(at(boss.bodyAng1024, 0), (motion.turnAngle1024 ?? 0) & (ANGLE_PERIOD - 1), motion.turnSpeedAng ?? 0);
  boss.bodyAng1024[0] = rootAng;
  const bodies = bossDef.bodies;
  if (bodies === undefined) return;
  const count = minInt(minInt(bodies.length, BOSS_MAX_BODIES - 1), boss.bodyXFx.length - 1);
  for (let i = 1; i <= count; i++) {
    const def = at(bodies, i - 1);
    if ((boss.bodyDetachedMask & (1 << i)) === 0) {
      // Attached: the offset rides the root frame, so a turned root carries the body around with it.
      if (rootAng === 0) {
        boss.bodyXFx[i] = boss.x + def.offsetXFx;
        boss.bodyYFx[i] = boss.y + def.offsetYFx;
      } else {
        const r = rotateFx(def.offsetXFx, def.offsetYFx, rootAng);
        boss.bodyXFx[i] = boss.x + r.x;
        boss.bodyYFx[i] = boss.y + r.y;
      }
      boss.bodyAng1024[i] = slewAngleToward(
        at(boss.bodyAng1024, i),
        (rootAng + (def.turnAngle1024 ?? 0)) & (ANGLE_PERIOD - 1),
        def.turnSpeedAng ?? 0,
      );
      continue;
    }
    const bodyX = at(boss.bodyXFx, i);
    const bodyY = at(boss.bodyYFx, i);
    const bodyAng = at(boss.bodyAng1024, i);
    if (def.mode === 'orbit_root') {
      // Detached orbiters chase a point circling the root on the authored ellipse. The orbit is phase-relative, so
      // every entry into the phase (live shift or Boss Practice) opens on the same orbit angle, and travel is capped
      // like every other independent body: the detach tick itself never teleports the body onto the ellipse.
      const period = maxInt(1, def.orbitPeriodTicks ?? 240);
      const a = ((def.orbitStartAng ?? 0) + divTrunc(boss.phaseTicks * ANGLE_PERIOD, period)) & (ANGLE_PERIOD - 1);
      const targetX = clampInt(at(boss.bodyXFx, 0) + fxMul(fxCos(a), def.orbitRxFx ?? 0), 0, PLAYFIELD_W_FX);
      const targetY = at(boss.bodyYFx, 0) + fxMul(fxSin(a), def.orbitRyFx ?? def.orbitRxFx ?? 0);
      const step = minInt(BOSS_PATH_MAX_STEP_FX, maxInt(MIN_DETACHED_BODY_STEP_FX, def.speedFx));
      if (fxHypot(targetX - bodyX, targetY - bodyY) <= step) {
        boss.bodyXFx[i] = targetX;
        boss.bodyYFx[i] = targetY;
      } else {
        const vel = fxAimVelocityInto(targetX - bodyX, targetY - bodyY, step, BOSS_AIM_SCRATCH);
        boss.bodyXFx[i] = clampInt(bodyX + vel.vx, 0, PLAYFIELD_W_FX);
        boss.bodyYFx[i] = clampInt(bodyY + vel.vy, 0, PLAYFIELD_H_FX);
      }
      // Facing = direction of travel around the orbit, slewed in from the docked facing at `turnRateAng` per tick.
      boss.bodyAng1024[i] = slewAngleToward(bodyAng, (a + ANGLE_DOWN) & (ANGLE_PERIOD - 1), maxInt(1, def.turnRateAng));
      continue;
    }
    const target = nearestAlivePilot(world, bodyX, bodyY);
    const targetX = target === null ? at(boss.bodyXFx, 0) : target.x;
    const targetY = target === null ? at(boss.bodyYFx, 0) : target.y;
    const dx = targetX - bodyX;
    const dy = targetY - bodyY;
    const turn = maxInt(0, def.turnRateAng);
    const nextAng = (bodyAng + clampInt(angleDiff(fxAtan2(dy, dx), bodyAng), -turn, turn)) & (ANGLE_PERIOD - 1);
    boss.bodyAng1024[i] = nextAng;
    const speed = minInt(BOSS_PATH_MAX_STEP_FX, maxInt(0, def.speedFx));
    if (fxHypot(dx, dy) <= speed) {
      boss.bodyXFx[i] = targetX;
      boss.bodyYFx[i] = targetY;
    } else {
      boss.bodyXFx[i] = clampInt(bodyX + fxMul(fxCos(nextAng), speed), 0, PLAYFIELD_W_FX);
      boss.bodyYFx[i] = clampInt(bodyY + fxMul(fxSin(nextAng), speed), 0, PLAYFIELD_H_FX);
    }
  }
}

/** (d) Presence phase of a `presence` cycle on the authored clock: live, warning ripple / sonar, or submerged. */
function partPresenceAt(
  boss: BossRuntimeState,
  cycle: BossPresenceCycleDef,
): { readonly presence: 0 | 2 | 3; readonly submerged: 0 | 1 | 2; readonly surfacing: boolean } {
  const warning = maxInt(0, cycle.warningTicks);
  const total = maxInt(1, cycle.surfaceTicks + warning + cycle.submergedTicks + warning);
  let t = (cycle.phaseRelative === true ? boss.phaseTicks : boss.elapsedTicks) % total;
  if (t < 0) t += total;
  if (t < cycle.surfaceTicks) return PRESENCE_LIVE;
  t -= cycle.surfaceTicks;
  if (t < warning) return PRESENCE_DIVE; // dive ripple
  if (t - warning < cycle.submergedTicks) return PRESENCE_SUBMERGED; // submerged
  return PRESENCE_SURFACING; // surfacing sonar
}

/**
 * True only when `e` is a boss part in the surfacing half (`3 -> 2 -> 0`) of its authored `presence` cycle
 * (`bossPresence === 2` and `cyclePos >= surfaceTicks + warningTicks + submergedTicks`). During the pre-dive
 * warning ripple (`0 -> 2 -> 3`) this returns false so ship contact remains live until the part submerges.
 */
export function isBossPartSurfacing(world: WorldState, registry: ContentRegistry, e: Readonly<EnemySlot>): boolean {
  if (e.bossPresence !== 2 || e.bossPartId === null || world.boss.bossId === null) return false;
  const part = findPart(registry.bosses[world.boss.bossId], e.bossPartId);
  const cycle = part?.presence;
  if (cycle === undefined) return false;
  return partPresenceAt(world.boss, cycle).surfacing;
}

/** (d) Submerge cycle of every part authored with `presence` → `bossPresence` / `submergedState`. */
function stepBossPresence(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
    const part = findPart(bossDef, slot.bossPartId);
    const cycle = part?.presence;
    if (cycle === undefined) continue;
    const presence = partPresenceAt(boss, cycle).presence;
    if (presence !== slot.bossPresence) {
      // A diving part drops its beams; nothing stale re-appears when it surfaces.
      if (presence === 3 || slot.bossPresence === 3) cancelBeamsForSource(world, slot.uid);
      slot.bossPresence = presence;
    }
    slot.submergedState = presence === 3 ? 1 : presence === 2 ? 2 : 0;
  }
}

function allCoresIntangible(world: WorldState): boolean {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  let any = false;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0 || !isBossCoreUid(boss, slot.uid)) continue;
    any = true;
    if (!enemyIntangible(slot)) return false;
  }
  return any;
}

/** D-084 T5 tightening for zone telegraphs (keeps the legacy 48t floor unless the attack opts in). */
function resolveZoneTelegraphTicks(world: WorldState, attack: EnemyAttackDef): number {
  const tighten = attack.threatTelegraph;
  const authored = attack.zoneTelegraphTicks ?? 48;
  if (tighten === undefined || world.rules.threatRank < (tighten.fromThreatRank ?? 5)) return maxInt(48, authored);
  return maxInt(MIN_TELEGRAPH_TICKS_T5, scaleBps(maxInt(0, authored), tighten.bps));
}

/**
 * D-084 T5 tightening for tether / crosswind / duel telegraphs: from `fromThreatRank` (default 5, never below
 * 3) the authored telegraph shortens by `deltaTicks`, floored at `MIN_TELEGRAPH_TICKS_T5` (24). An untagged
 * telegraph (or any rank below the gate) keeps its authored length.
 */
function resolveT5TelegraphTicks(world: WorldState, authoredTicks: number, tighten: BossTelegraphTightenDef | undefined): number {
  if (tighten === undefined || world.rules.threatRank < maxInt(3, tighten.fromThreatRank ?? 5)) return maxInt(0, authoredTicks);
  return maxInt(MIN_TELEGRAPH_TICKS_T5, authoredTicks - maxInt(0, tighten.deltaTicks));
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
function onPhaseEntered(world: WorldState, registry: ContentRegistry, bossDef: BossDef, phaseIndex: number, isTransition: boolean): void {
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
    if (slot.grabHeldBulletUid >= 0) releaseHeldMines(world, slot.uid);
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

/**
 * D-084 T4 duel echo: a Threat-gated attack mounted on a core of a `duel_ai` phase (the intensified crescent echo)
 * is the finisher's echo volley. It never runs a clock of its own — the Threat cooldown scaling, the T5 telegraph
 * tightening and a duel that pauses while no pilot is alive all drift a free-running timer off the duel cycle — it
 * fires alongside every `CRESCENT` finisher instead.
 */
function isDuelEchoAttack(phase: BossPhaseDef, attack: EnemyAttackDef): boolean {
  return phase.duel !== undefined && attack.minThreatRank !== undefined;
}

/** Fires every Threat-armed duel echo volley from the live core of the active form, aimed at the locked target. */
function fireDuelEchoes(world: WorldState, registry: ContentRegistry, bossDef: BossDef, phase: BossPhaseDef, target: PlayerState): void {
  for (const part of bossDef.parts) {
    if (part.role !== 'core' || partForm(bossDef, part) !== world.boss.formIndex) continue;
    const core = findAliveBossPartSlot(world, part.id);
    if (core === null) continue;
    for (const echo of part.attacks) {
      const minThreatRank = echo.minThreatRank;
      if (minThreatRank === undefined || !isDuelEchoAttack(phase, echo) || world.rules.threatRank < minThreatRank) continue;
      fireAttack(world, registry, bossDef, core.x, core.y, echo, core.uid, target);
    }
  }
}

/** Fires the 120° sweeping crescent sword-beam and the `mirror_shot` keyed to the target's weapon. */
function fireDuelFinisher(world: WorldState, registry: ContentRegistry, bossDef: BossDef, duel: DuelAiDef, target: PlayerState): void {
  const boss = world.boss;
  const aim = fxAtan2(target.y - boss.y, target.x - boss.x);
  const sweepTicks = maxInt(1, duel.crescent.durationTicks ?? 30);
  const crescent: EnemyAttackDef = { ...duel.crescent, beamAngVelAng: divTrunc(DUEL_CRESCENT_SWEEP_ANG, sweepTicks) };
  emitFan(world, registry, boss.x, boss.y, crescent, BOSS_HULL_SOURCE_UID, (aim - divTrunc(DUEL_CRESCENT_SWEEP_ANG, 2)) & (ANGLE_PERIOD - 1));
  emitBossAttackCue(world, boss.x, boss.y, 'duel_crescent', aim);
  // DUEL ECHO (Threat 4+): the intensified echo blades arm with the crescent, so the pincer always closes in step.
  fireDuelEchoes(world, registry, bossDef, activeBossPhase(boss, bossDef), target);
  // MIRROR-SHOT: the rival answers with the LOCKED target pilot's own plane pattern (5 variants keyed by
  // weaponId). The volley aims at that pilot explicitly, never at whichever co-op partner happens to be nearer.
  const shots = duel.mirrorShots;
  const mirror =
    shots[target.weaponId] ??
    shots.wpn_spread ??
    shots.wpn_beam ??
    shots.wpn_flame ??
    shots.wpn_flamer ??
    shots.wpn_seeker ??
    shots.wpn_chakram;
  if (mirror !== undefined) {
    fireAttack(world, registry, bossDef, boss.x, boss.y, mirror, BOSS_HULL_SOURCE_UID, target);
    const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
    if (cue !== null) {
      cue.kind = 'duel_mirror';
      cue.xFx = boss.x;
      cue.yFx = boss.y;
      cue.weapon = target.weaponId;
    }
  }
}

/**
 * (a) `duel_ai`: deterministic player-reactive rival driving the root body. `strafe` follows the pilot's position
 * `lagTicks` ago, then a telegraphed dash along the locked line (every `feintEvery`-th dash is a dashed feint), a
 * punish window of × `punishDamageMult` damage, the crescent sweep + mirror shot, and back to strafing.
 * Returns false while the active phase has no duel (the authored motion then runs).
 */
function stepDuelAi(world: WorldState, registry: ContentRegistry, bossDef: BossDef): boolean {
  const duel = activeBossPhase(world.boss, bossDef).duel;
  if (duel === undefined) return false;
  const boss = world.boss;
  let target: PlayerState | null = boss.duelTargetPilot >= 0 ? (at(world.players, boss.duelTargetPilot) as PlayerState) : null;
  if (target === null || !target.active || target.status !== 'Alive') {
    target = nearestAlivePilot(world, boss.x, boss.y);
    boss.duelTargetPilot = target === null ? -1 : target.pilot;
  }
  if (target === null) {
    // Nobody left to duel: hold the line with every window closed.
    boss.vx = 0;
    boss.vy = 0;
    return true;
  }
  if (boss.duelPunishTicks > 0) boss.duelPunishTicks -= 1;
  // Lagged strafe ring: read the oldest sample (the pilot's position `lagTicks` ago) BEFORE this tick's write
  // advances the head over it, then push the newest sample.
  let laggedX = target.x;
  const lag = boss.duelLagXFx;
  const lagCount = lag.length;
  if (lagCount > 0) {
    laggedX = at(lag, (boss.duelLagHead + 1) % lagCount) as number;
    boss.duelLagHead = (boss.duelLagHead + 1) % lagCount;
    lag[boss.duelLagHead] = target.x;
  }
  const prevX = boss.x;
  const prevY = boss.y;
  const feint = duel.feintEvery > 0 && boss.duelCombo > 0 && boss.duelCombo % duel.feintEvery === 0;
  switch (boss.duelState) {
    case BOSS_DUEL_STATE.STRAFE: {
      laggedX = clampInt(laggedX, 0, PLAYFIELD_W_FX);
      const hoverY = clampInt(duel.hoverYFx, 0, PLAYFIELD_H_FX);
      const step = minInt(BOSS_PATH_MAX_STEP_FX, maxInt(1, duel.strafeSpeedFx));
      if (fxWithinRadius(boss.x, boss.y, laggedX, hoverY, step)) {
        boss.x = laggedX;
        boss.y = hoverY;
      } else {
        const vel = fxAimVelocityInto(laggedX - boss.x, hoverY - boss.y, step, BOSS_AIM_SCRATCH);
        boss.x = clampInt(boss.x + vel.vx, 0, PLAYFIELD_W_FX);
        boss.y = clampInt(boss.y + vel.vy, 0, PLAYFIELD_H_FX);
      }
      boss.duelTimer -= 1;
      if (boss.duelTimer <= 0) {
        boss.duelCombo += 1;
        const isFeint = duel.feintEvery > 0 && boss.duelCombo % duel.feintEvery === 0;
        let lockAng = fxAtan2(target.y - boss.y, target.x - boss.x);
        if (isFeint) lockAng = (lockAng + duel.feintAngleAng) & (ANGLE_PERIOD - 1);
        boss.duelLockAng = lockAng & (ANGLE_PERIOD - 1);
        boss.duelLockXFx = target.x;
        boss.duelLockYFx = target.y;
        boss.duelState = BOSS_DUEL_STATE.TELEGRAPH;
        boss.duelTimer = maxInt(1, resolveT5TelegraphTicks(world, duel.telegraphTicks, duel.threatTelegraph));
        emitBossAttackCue(world, boss.x, boss.y, 'duel_telegraph', boss.duelLockAng);
      }
      break;
    }
    case BOSS_DUEL_STATE.TELEGRAPH: {
      boss.duelTimer -= 1;
      if (boss.duelTimer <= 0) {
        boss.duelState = BOSS_DUEL_STATE.DASH;
        boss.duelTimer = maxInt(1, duel.dashTicks);
        emitBossAttackCue(world, boss.x, boss.y, feint ? 'duel_feint' : 'duel_dash', boss.duelLockAng);
      }
      break;
    }
    case BOSS_DUEL_STATE.DASH: {
      const step = minInt(BOSS_PATH_MAX_STEP_FX, maxInt(0, duel.dashSpeedFx));
      boss.x = clampInt(boss.x + fxMul(fxCos(boss.duelLockAng), step), 0, PLAYFIELD_W_FX);
      boss.y = clampInt(boss.y + fxMul(fxSin(boss.duelLockAng), step), 0, PLAYFIELD_H_FX);
      boss.duelTimer -= 1;
      if (boss.duelTimer <= 0) {
        boss.duelState = BOSS_DUEL_STATE.PUNISH;
        boss.duelTimer = maxInt(1, duel.punishTicks);
        boss.duelPunishTicks = boss.duelTimer;
        boss.duelPunishMultBps = maxInt(1, duel.punishDamageMult) * BPS_ONE;
        emitBossAttackCue(world, boss.x, boss.y, 'duel_punish');
      }
      break;
    }
    case BOSS_DUEL_STATE.PUNISH: {
      boss.duelTimer -= 1;
      if (boss.duelTimer <= 0) {
        boss.duelPunishTicks = 0;
        boss.duelPunishMultBps = BPS_ONE;
        boss.duelState = BOSS_DUEL_STATE.CRESCENT;
        boss.duelTimer = DUEL_CRESCENT_HOLD_TICKS;
        fireDuelFinisher(world, registry, bossDef, duel, target);
      }
      break;
    }
    default: {
      // The crescent hold also outlasts any fixed-angle mirror beam: strafing would drag it sideways off its telegraph.
      boss.duelTimer = maxInt(0, boss.duelTimer - 1);
      if (boss.duelTimer <= 0 && !bossHasFixedAngleBeam(world)) {
        boss.duelState = BOSS_DUEL_STATE.STRAFE;
        boss.duelTimer = maxInt(1, duel.strafeTicks);
      }
      break;
    }
  }
  boss.vx = boss.x - prevX;
  boss.vy = boss.y - prevY;
  return true;
}

/**
 * (f) Mine-grappling claws: a claw holds a destructible mine at its tip for `holdTicks`; a fuse or contact
 * detonation deals `damageSub` to the holder, and a player shot that destroys it deals × 3 (`combat.ts`).
 */
function stepGrabOrdnance(world: WorldState, registry: ContentRegistry, bossDef: BossDef): void {
  const enemies = world.pools.enemies;
  const bullets = world.pools.enemyBullets;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
    const part = findPart(bossDef, slot.bossPartId);
    const grab = part?.grabOrdnance;
    if (grab === undefined) continue;
    if (slot.grabHeldBulletUid >= 0) {
      let held: EnemyBulletSlot | null = null;
      for (let j = nextLiveBullet(bullets, 0); j < bullets.length; j = nextLiveBullet(bullets, j + 1)) {
        const b = at(bullets, j);
        if (b.uid === slot.grabHeldBulletUid && b.heldByEnemyUid === slot.uid) {
          held = b;
          break;
        }
      }
      if (held === null) {
        slot.grabHeldBulletUid = -1;
      } else {
        // The claw carries its mine: it never drifts off the tip.
        held.x = slot.x;
        held.y = slot.y;
        continue;
      }
    }
    if (slot.grabCooldownTicks > 0) {
      // A claw staggered by its mine detonating (`jamScaleBps` = 0) waits out the jam before it grips again.
      if (jamTimerAdvances(world, slot)) slot.grabCooldownTicks -= 1;
      continue;
    }
    if (enemyIntangible(slot) || slot.x < 0 || slot.x > PLAYFIELD_W_FX || slot.y < 0 || slot.y > PLAYFIELD_H_FX) continue;
    const index = allocEnemyBullet(world);
    if (index === -1) continue;
    const b = at(bullets, index);
    const ordnanceKind = grab.attack.ordnanceKind ?? 'mine';
    const ord = registry.ordnance[ordnanceKind];
    b.x = slot.x;
    b.y = slot.y;
    b.spawnXFx = slot.x;
    b.spawnYFx = slot.y;
    b.vx = 0;
    b.vy = 0;
    b.radiusFx = grab.attack.bulletRadiusFx;
    b.lengthFx = 0;
    b.damageSub = grab.attack.bulletDamageSub;
    b.shape = grab.attack.bulletShape;
    b.grazeEligible = grab.attack.grazeEligible;
    b.ordnanceKind = ordnanceKind;
    b.hpSub = ord?.hpSub ?? 1_000;
    b.maxHpSub = b.hpSub;
    b.sourceEnemyUid = slot.uid;
    b.secondarySourceEnemyUid = -1;
    b.isBoss = false;
    b.isBeam = false;
    b.logicalBeamId = -1;
    b.telegraphTicks = 0;
    b.bindToSource = false;
    b.beamAngVelAng = 0;
    b.brakeAfterTicks = 0;
    b.maxAgeTicks = maxInt(1, grab.holdTicks);
    b.heldByEnemyUid = slot.uid;
    b.grabDamageSub = grab.damageSub;
    slot.grabHeldBulletUid = b.uid;
    slot.grabCooldownTicks = maxInt(0, grab.cooldownTicks);
    emitBossAttackCue(world, slot.x, slot.y, 'mine_grab');
  }
}

/** (f) Part regrowth: a broken part comes back after `delayTicks` while its `parentPartId` pump lives. */
function stepPartRegrowth(world: WorldState, registry: ContentRegistry, bossDef: BossDef): void {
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

/** D-084 T3+: the `combat.ts` revenge backstop: an alive pilot within 48 px of a break never eats a point-blank volley. */
function pilotWithinBreakRevengeSafeguard(world: WorldState, x: number, y: number): boolean {
  for (const pilot of world.players) {
    if (!pilot.active || pilot.status !== 'Alive') continue;
    if (fxWithinRadius(x, y, pilot.x, pilot.y, BOSS_BREAK_REVENGE_MIN_DIST_FX - 1)) return true;
  }
  return false;
}

/**
 * D-084 T5 chaining part-break: one `mortar_zone` telegraph ring lands on the break point and detonates
 * `BREAK_CHAIN_BURST_DELAY_TICKS` later (detonation blast + the 8-orb radial burst), through the ordinary
 * serialized hazard pool. It shares the volley's 48 px break-time backstop and its on-screen rule, and the
 * arena cleanup on boss defeat / timeout retires a pending ring with the fight.
 */
function scheduleBreakChainBurst(world: WorldState, x: number, y: number, damageSub: number): void {
  if (x < 0 || x > PLAYFIELD_W_FX || y < 0 || y > PLAYFIELD_H_FX) return;
  const idx = allocHazard(world);
  if (idx === -1) return;
  const h = at(world.pools.hazards, idx);
  h.kind = 'mortar_zone';
  h.shape = 'circle';
  h.pilot = -1;
  h.x = x;
  h.y = y;
  h.radiusFx = BREAK_CHAIN_BURST_RADIUS_FX;
  h.halfWFx = BREAK_CHAIN_BURST_RADIUS_FX;
  h.halfHFx = BREAK_CHAIN_BURST_RADIUS_FX;
  h.damageSub = damageSub;
  h.telegraphTicks = BREAK_CHAIN_BURST_DELAY_TICKS;
  h.remainingTicks = BREAK_CHAIN_BURST_LINGER_TICKS;
  h.maxTicks = BREAK_CHAIN_BURST_DELAY_TICKS;
  h.tickInterval = BREAK_CHAIN_BURST_LINGER_TICKS;
  h.budgetRemainingSub = MORTAR_BURST_ORB_COUNT;
  emitBossAttackCue(world, x, y, 'break_chain', BREAK_CHAIN_BURST_DELAY_TICKS);
}

/** D-084 T3 part-break revenge: fires `attack` where `part` broke (the dead part's uid is already gone). */
export function fireBossPartBreakRevenge(
  world: WorldState,
  registry: ContentRegistry,
  part: BossPartDef,
  x: number,
  y: number,
): void {
  const revenge = part.onBreakRevenge;
  if (revenge === undefined || world.rules.threatRank < (revenge.minThreatRank ?? 3)) return;
  const bossId = world.boss.bossId;
  if (bossId === null) return;
  // Point-blank backstop: a break beside an alive pilot answers with nothing (neither volley nor chain burst).
  if (pilotWithinBreakRevengeSafeguard(world, x, y)) return;
  // The volley belongs to the break point: a beam must not bind to the hull source and snap back to the hull centre.
  fireAttack(world, registry, registry.bosses[bossId], x, y, { ...revenge.attack, bindToSource: false }, BOSS_HULL_SOURCE_UID);
  // D-084 T5 chaining break: Threat 5 answers every part break with one telegraphed secondary burst 30 t later.
  if (world.rules.threatRank >= 5) scheduleBreakChainBurst(world, x, y, revenge.attack.bulletDamageSub);
}

/** True while `part` owns a T3+ break-revenge volley that fires at the active Threat Rank. */
export function bossPartBreaksAtThreat(world: WorldState, part: BossPartDef): boolean {
  const revenge = part.onBreakRevenge;
  return revenge !== undefined && world.rules.threatRank >= (revenge.minThreatRank ?? 3);
}
