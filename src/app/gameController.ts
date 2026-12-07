// Fire Sharker v0.4 — integration root: owns the platform services (loop, input,
// V3 storage, audio, renderer), drives the deterministic sim once per fixed step,
// executes Hades buildcraft drafts & 3-tab Mirror Hangar mutations, and pushes
// immutable HUD snapshots into `HudStore` for React.
import type {
  BossCoreHudEntry,
  BossHudSnapshot,
  BossPartHudEntry,
  CampaignMode,
  ControllerGameActions,
  CoopInputBannerState,
  DebriefSummarySnapshot,
  DraftOfferHudSnapshot,
  GameActions,
  HangarDeepLink,
  HudBannerKind,
  HudBannerSnapshot,
  HudSnapshot,
  LatencyProbeSnapshot,
  MirrorHudNode,
  PilotBuildHudSummary,
  PilotHudSnapshot,
  PowerBudgetReadout,
  SortieSelection,
} from '@app/hudStore';
import {
  DEFAULT_SORTIE_SELECTION,
  HudStore,
  buildMirrorHudNodes,
  computeBombFragmentPercent,
  computeGaugePercent,
  computeSortieMultiplierBps,
  createEmptyDraftOfferHud,
  createEmptyPilotHud,
} from '@app/hudStore';
import { BOONS } from '@content/boons';
import { getContractDef } from '@content/contracts';
import { createDefaultMirrorRanks } from '@content/mirror';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { getThreatRankDef } from '@content/threatRanks';
import {
  CLASSIC_SECTOR_ORDER,
  CLASSIC_STAGE_META,
  buildClassicCampaignRegistry,
} from '@content/romImport/classicCampaignBuilder';
import { parseFireSharkRom, type ParsedFireSharkRom } from '@content/romImport/fireSharkRomParser';
import { extractRomFromBytes } from '@content/romImport/zipReader';
import { STRINGS_EN } from '@content/strings.en';
import {
  DEFAULT_RUN_RULES,
  PAR_BUILD_BY_SECTOR,
  isClassicSectorId,
  resolveCampaignOrder,
  resolveSectorDef,
  type ActiveBoonEntry,
  type ActiveHammerEntry,
  type AirframeId,
  type BlueprintId,
  type BossId,
  type BossPartId,
  type CampaignSectorId,
  type ContentRegistry,
  type ContractId,
  type DraftKind,
  type DraftOption,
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
  type SponsorId,
  type TechTier,
  type UiCueType,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import { applyMilestoneUnlocksV3, sanitizeLoadoutV3 } from '@content/unlockRules';
import type { GraphicsQuality, RenderDiagnostics } from '@content/display';
import type {
  BankedRunRewards,
  LaunchRunSpec,
  PilotLoadout,
  PilotLoadoutV3,
  RetrofitCommand,
  RetrofitCommandAction,
  RunCheckpointV3,
  RunMode,
  SquadronSaveV2,
  SquadronSaveV3,
  UserSettingsSave,
  WeaponMasteryEntry,
} from '@content/saveTypes';
import {
  OVERCHARGE_SURPLUS_P_INTERVAL,
  SECTOR1_BOSS_TIMEOUT_TICKS,
  SIM_SCHEMA_VERSION,
} from '@sim/constants';
import type { WorldState } from '@sim/state/world';
import {
  INPUT_BIT,
  computeStateHash,
  deserializeWorldState,
  serializeWorldState,
} from '@sim/state/world';
import { getEvents } from '@sim/state/events';
import { stepWorld } from '@sim/step';
import {
  applyDebriefPayoutV3,
  applyRetrofitCommand,
  armContractV3,
  computeLoadoutPowerBudget,
  equipLiveryV3,
  mirrorMinChargeRechargeTicks,
  purchaseLiveryV3,
  resolvePilotLoadoutV3,
  unlockAirframeV3,
  upgradeMirrorNodeV3,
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
  createDefaultSquadronSaveV3,
  createStorageAdapterV3,
  exportSaveJsonV3,
  importSaveJsonV3,
  migrateLegacyWeaponId,
  type HangarMutationResultV3,
  type SettlementCommitRequestV3,
  type StorageAdapterV3,
} from '@platform/storage';
import type { RenderAccessibilitySettings } from '@render/filters';
import { PixiRenderer, type CoverageReadout } from '@render/renderer';
import { AudioEngine } from '@audio/engine';
import { trackForBoss, trackForSector } from '@audio/tracks/registry';
import { clearClassicRomData, loadClassicRomData, saveClassicRomData } from '../storage/romCampaignStore';

export interface DirectCombatOptions {
  readonly mode?: RunMode;
  readonly airframeId?: AirframeId;
  readonly weapon?: WeaponId;
  readonly secondaryWeaponId?: WeaponId | null;
  readonly evolution?: EvolutionId | null;
  readonly startWeaponLevel?: WeaponLevel;
  readonly seed?: number;
  readonly sectorId?: CampaignSectorId;
  readonly liveryIds?: readonly [LiveryId, LiveryId];
  readonly maxSectorIndex?: number;
  readonly graphicsQuality?: GraphicsQuality;
  readonly segmentIndex?: number;
  readonly mirrorRanks?: Readonly<Partial<Record<MirrorNodeId, number>>>;
}

/**
 * Accepts V3 save patches natively while gracefully ignoring legacy V2 patch keys
 * for smooth test compatibility.
 */
export type SeedSavePatch = Partial<Omit<SquadronSaveV3, 'p1Loadout' | 'p2Loadout' | 'mirrorRanks'>> & {
  readonly p1Loadout?: Partial<PilotLoadoutV3> & Partial<PilotLoadout>;
  readonly p2Loadout?: Partial<PilotLoadoutV3> & Partial<PilotLoadout>;
  readonly mirrorRanks?: Readonly<Partial<Record<MirrorNodeId, number>>>;
  readonly secondaryHardpointUnlocked?: boolean;
  readonly squadronXp?: number;
  readonly squadronRank?: number;
  readonly techTier?: TechTier;
  readonly blueprintFragments?: number;
  readonly unlockedBlueprints?: readonly BlueprintId[];
  readonly unlockedEvolutions?: readonly EvolutionId[];
  readonly unlockedModules?: Readonly<Partial<Record<ModuleId, readonly ModuleTier[]>>>;
  readonly weaponMastery?: Readonly<Partial<Record<WeaponId, WeaponMasteryEntry>>>;
};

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
    patch: SeedSavePatch,
    opts?: { readonly seedCheckpointSectorId?: SectorId },
  ): Promise<void>;
  getPersistedSaveForTest(): Promise<SquadronSaveV3 | null>;
  exportSaveJsonForTest(): string;
  importSaveJsonForTest(raw: string): SquadronSaveV3 | null;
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
const SECTOR_START_BANNER_TICKS = 135;
const MINIBOSS_CAUTION_BANNER_TICKS = 90;
const BOSS_WARNING_BANNER_TICKS = 120;
const BOSS_PHASE_BANNER_TICKS = 48;
const SECTOR_CLEAR_BANNER_TICKS = 164;
const FPS_WINDOW_MS = 500;
/** Upper bound on manual steps when fast-forwarding the 180t sector-clear grace in tests. */
const SECTOR_CLEAR_GRACE_SAFE_STEPS = 600;
const EMPTY_COVERAGE: CoverageReadout = { coveredPx: 0, coverageRatio: 0 };

interface SectorBannerMeta {
  readonly kicker: string;
  readonly title: string;
  readonly clearTitle: string;
}

const SECTOR_BANNER_META: Readonly<Record<string, SectorBannerMeta>> = {
  sec_1_emerald_foothills: {
    kicker: 'ACT I // SECTOR 01',
    title: 'EMERALD FOOTHILLS',
    clearTitle: 'SECTOR 01 CLEAR',
  },
  sec_2_azure_armada: {
    kicker: 'ACT I // SECTOR 02',
    title: 'AZURE ARMADA',
    clearTitle: 'SECTOR 02 CLEAR',
  },
  sec_3_foundry_rail: {
    kicker: 'ACT II // SECTOR 03',
    title: 'FOUNDRY RAIL',
    clearTitle: 'SECTOR 03 CLEAR',
  },
  sec_4_scorched_dune: {
    kicker: 'ACT II // SECTOR 04',
    title: 'SCORCHED DUNE',
    clearTitle: 'SECTOR 04 CLEAR',
  },
  sec_5_frostbound_perimeter: {
    kicker: 'ACT III // SECTOR 05',
    title: 'FROSTBOUND PERIMETER',
    clearTitle: 'SECTOR 05 CLEAR',
  },
  sec_6_sky_citadel: {
    kicker: 'ACT III // SECTOR 06',
    title: 'SKY CITADEL "OTAKEBI"',
    clearTitle: 'SECTOR 06 CLEAR',
  },
};

const BOSS_BANNER_SUBTITLES: Readonly<Record<BossId, string>> = {
  boss_s1_colossus: 'COLOSSUS // SIEGE CHARGER',
  boss_s2_dreadnought: 'AZURE DREADNOUGHT // CARRIER',
  boss_s3_rail_fortress: 'RAIL-FORTRESS // SIEGE TRAIN',
  boss_s4_twin_leviathan: 'TWIN-HULL LEVIATHAN',
  boss_s5_cryo_carrier: 'CRYO-CARRIER VANGUARD',
  boss_s6_otakebi: 'OTAKEBI // AERIAL CITADEL',
};

const SECTOR_MINI_BOSS_BANNER_SUBTITLE: Readonly<Partial<Record<SectorId, string>>> = {
  sec_1_emerald_foothills: 'IRON VANGUARD GUNSHIP',
  sec_2_azure_armada: 'ARMADA COMMAND DESTROYER',
  sec_3_foundry_rail: 'ARMORED SIEGE LOCOMOTIVE',
  sec_4_scorched_dune: 'DUNE FORTRESS GUNSHIP',
  sec_5_frostbound_perimeter: 'PERMAFROST INTERCEPTOR',
  sec_6_sky_citadel: 'CITADEL ESCORT FRIGATE',
};

const MINI_BOSS_BANNER_SUBTITLE: Readonly<Record<string, string>> = {
  enemy_heavy_gunship: 'IRON VANGUARD GUNSHIP',
  enemy_destroyer: 'ARMADA COMMAND DESTROYER',
  enemy_rail_locomotive: 'ARMORED SIEGE LOCOMOTIVE',
  enemy_rocket_battery: 'DUNE ROCKET COMMAND',
  enemy_glacier_gunship: 'PERMAFROST INTERCEPTOR',
  enemy_sky_frigate: 'CITADEL ESCORT FRIGATE',
};

function miniBossBannerSubtitle(kind: string, sectorId?: SectorId): string {
  const trimmed = kind.trim();
  if (sectorId !== undefined && trimmed === 'enemy_heavy_gunship') {
    const bySector = SECTOR_MINI_BOSS_BANNER_SUBTITLE[sectorId];
    if (bySector !== undefined) return bySector;
  }
  if (trimmed.length === 0) {
    if (sectorId !== undefined && SECTOR_MINI_BOSS_BANNER_SUBTITLE[sectorId] !== undefined) {
      return SECTOR_MINI_BOSS_BANNER_SUBTITLE[sectorId]!;
    }
    return 'ARMORED COMMANDER';
  }
  const mapped = MINI_BOSS_BANNER_SUBTITLE[trimmed];
  if (mapped !== undefined) return mapped;
  const humanized = trimmed.replace(/^enemy_/, '').replace(/_/g, ' ').toUpperCase();
  return humanized.length > 0 ? humanized : 'ARMORED COMMANDER';
}

