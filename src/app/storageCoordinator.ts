import type { CampaignMode, DebriefSummarySnapshot } from '@app/hudStore';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { getAllThreatClearBadges } from '@content/profileAccess';
import type { ProfileSaveV4, UserSettingsSave } from '@content/saveTypes';
import type { LaunchRunSpecV4, PracticeBuildSnapshot } from '@content/v07SimTypes';
import { SIM_SCHEMA_VERSION } from '@sim/constants';
import type { WorldState } from '@sim/state/world';
import { deserializeWorldState, validateResumedWorld } from '@sim/state/world';
import {
  CORRUPT_RESET_NOTICE_V4,
  RETIRED_LEGACY_CHECKPOINT_NOTICE_V4,
  createDefaultProfileV4,
  createStorageAdapterV4,
  newerBuildWarningV4,
  recordPracticeBuildSnapshot,
  settleRunIntoProfileV4,
  NewerBuildDetectedError,
  type RunCheckpointV4,
  RunLeaseConflictError,
  type RunSettlementV4,
  type SettlementCommitRequestV4,
  type StorageV4Service,
} from '@platform/storageV4';
import { buildCheckpoint } from './launchSpec';
import { debriefRecords } from './hudProjection';
import type { RunSession } from './runSession';

const DEBRIEF_SETTLE_TIMEOUT_MS = 4_000;
const NEWER_BUILD_WARNING = 'A newer build owns this save — changes were not written.';
const NEWER_BUILD_SETTLEMENT_WARNING = 'A newer build owns this save — this sortie was not banked.';

