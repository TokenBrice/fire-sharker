// Fire Sharker v0.1 — React 19 external HUD & app-screen store (`useSyncExternalStore`).
//
// Zero gameplay mutations here: `GameController` pushes immutable snapshots on
// state transitions / throttled HUD intervals (20–30 Hz), and React views subscribe
// cleanly without touching PixiJS, AudioWorklet, or mutable WorldState.
import type {
  ActiveBoonEntry,
  ActiveHammerEntry,
  AirframeId,
  BlueprintId,
  BossId,
  BossPartId,
  ContractId,
  DraftKind,
  DraftOption,
  EvolutionId,
  LiveryId,
  MirrorNodeId,
  ModuleId,
  ModuleSlot,
  ModuleTier,
  RetrofitId,
  SectorId,
  SponsorId,
  UiCueType,
  WeaponId,
  WeaponLevel,
} from '@content/types';
import { MIRROR_NODES, MIRROR_NODE_ORDER, getMirrorNodeCost } from '@content/mirror';
import type {
  BankedRunRewards,
  PilotLoadout,
  PilotLoadoutV3,
  RetrofitCommandAction,
  RunMode,
  SquadronSaveV2,
  SquadronSaveV3,
  UserSettingsSave,
} from '@content/saveTypes';
import type { PilotStatus, RunPhase } from '@sim/state/world';
import { BASE_MAX_BOMBS, BASE_STARTING_BOMBS, BPS_ONE, GAUGE_FULL, OVERCHARGE_SURPLUS_P_INTERVAL } from '@sim/constants';

export type { UiCueType } from '@content/types';

export type AppScreen = 'title' | 'hangar' | 'combat';

export type CampaignMode = 'core' | 'classic';

export type SortieSelection =
  | { readonly kind: 'campaign'; readonly threatRank: 0 | 1 | 2 | 3 | 4 | 5 }
  | { readonly kind: 'drop_in'; readonly act: 2 | 3 }
  | { readonly kind: 'boss_practice'; readonly bossId: BossId; readonly phase: 1 | 2 | 3; readonly weaponLevel: WeaponLevel };

export const DEFAULT_SORTIE_SELECTION: SortieSelection = { kind: 'campaign', threatRank: 0 };

export interface PilotHudSnapshot {
  readonly pilot: 0 | 1;
  readonly active: boolean;
  readonly status: PilotStatus;
  /** Active sortie airframe for this pilot (never stale Hangar save). */
  readonly airframeId?: AirframeId;
  readonly lives: number;
  readonly bombs: number;
  readonly maxBombs: number;
  readonly shieldCharges: number;
  readonly maxShieldCharges: number;
  /** 0..100 integer percent */
  readonly capacitorPercent: number;
  /** 0..100 integer percent */
  readonly bombFragmentPercent: number;
  readonly capacitorLockoutTicks: number;
  readonly chargeMintCooldownTicks: number;
  /** Active sortie's effective min shield-mint cooldown ticks (honors Boss Practice / Purist rules). */
  readonly minChargeRechargeTicks?: number;
  readonly activeWeaponId: WeaponId;
  /** Active sortie's primary weapon ID (reflects Flight Deck launch override, never stale Hangar save). */
  readonly primaryWeaponId?: WeaponId;
  /** Active weapon slot (0 = primary, 1 = secondary). */
  readonly activeWeaponSlot?: 0 | 1;
  readonly activeEvolutionId: EvolutionId | null;
  readonly secondaryWeaponId: WeaponId | null;
  readonly weaponLevel: WeaponLevel;
  readonly maxWeaponLevel: WeaponLevel;
  readonly pProgress: number;
  readonly swapRampTicksRemaining: number;
  readonly avionicsCooldownRemaining: number;
  readonly autofireEnabled: boolean;
  /** Live v0.6 Precision Dodge flag (`(p.prevInputMask & INPUT_BIT.FOCUS) !== 0`). */
  readonly focusHeld?: boolean;
  readonly retrofits: readonly RetrofitId[];
  /** Active v0.4 Sponsor Boons & Duos owned by this pilot. */
  readonly boons: readonly ActiveBoonEntry[];
  /** Compact v0.4 HUD build summary (Hammers, Sponsor counts, Lv 6 Pom bar, S5 chill/wind). */
  readonly build: PilotBuildHudSummary;
  readonly beaconRemainingTicks: number;
  readonly beaconTouched: boolean;
  readonly stats: {
    readonly grazes: number;
    readonly kills: number;
    readonly shatters: number;
    readonly deaths: number;
    readonly bombsUsed: number;
    readonly deathbombs: number;
  };
}

