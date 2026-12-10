/**
 * Refit v2 W2 Warheads + Salvage Rig (docs/plans/refit-v2.md §5).
 *
 *   Carpet Run     — one `onBomb`, normal bomb i-frames, then 6 × 28 px blasts walking from the plane to the top at the
 *                    trigger-time x, one every 8 ticks; each erases and hits only inside itself; the run spends the
 *                    same boss budget as a normal bomb.
 *   Split Charges  — the stock counts half-charges (×2 ceiling, pickups +2, a full fragment gauge mints 1 half,
 *                    Demolition refunds 1 half); each press spends 1 half for a 90 px blast, half the boss budget and
 *                    45 i-frame ticks; with Carpet Run a press walks 3 blasts. No bomb bay stays no bomb bay.
 *   Salvage Rig    — the holder's kills pay no Capacitor; air and heavy-ground kills drop a 1.5× shield cell that pays
 *                    whoever collects it.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { SystemModuleId } from '@content/systemModules';
import { BGM_BOSS_SECTOR, type ContentRegistry, type EnemyId, type SectorDef, type WeaponId } from '@content/types';
import { BOMB_POST_BLAST_IFRAMES_TICKS, GAUGE_FULL, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import { scaleBps } from '@sim/math/fixed';
import { getEvents, type SimEvent } from '@sim/state/events';
import { effectiveBombStockCap } from '@sim/state/pilotStats';
import { allocEnemy, allocEnemyBullet, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { spawnBoss } from '@sim/systems/boss';
import { addBombFragments } from '@sim/systems/capacitor';
import { getLiveOverhaulContext, stepBombsAndDeathbombs, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { spawnPickup, stepPickupsAndEconomy } from '@sim/systems/economy';
import { installPilotModules } from '@sim/systems/refitOffer';
import { createV07WorldInit } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

const PX = 256;
const PRM = SYSTEM_MODULE_PARAMS;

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

function makeWorld(
  modules: readonly SystemModuleId[],
  opts: { readonly mode?: 'solo' | 'coop'; readonly weaponId?: WeaponId } = {},
): WorldState {
  const mode = opts.mode ?? 'solo';
  const weaponId = opts.weaponId ?? 'wpn_spread';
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
  if (modules.length > 0) installPilotModules(world.players[0], modules, REGISTRY);
  return world;
}

function p1(world: WorldState): PlayerState {
  return world.players[0];
}

function spawnBullet(world: WorldState, x: number, y: number): EnemyBulletSlot {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  b.x = x;
  b.y = y;
  b.radiusFx = PX;
  b.maxAgeTicks = 600;
  return b;
}

function spawnEnemy(world: WorldState, x: number, y: number, layer: 'air' | 'ground', hpSub: number): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.enemyId = 'enemy_scout_fighter' as EnemyId;
  e.x = x;
  e.y = y;
  e.spawnX = x;
  e.spawnY = y;
  e.hpSub = hpSub;
  e.maxHpSub = hpSub;
  e.radiusFx = PX;
  e.bodyRadiusFx = 2 * PX;
  e.layer = layer;
  e.shutterOpen = true;
  e.capacitorValue = 10_000;
  e.score = 100;
  e.attackTimers.length = 0;
  return e;
}

/** Tap BOMB (press on one tick, release on the next): returns the events of both ticks. */
function tapBomb(world: WorldState): SimEvent[] {
  const out: SimEvent[] = [];
  for (const [pressed, held] of [
    [INPUT_BIT.BOMB, INPUT_BIT.BOMB],
    [0, 0],
  ] as const) {
    world.events.count = 0;
    stepBombsAndDeathbombs(world, [pressed, 0], [held, 0], REGISTRY);
    out.push(...getEvents(world.events).map((e) => ({ ...e })));
    world.tick += 1;
  }
  return out;
}

/** Steps only the bomb system `n` ticks, collecting events. */
function idle(world: WorldState, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let t = 0; t < n; t++) {
    world.events.count = 0;
    stepBombsAndDeathbombs(world, [0, 0], [0, 0], REGISTRY);
    out.push(...getEvents(world.events).map((e) => ({ ...e })));
    world.tick += 1;
  }
  return out;
}

