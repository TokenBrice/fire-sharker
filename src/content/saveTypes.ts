// Fire Sharker v0.1 — versioned persistence schemas (IndexedDB records).
//
// Everything here is plain JSON-serializable data. `schemaVersion` literals
// gate migrations; `settledRunIds` makes run settlement idempotent so a crash
// between checkpoint and payout can never double-credit or lose a payout.
import type {
  AirframeId,
  BlueprintId,
  BossId,
  CampaignSectorId,
  ContractId,
  EvolutionId,
  LiveryId,
  MirrorNodeId,
  ModuleId,
  ModuleSlot,
  ModuleTier,
  ResolvedPilotLoadout,
  RunRules,
  SectorId,
  TechTier,
  WeaponId,
  WeaponLevel,
} from './types';
import type { PracticeBuildSnapshot, V07CampaignMode } from './v07SimTypes';

/* ------------------------------------------------------------------ */
/* Loadout (persistent, unresolved — resolved at run start)            */
/* ------------------------------------------------------------------ */

export interface EquippedModuleSlot {
  readonly moduleId: ModuleId;
  readonly tier: ModuleTier;
}

export interface PilotLoadout {
  readonly airframeId: AirframeId;
  readonly primaryWeaponId: WeaponId;
  readonly primaryEvolutionId: EvolutionId | null;
  readonly secondaryWeaponId: WeaponId | null;
  readonly secondaryEvolutionId: EvolutionId | null;
  readonly modules: Readonly<Record<ModuleSlot, EquippedModuleSlot | null>>;
}

