/**
 * Fire Sharker — deterministic headless Sector 1 AI drivers (test fixtures).
 *
 * Both bots are pure-integer policies over the v0.7 `WorldState` (no `Math.random`, no clock):
 * the same seed always yields the same input stream, the same checkpoint hashes and the
 * same `finalStateHash`. They drive the canonical `stepWorld` pipeline only, so a
 * recorded `ReplayFileV4` re-verifies bit-identically in Node and in every browser engine.
 * Hitbox / speed reads go through the per-pilot `combatStats` accessors, and the Refit Bay
 * resolves through the shared campaign bot picker (`refitPickCommandFor` / `pickRefitOfferForBot`).
 */
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { ContentRegistry, SectorId, WeaponId } from '@content/types';
import { resolveSectorDef } from '@content/types';
import type { DraftCommand, LaunchRunSpecV4 } from '@content/v07SimTypes';
import {
  BOSS_RESERVED_SLOTS,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_Y_FX,
  PLAYFIELD_H_FX,
  TICK_HZ,
  PLAYFIELD_W_FX,
} from '@sim/constants';
import { absInt, clampInt, divTrunc, fxMul, fxSin, FX_INV_SQRT2, maxInt, minInt } from '@sim/math/fixed';
import {
  buildWorldFromLaunchSpec,
  encodeReplayJson,
  ReplayRecorder,
  replayHeaderFromLaunchSpec,
  type ReplayDraftFn,
  type ReplayFileV4,
  type ReplayHeader,
  type ReplayStepFn,
  type ReplayWorldFn,
} from '@sim/replay';
import { stepWorld, type StepOptions } from '@sim/step';
import { PLAYER_BOUNDS, resolvePlayerBounds } from '@sim/systems/movement';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import type { EnemySlot, PickupSlot } from '@sim/state/pools';
import { effectiveMoveSpeedFx, pilotHitboxRadiusFx } from '@sim/state/pilotStats';
import { computeStateHash, INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import { applyDraftCommandToWorld } from '@sim/systems/progression';
import {
  createV07WorldInit,
  launchSpecFromWorldInit,
  refitPickCommandFor,
} from './campaignBots';

/* ------------------------------------------------------------------ */
/* Public contract                                                     */
/* ------------------------------------------------------------------ */

export type Sector1BotStyle = 'baseline' | 'mastered' | 'lowHold';

export const SECTOR1_ID: SectorId = 'sec_1_emerald_foothills';
export const GOLDEN_REPLAY_SEED = 20260101;
/** Sector 1 only: `advanceSector` banks rewards and flips to `Victory` instead of loading Sector 2. */
export const SECTOR1_ONLY_STEP_OPTS: StepOptions = { maxSectorIndex: 0 };

export interface Sector1BotResult {
  readonly world: WorldState;
  readonly replay: ReplayFileV4;
  /** Tick the sortie reached `Victory` (includes the 120t sector-clear grace). */
  readonly clearTicks: number;
  /** Tick Boss Colossus spawned, i.e. the stage time before the boss. */
  readonly stageTicks: number;
  /** `clearTicks - stageTicks`: boss entry + fight + grace. */
  readonly bossTicks: number;
  readonly stateHash: number;
  /** Final banked Score (`economy.score`). */
  readonly score: number;
}

const CHECKPOINT_INTERVAL_TICKS = 300;
const MAX_SORTIE_TICKS = 20_000;

/* ------------------------------------------------------------------ */
/* World + replay plumbing                                             */
/* ------------------------------------------------------------------ */

/** Frozen solo Sector 1 launch spec (Lv 1 `weaponId`, zero Doctrine Kits / snapshots); the single source for the world and the replay header. */
function sector1LaunchSpec(seed: number, weaponId: WeaponId): LaunchRunSpecV4 {
  return launchSpecFromWorldInit(createV07WorldInit({ seed, sectorId: SECTOR1_ID, weapons: [weaponId, null] }));
}

/** Fresh Sector 1 sortie through the canonical `buildWorldFromLaunchSpec` (same path as replay reconstruction). */
export function createSector1World(seed: number, weaponId: WeaponId = 'wpn_spread'): WorldState {
  return buildWorldFromLaunchSpec(sector1LaunchSpec(seed, weaponId), CONTENT_REGISTRY);
}

/** Rebuilds the world a replay header describes (fresh run, tick 0) from its frozen `launchSpec`. */
export function createWorldFromReplayHeader(header: ReplayHeader): WorldState {
  return buildWorldFromLaunchSpec(header.launchSpec, CONTENT_REGISTRY, header.contentHash);
}

export const sector1ReplayStepFn: ReplayStepFn = (world, p1Mask, p2Mask) => {
  stepWorld(world, p1Mask, p2Mask, CONTENT_REGISTRY, SECTOR1_ONLY_STEP_OPTS);
};

export const sector1ReplayWorldFn: ReplayWorldFn = (replay) => createWorldFromReplayHeader(replay);

export const sector1ReplayDraftFn: ReplayDraftFn = (world, cmd) =>
  applyDraftCommandToWorld(world, cmd, CONTENT_REGISTRY);

/**
 * Resolves P1's next pending Refit Bay step with the deterministic bot pick (Overhaul / Module
 * `pick_0`, inline SWAP `swap_0`); returns the applied command so callers can record it, or `null`.
 */
export function resolveRefitOfferForBot(world: WorldState, registry: ContentRegistry = CONTENT_REGISTRY): DraftCommand | null {
  const cmd = refitPickCommandFor(world, 0);
  return cmd !== null && applyDraftCommandToWorld(world, cmd, registry) ? cmd : null;
}

/* ------------------------------------------------------------------ */
/* Driver                                                              */
/* ------------------------------------------------------------------ */

export class Sector1BotDriver {
  readonly style: Sector1BotStyle;
  readonly world: WorldState;
  readonly recorder: ReplayRecorder;
  private bossSpawnTick = -1;
  private lastCheckpointTick = -1;

  constructor(style: Sector1BotStyle, seed: number, weaponId: WeaponId = 'wpn_spread') {
    this.style = style;
    const spec = sector1LaunchSpec(seed, weaponId);
    this.world = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY);
    this.recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
  }

  /** Input mask the bot presses this tick (see `sector1BotInput`). */
  nextInput(): number {
    return sector1BotInput(this.style, this.world);
  }

  /** Records + applies the next pending Refit Bay command while a bay is open. Returns true when applied. */
  resolveOffer(): boolean {
    const cmd = resolveRefitOfferForBot(this.world);
    if (cmd === null) return false;
    this.recorder.recordDraftCommand(cmd);
    return true;
  }

  /** Records the checkpoint hash on every 300t boundary (idempotent per tick). */
  recordCheckpointDue(): void {
    const tick = this.world.tick;
    if (tick % CHECKPOINT_INTERVAL_TICKS !== 0 || tick === this.lastCheckpointTick) return;
    this.lastCheckpointTick = tick;
    this.recorder.recordCheckpoint(tick, computeStateHash(this.world));
  }

  /** Advances exactly one tick while `phase === 'Playing'`; no-ops in frozen phases. */
  step(): void {
    if (this.world.phase !== 'Playing') return;
    const mask = this.nextInput();
    this.recorder.recordTick(mask, 0);
    stepWorld(this.world, mask, 0, CONTENT_REGISTRY, SECTOR1_ONLY_STEP_OPTS);
    if (this.bossSpawnTick < 0 && this.world.boss.active) this.bossSpawnTick = this.world.tick;
  }

  /** Runs until `Victory` / `GameOver` (or `maxTicks`), resolving Refit Bays with the deterministic bot pick. */
  run(maxTicks: number = MAX_SORTIE_TICKS): Sector1BotResult {
    for (;;) {
      this.resolveOffer();
      this.recordCheckpointDue();
      if (this.world.phase !== 'Playing' || this.world.tick >= maxTicks) break;
      this.step();
    }
    const stateHash = computeStateHash(this.world);
    const clearTicks = this.world.tick;
    const stageTicks = maxInt(0, this.bossSpawnTick);
    return {
      world: this.world,
      replay: this.recorder.finalize(stateHash),
      clearTicks,
      stageTicks,
      bossTicks: clearTicks - stageTicks,
      stateHash,
      score: this.world.economy.score,
    };
  }
}

