// Fire Sharker v0.7 — Storage V4 (`ProfileSaveV4` + `RunCheckpointV4`), IMPLEMENTATION_PLAN_V0.7 §3.3.
//
// Single owner of the `'profile_v4'` record and the v0.7 `'run_checkpoint'` slot on both IndexedDB
// (DB v4) and the desktop `FileTxStore` (envelope format 4). Legacy V1–V3 records (`squadron_save`,
// `squadron_save_backup_v1`, `squadron_save_backup_v2`) are NEVER rewritten: they stay byte-identical
// as read-only archives while `'profile_v4'` is written alongside them.
//
// This module imports NOTHING from the retired meta modules (`airframes`, `mirror`, `liveries`,
// `contracts`, `modules`, `retrofits`, `mastery`, `boons`, the V1–V3 `saveTypes`): the minimal
// structural legacy shapes it reads are embedded below, so Wave 3.3's 21-file deletion never touches
// this file. `src-tauri/src/storage.rs` needs 0 edits — the v4 envelope is still one JSON object that
// is replaced atomically.
import { DOCTRINE_KIT_ORDER } from '../content/doctrineKits';
import type { DoctrineKitId } from '../content/doctrineKits';
import {
  MAX_HIGH_SCORES_V4,
  MAX_SETTLED_RUN_IDS_V4,
  MAX_THREAT_RANK_V4,
  PROFILE_SAVE_SCHEMA_VERSION,
  PROFILE_WRITER_BUILD,
  RETIRED_LEGACY_CHECKPOINT_NOTICE_V4,
} from '../content/saveTypes';
import type {
  ColorBlindMode,
  CrtMode,
  DisplayScaleMode,
  GraphicsQuality,
  HighScoreEntryV4,
  MaxThreatClearedByPlane,
  PracticeSnapshotsByPlane,
  ProfileSaveV4,
  ProfileStatsV4,
  ScreenShakeMode,
  UserSettingsSave,
  V4UpgradeNotice,
  V4UpgradeNoticeKind,
} from '../content/saveTypes';
import { MAX_ACTIVE_MODULES, MAX_SYSTEM_MODULES, SYSTEM_MODULE_ORDER, isActiveModule } from '../content/systemModules';
import type { SystemModuleId } from '../content/systemModules';
import type { BossId, CampaignSectorId, WeaponId, WeaponLevel } from '../content/types';
import {
  DRAFT_ACTION_CODE,
  V07_RUN_CHECKPOINT_SCHEMA_VERSION,
  V07_SIM_SCHEMA_VERSION,
} from '../content/v07SimTypes';
import type {
  DraftCommand,
  LaunchRunSpecV4,
  PracticeBuildSnapshot,
  RunCheckpointV4 as SimCheckpointV4,
  V07CampaignMode,
  V07RunMode,
} from '../content/v07SimTypes';
import { UPGRADE_MASK_ALL } from '../content/weaponUpgrades';
import { WEAPON_PLANE_ORDER } from '../content/weaponPlanes';
import { WEAPONS } from '../content/weapons';
import { getTauriBridge, TauriStoreCommands, type TauriCoreBridge } from './tauriBridge';

export { PROFILE_SAVE_SCHEMA_VERSION, RETIRED_LEGACY_CHECKPOINT_NOTICE_V4 };
export type {
  HighScoreEntryV4,
  MaxThreatClearedByPlane,
  PracticeSnapshotsByPlane,
  ProfileSaveV4,
  ProfileStatsV4,
  V4UpgradeNotice,
  V4UpgradeNoticeKind,
};

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/** Same IndexedDB database as every legacy build, so the DB v4 upgrade meets the V1–V3 records in place. */
export const PROFILE_DB_NAME = 'fire_sharker_db';
export const PROFILE_DB_VERSION = 4;
export const PROFILE_STORE_NAME = 'records';
export const PROFILE_V4_KEY = 'profile_v4';
export const RUN_CHECKPOINT_KEY = 'run_checkpoint';
/** Legacy V1/V2/V3 `squadron_save` — preserved untouched as a read-only archive. */
export const LEGACY_SQUADRON_SAVE_KEY = 'squadron_save';
export const LEGACY_SQUADRON_BACKUP_V1_KEY = 'squadron_save_backup_v1';
export const LEGACY_SQUADRON_BACKUP_V2_KEY = 'squadron_save_backup_v2';
export const LEGACY_ARCHIVE_KEYS: readonly string[] = [
  LEGACY_SQUADRON_SAVE_KEY,
  LEGACY_SQUADRON_BACKUP_V1_KEY,
  LEGACY_SQUADRON_BACKUP_V2_KEY,
];
/** On-disk desktop envelope version written by this build (`{ formatVersion: 4, profile, checkpoint, squadron, backupV1, backupV2 }`). */
export const FILE_STORE_FORMAT_VERSION_V4 = 4;
/** Legacy desktop envelope versions (`{ formatVersion: 2 | 3, squadron, checkpoint, backupV1, backupV2? }`) this build upgrades in place. */
export const FILE_STORE_FORMAT_VERSIONS_LEGACY: readonly number[] = [2, 3];
/** Shared with the legacy adapters on purpose: every build arbitrates the same single `run_checkpoint` slot. */
export const TAB_LOCK_CHANNEL_V4 = 'fire_sharker_tab_lock';
export const WRITER_BUILD_V4: typeof PROFILE_WRITER_BUILD = PROFILE_WRITER_BUILD;
const SAVE_EXPORT_FORMAT_V4 = 'fire_sharker_save';
const RUN_LEASE_KEY = 'run_checkpoint_lease';
const LEASE_MS = 60_000;
const MAX_SAFE_INT = Number.MAX_SAFE_INTEGER;

export const MEMORY_DURABILITY_WARNING_V4 =
  'Storage unavailable (private browsing) — progress will not persist after closing this tab.';

export const UPGRADE_FALLBACK_WARNING_V4 =
  'Save database upgrade to v0.7 failed — running in temporary memory mode so your existing save remains intact. Free disk space or close other tabs and reload to retry.';

export const FILE_STORE_CORRUPT_WARNING_V4 =
  'Save file could not be read — running in temporary memory mode so the damaged file remains untouched. Restore fire_sharker_store.json from a backup and restart to recover.';

export const FILE_STORE_UPGRADE_FALLBACK_WARNING_V4 =
  'Save file upgrade to v0.7 failed — running in temporary memory mode so your existing save file remains intact. Free disk space and restart to retry.';

/** Distinct from every corrupt/upgrade warning: the data is fine, it is simply newer than this build. */
export function newerBuildWarningV4(detail: string): string {
  return `Save data was written by a newer Fire Sharker build (${detail}) — your existing save is protected from changes. Update Fire Sharker to continue.`;
}

/* ------------------------------------------------------------------ */
/* Embedded structural legacy V1–V3 shapes (ZERO imports of retired modules) */
/* ------------------------------------------------------------------ */

/**
 * Minimal structural view of the `squadron_save` records written by v0.1–v0.5 builds
 * (`SquadronSaveV1` / `V2` / `V3`) plus the V4-only fields. Every field is `unknown` because the
 * record arrives from disk; only the fields the extractor reads are listed. The retired layers
 * (`salvage`, `mirrorRanks`, `unlockedLiveries`, `contracts`, `weaponMastery`, `unlockedModules`,
 * `loadoutPresets`, ...) are intentionally absent: they are dropped, never read.
 */
interface LegacySquadronSaveLike {
  readonly schemaVersion?: unknown;
  readonly updatedAtIso?: unknown;
  readonly writerBuild?: unknown;
  /** V1/V2 `PilotLoadout`, V3 `PilotLoadoutV3` — only `primaryWeaponId` is read. */
  readonly p1Loadout?: unknown;
  readonly p2Loadout?: unknown;
  readonly clearedBossIds?: unknown;
  readonly reachedBossIds?: unknown;
  readonly unlockedBossPractice?: unknown;
  readonly maxThreatCleared?: unknown;
  readonly bestSectorTicks?: unknown;
  readonly bestCampaignTicks?: unknown;
  readonly settledRunIds?: unknown;
  readonly coopModeEnabled?: unknown;
  readonly settings?: unknown;
  readonly stats?: unknown;
  readonly lastP1Weapon?: unknown;
  readonly lastP2Weapon?: unknown;
  readonly lastCampaignMode?: unknown;
  readonly arcadePureDefault?: unknown;
  readonly maxThreatClearedByPlane?: unknown;
  readonly clearedCampaignPlanes?: unknown;
  readonly practiceSnapshots?: unknown;
  readonly highScores?: unknown;
  /** Persisted migration flag set when a pre-expansion legacy save had cleared Core S6 (`boss_s6_otakebi`). */
  readonly legacyThreatUnlocked?: unknown;
}

/** `PilotLoadout` / `PilotLoadoutV3` as persisted by legacy builds (could still carry `'wpn_rail'`). */
interface LegacyPilotLoadoutLike {
  readonly primaryWeaponId?: unknown;
}

/** `SquadronStatsSave` — carried into `ProfileStatsV4` unchanged. */
interface LegacyStatsLike {
  readonly totalSorties?: unknown;
  readonly bestScoreSolo?: unknown;
  readonly bestScoreCoop?: unknown;
  readonly bestSector1Ticks?: unknown;
  readonly totalFullDismantles?: unknown;
}

/** The 14 `UserSettingsSave` fields as persisted (V1–V4 use the identical settings shape), plus v0.8's two optional fields. */
interface LegacySettingsLike {
  readonly alwaysShowHitbox?: unknown;
  readonly screenShake?: unknown;
  readonly reducedFlash?: unknown;
  readonly playerFireOpacity?: unknown;
  readonly colorBlindMode?: unknown;
  readonly audioAlertBanners?: unknown;
  readonly defaultAutofire?: unknown;
  readonly stickDeadzone?: unknown;
  readonly masterVolume?: unknown;
  readonly musicVolume?: unknown;
  readonly sfxVolume?: unknown;
  readonly muted?: unknown;
  readonly graphicsQuality?: unknown;
  readonly displayScaleMode?: unknown;
  readonly displayScaleModeRev?: unknown;
  readonly crtMode?: unknown; // c1
  readonly keyBindings?: unknown;
}

/** Legacy `run_checkpoint` envelope fields shared by V1/V2/V3 (used only to identify & tombstone a retired run). */
interface LegacyRunCheckpointLike {
  readonly schemaVersion?: unknown;
  readonly ownerRunId?: unknown;
  readonly runId?: unknown;
}

/* ------------------------------------------------------------------ */
/* ID tables (local: no runtime ID lists exist outside the retired modules) */
/* ------------------------------------------------------------------ */

const BOSS_IDS_V4: readonly BossId[] = [
  'boss_s1_colossus',
  'boss_s2_dreadnought',
  'boss_s3_rail_fortress',
  'boss_s4_twin_leviathan',
  'boss_s5_cryo_carrier',
  'boss_s6_otakebi',
  'boss_s7_magma_behemoth',
  'boss_s8_storm_kraken',
  'boss_s9_aegis_monolith',
  'boss_s10_crimson_sovereign',
  'boss_c2_gantry',
  'boss_c3_battleship',
  'boss_c4_rail_dome',
  'boss_c5_hover_tank',
  'boss_c6_super_bomber',
  'boss_c7_bomber_trio',
  'boss_c8_carrier',
  'boss_c9_hovercraft_trio',
  'boss_c10_mega_fortress',
];
const BOSS_ID_SET_V4: ReadonlySet<string> = new Set(BOSS_IDS_V4);
/** Full-campaign bosses: clearing one is what a per-plane Threat clear badge is derived from. */
const FINAL_BOSS_BY_CAMPAIGN: Record<V07CampaignMode, BossId> = {
  core: 'boss_s10_crimson_sovereign',
  classic: 'boss_c10_mega_fortress',
};
const CORE_SECTOR_IDS_V4: readonly CampaignSectorId[] = [
  'sec_1_emerald_foothills',
  'sec_2_azure_armada',
  'sec_3_foundry_rail',
  'sec_4_scorched_dune',
  'sec_5_frostbound_perimeter',
  'sec_6_sky_citadel',
  'sec_7_volcanic_caldera',
  'sec_8_tempest_trench',
  'sec_9_iron_bastion',
  'sec_10_apex_overlord',
];
const CLASSIC_SECTOR_IDS_V4: readonly CampaignSectorId[] = [
  'classic_s1',
  'classic_s2',
  'classic_s3',
  'classic_s4',
  'classic_s5',
  'classic_s6',
  'classic_s7',
  'classic_s8',
  'classic_s9',
  'classic_s10',
];
const CAMPAIGN_SECTOR_IDS_V4: readonly CampaignSectorId[] = [...CORE_SECTOR_IDS_V4, ...CLASSIC_SECTOR_IDS_V4];
const CAMPAIGN_SECTOR_ID_SET_V4: ReadonlySet<string> = new Set(CAMPAIGN_SECTOR_IDS_V4);
const SYSTEM_MODULE_ID_SET_V4: ReadonlySet<string> = new Set<string>(SYSTEM_MODULE_ORDER);
const DOCTRINE_KIT_ID_SET_V4: ReadonlySet<string> = new Set<string>(DOCTRINE_KIT_ORDER);

/** `'wpn_rail'` was renamed `'wpn_flamer'` in v0.5; older builds still persist the legacy id. */
const LEGACY_WEAPON_ALIASES_V4: Readonly<Record<string, WeaponId>> = { wpn_rail: 'wpn_flamer' };

/* ------------------------------------------------------------------ */
/* Validation helpers                                                  */
/* ------------------------------------------------------------------ */

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A `RunCheckpointV4` stamped by a prior live-v0.7+ sim schema (`6 .. V07_SIM_SCHEMA_VERSION - 1`). */
function isPriorSimCheckpoint(raw: unknown): raw is Record<string, unknown> {
  return (
    isRecord(raw) &&
    raw.schemaVersion === V07_RUN_CHECKPOINT_SCHEMA_VERSION &&
    isIntIn(raw.simSchemaVersion, 6, V07_SIM_SCHEMA_VERSION - 1)
  );
}

/** Plain-language notice shown when an incompatible mid-run checkpoint (v6–v9 or content hash mismatch) is retired. */
function contentMismatchCheckpointRetireNotice(): V4UpgradeNotice {
  return {
    kind: 'retired_legacy_checkpoint',
    detail: 'Previous run checkpoint was retired after a game update — your profile, settings and best times were preserved; please start a new sortie.',
  };
}

function isIntIn(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

/** Integer in `[min, max]`; non-finite input takes `fallback`, out-of-range input is clamped. */
function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  const n = Math.floor(v);
  return n < min ? min : n > max ? max : n;
}

function nonNegInt(v: unknown, fallback: number): number {
  return clampInt(v, 0, MAX_SAFE_INT, fallback);
}

function boolOr(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function strOr(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function nowIso(): string {
  return new Date().toISOString();
}

function errorDetail(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function uniqueStrings(items: readonly unknown[]): string[] {
  return Array.from(new Set(items.filter((x): x is string => typeof x === 'string')));
}

/** Maps a persisted (possibly pre-v0.5) weapon id onto the live `WeaponId` union, or `null`. */
export function migrateWeaponIdV4(raw: unknown): WeaponId | null {
  if (typeof raw !== 'string') return null;
  if (Object.hasOwn(LEGACY_WEAPON_ALIASES_V4, raw)) return LEGACY_WEAPON_ALIASES_V4[raw]!;
  return Object.hasOwn(WEAPONS, raw) ? (raw as WeaponId) : null;
}

function isBossIdV4(raw: unknown): raw is BossId {
  return typeof raw === 'string' && BOSS_ID_SET_V4.has(raw);
}

function isCampaignSectorIdV4(raw: unknown): raw is CampaignSectorId {
  return typeof raw === 'string' && CAMPAIGN_SECTOR_ID_SET_V4.has(raw);
}

function isWeaponLevelV4(raw: unknown): raw is WeaponLevel {
  return isIntIn(raw, 1, 6);
}

/** Union of boss lists in canonical order, deduped, valid `BossId`s only. Non-arrays are ignored. */
function unionBossIdsV4(...lists: readonly unknown[]): BossId[] {
  const present = new Set<string>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const id of list) if (typeof id === 'string') present.add(id);
  }
  return BOSS_IDS_V4.filter((id) => present.has(id));
}

function unionWeaponIdsV4(...lists: readonly unknown[]): WeaponId[] {
  const present = new Set<WeaponId>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const migrated = migrateWeaponIdV4(raw);
      if (migrated !== null) present.add(migrated);
    }
  }
  return WEAPON_PLANE_ORDER.filter((id) => present.has(id));
}

