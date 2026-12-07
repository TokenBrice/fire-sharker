/**
 * v0.1b-G3 Co-op Gate — Local 2P Simultaneous Co-op Contract on the 2-sector fixture
 * (`sec_1_emerald_foothills` → `sec_2_test_fixture`, `maxSectorIndex: 1`, `'coop'` mode).
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { ENEMIES } from '@content/enemies';
import { MODULES } from '@content/modules';
import { SEC_2_TEST_FIXTURE_ID, TEST_CONTENT_HASH as CONTENT_HASH, TEST_CONTENT_REGISTRY as CONTENT_REGISTRY } from './helpers/testRegistry';
import type { PilotLoadout, RunMode } from '@content/saveTypes';
import { BGM_BOSS_SECTOR, LOADOUT_FLAG, type ContentRegistry, type SectorDef, type SectorId } from '@content/types';
import {
  BOMB_OVERFLOW_RATE_BPS,
  BPS_ONE,
  BOSS_RESERVED_SLOTS,
  CAPACITOR_GRAZE_BASE,
  COOP_BOSS_HP_SCALE_BPS,
  EXTEND_RAW_MEDAL_MILESTONES,
  MAX_CAPACITOR_BONUS_BPS,
  PLAYFIELD_W_FX,
  P_ICONS_FOR_NEXT_TIER,
  RESCUE_BEACON_FAST_TICKS,
  RESCUE_BEACON_FULL_TICKS,
  RESCUE_BEACON_TOUCH_R_FX,
  RESPAWN_IFRAMES_TICKS,
  SECTOR_CLEAR_GRACE_TICKS,
} from '@sim/constants';
import { divTrunc, fxFromInt, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { getEvents, type SimEvent } from '@sim/state/events';
import { allocEnemy, allocEnemyBullet, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { spawnPickup } from '@sim/systems/economy';
import { applyRetrofitCommand, resolvePlayerLoadout } from '@sim/systems/progression';

/* ------------------------------------------------------------------ */
/* Fixture                                                             */
/* ------------------------------------------------------------------ */

const MAX_SECTOR_INDEX = 1;
const SEED = 4242;
const CENTER_X_FX = divTrunc(PLAYFIELD_W_FX, 2);
const REDEPLOY_Y_FX = 76_800; // 300 px sector hand-off line

/** Sector 1 with every scripted spawn removed (boss included) for fully controlled combat setups. */
const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: null,
  clearNoHitBonusSalvage: 0,
  clearXpReward: 0,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

const QUIET_REGISTRY: ContentRegistry = {
  ...CONTENT_REGISTRY,
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
};

const LOADOUT: PilotLoadout = {
  airframeId: 'chassis_balanced',
  primaryWeaponId: 'wpn_spread',
  primaryEvolutionId: null,
  secondaryWeaponId: null,
  secondaryEvolutionId: null,
  modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
};