function sectorBannerMeta(sectorId: SectorId | string, registry: ContentRegistry = CONTENT_REGISTRY): SectorBannerMeta {
  const known = SECTOR_BANNER_META[sectorId];
  if (known !== undefined) return known;
  if (isClassicSectorId(sectorId)) {
    const classicDef = registry.classicSectors?.[sectorId];
    const meta = CLASSIC_STAGE_META.find((m) => m.sectorId === sectorId);
    const idx = classicDef?.index ?? CLASSIC_SECTOR_ORDER.indexOf(sectorId);
    const stageNumber = (idx >= 0 ? idx : 0) + 1;
    const padded = stageNumber < 10 ? `0${stageNumber}` : String(stageNumber);
    return {
      kicker: classicDef?.actLabel ?? `CLASSIC // STAGE ${padded}`,
      title: classicDef?.displayName ?? meta?.displayName ?? `STAGE ${padded}`,
      clearTitle: `STAGE ${padded} CLEAR`,
    };
  }
  return {
    kicker: 'SORTIE // SECTOR 01',
    title: 'EMERALD FOOTHILLS',
    clearTitle: 'SECTOR 01 CLEAR',
  };
}

/** HUD display name for a Core or Classic sector id against the registry that owns it. */
function sectorDisplayName(sectorId: SectorId, registry: ContentRegistry): string {
  if (isClassicSectorId(sectorId)) return sectorBannerMeta(sectorId, registry).title;
  return STRINGS_EN.sectors[sectorId]?.name ?? resolveSectorDef(registry, sectorId).displayName ?? sectorId;
}

function formatClassicRomError(rawMessage: string): string {
  const msg = rawMessage.trim();
  if (/expected at least|truncated/i.test(msg)) {
    return 'Invalid ROM file: expected a 512 KiB Fire Shark / Same! Same! Same! Mega Drive ROM (.md, .bin, .gen, .smd, or .zip).';
  }
  if (/FIRE SHARK|SAME SAME SAME/i.test(msg)) {
    return 'Unsupported ROM: header does not match Fire Shark / Same! Same! Same! (Mega Drive).';
  }
  if (/zip|DEFLATE|central directory/i.test(msg)) {
    return `Unable to read ROM archive (${msg}). Provide a valid Fire Shark .zip, .md, .bin, .gen, or .smd image.`;
  }
  return msg.length > 0
    ? msg
    : 'Invalid Fire Shark ROM file. Provide a valid .md, .bin, .gen, .smd, or .zip image.';
}

function bossBannerSubtitle(bossId: BossId | null): string {
  if (bossId !== null && bossId in BOSS_BANNER_SUBTITLES) {
    return BOSS_BANNER_SUBTITLES[bossId];
  }
  return 'HOSTILE COMMAND UNIT';
}

function bossPhaseBannerHeadline(
  bossId: BossId | null,
  phaseIndex: number,
  enrageVariant: number,
  kind: string,
): string {
  if (kind === 'solar_lance' || (bossId === 'boss_s4_twin_leviathan' && enrageVariant === 1)) {
    return 'SOLAR LANCE OVERCLOCK';
  }
  if (kind === 'sandstorm' || (bossId === 'boss_s4_twin_leviathan' && enrageVariant === 2)) {
    return 'SANDSTORM BARRAGE';
  }
  if (bossId === 'boss_s6_otakebi') {
    if (phaseIndex === 1) return 'PHASE 2 // JET-MODE ENGAGED';
    if (phaseIndex >= 2) return 'PHASE 3 // CORE OVERDRIVE';
  }
  if (bossId === 'boss_s1_colossus' && phaseIndex >= 2) return 'PHASE 3 // SIEGE CHARGE';
  if (bossId === 'boss_s3_rail_fortress' && phaseIndex >= 1) return `PHASE ${phaseIndex + 1} // BLAST SHUTTERS`;
  if (bossId === 'boss_s5_cryo_carrier' && phaseIndex >= 1) return `PHASE ${phaseIndex + 1} // CRYO GALE`;
  return `PHASE ${Math.max(2, phaseIndex + 1)} ENGAGED`;
}

function sectorIndexForBoss(bossId: BossId): number {
  for (let i = 0; i < CONTENT_REGISTRY.sectorOrder.length; i++) {
    const sid = CONTENT_REGISTRY.sectorOrder[i]!;
    if (CONTENT_REGISTRY.sectors[sid]?.bossId === bossId) return i;
  }
  return 0;
}

function sortieSelectionFromSpec(spec: LaunchRunSpec): SortieSelection {
  const { rules } = spec;
  if (rules.kind === 'boss_practice') {
    const sectorDef = resolveSectorDef(CONTENT_REGISTRY, spec.sectorStart);
    const bossId = sectorDef.bossId ?? 'boss_s1_colossus';
    const weaponLevel = Math.max(1, Math.min(6, spec.startWeaponLevel)) as WeaponLevel;
    return { kind: 'boss_practice', bossId, phase: rules.practicePhase, weaponLevel };
  }
  if (rules.kind === 'drop_in') {
    return { kind: 'drop_in', act: rules.startSectorIndex >= 4 ? 3 : 2 };
  }
  const threatRank = Math.max(0, Math.min(5, rules.threatRank)) as 0 | 1 | 2 | 3 | 4 | 5;
  return { kind: 'campaign', threatRank };
}

function projectLoadoutV3ToLegacy(loadout: PilotLoadoutV3): PilotLoadout {
  return {
    airframeId: loadout.airframeId,
    primaryWeaponId: loadout.primaryWeaponId,
    primaryEvolutionId: null,
    secondaryWeaponId: loadout.secondaryWeaponId,
    secondaryEvolutionId: null,
    modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
  };
}

/**
 * Clean read-only projection from canonical `SquadronSaveV3` to `SquadronSaveV2` ONLY
 * to populate `HudSnapshot.save` temporarily until post-W3 cleanup removes `HudSnapshot.save`.
 */
function projectV3ToLegacySaveV2(saveV3: SquadronSaveV3): SquadronSaveV2 {
  const emptyMastery: WeaponMasteryEntry = { xp: 0, unlockedNodeIds: [] };
  return {
    schemaVersion: 2,
    updatedAtIso: saveV3.updatedAtIso,
    writerBuild: saveV3.writerBuild,
    salvage: saveV3.salvage,
    squadronXp: 0,
    squadronRank: 1,
    techTier: 1,
    blueprintFragments: 0,
    blueprintFragmentProgress: {},
    unlockedBlueprints: [],
    unlockedAirframes: [...saveV3.unlockedAirframes],
    secondaryHardpointUnlocked: false,
    unlockedWeapons: [...saveV3.unlockedWeapons],
    unlockedEvolutions: [],
    unlockedModules: {},
    unlockedActCiphers: saveV3.unlockedActCiphers,
    unlockedBossPractice: [...saveV3.unlockedBossPractice],
    clearedBossIds: [...saveV3.clearedBossIds],
    reachedBossIds: [...saveV3.reachedBossIds],
    reachXpPaidBossIds: [],
    settledRunIds: [...saveV3.settledRunIds],
    p1Loadout: projectLoadoutV3ToLegacy(saveV3.p1Loadout),
    p2Loadout: projectLoadoutV3ToLegacy(saveV3.p2Loadout),
    coopModeEnabled: saveV3.coopModeEnabled,
    loadoutPresets: [],
    weaponMastery: {
      wpn_spread: emptyMastery,
      wpn_flame: emptyMastery,
      wpn_beam: emptyMastery,
      wpn_seeker: emptyMastery,
      wpn_flamer: emptyMastery,
    },
    unlockedLiveries: [...saveV3.unlockedLiveries],
    equippedLiveries: [saveV3.equippedLiveries[0], saveV3.equippedLiveries[1]],
    contracts: {
      armedId: saveV3.contracts.armedId,
      completedIds: [...saveV3.contracts.completedIds],
    },
    bestSectorTicks: { ...saveV3.bestSectorTicks },
    bestCampaignTicks: saveV3.bestCampaignTicks,
    threatRankUnlocked: saveV3.threatRankUnlocked,
    maxThreatCleared: saveV3.maxThreatCleared,
    settings: saveV3.settings,
    stats: { ...saveV3.stats },
  };
}

/**
 * Validates and applies a `PilotLoadoutV3` patch against `SquadronSaveV3`:
 *  - `airframeId` must be in `save.unlockedAirframes`
 *  - `primaryWeaponId` must be in `save.unlockedWeapons`
 *  - `secondaryWeaponId` is always `null` (single focused weapon per sortie)
 */
