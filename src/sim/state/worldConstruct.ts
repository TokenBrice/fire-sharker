/**
 * WorldState construction: launch-spec resolution, `createWorldState` with tick-0 build injection, and the
 * pilot / boss sub-state factories and resets the systems reuse.
 */
import type { DoctrineKitDef, DoctrineKitId } from '@content/doctrineKits';
import type { SystemModuleDef, SystemModuleId } from '@content/systemModules';
import {
  isClassicSectorId,
  resolveCampaignOrder,
  type CampaignSectorId,
  type ContentRegistry,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import type { LaunchRunSpecV4, PilotStatBlock } from '@content/v07SimTypes';
import type { WeaponPlaneDef } from '@content/weaponPlanes';
import type { WeaponUpgradeDef, WeaponUpgradeId } from '@content/weaponUpgrades';
import {
  BEAM_GRAZE_RING_SLOTS,
  BPS_ONE,
  BOSS_TRAIL_SAMPLES,
  GRAZE_MOMENTUM_MAX_BPS,
  MAX_ACTIVE_FORMATIONS,
  MAX_WEAPON_LEVEL,
  MAX_WING_PODS,
  PLAYFIELD_W_FX,
  PLAYER_MAX_Y_FX,
  POD_TRAIL_SAMPLES,
  POD_TRAIL_STEP_FX,
  SCROLL_BASE_FX,
  SIM_SCHEMA_VERSION,
  SORTIE_MULT_MAX_BPS,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  TICK_NEVER,
} from '@sim/constants';
import { ANGLE_UP, clampInt, divTrunc, fxFromInt } from '@sim/math/fixed';
import { LOOT_RNG_SALT, SIM_RNG_SALT, createRng } from '@sim/math/rng';
import { createEventRing } from './events';
import { createPools, createSlowFieldPool } from './pools';
import { derivePilotStats } from '@sim/systems/pilotStatsMut';
import {
  applyDoctrineKitToPilot,
  applyPracticeSnapshotToPilot,
  createEmptyRefitOfferState,
  effectiveParModuleCountForThreat,
} from '@sim/systems/refitOffer';
import {
  BOSS_DUEL_STATE,
  DEFAULT_WORLD_RULES,
  type BossRuntimeState,
  type FormationSlot,
  type PlayerState,
  type StageMechanicsState,
  type WorldInitOptions,
  type WorldInitTables,
  type WorldRules,
  type WorldState,
} from './worldTypes';

/** 0-based index of `sectorId` inside its campaign order (Core 6 / Classic 10). */
export function campaignSectorIndexOf(registry: ContentRegistry, sectorId: CampaignSectorId): number {
  const order = isClassicSectorId(sectorId) ? resolveCampaignOrder(registry, sectorId) : registry.sectorOrder;
  const idx = order.indexOf(sectorId as never);
  if (idx < 0) throw new Error(`campaignSectorIndexOf: unknown sector '${sectorId}'`);
  return idx;
}

/** Rules for a frozen `LaunchRunSpecV4` (Boss Practice never banks rewards; Full-Clear is Campaign only). */
export function worldRulesFromLaunchSpec(spec: LaunchRunSpecV4, registry: ContentRegistry): WorldRules {
  const campaign = spec.runKind === 'campaign';
  if (spec.practiceBossId !== null && !Object.hasOwn(registry.bosses, spec.practiceBossId)) {
    throw new Error(`worldRulesFromLaunchSpec: unknown practice boss '${spec.practiceBossId}'`);
  }
  return {
    runKind: spec.runKind,
    campaignMode: spec.campaignMode,
    arcadePure: spec.arcadePure,
    threatRank: spec.threatRank,
    startSectorIndex: campaignSectorIndexOf(registry, spec.startSectorId),
    startSegmentIndex: spec.startSegmentIndex,
    maxSectorIndex: spec.maxSectorIndex,
    maxWeaponLevel: MAX_WEAPON_LEVEL,
    practicePhase: spec.practicePhase,
    practiceBossId: spec.practiceBossId,
    rewardsEnabled: spec.runKind !== 'boss_practice',
    fullClearEligible: campaign,
    sortieMultCapBps: SORTIE_MULT_MAX_BPS,
    grazeMomentumMaxBps: GRAZE_MOMENTUM_MAX_BPS,
  };
}

/** Converts a frozen `LaunchRunSpecV4` (live launch, checkpoint resume, replay) into `createWorldState` input. */
export function worldInitFromLaunchSpec(
  spec: LaunchRunSpecV4,
  registry: ContentRegistry,
  contentHash: number = registry.contentHash,
): WorldInitOptions {
  const rules = worldRulesFromLaunchSpec(spec, registry);
  return {
    contentHash,
    runSeed: spec.seed,
    mode: spec.mode,
    sectorId: spec.startSectorId,
    sectorIndex: rules.startSectorIndex,
    registry,
    startWeaponLevel: spec.startWeaponLevel,
    initialAutofire: spec.initialAutofire,
    rules,
    doctrineKits: spec.doctrineKits,
    practiceSnapshot: spec.practiceSnapshot,
    weapons: spec.weapons,
  };
}

/* ------------------------------------------------------------------ */
/* Construction                                                        */
/* ------------------------------------------------------------------ */

const SPAWN_MARGIN_PX = 24;
const COOP_SPREAD_PX = 24;

function blankStatBlock(): PilotStatBlock {
  return {
    hitboxRadiusFx: 0,
    moveSpeedFx: 0,
    focusSpeedFx: 0,
    grazeRadiusFx: 0,
    maxShieldCharges: 0,
    maxBombs: 0,
    capacitorRateBonusBps: 0,
    grazeCapBonusBps: 0,
    killCapBonusBps: 0,
    emergencyCapBonusBps: 0,
    bombFragRateBonusBps: 0,
    shatterLockoutTicks: 0,
    minRechargeTicks: 0,
    tractorRadiusFx: 0,
    pickupCollectRadiusFx: 0,
    systemFlags: 0,
  };
}

function freshBeamGrazeRing(ids: number[], expires: number[]): void {
  ids.length = 0;
  expires.length = 0;
  for (let i = 0; i < BEAM_GRAZE_RING_SLOTS; i++) {
    ids.push(-1);
    expires.push(0);
  }
}

function createPlayer(
  pilot: 0 | 1,
  active: boolean,
  weaponId: WeaponId,
  x: number,
  y: number,
  weaponLevel: WeaponLevel,
  autofire: boolean,
  tables: WorldInitTables,
  rules: WorldRules,
): PlayerState {
  if (!Object.hasOwn(tables.weaponPlanes, weaponId)) throw new Error(`createWorldState: unknown weapon '${weaponId}'`);
  const stats = derivePilotStats(blankStatBlock(), weaponId, 0, tables);
  const plane = tables.weaponPlanes[weaponId];
  const beamGrazeBeamIds: number[] = [];
  const beamGrazeExpiresTicks: number[] = [];
  freshBeamGrazeRing(beamGrazeBeamIds, beamGrazeExpiresTicks);
  return {
    pilot,
    active,
    status: active ? 'Alive' : 'SittingOut',
    weaponId,
    weaponLevel,
    pIconsInTier: 0,
    combatStats: stats,
    upgradeMask: 0,
    modules: [],
    moduleMask: 0,
    moduleRerollsRemaining: rules.arcadePure ? 0 : 1,
    x,
    y,
    prevX: x,
    prevY: y,
    lives: plane.lives,
    bombs: plane.startBombs,
    bombHolding: false,
    bombHoldTicks: 0,
    shieldCharges: plane.startShieldCharges,
    capacitorGauge: 0,
    bombFragmentGauge: 0,
    chargeMintCooldownTicks: 0,
    iFrames: 0,
    capacitorLockoutTicks: 0,
    deathbombWindowTicks: 0,
    lastShatterTick: TICK_NEVER,
    shatterWindowTicks: [TICK_NEVER, TICK_NEVER],
    activeCooldownTicks: 0,
    dashTicksRemaining: 0,
    dashVx: 0,
    dashVy: 0,
    fireCooldownTicks: 0,
    droneCooldownTicks: 0,
    autofireEnabled: autofire,
    prevInputMask: 0,
    chillTicks: 0,
    chillCdAccumBps: 0,
    volleyCounter: 0,
    beamResonanceTargetUid: -1,
    beamResonanceHits: 0,
    beamHitRemainder: 0,
    bossDpsWindowStartTick: -1,
    bossDpsWindowDmgSub: 0,
    cadenceAccumBps: 0,
    seekerRrIndex: 0,
    waspCapOverflowAccum: 0,
    beamGrazeBeamIds,
    beamGrazeExpiresTicks,
    beacon: {
      active: false,
      x: 0,
      y: 0,
      remainingTicks: 0,
      touchedByPartner: false,
      preDeathLevel: 1,
      preDeathPIcons: 0,
      interveningPIcons: 0,
      interveningPaidPIcons: 0,
    },
    stats: { grazes: 0, kills: 0, shatters: 0, deaths: 0, bombsUsed: 0, deathbombs: 0 },
    hitStopLatchedInputMask: 0,
    focused: false,
    focusHeldTicks: 0,
    focusPhysicalStreakTicks: 0,
    focusCoastTicks: 0,
    stillTicks: 0,
    moveDirX: 0,
    steerBps: 0,
    overhaulRegs: [0, 0, 0, 0, 0, 0, 0, 0],
    echoX: 0,
    echoY: 0,
    echoTicks: 0,
    echoCooldownTicks: 0,
    stasisGauge: 0,
    stasisActive: false,
    wingmanActive: false,
    wingmanEnemyId: '',
    wingmanX: 0,
    wingmanY: 0,
    wingmanTicks: 0,
    wingmanFireTimer: 0,
    wingmanPhase: 0,
    hijackCooldownTicks: 0,
    carpetBlastsLeft: 0,
    carpetTimer: 0,
    carpetX: 0,
    carpetY: 0,
    carpetStepFx: 0,
    carpetBudgetSub: 0,
    demolitionRefunded: false,
    trophyGuardUses: 0,
    podTrailX: [],
    podTrailY: [],
    podTrailHead: 0,
    podTrailResidualFx: 0,
    podPosX: [],
    podPosY: [],
    podAimAng: [],
  };
}

/** Populates the pilot's wing-pod trail straight aft behind `(p.x, p.y)` spaced by `POD_TRAIL_STEP_FX`. */
export function initPilotPodTrail(p: PlayerState): void {
  p.podTrailHead = 0;
  p.podTrailResidualFx = 0;
  p.podTrailX.length = POD_TRAIL_SAMPLES;
  p.podTrailY.length = POD_TRAIL_SAMPLES;
  for (let i = 0; i < POD_TRAIL_SAMPLES; i++) {
    // Lag `i` lives at `head - i` (head = 0), the order `seeker.ts` reads the ring in.
    const slot = (0 - i) & (POD_TRAIL_SAMPLES - 1);
    p.podTrailX[slot] = p.x;
    p.podTrailY[slot] = p.y + i * POD_TRAIL_STEP_FX;
  }
  p.podPosX.length = MAX_WING_PODS;
  p.podPosY.length = MAX_WING_PODS;
  p.podAimAng.length = MAX_WING_PODS;
  for (let k = 0; k < MAX_WING_PODS; k++) {
    p.podPosX[k] = p.x;
    p.podPosY[k] = p.y + (k + 1) * 3_072;
    p.podAimAng[k] = ANGLE_UP;
  }
}

/** Fresh trail ring: every sample at (`xFx`, `yFx`). */
function freshTrail(xFx: number, yFx: number): { readonly xs: number[]; readonly ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < BOSS_TRAIL_SAMPLES; i++) {
    xs.push(xFx);
    ys.push(yFx);
  }
  return { xs, ys };
}

