// Fire Sharker v0.7 — Playwright / E2E debug bridge (`window.__FIRE_SHARKER__`).
//
// The controller hands a narrow `DebugHost` to `mountDebugBridge`; this module never imports
// `gameController` values, so the bridge (and its isolated legacy-patch shim) can be removed or
// replaced without touching the controller. `legacyPatchToV4` + the deprecated
// `window.__fireSharkerDebug` alias exist only until Wave 5C migrates the last V1–V3 E2E fixture.
import type { HudSnapshot, LatencyProbeSnapshot, StartSortieOptions } from '@app/hudStore';
import type { DisplayScaleMode, GraphicsQuality, RenderDiagnostics } from '@content/display';
import type { ProfileSaveV4, UserSettingsSave } from '@content/saveTypes';
import type { BossId, CampaignSectorId, WeaponId, WeaponLevel } from '@content/types';
import type { DraftAction, V07RunMode } from '@content/v07SimTypes';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import type { WorldState } from '@sim/state/world';

/** Direct combat launch for E2E / visual tests (skips the Flight Deck). */
export interface DirectCombatOptions {
  readonly mode?: V07RunMode;
  /** P1 plane (= weapon). */
  readonly weapon?: WeaponId;
  /** P2 plane in co-op (defaults to the profile's last P2 pick). */
  readonly p2Weapon?: WeaponId | null;
  readonly startWeaponLevel?: WeaponLevel;
  readonly seed?: number;
  readonly sectorId?: CampaignSectorId;
  readonly maxSectorIndex?: number;
  readonly graphicsQuality?: GraphicsQuality;
  readonly segmentIndex?: number;
  readonly arcadePure?: boolean;
  readonly threatRank?: number;
}

export interface DebugRenderDiagnostics extends RenderDiagnostics {
  readonly atlasVramBytes: number;
  readonly totalVramBytes: number;
  readonly activeSectorId: string;
  readonly airBossVisibleSprites: number;
}

export interface ReplayVerifyReport {
  readonly ok: boolean;
  readonly mismatchTick: number;
  readonly expectedHash: number;
  readonly actualHash: number;
  readonly finalStateHash: number;
  readonly tick: number;
  readonly reason?: string;
}

export interface DebugCoverageStats {
  readonly coveredPx: number;
  readonly coverageRatio: number;
}

export interface SetProfileOptions {
  /** Seeds a fresh solo Campaign `RunCheckpointV4` at this sector (Flight Deck Resume tests). */
  readonly seedCheckpointSectorId?: CampaignSectorId;
}

/** Narrow privileged surface the controller exposes to the bridge. */
export interface DebugHost {
  getHud(): HudSnapshot;
  getWorld(): WorldState | null;
  startSortie(opts?: StartSortieOptions): void;
  selectWeapon(pilot: 0 | 1, weaponId: WeaponId): void;
  submitDraftCommand(pilot: 0 | 1, action: DraftAction): void;
  startDirectCombat(opts?: DirectCombatOptions): void;
  setProfileV4(patch: Partial<ProfileSaveV4>, opts?: SetProfileOptions): Promise<void>;
  getProfileV4(): ProfileSaveV4;
  getPersistedProfile(): Promise<ProfileSaveV4 | null>;
  exportProfileJson(): string;
  importProfileJson(raw: string): ProfileSaveV4 | null;
  runReplayJson(json: string): ReplayVerifyReport;
  exportReplayJson(): string | null;
  forceSettleSector1ForTest(opts?: { readonly fullDismantle?: boolean }): Promise<void>;
  dispatchTestKey(code: string, down: boolean): void;
  getLatencyStats(): LatencyProbeSnapshot;
  getCoverageStats(): DebugCoverageStats;
  getRenderDiagnostics(): DebugRenderDiagnostics;
}

