/**
 * WorldState shape: state interfaces, rule defaults, launch / init contracts and pure read-only predicates.
 * Holds no mutator and never imports a system, so read-only consumers may value-import this module.
 *
 * v0.7: one weapon-bound aircraft per pilot (`weaponId` IS the plane), per-pilot resolved
 * `combatStats` (never aliased between P1/P2), Overhaul `upgradeMask`, System Module bays,
 * the deterministic Refit Bay (`refitOffer`) and a fixed 16-slot live-safe beam graze ring.
 */
import type { DoctrineKitDef, DoctrineKitId } from '@content/doctrineKits';
import type { RefitScheduleEntry } from '@content/draftSchedule';
import type { SystemModuleId } from '@content/systemModules';
import type { BossId, CampaignSectorId, SegmentDef, WeaponId, WeaponLevel } from '@content/types';
import type {
  PilotStatBlock,
  PracticeBuildSnapshot,
  RefitOfferState,
  V07CampaignMode,
  V07PilotStatTables,
  V07RunKind,
  V07RunMode,
  V07RunPhase,
} from '@content/v07SimTypes';
import type { WeaponUpgradeDef, WeaponUpgradeId } from '@content/weaponUpgrades';
import { GRAZE_MOMENTUM_MAX_BPS, MAX_WEAPON_LEVEL, SORTIE_MULT_MAX_BPS } from '@sim/constants';
import type { RngState } from '@sim/math/rng';
import type { SimEventRing } from './events';
import type { SimPools, SlowFieldSlot } from './pools';

export type PilotStatus = 'Alive' | 'PendingDeathbomb' | 'DownedBeacon' | 'SittingOut' | 'Eliminated';
/** `RunPhase = 'Playing' | 'RefitOffer' | 'SectorClear' | 'Victory' | 'GameOver'` (twin of `V07RunPhase`). */
export type RunPhase = V07RunPhase;
export type SegmentKind = SegmentDef['kind'];
export type BossHazardState = 'idle' | 'warning' | 'burning' | 'cooldown';

/* ------------------------------------------------------------------ */
/* State interfaces                                                    */
/* ------------------------------------------------------------------ */

export interface PlayerStats {
  grazes: number;
  kills: number;
  shatters: number;
  deaths: number;
  bombsUsed: number;
  deathbombs: number;
}

export interface RescueBeaconState {
  active: boolean;
  x: number;
  y: number;
  remainingTicks: number;
  touchedByPartner: boolean;
  preDeathLevel: WeaponLevel;
  preDeathPIcons: number;
  interveningPIcons: number;
  /** Subset of `interveningPIcons` whose physical pickup already paid the surplus bonus. */
  interveningPaidPIcons: number;
}

