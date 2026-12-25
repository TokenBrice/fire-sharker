/**
 * Fire Sharker v0.7 — Local 2P Simultaneous Co-op Contract (Wave 3.2A migration of the v0.1b-G3 gate)
 * on the 2-sector fixture (`sec_1_emerald_foothills` → `sec_2_test_fixture`, `maxSectorIndex: 1`).
 *
 * One weapon-bound aircraft per pilot (`weapons`), per-pilot `combatStats` (never aliased), the
 * deterministic Refit Bay (`refitOffer`: DownedBeacon participates, SittingOut / Eliminated auto-confirm),
 * pure Score with zero Salvage / airframe / loadout fields, shared P icons on the [1, 2, 3, 4, 5] curve to
 * Lv 6, shared kill / medal Capacitor, individual graze, per-player lives & rescue beacons.
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { ENEMIES } from '@content/enemies';
import { SYSTEM_MODULES, type SystemModuleId } from '@content/systemModules';
import {
  BGM_BOSS_SECTOR,
  type CampaignSectorId,
  type ContentRegistry,
  type SectorDef,
  type WeaponId,
} from '@content/types';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import {
  BOMB_OVERFLOW_RATE_BPS,
  BOSS_RESERVED_SLOTS,
  CAPACITOR_GRAZE_BASE,
  CAPACITOR_MEDAL_BASE,
  CAPACITOR_TRICKLE_PER_TICK,
  COOP_BOSS_HP_SCALE_BPS,
  EXTEND_RAW_MEDAL_MILESTONES,
  MAX_CAPACITOR_BONUS_BPS,
  P_ICONS_FOR_NEXT_TIER,
  PLAYFIELD_W_FX,
  RESCUE_BEACON_FAST_TICKS,
  RESCUE_BEACON_FULL_TICKS,
  RESCUE_BEACON_TOUCH_R_FX,
  RESPAWN_IFRAMES_TICKS,
  SECTOR_CLEAR_GRACE_TICKS,
  BOSS_DEATH_HITSTOP_TICKS,
  SYSTEM_MODULE_PARAMS,
} from '@sim/constants';
import { divTrunc, fxFromInt, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { getEvents, type SimEvent } from '@sim/state/events';
import { allocEnemy, allocEnemyBullet, allocHazard, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { POWER_SURPLUS_SCORE, spawnPickup } from '@sim/systems/economy';
import { installPilotModules } from '@sim/systems/refitOffer';
import { applyDraftCommandToWorld, openSectorRefitOffer } from '@sim/systems/progression';
import { createV07WorldInit } from './bots/campaignBots';
import { SEC_2_TEST_FIXTURE_ID, TEST_CONTENT_HASH, TEST_CONTENT_REGISTRY, TEST_SECTOR_ORDER, createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixture                                                             */
/* ------------------------------------------------------------------ */

const MAX_SECTOR_INDEX = 1;
const SEED = 4242;
const CENTER_X_FX = divTrunc(PLAYFIELD_W_FX, 2);
const REDEPLOY_Y_FX = 76_800; // 300 px sector hand-off line
const BOSS_HARDPOINT_SCORE_BASE = 2_500;

type RunMode = 'solo' | 'coop';

/** Sector 1 with every scripted spawn removed (boss included) for fully controlled combat setups. */
const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: null,
  clearNoHitBonusScore: 0,
  clearXpReward: 0,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

const QUIET_REGISTRY: ContentRegistry = createTestRegistry({
  sectors: { ...TEST_CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
  sectorOrder: TEST_SECTOR_ORDER,
});

interface WorldOpts {
  readonly p1Weapon?: WeaponId;
  readonly p2Weapon?: WeaponId;
  readonly p1Modules?: readonly SystemModuleId[];
  readonly p2Modules?: readonly SystemModuleId[];
}

function makeWorld(mode: RunMode, sectorId: CampaignSectorId = 'sec_1_emerald_foothills', seed = SEED, opts: WorldOpts = {}): WorldState {
  const p1Weapon = opts.p1Weapon ?? 'wpn_spread';
  const init = createV07WorldInit({
    seed,
    sectorId,
    registry: TEST_CONTENT_REGISTRY,
    contentHash: TEST_CONTENT_HASH,
    weapons: [p1Weapon, mode === 'coop' ? (opts.p2Weapon ?? p1Weapon) : null],
    mode,
    maxSectorIndex: MAX_SECTOR_INDEX,
  });
  const world = createWorldState(init);
  if (opts.p1Modules !== undefined && opts.p1Modules.length > 0) installPilotModules(world.players[0], opts.p1Modules, TEST_CONTENT_REGISTRY);
  if (opts.p2Modules !== undefined && opts.p2Modules.length > 0) installPilotModules(world.players[1], opts.p2Modules, TEST_CONTENT_REGISTRY);
  return world;
}

function step(world: WorldState, registry: ContentRegistry, p1Input = 0, p2Input = 0): void {
  stepWorld(world, p1Input, p2Input, registry, { maxSectorIndex: MAX_SECTOR_INDEX });
}

function stepN(world: WorldState, registry: ContentRegistry, ticks: number, p1Input = 0, p2Input = 0): void {
  for (let t = 0; t < ticks; t++) step(world, registry, p1Input, p2Input);
}

/** Steps while holding i-frames on the listed pilots so scripted fire never disturbs a setup. */
function stepProtected(
  world: WorldState,
  registry: ContentRegistry,
  ticks: number,
  protect: readonly (0 | 1)[],
  p1Input = 0,
  p2Input = 0,
): void {
  for (let t = 0; t < ticks; t++) {
    for (const pilot of protect) {
      const p = world.players[pilot];
      if (p.status === 'Alive' && p.iFrames < 2) p.iFrames = 2;
    }
    step(world, registry, p1Input, p2Input);
  }
}

function tickEvents(world: WorldState): SimEvent[] {
  return getEvents(world.events).slice(0, world.events.count);
}

function eventTypes(world: WorldState): string[] {
  return tickEvents(world).map((e) => e.type);
}

/** Forces an unshielded, bomb-less pilot to take a core hit this tick. */
function forceUnshieldedHit(world: WorldState, registry: ContentRegistry, pilot: 0 | 1): void {
  const p = world.players[pilot];
  for (const b of world.pools.enemyBullets) b.active = false;
  p.shieldCharges = 0;
  p.bombs = 0;
  p.iFrames = 0;
  const index = allocEnemyBullet(world);
  const b = world.pools.enemyBullets[index]!;
  b.x = p.x;
  b.y = p.y;
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 512;
  b.damageSub = 100;
  b.maxAgeTicks = 600;
  b.grazeEligible = false;
  step(world, registry);
  expect(b.active, 'the forced hit is consumed').toBe(false);
}

function spawnStationaryEnemy(world: WorldState, dxPx: number, dyPx: number, hpSub: number, enemyId: 'enemy_scout_fighter' | null): EnemySlot {
  const p1 = world.players[0];
  const index = allocEnemy(world);
  const e = world.pools.enemies[index]!;
  e.enemyId = enemyId;
  e.layer = 'ground';
  e.path = 'straight';
  e.x = p1.x + fxFromInt(dxPx);
  e.y = p1.y - fxFromInt(dyPx);
  e.spawnX = e.x;
  e.spawnY = e.y;
  e.hpSub = hpSub;
  e.maxHpSub = hpSub;
  e.radiusFx = fxFromInt(8);
  e.attackTimers.length = 0;
  if (enemyId !== null) {
    e.capacitorValue = ENEMIES[enemyId].capacitorValue;
    e.scoreValue = ENEMIES[enemyId].bonusScore;
    e.score = ENEMIES[enemyId].score;
  }
  return e;
}

function spawnStationaryBullet(world: WorldState, pilot: 0 | 1, dxPx: number, dyPx: number): number {
  const p = world.players[pilot];
  const index = allocEnemyBullet(world);
  const b = world.pools.enemyBullets[index]!;
  b.x = p.x + fxFromInt(dxPx);
  b.y = p.y - fxFromInt(dyPx);
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 384;
  b.damageSub = 100;
  b.maxAgeTicks = 10_000;
  b.grazeEligible = true;
  return index;
}

/** Everything that feeds the capacitor: gauge units plus fragments routed past a full shield. */
function credit(p: PlayerState): number {
  return p.capacitorGauge + p.bombFragmentGauge;
}

function bossSegmentIndex(registry: ContentRegistry): number {
  const index = registry.sectors.sec_1_emerald_foothills.segments.findIndex((s) => s.kind === 'boss');
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

function bossPartMaxHpSum(world: WorldState): number {
  let total = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = world.pools.enemies[i]!;
    if (slot.active && slot.bossPartId !== null) total += slot.maxHpSub;
  }
  return total;
}

function flankEscorts(world: WorldState): EnemySlot[] {
  return world.pools.enemies.filter((e) => e.active && e.isBossAdd && e.enemyId === 'enemy_flank_interceptor');
}

function activeBossBullets(world: WorldState): number {
  let count = 0;
  for (const b of world.pools.enemyBullets) if (b.active && b.isBoss) count += 1;
  return count;
}

function activeBullets(world: WorldState): number {
  let count = 0;
  for (const b of world.pools.enemyBullets) if (b.active) count += 1;
  return count;
}

/** Pure-Score structural guard: the authoritative state carries no Salvage / airframe / loadout / retrofit key. */
function collectKeys(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out);
    return out;
  }
  if (value === null || typeof value !== 'object') return out;
  for (const [key, item] of Object.entries(value)) {
    out.push(key);
    collectKeys(item, out);
  }
  return out;
}

function expectPureScoreWorld(world: WorldState): void {
  const keys = collectKeys({ rules: world.rules, players: world.players, boss: world.boss, timeline: world.timeline, economy: world.economy, refitOffer: world.refitOffer });
  expect(keys.filter((key) => /salvage|blueprint|chassis_|airframe|loadout|retrofit|fragmentprogress|pProgress/i.test(key))).toEqual([]);
  expect(Object.keys(world.economy.bankedRewards).sort()).toEqual(['clearedBossIds', 'reachedBossIds', 'trueClear']);
}

/* ------------------------------------------------------------------ */
/* 0. v0.7 shape: weapons, combatStats, pure Score                     */
/* ------------------------------------------------------------------ */