/** The bot policy as a pure function of world state: same world, same mask, no hidden state. */
export function sector1BotInput(style: Sector1BotStyle, world: WorldState): number {
  if (style === 'baseline') return baselineInput(world);
  if (style === 'lowHold') return lowHoldInput(world);
  return masteredInput(world);
}

export function runBaselineBot(seed: number, weaponId: WeaponId = 'wpn_spread'): Sector1BotResult {
  return new Sector1BotDriver('baseline', seed, weaponId).run();
}

export function runMasteredBot(seed: number, weaponId: WeaponId = 'wpn_spread'): Sector1BotResult {
  return new Sector1BotDriver('mastered', seed, weaponId).run();
}

export function runLowHoldBot(seed: number, weaponId: WeaponId = 'wpn_spread'): Sector1BotResult {
  return new Sector1BotDriver('lowHold', seed, weaponId).run();
}

/** Compact golden Sector 1 clear (mastered bot) for cross-engine `finalStateHash` parity checks. */
export function generateGoldenReplayJson(seed: number = GOLDEN_REPLAY_SEED): string {
  return encodeReplayJson(runMasteredBot(seed).replay);
}

/* ------------------------------------------------------------------ */
/* Shared policy helpers (pure integer)                                */
/* ------------------------------------------------------------------ */

