// Fire Sharker — Storage V4 pure codec: profile / settings / checkpoint schema, validation, legacy
// V1–V3 extraction, merge / settlement and JSON export / import.
//
// No DOM, IndexedDB or Tauri access, and no import from `../storageV4` or `./v4TauriFile`: the
// dependency order is `v4Codec` -> `v4TauriFile` -> `storageV4`. Callers import the `storageV4` barrel.
//
// This module imports NOTHING from the retired meta modules (`airframes`, `mirror`, `liveries`,
// `contracts`, `modules`, `retrofits`, `mastery`, `boons`, the V1–V3 `saveTypes`): the minimal
// structural legacy shapes it reads are embedded below.
import { ALL_BOSS_ORDER, ALL_SECTOR_IDS, CAMPAIGN_FINAL_BOSS_BY_MODE, WEAPON_IDS } from '@content/campaignIds';
import { DOCTRINE_KIT_ORDER } from '@content/doctrineKits';
import type { DoctrineKitId } from '@content/doctrineKits';
import {
  MAX_HIGH_SCORES_V4,
  MAX_SETTLED_RUN_IDS_V4,
  MAX_THREAT_RANK_V4,
  PROFILE_SAVE_SCHEMA_VERSION,
  PROFILE_WRITER_BUILD,
} from '@content/saveTypes';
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
} from '@content/saveTypes';
import { MAX_ACTIVE_MODULES, MAX_SYSTEM_MODULES, SYSTEM_MODULE_ORDER, isActiveModule } from '@content/systemModules';
import type { SystemModuleId } from '@content/systemModules';
import type { BossId, CampaignSectorId, WeaponId, WeaponLevel } from '@content/types';
import {
  DRAFT_ACTION_CODE,
  V07_RUN_CHECKPOINT_SCHEMA_VERSION,
  V07_SIM_SCHEMA_VERSION,
} from '@content/v07SimTypes';
import type {
  DraftCommand,
  LaunchRunSpecV4,
  PracticeBuildSnapshot,
  RunCheckpointV4 as SimCheckpointV4,
  V07CampaignMode,
  V07RunMode,
} from '@content/v07SimTypes';
import { UPGRADE_MASK_ALL } from '@content/weaponUpgrades';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { DEFAULT_STICK_DEADZONE, MAX_STICK_DEADZONE } from '../inputPoller';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

export const PROFILE_V4_KEY = 'profile_v4';
/** Raw payload of the last `'profile_v4'` that could not be read, kept when the live record is reset. */
export const PROFILE_V4_CORRUPT_KEY = 'profile_v4_corrupt';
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
export const WRITER_BUILD_V4: typeof PROFILE_WRITER_BUILD = PROFILE_WRITER_BUILD;
export const SAVE_EXPORT_FORMAT_V4 = 'fire_sharker_save';
const MAX_SAFE_INT = Number.MAX_SAFE_INTEGER;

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
/* ID tables                                                           */
/* ------------------------------------------------------------------ */

const BOSS_ID_SET_V4: ReadonlySet<string> = new Set(ALL_BOSS_ORDER);
const CAMPAIGN_SECTOR_ID_SET_V4: ReadonlySet<string> = new Set(ALL_SECTOR_IDS);
const SYSTEM_MODULE_ID_SET_V4: ReadonlySet<string> = new Set<string>(SYSTEM_MODULE_ORDER);
const DOCTRINE_KIT_ID_SET_V4: ReadonlySet<string> = new Set<string>(DOCTRINE_KIT_ORDER);

/** `'wpn_rail'` was renamed `'wpn_flamer'` in v0.5; older builds still persist the legacy id. */
const LEGACY_WEAPON_ALIASES_V4: Readonly<Record<string, WeaponId>> = { wpn_rail: 'wpn_flamer' };

