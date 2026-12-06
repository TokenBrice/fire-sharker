/**
 * Fire Sharker v0.3 — Headless Living World & Kinetic Aftermath System (Approach E).
 *
 * Pure read-only observer of `WorldState` and `SimEventRing` (zero PixiJS, zero DOM,
 * zero mutation of any simulation object). Every cosmetic random roll flows strictly
 * through the injected `VfxSystem.rng` sink — never `Math.random()` and never `world.rng`.
 *
 * Uses clean semantic effect kinds (`HuskKind`, `DebrisKind`, `WaterFxKind`, `SteamArcKind`)
 * so Wave 1 compiles and runs standalone without referencing Wave 2 `SpriteId`s.
 */
import type { BossId, BossPartId, EnemyId, EnemyPathKind } from '@content/types';
import {
  BOSS_RESERVED_SLOTS,
  FX_SCALE,
  MAX_ENEMIES,
  MAX_ENEMY_BULLETS,
  SECTOR_CLEAR_GRACE_TICKS,
} from '@sim/constants';
import type { SimEvent, SimEventSize } from '@sim/state/events';
import type { PlayerState, WorldState } from '@sim/state/world';
import { BIOME_THEMES, biomeForSector } from './biomes';
import { FX, PLAYFIELD_H, PLAYFIELD_W, V03_LIVING } from './palette';
import type {
  SurfaceKind,
  TerrainBridgeAnchor,
  TerrainCanopyStamp,
  TerrainSurfaceSampler,
} from './terrain/types';

// ─────────────────────────────────────────────────────────────────────────────
// Semantic Effect Kinds & Data Contracts
// ─────────────────────────────────────────────────────────────────────────────

export type HuskKind =
  | 'none'
  | 'husk_tank_light'
  | 'husk_tank_heavy'
  | 'husk_bunker'
  | 'husk_depot'
  | 'husk_convoy';

export type ActiveHuskKind = Exclude<HuskKind, 'none'>;

export type DebrisKind = 'girder' | 'armor_plate' | 'hull_shard' | 'turret_cap';

export type WaterFxKind = 'geyser' | 'ripple';

export type SteamArcKind = 'steam_jet' | 'electric_arc';

export type ShutterPose = 'closed' | 'half' | 'open';

export type PilotBankIndex = -2 | -1 | 0 | 1 | 2;

export type BossScarTier = 0 | 1 | 2 | 3;

export type BossWreckPhase = 'inactive' | 'seizure' | 'chain_detonation' | 'implosion' | 'split_hulk';

export interface HuskFx {
  active: boolean;
  kind: ActiveHuskKind;
  x: number;
  y: number;
  scrollAtSpawnPx: number;
  ageTicks: number;
  maxTicks: number;
  smokePhase: number;
}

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

export interface FreightTrainState {
  active: boolean;
  /** Logical X center in the Sector 1 dual-track rail corridor (`212..232`). */
  x: number;
  /** Locomotive world-Y coordinate (logical px). Screen Y = `scrollPx + PLAYFIELD_H - worldY`. */
  worldY: number;
  /** Consist count: 1 locomotive + 3 armored flatcars = 4. */
  cars: number;
  /** Continuous phase counter driving gentle locomotive steam puffs. */
  steamPhase: number;
}

export interface BossLivingState {
  armorBroken: boolean;
  /** Retraction progress `[0..1]`; animated over 24 ticks by `boss_armor_broken`, steady-state derived from `world.boss`. */
  shutterOpenT: number;
  shutterAnimRemainingTicks: number;
  scarTier: BossScarTier;
  /** Wrecked socket flags in canonical `[fl, fr, rl, rr]` order. */
  readonly wreckedSockets: [boolean, boolean, boolean, boolean];
  aliveHardpoints: number;
}

export interface BossWreckState {
  active: boolean;
  phase: BossWreckPhase;
  /** Sequencer age `0..119`, clocked strictly from `120 - world.timeline.sectorClearGraceTicks`. */
  ageTicks: number;
  baseX: number;
  baseY: number;
  /** Current rendered anchor including seizure tremble (`0..12`) or downward drift (`82..119`). */
  x: number;
  y: number;
  trembleX: number;
  trembleY: number;
  /** Smooth downward drift driven solely by sequencer ticks during `82..119` (independent of frozen `scrollPx`). */
  driftY: number;
  /** True during ticks `82..119` to reveal the split blackened hulk. */
  showSplitHulk: boolean;
  /** Separation gap (px) between port and starboard split hulk halves during `82..119`. */
  splitGapPx: number;
  fullDismantled: boolean;
  readonly wreckedSockets: [boolean, boolean, boolean, boolean];
  detonationsFired: number;
  implosionFired: boolean;
}

export interface GroundDestroyedResult {
  readonly surface: SurfaceKind;
  readonly waterKill: boolean;
  readonly spawnCrater: boolean;
  readonly huskKind: HuskKind;
  readonly collapsedBridgeId: number | null;
}