export interface BossPartHudEntry {
  readonly id: BossPartId;
  readonly label: string;
  readonly role: 'core' | 'turret' | 'hardpoint';
  readonly armorGroup: number;
  readonly hpPct: number;
  readonly state: 'alive' | 'destroyed' | 'dormant';
  /** 0-based phase index when this part activates (e.g. `1` = Phase 2 staged pods). */
  readonly activeFromPhase?: number;
}

export interface BossCoreHudEntry {
  readonly id: BossPartId;
  readonly hpPct: number;
  readonly armorActive: boolean;
}

export interface BossHudSnapshot {
  readonly active: boolean;
  readonly bossId: BossId | null;
  readonly coreHpSub: number;
  readonly coreMaxHpSub: number;
  readonly aliveHardpoints: number;
  readonly totalHardpoints: number;
  /**
   * Optional per-turret liveness in FL, FR, RL, RR order. When omitted the HUD lights
   * the first `aliveHardpoints` pips (count-accurate, position-approximate).
   */
  readonly hardpointsAlive?: readonly boolean[];
  readonly parts: readonly BossPartHudEntry[];
  readonly cores: readonly BossCoreHudEntry[];
  readonly armorActive: boolean;
  readonly phaseIndex: number;
  readonly elapsedTicks: number;
  readonly timeoutTicks: number;
  readonly warningBannerTicks: number;
}

export interface RetrofitOfferHudSnapshot {
  readonly active: boolean;
  readonly pickIndex: number;
  readonly pendingDrafts: number;
  readonly draftTotal: number;
  readonly options: readonly [readonly RetrofitId[], readonly RetrofitId[]];
  readonly confirmed: readonly [boolean, boolean];
  readonly rerollsRemaining: readonly [number, number];
  readonly chosen: readonly [RetrofitId | null, RetrofitId | null];
}

export type HangarTabId = 'loadout' | 'tech_tree' | 'squadron';

export interface HangarDeepLink {
  readonly tab?: HangarTabId;
  readonly focusId?: string;
}

export interface DebriefSummarySnapshot {
  readonly outcome: 'victory' | 'game_over' | 'abort';
  readonly mode: RunMode;
  readonly tick: number;
  readonly score: number;
  readonly finalStateHash: number;
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly bossFullDismantled: boolean;
  readonly sectorNoHit: boolean;
  readonly rewards: BankedRunRewards;
  readonly hasReplay: boolean;
  readonly sortieSelection?: SortieSelection;
  readonly trueClear?: boolean;
  readonly completedContracts?: readonly ContractId[];
  readonly sectorId?: SectorId;
  readonly sectorIndex?: number;
  readonly kills?: number;
  readonly grazes?: number;
  readonly maxMedalChainBps?: number;
  readonly peakWeaponLevel?: WeaponLevel;
  readonly retrofitsTaken?: readonly RetrofitId[];
  readonly boonsTaken?: readonly ActiveBoonEntry[];
  readonly hammersTaken?: readonly ActiveHammerEntry[];
  readonly contractSalvageBonus?: number;
}

/* ------------------------------------------------------------------ */
/* Frozen v0.4 App <-> UI Contracts (WT3A & WT3B code against these)   */
/* ------------------------------------------------------------------ */

export type HudBannerKind = 'sector_start' | 'miniboss_caution' | 'boss_warning' | 'boss_phase' | 'sector_clear';

