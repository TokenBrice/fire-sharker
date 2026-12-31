import type { DebriefSummarySnapshot, HudBannerSnapshot, HudSnapshot, SortieSelection } from '@app/hudStore';
import { DEFAULT_SORTIE_SELECTION } from '@app/hudStore';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { CampaignSectorId, WeaponId, WeaponLevel } from '@content/types';
import type { DraftCommand, PracticeBuildSnapshot } from '@content/v07SimTypes';
import type { WorldState } from '@sim/state/world';
import type { ReplayFileV4 } from '@sim/replay';
import { ReplayRecorder, replayHeaderFromLaunchSpec } from '@sim/replay';
import {
  practiceBuildSnapshotOf,
  type RunCheckpointV4,
  type RunSettlementV4,
  type SectorClearV4,
} from '@platform/storageV4';
import { freshRunId, sortieSelectionFromSpec, type SortieLaunch } from './launchSpec';

// Only transient combat cues and holds are retired while a debrief still shows the final world.
export function createCombatState() {
  return {
    manualOrBlurHold: false,
    onlineContextHold: false,
    onlineSectorLoadHold: false,
    coreMusicPending: false,
    lastBossPhaseIndex: -1,
    lastBossEnrageVariant: 0,
    pendingTrophyUnlockAudio: false,
    prefetchedNextForSector: null as CampaignSectorId | null,
    activeBanner: null as HudBannerSnapshot | null,
    bossWarningTicks: 0,
  };
}

export interface RunSession {
  combat: ReturnType<typeof createCombatState>;
  readonly world: WorldState | null;
  readonly runId: string;
  readonly lastLaunch: SortieLaunch | null;
  readonly activeSortieSelection: SortieSelection;
  localOnlinePilot: 0 | 1 | null;
  paused: boolean;
  settling: boolean;
  debrief: DebriefSummarySnapshot | null;
  recorder: ReplayRecorder | null;
  lastReplay: ReplayFileV4 | null;
  replayTruncated: boolean;
  draftCommands: DraftCommand[];
  currentMaxSectorIndex: number;
  lastSectorIndex: number;
  activeStingerTrack: 'bgm_victory' | 'bgm_gameover' | 'bgm_classic_victory' | 'bgm_classic_gameover' | null;
  pendingInputFrame: boolean;
  lastPhase: HudSnapshot['phase'];
  lastBossActive: boolean;
  lastRefitActive: boolean;
  maxMedalChainBps: number;
  peakWeaponLevel: WeaponLevel;
  pilotPeakWeaponLevels: [WeaponLevel, WeaponLevel];
  /** Tick this session entered combat at; a resumed run enters above zero. */
  readonly entryTick: number;
  sectorStartTick: number;
  sectorClears: SectorClearV4[];
}

interface CombatStart {
  launch: SortieLaunch;
  world: WorldState;
  localPilot: 0 | 1 | null;
  checkpoint: RunCheckpointV4 | undefined;
}

// The title retains Retry, the Flight Deck selection and the id for a late abort settlement.
// It never retains a world, recorder or per-pilot progress.
export function createRunSession(input?: CombatStart | { previous: RunSession }): RunSession {
  const start = input && 'launch' in input ? input : undefined;
  const previous = input && 'previous' in input ? input.previous : undefined;
  const world = start?.world ?? null;
  const spec = start?.launch.spec;
  const cp = start?.checkpoint;
  const baseLevel = spec?.startWeaponLevel ?? 1;
  const combat = createCombatState();
  if (cp && world?.boss.active) {
    combat.lastBossPhaseIndex = world.boss.phaseIndex;
    combat.lastBossEnrageVariant = world.boss.enrageVariant;
  }
  const pilotPeakWeaponLevels: [WeaponLevel, WeaponLevel] = [baseLevel, baseLevel];
  if (world) {
    for (const p of world.players) {
      if (cp || (p.active && p.weaponLevel > baseLevel)) pilotPeakWeaponLevels[p.pilot] = p.weaponLevel;
    }
  }
  return {
    combat,
    world,
    runId: cp ? cp.ownerRunId || cp.runId : spec ? freshRunId(spec.seed) : previous?.runId ?? '',
    lastLaunch: start?.launch ?? previous?.lastLaunch ?? null,
    activeSortieSelection: spec ? sortieSelectionFromSpec(spec) : previous?.activeSortieSelection ?? DEFAULT_SORTIE_SELECTION,
    localOnlinePilot: start?.localPilot ?? null,
    paused: false,
    settling: false,
    debrief: null,
    recorder: spec ? new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH)) : null,
    lastReplay: null,
    replayTruncated: cp !== undefined, // Restored inputs cannot replay from tick zero.
    draftCommands: cp?.draftCommands.map(c => ({ ...c })) ?? [],
    currentMaxSectorIndex: cp?.maxSectorIndex ?? spec?.maxSectorIndex ?? CONTENT_REGISTRY.sectorOrder.length - 1,
    lastSectorIndex: world?.timeline.sectorIndex ?? 0,
    activeStingerTrack: null,
    pendingInputFrame: false,
    lastPhase: world?.phase ?? 'Playing',
    lastBossActive: world?.boss.active ?? false,
    lastRefitActive: world?.refitOffer.active ?? false,
    maxMedalChainBps: cp && world ? Math.max(cp.maxMedalChainBps ?? 0, world.economy.medalChainBps) : 0,
    peakWeaponLevel: Math.max(cp ? 1 : baseLevel, world ? computePeakWeaponLevel(world) : 1) as WeaponLevel,
    pilotPeakWeaponLevels,
    entryTick: world?.tick ?? 0,
    sectorStartTick: world?.tick ?? 0,
    sectorClears: [...(cp?.sectorClears ?? [])],
  };
}

export function computePeakWeaponLevel(world: WorldState): WeaponLevel {
  let peak: WeaponLevel = 1;
  for (const p of world.players) {
    if (p.active && p.weaponLevel > peak) peak = p.weaponLevel;
  }
  return peak;
}

export function summarizeRun(run: RunSession, world: WorldState, outcome: RunSettlementV4['outcome']) {
  const rules = world.rules;
  const rewardsEnabled = rules.rewardsEnabled;
  const runId = run.runId;
  const spec = run.lastLaunch?.spec;
  const localPilot = run.localOnlinePilot;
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
    sectorClears: [...run.sectorClears],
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
    if (p.weaponLevel > run.pilotPeakWeaponLevels[p.pilot]) {
      run.pilotPeakWeaponLevels[p.pilot] = p.weaponLevel;
    }
  }
  const snapshotOfPilot = (p: WorldState['players'][number]): PracticeBuildSnapshot =>
    practiceBuildSnapshotOf({
      weaponId: p.weaponId,
      weaponLevel: Math.max(p.weaponLevel, run.pilotPeakWeaponLevels[p.pilot]) as WeaponLevel,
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
  return { settlement, snapshots, weapons };
}
