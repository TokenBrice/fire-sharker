// Fire Sharker v0.7 — shared integer-safe simulation & persistence contract types
// (IMPLEMENTATION_PLAN_V0.7 §3.1 / §3.3). Consumed by 1B (weapon behaviors), 1C (refit engine),
// 1D (Refit Bay UI), 2A (storage V4) and 3.1A/C/D (sim / app-ui / render cut-over).
//
// Dark-launched in Wave 1.1: nothing outside the Phase 1 file lists imports this module yet.
// Pure types + frozen integer code tables — zero floats, zero `Math.*`, zero raw `/`.
import type { BossId, CampaignSectorId, WeaponId, WeaponLevel } from './types';
import type { DoctrineKitId } from './doctrineKits';
import type { SystemModuleDef, SystemModuleId } from './systemModules';
import type { WeaponPlaneDef } from './weaponPlanes';
import type { WeaponUpgradeId } from './weaponUpgrades';

/* ------------------------------------------------------------------ */
/* Registry-shaped table view                                          */
/* ------------------------------------------------------------------ */

/**
 * Structural subset of the v0.7 `ContentRegistry` the pilot-stat sim modules read. `src/sim/**` receives
 * these tables through the (hashed) registry instead of value-importing content tables, so `CONTENT_HASH`
 * stays the only sim content surface. Wave 3.0 adds `weaponPlanes` / `systemModules` to `BASE_CONTENT`,
 * after which `world.registry` satisfies this interface directly.
 */
export interface V07PilotStatTables {
  readonly weaponPlanes: Readonly<Record<WeaponId, WeaponPlaneDef>>;
  readonly systemModules: Readonly<Record<SystemModuleId, SystemModuleDef>>;
}

/* ------------------------------------------------------------------ */
/* Schema / format versions (v0.7 targets; live sim stays on v5/v3     */
/* until Wave 3.1A / Golden Re-Freeze #1 flips them)                   */
/* ------------------------------------------------------------------ */

export const V07_SIM_SCHEMA_VERSION = 6 as const;
export const V07_REPLAY_FORMAT_VERSION = 4 as const;
export const V07_RUN_CHECKPOINT_SCHEMA_VERSION = 4 as const;

/* ------------------------------------------------------------------ */
/* Shot primitives (N1 FUSE / N2 ANCHOR / N3 ORBIT)                    */
/* ------------------------------------------------------------------ */

/** `PlayerShotSlot.shotBehavior`. */
export const SHOT_BEHAVIOR = {
  STANDARD: 0,
  FUSE: 1,
  ANCHOR: 2,
  ORBIT: 3,
} as const;
export type ShotBehaviorKind = (typeof SHOT_BEHAVIOR)[keyof typeof SHOT_BEHAVIOR];

/** `PlayerShotSlot.fuseMode` bitmask (N1 `FUSE`). */
export const FUSE_MODE = {
  NONE: 0,
  /** Proximity trigger against non-boss enemies only. */
  PROXY: 1,
  /** Countdown trigger (`fuseTicksRemaining`). */
  TIMER: 2,
  /** Trigger at range end / pierce exhaustion. */
  RANGE_END: 4,
  /** Trigger on first impact. */
  ON_HIT: 8,
} as const;
export type FuseModeBit = (typeof FUSE_MODE)[keyof typeof FUSE_MODE];

/** `PlayerShotSlot.fusePayloadKind` — what a triggered fuse spawns (children always `genDepth = 1`). */
export const FUSE_PAYLOAD = {
  NONE: 0,
  /** Radial / forward non-boss shard fan (Flak Burst, Cinder Burst, Plasma plumes). */
  SHARDS: 1,
  /** Angular split into N child shots (MIRV, Prism Split, Supernova Crown). */
  SPLIT: 2,
  /** Instant area blast (Cluster Barrage, Detonator Payload). */
  BLAST: 3,
  /** Plants an N2 `ANCHOR` at the trigger point (Anchored Slag, Solar Flare, Breach Beacon). */
  ANCHOR: 4,
} as const;
export type FusePayloadKind = (typeof FUSE_PAYLOAD)[keyof typeof FUSE_PAYLOAD];

/** `PlayerShotSlot.anchorState` (N2 `ANCHOR`). */
export const ANCHOR_STATE = {
  FLYING: 0,
  PLANTED: 1,
} as const;
export type AnchorStateKind = (typeof ANCHOR_STATE)[keyof typeof ANCHOR_STATE];

/** Primitive concurrency caps (per pilot). */
export const MAX_ANCHORS_PER_PILOT = 4;
export const MAX_ORBITERS_PER_PILOT = 6;
export const ORBITER_HARD_CEILING = 12;
export const MAX_FUSE_GEN_DEPTH = 1;
/** N2 merge-refresh radius: a new anchor within 16 px refreshes the existing one. */
export const ANCHOR_MERGE_RADIUS_FX = 4_096;
/** `PlayerShotSlot.hitUids` strict ring capacity. */
export const MAX_SHOT_HIT_UIDS = 8;

