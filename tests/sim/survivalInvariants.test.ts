/**
 * v0.1a-G4 Exit Gate — automated survival invariants: zero-credit capacitor during
 * every invulnerability window, the boss-stall trickle gate, the PendingDeathbomb
 * window, the 10 s 2-Shatter Breaker, the zero-credit ShatterPulse, the 60 s
 * charge-mint floor, death refills, the swept afterburner dash, EMP / boss bomb caps,
 * the shared beam graze cap and the Shark Fire hard leading-edge cap.
 */
import { describe, expect, it } from 'vitest';
import type { PilotLoadout } from '@content/saveTypes';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { LOADOUT_FLAG, type ResolvedPilotLoadout } from '@content/types';
import {
  BASE_STARTING_LIVES,
  BEAM_GRAZE_COOLDOWN_TICKS,
  BOMB_BOSS_DAMAGE_CAP_SUB,
  BOMB_EMP_MAX_BULLETS,
  BOMB_POST_BLAST_IFRAMES_TICKS,
  CAPACITOR_GRAZE_BASE,
  CAPACITOR_LOCKOUT_TICKS,
  CAPACITOR_MEDAL_BASE,
  CAPACITOR_TRICKLE_PER_TICK,
  DEATHBOMB_WINDOW_TICKS,
  FX_SCALE,
  GAUGE_FULL,
  MIN_CHARGE_RECHARGE_TICKS,
  RESPAWN_IFRAMES_TICKS,
  SECTOR_CLEAR_GRACE_TICKS,
  SHARK_FIRE_MAX_EDGE_FX,
  SHATTER_BREAKER_WINDOW_TICKS,
  SHATTER_CHAIN_WINDOW_TICKS,
  SHATTER_IFRAMES_BASE_TICKS,
  SHATTER_IFRAMES_CHAIN_TICKS,
  SHATTER_PULSE_R_FX,
  TICK_NEVER,
} from '@sim/constants';
import { fxSegmentHitsCircle } from '@sim/math/fixed';
import { allocEnemy, allocEnemyBullet, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { snapshotBossArmorAtTickStart, spawnBoss } from '@sim/systems/boss';
import { creditCapacitor, type CapSource } from '@sim/systems/capacitor';
import {
  stepBombsAndDeathbombs,
  stepCollisionsShatterAndBeacons,
  stepGrazeRing,
  stepPlayerDamageAndKills,
} from '@sim/systems/combat';
import { computeSortieMultiplierBps } from '@sim/systems/economy';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { stepInputAndTimers } from '@sim/systems/input';
import { stepPlayerMovement } from '@sim/systems/movement';
import { resolvePlayerLoadout } from '@sim/systems/progression';
import { stepWeaponsAndWingmen } from '@sim/systems/weapons';
import { stepWorld } from '@sim/step';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS, TEST_CONTENT_REGISTRY } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const BASE_LOADOUT: ResolvedPilotLoadout = {
  ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
  airframeId: 'chassis_balanced',
  primaryWeaponId: 'wpn_spread',
  primaryEvolutionId: null,
  secondaryWeaponId: null,
  secondaryEvolutionId: null,
  shieldCore: null,
  wingman: null,
  ordnance: null,
  avionics: null,
  weaponMasteryBps: 0,
  verticalDpsBonusBps: 0,
  capacitorRateBonusBps: 0,
  maxShieldCharges: 2,
  startingBombs: 2,
  maxBombs: 5,
  moveSpeedFx: 640,
  focusSpeedFx: 256,
  swapRampTicks: 15,
  avionicsCooldownTicks: 0,
  bombBossDamageCapSub: BOMB_BOSS_DAMAGE_CAP_SUB,
  empBulletCap: BOMB_EMP_MAX_BULLETS,
  shatterLockoutTicks: 0,
  flags: 0,
};

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function makeWorld(overrides: Partial<ResolvedPilotLoadout> = {}): WorldState {
  const loadout = { ...BASE_LOADOUT, ...overrides } as ResolvedPilotLoadout;
  return createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 1,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [loadout, null],
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: [0, 0],
  });
}

function p1(world: WorldState): PlayerState {
  return at(world.players, 0);
}

function spawnBullet(world: WorldState, x: number, y: number, overrides: Partial<EnemyBulletSlot> = {}): EnemyBulletSlot {
  const index = allocEnemyBullet(world);
  const b = at(world.pools.enemyBullets, index);
  b.x = x;
  b.y = y;
  b.radiusFx = 256;
  b.maxAgeTicks = 600;
  Object.assign(b, overrides);
  return b;
}

function activeBullets(world: WorldState): number {
  let count = 0;
  for (const b of world.pools.enemyBullets) if (b.active) count += 1;
  return count;
}

function eventTypes(world: WorldState): string[] {
  const out: string[] = [];
  for (let i = 0; i < world.events.count; i++) out.push(at(world.events.events, i).type);
  return out;
}

/** Delivers an unshielded hit with bombs available, entering `PendingDeathbomb` on Step 7. */
function armPendingDeathbomb(world: WorldState): void {
  const p = p1(world);
  p.shieldCharges = 0;
  p.bombs = 2;
  p.iFrames = 0;
  spawnBullet(world, p.x, p.y);
  stepCollisionsShatterAndBeacons(world, CONTENT_REGISTRY);
  expect(p.status).toBe('PendingDeathbomb');
  expect(p.deathbombWindowTicks).toBe(DEATHBOMB_WINDOW_TICKS);
}