describe('v0.7 Co-op Gate — weapon-bound launch, per-pilot combatStats, pure Score', () => {
  it('launches one weapon-bound aircraft per pilot with independent combatStats (never aliased between P1 and P2)', () => {
    const world = makeWorld('coop', 'sec_1_emerald_foothills', SEED, { p1Weapon: 'wpn_spread', p2Weapon: 'wpn_flame' });
    const p1 = world.players[0];
    const p2 = world.players[1];
    expect(p1.weaponId).toBe('wpn_spread');
    expect(p2.weaponId).toBe('wpn_flame');
    expect(p1.combatStats).not.toBe(p2.combatStats);
    expect(p1.combatStats.hitboxRadiusFx).toBe(WEAPON_PLANES.wpn_spread.hitboxRadiusFx);
    expect(p2.combatStats.hitboxRadiusFx).toBe(WEAPON_PLANES.wpn_flame.hitboxRadiusFx);
    expect(p1.combatStats.maxShieldCharges).toBe(1);
    expect(p2.combatStats.maxShieldCharges).toBe(2);
    expect(p1.shieldCharges).toBe(1);
    expect(p2.shieldCharges).toBe(2);
    expect(p1.upgradeMask).toBe(0);
    expect(p1.modules).toEqual([]);
    expect(p1.moduleMask).toBe(0);
    expect(p1.moduleRerollsRemaining).toBe(1);
    expect(p2.moduleRerollsRemaining).toBe(1);
    // Installing a module on P1 (Heavy Plating: +1 empty shield slot, −10 % speed) re-derives only P1's stats.
    installPilotModules(p1, ['sys_hull_heavy_plating'], TEST_CONTENT_REGISTRY);
    expect(p1.combatStats.maxShieldCharges).toBe(2);
    expect(p1.combatStats.moveSpeedFx).toBe(706);
    expect(p2.combatStats.moveSpeedFx).toBe(WEAPON_PLANES.wpn_flame.moveSpeedFx & ~1);
    expect(p1.moduleMask).toBe(1 << SYSTEM_MODULES.sys_hull_heavy_plating.ordinal);
    expectPureScoreWorld(world);
  });

  it('solo launches P2 inactive / SittingOut; both pilots keep lives = 3 and an exact 50% Focus speed', () => {
    const solo = makeWorld('solo');
    expect(solo.players[1].active).toBe(false);
    expect(solo.players[1].status).toBe('SittingOut');
    for (const p of solo.players) expect(p.lives).toBe(3);
    const coop = makeWorld('coop');
    expect(coop.players[1].active).toBe(true);
    for (const p of coop.players) {
      expect(p.lives).toBe(3);
      expect(p.combatStats.focusSpeedFx).toBe(p.combatStats.moveSpeedFx >> 1);
    }
  });
});

/* ------------------------------------------------------------------ */
/* 1. No friendly fire / no player-player collision                    */
/* ------------------------------------------------------------------ */

describe('v0.1b-G3 Co-op Gate — no friendly fire, no player-player collision', () => {
  it('P1 & P2 overlap and fire through each other safely', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    expect(p2.active).toBe(true);
    expect(RESCUE_BEACON_TOUCH_R_FX).toBe(20 * 256);
    // P2 sits 30 px below P1 so its upward shots must pass through P1's ship.
    p2.x = p1.x;
    p2.y = p1.y + fxFromInt(30);
    spawnStationaryEnemy(world, 0, 80, 2_000_000_000, null);
    const forbidden = ['player_death', 'shield_shatter', 'rescue_beacon_spawned', 'deathbomb_save', 'bomb_detonated'];
    const hits: [number, number] = [0, 0];
    for (let t = 0; t < 240; t++) {
      if (t === 120) {
        p2.x = p1.x;
        p2.y = p1.y;
      }
      step(world, QUIET_REGISTRY, INPUT_BIT.FIRE, INPUT_BIT.FIRE);
      for (const type of forbidden) expect(eventTypes(world)).not.toContain(type);
      for (const e of tickEvents(world)) if (e.type === 'enemy_hit') hits[e.pilot] += 1;
    }
    expect(hits[0]).toBeGreaterThan(0);
    expect(hits[1]).toBeGreaterThan(0);
    for (const p of world.players) {
      expect(p.status).toBe('Alive');
      expect(p.lives).toBe(3);
      expect(p.shieldCharges).toBe(p.combatStats.maxShieldCharges);
      expect(p.iFrames).toBe(0);
      expect(p.stats.deaths).toBe(0);
      expect(p.stats.shatters).toBe(0);
    }
    // No push-apart: the two ships still share one position.
    expect(p2.x).toBe(p1.x);
    expect(p2.y).toBe(p1.y);
    expect(world.phase).toBe('Playing');
  });
});

/* ------------------------------------------------------------------ */
/* 2. Per-player lives & rescue beacon                                 */
/* ------------------------------------------------------------------ */

describe('v0.1b-G3 Co-op Gate — per-player lives & rescue beacon', () => {
  it('an unshielded P2 death costs only P2 a life and opens a 240t beacon; untouched expiry preserves Lv & P icons (zero hit-loss)', () => {
    expect(RESCUE_BEACON_FULL_TICKS).toBe(240);
    expect(RESPAWN_IFRAMES_TICKS).toBe(120);
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p2.weaponLevel = 3;
    p2.pIconsInTier = 2;
    const p1Lives = p1.lives;
    const p1Shield = p1.shieldCharges;

    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p2.lives).toBe(2);
    expect(p2.status).toBe('DownedBeacon');
    expect(p2.beacon).toMatchObject({ active: true, remainingTicks: 240, touchedByPartner: false, preDeathLevel: 3, preDeathPIcons: 2, interveningPIcons: 0 });
    expect(p2.beacon.x).toBe(p2.x);
    expect(p2.beacon.y).toBe(p2.y);
    expect(eventTypes(world)).toContain('rescue_beacon_spawned');
    expect(eventTypes(world)).toContain('player_death');
    expect(p1.lives).toBe(p1Lives);
    expect(p1.shieldCharges).toBe(p1Shield);
    expect(p1.status).toBe('Alive');
    expect(world.phase).toBe('Playing');

    stepN(world, QUIET_REGISTRY, RESCUE_BEACON_FULL_TICKS - 1);
    expect(p2.status).toBe('DownedBeacon');
    expect(p2.beacon.remainingTicks).toBe(1);

    step(world, QUIET_REGISTRY); // tick 240: untouched expiry
    expect(p2.status).toBe('Alive');
    expect(p2.beacon.active).toBe(false);
    expect(p2.weaponLevel).toBe(3); // zero hit/death power loss
    expect(p2.pIconsInTier).toBe(2);
    expect(p2.shieldCharges).toBe(0);
    expect(p2.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(p2.lives).toBe(2);
    expect(p2.bombs).toBe(0); // bombs untouched by the death (zeroed by the forced-hit fixture)
    expect(eventTypes(world)).toContain('player_respawn');
    expect(tickEvents(world).find((e) => e.type === 'weapon_level_down')).toBeUndefined();

    stepN(world, QUIET_REGISTRY, 300);
    expect(p2.weaponLevel).toBe(3);
    expect(p2.pIconsInTier).toBe(2);
    expect(p2.lives).toBe(2);
    expect(p2.shieldCharges).toBe(0); // no free shield
    expect(p1.lives).toBe(3);
  });

  it('a partner touch before expiry snaps the timer to <= 60t and redeploys with the pre-death tier plus shared P icons', () => {
    expect(RESCUE_BEACON_FAST_TICKS).toBe(60);
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p2.weaponLevel = 3;
    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p2.status).toBe('DownedBeacon');

    // Two shared P icons collected by P1 while P2 is downed ([1, 2, 3, 4, 5] curve):
    // Icon #1 levels P1 Lv1->Lv2 (2t hit-stop); icon #2 advances P1 to Lv2+ (1 icon toward Lv 3).
    // P2 banks both icons on the beacon while downed.
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(p1.weaponLevel).toBe(2);
    expect(p1.pIconsInTier).toBe(0);
    expect(world.hitStopTicks).toBe(2);
    expect(p2.beacon.interveningPIcons).toBe(1);
    expect(p2.weaponLevel).toBe(3);
    expect(p2.status).toBe('DownedBeacon');
    // Drain the 2-tick level-up hit-stop before catching the 2nd icon.
    stepN(world, QUIET_REGISTRY, 2);
    expect(world.hitStopTicks).toBe(0);

    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(p1.weaponLevel).toBe(2);
    expect(p1.pIconsInTier).toBe(1);
    expect(world.hitStopTicks).toBe(0);
    expect(p2.beacon.interveningPIcons).toBe(2);
    expect(p2.weaponLevel).toBe(3);
    expect(p2.status).toBe('DownedBeacon');

    // P1 flies within the 20 px touch radius.
    p1.x = p2.beacon.x;
    p1.y = p2.beacon.y;
    step(world, QUIET_REGISTRY);
    expect(p2.beacon.touchedByPartner).toBe(true);
    expect(p2.beacon.remainingTicks).toBeLessThanOrEqual(RESCUE_BEACON_FAST_TICKS);
    expect(eventTypes(world)).toContain('rescue_beacon_touched');

    let ticks = 0;
    while (p2.status === 'DownedBeacon' && ticks < RESCUE_BEACON_FAST_TICKS + 2) {
      step(world, QUIET_REGISTRY);
      ticks += 1;
    }
    expect(p2.status).toBe('Alive');
    expect(ticks).toBeLessThanOrEqual(RESCUE_BEACON_FAST_TICKS + 1);
    expect(p2.weaponLevel).toBe(3); // tier preserved (2 banked icons < 3 needed for Lv 4)
    expect(p2.pIconsInTier).toBe(2); // pre-death 0 + 2 intervening icons
    expect(tickEvents(world).filter((e) => e.type === 'power_pickup')).toHaveLength(1); // coalesced single callout
    expect(tickEvents(world).filter((e) => e.type === 'weapon_level_up')).toHaveLength(0);
    expect(p2.shieldCharges).toBe(0);
    expect(p2.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(p2.lives).toBe(2);
    expect(p1.lives).toBe(3);
  });

  it('a touch on the final tick (remainingTicks === 1) still counts', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p2.weaponLevel = 3;
    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    stepN(world, QUIET_REGISTRY, RESCUE_BEACON_FULL_TICKS - 1);
    expect(p2.beacon.remainingTicks).toBe(1);
    p1.x = p2.beacon.x;
    p1.y = p2.beacon.y;
    step(world, QUIET_REGISTRY); // touch and expiry land on the same tick
    expect(p2.beacon.touchedByPartner).toBe(true);
    expect(p2.beacon.active).toBe(false);
    expect(p2.status).toBe('Alive');
    expect(p2.weaponLevel).toBe(3);
    expect(p2.shieldCharges).toBe(0);
    expect(p2.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(eventTypes(world)).toContain('rescue_beacon_touched');
    expect(eventTypes(world)).toContain('player_respawn');
  });

  it('a DownedBeacon pilot participates in the Refit Bay (picks its own cards, never stalls P1) and keeps banking P icons until redeploy', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p2.status).toBe('DownedBeacon');

    world.refitOffer.deferredCrateCount = 1;
    expect(openSectorRefitOffer(world, QUIET_REGISTRY, 0)).toBe(true);
    expect(world.phase).toBe('RefitOffer');
    expect(world.refitOffer.active).toBe(true);
    expect(world.refitOffer.pilots[1].slotQueue).toEqual(['overhaul', 'crate_module']);
    expect(world.refitOffer.pilots[1].overhaulOptions).toHaveLength(3);
    expect(world.refitOffer.pilots[0].slotQueue).toEqual(['overhaul', 'crate_module']);
    expect(p2.status).toBe('DownedBeacon');
    expect(p2.beacon.active).toBe(true);
    expect(p2.beacon.remainingTicks).toBe(RESCUE_BEACON_FULL_TICKS); // the bay opens on the death tick itself: untouched, not yet fast
    // P1 resolves both steps; the bay stays open because P2 (downed) still has slots to resolve.
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, QUIET_REGISTRY)).toBe(true);
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, QUIET_REGISTRY)).toBe(true);
    expect(world.refitOffer.active).toBe(true);
    expect(world.phase).toBe('RefitOffer');
    expect(p1.upgradeMask).not.toBe(0);
    expect(p1.modules).toHaveLength(1);
    // The downed pilot picks its own cards.
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 1, action: 'reroll' }, QUIET_REGISTRY)).toBe(false); // reroll on an Overhaul step is invalid
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 1, action: 'pick_0' }, QUIET_REGISTRY)).toBe(true);
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 1, action: 'pick_0' }, QUIET_REGISTRY)).toBe(true);
    expect(world.refitOffer.active).toBe(false);
    expect(world.phase).toBe('Playing');
    expect(p2.upgradeMask).not.toBe(0);
    expect(p2.modules).toHaveLength(1);
    expect(p2.status).toBe('DownedBeacon');
    // A benched pilot, by contrast, auto-confirms with an empty queue (see the sit-out section).

    // P icons caught by P1 while P2 is downed keep banking on the beacon (1 P levels P1 Lv 1 -> Lv 2, not surplus).
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(p1.weaponLevel).toBe(2);
    expect(p1.pIconsInTier).toBe(0);
    expect(p2.beacon.interveningPIcons).toBe(1);
    expect(p2.status).toBe('DownedBeacon');
  });
});

