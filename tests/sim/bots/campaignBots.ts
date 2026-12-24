/**
 * Fire Sharker v0.7 — Reusable deterministic Campaign AI bots (`campaignBots.ts`).
 *
 * Pure-integer policies over `WorldState` (zero `Math.random`, zero wall clock) supporting:
 *  - Any single Core or Classic sector OR continuous multi-sector Campaigns
 *  - Solo 1P and Simultaneous 2P Co-op (`mode: 'coop'`), one weapon-bound aircraft per pilot
 *  - Per-pilot resolved `combatStats` (every hitbox / speed read goes through `@sim/state/pilotStats`)
 *  - The deterministic Refit Bay (`refitOffer`): Overhaul → Module → inline SWAP auto-picked
 *    through the replay-safe `applyDraftCommandToWorld`
 *  - Oriented capsule beams (both active & telegraphing beams via `fxSegmentHitsCircle`)
 *  - Multi-core bosses (`isBossCoreUid` + independent `armorGroup` dismantling)
 *  - Rail bosses (`rail_traverse`), twin-orbit bosses (`twin_orbit`), and shutter bunkers
 */
import type { DoctrineKitId } from '@content/doctrineKits';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import {
  getWeaponTier,
  isClassicSectorId,
  resolveSectorDef,
  type CampaignSectorId,
  type ClassicSectorId,
  type ContentRegistry,
  type SectorId,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import type { DraftCommand, LaunchRunSpecV4, PracticeBuildSnapshot, V07RunKind, V07RunMode } from '@content/v07SimTypes';
import {
  BOSS_RESERVED_SLOTS,
  CHILL_SPEED_BPS,
  PLAYER_MAX_X_FX,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_X_FX,
  PLAYER_MIN_Y_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  TICK_HZ,
} from '@sim/constants';
import {
  FX_INV_SQRT2,
  absInt,
  clampInt,
  divTrunc,
  fxCos,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { hash32 } from '@sim/math/rng';
import {
  ReplayRecorder,
  encodeReplayJson,
  replayHeaderFromLaunchSpec,
  type ReplayFileV4,
} from '@sim/replay';
import type { EnemySlot, PickupSlot } from '@sim/state/pools';
import { effectiveMoveSpeedFx, pilotHitboxRadiusFx } from '@sim/state/pilotStats';
import {
  campaignSectorIndexOf,
  computeStateHash,
  createWorldState,
  DEFAULT_WORLD_RULES,
  INPUT_BIT,
  worldInitFromLaunchSpec,
  type PlayerState,
  type WorldInitOptions,
  type WorldRules,
  type WorldState,
} from '@sim/state/world';
import { stepWorld, type StepOptions } from '@sim/step';
import { PLAYER_BOUNDS, resolvePlayerBounds } from '@sim/systems/movement';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { isBossCoreUid } from '@sim/systems/boss';
import { applyDraftCommandToWorld } from '@sim/systems/progression';
import { initSectorTimeline } from '@sim/systems/timeline';

/* ------------------------------------------------------------------ */
/* Public types                                                        */
/* ------------------------------------------------------------------ */

export type CampaignBotStyle = 'baseline' | 'mastered';

export interface SectorRunTelemetry {
  readonly sectorId: CampaignSectorId;
  readonly sectorIndex: number;
  readonly startTick: number;
  readonly endTick: number;
  readonly clearTicks: number;
  readonly stageTicks: number;
  readonly bossTicks: number;
  /**
   * v0.8 D6: world-frozen hit-stop steps inside `bossTicks` (boss part breaks, heavy add kills, bombs and the
   * boss-death freeze) — `world.tick` advances but `BossRuntimeState.elapsedTicks` does not.
   */
  readonly bossHitStopTicks: number;
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly fullDismantled: boolean;
  readonly destroyedHardpoints: number;
  readonly totalHardpoints: number;
  /** Banked Score (`economy.score`) when the sortie left the sector. */
  readonly scoreAtEnd: number;
}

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

export interface CampaignRunResult {
  readonly world: WorldState;
  readonly clearTicks: number;
  readonly stageTicks: number;
  readonly bossTicks: number;
  readonly stateHash: number;
  readonly totalShatters: number;
  readonly sectors: readonly SectorRunTelemetry[];
  /** Every Refit Bay command the bot applied, in replay order. */
  readonly draftCommands: readonly DraftCommand[];
}

/* ------------------------------------------------------------------ */
/* v0.7 world factory                                                  */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/* Deterministic Refit Bay auto-picker                                 */
/* ------------------------------------------------------------------ */

/**
 * The bot's deterministic command for `pilot`'s pending Refit Bay step: `pick_0` on Overhaul /
 * Module / crate steps and `swap_0` inside an inline SWAP (all 8 bays full). `null` when the pilot
 * has nothing to resolve (bay closed, benched or finished pilot, or an empty Module offer).
 */
export function refitPickCommandFor(world: WorldState, pilot: 0 | 1): DraftCommand | null {
  const offer = world.refitOffer;
  if (world.phase !== 'RefitOffer' || !offer.active) return null;
  const p = world.players[pilot];
  const st = offer.pilots[pilot];
  if (!p.active || st.slotIndex >= st.slotQueue.length) return null;
  if (st.pendingSwapModuleId !== null) return { atTick: world.tick, pilot, action: 'swap_0' };
  const slot = st.slotQueue[st.slotIndex];
  if ((slot === 'module' || slot === 'crate_module') && st.moduleOptions.length === 0) return null;
  return { atTick: world.tick, pilot, action: 'pick_0' };
}

/**
 * Resolves the open Refit Bay for every pilot with the deterministic bot picks (Overhaul → Module
 * → SWAP), applying each command through the replay-safe `applyDraftCommandToWorld`. Returns the
 * applied commands in order (empty when nothing was pending); stops early once a step cannot resolve.
 */
export function pickRefitOfferForBot(world: WorldState, registry: ContentRegistry = CONTENT_REGISTRY): DraftCommand[] {
  const applied: DraftCommand[] = [];
  while (world.phase === 'RefitOffer' && world.refitOffer.active) {
    let progressed = false;
    for (const pilot of [0, 1] as const) {
      const cmd = refitPickCommandFor(world, pilot);
      if (cmd === null || !applyDraftCommandToWorld(world, cmd, registry)) continue;
      applied.push(cmd);
      progressed = true;
    }
    if (!progressed) break;
  }
  return applied;
}

/* ------------------------------------------------------------------ */
/* Shared integer policy helpers                                       */
/* ------------------------------------------------------------------ */

const SHOT_SPEED_FX = 2048;
const AIM_DEADZONE_FX = 640;
const BOSS_AIM_DEADZONE_FX = 320;
const PICKUP_FALL_FX = 160;
const PICKUP_INTERCEPT_LEAD_TICKS = 6;

const EVADE_HORIZON_TICKS = 14;
const EVADE_SOFT_CLEARANCE_FX = 512;
const EVADE_SAFE_CLEARANCE_FX = 1_024;
const EVADE_SCAN_RANGE_FX = 20_000;
const EVADE_SLACK_BUCKET = 262_144;
/** Sidestep telegraphing capsule beams once they are within this many ticks of firing. */
const BEAM_TELEGRAPH_DODGE_TICKS = 20;
const BEAM_EXTRA_CLEARANCE_FX = 1_280; // 5 px extra clearance around beams

const EVADE_CANDIDATES: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

interface Danger {
  readonly needEvade: boolean;
  readonly doomed: boolean;
  readonly dirMask: number;
}

interface BeamObstacle {
  readonly x0: number;
  readonly y0: number;
  readonly vx: number;
  readonly vy: number;
  readonly angleAng: number;
  readonly angVel: number;
  readonly lengthFx: number;
  readonly r: number;
  readonly telegraphTicks: number;
}

interface HazardObstacle {
  readonly x: number;
  readonly y: number;
  readonly shape: 'circle' | 'rect';
  readonly r: number;
  readonly halfW: number;
  readonly halfH: number;
  readonly telegraphTicks: number;
  readonly softOnly: boolean;
}

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function weaponShotSpeedFx(p: PlayerState, registry: ContentRegistry): number {
  const tier = getWeaponTier(registry.weapons[p.weaponId], p.weaponLevel);
  return tier.emitters[0]?.speedFx ?? SHOT_SPEED_FX;
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function moveTo(p: PlayerState, x: number, y: number, deadzone: number = AIM_DEADZONE_FX): number {
  let mask = 0;
  const dx = x - p.x;
  const dy = y - p.y;
  if (absInt(dx) > deadzone) mask |= dx > 0 ? INPUT_BIT.RIGHT : INPUT_BIT.LEFT;
  if (absInt(dy) > deadzone) mask |= dy > 0 ? INPUT_BIT.DOWN : INPUT_BIT.UP;
  return mask;
}

function directionBits(dirX: number, dirY: number): number {
  return (
    (dirX < 0 ? INPUT_BIT.LEFT : 0) |
    (dirX > 0 ? INPUT_BIT.RIGHT : 0) |
    (dirY < 0 ? INPUT_BIT.UP : 0) |
    (dirY > 0 ? INPUT_BIT.DOWN : 0)
  );
}

function canBomb(p: PlayerState): boolean {
  return p.bombs > 0 && !p.bombHolding && p.status === 'Alive';
}

function distSqPointToSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq <= 0) return apx * apx + apy * apy;
  const dot = apx * abx + apy * aby;
  if (dot <= 0) return apx * apx + apy * apy;
  if (dot >= abLenSq) {
    const bpx = px - bx;
    const bpy = py - by;
    return bpx * bpx + bpy * bpy;
  }
  const t = dot / abLenSq;
  const cx = ax + abx * t - px;
  const cy = ay + aby * t - py;
  return Math.trunc(cx * cx + cy * cy);
}

function evaluateDanger(
  world: WorldState,
  p: PlayerState,
  desiredMask: number,
  registry: ContentRegistry,
  minYFx: number = PLAYER_MIN_Y_FX,
): Danger {
  // Per-pilot resolved chassis hitbox (`combatStats.hitboxRadiusFx`): every obstacle radius below is centred on it.
  const hitboxRFx = pilotHitboxRadiusFx(p);
  // v0.8 R1: the pilot's own screen clamp (sized to its drawn hull), exactly as the sim applies it.
  resolvePlayerBounds(WEAPON_PLANES[p.weaponId]);
  const boundMinX = PLAYER_BOUNDS.minXFx;
  const boundMaxX = PLAYER_BOUNDS.maxXFx;
  const boundMinY = maxInt(minYFx, PLAYER_BOUNDS.minYFx);
  const boundMaxY = PLAYER_BOUNDS.maxYFx;
  // Flat point-obstacle rows: x, y, vx, vy, combined hit radius.
  const obs: number[] = [];
  const beams: BeamObstacle[] = [];
  const hazards: HazardObstacle[] = [];
  for (const b of world.pools.enemyBullets) {
    if (!b.active) continue;
    if (b.isBeam && b.lengthFx > 0) {
      if (b.telegraphTicks > BEAM_TELEGRAPH_DODGE_TICKS) continue;
      beams.push({
        x0: b.x,
        y0: b.y,
        vx: b.vx,
        vy: b.vy,
        angleAng: b.angleAng,
        angVel: b.beamAngVelAng,
        lengthFx: b.lengthFx,
        r: hitboxRFx + b.radiusFx,
        telegraphTicks: b.telegraphTicks,
      });
      continue;
    }
    if (b.telegraphTicks > 0) continue;
    if (absInt(b.x - p.x) > EVADE_SCAN_RANGE_FX || absInt(b.y - p.y) > EVADE_SCAN_RANGE_FX) continue;
    obs.push(b.x, b.y, b.vx, b.vy, hitboxRFx + b.radiusFx);
  }
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.layer !== 'air') continue;
    if (absInt(e.x - p.x) > EVADE_SCAN_RANGE_FX || absInt(e.y - p.y) > EVADE_SCAN_RANGE_FX) continue;
    obs.push(e.x, e.y, e.vx, e.vy, hitboxRFx + e.bodyRadiusFx);
  }
  for (const h of world.pools.hazards) {
    if (!h.active) continue;
    if (
      h.kind === 'thermal_aura' ||
      h.kind === 'slag_pool' ||
      h.kind === 'mortar_zone' ||
      h.kind === 'trench_wall' ||
      h.kind === 'slag_jet' ||
      h.kind === 'lightning_column'
    ) {
      if (h.telegraphTicks > 24) continue;
      hazards.push({
        x: h.x,
        y: h.y,
        shape: h.shape,
        r: hitboxRFx + h.radiusFx,
        halfW: h.halfWFx,
        halfH: h.halfHFx,
        telegraphTicks: h.telegraphTicks,
        softOnly: false,
      });
    } else if (h.kind === 'cryo_zone' && h.telegraphTicks <= 16) {
      hazards.push({
        x: h.x,
        y: h.y,
        shape: h.shape,
        r: hitboxRFx + h.radiusFx,
        halfW: h.halfWFx,
        halfH: h.halfHFx,
        telegraphTicks: h.telegraphTicks,
        softOnly: true,
      });
    }
  }
  const boss = world.boss;
  const bossDef = boss.active && boss.bossId !== null ? registry.bosses[boss.bossId] : undefined;
  const airBossHullBox = bossDef !== undefined && bossDef.layer === 'air' ? bossDef.hullContactBox : undefined;
  if ((obs.length === 0 && beams.length === 0 && hazards.length === 0 && airBossHullBox === undefined) || p.iFrames >= EVADE_HORIZON_TICKS) {
    return { needEvade: false, doomed: false, dirMask: 0 };
  }

  const moveSpeedFx = effectiveMoveSpeedFx(p);
  const speed = p.chillTicks > 0 ? scaleBps(moveSpeedFx, CHILL_SPEED_BPS) : moveSpeedFx;
  const diag = fxMul(FX_INV_SQRT2, speed);
  const windX = boss.active && !boss.defeated && !boss.timedOut && boss.windActiveTicks > 0 ? boss.windForceFx : 0;
  const desiredDx = (desiredMask & INPUT_BIT.LEFT) !== 0 ? -1 : (desiredMask & INPUT_BIT.RIGHT) !== 0 ? 1 : 0;
  const desiredDy = (desiredMask & INPUT_BIT.UP) !== 0 ? -1 : (desiredMask & INPUT_BIT.DOWN) !== 0 ? 1 : 0;

  let bestRank = Number.MAX_SAFE_INTEGER;
  let bestBucket = Number.MIN_SAFE_INTEGER;
  let bestBonus = -1;
  let bestMask = 0;
  let bestSlack = Number.MAX_SAFE_INTEGER;
  let desiredSoftSq = Number.MAX_SAFE_INTEGER;

  for (const [dx, dy] of EVADE_CANDIDATES) {
    const moveVx = dx * (dy === 0 ? speed : diag);
    let appliedWind = windX;
    if ((moveVx > 0 && appliedWind < 0) || (moveVx < 0 && appliedWind > 0)) {
      const maxOpp = divTrunc(absInt(moveVx), 2);
      appliedWind = clampInt(appliedWind, -maxOpp, maxOpp);
    }
    const vx = moveVx + appliedWind;
    const vy = dy * (dx === 0 ? speed : diag);
    let minSafeSq = Number.MAX_SAFE_INTEGER;
    let minSlack = Number.MAX_SAFE_INTEGER;
    let softSq = Number.MAX_SAFE_INTEGER;

    for (let t = 1; t <= EVADE_HORIZON_TICKS; t++) {
      const px = clampInt(p.x + vx * t, boundMinX, boundMaxX);
      const py = clampInt(p.y + vy * t, boundMinY, boundMaxY);

      for (let i = 0; i < obs.length; i += 5) {
        const r = at(obs, i + 4);
        const bx = at(obs, i) + at(obs, i + 2) * t - px;
        const by = at(obs, i + 1) + at(obs, i + 3) * t - py;
        const dSq = bx * bx + by * by;
        const slack = dSq - r * r;
        if (slack < minSlack) minSlack = slack;
        const safeSq = dSq - (r + EVADE_SAFE_CLEARANCE_FX) * (r + EVADE_SAFE_CLEARANCE_FX);
        if (safeSq < minSafeSq) minSafeSq = safeSq;
        const soft = dSq - (r + EVADE_SOFT_CLEARANCE_FX) * (r + EVADE_SOFT_CLEARANCE_FX);
        if (soft < softSq) softSq = soft;
      }

      for (const bm of beams) {
        if (bm.telegraphTicks < t) {
          const activeSteps = maxInt(0, t - bm.telegraphTicks);
          const ang = (bm.angleAng + bm.angVel * activeSteps) & 1023;
          const x0 = bm.x0 + bm.vx * t;
          const y0 = bm.y0 + bm.vy * t;
          const x1 = x0 + fxMul(fxCos(ang), bm.lengthFx);
          const y1 = y0 + fxMul(fxSin(ang), bm.lengthFx);
          const dSq = distSqPointToSegment(x0, y0, x1, y1, px, py);
          const slack = dSq - bm.r * bm.r;
          if (slack < minSlack) minSlack = slack;
          const safeR = bm.r + BEAM_EXTRA_CLEARANCE_FX;
          const safeSq = dSq - safeR * safeR;
          if (safeSq < minSafeSq) minSafeSq = safeSq;
          const softR = bm.r + EVADE_SOFT_CLEARANCE_FX;
          const soft = dSq - softR * softR;
          if (soft < softSq) softSq = soft;
        }
      }

      for (const hz of hazards) {
        if (hz.telegraphTicks >= t) continue;
        let dSq: number;
        let r: number;
        if (hz.shape === 'rect') {
          const nx = clampInt(px, hz.x - hz.halfW, hz.x + hz.halfW);
          const ny = clampInt(py, hz.y - hz.halfH, hz.y + hz.halfH);
          const bx = nx - px;
          const by = ny - py;
          dSq = bx * bx + by * by;
          r = hitboxRFx;
        } else {
          const bx = hz.x - px;
          const by = hz.y - py;
          dSq = bx * bx + by * by;
          r = hz.r;
        }
        if (hz.softOnly) {
          const soft = dSq - (r + EVADE_SOFT_CLEARANCE_FX) * (r + EVADE_SOFT_CLEARANCE_FX);
          if (soft < softSq) softSq = soft;
          const safeSq = dSq - (r + EVADE_SAFE_CLEARANCE_FX) * (r + EVADE_SAFE_CLEARANCE_FX);
          if (safeSq < minSafeSq) minSafeSq = safeSq;
        } else {
          const slack = dSq - r * r;
          if (slack < minSlack) minSlack = slack;
          const safeR = r + EVADE_SAFE_CLEARANCE_FX + 512;
          const safeSq = dSq - safeR * safeR;
          if (safeSq < minSafeSq) minSafeSq = safeSq;
          const softR = r + EVADE_SOFT_CLEARANCE_FX;
          const soft = dSq - softR * softR;
          if (soft < softSq) softSq = soft;
        }
      }

      if (airBossHullBox !== undefined) {
        const cx = boss.x + boss.vx * t;
        const cy = boss.y + boss.vy * t;
        const nx = clampInt(px, cx - airBossHullBox.halfW, cx + airBossHullBox.halfW);
        const ny = clampInt(py, cy - airBossHullBox.halfH, cy + airBossHullBox.halfH);
        const bx = nx - px;
        const by = ny - py;
        const dSq = bx * bx + by * by;
        const r = hitboxRFx;
        const slack = dSq - r * r;
        if (slack < minSlack) minSlack = slack;
        const safeR = r + EVADE_SAFE_CLEARANCE_FX + 1_024;
        const safeSq = dSq - safeR * safeR;
        if (safeSq < minSafeSq) minSafeSq = safeSq;
        const softR = r + EVADE_SOFT_CLEARANCE_FX + 512;
        const soft = dSq - softR * softR;
        if (soft < softSq) softSq = soft;
      }
    }

    // For beams or lethal hazards still telegraphing beyond the 14t horizon, evaluate clearance at t = EVADE_HORIZON_TICKS
    // so a pilot inside the telegraph zone walks cleanly out well before ignition / detonation.
    if (beams.length > 0 || hazards.length > 0) {
      const endX = clampInt(p.x + vx * EVADE_HORIZON_TICKS, boundMinX, boundMaxX);
      const endY = clampInt(p.y + vy * EVADE_HORIZON_TICKS, boundMinY, boundMaxY);
      for (const bm of beams) {
        if (bm.telegraphTicks < EVADE_HORIZON_TICKS) continue;
        const x0 = bm.x0 + bm.vx * EVADE_HORIZON_TICKS;
        const y0 = bm.y0 + bm.vy * EVADE_HORIZON_TICKS;
        const x1 = x0 + fxMul(fxCos(bm.angleAng), bm.lengthFx);
        const y1 = y0 + fxMul(fxSin(bm.angleAng), bm.lengthFx);
        const dSq = distSqPointToSegment(x0, y0, x1, y1, endX, endY);
        const safeR = bm.r + BEAM_EXTRA_CLEARANCE_FX + 1_536;
        const safeSq = dSq - safeR * safeR;
        if (safeSq < minSafeSq) minSafeSq = safeSq;
        if (safeSq < softSq) softSq = safeSq;
        if (fxSegmentHitsCircle(x0, y0, x1, y1, endX, endY, bm.r + 512)) {
          minSlack = minInt(minSlack, dSq - (bm.r + 512) * (bm.r + 512));
        }
      }
      for (const hz of hazards) {
        if (hz.softOnly || hz.telegraphTicks < EVADE_HORIZON_TICKS) continue;
        let dSq: number;
        let r: number;
        if (hz.shape === 'rect') {
          const nx = clampInt(endX, hz.x - hz.halfW, hz.x + hz.halfW);
          const ny = clampInt(endY, hz.y - hz.halfH, hz.y + hz.halfH);
          const bx = nx - endX;
          const by = ny - endY;
          dSq = bx * bx + by * by;
          r = hitboxRFx;
        } else {
          const bx = hz.x - endX;
          const by = hz.y - endY;
          dSq = bx * bx + by * by;
          r = hz.r;
        }
        const safeR = r + EVADE_SAFE_CLEARANCE_FX + 1_536;
        const safeSq = dSq - safeR * safeR;
        if (safeSq < minSafeSq) minSafeSq = safeSq;
        if (safeSq < softSq) softSq = safeSq;
      }
    }

    if (dx === desiredDx && dy === desiredDy) desiredSoftSq = softSq;
    const rank = minSafeSq >= 0 ? 0 : minSlack >= 0 ? 1 : 2;
    const bucket = divTrunc(minSafeSq, EVADE_SLACK_BUCKET);
    const bonus = (dx === desiredDx ? 1 : 0) + (dy === desiredDy ? 1 : 0) + (dx === 0 && dy === 0 ? 1 : 0);
    const better =
      rank < bestRank ||
      (rank === bestRank &&
        (rank === 2
          ? bucket > bestBucket || (bucket === bestBucket && bonus > bestBonus)
          : bonus > bestBonus || (bonus === bestBonus && bucket > bestBucket)));
    if (better) {
      bestRank = rank;
      bestBucket = bucket;
      bestBonus = bonus;
      bestMask = directionBits(dx, dy);
      bestSlack = minSlack;
    }
  }
  return { needEvade: desiredSoftSq < 0, doomed: bestSlack < 0, dirMask: bestMask };
}