function migrateClearedCampaignPlanesV4(raw: unknown, issue: (detail: string) => void): readonly WeaponId[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    issue('clearedCampaignPlanes is not an array');
    return undefined;
  }
  return unionWeaponIdsV4(raw);
}

function hasRecordedThreatClearV4(profile: ProfileSaveV4): boolean {
  if (
    profile.clearedBossIds.includes('boss_s10_crimson_sovereign') ||
    profile.clearedBossIds.includes('boss_c10_mega_fortress')
  ) {
    return true;
  }
  return profile.legacyThreatUnlocked === true && profile.clearedBossIds.includes('boss_s6_otakebi');
}

/**
 * Legacy pre-hardening saves with a recorded full clear, `clearedCampaignPlanes === undefined`,
 * and all `maxThreatClearedByPlane` at 0 infer their Threat-0 badge from `lastP1Weapon`.
 * Seed that plane before mutating `lastP1Weapon` or initializing `clearedCampaignPlanes`.
 */
function legacyZeroThreatPlanesV4(profile: ProfileSaveV4): WeaponId[] {
  if (profile.clearedCampaignPlanes !== undefined) return [];
  if (!hasRecordedThreatClearV4(profile)) return [];
  if (WEAPON_PLANE_ORDER.some((id) => clampInt(profile.maxThreatClearedByPlane[id], 0, MAX_THREAT_RANK_V4, 0) > 0)) {
    return [];
  }
  return [profile.lastP1Weapon];
}

/** Materializes `clearedCampaignPlanes` for legacy all-zero Threat-0 saves before `lastP1Weapon` can change. */
export function seedLegacyZeroThreatPlanesV4(profile: ProfileSaveV4): ProfileSaveV4 {
  const legacyZero = legacyZeroThreatPlanesV4(profile);
  return legacyZero.length > 0 ? { ...profile, clearedCampaignPlanes: legacyZero } : profile;
}

function isSystemModuleIdV4(raw: unknown): raw is SystemModuleId {
  return typeof raw === 'string' && SYSTEM_MODULE_ID_SET_V4.has(raw);
}

function isDoctrineKitIdV4(raw: unknown): raw is DoctrineKitId {
  return typeof raw === 'string' && DOCTRINE_KIT_ID_SET_V4.has(raw);
}

function appendSettledRunIdV4(ids: readonly string[], runId: string | null): string[] {
  if (runId === null || runId.length === 0 || ids.includes(runId)) return [...ids];
  return [...ids, runId].slice(-MAX_SETTLED_RUN_IDS_V4);
}

/** Content equality: at the 64-entry cap, append-and-truncate keeps the length, so only a member check proves a change. */
function sameRunIdList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

function minOrOther(a: number | undefined, b: number): number {
  return a === undefined ? b : Math.min(a, b);
}

function minOrNull(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

/* ------------------------------------------------------------------ */
/* Profile field decoders                                              */
/* ------------------------------------------------------------------ */

const SCREEN_SHAKE_MODES_V4: readonly ScreenShakeMode[] = ['full', 'reduced', 'off'];
const COLOR_BLIND_MODES_V4: readonly ColorBlindMode[] = ['off', 'deuteranopia', 'protanopia', 'tritanopia', 'high_contrast'];
const GRAPHICS_QUALITIES_V4: readonly GraphicsQuality[] = ['auto', 'high', 'balanced', 'retro'];
const DISPLAY_SCALE_MODES_V4: readonly DisplayScaleMode[] = ['auto', 'sharp_fit', 'integer'];
const CRT_MODES_V4: readonly CrtMode[] = ['off', 'scanlines', 'crt']; // c1
/**
 * v0.8 presentation-policy revision (IMPLEMENTATION_PLAN_V0.8 §4). Saves without it persisted the old
 * `'sharp_fit'` default, which is moved to `'auto'` exactly once; afterwards an explicit `'sharp_fit'`
 * choice is kept on every later load.
 */
export const DISPLAY_SCALE_MODE_REV = 1;
/** v0.8 player-fire opacity setting range (D8: 50–100%), stored to two decimals. */
const PLAYER_FIRE_OPACITY_MIN = 0.5;
const PLAYER_FIRE_OPACITY_MAX = 1;

export function createDefaultSettingsV4(): UserSettingsSave {
  return {
    alwaysShowHitbox: false,
    screenShake: 'full',
    reducedFlash: false,
    playerFireOpacity: 1,
    colorBlindMode: 'off',
    audioAlertBanners: true,
    defaultAutofire: true,
    stickDeadzone: 0.15,
    masterVolume: 0.8,
    musicVolume: 0.6,
    sfxVolume: 0.8,
    muted: false,
    graphicsQuality: 'auto',
    displayScaleMode: 'auto',
    displayScaleModeRev: DISPLAY_SCALE_MODE_REV,
    crtMode: 'off', // c1
    keyBindings: {},
  };
}

function unitInterval(raw: unknown, fallback: number, issue: (detail: string) => void, field: string): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    issue(`settings.${field} is not a number`);
    return fallback;
  }
  return Math.min(1, Math.max(0, raw));
}

/** v0.8 player-fire opacity: clamped to 50–100% and rounded to 0.01; absent/corrupt falls back to 100%. */
function playerFireOpacityOr(raw: unknown, fallback: number, issue: (detail: string) => void): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    issue('settings.playerFireOpacity is not a number');
    return fallback;
  }
  return Math.round(Math.min(PLAYER_FIRE_OPACITY_MAX, Math.max(PLAYER_FIRE_OPACITY_MIN, raw)) * 100) / 100;
}

/**
 * v0.8 scale mode with the one-time `'sharp_fit'` → `'auto'` migration: a save whose
 * `displayScaleModeRev` predates `DISPLAY_SCALE_MODE_REV` persisted the old default, not a choice.
 */
function displayScaleModeOr(
  s: LegacySettingsLike,
  fallback: DisplayScaleMode,
  enumOr: (v: unknown, allowed: readonly DisplayScaleMode[], fallback: DisplayScaleMode, field: string) => DisplayScaleMode,
): DisplayScaleMode {
  const rev = typeof s.displayScaleModeRev === 'number' && Number.isFinite(s.displayScaleModeRev) ? s.displayScaleModeRev : 0;
  if (rev < DISPLAY_SCALE_MODE_REV && s.displayScaleMode === 'sharp_fit') return 'auto';
  return enumOr(s.displayScaleMode, DISPLAY_SCALE_MODES_V4, fallback, 'displayScaleMode');
}

/** Tolerant decode of all 14 settings; every corrupt field falls back to its default individually. */
function migrateSettingsV4(raw: unknown, issue: (detail: string) => void): UserSettingsSave {
  const defaults = createDefaultSettingsV4();
  if (!isRecord(raw)) {
    if (raw !== undefined) issue('settings is not an object');
    return defaults;
  }
  const s = raw as LegacySettingsLike;
  const enumOr = <T extends string>(v: unknown, allowed: readonly T[], fallback: T, field: string): T => {
    if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T;
    if (v !== undefined) issue(`settings.${field} is not a valid value`);
    return fallback;
  };
  const keyBindings: Record<string, readonly string[]> = {};
  if (isRecord(s.keyBindings)) {
    for (const [action, keys] of Object.entries(s.keyBindings)) {
      if (action === '__proto__' || action === 'constructor' || action === 'prototype') continue;
      if (Array.isArray(keys)) keyBindings[action] = keys.filter((k): k is string => typeof k === 'string');
    }
  }
  return {
    alwaysShowHitbox: boolOr(s.alwaysShowHitbox, defaults.alwaysShowHitbox),
    screenShake: enumOr(s.screenShake, SCREEN_SHAKE_MODES_V4, defaults.screenShake, 'screenShake'),
    reducedFlash: boolOr(s.reducedFlash, defaults.reducedFlash),
    playerFireOpacity: playerFireOpacityOr(s.playerFireOpacity, defaults.playerFireOpacity ?? 1, issue),
    colorBlindMode: enumOr(s.colorBlindMode, COLOR_BLIND_MODES_V4, defaults.colorBlindMode, 'colorBlindMode'),
    audioAlertBanners: boolOr(s.audioAlertBanners, defaults.audioAlertBanners),
    defaultAutofire: boolOr(s.defaultAutofire, defaults.defaultAutofire),
    stickDeadzone: unitInterval(s.stickDeadzone, defaults.stickDeadzone, issue, 'stickDeadzone'),
    masterVolume: unitInterval(s.masterVolume, defaults.masterVolume, issue, 'masterVolume'),
    musicVolume: unitInterval(s.musicVolume, defaults.musicVolume, issue, 'musicVolume'),
    sfxVolume: unitInterval(s.sfxVolume, defaults.sfxVolume, issue, 'sfxVolume'),
    muted: boolOr(s.muted, defaults.muted),
    graphicsQuality: enumOr(s.graphicsQuality, GRAPHICS_QUALITIES_V4, defaults.graphicsQuality, 'graphicsQuality'),
    displayScaleMode: displayScaleModeOr(s, defaults.displayScaleMode, enumOr),
    displayScaleModeRev: DISPLAY_SCALE_MODE_REV,
    crtMode: enumOr(s.crtMode, CRT_MODES_V4, defaults.crtMode ?? 'off', 'crtMode'), // c1
    keyBindings,
  };
}

function migrateStatsV4(raw: unknown): ProfileStatsV4 {
  const s: LegacyStatsLike = isRecord(raw) ? raw : {};
  return {
    totalSorties: nonNegInt(s.totalSorties, 0),
    bestScoreSolo: nonNegInt(s.bestScoreSolo, 0),
    bestScoreCoop: nonNegInt(s.bestScoreCoop, 0),
    bestSector1Ticks: isIntIn(s.bestSector1Ticks, 1, MAX_SAFE_INT) ? s.bestSector1Ticks : null,
    totalFullDismantles: nonNegInt(s.totalFullDismantles, 0),
  };
}

export function createDefaultThreatByPlane(): MaxThreatClearedByPlane {
  return { wpn_seeker: 0, wpn_beam: 0, wpn_spread: 0, wpn_flamer: 0, wpn_flame: 0, wpn_chakram: 0 };
}

function migrateThreatByPlane(raw: unknown): MaxThreatClearedByPlane {
  const out: Record<WeaponId, number> = createDefaultThreatByPlane();
  if (!isRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const weaponId = migrateWeaponIdV4(key);
    if (weaponId !== null) out[weaponId] = Math.max(out[weaponId], clampInt(value, 0, MAX_THREAT_RANK_V4, 0));
  }
  return out;
}

function migrateHighScoresV4(raw: unknown, fallbackIso: string): HighScoreEntryV4[] {
  if (!Array.isArray(raw)) return [];
  const out: HighScoreEntryV4[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const weaponId = migrateWeaponIdV4(entry.weaponId);
    if (weaponId === null || !isIntIn(entry.score, 1, MAX_SAFE_INT) || !isIntIn(entry.sector, 0, MAX_SAFE_INT)) continue;
    out.push({ score: entry.score, sector: entry.sector, weaponId, atIso: strOr(entry.atIso, fallbackIso) });
  }
  return normalizeHighScoresV4(out);
}

/** Top-20 table: sorted by score descending (stable), capped at `MAX_HIGH_SCORES_V4`. */
export function normalizeHighScoresV4(entries: readonly HighScoreEntryV4[]): HighScoreEntryV4[] {
  return [...entries].sort((a, b) => b.score - a.score).slice(0, MAX_HIGH_SCORES_V4);
}

/**
 * Saved Module list → a legal build: unknown (retired) ids dropped, duplicates removed, at most
 * `MAX_ACTIVE_MODULES` Active (the first wins) and at most `MAX_SYSTEM_MODULES` bays, order kept.
 */
export function sanitizeSavedModulesV4(raw: unknown): SystemModuleId[] {
  if (!Array.isArray(raw)) return [];
  const out: SystemModuleId[] = [];
  let actives = 0;
  for (const id of raw) {
    if (out.length >= MAX_SYSTEM_MODULES) break;
    if (!isSystemModuleIdV4(id) || out.includes(id)) continue;
    if (isActiveModule(id)) {
      if (actives >= MAX_ACTIVE_MODULES) continue;
      actives += 1;
    }
    out.push(id);
  }
  return out;
}

export function migratePracticeSnapshotV4(raw: unknown): PracticeBuildSnapshot | null {
  if (!isRecord(raw)) return null;
  const weaponId = migrateWeaponIdV4(raw.weaponId);
  if (weaponId === null || !isWeaponLevelV4(raw.weaponLevel) || !isIntIn(raw.upgradeMask, 0, UPGRADE_MASK_ALL)) return null;
  return { weaponId, weaponLevel: raw.weaponLevel, upgradeMask: raw.upgradeMask, modules: sanitizeSavedModulesV4(raw.modules) };
}

function migratePracticeSnapshotsV4(raw: unknown): PracticeSnapshotsByPlane {
  const out: Partial<Record<WeaponId, PracticeBuildSnapshot>> = {};
  if (!isRecord(raw)) return out;
  for (const value of Object.values(raw)) {
    const snapshot = migratePracticeSnapshotV4(value);
    if (snapshot !== null) out[snapshot.weaponId] = snapshot;
  }
  return out;
}

function migrateBestSectorTicksV4(raw: unknown): Partial<Record<CampaignSectorId, number>> {
  const out: Partial<Record<CampaignSectorId, number>> = {};
  if (!isRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (isCampaignSectorIdV4(key) && isIntIn(value, 1, MAX_SAFE_INT)) out[key] = value;
  }
  return out;
}

function legacyLoadoutWeapon(loadout: unknown): WeaponId | null {
  return isRecord(loadout) ? migrateWeaponIdV4((loadout as LegacyPilotLoadoutLike).primaryWeaponId) : null;
}

/* ------------------------------------------------------------------ */
/* Profile defaults & the pure tolerant legacy extractor               */
/* ------------------------------------------------------------------ */

export function createDefaultProfileV4(nowIso: string = new Date().toISOString()): ProfileSaveV4 {
  return {
    schemaVersion: PROFILE_SAVE_SCHEMA_VERSION,
    updatedAtIso: nowIso,
    writerBuild: PROFILE_WRITER_BUILD,
    lastP1Weapon: 'wpn_spread',
    lastP2Weapon: null,
    coopModeEnabled: false,
    lastCampaignMode: 'core',
    arcadePureDefault: false,
    reachedBossIds: [],
    clearedBossIds: [],
    maxThreatClearedByPlane: createDefaultThreatByPlane(),
    practiceSnapshots: {},
    highScores: [],
    bestSectorTicks: {},
    bestCampaignTicks: null,
    settledRunIds: [],
    settings: createDefaultSettingsV4(),
    stats: { totalSorties: 0, bestScoreSolo: 0, bestScoreCoop: 0, bestSector1Ticks: null, totalFullDismantles: 0 },
  };
}

export type ProfileSourceVersionV4 = 1 | 2 | 3 | 4 | 'fresh' | 'corrupt' | 'future';

export interface ExtractProfileV4Result {
  readonly profile: ProfileSaveV4;
  readonly sourceVersion: ProfileSourceVersionV4;
  /** Human-readable account of every migration / default decision (dropped layers, aliases, grandfathering). */
  readonly warnings: string[];
  /** Present only for `sourceVersion: 'future'`. */
  readonly futureSchemaVersion?: number;
}

/**
 * Pure, tolerant V1/V2/V3/V4 → `ProfileSaveV4` extraction (plan §3.3).
 *  - preserves all 14 settings (each corrupt field falls back to its default independently),
 *  - maps legacy `'wpn_rail'` → `'wpn_flamer'` everywhere it can appear,
 *  - unions `unlockedBossPractice` (and `clearedBossIds`) into `reachedBossIds`, valid `BossId`s only,
 *  - grandfathers legacy `maxThreatCleared` onto `lastP1Weapon` only when `boss_s6_otakebi` is cleared,
 *  - preserves high scores (top 20), best sector/campaign ticks, `settledRunIds` (cap 64), stats,
 *    `coopModeEnabled` and `lastCampaignMode`,
 *  - rejects `schemaVersion > 4` with `sourceVersion: 'future'` (the caller must never persist over it).
 */
