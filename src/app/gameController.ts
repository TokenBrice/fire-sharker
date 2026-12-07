// Fire Sharker v0.1 — integration root: owns the platform services (loop, input,
// storage, audio, renderer), drives the deterministic sim once per fixed step and
// pushes immutable HUD snapshots into `HudStore` for React.
import type {
  BossCoreHudEntry,
  BossHudSnapshot,
  BossPartHudEntry,
  CoopInputBannerState,
  DebriefSummarySnapshot,
  GameActions,
  HangarDeepLink,
  HudSnapshot,
  LatencyProbeSnapshot,
  PilotHudSnapshot,
  PowerBudgetReadout,
  SortieSelection,
} from '@app/hudStore';
import {
  DEFAULT_SORTIE_SELECTION,
  HudStore,
  buildMirrorHudNodes,
  computeGaugePercent,
  computeSortieMultiplierBps,
  createEmptyDraftOfferHud,
  createEmptyPilotBuildHud,
  createEmptyPilotHud,
} from '@app/hudStore';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { MASTERY_TREES } from '@content/mastery';
import { getThreatRankDef } from '@content/threatRanks';
import {
  DEFAULT_RUN_RULES,
  type AirframeId,
  type BlueprintId,
  type BossId,
  type BossPartId,
  type ContractId,
  type EvolutionId,
  type LiveryId,
  type MirrorNodeId,
  type ModuleId,
  type ModuleSlot,
  type ModuleTier,
  type ResolvedPilotLoadout,
  type RetrofitId,
  type RunRules,
  type SectorId,
  type UiCueType,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import {
  applyMilestoneUnlocks,
  moduleSlotCapacityForRank,
  practicePerksForRank,
  rankFromXp,
  rerollsForRank,
  sanitizeLoadout,
} from '@content/unlockRules';
import type { GraphicsQuality, RenderDiagnostics } from '@content/display';
import type {
  BankedRunRewards,
  LaunchRunSpec,
  PilotLoadout,
  PilotLoadoutV3,
  RetrofitCommand,
  RetrofitCommandAction,
  RunCheckpointV2,
  RunMode,
  SquadronSaveV2,
  UserSettingsSave,
} from '@content/saveTypes';
import { SECTOR1_BOSS_TIMEOUT_TICKS, SIM_SCHEMA_VERSION } from '@sim/constants';
import type { WorldState } from '@sim/state/world';
import {
  computeStateHash,
  deserializeWorldState,
  serializeWorldState,
} from '@sim/state/world';
import { getEvents } from '@sim/state/events';
import { stepWorld } from '@sim/step';
import {
  applyDebriefPayout,
  applyLoadoutPreset,
  applyRetrofitCommand,
  armContract as applyArmContract,
  computeLoadoutPowerBudget,
  craftEvolution,
  craftModuleTier,
  equipLivery as applyEquipLivery,
  purchaseLivery as applyPurchaseLivery,
  resolvePlayerLoadout,
  saveLoadoutPreset,
  unlockAirframe,
  unlockBlueprintWithFragments,
  unlockMasteryNode as applyUnlockMasteryNode,
} from '@sim/systems/progression';
import { settleBossOutcome, spawnBoss } from '@sim/systems/boss';
import type { ReplayFileV3, ReplayHeader } from '@sim/replay';
import {
  ReplayRecorder,
  buildWorldFromLaunchSpec,
  decodeReplayJson,
  encodeReplayJson,
  launchSpecFromReplayHeader,
  replayHeaderFromLaunchSpec,
  verifyReplay,
} from '@sim/replay';
import { FixedLoop } from '@platform/loop';
import { InputPoller } from '@platform/inputPoller';
import {
  CLOSE_FLUSH_TIMEOUT_MS,
  createHostWindowAdapter,
  type HostWindowAdapter,
} from '@platform/hostWindow';
import {
  EMPTY_REWARDS,
  createDefaultSquadronSave,
  createDefaultSquadronSaveV3,
  createStorageAdapter,
  type HangarMutationResult,
  type SettlementCommitRequest,
  type StorageAdapter,
} from '@platform/storage';
import type { RenderAccessibilitySettings } from '@render/filters';
import { PixiRenderer, type CoverageReadout } from '@render/renderer';
import { AudioEngine } from '@audio/engine';
import { trackForBoss, trackForSector } from '@audio/tracks/registry';

export interface DirectCombatOptions {
  readonly mode?: RunMode;
  readonly airframeId?: AirframeId;
  readonly weapon?: WeaponId;
  readonly secondaryWeaponId?: WeaponId | null;
  readonly evolution?: EvolutionId | null;
  readonly startWeaponLevel?: WeaponLevel;
  readonly seed?: number;
  readonly sectorId?: SectorId;
  readonly liveryIds?: readonly [LiveryId, LiveryId];
  readonly maxSectorIndex?: number;
  readonly graphicsQuality?: GraphicsQuality;
  readonly segmentIndex?: number;
}

export interface DebugRenderDiagnostics extends RenderDiagnostics {
  readonly atlasVramBytes: number;
  readonly totalVramBytes: number;
  readonly activeSectorId: SectorId | string;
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

export interface FireSharkerDebugApi {
  runReplayJson(json: string): ReplayVerifyReport;
  getSnapshot(): HudSnapshot;
  getWorldState(): WorldState | null;
  getLatencyStats(): LatencyProbeSnapshot;
  getCoverageStats(): CoverageReadout;
  getRenderDiagnostics(): DebugRenderDiagnostics;
  startDirectCombat(opts?: DirectCombatOptions): void;
  forceSettleSector1ForTest(opts?: { readonly fullDismantle?: boolean }): Promise<void>;
  seedSaveForTest(
    patch: Partial<SquadronSaveV2>,
    opts?: { readonly seedCheckpointSectorId?: SectorId },
  ): Promise<void>;
  getPersistedSaveForTest(): Promise<SquadronSaveV2 | null>;
  dispatchTestKey(code: string, down: boolean): void;
}

declare module '@app/hudStore' {
  interface PilotHudSnapshot {
    /** Active sortie airframe for this pilot (never stale Hangar save). */
    readonly airframeId?: AirframeId;
  }
}

declare global {
  interface Window {
    __fireSharkerDebug?: FireSharkerDebugApi;
  }
}

const LATENCY_SAMPLE_MAX = 240;
const HUD_PUSH_TICK_INTERVAL = 2;
const CHECKPOINT_TICK_INTERVAL = 300;
const BOSS_WARNING_BANNER_TICKS = 120;
const FPS_WINDOW_MS = 500;
/** Upper bound on manual steps when fast-forwarding the 120t sector-clear grace in tests. */
const SECTOR_CLEAR_GRACE_SAFE_STEPS = 600;
const EMPTY_COVERAGE: CoverageReadout = { coveredPx: 0, coverageRatio: 0 };
const MODULE_SLOT_ORDER: readonly ModuleSlot[] = ['shield_core', 'wingman', 'ordnance', 'avionics'];

function sortieSelectionFromSpec(spec: LaunchRunSpec): SortieSelection {
  const { rules } = spec;
  if (rules.kind === 'boss_practice') {
    const sectorDef = CONTENT_REGISTRY.sectors[spec.sectorStart];
    const bossId = sectorDef?.bossId ?? 'boss_s1_colossus';
    const weaponLevel: 3 | 4 = spec.startWeaponLevel >= 4 ? 4 : 3;
    return { kind: 'boss_practice', bossId, phase: rules.practicePhase, weaponLevel };
  }
  if (rules.kind === 'drop_in') {
    return { kind: 'drop_in', act: rules.startSectorIndex >= 4 ? 3 : 2 };
  }
  const threatRank = Math.max(0, Math.min(5, rules.threatRank)) as 0 | 1 | 2 | 3 | 4 | 5;
  return { kind: 'campaign', threatRank };
}

function applyEvolutionToLoadout(
  loadout: PilotLoadout,
  evolutionId: EvolutionId,
  secondaryUnlocked: boolean,
): PilotLoadout {
  const base = CONTENT_REGISTRY.evolutions[evolutionId].baseWeaponId;
  if (loadout.primaryWeaponId === base) {
    return { ...loadout, primaryEvolutionId: evolutionId };
  }
  if (secondaryUnlocked && loadout.secondaryWeaponId === base) {
    return { ...loadout, secondaryEvolutionId: evolutionId };
  }
  if (loadout.secondaryWeaponId === base) {
    return {
      ...loadout,
      primaryWeaponId: base,
      primaryEvolutionId: evolutionId,
      secondaryWeaponId: secondaryUnlocked ? loadout.primaryWeaponId : null,
      secondaryEvolutionId: secondaryUnlocked ? loadout.primaryEvolutionId : null,
    };
  }
  return {
    ...loadout,
    primaryWeaponId: base,
    primaryEvolutionId: evolutionId,
  };
}

function validateAndPatchLoadout(
  save: SquadronSaveV2,
  current: PilotLoadout,
  patch: Partial<PilotLoadout>,
): PilotLoadout | null {
  if (patch.airframeId !== undefined) {
    if (CONTENT_REGISTRY.airframes[patch.airframeId] === undefined || !save.unlockedAirframes.includes(patch.airframeId)) {
      return null;
    }
  }
  if (patch.primaryWeaponId !== undefined) {
    if (CONTENT_REGISTRY.weapons[patch.primaryWeaponId] === undefined || !save.unlockedWeapons.includes(patch.primaryWeaponId)) {
      return null;
    }
  }
  const nextPrimary = patch.primaryWeaponId ?? current.primaryWeaponId;
  if (patch.secondaryWeaponId !== undefined && patch.secondaryWeaponId !== null) {
    if (
      !save.secondaryHardpointUnlocked ||
      patch.secondaryWeaponId === nextPrimary ||
      CONTENT_REGISTRY.weapons[patch.secondaryWeaponId] === undefined ||
      !save.unlockedWeapons.includes(patch.secondaryWeaponId)
    ) {
      return null;
    }
  }
  const nextSecondary =
    patch.secondaryWeaponId !== undefined
      ? patch.secondaryWeaponId
      : save.secondaryHardpointUnlocked && current.secondaryWeaponId !== nextPrimary
        ? current.secondaryWeaponId
        : null;

  if (patch.primaryEvolutionId !== undefined && patch.primaryEvolutionId !== null) {
    const def = CONTENT_REGISTRY.evolutions[patch.primaryEvolutionId];
    if (def === undefined || def.baseWeaponId !== nextPrimary || !save.unlockedEvolutions.includes(patch.primaryEvolutionId)) {
      return null;
    }
  }
  if (patch.secondaryEvolutionId !== undefined && patch.secondaryEvolutionId !== null) {
    const def = CONTENT_REGISTRY.evolutions[patch.secondaryEvolutionId];
    if (
      !save.secondaryHardpointUnlocked ||
      nextSecondary === null ||
      def === undefined ||
      def.baseWeaponId !== nextSecondary ||
      !save.unlockedEvolutions.includes(patch.secondaryEvolutionId)
    ) {
      return null;
    }
  }
  if (patch.modules !== undefined) {
    let occupied = 0;
    const slotCap = moduleSlotCapacityForRank(rankFromXp(save.squadronXp));
    for (const slot of MODULE_SLOT_ORDER) {
      const eq = patch.modules[slot];
      if (eq === null) continue;
      const def = CONTENT_REGISTRY.modules[eq.moduleId];
      const ownedTiers = save.unlockedModules[eq.moduleId];
      if (def === undefined || def.slot !== slot || ownedTiers === undefined || !ownedTiers.includes(eq.tier)) {
        return null;
      }
      occupied += 1;
    }
    if (occupied > slotCap) return null;
  }

  const candidate: PilotLoadout = {
    ...current,
    ...patch,
    ...(patch.modules !== undefined ? { modules: { ...patch.modules } } : {}),
  };
  return sanitizeLoadout(save, candidate, CONTENT_REGISTRY);
}

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function toRenderA11y(settings: UserSettingsSave): RenderAccessibilitySettings {
  return {
    alwaysShowHitbox: settings.alwaysShowHitbox,
    screenShake: settings.screenShake,
    reducedFlash: settings.reducedFlash,
    colorBlindMode: settings.colorBlindMode,
    audioAlertBanners: settings.audioAlertBanners,
    graphicsQuality: settings.graphicsQuality,
    displayScaleMode: settings.displayScaleMode,
  };
}

function emptyBossHud(): BossHudSnapshot {
  return {
    active: false,
    bossId: null,
    coreHpSub: 0,
    coreMaxHpSub: 0,
    aliveHardpoints: 0,
    totalHardpoints: 0,
    parts: [],
    cores: [],
    armorActive: false,
    phaseIndex: 0,
    elapsedTicks: 0,
    timeoutTicks: SECTOR1_BOSS_TIMEOUT_TICKS,
    warningBannerTicks: 0,
  };
}

function bossPartShortLabel(partId: BossPartId): string {
  const tail = partId.slice(partId.lastIndexOf('_') + 1);
  return tail.length > 0 ? tail.toUpperCase() : partId.toUpperCase();
}

function freshRunId(seed: number): string {
  return `run_${seed.toString(36)}_${Date.now().toString(36)}`;
}

function freshSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
}

function toBankedRewards(rewards: BankedRunRewards): BankedRunRewards {
  return {
    salvage: rewards.salvage,
    squadronXp: rewards.squadronXp,
    blueprintFragments: rewards.blueprintFragments,
    blueprintFragmentProgress: { ...rewards.blueprintFragmentProgress },
    newBlueprints: [...rewards.newBlueprints],
    clearedBossIds: [...rewards.clearedBossIds],
    reachedBossIds: [...rewards.reachedBossIds],
    ...(rewards.weaponMasteryXp !== undefined ? { weaponMasteryXp: { ...rewards.weaponMasteryXp } } : {}),
    ...(rewards.completedContractIds !== undefined ? { completedContractIds: [...rewards.completedContractIds] } : {}),
    ...(rewards.trueClear !== undefined ? { trueClear: rewards.trueClear } : {}),
  };
}

/** `total − credited`, clamped at zero, so a fallback payout never re-pays banked rewards. */
function uncreditedRewards(total: BankedRunRewards, credited: BankedRunRewards): BankedRunRewards {
  const progress: Partial<Record<BlueprintId, number>> = {};
  for (const id of Object.keys(total.blueprintFragmentProgress) as BlueprintId[]) {
    const gain = Math.max(0, (total.blueprintFragmentProgress[id] ?? 0) - (credited.blueprintFragmentProgress[id] ?? 0));
    if (gain > 0) progress[id] = gain;
  }
  const masteryXp: Partial<Record<WeaponId, number>> = {};
  if (total.weaponMasteryXp !== undefined) {
    for (const id of Object.keys(total.weaponMasteryXp) as WeaponId[]) {
      const gain = Math.max(0, (total.weaponMasteryXp[id] ?? 0) - (credited.weaponMasteryXp?.[id] ?? 0));
      if (gain > 0) masteryXp[id] = gain;
    }
  }
  const creditedContracts = credited.completedContractIds ?? [];
  const newContracts = (total.completedContractIds ?? []).filter((id) => !creditedContracts.includes(id));
  return {
    salvage: Math.max(0, total.salvage - credited.salvage),
    squadronXp: Math.max(0, total.squadronXp - credited.squadronXp),
    blueprintFragments: Math.max(0, total.blueprintFragments - credited.blueprintFragments),
    blueprintFragmentProgress: progress,
    newBlueprints: total.newBlueprints.filter((id) => !credited.newBlueprints.includes(id)),
    clearedBossIds: total.clearedBossIds.filter((id) => !credited.clearedBossIds.includes(id)),
    reachedBossIds: total.reachedBossIds.filter((id) => !credited.reachedBossIds.includes(id)),
    ...(Object.keys(masteryXp).length > 0 ? { weaponMasteryXp: masteryXp } : {}),
    ...(newContracts.length > 0 ? { completedContractIds: newContracts } : {}),
    ...(total.trueClear === true && credited.trueClear !== true ? { trueClear: true } : {}),
  };
}

interface SortieLaunch {
  readonly mode: RunMode;
  readonly p1: PilotLoadout;
  readonly p2: PilotLoadout;
  readonly startWeaponLevel?: WeaponLevel;
  readonly seed: number;
  readonly sectorId?: SectorId;
  readonly maxSectorIndex: number;
  readonly evolution: EvolutionId | null;
  readonly sortie?: SortieSelection;
  readonly forceSecondaryUnlocked?: boolean;
}

function bossTempoScaleForPhase(phaseIndex: number): number {
  if (phaseIndex >= 2) return 1.15;
  if (phaseIndex === 1) return 1.07;
  return 1.0;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    'then' in value &&
    typeof (value as PromiseLike<unknown>).then === 'function'
  );
}

