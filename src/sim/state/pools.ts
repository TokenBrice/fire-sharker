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
  GuaranteedDropKind,
  HazardShape,
  OrdnanceKind,
  WeaponId,
  WeaponLevel,
} from '@content/types';
import {
  BOSS_RESERVED_SLOTS,
  MAX_ENEMIES,
  MAX_ENEMY_BULLETS,
  MAX_HAZARDS,
  MAX_PICKUPS,
  MAX_PLAYER_SHOTS,
  TICK_NEVER,
} from '@sim/constants';
import { fxSegmentHitsCircle, fxWithinRadius, lowestSetBit, maxInt, minInt } from '@sim/math/fixed';

/** `shield_cell`: Salvage Rig Capacitor cell (`value` = raw Capacitor units). */
export type PickupKind = 'power' | 'medal' | 'bomb' | 'retrofit_crate' | 'medal_cache' | 'shield_cell';
export type HazardKind =
  | 'napalm'
  | 'bomb_blast'
  | 'shatter_pulse'
  | 'thermal_aura'
  | 'swap_shockwave'
  | 'cryo_zone'
  | 'slag_pool'
  | 'mortar_zone'
  /* ---- Core V2 stage mechanics (schema 8) ---- */
  | 'slag_jet'
  | 'lightning_column'
  | 'vortex_field'
  | 'searchlight_cone'
  | 'solid_wall'
  | 'trench_wall';
export type ExplosionSize = 'small' | 'medium' | 'large';
export type HitSource =
  | 'none'
  | 'shot'
  | 'interceptor'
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
  /** v0.4 Origin-Readability: beam tracks source muzzle every tick after boss/part motion. */
  bindToSource: boolean;
  /** v0.4 Rotating sweep-beam angular velocity (Angle1024/tick). */
  beamAngVelAng: number;
  /** v0.4 Braking ordnance countdown (ticks before decelerating to halt; 0 = disabled). */
  brakeAfterTicks: number;
  /** v0.4 Dual-source beam endpoint uid (e.g. S4 twin-core tether; -1 = single-source). */
  secondarySourceEnemyUid: number;
  /** v0.8 R2: emitter offset from `sourceEnemyUid` preserved by `syncBoundBossBeams` (Q24.8, 0 = hull centre). */
  bindOffsetXFx: number;
  bindOffsetYFx: number;
  /* ---- Core V2 stage mechanics & Boss Rig v2 (schema 8) ---- */
  /** Muzzle the round left from (Q24.8); a returning round flies back to it. */
  spawnXFx: number;
  spawnYFx: number;
  /** Returning ordnance: flies back toward its muzzle from this age (0 = never). */
  returnAfterTicks: number;
  /** Chain-detonation splash radius (Q24.8; 0 = none). */
  chainRadiusFx: number;
  /** Friendly fire: an active beam damages every boss part it crosses (credited to the nearest pilot). */
  friendlyFire: boolean;
  /** Boss part holding this round in a claw (-1 = none). */
  heldByEnemyUid: number;
  /** SubHp dealt to the holder when the held round detonates. */
  grabDamageSub: number;
}

