/**
 * Fire Sharker v0.3 — Headless Living World & Kinetic Aftermath System (Approach E).
 *
 * Pure read-only observer of `WorldState` and `SimEventRing` (zero PixiJS, zero DOM,
 * zero mutation of any simulation object). Every cosmetic random roll flows strictly
 * through the injected `VfxSystem.rng` sink — never `Math.random()` and never `world.rng`.
 */
import { PLANE_HULLS } from '@content/planeHulls';
import { FX_SCALE, MAX_ENEMY_BULLETS } from '@sim/constants';
import type { SimEvent } from '@sim/state/events';
import type { PlayerState, WorldState } from '@sim/state/world';
import { V03_LIVING } from './palette';
import { bankSideScale, type BankIdx } from './sprites/bakery/weaponPlanes';
import { v8JetAttachments } from './sprites/v8PlaneRigs';
import type { SurfaceKind, TerrainSurfaceSampler } from './terrain/types';
import {
  type DebrisKind,
  type WaterFxKind,
  type SteamArcKind,
  type HuskFx,
  type FreightTrainState,
  type GroundDestroyedResult,
  type LivingWorldVfxSink,
  DEFAULT_TERRAIN_SAMPLER,
  type DeadEnemy,
  HUSK_SMOKE_MAX_ALPHA,
  GroundAftermath,
} from './livingWorld/groundAftermath';
import { type BossLivingState, type BossWreckState, BossSequencer } from './livingWorld/bossSequencer';

export {
  type HuskKind,
  type ActiveHuskKind,
  type DebrisKind,
  type WaterFxKind,
  type SteamArcKind,
  type HuskFx,
  type FreightTrainState,
  type GroundDestroyedResult,
  type LivingWorldVfxSink,
  MAX_HUSKS,
  HUSK_MAX_TICKS,
  HUSK_SMOKE_MAX_ALPHA,
  BRIDGE_COLLAPSE_PAD_PX,
  OFFSCREEN_PRUNE_MARGIN_PX,
  TRAIN_TRACK_X,
  TRAIN_CARS,
  DEFAULT_TERRAIN_SAMPLER,
  huskKindForEnemyId,
  hasPerEnemyWreck,
  huskKindForFallbackSize,
} from './livingWorld/groundAftermath';
export {
  type BossScarTier,
  type BossWreckPhase,
  type BossCoreLivingState,
  type BossLivingState,
  type BossWreckState,
  BOSS_SHUTTER_ANIM_TICKS,
  BOSS_LUNGE_WARNING_TICKS,
  BOSS_IMPLOSION_FLASH_CAP,
  BOSS_IMPLOSION_RING_INNER_R,
  BOSS_IMPLOSION_RING_OUTER_R,
  BOSS_CHAIN_BLAST_POINTS,
} from './livingWorld/bossSequencer';
export { computeBossScarTier, computeSplitHulkAlpha, SPLIT_HULK_FADE_START_AGE, SPLIT_HULK_FADE_END_AGE } from './bossVisualsCore/overlay';

// ─────────────────────────────────────────────────────────────────────────────
// Semantic Effect Kinds & Data Contracts
// ─────────────────────────────────────────────────────────────────────────────

export type ShutterPose = 'closed' | 'half' | 'open';

export type PilotBankIndex = -2 | -1 | 0 | 1 | 2;

export interface DebrisFx {
  active: boolean;
  kind: DebrisKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  vRot: number;
  scale: number;
  color: number;
  ageTicks: number;
  maxTicks: number;
  groundAnchored: boolean;
  scrollAtSpawnPx: number;
}

export interface SmokePuffFx {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  maxRadius: number;
  /** Strictly `<= 0.40` (Toaplan Palette Law / v0.3 ground smoke cap). */
  alpha: number;
  color: number;
  ageTicks: number;
  maxTicks: number;
  groundAnchored: boolean;
  scrollAtSpawnPx: number;
}

export interface WaterFx {
  active: boolean;
  kind: WaterFxKind;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  height: number;
  maxHeight: number;
  color: number;
  foamColor: number;
  ageTicks: number;
  maxTicks: number;
  groundAnchored: boolean;
  scrollAtSpawnPx: number;
}