/* ------------------------------------------------------------------ */
/* Resolved per-pilot combat stats                                     */
/* ------------------------------------------------------------------ */

/**
 * Fully resolved per-pilot combat stats (`PlayerState.combatStats`), derived from the
 * weapon-bound aircraft + System Module mask by `derivePilotStats` (all caps enforced).
 * Mutable fields so the zero-allocation mutator can write into a preallocated block.
 */
export interface PilotStatBlock {
  /** Immutable chassis hitbox (modules never change it). */
  hitboxRadiusFx: number;
  /** Even-quantized, `≤ MAX_MOVE_SPEED_FX`. */
  moveSpeedFx: number;
  /** Exactly `moveSpeedFx >> 1`. */
  focusSpeedFx: number;
  /** `≤ MAX_GRAZE_RADIUS_FX`. */
  grazeRadiusFx: number;
  /** `≤ 2`. */
  maxShieldCharges: number;
  /** Wasp `0`; Fire Shark `≤ 4`; others `≤ 3`. */
  maxBombs: number;
  /** Signed, clamped to `[MIN_CAPACITOR_BONUS_BPS, MAX_CAPACITOR_BONUS_BPS]`. */
  capacitorRateBonusBps: number;
  /** Extra graze-source Capacitor bonus (bps; total still bounded by `MAX_CAPACITOR_BONUS_BPS`). */
  grazeCapBonusBps: number;
  /** Extra kill-source Capacitor bonus (bps; total still bounded by `MAX_CAPACITOR_BONUS_BPS`). */
  killCapBonusBps: number;
  /** Extra Capacitor bonus while `lives <= 1` (Emergency Bulwark; checked in the credit path). */
  emergencyCapBonusBps: number;
  /** Bomb-fragment gain bonus (bps). */
  bombFragRateBonusBps: number;
  /** Shatter Capacitor lockout (`≥ MIN_SHATTER_LOCKOUT_TICKS`). */
  shatterLockoutTicks: number;
  /** Shield-charge mint / from-max shatter recharge floor (`≥ MIN_CHARGE_RECHARGE_FLOOR_V4`). */
  minRechargeTicks: number;
  /** Pickup magnet radius (`0` = no magnet; `≤ MAX_TRACTOR_RADIUS_FX`). */
  tractorRadiusFx: number;
  /** Pickup collection radius. */
  pickupCollectRadiusFx: number;
  /** OR of `SYS_FLAG` bits from equipped modules. */
  systemFlags: number;
}

/* ------------------------------------------------------------------ */
/* Refit / draft contract                                              */
/* ------------------------------------------------------------------ */

export type RefitSlotKind = 'overhaul' | 'module' | 'crate_module';

export type DraftAction =
  | 'pick_0'
  | 'pick_1'
  | 'pick_2'
  | 'reroll'
  | 'swap_0'
  | 'swap_1'
  | 'swap_2'
  | 'swap_3'
  | 'swap_4'
  | 'swap_5'
  | 'swap_6'
  | 'swap_7'
  | 'swap_cancel'
  | 'swap_skip';

/** `u8` wire codes for `DraftAction` (`0..13`), used by replay/checkpoint binary encoders. */
export const DRAFT_ACTION_CODE: Readonly<Record<DraftAction, number>> = {
  pick_0: 0,
  pick_1: 1,
  pick_2: 2,
  reroll: 3,
  swap_0: 4,
  swap_1: 5,
  swap_2: 6,
  swap_3: 7,
  swap_4: 8,
  swap_5: 9,
  swap_6: 10,
  swap_7: 11,
  swap_cancel: 12,
  swap_skip: 13,
};

/** Inverse of `DRAFT_ACTION_CODE` (index = `u8` code). */
export const CODE_TO_DRAFT_ACTION: readonly DraftAction[] = [
  'pick_0',
  'pick_1',
  'pick_2',
  'reroll',
  'swap_0',
  'swap_1',
  'swap_2',
  'swap_3',
  'swap_4',
  'swap_5',
  'swap_6',
  'swap_7',
  'swap_cancel',
  'swap_skip',
];

export const DRAFT_ACTION_COUNT = 14;

export function isDraftActionCode(code: number): boolean {
  return Number.isInteger(code) && code >= 0 && code < DRAFT_ACTION_COUNT;
}

export interface DraftCommand {
  readonly atTick: number;
  readonly pilot: 0 | 1;
  readonly action: DraftAction;
}

/** Per-pilot Refit Bay stepper state. */
export interface PilotRefitState {
  /** Ordered slots this pilot must resolve (`[]` = auto-confirmed / benched). */
  slotQueue: RefitSlotKind[];
  /** Index into `slotQueue` of the active step (`=== slotQueue.length` when done). */
  slotIndex: number;
  /** Deterministic next-rank Overhaul options (≤ 3, 0 RNG). */
  overhaulOptions: WeaponUpgradeId[];
  /** Module options for the active module / crate step (≤ 3; 2 on Threat 5). */
  moduleOptions: SystemModuleId[];
  /** Rerolls consumed this pick (feeds the per-pilot RNG sub-stream key). */
  moduleRerollCount: number;
  /** Module awaiting an inline SWAP decision when all 8 bays are full. */
  pendingSwapModuleId: SystemModuleId | null;
}