/** Unshielded core hit while dashing across the bullet. */
function shatterHit(world: WorldState): void {
  const p = p1(world);
  p.iFrames = 0;
  spawnBullet(world, p.x, p.y);
  stepCollisionsShatterAndBeacons(world, CONTENT_REGISTRY);
}

/* ------------------------------------------------------------------ */
/* Zero-credit capacitor during all invulnerability windows            */
/* ------------------------------------------------------------------ */

describe('zero-credit capacitor gates', () => {
  const SOURCES: readonly CapSource[] = ['trickle', 'graze', 'kill', 'medal', 'tempest'];

  const GATES: readonly { readonly name: string; readonly apply: (p: PlayerState, world: WorldState) => void }[] = [
    { name: 'iFrames', apply: (p) => void (p.iFrames = BOMB_POST_BLAST_IFRAMES_TICKS) },
    { name: 'capacitorLockoutTicks', apply: (p) => void (p.capacitorLockoutTicks = CAPACITOR_LOCKOUT_TICKS) },
    { name: 'sectorClearGraceTicks', apply: (_p, world) => void (world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS) },
  ];

  const AMOUNTS: Readonly<Record<CapSource, number>> = {
    trickle: CAPACITOR_TRICKLE_PER_TICK,
    graze: CAPACITOR_GRAZE_BASE,
    kill: 30_000,
    medal: CAPACITOR_MEDAL_BASE,
    close_kill: 0,
    tempest: 150_000,
  };

  for (const gate of GATES) {
    for (const source of SOURCES) {
      it(`${source} credits 0 while ${gate.name} is active`, () => {
        const world = makeWorld();
        const p = p1(world);
        p.shieldCharges = 1;
        p.capacitorGauge = 1_000;
        gate.apply(p, world);
        expect(creditCapacitor(world, p, AMOUNTS[source], source)).toBe(0);
        expect(p.capacitorGauge).toBe(1_000);
      });
    }
  }

  it('ungated trickle / graze / kill / medal all credit', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 1;
    expect(creditCapacitor(world, p, CAPACITOR_TRICKLE_PER_TICK, 'trickle')).toBe(20);
    expect(creditCapacitor(world, p, CAPACITOR_GRAZE_BASE, 'graze')).toBe(3_000);
    expect(creditCapacitor(world, p, 30_000, 'kill')).toBe(30_000);
    expect(creditCapacitor(world, p, CAPACITOR_MEDAL_BASE, 'medal')).toBe(12_000);
    expect(p.capacitorGauge).toBe(45_020);
  });

  it('grazes credit +3_000 with a charge held and +6_000 when out of charges', () => {
    const withCharge = makeWorld();
    const pA = p1(withCharge);
    pA.shieldCharges = 1;
    spawnBullet(withCharge, pA.x + 8 * FX_SCALE, pA.y);
    stepGrazeRing(withCharge, CONTENT_REGISTRY);
    expect(pA.stats.grazes).toBe(1);
    expect(pA.capacitorGauge).toBe(3_000);

    const bare = makeWorld();
    const pB = p1(bare);
    pB.shieldCharges = 0;
    spawnBullet(bare, pB.x + 8 * FX_SCALE, pB.y);
    stepGrazeRing(bare, CONTENT_REGISTRY);
    expect(pB.stats.grazes).toBe(1);
    expect(pB.capacitorGauge).toBe(6_000);
  });

  it('the graze ring itself is skipped while invulnerable and credits 0 during lockout', () => {
    const invuln = makeWorld();
    const pA = p1(invuln);
    pA.shieldCharges = 1;
    pA.iFrames = 5;
    spawnBullet(invuln, pA.x + 8 * FX_SCALE, pA.y);
    stepGrazeRing(invuln, CONTENT_REGISTRY);
    expect(pA.stats.grazes).toBe(0);
    expect(pA.capacitorGauge).toBe(0);

    const locked = makeWorld();
    const pB = p1(locked);
    pB.shieldCharges = 1;
    pB.capacitorLockoutTicks = CAPACITOR_LOCKOUT_TICKS;
    spawnBullet(locked, pB.x + 8 * FX_SCALE, pB.y);
    stepGrazeRing(locked, CONTENT_REGISTRY);
    expect(pB.stats.grazes).toBe(1);
    expect(pB.capacitorGauge).toBe(0);
  });

  it('sector-clear invulnerability zeroes graze / bomb fragments / score and the final grace tick still blocks credit', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 1;
    world.timeline.sectorClearInvuln = true;
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;
    const bullet = spawnBullet(world, p.x + 8 * FX_SCALE, p.y);
    stepGrazeRing(world, CONTENT_REGISTRY);
    expect(bullet.grazedMask).toBe(0);
    expect(p.stats.grazes).toBe(0);
    expect(p.capacitorGauge).toBe(0);
    expect(p.bombFragmentGauge).toBe(0);
    expect(world.economy.score).toBe(0);
    expect(world.economy.grazeMomentumBps).toBe(0);

    // Final grace tick: Step 3 counts the grace down to 0 while invulnerability still holds.
    world.timeline.sectorClearGraceTicks = 0;
    expect(creditCapacitor(world, p, CAPACITOR_MEDAL_BASE, 'medal')).toBe(0);
    expect(creditCapacitor(world, p, CAPACITOR_TRICKLE_PER_TICK, 'trickle')).toBe(0);
    expect(p.capacitorGauge).toBe(0);

    // End to end: the sector hand-off tick itself credits nothing; the next sector resumes.
    world.timeline.sectorClearGraceTicks = 1;
    p.capacitorGauge = 0;
    stepWorld(world, 0, 0, TEST_CONTENT_REGISTRY);
    expect(world.timeline.sectorClearGraceTicks).toBe(0);
    expect(world.timeline.sectorClearInvuln).toBe(false);
    expect(p.capacitorGauge).toBe(0);
    expect(creditCapacitor(world, p, CAPACITOR_MEDAL_BASE, 'medal')).toBe(CAPACITOR_MEDAL_BASE);
  });
});