export interface PlayerShotSlot {
  active: boolean;
  uid: number;
  pilot: 0 | 1;
  weaponId: WeaponId;
  weaponLevel: WeaponLevel;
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
  /** Ring-capped hit history (strictly `<= 8` entries; ring overwrite on persistent orbiters). */
  hitUids: number[];
  ageTicks: number;
  maxAgeTicks: number;
  rangeFx: number;
  hardRangeCapFx: number;
  /** Non-boss-only damage (flak shards, N1 payloads, N3 orbiters): never damages boss parts. */
  isShrapnel: boolean;
  /** Bomb-shrapnel shards: never damage boss parts and pay no weapon-level kill credit. */
  isBombShrapnel: boolean;
  /** Cuts destructible ordnance on contact (Backdraft, Thermal Aegis, Point-Defense Drone). */
  ordnanceBreaker: boolean;
  /** Ordnance-only interceptor (Point-Defense Drone): 0 enemy/boss damage, 0 standard bullet erasure. */
  isInterceptor: boolean;
  homingTargetUid: number;
  retargetTimerTicks: number;
  /** Seeker steering rate (Angle1024/tick). */
  turnRateAng: number;
  /** Heading angle (Angle1024) for nose-rotated seeker/ricochet projectiles. */
  angleAng: number;
  /** Armor penetration strictly against `e.armorBps` (never `coreArmorMultBps`). */
  armorPenBps: number;
  /** Remaining wall/enemy ricochet bounces. */
  ricochetRemaining: number;
  /** Projectile visual/behavioral class (0=default, 1=flamer core / heavy spear, 2=flamer sweep / mid chevron, 3=crescent / heavy cruise). */
  shotClass: number;
  /** Fire Shark Flamer tendril slot (-1 = non-flamer, 0..5 = tendril index). */
  tendrilIdx: number;
  /* ---- v0.7 Overhaul primitives (N1 FUSE / N2 ANCHOR / N3 ORBIT) ---- */
  /** Copy of the owner's Overhaul mask at spawn (hit-time card lookups; inherited by children). */
  upgradeMask: number;
  /** 0 = primary, 1 = N1 child (children never fuse again). */
  genDepth: number;
  /** `SHOT_BEHAVIOR` (0 standard, 1 FUSE, 2 ANCHOR, 3 ORBIT). */
  shotBehavior: number;
  /** `FUSE_MODE` bitmask. */
  fuseMode: number;
  fuseTicksRemaining: number;
  fuseTriggerRadiusFx: number;
  /** `FUSE_PAYLOAD` kind; also the lineage marker inherited by children (sub-shot caps count on it). */
  fusePayloadKind: number;
  /** `ANCHOR_STATE`. */
  anchorState: number;
  anchorTicksRemaining: number;
  anchorPulseInterval: number;
  anchorPulseTimer: number;
  anchorRadiusFx: number;
  orbitRadiusFx: number;
  orbitAngleAng: number;
  orbitAngVelAng: number;
  /** Tick the slot was (re)claimed; `genDepth === 1` children activate strictly after this tick. */
  spawnedTick: number;
  /* ---- Refit v2 ---- */
  /** Owner's FOCUS state when the shot was fired (Overhaul boss calibration models each focus state). */
  firedFocused: boolean;
  /** N3 orbit centre: `-1` = owner, `0` / `1` = that pilot, `2` = midpoint of both alive pilots (falls back to the owner). */
  orbitCenterPilot: number;
  /** Hits an armored boss core at full rate and keeps piercing (Rail Cannon slug only, D-072). */
  coreArmorBypass: boolean;
  /** Boss parts this shot may pass through before a boss part stops its pierce (Breach Cannon, Rail Cannon). */
  bossPartPierce: number;
  /**
   * Boss damage a piercing slug still carries into the next boss part: `-1` until it strikes one, then the overkill
   * the last part could not absorb (one boss budget per slug, D-032).
   */
  bossCarrySub: number;
  /**
   * Fired by a Module (Hijack Tether wingman): flat `damageSub` (no falloff), never runs the weapon's card hooks
   * and, with `isShrapnel`, never touches boss parts.
   */
  moduleShot: boolean;
  /**
   * Owner position the volley actually left from (the plane, or a live Phantom Echo), stamped by the weapon spawn
   * paths; the Overhaul boss calibration models the volley around it. `-1` = unstamped (pilots never sit below
   * `PLAYER_MIN_X_FX` / `PLAYER_MIN_Y_FX`): the calibration falls back to the owner's current position.
   */
  fireOwnerX: number;
  fireOwnerY: number;
  /**
   * Overhaul condition level (bps, `0..10_000`, D-076) stamped by the weapon handler at fire time: `0` = every card
   * condition unmet (the build's boss floor), `10_000` = fully met (its peak). A shot in flight keeps the level it
   * left with; the handler's `bossConditionBps` hook may refine it at hit time. Torch Bulwark LANCE stamps its heat
   * here (`heat / maxHeat`). `0` = unstamped.
   */
  conditionBps: number;
  /* ---- Roster v2 Kinetic Chakram (schema 10) ---- */
  /** Boomerang flight phase: 0 = outbound, 1 = apex hover, 2 = return. */
  returnPhase: number;
  /** Remaining apex hover ticks during `returnPhase === 1`. */
  apexTicks: number;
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
  /** Bonus Score paid on death (every reward yield is pure Score in v0.7). */
  scoreValue: number;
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
  /** Elite stage mini-boss flag (used for mid-screen hold on sea_drift / rail). */
  isMiniBoss: boolean;
  guaranteedDrop: GuaranteedDropKind | null;
  medalCount: number;
  stateParam: number;
  lastHitSource: HitSource;
  /** Pilot whose damage last struck this enemy (`-1` = none / non-pilot source). */
  lastHitPilot: 0 | 1 | -1;
  shutterOpen: boolean;
  /** Snapshot of boss-core armor lock at tick start (kept separate from turret `shutterOpen`). */
  coreArmoredAtTickStart: boolean;
  /** Spline flight path key (built-in `FlightPathId` or sector `'custom:N'`); `''` when not on a spline. */
  splinePathKey: string;
  /** Current spline leg index (clamped to the last leg once the path completes). */
  splineStepIdx: number;
  /** Ticks spent on the current spline leg. */
  splineStepTicks: number;
  /** Weapon gate for `path: 'spline'`: false while the active leg is authored `fireActive: false`. */
  splineFireActive: boolean;
  /** Squadron formation id (`0` = untracked). */
  formationId: number;
  /** Bonus drop paid by the Squadron-Wipe when every formation member is destroyed by the player. */
  formationDrop: GuaranteedDropKind | null;
  /** Linked-turret mount: `uid` of the parent hull this slot is welded to (`-1` = free-flying). */
  parentEnemyUid: number;
  /** Linked-turret mount: fixed offset from the parent hull position (Q24.8). */
  mountOffsetXFx: number;
  mountOffsetYFx: number;
  /**
   * v0.8 R1/R2 (D5) body-contact radius: rams, pilot push-outs and spline spawn edge clearance. `radiusFx` is the
   * player-shot hit radius, sized to the drawn sprite and never below this.
   */
  bodyRadiusFx: number;
  /**
   * v0.8 R1 spawn lead-in: ticks left before this unit reaches its authored spawn point. While > 0 it only slides by
   * (`leadInDxFx`, `leadInDyFx`) per tick from fully off-screen: age, path, shutter, attacks and culling all wait,
   * so everything after the authored spawn tick is unchanged.
   */
  leadInTicks: number;
  leadInDxFx: number;
  leadInDyFx: number;
  /** v0.8 R1: bit `i` picks the next muzzle of attack `i` when it lists two `emitters` (toggles per volley). */
  emitterFlipMask: number;
  /* ---- Refit v2 JAM / MARK (docs/archive/plans/refit-v2.md §4.3) ---- */
  /** JAM active while `tick < jamUntilTick`. */
  jamUntilTick: number;
  /** Attack-timer rate while jammed (0 = frozen, 5_000 = half rate); the lowest live jam wins. */
  jamScaleBps: number;
  /** Boss turrets / hardpoints / mini-bosses ignore new jams while `tick < jamImmuneUntilTick`. */
  jamImmuneUntilTick: number;
  /** Bit `p` = marked by pilot `p` (live while `tick < markUntilTick<p>`). */
  markMask: number;
  markUntilTick0: number;
  markUntilTick1: number;
  /* ---- Core V2 cross-lane contract (schema 8) ---- */
  /** `bossPresence`: 0 = live, 1 = hidden, 2 = warning (ripple / sonar telegraph), 3 = submerged. */
  bossPresence: 0 | 1 | 2 | 3;
  /** Facing / joint angle (Angle1024, 0..1023) for articulated parts and bodies. */
  poseAngle1024: number;
  /** `damageOwnerUid`: -1 = self. */
  damageOwnerUid: number;
  /** Breach cycle: 0 = surfaced, 1 = submerged, 2 = surfacing telegraph. */
  submergedState: 0 | 1 | 2;
  /** Shield Relay projector uid (-1 = none). */
  shieldedByUid: number;
  /** Searchlight sweep angle (Angle1024, measured from straight down). */
  coneAngle1024: number;
  /* ---- Core V2 sim-private rig / mechanic state ---- */
  /** Linked Fence partner uid (-1 = none; re-resolved every tick). */
  linkPartnerEnemyUid: number;
  /** Altitude override (`null` = use `layer`). */
  layerOverride: AltitudeLayer | null;
  /** Stops every non-Rail-Cannon player shot here. */
  blocksShots: boolean;
  /** `track_path` arc length along the rail polyline (Q24.8). */
  trackS: number;
  /** `track_path` car uncoupled from a broken parent: it runs away and escapes the field. */
  trackRunaway: boolean;
  /** Directional stance ticks remaining (0 = closed). */
  stanceTicks: number;
  /** Tick of the last reflector / guard counter shot. */
  lastReflectTick: number;
  /** Grab-ordnance claw: cooldown ticks remaining, and the uid of the round it holds (-1 = none). */
  grabCooldownTicks: number;
  grabHeldBulletUid: number;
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
  /** Non-zero while hazard is in its telegraph warning phase before dealing damage/effects. */
  telegraphTicks: number;
  /** Footprint geometry (`'circle'` uses `radiusFx`; `'rect'` uses `halfWFx`/`halfHFx`). */
  shape: HazardShape;
  halfWFx: number;
  halfHFx: number;
  /* ---- Core V2 stage hazards (schema 8) ---- */
  /** Direction (Angle1024): searchlight cone centre, column / jet axis. */
  angleAng: number;
  /** Magnitude: vortex pull (Fx/t), searchlight sweep rate (Angle1024/t). */
  forceFx: number;
  /** `solid_wall' slide velocity (Fx per tick, signed; reversed at the corridor-safe bounds). */
  vx: number;
  /** Owning enemy uid (-1 = stage-authored). */
  ownerUid: number;
}