export interface RefitOfferState {
  active: boolean;
  /** Missable Zeppelin crate deferred into this Refit Bay (`0 | 1`). */
  deferredCrateCount: 0 | 1;
  /** Index of the sector whose post-boss/post-stage Refit this is. */
  sectorIndex: number;
  /** Monotonic pick counter (RNG sub-stream key). */
  pickIndex: number;
  pilots: [PilotRefitState, PilotRefitState];
}

export type V07RunPhase = 'Playing' | 'RefitOffer' | 'SectorClear' | 'Victory' | 'GameOver';

/* ------------------------------------------------------------------ */
/* Launch / checkpoint / replay contracts                              */
/* ------------------------------------------------------------------ */

export type V07RunMode = 'solo' | 'coop';
export type V07CampaignMode = 'core' | 'classic';
export type V07RunKind = 'campaign' | 'boss_practice' | 'drop_in';

/** Boss Practice "My Last Build" snapshot (also used by Doctrine Kit resolution). */
export interface PracticeBuildSnapshot {
  readonly weaponId: WeaponId;
  readonly weaponLevel: WeaponLevel;
  /** `u16` Overhaul bitmask (`bits 0..8`). */
  readonly upgradeMask: number;
  /** Ordered System Modules (`length ≤ MAX_SYSTEM_MODULES`). */
  readonly modules: readonly SystemModuleId[];
}

/** Frozen v0.7 launch contract shared by live launch, checkpoint resume and replay reconstruction. */
export interface LaunchRunSpecV4 {
  readonly seed: number;
  readonly mode: V07RunMode;
  readonly campaignMode: V07CampaignMode;
  readonly runKind: V07RunKind;
  /** P1 weapon (= plane) and optional P2 weapon. */
  readonly weapons: readonly [WeaponId, WeaponId | null];
  readonly startSectorId: CampaignSectorId;
  readonly startSegmentIndex: number;
  readonly maxSectorIndex: number;
  readonly startWeaponLevel: WeaponLevel;
  readonly practicePhase: 1 | 2 | 3;
  readonly practiceBossId: BossId | null;
  readonly threatRank: number;
  /** Arcade Pure: no Refits, P-levels only, `ARCADE_PURE_BOSS_HP_BPS`. */
  readonly arcadePure: boolean;
  /** Per-pilot Doctrine Kit injected at tick 0 (Drop-In / Boss Practice). */
  readonly doctrineKits: readonly [DoctrineKitId | null, DoctrineKitId | null];
  /** Per-pilot "My Last Build" snapshot (Boss Practice); overrides the kit when present. */
  readonly practiceSnapshot: readonly [PracticeBuildSnapshot | null, PracticeBuildSnapshot | null];
  readonly initialAutofire: readonly [boolean, boolean];
}

export interface ReplayCheckpointV4 {
  readonly tick: number;
  readonly hash: number;
}

export interface RunCheckpointV4 {
  readonly schemaVersion: 4;
  /** Durable owner of the single `run_checkpoint` slot; foreign writers are rejected. */
  readonly ownerRunId: string;
  readonly runId: string;
  readonly savedAtIso: string;
  readonly simSchemaVersion: 6;
  readonly contentHash: number;
  readonly paidThroughSector: number;
  readonly mode: V07RunMode;
  readonly nextSectorId: CampaignSectorId;
  readonly seed: number;
  readonly launchSpec: LaunchRunSpecV4;
  readonly worldSnapshot: unknown;
  /** Flat paired `u16` input stream (`[2 * tick]` = P1, `[2 * tick + 1]` = P2). */
  readonly inputLog: readonly number[];
  readonly draftCommands: readonly DraftCommand[];
  readonly reachedBossIds: readonly BossId[];
  readonly clearedBossIds: readonly BossId[];
  readonly maxSectorIndex: number;
}

export interface ReplayFileV4 {
  readonly formatVersion: 4;
  readonly simSchemaVersion: 6;
  readonly contentHash: number;
  /** uint32 (normalized with `>>> 0` by the recorder). */
  readonly runSeed: number;
  readonly launchSpec: LaunchRunSpecV4;
  readonly finalSectorIndex: number;
  /** Flat paired `u16` input stream (`inputs[2 * tick]` = P1, `inputs[2 * tick + 1]` = P2). */
  readonly inputs: readonly number[];
  readonly draftCommands: readonly DraftCommand[];
  /** Strictly monotonic, in-range tick checkpoints. */
  readonly checkpointHashes: readonly ReplayCheckpointV4[];
  readonly finalStateHash: number;
}