export interface HudBannerSnapshot {
  readonly kind: HudBannerKind;
  readonly headline: string;
  readonly subtitle?: string;
  readonly ticksRemaining: number;
  readonly totalTicks: number;
  /** Accessible audio-alert caption (e.g. '[KLAXON]', '[CHIME]', '[FANFARE]'). */
  readonly audioCaption?: string;
}

export interface DraftOfferHudSnapshot {
  readonly active: boolean;
  readonly draftKind: DraftKind;
  readonly isBossDraft?: boolean;
  readonly pickIndex: number;
  readonly pendingQueue: readonly DraftKind[];
  readonly draftTotal: number;
  readonly sharedRerollsRemaining: number;
  readonly options: readonly [readonly DraftOption[], readonly DraftOption[]];
  readonly confirmed: readonly [boolean, boolean];
  readonly rerollCounts: readonly [number, number];
  readonly chosen: readonly [DraftOption | null, DraftOption | null];
}

export interface MirrorHudNode {
  readonly id: MirrorNodeId;
  readonly name: string;
  readonly shortName: string;
  readonly description: string;
  readonly rank: number;
  readonly maxRank: number;
  readonly nextCost: number | null;
  readonly canAfford: boolean;
  readonly rankSummaries: readonly string[];
}

export interface PilotBuildHudSummary {
  /** Active Weapon Hammers (at most 2 per weapon: Hammer #1 + Hammer #2). */
  readonly hammers: readonly ActiveHammerEntry[];
  /** Count of owned Boons per Sponsor for compact HUD pips. */
  readonly sponsorCounts: Readonly<Partial<Record<SponsorId, number>>>;
  readonly totalBoons: number;
  /** Surplus P icons collected at Lv 6 toward next Pom Overcharge (0..2). */
  readonly surplusPCount: number;
  readonly surplusPTarget: number;
  readonly chilled: boolean;
  readonly chillTicks: number;
  readonly windDir: -1 | 0 | 1;
}

export type HangarTabIdV3 = 'loadout' | 'tech_tree' | 'squadron';

export interface HangarDeepLinkV3 {
  readonly tab?: HangarTabIdV3;
  readonly focusId?: string;
}

export type SortieSelectionV3 =
  | { readonly kind: 'campaign'; readonly threatRank: 0 | 1 | 2 | 3 | 4 | 5 }
  | { readonly kind: 'drop_in'; readonly act: 2 | 3 }
  | { readonly kind: 'boss_practice'; readonly bossId: BossId; readonly phase: 1 | 2 | 3; readonly weaponLevel: WeaponLevel };

export type V3SaveHudSnapshot = SquadronSaveV3;

/** Complete frozen v0.4 GameActions interface consumed by WT3A (controller) & WT3B (UI). */
export interface V04GameActions {
  // Sortie & checkpoint lifecycle
  startSortie(opts?: {
    readonly mode?: RunMode;
    readonly p1PrimaryWeapon?: WeaponId;
    readonly startWeaponLevel?: WeaponLevel;
    readonly sortie?: SortieSelectionV3;
  }): void;
  resumeCheckpoint(): void;
  discardCheckpoint(): void;
  restartSortie(): void;
  abortToHangar(): void;
  // Navigation & pause
  openHangar(target?: HangarDeepLinkV3): void;
  openTitle(): void;
  setPaused(paused: boolean): void;
  // In-run Hades Draft
  submitDraftPick(pilot: 0 | 1, action: RetrofitCommandAction): void;
  // 3-Tab Mirror Hangar mutations
  upgradeMirrorNode(nodeId: MirrorNodeId): boolean;
  unlockAirframe(airframeId: AirframeId, equipForPilot?: 0 | 1): boolean;
  setLoadout(pilot: 0 | 1, patch: Partial<PilotLoadoutV3>): void;
  armContract(contractId: ContractId): boolean;
  clearContract(): void;
  purchaseLivery(liveryId: LiveryId, equipForPilot?: 0 | 1): boolean;
  equipLivery(pilot: 0 | 1, liveryId: LiveryId): void;
  // Replay, audio, display, settings & co-op
  exportReplayJson(): string | null;
  downloadReplay(): void;
  toggleFullscreen(): void;
  unlockAudio(): void;
  setCoopMode(enabled: boolean): void;
  swapCoopInputSources(): void;
  updateSettings(patch: Partial<UserSettingsSave>): void;
  playUiCue(cue: UiCueType): void;
  setCampaignMode?(mode: CampaignMode): void;
  importClassicRom?(bytes: Uint8Array): Promise<boolean>;
  removeClassicRom?(): Promise<void>;
}

