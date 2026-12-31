// Fire Sharker v0.7 — React 19 external HUD & app-screen store (`useSyncExternalStore`).
//
// Zero gameplay mutations here: `GameController` pushes immutable snapshots on state transitions /
// throttled HUD intervals (20–30 Hz), and React views subscribe without touching PixiJS, the
// AudioWorklet or the mutable `WorldState`.
//
// v0.7 pure-arcade contract (IMPLEMENTATION_PLAN_V0.7 §3.3): two screens (`title` Flight Deck +
// `combat`), one weapon-bound aircraft per pilot, Overhaul `upgradeMask` + System Module bays, the
// deterministic Refit Bay (`refitOffer`), `ProfileSaveV4` + `RunCheckpointV4` and a pure Score
// debrief. Every typed pilot/HUD field lives directly on these interfaces (no module augmentation).
import type { DoctrineKitId } from '@content/doctrineKits';
import type { HighScoreEntryV4, ProfileSaveV4, UserSettingsSave } from '@content/saveTypes';
import type { SystemModuleId } from '@content/systemModules';
import type { BossId, BossPartId, CampaignSectorId, UiCueType, WeaponId, WeaponLevel } from '@content/types';
import type {
  DraftAction,
  PilotStatBlock,
  RefitOfferState,
  V07CampaignMode,
  V07RunKind,
  V07RunMode,
} from '@content/v07SimTypes';
import type { WeaponUpgradeId } from '@content/weaponUpgrades';
import type { PilotStatus, RunPhase } from '@sim/state/world';
import type { DropInActNumber } from '@content/profileAccess';
import { BPS_ONE, GAUGE_FULL, MAX_WEAPON_LEVEL, SYS_FLAG, pIconsRequiredForNextTier } from '@sim/constants';

export type { UiCueType } from '@content/types';

/** v0.7 has exactly two screens: the Flight Deck (`title`) and `combat`. */
export type AppScreen = 'title' | 'combat';

export type CampaignMode = V07CampaignMode;
export type RunMode = V07RunMode;
export type RunKind = V07RunKind;

/** What the Flight Deck launched (drives HUD mode badges and Debrief copy). */
export type SortieSelection =
  | { readonly kind: 'campaign'; readonly threatRank: 0 | 1 | 2 | 3 | 4 | 5 }
  | { readonly kind: 'drop_in'; readonly act: DropInActNumber }
  | { readonly kind: 'boss_practice'; readonly bossId: BossId; readonly phase: 1 | 2 | 3; readonly weaponLevel: WeaponLevel };

export const DEFAULT_SORTIE_SELECTION: SortieSelection = { kind: 'campaign', threatRank: 0 };

/**
 * Flight Deck launch request. Picking a weapon IS picking the plane (`weapons[0]` = P1, `weapons[1]` = P2
 * in co-op). Doctrine Kits / "My Last Build" are injected at tick 0 (zero tick-0 modals).
 */
export interface StartSortieOptions {
  readonly weapons?: readonly [WeaponId, WeaponId | null];
  readonly mode?: RunMode;
  readonly campaignMode?: CampaignMode;
  readonly runKind?: RunKind;
  /** No Refits, P-levels only, `ARCADE_PURE_BOSS_HP_BPS`. */
  readonly arcadePure?: boolean;
  /** Campaign Threat Rank `0..5` (clamped to the derived unlock ceiling). */
  readonly threatRank?: number;
  /** Per-pilot Doctrine Kit (Drop-In / Boss Practice). */
  readonly doctrineKits?: readonly [DoctrineKitId | null, DoctrineKitId | null];
  /** Boss Practice "My Last Build" per pilot (falls back to the kit when no snapshot exists). */
  readonly useLastBuild?: boolean | readonly [boolean, boolean];
  readonly practiceBossId?: BossId | null;
  readonly practicePhase?: 1 | 2 | 3;
  /** Boss Practice weapon level (floored at the sector par). */
  readonly practiceWeaponLevel?: WeaponLevel;
  /** Drop-In / direct start sector (Core or Classic). */
  readonly startSectorId?: CampaignSectorId;
  readonly startWeaponLevel?: WeaponLevel;
  readonly seed?: number;
}

export interface PilotStatsHud {
  readonly grazes: number;
  readonly kills: number;
  readonly shatters: number;
  readonly deaths: number;
  readonly bombsUsed: number;
  readonly deathbombs: number;
}

