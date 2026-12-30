/**
 * Fire Sharker v0.7 — Survival Invariants (Wave 3.2A migration of the v0.1a-G4 exit gate).
 *
 * Zero-credit capacitor during every invulnerability window, the boss-stall trickle gate, the
 * PendingDeathbomb window, the 2-Shatter Breaker, the zero-credit ShatterPulse, the unified 40 s
 * charge-mint floor (`MIN_CHARGE_RECHARGE_TICKS_V4 = 2_400`, `1_680` with Cryo-Cooled Cells since v0.9 g1), the
 * `>= 120 t` shatter-lockout floor, death refills with zero hit/death power loss, the exact 50 %
 * Precision Dodge on all five aircraft, the swept Afterburner dash, the EMP Harvester / smart-bomb
 * boss budget, the shared 30 t beam graze cap and the Torch Bulwark leading-edge cap.
 */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { SYSTEM_MODULE_ORDER, SYSTEM_MODULES, type SystemModuleId } from '@content/systemModules';
import { BGM_BOSS_SECTOR, type ContentRegistry, type SectorDef, type WeaponId } from '@content/types';
import { WEAPON_PLANE_ORDER, WEAPON_PLANES } from '@content/weaponPlanes';
import {
  ARCADE_PURE_BOSS_HP_BPS,
  BASE_STARTING_LIVES,
  BEAM_GRAZE_COOLDOWN_TICKS,
  BOMB_POST_BLAST_IFRAMES_TICKS,
  BOSS_BOMB_DAMAGE_COOLDOWN_TICKS,
  BOSS_CORE_ARMOR_MULT_BPS,
  BOMB_FRAG_GRAZE_DIRECT,
  CAPACITOR_GRAZE_BASE,
  CAPACITOR_LOCKOUT_TICKS,
  CAPACITOR_MEDAL_BASE,
  CAPACITOR_TRICKLE_PER_TICK,
  DEATHBOMB_WINDOW_TICKS,
  FX_SCALE,
  GAUGE_FULL,
  MEDAL_CHAIN_STEP_BPS,
  MIN_CHARGE_RECHARGE_TICKS_V4,
  PLAYFIELD_W_FX,
  RESPAWN_IFRAMES_TICKS,
  SECTOR_CLEAR_GRACE_TICKS,
  SHARK_FIRE_MAX_EDGE_FX,
  SHATTER_BREAKER_WINDOW_TICKS,
  SHATTER_CHAIN_WINDOW_TICKS,
  SHATTER_IFRAMES_BASE_TICKS,
  SHATTER_IFRAMES_CHAIN_TICKS,
  SHATTER_PULSE_R_FX,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  TICK_NEVER,
} from '@sim/constants';
import { DIR8_Y, DIR_UP, divTrunc, fxHypot, fxMul, fxSegmentHitsCircle, scaleBps } from '@sim/math/fixed';
import { allocEnemy, allocEnemyBullet, allocHazard, allocPlayerShot, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import {
  MAX_MOVE_SPEED_FX,
  MAX_SHIELD_CHARGES_V4,
  MIN_SHATTER_LOCKOUT_TICKS,
  createDefaultPilotStatBlock,
  effectiveMinRechargeTicks,
  effectiveShatterLockoutTicks,
  hasSystemFlag,
} from '@sim/state/pilotStats';
import { INPUT_BIT, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { isBossPartSurfacing, snapshotBossArmorAtTickStart, spawnBoss } from '@sim/systems/boss';
import { WASP_OVERFLOW_SCORE_BURST, WASP_OVERFLOW_SCORE_STEP_CAP, creditCapacitor, type CapSource } from '@sim/systems/capacitor';
import {
  getLiveOverhaulContext,
  stepBombsAndDeathbombs,
  stepCollisionsShatterAndBeacons,
  stepGrazeRing,
  stepPlayerDamageAndKills,
} from '@sim/systems/combat';
import { computeSortieMultiplierBps, spawnPickup } from '@sim/systems/economy';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { stepInputAndTimers } from '@sim/systems/input';
import { isPilotFocused, stepPlayerMovement } from '@sim/systems/movement';
import { derivePilotStats } from '@sim/systems/pilotStatsMut';
import { installPilotModules } from '@sim/systems/refitOffer';
import { spawnSplitOnDeath } from '@sim/systems/stageMechanics';
import { stepPlayerWeapons } from '@sim/systems/weapons';
import { CHAKRAM_BASE_RETURN_SPEED_FX } from '@sim/systems/weapons/chakram';
import { stepWorld } from '@sim/step';
import { createV07WorldInit } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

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

const REGISTRY: ContentRegistry = createTestRegistry({
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
});

interface WorldOpts {
  readonly weaponId?: WeaponId;
  readonly mode?: 'solo' | 'coop';
  readonly modules?: readonly SystemModuleId[];
  readonly startWeaponLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  readonly arcadePure?: boolean;
}

/** Fresh quiet sortie through the canonical v0.7 launch path (`createV07WorldInit` → `createWorldState`). */
function makeWorld(opts: WorldOpts = {}): WorldState {
  const weaponId = opts.weaponId ?? 'wpn_spread';
  const mode = opts.mode ?? 'solo';
  const init = createV07WorldInit({
    seed: 1,
    sectorId: 'sec_1_emerald_foothills',
    registry: REGISTRY,
    weapons: [weaponId, mode === 'coop' ? weaponId : null],
    mode,
    startWeaponLevel: opts.startWeaponLevel ?? 1,
    arcadePure: opts.arcadePure ?? false,
  });
  const world = createWorldState(init);
  if (opts.modules !== undefined && opts.modules.length > 0) installPilotModules(world.players[0], opts.modules, REGISTRY);
  return world;
}

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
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

/** Mirror of the authored `missile` ordnance row (1_500 SubHp, 6 px hitbox) for ordnance-intercept setups. */
const SYSTEM_MISSILE = { hpSub: 1_500, radiusFx: 1_536 } as const;

/** Stationary destructible missile for ordnance-intercept setups. */
function spawnMissile(world: WorldState, x: number, y: number): EnemyBulletSlot {
  return spawnBullet(world, x, y, {
    radiusFx: SYSTEM_MISSILE.radiusFx,
    hpSub: SYSTEM_MISSILE.hpSub,
    maxHpSub: SYSTEM_MISSILE.hpSub,
    ordnanceKind: 'missile',
    shape: 'orb',
    maxAgeTicks: 10_000,
  });
}

/** Stationary non-firing ground dummy (never collides with the ship; only air bodies do). */
function spawnDummy(world: WorldState, dx: number, dy: number, hpSub = 1_000_000): EnemySlot {
  const p = p1(world);
  const index = allocEnemy(world);
  const e = at(world.pools.enemies, index);
  e.x = p.x + dx;
  e.y = p.y + dy;
  e.spawnX = e.x;
  e.spawnY = e.y;
  e.hpSub = hpSub;
  e.maxHpSub = hpSub;
  e.radiusFx = 256;
  e.layer = 'ground';
  e.attackTimers.length = 0;
  return e;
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
  stepCollisionsShatterAndBeacons(world, REGISTRY);
  expect(p.status).toBe('PendingDeathbomb');
  expect(p.deathbombWindowTicks).toBe(DEATHBOMB_WINDOW_TICKS);
}

/** Unshielded core hit (a bullet on the ship) while dashing is NOT active. */
function shatterHit(world: WorldState): void {
  const p = p1(world);
  p.iFrames = 0;
  spawnBullet(world, p.x, p.y);
  stepCollisionsShatterAndBeacons(world, REGISTRY);
}

/* ------------------------------------------------------------------ */
/* Zero-credit capacitor during all invulnerability windows            */
/* ------------------------------------------------------------------ */

describe('zero-credit capacitor gates', () => {
  const SOURCES: readonly CapSource[] = ['trickle', 'graze', 'kill', 'medal', 'close_kill', 'cell'];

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
    close_kill: 60_000,
    cell: 45_000,
    catch: 6_000,
  };

  for (const gate of GATES) {
    for (const source of SOURCES) {
      it(`${source} credits 0 while ${gate.name} is active`, () => {
        const world = makeWorld();
        const p = p1(world);
        p.shieldCharges = 0; // route every unit into the gauge so a non-zero credit would be visible
        p.capacitorGauge = 1_000;
        gate.apply(p, world);
        expect(creditCapacitor(world, p, AMOUNTS[source], source)).toBe(0);
        expect(p.capacitorGauge).toBe(1_000);
        expect(p.bombFragmentGauge).toBe(0);
      });
    }
  }

  it('ungated trickle / graze / kill / medal all credit at the Cyan Shrike 1.00x chassis rate', () => {
    const world = makeWorld();
    const p = p1(world);
    expect(p.weaponId).toBe('wpn_spread');
    expect(p.combatStats.capacitorRateBonusBps).toBe(0);
    p.shieldCharges = 0;
    expect(creditCapacitor(world, p, CAPACITOR_TRICKLE_PER_TICK, 'trickle')).toBe(20);
    expect(creditCapacitor(world, p, CAPACITOR_GRAZE_BASE, 'graze')).toBe(3_000);
    expect(creditCapacitor(world, p, 30_000, 'kill')).toBe(30_000);
    expect(creditCapacitor(world, p, CAPACITOR_MEDAL_BASE, 'medal')).toBe(12_000);
    expect(p.capacitorGauge).toBe(45_020);
  });

  it.each(['air', 'ground'] as const)('Close Air Support boosts only the killer at both inclusive boundaries against %s', (layer) => {
    for (const [distance, raw] of [[64 * FX_SCALE, 7_000], [64 * FX_SCALE + 1, 5_250], [144 * FX_SCALE, 5_250], [144 * FX_SCALE + 1, 3_500]] as const) {
      const world = makeWorld({ mode: 'coop' });
      for (const p of world.players) p.shieldCharges = 0;
      const e = spawnDummy(world, 0, -distance, 0);
      e.layer = layer;
      e.capacitorValue = 3_500;
      e.lastHitSource = 'shot';
      e.lastHitPilot = 0;
      stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
      expect(world.players.map((p) => p.capacitorGauge), `${distance} Fx`).toEqual([raw, 3_500]);
    }
  });

  it('grazes credit into the gauge with a charge held and double when out of charges (Torch Bulwark, the only 2-charge chassis, normal rate)', () => {
    expect(WEAPON_PLANES.wpn_flame.maxShieldCharges).toBe(2);
    expect(MAX_SHIELD_CHARGES_V4).toBe(2);
    const withCharge = makeWorld({ weaponId: 'wpn_flame' });
    const pA = p1(withCharge);
    pA.shieldCharges = 1;
    spawnBullet(withCharge, pA.x + 8 * FX_SCALE, pA.y);
    stepGrazeRing(withCharge, REGISTRY);
    expect(pA.stats.grazes).toBe(1);
    expect(pA.combatStats.capacitorRateBonusBps).toBe(0);
    expect(pA.capacitorGauge).toBe(3_000);

    const bare = makeWorld({ weaponId: 'wpn_flame' });
    const pB = p1(bare);
    pB.shieldCharges = 0;
    spawnBullet(bare, pB.x + 8 * FX_SCALE, pB.y);
    stepGrazeRing(bare, REGISTRY);
    expect(pB.stats.grazes).toBe(1);
    expect(pB.capacitorGauge).toBe(6_000);
  });

  it('the graze ring itself is skipped while invulnerable and credits 0 (no bomb fragments either) during lockout', () => {
    const invuln = makeWorld();
    const pA = p1(invuln);
    pA.iFrames = 5;
    spawnBullet(invuln, pA.x + 8 * FX_SCALE, pA.y);
    stepGrazeRing(invuln, REGISTRY);
    expect(pA.stats.grazes).toBe(0);
    expect(pA.capacitorGauge).toBe(0);
    expect(pA.bombFragmentGauge).toBe(0);

    const locked = makeWorld();
    const pB = p1(locked);
    pB.capacitorLockoutTicks = CAPACITOR_LOCKOUT_TICKS;
    spawnBullet(locked, pB.x + 8 * FX_SCALE, pB.y);
    stepGrazeRing(locked, REGISTRY);
    expect(pB.stats.grazes).toBe(1);
    expect(pB.capacitorGauge).toBe(0);
    expect(pB.bombFragmentGauge).toBe(0);
  });

  it('BOMB_FRAG_GRAZE_DIRECT is gated on capacitorLockoutTicks === 0: a locked pilot banks no graze fragments, an unlocked one banks 1_500', () => {
    expect(BOMB_FRAG_GRAZE_DIRECT).toBe(1_500);
    const locked = makeWorld();
    const pL = p1(locked);
    pL.shieldCharges = 0;
    pL.capacitorLockoutTicks = 1;
    spawnBullet(locked, pL.x + 8 * FX_SCALE, pL.y);
    stepGrazeRing(locked, REGISTRY);
    expect(pL.stats.grazes).toBe(1);
    expect(pL.capacitorGauge).toBe(0);
    expect(pL.bombFragmentGauge).toBe(0);
    expect(pL.bombs).toBe(WEAPON_PLANES.wpn_spread.startBombs);

    const open = makeWorld();
    const pO = p1(open);
    pO.shieldCharges = 0;
    pO.capacitorLockoutTicks = 1;
    stepInputAndTimers(open, 0, 0); // lockout counts down to 0
    expect(pO.capacitorLockoutTicks).toBe(0);
    spawnBullet(open, pO.x + 8 * FX_SCALE, pO.y);
    stepGrazeRing(open, REGISTRY);
    expect(pO.stats.grazes).toBe(1);
    expect(pO.capacitorGauge).toBe(6_000);
    expect(pO.bombFragmentGauge).toBe(BOMB_FRAG_GRAZE_DIRECT);
  });

  it('sector-clear invulnerability zeroes graze / bomb fragments / score and the final grace tick still blocks credit', () => {
    const world = makeWorld();
    const p = p1(world);
    world.timeline.sectorClearInvuln = true;
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;
    const bullet = spawnBullet(world, p.x + 8 * FX_SCALE, p.y);
    stepGrazeRing(world, REGISTRY);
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
    p.shieldCharges = 0;
    p.capacitorGauge = 0;
    stepWorld(world, 0, 0, REGISTRY);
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
    p.shieldCharges = 0;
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
    stepPlayerWeapons(world, [INPUT_BIT.FIRE, 0], REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    expect(world.pools.playerShots.filter((s) => s.active).length).toBe(shotsBefore);
    expect(p.fireCooldownTicks).toBe(0);

    p.deathbombWindowTicks = 2;
    spawnBullet(world, p.x, p.y);
    stepCollisionsShatterAndBeacons(world, REGISTRY);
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
      stepWorld(world, 0, 0, REGISTRY);
      expect(p.status).toBe('PendingDeathbomb');

      for (let t = 1; t < pressTick; t++) stepWorld(world, 0, 0, REGISTRY);
      stepWorld(world, INPUT_BIT.BOMB, 0, REGISTRY);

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
    stepWorld(world, INPUT_BIT.BOMB, 0, REGISTRY);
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
    stepWorld(world, 0, 0, REGISTRY);
    expect(p.status).toBe('PendingDeathbomb');
    const gaugeAtHit = p.capacitorGauge;

    stepWorld(world, 0, 0, REGISTRY);
    stepWorld(world, 0, 0, REGISTRY);
    expect(p.status).toBe('PendingDeathbomb');
    expect(p.deathbombWindowTicks).toBe(1);

    stepWorld(world, 0, 0, REGISTRY);
    expect(eventTypes(world)).toContain('player_death');
    expect(p.lives).toBe(BASE_STARTING_LIVES - 1);
    expect(p.stats.deaths).toBe(1);
    expect(p.shieldCharges).toBe(0);
    expect(p.bombs).toBe(2);
    expect(p.capacitorGauge).toBe(gaugeAtHit);

    stepWorld(world, INPUT_BIT.BOMB, 0, REGISTRY);
    expect(p.stats.deathbombs).toBe(0);
    expect(p.lives).toBe(BASE_STARTING_LIVES - 1);
  });
});

/* ------------------------------------------------------------------ */
/* 2-Shatter Breaker (under the v0.7 maxShieldCharges <= 2 ceiling)    */
/* ------------------------------------------------------------------ */

describe('2-Shatter Breaker', () => {
  it('a third hit inside 600 t bypasses the last charge into the deathbomb path (breaker window logic)', () => {
    const world = makeWorld({ weaponId: 'wpn_flame' });
    const p = p1(world);
    expect(p.shieldCharges).toBe(2);

    world.tick = 100;
    shatterHit(world);
    expect(p.shieldCharges).toBe(1);
    expect(p.iFrames).toBe(SHATTER_IFRAMES_BASE_TICKS);

    world.tick = SHATTER_CHAIN_WINDOW_TICKS;
    shatterHit(world);
    expect(p.shieldCharges).toBe(0);
    expect(p.iFrames).toBe(SHATTER_IFRAMES_CHAIN_TICKS);
    expect(p.stats.shatters).toBe(2);

    // The second shatter already spent the last charge, so inside v0.7's 2-charge ceiling a
    // third hit can only ever fall through to the deathbomb path.
    world.tick = SHATTER_BREAKER_WINDOW_TICKS;
    p.bombs = 2;
    p.iFrames = 0;
    spawnBullet(world, p.x, p.y);
    stepCollisionsShatterAndBeacons(world, REGISTRY);
    expect(p.status).toBe('PendingDeathbomb');
    expect(p.shieldCharges).toBe(0);
    expect(p.stats.shatters).toBe(2);

    // Breaker window oracle: with a charge present the breaker still bypasses it (no third absorb).
    const breaker = makeWorld({ weaponId: 'wpn_flame' });
    const q = p1(breaker);
    breaker.tick = 100;
    shatterHit(breaker);
    breaker.tick = SHATTER_CHAIN_WINDOW_TICKS;
    shatterHit(breaker);
    expect(q.shieldCharges).toBe(0);
    breaker.tick = SHATTER_BREAKER_WINDOW_TICKS;
    q.shieldCharges = 1;
    q.bombs = 2;
    q.iFrames = 0;
    spawnBullet(breaker, q.x, q.y);
    stepCollisionsShatterAndBeacons(breaker, REGISTRY);
    expect(q.status).toBe('PendingDeathbomb');
    expect(q.shieldCharges).toBe(1);
    expect(q.stats.shatters).toBe(2);
  });

  it('the lethal third hit kills outright when no bombs remain', () => {
    const world = makeWorld({ weaponId: 'wpn_flame' });
    const p = p1(world);
    world.tick = 0;
    shatterHit(world);
    world.tick = 200;
    shatterHit(world);
    expect(p.shieldCharges).toBe(0);
    world.tick = 500;
    p.bombs = 0;
    p.iFrames = 0;
    spawnBullet(world, p.x, p.y);
    stepCollisionsShatterAndBeacons(world, REGISTRY);
    expect(p.status).toBe('Alive');
    expect(p.lives).toBe(BASE_STARTING_LIVES - 1);
    expect(p.stats.shatters).toBe(2);
    expect(p.shieldCharges).toBe(0);
    expect(eventTypes(world)).toContain('player_death');
  });

  it('a third hit outside the 600 t window is absorbed normally once a charge is available again', () => {
    const world = makeWorld({ weaponId: 'wpn_flame' });
    const p = p1(world);
    world.tick = 0;
    shatterHit(world);
    world.tick = 200;
    shatterHit(world);
    expect(p.shieldCharges).toBe(0);
    world.tick = SHATTER_BREAKER_WINDOW_TICKS + 200;
    p.shieldCharges = 1; // a minted charge (the breaker window has long expired)
    p.iFrames = 0;
    shatterHit(world);
    expect(p.shieldCharges).toBe(0);
    expect(p.iFrames).toBe(SHATTER_IFRAMES_BASE_TICKS);
    expect(p.status).toBe('Alive');
    expect(p.stats.shatters).toBe(3);
  });
});

/* ------------------------------------------------------------------ */
/* Immediate zero-credit ShatterPulse                                  */
/* ------------------------------------------------------------------ */

describe('ShatterPulse', () => {
  it('clears standard bullets within 36 px on the same tick, credits 0 and trims sortie bonus by -25%', () => {
    const world = makeWorld();
    const p = p1(world);
    p.iFrames = 0;
    world.economy.medalChainBps = 10_000;
    const before = computeSortieMultiplierBps(world, REGISTRY);
    expect(before).toBe(20_000);

    const inside = spawnBullet(world, p.x + 10 * FX_SCALE, p.y);
    const outside = spawnBullet(world, p.x + 60 * FX_SCALE, p.y);
    const beam = spawnBullet(world, p.x, p.y + 10 * FX_SCALE, { isBeam: true, logicalBeamId: 3 });
    const hitBullet = spawnBullet(world, p.x, p.y);

    stepCollisionsShatterAndBeacons(world, REGISTRY);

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
    expect(computeSortieMultiplierBps(world, REGISTRY)).toBe(17_500);
  });

  it('the base pulse never cuts destructible ordnance; Reactive Armor (sys_hull_reactive_armor) does', () => {
    const base = makeWorld();
    const pB = p1(base);
    const missile = spawnMissile(base, pB.x + 10 * FX_SCALE, pB.y);
    pB.iFrames = 0;
    spawnBullet(base, pB.x, pB.y);
    stepCollisionsShatterAndBeacons(base, REGISTRY);
    expect(pB.stats.shatters).toBe(1);
    expect(missile.active).toBe(true);

    const reinforced = makeWorld({ modules: ['sys_hull_reactive_armor'] });
    const pR = p1(reinforced);
    expect(hasSystemFlag(pR, SYS_FLAG.REACTIVE_ARMOR)).toBe(true);
    const cut = spawnMissile(reinforced, pR.x + 10 * FX_SCALE, pR.y);
    pR.iFrames = 0;
    spawnBullet(reinforced, pR.x, pR.y);
    stepCollisionsShatterAndBeacons(reinforced, REGISTRY);
    expect(pR.stats.shatters).toBe(1);
    expect(cut.active).toBe(false);
  });

  it('a graze-only x2.50 multiplier trims its bonus -25% to x2.125, and mixed chains split the trim', () => {
    const grazeOnly = makeWorld();
    grazeOnly.economy.grazeMomentumBps = 15_000;
    expect(computeSortieMultiplierBps(grazeOnly, REGISTRY)).toBe(25_000);
    shatterHit(grazeOnly);
    expect(grazeOnly.economy.grazeMomentumBps).toBe(11_250);
    expect(grazeOnly.economy.shatterDebtBps).toBe(0);
    expect(grazeOnly.economy.medalChainBps).toBe(0);
    expect(computeSortieMultiplierBps(grazeOnly, REGISTRY)).toBe(21_250);

    // x2.50 from medal 5_000 + graze 10_000: bonus 15_000 -> 11_250 (medal 5_000 kept, graze trimmed to 6_250).
    const mixed = makeWorld();
    mixed.economy.medalChainBps = 5_000;
    mixed.economy.grazeMomentumBps = 10_000;
    expect(computeSortieMultiplierBps(mixed, REGISTRY)).toBe(25_000);
    shatterHit(mixed);
    expect(mixed.economy.medalChainBps).toBe(5_000);
    expect(mixed.economy.grazeMomentumBps).toBe(6_250);
    expect(mixed.economy.shatterDebtBps).toBe(0);
    expect(computeSortieMultiplierBps(mixed, REGISTRY)).toBe(21_250);

    // Below x1.00 there is nothing to halve.
    const floor = makeWorld();
    shatterHit(floor);
    expect(floor.economy.shatterDebtBps).toBe(0);
    expect(floor.economy.grazeMomentumBps).toBe(0);
    expect(computeSortieMultiplierBps(floor, REGISTRY)).toBe(10_000);
  });

  it('the shatter lockout zeroes every capacitor source: 180 t base, 120 t with Reactive Armor, floor >= 120 t', () => {
    expect(CAPACITOR_LOCKOUT_TICKS).toBe(180);
    expect(MIN_SHATTER_LOCKOUT_TICKS).toBe(120);
    const world = makeWorld();
    const p = p1(world);
    shatterHit(world);
    expect(p.capacitorLockoutTicks).toBe(CAPACITOR_LOCKOUT_TICKS);
    expect(effectiveShatterLockoutTicks(p)).toBe(180);
    expect(creditCapacitor(world, p, CAPACITOR_TRICKLE_PER_TICK, 'trickle')).toBe(0);
    expect(creditCapacitor(world, p, CAPACITOR_GRAZE_BASE, 'graze')).toBe(0);
    expect(creditCapacitor(world, p, 30_000, 'kill')).toBe(0);
    expect(creditCapacitor(world, p, CAPACITOR_MEDAL_BASE, 'medal')).toBe(0);
    expect(p.capacitorGauge).toBe(0);

    const fast = makeWorld({ modules: ['sys_hull_reactive_armor'] });
    const q = p1(fast);
    expect(SYSTEM_MODULES.sys_hull_reactive_armor.shatterLockoutDeltaTicks).toBe(-60);
    expect(effectiveShatterLockoutTicks(q)).toBe(120);
    shatterHit(fast);
    expect(q.capacitorLockoutTicks).toBe(120);

    // Floor proof: a hypothetical -999 t module still clamps at the 120 t floor.
    const block = createDefaultPilotStatBlock('wpn_spread', REGISTRY);
    derivePilotStats(block, 'wpn_spread', 1 << SYSTEM_MODULES.sys_hull_reactive_armor.ordinal, {
      ...REGISTRY,
      systemModules: {
        ...SYSTEM_MODULES,
        sys_hull_reactive_armor: { ...SYSTEM_MODULES.sys_hull_reactive_armor, shatterLockoutDeltaTicks: -999 },
      },
    });
    expect(block.shatterLockoutTicks).toBe(120);
  });
});

/* ------------------------------------------------------------------ */
/* 40-second charge-mint floor (MIN_CHARGE_RECHARGE_TICKS_V4)          */
/* ------------------------------------------------------------------ */

describe('charge mint floor', () => {
  function dropFromMax(world: WorldState): PlayerState {
    const p = p1(world);
    expect(p.shieldCharges).toBe(2);
    shatterHit(world);
    expect(p.shieldCharges).toBe(1);
    expect(p.chargeMintCooldownTicks).toBe(effectiveMinRechargeTicks(p));
    p.capacitorGauge = GAUGE_FULL;
    return p;
  }

  function runUngatedTicks(world: WorldState, ticks: number): void {
    const p = p1(world);
    for (let i = 0; i < ticks; i++) {
      p.iFrames = 0;
      p.capacitorLockoutTicks = 0;
      world.timeline.sectorClearGraceTicks = 0;
      stepInputAndTimers(world, 0, 0);
      world.tick += 1;
    }
  }

  it('pins the unified floor: 2_400 t (40 s) on every plane; no Refit v2 Module moves it', () => {
    expect(MIN_CHARGE_RECHARGE_TICKS_V4).toBe(2_400);
    expect(divTrunc(MIN_CHARGE_RECHARGE_TICKS_V4, 60)).toBe(40);
    const base = makeWorld({ weaponId: 'wpn_flame' });
    expect(effectiveMinRechargeTicks(p1(base))).toBe(2_400);
    const block = createDefaultPilotStatBlock('wpn_spread', REGISTRY);
    for (const id of SYSTEM_MODULE_ORDER) {
      derivePilotStats(block, 'wpn_spread', 1 << SYSTEM_MODULES[id].ordinal, REGISTRY);
      expect(block.minRechargeTicks, id).toBe(2_400);
    }
  });

  it('a full gauge never mints before 2_400 t un-gated ticks after a from-max shatter and never stockpiles over 100%', () => {
    const floorTicks = 2_400;
    const world = makeWorld({ weaponId: 'wpn_flame' });
    const p = dropFromMax(world);
    expect(p.chargeMintCooldownTicks).toBe(floorTicks);

    expect(creditCapacitor(world, p, 500_000, 'kill')).toBe(0);
    expect(p.capacitorGauge).toBe(GAUGE_FULL);

    runUngatedTicks(world, floorTicks - 1);
    expect(p.shieldCharges).toBe(1);
    expect(p.capacitorGauge).toBe(GAUGE_FULL);
    expect(p.chargeMintCooldownTicks).toBe(1);

    runUngatedTicks(world, 1);
    expect(p.shieldCharges).toBe(2);
    expect(p.capacitorGauge).toBe(0);
    expect(eventTypes(world)).toContain('shield_ready');
  });

  it('a non-max mint re-arms the same floor: the next charge waits 2_400 t', () => {
    const floorTicks = 2_400;
    const world = makeWorld({ weaponId: 'wpn_flame' });
    const p = p1(world);
    p.shieldCharges = 0;
    p.capacitorGauge = GAUGE_FULL;
    runUngatedTicks(world, 1);
    expect(p.shieldCharges).toBe(1);
    expect(p.capacitorGauge).toBe(0);
    expect(p.chargeMintCooldownTicks).toBe(floorTicks);
    p.capacitorGauge = GAUGE_FULL;
    runUngatedTicks(world, floorTicks - 1);
    expect(p.shieldCharges).toBe(1);
    runUngatedTicks(world, 1);
    expect(p.shieldCharges).toBe(2);
  });

  it('chargeMintCooldownTicks pauses during i-frames, lockout and sector-clear grace', () => {
    const world = makeWorld({ weaponId: 'wpn_flame' });
    const p = dropFromMax(world);
    p.chargeMintCooldownTicks = 1_000;

    for (let i = 0; i < 10; i++) {
      p.iFrames = 5;
      p.capacitorLockoutTicks = 0;
      world.timeline.sectorClearGraceTicks = 0;
      stepInputAndTimers(world, 0, 0);
    }
    expect(p.chargeMintCooldownTicks).toBe(1_000);

    for (let i = 0; i < 10; i++) {
      p.iFrames = 0;
      p.capacitorLockoutTicks = 5;
      world.timeline.sectorClearGraceTicks = 0;
      stepInputAndTimers(world, 0, 0);
    }
    expect(p.chargeMintCooldownTicks).toBe(1_000);

    for (let i = 0; i < 10; i++) {
      p.iFrames = 0;
      p.capacitorLockoutTicks = 0;
      world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;
      stepInputAndTimers(world, 0, 0);
    }
    expect(p.chargeMintCooldownTicks).toBe(1_000);
  });
});

/* ------------------------------------------------------------------ */
/* Zero shield / bomb refill on death & zero hit/death power loss      */
/* ------------------------------------------------------------------ */

describe('death refills & zero power loss', () => {
  it('finalizeUnshieldedDeath keeps bombs and the capacitor gauge and never refills the shield', () => {
    const world = makeWorld({ weaponId: 'wpn_flame' });
    const p = p1(world);
    p.shieldCharges = 1;
    p.bombs = 2;
    p.capacitorGauge = 456_789;
    p.iFrames = 0;
    // Overhaul charge state (here a full Torch heat register) does not survive the death (Overhauls v4).
    p.overhaulRegs[2] = 8;

    shatterHit(world);
    expect(p.shieldCharges).toBe(0);

    p.iFrames = 0;
    spawnBullet(world, p.x, p.y);
    stepCollisionsShatterAndBeacons(world, REGISTRY);
    expect(p.status).toBe('PendingDeathbomb');

    p.deathbombWindowTicks = 1;
    stepCollisionsShatterAndBeacons(world, REGISTRY);

    expect(eventTypes(world)).toContain('player_death');
    expect(p.lives).toBe(BASE_STARTING_LIVES - 1);
    expect(p.status).toBe('Alive');
    expect(p.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(p.shieldCharges).toBe(0);
    expect(p.bombs).toBe(2);
    expect(p.capacitorGauge).toBe(456_789);
    expect(p.overhaulRegs.every((v) => v === 0)).toBe(true);
  });

  it('zero hit/death power loss on every aircraft: weaponLevel, P icons, Overhaul mask and Modules survive a shatter and a death untouched', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const world = makeWorld({ weaponId, modules: ['sys_focus_knife_edge', 'sys_tac_gold_rush'], startWeaponLevel: 4 });
      const p = p1(world);
      p.pIconsInTier = 2;
      p.upgradeMask = 0b101_101_101;
      const maskBefore = p.upgradeMask;
      const modulesBefore = [...p.modules];
      const statsBefore = { ...p.combatStats };
      expect(p.weaponLevel).toBe(4);

      shatterHit(world);
      expect(p.weaponLevel, weaponId).toBe(4);
      expect(p.pIconsInTier, weaponId).toBe(2);
      expect(p.upgradeMask, weaponId).toBe(maskBefore);
      expect(p.modules, weaponId).toEqual(modulesBefore);
      expect(p.combatStats, weaponId).toEqual(statsBefore);
      expect(eventTypes(world)).not.toContain('weapon_level_down');

      // Death (no bombs left on the Wasp; bombs removed elsewhere).
      p.iFrames = 0;
      p.bombs = 0;
      p.shieldCharges = 0;
      spawnBullet(world, p.x, p.y);
      stepCollisionsShatterAndBeacons(world, REGISTRY);
      expect(eventTypes(world)).toContain('player_death');
      expect(p.lives, weaponId).toBe(BASE_STARTING_LIVES - 1);
      expect(p.weaponLevel, weaponId).toBe(4);
      expect(p.pIconsInTier, weaponId).toBe(2);
      expect(p.upgradeMask, weaponId).toBe(maskBefore);
      expect(p.modules, weaponId).toEqual(modulesBefore);
      expect(eventTypes(world)).not.toContain('weapon_level_down');
    }
  });
});

/* ------------------------------------------------------------------ */
/* Final death: pure Score, frozen world                               */
/* ------------------------------------------------------------------ */

describe('final death', () => {
  it('no module-level step scratch keeps a finished Seeker run alive', () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    // The world only lives inside this call, so afterwards nothing but module state could still hold it.
    const finishRun = (): WeakRef<WorldState> => {
      const world = makeWorld({ weaponId: 'wpn_seeker' });
      const p = p1(world);
      Object.assign(p, { lives: 1, shieldCharges: 0, bombs: 0, iFrames: 0 });
      spawnBullet(world, p.x, p.y);
      stepWorld(world, 0, 0, REGISTRY);
      expect(world.phase).toBe('GameOver');
      return new WeakRef(world);
    };
    const finished = finishRun();
    return new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => {
      gc();
      expect(finished.deref()).toBeUndefined();
    });
  });

  it('GameOver keeps the run Score and cleared boss ids intact and freezes the world', () => {
    const world = makeWorld();
    const p = p1(world);
    p.lives = 1;
    p.shieldCharges = 0;
    p.bombs = 0;
    p.iFrames = 0;
    world.economy.score = 12_345;
    world.economy.bankedRewards.clearedBossIds.push('boss_s1_colossus');
    world.economy.bankedRewards.reachedBossIds.push('boss_s1_colossus');

    spawnBullet(world, p.x, p.y);
    stepWorld(world, 0, 0, REGISTRY);

    expect(eventTypes(world)).toContain('player_death');
    expect(p.status).toBe('Eliminated');
    expect(world.phase).toBe('GameOver');
    expect(world.economy.score).toBe(12_345);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual(['boss_s1_colossus']);
    expect(world.economy.bankedRewards.reachedBossIds).toEqual(['boss_s1_colossus']);
    const tick = world.tick;
    stepWorld(world, INPUT_BIT.FIRE, 0, REGISTRY);
    expect(world.tick).toBe(tick);
  });

  it('an ordinary death that still leaves lives keeps the sortie playing and the Score flowing', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 0;
    p.bombs = 0;
    p.iFrames = 0;
    world.economy.score = 500;
    spawnBullet(world, p.x, p.y);
    stepWorld(world, 0, 0, REGISTRY);
    expect(p.lives).toBe(BASE_STARTING_LIVES - 1);
    expect(world.phase).toBe('Playing');
    expect(world.economy.score).toBe(500);
    expect(p.status).toBe('Alive');
    expect(p.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
  });
});

