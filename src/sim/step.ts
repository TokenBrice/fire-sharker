/**
 * Canonical 11-step deterministic tick pipeline. One `stepWorld` call advances the
 * simulation by exactly one tick while `phase === 'Playing'`; Refit / victory /
 * game-over phases freeze the world (no tick advancement) until resolved.
 */
import { resolveCampaignOrder, resolveSectorDef, type ContentRegistry } from '@content/types';
import {
  CAPACITOR_TRICKLE_PER_TICK, PLAYFIELD_W_FX, RESPAWN_IFRAMES_TICKS, TICK_NEVER } from '@sim/constants';
import { divTrunc } from '@sim/math/fixed';
import { clearEvents } from '@sim/state/events';
import { freeSlot, nextLiveBullet } from '@sim/state/pools';
import {
  createBossState, initPilotPodTrail, resetPilotOverhaulSectorState, type PlayerState, type WorldState } from '@sim/state/world';
import { settleBossOutcome, snapshotBossArmorAtTickStart, spawnBoss, stepBossAI, syncBoundBossBeams } from './systems/boss';
import { creditCapacitor } from './systems/capacitor';
import {
  getLiveOverhaulContext,
  redeployDownedPilot,
  resetCombatStepScratch,
  stepBombsAndDeathbombs,
  stepFriendlyFireBeams,
  stepCollisionsShatterAndBeacons,
  stepGrazeRing,
  stepHijackWingmen,
  stepPlayerDamageAndKills,
} from './systems/combat';
import { addScore, stepPickupsAndEconomy } from './systems/economy';
import { stepMotionAndEnemyAI } from './systems/enemies';
import { latchHitStopInputs, stepInputAndTimers } from './systems/input';
import { stepPlayerMovement, tickDashCounters } from './systems/movement';
import { stepStageMechanics, stepStagePickupFields } from './systems/stageMechanics';
import { clearSlowFields, stepFocusBookkeeping } from './systems/overhaulCore';
import { deferCrateToRefit, openSectorRefitOffer, resolveCratePickup } from './systems/progression';
import { initSectorTimeline, stepTimeline, type TimelineStepResult } from './systems/timeline';
import { stepPlayerWeapons } from './systems/weapons';
import { REG_LAST_RAIL_TICK } from './systems/weapons/beam';
import { CHAKRAM_REG } from './systems/weapons/chakram';
import { resetFlameStepScratch } from './systems/weapons/flame';
import { REG_WHITE_HOT_UNTIL, sampleWideWingsTrailDuringHitStop } from './systems/weapons/flamer';
import { resetSeekerStepScratch } from './systems/weapons/seeker';
import { slideTimestampDuringHitStop } from './systems/weapons/shared';
import { resetSpreadStepScratch } from './systems/weapons/spread';

export interface StepOptions {
  readonly maxSectorIndex?: number;
}

/** Vertical redeploy line for sector hand-offs (300 px). */
const SECTOR_REDEPLOY_Y_FX = 76_800;
/** Canonical 2P sector launch offsets (±24 px from center -> 111 px / 159 px). */
const COOP_REDEPLOY_SPREAD_FX = 6_144;
/** Full-Clear Campaign Bonus (pure Score). */
const FULL_CLEAR_BONUS_SCORE = 500;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function isActiveOrFunded(p: PlayerState): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb' || p.status === 'DownedBeacon');
}

/** Purges all surviving non-player sector entities cleanly before mounting the next sector. */
function purgeSectorEntities(world: WorldState): void {
  const { enemies, enemyBullets, playerShots, pickups, hazards } = world.pools;
  for (let i = 0; i < enemies.length; i++) freeSlot(enemies, i);
  for (let i = nextLiveBullet(enemyBullets, 0); i < enemyBullets.length; i = nextLiveBullet(enemyBullets, i + 1)) freeSlot(enemyBullets, i);
  for (let i = 0; i < playerShots.length; i++) freeSlot(playerShots, i);
  for (let i = 0; i < pickups.length; i++) freeSlot(pickups, i);
  for (let i = 0; i < hazards.length; i++) freeSlot(hazards, i);
}