export interface CasingFx {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  vRot: number;
  color: number;
  ageTicks: number;
  maxTicks: number;
}

export interface SteamArcFx {
  active: boolean;
  kind: SteamArcKind;
  x: number;
  y: number;
  endX: number;
  endY: number;
  vx: number;
  vy: number;
  width: number;
  color: number;
  coreColor: number;
  ageTicks: number;
  maxTicks: number;
}

export interface EnemyMuzzleFlashFx {
  active: boolean;
  x: number;
  y: number;
  /** Unit firing direction vector. */
  dirX: number;
  dirY: number;
  ageTicks: number;
  /** Strictly `<= 4` ticks (brief amber flash at barrel tip). */
  maxTicks: number;
  /** True for heavy salvos / heavy units (selects large v0.8 3-frame muzzle sprite). */
  large?: boolean;
}

export interface RecoilState {
  /** Unit recoil direction (`-normalizedBulletVelocity`). */
  dirX: number;
  dirY: number;
  /** Current pixel offset (starts at `4 px`, decays linearly over `6` ticks). */
  offsetX: number;
  offsetY: number;
  remainingTicks: number;
  maxTicks: number;
}

export interface ContrailNode {
  active: boolean;
  x: number;
  y: number;
  ageTicks: number;
  maxTicks: number;
  alpha: number;
}