export function extractProfileV4FromLegacy(raw: unknown, nowIso: string = new Date().toISOString()): ExtractProfileV4Result {
  const base = createDefaultProfileV4(nowIso);
  if (raw === undefined || raw === null) {
    return { profile: base, sourceVersion: 'fresh', warnings: [] };
  }
  const corrupt = (detail: string): ExtractProfileV4Result => ({
    profile: base,
    sourceVersion: 'corrupt',
    warnings: [`corrupt_reset: ${detail}`],
  });
  if (!isRecord(raw)) return corrupt('save record is not a JSON object');
  const rec = raw as LegacySquadronSaveLike;
  const version = rec.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version)) return corrupt('schemaVersion is not an integer');
  if (version > PROFILE_SAVE_SCHEMA_VERSION) {
    const result: ExtractProfileV4Result = {
      profile: base,
      sourceVersion: 'future',
      warnings: [`newer_build_detected: save schemaVersion ${version} is newer than this build's ${PROFILE_SAVE_SCHEMA_VERSION}`],
    };
    return { ...result, futureSchemaVersion: version };
  }
  if (version < 1) return corrupt(`schemaVersion ${String(version)} is not a known profile version`);

  const warnings: string[] = [];
  const issue = (detail: string): void => {
    warnings.push(`field_defaulted: ${detail}`);
  };
  const updatedAtIso = strOr(rec.updatedAtIso, nowIso);

  let lastP1Weapon: WeaponId = base.lastP1Weapon;
  let lastP2Weapon: WeaponId | null = base.lastP2Weapon;
  let reached: readonly BossId[];
  let cleared: readonly BossId[];
  let maxThreatClearedByPlane: MaxThreatClearedByPlane;
  let clearedCampaignPlanes: readonly WeaponId[] | undefined;
  let practiceSnapshots: PracticeSnapshotsByPlane;
  let highScores: readonly HighScoreEntryV4[];
  let lastCampaignMode: V07CampaignMode = base.lastCampaignMode;
  let arcadePureDefault = base.arcadePureDefault;
  let bestSectorTicks: Readonly<Partial<Record<CampaignSectorId, number>>>;
  let legacyThreatUnlocked = false;
  const stats = migrateStatsV4(rec.stats);

  if (version === PROFILE_SAVE_SCHEMA_VERSION) {
    const p1 = rec.lastP1Weapon === undefined ? base.lastP1Weapon : migrateWeaponIdV4(rec.lastP1Weapon);
    if (p1 === null) issue('lastP1Weapon is not a known weapon');
    lastP1Weapon = p1 ?? base.lastP1Weapon;
    const p2 = migrateWeaponIdV4(rec.lastP2Weapon);
    if (rec.lastP2Weapon !== null && rec.lastP2Weapon !== undefined && p2 === null) issue('lastP2Weapon is not a known weapon');
    lastP2Weapon = p2;
    if (rec.lastP1Weapon === 'wpn_rail') warnings.push('weapon_alias: wpn_rail → wpn_flamer (lastP1Weapon)');
    if (rec.lastP2Weapon === 'wpn_rail') warnings.push('weapon_alias: wpn_rail → wpn_flamer (lastP2Weapon)');
    reached = unionBossIdsV4(rec.reachedBossIds, rec.clearedBossIds);
    cleared = unionBossIdsV4(rec.clearedBossIds);
    maxThreatClearedByPlane = migrateThreatByPlane(rec.maxThreatClearedByPlane);
    clearedCampaignPlanes = migrateClearedCampaignPlanesV4(rec.clearedCampaignPlanes, issue);
    practiceSnapshots = migratePracticeSnapshotsV4(rec.practiceSnapshots);
    highScores = migrateHighScoresV4(rec.highScores, updatedAtIso);
    if (rec.lastCampaignMode !== undefined && rec.lastCampaignMode !== 'core' && rec.lastCampaignMode !== 'classic') {
      issue('lastCampaignMode is not core|classic');
    }
    lastCampaignMode = rec.lastCampaignMode === 'classic' ? 'classic' : 'core';
    arcadePureDefault = boolOr(rec.arcadePureDefault, base.arcadePureDefault);
    bestSectorTicks = migrateBestSectorTicksV4(rec.bestSectorTicks);
    legacyThreatUnlocked = rec.legacyThreatUnlocked === true;
  } else {
    // Legacy V1 / V2 / V3: read only what survives the v0.7 pure-arcade reset.
    const p1 = legacyLoadoutWeapon(rec.p1Loadout);
    if (rec.p1Loadout !== undefined && p1 === null) issue('p1Loadout.primaryWeaponId is not a known weapon');
    lastP1Weapon = p1 ?? base.lastP1Weapon;
    lastP2Weapon = legacyLoadoutWeapon(rec.p2Loadout);
    if (rec.p1Loadout !== undefined && isRecord(rec.p1Loadout) && rec.p1Loadout.primaryWeaponId === 'wpn_rail') {
      warnings.push('weapon_alias: wpn_rail → wpn_flamer (p1Loadout → lastP1Weapon)');
    }
    if (rec.p2Loadout !== undefined && isRecord(rec.p2Loadout) && rec.p2Loadout.primaryWeaponId === 'wpn_rail') {
      warnings.push('weapon_alias: wpn_rail → wpn_flamer (p2Loadout → lastP2Weapon)');
    }
    cleared = unionBossIdsV4(rec.clearedBossIds);
    const practiceOnly = unionBossIdsV4(rec.unlockedBossPractice).filter((id) => !cleared.includes(id));
    reached = unionBossIdsV4(rec.reachedBossIds, rec.unlockedBossPractice, rec.clearedBossIds);
    if (practiceOnly.length > 0) {
      warnings.push(`boss_practice_union: unlockedBossPractice added to reachedBossIds: ${practiceOnly.join(', ')}`);
    }
    maxThreatClearedByPlane = createDefaultThreatByPlane();
    const legacyThreat = clampInt(rec.maxThreatCleared, 0, MAX_THREAT_RANK_V4, 0);
    if (cleared.includes('boss_s6_otakebi')) {
      // Pre-expansion 6-sector saves that beat Core S6 stay grandfathered for Threat Rank selection.
      legacyThreatUnlocked = true;
    }
    if ((cleared.includes('boss_s10_crimson_sovereign') || cleared.includes('boss_s6_otakebi')) && legacyThreat > 0) {
      // Grandfathering rule (plan §3.3): a legacy Threat clear is attributed to the last P1 plane.
      maxThreatClearedByPlane = { ...maxThreatClearedByPlane, [lastP1Weapon]: legacyThreat };
      warnings.push(`threat_grandfathered: legacy maxThreatCleared ${legacyThreat} attributed to ${lastP1Weapon}`);
    }
    practiceSnapshots = {};
    highScores = [];
    arcadePureDefault = false;
    bestSectorTicks = migrateBestSectorTicksV4(rec.bestSectorTicks);
    if (stats.bestSector1Ticks !== null && bestSectorTicks.sec_1_emerald_foothills === undefined) {
      bestSectorTicks = { ...bestSectorTicks, sec_1_emerald_foothills: stats.bestSector1Ticks };
    }
    const dropped =
      version === 1
        ? 'salvage, squadron xp/rank, tech tier, blueprints, airframes, hangar modules, evolutions, loadout presets and secondary weapons'
        : version === 2
          ? 'salvage, squadron xp/rank, tech tier, blueprints, airframes, hangar modules, evolutions, presets, weapon mastery, liveries, contracts and secondary weapons'
          : 'Mirror of Night, salvage, liveries, contracts, airframe roster and secondary weapons';
    warnings.push(
      `migrated_v${version}: dropped ${dropped}; kept settings, boss clears, best times, stats, coop flag and loadout planes`,
    );
  }

  const bestCampaignTicks = isIntIn(rec.bestCampaignTicks, 1, MAX_SAFE_INT) ? rec.bestCampaignTicks : null;
  if (rec.bestCampaignTicks !== undefined && rec.bestCampaignTicks !== null && bestCampaignTicks === null) {
    issue('bestCampaignTicks is not a positive integer');
  }
  const settledRunIds = Array.isArray(rec.settledRunIds) ? uniqueStrings(rec.settledRunIds).slice(-MAX_SETTLED_RUN_IDS_V4) : [];

  const baseProfile: ProfileSaveV4 = {
    schemaVersion: PROFILE_SAVE_SCHEMA_VERSION,
    updatedAtIso,
    writerBuild: PROFILE_WRITER_BUILD,
    lastP1Weapon,
    lastP2Weapon,
    coopModeEnabled: boolOr(rec.coopModeEnabled, base.coopModeEnabled),
    lastCampaignMode,
    arcadePureDefault,
    reachedBossIds: reached,
    clearedBossIds: cleared,
    maxThreatClearedByPlane,
    practiceSnapshots,
    highScores,
    bestSectorTicks,
    bestCampaignTicks,
    settledRunIds,
    settings: migrateSettingsV4(rec.settings, issue),
    stats,
  };
  const profileWithLegacy: ProfileSaveV4 = legacyThreatUnlocked
    ? { ...baseProfile, legacyThreatUnlocked: true }
    : baseProfile;
  const profile: ProfileSaveV4 =
    clearedCampaignPlanes !== undefined
      ? { ...profileWithLegacy, clearedCampaignPlanes }
      : profileWithLegacy;
  if (version === PROFILE_SAVE_SCHEMA_VERSION) {
    return { profile, sourceVersion: PROFILE_SAVE_SCHEMA_VERSION, warnings };
  }
  return { profile, sourceVersion: version as 1 | 2 | 3, warnings };
}

/** Normalizes an in-memory `ProfileSaveV4` (caps, clamps, stale ids) exactly as a freshly read record would be. */
export function normalizeProfileV4(profile: ProfileSaveV4, nowIso: string = new Date().toISOString()): ProfileSaveV4 {
  const res = extractProfileV4FromLegacy(profile, nowIso);
  return res.profile;
}

function migrationNoticeV4(res: ExtractProfileV4Result): V4UpgradeNotice | null {
  switch (res.sourceVersion) {
    case 1:
    case 2:
    case 3:
      return { kind: `migrated_v${res.sourceVersion}`, detail: res.warnings.join('; ') };
    case 'corrupt':
      return { kind: 'corrupt_reset', detail: res.warnings.join('; ') };
    default:
      return null;
  }
}

type ProfileUpgradePlanV4 =
  | {
      readonly kind: 'ok';
      readonly profile: ProfileSaveV4 | null;
      readonly notices: readonly V4UpgradeNotice[];
      readonly migrated: boolean;
    }
  | { readonly kind: 'newer_build'; readonly detail: string; readonly futureVersion: number | null };

/**
 * Validate-before-write plan shared by the IndexedDB `onupgradeneeded` and the Tauri codec:
 * an existing `'profile_v4'` wins, otherwise the legacy `squadron_save` is extracted. A newer
 * build's record is reported (never written over) so the caller can abort before touching anything.
 */
function planProfileUpgradeV4(rawLegacy: unknown, rawProfile: unknown, atIso: string): ProfileUpgradePlanV4 {
  if (rawProfile !== undefined) {
    const existing = extractProfileV4FromLegacy(rawProfile, atIso);
    if (existing.sourceVersion === 'future') {
      return { kind: 'newer_build', detail: `profile schemaVersion ${String(existing.futureSchemaVersion)}`, futureVersion: existing.futureSchemaVersion ?? null };
    }
    const notice = migrationNoticeV4(existing);
    return { kind: 'ok', profile: existing.profile, notices: notice === null ? [] : [notice], migrated: false };
  }
  if (rawLegacy === undefined) return { kind: 'ok', profile: null, notices: [], migrated: false };
  const fromLegacy = extractProfileV4FromLegacy(rawLegacy, atIso);
  if (fromLegacy.sourceVersion === 'future') {
    return { kind: 'newer_build', detail: `save schemaVersion ${String(fromLegacy.futureSchemaVersion)}`, futureVersion: fromLegacy.futureSchemaVersion ?? null };
  }
  const notice = migrationNoticeV4(fromLegacy);
  return { kind: 'ok', profile: fromLegacy.profile, notices: notice === null ? [] : [notice], migrated: true };
}

/* ------------------------------------------------------------------ */
/* Pure profile mutations (settlement, practice snapshot)              */
/* ------------------------------------------------------------------ */

export type SortieOutcomeV4 = 'victory' | 'game_over' | 'abort';

export interface SectorClearV4 {
  readonly sectorId: CampaignSectorId;
  readonly ticks: number;
}

/** Everything a finished run contributes to the profile. Checkpoints carry no banked rewards in v0.7. */
export interface RunSettlementV4 {
  readonly runId: string;
  readonly outcome: SortieOutcomeV4;
  readonly mode: V07RunMode;
  readonly campaignMode: V07CampaignMode;
  /** `[P1 plane, P2 plane | null]` as launched. */
  readonly weapons: readonly [WeaponId, WeaponId | null];
  readonly score: number;
  /** Highest 1-based sector index the run reached. */
  readonly sectorReached: number;
  /** Sectors cleared this run with their clear ticks (merged as a per-sector minimum). */
  readonly sectorClears: readonly SectorClearV4[];
  /** Full-campaign clear ticks; `null` unless the campaign was completed. */
  readonly campaignTicks: number | null;
  readonly reachedBossIds: readonly BossId[];
  readonly clearedBossIds: readonly BossId[];
  /** Threat Rank the run was played at (recorded as a per-plane clear on a final-boss clear). */
  readonly threatRank: number;
  readonly fullDismantles: number;
  /** `false` in Boss Practice: zero profile diff (only the checkpoint is deleted). */
  readonly rewardsEnabled: boolean;
}

function mergeBestSectorTicksV4(
  base: Readonly<Partial<Record<CampaignSectorId, number>>>,
  incoming: Readonly<Partial<Record<CampaignSectorId, number>>>,
): Readonly<Partial<Record<CampaignSectorId, number>>> {
  const out: Partial<Record<CampaignSectorId, number>> = { ...base };
  for (const [key, value] of Object.entries(incoming)) {
    if (isCampaignSectorIdV4(key)) out[key] = minOrOther(out[key], value as number);
  }
  return out;
}

function mergeStatsV4(a: ProfileStatsV4, b: ProfileStatsV4): ProfileStatsV4 {
  return {
    totalSorties: Math.max(a.totalSorties, b.totalSorties),
    bestScoreSolo: Math.max(a.bestScoreSolo, b.bestScoreSolo),
    bestScoreCoop: Math.max(a.bestScoreCoop, b.bestScoreCoop),
    bestSector1Ticks: minOrNull(a.bestSector1Ticks, b.bestSector1Ticks),
    totalFullDismantles: Math.max(a.totalFullDismantles, b.totalFullDismantles),
  };
}

function mergeThreatByPlane(a: MaxThreatClearedByPlane, b: MaxThreatClearedByPlane): MaxThreatClearedByPlane {
  const out = {} as Record<WeaponId, number>;
  for (const id of WEAPON_PLANE_ORDER) {
    out[id] = Math.max(
      clampInt(a[id], 0, MAX_THREAT_RANK_V4, 0),
      clampInt(b[id], 0, MAX_THREAT_RANK_V4, 0),
    );
  }
  return out;
}

/**
 * Monotonic union of a caller's (possibly stale) in-memory profile with the durable one, so a
 * snapshot taken before another tab's write can never lose durable progress. Settings are patched transactionally and only
 * a newer snapshot may replace them. The last picked flags come from the caller. Every
 * counter, list and best time is merged without loss.
 */