/** Cancel movement without refunding the Active cooldown. */
export function clearDash(p: PlayerState): void {
  p.dashTicksRemaining = 0;
  p.dashVx = 0;
  p.dashVy = 0;
}

/**
 * Sector-start reset of the per-pilot Refit v2 transients (Overhaul registers, Focus / movement counters,
 * Phantom Echo hologram, Hijack wingman, a held bomb or Carpet Run in flight, inputs latched in a hit-stop). Active
 * cooldowns carry over like other pilot timers; a Stasis Field pilot starts every sector with a full gauge.
 */
export function resetPilotOverhaulSectorState(p: PlayerState): void {
  clearDash(p);
  for (let i = 0; i < p.overhaulRegs.length; i++) p.overhaulRegs[i] = 0;
  p.focused = false;
  p.focusHeldTicks = 0;
  p.focusPhysicalStreakTicks = 0;
  p.focusCoastTicks = 0;
  p.stillTicks = 0;
  p.moveDirX = 0;
  p.steerBps = 0;
  p.echoTicks = 0;
  p.wingmanActive = false;
  p.wingmanEnemyId = '';
  p.wingmanTicks = 0;
  p.wingmanFireTimer = 0;
  p.wingmanPhase = 0;
  p.stasisActive = false;
  if ((p.combatStats.systemFlags & SYS_FLAG.STASIS_FIELD) !== 0) p.stasisGauge = SYSTEM_MODULE_PARAMS.stasisGaugeMax;
  p.carpetBlastsLeft = 0;
  p.carpetTimer = 0;
  p.carpetBudgetSub = 0;
  p.demolitionRefunded = false;
  p.bombHolding = false;
  p.bombHoldTicks = 0;
  p.hitStopLatchedInputMask = 0;
  initPilotPodTrail(p);
}