function validateAndPatchLoadoutV3(
  save: SquadronSaveV3,
  current: PilotLoadoutV3,
  patch: Partial<PilotLoadoutV3>,
): PilotLoadoutV3 | null {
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
  if (patch.secondaryWeaponId !== undefined && patch.secondaryWeaponId !== null) {
    return null;
  }

  return sanitizeLoadoutV3(
    save,
    {
      airframeId: patch.airframeId ?? current.airframeId,
      primaryWeaponId: patch.primaryWeaponId ?? current.primaryWeaponId,
      secondaryWeaponId: null,
    },
    CONTENT_REGISTRY,
  );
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
  readonly p1: PilotLoadoutV3;
  readonly p2: PilotLoadoutV3;
  readonly startWeaponLevel?: WeaponLevel;
  readonly seed: number;
  readonly sectorId?: CampaignSectorId;
  readonly maxSectorIndex: number;
  readonly evolution: EvolutionId | null;
  readonly sortie?: SortieSelection;
  readonly mirrorRanksOverride?: Readonly<Partial<Record<MirrorNodeId, number>>>;
  readonly skipVanguardDrop?: boolean;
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
  /** Optional injected V3 storage adapter (e.g. `MemoryStorageAdapterV3` for tests). */
  readonly storage?: StorageAdapterV3;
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
  readonly actions: ControllerGameActions;

  private campaignMode: CampaignMode = 'core';
  private classicRegistry: ContentRegistry | null = null;
  private classicRomReady = false;
  private classicRomTitle: string | null = null;
  private classicRomStageCount = 0;
  private classicRomSpawnCount = 0;
  private classicRomError: string | null = null;
  /** Monotonic guard so a slow startup ROM restore never clobbers a newer import or removal. */
  private classicRomMutationSeq = 0;

  private save: SquadronSaveV3 = createDefaultSquadronSaveV3();
  private storage: StorageAdapterV3 | null = null;
  private readonly injectedStorage: StorageAdapterV3 | undefined;
  private checkpoint: RunCheckpointV3 | null = null;
  /**
   * The live checkpoint as it sits in storage, whatever registry it needs. `checkpoint` is ONLY
   * non-null while that record is resumable here (its Classic overlay is hydrated with a matching
   * hash); this mirror keeps an unavailable Classic checkpoint discardable and lets a new run
   * retire it cleanly instead of colliding with `foreign_checkpoint_owner` later.
   */
  private storedCheckpoint: RunCheckpointV3 | null = null;
  /** Monotonic guard so only the latest checkpoint refresh applies its result. */
  private checkpointRefreshSeq = 0;
  /**
   * Registry pinned for the lifetime of the launched or resumed `WorldState`: a running Classic sortie
   * keeps flying its own overlay even if the ROM library is re-imported or removed mid-run.
   */
  private activeRunRegistry: ContentRegistry | null = null;
  private hasRetiredLegacyCheckpoint = false;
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
  private readonly pendingFailedSettlements = new Map<string, SettlementCommitRequestV3>();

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
  /** Tracks pending Hangar writes so `startSortie` never freezes stale loadout/contract/Mirror state. */
  private pendingHangarWrites = 0;
  private hangarWriteQueue: Promise<void> = Promise.resolve();
  /** Tracks latest in-flight settings mutation so rapid toggles never flicker back to stale values. */
  private settingsMutationSeq = 0;
  /** Tracks in-flight settings writes so non-settings storage responses never clobber pending toggles. */
  private pendingSettingsWrites = 0;
  /** Memoized read-only HUD projections keyed by `this.save` reference for zero-alloc 30 Hz pushes. */
  private cachedSaveRef: SquadronSaveV3 | null = null;
  private cachedLegacySave: SquadronSaveV2 | null = null;
  private cachedMirrorNodes: readonly MirrorHudNode[] | null = null;
  private cachedP1Budget: PowerBudgetReadout | null = null;
  private cachedP2Budget: PowerBudgetReadout | null = null;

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
  private runStartClearedBossIds: readonly BossId[] = [];
  private runStartCompletedContractIds: readonly ContractId[] = [];
  private bossWarningTicks = 0;
  private activeBanner: HudBannerSnapshot | null = null;
  private sectorLoadErrorBanner: string | null = null;
  private draftChosen: [DraftOption | null, DraftOption | null] = [null, null];
  private lastDraftPickIndex = 0;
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
    this.injectedStorage = options.storage;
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
      setCampaignMode: (mode) => this.setCampaignMode(mode),
      importClassicRom: (bytes) => this.importClassicRom(bytes),
      removeClassicRom: () => this.removeClassicRom(),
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

  /**
   * Runs a read after every previously queued write has settled, in strict order, WITHOUT touching
   * the unresolved-failure ledger: a successful checkpoint peek must never clear a pending
   * `checkpoint` write error that `flushPendingStorage()` still has to surface.
   */
  private enqueueStorageRead<T>(op: () => Promise<T>): Promise<T> {
    const run = this.storageQueue.then(op);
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

  /** Preserves optimistic user settings while any `updateSettings` write is still in flight. */
  private mergeIncomingSave(incoming: SquadronSaveV3): SquadronSaveV3 {
    return this.pendingSettingsWrites > 0
      ? { ...incoming, settings: this.save.settings }
      : incoming;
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
          this.save = this.mergeIncomingSave(next);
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

  private syncRendererLiveries(save: SquadronSaveV3 = this.save): void {
    this.renderer?.setLiveries(save.equippedLiveries[0], save.equippedLiveries[1]);
  }

  private activeRegistry(): ContentRegistry {
    return this.campaignMode === 'classic' && this.classicRegistry !== null
      ? this.classicRegistry
      : CONTENT_REGISTRY;
  }

  private registryForWorld(world: WorldState | null): ContentRegistry {
    // The pinned registry always wins for the live world, whatever happened to the ROM library since.
    if (world !== null && world === this.world && this.activeRunRegistry !== null) {
      return this.activeRunRegistry;
    }
    if (world !== null && isClassicSectorId(world.timeline.sectorId) && this.classicRegistry !== null) {
      return this.classicRegistry;
    }
    return this.activeRegistry();
  }

  /**
   * Registry for replaying a recording: a Classic sortie still pinned by `activeRunRegistry` (or a
   * Classic overlay still in the library) verifies against its own content, even when the ROM that
   * produced it has since been removed from the library.
   */
  private resolveRegistryForContentHash(contentHash: number): ContentRegistry {
    if (this.activeRunRegistry !== null && contentHash === this.activeRunRegistry.contentHash) {
      return this.activeRunRegistry;
    }
    if (this.classicRegistry !== null && contentHash === this.classicRegistry.contentHash) {
      return this.classicRegistry;
    }
    return CONTENT_REGISTRY;
  }

  private syncClassicTilemapsToRenderer(renderer: PixiRenderer | null = this.renderer): void {
    if (renderer === null || typeof renderer.setActiveSectorTilemap !== 'function') return;
    // A running Classic sortie paints ALL ten stage tilemaps from its pinned run registry: a ROM
    // re-import or removal mid-run never swaps the stage the player is about to fly into, and the
    // library only takes effect once the sortie has ended (`leaveCombat`).
    const worldSectorId: string | undefined = this.world?.timeline.sectorId;
    const hasLiveClassicRun =
      this.world !== null &&
      this.activeRunRegistry !== null &&
      worldSectorId !== undefined &&
      isClassicSectorId(worldSectorId);
    const source = hasLiveClassicRun ? this.activeRunRegistry : this.classicRegistry;
    for (const sid of CLASSIC_SECTOR_ORDER) {
      renderer.setActiveSectorTilemap(sid, source?.classicSectors?.[sid]?.tilemap);
    }
  }

  /**
   * Re-inspects the persisted checkpoint without ever retiring it and mirrors it into `storedCheckpoint`
   * whenever it is still live in storage, whatever registry it needs. `checkpoint` is only set while
   * that record is resumable here: a Core checkpoint must match `CONTENT_HASH` (a stale one is
   * cleaned up by the normal loader, as before), a Classic checkpoint needs the hydrated Classic
   * overlay with a matching hash. While a Classic ROM is absent or hydrating Continue stays disabled,
   * but the checkpoint itself remains intact in storage and still discardable.
   */
  private async refreshResumableCheckpoint(): Promise<void> {
    const storage = this.storage;
    if (storage === null) {
      this.checkpoint = null;
      this.storedCheckpoint = null;
      return;
    }
    const seq = ++this.checkpointRefreshSeq;
    try {
      await this.enqueueStorageRead(async () => {
        const stored = await storage.peekCheckpoint(SIM_SCHEMA_VERSION);
        if (seq !== this.checkpointRefreshSeq) return;
        if (stored === null) {
          // Nothing live (absent, foreign sim schema, or settled): let the normal loader retire any
          // stale record exactly as before.
          this.checkpoint = await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH);
          this.storedCheckpoint = this.checkpoint;
          return;
        }
        if (!isClassicSectorId(stored.nextSectorId)) {
          this.checkpoint =
            stored.contentHash === CONTENT_HASH
              ? stored
              : await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH);
          this.storedCheckpoint = this.checkpoint;
          return;
        }
        const registry = this.classicRegistry;
        this.storedCheckpoint = stored;
        this.checkpoint = registry !== null && stored.contentHash === registry.contentHash ? stored : null;
      });
    } catch {
      // Unreadable storage leaves the in-memory checkpoints untouched; a failed read is not a
      // pending write, so it never touches the unresolved-failure ledger.
    }
  }

  private applyParsedClassicRom(parsed: ParsedFireSharkRom): void {
    this.classicRegistry = buildClassicCampaignRegistry(parsed, CONTENT_REGISTRY);
    this.classicRomReady = true;
    this.classicRomTitle = parsed.romTitle.trim() || parsed.romDomesticTitle.trim() || 'FIRE SHARK';
    this.classicRomStageCount = parsed.stages.length;
    this.classicRomSpawnCount = parsed.spawns.length;
    this.classicRomError = null;
    this.syncClassicTilemapsToRenderer();
  }

  private syncBossTempoScale(world: WorldState): void {
    const scale = world.boss.active ? bossTempoScaleForPhase(world.boss.phaseIndex) : 1.0;
    this.audio.setTempoScale(scale);
  }

  private setActiveBanner(
    kind: HudBannerKind,
    headline: string,
    totalTicks: number,
    audioCaption: string,
    subtitle?: string,
  ): void {
    const safeTicks = Math.max(1, Math.trunc(totalTicks));
    this.activeBanner = {
      kind,
      headline,
      ...(subtitle !== undefined && subtitle.length > 0 ? { subtitle } : {}),
      ticksRemaining: safeTicks,
      totalTicks: safeTicks,
      audioCaption,
    };
  }

  private clearActiveBanner(): void {
    this.activeBanner = null;
    this.bossWarningTicks = 0;
  }

  private computeAlertBanner(): string | null {
    if (this.sectorLoadErrorBanner !== null) return this.sectorLoadErrorBanner;
    if (this.save.settings.audioAlertBanners && this.activeBanner !== null) {
      return this.activeBanner.audioCaption !== undefined
        ? `${this.activeBanner.audioCaption} ${this.activeBanner.headline}`
        : this.activeBanner.headline;
    }
    return null;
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
    this.sectorLoadErrorBanner = null;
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
      this.sectorLoadErrorBanner = null;
      onPrepared?.();
      this.syncLoopRunState();
    };
    const fail = (): void => {
      if (seq !== this.transitionSeq) return;
      // Keep simulation paused & sector unprepared so `onSimTick` never runs against an unready pack.
      this.preparedSectorId = null;
      this.preparingSector = true;
      this.sectorLoadErrorBanner = 'SECTOR LOAD FAILED';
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
    const weaponLevel = Number(params.get('weaponLevel'));
    this.urlStartWeaponLevel = weaponLevel >= 1 && weaponLevel <= 6 ? (weaponLevel as WeaponLevel) : 1;

    const storage: StorageAdapterV3 =
      this.injectedStorage !== undefined
        ? this.injectedStorage
        : await createStorageAdapterV3({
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
      if (this.injectedStorage === undefined) storage.close();
      return;
    }
    this.storage = storage;
    this.hasRetiredLegacyCheckpoint = storage.retiredCheckpointNotice !== null;
    storage.onTabLockConflict = () => {
      this.tabLockConflict = true;
      this.pushSnapshot();
    };
    const loadedSave = (await storage.loadSquadron()) ?? createDefaultSquadronSaveV3();
    this.save = this.mergeIncomingSave(loadedSave);
    if (!alive()) return;
    await this.refreshResumableCheckpoint();
    if (!alive()) return;
    this.storageWarning = this.storageWarning ?? storage.durabilityWarning ?? storage.retiredCheckpointNotice;

    this.applySettingsToServices(this.save.settings);
    this.syncRendererLiveries(this.save);

    // Non-blocking startup check for a previously imported local Classic 10-Stage ROM campaign. A
    // preserved Classic checkpoint only becomes resumable once its overlay hash is live.
    const romSeq = this.classicRomMutationSeq;
    void loadClassicRomData()
      .then(async (parsed) => {
        if (!alive() || romSeq !== this.classicRomMutationSeq || parsed === null) return;
        this.applyParsedClassicRom(parsed);
        await this.refreshResumableCheckpoint();
        if (!alive()) return;
        this.pushSnapshot();
      })
      .catch(() => undefined);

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
    if (this.storage !== null) {
      this.storage.onTabLockConflict = null;
      if (this.injectedStorage === undefined) {
        this.storage.close();
      }
      this.storage = null;
    }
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
    this.syncClassicTilemapsToRenderer(renderer);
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
      this.sectorLoadErrorBanner = null;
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
            this.sectorLoadErrorBanner = 'SECTOR LOAD FAILED';
            this.syncLoopRunState();
            this.pushSnapshot();
            return;
          }
          this.preparedSectorId = neededSectorId;
          this.preparingSector = false;
          this.sectorLoadErrorBanner = null;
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
    if (this.markerFlashTicks > 0) this.markerFlashTicks -= 1;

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
    let bannerChanged = false;

    // Decrement active HUD banner strictly on active sim ticks.
    if (this.bossWarningTicks > 0) this.bossWarningTicks -= 1;
    if (this.activeBanner !== null) {
      const nextRemaining = this.activeBanner.ticksRemaining - 1;
      if (nextRemaining <= 0) {
        this.activeBanner = null;
        bannerChanged = true;
      } else {
        this.activeBanner = { ...this.activeBanner, ticksRemaining: nextRemaining };
      }
    }

    const registry = this.registryForWorld(world);
    this.recorder?.recordTick(p1Mask, p2Mask);
    this.inputLog.push(p1Mask, p2Mask);
    stepWorld(world, p1Mask, p2Mask, registry, {
      alreadyUnlockedBlueprints: [],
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

    if (sectorChanged) {
      if (this.activeBanner !== null || this.bossWarningTicks > 0) {
        this.clearActiveBanner();
        bannerChanged = true;
      }
    }

    for (const ev of evs) {
      switch (ev.type) {
        case 'sector_start': {
          if (world.rules.kind !== 'boss_practice') {
            const meta = sectorBannerMeta(ev.kind || world.timeline.sectorId, registry);
            this.setActiveBanner('sector_start', meta.title, SECTOR_START_BANNER_TICKS, '[CHIME]', meta.kicker);
            bannerChanged = true;
          }
          break;
        }
        case 'miniboss_warning': {
          const subtitle = miniBossBannerSubtitle(ev.kind, world.timeline.sectorId);
          this.setActiveBanner('miniboss_caution', 'CAUTION // ELITE UNIT', MINIBOSS_CAUTION_BANNER_TICKS, '[CHIME]', subtitle);
          bannerChanged = true;
          break;
        }
        case 'boss_warning': {
          this.bossWarningTicks = BOSS_WARNING_BANNER_TICKS;
          this.setActiveBanner(
            'boss_warning',
            'WARNING!',
            BOSS_WARNING_BANNER_TICKS,
            '[KLAXON]',
            bossBannerSubtitle(world.boss.bossId),
          );
          bannerChanged = true;
          break;
        }
        case 'boss_spawned': {
          if (world.boss.bossId !== null) {
            this.audio.playMusic(trackForBoss(world.boss.bossId));
          }
          this.syncBossTempoScale(world);
          if (world.boss.entryRemainingTicks > 0) {
            const subtitle = bossBannerSubtitle(world.boss.bossId);
            if (this.activeBanner !== null && this.activeBanner.kind === 'boss_warning') {
              this.activeBanner = { ...this.activeBanner, subtitle };
              bannerChanged = true;
            } else {
              this.bossWarningTicks = world.boss.entryRemainingTicks;
              this.setActiveBanner('boss_warning', 'WARNING!', world.boss.entryRemainingTicks, '[KLAXON]', subtitle);
              bannerChanged = true;
            }
          }
          if (world.rules.kind !== 'boss_practice' && world.boss.bossId !== null) {
            const reachedBossId = world.boss.bossId;
            const storage = this.storage;
            if (storage !== null) {
              void this.enqueueStorage('boss_reach', async () => {
                const updated = await storage.recordBossReached(reachedBossId);
                this.save = this.mergeIncomingSave(updated);
                this.pushSnapshot();
              }).catch(() => undefined);
            } else if (!this.save.reachedBossIds.includes(reachedBossId)) {
              this.save = applyMilestoneUnlocksV3({
                ...this.save,
                reachedBossIds: [...this.save.reachedBossIds, reachedBossId],
              });
            }
          }
          break;
        }
        case 'boss_phase_shift': {
          const phaseIdx = ev.value > 0 ? ev.value : world.boss.phaseIndex;
          const headline = bossPhaseBannerHeadline(world.boss.bossId, phaseIdx, world.boss.enrageVariant, ev.kind);
          this.setActiveBanner('boss_phase', headline, BOSS_PHASE_BANNER_TICKS, '[KLAXON]', 'PHASE SHIFT');
          bannerChanged = true;
          break;
        }
        case 'boss_enrage': {
          const variant = ev.value > 0 ? ev.value : Math.max(1, world.boss.enrageVariant);
          const headline = bossPhaseBannerHeadline(world.boss.bossId, world.boss.phaseIndex, variant, ev.kind);
          this.setActiveBanner('boss_phase', headline, BOSS_PHASE_BANNER_TICKS, '[KLAXON]', 'BOSS ENRAGE');
          bannerChanged = true;
          break;
        }
        case 'boss_defeated': {
          const timedOut = ev.kind === 'timeout' || world.boss.timedOut;
          if (!timedOut) {
            const meta = sectorBannerMeta(world.timeline.sectorId, registry);
            const fullDismantled = ev.kind === 'full_dismantle' || world.boss.fullDismantled;
            const noHit = world.timeline.sectorNoHitValid;
            const subtitle =
              fullDismantled && noHit
                ? 'FULL DISMANTLE! + NO-HIT BONUS'
                : fullDismantled
                  ? 'FULL DISMANTLE!'
                  : noHit
                    ? 'NO-HIT BONUS'
                    : 'TARGET DESTROYED';
            this.setActiveBanner('sector_clear', meta.clearTitle, SECTOR_CLEAR_BANNER_TICKS, '[FANFARE]', subtitle);
            bannerChanged = true;
          }
          break;
        }
        case 'sector_cleared': {
          if (this.activeBanner === null || this.activeBanner.kind !== 'sector_clear') {
            const meta = sectorBannerMeta(world.timeline.sectorId, registry);
            const timedOut = world.boss.timedOut;
            const fullDismantled = !timedOut && world.boss.fullDismantled;
            const noHit = !timedOut && world.timeline.sectorNoHitValid;
            const headline = timedOut ? 'TIME UP // TARGET ESCAPED' : meta.clearTitle;
            const subtitle = timedOut
              ? 'TARGET ESCAPED'
              : fullDismantled && noHit
                ? 'FULL DISMANTLE! + NO-HIT BONUS'
                : fullDismantled
                  ? 'FULL DISMANTLE!'
                  : noHit
                    ? 'NO-HIT BONUS'
                    : 'TARGET DESTROYED';
            this.setActiveBanner('sector_clear', headline, SECTOR_CLEAR_BANNER_TICKS, '[FANFARE]', subtitle);
            bannerChanged = true;
          }
          break;
        }
        default:
          break;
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
      // (covers both inter-sector DraftOffer and skipped-Draft paths).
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

    if (!world.retrofitOffer.active || world.retrofitOffer.pickIndex !== this.lastDraftPickIndex) {
      this.draftChosen = [null, null];
      this.lastDraftPickIndex = world.retrofitOffer.pickIndex;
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

    if (phaseChanged || bossChanged || retrofitChanged || bannerChanged || world.tick % HUD_PUSH_TICK_INTERVAL === 0) {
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

  private effectiveMirrorRanks(launch: SortieLaunch): Record<MirrorNodeId, number> {
    const base: Record<MirrorNodeId, number> = {
      ...createDefaultMirrorRanks(),
      ...this.save.mirrorRanks,
      ...(launch.mirrorRanksOverride ?? {}),
    };
    if (launch.skipVanguardDrop === true) {
      base.mirror_vanguard_drop = 0;
    }
    return base;
  }

  private resolveLaunchLoadout(
    loadout: PilotLoadoutV3,
    mirrorRanks: Readonly<Record<MirrorNodeId, number>>,
    mirrorDisabled: boolean,
    evolution: EvolutionId | null,
  ): ResolvedPilotLoadout {
    const resolved = resolvePilotLoadoutV3(loadout, mirrorRanks, CONTENT_REGISTRY, { mirrorDisabled });
    return evolution === null ? resolved : { ...resolved, primaryEvolutionId: evolution };
  }

  private buildRulesForLaunch(
    launch: SortieLaunch,
    mirrorRanks: Readonly<Record<MirrorNodeId, number>>,
  ): RunRules {
    const selection = launch.sortie ?? DEFAULT_SORTIE_SELECTION;
    const base: RunRules = {
      ...DEFAULT_RUN_RULES,
      maxSectorIndex: launch.maxSectorIndex,
      maxWeaponLevel: 6,
      armedContractId: this.save.contracts.armedId,
      mirrorDisabled: false,
      initialDraftQueue: [],
    };
    if (selection.kind === 'boss_practice') {
      const startSectorIndex = sectorIndexForBoss(selection.bossId);
      const sec = resolveSectorDef(CONTENT_REGISTRY, CONTENT_REGISTRY.sectorOrder[startSectorIndex] ?? 'sec_1_emerald_foothills');
      const bossSegIdx = sec.segments.findIndex((seg) => seg.kind === 'boss');
      const startSegmentIndex = bossSegIdx >= 0 ? bossSegIdx : 0;
      const par = PAR_BUILD_BY_SECTOR[startSectorIndex] ?? PAR_BUILD_BY_SECTOR[0];
      return {
        ...base,
        kind: 'boss_practice',
        startSectorIndex,
        startSegmentIndex,
        maxSectorIndex: startSectorIndex,
        practicePhase: selection.phase,
        maxWeaponLevel: 6,
        rewardRateBps: 0,
        rewardsEnabled: false,
        fragmentsEnabled: false,
        fullClearEligible: false,
        armedContractId: null,
        mirrorDisabled: false,
        initialDraftQueue: [...par.initialDraftQueue],
      };
    }
    if (selection.kind === 'drop_in') {
      const targetSectorIndex = selection.act === 3 ? 4 : 2;
      const startSectorIndex = Math.min(targetSectorIndex, Math.max(0, CONTENT_REGISTRY.sectorOrder.length - 1));
      const par = PAR_BUILD_BY_SECTOR[startSectorIndex] ?? PAR_BUILD_BY_SECTOR[2];
      return {
        ...base,
        kind: 'drop_in',
        startSectorIndex,
        maxSectorIndex: Math.max(startSectorIndex, launch.maxSectorIndex),
        maxWeaponLevel: 6,
        rewardRateBps: 5_000,
        rewardsEnabled: true,
        fragmentsEnabled: false,
        fullClearEligible: false,
        mirrorDisabled: false,
        initialDraftQueue: [...par.initialDraftQueue],
      };
    }
    const threatDef = getThreatRankDef(selection.threatRank);
    const directSectorIndex =
      launch.sectorId !== undefined
        ? isClassicSectorId(launch.sectorId)
          ? (this.classicRegistry?.classicSectorOrder ?? CLASSIC_SECTOR_ORDER).indexOf(launch.sectorId)
          : CONTENT_REGISTRY.sectorOrder.indexOf(launch.sectorId)
        : -1;
    const startSectorIndex = directSectorIndex >= 0 ? directSectorIndex : 0;
    const mirrorDisabled = this.save.contracts.armedId === 'contract_purist_run';
    const initialDraftQueue: readonly DraftKind[] =
      !mirrorDisabled &&
      launch.skipVanguardDrop !== true &&
      (mirrorRanks.mirror_vanguard_drop ?? 0) >= 1
        ? ['boon']
        : [];
    return {
      ...base,
      kind: 'campaign',
      startSectorIndex,
      maxSectorIndex: Math.max(startSectorIndex, launch.maxSectorIndex),
      maxWeaponLevel: 6,
      threatRank: threatDef.rank,
      sortieMultCapBps: threatDef.sortieMultCapBps,
      grazeMomentumMaxBps: threatDef.grazeMomentumMaxBps,
      mirrorDisabled,
      initialDraftQueue,
    };
  }

  private buildWorld(launch: SortieLaunch): {
    readonly world: WorldState;
    readonly header: ReplayHeader;
    readonly launchSpec: LaunchRunSpec;
    readonly registry: ContentRegistry;
  } {
    const selection = launch.sortie ?? DEFAULT_SORTIE_SELECTION;
    const mirrorRanks = this.effectiveMirrorRanks(launch);
    const rules = this.buildRulesForLaunch(launch, mirrorRanks);
    const useClassicCampaign =
      selection.kind === 'campaign' &&
      this.classicRegistry !== null &&
      ((launch.sectorId !== undefined && isClassicSectorId(launch.sectorId)) ||
        (launch.sectorId === undefined && this.campaignMode === 'classic'));
    const registry = useClassicCampaign ? this.classicRegistry! : CONTENT_REGISTRY;
    const campaignOrder: readonly CampaignSectorId[] = useClassicCampaign
      ? (registry.classicSectorOrder ?? CLASSIC_SECTOR_ORDER)
      : registry.sectorOrder;
    const sectorStart = (campaignOrder[rules.startSectorIndex] ??
      campaignOrder[0] ??
      'sec_1_emerald_foothills') as SectorId;

    let rawWeaponLevel: WeaponLevel;
    if (selection.kind === 'boss_practice') {
      const par = PAR_BUILD_BY_SECTOR[rules.startSectorIndex] ?? PAR_BUILD_BY_SECTOR[0];
      rawWeaponLevel = Math.max(par.parWeaponLevel, Math.min(6, selection.weaponLevel)) as WeaponLevel;
    } else if (selection.kind === 'drop_in') {
      const par = PAR_BUILD_BY_SECTOR[rules.startSectorIndex] ?? PAR_BUILD_BY_SECTOR[2];
      rawWeaponLevel = par.parWeaponLevel;
    } else {
      rawWeaponLevel = launch.startWeaponLevel ?? this.urlStartWeaponLevel;
    }

    const startWeaponLevel = Math.max(1, Math.min(rawWeaponLevel, rules.maxWeaponLevel)) as WeaponLevel;
    const mirrorDisabled = rules.mirrorDisabled === true;
    const p1 = this.resolveLaunchLoadout(launch.p1, mirrorRanks, mirrorDisabled, launch.evolution);
    const p2 = this.resolveLaunchLoadout(launch.p2, mirrorRanks, mirrorDisabled, launch.evolution);
    const initialAutofire: readonly [boolean, boolean] = [
      this.save.settings.defaultAutofire,
      this.save.settings.defaultAutofire,
    ];
    const initialRerolls = mirrorDisabled ? 0 : (mirrorRanks.mirror_rerolls ?? 0);
    const launchSpec: LaunchRunSpec = {
      rules,
      seed: launch.seed,
      mode: launch.mode,
      sectorStart,
      p1Loadout: p1,
      p2Loadout: launch.mode === 'coop' ? p2 : null,
      startWeaponLevel,
      initialAutofire,
      ownedBlueprints: [],
      alreadyClearedBossIds: [...this.runStartClearedBossIds],
      initialRerolls,
      mirrorRanks,
    };
    const world = buildWorldFromLaunchSpec(launchSpec, registry, registry.contentHash);
    const header = replayHeaderFromLaunchSpec(launchSpec, registry.contentHash);
    return { world, launchSpec, header, registry };
  }

  private launchSortie(launch: SortieLaunch): void {
    const priorStored = this.checkpoint ?? this.storedCheckpoint;
    const hadTabLockConflict = this.tabLockConflict;
    const seq = ++this.transitionSeq;
    this.preparingSector = true;
    this.preparedSectorId = null;
    this.sectorLoadErrorBanner = null;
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
    this.clearActiveBanner();
    this.draftChosen = [null, null];
    this.lastDraftPickIndex = 0;
    this.pendingInputFrame = false;
    this.lastPhase = 'Playing';
    this.lastBossActive = false;
    this.lastRetrofitActive = false;
    this.maxMedalChainBps = 0;
    this.currentSeed = launch.seed;
    this.runStartClearedBossIds = [...this.save.clearedBossIds];
    this.runStartCompletedContractIds = [...this.save.contracts.completedIds];
    this.runId = freshRunId(launch.seed);
    this.lastLaunch = launch;
    this.activeSortieSelection = launch.sortie ?? DEFAULT_SORTIE_SELECTION;

    // Starting a new non-practice run cleanly discards an unlocked stored checkpoint (tombstoning its
    // ownerRunId), including an unavailable Classic one whose ROM was removed, while preserving a
    // checkpoint held by another active tab. Boss Practice NEVER deletes or tombstones a resumable
    // Campaign checkpoint.
    const isBossPractice = this.activeSortieSelection.kind === 'boss_practice';
    if (!isBossPractice) {
      if (priorStored !== null && this.storage !== null) {
        const storage = this.storage;
        const priorOwnerRunId = priorStored.ownerRunId || priorStored.runId;
        if (!hadTabLockConflict) {
          this.checkpoint = null;
          this.storedCheckpoint = null;
          this.tabLockConflict = false;
        }
        void this.enqueueStorage('checkpoint', async () => {
          const discarded = await storage.discardUnlockedCheckpoint(priorOwnerRunId);
          if (discarded) {
            if (this.checkpoint !== null && (this.checkpoint.ownerRunId === priorOwnerRunId || this.checkpoint.runId === priorOwnerRunId)) {
              this.checkpoint = null;
            }
            if (this.storedCheckpoint !== null && (this.storedCheckpoint.ownerRunId === priorOwnerRunId || this.storedCheckpoint.runId === priorOwnerRunId)) {
              this.storedCheckpoint = null;
            }
            this.tabLockConflict = false;
            const refreshed = await storage.loadSquadron();
            if (refreshed !== null) this.save = this.mergeIncomingSave(refreshed);
          } else {
            // Another active tab is flying the prior run: its checkpoint stays exactly as stored (a
            // foreign Classic checkpoint included) and stays resumable while its registry is live.
            const live = await storage.peekCheckpoint(SIM_SCHEMA_VERSION).catch(() => null);
            const kept = live ?? priorStored;
            this.storedCheckpoint = kept;
            const registry = isClassicSectorId(kept.nextSectorId) ? this.classicRegistry : CONTENT_REGISTRY;
            this.checkpoint = registry !== null && kept.contentHash === registry.contentHash ? kept : null;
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
        this.storedCheckpoint = null;
        this.tabLockConflict = false;
      }
    }

    // Purist Campaign runs always fly MK-I (`chassis_balanced`) for P1 (and P2 in co-op)
    // alongside `rules.mirrorDisabled = true` without mutating the player's saved Hangar loadout.
    const isPuristCampaign =
      this.activeSortieSelection.kind === 'campaign' &&
      this.save.contracts.armedId === 'contract_purist_run';
    const effectiveLaunch: SortieLaunch = isPuristCampaign
      ? {
          ...launch,
          p1: { ...launch.p1, airframeId: 'chassis_balanced' },
          p2: { ...launch.p2, airframeId: 'chassis_balanced' },
        }
      : launch;

    const { world, header, launchSpec, registry } = this.buildWorld(effectiveLaunch);
    this.lastPhase = world.phase;
    this.lastRetrofitActive = world.retrofitOffer.active;
    this.lastDraftPickIndex = world.retrofitOffer.pickIndex;
    this.lastSectorIndex = launchSpec.rules.startSectorIndex;
    this.currentMaxSectorIndex = launchSpec.rules.maxSectorIndex;
    this.peakWeaponLevel = launchSpec.startWeaponLevel;
    this.activeRunRegistry = registry;
    this.world = world;
    this.activeLaunchSpec = launchSpec;
    this.recorder = new ReplayRecorder(header);
    this.syncRendererLiveries(this.save);
    this.syncClassicTilemapsToRenderer();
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
    this.clearActiveBanner();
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

    // First-completion Contract Salvage bounty earned during this sortie (for Debrief display).
    // Durable payment diffs strictly against stored `completedIds` inside `StorageAdapterV3`.
    let contractSalvageBonus = 0;
    if (rewardsEnabled && outcome !== 'abort') {
      for (const cid of new Set(world.economy.completedContractIds)) {
        if (!this.runStartCompletedContractIds.includes(cid)) {
          contractSalvageBonus += getContractDef(cid)?.rewardSalvage ?? 0;
        }
      }
    }

    // Apply only run statistics onto the pre-settlement save; `commitSortieSettlement`
    // performs the single atomic reward credit so rewards are never double-counted.
    // Boss Practice (`rewardsEnabled === false`) makes zero save mutations.
    let statsOnlyBase: SquadronSaveV3 = this.save;
    if (rewardsEnabled) {
      const withStats = applyDebriefPayoutV3(this.save, EMPTY_REWARDS, statsUpdate);
      const isTrueCampaignClear =
        outcome === 'victory' &&
        world.rules.kind === 'campaign' &&
        world.rules.fullClearEligible &&
        world.economy.trueClear;
      const bestCampaignTicks = isTrueCampaignClear
        ? withStats.bestCampaignTicks === null
          ? world.tick
          : Math.min(withStats.bestCampaignTicks, world.tick)
        : withStats.bestCampaignTicks;
      const maxThreatCleared = isTrueCampaignClear
        ? Math.max(withStats.maxThreatCleared, world.rules.threatRank)
        : withStats.maxThreatCleared;
      statsOnlyBase = {
        ...withStats,
        bestCampaignTicks,
        maxThreatCleared,
        updatedAtIso: nowIso,
      };
    }

    // Storage-less fallback: banked checkpoint rewards were already applied to `this.save`
    // by `commitSectorCheckpoint`, so only the uncredited remainder may be paid here.
    const alreadyBanked =
      this.checkpoint !== null && (this.checkpoint.ownerRunId === runId || this.checkpoint.runId === runId)
        ? this.checkpoint.bankedRewards
        : EMPTY_REWARDS;
    const fallbackRewards = uncreditedRewards(rewards, alreadyBanked);
    const buildFallbackSave = (base: SquadronSaveV3): SquadronSaveV3 =>
      rewardsEnabled
        ? {
            ...applyDebriefPayoutV3(base, fallbackRewards, statsUpdate),
            bestCampaignTicks: statsOnlyBase.bestCampaignTicks,
            maxThreatCleared: statsOnlyBase.maxThreatCleared,
            updatedAtIso: nowIso,
            settledRunIds: base.settledRunIds.includes(runId) ? base.settledRunIds : [...base.settledRunIds, runId],
          }
        : base;
    const memoryFallbackSave = buildFallbackSave(this.save);

    const activePilots = world.players.filter((p) => p.active);
    const totalKills = activePilots.reduce((sum, p) => sum + p.stats.kills, 0);
    const totalGrazes = activePilots.reduce((sum, p) => sum + p.stats.grazes, 0);
    const retrofitsTaken: RetrofitId[] = [];
    const boonsById = new Map<string, ActiveBoonEntry>();
    const hammersSeen = new Set<string>();
    const hammersTaken: ActiveHammerEntry[] = [];
    for (const p of activePilots) {
      for (const rf of p.retrofits) {
        if (!retrofitsTaken.includes(rf)) retrofitsTaken.push(rf);
      }
      for (const b of p.boons) {
        const existing = boonsById.get(b.boonId);
        if (existing === undefined || b.rank > existing.rank) {
          boonsById.set(b.boonId, { ...b });
        }
      }
      for (const h of p.hammers) {
        const key = `${h.weaponId}:${h.hammerId}`;
        if (!hammersSeen.has(key)) {
          hammersSeen.add(key);
          hammersTaken.push({ ...h });
        }
      }
    }
    const boonsTaken = Array.from(boonsById.values());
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
      boonsTaken,
      hammersTaken,
      contractSalvageBonus,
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
    const settlementReq: SettlementCommitRequestV3 = {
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
    const commit: Promise<SquadronSaveV3> =
      storage === null
        ? Promise.resolve().then(() => {
            this.save = { ...memoryFallbackSave, settings: this.save.settings };
            return this.save;
          })
        : this.enqueueStorage(settlementScope, async () => {
            try {
              const next = await storage.commitSortieSettlement(settlementReq);
              this.save = this.mergeIncomingSave(next);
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
          rewardsEnabled &&
          this.runId === runId &&
          this.checkpoint !== null &&
          (this.checkpoint.ownerRunId === runId || this.checkpoint.runId === runId)
        ) {
          this.checkpoint = null;
        }
        if (
          rewardsEnabled &&
          this.runId === runId &&
          this.storedCheckpoint !== null &&
          (this.storedCheckpoint.ownerRunId === runId || this.storedCheckpoint.runId === runId)
        ) {
          this.storedCheckpoint = null;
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
    if (storage === null || world.rules.kind === 'boss_practice' || !world.rules.rewardsEnabled) return;
    const registry = this.registryForWorld(world);
    const campaignOrder = resolveCampaignOrder(registry, world.timeline.sectorId);
    const p1Loadout = at(world.players, 0).loadout;
    const p2Loadout = world.mode === 'coop' ? at(world.players, 1).loadout : null;
    const launchSpec: LaunchRunSpec = this.activeLaunchSpec ?? {
      rules: world.rules,
      seed: this.currentSeed,
      mode: world.mode,
      sectorStart: (campaignOrder[world.rules.startSectorIndex] ?? world.timeline.sectorId) as SectorId,
      p1Loadout,
      p2Loadout,
      startWeaponLevel: at(world.players, 0).weaponLevel,
      initialAutofire: [at(world.players, 0).autofireEnabled, at(world.players, 1).autofireEnabled],
      ownedBlueprints: [],
      alreadyClearedBossIds: [...this.runStartClearedBossIds],
      initialRerolls: world.retrofitOffer.sharedRerollsRemaining,
      mirrorRanks: { ...this.save.mirrorRanks },
    };
    const checkpoint: RunCheckpointV3 = {
      schemaVersion: 3,
      ownerRunId: this.runId,
      runId: this.runId,
      savedAtIso: new Date().toISOString(),
      simSchemaVersion: SIM_SCHEMA_VERSION,
      contentHash: registry.contentHash,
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
      this.save = this.mergeIncomingSave(res.squadron);
      if (res.ok) {
        if (this.runId === checkpoint.runId && this.world === world) this.checkpoint = checkpoint;
      } else if (res.conflict === 'foreign_checkpoint_owner') {
        this.storageWarning = 'An older run checkpoint is still saved — settle or discard it before checkpointing a new run.';
        const foreign = await storage.loadCheckpoint(SIM_SCHEMA_VERSION, CONTENT_HASH).catch(() => null);
        if (foreign !== null) {
          this.checkpoint = foreign;
          this.storedCheckpoint = foreign;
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
    this.sectorLoadErrorBanner = null;
    this.activeStingerTrack = null;
    this.lastBossPhaseIndex = -1;
    this.clearActiveBanner();
    this.draftChosen = [null, null];
    this.lastDraftPickIndex = 0;
    this.audio.setTempoScale(1.0);
    this.audio.clearPendingDelayed();
    this.activeRunRegistry = null;
    this.world = null;
    this.recorder = null;
    this.lastReplay = null;
    this.debrief = null;
    // With the pin released, any ROM library removal or replacement that happened during the sortie
    // reaches the renderer now, so the next launch paints the library (or nothing) immediately.
    this.syncClassicTilemapsToRenderer();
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
          const trackId = isClassicSectorId(world.timeline.sectorId)
            ? resolveSectorDef(this.registryForWorld(world), world.timeline.sectorId).trackId
            : trackForSector(world.timeline.sectorId);
          this.audio.playMusic(trackId);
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
    // v0.4 Boss Practice: ZERO Squadron Rank gate!
    // Phases 1..3 unlocked immediately on first boss reach; weaponLevel floored at sector par up to 6.
    if (!this.save.unlockedBossPractice.includes(selection.bossId)) return false;
    if (selection.phase < 1 || selection.phase > 3) return false;
    const sectorIdx = sectorIndexForBoss(selection.bossId);
    const par = PAR_BUILD_BY_SECTOR[sectorIdx] ?? PAR_BUILD_BY_SECTOR[0];
    if (selection.weaponLevel < par.parWeaponLevel || selection.weaponLevel > 6) return false;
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
    const override = opts?.p1PrimaryWeapon;
    const p1: PilotLoadoutV3 = {
      airframeId: p1Base.airframeId,
      primaryWeaponId: override ?? p1Base.primaryWeaponId,
      secondaryWeaponId: null,
    };
    const p2: PilotLoadoutV3 = {
      airframeId: this.save.p2Loadout.airframeId,
      primaryWeaponId: this.save.p2Loadout.primaryWeaponId,
      secondaryWeaponId: null,
    };
    const campaignWeaponLevel = sortie.kind === 'campaign' ? opts?.startWeaponLevel : undefined;
    const useClassicCampaign =
      sortie.kind === 'campaign' && this.campaignMode === 'classic' && this.classicRegistry !== null;
    const activeOrder: readonly CampaignSectorId[] = useClassicCampaign
      ? (this.classicRegistry!.classicSectorOrder ?? CLASSIC_SECTOR_ORDER)
      : CONTENT_REGISTRY.sectorOrder;
    this.hangarFocusTarget = null;
    this.launchSortie({
      mode,
      p1,
      p2,
      ...(campaignWeaponLevel !== undefined ? { startWeaponLevel: campaignWeaponLevel } : {}),
      ...(useClassicCampaign ? { sectorId: 'classic_s1' as CampaignSectorId } : {}),
      seed: freshSeed(),
      maxSectorIndex: Math.max(0, activeOrder.length - 1),
      evolution: null,
      sortie,
    });
  }

  resumeCheckpoint(): void {
    const storage = this.storage;
    const checkpoint = this.checkpoint;
    if (storage === null || checkpoint === null) return;
    const runId = checkpoint.ownerRunId || checkpoint.runId;
    // Re-validate the owning registry BEFORE taking any resume lease or mutating state: a Classic
    // checkpoint needs the hydrated overlay with a matching hash, a Core one the core registry.
    const isClassic = isClassicSectorId(checkpoint.nextSectorId);
    const registry = isClassic ? this.classicRegistry : CONTENT_REGISTRY;
    if (registry === null || registry.contentHash !== checkpoint.contentHash) {
      this.checkpoint = null;
      this.audio.playUi('ui_error');
      this.pushSnapshot();
      return;
    }
    const seq = ++this.transitionSeq;
    void this.enqueueStorage('resume', async () => {
      try {
        const cp = await storage.consumeCheckpointForResume(runId, {
          simSchemaVersion: SIM_SCHEMA_VERSION,
          contentHash: registry.contentHash,
        });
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
            this.storedCheckpoint = null;
          }
          this.storageWarning = storage.durabilityWarning ?? storage.retiredCheckpointNotice;
          this.pushSnapshot();
          return;
        }
        const world = deserializeWorldState(cp.worldSnapshot);
        const spec = cp.launchSpec;
        this.preparingSector = true;
        this.preparedSectorId = null;
        this.sectorLoadErrorBanner = null;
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
        this.clearActiveBanner();
        this.draftChosen = [null, null];
        this.lastDraftPickIndex = world.retrofitOffer.pickIndex;
        this.lastPhase = world.phase;
        this.lastBossActive = world.boss.active;
        this.lastRetrofitActive = world.retrofitOffer.active;
        this.maxMedalChainBps = world.economy.medalChainBps;
        this.peakWeaponLevel = this.computePeakWeaponLevel(world);
        this.lastSectorIndex = world.timeline.sectorIndex;
        this.currentSeed = spec.seed;
        this.currentMaxSectorIndex = cp.maxSectorIndex ?? spec.rules.maxSectorIndex;
        // Restore frozen launch inputs from RunCheckpointV3 — never reload live Hangar state.
        // Exclude contracts already completed during this run before the checkpoint so Debrief
        // still displays the earned bounty while storage diffs against durable `completedIds`.
        const completedDuringRunBeforeResume = new Set<ContractId>([
          ...(cp.bankedRewards.completedContractIds ?? []),
          ...world.economy.completedContractIds,
        ]);
        this.runStartClearedBossIds = [...(spec.alreadyClearedBossIds ?? [])];
        this.runStartCompletedContractIds = this.save.contracts.completedIds.filter(
          (cid) => !completedDuringRunBeforeResume.has(cid),
        );
        this.activeLaunchSpec = spec;
        this.activeSortieSelection = sortieSelectionFromSpec(spec);
        this.runId = cp.ownerRunId || cp.runId;
        this.lastLaunch = null;
        // The resumed world flies on the registry it was checkpointed with, and later Sortie Again /
        // retry launches stay in its campaign mode.
        this.activeRunRegistry = registry;
        this.campaignMode = isClassic ? 'classic' : 'core';
        this.world = world;
        this.recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, registry.contentHash));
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
    const target = this.checkpoint ?? this.storedCheckpoint;
    const wasResumable = this.checkpoint !== null;
    this.checkpoint = null;
    this.storedCheckpoint = null;
    this.tabLockConflict = false;
    this.pushSnapshot();
    if (storage === null || target === null) return;
    const targetRunId = target.ownerRunId || target.runId;
    void this.enqueueStorage('checkpoint', async () => {
      const discarded = await storage.discardUnlockedCheckpoint(targetRunId);
      if (discarded) {
        if (this.checkpoint !== null && (this.checkpoint.ownerRunId === targetRunId || this.checkpoint.runId === targetRunId)) {
          this.checkpoint = null;
        }
        if (this.storedCheckpoint !== null && (this.storedCheckpoint.ownerRunId === targetRunId || this.storedCheckpoint.runId === targetRunId)) {
          this.storedCheckpoint = null;
        }
        this.tabLockConflict = false;
        const refreshed = await storage.loadSquadron();
        if (refreshed !== null) this.save = this.mergeIncomingSave(refreshed);
      } else {
        // Another tab holds this run's lease and is still flying it: deleting or tombstoning the
        // checkpoint here would block that tab's checkpointing and final payout, so it stays put.
        this.storedCheckpoint = target;
        if (wasResumable) this.checkpoint = target;
        this.tabLockConflict = true;
        this.storageWarning =
          'Another tab is currently flying this sortie; close it before discarding its checkpoint.';
      }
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
    const isOwnRun = (cp: RunCheckpointV3 | null): boolean =>
      cp !== null && (cp.ownerRunId === currentRunId || cp.runId === currentRunId);
    if (isOwnRun(this.checkpoint)) {
      this.checkpoint = null;
    }
    if (isOwnRun(this.storedCheckpoint)) {
      this.storedCheckpoint = null;
    }
    if (this.world !== null && (this.world.phase === 'Playing' || this.world.phase === 'RetrofitOffer')) {
      void this.handleSortieEnd('abort');
    }
    this.leaveCombat('hangar');
  }

  submitDraftPick(pilot: 0 | 1, action: RetrofitCommandAction): void {
    this.submitRetrofitAction(pilot, action);
  }

  submitRetrofitAction(pilot: 0 | 1, action: RetrofitCommandAction): void {
    const world = this.world;
    if (world === null || world.phase !== 'RetrofitOffer') return;
    const beforeCount = world.events.count;
    const prevPickIndex = world.retrofitOffer.pickIndex;
    const pickedOption: DraftOption | null =
      action === 'reroll'
        ? null
        : (world.retrofitOffer.draftOptions[pilot][action === 'pick_0' ? 0 : action === 'pick_1' ? 1 : 2] ?? null);
    const cmd: RetrofitCommand = { atTick: world.tick, pilot, action };
    const ok = applyRetrofitCommand(world, cmd, this.registryForWorld(world));
    if (!ok) {
      this.audio.playUi('ui_error');
      return;
    }
    if (world.retrofitOffer.active && world.retrofitOffer.pickIndex === prevPickIndex) {
      if (action !== 'reroll' && pickedOption !== null) {
        this.draftChosen[pilot] = { ...pickedOption };
      }
    } else {
      this.draftChosen = [null, null];
      this.lastDraftPickIndex = world.retrofitOffer.pickIndex;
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
      if (world.mode === 'coop') {
        const validation = this.inputPoller.validateCoopInputs();
        this.coopInputStatus = {
          valid: validation.valid,
          reason: validation.reason,
          p1Source: validation.p1Source,
          p2Source: validation.p2Source,
        };
        if (!validation.valid) {
          this.paused = true;
        }
      }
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

  setCampaignMode(mode: CampaignMode): void {
    if (mode === 'classic' && (!this.classicRomReady || this.classicRegistry === null)) {
      this.audio.playUi('ui_error');
      return;
    }
    if (this.campaignMode === mode) return;
    this.campaignMode = mode;
    this.classicRomError = null;
    this.pushSnapshot();
  }

  async importClassicRom(bytes: Uint8Array): Promise<boolean> {
    const seq = ++this.classicRomMutationSeq;
    try {
      const extracted = extractRomFromBytes(bytes);
      const parsed = parseFireSharkRom(extracted.bytes);
      const registry = buildClassicCampaignRegistry(parsed, CONTENT_REGISTRY);
      await saveClassicRomData(parsed).catch(() => undefined);
      if (seq !== this.classicRomMutationSeq) return false;
      this.classicRegistry = registry;
      this.classicRomReady = true;
      this.classicRomTitle = parsed.romTitle.trim() || parsed.romDomesticTitle.trim() || 'FIRE SHARK';
      this.classicRomStageCount = parsed.stages.length;
      this.classicRomSpawnCount = parsed.spawns.length;
      this.classicRomError = null;
      this.campaignMode = 'classic';
      this.syncClassicTilemapsToRenderer();
      this.audio.playUi('ui_confirm');
      this.pushSnapshot();
      await this.refreshResumableCheckpoint();
      if (seq !== this.classicRomMutationSeq) return true;
      this.pushSnapshot();
      return true;
    } catch (err: unknown) {
      if (seq !== this.classicRomMutationSeq) return false;
      const rawMessage = err instanceof Error ? err.message : '';
      this.classicRomError = formatClassicRomError(rawMessage);
      this.audio.playUi('ui_error');
      this.pushSnapshot();
      return false;
    }
  }

  async removeClassicRom(): Promise<void> {
    const seq = ++this.classicRomMutationSeq;
    try {
      await clearClassicRomData();
    } catch {
      // Session memory tombstone in romCampaignStore stays authoritative; never crash removal.
    }
    if (seq !== this.classicRomMutationSeq) return;
    this.classicRegistry = null;
    this.classicRomReady = false;
    this.classicRomTitle = null;
    this.classicRomStageCount = 0;
    this.classicRomSpawnCount = 0;
    this.classicRomError = null;
    this.campaignMode = 'core';
    this.syncClassicTilemapsToRenderer();
    this.audio.playUi('ui_cancel');
    this.pushSnapshot();
    await this.refreshResumableCheckpoint();
    if (seq !== this.classicRomMutationSeq) return;
    this.pushSnapshot();
  }

  /* ------------------------------------------------------------------ */
  /* 3-Tab Mirror Hangar Actions (Transactional V3)                      */
  /* ------------------------------------------------------------------ */

  upgradeMirrorNode(nodeId: MirrorNodeId): boolean {
    return this.commitHangar((save) => upgradeMirrorNodeV3(save, nodeId), { playCraftCues: true });
  }

  setLoadout(pilot: 0 | 1, patch: Partial<PilotLoadoutV3>): void {
    const key = pilot === 0 ? 'p1Loadout' : 'p2Loadout';
    this.commitHangar(
      (s) => {
        const nextLoadout = validateAndPatchLoadoutV3(s, s[key], patch);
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

  updatePilotLoadout(pilot: 0 | 1, patch: Partial<PilotLoadout>): void {
    const v3Patch: {
      airframeId?: AirframeId;
      primaryWeaponId?: WeaponId;
      secondaryWeaponId?: WeaponId | null;
    } = {};
    if (patch.airframeId !== undefined) v3Patch.airframeId = patch.airframeId;
    if (patch.primaryWeaponId !== undefined) v3Patch.primaryWeaponId = patch.primaryWeaponId;
    if (patch.secondaryWeaponId !== undefined) v3Patch.secondaryWeaponId = patch.secondaryWeaponId;
    this.setLoadout(pilot, v3Patch);
  }

  unlockAirframe(airframeId: AirframeId, equipForPilot?: 0 | 1): boolean {
    return this.commitHangar(
      (save) => {
        const unlocked = unlockAirframeV3(save, airframeId);
        if (unlocked === null) return null;
        if (equipForPilot === undefined) return unlocked;
        const key = equipForPilot === 0 ? 'p1Loadout' : 'p2Loadout';
        const nextLoadout = sanitizeLoadoutV3(unlocked, { ...unlocked[key], airframeId }, CONTENT_REGISTRY);
        return { ...unlocked, [key]: nextLoadout };
      },
      { playCraftCues: true },
    );
  }

  selectAirframe(pilot: 0 | 1, airframeId: AirframeId): void {
    this.setLoadout(pilot, { airframeId });
  }

  purchaseLivery(liveryId: LiveryId, equipForPilot?: 0 | 1): boolean {
    return this.commitHangar(
      (save) => {
        const purchased = purchaseLiveryV3(save, liveryId);
        if (purchased === null) return null;
        if (equipForPilot === undefined) return purchased;
        return equipLiveryV3(purchased, equipForPilot, liveryId) ?? purchased;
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
    this.commitHangar((save) => equipLiveryV3(save, pilot, liveryId), {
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
    return this.commitHangar((save) => armContractV3(save, contractId), { playCraftCues: true });
  }

  clearContract(): void {
    this.armContract(null);
  }

  // Retired V2 Hangar actions (kept as no-ops until post-W3 GameActions cleanup).
  equipModule(_pilot: 0 | 1, _slot: ModuleSlot, _moduleId: ModuleId | null, _tier?: ModuleTier): void {
    this.audio.playUi('ui_error');
  }

  craftEvolution(_evolutionId: EvolutionId, _equipForPilot?: 0 | 1): boolean {
    this.audio.playUi('ui_error');
    return false;
  }

  craftModuleTier(_moduleId: ModuleId, _tier: ModuleTier, _equipForPilot?: 0 | 1): boolean {
    this.audio.playUi('ui_error');
    return false;
  }

  unlockBlueprintWithFragments(_blueprintId: BlueprintId): boolean {
    this.audio.playUi('ui_error');
    return false;
  }

  unlockMasteryNode(_weaponId: WeaponId, _nodeIndex: number): boolean {
    this.audio.playUi('ui_error');
    return false;
  }

  savePreset(_slotIndex: number, _name?: string, _pilot: 0 | 1 = 0): boolean {
    this.audio.playUi('ui_error');
    return false;
  }

  applyPreset(_slotIndex: number, _pilot: 0 | 1): boolean {
    this.audio.playUi('ui_error');
    return false;
  }

  private computePeakWeaponLevel(world: WorldState): WeaponLevel {
    let peak: WeaponLevel = 1;
    for (const p of world.players) {
      if (p.active && p.weaponLevel > peak) peak = p.weaponLevel;
    }
    return peak;
  }

  updateSettings(patch: Partial<UserSettingsSave>): void {
    const seq = ++this.settingsMutationSeq;
    const prevSettings = this.save.settings;
    const nextSettings: UserSettingsSave = { ...prevSettings, ...patch };
    this.save = { ...this.save, settings: nextSettings };
    this.applySettingsToServices(nextSettings);
    this.pushSnapshot();
    const storage = this.storage;
    if (storage === null) return;
    this.pendingSettingsWrites += 1;
    void this.enqueueStorage('settings', async () => {
      try {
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
      } catch (err: unknown) {
        if (seq === this.settingsMutationSeq) {
          const persisted = await storage.loadSquadron().catch(() => null);
          const rolledBackSettings = persisted?.settings ?? prevSettings;
          this.save = { ...this.save, settings: rolledBackSettings };
          this.applySettingsToServices(this.save.settings);
        }
        throw err;
      } finally {
        this.pendingSettingsWrites -= 1;
      }
    }).catch((err: unknown) => {
      const detail = err instanceof Error && err.message.length > 0 ? err.message : 'Storage write failed.';
      this.storageWarning = `Failed to save settings: ${detail}`;
      this.audio.playUi('ui_error');
      this.pushSnapshot();
    });
  }

  /**
   * Executes a Hangar mutation via transactional `commitHangarMutation(fn)` against durable
   * V3 storage, publishing UI snapshot & confirmation cues only after the commit resolves.
   */
  private commitHangar(
    mutate: (save: SquadronSaveV3) => SquadronSaveV3 | null,
    opts?: {
      readonly playCraftCues?: boolean;
      readonly afterCommit?: (res: HangarMutationResultV3) => void;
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
        this.save = this.mergeIncomingSave(res.squadron);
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
        const replayRegistry = this.resolveRegistryForContentHash(replay.contentHash);
        if (replay.simSchemaVersion !== SIM_SCHEMA_VERSION || replay.contentHash !== replayRegistry.contentHash) {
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
            stepWorld(world, p1Mask, p2Mask, replayRegistry, {
              alreadyUnlockedBlueprints: replay.alreadyUnlockedBlueprints ?? [],
              alreadyClearedBossIds: replay.alreadyClearedBossIds ?? [],
              maxSectorIndex: replay.finalSectorIndex,
            }),
          (file) => this.buildWorldFromHeader(file),
          (world, cmd) => applyRetrofitCommand(world, cmd, replayRegistry),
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
        const patchLoadout = (base: PilotLoadoutV3): PilotLoadoutV3 => ({
          airframeId: opts?.airframeId ?? base.airframeId,
          primaryWeaponId: opts?.weapon ?? base.primaryWeaponId,
          secondaryWeaponId: null,
        });
        const p1 = patchLoadout(this.save.p1Loadout);
        const p2 = patchLoadout(this.save.p2Loadout);
        const directSectorIdx =
          opts?.sectorId !== undefined
            ? isClassicSectorId(opts.sectorId)
              ? (this.classicRegistry?.classicSectorOrder ?? CLASSIC_SECTOR_ORDER).indexOf(opts.sectorId)
              : CONTENT_REGISTRY.sectorOrder.indexOf(opts.sectorId)
            : -1;
        this.launchSortie({
          mode: opts?.mode ?? 'solo',
          p1,
          p2,
          startWeaponLevel: opts?.startWeaponLevel ?? 1,
          seed,
          ...(opts?.sectorId !== undefined ? { sectorId: opts.sectorId } : {}),
          maxSectorIndex: opts?.maxSectorIndex ?? (directSectorIdx >= 0 ? directSectorIdx : 0),
          evolution: opts?.evolution ?? null,
          ...(opts?.mirrorRanks !== undefined ? { mirrorRanksOverride: opts.mirrorRanks } : {}),
          ...(opts?.segmentIndex !== undefined && opts.segmentIndex !== 0 ? { skipVanguardDrop: true } : {}),
        });
        if (opts?.liveryIds !== undefined) {
          this.renderer?.setLiveries(opts.liveryIds[0], opts.liveryIds[1]);
        }
        if (opts?.segmentIndex !== undefined && this.world !== null) {
          const directRegistry = this.registryForWorld(this.world);
          const sector = resolveSectorDef(directRegistry, this.world.timeline.sectorId);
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
              seg.kind === 'fixed_set_piece' || seg.kind === 'scroll_map'
                ? seg.scrollSpeedFx
                : seg.kind === 'elastic_transit'
                  ? seg.baseScrollSpeedFx
                  : 256;
            if (seg.kind === 'boss') {
              if (sector.bossId !== null && !this.world.boss.active) {
                spawnBoss(this.world, sector.bossId, directRegistry);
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
        // cleanly to Victory Debrief instead of advancing into Sector 2's DraftOffer.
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
        settleBossOutcome(world, CONTENT_REGISTRY, [], this.runStartClearedBossIds);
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
        const nextMirrorRanks: Record<MirrorNodeId, number> = {
          ...createDefaultMirrorRanks(),
          ...this.save.mirrorRanks,
          ...(patch.mirrorRanks ?? {}),
        };
        const rawPatchMirror = patch.mirrorRanks as Readonly<Record<string, number>> | undefined;
        if (
          rawPatchMirror !== undefined &&
          rawPatchMirror['mirror_graze_collector'] === undefined &&
          (rawPatchMirror['mirror_dual_hardpoint'] ?? 0) >= 1
        ) {
          nextMirrorRanks.mirror_graze_collector = 1;
        }
        const mergeLoadoutV3 = (
          base: PilotLoadoutV3,
          override?: Partial<PilotLoadoutV3> & Partial<PilotLoadout>,
        ): PilotLoadoutV3 => {
          if (override === undefined) return { ...base, secondaryWeaponId: null };
          return {
            airframeId: override.airframeId ?? base.airframeId,
            primaryWeaponId:
              override.primaryWeaponId !== undefined
                ? (migrateLegacyWeaponId(override.primaryWeaponId) ?? base.primaryWeaponId)
                : base.primaryWeaponId,
            secondaryWeaponId: null,
          };
        };
        const candidate: SquadronSaveV3 = applyMilestoneUnlocksV3({
          ...this.save,
          ...(patch.salvage !== undefined ? { salvage: patch.salvage } : {}),
          ...(patch.unlockedAirframes !== undefined ? { unlockedAirframes: [...patch.unlockedAirframes] } : {}),
          ...(patch.unlockedWeapons !== undefined ? { unlockedWeapons: [...patch.unlockedWeapons] } : {}),
          ...(patch.unlockedLiveries !== undefined ? { unlockedLiveries: [...patch.unlockedLiveries] } : {}),
          ...(patch.equippedLiveries !== undefined ? { equippedLiveries: [patch.equippedLiveries[0], patch.equippedLiveries[1]] } : {}),
          ...(patch.contracts !== undefined ? { contracts: { armedId: patch.contracts.armedId, completedIds: [...patch.contracts.completedIds] } } : {}),
          ...(patch.clearedBossIds !== undefined ? { clearedBossIds: [...patch.clearedBossIds] } : {}),
          ...(patch.reachedBossIds !== undefined ? { reachedBossIds: [...patch.reachedBossIds] } : {}),
          ...(patch.unlockedBossPractice !== undefined ? { unlockedBossPractice: [...patch.unlockedBossPractice] } : {}),
          ...(patch.unlockedActCiphers !== undefined ? { unlockedActCiphers: patch.unlockedActCiphers } : {}),
          ...(patch.threatRankUnlocked !== undefined ? { threatRankUnlocked: patch.threatRankUnlocked } : {}),
          ...(patch.maxThreatCleared !== undefined ? { maxThreatCleared: patch.maxThreatCleared } : {}),
          ...(patch.bestSectorTicks !== undefined ? { bestSectorTicks: { ...patch.bestSectorTicks } } : {}),
          ...(patch.bestCampaignTicks !== undefined ? { bestCampaignTicks: patch.bestCampaignTicks } : {}),
          ...(patch.settledRunIds !== undefined ? { settledRunIds: [...patch.settledRunIds] } : {}),
          ...(patch.coopModeEnabled !== undefined ? { coopModeEnabled: patch.coopModeEnabled } : {}),
          ...(patch.settings !== undefined ? { settings: { ...this.save.settings, ...patch.settings } } : {}),
          ...(patch.stats !== undefined ? { stats: { ...this.save.stats, ...patch.stats } } : {}),
          mirrorRanks: nextMirrorRanks,
          p1Loadout: mergeLoadoutV3(this.save.p1Loadout, patch.p1Loadout),
          p2Loadout: mergeLoadoutV3(this.save.p2Loadout, patch.p2Loadout),
          updatedAtIso: patch.updatedAtIso ?? new Date().toISOString(),
        });
        const storage = this.storage;
        if (storage === null) {
          this.save = candidate;
          this.applySettingsToServices(this.save.settings);
          this.syncRendererLiveries(this.save);
          this.pushSnapshot();
          return;
        }
        await this.enqueueStorage('hangar', async () => {
          await storage.saveSquadron(candidate);
          this.save = candidate;
          if (opts?.seedCheckpointSectorId !== undefined) {
            const cpSectorId = opts.seedCheckpointSectorId;
            const cpSectorIndex = Math.max(0, CONTENT_REGISTRY.sectorOrder.indexOf(cpSectorId));
            const cpRunId = `test_cp_${cpSectorId}`;
            const p1Resolved = resolvePilotLoadoutV3(candidate.p1Loadout, candidate.mirrorRanks, CONTENT_REGISTRY);
            const cpRules: RunRules = {
              ...DEFAULT_RUN_RULES,
              kind: 'campaign',
              startSectorIndex: cpSectorIndex,
              maxSectorIndex: Math.max(cpSectorIndex, CONTENT_REGISTRY.sectorOrder.length - 1),
              maxWeaponLevel: 6,
              mirrorDisabled: false,
              initialDraftQueue: [],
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
              ownedBlueprints: [],
              alreadyClearedBossIds: [...candidate.clearedBossIds],
              initialRerolls: candidate.mirrorRanks.mirror_rerolls ?? 0,
              mirrorRanks: { ...candidate.mirrorRanks },
            };
            const cpWorld = buildWorldFromLaunchSpec(cpSpec, CONTENT_REGISTRY, CONTENT_HASH);
            const checkpoint: RunCheckpointV3 = {
              schemaVersion: 3,
              ownerRunId: cpRunId,
              runId: cpRunId,
              savedAtIso: candidate.updatedAtIso,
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
              squadron: candidate,
            });
            this.save = this.mergeIncomingSave(res.squadron);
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
      exportSaveJsonForTest: () => exportSaveJsonV3(this.save),
      importSaveJsonForTest: (raw) => importSaveJsonV3(raw),
      dispatchTestKey: (code, down) => {
        if (down) this.inputPoller.onKeyDown(code);
        else this.inputPoller.onKeyUp(code);
      },
    };
  }

  private buildWorldFromHeader(header: ReplayHeader): WorldState {
    return buildWorldFromLaunchSpec(
      launchSpecFromReplayHeader(header),
      this.resolveRegistryForContentHash(header.contentHash),
      header.contentHash,
    );
  }

  /* ------------------------------------------------------------------ */
  /* HUD snapshot                                                        */
  /* ------------------------------------------------------------------ */

  private pilotBuildHud(p: WorldState['players'][number], world: WorldState): PilotBuildHudSummary {
    const sponsorCounts: Partial<Record<SponsorId, number>> = {};
    for (const entry of p.boons) {
      const def = BOONS[entry.boonId];
      if (def === undefined) continue;
      if (def.duoSponsors !== null) {
        const [s0, s1] = def.duoSponsors;
        sponsorCounts[s0] = (sponsorCounts[s0] ?? 0) + 1;
        if (s1 !== s0) {
          sponsorCounts[s1] = (sponsorCounts[s1] ?? 0) + 1;
        }
      } else {
        sponsorCounts[def.sponsorId] = (sponsorCounts[def.sponsorId] ?? 0) + 1;
      }
    }
    const windDir: -1 | 0 | 1 =
      world.boss.windForceFx < 0 ? -1 : world.boss.windForceFx > 0 ? 1 : 0;
    return {
      hammers: p.hammers.map((h) => ({ ...h })),
      sponsorCounts,
      totalBoons: p.boons.length,
      surplusPCount: p.surplusPCount,
      surplusPTarget: OVERCHARGE_SURPLUS_P_INTERVAL,
      chilled: p.chillTicks > 0,
      chillTicks: p.chillTicks,
      windDir,
    };
  }

  private pilotHud(p: WorldState['players'][number], world: WorldState, maxWeaponLevel: WeaponLevel): PilotHudSnapshot {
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
      bombFragmentPercent: computeBombFragmentPercent(p.bombFragmentGauge, loadout.maxBombs),
      capacitorLockoutTicks: p.capacitorLockoutTicks,
      chargeMintCooldownTicks: p.chargeMintCooldownTicks,
      minChargeRechargeTicks: mirrorMinChargeRechargeTicks(loadout, world.rules.mirrorDisabled),
      activeWeaponId,
      primaryWeaponId: loadout.primaryWeaponId,
      activeWeaponSlot: p.activeWeaponSlot,
      activeEvolutionId,
      secondaryWeaponId: loadout.secondaryWeaponId,
      weaponLevel: p.weaponLevel,
      maxWeaponLevel,
      pProgress: p.pProgress,
      swapRampTicksRemaining: p.swapRampTicksRemaining,
      avionicsCooldownRemaining: p.avionicsCooldownRemaining,
      autofireEnabled: p.autofireEnabled,
      focusHeld:
        !this.paused &&
        !this.preparingSector &&
        world.phase === 'Playing' &&
        (p.prevInputMask & INPUT_BIT.FOCUS) !== 0,
      retrofits: [...p.retrofits],
      boons: p.boons.map((b) => ({ ...b })),
      build: this.pilotBuildHud(p, world),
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

  private draftOfferHud(world: WorldState | null): DraftOfferHudSnapshot {
    const offer = world?.retrofitOffer ?? null;
    if (offer === null) return createEmptyDraftOfferHud();
    return {
      active: offer.active,
      draftKind: offer.draftKind,
      isBossDraft: offer.isBossDraft,
      pickIndex: offer.pickIndex,
      pendingQueue: [...offer.pendingQueue],
      draftTotal: offer.draftTotal,
      sharedRerollsRemaining: offer.sharedRerollsRemaining,
      options: [
        offer.draftOptions[0].map((opt) => ({ ...opt })),
        offer.draftOptions[1].map((opt) => ({ ...opt })),
      ],
      confirmed: [offer.confirmed[0], offer.confirmed[1]],
      rerollCounts: [offer.rerollCounts[0], offer.rerollCounts[1]],
      chosen: [
        this.draftChosen[0] !== null ? { ...this.draftChosen[0] } : null,
        this.draftChosen[1] !== null ? { ...this.draftChosen[1] } : null,
      ],
    };
  }

  private budgetHud(loadout: PilotLoadoutV3): PowerBudgetReadout {
    const mirrorDisabled = this.save.contracts.armedId === 'contract_purist_run';
    return computeLoadoutPowerBudget(
      resolvePilotLoadoutV3(loadout, this.save.mirrorRanks, CONTENT_REGISTRY, { mirrorDisabled }),
    );
  }

  private getSaveHudProjections(): {
    readonly legacySave: SquadronSaveV2;
    readonly mirrorNodes: readonly MirrorHudNode[];
    readonly p1Budget: PowerBudgetReadout;
    readonly p2Budget: PowerBudgetReadout;
  } {
    const save = this.save;
    if (
      this.cachedSaveRef === save &&
      this.cachedLegacySave !== null &&
      this.cachedMirrorNodes !== null &&
      this.cachedP1Budget !== null &&
      this.cachedP2Budget !== null
    ) {
      return {
        legacySave: this.cachedLegacySave,
        mirrorNodes: this.cachedMirrorNodes,
        p1Budget: this.cachedP1Budget,
        p2Budget: this.cachedP2Budget,
      };
    }
    const legacySave = projectV3ToLegacySaveV2(save);
    const mirrorNodes = buildMirrorHudNodes(save);
    const p1Budget = this.budgetHud(save.p1Loadout);
    const p2Budget = this.budgetHud(save.p2Loadout);
    this.cachedSaveRef = save;
    this.cachedLegacySave = legacySave;
    this.cachedMirrorNodes = mirrorNodes;
    this.cachedP1Budget = p1Budget;
    this.cachedP2Budget = p2Budget;
    return { legacySave, mirrorNodes, p1Budget, p2Budget };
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
    const maxWeaponLevel: WeaponLevel = world?.rules.maxWeaponLevel ?? 6;
    const { legacySave, mirrorNodes, p1Budget, p2Budget } = this.getSaveHudProjections();
    const sectorId = world?.timeline.sectorId ?? (CONTENT_REGISTRY.sectorOrder[0] ?? 'sec_1_emerald_foothills');
    const activeRegistry = world !== null ? this.registryForWorld(world) : this.activeRegistry();
    const sectorDef = resolveSectorDef(activeRegistry, sectorId);
    const checkpoint = this.checkpoint;
    const checkpointRegistry =
      checkpoint !== null && isClassicSectorId(checkpoint.nextSectorId) ? this.classicRegistry : CONTENT_REGISTRY;
    const checkpointSectorName =
      checkpoint !== null && checkpointRegistry !== null
        ? sectorDisplayName(checkpoint.nextSectorId, checkpointRegistry)
        : null;
    return {
      screen: this.screen,
      phase: world?.phase ?? 'Playing',
      paused: this.paused,
      mode: world?.mode ?? (this.save.coopModeEnabled ? 'coop' : 'solo'),
      sectorId,
      sectorName: sectorDisplayName(sectorId, activeRegistry),
      sectorActIndex: sectorDef.actIndex,
      sectorActSalvageBps: sectorDef.actSalvageBps,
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
              { ...createEmptyPilotHud(0), airframeId: this.save.p1Loadout.airframeId, focusHeld: false },
              { ...createEmptyPilotHud(1), airframeId: this.save.p2Loadout.airframeId, focusHeld: false },
            ]
          : [
              this.pilotHud(at(world.players, 0), world, maxWeaponLevel),
              this.pilotHud(at(world.players, 1), world, maxWeaponLevel),
            ],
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
      draftOffer: this.draftOfferHud(world),
      banner: this.activeBanner !== null ? { ...this.activeBanner } : null,
      debrief: this.debrief,
      save: legacySave,
      saveV3: this.save,
      mirrorNodes,
      sortieSelection: this.activeSortieSelection,
      hasResumableCheckpoint: this.checkpoint !== null,
      hasDiscardableCheckpoint: this.checkpoint !== null || this.storedCheckpoint !== null,
      checkpointSectorId: this.checkpoint?.nextSectorId ?? null,
      checkpointSectorName,
      hasRetiredLegacyCheckpoint: this.hasRetiredLegacyCheckpoint,
      tabLockConflict: this.tabLockConflict,
      storageWarning: this.storageWarning,
      audioUnlocked: this.audioUnlocked,
      coopInputStatus: this.coopInputStatus,
      showF3Overlay: this.showF3Overlay,
      vfxCoveragePx: this.vfxCoveragePx,
      vfxCoveragePct: this.vfxCoveragePct,
      fps: this.fps,
      latency: latencyProbe,
      alertBanner: this.computeAlertBanner(),
      p1Budget,
      p2Budget,
      hangarFocusTarget: this.hangarFocusTarget,
      campaignMode: this.campaignMode,
      classicRomReady: this.classicRomReady,
      classicRomTitle: this.classicRomTitle,
      classicRomStageCount: this.classicRomStageCount,
      classicRomSpawnCount: this.classicRomSpawnCount,
      classicRomError: this.classicRomError,
    };
  }

  private pushSnapshot(): void {
    this.hudStore.setSnapshot(this.buildSnapshot());
  }
}