export function mergeProfilesV4(stored: ProfileSaveV4, caller: ProfileSaveV4): ProfileSaveV4 {
  const highScores = new Map<string, HighScoreEntryV4>();
  for (const e of [...stored.highScores, ...caller.highScores]) highScores.set(`${e.atIso}|${e.score}|${e.sector}|${e.weaponId}`, e);
  const legacyThreatUnlocked = stored.legacyThreatUnlocked === true || caller.legacyThreatUnlocked === true;
  const mergedThreat = mergeThreatByPlane(stored.maxThreatClearedByPlane, caller.maxThreatClearedByPlane);
  const storedLegacyZero = legacyZeroThreatPlanesV4(stored);
  const callerLegacyZero = legacyZeroThreatPlanesV4(caller);
  const mergedClearedPlanes =
    stored.clearedCampaignPlanes !== undefined ||
    caller.clearedCampaignPlanes !== undefined ||
    storedLegacyZero.length > 0 ||
    callerLegacyZero.length > 0
      ? unionWeaponIdsV4(
          stored.clearedCampaignPlanes,
          caller.clearedCampaignPlanes,
          storedLegacyZero,
          callerLegacyZero,
          WEAPON_PLANE_ORDER.filter((id) => mergedThreat[id] > 0),
        )
      : undefined;
  const merged: ProfileSaveV4 = {
    ...stored,
    updatedAtIso: caller.updatedAtIso > stored.updatedAtIso ? caller.updatedAtIso : stored.updatedAtIso,
    lastP1Weapon: caller.lastP1Weapon,
    lastP2Weapon: caller.lastP2Weapon,
    coopModeEnabled: caller.coopModeEnabled,
    lastCampaignMode: caller.lastCampaignMode,
    arcadePureDefault: caller.arcadePureDefault,
    reachedBossIds: unionBossIdsV4(stored.reachedBossIds, caller.reachedBossIds, stored.clearedBossIds, caller.clearedBossIds),
    clearedBossIds: unionBossIdsV4(stored.clearedBossIds, caller.clearedBossIds),
    maxThreatClearedByPlane: mergedThreat,
    ...(mergedClearedPlanes !== undefined ? { clearedCampaignPlanes: mergedClearedPlanes } : {}),
    practiceSnapshots: { ...caller.practiceSnapshots, ...stored.practiceSnapshots },
    highScores: normalizeHighScoresV4([...highScores.values()]),
    bestSectorTicks: mergeBestSectorTicksV4(stored.bestSectorTicks, caller.bestSectorTicks),
    bestCampaignTicks: minOrNull(stored.bestCampaignTicks, caller.bestCampaignTicks),
    settledRunIds: appendSettledRunIdsV4(stored.settledRunIds, caller.settledRunIds),
    settings: caller.updatedAtIso > stored.updatedAtIso ? caller.settings : stored.settings,
    stats: mergeStatsV4(stored.stats, caller.stats),
  };
  return legacyThreatUnlocked ? { ...merged, legacyThreatUnlocked: true } : merged;
}

function appendSettledRunIdsV4(base: readonly string[], incoming: readonly string[]): string[] {
  // Keep the last occurrence so a stale caller can only fill space before the durable tail.
  const newestFirst = new Set([...incoming, ...base].reverse());
  newestFirst.delete('');
  return [...newestFirst].reverse().slice(-MAX_SETTLED_RUN_IDS_V4);
}

/** Inserts one high-score entry keeping the table sorted descending and capped at 20. */
export function insertHighScoreV4(highScores: readonly HighScoreEntryV4[], entry: HighScoreEntryV4): HighScoreEntryV4[] {
  return normalizeHighScoresV4([...highScores, entry]);
}

/**
 * Pure settlement: idempotent on `settledRunIds`, unions boss lists, records a per-plane Threat
 * clear when a final boss fell, inserts the score into the top-20 table, merges best times and
 * bumps statistics. `rewardsEnabled: false` (Boss Practice) is a strict no-op.
 */
export function settleRunIntoProfileV4(
  profile: ProfileSaveV4,
  settlement: RunSettlementV4,
  nowIso: string = new Date().toISOString(),
): ProfileSaveV4 {
  if (!settlement.rewardsEnabled) return profile;
  if (settlement.runId.length === 0 || profile.settledRunIds.includes(settlement.runId)) return profile;
  const p1 = settlement.weapons[0] ?? profile.lastP1Weapon;
  const cleared = unionBossIdsV4(profile.clearedBossIds, settlement.clearedBossIds);
  const reached = unionBossIdsV4(profile.reachedBossIds, settlement.reachedBossIds, settlement.clearedBossIds, cleared);
  let maxThreatClearedByPlane = profile.maxThreatClearedByPlane;
  const legacyZeroPlanes = legacyZeroThreatPlanesV4(profile);
  let clearedCampaignPlanes: readonly WeaponId[] | undefined =
    profile.clearedCampaignPlanes !== undefined
      ? profile.clearedCampaignPlanes
      : legacyZeroPlanes.length > 0
        ? legacyZeroPlanes
        : undefined;
  // Historical kills unlock access, but only this sortie can earn its plane a higher rank.
  if (settlement.clearedBossIds.includes(FINAL_BOSS_BY_CAMPAIGN[settlement.campaignMode])) {
    const prevRank = clampInt(maxThreatClearedByPlane[p1], 0, MAX_THREAT_RANK_V4, 0);
    maxThreatClearedByPlane = {
      ...maxThreatClearedByPlane,
      [p1]: Math.max(prevRank, clampInt(settlement.threatRank, 0, MAX_THREAT_RANK_V4, 0)),
    };
    clearedCampaignPlanes = unionWeaponIdsV4(
      clearedCampaignPlanes,
      WEAPON_PLANE_ORDER.filter((id) => clampInt(profile.maxThreatClearedByPlane[id], 0, MAX_THREAT_RANK_V4, 0) > 0),
      [p1],
    );
  }
  const score = nonNegInt(settlement.score, 0);
  const highScores =
    score > 0
      ? insertHighScoreV4(profile.highScores, {
          score,
          sector: nonNegInt(settlement.sectorReached, 0),
          weaponId: p1,
          atIso: nowIso,
        })
      : profile.highScores;
  const sectorClears: Partial<Record<CampaignSectorId, number>> = {};
  for (const c of settlement.sectorClears) {
    if (isCampaignSectorIdV4(c.sectorId) && isIntIn(c.ticks, 1, MAX_SAFE_INT)) sectorClears[c.sectorId] = c.ticks;
  }
  const bestSectorTicks = mergeBestSectorTicksV4(profile.bestSectorTicks, sectorClears);
  const bestCampaignTicks =
    isIntIn(settlement.campaignTicks, 1, MAX_SAFE_INT) ? minOrNull(profile.bestCampaignTicks, settlement.campaignTicks) : profile.bestCampaignTicks;
  const isCoop = settlement.mode === 'coop';
  return {
    ...profile,
    updatedAtIso: nowIso,
    lastP1Weapon: p1,
    lastP2Weapon: settlement.weapons[1] ?? profile.lastP2Weapon,
    lastCampaignMode: settlement.campaignMode,
    reachedBossIds: reached,
    clearedBossIds: cleared,
    maxThreatClearedByPlane,
    ...(clearedCampaignPlanes !== undefined ? { clearedCampaignPlanes } : {}),
    highScores,
    bestSectorTicks,
    bestCampaignTicks,
    settledRunIds: appendSettledRunIdV4(profile.settledRunIds, settlement.runId),
    stats: mergeStatsV4(profile.stats, {
      totalSorties: profile.stats.totalSorties + 1,
      bestScoreSolo: isCoop ? profile.stats.bestScoreSolo : Math.max(profile.stats.bestScoreSolo, score),
      bestScoreCoop: isCoop ? Math.max(profile.stats.bestScoreCoop, score) : profile.stats.bestScoreCoop,
      bestSector1Ticks: sectorClears.sec_1_emerald_foothills ?? null,
      totalFullDismantles: profile.stats.totalFullDismantles + nonNegInt(settlement.fullDismantles, 0),
    }),
  };
}

/**
 * "My Last Build" from a live pilot build. Overhaul bits `0..8` only: Boss Trophy Boon bits
 * (`9..14`, D-083) are stripped here so `migratePracticeSnapshotV4` never rejects the snapshot and
 * Boss Practice never inherits trophies.
 */
export function practiceBuildSnapshotOf(build: {
  readonly weaponId: WeaponId;
  readonly weaponLevel: WeaponLevel;
  readonly upgradeMask: number;
  readonly modules: readonly SystemModuleId[];
}): PracticeBuildSnapshot {
  return {
    weaponId: build.weaponId,
    weaponLevel: build.weaponLevel,
    upgradeMask: build.upgradeMask & UPGRADE_MASK_ALL,
    modules: [...build.modules],
  };
}

/** Stores the plane's "My Last Build" snapshot (one per plane), replacing any previous one. */
export function recordPracticeBuildSnapshot(profile: ProfileSaveV4, snapshot: PracticeBuildSnapshot): ProfileSaveV4 {
  const clean = migratePracticeSnapshotV4(snapshot);
  if (clean === null) return profile;
  return { ...profile, practiceSnapshots: { ...profile.practiceSnapshots, [clean.weaponId]: clean } };
}

/* ------------------------------------------------------------------ */
/* JSON export / import                                                */
/* ------------------------------------------------------------------ */

export function exportProfileJsonV4(profile: ProfileSaveV4): string {
  return JSON.stringify({ format: SAVE_EXPORT_FORMAT_V4, schemaVersion: PROFILE_SAVE_SCHEMA_VERSION, exportedAtIso: nowIso(), save: profile });
}

/** Accepts a V4 export envelope, a raw `ProfileSaveV4`, or a legacy V1/V2/V3 record/export. Future schemas yield `null`. */
export function importProfileJsonV4(raw: string): ProfileSaveV4 | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const target = isRecord(parsed) && parsed.format === SAVE_EXPORT_FORMAT_V4 ? parsed.save : parsed;
  if (!isRecord(target)) return null;
  const res = extractProfileV4FromLegacy(target);
  return res.sourceVersion === 'future' ? null : res.profile;
}

/* ------------------------------------------------------------------ */
/* RunCheckpointV4 codec                                               */
/* ------------------------------------------------------------------ */

/** Optional controller statistics, separate from the frozen sim snapshot. */
export interface RunCheckpointV4 extends SimCheckpointV4 {
  readonly sectorClears?: readonly SectorClearV4[];
  readonly maxMedalChainBps?: number;
}

export type DecodedCheckpointV4 =
  | { readonly kind: 'valid'; readonly checkpoint: RunCheckpointV4 }
  /** The envelope or simulation schema belongs to a newer build. */
  | { readonly kind: 'future'; readonly simSchemaVersion: number }
  | { readonly kind: 'future'; readonly schemaVersion: number }
  /** `legacy` = V1/V2/V3 record (retired with a notice); `stale`/`corrupt` = unusable V4 record (retired silently, owner tombstoned). */
  | { readonly kind: 'retire'; readonly reason: 'legacy' | 'stale' | 'corrupt'; readonly schemaVersion: unknown; readonly ownerRunId: string | null };

function futureCheckpointDetail(decoded: Extract<DecodedCheckpointV4, { kind: 'future' }>): string {
  return 'schemaVersion' in decoded
    ? `run_checkpoint schemaVersion ${decoded.schemaVersion}`
    : `run_checkpoint simSchemaVersion ${decoded.simSchemaVersion}`;
}

function extractOwnerRunId(raw: Record<string, unknown>): string | null {
  if (typeof raw.ownerRunId === 'string' && raw.ownerRunId.length > 0) return raw.ownerRunId;
  if (typeof raw.runId === 'string' && raw.runId.length > 0) return raw.runId;
  return null;
}

function decodeBoolTuple(raw: unknown): readonly [boolean, boolean] {
  const t = Array.isArray(raw) ? raw : [];
  return [t[0] === true, t[1] === true];
}

function decodeWeaponsTuple(raw: unknown): readonly [WeaponId, WeaponId | null] {
  if (!Array.isArray(raw) || raw.length !== 2) return ['wpn_spread', null];
  const p1 = migrateWeaponIdV4(raw[0]) ?? 'wpn_spread';
  return [p1, migrateWeaponIdV4(raw[1])];
}

function decodeKitsTuple(raw: unknown): readonly [DoctrineKitId | null, DoctrineKitId | null] {
  const t = Array.isArray(raw) ? raw : [];
  return [isDoctrineKitIdV4(t[0]) ? t[0] : null, isDoctrineKitIdV4(t[1]) ? t[1] : null];
}

function decodeSnapshotsTuple(raw: unknown): readonly [PracticeBuildSnapshot | null, PracticeBuildSnapshot | null] {
  const t = Array.isArray(raw) ? raw : [];
  return [migratePracticeSnapshotV4(t[0]), migratePracticeSnapshotV4(t[1])];
}

function migrateDraftCommandsV4(raw: unknown): DraftCommand[] {
  if (!Array.isArray(raw)) return [];
  const out: DraftCommand[] = [];
  for (const c of raw) {
    if (!isRecord(c)) continue;
    if (!isIntIn(c.atTick, 0, MAX_SAFE_INT)) continue;
    if (c.pilot !== 0 && c.pilot !== 1) continue;
    if (typeof c.action !== 'string' || !Object.hasOwn(DRAFT_ACTION_CODE, c.action)) continue;
    out.push({ atTick: c.atTick, pilot: c.pilot, action: c.action as DraftCommand['action'] });
  }
  return out;
}

function migrateInputLogV4(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is number => Number.isInteger(x) && x >= 0 && x <= 0xffff);
}

function decodeLaunchSpecV4(
  raw: unknown,
  fallback: { readonly seed: number; readonly mode: V07RunMode; readonly nextSectorId: CampaignSectorId; readonly maxSectorIndex: number },
): LaunchRunSpecV4 {
  const r = isRecord(raw) ? raw : {};
  return {
    seed: typeof r.seed === 'number' && Number.isFinite(r.seed) ? r.seed : fallback.seed,
    mode: r.mode === 'coop' ? 'coop' : r.mode === 'solo' ? 'solo' : fallback.mode,
    campaignMode:
      r.campaignMode === 'classic' || r.campaignMode === 'core'
        ? r.campaignMode
        : fallback.nextSectorId.startsWith('classic_')
          ? 'classic'
          : 'core',
    runKind: r.runKind === 'boss_practice' || r.runKind === 'drop_in' ? r.runKind : 'campaign',
    weapons: decodeWeaponsTuple(r.weapons),
    startSectorId: isCampaignSectorIdV4(r.startSectorId) ? r.startSectorId : fallback.nextSectorId,
    startSegmentIndex: nonNegInt(r.startSegmentIndex, 0),
    maxSectorIndex: nonNegInt(r.maxSectorIndex, fallback.maxSectorIndex),
    startWeaponLevel: isWeaponLevelV4(r.startWeaponLevel) ? r.startWeaponLevel : 1,
    practicePhase: r.practicePhase === 2 ? 2 : r.practicePhase === 3 ? 3 : 1,
    practiceBossId: isBossIdV4(r.practiceBossId) ? r.practiceBossId : null,
    threatRank: clampInt(r.threatRank, 0, MAX_THREAT_RANK_V4, 0),
    arcadePure: boolOr(r.arcadePure, false),
    doctrineKits: decodeKitsTuple(r.doctrineKits),
    practiceSnapshot: decodeSnapshotsTuple(r.practiceSnapshot),
    initialAutofire: decodeBoolTuple(r.initialAutofire),
  };
}

/**
 * Validates a raw `run_checkpoint`. A record is `valid` only when it is a `RunCheckpointV4`
 * (`schemaVersion === 4`), carries the live `simSchemaVersion` (`V07_SIM_SCHEMA_VERSION`) and its durable owner is the
 * run itself (`ownerRunId === runId`). V1/V2/V3 records are `legacy`; anything else unusable is
 * retired as `stale` or `corrupt` (a record of the previous sim schema is stale, retired with a notice).
 */