function idleFormationSlot(): FormationSlot {
  return { id: 0, spawned: 0, remaining: 0, killedByPlayer: 0, totalExpected: 0 };
}

export function createFormationSlots(): FormationSlot[] {
  const slots: FormationSlot[] = [];
  for (let i = 0; i < MAX_ACTIVE_FORMATIONS; i++) slots.push(idleFormationSlot());
  return slots;
}

export function createBossState(): BossRuntimeState {
  const trail = freshTrail(0, 0);
  return {
    active: false,
    bossId: null,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    entryRemainingTicks: 0,
    elapsedTicks: 0,
    phaseIndex: 0,
    aliveHardpointsAtTickStart: 0,
    totalHardpoints: 0,
    destroyedHardpoints: 0,
    coreUid: -1,
    coreUids: [],
    coreHpSub: 0,
    coreMaxHpSub: 0,
    defeated: false,
    timedOut: false,
    fullDismantled: false,
    phaseAddsPaid: false,
    hazardState: 'idle',
    hazardTicks: 0,
    hazardDwellTicks: 0,
    hazardOriginX: 0,
    hazardOriginY: 0,
    motionState: { waypointIndex: 0, dwellTicks: 0, phaseAng: 0 },
    attackTimers: [],
    spawnCursor: 0,
    enrageVariant: 0,
    windForceFx: 0,
    windTelegraphTicks: 0,
    windActiveTicks: 0,
    windCycleTick: 0,
    coopSoloRescaled: false,
    summonTimers: [],
    summonPayoutCount: 0,
    shutterCycleTick: 0,
    lastBombDamageTick: TICK_NEVER,
    bombDamageCapSub: 0,
    formIndex: 0,
    formCount: 1,
    phaseTicks: 0,
    bodyXFx: [0],
    bodyYFx: [0],
    bodyAng1024: [0],
    bodyDetachedMask: 0,
    trailXFx: trail.xs,
    trailYFx: trail.ys,
    trailHead: 0,
    trailResidualFx: 0,
    poseXFx: [],
    poseYFx: [],
    poseAngle1024: [],
    escaped: false,
    regrowTimers: [],
    duelState: BOSS_DUEL_STATE.IDLE,
    duelTimer: 0,
    duelCombo: 0,
    duelTargetPilot: -1,
    duelLockXFx: 0,
    duelLockYFx: 0,
    duelLockAng: 0,
    duelPunishTicks: 0,
    duelPunishMultBps: BPS_ONE,
    duelLagXFx: [],
    duelLagHead: 0,
  };
}

