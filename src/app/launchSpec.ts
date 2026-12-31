import type { CampaignMode, SortieSelection, StartSortieOptions } from '@app/hudStore';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { CLASSIC_PAR_BUILD_BY_STAGE, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { PAR_BUILD_BY_SECTOR } from '@content/draftSchedule';
import {
  isClassicSectorId,
  resolveSectorDef,
  type CampaignSectorId,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import type { DoctrineKitId } from '@content/doctrineKits';
import { DOCTRINE_KITS } from '@content/doctrineKits';
import {
  BOSS_TO_CAMPAIGN_SECTOR,
  DROP_IN_ACTS,
  getMaxSelectableThreatRank,
  getPracticeSnapshotForPlane,
  getUnlockedBossPracticeIds,
  isDropInActUnlocked,
} from '@content/profileAccess';
import type { ProfileSaveV4 } from '@content/saveTypes';
import type { DraftCommand, LaunchRunSpecV4, PracticeBuildSnapshot, V07RunKind } from '@content/v07SimTypes';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { MAX_WEAPON_LEVEL, SIM_SCHEMA_VERSION } from '@sim/constants';
import type { WorldState } from '@sim/state/world';
import { campaignSectorIndexOf, serializeWorldState } from '@sim/state/world';
import type { RunCheckpointV4, SectorClearV4 } from '@platform/storageV4';

/** Frozen launch request kept for Retry (a fresh seed per retry). */
export interface SortieLaunch {
  readonly spec: LaunchRunSpecV4;
  /** `true` when launched through the debug bridge's direct-combat path (segment jump). */
  readonly direct?: boolean;
}

export function campaignOrderFor(mode: CampaignMode): readonly CampaignSectorId[] {
  return mode === 'classic'
    ? (CONTENT_REGISTRY.classicSectorOrder ?? CLASSIC_SECTOR_ORDER)
    : CONTENT_REGISTRY.sectorOrder;
}

function parWeaponLevelFor(sectorId: CampaignSectorId): WeaponLevel {
  const idx = campaignSectorIndexOf(CONTENT_REGISTRY, sectorId);
  const rows = isClassicSectorId(sectorId) ? CLASSIC_PAR_BUILD_BY_STAGE : PAR_BUILD_BY_SECTOR;
  return rows[idx]?.parWeaponLevel ?? 3;
}

export function clampWeaponLevel(level: number): WeaponLevel {
  return Math.max(1, Math.min(MAX_WEAPON_LEVEL, Math.trunc(level))) as WeaponLevel;
}

export function clampThreatRank(rank: number): 0 | 1 | 2 | 3 | 4 | 5 {
  return Math.max(0, Math.min(5, Math.trunc(rank))) as 0 | 1 | 2 | 3 | 4 | 5;
}

export function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === 'string' && (WEAPON_PLANE_ORDER as readonly string[]).includes(value);
}

export function sortieSelectionFromSpec(spec: LaunchRunSpecV4): SortieSelection {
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

let runIdSeq = 0;

/** The counter keeps two equal-seed launches in one millisecond apart, so each settles on its own. */
export function freshRunId(seed: number): string {
  return `run_${seed.toString(36)}_${Date.now().toString(36)}_${(++runIdSeq).toString(36)}`;
}

export function freshSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
}

/** Kit for `weaponId` (null when the kit belongs to another plane or is absent). */
function kitFor(kit: DoctrineKitId | null | undefined, weaponId: WeaponId | null): DoctrineKitId | null {
  if (kit === null || kit === undefined || weaponId === null) return null;
  return DOCTRINE_KITS[kit]?.weaponId === weaponId ? kit : null;
}

/**
 * Resolves Flight Deck options into a frozen `LaunchRunSpecV4`, enforcing the derived unlocks
 * (`profileAccess`). Returns `null` when the request is not allowed.
 */
export function buildLaunchSpec(
  profile: ProfileSaveV4,
  selectedCampaign: CampaignMode,
  urlStartWeaponLevel: WeaponLevel,
  opts: StartSortieOptions = {},
): LaunchRunSpecV4 | null {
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
      : [kitFor(opts.doctrineKits?.[0], p1Weapon), kitFor(opts.doctrineKits?.[1], p2Weapon)];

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
    (opts.startSectorId !== undefined && isClassicSectorId(opts.startSectorId) ? 'classic' : selectedCampaign);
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
    startWeaponLevel: clampWeaponLevel(opts.startWeaponLevel ?? urlStartWeaponLevel),
    practicePhase: 1,
    practiceBossId: null,
    threatRank: requestedRank,
    arcadePure,
    doctrineKits: [null, null],
    practiceSnapshot: [null, null],
    initialAutofire,
  };
}

interface CheckpointProgress {
  readonly sectorClears: readonly SectorClearV4[];
  readonly maxMedalChainBps: number;
  readonly draftCommands: readonly DraftCommand[];
  readonly currentMaxSectorIndex: number;
}

export function buildCheckpoint(world: WorldState, spec: LaunchRunSpecV4, runId: string, progress: CheckpointProgress): RunCheckpointV4 {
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
    sectorClears: [...progress.sectorClears],
    maxMedalChainBps: Math.max(progress.maxMedalChainBps, world.economy.medalChainBps),
    worldSnapshot: serializeWorldState(world),
    inputLog: [],
    draftCommands: progress.draftCommands.map((c) => ({ ...c })),
    reachedBossIds: [...world.economy.bankedRewards.reachedBossIds],
    clearedBossIds: [...world.economy.bankedRewards.clearedBossIds],
    maxSectorIndex: progress.currentMaxSectorIndex,
  };
}