/** Boss with every part parked at (`x`, `y`) and a known cap; returns the parts. */
function bossAt(world: WorldState, x: number, y: number): EnemySlot[] {
  spawnBoss(world, 'boss_s1_colossus', REGISTRY);
  world.boss.entryRemainingTicks = 0;
  world.boss.lastBombDamageTick = -10_000;
  const parts = world.pools.enemies.filter((e) => e.active && e.bossPartId !== null);
  for (const e of parts) {
    e.x = x;
    e.y = y;
  }
  return parts;
}

function bossHp(parts: readonly EnemySlot[]): number {
  return parts.reduce((sum, e) => sum + Math.max(0, e.hpSub), 0);
}

/* ------------------------------------------------------------------ */
/* Carpet Run                                                          */
/* ------------------------------------------------------------------ */

describe('Carpet Run', () => {
  it('one onBomb, normal i-frames, then 6 × 28 px blasts from the plane to the top, one every 8 ticks', () => {
    const world = makeWorld(['sys_warhead_carpet_run']);
    const p = p1(world);
    p.bombs = 1;
    const x0 = p.x;
    const y0 = p.y;
    const events = [...tapBomb(world)];
    expect(p.iFrames).toBe(BOMB_POST_BLAST_IFRAMES_TICKS);
    p.x += 50 * PX; // the run keeps the trigger-time x
    events.push(...idle(world, 60));
    const det = events.filter((e) => e.type === 'bomb_detonated');
    expect(det.map((e) => e.kind)).toEqual(['carpet']);
    const blasts = events.filter((e) => e.type === 'aoe_pulse' && e.kind === 'carpet_blast');
    expect(blasts).toHaveLength(PRM.carpetBlasts);
    expect(blasts.map((e) => e.tick - blasts[0]!.tick)).toEqual([0, 8, 16, 24, 32, 40]);
    expect(blasts[0]!.tick).toBe(det[0]!.tick);
    expect(new Set(blasts.map((e) => e.xFx))).toEqual(new Set([x0]));
    expect(blasts[0]!.yFx).toBe(y0);
    // The last blast sits at the top edge (to within the step's integer rounding).
    expect(Math.abs(blasts[5]!.yFx! - PRM.carpetRadiusFx)).toBeLessThanOrEqual(8);
    expect(blasts[5]!.yFx).toBeGreaterThan(0);
    for (let i = 1; i < blasts.length; i++) expect(blasts[i]!.yFx!).toBeLessThan(blasts[i - 1]!.yFx!);
    expect(blasts.every((e) => e.value === 28)).toBe(true);
    expect(p.carpetBlastsLeft).toBe(0);
  });

  it('each blast erases bullets and hits enemies only inside itself (never a full-screen wipe)', () => {
    const world = makeWorld(['sys_warhead_carpet_run']);
    const p = p1(world);
    p.bombs = 1;
    const onPath = spawnBullet(world, p.x, p.y - 100 * PX);
    const aside = spawnBullet(world, p.x + 60 * PX, p.y - 100 * PX);
    // Second blast lands one step (~60 px here) above the plane.
    const foe = spawnEnemy(world, p.x + 10 * PX, p.y - 60 * PX, 'air', 50_000);
    const farFoe = spawnEnemy(world, p.x + 80 * PX, p.y - 60 * PX, 'air', 50_000);
    tapBomb(world);
    expect(onPath.active).toBe(true); // not reached yet
    idle(world, 60);
    expect([onPath.active, aside.active]).toEqual([false, true]);
    expect([foe.hpSub < 50_000, farFoe.hpSub]).toEqual([true, 50_000]);
  });

  it('spends the same total boss budget as a normal bomb', () => {
    const run = (modules: readonly SystemModuleId[]): { dealt: number; cap: number } => {
      const world = makeWorld(modules);
      const p = p1(world);
      p.bombs = 1;
      const parts = bossAt(world, p.x, p.y - 10 * PX);
      const hp0 = bossHp(parts);
      tapBomb(world);
      idle(world, 60);
      return { dealt: hp0 - bossHp(parts), cap: world.boss.bombDamageCapSub };
    };
    const standard = run([]);
    const carpet = run(['sys_warhead_carpet_run']);
    expect(standard.dealt).toBeGreaterThan(0);
    expect(carpet.dealt).toBe(standard.dealt);

    // Parts strung along the column: the run's total still never exceeds one bomb's budget.
    const world = makeWorld(['sys_warhead_carpet_run']);
    const p = p1(world);
    p.bombs = 1;
    const parts = bossAt(world, p.x, p.y);
    parts.forEach((e, i) => {
      e.y = p.y - (40 + 60 * i) * PX;
    });
    const hp0 = bossHp(parts);
    tapBomb(world);
    idle(world, 60);
    expect(hp0 - bossHp(parts)).toBeLessThanOrEqual(standard.dealt);
  });
});