/* ------------------------------------------------------------------ */
/* 3. 0-life sit-out → Sector 2 emergency redeploy                     */
/* ------------------------------------------------------------------ */

describe('sector hand-off with a pilot still down', () => {
  /** Runs the last tick of the post-boss grace, so this step hands the sector over. */
  function finishSector(world: WorldState, p1Input = 0): void {
    world.boss.bossId = 'boss_s1_colossus';
    world.boss.defeated = true;
    world.timeline.sectorClearInvuln = true;
    world.timeline.sectorClearGraceTicks = 1;
    step(world, TEST_CONTENT_REGISTRY, p1Input);
    expect(world.timeline.sectorIndex).toBe(1);
  }

  it('DownedBeacon: P2 redeploys on the formation spot with the banked P icons replayed and no life lost twice', () => {
    const world = makeWorld('coop');
    const p2 = world.players[1];
    p2.weaponLevel = 2; // 2 icons to Lv 3
    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p2.status).toBe('DownedBeacon');
    const lives = p2.lives;
    p2.beacon.interveningPIcons = 3;
    p2.beacon.interveningPaidPIcons = 1;
    finishSector(world);
    expect([p2.status, p2.beacon.active, p2.lives]).toEqual(['Alive', false, lives]);
    expect([p2.x, p2.y, p2.prevX, p2.prevY]).toEqual([CENTER_X_FX + 6_144, REDEPLOY_Y_FX, CENTER_X_FX + 6_144, REDEPLOY_Y_FX]);
    expect([p2.weaponLevel, p2.pIconsInTier]).toEqual([3, 1]);
    expect([p2.beacon.interveningPIcons, p2.beacon.interveningPaidPIcons]).toEqual([0, 0]);
    expect(p2.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(world.hitStopTicks).toBe(0); // the replayed level-up never freezes the new sector
  });

  it('DownedBeacon: only unpaid icons past Lv 6 pay surplus Score at the hand-off', () => {
    const surplus = (paid: number): number => {
      const world = makeWorld('coop');
      const p2 = world.players[1];
      p2.weaponLevel = 6;
      forceUnshieldedHit(world, QUIET_REGISTRY, 1);
      p2.beacon.interveningPIcons = 2;
      p2.beacon.interveningPaidPIcons = paid;
      finishSector(world);
      return world.economy.score;
    };
    expect(surplus(1) - surplus(2)).toBe(POWER_SURPLUS_SCORE);
    expect(surplus(0) - surplus(2)).toBe(2 * POWER_SURPLUS_SCORE);
  });

  it('PendingDeathbomb: the window closes with the sector and costs neither a life nor a bomb', () => {
    const world = makeWorld('coop');
    const p2 = world.players[1];
    p2.status = 'PendingDeathbomb';
    p2.deathbombWindowTicks = 3;
    p2.bombs = 1;
    const lives = p2.lives;
    finishSector(world);
    expect([p2.status, p2.deathbombWindowTicks, p2.lives, p2.bombs]).toEqual(['Alive', 0, lives, 1]);
    expect([p2.x, p2.y]).toEqual([CENTER_X_FX + 6_144, REDEPLOY_Y_FX]);
  });

  it('a held bomb, the slow fields of the last tick and wind never reach the next sector', () => {
    const world = makeWorld('coop', 'sec_1_emerald_foothills', SEED, { p1Modules: ['sys_active_stasis'] });
    const p1 = world.players[0];
    p1.stasisActive = true;
    p1.stasisGauge = 500;
    p1.prevInputMask = INPUT_BIT.BOMB;
    p1.bombHolding = true;
    p1.bombHoldTicks = 9;
    world.stageWindForceFx = 300;
    finishSector(world, INPUT_BIT.BOMB);
    expect([p1.bombHolding, p1.bombHoldTicks, p1.hitStopLatchedInputMask]).toEqual([false, 0, 0]);
    expect([world.hitStopTicks, world.stageWindForceFx, world.slowFields.filter((f) => f.active).length]).toEqual([0, 0, 0]);
  });
});

describe('rescue beacon in the S10 trench', () => {
  it('is pushed out of the walls into the open corridor', () => {
    const world = makeWorld('coop');
    const p2 = world.players[1];
    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p2.status).toBe('DownedBeacon');
    p2.beacon.x = fxFromInt(12);
    const half = fxFromInt(37);
    for (const side of [-1, 1]) {
      const wall = world.pools.hazards[allocHazard(world)]!;
      Object.assign(wall, {
        kind: 'trench_wall', shape: 'rect', budgetRemainingSub: side, x: side < 0 ? half : PLAYFIELD_W_FX - half, y: fxFromInt(180),
        halfWFx: half, halfHFx: fxFromInt(360), remainingTicks: 1_000, maxTicks: 1_000, telegraphTicks: 500, damageSub: 999_999,
      });
    }
    step(world, QUIET_REGISTRY);
    expect(p2.beacon.x).toBeGreaterThan(2 * half);
    expect(p2.beacon.x).toBeLessThan(CENTER_X_FX);
  });
});