export interface ContrailRibbon {
  readonly nodes: readonly ContrailNode[];
  head: number;
  activeCount: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants & Tunables
// ─────────────────────────────────────────────────────────────────────────────

export const RECOIL_MAX_PX = 4;
export const RECOIL_DURATION_TICKS = 6;
export const ENEMY_MUZZLE_MAX_TICKS = 3; // strictly <= 4
export const CONTRAIL_NODES = 14;
export const CONTRAIL_DRIFT_PX = 1.15;
export const BANK_HYSTERESIS = 0.15;
export const BANK_SMOOTH_ALPHA = 0.35;

// ─────────────────────────────────────────────────────────────────────────────
// Pure Helpers (Zero State, Exported for Renderer & Tests)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 3-stage Shutter Bunker pose helper, symmetric around the 0 / 180 cooldown seam.
 * When `hasShutter` is true (enemy def declares an explicit sim `shutter` cadence),
 * pose follows `shutterOpen` directly so visuals always agree with sim damage eligibility.
 * Guards `undefined` (returns `'closed'`).
 */
export function shutterBunkerPose(
  attackTimer0: number | undefined,
  shutterOpen?: boolean,
  hasShutter = false,
): ShutterPose {
  if (hasShutter) return shutterOpen ? 'open' : 'closed';
  if (attackTimer0 === undefined || !Number.isFinite(attackTimer0)) return 'closed';
  if (attackTimer0 <= 24 || attackTimer0 >= 164) return 'open';
  if (attackTimer0 <= 38 || attackTimer0 >= 150) return 'half';
  return 'closed';
}

const BANK_T1 = 0.22;
const BANK_T2 = 0.62;

/**
 * Quantize smoothed lateral velocity `[-1, 1]` into 5 banking poses `{-2, -1, 0, +1, +2}`
 * with a `0.15` hysteresis deadband (`±0.075` around each threshold).
 */
export function quantizeBankIndex(
  value: number,
  prevIdx: PilotBankIndex = 0,
  hysteresis = BANK_HYSTERESIS,
): PilotBankIndex {
  const half = hysteresis * 0.5;
  let idx: PilotBankIndex = prevIdx;
  // Step up/down up to 4 times so sudden full reversals settle in one tick without overshoot.
  for (let iter = 0; iter < 4; iter++) {
    let next: PilotBankIndex = idx;
    if (idx === -2) {
      if (value >= -(BANK_T2 - half)) next = -1;
    } else if (idx === -1) {
      if (value <= -(BANK_T2 + half)) next = -2;
      else if (value >= -(BANK_T1 - half)) next = 0;
    } else if (idx === 0) {
      if (value <= -(BANK_T1 + half)) next = -1;
      else if (value >= BANK_T1 + half) next = 1;
    } else if (idx === 1) {
      if (value >= BANK_T2 + half) next = 2;
      else if (value <= BANK_T1 - half) next = 0;
    } else {
      // idx === 2
      if (value <= BANK_T2 - half) next = 1;
    }
    if (next === idx) break;
    idx = next;
  }
  return idx;
}

/**
 * Pure helper returning the quantized 5-angle banking index `{-2, -1, 0, +1, +2}`:
 * - Pass `(living, pilot)` to read the smoothed, hysteresis-stabilized index for pilot `0 | 1`.
 * - Pass `(player, prevIdx?)` to compute directly from a read-only `PlayerState` snapshot.
 */
export function pilotBankIndex(source: Readonly<LivingWorldSystem>, pilot: 0 | 1): PilotBankIndex;
export function pilotBankIndex(
  source: Readonly<Pick<PlayerState, 'x' | 'prevX' | 'combatStats'>>,
  prevIdx?: PilotBankIndex,
): PilotBankIndex;
export function pilotBankIndex(
  source: Readonly<LivingWorldSystem> | Readonly<Pick<PlayerState, 'x' | 'prevX' | 'combatStats'>>,
  pilotOrPrevIdx?: 0 | 1 | PilotBankIndex,
): PilotBankIndex {
  if ('pilotBankIndex' in source) {
    return source.pilotBankIndex((pilotOrPrevIdx ?? 0) as 0 | 1);
  }
  const denom = Math.max(256, source.combatStats.moveSpeedFx);
  const raw = Math.max(-1, Math.min(1, (source.x - source.prevX) / denom));
  return quantizeBankIndex(raw, (pilotOrPrevIdx ?? 0) as PilotBankIndex);
}

/** Pure accessor for a pilot's left & right 14-node wingtip contrail ring buffers. */
export function wingtipContrails(
  living: Readonly<LivingWorldSystem>,
  pilot: 0 | 1,
): readonly [Readonly<ContrailRibbon>, Readonly<ContrailRibbon>] {
  return living.wingtipContrails(pilot);
}

// ─────────────────────────────────────────────────────────────────────────────
// Internal Zero-GC Scratch & Cache Structures
// ─────────────────────────────────────────────────────────────────────────────

interface BulletGroupScratch {
  uid: number;
  sumVx: number;
  sumVy: number;
  sumX: number;
  sumY: number;
  count: number;
}

function makeContrailRibbon(): ContrailRibbon {
  const nodes: ContrailNode[] = [];
  for (let i = 0; i < CONTRAIL_NODES; i++) {
    nodes.push({ active: false, x: 0, y: 0, ageTicks: 0, maxTicks: CONTRAIL_NODES, alpha: 0 });
  }
  return { nodes, head: CONTRAIL_NODES - 1, activeCount: 0 };
}

function clearContrailRibbon(ribbon: ContrailRibbon): void {
  for (const n of ribbon.nodes) {
    n.active = false;
    n.ageTicks = 0;
    n.alpha = 0;
  }
  ribbon.head = CONTRAIL_NODES - 1;
  ribbon.activeCount = 0;
}

function pushContrailNode(ribbon: ContrailRibbon, x: number, y: number, alpha: number): void {
  const nextHead = (ribbon.head + 1) % CONTRAIL_NODES;
  const node = ribbon.nodes[nextHead]!;
  if (!node.active) ribbon.activeCount++;
  node.active = true;
  node.x = x;
  node.y = y;
  node.ageTicks = 0;
  node.maxTicks = CONTRAIL_NODES;
  node.alpha = alpha;
  ribbon.head = nextHead;
}

function stepContrailRibbon(ribbon: ContrailRibbon): void {
  let active = 0;
  for (const n of ribbon.nodes) {
    if (!n.active) continue;
    n.ageTicks++;
    n.y += CONTRAIL_DRIFT_PX;
    if (n.ageTicks >= n.maxTicks) {
      n.active = false;
      n.alpha = 0;
    } else {
      n.alpha *= 0.88;
      active++;
    }
  }
  ribbon.activeCount = active;
}

// ─────────────────────────────────────────────────────────────────────────────
// LivingWorldSystem
// ─────────────────────────────────────────────────────────────────────────────

export class LivingWorldSystem {
  private readonly sink: LivingWorldVfxSink;
  private readonly ground: GroundAftermath;
  private readonly sequencer: BossSequencer;