/** v0.7 debug API mounted on `window.__FIRE_SHARKER__`. */
export interface FireSharkerDebugApi {
  getHud(): HudSnapshot;
  /** Alias of `getHud`. */
  getSnapshot(): HudSnapshot;
  getWorld(): WorldState | null;
  /** Alias of `getWorld`. */
  getWorldState(): WorldState | null;
  startSortie(opts?: StartSortieOptions): void;
  startDirectCombat(opts?: DirectCombatOptions): void;
  selectWeapon(pilot: 0 | 1, weaponId: WeaponId): void;
  /** Routes a Refit Bay `DraftAction` through `submitDraftCommand` (replay-recorded). */
  dispatchDraftAction(pilot: 0 | 1, action: DraftAction): void;
  setProfileV4(patch: Partial<ProfileSaveV4>, opts?: SetProfileOptions): Promise<void>;
  getProfileV4(): ProfileSaveV4;
  getPersistedProfile(): Promise<ProfileSaveV4 | null>;
  exportProfileJson(): string;
  importProfileJson(raw: string): ProfileSaveV4 | null;
  runReplayJson(json: string): ReplayVerifyReport;
  exportReplayJson(): string | null;
  forceSettleSector1ForTest(opts?: { readonly fullDismantle?: boolean }): Promise<void>;
  dispatchTestKey(code: string, down: boolean): void;
  getLatencyStats(): LatencyProbeSnapshot;
  getCoverageStats(): DebugCoverageStats;
  getRenderDiagnostics(): DebugRenderDiagnostics;
}

/**
 * @deprecated V1–V3 E2E compatibility surface (`window.__fireSharkerDebug`). Wave 5C deletes it
 * together with `legacyPatchToV4`.
 */
export interface FireSharkerLegacyDebugApi extends FireSharkerDebugApi {
  seedSaveForTest(patch: unknown, opts?: SetProfileOptions): Promise<void>;
  getPersistedSaveForTest(): Promise<ProfileSaveV4 | null>;
  exportSaveJsonForTest(): string;
  importSaveJsonForTest(raw: string): ProfileSaveV4 | null;
}

declare global {
  interface Window {
    __FIRE_SHARKER__?: FireSharkerDebugApi;
    /** @deprecated Use `__FIRE_SHARKER__`. */
    __fireSharkerDebug?: FireSharkerLegacyDebugApi;
  }
}

/* ------------------------------------------------------------------ */
/* Legacy V1–V3 save-patch shim (isolated; Wave 5C deletes it)         */
/* ------------------------------------------------------------------ */

/** v0.4 `'wpn_rail'` became `'wpn_flamer'` (mirrors the legacy storage migration). */
const LEGACY_WEAPON_ALIASES: Readonly<Record<string, WeaponId>> = {
  wpn_rail: 'wpn_flamer',
};

const CORE_BOSS_IDS: readonly BossId[] = [
  'boss_s1_colossus',
  'boss_s2_dreadnought',
  'boss_s3_rail_fortress',
  'boss_s4_twin_leviathan',
  'boss_s5_cryo_carrier',
  'boss_s6_otakebi',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asWeaponId(value: unknown): WeaponId | null {
  if (typeof value !== 'string') return null;
  if ((WEAPON_PLANE_ORDER as readonly string[]).includes(value)) return value as WeaponId;
  return LEGACY_WEAPON_ALIASES[value] ?? null;
}

function asBossIds(value: unknown): BossId[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is BossId => typeof v === 'string' && v.startsWith('boss_'));
}

function union(...lists: readonly (readonly BossId[])[]): BossId[] {
  const out: BossId[] = [];
  for (const list of lists) for (const id of list) if (!out.includes(id)) out.push(id);
  return out;
}

/**
 * Maps a legacy `SquadronSaveV1–V3`-shaped test patch onto the v0.7 profile fields it still
 * means something for. Meta-currency (Salvage, Mirror, Liveries, Contracts, Airframes…) is
 * dropped. `unlockedActCiphers` / `threatRankUnlocked` / `unlockedBossPractice` become the boss
 * clears/reaches the v0.7 derivations read.
 */