describe('v0.1b-G3 Co-op Gate — 0-life sit-out and Sector 2 emergency redeploy', () => {
  it('a 0-life P2 sits out while the sortie continues, auto-confirms in Refit Bays with an empty slotQueue, and redeploys into Sector 2', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    const bossDef = BOSSES.boss_s1_colossus;
    // Jump straight to the Sector 1 boss so the hand-off is driven by a real boss defeat.
    world.timeline.segmentIndex = bossSegmentIndex(TEST_CONTENT_REGISTRY);
    world.timeline.segmentTick = 0;
    step(world, TEST_CONTENT_REGISTRY);
    expect(world.boss.active).toBe(true);
    expect(world.boss.bossId).toBe('boss_s1_colossus');

    // P2 burns all three lives; the first two deaths redeploy through untouched beacons.
    for (let death = 1; death <= 3; death++) {
      forceUnshieldedHit(world, TEST_CONTENT_REGISTRY, 1);
      expect(p2.lives).toBe(3 - death);
      if (death < 3) {
        expect(p2.status).toBe('DownedBeacon');
        stepProtected(world, TEST_CONTENT_REGISTRY, RESCUE_BEACON_FULL_TICKS, [0]);
        expect(p2.status).toBe('Alive');
      }
    }
    expect(p2.status).toBe('SittingOut');
    expect(p2.lives).toBe(0);
    expect(p1.status).toBe('Alive');
    expect(p1.lives).toBe(3);
    expect(world.phase).toBe('Playing'); // the sortie continues while P1 lives
    stepProtected(world, TEST_CONTENT_REGISTRY, 30, [0]);
    expect(world.phase).toBe('Playing');

    // A Refit Bay while P2 sits out must never deadlock: P2 auto-confirms with an empty queue.
    world.refitOffer.deferredCrateCount = 1;
    expect(openSectorRefitOffer(world, TEST_CONTENT_REGISTRY, 0)).toBe(true);
    expect(world.phase).toBe('RefitOffer');
    expect(world.refitOffer.active).toBe(true);
    expect(world.refitOffer.pilots[1].slotQueue).toEqual([]);
    expect(world.refitOffer.pilots[1].slotIndex).toBe(0);
    expect(world.refitOffer.pilots[1].overhaulOptions).toEqual([]);
    expect(world.refitOffer.pilots[0].slotQueue).toEqual(['overhaul', 'crate_module']);
    expect(world.refitOffer.pilots[0].overhaulOptions).toHaveLength(3);
    expect(eventTypes(world)).toContain('retrofit_offer_opened');
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, TEST_CONTENT_REGISTRY)).toBe(true);
    // P1 still owes the Module step; P2 was never waited on.
    expect(world.refitOffer.active).toBe(true);
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, TEST_CONTENT_REGISTRY)).toBe(true);
    expect(world.refitOffer.active).toBe(false);
    expect(world.phase).toBe('Playing');
    expect(p1.upgradeMask).not.toBe(0);
    expect(p1.modules).toHaveLength(1);
    const p1UpgradeMask = p1.upgradeMask;
    const p1Modules = [...p1.modules];
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 1, action: 'pick_0' }, TEST_CONTENT_REGISTRY)).toBe(false); // benched: zero dispatch

    // P1 clears Sector 1 by fully dismantling the Colossus (staged: Phase 1 plows -> Phase 2 tender -> kill).
    p1.weaponLevel = 3;
    p1.shieldCharges = p1.combatStats.maxShieldCharges;
    p1.bombs = p1.combatStats.maxBombs;
    const scoreBeforeDefeat = world.economy.score;
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = world.pools.enemies[i]!;
      if (!slot.active || slot.bossPartId === null) continue;
      if (slot.uid === world.boss.coreUid) slot.hpSub = Math.floor(slot.maxHpSub * 0.5);
      else slot.hpSub = 0;
    }
    stepProtected(world, TEST_CONTENT_REGISTRY, 1, [0]);
    world.hitStopTicks = 0; // clear Phase-1 part-break hit-stop before finishing Phase-2 tender + core
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = world.pools.enemies[i]!;
      if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
    }
    stepProtected(world, TEST_CONTENT_REGISTRY, 1, [0]);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.fullDismantled).toBe(true);
    expect(world.phase).toBe('Playing'); // still not a loss while P2 sits out
    const turretCount = bossDef.parts.filter((part) => part.role === 'turret').length;
    const expectedScore = turretCount * (BOSS_HARDPOINT_SCORE_BASE + 4) + bossDef.scoreReward + bossDef.fullDismantleBonusScore;
    expect(world.economy.score - scoreBeforeDefeat).toBe(expectedScore);
    // Full Dismantle team credit: +1 Module reroll for the eligible pilot only.
    expect(p1.moduleRerollsRemaining).toBe(2);
    expect(p2.moduleRerollsRemaining).toBe(1);
    expectPureScoreWorld(world);

    // v0.8 D6: the boss-death hit-stop freezes the world before the clear grace runs down.
    stepProtected(world, TEST_CONTENT_REGISTRY, BOSS_DEATH_HITSTOP_TICKS + SECTOR_CLEAR_GRACE_TICKS, [0]);
    expect(world.timeline.sectorId).toBe(SEC_2_TEST_FIXTURE_ID);
    expect(world.timeline.sectorIndex).toBe(1);
    expect(world.boss.active).toBe(false);
    // Emergency redeploy: P2 is back at canonical 2P formation X (159 px = CENTER_X + 24 px) with 1 life and no shield.
    expect(p2.status).toBe('Alive');
    expect(p2.active).toBe(true);
    expect(p2.lives).toBe(1);
    expect(p2.shieldCharges).toBe(0);
    expect(p2.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(p2.x).toBe(CENTER_X_FX + 6_144);
    expect(p2.y).toBe(REDEPLOY_Y_FX);
    // P1 keeps everything they carried into the hand-off.
    expect(p1.status).toBe('Alive');
    expect(p1.lives).toBe(3);
    expect(p1.weaponLevel).toBe(3);
    expect(p1.shieldCharges).toBe(p1.combatStats.maxShieldCharges);
    expect(p1.bombs).toBe(p1.combatStats.maxBombs);
    // Core V2 (D-083): the Full Dismantle above auto-granted the S1 Trophy Boon (Iron Grit, `upgradeMask` bit 9).
    expect(p1.upgradeMask).toBe(p1UpgradeMask | (1 << 9));
    expect(p1.modules).toEqual(p1Modules);
    // Pure Score is never banked / converted at a hand-off; the clear is recorded for the profile.
    expect(world.economy.score).toBe(scoreBeforeDefeat + expectedScore);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual(['boss_s1_colossus']);
    expect(world.economy.bankedRewards.reachedBossIds).toEqual(['boss_s1_colossus']);
    // The hand-off opens a fresh combined Refit Bay for both pilots (Overhaul → Module).
    expect(world.phase).toBe('RefitOffer');
    expect(world.refitOffer.pilots.map((st) => st.slotQueue.length > 0 && st.slotIndex === 0)).toEqual([true, true]);

    // Both pilots pick through the Overhaul step, clear the Sector 2 fixture and reach Victory on the 2-sector run.
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, TEST_CONTENT_REGISTRY)).toBe(true);
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 1, action: 'pick_0' }, TEST_CONTENT_REGISTRY)).toBe(true);
    expect(world.refitOffer.active).toBe(false);
    expect(world.phase).toBe('Playing');
    expect(p1.modules).toHaveLength(1);
    expect(p2.modules).toHaveLength(0);
    for (let t = 0; t < 1_000 && world.phase === 'Playing'; t++) stepProtected(world, TEST_CONTENT_REGISTRY, 1, [0, 1]);
    expect(world.phase).toBe('Victory');
    expect(world.timeline.sectorId).toBe(SEC_2_TEST_FIXTURE_ID);
    expect(p2.status).toBe('Alive');
    expect(p2.lives).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* 4. Simultaneous double-down ends the sortie                         */
/* ------------------------------------------------------------------ */

describe('v0.1b-G3 Co-op Gate — simultaneous double-down', () => {
  function armBothUnshielded(world: WorldState): void {
    for (const pilot of [0, 1] as const) {
      const p = world.players[pilot];
      p.shieldCharges = 0;
      p.bombs = 0;
      p.iFrames = 0;
      spawnStationaryBullet(world, pilot, 0, 0);
    }
  }

  it('when neither pilot is active or holds a funded redeploy the sortie ends on that same tick', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p1.lives = 1;
    p2.lives = 1;
    armBothUnshielded(world);
    const tickBefore = world.tick;
    step(world, QUIET_REGISTRY);
    expect(world.tick).toBe(tickBefore + 1);
    expect(p1.status).toBe('SittingOut');
    expect(p2.status).toBe('SittingOut');
    expect(p1.lives).toBe(0);
    expect(p2.lives).toBe(0);
    expect(world.phase).toBe('GameOver');
    // GameOver freezes the world.
    step(world, QUIET_REGISTRY);
    expect(world.tick).toBe(tickBefore + 1);
  });

  it('a funded beacon keeps the sortie alive: P2 SittingOut + P1 DownedBeacon is not a loss', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p2.lives = 0;
    p2.status = 'SittingOut';
    p1.lives = 2;
    forceUnshieldedHit(world, QUIET_REGISTRY, 0);
    expect(p1.status).toBe('DownedBeacon');
    expect(p1.lives).toBe(1);
    expect(world.phase).toBe('Playing');
    stepN(world, QUIET_REGISTRY, RESCUE_BEACON_FULL_TICKS);
    expect(p1.status).toBe('Alive');
    expect(p1.lives).toBe(1);
    expect(world.phase).toBe('Playing');
  });

  it('a beacon rescue cannot resume a dash interrupted by death', () => {
    const world = makeWorld('coop', undefined, SEED, { p2Modules: ['sys_active_afterburner'] });
    const p = world.players[1];
    step(world, QUIET_REGISTRY, 0, INPUT_BIT.ACTIVE | INPUT_BIT.LEFT | INPUT_BIT.UP);
    expect(p.dashTicksRemaining).toBeGreaterThan(0);
    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p.status).toBe('DownedBeacon');
    expect([p.dashTicksRemaining, p.dashVx, p.dashVy]).toEqual([0, 0, 0]);
    world.players[0].x = p.beacon.x;
    world.players[0].y = p.beacon.y;
    step(world, QUIET_REGISTRY);
    expect(p.beacon.touchedByPartner).toBe(true);
    stepN(world, QUIET_REGISTRY, p.beacon.remainingTicks);
    expect(p.status).toBe('Alive');
    const position = [p.x, p.y];
    step(world, QUIET_REGISTRY);
    expect([p.x, p.y]).toEqual(position);
  });

  it('sector hand-off cancels dash velocity and resets boss state while retaining the cooldown', () => {
    const world = makeWorld('coop', undefined, SEED, { p1Modules: ['sys_active_afterburner'] });
    const p = world.players[0];
    step(world, QUIET_REGISTRY, INPUT_BIT.ACTIVE | INPUT_BIT.RIGHT | INPUT_BIT.UP);
    expect(p.dashTicksRemaining).toBeGreaterThan(0);
    const cooldown = p.activeCooldownTicks;
    world.boss.trailXFx[0] = 5;
    world.boss.attackTimers.push(32);
    world.timeline.sectorClearInvuln = true;
    world.timeline.sectorClearGraceTicks = 1;
    step(world, QUIET_REGISTRY);
    expect(world.timeline.sectorIndex).toBe(1);
    expect(world.boss).toEqual(makeWorld('coop').boss);
    expect([p.dashTicksRemaining, p.dashVx, p.dashVy, p.activeCooldownTicks]).toEqual([0, 0, 0, cooldown - 1]);
  });

  it('banks a drifting crate through victory grace while both pilots await rescue', () => {
    const world = makeWorld('coop');
    armBothUnshielded(world);
    step(world, QUIET_REGISTRY);
    expect(world.players.every((p) => p.status === 'DownedBeacon')).toBe(true);
    spawnPickup(world, 'retrofit_crate', CENTER_X_FX, fxFromInt(376), 0);
    world.boss.defeated = true;
    world.boss.bossId = 'boss_s1_colossus';
    world.timeline.sectorClearInvuln = true;
    world.timeline.sectorClearGraceTicks = 2;
    stepN(world, TEST_CONTENT_REGISTRY, 2);
    expect(world.phase).toBe('RefitOffer');
    for (const pilot of world.refitOffer.pilots) expect(pilot.slotQueue).toContain('crate_module');
  });

  it('both pilots downed to beacons in the same tick is a funded redeploy, not a loss', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    armBothUnshielded(world);
    step(world, QUIET_REGISTRY);
    expect(p1.status).toBe('DownedBeacon');
    expect(p2.status).toBe('DownedBeacon');
    expect(p1.lives).toBe(2);
    expect(p2.lives).toBe(2);
    expect(world.phase).toBe('Playing');
    stepN(world, QUIET_REGISTRY, RESCUE_BEACON_FULL_TICKS);
    expect(p1.status).toBe('Alive');
    expect(p2.status).toBe('Alive');
    expect(world.phase).toBe('Playing');
  });
});

/* ------------------------------------------------------------------ */
/* 5. Shared P, shared kill/medal capacitor, individual graze          */
/* ------------------------------------------------------------------ */