  readonly husks: HuskFx[];
  readonly destroyedBridgeIds: Set<number>;
  readonly train: FreightTrainState;
  readonly boss: BossLivingState;
  readonly bossWreck: BossWreckState;

  /** Active barrel recoil offsets keyed by `sourceEnemyUid`. */
  readonly recoil = new Map<number, RecoilState>();
  private readonly recoilReturnScratch = { x: 0, y: 0 };

  /** Smoothed pilot lateral banking values `[-1, 1]` and quantized poses `{-2..+2}`. */
  readonly bankSmooth: [number, number] = [0, 0];
  readonly bankIdx: [PilotBankIndex, PilotBankIndex] = [0, 0];

  /** `2 × 14`-node zero-GC wingtip contrail ring buffers per pilot. */
  private readonly contrails: readonly [
    readonly [ContrailRibbon, ContrailRibbon],
    readonly [ContrailRibbon, ContrailRibbon],
  ];

  // Preallocated slot caches (zero per-tick allocations)
  private readonly lastSeenBulletUid = new Int32Array(MAX_ENEMY_BULLETS);
  private readonly bulletGroupPool: BulletGroupScratch[];
  private readonly bulletGroupByUid = new Map<number, BulletGroupScratch>();

  private lastObservedTick = -1;
  private lastScrollPx = 0;

  constructor(sink: LivingWorldVfxSink, sampler: TerrainSurfaceSampler = DEFAULT_TERRAIN_SAMPLER) {
    this.sink = sink;
    this.ground = new GroundAftermath(sink, sampler);
    this.sequencer = new BossSequencer(sink, HUSK_SMOKE_MAX_ALPHA);
    this.husks = this.ground.husks;
    this.destroyedBridgeIds = this.ground.destroyedBridgeIds;
    this.train = this.ground.train;
    this.boss = this.sequencer.boss;
    this.bossWreck = this.sequencer.bossWreck;

    this.bulletGroupPool = [];
    for (let i = 0; i < 64; i++) {
      this.bulletGroupPool.push({ uid: 0, sumVx: 0, sumVy: 0, sumX: 0, sumY: 0, count: 0 });
    }

    this.contrails = [
      [makeContrailRibbon(), makeContrailRibbon()],
      [makeContrailRibbon(), makeContrailRibbon()],
    ];
  }

  /** Replace or restore the terrain surface sampler without dropping state. */
  setTerrainSampler(sampler: TerrainSurfaceSampler | null): void {
    this.ground.setTerrainSampler(sampler);
  }

  get terrainSampler(): TerrainSurfaceSampler {
    return this.ground.terrainSampler;
  }

  /** Sample ground surface through the injected `TerrainSurfaceSampler`. */
  sampleSurface(screenX: number, screenY: number, scrollPx: number): SurfaceKind {
    return this.ground.sampleSurface(screenX, screenY, scrollPx);
  }

  /** Full reset: clears all slot caches, ring buffers, bridges, train, contrails, and boss state. */
  reset(): void {
    this.lastObservedTick = -1;
    this.lastScrollPx = 0;
    this.lastSeenBulletUid.fill(0);
    this.bulletGroupByUid.clear();

    this.ground.resetTrain();

    this.bankSmooth[0] = 0;
    this.bankSmooth[1] = 0;
    this.bankIdx[0] = 0;
    this.bankIdx[1] = 0;
    clearContrailRibbon(this.contrails[0][0]);
    clearContrailRibbon(this.contrails[0][1]);
    clearContrailRibbon(this.contrails[1][0]);
    clearContrailRibbon(this.contrails[1][1]);

    this.sequencer.resetLiveParts();
    this.clearSectorAftermath();
  }

