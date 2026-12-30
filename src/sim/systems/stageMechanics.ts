/**
 * Core V2 stage & enemy mechanics (schema 8, D-083): seven reusable deterministic primitives, stepped once per
 * tick right after the timeline (`stepWorld` 3b) in pure Q24.8 with zero RNG.
 *   (1) Breach / Submerged enemy cycle (`EnemyDef.submerge` → `EnemySlot.submergedState`),
 *   (2) Linked Fence partners (`EnemyDef.linkFence`; the `linkFence` attack itself fires in `enemies.ts`),
 *   (3) Shield Relay projection (`EnemyDef.shieldRelay` → `EnemySlot.shieldedByUid`),
 *   (4) Directional Armor / Reflector stances (`EnemyDef.directionalArmor` → `EnemySlot.stanceTicks` / `poseAngle1024`),
 *   (5) Returning / Split-on-Death ordnance (`EnemyDef.splitOnDeath`; returning rounds fly in `enemies.ts`, chain
 *       splash resolves in `combat.ts`),
 *   (6) Stage Vector / Vortex fields (`FixedSetPieceSegmentDef.hazardEvents` → `WorldState.stageWindForceFx` + hazards),
 *   (7) Acquisition cones, destructible `onDeathTrigger` props & lethal trench walls (`FixedSetPieceSegmentDef.trench`).
 * Solid blast walls (`BossPhaseDef.solidWalls` and stage doors) slide, keep their 48 px corridors and push the
 * pilot here; shot blocking and lethal trench contact resolve where shots and pilots collide (`combat.ts`), and
 * the same walls are real enemy cover (`segmentHitsSolidWall`: no spotlight lock, bullet or beam passes a live one).
 * This module never imports the combat / boss / enemy steppers (they call into it), so no value cycle can form.
 */
import type {
  ContentRegistry,
  DirectionalArmorDef,
  EnemyAttackDef,
  EnemyDef,
  FixedSetPieceSegmentDef,
  OnDeathTriggerKind,
  SolidWallDef,
  StageHazardEventDef,
  WeaponId,
} from '@content/types';
import { resolveSectorDef } from '@content/types';
import type { WeaponPlaneDef } from '@content/weaponPlanes';
import {
  BOSS_HULL_SOURCE_UID,
  BPS_ONE,
  MAX_STAGE_WIND_FORCE_FX,
  MAX_VORTEX_FORCE_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  REFLECTOR_MIN_RANGE_FX,
  SHIELD_RELAY_DR_MAX_BPS,
  SHIELD_RELAY_DR_MIN_BPS,
  SHIELD_RELAY_MAX_ALLIES,
  SOLID_WALL_CORRIDOR_FX,
  VORTEX_MEDAL_MULT,
} from '@sim/constants';
import {
  ANGLE_DOWN,
  absInt,
  clampInt,
  divTrunc,
  fxAimVelocity,
  fxAtan2,
  fxCos,
  fxHypot,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import {
  SLOW_FIELD_MIN_SCALE_BPS,
  allocEnemyBullet,
  allocHazard,
  enemyIntangible,
  enemyJammedAt,
  freeSlot,
  nextLiveBullet,
  type EnemyBulletSlot,
  type EnemySlot,
  type HazardSlot,
  type PlayerShotSlot,
} from '@sim/state/pools';
import { hasTrophyBoon, pilotHitboxRadiusFx, trophyBoonMagnitude } from '@sim/state/pilotStats';
import type { PlayerState, WorldState } from '@sim/state/world';
import { spawnPickupCluster } from './economy';
import { PLAYER_BOUNDS, resolvePlayerBounds } from './movement';
import { jamEnemy } from './overhaulCore';

/* ------------------------------------------------------------------ */
/* Tunables                                                            */
/* ------------------------------------------------------------------ */

const ANGLE_MASK = 1023;
const ANGLE_HALF_TURN = 512;
/** Solid-wall materialization telegraph (the pilot is never shoved by an invisible wall). */
export const WALL_SPAWN_TELEGRAPH_TICKS = 24;
/** Padding kept between a pushed pilot and the wall face (4 px). */
const WALL_PUSH_PAD_FX = 1_024;
/** D-088: granted only when every valid wall exit is threatened. */
const WALL_PUSH_IFRAMES_TICKS = 15;
/** Lifetime written on walls that outlive their phase (the phase / segment transition frees them). */
const WALL_UNTIL_PHASE_END_TICKS = 7_200_000;
/** Reactor Trench: the narrowest corridor the walls ever close to (64 px) and the thinnest solid wall (1 px half). */
export const TRENCH_MIN_CORRIDOR_FX = 16_384;
const WALL_MIN_HALF_W_FX = 256;
/** Kiln-Heart Trophy: a stage slag zone slows bullets only while its owner fights within this reach of it (96 px). */
const KILN_STAGE_ZONE_REACH_FX = 24_576;
/** Default fissure / column half-width (48 px) and jet contact damage. */
const DEFAULT_COLUMN_HALF_W_FX = 12_288;
const DEFAULT_COLUMN_DAMAGE_SUB = 150;
/** `onDeathTrigger` payloads: a slag surge (per tick, doubling per ground unit it wipes, capped ×8) and arc discharge. */
const SLAG_SURGE_BASE_DAMAGE_SUB = 2_000;
const SLAG_SURGE_MAX_DAMAGE_SUB = 16_000;
const SLAG_SURGE_TELEGRAPH_TICKS = 30;
const SLAG_SURGE_DURATION_TICKS = 90;
const ARC_DISCHARGE_DAMAGE_SUB = 12_000;
const ARC_DISCHARGE_RANGE_FX = 40_960; // 160 px
const ARC_DISCHARGE_MAX_TARGETS = 4;
const ARC_COLUMN_HALF_W_FX = 2_560; // 10 px
const ARC_COLUMN_TELEGRAPH_TICKS = 1;
const ARC_COLUMN_DURATION_TICKS = 24;
/** Hidden Medal Cache revealed by a shattered blast door. */
const SHATTER_DOOR_MEDALS = 5;
/** Score of a vortex-overcharged medal (`VORTEX_MEDAL_MULT` × the economy's 200-point medal). */
const VORTEX_MEDAL_SCORE = 200 * VORTEX_MEDAL_MULT;
/** Sniper lock: re-lock cooldown and default rail telegraph / live window. */
const SEARCHLIGHT_RELOCK_TICKS = 150;
const SEARCHLIGHT_RAIL_TELEGRAPH_TICKS = 24;
const SEARCHLIGHT_RAIL_LIVE_TICKS = 18;
const MIN_RAIL_LENGTH_FX = 16_384;
/** Arming telegraph of a split-on-death bomblet (no contact, no movement). */
const SPLIT_ARMING_TICKS = 12;
/** Boss parts own pool slots `0..31`; every non-boss unit lives above them. */
const BOSS_SLOT_START = 32;
/** Lethal trench walls carry this SubHp (a shield charge absorbs one contact like any other hit). */
const TRENCH_CONTACT_DAMAGE_SUB = 999_999;

/**
 * Stage-mechanic hazards a segment change always clears. `solid_wall` entries are freed only while stage-owned
 * (`ownerUid === -1`): boss-owned blast walls belong to the boss rig and leave on its phase / form / outcome clocks.
 */
const STAGE_HAZARD_KINDS: ReadonlySet<string> = new Set([
  'slag_jet',
  'lightning_column',
  'vortex_field',
  'searchlight_cone',
  'solid_wall',
  'trench_wall',
]);

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

/** Signed smallest angular difference `a - b` in Angle1024 units (`-512..511`). */
function angDiff(a: number, b: number): number {
  let d = (a - b) & ANGLE_MASK;
  if (d >= ANGLE_HALF_TURN) d -= 1024;
  return d;
}

function enemyDef(registry: ContentRegistry, e: Readonly<EnemySlot>): EnemyDef | undefined {
  return e.enemyId === null ? undefined : registry.enemies[e.enemyId];
}

/** True while `e` is a live, fully arrived non-boss unit. */
function liveNonBoss(e: Readonly<EnemySlot>): boolean {
  return e.active && e.bossPartId === null && e.hpSub > 0 && e.leadInTicks === 0;
}

function nearestAlivePilot(world: WorldState, x: number, y: number): PlayerState | null {
  let best: PlayerState | null = null;
  let bestDistSq = 0;
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    const dx = p.x - x;
    const dy = p.y - y;
    const distSq = dx * dx + dy * dy;
    if (best === null || distSq < bestDistSq) {
      best = p;
      bestDistSq = distSq;
    }
  }
  return best;
}

function findEnemyByUid(world: WorldState, uid: number): EnemySlot | null {
  if (uid < 0) return null;
  for (const e of world.pools.enemies) {
    if (e.active && e.uid === uid && e.hpSub > 0) return e;
  }
  return null;
}

function isOnScreen(x: number, y: number): boolean {
  return x >= 0 && x <= PLAYFIELD_W_FX && y >= 0 && y <= PLAYFIELD_H_FX;
}

function circleHitsBox(px: number, py: number, cx: number, cy: number, halfW: number, halfH: number, radiusFx: number): boolean {
  const nx = clampInt(px, cx - halfW, cx + halfW);
  const ny = clampInt(py, cy - halfH, cy + halfH);
  return fxWithinRadius(px, py, nx, ny, radiusFx);
}

function spawnHazard(world: WorldState, init: (h: HazardSlot) => void): HazardSlot | null {
  const index = allocHazard(world);
  if (index === -1) return null;
  const h = at(world.pools.hazards, index);
  init(h);
  return h;
}

function baseHazard(h: HazardSlot, kind: HazardSlot['kind']): void {
  h.kind = kind;
  h.pilot = -1;
  h.radiusFx = 0;
  h.damageSub = 0;
  h.remainingTicks = 1;
  h.maxTicks = 1;
  h.tickInterval = 1;
  h.budgetRemainingSub = 0;
  h.telegraphTicks = 0;
  h.shape = 'circle';
  h.halfWFx = 0;
  h.halfHFx = 0;
  h.angleAng = ANGLE_DOWN;
  h.forceFx = 0;
  h.vx = 0;
  h.ownerUid = -1;
}

