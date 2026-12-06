/**
 * Fixed-capacity slot pools (AoS). `createPools()` pre-allocates every slot once and
 * allocs never allocate. Each `*_DEFAULTS` table is the single source of truth for its
 * slot shape: full resets, the WorldState schema rows and state hashing all derive
 * from it (completeness is compile-enforced via `satisfies Record<keyof Slot, unknown>`).
 */
import type {
  AltitudeLayer,
  BossPartId,
  EnemyBulletShape,
  EnemyId,
  EnemyPathKind,
  EvolutionId,
  GuaranteedDropKind,
  OrdnanceKind,
  WeaponId,
} from '@content/types';
import {
  BOSS_RESERVED_SLOTS,
  MAX_ENEMIES,
  MAX_ENEMY_BULLETS,
  MAX_HAZARDS,
  MAX_PICKUPS,
  MAX_PLAYER_SHOTS,
} from '@sim/constants';

export type PickupKind = 'power' | 'medal' | 'bomb' | 'salvage' | 'blueprint_fragment' | 'retrofit_crate';
export type HazardKind = 'napalm' | 'bomb_blast' | 'shatter_pulse' | 'thermal_aura' | 'swap_shockwave';
export type ExplosionSize = 'small' | 'medium' | 'large';
export type HitSource =
  | 'none'
  | 'shot'
  | 'wingman'
  | 'bomb'
  | 'bomb_shrapnel'
  | 'splash'
  | 'arc'
  | 'shockwave'
  | 'burn'
  | 'ram';

export interface EnemyBulletSlot {
  active: boolean;
  uid: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radiusFx: number;
  /** Capsule beam length in Fx (0 for point bullets). */
  lengthFx: number;
  damageSub: number;
  shape: EnemyBulletShape;
  ordnanceKind: OrdnanceKind;
  hpSub: number;
  maxHpSub: number;
  sourceEnemyUid: number;
  isBoss: boolean;
  isBeam: boolean;
  logicalBeamId: number;
  telegraphTicks: number;
  grazeEligible: boolean;
  /** Bit 0 = P1, bit 1 = P2. */
  grazedMask: number;
  ageTicks: number;
  maxAgeTicks: number;
  angleAng: number;
}

export interface PlayerShotSlot {
  active: boolean;
  uid: number;
  pilot: 0 | 1;
  weaponId: WeaponId;
  evolutionId: EvolutionId | null;
  weaponLevel: 1 | 2 | 3 | 4;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  originX: number;
  originY: number;
  radiusFx: number;
  damageSub: number;
  pierceRemaining: number;
  /** Cleared on alloc; callers keep at most 8 entries. */
  hitUids: number[];
  ageTicks: number;
  maxAgeTicks: number;
  rangeFx: number;
  hardRangeCapFx: number;
  isWingman: boolean;
  isShrapnel: boolean;
  /** Bomb-shrapnel retrofit shards: never damage boss parts (the bomb cap already covers those). */
  isBombShrapnel: boolean;
  isArc: boolean;
  ordnanceBreaker: boolean;
  homingTargetUid: number;
  retargetTimerTicks: number;
}

export interface EnemySlot {
  active: boolean;
  uid: number;
  enemyId: EnemyId | null;
  bossPartId: BossPartId | null;
  layer: AltitudeLayer;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hpSub: number;
  maxHpSub: number;
  armorBps: number;
  radiusFx: number;
  contactDamageSub: number;
  salvageValue: number;
  capacitorValue: number;
  score: number;
  explosionSize: ExplosionSize;
  path: EnemyPathKind;
  spawnX: number;
  spawnY: number;
  ageTicks: number;
  attackTimers: number[];
  burnTicks: number;
  burnDpsSub: number;
  burnPilot: 0 | 1;
  coopOnly: boolean;
  isBossAdd: boolean;
  guaranteedDrop: GuaranteedDropKind | null;
  medalCount: number;
  stateParam: number;
  lastHitSource: HitSource;
  shutterOpen: boolean;
}

export interface PickupSlot {
  active: boolean;
  uid: number;
  kind: PickupKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  ageTicks: number;
  magnetizedBy: -1 | 0 | 1;
}

export interface HazardSlot {
  active: boolean;
  uid: number;
  kind: HazardKind;
  pilot: -1 | 0 | 1;
  x: number;
  y: number;
  radiusFx: number;
  damageSub: number;
  remainingTicks: number;
  maxTicks: number;
  tickInterval: number;
  budgetRemainingSub: number;
}