const SHOT_SPEED_FX = 2048;

function weaponShotSpeedFx(p: PlayerState): number {
  const tier = CONTENT_REGISTRY.weapons[p.weaponId].tiers[p.weaponLevel - 1];
  return tier?.emitters[0]?.speedFx ?? SHOT_SPEED_FX;
}
const AIM_DEADZONE_FX = 640;
/** Boss standpoints need sub-tick alignment so the inner pellet pair lands too. */
const BOSS_AIM_DEADZONE_FX = 320;
const PICKUP_FALL_FX = 160;
const PICKUP_INTERCEPT_LEAD_TICKS = 6;

/**
 * Dodge: the next `EVADE_HORIZON_TICKS` are projected for every 8-way steering choice
 * (player speed vs. linear bullet / air-body motion). The aim steering is kept while its
 * worst projected clearance stays above `EVADE_SOFT_CLEARANCE_FX`; otherwise the steering
 * closest to the aim among the safe ones (>= `EVADE_SAFE_CLEARANCE_FX`), then among the
 * merely-grazing ones, and only steerings that would be hit are ranked by pure safety.
 */
const EVADE_HORIZON_TICKS = 14;
const EVADE_SOFT_CLEARANCE_FX = 512;
const EVADE_SAFE_CLEARANCE_FX = 1_024;
const EVADE_SCAN_RANGE_FX = 18_000;
const EVADE_SLACK_BUCKET = 262_144;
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
  /** The aim direction gets closer than `EVADE_SOFT_CLEARANCE_FX` to something. */
  readonly needEvade: boolean;
  /** Even the best steering gets hit inside the horizon. */
  readonly doomed: boolean;
  readonly dirMask: number;
}

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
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
  return (dirX < 0 ? INPUT_BIT.LEFT : 0) | (dirX > 0 ? INPUT_BIT.RIGHT : 0) | (dirY < 0 ? INPUT_BIT.UP : 0) | (dirY > 0 ? INPUT_BIT.DOWN : 0);
}

function canBomb(p: PlayerState): boolean {
  return p.bombs > 0 && !p.bombHolding && p.status === 'Alive';
}