/** Full-height column (fissure, lightning, surge) centred on `xFx`. */
function columnHazard(world: WorldState, kind: 'slag_jet' | 'lightning_column', xFx: number, halfWFx: number, damageSub: number, telegraphTicks: number, durationTicks: number, pilot: -1 | 0 | 1): HazardSlot | null {
  const halfW = maxInt(256, halfWFx);
  const x = clampInt(xFx, halfW, PLAYFIELD_W_FX - halfW);
  const telegraph = maxInt(0, telegraphTicks);
  return spawnHazard(world, (h) => {
    baseHazard(h, kind);
    h.pilot = pilot;
    h.x = x;
    h.y = divTrunc(PLAYFIELD_H_FX, 2);
    h.shape = 'rect';
    h.halfWFx = halfW;
    h.halfHFx = PLAYFIELD_H_FX;
    h.radiusFx = halfW;
    h.damageSub = damageSub;
    h.telegraphTicks = telegraph;
    // `remainingTicks` is the live lifetime: the hazard clock never spends it while the telegraph runs.
    h.remainingTicks = maxInt(1, durationTicks);
    h.maxTicks = h.remainingTicks;
  });
}

/** True while `e`'s attack clock is frozen solid (relay stagger / a 0-scale JAM): nothing it owns may emit. */
function attackClockFrozen(world: WorldState, e: Readonly<EnemySlot>): boolean {
  return e.jamScaleBps <= 0 && enemyJammedAt(e, world.tick);
}

/* ------------------------------------------------------------------ */
/* (3)(4) Damage queries the shot / beam passes call                   */
/* ------------------------------------------------------------------ */

/** True while (`fromXFx`, `fromYFx`) lies inside the unit's frontal `± halfAngleAng` stance arc. */
export function stanceIsFrontal(e: Readonly<EnemySlot>, armor: DirectionalArmorDef, fromXFx: number, fromYFx: number): boolean {
  return absInt(angDiff(fxAtan2(fromYFx - e.y, fromXFx - e.x), e.poseAngle1024)) <= armor.halfAngleAng;
}

function relayDrBps(world: WorldState, registry: ContentRegistry, e: Readonly<EnemySlot>): number {
  if (e.shieldedByUid < 0) return 0;
  const projector = findEnemyByUid(world, e.shieldedByUid);
  if (projector === null || enemyIntangible(projector)) return 0;
  return clampInt(enemyDef(registry, projector)?.shieldRelay?.drBps ?? 0, SHIELD_RELAY_DR_MIN_BPS, SHIELD_RELAY_DR_MAX_BPS);
}

/**
 * Damage factor (bps) of a hit arriving from (`fromXFx`, `fromYFx`): open frontal stance armor, then the relay shield.
 * Both apply to direct shots only. Splash, arcs, orbiters and every other `secondaryDamage` source, as well as burn,
 * bypass them on purpose: they have no approach direction to block, and they are the counter to a shielded formation.
 */
export function enemyIncomingDamageBps(world: WorldState, registry: ContentRegistry, e: Readonly<EnemySlot>, fromXFx: number, fromYFx: number): number {
  if (e.bossPartId !== null) return BPS_ONE;
  let bps = BPS_ONE;
  const armor = enemyDef(registry, e)?.directionalArmor;
  if (armor !== undefined && armor.reflector !== true && e.stanceTicks > 0 && stanceIsFrontal(e, armor, fromXFx, fromYFx)) {
    bps = scaleBps(bps, BPS_ONE - clampInt(armor.drBps, 0, BPS_ONE));
  }
  const drBps = relayDrBps(world, registry, e);
  if (drBps > 0) bps = scaleBps(bps, BPS_ONE - drBps);
  return bps;
}

/**
 * Reflector stance: an open `reflector` stance answers a frontal hit from beyond 48 px with a counter shot (rate limited).
 * (`originXFx`, `originYFx`) is the shooter's firing origin — the point-blank suppression is measured from there,
 * never from the shot's per-tick position — while (`fromXFx`, `fromYFx`), the shot's approach point, decides the
 * frontal arc. Both default to (`fromXFx`, `fromYFx`).
 */
export function reflectorAnswers(
  world: WorldState,
  registry: ContentRegistry,
  e: EnemySlot,
  fromXFx: number,
  fromYFx: number,
  originXFx = fromXFx,
  originYFx = fromYFx,
): EnemyAttackDef | null {
  if (e.bossPartId !== null) return null;
  if (attackClockFrozen(world, e)) return null;
  const armor = enemyDef(registry, e)?.directionalArmor;
  if (armor === undefined || armor.reflector !== true || armor.reflectAttack === undefined) return null;
  if (e.stanceTicks <= 0 || !stanceIsFrontal(e, armor, fromXFx, fromYFx)) return null;
  // Counter needles are suppressed inside the stance's minimum range (48 px) of whoever fired the shot.
  if (fxWithinRadius(e.x, e.y, originXFx, originYFx, (armor.reflectorMinRangeFx ?? REFLECTOR_MIN_RANGE_FX) - 1)) return null;
  const cooldown = maxInt(1, armor.stanceHoldTicks ?? 30);
  if (world.tick - e.lastReflectTick < cooldown) return null;
  e.lastReflectTick = world.tick;
  return armor.reflectAttack;
}

/**
 * Emits `attack` from (`x`, `y`) at (`targetXFx`, `targetYFx`) as a standard enemy volley (reflector counters,
 * searchlight sniper rails). `isBeam` makes every round a stationary line locked on the target point (it only tracks
 * its emitter when the attack authors `bindToSource`). Every authored ordnance / beam flag rides along, so a
 * `friendlyFire` spotlight rail baits boss parts exactly like any other enemy beam.
 */
export function fireEnemyVolleyAt(
  world: WorldState,
  sourceUid: number,
  x: number,
  y: number,
  targetXFx: number,
  targetYFx: number,
  attack: EnemyAttackDef,
  opts: { readonly isBeam?: boolean; readonly telegraphTicks?: number; readonly liveTicks?: number } = {},
): void {
  if (!isOnScreen(x, y)) return;
  const isBeam = opts.isBeam === true;
  const baseAng = fxAtan2(targetYFx - y, targetXFx - x);
  const count = maxInt(1, attack.bulletCount);
  const step = count > 1 ? divTrunc(attack.spreadAng, count - 1) : 0;
  const half = divTrunc(attack.spreadAng, 2);
  const speedFx = attack.bulletSpeedFx;
  for (let i = 0; i < count; i++) {
    const index = allocEnemyBullet(world);
    if (index === -1) return;
    const b = at(world.pools.enemyBullets, index);
    const ang = (baseAng - half + step * i) & ANGLE_MASK;
    b.x = x;
    b.y = y;
    b.spawnXFx = x;
    b.spawnYFx = y;
    b.angleAng = ang;
    b.radiusFx = attack.bulletRadiusFx;
    b.damageSub = attack.bulletDamageSub;
    b.shape = attack.bulletShape;
    b.grazeEligible = attack.grazeEligible;
    b.sourceEnemyUid = sourceUid;
    b.secondarySourceEnemyUid = -1;
    b.isBoss = false;
    // Core V2: returning rounds, chain-splash ordnance and friendly-fire beams carry their attack flags.
    b.returnAfterTicks = attack.returnAfterTicks ?? 0;
    b.chainRadiusFx = attack.chainRadiusFx ?? 0;
    b.friendlyFire = attack.friendlyFire === true;
    b.brakeAfterTicks = attack.brakeAfterTicks ?? 0;
    if (isBeam) {
      b.vx = 0;
      b.vy = 0;
      b.isBeam = true;
      b.logicalBeamId = b.uid;
      b.lengthFx =
        attack.beamLengthFx !== undefined && attack.beamLengthFx > 0
          ? attack.beamLengthFx
          : minInt(PLAYFIELD_H_FX, maxInt(MIN_RAIL_LENGTH_FX, attack.rangeFx));
      b.telegraphTicks = maxInt(0, opts.telegraphTicks ?? attack.telegraphTicks ?? SEARCHLIGHT_RAIL_TELEGRAPH_TICKS);
      // Step 5 spends a warning tick immediately and freezes age through the transition.
      // Count the first live frame as age 1 for both pilot collision and friendly fire.
      if (b.telegraphTicks > 0) {
        b.telegraphTicks += 1;
        b.ageTicks = 1;
      }
      b.maxAgeTicks = maxInt(1, opts.liveTicks ?? attack.durationTicks ?? SEARCHLIGHT_RAIL_LIVE_TICKS);
      b.bindToSource = attack.bindToSource === true;
      b.beamAngVelAng = attack.beamAngVelAng ?? 0;
    } else {
      b.vx = speedFx === 0 ? 0 : fxMul(fxCos(ang), speedFx);
      b.vy = speedFx === 0 ? 0 : fxMul(fxSin(ang), speedFx);
      b.maxAgeTicks = speedFx > 0 ? maxInt(1, divTrunc(attack.rangeFx, speedFx)) : 600;
    }
  }
  if (isBeam) return; // The searchlight already cued the locked pilot.
  const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
  if (cue !== null) {
    cue.kind = 'reflector_counter';
    cue.xFx = x;
    cue.yFx = y;
  }
}

/* ------------------------------------------------------------------ */
/* (3) Shield Relay                                                    */
/* ------------------------------------------------------------------ */

function stepShieldRelays(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  let anyProjector = false;
  for (let i = BOSS_SLOT_START; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (!e.active) continue;
    if (e.shieldedByUid !== -1) e.shieldedByUid = -1;
    if (!anyProjector && liveNonBoss(e) && enemyDef(registry, e)?.shieldRelay !== undefined) anyProjector = true;
  }
  if (!anyProjector) return;
  for (let i = BOSS_SLOT_START; i < enemies.length; i++) {
    const projector = at(enemies, i);
    if (!liveNonBoss(projector) || enemyIntangible(projector)) continue;
    const relay = enemyDef(registry, projector)?.shieldRelay;
    if (relay === undefined) continue;
    const maxAllies = clampInt(relay.maxAllies, 0, SHIELD_RELAY_MAX_ALLIES);
    // Nearest `maxAllies` non-boss allies inside the radius (distance, then the lower uid); boss parts are never
    // shielded, and neither is a unit that carries a relay of its own (zero mutual / reciprocal shielding).
    let picked = 0;
    let lastDistSq = -1;
    let lastUid = -1;
    while (picked < maxAllies) {
      let best: EnemySlot | null = null;
      let bestDistSq = 0;
      for (let j = BOSS_SLOT_START; j < enemies.length; j++) {
        const ally = at(enemies, j);
        if (!liveNonBoss(ally) || ally === projector || ally.shieldedByUid !== -1 || enemyIntangible(ally)) continue;
        if (enemyDef(registry, ally)?.shieldRelay !== undefined) continue;
        if (!fxWithinRadius(projector.x, projector.y, ally.x, ally.y, relay.radiusFx)) continue;
        const dx = ally.x - projector.x;
        const dy = ally.y - projector.y;
        const distSq = dx * dx + dy * dy;
        // Allies already ranked (nearer, or the same distance with the lower uid) sit behind the moving cursor.
        if (lastDistSq >= 0 && (distSq < lastDistSq || (distSq === lastDistSq && ally.uid <= lastUid))) continue;
        if (best === null || distSq < bestDistSq || (distSq === bestDistSq && ally.uid < best.uid)) {
          best = ally;
          bestDistSq = distSq;
        }
      }
      if (best === null) break;
      best.shieldedByUid = projector.uid;
      lastDistSq = bestDistSq;
      lastUid = best.uid;
      picked += 1;
    }
  }
}

