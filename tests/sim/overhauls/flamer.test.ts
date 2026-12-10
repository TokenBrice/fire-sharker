/**
 * Refit v2 Wave 2 — MK-I Fire Shark (`wpn_flamer`) Overhaul cards (docs/plans/refit-v2.md §6), run through the live
 * `stepWorld` pipeline: one behavior test per card (focused vs unfocused where it matters), the co-op Solar Flare
 * ignite, the D-032 boss band in both FOCUS states and a two-run determinism check.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier, type ContentRegistry, type SectorDef, type WeaponId } from '@content/types';
import { GAUGE_FULL } from '@sim/constants';
import { fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, allocEnemyBullet, allocPickup, type EnemyBulletSlot, type EnemySlot, type PickupSlot } from '@sim/state/pools';
import { INPUT_BIT, cloneWorldState, computeStateHash, createWorldState, restoreWorldState, type WorldState } from '@sim/state/world';
import { getLiveOverhaulContext } from '@sim/systems/combat';
import { SHOT_BEHAVIOR, resetOverhaulVolley, type OverhaulVolleyState, type V07ShotSlotView } from '@sim/systems/weapons/behavior';
import { FLAMER_BEHAVIOR } from '@sim/systems/weapons/flamer';
import { overhaulBossPeakTargetBps } from '@sim/systems/weapons/shared';
import { createV07WorldInit } from '../bots/campaignBots';
import { createTestRegistry } from '../helpers/testRegistry';

/** Quiet S1 (no stage events, no scroll) so only the pilots and the placed targets exist. */
const QUIET_SECTOR: SectorDef = {
  ...CONTENT_REGISTRY.sectors.sec_1_emerald_foothills,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};
const REG: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR } });

const PX = 256;
const { FIRE, FOCUS, LEFT, RIGHT, BOMB } = INPUT_BIT;
/** `bit = family * 3 + rank - 1`; ranks are cumulative. */
const fam = (family: number, rank: number): number => ((1 << rank) - 1) << (family * 3);
const DRAGON = 0;
const HYDRA = 1;
const NOVA = 2;
const TIER6 = getWeaponTier(REG.weapons.wpn_flamer, 6);
const FLANK_BASE_RADIUS = TIER6.emitters[2]!.hitboxRadiusFx;
const FLANK_BASE_PIERCE = TIER6.emitters[2]!.pierce;

