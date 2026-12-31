import type {
  BossCoreHudEntry,
  BossHudSnapshot,
  BossPartHudEntry,
  CampaignMode,
  CoopInputBannerState,
  DebriefSummarySnapshot,
  HudBannerKind,
  HudBannerSnapshot,
  HudSnapshot,
  LatencyProbeSnapshot,
  PilotBuildSummary,
  PilotHudSnapshot,
  RunCheckpointHud,
} from '@app/hudStore';
import {
  computeBombFragmentPercent,
  computeGaugePercent,
  computeSortieMultiplierBps,
  copyRefitOffer,
  createEmptyPilotHud,
  createEmptyRefitOfferHud,
  fittedActiveCooldownTicks,
} from '@app/hudStore';
import {
  bossBannerSubtitle,
  bossPhaseBannerHeadline,
  miniBossBannerSubtitle,
  sectorBannerMeta,
} from '@content/bannerCopy';
import { CONTENT_REGISTRY } from '@content/registry';
import { getThreatRankDef } from '@content/threatRanks';
import { STRINGS_EN } from '@content/strings.en';
import {
  isClassicSectorId,
  resolveSectorDef,
  type BossPartId,
  type CampaignSectorId,
  type SectorId,
  type ContentRegistry,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import { getAllThreatClearBadges } from '@content/profileAccess';
import type { ProfileSaveV4 } from '@content/saveTypes';
import { upgradeForBit } from '@content/weaponUpgrades';
import type { WeaponUpgradeId } from '@content/weaponUpgrades';
import {
  BOSS_RESERVED_SLOTS,
  MEDAL_CHAIN_MAX_BPS,
  SECTOR1_BOSS_TIMEOUT_TICKS,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  pIconsRequiredForNextTier,
} from '@sim/constants';
import type { EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { INPUT_BIT } from '@sim/state/world';
import { medalChainMaxBps } from '@sim/systems/economy';
import type { RunCheckpointV4, RunSettlementV4 } from '@platform/storageV4';
import { getEvents, type SimEvent } from '@sim/state/events';
import { locateArmorBreak, resolveBossHullPresence } from '@render/simGeometry';
import { campaignOrderFor } from './launchSpec';
import { computePeakWeaponLevel, type RunSession } from './runSession';

const SECTOR_START_BANNER_TICKS = 135;
const MINIBOSS_CAUTION_BANNER_TICKS = 90;
const BOSS_WARNING_BANNER_TICKS = 120;
const BOSS_PHASE_BANNER_TICKS = 48;
const SECTOR_CLEAR_BANNER_TICKS = 164;

/** Keep the event ring untouched and allocate a separate view only for a spatial armor break. */
export function projectedEvents(world: WorldState): readonly SimEvent[] {
  const events = getEvents(world.events);
  if (!events.some(e => e.type === 'boss_armor_broken')) return events;
  const def = world.boss.bossId === null ? null : CONTENT_REGISTRY.bosses[world.boss.bossId];
  return events.map(e => e.type === 'boss_armor_broken' ? locateArmorBreak(e, world, def) : e);
}

function banner(
  kind: HudBannerKind, headline: string, ticks: number, audioCaption: string | undefined, subtitle: string,
): HudBannerSnapshot {
  const totalTicks = Math.max(1, Math.trunc(ticks));
  return {
    kind, headline, totalTicks, ticksRemaining: totalTicks,
    ...(subtitle ? { subtitle } : {}),
    ...(audioCaption ? { audioCaption } : {}),
  };
}

/** Null means this event leaves the current banner and its clock alone. */
export function projectBanner(
  world: WorldState, ev: SimEvent, current: HudBannerSnapshot | null, classic: boolean,
): HudBannerSnapshot | null {
  const { boss, timeline } = world;
  const klaxon = classic ? undefined : '[KLAXON]';
  switch (ev.type) {
    case 'sector_start': {
      if (world.rules.runKind === 'boss_practice') return null;
      const meta = sectorBannerMeta(ev.kind || timeline.sectorId);
      return banner('sector_start', meta.title, SECTOR_START_BANNER_TICKS, '[CHIME]', meta.kicker);
    }
    case 'miniboss_warning': {
      const subtitle = miniBossBannerSubtitle(ev.kind, timeline.sectorId as SectorId);
      if (current?.kind === 'miniboss_caution' && current.subtitle === subtitle) return null;
      return banner('miniboss_caution', 'CAUTION // ELITE UNIT', MINIBOSS_CAUTION_BANNER_TICKS, '[CHIME]', subtitle);
    }
    case 'boss_warning':
      return banner('boss_warning', 'WARNING!', BOSS_WARNING_BANNER_TICKS, klaxon, bossBannerSubtitle(boss.bossId));
    case 'boss_spawned': {
      if (boss.entryRemainingTicks <= 0) return null;
      const subtitle = bossBannerSubtitle(boss.bossId);
      if (current?.kind === 'boss_warning') return { ...current, subtitle };
      return banner('boss_warning', 'WARNING!', boss.entryRemainingTicks, klaxon, subtitle);
    }
    case 'boss_phase_shift':
    case 'boss_enrage': {
      const enrage = ev.type === 'boss_enrage';
      const phase = !enrage && ev.value > 0 ? ev.value : boss.phaseIndex;
      const variant = enrage ? (ev.value > 0 ? ev.value : Math.max(1, boss.enrageVariant)) : boss.enrageVariant;
      const headline = bossPhaseBannerHeadline(boss.bossId, phase, variant, ev.kind);
      return banner('boss_phase', headline, BOSS_PHASE_BANNER_TICKS, klaxon, enrage ? 'BOSS ENRAGE' : 'PHASE SHIFT');
    }
    case 'boss_defeated':
    case 'sector_cleared': {
      const defeated = ev.type === 'boss_defeated';
      if (defeated && (ev.kind === 'timeout' || boss.timedOut)) return null;
      if (!defeated && current?.kind === 'sector_clear') return null;
      const noBoss = !defeated && resolveSectorDef(CONTENT_REGISTRY, timeline.sectorId).bossId === null;
      if (!noBoss && boss.timedOut) {
        return banner('sector_clear', 'TIME UP // TARGET ESCAPED', SECTOR_CLEAR_BANNER_TICKS,
          classic ? undefined : '[RETREAT]', 'TARGET ESCAPED');
      }
      const dismantled = !noBoss && (boss.fullDismantled || (defeated && ev.kind === 'full_dismantle'));
      const subtitle = dismantled
        ? (timeline.sectorNoHitValid ? 'FULL DISMANTLE! + NO-HIT BONUS' : 'FULL DISMANTLE!')
        : timeline.sectorNoHitValid ? 'NO-HIT BONUS' : noBoss ? 'SECTOR CLEAR' : 'TARGET DESTROYED';
      return banner('sector_clear', sectorBannerMeta(timeline.sectorId).clearTitle, SECTOR_CLEAR_BANNER_TICKS, '[FANFARE]', subtitle);
    }
    default:
      return null;
  }
}

const ONLINE_COOP_INPUT_STATUS: CoopInputBannerState = Object.freeze({
  valid: true,
  reason: 'ok',
  p1Source: 'keyboard',
  p2Source: null,
});
/** HUD display name for a Core or Classic sector id against the registry that owns it. */
function sectorDisplayName(sectorId: CampaignSectorId, registry: ContentRegistry): string {
  if (isClassicSectorId(sectorId)) return sectorBannerMeta(sectorId).title;
  return STRINGS_EN.sectors[sectorId]?.name ?? resolveSectorDef(registry, sectorId).displayName ?? sectorId;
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

function overhaulIdsOf(weaponId: WeaponId, mask: number): WeaponUpgradeId[] {
  const out: WeaponUpgradeId[] = [];
  for (let bit = 0; bit < 9; bit++) {
    if ((mask & (1 << bit)) === 0) continue;
    const def = upgradeForBit(weaponId, bit);
    if (def !== null) out.push(def.id);
  }
  return out;
}

function pilotBuild(p: WorldState['players'][number]): PilotBuildSummary {
  return {
    pilot: p.pilot,
    weaponId: p.weaponId,
    weaponLevel: p.weaponLevel,
    upgradeMask: p.upgradeMask,
    overhauls: overhaulIdsOf(p.weaponId, p.upgradeMask),
    modules: [...p.modules],
  };
}

export function debriefRecords(profile: ProfileSaveV4, settlement: RunSettlementV4, badgesBefore: number, rewardsBanked: boolean) {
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

/** Capture run statistics before the asynchronous settlement or its fallback can publish a debrief. */
export function buildDebrief(
  run: RunSession,
  world: WorldState,
  settlement: RunSettlementV4,
  weapons: readonly [WeaponId, WeaponId | null],
  finalStateHash: number,
  profileBefore: ProfileSaveV4,
) {
  const { outcome, campaignTicks, rewardsEnabled } = settlement;
  const rules = world.rules;
  const activePilots = world.players.filter(p => p.active);
  const builds = activePilots.map(pilotBuild);
  const peakWeaponLevel = Math.max(run.peakWeaponLevel, computePeakWeaponLevel(world)) as WeaponLevel;
  const maxMedalChainBps = Math.max(run.maxMedalChainBps, world.economy.medalChainBps);
  const badgesBefore = getAllThreatClearBadges(profileBefore).totalCleared;
  const sectorClearTicks = [...run.sectorClears];
  return (profile: ProfileSaveV4, rewardsBanked = rewardsEnabled): DebriefSummarySnapshot => {
    return {
      outcome,
      mode: world.mode,
      campaignMode: rules.campaignMode,
      runKind: rules.runKind,
      arcadePure: rules.arcadePure,
      threatRank: rules.threatRank,
      sortieSelection: run.activeSortieSelection,
      tick: world.tick,
      score: world.economy.score,
      finalStateHash,
      bossDefeated: world.boss.defeated,
      bossTimedOut: world.boss.timedOut,
      bossFullDismantled: world.boss.fullDismantled,
      sectorNoHit: outcome === 'victory' && world.timeline.sectorNoHitValid && !world.boss.timedOut,
      trueClear: world.economy.trueClear,
      hasReplay: run.lastReplay !== null && !run.replayTruncated,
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
      ...debriefRecords(profile, settlement, badgesBefore, rewardsBanked),
      rewardsBanked,
    };
  };
}

interface HudInputs {
  run: RunSession;
  screen: HudSnapshot['screen'];
  campaignMode: CampaignMode;
  saves: Required<Pick<HudSnapshot, 'storageReady' | 'upgradeNotice' | 'tabLockConflict' | 'storageWarning'>> & {
    profile: ProfileSaveV4;
    checkpoint: RunCheckpointV4 | null;
  };
  display: Required<Pick<HudSnapshot, 'preparingSector' | 'sectorLoadError' | 'webglContextLost' | 'showF3Overlay' |
    'vfxCoveragePx' | 'vfxCoveragePct' | 'fps'>> & {
    sectorLoadErrorBanner: string | null;
    latencyProbeEnabled: boolean;
    latencyMarkerEnabled: boolean;
    lastInputToStepMs: number;
    latencyP95Ms: number;
    latencySamples: readonly number[];
    markerFlashTicks: number;
  };
  audioUnlocked: boolean;
  online: Required<HudSnapshot>['online'];
  coopInputStatus: CoopInputBannerState;
  coopSwapped: boolean;
}

/** Caches belong to one controller. HudStore.setSnapshot shares equal boss views and part lists. */
export class HudProjection {
  private readonly idleBoss = emptyBossHud();
  private readonly bossSlotsScratch = new Map<BossPartId, Readonly<EnemySlot>>();
  private readonly bossArmorGroupScratch = new Set<number>();
  private readonly idleRefit = createEmptyRefitOfferHud();
  private closedRefit: HudSnapshot['refitOffer'] | null = null;
  private idlePilots: HudSnapshot['pilots'] | null = null;
  private cachedCheckpointRef: RunCheckpointV4 | null = null;
  private cachedCheckpointHud: RunCheckpointHud | null = null;
  private hudTickWindowEnd = 0;
  private lastHudPilotLevels: [number, number] = [1, 1];
  private lastHudPilotPIcons: [number, number] = [0, 0];
  private readonly idleLatency: LatencyProbeSnapshot = {
    enabled: false, markerEnabled: false, lastInputToStepMs: 0, p95Frames: 0, sampleCount: 0, markerFlash: false,
  };

  enterCombat(world: WorldState): void {
    this.closedRefit = null;
    this.hudTickWindowEnd = 0;
    this.lastHudPilotLevels = [world.players[0].weaponLevel, world.players[1].weaponLevel];
    this.lastHudPilotPIcons = [world.players[0].pIconsInTier, world.players[1].pIconsInTier];
  }

  endCombat(): void {
    this.hudTickWindowEnd = 0;
  }

  private computeAlertBanner({ run, saves, display }: HudInputs): string | null {
    if (display.sectorLoadErrorBanner !== null) return display.sectorLoadErrorBanner;
    if (saves.profile.settings.audioAlertBanners && run.combat.activeBanner !== null) {
      return run.combat.activeBanner.audioCaption !== undefined && run.combat.activeBanner.audioCaption.length > 0
        ? `${run.combat.activeBanner.audioCaption} ${run.combat.activeBanner.headline}`
        : run.combat.activeBanner.headline;
    }
    return null;
  }

  private pilotHud(p: WorldState['players'][number], world: WorldState, blocked: boolean): PilotHudSnapshot {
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
        !blocked && world.phase === 'Playing' && (p.prevInputMask & INPUT_BIT.FOCUS) !== 0,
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

  bossHud(world: WorldState | null, warningTicks = 0): BossHudSnapshot {
    if (world === null) return this.idleBoss;
    if (!world.boss.active && world.boss.bossId === null) {
      return warningTicks === 0 ? this.idleBoss : { ...this.idleBoss, warningBannerTicks: warningTicks };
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
    const bossCores = (bossDef?.parts ?? []).filter((p) => p.role === 'core').map((p) => ({ corePartId: p.id }));
    const hullPresence = boss.active ? resolveBossHullPresence(boss, { cores: bossCores }, activeSlotsByPart) : 0;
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
      presenceLabel: presence !== 3 ? null : bossDef?.layer === 'air' ? 'UNDERPASS' : 'SUBMERGED',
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
      warningBannerTicks: warningTicks,
    };
  }

  private checkpointHud(cp: RunCheckpointV4 | null, pure: boolean): RunCheckpointHud | null {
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

  resolveThrottledHudTick(world: WorldState | null, showF3Overlay: boolean, prev: HudSnapshot): number {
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
      showF3Overlay ||
      world.phase !== 'Playing' ||
      world.tick <= this.hudTickWindowEnd
    ) {
      return world.tick;
    }
    if (prev.screen !== 'combat' || prev.tick === 0 || world.tick < prev.tick) {
      return world.tick;
    }
    return prev.tick;
  }

  /** In a live run only that run's own checkpoint counts: Pause promises an abort clears it. */
  private hasOwnedCheckpoint({ run, saves }: HudInputs): boolean {
    const cp = saves.checkpoint;
    if (cp === null || run.world === null || run.world.rules.runKind === 'boss_practice') return cp !== null;
    return !saves.tabLockConflict && (cp.ownerRunId || cp.runId) === run.runId;
  }

  /** Builds a HUD snapshot; when `pure` is true, avoids mutating any throttle or cache fields. */
  buildHudSnapshot(input: HudInputs, tick: number, pure: boolean): HudSnapshot {
    const { run, display, saves } = input;
    const world = run.world;
    const latencyProbe: LatencyProbeSnapshot = !display.latencyProbeEnabled && !display.latencyMarkerEnabled ? this.idleLatency : {
      enabled: display.latencyProbeEnabled,
      markerEnabled: display.latencyMarkerEnabled,
      lastInputToStepMs: display.latencyProbeEnabled ? display.lastInputToStepMs : 0,
      p95Frames: display.latencyProbeEnabled ? display.latencyP95Ms / (1000 / 60) : 0,
      sampleCount: display.latencyProbeEnabled ? display.latencySamples.length : 0,
      markerFlash: display.latencyMarkerEnabled && (run.pendingInputFrame || display.markerFlashTicks > 0),
    };
    const profile = saves.profile;
    const sectorId: CampaignSectorId = world?.timeline.sectorId ?? (campaignOrderFor(input.campaignMode)[0] ?? 'sec_1_emerald_foothills');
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
      const blocked = run.paused || display.preparingSector;
      pilots = [this.pilotHud(world.players[0], world, blocked), this.pilotHud(world.players[1], world, blocked)];
    }
    return {
      screen: input.screen,
      storageReady: saves.storageReady,
      hasSteppedCombat: world !== null && world.tick > run.entryTick,
      phase,
      worldPhase: phase,
      paused: run.paused,
      webglContextLost: display.webglContextLost,
      preparingSector: input.screen === 'combat' && display.preparingSector && display.sectorLoadError === null,
      mode: world?.mode ?? (profile.coopModeEnabled ? 'coop' : 'solo'),
      campaignMode: world?.rules.campaignMode ?? input.campaignMode,
      runKind: world?.rules.runKind ?? 'campaign',
      arcadePure: world?.rules.arcadePure ?? profile.arcadePureDefault,
      threatRank: world?.rules.threatRank ?? 0,
      sortieSelection: run.activeSortieSelection,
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
      boss: this.bossHud(world, run.combat.bossWarningTicks),
      eliteActive: input.screen === 'combat' && world !== null && this.hasActiveMiniBoss(world),
      refitOffer: this.refitHud(world, pure),
      banner: run.combat.activeBanner !== null ? { ...run.combat.activeBanner } : null,
      debrief: run.debrief,
      profileV4: profile,
      settings: profile.settings,
      hasCheckpoint: this.hasOwnedCheckpoint(input),
      runCheckpoint: this.checkpointHud(saves.checkpoint, pure),
      upgradeNotice: saves.upgradeNotice,
      tabLockConflict: saves.tabLockConflict,
      storageWarning: saves.storageWarning,
      audioUnlocked: input.audioUnlocked,
      online: input.online,
      coopInputStatus: input.online ? ONLINE_COOP_INPUT_STATUS : input.coopInputStatus,
      coopInputsSwapped: input.coopSwapped,
      showF3Overlay: display.showF3Overlay,
      vfxCoveragePx: display.vfxCoveragePx,
      vfxCoveragePct: display.vfxCoveragePct,
      fps: display.fps,
      latency: latencyProbe,
      alertBanner: this.computeAlertBanner(input),
      sectorLoadError: display.sectorLoadError,
    };
  }
}