/** The projector `dead` drops: every recipient loses the shield and is staggered (attack clock frozen) for the relay's duration. */
export function staggerShieldRelayRecipients(world: WorldState, registry: ContentRegistry, dead: Readonly<EnemySlot>): void {
  if (dead.bossPartId !== null || dead.enemyId === null) return;
  const staggerTicks = registry.enemies[dead.enemyId].shieldRelay?.staggerTicks ?? 0;
  if (staggerTicks <= 0) return;
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.bossPartId !== null || e.shieldedByUid !== dead.uid) continue;
    e.shieldedByUid = -1;
    jamEnemy(world, e, maxInt(1, staggerTicks), 0);
  }
}

/* ------------------------------------------------------------------ */
/* (1) Breach cycle & (2) Linked Fence partners                        */
/* ------------------------------------------------------------------ */

function stepBreachCycles(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  for (let i = BOSS_SLOT_START; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (!e.active) continue;
    if (e.submergedState !== 0) e.submergedState = 0;
    // Units still sliding in count too (`ageTicks` stays 0): a diver authored to start submerged arrives submerged.
    if (e.bossPartId !== null || e.hpSub <= 0) continue;
    const cycle = enemyDef(registry, e)?.submerge;
    if (cycle === undefined) continue;
    const telegraph = maxInt(0, cycle.telegraphTicks);
    const total = maxInt(1, cycle.surfaceTicks + telegraph + cycle.submergedTicks + telegraph);
    let t = (e.ageTicks + maxInt(0, cycle.phaseOffsetTicks ?? 0)) % total;
    if (t < 0) t += total;
    if (t < cycle.surfaceTicks) continue;
    t -= cycle.surfaceTicks;
    if (t < telegraph) {
      e.submergedState = 2; // dive ripple
    } else if (t - telegraph < cycle.submergedTicks) {
      e.submergedState = 1; // submerged: intangible
    } else {
      e.submergedState = 2; // surfacing sonar
    }
  }
}

/** JAM affects the attack clock. A visible jammed pylon can still anchor its partner's fence. */
export function liveFenceEndpoint(e: EnemySlot): boolean {
  return liveNonBoss(e) && e.shutterOpen && !enemyIntangible(e) && isOnScreen(e.x, e.y);
}

function stepLinkFences(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  for (let i = BOSS_SLOT_START; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (e.active && e.linkPartnerEnemyUid !== -1) e.linkPartnerEnemyUid = -1;
  }
  for (let i = BOSS_SLOT_START; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (!liveNonBoss(e) || e.enemyId === null) continue;
    const maxRangeFx = registry.enemies[e.enemyId].linkFence?.maxRangeFx;
    if (maxRangeFx === undefined || !liveFenceEndpoint(e)) continue;
    let best: EnemySlot | null = null;
    let bestDistSq = 0;
    for (let j = BOSS_SLOT_START; j < enemies.length; j++) {
      const other = at(enemies, j);
      if (other === e || other.enemyId !== e.enemyId || !liveFenceEndpoint(other)) continue;
      if (!fxWithinRadius(e.x, e.y, other.x, other.y, maxRangeFx)) continue;
      const dx = other.x - e.x;
      const dy = other.y - e.y;
      const distSq = dx * dx + dy * dy;
      if (best === null || distSq < bestDistSq || (distSq === bestDistSq && other.uid < best.uid)) {
        best = other;
        bestDistSq = distSq;
      }
    }
    e.linkPartnerEnemyUid = best === null ? -1 : best.uid;
  }
}

/* ------------------------------------------------------------------ */
/* (4) Stance timers                                                   */
/* ------------------------------------------------------------------ */

function stepStances(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  for (let i = BOSS_SLOT_START; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (!e.active || e.bossPartId !== null) continue;
    if (e.stanceTicks > 0) e.stanceTicks -= 1;
    if (!liveNonBoss(e) || !isOnScreen(e.x, e.y)) continue;
    const armor = enemyDef(registry, e)?.directionalArmor;
    if (armor === undefined || e.stanceTicks > 0) continue;
    const timer = e.attackTimers[armor.stanceAttackIndex];
    if (timer === undefined || timer > maxInt(0, armor.stanceLeadTicks) + 1) continue;
    // Unfold: face the nearest pilot and hold the stance through the charge / vent.
    const target = nearestAlivePilot(world, e.x, e.y);
    e.poseAngle1024 = target === null ? ANGLE_DOWN : (fxAtan2(target.y - e.y, target.x - e.x) & ANGLE_MASK);
    e.stanceTicks = maxInt(1, armor.stanceHoldTicks ?? maxInt(0, armor.stanceLeadTicks) + 1);
  }
}

/* ------------------------------------------------------------------ */
/* (7) Searchlight acquisition cones → sniper lock                     */
/* ------------------------------------------------------------------ */

/** Triangle-wave sweep of `sweepHalfAng` either side of straight down (no direction state is needed). */
export function searchlightSweepAng(ageTicks: number, sweepAngVelAng: number, sweepHalfAng: number): number {
  const half = maxInt(0, sweepHalfAng);
  const vel = maxInt(1, absInt(sweepAngVelAng));
  const t = (ageTicks * vel) % maxInt(1, 4 * half);
  const ang = t < 2 * half ? ANGLE_DOWN - half + t : ANGLE_DOWN + 3 * half - t;
  return ang & ANGLE_MASK;
}

function insideCone(ax: number, ay: number, coneAng: number, halfAng: number, lengthFx: number, px: number, py: number, slackFx: number): boolean {
  const dx = px - ax;
  const dy = py - ay;
  const reach = lengthFx + slackFx;
  if (dx * dx + dy * dy > reach * reach) return false;
  return absInt(angDiff(fxAtan2(dy, dx), coneAng)) <= halfAng;
}

function stepSearchlights(world: WorldState, registry: ContentRegistry): void {
  const mech = world.stageMech;
  const enemies = world.pools.enemies;
  const hazards = world.pools.hazards;
  // Per pilot: the first searchlight (lowest slot) that sees it, and the lock length it demands.
  const locker: (EnemySlot | null)[] = [null, null];
  const needed: number[] = [1, 1];
  for (let i = BOSS_SLOT_START; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (!liveNonBoss(e) || e.enemyId === null) continue;
    const light = registry.enemies[e.enemyId].searchlight;
    if (light === undefined) continue;
    // A submerged or staggered (frozen attack clock) searchlight is dark: no cone, no acquisition, no rail.
    if (enemyIntangible(e) || attackClockFrozen(world, e)) continue;
    e.coneAngle1024 = searchlightSweepAng(e.ageTicks, light.sweepAngVelAng, light.sweepHalfAng);
    // One refreshed cone hazard per live searchlight (freed below once its owner is gone).
    const apexX = clampInt(e.x, 0, PLAYFIELD_W_FX);
    const apexY = clampInt(e.y, 0, PLAYFIELD_H_FX);
    let cone: HazardSlot | null = null;
    for (let j = 0; j < hazards.length; j++) {
      const h = at(hazards, j);
      if (h.active && h.kind === 'searchlight_cone' && h.ownerUid === e.uid) {
        cone = h;
        break;
      }
    }
    if (cone === null) {
      cone = spawnHazard(world, (h) => {
        baseHazard(h, 'searchlight_cone');
        h.ownerUid = e.uid;
      });
    }
    if (cone !== null) {
      // Apex (`x`, `y`), sweep centre `angleAng`, half-angle `forceFx`, reach `radiusFx`.
      cone.x = apexX;
      cone.y = apexY;
      cone.angleAng = e.coneAngle1024;
      cone.forceFx = light.halfAngleAng;
      cone.radiusFx = PLAYFIELD_H_FX;
      cone.halfWFx = light.halfAngleAng;
      cone.halfHFx = PLAYFIELD_H_FX;
      cone.remainingTicks = 2;
      cone.maxTicks = maxInt(cone.maxTicks, 2);
    }
    for (const p of world.players) {
      if (!p.active || p.status !== 'Alive' || at(locker, p.pilot) !== null) continue;
      if (!insideCone(apexX, apexY, e.coneAngle1024, light.halfAngleAng, PLAYFIELD_H_FX, p.x, p.y, pilotHitboxRadiusFx(p))) continue;
      // Solid blast walls are real cover: a pilot standing behind one is never spotted through it.
      // Step 5 materializes a wall at `telegraphTicks === 1` on this same tick, so include it here (`maxTelegraphTicks = 1`).
      if (segmentHitsSolidWall(world, apexX, apexY, p.x, p.y, 1)) continue;
      locker[p.pilot] = e;
      needed[p.pilot] = light.lockTicks;
    }
  }
  // Cones whose searchlight died, left the field, submerged or froze vanish on the same tick.
  for (let j = 0; j < hazards.length; j++) {
    const h = at(hazards, j);
    if (!h.active || h.kind !== 'searchlight_cone') continue;
    const owner = findEnemyByUid(world, h.ownerUid);
    if (owner === null || enemyIntangible(owner) || attackClockFrozen(world, owner)) freeSlot(hazards, j);
  }
  const spot = mech.searchlightSpotTicks;
  const cooldown = mech.searchlightCooldownTicks;
  for (const p of world.players) {
    if (!p.active) continue;
    if (at(cooldown, p.pilot) > 0) cooldown[p.pilot] = at(cooldown, p.pilot) - 1;
    const e = at(locker, p.pilot);
    if (e === null) {
      spot[p.pilot] = 0;
      continue;
    }
    spot[p.pilot] = at(spot, p.pilot) + 1;
    if (at(spot, p.pilot) < maxInt(1, at(needed, p.pilot)) || at(cooldown, p.pilot) > 0) continue;
    // Locked: the searchlight rails the pilot's position at the lock tick (dashed line, then the shot).
    const light = e.enemyId === null ? undefined : registry.enemies[e.enemyId].searchlight;
    const rail = e.enemyId === null || light === undefined ? undefined : registry.enemies[e.enemyId].attacks[light.railAttackIndex];
    spot[p.pilot] = 0;
    cooldown[p.pilot] = SEARCHLIGHT_RELOCK_TICKS;
    const cue = pushEvent(world.events, 'boss_attack_cue', world.tick, p.pilot);
    if (cue !== null) {
      cue.kind = 'sniper_lock';
      cue.xFx = p.x;
      cue.yFx = p.y;
    }
    if (rail !== undefined) {
      fireEnemyVolleyAt(world, e.uid, clampInt(e.x, 0, PLAYFIELD_W_FX), clampInt(e.y, 0, PLAYFIELD_H_FX), p.x, p.y, rail, {
        isBeam: true,
        ...(rail.telegraphTicks === undefined ? {} : { telegraphTicks: rail.telegraphTicks }),
      });
    }
  }
}

