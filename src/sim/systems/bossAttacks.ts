/**
 * Boss offence: core / part attack emission with capsule beams and encounter-relative spirals, bound-beam sync,
 * thermal flak, duel AI, grab ordnance, phase adds / summons and part-break revenge.
 */
import type {
  BossDef,
  BossPartDef,
  BossPhaseDef,
  BossTelegraphTightenDef,
  ContentRegistry,
  DuelAiDef,
  EnemyAttackDef,
  EnemyAttackPattern,
  EnemyDef,
  PointBlankHazardDef,
  SpawnEventDef,
} from '@content/types';
import {
  BOSS_HULL_SOURCE_UID,
  BOSS_PATH_MAX_STEP_FX,
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  FX_SCALE,
  MIN_TELEGRAPH_TICKS_T5,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
} from '@sim/constants';
import {
  clampInt,
  divTrunc,
  fxAimVelocityInto,
  fxAtan2,
  fxCos,
  fxHypot,
  fxMul,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import {
  allocEnemy,
  allocEnemyBullet,
  allocHazard,
  enemyIntangible,
  freeSlot,
  nextLiveBullet,
  type EnemyBulletSlot,
  type EnemySlot,
  type HazardSlot,
} from '@sim/state/pools';
import { BOSS_DUEL_STATE, type BossRuntimeState, type PlayerState, type WorldState } from '@sim/state/world';
import {
  STRAFE_Y_FX,
  attackBaseTelegraphTicks,
  computeBeamMaxAgeTicks,
  populateBeamFields,
  resolveAttackTelegraphTicks,
} from './enemies';
import { jamTimerAdvances } from './overhaulCore';
import { findLiveEnemyByUid, nearestAlivePilot } from './simQueries';
import { ENTRY_STEP, pathEntryStep, spawnLeadInTicks } from './spawnLeadIn';
import { initEnemyShutter, initPathVelocity } from './timeline';
import { threatRankDef } from './threat';
import {
  ANGLE_DOWN,
  ANGLE_PERIOD,
  BOSS_AIM_SCRATCH,
  activeBossMotion,
  activeBossPhase,
  emitBossAttackCue,
  findAliveBossPartSlot,
  findPart,
  isBossCoreUid,
  partForm,
} from './bossRig';

type ExtendedEnemyAttackPattern = EnemyAttackPattern | 'beam' | 'rail_line';
/** Spiral rotation speed for boss spiral patterns (Angle1024 per encounter tick). */
const SPIRAL_ANG_PER_TICK = 7;
const HAZARD_ORB_RADIUS_FX = 640;
const MORTAR_BURST_ORB_COUNT = 8;
const THERMAL_AURA_TICK_INTERVAL = 15;
/** The aura is re-armed every burning tick, so 2 ticks is one tick of slack past a missed refresh. */
const THERMAL_AURA_REFRESH_TICKS = 2;
/** Default lifetime for stationary boss ordnance (e.g. cryo-mines with speedFx === 0). */
const STATIC_BOSS_BULLET_MAX_AGE_TICKS = 600;
/** Sentinel for a fully spawned phase spawn event in `boss.attackTimers`. */
const SPAWN_EVENT_DONE = -1;
/** S3 molten slag trough X positions (34 px left / 236 px right). */
const SLAG_TROUGH_LEFT_X_FX = 34 * FX_SCALE;
const SLAG_TROUGH_RIGHT_X_FX = 236 * FX_SCALE;
const SLAG_DEFAULT_Y_FX = 240 * FX_SCALE;
/** Core V2 duel AI: a 120° crescent sweep in Angle1024 units. */
const DUEL_CRESCENT_SWEEP_ANG = 341;
/** Core V2 duel AI: hold after the crescent / mirror volley before the next strafe. */
const DUEL_CRESCENT_HOLD_TICKS = 36;
/** D-084 T3 break-revenge point-blank backstop: no volley while an alive pilot sits closer than 48 px to the break. */
const BOSS_BREAK_REVENGE_MIN_DIST_FX = 12_288;
/** D-084 T5 chaining part-break: the secondary burst detonates this many ticks after the break (telegraph ring). */
const BREAK_CHAIN_BURST_DELAY_TICKS = 30;
/** D-084 T5 chaining part-break: detonation ring radius (24 px) and its fragment linger after the burst. */
const BREAK_CHAIN_BURST_RADIUS_FX = 6_144;
const BREAK_CHAIN_BURST_LINGER_TICKS = 12;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

/* ------------------------------------------------------------------ */
/* Origin-Readability Law: post-motion bound beam sync                 */
/* ------------------------------------------------------------------ */

function isOnScreenFx(x: number, y: number): boolean {
  return x >= 0 && x <= PLAYFIELD_W_FX && y >= 0 && y <= PLAYFIELD_H_FX;
}

function cancelBeamSlot(world: WorldState, bullets: EnemyBulletSlot[], index: number, b: EnemyBulletSlot): void {
  const ev = pushEvent(world.events, 'beam_cancelled', world.tick);
  if (ev !== null) {
    ev.xFx = b.x;
    ev.yFx = b.y;
    ev.value = b.uid;
  }
  freeSlot(bullets, index);
}

/**
 * Runs in Step 5 strictly AFTER `stepBossAI` (`stepBossMotion` + `syncBossParts` + `updatePhase`)
 * and BEFORE collisions: snaps every bound beam to its live on-screen emitter, dynamically updates
 * dual-source tethers (`secondarySourceEnemyUid >= 0`), records per-tick source displacement in
 * `(b.vx, b.vy)` without integrating `b.x += b.vx`, advances sweeping beams (`beamAngVelAng`),
 * and cancels orphaned or off-screen beams. Shutters cover guns, not boss tether anchors.
 */
export function syncBoundBossBeams(world: WorldState): void {
  const bullets = world.pools.enemyBullets;
  const boss = world.boss;
  for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
    const b = at(bullets, i);
    if (!b.active || !b.isBeam) continue;

    const bossTether = b.isBoss && b.secondarySourceEnemyUid >= 0;
    let srcX = 0;
    let srcY = 0;
    let validPrimary = false;
    if (b.sourceEnemyUid === BOSS_HULL_SOURCE_UID) {
      if (boss.active && !boss.defeated && !boss.timedOut && isOnScreenFx(boss.x, boss.y) && !allCoresIntangible(world)) {
        srcX = boss.x;
        srcY = boss.y;
        validPrimary = true;
      }
    } else if (b.sourceEnemyUid >= 0) {
      const src = findLiveEnemyByUid(world, b.sourceEnemyUid);
      if (
        src !== null &&
        isOnScreenFx(src.x, src.y) &&
        (bossTether || isBossCoreUid(boss, src.uid) || src.shutterOpen) &&
        !enemyIntangible(src)
      ) {
        srcX = src.x;
        srcY = src.y;
        validPrimary = true;
      }
    }

    if (!validPrimary) {
      cancelBeamSlot(world, bullets, i, b);
      continue;
    }

    if (b.secondarySourceEnemyUid >= 0) {
      const srcB = findLiveEnemyByUid(world, b.secondarySourceEnemyUid);
      if (
        srcB === null ||
        !isOnScreenFx(srcB.x, srcB.y) ||
        (!bossTether && !isBossCoreUid(boss, srcB.uid) && !srcB.shutterOpen) ||
        enemyIntangible(srcB)
      ) {
        cancelBeamSlot(world, bullets, i, b);
        continue;
      }
      const dx = srcB.x - srcX;
      const dy = srcB.y - srcY;
      b.angleAng = fxAtan2(dy, dx) & (ANGLE_PERIOD - 1);
      b.lengthFx = fxHypot(dx, dy);
    }

    if (b.bindToSource) {
      const oldX = b.x;
      const oldY = b.y;
      const targetX = srcX + b.bindOffsetXFx;
      const targetY = srcY + b.bindOffsetYFx;
      // The drawn muzzle must be on-screen too: a wing emitter past the field edge never keeps firing.
      if (!isOnScreenFx(targetX, targetY)) {
        cancelBeamSlot(world, bullets, i, b);
        continue;
      }
      b.x = targetX;
      b.y = targetY;
      b.vx = targetX - oldX;
      b.vy = targetY - oldY;
    }
    if (b.secondarySourceEnemyUid < 0 && b.telegraphTicks === 0 && b.beamAngVelAng !== 0 && b.ageTicks > 0) {
      b.angleAng = (b.angleAng + b.beamAngVelAng) & (ANGLE_PERIOD - 1);
    }
  }
}

