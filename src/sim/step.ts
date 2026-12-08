/**
 * Canonical 11-step deterministic tick pipeline. One `stepWorld` call advances the
 * simulation by exactly one tick while `phase === 'Playing'`; offer / victory /
 * game-over phases freeze the world (no tick advancement) until resolved.
 */
import { isClassicSectorId, resolveCampaignOrder, resolveSectorDef, type BlueprintId, type BossId, type ContentRegistry } from '@content/types';
import { CAPACITOR_TRICKLE_PER_TICK, PLAYFIELD_W_FX, RESPAWN_IFRAMES_TICKS, TICK_NEVER } from '@sim/constants';
import { divTrunc, scaleBps } from '@sim/math/fixed';
import { clearEvents } from '@sim/state/events';
import { freeSlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import {
  settleBossOutcome,
  snapshotBossArmorAtTickStart,
  spawnBoss,
  stepBossAI,
  syncBoundBossBeams,
} from './systems/boss';
import { creditCapacitor } from './systems/capacitor';
import { stepBombsAndDeathbombs, stepCollisionsShatterAndBeacons, stepGrazeRing, stepPlayerDamageAndKills } from './systems/combat';
import { bankCurrentSectorRewards, stepPickupsAndEconomy, threatSalvageBpsForRank } from './systems/economy';
import { stepMotionAndEnemyAI } from './systems/enemies';
import { stepInputAndTimers } from './systems/input';
import { stepPlayerMovement, tickDashCounters } from './systems/movement';
import {
  isHadesBuildcraftWorld,
  openQueuedDrafts,
  openRetrofitOffer,
  postBossDraftKindForSector,
  queueDraft,
} from './systems/progression';
import { initSectorTimeline, stepTimeline, type TimelineStepResult } from './systems/timeline';
import { stepWeaponsAndWingmen } from './systems/weapons';

export interface StepOptions {
  readonly alreadyUnlockedBlueprints?: readonly BlueprintId[];
  readonly alreadyClearedBossIds?: readonly BossId[];
  readonly maxSectorIndex?: number;
}

/** Vertical redeploy line for sector hand-offs (300 px). */
const SECTOR_REDEPLOY_Y_FX = 76_800;
/** Canonical 2P sector launch offsets (±24 px from center -> 111 px / 159 px). */
const COOP_REDEPLOY_SPREAD_FX = 6_144;
/** Full-Clear Campaign Bonus (post-rate Salvage, scaled by Threat Rank multiplier only). */
const FULL_CLEAR_BONUS_SALVAGE = 500;

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function isActiveOrFunded(p: PlayerState): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb' || p.status === 'DownedBeacon');
}

function resetBossState(world: WorldState): void {
  const boss = world.boss;
  boss.active = false;
  boss.bossId = null;
  boss.x = 0;
  boss.y = 0;
  boss.vx = 0;
  boss.vy = 0;
  boss.entryRemainingTicks = 0;
  boss.elapsedTicks = 0;
  boss.phaseIndex = 0;
  boss.aliveHardpointsAtTickStart = 0;
  boss.totalHardpoints = 0;
  boss.destroyedHardpoints = 0;
  boss.coreUid = -1;
  boss.coreUids = [];
  boss.coreHpSub = 0;
  boss.coreMaxHpSub = 0;
  boss.defeated = false;
  boss.timedOut = false;
  boss.fullDismantled = false;
  boss.phaseAddsPaid = false;
  boss.hazardState = 'idle';
  boss.hazardTicks = 0;
  boss.hazardDwellTicks = 0;
  boss.hazardOriginX = 0;
  boss.hazardOriginY = 0;
  boss.motionState = { waypointIndex: 0, dwellTicks: 0, phaseAng: 0 };
  boss.attackTimers = [];
  boss.spawnCursor = 0;
  boss.enrageVariant = 0;
  boss.windForceFx = 0;
  boss.windTelegraphTicks = 0;
  boss.windActiveTicks = 0;
  boss.windCycleTick = 0;
  boss.coopSoloRescaled = false;
  boss.summonTimers = [];
  boss.summonSalvagePaid = 0;
  boss.shutterCycleTick = 0;
  boss.lastBombDamageTick = TICK_NEVER;
}

/** Purges all surviving non-player sector entities cleanly before mounting the next sector. */
function purgeSectorEntities(world: WorldState): void {
  const { enemies, enemyBullets, playerShots, pickups, hazards } = world.pools;
  for (let i = 0; i < enemies.length; i++) freeSlot(enemies, i);
  for (let i = 0; i < enemyBullets.length; i++) freeSlot(enemyBullets, i);
  for (let i = 0; i < playerShots.length; i++) freeSlot(playerShots, i);
  for (let i = 0; i < pickups.length; i++) freeSlot(pickups, i);
  for (let i = 0; i < hazards.length; i++) freeSlot(hazards, i);
}