export interface PlayerState {
  pilot: 0 | 1;
  active: boolean;
  status: PilotStatus;
  /** Weapon-bound aircraft id (picking the weapon IS picking the plane). */
  weaponId: WeaponId;
  weaponLevel: WeaponLevel;
  /** P icons collected toward the next tier (`P_ICONS_FOR_NEXT_TIER[weaponLevel - 1]`). */
  pIconsInTier: number;
  /** Resolved per-pilot combat stats (chassis + System Modules); never aliased between pilots. */
  combatStats: PilotStatBlock;
  /** `u16` Overhaul bitmask (`bit = family * 3 + rank - 1`, bits `0..8`). */
  upgradeMask: number;
  /** Equipped System Modules (Module Bays, `<= 8`). */
  modules: SystemModuleId[];
  /** `u32` module mask (`1 << ordinal`). */
  moduleMask: number;
  moduleRerollsRemaining: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  lives: number;
  bombs: number;
  bombHolding: boolean;
  bombHoldTicks: number;
  shieldCharges: number;
  capacitorGauge: number;
  bombFragmentGauge: number;
  chargeMintCooldownTicks: number;
  iFrames: number;
  capacitorLockoutTicks: number;
  deathbombWindowTicks: number;
  lastShatterTick: number;
  shatterWindowTicks: [number, number];
  /** Cooldown of the ACTIVE module (Afterburner dash / Point-Defense drone share nothing else). */
  activeCooldownTicks: number;
  dashTicksRemaining: number;
  dashVx: number;
  dashVy: number;
  fireCooldownTicks: number;
  droneCooldownTicks: number;
  autofireEnabled: boolean;
  prevInputMask: number;
  /** S5 Cryo-zone chill debuff ticks (70% speed, +20% fractional cooldown). */
  chillTicks: number;
  /** Fractional cooldown accumulator in bps for exact +20% chill slow across all 5 weapons. */
  chillCdAccumBps: number;
  /** Monotonic volley counter (1-based ordinals drive every-Nth-volley Overhauls). */
  volleyCounter: number;
  beamResonanceTargetUid: number;
  beamResonanceHits: number;
  /** Every-10th-hit remainder for Tesla Pylon, shared across targets. */
  beamHitRemainder: number;
  /** `BOSS_DPS_WINDOW_TICKS` boss DPS rail window start (`-1` = none yet). */
  bossDpsWindowStartTick: number;
  bossDpsWindowDmgSub: number;
  /** Fractional cadence accumulator (bps) for exact Overhaul fire-rate bonuses. */
  cadenceAccumBps: number;
  /** Round-robin cursor for deterministic seeker target picks. */
  seekerRrIndex: number;
  /** Volt Wasp: full-shield Capacitor overflow accumulator (every `600_000` pays a `+5,000` Score burst). */
  waspCapOverflowAccum: number;
  /** Fixed 16-slot live-safe beam graze ring: logical beam key (`-1` = free). */
  beamGrazeBeamIds: number[];
  /** Fixed 16-slot live-safe beam graze ring: cooldown expiry tick (`0` = expired). */
  beamGrazeExpiresTicks: number[];
  beacon: RescueBeaconState;
  stats: PlayerStats;
  /** v0.8 R2: rising-edge input bits latched during `hitStopTicks > 0` and consumed on the first live tick. */
  hitStopLatchedInputMask: number;
  /* ---- Refit v2 Focus / movement plumbing (refit-v2.md §4.3; `stepFocusBookkeeping` once per tick after movement) ---- */
  /** Weapon Focus this tick, including Flywheel coast. */
  focused: boolean;
  /** Consecutive weapon Focus ticks. */
  focusHeldTicks: number;
  /** Flywheel qualification counts only uninterrupted physical Focus. */
  focusPhysicalStreakTicks: number;
  /** Flywheel weapon Focus ticks left after this tick. */
  focusCoastTicks: number;
  /** Consecutive ticks without positional change (0 while moving or not Alive). */
  stillTicks: number;
  /** Horizontal input direction this tick (`-1` / `0` / `1`). */
  moveDirX: number;
  /** Strafe lean (`-10_000..10_000`): eases toward `moveDirX × 10_000` by 800/tick while unfocused, else back to 0. */
  steerBps: number;
  /** Weapon-owned per-pilot scratch registers (8); each weapon file documents its map. Reset on sector start. */
  overhaulRegs: number[];
  /* ---- Refit v2 Active Modules (`systems/actives.ts`) ---- */
  /** Phantom Echo hologram (the weapon fires from (`echoX`, `echoY`) while `echoTicks > 0`). */
  echoX: number;
  echoY: number;
  echoTicks: number;
  echoCooldownTicks: number;
  /** Stasis Field gauge in thirds of a tick (`stasisGaugeMax` = 120 ticks) and held state. */
  stasisGauge: number;
  stasisActive: boolean;
  /** Hijack Tether wingman (`wingmanEnemyId` = the captured craft's enemy id; `wingmanPhase` 0 escort, 1 ram). */
  wingmanActive: boolean;
  wingmanEnemyId: string;
  wingmanX: number;
  wingmanY: number;
  wingmanTicks: number;
  wingmanFireTimer: number;
  wingmanPhase: number;
  hijackCooldownTicks: number;
  /* ---- Refit v2 Warheads (combatBombs.ts) ---- */
  /** Carpet Run in flight: blasts still to land, ticks to the next one, its centre and the per-blast climb. */
  carpetBlastsLeft: number;
  carpetTimer: number;
  carpetX: number;
  carpetY: number;
  carpetStepFx: number;
  /**
   * Boss-part damage budget left for the run's remaining blasts. `-1` = not yet claimed: the run claims the shared
   * boss bomb window (D-055) at its first blast that reaches a boss part (0 when another bomb or ram holds it).
   */
  carpetBudgetSub: number;
  /** Demolition Charges already refunded for the current detonation (at most one refund per bomb, Carpet Run included). */
  demolitionRefunded: boolean;
  /** Sovereign Trophy: fatal hits still negated in the current boss fight (refilled at `spawnBoss`). */
  trophyGuardUses: number;
  /* ---- Roster v2 Wing-Pods (schema 10) ---- */
  podTrailX: number[];
  podTrailY: number[];
  podTrailHead: number;
  podTrailResidualFx: number;
  podPosX: number[];
  podPosY: number[];
  podAimAng: number[];
}