export function errorDetail(err: unknown, fallback: string): string {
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

interface StorageHost {
  readonly run: RunSession;
  readonly initialized: boolean;
  readonly generation: number;
  readonly online: boolean;
  readonly transition: number;
  advanceTransition(): number;
  pushSnapshot(): void;
  applySettingsToServices(settings: UserSettingsSave): void;
  selectCampaign(mode: CampaignMode): void;
  onReady(): void;
  onLeaseLost(): void;
  playError(): void;
  inputsReady(mode: LaunchRunSpecV4['mode']): boolean;
  resume(cp: RunCheckpointV4, world: WorldState, seq: number): void;
}

/** The durable queue and settlement ledger outlive the session that started a write. */
export class StorageCoordinator {
  profile: ProfileSaveV4 = createDefaultProfileV4();
  /** Last profile storage returned, without the pending optimistic edits. Run commits are always based on it. */
  private durableProfile: ProfileSaveV4 = this.profile;
  private profileLoadFailed = false;
  /** `true` once the saved profile and checkpoint were read, or that read failed for good. */
  storageReady = false;
  private readonly storageWaiters: Array<() => void> = [];
  /** Durable halves of the profile edits made before storage was ready, in order. */
  private readonly deferredWrites: Array<() => void> = [];
  private storage: StorageV4Service | null = null;
  /** The live checkpoint as it sits in storage; non-null only while that record is resumable here. */
  checkpoint: RunCheckpointV4 | null = null;
  /** Monotonic guard so only the latest checkpoint refresh applies its result. */
  private checkpointRefreshSeq = 0;
  upgradeNotice: string | null = null;
  private readonly unresolvedStorageErrors = new Map<StorageErrorScope, Error>();
  private readonly scopedStorageWarnings = new Map<StorageWarningScope, string>();
  private readonly storageWarningSeq = new Map<StorageWarningScope, number>();
  /** Retains failed reward-bearing settlements keyed by `runId` until that exact run commits. */
  private readonly pendingFailedSettlements = new Map<string, SettlementCommitRequestV4>();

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
  lostLeaseRunId: string | null = null;
  tabLockConflict = false;
  storageWarning: string | null = null;

  constructor(
    private readonly host: StorageHost,
    private readonly injectedStorage?: StorageV4Service,
  ) {}

  get queuedWrites(): Promise<void> {
    return this.storageQueue;
  }

  private get run(): RunSession {
    return this.host.run;
  }

  setScopedStorageWarning(scope: StorageWarningScope, message: string): void {
    this.scopedStorageWarnings.delete(scope);
    this.scopedStorageWarnings.set(scope, message);
    this.storageWarningSeq.set(scope, (this.storageWarningSeq.get(scope) ?? 0) + 1);
    this.syncStorageWarning();
  }

  clearScopedStorageWarning(scope: StorageWarningScope): boolean {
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
          this.host.pushSnapshot();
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

  async persistedProfile(): Promise<ProfileSaveV4 | null> {
    if (this.hydrating) await this.whenStorageReady();
    await this.drainStorageQueues();
    return this.storage !== null ? this.storage.loadProfile() : this.profile;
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
  get hydrating(): boolean {
    return this.host.initialized && !this.storageReady;
  }

  whenStorageReady(): Promise<void> {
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
        this.host.selectCampaign(this.profile.lastCampaignMode);
        this.host.applySettingsToServices(this.profile.settings);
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
    if (this.run.world !== null && this.run.runId === runId) this.lostLeaseRunId = runId;
    void this.refreshResumableCheckpoint().then(() => this.host.pushSnapshot());
  }

  /** Another tab owns `runId`: freeze that run if it is the one being flown here. */
  private handleTabLockConflict(runId: string): void {
    this.tabLockConflict = true;
    if (this.run.world !== null && this.run.runId === runId) {
      this.lostLeaseRunId = runId;
      this.setScopedStorageWarning(
        'tab_lock',
        'Another tab owns this sortie. Return to the Flight Deck to resume the current save.',
      );
      this.host.onLeaseLost();
    }
    this.host.pushSnapshot();
  }

  settlementFor(runId: string): Promise<void> | null {
    return this.settleRunId === runId ? this.settlePromise : null;
  }

  needsRetry(runId: string): boolean {
    return this.pendingFailedSettlements.has(runId);
  }

  retryForRestart(): Promise<void> {
    this.settlePromise = this.retryPendingFailedSettlements();
    return this.settlePromise;
  }

  async retryPendingFailedSettlements(): Promise<void> {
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
        if (this.run.runId === failedRunId && this.run.debrief) {
          this.run.debrief = {
            ...this.run.debrief,
            ...debriefRecords(next, req, getAllThreatClearBadges(req.profile).totalCleared, true),
            rewardsBanked: true,
          };
        }
      });
      this.host.pushSnapshot();
    } catch (err) {
      // Disk failures remain retryable. A superseded run can only continue from a fresh resume.
      if (err instanceof RunLeaseConflictError) {
        this.pendingFailedSettlements.delete(failedRunId);
        this.recoverLeaseConflict(failedRunId);
        this.clearScopedStorageWarning(scope);
        this.setScopedStorageWarning('tab_lock', err.message);
        this.host.pushSnapshot();
      } else if (err instanceof NewerBuildDetectedError) {
        this.pendingFailedSettlements.delete(failedRunId);
        this.forgetRefusedCheckpoint(failedRunId);
        this.clearScopedStorageWarning(scope);
        this.setScopedStorageWarning('profile', NEWER_BUILD_SETTLEMENT_WARNING);
        this.host.pushSnapshot();
      }
    }
  }

  async flushPendingStorage(): Promise<void> {
    if (this.deferredWrites.length > 0) await this.whenStorageReady();
    let retried = false;
    let queue: Promise<void>;
    let settle: Promise<void> | null;
    // Captured before the drain: a write or settlement that arrives at any later await starts another pass.
    // The caller's close deadline bounds the wait, and failed settlements are retried once per flush.
    do {
      queue = this.storageQueue;
      settle = this.settlePromise;
      await this.drainStorageQueues();
      if (!retried && this.pendingFailedSettlements.size > 0) {
        retried = true;
        await this.retryPendingFailedSettlements();
        await this.drainStorageQueues();
      }
      if (this.storage !== null) await this.storage.flush();
    } while (this.storageQueue !== queue || this.settlePromise !== settle);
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
    if (this.clearScopedStorageWarning('close_flush')) this.host.pushSnapshot();
  }

  /**
   * Transactional profile mutation (`commitProfileMutation`). The optimistic result is applied
   * immediately; the durable result replaces it once the write lands. An edit made before storage is
   * ready shows at once and is written, in order, over the saved profile.
   */
  commitProfile(mutate: ProfileMutator, opts: CommitProfileOptions = {}): void {
    const optimistic = mutate(this.profile);
    if (optimistic !== null) {
      this.profile = optimistic;
      opts.afterChange?.();
      this.host.pushSnapshot();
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
        if (wasLoadFailed) this.host.applySettingsToServices(this.profile.settings);
        if (res.reason === 'newer_build') {
          this.setScopedStorageWarning(scope, NEWER_BUILD_WARNING);
          opts.onRevert?.();
        }
        opts.afterChange?.();
        this.host.pushSnapshot();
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
      this.host.playError();
      this.host.pushSnapshot();
    });
    if (gatesLaunch) this.profileWriteQueue = write;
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

  /** Reads the saved profile, checkpoint and notices, keeping the edits the player already made. */
  async hydrateFromStorage(alive: () => boolean): Promise<void> {
    const blockedWarning = 'Database upgrade waiting on another open tab. Close other tabs to continue.';
    const storage: StorageV4Service =
      this.injectedStorage !== undefined
        ? this.injectedStorage
        : await createStorageAdapterV4({
            onBlocked: () => {
              if (!alive()) return;
              this.setScopedStorageWarning('db_blocked', blockedWarning);
              this.host.pushSnapshot();
            },
            onVersionChange: () => {
              if (!alive()) return;
              this.setScopedStorageWarning(
                'version_change',
                'Another tab upgraded Fire Sharker save data. Reload this tab to stay in sync.',
              );
              this.host.pushSnapshot();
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
    if (this.run.world === null) this.host.selectCampaign(this.profile.lastCampaignMode);
    await this.refreshResumableCheckpoint();
    if (!alive()) return;
    if (storage.retiredCheckpointNotice !== null) {
      this.upgradeNotice = RETIRED_LEGACY_CHECKPOINT_NOTICE_V4;
    } else {
      const notice = storage.upgradeNotices.find((n) => n.detail.length > 0);
      if (notice !== undefined) {
        this.upgradeNotice =
          notice.kind === 'newer_build_detected' ? newerBuildWarningV4(notice.detail)
          : notice.kind === 'corrupt_reset' ? CORRUPT_RESET_NOTICE_V4
          : notice.detail;
      }
    }
  }

  /** Opens the gate for everything queued behind storage, even when storage failed. */
  finishHydration(): void {
    this.storageReady = true;
    for (const write of this.deferredWrites.splice(0)) write();
    this.host.applySettingsToServices(this.profile.settings);
    this.host.onReady();
    for (const resolve of this.storageWaiters.splice(0)) resolve();
  }

  dispose(): void {
    clearTimeout(this.debriefFallbackTimer);
    this.debriefFallbackTimer = undefined;
    this.storageReady = false;
    if (this.deferredWrites.length > 0) {
      this.deferredWrites.length = 0;
      this.pendingMutations.length = 0;
    }
    for (const resolve of this.storageWaiters.splice(0)) resolve();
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

  resetRun(): void {
    clearTimeout(this.debriefFallbackTimer);
    this.debriefFallbackTimer = undefined;
    this.lostLeaseRunId = null;
    this.clearScopedStorageWarning('tab_lock');
    this.clearScopedStorageWarning('runtime_error');
  }

  beginRun(spec: LaunchRunSpecV4, resumed: boolean): void {
    this.resetRun();
    if (this.activeSettlements.size === 0) this.settlePromise = null;
    if (resumed) {
      this.tabLockConflict = false;
      this.clearScopedStorageWarning(`settlement:${this.run.runId}`);
      return;
    }
    const priorCheckpoint = this.checkpoint;
    // Preserve a checkpoint held by another live tab. Online and practice launches never retire one.
    if (this.host.online || spec.runKind === 'boss_practice') return;
    this.checkpointRefreshSeq++;
    if (!priorCheckpoint || !this.storage || !this.tabLockConflict) {
      this.checkpoint = null;
      this.tabLockConflict = false;
    }
    if (priorCheckpoint && this.storage) this.retireCheckpoint(priorCheckpoint, false);
  }

  releaseRunLock(runId: string): void {
    this.storage?.releaseRunLock(runId);
  }

  /** `runId` owns the saved checkpoint and no other tab holds it. */
  hasCheckpointForRun(runId: string): boolean {
    const cp = this.checkpoint;
    return cp !== null && !this.tabLockConflict && (cp.ownerRunId || cp.runId) === runId;
  }

  /** Hands an unsettled run back to the Flight Deck. Queued, so a checkpoint still being written lands under its lease first. */
  parkRun(runId: string): void {
    void this.enqueueStorageRead(async () => this.releaseRunLock(runId));
    void this.refreshResumableCheckpoint().then(() => this.host.pushSnapshot());
  }

  clearOwnedCheckpoint(runId: string): void {
    if (this.checkpoint && (this.checkpoint.ownerRunId || this.checkpoint.runId) === runId) this.checkpoint = null;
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
      // The previous settlement may have failed while this discard was queued.
      if (this.pendingFailedSettlements.has(targetRunId) || this.lostLeaseRunId === targetRunId) {
        this.checkpoint = target;
        this.host.pushSnapshot();
        return;
      }
      const claimed = await storage.consumeCheckpointForResume(targetRunId);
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
        this.clearOwnedCheckpoint(targetRunId);
        this.tabLockConflict = false;
      } else {
        try {
          await storage.deleteCheckpoint(targetRunId);
        } catch (err) {
          // The record survived, so hand its lease back or no tab could resume or discard it.
          if (claimed !== null) await storage.releaseRunLock(targetRunId);
          throw err;
        }
        this.clearOwnedCheckpoint(targetRunId);
        this.tabLockConflict = false;
      }
      this.host.pushSnapshot();
    }).catch((err: unknown) => {
      this.checkpoint ??= target;
      this.setScopedStorageWarning('checkpoint', `Failed to discard checkpoint: ${errorDetail(err, 'Discard failed.')}`);
      this.host.pushSnapshot();
    });
  }

  commitSectorCheckpoint(world: WorldState): void {
    if (this.host.online) return; // A live room resumes through its socket, preserving the local checkpoint.
    const storage = this.storage;
    const spec = this.run.lastLaunch?.spec;
    if (storage === null || spec === undefined || world.rules.runKind === 'boss_practice' || !world.rules.rewardsEnabled) return;
    if (this.pendingFailedSettlements.size > 0) {
      void this.retryPendingFailedSettlements();
    }
    const checkpoint = buildCheckpoint(world, spec, this.run.runId, this.run);
    void this.enqueueStorage('checkpoint', async () => {
      const profile = await this.hydrateProfileBeforeMerge(storage);
      const res = await storage.commitSectorCheckpoint({ checkpoint, profile });
      this.profile = this.mergeIncomingProfile(res.profile);
      if (res.ok) {
        if (this.run.runId === checkpoint.runId && this.run.world === world) this.checkpoint = checkpoint;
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
      .then(() => this.host.pushSnapshot())
      .catch((err: unknown) => {
        this.setScopedStorageWarning(
          'checkpoint',
          `Failed to save sector checkpoint: ${errorDetail(err, 'Checkpoint write failed.')}`,
        );
        this.host.pushSnapshot();
      });
  }

  resumeCheckpoint(): void {
    if (this.host.online) return;
    const storage = this.storage;
    const checkpoint = this.checkpoint;
    if (storage === null || checkpoint === null || !this.host.inputsReady(checkpoint.mode)) return;
    if (this.pendingFailedSettlements.has(checkpoint.runId)) {
      void this.retryPendingFailedSettlements();
      return;
    }
    const runId = checkpoint.ownerRunId || checkpoint.runId;
    if (checkpoint.contentHash !== CONTENT_HASH) {
      this.checkpoint = null;
      this.host.playError();
      this.host.pushSnapshot();
      return;
    }
    const seq = this.host.advanceTransition();
    void this.enqueueStorage('resume', async () => {
      try {
        const cp = await storage.consumeCheckpointForResume(runId, {
          simSchemaVersion: SIM_SCHEMA_VERSION,
          contentHash: CONTENT_HASH,
        });
        if (seq !== this.host.transition || this.host.online) {
          if (cp !== null) storage.releaseRunLock(runId);
          return;
        }
        if (cp === null) {
          if (storage.lastResumeRejection === 'tab_lock') this.tabLockConflict = true;
          else this.checkpoint = null;
          this.host.pushSnapshot();
          return;
        }
        if (!this.host.inputsReady(cp.mode)) {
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
          if (seq !== this.host.transition) return;
          this.checkpoint = null;
          this.setScopedStorageWarning('resume', 'The saved sortie could not be restored and was retired.');
          this.host.pushSnapshot();
          return;
        }
        this.host.resume(cp, world, seq);
      } catch (error) {
        storage.releaseRunLock(runId);
        if (seq !== this.host.transition) return;
        this.setScopedStorageWarning('resume', `Failed to resume sortie: ${errorDetail(error, 'Storage unavailable.')}`);
        this.host.pushSnapshot();
      }
    });
  }

  discardCheckpoint(): void {
    const target = this.checkpoint;
    if (target === null) return;
    this.host.advanceTransition();
    this.checkpointRefreshSeq++;
    this.checkpoint = null;
    this.tabLockConflict = false;
    this.host.pushSnapshot();
    this.retireCheckpoint(target, true);
  }

  get launchReady(): boolean {
    return !this.hydrating && this.pendingProfileWrites === 0 &&
      this.pendingFailedSettlements.size === 0 && this.activeSettlements.size === 0;
  }

  async waitForLaunch(cancelled: () => boolean): Promise<void> {
    if (this.hydrating) await this.whenStorageReady();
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
  }

  settle(
    settlement: RunSettlementV4,
    snapshots: PracticeBuildSnapshot[],
    buildDebrief: (profile: ProfileSaveV4, banked?: boolean) => DebriefSummarySnapshot,
  ): Promise<void> {
    const { runId, outcome, rewardsEnabled } = settlement;
    const generation = this.host.generation;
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
        if (this.run.runId !== runId || this.run.world === null || this.run.debrief !== null) return;
        this.setScopedStorageWarning(scope, 'Saving sortie results is taking longer than expected…');
        this.run.debrief = buildDebrief(this.profile, false);
        this.host.pushSnapshot();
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
        if (generation !== this.host.generation) return;
        this.clearScopedStorageWarning(scope);
        if (rewardsEnabled && this.run.runId === runId) this.clearOwnedCheckpoint(runId);
        if (this.run.runId === runId && this.run.world !== null) this.run.debrief = buildDebrief(profile);
        this.host.pushSnapshot();
      },
      (err: unknown) => {
        clearFallbackTimer();
        this.activeSettlements.delete(runId);
        if (generation !== this.host.generation) return;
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
        this.host.playError();
        if (outcome === 'abort' && this.run.runId === runId && !(err instanceof RunLeaseConflictError)) {
          void this.refreshResumableCheckpoint().then(() => this.host.pushSnapshot());
        }
        if (this.run.runId === runId && this.run.world !== null) this.run.debrief = buildDebrief(this.profile, false);
        this.host.pushSnapshot();
      },
    );
    this.settlePromise = promise;
    this.settleRunId = runId;
    this.activeSettlements.set(runId, promise);
    return promise;
  }

  /** A debug seed goes through the same queue and rebase as normal profile writes. */
  async seedProfile(
    candidate: ProfileSaveV4,
    checkpointFor: (profile: ProfileSaveV4) => RunCheckpointV4 | null,
  ): Promise<void> {
    const storage = this.storage;
    if (storage === null) {
      this.profile = candidate;
      this.host.selectCampaign(candidate.lastCampaignMode);
      this.host.applySettingsToServices(candidate.settings);
      this.host.pushSnapshot();
      return;
    }
    await this.enqueueStorage('profile', async () => {
      await storage.saveProfile(candidate);
      this.profileLoadFailed = false;
      this.profile = this.mergeIncomingProfile((await storage.loadProfile()) ?? candidate);
      this.host.selectCampaign(this.profile.lastCampaignMode);
      const checkpoint = checkpointFor(this.profile);
      if (checkpoint) {
        const cpRunId = checkpoint.runId;
        const res = await storage.commitSectorCheckpoint({ checkpoint, profile: this.durableProfile });
        this.profile = this.mergeIncomingProfile(res.profile);
        if (res.ok) {
          // Seeding claims this tab's lease; release it so Resume can re-claim the run.
          storage.releaseRunLock(cpRunId);
          this.checkpoint = checkpoint;
        }
      }
    });
    this.host.applySettingsToServices(this.profile.settings);
    this.host.pushSnapshot();
  }
}