describe('v0.1b-G3 Co-op Gate — shared P, shared capacitor, individual graze', () => {
  it('one P icon advances BOTH pilots along the ramping [1, 2, 3, 4, 5] curve (15 total to the Lv 6 cap) with deterministic hit-stop and events', () => {
    expect(P_ICONS_FOR_NEXT_TIER).toEqual([1, 2, 3, 4, 5]);
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    expect(world.rules.maxWeaponLevel).toBe(6);
    // Expected [level, pIconsInTier, hitStopTicks, eventType] after each of 15 icons from Lv 1 -> Lv 6 MAX.
    const steps: readonly (readonly [number, number, number, 'weapon_level_up' | 'power_pickup'])[] = [
      [2, 0, 2, 'weapon_level_up'], // #1:  Lv 1 -> Lv 2 (1 icon)
      [2, 1, 0, 'power_pickup'],    // #2:  Lv 2+
      [3, 0, 2, 'weapon_level_up'], // #3:  Lv 2 -> Lv 3 (2 icons)
      [3, 1, 0, 'power_pickup'],    // #4:  Lv 3+
      [3, 2, 0, 'power_pickup'],    // #5:  Lv 3++
      [4, 0, 2, 'weapon_level_up'], // #6:  Lv 3 -> Lv 4 (3 icons)
      [4, 1, 0, 'power_pickup'],    // #7:  Lv 4+
      [4, 2, 0, 'power_pickup'],    // #8:  Lv 4++
      [4, 3, 0, 'power_pickup'],    // #9:  Lv 4+++
      [5, 0, 2, 'weapon_level_up'], // #10: Lv 4 -> Lv 5 (4 icons)
      [5, 1, 0, 'power_pickup'],    // #11: Lv 5+
      [5, 2, 0, 'power_pickup'],    // #12: Lv 5++
      [5, 3, 0, 'power_pickup'],    // #13: Lv 5+++
      [5, 4, 0, 'power_pickup'],    // #14: Lv 5++++
      [6, 0, 4, 'weapon_level_up'], // #15: Lv 5 -> Lv 6 MAX (5 icons, 4t hit-stop)
    ];
    for (const [expLv, expIcons, expHitStop, expEv] of steps) {
      while (world.hitStopTicks > 0) step(world, QUIET_REGISTRY);
      spawnPickup(world, 'power', p1.x, p1.y, 0);
      step(world, QUIET_REGISTRY);
      expect(p1.weaponLevel).toBe(expLv);
      expect(p2.weaponLevel).toBe(expLv);
      expect(p1.pIconsInTier).toBe(expIcons);
      expect(p2.pIconsInTier).toBe(expIcons);
      expect(world.hitStopTicks).toBe(expHitStop);
      const evs = tickEvents(world).filter((e) => e.type === expEv);
      expect(evs).toHaveLength(2);
      if (expEv === 'weapon_level_up' && expLv === 6) {
        expect(evs[0]!.kind).toBe('max');
      }
    }
    // Drain the 4-tick MAX hit-stop, then collect a 16th surplus P icon: pays the COLLECTING pilot exactly once.
    stepN(world, QUIET_REGISTRY, 4);
    expect(world.hitStopTicks).toBe(0);
    for (const p of world.players) {
      p.shieldCharges = 0;
      p.capacitorGauge = 0;
      p.bombFragmentGauge = 0;
    }
    const scoreBefore = world.economy.score;
    expect(POWER_SURPLUS_SCORE).toBe(1_000);
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(world.economy.score - scoreBefore).toBe(1_000);
    expect(credit(p1)).toBe(30_000 + 20); // +30_000 surplus capacitor + 20 trickle (collecting pilot)
    expect(credit(p2)).toBe(20);          // the partner only sees its own trickle
    expect(tickEvents(world).filter((e) => e.type === 'power_pickup' && e.kind === 'surplus')).toHaveLength(2);
  });

  it('zero hit/death power loss: unshielded deaths at any tier preserve weaponLevel, P icons, Overhauls and Modules', () => {
    // Lv 1 solo death: no level drop -> no weapon_level_down event.
    const lv1World = makeWorld('solo');
    expect(lv1World.players[0].weaponLevel).toBe(1);
    forceUnshieldedHit(lv1World, QUIET_REGISTRY, 0);
    expect(eventTypes(lv1World)).not.toContain('weapon_level_down');

    // Lv 5 solo death with 2 P icons, an Overhaul mask and a Module: everything survives intact.
    const lv5World = makeWorld('solo', 'sec_1_emerald_foothills', SEED, { p1Modules: ['sys_tac_gold_rush'] });
    const p = lv5World.players[0];
    p.weaponLevel = 5;
    p.pIconsInTier = 2;
    p.upgradeMask = 0b1_000_101;
    forceUnshieldedHit(lv5World, QUIET_REGISTRY, 0);
    expect(p.weaponLevel).toBe(5);
    expect(p.pIconsInTier).toBe(2);
    expect(p.upgradeMask).toBe(0b1_000_101);
    expect(p.modules).toEqual(['sys_tac_gold_rush']);
    expect(eventTypes(lv5World)).not.toContain('weapon_level_down');

    // The same holds for a co-op beacon death and its untouched redeploy.
    const coop = makeWorld('coop');
    const q2 = coop.players[1];
    q2.weaponLevel = 4;
    q2.pIconsInTier = 3;
    q2.upgradeMask = 0b11;
    forceUnshieldedHit(coop, QUIET_REGISTRY, 1);
    stepN(coop, QUIET_REGISTRY, RESCUE_BEACON_FULL_TICKS);
    expect(q2.status).toBe('Alive');
    expect(q2.weaponLevel).toBe(4);
    expect(q2.pIconsInTier).toBe(3);
    expect(q2.upgradeMask).toBe(0b11);
    expect(eventTypes(coop)).not.toContain('weapon_level_down');
  });

  it('enemy kills and medals credit BOTH capacitors equally, respecting i-frames and lockout per pilot', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    for (const p of world.players) {
      p.shieldCharges = 0; // route credit into the capacitor gauge
      p.capacitorGauge = 0;
      p.bombFragmentGauge = 0;
    }
    const killCapacitor = ENEMIES.enemy_scout_fighter.capacitorValue;

    const checkKill = (partnerEligible: boolean): void => {
      const enemy = spawnStationaryEnemy(world, 0, 12, 1, 'enemy_scout_fighter');
      const before: [number, number] = [credit(p1), credit(p2)];
      const startTick = world.tick;
      for (let t = 0; t < 10 && enemy.active; t++) step(world, QUIET_REGISTRY, INPUT_BIT.FIRE, 0);
      expect(enemy.active, 'P1 shot the dummy down').toBe(false);
      const trickle = (world.tick - startTick) * CAPACITOR_TRICKLE_PER_TICK;
      // P1 is Shrike (D-078 close_air_support: ×2 raw kill Cap within 64 px for the killer); P2 gets the plain team share.
      const expectedP1 = killCapacitor * 2 + trickle;
      const expectedP2 = killCapacitor + trickle;
      expect(credit(p1) - before[0]).toBe(expectedP1);
      expect(credit(p2) - before[1]).toBe(partnerEligible ? expectedP2 : 0);
    };

    // Both eligible: one ground kill each plus the trickle while waiting for the shot.
    checkKill(true);
    expect(p1.stats.kills).toBe(1);

    // P2 under i-frames: only P1 is credited (trickle is gated too).
    p2.iFrames = 30;
    checkKill(false);

    // P2 under capacitor lockout: only P1 is credited.
    p2.iFrames = 0;
    p2.capacitorLockoutTicks = 30;
    checkKill(false);
    expect(p2.stats.kills).toBe(0); // the shooter owns the kill, the Squadron shares the charge

    // Medals charge both pilots' capacitors equally.
    p2.capacitorLockoutTicks = 0;
    const before: [number, number] = [credit(p1), credit(p2)];
    spawnPickup(world, 'medal', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    const [m1, m2] = [credit(p1) - before[0], credit(p2) - before[1]];
    expect(m1).toBe(m2);
    expect(m1).toBe(CAPACITOR_MEDAL_BASE + CAPACITOR_TRICKLE_PER_TICK);
    expect(world.economy.rawMedalsCollected).toBe(1);
  });

  it('grazing credits ONLY the grazing pilot (grazedMask bit 0 = P1, bit 1 = P2)', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    const index = spawnStationaryBullet(world, 0, 0, 10); // inside P1's 16 px graze ring, far from P2
    const bullet = world.pools.enemyBullets[index]!;
    expect(bullet.grazedMask).toBe(0);

    let before: [number, number] = [credit(p1), credit(p2)];
    step(world, QUIET_REGISTRY);
    expect(p1.stats.grazes).toBe(1);
    expect(p2.stats.grazes).toBe(0);
    expect(bullet.grazedMask).toBe(1);
    // Tight bomb economy: with a full shield only 25% of the graze units overflow into bomb fragments
    // (750) on top of the direct graze fragment (1_500); passive trickle never credits a full shield.
    expect(credit(p1) - before[0]).toBe(scaleBps(3_000, BOMB_OVERFLOW_RATE_BPS) + 1_500);
    expect(credit(p1) - before[0]).toBe(2_250);
    expect(credit(p2) - before[1]).toBe(0); // full-shield trickle never feeds the gauge or bomb fragments

    // The same bullet inside P2's ring: P2 is credited once, P1 never twice.
    bullet.x = p2.x;
    bullet.y = p2.y - fxFromInt(10);
    before = [credit(p1), credit(p2)];
    step(world, QUIET_REGISTRY);
    expect(p2.stats.grazes).toBe(1);
    expect(p1.stats.grazes).toBe(1);
    expect(bullet.grazedMask).toBe(3);
    expect(credit(p2) - before[1]).toBe(2_250);
    expect(credit(p1) - before[0]).toBe(0);
  });

  it('Graze Battery (3x graze units) rides the chassis Capacitor rate under the +50% ceiling: worked examples per aircraft', () => {
    expect(CAPACITOR_GRAZE_BASE).toBe(3_000);
    expect(MAX_CAPACITOR_BONUS_BPS).toBe(5_000);
    expect(SYSTEM_MODULE_PARAMS.grazeBatteryMult).toBe(3);
    expect(BOMB_OVERFLOW_RATE_BPS).toBe(2_500);
    const TRICKLE = 20;
    const BOMB_FRAGS = 1_500;

    /**
     * One graze on a fresh co-op world: [P1 graze capacitor units (trickle / direct bomb frags excluded), P2 credit].
     * With a full shield only BOMB_OVERFLOW_RATE_BPS (25%) of the scaled units overflow into bomb fragments, so
     * full-shield cases measure 25% of the pure capacitor credit; `shieldsEmpty` routes the credit 1:1 into the gauge.
     */
    const grazeCredit = (p1Weapon: WeaponId, modules: readonly SystemModuleId[], shieldsEmpty = false): [number, number] => {
      const world = makeWorld('coop', 'sec_1_emerald_foothills', SEED, { p1Weapon, p1Modules: modules });
      const p1 = world.players[0];
      const p2 = world.players[1];
      for (const p of world.players) {
        // Heavy Plating installs an empty 2nd charge: top the shield up so the full-shield path is really exercised.
        p.shieldCharges = shieldsEmpty ? 0 : p.combatStats.maxShieldCharges;
        p.capacitorGauge = 0;
        p.bombFragmentGauge = 0;
      }
      spawnStationaryBullet(world, 0, 0, 10);
      const before: [number, number] = [credit(p1), credit(p2)];
      step(world, QUIET_REGISTRY);
      expect(p1.stats.grazes).toBe(1);
      expect(p2.stats.grazes).toBe(0);
      // P2 (same plane, never grazing) isolates the per-tick trickle, airframe bonus included.
      const trickle = credit(p2) - before[1];
      return [credit(p1) - before[0] - trickle - BOMB_FRAGS, trickle];
    };

    // Cyan Shrike (0 bps) + Graze Battery: 3_000 x 3 = 9_000, of which 25% (2_250) overflows a full shield.
    let [units, other] = grazeCredit('wpn_spread', ['sys_hull_graze_battery']);
    expect(units).toBe(scaleBps(9_000, BOMB_OVERFLOW_RATE_BPS));
    expect(units).toBe(2_250);
    expect(other).toBe(0); // P2 never grazed and holds a full shield: trickle never credits
    // Prism Lancer (+2_500 bps) + Battery: 9_000 x 1.25 = 11_250 -> 25% = 2_812.
    [units] = grazeCredit('wpn_beam', ['sys_hull_graze_battery']);
    expect(units).toBe(scaleBps(11_250, BOMB_OVERFLOW_RATE_BPS));
    expect(units).toBe(2_812);
    // Torch Bulwark (0 bps, D-078) + Battery: 9_000 x 1.00 = 9_000 -> 25% = 2_250.
    [units] = grazeCredit('wpn_flame', ['sys_hull_graze_battery']);
    expect(units).toBe(scaleBps(9_000, BOMB_OVERFLOW_RATE_BPS));
    expect(units).toBe(2_250);
    // Shatter lockout: the grazer earns nothing, and never routes the credit to a shieldless partner nearby.
    for (const locked of [false, true]) {
      const world = makeWorld('coop', 'sec_1_emerald_foothills', SEED, { p1Modules: ['sys_hull_graze_battery'] });
      const [a, b] = world.players;
      for (const q of [a, b]) Object.assign(q, { iFrames: 0, capacitorGauge: 0, capacitorLockoutTicks: 0 });
      b.shieldCharges = 0;
      b.x = a.x + fxFromInt(40);
      b.y = a.y;
      a.capacitorLockoutTicks = locked ? 60 : 0;
      spawnStationaryBullet(world, 0, 0, 10);
      step(world, QUIET_REGISTRY);
      expect(a.stats.grazes).toBe(1);
      expect(b.capacitorGauge > 1_000, `locked=${locked}`).toBe(!locked);
    }
    // Out of shields a plain Shrike graze doubles (6_000, 1:1 into the gauge); P2 isolates the 20-unit trickle.
    [units, other] = grazeCredit('wpn_spread', [], true);
    expect(units).toBe(6_000);
    expect(other).toBe(TRICKLE);
    // Prism Lancer + Heavy Plating (no rate change in Refit v2, installs a 2nd empty charge): 3_750 -> 25% = 937.
    [units] = grazeCredit('wpn_beam', ['sys_hull_heavy_plating']);
    expect(units).toBe(scaleBps(3_750, BOMB_OVERFLOW_RATE_BPS));
    expect(units).toBe(937);
    // Bulwark alone has neutral 10_000 bps rate: 3_000 -> 25% = 750 (shieldsEmpty: 6_000).
    [units] = grazeCredit('wpn_flame', []);
    expect(units).toBe(750);
    [units] = grazeCredit('wpn_flame', [], true);
    expect(units).toBe(6_000);
  });

  it('a rescued MAX-level pilot banks P icons on the beacon and pays the surplus exactly once on redeploy (Capacitor gated by respawn i-frames)', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p2.weaponLevel = 6;
    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p2.status).toBe('DownedBeacon');
    expect(p2.beacon.preDeathLevel).toBe(6);
    // Partner touch: the redeploy restores the pre-death tier (Lv 6), so banked icons can only be surplus.
    p1.x = p2.beacon.x;
    p1.y = p2.beacon.y;
    step(world, QUIET_REGISTRY);
    expect(p2.beacon.touchedByPartner).toBe(true);
    // P1 (Lv 1) catches a power icon while P2 is down: 1 P levels P1 to Lv 2 (2t hit-stop), P2 banks it (no surplus yet).
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(p1.weaponLevel).toBe(2);
    expect(p1.pIconsInTier).toBe(0);
    expect(p2.beacon.interveningPIcons).toBe(1);
    while (world.hitStopTicks > 0) step(world, QUIET_REGISTRY);
    const gaugeBefore = p2.capacitorGauge;
    let scoreBefore = world.economy.score;
    let ticks = 0;
    while (p2.status === 'DownedBeacon' && ticks < RESCUE_BEACON_FAST_TICKS + 2) {
      scoreBefore = world.economy.score;
      step(world, QUIET_REGISTRY);
      ticks += 1;
    }
    expect(p2.status).toBe('Alive');
    expect(ticks).toBeLessThanOrEqual(RESCUE_BEACON_FAST_TICKS + 1);
    expect(p2.weaponLevel).toBe(6); // pre-death tier, capped
    expect(p2.pIconsInTier).toBe(0); // the surplus icon never advances a max-tier pilot
    // Exactly one surplus payout to the reviving pilot on the redeploy tick (+1,000 Score);
    // its 30_000 raw Capacitor is routed through the normal respawn i-frame gate and credits 0.
    expect(world.economy.score - scoreBefore).toBe(1_000);
    expect(p2.capacitorGauge - gaugeBefore).toBe(0);
    expect(p2.shieldCharges).toBe(0);
    expect(p2.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(tickEvents(world).filter((e) => e.type === 'power_pickup' && e.kind === 'surplus')).toHaveLength(1);
    // Nothing further is paid afterwards (the i-frame gate keeps the raw Capacitor at 0 too).
    stepN(world, QUIET_REGISTRY, 30);
    expect(world.economy.score).toBe(scoreBefore + 1_000);
    expect(p2.capacitorGauge).toBe(gaugeBefore);
  });

  it('a power icon that can only ever be surplus (max-level partner, touched Lv 6 beacon) pays once and is NOT banked', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p1.weaponLevel = 6;
    p2.weaponLevel = 6;
    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    p1.x = p2.beacon.x;
    p1.y = p2.beacon.y;
    step(world, QUIET_REGISTRY);
    expect(p2.beacon.touchedByPartner).toBe(true);
    const scoreBefore = world.economy.score;
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    // Single surplus payout from P1's max tier; P2 banks nothing (it would be surplus on redeploy).
    expect(world.economy.score - scoreBefore).toBe(1_000);
    expect(p2.beacon.interveningPIcons).toBe(0);
    // Redeploy pays nothing more.
    let ticks = 0;
    while (p2.status === 'DownedBeacon' && ticks < RESCUE_BEACON_FAST_TICKS + 2) {
      step(world, QUIET_REGISTRY);
      ticks += 1;
    }
    expect(p2.status).toBe('Alive');
    expect(p2.weaponLevel).toBe(6);
    expect(world.economy.score).toBe(scoreBefore + 1_000);

    // An untouched Lv 6 beacon also redeploys at Lv 6 (zero death power loss), so a surplus icon is NOT banked and pays strictly once.
    const world2 = makeWorld('coop');
    const q1 = world2.players[0];
    const q2 = world2.players[1];
    q1.weaponLevel = 6;
    q2.weaponLevel = 6;
    forceUnshieldedHit(world2, QUIET_REGISTRY, 1);
    const score2 = world2.economy.score;
    spawnPickup(world2, 'power', q1.x, q1.y, 0);
    step(world2, QUIET_REGISTRY);
    expect(world2.economy.score - score2).toBe(1_000); // P1's surplus, once
    expect(q2.beacon.interveningPIcons).toBe(0); // not banked: untouched redeploy stays Lv 6
    stepN(world2, QUIET_REGISTRY, RESCUE_BEACON_FULL_TICKS);
    expect(q2.status).toBe('Alive');
    expect(q2.weaponLevel).toBe(6);
    expect(q2.pIconsInTier).toBe(0);
    expect(world2.economy.score).toBe(score2 + 1_000); // no second payout

    // Even if P1 (Lv 6) collects an icon BEFORE touching P2's Lv 6 beacon and touches it afterwards,
    // the already-paid icon must NEVER pay surplus a second time on redeploy!
    const world3 = makeWorld('coop');
    const r1 = world3.players[0];
    const r2 = world3.players[1];
    r1.weaponLevel = 6;
    r2.weaponLevel = 6;
    forceUnshieldedHit(world3, QUIET_REGISTRY, 1);
    const score3 = world3.economy.score;
    spawnPickup(world3, 'power', r1.x, r1.y, 0);
    step(world3, QUIET_REGISTRY);
    expect(world3.economy.score - score3).toBe(1_000);
    r1.x = r2.beacon.x;
    r1.y = r2.beacon.y;
    step(world3, QUIET_REGISTRY);
    expect(r2.beacon.touchedByPartner).toBe(true);
    stepN(world3, QUIET_REGISTRY, RESCUE_BEACON_FAST_TICKS + 2);
    expect(r2.status).toBe('Alive');
    expect(r2.weaponLevel).toBe(6);
    expect(world3.economy.score).toBe(score3 + 1_000); // zero double-pay
  });

  it('both pilots 1 pip short of Lv 6: P1 touches P2 beacon, collects 2 icons, P2 redeploys -> strictly 1x surplus', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p1.weaponLevel = 5;
    p1.pIconsInTier = 4; // 1 pip short of Lv 6 on the [1, 2, 3, 4, 5] curve
    p2.weaponLevel = 5;
    p2.pIconsInTier = 4;

    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p2.status).toBe('DownedBeacon');
    expect(p2.beacon.preDeathLevel).toBe(5);
    expect(p2.beacon.preDeathPIcons).toBe(4);

    // P1 touches P2's beacon so P2 will redeploy at Lv 5++++ (1 pip short of Lv 6).
    p1.x = p2.beacon.x;
    p1.y = p2.beacon.y;
    step(world, QUIET_REGISTRY);
    expect(p2.beacon.touchedByPartner).toBe(true);

    const scoreBefore = world.economy.score;

    // Icon #1: advances P1 from Lv 5++++ -> Lv 6 (unpaid, 4t MAX hit-stop); banked on P2 beacon.
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(p1.weaponLevel).toBe(6);
    expect(p1.pIconsInTier).toBe(0);
    expect(p2.beacon.interveningPIcons).toBe(1);
    expect(p2.beacon.interveningPaidPIcons).toBe(0);
    expect(world.economy.score).toBe(scoreBefore);

    // Drain MAX hit-stop before collecting icon #2.
    stepN(world, QUIET_REGISTRY, 4);
    expect(world.hitStopTicks).toBe(0);

    // Icon #2: P1 is already Lv 6, so surplus pays ONCE (+1,000 Score to P1);
    // P2 banks it as a paid intervening icon.
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(p2.beacon.interveningPIcons).toBe(2);
    expect(p2.beacon.interveningPaidPIcons).toBe(1);
    expect(world.economy.score - scoreBefore).toBe(1_000);

    // Redeploy P2: unpaid icon #1 must be applied FIRST (Lv 5++++ -> Lv 6), then paid icon #2
    // is consumed as already-paid surplus with ZERO second payout!
    let ticks = 0;
    while (p2.status === 'DownedBeacon' && ticks < RESCUE_BEACON_FAST_TICKS + 2) {
      step(world, QUIET_REGISTRY);
      ticks += 1;
    }
    expect(p2.status).toBe('Alive');
    expect(p2.weaponLevel).toBe(6);
    expect(p2.pIconsInTier).toBe(0);
    expect(eventTypes(world)).toContain('weapon_level_up');
    expect(world.hitStopTicks).toBe(4); // Lv 5 -> Lv 6 is the MAX level-up (4t hit-stop)
    expect(world.economy.score - scoreBefore).toBe(1_000);
  });

  it('Medal Extends (30 / 75 raw medals) skip SittingOut pilots only; DownedBeacon pilots still gain a life', () => {
    expect(EXTEND_RAW_MEDAL_MILESTONES).toEqual([30, 75]);
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p2.lives = 0;
    p2.status = 'SittingOut';
    world.economy.rawMedalsCollected = 29;
    expect(world.economy.extendsAwarded).toBe(0);
    spawnPickup(world, 'medal', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(world.economy.rawMedalsCollected).toBe(30);
    expect(world.economy.extendsAwarded).toBe(1);
    expect(eventTypes(world)).toContain('extend_awarded');
    expect(p1.lives).toBe(4); // 3 + 1
    expect(p2.lives).toBe(0); // SittingOut: excluded from the Extend
    expect(p2.status).toBe('SittingOut');
    // Second milestone: P2 still sits out, P1 gains once more (cap: 2 Extends per sortie).
    world.economy.rawMedalsCollected = 74;
    spawnPickup(world, 'medal', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(world.economy.extendsAwarded).toBe(2);
    expect(p1.lives).toBe(5);
    expect(p2.lives).toBe(0);

    // A downed (beacon) pilot is still in the sortie and receives the Extend.
    const downed = makeWorld('coop');
    const d1 = downed.players[0];
    const d2 = downed.players[1];
    forceUnshieldedHit(downed, QUIET_REGISTRY, 1);
    expect(d2.status).toBe('DownedBeacon');
    expect(d2.lives).toBe(2);
    downed.economy.rawMedalsCollected = 29;
    spawnPickup(downed, 'medal', d1.x, d1.y, 0);
    step(downed, QUIET_REGISTRY);
    expect(downed.economy.extendsAwarded).toBe(1);
    expect(d1.lives).toBe(4);
    expect(d2.lives).toBe(3);
    expect(d2.status).toBe('DownedBeacon');
  });
});