/** True while any fixed-angle (`beamAngVelAng === 0`) boss or boss-part beam is telegraphing or active. */
export function bossHasFixedAngleBeam(world: WorldState): boolean {
  const liveBullets = world.pools.enemyBullets;
  for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
    const b = at(liveBullets, bi);
    if (!b.active || !b.isBeam || !b.isBoss) continue;
    if (b.secondarySourceEnemyUid >= 0) continue; // S4 dual-core tether tracks both orbiting cores smoothly
    if (b.beamAngVelAng === 0) return true;
  }
  return false;
}

function isChargeLungeActive(boss: BossRuntimeState, bossDef: BossDef): boolean {
  const motion = activeBossMotion(boss, bossDef);
  return motion.kind === 'charge_lunge' && boss.motionState.waypointIndex >= 1;
}

export function initSummonTimers(phase: BossPhaseDef): number[] {
  if (phase.summons === undefined || phase.summons.length === 0) return [];
  return phase.summons.map((s) => maxInt(1, s.initialDelayTicks));
}

/** Releases adds one per `spacingTicks` instead of dumping the whole flight on a single tick. */
export function stepPhaseAdds(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  phase: BossPhaseDef,
): void {
  const boss = world.boss;
  let allDone = true;
  for (let i = 0; i < phase.spawnEvents.length; i++) {
    const timerIndex = phase.coreAttacks.length + 2 * i;
    const remainingIndex = timerIndex + 1;
    const remaining = at(boss.attackTimers, timerIndex);
    if (remaining === SPAWN_EVENT_DONE) continue;
    const next = remaining - 1;
    if (next > 0) {
      boss.attackTimers[timerIndex] = next;
      allDone = false;
      continue;
    }
    const event = at(phase.spawnEvents, i);
    spawnPhaseAdds(world, registry, bossDef, event, event.count - at(boss.attackTimers, remainingIndex));
    const left = at(boss.attackTimers, remainingIndex) - 1;
    boss.attackTimers[remainingIndex] = left;
    if (left > 0) {
      boss.attackTimers[timerIndex] = maxInt(1, event.spacingTicks);
      allDone = false;
    } else {
      boss.attackTimers[timerIndex] = SPAWN_EVENT_DONE;
    }
  }
  if (allDone) boss.phaseAddsPaid = true;
}

/** Periodic boss summons (e.g. S2 Azure Dreadnought flight-deck catapults gated by `requiresPartId`). */
/**
 * v0.8 R2: slides an off-screen boss add or top-edge boss summon in from beyond the playfield edge,
 * keeping it intangible (`leadInTicks > 0`) until it reaches its authored entry point `(spawnX, spawnY)`.
 *
 * Arrival timing note (SIM_R2_AUDIT P2-3): unlike stage timeline spawns (which dispatch early by `L` ticks
 * and arrive on their authored tick), boss phase adds and top-edge summons begin their slide-in on the
 * authored trigger tick and therefore arrive up to 53 ticks later (e.g. `enemy_red_blimp` +53 t,
 * `enemy_missile_corvette` +36 t). Sliding adds count toward `maxAlive`, skip culling until landing, and
 * are freed on boss death. Deck catapult summons (`spawnFromPart: true`) bypass this and keep `leadInTicks = 0`.
 */
function applyBossAddLeadIn(world: WorldState, slot: EnemySlot, def: EnemyDef): void {
  if (def.visHalfWFx === undefined || def.visHalfHFx === undefined) return;
  pathEntryStep(slot, world.timeline.scrollSpeedFx);
  const leadIn = spawnLeadInTicks(slot.x, slot.y, ENTRY_STEP.dxFx, ENTRY_STEP.dyFx, def.visHalfWFx, def.visHalfHFx);
  if (leadIn <= 0) return;
  slot.leadInTicks = leadIn;
  slot.leadInDxFx = ENTRY_STEP.dxFx;
  slot.leadInDyFx = ENTRY_STEP.dyFx;
  slot.x -= leadIn * ENTRY_STEP.dxFx;
  slot.y -= leadIn * ENTRY_STEP.dyFx;
}

const CATAPULT_MARGIN_FX = 2_048;

/**
 * Computes symmetric deck-catapult X placement for sibling `index` of `count`, keeping
 * `min(7_168, max(4_096, hullRFx * 2 + 1_024))` Fx between adjacent siblings (capped to fit
 * the playfield width) and shifting the formation center inward near edges so siblings never collapse.
 */
export function computeCatapultSpawnX(
  partXFx: number,
  count: number,
  index: number,
  hullRFx: number,
): { readonly anchorXFx: number; readonly spawnXFx: number } {
  if (count <= 1) {
    const x = clampInt(partXFx, CATAPULT_MARGIN_FX, PLAYFIELD_W_FX - CATAPULT_MARGIN_FX);
    return { anchorXFx: x, spawnXFx: x };
  }
  const desiredStepFx = minInt(7_168, maxInt(4_096, hullRFx * 2 + 1_024));
  const maxFitStepFx = divTrunc(PLAYFIELD_W_FX - CATAPULT_MARGIN_FX * 2, count - 1);
  const spanStepFx = minInt(desiredStepFx, maxFitStepFx);
  const halfTotalSpan = divTrunc((count - 1) * spanStepFx, 2);
  const minAnchor = CATAPULT_MARGIN_FX + halfTotalSpan;
  const maxAnchor = PLAYFIELD_W_FX - CATAPULT_MARGIN_FX - halfTotalSpan;
  const anchorXFx =
    minAnchor <= maxAnchor
      ? clampInt(partXFx, minAnchor, maxAnchor)
      : divTrunc(PLAYFIELD_W_FX, 2);
  const spawnXFx = clampInt(
    anchorXFx + divTrunc((2 * index - (count - 1)) * spanStepFx, 2),
    CATAPULT_MARGIN_FX,
    PLAYFIELD_W_FX - CATAPULT_MARGIN_FX,
  );
  return { anchorXFx, spawnXFx };
}