/** Minimal VFX sink implemented by `VfxSystem` (keeps `livingWorld.ts` cleanly acyclic). */
export interface LivingWorldVfxSink {
  rand(): number;
  spawnExplosion(
    stage: 'small' | 'medium' | 'large',
    x: number,
    y: number,
    delayTicks?: number,
    groundScrollPx?: number | null,
    sparkScale?: number,
  ): void;
  spawnSparks(
    x: number,
    y: number,
    count: number,
    speed: number,
    life: number,
    graze: boolean,
    color?: number,
    hotColor?: number,
  ): void;
  spawnDebris(
    kind: DebrisKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    vRot: number,
    maxTicks: number,
    color: number,
    groundScrollPx?: number | null,
    scale?: number,
  ): void;
  spawnSmokePuff(
    x: number,
    y: number,
    vx: number,
    vy: number,
    maxRadius: number,
    alpha: number,
    color: number,
    maxTicks: number,
    groundScrollPx?: number | null,
  ): void;
  spawnWaterFx(
    kind: WaterFxKind,
    x: number,
    y: number,
    maxRadius: number,
    maxHeight: number,
    maxTicks: number,
    groundScrollPx?: number | null,
  ): void;
  spawnCasing(x: number, y: number, vx: number, vy: number, vRot: number, color: number, maxTicks: number): void;
  spawnSteamArc(
    kind: SteamArcKind,
    x: number,
    y: number,
    endX: number,
    endY: number,
    vx: number,
    vy: number,
    width: number,
    color: number,
    coreColor: number,
    maxTicks: number,
  ): void;
  spawnEnemyMuzzle(x: number, y: number, dirX: number, dirY: number, maxTicks?: number): void;
  spawnBossShockwaveRing(x: number, y: number, maxRadius: number, maxTicks: number, color: number, delayTicks?: number): void;
  spawnCallout(
    text: string,
    color: number,
    x: number,
    y: number,
    banner?: boolean,
    ticks?: number,
    layer?: 'L5_ExplosionsPickups' | 'L8_InWorldHUD',
  ): void;
  addShake(trauma: number): void;
  triggerControlledFlash(maxAlpha: number): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants & Tunables
// ─────────────────────────────────────────────────────────────────────────────

export const MAX_HUSKS = 48;
export const HUSK_MAX_TICKS = 900;
export const HUSK_SMOKE_MAX_ALPHA = 0.4;
export const RECOIL_MAX_PX = 4;
export const RECOIL_DURATION_TICKS = 6;
export const ENEMY_MUZZLE_MAX_TICKS = 3; // strictly <= 4
export const BRIDGE_COLLAPSE_PAD_PX = 34;
export const CANOPY_CHAR_RADIUS_PX = 24;
export const OFFSCREEN_PRUNE_MARGIN_PX = 120;
export const CONTRAIL_NODES = 14;
export const BANK_HYSTERESIS = 0.15;
export const BANK_SMOOTH_ALPHA = 0.35;
export const BOSS_SHUTTER_ANIM_TICKS = 24;
export const BOSS_IMPLOSION_FLASH_CAP = 0.45;
export const BOSS_IMPLOSION_RING_INNER_R = 72;
export const BOSS_IMPLOSION_RING_OUTER_R = 110;
export const TRAIN_TRACK_X = 220;
export const TRAIN_CARS = 4;
const TRAIN_CAR_SPACING_PX = 28;
const TRAIN_WORLD_DRIFT_PER_TICK = 0.25;
/** World-Y offset past `railStartWorldY` where `railBlend >= 0.8` (`smoothstep(0, 48, 36) = 0.844`). */
const TRAIN_RAIL_ESTABLISHED_OFFSET_PX = 36;
/** Spawn lead past `railStartWorldY` so the locomotive stays on `railBlend >= 0.8` all the way off-screen. */
const TRAIN_RAIL_SPAWN_LEAD_PX = 144;

/** Canonical Sector 1 Colossus turret socket offsets (logical px from boss center). */
const BOSS_SOCKET_PART_IDS: readonly [BossPartId, BossPartId, BossPartId, BossPartId] = [
  'boss_s1_colossus_turret_fl',
  'boss_s1_colossus_turret_fr',
  'boss_s1_colossus_turret_rl',
  'boss_s1_colossus_turret_rr',
];

const BOSS_SOCKET_OFFSETS: readonly (readonly [number, number])[] = [
  [-24, 14], // fl
  [23, 14],  // fr
  [-24, -16], // rl
  [23, -16], // rr
];

/**
 * 14 port→starboard sweeping multi-stage chain-detonation points across the Colossus hull.
 * Fired every 4 ticks across ticks `12..64` (strictly inside the `12–68` detonation window).
 */
export const BOSS_CHAIN_BLAST_POINTS: readonly (readonly [number, number])[] = [
  [-34, -8],
  [-30, 12],
  [-24, -16],
  [-20, 14],
  [-14, -4],
  [-10, 16],
  [-4, -14],
  [2, 8],
  [8, -12],
  [14, 14],
  [19, -4],
  [24, 15],
  [29, -15],
  [34, 6],
];

// ─────────────────────────────────────────────────────────────────────────────
// Pure Helpers (Zero State, Exported for Renderer & Tests)
// ─────────────────────────────────────────────────────────────────────────────

/** Dry-turf no-op sampler used when no `TerrainSurfaceSampler` is injected. */
export const DEFAULT_TERRAIN_SAMPLER: TerrainSurfaceSampler = {
  sampleSurface(): SurfaceKind {
    return 'turf';
  },
  findBridgeNear(): TerrainBridgeAnchor | null {
    return null;
  },
  queryCanopiesNear(): number {
    return 0;
  },
  observeTimeline(): void {
    // no-op
  },
  reset(): void {
    // no-op
  },
};

/** Map a ground `EnemyId` to its semantic charred husk kind. */
export function huskKindForEnemyId(enemyId: EnemyId | null): HuskKind {
  switch (enemyId) {
    case 'enemy_infantry_squad':
      return 'none';
    case 'enemy_light_tank':
      return 'husk_tank_light';
    case 'enemy_heavy_tank':
      return 'husk_tank_heavy';
    case 'enemy_aa_turret':
    case 'enemy_shutter_bunker':
      return 'husk_bunker';
    case 'enemy_fuel_depot':
    case 'enemy_bomb_depot':
      return 'husk_depot';
    case 'enemy_supply_convoy_truck':
      return 'husk_convoy';
    default:
      return 'none';
  }
}

/** Fallback semantic husk kind for same-tick spawn+kill ground enemies (by `SimEventSize`). */
export function huskKindForFallbackSize(size: SimEventSize): HuskKind {
  switch (size) {
    case 'small':
      return 'none';
    case 'medium':
      return 'husk_tank_light';
    case 'large':
      return 'husk_tank_heavy';
  }
}

/**
 * 3-stage Shutter Bunker pose helper, symmetric around the 0 / 180 cooldown seam.
 * Guards `undefined` (returns `'closed'`).
 */
export function shutterBunkerPose(attackTimer0: number | undefined): ShutterPose {
  if (attackTimer0 === undefined || !Number.isFinite(attackTimer0)) return 'closed';
  if (attackTimer0 <= 24 || attackTimer0 >= 164) return 'open';
  if (attackTimer0 <= 38 || attackTimer0 >= 150) return 'half';
  return 'closed';
}

/** Compute structural hull scar tier `0..3` from live boss core HP ratio. */
export function computeBossScarTier(coreHpSub: number, coreMaxHpSub: number): BossScarTier {
  if (coreMaxHpSub <= 0) return 0;
  const ratio = coreHpSub / coreMaxHpSub;
  if (ratio < 0.25) return 3;
  if (ratio < 0.45) return 2;
  if (ratio < 0.7) return 1;
  return 0;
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
  source: Readonly<Pick<PlayerState, 'x' | 'prevX' | 'loadout'>>,
  prevIdx?: PilotBankIndex,
): PilotBankIndex;
export function pilotBankIndex(
  source: Readonly<LivingWorldSystem> | Readonly<Pick<PlayerState, 'x' | 'prevX' | 'loadout'>>,
  pilotOrPrevIdx?: 0 | 1 | PilotBankIndex,
): PilotBankIndex {
  if ('pilotBankIndex' in source) {
    return source.pilotBankIndex((pilotOrPrevIdx ?? 0) as 0 | 1);
  }
  const denom = Math.max(256, source.loadout.moveSpeedFx);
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

/** Optional `Sector1TerrainField` extensions consumed without mutating frozen `types.ts`. */
interface TerrainFieldExt extends TerrainSurfaceSampler {
  setDestroyedBridges?(ids: ReadonlySet<number> | null): void;
  getRailStartWorldY?(): number | null;
  getApronStartWorldY?(): number | null;
  railBlendAt?(worldY: number): number;
}

interface CachedGroundSlot {
  active: boolean;
  consumed: boolean;
  uid: number;
  enemyId: EnemyId | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  path: EnemyPathKind;
}

interface BulletGroupScratch {
  uid: number;
  sumVx: number;
  sumVy: number;
  sumX: number;
  sumY: number;
  count: number;
}

interface BossLiveSnapshot {
  valid: boolean;
  bossId: BossId | null;
  xPx: number;
  yPx: number;
  wreckedSockets: [boolean, boolean, boolean, boolean];
  fullDismantled: boolean;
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
    n.y += 1.15;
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
  private sampler: TerrainSurfaceSampler;

  /** Dedicated 48-slot charred ground husk ring buffer (never evicted by craters or tread ruts). */
  readonly husks: HuskFx[];
  private huskCursor = 0;

  /** Collapsed bridge anchor IDs (pruned once `worldY < scrollPx - 120`). */
  readonly destroyedBridgeIds = new Set<number>();
  private readonly destroyedBridgeWorldY = new Map<number, number>();

  /** Charred pine canopy stamp IDs (pruned once `worldY < scrollPx - 120`). */
  readonly charredCanopyIds = new Set<number>();
  private readonly charredCanopyWorldY = new Map<number, number>();

  /** Active barrel recoil offsets keyed by `sourceEnemyUid`. */
  readonly recoil = new Map<number, RecoilState>();
  private readonly recoilReturnScratch = { x: 0, y: 0 };

  /** Decorative Armored Freight Train state (Sector 1 Seg 5–6 rail corridor). */
  readonly train: FreightTrainState = {
    active: false,
    x: TRAIN_TRACK_X,
    worldY: 0,
    cars: TRAIN_CARS,
    steamPhase: 0,
  };

  /** Smoothed pilot lateral banking values `[-1, 1]` and quantized poses `{-2..+2}`. */
  readonly bankSmooth: [number, number] = [0, 0];
  readonly bankIdx: [PilotBankIndex, PilotBankIndex] = [0, 0];

  /** `2 × 14`-node zero-GC wingtip contrail ring buffers per pilot. */
  private readonly contrails: readonly [
    readonly [ContrailRibbon, ContrailRibbon],
    readonly [ContrailRibbon, ContrailRibbon],
  ];

  /** Live Boss Colossus progression state (derived from `world.boss`). */
  readonly boss: BossLivingState = {
    armorBroken: false,
    shutterOpenT: 0,
    shutterAnimRemainingTicks: 0,
    scarTier: 0,
    wreckedSockets: [false, false, false, false],
    aliveHardpoints: 0,
  };

  /** 0–119 tick Boss Wreck Actor & chain-detonation sequencer. */
  readonly bossWreck: BossWreckState = {
    active: false,
    phase: 'inactive',
    ageTicks: 0,
    baseX: 0,
    baseY: 0,
    x: 0,
    y: 0,
    trembleX: 0,
    trembleY: 0,
    driftY: 0,
    showSplitHulk: false,
    splitGapPx: 0,
    fullDismantled: false,
    wreckedSockets: [false, false, false, false],
    detonationsFired: 0,
    implosionFired: false,
  };

  // Preallocated slot caches (zero per-tick allocations)
  private readonly groundCache: CachedGroundSlot[];
  private readonly seenInactiveSlotUid = new Int32Array(MAX_ENEMIES);
  private consumedDeadSlotTick = -1;
  private readonly consumedDeadSlotUids = new Set<number>();
  private readonly lastSeenBulletUid = new Int32Array(MAX_ENEMY_BULLETS);
  private readonly bulletGroupPool: BulletGroupScratch[];
  private readonly bulletGroupByUid = new Map<number, BulletGroupScratch>();
  private readonly canopyScratch: TerrainCanopyStamp[] = [];

  private lastObservedTick = -1;
  private lastScrollPx = 0;
  private lastWreckAge = -1;
  private fullDismantleBannerEmitted = false;
  private readonly lastLiveBoss: BossLiveSnapshot = {
    valid: false,
    bossId: null,
    xPx: PLAYFIELD_W * 0.5,
    yPx: 90,
    wreckedSockets: [false, false, false, false],
    fullDismantled: false,
  };

  constructor(sink: LivingWorldVfxSink, sampler: TerrainSurfaceSampler = DEFAULT_TERRAIN_SAMPLER) {
    this.sink = sink;
    this.sampler = sampler;

    this.husks = [];
    for (let i = 0; i < MAX_HUSKS; i++) {
      this.husks.push({
        active: false,
        kind: 'husk_tank_light',
        x: 0,
        y: 0,
        scrollAtSpawnPx: 0,
        ageTicks: 0,
        maxTicks: HUSK_MAX_TICKS,
        smokePhase: 0,
      });
    }

    this.groundCache = [];
    for (let i = 0; i < MAX_ENEMIES; i++) {
      this.groundCache.push({
        active: false,
        consumed: false,
        uid: 0,
        enemyId: null,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        path: 'scroll_ground',
      });
    }

    this.bulletGroupPool = [];
    for (let i = 0; i < 64; i++) {
      this.bulletGroupPool.push({ uid: 0, sumVx: 0, sumVy: 0, sumX: 0, sumY: 0, count: 0 });
    }

    this.contrails = [
      [makeContrailRibbon(), makeContrailRibbon()],
      [makeContrailRibbon(), makeContrailRibbon()],
    ];

    this.syncDestroyedBridges();
  }

  /** Replace or restore the terrain surface sampler without dropping state. */
  setTerrainSampler(sampler: TerrainSurfaceSampler | null): void {
    this.sampler = sampler ?? DEFAULT_TERRAIN_SAMPLER;
    this.syncDestroyedBridges();
  }

  private syncDestroyedBridges(): void {
    (this.sampler as TerrainFieldExt).setDestroyedBridges?.(this.destroyedBridgeIds);
  }

  get terrainSampler(): TerrainSurfaceSampler {
    return this.sampler;
  }

  /** Sample ground surface through the injected `TerrainSurfaceSampler`. */
  sampleSurface(screenX: number, screenY: number, scrollPx: number): SurfaceKind {
    return this.sampler.sampleSurface(screenX, screenY, scrollPx);
  }

  /** Full reset: clears all slot caches, ring buffers, bridges, canopies, train, contrails, and boss state. */
  reset(): void {
    this.lastObservedTick = -1;
    this.lastScrollPx = 0;
    this.huskCursor = 0;
    for (const h of this.husks) {
      h.active = false;
      h.ageTicks = 0;
      h.smokePhase = 0;
    }
    for (const c of this.groundCache) {
      c.active = false;
      c.consumed = false;
      c.uid = 0;
      c.enemyId = null;
    }
    this.seenInactiveSlotUid.fill(0);
    this.consumedDeadSlotTick = -1;
    this.consumedDeadSlotUids.clear();
    this.lastSeenBulletUid.fill(0);
    this.recoil.clear();
    this.bulletGroupByUid.clear();
    this.destroyedBridgeIds.clear();
    this.destroyedBridgeWorldY.clear();
    this.syncDestroyedBridges();
    this.charredCanopyIds.clear();
    this.charredCanopyWorldY.clear();

    this.train.active = false;
    this.train.x = TRAIN_TRACK_X;
    this.train.worldY = 0;
    this.train.cars = TRAIN_CARS;
    this.train.steamPhase = 0;

    this.bankSmooth[0] = 0;
    this.bankSmooth[1] = 0;
    this.bankIdx[0] = 0;
    this.bankIdx[1] = 0;
    clearContrailRibbon(this.contrails[0][0]);
    clearContrailRibbon(this.contrails[0][1]);
    clearContrailRibbon(this.contrails[1][0]);
    clearContrailRibbon(this.contrails[1][1]);

    this.boss.armorBroken = false;
    this.boss.shutterOpenT = 0;
    this.boss.shutterAnimRemainingTicks = 0;
    this.boss.scarTier = 0;
    this.boss.wreckedSockets[0] = false;
    this.boss.wreckedSockets[1] = false;
    this.boss.wreckedSockets[2] = false;
    this.boss.wreckedSockets[3] = false;
    this.boss.aliveHardpoints = 0;

    this.resetBossWreck();
    this.lastLiveBoss.valid = false;
    this.lastLiveBoss.bossId = null;
    this.lastLiveBoss.wreckedSockets[0] = false;
    this.lastLiveBoss.wreckedSockets[1] = false;
    this.lastLiveBoss.wreckedSockets[2] = false;
    this.lastLiveBoss.wreckedSockets[3] = false;
    this.lastLiveBoss.fullDismantled = false;
  }

  private resetBossWreck(): void {
    this.bossWreck.active = false;
    this.bossWreck.phase = 'inactive';
    this.bossWreck.ageTicks = 0;
    this.bossWreck.baseX = 0;
    this.bossWreck.baseY = 0;
    this.bossWreck.x = 0;
    this.bossWreck.y = 0;
    this.bossWreck.trembleX = 0;
    this.bossWreck.trembleY = 0;
    this.bossWreck.driftY = 0;
    this.bossWreck.showSplitHulk = false;
    this.bossWreck.splitGapPx = 0;
    this.bossWreck.fullDismantled = false;
    this.bossWreck.wreckedSockets[0] = false;
    this.bossWreck.wreckedSockets[1] = false;
    this.bossWreck.wreckedSockets[2] = false;
    this.bossWreck.wreckedSockets[3] = false;
    this.bossWreck.detonationsFired = 0;
    this.bossWreck.implosionFired = false;
    this.lastWreckAge = -1;
    this.fullDismantleBannerEmitted = false;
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

  /**
   * Handle `enemy_destroyed` for `e.kind === 'ground'`:
   * - Collapse any intact bridge within `34 px` & char canopies within `24 px`.
   * - Route surface through `sampler.sampleSurface()`: over `'water'`, suppress craters/husks
   *   and emit muted cyan-grey geyser + concentric ripple when `biome.waterKillGeysers`.
   * - Otherwise match newly inactive settled ground slot by exact fixed-point coordinates
   *   (consuming each match once, falling back by `e.size` on same-tick spawn+kill) and
   *   record the charred husk in the dedicated 48-slot ring buffer.
   */
  handleGroundDestroyed(
    e: Readonly<SimEvent>,
    world: Readonly<WorldState> | undefined,
    x: number,
    y: number,
    scrollPx: number,
  ): GroundDestroyedResult {
    const biome = world ? biomeForSector(world.timeline.sectorId) : BIOME_THEMES.emerald_foothills;
    const collapsedBridgeId = biome.hasDestructibleBridges
      ? this.tryCollapseBridgeNear(x, y, scrollPx)
      : null;
    this.charCanopiesNear(x, y, scrollPx);

    const surface = this.sampler.sampleSurface(x, y, scrollPx);
    if (surface === 'water') {
      if (biome.waterKillGeysers) {
        this.emitWaterGeyserAndRipple(x, y, scrollPx);
      }
      return {
        surface,
        waterKill: biome.waterKillGeysers,
        spawnCrater: false,
        huskKind: 'none',
        collapsedBridgeId,
      };
    }

    const huskKind = this.resolveGroundHuskKind(e, world);
    if (huskKind !== 'none') {
      this.spawnHusk(huskKind, x, y, scrollPx);
    }
    return {
      surface,
      waterKill: false,
      spawnCrater: true,
      huskKind,
      collapsedBridgeId,
    };
  }

  /** Collapse nearby bridge (if biome allows) and char canopies within `24 px` on bombs. */
  handleBombBlast(x: number, y: number, scrollPx: number, world?: Readonly<WorldState>): void {
    const biome = world ? biomeForSector(world.timeline.sectorId) : BIOME_THEMES.emerald_foothills;
    if (biome.hasDestructibleBridges) {
      this.tryCollapseBridgeNear(x, y, scrollPx);
    }
    this.charCanopiesNear(x, y, scrollPx);
  }

  /** Char pine canopies within `24 px` of an explosion. */
  charCanopiesNear(x: number, y: number, scrollPx: number): number {
    this.canopyScratch.length = 0;
    const count = this.sampler.queryCanopiesNear(x, y, scrollPx, CANOPY_CHAR_RADIUS_PX, this.canopyScratch);
    let newlyCharred = 0;
    for (let i = 0; i < count; i++) {
      const stamp = this.canopyScratch[i];
      if (!stamp) continue;
      if (!this.charredCanopyIds.has(stamp.id)) {
        this.charredCanopyIds.add(stamp.id);
        this.charredCanopyWorldY.set(stamp.id, stamp.worldY);
        newlyCharred++;
      }
    }
    return newlyCharred;
  }

  /** Kick off the 24-tick sliding blast-shutter animation + twin horizontal pressurized steam jets. */
  handleBossArmorBroken(x: number, y: number): void {
    this.boss.armorBroken = true;
    this.boss.shutterAnimRemainingTicks = BOSS_SHUTTER_ANIM_TICKS;
    this.boss.shutterOpenT = 0;
    // Twin horizontal pressurized steam jets venting from left & right shutter seams.
    this.sink.spawnSteamArc(
      'steam_jet',
      x - 10,
      y,
      x - 36,
      y,
      -1.8,
      -0.15,
      4,
      V03_LIVING.steamMid,
      V03_LIVING.steamLight,
      24,
    );
    this.sink.spawnSteamArc(
      'steam_jet',
      x + 10,
      y,
      x + 36,
      y,
      1.8,
      -0.15,
      4,
      V03_LIVING.steamMid,
      V03_LIVING.steamLight,
      24,
    );
  }

  /**
   * Handle `boss_defeated` event: replaces the legacy 4-burst handler so there are no
   * double explosions. Emits the conditional `FULL DISMANTLE!` banner and seeds the
   * 0–119 tick chain-detonation sequencer (which is clocked from `sectorClearGraceTicks`).
   */
  handleBossDefeated(e: Readonly<SimEvent>, world: Readonly<WorldState> | undefined, x: number, y: number): void {
    const full = e.kind === 'full_dismantle' || (world?.boss.fullDismantled ?? false);
    if (full && !this.fullDismantleBannerEmitted) {
      this.fullDismantleBannerEmitted = true;
      this.sink.spawnCallout('FULL DISMANTLE!', FX.fireYellow, PLAYFIELD_W / 2, PLAYFIELD_H / 2 - 40, true);
    }
    // Capture coordinates immediately in case `world.boss` wasn't observed before defeat.
    if (!this.lastLiveBoss.valid) {
      this.lastLiveBoss.xPx = x;
      this.lastLiveBoss.yPx = y;
      this.lastLiveBoss.fullDismantled = full;
    } else {
      this.lastLiveBoss.fullDismantled = full || this.lastLiveBoss.fullDismantled;
    }
  }

  // ── Exact Settled-Slot Ground Husk Matching ────────────────────────────────

  private resolveGroundHuskKind(e: Readonly<SimEvent>, world?: Readonly<WorldState>): HuskKind {
    if (e.tick !== this.consumedDeadSlotTick) {
      this.consumedDeadSlotTick = e.tick;
      this.consumedDeadSlotUids.clear();
    }

    if (world) {
      const scrollSpeedFx = world.timeline.scrollSpeedFx;
      const enemies = world.pools.enemies;
      const limit = Math.min(this.groundCache.length, enemies.length);

      // Pass 1: exact moved fixed-point coordinates (`cached.x + cached.vx`, `cached.y + cached.vy + scrollSpeedFx`).
      for (let i = 0; i < limit; i++) {
        const cached = this.groundCache[i]!;
        if (!cached.active || cached.consumed) continue;
        const slot = enemies[i]!;
        // Must be newly inactive (or recycled with a different uid) this tick.
        if (slot.active && slot.uid === cached.uid) continue;
        const moveY = cached.path === 'scroll_ground' ? cached.vy + scrollSpeedFx : cached.vy;
        if (cached.x + cached.vx === e.xFx && cached.y + moveY === e.yFx) {
          cached.consumed = true;
          this.consumedDeadSlotUids.add(cached.uid);
          return huskKindForEnemyId(cached.enemyId);
        }
      }

      // Pass 2: exact unmoved coordinates (covers kills on ticks where slot did not step before death).
      for (let i = 0; i < limit; i++) {
        const cached = this.groundCache[i]!;
        if (!cached.active || cached.consumed) continue;
        const slot = enemies[i]!;
        if (slot.active && slot.uid === cached.uid) continue;
        if (cached.x === e.xFx && cached.y === e.yFx) {
          cached.consumed = true;
          this.consumedDeadSlotUids.add(cached.uid);
          return huskKindForEnemyId(cached.enemyId);
        }
      }

      // Pass 3: exact spawn-tick kills — `freeSlot()` retains `enemyId`, `uid`, `x`, `y`, `layer`
      // on newly inactive slots; match exact `(xFx, yFx)` once per slot UID per tick before size fallback.
      for (let i = 0; i < limit; i++) {
        const slot = enemies[i]!;
        if (
          slot.active ||
          slot.bossPartId !== null ||
          slot.layer !== 'ground' ||
          slot.uid <= 0 ||
          slot.enemyId === null
        ) {
          continue;
        }
        if (slot.uid === this.seenInactiveSlotUid[i] || this.consumedDeadSlotUids.has(slot.uid)) {
          continue;
        }
        if (slot.x === e.xFx && slot.y === e.yFx) {
          this.consumedDeadSlotUids.add(slot.uid);
          return huskKindForEnemyId(slot.enemyId);
        }
      }
    }

    // Fallback when no live or newly inactive slot matches (e.g. recycled slot or synthetic event).
    return huskKindForFallbackSize(e.size);
  }

  private spawnHusk(kind: ActiveHuskKind, x: number, y: number, scrollPx: number): void {
    const slot = this.husks[this.huskCursor]!;
    this.huskCursor = (this.huskCursor + 1) % MAX_HUSKS;
    slot.active = true;
    slot.kind = kind;
    slot.x = Math.round(x);
    slot.y = Math.round(y);
    slot.scrollAtSpawnPx = scrollPx;
    slot.ageTicks = 0;
    slot.maxTicks = HUSK_MAX_TICKS;
    slot.smokePhase = Math.floor(this.sink.rand() * 18);
  }

  // ── Bridges & Water Geysers ────────────────────────────────────────────────

  private tryCollapseBridgeNear(x: number, y: number, scrollPx: number): number | null {
    const bridge = this.sampler.findBridgeNear(x, y, scrollPx, BRIDGE_COLLAPSE_PAD_PX);
    if (!bridge || this.destroyedBridgeIds.has(bridge.id)) return null;

    this.destroyedBridgeIds.add(bridge.id);
    this.destroyedBridgeWorldY.set(bridge.id, bridge.worldY);
    this.syncDestroyedBridges();

    const screenY = scrollPx + PLAYFIELD_H - bridge.worldY;
    const bx = bridge.centerX;

    // 4 spinning structural steel girders flying outward.
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + 0.35 + this.srand() * 0.25;
      const spd = 1.1 + this.sink.rand() * 1.1;
      this.sink.spawnDebris(
        'girder',
        bx + this.srand() * 8,
        screenY + this.srand() * 4,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd - 0.3,
        this.srand() * 0.26,
        34 + Math.round(this.sink.rand() * 12),
        V03_LIVING.bridgeLight,
        scrollPx,
        1,
      );
    }

    // Twin muted cyan-grey water geysers & concentric ripples flanking the collapsed span.
    const halfSpan = Math.max(8, Math.min(18, Math.round(bridge.spanW * 0.25)));
    this.emitWaterGeyserAndRipple(bx - halfSpan, screenY, scrollPx);
    this.emitWaterGeyserAndRipple(bx + halfSpan, screenY, scrollPx);
    return bridge.id;
  }

  private emitWaterGeyserAndRipple(x: number, y: number, scrollPx: number): void {
    this.sink.spawnWaterFx('geyser', x, y, 7, 20 + Math.round(this.sink.rand() * 8), 22, scrollPx);
    this.sink.spawnWaterFx('ripple', x, y, 18 + Math.round(this.sink.rand() * 6), 0, 26, scrollPx);
  }

  // ── Per-Tick World Observation (strictly read-only) ────────────────────────

  observeWorld(world: Readonly<WorldState>): void {
    this.checkTickReset(world);
    const isFirstAttach = this.lastObservedTick === -1 && world.tick > 0;
    const scrollPx = world.timeline.totalScrollPxFx / FX_SCALE;
    const tickAdvanced = world.tick > this.lastObservedTick;
    this.lastObservedTick = world.tick;
    this.lastScrollPx = scrollPx;

    this.sampler.observeTimeline(world.timeline.sectorId, world.timeline.segmentIndex, scrollPx);
    this.syncDestroyedBridges();

    this.observeBulletSpawns(world, isFirstAttach);
    this.refreshGroundCache(world);
    this.observePilots(world, tickAdvanced);
    this.observeFreightTrain(world, scrollPx, tickAdvanced);
    this.observeBoss(world, isFirstAttach);
    this.pruneOffscreenDestroyed(scrollPx);
  }

  private observeBulletSpawns(world: Readonly<WorldState>, isFirstAttach: boolean): void {
    const bullets = world.pools.enemyBullets;
    const limit = Math.min(bullets.length, this.lastSeenBulletUid.length);
    const bossCoreUid = world.boss.coreUid;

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
      this.sink.spawnEnemyMuzzle(tipX, tipY, dirX, dirY, ENEMY_MUZZLE_MAX_TICKS);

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

  private refreshGroundCache(world: Readonly<WorldState>): void {
    const enemies = world.pools.enemies;
    const limit = Math.min(this.groundCache.length, enemies.length);
    for (let i = 0; i < limit; i++) {
      const en = enemies[i]!;
      const cached = this.groundCache[i]!;
      if (en.active && en.bossPartId === null && en.layer === 'ground' && en.enemyId !== null) {
        cached.active = true;
        cached.consumed = false;
        cached.uid = en.uid;
        cached.enemyId = en.enemyId;
        cached.x = en.x;
        cached.y = en.y;
        cached.vx = en.vx;
        cached.vy = en.vy;
        cached.path = en.path;
      } else {
        cached.active = false;
        cached.consumed = false;
        cached.uid = 0;
        cached.enemyId = null;
      }
      this.seenInactiveSlotUid[i] = !en.active ? en.uid : 0;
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
      const denom = Math.max(256, p.loadout.moveSpeedFx);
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
          const halfSpan = 10 - Math.abs(this.bankIdx[i]!) * 1.5;
          const nodeAlpha = dashing ? 0.52 : 0.36;
          const pair = this.contrails[i as 0 | 1];
          pushContrailNode(pair[0], px - halfSpan, py + 4, nodeAlpha);
          pushContrailNode(pair[1], px + halfSpan, py + 4, nodeAlpha);
        }
      }
    }
  }

  private observeFreightTrain(world: Readonly<WorldState>, scrollPx: number, tickAdvanced: boolean): void {
    const biome = biomeForSector(world.timeline.sectorId);
    const seg = world.timeline.segmentIndex;
    const ext = this.sampler as TerrainFieldExt;
    const railStartWorldY = ext.getRailStartWorldY ? ext.getRailStartWorldY() : null;
    const apronStartWorldY = ext.getApronStartWorldY ? ext.getApronStartWorldY() : null;
    const minEstablishedRailY =
      railStartWorldY !== null ? railStartWorldY + TRAIN_RAIL_ESTABLISHED_OFFSET_PX : -Infinity;
    const minSpawnWorldY =
      railStartWorldY !== null ? railStartWorldY + TRAIN_RAIL_SPAWN_LEAD_PX : -Infinity;

    // Sector 1 Seg 5–6 (`segmentIndex` 4 & 5) strictly before Seg 7 Fortress Apron enters.
    const inCorridor =
      biome.hasRailCorridor &&
      !world.timeline.isBossSegment &&
      apronStartWorldY === null &&
      (seg === 4 || seg === 5 || (seg < 6 && this.sampler.sampleSurface(TRAIN_TRACK_X, PLAYFIELD_H * 0.5, scrollPx) === 'rail'));

    if (inCorridor) {
      if (!this.train.active) {
        this.train.active = true;
        this.train.x = TRAIN_TRACK_X;
        this.train.cars = TRAIN_CARS;
        this.train.steamPhase = 0;
        this.train.worldY = Math.max(scrollPx + PLAYFIELD_H + 24, minSpawnWorldY);
      }
      if (tickAdvanced && world.hitStopTicks === 0) {
        this.train.worldY = Math.max(minEstablishedRailY, this.train.worldY - TRAIN_WORLD_DRIFT_PER_TICK);
        this.train.steamPhase = (this.train.steamPhase + 1) % 360;
        const screenY = scrollPx + PLAYFIELD_H - this.train.worldY;
        const tailMargin = TRAIN_CARS * TRAIN_CAR_SPACING_PX + 36;
        if (screenY > PLAYFIELD_H + tailMargin) {
          this.train.worldY = Math.max(scrollPx + PLAYFIELD_H + 24, minSpawnWorldY);
        } else if (screenY >= -16 && screenY <= PLAYFIELD_H + 16 && this.train.steamPhase % 10 === 0) {
          this.sink.spawnSmokePuff(
            this.train.x + this.srand() * 2,
            screenY - 6,
            0.2 + this.sink.rand() * 0.25,
            -0.35 - this.sink.rand() * 0.2,
            7 + Math.round(this.sink.rand() * 3),
            0.3,
            V03_LIVING.steamMid,
            26,
            scrollPx,
          );
        }
      }
    } else if (this.train.active) {
      if (
        world.timeline.isBossSegment ||
        seg < 4 ||
        (apronStartWorldY !== null && this.train.worldY > apronStartWorldY)
      ) {
        this.train.active = false;
      } else if (tickAdvanced && world.hitStopTicks === 0) {
        this.train.worldY = Math.max(minEstablishedRailY, this.train.worldY - TRAIN_WORLD_DRIFT_PER_TICK);
        const screenY = scrollPx + PLAYFIELD_H - this.train.worldY;
        if (screenY > PLAYFIELD_H + TRAIN_CARS * TRAIN_CAR_SPACING_PX + 36 || screenY < -140) {
          this.train.active = false;
        }
      }
    }
  }

  private observeBoss(world: Readonly<WorldState>, isFirstAttach: boolean): void {
    const b = world.boss;

    if (b.active && !b.defeated && !b.timedOut) {
      if (this.bossWreck.active) this.resetBossWreck();
      this.fullDismantleBannerEmitted = false;

      // Steady armor-broken state derived directly from live `world.boss`.
      const armorBroken = b.totalHardpoints > 0 && b.destroyedHardpoints >= b.totalHardpoints;
      this.boss.armorBroken = armorBroken;
      if (armorBroken) {
        if (this.boss.shutterAnimRemainingTicks > 0) {
          this.boss.shutterOpenT = Math.min(1, 1 - this.boss.shutterAnimRemainingTicks / BOSS_SHUTTER_ANIM_TICKS);
        } else {
          this.boss.shutterOpenT = 1;
        }
      } else {
        this.boss.shutterAnimRemainingTicks = 0;
        this.boss.shutterOpenT = 0;
      }

      this.boss.scarTier = computeBossScarTier(b.coreHpSub, b.coreMaxHpSub);

      // Derive wrecked sockets from live `world.pools.enemies` slots 0..BOSS_RESERVED_SLOTS-1.
      let aliveMask = 0;
      let aliveCount = 0;
      const limit = Math.min(BOSS_RESERVED_SLOTS, world.pools.enemies.length);
      for (let i = 0; i < limit; i++) {
        const slot = world.pools.enemies[i]!;
        if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
        for (let k = 0; k < 4; k++) {
          if (slot.bossPartId === BOSS_SOCKET_PART_IDS[k]) {
            aliveMask |= 1 << k;
            aliveCount++;
          }
        }
      }
      this.boss.aliveHardpoints = aliveCount;
      for (let k = 0; k < 4; k++) {
        this.boss.wreckedSockets[k] = (aliveMask & (1 << k)) === 0;
      }

      // Capture last live articulation snapshot for seamless defeat transition even if event dropped.
      this.lastLiveBoss.valid = true;
      this.lastLiveBoss.bossId = b.bossId;
      this.lastLiveBoss.xPx = b.x / FX_SCALE;
      this.lastLiveBoss.yPx = b.y / FX_SCALE;
      this.lastLiveBoss.wreckedSockets[0] = this.boss.wreckedSockets[0];
      this.lastLiveBoss.wreckedSockets[1] = this.boss.wreckedSockets[1];
      this.lastLiveBoss.wreckedSockets[2] = this.boss.wreckedSockets[2];
      this.lastLiveBoss.wreckedSockets[3] = this.boss.wreckedSockets[3];
      this.lastLiveBoss.fullDismantled = b.fullDismantled;
      return;
    }

    // Defeated boss → clock the 0–119 tick Boss Wreck Actor strictly from `sectorClearGraceTicks`.
    if (b.defeated && !b.timedOut && world.timeline.sectorClearGraceTicks > 0) {
      const age = Math.max(
        0,
        Math.min(SECTOR_CLEAR_GRACE_TICKS - 1, SECTOR_CLEAR_GRACE_TICKS - world.timeline.sectorClearGraceTicks),
      );
      if (!this.bossWreck.active) {
        const baseX = this.lastLiveBoss.valid ? this.lastLiveBoss.xPx : b.x / FX_SCALE;
        const baseY = this.lastLiveBoss.valid ? this.lastLiveBoss.yPx : b.y / FX_SCALE;
        const fullDismantled = b.fullDismantled || this.lastLiveBoss.fullDismantled;
        this.bossWreck.active = true;
        this.bossWreck.baseX = baseX;
        this.bossWreck.baseY = baseY;
        this.bossWreck.x = baseX;
        this.bossWreck.y = baseY;
        this.bossWreck.fullDismantled = fullDismantled;
        for (let k = 0; k < 4; k++) {
          this.bossWreck.wreckedSockets[k] = fullDismantled ? true : this.lastLiveBoss.wreckedSockets[k]!;
        }
        if (isFirstAttach && age > 0) {
          // Mid-wreck attach (e.g. tick 110): initialize pose & counters directly without
          // replaying past chain detonations, arcs, or implosion explosions.
          this.bossWreck.detonationsFired =
            age < 12 ? 0 : Math.min(BOSS_CHAIN_BLAST_POINTS.length, Math.floor((age - 12) / 4) + 1);
          this.bossWreck.implosionFired = age >= 68;
          this.lastWreckAge = age;
          this.fullDismantleBannerEmitted = fullDismantled;
        } else {
          this.lastWreckAge = -1;
          // Fallback banner emission if `boss_defeated` event was dropped from a full event ring.
          if (fullDismantled && !this.fullDismantleBannerEmitted) {
            this.fullDismantleBannerEmitted = true;
            this.sink.spawnCallout('FULL DISMANTLE!', FX.fireYellow, PLAYFIELD_W / 2, PLAYFIELD_H / 2 - 40, true);
          }
        }
      }

      this.advanceBossWreckToAge(age);
      return;
    }

    // Clear wreck state once boss is no longer defeated (e.g., advanced to next sector).
    if (!b.defeated && this.bossWreck.active) {
      this.resetBossWreck();
    }
  }

  private advanceBossWreckToAge(targetAge: number): void {
    const w = this.bossWreck;
    // Process any newly reached integer sequencer ages strictly once (hit-stop / pause safe!).
    for (let age = this.lastWreckAge + 1; age <= targetAge; age++) {
      this.triggerBossWreckTick(age);
    }
    if (targetAge > this.lastWreckAge) {
      this.lastWreckAge = targetAge;
    }

    w.ageTicks = targetAge;
    if (targetAge < 12) {
      w.phase = 'seizure';
      w.showSplitHulk = false;
      w.driftY = 0;
      w.splitGapPx = 0;
      w.trembleX = (targetAge & 1) === 0 ? -1 : 1;
      w.trembleY = ((targetAge >> 1) & 1) === 0 ? -1 : 1;
      w.x = w.baseX + w.trembleX;
      w.y = w.baseY + w.trembleY;
    } else if (targetAge < 68) {
      w.phase = 'chain_detonation';
      w.showSplitHulk = false;
      w.driftY = 0;
      w.splitGapPx = 0;
      const blastTick = (targetAge - 12) % 4 === 0 && targetAge <= 64;
      w.trembleX = blastTick ? ((targetAge & 4) === 0 ? -1 : 1) : 0;
      w.trembleY = blastTick ? -1 : 0;
      w.x = w.baseX + w.trembleX;
      w.y = w.baseY + w.trembleY;
    } else if (targetAge < 82) {
      w.phase = 'implosion';
      w.showSplitHulk = false;
      w.driftY = 0;
      w.splitGapPx = 0;
      w.trembleX = 0;
      w.trembleY = 0;
      w.x = w.baseX;
      w.y = w.baseY;
    } else {
      const hulkTicks = targetAge - 82;
      w.phase = 'split_hulk';
      w.showSplitHulk = true;
      w.trembleX = 0;
      w.trembleY = 0;
      w.driftY = hulkTicks * 0.65;
      w.splitGapPx = Math.min(14, 2 + hulkTicks * 0.35);
      w.x = w.baseX;
      w.y = w.baseY + w.driftY;
    }
  }

  private triggerBossWreckTick(age: number): void {
    const w = this.bossWreck;
    const bx = w.baseX;
    const by = w.baseY;

    // Ticks 0–12: seizure tremble + blue electrical arcs across sockets.
    if (age < 12) {
      if (age % 2 === 0) {
        const sA = BOSS_SOCKET_OFFSETS[(age >> 1) % 4]!;
        const sB = BOSS_SOCKET_OFFSETS[((age >> 1) + 1) % 4]!;
        this.sink.spawnSteamArc(
          'electric_arc',
          bx + sA[0],
          by + sA[1],
          bx + sB[0],
          by + sB[1],
          0,
          0,
          2,
          V03_LIVING.arcOuter,
          V03_LIVING.arcCore,
          6,
        );
        this.sink.spawnSteamArc(
          'electric_arc',
          bx,
          by,
          bx + sA[0],
          by + sA[1],
          0,
          0,
          2,
          V03_LIVING.arcOuter,
          V03_LIVING.arcCore,
          5,
        );
        this.sink.addShake(0.06);
      }
      return;
    }

    // Ticks 12–68: 14-point port→starboard sweeping multi-stage detonations + armor plates + micro-shake.
    if (age < 68) {
      const offset = age - 12;
      if (offset % 4 === 0) {
        const blastIdx = offset / 4;
        const pt = BOSS_CHAIN_BLAST_POINTS[blastIdx];
        if (pt) {
          const ex = bx + pt[0];
          const ey = by + pt[1];
          w.detonationsFired++;
          this.sink.spawnExplosion(blastIdx % 3 === 0 ? 'large' : 'medium', ex, ey, 0, null, 1);
          for (let d = 0; d < 2; d++) {
            const ang = this.sink.rand() * Math.PI * 2;
            const spd = 1.4 + this.sink.rand() * 1.4;
            this.sink.spawnDebris(
              'armor_plate',
              ex,
              ey,
              Math.cos(ang) * spd,
              Math.sin(ang) * spd,
              this.srand() * 0.3,
              32 + Math.round(this.sink.rand() * 14),
              V03_LIVING.huskRim,
              null,
              1,
            );
          }
          this.sink.spawnSmokePuff(
            ex,
            ey,
            this.srand() * 0.25,
            -0.3 - this.sink.rand() * 0.2,
            10 + Math.round(this.sink.rand() * 4),
            0.34,
            V03_LIVING.smokeMid,
            30,
            null,
          );
          this.sink.addShake(0.14);
        }
      }
      return;
    }

    // Ticks 68–82: white-gold reactor implosion + dual shockwave rings (72 px & 110 px) + controlled flash.
    if (age === 68 && !w.implosionFired) {
      w.implosionFired = true;
      this.sink.spawnExplosion('large', bx, by, 0, null, 1.5);
      this.sink.spawnSparks(bx, by, 24, 3.0, 26, false, FX.fireYellow, FX.flashCream);
      this.sink.spawnBossShockwaveRing(bx, by, BOSS_IMPLOSION_RING_INNER_R, 18, FX.flashCream, 0);
      this.sink.spawnBossShockwaveRing(bx, by, BOSS_IMPLOSION_RING_OUTER_R, 24, FX.ringWarm, 3);
      this.sink.triggerControlledFlash(BOSS_IMPLOSION_FLASH_CAP);
      this.sink.addShake(0.55);
      for (let d = 0; d < 6; d++) {
        const ang = (d * Math.PI) / 3 + this.srand() * 0.25;
        const spd = 1.8 + this.sink.rand() * 1.4;
        this.sink.spawnDebris(
          d % 2 === 0 ? 'armor_plate' : 'hull_shard',
          bx,
          by,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd,
          this.srand() * 0.35,
          38 + Math.round(this.sink.rand() * 12),
          V03_LIVING.huskRim,
          null,
          1,
        );
      }
      return;
    }

    if (age > 68 && age < 82) {
      if (age % 3 === 0) {
        const s = BOSS_SOCKET_OFFSETS[age % 4]!;
        this.sink.spawnSteamArc(
          'electric_arc',
          bx,
          by,
          bx + s[0] * 0.8,
          by + s[1] * 0.8,
          0,
          0,
          1.5,
          V03_LIVING.arcOuter,
          V03_LIVING.arcCore,
          4,
        );
      }
      return;
    }

    // Ticks 82–119: split blackened hulk drifting smoothly downward, emitting lazy dark smoke.
    if (age >= 82 && (age - 82) % 4 === 0) {
      const driftY = (age - 82) * 0.65;
      const gap = Math.min(14, 2 + (age - 82) * 0.35);
      const side = ((age - 82) & 4) === 0 ? -1 : 1;
      this.sink.spawnSmokePuff(
        bx + side * (gap + 8) + this.srand() * 4,
        by + driftY + this.srand() * 4,
        this.srand() * 0.2,
        -0.35 - this.sink.rand() * 0.2,
        10 + Math.round(this.sink.rand() * 4),
        0.34,
        V03_LIVING.smokeDeep,
        32,
        null,
      );
    }
  }

  private pruneOffscreenDestroyed(scrollPx: number): void {
    const cutoff = scrollPx - OFFSCREEN_PRUNE_MARGIN_PX;
    let bridgeChanged = false;
    for (const [id, wy] of this.destroyedBridgeWorldY) {
      if (wy < cutoff) {
        this.destroyedBridgeWorldY.delete(id);
        this.destroyedBridgeIds.delete(id);
        bridgeChanged = true;
      }
    }
    if (bridgeChanged) {
      this.syncDestroyedBridges();
    }
    for (const [id, wy] of this.charredCanopyWorldY) {
      if (wy < cutoff) {
        this.charredCanopyWorldY.delete(id);
        this.charredCanopyIds.delete(id);
      }
    }
  }

  // ── Cosmetic Step (never reads or writes WorldState) ───────────────────────

  step(): void {
    // 1. Decay enemy barrel recoil offsets over 6 ticks.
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

    // 2. Advance 24-tick boss blast-shutter slide animation.
    if (this.boss.shutterAnimRemainingTicks > 0) {
      this.boss.shutterAnimRemainingTicks--;
      this.boss.shutterOpenT = Math.min(1, 1 - this.boss.shutterAnimRemainingTicks / BOSS_SHUTTER_ANIM_TICKS);
    } else if (this.boss.armorBroken) {
      this.boss.shutterOpenT = 1;
    }

    // 3. Age charred ground husks & emit lazy dark smoke (alpha <= 0.40).
    for (const h of this.husks) {
      if (!h.active) continue;
      h.ageTicks++;
      if (h.ageTicks >= h.maxTicks) {
        h.active = false;
        continue;
      }
      const screenY = h.y + (this.lastScrollPx - h.scrollAtSpawnPx);
      if (screenY > PLAYFIELD_H + 40) {
        h.active = false;
        continue;
      }
      if ((h.ageTicks + h.smokePhase) % 18 === 0 && screenY >= -20) {
        this.sink.spawnSmokePuff(
          h.x + this.srand() * 3,
          h.y - 2,
          0.12 + this.srand() * 0.15,
          -0.3 - this.sink.rand() * 0.2,
          8 + Math.round(this.sink.rand() * 3),
          Math.min(HUSK_SMOKE_MAX_ALPHA, 0.28 + this.sink.rand() * 0.1),
          this.sink.rand() < 0.5 ? V03_LIVING.smokeDeep : V03_LIVING.smokeMid,
          28,
          h.scrollAtSpawnPx,
        );
      }
    }

    // 4. Advance wingtip contrail ribbons.
    stepContrailRibbon(this.contrails[0][0]);
    stepContrailRibbon(this.contrails[0][1]);
    stepContrailRibbon(this.contrails[1][0]);
    stepContrailRibbon(this.contrails[1][1]);
  }

  activeHuskCount(): number {
    let n = 0;
    for (const h of this.husks) if (h.active) n++;
    return n;
  }
}