export function legacyPatchToV4(patch: unknown, base: ProfileSaveV4): Partial<ProfileSaveV4> {
  if (!isRecord(patch)) return {};
  const out: { -readonly [K in keyof ProfileSaveV4]?: ProfileSaveV4[K] } = {};
  let cleared = 'clearedBossIds' in patch ? asBossIds(patch.clearedBossIds) : [...base.clearedBossIds];
  let reached = 'reachedBossIds' in patch ? asBossIds(patch.reachedBossIds) : [...base.reachedBossIds];
  const ciphers = typeof patch.unlockedActCiphers === 'number' ? patch.unlockedActCiphers : 0;
  if (ciphers >= 1) cleared = union(cleared, ['boss_s1_colossus', 'boss_s2_dreadnought']);
  if (ciphers >= 2) cleared = union(cleared, CORE_BOSS_IDS.slice(0, 4));
  if (patch.threatRankUnlocked === true) cleared = union(cleared, CORE_BOSS_IDS);
  reached = union(reached, asBossIds(patch.unlockedBossPractice), cleared);
  if (
    'clearedBossIds' in patch ||
    'reachedBossIds' in patch ||
    'unlockedBossPractice' in patch ||
    ciphers > 0 ||
    patch.threatRankUnlocked === true
  ) {
    out.clearedBossIds = cleared;
    out.reachedBossIds = reached;
  }
  const p1 = isRecord(patch.p1Loadout) ? asWeaponId(patch.p1Loadout.primaryWeaponId) : null;
  const p2 = isRecord(patch.p2Loadout) ? asWeaponId(patch.p2Loadout.primaryWeaponId) : null;
  if (p1 !== null) out.lastP1Weapon = p1;
  if (p2 !== null) out.lastP2Weapon = p2;
  if (typeof patch.coopModeEnabled === 'boolean') out.coopModeEnabled = patch.coopModeEnabled;
  if (typeof patch.maxThreatCleared === 'number') {
    const plane = p1 ?? base.lastP1Weapon;
    out.maxThreatClearedByPlane = {
      ...base.maxThreatClearedByPlane,
      [plane]: Math.max(0, Math.min(5, Math.trunc(patch.maxThreatCleared))),
    };
  }
  if (isRecord(patch.bestSectorTicks)) {
    out.bestSectorTicks = patch.bestSectorTicks as ProfileSaveV4['bestSectorTicks'];
  }
  if (patch.bestCampaignTicks === null || typeof patch.bestCampaignTicks === 'number') {
    out.bestCampaignTicks = patch.bestCampaignTicks;
  }
  if (Array.isArray(patch.settledRunIds)) {
    out.settledRunIds = patch.settledRunIds.filter((v): v is string => typeof v === 'string');
  }
  if (isRecord(patch.settings)) {
    out.settings = { ...base.settings, ...(patch.settings as Partial<UserSettingsSave>) };
  }
  if (typeof patch.updatedAtIso === 'string') out.updatedAtIso = patch.updatedAtIso;
  return out;
}