export function stepBossSummons(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  phase: BossPhaseDef,
): void {
  const summons = phase.summons;
  if (summons === undefined || summons.length === 0) return;
  const boss = world.boss;
  if (boss.summonTimers.length !== summons.length) {
    boss.summonTimers = initSummonTimers(phase);
  }
  for (let i = 0; i < summons.length; i++) {
    const summon = at(summons, i);
    const rem = at(boss.summonTimers, i) - 1;
    boss.summonTimers[i] = rem;
    if (rem > 0) continue;
    const reqSlot = summon.requiresPartId === undefined ? null : findAliveBossPartSlot(world, summon.requiresPartId);
    // A hidden / submerged launcher (or hull) holds a due summon until the tick it surfaces.
    if (reqSlot !== null ? enemyIntangible(reqSlot) : allCoresIntangible(world)) {
      boss.summonTimers[i] = 1;
      continue;
    }
    boss.summonTimers[i] = maxInt(1, summon.intervalTicks);
    if (summon.requiresPartId !== undefined && reqSlot === null) continue;

    let alive = 0;
    for (let j = BOSS_RESERVED_SLOTS; j < world.pools.enemies.length; j++) {
      const e = at(world.pools.enemies, j);
      if (e.active && e.isBossAdd && e.enemyId === summon.enemyId) alive += 1;
    }
    const room = maxInt(0, summon.maxAlive - alive);
    const toSpawn = minInt(summon.count, room);
    if (toSpawn <= 0) continue;

    const def = registry.enemies[summon.enemyId];
    const payoutCap = minInt(bossDef.phaseAddScoreCap, summon.phaseAddScoreCap);
    for (let k = 0; k < toSpawn; k++) {
      const idx = allocEnemy(world);
      if (idx === -1) break;
      const slot = at(world.pools.enemies, idx);
      const hp = scaleBps(def.maxHpSub, summon.hpScaleBps);
      const partSlot = summon.spawnFromPart === true ? reqSlot : null;
      const hullR = def.shotHitRadiusFx ?? def.hitboxRadiusFx;
      let spawnX: number;
      let spawnY = partSlot !== null ? clampInt(partSlot.y, CATAPULT_MARGIN_FX, PLAYFIELD_H_FX - 8_192) : 0;
      if (partSlot !== null) {
        const placement = computeCatapultSpawnX(partSlot.x, toSpawn, k, hullR);
        spawnX = placement.spawnXFx;
        if (toSpawn > 1 && summon.path === 'dive') {
          // Vertical echelon stagger keeps diving siblings separated even while homing toward the same pilot.
          const diveStepYFx = maxInt(6_144, hullR * 2 + 2_048);
          spawnY = clampInt(spawnY - k * diveStepYFx, -12_288, PLAYFIELD_H_FX - 8_192);
        }
      } else {
        spawnX = clampInt(divTrunc(PLAYFIELD_W_FX * (k + 1), toSpawn + 1), CATAPULT_MARGIN_FX, PLAYFIELD_W_FX - CATAPULT_MARGIN_FX);
      }
      slot.enemyId = summon.enemyId;
      slot.layer = def.layer;
      slot.x = spawnX;
      slot.y = spawnY;
      slot.spawnX = spawnX;
      slot.spawnY = spawnY;
      slot.hpSub = hp;
      slot.maxHpSub = hp;
      slot.armorBps = def.armorBps;
      slot.radiusFx = hullR;
      slot.bodyRadiusFx = def.hitboxRadiusFx;
      slot.contactDamageSub = def.contactDamageSub;
      slot.coopOnly = false;
      const unpaid = boss.summonPayoutCount >= payoutCap;
      slot.scoreValue = unpaid ? 0 : def.bonusScore;
      slot.capacitorValue = unpaid ? 0 : def.capacitorValue;
      if (!unpaid) boss.summonPayoutCount += 1;
      slot.score = def.score;
      slot.explosionSize = def.explosionSize;
      slot.path = summon.path;
      slot.attackTimers = def.attacks.map((attack) => attack.firstShotDelayTicks);
      slot.isBossAdd = true;
      slot.guaranteedDrop = def.guaranteedDrop ?? null;
      initEnemyShutter(slot, def);
      initPathVelocity(slot, def, summon.path);
      if (partSlot !== null && toSpawn > 1 && summon.path === 'strafe_h') {
        // Assign distinct horizontal strafe altitudes and outward headings so catapult wingmates peel into
        // separate lanes instead of collapsing onto y = STRAFE_Y_FX and colliding after wall bounces.
        const strafeLaneStepYFx = maxInt(5_120, hullR * 2 + 1_536);
        slot.stateParam = clampInt(
          maxInt(STRAFE_Y_FX, spawnY) + k * strafeLaneStepYFx,
          STRAFE_Y_FX,
          PLAYFIELD_H_FX - 12_288,
        );
        slot.vx = (k & 1) === 0 ? -def.moveSpeedFx : def.moveSpeedFx;
      }
      if (partSlot === null) applyBossAddLeadIn(world, slot, def);
    }
  }
}

/** Spawns the `spawnIndex`-th add of `event` into a normal slot and sets it moving onto the field. */
export function spawnPhaseAdds(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  event: SpawnEventDef,
  spawnIndex: number,
): void {
  if (event.coopOnly === true && world.mode !== 'coop') return;
  if (event.minThreatRank !== undefined && world.rules.threatRank < event.minThreatRank) return;
  const def = registry.enemies[event.enemyId];
  const baseX = scaleBps(PLAYFIELD_W_FX, event.xFracBps);
  const stepX = scaleBps(PLAYFIELD_W_FX, event.xStepBps);
  const boss = world.boss;
  const index = allocEnemy(world);
  if (index === -1) return;
  const slot = at(world.pools.enemies, index);
  const hp = scaleBps(def.maxHpSub, event.hpScaleBps);
  slot.enemyId = event.enemyId;
  slot.layer = def.layer;
  slot.x = clampInt(baseX + stepX * spawnIndex, 0, PLAYFIELD_W_FX);
  slot.y = 0 - event.entryOffsetFx;
  slot.spawnX = slot.x;
  slot.spawnY = slot.y;
  slot.hpSub = hp;
  slot.maxHpSub = hp;
  slot.armorBps = def.armorBps;
  slot.radiusFx = def.shotHitRadiusFx ?? def.hitboxRadiusFx;
  slot.bodyRadiusFx = def.hitboxRadiusFx;
  slot.contactDamageSub = def.contactDamageSub;
  // Co-op flank escorts and adds past the per-phase cap are worth 0 Score and 0 Capacitor.
  slot.coopOnly = event.coopOnly === true;
  const unpaid = slot.coopOnly || boss.spawnCursor >= bossDef.phaseAddScoreCap;
  slot.scoreValue = unpaid ? 0 : def.bonusScore;
  slot.capacitorValue = unpaid ? 0 : def.capacitorValue;
  slot.score = def.score;
  slot.explosionSize = def.explosionSize;
  slot.path = event.path;
  // Co-op flank escorts never fire: boss bullet counts stay identical to solo across the fight.
  slot.attackTimers = slot.coopOnly ? [] : def.attacks.map((attack) => attack.firstShotDelayTicks);
  slot.isBossAdd = true;
  slot.guaranteedDrop = event.guaranteedDrop ?? def.guaranteedDrop ?? null;
  initEnemyShutter(slot, def);
  initPathVelocity(slot, def, event.path);
  applyBossAddLeadIn(world, slot, def);
  if (!slot.coopOnly) boss.spawnCursor += 1;
}

/* ------------------------------------------------------------------ */
/* Bullet & zone emission (self-contained; identical in solo and coop) */
/* ------------------------------------------------------------------ */