export interface PilotHudSnapshot {
  readonly pilot: 0 | 1;
  readonly active: boolean;
  readonly status: PilotStatus;
  /** Weapon-bound aircraft (the weapon IS the plane). */
  readonly weaponId: WeaponId;
  readonly weaponLevel: WeaponLevel;
  readonly maxWeaponLevel: WeaponLevel;
  /** P icons collected toward the next tier. */
  readonly pIconsInTier: number;
  /** P icons required for the next tier (`0` at MAX). */
  readonly pIconsForNextTier: number;
  /** `u16` Overhaul bitmask (bits `0..8`). */
  readonly upgradeMask: number;
  /** Equipped System Modules (Module Bays, `≤ 6`). */
  readonly modules: readonly SystemModuleId[];
  readonly moduleMask: number;
  readonly moduleRerollsRemaining: number;
  /** Resolved per-pilot combat stats (chassis + modules). */
  readonly combatStats: Readonly<PilotStatBlock>;
  readonly lives: number;
  /** Bomb stock; counts half-charges while `halfCharges` (Split Charges), so it runs to `2 × maxBombs`. */
  readonly bombs: number;
  readonly maxBombs: number;
  /** Split Charges fitted: `bombs` counts half-charges. */
  readonly halfCharges: boolean;
  readonly shieldCharges: number;
  readonly maxShieldCharges: number;
  /** 0..100 integer percent */
  readonly capacitorPercent: number;
  /** 0..100 integer percent (`0` when the plane has no bomb bay). */
  readonly bombFragmentPercent: number;
  readonly capacitorLockoutTicks: number;
  readonly chargeMintCooldownTicks: number;
  /** Effective shield-mint recharge floor in ticks (`combatStats.minRechargeTicks`). */
  readonly minChargeRechargeTicks: number;
  /** ACTIVE Module cooldown: the longest of the Afterburner, Phantom Echo and Hijack Tether timers. */
  readonly activeCooldownTicks: number;
  /** Stasis Field gauge 0..100 integer percent (`0` without the Module). */
  readonly stasisPercent: number;
  /** Stasis bubble live this tick. */
  readonly stasisActive: boolean;
  readonly autofireEnabled: boolean;
  /** Live Precision Dodge flag. */
  readonly focusHeld: boolean;
  readonly chilled: boolean;
  readonly chillTicks: number;
  readonly windDir: -1 | 0 | 1;
  readonly beaconRemainingTicks: number;
  readonly beaconTouched: boolean;
  /** Sovereign Trophy: fatal-hit guards remaining in the current boss fight (`0` when absent/spent). */
  readonly trophyGuardUses?: number;
  /** Flywheel: remaining weapon-Focus coast ticks after releasing Focus (`0` when not coasting). */
  readonly focusCoastTicks?: number;
  /** Live invulnerability ticks (`0` when vulnerable). */
  readonly iFrames?: number;
  /** Remaining post-shatter Breakaway speed boost. */
  readonly breakawayTicks?: number;
  /** Cobalt Glaive (wpn_chakram) Kinetic Tempo catch-chain stacks (`0..5`). */
  readonly kineticTempo?: number;
  readonly stats: PilotStatsHud;
}

export interface BossPartHudEntry {
  readonly id: BossPartId;
  readonly label: string;
  readonly role: 'core' | 'turret' | 'hardpoint';
  readonly armorGroup: number;
  readonly hpPct: number;
  readonly state: 'alive' | 'destroyed' | 'dormant' | 'escaped';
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
  /** Hull presence: live, hidden, warning or submerged, respectively. */
  readonly presence?: 0 | 1 | 2 | 3;
  readonly presenceLabel?: 'SUBMERGED' | 'UNDERPASS' | null;
  readonly coreHpSub: number;
  readonly coreMaxHpSub: number;
  readonly aliveHardpoints: number;
  readonly totalHardpoints: number;
  readonly hardpointsAlive?: readonly boolean[];
  readonly parts: readonly BossPartHudEntry[];
  readonly cores: readonly BossCoreHudEntry[];
  readonly armorActive: boolean;
  readonly phaseIndex: number;
  /** Multi-form boss (Core V2): 0-based current form and total forms (`formCount === 1` when single-form). */
  readonly formIndex: number;
  readonly formCount: number;
  readonly elapsedTicks: number;
  readonly timeoutTicks: number;
  readonly warningBannerTicks: number;
}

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

/** End-of-run build per pilot (Debrief build summary + "My Last Build" source). */
export interface PilotBuildSummary {
  readonly pilot: 0 | 1;
  readonly weaponId: WeaponId;
  readonly weaponLevel: WeaponLevel;
  readonly upgradeMask: number;
  readonly overhauls: readonly WeaponUpgradeId[];
  readonly modules: readonly SystemModuleId[];
}