/* ------------------------------------------------------------------ */
/* Validation helpers                                                  */
/* ------------------------------------------------------------------ */

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A `RunCheckpointV4` stamped by a prior live-v0.7+ sim schema (`6 .. V07_SIM_SCHEMA_VERSION - 1`). */
export function isPriorSimCheckpoint(raw: unknown): raw is Record<string, unknown> {
  return (
    isRecord(raw) &&
    raw.schemaVersion === V07_RUN_CHECKPOINT_SCHEMA_VERSION &&
    isIntIn(raw.simSchemaVersion, 6, V07_SIM_SCHEMA_VERSION - 1)
  );
}

/** Plain-language notice shown when an incompatible mid-run checkpoint (v6–v9 or content hash mismatch) is retired. */
export function contentMismatchCheckpointRetireNotice(): V4UpgradeNotice {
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

export function nowIso(): string {
  return new Date().toISOString();
}

export function errorDetail(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function uniqueStrings(items: readonly unknown[]): string[] {
  return Array.from(new Set(items.filter((x): x is string => typeof x === 'string')));
}

/** Maps a persisted (possibly pre-v0.5) weapon id onto the live `WeaponId` union, or `null`. */
export function migrateWeaponIdV4(raw: unknown): WeaponId | null {
  if (typeof raw !== 'string') return null;
  if (Object.hasOwn(LEGACY_WEAPON_ALIASES_V4, raw)) return LEGACY_WEAPON_ALIASES_V4[raw]!;
  return (WEAPON_IDS as readonly string[]).includes(raw) ? (raw as WeaponId) : null;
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
  return ALL_BOSS_ORDER.filter((id) => present.has(id));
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

export function appendSettledRunIdV4(ids: readonly string[], runId: string | null): string[] {
  if (runId === null || runId.length === 0 || ids.includes(runId)) return [...ids];
  return [...ids, runId].slice(-MAX_SETTLED_RUN_IDS_V4);
}

/** Content equality: at the 64-entry cap, append-and-truncate keeps the length, so only a member check proves a change. */
export function sameRunIdList(a: readonly string[], b: readonly string[]): boolean {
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
    stickDeadzone: DEFAULT_STICK_DEADZONE,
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

function unitInterval(raw: unknown, fallback: number, issue: (detail: string) => void, field: string, max = 1): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    issue(`settings.${field} is not a number`);
    return fallback;
  }
  return Math.min(max, Math.max(0, raw));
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
    stickDeadzone: unitInterval(s.stickDeadzone, defaults.stickDeadzone, issue, 'stickDeadzone', MAX_STICK_DEADZONE),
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
      /** Unreadable `'profile_v4'` payload the caller must archive under `PROFILE_V4_CORRUPT_KEY` with the reset. */
      readonly corruptProfile?: unknown;
    }
  | { readonly kind: 'newer_build'; readonly detail: string; readonly futureVersion: number | null };

/**
 * Validate-before-write plan shared by the IndexedDB `onupgradeneeded` and the Tauri codec:
 * an existing `'profile_v4'` wins, otherwise the legacy `squadron_save` is extracted. A newer
 * build's record is reported (never written over) so the caller can abort before touching anything.
 */
export function planProfileUpgradeV4(rawLegacy: unknown, rawProfile: unknown, atIso: string): ProfileUpgradePlanV4 {
  if (rawProfile !== undefined) {
    const existing = extractProfileV4FromLegacy(rawProfile, atIso);
    if (existing.sourceVersion === 'future') {
      return { kind: 'newer_build', detail: `profile schemaVersion ${String(existing.futureSchemaVersion)}`, futureVersion: existing.futureSchemaVersion ?? null };
    }
    const notice = migrationNoticeV4(existing);
    const corrupt = existing.sourceVersion === 'corrupt';
    return {
      kind: 'ok', profile: existing.profile, notices: notice === null ? [] : [notice], migrated: corrupt,
      ...(corrupt ? { corruptProfile: rawProfile } : {}),
    };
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
  if (settlement.clearedBossIds.includes(CAMPAIGN_FINAL_BOSS_BY_MODE[settlement.campaignMode])) {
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

export function futureCheckpointDetail(decoded: Extract<DecodedCheckpointV4, { kind: 'future' }>): string {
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