/** Narrowed legacy `startDirectCombat` options (drops airframe / livery / Mirror / evolution keys). */
function directCombatFromLegacy(opts: unknown): DirectCombatOptions | undefined {
  if (!isRecord(opts)) return undefined;
  const weapon = asWeaponId(opts.weapon);
  const p2Weapon = opts.p2Weapon === null ? null : asWeaponId(opts.p2Weapon);
  const out: { -readonly [K in keyof DirectCombatOptions]?: DirectCombatOptions[K] } = {};
  if (opts.mode === 'solo' || opts.mode === 'coop') out.mode = opts.mode;
  if (weapon !== null) out.weapon = weapon;
  if (p2Weapon !== null || opts.p2Weapon === null) out.p2Weapon = p2Weapon;
  if (typeof opts.startWeaponLevel === 'number') out.startWeaponLevel = opts.startWeaponLevel as WeaponLevel;
  if (typeof opts.seed === 'number') out.seed = opts.seed;
  if (typeof opts.sectorId === 'string') out.sectorId = opts.sectorId as CampaignSectorId;
  if (typeof opts.maxSectorIndex === 'number') out.maxSectorIndex = opts.maxSectorIndex;
  if (typeof opts.graphicsQuality === 'string') out.graphicsQuality = opts.graphicsQuality as GraphicsQuality;
  if (typeof opts.segmentIndex === 'number') out.segmentIndex = opts.segmentIndex;
  if (typeof opts.arcadePure === 'boolean') out.arcadePure = opts.arcadePure;
  if (typeof opts.threatRank === 'number') out.threatRank = opts.threatRank;
  return out;
}

/** Default diagnostics when no renderer is mounted. */
export function emptyRenderDiagnostics(
  fps: number,
  graphicsQuality: GraphicsQuality,
  displayScaleMode: DisplayScaleMode,
  activeSectorId: string,
): DebugRenderDiagnostics {
  return {
    canvasW: 0,
    canvasH: 0,
    requestedQuality: graphicsQuality,
    effectiveQuality: graphicsQuality === 'auto' ? 'high' : graphicsQuality,
    displayScaleMode,
    isSoftwareWebGL: false,
    shaderFallback: false,
    activeLights: 0,
    presentPassActive: false,
    fps,
    atlasVramBytes: 0,
    totalVramBytes: 0,
    activeSectorId,
    airBossVisibleSprites: 0,
  };
}

/** Mounts `window.__FIRE_SHARKER__` (+ the deprecated alias). Returns the unmount disposer. */
export function mountDebugBridge(host: DebugHost, target: Window = window): () => void {
  const api: FireSharkerDebugApi = {
    getHud: () => host.getHud(),
    getSnapshot: () => host.getHud(),
    getWorld: () => host.getWorld(),
    getWorldState: () => host.getWorld(),
    startSortie: (opts) => host.startSortie(opts),
    startDirectCombat: (opts) => host.startDirectCombat(directCombatFromLegacy(opts)),
    selectWeapon: (pilot, weaponId) => host.selectWeapon(pilot, weaponId),
    dispatchDraftAction: (pilot, action) => host.submitDraftCommand(pilot, action),
    setProfileV4: (patch, opts) => host.setProfileV4(patch, opts),
    getProfileV4: () => host.getProfileV4(),
    getPersistedProfile: () => host.getPersistedProfile(),
    exportProfileJson: () => host.exportProfileJson(),
    importProfileJson: (raw) => host.importProfileJson(raw),
    runReplayJson: (json) => host.runReplayJson(json),
    exportReplayJson: () => host.exportReplayJson(),
    forceSettleSector1ForTest: (opts) => host.forceSettleSector1ForTest(opts),
    dispatchTestKey: (code, down) => host.dispatchTestKey(code, down),
    getLatencyStats: () => host.getLatencyStats(),
    getCoverageStats: () => host.getCoverageStats(),
    getRenderDiagnostics: () => host.getRenderDiagnostics(),
  };
  const legacy: FireSharkerLegacyDebugApi = {
    ...api,
    seedSaveForTest: (patch, opts) => host.setProfileV4(legacyPatchToV4(patch, host.getProfileV4()), opts),
    getPersistedSaveForTest: () => host.getPersistedProfile(),
    exportSaveJsonForTest: () => host.exportProfileJson(),
    importSaveJsonForTest: (raw) => host.importProfileJson(raw),
  };
  target.__FIRE_SHARKER__ = api;
  target.__fireSharkerDebug = legacy;
  return () => {
    if (target.__FIRE_SHARKER__ === api) delete target.__FIRE_SHARKER__;
    if (target.__fireSharkerDebug === legacy) delete target.__fireSharkerDebug;
  };
}
