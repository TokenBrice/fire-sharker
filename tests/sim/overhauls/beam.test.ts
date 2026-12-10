/**
 * Refit v2 W2 — PL-7 Prism Lancer (`wpn_beam`) Overhaul cards (docs/plans/refit-v2.md §6):
 * one behavior test per card (focused vs unfocused where it matters), the co-op partner effects, the boss band in
 * both FOCUS states and a two-run determinism check.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { ContentRegistry, SectorDef, WeaponId, WeaponLevel } from '@content/types';
import { WEAPON_UPGRADES, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { BPS_ONE } from '@sim/constants';
import { fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, allocEnemyBullet, enemyJammedAt, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, computeStateHash, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { FUSE_PAYLOAD, WEAPON_BEHAVIORS, type V07ShotSlotView } from '@sim/systems/weapons/index';
import { createV07WorldInit } from '../bots/campaignBots';
import { createTestRegistry } from '../helpers/testRegistry';

const bit = (id: WeaponUpgradeId): number => 1 << WEAPON_UPGRADES[id].bit;
const RAIL_1 = bit('wu_beam_rail_1');
const RAIL_2 = RAIL_1 | bit('wu_beam_rail_2');
const RAIL_3 = RAIL_2 | bit('wu_beam_rail_3');
const REFR_1 = bit('wu_beam_refr_1');
const REFR_2 = REFR_1 | bit('wu_beam_refr_2');
const REFR_3 = REFR_2 | bit('wu_beam_refr_3');
const ARC_1 = bit('wu_beam_arc_1');
const ARC_2 = ARC_1 | bit('wu_beam_arc_2');
const ARC_3 = ARC_2 | bit('wu_beam_arc_3');

/** Quiet S1 (no stage events, no scroll): only the pilots and the enemies a test places exist. */
const QUIET_SECTOR: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: 'bgm_boss1',
  techTier: 1,
  bossId: 'boss_s1_colossus',
  clearNoHitBonusScore: 100,
  clearXpReward: 50,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};
const QUIET: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR } });

interface Rig {
  readonly world: WorldState;
  readonly p: PlayerState;
  readonly q: PlayerState;
}