function makeWorld(mask: number, partner: WeaponId | null = null, partnerMask = 0): WorldState {
  const init = createV07WorldInit({ seed: 42, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_flamer', partner], startWeaponLevel: 6, registry: REG });
  const world = createWorldState({ ...init, registry: REG });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = fxFromInt(135);
  p.y = p.prevY = fxFromInt(300);
  p.iFrames = 100_000;
  if (partner !== null) {
    const q = world.players[1];
    q.upgradeMask = partnerMask;
    q.iFrames = 100_000;
  }
  return world;
}

function step(world: WorldState, in0: number, in1 = 0, ticks = 1): void {
  for (let t = 0; t < ticks; t++) stepWorld(world, in0, in1, REG);
}

/** Primary lanes of pilot 0 spawned on the last stepped tick. */
function lastVolley(world: WorldState, pilot = 0): V07ShotSlotView[] {
  return (world.pools.playerShots as V07ShotSlotView[]).filter(
    (s) => s.active && s.pilot === pilot && s.genDepth === 0 && s.shotBehavior === SHOT_BEHAVIOR.STANDARD && s.spawnedTick === world.tick - 1,
  );
}

/** Steps until pilot 0 fires a volley (FIRE held) and returns its primaries. */
function nextVolley(world: WorldState, input: number, in1 = 0): V07ShotSlotView[] {
  for (let t = 0; t < 8; t++) {
    step(world, input, in1);
    const v = lastVolley(world);
    if (v.length > 0) return v;
  }
  throw new Error('no volley');
}

const flanks = (v: readonly V07ShotSlotView[]): V07ShotSlotView[] => v.filter((s) => s.shotClass === 2);

function placeEnemy(world: WorldState, xPx: number, yPx: number, layer: 'air' | 'ground' = 'air', hpSub = 1_000_000, radiusPx = 6): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.enemyId = 'enemy_scout_fighter';
  e.layer = layer;
  e.path = 'straight';
  e.x = e.spawnX = fxFromInt(xPx);
  e.y = e.spawnY = fxFromInt(yPx);
  e.vx = 0;
  e.vy = 0;
  e.hpSub = e.maxHpSub = hpSub;
  e.radiusFx = fxFromInt(radiusPx);
  e.attackTimers.length = 0;
  e.armorBps = 0;
  e.shutterOpen = true;
  return e;
}

function pin(e: EnemySlot, xPx: number, yPx: number): void {
  e.x = fxFromInt(xPx);
  e.y = fxFromInt(yPx);
  e.vx = 0;
  e.vy = 0;
}

function placeMissile(world: WorldState, xPx: number, yPx: number): EnemyBulletSlot {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  b.x = fxFromInt(xPx);
  b.y = fxFromInt(yPx);
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 2 * PX;
  b.maxAgeTicks = 100_000;
  b.ordnanceKind = 'missile';
  b.hpSub = b.maxHpSub = 100;
  return b;
}

function freshVolley(): OverhaulVolleyState {
  const v = {} as OverhaulVolleyState;
  resetOverhaulVolley(v, TIER6, 1);
  return v;
}

/* ------------------------------------------------------------------ */
/* DRAGON (Focus)                                                      */
/* ------------------------------------------------------------------ */

describe('DRAGON — Focus fuses the tendrils', () => {
  it('Dragon Core: focused flanks fly straight up from the core lanes with +1 pierce; unfocused they sweep', () => {
    const world = makeWorld(fam(DRAGON, 1));
    const p = world.players[0];
    const free = flanks(nextVolley(world, FIRE));
    expect(free).toHaveLength(4);
    expect(free.some((s) => s.vx !== 0)).toBe(true);
    expect(free.map((s) => Math.abs(s.originX - p.x)).sort()).toEqual([2_048, 2_048, 2_304, 2_304]);
    expect(free.every((s) => s.pierceRemaining === FLANK_BASE_PIERCE)).toBe(true);

    const fused = flanks(nextVolley(world, FIRE | FOCUS));
    expect(fused).toHaveLength(4);
    for (const s of fused) {
      expect(s.vx).toBe(0);
      expect(Math.abs(s.originX - p.x)).toBe(1_280);
      expect(s.pierceRemaining).toBe(FLANK_BASE_PIERCE + 1);
      expect(s.firedFocused).toBe(true);
    }
    // Without the card, Focus leaves the sweep alone (D-023 base weapon).
    const bare = makeWorld(0);
    expect(flanks(nextVolley(bare, FIRE | FOCUS)).some((s) => s.vx !== 0)).toBe(true);
  });

  it('Dragon Lance: fused lanes carry 25% armor pen and hit +20% within 120 px only when fired focused', () => {
    const world = makeWorld(fam(DRAGON, 2));
    const p = world.players[0];
    const ctx = getLiveOverhaulContext(world, REG);
    const e = placeEnemy(world, 135, 100);
    const focusedVolley = nextVolley(world, FIRE | FOCUS);
    expect(focusedVolley.every((s) => s.armorPenBps === 2_500)).toBe(true);
    const shot = focusedVolley[0]!;
    shot.y = shot.originY - 100 * PX;
    expect(FLAMER_BEHAVIOR.hitDamageSub(ctx, p, shot, e, 1_000)).toBe(1_200);
    shot.y = shot.originY - 130 * PX;
    expect(FLAMER_BEHAVIOR.hitDamageSub(ctx, p, shot, e, 1_000)).toBe(1_000);
    const freeShot = nextVolley(world, FIRE)[0]!;
    expect(freeShot.armorPenBps).toBe(0);
    freeShot.y = freeShot.originY - 60 * PX;
    expect(FLAMER_BEHAVIOR.hitDamageSub(ctx, p, freeShot, e, 1_000)).toBe(1_000);
  });

  it('Dragon Breath: after 90 focused ticks a 72-tick furnace wall surges the tendrils and cuts ordnance, repeating every 180 ticks', () => {
    const world = makeWorld(fam(DRAGON, 3));
    const p = world.players[0];
    // A missile on the wall line, wide of the fused lanes, and an air unit beside it.
    const m1 = placeMissile(world, 135 + 40, 300 - 48);
    const air = placeEnemy(world, 135 - 40, 300 - 48);
    while (p.focusHeldTicks < 89) {
      step(world, FIRE | FOCUS);
      pin(air, 95, 252);
    }
    expect(m1.active, 'no wall before 90 ticks').toBe(true);
    expect(air.hpSub).toBe(1_000_000);
    expect(flanks(lastVolley(world)).every((s) => s.radiusFx === FLANK_BASE_RADIUS) || lastVolley(world).length === 0).toBe(true);
    let surged = 0;
    while (p.focusHeldTicks < 161) {
      step(world, FIRE | FOCUS);
      pin(air, 95, 252);
      for (const s of flanks(lastVolley(world))) {
        expect(s.radiusFx).toBe(FLANK_BASE_RADIUS + 1_024);
        expect(s.ordnanceBreaker).toBe(true);
        surged += 1;
      }
    }
    expect(surged).toBeGreaterThan(0);
    expect(m1.active, 'the furnace wall cut the missile').toBe(false);
    expect(air.hpSub, 'the wall burns air').toBeLessThan(1_000_000);
    // Recharge gap, then the wall rises again at 270.
    const m2 = placeMissile(world, 135 + 40, 300 - 48);
    while (p.focusHeldTicks < 269) {
      step(world, FIRE | FOCUS);
      for (const s of flanks(lastVolley(world))) expect(s.radiusFx).toBe(FLANK_BASE_RADIUS);
    }
    expect(m2.active).toBe(true);
    step(world, FIRE | FOCUS, 0, 3);
    expect(m2.active).toBe(false);
    // Releasing Focus drops the wall at once.
    const m3 = placeMissile(world, 135 + 40, 300 - 48);
    step(world, FIRE, 0, 10);
    expect(m3.active).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* HYDRA (Flight)                                                      */
/* ------------------------------------------------------------------ */

describe('HYDRA — the flanks fly against your movement', () => {
  function flankAngles(mask: number, input: number): number[] {
    const world = makeWorld(mask);
    step(world, input, 0, 20);
    return flanks(nextVolley(world, input)).map((s) => s.angleAng);
  }

  it('Hydra Steering: strafing right leans the unfocused flanks left (−20°), strafing left leans them right; Focus cancels it', () => {
    const steer = fam(HYDRA, 1);
    const bareRight = flankAngles(0, FIRE | RIGHT);
    expect(flankAngles(steer, FIRE | RIGHT)).toEqual(bareRight.map((a) => (a - 57) & 1023));
    const bareLeft = flankAngles(0, FIRE | LEFT);
    expect(flankAngles(steer, FIRE | LEFT)).toEqual(bareLeft.map((a) => (a + 57) & 1023));
    expect(flankAngles(steer, FIRE | RIGHT | FOCUS)).toEqual(flankAngles(0, FIRE | RIGHT | FOCUS));
    expect(flankAngles(steer, FIRE)).toEqual(flankAngles(0, FIRE));
  });

  it('Wide Wings: the sweep arc widens with speed (+28 Ang at full speed, 0 at rest)', () => {
    const world = makeWorld(fam(HYDRA, 2));
    const p = world.players[0];
    const volley = freshVolley();
    step(world, RIGHT, 0, 30);
    FLAMER_BEHAVIOR.planVolley(REG, p, TIER6, volley);
    expect(volley.sweepArcBonusAng).toBe(28);
    step(world, 0, 0, 40);
    FLAMER_BEHAVIOR.planVolley(REG, p, TIER6, volley);
    expect(volley.sweepArcBonusAng).toBe(0);
  });

  it('Wide Wings: the flank roots leave a 60-tick trail that ignites air units (not ground, not without the card)', () => {
    const run = (mask: number) => {
      const world = makeWorld(mask);
      const p = world.players[0];
      p.x = p.prevX = fxFromInt(60);
      const air = placeEnemy(world, 0, 0, 'air');
      const ground = placeEnemy(world, 0, 0, 'ground');
      // Park the targets off-field while the plane flies right across their spot, then drop them on the trail.
      for (let t = 0; t < 40; t++) {
        step(world, FIRE | RIGHT);
        pin(air, -200, -200);
        pin(ground, -200, -200);
      }
      for (let t = 0; t < 8; t++) {
        step(world, FIRE | RIGHT);
        pin(air, 110, 306);
        pin(ground, 112, 306);
      }
      return { air, ground };
    };
    const live = run(fam(HYDRA, 2));
    expect(live.air.burnTicks).toBeGreaterThan(0);
    expect(live.air.burnPilot).toBe(0);
    expect(live.ground.burnTicks).toBe(0);
    expect(run(fam(HYDRA, 1)).air.burnTicks).toBe(0);
  });

  it('Fire-Ring Whirls: six ordnance-cutting fireballs ring the plane at rest and stream behind it as a wake while it moves', () => {
    const world = makeWorld(fam(HYDRA, 3));
    const p = world.players[0];
    step(world, FIRE, 0, 70);
    const orbiters = (): V07ShotSlotView[] =>
      (world.pools.playerShots as V07ShotSlotView[]).filter((s) => s.active && s.pilot === 0 && s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
    expect(orbiters()).toHaveLength(6);
    expect(orbiters().every((s) => s.ordnanceBreaker && s.isShrapnel)).toBe(true);
    const meanX = (): number => orbiters().reduce((sum, s) => sum + s.x, 0) / orbiters().length;
    expect(Math.abs(meanX() - p.x)).toBeLessThan(3 * PX);
    step(world, FIRE | RIGHT, 0, 20);
    expect(p.x - meanX(), 'the ring trails the plane').toBeGreaterThan(20 * PX);
    const spread = Math.max(...orbiters().map((s) => s.x)) - Math.min(...orbiters().map((s) => s.x));
    expect(spread, 'the ring tightens at speed').toBeLessThan(2 * 7_168);
    // A missile in the ring's path is cut.
    step(world, FIRE, 0, 40);
    const m = placeMissile(world, (p.x >> 8) + 28, p.y >> 8);
    step(world, FIRE, 0, 40);
    expect(m.active).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* NOVA (Role)                                                         */
/* ------------------------------------------------------------------ */

function bombNow(world: WorldState): void {
  step(world, FIRE | BOMB);
  for (let t = 0; t < 120 && world.players[0].overhaulRegs[3] === 0; t++) step(world, FIRE);
}

describe('NOVA — bombs stoke the flames', () => {
  it('White-Hot: for 360 ticks after a bomb the flames run wider, pierce +1 and cut ordnance', () => {
    const world = makeWorld(fam(NOVA, 1));
    const before = flanks(nextVolley(world, FIRE));
    expect(before.every((s) => s.radiusFx === FLANK_BASE_RADIUS && s.pierceRemaining === FLANK_BASE_PIERCE && !s.ordnanceBreaker)).toBe(true);
    bombNow(world);
    const bombTick = world.tick;
    const hot = nextVolley(world, FIRE);
    expect(hot.every((s) => s.ordnanceBreaker)).toBe(true);
    for (const s of flanks(hot)) {
      expect(s.radiusFx).toBe(FLANK_BASE_RADIUS + 512);
      expect(s.pierceRemaining).toBe(FLANK_BASE_PIERCE + 1);
    }
    while (world.tick < bombTick + 360) step(world, FIRE);
    expect(flanks(nextVolley(world, FIRE)).every((s) => s.radiusFx === FLANK_BASE_RADIUS && !s.ordnanceBreaker)).toBe(true);
    // Without the card a bomb changes nothing.
    const plain = makeWorld(fam(HYDRA, 1));
    bombNow(plain);
    expect(plain.players[0].overhaulRegs[3]).toBe(0);
  });

  it('Recycler: primary kills during White-Hot pay 5% of a bomb each, one bomb back per window at most', () => {
    const world = makeWorld(fam(NOVA, 2));
    const p = world.players[0];
    const ctx = getLiveOverhaulContext(world, REG);
    const shot = nextVolley(world, FIRE)[0]!;
    const e = placeEnemy(world, 135, 100);
    p.bombs = 0;
    p.bombFragmentGauge = 0;
    FLAMER_BEHAVIOR.onShotKill(ctx, p, shot, e, 0);
    expect(p.bombFragmentGauge, 'no refund outside White-Hot').toBe(0);
    FLAMER_BEHAVIOR.onBomb(ctx, p, p.x, p.y - 60 * PX);
    FLAMER_BEHAVIOR.onShotKill(ctx, p, shot, e, 0);
    expect(p.bombFragmentGauge).toBe(30_000);
    for (let k = 0; k < 40; k++) FLAMER_BEHAVIOR.onShotKill(ctx, p, shot, e, 0);
    expect(p.bombs).toBe(1);
    expect(p.bombFragmentGauge).toBe(0);
    expect(p.overhaulRegs[4]).toBe(GAUGE_FULL);
    // A new bomb opens a new window.
    FLAMER_BEHAVIOR.onBomb(ctx, p, p.x, p.y - 60 * PX);
    FLAMER_BEHAVIOR.onShotKill(ctx, p, shot, e, 0);
    expect(p.bombFragmentGauge).toBe(30_000);
    // White-Hot alone (rank I) never refunds.
    const hotOnly = makeWorld(fam(NOVA, 1));
    const q = hotOnly.players[0];
    const qctx = getLiveOverhaulContext(hotOnly, REG);
    const qshot = nextVolley(hotOnly, FIRE)[0]!;
    q.bombFragmentGauge = 0;
    FLAMER_BEHAVIOR.onBomb(qctx, q, q.x, q.y);
    FLAMER_BEHAVIOR.onShotKill(qctx, q, qshot, placeEnemy(hotOnly, 135, 100), 0);
    expect(q.bombFragmentGauge).toBe(0);
  });

  it('Recycler: live kills inside the window mint a bomb', () => {
    const world = makeWorld(fam(NOVA, 2));
    const p = world.players[0];
    p.shieldCharges = 0;
    bombNow(world);
    p.bombs = 0;
    p.bombFragmentGauge = 0;
    for (let t = 0; t < 200 && p.bombs === 0; t++) {
      if (t % 4 === 0) placeEnemy(world, 135, 250, 'air', 100);
      step(world, FIRE);
    }
    expect(p.bombs).toBe(1);
  });

  function solarWorld(mask: number) {
    const world = makeWorld(mask, 'wpn_spread');
    const p = world.players[0];
    const q = world.players[1];
    p.x = p.prevX = fxFromInt(220);
    p.y = p.prevY = fxFromInt(330);
    q.x = q.prevX = fxFromInt(60);
    q.y = q.prevY = fxFromInt(330);
    if (mask !== 0) FLAMER_BEHAVIOR.onBomb(getLiveOverhaulContext(world, REG), p, fxFromInt(60), fxFromInt(200));
    return { world, p, q };
  }

  it('Solar Flare: a bomb plants a 240-tick solar anchor at its centre that pulls pickups', () => {
    const { world } = solarWorld(fam(NOVA, 3));
    const anchor = (world.pools.playerShots as V07ShotSlotView[]).find((s) => s.active && s.shotBehavior === SHOT_BEHAVIOR.ANCHOR)!;
    expect(anchor).toBeDefined();
    expect([anchor.x, anchor.y, anchor.anchorTicksRemaining, anchor.anchorRadiusFx]).toEqual([fxFromInt(60), fxFromInt(200), 240, 10_240]);
    const place = (w: WorldState, xPx: number): PickupSlot => {
      const pk = w.pools.pickups[allocPickup(w)]!;
      pk.kind = 'medal';
      pk.x = fxFromInt(xPx);
      pk.y = fxFromInt(200);
      pk.vx = 0;
      pk.vy = 0;
      pk.magnetizedBy = -1;
      return pk;
    };
    const near = place(world, 120);
    const far = place(world, 200);
    const control = solarWorld(0).world;
    const nearCtl = place(control, 120);
    const farCtl = place(control, 200);
    step(world, 0, 0, 20);
    step(control, 0, 0, 20);
    expect(Math.abs(near.x - fxFromInt(60)), 'pulled toward the anchor').toBeLessThan(Math.abs(nearCtl.x - fxFromInt(60)) - 20 * PX);
    expect(far.x, 'outside the pull radius').toBe(farCtl.x);
    step(world, 0, 0, 240);
    expect(anchor.active, 'the anchor burns out').toBe(false);
  });

  it("Solar Flare (co-op): the partner's shots that cross the anchor set what they hit alight", () => {
    const run = (mask: number): EnemySlot => {
      const { world } = solarWorld(mask);
      const e = placeEnemy(world, 60, 110, 'air', 50_000_000, 10);
      for (let t = 0; t < 60; t++) {
        step(world, 0, FIRE);
        pin(e, 60, 110);
      }
      return e;
    };
    const lit = run(fam(NOVA, 3));
    expect(lit.burnTicks).toBeGreaterThan(0);
    expect(lit.burnPilot).toBe(0);
    expect(run(0).burnTicks).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* Boss band & determinism                                             */
/* ------------------------------------------------------------------ */

function bossDamage(mask: number, distPx: number, focused: boolean): number {
  const world = makeWorld(mask);
  const p = world.players[0];
  const px = p.x;
  const py = p.y;
  const part = placeEnemy(world, 135, 300 - distPx, 'air', 2_000_000_000, 20);
  part.bossPartId = 'boss_s1_colossus_turret_fl';
  let dealt = 0;
  for (let t = 0; t < 360; t++) {
    const before = part.hpSub;
    step(world, focused ? FIRE | FOCUS : FIRE);
    if (t >= 60) dealt += before - part.hpSub;
    pin(part, 135, 300 - distPx);
    part.active = true;
    part.hpSub = 2_000_000_000;
    p.x = px;
    p.y = py;
  }
  return dealt;
}

describe('Fire Shark boss band (D-032) and determinism', () => {
  it('the boss expectation only changes for focused Dragon fire', () => {
    const geo = { cx: fxFromInt(135), cy: fxFromInt(300), tx: fxFromInt(135), ty: fxFromInt(200), tr: fxFromInt(20) };
    const bare = FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, 0, geo, false);
    expect(FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, 0, geo, true)).toBe(bare);
    for (const mask of [fam(HYDRA, 3) | fam(NOVA, 2), fam(NOVA, 3) | fam(DRAGON, 2), fam(DRAGON, 3) | fam(HYDRA, 2)]) {
      expect(FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, mask, geo, false)).toBe(bare);
    }
    expect(FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, fam(HYDRA, 3), geo, true)).toBe(bare);
    const fused = FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, fam(DRAGON, 1), geo, true);
    expect(fused).toBeGreaterThan(bare);
    expect(FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, fam(DRAGON, 2), geo, true)).toBeGreaterThan(fused);
  });

  it.each([
    ['Dragon Breath + Wide Wings', fam(DRAGON, 3) | fam(HYDRA, 2)],
    ['Dragon Lance + Solar Flare', fam(DRAGON, 2) | fam(NOVA, 3)],
    ['Whirls + Recycler', fam(HYDRA, 3) | fam(NOVA, 2)],
  ])('%s realizes [0.85×, 1.60×] (D-076) of bare boss DPS (≈ T) focused and unfocused at 60 / 140 px', (_label, mask) => {
    const t = overhaulBossPeakTargetBps(REG, 'wpn_flamer', mask) / 10_000;
    for (const focused of [false, true]) {
      for (const dist of [60, 140]) {
        const ratio = bossDamage(mask, dist, focused) / bossDamage(0, dist, focused);
        expect(ratio, `${focused ? 'FOCUS' : 'free'} @${dist}px`).toBeGreaterThanOrEqual(0.85);
        expect(ratio, `${focused ? 'FOCUS' : 'free'} @${dist}px`).toBeLessThanOrEqual(1.6);
        expect(Math.abs(ratio - t), `${focused ? 'FOCUS' : 'free'} @${dist}px vs T ${t}`).toBeLessThan(0.02);
      }
    }
  });

  it('two runs of a co-op script that exercises every card hash identically, and a mid-run clone / restore resumes exactly', () => {
    const script = (tick: number): [number, number] => {
      const phase = tick % 200;
      const p1 = FIRE | (phase < 120 ? FOCUS : phase < 160 ? RIGHT : LEFT) | (tick === 150 ? BOMB : 0);
      const p2 = FIRE | (phase < 100 ? LEFT : RIGHT) | (tick === 40 ? BOMB : 0);
      return [p1, p2];
    };
    const run = (snapshotAt: number): { hash: number; mid: number } => {
      const world = makeWorld(fam(DRAGON, 3) | fam(HYDRA, 2), 'wpn_flamer', fam(NOVA, 3) | fam(HYDRA, 2));
      for (let i = 0; i < 4; i++) placeEnemy(world, 60 + i * 50, 120, i % 2 === 0 ? 'air' : 'ground', 20_000);
      let mid = 0;
      let saved: WorldState | null = null;
      for (let t = 0; t < 480; t++) {
        const [a, b] = script(t);
        stepWorld(world, a, b, REG);
        if (t === snapshotAt) {
          mid = computeStateHash(world);
          saved = cloneWorldState(world);
        }
      }
      const hash = computeStateHash(world);
      if (saved !== null) {
        const resumed = createWorldState({ ...createV07WorldInit({ seed: 42, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_flamer', 'wpn_flamer'], registry: REG }), registry: REG });
        restoreWorldState(resumed, saved);
        for (let t = snapshotAt + 1; t < 480; t++) {
          const [a, b] = script(t);
          stepWorld(resumed, a, b, REG);
        }
        expect(computeStateHash(resumed)).toBe(hash);
      }
      return { hash, mid };
    };
    const a = run(250);
    const b = run(250);
    expect(a.hash).toBe(b.hash);
    expect(a.mid).toBe(b.mid);
  });
});