/**
 * Refit v2 enemy-bullet slow field (`WorldState.slowFields`, 8 slots): rebuilt every tick by its producers
 * (Stasis bubbles, Firewall links) before enemy bullets move. `kind` 0 = circle around (`x0`, `y0`), 1 = segment
 * (`x0`, `y0`) → (`x1`, `y1`) with half-width `radiusFx`.
 */
export interface SlowFieldSlot {
  active: boolean;
  uid: number;
  kind: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  radiusFx: number;
  scaleBps: number;
  ownerPilot: number;
}

export const SLOW_FIELD_KIND = { CIRCLE: 0, SEGMENT: 1 } as const;
/** Slow fields never drop an enemy bullet below 40% speed. */
export const SLOW_FIELD_MIN_SCALE_BPS = 4_000;
export const MAX_SLOW_FIELDS = 8;

export const SLOW_FIELD_DEFAULTS = {
  active: true,
  uid: 0,
  kind: 0,
  x0: 0,
  y0: 0,
  x1: 0,
  y1: 0,
  radiusFx: 0,
  scaleBps: 10_000,
  ownerPilot: -1,
} as const satisfies Record<keyof SlowFieldSlot, unknown>;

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
  bindToSource: false,
  beamAngVelAng: 0,
  brakeAfterTicks: 0,
  secondarySourceEnemyUid: -1,
  bindOffsetXFx: 0,
  bindOffsetYFx: 0,
  spawnXFx: 0,
  spawnYFx: 0,
  returnAfterTicks: 0,
  chainRadiusFx: 0,
  friendlyFire: false,
  heldByEnemyUid: -1,
  grabDamageSub: 0,
} as const satisfies Record<keyof EnemyBulletSlot, unknown>;

