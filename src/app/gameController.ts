// Fire Sharker v0.7 — integration root: owns the platform services (loop, input, `StorageV4Service`,
// audio, renderer), drives the deterministic sim once per fixed step, routes Refit Bay
// `DraftCommand`s through `applyDraftCommandToWorld`, records `ReplayFileV4`, persists
// `ProfileSaveV4` + `RunCheckpointV4`, and pushes immutable HUD snapshots into `HudStore`.
//
// Pure arcade: no meta-progression or meta-currency of any kind. Picking a
// weapon IS picking the plane.
import type {
  BossCoreHudEntry,
  BossHudSnapshot,
  BossPartHudEntry,
  CampaignMode,
  CoopInputBannerState,
  DebriefSummarySnapshot,
  GameActions,
  TouchZone,
  HudBannerKind,
  HudBannerSnapshot,
  HudSnapshot,
  LatencyProbeSnapshot,
  PilotBuildSummary,
  PilotHudSnapshot,
  RunCheckpointHud,
  SectorLoadErrorHud,
  SortieSelection,
  StartSortieOptions,
} from '@app/hudStore';
import {
  DEFAULT_SORTIE_SELECTION,
  HudStore,
  computeBombFragmentPercent,
  computeGaugePercent,
  computeSortieMultiplierBps,
  copyRefitOffer,
  createEmptyPilotHud,
  createEmptyRefitOfferHud,
  fittedActiveCooldownTicks,
} from '@app/hudStore';
import {
  emptyRenderDiagnostics,
  isDebugWriteAllowed,
  mountDebugBridge,
  type DebugHost,
  type DebugRenderDiagnostics,
  type DirectCombatOptions,
  type ReplayVerifyReport,
  type SetProfileOptions,
} from '@app/debugBridge';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { getThreatRankDef } from '@content/threatRanks';
import { CLASSIC_PAR_BUILD_BY_STAGE, CLASSIC_SECTOR_ORDER, CLASSIC_STAGE_META } from '@content/classic';
import { STRINGS_EN } from '@content/strings.en';
import { PAR_BUILD_BY_SECTOR } from '@content/draftSchedule';
import {
  isClassicSectorId,
  resolveCampaignOrder,
  resolveSectorDef,
  type BossId,
  type BossPartId,
  type CampaignSectorId,
  type ContentRegistry,
  type SectorId,
  type TrackId,
  type UiCueType,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import { OnlineRoom, roomEndpoint } from '@platform/onlineRoom';
import type { DoctrineKitId } from '@content/doctrineKits';
import { DOCTRINE_KITS } from '@content/doctrineKits';
import { miniBossBannerSubtitle } from '@render/arcadeBanners';
import { getBossVisualSpec } from '@render/bossVisuals';
import { locateArmorBreak } from '@render/combatReadability';
import { updateTouchZones } from './touchZones';
import {
  BOSS_TO_CAMPAIGN_SECTOR,
  DROP_IN_ACTS,
  getAllThreatClearBadges,
  getMaxSelectableThreatRank,
  getPracticeSnapshotForPlane,
  getUnlockedBossPracticeIds,
  isDropInActUnlocked,
} from '@content/profileAccess';
import type { ProfileSaveV4, UserSettingsSave } from '@content/saveTypes';
import type {
  DraftAction,
  DraftCommand,
  LaunchRunSpecV4,
  PracticeBuildSnapshot,
  V07RunKind,
} from '@content/v07SimTypes';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { trophyBoonForBoss } from '@content/trophyBoons';
import { upgradeForBit } from '@content/weaponUpgrades';
import type { WeaponUpgradeId } from '@content/weaponUpgrades';
import {
  BOSS_RESERVED_SLOTS,
  MAX_WEAPON_LEVEL,
  MEDAL_CHAIN_MAX_BPS,
  SECTOR_CLEAR_GRACE_TICKS,
  SECTOR1_BOSS_TIMEOUT_TICKS,
  SIM_SCHEMA_VERSION,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  pIconsRequiredForNextTier,
} from '@sim/constants';
import type { EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import {
  INPUT_BIT,
  campaignSectorIndexOf,
  computeStateHash,
  deserializeWorldState,
  serializeWorldState,
  validateResumedWorld,
} from '@sim/state/world';
import { hasTrophyBoon } from '@sim/state/pilotStats';
import { getEvents, type SimEvent } from '@sim/state/events';
import { stepWorld } from '@sim/step';
import { applyDraftCommandToWorld } from '@sim/systems/progression';
import { medalChainMaxBps } from '@sim/systems/economy';
import { settleBossOutcome, spawnBoss } from '@sim/systems/boss';
import type { ReplayFileV4 } from '@sim/replay';
import {
  ReplayRecorder,
  buildWorldFromLaunchSpec,
  decodeReplayJson,
  encodeReplayJson,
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
  RETIRED_LEGACY_CHECKPOINT_NOTICE_V4,
  createDefaultProfileV4,
  createStorageAdapterV4,
  exportProfileJsonV4,
  importProfileJsonV4,
  newerBuildWarningV4,
  practiceBuildSnapshotOf,
  recordPracticeBuildSnapshot,
  seedLegacyZeroThreatPlanesV4,
  settleRunIntoProfileV4,
  NewerBuildDetectedError,
  type RunCheckpointV4,
  RunLeaseConflictError,
  type RunSettlementV4,
  type SectorClearV4,
  type SettlementCommitRequestV4,
  type StorageV4Service,
} from '@platform/storageV4';
import type { RenderAccessibilitySettings } from '@render/filters';
import type { CoverageReadout, PixiRenderer } from '@render/renderer';
import { resolveBossHullPresence } from '@render/simGeometry';
import type { AudioSimEvent } from '@audio/types';
import { AudioEngine, CLASSIC_MUSIC_CACHE } from '@audio/engine';
import { isTauriRuntime } from '@platform/tauriBridge';
import { trackForBoss, trackForSector } from '@audio/tracks/catalog';
import { loadPixiRenderer, peekPixiRenderer, prefetchPixiRenderer } from './rendererLoader';

export type { DirectCombatOptions, ReplayVerifyReport } from '@app/debugBridge';

// Allow all three six-second asset attempts plus backoff and GPU setup before retiring a renderer.
const RENDERER_TIMEOUT_MS = 25_000;
const CANVAS_MOUNT_TIMEOUT_MS = 5_000;
const DEBRIEF_SETTLE_TIMEOUT_MS = 4_000;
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
const ONLINE_COOP_INPUT_STATUS: CoopInputBannerState = Object.freeze({
  valid: true,
  reason: 'ok',
  p1Source: 'keyboard',
  p2Source: null,
});
const NEWER_BUILD_WARNING = 'A newer build owns this save — changes were not written.';
const NEWER_BUILD_SETTLEMENT_WARNING = 'A newer build owns this save — this sortie was not banked.';
const STALE_DEPLOY_WARNING = 'A newer version of Fire Sharker was deployed — reload this page to update.';
const TRANSIENT_CHUNK_LOAD_MESSAGE =
  'The game display could not be loaded. Check your connection and retry, or reload this page if an update was deployed.';
const STALE_DEPLOY_ERROR_RE =
  /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|text\/html|Unexpected token ['"]?</i;
const MODULE_SCRIPT_SRC_RE =
  /<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+)["']|<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*\btype=["']module["']/i;

function isStaleDeployError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return msg.length > 0 && STALE_DEPLOY_ERROR_RE.test(msg);
}

function currentModuleScriptSrc(): string | null {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  return el?.getAttribute('src') ?? null;
}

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
  sec_7_volcanic_caldera: {
    kicker: 'ACT IV // SECTOR 07',
    title: 'VOLCANIC CALDERA',
    clearTitle: 'SECTOR 07 CLEAR',
  },
  sec_8_tempest_trench: {
    kicker: 'ACT IV // SECTOR 08',
    title: 'TEMPEST TRENCH',
    clearTitle: 'SECTOR 08 CLEAR',
  },
  sec_9_iron_bastion: {
    kicker: 'ACT V // SECTOR 09',
    title: 'IRON BASTION',
    clearTitle: 'SECTOR 09 CLEAR',
  },
  sec_10_apex_overlord: {
    kicker: 'ACT V // SECTOR 10',
    title: 'APEX OVERLORD',
    clearTitle: 'SECTOR 10 CLEAR',
  },
};

const BOSS_BANNER_SUBTITLES: Readonly<Record<BossId, string>> = {
  boss_s1_colossus: 'COLOSSUS // SIEGE CHARGER',
  boss_s2_dreadnought: 'AZURE DREADNOUGHT // BROADSIDE FLAGSHIP',
  boss_s3_rail_fortress: 'RAIL-FORTRESS // 4-CAR SIEGE TRAIN',
  boss_s4_twin_leviathan: 'TWIN-HULL LEVIATHAN // HAMMER & HARPOON',
  boss_s5_cryo_carrier: 'CRYO-CARRIER // FROST-MIRROR SPIRE',
  boss_s6_otakebi: 'OTAKEBI // TRANSFORMING SKY-FORTRESS',
  boss_s7_magma_behemoth: 'OBSIDIAN OUROBOROS // CALDERA DRILL-WYRM',
  boss_s8_storm_kraken: 'TEMPEST MAW // ABYSSAL KRAKEN',
  boss_s9_aegis_monolith: 'THE GATEKEEPER // IRON BASTION',
  boss_s10_crimson_sovereign: 'CRIMSON SOVEREIGN // APEX OVERLORD',
  boss_c2_gantry: 'HARBOR GANTRY CRAWLER',
  boss_c3_battleship: 'EMERALD DREADNOUGHT',
  boss_c4_rail_dome: 'RAIL SIEGE DOME FORTRESS',
  boss_c5_hover_tank: 'VANGUARD HOVER-TANK',
  boss_c6_super_bomber: 'DUNE CAMO SUPER-BOMBER',
  boss_c7_bomber_trio: 'SILVER HEAVY BOMBER WING',
  boss_c8_carrier: 'REEF SUPERCARRIER',
  boss_c9_hovercraft_trio: 'GLACIER HOVERCRAFT TRIO',
  boss_c10_mega_fortress: 'CITADEL MEGA FORTRESS',
};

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
function sectorDisplayName(sectorId: CampaignSectorId, registry: ContentRegistry): string {
  if (isClassicSectorId(sectorId)) return sectorBannerMeta(sectorId, registry).title;
  return STRINGS_EN.sectors[sectorId]?.name ?? resolveSectorDef(registry, sectorId).displayName ?? sectorId;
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
  if (kind === 'harpoon_overdrive' || kind === 'solar_lance' || (bossId === 'boss_s4_twin_leviathan' && enrageVariant === 1)) {
    return 'HARPOON OVERDRIVE';
  }
  if (kind === 'hammer_rampage' || kind === 'sandstorm' || (bossId === 'boss_s4_twin_leviathan' && enrageVariant === 2)) {
    return 'HAMMER RAMPAGE';
  }
  if (bossId === 'boss_s1_colossus') {
    if (phaseIndex === 1) return 'PHASE 2 // TENDER DETACH';
    if (phaseIndex >= 2) return 'PHASE 3 // SIEGE CHARGE';
  }
  if (bossId === 'boss_s2_dreadnought') {
    if (phaseIndex === 1) return 'PHASE 2 // 90° STARBOARD BROADSIDE';
    if (phaseIndex >= 2) return 'PHASE 3 // PORT COUNTER-TURN';
  }
  if (bossId === 'boss_s3_rail_fortress') {
    if (phaseIndex === 1) return 'PHASE 2 // SWITCHBACK REVERSAL';
    if (phaseIndex >= 2) return 'PHASE 3 // RUNAWAY BOILER';
  }
  if (bossId === 'boss_s4_twin_leviathan' && phaseIndex >= 1) {
    return 'PHASE 2 // HARPOON BREAKAWAY';
  }
  if (bossId === 'boss_s5_cryo_carrier') {
    if (phaseIndex === 1) return 'PHASE 2 // ARCTIC GALE';
    if (phaseIndex >= 2) return 'PHASE 3 // BLIZZARD OVERDRIVE';
  }
  if (bossId === 'boss_s6_otakebi') {
    if (phaseIndex === 1) return 'PHASE 2 // WING-DRONE SEPARATION';
    if (phaseIndex >= 2) return 'PHASE 3 // BELOW OVERTAKE';
  }
  if (bossId === 'boss_s7_magma_behemoth') {
    if (phaseIndex === 1) return 'PHASE 2 // TECTONIC WEAVE';
    if (phaseIndex >= 2) return 'PHASE 3 // OUROBOROS RING';
  }
  if (bossId === 'boss_s8_storm_kraken') {
    if (phaseIndex === 1) return 'PHASE 2 // SONAR DIVE';
    if (phaseIndex >= 2) return 'PHASE 3 // MAELSTROM EYE';
  }
  if (bossId === 'boss_s9_aegis_monolith') {
    if (phaseIndex === 1) return 'PHASE 2 // PORTCULLIS BREACH';
    if (phaseIndex >= 2) return 'PHASE 3 // VAULT OVERPRESSURE';
  }
  if (bossId === 'boss_s10_crimson_sovereign') {
    if (phaseIndex === 1) return 'PHASE 2 // AEGIS PRISM CORE';
    if (phaseIndex >= 2) return 'PHASE 3 // SOVEREIGN DUEL';
  }
  return `PHASE ${Math.max(2, phaseIndex + 1)} ENGAGED`;
}

function campaignOrderFor(mode: CampaignMode): readonly CampaignSectorId[] {
  return mode === 'classic'
    ? (CONTENT_REGISTRY.classicSectorOrder ?? CLASSIC_SECTOR_ORDER)
    : CONTENT_REGISTRY.sectorOrder;
}

function parWeaponLevelFor(sectorId: CampaignSectorId): WeaponLevel {
  const idx = campaignSectorIndexOf(CONTENT_REGISTRY, sectorId);
  const rows = isClassicSectorId(sectorId) ? CLASSIC_PAR_BUILD_BY_STAGE : PAR_BUILD_BY_SECTOR;
  return rows[idx]?.parWeaponLevel ?? 3;
}

function bossMusic(world: WorldState, registry: ContentRegistry): TrackId {
  const sector = resolveSectorDef(registry, world.timeline.sectorId);
  const bossId = world.boss.bossId ?? sector.bossId;
  return bossId && Object.hasOwn(BOSS_TO_CAMPAIGN_SECTOR, bossId) ? trackForBoss(bossId) : sector.bossTrackId;
}

function clampWeaponLevel(level: number): WeaponLevel {
  return Math.max(1, Math.min(MAX_WEAPON_LEVEL, Math.trunc(level))) as WeaponLevel;
}

function clampThreatRank(rank: number): 0 | 1 | 2 | 3 | 4 | 5 {
  return Math.max(0, Math.min(5, Math.trunc(rank))) as 0 | 1 | 2 | 3 | 4 | 5;
}

function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === 'string' && (WEAPON_PLANE_ORDER as readonly string[]).includes(value);
}

function sortieSelectionFromSpec(spec: LaunchRunSpecV4): SortieSelection {
  if (spec.runKind === 'boss_practice') {
    const sectorDef = resolveSectorDef(CONTENT_REGISTRY, spec.startSectorId);
    const bossId = spec.practiceBossId ?? sectorDef.bossId ?? 'boss_s1_colossus';
    const weaponLevel = clampWeaponLevel(spec.practiceSnapshot[0]?.weaponLevel ?? spec.startWeaponLevel);
    return { kind: 'boss_practice', bossId, phase: spec.practicePhase, weaponLevel };
  }
  if (spec.runKind === 'drop_in') {
    const def = DROP_IN_ACTS.find((d) => d.sectorId === spec.startSectorId);
    return { kind: 'drop_in', act: def?.act ?? 1 };
  }
  return { kind: 'campaign', threatRank: clampThreatRank(spec.threatRank) };
}

function toRenderA11y(settings: UserSettingsSave): RenderAccessibilitySettings {
  return {
    alwaysShowHitbox: settings.alwaysShowHitbox,
    screenShake: settings.screenShake,
    reducedFlash: settings.reducedFlash,
    playerFireOpacity: settings.playerFireOpacity ?? 1,
    colorBlindMode: settings.colorBlindMode,
    audioAlertBanners: settings.audioAlertBanners,
    graphicsQuality: settings.graphicsQuality,
    displayScaleMode: settings.displayScaleMode,
    crtMode: settings.crtMode ?? 'off', // c1
  };
}

function emptyBossHud(): BossHudSnapshot {
  return {
    active: false,
    bossId: null,
    presence: 0,
    presenceLabel: null,
    coreHpSub: 0,
    coreMaxHpSub: 0,
    aliveHardpoints: 0,
    totalHardpoints: 0,
    parts: [],
    cores: [],
    armorActive: false,
    phaseIndex: 0,
    formIndex: 0,
    formCount: 1,
    elapsedTicks: 0,
    timeoutTicks: SECTOR1_BOSS_TIMEOUT_TICKS,
    warningBannerTicks: 0,
  };
}

/**
 * Core V2 (S1–S10) hardpoint chips: explicit 2–4 char mechanical role labels that fit cleanly inside both
 * portrait (344 px) and desktop (540 px) `BossStrip` rows without overflowing or colliding on `_l` / `_r` tails.
 * Classic hardpoints with overlapping tails also need distinct role prefixes.
 */
const BOSS_PART_SHORT_LABELS: Readonly<Partial<Record<BossPartId, string>>> = {
  // S-1 Iron Colossus: shot-blocking plows L/R + tender ammo hopper & fuel drum.
  boss_s1_colossus_turret_fl: 'PLWL',
  boss_s1_colossus_turret_fr: 'PLWR',
  boss_s1_colossus_turret_rl: 'HOP',
  boss_s1_colossus_turret_rr: 'DRUM',
  // S-2 Azure Dreadnought: bow glacis turrets, aft torpedo batteries, flight-deck catapults.
  boss_s2_dreadnought_turret_fl: 'BWL',
  boss_s2_dreadnought_turret_fr: 'BWR',
  boss_s2_dreadnought_turret_rl: 'AFL',
  boss_s2_dreadnought_turret_rr: 'AFR',
  boss_s2_dreadnought_aa_l: 'CTL',
  boss_s2_dreadnought_aa_r: 'CTR',
  // S-3 Rail-Fortress: 4-car consist — lead flak prow, slag wagon, railgun car, caboose coupler.
  boss_s3_rail_fortress_turret_fl: 'PROW',
  boss_s3_rail_fortress_turret_fr: 'SLAG',
  boss_s3_rail_fortress_turret_rl: 'RAIL',
  boss_s3_rail_fortress_turret_rr: 'CAB',
  // S-4 Twin-Hull Leviathan: Hammer (jaw, vent) & Harpoon (boomerang harpoon, skimmer catapult).
  boss_s4_twin_leviathan_turret_fl: 'JAW',
  boss_s4_twin_leviathan_turret_rl: 'VENT',
  boss_s4_twin_leviathan_turret_fr: 'HARP',
  boss_s4_twin_leviathan_turret_rr: 'CAT',
  // S-5 Cryo-Carrier: orbiting frost mirrors M1..M3, counter-lance emitter, Cryo-Pump, Blizzard Turbine.
  boss_s5_cryo_carrier_turret_fl: 'M1',
  boss_s5_cryo_carrier_turret_fr: 'M2',
  boss_s5_cryo_carrier_turret_rl: 'M3',
  boss_s5_cryo_carrier_turret_rr: 'LNC',
  boss_s5_cryo_carrier_pylon_l: 'PMP',
  boss_s5_cryo_carrier_pylon_r: 'TRB',
  // S-6 Airborne Otakebi: detaching wing-drone shields (WFL/WFR), cannons (WRL/WRR) & dock pylons (PYL/PYR).
  boss_s6_otakebi_wing_fl: 'WFL',
  boss_s6_otakebi_wing_fr: 'WFR',
  boss_s6_otakebi_wing_rl: 'WRL',
  boss_s6_otakebi_wing_rr: 'WRR',
  boss_s6_otakebi_pylon_l: 'PYL',
  boss_s6_otakebi_pylon_r: 'PYR',
  // S-7 Obsidian Ouroboros: basalt segments S0..S7 + tail stinger.
  boss_s7_wyrm_seg_0: 'S0',
  boss_s7_wyrm_seg_1: 'S1',
  boss_s7_wyrm_seg_2: 'S2',
  boss_s7_wyrm_seg_3: 'S3',
  boss_s7_wyrm_seg_4: 'S4',
  boss_s7_wyrm_seg_5: 'S5',
  boss_s7_wyrm_seg_6: 'S6',
  boss_s7_wyrm_seg_7: 'S7',
  boss_s7_wyrm_stinger: 'TAIL',
  // S-8 Tempest Maw: Lasher / Grappler / Siphon, port (L) and starboard (R).
  boss_s8_arm_lasher_l: 'LL',
  boss_s8_arm_lasher_r: 'LR',
  boss_s8_arm_grappler_l: 'GL',
  boss_s8_arm_grappler_r: 'GR',
  boss_s8_arm_siphon_l: 'SL',
  boss_s8_arm_siphon_r: 'SR',
  // S-9 The Gatekeeper: Spotlight / Carriage / Gate (portcullis) L, C, R.
  boss_s9_spotlight_l: 'SL',
  boss_s9_spotlight_r: 'SR',
  boss_s9_carriage_l: 'CL',
  boss_s9_carriage_r: 'CR',
  boss_s9_portcullis_l: 'GL',
  boss_s9_portcullis_c: 'GC',
  boss_s9_portcullis_r: 'GR',
  // S-10 Crimson Sovereign: Form 0 flagship mounts, Form 1 prisms P1..P6, Form 2 wing-fins.
  boss_s10_broadside_fl: 'FL',
  boss_s10_broadside_fr: 'FR',
  boss_s10_broadside_rl: 'RL',
  boss_s10_broadside_rr: 'RR',
  boss_s10_prow_lance: 'LNC',
  boss_s10_nacelle_l: 'NL',
  boss_s10_nacelle_r: 'NR',
  boss_s10_prism_0: 'P1',
  boss_s10_prism_1: 'P2',
  boss_s10_prism_2: 'P3',
  boss_s10_prism_3: 'P4',
  boss_s10_prism_4: 'P5',
  boss_s10_prism_5: 'P6',
  boss_s10_ace_fin_l: 'FL',
  boss_s10_ace_fin_r: 'FR',
  boss_c2_gantry_turret_l: 'TL',
  boss_c2_gantry_turret_r: 'TR',
  boss_c2_gantry_tread_l: 'DL',
  boss_c2_gantry_tread_r: 'DR',
  boss_c4_rail_dome_armor_l: 'AL',
  boss_c4_rail_dome_armor_r: 'AR',
  boss_c4_rail_dome_cannon_l: 'CL',
  boss_c4_rail_dome_cannon_r: 'CR',
  boss_c7_bomber_trio_wing_l: 'WL',
  boss_c7_bomber_trio_wing_r: 'WR',
  boss_c7_bomber_trio_turret_l: 'TL',
  boss_c7_bomber_trio_turret_r: 'TR',
  boss_c9_hovercraft_trio_escort_l: 'EL',
  boss_c9_hovercraft_trio_escort_r: 'ER',
  boss_c9_hovercraft_trio_gun_l: 'GL',
  boss_c9_hovercraft_trio_gun_r: 'GR',
};