export interface BossMotionState {
  waypointIndex: number;
  dwellTicks: number;
  phaseAng: number;
}

export interface BossRuntimeState {
  active: boolean;
  bossId: BossId | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  entryRemainingTicks: number;
  elapsedTicks: number;
  phaseIndex: number;
  aliveHardpointsAtTickStart: number;
  totalHardpoints: number;
  destroyedHardpoints: number;
  coreUid: number;
  coreUids: number[];
  coreHpSub: number;
  coreMaxHpSub: number;
  defeated: boolean;
  timedOut: boolean;
  fullDismantled: boolean;
  phaseAddsPaid: boolean;
  hazardState: BossHazardState;
  hazardTicks: number;
  hazardDwellTicks: number;
  hazardOriginX: number;
  hazardOriginY: number;
  motionState: BossMotionState;
  attackTimers: number[];
  spawnCursor: number;
  /** S4 Ornstein & Smough surviving-core enrage variant (0 = none). */
  enrageVariant: number;
  /** S5 Cryo-Carrier active horizontal wind force in Fx/tick (clamped to +/-MAX_WIND_FORCE_FX). */
  windForceFx: number;
  /** S5 Wind warning telegraph ticks remaining. */
  windTelegraphTicks: number;
  /** S5 Wind gust active ticks remaining. */
  windActiveTicks: number;
  /** S5 Phase-relative crosswind cycle tick counter (reset on phase transition). */
  windCycleTick: number;
  /** True once a co-op boss has been rescaled down for a solo survivor (`10_000 / 18_000`). */
  coopSoloRescaled: boolean;
  /** Per-summon-entry cooldown timers (e.g. S2 Dreadnought deck catapults). */
  summonTimers: number[];
  /** Boss adds paid (Score + Capacitor) in the current fight (capped per phase/boss). */
  summonPayoutCount: number;
  /** S3 Rail-Fortress alternating turret blast-shutter cycle tick counter. */
  shutterCycleTick: number;
  /** Tick of the last Smart Bomb damage on a boss part (`TICK_NEVER` when none); bombs inside `BOSS_BOMB_DAMAGE_COOLDOWN_TICKS` deal 0 boss damage. */
  lastBombDamageTick: number;
  /**
   * Shared Smart Bomb budget against this boss (SubHp): `scaleBps(bossDef.bombDamageCapSub, stage × Arcade-Pure)`
   * set at `spawnBoss` (never Threat / co-op scaled) and consumed by every bomb detonation.
   */
  bombDamageCapSub: number;
  /* ---- Boss Rig v2 (schema 8, D-080) ---- */
  /** (c) Active sequential form and the total number of forms (1 for a form-less boss). */
  formIndex: number;
  formCount: number;
  /** Ticks since the current phase (or form) was entered (`path` poses are phase-relative). */
  phaseTicks: number;
  /** (a) Body anchors (index 0 = the root `(x, y)`), facing angles and the detached (independent) bitmask. */
  bodyXFx: number[];
  bodyYFx: number[];
  bodyAng1024: number[];
  bodyDetachedMask: number;
  /** (b) `chain_follow` trail ring: the last 256 root samples (one every 2 px), newest at `trailHead`. */
  trailXFx: number[];
  trailYFx: number[];
  trailHead: number;
  /** Travel (Fx) since the last trail sample, in `[0, BOSS_TRAIL_SAMPLE_FX)`. */
  trailResidualFx: number;
  /** Per-part solved pose transforms (index = `BossDef.parts` order); a broken parent keeps its last transform. */
  poseXFx: number[];
  poseYFx: number[];
  poseAngle1024: number[];
  /** A destructible hardpoint left the field alive (runaway rail car, hull swap): forfeits Full Dismantle. */
  escaped: boolean;
  /** Part regrowth countdowns (index = `BossDef.parts` order; 0 = not pending). */
  regrowTimers: number[];
  /** (a) `duel_ai` state machine: state, timer, combo counter, target pilot, locked line and punish window. */
  duelState: number;
  duelTimer: number;
  duelCombo: number;
  duelTargetPilot: 0 | 1 | -1;
  duelLockXFx: number;
  duelLockYFx: number;
  duelLockAng: number;
  /** Punish window ticks remaining (boss parts take `duelPunishMultBps` of every hit while > 0). */
  duelPunishTicks: number;
  duelPunishMultBps: number;
  /** Lagged-strafe ring of the target pilot positions (newest at `duelLagHead`). */
  duelLagXFx: number[];
  duelLagHead: number;
}