/* ------------------------------------------------------------------ */
/* (e) Solid blast walls: slide, corridors, pilot push, shot blocking  */
/* ------------------------------------------------------------------ */

/**
 * Spawns one sliding solid wall (`ownerUid`: a boss part / hull uid, or -1 for a stage door). Every wall live at
 * once has to fit `sum(2 · halfW) + (count + 1) · corridor <= PLAYFIELD_W_FX` for the corridor solver in
 * `stepSolidWalls` to place them, so the newcomer is narrowed to the width the others leave and refused (null)
 * when not even the thinnest wall fits.
 */
export function spawnSolidWall(world: WorldState, def: SolidWallDef, ownerUid: number): HazardSlot | null {
  const maxHalfW = maxInt(WALL_MIN_HALF_W_FX, (PLAYFIELD_W_FX - 2 * SOLID_WALL_CORRIDOR_FX) >> 1);
  let liveCount = 0;
  let liveHalfW = 0;
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== 'solid_wall') continue;
    liveCount += 1;
    liveHalfW += h.halfWFx;
  }
  const room = PLAYFIELD_W_FX - (liveCount + 2) * SOLID_WALL_CORRIDOR_FX - 2 * liveHalfW;
  if (room < 2 * WALL_MIN_HALF_W_FX) return null;
  const halfW = clampInt(minInt(def.halfWFx, divTrunc(room, 2)), WALL_MIN_HALF_W_FX, maxHalfW);
  const halfH = clampInt(def.halfHFx, 256, PLAYFIELD_H_FX);
  const lifetime = def.durationTicks !== undefined && def.durationTicks > 0 ? def.durationTicks : WALL_UNTIL_PHASE_END_TICKS;
  return spawnHazard(world, (h) => {
    baseHazard(h, 'solid_wall');
    h.x = clampInt(def.xFx, halfW, PLAYFIELD_W_FX - halfW);
    h.y = clampInt(def.yFx, 0, PLAYFIELD_H_FX);
    h.shape = 'rect';
    h.halfWFx = halfW;
    h.halfHFx = halfH;
    h.radiusFx = halfW;
    h.vx = def.vxFx;
    h.telegraphTicks = WALL_SPAWN_TELEGRAPH_TICKS;
    // The lifetime starts when the wall materializes: the hazard clock never spends it during the telegraph.
    h.remainingTicks = lifetime;
    h.maxTicks = lifetime;
    h.ownerUid = ownerUid;
  });
}

/** Frees every solid wall owned by `ownerUid` (omit `ownerUid` to clear every wall, whatever its owner). */
export function clearSolidWalls(world: WorldState, ownerUid?: number): number {
  const hazards = world.pools.hazards;
  let freed = 0;
  for (let i = 0; i < hazards.length; i++) {
    const h = at(hazards, i);
    if (!h.active || h.kind !== 'solid_wall') continue;
    if (ownerUid !== undefined && h.ownerUid !== ownerUid) continue;
    freeSlot(hazards, i);
    freed += 1;
  }
  return freed;
}

function materializedWalls(hazards: readonly HazardSlot[]): HazardSlot[] {
  const walls: HazardSlot[] = [];
  for (let i = 0; i < hazards.length; i++) {
    const h = at(hazards, i);
    if (h.active && h.kind === 'solid_wall') walls.push(h);
  }
  // Stable left-to-right order (x, then the lower uid).
  for (let i = 1; i < walls.length; i++) {
    const h = walls[i] as HazardSlot;
    let j = i - 1;
    while (j >= 0) {
      const prev = walls[j] as HazardSlot;
      if (prev.x < h.x || (prev.x === h.x && prev.uid <= h.uid)) break;
      walls[j + 1] = prev;
      j -= 1;
    }
    walls[j + 1] = h;
  }
  return walls;
}

function pilotOverlapsAnyWall(walls: readonly HazardSlot[], x: number, y: number, hitR: number): boolean {
  for (const w of walls) {
    if (w.telegraphTicks > 1) continue;
    if (circleHitsBox(x, y, w.x, w.y, w.halfWFx, w.halfHFx, hitR)) return true;
  }
  return false;
}

/** True while (`x`, `y`) with hit radius `hitR` overlaps a live lethal trench wall: a safe-push never lands a pilot in one. */
function pilotOverlapsAnyTrench(world: WorldState, x: number, y: number, hitR: number): boolean {
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== 'trench_wall' || h.damageSub <= 0) continue;
    if (circleHitsBox(x, y, h.x, h.y, h.halfWFx, h.halfHFx, hitR)) return true;
  }
  return false;
}

/** How far a bound beam's muzzle may move before collisions, on either axis. 0 while its emitter stands still. */
function beamMuzzlePad(world: WorldState, b: EnemyBulletSlot): number {
  if (!b.bindToSource) return 0;
  // A bound beam stores its last muzzle displacement in vx/vy, including articulated boss motion.
  let pad = fxHypot(b.vx, b.vy);
  const source = b.sourceEnemyUid === BOSS_HULL_SOURCE_UID ? world.boss : findEnemyByUid(world, b.sourceEnemyUid);
  if (source !== null) {
    const dx = source.x + b.bindOffsetXFx - b.x;
    const dy = source.y + b.bindOffsetYFx - b.y;
    pad = maxInt(pad, fxHypot(dx, dy) + fxHypot(source.vx, source.vy));
  }
  return pad;
}

/** Bound beams snap to their emitters after motion. Allow for the larger displacement at either end. */
function beamMotionPad(world: WorldState, b: EnemyBulletSlot): number {
  if (!b.bindToSource) return 0;
  let pad = beamMuzzlePad(world, b);
  const target = findEnemyByUid(world, b.secondarySourceEnemyUid);
  if (target !== null) {
    const dx = target.x - b.x - fxMul(fxCos(b.angleAng), b.lengthFx);
    const dy = target.y - b.y - fxMul(fxSin(b.angleAng), b.lengthFx);
    pad = maxInt(pad, fxHypot(dx, dy) + fxHypot(target.vx, target.vy));
  }
  return pad;
}

function beamHitsExit(b: EnemyBulletSlot, angle: number, x: number, y: number, radius: number): boolean {
  const endX = b.x + fxMul(fxCos(angle), b.lengthFx);
  const endY = b.y + fxMul(fxSin(angle), b.lengthFx);
  return fxSegmentHitsCircle(b.x, b.y, endX, endY, x, y, radius);
}

/** Registry slice the wall push reads to predict fuse blasts and slowed bullets. */
type WallPushTables = Pick<ContentRegistry, 'ordnance' | 'trophyBoons'>;

/**
 * True when one wall that still stands at this tick's collisions crosses the segment from every possible start: a
 * warning on its last tick has materialized by then, and a live wall on its last tick has expired (`stepHazards` runs
 * in between). The start may lie up to `startPad` away on each axis. The points a box hides from (`x1`, `y1`) form a
 * convex set, so a single wall that hides the four corners of that square hides all of it.
 */
function survivingWallBlocks(world: WorldState, x0: number, y0: number, x1: number, y1: number, startPad = 0): boolean {
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== 'solid_wall' || h.telegraphTicks > 1) continue;
    if (h.telegraphTicks === 0 && h.remainingTicks <= 1) continue;
    const hides = (sx: number, sy: number): boolean =>
      segmentHitsBox(sx, sy, x1, y1, h.x - h.halfWFx, h.y - h.halfHFx, h.x + h.halfWFx, h.y + h.halfHFx);
    if (!hides(x0 - startPad, y0 - startPad)) continue;
    if (startPad === 0) return true;
    if (hides(x0 + startPad, y0 - startPad) && hides(x0 - startPad, y0 + startPad) && hides(x0 + startPad, y0 + startPad)) return true;
  }
  return false;
}

/** True while something on the field can slow bullets: a live slow field, a held Stasis bubble or a Kiln-Heart Trophy. */
function bulletSlowPossible(world: WorldState, registry?: WallPushTables): boolean {
  for (const f of world.slowFields) if (f.active) return true;
  for (const p of world.players) if (p.active && p.stasisActive) return true;
  return registry !== undefined && trophyThermalSlowActive(world, registry);
}

/**
 * True when standing at (`x`, `y`) is hit at this tick's collisions: Step 5 advances projectiles and warnings before
 * Step 7 checks the pushed pilot's stationary hit circle. Cover counts from where a round ends its step, exactly as
 * `bulletCoveredByWall` reads it. A round that may be slowed can end anywhere along that step, so it only counts as
 * covered when both ends are. A bound beam fires from wherever its emitter ends the step, so its cover has to hold for
 * every muzzle position the emitter can reach.
 */