export interface CoopInputBannerState {
  readonly valid: boolean;
  readonly reason: 'ok' | 'shared_keyboard_unsupported' | 'missing_p2_source';
  readonly p1Source: string;
  readonly p2Source: string | null;
}

export interface LatencyProbeSnapshot {
  readonly enabled: boolean;
  readonly markerEnabled: boolean;
  readonly lastInputToStepMs: number;
  readonly p95Frames: number;
  readonly sampleCount: number;
  readonly markerFlash: boolean;
}

export interface PowerBudgetReadout {
  readonly dpsBonusBps: number;
  readonly maxDpsBonusBps: number;
  readonly capacitorBonusBps: number;
  readonly maxCapacitorBonusBps: number;
  readonly maxShieldCharges: number;
  readonly hasDrawbackPrototype: boolean;
}

export interface HudSnapshot {
  readonly screen: AppScreen;
  readonly phase: RunPhase;
  readonly paused: boolean;
  readonly mode: RunMode;
  readonly sectorId: SectorId;
  readonly sectorIndex: number;
  /** Resolved display name for the active sector (supports both Core 6-sector and Classic 10-stage). */
  readonly sectorName?: string;
  /** Resolved Act index (1..3) for the active sector from the active run registry. */
  readonly sectorActIndex?: 1 | 2 | 3;
  /** Resolved Act Salvage multiplier in bps (e.g. 10_000 / 13_000 / 16_000) from the active run registry. */
  readonly sectorActSalvageBps?: number;
  /** Resolved display name for the resumable checkpoint sector (when available). */
  readonly checkpointSectorName?: string | null;
  readonly tick: number;
  readonly score: number;
  readonly medalChainBps: number;
  readonly sortieMultiplierBps: number;
  readonly rawMedals: number;
  readonly extendsAwarded: number;
  readonly currentSectorSalvage: number;
  readonly pilots: readonly [PilotHudSnapshot, PilotHudSnapshot];
  readonly boss: BossHudSnapshot;
  readonly retrofitOffer: RetrofitOfferHudSnapshot;
  /** Canonical v0.4 Hades Draft offer (Hammers, Sponsor Boons & Duos). */
  readonly draftOffer: DraftOfferHudSnapshot;
  /** Canonical v0.4 non-blocking arcade presentation banner snapshot. */
  readonly banner: HudBannerSnapshot | null;
  readonly debrief: DebriefSummarySnapshot | null;
  readonly save: SquadronSaveV2;
  /** Canonical v0.4 single-currency Mirror of Night save snapshot. */
  readonly saveV3: SquadronSaveV3;
  /** Pre-computed Mirror of Night Tech Tree nodes for the 3-Tab Hangar. */
  readonly mirrorNodes: readonly MirrorHudNode[];
  readonly sortieSelection: SortieSelection;
  readonly hasResumableCheckpoint: boolean;
  /** True when any non-settled checkpoint exists in storage (even if its Classic ROM is not loaded). */
  readonly hasDiscardableCheckpoint?: boolean;
  readonly checkpointSectorId: SectorId | null;
  readonly hasRetiredLegacyCheckpoint?: boolean;
  readonly tabLockConflict: boolean;
  readonly storageWarning: string | null;
  readonly audioUnlocked: boolean;
  readonly coopInputStatus: CoopInputBannerState;
  readonly showF3Overlay: boolean;
  readonly vfxCoveragePx: number;
  readonly vfxCoveragePct: number;
  readonly fps: number;
  readonly latency: LatencyProbeSnapshot;
  readonly alertBanner: string | null;
  readonly p1Budget: PowerBudgetReadout;
  readonly p2Budget: PowerBudgetReadout;
  readonly hangarFocusTarget?: HangarDeepLink | null;
  readonly campaignMode?: CampaignMode;
  readonly classicRomReady?: boolean;
  readonly classicRomTitle?: string | null;
  readonly classicRomStageCount?: number;
  readonly classicRomSpawnCount?: number;
  readonly classicRomError?: string | null;
}