export function decodeCheckpointV4(raw: unknown): DecodedCheckpointV4 {
  if (!isRecord(raw)) return { kind: 'retire', reason: 'corrupt', schemaVersion: undefined, ownerRunId: null };
  const legacy = raw as LegacyRunCheckpointLike;
  const ownerRunId = extractOwnerRunId(raw);
  if (typeof raw.schemaVersion === 'number' && Number.isInteger(raw.schemaVersion) && raw.schemaVersion > V07_RUN_CHECKPOINT_SCHEMA_VERSION) {
    return { kind: 'future', schemaVersion: raw.schemaVersion };
  }
  if (legacy.schemaVersion !== V07_RUN_CHECKPOINT_SCHEMA_VERSION) {
    const isLegacy = legacy.schemaVersion === 1 || legacy.schemaVersion === 2 || legacy.schemaVersion === 3;
    return { kind: 'retire', reason: isLegacy ? 'legacy' : 'corrupt', schemaVersion: legacy.schemaVersion, ownerRunId };
  }
  if (typeof raw.simSchemaVersion === 'number' && Number.isInteger(raw.simSchemaVersion) && raw.simSchemaVersion > V07_SIM_SCHEMA_VERSION) {
    return { kind: 'future', simSchemaVersion: raw.simSchemaVersion };
  }
  const retire = (reason: 'stale' | 'corrupt'): DecodedCheckpointV4 => ({
    kind: 'retire',
    reason,
    schemaVersion: raw.schemaVersion,
    ownerRunId,
  });
  if (typeof raw.runId !== 'string' || raw.runId.length === 0) return retire('corrupt');
  if (raw.ownerRunId !== raw.runId) return retire('corrupt');
  if (typeof raw.simSchemaVersion !== 'number' || !Number.isInteger(raw.simSchemaVersion)) return retire('corrupt');
  if (raw.simSchemaVersion !== V07_SIM_SCHEMA_VERSION) return retire('stale');
  if (typeof raw.contentHash !== 'number' || !Number.isFinite(raw.contentHash)) return retire('corrupt');
  if (!isIntIn(raw.paidThroughSector, 0, MAX_SAFE_INT)) return retire('corrupt');
  if (raw.mode !== 'solo' && raw.mode !== 'coop') return retire('corrupt');
  if (!isCampaignSectorIdV4(raw.nextSectorId)) return retire('corrupt');
  const maxSectorIndex = nonNegInt(raw.maxSectorIndex, 0);
  const seed = typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? raw.seed : 0;
  const launchSpec = decodeLaunchSpecV4(raw.launchSpec, {
    seed,
    mode: raw.mode,
    nextSectorId: raw.nextSectorId,
    maxSectorIndex,
  });
  const checkpoint: RunCheckpointV4 = {
    schemaVersion: V07_RUN_CHECKPOINT_SCHEMA_VERSION,
    ownerRunId: raw.runId,
    runId: raw.runId,
    savedAtIso: strOr(raw.savedAtIso, ''),
    simSchemaVersion: V07_SIM_SCHEMA_VERSION,
    contentHash: raw.contentHash,
    paidThroughSector: raw.paidThroughSector,
    mode: raw.mode,
    nextSectorId: raw.nextSectorId,
    seed,
    launchSpec,
    worldSnapshot: raw.worldSnapshot,
    ...(Array.isArray(raw.sectorClears) ? {
      sectorClears: raw.sectorClears.flatMap((entry: unknown) =>
        isRecord(entry) && isCampaignSectorIdV4(entry.sectorId) && isIntIn(entry.ticks, 0, MAX_SAFE_INT)
          ? [{ sectorId: entry.sectorId, ticks: entry.ticks }] : []),
    } : {}),
    ...(isIntIn(raw.maxMedalChainBps, 0, MAX_SAFE_INT) ? { maxMedalChainBps: raw.maxMedalChainBps } : {}),
    inputLog: migrateInputLogV4(raw.inputLog),
    draftCommands: migrateDraftCommandsV4(raw.draftCommands),
    reachedBossIds: unionBossIdsV4(raw.reachedBossIds),
    clearedBossIds: unionBossIdsV4(raw.clearedBossIds),
    maxSectorIndex,
  };
  return { kind: 'valid', checkpoint };
}

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

export type FileStoreErrorReasonV4 = 'load' | 'upgrade' | 'write';

/** Raised for an unreadable or corrupt store, a failed one-shot upgrade, or a rejected commit write. */
export class FileStoreErrorV4 extends Error {
  constructor(
    message: string,
    readonly reason: FileStoreErrorReasonV4,
  ) {
    super(message);
    this.name = 'FileStoreErrorV4';
  }
}

/** Save data (profile record or store format) was written by a newer build: refuse, never overwrite. */
export class NewerBuildDetectedError extends Error {
  constructor(
    readonly detail: string,
    readonly futureVersion: number | null,
  ) {
    super(`save data was written by a newer build (${detail})`);
    this.name = 'NewerBuildDetectedError';
  }
}

class DatabaseUpgradeError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : 'IndexedDB v4 upgrade failed');
    this.name = 'DatabaseUpgradeError';
  }
}

/* ------------------------------------------------------------------ */
/* Transactional record store (IndexedDB and memory backends)          */
/* ------------------------------------------------------------------ */

type TxMode = 'readonly' | 'readwrite';

interface TxHandle {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

interface TxStore {
  /** Runs `body` inside one transaction and resolves only once that transaction commits. */
  transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T>;
  close(): void;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function isInvalidStateError(err: unknown): boolean {
  return (err instanceof Error || isRecord(err)) && err.name === 'InvalidStateError';
}

class IndexedDbTxStore implements TxStore {
  private closed = false;
  private reopening: Promise<IDBDatabase> | null = null;

  constructor(
    private db: IDBDatabase,
    private readonly reopen?: () => Promise<IDBDatabase>,
  ) {}

  async transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    if (this.closed) throw new DOMException('IndexedDB store is closed', 'InvalidStateError');
    try {
      return await this.runOnce(this.db, mode, body);
    } catch (err) {
      if (this.closed || this.reopen === undefined || !isInvalidStateError(err)) throw err;
      const freshDb = await this.reopenOnce();
      if (this.closed) throw new DOMException('IndexedDB store is closed', 'InvalidStateError');
      return await this.runOnce(freshDb, mode, body);
    }
  }

  private async reopenOnce(): Promise<IDBDatabase> {
    if (this.reopening !== null) return this.reopening;
    const reopenFn = this.reopen!;
    const pending = reopenFn()
      .then((freshDb) => {
        if (this.closed) {
          freshDb.close();
          throw new DOMException('IndexedDB store is closed', 'InvalidStateError');
        }
        try {
          this.db.close();
        } catch {
          // already closed
        }
        this.db = freshDb;
        return freshDb;
      })
      .finally(() => {
        if (this.reopening === pending) this.reopening = null;
      });
    this.reopening = pending;
    return pending;
  }

  private runOnce<T>(db: IDBDatabase, mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = db.transaction(PROFILE_STORE_NAME, mode);
      } catch (err) {
        reject(err);
        return;
      }
      let settled = false;
      let bodyDone = false;
      let bodyFailed = false;
      let bodyError: unknown = null;
      let value: T | undefined = undefined;
      let completed = false;
      const settle = (): void => {
        if (settled) return;
        if (bodyFailed) {
          settled = true;
          reject(bodyError);
        } else if (bodyDone) {
          // Resolution requires the body to have finished AND `oncomplete` to have fired.
          settled = true;
          resolve(value as T);
        }
      };
      tx.oncomplete = () => {
        completed = true;
        settle();
      };
      tx.onerror = () => {
        settled = true;
        reject(tx.error ?? new Error('IndexedDB transaction failed'));
      };
      tx.onabort = () => {
        settled = true;
        reject(bodyFailed ? bodyError : (tx.error ?? new Error('IndexedDB transaction aborted')));
      };
      const handle: TxHandle = {
        get: (key) => request(tx.objectStore(PROFILE_STORE_NAME).get(key)),
        put: async (key, val) => {
          await request(tx.objectStore(PROFILE_STORE_NAME).put(val, key));
        },
        delete: async (key) => {
          await request(tx.objectStore(PROFILE_STORE_NAME).delete(key));
        },
      };
      body(handle).then(
        (v) => {
          value = v;
          bodyDone = true;
          if (completed) settle();
        },
        (err: unknown) => {
          bodyFailed = true;
          bodyError = err;
          try {
            tx.abort();
          } catch {
            // transaction already finished; surface the body error directly
          }
          settle();
        },
      );
    });
  }

  close(): void {
    this.closed = true;
    this.db.close();
  }
}

class MemoryTxStore implements TxStore {
  private readonly records = new Map<string, unknown>();
  private tail: Promise<unknown> = Promise.resolve();
  private closed = false;

  transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    // Transactions are serialized and roll back on error, mirroring IndexedDB semantics.
    const run = this.tail.then(async () => {
      if (this.closed) throw new Error('Storage adapter is closed');
      const snapshot = mode === 'readwrite' ? new Map(this.records) : null;
      const handle: TxHandle = {
        get: async (key) => {
          const v = this.records.get(key);
          return v === undefined ? undefined : structuredClone(v);
        },
        put: async (key, val) => {
          this.records.set(key, structuredClone(val));
        },
        delete: async (key) => {
          this.records.delete(key);
        },
      };
      try {
        return await body(handle);
      } catch (err) {
        if (snapshot !== null) {
          this.records.clear();
          for (const [k, v] of snapshot) this.records.set(k, v);
        }
        throw err;
      }
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  close(): void {
    this.closed = true;
  }
}

/* ------------------------------------------------------------------ */
/* Public service contract                                             */
/* ------------------------------------------------------------------ */

export type ResumeRejectionV4 = 'none' | 'missing' | 'tab_lock';

export interface ProfileMutationResult {
  readonly ok: boolean;
  readonly profile: ProfileSaveV4;
  /** `'newer_build'`: a newer build's profile is persisted and this build refused to overwrite it. */
  readonly reason?: 'newer_build';
}

export interface CheckpointCommitRequestV4 {
  readonly checkpoint: RunCheckpointV4;
  readonly profile: ProfileSaveV4;
}

export type CheckpointConflictV4 = 'foreign_checkpoint_owner' | 'tab_lock' | 'already_settled' | 'newer_build';

export type CheckpointCommitResultV4 =
  | { readonly ok: true; readonly profile: ProfileSaveV4 }
  | {
      readonly ok: false;
      readonly conflict: CheckpointConflictV4;
      readonly ownerRunId?: string;
      readonly profile: ProfileSaveV4;
    };

export interface SettlementCommitRequestV4 extends RunSettlementV4 {
  /** Caller's in-memory profile (merged monotonically into the durable record). */
  readonly profile: ProfileSaveV4;
  readonly deleteCheckpointRunId: string | null;
  readonly practiceBuilds?: readonly PracticeBuildSnapshot[];
}

/** A lost lease is a terminal conflict, distinct from a retryable disk error. */
export class RunLeaseConflictError extends Error {
  readonly conflict = 'tab_lock';
  constructor(readonly runId: string) {
    super('Checkpoint ownership changed. Resume from the current save before continuing.');
  }
}

export interface CheckpointExpectationV4 {
  readonly simSchemaVersion: number;
  readonly contentHash: number;
}

export interface StorageV4Service {
  /** `true` for IndexedDB and the desktop file store, `false` for the in-memory fallback. */
  readonly isDurable: boolean;
  readonly durabilityWarning: string | null;
  /** Upgrade / rollback events observed by this adapter (migration kind, retired checkpoint, newer build, corrupt reset). */
  readonly upgradeNotices: readonly V4UpgradeNotice[];
  /** `RETIRED_LEGACY_CHECKPOINT_NOTICE_V4` once a V1/V2/V3 checkpoint has been retired, else `null`. */
  readonly retiredCheckpointNotice: string | null;
  readonly lastResumeRejection: ResumeRejectionV4;
  /** Invoked when another tab already owns the run this tab tried to claim. */
  onTabLockConflict: ((runId: string) => void) | null;

  /** `null` on a fresh install or when a newer build's record is persisted. */
  loadProfile(): Promise<ProfileSaveV4 | null>;
  /** Overwrites `'profile_v4'` wholesale (normalized); rejects with `NewerBuildDetectedError` over a newer record. */
  saveProfile(profile: ProfileSaveV4): Promise<void>;
  /**
   * Transactional read-modify-write against the durable profile: `null` from `mutator` refuses
   * without writing. Every call is serialized, so concurrent mutations never lose updates.
   */
  commitProfileMutation(mutator: (current: ProfileSaveV4) => ProfileSaveV4 | null): Promise<ProfileMutationResult>;
  /** Read-only inspection of the live checkpoint; never retires, tombstones or deletes anything. */
  peekCheckpoint(): Promise<RunCheckpointV4 | null>;
  /**
   * Returns the live V4 checkpoint matching `expected`, or `null`. Legacy V1–V3 checkpoints are
   * retired with the legacy notice; stale/corrupt/settled V4 checkpoints are retired with their
   * owner tombstoned into `settledRunIds`. A newer build's checkpoint is left untouched.
   */
  loadCheckpoint(expected: CheckpointExpectationV4): Promise<RunCheckpointV4 | null>;
  /** Claims the tab lease and stores profile + checkpoint in ONE transaction; foreign owners are rejected. */
  commitSectorCheckpoint(req: CheckpointCommitRequestV4): Promise<CheckpointCommitResultV4>;
  /** Close-flush variant, with the same atomic lease check as a sector checkpoint. */
  saveCheckpointNow(req: CheckpointCommitRequestV4): Promise<CheckpointCommitResultV4>;
  /** Settles a run (profile update + `settledRunIds` + optional checkpoint delete) in ONE transaction (idempotent). */
  commitSortieSettlement(req: SettlementCommitRequestV4): Promise<ProfileSaveV4>;
  /** Acquires the multi-tab lease for `runId` and returns its checkpoint, or `null`. */
  consumeCheckpointForResume(runId: string, expected?: CheckpointExpectationV4): Promise<RunCheckpointV4 | null>;
  /** Durably deletes `run_checkpoint` when it belongs to `runId`, tombstones the run, then releases the tab lease. */
  deleteCheckpoint(runId: string): Promise<void>;
  /** Releases this tab's lease on `runId` (e.g. when a checkpoint fails to deserialize). */
  releaseRunLock(runId: string): void;
  /** Resolves once every queued mutation has committed (used by close / pagehide flush paths). */
  flush(): Promise<void>;
  exportProfileJson(profile: ProfileSaveV4): string;
  importProfileJson(raw: string): ProfileSaveV4 | null;
  close(): void;
}

export interface StorageV4AdapterOptions {
  /** Deprecated. IndexedDB now arbitrates claims transactionally without a timeout. */
  readonly arbitrationMs?: number;
  /** Invoked before `open` resolves if another open connection blocks the DB upgrade. */
  readonly onBlocked?: () => void;
  /** Invoked if another tab triggers a version change and this connection closes. */
  readonly onVersionChange?: () => void;
  /** Optional test hook executed inside the DB upgrade transaction (or before the file store's upgrade write) before commit. */
  readonly onUpgradeHook?: () => void;
  /** Desktop runtime core bridge; when omitted `globalThis.__TAURI__` is probed. `null` forces the Web path. */
  readonly tauriBridge?: TauriCoreBridge | null;
}

/* ------------------------------------------------------------------ */
/* Adapter core (backend-agnostic atomic semantics)                    */
/* ------------------------------------------------------------------ */

function newerBuildNotice(detail: string): V4UpgradeNotice {
  return { kind: 'newer_build_detected', detail };
}

interface CheckpointTx extends TxHandle {
  retire(decoded: DecodedCheckpointV4, raw: unknown): void;
}

abstract class BaseStorageAdapterV4 implements StorageV4Service {
  onTabLockConflict: ((runId: string) => void) | null = null;
  lastResumeRejection: ResumeRejectionV4 = 'none';
  abstract readonly isDurable: boolean;
  abstract readonly durabilityWarning: string | null;
  readonly upgradeNotices: V4UpgradeNotice[] = [];
  private retiredLegacyCheckpoint: boolean;
  protected closed = false;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(
    protected readonly store: TxStore,
    notices: readonly V4UpgradeNotice[] = [],
    retiredLegacyCheckpoint = false,
  ) {
    for (const n of notices) this.pushNotice(n);
    this.retiredLegacyCheckpoint = retiredLegacyCheckpoint;
  }

  get retiredCheckpointNotice(): string | null {
    return this.retiredLegacyCheckpoint ? RETIRED_LEGACY_CHECKPOINT_NOTICE_V4 : null;
  }

  // Memory and the single-window desktop store have no competing tab.
  protected leaseTransaction<T>(_runId: string, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    return this.store.transaction('readwrite', body);
  }
  protected async claimLease(_tx: TxHandle, _runId: string, _retiringStale = false): Promise<boolean> { return true; }
  protected async verifyLease(_tx: TxHandle, _runId: string): Promise<boolean> { return true; }
  protected async hasActiveForeignLease(_tx: TxHandle, _ownerRunId: string): Promise<boolean> { return false; }
  protected releaseTabLock(_runId: string): void {}
  protected abstract dispose(): void;

  /** Serializes every public operation so `flush()` can await all queued writes. */
  protected enqueue<T>(op: () => Promise<T>): Promise<T> {
    const run = this.pending.then(op);
    this.pending = run.catch(() => undefined);
    return run;
  }

  protected pushNotice(notice: V4UpgradeNotice): void {
    if (this.upgradeNotices.some((n) => n.kind === notice.kind && n.detail === notice.detail)) return;
    this.upgradeNotices.push(notice);
  }

  /** Keep notices local to each attempt, including when IndexedDB retries a transaction. */
  private async checkpointTransaction<T>(runId: string | null, body: (tx: CheckpointTx) => Promise<T>): Promise<T> {
    const attempt = async (tx: TxHandle) => {
      let legacy = false;
      let notice: V4UpgradeNotice | null = null;
      const result = await body({
        ...tx,
        retire(decoded, raw) {
          if (decoded.kind === 'retire' && decoded.reason === 'legacy') {
            legacy = true;
            notice = {
              kind: 'retired_legacy_checkpoint',
              detail: `run_checkpoint schemaVersion ${String(decoded.schemaVersion)} retired on the v0.7 upgrade`,
            };
          } else if (decoded.kind === 'valid' ||
                     (decoded.kind === 'retire' && decoded.reason === 'stale' && isPriorSimCheckpoint(raw))) {
            notice = contentMismatchCheckpointRetireNotice();
          }
        },
      });
      return { result, legacy, notice };
    };
    const committed = runId
      ? await this.leaseTransaction(runId, attempt)
      : await this.store.transaction('readwrite', attempt);
    if (committed.legacy) this.retiredLegacyCheckpoint = true;
    if (committed.notice) this.pushNotice(committed.notice);
    return committed.result;
  }

  protected noteNewerBuild(detail: string): void {
    this.pushNotice(newerBuildNotice(detail));
  }

  /** Already-v4 stores can still have only the read-only squadron archive. */
  protected async readStoredProfile(tx: TxHandle): Promise<
    | { readonly profile: ProfileSaveV4 | null; readonly newer: false }
    | { readonly profile: null; readonly newer: true; readonly error: NewerBuildDetectedError }
  > {
    const profile = await tx.get(PROFILE_V4_KEY);
    const legacy = profile === undefined;
    const raw = legacy ? await tx.get(LEGACY_SQUADRON_SAVE_KEY) : profile;
    if (raw === undefined || (legacy && raw === null)) return { profile: null, newer: false };
    const res = extractProfileV4FromLegacy(raw);
    if (res.sourceVersion === 'future') {
      const key = legacy ? LEGACY_SQUADRON_SAVE_KEY : PROFILE_V4_KEY;
      const detail = `${key} schemaVersion ${String(res.futureSchemaVersion)}`;
      this.noteNewerBuild(detail);
      return { profile: null, newer: true, error: new NewerBuildDetectedError(detail, res.futureSchemaVersion ?? null) };
    }
    return { profile: seedLegacyZeroThreatPlanesV4(res.profile), newer: false };
  }

  async loadProfile(): Promise<ProfileSaveV4 | null> {
    return this.enqueue(() =>
      this.store.transaction('readonly', async (tx) => (await this.readStoredProfile(tx)).profile),
    );
  }

  async saveProfile(profile: ProfileSaveV4): Promise<void> {
    await this.enqueue(() =>
      this.store.transaction('readwrite', async (tx) => {
        const stored = await this.readStoredProfile(tx);
        if (stored.newer) throw stored.error;
        await tx.put(PROFILE_V4_KEY, normalizeProfileV4(profile));
      }),
    );
  }

  async commitProfileMutation(mutator: (current: ProfileSaveV4) => ProfileSaveV4 | null): Promise<ProfileMutationResult> {
    return this.enqueue(() =>
      this.store.transaction('readwrite', async (tx) => {
        const stored = await this.readStoredProfile(tx);
        const current = seedLegacyZeroThreatPlanesV4(stored.profile ?? createDefaultProfileV4());
        if (stored.newer) return { ok: false, profile: current, reason: 'newer_build' };
        const candidate = mutator(current);
        if (candidate === null) return { ok: false, profile: current };
        const persisted: ProfileSaveV4 = { ...normalizeProfileV4(candidate), updatedAtIso: nowIso() };
        await tx.put(PROFILE_V4_KEY, persisted);
        return { ok: true, profile: persisted };
      }),
    );
  }

  async peekCheckpoint(): Promise<RunCheckpointV4 | null> {
    return this.enqueue(() =>
      this.store.transaction('readonly', async (tx) => {
        const decoded = decodeCheckpointV4(await tx.get(RUN_CHECKPOINT_KEY));
        if (decoded.kind !== 'valid') return null;
        const stored = await this.readStoredProfile(tx);
        if (stored.newer || isSettled(stored.profile, decoded.checkpoint)) return null;
        return decoded.checkpoint;
      }),
    );
  }

  async loadCheckpoint(expected: CheckpointExpectationV4): Promise<RunCheckpointV4 | null> {
    return this.enqueue(async () => {
      const peek = await this.store.transaction('readonly', async (tx) => {
        const raw = await tx.get(RUN_CHECKPOINT_KEY);
        if (raw === undefined) return { action: 'none' as const };
        const decoded = decodeCheckpointV4(raw);
        if (decoded.kind === 'future') return { action: 'future' as const, decoded };
        const stored = await this.readStoredProfile(tx);
        if (stored.newer) return { action: 'none' as const };
        if (
          decoded.kind === 'valid' &&
          !isSettled(stored.profile, decoded.checkpoint) &&
          decoded.checkpoint.simSchemaVersion === expected.simSchemaVersion &&
          decoded.checkpoint.contentHash === expected.contentHash
        ) {
          return { action: 'valid' as const, checkpoint: decoded.checkpoint };
        }
        const ownerRunId = decoded.kind === 'retire' ? decoded.ownerRunId : decoded.checkpoint.ownerRunId;
        return { action: 'retire' as const, ownerRunId };
      });
      if (peek.action === 'none') return null;
      if (peek.action === 'future') {
        this.noteNewerBuild(futureCheckpointDetail(peek.decoded));
        return null;
      }
      if (peek.action === 'valid') return peek.checkpoint;

      return this.checkpointTransaction(peek.ownerRunId, async (tx) => {
        const raw = await tx.get(RUN_CHECKPOINT_KEY);
        if (raw === undefined) return null;
        const decoded = decodeCheckpointV4(raw);
        if (decoded.kind === 'future') {
          this.noteNewerBuild(futureCheckpointDetail(decoded));
          return null;
        }
        const stored = await this.readStoredProfile(tx);
        if (stored.newer) return null;
        let incompatibleValid = false;
        if (decoded.kind === 'valid') {
          if (
            !isSettled(stored.profile, decoded.checkpoint) &&
            decoded.checkpoint.simSchemaVersion === expected.simSchemaVersion &&
            decoded.checkpoint.contentHash === expected.contentHash
          ) {
            return decoded.checkpoint;
          }
          incompatibleValid = !isSettled(stored.profile, decoded.checkpoint);
        }
        // Stale, incompatible, corrupt or already settled: retire it and tombstone its owner atomically.
        const ownerRunId = decoded.kind === 'retire' ? decoded.ownerRunId : decoded.checkpoint.ownerRunId;
        // The Web Lock was requested for the owner observed by the read-only peek.
        if (ownerRunId !== peek.ownerRunId) return null;
        if (ownerRunId && !(await this.claimLease(tx, ownerRunId, true))) return null;
        if (decoded.kind === 'retire' || incompatibleValid) tx.retire(decoded, raw);
        const profile = stored.profile ?? createDefaultProfileV4();
        const next = appendSettledRunIdV4(profile.settledRunIds, ownerRunId);
        if (!sameRunIdList(next, profile.settledRunIds)) {
          await tx.put(PROFILE_V4_KEY, { ...profile, settledRunIds: next });
        }
        await tx.delete(RUN_CHECKPOINT_KEY);
        return null;
      });
    });
  }

  async commitSectorCheckpoint(req: CheckpointCommitRequestV4): Promise<CheckpointCommitResultV4> {
    const next = stampCheckpointV4(req.checkpoint);
    return this.enqueue(() =>
      this.checkpointTransaction(next.runId, (tx) => this.writeCheckpoint(tx, next, req.profile)),
    );
  }

  async saveCheckpointNow(req: CheckpointCommitRequestV4): Promise<CheckpointCommitResultV4> {
    return this.commitSectorCheckpoint(req);
  }

  private async writeCheckpoint(
    tx: CheckpointTx,
    next: RunCheckpointV4,
    callerProfile: ProfileSaveV4,
  ): Promise<CheckpointCommitResultV4> {
    const stored = await this.readStoredProfile(tx);
    const base = stored.profile ?? callerProfile;
    if (stored.newer) return { ok: false, conflict: 'newer_build', profile: base };

    const raw = await tx.get(RUN_CHECKPOINT_KEY);
    const decoded = raw === undefined ? null : decodeCheckpointV4(raw);
    if (decoded !== null && decoded.kind === 'future') {
      this.noteNewerBuild(futureCheckpointDetail(decoded));
      return { ok: false, conflict: 'newer_build', profile: base };
    }

    // Settled runs never write again.
    if (stored.profile !== null && stored.profile.settledRunIds.includes(next.runId)) {
      return { ok: false, conflict: 'already_settled', profile: stored.profile };
    }
    // A settled checkpoint is replaceable, but its owner's active lease still fences the slot.
    const live = decoded?.kind === 'valid' && !isSettled(stored.profile, decoded.checkpoint);
    const ownerRunId = decoded?.kind === 'valid' ? decoded.checkpoint.ownerRunId : decoded?.ownerRunId;
    if (live && ownerRunId !== next.runId) {
      return { ok: false, conflict: 'foreign_checkpoint_owner', ownerRunId: decoded.checkpoint.ownerRunId, profile: base };
    }
    const retiredOwnerRunId = ownerRunId && ownerRunId !== next.runId ? ownerRunId : null;
    if (retiredOwnerRunId && (await this.hasActiveForeignLease(tx, retiredOwnerRunId))) {
      return { ok: false, conflict: 'tab_lock', profile: base };
    }
    const ownsRun = live ? await this.verifyLease(tx, next.runId) : await this.claimLease(tx, next.runId);
    if (!ownsRun) return { ok: false, conflict: 'tab_lock', profile: base };
    if (decoded?.kind === 'retire') tx.retire(decoded, raw);
    // Idempotent retry of the same (or an older) boundary by the same owner.
    if (live && decoded.checkpoint.paidThroughSector >= next.paidThroughSector) {
      return { ok: true, profile: base };
    }
    const merged = stored.profile === null ? callerProfile : mergeProfilesV4(stored.profile, callerProfile);
    const normalized = normalizeProfileV4(merged);
    const persisted: ProfileSaveV4 = {
      ...normalized,
      settledRunIds: appendSettledRunIdV4(normalized.settledRunIds, retiredOwnerRunId),
      updatedAtIso: nowIso(),
    };
    await tx.put(PROFILE_V4_KEY, persisted);
    await tx.put(RUN_CHECKPOINT_KEY, next);
    return { ok: true, profile: persisted };
  }

  async commitSortieSettlement(req: SettlementCommitRequestV4): Promise<ProfileSaveV4> {
    const settled = await this.enqueue(() =>
      this.store.transaction('readwrite', async (tx) => {
        const raw = await tx.get(RUN_CHECKPOINT_KEY);
        const decoded = raw === undefined ? null : decodeCheckpointV4(raw);
        const stored = await this.readStoredProfile(tx);
        if (stored.newer) throw stored.error;
        if (stored.profile !== null && stored.profile.settledRunIds.includes(req.runId)) return stored.profile; // strict no-op
        if (!req.rewardsEnabled) {
          // Boss Practice zero-diff contract: never mutate the profile, never touch any checkpoint
          // (not even a misdirected `deleteCheckpointRunId` aimed at a live campaign run).
          return stored.profile ?? req.profile;
        }
        const matching = decoded?.kind === 'valid' && decoded.checkpoint.ownerRunId === req.runId;
        if (req.deleteCheckpointRunId !== null && req.deleteCheckpointRunId !== req.runId) {
          throw new RunLeaseConflictError(req.deleteCheckpointRunId);
        }
        if (matching && !(await this.verifyLease(tx, req.runId))) throw new RunLeaseConflictError(req.runId);
        const deleteOwn = matching && req.deleteCheckpointRunId === req.runId;
        const base = stored.profile === null ? req.profile : mergeProfilesV4(stored.profile, req.profile);
        const settledProfile = normalizeProfileV4(
          (req.practiceBuilds ?? []).reduce(
            recordPracticeBuildSnapshot, settleRunIntoProfileV4(base, req),
          ),
        );
        await tx.put(PROFILE_V4_KEY, settledProfile);
        if (deleteOwn) await tx.delete(RUN_CHECKPOINT_KEY);
        return settledProfile;
      }),
    ).catch((err: unknown) => {
      // This refusal is final, so nothing later would stop the heartbeat. Disk errors keep the lease for a retry.
      if (err instanceof NewerBuildDetectedError) this.releaseTabLock(req.runId);
      throw err;
    });
    this.releaseTabLock(req.runId);
    return settled;
  }

  async deleteCheckpoint(runId: string): Promise<void> {
    await this.enqueue(() =>
      this.store.transaction('readwrite', async (tx) => {
        const raw = await tx.get(RUN_CHECKPOINT_KEY);
        if (raw === undefined) return;
        const decoded = decodeCheckpointV4(raw);
        if (decoded.kind === 'future') return;
        const ownerRunId = decoded.kind === 'retire' ? decoded.ownerRunId : decoded.checkpoint.ownerRunId;
        if (ownerRunId !== runId) return;
        const stored = await this.readStoredProfile(tx);
        if (stored.newer) return;
        if (!(await this.verifyLease(tx, runId))) throw new RunLeaseConflictError(runId);
        const profile = stored.profile ?? createDefaultProfileV4();
        await tx.put(PROFILE_V4_KEY, {
          ...profile,
          settledRunIds: appendSettledRunIdV4(profile.settledRunIds, ownerRunId),
        });
        await tx.delete(RUN_CHECKPOINT_KEY);
      }),
    );
    this.releaseTabLock(runId);
  }

  releaseRunLock(runId: string): void {
    this.releaseTabLock(runId);
  }

  async consumeCheckpointForResume(runId: string, expected?: CheckpointExpectationV4): Promise<RunCheckpointV4 | null> {
    return this.enqueue(() => this.leaseTransaction(runId, async (tx) => {
      const decoded = decodeCheckpointV4(await tx.get(RUN_CHECKPOINT_KEY));
      const cp = decoded.kind === 'valid' ? decoded.checkpoint : null;
      const stored = await this.readStoredProfile(tx);
      if (!cp || cp.ownerRunId !== runId || stored.newer || isSettled(stored.profile, cp) ||
          (expected && (expected.simSchemaVersion !== cp.simSchemaVersion || expected.contentHash !== cp.contentHash))) {
        this.lastResumeRejection = 'missing';
        return null;
      }
      if (!(await this.claimLease(tx, runId))) {
        this.lastResumeRejection = 'tab_lock';
        return null;
      }
      this.lastResumeRejection = 'none';
      return cp;
    }));
  }

  flush(): Promise<void> {
    return this.pending.then(() => undefined);
  }

  exportProfileJson(profile: ProfileSaveV4): string {
    return exportProfileJsonV4(profile);
  }

  importProfileJson(raw: string): ProfileSaveV4 | null {
    return importProfileJsonV4(raw);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.dispose();
    this.onTabLockConflict = null;
  }
}

function isSettled(profile: ProfileSaveV4 | null, cp: RunCheckpointV4): boolean {
  return profile !== null && (profile.settledRunIds.includes(cp.ownerRunId) || profile.settledRunIds.includes(cp.runId));
}

/** The durable owner of the single checkpoint slot is always the run itself. */
function stampCheckpointV4(checkpoint: RunCheckpointV4): RunCheckpointV4 {
  return { ...checkpoint, schemaVersion: V07_RUN_CHECKPOINT_SCHEMA_VERSION, ownerRunId: checkpoint.runId };
}

/* ------------------------------------------------------------------ */
/* Durable multi-tab lease (IndexedDB only)                            */
/* ------------------------------------------------------------------ */

function newLeaseToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function requestPersistentStorage(): void {
  try {
    const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
    const pending = storage?.persist?.();
    void pending?.catch(() => undefined);
  } catch {
    // best-effort; persistence is optional
  }
}

/* ------------------------------------------------------------------ */
/* IndexedDB v4 opener & adapter                                       */
/* ------------------------------------------------------------------ */

interface OpenDatabaseV4Result {
  readonly db: IDBDatabase;
  readonly notices: readonly V4UpgradeNotice[];
  readonly retiredLegacyCheckpoint: boolean;
}

/**
 * Opens the shared database at version 4. The upgrade is validate-before-write and abort-safe:
 * `'profile_v4'` is derived purely from the legacy record, every legacy key is left untouched,
 * a non-V4 checkpoint is deleted, and any error (including a newer build's record) aborts the
 * versionchange transaction so the database stays exactly at its previous version.
 */
function openDatabaseV4(options?: StorageV4AdapterOptions): Promise<OpenDatabaseV4Result> {
  return new Promise<OpenDatabaseV4Result>((resolve, reject) => {
    const notices: V4UpgradeNotice[] = [];
    let retiredLegacyCheckpoint = false;
    let upgradeStarted = false;
    let upgradeError: unknown = null;
    const req = indexedDB.open(PROFILE_DB_NAME, PROFILE_DB_VERSION);

    req.onblocked = () => {
      options?.onBlocked?.();
    };

    req.onupgradeneeded = (ev: IDBVersionChangeEvent) => {
      const db = req.result;
      const tx = req.transaction;
      if (!db.objectStoreNames.contains(PROFILE_STORE_NAME)) {
        db.createObjectStore(PROFILE_STORE_NAME);
      }
      if (ev.oldVersion > 0 && ev.oldVersion < PROFILE_DB_VERSION && tx !== null) {
        upgradeStarted = true;
        const store = tx.objectStore(PROFILE_STORE_NAME);
        let rawLegacy: unknown = undefined;
        let rawProfile: unknown = undefined;
        let rawCp: unknown = undefined;
        let doneCount = 0;

        const abortWith = (err: unknown): void => {
          upgradeError = err;
          try {
            tx.abort();
          } catch {
            // transaction already aborted
          }
        };

        const finishUpgrade = (): void => {
          doneCount += 1;
          if (doneCount < 3) return;
          try {
            // Validate BEFORE writing: a newer build's record aborts the upgrade with nothing touched.
            const plan = planProfileUpgradeV4(rawLegacy, rawProfile, nowIso());
            if (plan.kind === 'newer_build') {
              abortWith(new NewerBuildDetectedError(plan.detail, plan.futureVersion));
              return;
            }
            if (plan.profile !== null) {
              for (const n of plan.notices) notices.push(n);
              store.put(plan.profile, PROFILE_V4_KEY);
            }
            // Legacy keys (squadron_save, *_backup_v1/v2) are deliberately NOT rewritten: read-only archives.
            if (rawCp !== undefined) {
              const decoded = decodeCheckpointV4(rawCp);
              if (decoded.kind === 'retire') {
                store.delete(RUN_CHECKPOINT_KEY);
                if (decoded.reason === 'legacy') {
                  retiredLegacyCheckpoint = true;
                  notices.push({
                    kind: 'retired_legacy_checkpoint',
                    detail: `run_checkpoint schemaVersion ${String(decoded.schemaVersion)} retired on the v0.7 upgrade`,
                  });
                } else if (decoded.reason === 'stale' && isPriorSimCheckpoint(rawCp)) {
                  notices.push(contentMismatchCheckpointRetireNotice());
                }
              }
              // 'valid' and 'future' checkpoints are left exactly as found.
            }
            options?.onUpgradeHook?.();
          } catch (err) {
            abortWith(err);
          }
        };

        const legacyReq = store.get(LEGACY_SQUADRON_SAVE_KEY);
        const profileReq = store.get(PROFILE_V4_KEY);
        const cpReq = store.get(RUN_CHECKPOINT_KEY);
        legacyReq.onsuccess = () => {
          rawLegacy = legacyReq.result;
          finishUpgrade();
        };
        profileReq.onsuccess = () => {
          rawProfile = profileReq.result;
          finishUpgrade();
        };
        cpReq.onsuccess = () => {
          rawCp = cpReq.result;
          finishUpgrade();
        };
        legacyReq.onerror = () => abortWith(legacyReq.error ?? new Error('v4 upgrade failed reading squadron_save'));
        profileReq.onerror = () => abortWith(profileReq.error ?? new Error('v4 upgrade failed reading profile_v4'));
        cpReq.onerror = () => abortWith(cpReq.error ?? new Error('v4 upgrade failed reading run_checkpoint'));
      }
    };

    req.onsuccess = () => resolve({ db: req.result, notices, retiredLegacyCheckpoint });

    req.onerror = () => {
      const err = req.error;
      if (upgradeError instanceof NewerBuildDetectedError) {
        reject(upgradeError);
      } else if (upgradeError !== null || upgradeStarted) {
        reject(new DatabaseUpgradeError(upgradeError ?? err));
      } else if (err !== null && err.name === 'VersionError') {
        // The database itself is at a version newer than this build: never downgrade it.
        reject(new NewerBuildDetectedError(`IndexedDB ${PROFILE_DB_NAME} is at a newer version`, null));
      } else {
        reject(err ?? new Error('IndexedDB v4 open failed'));
      }
    };
  });
}

interface RunLease {
  runId: string;
  token: string;
  // undefined means Web Locks are unavailable. null means another tab holds the lock.
  unlock?: (() => void) | null;
  /** The current attempt wrote this claim's record; reset on every attempt, owned only after commit. */
  written?: boolean;
  /** The current attempt retired this run's stale checkpoint without taking a lease. */
  retired?: boolean;
  priorLock?: { runId: string; unlock: RunLease['unlock'] };
}

const LEASE_PREFIX = 'fire-sharker:run-lease:';
const leaseName = (runId: string): string => `${LEASE_PREFIX}${runId}`;
// Two adapters in the same document are not a reload.
const liveTokens = new Set<string>();

function sessionToken(runId: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage.getItem(leaseName(runId));
  } catch {
    return null;
  }
}

function isSameSessionLease(current: Record<string, unknown>, runId: string): boolean {
  return typeof current.token === 'string' &&
    current.token === sessionToken(runId) && !liveTokens.has(current.token);
}

/** Removes stale `fire-sharker:run-lease:*` keys from `sessionStorage`, keeping live tokens and `keepRunId`. */
function pruneStaleSessionLeases(keepRunId?: string, removeRunId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const ss = window.sessionStorage;
    const keepKey = keepRunId !== undefined ? leaseName(keepRunId) : null;
    if (removeRunId !== undefined) {
      const targetKey = leaseName(removeRunId);
      if (targetKey !== keepKey) {
        const token = ss.getItem(targetKey);
        if (token !== null && !liveTokens.has(token)) ss.removeItem(targetKey);
      }
    }
    if (typeof ss.length !== 'number' || typeof ss.key !== 'function') return;
    const staleKeys: string[] = [];
    for (let i = 0; i < ss.length; i += 1) {
      const key = ss.key(i);
      if (key === null || !key.startsWith(LEASE_PREFIX) || key === keepKey) continue;
      const token = ss.getItem(key);
      if (token !== null && liveTokens.has(token)) continue;
      staleKeys.push(key);
    }
    for (const key of staleKeys) ss.removeItem(key);
  } catch {
    // optional
  }
}