/** `BossRuntimeState` pieces reset by `spawnBoss` are sized from the boss def; see `createBossState`. */
export const BOSS_DUEL_STATE = {
  /** Inactive (no `duel_ai` phase). */
  IDLE: 0,
  STRAFE: 1,
  TELEGRAPH: 2,
  DASH: 3,
  PUNISH: 4,
  CRESCENT: 5,
} as const;

/** Core V2 stage-mechanics runtime (segment-clock hazard events, wind, searchlight acquisition). */
export interface StageMechanicsState {
  /** Campaign sector index + timeline segment index the event timers were built for (-1 = none yet). */
  sectorIndex: number;
  segmentIndex: number;
  /** Countdown to each `StageHazardEventDef` of the active segment. */
  eventTimers: number[];
  /** Stage wind telegraph / active ticks remaining (0 = calm); `WorldState.stageWindForceFx` is the live force. */
  windTelegraphTicks: number;
  windActiveTicks: number;
  /** Force (Fx per tick, signed) of the telegraphing / active stage wind. */
  windPendingFx: number;
  /** Per pilot: ticks spent continuously inside a searchlight cone, and the re-lock cooldown after a shot. */
  searchlightSpotTicks: number[];
  searchlightCooldownTicks: number[];
}

/** One fixed-capacity squadron tracker slot; `id === 0` marks it idle. */
export interface FormationSlot {
  id: number;
  /** Members registered so far, whatever their fate. */
  spawned: number;
  /** Members still alive on the field. */
  remaining: number;
  /** Members destroyed by player damage. */
  killedByPlayer: number;
  /** Members the wave will have registered once it has fully spawned. */
  totalExpected: number;
}