/* ------------------------------------------------------------------ */
/* Exact 50% Precision Dodge on every aircraft                         */
/* ------------------------------------------------------------------ */

describe('Precision Dodge', () => {
  it('focusSpeedFx === moveSpeedFx >> 1 on every plane, with an even-quantized moveSpeedFx', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const p = p1(makeWorld({ weaponId }));
      const plane = WEAPON_PLANES[weaponId];
      expect(p.combatStats.moveSpeedFx, weaponId).toBe(plane.moveSpeedFx & ~1);
      expect(p.combatStats.moveSpeedFx % 2, weaponId).toBe(0);
      expect(p.combatStats.focusSpeedFx, weaponId).toBe(p.combatStats.moveSpeedFx >> 1);
      expect(plane.focusSpeedFx, weaponId).toBe(plane.moveSpeedFx >> 1);
    }
  });

  it('speed modules keep Focus at exactly 50% (Heavy Plating −10 %, Vector Thrusters +10 %; cap 864 Fx)', () => {
    expect(MAX_MOVE_SPEED_FX).toBe(864);
    const cases: readonly (readonly [string, readonly SystemModuleId[]])[] = [
      ['plating', ['sys_hull_heavy_plating']],
      ['plating + rails', ['sys_hull_heavy_plating', 'sys_focus_strafe_rails']],
      ['vector thrusters', ['sys_hull_vector_thrusters']],
      ['vector thrusters + plating', ['sys_hull_vector_thrusters', 'sys_hull_heavy_plating']],
      ['vector thrusters + rails', ['sys_hull_vector_thrusters', 'sys_focus_strafe_rails']],
    ];
    for (const weaponId of WEAPON_PLANE_ORDER) {
      for (const [label, modules] of cases) {
        const p = p1(makeWorld({ weaponId, modules }));
        expect(p.combatStats.moveSpeedFx % 2, `${weaponId} ${label}`).toBe(0);
        expect(p.combatStats.focusSpeedFx, `${weaponId} ${label}`).toBe(p.combatStats.moveSpeedFx >> 1);
        expect(p.combatStats.moveSpeedFx, `${weaponId} ${label}`).toBeLessThanOrEqual(MAX_MOVE_SPEED_FX);
      }
      // The fastest legal stack stays under the cap: the chassis plus the thrusters' +10 %.
      const boosted = p1(makeWorld({ weaponId, modules: ['sys_hull_vector_thrusters'] })).combatStats.moveSpeedFx;
      expect(boosted, weaponId).toBeGreaterThan(p1(makeWorld({ weaponId })).combatStats.moveSpeedFx);
    }
    // Worked example: Shrike 784 + 10 % = 862 / 431.
    const shrikeThrusters = p1(makeWorld({ weaponId: 'wpn_spread', modules: ['sys_hull_vector_thrusters'] }));
    expect(shrikeThrusters.combatStats.moveSpeedFx).toBe(862);
    expect(shrikeThrusters.combatStats.focusSpeedFx).toBe(431);
    // Worked example: Shrike 784 − 78 = 706 / 353.
    const shrikePlated = p1(makeWorld({ weaponId: 'wpn_spread', modules: ['sys_hull_heavy_plating'] }));
    expect(shrikePlated.combatStats.moveSpeedFx).toBe(706);
    expect(shrikePlated.combatStats.focusSpeedFx).toBe(353);
    // Cap proof: a hypothetical +9_000 bps module clamps at 864 Fx / 432 Fx.
    const block = createDefaultPilotStatBlock('wpn_spread', REGISTRY);
    derivePilotStats(block, 'wpn_spread', 1 << SYSTEM_MODULES.sys_hull_heavy_plating.ordinal, {
      ...REGISTRY,
      systemModules: { ...SYSTEM_MODULES, sys_hull_heavy_plating: { ...SYSTEM_MODULES.sys_hull_heavy_plating, moveSpeedBonusBps: 9_000 } },
    });
    expect(block.moveSpeedFx).toBe(864);
    expect(block.focusSpeedFx).toBe(432);
  });

  it('holding FOCUS for one tick moves exactly half as far as a normal tick (live movement, every plane)', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const normal = makeWorld({ weaponId });
      const pN = p1(normal);
      const y0 = pN.y;
      stepPlayerMovement(normal, [INPUT_BIT.UP, 0]);
      const normalDy = y0 - pN.y;

      const focus = makeWorld({ weaponId });
      const pF = p1(focus);
      const y1 = pF.y;
      stepPlayerMovement(focus, [INPUT_BIT.UP | INPUT_BIT.FOCUS, 0]);
      expect(normalDy, weaponId).toBe(pN.combatStats.moveSpeedFx);
      expect(y1 - pF.y, weaponId).toBe(pF.combatStats.focusSpeedFx);
      expect(y1 - pF.y, weaponId).toBe(normalDy >> 1);
      expect((y1 - pF.y) * 2, weaponId).toBe(normalDy);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Swept Afterburner Dash (2.6x, 10 t, 0 i-frames)                     */
/* ------------------------------------------------------------------ */

describe('afterburner dash sweep', () => {
  const DASH_SPEED_FX = scaleBps(WEAPON_PLANES.wpn_spread.moveSpeedFx, SYSTEM_MODULE_PARAMS.afterburnerDashSpeedBps);
  const DASH_VY = fxMul(DIR8_Y[DIR_UP] ?? 0, DASH_SPEED_FX);

  it('dash grants 12 ticks at 2.6x chassis speed with zero i-frames and a 120 t cooldown', () => {
    expect(SYSTEM_MODULE_PARAMS.afterburnerDashTicks).toBe(12); // v0.9 g1: was 10
    expect(SYSTEM_MODULE_PARAMS.afterburnerDashSpeedBps).toBe(26_000);
    expect(SYSTEM_MODULE_PARAMS.afterburnerCooldownTicks).toBe(120); // v0.9 g1: was 180
    expect(DASH_SPEED_FX).toBe(2_038);
    expect(DASH_VY).toBe(-2_038);
    const world = makeWorld({ modules: ['sys_active_afterburner'] });
    const p = p1(world);
    p.activeCooldownTicks = 0;
    p.iFrames = 0;
    stepInputAndTimers(world, INPUT_BIT.ACTIVE | INPUT_BIT.UP, 0);
    expect(p.dashTicksRemaining).toBe(12);
    expect(p.dashVx).toBe(0);
    expect(p.dashVy).toBe(DASH_VY);
    expect(p.iFrames).toBe(0);
    expect(p.activeCooldownTicks).toBe(SYSTEM_MODULE_PARAMS.afterburnerCooldownTicks);
    expect(eventTypes(world)).toContain('avionics_activated');
    // A pilot without the module never dashes.
    const plain = makeWorld();
    stepInputAndTimers(plain, INPUT_BIT.ACTIVE | INPUT_BIT.UP, 0);
    expect(p1(plain).dashTicksRemaining).toBe(0);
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
    p.iFrames = 0;
    p.dashTicksRemaining = 1;
    p.prevX = cx;
    p.prevY = cy + 3_000;
    p.x = cx;
    p.y = cy - 3_000;
    const bullet = spawnBullet(dashing, cx, cy);
    stepCollisionsShatterAndBeacons(dashing, REGISTRY);
    expect(bullet.active).toBe(false);
    expect(p.shieldCharges).toBe(0);
    expect(p.stats.shatters).toBe(1);

    const walking = makeWorld();
    const q = p1(walking);
    q.iFrames = 0;
    q.prevX = cx;
    q.prevY = cy + 3_000;
    q.x = cx;
    q.y = cy - 3_000;
    const missed = spawnBullet(walking, cx, cy);
    stepCollisionsShatterAndBeacons(walking, REGISTRY);
    expect(missed.active).toBe(true);
    expect(q.shieldCharges).toBe(1);
    expect(q.stats.shatters).toBe(0);
  });

  it('every one of the 12 dash ticks is swept through stepWorld, including the final one', () => {
    const world = makeWorld({ modules: ['sys_active_afterburner'] });
    const p = p1(world);
    for (let tick = 1; tick <= 12; tick++) {
      // Keep every hit an ordinary shield absorb so the breaker never escalates.
      p.iFrames = 0;
      p.shieldCharges = 1;
      p.shatterWindowTicks = [TICK_NEVER, TICK_NEVER];
      for (const b of world.pools.enemyBullets) b.active = false;
      // 1_000 fx behind the end of this tick's sweep: beyond the point radius, on the segment.
      const bullet = spawnBullet(world, p.x, p.y + DASH_VY + 1_000);
      const fromY = p.y;
      stepWorld(world, tick === 1 ? INPUT_BIT.ACTIVE | INPUT_BIT.UP : 0, 0, REGISTRY);
      expect(p.y, `dash tick ${tick}`).toBe(fromY + DASH_VY);
      expect(bullet.active, `dash tick ${tick}`).toBe(false);
      expect(p.stats.shatters, `dash tick ${tick}`).toBe(tick);
      expect(p.dashTicksRemaining, `dash tick ${tick}`).toBe(12 - tick);
    }
    expect(p.dashTicksRemaining).toBe(0);

    // Dash over: the identical mid-path bullet is missed again by the point test.
    p.iFrames = 0;
    p.shieldCharges = 1;
    p.shatterWindowTicks = [TICK_NEVER, TICK_NEVER];
    for (const b of world.pools.enemyBullets) b.active = false;
    const missed = spawnBullet(world, p.x, p.y - 1_048);
    stepWorld(world, 0, 0, REGISTRY);
    expect(missed.active).toBe(true);
    expect(p.stats.shatters).toBe(12);
  });
});

/* ------------------------------------------------------------------ */
/* Standard bomb & smart-bomb boss budget                              */
/* ------------------------------------------------------------------ */

describe('standard bomb and smart-bomb boss budget', () => {
  it('the bomb erases every bullet as a standard blast (no EMP Harvester in Refit v2) and credits 0 Capacitor', () => {
    const world = makeWorld({ weaponId: 'wpn_flamer', modules: ['sys_warhead_demolition'] });
    const p = p1(world);
    p.bombs = 1;
    p.shieldCharges = 0;
    p.capacitorGauge = 7_000;
    for (let i = 0; i < 80; i++) spawnBullet(world, i * 512, 4_096);
    stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], REGISTRY);
    stepBombsAndDeathbombs(world, [0, 0], [0, 0], REGISTRY);
    expect(activeBullets(world)).toBe(0);
    expect(p.bombs).toBe(0);
    expect(p.iFrames).toBe(BOMB_POST_BLAST_IFRAMES_TICKS);
    expect(p.capacitorGauge).toBe(7_000); // 0 Capacitor during bomb i-frames
    const detonated = world.events.events.slice(0, world.events.count).find((e) => e.type === 'bomb_detonated');
    expect(detonated?.kind).toBe('standard');
  });

  it('the smart bomb spends exactly BossRuntimeState.bombDamageCapSub (stage-scaled 23_800 on the S1 Colossus) hardpoints-first', () => {
    const world = makeWorld();
    spawnBoss(world, 'boss_s1_colossus', REGISTRY);
    const bossDef = REGISTRY.bosses.boss_s1_colossus;
    expect(bossDef.bombDamageCapSub).toBe(23_800);
    expect(world.boss.bombDamageCapSub).toBe(scaleBps(bossDef.bombDamageCapSub, REGISTRY.sectors.sec_1_emerald_foothills.bossHpMultBps ?? 10_000));
    expect(world.boss.bombDamageCapSub).toBe(23_800);
    const p = p1(world);
    p.bombs = 1;
    snapshotBossArmorAtTickStart(world);
    stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], REGISTRY);
    stepBombsAndDeathbombs(world, [0, 0], [0, 0], REGISTRY);

    let damage = 0;
    let coreHp = 0;
    for (const e of world.pools.enemies) {
      if (!e.active || e.bossPartId === null) continue;
      damage += e.maxHpSub - e.hpSub;
      if (e.uid === world.boss.coreUid) coreHp = e.hpSub;
    }
    expect(damage).toBe(world.boss.bombDamageCapSub);
    expect(damage).toBe(23_800);
    expect(coreHp).toBe(420_000);
    expect(world.boss.lastBombDamageTick).toBe(world.tick);

    // Anti-cheese: a second bomb inside the 240 t window keeps the bullet wipe but deals 0 boss damage.
    p.iFrames = 0;
    p.bombs = 1;
    stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], REGISTRY);
    stepBombsAndDeathbombs(world, [0, 0], [0, 0], REGISTRY);
    expect(BOSS_BOMB_DAMAGE_COOLDOWN_TICKS).toBe(240);
    let damageAfter = 0;
    for (const e of world.pools.enemies) {
      if (!e.active || e.bossPartId === null) continue;
      damageAfter += e.maxHpSub - e.hpSub;
    }
    expect(damageAfter).toBe(23_800);
    expect(eventTypes(world)).toContain('bomb_detonated');
  });

  it('Arcade Pure scales the bomb cap by 0.85x exactly like boss HP', () => {
    expect(ARCADE_PURE_BOSS_HP_BPS).toBe(8_500);
    const world = makeWorld({ arcadePure: true });
    spawnBoss(world, 'boss_s1_colossus', REGISTRY);
    expect(world.boss.bombDamageCapSub).toBe(scaleBps(23_800, ARCADE_PURE_BOSS_HP_BPS));
    expect(world.boss.bombDamageCapSub).toBe(20_230);
    expect(world.boss.coreMaxHpSub).toBe(scaleBps(420_000, ARCADE_PURE_BOSS_HP_BPS));
  });
});