function evaluateDanger(world: WorldState, p: PlayerState, desiredMask: number, minYFx: number = PLAYER_MIN_Y_FX): Danger {
  // Per-pilot resolved chassis hitbox (`combatStats.hitboxRadiusFx`): every obstacle radius below is centred on it.
  const hitboxRFx = pilotHitboxRadiusFx(p);
  // v0.8 R1: the pilot's own screen clamp (sized to its drawn hull), exactly as the sim applies it.
  resolvePlayerBounds(WEAPON_PLANES[p.weaponId]);
  const boundMinX = PLAYER_BOUNDS.minXFx;
  const boundMaxX = PLAYER_BOUNDS.maxXFx;
  const boundMinY = maxInt(minYFx, PLAYER_BOUNDS.minYFx);
  const boundMaxY = PLAYER_BOUNDS.maxYFx;
  // Flat obstacle rows: x, y, vx, vy, combined hit radius.
  const obs: number[] = [];
  for (const b of world.pools.enemyBullets) {
    if (!b.active || b.telegraphTicks > 0) continue;
    if (absInt(b.x - p.x) > EVADE_SCAN_RANGE_FX || absInt(b.y - p.y) > EVADE_SCAN_RANGE_FX) continue;
    obs.push(b.x, b.y, b.vx, b.vy, hitboxRFx + b.radiusFx);
  }
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.layer !== 'air') continue;
    if (absInt(e.x - p.x) > EVADE_SCAN_RANGE_FX || absInt(e.y - p.y) > EVADE_SCAN_RANGE_FX) continue;
    obs.push(e.x, e.y, e.vx, e.vy, hitboxRFx + e.bodyRadiusFx);
  }
  const mortars: number[] = [];
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== 'mortar_zone') continue;
    if (h.telegraphTicks > EVADE_HORIZON_TICKS) continue;
    if (h.telegraphTicks === 0 && h.remainingTicks < h.tickInterval) continue;
    if (absInt(h.x - p.x) > EVADE_SCAN_RANGE_FX || absInt(h.y - p.y) > EVADE_SCAN_RANGE_FX) continue;
    mortars.push(h.x, h.y, hitboxRFx + h.radiusFx, maxInt(1, h.telegraphTicks));
  }
  if ((obs.length === 0 && mortars.length === 0) || p.iFrames >= EVADE_HORIZON_TICKS) {
    return { needEvade: false, doomed: false, dirMask: 0 };
  }

  const speed = effectiveMoveSpeedFx(p);
  const diag = fxMul(FX_INV_SQRT2, speed);
  const desiredDx = (desiredMask & INPUT_BIT.LEFT) !== 0 ? -1 : (desiredMask & INPUT_BIT.RIGHT) !== 0 ? 1 : 0;
  const desiredDy = (desiredMask & INPUT_BIT.UP) !== 0 ? -1 : (desiredMask & INPUT_BIT.DOWN) !== 0 ? 1 : 0;
  // Among equally safe steerings the one closest to the aim wins; only steerings that get
  // hit are ranked by pure safety.
  let bestRank = Number.MAX_SAFE_INTEGER;
  let bestBucket = Number.MIN_SAFE_INTEGER;
  let bestBonus = -1;
  let bestMask = 0;
  let bestSlack = Number.MAX_SAFE_INTEGER;
  let desiredSoftSq = Number.MAX_SAFE_INTEGER;
  for (const [dx, dy] of EVADE_CANDIDATES) {
    const vx = dx * (dy === 0 ? speed : diag);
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
      for (let i = 0; i < mortars.length; i += 4) {
        if (t !== at(mortars, i + 3)) continue;
        const r = at(mortars, i + 2);
        const bx = at(mortars, i) - px;
        const by = at(mortars, i + 1) - py;
        const dSq = bx * bx + by * by;
        const slack = dSq - r * r;
        if (slack < minSlack) minSlack = slack;
        const safeSq = dSq - (r + EVADE_SAFE_CLEARANCE_FX) * (r + EVADE_SAFE_CLEARANCE_FX);
        if (safeSq < minSafeSq) minSafeSq = safeSq;
        const soft = dSq - (r + EVADE_SOFT_CLEARANCE_FX) * (r + EVADE_SOFT_CLEARANCE_FX);
        if (soft < softSq) softSq = soft;
      }
    }
    if (dx === desiredDx && dy === desiredDy) desiredSoftSq = softSq;
    // Rank: safe steerings, then steerings that merely graze the safety margin, then ones that get hit.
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
  return e.active && e.hpSub > 0 && e.y > -4_096 && e.y < PLAYFIELD_H_FX;
}

function isBossPart(e: EnemySlot): boolean {
  return e.active && e.bossPartId !== null && e.hpSub > 0;
}

function isHardpoint(e: EnemySlot, world: WorldState): boolean {
  return isBossPart(e) && e.uid !== world.boss.coreUid;
}