export function wallExitThreatened(world: WorldState, x: number, y: number, hitR: number, registry?: WallPushTables): boolean {
  const slowPossible = bulletSlowPossible(world, registry);
  const liveBullets = world.pools.enemyBullets;
  for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
    const b = at(liveBullets, bi);
    if (!b.active || b.telegraphTicks > 1) continue;
    const radius = hitR + b.radiusFx;
    if (b.isBeam && b.lengthFx > 0) {
      const padded = radius + beamMotionPad(world, b);
      if (!beamHitsExit(b, b.angleAng, x, y, padded)) {
        if (b.telegraphTicks !== 0 || b.beamAngVelAng === 0) continue;
        if (!beamHitsExit(b, (b.angleAng + b.beamAngVelAng) & ANGLE_MASK, x, y, padded)) continue;
      }
      if (!survivingWallBlocks(world, b.x, b.y, x, y, beamMuzzlePad(world, b))) return true;
    } else {
      // Include the incoming step so a needle cannot fly onto an apparently clear exit before collision.
      const wind = b.ordnanceKind === 'none' ? 0 : world.stageWindForceFx;
      let nx = b.x + b.vx + wind;
      let ny = b.y + b.vy;
      let carryPad = 0;
      const held = b.heldByEnemyUid >= 0;
      if (held) {
        // The fuse still ages, but boss motion snaps the mine back to its claw before collision.
        const holder = findEnemyByUid(world, b.heldByEnemyUid);
        if (holder === null || enemyIntangible(holder)) continue;
        nx = holder.x;
        ny = holder.y;
        // Step 3 precedes the next rig pose. Allow for the boss's last step in any direction.
        carryPad = fxHypot(world.boss.vx, world.boss.vy);
      }
      if (b.ordnanceKind !== 'none' && b.telegraphTicks === 0 && b.ageTicks + 1 >= b.maxAgeTicks) {
        const blast = registry?.ordnance[b.ordnanceKind]?.blastRadiusFx ?? 0;
        // Fuse blasts ignore cover, even though a loose round crossing the wall retires before detonation. A slowed
        // round may stop short of both its full step and the wall (the wind is never slowed).
        const reach = hitR + blast + carryPad;
        if (blast > 0) {
          if (slowPossible && !held) {
            if (fxSegmentHitsCircle(b.x + wind, b.y, nx, ny, x, y, reach)) return true;
          } else if (fxWithinRadius(nx, ny, x, y, reach) && (held || !survivingWallBlocks(world, b.x, b.y, nx, ny))) {
            return true;
          }
        }
      }
      if (!fxSegmentHitsCircle(b.x, b.y, nx, ny, x, y, radius + carryPad)) continue;
      const crossesWall = !held && survivingWallBlocks(world, b.x, b.y, nx, ny);
      const covered = crossesWall || survivingWallBlocks(world, nx, ny, x, y);
      if (!covered) return true;
      if (slowPossible && !held && !survivingWallBlocks(world, b.x, b.y, x, y)) return true;
    }
  }
  for (const h of world.pools.hazards) {
    if (!h.active || h.telegraphTicks > 1) continue;
    // A mortar hits only on impact. The hazard clock spends no lifetime on its last warning tick.
    const remaining = h.telegraphTicks === 0 ? h.remainingTicks - 1 : h.remainingTicks;
    if (remaining <= 0) continue;
    const column = (h.kind === 'slag_jet' || h.kind === 'lightning_column') && h.damageSub > 0;
    const impact = h.kind === 'mortar_zone' && remaining === h.tickInterval;
    if (h.shape === 'rect' && (column || h.kind === 'slag_pool')) {
      if (circleHitsBox(x, y, h.x, h.y, h.halfWFx, h.halfHFx, hitR)) return true;
    } else if (impact || h.kind === 'thermal_aura' || h.kind === 'slag_pool') {
      if (fxWithinRadius(x, y, h.x, h.y, hitR + h.radiusFx)) return true;
    }
  }
  return false;
}

/** Prefer the nearest clear exit when wall-initiated; player-initiated overlaps use nearest valid exit with 0 i-frames (D-088). */
function pushPilotOutOfWall(
  world: WorldState,
  p: PlayerState,
  walls: readonly HazardSlot[],
  struck: HazardSlot,
  hitR: number,
  wallInitiated: boolean,
  planes?: Readonly<Record<WeaponId, WeaponPlaneDef>>,
  registry?: WallPushTables,
): void {
  if (!wallInitiated && p.dashTicksRemaining > 0 &&
      !circleHitsBox(p.prevX, p.prevY, struck.x, struck.y, struck.halfWFx, struck.halfHFx, hitR)) {
    // Clip along the actual approach, including diagonal dashes into rounded corners.
    // The start is clear and the endpoint overlaps, so bisect to the last clear Fx.
    const dx = p.x - p.prevX;
    const dy = p.y - p.prevY;
    const length = maxInt(absInt(dx), absInt(dy));
    let clear = 0;
    let blocked = length;
    while (blocked - clear > 1) {
      const mid = (clear + blocked) >> 1;
      const x = p.prevX + divTrunc(dx * mid, length);
      const y = p.prevY + divTrunc(dy * mid, length);
      if (circleHitsBox(x, y, struck.x, struck.y, struck.halfWFx, struck.halfHFx, hitR)) blocked = mid;
      else clear = mid;
    }
    p.x = p.prevX + divTrunc(dx * clear, length);
    p.y = p.prevY + divTrunc(dy * clear, length);
    // Step 7 sweeps from the unchanged start and consumes this final dash tick.
    p.dashTicksRemaining = 1;
    p.dashVx = 0;
    p.dashVy = 0;
    return;
  }
  const pad = hitR + WALL_PUSH_PAD_FX;
  // This pilot's own screen clamp (hull-aware per plane), both edges on both axes.
  resolvePlayerBounds(planes?.[p.weaponId]);
  const minX = PLAYER_BOUNDS.minXFx;
  const maxX = PLAYER_BOUNDS.maxXFx;
  const minY = PLAYER_BOUNDS.minYFx;
  const maxY = PLAYER_BOUNDS.maxYFx;
  const cx = clampInt(p.x, minX, maxX);
  const cy = clampInt(p.y, minY, maxY);
  const candidates: readonly (readonly [number, number])[] = [
    [struck.x - struck.halfWFx - pad, cy],
    [struck.x + struck.halfWFx + pad, cy],
    [cx, struck.y - struck.halfHFx - pad],
    [cx, struck.y + struck.halfHFx + pad],
  ];
  let bestX = -1;
  let bestY = -1;
  let bestDist = -1;
  let bestThreatened = true;
  for (const [tx, ty] of candidates) {
    if (tx < minX || tx > maxX || ty < minY || ty > maxY) continue;
    if (pilotOverlapsAnyWall(walls, tx, ty, hitR)) continue;
    if (pilotOverlapsAnyTrench(world, tx, ty, hitR)) continue;
    const dist = absInt(tx - p.x) + absInt(ty - p.y);
    const threatened = wallInitiated ? wallExitThreatened(world, tx, ty, hitR, registry) : false;
    if (bestDist < 0 || (wallInitiated && bestThreatened && !threatened) || ((!wallInitiated || bestThreatened === threatened) && dist < bestDist)) {
      bestDist = dist;
      bestX = tx;
      bestY = ty;
      bestThreatened = threatened;
    }
  }
  if (bestX < 0) return;
  if (wallInitiated && bestThreatened && p.iFrames === 0) p.iFrames = WALL_PUSH_IFRAMES_TICKS;
  p.x = bestX;
  p.y = bestY;
  p.prevX = p.x;
  p.prevY = p.y;
  p.dashTicksRemaining = 0;
  p.dashVx = 0;
  p.dashVy = 0;
}

/**
 * Slides every solid wall and keeps a >= 48 px corridor between each wall, its neighbours and both field edges
 * (`spawnSolidWall` guarantees the whole set fits), then pushes any pilot overlapping a materialized wall into
 * the nearest safe lane.
 */
function stepSolidWalls(
  world: WorldState,
  planes?: Readonly<Record<WeaponId, WeaponPlaneDef>>,
  registry?: WallPushTables,
): void {
  const walls = materializedWalls(world.pools.hazards);
  const count = walls.length;
  if (count === 0) return;
  for (let i = 0; i < count; i++) {
    const h = walls[i] as HazardSlot;
    h.x = clampInt(h.x + h.vx, h.halfWFx, PLAYFIELD_W_FX - h.halfWFx);
  }
  const corridor = SOLID_WALL_CORRIDOR_FX;
  for (let i = 0; i < count; i++) {
    const h = walls[i] as HazardSlot;
    let minX = h.halfWFx + corridor;
    if (i > 0) {
      const prev = walls[i - 1] as HazardSlot;
      minX = maxInt(minX, prev.x + prev.halfWFx + corridor + h.halfWFx);
    }
    if (h.x < minX) {
      h.x = minX;
      if (h.vx < 0) h.vx = -h.vx;
    }
  }
  for (let i = count - 1; i >= 0; i--) {
    const h = walls[i] as HazardSlot;
    let maxX = PLAYFIELD_W_FX - h.halfWFx - corridor;
    if (i < count - 1) {
      const next = walls[i + 1] as HazardSlot;
      maxX = minInt(maxX, next.x - next.halfWFx - corridor - h.halfWFx);
    }
    if (h.x > maxX) {
      h.x = maxX;
      if (h.vx > 0) h.vx = -h.vx;
    }
  }
  // Non-lethal push: a pilot overlapping a materialized wall is moved into the nearest free lane.
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    const hitR = pilotHitboxRadiusFx(p);
    for (let i = 0; i < count; i++) {
      const h = walls[i] as HazardSlot;
      // Step 5 materializes the wall before collisions on this very tick.
      if (h.telegraphTicks > 1) continue;
      if (!circleHitsBox(p.x, p.y, h.x, h.y, h.halfWFx, h.halfHFx, hitR)) continue;
      const justMaterialized = h.telegraphTicks === 1;
      // The wall caught the pilot only if it reached where they already stood; flying into it is their own doing.
      const wallInitiated = justMaterialized || circleHitsBox(p.prevX, p.prevY, h.x, h.y, h.halfWFx, h.halfHFx, hitR);
      pushPilotOutOfWall(world, p, walls, h, hitR, wallInitiated, planes, registry);
    }
  }
}

/**
 * Exact closed-segment vs axis-aligned box test (Liang–Barsky slabs in integer arithmetic; touching counts).
 * On each axis the admissible `t` (0..1) is the fraction interval `[lo / |d|, hi / |d|]`; two such intervals overlap
 * iff `loX · |dy| <= hiY · |dx|` and `loY · |dx| <= hiX · |dy|` (every term is non-negative).
 */
