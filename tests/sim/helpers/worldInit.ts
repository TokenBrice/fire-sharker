/**
 * World-launch fixtures shared by the bots and the sim suites: the frozen `LaunchRunSpecV4` factory, the world
 * builders on top of it and the eventless Sector 1.
 */
import type { DoctrineKitId } from '@content/doctrineKits';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  isClassicSectorId,
  type CampaignSectorId,
  type ContentRegistry,
  type SectorDef,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import type { LaunchRunSpecV4, PracticeBuildSnapshot, V07RunKind, V07RunMode } from '@content/v07SimTypes';
import { clampInt } from '@sim/math/fixed';
import {
  campaignSectorIndexOf,
  createWorldState,
  DEFAULT_WORLD_RULES,
  worldInitFromLaunchSpec,
  type WorldInitOptions,
  type WorldRules,
  type WorldState,
} from '@sim/state/world';
import { initSectorTimeline } from '@sim/systems/timeline';

export interface V07WorldInitOptions {
  readonly seed: number;
  readonly sectorId: CampaignSectorId;
  /** Registry the sortie plays against (defaults to `CONTENT_REGISTRY`); feeds `derivePilotStats` + tick-0 injection. */
  readonly registry?: ContentRegistry | undefined;
  /** P1 (= plane) / optional P2 launch pair (defaults to a solo `wpn_spread`). */
  readonly weapons?: readonly [WeaponId, WeaponId | null] | undefined;
  /** Defaults to `'coop'` iff `weapons[1] !== null`. */
  readonly mode?: V07RunMode | undefined;
  readonly contentHash?: number | undefined;
  readonly startWeaponLevel?: WeaponLevel | undefined;
  /** Inclusive final sector index (defaults to the start sector). */
  readonly maxSectorIndex?: number | undefined;
  readonly threatRank?: number | undefined;
  readonly arcadePure?: boolean | undefined;
  readonly runKind?: V07RunKind | undefined;
  readonly doctrineKits?: readonly [DoctrineKitId | null, DoctrineKitId | null] | undefined;
  readonly practiceSnapshot?: readonly [PracticeBuildSnapshot | null, PracticeBuildSnapshot | null] | undefined;
  readonly initialAutofire?: readonly [boolean, boolean] | undefined;
  /** Overrides applied on top of the launch-spec-derived `WorldRules`. */
  readonly rules?: Partial<WorldRules> | undefined;
}

/**
 * Freezes a v0.7 `LaunchRunSpecV4` from crisp bot inputs and resolves it into `WorldInitOptions`
 * through the canonical `worldInitFromLaunchSpec` (sector index via `campaignSectorIndexOf`, Core /
 * Classic campaign mode from the id). The same spec feeds the replay recorder through
 * `launchSpecFromWorldInit`, so a recorded replay rebuilds the identical world.
 */
export function createV07WorldInit(opts: V07WorldInitOptions): WorldInitOptions {
  const registry = opts.registry ?? CONTENT_REGISTRY;
  const weapons: readonly [WeaponId, WeaponId | null] = opts.weapons ?? ['wpn_spread', null];
  const sectorIndex = campaignSectorIndexOf(registry, opts.sectorId);
  const spec: LaunchRunSpecV4 = {
    seed: opts.seed >>> 0,
    mode: opts.mode ?? (weapons[1] === null ? 'solo' : 'coop'),
    campaignMode: isClassicSectorId(opts.sectorId) ? 'classic' : 'core',
    runKind: opts.runKind ?? 'campaign',
    weapons,
    startSectorId: opts.sectorId,
    startSegmentIndex: 0,
    maxSectorIndex: opts.maxSectorIndex ?? sectorIndex,
    startWeaponLevel: opts.startWeaponLevel ?? 1,
    practicePhase: 1,
    practiceBossId: null,
    threatRank: opts.threatRank ?? 0,
    arcadePure: opts.arcadePure ?? false,
    doctrineKits: opts.doctrineKits ?? [null, null],
    practiceSnapshot: opts.practiceSnapshot ?? [null, null],
    initialAutofire: opts.initialAutofire ?? [false, false],
  };
  const init = worldInitFromLaunchSpec(spec, registry, opts.contentHash);
  if (opts.rules === undefined) return init;
  return { ...init, rules: { ...init.rules, ...opts.rules } };
}