type StorageErrorScope =
  | `settlement:${string}`
  | 'practice_settlement'
  | 'checkpoint'
  | 'settings'
  | 'hangar'
  | 'boss_reach'
  | 'resume';

export interface RendererFactoryOptions {
  readonly host: HTMLElement;
  readonly accessibility: RenderAccessibilitySettings;
  readonly latencyMarker: boolean;
  readonly runSeed: number;
}

export interface GameControllerOptions {
  readonly hostWindow?: HostWindowAdapter;
  /**
   * Headless / no-canvas mode for unit tests that run without mounting a canvas.
   * Defaults to `false` so browser/desktop launches keep `FixedLoop` paused until
   * `mountCanvas()` + `prepareSector()` have completed.
   */
  readonly disableRenderer?: boolean;
  /** Optional renderer factory for tests exercising `mountCanvas()` without WebGL. */
  readonly createRenderer?: (opts: RendererFactoryOptions) => PixiRenderer;
}

export class GameController implements GameActions {
  readonly hudStore: HudStore;
  readonly actions: GameActions;

  private save: SquadronSaveV2 = createDefaultSquadronSave();
  private storage: StorageAdapter | null = null;
  private checkpoint: RunCheckpointV2 | null = null;
  private readonly hostWindow: HostWindowAdapter;
  private readonly disableRenderer: boolean;
  private readonly createRenderer: ((opts: RendererFactoryOptions) => PixiRenderer) | undefined;
  private readonly audio = new AudioEngine();
  private readonly inputPoller: InputPoller;
  private readonly loop: FixedLoop;
  private renderer: PixiRenderer | null = null;
  private rendererInitPending = false;
  private rendererGeneration = 0;
  /** Monotonic sequence guard against stale async `prepareSector` / launch / restart completions. */
  private transitionSeq = 0;
  private preparingSector = false;
  private preparedSectorId: SectorId | null = null;
  private activeStingerTrack: 'bgm_victory' | 'bgm_gameover' | null = null;
  private lastBossPhaseIndex = -1;
  private readonly unresolvedStorageErrors = new Map<StorageErrorScope, Error>();
  /** Retains failed reward-bearing settlements keyed by `runId` until that exact run commits. */
  private readonly pendingFailedSettlements = new Map<string, SettlementCommitRequest>();

  private world: WorldState | null = null;
  private recorder: ReplayRecorder | null = null;
  private lastReplay: ReplayFileV3 | null = null;
  private replayTruncated = false;
  private inputLog: number[] = [];
  private retrofitCommands: RetrofitCommand[] = [];
  private runId = '';
  private currentSeed = 0;
  private currentMaxSectorIndex = CONTENT_REGISTRY.sectorOrder.length - 1;
  private lastSectorIndex = 0;
  private lastLaunch: SortieLaunch | null = null;
  private activeLaunchSpec: LaunchRunSpec | null = null;
  private activeSortieSelection: SortieSelection = DEFAULT_SORTIE_SELECTION;
  private debrief: DebriefSummarySnapshot | null = null;
  private settling = false;
  private settlePromise: Promise<void> | null = null;
  /** Serializes every durable write so Hangar edits never interleave with run commits. */
  private storageQueue: Promise<void> = Promise.resolve();
  /** Tracks pending Hangar writes so `startSortie` never freezes stale loadout/contract/mastery state. */
  private pendingHangarWrites = 0;
  private hangarWriteQueue: Promise<void> = Promise.resolve();
  /** Tracks latest in-flight settings mutation so rapid toggles never flicker back to stale values. */
  private settingsMutationSeq = 0;

  private screen: HudSnapshot['screen'] = 'title';
  private paused = false;
  private showF3Overlay = false;
  private audioUnlocked = false;
  private latencyProbeEnabled = false;
  private latencyMarkerEnabled = false;
  private urlStartWeaponLevel: WeaponLevel = 1;
  private lastSeenInputMs = 0;
  private pendingInputEventMs = -1;
  private lastInputToStepMs = 0;
  private markerFlashTicks = 0;
  private readonly latencySamples: number[] = [];
  private pendingInputFrame = false;
  private runStartUnlockedBlueprints: readonly BlueprintId[] = [];
  private runStartClearedBossIds: readonly BossId[] = [];
  private bossWarningTicks = 0;
  private alertBanner: string | null = null;
  private fpsFrames = 0;
  private fpsWindowStartMs = 0;
  private fps = 0;
  private vfxCoveragePx = 0;
  private vfxCoveragePct = 0;
  private tabLockConflict = false;
  private storageWarning: string | null = null;
  private coopInputStatus: CoopInputBannerState = {
    valid: true,
    reason: 'ok',
    p1Source: 'keyboard',
    p2Source: null,
  };
  private coopSwapped = false;
  private lastPhase: HudSnapshot['phase'] = 'Playing';
  private lastBossActive = false;
  private lastRetrofitActive = false;
  private maxMedalChainBps = 0;
  private peakWeaponLevel: WeaponLevel = 1;

  private initGeneration = 0;
  private initialized = false;
  private readonly disposers: Array<() => void> = [];

  constructor(options: GameControllerOptions = {}) {
    this.hostWindow = options.hostWindow ?? createHostWindowAdapter();
    this.disableRenderer = options.disableRenderer ?? false;
    this.createRenderer = options.createRenderer;
    this.hudStore = new HudStore(this.buildSnapshot());
    this.actions = {
      startSortie: (opts) => this.startSortie(opts),
      resumeCheckpoint: () => this.resumeCheckpoint(),
      discardCheckpoint: () => this.discardCheckpoint(),
      openHangar: (target) => this.openHangar(target),
      openTitle: () => this.openTitle(),
      setPaused: (paused) => this.setPaused(paused),
      restartSortie: () => this.restartSortie(),
      abortToHangar: () => this.abortToHangar(),
      submitRetrofitAction: (pilot, action) => this.submitRetrofitAction(pilot, action),
      submitDraftPick: (pilot, action) => this.submitDraftPick(pilot, action),
      upgradeMirrorNode: (nodeId) => this.upgradeMirrorNode(nodeId),
      setLoadout: (pilot, patch) => this.setLoadout(pilot, patch),
      clearContract: () => this.clearContract(),
      exportReplayJson: () => this.exportReplayJson(),
      downloadReplay: () => this.downloadReplay(),
      toggleFullscreen: () => this.toggleFullscreen(),
      unlockAudio: () => this.unlockAudio(),
      setCoopMode: (enabled) => this.setCoopMode(enabled),
      swapCoopInputSources: () => this.swapCoopInputSources(),
      updatePilotLoadout: (pilot, patch) => this.updatePilotLoadout(pilot, patch),
      equipModule: (pilot, slot, moduleId, tier) => this.equipModule(pilot, slot, moduleId, tier),
      craftEvolution: (evolutionId, equipForPilot) => this.craftEvolution(evolutionId, equipForPilot),
      craftModuleTier: (moduleId, tier, equipForPilot) => this.craftModuleTier(moduleId, tier, equipForPilot),
      unlockBlueprintWithFragments: (blueprintId) => this.unlockBlueprintWithFragments(blueprintId),
      unlockAirframe: (airframeId, equipForPilot) => this.unlockAirframe(airframeId, equipForPilot),
      selectAirframe: (pilot, airframeId) => this.selectAirframe(pilot, airframeId),
      unlockMasteryNode: (weaponId, nodeIndex) => this.unlockMasteryNode(weaponId, nodeIndex),
      savePreset: (slotIndex, name, pilot) => this.savePreset(slotIndex, name, pilot),
      applyPreset: (slotIndex, pilot) => this.applyPreset(slotIndex, pilot),
      purchaseLivery: (liveryId, equipForPilot) => this.purchaseLivery(liveryId, equipForPilot),
      equipLivery: (pilot, liveryId) => this.equipLivery(pilot, liveryId),
      armContract: (contractId) => this.armContract(contractId),
      updateSettings: (patch) => this.updateSettings(patch),
      playUiCue: (cue) => this.playUiCue(cue),
    };
    this.inputPoller = new InputPoller({
      onPauseToggle: () => this.onPauseToggle(),
      onCoopValidationChange: (validation) => {
        this.coopInputStatus = {
          valid: validation.valid,
          reason: validation.reason,
          p1Source: validation.p1Source,
          p2Source: validation.p2Source,
        };
        // A pilot losing their pad mid-fight pauses so the warning is read, not flown through.
        if (!validation.valid && this.screen === 'combat' && this.world?.mode === 'coop' && this.world.phase === 'Playing' && !this.paused) {
          this.setPaused(true);
          return;
        }
        this.pushSnapshot();
      },
    });
    this.inputPoller.setKeyBindings(this.save.settings.keyBindings);
    this.inputPoller.setDeadzone(this.save.settings.stickDeadzone);
    this.loop = new FixedLoop({
      onFrame: () => this.inputPoller.update(),
      onStep: () => this.onStep(),
      onRender: (alpha) => this.onRender(alpha),
      onBlurResetInputs: () => {
        this.inputPoller.clearHeldUntilRelease();
        if (this.screen === 'combat' && this.world?.phase === 'Playing' && !this.paused) {
          this.paused = true;
          this.syncLoopRunState();
          this.syncInputCapture();
          this.pushSnapshot();
        }
      },
    });
  }

  private syncInputCapture(): void {
    const inActivePlay = this.screen === 'combat' && this.world?.phase === 'Playing' && !this.paused;
    this.inputPoller.setCombatCaptureEnabled(inActivePlay);
    const mode = this.world?.mode ?? (this.save.coopModeEnabled ? 'coop' : 'solo');
    this.inputPoller.setMode(mode);
    // Live 2P combat keeps each pilot on their own source across hot-plug events.
    this.inputPoller.setCombatSourceLock(this.screen === 'combat' && this.world?.mode === 'coop');
  }

