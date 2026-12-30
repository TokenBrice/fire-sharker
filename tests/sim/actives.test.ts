/**
 * Refit v2 W2 Active Modules (docs/archive/plans/refit-v2.md §5): Phantom Echo, Stasis Field and Hijack Tether.
 *
 *   Echo    — the tap plants the hologram, the weapon fires from it, non-boss aimed fire chases it, it cannot be hit,
 *             and the 480t cooldown runs from the tap.
 *   Stasis  — gauge drain / refill / start threshold, the 40% slow field (sheltering a partner inside the bubble),
 *             2× grazes inside your own bubble (×3 Knife-Edge = 6×), never i-frames.
 *   Hijack  — eligibility (synthetic + whole catalog), capture as a normal kill, escort fire never touches the boss,
 *             the ram's boss hit goes through the bomb cap and cooldown, and an empty tap costs nothing.
 *   Determinism — two runs of the real Sector 1 with each Active give the same hash, and a mid-run serialize round
 *             trip changes nothing.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { SystemModuleId } from '@content/systemModules';
import { BGM_BOSS_SECTOR, type ContentRegistry, type EnemyAttackDef, type EnemyId, type SectorDef } from '@content/types';
import { BOMB_FRAG_GRAZE_DIRECT, CAPACITOR_GRAZE_BASE, DEATHBOMB_WINDOW_TICKS, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import { fxFromInt } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import { allocEnemy, allocEnemyBullet, enemyOnAirLayer, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import {
  INPUT_BIT,
  computeStateHash,
  createWorldState,
  deserializeWorldState,
  serializeWorldState,
  type PlayerState,
  type WorldState,
} from '@sim/state/world';
import { findHijackTarget, isHijackTarget } from '@sim/systems/actives';
import { spawnBoss } from '@sim/systems/boss';
import {
  getLiveOverhaulContext,
  stepCollisionsShatterAndBeacons,
  stepGrazeRing,
  stepHijackWingmen,
  stepPlayerDamageAndKills,
} from '@sim/systems/combat';
import { spawnEnemyAttack, stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { stepInputAndTimers } from '@sim/systems/input';
import { installPilotModules } from '@sim/systems/refitOffer';
import { spawnEnemyFromEvent } from '@sim/systems/timeline';
import { stepWorld } from '@sim/step';
import { createV07WorldInit } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

const PX = 256;
const PRM = SYSTEM_MODULE_PARAMS;

/** Sector 1 with every scripted spawn removed (boss included) for fully controlled setups. */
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
  opts: { readonly mode?: 'solo' | 'coop'; readonly partnerModules?: readonly SystemModuleId[]; readonly registry?: ContentRegistry } = {},
): WorldState {
  const mode = opts.mode ?? 'solo';
  const registry = opts.registry ?? REGISTRY;
  const world = createWorldState(
    createV07WorldInit({
      seed: 7,
      sectorId: 'sec_1_emerald_foothills',
      registry,
      weapons: ['wpn_spread', mode === 'coop' ? 'wpn_spread' : null],
      mode,
    }),
  );
  world.timeline.takeoffTicksRemaining = 0;
  if (modules.length > 0) installPilotModules(world.players[0], modules, registry);
  if (opts.partnerModules !== undefined && opts.partnerModules.length > 0) {
    installPilotModules(world.players[1], opts.partnerModules, registry);
  }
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

/** Stationary, non-firing enemy relative to P1. */
function spawnEnemy(world: WorldState, dx: number, dy: number, layer: 'air' | 'ground', hpSub: number): EnemySlot {
  const p = p1(world);
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.enemyId = 'enemy_scout_fighter' as EnemyId;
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
  e.capacitorValue = 10_000;
  e.score = 100;
  e.attackTimers.length = 0;
  return e;
}

/** One Step-1 tick: `mask` is P1's held input (rising edges against last tick's mask). */
function input(world: WorldState, mask: number, mask2 = 0): void {
  stepInputAndTimers(world, mask, mask2);
}

/* ------------------------------------------------------------------ */
/* Phantom Echo                                                        */
/* ------------------------------------------------------------------ */

describe('Phantom Echo', () => {
  it('a tap plants a 180t echo at the plane, the cooldown runs 480t from the tap and a tap on cooldown does nothing', () => {
    const world = makeWorld(['sys_active_echo']);
    const p = p1(world);
    const x0 = p.x;
    const y0 = p.y;
    input(world, INPUT_BIT.ACTIVE);
    expect([p.echoX, p.echoY, p.echoTicks, p.echoCooldownTicks]).toEqual([x0, y0, PRM.echoTicks, PRM.echoCooldownTicks]);
    expect([p.dashTicksRemaining, p.iFrames]).toEqual([0, 0]); // no dash, no i-frames (D-049)
    p.x += 40 * PX;
    for (let t = 0; t < 10; t++) input(world, 0);
    input(world, INPUT_BIT.ACTIVE); // still cooling down: the echo stays where it was
    expect(p.echoX).toBe(x0);
    expect(p.echoCooldownTicks).toBe(PRM.echoCooldownTicks - 11);
    for (let t = 0; t < PRM.echoTicks; t++) input(world, 0);
    expect(p.echoTicks).toBe(0);
    while (p.echoCooldownTicks > 0) input(world, 0);
    input(world, INPUT_BIT.ACTIVE);
    expect([p.echoX, p.echoTicks]).toEqual([p.x, PRM.echoTicks]);
  });

  it('the weapon fires from the echo while it lives and from the plane after it fades', () => {
    const world = makeWorld(['sys_active_echo'], { registry: REGISTRY });
    const p = p1(world);
    stepWorld(world, INPUT_BIT.ACTIVE, 0, REGISTRY);
    const echoX = p.echoX;
    const echoY = p.echoY;
    // Fly away and fire.
    let fired: { x: number; y: number; kind: string | undefined } | null = null;
    for (let t = 0; t < 30 && fired === null; t++) {
      stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.LEFT, 0, REGISTRY);
      const ev = getEvents(world.events).find((e) => e.type === 'player_shot_fired');
      if (ev !== undefined && p.x !== echoX) fired = { x: ev.xFx ?? 0, y: ev.yFx ?? 0, kind: ev.kind };
    }
    expect(fired).not.toBeNull();
    expect(fired).toEqual({ x: echoX, y: echoY, kind: 'echo' });
    expect(p.x).toBeLessThan(echoX); // the plane itself kept its own position
    p.echoTicks = 1;
    let plain: { x: number; kind: string | undefined } | null = null;
    for (let t = 0; t < 30 && plain === null; t++) {
      stepWorld(world, INPUT_BIT.FIRE, 0, REGISTRY);
      const ev = getEvents(world.events).find((e) => e.type === 'player_shot_fired');
      if (ev !== undefined && p.echoTicks === 0) plain = { x: ev.xFx ?? 0, kind: ev.kind };
    }
    expect(plain).toEqual({ x: p.x, kind: '' });
  });

  it('non-boss aimed volleys chase the nearer echo; boss volleys keep aiming at the pilot', () => {
    const AIMED: EnemyAttackDef = {
      pattern: 'aimed',
      cooldownTicks: 60,
      firstShotDelayTicks: 0,
      rangeFx: fxFromInt(400),
      bulletShape: 'needle',
      bulletDamageSub: 100,
      bulletSpeedFx: 512,
      bulletCount: 1,
      spreadAng: 0,
      bulletRadiusFx: 384,
      grazeEligible: true,
    };
    const aimVx = (world: WorldState, isBoss: boolean): number => {
      for (const b of world.pools.enemyBullets) b.active = false;
      spawnEnemyAttack(world, 1, fxFromInt(100), fxFromInt(100), AIMED, isBoss, REGISTRY, false);
      return world.pools.enemyBullets.find((b) => b.active)!.vx;
    };
    const world = makeWorld(['sys_active_echo']);
    const p = p1(world);
    p.x = fxFromInt(100);
    p.y = fxFromInt(250);
    input(world, INPUT_BIT.ACTIVE); // echo straight below the muzzle
    p.x = fxFromInt(200);
    p.y = fxFromInt(300);
    expect(aimVx(world, false)).toBe(0);
    expect(aimVx(world, true)).toBeGreaterThan(0);
  });

  it('cannot be hit: a bullet sitting on the echo touches nothing', () => {
    const world = makeWorld(['sys_active_echo']);
    const p = p1(world);
    input(world, INPUT_BIT.ACTIVE);
    p.x += 60 * PX;
    p.iFrames = 0;
    const shields = p.shieldCharges;
    const b = spawnBullet(world, p.echoX, p.echoY);
    stepCollisionsShatterAndBeacons(world, REGISTRY);
    expect([p.shieldCharges, p.status, b.active]).toEqual([shields, 'Alive', true]);
  });
});