export const ENEMY_BULLET_DEFAULTS = {
  active: true,
  uid: 0,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  radiusFx: 0,
  lengthFx: 0,
  damageSub: 0,
  shape: 'orb',
  ordnanceKind: 'none',
  hpSub: 0,
  maxHpSub: 0,
  sourceEnemyUid: -1,
  isBoss: false,
  isBeam: false,
  logicalBeamId: -1,
  telegraphTicks: 0,
  grazeEligible: true,
  grazedMask: 0,
  ageTicks: 0,
  maxAgeTicks: 0,
  angleAng: 0,
} as const satisfies Record<keyof EnemyBulletSlot, unknown>;

export const PLAYER_SHOT_DEFAULTS = {
  active: true,
  uid: 0,
  pilot: 0,
  weaponId: 'wpn_spread',
  evolutionId: null,
  weaponLevel: 1,
  x: 0,
  y: 0,
  prevX: 0,
  prevY: 0,
  vx: 0,
  vy: 0,
  originX: 0,
  originY: 0,
  radiusFx: 0,
  damageSub: 0,
  pierceRemaining: 0,
  hitUids: [],
  ageTicks: 0,
  maxAgeTicks: 0,
  rangeFx: 0,
  hardRangeCapFx: 0,
  isWingman: false,
  isShrapnel: false,
  isBombShrapnel: false,
  isArc: false,
  ordnanceBreaker: false,
  homingTargetUid: -1,
  retargetTimerTicks: 0,
} as const satisfies Record<keyof PlayerShotSlot, unknown>;

export const ENEMY_DEFAULTS = {
  active: true,
  uid: 0,
  enemyId: null,
  bossPartId: null,
  layer: 'ground',
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  hpSub: 0,
  maxHpSub: 0,
  armorBps: 0,
  radiusFx: 0,
  contactDamageSub: 0,
  salvageValue: 0,
  capacitorValue: 0,
  score: 0,
  explosionSize: 'small',
  path: 'straight',
  spawnX: 0,
  spawnY: 0,
  ageTicks: 0,
  attackTimers: [],
  burnTicks: 0,
  burnDpsSub: 0,
  burnPilot: 0,
  coopOnly: false,
  isBossAdd: false,
  guaranteedDrop: null,
  medalCount: 0,
  stateParam: 0,
  lastHitSource: 'none',
  shutterOpen: true,
} as const satisfies Record<keyof EnemySlot, unknown>;

export const PICKUP_DEFAULTS = {
  active: true,
  uid: 0,
  kind: 'power',
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  value: 0,
  ageTicks: 0,
  magnetizedBy: -1,
} as const satisfies Record<keyof PickupSlot, unknown>;

export const HAZARD_DEFAULTS = {
  active: true,
  uid: 0,
  kind: 'napalm',
  pilot: -1,
  x: 0,
  y: 0,
  radiusFx: 0,
  damageSub: 0,
  remainingTicks: 0,
  maxTicks: 0,
  tickInterval: 0,
  budgetRemainingSub: 0,
} as const satisfies Record<keyof HazardSlot, unknown>;

export interface SimPools {
  readonly enemyBullets: EnemyBulletSlot[];
  readonly playerShots: PlayerShotSlot[];
  readonly enemies: EnemySlot[];
  readonly pickups: PickupSlot[];
  readonly hazards: HazardSlot[];
}

/** Anything carrying the pools and the monotonic uid counter (WorldState satisfies it). */
export interface PoolHost {
  readonly pools: SimPools;
  nextUid: number;
  bulletAllocCursor?: number;
  bulletHighWater?: number;
}

type Defaults<S> = Readonly<Record<keyof S, unknown>>;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function freshSlot<S extends object>(defaults: Defaults<S>): S {
  const slot = { ...defaults } as S;
  const target = slot as unknown as Record<string, unknown>;
  const src = defaults as Record<string, unknown>;
  for (const key of Object.keys(defaults)) {
    if (Array.isArray(src[key])) target[key] = [];
  }
  (slot as { active: boolean }).active = false;
  return slot;
}

/** Full reset from the defaults table; array fields are truncated, never re-allocated. */
function resetSlot<S extends object>(slot: S, defaults: Defaults<S>): void {
  const target = slot as unknown as Record<string, unknown>;
  const src = defaults as Record<string, unknown>;
  for (const key of Object.keys(defaults)) {
    const d = src[key];
    if (Array.isArray(d)) (target[key] as unknown[]).length = 0;
    else target[key] = d;
  }
}

function createSlots<S extends object>(capacity: number, defaults: Defaults<S>): S[] {
  const slots: S[] = [];
  for (let i = 0; i < capacity; i++) slots.push(freshSlot(defaults));
  return slots;
}