export interface TimelineState {
  /** Active sector (Core `SectorId` or Classic `ClassicSectorId`, resolved through `resolveSectorDef`). */
  sectorId: CampaignSectorId;
  sectorIndex: number;
  segmentIndex: number;
  segmentTick: number;
  segmentKind: SegmentKind;
  isBossSegment: boolean;
  scrollSpeedFx: number;
  totalScrollPxFx: number;
  /** Cumulative `totalScrollPxFx` recorded when the current sector began (stage-local terrain origin). */
  sectorStartScrollPxFx: number;
  /** Scroll distance travelled inside the current `scroll_map` segment (reset on every segment entry). */
  segmentScrollPxFx: number;
  /** Scroll-anchored spawns dispatched so far in the current `scroll_map` segment (reset on every segment entry). */
  scrollSpawnCursor: number;
  /** Fixed-capacity squadron formation tracker (cleared by `initSectorTimeline`). */
  formations: FormationSlot[];
  elasticVariantIndex: number;
  elasticSubWaveIndex: number;
  elasticSubWaveCleared: boolean;
  elasticWaitingForSeam: boolean;
  elasticSeamTargetFx: number;
  spawnCursor: number;
  sectorClearGraceTicks: number;
  sectorClearInvuln: boolean;
  sectorNoHitValid: boolean;
  /** Remaining ticks in the deterministic runway takeoff intro (0 when normal flight control is active). */
  takeoffTicksRemaining: number;
  /** Total ticks of the active sector's takeoff intro (0 when none). */
  takeoffTotalTicks: number;
  /** Post-scroll hold ticks waiting for remaining mini-bosses to clear on no-end-boss stages (e.g. Classic S1). */
  noBossMiniBossWaitTicks: number;
}

/** Rewards a run banks for the profile (derived Boss Practice / Drop-In / Threat access read these). */
export interface RunRewardsState {
  clearedBossIds: BossId[];
  reachedBossIds: BossId[];
  trueClear: boolean;
}

export interface EconomyState {
  score: number;
  medalChainBps: number;
  grazeMomentumBps: number;
  shatterDebtBps: number;
  rawMedalsCollected: number;
  extendsAwarded: number;
  bankedRewards: RunRewardsState;
  fullDismantles: number;
  noHitSectors: number;
  trueClear: boolean;
}

/** Frozen launch rules carried by the world (v0.7: zero Hangar, zero Mirror, zero contracts). */
export interface WorldRules {
  readonly runKind: V07RunKind;
  readonly campaignMode: V07CampaignMode;
  /** Arcade Pure: no Refits, P-levels only, `ARCADE_PURE_BOSS_HP_BPS`, no Module rerolls. */
  readonly arcadePure: boolean;
  readonly threatRank: number;
  readonly startSectorIndex: number;
  readonly startSegmentIndex: number;
  readonly maxSectorIndex: number;
  readonly maxWeaponLevel: WeaponLevel;
  readonly practicePhase: 1 | 2 | 3;
  readonly practiceBossId: BossId | null;
  /** Boss Practice zero-leak gate: no banked boss ids / extends / full-dismantle credit. */
  readonly rewardsEnabled: boolean;
  /** Full-Clear bonus eligibility (Campaign only). */
  readonly fullClearEligible: boolean;
  readonly sortieMultCapBps: number;
  readonly grazeMomentumMaxBps: number;
}

export const DEFAULT_WORLD_RULES: WorldRules = {
  runKind: 'campaign',
  campaignMode: 'core',
  arcadePure: false,
  threatRank: 0,
  startSectorIndex: 0,
  startSegmentIndex: 0,
  maxSectorIndex: 0,
  maxWeaponLevel: MAX_WEAPON_LEVEL,
  practicePhase: 1,
  practiceBossId: null,
  rewardsEnabled: true,
  fullClearEligible: true,
  sortieMultCapBps: SORTIE_MULT_MAX_BPS,
  grazeMomentumMaxBps: GRAZE_MOMENTUM_MAX_BPS,
};