export const PLAYER_SHOT_DEFAULTS = {
  active: true,
  uid: 0,
  pilot: 0,
  weaponId: 'wpn_spread',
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
  isShrapnel: false,
  isBombShrapnel: false,
  ordnanceBreaker: false,
  isInterceptor: false,
  homingTargetUid: -1,
  retargetTimerTicks: 0,
  turnRateAng: 0,
  angleAng: 0,
  armorPenBps: 0,
  ricochetRemaining: 0,
  shotClass: 0,
  tendrilIdx: -1,
  upgradeMask: 0,
  genDepth: 0,
  shotBehavior: 0,
  fuseMode: 0,
  fuseTicksRemaining: 0,
  fuseTriggerRadiusFx: 0,
  fusePayloadKind: 0,
  anchorState: 0,
  anchorTicksRemaining: 0,
  anchorPulseInterval: 0,
  anchorPulseTimer: 0,
  anchorRadiusFx: 0,
  orbitRadiusFx: 0,
  orbitAngleAng: 0,
  orbitAngVelAng: 0,
  spawnedTick: 0,
  firedFocused: false,
  orbitCenterPilot: -1,
  coreArmorBypass: false,
  bossPartPierce: 0,
  bossCarrySub: -1,
  moduleShot: false,
  fireOwnerX: -1,
  fireOwnerY: -1,
  conditionBps: 0,
  returnPhase: 0,
  apexTicks: 0,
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
  scoreValue: 0,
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
  isMiniBoss: false,
  guaranteedDrop: null,
  medalCount: 0,
  stateParam: 0,
  lastHitSource: 'none',
  lastHitPilot: -1,
  shutterOpen: true,
  coreArmoredAtTickStart: false,
  splinePathKey: '',
  splineStepIdx: 0,
  splineStepTicks: 0,
  splineFireActive: true,
  formationId: 0,
  formationDrop: null,
  parentEnemyUid: -1,
  mountOffsetXFx: 0,
  mountOffsetYFx: 0,
  bodyRadiusFx: 0,
  leadInTicks: 0,
  leadInDxFx: 0,
  leadInDyFx: 0,
  emitterFlipMask: 0,
  jamUntilTick: 0,
  jamScaleBps: 10_000,
  jamImmuneUntilTick: 0,
  markMask: 0,
  markUntilTick0: 0,
  markUntilTick1: 0,
  bossPresence: 0,
  poseAngle1024: 0,
  damageOwnerUid: -1,
  submergedState: 0,
  shieldedByUid: -1,
  coneAngle1024: 256,
  linkPartnerEnemyUid: -1,
  layerOverride: null,
  blocksShots: false,
  trackS: 0,
  trackRunaway: false,
  stanceTicks: 0,
  lastReflectTick: TICK_NEVER,
  grabCooldownTicks: 0,
  grabHeldBulletUid: -1,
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
  telegraphTicks: 0,
  shape: 'circle',
  halfWFx: 0,
  halfHFx: 0,
  angleAng: 256,
  forceFx: 0,
  vx: 0,
  ownerUid: -1,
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
type Keys<S extends object> = readonly (keyof S & string)[];

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

/**
 * `Object.keys(defaults)` cached once at module load per defaults table so every `resetSlot`
 * (each pool alloc) iterates a frozen key list with zero allocation.
 */
function cacheKeys<S extends object>(defaults: Defaults<S>): Keys<S> {
  return Object.freeze(Object.keys(defaults)) as unknown as Keys<S>;
}

const ENEMY_BULLET_KEYS = cacheKeys(ENEMY_BULLET_DEFAULTS);
const PLAYER_SHOT_KEYS = cacheKeys(PLAYER_SHOT_DEFAULTS);
const ENEMY_KEYS = cacheKeys(ENEMY_DEFAULTS);
const PICKUP_KEYS = cacheKeys(PICKUP_DEFAULTS);
const HAZARD_KEYS = cacheKeys(HAZARD_DEFAULTS);
const SLOW_FIELD_KEYS = cacheKeys(SLOW_FIELD_DEFAULTS);

interface KeyedDefaults<S extends object> {
  readonly defaults: Defaults<S>;
  readonly keys: Keys<S>;
  /** Defaults-table keys whose value is an array (every slot owns a fresh, empty instance). */
  readonly arrayKeys: Keys<S>;
}

function tableOf<S extends object>(defaults: Defaults<S>, keys: Keys<S>): KeyedDefaults<S> {
  const arrayKeys = keys.filter((key) => Array.isArray((defaults as Record<string, unknown>)[key])) as unknown as Keys<S>;
  return { defaults, keys, arrayKeys };
}

const ENEMY_BULLET_TABLE: KeyedDefaults<EnemyBulletSlot> = tableOf(ENEMY_BULLET_DEFAULTS, ENEMY_BULLET_KEYS);
const PLAYER_SHOT_TABLE: KeyedDefaults<PlayerShotSlot> = tableOf(PLAYER_SHOT_DEFAULTS, PLAYER_SHOT_KEYS);
const ENEMY_TABLE: KeyedDefaults<EnemySlot> = tableOf(ENEMY_DEFAULTS, ENEMY_KEYS);
const PICKUP_TABLE: KeyedDefaults<PickupSlot> = tableOf(PICKUP_DEFAULTS, PICKUP_KEYS);
const HAZARD_TABLE: KeyedDefaults<HazardSlot> = tableOf(HAZARD_DEFAULTS, HAZARD_KEYS);
const SLOW_FIELD_TABLE: KeyedDefaults<SlowFieldSlot> = tableOf(SLOW_FIELD_DEFAULTS, SLOW_FIELD_KEYS);

function freshSlot<S extends object>(table: KeyedDefaults<S>): S {
  const slot = { ...table.defaults } as S & { active: boolean };
  const target = slot as unknown as Record<string, unknown>;
  for (const key of table.arrayKeys) target[key] = [];
  slot.active = false;
  return slot;
}

/** Full reset from the defaults table; array fields are truncated, never re-allocated. */
function resetSlot<S extends object>(slot: S, table: KeyedDefaults<S>): void {
  const target = slot as unknown as Record<string, unknown>;
  const src = table.defaults as Record<string, unknown>;
  const keys = table.keys;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i] as string;
    const d = src[key];
    if (Array.isArray(d)) (target[key] as unknown[]).length = 0;
    else target[key] = d;
  }
}