export interface GameActions {
  startSortie(opts?: {
    mode?: RunMode;
    p1PrimaryWeapon?: WeaponId;
    startWeaponLevel?: WeaponLevel;
    sortie?: SortieSelection;
  }): void;
  resumeCheckpoint(): void;
  discardCheckpoint(): void;
  openHangar(target?: HangarDeepLink): void;
  openTitle(): void;
  setPaused(paused: boolean): void;
  restartSortie(): void;
  abortToHangar(): void;
  submitRetrofitAction(pilot: 0 | 1, action: RetrofitCommandAction): void;
  /** Canonical v0.4 Hades Draft command action. */
  submitDraftPick(pilot: 0 | 1, action: RetrofitCommandAction): void;
  /** Canonical v0.4 Mirror of Night node upgrade. */
  upgradeMirrorNode(nodeId: MirrorNodeId): boolean;
  /** Canonical v0.4 lean pilot loadout patch (airframe, primary, secondary). */
  setLoadout(pilot: 0 | 1, patch: Partial<PilotLoadoutV3>): void;
  /** Canonical v0.4 free contract unarm action. */
  clearContract(): void;
  exportReplayJson(): string | null;
  downloadReplay(): void;
  toggleFullscreen(): void;
  unlockAudio(): void;
  setCoopMode(enabled: boolean): void;
  swapCoopInputSources(): void;
  updatePilotLoadout(pilot: 0 | 1, patch: Partial<PilotLoadout>): void;
  equipModule(pilot: 0 | 1, slot: ModuleSlot, moduleId: ModuleId | null, tier?: ModuleTier): void;
  craftEvolution(evolutionId: EvolutionId, equipForPilot?: 0 | 1): boolean;
  craftModuleTier(moduleId: ModuleId, tier: ModuleTier, equipForPilot?: 0 | 1): boolean;
  unlockBlueprintWithFragments(blueprintId: BlueprintId): boolean;
  unlockAirframe(airframeId: AirframeId, equipForPilot?: 0 | 1): boolean;
  selectAirframe(pilot: 0 | 1, airframeId: AirframeId): void;
  unlockMasteryNode(weaponId: WeaponId, nodeIndex: number): boolean;
  savePreset(slotIndex: number, name?: string, pilot?: 0 | 1): boolean;
  applyPreset(slotIndex: number, pilot: 0 | 1): boolean;
  purchaseLivery(liveryId: LiveryId, equipForPilot?: 0 | 1): boolean;
  equipLivery(pilot: 0 | 1, liveryId: LiveryId): void;
  armContract(contractId: ContractId | null): boolean;
  updateSettings(patch: Partial<UserSettingsSave>): void;
  playUiCue(cue: UiCueType): void;
  setCampaignMode?(mode: CampaignMode): void;
  importClassicRom?(bytes: Uint8Array): Promise<boolean>;
  removeClassicRom?(): Promise<void>;
}

/** Concrete `GameController.actions` contract where Classic ROM actions are always bound. */
export type ControllerGameActions = GameActions & {
  setCampaignMode(mode: CampaignMode): void;
  importClassicRom(bytes: Uint8Array): Promise<boolean>;
  removeClassicRom(): Promise<void>;
};