/** Spawns a telegraphed boss zone hazard (`mortar_zone`, `slag_pool`, `cryo_zone`). */
function emitBossZoneAttack(
  world: WorldState,
  bossDef: BossDef,
  x: number,
  y: number,
  attack: EnemyAttackDef,
  sourceUid: number,
): void {
  const zoneKind = attack.zoneKind;
  if (zoneKind === undefined) return;
  const target = nearestAlivePilot(world, x, y);
  const telegraphTicks = resolveZoneTelegraphTicks(world, attack);
  const count = maxInt(1, attack.bulletCount);

  if (zoneKind === 'slag_pool') {
    // S3 Rail-Fortress molten trough lanes at x = 34 px (8,704) / 236 px (60,416).
    const durTicks = maxInt(1, attack.zoneDurationTicks ?? 120);
    const halfW = attack.zoneHalfWFx ?? 6_144; // 24 px half-width
    const halfH = attack.zoneHalfHFx ?? 28_672; // 112 px half-height
    // Single-lane shots strictly alternate troughs. The core slot's flip bit is the shared toggle, so Threat-scaled
    // cooldowns, dive pauses and several slag emitters can never repeat a side.
    const toggle = count === 1 ? (findLiveEnemyByUid(world, world.boss.coreUid) ?? findLiveEnemyByUid(world, sourceUid)) : null;
    const leftNext = toggle === null || (toggle.emitterFlipMask & 1) === 0;
    for (let i = 0; i < count; i++) {
      const idx = allocHazard(world);
      if (idx === -1) break;
      const h = at(world.pools.hazards, idx);
      const isLeft = count === 1 ? leftNext : (i & 1) === 0;
      if (toggle !== null) toggle.emitterFlipMask ^= 1;
      h.kind = 'slag_pool';
      h.shape = attack.zoneShape ?? 'rect';
      h.pilot = -1;
      h.x = isLeft ? SLAG_TROUGH_LEFT_X_FX : SLAG_TROUGH_RIGHT_X_FX;
      h.y = SLAG_DEFAULT_Y_FX;
      h.radiusFx = attack.zoneRadiusFx ?? halfW;
      h.halfWFx = halfW;
      h.halfHFx = halfH;
      h.damageSub = attack.bulletDamageSub;
      h.telegraphTicks = telegraphTicks;
      h.remainingTicks = durTicks;
      h.maxTicks = durTicks;
      h.tickInterval = 1;
      h.budgetRemainingSub = sourceUid;
    }
    emitBossAttackCue(world, x, y, 'slag_pool');
    return;
  }

  if (zoneKind === 'cryo_zone') {
    // S5 Cryo-Carrier non-lethal chill fields: keep 1 active zone per source emitter so destroying pylons drops 3 -> 1.
    for (const existing of world.pools.hazards) {
      if (existing.active && existing.kind === 'cryo_zone' && existing.budgetRemainingSub === sourceUid) {
        return;
      }
    }
    const durTicks = maxInt(1, attack.zoneDurationTicks ?? 180);
    const radiusFx = attack.zoneRadiusFx ?? 9_216; // 36 px
    const baseY = clampInt(target !== null ? target.y : 64_000, 46_080, 81_920);
    const baseX =
      sourceUid === BOSS_HULL_SOURCE_UID
        ? clampInt(target !== null ? target.x : divTrunc(PLAYFIELD_W_FX, 2), 14_336, PLAYFIELD_W_FX - 14_336)
        : clampInt(x, 12_288, PLAYFIELD_W_FX - 12_288);
    for (let i = 0; i < count; i++) {
      const idx = allocHazard(world);
      if (idx === -1) break;
      const h = at(world.pools.hazards, idx);
      const offsetX = count > 1 ? (i - divTrunc(count - 1, 2)) * 18_432 : 0;
      h.kind = 'cryo_zone';
      h.shape = attack.zoneShape ?? 'circle';
      h.pilot = -1;
      h.x = clampInt(baseX + offsetX, 10_240, PLAYFIELD_W_FX - 10_240);
      h.y = baseY;
      h.radiusFx = radiusFx;
      h.halfWFx = attack.zoneHalfWFx ?? radiusFx;
      h.halfHFx = attack.zoneHalfHFx ?? radiusFx;
      h.damageSub = 0;
      h.telegraphTicks = telegraphTicks;
      h.remainingTicks = durTicks;
      h.maxTicks = durTicks;
      h.tickInterval = 1;
      h.budgetRemainingSub = sourceUid;
    }
    emitBossAttackCue(world, x, y, 'cryo_zone');
    return;
  }

  // `mortar_zone` (S1 Colossus): 48t landing ring -> detonation blast + 8-orb radial burst.
  const radiusFx = attack.zoneRadiusFx ?? 6_144; // 24 px
  const durTicks = maxInt(1, attack.zoneDurationTicks ?? 12);
  const aimX = target !== null ? target.x : divTrunc(PLAYFIELD_W_FX, 2);
  const aimY = clampInt(
    target !== null ? target.y : 66_560,
    bossDef.hoverYFx + 16_384,
    PLAYFIELD_H_FX - 8_192,
  );
  for (let i = 0; i < count; i++) {
    const idx = allocHazard(world);
    if (idx === -1) break;
    const h = at(world.pools.hazards, idx);
    const offsetX = count > 1 ? (i - divTrunc(count - 1, 2)) * 16_384 : 0;
    h.kind = 'mortar_zone';
    h.shape = 'circle';
    h.pilot = -1;
    h.x = clampInt(aimX + offsetX, 8_192, PLAYFIELD_W_FX - 8_192);
    h.y = aimY;
    h.radiusFx = radiusFx;
    h.halfWFx = radiusFx;
    h.halfHFx = radiusFx;
    h.damageSub = attack.bulletDamageSub;
    h.telegraphTicks = telegraphTicks;
    h.remainingTicks = durTicks;
    h.maxTicks = telegraphTicks;
    h.tickInterval = durTicks;
    h.budgetRemainingSub = MORTAR_BURST_ORB_COUNT;
  }
  emitBossAttackCue(world, x, y, 'mortar_zone');
}

export function fireAttack(
  world: WorldState,
  registry: ContentRegistry,
  bossDef: BossDef,
  x: number,
  y: number,
  attack: EnemyAttackDef,
  sourceUid: number,
  /** Aim target for aimed / beam volleys; omit to pick the nearest alive pilot. */
  lockedTarget: PlayerState | null = null,
): void {
  if (attack.zoneKind !== undefined) {
    emitBossZoneAttack(world, bossDef, x, y, attack, sourceUid);
    return;
  }
  if (x < 0 || x > PLAYFIELD_W_FX || y < 0 || y > PLAYFIELD_H_FX) return;

  const pattern = attack.pattern as ExtendedEnemyAttackPattern;
  const uidBefore = world.nextUid;
  switch (pattern) {
    case 'aimed': {
      const target = lockedTarget ?? nearestAlivePilot(world, x, y);
      const ordnance = attack.ordnanceKind === undefined ? undefined : registry.ordnance[attack.ordnanceKind];
      const aimedBrake = attack.brakeAfterTicks !== undefined && attack.brakeAfterTicks > 0;
      const aimedSpeedBps =
        ordnance === undefined && !aimedBrake ? threatRankDef(registry, world.rules.threatRank).bulletSpeedBps : BPS_ONE;
      const aimedBaseFx =
        ordnance !== undefined && !aimedBrake && attack.bulletSpeedFx > 0 && ordnance.speedFx > 0
          ? ordnance.speedFx
          : attack.bulletSpeedFx;
      const speedFx = aimedSpeedBps === BPS_ONE ? aimedBaseFx : scaleBps(aimedBaseFx, aimedSpeedBps);
      if (attack.bulletCount === 1 && speedFx > 0) {
        // A single aimed shot uses the exact normalized velocity instead of the 10-bit angle table.
        const baseAngle = target !== null ? fxAtan2(target.y - y, target.x - x) : ANGLE_DOWN;
        const velocity = target !== null ? fxAimVelocityInto(target.x - x, target.y - y, speedFx, BOSS_AIM_SCRATCH) : undefined;
        emitBullet(world, registry, x, y, baseAngle, attack, sourceUid, velocity);
        break;
      }
      emitFan(world, registry, x, y, attack, sourceUid, target !== null ? fxAtan2(target.y - y, target.x - x) : ANGLE_DOWN);
      break;
    }
    case 'curtain':
      emitFan(world, registry, x, y, attack, sourceUid, ANGLE_DOWN);
      break;
    case 'radial': {
      const step = attack.bulletCount > 0 ? divTrunc(attack.spreadAng, attack.bulletCount) : 0;
      for (let i = 0; i < attack.bulletCount; i++) {
        emitBullet(world, registry, x, y, step * i, attack, sourceUid);
      }
      break;
    }
    case 'spiral': {
      // Encounter-relative `elapsedTicks` guarantees exact Boss Practice parity.
      const angPerTick = attack.spiralAngPerTick ?? SPIRAL_ANG_PER_TICK;
      const dir = attack.spiralDir ?? 1;
      const baseAngle = (world.boss.elapsedTicks * angPerTick * dir) & (ANGLE_PERIOD - 1);
      for (let i = 0; i < attack.bulletCount; i++) {
        emitBullet(world, registry, x, y, baseAngle + attack.spreadAng * i, attack, sourceUid);
      }
      break;
    }
    case 'beam': {
      const target = lockedTarget ?? nearestAlivePilot(world, x, y);
      const baseAngle = target !== null ? fxAtan2(target.y - y, target.x - x) : ANGLE_DOWN;
      emitFan(world, registry, x, y, attack, sourceUid, baseAngle);
      break;
    }
    case 'rail_line': {
      emitFan(world, registry, x, y, attack, sourceUid, ANGLE_DOWN);
      break;
    }
  }
  if (world.nextUid === uidBefore) return;
  const isBeamAttack = pattern === 'beam' || pattern === 'rail_line' || attack.isBeam === true;
  if (isBeamAttack) {
    let hasTelegraph = false;
    const liveBullets = world.pools.enemyBullets;
    for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
      const b = at(liveBullets, bi);
      if (b.active && b.uid >= uidBefore && b.isBeam && b.telegraphTicks > 0) {
        hasTelegraph = true;
        break;
      }
    }
    emitBossAttackCue(world, x, y, hasTelegraph ? 'beam_charge' : 'beam_fire');
  } else if (attack.ordnanceKind !== undefined && registry.ordnance[attack.ordnanceKind] !== undefined) {
    emitBossAttackCue(world, x, y, 'mine_deploy');
  }
}