/* ------------------------------------------------------------------ */
/* Volt Wasp `no_bomb_bay`: overflow → Score bursts                    */
/* ------------------------------------------------------------------ */

describe('Volt Wasp no bomb bay', () => {
  it('banks every 600_000 full-shield overflow into a flat +5,000 Score burst with 0 bombs and 0 bomb fragments', () => {
    const world = makeWorld({ weaponId: 'wpn_seeker' });
    const p = p1(world);
    expect(p.combatStats.maxBombs).toBe(0);
    expect(p.bombs).toBe(0);
    expect(p.shieldCharges).toBe(p.combatStats.maxShieldCharges); // launches full
    expect(WASP_OVERFLOW_SCORE_STEP_CAP).toBe(600_000);
    expect(WASP_OVERFLOW_SCORE_BURST).toBe(5_000);

    expect(creditCapacitor(world, p, 500_000, 'kill')).toBe(500_000);
    expect(p.waspCapOverflowAccum).toBe(500_000);
    expect(world.economy.score).toBe(0);
    expect(p.bombFragmentGauge).toBe(0);
    expect(creditCapacitor(world, p, 100_000, 'graze')).toBe(100_000);
    expect(world.economy.score).toBe(5_000);
    expect(p.waspCapOverflowAccum).toBe(0);
    expect(creditCapacitor(world, p, 600_000, 'medal')).toBe(600_000);
    expect(world.economy.score).toBe(10_000);
    expect(p.bombs).toBe(0);
    expect(p.bombFragmentGauge).toBe(0);
    // Out of charges the gauge fills normally again.
    p.shieldCharges = 0;
    expect(creditCapacitor(world, p, 30_000, 'kill')).toBe(30_000);
    expect(p.capacitorGauge).toBe(30_000);
    expect(world.economy.score).toBe(10_000);
  });
});