export interface WorldState {
  schemaVersion: number;
  contentHash: number;
  runSeed: number;
  mode: V07RunMode;
  rules: WorldRules;
  tick: number;
  hitStopTicks: number;
  nextUid: number;
  bulletAllocCursor: number;
  bulletHighWater: number;
  phase: RunPhase;
  simRng: RngState;
  lootRng: RngState;
  players: [PlayerState, PlayerState];
  boss: BossRuntimeState;
  timeline: TimelineState;
  economy: EconomyState;
  /** Deterministic Refit Bay stepper state (Overhaul → Module → Crate Module per pilot). */
  refitOffer: RefitOfferState;
  pools: SimPools;
  /** Refit v2 enemy-bullet slow fields (8 slots), rebuilt every tick before enemy bullets move. */
  slowFields: SlowFieldSlot[];
  /** Stage-level crosswind (Fx per tick, signed, `|v| <= MAX_STAGE_WIND_FORCE_FX`); 0 while calm. */
  stageWindForceFx: number;
  /** Core V2 stage mechanics (segment hazard events, wind timing, searchlight acquisition). */
  stageMech: StageMechanicsState;
  /** Per-tick output; not part of the authoritative state hash. */
  events: SimEventRing;
}

/** Pilots still in the sortie: power icons and kill capacitor credit reach them. */
export function isPilotInSortie(p: Readonly<Pick<PlayerState, 'active' | 'status'>>): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb' || p.status === 'DownedBeacon');
}

/** Victory Dance grace after a boss kill or a no-end-boss clear (never after a boss timeout). */
export function isInBossVictoryGrace(world: Readonly<WorldState>): boolean {
  return world.timeline.sectorClearInvuln && !world.boss.timedOut && (world.boss.defeated || world.boss.bossId === null);
}

/* ------------------------------------------------------------------ */
/* Launch / init contracts                                             */
/* ------------------------------------------------------------------ */

/**
 * Registry-shaped tables `createWorldState` reads (planes + modules for stats, par builds + kits for tick-0 injection).
 * Structural twin of `V07RefitTables`, which lives in `systems/`: this module never imports a system.
 */
export interface WorldInitTables extends V07PilotStatTables {
  readonly weaponUpgrades: Readonly<Record<WeaponUpgradeId, WeaponUpgradeDef>>;
  readonly draftSchedule: {
    readonly core: readonly WorldInitScheduleEntry[];
    readonly classic: readonly WorldInitScheduleEntry[];
    readonly parBuildBySector: readonly { readonly parOverhaulCount: number; readonly parModuleCount: number }[];
  };
  readonly doctrineKits: Readonly<Record<DoctrineKitId, DoctrineKitDef>>;
  readonly threatRanks?: readonly { readonly zeppelinCratesEnabled: boolean; readonly moduleOfferCount?: number }[];
}

type WorldInitScheduleEntry = Pick<RefitScheduleEntry, 'sectorIndex' | 'postBossSlots' | 'deferCrateToPostBoss'>;

/**
 * `createWorldState` input. `weapons` is the P1 (= plane) / optional P2 launch pair; Doctrine Kits
 * and Boss Practice "My Last Build" snapshots are injected at tick 0 with zero modals.
 */
export interface WorldInitOptions {
  readonly contentHash: number;
  readonly runSeed: number;
  readonly mode: V07RunMode;
  readonly sectorId: CampaignSectorId;
  readonly sectorIndex: number;
  /** Registry-shaped tables for `derivePilotStats` + tick-0 kit injection (defaults to the blank restore canvas when omitted). */
  readonly registry?: WorldInitTables;
  readonly startWeaponLevel: WeaponLevel;
  readonly initialAutofire: readonly [boolean, boolean];
  readonly rules?: Partial<WorldRules>;
  readonly doctrineKits?: readonly [DoctrineKitId | null, DoctrineKitId | null];
  readonly practiceSnapshot?: readonly [PracticeBuildSnapshot | null, PracticeBuildSnapshot | null];
  readonly weapons: readonly [WeaponId, WeaponId | null];
}
/** Weapon-owned per-pilot scratch registers (`PlayerState.overhaulRegs`). */
export const OVERHAUL_REG_COUNT = 8;