  /**
   * Purge all sector-scoped visual aftermath before swapping Sector Packs (PixiJS v8 teardown step c):
   * husks, bossWreck, freight train, destroyed bridges, enemy recoils & enemy cache.
   */
  clearSectorAftermath(): void {
    this.recoil.clear();
    this.ground.clearSectorAftermath();
    this.sequencer.clearSectorAftermath();
  }

  /** Auto-reset whenever `world.tick < this.lastObservedTick` (restart / checkpoint rewind). */
  checkTickReset(world?: Readonly<WorldState>): void {
    if (world && this.lastObservedTick >= 0 && world.tick < this.lastObservedTick) {
      this.reset();
    }
  }

  // ── Public Accessors ───────────────────────────────────────────────────────

  pilotBankIndex(pilot: 0 | 1): PilotBankIndex {
    return this.bankIdx[pilot];
  }

  wingtipContrails(pilot: 0 | 1): readonly [Readonly<ContrailRibbon>, Readonly<ContrailRibbon>] {
    return this.contrails[pilot];
  }

  /** Directly emit a pair of wingtip contrail ribbon nodes (used by S6 Victory Dance salute & Mach climb). */
  emitWingtipContrail(
    pilot: 0 | 1,
    leftX: number,
    leftY: number,
    rightX: number,
    rightY: number,
    alpha = 0.62,
  ): void {
    const pair = this.contrails[pilot];
    pushContrailNode(pair[0], leftX, leftY, alpha);
    pushContrailNode(pair[1], rightX, rightY, alpha);
  }

  /** Current recoil pixel offset for an enemy/turret UID (zero-GC scratch object). */
  getRecoilOffset(uid: number): Readonly<{ x: number; y: number }> {
    const r = this.recoil.get(uid);
    if (!r) {
      this.recoilReturnScratch.x = 0;
      this.recoilReturnScratch.y = 0;
      return this.recoilReturnScratch;
    }
    this.recoilReturnScratch.x = r.offsetX;
    this.recoilReturnScratch.y = r.offsetY;
    return this.recoilReturnScratch;
  }

  private srand(): number {
    return this.sink.rand() * 2 - 1;
  }

  // ── Event Handlers (called from VfxSystem.ingestEvent) ─────────────────────

  handleGroundDestroyed(
    e: Readonly<SimEvent>,
    world: Readonly<WorldState> | undefined,
    x: number,
    y: number,
    scrollPx: number,
    dead?: DeadEnemy | null,
  ): GroundDestroyedResult {
    return this.ground.handleGroundDestroyed(e, world, x, y, scrollPx, dead);
  }

  handleBombBlast(x: number, y: number, scrollPx: number, world?: Readonly<WorldState>): void {
    this.ground.handleBombBlast(x, y, scrollPx, world);
  }

  resolveDeadEnemy(e: Readonly<SimEvent>, world?: Readonly<WorldState>): DeadEnemy | null {
    return this.ground.resolveDeadEnemy(e, world);
  }

  activeHuskCount(): number {
    return this.ground.activeHuskCount();
  }

  handleBossAttackCue(e: Readonly<SimEvent>, world?: Readonly<WorldState>): void {
    this.sequencer.handleBossAttackCue(e, world);
  }

  handleBossWindCue(e: Readonly<SimEvent>): void {
    this.sequencer.handleBossWindCue(e);
  }

  handleBossArmorBroken(x: number, y: number, armorGroup?: number): void {
    this.sequencer.handleBossArmorBroken(x, y, armorGroup);
  }

  handleBossDefeated(e: Readonly<SimEvent>, world: Readonly<WorldState> | undefined, x: number, y: number): void {
    this.sequencer.handleBossDefeated(e, world, x, y);
  }

  // ── Per-Tick World Observation (strictly read-only) ────────────────────────

  observeWorld(world: Readonly<WorldState>): void {
    this.checkTickReset(world);
    const isFirstAttach = this.lastObservedTick === -1 && world.tick > 0;
    const scrollPx = world.timeline.totalScrollPxFx / FX_SCALE;
    const tickAdvanced = world.tick > this.lastObservedTick;
    this.lastObservedTick = world.tick;
    this.lastScrollPx = scrollPx;

    // Preserve event and RNG order across observers sharing the same VFX sink.
    this.ground.observeTimeline(world, scrollPx);
    this.observeBulletSpawns(world, isFirstAttach);
    this.ground.refreshEnemyCache(world);
    this.observePilots(world, tickAdvanced);
    this.ground.observeFreightTrain(world, scrollPx, tickAdvanced);
    this.sequencer.observeBoss(world, isFirstAttach, tickAdvanced);
    this.ground.pruneOffscreenDestroyed(scrollPx);
  }