/* ------------------------------------------------------------------ */
/* Zero boss-stall trickle                                             */
/* ------------------------------------------------------------------ */

describe('boss segment trickle stall', () => {
  it('trickle credits 0 during a boss segment while kills / grazes / medals still credit', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 1;
    world.timeline.isBossSegment = true;
    expect(creditCapacitor(world, p, CAPACITOR_TRICKLE_PER_TICK, 'trickle')).toBe(0);
    expect(creditCapacitor(world, p, CAPACITOR_GRAZE_BASE, 'graze')).toBe(3_000);
    expect(creditCapacitor(world, p, 30_000, 'kill')).toBe(30_000);
    expect(creditCapacitor(world, p, CAPACITOR_MEDAL_BASE, 'medal')).toBe(12_000);
    expect(p.capacitorGauge).toBe(45_000);
  });
});

/* ------------------------------------------------------------------ */
/* PendingDeathbomb: frozen state, saves and expiry                    */
/* ------------------------------------------------------------------ */

describe('PendingDeathbomb', () => {
  it('freezes movement and firing and cannot re-arm on subsequent hits', () => {
    const world = makeWorld();
    const p = p1(world);
    armPendingDeathbomb(world);

    const x0 = p.x;
    const y0 = p.y;
    stepPlayerMovement(world, [INPUT_BIT.RIGHT | INPUT_BIT.UP, 0]);
    expect(p.x).toBe(x0);
    expect(p.y).toBe(y0);

    const shotsBefore = world.pools.playerShots.filter((s) => s.active).length;
    stepWeaponsAndWingmen(world, [INPUT_BIT.FIRE, 0], CONTENT_REGISTRY);
    expect(world.pools.playerShots.filter((s) => s.active).length).toBe(shotsBefore);
    expect(p.fireCooldownTicks).toBe(0);

    p.deathbombWindowTicks = 2;
    spawnBullet(world, p.x, p.y);
    stepCollisionsShatterAndBeacons(world, CONTENT_REGISTRY);
    expect(p.status).toBe('PendingDeathbomb');
    expect(p.deathbombWindowTicks).toBe(1);
    expect(p.shieldCharges).toBe(0);
    expect(p.stats.shatters).toBe(0);
  });

  it('pressing BOMB on every pending tick (T+1..T+3) saves the pilot', () => {
    for (let pressTick = 1; pressTick <= 3; pressTick++) {
      const world = makeWorld();
      const p = p1(world);
      p.shieldCharges = 0;
      p.bombs = 2;
      p.iFrames = 0;
      spawnBullet(world, p.x, p.y);
      stepWorld(world, 0, 0, CONTENT_REGISTRY);
      expect(p.status).toBe('PendingDeathbomb');

      for (let t = 1; t < pressTick; t++) stepWorld(world, 0, 0, CONTENT_REGISTRY);
      stepWorld(world, INPUT_BIT.BOMB, 0, CONTENT_REGISTRY);

      expect(p.status).toBe('Alive');
      expect(p.bombs).toBe(1);
      expect(p.iFrames).toBe(BOMB_POST_BLAST_IFRAMES_TICKS);
      expect(p.stats.deathbombs).toBe(1);
      expect(p.bombHolding).toBe(false);
      expect(eventTypes(world)).toContain('deathbomb_save');
      expect(eventTypes(world)).toContain('bomb_detonated');
    }
  });

  it('a bomb pressed on the hit tick (T+0) pre-empts the hit entirely', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 0;
    p.bombs = 2;
    p.iFrames = 0;
    spawnBullet(world, p.x, p.y);
    stepWorld(world, INPUT_BIT.BOMB, 0, CONTENT_REGISTRY);
    expect(p.status).toBe('Alive');
    expect(p.stats.deathbombs).toBe(0);
    expect(eventTypes(world)).toContain('bomb_launched');
  });

  it('failing to press through T+3 expires into finalizeUnshieldedDeath on T+4', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 0;
    p.bombs = 2;
    p.capacitorGauge = 123_456;
    p.iFrames = 0;
    spawnBullet(world, p.x, p.y);
    stepWorld(world, 0, 0, CONTENT_REGISTRY);
    expect(p.status).toBe('PendingDeathbomb');
    const gaugeAtHit = p.capacitorGauge;

    stepWorld(world, 0, 0, CONTENT_REGISTRY);
    stepWorld(world, 0, 0, CONTENT_REGISTRY);
    expect(p.status).toBe('PendingDeathbomb');
    expect(p.deathbombWindowTicks).toBe(1);

    stepWorld(world, 0, 0, CONTENT_REGISTRY);
    expect(eventTypes(world)).toContain('player_death');
    expect(p.lives).toBe(BASE_STARTING_LIVES - 1);
    expect(p.stats.deaths).toBe(1);
    expect(p.shieldCharges).toBe(0);
    expect(p.bombs).toBe(2);
    expect(p.capacitorGauge).toBe(gaugeAtHit);

    stepWorld(world, INPUT_BIT.BOMB, 0, CONTENT_REGISTRY);
    expect(p.stats.deathbombs).toBe(0);
    expect(p.lives).toBe(BASE_STARTING_LIVES - 1);
  });
});