/** v0.4 lean loadout (evolutions & 4 module slots retired in favor of in-run Hammers & Boons). */
export interface PilotLoadoutV3 {
  readonly airframeId: AirframeId;
  readonly primaryWeaponId: WeaponId;
  readonly secondaryWeaponId: WeaponId | null;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

import type { DisplayScaleMode, GraphicsQuality } from './display';
export type { DisplayScaleMode, GraphicsQuality } from './display';

export type ScreenShakeMode = 'full' | 'reduced' | 'off';

export type ColorBlindMode = 'off' | 'deuteranopia' | 'protanopia' | 'tritanopia' | 'high_contrast';

export interface UserSettingsSave {
  readonly alwaysShowHitbox: boolean;
  readonly screenShake: ScreenShakeMode;
  readonly reducedFlash: boolean;
  readonly colorBlindMode: ColorBlindMode;
  readonly audioAlertBanners: boolean;
  readonly defaultAutofire: boolean;
  readonly stickDeadzone: number;
  readonly masterVolume: number;
  readonly musicVolume: number;
  readonly sfxVolume: number;
  readonly muted: boolean;
  readonly graphicsQuality: GraphicsQuality;
  readonly displayScaleMode: DisplayScaleMode;
  readonly keyBindings: Readonly<Record<string, readonly string[]>>;
}

/* ------------------------------------------------------------------ */
/* Run rewards (banked during a run, settled once at run end)          */
/* ------------------------------------------------------------------ */

export interface BankedRunRewards {
  readonly salvage: number;
  readonly squadronXp: number;
  readonly blueprintFragments: number;
  readonly blueprintFragmentProgress: Readonly<Partial<Record<BlueprintId, number>>>;
  readonly newBlueprints: readonly BlueprintId[];
  readonly clearedBossIds: readonly BossId[];
  readonly reachedBossIds: readonly BossId[];
  readonly weaponMasteryXp?: Readonly<Partial<Record<WeaponId, number>>>;
  readonly completedContractIds?: readonly ContractId[];
  readonly trueClear?: boolean;
}

/* ------------------------------------------------------------------ */
/* Squadron save (V1 legacy + V2 canonical)                            */
/* ------------------------------------------------------------------ */

export interface SquadronStatsSave {
  readonly totalSorties: number;
  readonly bestScoreSolo: number;
  readonly bestScoreCoop: number;
  readonly bestSector1Ticks: number | null;
  readonly totalFullDismantles: number;
}

export interface WeaponMasteryEntry {
  readonly xp: number;
  readonly unlockedNodeIds: readonly string[];
}

export interface NamedLoadoutPreset {
  readonly id: string;
  readonly name: string;
  readonly loadout: PilotLoadout;
}

export interface ContractsSave {
  readonly armedId: ContractId | null;
  readonly completedIds: readonly ContractId[];
}

export interface SquadronSaveV1 {
  readonly schemaVersion: 1;
  readonly updatedAtIso: string;
  readonly salvage: number;
  readonly squadronXp: number;
  readonly squadronRank: number;
  readonly techTier: TechTier;
  readonly blueprintFragments: number;
  readonly blueprintFragmentProgress: Readonly<Partial<Record<BlueprintId, number>>>;
  readonly unlockedBlueprints: readonly BlueprintId[];
  readonly unlockedAirframes: readonly AirframeId[];
  readonly secondaryHardpointUnlocked: boolean;
  readonly unlockedWeapons: readonly WeaponId[];
  readonly unlockedEvolutions: readonly EvolutionId[];
  readonly unlockedModules: Readonly<Partial<Record<ModuleId, readonly ModuleTier[]>>>;
  readonly unlockedActCiphers: number;
  readonly unlockedBossPractice: readonly BossId[];
  readonly clearedBossIds: readonly BossId[];
  readonly reachedBossIds: readonly BossId[];
  readonly settledRunIds: readonly string[];
  readonly p1Loadout: PilotLoadout;
  readonly p2Loadout: PilotLoadout;
  readonly coopModeEnabled: boolean;
  readonly loadoutPresets: readonly PilotLoadout[];
  readonly settings: UserSettingsSave;
  readonly stats: SquadronStatsSave;
}

export interface SquadronSaveV2 {
  readonly schemaVersion: 2;
  readonly updatedAtIso: string;
  readonly writerBuild: string;
  readonly salvage: number;
  readonly squadronXp: number;
  readonly squadronRank: number;
  readonly techTier: TechTier;
  readonly blueprintFragments: number;
  readonly blueprintFragmentProgress: Readonly<Partial<Record<BlueprintId, number>>>;
  readonly unlockedBlueprints: readonly BlueprintId[];
  readonly unlockedAirframes: readonly AirframeId[];
  readonly secondaryHardpointUnlocked: boolean;
  readonly unlockedWeapons: readonly WeaponId[];
  readonly unlockedEvolutions: readonly EvolutionId[];
  readonly unlockedModules: Readonly<Partial<Record<ModuleId, readonly ModuleTier[]>>>;
  readonly unlockedActCiphers: number;
  readonly unlockedBossPractice: readonly BossId[];
  readonly clearedBossIds: readonly BossId[];
  readonly reachedBossIds: readonly BossId[];
  /** Boss IDs whose one-time +40 Reach XP bonus has already been paid on a non-abort commit. */
  readonly reachXpPaidBossIds: readonly BossId[];
  readonly settledRunIds: readonly string[];
  readonly p1Loadout: PilotLoadout;
  readonly p2Loadout: PilotLoadout;
  readonly coopModeEnabled: boolean;
  readonly loadoutPresets: readonly NamedLoadoutPreset[];
  readonly weaponMastery: Readonly<Record<WeaponId, WeaponMasteryEntry>>;
  readonly unlockedLiveries: readonly LiveryId[];
  readonly equippedLiveries: readonly [LiveryId, LiveryId];
  readonly contracts: ContractsSave;
  readonly bestSectorTicks: Readonly<Partial<Record<SectorId, number>>>;
  readonly bestCampaignTicks: number | null;
  readonly threatRankUnlocked: boolean;
  readonly maxThreatCleared: number;
  readonly settings: UserSettingsSave;
  readonly stats: SquadronStatsSave;
}

/** v0.4 canonical single-currency Mirror of Night save (`schemaVersion: 3`). */
export interface SquadronSaveV3 {
  readonly schemaVersion: 3;
  readonly updatedAtIso: string;
  readonly writerBuild: string;
  readonly salvage: number;
  readonly mirrorRanks: Readonly<Record<MirrorNodeId, number>>;
  readonly unlockedAirframes: readonly AirframeId[];
  readonly unlockedWeapons: readonly WeaponId[];
  readonly unlockedLiveries: readonly LiveryId[];
  readonly equippedLiveries: readonly [LiveryId, LiveryId];
  readonly contracts: ContractsSave;
  readonly clearedBossIds: readonly BossId[];
  readonly reachedBossIds: readonly BossId[];
  readonly unlockedBossPractice: readonly BossId[];
  readonly unlockedActCiphers: number;
  readonly threatRankUnlocked: boolean;
  readonly maxThreatCleared: number;
  readonly bestSectorTicks: Readonly<Partial<Record<SectorId, number>>>;
  readonly bestCampaignTicks: number | null;
  readonly settledRunIds: readonly string[];
  readonly p1Loadout: PilotLoadoutV3;
  readonly p2Loadout: PilotLoadoutV3;
  readonly coopModeEnabled: boolean;
  readonly settings: UserSettingsSave;
  readonly stats: SquadronStatsSave;
}

/* ------------------------------------------------------------------ */
/* Unified launch contract & Run checkpoints                           */
/* ------------------------------------------------------------------ */

export type RunMode = 'solo' | 'coop';

export type RetrofitCommandAction = 'pick_0' | 'pick_1' | 'pick_2' | 'reroll';

export interface RetrofitCommand {
  readonly atTick: number;
  readonly pilot: 0 | 1;
  readonly action: RetrofitCommandAction;
}

/**
 * Frozen sortie launch contract shared by live `startSortie`, `resumeCheckpoint`,
 * and `buildWorldFromHeader` (replay reconstruction). Resume restores these frozen
 * inputs instead of reloading live Hangar save state.
 */
export interface LaunchRunSpec {
  readonly rules: RunRules;
  readonly seed: number;
  readonly mode: RunMode;
  readonly sectorStart: SectorId;
  readonly startWeaponLevel: WeaponLevel;
  readonly initialAutofire: readonly [boolean, boolean];
  readonly p1Loadout: ResolvedPilotLoadout;
  readonly p2Loadout: ResolvedPilotLoadout | null;
  readonly ownedBlueprints: readonly BlueprintId[];
  /** Boss IDs already cleared in Campaign before sortie launch (frozen for repeat-clear blueprint gating). */
  readonly alreadyClearedBossIds?: readonly BossId[];
  /** Shared Squadron Retrofit/Draft reroll token count frozen at sortie start (D6). */
  readonly initialRerolls: number;
  /** Optional frozen v0.4 Mirror ranks snapshot injected into sim & replay. */
  readonly mirrorRanks?: Readonly<Record<MirrorNodeId, number>>;
}

export interface RunCheckpointV1 {
  readonly schemaVersion: 1;
  readonly runId: string;
  readonly savedAtIso: string;
  readonly simSchemaVersion: number;
  readonly contentHash: number;
  readonly paidThroughSector: number;
  readonly mode: RunMode;
  readonly nextSectorId: SectorId;
  readonly seed: number;
  readonly p1LoadoutSnapshot: ResolvedPilotLoadout;
  readonly p2LoadoutSnapshot: ResolvedPilotLoadout | null;
  readonly worldSnapshot: unknown;
  readonly inputLog: readonly number[];
  readonly retrofitCommands: readonly RetrofitCommand[];
  readonly bankedRewards: BankedRunRewards;
  /** Highest sector index the run may reach; absent on legacy checkpoints. */
  readonly maxSectorIndex?: number;
}

export interface RunCheckpointV2 {
  readonly schemaVersion: 2;
  /** Durable owner of the single `run_checkpoint` slot; foreign writers are rejected. */
  readonly ownerRunId: string;
  readonly runId: string;
  readonly savedAtIso: string;
  readonly simSchemaVersion: number;
  readonly contentHash: number;
  readonly paidThroughSector: number;
  readonly mode: RunMode;
  readonly nextSectorId: SectorId;
  readonly seed: number;
  readonly launchSpec: LaunchRunSpec;
  readonly p1LoadoutSnapshot: ResolvedPilotLoadout;
  readonly p2LoadoutSnapshot: ResolvedPilotLoadout | null;
  readonly worldSnapshot: unknown;
  readonly inputLog: readonly number[];
  readonly retrofitCommands: readonly RetrofitCommand[];
  readonly bankedRewards: BankedRunRewards;
  readonly maxSectorIndex?: number;
}

export interface RunCheckpointV3 {
  readonly schemaVersion: 3;
  /** Durable owner of the single `run_checkpoint` slot; foreign writers are rejected. */
  readonly ownerRunId: string;
  readonly runId: string;
  readonly savedAtIso: string;
  readonly simSchemaVersion: number;
  readonly contentHash: number;
  readonly paidThroughSector: number;
  readonly mode: RunMode;
  readonly nextSectorId: SectorId;
  readonly seed: number;
  readonly launchSpec: LaunchRunSpec;
  readonly p1LoadoutSnapshot: ResolvedPilotLoadout;
  readonly p2LoadoutSnapshot: ResolvedPilotLoadout | null;
  readonly worldSnapshot: unknown;
  readonly inputLog: readonly number[];
  readonly retrofitCommands: readonly RetrofitCommand[];
  readonly bankedRewards: BankedRunRewards;
  readonly maxSectorIndex?: number;
}

/** v0.4 V3 atomic checkpoint + squadron commit. */
export interface AtomicCheckpointCommitV3 {
  readonly kind: 'checkpoint';
  readonly checkpoint: RunCheckpointV3;
  readonly squadron: SquadronSaveV3;
}

/** v0.4 V3 atomic payout + `settledRunIds` append + checkpoint delete commit. */
export interface AtomicSettlementCommitV3 {
  readonly kind: 'settlement';
  readonly runId: string;
  readonly rewards: BankedRunRewards;
  readonly squadron: SquadronSaveV3;
  readonly deleteCheckpointRunId: string | null;
}

/* ------------------------------------------------------------------ */
/* Single-transaction IndexedDB commits                                */
/* ------------------------------------------------------------------ */

/** Checkpoint + squadron record written in ONE transaction (resume-or-restart safe). */
export interface AtomicCheckpointCommit {
  readonly kind: 'checkpoint';
  readonly checkpoint: RunCheckpointV2;
  readonly squadron: SquadronSaveV2;
}

/** Payout + `settledRunIds` append + checkpoint delete in ONE transaction (idempotent). */
export interface AtomicSettlementCommit {
  readonly kind: 'settlement';
  readonly runId: string;
  readonly rewards: BankedRunRewards;
  readonly squadron: SquadronSaveV2;
  readonly deleteCheckpointRunId: string | null;
}

/* ================================================================== */
/* v0.7 Storage V4 — ProfileSaveV4 & RunCheckpointV4 (plan §3.3)       */
/*                                                                     */
/* Additive in Phase 2A: the V1–V3 types above stay until Wave 3.3     */
/* deletes them. `src/platform/storageV4.ts` is the single runtime     */
/* owner of these records; `RunCheckpointV4` / `LaunchRunSpecV4` /     */
/* `PracticeBuildSnapshot` are re-exported so both `storageV4.ts` and  */
/* `src/content/profileAccess.ts` share one SSoT.                      */
/* ================================================================== */

export type {
  DraftCommand,
  LaunchRunSpecV4,
  PracticeBuildSnapshot,
  RunCheckpointV4,
  V07CampaignMode,
  V07RunKind,
  V07RunMode,
} from './v07SimTypes';

/** `ProfileSaveV4.schemaVersion` (IndexedDB `PROFILE_DB_VERSION` and Tauri envelope version are the same number). */
export const PROFILE_SAVE_SCHEMA_VERSION = 4 as const;
/** Build string stamped on every `ProfileSaveV4` write. */
export const PROFILE_WRITER_BUILD = '0.7.0' as const;
/** `highScores` keeps at most the 20 best runs, sorted descending. */
export const MAX_HIGH_SCORES_V4 = 20;
/** Idempotency ledger cap: only the most recent 64 settled runs are remembered. */
export const MAX_SETTLED_RUN_IDS_V4 = 64;
/** Highest Threat Rank a plane can have cleared (`maxThreatClearedByPlane` is clamped to `0..5`). */
export const MAX_THREAT_RANK_V4 = 5;

export interface ProfileStatsV4 {
  readonly totalSorties: number;
  readonly bestScoreSolo: number;
  readonly bestScoreCoop: number;
  readonly bestSector1Ticks: number | null;
  readonly totalFullDismantles: number;
}

/** One entry of the top-20 high-score table. `sector` is the 1-based sector index the run reached. */
export interface HighScoreEntryV4 {
  readonly score: number;
  readonly sector: number;
  readonly weaponId: WeaponId;
  readonly atIso: string;
}

/** Highest Threat Rank cleared per plane (30 clear badges = 5 planes × ranks 0–5). */
export type MaxThreatClearedByPlane = Readonly<Record<WeaponId, number>>;

/** Boss Practice "My Last Build" snapshot per plane (at most one per plane). */
export type PracticeSnapshotsByPlane = Readonly<Partial<Record<WeaponId, PracticeBuildSnapshot>>>;

/**
 * v0.7 profile record (IndexedDB key `'profile_v4'`). Replaces every V1–V3 meta layer with the
 * pure-arcade loop: last picked planes, Boss Practice / Drop-In derivation inputs, per-plane
 * Threat clears, practice builds, top-20 high scores, best times, the idempotency ledger,
 * all 14 user settings and run statistics.
 */
export interface ProfileSaveV4 {
  readonly schemaVersion: 4;
  readonly updatedAtIso: string;
  readonly writerBuild: typeof PROFILE_WRITER_BUILD;
  readonly lastP1Weapon: WeaponId;
  readonly lastP2Weapon: WeaponId | null;
  readonly coopModeEnabled: boolean;
  readonly lastCampaignMode: V07CampaignMode;
  /** Arcade Pure default for new runs (no Refits, P-levels only). */
  readonly arcadePureDefault: boolean;
  /** Boss Practice is derived from this list (plus `clearedBossIds`). */
  readonly reachedBossIds: readonly BossId[];
  /** Drop-In and Threat Ranks are derived from this list. */
  readonly clearedBossIds: readonly BossId[];
  readonly maxThreatClearedByPlane: MaxThreatClearedByPlane;
  readonly practiceSnapshots: PracticeSnapshotsByPlane;
  readonly highScores: readonly HighScoreEntryV4[];
  readonly bestSectorTicks: Readonly<Partial<Record<CampaignSectorId, number>>>;
  readonly bestCampaignTicks: number | null;
  readonly settledRunIds: readonly string[];
  readonly settings: UserSettingsSave;
  readonly stats: ProfileStatsV4;
}

/** Kind of upgrade / rollback event `storageV4` surfaces to the UI once per open. */
export type V4UpgradeNoticeKind =
  | 'migrated_v1'
  | 'migrated_v2'
  | 'migrated_v3'
  | 'retired_legacy_checkpoint'
  | 'newer_build_detected'
  | 'corrupt_reset';

export interface V4UpgradeNotice {
  readonly kind: V4UpgradeNoticeKind;
  readonly detail: string;
}

/** Shown once when a V1/V2/V3 `run_checkpoint` is retired by the v0.7 upgrade (unbanked mid-sector progress is forfeited). */
export const RETIRED_LEGACY_CHECKPOINT_NOTICE_V4 =
  'Previous run checkpoint was retired on the v0.7 upgrade — your profile, settings and best times were preserved; the in-progress run must be restarted.';