/* ------------------------------------------------------------------ */
/* Beam graze rate cap (30 t, shared per logicalBeamId)                */
/* ------------------------------------------------------------------ */

describe('beam graze cap', () => {
  it('two segments of one logical beam graze once per 30 ticks', () => {
    const world = makeWorld();
    const p = p1(world);
    spawnBullet(world, p.x + 8 * FX_SCALE, p.y, { isBeam: true, logicalBeamId: 7 });
    spawnBullet(world, p.x - 8 * FX_SCALE, p.y, { isBeam: true, logicalBeamId: 7 });

    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(1);
    expect(p.capacitorGauge).toBe(0); // full shield: 25% overflow -> bomb fragments
    expect(p.bombFragmentGauge).toBe(scaleBps(3_000, 2_500) + 1_500);

    world.tick += BEAM_GRAZE_COOLDOWN_TICKS - 1;
    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(1);

    world.tick += 1;
    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(2);
    expect(p.bombFragmentGauge).toBe(2 * (scaleBps(3_000, 2_500) + 1_500));
    expect(p.beamGrazeBeamIds).toHaveLength(16);
    expect(p.beamGrazeBeamIds.filter((id) => id === 7)).toHaveLength(1);
  });

  it('distinct logical beams keep independent graze cooldowns', () => {
    const world = makeWorld();
    const p = p1(world);
    p.shieldCharges = 0;
    spawnBullet(world, p.x + 8 * FX_SCALE, p.y, { isBeam: true, logicalBeamId: 1 });
    spawnBullet(world, p.x - 8 * FX_SCALE, p.y, { isBeam: true, logicalBeamId: 2 });
    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(2);
    expect(p.capacitorGauge).toBe(12_000);
  });
});