function createSlots<S extends object>(capacity: number, table: KeyedDefaults<S>): S[] {
  const slots: S[] = [];
  for (let i = 0; i < capacity; i++) slots.push(freshSlot(table));
  return slots;
}

// All bullet retirements, including direct `active = false` writes and snapshot restores,
// go through this shared accessor. Derived bookkeeping stays outside the serialized slot keys.
interface BulletCounter {
  count: number;
  /** One bit per slot, set while the slot is live. */
  bits: Int32Array;
}
interface CountedBullet extends EnemyBulletSlot {
  live: boolean;
  counter: BulletCounter;
  poolIndex: number;
}

const BULLET_ACTIVE = {
  enumerable: true,
  get(this: CountedBullet): boolean {
    return this.live;
  },
  set(this: CountedBullet, active: boolean) {
    if (this.live === active) return;
    this.live = active;
    this.counter.count += active ? 1 : -1;
    this.counter.bits[this.poolIndex >>> 5]! ^= 1 << (this.poolIndex & 31);
  },
};

function createEnemyBullets(): EnemyBulletSlot[] {
  const pool: EnemyBulletSlot[] = [];
  // Copy the complete data shape first. Adding dozens of fields one by one after the
  // accessor makes V8 use dictionary properties, slowing every per-tick bullet scan.
  const { active: _active, ...fields } = ENEMY_BULLET_DEFAULTS;
  const bits = new Int32Array((MAX_ENEMY_BULLETS + 31) >>> 5);
  const counter: BulletCounter = { count: 0, bits };
  const descriptors = {
    active: BULLET_ACTIVE,
    live: { value: false, writable: true },
    counter: { value: counter },
    poolIndex: { value: 0 },
  };
  for (let i = 0; i < MAX_ENEMY_BULLETS; i++) {
    descriptors.poolIndex = { value: i };
    pool.push(Object.defineProperties({ ...fields }, descriptors) as EnemyBulletSlot);
  }
  return Object.defineProperty(pool, 'liveBits', { value: bits });
}