function emitFan(
  world: WorldState,
  registry: ContentRegistry,
  x: number,
  y: number,
  attack: EnemyAttackDef,
  sourceUid: number,
  baseAngle: number,
): void {
  const half = divTrunc(attack.spreadAng, 2);
  const step = attack.bulletCount > 1 ? divTrunc(attack.spreadAng, attack.bulletCount - 1) : 0;
  for (let i = 0; i < attack.bulletCount; i++) {
    emitBullet(world, registry, x, y, baseAngle - half + step * i, attack, sourceUid);
  }
}

function emitBullet(
  world: WorldState,
  registry: ContentRegistry,
  x: number,
  y: number,
  angle: number,
  attack: EnemyAttackDef,
  sourceUid: number,
  /** Exact velocity; omit to derive it from the 10-bit angle. */
  velocity?: { readonly vx: number; readonly vy: number },
): void {
  const index = allocEnemyBullet(world);
  if (index === -1) return;
  const bullet = at(world.pools.enemyBullets, index);
  const ordnance = attack.ordnanceKind === undefined ? undefined : registry.ordnance[attack.ordnanceKind];
  const hasBrake = attack.brakeAfterTicks !== undefined && attack.brakeAfterTicks > 0;
  const isBeamAttack = attack.pattern === 'beam' || attack.pattern === 'rail_line' || attack.isBeam === true;
  // Threat bullet speed applies to plain standard bullets only (never ordnance, beams or braking orbs;
  // thermal-flak orbs come from `fireHazardOrbs` and stay exempt).
  const threatSpeedBps =
    ordnance === undefined && !isBeamAttack && !hasBrake ? threatRankDef(registry, world.rules.threatRank).bulletSpeedBps : BPS_ONE;
  const baseSpeedFx =
    ordnance !== undefined && !hasBrake && attack.bulletSpeedFx > 0 && ordnance.speedFx > 0
      ? ordnance.speedFx
      : attack.bulletSpeedFx;
  const speedFx = threatSpeedBps === BPS_ONE ? baseSpeedFx : scaleBps(baseSpeedFx, threatSpeedBps);
  bullet.x = x;
  bullet.y = y;
  bullet.vx = speedFx === 0 ? 0 : velocity === undefined ? fxMul(fxCos(angle), speedFx) : velocity.vx;
  bullet.vy = speedFx === 0 ? 0 : velocity === undefined ? fxMul(fxSin(angle), speedFx) : velocity.vy;
  bullet.radiusFx = attack.bulletRadiusFx;
  bullet.damageSub = attack.bulletDamageSub;
  bullet.shape = attack.bulletShape;
  bullet.grazeEligible = attack.grazeEligible;
  bullet.isBoss = true;
  bullet.sourceEnemyUid = sourceUid;
  bullet.secondarySourceEnemyUid = -1;
  bullet.angleAng = angle & (ANGLE_PERIOD - 1);
  bullet.spawnXFx = x;
  bullet.spawnYFx = y;
  bullet.returnAfterTicks = attack.returnAfterTicks ?? 0;
  bullet.chainRadiusFx = attack.chainRadiusFx ?? 0;
  bullet.friendlyFire = attack.friendlyFire === true;
  const isBeam = populateBeamFields(
    bullet,
    attack,
    resolveAttackTelegraphTicks(world, attack, attackBaseTelegraphTicks(attack)),
  );
  bullet.bindToSource = isBeam ? (attack.bindToSource ?? true) : false;
  bullet.beamAngVelAng = isBeam ? (attack.beamAngVelAng ?? 0) : 0;
  bullet.brakeAfterTicks = attack.brakeAfterTicks ?? 0;
  if (isBeam && bullet.bindToSource) {
    bullet.vx = 0;
    bullet.vy = 0;
  }
  bullet.maxAgeTicks = isBeam
    ? computeBeamMaxAgeTicks(attack, speedFx, bullet.lengthFx)
    : attack.brakeAfterTicks !== undefined && attack.brakeAfterTicks > 0
      ? maxInt(attack.brakeAfterTicks + 120, STATIC_BOSS_BULLET_MAX_AGE_TICKS)
      : speedFx > 0
        ? maxInt(1, divTrunc(attack.rangeFx, speedFx))
        : STATIC_BOSS_BULLET_MAX_AGE_TICKS;
  if (attack.ordnanceKind !== undefined && ordnance !== undefined) {
    bullet.ordnanceKind = ordnance.kind;
    bullet.hpSub = ordnance.hpSub;
    bullet.maxHpSub = ordnance.hpSub;
  }
}

/* ------------------------------------------------------------------ */
/* Anti-camp point-blank thermal flak                                  */
/* ------------------------------------------------------------------ */