function segmentHitsBox(x0: number, y0: number, x1: number, y1: number, xmin: number, ymin: number, xmax: number, ymax: number): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const adx = absInt(dx);
  const ady = absInt(dy);
  const loX = maxInt(0, dx > 0 ? xmin - x0 : x0 - xmax);
  const hiX = minInt(adx, dx > 0 ? xmax - x0 : x0 - xmin);
  const loY = maxInt(0, dy > 0 ? ymin - y0 : y0 - ymax);
  const hiY = minInt(ady, dy > 0 ? ymax - y0 : y0 - ymin);
  if (loX > hiX || loY > hiY) return false;
  return loX * ady <= hiY * adx && loY * adx <= hiX * ady;
}

/**
 * Exact swept circle vs axis-aligned box: `distance(segment, box) <= radiusFx`. The box grown by a radius is the union
 * of the box widened in x, the box widened in y and one circle per corner, so a path that passes a corner outside the
 * radius never counts (a plain inflated box would).
 */
export function segmentHitsRoundedBox(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, halfW: number, halfH: number, radiusFx: number): boolean {
  const x0 = cx - halfW;
  const x1 = cx + halfW;
  const y0 = cy - halfH;
  const y1 = cy + halfH;
  const r = radiusFx;
  if (!segmentHitsBox(ax, ay, bx, by, x0 - r, y0 - r, x1 + r, y1 + r)) return false;
  return (
    segmentHitsBox(ax, ay, bx, by, x0 - r, y0, x1 + r, y1) ||
    segmentHitsBox(ax, ay, bx, by, x0, y0 - r, x1, y1 + r) ||
    fxSegmentHitsCircle(ax, ay, bx, by, x0, y0, r) ||
    fxSegmentHitsCircle(ax, ay, bx, by, x1, y0, r) ||
    fxSegmentHitsCircle(ax, ay, bx, by, x1, y1, r) ||
    fxSegmentHitsCircle(ax, ay, bx, by, x0, y1, r)
  );
}

/**
 * True when the segment (`x0`, `y0`) → (`x1`, `y1`) crosses a live (materialized, non-telegraphing) solid wall.
 * Enemy cover: searchlight acquisition, enemy bullets and beams all resolve through this one helper. Callers that
 * run before `stepHazards` but resolve at this tick's collisions pass `maxTelegraphTicks = 1` to include a wall
 * that materializes in between.
 */
export function segmentHitsSolidWall(world: WorldState, x0: number, y0: number, x1: number, y1: number, maxTelegraphTicks = 0): boolean {
  const hazards = world.pools.hazards;
  for (let i = 0; i < hazards.length; i++) {
    const h = at(hazards, i);
    if (!h.active || h.kind !== 'solid_wall' || h.telegraphTicks > maxTelegraphTicks) continue;
    if (segmentHitsBox(x0, y0, x1, y1, h.x - h.halfWFx, h.y - h.halfHFx, h.x + h.halfWFx, h.y + h.halfHFx)) return true;
  }
  return false;
}

/** True when the segment (`ax`, `ay`) → (`bx`, `by`) of radius `radiusFx` crosses a materialized solid wall. */
export function solidWallBlocksSegment(world: WorldState, ax: number, ay: number, bx: number, by: number, radiusFx: number): boolean {
  const hazards = world.pools.hazards;
  for (let i = 0; i < hazards.length; i++) {
    const h = at(hazards, i);
    if (!h.active || h.kind !== 'solid_wall' || h.telegraphTicks > 0) continue;
    if (segmentHitsRoundedBox(ax, ay, bx, by, h.x, h.y, h.halfWFx, h.halfHFx, radiusFx)) return true;
  }
  return false;
}

/** True while at least one materialized solid wall stands (the cheap gate in front of the per-shot wall tests). */
export function hasLiveSolidWall(world: WorldState): boolean {
  const hazards = world.pools.hazards;
  for (let i = 0; i < hazards.length; i++) {
    const h = at(hazards, i);
    if (h.active && h.kind === 'solid_wall' && h.telegraphTicks <= 0) return true;
  }
  return false;
}

/** Exact first-contact fraction of a swept step: `(num - sqrt(rad)) / den`, with `den > 0`. */
interface SweepContact {
  readonly num: bigint;
  readonly rad: bigint;
  readonly den: bigint;
}
const CONTACT_AT_START: SweepContact = { num: 0n, rad: 0n, den: 1n };

/** First contact of the segment A -> B with the circle (C, r), or null when it never touches. */
function circleContact(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, rFx: number): SweepContact | null {
  if (!fxSegmentHitsCircle(ax, ay, bx, by, cx, cy, rFx)) return null;
  const dx = BigInt(bx - ax);
  const dy = BigInt(by - ay);
  const fx = BigInt(cx - ax);
  const fy = BigInt(cy - ay);
  const outside = fx * fx + fy * fy - BigInt(rFx) * BigInt(rFx);
  if (outside <= 0n) return CONTACT_AT_START;
  // Entry root of |A + t·d - C| = r. It exists and lies in (0, 1], because the segment touches and A is outside.
  const den = dx * dx + dy * dy;
  const num = fx * dx + fy * dy;
  return { num, rad: num * num - den * outside, den };
}

/** First contact of the segment with an axis-aligned box (the later of the two slab entries), or null. */
function boxContact(x0: number, y0: number, x1: number, y1: number, xmin: number, ymin: number, xmax: number, ymax: number): SweepContact | null {
  if (!segmentHitsBox(x0, y0, x1, y1, xmin, ymin, xmax, ymax)) return null;
  const adx = absInt(x1 - x0);
  const ady = absInt(y1 - y0);
  const loX = maxInt(0, x1 > x0 ? xmin - x0 : x0 - xmax);
  const loY = maxInt(0, y1 > y0 ? ymin - y0 : y0 - ymax);
  if (loX === 0 && loY === 0) return CONTACT_AT_START;
  // An axis the path does not move along starts inside its slab (`lo` 0), so it never owns the entry.
  const xLast = ady === 0 || loX * ady > loY * adx;
  return { num: BigInt(xLast ? loX : loY), rad: 0n, den: BigInt(xLast ? adx : ady) };
}

/** Exact `a < b`: `k < sqrt(p) - sqrt(q)` over the common denominator, squared without ever taking a root. */
function contactBefore(a: SweepContact, b: SweepContact): boolean {
  const k = a.num * b.den - b.num * a.den;
  const p = a.rad * b.den * b.den;
  const q = b.rad * a.den * a.den;
  if (k >= 0n) {
    const m = p - q - k * k;
    return m > 0n && m * m > 4n * k * k * q;
  }
  const m = q - p - k * k;
  return m < 0n || 4n * k * k * p > m * m;
}

/**
 * True when a solid wall stops `shot` on this tick's step before it touches the round of radius `targetRadiusFx` at
 * (`xFx`, `yFx`). Shots are retired on the wall only in the later enemy pass, so ordnance cuts have to ask first. Both
 * first contacts are taken along the shot's own path: only a round touched strictly before the wall is reachable. A
 * Rail Cannon slug (`coreArmorBypass`) flies through walls (D-083).
 */
export function shotStoppedShortByWall(world: WorldState, shot: Readonly<PlayerShotSlot>, xFx: number, yFx: number, targetRadiusFx: number): boolean {
  if (shot.coreArmorBypass) return false;
  const { prevX: ax, prevY: ay, x: bx, y: by, radiusFx: r } = shot;
  const target = circleContact(ax, ay, bx, by, xFx, yFx, r + targetRadiusFx);
  const stops = (wall: SweepContact | null): boolean => wall !== null && (target === null || !contactBefore(target, wall));
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== 'solid_wall' || h.telegraphTicks > 0) continue;
    if (!segmentHitsRoundedBox(ax, ay, bx, by, h.x, h.y, h.halfWFx, h.halfHFx, r)) continue;
    const x0 = h.x - h.halfWFx;
    const x1 = h.x + h.halfWFx;
    const y0 = h.y - h.halfHFx;
    const y1 = h.y + h.halfHFx;
    // The same six pieces as `segmentHitsRoundedBox`: the wall is reached with the first of them.
    if (
      stops(boxContact(ax, ay, bx, by, x0 - r, y0, x1 + r, y1)) ||
      stops(boxContact(ax, ay, bx, by, x0, y0 - r, x1, y1 + r)) ||
      stops(circleContact(ax, ay, bx, by, x0, y0, r)) ||
      stops(circleContact(ax, ay, bx, by, x1, y0, r)) ||
      stops(circleContact(ax, ay, bx, by, x1, y1, r)) ||
      stops(circleContact(ax, ay, bx, by, x0, y1, r))
    ) {
      return true;
    }
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* (6) Stage hazard events, wind & vortex fields                       */
/* ------------------------------------------------------------------ */

function clearStageHazards(world: WorldState): void {
  const hazards = world.pools.hazards;
  for (let i = 0; i < hazards.length; i++) {
    const h = at(hazards, i);
    if (!h.active || !STAGE_HAZARD_KINDS.has(h.kind)) continue;
    // Boss-owned blast walls are the boss rig's: only stage doors (`ownerUid === -1`) leave with the segment.
    if (h.kind === 'solid_wall' && h.ownerUid !== -1) continue;
    freeSlot(hazards, i);
  }
}

/** Active fixed set-piece segment, or null on every other segment kind / a finished stage. */
function activeSetPiece(registry: ContentRegistry, world: WorldState): FixedSetPieceSegmentDef | null {
  const seg = resolveSectorDef(registry, world.timeline.sectorId).segments[world.timeline.segmentIndex];
  return seg !== undefined && seg.kind === 'fixed_set_piece' ? seg : null;
}