/* ------------------------------------------------------------------ */
/* Ordnance-only interceptors erase 0 standard bullets                 */
/* ------------------------------------------------------------------ */

describe('ordnance-only interceptor purity', () => {
  it('the Point-Defense Drone darts intercept a missile within 80 px and never erase standard bullets or damage enemies', () => {
    const world = makeWorld({ modules: ['sys_tac_point_defense'] });
    const p = p1(world);
    expect(hasSystemFlag(p, SYS_FLAG.POINT_DEFENSE_DRONE)).toBe(true);
    expect(SYSTEM_MODULES.sys_tac_point_defense.weaponDamageBps).toBe(0);
    const missile = spawnMissile(world, p.x, p.y - 16 * FX_SCALE);
    // Standard bullets beside the dart's path and right next to the missile: none may be erased.
    const bystanders = [
      spawnBullet(world, p.x + 20 * FX_SCALE, p.y, { grazeEligible: false }),
      spawnBullet(world, p.x + FX_SCALE, p.y - 16 * FX_SCALE, { grazeEligible: false }),
      spawnBullet(world, p.x - FX_SCALE, p.y - 30 * FX_SCALE, { grazeEligible: false }),
    ];
    const dummy = spawnDummy(world, 0, -24 * FX_SCALE);

    let ticks = 0;
    while (missile.active && ticks < 6) {
      stepWorld(world, 0, 0, REGISTRY);
      ticks += 1;
    }
    expect(missile.active).toBe(false);
    expect(ticks).toBe(1);
    for (const b of bystanders) expect(b.active).toBe(true);
    expect(dummy.hpSub).toBe(1_000_000);
    expect(p.stats.kills).toBe(0);
    expect(activeBullets(world)).toBe(bystanders.length);
    const destroyed = world.events.events
      .slice(0, world.events.count)
      .filter((e) => e.type === 'enemy_destroyed');
    expect(destroyed).toHaveLength(1);
    expect(destroyed[0]?.chain).toBe(0); // interceptors pay no weapon-level kill credit
    expect(p.droneCooldownTicks).toBe(SYSTEM_MODULE_PARAMS.pointDefenseCooldownTicks);
  });

  it('an isInterceptor shot overlapping a boss part and a non-boss enemy deals 0 damage to both', () => {
    const world = makeWorld();
    spawnBoss(world, 'boss_s1_colossus', REGISTRY);
    const part = world.pools.enemies.find((e) => e.active && e.bossPartId !== null);
    expect(part).toBeDefined();
    const dummy = spawnDummy(world, 0, 0, 500_000);
    const index = allocPlayerShot(world);
    const shot = world.pools.playerShots[index];
    expect(shot).toBeDefined();
    if (shot === undefined || part === undefined) return;
    shot.pilot = 0;
    shot.isInterceptor = true;
    shot.ordnanceBreaker = true;
    shot.damageSub = 3_000;
    shot.x = part.x;
    shot.y = part.y;
    shot.prevX = dummy.x;
    shot.prevY = dummy.y;
    shot.radiusFx = 4_096;
    shot.spawnedTick = world.tick;
    const partHp = part.hpSub;
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    expect(part.hpSub).toBe(partHp);
    expect(dummy.hpSub).toBe(500_000);
    expect(shot.active).toBe(true); // never consumed by a hull
    expect(p1(world).stats.kills).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* Piercing shots and extended reach                                    */
/* ------------------------------------------------------------------ */

describe('Overhaul projectile travel', () => {
  it.each(['wpn_spread', 'wpn_beam'] as const)('%s gains pierce on each wall only with Shrike Wall-Bank', (weaponId) => {
    const world = makeWorld({ weaponId });
    const shot = world.pools.playerShots[allocPlayerShot(world)]!;
    shot.weaponId = weaponId;
    shot.upgradeMask = 0b000_011_000;
    shot.pierceRemaining = 1;
    shot.ricochetRemaining = 2;
    shot.maxAgeTicks = 10;
    shot.y = p1(world).y;
    const ctx = getLiveOverhaulContext(world, REGISTRY);
    for (const side of [-1, 1]) {
      shot.x = side < 0 ? 0 : PLAYFIELD_W_FX;
      shot.vx = side * FX_SCALE;
      stepMotionAndEnemyAI(world, REGISTRY, ctx);
      expect(shot.vx).toBe(-side * FX_SCALE);
      expect(shot.pierceRemaining).toBe(weaponId === 'wpn_spread' ? 3 - shot.ricochetRemaining : 1);
    }
  });

  it('a pierced Volt Wing-Pod bolt stays strictly ballistic and never acquires a homing target', () => {
    const world = makeWorld({ weaponId: 'wpn_seeker' });
    const first = spawnDummy(world, 0, -80 * FX_SCALE);
    spawnDummy(world, 40 * FX_SCALE, -160 * FX_SCALE);
    const shot = world.pools.playerShots[allocPlayerShot(world)]!;
    shot.weaponId = 'wpn_seeker';
    shot.x = shot.prevX = first.x;
    shot.y = shot.prevY = first.y;
    shot.vx = 0;
    shot.vy = -2_304;
    shot.maxAgeTicks = 20;
    shot.damageSub = 100;
    shot.pierceRemaining = 1;
    shot.homingTargetUid = -1;
    shot.turnRateAng = 0;
    const ctx = getLiveOverhaulContext(world, REGISTRY);
    stepPlayerDamageAndKills(world, REGISTRY, ctx);
    expect(first.hpSub).toBeGreaterThan(0);
    expect(shot.hitUids).toContain(first.uid);
    expect(shot.pierceRemaining).toBe(0);
    stepMotionAndEnemyAI(world, REGISTRY, ctx);
    expect(shot.homingTargetUid).toBe(-1);
    expect(shot.vx).toBe(0);
  });

  it('never stretches focused Iron Bastion falloff beyond native 96–180 px reach', () => {
    function hit(weaponId: WeaponId, focused: boolean, range: number, distance: number, upgradeMask = 1): number {
      const world = makeWorld({ weaponId });
      const e = spawnDummy(world, 0, -distance * FX_SCALE);
      const shot = world.pools.playerShots[allocPlayerShot(world)]!;
      shot.weaponId = weaponId;
      shot.x = shot.prevX = e.x;
      shot.y = shot.prevY = e.y;
      shot.originY = p1(world).y;
      shot.rangeFx = range * FX_SCALE;
      shot.firedFocused = focused;
      shot.upgradeMask = upgradeMask;
      shot.damageSub = 10_000;
      stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
      return e.maxHpSub - e.hpSub;
    }
    expect(hit('wpn_flame', true, 180, 96)).toBe(10_000);
    expect(hit('wpn_flame', true, 180, 120)).toBe(hit('wpn_flame', true, 180, 120, 0));
    expect(hit('wpn_flame', true, 180, 180)).toBe(8_000);
    expect(hit('wpn_flame', false, 180, 180)).toBe(8_000);
    expect(hit('wpn_spread', true, 360, 220)).toBe(9_000);
  });
});

/* ------------------------------------------------------------------ */
/* Iron Bastion hard leading-edge cap (180 px) & swept shot collision  */
/* ------------------------------------------------------------------ */

describe('Iron Bastion leading-edge cap', () => {
  function spawnAirDummy(world: WorldState, y: number): EnemySlot {
    const e = spawnDummy(world, 0, 0, 1_000_000);
    e.layer = 'air';
    e.x = p1(world).x;
    e.y = y;
    e.spawnX = e.x;
    e.spawnY = y;
    e.radiusFx = 256;
    return e;
  }

  function fireAndFly(world: WorldState, expectedCapFx: number): void {
    const p = p1(world);
    p.y = 80_000;
    p.fireCooldownTicks = 0;
    const ctx = getLiveOverhaulContext(world, REGISTRY);
    stepPlayerWeapons(world, [INPUT_BIT.FIRE, 0], REGISTRY, ctx);
    const shot = world.pools.playerShots.find((s) => s.active);
    expect(shot?.hardRangeCapFx).toBe(expectedCapFx);
    expect(SHARK_FIRE_MAX_EDGE_FX).toBe(180 * FX_SCALE);
    for (let i = 0; i < 60; i++) {
      stepMotionAndEnemyAI(world, REGISTRY, ctx);
      stepPlayerDamageAndKills(world, REGISTRY, ctx);
      if (!world.pools.playerShots.some((s) => s.active)) break;
    }
  }

  it('the flak burst hits a target whose centre sits right at the tier leading edge (Lv1 150 px & Lv6 180 px) with edge falloff', () => {
    // Lv 1: hard cap 150 px (38_400 Fx)
    const lv1CapFx = 150 * FX_SCALE;
    const w1 = makeWorld({ weaponId: 'wpn_flame' });
    const originY = 80_000;
    const target1 = spawnAirDummy(w1, originY - lv1CapFx);
    fireAndFly(w1, lv1CapFx);
    expect(target1.hpSub).toBeLessThan(1_000_000);
    expect(1_000_000 - target1.hpSub).toBeLessThan(5_280); // edge falloff below point-blank 5_280 SubHp volley

    // Lv 6: hard cap 180 px (SHARK_FIRE_MAX_EDGE_FX = 46_080 Fx)
    const w6 = makeWorld({ weaponId: 'wpn_flame', startWeaponLevel: 6 });
    expect(p1(w6).weaponLevel).toBe(6);
    const target6 = spawnAirDummy(w6, originY - SHARK_FIRE_MAX_EDGE_FX);
    fireAndFly(w6, SHARK_FIRE_MAX_EDGE_FX);
    expect(target6.hpSub).toBeLessThan(1_000_000);
  });

  it('the flak burst never reaches a target beyond its tier leading edge (Lv1 > 150 px & Lv6 > 180 px)', () => {
    const lv1CapFx = 150 * FX_SCALE;
    const originY = 80_000;
    const w1 = makeWorld({ weaponId: 'wpn_flame' });
    const target1 = spawnAirDummy(w1, originY - lv1CapFx - 257);
    fireAndFly(w1, lv1CapFx);
    expect(target1.hpSub).toBe(1_000_000);

    const w6 = makeWorld({ weaponId: 'wpn_flame', startWeaponLevel: 6 });
    const target6 = spawnAirDummy(w6, originY - SHARK_FIRE_MAX_EDGE_FX - 257);
    fireAndFly(w6, SHARK_FIRE_MAX_EDGE_FX);
    expect(target6.hpSub).toBe(1_000_000);
  });

  it('swept shot collision catches fast 14 px/t Emerald Beam bolts passing through a tiny target with zero tunneling', () => {
    const world = makeWorld({ weaponId: 'wpn_beam' });
    const p = p1(world);
    p.y = 80_000;
    // Place a tiny 1 px target halfway between two 14 px/t beam ticks (7 px above muzzle, aligned with center core).
    const target = spawnAirDummy(world, p.y - 7 * FX_SCALE);
    target.hpSub = 100_000;
    target.maxHpSub = 100_000;
    target.radiusFx = FX_SCALE; // 1 px target: point test at t=1 (y-14 px) would miss!

    p.fireCooldownTicks = 0;
    const ctx = getLiveOverhaulContext(world, REGISTRY);
    stepPlayerWeapons(world, [INPUT_BIT.FIRE, 0], REGISTRY, ctx);
    stepMotionAndEnemyAI(world, REGISTRY, ctx);
    stepPlayerDamageAndKills(world, REGISTRY, ctx);
    expect(target.hpSub).toBe(100_000 - 968); // balance-v5 beam ×1.10
  });
});

/* ------------------------------------------------------------------ */
/* v0.8 R2 invariants: pickup clamp, hit-stop latch & boss-add lead-in */
/* ------------------------------------------------------------------ */

describe('v0.8 R2 sim invariants', () => {
  it('clamps pickup spawn X to [8, 262] px so edge drops stay reachable under every plane envelope', () => {
    const world = makeWorld({ weaponId: 'wpn_flame' });
    spawnPickup(world, 'medal', -5_000, 10_000, 200);
    spawnPickup(world, 'medal', 0, 10_000, 200);
    spawnPickup(world, 'medal', PLAYFIELD_W_FX, 10_000, 200);
    spawnPickup(world, 'medal', PLAYFIELD_W_FX + 5_000, 10_000, 200);
    spawnPickup(world, 'medal', 30_000, 10_000, 200);
    const active = world.pools.pickups.filter((pk) => pk.active).map((pk) => pk.x);
    expect(active).toEqual([2_048, 2_048, PLAYFIELD_W_FX - 2_048, PLAYFIELD_W_FX - 2_048, 30_000]);
  });

  it('latches tap-and-release inputs inside hit-stop and consumes them on the first live tick without double-firing held buttons', () => {
    // 1. Tap-and-release BOMB strictly inside a 4-tick freeze fires on the first live tick.
    const tapWorld = makeWorld({ weaponId: 'wpn_spread' });
    const tp = p1(tapWorld);
    tp.bombs = 2;
    tapWorld.hitStopTicks = 4;
    stepWorld(tapWorld, 0, 0, REGISTRY); // freeze 3
    stepWorld(tapWorld, INPUT_BIT.BOMB | INPUT_BIT.AUTOFIRE_TOGGLE, 0, REGISTRY); // freeze 2: pressed
    stepWorld(tapWorld, 0, 0, REGISTRY); // freeze 1: released inside freeze!
    stepWorld(tapWorld, 0, 0, REGISTRY); // freeze 0
    expect(tp.bombs).toBe(2);
    expect(tp.hitStopLatchedInputMask & INPUT_BIT.BOMB).toBe(INPUT_BIT.BOMB);
    const autofireBefore = tp.autofireEnabled;
    // First live tick with input = 0 consumes the latched bomb and autofire toggle.
    stepWorld(tapWorld, 0, 0, REGISTRY);
    expect(tp.bombs).toBe(1);
    expect(tp.stats.bombsUsed).toBe(1);
    expect(tp.autofireEnabled).toBe(!autofireBefore);
    expect(tp.hitStopLatchedInputMask).toBe(0);

    // 2. Button already held BEFORE hit-stop stays held across freeze -> NEVER double-fires on resume.
    const holdWorld = makeWorld({ weaponId: 'wpn_spread' });
    const hp = p1(holdWorld);
    hp.bombs = 2;
    hp.prevInputMask = INPUT_BIT.AUTOFIRE_TOGGLE;
    const holdAutoBefore = hp.autofireEnabled;
    holdWorld.hitStopTicks = 3;
    stepWorld(holdWorld, INPUT_BIT.AUTOFIRE_TOGGLE, 0, REGISTRY);
    stepWorld(holdWorld, INPUT_BIT.AUTOFIRE_TOGGLE, 0, REGISTRY);
    stepWorld(holdWorld, INPUT_BIT.AUTOFIRE_TOGGLE, 0, REGISTRY);
    expect(hp.hitStopLatchedInputMask).toBe(0);
    stepWorld(holdWorld, INPUT_BIT.AUTOFIRE_TOGGLE, 0, REGISTRY);
    expect(hp.autofireEnabled).toBe(holdAutoBefore);

    // 3. Afterburner dash tapped and released inside hit-stop fires on the first live tick.
    const dashWorld = makeWorld({ weaponId: 'wpn_spread', modules: ['sys_active_afterburner'] });
    const dp = p1(dashWorld);
    dashWorld.hitStopTicks = 2;
    stepWorld(dashWorld, INPUT_BIT.ACTIVE, 0, REGISTRY);
    stepWorld(dashWorld, 0, 0, REGISTRY);
    expect(dp.dashTicksRemaining).toBe(0);
    stepWorld(dashWorld, 0, 0, REGISTRY);
    expect(dp.dashTicksRemaining).toBeGreaterThan(0);
  });

  it('gives boss phase adds and top-edge boss summons a spawn lead-in slide (intangible during slide) while keeping part-launched summons on-part', () => {
    // 1. S1 Colossus Phase 2 spawns top-edge adds (corvette + recovery red blimp) with leadInTicks > 0, off-screen & intangible.
    const s1 = makeWorld({ weaponId: 'wpn_spread' });
    spawnBoss(s1, 'boss_s1_colossus', CONTENT_REGISTRY);
    s1.boss.entryRemainingTicks = 0;
    const core = s1.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s1_colossus_core')!;
    core.hpSub = Math.floor(core.maxHpSub * 0.55);
    s1.boss.coreHpSub = core.hpSub;
    stepWorld(s1, 0, 0, CONTENT_REGISTRY);
    const phaseAdds = s1.pools.enemies.filter((e) => e.active && e.isBossAdd);
    expect(phaseAdds.length).toBeGreaterThan(0);
    for (const add of phaseAdds) {
      const def = CONTENT_REGISTRY.enemies[add.enemyId!]!;
      expect(add.leadInTicks, `${add.enemyId} starts with lead-in`).toBeGreaterThan(0);
      expect(add.y + (def.visHalfHFx ?? 0), `${add.enemyId} starts fully off-screen`).toBeLessThan(0);
      // Intangible during lead-in: a player shot placed directly on top of the sliding add deals 0 damage.
      const sIdx = allocPlayerShot(s1);
      const shot = s1.pools.playerShots[sIdx]!;
      shot.pilot = 0;
      shot.x = add.x;
      shot.y = add.y;
      shot.prevX = add.x;
      shot.prevY = add.y;
      shot.radiusFx = 4_096;
      shot.damageSub = 5_000;
      shot.maxAgeTicks = 10;
      const hpBefore = add.hpSub;
      stepPlayerDamageAndKills(s1, CONTENT_REGISTRY, getLiveOverhaulContext(s1, CONTENT_REGISTRY));
      expect(add.hpSub, `${add.enemyId} intangible during lead-in`).toBe(hpBefore);
    }

    // 2. S2 Dreadnought Phase 3 catapult summons have spawnFromPart: true -> spawn directly on the catapult with leadInTicks === 0.
    const s2 = makeWorld({ weaponId: 'wpn_spread' });
    spawnBoss(s2, 'boss_s2_dreadnought', CONTENT_REGISTRY);
    s2.boss.entryRemainingTicks = 0;
    s2.boss.y = CONTENT_REGISTRY.bosses.boss_s2_dreadnought.hoverYFx;
    const s2Core = s2.pools.enemies.find((e) => e.active && e.uid === s2.boss.coreUid)!;
    s2Core.hpSub = Math.floor(s2Core.maxHpSub * 0.25); // enter Phase 3 (<= 30% HP) where AA_L/AA_R catapults unfold
    stepWorld(s2, 0, 0, CONTENT_REGISTRY);
    expect(s2.boss.phaseIndex).toBe(2);
    // Clear the Phase-1 Red Blimp phase add so only Phase-2 catapult summons are measured below.
    for (const e of s2.pools.enemies) if (e.active && e.isBossAdd) e.active = false;
    s2.boss.summonTimers = [1, 1];
    stepWorld(s2, 0, 0, CONTENT_REGISTRY);
    const partSummons = s2.pools.enemies.filter((e) => e.active && e.isBossAdd);
    expect(partSummons.length).toBeGreaterThan(0);
    for (const sum of partSummons) {
      expect(sum.leadInTicks, `${sum.enemyId} spawnFromPart keeps leadInTicks === 0`).toBe(0);
      expect(sum.y, `${sum.enemyId} spawns on deck`).toBeGreaterThan(0);
    }

    // 3. Top-edge boss summons (spawnFromPart: false) get a spawn lead-in slide just like phase adds.
    const topBossDef = {
      ...CONTENT_REGISTRY.bosses.boss_s2_dreadnought,
      phases: CONTENT_REGISTRY.bosses.boss_s2_dreadnought.phases.map((ph, idx) =>
        idx === 2 && ph.summons !== undefined
          ? {
              ...ph,
              summons: ph.summons.map((sm) => ({ ...sm, spawnFromPart: false })),
            }
          : ph,
      ),
    };
    const topReg: ContentRegistry = {
      ...CONTENT_REGISTRY,
      bosses: { ...CONTENT_REGISTRY.bosses, boss_s2_dreadnought: topBossDef },
    };
    const s2Top = makeWorld({ weaponId: 'wpn_spread' });
    spawnBoss(s2Top, 'boss_s2_dreadnought', topReg);
    s2Top.boss.entryRemainingTicks = 0;
    s2Top.boss.y = topBossDef.hoverYFx;
    const s2TopCore = s2Top.pools.enemies.find((e) => e.active && e.uid === s2Top.boss.coreUid)!;
    s2TopCore.hpSub = Math.floor(s2TopCore.maxHpSub * 0.25);
    stepWorld(s2Top, 0, 0, topReg);
    expect(s2Top.boss.phaseIndex).toBe(2);
    for (const e of s2Top.pools.enemies) if (e.active && e.isBossAdd) e.active = false;
    s2Top.boss.summonTimers = [1, 1];
    stepWorld(s2Top, 0, 0, topReg);
    const topSummons = s2Top.pools.enemies.filter((e) => e.active && e.isBossAdd);
    expect(topSummons.length).toBeGreaterThan(0);
    for (const sum of topSummons) {
      const def = CONTENT_REGISTRY.enemies[sum.enemyId!]!;
      expect(sum.leadInTicks, `${sum.enemyId} top-edge summon gets lead-in`).toBeGreaterThan(0);
      expect(sum.y + (def.visHalfHFx ?? 0), `${sum.enemyId} top-edge summon starts off-screen`).toBeLessThan(0);
    }
  });
});

describe('hit-stop dash continuity', () => {
  it.each([
    [INPUT_BIT.RIGHT, 0, 1],
    [INPUT_BIT.RIGHT, INPUT_BIT.LEFT, 1],
    [INPUT_BIT.LEFT, INPUT_BIT.RIGHT, -1],
  ])('uses direction at tap (%i) before held direction (%i)', (tap, held, sign) => {
    const world = makeWorld({ modules: ['sys_active_afterburner'] });
    const p = p1(world);
    world.hitStopTicks = 2;
    stepWorld(world, tap | INPUT_BIT.ACTIVE, 0, REGISTRY);
    stepWorld(world, 0, 0, REGISTRY);
    stepWorld(world, held, 0, REGISTRY);
    expect(p.dashVx * sign).toBeGreaterThan(0);
    expect(p.dashVy).toBe(0);
    expect(p.prevInputMask).toBe(held);
  });

  it('a neutral tap inside the freeze dashes straight up, whatever is held once it ends', () => {
    const world = makeWorld({ modules: ['sys_active_afterburner'] });
    const p = p1(world);
    world.hitStopTicks = 2;
    stepWorld(world, INPUT_BIT.ACTIVE, 0, REGISTRY);
    stepWorld(world, 0, 0, REGISTRY);
    stepWorld(world, INPUT_BIT.LEFT, 0, REGISTRY);
    expect(p.dashVx).toBe(0);
    expect(p.dashVy).toBeLessThan(0);
    expect(p.hitStopLatchedInputMask).toBe(0);
  });

  it('a Prow dash shattered by a bullet rams its path on that same tick', () => {
    const world = makeWorld({ modules: ['sys_active_afterburner', 'sys_hull_ram_prow'] });
    const p = p1(world);
    p.iFrames = 0;
    p.autofireEnabled = false;
    const speed = scaleBps(p.combatStats.moveSpeedFx, SYSTEM_MODULE_PARAMS.afterburnerDashSpeedBps);
    const target = spawnDummy(world, 0, -speed, 5_000);
    target.layer = 'air';
    const bullet = spawnBullet(world, p.x, p.y);
    stepWorld(world, INPUT_BIT.ACTIVE, 0, REGISTRY);
    expect(bullet.active).toBe(false);
    expect([p.stats.shatters, p.stats.kills]).toEqual([1, 1]);
    expect(target.hpSub).toBeLessThanOrEqual(0);
  });

  it('one Prow shatter pays for all four kills across heavy-kill freezes', () => {
    const world = makeWorld({ modules: ['sys_active_afterburner', 'sys_hull_ram_prow'] });
    const p = p1(world);
    p.iFrames = 0;
    p.autofireEnabled = false;
    const speed = scaleBps(p.combatStats.moveSpeedFx, SYSTEM_MODULE_PARAMS.afterburnerDashSpeedBps);
    const targets = [1, 4, 7, 10].map((tick) => {
      const e = spawnDummy(world, 0, -tick * speed, 5_000);
      e.layer = 'air';
      e.explosionSize = 'large';
      return e;
    });
    stepWorld(world, INPUT_BIT.ACTIVE, 0, REGISTRY);
    expect(world.hitStopTicks).toBe(2);
    for (let i = 0; i < 20; i++) stepWorld(world, 0, 0, REGISTRY);
    expect(targets.map((e) => e.hpSub <= 0)).toEqual([true, true, true, true]);
    expect([p.stats.shatters, p.stats.kills]).toEqual([1, 4]);
  });
});

describe('pickup timing', () => {
  it('a missed Gold Rush medal resets the chain even if the pilot deathbombs', () => {
    const world = makeWorld({ modules: ['sys_tac_gold_rush'] });
    armPendingDeathbomb(world);
    world.economy.medalChainBps = 4_000;
    spawnPickup(world, 'medal', p1(world).x, 377 * FX_SCALE, 1);
    stepWorld(world, 0, 0, REGISTRY);
    expect(eventTypes(world)).toContain('medal_missed');
    stepWorld(world, INPUT_BIT.BOMB, 0, REGISTRY);
    expect(p1(world).status).toBe('Alive');
    expect(world.economy.medalChainBps).toBe(0);
  });

  it('a missed medal clamps the shatter debt to the chain it was cut from', () => {
    for (const [modules, chain] of [
      [[], 4_000 - MEDAL_CHAIN_STEP_BPS],
      [['sys_tac_gold_rush'], 0],
    ] as const) {
      const world = makeWorld({ modules });
      world.economy.medalChainBps = 4_000;
      world.economy.shatterDebtBps = 3_000;
      spawnPickup(world, 'medal', p1(world).x, 377 * FX_SCALE, 1);
      stepWorld(world, 0, 0, REGISTRY);
      expect(eventTypes(world)).toContain('medal_missed');
      expect([world.economy.medalChainBps, world.economy.shatterDebtBps]).toEqual([chain, chain]);
    }
  });

  it.each([20, 70])('release immediately cancels Tractor Focus pull or snap at %i px', (distance) => {
    const world = makeWorld({ modules: ['sys_focus_tractor'] });
    const p = p1(world);
    spawnPickup(world, 'medal', p.x + distance * FX_SCALE, p.y, 1);
    const medal = world.pools.pickups[0]!;
    stepWorld(world, INPUT_BIT.FOCUS, 0, REGISTRY);
    expect(medal.magnetizedBy).toBe(0);
    const x = medal.x;
    stepWorld(world, 0, 0, REGISTRY);
    expect(medal).toMatchObject({ active: true, x, vx: 0, magnetizedBy: -1 });
  });
});

describe('boss armor and destructible ordnance', () => {
  function fireAt(world: WorldState, target: { x: number; y: number }, damageSub: number, pierceRemaining = 0) {
    const shot = world.pools.playerShots[allocPlayerShot(world)]!;
    return Object.assign(shot, {
      x: target.x, y: target.y, prevX: target.x, prevY: target.y, originY: target.y,
      damageSub, pierceRemaining, ordnanceBreaker: true, maxAgeTicks: 30, rangeFx: 100_000,
    });
  }

  function heldMine(world: WorldState) {
    spawnBoss(world, 'boss_s8_storm_kraken', REGISTRY);
    const claw = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s8_arm_grappler_l')!;
    claw.x = p1(world).x;
    claw.y = p1(world).y - 48 * FX_SCALE;
    const mine = spawnBullet(world, claw.x, claw.y, {
      ordnanceKind: 'mine', heldByEnemyUid: claw.uid, hpSub: 2_500, grabDamageSub: 30_000,
    });
    claw.grabHeldBulletUid = mine.uid;
    return { mine, claw };
  }

  it.each([0, 2])('an intact held mine soaks multiple same-tick hits without leaking to the claw (pierce %i)', (pierce) => {
    // At Lv 6 the Overhaul boss damage budget admits the full 90,000 SubHp burst.
    const world = makeWorld({ weaponId: 'wpn_beam', startWeaponLevel: 6 });
    const { mine, claw } = heldMine(world);
    const hp = claw.hpSub;
    const first = fireAt(world, mine, 1_000, pierce);
    const last = fireAt(world, mine, 1_500, 0);
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    expect(mine.active).toBe(false);
    expect(first.pierceRemaining).toBe(pierce - 1);
    expect(last.active).toBe(false);
    // Neither the surviving-mine hit (even with pierce 2) nor the non-piercing finisher bleeds direct damage into the claw.
    expect(hp - claw.hpSub).toBe(3 * mine.grabDamageSub);
    expect(claw.grabHeldBulletUid).toBe(-1);
    expect(world.boss.lastBombDamageTick).toBe(TICK_NEVER);
  });

  it('a solid blast wall in front of the claw shields the held mine', () => {
    for (const walled of [false, true]) {
      const world = makeWorld({ weaponId: 'wpn_beam' });
      const { mine } = heldMine(world);
      const shot = fireAt(world, mine, 1_000);
      shot.prevY = mine.y + 40 * FX_SCALE;
      const wall = world.pools.hazards[allocHazard(world)]!;
      Object.assign(wall, {
        kind: 'solid_wall', x: mine.x, y: mine.y + 28 * FX_SCALE, halfWFx: 20 * FX_SCALE, halfHFx: 2 * FX_SCALE,
        telegraphTicks: walled ? 0 : 30, remainingTicks: 100, maxTicks: 100,
      });
      stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
      expect(mine.hpSub).toBe(walled ? 2_500 : 1_500);
    }
  });

  it('shooting a held mine point-blank never harms the shooter', () => {
    const world = makeWorld({ weaponId: 'wpn_beam' });
    const p = p1(world);
    const { mine } = heldMine(world);
    p.x = mine.x;
    p.y = mine.y + 14 * FX_SCALE;
    p.iFrames = 0;
    const shields = p.shieldCharges;
    fireAt(world, mine, 5_000);
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    expect(mine.active).toBe(false);
    expect([p.status, p.shieldCharges, p.stats.shatters]).toEqual(['Alive', shields, 0]);
  });

  it.each([true, false])('Reactive Armor releases and jams the claw under D-073 cooldown=%s', (cooldown) => {
    const world = makeWorld({ modules: ['sys_hull_reactive_armor'] });
    const { mine, claw } = heldMine(world);
    const hp = claw.hpSub;
    world.tick = 500;
    world.boss.bombDamageCapSub = 5_000;
    world.boss.lastBombDamageTick = cooldown ? 499 : TICK_NEVER;
    shatterHit(world);
    expect(mine.active).toBe(false);
    expect(claw).toMatchObject({ grabHeldBulletUid: -1, jamUntilTick: 545, jamScaleBps: 0 });
    expect(hp - claw.hpSub).toBe(cooldown ? 0 : 5_000);
    expect(world.boss.lastBombDamageTick).toBe(cooldown ? 499 : 500);
    const hit = world.events.events.slice(0, world.events.count).find((e) => e.type === 'enemy_hit' && e.value === claw.uid);
    expect(hit).toMatchObject({ armored: cooldown, chain: cooldown ? 0 : 1 });
  });

  it('shooting one settled Pyro pod mine detonates the adjacent cluster only', () => {
    const world = makeWorld();
    const pod = spawnDummy(world, 0, -120 * FX_SCALE);
    pod.enemyId = 'enemy_pyro_cluster_pod';
    spawnSplitOnDeath(world, REGISTRY, pod);
    pod.active = false;
    const ctx = getLiveOverhaulContext(world, REGISTRY);
    for (let i = 0; i < 80; i++) stepMotionAndEnemyAI(world, REGISTRY, ctx);
    const cluster = world.pools.enemyBullets.filter((b) => b.active);
    expect(cluster).toHaveLength(4);
    expect(cluster.every((b) => b.vx === 0 && b.vy === 0)).toBe(true);
    const distant = spawnMissile(world, pod.x, pod.y + 80 * FX_SCALE);
    fireAt(world, cluster[0]!, cluster[0]!.hpSub);
    stepPlayerDamageAndKills(world, REGISTRY, ctx);
    expect(cluster.every((b) => !b.active)).toBe(true);
    expect(distant.active).toBe(true);
  });

  it('a Hijack ram sees the new unguarded core when the last hardpoint died on the previous tick', () => {
    const world = makeWorld();
    const p = p1(world);
    p.autofireEnabled = false;
    spawnBoss(world, 'boss_s1_colossus', REGISTRY);
    world.boss.y = REGISTRY.bosses.boss_s1_colossus.hoverYFx;
    world.boss.entryRemainingTicks = 2;
    stepWorld(world, 0, 0, REGISTRY);
    const core = world.pools.enemies.find((e) => e.active && e.uid === world.boss.coreUid)!;
    expect(core.coreArmoredAtTickStart).toBe(true);
    for (const e of world.pools.enemies) if (e !== core) e.active = false;
    p.wingmanActive = true;
    p.wingmanPhase = 1;
    p.wingmanX = core.x;
    p.wingmanY = core.y;
    const hp = core.hpSub;
    stepWorld(world, 0, 0, REGISTRY);
    expect(hp - core.hpSub).toBe(SYSTEM_MODULE_PARAMS.hijackRamDamageSub);
  });

  it.each(['beam', 'wingman'])('the last guard lost to a %s still armors the core for Step 9', (source) => {
    const world = makeWorld();
    const p = p1(world);
    p.autofireEnabled = false;
    spawnBoss(world, 'boss_s1_colossus', REGISTRY);
    world.boss.y = REGISTRY.bosses.boss_s1_colossus.hoverYFx;
    world.boss.entryRemainingTicks = 2;
    stepWorld(world, 0, 0, REGISTRY);
    const core = world.pools.enemies.find((e) => e.active && e.uid === world.boss.coreUid)!;
    const guards = world.pools.enemies.filter((e) => e.active && e.bossPartId !== null && e !== core);
    const guard = guards[0]!;
    for (const other of guards.slice(1)) other.active = false;
    guard.hpSub = 1;
    if (source === 'wingman') {
      p.wingmanActive = true;
      p.wingmanPhase = 1;
      p.wingmanX = guard.x;
      p.wingmanY = guard.y;
    } else {
      spawnBullet(world, guard.x - 30 * FX_SCALE, guard.y, {
        isBeam: true, friendlyFire: true, sourceEnemyUid: core.uid, lengthFx: 32 * FX_SCALE, damageSub: 100,
      });
    }
    const hp = core.hpSub;
    fireAt(world, core, 1_000);
    stepWorld(world, 0, 0, REGISTRY);
    expect(guard.active).toBe(false);
    expect(core.coreArmoredAtTickStart).toBe(true);
    expect(hp - core.hpSub).toBe(scaleBps(1_000, BOSS_CORE_ARMOR_MULT_BPS));
  });

  it('shooting an S7 cluster bomblet point-blank chains the cluster without harming the shooter', () => {
    const world = makeWorld({ weaponId: 'wpn_spread', startWeaponLevel: 1 });
    const p = p1(world);
    p.iFrames = 0;
    const primary = spawnBullet(world, p.x, p.y - 14 * FX_SCALE, {
      ordnanceKind: 'mine',
      hpSub: 2_500,
      chainRadiusFx: 11_264,
    });
    const neighbor = spawnBullet(world, p.x + 12 * FX_SCALE, p.y - 14 * FX_SCALE, {
      ordnanceKind: 'mine',
      hpSub: 2_500,
      chainRadiusFx: 11_264,
    });
    fireAt(world, primary, 5_000);
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    expect(primary.active).toBe(false);
    expect(neighbor.active).toBe(false);
    expect(p.shieldCharges).toBe(1);
    expect(p.status).toBe('Alive');
  });
});

/* ------------------------------------------------------------------ */
/* Collision seams                                                     */
/* ------------------------------------------------------------------ */

describe('collision seams', () => {
  /** A shot flying from (`x`, `fromY`) to (`x`, `toY`) this tick. */
  function shotAlong(world: WorldState, x: number, fromY: number, toY: number, patch: Record<string, unknown> = {}) {
    const shot = world.pools.playerShots[allocPlayerShot(world)]!;
    return Object.assign(shot, {
      weaponId: p1(world).weaponId, x, y: toY, prevX: x, prevY: fromY, originX: x, originY: fromY, vx: 0, vy: toY - fromY,
      radiusFx: 512, damageSub: 1_000, pierceRemaining: 0, maxAgeTicks: 60, rangeFx: 200_000, ...patch,
    });
  }

  function settle(world: WorldState): void {
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
  }

  it('a hovering Chakram disc deals no ordinary hit; the same disc on its return does', () => {
    for (const returnPhase of [1, 2]) {
      const world = makeWorld({ weaponId: 'wpn_chakram' });
      const e = spawnDummy(world, 0, -80 * FX_SCALE);
      const disc = shotAlong(world, e.x, e.y, e.y, { returnPhase, apexTicks: 3, pierceRemaining: 99 });
      settle(world);
      expect(e.hpSub < e.maxHpSub, `phase ${returnPhase}`).toBe(returnPhase === 2);
      expect(disc.active).toBe(true);
    }
  });

  it('shot-blocking cover deflects an outbound disc at base return speed, catch-eligible at once and never hovering', () => {
    const world = makeWorld({ weaponId: 'wpn_chakram' });
    const e = spawnDummy(world, 0, -40 * FX_SCALE);
    e.blocksShots = true;
    const fromY = e.y + 14 * FX_SCALE;
    const disc = shotAlong(world, e.x, fromY, e.y, { returnPhase: 0, pierceRemaining: 99 });
    settle(world);
    expect([disc.active, disc.returnPhase, disc.apexTicks, disc.fuseTriggerRadiusFx]).toEqual([true, 2, 0, 0]);
    expect([disc.x, disc.y]).toEqual([e.x, fromY]);
    expect(disc.vy).toBeGreaterThan(0);
    expect(CHAKRAM_BASE_RETURN_SPEED_FX).toBe(2_176);
    expect(Math.abs(fxHypot(disc.vx, disc.vy) - CHAKRAM_BASE_RETURN_SPEED_FX)).toBeLessThanOrEqual(8);
  });

  it('a fast shot meets the shield part in front before the part behind it, whichever slot each sits in', () => {
    for (const shieldLast of [false, true]) {
      const world = makeWorld();
      const p = p1(world);
      spawnBoss(world, 'boss_s1_colossus', REGISTRY);
      const turrets = world.pools.enemies.filter((e) => e.active && e.bossPartId !== null && !world.boss.coreUids.includes(e.uid));
      const [lower, higher] = [turrets[0]!, turrets[1]!];
      const shield = shieldLast ? higher : lower;
      const behind = shieldLast ? lower : higher;
      for (const e of world.pools.enemies) if (e !== shield && e !== behind) e.active = false;
      for (const e of [shield, behind]) Object.assign(e, { x: p.x, radiusFx: 8 * FX_SCALE, shutterOpen: true, bossPresence: 0, submergedState: 0 });
      shield.y = p.y - 60 * FX_SCALE;
      shield.blocksShots = true;
      behind.y = p.y - 100 * FX_SCALE;
      const hp = behind.hpSub;
      const shot = shotAlong(world, p.x, p.y - 20 * FX_SCALE, p.y - 110 * FX_SCALE);
      settle(world);
      expect([shot.active, behind.hpSub], `shieldLast=${shieldLast}`).toEqual([false, hp]);
    }
  });

  it('a weaker crater never prolongs a stronger burn; an equal one does', () => {
    for (const [damageSub, extends_] of [[400, false], [1_000, true]] as const) {
      const world = makeWorld();
      const e = spawnDummy(world, 0, -80 * FX_SCALE);
      Object.assign(e, { shutterOpen: true, burnTicks: 5, burnDpsSub: 1_000, burnPilot: 0 });
      const crater = world.pools.hazards[allocHazard(world)]!;
      Object.assign(crater, { kind: 'napalm', pilot: 0, x: e.x, y: e.y, radiusFx: 20 * FX_SCALE, damageSub, remainingTicks: 100, maxTicks: 100 });
      settle(world);
      expect(e.burnDpsSub).toBe(1_000);
      expect(e.burnTicks > 5, `crater ${damageSub}`).toBe(extends_);
    }
  });

  it('a weaker burn applied over a stronger one changes neither its strength nor its clock (6_000 / 30 t then 1_200 / 120 t)', () => {
    const world = makeWorld();
    const e = spawnDummy(world, 0, -80 * FX_SCALE);
    e.shutterOpen = true;
    const ctx = getLiveOverhaulContext(world, REGISTRY);
    ctx.applyBurn(e, 0, 6_000, 30);
    ctx.applyBurn(e, 0, 1_200, 120);
    expect([e.burnDpsSub, e.burnTicks]).toEqual([6_000, 30]);
    // An equal or stronger one refreshes, never shortens.
    ctx.applyBurn(e, 0, 6_000, 10);
    expect([e.burnDpsSub, e.burnTicks]).toEqual([6_000, 30]);
    ctx.applyBurn(e, 0, 7_000, 60);
    expect([e.burnDpsSub, e.burnTicks]).toEqual([7_000, 60]);
  });

  it('a Point-Defense dart stops on a solid wall instead of cutting the round behind it', () => {
    for (const walled of [false, true]) {
      const world = makeWorld();
      const p = p1(world);
      const mine = spawnBullet(world, p.x, p.y - 60 * FX_SCALE, { ordnanceKind: 'mine', hpSub: 1_000, maxHpSub: 1_000, radiusFx: 1_024 });
      const dart = shotAlong(world, p.x, p.y - 10 * FX_SCALE, p.y - 70 * FX_SCALE, { isInterceptor: true, ordnanceBreaker: true, damageSub: 9_999 });
      Object.assign(world.pools.hazards[allocHazard(world)]!, {
        kind: 'solid_wall', shape: 'rect', x: p.x, y: p.y - 40 * FX_SCALE, halfWFx: 20 * FX_SCALE, halfHFx: 2 * FX_SCALE,
        telegraphTicks: walled ? 0 : 30, remainingTicks: 100, maxTicks: 100,
      });
      settle(world);
      expect(mine.active, `walled=${walled}`).toBe(walled);
      if (walled) expect(dart.active).toBe(false);
    }
  });

  it('a turret shot down on the same tick as its hull keeps its own kill credit', () => {
    /** Capacitor paid for one turret 24 px ahead (Cyan Shrike close-air support pays its shooter extra). */
    const paid = (hullDies: boolean, turretShot: boolean): number => {
      const world = makeWorld({ weaponId: 'wpn_spread' });
      const p = p1(world);
      p.shieldCharges = 0;
      const hull = spawnDummy(world, 0, -300 * FX_SCALE);
      const turret = spawnDummy(world, 0, -24 * FX_SCALE);
      turret.parentEnemyUid = hull.uid;
      turret.capacitorValue = 10_000;
      hull.capacitorValue = 0;
      if (hullDies) hull.hpSub = 0;
      if (turretShot) turret.hpSub = 0;
      for (const e of [hull, turret]) e.lastHitPilot = 0;
      settle(world);
      expect(turret.active).toBe(false);
      return p.capacitorGauge;
    };
    const alone = paid(false, true);
    expect(alone).toBeGreaterThan(0);
    expect(paid(true, true)).toBe(alone);
    // A turret that merely goes down with its hull is no shot of its own.
    expect(paid(true, false)).toBeLessThan(alone);
  });

  it('a boss part suppresses ship contact only during its surfacing cue (3 -> 2 -> 0), never during its pre-dive warning (0 -> 2 -> 3)', () => {
    const cycle = CONTENT_REGISTRY.bosses.boss_s8_storm_kraken.parts.find((p) => p.id === 'boss_s8_arm_lasher_l')!.presence!;
    const cases = [
      { label: 'surfaced', elapsed: 0, presence: 0 as const, safe: false },
      { label: 'dive_warning', elapsed: cycle.surfaceTicks, presence: 2 as const, safe: false },
      { label: 'surfacing_cue', elapsed: cycle.surfaceTicks + cycle.warningTicks + cycle.submergedTicks, presence: 2 as const, safe: true },
    ] as const;
    for (const c of cases) {
      const world = makeWorld();
      const p = p1(world);
      spawnBoss(world, 'boss_s8_storm_kraken', REGISTRY);
      world.boss.entryRemainingTicks = 0;
      world.boss.elapsedTicks = c.elapsed;
      const lasher = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s8_arm_lasher_l')!;
      for (const e of world.pools.enemies) if (e !== lasher) e.active = false;
      Object.assign(lasher, { x: p.x, y: p.y, shutterOpen: true, bossPresence: c.presence });
      world.boss.x = p.x;
      world.boss.y = p.y;
      p.iFrames = 0;
      expect(isBossPartSurfacing(world, REGISTRY, lasher), c.label).toBe(c.safe);
      const [x, y] = [p.x, p.y];
      stepCollisionsShatterAndBeacons(world, REGISTRY);
      expect(p.stats.shatters, c.label).toBe(c.safe ? 0 : 1);
      if (!c.safe) continue;
      expect([p.x, p.y], c.label).toEqual([x, y]);
      const hp = lasher.hpSub;
      shotAlong(world, lasher.x, lasher.y, lasher.y);
      settle(world);
      expect(lasher.hpSub, c.label).toBeLessThan(hp);
    }
  });
});

describe('per-tick pilot reads', () => {
  it('the pod trail starts as a ring ordered by lag behind the head', () => {
    const p = p1(makeWorld({ weaponId: 'wpn_seeker' }));
    const n = p.podTrailY.length;
    const byLag = Array.from({ length: n }, (_, lag) => at(p.podTrailY, (p.podTrailHead - lag + n) % n));
    expect(byLag[0]).toBe(p.y);
    for (let lag = 1; lag < n; lag++) expect(at(byLag, lag)).toBeGreaterThan(at(byLag, lag - 1));
  });

  it('FOCUS held on the last takeoff tick is still masked and counts from the next one', () => {
    const world = makeWorld();
    world.timeline.takeoffTicksRemaining = 1;
    stepWorld(world, INPUT_BIT.FOCUS, 0, REGISTRY);
    expect(world.timeline.takeoffTicksRemaining).toBe(0);
    // `stepWorld` advanced the tick, so ask about the tick that just ran.
    world.tick -= 1;
    expect(isPilotFocused(world, p1(world))).toBe(false);
    world.tick += 1;
    stepWorld(world, INPUT_BIT.FOCUS, 0, REGISTRY);
    expect(isPilotFocused(world, p1(world))).toBe(true);
  });
});

describe('no-hit sector bonus', () => {
  /** Quiet S1 whose no-hit bonus is worth something, one tick before the stage hand-over. */
  const PAYING: ContentRegistry = createTestRegistry({
    sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: { ...QUIET_SECTOR_1, bossId: 'boss_s1_colossus', clearNoHitBonusScore: 1_000 } },
  });

  function handOver(outcome: 'defeated' | 'timedOut', runKind: 'campaign' | 'boss_practice', noHit = true): WorldState {
    const world = createWorldState(
      createV07WorldInit({ seed: 1, sectorId: 'sec_1_emerald_foothills', registry: PAYING, weapons: ['wpn_spread', null], mode: 'solo', runKind, maxSectorIndex: 1 }),
    );
    world.boss.bossId = 'boss_s1_colossus';
    world.boss[outcome] = true;
    world.timeline.sectorNoHitValid = noHit;
    world.timeline.sectorClearGraceTicks = 1;
    stepWorld(world, 0, 0, PAYING, { maxSectorIndex: 1 });
    return world;
  }

  it('is paid for a clean boss kill only: never after a timeout, a hit or in Boss Practice', () => {
    const paid = (w: WorldState) => [w.economy.score > 0, w.economy.noHitSectors];
    expect(paid(handOver('defeated', 'campaign'))).toEqual([true, 1]);
    expect(paid(handOver('defeated', 'campaign', false))).toEqual([false, 0]);
    expect(paid(handOver('timedOut', 'campaign'))).toEqual([false, 0]);
    expect(paid(handOver('defeated', 'boss_practice'))).toEqual([false, 0]);
  });
});