/** Recovers the frozen `LaunchRunSpecV4` a `createWorldState` input was derived from (replay recorder header). */
export function launchSpecFromWorldInit(init: WorldInitOptions): LaunchRunSpecV4 {
  const rules: WorldRules = { ...DEFAULT_WORLD_RULES, ...init.rules };
  return {
    seed: init.runSeed >>> 0,
    mode: init.mode,
    campaignMode: rules.campaignMode,
    runKind: rules.runKind,
    weapons: init.weapons ?? ['wpn_spread', null],
    startSectorId: init.sectorId,
    startSegmentIndex: rules.startSegmentIndex,
    maxSectorIndex: rules.maxSectorIndex,
    startWeaponLevel: clampInt(init.startWeaponLevel, 1, rules.maxWeaponLevel) as WeaponLevel,
    practicePhase: rules.practicePhase,
    practiceBossId: rules.practiceBossId,
    threatRank: rules.threatRank,
    arcadePure: rules.arcadePure,
    doctrineKits: init.doctrineKits ?? [null, null],
    practiceSnapshot: init.practiceSnapshot ?? [null, null],
    initialAutofire: init.initialAutofire,
  };
}

/** Builds the world from a v0.7 init and enters its start segment (the one place bots call `initSectorTimeline`). */
export function createWorldFromV07Init(init: WorldInitOptions, registry: ContentRegistry = CONTENT_REGISTRY): WorldState {
  const world = createWorldState(init);
  initSectorTimeline(world, init.sectorId, init.sectorIndex, registry, init.rules?.startSegmentIndex ?? 0);
  return world;
}

export type CampaignBotStyle = 'baseline' | 'mastered';

export interface CampaignRunOptions {
  readonly style: CampaignBotStyle;
  readonly seed: number;
  readonly startSectorId: CampaignSectorId;
  /** Registry the sortie plays against (defaults to `CONTENT_REGISTRY`); also derives the pilot stats. */
  readonly registry?: ContentRegistry | undefined;
  /** Inclusive final sector index; defaults to `startSectorIndex` (single sector). */
  readonly maxSectorIndex?: number | undefined;
  readonly mode?: V07RunMode | undefined;
  readonly p1WeaponId?: WeaponId | undefined;
  /** P2 plane; only launched in `coop` (defaults to the P1 plane). */
  readonly p2WeaponId?: WeaponId | undefined;
  readonly startWeaponLevel?: WeaponLevel | undefined;
  readonly threatRank?: number | undefined;
  /** No Refits, P-levels only, `ARCADE_PURE_BOSS_HP_BPS`. */
  readonly arcadePure?: boolean | undefined;
  /** Per-pilot Doctrine Kit injected at tick 0 (Drop-In / Boss Practice). */
  readonly doctrineKits?: readonly [DoctrineKitId | null, DoctrineKitId | null] | undefined;
  /** Boss Practice "My Last Build" per pilot (wins over the kit). */
  readonly practiceSnapshot?: readonly [PracticeBuildSnapshot | null, PracticeBuildSnapshot | null] | undefined;
  /** Overrides applied on top of the launch-spec-derived `WorldRules` (e.g. `runKind`, `maxWeaponLevel`). */
  readonly rules?: Partial<WorldRules> | undefined;
  readonly maxTicks?: number | undefined;
}

/** `WorldInitOptions` for a bot campaign run (single sector by default, continuous when `maxSectorIndex` is set). */
export function campaignWorldInit(opts: CampaignRunOptions): WorldInitOptions {
  const registry = opts.registry ?? CONTENT_REGISTRY;
  const sectorIndex = campaignSectorIndexOf(registry, opts.startSectorId);
  const p1WeaponId = opts.p1WeaponId ?? 'wpn_spread';
  return createV07WorldInit({
    seed: opts.seed,
    sectorId: opts.startSectorId,
    registry,
    weapons: [p1WeaponId, opts.mode === 'coop' ? (opts.p2WeaponId ?? p1WeaponId) : null],
    mode: opts.mode,
    startWeaponLevel: opts.startWeaponLevel,
    maxSectorIndex: opts.maxSectorIndex ?? sectorIndex,
    threatRank: opts.threatRank,
    arcadePure: opts.arcadePure,
    doctrineKits: opts.doctrineKits,
    practiceSnapshot: opts.practiceSnapshot,
    rules: opts.rules,
  });
}

export function createCampaignWorld(opts: CampaignRunOptions): WorldState {
  return createWorldFromV07Init(campaignWorldInit(opts), opts.registry ?? CONTENT_REGISTRY);
}

/** Quiet S1 (no stage events) so only what a test spawns exists. */
export const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: 'bgm_boss1',
  techTier: 1,
  bossId: 'boss_s1_colossus',
  clearNoHitBonusScore: 100,
  clearXpReward: 50,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};