export function stepPointBlankHazard(world: WorldState, bossDef: BossDef): void {
  const boss = world.boss;
  const hazard = bossDef.pointBlankHazard;
  if (hazard === null) return;
  // Suspend point-blank thermal flak during Colossus Phase 3 charge lunge so forward surge never cheap-shots, and
  // while every live core is hidden / submerged (an untouchable hull never burns the water above it).
  if (isChargeLungeActive(boss, bossDef) || allCoresIntangible(world)) {
    if (boss.hazardState === 'burning' || boss.hazardState === 'warning') {
      boss.hazardState = 'idle';
      boss.hazardTicks = 0;
      boss.hazardDwellTicks = 0;
      releaseThermalAura(world);
    }
    return;
  }
  let pilotInside = false;
  for (const pilot of world.players) {
    if (pilot.active && pilot.status === 'Alive' && fxWithinRadius(pilot.x, pilot.y, boss.x, boss.y, hazard.triggerRadiusFx)) {
      pilotInside = true;
      break;
    }
  }
  boss.hazardDwellTicks = pilotInside ? boss.hazardDwellTicks + 1 : 0;

  switch (boss.hazardState) {
    case 'idle':
      if (pilotInside) {
        boss.hazardState = 'warning';
        boss.hazardTicks = hazard.warningTicks;
        boss.hazardOriginX = boss.x;
        boss.hazardOriginY = boss.y;
      }
      break;
    case 'warning':
      boss.hazardTicks -= 1;
      // The ring tracks the patrolling boss every tick instead of freezing at the warning origin.
      boss.hazardOriginX = boss.x;
      boss.hazardOriginY = boss.y;
      if (boss.hazardTicks <= 0) {
        boss.hazardState = 'burning';
        boss.hazardTicks = hazard.burnTicks;
        fireHazardOrbs(world, hazard);
        refreshThermalAura(world, hazard);
      }
      break;
    case 'burning':
      boss.hazardTicks -= 1;
      boss.hazardOriginX = boss.x;
      boss.hazardOriginY = boss.y;
      if (boss.hazardTicks <= 0) {
        // Instant cleanup: no invisible lingering burn once the state leaves 'burning'.
        boss.hazardState = 'cooldown';
        boss.hazardTicks = hazard.cooldownTicks;
        releaseThermalAura(world);
        break;
      }
      refreshThermalAura(world, hazard);
      break;
    case 'cooldown':
      boss.hazardTicks -= 1;
      if (boss.hazardTicks <= 0) boss.hazardState = 'idle';
      break;
  }
}

function fireHazardOrbs(world: WorldState, hazard: PointBlankHazardDef): void {
  const boss = world.boss;
  const step = hazard.orbCount > 0 ? divTrunc(ANGLE_PERIOD, hazard.orbCount) : 0;
  for (let i = 0; i < hazard.orbCount; i++) {
    const index = allocEnemyBullet(world);
    if (index === -1) return;
    const bullet = at(world.pools.enemyBullets, index);
    const angle = step * i;
    bullet.x = boss.x;
    bullet.y = boss.y;
    bullet.vx = fxMul(fxCos(angle), hazard.orbSpeedFx);
    bullet.vy = fxMul(fxSin(angle), hazard.orbSpeedFx);
    bullet.radiusFx = HAZARD_ORB_RADIUS_FX;
    bullet.damageSub = hazard.orbDamageSub;
    bullet.shape = 'orb';
    bullet.grazeEligible = false;
    bullet.isBoss = true;
    bullet.sourceEnemyUid = BOSS_HULL_SOURCE_UID;
    bullet.angleAng = angle & (ANGLE_PERIOD - 1);
    bullet.maxAgeTicks = maxInt(1, divTrunc(PLAYFIELD_H_FX, maxInt(1, hazard.orbSpeedFx)));
  }
}

/** Spawns or refreshes the single thermal aura anchored to the boss during 'burning'. */
function refreshThermalAura(world: WorldState, hazard: PointBlankHazardDef): void {
  const boss = world.boss;
  let aura: HazardSlot | null = null;
  for (const slot of world.pools.hazards) {
    if (slot.active && slot.kind === 'thermal_aura') {
      aura = slot;
      break;
    }
  }
  if (aura === null) {
    const index = allocHazard(world);
    if (index === -1) return;
    aura = at(world.pools.hazards, index);
    aura.kind = 'thermal_aura';
    aura.pilot = -1;
    aura.tickInterval = THERMAL_AURA_TICK_INTERVAL;
    aura.budgetRemainingSub = hazard.orbDamageSub * hazard.burnTicks;
  }
  aura.x = boss.x;
  aura.y = boss.y;
  aura.radiusFx = hazard.burnRadiusFx;
  aura.damageSub = hazard.orbDamageSub;
  // Short leash re-armed every burning tick: the aura dies with the state, never lingers 30 t.
  aura.remainingTicks = THERMAL_AURA_REFRESH_TICKS;
  aura.maxTicks = THERMAL_AURA_REFRESH_TICKS;
}

/** Deactivates the thermal aura on the exact tick 'burning' ends. */
export function releaseThermalAura(world: WorldState): void {
  const hazards = world.pools.hazards;
  for (let i = 0; i < hazards.length; i++) {
    const slot = at(hazards, i);
    if (slot.active && slot.kind === 'thermal_aura') freeSlot(hazards, i);
  }
}

export function allCoresIntangible(world: WorldState): boolean {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  let any = false;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0 || !isBossCoreUid(boss, slot.uid)) continue;
    any = true;
    if (!enemyIntangible(slot)) return false;
  }
  return any;
}

/** D-084 T5 tightening for zone telegraphs (keeps the legacy 48t floor unless the attack opts in). */
function resolveZoneTelegraphTicks(world: WorldState, attack: EnemyAttackDef): number {
  const tighten = attack.threatTelegraph;
  const authored = attack.zoneTelegraphTicks ?? 48;
  if (tighten === undefined || world.rules.threatRank < (tighten.fromThreatRank ?? 5)) return maxInt(48, authored);
  return maxInt(MIN_TELEGRAPH_TICKS_T5, scaleBps(maxInt(0, authored), tighten.bps));
}

/**
 * D-084 T5 tightening for tether / crosswind / duel telegraphs: from `fromThreatRank` (default 5, never below
 * 3) the authored telegraph shortens by `deltaTicks`, floored at `MIN_TELEGRAPH_TICKS_T5` (24). An untagged
 * telegraph (or any rank below the gate) keeps its authored length.
 */
export function resolveT5TelegraphTicks(world: WorldState, authoredTicks: number, tighten: BossTelegraphTightenDef | undefined): number {
  if (tighten === undefined || world.rules.threatRank < maxInt(3, tighten.fromThreatRank ?? 5)) return maxInt(0, authoredTicks);
  return maxInt(MIN_TELEGRAPH_TICKS_T5, authoredTicks - maxInt(0, tighten.deltaTicks));
}

/**
 * D-084 T4 duel echo: a Threat-gated attack mounted on a core of a `duel_ai` phase (the intensified crescent echo)
 * is the finisher's echo volley. It never runs a clock of its own — the Threat cooldown scaling, the T5 telegraph
 * tightening and a duel that pauses while no pilot is alive all drift a free-running timer off the duel cycle — it
 * fires alongside every `CRESCENT` finisher instead.
 */
export function isDuelEchoAttack(phase: BossPhaseDef, attack: EnemyAttackDef): boolean {
  return phase.duel !== undefined && attack.minThreatRank !== undefined;
}

/** Fires every Threat-armed duel echo volley from the live core of the active form, aimed at the locked target. */
function fireDuelEchoes(world: WorldState, registry: ContentRegistry, bossDef: BossDef, phase: BossPhaseDef, target: PlayerState): void {
  for (const part of bossDef.parts) {
    if (part.role !== 'core' || partForm(bossDef, part) !== world.boss.formIndex) continue;
    const core = findAliveBossPartSlot(world, part.id);
    if (core === null) continue;
    for (const echo of part.attacks) {
      const minThreatRank = echo.minThreatRank;
      if (minThreatRank === undefined || !isDuelEchoAttack(phase, echo) || world.rules.threatRank < minThreatRank) continue;
      fireAttack(world, registry, bossDef, core.x, core.y, echo, core.uid, target);
    }
  }
}