/* ------------------------------------------------------------------ */
/* Split Charges                                                       */
/* ------------------------------------------------------------------ */

describe('Split Charges', () => {
  it('stock math: install doubles the stock and ceiling, pickups add 2, a full fragment gauge mints 1 half', () => {
    const plain = makeWorld([]);
    const base = p1(plain);
    const world = makeWorld(['sys_warhead_split_charges']);
    const p = p1(world);
    expect(effectiveBombStockCap(p)).toBe(2 * p.combatStats.maxBombs);
    expect(p.combatStats.maxBombs).toBe(base.combatStats.maxBombs);
    expect(p.bombs).toBe(2 * base.bombs);
    p.bombs = 0;
    spawnPickup(world, 'bomb', p.x, p.y, 0);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(p.bombs).toBe(2);
    addBombFragments(world, p, GAUGE_FULL);
    expect(p.bombs).toBe(3);
    p.bombs = effectiveBombStockCap(p) - 1;
    spawnPickup(world, 'bomb', p.x, p.y, 0);
    stepPickupsAndEconomy(world, REGISTRY);
    expect(p.bombs).toBe(effectiveBombStockCap(p)); // clamped at the ceiling
  });

  it('a press spends one half: 90 px blast, half the boss budget, 45 i-frame ticks', () => {
    const world = makeWorld(['sys_warhead_split_charges']);
    const p = p1(world);
    p.bombs = 2;
    const near = spawnBullet(world, p.x + 80 * PX, p.y);
    const far = spawnBullet(world, p.x + 100 * PX, p.y);
    const foeIn = spawnEnemy(world, p.x, p.y - 60 * PX, 'air', 100_000);
    const foeOut = spawnEnemy(world, p.x, p.y - 140 * PX, 'air', 100_000);
    const events = tapBomb(world);
    expect(p.bombs).toBe(1);
    expect(events.filter((e) => e.type === 'bomb_detonated').map((e) => e.kind)).toEqual(['split']);
    expect(p.iFrames).toBe(PRM.splitIframeTicks);
    expect([near.active, far.active]).toEqual([false, true]);
    expect([foeIn.hpSub < 100_000, foeOut.hpSub]).toEqual([true, 100_000]);

    const half = (modules: readonly SystemModuleId[]): number => {
      const w = makeWorld(modules);
      const q = p1(w);
      q.bombs = 2;
      const parts = bossAt(w, q.x, q.y - 10 * PX);
      const hp0 = bossHp(parts);
      w.boss.bombDamageCapSub = 10_000;
      tapBomb(w);
      return hp0 - bossHp(parts);
    };
    expect(half([])).toBe(10_000);
    expect(half(['sys_warhead_split_charges'])).toBe(5_000);
  });

  it('Demolition refunds one half-charge per broken hardpoint; with Carpet Run a press walks 3 blasts', () => {
    const world = makeWorld(['sys_warhead_split_charges', 'sys_warhead_demolition']);
    const p = p1(world);
    p.bombs = 1;
    const parts = bossAt(world, p.x, p.y - 10 * PX);
    const hardpoint = parts.find((e) => !world.boss.coreUids.includes(e.uid) && e.shutterOpen)!;
    hardpoint.hpSub = 100;
    tapBomb(world);
    expect(hardpoint.hpSub).toBeLessThanOrEqual(0);
    expect(p.bombs).toBe(1); // spent one half, refunded one half
    expect(p.bombFragmentGauge).toBe(0);

    const carpet = makeWorld(['sys_warhead_split_charges', 'sys_warhead_carpet_run']);
    const c = p1(carpet);
    c.bombs = 1;
    const events = [...tapBomb(carpet), ...idle(carpet, 60)];
    expect(events.filter((e) => e.type === 'aoe_pulse' && e.kind === 'carpet_blast')).toHaveLength(3);
    expect(c.iFrames).toBeLessThanOrEqual(PRM.splitIframeTicks);
  });

  it('a plane with no bomb bay stays without one', () => {
    const world = makeWorld([], { weaponId: 'wpn_seeker' });
    const p = p1(world);
    expect(p.combatStats.maxBombs).toBe(0);
    installPilotModules(p, ['sys_warhead_split_charges'], REGISTRY);
    expect([effectiveBombStockCap(p), p.bombs]).toEqual([0, 0]);
  });
});

