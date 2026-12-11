// Fire Sharker v0.7 — Playwright / E2E debug bridge (`window.__FIRE_SHARKER__`).
//
// The controller hands a narrow `DebugHost` to `mountDebugBridge`; this module never imports
// `gameController` values, so the bridge can be removed or replaced without touching the
// controller. Profiles are seeded only through the v0.7 `setProfileV4` surface.
import type { HudSnapshot, LatencyProbeSnapshot, StartSortieOptions } from '@app/hudStore';
import type { DisplayScaleMode, GraphicsQuality, RenderDiagnostics } from '@content/display';
import type { ProfileSaveV4 } from '@content/saveTypes';
import type { CampaignSectorId, WeaponId, WeaponLevel } from '@content/types';
import type { DraftAction, V07RunMode } from '@content/v07SimTypes';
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
  readonly crtActive?: boolean;
  readonly v8ArtEnabled?: boolean;
  readonly stageTileTerrainActive?: boolean;
  readonly v8LoadedPacks?: readonly string[];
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

export interface DebugLegacyLookupRecord {
  readonly count: number;
  readonly layer: string;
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
  setTerrainOnlyForCapture(enabled: boolean): void;
  setLegacyLookupTracking(enabled: boolean): void;
  getLegacyLookups(): Record<string, DebugLegacyLookupRecord>;
  resetLegacyLookups(): void;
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
  setTerrainOnlyForCapture(enabled: boolean): void;
  setLegacyLookupTracking(enabled: boolean): void;
  getLegacyLookups(): Record<string, DebugLegacyLookupRecord>;
  resetLegacyLookups(): void;
}

declare global {
  interface Window {
    __FIRE_SHARKER__?: FireSharkerDebugApi;
  }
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

/** Mounts `window.__FIRE_SHARKER__`. Returns the unmount disposer. */
export function mountDebugBridge(host: DebugHost, target: Window = window): () => void {
  const api: FireSharkerDebugApi = {
    getHud: () => host.getHud(),
    getSnapshot: () => host.getHud(),
    getWorld: () => host.getWorld(),
    getWorldState: () => host.getWorld(),
    startSortie: (opts) => host.startSortie(opts),
    startDirectCombat: (opts) => host.startDirectCombat(opts),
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
    setTerrainOnlyForCapture: (enabled) => host.setTerrainOnlyForCapture(enabled),
    setLegacyLookupTracking: (enabled) => host.setLegacyLookupTracking(enabled),
    getLegacyLookups: () => host.getLegacyLookups(),
    resetLegacyLookups: () => host.resetLegacyLookups(),
  };
  target.__FIRE_SHARKER__ = api;
  return () => {
    if (target.__FIRE_SHARKER__ === api) delete target.__FIRE_SHARKER__;
  };
}