function makeWorld(
  mode: RunMode,
  sectorId: SectorId = 'sec_1_emerald_foothills',
  seed = SEED,
  loadout: PilotLoadout = LOADOUT,
): WorldState {
  const p1 = resolvePlayerLoadout(loadout, CONTENT_REGISTRY);
  const p2 = resolvePlayerLoadout(loadout, CONTENT_REGISTRY);
  return createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: seed,
    mode,
    sectorId,
    sectorIndex: sectorId === 'sec_1_emerald_foothills' ? 0 : 1,
    loadouts: [p1, mode === 'coop' ? p2 : null],
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: [0, 0],
  });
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
    e.salvageValue = ENEMIES[enemyId].salvageValue;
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
      expect(p.shieldCharges).toBe(p.loadout.maxShieldCharges);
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
  it('an unshielded P2 death costs only P2 a life and opens a 240t beacon; untouched expiry preserves Lv & pProgress (v0.4 zero hit-loss)', () => {
    expect(RESCUE_BEACON_FULL_TICKS).toBe(240);
    expect(RESPAWN_IFRAMES_TICKS).toBe(120);
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p2.weaponLevel = 3;
    p2.pProgress = 2;
    const p1Lives = p1.lives;
    const p1Shield = p1.shieldCharges;

    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p2.lives).toBe(2);
    expect(p2.status).toBe('DownedBeacon');
    expect(p2.beacon).toMatchObject({ active: true, remainingTicks: 240, touchedByPartner: false, preDeathLevel: 3, preDeathPProgress: 2, interveningPIcons: 0 });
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
    expect(p2.weaponLevel).toBe(3); // v0.4 zero hit/death power loss
    expect(p2.pProgress).toBe(2);
    expect(p2.shieldCharges).toBe(0);
    expect(p2.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(p2.lives).toBe(2);
    expect(p2.bombs).toBe(0);
    expect(eventTypes(world)).toContain('player_respawn');
    expect(tickEvents(world).find((e) => e.type === 'weapon_level_down')).toBeUndefined();

    stepN(world, QUIET_REGISTRY, 300);
    expect(p2.weaponLevel).toBe(3);
    expect(p2.lives).toBe(2);
    expect(p2.shieldCharges).toBe(0); // no free shield
    expect(p2.bombs).toBe(0);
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

    // Two shared P icons collected by P1 while P2 is down:
    // v0.5 [1, 2, 3, 4, 5] curve: Icon #1 levels P1 Lv1->Lv2 (with 2t hit-stop); Icon #2 advances P1 to Lv2+ (pProgress 1).
    // P2 banks both icons on the beacon while downed.
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(p1.weaponLevel).toBe(2);
    expect(p1.pProgress).toBe(0);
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
    expect(p1.pProgress).toBe(1);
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
    expect(p2.weaponLevel).toBe(3); // tier preserved
    expect(p2.pProgress).toBe(2); // pre-death 0 + 2 intervening icons (4 needed for Lv 4 on v0.4 curve)
    expect(tickEvents(world).filter((e) => e.type === 'power_pickup')).toHaveLength(1); // coalesced single callout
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

  it('a DownedBeacon pilot auto-confirms in a Retrofit offer (never stalls co-op) and keeps banking P icons until redeploy', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p2.status).toBe('DownedBeacon');

    // P1 collects a Retrofit crate while P2 is downed: the offer opens for P1 only.
    spawnPickup(world, 'retrofit_crate', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(world.phase).toBe('RetrofitOffer');
    expect(world.retrofitOffer.active).toBe(true);
    expect(world.retrofitOffer.confirmed[1]).toBe(true); // DownedBeacon auto-confirm
    expect(world.retrofitOffer.options[1]).toEqual([]);
    expect(world.retrofitOffer.confirmed[0]).toBe(false);
    expect(world.retrofitOffer.options[0]).toHaveLength(3);
    expect(p2.status).toBe('DownedBeacon');
    expect(p2.beacon.active).toBe(true);
    expect(p2.beacon.remainingTicks).toBe(RESCUE_BEACON_FULL_TICKS - 1); // untouched: not yet fast
    // Only P1's pick closes the offer; P2 was never waited on.
    expect(applyRetrofitCommand(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    expect(world.retrofitOffer.active).toBe(false);
    expect(world.phase).toBe('Playing');
    expect(p1.retrofits).toHaveLength(1);
    expect(p2.retrofits).toHaveLength(0);
    // A downed pilot can never pick or reroll.
    expect(applyRetrofitCommand(world, { atTick: world.tick, pilot: 1, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(false);

    // P icons caught by P1 while P2 is downed keep banking on the beacon (v0.5: 1 P levels P1 Lv 1 -> Lv 2, not surplus).
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(p1.weaponLevel).toBe(2);
    expect(p1.pProgress).toBe(0);
    expect(p2.beacon.interveningPIcons).toBe(1);
    expect(p2.status).toBe('DownedBeacon');
  });
});

/* ------------------------------------------------------------------ */
/* 3. 0-life sit-out → Sector 2 emergency redeploy                     */
/* ------------------------------------------------------------------ */

describe('v0.1b-G3 Co-op Gate — 0-life sit-out and Sector 2 emergency redeploy', () => {
  it('a 0-life P2 sits out while the sortie continues, is auto-confirmed in retrofit offers, and redeploys into Sector 2', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    const bossDef = BOSSES.boss_s1_colossus;
    const sector1 = CONTENT_REGISTRY.sectors.sec_1_emerald_foothills;
    // Jump straight to the Sector 1 boss so the hand-off is driven by a real boss defeat.
    world.timeline.segmentIndex = bossSegmentIndex(CONTENT_REGISTRY);
    world.timeline.segmentTick = 0;
    step(world, CONTENT_REGISTRY);
    expect(world.boss.active).toBe(true);
    expect(world.boss.bossId).toBe('boss_s1_colossus');

    // P2 burns all three lives; the first two deaths redeploy through untouched beacons.
    for (let death = 1; death <= 3; death++) {
      forceUnshieldedHit(world, CONTENT_REGISTRY, 1);
      expect(p2.lives).toBe(3 - death);
      if (death < 3) {
        expect(p2.status).toBe('DownedBeacon');
        stepProtected(world, CONTENT_REGISTRY, RESCUE_BEACON_FULL_TICKS, [0]);
        expect(p2.status).toBe('Alive');
      }
    }
    expect(p2.status).toBe('SittingOut');
    expect(p2.lives).toBe(0);
    expect(p1.status).toBe('Alive');
    expect(p1.lives).toBe(3);
    expect(world.phase).toBe('Playing'); // the sortie continues while P1 lives
    stepProtected(world, CONTENT_REGISTRY, 30, [0]);
    expect(world.phase).toBe('Playing');

    // A Retrofit Offer while P2 sits out must never deadlock: P2 is auto-confirmed.
    spawnPickup(world, 'retrofit_crate', p1.x, p1.y, 0);
    stepProtected(world, CONTENT_REGISTRY, 1, [0]);
    expect(world.phase).toBe('RetrofitOffer');
    expect(world.retrofitOffer.active).toBe(true);
    expect(world.retrofitOffer.confirmed[1]).toBe(true);
    expect(world.retrofitOffer.options[1]).toEqual([]);
    expect(world.retrofitOffer.confirmed[0]).toBe(false);
    expect(world.retrofitOffer.options[0]).toHaveLength(3);
    expect(eventTypes(world)).toContain('retrofit_offer_opened');
    expect(applyRetrofitCommand(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    expect(world.retrofitOffer.active).toBe(false);
    expect(world.phase).toBe('Playing');
    expect(p1.retrofits).toHaveLength(1);

    // P1 clears Sector 1 by defeating the Colossus.
    p1.weaponLevel = 3;
    p1.shieldCharges = p1.loadout.maxShieldCharges;
    p1.bombs = 4;
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = world.pools.enemies[i]!;
      if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
    }
    stepProtected(world, CONTENT_REGISTRY, 1, [0]);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.fullDismantled).toBe(true);
    expect(world.phase).toBe('Playing'); // still not a loss while P2 sits out
    const baseTurretSalvage = bossDef.parts.find((part) => part.role === 'turret')!.salvageReward;
    const turretSalvage = p1.retrofits.includes('rf_dismantle_specialist')
      ? scaleBps(baseTurretSalvage, 12_500)
      : baseTurretSalvage;
    const expectedSalvage = bossDef.salvageReward + bossDef.fullDismantleBonusSalvage + bossDef.parts.filter((part) => part.role === 'turret').length * turretSalvage;
    expect(world.economy.currentSectorSalvage).toBe(expectedSalvage);
    expect(world.economy.bankedRewards.newBlueprints).toEqual([bossDef.firstClearBlueprintId]);

    stepProtected(world, CONTENT_REGISTRY, SECTOR_CLEAR_GRACE_TICKS, [0]);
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
    expect(p1.shieldCharges).toBe(p1.loadout.maxShieldCharges);
    expect(p1.bombs).toBe(4);
    expect(p1.retrofits).toHaveLength(1);
    // Sector 1 earnings bank once; the hand-off opens a fresh offer for both pilots.
    expect(world.economy.bankedRewards.salvage).toBe(expectedSalvage);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual(['boss_s1_colossus']);
    expect(world.economy.bankedRewards.squadronXp).toBe(sector1.clearXpReward);
    expect(world.economy.currentSectorSalvage).toBe(0);
    expect(world.phase).toBe('RetrofitOffer');
    expect(world.retrofitOffer.confirmed).toEqual([false, false]);

    // Both pilots pick, clear the Sector 2 fixture and reach Victory on the 2-sector run.
    expect(applyRetrofitCommand(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    expect(applyRetrofitCommand(world, { atTick: world.tick, pilot: 1, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    expect(world.phase).toBe('Playing');
    for (let t = 0; t < 1_000 && world.phase === 'Playing'; t++) stepProtected(world, CONTENT_REGISTRY, 1, [0, 1]);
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
  it('one P icon advances BOTH pilots along the v0.5 ramping [1, 2, 3, 4, 5] curve (6 total to Lv 4 cap) with deterministic hit-stop and events', () => {
    expect(P_ICONS_FOR_NEXT_TIER).toEqual([1, 2, 3, 4, 5]);
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    // Expected [level, pProgress, hitStopTicks, eventType] after each of 6 icons from Lv 1 -> Lv 4 (rules.maxWeaponLevel = 4).
    const steps: readonly (readonly [number, number, number, 'weapon_level_up' | 'power_pickup'])[] = [
      [2, 0, 2, 'weapon_level_up'], // #1: Lv 1 -> Lv 2 (1 icon)
      [2, 1, 0, 'power_pickup'],    // #2: Lv 2+
      [3, 0, 2, 'weapon_level_up'], // #3: Lv 2 -> Lv 3 (2 icons)
      [3, 1, 0, 'power_pickup'],    // #4: Lv 3+
      [3, 2, 0, 'power_pickup'],    // #5: Lv 3++
      [4, 0, 4, 'weapon_level_up'], // #6: Lv 3 -> Lv 4 MAX (3 icons, 4t hit-stop)
    ];
    for (const [expLv, expProg, expHitStop, expEv] of steps) {
      while (world.hitStopTicks > 0) step(world, QUIET_REGISTRY);
      spawnPickup(world, 'power', p1.x, p1.y, 0);
      step(world, QUIET_REGISTRY);
      expect(p1.weaponLevel).toBe(expLv);
      expect(p2.weaponLevel).toBe(expLv);
      expect(p1.pProgress).toBe(expProg);
      expect(p2.pProgress).toBe(expProg);
      expect(world.hitStopTicks).toBe(expHitStop);
      const evs = tickEvents(world).filter((e) => e.type === expEv);
      expect(evs).toHaveLength(2);
      if (expEv === 'weapon_level_up' && expLv === 4) {
        expect(evs[0]!.kind).toBe('max');
      }
    }
    // Drain 4-tick MAX hit-stop, then collect a 10th surplus P icon: pays Squadron ONCE.
    stepN(world, QUIET_REGISTRY, 4);
    expect(world.hitStopTicks).toBe(0);
    p1.shieldCharges = 0;
    p2.shieldCharges = 0;
    p1.capacitorGauge = 0;
    p2.capacitorGauge = 0;
    const salvageBefore = world.economy.currentSectorSalvage;
    const scoreBefore = world.economy.score;
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(world.economy.currentSectorSalvage - salvageBefore).toBe(12);
    expect(world.economy.score - scoreBefore).toBe(1_000);
    expect(p1.capacitorGauge).toBe(30_000 + 20); // +30_000 surplus capacitor + 20 trickle
    expect(p2.capacitorGauge).toBe(30_000 + 20);
  });

  it('zero hit/death power loss: unshielded deaths at any tier preserve weaponLevel and emit zero weapon_level_down', () => {
    // Lv 1 solo death: no level drop -> no weapon_level_down event.
    const lv1World = makeWorld('solo');
    expect(lv1World.players[0].weaponLevel).toBe(1);
    forceUnshieldedHit(lv1World, QUIET_REGISTRY, 0);
    expect(eventTypes(lv1World)).not.toContain('weapon_level_down');

    // Lv 3 solo death without Power Retention -> v0.4 zero hit-loss preserves Lv 3 & pProgress!
    const lv3World = makeWorld('solo');
    lv3World.players[0].weaponLevel = 3;
    lv3World.players[0].pProgress = 2;
    forceUnshieldedHit(lv3World, QUIET_REGISTRY, 0);
    expect(lv3World.players[0].weaponLevel).toBe(3);
    expect(lv3World.players[0].pProgress).toBe(2);
    expect(eventTypes(lv3World)).not.toContain('weapon_level_down');

    // Lv 3 solo death WITH Power Retention -> keeps Lv 3 and emits zero weapon_level_down.
    const retainedWorld = makeWorld('solo', 'sec_1_emerald_foothills', SEED, {
      ...LOADOUT,
      modules: { ...LOADOUT.modules, avionics: { moduleId: 'mod_avio_power_retention', tier: 'standard' } },
    });
    retainedWorld.players[0].weaponLevel = 3;
    forceUnshieldedHit(retainedWorld, QUIET_REGISTRY, 0);
    expect(retainedWorld.players[0].weaponLevel).toBe(3);
    expect(eventTypes(retainedWorld)).not.toContain('weapon_level_down');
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

    const killAndMeasure = (): [number, number] => {
      const enemy = spawnStationaryEnemy(world, 0, 12, 1, 'enemy_scout_fighter');
      const before: [number, number] = [credit(p1), credit(p2)];
      for (let t = 0; t < 10 && enemy.active; t++) step(world, QUIET_REGISTRY, INPUT_BIT.FIRE, 0);
      expect(enemy.active, 'P1 shot the dummy down').toBe(false);
      return [credit(p1) - before[0], credit(p2) - before[1]];
    };

    // Both eligible: identical credit (kill + equal trickle).
    let [d1, d2] = killAndMeasure();
    expect(d1).toBe(d2);
    expect(d1).toBeGreaterThanOrEqual(killCapacitor);
    expect(p1.stats.kills).toBe(1);

    // P2 under i-frames: only P1 is credited (trickle is gated too).
    p2.iFrames = 30;
    [d1, d2] = killAndMeasure();
    expect(d1).toBeGreaterThanOrEqual(killCapacitor);
    expect(d2).toBe(0);

    // P2 under capacitor lockout: only P1 is credited.
    p2.iFrames = 0;
    p2.capacitorLockoutTicks = 30;
    [d1, d2] = killAndMeasure();
    expect(d1).toBeGreaterThanOrEqual(killCapacitor);
    expect(d2).toBe(0);
    expect(p2.stats.kills).toBe(0); // the shooter owns the kill, the Squadron shares the charge

    // Medals charge both pilots' capacitors equally.
    p2.capacitorLockoutTicks = 0;
    const before: [number, number] = [credit(p1), credit(p2)];
    spawnPickup(world, 'medal', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    const [m1, m2] = [credit(p1) - before[0], credit(p2) - before[1]];
    expect(m1).toBe(m2);
    expect(m1).toBeGreaterThanOrEqual(12_000);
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
    // v0.6 tight bomb economy: with a full shield only 25% of the graze units overflow into bomb fragments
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

  it('Graze Siphon rides the capacitor rate bonus: +50% ceiling with Overcharge, 0-upgrade lock on the Phantom, tier-specific units', () => {
    const siphon = (airframeId: 'chassis_balanced' | 'chassis_interceptor' | 'chassis_phantom', tier: 'standard' | 'military' | 'prototype'): PilotLoadout => ({
      ...LOADOUT,
      airframeId,
      modules: { ...LOADOUT.modules, shield_core: { moduleId: 'mod_shield_graze_siphon', tier } },
    });
    expect(CAPACITOR_GRAZE_BASE).toBe(3_000);
    expect(MAX_CAPACITOR_BONUS_BPS).toBe(5_000);
    expect(MODULES.mod_shield_graze_siphon.tiers.map((t) => (t.behavior.kind === 'graze_siphon' ? t.behavior.grazeBonusBps : -1))).toEqual([2_500, 3_500, 5_000]);
    const TRICKLE = 20;
    const BOMB_FRAGS = 1_500;

    /**
     * One graze on a fresh co-op world: [P1 graze capacitor units (trickle/direct bomb frags excluded), P2 credit].
     * With a full shield only BOMB_OVERFLOW_RATE_BPS (25%) of the scaled units overflow into bomb fragments, so
     * full-shield cases measure 25% of the pure capacitor credit; `shieldsEmpty` routes the credit 1:1 into the gauge.
     */
    const grazeCredit = (loadout: PilotLoadout, retrofit: boolean, shieldsEmpty = false): [number, number] => {
      const world = makeWorld('coop', 'sec_1_emerald_foothills', SEED, loadout);
      const p1 = world.players[0];
      const p2 = world.players[1];
      for (const p of world.players) {
        // Full shields route the credit 1:1 into bomb fragments, so `credit()` still measures it.
        if (shieldsEmpty) p.shieldCharges = 0;
        p.capacitorGauge = 0;
        p.bombFragmentGauge = 0;
      }
      if (retrofit) p1.retrofits.push('rf_graze_overcharge');
      spawnStationaryBullet(world, 0, 0, 10);
      const before: [number, number] = [credit(p1), credit(p2)];
      step(world, QUIET_REGISTRY);
      expect(p1.stats.grazes).toBe(1);
      expect(p2.stats.grazes).toBe(0);
      expect((p1.loadout.flags & LOADOUT_FLAG.GRAZE_SIPHON) !== 0).toBe(true);
      // P2 (same loadout, never grazing) isolates the per-tick trickle, airframe bonus included.
      const trickle = credit(p2) - before[1];
      return [credit(p1) - before[0] - trickle - BOMB_FRAGS, trickle];
    };

    expect(BOMB_OVERFLOW_RATE_BPS).toBe(2_500);
    // MK-I (0 bps) + Standard siphon (+2_500 bps): 3_000 x 1.25 = 3_750, of which 25% (937) overflows a full shield.
    let [units, other] = grazeCredit(siphon('chassis_balanced', 'standard'), false);
    expect(units).toBe(scaleBps(3_750, BOMB_OVERFLOW_RATE_BPS));
    expect(units).toBe(937);
    expect(scaleBps(CAPACITOR_GRAZE_BASE, BPS_ONE + 2_500)).toBe(3_750);
    expect(other).toBe(0); // P2 never grazed and holds a full shield: v0.6 trickle never credits
    // Out of shields the graze itself doubles (6_000) and Standard siphon (+25%) applies once: 7_500 (1:1 into the gauge).
    [units, other] = grazeCredit(siphon('chassis_balanced', 'standard'), false, true);
    expect(units).toBe(7_500);
    expect(other).toBe(TRICKLE); // empty shields: P2 trickle credits the gauge normally
    // Overcharge (+2_500 bps) sums with Standard (+2_500 bps) right onto the +50% ceiling: 4_500 -> 25% = 1_125.
    [units] = grazeCredit(siphon('chassis_balanced', 'standard'), true);
    expect(units).toBe(scaleBps(4_500, BOMB_OVERFLOW_RATE_BPS));
    expect(units).toBe(1_125);
    // Military (+3_500 bps, shieldsEmpty isolates pure capacitor without full-shield +25% bomb-frag overflow): 6_000 x 1.35 = 8_100.
    [units] = grazeCredit(siphon('chassis_balanced', 'military'), false, true);
    expect(units).toBe(8_100);
    // Prototype (+5_000 bps) + Overcharge (+2_500 bps) still clamps strictly at +50% (shieldsEmpty: 6_000 x 1.50 = 9_000).
    [units] = grazeCredit(siphon('chassis_balanced', 'prototype'), true, true);
    expect(units).toBe(9_000);
    // Interceptor (+1_500 bps airframe bonus) + Standard siphon (+2_500 bps): 3_000 x 1.40 = 4_200 -> 25% = 1_050.
    [units] = grazeCredit(siphon('chassis_interceptor', 'standard'), false);
    expect(units).toBe(scaleBps(4_200, BOMB_OVERFLOW_RATE_BPS));
    expect(units).toBe(1_050);
    // Interceptor (+1_500 bps) + Military (+3_500 bps) + Overcharge (+2_500 bps) clamps at +50% (shieldsEmpty: 9_000).
    [units] = grazeCredit(siphon('chassis_interceptor', 'military'), true, true);
    expect(units).toBe(9_000);
    // Phantom 0-upgrade lock: no airframe bonus, no siphon, no Overcharge -> the bare 3_000, of which 25% (750) overflows.
    [units] = grazeCredit(siphon('chassis_phantom', 'prototype'), true);
    expect(units).toBe(scaleBps(3_000, BOMB_OVERFLOW_RATE_BPS));
    expect(units).toBe(750);
  });

  it('a rescued Lv 4 pilot banks P icons on the beacon and pays the Squadron surplus exactly once on redeploy', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p2.weaponLevel = 4;
    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p2.status).toBe('DownedBeacon');
    expect(p2.beacon.preDeathLevel).toBe(4);
    // Partner touch: the redeploy restores the pre-death tier (Lv 4), so banked icons can only be surplus.
    p1.x = p2.beacon.x;
    p1.y = p2.beacon.y;
    step(world, QUIET_REGISTRY);
    expect(p2.beacon.touchedByPartner).toBe(true);
    // P1 (Lv 1) catches a power icon while P2 is down: v0.5 1 P levels P1 to Lv 2 (2t hit-stop), P2 banks it (no surplus yet).
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(p1.weaponLevel).toBe(2);
    expect(p1.pProgress).toBe(0);
    expect(p2.beacon.interveningPIcons).toBe(1);
    while (world.hitStopTicks > 0) step(world, QUIET_REGISTRY);
    let salvageBefore = world.economy.currentSectorSalvage;
    let scoreBefore = world.economy.score;
    let ticks = 0;
    while (p2.status === 'DownedBeacon' && ticks < RESCUE_BEACON_FAST_TICKS + 2) {
      salvageBefore = world.economy.currentSectorSalvage;
      scoreBefore = world.economy.score;
      step(world, QUIET_REGISTRY);
      ticks += 1;
    }
    expect(p2.status).toBe('Alive');
    expect(ticks).toBeLessThanOrEqual(RESCUE_BEACON_FAST_TICKS + 1);
    expect(p2.weaponLevel).toBe(4); // pre-death tier, capped
    expect(p2.pProgress).toBe(0); // the surplus icon never advances a max-tier pilot
    // Exactly one surplus payout on the redeploy tick (1_000 score x1.00, +12 Salvage).
    expect(world.economy.currentSectorSalvage - salvageBefore).toBe(12);
    expect(world.economy.score - scoreBefore).toBe(1_000);
    // Nothing further is paid afterwards.
    stepN(world, QUIET_REGISTRY, 30);
    expect(world.economy.currentSectorSalvage).toBe(salvageBefore + 12);
  });

  it('a power icon that can only ever be surplus (max-level partner, touched Lv 4 beacon) pays once and is NOT banked', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p1.weaponLevel = 4;
    p2.weaponLevel = 4;
    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    p1.x = p2.beacon.x;
    p1.y = p2.beacon.y;
    step(world, QUIET_REGISTRY);
    expect(p2.beacon.touchedByPartner).toBe(true);
    const salvageBefore = world.economy.currentSectorSalvage;
    const scoreBefore = world.economy.score;
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    // Single surplus payout from P1's max tier; P2 banks nothing (it would be surplus on redeploy).
    expect(world.economy.currentSectorSalvage - salvageBefore).toBe(12);
    expect(world.economy.score - scoreBefore).toBe(1_000);
    expect(p2.beacon.interveningPIcons).toBe(0);
    // Redeploy pays nothing more.
    let ticks = 0;
    while (p2.status === 'DownedBeacon' && ticks < RESCUE_BEACON_FAST_TICKS + 2) {
      step(world, QUIET_REGISTRY);
      ticks += 1;
    }
    expect(p2.status).toBe('Alive');
    expect(p2.weaponLevel).toBe(4);
    expect(world.economy.currentSectorSalvage).toBe(salvageBefore + 12);
    expect(world.economy.score).toBe(scoreBefore + 1_000);

    // An untouched Lv 4 beacon also redeploys at Lv 4 (v0.4 zero death power loss), so a surplus icon is NOT banked and pays strictly once.
    const world2 = makeWorld('coop');
    const q1 = world2.players[0];
    const q2 = world2.players[1];
    q1.weaponLevel = 4;
    q2.weaponLevel = 4;
    forceUnshieldedHit(world2, QUIET_REGISTRY, 1);
    const salvage2 = world2.economy.currentSectorSalvage;
    spawnPickup(world2, 'power', q1.x, q1.y, 0);
    step(world2, QUIET_REGISTRY);
    expect(world2.economy.currentSectorSalvage - salvage2).toBe(12); // P1's surplus, once
    expect(q2.beacon.interveningPIcons).toBe(0); // not banked: untouched redeploy stays Lv 4
    stepN(world2, QUIET_REGISTRY, RESCUE_BEACON_FULL_TICKS);
    expect(q2.status).toBe('Alive');
    expect(q2.weaponLevel).toBe(4);
    expect(q2.pProgress).toBe(0);
    expect(world2.economy.currentSectorSalvage).toBe(salvage2 + 12); // no second payout

    // Even if P1 (Lv 4) collects an icon BEFORE touching P2's Lv 4 beacon and touches it afterwards,
    // the already-paid icon must NEVER pay Squadron surplus a second time on redeploy!
    const world3 = makeWorld('coop');
    const r1 = world3.players[0];
    const r2 = world3.players[1];
    r1.weaponLevel = 4;
    r2.weaponLevel = 4;
    forceUnshieldedHit(world3, QUIET_REGISTRY, 1);
    const salvage3 = world3.economy.currentSectorSalvage;
    spawnPickup(world3, 'power', r1.x, r1.y, 0);
    step(world3, QUIET_REGISTRY);
    expect(world3.economy.currentSectorSalvage - salvage3).toBe(12);
    r1.x = r2.beacon.x;
    r1.y = r2.beacon.y;
    step(world3, QUIET_REGISTRY);
    expect(r2.beacon.touchedByPartner).toBe(true);
    stepN(world3, QUIET_REGISTRY, RESCUE_BEACON_FAST_TICKS + 2);
    expect(r2.status).toBe('Alive');
    expect(r2.weaponLevel).toBe(4);
    expect(world3.economy.currentSectorSalvage).toBe(salvage3 + 12); // zero double-pay
  });

  it('both pilots 1 pip short of Lv 4: P1 touches P2 beacon, collects 2 icons, P2 redeploys -> strictly 1x Squadron surplus', () => {
    const world = makeWorld('coop');
    const p1 = world.players[0];
    const p2 = world.players[1];
    p1.weaponLevel = 3;
    p1.pProgress = 3; // 1 pip short of Lv 4 on v0.4 [2, 3, 4, 5, 6] curve
    p2.weaponLevel = 3;
    p2.pProgress = 3;

    forceUnshieldedHit(world, QUIET_REGISTRY, 1);
    expect(p2.status).toBe('DownedBeacon');
    expect(p2.beacon.preDeathLevel).toBe(3);
    expect(p2.beacon.preDeathPProgress).toBe(3);

    // P1 touches P2's beacon so P2 will redeploy at Lv 3++ (1 pip short of Lv 4).
    p1.x = p2.beacon.x;
    p1.y = p2.beacon.y;
    step(world, QUIET_REGISTRY);
    expect(p2.beacon.touchedByPartner).toBe(true);

    const salvageBefore = world.economy.currentSectorSalvage;
    const scoreBefore = world.economy.score;

    // Icon #1: advances P1 from Lv 3++ -> Lv 4 (unpaid, 4t MAX hit-stop); banked on P2 beacon.
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(p1.weaponLevel).toBe(4);
    expect(p1.pProgress).toBe(0);
    expect(p2.beacon.interveningPIcons).toBe(1);
    expect(p2.beacon.interveningPaidPIcons).toBe(0);
    expect(world.economy.currentSectorSalvage).toBe(salvageBefore);
    expect(world.economy.score).toBe(scoreBefore);

    // Drain MAX hit-stop before collecting icon #2.
    stepN(world, QUIET_REGISTRY, 4);
    expect(world.hitStopTicks).toBe(0);

    // Icon #2: P1 is already Lv 4, so Squadron surplus pays ONCE (+1,000 score / +12 salvage);
    // P2 banks it as a paid intervening icon.
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    step(world, QUIET_REGISTRY);
    expect(p2.beacon.interveningPIcons).toBe(2);
    expect(p2.beacon.interveningPaidPIcons).toBe(1);
    expect(world.economy.currentSectorSalvage - salvageBefore).toBe(12);
    expect(world.economy.score - scoreBefore).toBe(1_000);

    // Redeploy P2: unpaid icon #1 must be applied FIRST (Lv 3++ -> Lv 4), then paid icon #2
    // is consumed as already-paid surplus with ZERO second Squadron payout!
    let ticks = 0;
    while (p2.status === 'DownedBeacon' && ticks < RESCUE_BEACON_FAST_TICKS + 2) {
      step(world, QUIET_REGISTRY);
      ticks += 1;
    }
    expect(p2.status).toBe('Alive');
    expect(p2.weaponLevel).toBe(4);
    expect(p2.pProgress).toBe(0);
    expect(world.economy.currentSectorSalvage - salvageBefore).toBe(12);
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
    world.timeline.segmentIndex = bossSegmentIndex(CONTENT_REGISTRY);
    world.timeline.segmentTick = 0;
    return world;
  }

  it('HP is exactly 1.8× (1_008_000 vs 560_000 SubHp) and boss bullet counts over 600 attack ticks are identical', () => {
    expect(COOP_BOSS_HP_SCALE_BPS).toBe(18_000);
    expect(BOSSES.boss_s1_colossus.coopHpScaleBps).toBe(18_000);
    const solo = spawnBossWorld('solo');
    const coop = spawnBossWorld('coop');
    step(solo, CONTENT_REGISTRY);
    step(coop, CONTENT_REGISTRY);
    expect(solo.boss.active).toBe(true);
    expect(coop.boss.active).toBe(true);

    const soloHp = bossPartMaxHpSum(solo);
    const coopHp = bossPartMaxHpSum(coop);
    expect(soloHp).toBe(680_000);
    expect(coopHp).toBe(1_224_000);
    expect(coopHp).toBe(scaleBps(soloHp, COOP_BOSS_HP_SCALE_BPS));
    expect(solo.boss.coreMaxHpSub).toBe(420_000);
    expect(coop.boss.coreMaxHpSub).toBe(756_000);

    // 120 entry ticks + 600+ attack ticks (long enough for the phase-0 co-op escort wave at 600t).
    const ATTACK_TICKS = 600;
    const RUN_TICKS = 760;
    const soloBossSeries: number[] = [];
    const coopBossSeries: number[] = [];
    const soloTotalSeries: number[] = [];
    const coopTotalSeries: number[] = [];
    for (let t = 0; t < RUN_TICKS; t++) {
      stepProtected(solo, CONTENT_REGISTRY, 1, [0]);
      stepProtected(coop, CONTENT_REGISTRY, 1, [0, 1]);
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
    step(solo, CONTENT_REGISTRY);
    step(coop, CONTENT_REGISTRY);
    stepProtected(solo, CONTENT_REGISTRY, 760, [0]);
    stepProtected(coop, CONTENT_REGISTRY, 760, [0, 1]);
    expect(flankEscorts(coop)).toHaveLength(2);
    expect(flankEscorts(solo)).toHaveLength(0);
    for (const e of flankEscorts(coop)) expect(e.active).toBe(true);
    // The content marks them coopOnly on the boss phase and on the Sector 2 wave script.
    const bossCoopOnly = BOSSES.boss_s1_colossus.phases.flatMap((phase) => phase.spawnEvents).filter((ev) => ev.coopOnly === true);
    expect(bossCoopOnly.map((ev) => ev.enemyId)).toEqual(['enemy_flank_interceptor', 'enemy_flank_interceptor']);
    const waveCoopOnly = CONTENT_REGISTRY.sectors[SEC_2_TEST_FIXTURE_ID]!.segments.flatMap((seg) => (seg.kind === 'fixed_set_piece' ? seg.events : [])).filter((ev) => ev.coopOnly === true);
    expect(waveCoopOnly.map((ev) => ev.enemyId)).toEqual(['enemy_flank_interceptor']);
  });

  it('a wave-script coopOnly escort pays 0 Salvage on kill (unified 1× Squadron payout)', () => {
    const world = makeWorld('coop', SEC_2_TEST_FIXTURE_ID);
    const p1 = world.players[0];
    const p2 = world.players[1];
    stepProtected(world, CONTENT_REGISTRY, 61, [0, 1]); // fixture tick 60 spawns the coopOnly flank interceptor
    const escorts = world.pools.enemies.filter((e) => e.active && e.enemyId === 'enemy_flank_interceptor');
    expect(escorts).toHaveLength(1);
    expect(escorts[0]!.coopOnly).toBe(true);
    const salvageBefore = world.economy.currentSectorSalvage;
    const scoreBefore = world.economy.score;
    escorts[0]!.hpSub = 0;
    stepProtected(world, CONTENT_REGISTRY, 1, [0, 1]);
    expect(escorts[0]!.active).toBe(false);
    expect(world.economy.currentSectorSalvage).toBe(salvageBefore); // 0 Salvage
    expect(world.economy.score).toBeGreaterThan(scoreBefore);
    // Solo never sees the escort at all.
    const solo = makeWorld('solo', SEC_2_TEST_FIXTURE_ID);
    stepProtected(solo, CONTENT_REGISTRY, 61, [0]);
    expect(solo.pools.enemies.filter((e) => e.active && e.enemyId === 'enemy_flank_interceptor')).toHaveLength(0);
    expect(p1.status).toBe('Alive');
    expect(p2.status).toBe('Alive');
  });

  it('a boss phase-add coopOnly escort pays 0 Salvage on kill', () => {
    const coop = spawnBossWorld('coop');
    step(coop, CONTENT_REGISTRY);
    stepProtected(coop, CONTENT_REGISTRY, 760, [0, 1]);
    const escorts = flankEscorts(coop);
    expect(escorts).toHaveLength(2);
    for (const e of escorts) expect(e.coopOnly, 'boss add inherits coopOnly').toBe(true);
    const salvageBefore = coop.economy.currentSectorSalvage;
    escorts[0]!.hpSub = 0;
    stepProtected(coop, CONTENT_REGISTRY, 1, [0, 1]);
    expect(coop.economy.currentSectorSalvage).toBe(salvageBefore);
  });

  it('a stage coopOnly escort carries 0 Capacitor: killing it credits both pilots (iFrames === 0) nothing beyond the trickle', () => {
    const world = makeWorld('coop', SEC_2_TEST_FIXTURE_ID);
    const p1 = world.players[0];
    const p2 = world.players[1];
    expect(ENEMIES.enemy_flank_interceptor.capacitorValue).toBe(5_000); // the escort's archetype DOES pay capacitor
    stepProtected(world, CONTENT_REGISTRY, 61, [0, 1]); // fixture tick 60 spawns the coopOnly flank interceptor
    const escort = world.pools.enemies.find((e) => e.active && e.enemyId === 'enemy_flank_interceptor');
    expect(escort).toBeDefined();
    expect(escort!.coopOnly).toBe(true);
    expect(escort!.salvageValue).toBe(0);
    expect(escort!.capacitorValue).toBe(0);
    // Both pilots fully eligible for credit on the kill tick (no i-frames, no lockout, empty gauge).
    for (const p of world.players) {
      p.iFrames = 0;
      p.capacitorLockoutTicks = 0;
      p.shieldCharges = 0;
      p.capacitorGauge = 0;
      p.bombFragmentGauge = 0;
    }
    const salvageBefore = world.economy.currentSectorSalvage;
    for (const b of world.pools.enemyBullets) b.active = false;
    const before: [number, number] = [credit(p1), credit(p2)];
    escort!.hpSub = 0;
    step(world, CONTENT_REGISTRY); // NOT protected: iFrames are 0 on the kill tick
    expect(escort!.active).toBe(false);
    expect(credit(p1) - before[0]).toBe(20); // trickle only: 0 kill capacitor
    expect(credit(p2) - before[1]).toBe(20);
    expect(world.economy.currentSectorSalvage).toBe(salvageBefore);
    for (const p of world.players) expect(p.status).toBe('Alive');
  });

  it('a non-coopOnly wave enemy still pays its archetype Capacitor (the 0 is specific to coopOnly)', () => {
    const world = makeWorld('coop', SEC_2_TEST_FIXTURE_ID);
    const p1 = world.players[0];
    const p2 = world.players[1];
    // Fixture tick 30 spawns two scout fighters (the second at tick 70): paid enemies, not coopOnly.
    stepProtected(world, CONTENT_REGISTRY, 31, [0, 1]);
    const paid = world.pools.enemies.find((e) => e.active && e.enemyId === 'enemy_scout_fighter');
    expect(paid).toBeDefined();
    expect(paid!.coopOnly).toBe(false);
    expect(paid!.capacitorValue).toBe(ENEMIES.enemy_scout_fighter.capacitorValue);
    expect(paid!.salvageValue).toBe(ENEMIES.enemy_scout_fighter.salvageValue);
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
    step(world, CONTENT_REGISTRY);
    expect(paid!.active).toBe(false);
    expect(credit(p1) - before[0]).toBeGreaterThanOrEqual(ENEMIES.enemy_scout_fighter.capacitorValue);
    expect(credit(p2) - before[1]).toBeGreaterThanOrEqual(ENEMIES.enemy_scout_fighter.capacitorValue);
    expect(p1.status).toBe('Alive');
    expect(p2.status).toBe('Alive');
  });

  it('boss bullet counts stay identical between solo and co-op past tick 900: coopOnly escorts never fire', () => {
    const solo = spawnBossWorld('solo');
    const coop = spawnBossWorld('coop');
    step(solo, CONTENT_REGISTRY);
    step(coop, CONTENT_REGISTRY);
    // 120 entry ticks + 1_000 attack ticks: the phase-0 co-op escorts (spawned at 600t, first shot at +45t) would
    // have fired well before the window ends if they carried attack timers.
    const RUN_TICKS = 1_120;
    let escortShots = 0;
    for (let t = 0; t < RUN_TICKS; t++) {
      stepProtected(solo, CONTENT_REGISTRY, 1, [0]);
      stepProtected(coop, CONTENT_REGISTRY, 1, [0, 1]);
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

  it('the boss payout is exactly 1× the Solo payout (salvage, blueprint, cleared ids, banked rewards)', () => {
    const solo = spawnBossWorld('solo');
    const coop = spawnBossWorld('coop');
    step(solo, CONTENT_REGISTRY);
    step(coop, CONTENT_REGISTRY);
    // Equal fight length on both sides; the co-op escorts stay airborne (never killed for salvage).
    stepProtected(solo, CONTENT_REGISTRY, 130, [0]);
    stepProtected(coop, CONTENT_REGISTRY, 130, [0, 1]);

    for (const world of [solo, coop]) {
      for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
        const slot = world.pools.enemies[i]!;
        if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
      }
    }
    stepProtected(solo, CONTENT_REGISTRY, 1, [0]);
    stepProtected(coop, CONTENT_REGISTRY, 1, [0, 1]);
    expect(solo.boss.defeated).toBe(true);
    expect(coop.boss.defeated).toBe(true);
    expect(solo.boss.fullDismantled).toBe(true);
    expect(coop.boss.fullDismantled).toBe(true);
    const bossDef = BOSSES.boss_s1_colossus;
    const turretSum = bossDef.parts
      .filter((p) => p.role !== 'core')
      .reduce((sum, p) => sum + p.salvageReward, 0);
    const expected = bossDef.salvageReward + bossDef.fullDismantleBonusSalvage + turretSum;
    expect(solo.economy.currentSectorSalvage).toBe(expected);
    expect(coop.economy.currentSectorSalvage).toBe(solo.economy.currentSectorSalvage);
    expect(coop.economy.bankedRewards.newBlueprints).toEqual(solo.economy.bankedRewards.newBlueprints);
    expect(coop.economy.bankedRewards.clearedBossIds).toEqual(solo.economy.bankedRewards.clearedBossIds);
    expect(coop.economy.bankedRewards.blueprintFragments).toBe(solo.economy.bankedRewards.blueprintFragments);

    // Banked at the sector hand-off: identical Squadron payout, 1×.
    stepProtected(solo, CONTENT_REGISTRY, SECTOR_CLEAR_GRACE_TICKS, [0]);
    stepProtected(coop, CONTENT_REGISTRY, SECTOR_CLEAR_GRACE_TICKS, [0, 1]);
    expect(solo.timeline.sectorId).toBe(SEC_2_TEST_FIXTURE_ID);
    expect(coop.timeline.sectorId).toBe(SEC_2_TEST_FIXTURE_ID);
    expect(coop.economy.bankedRewards.salvage).toBe(solo.economy.bankedRewards.salvage);
    expect(coop.economy.bankedRewards.squadronXp).toBe(solo.economy.bankedRewards.squadronXp);
    expect(coop.economy.bankedRewards.blueprintFragments).toBe(solo.economy.bankedRewards.blueprintFragments);
    expect(solo.phase).toBe('RetrofitOffer');
    expect(coop.phase).toBe('RetrofitOffer');
  });
});