function bossPartShortLabel(partId: BossPartId): string {
  const explicit = BOSS_PART_SHORT_LABELS[partId];
  if (explicit !== undefined) return explicit;
  const tail = partId.slice(partId.lastIndexOf('_') + 1);
  return tail.length > 0 ? tail.toUpperCase() : partId.toUpperCase();
}

let runIdSeq = 0;

/** The counter keeps two equal-seed launches in one millisecond apart, so each settles on its own. */
function freshRunId(seed: number): string {
  return `run_${seed.toString(36)}_${Date.now().toString(36)}_${(++runIdSeq).toString(36)}`;
}

function freshSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
}

function bossTempoScaleForPhase(phaseIndex: number): number {
  if (phaseIndex >= 2) return 1.15;
  if (phaseIndex === 1) return 1.07;
  return 1.0;
}

/** Crisp non-clipping override gain for the loudness-normalized Classic Mega Drive OST (N21-2 parity). */
const CLASSIC_OST_OVERRIDE_GAIN = 0.96;

/** Wreck age at which `ArcadeBanners` flips to the clear card and deferred `trophy_unlock` audio fires. */
const TROPHY_UNLOCK_CLEAR_AGE = 76;

interface ClassicOstOverrideSpec {
  readonly file: string;
  readonly loop: boolean;
  readonly loopStartSec?: number;
  readonly loopEndSec?: number;
}

const CLASSIC_OST_OVERRIDES: readonly (readonly [TrackId, ClassicOstOverrideSpec])[] = [
  [
    'bgm_classic_s1',
    { file: 'audio/classic/bgm_classic_s1.ogg', loop: true, loopStartSec: 19.643039, loopEndSec: 108.735102 },
  ],
  [
    'bgm_classic_s2',
    { file: 'audio/classic/bgm_classic_s2.ogg', loop: true, loopStartSec: 1.640726, loopEndSec: 44.734059 },
  ],
  [
    'bgm_classic_s3',
    { file: 'audio/classic/bgm_classic_s3.ogg', loop: true, loopStartSec: 14.713741, loopEndSec: 89.058231 },
  ],
  [
    'bgm_classic_s4',
    { file: 'audio/classic/bgm_classic_s4.ogg', loop: true, loopStartSec: 13.377596, loopEndSec: 62.70839 },
  ],
  [
    'bgm_classic_s5',
    { file: 'audio/classic/bgm_classic_s5.ogg', loop: true, loopStartSec: 13.707438, loopEndSec: 99.897007 },
  ],
  [
    'bgm_classic_clear',
    { file: 'audio/classic/bgm_classic_clear.ogg', loop: true, loopStartSec: 13.188277, loopEndSec: 25.554943 },
  ],
  ['bgm_classic_victory', { file: 'audio/classic/bgm_classic_victory.ogg', loop: false }],
  ['bgm_classic_gameover', { file: 'audio/classic/bgm_classic_gameover.ogg', loop: false }],
];

/**
 * Authentic 1990 Fire Shark Classic omits Core synthetic boss klaxons / -6 dB approach ducking
 * (`boss_warning`, `boss_phase_shift`, `boss_enrage`) and the Core `sector_cleared` FM arpeggio
 * (replaced on Stages 1–9 by ROM Track 0x07 `bgm_classic_clear` and on Stage 10 by `bgm_classic_victory`).
 */
const CLASSIC_SUPPRESSED_AUDIO_EVENTS: ReadonlySet<SimEvent['type']> = new Set([
  'boss_warning',
  'boss_phase_shift',
  'boss_enrage',
  'sector_cleared',
]);

/** Modules #20–#23 whose installation plays a bespoke audio-only install accent via `avionics_activated`. */
const MODULE_INSTALL_AUDIO_IDS: ReadonlySet<string> = new Set([
  'sys_focus_dive_planes',
  'sys_focus_flywheel',
  'sys_hull_breakaway',
  'sys_warhead_reserve_pump',
]);

function resolvePublicAssetUrl(relativePath: string): string {
  const rawBase =
    typeof import.meta !== 'undefined' &&
    typeof (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL === 'string'
      ? (import.meta as { env: { BASE_URL: string } }).env.BASE_URL
      : './';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const cleanRel = relativePath.startsWith('/') ? relativePath.slice(1) : relativePath;
  return `${base}${cleanRel}`;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    'then' in value &&
    typeof (value as PromiseLike<unknown>).then === 'function'
  );
}

function overhaulIdsOf(weaponId: WeaponId, mask: number): WeaponUpgradeId[] {
  const out: WeaponUpgradeId[] = [];
  for (let bit = 0; bit < 9; bit++) {
    if ((mask & (1 << bit)) === 0) continue;
    const def = upgradeForBit(weaponId, bit);
    if (def !== null) out.push(def.id);
  }
  return out;
}

function errorDetail(err: unknown, fallback: string): string {
  return err instanceof Error && err.message.length > 0 ? err.message : fallback;
}

type StorageErrorScope =
  | `settlement:${string}`
  | 'checkpoint'
  | 'settings'
  | 'profile'
  | 'boss_reach'
  | 'resume';

type StorageWarningScope =
  | StorageErrorScope
  | 'durability'
  | 'db_blocked'
  | 'version_change'
  | 'tab_lock'
  | 'replay_export'
  | 'close_flush'
  | 'stale_deploy'
  | 'runtime_error';

interface ContextLossAwareRenderer {
  isContextLost?: () => boolean;
  setContextLossListener?: (listener: ((lost: boolean) => void) | null) => void;
}

export interface RendererFactoryOptions {
  readonly requestPaint: () => void;
  readonly host: HTMLElement;
  readonly accessibility: RenderAccessibilitySettings;
  readonly latencyMarker: boolean;
  readonly runSeed: number;
}

export interface GameControllerOptions {
  readonly hostWindow?: HostWindowAdapter;
  /** Optional injected V4 storage (e.g. `MemoryStorageAdapterV4` for tests). */
  readonly storage?: StorageV4Service;
  /**
   * Headless / no-canvas mode for unit tests that run without mounting a canvas.
   * Defaults to `false` so browser/desktop launches keep `FixedLoop` paused until
   * `mountCanvas()` + `prepareSector()` have completed.
   */
  readonly disableRenderer?: boolean;
  /** Optional renderer factory for tests exercising `mountCanvas()` without WebGL. */
  readonly createRenderer?: (opts: RendererFactoryOptions) => PixiRenderer;
}

type ProfileMutator = (profile: ProfileSaveV4) => ProfileSaveV4 | null;

/** One optimistic profile edit, kept until its own durable write settles. */
interface PendingProfileMutation {
  readonly mutate: ProfileMutator;
}

interface CommitProfileOptions {
  readonly scope?: StorageErrorScope;
  /** Runs whenever `this.profile` changed because of this edit: optimistic, durable or rolled back. */
  readonly afterChange?: () => void;
  /** Runs after the edit was refused or failed and `this.profile` no longer carries it. */
  readonly onRevert?: () => void;
}

/** Frozen launch request kept for Retry (a fresh seed per retry). */
interface SortieLaunch {
  readonly spec: LaunchRunSpecV4;
  /** `true` when launched through the debug bridge's direct-combat path (segment jump). */
  readonly direct?: boolean;
}

export class GameController implements GameActions {
  readonly hudStore: HudStore;
  readonly actions: GameActions;

  private online: OnlineRoom | null = null;
  private localOnlinePilot: 0 | 1 | null = null;
  private campaignMode: CampaignMode = 'core';

  private profile: ProfileSaveV4 = createDefaultProfileV4();
  /** Last profile storage returned, without the pending optimistic edits. Run commits are always based on it. */
  private durableProfile: ProfileSaveV4 = this.profile;
  private profileLoadFailed = false;
  /** `true` once the saved profile and checkpoint were read, or that read failed for good. */
  private storageReady = false;
  private readonly storageWaiters: Array<() => void> = [];
  /** Durable halves of the profile edits made before storage was ready, in order. */
  private readonly deferredWrites: Array<() => void> = [];
  private storage: StorageV4Service | null = null;
  private readonly injectedStorage: StorageV4Service | undefined;
  /** The live checkpoint as it sits in storage; non-null only while that record is resumable here. */
  private checkpoint: RunCheckpointV4 | null = null;
  /** Monotonic guard so only the latest checkpoint refresh applies its result. */
  private checkpointRefreshSeq = 0;
  private upgradeNotice: string | null = null;
  private readonly hostWindow: HostWindowAdapter;
  private readonly disableRenderer: boolean;
  private readonly createRenderer: ((opts: RendererFactoryOptions) => PixiRenderer) | undefined;
  private readonly audio = new AudioEngine(CLASSIC_MUSIC_CACHE);
  private readonly inputPoller: InputPoller;
  private readonly loop: FixedLoop;
  private renderer: PixiRenderer | null = null;
  private rendererInitPending = false;
  private rendererGeneration = 0;
  private canvasHost: HTMLElement | null = null;
  private touchZones: readonly TouchZone[] | null = null;
  private rendererDeadline: ReturnType<typeof setTimeout> | undefined;
  /** Monotonic sequence guard against stale async `prepareSector` / launch / restart completions. */
  private transitionSeq = 0;
  private preparingSector = false;
  private preparedSectorId: CampaignSectorId | null = null;
  private coreMusicPending = false;
  private activeStingerTrack:
    | 'bgm_victory'
    | 'bgm_gameover'
    | 'bgm_classic_victory'
    | 'bgm_classic_gameover'
    | null = null;
  private lastBossPhaseIndex = -1;
  private lastBossEnrageVariant = 0;
  private pendingTrophyUnlockAudio = false;
  private readonly unresolvedStorageErrors = new Map<StorageErrorScope, Error>();
  private readonly scopedStorageWarnings = new Map<StorageWarningScope, string>();
  private readonly storageWarningSeq = new Map<StorageWarningScope, number>();
  /** Retains failed reward-bearing settlements keyed by `runId` until that exact run commits. */
  private readonly pendingFailedSettlements = new Map<string, SettlementCommitRequestV4>();

  private world: WorldState | null = null;
  private recorder: ReplayRecorder | null = null;
  private lastReplay: ReplayFileV4 | null = null;
  private replayTruncated = false;
  private draftCommands: DraftCommand[] = [];
  private runId = '';
  private currentSeed = 0;
  private currentMaxSectorIndex = CONTENT_REGISTRY.sectorOrder.length - 1;
  private lastSectorIndex = 0;
  private lastLaunch: SortieLaunch | null = null;
  private activeLaunchSpec: LaunchRunSpecV4 | null = null;
  private activeSortieSelection: SortieSelection = DEFAULT_SORTIE_SELECTION;
  private debrief: DebriefSummarySnapshot | null = null;
  private settling = false;
  private settlePromise: Promise<void> | null = null;
  /** Run that owns `settlePromise`. */
  private settleRunId = '';
  /** Settlements still in flight by run id; one can outlive its combat screen. */
  private readonly activeSettlements = new Map<string, Promise<void>>();
  private debriefFallbackTimer: ReturnType<typeof setTimeout> | undefined;
  /** Serializes every durable write so profile edits never interleave with run commits. */
  private storageQueue: Promise<void> = Promise.resolve();
  /** Tracks pending profile writes so `startSortie` never freezes a stale plane pick. */
  private pendingProfileWrites = 0;
  private profileWriteQueue: Promise<void> = Promise.resolve();
  /** Optimistic edits whose write has not settled, oldest first; re-applied over every durable response. */
  private readonly pendingMutations: PendingProfileMutation[] = [];

  private screen: HudSnapshot['screen'] = 'title';
  private paused = false;
  private webglContextLost = false;
  private contextRestoreDeadline: ReturnType<typeof setTimeout> | undefined;
  /** Why this device holds the room. The relay hold is released only when none of the three remains. */
  private manualOrBlurHold = false;
  private onlineContextHold = false;
  private onlineSectorLoadHold = false;
  private lostLeaseRunId: string | null = null;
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
  private latencyP95Ms = 0;
  // O17-4 report-only next-RAF latency sample alongside the unchanged D-066 input-to-render gate.
  private readonly nextRafLatencySamples: number[] = [];
  private nextRafLatencyP95Ms = 0;
  private nextRafProbeHandle: number | null = null;
  private readonly idleBoss = emptyBossHud();
  private readonly bossSlotsScratch = new Map<BossPartId, Readonly<EnemySlot>>();
  private readonly bossArmorGroupScratch = new Set<number>();
  private readonly idleRefit = createEmptyRefitOfferHud();
  private closedRefit: HudSnapshot['refitOffer'] | null = null;
  private idlePilots: HudSnapshot['pilots'] | null = null;
  private cachedCheckpointRef: RunCheckpointV4 | null = null;
  private cachedCheckpointHud: RunCheckpointHud | null = null;
  private prefetchedNextForSector: CampaignSectorId | null = null;
  private hudTickWindowEnd = 0;
  private lastHudPilotLevels: [number, number] = [1, 1];
  private lastHudPilotPIcons: [number, number] = [0, 0];
  private readonly idleLatency: LatencyProbeSnapshot = {
    enabled: false, markerEnabled: false, lastInputToStepMs: 0, p95Frames: 0, sampleCount: 0, markerFlash: false,
  };
  private pendingInputFrame = false;
  private bossWarningTicks = 0;
  private activeBanner: HudBannerSnapshot | null = null;
  private sectorLoadErrorBanner: string | null = null;
  private sectorLoadError: SectorLoadErrorHud | null = null;
  private pendingSectorRetry: {
    readonly sectorId: CampaignSectorId;
    readonly initialScrollPx: number;
    readonly sectorOriginScrollPx: number;
    readonly onPrepared?: () => void;
  } | null = null;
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
  private lastRefitActive = false;
  private maxMedalChainBps = 0;
  private peakWeaponLevel: WeaponLevel = 1;
  private pilotPeakWeaponLevels: [WeaponLevel, WeaponLevel] = [1, 1];
  /** Tick this session entered combat at; a resumed run enters above zero. */
  private entryTick = 0;
  /** Tick the current sector began (Best Sector ticks). */
  private sectorStartTick = 0;
  private sectorClears: SectorClearV4[] = [];

  private initGeneration = 0;
  private initialized = false;
  private verifiedStaleDeploy = false;
  private staleProbeSeq = 0;
  private appliedStaleProbeSeq = 0;
  private readonly disposers: Array<() => void> = [];