/** Fires the 120° sweeping crescent sword-beam and the `mirror_shot` keyed to the target's weapon. */
function fireDuelFinisher(world: WorldState, registry: ContentRegistry, bossDef: BossDef, duel: DuelAiDef, target: PlayerState): void {
  const boss = world.boss;
  const aim = fxAtan2(target.y - boss.y, target.x - boss.x);
  const sweepTicks = maxInt(1, duel.crescent.durationTicks ?? 30);
  const crescent: EnemyAttackDef = { ...duel.crescent, beamAngVelAng: divTrunc(DUEL_CRESCENT_SWEEP_ANG, sweepTicks) };
  emitFan(world, registry, boss.x, boss.y, crescent, BOSS_HULL_SOURCE_UID, (aim - divTrunc(DUEL_CRESCENT_SWEEP_ANG, 2)) & (ANGLE_PERIOD - 1));
  emitBossAttackCue(world, boss.x, boss.y, 'duel_crescent', aim);
  // DUEL ECHO (Threat 4+): the intensified echo blades arm with the crescent, so the pincer always closes in step.
  fireDuelEchoes(world, registry, bossDef, activeBossPhase(boss, bossDef), target);
  // MIRROR-SHOT: the rival answers with the LOCKED target pilot's own plane pattern (5 variants keyed by
  // weaponId). The volley aims at that pilot explicitly, never at whichever co-op partner happens to be nearer.
  const shots = duel.mirrorShots;
  const mirror =
    shots[target.weaponId] ??
    shots.wpn_spread ??
    shots.wpn_beam ??
    shots.wpn_flame ??
    shots.wpn_flamer ??
    shots.wpn_seeker ??
    shots.wpn_chakram;
  if (mirror !== undefined) {
    fireAttack(world, registry, bossDef, boss.x, boss.y, mirror, BOSS_HULL_SOURCE_UID, target);
    const cue = pushEvent(world.events, 'boss_attack_cue', world.tick);
    if (cue !== null) {
      cue.kind = 'duel_mirror';
      cue.xFx = boss.x;
      cue.yFx = boss.y;
      cue.weapon = target.weaponId;
    }
  }
}

/**
 * (a) `duel_ai`: deterministic player-reactive rival driving the root body. `strafe` follows the pilot's position
 * `lagTicks` ago, then a telegraphed dash along the locked line (every `feintEvery`-th dash is a dashed feint), a
 * punish window of × `punishDamageMult` damage, the crescent sweep + mirror shot, and back to strafing.
 * Returns false while the active phase has no duel (the authored motion then runs).
 */
export function stepDuelAi(world: WorldState, registry: ContentRegistry, bossDef: BossDef): boolean {
  const duel = activeBossPhase(world.boss, bossDef).duel;
  if (duel === undefined) return false;
  const boss = world.boss;
  let target: PlayerState | null = boss.duelTargetPilot >= 0 ? (at(world.players, boss.duelTargetPilot) as PlayerState) : null;
  if (target === null || !target.active || target.status !== 'Alive') {
    target = nearestAlivePilot(world, boss.x, boss.y);
    boss.duelTargetPilot = target === null ? -1 : target.pilot;
  }
  if (target === null) {
    // Nobody left to duel: hold the line with every window closed.
    boss.vx = 0;
    boss.vy = 0;
    return true;
  }
  if (boss.duelPunishTicks > 0) boss.duelPunishTicks -= 1;
  // Lagged strafe ring: read the oldest sample (the pilot's position `lagTicks` ago) BEFORE this tick's write
  // advances the head over it, then push the newest sample.
  let laggedX = target.x;
  const lag = boss.duelLagXFx;
  const lagCount = lag.length;
  if (lagCount > 0) {
    laggedX = at(lag, (boss.duelLagHead + 1) % lagCount) as number;
    boss.duelLagHead = (boss.duelLagHead + 1) % lagCount;
    lag[boss.duelLagHead] = target.x;
  }
  const prevX = boss.x;
  const prevY = boss.y;
  const feint = duel.feintEvery > 0 && boss.duelCombo > 0 && boss.duelCombo % duel.feintEvery === 0;
  switch (boss.duelState) {
    case BOSS_DUEL_STATE.STRAFE: {
      laggedX = clampInt(laggedX, 0, PLAYFIELD_W_FX);
      const hoverY = clampInt(duel.hoverYFx, 0, PLAYFIELD_H_FX);
      const step = minInt(BOSS_PATH_MAX_STEP_FX, maxInt(1, duel.strafeSpeedFx));
      if (fxWithinRadius(boss.x, boss.y, laggedX, hoverY, step)) {
        boss.x = laggedX;
        boss.y = hoverY;
      } else {
        const vel = fxAimVelocityInto(laggedX - boss.x, hoverY - boss.y, step, BOSS_AIM_SCRATCH);
        boss.x = clampInt(boss.x + vel.vx, 0, PLAYFIELD_W_FX);
        boss.y = clampInt(boss.y + vel.vy, 0, PLAYFIELD_H_FX);
      }
      boss.duelTimer -= 1;
      if (boss.duelTimer <= 0) {
        boss.duelCombo += 1;
        const isFeint = duel.feintEvery > 0 && boss.duelCombo % duel.feintEvery === 0;
        let lockAng = fxAtan2(target.y - boss.y, target.x - boss.x);
        if (isFeint) lockAng = (lockAng + duel.feintAngleAng) & (ANGLE_PERIOD - 1);
        boss.duelLockAng = lockAng & (ANGLE_PERIOD - 1);
        boss.duelLockXFx = target.x;
        boss.duelLockYFx = target.y;
        boss.duelState = BOSS_DUEL_STATE.TELEGRAPH;
        boss.duelTimer = maxInt(1, resolveT5TelegraphTicks(world, duel.telegraphTicks, duel.threatTelegraph));
        emitBossAttackCue(world, boss.x, boss.y, 'duel_telegraph', boss.duelLockAng);
      }
      break;
    }
    case BOSS_DUEL_STATE.TELEGRAPH: {
      boss.duelTimer -= 1;
      if (boss.duelTimer <= 0) {
        boss.duelState = BOSS_DUEL_STATE.DASH;
        boss.duelTimer = maxInt(1, duel.dashTicks);
        emitBossAttackCue(world, boss.x, boss.y, feint ? 'duel_feint' : 'duel_dash', boss.duelLockAng);
      }
      break;
    }
    case BOSS_DUEL_STATE.DASH: {
      const step = minInt(BOSS_PATH_MAX_STEP_FX, maxInt(0, duel.dashSpeedFx));
      boss.x = clampInt(boss.x + fxMul(fxCos(boss.duelLockAng), step), 0, PLAYFIELD_W_FX);
      boss.y = clampInt(boss.y + fxMul(fxSin(boss.duelLockAng), step), 0, PLAYFIELD_H_FX);
      boss.duelTimer -= 1;
      if (boss.duelTimer <= 0) {
        boss.duelState = BOSS_DUEL_STATE.PUNISH;
        boss.duelTimer = maxInt(1, duel.punishTicks);
        boss.duelPunishTicks = boss.duelTimer;
        boss.duelPunishMultBps = maxInt(1, duel.punishDamageMult) * BPS_ONE;
        emitBossAttackCue(world, boss.x, boss.y, 'duel_punish');
      }
      break;
    }
    case BOSS_DUEL_STATE.PUNISH: {
      boss.duelTimer -= 1;
      if (boss.duelTimer <= 0) {
        boss.duelPunishTicks = 0;
        boss.duelPunishMultBps = BPS_ONE;
        boss.duelState = BOSS_DUEL_STATE.CRESCENT;
        boss.duelTimer = DUEL_CRESCENT_HOLD_TICKS;
        fireDuelFinisher(world, registry, bossDef, duel, target);
      }
      break;
    }
    default: {
      // The crescent hold also outlasts any fixed-angle mirror beam: strafing would drag it sideways off its telegraph.
      boss.duelTimer = maxInt(0, boss.duelTimer - 1);
      if (boss.duelTimer <= 0 && !bossHasFixedAngleBeam(world)) {
        boss.duelState = BOSS_DUEL_STATE.STRAFE;
        boss.duelTimer = maxInt(1, duel.strafeTicks);
      }
      break;
    }
  }
  boss.vx = boss.x - prevX;
  boss.vy = boss.y - prevY;
  return true;
}

