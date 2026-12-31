import type { GameActions, HudSnapshot } from '@app/hudStore';
import type { HudStore } from '@app/hudStore';
import {
  type DebugHost,
  type DirectCombatOptions,
  type ReplayVerifyReport,
  type SetProfileOptions,
} from '@app/debugBridge';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { isClassicSectorId, resolveCampaignOrder, resolveSectorDef, type CampaignSectorId } from '@content/types';
import type { ProfileSaveV4 } from '@content/saveTypes';
import type { DraftCommand, LaunchRunSpecV4 } from '@content/v07SimTypes';
import { SIM_SCHEMA_VERSION } from '@sim/constants';
import type { WorldState } from '@sim/state/world';
import { serializeWorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { applyDraftCommandToWorld } from '@sim/systems/progression';
import { isBossCoreUid, settleBossOutcome, spawnBoss, stepBossAI } from '@sim/systems/boss';
import { buildWorldFromLaunchSpec, decodeReplayJson, verifyReplay } from '@sim/replay';
import type { InputPoller } from '@platform/inputPoller';
import { exportProfileJsonV4, importProfileJsonV4, type RunCheckpointV4 } from '@platform/storageV4';
import { clampThreatRank, clampWeaponLevel, freshSeed, type SortieLaunch } from './launchSpec';
import type { RunSession } from './runSession';
import type { StorageCoordinator } from './storageCoordinator';
import type { RendererHost } from './rendererHost';

/** Upper bound on manual steps when fast-forwarding the 180t sector-clear grace in tests. */
const SECTOR_CLEAR_GRACE_SAFE_STEPS = 600;

function runReplayJson(json: string): ReplayVerifyReport {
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

function seedCheckpoint(profile: ProfileSaveV4, cpSectorId: CampaignSectorId): RunCheckpointV4 {
  const order = resolveCampaignOrder(CONTENT_REGISTRY, cpSectorId);
  const cpSectorIndex = Math.max(0, order.indexOf(cpSectorId));
  const cpRunId = `test_cp_${cpSectorId}`;
  const spec: LaunchRunSpecV4 = {
    seed: 0x1055,
    mode: 'solo',
    campaignMode: isClassicSectorId(cpSectorId) ? 'classic' : 'core',
    runKind: 'campaign',
    weapons: [profile.lastP1Weapon, null],
    startSectorId: cpSectorId,
    startSegmentIndex: 0,
    maxSectorIndex: Math.max(cpSectorIndex, order.length - 1),
    startWeaponLevel: 2,
    practicePhase: 1,
    practiceBossId: null,
    threatRank: 0,
    arcadePure: profile.arcadePureDefault,
    doctrineKits: [null, null],
    practiceSnapshot: [null, null],
    initialAutofire: [false, false],
  };
  const cpWorld = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);
  return {
    schemaVersion: 4,
    ownerRunId: cpRunId,
    runId: cpRunId,
    savedAtIso: profile.updatedAtIso,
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
}

interface DebugServices {
  readonly run: RunSession;
  readonly saves: StorageCoordinator;
  readonly display: RendererHost;
  readonly actions: GameActions;
  readonly inputPoller: InputPoller;
  readonly hudStore: HudStore;
  readHud(): HudSnapshot;
  launchSortie(launch: SortieLaunch): void;
  playScreenMusic(): void;
  pushSnapshot(): void;
  pauseLoop(): void;
  stepWorldOnce(world: WorldState, p1: number, p2: number): void;
  handleSortieEnd(outcome: 'victory' | 'game_over'): Promise<void>;
}

export function createDebugHost(host: DebugServices): DebugHost {
  const { actions, display, saves, inputPoller, hudStore } = host;
  function startDirectCombat(opts: DirectCombatOptions = {}): void {
    if (opts.graphicsQuality !== undefined) actions.updateSettings({ graphicsQuality: opts.graphicsQuality });
    const mode = opts.mode ?? 'solo';
    const p1 = opts.weapon ?? saves.profile.lastP1Weapon;
    const p2 = mode === 'coop' ? (opts.p2Weapon ?? saves.profile.lastP2Weapon ?? p1) : null;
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
      initialAutofire: [saves.profile.settings.defaultAutofire, saves.profile.settings.defaultAutofire],
    };
    host.launchSortie({ spec, direct: true });
    const world = host.run.world;
    if (opts.segmentIndex === undefined || world === null) return;
    const sector = resolveSectorDef(CONTENT_REGISTRY, world.timeline.sectorId);
    const seg = sector.segments[opts.segmentIndex];
    if (seg === undefined) return;
    // A segment jump is not part of the recorded launch spec: the replay can no longer verify.
    if (opts.segmentIndex !== 0) host.run.replayTruncated = true;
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
      if (world.boss.active) display.maybePrefetchNextSector(world);
      host.run.lastBossActive = world.boss.active;
      host.playScreenMusic();
    }
    host.pushSnapshot();
  }

  async function forceSettleSector1ForTest(opts?: { readonly fullDismantle?: boolean }): Promise<void> {
    const world = host.run.world;
    if (world === null || host.run.settling) return;
    host.pauseLoop();
    // The forced kill is not in the input log, so the recording can no longer verify.
    host.run.replayTruncated = true;
    // Cap at Sector 1 so clearing Colossus settles to the Victory Debrief.
    host.run.currentMaxSectorIndex = 0;
    world.rules = { ...world.rules, maxSectorIndex: 0 };
    if (!world.boss.active && !world.boss.defeated && world.phase === 'Playing') {
      spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
    }
    const fullDismantle = opts?.fullDismantle ?? false;
    if (fullDismantle && world.boss.active) {
      // Staged hardpoints only unfold on a phase change, and one that never unfolds forfeits the dismantle: drop the
      // core to its last HP and let the boss AI enter the final phase, which spawns every staged part.
      world.boss.entryRemainingTicks = 0;
      for (const slot of world.pools.enemies) {
        if (slot.active && isBossCoreUid(world.boss, slot.uid)) slot.hpSub = 1;
      }
      stepBossAI(world, CONTENT_REGISTRY);
    }
    for (const slot of world.pools.enemies) {
      if (!slot.active || slot.bossPartId === null) continue;
      const isCore = slot.uid === world.boss.coreUid;
      if (isCore || fullDismantle) slot.hpSub = 0;
    }
    settleBossOutcome(world, CONTENT_REGISTRY);
    host.run.lastPhase = world.phase;
    host.pushSnapshot();
    for (let i = 0; i < 2 * SECTOR_CLEAR_GRACE_SAFE_STEPS && world.phase !== 'Victory' && world.phase !== 'GameOver'; i++) {
      if (world.phase === 'RefitOffer') {
        // Resolve the bay deterministically (recorded) so the test helper always reaches the Debrief.
        if (!autoResolveRefitBay(world)) break;
        continue;
      }
      host.stepWorldOnce(world, 0, 0);
    }
    if (world.phase === 'Victory' || world.phase === 'GameOver') {
      await host.handleSortieEnd(world.phase === 'Victory' ? 'victory' : 'game_over');
    }
  }

  /** Takes the first card for every pilot (or skips a full-bay swap) until the Refit Bay closes. */
  function autoResolveRefitBay(world: WorldState): boolean {
    for (let guard = 0; guard < 64 && world.phase === 'RefitOffer' && world.refitOffer.active; guard++) {
      let progressed = false;
      for (const pilot of [0, 1] as const) {
        for (const action of ['pick_0', 'swap_skip'] as const) {
          if (applyDraftCommandToWorld(world, { atTick: world.tick, pilot, action }, CONTENT_REGISTRY)) {
            const cmd: DraftCommand = { atTick: world.tick, pilot, action };
            host.run.recorder?.recordDraftCommand(cmd);
            host.run.draftCommands.push(cmd);
            progressed = true;
            break;
          }
        }
      }
      if (!progressed) return false;
    }
    host.run.lastPhase = world.phase;
    host.run.lastRefitActive = world.refitOffer.active;
    return world.phase !== 'RefitOffer';
  }

  async function setProfileV4(patch: Partial<ProfileSaveV4>, opts?: SetProfileOptions): Promise<void> {
    if (saves.hydrating) await saves.whenStorageReady();
    await saves.flushPendingStorage().catch(() => undefined);
    const candidate: ProfileSaveV4 = {
      ...saves.profile,
      ...patch,
      settings: { ...saves.profile.settings, ...(patch.settings ?? {}) },
      updatedAtIso: patch.updatedAtIso ?? new Date().toISOString(),
    };
    const sectorId = opts?.seedCheckpointSectorId;
    await saves.seedProfile(candidate, profile => sectorId === undefined ? null : seedCheckpoint(profile, sectorId));
  }

  return {
    getHud: host.readHud,
    getWorld: () => host.run.world,
    startSortie: (opts) => actions.startSortie(opts),
    selectWeapon: (pilot, weaponId) => actions.selectWeapon(pilot, weaponId),
    submitDraftCommand: (pilot, action) => actions.submitDraftCommand(pilot, action),
    startDirectCombat,
    setProfileV4,
    getProfileV4: () => saves.profile,
    getPersistedProfile: () => saves.persistedProfile(),
    exportProfileJson: () => exportProfileJsonV4(saves.profile),
    importProfileJson: (raw) => importProfileJsonV4(raw),
    runReplayJson,
    exportReplayJson: () => actions.exportReplayJson(),
    forceSettleSector1ForTest,
    dispatchTestKey: (code, down) => {
      if (down) inputPoller.onKeyDown(code);
      else inputPoller.onKeyUp(code);
    },
    getLatencyStats: () => {
      const base = hudStore.getSnapshot().latency;
      return {
        ...base,
        nextRafP95Ms: display.latencyProbeEnabled ? display.nextRafLatencyP95Ms : 0,
        nextRafP95Frames: display.latencyProbeEnabled ? display.nextRafLatencyP95Ms / (1000 / 60) : 0,
        nextRafSampleCount: display.latencyProbeEnabled ? display.nextRafLatencySamples.length : 0,
      };
    },
    getCoverageStats: () => display.coverageStats(),
    getRenderDiagnostics: () => display.renderDiagnostics(),
    setTerrainOnlyForCapture: (enabled) => display.renderer?.setTerrainOnlyForCapture(enabled),
    setLegacyLookupTracking: (enabled) => display.renderer?.setLegacyLookupTracking(enabled),
    getLegacyLookups: () => display.renderer?.getLegacyLookups() ?? {},
    resetLegacyLookups: () => display.renderer?.resetLegacyLookups(),
  };
}