/* ------------------------------------------------------------------ */
/* 10 s 2-Shatter Breaker (tri-core fixture)                           */
/* ------------------------------------------------------------------ */

describe('2-Shatter Breaker', () => {
  function triCoreWorld(): WorldState {
    return makeWorld({ maxShieldCharges: 3, startingBombs: 2 });
  }

  it('two shatters inside 600 t arm the breaker and the third hit bypasses the last charge', () => {
    const world = triCoreWorld();
    const p = p1(world);
    expect(p.shieldCharges).toBe(3);

    world.tick = 100;
    shatterHit(world);
    expect(p.shieldCharges).toBe(2);
    expect(p.iFrames).toBe(SHATTER_IFRAMES_BASE_TICKS);

    world.tick = SHATTER_CHAIN_WINDOW_TICKS;
    shatterHit(world);
    expect(p.shieldCharges).toBe(1);
    expect(p.iFrames).toBe(SHATTER_IFRAMES_CHAIN_TICKS);

    world.tick = SHATTER_BREAKER_WINDOW_TICKS;
    p.bombs = 2;
    p.iFrames = 0;
    spawnBullet(world, p.x, p.y);
    stepCollisionsShatterAndBeacons(world, CONTENT_REGISTRY);
    expect(p.status).toBe('PendingDeathbomb');
    expect(p.shieldCharges).toBe(1);
    expect(p.stats.shatters).toBe(2);
  });

  it('the lethal third hit kills outright when no bombs remain', () => {
    const world = triCoreWorld();
    const p = p1(world);
    world.tick = 0;
    shatterHit(world);
    world.tick = 200;
    shatterHit(world);
    expect(p.shieldCharges).toBe(1);
    world.tick = 500;
    p.bombs = 0;
    p.iFrames = 0;
    spawnBullet(world, p.x, p.y);
    stepCollisionsShatterAndBeacons(world, CONTENT_REGISTRY);
    expect(p.status).toBe('Alive');
    expect(p.lives).toBe(BASE_STARTING_LIVES - 1);
    expect(p.stats.shatters).toBe(2);
    expect(p.shieldCharges).toBe(0);
    expect(eventTypes(world)).toContain('player_death');
  });

  it('a third hit outside the 600 t window is absorbed normally', () => {
    const world = triCoreWorld();
    const p = p1(world);
    world.tick = 0;
    shatterHit(world);
    world.tick = 200;
    shatterHit(world);
    world.tick = SHATTER_BREAKER_WINDOW_TICKS + 200;
    p.iFrames = 0;
    shatterHit(world);
    expect(p.shieldCharges).toBe(0);
    expect(p.iFrames).toBe(SHATTER_IFRAMES_BASE_TICKS);
    expect(p.status).toBe('Alive');
  });
});

/* ------------------------------------------------------------------ */
/* Immediate zero-credit ShatterPulse                                  */
/* ------------------------------------------------------------------ */