/**
 * (f) Mine-grappling claws: a claw holds a destructible mine at its tip for `holdTicks`; a fuse or contact
 * detonation deals `damageSub` to the holder, and a player shot that destroys it deals × 3 (`combat.ts`).
 */
export function stepGrabOrdnance(world: WorldState, registry: ContentRegistry, bossDef: BossDef): void {
  const enemies = world.pools.enemies;
  const bullets = world.pools.enemyBullets;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
    const part = findPart(bossDef, slot.bossPartId);
    const grab = part?.grabOrdnance;
    if (grab === undefined) continue;
    if (slot.grabHeldBulletUid >= 0) {
      let held: EnemyBulletSlot | null = null;
      for (let j = nextLiveBullet(bullets, 0); j < bullets.length; j = nextLiveBullet(bullets, j + 1)) {
        const b = at(bullets, j);
        if (b.uid === slot.grabHeldBulletUid && b.heldByEnemyUid === slot.uid) {
          held = b;
          break;
        }
      }
      if (held === null) {
        slot.grabHeldBulletUid = -1;
      } else {
        // The claw carries its mine: it never drifts off the tip.
        held.x = slot.x;
        held.y = slot.y;
        continue;
      }
    }
    if (slot.grabCooldownTicks > 0) {
      // A claw staggered by its mine detonating (`jamScaleBps` = 0) waits out the jam before it grips again.
      if (jamTimerAdvances(world, slot)) slot.grabCooldownTicks -= 1;
      continue;
    }
    if (enemyIntangible(slot) || slot.x < 0 || slot.x > PLAYFIELD_W_FX || slot.y < 0 || slot.y > PLAYFIELD_H_FX) continue;
    const index = allocEnemyBullet(world);
    if (index === -1) continue;
    const b = at(bullets, index);
    const ordnanceKind = grab.attack.ordnanceKind ?? 'mine';
    const ord = registry.ordnance[ordnanceKind];
    b.x = slot.x;
    b.y = slot.y;
    b.spawnXFx = slot.x;
    b.spawnYFx = slot.y;
    b.vx = 0;
    b.vy = 0;
    b.radiusFx = grab.attack.bulletRadiusFx;
    b.lengthFx = 0;
    b.damageSub = grab.attack.bulletDamageSub;
    b.shape = grab.attack.bulletShape;
    b.grazeEligible = grab.attack.grazeEligible;
    b.ordnanceKind = ordnanceKind;
    b.hpSub = ord?.hpSub ?? 1_000;
    b.maxHpSub = b.hpSub;
    b.sourceEnemyUid = slot.uid;
    b.secondarySourceEnemyUid = -1;
    b.isBoss = false;
    b.isBeam = false;
    b.logicalBeamId = -1;
    b.telegraphTicks = 0;
    b.bindToSource = false;
    b.beamAngVelAng = 0;
    b.brakeAfterTicks = 0;
    b.maxAgeTicks = maxInt(1, grab.holdTicks);
    b.heldByEnemyUid = slot.uid;
    b.grabDamageSub = grab.damageSub;
    slot.grabHeldBulletUid = b.uid;
    slot.grabCooldownTicks = maxInt(0, grab.cooldownTicks);
    emitBossAttackCue(world, slot.x, slot.y, 'mine_grab');
  }
}

/** D-084 T3+: the `combat.ts` revenge backstop: an alive pilot within 48 px of a break never eats a point-blank volley. */
function pilotWithinBreakRevengeSafeguard(world: WorldState, x: number, y: number): boolean {
  for (const pilot of world.players) {
    if (!pilot.active || pilot.status !== 'Alive') continue;
    if (fxWithinRadius(x, y, pilot.x, pilot.y, BOSS_BREAK_REVENGE_MIN_DIST_FX - 1)) return true;
  }
  return false;
}

/**
 * D-084 T5 chaining part-break: one `mortar_zone` telegraph ring lands on the break point and detonates
 * `BREAK_CHAIN_BURST_DELAY_TICKS` later (detonation blast + the 8-orb radial burst), through the ordinary
 * serialized hazard pool. It shares the volley's 48 px break-time backstop and its on-screen rule, and the
 * arena cleanup on boss defeat / timeout retires a pending ring with the fight.
 */
function scheduleBreakChainBurst(world: WorldState, x: number, y: number, damageSub: number): void {
  if (x < 0 || x > PLAYFIELD_W_FX || y < 0 || y > PLAYFIELD_H_FX) return;
  const idx = allocHazard(world);
  if (idx === -1) return;
  const h = at(world.pools.hazards, idx);
  h.kind = 'mortar_zone';
  h.shape = 'circle';
  h.pilot = -1;
  h.x = x;
  h.y = y;
  h.radiusFx = BREAK_CHAIN_BURST_RADIUS_FX;
  h.halfWFx = BREAK_CHAIN_BURST_RADIUS_FX;
  h.halfHFx = BREAK_CHAIN_BURST_RADIUS_FX;
  h.damageSub = damageSub;
  h.telegraphTicks = BREAK_CHAIN_BURST_DELAY_TICKS;
  h.remainingTicks = BREAK_CHAIN_BURST_LINGER_TICKS;
  h.maxTicks = BREAK_CHAIN_BURST_DELAY_TICKS;
  h.tickInterval = BREAK_CHAIN_BURST_LINGER_TICKS;
  h.budgetRemainingSub = MORTAR_BURST_ORB_COUNT;
  emitBossAttackCue(world, x, y, 'break_chain', BREAK_CHAIN_BURST_DELAY_TICKS);
}

/** D-084 T3 part-break revenge: fires `attack` where `part` broke (the dead part's uid is already gone). */
export function fireBossPartBreakRevenge(
  world: WorldState,
  registry: ContentRegistry,
  part: BossPartDef,
  x: number,
  y: number,
): void {
  const revenge = part.onBreakRevenge;
  if (revenge === undefined || world.rules.threatRank < (revenge.minThreatRank ?? 3)) return;
  const bossId = world.boss.bossId;
  if (bossId === null) return;
  // Point-blank backstop: a break beside an alive pilot answers with nothing (neither volley nor chain burst).
  if (pilotWithinBreakRevengeSafeguard(world, x, y)) return;
  // The volley belongs to the break point: a beam must not bind to the hull source and snap back to the hull centre.
  fireAttack(world, registry, registry.bosses[bossId], x, y, { ...revenge.attack, bindToSource: false }, BOSS_HULL_SOURCE_UID);
  // D-084 T5 chaining break: Threat 5 answers every part break with one telegraphed secondary burst 30 t later.
  if (world.rules.threatRank >= 5) scheduleBreakChainBurst(world, x, y, revenge.attack.bulletDamageSub);
}

/** True while `part` owns a T3+ break-revenge volley that fires at the active Threat Rank. */
export function bossPartBreaksAtThreat(world: WorldState, part: BossPartDef): boolean {
  const revenge = part.onBreakRevenge;
  return revenge !== undefined && world.rules.threatRank >= (revenge.minThreatRank ?? 3);
}