/** Pure-arcade Debrief: Score, high scores, best ticks, bosses cleared, Threat badges and the build. */
export interface DebriefSummarySnapshot {
  readonly outcome: 'victory' | 'game_over' | 'abort';
  readonly mode: RunMode;
  readonly campaignMode: CampaignMode;
  readonly runKind: RunKind;
  readonly arcadePure: boolean;
  readonly threatRank: number;
  readonly sortieSelection: SortieSelection;
  readonly tick: number;
  readonly score: number;
  readonly finalStateHash: number;
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly bossFullDismantled: boolean;
  readonly sectorNoHit: boolean;
  readonly trueClear: boolean;
  readonly hasReplay: boolean;
  readonly sectorId: CampaignSectorId;
  readonly sectorIndex: number;
  readonly sectorName: string;
  readonly kills: number;
  readonly grazes: number;
  readonly maxMedalChainBps: number;
  readonly peakWeaponLevel: WeaponLevel;
  readonly fullDismantles: number;
  /** Bosses cleared during THIS run (banked rewards). */
  readonly bossesCleared: readonly BossId[];
  /** `[P1 plane, P2 plane | null]` as launched. */
  readonly weapons: readonly [WeaponId, WeaponId | null];
  readonly builds: readonly PilotBuildSummary[];
  /** 1-based place in the top-20 table after settlement (`null` = not ranked / not banked). */
  readonly highScoreRank: number | null;
  /** Profile top scores after settlement (≤ 5 shown). */
  readonly highScores: readonly HighScoreEntryV4[];
  /** Ticks of every sector cleared this run (Best Sector comparison). */
  readonly sectorClearTicks: readonly { readonly sectorId: CampaignSectorId; readonly ticks: number }[];
  readonly bestSectorTicks: number | null;
  /** Full-campaign clear ticks (`null` unless the campaign was completed). */
  readonly campaignTicks: number | null;
  readonly bestCampaignTicks: number | null;
  /** Threat Clear badges lit after settlement (6 planes × 6 ranks = 36). */
  readonly threatBadgesLit: number;
  /** `true` when this run lit a new Threat Clear badge. */
  readonly newThreatBadge: boolean;
  /** `false` for Boss Practice / Abort: nothing was banked. */
  readonly rewardsBanked: boolean;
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

/** Lightweight view of the stored `RunCheckpointV4` for the Flight Deck `launch` zone. */
export interface RunCheckpointHud {
  readonly runId: string;
  readonly nextSectorId: CampaignSectorId;
  readonly sectorName: string;
  readonly sectorIndex: number;
  readonly campaignMode: CampaignMode;
  readonly mode: RunMode;
  readonly weapons: readonly [WeaponId, WeaponId | null];
  readonly threatRank: number;
  readonly arcadePure: boolean;
  readonly savedAtIso: string;
}

export interface SectorLoadErrorHud {
  /** A renderer failure requires a fresh canvas. Only a completed asset load can offer fallback. */
  readonly kind?: 'renderer' | 'assets';
  readonly retrying?: boolean;
  readonly sectorId: CampaignSectorId;
  readonly message: string;
  readonly failedPacks: readonly string[];
  readonly tileKitFailed: boolean;
}

export interface HudSnapshot {
  readonly online?: import('@platform/onlineRoom').OnlineView | null;
  readonly screen: AppScreen;
  /** `true` once the saved profile and checkpoint were read, or that read failed for good. Launching waits for it. */
  readonly storageReady?: boolean;
  /** `true` once this session simulated a tick of the current run. A resumed run enters at a non-zero tick. */
  readonly hasSteppedCombat?: boolean;
  readonly phase: RunPhase;
  /** Never populated; read `phase`. Kept until the `tests/ui` fixtures stop setting it. */
  readonly worldPhase?: RunPhase;
  readonly paused: boolean;
  readonly webglContextLost?: boolean;
  /** `true` while a sector's sprite/tile packs are asynchronously warming before combat resumes. */
  readonly preparingSector?: boolean;
  readonly mode: RunMode;
  readonly campaignMode: CampaignMode;
  readonly runKind: RunKind;
  readonly arcadePure: boolean;
  readonly threatRank: number;
  readonly sortieSelection: SortieSelection;
  readonly sectorId: CampaignSectorId;
  readonly sectorIndex: number;
  readonly sectorName: string;
  readonly sectorActIndex: 1 | 2 | 3 | 4 | 5;
  readonly tick: number;
  readonly score: number;
  readonly medalChainBps: number;
  /** Live medal chain ceiling (`MEDAL_CHAIN_MAX_BPS`, raised while Gold Rush is live). */
  readonly medalChainMaxBps: number;
  readonly sortieMultiplierBps: number;
  readonly rawMedals: number;
  readonly extendsAwarded: number;
  readonly pilots: readonly [PilotHudSnapshot, PilotHudSnapshot];
  readonly boss: BossHudSnapshot;
  /** True while any mini-boss is alive in combat (keeps tactical radar in CAUTION // ELITE after banner expiry). */
  readonly eliteActive?: boolean;
  /** Deep-copied Refit Bay state (`active === false` outside `'RefitOffer'`). */
  readonly refitOffer: RefitOfferState;
  readonly banner: HudBannerSnapshot | null;
  readonly debrief: DebriefSummarySnapshot | null;
  /** Canonical v0.7 profile (`'profile_v4'`). */
  readonly profileV4: ProfileSaveV4;
  /**
   * Never populated; read `profileV4.settings`. Kept until the `tests/ui` fixtures stop reading it. `any`
   * because they spread it: spreading an optional `UserSettingsSave` would make each of its fields optional.
   */
  readonly settings?: any;
  readonly hasCheckpoint: boolean;
  readonly runCheckpoint: RunCheckpointHud | null;
  /** `RETIRED_LEGACY_CHECKPOINT_NOTICE_V4` (or another one-shot storage upgrade notice) until dismissed. */
  readonly upgradeNotice: string | null;
  readonly tabLockConflict: boolean;
  readonly storageWarning: string | null;
  readonly audioUnlocked: boolean;
  readonly coopInputStatus: CoopInputBannerState;
  /** `true` while P1/P2 input sources are swapped. */
  readonly coopInputsSwapped: boolean;
  readonly showF3Overlay: boolean;
  readonly vfxCoveragePx: number;
  readonly vfxCoveragePct: number;
  readonly fps: number;
  readonly latency: LatencyProbeSnapshot;
  readonly alertBanner: string | null;
  /** Non-null when a stage sprite pack or tile kit failed to load after retries, blocking stage entry until resolved. */
  readonly sectorLoadError: SectorLoadErrorHud | null;
}

/** Normalized bounds in the playfield, measured only on control/layout changes. */
export interface TouchZone {
  left: number;
  top: number;
  right: number;
  bottom: number;
  showOverlap(kind: 'plane' | 'threat' | 'clear'): void;
}

/** Complete v0.7 `GameActions` contract (Flight Deck, combat overlays, Refit Bay). */
export interface GameActions {
  startSortie(opts?: StartSortieOptions): void;
  /** Persists the Flight Deck plane pick (`lastP1Weapon` / `lastP2Weapon`). */
  selectWeapon(pilot: 0 | 1, weaponId: WeaponId): void;
  resumeCheckpoint(): void;
  discardCheckpoint(): void;
  restartSortie(): void;
  /** Re-attempt loading the current stage's sprite packs & tile kit after a load failure. */
  retrySectorLoad(): void;
  /** Dismiss a stage asset load-failure overlay and play with fallback placeholders / neutral ground. */
  continueWithDegradedAssets(): void;
  /** Abort the run (settled as `abort`) and return to the Flight Deck. */
  abortToFlightDeck(): void;
  /** Leave a campaign run that has a saved checkpoint, unsettled, so the Flight Deck can resume it later. */
  readonly saveAndExitToFlightDeck?: () => void;
  /** Leave a sortie that failed to load. A run that never stepped here keeps its saved checkpoint. */
  leaveFailedLoad?(): void;
  /** Return to the Flight Deck (post-Debrief). */
  openTitle(): void;
  setTouchMask(mask: number | null, readDirection?: () => number): void;
  watchTouchZones?(zones: readonly TouchZone[]): () => void;
  setPaused(paused: boolean): void;
  /** Refit Bay command → `applyDraftCommandToWorld` (replay-recorded). */
  submitDraftCommand(pilot: 0 | 1, action: DraftAction): void;
  setCoopMode(enabled: boolean): void;
  swapCoopInputSources(): void;
  setCampaignMode(mode: CampaignMode): void;
  setArcadePureDefault(enabled: boolean): void;
  dismissUpgradeNotice(): void;
  exportReplayJson(): string | null;
  downloadReplay(): void;
  toggleFullscreen(): void;
  unlockAudio(): void;
  updateSettings(patch: Partial<UserSettingsSave>): void;
  playUiCue(cue: UiCueType): void;
}

export function createEmptyStatBlock(): PilotStatBlock {
  return {
    hitboxRadiusFx: 512,
    moveSpeedFx: 640,
    focusSpeedFx: 320,
    grazeRadiusFx: 4_096,
    maxShieldCharges: 1,
    maxBombs: 2,
    capacitorRateBonusBps: 0,
    grazeCapBonusBps: 0,
    killCapBonusBps: 0,
    emergencyCapBonusBps: 0,
    bombFragRateBonusBps: 0,
    shatterLockoutTicks: 180,
    minRechargeTicks: 2_400,
    tractorRadiusFx: 0,
    pickupCollectRadiusFx: 3_072,
    systemFlags: 0,
  };
}

export function createEmptyPilotHud(pilot: 0 | 1, weaponId: WeaponId = 'wpn_flamer'): PilotHudSnapshot {
  return {
    pilot,
    active: pilot === 0,
    status: pilot === 0 ? 'Alive' : 'SittingOut',
    weaponId,
    weaponLevel: 1,
    maxWeaponLevel: MAX_WEAPON_LEVEL,
    pIconsInTier: 0,
    pIconsForNextTier: pIconsRequiredForNextTier(1),
    upgradeMask: 0,
    modules: [],
    moduleMask: 0,
    moduleRerollsRemaining: 0,
    combatStats: createEmptyStatBlock(),
    lives: 3,
    bombs: 0,
    maxBombs: 0,
    halfCharges: false,
    shieldCharges: 1,
    maxShieldCharges: 1,
    capacitorPercent: 0,
    bombFragmentPercent: 0,
    capacitorLockoutTicks: 0,
    chargeMintCooldownTicks: 0,
    minChargeRechargeTicks: 2_400,
    activeCooldownTicks: 0,
    stasisPercent: 0,
    stasisActive: false,
    autofireEnabled: false,
    focusHeld: false,
    chilled: false,
    chillTicks: 0,
    windDir: 0,
    beaconRemainingTicks: 0,
    beaconTouched: false,
    trophyGuardUses: 0,
    focusCoastTicks: 0,
    iFrames: 0,
    breakawayTicks: 0,
    kineticTempo: 0,
    stats: { grazes: 0, kills: 0, shatters: 0, deaths: 0, bombsUsed: 0, deathbombs: 0 },
  };
}

/** Inactive (closed) Refit Bay view. */
export function createEmptyRefitOfferHud(): RefitOfferState {
  const pilot = () => ({
    slotQueue: [],
    slotIndex: 0,
    overhaulOptions: [],
    moduleOptions: [],
    moduleRerollCount: 0,
    pendingSwapModuleId: null,
  });
  return { active: false, deferredCrateCount: 0, sectorIndex: 0, pickIndex: 0, pilots: [pilot(), pilot()] };
}

/** Deep copy of a live `RefitOfferState` (snapshots never alias mutable sim arrays). */
export function copyRefitOffer(offer: RefitOfferState): RefitOfferState {
  return {
    active: offer.active,
    deferredCrateCount: offer.deferredCrateCount,
    sectorIndex: offer.sectorIndex,
    pickIndex: offer.pickIndex,
    pilots: [
      {
        slotQueue: [...offer.pilots[0].slotQueue],
        slotIndex: offer.pilots[0].slotIndex,
        overhaulOptions: [...offer.pilots[0].overhaulOptions],
        moduleOptions: [...offer.pilots[0].moduleOptions],
        moduleRerollCount: offer.pilots[0].moduleRerollCount,
        pendingSwapModuleId: offer.pilots[0].pendingSwapModuleId,
      },
      {
        slotQueue: [...offer.pilots[1].slotQueue],
        slotIndex: offer.pilots[1].slotIndex,
        overhaulOptions: [...offer.pilots[1].overhaulOptions],
        moduleOptions: [...offer.pilots[1].moduleOptions],
        moduleRerollCount: offer.pilots[1].moduleRerollCount,
        pendingSwapModuleId: offer.pilots[1].pendingSwapModuleId,
      },
    ],
  };
}

export function computeGaugePercent(gauge: number): number {
  if (gauge <= 0) return 0;
  if (gauge >= GAUGE_FULL) return 100;
  return Math.floor((gauge * 100) / GAUGE_FULL);
}

/** Integer bomb-fragment percent 0..100 (strictly 0 when `maxBombs <= 0`, e.g. Volt Wasp NO BOMB BAY). */
export function computeBombFragmentPercent(gauge: number, maxBombs: number): number {
  if (maxBombs <= 0) return 0;
  return computeGaugePercent(gauge);
}

/** The fitted Active's own cooldown (a swapped-out Active's timer never shows; Stasis runs on its gauge instead). */
export function fittedActiveCooldownTicks(
  systemFlags: number,
  p: { readonly activeCooldownTicks: number; readonly echoCooldownTicks: number; readonly hijackCooldownTicks: number },
): number {
  if ((systemFlags & SYS_FLAG.AFTERBURNER_DASH) !== 0) return p.activeCooldownTicks;
  if ((systemFlags & SYS_FLAG.PHANTOM_ECHO) !== 0) return p.echoCooldownTicks;
  if ((systemFlags & SYS_FLAG.HIJACK_TETHER) !== 0) return p.hijackCooldownTicks;
  return 0;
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

function stringArrayEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function boolArrayEqual(a: readonly boolean[] | undefined, b: readonly boolean[] | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function statBlockEqual(a: Readonly<PilotStatBlock>, b: Readonly<PilotStatBlock>): boolean {
  if (a === b) return true;
  return (
    a.hitboxRadiusFx === b.hitboxRadiusFx &&
    a.moveSpeedFx === b.moveSpeedFx &&
    a.focusSpeedFx === b.focusSpeedFx &&
    a.grazeRadiusFx === b.grazeRadiusFx &&
    a.maxShieldCharges === b.maxShieldCharges &&
    a.maxBombs === b.maxBombs &&
    a.capacitorRateBonusBps === b.capacitorRateBonusBps &&
    a.grazeCapBonusBps === b.grazeCapBonusBps &&
    a.killCapBonusBps === b.killCapBonusBps &&
    a.emergencyCapBonusBps === b.emergencyCapBonusBps &&
    a.bombFragRateBonusBps === b.bombFragRateBonusBps &&
    a.shatterLockoutTicks === b.shatterLockoutTicks &&
    a.minRechargeTicks === b.minRechargeTicks &&
    a.tractorRadiusFx === b.tractorRadiusFx &&
    a.pickupCollectRadiusFx === b.pickupCollectRadiusFx &&
    a.systemFlags === b.systemFlags
  );
}

function pilotHudEqual(a: PilotHudSnapshot, b: PilotHudSnapshot): boolean {
  if (a === b) return true;
  return (
    a.pilot === b.pilot &&
    a.active === b.active &&
    a.status === b.status &&
    a.weaponId === b.weaponId &&
    a.weaponLevel === b.weaponLevel &&
    a.maxWeaponLevel === b.maxWeaponLevel &&
    a.pIconsInTier === b.pIconsInTier &&
    a.pIconsForNextTier === b.pIconsForNextTier &&
    a.upgradeMask === b.upgradeMask &&
    a.moduleMask === b.moduleMask &&
    a.moduleRerollsRemaining === b.moduleRerollsRemaining &&
    a.lives === b.lives &&
    a.bombs === b.bombs &&
    a.maxBombs === b.maxBombs &&
    a.halfCharges === b.halfCharges &&
    a.shieldCharges === b.shieldCharges &&
    a.maxShieldCharges === b.maxShieldCharges &&
    a.capacitorPercent === b.capacitorPercent &&
    a.bombFragmentPercent === b.bombFragmentPercent &&
    a.capacitorLockoutTicks === b.capacitorLockoutTicks &&
    a.chargeMintCooldownTicks === b.chargeMintCooldownTicks &&
    a.minChargeRechargeTicks === b.minChargeRechargeTicks &&
    a.activeCooldownTicks === b.activeCooldownTicks &&
    a.stasisPercent === b.stasisPercent &&
    a.stasisActive === b.stasisActive &&
    a.autofireEnabled === b.autofireEnabled &&
    a.focusHeld === b.focusHeld &&
    a.chilled === b.chilled &&
    a.chillTicks === b.chillTicks &&
    a.windDir === b.windDir &&
    a.beaconRemainingTicks === b.beaconRemainingTicks &&
    a.beaconTouched === b.beaconTouched &&
    a.trophyGuardUses === b.trophyGuardUses &&
    a.focusCoastTicks === b.focusCoastTicks &&
    a.iFrames === b.iFrames &&
    a.breakawayTicks === b.breakawayTicks &&
    a.kineticTempo === b.kineticTempo &&
    a.stats.grazes === b.stats.grazes &&
    a.stats.kills === b.stats.kills &&
    a.stats.shatters === b.stats.shatters &&
    a.stats.deaths === b.stats.deaths &&
    a.stats.bombsUsed === b.stats.bombsUsed &&
    a.stats.deathbombs === b.stats.deathbombs &&
    stringArrayEqual(a.modules, b.modules) &&
    statBlockEqual(a.combatStats, b.combatStats)
  );
}

function bossPartsEqual(a: readonly BossPartHudEntry[], b: readonly BossPartHudEntry[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const pa = a[i]!;
    const pb = b[i]!;
    if (
      pa.id !== pb.id ||
      pa.label !== pb.label ||
      pa.role !== pb.role ||
      pa.armorGroup !== pb.armorGroup ||
      pa.hpPct !== pb.hpPct ||
      pa.state !== pb.state ||
      pa.activeFromPhase !== pb.activeFromPhase
    ) {
      return false;
    }
  }
  return true;
}

function bossCoresEqual(a: readonly BossCoreHudEntry[], b: readonly BossCoreHudEntry[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ca = a[i]!;
    const cb = b[i]!;
    if (ca.id !== cb.id || ca.hpPct !== cb.hpPct || ca.armorActive !== cb.armorActive) return false;
  }
  return true;
}

/** Keeps the previous boss view, or its unchanged lists, so memoized boss UI sees stable references. */
function shareBossHud(prev: BossHudSnapshot, next: BossHudSnapshot): BossHudSnapshot {
  if (bossHudEqual(prev, next)) return prev;
  const parts = bossPartsEqual(prev.parts, next.parts) ? prev.parts : next.parts;
  const cores = bossCoresEqual(prev.cores, next.cores) ? prev.cores : next.cores;
  const hardpoints = boolArrayEqual(prev.hardpointsAlive, next.hardpointsAlive) ? prev.hardpointsAlive : next.hardpointsAlive;
  if (parts === next.parts && cores === next.cores && hardpoints === next.hardpointsAlive) return next;
  return { ...next, parts, cores, ...(hardpoints !== undefined ? { hardpointsAlive: hardpoints } : {}) };
}

function bossHudEqual(a: BossHudSnapshot, b: BossHudSnapshot): boolean {
  if (a === b) return true;
  return (
    a.active === b.active &&
    a.bossId === b.bossId &&
    a.presence === b.presence &&
    a.presenceLabel === b.presenceLabel &&
    a.coreHpSub === b.coreHpSub &&
    a.coreMaxHpSub === b.coreMaxHpSub &&
    a.aliveHardpoints === b.aliveHardpoints &&
    a.totalHardpoints === b.totalHardpoints &&
    a.armorActive === b.armorActive &&
    a.phaseIndex === b.phaseIndex &&
    a.formIndex === b.formIndex &&
    a.formCount === b.formCount &&
    a.elapsedTicks === b.elapsedTicks &&
    a.timeoutTicks === b.timeoutTicks &&
    a.warningBannerTicks === b.warningBannerTicks &&
    boolArrayEqual(a.hardpointsAlive, b.hardpointsAlive) &&
    bossPartsEqual(a.parts, b.parts) &&
    bossCoresEqual(a.cores, b.cores)
  );
}

function bannerEqual(a: HudBannerSnapshot | null, b: HudBannerSnapshot | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    a.kind === b.kind &&
    a.headline === b.headline &&
    a.subtitle === b.subtitle &&
    a.ticksRemaining === b.ticksRemaining &&
    a.totalTicks === b.totalTicks &&
    a.audioCaption === b.audioCaption
  );
}

function latencyEqual(a: LatencyProbeSnapshot, b: LatencyProbeSnapshot): boolean {
  if (a === b) return true;
  return (
    a.enabled === b.enabled &&
    a.markerEnabled === b.markerEnabled &&
    a.lastInputToStepMs === b.lastInputToStepMs &&
    a.p95Frames === b.p95Frames &&
    a.sampleCount === b.sampleCount &&
    a.markerFlash === b.markerFlash
  );
}

function refitOfferEqual(a: RefitOfferState, b: RefitOfferState): boolean {
  if (a === b) return true;
  if (
    a.active !== b.active ||
    a.deferredCrateCount !== b.deferredCrateCount ||
    a.sectorIndex !== b.sectorIndex ||
    a.pickIndex !== b.pickIndex
  ) {
    return false;
  }
  for (let i = 0; i < 2; i++) {
    const pa = a.pilots[i]!;
    const pb = b.pilots[i]!;
    if (
      pa.slotIndex !== pb.slotIndex ||
      pa.moduleRerollCount !== pb.moduleRerollCount ||
      pa.pendingSwapModuleId !== pb.pendingSwapModuleId ||
      !stringArrayEqual(pa.slotQueue, pb.slotQueue) ||
      !stringArrayEqual(pa.overhaulOptions, pb.overhaulOptions) ||
      !stringArrayEqual(pa.moduleOptions, pb.moduleOptions)
    ) {
      return false;
    }
  }
  return true;
}

function coopInputEqual(a: CoopInputBannerState, b: CoopInputBannerState): boolean {
  if (a === b) return true;
  return (
    a.valid === b.valid &&
    a.reason === b.reason &&
    a.p1Source === b.p1Source &&
    a.p2Source === b.p2Source
  );
}

function sectorLoadErrorEqual(a: SectorLoadErrorHud | null, b: SectorLoadErrorHud | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    a.kind === b.kind &&
    a.retrying === b.retrying &&
    a.sectorId === b.sectorId &&
    a.message === b.message &&
    a.tileKitFailed === b.tileKitFailed &&
    stringArrayEqual(a.failedPacks, b.failedPacks)
  );
}

function combatSnapshotEqual(a: HudSnapshot, b: HudSnapshot): boolean {
  return (
    Object.is(a.online, b.online) &&
    a.screen === b.screen &&
    a.storageReady === b.storageReady &&
    a.hasSteppedCombat === b.hasSteppedCombat &&
    a.phase === b.phase &&
    a.paused === b.paused &&
    a.webglContextLost === b.webglContextLost &&
    a.preparingSector === b.preparingSector &&
    a.mode === b.mode &&
    a.campaignMode === b.campaignMode &&
    a.runKind === b.runKind &&
    a.arcadePure === b.arcadePure &&
    a.threatRank === b.threatRank &&
    a.sortieSelection === b.sortieSelection &&
    a.sectorId === b.sectorId &&
    a.sectorIndex === b.sectorIndex &&
    a.sectorName === b.sectorName &&
    a.sectorActIndex === b.sectorActIndex &&
    a.tick === b.tick &&
    a.score === b.score &&
    a.medalChainBps === b.medalChainBps &&
    a.medalChainMaxBps === b.medalChainMaxBps &&
    a.sortieMultiplierBps === b.sortieMultiplierBps &&
    a.rawMedals === b.rawMedals &&
    a.extendsAwarded === b.extendsAwarded &&
    a.eliteActive === b.eliteActive &&
    a.debrief === b.debrief &&
    a.profileV4 === b.profileV4 &&
    a.hasCheckpoint === b.hasCheckpoint &&
    a.runCheckpoint === b.runCheckpoint &&
    a.upgradeNotice === b.upgradeNotice &&
    a.tabLockConflict === b.tabLockConflict &&
    a.storageWarning === b.storageWarning &&
    a.audioUnlocked === b.audioUnlocked &&
    a.coopInputsSwapped === b.coopInputsSwapped &&
    a.showF3Overlay === b.showF3Overlay &&
    a.vfxCoveragePx === b.vfxCoveragePx &&
    a.vfxCoveragePct === b.vfxCoveragePct &&
    a.fps === b.fps &&
    a.alertBanner === b.alertBanner &&
    pilotHudEqual(a.pilots[0], b.pilots[0]) &&
    pilotHudEqual(a.pilots[1], b.pilots[1]) &&
    bossHudEqual(a.boss, b.boss) &&
    refitOfferEqual(a.refitOffer, b.refitOffer) &&
    bannerEqual(a.banner, b.banner) &&
    latencyEqual(a.latency, b.latency) &&
    coopInputEqual(a.coopInputStatus, b.coopInputStatus) &&
    sectorLoadErrorEqual(a.sectorLoadError, b.sectorLoadError)
  );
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

  setSnapshot(incoming: HudSnapshot): void {
    if (incoming === this.snapshot) return;
    const boss = shareBossHud(this.snapshot.boss, incoming.boss);
    const next = boss === incoming.boss ? incoming : { ...incoming, boss };
    if (next.screen === this.snapshot.screen) {
      if (next.screen === 'title' && this.unchanged(next)) return;
      if (next.screen === 'combat' && combatSnapshotEqual(this.snapshot, next)) return;
    }
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener();
    }
  }

  private unchanged(next: HudSnapshot): boolean {
    if (this.snapshot.online !== next.online) return false;
    for (const key in next) {
      const field = key as keyof HudSnapshot;
      if (!Object.is(this.snapshot[field], next[field])) return false;
    }
    return true;
  }

  patch(partial: Partial<HudSnapshot>): void {
    this.setSnapshot({ ...this.snapshot, ...partial });
  }
}