describe('ShatterPulse', () => {
  it('clears bullets within 36 px on the same tick, credits 0 and trims sortie bonus by -25%', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 1;
    p.iFrames = 0;
    world.economy.medalChainBps = 10_000;
    const before = computeSortieMultiplierBps(world);
    expect(before).toBe(20_000);

    const inside = spawnBullet(world, p.x + 10 * FX_SCALE, p.y);
    const outside = spawnBullet(world, p.x + 60 * FX_SCALE, p.y);
    const beam = spawnBullet(world, p.x, p.y + 10 * FX_SCALE, { isBeam: true, logicalBeamId: 3 });
    const hitBullet = spawnBullet(world, p.x, p.y);

    stepCollisionsShatterAndBeacons(world, CONTENT_REGISTRY);

    expect(hitBullet.active).toBe(false);
    expect(inside.active).toBe(false);
    expect(outside.active).toBe(true);
    expect(beam.active).toBe(true);
    expect(p.capacitorGauge).toBe(0);
    expect(p.stats.grazes).toBe(0);
    expect(world.timeline.sectorNoHitValid).toBe(false);

    const pulse = world.pools.hazards.find((h) => h.active && h.kind === 'shatter_pulse');
    expect(pulse?.radiusFx).toBe(SHATTER_PULSE_R_FX);
    expect(pulse?.pilot).toBe(0);

    // Bonus 10_000 * 0.75 = 7_500 -> sortie mult 17_500 (x1.75), debt = 2_500.
    expect(world.economy.medalChainBps).toBe(10_000);
    expect(world.economy.shatterDebtBps).toBe(2_500);
    expect(computeSortieMultiplierBps(world)).toBe(17_500);
  });

  it('a graze-only x2.50 multiplier trims its bonus -25% to x2.125, and mixed chains split the trim', () => {
    const grazeOnly = makeWorld();
    const pA = p1(grazeOnly);
    pA.shieldCharges = 1;
    grazeOnly.economy.grazeMomentumBps = 15_000;
    expect(computeSortieMultiplierBps(grazeOnly)).toBe(25_000);
    shatterHit(grazeOnly);
    expect(grazeOnly.economy.grazeMomentumBps).toBe(11_250);
    expect(grazeOnly.economy.shatterDebtBps).toBe(0);
    expect(grazeOnly.economy.medalChainBps).toBe(0);
    expect(computeSortieMultiplierBps(grazeOnly)).toBe(21_250);

    // x2.50 from medal 5_000 + graze 10_000: bonus 15_000 -> 11_250 (medal 5_000 kept, graze trimmed to 6_250).
    const mixed = makeWorld();
    const pB = p1(mixed);
    pB.shieldCharges = 1;
    mixed.economy.medalChainBps = 5_000;
    mixed.economy.grazeMomentumBps = 10_000;
    expect(computeSortieMultiplierBps(mixed)).toBe(25_000);
    shatterHit(mixed);
    expect(mixed.economy.medalChainBps).toBe(5_000);
    expect(mixed.economy.grazeMomentumBps).toBe(6_250);
    expect(mixed.economy.shatterDebtBps).toBe(0);
    expect(computeSortieMultiplierBps(mixed)).toBe(21_250);

    // Below x1.00 there is nothing to halve.
    const floor = makeWorld();
    const pC = p1(floor);
    pC.shieldCharges = 1;
    shatterHit(floor);
    expect(floor.economy.shatterDebtBps).toBe(0);
    expect(floor.economy.grazeMomentumBps).toBe(0);
    expect(computeSortieMultiplierBps(floor)).toBe(10_000);
  });

  it('the 180 t shatter lockout zeroes every capacitor source', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 2;
    shatterHit(world);
    expect(p.capacitorLockoutTicks).toBe(CAPACITOR_LOCKOUT_TICKS);
    expect(creditCapacitor(world, p, CAPACITOR_TRICKLE_PER_TICK, 'trickle')).toBe(0);
    expect(creditCapacitor(world, p, CAPACITOR_GRAZE_BASE, 'graze')).toBe(0);
    expect(creditCapacitor(world, p, 30_000, 'kill')).toBe(0);
    expect(creditCapacitor(world, p, CAPACITOR_MEDAL_BASE, 'medal')).toBe(0);
    expect(p.capacitorGauge).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* 60-second first-mint floor                                          */
/* ------------------------------------------------------------------ */

describe('charge mint floor', () => {
  function dropFromMax(world: WorldState): PlayerState {
    const p = p1(world);
    p.shieldCharges = 2;
    shatterHit(world);
    expect(p.shieldCharges).toBe(1);
    expect(p.chargeMintCooldownTicks).toBe(MIN_CHARGE_RECHARGE_TICKS);
    p.capacitorGauge = GAUGE_FULL;
    return p;
  }

  function runUngatedTicks(world: WorldState, ticks: number): void {
    const p = p1(world);
    for (let i = 0; i < ticks; i++) {
      p.iFrames = 0;
      p.capacitorLockoutTicks = 0;
      world.timeline.sectorClearGraceTicks = 0;
      stepInputAndTimers(world, 0, 0, CONTENT_REGISTRY);
      world.tick += 1;
    }
  }

  it('a full gauge never mints before 3_600 un-gated ticks and never stockpiles over 100%', () => {
    const world = makeWorld();
    const p = dropFromMax(world);

    expect(creditCapacitor(world, p, 500_000, 'kill')).toBe(0);
    expect(p.capacitorGauge).toBe(GAUGE_FULL);

    runUngatedTicks(world, MIN_CHARGE_RECHARGE_TICKS - 1);
    expect(p.shieldCharges).toBe(1);
    expect(p.capacitorGauge).toBe(GAUGE_FULL);
    expect(p.chargeMintCooldownTicks).toBe(1);

    runUngatedTicks(world, 1);
    expect(p.shieldCharges).toBe(2);
    expect(p.capacitorGauge).toBe(0);
  });

  it('chargeMintCooldownTicks pauses during i-frames, lockout and sector-clear grace', () => {
    const world = makeWorld();
    const p = dropFromMax(world);
    p.chargeMintCooldownTicks = 1_000;

    for (let i = 0; i < 10; i++) {
      p.iFrames = 5;
      p.capacitorLockoutTicks = 0;
      world.timeline.sectorClearGraceTicks = 0;
      stepInputAndTimers(world, 0, 0, CONTENT_REGISTRY);
    }
    expect(p.chargeMintCooldownTicks).toBe(1_000);

    for (let i = 0; i < 10; i++) {
      p.iFrames = 0;
      p.capacitorLockoutTicks = 5;
      world.timeline.sectorClearGraceTicks = 0;
      stepInputAndTimers(world, 0, 0, CONTENT_REGISTRY);
    }
    expect(p.chargeMintCooldownTicks).toBe(1_000);

    for (let i = 0; i < 10; i++) {
      p.iFrames = 0;
      p.capacitorLockoutTicks = 0;
      world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;
      stepInputAndTimers(world, 0, 0, CONTENT_REGISTRY);
    }
    expect(p.chargeMintCooldownTicks).toBe(1_000);
  });
});

/* ------------------------------------------------------------------ */
/* Zero shield / bomb refill on death                                  */
/* ------------------------------------------------------------------ */

describe('death refills', () => {
  it('finalizeUnshieldedDeath keeps bombs and the capacitor gauge and never refills the shield', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 1;
    p.bombs = 3;
    p.capacitorGauge = 456_789;
    p.iFrames = 0;

    shatterHit(world);
    expect(p.shieldCharges).toBe(0);

    p.iFrames = 0;
    p.bombs = 3;
    spawnBullet(world, p.x, p.y);
    stepCollisionsShatterAndBeacons(world, CONTENT_REGISTRY);
    expect(p.status).toBe('PendingDeathbomb');

    p.deathbombWindowTicks = 1;
    stepCollisionsShatterAndBeacons(world, CONTENT_REGISTRY);

    expect(eventTypes(world)).toContain('player_death');
    expect(p.lives).toBe(BASE_STARTING_LIVES - 1);
    expect(p.status).toBe('Alive');
    expect(p.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(p.shieldCharges).toBe(0);
    expect(p.bombs).toBe(3);
    expect(p.capacitorGauge).toBe(456_789);
  });
});

/* ------------------------------------------------------------------ */
/* Final death banks the sector (abort forfeits it)                   */
/* ------------------------------------------------------------------ */

describe('final death banking', () => {
  it('GameOver banks 100% of the current-sector Salvage / XP / Fragment progress', () => {
    const world = makeWorld();
    const p = p1(world);
    p.lives = 1;
    p.shieldCharges = 0;
    p.bombs = 0;
    p.iFrames = 0;
    world.economy.currentSectorSalvage = 123;
    world.economy.currentSectorXp = 45;
    world.economy.currentSectorFragmentProgress = 250;
    world.economy.bankedRewards.salvage = 7;

    spawnBullet(world, p.x, p.y);
    stepWorld(world, 0, 0, CONTENT_REGISTRY);

    expect(eventTypes(world)).toContain('player_death');
    expect(p.status).toBe('Eliminated');
    expect(world.phase).toBe('GameOver');
    expect(world.economy.bankedRewards.salvage).toBe(7 + 123);
    expect(world.economy.bankedRewards.squadronXp).toBe(45);
    expect(world.economy.bankedRewards.blueprintFragments).toBe(2);
    expect(world.economy.currentSectorFragmentProgress).toBe(50);
    expect(world.economy.currentSectorSalvage).toBe(0);
    expect(world.economy.currentSectorXp).toBe(0);
  });

  it('an ordinary death that still leaves lives keeps the sector earnings unbanked', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 0;
    p.bombs = 0;
    p.iFrames = 0;
    world.economy.currentSectorSalvage = 123;
    world.economy.currentSectorFragmentProgress = 250;
    spawnBullet(world, p.x, p.y);
    stepWorld(world, 0, 0, CONTENT_REGISTRY);
    expect(p.lives).toBe(BASE_STARTING_LIVES - 1);
    expect(world.phase).toBe('Playing');
    expect(world.economy.bankedRewards.salvage).toBe(0);
    expect(world.economy.bankedRewards.blueprintFragments).toBe(0);
    expect(world.economy.currentSectorSalvage).toBe(123);
    expect(world.economy.currentSectorFragmentProgress).toBe(250);
  });
});

/* ------------------------------------------------------------------ */
/* Swept Afterburner Dash (3.2x, 10 t, 0 i-frames)                     */
/* ------------------------------------------------------------------ */

describe('afterburner dash sweep', () => {
  it('dash grants 10 ticks at 3.2x speed with zero i-frames', () => {
    const world = makeWorld({ flags: LOADOUT_FLAG.AFTERBURNER_DASH, avionicsCooldownTicks: 300 });
    const p = p1(world);
    p.avionicsCooldownRemaining = 0;
    p.iFrames = 0;
    stepInputAndTimers(world, INPUT_BIT.ACTIVE | INPUT_BIT.UP, 0, CONTENT_REGISTRY);
    expect(p.dashTicksRemaining).toBe(10);
    expect(p.dashVx).toBe(0);
    expect(p.dashVy).toBe(-2_048);
    expect(p.iFrames).toBe(0);
    expect(p.avionicsCooldownRemaining).toBe(300);
  });

  it('fxSegmentHitsCircle catches a bullet swept straight across', () => {
    expect(fxSegmentHitsCircle(0, 10_000, 0, -10_000, 0, 0, 512)).toBe(true);
    expect(fxSegmentHitsCircle(0, 10_000, 0, -10_000, 5_000, 0, 512)).toBe(false);
    expect(fxSegmentHitsCircle(0, 10_000, 0, -10_000, 0, 12_000, 512)).toBe(false);
  });

  it('dashing straight across a stationary bullet catches it while a point test would tunnel', () => {
    const dashing = makeWorld();
    const p = p1(dashing);
    const cx = p.x;
    const cy = p.y;
    p.shieldCharges = 1;
    p.iFrames = 0;
    p.dashTicksRemaining = 1;
    p.prevX = cx;
    p.prevY = cy + 3_000;
    p.x = cx;
    p.y = cy - 3_000;
    const bullet = spawnBullet(dashing, cx, cy);
    stepCollisionsShatterAndBeacons(dashing, CONTENT_REGISTRY);
    expect(bullet.active).toBe(false);
    expect(p.shieldCharges).toBe(0);
    expect(p.stats.shatters).toBe(1);

    const walking = makeWorld();
    const q = p1(walking);
    q.shieldCharges = 1;
    q.iFrames = 0;
    q.prevX = cx;
    q.prevY = cy + 3_000;
    q.x = cx;
    q.y = cy - 3_000;
    const missed = spawnBullet(walking, cx, cy);
    stepCollisionsShatterAndBeacons(walking, CONTENT_REGISTRY);
    expect(missed.active).toBe(true);
    expect(q.shieldCharges).toBe(1);
    expect(q.stats.shatters).toBe(0);
  });

  it('every one of the 10 dash ticks is swept through stepWorld, including the final one', () => {
    const world = makeWorld({ flags: LOADOUT_FLAG.AFTERBURNER_DASH, avionicsCooldownTicks: 300 });
    const p = p1(world);
    const dashVy = -2_048;
    for (let tick = 1; tick <= 10; tick++) {
      // Keep every hit an ordinary shield absorb so the breaker never escalates.
      p.iFrames = 0;
      p.shieldCharges = 1;
      p.shatterWindowTicks = [TICK_NEVER, TICK_NEVER];
      for (const b of world.pools.enemyBullets) b.active = false;
      // 1_000 fx behind the end of this tick's sweep: beyond the point radius, on the segment.
      const bullet = spawnBullet(world, p.x, p.y + dashVy + 1_000);
      const fromY = p.y;
      stepWorld(world, tick === 1 ? INPUT_BIT.ACTIVE | INPUT_BIT.UP : 0, 0, CONTENT_REGISTRY);
      expect(p.y, `dash tick ${tick}`).toBe(fromY + dashVy);
      expect(bullet.active, `dash tick ${tick}`).toBe(false);
      expect(p.stats.shatters, `dash tick ${tick}`).toBe(tick);
      expect(p.dashTicksRemaining, `dash tick ${tick}`).toBe(10 - tick);
    }
    expect(p.dashTicksRemaining).toBe(0);

    // Dash over: the identical mid-path bullet is missed again by the point test.
    p.iFrames = 0;
    p.shieldCharges = 1;
    p.shatterWindowTicks = [TICK_NEVER, TICK_NEVER];
    for (const b of world.pools.enemyBullets) b.active = false;
    const missed = spawnBullet(world, p.x, p.y - 1_048);
    stepWorld(world, 0, 0, CONTENT_REGISTRY);
    expect(missed.active).toBe(true);
    expect(p.stats.shatters).toBe(10);
  });
});

/* ------------------------------------------------------------------ */
/* Salvage EMP 50-bullet cap & Prototype 36_000 SubHp boss bomb cap    */
/* ------------------------------------------------------------------ */

describe('EMP and prototype bomb caps', () => {
  it('Salvage EMP converts at most 50 of 80 bullets', () => {
    const world = makeWorld({ flags: LOADOUT_FLAG.SALVAGE_EMP });
    const p = p1(world);
    p.bombs = 1;
    for (let i = 0; i < 80; i++) spawnBullet(world, i * 512, 4_096);
    stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], CONTENT_REGISTRY);
    stepBombsAndDeathbombs(world, [0, 0], [0, 0], CONTENT_REGISTRY);
    expect(world.economy.currentSectorSalvage).toBe(50);
    expect(activeBullets(world)).toBe(0);
    expect(p.bombs).toBe(0);
  });

  it('the prototype Salvage EMP cuts the boss bomb budget proportionally (60% of 23_800 = 14_280 SubHp on Colossus)', () => {
    const world = makeWorld({ bombBossDamageCapSub: 36_000 });
    spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
    const p = p1(world);
    p.bombs = 1;
    snapshotBossArmorAtTickStart(world);
    stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], CONTENT_REGISTRY);
    stepBombsAndDeathbombs(world, [0, 0], [0, 0], CONTENT_REGISTRY);

    let damage = 0;
    let coreHp = 0;
    for (const e of world.pools.enemies) {
      if (!e.active || e.bossPartId === null) continue;
      damage += e.maxHpSub - e.hpSub;
      if (e.uid === world.boss.coreUid) coreHp = e.hpSub;
    }
    expect(damage).toBe(14_280);
    expect(coreHp).toBe(420_000);
  });

  it('resolving a prototype Salvage EMP loadout yields the 36_000 cap and the 50-bullet EMP cap', () => {
    const base: PilotLoadout = {
      airframeId: 'chassis_balanced',
      primaryWeaponId: 'wpn_spread',
      primaryEvolutionId: null,
      secondaryWeaponId: null,
      secondaryEvolutionId: null,
      modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
    };
    expect(resolvePlayerLoadout(base, CONTENT_REGISTRY).bombBossDamageCapSub).toBe(BOMB_BOSS_DAMAGE_CAP_SUB);

    const proto: PilotLoadout = {
      ...base,
      modules: { ...base.modules, ordnance: { moduleId: 'mod_ord_salvage_emp', tier: 'prototype' } },
    };
    const resolved = resolvePlayerLoadout(proto, CONTENT_REGISTRY);
    expect(resolved.bombBossDamageCapSub).toBe(36_000);
    expect(resolved.empBulletCap).toBe(50); // hard 50-bullet EMP cap across all tiers
    expect(resolved.empSalvagePerBullet).toBe(2);
  });
});