type LiveBitsPool = readonly EnemyBulletSlot[] & { readonly liveBits?: Int32Array };

/**
 * Index of the first live bullet at or after `from`, or `pool.length` when there is none. Walks the live bits, so a
 * per-tick scan skips idle slots without touching them. Order matches a plain index scan, and each call reads the
 * current state, so bullets spawned or retired mid-loop behave as they do with an `active` check. A negative `from`
 * scans from slot 0, and one at or past the end finds nothing.
 */
export function nextLiveBullet(pool: readonly EnemyBulletSlot[], from: number): number {
  const start = from < 0 ? 0 : from;
  // Before the shift below, which would wrap a start of 2^32 back to slot 0.
  if (start >= pool.length) return pool.length;
  const { liveBits } = pool as LiveBitsPool;
  if (liveBits === undefined) {
    // Hand-built pools carry no live bits.
    let i = start;
    while (i < pool.length && !at(pool, i).active) i++;
    return i;
  }
  let word = start >>> 5;
  if (word >= liveBits.length) return pool.length;
  let live = liveBits[word]! & (-1 << (start & 31));
  while (live === 0) {
    word++;
    if (word >= liveBits.length) return pool.length;
    live = liveBits[word]!;
  }
  return (word << 5) + lowestSetBit(live);
}