  /** Runs `op` after every previously queued storage write has settled. */
  private enqueueStorage<T>(scope: StorageErrorScope, op: () => Promise<T>): Promise<T> {
    const run = this.storageQueue.then(async () => {
      try {
        const result = await op();
        this.unresolvedStorageErrors.delete(scope);
        return result;
      } catch (err: unknown) {
        const error = err instanceof Error ? err : new Error(String(err));
        this.unresolvedStorageErrors.set(scope, error);
        throw err;
      }
    });
    this.storageQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async drainStorageQueues(): Promise<void> {
    let drainedQueue: Promise<void> | null = null;
    let drainedSettle: Promise<void> | null = null;
    while (
      this.storageQueue !== drainedQueue ||
      (this.settlePromise !== null && this.settlePromise !== drainedSettle)
    ) {
      const currentSettle: Promise<void> | null = this.settlePromise;
      if (currentSettle !== null && currentSettle !== drainedSettle) {
        drainedSettle = currentSettle;
        await currentSettle;
      }
      const currentQueue: Promise<void> = this.storageQueue;
      if (currentQueue !== drainedQueue) {
        drainedQueue = currentQueue;
        await currentQueue;
      }
    }
  }

  private async retryPendingFailedSettlements(): Promise<void> {
    const storage = this.storage;
    if (storage === null || this.pendingFailedSettlements.size === 0) return;
    const entries = Array.from(this.pendingFailedSettlements.entries());
    for (const [failedRunId, req] of entries) {
      const scope: StorageErrorScope = `settlement:${failedRunId}`;
      try {
        await this.enqueueStorage(scope, async () => {
          const next = await storage.commitSortieSettlement(req);
          this.save = next;
          this.pendingFailedSettlements.delete(failedRunId);
          return next;
        });
        if (this.unresolvedStorageErrors.size === 0) {
          this.storageWarning = null;
        }
        this.pushSnapshot();
      } catch {
        // Retain failedRunId in `pendingFailedSettlements` & `unresolvedStorageErrors`.
      }
    }
  }

  private async flushPendingStorage(): Promise<void> {
    await this.drainStorageQueues();
    if (this.pendingFailedSettlements.size > 0) {
      await this.retryPendingFailedSettlements();
      await this.drainStorageQueues();
    }
    if (this.unresolvedStorageErrors.size > 0) {
      if (this.unresolvedStorageErrors.size === 1) {
        const [only] = this.unresolvedStorageErrors.values();
        throw only;
      }
      const messages = Array.from(this.unresolvedStorageErrors.entries())
        .map(([scope, err]) => `${scope}: ${err.message}`)
        .join('; ');
      throw new Error(`Unresolved storage write failures (${messages})`);
    }
  }

  private isRendererReady(): boolean {
    return this.renderer !== null && !this.rendererInitPending;
  }

  private canRunSimulation(): boolean {
    if (this.screen !== 'combat') return false;
    if (this.paused) return false;
    if (this.settling) return false;
    if (this.world === null || this.world.phase !== 'Playing') return false;
    if (this.preparingSector) return false;
    if (!this.disableRenderer) {
      if (!this.isRendererReady()) return false;
      if (this.preparedSectorId !== this.world.timeline.sectorId) return false;
    }
    return true;
  }

  private syncLoopRunState(): void {
    if (this.screen !== 'combat') {
      this.loop.setPaused(false);
      return;
    }
    const shouldPause = !this.canRunSimulation();
    const wasPaused = this.loop.isPaused();
    this.loop.setPaused(shouldPause);
    if (wasPaused && !shouldPause) {
      // Discard input timestamps captured while paused or awaiting sector pre-warm so
      // startup/pause waits never pollute live combat input-to-step latency samples.
      this.lastSeenInputMs = Math.max(this.lastSeenInputMs, this.inputPoller.getLastInputEventMs());
      this.pendingInputEventMs = -1;
    }
  }

  private syncRendererLiveries(save: SquadronSaveV2 = this.save): void {
    this.renderer?.setLiveries(save.equippedLiveries[0], save.equippedLiveries[1]);
  }

  private syncBossTempoScale(world: WorldState): void {
    const scale = world.boss.active ? bossTempoScaleForPhase(world.boss.phaseIndex) : 1.0;
    this.audio.setTempoScale(scale);
  }

  /**
   * Pauses `FixedLoop`, runs `renderer.prepareSector(sectorId, initialScrollPx)` (handling both
   * synchronous `PixiRenderer` calls and Promise-returning test doubles), and unpauses only if
   * the monotonic `transitionSeq` token is still current and `canRunSimulation()` holds.
   */
  private runSectorPrewarm(
    sectorId: SectorId,
    initialScrollPx: number,
    seq: number,
    onPrepared?: () => void,
  ): void {
    this.preparingSector = true;
    this.preparedSectorId = null;
    this.syncLoopRunState();

    if (this.disableRenderer) {
      if (seq !== this.transitionSeq) return;
      this.preparedSectorId = sectorId;
      this.preparingSector = false;
      onPrepared?.();
      this.syncLoopRunState();
      return;
    }

    if (!this.isRendererReady()) {
      // Canvas/renderer is not mounted or still initializing; `mountCanvas()` will prepare once ready.
      return;
    }

    let result: unknown = undefined;
    let syncFailed = false;
    try {
      result = this.renderer!.prepareSector(sectorId, initialScrollPx);
    } catch {
      syncFailed = true;
    }
    const finish = (): void => {
      if (seq !== this.transitionSeq) return;
      this.preparedSectorId = sectorId;
      this.preparingSector = false;
      onPrepared?.();
      this.syncLoopRunState();
    };
    const fail = (): void => {
      if (seq !== this.transitionSeq) return;
      // Keep simulation paused & sector unprepared so `onSimTick` never runs against an unready pack.
      this.preparedSectorId = null;
      this.preparingSector = true;
      this.alertBanner = 'SECTOR LOAD FAILED';
      this.syncLoopRunState();
      this.pushSnapshot();
    };
    if (syncFailed) {
      fail();
    } else if (isPromiseLike(result)) {
      void Promise.resolve(result).then(finish, fail);
    } else {
      finish();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Lifecycle                                                           */
  /* ------------------------------------------------------------------ */

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    const generation = ++this.initGeneration;
    const alive = (): boolean => generation === this.initGeneration;

    const params = new URLSearchParams(window.location.search);
    this.latencyProbeEnabled = params.get('latencyProbe') === '1';
    this.latencyMarkerEnabled = params.get('latencyMarker') === '1';
    const unlockSecondaryParam = params.get('unlockSecondary') === '1';
    const weaponLevel = Number(params.get('weaponLevel'));
    this.urlStartWeaponLevel = weaponLevel >= 1 && weaponLevel <= 6 ? (weaponLevel as WeaponLevel) : 1;

    const storage = await createStorageAdapter({
      onBlocked: () => {
        if (!alive()) return;
        this.storageWarning = 'Database upgrade waiting on another open tab. Close other tabs to continue.';
        this.pushSnapshot();
      },
      onVersionChange: () => {
        if (!alive()) return;
        this.storageWarning = 'Another tab upgraded Fire Sharker save data. Reload this tab to stay in sync.';
        this.pushSnapshot();
      },
    });
    if (!alive()) {
      storage.close();
      return;
    }
    this.storage = storage;
    storage.onTabLockConflict = () => {
      this.tabLockConflict = true;
      this.pushSnapshot();
    };
    const loadedSave = (await storage.loadSquadron()) ?? createDefaultSquadronSave();
    if (unlockSecondaryParam && !loadedSave.secondaryHardpointUnlocked) {
      const res = await storage
        .commitHangarMutation((s) =>
          s.secondaryHardpointUnlocked ? s : { ...s, secondaryHardpointUnlocked: true },
        )
        .catch(() => null);
      this.save = res?.squadron ?? { ...loadedSave, secondaryHardpointUnlocked: true };
    } else {
      this.save = loadedSave;
    }
    if (!alive()) return;
    this.checkpoint = await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH).catch(() => null);
    if (!alive()) return;
    this.storageWarning = this.storageWarning ?? storage.durabilityWarning ?? storage.retiredCheckpointNotice;

    this.applySettingsToServices(this.save.settings);
    this.syncRendererLiveries(this.save);

    this.audio.init().catch(() => undefined);
    this.disposers.push(
      this.audio.onUnlockChange((unlocked) => {
        this.audioUnlocked = unlocked;
        if (unlocked) this.playScreenMusic();
        this.pushSnapshot();
      }),
    );
    const detachUnlock = this.audio.attachUnlockListeners(window);
    const detachAudioLifecycle = this.audio.attachLifecycle(window, document);
    this.disposers.push(detachUnlock, detachAudioLifecycle);

    this.inputPoller.attach(window);
    this.syncInputCapture();
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    const onKeydown = (event: KeyboardEvent): void => {
      if (event.code === 'F3') {
        event.preventDefault();
        this.showF3Overlay = !this.showF3Overlay;
        this.renderer?.setCoverageOverlay(this.showF3Overlay);
        this.pushSnapshot();
      } else if (event.code === 'F11' || (event.altKey && (event.code === 'Enter' || event.key === 'Enter'))) {
        event.preventDefault();
        if (event.repeat) return;
        this.toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeydown);
    this.disposers.push(() => window.removeEventListener('keydown', onKeydown));

    const detachCloseFlush = this.hostWindow.bindCloseFlush(
      () => this.flushPendingStorage(),
      CLOSE_FLUSH_TIMEOUT_MS,
      () => {
        this.storageWarning = 'Saving progress took too long — please wait a moment and try closing again.';
        this.pushSnapshot();
      },
    );
    this.disposers.push(detachCloseFlush);

    this.disposers.push(this.loop.attachLifecycleListeners(window, document));

    window.__fireSharkerDebug = this.createDebugApi();
    this.disposers.push(() => {
      delete window.__fireSharkerDebug;
    });

    this.playScreenMusic();
    this.fpsWindowStartMs = performance.now();
    this.loop.start();
    this.pushSnapshot();
  }

  destroy(): void {
    this.dispose();
  }

  dispose(): void {
    this.initGeneration++;
    this.transitionSeq++;
    this.preparingSector = false;
    this.preparedSectorId = null;
    this.initialized = false;
    for (const dispose of this.disposers.splice(0).reverse()) dispose();
    this.loop.dispose();
    this.inputPoller.detach();
    this.mountCanvas(null);
    this.audio.dispose();
    this.storage?.close();
    this.storage = null;
  }

  mountCanvas(host: HTMLElement | null): void {
    const generation = ++this.rendererGeneration;
    const previous = this.renderer;
    this.renderer = null;
    this.rendererInitPending = false;
    this.preparedSectorId = null;
    previous?.dispose();
    if (host === null) {
      this.syncLoopRunState();
      return;
    }

    const rendererOpts: RendererFactoryOptions = {
      host,
      accessibility: toRenderA11y(this.save.settings),
      latencyMarker: this.latencyMarkerEnabled,
      runSeed: this.currentSeed,
    };
    const renderer =
      this.createRenderer !== undefined ? this.createRenderer(rendererOpts) : new PixiRenderer(rendererOpts);
    renderer.setCoverageOverlay(this.showF3Overlay);
    renderer.setLiveries(this.save.equippedLiveries[0], this.save.equippedLiveries[1]);
    this.renderer = renderer;
    this.rendererInitPending = true;

    const mountWorld = this.world;
    const initialSectorId: SectorId | null = mountWorld !== null ? mountWorld.timeline.sectorId : null;
    const initialScrollPx =
      mountWorld !== null ? Math.floor(mountWorld.timeline.totalScrollPxFx / 256) : 0;
    let prewarmResult: unknown = undefined;
    let prewarmSyncFailed = false;
    if (initialSectorId !== null) {
      this.preparingSector = true;
      this.syncLoopRunState();
      // Queue target sector BEFORE init() so PixiRenderer.mountRuntimeResources() bakes the
      // right sector once on boot instead of baking S1 and immediately tearing it down.
      try {
        prewarmResult = renderer.prepareSector(initialSectorId, initialScrollPx);
      } catch {
        prewarmSyncFailed = true;
      }
    } else {
      this.syncLoopRunState();
    }

    const seqAtMount = this.transitionSeq;
    const prewarmPromise: Promise<boolean> = prewarmSyncFailed
      ? Promise.resolve(false)
      : initialSectorId !== null && isPromiseLike(prewarmResult)
        ? Promise.resolve(prewarmResult).then(
            () => true,
            () => false,
          )
        : Promise.resolve(true);

    void Promise.all([Promise.resolve(renderer.init()), prewarmPromise]).then(
      ([ok, prewarmOk]) => {
        if (generation !== this.rendererGeneration) {
          renderer.dispose();
          return;
        }
        this.rendererInitPending = false;
        if (!ok) {
          this.renderer = null;
          this.preparingSector = false;
          this.preparedSectorId = null;
          this.syncLoopRunState();
          return;
        }
        const currentWorld = this.world;
        if (currentWorld === null || this.screen !== 'combat') {
          this.preparingSector = false;
          this.preparedSectorId = prewarmOk ? initialSectorId : null;
          this.syncLoopRunState();
          return;
        }
        const neededSectorId = currentWorld.timeline.sectorId;
        if (seqAtMount === this.transitionSeq && initialSectorId === neededSectorId) {
          if (!prewarmOk) {
            this.preparedSectorId = null;
            this.preparingSector = true;
            this.alertBanner = 'SECTOR LOAD FAILED';
            this.syncLoopRunState();
            this.pushSnapshot();
            return;
          }
          this.preparedSectorId = neededSectorId;
          this.preparingSector = false;
          this.syncLoopRunState();
        } else {
          renderer.resetVfx(this.currentSeed);
          const seq = ++this.transitionSeq;
          this.runSectorPrewarm(
            neededSectorId,
            Math.floor(currentWorld.timeline.totalScrollPxFx / 256),
            seq,
          );
        }
      },
      () => {
        if (generation !== this.rendererGeneration) {
          renderer.dispose();
          return;
        }
        this.renderer = null;
        this.rendererInitPending = false;
        this.preparingSector = false;
        this.preparedSectorId = null;
        this.syncLoopRunState();
      },
    );
  }

  /* ------------------------------------------------------------------ */
  /* Fixed-loop step / render                                            */
  /* ------------------------------------------------------------------ */

  private onStep(): void {
    const world = this.world;
    if (this.bossWarningTicks > 0) this.bossWarningTicks -= 1;
    if (this.markerFlashTicks > 0) this.markerFlashTicks -= 1;
    if (this.bossWarningTicks === 0) this.alertBanner = null;

    if (world === null || world.phase !== 'Playing' || this.paused || this.preparingSector) return;

    const lastInputMs = this.inputPoller.getLastInputEventMs();
    if (lastInputMs > this.lastSeenInputMs) {
      this.lastSeenInputMs = lastInputMs;
      this.pendingInputEventMs = lastInputMs;
      this.pendingInputFrame = true;
      this.markerFlashTicks = 6;
    }

    const p1Mask = this.inputPoller.consumeTickInput(0);
    const p2Mask = world.mode === 'coop' ? this.inputPoller.consumeTickInput(1) : 0;
    this.stepWorldOnce(world, p1Mask, p2Mask);
  }

  private stepWorldOnce(world: WorldState, p1Mask: number, p2Mask: number): void {
    const prevSectorId = world.timeline.sectorId;
    this.recorder?.recordTick(p1Mask, p2Mask);
    this.inputLog.push(p1Mask, p2Mask);
    stepWorld(world, p1Mask, p2Mask, CONTENT_REGISTRY, {
      alreadyUnlockedBlueprints: this.runStartUnlockedBlueprints,
      alreadyClearedBossIds: this.runStartClearedBossIds,
      maxSectorIndex: this.currentMaxSectorIndex,
    });
    if (world.economy.medalChainBps > this.maxMedalChainBps) {
      this.maxMedalChainBps = world.economy.medalChainBps;
    }
    const stepPeak = this.computePeakWeaponLevel(world);
    if (stepPeak > this.peakWeaponLevel) this.peakWeaponLevel = stepPeak;
    // Record 300t checkpoint AFTER RetrofitOffer resolves so order matches verifyReplay().
    if (world.tick % CHECKPOINT_TICK_INTERVAL === 0 && world.phase !== 'RetrofitOffer') {
      this.recorder?.recordCheckpoint(world.tick, computeStateHash(world));
    }

    const evs = getEvents(world.events);
    this.audio.handleEvents(evs);

    const sectorChanged =
      world.timeline.sectorId !== prevSectorId || world.timeline.sectorIndex !== this.lastSectorIndex;
    const needsSectorPrepare =
      sectorChanged ||
      (!this.disableRenderer && this.isRendererReady() && this.preparedSectorId !== world.timeline.sectorId);

    if (!needsSectorPrepare) {
      if (!this.preparingSector && this.isRendererReady() && this.preparedSectorId === world.timeline.sectorId) {
        this.renderer!.onSimTick(world);
      }
    }

    for (const ev of evs) {
      if (ev.type === 'boss_spawned') {
        if (world.boss.bossId !== null) {
          this.audio.playMusic(trackForBoss(world.boss.bossId));
        }
        this.syncBossTempoScale(world);
        if (world.rules.kind !== 'boss_practice' && world.boss.bossId !== null) {
          const reachedBossId = world.boss.bossId;
          const storage = this.storage;
          if (storage !== null) {
            void this.enqueueStorage('boss_reach', async () => {
              const updated = await storage.recordBossReached(reachedBossId);
              this.save = updated;
              this.pushSnapshot();
            }).catch(() => undefined);
          } else if (!this.save.reachedBossIds.includes(reachedBossId)) {
            this.save = applyMilestoneUnlocks({
              ...this.save,
              reachedBossIds: [...this.save.reachedBossIds, reachedBossId],
            });
          }
        }
      } else if (ev.type === 'boss_warning') {
        this.bossWarningTicks = BOSS_WARNING_BANNER_TICKS;
        this.alertBanner = 'WARNING — CAPITAL SIGNATURE';
      }
    }

    if (world.boss.active) {
      if (!this.lastBossActive || world.boss.phaseIndex !== this.lastBossPhaseIndex) {
        this.syncBossTempoScale(world);
      }
    } else if (this.lastBossActive) {
      this.audio.setTempoScale(1.0);
    }

    if (sectorChanged) {
      this.lastSectorIndex = world.timeline.sectorIndex;
      this.commitSectorCheckpoint(world);
      this.lastBossPhaseIndex = -1;
      this.audio.setTempoScale(1.0);
      // Sector music resumes once the previous act's boss track has ended.
      this.playScreenMusic();
    }

    if (needsSectorPrepare) {
      // Pause immediately and run ONE `prepareSector` BEFORE forwarding `onSimTick` for the new sector
      // (covers both Path 5 inter-sector RetrofitOffer and Path 6 skipped-Retrofit at MAX_RETROFITS_PER_SORTIE).
      const seq = ++this.transitionSeq;
      this.runSectorPrewarm(
        world.timeline.sectorId,
        Math.floor(world.timeline.totalScrollPxFx / 256),
        seq,
        () => {
          if (this.world === world) {
            this.renderer?.onSimTick(world);
          }
        },
      );
    }

    const phaseChanged = world.phase !== this.lastPhase;
    const bossChanged = world.boss.active !== this.lastBossActive;
    const retrofitChanged = world.retrofitOffer.active !== this.lastRetrofitActive;
    this.lastPhase = world.phase;
    this.lastBossActive = world.boss.active;
    this.lastBossPhaseIndex = world.boss.active ? world.boss.phaseIndex : -1;
    this.lastRetrofitActive = world.retrofitOffer.active;

    if (phaseChanged) {
      this.syncLoopRunState();
      this.syncInputCapture();
    }

    if (phaseChanged || bossChanged || retrofitChanged || world.tick % HUD_PUSH_TICK_INTERVAL === 0) {
      this.pushSnapshot();
    }

    if ((world.phase === 'Victory' || world.phase === 'GameOver') && !this.settling) {
      void this.handleSortieEnd(world.phase === 'Victory' ? 'victory' : 'game_over');
    }
  }

  private onRender(alpha: number): void {
    const world = this.world;
    if (
      world !== null &&
      this.isRendererReady() &&
      !this.preparingSector &&
      this.preparedSectorId === world.timeline.sectorId
    ) {
      this.renderer!.render({ world, alpha, inputFrame: this.pendingInputFrame });
      this.pendingInputFrame = false;
    }
    if (this.pendingInputEventMs >= 0) {
      const deltaMs = Math.max(0, performance.now() - this.pendingInputEventMs);
      this.pendingInputEventMs = -1;
      this.lastInputToStepMs = deltaMs;
      this.latencySamples.push(deltaMs);
      if (this.latencySamples.length > LATENCY_SAMPLE_MAX) this.latencySamples.shift();
    }
    if (this.showF3Overlay) {
      const stats = this.renderer?.getLastCoverageStats() ?? EMPTY_COVERAGE;
      this.vfxCoveragePx = stats.coveredPx;
      this.vfxCoveragePct = stats.coverageRatio * 100;
    }
    this.fpsFrames++;
    const nowMs = performance.now();
    const elapsed = nowMs - this.fpsWindowStartMs;
    if (elapsed >= FPS_WINDOW_MS) {
      this.fps = Math.round((this.fpsFrames * 1000) / elapsed);
      this.fpsFrames = 0;
      this.fpsWindowStartMs = nowMs;
      if (this.showF3Overlay) this.pushSnapshot();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Sortie lifecycle                                                    */
  /* ------------------------------------------------------------------ */

  private resolveLaunchLoadout(
    loadout: PilotLoadout,
    evolution: EvolutionId | null,
    forceSecondaryUnlocked = false,
  ): ResolvedPilotLoadout {
    const resolved = resolvePlayerLoadout(loadout, CONTENT_REGISTRY, {
      secondaryUnlocked: forceSecondaryUnlocked || this.save.secondaryHardpointUnlocked,
      weaponMastery: this.save.weaponMastery,
    });
    return evolution === null ? resolved : { ...resolved, primaryEvolutionId: evolution };
  }

  private buildRulesForLaunch(launch: SortieLaunch): RunRules {
    const selection = launch.sortie ?? DEFAULT_SORTIE_SELECTION;
    const base: RunRules = {
      ...DEFAULT_RUN_RULES,
      maxSectorIndex: launch.maxSectorIndex,
      armedContractId: this.save.contracts.armedId,
    };
    if (selection.kind === 'boss_practice') {
      let startSectorIndex = 0;
      let startSegmentIndex = 0;
      for (let i = 0; i < CONTENT_REGISTRY.sectorOrder.length; i++) {
        const sid = CONTENT_REGISTRY.sectorOrder[i]!;
        const sec = CONTENT_REGISTRY.sectors[sid];
        if (sec?.bossId === selection.bossId) {
          startSectorIndex = i;
          const bossSegIdx = sec.segments.findIndex((seg) => seg.kind === 'boss');
          startSegmentIndex = bossSegIdx >= 0 ? bossSegIdx : 0;
          break;
        }
      }
      return {
        ...base,
        kind: 'boss_practice',
        startSectorIndex,
        startSegmentIndex,
        maxSectorIndex: startSectorIndex,
        practicePhase: selection.phase,
        rewardRateBps: 0,
        rewardsEnabled: false,
        fragmentsEnabled: false,
        fullClearEligible: false,
        armedContractId: null,
      };
    }
    if (selection.kind === 'drop_in') {
      const targetSectorIndex = selection.act === 2 ? 2 : 4;
      const startSectorIndex = Math.min(targetSectorIndex, Math.max(0, CONTENT_REGISTRY.sectorOrder.length - 1));
      return {
        ...base,
        kind: 'drop_in',
        startSectorIndex,
        maxSectorIndex: Math.max(startSectorIndex, launch.maxSectorIndex),
        maxWeaponLevel: 3,
        rewardRateBps: 5_000,
        fragmentsEnabled: false,
        fullClearEligible: false,
      };
    }
    const threatDef = getThreatRankDef(selection.threatRank);
    const directSectorIndex =
      launch.sectorId !== undefined ? CONTENT_REGISTRY.sectorOrder.indexOf(launch.sectorId) : -1;
    const startSectorIndex = directSectorIndex >= 0 ? directSectorIndex : 0;
    return {
      ...base,
      kind: 'campaign',
      startSectorIndex,
      maxSectorIndex: Math.max(startSectorIndex, launch.maxSectorIndex),
      threatRank: threatDef.rank,
      sortieMultCapBps: threatDef.sortieMultCapBps,
      grazeMomentumMaxBps: threatDef.grazeMomentumMaxBps,
    };
  }

  private buildWorld(launch: SortieLaunch): {
    readonly world: WorldState;
    readonly header: ReplayHeader;
    readonly launchSpec: LaunchRunSpec;
  } {
    const selection = launch.sortie ?? DEFAULT_SORTIE_SELECTION;
    const rules = this.buildRulesForLaunch(launch);
    const sectorStart =
      CONTENT_REGISTRY.sectorOrder[rules.startSectorIndex] ??
      CONTENT_REGISTRY.sectorOrder[0] ??
      'sec_1_emerald_foothills';
    const rawWeaponLevel: WeaponLevel =
      selection.kind === 'boss_practice'
        ? (selection.weaponLevel >= 4 ? 4 : 3)
        : selection.kind === 'drop_in'
          ? 3
          : (launch.startWeaponLevel ?? this.urlStartWeaponLevel);
    const startWeaponLevel = Math.max(1, Math.min(rawWeaponLevel, rules.maxWeaponLevel)) as WeaponLevel;
    const forceSec = launch.forceSecondaryUnlocked === true;
    const p1 = this.resolveLaunchLoadout(launch.p1, launch.evolution, forceSec);
    const p2 = this.resolveLaunchLoadout(launch.p2, launch.evolution, forceSec);
    const initialAutofire: readonly [boolean, boolean] = [
      this.save.settings.defaultAutofire,
      this.save.settings.defaultAutofire,
    ];
    const initialRerolls = rerollsForRank(this.save.squadronRank);
    const launchSpec: LaunchRunSpec = {
      rules,
      seed: launch.seed,
      mode: launch.mode,
      sectorStart,
      p1Loadout: p1,
      p2Loadout: launch.mode === 'coop' ? p2 : null,
      startWeaponLevel,
      initialAutofire,
      ownedBlueprints: [...this.runStartUnlockedBlueprints],
      alreadyClearedBossIds: [...this.runStartClearedBossIds],
      initialRerolls,
    };
    const world = buildWorldFromLaunchSpec(launchSpec, CONTENT_REGISTRY, CONTENT_HASH);
    const header = replayHeaderFromLaunchSpec(launchSpec, CONTENT_HASH);
    return { world, launchSpec, header };
  }

  private launchSortie(launch: SortieLaunch): void {
    const priorCheckpoint = this.checkpoint;
    const hadTabLockConflict = this.tabLockConflict;
    const seq = ++this.transitionSeq;
    this.preparingSector = true;
    this.preparedSectorId = null;
    this.activeStingerTrack = null;
    this.lastBossPhaseIndex = -1;
    this.audio.setTempoScale(1.0);
    this.loop.setPaused(true);
    this.paused = false;
    this.settling = false;
    this.settlePromise = null;
    this.debrief = null;
    this.lastReplay = null;
    this.replayTruncated = false;
    this.inputLog = [];
    this.retrofitCommands = [];
    this.bossWarningTicks = 0;
    this.alertBanner = null;
    this.pendingInputFrame = false;
    this.lastPhase = 'Playing';
    this.lastBossActive = false;
    this.lastRetrofitActive = false;
    this.maxMedalChainBps = 0;
    this.currentSeed = launch.seed;
    this.runStartUnlockedBlueprints = [...this.save.unlockedBlueprints];
    this.runStartClearedBossIds = [...this.save.clearedBossIds];
    this.runId = freshRunId(launch.seed);
    this.lastLaunch = launch;
    this.activeSortieSelection = launch.sortie ?? DEFAULT_SORTIE_SELECTION;

    // Starting a new non-practice run cleanly discards an unlocked local checkpoint
    // (tombstoning its ownerRunId), while preserving a foreign checkpoint held by another
    // active tab. Boss Practice NEVER deletes or tombstones a resumable Campaign checkpoint.
    const isBossPractice = this.activeSortieSelection.kind === 'boss_practice';
    if (!isBossPractice) {
      if (priorCheckpoint !== null && this.storage !== null) {
        const storage = this.storage;
        const priorOwnerRunId = priorCheckpoint.ownerRunId || priorCheckpoint.runId;
        if (!hadTabLockConflict) {
          this.checkpoint = null;
          this.tabLockConflict = false;
        }
        void this.enqueueStorage('checkpoint', async () => {
          const discarded = await storage.discardUnlockedCheckpoint(priorOwnerRunId);
          if (discarded) {
            if (this.checkpoint !== null && (this.checkpoint.ownerRunId === priorOwnerRunId || this.checkpoint.runId === priorOwnerRunId)) {
              this.checkpoint = null;
            }
            this.tabLockConflict = false;
            const refreshed = await storage.loadSquadron();
            if (refreshed !== null) this.save = refreshed;
          } else {
            const liveForeign = await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH).catch(() => priorCheckpoint);
            this.checkpoint = liveForeign ?? priorCheckpoint;
            this.tabLockConflict = true;
          }
          this.pushSnapshot();
        }).catch((err: unknown) => {
          const detail = err instanceof Error && err.message.length > 0 ? err.message : 'Checkpoint cleanup failed.';
          this.storageWarning = `Failed to retire previous checkpoint: ${detail}`;
          this.pushSnapshot();
        });
      } else {
        this.checkpoint = null;
        this.tabLockConflict = false;
      }
    }

    const { world, header, launchSpec } = this.buildWorld(launch);
    this.lastPhase = world.phase;
    this.lastRetrofitActive = world.retrofitOffer.active;
    this.lastSectorIndex = launchSpec.rules.startSectorIndex;
    this.currentMaxSectorIndex = launchSpec.rules.maxSectorIndex;
    this.peakWeaponLevel = launchSpec.startWeaponLevel;
    this.world = world;
    this.activeLaunchSpec = launchSpec;
    this.recorder = new ReplayRecorder(header);
    this.syncRendererLiveries(this.save);
    this.renderer?.resetVfx(launch.seed);
    this.audio.clearPendingDelayed();
    this.screen = 'combat';
    this.syncInputCapture();
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    this.inputPoller.clearHeldUntilRelease();
    this.playScreenMusic();
    this.runSectorPrewarm(
      world.timeline.sectorId,
      Math.floor(world.timeline.totalScrollPxFx / 256),
      seq,
    );
    this.pushSnapshot();
  }

  private handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void> {
    const world = this.world;
    if (world === null) return Promise.resolve();
    if (this.settlePromise !== null) return this.settlePromise;
    this.transitionSeq++;
    this.preparingSector = false;
    this.lastBossPhaseIndex = -1;
    this.audio.setTempoScale(1.0);
    if (outcome === 'abort') {
      this.audio.clearPendingDelayed();
    }
    this.settling = true;
    this.syncLoopRunState();
    this.syncInputCapture();

    const finalStateHash = computeStateHash(world);
    this.lastReplay = this.recorder?.finalize(finalStateHash) ?? null;
    this.recorder = null;
    const rewardsEnabled = world.rules.rewardsEnabled;
    const rewards =
      !rewardsEnabled || outcome === 'abort' ? EMPTY_REWARDS : toBankedRewards(world.economy.bankedRewards);
    const sector1Ticks = outcome === 'victory' && world.timeline.sectorIndex === 0 ? world.tick : null;
    const statsUpdate = {
      mode: world.mode,
      score: world.economy.score,
      sector1Ticks,
      fullDismantled: world.boss.fullDismantled,
    };
    const runId = this.runId;
    const nowIso = new Date().toISOString();
    // Apply only run statistics onto the pre-settlement save; `commitSortieSettlement`
    // performs the single atomic reward credit so rewards are never double-counted.
    // Boss Practice (`rewardsEnabled === false`) makes zero save mutations.
    const statsOnlyBase: SquadronSaveV2 = rewardsEnabled
      ? {
          ...applyDebriefPayout(this.save, EMPTY_REWARDS, statsUpdate),
          updatedAtIso: nowIso,
        }
      : this.save;
    // Storage-less fallback: banked checkpoint rewards were already applied to `this.save`
    // by `commitSectorCheckpoint`, so only the uncredited remainder may be paid here.
    const alreadyBanked =
      this.checkpoint !== null && (this.checkpoint.ownerRunId === runId || this.checkpoint.runId === runId)
        ? this.checkpoint.bankedRewards
        : EMPTY_REWARDS;
    const fallbackRewards = uncreditedRewards(rewards, alreadyBanked);
    const buildFallbackSave = (base: SquadronSaveV2): SquadronSaveV2 =>
      rewardsEnabled
        ? {
            ...applyDebriefPayout(base, fallbackRewards, statsUpdate),
            updatedAtIso: nowIso,
            settledRunIds: base.settledRunIds.includes(runId) ? base.settledRunIds : [...base.settledRunIds, runId],
          }
        : base;
    const memoryFallbackSave = buildFallbackSave(this.save);
    const activePilots = world.players.filter((p) => p.active);
    const totalKills = activePilots.reduce((sum, p) => sum + p.stats.kills, 0);
    const totalGrazes = activePilots.reduce((sum, p) => sum + p.stats.grazes, 0);
    const retrofitsTaken: RetrofitId[] = [];
    for (const p of activePilots) {
      for (const rf of p.retrofits) {
        if (!retrofitsTaken.includes(rf)) retrofitsTaken.push(rf);
      }
    }
    const peakWeaponLevel = Math.max(this.peakWeaponLevel, this.computePeakWeaponLevel(world)) as WeaponLevel;
    const maxMedalChainBps = Math.max(this.maxMedalChainBps, world.economy.medalChainBps);
    const debrief: DebriefSummarySnapshot = {
      outcome,
      mode: world.mode,
      tick: world.tick,
      score: world.economy.score,
      finalStateHash,
      bossDefeated: world.boss.defeated,
      bossTimedOut: world.boss.timedOut,
      bossFullDismantled: world.boss.fullDismantled,
      sectorNoHit: world.timeline.sectorNoHitValid,
      rewards,
      hasReplay: this.lastReplay !== null && !this.replayTruncated,
      sortieSelection: this.activeSortieSelection,
      trueClear: world.economy.trueClear,
      completedContracts: [...world.economy.completedContractIds],
      sectorId: world.timeline.sectorId,
      sectorIndex: world.timeline.sectorIndex,
      kills: totalKills,
      grazes: totalGrazes,
      maxMedalChainBps,
      peakWeaponLevel,
      retrofitsTaken,
    };
    if (outcome === 'victory') {
      this.activeStingerTrack = 'bgm_victory';
      this.audio.playMusic('bgm_victory');
    } else if (outcome === 'game_over') {
      this.activeStingerTrack = 'bgm_gameover';
      this.audio.playMusic('bgm_gameover');
    } else {
      this.activeStingerTrack = null;
      this.audio.playMusic('bgm_hangar');
    }

    const storage = this.storage;
    const settlementReq: SettlementCommitRequest = {
      kind: 'settlement',
      runId,
      rewards,
      squadron: statsOnlyBase,
      deleteCheckpointRunId: rewardsEnabled ? runId : null,
      outcome,
      rewardsEnabled,
    };
    const settlementScope: StorageErrorScope = rewardsEnabled
      ? `settlement:${runId}`
      : 'practice_settlement';
    // The save is assigned inside the queued op so the next queued write never persists a
    // pre-settlement snapshot over the payout that just landed.
    const commit: Promise<SquadronSaveV2> =
      storage === null
        ? Promise.resolve().then(() => {
            this.save = memoryFallbackSave;
            return memoryFallbackSave;
          })
        : this.enqueueStorage(settlementScope, async () => {
            try {
              const next = await storage.commitSortieSettlement(settlementReq);
              this.save = next;
              if (rewardsEnabled) this.pendingFailedSettlements.delete(runId);
              return next;
            } catch (err) {
              if (rewardsEnabled) this.pendingFailedSettlements.set(runId, settlementReq);
              throw err;
            }
          });
    const promise = commit.then(
      () => {
        if (
          this.runId === runId &&
          this.checkpoint !== null &&
          (this.checkpoint.ownerRunId === runId || this.checkpoint.runId === runId)
        ) {
          this.checkpoint = null;
        }
        if (this.runId === runId && this.screen === 'combat') this.debrief = debrief;
        this.pushSnapshot();
      },
      (err: unknown) => {
        const detail = err instanceof Error && err.message.length > 0 ? err.message : 'Settlement write failed.';
        this.storageWarning = `Failed to save sortie settlement: ${detail}`;
        this.audio.playUi('ui_error');
        if (this.runId === runId && this.screen === 'combat') this.debrief = debrief;
        this.pushSnapshot();
      },
    );
    this.settlePromise = promise;
    return promise;
  }

  private commitSectorCheckpoint(world: WorldState): void {
    const storage = this.storage;
    if (storage === null || world.rules.kind === 'boss_practice') return;
    const p1Loadout = at(world.players, 0).loadout;
    const p2Loadout = world.mode === 'coop' ? at(world.players, 1).loadout : null;
    const launchSpec: LaunchRunSpec = this.activeLaunchSpec ?? {
      rules: world.rules,
      seed: this.currentSeed,
      mode: world.mode,
      sectorStart: CONTENT_REGISTRY.sectorOrder[world.rules.startSectorIndex] ?? world.timeline.sectorId,
      p1Loadout,
      p2Loadout,
      startWeaponLevel: at(world.players, 0).weaponLevel,
      initialAutofire: [at(world.players, 0).autofireEnabled, at(world.players, 1).autofireEnabled],
      ownedBlueprints: [...this.runStartUnlockedBlueprints],
      alreadyClearedBossIds: [...this.runStartClearedBossIds],
      initialRerolls: world.retrofitOffer.sharedRerollsRemaining,
    };
    const checkpoint: RunCheckpointV2 = {
      schemaVersion: 2,
      ownerRunId: this.runId,
      runId: this.runId,
      savedAtIso: new Date().toISOString(),
      simSchemaVersion: SIM_SCHEMA_VERSION,
      contentHash: CONTENT_HASH,
      paidThroughSector: world.timeline.sectorIndex,
      mode: world.mode,
      nextSectorId: world.timeline.sectorId,
      seed: this.currentSeed,
      launchSpec,
      p1LoadoutSnapshot: p1Loadout,
      p2LoadoutSnapshot: p2Loadout,
      worldSnapshot: serializeWorldState(world),
      inputLog: [...this.inputLog],
      retrofitCommands: [...this.retrofitCommands],
      bankedRewards: toBankedRewards(world.economy.bankedRewards),
      maxSectorIndex: this.currentMaxSectorIndex,
    };
    void this.enqueueStorage('checkpoint', async () => {
      const res = await storage.commitSectorCheckpoint({ kind: 'checkpoint', checkpoint, squadron: this.save });
      this.save = res.squadron;
      if (res.ok) {
        if (this.runId === checkpoint.runId && this.world === world) this.checkpoint = checkpoint;
      } else if (res.conflict === 'foreign_checkpoint_owner') {
        this.storageWarning = 'An older run checkpoint is still saved — settle or discard it before checkpointing a new run.';
        const foreign = await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH).catch(() => null);
        if (foreign !== null) {
          this.checkpoint = foreign;
        }
      }
      return res;
    })
      .then(() => {
        this.pushSnapshot();
      })
      .catch((err: unknown) => {
        const detail = err instanceof Error && err.message.length > 0 ? err.message : 'Checkpoint write failed.';
        this.storageWarning = `Failed to save sector checkpoint: ${detail}`;
        this.pushSnapshot();
      });
  }

  private leaveCombat(screen: 'title' | 'hangar'): void {
    this.transitionSeq++;
    this.preparingSector = false;
    this.preparedSectorId = null;
    this.activeStingerTrack = null;
    this.lastBossPhaseIndex = -1;
    this.audio.setTempoScale(1.0);
    this.audio.clearPendingDelayed();
    this.world = null;
    this.recorder = null;
    this.lastReplay = null;
    this.debrief = null;
    // An in-flight settlement keeps tracked via `settlePromise` so awaiters get the real commit.
    this.paused = false;
    this.inputPoller.clearHeldUntilRelease();
    this.screen = screen;
    this.syncLoopRunState();
    this.syncInputCapture();
    this.playScreenMusic();
    this.pushSnapshot();
  }

  private playScreenMusic(): void {
    const world = this.world;
    if (this.screen === 'combat') {
      // Do not clobber a playing Victory/Game Over one-shot stinger (which chains to bgm_hangar via thenTrack).
      if (this.activeStingerTrack !== null) return;
      if (world !== null && (world.phase === 'Playing' || world.phase === 'RetrofitOffer')) {
        if (world.boss.active && world.boss.bossId !== null) {
          this.audio.playMusic(trackForBoss(world.boss.bossId));
          this.syncBossTempoScale(world);
        } else {
          this.audio.setTempoScale(1.0);
          this.audio.playMusic(trackForSector(world.timeline.sectorId));
        }
        return;
      }
      this.audio.setTempoScale(1.0);
      this.audio.playMusic('bgm_hangar');
      return;
    }
    this.activeStingerTrack = null;
    this.audio.setTempoScale(1.0);
    this.audio.playMusic(this.screen === 'title' ? 'bgm_title' : 'bgm_hangar');
  }

  private onPauseToggle(): void {
    if (this.screen !== 'combat' || this.world?.phase !== 'Playing') return;
    this.setPaused(!this.paused);
  }

  /* ------------------------------------------------------------------ */
  /* GameActions                                                         */
  /* ------------------------------------------------------------------ */

  private isSortieSelectionAllowed(selection: SortieSelection): boolean {
    if (selection.kind === 'campaign') {
      return selection.threatRank === 0 || this.save.threatRankUnlocked;
    }
    if (selection.kind === 'drop_in') {
      const needCiphers = selection.act === 3 ? 2 : 1;
      return this.save.unlockedActCiphers >= needCiphers;
    }
    if (!this.save.unlockedBossPractice.includes(selection.bossId)) return false;
    const perks = practicePerksForRank(rankFromXp(this.save.squadronXp));
    if (selection.phase > 1 && !perks.phaseSelect) return false;
    if (selection.weaponLevel >= 4 && !perks.level4Toggle) return false;
    return true;
  }

  startSortie(opts?: {
    readonly mode?: RunMode;
    readonly p1PrimaryWeapon?: WeaponId;
    readonly startWeaponLevel?: WeaponLevel;
    readonly sortie?: SortieSelection;
  }): void {
    if (this.pendingHangarWrites === 0) {
      this.executeStartSortie(opts);
      return;
    }
    const seq = ++this.transitionSeq;
    void (async () => {
      let drained: Promise<void> | null = null;
      while (this.pendingHangarWrites > 0 && this.hangarWriteQueue !== drained) {
        drained = this.hangarWriteQueue;
        await drained;
      }
      if (seq !== this.transitionSeq) return;
      this.executeStartSortie(opts);
    })();
  }

  private executeStartSortie(opts?: {
    readonly mode?: RunMode;
    readonly p1PrimaryWeapon?: WeaponId;
    readonly startWeaponLevel?: WeaponLevel;
    readonly sortie?: SortieSelection;
  }): void {
    const mode = opts?.mode ?? (this.save.coopModeEnabled ? 'coop' : 'solo');
    if (mode === 'coop') {
      this.coopInputStatus = this.inputPoller.validateCoopInputs();
      if (!this.coopInputStatus.valid) {
        this.audio.playUi('ui_error');
        this.pushSnapshot();
        return;
      }
    }
    const sortie = opts?.sortie ?? DEFAULT_SORTIE_SELECTION;
    if (!this.isSortieSelectionAllowed(sortie)) {
      this.audio.playUi('ui_error');
      this.pushSnapshot();
      return;
    }
    const p1Base = this.save.p1Loadout;
    let p1: PilotLoadout = p1Base;
    const override = opts?.p1PrimaryWeapon;
    if (override !== undefined && override !== p1Base.primaryWeaponId) {
      // Primary and Secondary must never be the same weapon: swap, or replace and drop the evolution.
      p1 =
        override === p1Base.secondaryWeaponId
          ? {
              ...p1Base,
              primaryWeaponId: override,
              primaryEvolutionId: p1Base.secondaryEvolutionId,
              secondaryWeaponId: p1Base.primaryWeaponId,
              secondaryEvolutionId: p1Base.primaryEvolutionId,
            }
          : { ...p1Base, primaryWeaponId: override, primaryEvolutionId: null };
    }
    const campaignWeaponLevel = sortie.kind === 'campaign' ? opts?.startWeaponLevel : undefined;
    this.hangarFocusTarget = null;
    this.launchSortie({
      mode,
      p1,
      p2: this.save.p2Loadout,
      ...(campaignWeaponLevel !== undefined ? { startWeaponLevel: campaignWeaponLevel } : {}),
      seed: freshSeed(),
      maxSectorIndex: Math.max(0, CONTENT_REGISTRY.sectorOrder.length - 1),
      evolution: null,
      sortie,
    });
  }

  resumeCheckpoint(): void {
    const storage = this.storage;
    const checkpoint = this.checkpoint;
    if (storage === null || checkpoint === null) return;
    const runId = checkpoint.ownerRunId || checkpoint.runId;
    const seq = ++this.transitionSeq;
    void this.enqueueStorage('resume', async () => {
      try {
        const cp = await storage.consumeCheckpointForResume(runId);
        if (seq !== this.transitionSeq) {
          if (cp !== null) storage.releaseRunLock(runId);
          return;
        }
        if (cp === null) {
          if (storage.lastResumeRejection === 'tab_lock') {
            // Another tab is live on this run: keep the checkpoint for a later retry.
            this.tabLockConflict = true;
          } else {
            this.checkpoint = null;
          }
          this.storageWarning = storage.durabilityWarning ?? storage.retiredCheckpointNotice;
          this.pushSnapshot();
          return;
        }
        const world = deserializeWorldState(cp.worldSnapshot);
        const spec = cp.launchSpec;
        this.preparingSector = true;
        this.preparedSectorId = null;
        this.activeStingerTrack = null;
        this.lastBossPhaseIndex = world.boss.active ? world.boss.phaseIndex : -1;
        this.loop.setPaused(true);
        this.paused = false;
        this.tabLockConflict = false;
        this.settling = false;
        this.settlePromise = null;
        this.debrief = null;
        this.lastReplay = null;
        this.replayTruncated = true;
        this.inputLog = [...cp.inputLog];
        this.retrofitCommands = [...cp.retrofitCommands];
        this.bossWarningTicks = 0;
        this.alertBanner = null;
        this.lastPhase = world.phase;
        this.lastBossActive = world.boss.active;
        this.lastRetrofitActive = world.retrofitOffer.active;
        this.maxMedalChainBps = world.economy.medalChainBps;
        this.peakWeaponLevel = this.computePeakWeaponLevel(world);
        this.lastSectorIndex = world.timeline.sectorIndex;
        this.currentSeed = spec.seed;
        this.currentMaxSectorIndex = cp.maxSectorIndex ?? spec.rules.maxSectorIndex;
        // Restore frozen launch inputs from RunCheckpointV2 — never reload live Hangar state.
        this.runStartUnlockedBlueprints = [...spec.ownedBlueprints];
        this.runStartClearedBossIds = [...(spec.alreadyClearedBossIds ?? [])];
        this.activeLaunchSpec = spec;
        this.activeSortieSelection = sortieSelectionFromSpec(spec);
        this.runId = cp.ownerRunId || cp.runId;
        this.lastLaunch = null;
        this.world = world;
        this.recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
        this.syncRendererLiveries(this.save);
        this.renderer?.resetVfx(spec.seed);
        this.screen = 'combat';
        this.syncInputCapture();
        this.coopInputStatus = this.inputPoller.validateCoopInputs();
        this.inputPoller.clearHeldUntilRelease();
        this.playScreenMusic();
        this.runSectorPrewarm(
          world.timeline.sectorId,
          Math.floor(world.timeline.totalScrollPxFx / 256),
          seq,
        );
        this.pushSnapshot();
      } catch {
        // A corrupt snapshot must not leak this tab's lease on the run.
        storage.releaseRunLock(runId);
        this.checkpoint = null;
        this.pushSnapshot();
      }
    });
  }

  discardCheckpoint(): void {
    const storage = this.storage;
    const checkpoint = this.checkpoint;
    this.checkpoint = null;
    this.tabLockConflict = false;
    this.pushSnapshot();
    if (storage === null || checkpoint === null) return;
    const targetRunId = checkpoint.ownerRunId || checkpoint.runId;
    void this.enqueueStorage('checkpoint', async () => {
      await storage.deleteCheckpoint(targetRunId);
      const refreshed = await storage.loadSquadron();
      if (refreshed !== null) this.save = refreshed;
      this.pushSnapshot();
    }).catch((err: unknown) => {
      const detail = err instanceof Error && err.message.length > 0 ? err.message : 'Discard failed.';
      this.storageWarning = `Failed to discard checkpoint: ${detail}`;
      this.pushSnapshot();
    });
  }

  private hangarFocusTarget: HangarDeepLink | null = null;

  openHangar(target?: HangarDeepLink): void {
    this.hangarFocusTarget = target ?? null;
    this.leaveCombat('hangar');
  }

  openTitle(): void {
    this.hangarFocusTarget = null;
    this.leaveCombat('title');
  }

  setPaused(paused: boolean): void {
    if (this.screen !== 'combat' || this.world === null || this.world.phase !== 'Playing') return;
    if (!paused && this.world.mode === 'coop' && !this.coopInputStatus.valid) {
      this.audio.playUi('ui_error');
      this.pushSnapshot();
      return;
    }
    this.paused = paused;
    this.syncLoopRunState();
    this.inputPoller.clearHeldUntilRelease();
    this.syncInputCapture();
    this.pushSnapshot();
  }

  restartSortie(): void {
    const world = this.world;
    const active = world !== null && (world.phase === 'Playing' || world.phase === 'RetrofitOffer');
    const launch = (): void => {
      const last = this.lastLaunch;
      if (last === null) {
        this.startSortie({ sortie: this.activeSortieSelection });
        return;
      }
      this.launchSortie({ ...last, seed: freshSeed() });
    };
    if (!active) {
      launch();
      return;
    }
    if (this.settling) return; // an in-flight restart launches once its settlement lands
    // The abandoned run is settled atomically (payout, checkpoint delete, tab-lock release) first.
    this.loop.setPaused(true);
    const settle = this.handleSortieEnd('abort');
    const restartSeq = this.transitionSeq;
    const launchIfCurrent = (): void => {
      if (restartSeq !== this.transitionSeq || this.screen !== 'combat') return;
      launch();
    };
    void settle.then(launchIfCurrent, launchIfCurrent);
  }

  abortToHangar(): void {
    this.hangarFocusTarget = null;
    const currentRunId = this.runId;
    if (
      this.checkpoint !== null &&
      (this.checkpoint.ownerRunId === currentRunId || this.checkpoint.runId === currentRunId)
    ) {
      this.checkpoint = null;
    }
    if (this.world !== null && (this.world.phase === 'Playing' || this.world.phase === 'RetrofitOffer')) {
      void this.handleSortieEnd('abort');
    }
    this.leaveCombat('hangar');
  }

  submitRetrofitAction(pilot: 0 | 1, action: RetrofitCommandAction): void {
    const world = this.world;
    if (world === null || world.phase !== 'RetrofitOffer') return;
    const beforeCount = world.events.count;
    const cmd: RetrofitCommand = { atTick: world.tick, pilot, action };
    const ok = applyRetrofitCommand(world, cmd, CONTENT_REGISTRY);
    if (!ok) {
      this.audio.playUi('ui_error');
      return;
    }
    const appended = world.events.events.slice(beforeCount, world.events.count);
    if (appended.length > 0) {
      this.audio.handleEvents(appended);
      if (this.isRendererReady() && this.renderer?.vfx !== undefined) {
        this.renderer.vfx.ingestEvents({ events: appended, count: appended.length }, world);
      }
    }
    this.recorder?.recordRetrofitCommand(cmd);
    this.retrofitCommands.push(cmd);
    if (appended.length === 0) {
      this.audio.playUi('ui_confirm');
    }
    this.lastRetrofitActive = world.retrofitOffer.active;
    const nextPhase = (world as WorldState).phase;
    this.lastPhase = nextPhase;
    if (nextPhase === 'Playing') {
      if (world.tick > 0 && world.tick % CHECKPOINT_TICK_INTERVAL === 0) {
        this.recorder?.recordCheckpoint(world.tick, computeStateHash(world));
      }
      this.inputPoller.clearHeldUntilRelease();
      if (
        !this.disableRenderer &&
        this.isRendererReady() &&
        !this.preparingSector &&
        this.preparedSectorId !== world.timeline.sectorId
      ) {
        const seq = ++this.transitionSeq;
        this.runSectorPrewarm(
          world.timeline.sectorId,
          Math.floor(world.timeline.totalScrollPxFx / 256),
          seq,
        );
      } else {
        this.syncLoopRunState();
      }
      this.syncInputCapture();
    }
    this.pushSnapshot();
  }

  exportReplayJson(): string | null {
    if (this.lastReplay === null || this.replayTruncated) return null;
    return encodeReplayJson(this.lastReplay);
  }

  downloadReplay(): void {
    const json = this.exportReplayJson();
    if (json === null) return;
    void this.hostWindow
      .saveTextFile(`fire_sharker_replay_${this.runId}.json`, json, 'application/json')
      .catch((err: unknown) => {
        const detail = err instanceof Error && err.message.length > 0 ? err.message : 'Replay export failed.';
        this.storageWarning = `Failed to export replay: ${detail}`;
        this.audio.playUi('ui_error');
        this.pushSnapshot();
      });
  }

  toggleFullscreen(): void {
    void this.hostWindow.toggleFullscreen().catch(() => undefined);
  }

  unlockAudio(): void {
    this.audio.unlock().catch(() => undefined);
  }

  setCoopMode(enabled: boolean): void {
    this.commitHangar(
      (s) => ({ ...s, coopModeEnabled: enabled }),
      {
        afterCommit: () => {
          this.syncInputCapture();
          this.coopInputStatus = this.inputPoller.validateCoopInputs();
        },
      },
    );
  }

  swapCoopInputSources(): void {
    this.coopSwapped = !this.coopSwapped;
    this.inputPoller.setSwapP1P2(this.coopSwapped);
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    this.audio.playUi('ui_nav');
    this.pushSnapshot();
  }

  playUiCue(cue: UiCueType): void {
    this.audio.playUi(cue);
  }

  updatePilotLoadout(pilot: 0 | 1, patch: Partial<PilotLoadout>): void {
    const key = pilot === 0 ? 'p1Loadout' : 'p2Loadout';
    this.commitHangar(
      (s) => {
        const nextLoadout = validateAndPatchLoadout(s, s[key], patch);
        if (nextLoadout === null) return null;
        return { ...s, [key]: nextLoadout };
      },
      {
        afterCommit: (res) => {
          if (!res.ok) this.audio.playUi('ui_error');
        },
      },
    );
  }

  equipModule(pilot: 0 | 1, slot: ModuleSlot, moduleId: ModuleId | null, tier?: ModuleTier): void {
    const key = pilot === 0 ? 'p1Loadout' : 'p2Loadout';
    this.commitHangar(
      (s) => {
        const current = s[key];
        if (moduleId === null) {
          const nextLoadout = sanitizeLoadout(
            s,
            { ...current, modules: { ...current.modules, [slot]: null } },
            CONTENT_REGISTRY,
          );
          return { ...s, [key]: nextLoadout };
        }
        const def = CONTENT_REGISTRY.modules[moduleId];
        if (def === undefined || def.slot !== slot) return null;
        const ownedTiers = s.unlockedModules[moduleId];
        const resolvedTier = tier ?? ownedTiers?.[0];
        if (resolvedTier === undefined || ownedTiers === undefined || !ownedTiers.includes(resolvedTier)) {
          return null;
        }
        const slotCap = moduleSlotCapacityForRank(rankFromXp(s.squadronXp));
        const occupiedCount = MODULE_SLOT_ORDER.filter((sl) => current.modules[sl] !== null).length;
        if (current.modules[slot] === null && occupiedCount >= slotCap) {
          return null;
        }
        const nextLoadout = sanitizeLoadout(
          s,
          {
            ...current,
            modules: { ...current.modules, [slot]: { moduleId, tier: resolvedTier } },
          },
          CONTENT_REGISTRY,
        );
        return { ...s, [key]: nextLoadout };
      },
      {
        afterCommit: (res) => {
          if (!res.ok) this.audio.playUi('ui_error');
        },
      },
    );
  }

  craftEvolution(evolutionId: EvolutionId, equipForPilot?: 0 | 1): boolean {
    return this.commitHangar(
      (save) => {
        const crafted = craftEvolution(save, evolutionId, CONTENT_REGISTRY);
        if (crafted === null) return null;
        if (equipForPilot === undefined) return crafted;
        const key = equipForPilot === 0 ? 'p1Loadout' : 'p2Loadout';
        const nextLoadout = sanitizeLoadout(
          crafted,
          applyEvolutionToLoadout(crafted[key], evolutionId, crafted.secondaryHardpointUnlocked),
          CONTENT_REGISTRY,
        );
        return { ...crafted, [key]: nextLoadout };
      },
      { playCraftCues: true },
    );
  }

  craftModuleTier(moduleId: ModuleId, tier: ModuleTier, equipForPilot?: 0 | 1): boolean {
    return this.commitHangar(
      (save) => {
        const crafted = craftModuleTier(save, moduleId, tier, CONTENT_REGISTRY);
        if (crafted === null) return null;
        if (equipForPilot === undefined) return crafted;
        const key = equipForPilot === 0 ? 'p1Loadout' : 'p2Loadout';
        const slot = CONTENT_REGISTRY.modules[moduleId].slot;
        const current = crafted[key];
        const slotCap = moduleSlotCapacityForRank(rankFromXp(crafted.squadronXp));
        const occupiedCount = MODULE_SLOT_ORDER.filter((sl) => current.modules[sl] !== null).length;
        if (current.modules[slot] === null && occupiedCount >= slotCap) {
          return crafted;
        }
        const nextLoadout = sanitizeLoadout(
          crafted,
          { ...current, modules: { ...current.modules, [slot]: { moduleId, tier } } },
          CONTENT_REGISTRY,
        );
        return { ...crafted, [key]: nextLoadout };
      },
      { playCraftCues: true },
    );
  }

  unlockBlueprintWithFragments(blueprintId: BlueprintId): boolean {
    return this.commitHangar((save) => unlockBlueprintWithFragments(save, blueprintId, CONTENT_REGISTRY), { playCraftCues: true });
  }

  unlockAirframe(airframeId: AirframeId, equipForPilot?: 0 | 1): boolean {
    return this.commitHangar(
      (save) => {
        const unlocked = unlockAirframe(save, airframeId);
        if (unlocked === null) return null;
        if (equipForPilot === undefined) return unlocked;
        const key = equipForPilot === 0 ? 'p1Loadout' : 'p2Loadout';
        const nextLoadout = sanitizeLoadout(unlocked, { ...unlocked[key], airframeId }, CONTENT_REGISTRY);
        return { ...unlocked, [key]: nextLoadout };
      },
      { playCraftCues: true },
    );
  }

  private computePeakWeaponLevel(world: WorldState): WeaponLevel {
    let peak: WeaponLevel = 1;
    for (const p of world.players) {
      if (p.active && p.weaponLevel > peak) peak = p.weaponLevel;
    }
    return peak;
  }

  selectAirframe(pilot: 0 | 1, airframeId: AirframeId): void {
    const key = pilot === 0 ? 'p1Loadout' : 'p2Loadout';
    this.commitHangar(
      (s) => {
        if (CONTENT_REGISTRY.airframes[airframeId] === undefined || !s.unlockedAirframes.includes(airframeId)) return null;
        const nextLoadout = sanitizeLoadout(s, { ...s[key], airframeId }, CONTENT_REGISTRY);
        return { ...s, [key]: nextLoadout };
      },
      {
        afterCommit: (res) => {
          if (!res.ok) this.audio.playUi('ui_error');
        },
      },
    );
  }

  unlockMasteryNode(weaponId: WeaponId, nodeIndex: number): boolean {
    const node = MASTERY_TREES[weaponId]?.nodes[nodeIndex];
    if (node === undefined) {
      this.audio.playUi('ui_error');
      return false;
    }
    return this.commitHangar((save) => applyUnlockMasteryNode(save, weaponId, node.id), { playCraftCues: true });
  }

  savePreset(slotIndex: number, name?: string, pilot: 0 | 1 = 0): boolean {
    return this.commitHangar(
      (save) =>
        saveLoadoutPreset(
          save,
          slotIndex,
          name ?? `PRESET ${slotIndex + 1}`,
          pilot === 0 ? save.p1Loadout : save.p2Loadout,
          CONTENT_REGISTRY,
        ),
      { playCraftCues: true },
    );
  }

  applyPreset(slotIndex: number, pilot: 0 | 1): boolean {
    return this.commitHangar((save) => applyLoadoutPreset(save, pilot, slotIndex, CONTENT_REGISTRY), {
      playCraftCues: true,
    });
  }

  purchaseLivery(liveryId: LiveryId, equipForPilot?: 0 | 1): boolean {
    return this.commitHangar(
      (save) => {
        const purchased = applyPurchaseLivery(save, liveryId);
        if (purchased === null) return null;
        if (equipForPilot === undefined) return purchased;
        return applyEquipLivery(purchased, equipForPilot, liveryId) ?? purchased;
      },
      {
        playCraftCues: true,
        afterCommit: (res) => {
          if (res.ok) this.syncRendererLiveries(res.squadron);
        },
      },
    );
  }

  equipLivery(pilot: 0 | 1, liveryId: LiveryId): void {
    this.commitHangar((save) => applyEquipLivery(save, pilot, liveryId), {
      afterCommit: (res) => {
        if (res.ok) {
          this.syncRendererLiveries(res.squadron);
          this.audio.playUi('ui_confirm');
        } else {
          this.audio.playUi('ui_error');
        }
      },
    });
  }

  armContract(contractId: ContractId | null): boolean {
    return this.commitHangar(
      (save) => {
        if (contractId === null) {
          if (save.contracts.armedId === null) return null;
          return { ...save, contracts: { ...save.contracts, armedId: null } };
        }
        return applyArmContract(save, contractId);
      },
      { playCraftCues: true },
    );
  }

  updateSettings(patch: Partial<UserSettingsSave>): void {
    const seq = ++this.settingsMutationSeq;
    const nextSettings: UserSettingsSave = { ...this.save.settings, ...patch };
    this.save = { ...this.save, settings: nextSettings };
    this.applySettingsToServices(nextSettings);
    this.pushSnapshot();
    const storage = this.storage;
    if (storage === null) return;
    void this.enqueueStorage('settings', async () => {
      const res = await storage.commitHangarMutation((s) => ({
        ...s,
        settings: { ...s.settings, ...patch },
      }));
      if (seq === this.settingsMutationSeq) {
        this.save = res.squadron;
        this.applySettingsToServices(res.squadron.settings);
      } else {
        this.save = { ...res.squadron, settings: this.save.settings };
      }
      this.pushSnapshot();
      return res;
    }).catch((err: unknown) => {
      const detail = err instanceof Error && err.message.length > 0 ? err.message : 'Storage write failed.';
      this.storageWarning = `Failed to save settings: ${detail}`;
      this.audio.playUi('ui_error');
      this.pushSnapshot();
    });
  }

  /**
   * Executes a Hangar mutation via transactional `commitHangarMutation(fn)` against durable
   * storage, publishing UI snapshot & confirmation cues only after the commit resolves.
   */
  private commitHangar(
    mutate: (save: SquadronSaveV2) => SquadronSaveV2 | null,
    opts?: {
      readonly playCraftCues?: boolean;
      readonly afterCommit?: (res: HangarMutationResult) => void;
    },
  ): boolean {
    const optimisticNext = mutate(this.save);
    const optimisticOk = optimisticNext !== null;
    const storage = this.storage;
    if (storage === null) {
      if (optimisticNext !== null) {
        this.save = optimisticNext;
        opts?.afterCommit?.({ ok: true, squadron: optimisticNext });
        if (opts?.playCraftCues) this.audio.playUi('ui_confirm');
        this.pushSnapshot();
      } else {
        opts?.afterCommit?.({ ok: false, squadron: this.save });
        if (opts?.playCraftCues) this.audio.playUi('ui_error');
      }
      return optimisticOk;
    }
    this.pendingHangarWrites += 1;
    const write = this.enqueueStorage('hangar', async () => {
      try {
        const res = await storage.commitHangarMutation(mutate);
        this.save = res.squadron;
        opts?.afterCommit?.(res);
        if (opts?.playCraftCues) {
          this.audio.playUi(res.ok ? 'ui_confirm' : 'ui_error');
        }
        this.pushSnapshot();
        return res;
      } finally {
        this.pendingHangarWrites -= 1;
      }
    }).then(
      () => undefined,
      (err: unknown) => {
        const detail = err instanceof Error && err.message.length > 0 ? err.message : 'Storage write failed.';
        this.storageWarning = `Failed to save Hangar changes: ${detail}`;
        this.audio.playUi('ui_error');
        this.pushSnapshot();
      },
    );
    this.hangarWriteQueue = write;
    return optimisticOk;
  }

  private applySettingsToServices(settings: UserSettingsSave): void {
    this.renderer?.setAccessibility(toRenderA11y(settings));
    this.inputPoller.setKeyBindings(settings.keyBindings);
    this.inputPoller.setDeadzone(settings.stickDeadzone);
    this.audio.setVolumes({
      master: settings.masterVolume,
      music: settings.musicVolume,
      sfx: settings.sfxVolume,
      muted: settings.muted,
    });
  }

  /* ------------------------------------------------------------------ */
  /* Debug API (Playwright / E2E)                                        */
  /* ------------------------------------------------------------------ */

  private createDebugApi(): FireSharkerDebugApi {
    return {
      runReplayJson: (json) => {
        const replay = decodeReplayJson(json);
        if (replay.simSchemaVersion !== SIM_SCHEMA_VERSION || replay.contentHash !== CONTENT_HASH) {
          return {
            ok: false,
            mismatchTick: 0,
            expectedHash: replay.finalStateHash,
            actualHash: 0,
            finalStateHash: replay.finalStateHash,
            tick: 0,
          };
        }
        const result = verifyReplay(
          replay,
          (world, p1Mask, p2Mask) =>
            stepWorld(world, p1Mask, p2Mask, CONTENT_REGISTRY, {
              alreadyUnlockedBlueprints: replay.alreadyUnlockedBlueprints ?? [],
              alreadyClearedBossIds: replay.alreadyClearedBossIds ?? [],
              maxSectorIndex: replay.finalSectorIndex,
            }),
          (file) => this.buildWorldFromHeader(file),
          (world, cmd) => applyRetrofitCommand(world, cmd, CONTENT_REGISTRY),
        );
        return {
          ok: result.ok,
          mismatchTick: result.mismatchTick,
          expectedHash: result.expectedHash,
          actualHash: result.actualHash,
          finalStateHash: replay.finalStateHash,
          tick: Math.floor(replay.inputs.length / 2),
          ...(result.reason !== undefined ? { reason: result.reason } : {}),
        };
      },
      getSnapshot: () => this.hudStore.getSnapshot(),
      getWorldState: () => this.world,
      getLatencyStats: () => this.hudStore.getSnapshot().latency,
      getCoverageStats: () => this.renderer?.getLastCoverageStats() ?? EMPTY_COVERAGE,
      getRenderDiagnostics: (): DebugRenderDiagnostics => {
        const activeSectorId =
          this.renderer?.currentSectorId ?? this.world?.timeline.sectorId ?? 'sec_1_emerald_foothills';
        let airBossVisibleSprites = 0;
        if (this.renderer !== null) {
          const l3 = this.renderer.getLayer('L3_AirUnits');
          const l3AirBoss = l3.children.find((c) => c.label === 'L3_AirBoss');
          const airBossSprites = l3AirBoss?.children.find((c) => c.label === 'airBoss');
          if (airBossSprites !== undefined && 'children' in airBossSprites) {
            airBossVisibleSprites = airBossSprites.children.filter((s) => s.visible).length;
          }
          return {
            ...this.renderer.getRenderDiagnostics(this.fps),
            activeSectorId,
            airBossVisibleSprites,
          };
        }
        return {
          canvasW: 0,
          canvasH: 0,
          requestedQuality: this.save.settings.graphicsQuality,
          effectiveQuality: this.save.settings.graphicsQuality === 'auto' ? 'high' : this.save.settings.graphicsQuality,
          displayScaleMode: this.save.settings.displayScaleMode,
          isSoftwareWebGL: false,
          shaderFallback: false,
          activeLights: 0,
          presentPassActive: false,
          fps: this.fps,
          atlasVramBytes: 0,
          totalVramBytes: 0,
          activeSectorId,
          airBossVisibleSprites: 0,
        };
      },
      startDirectCombat: (opts) => {
        const seed = opts?.seed ?? freshSeed();
        if (opts?.graphicsQuality !== undefined) {
          this.updateSettings({ graphicsQuality: opts.graphicsQuality });
        }
        const patchLoadout = (base: PilotLoadout): PilotLoadout => {
          const primaryWeaponId = opts?.weapon ?? base.primaryWeaponId;
          const rawSecondary = opts?.secondaryWeaponId !== undefined ? opts.secondaryWeaponId : base.secondaryWeaponId;
          const secondaryWeaponId = rawSecondary === primaryWeaponId ? null : rawSecondary;
          return {
            ...base,
            airframeId: opts?.airframeId ?? base.airframeId,
            primaryWeaponId,
            secondaryWeaponId,
          };
        };
        const p1 = patchLoadout(this.save.p1Loadout);
        const p2 = patchLoadout(this.save.p2Loadout);
        const directSectorIdx =
          opts?.sectorId !== undefined ? CONTENT_REGISTRY.sectorOrder.indexOf(opts.sectorId) : -1;
        this.launchSortie({
          mode: opts?.mode ?? 'solo',
          p1,
          p2,
          startWeaponLevel: opts?.startWeaponLevel ?? 1,
          seed,
          ...(opts?.sectorId !== undefined ? { sectorId: opts.sectorId } : {}),
          maxSectorIndex: opts?.maxSectorIndex ?? (directSectorIdx >= 0 ? directSectorIdx : 0),
          evolution: opts?.evolution ?? null,
          forceSecondaryUnlocked: opts?.secondaryWeaponId !== undefined && opts.secondaryWeaponId !== null,
        });
        if (opts?.liveryIds !== undefined) {
          this.renderer?.setLiveries(opts.liveryIds[0], opts.liveryIds[1]);
        }
        if (opts?.segmentIndex !== undefined && this.world !== null) {
          const sector = CONTENT_REGISTRY.sectors[this.world.timeline.sectorId];
          const seg = sector?.segments[opts.segmentIndex];
          if (sector && seg) {
            if (opts.segmentIndex !== 0) {
              this.replayTruncated = true;
            }
            this.world.timeline.segmentIndex = opts.segmentIndex;
            this.world.timeline.segmentKind = seg.kind;
            this.world.timeline.segmentTick = 0;
            this.world.timeline.isBossSegment = seg.kind === 'boss';
            this.world.timeline.scrollSpeedFx =
              seg.kind === 'fixed_set_piece'
                ? seg.scrollSpeedFx
                : seg.kind === 'elastic_transit'
                  ? seg.baseScrollSpeedFx
                  : 256;
            if (seg.kind === 'boss') {
              if (sector.bossId !== null && !this.world.boss.active) {
                spawnBoss(this.world, sector.bossId, CONTENT_REGISTRY);
              }
              this.lastBossActive = this.world.boss.active;
              this.playScreenMusic();
            }
            this.pushSnapshot();
          }
        }
      },
      forceSettleSector1ForTest: async (opts) => {
        const world = this.world;
        if (world === null || this.settling) return;
        this.loop.setPaused(true);
        // The forced kill is not in the input log, so the recording can no longer verify.
        this.replayTruncated = true;
        // Cap this Sector-1-only test settle helper at Sector 1 so clearing Colossus settles
        // cleanly to Victory Debrief instead of advancing into Sector 2's RetrofitOffer.
        this.currentMaxSectorIndex = 0;
        world.rules = { ...world.rules, maxSectorIndex: 0 };
        if (!world.boss.active && !world.boss.defeated && world.phase === 'Playing') {
          spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
        }
        const fullDismantle = opts?.fullDismantle ?? false;
        for (const slot of world.pools.enemies) {
          if (!slot.active || slot.bossPartId === null) continue;
          const isCore = slot.uid === world.boss.coreUid;
          if (isCore || fullDismantle) slot.hpSub = 0;
        }
        settleBossOutcome(world, CONTENT_REGISTRY, this.runStartUnlockedBlueprints, this.runStartClearedBossIds);
        this.lastPhase = world.phase;
        this.pushSnapshot();
        for (let i = 0; i < 2 * SECTOR_CLEAR_GRACE_SAFE_STEPS && world.phase !== 'Victory' && world.phase !== 'GameOver'; i++) {
          this.stepWorldOnce(world, 0, 0);
        }
        if (world.phase === 'Victory' || world.phase === 'GameOver') {
          await this.handleSortieEnd(world.phase === 'Victory' ? 'victory' : 'game_over');
        }
      },
      seedSaveForTest: async (patch, opts) => {
        await this.flushPendingStorage().catch(() => undefined);
        const nextSave: SquadronSaveV2 = {
          ...this.save,
          ...patch,
          updatedAtIso: patch.updatedAtIso ?? new Date().toISOString(),
        };
        const storage = this.storage;
        if (storage === null) {
          this.save = nextSave;
          this.syncRendererLiveries(this.save);
          this.pushSnapshot();
          return;
        }
        await this.enqueueStorage('hangar', async () => {
          await storage.saveSquadron(nextSave);
          this.save = nextSave;
          if (opts?.seedCheckpointSectorId !== undefined) {
            const cpSectorId = opts.seedCheckpointSectorId;
            const cpSectorIndex = Math.max(0, CONTENT_REGISTRY.sectorOrder.indexOf(cpSectorId));
            const cpRunId = `test_cp_${cpSectorId}`;
            const p1Resolved = resolvePlayerLoadout(nextSave.p1Loadout, CONTENT_REGISTRY, {
              secondaryUnlocked: nextSave.secondaryHardpointUnlocked,
              weaponMastery: nextSave.weaponMastery,
            });
            const cpRules: RunRules = {
              ...DEFAULT_RUN_RULES,
              kind: 'campaign',
              startSectorIndex: cpSectorIndex,
              maxSectorIndex: Math.max(cpSectorIndex, CONTENT_REGISTRY.sectorOrder.length - 1),
            };
            const cpSpec: LaunchRunSpec = {
              rules: cpRules,
              seed: 0x1055,
              mode: 'solo',
              sectorStart: cpSectorId,
              startWeaponLevel: 2,
              initialAutofire: [false, false],
              p1Loadout: p1Resolved,
              p2Loadout: null,
              ownedBlueprints: [...nextSave.unlockedBlueprints],
              alreadyClearedBossIds: [...nextSave.clearedBossIds],
              initialRerolls: rerollsForRank(nextSave.squadronRank),
            };
            const cpWorld = buildWorldFromLaunchSpec(cpSpec, CONTENT_REGISTRY, CONTENT_HASH);
            const checkpoint: RunCheckpointV2 = {
              schemaVersion: 2,
              ownerRunId: cpRunId,
              runId: cpRunId,
              savedAtIso: nextSave.updatedAtIso,
              simSchemaVersion: SIM_SCHEMA_VERSION,
              contentHash: CONTENT_HASH,
              paidThroughSector: cpSectorIndex,
              mode: 'solo',
              nextSectorId: cpSectorId,
              seed: cpSpec.seed,
              launchSpec: cpSpec,
              p1LoadoutSnapshot: p1Resolved,
              p2LoadoutSnapshot: null,
              worldSnapshot: serializeWorldState(cpWorld),
              inputLog: [],
              retrofitCommands: [],
              bankedRewards: EMPTY_REWARDS,
              maxSectorIndex: cpRules.maxSectorIndex,
            };
            const res = await storage.commitSectorCheckpoint({
              kind: 'checkpoint',
              checkpoint,
              squadron: nextSave,
            });
            this.save = res.squadron;
            if (res.ok) {
              this.checkpoint = checkpoint;
            }
          }
        });
        this.applySettingsToServices(this.save.settings);
        this.syncRendererLiveries(this.save);
        this.pushSnapshot();
      },
      getPersistedSaveForTest: async () => {
        await this.flushPendingStorage().catch(() => undefined);
        return this.storage !== null ? this.storage.loadSquadron() : this.save;
      },
      dispatchTestKey: (code, down) => {
        if (down) this.inputPoller.onKeyDown(code);
        else this.inputPoller.onKeyUp(code);
      },
    };
  }

  private buildWorldFromHeader(header: ReplayHeader): WorldState {
    return buildWorldFromLaunchSpec(launchSpecFromReplayHeader(header), CONTENT_REGISTRY, header.contentHash);
  }

  /* ------------------------------------------------------------------ */
  /* HUD snapshot                                                        */
  /* ------------------------------------------------------------------ */

  private pilotHud(p: WorldState['players'][number], maxWeaponLevel: WeaponLevel): PilotHudSnapshot {
    const loadout = p.loadout;
    const activePrimary = p.activeWeaponSlot === 0;
    const activeWeaponId = activePrimary ? loadout.primaryWeaponId : (loadout.secondaryWeaponId ?? loadout.primaryWeaponId);
    const activeEvolutionId = activePrimary ? loadout.primaryEvolutionId : loadout.secondaryEvolutionId;
    return {
      pilot: p.pilot,
      active: p.active,
      status: p.status,
      airframeId: loadout.airframeId,
      lives: p.lives,
      bombs: p.bombs,
      maxBombs: loadout.maxBombs,
      shieldCharges: p.shieldCharges,
      maxShieldCharges: loadout.maxShieldCharges,
      capacitorPercent: computeGaugePercent(p.capacitorGauge),
      bombFragmentPercent: computeGaugePercent(p.bombFragmentGauge),
      capacitorLockoutTicks: p.capacitorLockoutTicks,
      chargeMintCooldownTicks: p.chargeMintCooldownTicks,
      activeWeaponId,
      activeEvolutionId,
      secondaryWeaponId: loadout.secondaryWeaponId,
      weaponLevel: p.weaponLevel,
      maxWeaponLevel,
      pProgress: p.pProgress,
      swapRampTicksRemaining: p.swapRampTicksRemaining,
      avionicsCooldownRemaining: p.avionicsCooldownRemaining,
      autofireEnabled: p.autofireEnabled,
      retrofits: [...p.retrofits],
      boons: p.boons.map((b) => ({ ...b })),
      build: createEmptyPilotBuildHud(),
      beaconRemainingTicks: p.beacon.remainingTicks,
      beaconTouched: p.beacon.touchedByPartner,
      stats: { ...p.stats },
    };
  }

  private bossHud(world: WorldState | null): BossHudSnapshot {
    if (world === null) return emptyBossHud();
    const boss = world.boss;
    const bossDef = boss.bossId === null ? null : CONTENT_REGISTRY.bosses[boss.bossId];
    const activeSlotsByPart = new Map<BossPartId, { hpSub: number; maxHpSub: number }>();
    for (const slot of world.pools.enemies) {
      if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
      activeSlotsByPart.set(slot.bossPartId, { hpSub: slot.hpSub, maxHpSub: slot.maxHpSub });
    }

    const parts: BossPartHudEntry[] = [];
    const aliveNonCoreByGroup = new Set<number>();
    const hardpointsAlive: boolean[] = [];
    let aliveHardpoints = 0;

    if (bossDef !== null && boss.active) {
      for (const part of bossDef.parts) {
        const live = activeSlotsByPart.get(part.id);
        const dormant = live === undefined && (part.activeFromPhase ?? 0) > boss.phaseIndex;
        const state: BossPartHudEntry['state'] = live !== undefined ? 'alive' : dormant ? 'dormant' : 'destroyed';
        const hpPct =
          live !== undefined && live.maxHpSub > 0
            ? Math.max(0, Math.min(100, Math.floor((live.hpSub * 100) / live.maxHpSub)))
            : 0;
        parts.push({
          id: part.id,
          label: bossPartShortLabel(part.id),
          role: part.role,
          armorGroup: part.armorGroup,
          hpPct,
          state,
          activeFromPhase: part.activeFromPhase ?? 0,
        });
        if (part.role !== 'core') {
          const isAlive = state === 'alive';
          hardpointsAlive.push(isAlive);
          if (isAlive) {
            aliveHardpoints += 1;
            aliveNonCoreByGroup.add(part.armorGroup);
          }
        }
      }
    }

    const cores: BossCoreHudEntry[] = [];
    for (const entry of parts) {
      if (entry.role !== 'core') continue;
      cores.push({
        id: entry.id,
        hpPct: entry.hpPct,
        armorActive: aliveNonCoreByGroup.has(entry.armorGroup),
      });
    }

    return {
      active: boss.active,
      bossId: boss.bossId,
      coreHpSub: boss.coreHpSub,
      coreMaxHpSub: boss.coreMaxHpSub,
      aliveHardpoints,
      totalHardpoints: boss.totalHardpoints,
      hardpointsAlive,
      parts,
      cores,
      armorActive: boss.active && aliveHardpoints > 0,
      phaseIndex: boss.phaseIndex,
      elapsedTicks: boss.elapsedTicks,
      timeoutTicks: bossDef?.timeoutTicks ?? SECTOR1_BOSS_TIMEOUT_TICKS,
      warningBannerTicks: this.bossWarningTicks,
    };
  }

  private budgetHud(loadout: PilotLoadout): PowerBudgetReadout {
    return computeLoadoutPowerBudget(
      resolvePlayerLoadout(loadout, CONTENT_REGISTRY, {
        secondaryUnlocked: this.save.secondaryHardpointUnlocked,
        weaponMastery: this.save.weaponMastery,
      }),
    );
  }

  private buildSnapshot(): HudSnapshot {
    const world = this.world;
    const latency = this.latencySamples.slice().sort((a, b) => a - b);
    const p95Ms = latency.length === 0 ? 0 : at(latency, Math.max(0, Math.ceil(latency.length * 0.95) - 1));
    const latencyProbe: LatencyProbeSnapshot = {
      enabled: this.latencyProbeEnabled,
      markerEnabled: this.latencyMarkerEnabled,
      lastInputToStepMs: this.latencyProbeEnabled ? this.lastInputToStepMs : 0,
      p95Frames: this.latencyProbeEnabled ? p95Ms / (1000 / 60) : 0,
      sampleCount: this.latencyProbeEnabled ? latency.length : 0,
      markerFlash: this.latencyMarkerEnabled && (this.pendingInputFrame || this.markerFlashTicks > 0),
    };
    const retrofit = world?.retrofitOffer ?? null;
    const sharedRerolls = retrofit?.sharedRerollsRemaining ?? 0;
    const maxWeaponLevel = world?.rules.maxWeaponLevel ?? 4;
    return {
      screen: this.screen,
      phase: world?.phase ?? 'Playing',
      paused: this.paused,
      mode: world?.mode ?? (this.save.coopModeEnabled ? 'coop' : 'solo'),
      sectorId: world?.timeline.sectorId ?? (CONTENT_REGISTRY.sectorOrder[0] ?? 'sec_1_emerald_foothills'),
      sectorIndex: world?.timeline.sectorIndex ?? 0,
      tick: world?.tick ?? 0,
      score: world?.economy.score ?? 0,
      medalChainBps: world?.economy.medalChainBps ?? 0,
      sortieMultiplierBps:
        world === null
          ? 10_000
          : computeSortieMultiplierBps(
              world.economy.medalChainBps,
              world.economy.grazeMomentumBps,
              world.economy.shatterDebtBps,
              Math.max(
                world.rules.sortieMultCapBps,
                getThreatRankDef(world.rules.threatRank).sortieMultCapBps,
              ),
            ),
      rawMedals: world?.economy.rawMedalsCollected ?? 0,
      extendsAwarded: world?.economy.extendsAwarded ?? 0,
      currentSectorSalvage: world?.economy.currentSectorSalvage ?? 0,
      pilots:
        world === null
          ? [
              { ...createEmptyPilotHud(0), airframeId: 'chassis_balanced' },
              { ...createEmptyPilotHud(1), airframeId: 'chassis_balanced' },
            ]
          : [this.pilotHud(at(world.players, 0), maxWeaponLevel), this.pilotHud(at(world.players, 1), maxWeaponLevel)],
      boss: this.bossHud(world),
      retrofitOffer: {
        active: retrofit?.active ?? false,
        pickIndex: retrofit?.pickIndex ?? 0,
        pendingDrafts: retrofit?.pendingDrafts ?? 0,
        draftTotal: retrofit?.draftTotal ?? 0,
        options: [[...(retrofit?.options[0] ?? [])], [...(retrofit?.options[1] ?? [])]],
        confirmed: [retrofit?.confirmed[0] ?? false, retrofit?.confirmed[1] ?? false],
        rerollsRemaining: [sharedRerolls, sharedRerolls],
        chosen: [retrofit?.chosen[0] ?? null, retrofit?.chosen[1] ?? null],
      },
      draftOffer: createEmptyDraftOfferHud(),
      banner: null,
      debrief: this.debrief,
      save: this.save,
      saveV3: createDefaultSquadronSaveV3(this.save.settings),
      mirrorNodes: buildMirrorHudNodes(createDefaultSquadronSaveV3(this.save.settings)),
      sortieSelection: this.activeSortieSelection,
      hasResumableCheckpoint: this.checkpoint !== null,
      checkpointSectorId: this.checkpoint?.nextSectorId ?? null,
      tabLockConflict: this.tabLockConflict,
      storageWarning: this.storageWarning,
      audioUnlocked: this.audioUnlocked,
      coopInputStatus: this.coopInputStatus,
      showF3Overlay: this.showF3Overlay,
      vfxCoveragePx: this.vfxCoveragePx,
      vfxCoveragePct: this.vfxCoveragePct,
      fps: this.fps,
      latency: latencyProbe,
      alertBanner: this.alertBanner,
      p1Budget: this.budgetHud(this.save.p1Loadout),
      p2Budget: this.budgetHud(this.save.p2Loadout),
      hangarFocusTarget: this.hangarFocusTarget,
    };
  }

  private pushSnapshot(): void {
    this.hudStore.setSnapshot(this.buildSnapshot());
  }

  submitDraftPick(pilot: 0 | 1, action: RetrofitCommandAction): void {
    this.submitRetrofitAction(pilot, action);
  }

  upgradeMirrorNode(_nodeId: MirrorNodeId): boolean {
    return false;
  }

  setLoadout(pilot: 0 | 1, patch: Partial<PilotLoadoutV3>): void {
    this.updatePilotLoadout(pilot, patch);
  }

  clearContract(): void {
    this.armContract(null);
  }
}