function createStageMechanicsState(): StageMechanicsState {
  return {
    sectorIndex: -1,
    segmentIndex: -1,
    eventTimers: [],
    windTelegraphTicks: 0,
    windActiveTicks: 0,
    windPendingFx: 0,
    searchlightSpotTicks: [0, 0],
    searchlightCooldownTicks: [0, 0],
  };
}

/**
 * Tick-0 Doctrine Kit / Boss Practice snapshot injection (zero modals). Kits inject the first
 * `parOverhaulCount` Overhaul bits and `effectiveParModuleCount` chassis-legal modules of the
 * sector's par build; a snapshot for the pilot's own plane wins over a kit, any other snapshot is ignored.
 */
function injectLaunchBuilds(
  world: WorldState,
  init: WorldInitOptions,
  tables: WorldInitTables,
): void {
  const kits = init.doctrineKits;
  const snapshots = init.practiceSnapshot;
  if (kits === undefined && snapshots === undefined) return;
  const parBuilds = tables.draftSchedule.parBuildBySector;
  const sectorIndex = clampInt(init.sectorIndex, 0, maxInt0(parBuilds.length - 1));
  const par = parBuilds[sectorIndex];
  let parOverhauls = par?.parOverhaulCount ?? 0;
  if (isClassicSectorId(init.sectorId)) {
    // D-085: Core uses Schedule B (S5×2, S9 empty); Classic Practice/replays keep its C1–C9 cadence.
    parOverhauls = 0;
    for (const entry of tables.draftSchedule.classic) {
      if (entry.sectorIndex >= sectorIndex) continue;
      for (const slot of entry.postBossSlots) if (slot === 'overhaul') parOverhauls += 1;
    }
  }
  // Classic Practice intentionally uses the Core module par table too. Drop-In is Core-only.
  const parModules = effectiveParModuleCountForThreat(sectorIndex, world.rules.threatRank, tables);
  for (const pilot of [0, 1] as const) {
    const p = world.players[pilot];
    // Arcade Pure flies the bare airframe: a stored practice build is never installed.
    const snapshot = world.rules.arcadePure ? null : snapshots?.[pilot];
    const kitId = kits?.[pilot];
    if (snapshot !== null && snapshot !== undefined && snapshot.weaponId === p.weaponId) {
      applyPracticeSnapshotToPilot(p, snapshot, tables);
      p.weaponLevel = clampInt(snapshot.weaponLevel, 1, world.rules.maxWeaponLevel) as WeaponLevel;
      continue;
    }
    if (kitId !== null && kitId !== undefined && kitWeaponMatches(tables, kitId, p.weaponId)) {
      applyDoctrineKitToPilot(p, kitId, parOverhauls, parModules, tables);
    }
  }
}