async function tryWebLock(runId: string): Promise<RunLease['unlock']> {
  try {
    const locks = typeof window !== 'undefined' && window.navigator?.locks;
    if (!locks) return undefined;
    return await new Promise<RunLease['unlock']>((resolve) => {
      void locks.request(leaseName(runId), { mode: 'exclusive', ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null);
        return new Promise<void>((release) => resolve(release));
      }).catch(() => resolve(undefined));
    });
  } catch {
    return undefined; // Private browsing can deny access to the Web Locks API.
  }
}

export class IndexedDBStorageV4 extends BaseStorageAdapterV4 {
  static async open(options?: StorageV4AdapterOptions): Promise<IndexedDBStorageV4> {
    if (typeof indexedDB === 'undefined') throw new DOMException('IndexedDB is not available', 'InvalidStateError');
    const { db, notices, retiredLegacyCheckpoint } = await openDatabaseV4(options);
    try {
      // Private browsing can allow open() but reject the first real transaction.
      await new IndexedDbTxStore(db).transaction('readwrite', (tx) => tx.get(PROFILE_V4_KEY));
      return new IndexedDBStorageV4(db, options, notices, retiredLegacyCheckpoint);
    } catch (error) {
      db.close();
      throw error;
    }
  }

  override readonly isDurable = true;
  override readonly durabilityWarning: string | null = null;

  private lease: RunLease | null = null;
  private pendingClaim: RunLease | null = null;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private readonly onPageHide = (event: PageTransitionEvent): void => {
    if (!event.persisted) this.releaseAll(true);
  };
  private readonly onPageShow = (event: PageTransitionEvent): void => {
    if (event.persisted) this.renewLease();
  };
  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') this.renewLease();
  };

  private constructor(
    db: IDBDatabase,
    options: StorageV4AdapterOptions | undefined,
    notices: readonly V4UpgradeNotice[],
    retiredLegacyCheckpoint: boolean,
  ) {
    const attachVersionChange = (database: IDBDatabase): IDBDatabase => {
      database.onversionchange = () => {
        options?.onVersionChange?.();
        this.close();
      };
      return database;
    };
    const reopen = async (): Promise<IDBDatabase> => {
      const { db: freshDb } = await openDatabaseV4(options);
      return attachVersionChange(freshDb);
    };
    super(new IndexedDbTxStore(db, reopen), notices, retiredLegacyCheckpoint);
    attachVersionChange(db);
    requestPersistentStorage();
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.onPageHide);
      window.addEventListener('pageshow', this.onPageShow);
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  // Web Locks callbacks run in a later task. Await them BEFORE opening the IDB transaction.
  protected override async leaseTransaction<T>(runId: string, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    if (this.lease?.runId === runId) return super.leaseTransaction(runId, body);
    const claim: RunLease = { runId, token: newLeaseToken() };
    this.pendingClaim = claim;
    try {
      const unlock = await tryWebLock(runId);
      if (unlock !== undefined) claim.unlock = unlock;
      // A lock for the new run says nothing about the previous owner. Probe that
      // owner's lock separately, outside the write transaction, and recheck its ID inside.
      if (unlock) {
        const prior = await this.store.transaction('readonly', (tx) => tx.get(RUN_LEASE_KEY));
        if (isRecord(prior) && prior.webLocked === true && typeof prior.runId === 'string' &&
            prior.runId !== runId && prior.runId !== this.lease?.runId) {
          claim.priorLock = { runId: prior.runId, unlock: await tryWebLock(prior.runId) };
        }
      }
      const result = await super.leaseTransaction(runId, (tx) => {
        // IndexedDB may rerun the body after a rollback: nothing the last attempt claimed survives.
        claim.written = false;
        claim.retired = false;
        return body(tx);
      });
      // Ownership moves only now that the record, profile and checkpoint are all durable.
      if (claim.written && this.lease) this.releaseTabLock(this.lease.runId);
      if (claim.written && this.pendingClaim === claim) {
        this.lease = claim;
        liveTokens.add(claim.token);
        pruneStaleSessionLeases(runId);
        if (typeof window !== 'undefined') {
          try { window.sessionStorage.setItem(leaseName(runId), claim.token); } catch { /* optional */ }
        }
        this.heartbeat = setInterval(this.renewLease, LEASE_MS / 3);
      } else if (claim.retired) {
        pruneStaleSessionLeases(this.lease?.runId, runId);
      }
      return result;
    } finally {
      this.pendingClaim = null;
      claim.priorLock?.unlock?.();
      delete claim.priorLock;
      if (this.lease !== claim) claim.unlock?.();
    }
  }

  protected override async hasActiveForeignLease(tx: TxHandle, ownerRunId: string): Promise<boolean> {
    if (this.lease?.runId === ownerRunId) return false;
    const current = await tx.get(RUN_LEASE_KEY);
    const prior = this.pendingClaim?.priorLock;
    const unlock = prior?.runId === ownerRunId ? prior.unlock : undefined;
    if (!this.leaseBlocksClaim(current, ownerRunId, unlock)) return false;
    this.onTabLockConflict?.(ownerRunId);
    return true;
  }

  private leaseBlocksClaim(current: unknown, runId: string, unlock: RunLease['unlock']): boolean {
    // A live Web Lock takes precedence over a copied sessionStorage token.
    if (unlock === null) return true;
    if (!isRecord(current) || current.runId !== runId ||
        typeof current.expiresAt !== 'number' || current.expiresAt <= Date.now()) return false;
    if (current.webLocked === true && unlock) return false;
    return !isSameSessionLease(current, runId);
  }

  private async writeLease(tx: TxHandle, lease: RunLease): Promise<void> {
    const { runId, token } = lease;
    await tx.put(RUN_LEASE_KEY, { runId, token, webLocked: !!lease.unlock, expiresAt: Date.now() + LEASE_MS });
  }

  /** Only a new checkpoint or explicit resume can take over an abandoned lease. */
  protected override async claimLease(tx: TxHandle, runId: string, retiringStale = false): Promise<boolean> {
    if (this.lease?.runId === runId) return this.verifyLease(tx, runId);
    const current = await tx.get(RUN_LEASE_KEY);
    const claim = this.pendingClaim;
    if (!claim || claim.runId !== runId || this.closed) return false;
    if (this.leaseBlocksClaim(current, runId, claim.unlock)) {
      this.onTabLockConflict?.(runId);
      return false;
    }
    // Retirement only needs exclusive access for this transaction, never a heartbeat.
    if (retiringStale) {
      claim.retired = true;
      return true;
    }
    // Keep the previous lease until `leaseTransaction` sees the whole transaction commit.
    await this.writeLease(tx, claim);
    if (this.pendingClaim !== claim) {
      // releaseRunLock or pagehide cancelled the claim while the put was in flight.
      if (current === undefined) await tx.delete(RUN_LEASE_KEY);
      else await tx.put(RUN_LEASE_KEY, current);
      return false;
    }
    claim.written = true;
    return true;
  }

  private readonly renewLease = (): void => {
    const expectedLease = this.lease;
    if (!expectedLease) return;
    void this.store.transaction('readwrite', async (tx) => {
      if (this.lease !== expectedLease) return false;
      return this.verifyLease(tx, expectedLease.runId, expectedLease);
    }).catch(() => { /* A failed heartbeat cannot authorize a later write. */ });
  };

  protected override async verifyLease(tx: TxHandle, runId: string, expectedLease?: RunLease): Promise<boolean> {
    const current = await tx.get(RUN_LEASE_KEY);
    const lease = this.lease;
    if (expectedLease && lease !== expectedLease) return false;
    if (isRecord(current) && current.runId === runId && lease?.runId === runId && lease.token === current.token) {
      await this.writeLease(tx, lease);
      return this.lease === lease;
    }
    if (lease?.runId === runId) this.releaseTabLock(runId);
    this.onTabLockConflict?.(runId);
    return false;
  }

  protected override releaseTabLock(runId: string, unloading = false): void {
    if (this.pendingClaim?.runId === runId) this.cancelPendingClaim();
    const lease = this.lease;
    if (!lease || lease.runId !== runId) return;
    this.lease = null;
    clearInterval(this.heartbeat);
    lease.unlock?.();
    liveTokens.delete(lease.token);
    // Keep the reload token if Chromium aborts the pagehide transaction.
    if (!unloading && sessionToken(runId) === lease.token) {
      try { window.sessionStorage.removeItem(leaseName(runId)); } catch { /* optional */ }
      pruneStaleSessionLeases();
    }
    this.deleteLeaseRecord(lease.token);
  }

  /** Drops an uncommitted claim. A record its open transaction already wrote is deleted right after it. */
  private cancelPendingClaim(): void {
    const claim = this.pendingClaim;
    this.pendingClaim = null;
    if (claim?.written) this.deleteLeaseRecord(claim.token);
  }

  /** Starts synchronously before db.close(). A delayed release must never erase a successor. */
  private deleteLeaseRecord(token: string): void {
    void this.store.transaction('readwrite', async (tx) => {
      const current = await tx.get(RUN_LEASE_KEY);
      if (isRecord(current) && current.token === token) await tx.delete(RUN_LEASE_KEY);
    }).catch(() => { /* A crashed or closing tab's record expires automatically. */ });
  }

  private releaseAll(unloading: boolean): void {
    this.cancelPendingClaim();
    if (this.lease) this.releaseTabLock(this.lease.runId, unloading);
  }

  protected override dispose(): void {
    this.releaseAll(false);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.onPageHide);
      window.removeEventListener('pageshow', this.onPageShow);
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.store.close();
  }
}