/** Banks the sector's earnings; shield, capacitor, power tier and bombs carry over. */
function advanceSector(world: WorldState, registry: ContentRegistry, maxSectorIndex: number): void {
  const economy = world.economy;
  // Both lookups resolve through the active campaign (core 6-sector order or Classic 10-stage overlay).
  const campaignOrder = resolveCampaignOrder(registry, world.timeline.sectorId);
  const prevSectorDef = resolveSectorDef(registry, world.timeline.sectorId);
  const classicCampaign = isClassicSectorId(world.timeline.sectorId);
  // Captured before `resetBossState` clears them: a boss clear outranks a same-tick death.
  // No-end-boss stages (e.g. Classic Stage 1 with 2 mini-bosses) count as cleanly cleared upon completion.
  const bossDefeated = world.boss.defeated && !world.boss.timedOut;
  const stageClearedCleanly = prevSectorDef.bossId === null ? true : bossDefeated;
  const bossTimedOut = world.boss.timedOut && !world.boss.defeated;
  // The last stage of the active campaign order is final (core S6 at index 5, Classic S10 at index 9).
  const isFinalSector = world.timeline.sectorIndex >= maxSectorIndex || world.timeline.sectorIndex + 1 >= campaignOrder.length;

  if (world.timeline.sectorNoHitValid && world.rules.rewardsEnabled) {
    economy.currentSectorSalvage += prevSectorDef.clearNoHitBonusSalvage;
    economy.noHitSectors += 1;
  }
  bankCurrentSectorRewards(world, prevSectorDef.clearXpReward, registry);

  if (isFinalSector) {
    // D2: Timeout at the final boss (S6 or maxSectorIndex) ends the run with trueClear = false,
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
      world.rules.kind === 'campaign' &&
      bossDefeated &&
      world.timeline.sectorIndex >= campaignOrder.length - 1
    ) {
      const threatBps = threatSalvageBpsForRank(world.rules.threatRank);
      economy.bankedRewards.salvage += scaleBps(FULL_CLEAR_BONUS_SALVAGE, threatBps);
      economy.trueClear = true;
      economy.bankedRewards.trueClear = true;
    }
    world.phase = 'Victory';
    return;
  }

  // Guaranteed Draft Queue: if any uncollected mid-sector retrofit_crate pickup remains on field
  // before purge, preserve it as a queued `'boon'` draft for post-boss clear.
  const prevSectorIndex = world.timeline.sectorIndex;
  if (stageClearedCleanly && isHadesBuildcraftWorld(world)) {
    for (const pk of world.pools.pickups) {
      if (pk.active && pk.kind === 'retrofit_crate') {
        queueDraft(world, 'boon');
      }
    }
  }

  purgeSectorEntities(world);

  const nextIdx = prevSectorIndex + 1;
  const nextSectorId = at(campaignOrder, nextIdx);
  const nextSectorDef = resolveSectorDef(registry, nextSectorId);
  if (nextSectorDef.actIndex > prevSectorDef.actIndex) {
    for (const p of world.players) p.powerRetentionUsedThisAct = false;
  }

  initSectorTimeline(world, nextSectorId, nextIdx, registry);
  resetBossState(world);

  const centerX = divTrunc(PLAYFIELD_W_FX, 2);
  const isCoop = world.mode === 'coop' && world.players[1].active;
  const canonicalX = (pilot: 0 | 1): number =>
    isCoop ? (pilot === 0 ? centerX - COOP_REDEPLOY_SPREAD_FX : centerX + COOP_REDEPLOY_SPREAD_FX) : centerX;

  const redeployYFx = nextSectorDef.takeoffIntro?.startYFx ?? SECTOR_REDEPLOY_Y_FX;
  // D2 Co-op emergency redeploy + Victory Dance canonical bottom launch redeploy.
  for (const p of world.players) {
    if (!p.active) continue;
    p.chillTicks = 0;
    p.chillCdAccumBps = 0;
    if (p.status === 'SittingOut' || (stageClearedCleanly && p.status === 'Eliminated')) {
      p.status = 'Alive';
      p.lives = 1;
      p.shieldCharges = 0;
      p.iFrames = RESPAWN_IFRAMES_TICKS;
      p.x = canonicalX(p.pilot);
      p.y = redeployYFx;
      p.prevX = p.x;
      p.prevY = p.y;
    } else if (stageClearedCleanly && p.status === 'Alive') {
      // Canonical bottom launch redeploy `(135, 300)` 1P / `(111/159, 300)` 2P after Victory Dance fly-off.
      p.x = canonicalX(p.pilot);
      p.y = redeployYFx;
      p.prevX = p.x;
      p.prevY = p.y;
    }
  }

  if (isHadesBuildcraftWorld(world)) {
    if (stageClearedCleanly) {
      // Queue post-boss Hammer #1 / Hammer #2 / Sponsor Boon for the cleared stage (core or Classic pacing) ahead
      // of any missed mid-sector crates.
      world.retrofitOffer.pendingQueue.unshift(postBossDraftKindForSector(prevSectorIndex, classicCampaign));
    }
    if (world.retrofitOffer.pendingQueue.length > 0) {
      openQueuedDrafts(world, registry, stageClearedCleanly);
    }
  } else {
    openRetrofitOffer(world, registry);
  }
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
    for (const p of world.players) {
      p.prevX = p.x;
      p.prevY = p.y;
    }
    world.tick += 1;
    return;
  }

  // 1. Input edges & pilot timers (masked during deterministic runway takeoff intro).
  const takeoffLocked = world.timeline.takeoffTicksRemaining > 0;
  const { pressed, held } = stepInputAndTimers(
    world,
    takeoffLocked ? 0 : p1Input,
    takeoffLocked ? 0 : p2Input,
    registry,
  );
  // 2. Player movement.
  stepPlayerMovement(world, held);
  // 3. Timeline & spawns (boss trickle credit applies from the spawn tick on).
  const timelineRes: TimelineStepResult = stepTimeline(world, registry);
  if (timelineRes.shouldSpawnBoss !== null) spawnBoss(world, timelineRes.shouldSpawnBoss, registry);
  for (const p of world.players) creditCapacitor(world, p, CAPACITOR_TRICKLE_PER_TICK, 'trickle');
  // 4. Weapons & wingmen.
  stepWeaponsAndWingmen(world, held, registry);
  // 5. Shot / enemy / bullet motion and enemy + boss AI.
  // Track mid-sector retrofit_crate carriers (e.g. enemy_retrofit_zeppelin) across motion culling:
  // if one escapes off-screen unkilled, guarantee its `'boon'` draft in `pendingQueue` for post-boss clear.
  let crateCarriersBefore = 0;
  for (const e of world.pools.enemies) {
    if (e.active && e.bossPartId === null && e.guaranteedDrop === 'retrofit_crate') crateCarriersBefore += 1;
  }
  stepMotionAndEnemyAI(world, registry);
  if (crateCarriersBefore > 0) {
    let crateCarriersAfter = 0;
    for (const e of world.pools.enemies) {
      if (e.active && e.bossPartId === null && e.guaranteedDrop === 'retrofit_crate') crateCarriersAfter += 1;
    }
    const escaped = crateCarriersBefore - crateCarriersAfter;
    if (escaped > 0 && isHadesBuildcraftWorld(world)) {
      for (let k = 0; k < escaped; k++) queueDraft(world, 'boon');
    }
  }
  stepBossAI(world, registry);
  syncBoundBossBeams(world);
  // 6. Boss armor snapshot, then bombs & deathbombs.
  snapshotBossArmorAtTickStart(world);
  stepBombsAndDeathbombs(world, pressed, held, registry);
  // 7. Collisions, shatters & rescue beacons, then the dash counter ticks down so the
  //    swept segment test covered every one of the 10 dash ticks (no final-tick tunnelling).
  stepCollisionsShatterAndBeacons(world, registry);
  tickDashCounters(world);
  // 8. Graze ring.
  stepGrazeRing(world, registry);
  // 9. Player damage & kills, then boss outcome (passes 2 & 3).
  stepPlayerDamageAndKills(world, registry);
  settleBossOutcome(world, registry, opts?.alreadyUnlockedBlueprints ?? [], opts?.alreadyClearedBossIds ?? []);
  // 10. Pickups & economy.
  const econRes = stepPickupsAndEconomy(world, registry);
  if (isHadesBuildcraftWorld(world)) {
    for (let k = 0; k < econRes.missedCrates; k++) queueDraft(world, 'boon');
    for (let k = 0; k < econRes.queuedVictoryCrates; k++) queueDraft(world, 'boon');
    if (econRes.openRetrofit) {
      for (let k = 1; k < econRes.cratePickups; k++) queueDraft(world, 'boon');
      openRetrofitOffer(world, registry);
    }
  } else if (econRes.openRetrofit) {
    openRetrofitOffer(world, registry);
  }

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
      // Final death banks the sector's Salvage / XP / Fragments (a manual abort forfeits them).
      bankCurrentSectorRewards(world, 0, registry);
      world.phase = 'GameOver';
    }
  }

  if (world.phase === 'Playing' && timelineRes.sectorFinished) {
    // The active campaign order bounds the run (core 6 sectors, Classic 10 stages); Boss Practice uses its own cap.
    const effectiveMaxSectorIndex =
      opts?.maxSectorIndex ??
      (world.rules.kind === 'boss_practice'
        ? world.rules.maxSectorIndex
        : resolveCampaignOrder(registry, world.timeline.sectorId).length - 1);
    advanceSector(world, registry, effectiveMaxSectorIndex);
  }

  world.tick += 1;
}