function maxInt0(n: number): number {
  return n < 0 ? 0 : n;
}

function kitWeaponMatches(tables: WorldInitTables, kitId: DoctrineKitId, weaponId: WeaponId): boolean {
  if (!Object.hasOwn(tables.doctrineKits, kitId)) return false;
  const kit: DoctrineKitDef = tables.doctrineKits[kitId];
  return kit.weaponId === weaponId;
}

export function createWorldState(init: WorldInitOptions): WorldState {
  const tables = init.registry ?? EMPTY_TABLES;
  const weapons = init.weapons;
  const coop = init.mode === 'coop' && weapons[1] !== null;
  const centerX = divTrunc(PLAYFIELD_W_FX, 2);
  const spawnY = PLAYER_MAX_Y_FX - fxFromInt(SPAWN_MARGIN_PX);
  const spread = coop ? fxFromInt(COOP_SPREAD_PX) : 0;
  const rules: WorldRules = { ...DEFAULT_WORLD_RULES, ...init.rules };
  const startWeaponLevel = clampInt(init.startWeaponLevel, 1, rules.maxWeaponLevel) as WeaponLevel;
  const p1Weapon = weapons[0];
  const p2Weapon = weapons[1] ?? p1Weapon;
  const world: WorldState = {
    schemaVersion: SIM_SCHEMA_VERSION,
    contentHash: init.contentHash,
    runSeed: init.runSeed,
    mode: init.mode,
    rules,
    tick: 0,
    hitStopTicks: 0,
    nextUid: 1,
    bulletAllocCursor: 0,
    bulletHighWater: 0,
    phase: 'Playing',
    simRng: createRng(init.runSeed, SIM_RNG_SALT),
    lootRng: createRng(init.runSeed, LOOT_RNG_SALT),
    players: [
      createPlayer(0, true, p1Weapon, centerX - spread, spawnY, startWeaponLevel, init.initialAutofire[0], tables, rules),
      createPlayer(1, coop, p2Weapon, centerX + spread, spawnY, startWeaponLevel, init.initialAutofire[1], tables, rules),
    ],
    boss: createBossState(),
    timeline: {
      sectorId: init.sectorId,
      sectorIndex: init.sectorIndex,
      segmentIndex: rules.startSegmentIndex,
      segmentTick: 0,
      segmentKind: 'fixed_set_piece',
      isBossSegment: false,
      scrollSpeedFx: SCROLL_BASE_FX,
      totalScrollPxFx: 0,
      sectorStartScrollPxFx: 0,
      segmentScrollPxFx: 0,
      scrollSpawnCursor: 0,
      formations: createFormationSlots(),
      elasticVariantIndex: 0,
      elasticSubWaveIndex: 0,
      elasticSubWaveCleared: false,
      elasticWaitingForSeam: false,
      elasticSeamTargetFx: 0,
      spawnCursor: 0,
      sectorClearGraceTicks: 0,
      sectorClearInvuln: false,
      sectorNoHitValid: true,
      takeoffTicksRemaining: 0,
      takeoffTotalTicks: 0,
      noBossMiniBossWaitTicks: 0,
    },
    economy: {
      score: 0,
      medalChainBps: 0,
      grazeMomentumBps: 0,
      shatterDebtBps: 0,
      rawMedalsCollected: 0,
      extendsAwarded: 0,
      bankedRewards: { clearedBossIds: [], reachedBossIds: [], trueClear: false },
      fullDismantles: 0,
      noHitSectors: 0,
      trueClear: false,
    },
    refitOffer: createEmptyRefitOfferState(),
    pools: createPools(),
    slowFields: createSlowFieldPool(),
    stageWindForceFx: 0,
    stageMech: createStageMechanicsState(),
    events: createEventRing(),
  };
  injectLaunchBuilds(world, init, tables);
  initPilotPodTrail(world.players[0]);
  initPilotPodTrail(world.players[1]);
  return world;
}