/* ------------------------------------------------------------------ */
/* Beam graze rate cap (30 t, shared per logicalBeamId)                */
/* ------------------------------------------------------------------ */

describe('beam graze cap', () => {
  it('two segments of one logical beam graze once per 30 ticks', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 1;
    spawnBullet(world, p.x + 8 * FX_SCALE, p.y, { isBeam: true, logicalBeamId: 7 });
    spawnBullet(world, p.x - 8 * FX_SCALE, p.y, { isBeam: true, logicalBeamId: 7 });

    stepGrazeRing(world, CONTENT_REGISTRY);
    expect(p.stats.grazes).toBe(1);
    expect(p.capacitorGauge).toBe(3_000);

    world.tick += BEAM_GRAZE_COOLDOWN_TICKS - 1;
    stepGrazeRing(world, CONTENT_REGISTRY);
    expect(p.stats.grazes).toBe(1);

    world.tick += 1;
    stepGrazeRing(world, CONTENT_REGISTRY);
    expect(p.stats.grazes).toBe(2);
    expect(p.capacitorGauge).toBe(6_000);
  });

  it('distinct logical beams keep independent graze cooldowns', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 1;
    spawnBullet(world, p.x + 8 * FX_SCALE, p.y, { isBeam: true, logicalBeamId: 1 });
    spawnBullet(world, p.x - 8 * FX_SCALE, p.y, { isBeam: true, logicalBeamId: 2 });
    stepGrazeRing(world, CONTENT_REGISTRY);
    expect(p.stats.grazes).toBe(2);
    expect(p.capacitorGauge).toBe(6_000);
  });
});