  constructor(options: GameControllerOptions = {}) {
    this.hostWindow = options.hostWindow ?? createHostWindowAdapter();
    this.injectedStorage = options.storage;
    this.disableRenderer = options.disableRenderer ?? false;
    this.createRenderer = options.createRenderer;
    this.registerClassicOstOverrides();
    this.campaignMode = this.profile.lastCampaignMode;
    this.hudStore = new HudStore(this.buildHudSnapshot(0, false));
    this.actions = {
      startSortie: (opts) => this.startSortie(opts),
      selectWeapon: (pilot, weaponId) => this.selectWeapon(pilot, weaponId),
      resumeCheckpoint: () => this.resumeCheckpoint(),
      discardCheckpoint: () => this.discardCheckpoint(),
      restartSortie: () => this.restartSortie(),
      retrySectorLoad: () => this.retrySectorLoad(),
      continueWithDegradedAssets: () => this.continueWithDegradedAssets(),
      abortToFlightDeck: () => this.abortToFlightDeck(),
      leaveFailedLoad: () => this.leaveFailedLoad(),
      openTitle: () => this.openTitle(),
      setTouchMask: (mask, readDirection) => this.setTouchMask(mask, readDirection),
      watchTouchZones: zones => {
        this.touchZones = zones;
        return () => { if (this.touchZones === zones) this.touchZones = null; };
      },
      setPaused: (paused) => this.setPaused(paused),
      submitDraftCommand: (pilot, action) => this.submitDraftCommand(pilot, action),
      setCoopMode: (enabled) => this.setCoopMode(enabled),
      swapCoopInputSources: () => this.swapCoopInputSources(),
      setCampaignMode: (mode) => this.setCampaignMode(mode),
      setArcadePureDefault: (enabled) => this.setArcadePureDefault(enabled),
      dismissUpgradeNotice: () => this.dismissUpgradeNotice(),
      exportReplayJson: () => this.exportReplayJson(),
      downloadReplay: () => this.downloadReplay(),
      toggleFullscreen: () => this.toggleFullscreen(),
      unlockAudio: () => this.unlockAudio(),
      updateSettings: (patch) => this.updateSettings(patch),
      playUiCue: (cue) => this.playUiCue(cue),
    };
    this.inputPoller = new InputPoller({
      onPauseToggle: () => this.onPauseToggle(),
      onCoopValidationChange: (validation) => {
        if (this.online) return;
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
    this.inputPoller.setKeyBindings(this.profile.settings.keyBindings);
    this.inputPoller.setDeadzone(this.profile.settings.stickDeadzone);
    this.loop = new FixedLoop({
      onFrame: () => this.inputPoller.update(),
      onStep: () => this.onStep(),
      onRender: (alpha) => this.onRender(alpha),
      onBlurResetInputs: () => {
        this.inputPoller.clearHeldUntilRelease();
        if (this.online && this.screen === 'combat') {
          // The relay ignores holds once a pilot has finished, so no reply would ever resume the
          // loop. Undo the blur pause and let the trailing pilot drain the remaining inputs.
          if (this.isOnlineFinished()) this.syncLoopRunState();
          else if (!this.settling) {
            this.manualOrBlurHold = true;
            this.online.hold(true);
          }
          return;
        }
        if (this.screen === 'combat' && this.world?.phase === 'Playing' && !this.paused) {
          this.paused = true;
          this.syncLoopRunState();
          this.syncInputCapture();
          this.pushSnapshot();
        }
      },
      onFatalError: (error) => this.handleLoopFatalError(error),
    });
  }

  private handleLoopFatalError(error: unknown): void {
    console.error('[GameController] Frame error:', error);
    this.inputPoller.clearHeldUntilRelease();
    const detail = errorDetail(error, 'Unexpected frame error.');
    const phase = this.screen === 'combat' ? this.world?.phase : undefined;
    if ((phase === 'Victory' || phase === 'GameOver') && !this.settling) {
      // The run already ended on this tick. Neither Resume nor Abort could settle it later.
      this.setScopedStorageWarning('runtime_error', `Runtime error at the end of the sortie: ${detail}`);
      void this.handleSortieEnd(phase === 'Victory' ? 'victory' : 'game_over');
      this.pushSnapshot();
      return;
    }
    this.setScopedStorageWarning(
      'runtime_error',
      `Runtime error paused the game: ${detail} Resume or return to Flight Deck.`,
    );
    if (this.screen === 'combat' && this.world !== null) {
      if (this.online && !this.isOnlineFinished() && !this.settling) {
        this.manualOrBlurHold = true;
        if (!this.online.view.held?.[this.online.view.pilot]) this.online.hold(true);
      }
      this.paused = true;
      this.audio.setPauseDucked(this.world.phase === 'Playing' && !this.settling);
      this.syncInputCapture();
    }
    this.pushSnapshot();
  }

  /** The relay ignores holds from the moment either pilot has finished. */
  private isOnlineFinished(): boolean {
    return this.online?.view.finished.some(Boolean) ?? false;
  }

  private clearOnlineHolds(): void {
    this.manualOrBlurHold = false;
    this.onlineContextHold = false;
    this.onlineSectorLoadHold = false;
  }

  /** Lifts the relay hold after a display hold cleared, unless another cause still needs it. */
  private releaseOnlineHold(): void {
    if (!this.online || this.settling || this.isOnlineFinished()) return;
    if (this.manualOrBlurHold || this.onlineContextHold || this.onlineSectorLoadHold || this.webglContextLost) return;
    if (typeof document !== 'undefined' && document.hidden) {
      // A hidden tab keeps the relay hold, and its pilot resumes from the Room paused dialog.
      this.manualOrBlurHold = true;
      return;
    }
    this.online.hold(false);
  }

  private syncInputCapture(): void {
    const inActivePlay =
      this.screen === 'combat' && this.world?.phase === 'Playing' && !this.paused && !this.webglContextLost && !this.settling && this.sectorLoadError === null;
    this.inputPoller.setCombatCaptureEnabled(inActivePlay);
    const mode = this.world?.mode ?? (this.profile.coopModeEnabled ? 'coop' : 'solo');
    this.inputPoller.setMode(this.online ? 'solo' : mode);
    // Live 2P combat keeps each pilot on their own source across hot-plug events.
    this.inputPoller.setCombatSourceLock(!this.online && this.screen === 'combat' && this.world?.mode === 'coop');
  }

  /* ------------------------------------------------------------------ */
  /* Storage queue                                                       */
  /* ------------------------------------------------------------------ */

  private setScopedStorageWarning(scope: StorageWarningScope, message: string): void {
    this.scopedStorageWarnings.delete(scope);
    this.scopedStorageWarnings.set(scope, message);
    this.storageWarningSeq.set(scope, (this.storageWarningSeq.get(scope) ?? 0) + 1);
    this.syncStorageWarning();
  }

  private clearScopedStorageWarning(scope: StorageWarningScope): boolean {
    if (!this.scopedStorageWarnings.delete(scope)) return false;
    this.syncStorageWarning();
    return true;
  }

  private syncStorageWarning(): void {
    let latest: string | null = null;
    for (const msg of this.scopedStorageWarnings.values()) latest = msg;
    this.storageWarning = latest;
  }

  /** Runs `op` after every previously queued storage write has settled. */
  private enqueueStorage<T>(scope: StorageErrorScope, op: () => Promise<T>): Promise<T> {
    const run = this.storageQueue.then(async () => {
      const seqBefore = this.storageWarningSeq.get(scope) ?? 0;
      try {
        const result = await op();
        this.unresolvedStorageErrors.delete(scope);
        if ((this.storageWarningSeq.get(scope) ?? 0) === seqBefore && this.clearScopedStorageWarning(scope)) {
          this.pushSnapshot();
        }
        return result;
      } catch (err: unknown) {
        const error = err instanceof Error ? err : new Error(String(err));
        // A retry can never win against another tab's lease or a newer build's save.
        if (err instanceof RunLeaseConflictError || err instanceof NewerBuildDetectedError) this.unresolvedStorageErrors.delete(scope);
        else this.unresolvedStorageErrors.set(scope, error);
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
   * the unresolved-failure ledger.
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

  /** Rebases every optimistic edit that is still in flight onto a profile storage just returned. */
  private mergeIncomingProfile(incoming: ProfileSaveV4): ProfileSaveV4 {
    this.durableProfile = incoming;
    return this.pendingMutations.reduce((profile, { mutate }) => mutate(profile) ?? profile, incoming);
  }

  private dropPendingMutation(entry: PendingProfileMutation): void {
    const index = this.pendingMutations.indexOf(entry);
    if (index >= 0) this.pendingMutations.splice(index, 1);
  }

  /** `true` from `init()` until the saved profile and checkpoint were read. */
  private get hydrating(): boolean {
    return this.initialized && !this.storageReady;
  }

  private whenStorageReady(): Promise<void> {
    if (!this.hydrating) return Promise.resolve();
    return new Promise((resolve) => this.storageWaiters.push(resolve));
  }

  /**
   * Re-reads the stored profile before the first merge when `init()` fell back after a read
   * rejection, so stored weapon picks, co-op flags and settings are not overwritten by defaults.
   * Returns the durable profile: an optimistic edit still in flight may be refused, so no other write
   * may carry it to disk.
   */
  private async hydrateProfileBeforeMerge(storage: StorageV4Service): Promise<ProfileSaveV4> {
    if (!this.profileLoadFailed) return this.durableProfile;
    try {
      const stored = await storage.loadProfile();
      this.profileLoadFailed = false;
      if (stored !== null) {
        this.profile = this.mergeIncomingProfile(stored);
        this.campaignMode = this.profile.lastCampaignMode;
        this.applySettingsToServices(this.profile.settings);
        this.clearScopedStorageWarning('profile');
      }
    } catch {
      // Keep the epoch-stamped default so stored settings still win later merges.
    }
    return this.durableProfile;
  }

  /** A newer build owns the save: its checkpoint stays on disk, but this build can never resume `runId`. */
  private forgetRefusedCheckpoint(runId: string): void {
    if (this.checkpoint === null || (this.checkpoint.ownerRunId || this.checkpoint.runId) !== runId) return;
    this.checkpointRefreshSeq++;
    this.checkpoint = null;
  }

  private recoverLeaseConflict(runId: string): void {
    if (this.screen === 'combat' && this.runId === runId) this.lostLeaseRunId = runId;
    void this.refreshResumableCheckpoint().then(() => this.pushSnapshot());
  }

  /** Another tab owns `runId`: freeze that run if it is the one being flown here. */
  private handleTabLockConflict(runId: string): void {
    this.tabLockConflict = true;
    if (this.screen === 'combat' && this.runId === runId) {
      this.lostLeaseRunId = runId;
      this.setScopedStorageWarning(
        'tab_lock',
        'Another tab owns this sortie. Return to the Flight Deck to resume the current save.',
      );
      this.setPaused(true);
      this.syncLoopRunState();
    }
    this.pushSnapshot();
  }

  private debriefRecords(profile: ProfileSaveV4, settlement: RunSettlementV4, badgesBefore: number, rewardsBanked: boolean) {
    const badgesAfter = getAllThreatClearBadges(profile).totalCleared;
    const rankIdx = profile.highScores.findIndex(
      (e) => e.score === settlement.score && e.weaponId === settlement.weapons[0] && e.sector === settlement.sectorReached,
    );
    const lastClear = settlement.sectorClears.at(-1);
    return {
      highScoreRank: rewardsBanked && rankIdx >= 0 && settlement.score > 0 ? rankIdx + 1 : null,
      highScores: profile.highScores.slice(0, 5),
      bestSectorTicks: lastClear ? (profile.bestSectorTicks[lastClear.sectorId] ?? null) : null,
      bestCampaignTicks: profile.bestCampaignTicks,
      threatBadgesLit: badgesAfter,
      newThreatBadge: badgesAfter > badgesBefore,
    };
  }

  private async retryPendingFailedSettlements(): Promise<void> {
    const storage = this.storage;
    if (storage === null || this.pendingFailedSettlements.size === 0) return;
    // Queue every retry before the first await, so a checkpoint queued next cannot overtake one.
    await Promise.all(
      Array.from(this.pendingFailedSettlements, ([failedRunId, req]) => this.retryFailedSettlement(storage, failedRunId, req)),
    );
  }

  private async retryFailedSettlement(
    storage: StorageV4Service,
    failedRunId: string,
    req: SettlementCommitRequestV4,
  ): Promise<void> {
    const scope: StorageErrorScope = `settlement:${failedRunId}`;
    try {
      await this.enqueueStorage(scope, async () => {
        if (!this.pendingFailedSettlements.has(failedRunId)) return;
        const profile = await this.hydrateProfileBeforeMerge(storage);
        const next = await storage.commitSortieSettlement({ ...req, profile });
        this.profile = this.mergeIncomingProfile(next);
        this.pendingFailedSettlements.delete(failedRunId);
        if (this.checkpoint?.runId === failedRunId) this.checkpoint = null;
        if (this.runId === failedRunId && this.debrief) {
          this.debrief = {
            ...this.debrief,
            ...this.debriefRecords(next, req, getAllThreatClearBadges(req.profile).totalCleared, true),
            rewardsBanked: true,
          };
        }
      });
      this.pushSnapshot();
    } catch (err) {
      // Disk failures remain retryable. A superseded run can only continue from a fresh resume.
      if (err instanceof RunLeaseConflictError) {
        this.pendingFailedSettlements.delete(failedRunId);
        this.recoverLeaseConflict(failedRunId);
        this.clearScopedStorageWarning(scope);
        this.setScopedStorageWarning('tab_lock', err.message);
        this.pushSnapshot();
      } else if (err instanceof NewerBuildDetectedError) {
        this.pendingFailedSettlements.delete(failedRunId);
        this.forgetRefusedCheckpoint(failedRunId);
        this.clearScopedStorageWarning(scope);
        this.setScopedStorageWarning('profile', NEWER_BUILD_SETTLEMENT_WARNING);
        this.pushSnapshot();
      }
    }
  }

  private async flushPendingStorage(): Promise<void> {
    if (this.deferredWrites.length > 0) await this.whenStorageReady();
    await this.drainStorageQueues();
    if (this.pendingFailedSettlements.size > 0) {
      await this.retryPendingFailedSettlements();
      await this.drainStorageQueues();
    }
    if (this.storage !== null) await this.storage.flush();
    // Only unresolved reward-bearing settlements block window close; non-settlement warnings never trap close.
    const unresolvedSettlements: Array<[StorageErrorScope, Error]> = [];
    for (const [scope, err] of this.unresolvedStorageErrors.entries()) {
      if (scope.startsWith('settlement:')) unresolvedSettlements.push([scope, err]);
    }
    if (unresolvedSettlements.length > 0) {
      if (unresolvedSettlements.length === 1) {
        throw unresolvedSettlements[0]![1];
      }
      const messages = unresolvedSettlements.map(([scope, err]) => `${scope}: ${err.message}`).join('; ');
      throw new Error(`Unresolved settlement write failures (${messages})`);
    }
    if (this.clearScopedStorageWarning('close_flush')) this.pushSnapshot();
  }

  /**
   * Transactional profile mutation (`commitProfileMutation`). The optimistic result is applied
   * immediately; the durable result replaces it once the write lands. An edit made before storage is
   * ready shows at once and is written, in order, over the saved profile.
   */
  private commitProfile(mutate: ProfileMutator, opts: CommitProfileOptions = {}): void {
    const optimistic = mutate(this.profile);
    if (optimistic !== null) {
      this.profile = optimistic;
      opts.afterChange?.();
      this.pushSnapshot();
    }
    if (!this.hydrating && this.storage === null) return;
    const entry: PendingProfileMutation = { mutate };
    this.pendingMutations.push(entry);
    if (this.hydrating) this.deferredWrites.push(() => this.persistMutation(entry, opts));
    else this.persistMutation(entry, opts);
  }

  private persistMutation(entry: PendingProfileMutation, opts: CommitProfileOptions): void {
    const storage = this.storage;
    if (storage === null) {
      this.dropPendingMutation(entry);
      return;
    }
    const scope = opts.scope ?? 'profile';
    // Launching waits for plane and mode writes, never for a settings toggle.
    const gatesLaunch = scope !== 'settings';
    if (gatesLaunch) this.pendingProfileWrites += 1;
    const write = this.enqueueStorage(scope, async () => {
      try {
        const wasLoadFailed = this.profileLoadFailed;
        const res = await storage.commitProfileMutation(entry.mutate);
        this.profileLoadFailed = false;
        this.dropPendingMutation(entry);
        this.profile = this.mergeIncomingProfile(res.profile);
        if (wasLoadFailed) this.applySettingsToServices(this.profile.settings);
        if (res.reason === 'newer_build') {
          this.setScopedStorageWarning(scope, NEWER_BUILD_WARNING);
          opts.onRevert?.();
        }
        opts.afterChange?.();
        this.pushSnapshot();
      } catch (err: unknown) {
        this.dropPendingMutation(entry);
        const persisted = await storage.loadProfile().catch(() => null);
        // Edits made while that read was in flight are still pending, so the rebase keeps them.
        this.profile = this.mergeIncomingProfile(persisted ?? this.durableProfile);
        opts.onRevert?.();
        opts.afterChange?.();
        throw err;
      } finally {
        if (gatesLaunch) this.pendingProfileWrites -= 1;
      }
    }).catch((err: unknown) => {
      const subject = scope === 'settings' ? 'settings' : 'profile';
      this.setScopedStorageWarning(scope, `Failed to save ${subject}: ${errorDetail(err, 'Storage write failed.')}`);
      this.audio.playUi('ui_error');
      this.pushSnapshot();
    });
    if (gatesLaunch) this.profileWriteQueue = write;
  }

  /* ------------------------------------------------------------------ */
  /* Loop gating / renderer                                              */
  /* ------------------------------------------------------------------ */

  private isRendererReady(): boolean {
    return this.renderer !== null && !this.rendererInitPending;
  }

  private canRunSimulation(): boolean {
    if (this.screen !== 'combat') return false;
    if (this.paused || this.webglContextLost || this.lostLeaseRunId === this.runId) return false;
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
    this.audio.setPauseDucked(this.screen === 'combat' && this.paused && !this.settling);
    if (this.screen !== 'combat') {
      this.loop.setPaused(false);
      return;
    }
    const shouldPause = !this.canRunSimulation();
    if (shouldPause) this.loop.invalidateRender();
    const wasPaused = this.loop.isPaused();
    this.loop.setPaused(shouldPause);
    if (!shouldPause && !this.online) this.launchCoreMusic();
    if (wasPaused && !shouldPause) {
      // Discard input timestamps captured while paused or awaiting sector pre-warm.
      this.lastSeenInputMs = Math.max(this.lastSeenInputMs, this.inputPoller.getLastInputEventMs());
      this.pendingInputEventMs = -1;
    }
  }

  /** Binds every built-in Classic stage tilemap so any `classic_sN` sector paints its authored landmarks. */
  private syncClassicTilemapsToRenderer(renderer: PixiRenderer | null = this.renderer): void {
    if (renderer === null || typeof renderer.setActiveSectorTilemap !== 'function') return;
    for (const sid of CLASSIC_SECTOR_ORDER) {
      renderer.setActiveSectorTilemap(sid, CONTENT_REGISTRY.classicSectors?.[sid]?.tilemap);
    }
  }

  /** Re-inspects the persisted `RunCheckpointV4` (Core or Classic) for the Flight Deck Resume prompt. */
  private async refreshResumableCheckpoint(): Promise<void> {
    const storage = this.storage;
    if (storage === null) {
      this.checkpoint = null;
      return;
    }
    const seq = ++this.checkpointRefreshSeq;
    try {
      await this.enqueueStorageRead(async () => {
        const checkpoint = await storage.loadCheckpoint({ simSchemaVersion: SIM_SCHEMA_VERSION, contentHash: CONTENT_HASH });
        if (seq !== this.checkpointRefreshSeq) return;
        this.checkpoint = checkpoint;
      });
    } catch {
      // A failed read is not a pending write; it never touches the unresolved-failure ledger.
    }
    if (storage.retiredCheckpointNotice !== null && this.upgradeNotice === null) {
      this.upgradeNotice = storage.retiredCheckpointNotice;
    }
  }

  private registerClassicOstOverrides(): void {
    for (const [trackId, spec] of CLASSIC_OST_OVERRIDES) {
      this.audio.setTrackOverride(trackId, {
        url: resolvePublicAssetUrl(spec.file),
        loop: spec.loop,
        ...(spec.loopStartSec !== undefined ? { loopStartSec: spec.loopStartSec } : {}),
        ...(spec.loopEndSec !== undefined ? { loopEndSec: spec.loopEndSec } : {}),
        gain: CLASSIC_OST_OVERRIDE_GAIN,
      });
    }
  }

  private syncBossTempoScale(world: WorldState): void {
    // Authentic 1990 Fire Shark Classic keeps steady 1.0× stage tempo throughout bosses.
    if (isClassicSectorId(world.timeline.sectorId)) {
      this.audio.setTempoScale(1.0);
      return;
    }
    const effectivePhase = world.boss.enrageVariant > 0 ? 2 : world.boss.phaseIndex;
    const scale = world.boss.active ? bossTempoScaleForPhase(effectivePhase) : 1.0;
    this.audio.setTempoScale(scale);
  }

  private setActiveBanner(
    kind: HudBannerKind,
    headline: string,
    totalTicks: number,
    audioCaption?: string,
    subtitle?: string,
  ): void {
    const safeTicks = Math.max(1, Math.trunc(totalTicks));
    this.activeBanner = {
      kind,
      headline,
      ...(subtitle !== undefined && subtitle.length > 0 ? { subtitle } : {}),
      ticksRemaining: safeTicks,
      totalTicks: safeTicks,
      ...(audioCaption !== undefined && audioCaption.length > 0 ? { audioCaption } : {}),
    };
  }

  private clearActiveBanner(): void {
    this.activeBanner = null;
    this.bossWarningTicks = 0;
  }

  private computeAlertBanner(): string | null {
    if (this.sectorLoadErrorBanner !== null) return this.sectorLoadErrorBanner;
    if (this.profile.settings.audioAlertBanners && this.activeBanner !== null) {
      return this.activeBanner.audioCaption !== undefined && this.activeBanner.audioCaption.length > 0
        ? `${this.activeBanner.audioCaption} ${this.activeBanner.headline}`
        : this.activeBanner.headline;
    }
    return null;
  }

  private clearRendererDeadline(): void {
    clearTimeout(this.rendererDeadline);
    this.rendererDeadline = undefined;
  }

  private releaseRenderer(): void {
    this.clearRendererDeadline();
    this.rendererGeneration++;
    const previous = this.renderer;
    this.renderer = null;
    this.rendererInitPending = false;
    this.preparedSectorId = null;
    (previous as ContextLossAwareRenderer | null)?.setContextLossListener?.(null);
    clearTimeout(this.contextRestoreDeadline);
    this.webglContextLost = false;
    previous?.dispose();
  }

  private watchRenderer(seq: number, timeoutMs = RENDERER_TIMEOUT_MS): void {
    this.clearRendererDeadline();
    const generation = this.rendererGeneration;
    this.rendererDeadline = setTimeout(() => {
      if (generation !== this.rendererGeneration || seq !== this.transitionSeq) return;
      this.failRenderer('The game display took too long to start.');
    }, timeoutMs);
  }

  private callPrepareSector(
    renderer: PixiRenderer,
    sectorId: CampaignSectorId,
    initialScrollPx: number,
    sectorOriginScrollPx: number,
  ): void | Promise<void> {
    return sectorOriginScrollPx !== initialScrollPx
      ? renderer.prepareSector(sectorId, initialScrollPx, sectorOriginScrollPx)
      : renderer.prepareSector(sectorId, initialScrollPx);
  }

  private probeStaleDeploy(seq = this.transitionSeq): Promise<void> {
    const currentSrc = currentModuleScriptSrc();
    if (currentSrc === null || typeof fetch !== 'function' || typeof window === 'undefined') {
      return Promise.resolve();
    }
    const probe = ++this.staleProbeSeq;
    const generation = this.initGeneration;
    const baseUrl = resolvePublicAssetUrl('');
    return fetch(baseUrl, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return;
        const contentType = res.headers?.get?.('content-type') ?? '';
        if (contentType.length > 0 && !contentType.includes('text/html')) return;
        const html = await res.text();
        // A slow older response must not overrule what a newer probe already established.
        if (generation !== this.initGeneration || probe < this.appliedStaleProbeSeq) return;
        const match = MODULE_SCRIPT_SRC_RE.exec(html);
        const latestSrc = match?.[1] ?? match?.[2] ?? null;
        if (latestSrc === null) return;
        this.appliedStaleProbeSeq = probe;
        if (latestSrc === currentSrc) {
          this.verifiedStaleDeploy = false;
          if (this.clearScopedStorageWarning('stale_deploy')) this.pushSnapshot();
          return;
        }
        this.verifiedStaleDeploy = true;
        this.setScopedStorageWarning('stale_deploy', STALE_DEPLOY_WARNING);
        if (seq === this.transitionSeq && this.sectorLoadError !== null) {
          this.sectorLoadError = { ...this.sectorLoadError, message: STALE_DEPLOY_WARNING };
        }
        this.pushSnapshot();
      })
      .catch(() => undefined);
  }

  private failRenderer(
    message = 'The game display could not start. Check that WebGL is available.',
    cause?: unknown,
  ): void {
    this.releaseRenderer();
    if (this.screen !== 'combat' || !this.world) return;
    const chunkFetchError = isStaleDeployError(cause);
    const seq = this.transitionSeq;
    const { sectorId, totalScrollPxFx, sectorStartScrollPxFx } = this.world.timeline;
    this.pendingSectorRetry ??= {
      sectorId,
      initialScrollPx: Math.floor(totalScrollPxFx / 256),
      sectorOriginScrollPx: Math.floor(sectorStartScrollPxFx / 256),
    };
    this.raiseSectorLoadError({
      sectorId,
      kind: 'renderer',
      message: chunkFetchError ? TRANSIENT_CHUNK_LOAD_MESSAGE : message,
      failedPacks: [],
      tileKitFailed: false,
    });
    if (chunkFetchError) void this.probeStaleDeploy(seq);
  }

  private raiseSectorLoadError(error: SectorLoadErrorHud): void {
    this.clearRendererDeadline();
    this.preparedSectorId = null;
    this.preparingSector = true;
    this.sectorLoadErrorBanner = 'SECTOR LOAD FAILED';
    this.sectorLoadError = error;
    if (
      this.online &&
      !this.onlineSectorLoadHold &&
      !this.isOnlineFinished() &&
      ((!this.online.view.held?.[this.online.view.pilot] && !this.manualOrBlurHold) || this.onlineContextHold)
    ) {
      this.onlineSectorLoadHold = true;
      this.online.hold(true);
    }
    this.syncLoopRunState();
    this.syncInputCapture();
    this.pushSnapshot();
  }

  /** May throw from `onPrepared`; the pause, the holds and the retry state then stay for `failRenderer`. */
  private finishSectorPrewarm(sectorId: CampaignSectorId): void {
    this.pendingSectorRetry?.onPrepared?.();
    this.clearRendererDeadline();
    this.preparedSectorId = sectorId;
    this.preparingSector = false;
    const hadHold = this.onlineSectorLoadHold || (this.onlineContextHold && !this.webglContextLost);
    this.onlineSectorLoadHold = false;
    if (!this.webglContextLost) this.onlineContextHold = false;
    if (hadHold) this.releaseOnlineHold();
    this.sectorLoadErrorBanner = null;
    this.sectorLoadError = null;
    this.pendingSectorRetry = null;
    if (!this.verifiedStaleDeploy) this.clearScopedStorageWarning('stale_deploy');
    this.syncLoopRunState();
    this.syncInputCapture();
    this.pushSnapshot();
  }

  private checkPreparedSector(renderer: PixiRenderer, sectorId: CampaignSectorId): void {
    const loadErr = renderer.getLastSectorLoadError?.();
    if (loadErr) {
      const seq = this.transitionSeq;
      this.raiseSectorLoadError({
        ...loadErr,
        sectorId,
        kind: 'assets',
        message: loadErr.message,
        failedPacks: [...loadErr.failedPacks],
      });
      void this.probeStaleDeploy(seq);
      return;
    }
    this.finishSectorPrewarm(sectorId);
  }

  /** Pause until the current renderer has prepared this transition, including its first sim tick. */
  private runSectorPrewarm(
    sectorId: CampaignSectorId,
    initialScrollPx: number,
    seq: number,
    onPrepared?: () => void,
    preserveErrorWhileRetrying = false,
    sectorOriginScrollPx = initialScrollPx,
  ): void {
    if (seq !== this.transitionSeq) return;
    const wasPreparing = this.preparingSector;
    this.preparingSector = true;
    this.preparedSectorId = null;
    if (!preserveErrorWhileRetrying) {
      this.sectorLoadErrorBanner = null;
      this.sectorLoadError = null;
    }
    this.pendingSectorRetry = {
      sectorId,
      initialScrollPx,
      sectorOriginScrollPx,
      ...(onPrepared ? { onPrepared } : {}),
    };
    this.syncLoopRunState();

    if (this.disableRenderer) {
      try {
        onPrepared?.();
      } catch (err) {
        this.failRenderer('The game display could not prepare this stage.', err);
        return;
      }
      this.preparedSectorId = sectorId;
      this.preparingSector = false;
      this.pendingSectorRetry = null;
      this.syncLoopRunState();
      return;
    }

    if (!wasPreparing) this.pushSnapshot();

    const renderer = this.renderer;
    if (!renderer || this.rendererInitPending) {
      // React mounts the combat host after the first snapshot. Retry reuses the existing host.
      if (this.canvasHost) this.mountCanvas(this.canvasHost);
      else this.watchRenderer(seq, CANVAS_MOUNT_TIMEOUT_MS);
      return;
    }

    const generation = this.rendererGeneration;
    const current = (): boolean => seq === this.transitionSeq && generation === this.rendererGeneration;
    const finish = (): void => {
      if (current()) this.checkPreparedSector(renderer, sectorId);
    };
    const fail = (err?: unknown): void => {
      if (current()) this.failRenderer('The game display could not prepare this stage.', err);
    };
    try {
      const result = this.callPrepareSector(renderer, sectorId, initialScrollPx, sectorOriginScrollPx);
      if (!isPromiseLike(result)) {
        finish();
        return;
      }
      this.watchRenderer(seq);
      void Promise.resolve(result).then(finish).catch(fail);
    } catch (err) {
      fail(err);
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
    const weaponLevel = isDebugWriteAllowed(window.location) ? Number(params.get('weaponLevel')) : 1;
    this.urlStartWeaponLevel = weaponLevel >= 1 && weaponLevel <= MAX_WEAPON_LEVEL ? (weaponLevel as WeaponLevel) : 1;

    try {
      // Input, audio unlock and the frame loop must not wait for a slow or blocked database.
      this.attachHost();
      await this.hydrateFromStorage(alive);
    } catch (err: unknown) {
      if (alive()) {
        this.setScopedStorageWarning('durability', `Saved progress is unavailable: ${errorDetail(err, 'Startup failed.')}`);
      }
      throw err;
    } finally {
      if (alive()) this.finishHydration();
    }
  }

  /** Reads the saved profile, checkpoint and notices, keeping the edits the player already made. */
  private async hydrateFromStorage(alive: () => boolean): Promise<void> {
    const blockedWarning = 'Database upgrade waiting on another open tab. Close other tabs to continue.';
    const storage: StorageV4Service =
      this.injectedStorage !== undefined
        ? this.injectedStorage
        : await createStorageAdapterV4({
            onBlocked: () => {
              if (!alive()) return;
              this.setScopedStorageWarning('db_blocked', blockedWarning);
              this.pushSnapshot();
            },
            onVersionChange: () => {
              if (!alive()) return;
              this.setScopedStorageWarning(
                'version_change',
                'Another tab upgraded Fire Sharker save data. Reload this tab to stay in sync.',
              );
              this.pushSnapshot();
            },
          });
    if (!alive()) {
      if (this.injectedStorage === undefined) storage.close();
      return;
    }
    this.storage = storage;
    this.clearScopedStorageWarning('db_blocked');
    if (storage.durabilityWarning !== null) {
      this.setScopedStorageWarning('durability', storage.durabilityWarning);
    }
    storage.onTabLockConflict = (runId) => this.handleTabLockConflict(runId);
    let loaded: ProfileSaveV4 | null = null;
    this.profileLoadFailed = false;
    try {
      loaded = await storage.loadProfile();
    } catch (err: unknown) {
      if (!alive()) return;
      this.profileLoadFailed = true;
      this.setScopedStorageWarning('profile', `Failed to load saved profile: ${errorDetail(err, 'Storage read failed.')}`);
    }
    if (!alive()) return;
    this.profile = this.mergeIncomingProfile(
      loaded ?? createDefaultProfileV4(this.profileLoadFailed ? new Date(0).toISOString() : undefined),
    );
    // A debug launch can already be flying; its campaign stays selected.
    if (this.world === null) this.campaignMode = this.profile.lastCampaignMode;
    await this.refreshResumableCheckpoint();
    if (!alive()) return;
    if (storage.retiredCheckpointNotice !== null) {
      this.upgradeNotice = RETIRED_LEGACY_CHECKPOINT_NOTICE_V4;
    } else {
      const notice = storage.upgradeNotices.find((n) => n.detail.length > 0);
      if (notice !== undefined) {
        this.upgradeNotice =
          notice.kind === 'newer_build_detected' ? newerBuildWarningV4(notice.detail) : notice.detail;
      }
    }
  }

  /** Opens the gate for everything queued behind storage, even when storage failed. */
  private finishHydration(): void {
    this.storageReady = true;
    for (const write of this.deferredWrites.splice(0)) write();
    this.applySettingsToServices(this.profile.settings);
    this.syncInputCapture();
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    this.playScreenMusic();
    this.pushSnapshot();
    for (const resolve of this.storageWaiters.splice(0)) resolve();
  }

  private attachHost(): void {
    this.audio.init().catch(() => undefined);
    this.disposers.push(
      this.audio.onUnlockChange((unlocked) => {
        this.audioUnlocked = unlocked;
        // Before the saved volumes are known, `finishHydration` starts the music instead.
        if (unlocked && this.storageReady) this.playScreenMusic();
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

    const onPreloadError = (): void => {
      void this.probeStaleDeploy();
    };
    window.addEventListener('vite:preloadError', onPreloadError);
    this.disposers.push(() => window.removeEventListener('vite:preloadError', onPreloadError));

    const detachCloseFlush = this.hostWindow.bindCloseFlush(
      () => this.flushPendingStorage(),
      CLOSE_FLUSH_TIMEOUT_MS,
      () => {
        this.setScopedStorageWarning(
          'close_flush',
          'Saving progress took too long — please wait a moment and try closing again.',
        );
        this.pushSnapshot();
      },
      (err) => {
        this.setScopedStorageWarning(
          'close_flush',
          `Failed to save progress before closing: ${errorDetail(err, 'Storage flush failed.')} Close again to exit anyway.`,
        );
        this.pushSnapshot();
      },
    );
    this.disposers.push(detachCloseFlush);
    this.disposers.push(this.loop.attachLifecycleListeners(window, document));
    this.disposers.push(mountDebugBridge(this.createDebugHost()));

    this.fpsWindowStartMs = performance.now();
    this.loop.start();
    this.pushSnapshot();
  }

  destroy(): void {
    this.dispose();
  }

  dispose(): void {
    if (this.nextRafProbeHandle !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.nextRafProbeHandle);
      this.nextRafProbeHandle = null;
    }
    clearTimeout(this.debriefFallbackTimer);
    this.debriefFallbackTimer = undefined;
    this.online?.close();
    this.online = null;
    this.localOnlinePilot = null;
    this.clearOnlineHolds();
    this.initGeneration++;
    this.transitionSeq++;
    this.preparingSector = false;
    this.preparedSectorId = null;
    this.initialized = false;
    this.storageReady = false;
    if (this.deferredWrites.length > 0) {
      this.deferredWrites.length = 0;
      this.pendingMutations.length = 0;
    }
    for (const resolve of this.storageWaiters.splice(0)) resolve();
    this.verifiedStaleDeploy = false;
    for (const dispose of this.disposers.splice(0).reverse()) dispose();
    this.loop.dispose();
    this.inputPoller.detach();
    this.mountCanvas(null);
    this.audio.dispose();
    const storage = this.storage;
    if (storage !== null) {
      storage.onTabLockConflict = null;
      this.storage = null;
      // A settlement may still be queued: let it reach the store before the connection goes away.
      if (this.injectedStorage === undefined) {
        void this.storageQueue
          .then(() => storage.flush())
          .catch(() => undefined)
          .then(() => storage.close());
      }
    }
  }

  mountCanvas(host: HTMLElement | null): void {
    this.canvasHost = host;
    this.releaseRenderer();
    this.syncLoopRunState();
    const seq = this.transitionSeq;
    const generation = this.rendererGeneration;
    const world = this.world;
    if (host === null) {
      if (this.initialized && world && !this.disableRenderer && this.screen === 'combat') {
        this.watchRenderer(seq, CANVAS_MOUNT_TIMEOUT_MS);
      }
      return;
    }

    const rendererOpts: RendererFactoryOptions = {
      requestPaint: () => this.loop.invalidateRender(),
      host,
      accessibility: toRenderA11y(this.profile.settings),
      latencyMarker: this.latencyMarkerEnabled,
      runSeed: this.currentSeed,
    };
    const current = (): boolean => generation === this.rendererGeneration && seq === this.transitionSeq;
    const fail = (err?: unknown): void => {
      if (current()) this.failRenderer(undefined, err);
    };
    const sectorId = world?.timeline.sectorId;
    const attachRenderer = (renderer: PixiRenderer): void => {
      if (!current()) {
        renderer.dispose();
        return;
      }
      let ready: Promise<unknown>;
      try {
        this.renderer = renderer;
        this.rendererInitPending = true;
        const context = renderer as ContextLossAwareRenderer;
        const onContextChange = (lost: boolean): void => {
          if (generation !== this.rendererGeneration || lost === this.webglContextLost) return;
          this.webglContextLost = lost;
          clearTimeout(this.contextRestoreDeadline);
          if (lost) {
            this.contextRestoreDeadline = setTimeout(() => {
              if (generation !== this.rendererGeneration || !this.webglContextLost || this.screen !== 'combat') return;
              // Remount through normal init and sector prewarm. Keep the peer held until ready.
              this.mountCanvas(this.canvasHost);
            }, 5_000);
          }
          if (this.online) {
            if (lost) {
              const alreadyHeld = this.manualOrBlurHold || this.online.view.held?.[this.online.view.pilot];
              if (!this.settling && !this.isOnlineFinished() && (!alreadyHeld || this.onlineSectorLoadHold)) {
                this.onlineContextHold = true;
                this.online.hold(true);
              }
            } else if (this.onlineContextHold) {
              this.onlineContextHold = false;
              this.releaseOnlineHold();
            }
          } else if (lost && this.screen === 'combat' && this.world?.phase === 'Playing') this.setPaused(true);
          this.pushSnapshot();
          this.syncLoopRunState();
          this.syncInputCapture();
          if (!lost) this.loop.invalidateRender();
        };
        context.setContextLossListener?.(onContextChange);
        onContextChange(context.isContextLost?.() ?? false);
        renderer.setCoverageOverlay(this.showF3Overlay);
        this.syncClassicTilemapsToRenderer(renderer);
        // Queue the target before init so the runtime bakes the right sector exactly once.
        let prewarm: void | Promise<void> = undefined;
        if (world && sectorId) {
          const wasPreparing = this.preparingSector;
          this.preparingSector = true;
          const initialScrollPx = Math.floor(world.timeline.totalScrollPxFx / 256);
          const sectorOriginScrollPx = Math.floor(world.timeline.sectorStartScrollPxFx / 256);
          this.pendingSectorRetry ??= { sectorId, initialScrollPx, sectorOriginScrollPx };
          if (!wasPreparing) this.pushSnapshot();
          prewarm = this.callPrepareSector(renderer, sectorId, initialScrollPx, sectorOriginScrollPx);
        }
        // Observe prewarm even if init throws synchronously. A false init must fail immediately
        // without waiting for a possibly stalled asset load.
        const init = async (): Promise<void> => {
          if (!(await renderer.init())) throw new Error('Renderer unavailable');
        };
        ready = prewarm ? Promise.all([init(), prewarm]) : init();
      } catch (err) {
        fail(err);
        return;
      }
      this.watchRenderer(seq);
      void ready.then(() => {
        if (!current()) return;
        this.clearRendererDeadline();
        this.rendererInitPending = false;
        if (sectorId && this.screen === 'combat') this.checkPreparedSector(renderer, sectorId);
        else this.syncLoopRunState();
      }).catch(fail);
    };

    if (this.createRenderer) {
      try {
        attachRenderer(this.createRenderer(rendererOpts));
      } catch (err) {
        fail(err);
      }
      return;
    }

    const cachedCtor = peekPixiRenderer();
    if (cachedCtor !== null) {
      try {
        attachRenderer(new cachedCtor(rendererOpts));
      } catch (err) {
        fail(err);
      }
      return;
    }

    this.rendererInitPending = true;
    if (world && sectorId) {
      const wasPreparing = this.preparingSector;
      this.preparingSector = true;
      const initialScrollPx = Math.floor(world.timeline.totalScrollPxFx / 256);
      const sectorOriginScrollPx = Math.floor(world.timeline.sectorStartScrollPxFx / 256);
      this.pendingSectorRetry ??= { sectorId, initialScrollPx, sectorOriginScrollPx };
      if (!wasPreparing) this.pushSnapshot();
    }
    this.watchRenderer(seq);
    void loadPixiRenderer().then((Ctor) => {
      if (!current()) return;
      try {
        attachRenderer(new Ctor(rendererOpts));
      } catch (err) {
        fail(err);
      }
    }, fail);
  }

  /* ------------------------------------------------------------------ */
  /* Fixed-loop step / render                                            */
  /* ------------------------------------------------------------------ */

  private onStep(): void {
    const world = this.world;
    if (this.markerFlashTicks > 0) this.markerFlashTicks -= 1;

    if (world === null || world.phase !== 'Playing' || this.paused || this.preparingSector || this.webglContextLost) return;

    const lastInputMs = this.inputPoller.getLastInputEventMs();
    if (lastInputMs > this.lastSeenInputMs) {
      this.lastSeenInputMs = lastInputMs;
      if (this.latencyProbeEnabled) this.pendingInputEventMs = lastInputMs;
      this.pendingInputFrame = true;
      this.markerFlashTicks = 6;
    }

    if (this.online) {
      const pair = this.online.frame(world.tick, () => this.inputPoller.consumeTickInput(0));
      if (!pair) return;
      // The loop can run while the relay is still waiting for the other pilot.
      this.launchCoreMusic();
      this.stepWorldOnce(world, ...pair);
      if (world.tick % CHECKPOINT_TICK_INTERVAL === 0) this.online.hash(world.tick, computeStateHash(world));
      this.applyOnlineDrafts();
      return;
    }
    const p1Mask = this.inputPoller.consumeTickInput(0);
    const p2Mask = world.mode === 'coop' ? this.inputPoller.consumeTickInput(1) : 0;
    this.stepWorldOnce(world, p1Mask, p2Mask);
  }

  private stepWorldOnce(world: WorldState, p1Mask: number, p2Mask: number): void {
    const prevSectorId = world.timeline.sectorId;
    let bannerChanged = false;

    // Decrement the active HUD banner strictly on active sim ticks.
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

    const registry = CONTENT_REGISTRY;
    this.recorder?.recordTick(p1Mask, p2Mask);
    stepWorld(world, p1Mask, p2Mask, registry, { maxSectorIndex: this.currentMaxSectorIndex });
    if (world.economy.medalChainBps > this.maxMedalChainBps) this.maxMedalChainBps = world.economy.medalChainBps;
    for (const p of world.players) {
      if (p.active && p.weaponLevel > this.pilotPeakWeaponLevels[p.pilot]) {
        this.pilotPeakWeaponLevels[p.pilot] = p.weaponLevel;
      }
    }
    const stepPeak = this.computePeakWeaponLevel(world);
    if (stepPeak > this.peakWeaponLevel) this.peakWeaponLevel = stepPeak;
    // Record the 300t checkpoint only outside the Refit Bay so ordering matches `verifyReplay()`;
    // the draft submit path records it once the bay closes.
    if (world.tick % CHECKPOINT_TICK_INTERVAL === 0 && world.phase !== 'RefitOffer') {
      this.recorder?.recordCheckpoint(world.tick, computeStateHash(world));
    }

    const events = getEvents(world.events);
    const evs = events.some(e => e.type === 'boss_armor_broken')
      ? events.map(e => e.type === 'boss_armor_broken' ? locateArmorBreak(e, world) : e)
      : events;
    const isClassicSector = isClassicSectorId(world.timeline.sectorId);
    // Match the renderer's wreck clock even on empty ticks and through hit-stop.
    const grace = world.timeline.sectorClearGraceTicks;
    const wreck = world.boss.defeated && !world.boss.timedOut && grace > 0
      ? { tick: world.tick, age: SECTOR_CLEAR_GRACE_TICKS - grace }
      : null;
    // `bomb_detonated` (kind `'score_emp'`) routes to the `bomb_score_emp` SFX inside the engine.
    // Authentic 1990 Fire Shark Classic suppresses Core boss klaxons / -6 dB approach ducking and Core clear fanfares.
    if (isClassicSector) {
      let needsFilter = false;
      for (const ev of evs) {
        if (CLASSIC_SUPPRESSED_AUDIO_EVENTS.has(ev.type)) {
          needsFilter = true;
          break;
        }
      }
      this.audio.handleEvents(needsFilter ? evs.filter((ev) => !CLASSIC_SUPPRESSED_AUDIO_EVENTS.has(ev.type)) : evs, wreck);
    } else {
      let extraAudioEvents: AudioSimEvent[] | null = null;
      const railFeastBit = registry.trophyBoons.trophy_rail_feast.bit;
      for (const ev of evs) {
        if (
          ev.type === 'boss_defeated' &&
          ev.kind === 'full_dismantle' &&
          world.rules.rewardsEnabled &&
          world.boss.bossId !== null &&
          trophyBoonForBoss(world.boss.bossId) !== null
        ) {
          if (wreck !== null && wreck.age < TROPHY_UNLOCK_CLEAR_AGE) {
            // Defer off the boss-kill tick (buried under priority-10 boss_impact) to the clear-banner age.
            this.pendingTrophyUnlockAudio = true;
          } else {
            (extraAudioEvents ??= []).push({ type: 'boon_picked', kind: 'trophy_unlock' });
          }
        } else if (
          ev.type === 'boss_phase_shift' &&
          world.players.some(
            (p) => p.active && p.status !== 'SittingOut' && p.status !== 'Eliminated' && hasTrophyBoon(p, railFeastBit),
          )
        ) {
          (extraAudioEvents ??= []).push({ type: 'boon_picked', kind: 'trophy_trigger' });
        }
      }
      if (this.pendingTrophyUnlockAudio) {
        if (wreck === null) {
          this.pendingTrophyUnlockAudio = false;
        } else if (wreck.age >= TROPHY_UNLOCK_CLEAR_AGE) {
          this.pendingTrophyUnlockAudio = false;
          (extraAudioEvents ??= []).push({ type: 'boon_picked', kind: 'trophy_unlock' });
        }
      }
      const timeoutMapped =
        world.boss.timedOut && evs.some((ev) => ev.type === 'sector_cleared')
          ? evs.map((ev) => (ev.type === 'sector_cleared' ? { ...ev, kind: 'timeout' } : ev))
          : null;
      if (timeoutMapped !== null) {
        this.audio.handleEvents(extraAudioEvents ? [...timeoutMapped, ...extraAudioEvents] : timeoutMapped);
      } else if (extraAudioEvents !== null) {
        this.audio.handleEvents([...evs, ...extraAudioEvents], wreck);
      } else {
        this.audio.handleEvents(evs, wreck);
      }
    }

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

    if (sectorChanged && (this.activeBanner !== null || this.bossWarningTicks > 0)) {
      this.clearActiveBanner();
      bannerChanged = true;
    }

    let bossMusicSynced = false;
    for (const ev of evs) {
      switch (ev.type) {
        case 'sector_start': {
          if (world.rules.runKind !== 'boss_practice') {
            const meta = sectorBannerMeta(ev.kind || world.timeline.sectorId, registry);
            this.setActiveBanner('sector_start', meta.title, SECTOR_START_BANNER_TICKS, '[CHIME]', meta.kicker);
            bannerChanged = true;
          }
          break;
        }
        case 'miniboss_warning': {
          const subtitle = miniBossBannerSubtitle(ev.kind, world.timeline.sectorId as SectorId);
          if (
            this.activeBanner === null ||
            this.activeBanner.kind !== 'miniboss_caution' ||
            this.activeBanner.subtitle !== subtitle
          ) {
            this.setActiveBanner('miniboss_caution', 'CAUTION // ELITE UNIT', MINIBOSS_CAUTION_BANNER_TICKS, '[CHIME]', subtitle);
            bannerChanged = true;
          }
          break;
        }
        case 'boss_warning': {
          this.bossWarningTicks = BOSS_WARNING_BANNER_TICKS;
          if (!bossMusicSynced) {
            this.audio.playMusic(bossMusic(world, registry));
            bossMusicSynced = true;
          }
          this.setActiveBanner(
            'boss_warning',
            'WARNING!',
            BOSS_WARNING_BANNER_TICKS,
            isClassicSector ? undefined : '[KLAXON]',
            bossBannerSubtitle(world.boss.bossId),
          );
          bannerChanged = true;
          break;
        }
        case 'boss_spawned': {
          if (!bossMusicSynced && world.boss.bossId !== null) {
            this.audio.playMusic(bossMusic(world, registry));
            bossMusicSynced = true;
          }
          this.syncBossTempoScale(world);
          if (world.boss.entryRemainingTicks > 0) {
            const subtitle = bossBannerSubtitle(world.boss.bossId);
            if (this.activeBanner !== null && this.activeBanner.kind === 'boss_warning') {
              this.activeBanner = { ...this.activeBanner, subtitle };
            } else {
              this.bossWarningTicks = world.boss.entryRemainingTicks;
              this.setActiveBanner(
                'boss_warning',
                'WARNING!',
                world.boss.entryRemainingTicks,
                isClassicSector ? undefined : '[KLAXON]',
                subtitle,
              );
            }
            bannerChanged = true;
          }
          if (world.rules.runKind !== 'boss_practice' && world.boss.bossId !== null) {
            this.recordBossReached(world.boss.bossId);
          }
          break;
        }
        case 'boss_phase_shift': {
          const phaseIdx = ev.value > 0 ? ev.value : world.boss.phaseIndex;
          const headline = bossPhaseBannerHeadline(world.boss.bossId, phaseIdx, world.boss.enrageVariant, ev.kind);
          this.setActiveBanner('boss_phase', headline, BOSS_PHASE_BANNER_TICKS, isClassicSector ? undefined : '[KLAXON]', 'PHASE SHIFT');
          bannerChanged = true;
          break;
        }
        case 'boss_enrage': {
          const variant = ev.value > 0 ? ev.value : Math.max(1, world.boss.enrageVariant);
          const headline = bossPhaseBannerHeadline(world.boss.bossId, world.boss.phaseIndex, variant, ev.kind);
          this.setActiveBanner('boss_phase', headline, BOSS_PHASE_BANNER_TICKS, isClassicSector ? undefined : '[KLAXON]', 'BOSS ENRAGE');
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
          const sectorDef = resolveSectorDef(registry, world.timeline.sectorId);
          const isNoEndBoss = sectorDef.bossId === null;
          const timedOut = !isNoEndBoss && world.boss.timedOut;
          if (!timedOut && world.rules.runKind !== 'boss_practice') {
            const ticks = Math.max(1, world.tick - this.sectorStartTick);
            this.sectorClears = [
              ...this.sectorClears.filter((c) => c.sectorId !== world.timeline.sectorId),
              { sectorId: world.timeline.sectorId, ticks },
            ];
          }
          if (this.activeBanner === null || this.activeBanner.kind !== 'sector_clear') {
            const meta = sectorBannerMeta(world.timeline.sectorId, registry);
            const fullDismantled = !isNoEndBoss && !timedOut && world.boss.fullDismantled;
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
                    : isNoEndBoss
                      ? 'SECTOR CLEAR'
                      : 'TARGET DESTROYED';
            const caption = timedOut ? (isClassicSector ? undefined : '[RETREAT]') : '[FANFARE]';
            this.setActiveBanner('sector_clear', headline, SECTOR_CLEAR_BANNER_TICKS, caption, subtitle);
            bannerChanged = true;
          }
          // Authentic 1990 Fire Shark Classic: clearing Stages 1–9 transitions to ROM Track 0x07 (Carrier Landing)
          // across the fly-off and Refit Bay; Stage 10 transitions to `bgm_classic_victory` (Track 0x06) on Victory.
          if (
            isClassicSector &&
            world.rules.runKind !== 'boss_practice' &&
            world.timeline.sectorIndex < this.currentMaxSectorIndex
          ) {
            this.playScreenMusic();
          }
          break;
        }
        default:
          break;
      }
    }

    if (world.boss.active) {
      if (!this.lastBossActive) {
        this.maybePrefetchNextSector(world);
      }
      if (
        !this.lastBossActive ||
        world.boss.phaseIndex !== this.lastBossPhaseIndex ||
        world.boss.enrageVariant !== this.lastBossEnrageVariant
      ) {
        this.syncBossTempoScale(world);
      }
    } else if (this.lastBossActive) {
      this.audio.setTempoScale(1.0);
    }

    if (sectorChanged) {
      this.lastSectorIndex = world.timeline.sectorIndex;
      this.sectorStartTick = world.tick;
      this.commitSectorCheckpoint(world);
      this.lastBossPhaseIndex = -1;
      this.lastBossEnrageVariant = 0;
      this.pendingTrophyUnlockAudio = false;
      this.audio.setTempoScale(1.0);
      this.cueSectorMusic(world);
    }

    if (needsSectorPrepare) {
      // Pause and run ONE `prepareSector` BEFORE forwarding `onSimTick` for the new sector
      // (covers both the post-boss Refit Bay and skipped-bay paths).
      const seq = ++this.transitionSeq;
      this.runSectorPrewarm(
        world.timeline.sectorId,
        Math.floor(world.timeline.totalScrollPxFx / 256),
        seq,
        () => {
          if (this.world === world) this.renderer?.onSimTick(world);
        },
        false,
        Math.floor(world.timeline.sectorStartScrollPxFx / 256),
      );
    }

    const phaseChanged = world.phase !== this.lastPhase;
    const bossChanged = world.boss.active !== this.lastBossActive;
    const refitChanged = world.refitOffer.active !== this.lastRefitActive;
    this.lastPhase = world.phase;
    this.lastBossActive = world.boss.active;
    this.lastBossPhaseIndex = world.boss.active ? world.boss.phaseIndex : -1;
    this.lastBossEnrageVariant = world.boss.active ? world.boss.enrageVariant : 0;
    this.lastRefitActive = world.refitOffer.active;

    if (phaseChanged) {
      this.syncLoopRunState();
      this.syncInputCapture();
      if (!sectorChanged && world.phase === 'RefitOffer' && isClassicSectorId(world.timeline.sectorId)) {
        this.playScreenMusic();
      }
    }

    if (phaseChanged || bossChanged || refitChanged || bannerChanged || world.tick % HUD_PUSH_TICK_INTERVAL === 0) {
      this.pushSnapshot();
    }

    if ((world.phase === 'Victory' || world.phase === 'GameOver') && !this.settling) {
      void this.handleSortieEnd(world.phase === 'Victory' ? 'victory' : 'game_over');
    }
  }

  /** Prefetches the next campaign sector's assets once when the current sector's boss activates (`O17-6`). */
  private maybePrefetchNextSector(world: WorldState): void {
    const sectorId = world.timeline.sectorId;
    if (this.prefetchedNextForSector === sectorId) return;
    this.prefetchedNextForSector = sectorId;
    const order = resolveCampaignOrder(CONTENT_REGISTRY, sectorId);
    const nextIndex = world.timeline.sectorIndex + 1;
    if (nextIndex > this.currentMaxSectorIndex || nextIndex >= order.length) return;
    const nextSectorId = order[nextIndex];
    if (nextSectorId === undefined) return;
    (this.renderer as { prefetchSector?: (id: CampaignSectorId) => void } | null)?.prefetchSector?.(nextSectorId);
  }

  /** Banks a first boss reach immediately (Boss Practice unlock survives an abort). */
  private recordBossReached(bossId: BossId): void {
    if (this.profile.reachedBossIds.includes(bossId)) return;
    this.commitProfile(
      (p) => (p.reachedBossIds.includes(bossId) ? null : { ...p, reachedBossIds: [...p.reachedBossIds, bossId] }),
      { scope: 'boss_reach' },
    );
  }

  private onRender(alpha: number): void {
    const world = this.world;
    if (!this.webglContextLost && world !== null && this.isRendererReady() && !this.preparingSector && this.preparedSectorId === world.timeline.sectorId) {
      this.renderer!.render({
        world, alpha, inputFrame: this.pendingInputFrame,
        localPilotMask: this.online ? 1 << this.online.view.pilot : 0b11,
      });
      if (this.touchZones) updateTouchZones(this.touchZones, world, alpha);
      this.pendingInputFrame = false;
    }
    if (this.latencyProbeEnabled && this.pendingInputEventMs >= 0) {
      const inputEventMs = this.pendingInputEventMs;
      const deltaMs = Math.max(0, performance.now() - inputEventMs);
      this.pendingInputEventMs = -1;
      this.lastInputToStepMs = deltaMs;
      this.latencySamples.push(deltaMs);
      if (this.latencySamples.length > LATENCY_SAMPLE_MAX) this.latencySamples.shift();
      const sorted = this.latencySamples.slice().sort((a, b) => a - b);
      this.latencyP95Ms = sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
      if (this.nextRafProbeHandle === null && typeof requestAnimationFrame === 'function') {
        this.nextRafProbeHandle = requestAnimationFrame(() => {
          this.nextRafProbeHandle = null;
          if (!this.latencyProbeEnabled) return;
          const nextRafDeltaMs = Math.max(0, performance.now() - inputEventMs);
          this.nextRafLatencySamples.push(nextRafDeltaMs);
          if (this.nextRafLatencySamples.length > LATENCY_SAMPLE_MAX) this.nextRafLatencySamples.shift();
          const nextSorted = this.nextRafLatencySamples.slice().sort((a, b) => a - b);
          this.nextRafLatencyP95Ms = nextSorted[Math.ceil(nextSorted.length * 0.95) - 1] ?? 0;
        });
      }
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
  /* Launch spec (Flight Deck → `LaunchRunSpecV4`)                        */
  /* ------------------------------------------------------------------ */

  /** Kit for `weaponId` (null when the kit belongs to another plane or is absent). */
  private static kitFor(kit: DoctrineKitId | null | undefined, weaponId: WeaponId | null): DoctrineKitId | null {
    if (kit === null || kit === undefined || weaponId === null) return null;
    return DOCTRINE_KITS[kit]?.weaponId === weaponId ? kit : null;
  }

  /**
   * Resolves Flight Deck options into a frozen `LaunchRunSpecV4`, enforcing the derived unlocks
   * (`profileAccess`). Returns `null` when the request is not allowed.
   */
  private buildLaunchSpec(opts: StartSortieOptions = {}): LaunchRunSpecV4 | null {
    const profile = this.profile;
    const mode = opts.mode ?? (profile.coopModeEnabled ? 'coop' : 'solo');
    const p1Weapon: WeaponId = isWeaponId(opts.weapons?.[0]) ? opts.weapons![0] : profile.lastP1Weapon;
    const p2Requested = opts.weapons?.[1];
    const p2Weapon: WeaponId | null =
      mode === 'coop' ? (isWeaponId(p2Requested) ? p2Requested : (profile.lastP2Weapon ?? p1Weapon)) : null;
    const weapons: readonly [WeaponId, WeaponId | null] = [p1Weapon, p2Weapon];
    const runKind: V07RunKind =
      opts.runKind ?? (opts.practiceBossId !== undefined && opts.practiceBossId !== null ? 'boss_practice' : 'campaign');
    const arcadePure = opts.arcadePure ?? profile.arcadePureDefault;
    const initialAutofire: readonly [boolean, boolean] = [
      profile.settings.defaultAutofire,
      profile.settings.defaultAutofire,
    ];
    const seed = (opts.seed ?? freshSeed()) >>> 0;
    const kitsFor = (): readonly [DoctrineKitId | null, DoctrineKitId | null] =>
      arcadePure
        ? [null, null]
        : [GameController.kitFor(opts.doctrineKits?.[0], p1Weapon), GameController.kitFor(opts.doctrineKits?.[1], p2Weapon)];

    if (runKind === 'boss_practice') {
      const bossId = opts.practiceBossId ?? null;
      if (bossId === null || !getUnlockedBossPracticeIds(profile).includes(bossId)) return null;
      const startSectorId = BOSS_TO_CAMPAIGN_SECTOR[bossId];
      const phase = opts.practicePhase ?? 1;
      if (phase < 1 || phase > 3) return null;
      const sectorIndex = campaignSectorIndexOf(CONTENT_REGISTRY, startSectorId);
      const sector = resolveSectorDef(CONTENT_REGISTRY, startSectorId);
      const bossSegIdx = sector.segments.findIndex((seg) => seg.kind === 'boss');
      const par = parWeaponLevelFor(startSectorId);
      const requested = opts.practiceWeaponLevel ?? opts.startWeaponLevel ?? par;
      const useLast = opts.useLastBuild;
      const wantsLast = (pilot: 0 | 1): boolean =>
        useLast === undefined ? false : typeof useLast === 'boolean' ? useLast : useLast[pilot];
      const snapshotFor = (pilot: 0 | 1, weaponId: WeaponId | null): PracticeBuildSnapshot | null =>
        !arcadePure && weaponId !== null && wantsLast(pilot) ? getPracticeSnapshotForPlane(profile, weaponId) : null;
      return {
        seed,
        mode,
        campaignMode: isClassicSectorId(startSectorId) ? 'classic' : 'core',
        runKind: 'boss_practice',
        weapons,
        startSectorId,
        startSegmentIndex: bossSegIdx >= 0 ? bossSegIdx : 0,
        maxSectorIndex: sectorIndex,
        startWeaponLevel: clampWeaponLevel(Math.max(par, requested)),
        practicePhase: phase,
        practiceBossId: bossId,
        threatRank: 0,
        arcadePure,
        doctrineKits: kitsFor(),
        practiceSnapshot: [snapshotFor(0, p1Weapon), snapshotFor(1, p2Weapon)],
        initialAutofire,
      };
    }

    if (runKind === 'drop_in') {
      const def = DROP_IN_ACTS.find((d) => d.sectorId === opts.startSectorId) ?? DROP_IN_ACTS[0];
      if (def === undefined || !isDropInActUnlocked(profile, def.act)) return null;
      const order = campaignOrderFor('core');
      return {
        seed,
        mode,
        campaignMode: 'core',
        runKind: 'drop_in',
        weapons,
        startSectorId: def.sectorId,
        startSegmentIndex: 0,
        maxSectorIndex: Math.max(def.sectorIndex, order.length - 1),
        startWeaponLevel: parWeaponLevelFor(def.sectorId),
        practicePhase: 1,
        practiceBossId: null,
        threatRank: 0,
        arcadePure,
        doctrineKits: kitsFor(),
        practiceSnapshot: [null, null],
        initialAutofire,
      };
    }

    const campaignMode: CampaignMode =
      opts.campaignMode ??
      (opts.startSectorId !== undefined && isClassicSectorId(opts.startSectorId) ? 'classic' : this.campaignMode);
    const order = campaignOrderFor(campaignMode);
    const startSectorId =
      opts.startSectorId !== undefined && order.includes(opts.startSectorId) ? opts.startSectorId : (order[0] ?? 'sec_1_emerald_foothills');
    const requestedRank = clampThreatRank(opts.threatRank ?? 0);
    if (requestedRank > getMaxSelectableThreatRank(profile)) return null;
    return {
      seed,
      mode,
      campaignMode,
      runKind: 'campaign',
      weapons,
      startSectorId,
      startSegmentIndex: 0,
      maxSectorIndex: Math.max(0, order.length - 1),
      startWeaponLevel: clampWeaponLevel(opts.startWeaponLevel ?? this.urlStartWeaponLevel),
      practicePhase: 1,
      practiceBossId: null,
      threatRank: requestedRank,
      arcadePure,
      doctrineKits: [null, null],
      practiceSnapshot: [null, null],
      initialAutofire,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Sortie lifecycle                                                    */
  /* ------------------------------------------------------------------ */

  private resetRunTracking(): void {
    clearTimeout(this.debriefFallbackTimer);
    this.debriefFallbackTimer = undefined;
    this.clearOnlineHolds();
    this.localOnlinePilot = null;
    this.preparingSector = true;
    this.preparedSectorId = null;
    this.sectorLoadErrorBanner = null;
    this.sectorLoadError = null;
    this.pendingSectorRetry = null;
    this.activeStingerTrack = null;
    this.lastBossPhaseIndex = -1;
    this.lastBossEnrageVariant = 0;
    this.pendingTrophyUnlockAudio = false;
    this.audio.setTempoScale(1.0);
    this.loop.setPaused(true);
    this.paused = false;
    this.settling = false;
    this.lostLeaseRunId = null;
    // An aborted run may still be settling; its awaiters keep the real promise.
    if (this.activeSettlements.size === 0) this.settlePromise = null;
    this.debrief = null;
    this.lastReplay = null;
    this.replayTruncated = false;
    this.draftCommands = [];
    this.clearActiveBanner();
    this.pendingInputFrame = false;
    this.lastPhase = 'Playing';
    this.lastBossActive = false;
    this.lastRefitActive = false;
    this.maxMedalChainBps = 0;
    this.pilotPeakWeaponLevels = [1, 1];
    this.sectorClears = [];
    this.closedRefit = null;
    this.prefetchedNextForSector = null;
    this.hudTickWindowEnd = 0;
    this.lastHudPilotLevels = [1, 1];
    this.lastHudPilotPIcons = [0, 0];
  }

  private enterCombat(world: WorldState, seed: number, seq: number): void {
    if (!this.disableRenderer && !this.createRenderer) {
      prefetchPixiRenderer();
    }
    this.world = world;
    this.entryTick = world.tick;
    this.hudTickWindowEnd = 0;
    this.lastHudPilotLevels = [world.players[0].weaponLevel, world.players[1].weaponLevel];
    this.lastHudPilotPIcons = [world.players[0].pIconsInTier, world.players[1].pIconsInTier];
    for (const p of world.players) {
      if (p.active && p.weaponLevel > this.pilotPeakWeaponLevels[p.pilot]) {
        this.pilotPeakWeaponLevels[p.pilot] = p.weaponLevel;
      }
    }
    this.peakWeaponLevel = Math.max(this.peakWeaponLevel, this.computePeakWeaponLevel(world)) as WeaponLevel;
    this.lastPhase = world.phase;
    this.lastBossActive = world.boss.active;
    this.lastRefitActive = world.refitOffer.active;
    this.lastSectorIndex = world.timeline.sectorIndex;
    this.sectorStartTick = world.tick;
    this.renderer?.resetVfx(seed);
    this.audio.resetSortieAudio(world.mode === 'coop');
    this.screen = 'combat';
    this.syncInputCapture();
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    this.inputPoller.clearHeldUntilRelease();
    this.cueSectorMusic(world);
    this.runSectorPrewarm(
      world.timeline.sectorId,
      Math.floor(world.timeline.totalScrollPxFx / 256),
      seq,
      undefined,
      false,
      Math.floor(world.timeline.sectorStartScrollPxFx / 256),
    );
    this.pushSnapshot();
  }

  private launchSortie(launch: SortieLaunch): void {
    const spec = launch.spec;
    const priorCheckpoint = this.checkpoint;
    const hadTabLockConflict = this.tabLockConflict;
    const seq = ++this.transitionSeq;
    this.resetRunTracking();
    this.localOnlinePilot = this.online ? this.online.view.pilot : null;
    this.clearScopedStorageWarning('tab_lock');
    this.clearScopedStorageWarning('runtime_error');
    this.currentSeed = spec.seed;
    this.runId = freshRunId(spec.seed);
    this.lastLaunch = launch;
    this.activeLaunchSpec = spec;
    this.activeSortieSelection = sortieSelectionFromSpec(spec);
    this.campaignMode = spec.campaignMode;

    // A new non-practice run discards an unlocked stored checkpoint (Core or Classic) while
    // preserving one held by another live tab. Boss Practice NEVER touches a resumable checkpoint.
    if (!this.online && spec.runKind !== 'boss_practice') {
      this.checkpointRefreshSeq++; // A refresh still in flight describes the slot before this run.
      if (priorCheckpoint !== null && this.storage !== null) {
        if (!hadTabLockConflict) {
          this.checkpoint = null;
          this.tabLockConflict = false;
        }
        this.retireCheckpoint(priorCheckpoint, false);
      } else {
        this.checkpoint = null;
        this.tabLockConflict = false;
      }
    }

    const world = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);
    this.currentMaxSectorIndex = spec.maxSectorIndex;
    this.peakWeaponLevel = spec.startWeaponLevel;
    this.pilotPeakWeaponLevels = [spec.startWeaponLevel, spec.startWeaponLevel];
    this.recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
    this.enterCombat(world, spec.seed, seq);
  }

  /**
   * Lease-safe checkpoint retirement: `consumeCheckpointForResume` claims the multi-tab lease first;
   * when this tab owns it `deleteCheckpoint` is issued, and when missing/stale `loadCheckpoint` cleans up.
   */
  private retireCheckpoint(target: RunCheckpointV4, announce: boolean): void {
    const storage = this.storage;
    if (storage === null) return;
    const targetRunId = target.ownerRunId || target.runId;
    void this.enqueueStorage('checkpoint', async () => {
      let acquiredClaim = false;
      // The previous settlement may have failed while this discard was queued.
      if (this.pendingFailedSettlements.has(targetRunId) || this.lostLeaseRunId === targetRunId) {
        this.checkpoint = target;
        this.pushSnapshot();
        return;
      }
      const claimed = await storage.consumeCheckpointForResume(targetRunId);
      acquiredClaim = claimed !== null;
      if (claimed === null && storage.lastResumeRejection === 'tab_lock') {
        // Another tab is flying this sortie: deleting it here would break that tab's payout.
        this.checkpoint = target;
        this.tabLockConflict = true;
        if (announce) {
          this.setScopedStorageWarning(
            'checkpoint',
            'Another tab is currently flying this sortie; close it before discarding its checkpoint.',
          );
        }
      } else if (claimed === null && storage.lastResumeRejection === 'missing') {
        // Stale, corrupt, legacy or already-retired record: clean up under retiringStale semantics without a held lease.
        await storage.loadCheckpoint({ simSchemaVersion: SIM_SCHEMA_VERSION, contentHash: CONTENT_HASH });
        if (this.checkpoint !== null && (this.checkpoint.ownerRunId || this.checkpoint.runId) === targetRunId) {
          this.checkpoint = null;
        }
        this.tabLockConflict = false;
      } else {
        try {
          await storage.deleteCheckpoint(targetRunId);
        } catch (err) {
          // The record survived, so hand its lease back or no tab could resume or discard it.
          if (acquiredClaim) await storage.releaseRunLock(targetRunId);
          throw err;
        }
        if (this.checkpoint !== null && (this.checkpoint.ownerRunId || this.checkpoint.runId) === targetRunId) {
          this.checkpoint = null;
        }
        this.tabLockConflict = false;
      }
      this.pushSnapshot();
    }).catch((err: unknown) => {
      this.checkpoint ??= target;
      this.setScopedStorageWarning('checkpoint', `Failed to discard checkpoint: ${errorDetail(err, 'Discard failed.')}`);
      this.pushSnapshot();
    });
  }

  private pilotBuild(p: WorldState['players'][number]): PilotBuildSummary {
    return {
      pilot: p.pilot,
      weaponId: p.weaponId,
      weaponLevel: p.weaponLevel,
      upgradeMask: p.upgradeMask,
      overhauls: overhaulIdsOf(p.weaponId, p.upgradeMask),
      modules: [...p.modules],
    };
  }

  private handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void> {
    const world = this.world;
    if (world === null) return Promise.resolve();
    if (this.settlePromise !== null && this.settleRunId === this.runId) return this.settlePromise;
    const generation = this.initGeneration;
    this.transitionSeq++;
    this.coreMusicPending = false;
    this.preparingSector = false;
    this.clearOnlineHolds();
    this.lastBossPhaseIndex = -1;
    this.lastBossEnrageVariant = 0;
    this.pendingTrophyUnlockAudio = false;
    this.prefetchedNextForSector = null;
    this.hudTickWindowEnd = 0;
    this.clearActiveBanner();
    this.audio.setTempoScale(1.0);
    if (outcome === 'abort') this.audio.clearPendingDelayed();
    this.settling = true;
    const finalStateHash = computeStateHash(world);
    if (outcome !== 'abort') this.online?.finished(world.tick, finalStateHash >>> 0);
    this.syncLoopRunState();
    this.syncInputCapture();

    this.lastReplay = this.recorder?.finalize(finalStateHash) ?? null;
    this.recorder = null;
    const rules = world.rules;
    const rewardsEnabled = rules.rewardsEnabled;
    const runId = this.runId;
    const spec = this.activeLaunchSpec;
    const localPilot = this.localOnlinePilot;
    const weapons: readonly [WeaponId, WeaponId | null] = spec?.weapons ?? [
      world.players[0].weaponId,
      world.mode === 'coop' ? world.players[1].weaponId : null,
    ];
    const settlementWeapons: readonly [WeaponId, WeaponId | null] =
      localPilot !== null
        ? [world.players[localPilot].weaponId, world.players[localPilot === 0 ? 1 : 0].weaponId]
        : weapons;
    const campaignTicks =
      outcome === 'victory' && rules.runKind === 'campaign' && rules.startSectorIndex === 0 && world.economy.trueClear
        ? world.tick
        : null;
    const settlement: RunSettlementV4 = {
      runId,
      outcome,
      mode: world.mode,
      campaignMode: rules.campaignMode,
      weapons: settlementWeapons,
      score: world.economy.score,
      sectorReached: world.timeline.sectorIndex + 1,
      sectorClears: [...this.sectorClears],
      campaignTicks,
      reachedBossIds: [...world.economy.bankedRewards.reachedBossIds],
      clearedBossIds: [...world.economy.bankedRewards.clearedBossIds],
      threatRank: rules.threatRank,
      fullDismantles: world.economy.fullDismantles,
      rewardsEnabled,
    };
    // "My Last Build" — one per plane, from real (non-practice, non-Arcade-Pure) builds only.
    const activePilots = world.players.filter((p) => p.active);
    for (const p of activePilots) {
      if (p.weaponLevel > this.pilotPeakWeaponLevels[p.pilot]) {
        this.pilotPeakWeaponLevels[p.pilot] = p.weaponLevel;
      }
    }
    const snapshotOfPilot = (p: WorldState['players'][number]): PracticeBuildSnapshot =>
      practiceBuildSnapshotOf({
        weaponId: p.weaponId,
        weaponLevel: Math.max(p.weaponLevel, this.pilotPeakWeaponLevels[p.pilot]) as WeaponLevel,
        upgradeMask: p.upgradeMask,
        modules: p.modules,
      });
    let snapshots: PracticeBuildSnapshot[] = [];
    if (rewardsEnabled && !rules.arcadePure && rules.runKind !== 'boss_practice') {
      if (localPilot !== null) {
        const localPlayer = world.players[localPilot];
        if (localPlayer.active) snapshots = [snapshotOfPilot(localPlayer)];
      } else {
        // Local 2P on the same plane prefers P1's build over P2's.
        const seen = new Set<WeaponId>();
        for (const p of activePilots) {
          if (seen.has(p.weaponId)) continue;
          seen.add(p.weaponId);
          snapshots.push(snapshotOfPilot(p));
        }
      }
    }
    const builds = activePilots.map((p) => this.pilotBuild(p));
    const peakWeaponLevel = Math.max(this.peakWeaponLevel, this.computePeakWeaponLevel(world)) as WeaponLevel;
    const maxMedalChainBps = Math.max(this.maxMedalChainBps, world.economy.medalChainBps);
    const badgesBefore = getAllThreatClearBadges(this.profile).totalCleared;
    const sectorClearTicks = [...this.sectorClears];
    const buildDebrief = (profile: ProfileSaveV4, rewardsBanked = rewardsEnabled): DebriefSummarySnapshot => {
      return {
        outcome,
        mode: world.mode,
        campaignMode: rules.campaignMode,
        runKind: rules.runKind,
        arcadePure: rules.arcadePure,
        threatRank: rules.threatRank,
        sortieSelection: this.activeSortieSelection,
        tick: world.tick,
        score: world.economy.score,
        finalStateHash,
        bossDefeated: world.boss.defeated,
        bossTimedOut: world.boss.timedOut,
        bossFullDismantled: world.boss.fullDismantled,
        sectorNoHit: outcome === 'victory' && world.timeline.sectorNoHitValid && !world.boss.timedOut,
        trueClear: world.economy.trueClear,
        hasReplay: this.lastReplay !== null && !this.replayTruncated,
        sectorId: world.timeline.sectorId,
        sectorIndex: world.timeline.sectorIndex,
        sectorName: sectorDisplayName(world.timeline.sectorId, CONTENT_REGISTRY),
        kills: activePilots.reduce((sum, p) => sum + p.stats.kills, 0),
        grazes: activePilots.reduce((sum, p) => sum + p.stats.grazes, 0),
        maxMedalChainBps,
        peakWeaponLevel,
        fullDismantles: world.economy.fullDismantles,
        bossesCleared: [...world.economy.bankedRewards.clearedBossIds],
        weapons,
        builds,
        sectorClearTicks,
        campaignTicks,
        ...this.debriefRecords(profile, settlement, badgesBefore, rewardsBanked),
        rewardsBanked,
      };
    };

    const isClassicSortie = rules.campaignMode === 'classic' || isClassicSectorId(world.timeline.sectorId);
    if (outcome === 'victory') {
      const track = isClassicSortie ? 'bgm_classic_victory' : 'bgm_victory';
      this.activeStingerTrack = track;
      this.audio.playMusic(track);
    } else if (outcome === 'game_over') {
      const track = isClassicSortie ? 'bgm_classic_gameover' : 'bgm_gameover';
      this.activeStingerTrack = track;
      this.audio.playMusic(track);
    } else {
      this.activeStingerTrack = null;
      this.audio.playMusic('bgm_debrief');
    }

    const storage = this.storage;
    const settlementReq: SettlementCommitRequestV4 = {
      ...settlement,
      practiceBuilds: snapshots,
      profile: this.durableProfile,
      deleteCheckpointRunId: rewardsEnabled ? runId : null,
    };
    const scope: StorageErrorScope = `settlement:${runId}`;
    clearTimeout(this.debriefFallbackTimer);
    this.debriefFallbackTimer = undefined;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    if (outcome !== 'abort' && storage !== null && rewardsEnabled) {
      fallbackTimer = setTimeout(() => {
        if (this.debriefFallbackTimer === fallbackTimer) this.debriefFallbackTimer = undefined;
        if (this.runId !== runId || this.screen !== 'combat' || this.debrief !== null) return;
        this.setScopedStorageWarning(scope, 'Saving sortie results is taking longer than expected…');
        this.debrief = buildDebrief(this.profile, false);
        this.pushSnapshot();
      }, DEBRIEF_SETTLE_TIMEOUT_MS);
      this.debriefFallbackTimer = fallbackTimer;
    }
    const clearFallbackTimer = (): void => {
      if (fallbackTimer !== undefined) {
        clearTimeout(fallbackTimer);
        if (this.debriefFallbackTimer === fallbackTimer) this.debriefFallbackTimer = undefined;
        fallbackTimer = undefined;
      }
    };
    const commit: Promise<ProfileSaveV4> =
      storage === null || !rewardsEnabled
        ? Promise.resolve().then(() => {
            this.profile = snapshots.reduce(recordPracticeBuildSnapshot, settleRunIntoProfileV4(this.profile, settlement));
            return this.profile;
          })
        : this.enqueueStorage(scope, async () => {
            const profile = await this.hydrateProfileBeforeMerge(storage);
            const req: SettlementCommitRequestV4 = { ...settlementReq, profile };
            try {
              const next = await storage.commitSortieSettlement(req);
              this.profile = this.mergeIncomingProfile(next);
              this.pendingFailedSettlements.delete(runId);
            } catch (err) {
              if (err instanceof RunLeaseConflictError) this.recoverLeaseConflict(runId);
              else if (err instanceof NewerBuildDetectedError) this.forgetRefusedCheckpoint(runId);
              else this.pendingFailedSettlements.set(runId, req);
              throw err;
            }
            return this.profile;
          });
    const promise = commit.then(
      (profile) => {
        clearFallbackTimer();
        this.activeSettlements.delete(runId);
        if (generation !== this.initGeneration) return;
        this.clearScopedStorageWarning(scope);
        if (
          rewardsEnabled &&
          this.runId === runId &&
          this.checkpoint !== null &&
          (this.checkpoint.ownerRunId || this.checkpoint.runId) === runId
        ) {
          this.checkpoint = null;
        }
        if (this.runId === runId && this.screen === 'combat') this.debrief = buildDebrief(profile);
        this.pushSnapshot();
      },
      (err: unknown) => {
        clearFallbackTimer();
        this.activeSettlements.delete(runId);
        if (generation !== this.initGeneration) return;
        if (err instanceof RunLeaseConflictError) {
          this.clearScopedStorageWarning(scope);
          this.setScopedStorageWarning('tab_lock', err.message);
        } else if (err instanceof NewerBuildDetectedError) {
          this.clearScopedStorageWarning(scope);
          this.setScopedStorageWarning('profile', NEWER_BUILD_SETTLEMENT_WARNING);
        } else {
          this.setScopedStorageWarning(
            scope,
            `Failed to save sortie settlement: ${errorDetail(err, 'Settlement write failed.')} Retry to save before restarting.`,
          );
        }
        this.audio.playUi('ui_error');
        if (outcome === 'abort' && this.runId === runId && !(err instanceof RunLeaseConflictError)) {
          void this.refreshResumableCheckpoint().then(() => this.pushSnapshot());
        }
        if (this.runId === runId && this.screen === 'combat') this.debrief = buildDebrief(this.profile, false);
        this.pushSnapshot();
      },
    );
    this.settlePromise = promise;
    this.settleRunId = runId;
    this.activeSettlements.set(runId, promise);
    return promise;
  }

  private buildCheckpoint(world: WorldState, spec: LaunchRunSpecV4, runId: string): RunCheckpointV4 {
    return {
      schemaVersion: 4,
      ownerRunId: runId,
      runId,
      savedAtIso: new Date().toISOString(),
      simSchemaVersion: SIM_SCHEMA_VERSION,
      contentHash: CONTENT_HASH,
      paidThroughSector: world.timeline.sectorIndex,
      mode: world.mode,
      nextSectorId: world.timeline.sectorId,
      seed: spec.seed,
      launchSpec: spec,
      sectorClears: [...this.sectorClears],
      maxMedalChainBps: Math.max(this.maxMedalChainBps, world.economy.medalChainBps),
      worldSnapshot: serializeWorldState(world),
      inputLog: [],
      draftCommands: this.draftCommands.map((c) => ({ ...c })),
      reachedBossIds: [...world.economy.bankedRewards.reachedBossIds],
      clearedBossIds: [...world.economy.bankedRewards.clearedBossIds],
      maxSectorIndex: this.currentMaxSectorIndex,
    };
  }

  private commitSectorCheckpoint(world: WorldState): void {
    if (this.online) return; // A live room resumes through its socket, preserving the local checkpoint.
    const storage = this.storage;
    const spec = this.activeLaunchSpec;
    if (storage === null || spec === null || world.rules.runKind === 'boss_practice' || !world.rules.rewardsEnabled) return;
    if (this.pendingFailedSettlements.size > 0) {
      void this.retryPendingFailedSettlements();
    }
    const checkpoint = this.buildCheckpoint(world, spec, this.runId);
    void this.enqueueStorage('checkpoint', async () => {
      const profile = await this.hydrateProfileBeforeMerge(storage);
      const res = await storage.commitSectorCheckpoint({ checkpoint, profile });
      this.profile = this.mergeIncomingProfile(res.profile);
      if (res.ok) {
        if (this.runId === checkpoint.runId && this.world === world) this.checkpoint = checkpoint;
      } else if (res.conflict === 'foreign_checkpoint_owner') {
        this.setScopedStorageWarning(
          'checkpoint',
          'An older run checkpoint is still saved — settle or discard it before checkpointing a new run.',
        );
        const foreign = await storage.loadCheckpoint({ simSchemaVersion: SIM_SCHEMA_VERSION, contentHash: CONTENT_HASH }).catch(() => null);
        if (foreign !== null) this.checkpoint = foreign;
      } else if (res.conflict === 'tab_lock') {
        this.handleTabLockConflict(checkpoint.runId);
      } else if (res.conflict === 'already_settled') {
        this.setScopedStorageWarning('checkpoint', 'This sortie was already settled — it can no longer save checkpoints.');
      } else if (res.conflict === 'newer_build') {
        this.setScopedStorageWarning('checkpoint', 'A newer build owns this save — run checkpoints are paused.');
      }
      return res;
    })
      .then(() => this.pushSnapshot())
      .catch((err: unknown) => {
        this.setScopedStorageWarning(
          'checkpoint',
          `Failed to save sector checkpoint: ${errorDetail(err, 'Checkpoint write failed.')}`,
        );
        this.pushSnapshot();
      });
  }

  private leaveCombat(): void {
    clearTimeout(this.contextRestoreDeadline);
    clearTimeout(this.debriefFallbackTimer);
    this.debriefFallbackTimer = undefined;
    this.clearRendererDeadline();
    this.clearOnlineHolds();
    this.localOnlinePilot = null;
    this.lostLeaseRunId = null;
    this.clearScopedStorageWarning('tab_lock');
    this.clearScopedStorageWarning('runtime_error');
    this.transitionSeq++;
    this.coreMusicPending = false;
    this.preparingSector = false;
    this.preparedSectorId = null;
    this.sectorLoadErrorBanner = null;
    this.sectorLoadError = null;
    this.pendingSectorRetry = null;
    this.activeStingerTrack = null;
    this.lastBossPhaseIndex = -1;
    this.lastBossEnrageVariant = 0;
    this.pendingTrophyUnlockAudio = false;
    this.prefetchedNextForSector = null;
    this.hudTickWindowEnd = 0;
    this.clearActiveBanner();
    this.audio.setTempoScale(1.0);
    this.audio.clearPendingDelayed();
    this.world = null;
    this.recorder = null;
    this.lastReplay = null;
    this.debrief = null;
    // An in-flight settlement stays tracked via `settlePromise` so awaiters get the real commit.
    this.paused = false;
    this.inputPoller.clearHeldUntilRelease();
    this.screen = 'title';
    this.syncLoopRunState();
    this.syncInputCapture();
    this.playScreenMusic();
    if (this.pendingFailedSettlements.size > 0) {
      void this.retryPendingFailedSettlements();
    }
    this.pushSnapshot();
  }

  /**
   * A new sector or a restored Refit needs a fresh downbeat. An immediate crate in Core S9/S10
   * keeps the current music playing. Core S6 defers its crate to the post-boss bay.
   */
  private cueSectorMusic(world: WorldState): void {
    this.coreMusicPending = !isClassicSectorId(world.timeline.sectorId);
    if (!this.coreMusicPending) this.playScreenMusic();
    else if (world.phase === 'RefitOffer') this.audio.playMusic(trackForSector(world.timeline.sectorId), 'refit');
    else this.audio.stopMusic();
  }

  private launchCoreMusic(): void {
    if (!this.coreMusicPending) return;
    this.coreMusicPending = false;
    this.playScreenMusic();
  }

  private playScreenMusic(): void {
    const world = this.world;
    if (this.screen === 'combat') {
      // A late unlock must keep the pending launch, abort music or end-of-run stinger.
      if (this.coreMusicPending || this.settling || this.activeStingerTrack !== null) return;
      if (world !== null && (world.phase === 'Playing' || world.phase === 'RefitOffer')) {
        const sectorDef = resolveSectorDef(CONTENT_REGISTRY, world.timeline.sectorId);
        const isClassic = isClassicSectorId(world.timeline.sectorId);
        // Authentic 1990 Fire Shark Classic: ROM Track 0x07 (Carrier Landing) plays after Stages 1–9 clear
        // and throughout the intermission Refit Bay, then yields to the next stage's theme.
        const inClassicStageClear =
          isClassic &&
          world.rules.runKind !== 'boss_practice' &&
          (world.phase === 'RefitOffer' ||
            (world.timeline.sectorClearGraceTicks > 0 && world.timeline.sectorIndex < this.currentMaxSectorIndex));
        if (inClassicStageClear) {
          this.audio.setTempoScale(1.0);
          this.audio.playMusic('bgm_classic_clear');
          return;
        }
        const inBossEncounter =
          (world.boss.active && world.boss.bossId !== null) ||
          (world.timeline.isBossSegment && !world.boss.defeated && !world.boss.timedOut);
        if (inBossEncounter) {
          this.audio.playMusic(bossMusic(world, CONTENT_REGISTRY));
          this.syncBossTempoScale(world);
        } else {
          this.audio.setTempoScale(1.0);
          this.audio.playMusic(isClassic ? sectorDef.trackId : trackForSector(world.timeline.sectorId));
        }
        return;
      }
      this.audio.setTempoScale(1.0);
      this.audio.playMusic('bgm_debrief');
      return;
    }
    this.activeStingerTrack = null;
    this.audio.setTempoScale(1.0);
    this.audio.playMusic('bgm_title');
  }

  private onPauseToggle(): void {
    if (this.screen !== 'combat' || this.world?.phase !== 'Playing' || this.sectorLoadError !== null) return;
    this.setPaused(!this.paused);
  }

  /* ------------------------------------------------------------------ */
  /* GameActions                                                         */
  /* ------------------------------------------------------------------ */

  connectRoom(code: string, campaign: CampaignMode): void {
    if (this.screen !== 'title') return;
    this.closeRoom();
    this.transitionSeq++;
    const endpoint = roomEndpoint();
    if (!endpoint) return;
    this.online = new OnlineRoom(endpoint, '1/' + SIM_SCHEMA_VERSION + '/' + CONTENT_HASH, code, campaign, {
      launch: (seed, campaignMode, choices) => {
        const spec = this.buildLaunchSpec({
          mode: 'coop',
          campaignMode,
          seed,
          runKind: 'campaign',
          arcadePure: false,
          startWeaponLevel: 1,
          weapons: [choices[0].weapon, choices[1].weapon],
        });
        if (spec) this.launchSortie({ spec: { ...spec, initialAutofire: [choices[0].autofire, choices[1].autofire] } });
        if (typeof document !== 'undefined' && document.hidden) {
          this.manualOrBlurHold = true;
          this.online?.hold(true);
        }
      },
      draftAvailable: () => this.applyOnlineDrafts(),
      changed: () => {
        if (this.online && this.world && !this.settling) {
          const blocked = this.online.blocked;
          if (this.paused !== blocked) this.inputPoller.clearHeldUntilRelease();
          this.paused = blocked;
          if (!blocked) this.clearScopedStorageWarning('runtime_error');
          this.syncLoopRunState();
          this.syncInputCapture();
        }
        this.pushSnapshot();
      },
      ended: () => {
        if (this.world && !this.settling) {
          void this.handleSortieEnd('abort');
          this.leaveCombat();
        } else this.pushSnapshot();
      },
    });
    // Packaged Tauri origins do not host a same-origin /coop relay.
    if (isTauriRuntime() && !import.meta.env.VITE_COOP_URL) {
      this.online.view = { ...this.online.view, status: 'ended', message: 'Online rooms are unavailable in this desktop build.' };
    } else {
      this.online.connect();
    }
    this.pushSnapshot();
  }

  readyRoom(weapon: WeaponId): void {
    this.unlockAudio();
    this.online?.ready(weapon, this.profile.settings.defaultAutofire);
  }

  closeRoom(): void {
    if (!this.online) return;
    this.online.close();
    this.online = null;
    this.clearOnlineHolds();
    if (this.screen === 'title') {
      this.syncInputCapture();
      this.coopInputStatus = this.inputPoller.validateCoopInputs();
    }
    this.pushSnapshot();
  }

  startSortie(opts?: StartSortieOptions): void {
    if (this.online !== null) return;
    const early = this.hydrating;
    if (!early && this.pendingProfileWrites === 0 && this.pendingFailedSettlements.size === 0 && this.activeSettlements.size === 0) {
      this.executeStartSortie(opts);
      return;
    }
    const seq = ++this.transitionSeq;
    const cancelled = (): boolean => seq !== this.transitionSeq || this.online !== null;
    void (async () => {
      if (early) await this.whenStorageReady();
      // An aborted run may be about to bank the very unlock this launch asks for.
      while (this.activeSettlements.size > 0 && !cancelled()) await Promise.all(this.activeSettlements.values());
      if (cancelled()) return;
      if (this.pendingFailedSettlements.size > 0) {
        await this.retryPendingFailedSettlements();
      }
      let drained: Promise<void> | null = null;
      while (this.pendingProfileWrites > 0 && this.profileWriteQueue !== drained) {
        drained = this.profileWriteQueue;
        await drained;
      }
      if (cancelled()) return;
      // Planes requested before the save was read are flown, never remembered over the saved ones.
      this.executeStartSortie(opts, !early);
    })();
  }

  private inputsReady(mode: LaunchRunSpecV4['mode']): boolean {
    if (mode !== 'coop' || this.online) return true;
    this.coopInputStatus = this.inputPoller.validateCoopInputs();
    if (this.coopInputStatus.valid) return true;
    this.audio.playUi('ui_error');
    this.pushSnapshot();
    return false;
  }

  private executeStartSortie(opts?: StartSortieOptions, rememberPicks = true): void {
    if (this.online !== null) return;
    const mode = opts?.mode ?? (this.profile.coopModeEnabled ? 'coop' : 'solo');
    if (!this.inputsReady(mode)) return;
    const spec = this.buildLaunchSpec({ ...(opts ?? {}), mode });
    if (spec === null) {
      this.audio.playUi('ui_error');
      this.pushSnapshot();
      return;
    }
    // Remember the Flight Deck picks (planes, campaign) for the next visit.
    const [w1, w2] = spec.weapons;
    if (
      rememberPicks &&
      (this.profile.lastP1Weapon !== w1 ||
        (w2 !== null && this.profile.lastP2Weapon !== w2) ||
        (spec.runKind === 'campaign' && this.profile.lastCampaignMode !== spec.campaignMode))
    ) {
      this.commitProfile((p) => {
        const seeded = seedLegacyZeroThreatPlanesV4(p);
        return {
          ...seeded,
          lastP1Weapon: w1,
          lastP2Weapon: w2 ?? seeded.lastP2Weapon,
          lastCampaignMode: spec.runKind === 'campaign' ? spec.campaignMode : seeded.lastCampaignMode,
        };
      });
    }
    this.launchSortie({ spec });
  }

  selectWeapon(pilot: 0 | 1, weaponId: WeaponId): void {
    if (!isWeaponId(weaponId)) return;
    const current = pilot === 0 ? this.profile.lastP1Weapon : this.profile.lastP2Weapon;
    if (!this.hydrating && current === weaponId) return;
    this.commitProfile((p) => {
      const seeded = seedLegacyZeroThreatPlanesV4(p);
      return pilot === 0 ? { ...seeded, lastP1Weapon: weaponId } : { ...seeded, lastP2Weapon: weaponId };
    });
  }

  resumeCheckpoint(): void {
    if (this.online !== null) return;
    const storage = this.storage;
    const checkpoint = this.checkpoint;
    if (storage === null || checkpoint === null || !this.inputsReady(checkpoint.mode)) return;
    if (this.pendingFailedSettlements.has(checkpoint.runId)) {
      void this.retryPendingFailedSettlements();
      return;
    }
    const runId = checkpoint.ownerRunId || checkpoint.runId;
    if (checkpoint.contentHash !== CONTENT_HASH) {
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
          contentHash: CONTENT_HASH,
        });
        if (seq !== this.transitionSeq || this.online !== null) {
          if (cp !== null) storage.releaseRunLock(runId);
          return;
        }
        if (cp === null) {
          if (storage.lastResumeRejection === 'tab_lock') this.tabLockConflict = true;
          else this.checkpoint = null;
          this.pushSnapshot();
          return;
        }
        if (!this.inputsReady(cp.mode)) {
          storage.releaseRunLock(runId);
          return;
        }
        let world: WorldState;
        try {
          world = deserializeWorldState(cp.worldSnapshot);
          if (world.contentHash !== cp.contentHash || world.timeline.sectorId !== cp.nextSectorId ||
              world.mode !== cp.mode || world.mode !== cp.launchSpec.mode ||
              (world.phase !== 'Playing' && world.phase !== 'RefitOffer')) throw new Error('Checkpoint mismatch');
          validateResumedWorld(world, CONTENT_REGISTRY);
        } catch {
          await storage.deleteCheckpoint(runId);
          if (seq !== this.transitionSeq) return;
          this.checkpoint = null;
          this.setScopedStorageWarning('resume', 'The saved sortie could not be restored and was retired.');
          this.pushSnapshot();
          return;
        }
        const spec = cp.launchSpec;
        this.resetRunTracking();
        this.lastBossPhaseIndex = world.boss.active ? world.boss.phaseIndex : -1;
        this.lastBossEnrageVariant = world.boss.active ? world.boss.enrageVariant : 0;
        this.tabLockConflict = false;
        this.clearScopedStorageWarning('tab_lock');
        this.clearScopedStorageWarning(`settlement:${runId}`);
        this.clearScopedStorageWarning('runtime_error');
        // The live recording cannot replay from tick 0 any more (the world was restored).
        this.replayTruncated = true;
        this.draftCommands = cp.draftCommands.map((c) => ({ ...c }));
        this.sectorClears = [...(cp.sectorClears ?? [])];
        this.maxMedalChainBps = Math.max(cp.maxMedalChainBps ?? 0, world.economy.medalChainBps);
        this.peakWeaponLevel = this.computePeakWeaponLevel(world);
        this.pilotPeakWeaponLevels = [world.players[0].weaponLevel, world.players[1].weaponLevel];
        this.currentSeed = spec.seed;
        this.currentMaxSectorIndex = cp.maxSectorIndex;
        this.activeLaunchSpec = spec;
        this.activeSortieSelection = sortieSelectionFromSpec(spec);
        this.runId = runId;
        this.lastLaunch = { spec };
        // Retry / later launches stay in the campaign the checkpoint was flown in (Core or Classic).
        this.campaignMode = spec.campaignMode;
        this.recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
        this.enterCombat(world, spec.seed, seq);
      } catch (error) {
        storage.releaseRunLock(runId);
        if (seq !== this.transitionSeq) return;
        this.setScopedStorageWarning('resume', `Failed to resume sortie: ${errorDetail(error, 'Storage unavailable.')}`);
        this.pushSnapshot();
      }
    });
  }

  discardCheckpoint(): void {
    const target = this.checkpoint;
    if (target === null) return;
    this.transitionSeq++;
    this.checkpointRefreshSeq++;
    this.checkpoint = null;
    this.tabLockConflict = false;
    this.pushSnapshot();
    this.retireCheckpoint(target, true);
  }

  retrySectorLoad(): void {
    const retry = this.pendingSectorRetry;
    const error = this.sectorLoadError;
    if (this.screen !== 'combat' || !this.world || !retry) return;
    if (!error || error.retrying) {
      // The combat interface is being loaded again: give the new attempt its own full mount deadline.
      if (this.preparingSector && this.canvasHost === null && !this.disableRenderer) {
        this.watchRenderer(this.transitionSeq, CANVAS_MOUNT_TIMEOUT_MS);
      }
      return;
    }
    this.sectorLoadError = { ...error, retrying: true };
    this.pushSnapshot();
    const seq = ++this.transitionSeq;
    this.runSectorPrewarm(retry.sectorId, retry.initialScrollPx, seq, retry.onPrepared, true, retry.sectorOriginScrollPx);
  }

  continueWithDegradedAssets(): void {
    const world = this.world;
    const error = this.sectorLoadError;
    if (this.screen !== 'combat' || !world || !this.isRendererReady()) return;
    if (error?.kind !== 'assets' || error.retrying || error.sectorId !== world.timeline.sectorId) return;
    try {
      this.finishSectorPrewarm(error.sectorId);
    } catch (err) {
      this.failRenderer('The game display could not prepare this stage.', err);
    }
  }

  openTitle(): void {
    this.closeRoom();
    this.leaveCombat();
  }

  setTouchMask(mask: number | null, readDirection?: () => number): void {
    this.inputPoller.setTouchMask(mask, readDirection);
  }

  setPaused(paused: boolean): void {
    // Resuming a run that is being settled would hide the pause controls over a frozen loop.
    if (!paused && this.settling) return;
    if (!paused && (this.webglContextLost || this.onlineContextHold || this.onlineSectorLoadHold)) return;
    const room = this.online;
    if (room) {
      if (!this.isOnlineFinished()) this.manualOrBlurHold = paused;
      if (!paused) {
        this.clearScopedStorageWarning('runtime_error');
        const { status, finished, pilot } = room.view;
        if (this.paused && status === 'playing' && finished[pilot === 0 ? 1 : 0]) {
          // The relay stopped answering holds, so only this device can lift its own frame-fault pause.
          this.paused = false;
          this.inputPoller.clearHeldUntilRelease();
          this.syncLoopRunState();
          this.syncInputCapture();
        }
        this.pushSnapshot();
      }
      room.hold(paused);
      return;
    }
    if (this.screen !== 'combat' || this.world === null || this.world.phase !== 'Playing') return;
    if (!paused && this.lostLeaseRunId === this.runId) return;
    if (!paused && this.world.mode === 'coop' && !this.coopInputStatus.valid) {
      this.audio.playUi('ui_error');
      this.pushSnapshot();
      return;
    }
    this.paused = paused;
    if (!paused) this.clearScopedStorageWarning('runtime_error');
    this.syncLoopRunState();
    this.inputPoller.clearHeldUntilRelease();
    this.syncInputCapture();
    this.pushSnapshot();
  }

  restartSortie(): void {
    if (this.online) {
      const campaign = this.online.view.campaign;
      this.abortToFlightDeck();
      this.connectRoom('', campaign);
      return;
    }
    const world = this.world;
    const mode = this.lastLaunch?.spec.mode ?? 'solo';
    if (!this.inputsReady(mode)) return;
    const active = world !== null && (world.phase === 'Playing' || world.phase === 'RefitOffer');
    const launch = (): void => {
      const last = this.lastLaunch;
      if (last === null) {
        this.startSortie();
        return;
      }
      this.launchSortie({ ...last, spec: { ...last.spec, seed: freshSeed() } });
    };
    const runId = this.runId;
    if (this.lostLeaseRunId === runId) return;
    const retry = this.pendingFailedSettlements.has(runId);
    if (!active && !retry && !this.settling) {
      launch();
      return;
    }
    if (this.settling && !retry && this.debrief === null) return;
    this.loop.setPaused(true);
    const settle = retry ? this.retryPendingFailedSettlements() : this.handleSortieEnd('abort');
    if (retry) this.settlePromise = settle;
    const restartSeq = this.transitionSeq;
    void settle.then(() => {
      if (restartSeq !== this.transitionSeq || this.screen !== 'combat' || this.lostLeaseRunId === runId ||
          this.pendingFailedSettlements.has(runId) || !this.inputsReady(mode)) return;
      launch();
    });
  }

  abortToFlightDeck(): void {
    this.closeRoom();
    const currentRunId = this.runId;
    if (this.lostLeaseRunId !== currentRunId && this.checkpoint !== null && (this.checkpoint.ownerRunId || this.checkpoint.runId) === currentRunId) {
      this.checkpoint = null;
    }
    if (this.world !== null && (this.world.phase === 'Playing' || this.world.phase === 'RefitOffer')) {
      void this.handleSortieEnd('abort');
    }
    this.leaveCombat();
  }

  /**
   * Leaves a sortie whose display or stage failed to load. A run that never stepped in this session has
   * nothing to settle, so a resumed checkpoint stays saved and only its lease is handed back.
   */
  leaveFailedLoad(): void {
    const world = this.world;
    if (world !== null && world.tick > this.entryTick) {
      this.abortToFlightDeck();
      return;
    }
    if (world !== null) this.storage?.releaseRunLock(this.runId);
    this.openTitle();
  }

  /** Refit Bay command → `applyDraftCommandToWorld` (validated, replay-recorded). */
  submitDraftCommand(pilot: 0 | 1, action: DraftAction): void {
    if (this.online) {
      if (this.world?.phase === 'RefitOffer' && this.online.view.pilot === pilot) this.online.pick(this.world.tick, action);
      return;
    }
    this.applyDraft(pilot, action);
  }

  private applyOnlineDrafts(): void {
    if (!this.online || !this.world) return;
    for (const cmd of this.online.takeDrafts(this.world.tick)) this.applyDraft(cmd.pilot, cmd.action);
  }

  private applyDraft(pilot: 0 | 1, action: DraftAction): void {
    const world = this.world;
    if (world === null || world.phase !== 'RefitOffer' || !world.refitOffer.active) return;
    const beforeCount = world.events.count;
    const beforeModules = world.players[pilot].modules.slice();
    const cmd: DraftCommand = { atTick: world.tick, pilot, action };
    const ok = applyDraftCommandToWorld(world, cmd, CONTENT_REGISTRY);
    if (!ok) {
      this.audio.playUi('ui_error');
      this.pushSnapshot();
      return;
    }
    this.recorder?.recordDraftCommand(cmd);
    this.draftCommands.push({ ...cmd });
    const appended = world.events.events.slice(beforeCount, world.events.count);
    let moduleInstallAudio: AudioSimEvent[] | null = null;
    for (const modId of world.players[pilot].modules) {
      if (!beforeModules.includes(modId) && MODULE_INSTALL_AUDIO_IDS.has(modId)) {
        (moduleInstallAudio ??= []).push({ type: 'avionics_activated', kind: modId, pilot });
      }
    }
    if (appended.length > 0 || moduleInstallAudio !== null) {
      const audioEvents =
        moduleInstallAudio !== null
          ? [...appended.filter((ev) => !(ev.type === 'retrofit_selected' && ev.pilot === pilot)), ...moduleInstallAudio]
          : appended;
      this.audio.handleEvents(audioEvents);
      if (appended.length > 0 && this.isRendererReady() && this.renderer?.vfx !== undefined) {
        this.renderer.vfx.ingestEvents({ events: appended, count: appended.length }, world);
      }
    } else {
      this.audio.playUi('ui_confirm');
    }
    this.lastRefitActive = world.refitOffer.active;
    const nextPhase = (world as WorldState).phase;
    this.lastPhase = nextPhase;
    if (nextPhase === 'Playing') {
      if (!this.online && world.mode === 'coop') {
        const validation = this.inputPoller.validateCoopInputs();
        this.coopInputStatus = {
          valid: validation.valid,
          reason: validation.reason,
          p1Source: validation.p1Source,
          p2Source: validation.p2Source,
        };
        if (!validation.valid) this.paused = true;
      }
      if (!this.online && this.lostLeaseRunId === this.runId) {
        this.paused = true;
      }
      // Bay closed: record the deferred 300t checkpoint so ordering matches `verifyReplay()`.
      if (world.tick > 0 && world.tick % CHECKPOINT_TICK_INTERVAL === 0) {
        this.recorder?.recordCheckpoint(world.tick, computeStateHash(world));
      }
      this.inputPoller.clearHeldUntilRelease();
      if (!this.disableRenderer && this.isRendererReady() && !this.preparingSector && this.preparedSectorId !== world.timeline.sectorId) {
        const seq = ++this.transitionSeq;
        this.runSectorPrewarm(
          world.timeline.sectorId,
          Math.floor(world.timeline.totalScrollPxFx / 256),
          seq,
          undefined,
          false,
          Math.floor(world.timeline.sectorStartScrollPxFx / 256),
        );
      } else {
        this.syncLoopRunState();
      }
      this.syncInputCapture();
      if (isClassicSectorId(world.timeline.sectorId)) this.playScreenMusic();
    }
    this.pushSnapshot();
  }

  exportReplayJson(): string | null {
    if (this.lastReplay === null || this.replayTruncated) return null;
    try {
      return encodeReplayJson(this.lastReplay);
    } catch {
      return null;
    }
  }

  downloadReplay(): void {
    const json = this.exportReplayJson();
    if (json === null) return;
    void this.hostWindow
      .saveTextFile(`fire_sharker_replay_${this.runId}.json`, json, 'application/json')
      .then(() => {
        if (this.clearScopedStorageWarning('replay_export')) this.pushSnapshot();
      })
      .catch((err: unknown) => {
        this.setScopedStorageWarning(
          'replay_export',
          `Failed to export replay: ${errorDetail(err, 'Replay export failed.')}`,
        );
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
    if (!this.hydrating && this.profile.coopModeEnabled === enabled) return;
    this.commitProfile((p) => ({ ...p, coopModeEnabled: enabled }), {
      afterChange: () => {
        this.syncInputCapture();
        this.coopInputStatus = this.inputPoller.validateCoopInputs();
      },
    });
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

  /** Both campaigns are built in; the switch steers the next Campaign sortie and is remembered. */
  setCampaignMode(mode: CampaignMode): void {
    if (!this.hydrating && this.campaignMode === mode) return;
    this.campaignMode = mode;
    this.commitProfile((p) => (p.lastCampaignMode === mode ? null : { ...p, lastCampaignMode: mode }), {
      onRevert: () => {
        if (this.campaignMode === mode) this.campaignMode = this.profile.lastCampaignMode;
      },
    });
    this.pushSnapshot();
  }

  setArcadePureDefault(enabled: boolean): void {
    if (!this.hydrating && this.profile.arcadePureDefault === enabled) return;
    this.commitProfile((p) => ({ ...p, arcadePureDefault: enabled }));
  }

  dismissUpgradeNotice(): void {
    if (this.upgradeNotice === null) return;
    this.upgradeNotice = null;
    this.pushSnapshot();
  }

  private computePeakWeaponLevel(world: WorldState): WeaponLevel {
    let peak: WeaponLevel = 1;
    for (const p of world.players) {
      if (p.active && p.weaponLevel > peak) peak = p.weaponLevel;
    }
    return peak;
  }

  updateSettings(patch: Partial<UserSettingsSave>): void {
    this.commitProfile((p) => ({ ...p, settings: { ...p.settings, ...patch } }), {
      scope: 'settings',
      afterChange: () => this.applySettingsToServices(this.profile.settings),
    });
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
  /* Debug host (`window.__FIRE_SHARKER__`, see `debugBridge.ts`)          */
  /* ------------------------------------------------------------------ */

  private runReplayJson(json: string): ReplayVerifyReport {
    const replay = decodeReplayJson(json);
    if (replay.simSchemaVersion !== SIM_SCHEMA_VERSION || replay.contentHash !== CONTENT_HASH) {
      return {
        ok: false,
        mismatchTick: 0,
        expectedHash: replay.finalStateHash,
        actualHash: 0,
        finalStateHash: replay.finalStateHash,
        tick: 0,
        reason: 'schema_or_content_mismatch',
      };
    }
    const result = verifyReplay(
      replay,
      (world, p1Mask, p2Mask) => stepWorld(world, p1Mask, p2Mask, CONTENT_REGISTRY, { maxSectorIndex: replay.finalSectorIndex }),
      (file) => buildWorldFromLaunchSpec(file.launchSpec, CONTENT_REGISTRY, file.contentHash),
      (world, cmd) => applyDraftCommandToWorld(world, cmd, CONTENT_REGISTRY),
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
  }

  private renderDiagnostics(): DebugRenderDiagnostics {
    const activeSectorId: string =
      this.renderer?.currentSectorId ?? this.world?.timeline.sectorId ?? 'sec_1_emerald_foothills';
    const settings = this.profile.settings;
    if (this.renderer === null) {
      return emptyRenderDiagnostics(this.fps, settings.graphicsQuality, settings.displayScaleMode, activeSectorId);
    }
    let airBossVisibleSprites = 0;
    const l3 = this.renderer.getLayer('L3_AirUnits');
    const l3AirBoss = l3.children.find((c) => c.label === 'L3_AirBoss');
    const airBossSprites = l3AirBoss?.children.find((c) => c.label === 'airBoss');
    if (airBossSprites !== undefined && 'children' in airBossSprites) {
      airBossVisibleSprites = airBossSprites.children.filter((s) => s.visible).length;
    }
    return { ...this.renderer.getRenderDiagnostics(this.fps), activeSectorId, airBossVisibleSprites };
  }

  private startDirectCombat(opts: DirectCombatOptions = {}): void {
    if (opts.graphicsQuality !== undefined) this.updateSettings({ graphicsQuality: opts.graphicsQuality });
    const mode = opts.mode ?? 'solo';
    const p1 = opts.weapon ?? this.profile.lastP1Weapon;
    const p2 = mode === 'coop' ? (opts.p2Weapon ?? this.profile.lastP2Weapon ?? p1) : null;
    const startSectorId = opts.sectorId ?? 'sec_1_emerald_foothills';
    const order = resolveCampaignOrder(CONTENT_REGISTRY, startSectorId);
    const sectorIdx = Math.max(0, order.indexOf(startSectorId));
    const spec: LaunchRunSpecV4 = {
      seed: (opts.seed ?? freshSeed()) >>> 0,
      mode,
      campaignMode: isClassicSectorId(startSectorId) ? 'classic' : 'core',
      runKind: 'campaign',
      weapons: [p1, p2],
      startSectorId,
      startSegmentIndex: 0,
      maxSectorIndex: Math.max(sectorIdx, opts.maxSectorIndex ?? sectorIdx),
      startWeaponLevel: clampWeaponLevel(opts.startWeaponLevel ?? 1),
      practicePhase: 1,
      practiceBossId: null,
      threatRank: clampThreatRank(opts.threatRank ?? 0),
      arcadePure: opts.arcadePure ?? false,
      doctrineKits: [null, null],
      practiceSnapshot: [null, null],
      initialAutofire: [this.profile.settings.defaultAutofire, this.profile.settings.defaultAutofire],
    };
    this.launchSortie({ spec, direct: true });
    const world = this.world as WorldState | null;
    if (opts.segmentIndex === undefined || world === null) return;
    const sector = resolveSectorDef(CONTENT_REGISTRY, world.timeline.sectorId);
    const seg = sector.segments[opts.segmentIndex];
    if (seg === undefined) return;
    // A segment jump is not part of the recorded launch spec: the replay can no longer verify.
    if (opts.segmentIndex !== 0) this.replayTruncated = true;
    world.timeline.segmentIndex = opts.segmentIndex;
    world.timeline.segmentKind = seg.kind;
    world.timeline.segmentTick = 0;
    world.timeline.isBossSegment = seg.kind === 'boss';
    world.timeline.scrollSpeedFx =
      seg.kind === 'fixed_set_piece' || seg.kind === 'scroll_map'
        ? seg.scrollSpeedFx
        : seg.kind === 'elastic_transit'
          ? seg.baseScrollSpeedFx
          : 256;
    if (seg.kind === 'boss') {
      if (sector.bossId !== null && !world.boss.active) spawnBoss(world, sector.bossId, CONTENT_REGISTRY);
      if (world.boss.active) this.maybePrefetchNextSector(world);
      this.lastBossActive = world.boss.active;
      this.playScreenMusic();
    }
    this.pushSnapshot();
  }

  private async forceSettleSector1ForTest(opts?: { readonly fullDismantle?: boolean }): Promise<void> {
    const world = this.world;
    if (world === null || this.settling) return;
    this.loop.setPaused(true);
    // The forced kill is not in the input log, so the recording can no longer verify.
    this.replayTruncated = true;
    // Cap at Sector 1 so clearing Colossus settles to the Victory Debrief.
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
    settleBossOutcome(world, CONTENT_REGISTRY);
    this.lastPhase = world.phase;
    this.pushSnapshot();
    for (let i = 0; i < 2 * SECTOR_CLEAR_GRACE_SAFE_STEPS && world.phase !== 'Victory' && world.phase !== 'GameOver'; i++) {
      if (world.phase === 'RefitOffer') {
        // Resolve the bay deterministically (recorded) so the test helper always reaches the Debrief.
        if (!this.autoResolveRefitBay(world)) break;
        continue;
      }
      this.stepWorldOnce(world, 0, 0);
    }
    if (world.phase === 'Victory' || world.phase === 'GameOver') {
      await this.handleSortieEnd(world.phase === 'Victory' ? 'victory' : 'game_over');
    }
  }

  /** Takes the first card for every pilot (or skips a full-bay swap) until the Refit Bay closes. */
  private autoResolveRefitBay(world: WorldState): boolean {
    for (let guard = 0; guard < 64 && world.phase === 'RefitOffer' && world.refitOffer.active; guard++) {
      let progressed = false;
      for (const pilot of [0, 1] as const) {
        for (const action of ['pick_0', 'swap_skip'] as const) {
          if (applyDraftCommandToWorld(world, { atTick: world.tick, pilot, action }, CONTENT_REGISTRY)) {
            const cmd: DraftCommand = { atTick: world.tick, pilot, action };
            this.recorder?.recordDraftCommand(cmd);
            this.draftCommands.push(cmd);
            progressed = true;
            break;
          }
        }
      }
      if (!progressed) return false;
    }
    this.lastPhase = world.phase;
    this.lastRefitActive = world.refitOffer.active;
    return world.phase !== 'RefitOffer';
  }

  private async setProfileV4(patch: Partial<ProfileSaveV4>, opts?: SetProfileOptions): Promise<void> {
    if (this.hydrating) await this.whenStorageReady();
    await this.flushPendingStorage().catch(() => undefined);
    const candidate: ProfileSaveV4 = {
      ...this.profile,
      ...patch,
      settings: { ...this.profile.settings, ...(patch.settings ?? {}) },
      updatedAtIso: patch.updatedAtIso ?? new Date().toISOString(),
    };
    const storage = this.storage;
    if (storage === null) {
      this.profile = candidate;
      this.campaignMode = candidate.lastCampaignMode;
      this.applySettingsToServices(candidate.settings);
      this.pushSnapshot();
      return;
    }
    await this.enqueueStorage('profile', async () => {
      await storage.saveProfile(candidate);
      this.profileLoadFailed = false;
      this.profile = this.mergeIncomingProfile((await storage.loadProfile()) ?? candidate);
      this.campaignMode = this.profile.lastCampaignMode;
      const cpSectorId = opts?.seedCheckpointSectorId;
      if (cpSectorId !== undefined) {
        const order = resolveCampaignOrder(CONTENT_REGISTRY, cpSectorId);
        const cpSectorIndex = Math.max(0, order.indexOf(cpSectorId));
        const cpRunId = `test_cp_${cpSectorId}`;
        const spec: LaunchRunSpecV4 = {
          seed: 0x1055,
          mode: 'solo',
          campaignMode: isClassicSectorId(cpSectorId) ? 'classic' : 'core',
          runKind: 'campaign',
          weapons: [this.profile.lastP1Weapon, null],
          startSectorId: cpSectorId,
          startSegmentIndex: 0,
          maxSectorIndex: Math.max(cpSectorIndex, order.length - 1),
          startWeaponLevel: 2,
          practicePhase: 1,
          practiceBossId: null,
          threatRank: 0,
          arcadePure: this.profile.arcadePureDefault,
          doctrineKits: [null, null],
          practiceSnapshot: [null, null],
          initialAutofire: [false, false],
        };
        const cpWorld = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);
        const checkpoint: RunCheckpointV4 = {
          schemaVersion: 4,
          ownerRunId: cpRunId,
          runId: cpRunId,
          savedAtIso: this.profile.updatedAtIso,
          simSchemaVersion: SIM_SCHEMA_VERSION,
          contentHash: CONTENT_HASH,
          paidThroughSector: cpSectorIndex,
          mode: 'solo',
          nextSectorId: cpSectorId,
          seed: spec.seed,
          launchSpec: spec,
          worldSnapshot: serializeWorldState(cpWorld),
          inputLog: [],
          draftCommands: [],
          reachedBossIds: [],
          clearedBossIds: [],
          maxSectorIndex: spec.maxSectorIndex,
        };
        const res = await storage.commitSectorCheckpoint({ checkpoint, profile: this.durableProfile });
        this.profile = this.mergeIncomingProfile(res.profile);
        if (res.ok) {
          // Seeding claims this tab's lease; release it so Resume can re-claim the run.
          storage.releaseRunLock(cpRunId);
          this.checkpoint = checkpoint;
        }
      }
    });
    this.applySettingsToServices(this.profile.settings);
    this.pushSnapshot();
  }

  private createDebugHost(): DebugHost {
    return {
      getHud: () => (this.world !== null ? this.buildHudSnapshot(this.world.tick, true) : this.hudStore.getSnapshot()),
      getWorld: () => this.world,
      startSortie: (opts) => this.startSortie(opts),
      selectWeapon: (pilot, weaponId) => this.selectWeapon(pilot, weaponId),
      submitDraftCommand: (pilot, action) => this.submitDraftCommand(pilot, action),
      startDirectCombat: (opts) => this.startDirectCombat(opts),
      setProfileV4: (patch, opts) => this.setProfileV4(patch, opts),
      getProfileV4: () => this.profile,
      getPersistedProfile: async () => {
        if (this.hydrating) await this.whenStorageReady();
        await this.drainStorageQueues();
        return this.storage !== null ? this.storage.loadProfile() : this.profile;
      },
      exportProfileJson: () => exportProfileJsonV4(this.profile),
      importProfileJson: (raw) => importProfileJsonV4(raw),
      runReplayJson: (json) => this.runReplayJson(json),
      exportReplayJson: () => this.exportReplayJson(),
      forceSettleSector1ForTest: (opts) => this.forceSettleSector1ForTest(opts),
      dispatchTestKey: (code, down) => {
        if (down) this.inputPoller.onKeyDown(code);
        else this.inputPoller.onKeyUp(code);
      },
      getLatencyStats: () => {
        const base = this.hudStore.getSnapshot().latency;
        const withNextRaf = {
          ...base,
          nextRafP95Ms: this.latencyProbeEnabled ? this.nextRafLatencyP95Ms : 0,
          nextRafP95Frames: this.latencyProbeEnabled ? this.nextRafLatencyP95Ms / (1000 / 60) : 0,
          nextRafSampleCount: this.latencyProbeEnabled ? this.nextRafLatencySamples.length : 0,
        };
        return withNextRaf;
      },
      getCoverageStats: () => this.renderer?.getLastCoverageStats() ?? EMPTY_COVERAGE,
      getRenderDiagnostics: () => this.renderDiagnostics(),
      setTerrainOnlyForCapture: (enabled) => this.renderer?.setTerrainOnlyForCapture(enabled),
      setLegacyLookupTracking: (enabled) => this.renderer?.setLegacyLookupTracking(enabled),
      getLegacyLookups: () => this.renderer?.getLegacyLookups() ?? {},
      resetLegacyLookups: () => this.renderer?.resetLegacyLookups(),
    };
  }

  /* ------------------------------------------------------------------ */
  /* HUD snapshot                                                        */
  /* ------------------------------------------------------------------ */

  private pilotHud(p: WorldState['players'][number], world: WorldState): PilotHudSnapshot {
    const stats = p.combatStats;
    const maxLevel = world.rules.maxWeaponLevel;
    const windDir: -1 | 0 | 1 = world.boss.windForceFx < 0 ? -1 : world.boss.windForceFx > 0 ? 1 : 0;
    return {
      pilot: p.pilot,
      active: p.active,
      status: p.status,
      weaponId: p.weaponId,
      weaponLevel: p.weaponLevel,
      maxWeaponLevel: maxLevel,
      pIconsInTier: p.pIconsInTier,
      pIconsForNextTier: pIconsRequiredForNextTier(p.weaponLevel, maxLevel),
      upgradeMask: p.upgradeMask,
      modules: [...p.modules],
      moduleMask: p.moduleMask,
      moduleRerollsRemaining: p.moduleRerollsRemaining,
      combatStats: { ...stats },
      lives: p.lives,
      bombs: p.bombs,
      maxBombs: stats.maxBombs,
      halfCharges: (stats.systemFlags & SYS_FLAG.SPLIT_CHARGES) !== 0,
      shieldCharges: p.shieldCharges,
      maxShieldCharges: stats.maxShieldCharges,
      capacitorPercent: computeGaugePercent(p.capacitorGauge),
      bombFragmentPercent: computeBombFragmentPercent(p.bombFragmentGauge, stats.maxBombs),
      capacitorLockoutTicks: p.capacitorLockoutTicks,
      chargeMintCooldownTicks: p.chargeMintCooldownTicks,
      minChargeRechargeTicks: stats.minRechargeTicks,
      activeCooldownTicks: fittedActiveCooldownTicks(stats.systemFlags, p),
      stasisPercent:
        (stats.systemFlags & SYS_FLAG.STASIS_FIELD) !== 0
          ? Math.min(100, Math.floor((p.stasisGauge * 100) / SYSTEM_MODULE_PARAMS.stasisGaugeMax))
          : 0,
      stasisActive: p.stasisActive,
      autofireEnabled: p.autofireEnabled,
      focusHeld:
        !this.paused && !this.preparingSector && world.phase === 'Playing' && (p.prevInputMask & INPUT_BIT.FOCUS) !== 0,
      chilled: p.chillTicks > 0,
      chillTicks: p.chillTicks,
      windDir,
      beaconRemainingTicks: p.beacon.remainingTicks,
      beaconTouched: p.beacon.touchedByPartner,
      trophyGuardUses: p.trophyGuardUses,
      focusCoastTicks: p.focusCoastTicks,
      iFrames: p.iFrames,
      breakawayTicks: (stats.systemFlags & SYS_FLAG.BREAKAWAY_MOUNTS) !== 0 && p.lastShatterTick >= 0
        ? Math.max(0, SYSTEM_MODULE_PARAMS.breakawayDurationTicks - (world.tick - p.lastShatterTick))
        : 0,
      kineticTempo: p.weaponId === 'wpn_chakram' ? (p.overhaulRegs[2] ?? 0) : 0,
      stats: {
        grazes: p.stats.grazes,
        kills: p.stats.kills,
        shatters: p.stats.shatters,
        deaths: p.stats.deaths,
        bombsUsed: p.stats.bombsUsed,
        deathbombs: p.stats.deathbombs,
      },
    };
  }

  private bossHud(world: WorldState | null): BossHudSnapshot {
    if (world === null) return this.idleBoss;
    if (!world.boss.active && world.boss.bossId === null) {
      return this.bossWarningTicks === 0 ? this.idleBoss : { ...this.idleBoss, warningBannerTicks: this.bossWarningTicks };
    }
    const boss = world.boss;
    const bossDef = boss.bossId === null ? null : CONTENT_REGISTRY.bosses[boss.bossId];
    const activeSlotsByPart = this.bossSlotsScratch;
    activeSlotsByPart.clear();
    const enemies = world.pools.enemies;
    const bossLimit = Math.min(BOSS_RESERVED_SLOTS, enemies.length);
    for (let i = 0; i < bossLimit; i++) {
      const slot = enemies[i]!;
      if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
      activeSlotsByPart.set(slot.bossPartId, slot);
    }
    const spec = boss.active ? getBossVisualSpec(boss.bossId) : null;
    const hullPresence = spec === null ? 0 : resolveBossHullPresence(boss, spec, activeSlotsByPart);
    const presence = hullPresence === 1 || hullPresence === 2 || hullPresence === 3 ? hullPresence : 0;

    const parts: BossPartHudEntry[] = [];
    const aliveNonCoreByGroup = this.bossArmorGroupScratch;
    aliveNonCoreByGroup.clear();
    const hardpointsAlive: boolean[] = [];
    let aliveHardpoints = 0;

    if (bossDef !== null && bossDef !== undefined && boss.active) {
      // Multi-form bosses: the strip carries only the active form's parts (later forms' dormant parts never leak in).
      const activeFormPartIds = bossDef.forms?.[boss.formIndex]?.partIds;
      for (const part of bossDef.parts) {
        if (activeFormPartIds !== undefined && !activeFormPartIds.includes(part.id)) continue;
        const live = activeSlotsByPart.get(part.id);
        const dormant = live === undefined && (part.activeFromPhase ?? 0) > boss.phaseIndex;
        const escaped = boss.escaped && part.id === 'boss_s3_rail_fortress_turret_rl';
        const state: BossPartHudEntry['state'] = live ? 'alive' : escaped ? 'escaped' : dormant ? 'dormant' : 'destroyed';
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
      cores.push({ id: entry.id, hpPct: entry.hpPct, armorActive: entry.state === 'alive' && aliveNonCoreByGroup.has(entry.armorGroup) });
    }

    return {
      active: boss.active,
      bossId: boss.bossId,
      presence,
      presenceLabel: presence !== 3 ? null : spec?.layer === 'air' ? 'UNDERPASS' : 'SUBMERGED',
      coreHpSub: boss.coreHpSub,
      coreMaxHpSub: boss.coreMaxHpSub,
      aliveHardpoints,
      totalHardpoints: boss.totalHardpoints,
      hardpointsAlive,
      parts,
      cores,
      armorActive: cores.some((core) => core.armorActive),
      phaseIndex: boss.phaseIndex,
      formIndex: boss.formIndex,
      formCount: boss.formCount,
      elapsedTicks: boss.elapsedTicks,
      timeoutTicks: bossDef?.timeoutTicks ?? SECTOR1_BOSS_TIMEOUT_TICKS,
      warningBannerTicks: this.bossWarningTicks,
    };
  }

  private checkpointHud(pure = false): RunCheckpointHud | null {
    const cp = this.checkpoint;
    if (cp === null) {
      if (!pure) {
        this.cachedCheckpointRef = null;
        this.cachedCheckpointHud = null;
      }
      return null;
    }
    if (cp === this.cachedCheckpointRef && this.cachedCheckpointHud !== null) {
      return this.cachedCheckpointHud;
    }
    const spec = cp.launchSpec;
    const hud: RunCheckpointHud = {
      runId: cp.ownerRunId || cp.runId,
      nextSectorId: cp.nextSectorId,
      sectorName: sectorDisplayName(cp.nextSectorId, CONTENT_REGISTRY),
      sectorIndex: cp.paidThroughSector,
      campaignMode: spec.campaignMode,
      mode: cp.mode,
      weapons: [spec.weapons[0], spec.weapons[1]],
      threatRank: spec.threatRank,
      arcadePure: spec.arcadePure,
      savedAtIso: cp.savedAtIso,
    };
    if (!pure) {
      this.cachedCheckpointRef = cp;
      this.cachedCheckpointHud = hud;
    }
    return hud;
  }

  private refitHud(world: WorldState | null, pure = false): HudSnapshot['refitOffer'] {
    if (!world) return this.idleRefit;
    const offer = world.refitOffer;
    if (offer.active) {
      if (!pure) this.closedRefit = null;
      return copyRefitOffer(offer);
    }
    // A closed bay only changes when a crate is deferred or a new bay has just closed.
    const cached = this.closedRefit;
    if (!cached || cached.deferredCrateCount !== offer.deferredCrateCount ||
        cached.sectorIndex !== offer.sectorIndex || cached.pickIndex !== offer.pickIndex) {
      const copy = copyRefitOffer(offer);
      if (!pure) this.closedRefit = copy;
      return copy;
    }
    return cached;
  }

  private hasActiveMiniBoss(world: WorldState): boolean {
    const enemies = world.pools.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (e.active && e.isMiniBoss && e.hpSub > 0) return true;
    }
    return false;
  }

  private resolveThrottledHudTick(world: WorldState | null): number {
    if (world === null) return 0;
    for (let i = 0; i < 2; i++) {
      const p = world.players[i]!;
      if (p.weaponLevel !== this.lastHudPilotLevels[i]) {
        this.lastHudPilotLevels[i] = p.weaponLevel;
        // Cover LEVEL_UP_FLASH_TICKS (150) and LEVEL_PUNCH_TICKS (24) in CombatFrame.
        this.hudTickWindowEnd = Math.max(this.hudTickWindowEnd, world.tick + 160);
      }
      if (p.pIconsInTier !== this.lastHudPilotPIcons[i]) {
        this.lastHudPilotPIcons[i] = p.pIconsInTier;
        // Cover PIP_FRESH_TICKS (20) in CombatFrame.
        this.hudTickWindowEnd = Math.max(this.hudTickWindowEnd, world.tick + 30);
      }
    }
    if (
      world.tick === 0 ||
      this.showF3Overlay ||
      world.phase !== 'Playing' ||
      world.tick <= this.hudTickWindowEnd
    ) {
      return world.tick;
    }
    const prev = this.hudStore?.getSnapshot();
    if (!prev || prev.screen !== 'combat' || prev.tick === 0 || world.tick < prev.tick) {
      return world.tick;
    }
    return prev.tick;
  }

  /** In a live run only that run's own checkpoint counts: Pause promises an abort clears it. */
  private hasOwnedCheckpoint(world: WorldState | null): boolean {
    const cp = this.checkpoint;
    if (cp === null || world === null || world.rules.runKind === 'boss_practice') return cp !== null;
    return !this.tabLockConflict && (cp.ownerRunId || cp.runId) === this.runId;
  }

  /** Builds a HUD snapshot; when `pure` is true, avoids mutating any throttle or cache fields. */
  private buildHudSnapshot(tick: number, pure: boolean): HudSnapshot {
    const world = this.world;
    const latencyProbe: LatencyProbeSnapshot = !this.latencyProbeEnabled && !this.latencyMarkerEnabled ? this.idleLatency : {
      enabled: this.latencyProbeEnabled,
      markerEnabled: this.latencyMarkerEnabled,
      lastInputToStepMs: this.latencyProbeEnabled ? this.lastInputToStepMs : 0,
      p95Frames: this.latencyProbeEnabled ? this.latencyP95Ms / (1000 / 60) : 0,
      sampleCount: this.latencyProbeEnabled ? this.latencySamples.length : 0,
      markerFlash: this.latencyMarkerEnabled && (this.pendingInputFrame || this.markerFlashTicks > 0),
    };
    const profile = this.profile;
    const sectorId: CampaignSectorId = world?.timeline.sectorId ?? (campaignOrderFor(this.campaignMode)[0] ?? 'sec_1_emerald_foothills');
    const sectorDef = resolveSectorDef(CONTENT_REGISTRY, sectorId);
    const phase = world?.phase ?? 'Playing';
    const p2Fallback = profile.lastP2Weapon ?? profile.lastP1Weapon;
    let pilots: HudSnapshot['pilots'];
    if (world === null) {
      if (this.idlePilots && this.idlePilots[0].weaponId === profile.lastP1Weapon && this.idlePilots[1].weaponId === p2Fallback) {
        pilots = this.idlePilots;
      } else {
        const nextIdle: HudSnapshot['pilots'] = [createEmptyPilotHud(0, profile.lastP1Weapon), createEmptyPilotHud(1, p2Fallback)];
        if (!pure) this.idlePilots = nextIdle;
        pilots = nextIdle;
      }
    } else {
      pilots = [this.pilotHud(world.players[0], world), this.pilotHud(world.players[1], world)];
    }
    return {
      screen: this.screen,
      storageReady: this.storageReady,
      hasSteppedCombat: world !== null && world.tick > this.entryTick,
      phase,
      worldPhase: phase,
      paused: this.paused,
      webglContextLost: this.webglContextLost,
      preparingSector: this.screen === 'combat' && this.preparingSector && this.sectorLoadError === null,
      mode: world?.mode ?? (profile.coopModeEnabled ? 'coop' : 'solo'),
      campaignMode: world?.rules.campaignMode ?? this.campaignMode,
      runKind: world?.rules.runKind ?? 'campaign',
      arcadePure: world?.rules.arcadePure ?? profile.arcadePureDefault,
      threatRank: world?.rules.threatRank ?? 0,
      sortieSelection: this.activeSortieSelection,
      sectorId,
      sectorIndex: world?.timeline.sectorIndex ?? 0,
      sectorName: sectorDisplayName(sectorId, CONTENT_REGISTRY),
      sectorActIndex: sectorDef.actIndex,
      tick,
      score: world?.economy.score ?? 0,
      medalChainBps: world?.economy.medalChainBps ?? 0,
      medalChainMaxBps: world === null ? MEDAL_CHAIN_MAX_BPS : medalChainMaxBps(world),
      sortieMultiplierBps:
        world === null
          ? 10_000
          : computeSortieMultiplierBps(
              world.economy.medalChainBps,
              world.economy.grazeMomentumBps,
              world.economy.shatterDebtBps,
              Math.max(world.rules.sortieMultCapBps, getThreatRankDef(world.rules.threatRank).sortieMultCapBps) +
                medalChainMaxBps(world) -
                MEDAL_CHAIN_MAX_BPS,
            ),
      rawMedals: world?.economy.rawMedalsCollected ?? 0,
      extendsAwarded: world?.economy.extendsAwarded ?? 0,
      pilots,
      boss: this.bossHud(world),
      eliteActive: this.screen === 'combat' && world !== null && this.hasActiveMiniBoss(world),
      refitOffer: this.refitHud(world, pure),
      banner: this.activeBanner !== null ? { ...this.activeBanner } : null,
      debrief: this.debrief,
      profileV4: profile,
      settings: profile.settings,
      hasCheckpoint: this.hasOwnedCheckpoint(world),
      runCheckpoint: this.checkpointHud(pure),
      upgradeNotice: this.upgradeNotice,
      tabLockConflict: this.tabLockConflict,
      storageWarning: this.storageWarning,
      audioUnlocked: this.audioUnlocked,
      online: this.online?.view ?? null,
      coopInputStatus: this.online ? ONLINE_COOP_INPUT_STATUS : this.coopInputStatus,
      coopInputsSwapped: this.coopSwapped,
      showF3Overlay: this.showF3Overlay,
      vfxCoveragePx: this.vfxCoveragePx,
      vfxCoveragePct: this.vfxCoveragePct,
      fps: this.fps,
      latency: latencyProbe,
      alertBanner: this.computeAlertBanner(),
      sectorLoadError: this.sectorLoadError,
    };
  }

  private pushSnapshot(): void {
    this.hudStore.setSnapshot(this.buildHudSnapshot(this.resolveThrottledHudTick(this.world), false));
  }
}
