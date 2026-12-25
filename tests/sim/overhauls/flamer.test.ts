/**
 * Overhauls v4 — MK-I Fire Shark (`wpn_flamer`) Overhaul cards (docs/plans/overhauls-v4.md §3; the bonuses of
 * overhauls-v3.md §4), run through the live `stepWorld` pipeline: per card its bonus, the removed v3 cost (no card
 * lowers the plain weapon) and its boss condition stamp; Dragon Breath's paused charge (and its downed-pilot reset);
 * the co-op Solar Flare partner bonus; the two-state boss band (every legal end build at floor and peak, focused and
 * unfocused, inside [1.00×, 1.60×], plus the natural conditions of a live hold) and a two-run determinism check.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier, type ContentRegistry, type SectorDef, type WeaponId } from '@content/types';
import { OVERHAUL_BOSS_BAND_MAX_BPS, OVERHAUL_BOSS_BAND_MIN_BPS, capstoneCount, nextUpgradeInFamily } from '@content/weaponUpgrades';
import { GAUGE_FULL } from '@sim/constants';
import { fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, allocEnemyBullet, allocPickup, allocPlayerShot, type EnemyBulletSlot, type EnemySlot, type PickupSlot } from '@sim/state/pools';
import { INPUT_BIT, cloneWorldState, computeStateHash, createWorldState, restoreWorldState, type WorldState } from '@sim/state/world';
import { installPilotModules } from '@sim/systems/refitOffer';
import { getLiveOverhaulContext, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { SHOT_BEHAVIOR, cardBossFloorDeltaBps, resetOverhaulVolley, type OverhaulVolleyState, type V07ShotSlotView } from '@sim/systems/weapons/behavior';
import { FLAMER_BEHAVIOR, extendSolarFlare, sampleWideWingsTrailDuringHitStop } from '@sim/systems/weapons/flamer';
import { overhaulBossFloorTargetBps, overhaulBossHitScaleBps, overhaulBossPeakTargetBps } from '@sim/systems/weapons/shared';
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
const TIER6_VOLLEY = TIER6.emitters.reduce((sum, em) => sum + em.damageSub * em.count, 0);
const FLANK_BASE_RADIUS = TIER6.emitters[2]!.hitboxRadiusFx;
const FLANK_BASE_PIERCE = TIER6.emitters[2]!.pierce;
const MOVE_SPEED_FX = REG.weaponPlanes.wpn_flamer.moveSpeedFx;
/** Eased-velocity register (reg 2) packing of the handler: `vx + 4096 + (vy + 4096) × 8192`. */
const packVel = (vx: number, vy: number): number => vx + 4_096 + (vy + 4_096) * 8_192;