/**
 * First idle bullet slot at or after `start`, wrapping once past the end, or `-1` when every slot is live. Walks the
 * inverted live bits, so neither a dense run nor a full pool is read slot by slot.
 */
function firstFreeBullet(pool: readonly EnemyBulletSlot[], start: number): number {
  const len = pool.length;
  const { liveBits } = pool as LiveBitsPool;
  if (liveBits === undefined) {
    const ahead = findFree(pool, start, len);
    return ahead !== -1 ? ahead : findFree(pool, 0, start);
  }
  if ((at(pool, 0) as CountedBullet).counter.count >= len) return -1;
  const words = liveBits.length;
  const first = start >>> 5;
  // The start word is visited twice: its high bits first, its remaining low bits after the wrap.
  for (let step = 0; step <= words; step++) {
    const word = first + step < words ? first + step : first + step - words;
    let free = ~liveBits[word]!;
    if (step === 0) free &= -1 << (start & 31);
    if (free === 0) continue;
    const index = (word << 5) + lowestSetBit(free);
    if (index < len) return index;
  }
  return -1;
}

export function createPools(): SimPools {
  return {
    enemyBullets: createEnemyBullets(),
    playerShots: createSlots<PlayerShotSlot>(MAX_PLAYER_SHOTS, PLAYER_SHOT_TABLE),
    enemies: createSlots<EnemySlot>(MAX_ENEMIES, ENEMY_TABLE),
    pickups: createSlots<PickupSlot>(MAX_PICKUPS, PICKUP_TABLE),
    hazards: createSlots<HazardSlot>(MAX_HAZARDS, HAZARD_TABLE),
  };
}

/** The fixed 8-slot `WorldState.slowFields` pool (all idle). */
export function createSlowFieldPool(): SlowFieldSlot[] {
  return createSlots<SlowFieldSlot>(MAX_SLOW_FIELDS, SLOW_FIELD_TABLE);
}

/** Claims an idle slow-field slot (fields carry no world uid; `uid` stays 0). Returns `null` when all 8 are live. */
export function claimSlowField(fields: readonly SlowFieldSlot[]): SlowFieldSlot | null {
  const index = findFree(fields, 0, fields.length);
  if (index === -1) return null;
  const slot = at(fields, index);
  resetSlot(slot, SLOW_FIELD_TABLE);
  return slot;
}

/* ------------------------------------------------------------------ */
/* Core V2 read-only predicates (render-safe)                          */
/* ------------------------------------------------------------------ */

/** Intangible: hidden or submerged boss parts and submerged (breach-cycle) units never collide, absorb shots or fire. */
export function enemyIntangible(e: Readonly<EnemySlot>): boolean {
  return e.bossPresence === 1 || e.bossPresence === 3 || e.submergedState === 1;
}

/** Altitude the unit currently fights on (`layerOverride` wins; a submerged unit is on none). */
export function enemyOnAirLayer(e: Readonly<EnemySlot>): boolean {
  return !enemyIntangible(e) && (e.layerOverride ?? e.layer) === 'air';
}

/* ------------------------------------------------------------------ */
/* Refit v2 read-only predicates (render-safe)                         */
/* ------------------------------------------------------------------ */

/** True while `e` is jammed at `tick`. */
export function enemyJammedAt(e: Readonly<EnemySlot>, tick: number): boolean {
  return tick < e.jamUntilTick;
}

/** True while `e` carries a live MARK from `pilot` at `tick`. */
export function enemyMarkedByAt(e: Readonly<EnemySlot>, pilot: 0 | 1, tick: number): boolean {
  if ((e.markMask & (1 << pilot)) === 0) return false;
  return tick < (pilot === 0 ? e.markUntilTick0 : e.markUntilTick1);
}