  private observeBulletSpawns(world: Readonly<WorldState>, isFirstAttach: boolean): void {
    const bullets = world.pools.enemyBullets;
    const limit = Math.min(bullets.length, this.lastSeenBulletUid.length);
    const bossCoreUid = world.boss.coreUid;
    const bossCoreUids = world.boss.coreUids;

    // On mid-battle first attach, seed already-in-flight bullets (`ageTicks > 1`) so we do NOT
    // emit fake muzzle flashes/recoil/casings for old bullets (while preserving fresh shots `<= 1`).
    if (isFirstAttach) {
      for (let i = 0; i < limit; i++) {
        const b = bullets[i]!;
        if (b.active && b.ageTicks > 1) {
          this.lastSeenBulletUid[i] = b.uid;
        }
      }
    }

    this.bulletGroupByUid.clear();
    let groupCount = 0;

    for (let i = 0; i < limit; i++) {
      const b = bullets[i]!;
      if (!b.active) {
        this.lastSeenBulletUid[i] = 0;
        continue;
      }
      if (this.lastSeenBulletUid[i] === b.uid) continue;
      this.lastSeenBulletUid[i] = b.uid;

      if (b.sourceEnemyUid <= 0) continue;
      if (bossCoreUid > 0 && b.sourceEnemyUid === bossCoreUid) continue;
      if (bossCoreUids.length > 0 && bossCoreUids.includes(b.sourceEnemyUid)) continue;
      if (b.ordnanceKind !== 'none') continue;

      let grp = this.bulletGroupByUid.get(b.sourceEnemyUid);
      if (!grp) {
        if (groupCount >= this.bulletGroupPool.length) {
          this.bulletGroupPool.push({ uid: 0, sumVx: 0, sumVy: 0, sumX: 0, sumY: 0, count: 0 });
        }
        grp = this.bulletGroupPool[groupCount++]!;
        grp.uid = b.sourceEnemyUid;
        grp.sumVx = 0;
        grp.sumVy = 0;
        grp.sumX = 0;
        grp.sumY = 0;
        grp.count = 0;
        this.bulletGroupByUid.set(b.sourceEnemyUid, grp);
      }
      grp.sumVx += b.vx;
      grp.sumVy += b.vy;
      grp.sumX += b.x;
      grp.sumY += b.y;
      grp.count++;
    }

    for (let g = 0; g < groupCount; g++) {
      const grp = this.bulletGroupPool[g]!;
      const len = Math.hypot(grp.sumVx, grp.sumVy);
      const dirX = len > 1e-6 ? grp.sumVx / len : 0;
      const dirY = len > 1e-6 ? grp.sumVy / len : 1;

      const recoilDirX = -dirX;
      const recoilDirY = -dirY;
      let rec = this.recoil.get(grp.uid);
      if (!rec) {
        rec = {
          dirX: recoilDirX,
          dirY: recoilDirY,
          offsetX: recoilDirX * RECOIL_MAX_PX,
          offsetY: recoilDirY * RECOIL_MAX_PX,
          remainingTicks: RECOIL_DURATION_TICKS,
          maxTicks: RECOIL_DURATION_TICKS,
        };
        this.recoil.set(grp.uid, rec);
      } else {
        rec.dirX = recoilDirX;
        rec.dirY = recoilDirY;
        rec.offsetX = recoilDirX * RECOIL_MAX_PX;
        rec.offsetY = recoilDirY * RECOIL_MAX_PX;
        rec.remainingTicks = RECOIL_DURATION_TICKS;
        rec.maxTicks = RECOIL_DURATION_TICKS;
      }

      const originX = grp.sumX / grp.count / FX_SCALE;
      const originY = grp.sumY / grp.count / FX_SCALE;
      const tipX = originX + dirX * 6;
      const tipY = originY + dirY * 6;
      this.sink.spawnEnemyMuzzle(tipX, tipY, dirX, dirY, ENEMY_MUZZLE_MAX_TICKS, grp.count >= 3);

      // Emit 1–2 dark-brass casings ejecting laterally from the breech.
      const casingCount = this.sink.rand() < 0.5 ? 1 : 2;
      const sideSign = this.sink.rand() < 0.5 ? 1 : -1;
      const perpX = -dirY * sideSign;
      const perpY = dirX * sideSign;
      for (let c = 0; c < casingCount; c++) {
        const spd = 0.9 + this.sink.rand() * 0.9;
        const tone = this.sink.rand();
        const color =
          tone < 0.35 ? V03_LIVING.casingDark : tone < 0.8 ? V03_LIVING.casingMid : V03_LIVING.casingGlint;
        this.sink.spawnCasing(
          originX,
          originY,
          perpX * spd + this.srand() * 0.35,
          perpY * spd + this.srand() * 0.35,
          this.srand() * 0.4,
          color,
          18 + Math.round(this.sink.rand() * 8),
        );
      }
    }
  }

