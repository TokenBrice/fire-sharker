// Fire Sharker v0.7 — versioned persistence schemas (`ProfileSaveV4` + `RunCheckpointV4`).
//
// Everything here is plain JSON-serializable data. `schemaVersion` literals
// gate upgrades; `settledRunIds` makes run settlement idempotent so a crash
// between checkpoint and payout can never double-credit or lose a payout.
import type { BossId, CampaignSectorId, WeaponId } from './types';
import type { PracticeBuildSnapshot, V07CampaignMode } from './v07SimTypes';

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

import type { CrtMode, DisplayScaleMode, GraphicsQuality } from './display';
export type { CrtMode, DisplayScaleMode, GraphicsQuality } from './display';

export type ScreenShakeMode = 'full' | 'reduced' | 'off';

export type ColorBlindMode = 'off' | 'deuteranopia' | 'protanopia' | 'tritanopia' | 'high_contrast';

export interface UserSettingsSave {
  readonly alwaysShowHitbox: boolean;
  readonly screenShake: ScreenShakeMode;
  readonly reducedFlash: boolean;
  readonly playerFireOpacity?: number;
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
  /** Presentation-policy revision the scale mode was saved under (absent on pre-v0.8 saves). */
  readonly displayScaleModeRev?: number;
  /** c1 (v0.8 D12): CRT / scanline presentation; absent on older saves = `'off'`. */
  readonly crtMode?: CrtMode;
  readonly keyBindings: Readonly<Record<string, readonly string[]>>;
}

/* ================================================================== */
/* v0.7 Storage V4 — ProfileSaveV4 & RunCheckpointV4 (plan §3.3)       */
/*                                                                     */
/* `src/platform/storageV4.ts` is the single runtime                   */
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

/** Highest Threat Rank cleared per plane (36 clear badges = 6 planes × ranks 0–5). */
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
  /** Planes with full campaign clears, including Threat 0. Absent on older V4 saves. */
  readonly clearedCampaignPlanes?: readonly WeaponId[];
  /** Persisted migration flag stamped when a pre-expansion legacy save had cleared Core S6 (`boss_s6_otakebi`). */
  readonly legacyThreatUnlocked?: boolean;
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