/* ------------------------------------------------------------------ */
/* Stasis Field                                                        */
/* ------------------------------------------------------------------ */

describe('Stasis Field', () => {
  it('tap-once 180t (3.0 s) fixed duration + 300t (5.0 s) recharge: stays active after release, holding never cancels or blocks recharge, drops cleanly on death', () => {
    const world = makeWorld(['sys_active_stasis']);
    const p = p1(world);
    expect(p.stasisGauge).toBe(PRM.stasisGaugeMax);
    expect(PRM.stasisGaugeMax).toBe(900);
    expect(PRM.stasisGaugeStart).toBe(900);
    expect(PRM.stasisDrainPerTick).toBe(5);
    expect(PRM.stasisRefillPerTick).toBe(3);

    // Single tap on tick 1, then release ACTIVE: runs for EXACTLY 180 active ticks (900->895 .. 5->0)!
    input(world, INPUT_BIT.ACTIVE);
    expect([p.stasisActive, p.stasisGauge, p.iFrames]).toEqual([true, 895, 0]);
    let live = 1;
    for (let t = 2; t <= 180; t++) {
      // Mid-run extra tap/hold must NOT cancel or restart the active bubble.
      const mask = t === 50 || t === 51 ? INPUT_BIT.ACTIVE : 0;
      input(world, mask);
      if (p.stasisActive) live += 1;
    }
    expect(live).toBe(180);
    expect([p.stasisActive, p.stasisGauge]).toEqual([true, 0]);

    // Tick 181: drops cleanly and begins refilling +3/tick even if ACTIVE is held!
    input(world, INPUT_BIT.ACTIVE);
    expect([p.stasisActive, p.stasisGauge]).toEqual([false, PRM.stasisRefillPerTick]);

    // Hold ACTIVE during recharge ticks 2..298 -> does NOT block recharge!
    for (let t = 2; t <= 298; t++) input(world, INPUT_BIT.ACTIVE);
    expect([p.stasisActive, p.stasisGauge]).toEqual([false, 298 * PRM.stasisRefillPerTick]);
    // Release on tick 299 -> 897 (< 900); tapping on tick 300 while still 897 at tick start fails and finishes recharge to 900.
    input(world, 0);
    expect(p.stasisGauge).toBe(897);
    input(world, INPUT_BIT.ACTIVE);
    expect([p.stasisActive, p.stasisGauge]).toEqual([false, PRM.stasisGaugeMax]);
    // Release then tap at full 900 -> activates cleanly!
    input(world, 0);
    input(world, INPUT_BIT.ACTIVE);
    expect([p.stasisActive, p.stasisGauge]).toEqual([true, PRM.stasisGaugeMax - PRM.stasisDrainPerTick]);

    // Pilot no longer Alive while active -> drops cleanly to inactive & 0 gauge and does not refill while dead.
    p.status = 'DownedBeacon';
    input(world, 0);
    expect([p.stasisActive, p.stasisGauge]).toEqual([false, 0]);
    input(world, 0);
    expect([p.stasisActive, p.stasisGauge]).toEqual([false, 0]);
  });

  it('solo collision death with instant respawn clears active Stasis, zeroes remaining charge, and drops the slow field (R-Astra Major #6)', () => {
    const world = makeWorld(['sys_active_stasis']);
    const p = p1(world);
    p.lives = 3;
    p.bombs = 0;
    p.shieldCharges = 0;
    p.iFrames = 0;
    // Activate Stasis via tap.
    stepWorld(world, INPUT_BIT.ACTIVE, 0, REGISTRY);
    expect(p.stasisActive).toBe(true);
    expect(p.stasisGauge).toBe(PRM.stasisGaugeMax - PRM.stasisDrainPerTick);

    // Lethal collision in solo mode (spare lives, 0 bombs -> instant respawn with status === 'Alive').
    spawnBullet(world, p.x, p.y);
    stepWorld(world, 0, 0, REGISTRY);
    expect(p.status).toBe('Alive');
    expect(p.lives).toBe(2);
    expect(p.stasisActive).toBe(false);
    expect(p.stasisGauge).toBe(0);

    // Next tick: Stasis begins refilling from 0 (+3/tick) and does NOT slow bullets inside the old bubble.
    const probe = spawnBullet(world, p.x + 20 * PX, p.y - 20 * PX, { vx: 512, vy: 0 });
    const x0 = probe.x;
    stepWorld(world, 0, 0, REGISTRY);
    expect(p.stasisActive).toBe(false);
    expect(p.stasisGauge).toBe(PRM.stasisRefillPerTick);
    expect(probe.x - x0).toBe(512);
    expect(world.slowFields.filter((f) => f.active && f.ownerPilot === 0)).toHaveLength(0);
  });

  it('slows enemy bullets inside the 56 px bubble to 40% even after releasing ACTIVE, and shelters a partner standing inside it', () => {
    const world = makeWorld(['sys_active_stasis'], { mode: 'coop' });
    const [a, b] = world.players;
    b.x = a.x + 30 * PX;
    b.y = a.y;
    // Tap once, then release on the next tick: bubble remains active for the full 180t!
    input(world, INPUT_BIT.ACTIVE);
    input(world, 0);
    expect(a.stasisActive).toBe(true);
    const vx = 512;
    const inside = spawnBullet(world, a.x + 20 * PX, a.y - 20 * PX, { vx, vy: 0 });
    const byPartner = spawnBullet(world, b.x, b.y - 10 * PX, { vx, vy: 0 }); // 31.6 px from P1: inside the bubble
    const outside = spawnBullet(world, a.x, a.y - 80 * PX, { vx, vy: 0 });
    const x0 = [inside.x, byPartner.x, outside.x];
    stepMotionAndEnemyAI(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    const slowed = Math.trunc((vx * PRM.stasisScaleBps) / 10_000);
    expect([inside.x - x0[0]!, byPartner.x - x0[1]!, outside.x - x0[2]!]).toEqual([slowed, slowed, vx]);
    expect(PRM.stasisScaleBps).toBeLessThanOrEqual(6_000); // D-070: at least a 40% slow
    // Advance until fixed 180t window expires (178 remaining active ticks + 1 expiry tick): full speed, nothing erased.
    for (let t = 0; t < 179; t++) input(world, 0);
    expect(a.stasisActive).toBe(false);
    const x1 = inside.x;
    stepMotionAndEnemyAI(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    expect([inside.x - x1, inside.active, byPartner.active, outside.active]).toEqual([vx, true, true, true]);
  });

  it("grazes inside a live bubble pay 2× (6× with focused Knife-Edge), the sheltered partner's included", () => {
    const graze = (modules: readonly SystemModuleId[], stasis: boolean, focused: boolean) => {
      const world = makeWorld(modules);
      const p = p1(world);
      p.stasisActive = stasis;
      p.shieldCharges = 0;
      p.capacitorGauge = 0;
      p.bombFragmentGauge = 0;
      p.capacitorLockoutTicks = 0;
      p.prevInputMask = focused ? INPUT_BIT.FOCUS : 0;
      spawnBullet(world, p.x + 6 * PX, p.y);
      const score0 = world.economy.score;
      stepGrazeRing(world, REGISTRY);
      return { cap: p.capacitorGauge, frag: p.bombFragmentGauge, score: world.economy.score - score0 };
    };
    const plain = graze(['sys_active_stasis'], false, false);
    expect(plain.cap).toBe(CAPACITOR_GRAZE_BASE * 2);
    expect(plain.frag).toBe(BOMB_FRAG_GRAZE_DIRECT);
    const bubble = graze(['sys_active_stasis'], true, false);
    expect(bubble).toEqual({ cap: 2 * plain.cap, frag: 2 * plain.frag, score: 2 * plain.score });
    const knife = graze(['sys_active_stasis', 'sys_focus_knife_edge'], true, true);
    expect([knife.cap, knife.frag]).toEqual([6 * plain.cap, 6 * plain.frag]);
    // Score passes through the sortie multiplier's integer rounding.
    expect(Math.abs(knife.score - 6 * plain.score)).toBeLessThanOrEqual(1);

    // Co-op: P2 (no Stasis) grazes a bullet inside P1's live bubble at 2×; just outside it, at the plain rate.
    const world = makeWorld(['sys_active_stasis'], { mode: 'coop' });
    const [a, b] = world.players;
    a.stasisActive = true;
    a.x = fxFromInt(60);
    b.x = a.x + 20 * PX;
    b.y = a.y;
    for (const q of [a, b]) {
      q.shieldCharges = 0;
      q.capacitorGauge = 0;
      q.capacitorLockoutTicks = 0;
      q.prevInputMask = 0;
    }
    spawnBullet(world, b.x + 6 * PX, b.y);
    stepGrazeRing(world, REGISTRY);
    expect(b.capacitorGauge).toBe(2 * plain.cap);
    b.capacitorGauge = 0;
    spawnBullet(world, a.x + PRM.stasisRadiusFx + 2 * PX, b.y);
    b.x = a.x + PRM.stasisRadiusFx + 2 * PX - 6 * PX;
    stepGrazeRing(world, REGISTRY);
    expect(b.capacitorGauge).toBe(plain.cap);
  });
});

/* ------------------------------------------------------------------ */
/* Hijack Tether                                                       */
/* ------------------------------------------------------------------ */

describe('Hijack Tether', () => {
  it('eligibility: light non-boss air only — no boss parts, mini-bosses, welded mounts, drop carriers or heavies', () => {
    const world = makeWorld(['sys_active_hijack']);
    const ok = spawnEnemy(world, 0, -40 * PX, 'air', 20_000);
    expect(isHijackTarget(ok)).toBe(true);
    const cases: readonly [string, Partial<EnemySlot>][] = [
      ['ground', { layer: 'ground' }],
      ['heavy', { maxHpSub: 20_001, hpSub: 20_001 }],
      ['mini-boss', { isMiniBoss: true }],
      ['boss part', { bossPartId: 'core' as never }],
      ['welded mount', { parentEnemyUid: 3 }],
      ['drop carrier', { guaranteedDrop: 'power' }],
      ['medal carrier', { medalCount: 2 }],
      ['lead-in', { leadInTicks: 5 }],
      ['off-screen', { y: -10 * PX }],
    ];
    for (const [label, patch] of cases) {
      const e = spawnEnemy(world, 0, -40 * PX, 'air', 10_000);
      Object.assign(e, patch);
      expect(isHijackTarget(e), label).toBe(false);
    }
  });

  it('catalog: blimps, Zeppelins and every drop carrier are never valid; every valid craft is light air', () => {
    const world = makeWorld([]);
    const eligible: string[] = [];
    for (const id of Object.keys(CONTENT_REGISTRY.enemies) as EnemyId[]) {
      for (const e of world.pools.enemies) e.active = false;
      spawnEnemyFromEvent(
        world,
        { atTick: 0, enemyId: id, count: 1, spacingTicks: 0, xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' } as never,
        0,
        CONTENT_REGISTRY,
      );
      const e = world.pools.enemies.find((x) => x.active && x.enemyId === id);
      if (e === undefined) continue;
      e.y = fxFromInt(120);
      if (!isHijackTarget(e)) continue;
      eligible.push(id);
      const def = CONTENT_REGISTRY.enemies[id]!;
      expect(def.layer, id).toBe('air');
      expect(def.maxHpSub, id).toBeLessThanOrEqual(PRM.hijackMaxHpSub);
      expect(def.guaranteedDrop ?? null, id).toBeNull();
    }
    expect(eligible.length).toBeGreaterThan(0);
    for (const id of eligible) expect(id).not.toMatch(/blimp|zeppelin/);
    expect(eligible).not.toContain('enemy_red_blimp');
    expect(eligible).not.toContain('enemy_retrofit_zeppelin');
  });

  it('captures the nearest craft within 80 px as a normal kill, starts the 420t cooldown and flies it as a wingman', () => {
    const world = makeWorld(['sys_active_hijack']);
    const p = p1(world);
    const far = spawnEnemy(world, 0, -90 * PX, 'air', 10_000);
    const near = spawnEnemy(world, 30 * PX, -40 * PX, 'air', 10_000);
    expect(findHijackTarget(world, p)).toBe(near);
    const score0 = world.economy.score;
    const kills0 = p.stats.kills;
    input(world, INPUT_BIT.ACTIVE);
    expect([p.wingmanActive, p.wingmanPhase, p.wingmanTicks, p.hijackCooldownTicks]).toEqual([
      true,
      0,
      PRM.hijackEscortTicks,
      PRM.hijackCooldownTicks,
    ]);
    expect([p.wingmanX, p.wingmanY, p.wingmanEnemyId]).toEqual([near.x, near.y, near.enemyId]);
    expect(near.hpSub).toBe(0);
    expect(p.stats.kills).toBe(kills0 + 1);
    expect(p.iFrames).toBe(0); // D-049
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    expect(near.active).toBe(false); // settled by the ordinary kill path
    expect(world.economy.score).toBeGreaterThan(score0);
    expect(far.active).toBe(true);
  });

  it('a tap with no target in range costs nothing', () => {
    const world = makeWorld(['sys_active_hijack']);
    const p = p1(world);
    spawnEnemy(world, 0, -90 * PX, 'air', 10_000); // out of range
    spawnEnemy(world, 0, -30 * PX, 'air', 30_000); // too heavy
    input(world, INPUT_BIT.ACTIVE);
    expect([p.wingmanActive, p.hijackCooldownTicks]).toEqual([false, 0]);
  });

  it('escort: 24 px off the wing (away from the partner), volleys of 2 non-boss rounds every 20t, 0 boss damage', () => {
    const world = makeWorld(['sys_active_hijack'], { mode: 'coop' });
    const [a, b] = world.players;
    b.x = a.x + 40 * PX;
    b.y = a.y;
    spawnEnemy(world, 0, -40 * PX, 'air', 10_000);
    input(world, INPUT_BIT.ACTIVE);
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    const target = spawnEnemy(world, -60 * PX, -100 * PX, 'air', 100_000);
    let volleys = 0;
    let rounds = 0;
    for (let t = 0; t < 60; t++) {
      world.tick += 1;
      stepHijackWingmen(world, REGISTRY);
      volleys += getEvents(world.events).filter((e) => e.type === 'wingman_fired' && e.kind === 'hijack').length;
      world.events.count = 0;
    }
    expect(a.wingmanX).toBe(a.x - PRM.hijackWingOffsetFx); // partner on the right → left wing
    expect(a.wingmanY).toBe(a.y);
    expect(volleys).toBe(3); // ticks 10, 30, 50
    for (const s of world.pools.playerShots) {
      if (!s.active || !s.moduleShot) continue;
      rounds += 1;
      expect([s.isShrapnel, s.damageSub, s.pilot]).toEqual([true, PRM.hijackShotDamageSub, 0]);
    }
    expect(rounds).toBe(6);
    expect(target.active).toBe(true);

    // With only a boss on screen the escort holds fire, and a module round on a boss part deals nothing.
    const bossWorld = makeWorld(['sys_active_hijack']);
    spawnBoss(bossWorld, 'boss_s1_colossus', REGISTRY);
    bossWorld.boss.entryRemainingTicks = 0;
    const q = p1(bossWorld);
    q.wingmanActive = true;
    q.wingmanEnemyId = 'enemy_scout_fighter';
    q.wingmanX = q.x + PRM.hijackWingOffsetFx;
    q.wingmanY = q.y;
    q.wingmanTicks = 100;
    q.wingmanFireTimer = 1;
    const parts = bossWorld.pools.enemies.filter((e) => e.active && e.bossPartId !== null);
    const hp = parts.map((e) => e.hpSub);
    for (let t = 0; t < 40; t++) {
      bossWorld.tick += 1;
      stepHijackWingmen(bossWorld, REGISTRY);
    }
    expect(bossWorld.pools.playerShots.some((s) => s.active && s.moduleShot)).toBe(false);
    expect(parts.map((e) => e.hpSub)).toEqual(hp);
  });

  it('ram: after the escort it climbs and deals 8_000 SubHp to the first non-boss air craft it touches', () => {
    const world = makeWorld(['sys_active_hijack']);
    const p = p1(world);
    spawnEnemy(world, 0, -40 * PX, 'air', 10_000);
    input(world, INPUT_BIT.ACTIVE);
    stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    p.wingmanTicks = 0;
    p.wingmanX = p.x + PRM.hijackWingOffsetFx;
    p.wingmanY = p.y;
    const victim = spawnEnemy(world, PRM.hijackWingOffsetFx, -80 * PX, 'air', 30_000);
    const behind = spawnEnemy(world, PRM.hijackWingOffsetFx, -120 * PX, 'air', 30_000);
    for (let t = 0; t < 20 && p.wingmanActive; t++) {
      world.tick += 1;
      stepHijackWingmen(world, REGISTRY);
    }
    expect(p.wingmanActive).toBe(false);
    expect([victim.hpSub, behind.hpSub]).toEqual([30_000 - PRM.hijackRamDamageSub, 30_000]);
  });

  it('ram on a boss part goes through the bomb cap and the 240t bomb cooldown (D-073)', () => {
    const ramBoss = (cooldown: boolean): { dealt: number; cap: number } => {
      const world = makeWorld(['sys_active_hijack']);
      spawnBoss(world, 'boss_s1_colossus', REGISTRY);
      world.boss.entryRemainingTicks = 0;
      world.tick = 1_000;
      world.boss.lastBombDamageTick = cooldown ? 900 : -10_000;
      world.boss.bombDamageCapSub = 5_000;
      const p = p1(world);
      const part = world.pools.enemies.find((e) => e.active && e.bossPartId !== null && e.shutterOpen && !world.boss.coreUids.includes(e.uid))!;
      for (const e of world.pools.enemies) if (e.active && e.bossPartId !== null && e !== part) e.y = -100_000;
      p.wingmanActive = true;
      p.wingmanEnemyId = 'enemy_scout_fighter';
      p.wingmanPhase = 1;
      p.wingmanX = part.x;
      p.wingmanY = part.y + 20 * PX;
      const hp0 = part.hpSub;
      for (let t = 0; t < 10 && p.wingmanActive; t++) {
        world.tick += 1;
        stepHijackWingmen(world, REGISTRY);
      }
      expect(p.wingmanActive).toBe(false);
      return { dealt: hp0 - part.hpSub, cap: world.boss.bombDamageCapSub };
    };
    const open = ramBoss(false);
    expect(open.dealt).toBe(Math.min(PRM.hijackRamDamageSub, open.cap));
    expect(ramBoss(true).dealt).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* Determinism                                                         */
/* ------------------------------------------------------------------ */

describe('Actives through a fatal hit', () => {
  type ActiveState = readonly unknown[];

  /** A live Active: `state` reads everything a deathbomb window must hand back untouched. */
  const LIVE: readonly [string, SystemModuleId, (p: PlayerState) => void, (p: PlayerState) => ActiveState][] = [
    ['Echo', 'sys_active_echo', (p) => Object.assign(p, { echoTicks: 90, echoX: p.x, echoY: p.y }), (p) => [p.echoTicks, p.echoX, p.echoY]],
    ['Stasis', 'sys_active_stasis', (p) => Object.assign(p, { stasisActive: true, stasisGauge: 450 }), (p) => [p.stasisActive, p.stasisGauge]],
    [
      'Hijack',
      'sys_active_hijack',
      (p) => Object.assign(p, { wingmanActive: true, wingmanPhase: 0, wingmanTicks: 200, wingmanFireTimer: 7, wingmanX: p.x + 24 * PX, wingmanY: p.y, wingmanEnemyId: 'enemy_scout_fighter' }),
      (p) => [p.wingmanActive, p.wingmanPhase, p.wingmanTicks, p.wingmanFireTimer, p.wingmanX, p.wingmanY],
    ],
  ];

  /** Steps the tick on which an unshielded pilot with a live Active is hit. */
  function hitWithActive(id: SystemModuleId, arm: (p: PlayerState) => void, bombs: number, guards = 0): WorldState {
    const world = makeWorld([id]);
    const p = p1(world);
    p.autofireEnabled = false;
    arm(p);
    p.shieldCharges = 0;
    p.bombs = bombs;
    p.iFrames = 0;
    p.trophyGuardUses = guards;
    spawnBullet(world, p.x, p.y);
    stepWorld(world, 0, 0, REGISTRY);
    return world;
  }

  it.each(LIVE)('%s: the Step 6 deathbomb save hands it back exactly as the hit left it, then it runs on', (_name, id, arm, state) => {
    const world = hitWithActive(id, arm, 2);
    const p = p1(world);
    expect(p.status).toBe('PendingDeathbomb');
    const frozen = state(p);
    stepWorld(world, 0, 0, REGISTRY);
    expect([p.status, state(p)]).toEqual(['PendingDeathbomb', frozen]);
    stepWorld(world, INPUT_BIT.BOMB, 0, REGISTRY);
    expect([p.status, p.stats.deathbombs, state(p)]).toEqual(['Alive', 1, frozen]);
    while (world.hitStopTicks > 0) stepWorld(world, 0, 0, REGISTRY);
    stepWorld(world, 0, 0, REGISTRY);
    expect(state(p)).not.toEqual(frozen);
  });

  it.each(LIVE)('%s: the Step 7 Sovereign Guard at the end of the window hands it back too', (_name, id, arm, state) => {
    const world = hitWithActive(id, arm, 1, 1);
    const p = p1(world);
    expect(p.status).toBe('PendingDeathbomb');
    const frozen = state(p);
    for (let t = 0; t < DEATHBOMB_WINDOW_TICKS; t++) stepWorld(world, 0, 0, REGISTRY);
    expect([p.status, p.trophyGuardUses, p.stats.deaths, state(p)]).toEqual(['Alive', 0, 0, frozen]);
  });

  it('a solo death with 0 bombs ends the Echo and the Stasis bubble although the pilot respawns Alive in the same tick', () => {
    const [echo, stasis] = LIVE;
    for (const [, id, arm] of [echo!, stasis!]) {
      const world = hitWithActive(id, arm, 0);
      const p = p1(world);
      expect([p.status, p.stats.deaths]).toEqual(['Alive', 1]);
      expect([p.echoTicks, p.stasisActive]).toEqual([0, false]);
    }
  });

  it('a solo death with 0 bombs sends the Hijack wingman into its ram on the same tick, once', () => {
    const [, id, arm] = LIVE[2]!;
    const world = hitWithActive(id, arm, 0);
    const p = p1(world);
    const rams = (): number => getEvents(world.events).filter((e) => e.type === 'avionics_activated' && e.kind === 'hijack_ram').length;
    expect([p.status, p.stats.deaths, p.wingmanActive, p.wingmanPhase, rams()]).toEqual(['Alive', 1, true, 1, 1]);
    const y = p.wingmanY;
    while (world.hitStopTicks > 0) stepWorld(world, 0, 0, REGISTRY);
    stepWorld(world, 0, 0, REGISTRY);
    expect(p.wingmanY).toBeLessThan(y);
    expect(rams()).toBe(0);
  });

  it('the Hijack escort holds its fire during the victory grace and still flies along', () => {
    for (const grace of [false, true]) {
      const world = makeWorld(['sys_active_hijack']);
      const p = p1(world);
      LIVE[2]![2](p);
      p.wingmanFireTimer = 0;
      spawnEnemy(world, 0, -100 * PX, 'air', 1_000_000);
      world.timeline.sectorClearInvuln = grace;
      stepHijackWingmen(world, REGISTRY);
      expect(world.pools.playerShots.some((s) => s.active)).toBe(!grace);
      expect(p.wingmanTicks).toBe(199);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Determinism                                                         */
/* ------------------------------------------------------------------ */

describe('Active Modules — determinism', () => {
  const ACTIVES: readonly SystemModuleId[] = ['sys_active_echo', 'sys_active_stasis', 'sys_active_hijack'];

  /** Real Sector 1 spawns: fire always, weave, tap ACTIVE on a fixed schedule (D-099 tap-once Stasis too). */
  function inputAt(t: number, tapPeriod: number): number {
    let mask = INPUT_BIT.FIRE | ((t >> 5) & 1 ? INPUT_BIT.LEFT : INPUT_BIT.RIGHT);
    if (t % tapPeriod === 0) mask |= INPUT_BIT.ACTIVE;
    return mask;
  }

  function run(id: SystemModuleId, ticks: number, from?: WorldState): WorldState {
    const world = from ?? makeWorld([id], { mode: 'coop', partnerModules: [id], registry: CONTENT_REGISTRY });
    // D-099 Stasis triggers a full tap-once burst; spacing taps across cooldown/recharge exercises repeated bursts.
    const tapPeriod = id === 'sys_active_stasis' ? 120 : 45;
    const start = world.tick;
    for (let t = start; t < start + ticks; t++) stepWorld(world, inputAt(t, tapPeriod), inputAt(t + 7, tapPeriod), CONTENT_REGISTRY);
    return world;
  }

  // 3_600 full-content ticks: well past the default timeout on a loaded machine.
  it.each(ACTIVES)('%s: two runs hash identically and a mid-run serialize round trip changes nothing', { timeout: 120_000 }, (id) => {
    const a = run(id, 1_200);
    const b = run(id, 1_200);
    expect(computeStateHash(a)).toBe(computeStateHash(b));
    const half = run(id, 600);
    const resumed = run(id, 600, deserializeWorldState(serializeWorldState(half)));
    expect(computeStateHash(resumed)).toBe(computeStateHash(a));
  });

  it('the Actives actually fired in those runs', () => {
    const echo = run('sys_active_echo', 300);
    expect(echo.players[0].echoCooldownTicks).toBeGreaterThan(0);
    const stasis = run('sys_active_stasis', 300);
    expect(stasis.players[0].stasisGauge).toBeLessThan(PRM.stasisGaugeMax);
    const hijack = run('sys_active_hijack', 450);
    expect(hijack.players[0].hijackCooldownTicks).toBeGreaterThan(0);
  });
});

describe('Active Module state follows the live mount', () => {
  it('Hijack reads the live layer and shutter: a submerged or shuttered craft is refused, a surfaced one is not', () => {
    const world = makeWorld(['sys_active_hijack']);
    const craft = spawnEnemy(world, 0, -40 * PX, 'air', 10_000);
    expect(isHijackTarget(craft)).toBe(true);
    craft.shutterOpen = false;
    expect(isHijackTarget(craft), 'closed shutter').toBe(false);
    craft.shutterOpen = true;
    craft.bossPresence = 3;
    expect(enemyOnAirLayer(craft)).toBe(false);
    expect(isHijackTarget(craft), 'submerged').toBe(false);
    craft.bossPresence = 0;
    // The live layer decides, not the authored one.
    craft.layer = 'ground';
    craft.layerOverride = 'air';
    expect(isHijackTarget(craft), 'raised to the air layer').toBe(true);
  });

  it('losing Phantom Echo or Hijack Tether ends the hologram and the wingman; an unrelated swap keeps them', () => {
    const world = makeWorld(['sys_active_echo', 'sys_focus_knife_edge']);
    const p = p1(world);
    p.echoTicks = 90;
    installPilotModules(p, ['sys_active_echo'], CONTENT_REGISTRY);
    expect(p.echoTicks, 'Echo still mounted').toBe(90);
    installPilotModules(p, ['sys_active_hijack'], CONTENT_REGISTRY);
    expect(p.echoTicks).toBe(0);
    p.wingmanActive = true;
    installPilotModules(p, ['sys_active_hijack', 'sys_focus_knife_edge'], CONTENT_REGISTRY);
    expect(p.wingmanActive, 'Hijack still mounted').toBe(true);
    installPilotModules(p, ['sys_focus_knife_edge'], CONTENT_REGISTRY);
    expect(p.wingmanActive).toBe(false);
  });
});