/* ------------------------------------------------------------------ */
/* wpn_flame hard leading-edge cap (250 px) & swept shot collision     */
/* ------------------------------------------------------------------ */

describe('Shark Fire leading-edge cap', () => {
  function spawnDummy(world: WorldState, y: number): EnemySlot {
    const index = allocEnemy(world);
    const e = at(world.pools.enemies, index);
    e.x = p1(world).x;
    e.y = y;
    e.spawnX = e.x;
    e.spawnY = y;
    e.hpSub = 1_000_000;
    e.maxHpSub = 1_000_000;
    e.radiusFx = 256;
    e.layer = 'air';
    return e;
  }

  function fireAndFly(world: WorldState, expectedCapFx: number): void {
    const p = p1(world);
    p.y = 80_000;
    p.fireCooldownTicks = 0;
    stepWeaponsAndWingmen(world, [INPUT_BIT.FIRE, 0], CONTENT_REGISTRY);
    const shot = world.pools.playerShots.find((s) => s.active);
    expect(shot?.hardRangeCapFx).toBe(expectedCapFx);
    expect(SHARK_FIRE_MAX_EDGE_FX).toBe(260 * FX_SCALE);
    for (let i = 0; i < 60; i++) {
      stepMotionAndEnemyAI(world, CONTENT_REGISTRY);
      stepPlayerDamageAndKills(world, CONTENT_REGISTRY);
      if (!world.pools.playerShots.some((s) => s.active)) break;
    }
  }

  it('the plume hits a target whose centre sits right at the tier leading edge (Lv1 170 px & Lv6 260 px) with close-sear falloff', () => {
    // Lv 1: hard cap 170 px (43_520 Fx)
    const lv1CapFx = 170 * FX_SCALE;
    const w1 = makeWorld({ primaryWeaponId: 'wpn_flame' });
    const originY = 80_000;
    const target1 = spawnDummy(w1, originY - lv1CapFx);
    fireAndFly(w1, lv1CapFx);
    expect(target1.hpSub).toBeLessThan(1_000_000);
    expect(1_000_000 - target1.hpSub).toBeLessThan(2_000); // seared below point-blank 2_000 SubHp

    // Lv 6: hard cap 260 px (SHARK_FIRE_MAX_EDGE_FX = 66_560 Fx)
    const w6 = makeWorld({ primaryWeaponId: 'wpn_flame' });
    w6.players[0].weaponLevel = 6;
    const target6 = spawnDummy(w6, originY - SHARK_FIRE_MAX_EDGE_FX);
    fireAndFly(w6, SHARK_FIRE_MAX_EDGE_FX);
    expect(target6.hpSub).toBeLessThan(1_000_000);
  });

  it('the plume never reaches a target beyond its tier leading edge (Lv1 > 170 px & Lv6 > 260 px)', () => {
    const lv1CapFx = 170 * FX_SCALE;
    const w1 = makeWorld({ primaryWeaponId: 'wpn_flame' });
    const originY = 80_000;
    const target1 = spawnDummy(w1, originY - lv1CapFx - 257);
    fireAndFly(w1, lv1CapFx);
    expect(target1.hpSub).toBe(1_000_000);

    const w6 = makeWorld({ primaryWeaponId: 'wpn_flame' });
    w6.players[0].weaponLevel = 6;
    const target6 = spawnDummy(w6, originY - SHARK_FIRE_MAX_EDGE_FX - 257);
    fireAndFly(w6, SHARK_FIRE_MAX_EDGE_FX);
    expect(target6.hpSub).toBe(1_000_000);
  });

  it('swept shot collision catches fast 14 px/t Emerald Beam bolts passing through a tiny target with zero tunneling', () => {
    const world = makeWorld({ primaryWeaponId: 'wpn_beam' });
    const p = p1(world);
    p.y = 80_000;
    // Place a tiny 1 px target halfway between two 14 px/t beam ticks (7 px above muzzle, aligned with center core).
    const index = allocEnemy(world);
    const target = at(world.pools.enemies, index);
    target.x = p.x;
    target.y = p.y - 7 * FX_SCALE;
    target.spawnX = target.x;
    target.spawnY = target.y;
    target.hpSub = 100_000;
    target.maxHpSub = 100_000;
    target.radiusFx = FX_SCALE; // 1 px target: point test at t=1 (y-14 px) would miss!
    target.layer = 'air';

    p.fireCooldownTicks = 0;
    stepWeaponsAndWingmen(world, [INPUT_BIT.FIRE, 0], CONTENT_REGISTRY);
    stepMotionAndEnemyAI(world, CONTENT_REGISTRY);
    stepPlayerDamageAndKills(world, CONTENT_REGISTRY);
    expect(target.hpSub).toBe(100_000 - 880);
  });
});