export function createEmptyPilotBuildHud(): PilotBuildHudSummary {
  return {
    hammers: [],
    sponsorCounts: {},
    totalBoons: 0,
    surplusPCount: 0,
    surplusPTarget: OVERCHARGE_SURPLUS_P_INTERVAL,
    chilled: false,
    chillTicks: 0,
    windDir: 0,
  };
}

export function createEmptyDraftOfferHud(): DraftOfferHudSnapshot {
  return {
    active: false,
    draftKind: 'boon',
    isBossDraft: false,
    pickIndex: 0,
    pendingQueue: [],
    draftTotal: 0,
    sharedRerollsRemaining: 0,
    options: [[], []],
    confirmed: [false, false],
    rerollCounts: [0, 0],
    chosen: [null, null],
  };
}

export function buildMirrorHudNodes(save: SquadronSaveV3): readonly MirrorHudNode[] {
  return MIRROR_NODE_ORDER.map((id) => {
    const def = MIRROR_NODES[id];
    const rank = Math.max(0, Math.min(def.maxRank, save.mirrorRanks[id] ?? 0));
    const nextCost = getMirrorNodeCost(id, rank);
    return {
      id,
      name: def.name,
      shortName: def.shortName,
      description: def.description,
      rank,
      maxRank: def.maxRank,
      nextCost,
      canAfford: nextCost !== null && save.salvage >= nextCost,
      rankSummaries: def.rankSummaries,
    };
  });
}

export function createEmptyPilotHud(pilot: 0 | 1): PilotHudSnapshot {
  return {
    pilot,
    active: pilot === 0,
    status: pilot === 0 ? 'Alive' : 'SittingOut',
    lives: 3,
    bombs: BASE_STARTING_BOMBS,
    maxBombs: BASE_MAX_BOMBS,
    shieldCharges: 1,
    maxShieldCharges: 1,
    capacitorPercent: 0,
    bombFragmentPercent: 0,
    capacitorLockoutTicks: 0,
    chargeMintCooldownTicks: 0,
    activeWeaponId: 'wpn_spread',
    activeEvolutionId: null,
    secondaryWeaponId: null,
    weaponLevel: 1,
    maxWeaponLevel: 6,
    pProgress: 0,
    swapRampTicksRemaining: 0,
    avionicsCooldownRemaining: 0,
    autofireEnabled: false,
    retrofits: [],
    boons: [],
    build: createEmptyPilotBuildHud(),
    beaconRemainingTicks: 0,
    beaconTouched: false,
    stats: { grazes: 0, kills: 0, shatters: 0, deaths: 0, bombsUsed: 0, deathbombs: 0 },
  };
}

export function computeGaugePercent(gauge: number): number {
  if (gauge <= 0) return 0;
  if (gauge >= GAUGE_FULL) return 100;
  return Math.floor((gauge * 100) / GAUGE_FULL);
}

/** Integer bomb-fragment percent 0..100 (strictly 0 when `maxBombs <= 0`, e.g. Volt-Seeker NO BOMB BAY). */
export function computeBombFragmentPercent(gauge: number, maxBombs: number): number {
  if (maxBombs <= 0) return 0;
  return computeGaugePercent(gauge);
}

export function computeSortieMultiplierBps(
  medalChainBps: number,
  grazeMomentumBps: number,
  shatterDebtBps: number,
  capBps = 30_000,
): number {
  const raw = BPS_ONE + medalChainBps + grazeMomentumBps - shatterDebtBps;
  if (raw < BPS_ONE) return BPS_ONE;
  if (raw > capBps) return capBps;
  return raw;
}

export class HudStore {
  private snapshot: HudSnapshot;
  private readonly listeners = new Set<() => void>();

  constructor(initial: HudSnapshot) {
    this.snapshot = initial;
  }

  getSnapshot = (): HudSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  setSnapshot(next: HudSnapshot): void {
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener();
    }
  }

  patch(partial: Partial<HudSnapshot>): void {
    this.setSnapshot({ ...this.snapshot, ...partial });
  }
}