function spawnStageHazardEvent(world: WorldState, ev: StageHazardEventDef): void {
  const telegraph = maxInt(0, ev.telegraphTicks);
  const duration = maxInt(1, ev.durationTicks);
  const x = clampInt(ev.xFx, 0, PLAYFIELD_W_FX);
  switch (ev.kind) {
    case 'wind': {
      const mech = world.stageMech;
      mech.windTelegraphTicks = telegraph;
      mech.windActiveTicks = duration;
      mech.windPendingFx = clampInt(ev.forceFx, -MAX_STAGE_WIND_FORCE_FX, MAX_STAGE_WIND_FORCE_FX);
      const cue = pushEvent(world.events, 'boss_wind_cue', world.tick);
      if (cue !== null) {
        cue.xFx = divTrunc(PLAYFIELD_W_FX, 2);
        cue.yFx = divTrunc(PLAYFIELD_H_FX, 2);
        cue.value = mech.windPendingFx;
        cue.kind = mech.windPendingFx >= 0 ? 'wind_right' : 'wind_left';
      }
      return;
    }
    case 'slag_jet':
    case 'lightning_column': {
      columnHazard(world, ev.kind, x, ev.halfWFx ?? DEFAULT_COLUMN_HALF_W_FX, ev.damageSub ?? DEFAULT_COLUMN_DAMAGE_SUB, telegraph, duration, -1);
      break;
    }
    case 'vortex_field': {
      const radiusFx = maxInt(256, ev.radiusFx ?? DEFAULT_COLUMN_HALF_W_FX);
      spawnHazard(world, (h) => {
        baseHazard(h, 'vortex_field');
        h.x = clampInt(ev.xFx, 0, PLAYFIELD_W_FX);
        h.y = clampInt(ev.yFx ?? divTrunc(PLAYFIELD_H_FX, 2), 0, PLAYFIELD_H_FX);
        h.radiusFx = radiusFx;
        h.halfWFx = radiusFx;
        h.halfHFx = radiusFx;
        // Signed pull: the magnitude is capped at 70 fx/t; the sign selects pull (+) or push (-).
        h.forceFx = clampInt(absInt(ev.forceFx), 0, MAX_VORTEX_FORCE_FX);
        h.telegraphTicks = telegraph;
        // `remainingTicks` is the live lifetime; the hazard clock never spends it on the telegraph.
        h.remainingTicks = duration;
        h.maxTicks = duration;
      });
      break;
    }
    case 'solid_wall': {
      spawnSolidWall(
        world,
        {
          id: 0,
          xFx: x,
          yFx: ev.yFx ?? divTrunc(PLAYFIELD_H_FX, 2),
          halfWFx: ev.radiusFx ?? DEFAULT_COLUMN_HALF_W_FX,
          halfHFx: ev.halfWFx ?? DEFAULT_COLUMN_HALF_W_FX,
          vxFx: ev.forceFx,
          durationTicks: duration,
        },
        -1,
      );
      break;
    }
  }
  const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
  if (cue !== null) {
    cue.kind = ev.kind;
    cue.xFx = x;
    cue.yFx = divTrunc(PLAYFIELD_H_FX, 2);
    cue.value = telegraph;
  }
}

/** Rebuilds the event timers whenever the sector or segment changes; stage hazards never leak across a boundary. */
function syncSegment(world: WorldState, registry: ContentRegistry): void {
  const mech = world.stageMech;
  const t = world.timeline;
  if (mech.sectorIndex === t.sectorIndex && mech.segmentIndex === t.segmentIndex) return;
  mech.sectorIndex = t.sectorIndex;
  mech.segmentIndex = t.segmentIndex;
  mech.eventTimers = [];
  mech.windTelegraphTicks = 0;
  mech.windActiveTicks = 0;
  mech.windPendingFx = 0;
  // No lock survives a boundary: both pilots start the segment un-spotted and off the re-lock cooldown.
  mech.searchlightSpotTicks = [0, 0];
  mech.searchlightCooldownTicks = [0, 0];
  world.stageWindForceFx = 0;
  clearStageHazards(world);
  const seg = activeSetPiece(registry, world);
  if (seg === null || seg.hazardEvents === undefined) return;
  for (const ev of seg.hazardEvents) {
    // The timeline dispatches its own events on the pre-increment segment tick and has already advanced the clock
    // by the time this step runs, so an event authored for `atTick` (the pre-increment clock) fires on the
    // timeline step whose clock reads `atTick`: that is the `atTick + 2 - segmentTick`-th hazard step from here
    // (an `atTick: 0` event on this very tick, never later than its own tick).
    mech.eventTimers.push(maxInt(1, ev.atTick + 2 - t.segmentTick));
  }
}

function stepStageHazardEvents(world: WorldState, registry: ContentRegistry): void {
  const mech = world.stageMech;
  const seg = activeSetPiece(registry, world);
  if (seg !== null && seg.hazardEvents !== undefined) {
    for (let i = 0; i < seg.hazardEvents.length && i < mech.eventTimers.length; i++) {
      if (at(mech.eventTimers, i) < 0) continue; // fired once; no repeat interval
      const next = at(mech.eventTimers, i) - 1;
      if (next > 0) {
        mech.eventTimers[i] = next;
        continue;
      }
      spawnStageHazardEvent(world, seg.hazardEvents[i] as StageHazardEventDef);
      const interval = seg.hazardEvents[i]?.intervalTicks ?? 0;
      mech.eventTimers[i] = interval > 0 ? interval : -1;
    }
  }
  // Wind: telegraph first, then the capped crosswind; `stageWindForceFx` stays 0 while calm or telegraphing.
  if (mech.windTelegraphTicks > 0) {
    mech.windTelegraphTicks -= 1;
    world.stageWindForceFx = 0;
  } else if (mech.windActiveTicks > 0) {
    mech.windActiveTicks -= 1;
    world.stageWindForceFx = mech.windPendingFx;
  } else {
    world.stageWindForceFx = 0;
  }
}

/** Pulls loose medals into every live vortex and overcharges them (×2, idempotent). The pull on pilots lives in `movement.ts`. */
function stepVortexFields(world: WorldState): void {
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== 'vortex_field' || h.telegraphTicks > 0 || h.forceFx === 0) continue;
    for (const pk of world.pools.pickups) {
      if (!pk.active || pk.kind !== 'medal' || !fxWithinRadius(h.x, h.y, pk.x, pk.y, h.radiusFx)) continue;
      const dx = h.x - pk.x;
      const dy = h.y - pk.y;
      const vel = fxAimVelocity(dx, dy, minInt(h.forceFx, fxHypot(dx, dy)));
      pk.x = clampInt(pk.x + vel.vx, 0, PLAYFIELD_W_FX);
      pk.y = clampInt(pk.y + vel.vy, 0, PLAYFIELD_H_FX);
      pk.value = VORTEX_MEDAL_SCORE;
    }
  }
}

/**
 * True while any active pilot holds the Kiln-Heart Trophy (the cheap gate in front of `trophyThermalSlowBpsAt`).
 * The boon table arrives through `registry.trophyBoons`, like every other hashed content table.
 */
export function trophyThermalSlowActive(world: WorldState, registry: Pick<ContentRegistry, 'trophyBoons'>): boolean {
  const bit = registry.trophyBoons.trophy_kiln_heart.bit;
  for (const p of world.players) {
    if (p.active && hasTrophyBoon(p, bit)) return true;
  }
  return false;
}

/** True while (`xFx`, `yFx`) lies inside hazard `h` (rect: the box itself; circle: inclusive radius). */
function pointInsideHazard(h: Readonly<HazardSlot>, xFx: number, yFx: number, padFx: number): boolean {
  return h.shape === 'rect'
    ? circleHitsBox(xFx, yFx, h.x, h.y, h.halfWFx + padFx, h.halfHFx + padFx, 0)
    : fxWithinRadius(h.x, h.y, xFx, yFx, h.radiusFx + padFx);
}

/**
 * Kiln-Heart Trophy: enemy bullets inside the owner's live thermal zones (napalm, shatter pulses) slow to the
 * boon's magnitude, and so do bullets inside any live stage slag zone (`slag_pool` / `slag_jet`) the owner is
 * alive and fighting next to. The magnitude is read live from the boon table and floored at `SLOW_FIELD_MIN_SCALE_BPS`.
 */
export function trophyThermalSlowBpsAt(world: WorldState, registry: ContentRegistry, xFx: number, yFx: number): number {
  let scale = BPS_ONE;
  const def = registry.trophyBoons.trophy_kiln_heart;
  for (const p of world.players) {
    if (!p.active) continue;
    const magnitude = trophyBoonMagnitude(p, def.bit, def);
    if (magnitude <= 0 || magnitude >= scale) continue;
    for (const h of world.pools.hazards) {
      if (!h.active || h.telegraphTicks > 0) continue;
      const ownThermal = h.kind === 'napalm' || h.kind === 'shatter_pulse';
      if (ownThermal ? h.pilot !== p.pilot : p.status !== 'Alive' || !isStageSlagZone(h) || !pointInsideHazard(h, p.x, p.y, KILN_STAGE_ZONE_REACH_FX)) continue;
      if (pointInsideHazard(h, xFx, yFx, 0)) scale = maxInt(SLOW_FIELD_MIN_SCALE_BPS, magnitude);
    }
  }
  return scale;
}

function isStageSlagZone(h: Readonly<HazardSlot>): boolean {
  return h.kind === 'slag_pool' || h.kind === 'slag_jet';
}

/* ------------------------------------------------------------------ */
/* (7) Lethal Reactor Trench                                           */
/* ------------------------------------------------------------------ */

/**
 * Two `trench_wall` hazards hug the field edges and narrow around the centre from `startHalfWFx` to
 * `endHalfWFx` over `rampTicks`. `budgetRemainingSub` carries the side (-1 left / +1 right); contact is lethal in
 * `combat.ts` once the telegraph grace has elapsed. The opening is the authored `2 · halfW`, clamped only to
 * `[TRENCH_MIN_CORRIDOR_FX, PLAYFIELD_W_FX]` (S10: 240 px → 120 px) — independent of the solid-wall corridors.
 */