/**
 * Banks the sector's earnings; shield, capacitor, power tier and bombs carry over, then opens the
 * combined post-boss / post-stage Refit Bay for the cleared stage (`phase = 'RefitOffer'`).
 */
function advanceSector(world: WorldState, registry: ContentRegistry, maxSectorIndex: number): void {
  const economy = world.economy;
  const campaignOrder = resolveCampaignOrder(registry, world.timeline.sectorId);
  const prevSectorDef = resolveSectorDef(registry, world.timeline.sectorId);
  // Captured before the boss reset clears them: a boss clear outranks a same-tick death.
  // No-end-boss stages (e.g. Classic Stage 1 with 2 mini-bosses) count as cleanly cleared upon completion.
  const bossDefeated = world.boss.defeated && !world.boss.timedOut;
  const stageClearedCleanly = prevSectorDef.bossId === null ? true : bossDefeated;
  const bossTimedOut = world.boss.timedOut && !world.boss.defeated;
  // The last stage of the active campaign order is final (Core S10 and Classic C10 at index 9).
  const isFinalSector = world.timeline.sectorIndex >= maxSectorIndex || world.timeline.sectorIndex + 1 >= campaignOrder.length;

  // A timed-out boss is not a clear, and Boss Practice banks nothing.
  if (world.timeline.sectorNoHitValid && stageClearedCleanly && world.rules.rewardsEnabled) {
    addScore(world, prevSectorDef.clearNoHitBonusScore, registry);
    economy.noHitSectors += 1;
  }

  // Auto-vacuum: a crate still on the field at a clean clear lands in the deferred slot (max 1).
  if (stageClearedCleanly) {
    for (const pk of world.pools.pickups) {
      if (pk.active && pk.kind === 'retrofit_crate') {
        deferCrateToRefit(world);
        break;
      }
    }
  }

  if (isFinalSector) {
    // D2: Timeout at the final boss (S10 or maxSectorIndex) ends the run with trueClear = false,
    // zero Victory/Full-Clear Bonus, and NEVER redeploys a sitting-out co-op pilot.
    if (bossTimedOut) {
      economy.trueClear = false;
      economy.bankedRewards.trueClear = false;
      world.phase = 'GameOver';
      return;
    }
    if (
      world.rules.rewardsEnabled &&
      world.rules.fullClearEligible &&
      world.rules.runKind === 'campaign' &&
      stageClearedCleanly &&
      world.timeline.sectorIndex >= campaignOrder.length - 1
    ) {
      addScore(world, FULL_CLEAR_BONUS_SCORE, registry);
      economy.trueClear = true;
      economy.bankedRewards.trueClear = true;
    }
    world.phase = 'Victory';
    return;
  }

  purgeSectorEntities(world);

  const prevSectorIndex = world.timeline.sectorIndex;
  const nextIdx = prevSectorIndex + 1;
  const nextSectorId = at(campaignOrder, nextIdx);
  const nextSectorDef = resolveSectorDef(registry, nextSectorId);

  initSectorTimeline(world, nextSectorId, nextIdx, registry);
  Object.assign(world.boss, createBossState());

  const centerX = divTrunc(PLAYFIELD_W_FX, 2);
  const isCoop = world.mode === 'coop' && world.players[1].active;
  const canonicalX = (pilot: 0 | 1): number =>
    isCoop ? (pilot === 0 ? centerX - COOP_REDEPLOY_SPREAD_FX : centerX + COOP_REDEPLOY_SPREAD_FX) : centerX;

  const redeployYFx = nextSectorDef.takeoffIntro?.startYFx ?? SECTOR_REDEPLOY_Y_FX;
  // D2 Co-op emergency redeploy + Victory Dance canonical bottom launch redeploy. A pilot still waiting on a rescue
  // beacon or inside the deathbomb window is settled here too: neither state may leak into the next sector.
  for (const p of world.players) {
    if (!p.active) continue;
    p.chillTicks = 0;
    p.chillCdAccumBps = 0;
    resetPilotOverhaulSectorState(p);
    if (p.status === 'SittingOut' || (stageClearedCleanly && p.status === 'Eliminated')) {
      p.status = 'Alive';
      p.lastShatterTick = TICK_NEVER;
      p.lives = 1;
      p.shieldCharges = 0;
      p.iFrames = RESPAWN_IFRAMES_TICKS;
      p.x = canonicalX(p.pilot);
      p.y = redeployYFx;
      p.prevX = p.x;
      p.prevY = p.y;
      initPilotPodTrail(p);
    } else if (p.status === 'DownedBeacon') {
      redeployDownedPilot(world, p, canonicalX(p.pilot), redeployYFx, registry);
    } else if (p.status === 'PendingDeathbomb') {
      // The sector ended before the window did: the hit is forgiven, no life or bomb is spent.
      p.status = 'Alive';
      p.deathbombWindowTicks = 0;
      p.iFrames = RESPAWN_IFRAMES_TICKS;
      p.x = canonicalX(p.pilot);
      p.y = redeployYFx;
      p.prevX = p.x;
      p.prevY = p.y;
      initPilotPodTrail(p);
    } else if (stageClearedCleanly && p.status === 'Alive') {
      // Canonical bottom launch redeploy `(135, 300)` 1P / `(111/159, 300)` 2P after Victory Dance fly-off.
      p.x = canonicalX(p.pilot);
      p.y = redeployYFx;
      p.prevX = p.x;
      p.prevY = p.y;
      initPilotPodTrail(p);
    }
  }

  // Freeze frames, slow fields and wind belong to the sector that just ended (a beacon redeploy above may also have
  // armed a level-up hit-stop).
  world.hitStopTicks = 0;
  world.stageWindForceFx = 0;
  clearSlowFields(world);

  // The post-boss bay combines scheduled slots and the deferred Zeppelin crate, even after a timeout.
  // Core S6 defers its crate. Core S9/S10, Classic C10 and Arcade Pure have no post-boss bay.
  openSectorRefitOffer(world, registry, prevSectorIndex);
}

