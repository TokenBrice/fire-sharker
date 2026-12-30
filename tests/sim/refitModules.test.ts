/**
 * Refit v2 (docs/archive/plans/refit-v2.md §5) — one focused deterministic sim test per live Module mechanic:
 * Afterburner dispatch, Strafe Rails, Dive Planes, Flywheel, Knife-Edge, Tractor Focus, Heavy Plating,
 * Vector Thrusters, Breakaway Mounts, Reserve Pump,
 * Reactive Armor, Ramming Prow (incl. the dash sweep), Graze Battery (incl. the co-op hand-off), Point-Defense
 * partner cover, Sabot Core, Gold Rush and Demolition Charges. Echo / Stasis / Hijack / Carpet Run / Split Charges / Salvage
 * Rig (W2) live in `actives.test.ts` and `warheads.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { SystemModuleId } from '@content/systemModules';
import { BGM_BOSS_SECTOR, type ContentRegistry, type SectorDef, type WeaponId } from '@content/types';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import {
  BOMB_FRAG_GRAZE_DIRECT,
  CAPACITOR_GRAZE_BASE,
  GAUGE_FULL,
  MEDAL_CHAIN_MAX_BPS,
  MEDAL_CHAIN_STEP_BPS,
  PLAYFIELD_H_FX,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  TICK_NEVER,
} from '@sim/constants';
import { scaleBps } from '@sim/math/fixed';
import { allocEnemy, allocEnemyBullet, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import { MAX_MOVE_SPEED_FX, MAX_SHIELD_CHARGES_V4, hasSystemFlag } from '@sim/state/pilotStats';
import {
  INPUT_BIT, cloneWorldState, computeStateHash, createWorldState, restoreWorldState, type PlayerState, type WorldState,
} from '@sim/state/world';
import { snapshotBossArmorAtTickStart, spawnBoss } from '@sim/systems/boss';
import { creditCapacitor } from '@sim/systems/capacitor';
import { getLiveOverhaulContext, stepBombsAndDeathbombs, stepCollisionsShatterAndBeacons, stepGrazeRing, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { spawnPickup, stepPickupsAndEconomy } from '@sim/systems/economy';
import { stepInputAndTimers } from '@sim/systems/input';
import { isPilotFocused, stepPlayerMovement, tickDashCounters } from '@sim/systems/movement';
import { stepFocusBookkeeping } from '@sim/systems/overhaulCore';
import { installPilotModules } from '@sim/systems/refitOffer';
import { stepPlayerWeapons } from '@sim/systems/weapons';
import { stepWorld } from '@sim/step';
import { createV07WorldInit, createWorldFromV07Init } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const PX = 256;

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
}

function makeWorld(opts: WorldOpts = {}): WorldState {
  const weaponId = opts.weaponId ?? 'wpn_spread';
  const mode = opts.mode ?? 'solo';
  const world = createWorldState(
    createV07WorldInit({
      seed: 7,
      sectorId: 'sec_1_emerald_foothills',
      registry: REGISTRY,
      weapons: [weaponId, mode === 'coop' ? weaponId : null],
      mode,
    }),
  );
  world.timeline.takeoffTicksRemaining = 0;
  if (opts.modules !== undefined && opts.modules.length > 0) installPilotModules(world.players[0], opts.modules, REGISTRY);
  return world;
}

function p1(world: WorldState): PlayerState {
  return world.players[0];
}

function spawnBullet(world: WorldState, x: number, y: number, overrides: Partial<EnemyBulletSlot> = {}): EnemyBulletSlot {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  b.x = x;
  b.y = y;
  b.radiusFx = PX;
  b.maxAgeTicks = 600;
  Object.assign(b, overrides);
  return b;
}

function spawnMissile(world: WorldState, x: number, y: number): EnemyBulletSlot {
  return spawnBullet(world, x, y, { radiusFx: 1_536, hpSub: 1_500, maxHpSub: 1_500, ordnanceKind: 'missile', shape: 'orb', maxAgeTicks: 10_000 });
}

/** Stationary non-firing enemy relative to P1 (`layer` air collides with the ship). */
function spawnEnemy(world: WorldState, dx: number, dy: number, layer: 'air' | 'ground', hpSub: number): EnemySlot {
  const p = p1(world);
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.x = p.x + dx;
  e.y = p.y + dy;
  e.spawnX = e.x;
  e.spawnY = e.y;
  e.hpSub = hpSub;
  e.maxHpSub = hpSub;
  e.radiusFx = PX;
  e.bodyRadiusFx = 2 * PX;
  e.layer = layer;
  e.shutterOpen = true;
  e.attackTimers.length = 0;
  return e;
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  return (ax - bx) * (ax - bx) + (ay - by) * (ay - by);
}

/** Full shield-less graze-ready pilot with empty gauges. */
function primeGraze(p: PlayerState, focused: boolean): void {
  p.shieldCharges = 0;
  p.capacitorGauge = 0;
  p.bombFragmentGauge = 0;
  p.iFrames = 0;
  p.capacitorLockoutTicks = 0;
  p.prevInputMask = focused ? INPUT_BIT.FOCUS : 0;
}

/* ------------------------------------------------------------------ */
/* Active                                                              */
/* ------------------------------------------------------------------ */