function makeWorld(mask: number, partner: WeaponId | null = null, partnerMask = 0, level: 1 | 6 = 6): WorldState {
  const init = createV07WorldInit({ seed: 42, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_flamer', partner], startWeaponLevel: level, registry: REG });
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
const cores = (v: readonly V07ShotSlotView[]): V07ShotSlotView[] => v.filter((s) => s.shotClass === 1);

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

function placeBossPart(world: WorldState, xPx: number, yPx: number): EnemySlot {
  const part = placeEnemy(world, xPx, yPx, 'air', 2_000_000_000, 20);
  part.bossPartId = 'boss_s1_colossus_turret_fl';
  return part;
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

/** Stage damage of `shot` (1_000 SubHp in) against a stage enemy and against a boss part, at the current tick. */
function stageAndBoss(world: WorldState, shot: V07ShotSlotView): { stage: number; boss: number } {
  const ctx = getLiveOverhaulContext(world, REG);
  const p = world.players[0];
  const stage = placeEnemy(world, 135, 100);
  const boss = placeBossPart(world, 135, 100);
  return { stage: FLAMER_BEHAVIOR.hitDamageSub(ctx, p, shot, stage, 1_000), boss: FLAMER_BEHAVIOR.hitDamageSub(ctx, p, shot, boss, 1_000) };
}

/** Hit-time boss condition of `shot` (the stamp, refined by the handler hook). */
function condition(world: WorldState, shot: V07ShotSlotView): number {
  const ctx = getLiveOverhaulContext(world, REG);
  return FLAMER_BEHAVIOR.bossConditionBps!(ctx, world.players[0], shot, placeBossPart(world, 135, 100));
}

const floorOf = (mask: number): number => overhaulBossFloorTargetBps(REG, 'wpn_flamer', mask);
const peakOf = (mask: number): number => overhaulBossPeakTargetBps(REG, 'wpn_flamer', mask);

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

  it('Dragon Core: fused flanks travel 360 px with Sabot Core and retain their full boss expectation', () => {
    expect(REG.weaponUpgrades.wu_flamer_dragon_1.params.convergeRefBps).toBe(7_000);
    const mask = fam(DRAGON, 1) | fam(HYDRA, 1);
    const world = makeWorld(mask);
    const p = world.players[0];
    installPilotModules(p, ['sys_tac_sabot_core'], REG);
    p.y = p.prevY = 346 * PX;
    const lanes = flanks(nextVolley(world, FIRE | FOCUS));
    expect(lanes).toHaveLength(4);
    step(world, 0, 0, 39);
    for (const shot of lanes) {
      expect(shot).toMatchObject({ active: true, rangeFx: 360 * PX, maxAgeTicks: 40, pierceRemaining: FLANK_BASE_PIERCE + 2 });
      expect(shot.originY - shot.y).toBe(360 * PX);
    }
    const geo = { cx: p.x, cy: 360 * PX, tx: p.x, ty: 0, tr: 1 * PX };
    expect(FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, mask, geo, true)).toBe(TIER6_VOLLEY * 10_000);
  });

  it('Dragon Core: fused lanes hit stage enemies +40% (boss parts untouched); the Focus form gives up flank coverage', () => {
    const world = makeWorld(fam(DRAGON, 1));
    const fused = nextVolley(world, FIRE | FOCUS);
    for (const s of fused) expect(stageAndBoss(world, s)).toEqual({ stage: 1_400, boss: 1_000 });
    // No lane sweeps wider than the core while focused: the whole volley sits inside ±5 px of the plane.
    expect(Math.max(...fused.map((s) => Math.abs(s.originX - world.players[0].x)))).toBe(1_280);
    for (const s of nextVolley(world, FIRE)) expect(stageAndBoss(world, s).stage).toBe(1_000);
  });

  it('Dragon Core: the boss condition is Focus (floor 1.05× unfocused, peak 1.09× focused)', () => {
    const mask = fam(DRAGON, 1);
    expect([floorOf(mask), peakOf(mask)]).toEqual([10_500, 10_900]);
    const world = makeWorld(mask);
    expect(nextVolley(world, FIRE | FOCUS).every((s) => s.conditionBps === 10_000)).toBe(true);
    expect(nextVolley(world, FIRE).every((s) => s.conditionBps === 0)).toBe(true);
  });

  it('Dragon Lance: fused lanes pierce 40% armor and ramp from +60% (≤ 48 px) to +40% at 120 px, fading out by 260 px (×1.96 at 120 px with Core); the boss condition adds the close band', () => {
    const mask = fam(DRAGON, 2);
    const world = makeWorld(mask);
    const volley = nextVolley(world, FIRE | FOCUS);
    expect(volley.every((s) => s.armorPenBps === 4_000)).toBe(true);
    const shot = volley[0]!;
    // Lane flown (px) -> stage damage of a 1_000 hit with Core ×1.40; never below the pre-v5 +40% step inside 120 px.
    for (const [flownPx, stage] of [
      [30, 2_240],
      [48, 2_240],
      [100, 2_037],
      [120, 1_960],
      [176, 1_736],
      [190, 1_680],
      [260, 1_400],
      [290, 1_400],
    ] as const) {
      shot.y = shot.originY - flownPx * PX;
      expect(stageAndBoss(world, shot), `${flownPx}px`).toEqual({ stage, boss: 1_000 });
    }
    // Core 400 + Lance 100 swing: the stamp carries Core's share, the hook adds Lance's inside 120 px, tapering to 260 px.
    shot.y = shot.originY - 100 * PX;
    expect(shot.conditionBps).toBe(8_000);
    expect(condition(world, shot)).toBe(10_000);
    shot.y = shot.originY - 190 * PX;
    expect(condition(world, shot)).toBe(9_000);
    shot.y = shot.originY - 260 * PX;
    expect(condition(world, shot)).toBe(8_000);
    const freeShot = nextVolley(world, FIRE)[0]!;
    expect(freeShot.armorPenBps).toBe(0);
    freeShot.y = freeShot.originY - 60 * PX;
    expect(stageAndBoss(world, freeShot).stage).toBe(1_000);
    expect(condition(world, freeShot)).toBe(0);
    expect([floorOf(mask), peakOf(mask)]).toEqual([11_000, 11_500]);
  });

  it('Dragon Breath: after 60 focused ticks a 90-tick surge widens the tendrils and cuts ordnance, repeating every 150 ticks', () => {
    const world = makeWorld(fam(DRAGON, 3));
    const p = world.players[0];
    // A missile on the wall line, wide of the fused lanes, and an air unit beside it.
    const m1 = placeMissile(world, 135 + 40, 300 - 112);
    const air = placeEnemy(world, 135 - 40, 300 - 112);
    while (p.focusHeldTicks < 59) {
      step(world, FIRE | FOCUS);
      pin(air, 95, 188);
    }
    expect(m1.active, 'no wall before 60 ticks').toBe(true);
    expect(air.hpSub).toBe(1_000_000);
    let surged = 0;
    while (p.focusHeldTicks < 149) {
      step(world, FIRE | FOCUS);
      pin(air, 95, 188);
      for (const s of flanks(lastVolley(world))) {
        expect(s.radiusFx).toBe(FLANK_BASE_RADIUS + 1_024);
        expect(s.ordnanceBreaker).toBe(true);
        surged += 1;
      }
    }
    expect(surged).toBeGreaterThan(0);
    expect(m1.active, 'the furnace wall cut the missile').toBe(false);
    expect(air.hpSub, 'the wall burns air').toBeLessThan(1_000_000);
    // Recharge gap, then the surge rises again at 210.
    const m2 = placeMissile(world, 135 + 40, 300 - 112);
    while (p.focusHeldTicks < 209) {
      step(world, FIRE | FOCUS);
      for (const s of flanks(lastVolley(world))) expect(s.radiusFx).toBe(FLANK_BASE_RADIUS);
    }
    expect(m2.active).toBe(true);
    step(world, FIRE | FOCUS, 0, 3);
    expect(m2.active).toBe(false);
    // Releasing Focus drops the wall at once.
    const m3 = placeMissile(world, 135 + 40, 300 - 112);
    step(world, FIRE, 0, 10);
    expect(m3.active).toBe(true);
  });

  it('Dragon Breath: the wall stays inside the top edge and spares boss parts', () => {
    const world = makeWorld(fam(DRAGON, 3));
    const p = world.players[0];
    p.y = 65 * PX;
    p.focused = true;
    p.focusHeldTicks = 60;
    const target = placeEnemy(world, 95, 8, 'ground');
    const part = placeBossPart(world, 175, 8);
    FLAMER_BEHAVIOR.stepPilot(getLiveOverhaulContext(world, REG), p);
    expect(target.hpSub).toBeLessThan(target.maxHpSub);
    expect(part.hpSub).toBe(part.maxHpSub);
  });

  it('Dragon Breath: surged lanes hit ×3 (up to ×6.72 point-blank with Core + Lance); between surges and unfocused the lanes keep full damage (v4: no −20%)', () => {
    const mask = fam(DRAGON, 3);
    const world = makeWorld(mask);
    const p = world.players[0];
    step(world, FIRE | FOCUS, 0, 70);
    const surge = nextVolley(world, FIRE | FOCUS)[0]!;
    surge.y = surge.originY - 40 * PX;
    expect(stageAndBoss(world, surge)).toEqual({ stage: 6_720, boss: 1_000 });
    while (p.focusHeldTicks < 155) step(world, FIRE | FOCUS);
    const between = nextVolley(world, FIRE | FOCUS)[0]!;
    between.y = between.originY - 260 * PX;
    expect(stageAndBoss(world, between).stage, 'fused core between surges: Dragon Core +40% only').toBe(1_400);
    const free = nextVolley(world, FIRE);
    expect(free.map((s) => stageAndBoss(world, s).stage).every((d) => d === 1_000)).toBe(true);
  });

  it('Dragon Breath: a surge already in the air keeps its ×3 when Focus is released (stamped at launch, like its width)', () => {
    // W10d council: one surged volley dealt 34,922 SubHp with Focus held through impact but 11,640 when released.
    const dealt = (holdFocus: boolean): number => {
      const world = makeWorld(fam(DRAGON, 3));
      step(world, FIRE | FOCUS, 0, 70);
      const volley = nextVolley(world, FIRE | FOCUS);
      expect(flanks(volley).every((s) => s.radiusFx === FLANK_BASE_RADIUS + 1_024), 'a surged volley').toBe(true);
      for (const s of world.pools.playerShots) if (s.active && !volley.includes(s as V07ShotSlotView)) s.active = false;
      const target = placeEnemy(world, 135, 225, 'air', 1_000_000, 12);
      // Released right after firing (or held), with no further volleys.
      step(world, holdFocus ? FOCUS : 0, 0, 60);
      return 1_000_000 - target.hpSub;
    };
    const held = dealt(true);
    const released = dealt(false);
    expect(held).toBeGreaterThan(0);
    expect(released, `held ${held} vs released ${released}`).toBe(held);
  });

  it('Dragon Breath: releasing Focus pauses the charge (cumulative 60 focused ticks), it never resets it', () => {
    const world = makeWorld(fam(DRAGON, 3));
    const p = world.players[0];
    const surging = (): boolean => flanks(nextVolley(world, FIRE | FOCUS)).every((s) => s.radiusFx === FLANK_BASE_RADIUS + 1_024);
    // 40 focused ticks, a 30-tick release, then the surge rises after the 20 focused ticks still owed (not 60).
    step(world, FIRE | FOCUS, 0, 40);
    step(world, FIRE, 0, 30);
    expect(p.focusHeldTicks).toBe(0);
    while (!surging()) expect(p.focusHeldTicks, 'the breath charge survived the release').toBeLessThan(20);
    expect(p.focusHeldTicks).toBeGreaterThanOrEqual(20);
    expect(p.focusHeldTicks).toBeLessThan(30);
    // Mid-surge: a release pauses the surge clock, and the next Focus resumes the same surge at once.
    step(world, FIRE | FOCUS, 0, 10);
    const m = placeMissile(world, 135 + 40, 300 - 112);
    step(world, FIRE, 0, 45);
    expect(m.active, 'no wall while unfocused').toBe(true);
    expect(surging(), 'the surge resumes on the first focused volley').toBe(true);
    step(world, FIRE | FOCUS, 0, 3);
    expect(m.active, 'the resumed furnace wall cuts the missile').toBe(false);
  });

  it('Dragon Breath: a downed pilot loses the paused charge (the orbiter rule)', () => {
    const world = makeWorld(fam(DRAGON, 3));
    const p = world.players[0];
    step(world, FIRE | FOCUS, 0, 50);
    step(world, FIRE, 0, 5);
    expect(p.overhaulRegs[4]).toBeGreaterThan(0);
    p.status = 'DownedBeacon';
    step(world, 0);
    expect(p.overhaulRegs[4], 'charge and bank cleared').toBe(0);
    p.status = 'Alive';
    // A fresh pilot needs the full 60 focused ticks again.
    step(world, FIRE | FOCUS, 0, 30);
    const v = flanks(nextVolley(world, FIRE | FOCUS));
    expect(v.length).toBeGreaterThan(0);
    expect(v.some((s) => s.ordnanceBreaker), 'no surge 30 ticks into the fresh charge').toBe(false);
  });

  it('Dragon Breath: the boss condition is the surge (floor 1.15×, peak 1.48× close; a hold averages between)', () => {
    const mask = fam(DRAGON, 3);
    expect([floorOf(mask), peakOf(mask)]).toEqual([11_500, 14_800]);
    const world = makeWorld(mask);
    const p = world.players[0];
    expect(nextVolley(world, FIRE)[0]!.conditionBps).toBe(0);
    const early = nextVolley(world, FIRE | FOCUS)[0]!;
    // Core only (400 of 3_300 swing).
    expect(early.conditionBps).toBe(1_212);
    step(world, FIRE | FOCUS, 0, 70);
    const surge = nextVolley(world, FIRE | FOCUS)[0]!;
    expect(surge.conditionBps).toBe(9_697);
    surge.y = surge.originY - 60 * PX;
    expect(condition(world, surge)).toBe(10_000);
    expect(p.focusHeldTicks).toBeGreaterThan(60);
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

  it('Hydra I–III: sweeping lanes gain 25% range through the last whole flight tick', () => {
    for (const rank of [1, 2, 3]) {
      const mask = fam(HYDRA, rank);
      const world = makeWorld(mask);
      const volley = nextVolley(world, FIRE | FOCUS);
      const lanes = flanks(volley);
      expect(lanes).toHaveLength(4);
      for (const shot of lanes) expect(shot).toMatchObject({ rangeFx: 73_600, maxAgeTicks: 32 });
      const lane = lanes[0]!;
      step(world, 0, 0, 31);
      expect(lane.active).toBe(true);
      expect(lane.originY - lane.y).toBeGreaterThan(287 * PX);
      const geo = { cx: world.players[0].x, cy: lane.originY, tx: lane.x, ty: lane.y, tr: PX };
      const expected = FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, mask, geo, true);
      expect(expected).toBeGreaterThan(FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, 0, geo, true));
      expect(FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, mask, geo, true, 2, lane.anchorPulseInterval)).toBe(expected);
    }
  });

  it('Hydra Steering: strafing right leans the unfocused flanks left (−20°), strafing left leans them right; Focus cancels it', () => {
    const steer = fam(HYDRA, 1);
    const still = flankAngles(steer, FIRE);
    expect(flankAngles(steer, FIRE | RIGHT)).toEqual(still.map((a) => (a - 57) & 1023));
    expect(flankAngles(steer, FIRE | LEFT)).toEqual(still.map((a) => (a + 57) & 1023));
    expect(flankAngles(steer, FIRE | RIGHT | FOCUS)).toEqual(still);
  });

  it('Hydra Steering: the sweep arc is 50% wider (+47 Ang), focused or not, unless Dragon fuses the lanes', () => {
    const world = makeWorld(fam(HYDRA, 1));
    const p = world.players[0];
    const volley = freshVolley();
    FLAMER_BEHAVIOR.planVolley(REG, p, TIER6, volley);
    expect(volley.sweepArcBonusAng).toBe(47);
    // Over a full 90-tick sweep the flanks reach 147 Ang (bare 100).
    let widest = 0;
    for (let t = 0; t < 30; t++) for (const s of flanks(nextVolley(world, FIRE))) widest = Math.max(widest, Math.abs(((s.angleAng - 768 + 512) & 1023) - 512));
    expect(widest).toBeGreaterThan(130);
    p.focused = true;
    FLAMER_BEHAVIOR.planVolley(REG, p, TIER6, volley);
    expect(volley.sweepArcBonusAng).toBe(47);
    p.upgradeMask = fam(HYDRA, 1) | fam(DRAGON, 1);
    FLAMER_BEHAVIOR.planVolley(REG, p, TIER6, volley);
    expect(volley.sweepArcBonusAng).toBe(0);
  });

  it('Hydra Steering: a still plane keeps full flank damage (v4: no −20%); only Whirls has a speed-dependent boss bonus', () => {
    const mask = fam(HYDRA, 1);
    expect([floorOf(mask), peakOf(mask)]).toEqual([10_500, 10_500]);
    const world = makeWorld(mask);
    step(world, FIRE, 0, 20);
    expect(world.players[0].stillTicks).toBeGreaterThan(12);
    const still = nextVolley(world, FIRE);
    expect(still.map((s) => stageAndBoss(world, s))).toEqual(still.map(() => ({ stage: 1_000, boss: 1_000 })));
    expect(still.every((s) => s.conditionBps === 0)).toBe(true);
    step(world, FIRE | RIGHT, 0, 20);
    const moving = nextVolley(world, FIRE | RIGHT);
    expect(flanks(moving).every((s) => stageAndBoss(world, s).stage === 1_000)).toBe(true);
    expect(moving.every((s) => s.conditionBps === 0)).toBe(true);
    world.players[0].upgradeMask = fam(HYDRA, 3);
    const whirls = nextVolley(world, FIRE | RIGHT);
    // Full strafe speed (the eased velocity settles within 0.5% of the plane speed).
    expect(whirls.every((s) => s.conditionBps >= 9_900)).toBe(true);
  });

  it('Wide Wings: the sweep arc widens with speed (+57 Ang at full speed on top of Steering, none at rest)', () => {
    const world = makeWorld(fam(HYDRA, 2));
    const p = world.players[0];
    const volley = freshVolley();
    step(world, RIGHT, 0, 30);
    FLAMER_BEHAVIOR.planVolley(REG, p, TIER6, volley);
    expect(volley.sweepArcBonusAng).toBe(47 + 57);
    step(world, 0, 0, 40);
    FLAMER_BEHAVIOR.planVolley(REG, p, TIER6, volley);
    expect(volley.sweepArcBonusAng).toBe(47);
  });

  it('Wide Wings: the flank roots leave a 90-tick trail that burns air and ground units (not without the card)', () => {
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
        pin(air, 100, 306);
        pin(ground, 102, 306);
      }
      return { air, ground };
    };
    const live = run(fam(HYDRA, 2));
    expect(live.air.burnTicks).toBeGreaterThan(0);
    expect(live.air.burnPilot).toBe(0);
    expect(live.air.burnDpsSub).toBe(12_000);
    expect(live.ground.burnTicks).toBeGreaterThan(0);
    const without = run(fam(HYDRA, 1));
    expect([without.air.burnTicks, without.ground.burnTicks]).toEqual([0, 0]);
  });

  it('O01-2: Wide Wings trail samples frozen position during hit-stop on tick % 30 === 0 so no 90-tick-old point lingers', () => {
    const world = makeWorld(fam(HYDRA, 2));
    const p = world.players[0];
    p.x = p.prevX = fxFromInt(40);
    p.y = p.prevY = fxFromInt(300);
    // Walk ticks 0..89 moving right so slot 0 (tick 0), slot 1 (tick 30), slot 2 (tick 60) are populated.
    step(world, RIGHT, 0, 90);
    expect(world.tick).toBe(90);
    const staleSlot0 = p.overhaulRegs[5]!;
    expect(staleSlot0).toBeGreaterThan(0);
    const frozenXPx = p.x >> 8;
    expect(frozenXPx).toBeGreaterThan(100);

    // Hit-stop covers tick 90 (tick % 30 === 0): stepWorld's hit-stop branch refreshes slot 0 to the frozen position.
    world.hitStopTicks = 2;
    step(world, RIGHT, 0, 1); // tick 90 -> 91 (hit-stop)
    expect(p.overhaulRegs[5]).not.toBe(staleSlot0);
    const refreshedSlot0 = p.overhaulRegs[5]!;
    sampleWideWingsTrailDuringHitStop(world); // tick 91 (% 30 !== 0) is a no-op
    expect(p.overhaulRegs[5]).toBe(refreshedSlot0);
    step(world, RIGHT, 0, 1); // tick 91 -> 92 (hit-stop ends)

    // Enemy sitting at the stale tick-0 coordinate (40, 300) is NOT burned by a bogus segment back to tick 0.
    const atStaleOrigin = placeEnemy(world, 40, 300, 'air');
    step(world, 0, 0, 4); // includes a TRAIL_BURN_EVERY (tick % 4 === 0) check
    expect(atStaleOrigin.burnTicks).toBe(0);

    // Non-Wide-Wings and non-Alive pilots are untouched.
    const noWings = makeWorld(fam(HYDRA, 1));
    noWings.tick = 90;
    sampleWideWingsTrailDuringHitStop(noWings);
    expect(noWings.players[0].overhaulRegs[5]).toBe(0);
    const downed = makeWorld(fam(HYDRA, 2));
    downed.players[0].status = 'DownedBeacon';
    downed.tick = 90;
    sampleWideWingsTrailDuringHitStop(downed);
    expect(downed.players[0].overhaulRegs[5]).toBe(0);
  });

  it('Fire-Ring Whirls: six ordnance-cutting fireballs ring the plane at rest and stream behind it as a wake while it moves', () => {
    const world = makeWorld(fam(HYDRA, 3));
    const p = world.players[0];
    step(world, FIRE, 0, 70);
    const orbiters = (): V07ShotSlotView[] =>
      (world.pools.playerShots as V07ShotSlotView[]).filter((s) => s.active && s.pilot === 0 && s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
    expect(orbiters()).toHaveLength(6);
    expect(orbiters().every(s => s.orbitRadiusFx === 48 * PX)).toBe(true);
    expect(orbiters().every((s) => s.ordnanceBreaker && s.isShrapnel)).toBe(true);
    expect(orbiters().every((s) => s.damageSub === Math.trunc((TIER6_VOLLEY * 4_000) / 10_000))).toBe(true);
    const meanX = (): number => orbiters().reduce((sum, s) => sum + s.x, 0) / orbiters().length;
    expect(Math.abs(meanX() - p.x)).toBeLessThan(3 * PX);
    step(world, FIRE | RIGHT, 0, 20);
    expect(p.x - meanX(), 'the ring trails the plane').toBeGreaterThan(20 * PX);
    p.overhaulRegs[2] = packVel(MOVE_SPEED_FX, 0);
    FLAMER_BEHAVIOR.stepOrbiters(getLiveOverhaulContext(world, REG), p);
    for (const s of orbiters()) {
      expect(Math.round(Math.hypot(s.x - p.x + 32 * PX, s.y - p.y) / PX)).toBe(36);
    }
    // A missile in the ring's path is cut.
    step(world, FIRE, 0, 40);
    const m = placeMissile(world, (p.x >> 8) + 48, p.y >> 8);
    step(world, FIRE, 0, 40);
    expect(m.active).toBe(false);
  });

  it('Fire-Ring Whirls: in the moving wake every fireball contact hits twice (heavy wake); the forward core keeps full damage (v4)', () => {
    const contact = (moving: boolean): number => {
      const world = makeWorld(fam(HYDRA, 3));
      const p = world.players[0];
      step(world, FIRE, 0, 70);
      const big = placeEnemy(world, 135, 300, 'air', 50_000_000, 75);
      p.overhaulRegs[2] = moving ? packVel(MOVE_SPEED_FX, 0) : 0;
      FLAMER_BEHAVIOR.stepOrbiters(getLiveOverhaulContext(world, REG), p);
      return big.maxHpSub - big.hpSub;
    };
    const orb = Math.trunc((TIER6_VOLLEY * 4_000) / 10_000);
    expect(contact(false)).toBe(6 * orb);
    expect(contact(true)).toBe(12 * orb);
    const world = makeWorld(fam(HYDRA, 3));
    step(world, FIRE | RIGHT, 0, 20);
    const v = nextVolley(world, FIRE | RIGHT);
    expect(cores(v).map((s) => stageAndBoss(world, s))).toEqual([
      { stage: 1_000, boss: 1_000 },
      { stage: 1_000, boss: 1_000 },
    ]);
    // Steering 200 → 400, Wings 0 → 300, Whirls 1,000 → 1,200.
    const mask = fam(HYDRA, 3);
    expect([floorOf(mask), peakOf(mask)]).toEqual([12_000, 12_200]);
  });

  it('Fire-Ring Whirls: movement fires one stage-only ember every 24 ticks through boss parts', () => {
    for (const layer of ['air', 'ground'] as const) {
      const world = makeWorld(fam(HYDRA, 3) | fam(NOVA, 2));
      const embers = () => world.pools.playerShots.filter(s => s.active && s.genDepth === 1 && s.shotBehavior === SHOT_BEHAVIOR.STANDARD);
      step(world, 0, 0, 25);
      expect(embers()).toHaveLength(0);
      step(world, RIGHT, 0, 23);
      expect(embers()).toHaveLength(0);
      step(world, RIGHT);
      expect(embers()).toHaveLength(1);
      const ember = embers()[0]!;
      expect(ember).toMatchObject({ isShrapnel: true, spawnedTick: 48, vx: 0, vy: -12 * PX, damageSub: Math.trunc(TIER6_VOLLEY * 0.6) });
      const x = Math.round(ember.x / PX);
      const part = placeBossPart(world, x, 210);
      const target = placeEnemy(world, x, 150, layer);
      step(world, LEFT, 0, 23);
      expect(part.hpSub).toBe(part.maxHpSub);
      expect(target.maxHpSub - target.hpSub).toBe(ember.damageSub);
      expect(target.lastHitSource).toBe('splash');
      step(world, LEFT);
      expect(embers().map(s => s.spawnedTick)).toEqual([72]);
    }
  });

  it('Fire-Ring Whirls rearm after 15 ticks', () => {
    const world = makeWorld(fam(HYDRA, 3));
    step(world, 0);
    const ctx = getLiveOverhaulContext(world, REG);
    const orb = world.pools.playerShots.find(s => s.active && s.shotBehavior === SHOT_BEHAVIOR.ORBIT)!;
    const enemy = placeEnemy(world, 135, 300, 'air', 1_000_000, 50);
    orb.ageTicks = 0;
    for (let i = 0; i < 15; i++) FLAMER_BEHAVIOR.stepOrbiters(ctx, world.players[0]);
    expect(enemy.maxHpSub - enemy.hpSub).toBe(orb.damageSub);
    FLAMER_BEHAVIOR.stepOrbiters(ctx, world.players[0]);
    expect(enemy.maxHpSub - enemy.hpSub).toBe(2 * orb.damageSub);
  });

  it('Fire-Ring Whirls: flanks a focused Dragon Core fuses forward keep their full +40% (v4: no −30% on fused lanes)', () => {
    // Lv 6 volley stage damage weighted by each lane's real `damageSub`, relative to the same fused volley without the ring.
    const volleyStage = (mask: number): number => {
      const world = makeWorld(mask);
      const v = nextVolley(world, FIRE | FOCUS);
      expect(flanks(v).length).toBeGreaterThan(0);
      for (const s of v) expect(stageAndBoss(world, s).boss).toBe(1_000);
      return v.reduce((sum, s) => sum + s.damageSub * stageAndBoss(world, s).stage, 0);
    };
    const ring = fam(DRAGON, 1) | fam(HYDRA, 3);
    const world = makeWorld(ring);
    for (const s of nextVolley(world, FIRE | FOCUS)) expect(stageAndBoss(world, s).stage).toBe(1_400);
    expect(volleyStage(ring) / volleyStage(fam(DRAGON, 1))).toBeCloseTo(1, 6);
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
  it('White-Hot: for 360 ticks after a bomb the flames sweep wider, pierce +1 and cut ordnance', () => {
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
    // Full sweep: over a 90-tick sweep the flanks reach past the bare 100 Ang.
    let widest = 0;
    for (let t = 0; t < 30; t++) for (const s of flanks(nextVolley(world, FIRE))) widest = Math.max(widest, Math.abs(((s.angleAng - 768 + 512) & 1023) - 512));
    expect(widest).toBeGreaterThan(130);
    while (world.tick < bombTick + 360) step(world, FIRE);
    expect(flanks(nextVolley(world, FIRE)).every((s) => s.radiusFx === FLANK_BASE_RADIUS && !s.ordnanceBreaker)).toBe(true);
    // Without the card a bomb changes nothing.
    const plain = makeWorld(fam(HYDRA, 1));
    bombNow(plain);
    expect(plain.players[0].overhaulRegs[3]).toBe(0);
  });

  it('White-Hot: +50% on stage enemies inside the window, full damage outside it (v4: no −10%); its boss bonus is unconditional', () => {
    const mask = fam(NOVA, 1);
    expect([floorOf(mask), peakOf(mask)]).toEqual([10_500, 10_500]);
    const world = makeWorld(mask);
    const cold = nextVolley(world, FIRE);
    expect(cold.every((s) => s.conditionBps === 0)).toBe(true);
    expect(cold.map((s) => stageAndBoss(world, s))).toEqual(cold.map(() => ({ stage: 1_000, boss: 1_000 })));
    bombNow(world);
    const hot = nextVolley(world, FIRE);
    expect(hot.every((s) => s.conditionBps === 0)).toBe(true);
    expect(stageAndBoss(world, hot[0]!)).toEqual({ stage: 1_500, boss: 1_000 });
  });

  it('Recycler: all lanes on a boss earn 30,000 fragments per second, including during White-Hot', () => {
    for (const tier of REG.weapons.wpn_flamer.tiers) {
      const world = makeWorld(fam(DRAGON, 1) | fam(NOVA, 2));
      const p = world.players[0];
      p.weaponLevel = tier.level;
      p.bombs = p.bombFragmentGauge = p.shieldCharges = 0;
      const boss = placeBossPart(world, 135, 240);
      const runSecond = () => {
        for (let t = 0; t < 60; t++) {
          step(world, FIRE | FOCUS);
          pin(boss, 135, 240);
        }
      };
      runSecond();
      const start = p.bombFragmentGauge;
      runSecond();
      expect(p.bombFragmentGauge - start).toBe(30_000);
      FLAMER_BEHAVIOR.onBomb(getLiveOverhaulContext(world, REG), p, p.x, p.y);
      runSecond();
      expect(p.bombFragmentGauge - start).toBe(60_000);
      expect(p.overhaulRegs[4]).toBe(0);
    }
  });

  it('Recycler: ignores secondary hits, full bays and downed pilots, and respects Split Charges', () => {
    const world = makeWorld(fam(NOVA, 2));
    const p = world.players[0];
    const ctx = getLiveOverhaulContext(world, REG);
    const shot = nextVolley(world, FIRE)[0]!;
    const boss = placeBossPart(world, 135, 100);
    const hit = () => FLAMER_BEHAVIOR.onShotHit(ctx, p, shot, boss, 1);
    p.bombFragmentGauge = 0;
    p.bombs = p.combatStats.maxBombs;
    hit();
    p.bombs = 0;
    p.status = 'PendingDeathbomb';
    hit();
    p.status = 'Alive';
    shot.genDepth = 1;
    shot.isShrapnel = true;
    hit();
    FLAMER_BEHAVIOR.onBomb(ctx, p, p.x, p.y);
    FLAMER_BEHAVIOR.onShotKill(ctx, p, shot, placeEnemy(world, 100, 100), 1);
    expect(p.bombFragmentGauge).toBe(0);
    expect(p.overhaulRegs[4]).toBe(0);
    shot.genDepth = 0;
    shot.isShrapnel = false;
    installPilotModules(p, ['sys_warhead_split_charges'], REG);
    p.bombs = p.combatStats.maxBombs;
    p.bombFragmentGauge = GAUGE_FULL - 250;
    hit();
    expect(p.bombs).toBe(p.combatStats.maxBombs + 1);
    expect(p.bombFragmentGauge).toBe(0);
  });

  it('Recycler: primary kills during White-Hot pay 7.5% of a bomb each (3×), one bomb back per window at most', () => {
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
    expect(p.bombFragmentGauge).toBe(45_000);
    for (let k = 0; k < 40; k++) FLAMER_BEHAVIOR.onShotKill(ctx, p, shot, e, 0);
    expect(p.bombs).toBe(1);
    expect(p.bombFragmentGauge).toBe(0);
    expect(p.overhaulRegs[4]).toBe(GAUGE_FULL);
    // A new bomb opens a new window.
    FLAMER_BEHAVIOR.onBomb(ctx, p, p.x, p.y - 60 * PX);
    FLAMER_BEHAVIOR.onShotKill(ctx, p, shot, e, 0);
    expect(p.bombFragmentGauge).toBe(45_000);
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

  const extSpan = 2 ** 40;

  it('Solar Flare: a full 720-tick window of boss hits cannot refund a whole bomb or change the packed counters', () => {
    const { world, p } = solarWorld(fam(NOVA, 3) | fam(DRAGON, 1));
    p.bombs = p.bombFragmentGauge = p.shieldCharges = 0;
    for (let i = 0; i < 8; i++) extendSolarFlare(p, world.tick, true);
    const boss = placeBossPart(world, 220, 270);
    for (let t = 0; t < 1_220; t++) {
      step(world, FIRE | FOCUS);
      pin(boss, 220, 270);
      if (t === 719) {
        expect(p.bombs).toBe(0);
        expect(p.bombFragmentGauge).toBeGreaterThan(350_000);
        expect(p.bombFragmentGauge).toBeLessThanOrEqual(360_000);
      }
    }
    expect(p.bombs).toBe(1);
    expect(p.overhaulRegs[3]).toBe(720);
    expect(p.overhaulRegs[4]).toBe(240 * extSpan);
    expect(p.overhaulRegs[4]).toBeLessThan(2 ** 48);
  });

  it('Solar Flare extends White-Hot once per credited kill or part break, up to 720 ticks from the bomb', () => {
    const { world, p } = solarWorld(fam(NOVA, 3));
    const ctx = getLiveOverhaulContext(world, REG);
    const kill = (part: boolean, pilot: 0 | 1 = 0) => {
      const e = part ? placeBossPart(world, 120, 100) : placeEnemy(world, 120, 100);
      e.lastHitPilot = pilot;
      e.lastHitSource = 'shot';
      e.hpSub = 0;
      stepPlayerDamageAndKills(world, REG, ctx);
    };
    const expiry = world.tick + 720;
    p.overhaulRegs[4] = GAUGE_FULL;
    kill(false);
    expect(p.overhaulRegs[3]).toBe(world.tick + 495);
    kill(true);
    expect(p.overhaulRegs[3]).toBe(world.tick + 555);
    kill(false, 1);
    expect(p.overhaulRegs[3]).toBe(world.tick + 555);
    for (let i = 0; i < 6; i++) {
      world.tick += 30;
      kill(true);
    }
    expect(p.overhaulRegs[3]).toBe(expiry);
    expect(p.overhaulRegs[4]).toBe(GAUGE_FULL + 240 * extSpan);
    world.tick = expiry;
    kill(false);
    expect(p.overhaulRegs[3]).toBe(expiry);
  });

  it('Solar Flare stops chaining kills after 240 extra ticks and a fresh bomb restores the full allowance', () => {
    const { world, p } = solarWorld(fam(NOVA, 3));
    for (let bomb = 0; bomb < 2; bomb++) {
      const start = world.tick;
      if (bomb > 0) FLAMER_BEHAVIOR.onBomb(getLiveOverhaulContext(world, REG), p, p.x, p.y);
      expect(p.overhaulRegs[3]).toBe(start + 480);
      expect(p.overhaulRegs[4]).toBe(0);
      for (let i = 1; i <= 72; i++) {
        world.tick += 10;
        extendSolarFlare(p, world.tick, false);
        expect(p.overhaulRegs[3]).toBe(start + 480 + Math.min(240, i * 15));
      }
      expect(p.overhaulRegs[4]).toBe(240 * extSpan);
    }
  });

  it('N14-5: recasting a Solar Flare bomb during an extended White-Hot window never truncates remaining duration', () => {
    const { world, p } = solarWorld(fam(NOVA, 3));
    const ctx = getLiveOverhaulContext(world, REG);
    expect(p.overhaulRegs[3]).toBe(480);
    // Extend to full 720 ticks via 4 part breaks at tick 10.
    world.tick = 10;
    for (let i = 0; i < 4; i++) extendSolarFlare(p, world.tick, true);
    expect(p.overhaulRegs[3]).toBe(720);

    // Recast bomb early at tick 20 (20 + 480 = 500 < 720): White-Hot keeps 720 instead of truncating by 220 ticks!
    world.tick = 20;
    FLAMER_BEHAVIOR.onBomb(ctx, p, p.x, p.y);
    expect(p.overhaulRegs[3]).toBe(720);

    // Recast later at tick 400 (400 + 480 = 880 > 720): extends cleanly to 880.
    world.tick = 400;
    FLAMER_BEHAVIOR.onBomb(ctx, p, p.x, p.y);
    expect(p.overhaulRegs[3]).toBe(880);
  });

  it('Solar Flare, Recycler and Dragon Breath preserve each other’s packed counters', () => {
    const { world, p } = solarWorld(fam(NOVA, 3) | fam(DRAGON, 3));
    const shot = nextVolley(world, FIRE)[0]!;
    const enemy = placeEnemy(world, 135, 100);
    const ctx = getLiveOverhaulContext(world, REG);
    const packed = (paid: number, bank: number, charge: number, used: number) =>
      paid + bank * 2 ** 20 + charge * 2 ** 30 + used * extSpan;
    expect(Number.isSafeInteger(packed(2 ** 20 - 1, 1023, 1023, 240))).toBe(true);
    step(world, FOCUS, 0, 7);
    step(world, 0);
    step(world, FOCUS, 0, 3);
    FLAMER_BEHAVIOR.onShotKill(ctx, p, shot, enemy, 0);
    extendSolarFlare(p, world.tick, true);
    expect(p.overhaulRegs[4]).toBe(packed(45_000, 7, 10, 60));
    FLAMER_BEHAVIOR.onShotKill(ctx, p, shot, enemy, 0);
    expect(p.overhaulRegs[4]).toBe(packed(90_000, 7, 10, 60));
    step(world, FOCUS);
    step(world, 0);
    expect(p.overhaulRegs[4]).toBe(packed(90_000, 11, 11, 60));
    FLAMER_BEHAVIOR.onBomb(ctx, p, p.x, p.y);
    expect(p.overhaulRegs[4]).toBe(packed(0, 11, 11, 0));
  });

  it('Solar Flare: a bomb plants a 240-tick solar anchor at its centre that pulls pickups, and White-Hot lasts 480 ticks', () => {
    const { world, p } = solarWorld(fam(NOVA, 3));
    expect(p.overhaulRegs[3]).toBe(world.tick + 480);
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

  it("Solar Flare (co-op): the partner's shots that cross the anchor deal +50% to stage enemies, never to boss parts", () => {
    const run = (mask: number, boss: boolean): number => {
      const { world } = solarWorld(mask);
      const e = boss ? placeBossPart(world, 60, 110) : placeEnemy(world, 60, 110, 'air', 50_000_000, 10);
      for (let t = 0; t < 60; t++) {
        step(world, 0, FIRE);
        pin(e, 60, 110);
        e.active = true;
      }
      return e.maxHpSub - e.hpSub;
    };
    const lit = run(fam(NOVA, 3), false);
    const plain = run(0, false);
    expect(plain).toBeGreaterThan(0);
    expect(lit / plain).toBeGreaterThan(1.4);
    expect(lit / plain).toBeLessThan(1.6);
    expect(run(fam(NOVA, 3), true)).toBe(run(0, true));
  });

  it.each([
    { shutterOpen: false, pierce: 1, front: 0, rear: 0 },
    { shutterOpen: true, pierce: 0, front: 1_500, rear: 0 },
    { shutterOpen: true, pierce: 1, front: 1_500, rear: 1_500 },
  ])('Solar Flare resolves the partner bonus through combat (shutterOpen=$shutterOpen, pierce=$pierce)', ({ shutterOpen, pierce, front, rear }) => {
    const { world, p } = solarWorld(fam(NOVA, 3));
    const shot = world.pools.playerShots[allocPlayerShot(world)]!;
    shot.pilot = 1;
    shot.weaponId = 'wpn_spread';
    shot.prevX = shot.x = 60 * PX;
    shot.originY = shot.prevY = 215 * PX;
    shot.y = 185 * PX;
    shot.damageSub = 1_000;
    shot.pierceRemaining = pierce;
    const first = placeEnemy(world, 60, 210);
    first.shutterOpen = shutterOpen;
    const second = placeEnemy(world, 60, 190);
    const ctx = getLiveOverhaulContext(world, REG);
    FLAMER_BEHAVIOR.stepPilot(ctx, p);
    stepPlayerDamageAndKills(world, REG, ctx);
    expect(first.maxHpSub - first.hpSub).toBe(front);
    expect(second.maxHpSub - second.hpSub).toBe(rear);
  });

  it('Solar Flare: a partner shot counts as through the sun only once its real per-tick motion entered it (not its origin chord)', () => {
    // Sun at (60, 200), 40 px. Each case hand-moves one partner pellet a tick and lets it touch a stage enemy there.
    const touch = (moves: readonly (readonly [number, number, number, number])[], originPx: readonly [number, number]): number => {
      const { world, p } = solarWorld(fam(NOVA, 3));
      const shot = world.pools.playerShots[allocPlayerShot(world)]! as V07ShotSlotView;
      shot.active = true;
      shot.pilot = 1;
      shot.weaponId = 'wpn_spread';
      shot.weaponLevel = 6;
      shot.shotBehavior = SHOT_BEHAVIOR.STANDARD;
      shot.originX = fxFromInt(originPx[0]);
      shot.originY = fxFromInt(originPx[1]);
      shot.radiusFx = 2 * PX;
      shot.damageSub = 1_000;
      shot.maxAgeTicks = 100;
      let dealt = 0;
      for (const [x0, y0, x1, y1] of moves) {
        shot.prevX = fxFromInt(x0);
        shot.prevY = fxFromInt(y0);
        shot.x = fxFromInt(x1);
        shot.y = fxFromInt(y1);
        const e = placeEnemy(world, x1, y1, 'air', 50_000_000, 10);
        const ctx = getLiveOverhaulContext(world, REG);
        FLAMER_BEHAVIOR.stepPilot(ctx, p);
        dealt += FLAMER_BEHAVIOR.partnerHitDamageSub!(ctx, p, shot, e, shot.damageSub) - shot.damageSub;
        e.active = false;
      }
      return dealt;
    };
    // A bounced pellet: its origin → now chord spans the disc, but it never flew through it.
    expect(touch([[110, 150, 112, 146]], [20, 260])).toBe(0);
    // Flown through: the crossing tick stamps the shot and the bonus follows it to a target beyond the sun.
    expect(touch([[60, 215, 60, 205], [60, 108, 60, 100]], [60, 330])).toBe(2 * 500);
    // Never through the disc at all.
    expect(touch([[150, 215, 150, 205], [150, 108, 150, 100]], [150, 330])).toBe(0);
  });

  it('Solar Flare: the boss condition is White-Hot (floor 1.15×, peak 1.44× for the family); outside White-Hot the flames keep full damage', () => {
    const mask = fam(NOVA, 3);
    expect([floorOf(mask), peakOf(mask)]).toEqual([11_500, 14_400]);
    const world = makeWorld(mask);
    const cold = nextVolley(world, FIRE);
    expect(cold.map((s) => stageAndBoss(world, s).stage).every((d) => d === 1_000)).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Boss band & determinism                                             */
/* ------------------------------------------------------------------ */

/** Every legal 5-pick end build (<= 1 Capstone) reachable through the deterministic Refit offers. */
function legalEndBuilds(): readonly number[] {
  const out = new Set<number>();
  const recurse = (mask: number, left: number): void => {
    if (left === 0) {
      out.add(mask);
      return;
    }
    for (let family = 0; family < 3; family++) {
      const card = nextUpgradeInFamily('wpn_flamer', family, mask);
      if (card === null) continue;
      if (card.isCapstone && capstoneCount(mask) >= 1) continue;
      recurse(mask | (1 << card.bit), left - 1);
    }
  };
  recurse(0, 5);
  return [...out].sort((a, b) => a - b);
}

/** Runs `measure` with every Fire Shark boss hit forced to `conditionBps` (`null` = the live hook). */
function withCondition<T>(conditionBps: number | null, measure: () => T): T {
  if (conditionBps === null) return measure();
  const own = FLAMER_BEHAVIOR.bossConditionBps!;
  FLAMER_BEHAVIOR.bossConditionBps = () => conditionBps;
  try {
    return measure();
  } finally {
    FLAMER_BEHAVIOR.bossConditionBps = own;
  }
}

function bossDamage(mask: number, distPx: number, focused: boolean, conditionBps: number | null = 10_000): number {
  return withCondition(conditionBps, () => {
    const world = makeWorld(mask);
    const p = world.players[0];
    const px = p.x;
    const py = p.y;
    const part = placeBossPart(world, 135, 300 - distPx);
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
  });
}

describe('Fire Shark boss band (D-076) and determinism', () => {
  it('the boss expectation models geometry only: fused Dragon lanes, Dragon Breath width and Hydra’s wider arc', () => {
    const geo = { cx: fxFromInt(135), cy: fxFromInt(300), tx: fxFromInt(135), ty: fxFromInt(200), tr: fxFromInt(20) };
    const e = (mask: number, focused: boolean): number => FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, mask, geo, focused);
    const bare = e(0, false);
    expect(e(0, true)).toBe(bare);
    for (const mask of [fam(NOVA, 3), fam(NOVA, 2) | fam(DRAGON, 2), fam(DRAGON, 3)]) expect(e(mask, false)).toBe(bare);
    // Hydra's 50% wider arc keeps the flanks off a centred target longer.
    expect(e(fam(HYDRA, 1), false)).toBeLessThan(bare);
    expect(e(fam(HYDRA, 3), true)).toBe(e(fam(HYDRA, 1), false));
    const fused = e(fam(DRAGON, 1), true);
    expect(fused).toBeGreaterThan(bare);
    // Dragon Lance's close band is a boss condition, not geometry.
    expect(e(fam(DRAGON, 2), true)).toBe(fused);
    expect(e(fam(DRAGON, 2) | fam(HYDRA, 2), true)).toBe(fused);
  });

  it('declares every legal end build inside [1.00×, 1.60×] at floor and peak (v4: no card weaker than the plain weapon)', () => {
    const builds = legalEndBuilds();
    expect(builds).toHaveLength(12);
    const floors = builds.map(floorOf);
    const peaks = builds.map(peakOf);
    for (const v of [...floors, ...peaks]) {
      expect(v).toBeGreaterThanOrEqual(Math.max(10_000, OVERHAUL_BOSS_BAND_MIN_BPS));
      expect(v).toBeLessThanOrEqual(OVERHAUL_BOSS_BAND_MAX_BPS);
    }
    // Each pick contributes at least five percentage points.
    for (let family = 0; family < 3; family++) {
      for (let rank = 1; rank <= 3; rank++) expect(cardBossFloorDeltaBps(REG, 'wpn_flamer', family, rank), `${family}/${rank}`).toBeGreaterThanOrEqual(500);
    }
    expect([Math.min(...floors), Math.max(...floors)]).toEqual([12_500, 13_000]);
    expect(Math.max(...peaks)).toBe(15_900);
    const capPeaks = (family: number): number[] => builds.filter((m) => (m & (1 << (family * 3 + 2))) !== 0).map(peakOf);
    expect([Math.min(...capPeaks(DRAGON)), Math.max(...capPeaks(DRAGON))]).toEqual([15_800, 15_800]);
    expect([Math.min(...capPeaks(NOVA)), Math.max(...capPeaks(NOVA))]).toEqual([15_400, 15_900]);
    expect([Math.min(...capPeaks(HYDRA)), Math.max(...capPeaks(HYDRA))]).toEqual([13_200, 13_700]);
  });

  it('no card lowers the plain weapon on stage enemies: every primary of every legal end build hits ≥ 1.00×, still or moving, focused or not', () => {
    for (const mask of legalEndBuilds()) {
      for (const input of [FIRE, FIRE | RIGHT, FIRE | FOCUS, FIRE | FOCUS | LEFT]) {
        const world = makeWorld(mask);
        step(world, input, 0, 20);
        for (const s of nextVolley(world, input)) {
          s.y = s.originY - 130 * PX;
          expect(stageAndBoss(world, s).stage, `0b${mask.toString(2)} input ${input}`).toBeGreaterThanOrEqual(1_000);
        }
      }
    }
  }, 30_000);

  // D-076 convergence raises a focused Dragon's reference to 70% of a full volley at range.
  function bossReference(mask: number, dist: number, focused: boolean, bare: number): number {
    if (!focused || (mask & fam(DRAGON, 1)) === 0) return bare;
    const geo = { cx: 135 * PX, cy: 300 * PX, tx: 135 * PX, ty: (300 - dist) * PX, tr: 20 * PX };
    const plain = FLAMER_BEHAVIOR.bossVolleyExpectation(REG, TIER6, 6, 0, geo, false);
    return bare * Math.max(1, (TIER6_VOLLEY * 7_000) / plain);
  }

  it('every legal end build realizes ≈ its calibrated boss DPS at floor and peak, focused and unfocused, at 60 / 140 px', () => {
    for (const focused of [false, true]) {
      for (const dist of [60, 140]) {
        const bare = bossDamage(0, dist, focused);
        const closeBare = dist === 60 ? bare : bossDamage(0, 60, focused);
        for (const mask of legalEndBuilds()) {
          for (const [state, c, target] of [
            ['floor', 0, floorOf(mask)],
            ['peak', 10_000, peakOf(mask)],
          ] as const) {
            const damage = bossDamage(mask, dist, focused, c);
            const ratio = damage / bossReference(mask, dist, focused, bare);
            const upperRatio = damage / (focused && (mask & 1) !== 0 ? closeBare : bare);
            const label = `0b${mask.toString(2).padStart(9, '0')} ${focused ? 'FOCUS' : 'free'} @${dist}px ${state}`;
            expect(damage / bare, label).toBeGreaterThanOrEqual(1);
            expect(upperRatio, label).toBeLessThanOrEqual(1.6);
            expect(Math.abs(ratio - target / 10_000), `${label} ${ratio.toFixed(4)} vs ${target}`).toBeLessThan(0.03);
          }
        }
      }
    }
  }, 60_000);

  it('a live Dragon Breath hold lands between its floor and peak (surges 60% of a long hold); a still Hydra sits on its floor', () => {
    const dragon = fam(DRAGON, 3) | fam(HYDRA, 2);
    for (const dist of [60, 140]) {
      const bare = bossDamage(0, dist, true);
      const ratio = bossDamage(dragon, dist, true, null) / bossReference(dragon, dist, true, bare);
      // Focused, still: Core always, Lance (a 20 px part 140 px out is struck ~115 px from the muzzle), the surge 60%
      // of the window, Hydra at rest.
      const expected = (floorOf(dragon) + 400 + 100 + 0.6 * 2_800) / 10_000;
      expect(Math.abs(ratio - expected), `@${dist}px ${ratio.toFixed(4)} vs ${expected}`).toBeLessThan(0.03);
    }
    const hydra = fam(HYDRA, 3) | fam(NOVA, 2);
    const still = bossDamage(hydra, 60, false, null) / bossDamage(0, 60, false);
    expect(Math.abs(still - floorOf(hydra) / 10_000)).toBeLessThan(0.025);
  }, 30_000);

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

/* ------------------------------------------------------------------ */
/* W10d council cells: off-axis parts, White-Hot sweeps, motion        */
/* ------------------------------------------------------------------ */

/** Every legal mask (contiguous ranks, ≤ 5 cards, ≤ 1 Capstone), the end builds and every prefix of them. */
function legalMasks(): readonly number[] {
  const out: number[] = [];
  for (let a = 0; a <= 3; a++) {
    for (let b = 0; b <= 3; b++) {
      for (let c = 0; c <= 3; c++) {
        if (a + b + c > 5 || (a === 3 ? 1 : 0) + (b === 3 ? 1 : 0) + (c === 3 ? 1 : 0) > 1) continue;
        out.push(fam(DRAGON, a) | fam(HYDRA, b) | fam(NOVA, c));
      }
    }
  }
  return out.sort((x, y) => x - y);
}

interface LiveCell {
  level: 1 | 6;
  aheadPx: number;
  offPx: number;
  focused: boolean;
  /** A real bomb on the first tick: White-Hot (NOVA builds) is live through the whole window. */
  bomb: boolean;
  /**
   * Held strafe (`RIGHT` / `LEFT`) at one column: the plane flies its full strafe each tick and is shifted back after it
   * (its eased velocity keeps the real delta), so Hydra's lean and Wide Wings' speed arc run at full while the part
   * geometry stays fixed. A plane that really crosses the screen ties its column to the sweep phase: over a few
   * thousand ticks that samples the lattice unevenly (±2–4% either way), which is noise, not the boss model.
   */
  strafe: 0 | typeof RIGHT | typeof LEFT;
  /**
   * Floor for this cell (default 1.00×). Lower only where the plain plane barely touches the part (≤ 1 volley in 15):
   * each card hit then carries 1/11 of a lane and the integer per-hit scale truncates ~4% of it.
   */
  minRatio?: number;
}

/**
 * Whole sweep cycles only (cd 3 × period 90 → 30 volleys = 90 ticks), so the plain plane and the card build sample the
 * same angle lattice the same number of times; the window opens after the bomb blast.
 */
const LIVE_FROM_TICK = 60;
const LIVE_TICKS = 270;

/**
 * Realized boss damage of a 20 px part `aheadPx` ahead and `offPx` right of x = 135 (live pipeline, Fire held). Every
 * Fire Shark boss hit is forced to `conditionBps` (`null` = the live hook), as in the band gate.
 */
function liveBossDamage(mask: number, cell: LiveCell, conditionBps: number | null): number {
  return withCondition(conditionBps, () => {
    const world = makeWorld(mask, null, 0, cell.level);
    const p = world.players[0];
    const px = p.x;
    const py = p.y;
    const tx = 135 + cell.offPx;
    const ty = 300 - cell.aheadPx;
    const part = placeBossPart(world, tx, ty);
    let dealt = 0;
    for (let t = 0; t < LIVE_FROM_TICK + LIVE_TICKS; t++) {
      let input = FIRE | (cell.focused ? FOCUS : 0) | cell.strafe;
      if (cell.bomb && t === 0) input |= BOMB;
      if (t === LIVE_FROM_TICK && cell.bomb && (mask & fam(NOVA, 1)) !== 0) expect(p.overhaulRegs[3]!, 'White-Hot live').toBeGreaterThan(world.tick + LIVE_TICKS);
      const before = part.hpSub;
      step(world, input);
      if (t >= LIVE_FROM_TICK) dealt += before - part.hpSub;
      pin(part, tx, ty);
      part.active = true;
      part.hpSub = 2_000_000_000;
      // Back to the column; the motion register (reg 0 = last x) shifts with it, so the next tick reads the full strafe.
      p.overhaulRegs[0] = p.overhaulRegs[0]! - (p.x - px);
      p.x = px;
      p.y = py;
    }
    return dealt;
  });
}

const cellLabel = (c: LiveCell): string =>
  `Lv${c.level} ${c.aheadPx}↑${c.offPx >= 0 ? '+' : ''}${c.offPx} ${c.focused ? 'FOCUS' : 'free'}${c.bomb ? ' bomb' : ''}${c.strafe === RIGHT ? ' strafe→' : c.strafe === LEFT ? ' strafe←' : ''}`;

/**
 * Realized floor and peak ratios (vs the plain plane under the same inputs) of every legal mask that owns `owns`, in
 * `cell`: the failures outside [`minRatio`, 1.60×] and the extremes. Focused, a Dragon Core build fuses every tendril
 * forward (an owner-kept Focus form that trades the sweep for the fused core), so focused cells skip DRAGON builds.
 */
function bandCell(cell: LiveCell, owns: (mask: number) => boolean): { fails: string[]; min: number; max: number } {
  const bare = liveBossDamage(0, cell, null);
  expect(bare, `${cellLabel(cell)}: the plain plane reaches the part`).toBeGreaterThan(0);
  const fails: string[] = [];
  let min = Infinity;
  let max = -Infinity;
  for (const mask of legalMasks()) {
    if (!owns(mask) || (cell.focused && (mask & fam(DRAGON, 1)) !== 0)) continue;
    for (const c of [0, 10_000]) {
      const ratio = liveBossDamage(mask, cell, c) / bare;
      min = Math.min(min, ratio);
      max = Math.max(max, ratio);
      if (ratio < (cell.minRatio ?? 1) || ratio > 1.6) fails.push(`${cellLabel(cell)} 0b${mask.toString(2).padStart(9, '0')} ${c === 0 ? 'floor' : 'peak'} ${ratio.toFixed(3)}`);
    }
  }
  return { fails, min, max };
}

function expectBand(cells: readonly LiveCell[], owns: (mask: number) => boolean): void {
  const fails: string[] = [];
  for (const cell of cells) fails.push(...bandCell(cell, owns).fails);
  expect(fails).toEqual([]);
}

const owning = (card: number) => (mask: number): boolean => (mask & card) === card;
/** Every position at Lv 1 and Lv 6, unfocused and focused, still. */
function stillCells(positions: readonly { aheadPx: number; offPx: number }[], bomb: boolean): LiveCell[] {
  const cells: LiveCell[] = [];
  for (const pos of positions) {
    for (const level of [1, 6] as const) {
      for (const focused of [false, true]) {
        // Lv 1 70 px ahead ±90 px: the plain plane lands only its sweep's last lattice angle (1 volley in 30).
        const sparse = level === 1 && pos.aheadPx === 70 && Math.abs(pos.offPx) === 90;
        cells.push({ ...pos, level, focused, bomb, strafe: 0, ...(sparse ? { minRatio: 0.95 } : {}) });
      }
    }
  }
  return cells;
}

/** The council's off-axis parts (70–220 px ahead, 40–90 px off-axis). */
const OFF_AXIS = [
  { aheadPx: 140, offPx: 60 },
  { aheadPx: 140, offPx: 40 },
  { aheadPx: 200, offPx: 80 },
  { aheadPx: 220, offPx: 60 },
  { aheadPx: 220, offPx: -60 },
  { aheadPx: 70, offPx: 90 },
  { aheadPx: 70, offPx: -90 },
] as const;

describe('Fire Shark W10d council cells (realized boss damage vs the plain plane under the same inputs)', () => {
  // Keep the full calibration matrix, with independently reported positions
  // and firing modes so a slow run or failure identifies the exact scenario.
  const onAxis = [{ aheadPx: 60, offPx: 0 }, { aheadPx: 140, offPx: 0 }];
  it.each(OFF_AXIS)('Hydra Steering: $aheadPx ahead, $offPx off axis', position => {
    expectBand(stillCells([position], false), owning(fam(HYDRA, 1)));
  }, 120_000);

  it.each([...onAxis, ...OFF_AXIS])('White-Hot / Solar Flare: $aheadPx ahead, $offPx off axis', position => {
    expectBand(stillCells([position], true), owning(fam(NOVA, 1)));
  }, 180_000);

  for (const strafe of [RIGHT, LEFT] as const) {
    for (const bomb of [false, true]) {
      it(`Wide Wings / Hydra lean: strafe ${strafe === RIGHT ? 'right' : 'left'}, bomb ${bomb}`, () => {
        const cells: LiveCell[] = [];
        for (const c of [...onAxis, { aheadPx: 140, offPx: 40 }, { aheadPx: 200, offPx: -80 }]) {
          for (const level of [1, 6] as const) cells.push({ ...c, level, bomb, strafe, focused: false });
        }
        expectBand(cells, owning(fam(HYDRA, 1)));
      }, 180_000);
    }
  }
});

describe('O04-5 Fire Shark sweep calibration — boundary continuity, leaned flank gap & Hydra extra reach', () => {
  function setupSweepShot(level: 1 | 3 | 6, mask: number, strafe: number, bomb: boolean) {
    const init = createV07WorldInit({
      seed: 7,
      sectorId: 'sec_1_emerald_foothills',
      mode: 'solo',
      weapons: ['wpn_flamer', null],
      startWeaponLevel: level,
      registry: REG,
    });
    const world = createWorldState({ ...init, registry: REG });
    world.timeline.takeoffTicksRemaining = 0;
    const p = world.players[0];
    p.upgradeMask = mask;
    p.x = p.prevX = fxFromInt(135);
    p.y = p.prevY = fxFromInt(340);
    for (let t = 0; t < 40; t++) {
      stepWorld(world, FIRE | strafe | (bomb && t === 0 ? BOMB : 0), 0, REG);
      p.overhaulRegs[0] = p.overhaulRegs[0]! - (p.x - fxFromInt(135));
      p.x = p.prevX = fxFromInt(135);
      p.y = p.prevY = fxFromInt(340);
    }
    const shots = (world.pools.playerShots as V07ShotSlotView[]).filter((s) => s.active && s.shotClass === 2);
    const shot = shots[shots.length - 1]!;
    const variant = FLAMER_BEHAVIOR.bossVolleyVariant!(shot);
    const tier = getWeaponTier(REG.weapons.wpn_flamer, level);
    const peak = overhaulBossPeakTargetBps(REG, 'wpn_flamer', mask);
    return { world, p, shot, variant, tier, peak };
  }

  it('keeps calibration scale continuous across the e0 > 0 -> 0 boundary across Lv 1/3/6, r 8/12/20 and the 1-Fx grazing cap edge', () => {
    const cases: readonly (readonly [string, number, number, boolean])[] = [
      ['Hydra Steering still', fam(HYDRA, 1), 0, false],
      ['Wide Wings strafe right', fam(HYDRA, 2), RIGHT, false],
      ['Wide Wings + Solar Flare strafe right', fam(HYDRA, 2) | fam(NOVA, 3), RIGHT, false],
      ['White-Hot bombed', fam(NOVA, 1), 0, true],
      ['Solar Flare bombed', fam(NOVA, 3), 0, true],
    ];
    for (const level of [1, 3, 6] as const) {
      for (const [name, mask, strafe, bomb] of cases) {
        const { world, p, shot, variant, tier } = setupSweepShot(level, mask, strafe, bomb);
        const cx = shot.fireOwnerX >= 0 ? shot.fireOwnerX : p.x;
        const cy = shot.originY;
        let transitions = 0;
        for (const radiusPx of [8, 12, 20]) {
          const part = placeBossPart(world, 135, 100);
          part.radiusFx = fxFromInt(radiusPx);
          const evalPair = (tx: number, ty: number) => ({
            e0: FLAMER_BEHAVIOR.bossVolleyExpectation(REG, tier, level, 0, { cx, cy, tx, ty, tr: part.radiusFx }, false),
            e1: FLAMER_BEHAVIOR.bossVolleyExpectation(REG, tier, level, mask, { cx, cy, tx, ty, tr: part.radiusFx }, false, shot.shotClass, variant),
          });
          // Angular boundary (constant ahead, sweeping off-axis in 1 px steps across bare's cone edge).
          for (const ahead of [20, 60, 80, 120, 140]) {
            let prev: { e0: number; scale: number; off: number } | null = null;
            for (let off = -148; off <= 148; off += 1) {
              part.x = cx + fxFromInt(off);
              part.y = cy - fxFromInt(ahead);
              const { e0, e1 } = evalPair(part.x, part.y);
              if (e1 <= 0) {
                prev = null;
                continue;
              }
              if (prev !== null && ((prev.e0 > 0 && e0 === 0) || (prev.e0 === 0 && e0 > 0))) {
                const scale = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
                part.x = cx + fxFromInt(prev.off);
                const prevScale = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
                part.x = cx + fxFromInt(off);
                transitions += 1;
                const jump = Math.max(scale / prevScale, prevScale / scale);
                expect(jump, `Lv${level} ${name} angular r${radiusPx} ahead=${ahead} off=${prev.off}->${off}`).toBeLessThanOrEqual(2.5);
                prev = { e0, scale, off };
              } else {
                prev = { e0, scale: 0, off };
              }
            }
          }
          // Radial boundary (constant off-axis inside bare's cone, stepping 1 px across bare's reach edge).
          for (const off of [-74, -60, -40, 40, 60]) {
            let prev: { e0: number; scale: number; ahead: number } | null = null;
            for (let ahead = 180; ahead <= 264; ahead += 1) {
              part.x = cx + fxFromInt(off);
              part.y = cy - fxFromInt(ahead);
              const { e0, e1 } = evalPair(part.x, part.y);
              if (e1 <= 0) {
                prev = null;
                continue;
              }
              if (prev !== null && ((prev.e0 > 0 && e0 === 0) || (prev.e0 === 0 && e0 > 0))) {
                const scale = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
                part.y = cy - fxFromInt(prev.ahead);
                const prevScale = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
                part.y = cy - fxFromInt(ahead);
                transitions += 1;
                const jump = Math.max(scale / prevScale, prevScale / scale);
                expect(jump, `Lv${level} ${name} radial r${radiusPx} off=${off} ahead=${prev.ahead}->${ahead}`).toBeLessThanOrEqual(2.5);
                prev = { e0, scale, ahead };
              } else {
                prev = { e0, scale: 0, ahead };
              }
            }
          }
          part.active = false;
        }
        expect(transitions, `Lv${level} ${name} crossed e0>0->0`).toBeGreaterThan(0);
      }
    }

    // Explicit 1-Fx regression: Lv 6 Wide Wings (mask 24), RIGHT strafe, no bomb, r = 12 (3_072 Fx), dx = -74 px
    // from shot.fireOwnerX across 60,718 -> 60,719 Fx (237 -> 238 px): grazing lift must share the outside cap.
    const { world, p, shot, variant, tier, peak } = setupSweepShot(6, fam(HYDRA, 2), RIGHT, false);
    const cx = shot.fireOwnerX >= 0 ? shot.fireOwnerX : p.x;
    const cy = shot.originY;
    const part = placeBossPart(world, 135, 100);
    part.radiusFx = 3_072;
    part.x = cx + fxFromInt(-74);
    part.y = cy - 60_718;
    const scIn = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
    part.y = cy - 60_719;
    const scOut = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
    expect(Math.max(scIn / scOut, scOut / scIn), `60,718->60,719 (${scIn}->${scOut})`).toBeLessThanOrEqual(2.5);
    // Explicit angular/radial transition regression: r = 20 (5_120 Fx), ahead = 195 px, dx = -164 -> -165 px.
    part.radiusFx = fxFromInt(20);
    part.y = cy - fxFromInt(195);
    part.x = cx + fxFromInt(-164);
    const scAngIn = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
    part.x = cx + fxFromInt(-165);
    const scAngOut = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
    expect(Math.max(scAngIn / scAngOut, scAngOut / scAngIn), `ahead=195 dx=-164->-165 (${scAngIn}->${scAngOut})`).toBeLessThanOrEqual(2.5);
    // Restore original fixture state for the existing assertions immediately below.
    part.radiusFx = 3_072;
    part.x = cx + fxFromInt(-74);
    part.y = cy - 60_718;
    const e0Before = FLAMER_BEHAVIOR.bossVolleyExpectation(REG, tier, 6, 0, { cx, cy, tx: part.x, ty: part.y, tr: part.radiusFx }, false);
    const e1Before = FLAMER_BEHAVIOR.bossVolleyExpectation(REG, tier, 6, fam(HYDRA, 2), { cx, cy, tx: part.x, ty: part.y, tr: part.radiusFx }, false, shot.shotClass, variant);
    const scaleBefore = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
    part.y = cy - 60_719;
    const e0After = FLAMER_BEHAVIOR.bossVolleyExpectation(REG, tier, 6, 0, { cx, cy, tx: part.x, ty: part.y, tr: part.radiusFx }, false);
    const e1After = FLAMER_BEHAVIOR.bossVolleyExpectation(REG, tier, 6, fam(HYDRA, 2), { cx, cy, tx: part.x, ty: part.y, tr: part.radiusFx }, false, shot.shotClass, variant);
    const scaleAfter = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
    part.active = false;
    expect(e0Before).toBeGreaterThan(0);
    expect(e0After).toBe(0);
    expect(e1Before).toBeGreaterThan(0);
    expect(e1After).toBeGreaterThan(0);
    expect(scaleBefore).toBeLessThanOrEqual(peak * 2);
    expect(scaleAfter).toBeLessThanOrEqual(peak * 2);
    expect(Math.max(scaleBefore / scaleAfter, scaleAfter / scaleBefore)).toBeLessThanOrEqual(2.5);
  }, 30_000);

  it('leaned flank gap at (-80, 220) never pulls lo inward or inflates realized boss DPS past 1.60x bare', () => {
    const mask = fam(HYDRA, 2) | fam(NOVA, 3);
    let checked = 0;
    for (const level of [1, 3, 6] as const) {
      for (const strafe of [RIGHT, LEFT] as const) {
        for (const bomb of [false, true]) {
          const { world, p, shot, variant, tier, peak } = setupSweepShot(level, mask, strafe, bomb);
          const cx = shot.fireOwnerX >= 0 ? shot.fireOwnerX : p.x;
          const cy = shot.originY;
          for (const radiusPx of [8, 12, 20]) {
            const part = placeBossPart(world, 135, 100);
            part.radiusFx = fxFromInt(radiusPx);
            const dx = fxFromInt(-80);
            const dy = -fxFromInt(220);
            part.x = cx + dx;
            part.y = cy + dy;
            const e0 = FLAMER_BEHAVIOR.bossVolleyExpectation(REG, tier, level, 0, { cx, cy, tx: part.x, ty: part.y, tr: part.radiusFx }, false);
            const e1 = FLAMER_BEHAVIOR.bossVolleyExpectation(REG, tier, level, mask, { cx, cy, tx: part.x, ty: part.y, tr: part.radiusFx }, false, shot.shotClass, variant);
            if (e0 > 0 || e1 <= 0) {
              part.active = false;
              continue;
            }
            checked += 1;
            const scale = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
            const label = `Lv${level} strafe=${strafe === RIGHT ? 'R' : 'L'} bomb=${bomb} r${radiusPx} (-80,220)`;
            // Never inflates to 8× target (12.32×/hit) beyond bare's sweep.
            expect(scale, label).toBeLessThanOrEqual(peak * 2);
            // Compare realized DPS against bare's peak flank expectation along the outer half of the ray (excluding nose/core).
            let bestBareFlank = 0;
            for (let i = 20; i <= 40; i++) {
              const b = FLAMER_BEHAVIOR.bossVolleyExpectation(
                REG,
                tier,
                level,
                0,
                { cx, cy, tx: cx + Math.trunc((dx * i) / 40), ty: cy + Math.trunc((dy * i) / 40), tr: part.radiusFx },
                false,
              );
              if (b > bestBareFlank) bestBareFlank = b;
            }
            expect(bestBareFlank, label).toBeGreaterThan(0);
            expect((e1 * scale) / 10_000 / bestBareFlank, `${label} vs bare flank`).toBeLessThanOrEqual(1.6);
            part.active = false;
          }
        }
      }
    }
    expect(checked).toBeGreaterThanOrEqual(6);
  });

  it('off-axis Hydra Steering extra-reach delivers healthy damage (no collapse to 12%) and stays <= 1.60x bare along the ray', () => {
    const mask = fam(HYDRA, 1);
    let cells = 0;
    let extraReach = 0;
    for (const level of [1, 3, 6] as const) {
      const { world, p, shot, variant, tier, peak } = setupSweepShot(level, mask, 0, false);
      const cx = shot.fireOwnerX >= 0 ? shot.fireOwnerX : p.x;
      const cy = shot.originY;
      for (const radiusPx of [8, 20]) {
        const part = placeBossPart(world, 135, 100);
        part.radiusFx = fxFromInt(radiusPx);
        const volley = (m: number, tx: number, ty: number): number =>
          FLAMER_BEHAVIOR.bossVolleyExpectation(
            REG,
            tier,
            level,
            m,
            { cx, cy, tx, ty, tr: part.radiusFx },
            false,
            shot.shotClass,
            m === 0 ? 0 : variant,
          );
        for (let ahead = 20; ahead <= 300; ahead += 20) {
          for (let off = -120; off <= 120; off += 12) {
            const dx = fxFromInt(off);
            const dy = -fxFromInt(ahead);
            part.x = cx + dx;
            part.y = cy + dy;
            const build = volley(mask, part.x, part.y);
            if (build <= 0 || volley(0, part.x, part.y) > 0) continue;
            cells += 1;
            const label = `Lv ${level} r${radiusPx} ${ahead} up ${off} off`;
            const scale = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
            let bestBare = 0;
            for (let i = 0; i <= 40; i++) {
              bestBare = Math.max(bestBare, volley(0, cx + Math.trunc((dx * i) / 40), cy + Math.trunc((dy * i) / 40)));
            }
            expect((build * scale) / 10_000 / bestBare, label).toBeLessThanOrEqual(1.6);
            if (ahead > 205 && Math.abs(off) * 2 < ahead) {
              extraReach += 1;
              expect(scale / peak, `extra reach: ${label}`).toBeGreaterThanOrEqual(0.8);
            }
          }
        }
        part.active = false;
      }
    }
    expect(cells).toBeGreaterThan(100);
    expect(extraReach).toBeGreaterThan(20);
  });

  it('angular extra-arc bare-miss cells deeper past bare’s arc keep >= 0.28x target floor without exceeding 1.60x bare', () => {
    const builds: readonly (readonly [string, number, number, boolean])[] = [
      ['Hydra I', fam(HYDRA, 1), 0, false],
      ['White-Hot', fam(NOVA, 1), 0, true],
      ['Wide Wings strafe right', fam(HYDRA, 2), RIGHT, false],
    ];
    for (const [name, mask, strafe, bomb] of builds) {
      let deepCells = 0;
      for (const level of [1, 3, 6] as const) {
        const { world, p, shot, variant, tier, peak } = setupSweepShot(level, mask, strafe, bomb);
        const cx = shot.fireOwnerX >= 0 ? shot.fireOwnerX : p.x;
        const cy = shot.originY;
        for (const radiusPx of [8, 12, 20]) {
          const part = placeBossPart(world, 135, 100);
          part.radiusFx = fxFromInt(radiusPx);
          const volley = (m: number, tx: number, ty: number): number =>
            FLAMER_BEHAVIOR.bossVolleyExpectation(
              REG,
              tier,
              level,
              m,
              { cx, cy, tx, ty, tr: part.radiusFx },
              false,
              shot.shotClass,
              m === 0 ? 0 : variant,
            );
          for (let ahead = 40; ahead <= 160; ahead += 20) {
            for (let off = -156; off <= 156; off += 12) {
              if (Math.abs(off) < 30) continue;
              const dx = fxFromInt(off);
              const dy = -fxFromInt(ahead);
              part.x = cx + dx;
              part.y = cy + dy;
              const build = volley(mask, part.x, part.y);
              if (build <= 0 || volley(0, part.x, part.y) > 0) continue;
              // Require >= 15 px laterally past bare's arc edge (deeper angular extra-arc, not the 1-px grazing fringe).
              const inwardOff = off > 0 ? off - 15 : off + 15;
              if (volley(0, cx + fxFromInt(inwardOff), part.y) > 0) continue;
              deepCells += 1;
              const label = `Lv${level} ${name} r${radiusPx} ${ahead} up ${off} off`;
              const scale = overhaulBossHitScaleBps(REG, FLAMER_BEHAVIOR, p, shot, part, false);
              expect(scale / peak, `${label} angular floor`).toBeGreaterThanOrEqual(0.28);
              let bestBare = 0;
              for (let i = 0; i <= 40; i++) {
                bestBare = Math.max(bestBare, volley(0, cx + Math.trunc((dx * i) / 40), cy + Math.trunc((dy * i) / 40)));
              }
              expect((build * scale) / 10_000 / bestBare, `${label} <= 1.60x bare`).toBeLessThanOrEqual(1.6);
            }
          }
          part.active = false;
        }
      }
      expect(deepCells, `${name} deep angular cells`).toBeGreaterThan(20);
    }
  });
});