/** Nearest enemy by squared distance; `weight` divides the distance for priority targets. */
function nearestEnemy(world: WorldState, p: PlayerState, filter: (e: EnemySlot) => boolean, weight: (e: EnemySlot) => number = () => 1): EnemySlot | null {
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

/** Nearest boss part by horizontal distance; ties prefer the lower (closer) part. */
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

/** Drop-bearing pickups (Power / Bomb / Retrofit Crate) worth flying for. */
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

function bossActive(world: WorldState): boolean {
  const boss = world.boss;
  return boss.active && !boss.defeated && !boss.timedOut;
}

/** Mirrors the sim's sine patrol (amplitude 7,680 Fx, period 128t) so shots meet oscillating fighters. */
const SINE_AMPLITUDE_FX = 7_680;
const HOVER_TICKS = 240;

/** Where `e` will be when a shot fired now reaches it. */
function predictX(p: PlayerState, e: EnemySlot): number {
  const shotSpeed = maxInt(1, weaponShotSpeedFx(p));
  const travel = clampInt(divTrunc(p.y - e.y, shotSpeed), 0, 60);
  switch (e.path) {
    case 'sine':
      return e.spawnX + fxMul(fxSin(((e.ageTicks + travel) * 8) & 1023), SINE_AMPLITUDE_FX);
    case 'dive':
      return e.x + divTrunc(e.vx * travel, 2);
    default:
      return e.x + e.vx * travel;
  }
}

/** Ticks before `e` is gone for good (past the hold line, off the top, or done hovering). */
function ticksLeft(p: PlayerState, e: EnemySlot): number {
  if (e.path === 'hover_then_leave') return maxInt(0, HOVER_TICKS - e.ageTicks) + 20;
  if (e.vy > 0) return divTrunc(p.y - e.y, e.vy);
  if (e.vy < 0) return divTrunc(e.y + 10_240, -e.vy);
  return Number.MAX_SAFE_INTEGER;
}

/* ------------------------------------------------------------------ */
/* Baseline bot: gentle nearest-enemy tracking, burst fire, dodging pauses  */
/* ------------------------------------------------------------------ */

const BASELINE_HOLD_Y_FX = 74_000;
const BASELINE_AIR_STANDOFF_FX = 9_500;
/** Sits well below the Colossus: outside the point-blank hazard, inner pellets still land. */
const BASELINE_BOSS_STANDOFF_FX = 14_000;
/**
 * Burst fire: the trigger is held 30 of every 95 ticks (~31.6% uptime).
 * Because 30 is the LCM of all weapon cooldowns (3t Beam, 5t Flame/Lv4 Spread, 6t Spread),
 * every weapon fires an exact integer number of volleys per burst with zero cadence skew.
 */
const BASELINE_FIRE_PERIOD_TICKS = 95;
const BASELINE_FIRE_ON_TICKS = 30;
const BASELINE_WEAVE_AMPLITUDE_FX = 1_536;
const BASELINE_PICKUP_REACH_FX = 36_000;
const BASELINE_PICKUP_MIN_Y_FX = 10_000;

function isDropCarrier(e: EnemySlot): boolean {
  return enemyOnField(e) && e.bossPartId === null && e.layer === 'air' && e.guaranteedDrop !== null;
}

/** Nearest Blimp / Zeppelin: the baseline pilot beelines for Power and Retrofit drops. */
function dropCarrierOnField(world: WorldState, p: PlayerState): EnemySlot | null {
  return nearestEnemy(world, p, isDropCarrier);
}

function baselineAim(world: WorldState, p: PlayerState, carrier: EnemySlot | null): number {
  const boss = bossActive(world);
  if (!boss && carrier === null) {
    const pk = catchablePickup(world, p);
    if (pk !== null && pk.y > BASELINE_PICKUP_MIN_Y_FX && absInt(pk.x - p.x) < BASELINE_PICKUP_REACH_FX) {
      return moveTo(p, pk.x, pickupIntercept(pk, BASELINE_PICKUP_MIN_Y_FX));
    }
  }
  // Turrets first (the core is armored while any hardpoint stands); otherwise nearest enemy, no leading.
  const target = boss
    ? (nearestEnemy(world, p, (e) => isHardpoint(e, world)) ?? nearestEnemy(world, p, isBossPart))
    : carrier ?? nearestEnemy(world, p, enemyOnField);
  if (target === null) return moveTo(p, divTrunc(PLAYFIELD_W_FX, 2), BASELINE_HOLD_Y_FX);
  let aimX = target.x;
  // Weaves slowly while the trigger is released; drop carriers get a steady, focused burst instead.
  if (carrier === null && world.tick % BASELINE_FIRE_PERIOD_TICKS >= BASELINE_FIRE_ON_TICKS && !boss) {
    aimX += fxMul(fxSin((world.tick * 24) & 1023), BASELINE_WEAVE_AMPLITUDE_FX);
  }
  // Boss parts are ground-layer (no body collision) but still take a close standoff.
  const holdY =
    target.bossPartId !== null
      ? target.y + BASELINE_BOSS_STANDOFF_FX
      : target.layer === 'air'
        ? target.y + BASELINE_AIR_STANDOFF_FX
        : BASELINE_HOLD_Y_FX;
  return moveTo(p, aimX, holdY, boss ? BOSS_AIM_DEADZONE_FX : AIM_DEADZONE_FX);
}

function baselineInput(world: WorldState): number {
  const p = world.players[0];
  if (p.status === 'PendingDeathbomb') return p.bombs > 0 ? INPUT_BIT.BOMB : 0;
  if (p.status !== 'Alive') return 0;
  const carrier = bossActive(world) ? null : dropCarrierOnField(world, p);
  const firing = carrier !== null || world.tick % BASELINE_FIRE_PERIOD_TICKS < BASELINE_FIRE_ON_TICKS;
  const desired = baselineAim(world, p, carrier);
  const danger = evaluateDanger(world, p, desired);
  if (danger.doomed && canBomb(p)) return INPUT_BIT.BOMB;
  // Weaves out of the bullet path; only a guaranteed hit makes the pilot release the trigger.
  if (danger.needEvade) return (firing && !danger.doomed ? INPUT_BIT.FIRE : 0) | danger.dirMask;
  return (firing ? INPUT_BIT.FIRE : 0) | desired;
}

/* ------------------------------------------------------------------ */
/* Mastered bot: aggressive interception, hardpoint dismantling, bomb  */
/* ------------------------------------------------------------------ */

const MASTERED_HOLD_Y_FX = 48_000;
const MASTERED_PICKUP_MIN_Y_FX = 12_000;
/** A Power icon is worth catching until it has fallen this far; then it is written off. */
const MASTERED_PICKUP_LAST_Y_FX = 84_000;
/** Late in a fixed set piece the pilot stops chasing stragglers and centres up for the transit. */
const MASTERED_REGROUP_TICKS = 90;
const MASTERED_REGROUP_X_FX = 34_560;
const MASTERED_FRONT_STANDOFF_FX = 9_500;
/** Rear turrets sit behind the point-blank hazard: stand off further and sidestep outward (hazard-safe, 3 pellets). */
const MASTERED_REAR_STANDOFF_FX = 11_500;
const MASTERED_REAR_OUTWARD_OFFSET_FX = 1_200;
/** Just outside the 9,728 hazard radius, close enough for the outer pellet pair to land on the 5,120 core. */
const MASTERED_CORE_STANDOFF_FX = 10_200;

/**
 * Hardpoints before the core (it is armored to 25% while any turret stands): finish the
 * most damaged turret unless another one sits much closer horizontally; the core last.
 */
function masteredBossTarget(world: WorldState, p: PlayerState): EnemySlot | null {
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
  return best ?? nearestBossPartByX(world, p, isBossPart);
}

/**
 * Where to stand for `part`: front row 3-pellet range, rear row outward sidestep, core
 * straight below. Aim x leads the boss patrol by the shot's travel time.
 */
function masteredBossStandpoint(world: WorldState, p: PlayerState, part: EnemySlot): readonly [number, number] {
  const boss = world.boss;
  const shotSpeed = maxInt(1, weaponShotSpeedFx(p));
  if (part.uid === boss.coreUid) {
    const travel = divTrunc(MASTERED_CORE_STANDOFF_FX, shotSpeed);
    return [part.x + boss.vx * travel, part.y + MASTERED_CORE_STANDOFF_FX];
  }
  if (part.y < boss.y) {
    const outward = part.x >= boss.x ? 1 : -1;
    const travel = divTrunc(MASTERED_REAR_STANDOFF_FX, shotSpeed);
    return [part.x + boss.vx * travel + outward * MASTERED_REAR_OUTWARD_OFFSET_FX, part.y + MASTERED_REAR_STANDOFF_FX];
  }
  const travel = divTrunc(MASTERED_FRONT_STANDOFF_FX, shotSpeed);
  return [part.x + boss.vx * travel, part.y + MASTERED_FRONT_STANDOFF_FX];
}

/**
 * One deliberate Smart Bomb once two turrets remain: gated on `bombsUsed === 0` so higher
 * turret HP never triggers a second bomb.
 */
function bossBombReady(world: WorldState, p: PlayerState): boolean {
  const boss = world.boss;
  if (p.stats.bombsUsed > 0 || !bossActive(world) || boss.entryRemainingTicks > 0) return false;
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

/**
 * Air sub-waves (they gate elastic seam exits) and falling Power icons are scheduled
 * earliest-deadline-first: every candidate costs ticks (horizontal re-alignment + shot
 * travel + kill time) and has a deadline (`ticksLeft` for enemies, the fall to the bottom
 * line for pickups). Reachable objectives are served by deadline; drop carriers count as
 * four times more urgent; when nothing is reachable the one with the most slack is tried.
 * Ground units only matter once the sky is clear.
 */
const MASTERED_STAGE_DPS_SUB = 16_000;

type StageObjective = { readonly enemy: EnemySlot } | { readonly powerPickup: PickupSlot };

function masteredStageObjective(world: WorldState, p: PlayerState): StageObjective | null {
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
  const shotSpeed = maxInt(1, weaponShotSpeedFx(p));
  for (const e of world.pools.enemies) {
    if (!enemyOnField(e) || e.bossPartId !== null || e.layer !== 'air') continue;
    const cost = divTrunc(absInt(e.x - p.x), speed) + divTrunc(absInt(p.y - e.y), shotSpeed) + divTrunc(e.hpSub * TICK_HZ, MASTERED_STAGE_DPS_SUB);
    consider({ enemy: e }, cost, ticksLeft(p, e), e.guaranteedDrop !== null);
  }
  for (const pk of world.pools.pickups) {
    if (!pk.active || pk.kind !== 'power' || pk.y < 0 || pk.y > MASTERED_PICKUP_LAST_Y_FX) continue;
    consider({ powerPickup: pk }, divTrunc(absInt(pk.x - p.x), speed), divTrunc(MASTERED_PICKUP_LAST_Y_FX - pk.y, PICKUP_FALL_FX), false);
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

function masteredAim(world: WorldState, p: PlayerState): number {
  if (bossActive(world)) {
    const part = masteredBossTarget(world, p);
    if (part === null) return 0;
    const [tx, ty] = masteredBossStandpoint(world, p, part);
    return moveTo(p, tx, ty, BOSS_AIM_DEADZONE_FX);
  }
  const objective = masteredStageObjective(world, p);
  if (objective !== null) {
    if ('powerPickup' in objective) {
      const pk = objective.powerPickup;
      // Wait under the falling icon; only drop down to it once it is below the hold line.
      return moveTo(p, pk.x, pk.y > MASTERED_HOLD_Y_FX ? pickupIntercept(pk, MASTERED_PICKUP_MIN_Y_FX) : MASTERED_HOLD_Y_FX);
    }
    return moveTo(p, predictX(p, objective.enemy), MASTERED_HOLD_Y_FX);
  }
  if (regrouping(world)) return moveTo(p, MASTERED_REGROUP_X_FX, MASTERED_HOLD_Y_FX);
  const pk = catchablePickup(world, p);
  if (pk !== null) return moveTo(p, pk.x, pickupIntercept(pk, MASTERED_PICKUP_MIN_Y_FX));
  return moveTo(p, MASTERED_REGROUP_X_FX, MASTERED_HOLD_Y_FX);
}

/** Fixed set pieces end on a timer: once the last spawns are out, drift to mid-field for the transit. */
function regrouping(world: WorldState): boolean {
  const t = world.timeline;
  if (t.segmentKind !== 'fixed_set_piece') return false;
  const seg = resolveSectorDef(CONTENT_REGISTRY, t.sectorId).segments[t.segmentIndex];
  return seg !== undefined && seg.kind === 'fixed_set_piece' && t.segmentTick >= seg.durationTicks - MASTERED_REGROUP_TICKS;
}

function masteredInput(world: WorldState): number {
  const p = world.players[0];
  if (p.status === 'PendingDeathbomb') return p.bombs > 0 ? INPUT_BIT.BOMB : 0;
  if (p.status !== 'Alive') return 0;
  const mask = INPUT_BIT.FIRE;
  const desired = masteredAim(world, p);
  const danger = evaluateDanger(world, p, desired);
  if (canBomb(p) && (danger.doomed || bossBombReady(world, p))) return INPUT_BIT.BOMB;
  if (danger.needEvade) return mask | danger.dirMask;
  return mask | desired | (bossActive(world) ? INPUT_BIT.FOCUS : 0);
}

/* ------------------------------------------------------------------ */
/* Low-hold human parity bot: stays at y >= 280 px, never closes <150px */
/* ------------------------------------------------------------------ */

/** 280 px floor: models a typical arcade player holding near the bottom of the playfield. */
export const LOW_HOLD_MIN_Y_FX = 280 * 256;
const LOW_HOLD_TARGET_Y_FX = 296 * 256;
const LOW_HOLD_MIN_STANDOFF_FX = 150 * 256;
/** Only engage 50% FOCUS once within 24 px of the horizontal boss aim so slower planes don't lock anti-phase to sweeps. */
const LOW_HOLD_FOCUS_BAND_FX = 24 * 256;

function lowHoldAim(world: WorldState, p: PlayerState): { readonly dir: number; readonly aimX: number } {
  const boss = bossActive(world);
  if (!boss) {
    const pk = catchablePickup(world, p);
    if (pk !== null && pk.y >= LOW_HOLD_MIN_Y_FX - 6_144) {
      return { dir: moveTo(p, pk.x, maxInt(LOW_HOLD_MIN_Y_FX, pickupIntercept(pk, LOW_HOLD_MIN_Y_FX))), aimX: pk.x };
    }
  }
  const target = boss
    ? (nearestBossPartByX(world, p, (e) => isHardpoint(e, world)) ?? nearestBossPartByX(world, p, isBossPart))
    : (dropCarrierOnField(world, p) ?? nearestEnemy(world, p, enemyOnField));
  const aimX = target === null ? divTrunc(PLAYFIELD_W_FX, 2) : predictX(p, target);
  const minY = target === null ? LOW_HOLD_MIN_Y_FX : maxInt(LOW_HOLD_MIN_Y_FX, target.y + LOW_HOLD_MIN_STANDOFF_FX);
  const holdY = clampInt(maxInt(LOW_HOLD_TARGET_Y_FX, minY), LOW_HOLD_MIN_Y_FX, PLAYER_MAX_Y_FX);
  return { dir: moveTo(p, aimX, holdY, boss ? BOSS_AIM_DEADZONE_FX : AIM_DEADZONE_FX), aimX };
}

function lowHoldInput(world: WorldState): number {
  const p = world.players[0];
  if (p.status === 'PendingDeathbomb') return p.bombs > 0 ? INPUT_BIT.BOMB : 0;
  if (p.status !== 'Alive') return 0;
  const { dir: desired, aimX } = lowHoldAim(world, p);
  const danger = evaluateDanger(world, p, desired, LOW_HOLD_MIN_Y_FX);
  if (danger.doomed && canBomb(p)) return INPUT_BIT.BOMB;
  const focusing = bossActive(world) && !danger.needEvade && absInt(p.x - aimX) <= LOW_HOLD_FOCUS_BAND_FX;
  let dir = danger.needEvade ? danger.dirMask : desired;
  // Never push upward across the 280 px floor.
  if (p.y <= LOW_HOLD_MIN_Y_FX + effectiveMoveSpeedFx(p)) dir &= ~INPUT_BIT.UP;
  return INPUT_BIT.FIRE | (focusing ? INPUT_BIT.FOCUS : 0) | dir;
}