describe('Refit v2 — Afterburner (the single ACTIVE dispatch point)', () => {
  it('ACTIVE starts the dash only with Afterburner held; Echo / Stasis / Hijack never dash or touch its cooldown', () => {
    const burner = makeWorld({ modules: ['sys_active_afterburner'] });
    stepInputAndTimers(burner, INPUT_BIT.ACTIVE, 0);
    expect(p1(burner).dashTicksRemaining).toBe(SYSTEM_MODULE_PARAMS.afterburnerDashTicks);
    expect(p1(burner).activeCooldownTicks).toBe(SYSTEM_MODULE_PARAMS.afterburnerCooldownTicks);
    for (const id of ['sys_active_echo', 'sys_active_stasis', 'sys_active_hijack'] as const) {
      const world = makeWorld({ modules: [id] });
      stepInputAndTimers(world, INPUT_BIT.ACTIVE, 0);
      expect([p1(world).dashTicksRemaining, p1(world).activeCooldownTicks], id).toEqual([0, 0]);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Focus                                                               */
/* ------------------------------------------------------------------ */

describe('Refit v2 — Strafe Rails', () => {
  it('focused flight ignores vertical input and strafes at the unfocused speed; unfocused flight is unchanged', () => {
    const rails = makeWorld({ modules: ['sys_focus_strafe_rails'] });
    const p = p1(rails);
    const x0 = p.x;
    const y0 = p.y;
    stepPlayerMovement(rails, [INPUT_BIT.FOCUS | INPUT_BIT.UP | INPUT_BIT.RIGHT, 0]);
    expect([p.x - x0, p.y - y0]).toEqual([p.combatStats.moveSpeedFx, 0]);
    stepPlayerMovement(rails, [INPUT_BIT.FOCUS | INPUT_BIT.UP, 0]);
    expect(p.y).toBe(y0);
    const y1 = p.y;
    stepPlayerMovement(rails, [INPUT_BIT.UP, 0]);
    expect(y1 - p.y).toBe(p.combatStats.moveSpeedFx);
    // Without the rails FOCUS is the plain 50 % Precision Dodge.
    const plain = makeWorld();
    const q = p1(plain);
    const qx = q.x;
    stepPlayerMovement(plain, [INPUT_BIT.FOCUS | INPUT_BIT.RIGHT, 0]);
    expect(q.x - qx).toBe(q.combatStats.focusSpeedFx);
  });
});

function move(world: WorldState, input: number): [number, number] {
  const p = p1(world);
  stepPlayerMovement(world, [input, 0]);
  return [p.x - p.prevX, p.y - p.prevY];
}

describe('Dive Planes', () => {
  const { FOCUS, LEFT, RIGHT, UP, DOWN } = INPUT_BIT;

  it('uses 87.5% only on pure net vertical Focus and cancels opposing inputs', () => {
    const world = makeWorld({ weaponId: 'wpn_flame', modules: ['sys_focus_dive_planes'] });
    expect(move(world, UP)).toEqual([0, -640]);
    expect(move(world, FOCUS | UP)).toEqual([0, -560]);
    expect(move(world, FOCUS | DOWN)).toEqual([0, 560]);
    expect(move(world, FOCUS | LEFT | RIGHT | UP)).toEqual([0, -560]);
    expect(move(world, FOCUS | UP | DOWN)).toEqual([0, 0]);
    expect(move(world, FOCUS | LEFT)).toEqual([-320, 0]);
    const plain = makeWorld({ weaponId: 'wpn_flame' });
    expect(move(world, FOCUS | UP | RIGHT)).toEqual(move(plain, FOCUS | UP | RIGHT));
  });

  it('wins on pure vertical input while Strafe Rails wins laterally and diagonally', () => {
    const world = makeWorld({ weaponId: 'wpn_flame', modules: ['sys_focus_dive_planes', 'sys_focus_strafe_rails'] });
    expect(move(world, FOCUS | UP)).toEqual([0, -560]);
    expect(move(world, FOCUS | LEFT | RIGHT | DOWN)).toEqual([0, 560]);
    expect(move(world, FOCUS | RIGHT)).toEqual([640, 0]);
    expect(move(world, FOCUS | UP | LEFT)).toEqual([-640, 0]);
  });
});

function holdFocus(world: WorldState, ticks: number): void {
  for (let i = 0; i < ticks; i++) stepFocusBookkeeping(world, [INPUT_BIT.FOCUS, 0]);
}

describe('Flywheel', () => {
  it('requires 48 consecutive ticks and includes the release tick in the ten ticks of coast', () => {
    const world = makeWorld({ modules: ['sys_focus_flywheel'] });
    const p = p1(world);
    holdFocus(world, 47);
    stepFocusBookkeeping(world, [0, 0]);
    expect([p.focused, p.focusHeldTicks, p.focusCoastTicks]).toEqual([false, 0, 0]);
    holdFocus(world, 48);
    for (let tick = 49; tick <= 58; tick++) {
      stepFocusBookkeeping(world, [0, 0]);
      expect([p.focused, p.focusHeldTicks, p.focusPhysicalStreakTicks, p.focusCoastTicks]).toEqual([true, tick, 0, 58 - tick]);
    }
    stepFocusBookkeeping(world, [0, 0]);
    expect([p.focused, p.focusHeldTicks, p.focusCoastTicks]).toEqual([false, 0, 0]);
  });

  it.each([3, 48])('repressing keeps weapon Focus continuous but qualifies anew (%i physical ticks)', (ticks) => {
    const world = makeWorld({ modules: ['sys_focus_flywheel'] });
    const p = p1(world);
    holdFocus(world, 48);
    for (let i = 0; i < 4; i++) stepFocusBookkeeping(world, [0, 0]);
    holdFocus(world, 1);
    expect([p.focused, p.focusHeldTicks, p.focusPhysicalStreakTicks, p.focusCoastTicks]).toEqual([true, 53, 1, 0]);
    holdFocus(world, ticks - 1);
    stepFocusBookkeeping(world, [0, 0]);
    expect([p.focused, p.focusHeldTicks, p.focusCoastTicks]).toEqual(ticks === 48 ? [true, 101, 9] : [false, 0, 0]);
  });

  it('leaves movement, Strafe Rails, Dive Planes, Knife-Edge and Tractor Focus on physical input', () => {
    const world = makeWorld({ modules: [
      'sys_focus_flywheel', 'sys_focus_strafe_rails', 'sys_focus_dive_planes', 'sys_focus_knife_edge', 'sys_focus_tractor',
    ] });
    const p = p1(world);
    primeGraze(p, true);
    holdFocus(world, 48);
    const { held } = stepInputAndTimers(world, INPUT_BIT.UP, 0);
    stepPlayerMovement(world, held);
    stepFocusBookkeeping(world, held);
    expect(p.focused).toBe(true);
    expect(isPilotFocused(world, p)).toBe(false);
    expect(p.prevY - p.y).toBe(p.combatStats.moveSpeedFx);
    spawnBullet(world, p.x + 12 * PX, p.y);
    stepGrazeRing(world, REGISTRY);
    expect([p.stats.grazes, p.bombFragmentGauge]).toEqual([1, BOMB_FRAG_GRAZE_DIRECT]);
    spawnPickup(world, 'medal', p.x + 80 * PX, p.y, 0);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(world.pools.pickups.find((pk) => pk.active && pk.kind === 'medal')!.magnetizedBy).not.toBe(0);
  });

  it.each(WEAPON_PLANE_ORDER)('%s: coast matches held Focus shots and Overhaul registers through tick 58', (weaponId) => {
    const world = makeWorld({ weaponId, modules: ['sys_focus_flywheel'] });
    const p = p1(world);
    p.upgradeMask = 0b111; // Guidance, Rail, Choke, Dragon Breath or Lance
    p.autofireEnabled = false;
    for (let i = 0; i < 48; i++) stepWorld(world, INPUT_BIT.FOCUS, 0, REGISTRY);
    const held = cloneWorldState(world);
    for (let i = 0; i < 10; i++) {
      stepWorld(world, INPUT_BIT.FIRE, 0, REGISTRY);
      stepWorld(held, INPUT_BIT.FIRE | INPUT_BIT.FOCUS, 0, REGISTRY);
      expect(p.overhaulRegs).toEqual(p1(held).overhaulRegs);
    }
    const shots = world.pools.playerShots.filter((shot) => shot.active);
    expect(shots.some((shot) => shot.firedFocused)).toBe(true);
    expect(shots).toEqual(held.pools.playerShots.filter((shot) => shot.active));
  });

  it('preserves the exact remaining coast and hashes across mid-coast clone and restore', () => {
    const world = makeWorld({ modules: ['sys_focus_flywheel'] });
    holdFocus(world, 48);
    for (let i = 0; i < 4; i++) stepWorld(world, 0, 0, REGISTRY);
    const snapshot = cloneWorldState(world);
    expect(p1(snapshot).focusCoastTicks).toBe(6);
    expect(computeStateHash(snapshot)).toBe(computeStateHash(world));
    holdFocus(world, 2);
    restoreWorldState(world, snapshot);
    for (let i = 0; i < 7; i++) {
      stepWorld(world, 0, 0, REGISTRY);
      stepWorld(snapshot, 0, 0, REGISTRY);
      expect(p1(world).focused).toBe(i < 6);
      expect(computeStateHash(world)).toBe(computeStateHash(snapshot));
    }
  });

  it('ignores takeoff, inactive pilots and pilots without Flywheel', () => {
    const world = makeWorld({ modules: ['sys_focus_flywheel'] });
    const p = p1(world);
    world.timeline.takeoffTicksRemaining = 1;
    stepFocusBookkeeping(world, stepInputAndTimers(world, INPUT_BIT.FOCUS, 0).held);
    expect([p.focused, p.focusPhysicalStreakTicks, p.focusCoastTicks]).toEqual([false, 0, 0]);
    world.timeline.takeoffTicksRemaining = 0;
    holdFocus(world, 48);
    p.status = 'PendingDeathbomb';
    stepFocusBookkeeping(world, [0, 0]);
    expect([p.focused, p.focusPhysicalStreakTicks, p.focusCoastTicks]).toEqual([false, 0, 0]);
    p.status = 'Alive';
    installPilotModules(p, [], REGISTRY);
    holdFocus(world, 48);
    expect([p.focused, p.focusPhysicalStreakTicks, p.focusCoastTicks]).toEqual([true, 0, 0]);
    stepFocusBookkeeping(world, [0, 0]);
    expect(p.focused).toBe(false);
  });
});

describe('Refit v2 — Knife-Edge', () => {
  it('focused: 8 px graze ring paying 3× Capacitor, Score and bomb fragments; unfocused: the plain ring at 1×', () => {
    const graze = (modules: readonly SystemModuleId[], focused: boolean, dxPx: number): { cap: number; frag: number; score: number; grazes: number } => {
      const world = makeWorld({ modules });
      const p = p1(world);
      primeGraze(p, focused);
      spawnBullet(world, p.x + dxPx * PX, p.y);
      const score0 = world.economy.score;
      stepGrazeRing(world, REGISTRY);
      return { cap: p.capacitorGauge, frag: p.bombFragmentGauge, score: world.economy.score - score0, grazes: p.stats.grazes };
    };
    const plain = graze([], false, 6);
    expect(plain).toMatchObject({ cap: CAPACITOR_GRAZE_BASE * 2, frag: BOMB_FRAG_GRAZE_DIRECT, grazes: 1 });
    const knife = graze(['sys_focus_knife_edge'], true, 6);
    expect(SYSTEM_MODULE_PARAMS.knifeEdgeGrazeRadiusFx).toBe(8 * PX);
    expect(knife.cap).toBe(3 * plain.cap);
    expect(knife.frag).toBe(3 * plain.frag);
    expect(knife.score).toBe(3 * plain.score);
    // Outside the 8 px ring (but inside the chassis ring) a focused Knife-Edge pilot grazes nothing.
    const plainWide = graze([], true, 12);
    expect(plainWide.grazes).toBe(1);
    expect(graze(['sys_focus_knife_edge'], true, 12).grazes).toBe(0);
    // Unfocused, Knife-Edge keeps the chassis ring at 1×.
    expect(graze(['sys_focus_knife_edge'], false, 12)).toEqual(graze([], false, 12));
  });
});

describe('Refit v2 — Tractor Focus', () => {
  it('a 96 px magnet that pulls medals only while FOCUS is held', () => {
    expect(SYSTEM_MODULE_PARAMS).not.toHaveProperty('tractorRadiusFx');
    const world = makeWorld({ modules: ['sys_focus_tractor'] });
    const p = p1(world);
    expect(p.combatStats.tractorRadiusFx).toBe(96 * PX);
    p.x = 135 * PX;
    p.y = 220 * PX;
    spawnPickup(world, 'medal', p.x + 80 * PX, p.y, 0);
    const medal = world.pools.pickups.find((pk) => pk.active && pk.kind === 'medal')!;
    p.prevInputMask = 0;
    expect(isPilotFocused(world, p)).toBe(false);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(medal.magnetizedBy).not.toBe(0);
    p.prevInputMask = INPUT_BIT.FOCUS;
    expect(isPilotFocused(world, p)).toBe(true);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(medal.magnetizedBy).toBe(0);
    // A pilot without the module never magnetizes, focused or not.
    const plain = makeWorld();
    const q = p1(plain);
    q.prevInputMask = INPUT_BIT.FOCUS;
    spawnPickup(plain, 'medal', q.x + 40 * PX, q.y, 0);
    stepPickupsAndEconomy(plain, REGISTRY);
    expect(plain.pools.pickups.find((pk) => pk.active && pk.kind === 'medal')!.magnetizedBy).not.toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* Hull                                                                */
/* ------------------------------------------------------------------ */

describe('Refit v2 — Heavy Plating', () => {
  it('+1 empty shield slot and −10 % move speed (Focus stays exactly 50 %)', () => {
    const base = p1(makeWorld()).combatStats;
    const plated = p1(makeWorld({ modules: ['sys_hull_heavy_plating'] }));
    expect(plated.combatStats.maxShieldCharges).toBe(base.maxShieldCharges + 1);
    expect(plated.shieldCharges).toBe(base.maxShieldCharges); // the new slot installs empty
    expect(plated.combatStats.moveSpeedFx).toBe(706); // Shrike 784 − 10 %
    expect(plated.combatStats.focusSpeedFx).toBe(353);
  });
});

describe('Refit v2 — Vector Thrusters', () => {
  it('+10 % move speed on every plane with Focus at exactly 50 %; stat-only; cancels Heavy Plating\'s −10 %', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const base = p1(makeWorld({ weaponId })).combatStats;
      const thrusters = p1(makeWorld({ weaponId, modules: ['sys_hull_vector_thrusters'] })).combatStats;
      const both = p1(makeWorld({ weaponId, modules: ['sys_hull_vector_thrusters', 'sys_hull_heavy_plating'] })).combatStats;
      const boosted = (base.moveSpeedFx + scaleBps(base.moveSpeedFx, 1_000)) & ~1;
      expect(thrusters.moveSpeedFx, weaponId).toBe(boosted);
      expect(thrusters.focusSpeedFx, weaponId).toBe(boosted >> 1);
      expect(thrusters.moveSpeedFx, weaponId).toBeGreaterThan(base.moveSpeedFx);
      expect(thrusters.moveSpeedFx, weaponId).toBeLessThanOrEqual(MAX_MOVE_SPEED_FX);
      expect(thrusters.systemFlags).toBe(0);
      expect([thrusters.maxShieldCharges, thrusters.shatterLockoutTicks, thrusters.tractorRadiusFx], weaponId).toEqual([
        base.maxShieldCharges,
        base.shatterLockoutTicks,
        base.tractorRadiusFx,
      ]);
      // The two Hull speed terms cancel to the bare chassis.
      expect([both.moveSpeedFx, both.focusSpeedFx], weaponId).toEqual([base.moveSpeedFx, base.focusSpeedFx]);
      // Plating keeps its +1 shield slot (the Bulwark already sits at the 2-charge ceiling and is never offered it).
      expect(both.maxShieldCharges, weaponId).toBe(Math.min(base.maxShieldCharges + 1, MAX_SHIELD_CHARGES_V4));
    }
    // Worked example: Shrike 784 + 10 % = 862, even-quantized to 862 / 431.
    const shrike = p1(makeWorld({ modules: ['sys_hull_vector_thrusters'] })).combatStats;
    expect([shrike.moveSpeedFx, shrike.focusSpeedFx]).toEqual([862, 431]);
  });

  it('a tick of flight covers the boosted distance and FOCUS exactly half of it; the Afterburner dash scales with it', () => {
    const thrusters = makeWorld({ modules: ['sys_hull_vector_thrusters'] });
    const p = p1(thrusters);
    const x0 = p.x;
    stepPlayerMovement(thrusters, [INPUT_BIT.RIGHT, 0]);
    expect(p.x - x0).toBe(p.combatStats.moveSpeedFx);
    const x1 = p.x;
    stepPlayerMovement(thrusters, [INPUT_BIT.FOCUS | INPUT_BIT.RIGHT, 0]);
    expect(p.x - x1).toBe(p.combatStats.focusSpeedFx);
    expect((p.x - x1) * 2).toBe(p.combatStats.moveSpeedFx);
    // The bare Shrike chassis covers 784 over the same tick.
    const plain = makeWorld();
    const xPlain = p1(plain).x;
    stepPlayerMovement(plain, [INPUT_BIT.RIGHT, 0]);
    expect(p1(plain).x - xPlain).toBe(784);

    // The dash is 2.6× the derived (boosted) speed: 862 → 2_241.
    const dash = makeWorld({ modules: ['sys_active_afterburner', 'sys_hull_vector_thrusters'] });
    const q = p1(dash);
    q.activeCooldownTicks = 0;
    q.iFrames = 0;
    stepInputAndTimers(dash, INPUT_BIT.ACTIVE | INPUT_BIT.UP, 0);
    expect([q.dashTicksRemaining, q.dashVx, q.dashVy]).toEqual([
      SYSTEM_MODULE_PARAMS.afterburnerDashTicks,
      0,
      -scaleBps(q.combatStats.moveSpeedFx, SYSTEM_MODULE_PARAMS.afterburnerDashSpeedBps),
    ]);
    expect(q.combatStats.moveSpeedFx).toBe(862);
    expect(q.dashVy).toBe(-2_241);
  });
});

function hitPilot(world: WorldState): void {
  const p = p1(world);
  p.iFrames = 0;
  spawnBullet(world, p.x, p.y);
  stepCollisionsShatterAndBeacons(world, REGISTRY);
}

describe('Breakaway Mounts', () => {
  const { FOCUS, RIGHT, UP } = INPUT_BIT;

  it('refreshes on real shatters, scales with current empty sockets and expires exactly at +90', () => {
    const world = makeWorld({ weaponId: 'wpn_flame', modules: ['sys_hull_breakaway'] });
    const p = p1(world);
    const speeds = () => [move(world, RIGHT)[0], move(world, RIGHT | FOCUS)[0]];
    p.shieldCharges = 0;
    expect(p.lastShatterTick).toBe(TICK_NEVER);
    expect(speeds()).toEqual([640, 320]);
    p.shieldCharges = 2;
    world.tick = 100;
    hitPilot(world);
    expect([p.shieldCharges, p.lastShatterTick, p.iFrames, p.capacitorLockoutTicks]).toEqual([1, 100, 54, 180]);
    expect(speeds()).toEqual([736, 368]);
    world.tick = 160;
    hitPilot(world);
    expect([p.shieldCharges, p.lastShatterTick, p.iFrames, p.capacitorLockoutTicks]).toEqual([0, 160, 30, 180]);
    expect(speeds()).toEqual([832, 416]);
    world.tick = 249;
    expect(speeds()).toEqual([832, 416]);
    p.shieldCharges = 1;
    expect(speeds()).toEqual([736, 368]);
    p.shieldCharges = 2;
    expect(speeds()).toEqual([640, 320]);
    p.shieldCharges = 0;
    world.tick = 250;
    expect(speeds()).toEqual([640, 320]);
  });

  it('caps before halving or applying Dive Planes and ignores future shatters', () => {
    const world = makeWorld({ modules: ['sys_hull_breakaway', 'sys_hull_heavy_plating', 'sys_focus_dive_planes'] });
    const p = p1(world);
    p.shieldCharges = 0;
    p.lastShatterTick = world.tick + 1;
    expect(move(world, RIGHT)).toEqual([706, 0]);
    world.tick++;
    expect(move(world, RIGHT)).toEqual([864, 0]);
    expect(move(world, RIGHT | FOCUS)).toEqual([432, 0]);
    expect(move(world, UP | FOCUS)).toEqual([0, -756]);
  });

  it.each([0, 1, 10])('clears the burst and Flywheel on solo death after %i release ticks', (released) => {
    const world = makeWorld({ modules: ['sys_hull_breakaway', 'sys_focus_flywheel'] });
    const p = p1(world);
    p.lives = 2;
    p.shieldCharges = 0;
    p.bombs = 0;
    p.lastShatterTick = world.tick;
    holdFocus(world, 48);
    for (let i = 0; i < released; i++) stepFocusBookkeeping(world, [0, 0]);
    expect(p.focused).toBe(true);
    hitPilot(world);
    expect([p.status, p.lives, p.lastShatterTick]).toEqual(['Alive', 1, TICK_NEVER]);
    expect([p.focused, p.focusHeldTicks, p.focusPhysicalStreakTicks, p.focusCoastTicks]).toEqual([false, 0, 0, 0]);
    expect(move(world, RIGHT)).toEqual([784, 0]);
  });

  it('clears lastShatterTick, focused and focusHeldTicks unconditionally on solo death without modules', () => {
    const world = makeWorld({ modules: [] });
    const p = p1(world);
    p.lives = 2;
    p.shieldCharges = 0;
    p.bombs = 0;
    p.lastShatterTick = world.tick;
    holdFocus(world, 30);
    expect([p.focused, p.focusHeldTicks]).toEqual([true, 30]);
    hitPilot(world);
    expect([p.status, p.lives, p.lastShatterTick]).toEqual(['Alive', 1, TICK_NEVER]);
    expect([p.focused, p.focusHeldTicks]).toEqual([false, 0]);
  });

  it('clears stored shatter and Flywheel state on co-op beacon redeploy', () => {
    const world = makeWorld({ mode: 'coop', modules: ['sys_hull_breakaway', 'sys_focus_flywheel'] });
    const p = p1(world);
    p.lives = 2;
    p.shieldCharges = 0;
    p.bombs = 0;
    hitPilot(world);
    expect(p.status).toBe('DownedBeacon');
    p.lastShatterTick = world.tick;
    p.focusPhysicalStreakTicks = 48;
    p.focusCoastTicks = 4;
    p.beacon.remainingTicks = 1;
    stepCollisionsShatterAndBeacons(world, REGISTRY);
    expect([p.status, p.lastShatterTick, p.focusPhysicalStreakTicks, p.focusCoastTicks]).toEqual(['Alive', TICK_NEVER, 0, 0]);
  });

  it.each(['SittingOut', 'Eliminated'] as const)('clears the burst on %s sector redeploy', (status) => {
    const world = makeWorld({ mode: 'coop', modules: ['sys_hull_breakaway'] });
    const p = p1(world);
    p.status = status;
    p.lives = 0;
    p.lastShatterTick = world.tick;
    world.timeline.sectorClearInvuln = true;
    world.timeline.sectorClearGraceTicks = 1;
    stepWorld(world, 0, 0, REGISTRY);
    expect([world.timeline.sectorIndex, p.status, p.lastShatterTick]).toEqual([1, 'Alive', TICK_NEVER]);
  });
});

describe('Refit v2 — Reactive Armor', () => {
  it('a shatter detonates a 72 px blast: ordnance cut, non-boss air shoved 24 px and dealt 4_000 SubHp; lockout 120', () => {
    const run = (modules: readonly SystemModuleId[]) => {
      const world = makeWorld({ modules });
      const p = p1(world);
      p.shieldCharges = 1;
      p.iFrames = 0;
      const missile = spawnMissile(world, p.x + 40 * PX, p.y);
      const far = spawnMissile(world, p.x + 90 * PX, p.y);
      const air = spawnEnemy(world, 0, -50 * PX, 'air', 10_000);
      const ground = spawnEnemy(world, -40 * PX, 0, 'ground', 10_000);
      const air0 = { x: air.x, y: air.y };
      spawnBullet(world, p.x, p.y);
      stepCollisionsShatterAndBeacons(world, REGISTRY);
      expect(p.stats.shatters).toBe(1);
      return { p, missile, far, air, air0, ground };
    };
    const plain = run([]);
    expect([plain.missile.active, plain.air.hpSub, plain.ground.hpSub]).toEqual([true, 10_000, 10_000]);
    expect(plain.p.capacitorLockoutTicks).toBe(180);

    const armored = run(['sys_hull_reactive_armor']);
    expect(hasSystemFlag(armored.p, SYS_FLAG.REACTIVE_ARMOR)).toBe(true);
    expect(armored.missile.active).toBe(false);
    expect(armored.far.active).toBe(true);
    expect(armored.air.hpSub).toBe(10_000 - SYSTEM_MODULE_PARAMS.reactiveArmorDamageSub);
    expect(armored.ground.hpSub).toBe(10_000 - SYSTEM_MODULE_PARAMS.reactiveArmorDamageSub);
    expect(armored.ground.x).toBe(armored.ground.spawnX); // only air is shoved
    expect(armored.air.y).toBe(armored.air0.y - SYSTEM_MODULE_PARAMS.reactiveArmorPushFx);
    expect(armored.air.lastHitSource).toBe('shockwave');
    expect(armored.p.capacitorLockoutTicks).toBe(120);
  });

  it('never touches boss parts', () => {
    const world = makeWorld({ modules: ['sys_hull_reactive_armor'] });
    spawnBoss(world, 'boss_s1_colossus', REGISTRY);
    world.boss.entryRemainingTicks = 0;
    const p = p1(world);
    const parts = world.pools.enemies.filter((e) => e.active && e.bossPartId !== null);
    for (const e of parts) {
      e.x = p.x + 30 * PX;
      e.y = p.y - 30 * PX;
    }
    const hp = parts.map((e) => e.hpSub);
    p.shieldCharges = 1;
    p.iFrames = 0;
    spawnBullet(world, p.x, p.y);
    stepCollisionsShatterAndBeacons(world, REGISTRY);
    expect(parts.map((e) => e.hpSub)).toEqual(hp);
  });
});

describe('Refit v2 — Ramming Prow', () => {
  it('a shielded ram deals 20_000 SubHp to light air (max HP ≤ 200) and shoves heavier craft 48 px', () => {
    const ram = (modules: readonly SystemModuleId[], hpSub: number) => {
      const world = makeWorld({ modules });
      const p = p1(world);
      p.shieldCharges = 1;
      p.iFrames = 0;
      const e = spawnEnemy(world, 0, -2 * PX, 'air', hpSub);
      const y0 = e.y;
      stepCollisionsShatterAndBeacons(world, REGISTRY);
      expect(p.stats.shatters).toBe(1);
      return { e, dy: y0 - e.y };
    };
    const light = ram(['sys_hull_ram_prow'], 15_000);
    expect(light.e.hpSub).toBe(15_000 - SYSTEM_MODULE_PARAMS.ramProwDamageSub);
    expect(light.e.lastHitSource).toBe('ram');
    const heavy = ram(['sys_hull_ram_prow'], 30_000);
    expect(heavy.e.hpSub).toBe(30_000);
    expect(heavy.dy).toBeGreaterThan(0);
    expect(distSq(0, 0, 0, heavy.dy)).toBeLessThanOrEqual(SYSTEM_MODULE_PARAMS.ramProwPushFx * SYSTEM_MODULE_PARAMS.ramProwPushFx);
    expect(SYSTEM_MODULE_PARAMS.ramProwPushFx).toBe(48 * PX);
    // Without the prow: the base 2_500 SubHp ram on ≤ 12_000 craft.
    expect(ram([], 10_000).e.hpSub).toBe(7_500);
  });

  it('with Reactive Armor, a craft the shatter blast already killed is not rammed again (one kill, shockwave credit)', () => {
    const world = makeWorld({ modules: ['sys_hull_reactive_armor', 'sys_hull_ram_prow'] });
    const p = p1(world);
    p.shieldCharges = 1;
    p.iFrames = 0;
    const e = spawnEnemy(world, 0, -2 * PX, 'air', SYSTEM_MODULE_PARAMS.reactiveArmorDamageSub);
    stepCollisionsShatterAndBeacons(world, REGISTRY);
    expect(p.stats.shatters).toBe(1);
    expect(e.hpSub).toBe(0);
    expect(p.stats.kills).toBe(1);
    expect(e.lastHitSource).toBe('shockwave');
  });

  it('a full Afterburner dash rams every light air craft on its whole path for the one shatter (live tick order)', () => {
    const dash = (modules: readonly SystemModuleId[], preIFrames: number) => {
      const world = makeWorld({ modules });
      const p = p1(world);
      p.shieldCharges = 2;
      p.iFrames = preIFrames;
      p.activeCooldownTicks = 0;
      const speed = scaleBps(p.combatStats.moveSpeedFx, SYSTEM_MODULE_PARAMS.afterburnerDashSpeedBps);
      // Four light craft strung up the dash path (dash ticks 1, 4, 7 and 10).
      const craft = [1, 4, 7, 10].map((k) => spawnEnemy(world, 0, -k * speed, 'air', 5_000));
      for (let t = 0; t < SYSTEM_MODULE_PARAMS.afterburnerDashTicks + 2; t++) {
        const { held } = stepInputAndTimers(world, t === 0 ? INPUT_BIT.ACTIVE : 0, 0);
        stepPlayerMovement(world, held, REGISTRY.weaponPlanes);
        stepCollisionsShatterAndBeacons(world, REGISTRY);
        tickDashCounters(world);
        world.tick += 1;
      }
      return { p, dead: craft.map((e) => e.hpSub <= 0), hit: craft.map((e) => e.hpSub < 5_000) };
    };
    const prow = dash(['sys_active_afterburner', 'sys_hull_ram_prow'], 0);
    expect(prow.dead).toEqual([true, true, true, true]);
    expect(prow.p.stats.shatters).toBe(1); // one shatter pays for the whole path
    expect(prow.p.shieldCharges).toBe(1);
    expect(prow.p.stats.kills).toBe(4);
    // A dash that never shattered (already in i-frames) rams nothing; without the Prow only the struck craft is hit.
    expect(dash(['sys_active_afterburner', 'sys_hull_ram_prow'], 60).dead).toEqual([false, false, false, false]);
    expect(dash(['sys_active_afterburner'], 0).hit).toEqual([true, false, false, false]);
  });

  it('an Afterburner dash that shatters rams every other light air craft along its swept path', () => {
    const world = makeWorld({ modules: ['sys_active_afterburner', 'sys_hull_ram_prow'] });
    const p = p1(world);
    p.shieldCharges = 1;
    p.iFrames = 0;
    p.dashTicksRemaining = 4;
    p.prevX = p.x;
    p.prevY = p.y + 60 * PX;
    const first = spawnEnemy(world, 0, 30 * PX, 'air', 5_000);
    const second = spawnEnemy(world, 0, 10 * PX, 'air', 5_000);
    const off = spawnEnemy(world, 40 * PX, 30 * PX, 'air', 5_000);
    stepCollisionsShatterAndBeacons(world, REGISTRY);
    expect(p.stats.shatters).toBe(1);
    expect(first.hpSub).toBeLessThanOrEqual(0);
    expect(second.hpSub).toBeLessThanOrEqual(0);
    expect(off.hpSub).toBe(5_000);
  });
});

describe('Refit v2 — Graze Battery', () => {
  it('graze-only: every other Capacitor source pays 0, grazes pay 3×', () => {
    const world = makeWorld({ modules: ['sys_hull_graze_battery'] });
    const p = p1(world);
    primeGraze(p, false);
    for (const source of ['trickle', 'kill', 'medal', 'close_kill'] as const) expect(creditCapacitor(world, p, 5_000, source), source).toBe(0);
    expect(p.capacitorGauge).toBe(0);
    spawnBullet(world, p.x + 6 * PX, p.y);
    stepGrazeRing(world, REGISTRY);
    expect(p.capacitorGauge).toBe(CAPACITOR_GRAZE_BASE * 2 * SYSTEM_MODULE_PARAMS.grazeBatteryMult);
  });

  it('co-op: hands its graze Capacitor to an Alive, shieldless partner within 64 px, else keeps it', () => {
    const coop = (partnerDxPx: number, partnerShields: number) => {
      const world = makeWorld({ mode: 'coop', modules: ['sys_hull_graze_battery'] });
      const [a, b] = world.players;
      a.x = 100 * PX;
      a.y = 200 * PX;
      b.x = a.x + partnerDxPx * PX;
      b.y = a.y;
      for (const pl of world.players) {
        pl.capacitorGauge = 0;
        pl.bombFragmentGauge = 0;
        pl.iFrames = 0;
        pl.capacitorLockoutTicks = 0;
        pl.prevInputMask = 0;
      }
      a.shieldCharges = 0;
      b.shieldCharges = partnerShields;
      spawnBullet(world, a.x - 6 * PX, a.y);
      stepGrazeRing(world, REGISTRY);
      expect(a.stats.grazes).toBe(1);
      expect(b.stats.grazes).toBe(0);
      return [a.capacitorGauge, b.capacitorGauge];
    };
    const units = CAPACITOR_GRAZE_BASE * 2 * SYSTEM_MODULE_PARAMS.grazeBatteryMult;
    expect(SYSTEM_MODULE_PARAMS.grazeBatteryPartnerRangeFx).toBe(64 * PX);
    expect(coop(48, 0)).toEqual([0, units]);
    expect(coop(80, 0)).toEqual([units, 0]); // out of range
    expect(coop(48, 1)).toEqual([units, 0]); // partner still shielded
  });

  it('co-op: falls back to the grazer while the shieldless partner cannot bank credit (i-frames or shatter lockout)', () => {
    const coop = (partner: { iFrames: number; lockout: number }) => {
      const world = makeWorld({ mode: 'coop', modules: ['sys_hull_graze_battery'] });
      const [a, b] = world.players;
      a.x = 100 * PX;
      a.y = 200 * PX;
      b.x = a.x + 48 * PX;
      b.y = a.y;
      for (const pl of world.players) {
        primeGraze(pl, false);
      }
      b.iFrames = partner.iFrames;
      b.capacitorLockoutTicks = partner.lockout;
      spawnBullet(world, a.x - 6 * PX, a.y);
      stepGrazeRing(world, REGISTRY);
      return [a.capacitorGauge, b.capacitorGauge];
    };
    const units = CAPACITOR_GRAZE_BASE * 2 * SYSTEM_MODULE_PARAMS.grazeBatteryMult;
    expect(coop({ iFrames: 0, lockout: 0 })).toEqual([0, units]);
    expect(coop({ iFrames: 30, lockout: 0 })).toEqual([units, 0]);
    expect(coop({ iFrames: 0, lockout: 60 })).toEqual([units, 0]);
  });
});

/* ------------------------------------------------------------------ */
/* Tactical                                                            */
/* ------------------------------------------------------------------ */

it.each(['sec_1_emerald_foothills', 'classic_s1'] as const)('keeps autofire and manual fire locked through the last runway tick in %s', (sectorId) => {
  const world = createWorldFromV07Init(createV07WorldInit({
    seed: 7, sectorId, weapons: ['wpn_spread', 'wpn_spread'], initialAutofire: [true, false],
  }));
  expect(world.timeline.takeoffTicksRemaining).toBeGreaterThan(0);
  while (world.timeline.takeoffTicksRemaining > 0) stepWorld(world, 0, INPUT_BIT.FIRE, CONTENT_REGISTRY);
  expect(world.players.map(p => p.volleyCounter)).toEqual([0, 0]);
  stepWorld(world, 0, INPUT_BIT.FIRE, CONTENT_REGISTRY);
  expect(world.players.map(p => p.volleyCounter)).toEqual([1, 1]);
});

describe('Refit v2 — Point-Defense', () => {
  it('saves the drone cooldown while a mine is held and fires once it is released', () => {
    const world = makeWorld({ modules: ['sys_tac_point_defense'] });
    const p = p1(world);
    const mine = spawnBullet(world, p.x, p.y - 24 * PX, { ordnanceKind: 'mine', heldByEnemyUid: 17 });
    const ctx = getLiveOverhaulContext(world, REGISTRY);
    stepPlayerWeapons(world, [0, 0], REGISTRY, ctx);
    expect(p.droneCooldownTicks).toBe(0);
    mine.heldByEnemyUid = -1;
    stepPlayerWeapons(world, [0, 0], REGISTRY, ctx);
    expect(p.droneCooldownTicks).toBe(SYSTEM_MODULE_PARAMS.pointDefenseCooldownTicks);
  });

  it('intercepts ordnance within 96 px of the partner even when it is far from the drone pilot', () => {
    const world = makeWorld({ mode: 'coop', modules: ['sys_tac_point_defense'] });
    const [a, b] = world.players;
    a.x = 50 * PX;
    b.x = 210 * PX;
    a.y = 220 * PX;
    b.y = 220 * PX;
    a.droneCooldownTicks = 0;
    const missile = spawnMissile(world, b.x, b.y - 16 * PX);
    expect(distSq(a.x, a.y, missile.x, missile.y)).toBeGreaterThan(SYSTEM_MODULE_PARAMS.pointDefenseRangeFx ** 2);
    let ticks = 0;
    while (missile.active && ticks < 20) {
      stepWorld(world, 0, 0, REGISTRY);
      ticks += 1;
    }
    expect(missile.active).toBe(false);
    expect(a.droneCooldownTicks).toBeGreaterThan(0);
  });
});

describe('Refit v2 — Sabot Core', () => {
  it.each(WEAPON_PLANE_ORDER)('%s: adds one pierce to each primary shot without leaking into P2', (weaponId) => {
    const world = makeWorld({ weaponId, mode: 'coop', modules: ['sys_tac_sabot_core'] });
    stepPlayerWeapons(world, [INPUT_BIT.FIRE, INPUT_BIT.FIRE], REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    const base = REGISTRY.weapons[weaponId].tiers[0]!.emitters.flatMap((e) => Array<number>(e.count).fill(e.pierce));
    const shots = world.pools.playerShots.filter((s) => s.active);
    const p1Shots = shots.filter((s) => s.pilot === 0);
    const p2Shots = shots.filter((s) => s.pilot === 1);
    expect(p1Shots.map((s) => s.pierceRemaining)).toEqual(base.map((n) => n + 1));
    expect(p2Shots.map((s) => s.pierceRemaining)).toEqual(base);
    expect(p1Shots.map((s) => s.damageSub)).toEqual(p2Shots.map((s) => s.damageSub));
  });

  // Isolate the Shrike's center pellet so no second pellet can account for a second hit.
  function fireCenterPellet(world: WorldState) {
    stepPlayerWeapons(world, [INPUT_BIT.FIRE, 0], REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    const shots = world.pools.playerShots.filter((s) => s.active);
    for (const shot of shots) if (shot.shotClass !== 1) shot.active = false;
    return shots.find((s) => s.active)!;
  }

  it('a Shrike pellet goes from zero to one pierce and stops after the second stacked foe', () => {
    const hitStack = (modules: readonly SystemModuleId[], expectedPierce: number) => {
      const world = makeWorld({ modules });
      const shot = fireCenterPellet(world);
      expect(shot.pierceRemaining).toBe(expectedPierce);
      const stack = Array.from({ length: 3 }, () => spawnEnemy(world, 0, 0, 'air', 10_000));
      stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
      expect(shot.active).toBe(false);
      return stack.map((e) => e.hpSub < e.maxHpSub);
    };
    expect(hitStack([], 0)).toEqual([true, false, false]);
    expect(hitStack(['sys_tac_sabot_core'], 1)).toEqual([true, true, false]);
  });

  it('a boss part still stops the pellet and takes exactly the same damage', () => {
    const hitParts = (modules: readonly SystemModuleId[]) => {
      const world = makeWorld({ modules });
      spawnBoss(world, 'boss_s2_dreadnought', REGISTRY);
      world.boss.entryRemainingTicks = 0;
      const shot = fireCenterPellet(world);
      const parts = world.pools.enemies.filter((e) => e.active && e.bossPartId !== null && e.uid !== world.boss.coreUid);
      expect(parts.length).toBeGreaterThanOrEqual(2);
      for (const part of parts) {
        part.x = shot.x;
        part.y = shot.y;
        part.shutterOpen = true;
        // Isolate the universal boss-part stop from the bow's separate shot-blocking armor.
        part.blocksShots = false;
      }
      snapshotBossArmorAtTickStart(world);
      const hp = parts.map((e) => e.hpSub);
      stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
      expect(shot.active).toBe(false);
      return parts.map((e, i) => hp[i]! - e.hpSub);
    };
    const plain = hitParts([]);
    expect(plain[0]).toBeGreaterThan(0);
    expect(plain.slice(1).every((damage) => damage === 0)).toBe(true);
    expect(hitParts(['sys_tac_sabot_core'])).toEqual(plain);
  });
});

describe('Refit v2 — Gold Rush', () => {
  function catchMedal(modules: readonly SystemModuleId[], yPx: number, chainBps: number): WorldState {
    const world = makeWorld({ modules });
    const p = p1(world);
    p.y = yPx * PX;
    world.economy.medalChainBps = chainBps;
    spawnPickup(world, 'medal', p.x, p.y, 0);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(world.pools.pickups.some((pk) => pk.active && pk.kind === 'medal')).toBe(false);
    return world;
  }

  it('top-third catches advance the chain 2 steps; the cap rises to ×4.0', () => {
    const top = Math.trunc(PLAYFIELD_H_FX / PX / 3) - 20;
    expect(catchMedal(['sys_tac_gold_rush'], top, 0).economy.medalChainBps).toBe(2 * MEDAL_CHAIN_STEP_BPS);
    expect(catchMedal(['sys_tac_gold_rush'], 220, 0).economy.medalChainBps).toBe(MEDAL_CHAIN_STEP_BPS);
    expect(catchMedal([], top, 0).economy.medalChainBps).toBe(MEDAL_CHAIN_STEP_BPS);
    expect(SYSTEM_MODULE_PARAMS.goldRushChainMaxBps).toBe(40_000);
    expect(catchMedal(['sys_tac_gold_rush'], 220, 39_000).economy.medalChainBps).toBe(40_000);
    expect(catchMedal([], 220, MEDAL_CHAIN_MAX_BPS).economy.medalChainBps).toBe(MEDAL_CHAIN_MAX_BPS);
  });

  it('a missed medal resets the chain to ×1 (plain: one step down)', () => {
    const miss = (modules: readonly SystemModuleId[]): number => {
      const world = makeWorld({ modules });
      world.economy.medalChainBps = 10_000;
      const p = p1(world);
      spawnPickup(world, 'medal', p.x + 60 * PX, PLAYFIELD_H_FX + 64 * PX, 0);
      stepPickupsAndEconomy(world, REGISTRY);
      return world.economy.medalChainBps;
    };
    expect(miss(['sys_tac_gold_rush'])).toBe(0);
    expect(miss([])).toBe(10_000 - MEDAL_CHAIN_STEP_BPS);
  });
});

/* ------------------------------------------------------------------ */
/* Warhead                                                             */
/* ------------------------------------------------------------------ */

describe('Reserve Pump', () => {
  function fullShield(modules: SystemModuleId[], weaponId: WeaponId = 'wpn_spread'): WorldState {
    const world = makeWorld({ modules, weaponId });
    const p = p1(world);
    p.shieldCharges = p.combatStats.maxShieldCharges;
    p.iFrames = 0;
    p.bombs = 0;
    return world;
  }

  it.each([false, true])('samples empty stock once per credit and respects the bay cap (Split Charges %s)', (split) => {
    const modules: SystemModuleId[] = ['sys_warhead_reserve_pump'];
    if (split) modules.push('sys_warhead_split_charges');
    const world = fullShield(modules);
    const p = p1(world);
    expect(creditCapacitor(world, p, 10_000, 'trickle')).toBe(0);
    expect(p.bombFragmentGauge).toBe(0);
    expect(creditCapacitor(world, p, 2 * GAUGE_FULL + 10_000, 'kill')).toBe(GAUGE_FULL + 5_000);
    expect([p.bombs, p.bombFragmentGauge]).toEqual([1, 5_000]);
    expect(creditCapacitor(world, p, 10_000, 'graze')).toBe(1_250);
    expect(p.bombFragmentGauge).toBe(6_250);
    creditCapacitor(world, p, 40 * GAUGE_FULL, 'kill');
    expect([p.bombs, p.bombFragmentGauge]).toEqual([split ? 4 : 2, GAUGE_FULL]);
  });

  it('scales after chassis modifiers, leaves shield refill intact and keeps the default 25% rate', () => {
    const world = fullShield(['sys_warhead_reserve_pump'], 'wpn_beam');
    const p = p1(world);
    expect(creditCapacitor(world, p, 10_000, 'kill')).toBe(6_250);
    p.shieldCharges = 0;
    expect(creditCapacitor(world, p, 10_000, 'kill')).toBe(12_500);
    expect([p.capacitorGauge, p.bombFragmentGauge]).toEqual([12_500, 6_250]);
    const plain = fullShield([]);
    for (const stock of [0, 1]) {
      p1(plain).bombs = stock;
      expect(creditCapacitor(plain, p1(plain), 10_000, 'kill')).toBe(2_500);
    }
  });

  it('keeps Volt Wasp overflow on the score path even if the ineligible module is forced', () => {
    const world = fullShield(['sys_warhead_reserve_pump'], 'wpn_seeker');
    const p = p1(world);
    const before = world.economy.score;
    expect(creditCapacitor(world, p, 600_001, 'kill')).toBe(600_001);
    expect([world.economy.score - before, p.waspCapOverflowAccum, p.bombs, p.bombFragmentGauge]).toEqual([5_000, 1, 0, 0]);
  });
});

describe('Refit v2 — Demolition Charges', () => {
  it('3× bomb damage on hardpoints inside the shared budget; a broken hardpoint refunds half a bomb', () => {
    const blast = (modules: readonly SystemModuleId[]) => {
      const world = makeWorld({ weaponId: 'wpn_flamer', modules });
      spawnBoss(world, 'boss_s1_colossus', REGISTRY);
      const p = p1(world);
      p.bombs = 1;
      p.bombFragmentGauge = 0;
      const hardpoints = world.pools.enemies.filter((e) => e.active && e.bossPartId !== null && e.uid !== world.boss.coreUid);
      const hp0 = hardpoints.map((e) => e.hpSub);
      snapshotBossArmorAtTickStart(world);
      stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], REGISTRY);
      stepBombsAndDeathbombs(world, [0, 0], [0, 0], REGISTRY);
      return { world, p, hardpoints, hp0 };
    };
    const plain = blast([]);
    const demo = blast(['sys_warhead_demolition']);
    const cap = plain.world.boss.bombDamageCapSub;
    const first0 = plain.hp0[0]!;
    // The first hardpoint (canonical slot order) takes min(cap, hp) plain vs min(3·cap, hp) with Demolition.
    expect(first0 - plain.hardpoints[0]!.hpSub).toBe(Math.min(cap, first0));
    expect(first0 - demo.hardpoints[0]!.hpSub).toBe(Math.min(SYSTEM_MODULE_PARAMS.demolitionHardpointMult * cap, first0));
    const plainHardpointDmg = plain.hp0.reduce((n, hp, i) => n + hp - plain.hardpoints[i]!.hpSub, 0);
    const demoHardpointDmg = demo.hp0.reduce((n, hp, i) => n + hp - demo.hardpoints[i]!.hpSub, 0);
    expect(demoHardpointDmg).toBeGreaterThan(plainHardpointDmg);
    expect(demoHardpointDmg).toBeLessThanOrEqual(SYSTEM_MODULE_PARAMS.demolitionHardpointMult * cap);
    const broke = demo.hardpoints.some((e) => e.hpSub <= 0);
    expect(broke).toBe(true);
    expect(demo.p.bombFragmentGauge).toBe(GAUGE_FULL >> 1);
    expect(plain.p.bombFragmentGauge).toBe(0);
  });
});