export function createPools(): SimPools {
  return {
    enemyBullets: createSlots<EnemyBulletSlot>(MAX_ENEMY_BULLETS, ENEMY_BULLET_DEFAULTS),
    playerShots: createSlots<PlayerShotSlot>(MAX_PLAYER_SHOTS, PLAYER_SHOT_DEFAULTS),
    enemies: createSlots<EnemySlot>(MAX_ENEMIES, ENEMY_DEFAULTS),
    pickups: createSlots<PickupSlot>(MAX_PICKUPS, PICKUP_DEFAULTS),
    hazards: createSlots<HazardSlot>(MAX_HAZARDS, HAZARD_DEFAULTS),
  };
}

export function freeSlot(pool: readonly { active: boolean }[], index: number): void {
  const slot = pool[index];
  if (slot !== undefined) slot.active = false;
}

function findFree(pool: readonly { active: boolean }[], from: number, to: number): number {
  for (let i = from; i < to; i++) {
    if (!at(pool, i).active) return i;
  }
  return -1;
}

function claim<S extends { active: boolean; uid: number }>(
  host: PoolHost,
  pool: readonly S[],
  defaults: Defaults<S>,
  index: number,
): number {
  const slot = at(pool, index);
  resetSlot(slot, defaults);
  slot.uid = host.nextUid;
  host.nextUid = host.nextUid + 1;
  return index;
}

function allocRange<S extends { active: boolean; uid: number }>(
  host: PoolHost,
  pool: readonly S[],
  defaults: Defaults<S>,
  from: number,
  to: number,
): number {
  const index = findFree(pool, from, to);
  return index === -1 ? -1 : claim(host, pool, defaults, index);
}

function isRecyclableBullet(slot: EnemyBulletSlot): boolean {
  return slot.active && !slot.isBoss && !slot.isBeam && slot.ordnanceKind === 'none';
}

/**
 * Allocates an enemy bullet starting from the persisted, hashed circular cursor
 * `host.bulletAllocCursor` (O(1) amortized under normal load). When the pool is full,
 * deterministically recycles the oldest (lowest uid) active standard bullet. Boss, beam
 * and destructible-ordnance bullets are never recycled; returns -1 without mutating
 * cursor, high-water, or nextUid when none qualify (preserving state hash on failure).
 */
export function allocEnemyBullet(host: PoolHost): number {
  const pool = host.pools.enemyBullets;
  const len = pool.length;
  if (len === 0) return -1;
  const rawCursor = host.bulletAllocCursor ?? 0;
  const start = rawCursor >= 0 && rawCursor < len ? rawCursor : 0;

  let chosen = -1;
  for (let offset = 0; offset < len; offset++) {
    const idx = start + offset < len ? start + offset : start + offset - len;
    if (!at(pool, idx).active) {
      chosen = idx;
      break;
    }
  }

  let wasFull = false;
  if (chosen === -1) {
    wasFull = true;
    let oldest = -1;
    let oldestUid = 0;
    for (let i = 0; i < len; i++) {
      const slot = at(pool, i);
      if (isRecyclableBullet(slot) && (oldest === -1 || slot.uid < oldestUid)) {
        oldest = i;
        oldestUid = slot.uid;
      }
    }
    if (oldest === -1) return -1;
    chosen = oldest;
  }

  const index = claim(host, pool, ENEMY_BULLET_DEFAULTS, chosen);
  host.bulletAllocCursor = chosen + 1 < len ? chosen + 1 : 0;

  let activeCount = len;
  if (!wasFull) {
    activeCount = 0;
    for (let i = 0; i < len; i++) {
      if (at(pool, i).active) activeCount += 1;
    }
  }
  if (activeCount > (host.bulletHighWater ?? 0)) host.bulletHighWater = activeCount;
  return index;
}

export function allocPlayerShot(host: PoolHost): number {
  const pool = host.pools.playerShots;
  return allocRange(host, pool, PLAYER_SHOT_DEFAULTS, 0, pool.length);
}

/** Normal spawns: slots `BOSS_RESERVED_SLOTS..MAX_ENEMIES-1` only. */
export function allocEnemy(host: PoolHost): number {
  const pool = host.pools.enemies;
  return allocRange(host, pool, ENEMY_DEFAULTS, BOSS_RESERVED_SLOTS, pool.length);
}

/** Boss parts: slots `0..BOSS_RESERVED_SLOTS-1` only. */
export function allocBossEnemy(host: PoolHost): number {
  const pool = host.pools.enemies;
  return allocRange(host, pool, ENEMY_DEFAULTS, 0, BOSS_RESERVED_SLOTS);
}

export function allocPickup(host: PoolHost): number {
  const pool = host.pools.pickups;
  return allocRange(host, pool, PICKUP_DEFAULTS, 0, pool.length);
}

export function allocHazard(host: PoolHost): number {
  const pool = host.pools.hazards;
  return allocRange(host, pool, HAZARD_DEFAULTS, 0, pool.length);
}
