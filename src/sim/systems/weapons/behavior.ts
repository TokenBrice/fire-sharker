/**
 * Fire Sharker v0.7 — Modular Weapon Overhaul behavior contracts (IMPLEMENTATION_PLAN_V0.7 §2.2 / §3.1,
 * Phase 1 Wave 1.2 Seat 1B).
 *
 * Dark-launched: nothing outside `src/sim/systems/weapons/` imports this module until Wave 3.1A wires
 * `WEAPON_BEHAVIORS` into `fireWeapon` / `stepShotsVsEnemies` / `stepPlayerShots`. Every content table
 * arrives through the registry-shaped `V07WeaponTables` argument (type-only content imports), so
 * `CONTENT_HASH` stays the only sim content surface.
 *
 * Zero-GC: handlers write into caller-preallocated structs (`OverhaulVolleyState`) and never allocate on
 * the hot path. Zero `Math.*`, zero float literals, zero raw `/`.
 */
import type { SystemModuleDef, SystemModuleId } from '@content/systemModules';
import type { ProjectileEmitterDef, WeaponDef, WeaponId, WeaponLevel, WeaponTierDef } from '@content/types';
import type { WeaponPlaneDef } from '@content/weaponPlanes';
import type { OverhaulParams, WeaponUpgradeDef, WeaponUpgradeId } from '@content/weaponUpgrades';
import type { EnemyBulletSlot, EnemySlot, HitSource, PlayerShotSlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';

/* ------------------------------------------------------------------ */
/* Primitive code tables (value-level twins of @content/v07SimTypes;   */
/* parity pinned in tests/sim/overhaulPrimitives.test.ts)              */
/* ------------------------------------------------------------------ */

/** `PlayerShotSlot.shotBehavior`. */
export const SHOT_BEHAVIOR = {
  STANDARD: 0,
  FUSE: 1,
  ANCHOR: 2,
  ORBIT: 3,
} as const;
export type ShotBehaviorKind = (typeof SHOT_BEHAVIOR)[keyof typeof SHOT_BEHAVIOR];

/** `PlayerShotSlot.fuseMode` bitmask (N1 `FUSE`). */
export const FUSE_MODE = {
  NONE: 0,
  /** Proximity trigger against non-boss enemies only. */
  PROXY: 1,
  /** Countdown trigger (`fuseTicksRemaining`). */
  TIMER: 2,
  /** Trigger at range end / pierce exhaustion. */
  RANGE_END: 4,
  /** Trigger on first impact. */
  ON_HIT: 8,
} as const;
export type FuseModeKind = (typeof FUSE_MODE)[keyof typeof FUSE_MODE];

/** `PlayerShotSlot.fusePayloadKind` — what a triggered fuse spawns (children always `genDepth = 1`). */
export const FUSE_PAYLOAD = {
  NONE: 0,
  /** Non-boss shard fan (Flak Burst, Cinder Burst, Plasma plumes). */
  SHARDS: 1,
  /** Split into N child shots (MIRV, Prism Split, Supernova Crown). */
  SPLIT: 2,
  /** Instant area blast (Cluster Barrage, Detonator Payload). */
  BLAST: 3,
  /** Plants an N2 `ANCHOR` at the trigger point (Anchored Slag, Solar Flare, Breach Beacon). */
  ANCHOR: 4,
} as const;
export type FusePayloadKind = (typeof FUSE_PAYLOAD)[keyof typeof FUSE_PAYLOAD];

/** `PlayerShotSlot.anchorState` (N2 `ANCHOR`). */
export const ANCHOR_STATE = {
  FLYING: 0,
  PLANTED: 1,
} as const;
export type AnchorStateKind = (typeof ANCHOR_STATE)[keyof typeof ANCHOR_STATE];

/** `OverhaulVolleyState.flags` bits resolved by `planVolley`. */
export const VOLLEY_FLAG = {
  /** This volley fires its every-Nth special projectile (Plasma Bolt / Supernova / Solar Flare / Rail Cannon / Sunspear). */
  SPECIAL: 1,
  /** All tendrils lock forward this volley (Dragon Breath). */
  LOCK_FORWARD: 2,
  /** This volley is an oversized core (Supernova Crown / Solar Flare). */
  OVERSIZED_CORE: 4,
  /** Solar Flare volley: the oversized core plants an N2 anchor when it bursts. */
  SOLAR: 8,
} as const;

/** Per-pilot concurrency caps (N1 / N2 / N3). */
export const MAX_ANCHORS_PER_PILOT = 4;
export const MAX_ORBITERS_PER_PILOT = 6;
/** Absolute orbiter ceiling the stepper tolerates even under illegal / dual orbit sources. */
export const ORBITER_HARD_CEILING = 12;
export const MAX_FUSE_GEN_DEPTH = 1;
/** N2 merge-refresh radius: a new anchor within 16 px refreshes the existing one. */
export const ANCHOR_MERGE_RADIUS_FX = 4_096;
/** N2 / N1 Flamer payloads are clamped inside `[16 px, PLAYFIELD_H_PX - 16 px]` so they never plant off-screen. */
export const ANCHOR_SCREEN_MARGIN_FX = 4_096;
/** `PlayerShotSlot.hitUids` strict capacity (ring overwrite on persistent orbiters). */
export const MAX_SHOT_HIT_UIDS = 8;

/** Baseline launch coast before Seeker homing engages (8t; 5t with High-Agility Salvo). */
export const SEEKER_LAUNCH_COAST_TICKS = 8;

/* ------------------------------------------------------------------ */
/* Structural views                                                    */
/* ------------------------------------------------------------------ */

/**
 * Flat v0.7 `PlayerShotSlot` Overhaul extension (§3.1): `pools.ts` carries these fields natively and
 * `resetSlot` zeroes them on every claim; `initV07ShotFields` (shared.ts) stamps the owner mask and spawn tick.
 */
export interface V07ShotSlotView extends PlayerShotSlot {
  /** Copy of the owner's Overhaul mask at spawn (hit-time card lookups; inherited by children). */
  upgradeMask: number;
  /** 0 = primary, 1 = N1 child (children never fuse again). */
  genDepth: number;
  /** Ordnance-only interceptor: 0 enemy / boss damage, 0 standard bullet erasure. */
  isInterceptor: boolean;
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
}

/** Structural view of a v0.7 pilot as seen by the weapon behaviors (`PlayerState` satisfies it after 3.1A). */
export interface V07PilotWeaponView {
  readonly pilot: 0 | 1;
  readonly x: number;
  readonly y: number;
  readonly weaponId: WeaponId;
  readonly weaponLevel: WeaponLevel;
  /** `u16` Overhaul bitmask (bits `0..8`). */
  readonly upgradeMask: number;
  /** Monotonic volley counter (1-based ordinal assigned by `fire`). */
  volleyCounter: number;
  beamResonanceTargetUid: number;
  beamResonanceHits: number;
  /** Every-10th-hit remainder for Tesla Pylon, shared across targets. */
  beamHitRemainder: number;
  /** Fractional cadence accumulator (bps) for exact Overhaul fire-rate bonuses. */
  cadenceAccumBps: number;
  /** Round-robin cursor for deterministic rebound-seeker / Hydra target picks. */
  seekerRrIndex: number;
  /** `BOSS_DPS_WINDOW_TICKS` window start (`-1` = none yet). */
  bossDpsWindowStartTick: number;
  bossDpsWindowDmgSub: number;
  /* ---- Refit v2 Focus / movement plumbing (`stepFocusBookkeeping`, once per tick after movement) ---- */
  /** Weapon Focus this tick while Alive (includes Flywheel coast). */
  readonly focused: boolean;
  /** Consecutive weapon Focus ticks (0 once released and any Flywheel coast expires). */
  readonly focusHeldTicks: number;
  /** Consecutive ticks without positional change. */
  readonly stillTicks: number;
  /** Horizontal input direction (`-1` / `0` / `1`). */
  readonly moveDirX: number;
  /** Strafe lean `-10_000..10_000` (eases 800/tick toward `moveDirX × 10_000` while unfocused, else to 0). */
  readonly steerBps: number;
  /** Weapon-owned scratch registers (8; reset on sector start). Each weapon file documents its map. */
  readonly overhaulRegs: number[];
  /** Phantom Echo: the volley leaves from (`echoX`, `echoY`) while `echoTicks > 0` (`fireWeapon`). */
  readonly echoTicks: number;
  readonly echoX: number;
  readonly echoY: number;
  /* ---- Roster v2 Wing-Pods (schema 10) ---- */
  readonly podTrailX: number[];
  readonly podTrailY: number[];
  podTrailHead: number;
  podTrailResidualFx: number;
  readonly podPosX: number[];
  readonly podPosY: number[];
  readonly podAimAng: number[];
}

/** Structural subset of the registry's `draftSchedule` the behaviors are typed against (nothing reads it yet; `ContentRegistry` satisfies it directly). */
export interface V07WeaponDraftScheduleTables {
  readonly parBuildBySector: readonly { readonly parModuleCount: number }[];
}

/** Registry-shaped tables the behaviors read (type-only content imports; never value-import a v0.7 table). */
export interface V07WeaponTables {
  readonly weapons: Readonly<Record<WeaponId, WeaponDef>>;
  readonly weaponPlanes: Readonly<Record<WeaponId, WeaponPlaneDef>>;
  readonly weaponUpgrades: Readonly<Record<WeaponUpgradeId, WeaponUpgradeDef>>;
  readonly systemModules: Readonly<Record<SystemModuleId, SystemModuleDef>>;
  readonly draftSchedule: V07WeaponDraftScheduleTables;
  readonly sectors?: Readonly<Record<string, { readonly takeoffIntro?: { readonly totalTicks: number; readonly scrollStartTick: number } }>>;
  readonly classicSectors?: Readonly<Record<string, { readonly takeoffIntro?: { readonly totalTicks: number; readonly scrollStartTick: number } }>>;
}

/* ------------------------------------------------------------------ */
/* Volley plan & fire parameters                                       */
/* ------------------------------------------------------------------ */

/**
 * Per-volley Overhaul plan. Preallocated by the caller (one per pilot is enough) and filled by
 * `planVolley`; the same struct is handed back to `fire` so bonus projectiles share the base modifiers.
 */
export interface OverhaulVolleyState {
  /** Cone width multiplier (10_000 = tier pattern). */
  coneBps: number;
  /** Projectile speed multiplier (10_000 = tier speed). */
  speedBps: number;
  /** Extra pierce on every primary emitter. */
  extraPierce: number;
  ordnanceBreaker: boolean;
  /** Armor penetration on primaries (fraction of `e.armorBps`). */
  armorPenBps: number;
  /** Extra side-wall bounces on primaries. */
  wallBounces: number;
  /** Signed change to outer nozzle pairs (Sunspear trades -1 pair on `VOLLEY_FLAG.SPECIAL` volleys). */
  nozzlePairDelta: number;
  /** Fire cadence bonus (bps) applied through `cadenceAccumBps`. */
  cadenceBonusBps: number;
  /** Σ `damageSub × count` over the base tier emitters — the normalization base for bonus projectiles. */
  tierTotalDmgSub: number;
  /** 1-based volley ordinal. */
  volleyOrdinal: number;
  /** `VOLLEY_FLAG` bits. */
  flags: number;
  /** Flamer sweep period override (0 = tier default). */
  sweepPeriodTicks: number;
  /** Flamer sweep outer-arc bonus (Angle1024). */
  sweepArcBonusAng: number;
  /** Seeker launch coast override (0 = `SEEKER_LAUNCH_COAST_TICKS`). */
  coastTicks: number;
  /** Seeker turn-rate bonus (Angle1024 per tick). */
  turnRateBonusAng: number;
  /** Owned rank per Overhaul family (`0` = unowned, `1..3`). */
  rank0: number;
  rank1: number;
  rank2: number;
  /** Seeker every-Nth-micro fallback: micro emitters in this volley and the running micro ordinal. */
  microsPerVolley: number;
  microCounter: number;
}

/** Caller-resolved per-volley parameters handed to `fire` (mirrors the v0.6 `fireWeapon` locals). */
export interface V07FireParams {
  /** Resolved damage multiplier (`10_000` = tier data; v0.7 carries no meta-progression damage modifiers). */
  readonly dmgBps: number;
  /** Extra pierce already resolved by the caller. */
  readonly extraPierce: number;
  /** Caller-resolved ordnance breaking. */
  readonly ordnanceBreaker: boolean;
  readonly hardRangeCapFx: number;
}

/** Fresh volley plan defaults (`planVolley` ORs card modifiers on top of these). */
export function resetOverhaulVolley(out: OverhaulVolleyState, tierDef: WeaponTierDef, volleyOrdinal: number): void {
  out.coneBps = 10_000;
  out.speedBps = 10_000;
  out.extraPierce = 0;
  out.ordnanceBreaker = false;
  out.armorPenBps = 0;
  out.wallBounces = 0;
  out.nozzlePairDelta = 0;
  out.cadenceBonusBps = 0;
  let total = 0;
  for (const em of tierDef.emitters) total += em.damageSub * em.count;
  out.tierTotalDmgSub = total;
  out.volleyOrdinal = volleyOrdinal;
  out.flags = 0;
  out.sweepPeriodTicks = 0;
  out.sweepArcBonusAng = 0;
  out.coastTicks = 0;
  out.turnRateBonusAng = 0;
  out.rank0 = 0;
  out.rank1 = 0;
  out.rank2 = 0;
  out.microsPerVolley = 0;
  out.microCounter = 0;
}

/** `V07ShotEmitterContext.damageSegment` flags. */
export const SEGMENT_FLAG = {
  /** Hit non-boss air units. */
  AIR: 1,
  /** Hit non-boss ground units. */
  GROUND: 2,
  /** Cut destructible ordnance (never standard bullets). */
  ORDNANCE: 4,
  /** Also hit boss parts (through the `OVERHAUL_BOSS_BUDGET_BPS` rail; cores keep their hardpoint armor). */
  BOSS_PARTS: 8,
} as const;

/** Positional spawn spec for `V07ShotEmitterContext.spawnShot` (flying shots; N1/N2/N3 tags are set on the returned slot). */
export interface V07ShotSpawnSpec {
  readonly weaponId: WeaponId;
  readonly genDepth: number;
  readonly x: number;
  readonly y: number;
  readonly angleAng: number;
  readonly speedFx: number;
  readonly radiusFx: number;
  readonly damageSub: number;
  readonly pierce: number;
  readonly maxAgeTicks: number;
  readonly rangeFx: number;
  readonly hardRangeCapFx: number;
  /** Non-boss only (0 boss-part damage), exactly like v0.6 shrapnel. */
  readonly isShrapnel: boolean;
  readonly ordnanceBreaker: boolean;
  readonly armorPenBps: number;
  readonly ricochetRemaining: number;
  /** Homing turn rate (Angle1024/t); 0 = ballistic. */
  readonly turnRateAng: number;
  readonly shotClass: number;
  readonly tendrilIdx: number;
}

/* ------------------------------------------------------------------ */
/* Emitter context (Wave 3.1A integration seam)                        */
/* ------------------------------------------------------------------ */

/**
 * Callbacks the behaviors use to touch the world. The live implementation lives in `combat.ts`
 * (`getLiveOverhaulContext`: secondary damage with the boss rail, non-boss splash, burn, arc chain,
 * ordnance cutting); `shared.ts` ships the standalone zero-GC implementation used by the unit tests.
 */
export interface V07ShotEmitterContext {
  readonly world: WorldState;
  readonly tables: V07WeaponTables;
  /**
   * Allocates a player shot for `p`, resets every v0.7 field and stamps `spawnedTick`. Returns `null` when
   * the pool is exhausted.
   */
  spawnShot(p: V07PilotWeaponView, spec: V07ShotSpawnSpec): V07ShotSlotView | null;
  /**
   * Non-boss splash: damages every non-boss enemy inside `radiusFx` (skipping `excludeUids`); returns the hit count.
   * `pulseKind` is the `aoe_pulse` event kind of a splash that hit (default `'inferno_blast'`).
   */
  nonBossSplash(
    p: V07PilotWeaponView,
    xFx: number,
    yFx: number,
    radiusFx: number,
    damageSub: number,
    source: HitSource,
    excludeUids?: readonly number[],
    pulseKind?: 'inferno_blast' | 'volt_blast',
  ): number;
  /** Refreshes a non-boss burn DoT (longest duration, highest DPS wins). */
  applyBurn(e: EnemySlot, pilot: 0 | 1, dpsSub: number, durationTicks: number): void;
  /** Shreds a fraction of `e.armorBps` (floored at 0). */
  shredArmor(e: EnemySlot, bps: number): void;
  /**
   * Single-target secondary damage honoring `armorBps`; boss-part damage is routed through the
   * `OVERHAUL_BOSS_BUDGET_BPS` 60-tick rail. Returns the applied SubHp. On a hit, optional `result` records whether armor applied.
   */
  damageEnemy(p: V07PilotWeaponView, e: EnemySlot, damageSub: number, source: HitSource, result?: { armored: boolean }): number;
  /** Destroys destructible ordnance (never standard bullets). Returns true when the bullet was destroyed. */
  cutOrdnance(p: V07PilotWeaponView, b: EnemyBulletSlot): boolean;
  /** Nearest live non-boss enemy inside `radiusFx` of (`xFx`, `yFx`), skipping `excludeUids` and closed shutters. */
  findNonBossEnemy(xFx: number, yFx: number, radiusFx: number, excludeUids?: readonly number[]): EnemySlot | null;
  /** Nearest destructible ordnance inside `radiusFx` of (`xFx`, `yFx`). */
  findOrdnance(xFx: number, yFx: number, radiusFx: number): EnemyBulletSlot | null;
  /**
   * Chain lightning from (`fromXFx`, `fromYFx`): up to `hops` jumps within `rangeFx`, non-boss hops at
   * `hopBps` of `baseDmgSub`, at most `bossHopsMax` boss-part hops at `bossHopBps`. Returns bolts fired.
   */
  arcChain(
    p: V07PilotWeaponView,
    fromXFx: number,
    fromYFx: number,
    excludeUids: readonly number[],
    baseDmgSub: number,
    hops: number,
    rangeFx: number,
    hopBps: number,
    bossHopsMax: number,
    bossHopBps: number,
  ): number;
  /** Live `genDepth === 1` children of `p` carrying `payloadKind` lineage (per-pilot sub-shot caps). */
  countPilotChildShots(p: V07PilotWeaponView, payloadKind: number): number;
  /** Per-tick, per-pilot proc throttle (`key` in `0..7`): true the first `maxPerTick` times this tick. */
  procAllowed(p: V07PilotWeaponView, key: number, maxPerTick: number): boolean;
  /** Emits an `evolution_proc` VFX event. */
  emitProc(p: V07PilotWeaponView, kind: string, xFx: number, yFx: number): void;
  /* ---- Refit v2 shared primitives (refit-v2.md §4.3; contract in docs/plans/refit-v2-w2-contract.md) ---- */
  /**
   * JAMs `e` for `ticks` at `scaleBps` (0 = no fire, 5_000 = half rate). Boss turrets / hardpoints / mini-bosses
   * take 37.5% of the duration and turn immune for 120 ticks after; cores never jam. Returns true when it took.
   */
  jamEnemy(p: V07PilotWeaponView, e: EnemySlot, ticks: number, scaleBps: number): boolean;
  /** MARKs `e` for pilot `p` for `ticks` (later expiry wins). */
  markEnemy(p: V07PilotWeaponView, e: EnemySlot, ticks: number): void;
  /** True while `e` carries a live MARK from `p`. */
  isMarkedBy(p: V07PilotWeaponView, e: EnemySlot): boolean;
  /**
   * Destroys ordnance `b` (like `cutOrdnance`) and spawns a non-boss `genDepth = 1` player shot of `damageSub` flying
   * from it back toward its launcher (`b.sourceEnemyUid`), or straight up when the launcher is gone. Returns the shot
   * (`null` when `b` was not ordnance or the pool is full).
   */
  reflectOrdnance(p: V07PilotWeaponView, b: EnemyBulletSlot, damageSub: number): V07ShotSlotView | null;
  /**
   * Damages everything along (`x0`, `y0`) → (`x1`, `y1`) within `halfWidthFx` per `SEGMENT_FLAG` `flags`: non-boss air /
   * ground units, destructible ordnance, and boss parts only with `BOSS_PARTS` (through the boss rail). Every target is
   * hit at most once per call. Returns the number of enemies damaged.
   */
  damageSegment(
    p: V07PilotWeaponView,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    halfWidthFx: number,
    damageSub: number,
    flags: number,
  ): number;
  /** Nearest live enemy inside `radiusFx` of (`xFx`, `yFx`) (0 = anywhere on-screen); boss parts only when `includeBossParts`. */
  findEnemyNear(xFx: number, yFx: number, radiusFx: number, includeBossParts: boolean): EnemySlot | null;
  /** Nearest destructible ordnance within `radiusFx` of either Alive pilot. */
  nearestOrdnanceToAnyPilot(radiusFx: number): EnemyBulletSlot | null;
}

/**
 * Static boss-part hit geometry handed to `WeaponBehaviorHandler.bossVolleyExpectation` (all Q24.8 Fx):
 * the volley origin (`cx`, `cy`) and the struck part's center / radius. Module-level scratch, never retained.
 */
export interface BossHitGeometry {
  cx: number;
  cy: number;
  tx: number;
  ty: number;
  tr: number;
}

/** Proc throttle keys shared by the handlers. */
export const PROC_KEY = {
  CROWN_NOVA: 0,
  SHOCK_WAKE: 1,
  BUCKSHOT: 2,
} as const;

/* ------------------------------------------------------------------ */
/* Behavior handler                                                    */
/* ------------------------------------------------------------------ */

/** Per-primary-shot tagging hook invoked by `emitTierVolley` (module-level function: zero allocation). */
export type V07PrimaryTagFn = (
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  emitterIndex: number,
  emitter: ProjectileEmitterDef,
  volley: OverhaulVolleyState,
) => void;

/** Orbiter hit hook (`stepOrbiters` extras such as Scorch Trail ignition). */
export type V07OrbiterHitFn = (
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  e: EnemySlot,
) => void;

export interface WeaponBehaviorHandler {
  /** Pure resolve of the Overhaul volley plan from the pilot mask (no spawning, no counter mutation). */
  planVolley(tables: V07WeaponTables, p: V07PilotWeaponView, tierDef: WeaponTierDef, volley: OverhaulVolleyState): void;
  /**
   * Spawns the whole volley (base tier emitters + Overhaul bonus projectiles / anchors / orbiters) and
   * advances `p.volleyCounter`. The caller sets the resulting cooldown via `applyOverhaulCadence`.
   */
  fire(
    ctx: V07ShotEmitterContext,
    p: V07PilotWeaponView,
    tierDef: WeaponTierDef,
    params: V07FireParams,
    volley: OverhaulVolleyState,
  ): void;
  /** Primary impact hook (called after the primary damage was applied). */
  onShotHit(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, enemy: EnemySlot, dealtDmgSub: number): void;
  /** First-lethal-hit kill attribution (non-boss targets; dispatched once per kill). */
  onShotKill(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, killed: EnemySlot, dealtDmgSub: number): void;
  /**
   * Optional burn-kill hook: a burn DoT owned by pilot `p` just dropped non-boss `killed` to 0 HP (`stepHazardsAndBurn`,
   * before `settleKills` frees the slot). Dispatched on the burner's current weapon.
   */
  onBurnKill?(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, killed: EnemySlot): void;
  /** N1 fuse fired: spawn the payload. Returns `true` when the primary keeps flying (FLAK boss continuation). */
  onFuseTrigger(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView): boolean;
  /** N2 anchor pulse tick (hit ring cleared before the call). */
  onAnchorPulse(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView): void;
  /** Single movement owner for the pilot's N3 orbiters (called strictly once per tick). */
  stepOrbiters(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void;
  /**
   * Refit v2 per-tick hook: once per tick for every active pilot, after player shots moved and before the orbiter
   * step, enemy motion and enemy bullet motion (register slow fields, advance Focus charges, plant nodes here).
   */
  stepPilot(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void;
  /**
   * Refit v2 graze hook: pilot `p` just grazed enemy bullet `b` (once per bullet per pilot; beams per graze
   * cooldown), after the graze was paid. `b.sourceEnemyUid` names the shooter (`-1` = none).
   */
  onGraze(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, b: EnemyBulletSlot): void;
  /** Refit v2 bomb hook: pilot `p` just detonated a bomb centred at (`xFx`, `yFx`). */
  onBomb(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, xFx: number, yFx: number): void;
  /**
   * Refit v2 hit-time damage hook for a primary (or child) shot about to strike `e`: receives the falloff-applied
   * SubHp and returns the SubHp to apply before armor, boss calibration and the boss rail (distance bands,
   * post-bounce bonuses). Return `dmgSub` unchanged when the card does not modify it.
   */
  hitDamageSub(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, e: EnemySlot, dmgSub: number): number;
  /**
   * Overhauls v3 co-op hook (optional): the PARTNER's (non-Module) `shot` is about to strike `e`; `owner` is the pilot
   * whose handler this is. Runs right after the shooter's own `hitDamageSub` and before the condition calibration,
   * armor and the shooter's boss rail. Return `dmgSub` unchanged when no card of `owner` applies (e.g. a beacon or a
   * curtain the partner fires through).
   */
  partnerHitDamageSub?(ctx: V07ShotEmitterContext, owner: V07PilotWeaponView, shot: V07ShotSlotView, e: EnemySlot, dmgSub: number): number;
  /**
   * Overhauls v3 (D-076) boss condition hook: the condition level (bps, `0..10_000`) of `shot` striking boss part `e`,
   * read right after `hitDamageSub`. The Overhaul boss target interpolates from the build's floor (`0`) to its peak
   * (`10_000`); `overhaulBossConditionBps` clamps the result. Optional: without it (and in the base handler) the level
   * is the fire-time stamp `shot.conditionBps`. Refine it here for hit-time conditions (point-blank distance, a
   * marked or beaconed target). Never model the condition in `bossVolleyExpectation` as well.
   */
  bossConditionBps?(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, e: EnemySlot): number;
  /**
   * Analytic expected boss-part SubHp per base volley interval (SubHp × bps, cadence-weighted) that `mask`'s
   * volley geometry lands on the static target in `geo` (`mask = 0` = the bare tier). Every boss-capable
   * projectile of the plan is modeled (cones, nozzle trades, sweeps, slugs, orbs, ramps); the Overhaul boss
   * calibration (`overhaulBossHitScaleBps`) scales each Overhaul boss hit by `T(mask) × E(0) / E(mask)`, with `T`
   * interpolated between the build's floor and peak by the hit's condition level. `E` models geometry and cadence
   * only: a condition-dependent damage swing belongs to the floor / peak declaration, never to `E`.
   * `focused` selects the volley the pilot fires in that FOCUS state (cards may change focused fire only);
   * `mask = 0` must not depend on it. `shotClass` is the striking shot's class when the calibration models a real hit
   * (omitted for a purely geometric query): a handler whose volley shape is chosen at fire time by something other
   * than this part (e.g. a slug triggered by another target) may read it to model the volley that really flew.
   * `variant` is the striking shot's `bossVolleyVariant` key (omitted for a geometric query or without the hook): e.g.
   * the Fire Shark's stamped sweep shape or the Shrike's Kinetic Fan lean (signed Ang).
   */
  bossVolleyExpectation(
    tables: V07WeaponTables,
    tierDef: WeaponTierDef,
    level: WeaponLevel,
    mask: number,
    geo: BossHitGeometry,
    focused: boolean,
    shotClass?: number,
    variant?: number,
  ): number;
  /**
   * Optional fire-time volley-shape key of a boss-capable `shot` (`0` = the handler's default volley): for a volley
   * whose geometry hangs on state the struck part cannot see (a post-bomb arc, a speed-widened sweep, a lean). The
   * boss calibration keys its cache on it and hands it to `bossVolleyExpectation` as `variant`, so `E(mask)` models
   * the volley that really flew.
   */
  bossVolleyVariant?(shot: V07ShotSlotView): number;
  /**
   * Optional per-hit calibration cap (× `T`, default 4) for a handler whose `bossVolleyExpectation` is exact against
   * the live volley, so a build that lands far fewer hits than the bare tier (a widened sweep) can still be made whole.
   */
  readonly bossHitScaleMaxTMult?: number;
}

/* ------------------------------------------------------------------ */
/* Overhaul card helpers                                               */
/* ------------------------------------------------------------------ */

/** `bit = familyIndex * 3 + (rank - 1)`. */
export function upgradeBit(familyIndex: number, rank: number): number {
  return familyIndex * 3 + (rank - 1);
}

export function hasUpgradeBit(mask: number, bit: number): boolean {
  return (mask & (1 << bit)) !== 0;
}

/** Owned rank in a family (`0..3`; ranks are contiguous as enforced by the refit engine). */
export function ownedRank(mask: number, familyIndex: number): 0 | 1 | 2 | 3 {
  if (hasUpgradeBit(mask, upgradeBit(familyIndex, 3))) return 3;
  if (hasUpgradeBit(mask, upgradeBit(familyIndex, 2))) return 2;
  if (hasUpgradeBit(mask, upgradeBit(familyIndex, 1))) return 1;
  return 0;
}

/** Refit v2 family keys in grammar order: [FOCUS, FLIGHT, ROLE] (mirrors `@content/overhauls/*`). */
const FAMILY_KEYS: Readonly<Record<WeaponId, readonly [string, string, string]>> = {
  wpn_spread: ['buckshot', 'slipstream', 'flak'],
  wpn_flame: ['lance', 'napalm', 'backdraft'],
  wpn_beam: ['rail', 'refr', 'arc'],
  wpn_seeker: ['vector', 'whip', 'escort'],
  wpn_flamer: ['dragon', 'hydra', 'nova'],
  wpn_chakram: ['sawlance', 'slingshot', 'aegis'],
};

/** Refit v2 family indices (grammar order). */
export const FAMILY_FOCUS = 0;
export const FAMILY_FLIGHT = 1;
export const FAMILY_ROLE = 2;

/** Deterministic card id (`wu_<weapon>_<family>_<rank>`); mirrors `WEAPON_UPGRADES_BY_WEAPON` ordering. */
export function upgradeId(weaponId: WeaponId, familyIndex: number, rank: number): WeaponUpgradeId {
  const key = weaponId.slice('wpn_'.length);
  const family = FAMILY_KEYS[weaponId][familyIndex];
  return `wu_${key}_${family}_${rank}` as WeaponUpgradeId;
}

/** Refit v2: owned rank of each family (grammar order FOCUS / FLIGHT / ROLE) into the volley plan. */
export function resolveVolleyRanks(volley: OverhaulVolleyState, mask: number): void {
  volley.rank0 = ownedRank(mask, FAMILY_FOCUS);
  volley.rank1 = ownedRank(mask, FAMILY_FLIGHT);
  volley.rank2 = ownedRank(mask, FAMILY_ROLE);
}

/** Params of the card at (`familyIndex`, `rank`) for `weaponId`. */
export function cardParams(
  tables: V07WeaponTables,
  weaponId: WeaponId,
  familyIndex: number,
  rank: number,
): OverhaulParams {
  return tables.weaponUpgrades[upgradeId(weaponId, familyIndex, rank)].params;
}

/** Declared net single-target boss ΔDPS (bps, signed) of a card with its condition unmet (condition 0). */
export function cardBossFloorDeltaBps(tables: V07WeaponTables, weaponId: WeaponId, familyIndex: number, rank: number): number {
  return tables.weaponUpgrades[upgradeId(weaponId, familyIndex, rank)].bossFloorDeltaBps;
}

/** Declared net single-target boss ΔDPS (bps, signed) of a card with its condition fully met (condition 10_000). */
export function cardBossPeakDeltaBps(tables: V07WeaponTables, weaponId: WeaponId, familyIndex: number, rank: number): number {
  return tables.weaponUpgrades[upgradeId(weaponId, familyIndex, rank)].bossPeakDeltaBps;
}

/** Weapon-wide ceiling (bps) on the build's boss calibration target (identical on every card of the weapon). */
export function weaponBossTargetCeilingBps(tables: V07WeaponTables, weaponId: WeaponId): number {
  return tables.weaponUpgrades[upgradeId(weaponId, FAMILY_FOCUS, 1)].bossTargetCeilingBps;
}