/**
 * Clears every module-level per-tick scratch of the sim. It runs before each live tick, so an in-place restore replays
 * identically, and once more when a run leaves `Playing`, so no scratch keeps a finished world alive.
 */
export function resetSimStepScratch(world: WorldState): void {
  resetFlameStepScratch();
  resetSpreadStepScratch();
  resetSeekerStepScratch();
  resetCombatStepScratch(world);
}

export function stepWorld(
  world: WorldState,
  p1Input: number,
  p2Input: number,
  registry: ContentRegistry,
  opts?: StepOptions,
): void {
  clearEvents(world.events);
  if (world.phase !== 'Playing') return;
  if (world.hitStopTicks > 0) {
    world.hitStopTicks -= 1;
    latchHitStopInputs(world, p1Input, p2Input);
    sampleWideWingsTrailDuringHitStop(world);
    // Harmonic Lock's streak gap, White-Hot and the Chakram catch grace count live ticks only.
    slideTimestampDuringHitStop(world, 'wpn_beam', REG_LAST_RAIL_TICK);
    slideTimestampDuringHitStop(world, 'wpn_flamer', REG_WHITE_HOT_UNTIL);
    slideTimestampDuringHitStop(world, 'wpn_chakram', CHAKRAM_REG.LAST_CATCH_ANY_TICK);
    for (const p of world.players) {
      p.prevX = p.x;
      p.prevY = p.y;
    }
    world.tick += 1;
    return;
  }

  resetSimStepScratch(world);
  const ctx = getLiveOverhaulContext(world, registry);
  // 1. Input edges & pilot timers (takeoff masking lives in `stepInputAndTimers` so `prevInputMask` tracks held buttons).
  const { pressed, held } = stepInputAndTimers(world, p1Input, p2Input);
  // 2. Player movement.
  stepPlayerMovement(world, held, registry.weaponPlanes, registry.trophyBoons);
  // 2b. Refit v2 Focus / stillness / steer bookkeeping (read by the weapon behaviors this tick).
  stepFocusBookkeeping(world, held);
  // 3. Timeline & spawns (boss trickle credit applies from the spawn tick on).
  const timelineRes: TimelineStepResult = stepTimeline(world, registry);
  if (timelineRes.shouldSpawnBoss !== null) spawnBoss(world, timelineRes.shouldSpawnBoss, registry);
  // 3b. Core V2 stage mechanics: hazard events / wind, trench & blast walls, shield relays, breach cycles,
  //     linked fences, stances and searchlight cones (pure integer, zero RNG; nothing here moves a shot).
  stepStageMechanics(world, registry);
  for (const p of world.players) creditCapacitor(world, p, CAPACITOR_TRICKLE_PER_TICK, 'trickle');
  // 4. Weapons (Overhaul behaviors) & the Point-Defense Drone.
  stepPlayerWeapons(world, held, registry, ctx);
  // 5. Shot primitives + motion (fuse / anchors / orbiters), enemy + boss AI.
  stepMotionAndEnemyAI(world, registry, ctx);
  stepBossAI(world, registry);
  syncBoundBossBeams(world);
  // Freeze guard groups before beams or wingmen can destroy a hardpoint.
  snapshotBossArmorAtTickStart(world);
  // 5a. Core V2 friendly-fire beams: a live `friendlyFire` beam damages the boss parts it crosses.
  stepFriendlyFireBeams(world, registry);
  // 5b. Hijack Tether wingmen: escort volleys, then the ram (boss parts through the bomb cap).
  stepHijackWingmen(world, registry);
  // 6. Bombs & deathbombs.
  stepBombsAndDeathbombs(world, pressed, held, registry);
  // 7. Collisions, shatters & rescue beacons, then the dash counter ticks down so the
  //    swept segment test covered every one of the 10 dash ticks (no final-tick tunnelling).
  stepCollisionsShatterAndBeacons(world, registry);
  tickDashCounters(world);
  // 8. Graze ring.
  stepGrazeRing(world, registry);
  // 9. Player damage & kills, then boss outcome (passes 2 & 3; Full Dismantle pays the Module reroll).
  stepPlayerDamageAndKills(world, registry, ctx);
  settleBossOutcome(world, registry);
  // 10. Vortex fields pull & overcharge loose medals, then pickups & economy (a collected Zeppelin crate defers
  //     into the post-boss bay or opens immediately on stages with `deferCrateToPostBoss: false` (none currently drop a crate)).
  stepStagePickupFields(world);
  const econRes = stepPickupsAndEconomy(world, registry);

  // 11. Transitions & state advancement.
  // A boss kill or no-end-boss stage clear on this tick outranks any simultaneous pilot death.
  const stageClearProtected =
    (world.boss.defeated && !world.boss.timedOut) ||
    (world.timeline.sectorClearInvuln && world.boss.bossId === null);
  if (!stageClearProtected) {
    const p1 = at(world.players, 0);
    const p2 = at(world.players, 1);
    const sortieLost = world.mode === 'solo' ? p1.status === 'Eliminated' : !isActiveOrFunded(p1) && !isActiveOrFunded(p2);
    if (sortieLost) {
      world.phase = 'GameOver';
    }
  }

  // A crate picked up this tick resolves BEFORE the sector hand-off so its deferral joins this stage's
  // post-boss Refit Bay (immediate crate bays on stages with `deferCrateToPostBoss: false` only open outside victory grace).
  if (econRes.cratePickup && world.phase === 'Playing') {
    resolveCratePickup(world, registry, econRes.crateInVictoryGrace);
  }

  if (world.phase === 'Playing' && timelineRes.sectorFinished) {
    // The active campaign order bounds the run (core 6 sectors, Classic 10 stages); Boss Practice uses its own cap.
    const effectiveMaxSectorIndex =
      opts?.maxSectorIndex ??
      (world.rules.runKind === 'boss_practice'
        ? world.rules.maxSectorIndex
        : resolveCampaignOrder(registry, world.timeline.sectorId).length - 1);
    advanceSector(world, registry, effectiveMaxSectorIndex);
  }

  world.tick += 1;
  if (world.phase !== 'Playing') resetSimStepScratch(world);
}