/* ------------------------------------------------------------------ */
/* Blank canvas for clone / restore                                     */
/* ------------------------------------------------------------------ */

const BLANK_PLANE: WeaponPlaneDef = {
  weaponId: 'wpn_spread',
  shortKey: 'spread',
  code: '',
  callsign: '',
  displayName: '',
  pillar: 'mobility_skirmisher',
  pillarLabel: '',
  logicalW: 0,
  logicalH: 0,
  halfSpanPx: 0,
  noseOffsetFx: 0,
  hitboxRadiusFx: 0,
  moveSpeedFx: 0,
  focusSpeedFx: 0,
  grazeRadiusFx: 0,
  startBombs: 0,
  maxBombs: 0,
  maxShieldCharges: 0,
  startShieldCharges: 0,
  capacitorRateBonusBps: 0,
  lives: 0,
  chassisRule: 'heavy_ordnance_bay',
  ruleTitle: '',
  ruleSummary: '',
};

/** Shape-only tables for the restore canvas: every field is overwritten by `restoreValue`. */
export const EMPTY_TABLES: WorldInitTables = {
  weaponPlanes: {
    wpn_seeker: BLANK_PLANE,
    wpn_beam: BLANK_PLANE,
    wpn_spread: BLANK_PLANE,
    wpn_flamer: BLANK_PLANE,
    wpn_flame: BLANK_PLANE,
    wpn_chakram: BLANK_PLANE,
  },
  systemModules: {} as Readonly<Record<SystemModuleId, SystemModuleDef>>,
  weaponUpgrades: {} as Readonly<Record<WeaponUpgradeId, WeaponUpgradeDef>>,
  draftSchedule: { core: [], classic: [], parBuildBySector: [] },
  doctrineKits: {} as Readonly<Record<DoctrineKitId, DoctrineKitDef>>,
};