/* ------------------------------------------------------------------ */
/* Memory fallback                                                     */
/* ------------------------------------------------------------------ */

export class MemoryStorageAdapterV4 extends BaseStorageAdapterV4 {
  override readonly isDurable = false;
  override readonly durabilityWarning: string | null;

  constructor(durabilityWarning: string = MEMORY_DURABILITY_WARNING_V4, notices: readonly V4UpgradeNotice[] = []) {
    super(new MemoryTxStore(), notices);
    this.durabilityWarning = durabilityWarning;
  }

  protected override dispose(): void {
    this.store.close();
  }
}

/* ------------------------------------------------------------------ */
/* Desktop file store (envelope format 4)                              */
/* ------------------------------------------------------------------ */

/** Persistence port behind `FileTxStoreV4`: the native `fs_store_read` / `fs_store_write_atomic` commands as plain async methods. */
export interface FileStoreBridgeV4 {
  /** Raw store document, or `null` when no store exists yet. Rejects when the store is unreadable. */
  readStore(): Promise<string | null>;
  /** Atomically replaces the store document; rejects without touching the primary on I/O failure. */
  writeStoreAtomic(payload: string): Promise<void>;
}

type FileRecords = Map<string, unknown>;

function tauriFileStoreBridgeV4(core: TauriCoreBridge): FileStoreBridgeV4 {
  return {
    readStore: () => core.invoke<string | null>(TauriStoreCommands.read),
    writeStoreAtomic: (payload) => core.invoke<void>(TauriStoreCommands.writeAtomic, { payload }),
  };
}

function present(v: unknown): unknown {
  return v === null ? undefined : v;
}

/** Legacy records are serialized exactly as parsed (same key order), so `JSON.stringify` reproduces them byte-for-byte. */
function serializeFileStoreV4(records: FileRecords): string {
  return JSON.stringify({
    formatVersion: FILE_STORE_FORMAT_VERSION_V4,
    profile: records.get(PROFILE_V4_KEY) ?? null,
    checkpoint: records.get(RUN_CHECKPOINT_KEY) ?? null,
    squadron: records.get(LEGACY_SQUADRON_SAVE_KEY) ?? null,
    backupV1: records.get(LEGACY_SQUADRON_BACKUP_V1_KEY) ?? null,
    backupV2: records.get(LEGACY_SQUADRON_BACKUP_V2_KEY) ?? null,
  });
}

interface DecodedFileStoreV4 {
  readonly records: FileRecords;
  readonly notices: readonly V4UpgradeNotice[];
  readonly retiredLegacyCheckpoint: boolean;
  /** The document is not a canonical v4 envelope (legacy format / raw save / migrated records) and is rewritten on load. */
  readonly needsRewrite: boolean;
}

/**
 * Decodes the on-disk document into v4 records. `null` is a fresh store. Format-2/3 envelopes,
 * raw V1–V4 saves and export envelopes are upgraded in place: the legacy `squadron` / `backupV1` /
 * `backupV2` records are kept verbatim as read-only archives, `'profile_v4'` is derived from them,
 * and a non-V4 checkpoint is retired. Validation happens BEFORE anything is written, so a newer
 * build's document (`NewerBuildDetectedError`) or a corrupt one (`FileStoreErrorV4`) leaves the file untouched.
 */
function decodeFileStoreV4(raw: string | null): DecodedFileStoreV4 {
  const records: FileRecords = new Map();
  if (raw === null) return { records, notices: [], retiredLegacyCheckpoint: false, needsRewrite: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new FileStoreErrorV4(`Save store is corrupt (unparseable JSON): ${errorDetail(err)}`, 'load');
  }
  if (!isRecord(parsed)) throw new FileStoreErrorV4('Save store is corrupt: not a JSON object', 'load');

  let profile: unknown = undefined;
  let legacy: unknown = undefined;
  let checkpoint: unknown = undefined;
  let needsRewrite = true;
  let envelopeIsV4 = false;

  /** Routes a bare save record (or an export envelope's `save`) by its schema version. */
  const routeSaveRecord = (doc: unknown): void => {
    if (!isRecord(doc)) throw new FileStoreErrorV4('Save store is corrupt: not a save record', 'load');
    const version = doc.schemaVersion;
    if (typeof version === 'number' && Number.isInteger(version) && version > PROFILE_SAVE_SCHEMA_VERSION) {
      throw new NewerBuildDetectedError(`save schemaVersion ${version}`, version);
    }
    if (version === PROFILE_SAVE_SCHEMA_VERSION) {
      profile = doc;
      return;
    }
    if (version === 1 || version === 2 || version === 3) {
      legacy = doc;
      return;
    }
    throw new FileStoreErrorV4(`Save store squadron schema version ${String(version)} is not supported`, 'load');
  };

  if (parsed.formatVersion !== undefined) {
    if (typeof parsed.formatVersion === 'number' && Number.isInteger(parsed.formatVersion) && parsed.formatVersion > FILE_STORE_FORMAT_VERSION_V4) {
      throw new NewerBuildDetectedError(`store format version ${parsed.formatVersion}`, parsed.formatVersion);
    }
    if (parsed.formatVersion !== FILE_STORE_FORMAT_VERSION_V4 && !FILE_STORE_FORMAT_VERSIONS_LEGACY.includes(parsed.formatVersion as number)) {
      throw new FileStoreErrorV4(`Save store format version ${String(parsed.formatVersion)} is not supported`, 'load');
    }
    if (!('profile' in parsed) && !('squadron' in parsed) && !('checkpoint' in parsed)) {
      throw new FileStoreErrorV4('Save store is corrupt: envelope without records', 'load');
    }
    profile = present(parsed.profile);
    legacy = present(parsed.squadron);
    checkpoint = present(parsed.checkpoint);
    const backupV1 = present(parsed.backupV1);
    const backupV2 = present(parsed.backupV2);
    if (backupV1 !== undefined) records.set(LEGACY_SQUADRON_BACKUP_V1_KEY, backupV1);
    if (backupV2 !== undefined) records.set(LEGACY_SQUADRON_BACKUP_V2_KEY, backupV2);
    envelopeIsV4 = parsed.formatVersion === FILE_STORE_FORMAT_VERSION_V4;
    needsRewrite = !envelopeIsV4;
  } else if (parsed.format === SAVE_EXPORT_FORMAT_V4) {
    routeSaveRecord(parsed.save);
  } else {
    routeSaveRecord(parsed);
  }

  // Validate/upgrade the profile BEFORE touching any checkpoint so a newer build's store aborts untouched.
  const plan = planProfileUpgradeV4(legacy, profile, nowIso());
  if (plan.kind === 'newer_build') throw new NewerBuildDetectedError(plan.detail, plan.futureVersion);
  const notices: V4UpgradeNotice[] = [...plan.notices];
  if (plan.profile !== null) records.set(PROFILE_V4_KEY, plan.profile);
  if (plan.migrated) needsRewrite = true;
  // The raw legacy record is the archive: stored verbatim, never normalized.
  if (legacy !== undefined) records.set(LEGACY_SQUADRON_SAVE_KEY, legacy);

  let retiredLegacyCheckpoint = false;
  if (checkpoint !== undefined) {
    const decoded = decodeCheckpointV4(checkpoint);
    // While upgrading (format 2/3 or a raw legacy document) every non-V4 record is retired, exactly like
    // the IndexedDB versionchange upgrade. An already-v4 envelope only retires legacy V1–V3 records here;
    // stale/corrupt V4 records are left for `loadCheckpoint`, which tombstones their owner.
    const retireAtOpen = decoded.kind === 'retire' && (!envelopeIsV4 || decoded.reason === 'legacy');
    if (retireAtOpen) {
      needsRewrite = true;
      if (decoded.reason === 'legacy') {
        retiredLegacyCheckpoint = true;
        notices.push({
          kind: 'retired_legacy_checkpoint',
          detail: `run_checkpoint schemaVersion ${String(decoded.schemaVersion)} retired on the v0.7 upgrade`,
        });
      } else if (decoded.reason === 'stale' && isPriorSimCheckpoint(checkpoint)) {
        notices.push(contentMismatchCheckpointRetireNotice());
      }
    } else {
      // 'valid', 'future' and not-yet-inspected V4 records are kept exactly as found.
      records.set(RUN_CHECKPOINT_KEY, checkpoint);
    }
  }

  return { records, notices, retiredLegacyCheckpoint, needsRewrite };
}

/**
 * `TxStore` over one JSON document. Transactions are serialized through a promise queue and run
 * against a cloned candidate; the candidate is published only after `writeStoreAtomic` acknowledges,
 * so a rejected write (or a throwing callback) leaves both the in-memory state and the stored
 * document at the last commit.
 */
class FileTxStoreV4 implements TxStore {
  private tail: Promise<unknown> = Promise.resolve();
  private records: FileRecords | null = null;
  private committedJson: string | null = null;
  private retiredLegacyCheckpoint = false;
  private readonly notices: V4UpgradeNotice[] = [];
  private closed = false;

  constructor(
    private readonly bridge: FileStoreBridgeV4,
    private readonly onUpgradeHook?: () => void,
  ) {}

  /** Loads (and upgrades) the document before any transaction; rejects without publishing on failure. */
  open(): Promise<{ readonly notices: readonly V4UpgradeNotice[]; readonly retiredLegacyCheckpoint: boolean }> {
    const run = this.tail.then(async () => {
      if (this.closed) throw new Error('Storage adapter is closed');
      await this.ensureLoaded();
      return { notices: [...this.notices], retiredLegacyCheckpoint: this.retiredLegacyCheckpoint };
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  transaction<T>(mode: TxMode, body: (tx: TxHandle) => Promise<T>): Promise<T> {
    const run = this.tail.then(async () => {
      if (this.closed) throw new Error('Storage adapter is closed');
      const committed = await this.ensureLoaded();
      const candidate: FileRecords = structuredClone(committed);
      const handle: TxHandle = {
        get: async (key) => {
          const v = candidate.get(key);
          return v === undefined ? undefined : structuredClone(v);
        },
        put: async (key, val) => {
          candidate.set(key, structuredClone(val));
        },
        delete: async (key) => {
          candidate.delete(key);
        },
      };
      const value = await body(handle);
      if (mode === 'readwrite') {
        const json = serializeFileStoreV4(candidate);
        // An unchanged candidate (e.g. a refused mutation) needs no disk round-trip.
        if (json !== this.committedJson) {
          try {
            await this.bridge.writeStoreAtomic(json);
          } catch (err) {
            throw new FileStoreErrorV4(`Save store write failed: ${errorDetail(err)}`, 'write');
          }
          this.committedJson = json;
        }
        this.records = candidate;
      }
      return value;
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  close(): void {
    this.closed = true;
  }

  /** Must run inside the queue: nothing is published until the native side acknowledged. */
  private async ensureLoaded(): Promise<FileRecords> {
    if (this.records !== null) return this.records;
    let raw: string | null;
    try {
      raw = await this.bridge.readStore();
    } catch (err) {
      throw new FileStoreErrorV4(`Save store could not be read: ${errorDetail(err)}`, 'load');
    }
    const decoded = decodeFileStoreV4(raw);
    const records = decoded.records;
    const json = serializeFileStoreV4(records);
    if (decoded.needsRewrite) {
      try {
        this.onUpgradeHook?.();
        await this.bridge.writeStoreAtomic(json);
      } catch (err) {
        if (err instanceof NewerBuildDetectedError) throw err;
        throw new FileStoreErrorV4(`Save store upgrade failed: ${errorDetail(err)}`, 'upgrade');
      }
    }
    this.records = records;
    this.committedJson = json;
    this.retiredLegacyCheckpoint = decoded.retiredLegacyCheckpoint;
    for (const n of decoded.notices) this.notices.push(n);
    return records;
  }
}

export class TauriFileStorageV4 extends BaseStorageAdapterV4 {
  /** Loads (and if needed upgrades) the store document; rejects with `FileStoreErrorV4` on a corrupt store or `NewerBuildDetectedError` on a newer one. */
  static async open(bridge: TauriCoreBridge, options?: StorageV4AdapterOptions): Promise<TauriFileStorageV4> {
    const store = new FileTxStoreV4(tauriFileStoreBridgeV4(bridge), options?.onUpgradeHook);
    const opened = await store.open();
    return new TauriFileStorageV4(store, opened.notices, opened.retiredLegacyCheckpoint);
  }

  override readonly isDurable = true;
  override readonly durabilityWarning: string | null = null;

  private constructor(store: FileTxStoreV4, notices: readonly V4UpgradeNotice[], retiredLegacyCheckpoint: boolean) {
    super(store, notices, retiredLegacyCheckpoint);
  }

  protected override dispose(): void {
    this.store.close();
  }
}

export function createTauriFileStorageAdapterV4(bridge: TauriCoreBridge, opts?: StorageV4AdapterOptions): Promise<TauriFileStorageV4> {
  return TauriFileStorageV4.open(bridge, opts);
}

/* ------------------------------------------------------------------ */
/* Factory                                                             */
/* ------------------------------------------------------------------ */

/**
 * Desktop (`opts.tauriBridge` or a detected `__TAURI__` runtime) opens the transactional file
 * store; the Web opens IndexedDB. Both fall back transparently to memory when the store is
 * unavailable, leaving an unreadable, failed-to-upgrade or newer-build store untouched — each
 * with a distinct `durabilityWarning` (corrupt / upgrade failure / newer build / private browsing).
 */
export async function createStorageAdapterV4(options?: StorageV4AdapterOptions): Promise<StorageV4Service> {
  const bridge: TauriCoreBridge | null =
    options?.tauriBridge === undefined ? (getTauriBridge()?.core ?? null) : options.tauriBridge;
  if (bridge !== null) {
    try {
      return await TauriFileStorageV4.open(bridge, options);
    } catch (err) {
      return memoryFallbackV4(err, FILE_STORE_UPGRADE_FALLBACK_WARNING_V4, FILE_STORE_CORRUPT_WARNING_V4);
    }
  }
  try {
    return await IndexedDBStorageV4.open(options);
  } catch (err) {
    return memoryFallbackV4(err, UPGRADE_FALLBACK_WARNING_V4, MEMORY_DURABILITY_WARNING_V4);
  }
}

function memoryFallbackV4(err: unknown, upgradeWarning: string, unavailableWarning: string): MemoryStorageAdapterV4 {
  if (err instanceof NewerBuildDetectedError) {
    return new MemoryStorageAdapterV4(newerBuildWarningV4(err.detail), [newerBuildNotice(err.detail)]);
  }
  if (err instanceof FileStoreErrorV4) {
    return new MemoryStorageAdapterV4(err.reason === 'upgrade' ? upgradeWarning : FILE_STORE_CORRUPT_WARNING_V4);
  }
  if (err instanceof DatabaseUpgradeError) {
    return new MemoryStorageAdapterV4(upgradeWarning);
  }
  return new MemoryStorageAdapterV4(unavailableWarning);
}