/**
 * True when (`x`, `y`) lies within `r` of segment (`x0`, `y0`)–(`x1`, `y1`): a cheap bounding-box rejection (any
 * point within `r` of the segment lies inside its `r`-inflated box, so the result is identical) before the exact
 * BigInt swept test.
 */
export function segmentFieldCovers(x0: number, y0: number, x1: number, y1: number, x: number, y: number, r: number): boolean {
  if (x + r < minInt(x0, x1) || x - r > maxInt(x0, x1) || y + r < minInt(y0, y1) || y - r > maxInt(y0, y1)) return false;
  return fxSegmentHitsCircle(x0, y0, x1, y1, x, y, r);
}

/** Lowest live slow-field scale covering (`x`, `y`), floored at `SLOW_FIELD_MIN_SCALE_BPS`; `10_000` outside every field. */
export function slowFieldScaleAt(fields: readonly SlowFieldSlot[], x: number, y: number): number {
  let scale = 10_000;
  for (let i = 0; i < fields.length; i++) {
    const f = at(fields, i);
    if (!f.active || f.scaleBps >= scale) continue;
    const inside =
      f.kind === SLOW_FIELD_KIND.SEGMENT
        ? segmentFieldCovers(f.x0, f.y0, f.x1, f.y1, x, y, f.radiusFx)
        : fxWithinRadius(f.x0, f.y0, x, y, f.radiusFx);
    if (inside) scale = f.scaleBps;
  }
  return scale < SLOW_FIELD_MIN_SCALE_BPS ? SLOW_FIELD_MIN_SCALE_BPS : scale;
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
  table: KeyedDefaults<S>,
  index: number,
): number {
  const slot = at(pool, index);
  resetSlot(slot, table);
  slot.uid = host.nextUid;
  host.nextUid = host.nextUid + 1;
  return index;
}

function allocRange<S extends { active: boolean; uid: number }>(
  host: PoolHost,
  pool: readonly S[],
  table: KeyedDefaults<S>,
  from: number,
  to: number,
): number {
  const index = findFree(pool, from, to);
  return index === -1 ? -1 : claim(host, pool, table, index);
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

  let chosen = firstFreeBullet(pool, start);

  if (chosen === -1) {
    let oldest = -1;
    let oldestUid = 0;
    for (let i = nextLiveBullet(pool, 0); i < len; i = nextLiveBullet(pool, i + 1)) {
      const slot = at(pool, i);
      if (isRecyclableBullet(slot) && (oldest === -1 || slot.uid < oldestUid)) {
        oldest = i;
        oldestUid = slot.uid;
      }
    }
    if (oldest === -1) return -1;
    chosen = oldest;
  }

  const index = claim(host, pool, ENEMY_BULLET_TABLE, chosen);
  host.bulletAllocCursor = chosen + 1 < len ? chosen + 1 : 0;

  const activeCount = (at(pool, index) as CountedBullet).counter.count;
  if (activeCount > (host.bulletHighWater ?? 0)) host.bulletHighWater = activeCount;
  return index;
}

export function allocPlayerShot(host: PoolHost): number {
  const pool = host.pools.playerShots;
  return allocRange(host, pool, PLAYER_SHOT_TABLE, 0, pool.length);
}

/** Normal spawns: slots `BOSS_RESERVED_SLOTS..MAX_ENEMIES-1` only. */
export function allocEnemy(host: PoolHost): number {
  const pool = host.pools.enemies;
  return allocRange(host, pool, ENEMY_TABLE, BOSS_RESERVED_SLOTS, pool.length);
}

/** Boss parts: slots `0..BOSS_RESERVED_SLOTS-1` only. */
export function allocBossEnemy(host: PoolHost): number {
  const pool = host.pools.enemies;
  return allocRange(host, pool, ENEMY_TABLE, 0, BOSS_RESERVED_SLOTS);
}

export function allocPickup(host: PoolHost): number {
  const pool = host.pools.pickups;
  return allocRange(host, pool, PICKUP_TABLE, 0, pool.length);
}

export function allocHazard(host: PoolHost): number {
  const pool = host.pools.hazards;
  return allocRange(host, pool, HAZARD_TABLE, 0, pool.length);
}