/* ------------------------------------------------------------------ */
/* 6. Boss 1.8× HP, 0 bullet inflation, 0-salvage coopOnly escorts, 1× payout */
/* ------------------------------------------------------------------ */

describe('v0.1b-G3 Co-op Gate — Sector 1 Colossus in co-op', () => {
  function spawnBossWorld(mode: RunMode): WorldState {
    const world = makeWorld(mode, 'sec_1_emerald_foothills', 99);
    const p1 = world.players[0];
    const p2 = world.players[1];
    // Identical aim point in both modes: P1 centred, P2 (co-op) stacked on P1 so the tie resolves to P1.
    p1.x = CENTER_X_FX;
    p2.x = p1.x;
    p2.y = p1.y;
    world.timeline.segmentIndex = bossSegmentIndex(TEST_CONTENT_REGISTRY);
    world.timeline.segmentTick = 0;
    return world;
  }

  it('HP is exactly 1.8× (1_008_000 vs 560_000 SubHp) and boss bullet counts over 600 attack ticks are identical', () => {
    expect(COOP_BOSS_HP_SCALE_BPS).toBe(18_000);
    expect(BOSSES.boss_s1_colossus.coopHpScaleBps).toBe(18_000);
    const solo = spawnBossWorld('solo');
    const coop = spawnBossWorld('coop');
    step(solo, TEST_CONTENT_REGISTRY);
    step(coop, TEST_CONTENT_REGISTRY);
    expect(solo.boss.active).toBe(true);
    expect(coop.boss.active).toBe(true);

    const soloHp = bossPartMaxHpSum(solo);
    const coopHp = bossPartMaxHpSum(coop);
    // Sector 1 applies `bossHpMultBps = 9_200` (0.92×): at Phase 0 (core + 2 front plows; rear tender staged to Phase 2),
    // solo = 386_400 + 2×59_800 = 506_000 SubHp, co-op 1.8× -> 910_800 SubHp.
    expect(soloHp).toBe(506_000);
    expect(coopHp).toBe(910_800);
    expect(coopHp).toBe(scaleBps(soloHp, COOP_BOSS_HP_SCALE_BPS));
    expect(solo.boss.coreMaxHpSub).toBe(386_400);
    expect(coop.boss.coreMaxHpSub).toBe(695_520);
    // The smart-bomb budget is never co-op scaled (only boss HP is).
    expect(coop.boss.bombDamageCapSub).toBe(solo.boss.bombDamageCapSub);

    // 120 entry ticks + 600+ attack ticks (long enough for the phase-0 co-op escort wave at 600t).
    const ATTACK_TICKS = 600;
    const RUN_TICKS = 760;
    const soloBossSeries: number[] = [];
    const coopBossSeries: number[] = [];
    const soloTotalSeries: number[] = [];
    const coopTotalSeries: number[] = [];
    for (let t = 0; t < RUN_TICKS; t++) {
      stepProtected(solo, TEST_CONTENT_REGISTRY, 1, [0]);
      stepProtected(coop, TEST_CONTENT_REGISTRY, 1, [0, 1]);
      soloBossSeries.push(activeBossBullets(solo));
      coopBossSeries.push(activeBossBullets(coop));
      soloTotalSeries.push(activeBullets(solo));
      coopTotalSeries.push(activeBullets(coop));
    }
    const totalBossBulletTicks = soloBossSeries.reduce((a, b) => a + b, 0);
    expect(totalBossBulletTicks).toBeGreaterThan(ATTACK_TICKS); // non-vacuous: the boss is firing
    expect(coopBossSeries).toEqual(soloBossSeries); // zero bullet-curtain inflation
    expect(coopTotalSeries).toEqual(soloTotalSeries);
    // Neither core was touched: both sit at 100% of their own max and the same phase.
    expect(solo.boss.coreHpSub).toBe(solo.boss.coreMaxHpSub);
    expect(coop.boss.coreHpSub).toBe(coop.boss.coreMaxHpSub);
    expect(coop.boss.phaseIndex).toBe(solo.boss.phaseIndex);
    expect(solo.boss.phaseIndex).toBe(0);
  });

  it('coopOnly flank escorts spawn ONLY in coop', () => {
    const solo = spawnBossWorld('solo');
    const coop = spawnBossWorld('coop');
    step(solo, TEST_CONTENT_REGISTRY);
    step(coop, TEST_CONTENT_REGISTRY);
    stepProtected(solo, TEST_CONTENT_REGISTRY, 760, [0]);
    stepProtected(coop, TEST_CONTENT_REGISTRY, 760, [0, 1]);
    expect(flankEscorts(coop)).toHaveLength(2);
    expect(flankEscorts(solo)).toHaveLength(0);
    for (const e of flankEscorts(coop)) expect(e.active).toBe(true);
    // The content marks them coopOnly on the boss phase and on the Sector 2 wave script.
    const bossCoopOnly = BOSSES.boss_s1_colossus.phases.flatMap((phase) => phase.spawnEvents).filter((ev) => ev.coopOnly === true);
    expect(bossCoopOnly.map((ev) => ev.enemyId)).toEqual(['enemy_flank_interceptor', 'enemy_flank_interceptor']);
    const waveCoopOnly = TEST_CONTENT_REGISTRY.sectors[SEC_2_TEST_FIXTURE_ID]!.segments.flatMap((seg) => (seg.kind === 'fixed_set_piece' ? seg.events : [])).filter((ev) => ev.coopOnly === true);
    expect(waveCoopOnly.map((ev) => ev.enemyId)).toEqual(['enemy_flank_interceptor']);
  });

  it('a wave-script coopOnly escort carries 0 salvage-Score and 0 Capacitor: killing it pays only its arcade base Score', () => {
    const world = makeWorld('coop', SEC_2_TEST_FIXTURE_ID);
    const p1 = world.players[0];
    const p2 = world.players[1];
    stepProtected(world, TEST_CONTENT_REGISTRY, 61, [0, 1]); // fixture tick 60 spawns the coopOnly flank interceptor
    const escorts = world.pools.enemies.filter((e) => e.active && e.enemyId === 'enemy_flank_interceptor');
    expect(escorts).toHaveLength(1);
    expect(escorts[0]!.coopOnly).toBe(true);
    expect(escorts[0]!.scoreValue).toBe(0);
    expect(escorts[0]!.capacitorValue).toBe(0);
    const scoreBefore = world.economy.score;
    escorts[0]!.hpSub = 0;
    stepProtected(world, TEST_CONTENT_REGISTRY, 1, [0, 1]);
    expect(escorts[0]!.active).toBe(false);
    expect(world.economy.score - scoreBefore).toBe(ENEMIES.enemy_flank_interceptor.score); // 200 base Score, 0 salvage-Score
    // Solo never sees the escort at all.
    const solo = makeWorld('solo', SEC_2_TEST_FIXTURE_ID);
    stepProtected(solo, TEST_CONTENT_REGISTRY, 61, [0]);
    expect(solo.pools.enemies.filter((e) => e.active && e.enemyId === 'enemy_flank_interceptor')).toHaveLength(0);
    expect(p1.status).toBe('Alive');
    expect(p2.status).toBe('Alive');
  });

  it('a boss phase-add coopOnly escort carries 0 salvage-Score and 0 Capacitor', () => {
    const coop = spawnBossWorld('coop');
    step(coop, TEST_CONTENT_REGISTRY);
    stepProtected(coop, TEST_CONTENT_REGISTRY, 760, [0, 1]);
    const escorts = flankEscorts(coop);
    expect(escorts).toHaveLength(2);
    for (const e of escorts) {
      expect(e.coopOnly, 'boss add inherits coopOnly').toBe(true);
      expect(e.scoreValue).toBe(0);
      expect(e.capacitorValue).toBe(0);
      expect(e.attackTimers, 'co-op escort has no attack timers').toHaveLength(0);
    }
    const scoreBefore = coop.economy.score;
    escorts[0]!.hpSub = 0;
    stepProtected(coop, TEST_CONTENT_REGISTRY, 1, [0, 1]);
    expect(coop.economy.score - scoreBefore).toBe(ENEMIES.enemy_flank_interceptor.score);
  });

  it('a stage coopOnly escort credits both pilots nothing beyond the trickle on kill (0 Capacitor archetype payout)', () => {
    const world = makeWorld('coop', SEC_2_TEST_FIXTURE_ID);
    const p1 = world.players[0];
    const p2 = world.players[1];
    expect(ENEMIES.enemy_flank_interceptor.capacitorValue).toBe(5_000); // the escort's archetype DOES pay capacitor
    stepProtected(world, TEST_CONTENT_REGISTRY, 61, [0, 1]); // fixture tick 60 spawns the coopOnly flank interceptor
    const escort = world.pools.enemies.find((e) => e.active && e.enemyId === 'enemy_flank_interceptor');
    expect(escort).toBeDefined();
    expect(escort!.coopOnly).toBe(true);
    expect(escort!.scoreValue).toBe(0);
    expect(escort!.capacitorValue).toBe(0);
    // Both pilots fully eligible for credit on the kill tick (no i-frames, no lockout, empty gauge).
    for (const p of world.players) {
      p.iFrames = 0;
      p.capacitorLockoutTicks = 0;
      p.shieldCharges = 0;
      p.capacitorGauge = 0;
      p.bombFragmentGauge = 0;
    }
    for (const b of world.pools.enemyBullets) b.active = false;
    const before: [number, number] = [credit(p1), credit(p2)];
    escort!.hpSub = 0;
    step(world, TEST_CONTENT_REGISTRY); // NOT protected: iFrames are 0 on the kill tick
    expect(escort!.active).toBe(false);
    expect(credit(p1) - before[0]).toBe(20); // trickle only: 0 kill capacitor
    expect(credit(p2) - before[1]).toBe(20);
    for (const p of world.players) expect(p.status).toBe('Alive');
  });

  it('a non-coopOnly wave enemy still pays its archetype Capacitor (the 0 is specific to coopOnly)', () => {
    const world = makeWorld('coop', SEC_2_TEST_FIXTURE_ID);
    const p1 = world.players[0];
    const p2 = world.players[1];
    // Fixture tick 30 spawns two scout fighters (the second at tick 70): paid enemies, not coopOnly.
    stepProtected(world, TEST_CONTENT_REGISTRY, 31, [0, 1]);
    const paid = world.pools.enemies.find((e) => e.active && e.enemyId === 'enemy_scout_fighter');
    expect(paid).toBeDefined();
    expect(paid!.coopOnly).toBe(false);
    expect(paid!.capacitorValue).toBe(ENEMIES.enemy_scout_fighter.capacitorValue);
    expect(paid!.scoreValue).toBe(ENEMIES.enemy_scout_fighter.bonusScore);
    for (const p of world.players) {
      p.iFrames = 0;
      p.capacitorLockoutTicks = 0;
      p.shieldCharges = 0;
      p.capacitorGauge = 0;
      p.bombFragmentGauge = 0;
    }
    for (const b of world.pools.enemyBullets) b.active = false;
    const before: [number, number] = [credit(p1), credit(p2)];
    paid!.hpSub = 0;
    step(world, TEST_CONTENT_REGISTRY);
    expect(paid!.active).toBe(false);
    expect(credit(p1) - before[0]).toBeGreaterThanOrEqual(ENEMIES.enemy_scout_fighter.capacitorValue);
    expect(credit(p2) - before[1]).toBeGreaterThanOrEqual(ENEMIES.enemy_scout_fighter.capacitorValue);
    expect(p1.status).toBe('Alive');
    expect(p2.status).toBe('Alive');
  });

  it('boss bullet counts stay identical between solo and co-op past tick 900: coopOnly escorts never fire', () => {
    const solo = spawnBossWorld('solo');
    const coop = spawnBossWorld('coop');
    step(solo, TEST_CONTENT_REGISTRY);
    step(coop, TEST_CONTENT_REGISTRY);
    // 120 entry ticks + 1_000 attack ticks: the phase-0 co-op escorts (spawned at 600t, first shot at +45t) would
    // have fired well before the window ends if they carried attack timers.
    const RUN_TICKS = 1_120;
    let escortShots = 0;
    for (let t = 0; t < RUN_TICKS; t++) {
      stepProtected(solo, TEST_CONTENT_REGISTRY, 1, [0]);
      stepProtected(coop, TEST_CONTENT_REGISTRY, 1, [0, 1]);
      for (const e of flankEscorts(coop)) {
        expect(e.attackTimers, 'co-op escort has no attack timers').toHaveLength(0);
      }
      expect(activeBossBullets(coop), `tick ${t}`).toBe(activeBossBullets(solo));
      expect(activeBullets(coop), `tick ${t}`).toBe(activeBullets(solo));
      if (t > 900) escortShots += flankEscorts(coop).length;
    }
    expect(escortShots).toBeGreaterThan(0); // non-vacuous: the escorts were airborne past tick 900
    expect(activeBossBullets(solo)).toBeGreaterThan(0); // and the boss itself kept firing
    expect(solo.boss.coreHpSub).toBe(solo.boss.coreMaxHpSub);
    expect(coop.boss.coreHpSub).toBe(coop.boss.coreMaxHpSub);
  });

  it('the boss payout is exactly 1× the Solo payout (Score, cleared / reached ids, Module reroll credit)', () => {
    const solo = spawnBossWorld('solo');
    const coop = spawnBossWorld('coop');
    step(solo, TEST_CONTENT_REGISTRY);
    step(coop, TEST_CONTENT_REGISTRY);
    // Equal fight length on both sides; the co-op escorts stay airborne (never killed for Score).
    stepProtected(solo, TEST_CONTENT_REGISTRY, 130, [0]);
    stepProtected(coop, TEST_CONTENT_REGISTRY, 130, [0, 1]);

    const soloScoreBefore = solo.economy.score;
    const coopScoreBefore = coop.economy.score;
    // Stage Phase 0 -> Phase 1 so S1's rear tender turrets unfold before finishing Full Dismantle.
    for (const world of [solo, coop]) {
      for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
        const slot = world.pools.enemies[i]!;
        if (!slot.active || slot.bossPartId === null) continue;
        if (slot.uid === world.boss.coreUid) slot.hpSub = Math.floor(slot.maxHpSub * 0.5);
        else slot.hpSub = 0;
      }
    }
    stepProtected(solo, TEST_CONTENT_REGISTRY, 1, [0]);
    stepProtected(coop, TEST_CONTENT_REGISTRY, 1, [0, 1]);
    solo.hitStopTicks = 0; // clear Phase-1 part-break hit-stop before finishing Phase-2 tender + core
    coop.hitStopTicks = 0;
    for (const world of [solo, coop]) {
      for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
        const slot = world.pools.enemies[i]!;
        if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
      }
    }
    stepProtected(solo, TEST_CONTENT_REGISTRY, 1, [0]);
    stepProtected(coop, TEST_CONTENT_REGISTRY, 1, [0, 1]);
    expect(solo.boss.defeated).toBe(true);
    expect(coop.boss.defeated).toBe(true);
    expect(solo.boss.fullDismantled).toBe(true);
    expect(coop.boss.fullDismantled).toBe(true);
    const bossDef = BOSSES.boss_s1_colossus;
    const expected =
      bossDef.scoreReward +
      bossDef.fullDismantleBonusScore +
      bossDef.parts.filter((p) => p.role !== 'core').reduce((sum, p) => sum + BOSS_HARDPOINT_SCORE_BASE + p.scoreReward, 0);
    expect(solo.economy.score - soloScoreBefore).toBe(expected);
    expect(coop.economy.score - coopScoreBefore).toBe(expected); // 1× payout, never split or doubled
    expect(coop.economy.fullDismantles).toBe(solo.economy.fullDismantles);
    expect(coop.economy.bankedRewards.clearedBossIds).toEqual(solo.economy.bankedRewards.clearedBossIds);
    expect(coop.economy.bankedRewards.reachedBossIds).toEqual(solo.economy.bankedRewards.reachedBossIds);
    for (const p of solo.players) if (p.active) expect(p.moduleRerollsRemaining).toBe(2);
    for (const p of coop.players) expect(p.moduleRerollsRemaining).toBe(2);

    // At the sector hand-off both runs open the identical combined Refit Bay (pure Score carries as-is).
    stepProtected(solo, TEST_CONTENT_REGISTRY, BOSS_DEATH_HITSTOP_TICKS + SECTOR_CLEAR_GRACE_TICKS, [0]);
    stepProtected(coop, TEST_CONTENT_REGISTRY, BOSS_DEATH_HITSTOP_TICKS + SECTOR_CLEAR_GRACE_TICKS, [0, 1]);
    expect(solo.timeline.sectorId).toBe(SEC_2_TEST_FIXTURE_ID);
    expect(coop.timeline.sectorId).toBe(SEC_2_TEST_FIXTURE_ID);
    expect(coop.economy.score).toBe(solo.economy.score);
    expect(solo.phase).toBe('RefitOffer');
    expect(coop.phase).toBe('RefitOffer');
    expect(coop.refitOffer.pilots[0].slotQueue).toEqual(solo.refitOffer.pilots[0].slotQueue);
    expect(coop.refitOffer.pilots[0].overhaulOptions).toEqual(solo.refitOffer.pilots[0].overhaulOptions);
    expectPureScoreWorld(coop);
  });
});