  private observePilots(world: Readonly<WorldState>, tickAdvanced: boolean): void {
    for (let i = 0; i < 2; i++) {
      const p = world.players[i as 0 | 1];
      if (!p || !p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) {
        this.bankSmooth[i] = 0;
        this.bankIdx[i] = 0;
        continue;
      }
      const denom = Math.max(256, p.combatStats.moveSpeedFx);
      const raw = Math.max(-1, Math.min(1, (p.x - p.prevX) / denom));
      if (tickAdvanced) {
        let next = this.bankSmooth[i]! + (raw - this.bankSmooth[i]!) * BANK_SMOOTH_ALPHA;
        if (raw === 0 && Math.abs(next) < 0.002) next = 0;
        this.bankSmooth[i] = next;
        this.bankIdx[i] = quantizeBankIndex(next, this.bankIdx[i]!);

        // Emit muted cool-silver wingtip contrail nodes when banking hard or dashing.
        const hardBank = Math.abs(this.bankIdx[i]!) >= 2;
        const dashing = p.dashTicksRemaining > 0;
        if (hardBank || dashing) {
          const px = p.x / FX_SCALE;
          const py = p.y / FX_SCALE;
          const bank = this.bankIdx[i]! as BankIdx;
          const tips = v8JetAttachments(p.weaponId, bank);
          const nodeAlpha = dashing ? 0.52 : 0.36;
          const pair = this.contrails[i as 0 | 1];
          if (tips) {
            pushContrailNode(pair[0], px + tips.left[0], py + tips.left[1], nodeAlpha);
            pushContrailNode(pair[1], px + tips.right[0], py + tips.right[1], nodeAlpha);
          } else {
            const halfSpanPx = PLANE_HULLS[p.weaponId].halfSpanPx;
            pushContrailNode(pair[0], px - bankSideScale(-1, bank) * halfSpanPx, py + 4, nodeAlpha);
            pushContrailNode(pair[1], px + bankSideScale(1, bank) * halfSpanPx, py + 4, nodeAlpha);
          }
        }
      }
    }
  }

  step(): void {
    // Decay enemy barrel recoil offsets over 6 ticks.
    for (const [uid, r] of this.recoil) {
      r.remainingTicks--;
      if (r.remainingTicks <= 0) {
        this.recoil.delete(uid);
      } else {
        const mag = RECOIL_MAX_PX * (r.remainingTicks / r.maxTicks);
        r.offsetX = r.dirX * mag;
        r.offsetY = r.dirY * mag;
      }
    }

    this.sequencer.step();
    this.ground.step(this.lastScrollPx);

    // Advance wingtip contrail ribbons.
    stepContrailRibbon(this.contrails[0][0]);
    stepContrailRibbon(this.contrails[0][1]);
    stepContrailRibbon(this.contrails[1][0]);
    stepContrailRibbon(this.contrails[1][1]);
  }
}