function enemyOnField(e: EnemySlot): boolean {
  return e.active && e.hpSub > 0 && e.shutterOpen && e.y > -4_096 && e.y < PLAYFIELD_H_FX;
}

function isBossPart(e: EnemySlot): boolean {
  return e.active && e.bossPartId !== null && e.hpSub > 0;
}

function isHardpoint(e: EnemySlot, world: WorldState): boolean {
  return isBossPart(e) && !isBossCoreUid(world.boss, e.uid) && e.shutterOpen;
}

function bossActive(world: WorldState): boolean {
  const boss = world.boss;
  return boss.active && !boss.defeated && !boss.timedOut;
}

function nearestEnemy(
  world: WorldState,
  p: PlayerState,
  filter: (e: EnemySlot) => boolean,
  weight: (e: EnemySlot) => number = () => 1,
): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestD = Number.MAX_SAFE_INTEGER;
  for (const e of world.pools.enemies) {
    if (!filter(e)) continue;
    const d = divTrunc(distSq(e.x, e.y, p.x, p.y), weight(e));
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

function nearestBossPartByX(world: WorldState, p: PlayerState, filter: (e: EnemySlot) => boolean): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestScore = Number.MAX_SAFE_INTEGER;
  for (const e of world.pools.enemies) {
    if (!filter(e)) continue;
    const score = absInt(e.x - p.x) * 4 + (PLAYFIELD_H_FX - e.y);
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}

function catchablePickup(world: WorldState, p: PlayerState): PickupSlot | null {
  let best: PickupSlot | null = null;
  let bestScore = Number.MAX_SAFE_INTEGER;
  for (const pk of world.pools.pickups) {
    if (!pk.active) continue;
    if (pk.kind !== 'power' && pk.kind !== 'retrofit_crate' && pk.kind !== 'bomb') continue;
    if (pk.y < 0 || pk.y > PLAYFIELD_H_FX) continue;
    const score = (pk.kind === 'power' ? 0 : 20_000) + absInt(pk.x - p.x) * 2 + absInt(pk.y - p.y);
    if (score < bestScore) {
      bestScore = score;
      best = pk;
    }
  }
  return best;
}

function pickupIntercept(pk: PickupSlot, minY: number): number {
  return maxInt(minY, pk.y + PICKUP_FALL_FX * PICKUP_INTERCEPT_LEAD_TICKS);
}

const SINE_AMPLITUDE_FX = 7_680;
const SEA_DRIFT_AMPLITUDE_FX = 3_072;
const HOVER_TICKS = 240;
const STRAFE_DURATION_TICKS = 240;

function predictX(p: PlayerState, e: EnemySlot, registry: ContentRegistry): number {
  const shotSpeed = maxInt(1, weaponShotSpeedFx(p, registry));
  const travel = clampInt(divTrunc(p.y - e.y, shotSpeed), 0, 60);
  switch (e.path) {
    case 'sine':
      return e.spawnX + fxMul(fxSin(((e.ageTicks + travel) * 8) & 1023), SINE_AMPLITUDE_FX);
    case 'sea_drift':
      return e.spawnX + fxMul(fxSin(((e.ageTicks + travel) * 4) & 1023), SEA_DRIFT_AMPLITUDE_FX);
    case 'dive':
      return e.x + divTrunc(e.vx * travel, 2);
    case 'rail':
      return e.spawnX;
    default:
      return clampInt(e.x + e.vx * travel, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
  }
}

function ticksLeft(p: PlayerState, e: EnemySlot): number {
  if (e.path === 'hover_then_leave') return maxInt(0, HOVER_TICKS - e.ageTicks) + 20;
  if (e.path === 'strafe_h') return maxInt(0, STRAFE_DURATION_TICKS - e.ageTicks) + 20;
  if (e.vy > 0) return divTrunc(p.y - e.y, e.vy);
  if (e.vy < 0) return divTrunc(e.y + 10_240, -e.vy);
  return Number.MAX_SAFE_INTEGER;
}

/* ------------------------------------------------------------------ */
/* Baseline bot policy (starter MK-I, burst fire, clean boss clear)    */
/* ------------------------------------------------------------------ */

const BASELINE_HOLD_Y_FX = 74_000;
const BASELINE_AIR_STANDOFF_FX = 9_500;
const BASELINE_BOSS_STANDOFF_FX = 13_500;
/**
 * Burst fire: 30 of every 95 ticks on stage and 30 of every 56 ticks on boss — 30 is the LCM
 * of all weapon cooldowns (3t Beam, 5t Flame/Lv4 Spread, 6t Spread), ensuring exact weapon parity.
 */
const BASELINE_STAGE_FIRE_PERIOD_TICKS = 90;
const BASELINE_STAGE_FIRE_ON_TICKS = 60;
const BASELINE_BOSS_FIRE_PERIOD_TICKS = 60;
const BASELINE_BOSS_FIRE_ON_TICKS = 48;
const BASELINE_WEAVE_AMPLITUDE_FX = 1_536;
const BASELINE_PICKUP_REACH_FX = 38_000;
const BASELINE_PICKUP_MIN_Y_FX = 10_000;
/**
 * v0.8 R2.1 (SIM_R2_AUDIT P2-6): Classic stages have deterministic scroll timelines with no early RNG,
 * so a seed-blind bot flies identical trajectories across seeds until the first Refit offer. Varying a
 * small stage-only aim jitter (`±3 px`, above `AIM_DEADZONE_FX = 640`) and baseline burst/weave phase
 * deterministically from `world.runSeed` gives distinct multi-seed Classic samples in the test harness
 * without touching game sim state or boss fights.
 */
const BOT_SEED_JITTER_FX = 768;

function seedStageJitterXFx(world: WorldState, pilot: 0 | 1): number {
  if (!isClassicSectorId(world.timeline.sectorId)) return 0;
  const h = hash32(world.runSeed >>> 0, pilot, 0x626f_7431);
  const ang = (world.tick * 12 + (h & 1023)) & 1023;
  return fxMul(fxSin(ang), BOT_SEED_JITTER_FX);
}

function baselineStageBurstTick(world: WorldState, pilot: 0 | 1): number {
  const offset = isClassicSectorId(world.timeline.sectorId)
    ? hash32(world.runSeed >>> 0, pilot, 0x626f_7432) % BASELINE_STAGE_FIRE_PERIOD_TICKS
    : 0;
  return (world.tick + offset) % BASELINE_STAGE_FIRE_PERIOD_TICKS;
}

function isDropCarrier(e: EnemySlot): boolean {
  return enemyOnField(e) && e.bossPartId === null && e.layer === 'air' && e.guaranteedDrop !== null;
}

function dropCarrierOnField(world: WorldState, p: PlayerState): EnemySlot | null {
  return nearestEnemy(world, p, isDropCarrier);
}

/** Picks an unarmored core if available, otherwise strips hardpoints of the nearest group first. */
function selectBossTarget(world: WorldState, p: PlayerState, preferHardpoints: boolean): EnemySlot | null {
  if (preferHardpoints) {
    let best: EnemySlot | null = null;
    let bestScore = Number.MAX_SAFE_INTEGER;
    for (const e of world.pools.enemies) {
      if (!isHardpoint(e, world)) continue;
      const score = divTrunc(e.hpSub, 1_000) + divTrunc(absInt(e.x - p.x), 2_000);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (best !== null) return best;
  } else {
    const hardpoint = nearestBossPartByX(world, p, (e) => isHardpoint(e, world));
    if (hardpoint !== null) return hardpoint;
  }
  // Prefer an unarmored (`!coreArmoredAtTickStart`) core before an armored core.
  const openCore = nearestBossPartByX(
    world,
    p,
    (e) => isBossPart(e) && isBossCoreUid(world.boss, e.uid) && !e.coreArmoredAtTickStart,
  );
  if (openCore !== null) return openCore;
  return nearestBossPartByX(world, p, (e) => isBossPart(e) && (isBossCoreUid(world.boss, e.uid) || e.shutterOpen));
}

function baselineAim(world: WorldState, p: PlayerState, pilot: 0 | 1, carrier: EnemySlot | null, registry: ContentRegistry): number {
  const boss = bossActive(world);
  if (!boss && carrier === null) {
    const pk = catchablePickup(world, p);
    if (pk !== null && pk.y > BASELINE_PICKUP_MIN_Y_FX && absInt(pk.x - p.x) < BASELINE_PICKUP_REACH_FX) {
      return moveTo(p, pk.x, pickupIntercept(pk, BASELINE_PICKUP_MIN_Y_FX));
    }
  }
  const target = boss
    ? selectBossTarget(world, p, false)
    : carrier ?? nearestEnemy(world, p, enemyOnField);
  if (target === null) {
    const holdX = boss ? divTrunc(PLAYFIELD_W_FX, 2) : clampInt(divTrunc(PLAYFIELD_W_FX, 2) + seedStageJitterXFx(world, pilot), PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
    return moveTo(p, holdX, BASELINE_HOLD_Y_FX);
  }

  const bossLeadTicks = clampInt(divTrunc(maxInt(0, p.y - target.y), maxInt(1, weaponShotSpeedFx(p, registry))), 1, 5);
  let aimX = target.bossPartId !== null ? target.x + world.boss.vx * bossLeadTicks : predictX(p, target, registry);
  if (target.bossPartId !== null && !isBossCoreUid(world.boss, target.uid) && target.y < world.boss.y) {
    aimX += target.x >= world.boss.x ? 1_536 : -1_536;
  }
  if (!boss) {
    aimX += seedStageJitterXFx(world, pilot);
  }
  if (carrier === null && baselineStageBurstTick(world, pilot) >= BASELINE_STAGE_FIRE_ON_TICKS && !boss) {
    const weavePhase = hash32(world.runSeed >>> 0, pilot, 0x626f_7433) & 1023;
    aimX += fxMul(fxSin((world.tick * 24 + weavePhase) & 1023), BASELINE_WEAVE_AMPLITUDE_FX);
  }
  let flameCapY = PLAYER_MAX_Y_FX;
  if (p.weaponId === 'wpn_flame') {
    const tierCap = getWeaponTier(registry.weapons.wpn_flame, p.weaponLevel).hardRangeCapFx ?? 29_440;
    flameCapY = target.y + minInt(tierCap - 6_144, 34_000);
  }
  const holdY =
    target.bossPartId !== null
      ? minInt(flameCapY, maxInt(world.boss.y + BASELINE_BOSS_STANDOFF_FX, target.y + BASELINE_BOSS_STANDOFF_FX))
      : target.layer === 'air'
        ? minInt(flameCapY, maxInt(PLAYER_MIN_Y_FX + 8_192, target.y + BASELINE_AIR_STANDOFF_FX))
        : minInt(flameCapY, BASELINE_HOLD_Y_FX);
  return moveTo(p, clampInt(aimX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(holdY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX), boss ? BOSS_AIM_DEADZONE_FX : AIM_DEADZONE_FX);
}

function baselinePilotInput(world: WorldState, pilot: 0 | 1, registry: ContentRegistry): number {
  const p = world.players[pilot];
  if (!p.active) return 0;
  if (p.status === 'PendingDeathbomb') return p.bombs > 0 ? INPUT_BIT.BOMB : 0;
  if (p.status !== 'Alive') return 0;
  const boss = bossActive(world);
  const carrier = boss ? null : dropCarrierOnField(world, p);
  const firing = boss
    ? world.tick % BASELINE_BOSS_FIRE_PERIOD_TICKS < BASELINE_BOSS_FIRE_ON_TICKS
    : carrier !== null || baselineStageBurstTick(world, pilot) < BASELINE_STAGE_FIRE_ON_TICKS;
  const desired = baselineAim(world, p, pilot, carrier, registry);
  const danger = evaluateDanger(world, p, desired, registry);
  if (danger.doomed && canBomb(p)) return INPUT_BIT.BOMB;
  if (
    danger.doomed &&
    p.weaponId === 'wpn_seeker' &&
    p.activeCooldownTicks === 0 &&
    (p.modules.includes('sys_active_afterburner') || p.modules.includes('sys_active_stasis'))
  ) {
    return INPUT_BIT.ACTIVE | danger.dirMask;
  }
  if (danger.needEvade) return (firing && !danger.doomed ? INPUT_BIT.FIRE : 0) | danger.dirMask;
  return (firing ? INPUT_BIT.FIRE : 0) | desired;
}

/* ------------------------------------------------------------------ */
/* Mastered bot policy (EDF air clear, Full Dismantle, 1 boss bomb)    */
/* ------------------------------------------------------------------ */

const MASTERED_HOLD_Y_FX = 48_000;
const MASTERED_PICKUP_MIN_Y_FX = 12_000;
const MASTERED_PICKUP_LAST_Y_FX = 84_000;
const MASTERED_REGROUP_TICKS = 90;
const MASTERED_REGROUP_X_FX = 34_560;
const MASTERED_FRONT_STANDOFF_FX = 9_500;
const MASTERED_REAR_STANDOFF_FX = 11_500;
const MASTERED_REAR_OUTWARD_OFFSET_FX = 1_200;
const MASTERED_CORE_STANDOFF_FX = 10_600;
const MASTERED_STAGE_DPS_SUB = 16_000;
/** Form 0 re-approach: below this gap to its target the pilot cannot dive back under the mount, so it side-steps
 *  `OUTWARD` clear of the mount and drops `BELOW` it before the normal standpoint resumes. */
const MASTERED_CLOSE_TARGET_GAP_FX = 6_656; // 26 px
const MASTERED_CLOSE_TARGET_OUTWARD_FX = 9_216; // 36 px
const MASTERED_CLOSE_TARGET_BELOW_FX = 11_520; // 45 px

type StageObjective = { readonly enemy: EnemySlot } | { readonly powerPickup: PickupSlot };

function masteredBossStandpoint(world: WorldState, p: PlayerState, part: EnemySlot, registry: ContentRegistry): readonly [number, number] {
  const boss = world.boss;
  const shotSpeed = maxInt(1, weaponShotSpeedFx(p, registry));
  // Opening form of a multi-form boss (the S10 dreadnought): a pilot riding within 26 px below its deck mount —
  // shoved above it by a dodge, or ridden down on by the heaving hull — cannot dive back through the turret, so its
  // upward lane fires into nothing. Side-step 36 px clear of the mount and drop 45 px below it first.
  if (boss.formCount > 1 && boss.formIndex === 0 && p.y - part.y < MASTERED_CLOSE_TARGET_GAP_FX) {
    const outward = part.x >= boss.x ? 1 : -1;
    return [
      clampInt(part.x + outward * MASTERED_CLOSE_TARGET_OUTWARD_FX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX),
      part.y + MASTERED_CLOSE_TARGET_BELOW_FX,
    ];
  }
  if (isBossCoreUid(boss, part.uid)) {
    const travel = divTrunc(MASTERED_CORE_STANDOFF_FX, shotSpeed);
    return [clampInt(part.x + boss.vx * travel, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), part.y + MASTERED_CORE_STANDOFF_FX];
  }
  if (part.y < boss.y) {
    const outward = part.x >= boss.x ? 1 : -1;
    const travel = divTrunc(MASTERED_REAR_STANDOFF_FX, shotSpeed);
    return [
      clampInt(part.x + boss.vx * travel + outward * MASTERED_REAR_OUTWARD_OFFSET_FX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX),
      part.y + MASTERED_REAR_STANDOFF_FX,
    ];
  }
  const travel = divTrunc(MASTERED_FRONT_STANDOFF_FX, shotSpeed);
  return [clampInt(part.x + boss.vx * travel, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), part.y + MASTERED_FRONT_STANDOFF_FX];
}

function bossBombReady(world: WorldState, p: PlayerState, bombsUsedBeforeBoss: number): boolean {
  const boss = world.boss;
  if (p.stats.bombsUsed > bombsUsedBeforeBoss || !bossActive(world) || boss.entryRemainingTicks > 0) return false;
  let alive = 0;
  let minHp = Number.MAX_SAFE_INTEGER;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (!isHardpoint(slot, world)) continue;
    alive += 1;
    minHp = minInt(minHp, slot.hpSub);
  }
  // `bombDamageCapSub` is the live shared Smart Bomb budget `spawnBoss` derived from the boss def (stage × Arcade-Pure scaled).
  return alive === 2 && minHp > divTrunc(boss.bombDamageCapSub, 2);
}

function masteredStageObjective(world: WorldState, p: PlayerState, registry: ContentRegistry): StageObjective | null {
  let best: StageObjective | null = null;
  let bestBucket = Number.MAX_SAFE_INTEGER;
  let bestKey = Number.MAX_SAFE_INTEGER;
  const speed = maxInt(1, effectiveMoveSpeedFx(p));
  const consider = (objective: StageObjective, cost: number, deadline: number, carrier: boolean): void => {
    if (deadline <= 0) return;
    const bucket = cost <= deadline || (carrier && divTrunc(cost, 4) <= deadline) ? 0 : 1;
    const key = carrier ? divTrunc(deadline, 4) : deadline;
    const ordered = bucket === 0 ? key : -(deadline - cost);
    if (bucket < bestBucket || (bucket === bestBucket && ordered < bestKey)) {
      bestBucket = bucket;
      bestKey = ordered;
      best = objective;
    }
  };
  const shotSpeed = maxInt(1, weaponShotSpeedFx(p, registry));
  for (const e of world.pools.enemies) {
    if (!enemyOnField(e) || e.bossPartId !== null || e.layer !== 'air') continue;
    const cost =
      divTrunc(absInt(e.x - p.x), speed) +
      divTrunc(absInt(p.y - e.y), shotSpeed) +
      divTrunc(e.hpSub * TICK_HZ, MASTERED_STAGE_DPS_SUB);
    consider({ enemy: e }, cost, ticksLeft(p, e), e.guaranteedDrop !== null);
  }
  for (const pk of world.pools.pickups) {
    if (!pk.active || pk.kind !== 'power' || pk.y < 0 || pk.y > MASTERED_PICKUP_LAST_Y_FX) continue;
    consider(
      { powerPickup: pk },
      divTrunc(absInt(pk.x - p.x), speed),
      divTrunc(MASTERED_PICKUP_LAST_Y_FX - pk.y, PICKUP_FALL_FX),
      false,
    );
  }
  if (best !== null) return best;
  let any: EnemySlot | null = null;
  let anyScore = Number.MAX_SAFE_INTEGER;
  for (const e of world.pools.enemies) {
    if (!enemyOnField(e) || e.bossPartId !== null || e.layer !== 'air') continue;
    const d = distSq(e.x, e.y, p.x, p.y);
    if (d < anyScore) {
      anyScore = d;
      any = e;
    }
  }
  return any === null ? null : { enemy: any };
}

/** Fixed set pieces end on a timer; resolved through the registry so Classic stages regroup too. */
function regrouping(world: WorldState, registry: ContentRegistry): boolean {
  const t = world.timeline;
  if (t.segmentKind !== 'fixed_set_piece') return false;
  const seg = resolveSectorDef(registry, t.sectorId).segments[t.segmentIndex];
  return seg !== undefined && seg.kind === 'fixed_set_piece' && t.segmentTick >= seg.durationTicks - MASTERED_REGROUP_TICKS;
}

function masteredAim(world: WorldState, p: PlayerState, pilot: 0 | 1, registry: ContentRegistry): number {
  if (bossActive(world)) {
    // In 2P co-op, P2 prefers right-side hardpoints/cores while P1 prefers left-side so both hulls melt in parallel!
    let part: EnemySlot | null = null;
    if (world.mode === 'coop' && pilot === 1) {
      let bestScore = Number.MAX_SAFE_INTEGER;
      for (const e of world.pools.enemies) {
        if (!isHardpoint(e, world)) continue;
        const rightBias = e.x >= world.boss.x ? 0 : 12_000;
        const score = rightBias + divTrunc(e.hpSub, 1_000);
        if (score < bestScore) {
          bestScore = score;
          part = e;
        }
      }
      if (part === null) {
        part =
          nearestBossPartByX(world, p, (e) => isBossPart(e) && isBossCoreUid(world.boss, e.uid) && !e.coreArmoredAtTickStart) ??
          nearestBossPartByX(world, p, (e) => isBossPart(e) && (isBossCoreUid(world.boss, e.uid) || e.shutterOpen));
      }
    } else {
      part = selectBossTarget(world, p, true);
    }
    if (part === null) return 0;
    const [tx, ty] = masteredBossStandpoint(world, p, part, registry);
    return moveTo(p, tx, ty, BOSS_AIM_DEADZONE_FX);
  }
  const jitterX = seedStageJitterXFx(world, pilot);
  const objective = masteredStageObjective(world, p, registry);
  if (objective !== null) {
    if ('powerPickup' in objective) {
      const pk = objective.powerPickup;
      return moveTo(p, pk.x, pk.y > MASTERED_HOLD_Y_FX ? pickupIntercept(pk, MASTERED_PICKUP_MIN_Y_FX) : MASTERED_HOLD_Y_FX);
    }
    return moveTo(p, clampInt(predictX(p, objective.enemy, registry) + jitterX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), MASTERED_HOLD_Y_FX);
  }
  if (regrouping(world, registry)) {
    return moveTo(p, clampInt(MASTERED_REGROUP_X_FX + jitterX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), MASTERED_HOLD_Y_FX);
  }
  const pk = catchablePickup(world, p);
  if (pk !== null) return moveTo(p, pk.x, pickupIntercept(pk, MASTERED_PICKUP_MIN_Y_FX));
  const ground = nearestEnemy(world, p, enemyOnField);
  if (ground !== null) {
    return moveTo(p, clampInt(predictX(p, ground, registry) + jitterX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), MASTERED_HOLD_Y_FX);
  }
  return moveTo(p, clampInt(MASTERED_REGROUP_X_FX + jitterX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), MASTERED_HOLD_Y_FX);
}

function masteredPilotInput(world: WorldState, pilot: 0 | 1, bombsUsedBeforeBoss: number, registry: ContentRegistry): number {
  const p = world.players[pilot];
  if (!p.active) return 0;
  if (p.status === 'PendingDeathbomb') return p.bombs > 0 ? INPUT_BIT.BOMB : 0;
  if (p.status !== 'Alive') return 0;
  const desired = masteredAim(world, p, pilot, registry);
  const danger = evaluateDanger(world, p, desired, registry);
  if (canBomb(p) && (danger.doomed || bossBombReady(world, p, bombsUsedBeforeBoss))) return INPUT_BIT.BOMB;
  if (danger.needEvade) return INPUT_BIT.FIRE | danger.dirMask;
  return INPUT_BIT.FIRE | desired;
}

/* ------------------------------------------------------------------ */
/* Public runner                                                       */
/* ------------------------------------------------------------------ */

/**
 * One pilot's input mask as a pure function of world state (same world, same mask). `registry`
 * feeds the aim heuristics (weapon shot speed, boss hull box, set-piece regroup timer) and defaults
 * to `CONTENT_REGISTRY`; pass the registry the world plays against when it differs.
 */
export function campaignBotInput(
  style: CampaignBotStyle,
  world: WorldState,
  pilot: 0 | 1 = 0,
  bombsUsedBeforeBoss = 0,
  registry: ContentRegistry = CONTENT_REGISTRY,
): number {
  return style === 'baseline'
    ? baselinePilotInput(world, pilot, registry)
    : masteredPilotInput(world, pilot, bombsUsedBeforeBoss, registry);
}

export function runCampaignBot(opts: CampaignRunOptions): CampaignRunResult {
  const registry = opts.registry ?? CONTENT_REGISTRY;
  const world = createCampaignWorld(opts);
  const startSectorIndex = world.timeline.sectorIndex;
  const maxSectorIndex = opts.maxSectorIndex ?? startSectorIndex;
  const maxTicks = opts.maxTicks ?? (maxSectorIndex - startSectorIndex + 1) * 20_000;
  const stepOpts: StepOptions = { maxSectorIndex };
  const draftCommands: DraftCommand[] = [];
  const sectors: SectorRunTelemetry[] = [];

  let currentSectorId: CampaignSectorId = world.timeline.sectorId;
  let currentSectorIndex = world.timeline.sectorIndex;
  let currentSectorStartTick = 0;
  let currentBossSpawnTick = -1;
  let bombsUsedBeforeBoss: [number, number] = [0, 0];
  let lastBossDefeated = false;
  let lastBossTimedOut = false;
  let lastFullDismantled = false;
  let lastDestroyedHardpoints = 0;
  let lastTotalHardpoints = 0;
  let bossHitStopTicks = 0;

  while (world.tick < maxTicks) {
    // Auto-resolve any open Refit Bay (both P1 and P2 in co-op: Overhaul → Module → SWAP, pick 0).
    if (world.phase === 'RefitOffer' && world.refitOffer.active) {
      const applied = pickRefitOfferForBot(world, registry);
      if (applied.length === 0) break;
      draftCommands.push(...applied);
      continue;
    }
    if (world.phase !== 'Playing') break;

    const p1Mask = campaignBotInput(opts.style, world, 0, bombsUsedBeforeBoss[0], registry);
    const p2Mask = world.mode === 'coop' ? campaignBotInput(opts.style, world, 1, bombsUsedBeforeBoss[1], registry) : 0;
    const prevSectorIndex = world.timeline.sectorIndex;
    const frozenStep = world.hitStopTicks > 0;
    stepWorld(world, p1Mask, p2Mask, registry, stepOpts);
    if (frozenStep && currentBossSpawnTick >= 0) bossHitStopTicks += 1;
    // Banked Score once `advanceSector` (inside the step) paid the clear bonuses for the sector being left.
    const scoreAtHandoff = world.economy.score;

    if (currentBossSpawnTick < 0 && world.boss.active) {
      currentBossSpawnTick = world.tick;
      bombsUsedBeforeBoss = [world.players[0].stats.bombsUsed, world.players[1].stats.bombsUsed];
    }
    if (world.boss.defeated || world.boss.timedOut) {
      lastBossDefeated = world.boss.defeated;
      lastBossTimedOut = world.boss.timedOut;
      lastFullDismantled = world.boss.fullDismantled;
      lastDestroyedHardpoints = world.boss.destroyedHardpoints;
      lastTotalHardpoints = world.boss.totalHardpoints;
    }

    if (world.timeline.sectorIndex !== prevSectorIndex) {
      const stageTicks = currentBossSpawnTick >= 0 ? currentBossSpawnTick - currentSectorStartTick : world.tick - currentSectorStartTick;
      const clearTicks = world.tick - currentSectorStartTick;
      sectors.push({
        sectorId: currentSectorId,
        sectorIndex: currentSectorIndex,
        startTick: currentSectorStartTick,
        endTick: world.tick,
        clearTicks,
        stageTicks,
        bossTicks: clearTicks - stageTicks,
        bossHitStopTicks,
        bossDefeated: lastBossDefeated,
        bossTimedOut: lastBossTimedOut,
        fullDismantled: lastFullDismantled,
        destroyedHardpoints: lastDestroyedHardpoints,
        totalHardpoints: lastTotalHardpoints,
        scoreAtEnd: scoreAtHandoff,
      });
      currentSectorId = world.timeline.sectorId;
      currentSectorIndex = world.timeline.sectorIndex;
      currentSectorStartTick = world.tick;
      currentBossSpawnTick = -1;
      bossHitStopTicks = 0;
      lastBossDefeated = false;
      lastBossTimedOut = false;
      lastFullDismantled = false;
      lastDestroyedHardpoints = 0;
      lastTotalHardpoints = 0;
    }
  }

  // Record final sector telemetry.
  const finalStageTicks =
    currentBossSpawnTick >= 0 ? currentBossSpawnTick - currentSectorStartTick : world.tick - currentSectorStartTick;
  const finalClearTicks = world.tick - currentSectorStartTick;
  sectors.push({
    sectorId: currentSectorId,
    sectorIndex: currentSectorIndex,
    startTick: currentSectorStartTick,
    endTick: world.tick,
    clearTicks: finalClearTicks,
    stageTicks: finalStageTicks,
    bossTicks: finalClearTicks - finalStageTicks,
    bossHitStopTicks,
    bossDefeated: lastBossDefeated || world.boss.defeated,
    bossTimedOut: lastBossTimedOut || world.boss.timedOut,
    fullDismantled: lastFullDismantled || world.boss.fullDismantled,
    destroyedHardpoints: lastDestroyedHardpoints || world.boss.destroyedHardpoints,
    totalHardpoints: lastTotalHardpoints || world.boss.totalHardpoints,
    scoreAtEnd: world.economy.score,
  });

  const firstStage = sectors[0]?.stageTicks ?? 0;
  return {
    world,
    clearTicks: world.tick,
    stageTicks: firstStage,
    bossTicks: world.tick - firstStage,
    stateHash: computeStateHash(world),
    totalShatters: world.players[0].stats.shatters + world.players[1].stats.shatters,
    sectors,
    draftCommands,
  };
}

export const GOLDEN_SECTOR_SEEDS: Readonly<Record<SectorId, number>> = {
  sec_1_emerald_foothills: 20261001,
  sec_2_azure_armada: 20261002,
  sec_3_foundry_rail: 20261003,
  sec_4_scorched_dune: 20261004,
  sec_5_frostbound_perimeter: 20261005,
  sec_6_sky_citadel: 20261006,
  sec_7_volcanic_caldera: 20261007,
  sec_8_tempest_trench: 20261008,
  sec_9_iron_bastion: 20261009,
  sec_10_apex_overlord: 20261010,
};

/**
 * Golden Re-Freeze #2 (v0.7 Phase 4D balance lock), re-pinned for v0.8 §8 R1, R2, R2.1, R2.2 (wave 11 f3),
 * Wave 12 Core S1 opening softening (2026-12-09: `CONTENT_HASH 530_493_003 -> 533_349_437`; S2–S6 proved
 * 100% byte-identical in gameplay state once `world.contentHash` is factored out), and the v0.9 balance pass
 * (b1 single re-freeze, `CONTENT_HASH 533_349_437 -> 111_645_795`: e3 Core HP re-curve changes S2–S6 gameplay
 * state; S1 is byte-identical in gameplay state once `world.contentHash` is factored out), then v0.9 c1
 * (`CONTENT_HASH 111_645_795 -> 3_844_398_744`: Fire Shark flamer re-cut, Classic boss HP, Shrike Lv1 chevrons 44 -> 34 Ang.
 * The bot flies Spread from Lv1, so all six sectors move in gameplay state; with only the Shrike Lv1 change reverted
 * they are byte-identical to b1 once `world.contentHash` is factored out), then v0.9 f1 (`CONTENT_HASH -> 1_206_417_745`:
 * all six sectors move in gameplay state from the Shrike Lv2 centre 680 -> 700 / outer 620 -> 630 alone — with that
 * reverted they are byte-identical to c1; Hydra and the Wasp boss multiplier never enter the Spread-bot window), then
 * v0.9 g1 (`CONTENT_HASH -> 4_176_859_040`: 8-Module cadence, Module buffs, C10 quad turret; all six sectors are
 * byte-identical in gameplay state to f1 once `world.contentHash` is factored out — no Module is installed and no
 * Zeppelin drop lands inside the 1,000-tick Spread-bot window):
 * per-sector golden `finalStateHash` values (1,000 ticks, `mastered` Spread bot, `GOLDEN_SECTOR_SEEDS`).
 * Asserted across Node, Chromium, and Firefox so any cross-engine determinism drift fails immediately
 * even if all engines drift identically.
 */
export const GOLDEN_SECTOR_HASHES: Readonly<Record<SectorId, number>> = {
  sec_1_emerald_foothills: 0x2188d52c,
  sec_2_azure_armada: 0xda92361e,
  sec_3_foundry_rail: 0x81bc7764,
  sec_4_scorched_dune: 0x0ca4f95b,
  sec_5_frostbound_perimeter: 0x128aff7f,
  sec_6_sky_citadel: 0xbf509509,
  sec_7_volcanic_caldera: 0x11a26f39,
  sec_8_tempest_trench: 0xc0d741b9,
  sec_9_iron_bastion: 0x7f9ec133,
  sec_10_apex_overlord: 0x2fb7ea96,
};

/** Per-stage golden replay seeds for the built-in Classic 10-Stage campaign. */
export const GOLDEN_CLASSIC_STAGE_SEEDS: Readonly<Record<ClassicSectorId, number>> = {
  classic_s1: 20261101,
  classic_s2: 20261102,
  classic_s3: 20261103,
  classic_s4: 20261104,
  classic_s5: 20261105,
  classic_s6: 20261106,
  classic_s7: 20261107,
  classic_s8: 20261108,
  classic_s9: 20261109,
  classic_s10: 20261110,
};

/**
 * Golden Re-Freeze #2 (v0.7 Phase 4D balance lock), re-pinned for v0.8 §8 R1, R2, R2.1, R2.2 (wave 11 f3),
 * Wave 12 Core S1 opening softening (2026-12-09: `CONTENT_HASH 530_493_003 -> 533_349_437`; all 10 Classic
 * stages proved 100% byte-identical in gameplay state once `world.contentHash` is factored out), and the v0.9
 * balance pass (b1 single re-freeze, `CONTENT_HASH -> 111_645_795`; all 10 Classic stages again byte-identical in
 * gameplay state once `world.contentHash` is factored out — the b1 boss buff lies beyond the 1,000-tick window),
 * then v0.9 c1 (`CONTENT_HASH -> 3_844_398_744`; all 10 stages move in gameplay state from the Shrike Lv1 chevrons
 * 44 -> 34 Ang alone — with that change reverted they are byte-identical to b1; the c1 boss HP lies beyond the window),
 * then v0.9 f1 (`CONTENT_HASH -> 1_206_417_745`; C1/C6/C7/C9 move in gameplay state from the Shrike Lv2 change alone,
 * C2–C5/C8/C10 only through `world.contentHash`; with Shrike Lv2 reverted all 10 are byte-identical to c1), then v0.9 g1
 * (`CONTENT_HASH -> 4_176_859_040`: 8-Module cadence, Module buffs, C10 quad turret + HP; all 10 stages byte-identical
 * in gameplay state to f1 once `world.contentHash` is factored out — the changes lie beyond the 1,000-tick window):
 * per-stage golden `finalStateHash` values for all 10 Classic stages (1,000 ticks,
 * `mastered` Spread bot with seed-derived Classic stage jitter, `GOLDEN_CLASSIC_STAGE_SEEDS`).
 */
export const GOLDEN_CLASSIC_STAGE_HASHES: Readonly<Record<ClassicSectorId, number>> = {
  classic_s1: 0x1f38050c,
  classic_s2: 0xe567d0df,
  classic_s3: 0xd1344743,
  classic_s4: 0x46b95e30,
  classic_s5: 0xf73cdf98,
  classic_s6: 0x94e9a8e4,
  classic_s7: 0xc18de30a,
  classic_s8: 0x70137485,
  classic_s9: 0xb636f21b,
  classic_s10: 0x2f7658e1,
};

/** Golden replay seed for any Core sector or Classic stage. */
export function goldenReplaySeedFor(sectorId: CampaignSectorId): number {
  return isClassicSectorId(sectorId) ? GOLDEN_CLASSIC_STAGE_SEEDS[sectorId] : GOLDEN_SECTOR_SEEDS[sectorId as SectorId];
}

export interface SectorGoldenReplayOptions {
  readonly seed?: number;
  readonly ticks?: number;
  readonly weaponId?: WeaponId;
  readonly style?: CampaignBotStyle;
}

const GOLDEN_CHECKPOINT_INTERVAL_TICKS = 300;

/**
 * Generates a deterministic single-sector (Core sector or Classic stage) `ReplayFileV4` (default 1,000 ticks exercising stage
 * waves & combat) for cross-engine Node vs. Chromium/Firefox bit-identical verification. The
 * launch spec in the header is the exact one the world was built from, so `buildWorldFromLaunchSpec`
 * rebuilds the identical tick-0 world for `verifyReplay`.
 */
export function generateSectorGoldenReplay(
  sectorId: CampaignSectorId,
  opts: SectorGoldenReplayOptions = {},
): ReplayFileV4 {
  const seed = (opts.seed ?? goldenReplaySeedFor(sectorId)) >>> 0;
  const ticks = opts.ticks ?? 1_000;
  const style: CampaignBotStyle = opts.style ?? 'mastered';
  const weaponId: WeaponId = opts.weaponId ?? 'wpn_spread';
  const sectorIndex = campaignSectorIndexOf(CONTENT_REGISTRY, sectorId);
  const init = createV07WorldInit({ seed, sectorId, weapons: [weaponId, null], maxSectorIndex: sectorIndex });
  const world = createWorldFromV07Init(init);
  const recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(launchSpecFromWorldInit(init), CONTENT_HASH));
  const stepOpts: StepOptions = { maxSectorIndex: sectorIndex };
  let lastCheckpointTick = -1;
  let bombsUsedBeforeBoss = 0;
  let sawBoss = false;

  for (;;) {
    if (world.phase === 'RefitOffer' && world.refitOffer.active) {
      const applied = pickRefitOfferForBot(world);
      if (applied.length === 0) break;
      for (const cmd of applied) recorder.recordDraftCommand(cmd);
      continue;
    }
    if (world.tick % GOLDEN_CHECKPOINT_INTERVAL_TICKS === 0 && world.tick !== lastCheckpointTick) {
      lastCheckpointTick = world.tick;
      recorder.recordCheckpoint(world.tick, computeStateHash(world));
    }
    if (world.phase !== 'Playing' || world.tick >= ticks) break;
    const mask = campaignBotInput(style, world, 0, bombsUsedBeforeBoss);
    recorder.recordTick(mask, 0);
    stepWorld(world, mask, 0, CONTENT_REGISTRY, stepOpts);
    if (!sawBoss && world.boss.active) {
      sawBoss = true;
      bombsUsedBeforeBoss = world.players[0].stats.bombsUsed;
    }
  }

  return recorder.finalize(computeStateHash(world));
}

export function generateSectorGoldenReplayJson(
  sectorId: CampaignSectorId,
  opts: SectorGoldenReplayOptions = {},
): string {
  return encodeReplayJson(generateSectorGoldenReplay(sectorId, opts));
}