/* ------------------------------------------------------------------ */
/* Salvage Rig                                                         */
/* ------------------------------------------------------------------ */

describe('Salvage Rig', () => {
  function killWith(modules: readonly SystemModuleId[], layer: 'air' | 'ground', maxHpSub: number) {
    const world = makeWorld(['sys_tac_salvage_rig'], { mode: 'coop' });
    if (modules.length === 0) installPilotModules(world.players[0], [], REGISTRY);
    const [a, b] = world.players;
    a.capacitorGauge = 0;
    b.capacitorGauge = 0;
    for (const q of [a, b]) {
      q.capacitorLockoutTicks = 0;
      q.shieldCharges = 0; // below max: kill Capacitor lands in the gauge, not in bomb fragments
      q.iFrames = 0;
    }
    const e = spawnEnemy(world, a.x, a.y - 120 * PX, layer, maxHpSub);
    e.hpSub = 0;
    e.lastHitSource = 'shot';
    e.lastHitPilot = 0;
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    const cells = world.pools.pickups.filter((pk) => pk.active && pk.kind === 'shield_cell');
    return { world, a, b, e, cells };
  }

  it("the holder's air and heavy-ground kills pay no Capacitor and drop a 1.5× shield cell", () => {
    const air = killWith(['sys_tac_salvage_rig'], 'air', 4_500);
    expect([air.a.capacitorGauge, air.b.capacitorGauge]).toEqual([0, 0]);
    expect(air.cells).toHaveLength(1);
    expect(air.cells[0]!.value).toBe(scaleBps(10_000, PRM.salvageCellBps));
    const heavy = killWith(['sys_tac_salvage_rig'], 'ground', PRM.salvageHeavyGroundMinHpSub);
    expect(heavy.cells).toHaveLength(1);
    const light = killWith(['sys_tac_salvage_rig'], 'ground', PRM.salvageHeavyGroundMinHpSub - 1);
    expect(light.cells).toHaveLength(0);
    expect(light.a.capacitorGauge).toBe(0);
  });

  it('whoever collects the cell banks its Capacitor; the partner still earns their own kills normally', () => {
    const { world, a, b, cells } = killWith(['sys_tac_salvage_rig'], 'air', 4_500);
    const cell = cells[0]!;
    b.x = cell.x;
    b.y = cell.y;
    a.x = cell.x + 100 * PX;
    stepPickupsAndEconomy(world, REGISTRY);
    expect(cell.active).toBe(false);
    expect(b.capacitorGauge).toBeGreaterThan(0);
    expect(a.capacitorGauge).toBe(0);

    // A kill by the partner (no Rig) credits the partner but never the Rig holder, and drops no cell.
    const e = spawnEnemy(world, b.x, b.y - 120 * PX, 'air', 4_500);
    e.hpSub = 0;
    e.lastHitSource = 'shot';
    e.lastHitPilot = 1;
    const b0 = b.capacitorGauge;
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    expect(b.capacitorGauge).toBeGreaterThan(b0);
    expect(a.capacitorGauge).toBe(0);
    expect(world.pools.pickups.some((pk) => pk.active && pk.kind === 'shield_cell')).toBe(false);
  });
});