function rig(mask: number, partner: WeaponId | null = null, level: WeaponLevel = 6, partnerMask = 0): Rig {
  const init = createV07WorldInit({ seed: 7, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_beam', partner], startWeaponLevel: level, registry: QUIET });
  const world = createWorldState({ ...init, registry: QUIET });
  world.timeline.takeoffTicksRemaining = 0;
  const [p, q] = world.players;
  p.upgradeMask = mask;
  q.upgradeMask = partnerMask;
  place(p, 135, 300);
  place(q, 60, 300);
  return { world, p, q };
}

function place(pl: PlayerState, xPx: number, yPx: number): void {
  pl.x = fxFromInt(xPx);
  pl.y = fxFromInt(yPx);
  pl.prevX = pl.x;
  pl.prevY = pl.y;
}

interface FoeSpec {
  readonly xPx: number;
  readonly yPx: number;
  readonly hpSub?: number;
  readonly layer?: 'air' | 'ground';
  readonly radiusPx?: number;
  readonly bossPart?: boolean;
}

function foe(world: WorldState, spec: FoeSpec): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.enemyId = 'enemy_scout_fighter';
  e.layer = spec.layer ?? 'air';
  e.path = 'straight';
  e.x = fxFromInt(spec.xPx);
  e.y = fxFromInt(spec.yPx);
  e.spawnX = e.x;
  e.spawnY = e.y;
  e.vx = 0;
  e.vy = 0;
  e.hpSub = spec.hpSub ?? 2_000_000_000;
  e.maxHpSub = e.hpSub;
  e.radiusFx = fxFromInt(spec.radiusPx ?? 8);
  e.attackTimers.length = 0;
  e.bossPartId = spec.bossPart === true ? 'boss_s1_colossus_turret_fl' : null;
  e.shutterOpen = true;
  e.armorBps = 0;
  return e;
}

function missile(world: WorldState, xPx: number, yPx: number): EnemyBulletSlot {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  b.x = fxFromInt(xPx);
  b.y = fxFromInt(yPx);
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 512;
  b.maxAgeTicks = 6_000;
  b.ordnanceKind = 'missile';
  b.hpSub = 1_000;
  b.maxHpSub = 1_000;
  return b;
}

/** Steps with `p1` / `p2` held, pinning both pilots and every listed foe in place. */
function run(r: Rig, ticks: number, p1: number, p2 = 0, pinned: readonly EnemySlot[] = []): void {
  const px = r.p.x;
  const py = r.p.y;
  const qx = r.q.x;
  const qy = r.q.y;
  for (let t = 0; t < ticks; t++) {
    stepWorld(r.world, p1, p2, QUIET);
    for (const e of pinned) {
      if (!e.active || e.hpSub <= 0) continue;
      e.x = e.spawnX;
      e.y = e.spawnY;
      e.vx = 0;
      e.vy = 0;
    }
    if ((p1 & (INPUT_BIT.LEFT | INPUT_BIT.RIGHT)) === 0) place(r.p, px >> 8, py >> 8);
    if ((p2 & (INPUT_BIT.LEFT | INPUT_BIT.RIGHT)) === 0) place(r.q, qx >> 8, qy >> 8);
  }
}

function beamShots(world: WorldState, pilot: 0 | 1 = 0): V07ShotSlotView[] {
  return (world.pools.playerShots as V07ShotSlotView[]).filter((s) => s.active && s.pilot === pilot && s.weaponId === 'wpn_beam');
}

const FIRE = INPUT_BIT.FIRE;
const FOCUS_FIRE = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;
const tier6 = CONTENT_REGISTRY.weapons.wpn_beam.tiers[5]!;
const TIER6_TOTAL = tier6.emitters.reduce((sum, em) => sum + em.damageSub * em.count, 0);

/* ------------------------------------------------------------------ */
/* RAIL (FOCUS)                                                        */
/* ------------------------------------------------------------------ */

describe('PL-7 RAILBEAM (FOCUS)', () => {
  it('Collimator: focused fire fuses every lane into one double-width rail carrying the whole volley; unfocused fires the tier', () => {
    const focused = rig(RAIL_1);
    run(focused, 1, FOCUS_FIRE);
    const rail = beamShots(focused.world);
    expect(rail).toHaveLength(1);
    expect(rail[0]!.radiusFx).toBe(tier6.emitters[0]!.hitboxRadiusFx * 2);
    expect(rail[0]!.damageSub).toBe(TIER6_TOTAL);
    expect(rail[0]!.x).toBe(focused.p.x);
    expect(rail[0]!.firedFocused).toBe(true);

    const free = rig(RAIL_1);
    run(free, 1, FIRE);
    expect(beamShots(free.world)).toHaveLength(tier6.emitters.length);
    // Without the card FOCUS keeps the base volley (D-023).
    const bare = rig(0);
    run(bare, 1, FOCUS_FIRE);
    expect(beamShots(bare.world)).toHaveLength(tier6.emitters.length);
  });

  it('Harmonic Lock: a target held under the focused rail for 60 ticks is jammed at half rate while held, then recovers', () => {
    const r = rig(RAIL_2);
    const target = foe(r.world, { xPx: 135, yPx: 150 });
    run(r, 55, FOCUS_FIRE, 0, [target]);
    expect(enemyJammedAt(target, r.world.tick)).toBe(false);
    run(r, 10, FOCUS_FIRE, 0, [target]);
    expect(enemyJammedAt(target, r.world.tick)).toBe(true);
    expect(target.jamScaleBps).toBe(5_000);
    run(r, 40, FIRE, 0, [target]);
    expect(enemyJammedAt(target, r.world.tick)).toBe(false);

    // Collimator alone and unfocused Harmonic Lock never jam.
    for (const [mask, input] of [[RAIL_1, FOCUS_FIRE], [RAIL_2, FIRE]] as const) {
      const other = rig(mask);
      const e = foe(other.world, { xPx: 135, yPx: 150 });
      run(other, 90, input, 0, [e]);
      expect(enemyJammedAt(e, other.world.tick), `${mask} ${input}`).toBe(false);
    }
  });

  it('Harmonic Lock keeps its 60-tick hold once Rail Cannon is taken (the 90-tick charge is the slug, not the lock)', () => {
    const r = rig(RAIL_3);
    const target = foe(r.world, { xPx: 135, yPx: 150 });
    run(r, 65, FOCUS_FIRE, 0, [target]);
    expect(enemyJammedAt(target, r.world.tick)).toBe(true);
    expect(target.jamScaleBps).toBe(5_000);
  });

  it('Harmonic Lock under a Phantom Echo holds the unit under the echo rail, not the one under the plane', () => {
    const r = rig(RAIL_2);
    place(r.p, 200, 300);
    r.p.echoTicks = 10_000;
    r.p.echoX = fxFromInt(60);
    r.p.echoY = fxFromInt(300);
    place(r.q, 260, 380);
    const underEcho = foe(r.world, { xPx: 60, yPx: 150 });
    const underPlane = foe(r.world, { xPx: 200, yPx: 150 });
    run(r, 70, FOCUS_FIRE, 0, [underEcho, underPlane]);
    expect(beamShots(r.world).every((s) => s.originX === r.p.echoX)).toBe(true);
    expect(enemyJammedAt(underEcho, r.world.tick)).toBe(true);
    expect(enemyJammedAt(underPlane, r.world.tick)).toBe(false);
  });

  it('Rail Cannon: 90 ticks of unbroken focused fire discharge one core-bypass slug, then the charge resets', () => {
    const r = rig(RAIL_3);
    const slugs = (): V07ShotSlotView[] => beamShots(r.world).filter((s) => s.coreArmorBypass);
    run(r, 85, FOCUS_FIRE);
    expect(slugs()).toHaveLength(0);
    run(r, 8, FOCUS_FIRE);
    expect(slugs()).toHaveLength(1);
    const slug = slugs()[0]!;
    expect(slug.bossPartPierce).toBeGreaterThanOrEqual(8);
    expect(slug.pierceRemaining).toBeGreaterThanOrEqual(90);
    expect(slug.isShrapnel).toBe(false);
    expect(Math.abs(slug.vy)).toBeGreaterThan(tier6.emitters[0]!.speedFx);
    expect(r.p.overhaulRegs[2]).toBeLessThan(10);

    // Releasing FOCUS breaks the streak: 60 + 60 focused ticks around a release never discharge.
    const broken = rig(RAIL_3);
    run(broken, 60, FOCUS_FIRE);
    run(broken, 5, FIRE);
    run(broken, 60, FOCUS_FIRE);
    expect(beamShots(broken.world).filter((s) => s.coreArmorBypass)).toHaveLength(0);
    // Unfocused fire never charges.
    const free = rig(RAIL_3);
    run(free, 200, FIRE);
    expect(beamShots(free.world).filter((s) => s.coreArmorBypass)).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* REFRACTION (FLIGHT)                                                 */
/* ------------------------------------------------------------------ */

describe('PL-7 REFRACTION (FLIGHT)', () => {
  it('Strafe Prism: strafing unfocused bends every lane toward the strafe (≤ 14°); standing still or FOCUS keeps it straight', () => {
    const r = rig(REFR_1);
    run(r, 20, FIRE | INPUT_BIT.RIGHT);
    expect(r.p.steerBps).toBe(10_000);
    const fresh = beamShots(r.world).filter((s) => s.ageTicks <= 3);
    expect(fresh.length).toBeGreaterThan(0);
    for (const s of fresh) {
      expect(s.angleAng).toBe(768 + 40);
      expect(s.vx).toBeGreaterThan(0);
    }
    const left = rig(REFR_1);
    run(left, 20, FIRE | INPUT_BIT.LEFT);
    const freshLeft = beamShots(left.world).filter((x) => x.ageTicks <= 3);
    expect(freshLeft.length).toBeGreaterThan(0);
    for (const s of freshLeft) expect(s.angleAng).toBe(768 - 40);

    const still = rig(REFR_1);
    run(still, 20, FIRE);
    for (const s of beamShots(still.world)) expect(s.vx).toBe(0);
    const focus = rig(REFR_1);
    run(focus, 20, FOCUS_FIRE | INPUT_BIT.RIGHT);
    for (const s of beamShots(focus.world)) expect(s.vx).toBe(0);
    // Without the card, strafing leaves the lanes straight.
    const bare = rig(0);
    run(bare, 20, FIRE | INPUT_BIT.RIGHT);
    for (const s of beamShots(bare.world)) expect(s.vx).toBe(0);
  });

  it('Prism Split: a lane hit splits into two ±18° non-boss rays, capped at 16 live rays per pilot', () => {
    const r = rig(REFR_2);
    foe(r.world, { xPx: 135, yPx: 200, radiusPx: 12 });
    run(r, 12, FIRE);
    const rays = beamShots(r.world).filter((s) => s.genDepth === 1);
    expect(rays.length).toBeGreaterThanOrEqual(2);
    for (const ray of rays) {
      expect(ray.isShrapnel).toBe(true);
      expect(ray.fusePayloadKind).toBe(FUSE_PAYLOAD.SPLIT);
      expect([768 - 51, 768 + 51]).toContain(ray.angleAng);
    }
    run(r, 60, FIRE);
    expect(beamShots(r.world).filter((s) => s.genDepth === 1).length).toBeLessThanOrEqual(16);
    // Strafe Prism alone never splits.
    const plain = rig(REFR_1);
    foe(plain.world, { xPx: 135, yPx: 200, radiusPx: 12 });
    run(plain, 30, FIRE);
    expect(beamShots(plain.world).filter((s) => s.genDepth === 1)).toHaveLength(0);
  });

  it('Mirror Walls: lanes and rays carry one wall bounce, and a bent lane reflects off the side wall', () => {
    const r = rig(REFR_3);
    place(r.p, 250, 340);
    run(r, 24, FIRE | INPUT_BIT.RIGHT);
    const lanes = beamShots(r.world).filter((s) => s.genDepth === 0);
    expect(lanes.every((s) => s.ricochetRemaining <= 1)).toBe(true);
    expect(lanes.some((s) => s.ricochetRemaining === 0 && s.vx < 0), 'a lane bounced back off the right wall').toBe(true);
    const noWalls = rig(REFR_2);
    place(noWalls.p, 250, 340);
    run(noWalls, 24, FIRE | INPUT_BIT.RIGHT);
    expect(beamShots(noWalls.world).some((s) => s.vx < 0)).toBe(false);
  });

  it('Mirror Walls co-op: a lane entering the partner plane refracts into a 3-ray non-boss fan from the partner', () => {
    const r = rig(REFR_3, 'wpn_spread');
    place(r.q, 135, 220);
    run(r, 10, FIRE);
    const fan = beamShots(r.world).filter((s) => s.genDepth === 1);
    expect(fan.length).toBeGreaterThanOrEqual(3);
    expect(new Set(fan.map((s) => s.angleAng))).toEqual(new Set([768 - 51, 768, 768 + 51]));
    expect(fan.every((s) => s.isShrapnel)).toBe(true);
    // Solo, or without the capstone, nothing refracts.
    const without = rig(REFR_2, 'wpn_spread');
    place(without.q, 135, 220);
    run(without, 10, FIRE);
    expect(beamShots(without.world).filter((s) => s.genDepth === 1)).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* ARC (ROLE)                                                          */
/* ------------------------------------------------------------------ */

describe('PL-7 ARC (ROLE)', () => {
  it('Tesla Link co-op: an arc to the partner within 140 px hurts air it crosses and cuts ordnance; out of range it is gone', () => {
    const r = rig(ARC_1, 'wpn_spread');
    place(r.q, 235, 300);
    const air = foe(r.world, { xPx: 185, yPx: 300, hpSub: 1_000_000 });
    const ground = foe(r.world, { xPx: 160, yPx: 300, hpSub: 1_000_000, layer: 'ground' });
    const m = missile(r.world, 210, 300);
    run(r, 30, 0, 0, [air, ground]);
    expect(air.hpSub).toBeLessThan(1_000_000);
    expect(ground.hpSub).toBe(1_000_000);
    expect(m.active).toBe(false);

    const far = rig(ARC_1, 'wpn_spread');
    place(far.p, 220, 300);
    place(far.q, 40, 300);
    const out = foe(far.world, { xPx: 130, yPx: 300, hpSub: 1_000_000 });
    run(far, 30, 0, 0, [out]);
    expect(out.hpSub).toBe(1_000_000);
  });

  it('Tesla Link solo: a core kill drops a node; the plane arcs to it and the node expires after 180 ticks', () => {
    const r = rig(ARC_1);
    foe(r.world, { xPx: 135, yPx: 200, hpSub: 1 });
    run(r, 12, FIRE);
    expect(r.p.overhaulRegs.slice(4).filter((n) => n !== 0)).toHaveLength(1);
    const victim = foe(r.world, { xPx: 135, yPx: 250, hpSub: 1_000_000 });
    run(r, 30, 0, 0, [victim]);
    expect(victim.hpSub).toBeLessThan(1_000_000);
    run(r, 160, 0, 0, [victim]);
    expect(r.p.overhaulRegs.slice(4).every((n) => n === 0)).toBe(true);
    // Linked to a partner, the core drops no node.
    const coop = rig(ARC_1, 'wpn_spread');
    place(coop.q, 160, 300);
    foe(coop.world, { xPx: 135, yPx: 200, hpSub: 1 });
    run(coop, 12, FIRE);
    expect(coop.p.overhaulRegs.slice(4).every((n) => n === 0)).toBe(true);
  });

  it('Live Nodes: the arc hits ground units and kills on the arc drop fresh nodes', () => {
    const r = rig(ARC_2, 'wpn_spread');
    place(r.q, 235, 300);
    const ground = foe(r.world, { xPx: 160, yPx: 300, hpSub: 1_000_000, layer: 'ground' });
    const weak = foe(r.world, { xPx: 200, yPx: 300, hpSub: 100 });
    run(r, 30, 0, 0, [ground]);
    expect(ground.hpSub).toBeLessThan(1_000_000);
    expect(weak.hpSub).toBe(0);
    expect(r.p.overhaulRegs.slice(4).filter((n) => n !== 0)).toHaveLength(1);
  });

  it('Tesla Web: up to 4 nodes live 300 ticks and link to each other (an enemy between two far nodes takes damage)', () => {
    const r = rig(ARC_3);
    for (const x of [40, 80, 120, 160, 200]) foe(r.world, { xPx: x, yPx: 100, hpSub: 1 });
    // Sweep the core across the row of weak foes (each kill drops a node; the 5th replaces the oldest).
    for (const x of [40, 80, 120, 160, 200]) {
      place(r.p, x, 300);
      run(r, 30, FIRE);
    }
    const nodes = r.p.overhaulRegs.slice(4).filter((n) => n !== 0);
    expect(nodes).toHaveLength(4);
    expect(Math.max(...nodes.map((n) => n >> 18))).toBeGreaterThan(180);
    // Plane far away: only node-node links can reach a foe on the row.
    place(r.p, 135, 350);
    const between = foe(r.world, { xPx: 140, yPx: 100, hpSub: 1_000_000 });
    run(r, 12, 0, 0, [between]);
    expect(between.hpSub).toBeLessThan(1_000_000);
  });

  it('arcs never touch boss parts', () => {
    const r = rig(ARC_3, 'wpn_spread');
    place(r.q, 235, 300);
    const part = foe(r.world, { xPx: 185, yPx: 300, bossPart: true, radiusPx: 12 });
    run(r, 60, 0, 0, [part]);
    expect(part.hpSub).toBe(2_000_000_000);
  });
});

/* ------------------------------------------------------------------ */
/* Boss band + calibration model                                       */
/* ------------------------------------------------------------------ */

function bossDamage(mask: number, distPx: number, focused: boolean): number {
  const r = rig(mask);
  place(r.p, 135, 346);
  const part = foe(r.world, { xPx: 135, yPx: 346 - distPx, radiusPx: 20, bossPart: true });
  let dealt = 0;
  for (let t = 0; t < 360; t++) {
    const before = part.hpSub;
    stepWorld(r.world, focused ? FOCUS_FIRE : FIRE, 0, QUIET);
    if (t >= 60) dealt += before - part.hpSub;
    part.x = part.spawnX;
    part.y = part.spawnY;
    part.active = true;
    part.hpSub = 2_000_000_000;
    place(r.p, 135, 346);
  }
  return dealt;
}

describe('PL-7 boss band and calibration', () => {
  it('representative builds realize [0.85×, 1.60×] (D-076) of the bare plane in both FOCUS states', () => {
    const builds = [RAIL_1, RAIL_3 | REFR_2, RAIL_2 | REFR_3, ARC_3 | RAIL_2, REFR_2 | ARC_2 | RAIL_1];
    for (const focused of [false, true]) {
      for (const dist of [60, 140]) {
        const bare = bossDamage(0, dist, focused);
        for (const mask of builds) {
          const ratio = bossDamage(mask, dist, focused) / bare;
          expect(ratio, `0b${mask.toString(2)} @${dist} focused=${focused}`).toBeGreaterThanOrEqual(0.85);
          expect(ratio, `0b${mask.toString(2)} @${dist} focused=${focused}`).toBeLessThanOrEqual(1.6);
        }
      }
    }
  });

  it('the boss expectation models the focused rail (and the averaged slug) only while focused', () => {
    const handler = WEAPON_BEHAVIORS.wpn_beam;
    const geo = { cx: fxFromInt(135), cy: fxFromInt(300), tx: fxFromInt(135), ty: fxFromInt(200), tr: fxFromInt(20) };
    const bare = handler.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, 0, geo, false);
    expect(handler.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, 0, geo, true)).toBe(bare);
    for (const mask of [RAIL_3 | REFR_2, ARC_3 | REFR_2]) expect(handler.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, mask, geo, false)).toBe(bare);
    const rail = handler.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, RAIL_1, geo, true);
    expect(rail).toBe(TIER6_TOTAL * BPS_ONE);
    expect(handler.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, RAIL_3, geo, true)).toBeGreaterThan(rail);
  });
});

/* ------------------------------------------------------------------ */
/* Determinism                                                         */
/* ------------------------------------------------------------------ */

describe('PL-7 determinism', () => {
  it('two identical co-op runs with every card family live hash identically', () => {
    const once = (): number[] => {
      const r = rig(RAIL_3 | REFR_2 | ARC_1, 'wpn_beam', 6, REFR_3 | ARC_3 | RAIL_1);
      place(r.q, 175, 260);
      for (const x of [60, 100, 140, 180, 220]) foe(r.world, { xPx: x, yPx: 120, hpSub: 3_000 });
      foe(r.world, { xPx: 135, yPx: 60, radiusPx: 20, bossPart: true });
      missile(r.world, 150, 280);
      const hashes: number[] = [];
      for (let t = 0; t < 240; t++) {
        const p1 = t % 90 < 60 ? FOCUS_FIRE : FIRE | INPUT_BIT.LEFT;
        const p2 = t % 50 < 25 ? FIRE | INPUT_BIT.RIGHT : FIRE;
        stepWorld(r.world, p1, p2, QUIET);
        if (t % 20 === 19) hashes.push(computeStateHash(r.world));
      }
      return hashes;
    };
    const a = once();
    expect(once()).toEqual(a);
    expect(new Set(a).size).toBeGreaterThan(1);
  });
});