function stepTrench(world: WorldState, registry: ContentRegistry): void {
  const trench = activeSetPiece(registry, world)?.trench;
  if (trench === undefined) return;
  const ramp = maxInt(1, trench.rampTicks);
  const progress = minInt(ramp, maxInt(0, world.timeline.segmentTick));
  const halfW = trench.startHalfWFx + divTrunc((trench.endHalfWFx - trench.startHalfWFx) * progress, ramp);
  const clampedHalf = clampInt(halfW, TRENCH_MIN_CORRIDOR_FX >> 1, PLAYFIELD_W_FX >> 1);
  const centerX = divTrunc(PLAYFIELD_W_FX, 2);
  const leftEdge = centerX - clampedHalf;
  const rightEdge = centerX + clampedHalf;
  const hazards = world.pools.hazards;
  let left: HazardSlot | null = null;
  let right: HazardSlot | null = null;
  for (let i = 0; i < hazards.length; i++) {
    const h = at(hazards, i);
    if (!h.active || h.kind !== 'trench_wall') continue;
    if (h.budgetRemainingSub < 0) left = h;
    else right = h;
  }
  if (left === null) {
    left = spawnHazard(world, (h) => {
      baseHazard(h, 'trench_wall');
      h.budgetRemainingSub = -1;
      h.telegraphTicks = maxInt(0, trench.telegraphTicks ?? 0);
    });
  }
  if (right === null) {
    right = spawnHazard(world, (h) => {
      baseHazard(h, 'trench_wall');
      h.budgetRemainingSub = 1;
      h.telegraphTicks = maxInt(0, trench.telegraphTicks ?? 0);
    });
  }
  if (left !== null) {
    left.shape = 'rect';
    left.pilot = -1;
    left.damageSub = TRENCH_CONTACT_DAMAGE_SUB;
    left.x = divTrunc(leftEdge, 2);
    left.y = divTrunc(PLAYFIELD_H_FX, 2);
    left.halfWFx = divTrunc(leftEdge, 2);
    left.halfHFx = PLAYFIELD_H_FX;
    left.radiusFx = left.halfWFx;
    left.remainingTicks = 2;
    left.maxTicks = maxInt(left.maxTicks, 2);
  }
  if (right !== null) {
    right.shape = 'rect';
    right.pilot = -1;
    right.damageSub = TRENCH_CONTACT_DAMAGE_SUB;
    right.x = rightEdge + divTrunc(PLAYFIELD_W_FX - rightEdge, 2);
    right.y = divTrunc(PLAYFIELD_H_FX, 2);
    right.halfWFx = divTrunc(PLAYFIELD_W_FX - rightEdge, 2);
    right.halfHFx = PLAYFIELD_H_FX;
    right.radiusFx = right.halfWFx;
    right.remainingTicks = 2;
    right.maxTicks = maxInt(right.maxTicks, 2);
  }
}

/* ------------------------------------------------------------------ */
/* (5)(7) Death payloads: split ordnance, surges, arcs, doors          */
/* ------------------------------------------------------------------ */

/** Split-on-Death: braking bomblets fan out of the unit's wreck and arm over a short telegraph. */
export function spawnSplitOnDeath(world: WorldState, registry: ContentRegistry, e: Readonly<EnemySlot>): void {
  if (e.enemyId === null) return;
  const split = registry.enemies[e.enemyId].splitOnDeath;
  if (split === undefined) return;
  const mineHpSub = registry.ordnance.mine?.hpSub ?? 1_000;
  const count = clampInt(split.count, 1, 16);
  const step = divTrunc(split.spreadAng, count);
  for (let i = 0; i < count; i++) {
    const index = allocEnemyBullet(world);
    if (index === -1) return;
    const b = at(world.pools.enemyBullets, index);
    const ang = (step * i) & ANGLE_MASK;
    b.x = e.x;
    b.y = e.y;
    b.spawnXFx = e.x;
    b.spawnYFx = e.y;
    b.vx = fxMul(fxCos(ang), split.speedFx);
    b.vy = fxMul(fxSin(ang), split.speedFx);
    b.angleAng = ang;
    b.radiusFx = split.radiusFx;
    b.lengthFx = 0;
    b.damageSub = split.damageSub;
    b.shape = 'orb';
    b.grazeEligible = true;
    b.ordnanceKind = 'mine';
    b.hpSub = mineHpSub;
    b.maxHpSub = mineHpSub;
    b.sourceEnemyUid = e.uid;
    b.secondarySourceEnemyUid = -1;
    b.isBoss = false;
    b.isBeam = false;
    b.logicalBeamId = -1;
    b.telegraphTicks = SPLIT_ARMING_TICKS;
    b.bindToSource = false;
    b.beamAngVelAng = 0;
    b.brakeAfterTicks = split.brakeAfterTicks;
    // `ageTicks` only starts once the arming telegraph is over.
    b.maxAgeTicks = split.maxAgeTicks;
    b.chainRadiusFx = split.chainRadiusFx;
  }
}

/** Slag surge: a player-triggered jet wipes the ground units inside its column, chaining ×2 per wipe up to ×8. */
function stepSlagSurges(world: WorldState): void {
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== 'slag_jet' || h.pilot < 0 || h.telegraphTicks > 0) continue;
    const pilotIndex = h.pilot;
    if (pilotIndex < 0) continue;
    const pilot = at(world.players, pilotIndex);
    if (!pilot.active) continue;
    let perTick = clampInt(h.budgetRemainingSub, SLAG_SURGE_BASE_DAMAGE_SUB, SLAG_SURGE_MAX_DAMAGE_SUB);
    for (const e of world.pools.enemies) {
      if (!liveNonBoss(e) || enemyIntangible(e) || e.layer !== 'ground' || !e.shutterOpen) continue;
      if (e.x + e.radiusFx < h.x - h.halfWFx || e.x - e.radiusFx > h.x + h.halfWFx) continue;
      // The column spans the whole field: units above or below it have not arrived (or already left).
      if (e.y + e.radiusFx < 0 || e.y - e.radiusFx > PLAYFIELD_H_FX) continue;
      e.hpSub -= e.armorBps > 0 ? scaleBps(perTick, BPS_ONE - e.armorBps) : perTick;
      e.lastHitSource = 'burn';
      e.lastHitPilot = pilot.pilot;
      if (e.hpSub <= 0) {
        pilot.stats.kills += 1;
        perTick = minInt(SLAG_SURGE_MAX_DAMAGE_SUB, perTick * 2);
      }
    }
    h.budgetRemainingSub = perTick;
  }
}

/**
 * `onDeathTrigger` of a destructible prop, fired where it died: `slag_surge` (a player-owned jet wiping ground
 * units), `arc_discharge` (chain lightning through up to 4 nearby units) or `shatter_door` (every stage blast
 * door breaks open and drops its hidden Medal Cache).
 */
export function triggerStageOnDeath(world: WorldState, kind: OnDeathTriggerKind, x: number, y: number, pilot: 0 | 1): void {
  switch (kind) {
    case 'slag_surge': {
      const h = columnHazard(world, 'slag_jet', x, DEFAULT_COLUMN_HALF_W_FX, 0, SLAG_SURGE_TELEGRAPH_TICKS, SLAG_SURGE_DURATION_TICKS, pilot);
      if (h !== null) h.budgetRemainingSub = SLAG_SURGE_BASE_DAMAGE_SUB;
      break;
    }
    case 'arc_discharge': {
      const shooter = world.players[pilot] as PlayerState;
      // Nearest targets first (distance, then the lower uid): each strike chains on from the last one.
      const seen: number[] = [];
      let fromX = x;
      let fromY = y;
      for (let hop = 0; hop < ARC_DISCHARGE_MAX_TARGETS; hop++) {
        let best: EnemySlot | null = null;
        let bestDistSq = 0;
        for (const e of world.pools.enemies) {
          if (!liveNonBoss(e) || enemyIntangible(e) || !e.shutterOpen || !isOnScreen(e.x, e.y) || seen.includes(e.uid) || !fxWithinRadius(fromX, fromY, e.x, e.y, ARC_DISCHARGE_RANGE_FX)) continue;
          const dx = e.x - fromX;
          const dy = e.y - fromY;
          const distSq = dx * dx + dy * dy;
          if (best === null || distSq < bestDistSq || (distSq === bestDistSq && e.uid < best.uid)) {
            best = e;
            bestDistSq = distSq;
          }
        }
        if (best === null) break;
        const struck = best;
        seen.push(struck.uid);
        struck.lastHitSource = 'arc';
        struck.lastHitPilot = pilot;
        struck.hpSub -= struck.armorBps > 0 ? scaleBps(ARC_DISCHARGE_DAMAGE_SUB, BPS_ONE - struck.armorBps) : ARC_DISCHARGE_DAMAGE_SUB;
        if (struck.hpSub <= 0) shooter.stats.kills += 1;
        columnHazard(world, 'lightning_column', struck.x, ARC_COLUMN_HALF_W_FX, 0, ARC_COLUMN_TELEGRAPH_TICKS, ARC_COLUMN_DURATION_TICKS, pilot);
        const arc = pushEvent(world.events, 'evolution_proc', world.tick, pilot);
        if (arc !== null) {
          arc.kind = 'arc_chain';
          arc.fromXFx = fromX;
          arc.fromYFx = fromY;
          arc.xFx = struck.x;
          arc.yFx = struck.y;
        }
        fromX = struck.x;
        fromY = struck.y;
      }
      break;
    }
    case 'shatter_door': {
      const hazards = world.pools.hazards;
      for (let i = 0; i < hazards.length; i++) {
        const h = at(hazards, i);
        if (!h.active || h.kind !== 'solid_wall' || h.ownerUid !== -1) continue;
        const doorX = h.x;
        const doorY = h.y;
        freeSlot(hazards, i);
        spawnPickupCluster(world, 'medal', SHATTER_DOOR_MEDALS, doorX, doorY, 0, pilot);
        const cue = pushEvent(world.events, 'boss_attack_cue', world.tick, pilot);
        if (cue !== null) {
          cue.kind = 'shatter_door';
          cue.xFx = doorX;
          cue.yFx = doorY;
        }
      }
      break;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Steps (`stepWorld`)                                                 */
/* ------------------------------------------------------------------ */

/** Step 3b: stage hazards, walls, relays, breach cycles, fences, stances and searchlights (after the timeline). */
export function stepStageMechanics(world: WorldState, registry: ContentRegistry): void {
  syncSegment(world, registry);
  if (world.timeline.sectorClearGraceTicks > 0) {
    // Victory grace: nothing new is scheduled, the wind dies and hazards expire on their own clocks.
    world.stageWindForceFx = 0;
    return;
  }
  stepStageHazardEvents(world, registry);
  stepTrench(world, registry);
  stepSolidWalls(world, registry.weaponPlanes, registry);
  // Breach / submerge state first: relays, fences, stances and searchlights all read it the same tick.
  stepBreachCycles(world, registry);
  stepShieldRelays(world, registry);
  stepLinkFences(world, registry);
  stepStances(world, registry);
  stepSearchlights(world, registry);
  stepSlagSurges(world);
}

/** Step 10a: vortex fields pull and overcharge loose medals (before pickups collect). */
export function stepStagePickupFields(world: WorldState): void {
  stepVortexFields(world);
}
