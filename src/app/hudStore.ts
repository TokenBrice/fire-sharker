// Fire Sharker v0.1 — React 19 external HUD & app-screen store (`useSyncExternalStore`).
//
// Zero gameplay mutations here: `GameController` pushes immutable snapshots on
// state transitions / throttled HUD intervals (20–30 Hz), and React views subscribe
// cleanly without touching PixiJS, AudioWorklet, or mutable WorldState.
import type {
  AirframeId,
  BlueprintId,
  BossId,
  BossPartId,
  ContractId,
  EvolutionId,
  LiveryId,
  ModuleId,
  ModuleSlot,
  ModuleTier,
  RetrofitId,
  SectorId,
  UiCueType,
  WeaponId,
} from '@content/types';
import type {
  BankedRunRewards,
  PilotLoadout,
  RetrofitCommandAction,
  RunMode,
  SquadronSaveV2,
  UserSettingsSave,
} from '@content/saveTypes';
import type { PilotStatus, RunPhase } from '@sim/state/world';
import { BPS_ONE, GAUGE_FULL } from '@sim/constants';

export type { UiCueType } from '@content/types';

export type AppScreen = 'title' | 'hangar' | 'combat';

export type SortieSelection =
  | { readonly kind: 'campaign'; readonly threatRank: 0 | 1 | 2 | 3 | 4 | 5 }
  | { readonly kind: 'drop_in'; readonly act: 2 | 3 }
  | { readonly kind: 'boss_practice'; readonly bossId: BossId; readonly phase: 1 | 2 | 3; readonly weaponLevel: 3 | 4 };

export const DEFAULT_SORTIE_SELECTION: SortieSelection = { kind: 'campaign', threatRank: 0 };

export interface PilotHudSnapshot {
  readonly pilot: 0 | 1;
  readonly active: boolean;
  readonly status: PilotStatus;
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
  readonly activeWeaponId: WeaponId;
  readonly activeEvolutionId: EvolutionId | null;
  readonly secondaryWeaponId: WeaponId | null;
  readonly weaponLevel: 1 | 2 | 3 | 4;
  readonly maxWeaponLevel: 1 | 2 | 3 | 4;
  readonly pProgress: number;
  readonly swapRampTicksRemaining: number;
  readonly avionicsCooldownRemaining: number;
  readonly autofireEnabled: boolean;
  readonly retrofits: readonly RetrofitId[];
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

export type HangarTabId = 'loadout' | 'evolutions' | 'modules' | 'blueprints' | 'mastery' | 'squadron';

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
  readonly peakWeaponLevel?: 1 | 2 | 3 | 4;
  readonly retrofitsTaken?: readonly RetrofitId[];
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
  readonly debrief: DebriefSummarySnapshot | null;
  readonly save: SquadronSaveV2;
  readonly sortieSelection: SortieSelection;
  readonly hasResumableCheckpoint: boolean;
  readonly checkpointSectorId: SectorId | null;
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
}

export interface GameActions {
  startSortie(opts?: {
    mode?: RunMode;
    p1PrimaryWeapon?: WeaponId;
    startWeaponLevel?: 1 | 2 | 3 | 4;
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
}

export function createEmptyPilotHud(pilot: 0 | 1): PilotHudSnapshot {
  return {
    pilot,
    active: pilot === 0,
    status: pilot === 0 ? 'Alive' : 'SittingOut',
    lives: 3,
    bombs: 2,
    maxBombs: 5,
    shieldCharges: 1,
    maxShieldCharges: 1,
    capacitorPercent: 0,
    bombFragmentPercent: 0,
    capacitorLockoutTicks: 0,
    chargeMintCooldownTicks: 0,
    activeWeaponId: 'wpn_spread',
    activeEvolutionId: null,
    secondaryWeaponId: 'wpn_flame',
    weaponLevel: 1,
    maxWeaponLevel: 4,
    pProgress: 0,
    swapRampTicksRemaining: 0,
    avionicsCooldownRemaining: 0,
    autofireEnabled: false,
    retrofits: [],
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
