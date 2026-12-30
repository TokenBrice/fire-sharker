/**
 * Overhauls v3 W8b / v4 W10a — PL-7 Prism Lancer (`wpn_beam`) Overhaul cards (docs/archive/plans/overhauls-v4.md §3,
 * overhauls-v3.md §4): one test per card for its bonus, the removed v3 costs (stage and boss), the Rail Cannon's
 * paused charge (and its downed-pilot reset), the per-card boss condition (stamp or hit-time refinement), the co-op
 * partner effects, the declared and realized floor / peak boss band of the end builds ([1.00×, 1.60×]), and a two-run
 * determinism check.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { ContentRegistry, SectorDef, WeaponId, WeaponLevel } from '@content/types';
import { WEAPON_UPGRADES, declaredBossFloorDeltaBps, declaredBossPeakDeltaBps, isLegalUpgradeMask, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { BPS_ONE } from '@sim/constants';
import { fxFromInt, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, allocEnemyBullet, allocPlayerShot, enemyJammedAt, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, computeStateHash, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { getLiveOverhaulContext } from '@sim/systems/combat';
import { FUSE_PAYLOAD, WEAPON_BEHAVIORS, type V07ShotSlotView, type WeaponBehaviorHandler } from '@sim/systems/weapons/index';
import {
  overhaulBossFloorTargetBps,
  overhaulBossPeakTargetBps,
  overhaulBossTargetBps,
} from '@sim/systems/weapons/shared';
import { createV07WorldInit } from '../helpers/worldInit';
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

const HANDLER = WEAPON_BEHAVIORS.wpn_beam as WeaponBehaviorHandler;
const REG_HELD = 0;
const REG_CHARGE = 1;
const REG_NODE0 = 3;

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

/** Steps with `p1` / `p2` held, pinning both pilots (unless they strafe) and every listed foe in place. */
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

/** Freshest primary of `p` (highest uid among `genDepth === 0` shots). */
function freshPrimary(world: WorldState): V07ShotSlotView {
  const primaries = beamShots(world).filter((s) => s.genDepth === 0);
  expect(primaries.length).toBeGreaterThan(0);
  return primaries.reduce((a, b) => (b.uid > a.uid ? b : a));
}

function condition(r: Rig, shot: V07ShotSlotView, e: EnemySlot): number {
  return HANDLER.bossConditionBps!(getLiveOverhaulContext(r.world, CONTENT_REGISTRY), r.p, shot, e);
}

function stageDamage(r: Rig, shot: V07ShotSlotView, e: EnemySlot, dmg: number): number {
  return HANDLER.hitDamageSub(getLiveOverhaulContext(r.world, CONTENT_REGISTRY), r.p, shot, e, dmg);
}

const FIRE = INPUT_BIT.FIRE;
const FOCUS_FIRE = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;
const tier6 = CONTENT_REGISTRY.weapons.wpn_beam.tiers[5]!;
const TIER6_TOTAL = tier6.emitters.reduce((sum, em) => sum + em.damageSub * em.count, 0);
/** Collimator rail: +40% of the whole Lv 6 volley. */
const RAIL_FULL = scaleBps(TIER6_TOTAL, 14_000);

/* ------------------------------------------------------------------ */
/* RAIL (FOCUS)                                                        */
/* ------------------------------------------------------------------ */

describe('PL-7 RAILBEAM (FOCUS)', () => {
  it('Collimator: focused fire fuses every lane into one double-width +40% rail; unfocused (and bare Focus) fires the tier', () => {
    const focused = rig(RAIL_1);
    run(focused, 1, FOCUS_FIRE);
    const rail = beamShots(focused.world);
    expect(rail).toHaveLength(1);
    expect(rail[0]!.radiusFx).toBe(tier6.emitters[0]!.hitboxRadiusFx * 2);
    expect(rail[0]!.damageSub).toBe(RAIL_FULL);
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

  it('Collimator Focus form: one lane while focused — an off-axis unit the outer wings hit unfocused is untouched while focused', () => {
    for (const [input, hit] of [[FIRE, true], [FOCUS_FIRE, false]] as const) {
      const r = rig(RAIL_1);
      const side = foe(r.world, { xPx: 160, yPx: 200, radiusPx: 3, hpSub: 1_000_000 });
      run(r, 30, input, 0, [side]);
      expect(side.hpSub < 1_000_000, `focused=${input === FOCUS_FIRE}`).toBe(hit);
    }
  });

  it('Collimator condition: the focused rail lands at the peak, an unfocused lane at the floor', () => {
    const r = rig(RAIL_1);
    const part = foe(r.world, { xPx: 135, yPx: 100, bossPart: true, radiusPx: 20 });
    run(r, 1, FOCUS_FIRE, 0, [part]);
    expect(condition(r, freshPrimary(r.world), part)).toBe(BPS_ONE);
    run(r, 4, FIRE, 0, [part]);
    expect(condition(r, freshPrimary(r.world), part)).toBe(0);
  });

  it('Harmonic Lock skips a submerged part and jams the exposed target behind it', () => {
    const r = rig(RAIL_2);
    const submerged = foe(r.world, { xPx: 135, yPx: 200, bossPart: true });
    submerged.bossPresence = 3;
    const visible = foe(r.world, { xPx: 135, yPx: 130 });
    run(r, 50, FOCUS_FIRE, 0, [submerged, visible]);
    expect(submerged.jamUntilTick).toBe(0);
    expect(enemyJammedAt(visible, r.world.tick)).toBe(true);
  });

  it('Harmonic Lock: a target held 45 ticks under the focused rail is fully jammed while held and recovers on release', () => {
    const r = rig(RAIL_2);
    const target = foe(r.world, { xPx: 135, yPx: 150 });
    run(r, 40, FOCUS_FIRE, 0, [target]);
    expect(enemyJammedAt(target, r.world.tick)).toBe(false);
    run(r, 10, FOCUS_FIRE, 0, [target]);
    expect(enemyJammedAt(target, r.world.tick)).toBe(true);
    expect(target.jamScaleBps).toBe(0);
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

  it('Harmonic Lock: the locked target takes +30% from all your fire (boss parts through the condition, not raw damage)', () => {
    const r = rig(RAIL_2);
    const target = foe(r.world, { xPx: 135, yPx: 150 });
    const bystander = foe(r.world, { xPx: 40, yPx: 150 });
    run(r, 50, FOCUS_FIRE, 0, [target, bystander]);
    const rail = freshPrimary(r.world);
    expect(stageDamage(r, rail, target, 1_000)).toBe(1_300);
    expect(stageDamage(r, rail, bystander, 1_000)).toBe(1_000);
    // A locked boss part: raw damage untouched, both RAIL cards' conditions met.
    const r2 = rig(RAIL_2);
    const part = foe(r2.world, { xPx: 135, yPx: 150, bossPart: true, radiusPx: 20 });
    run(r2, 20, FOCUS_FIRE, 0, [part]);
    // Focused rail on an unlocked part: Collimator met (swing 300), Harmonic Lock not (swing 500).
    expect(condition(r2, freshPrimary(r2.world), part)).toBe(3_750);
    run(r2, 30, FOCUS_FIRE, 0, [part]);
    expect(stageDamage(r2, freshPrimary(r2.world), part, 1_000)).toBe(1_000);
    expect(condition(r2, freshPrimary(r2.world), part)).toBe(BPS_ONE);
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
    run(r, 55, FOCUS_FIRE, 0, [underEcho, underPlane]);
    expect(beamShots(r.world).every((s) => s.originX === r.p.echoX)).toBe(true);
    expect(enemyJammedAt(underEcho, r.world.tick)).toBe(true);
    expect(enemyJammedAt(underPlane, r.world.tick)).toBe(false);
  });

  it('Rail Cannon: 20 focused volleys (60 t of focused fire) discharge a ×4 core-bypass slug; the charging rail keeps full power (v3 −30% removed)', () => {
    const r = rig(RAIL_3);
    const slugs = (): V07ShotSlotView[] => beamShots(r.world).filter((s) => s.coreArmorBypass);
    run(r, 55, FOCUS_FIRE);
    expect(slugs()).toHaveLength(0);
    // No charging cost: every focused rail volley is the full Collimator rail, as without Rail Cannon.
    expect(freshPrimary(r.world).damageSub).toBe(RAIL_FULL);
    run(r, 8, FOCUS_FIRE);
    expect(slugs()).toHaveLength(1);
    const slug = slugs()[0]!;
    expect(slug.damageSub).toBe(RAIL_FULL * 4);
    expect(slug.bossPartPierce).toBe(16);
    expect(slug.pierceRemaining).toBeGreaterThanOrEqual(90);
    expect(slug.isShrapnel).toBe(false);
    expect(Math.abs(slug.vy)).toBeGreaterThan(tier6.emitters[0]!.speedFx);
    expect(r.p.overhaulRegs[REG_CHARGE]).toBeLessThan(10);
    // Stage targets take the full rail too (no hit-time cost).
    const rail = beamShots(r.world).find((s) => s.shotClass === 1 && !s.coreArmorBypass)!;
    expect(stageDamage(r, rail, foe(r.world, { xPx: 30, yPx: 40 }), 10_000)).toBe(10_000);
    // Unfocused fire never charges.
    const free = rig(RAIL_3);
    run(free, 200, FIRE);
    expect(beamShots(free.world).filter((s) => s.coreArmorBypass)).toHaveLength(0);
    expect(free.p.overhaulRegs[REG_CHARGE]).toBe(0);
  });

  it('Rail Cannon: releasing Focus pauses the charge — 40 + 25 focused-fire ticks around a release discharge; the slug waits for Focus', () => {
    const r = rig(RAIL_3);
    const slugs = (): number => beamShots(r.world).filter((s) => s.coreArmorBypass).length;
    run(r, 40, FOCUS_FIRE);
    const charged = r.p.overhaulRegs[REG_CHARGE]!;
    expect(charged).toBeGreaterThanOrEqual(38);
    // Unfocused (firing or not) holds the charge exactly.
    run(r, 30, FIRE);
    expect(r.p.overhaulRegs[REG_CHARGE]).toBe(charged);
    run(r, 10, 0);
    expect(r.p.overhaulRegs[REG_CHARGE]).toBe(charged);
    expect(slugs()).toBe(0);
    // Focused fire resumes the charge: 60 cumulative ticks (20 volleys) discharge.
    run(r, 60 - charged + 4, FOCUS_FIRE);
    expect(slugs()).toBe(1);

    // A full charge released before its volley waits, held, and fires on the first focused volley.
    const held = rig(RAIL_3);
    held.p.overhaulRegs[REG_CHARGE] = 60;
    run(held, 30, FIRE);
    expect(beamShots(held.world).filter((s) => s.coreArmorBypass)).toHaveLength(0);
    expect(held.p.overhaulRegs[REG_CHARGE]).toBe(60);
    run(held, 3, FOCUS_FIRE);
    expect(beamShots(held.world).filter((s) => s.coreArmorBypass)).toHaveLength(1);
  });

  it('Rail Cannon: a downed pilot drops the charge (and a build without the card never holds one)', () => {
    const r = rig(RAIL_3);
    run(r, 40, FOCUS_FIRE);
    expect(r.p.overhaulRegs[REG_CHARGE]).toBeGreaterThan(30);
    r.p.status = 'DownedBeacon';
    run(r, 1, 0);
    expect(r.p.overhaulRegs[REG_CHARGE]).toBe(0);
    // The 3-tick deathbomb window keeps it (the orbiter rule).
    const bomb = rig(RAIL_3);
    run(bomb, 40, FOCUS_FIRE);
    const charge = bomb.p.overhaulRegs[REG_CHARGE]!;
    bomb.p.status = 'PendingDeathbomb';
    bomb.p.focused = false;
    WEAPON_BEHAVIORS.wpn_beam.stepPilot(getLiveOverhaulContext(bomb.world, CONTENT_REGISTRY), bomb.p);
    expect(bomb.p.overhaulRegs[REG_CHARGE]).toBe(charge);
    const none = rig(RAIL_2);
    none.p.overhaulRegs[REG_CHARGE] = 30;
    run(none, 1, FOCUS_FIRE);
    expect(none.p.overhaulRegs[REG_CHARGE]).toBe(0);
  });

  it('Rail Cannon condition: every focused rail and slug lands at the peak from its first volley; unfocused lanes at the floor', () => {
    const r = rig(RAIL_3);
    run(r, 1, FOCUS_FIRE);
    const early = freshPrimary(r.world);
    expect(early.conditionBps).toBe(BPS_ONE);
    run(r, 65, FOCUS_FIRE);
    const slug = beamShots(r.world).find((s) => s.coreArmorBypass)!;
    expect(slug.conditionBps).toBe(BPS_ONE);
    // Blend: Collimator (300) and Rail Cannon (2_250) met by any focused shot, Harmonic Lock (500) unmet on a fresh part.
    const part = foe(r.world, { xPx: 30, yPx: 100, bossPart: true, radiusPx: 10 });
    const met = Math.trunc(((300 + 2_250) * BPS_ONE) / 3_050);
    expect(condition(r, early, part)).toBe(met);
    expect(condition(r, slug, part)).toBe(met);
    run(r, 4, FIRE);
    expect(condition(r, freshPrimary(r.world), part)).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* REFRACTION (FLIGHT)                                                 */
/* ------------------------------------------------------------------ */

describe('PL-7 REFRACTION (FLIGHT)', () => {
  it('Strafe Prism: strafing unfocused bends every side lane up to 30° into the strafe (the core lane stays straight); standing still or FOCUS keeps it straight', () => {
    const r = rig(REFR_1);
    run(r, 20, FIRE | INPUT_BIT.RIGHT);
    expect(r.p.steerBps).toBe(10_000);
    const fresh = beamShots(r.world).filter((s) => s.ageTicks <= 3);
    expect(fresh.filter((s) => s.shotClass === 1).length).toBeGreaterThan(0);
    expect(fresh.filter((s) => s.shotClass !== 1).length).toBeGreaterThan(0);
    for (const s of fresh) {
      if (s.shotClass === 1) {
        expect(s.angleAng).toBe(768);
        expect(s.vx).toBe(0);
      } else {
        expect(s.angleAng).toBe(768 + 85);
        expect(s.vx).toBeGreaterThan(0);
      }
    }
    const left = rig(REFR_1);
    run(left, 20, FIRE | INPUT_BIT.LEFT);
    const freshLeft = beamShots(left.world).filter((x) => x.ageTicks <= 3);
    expect(freshLeft.length).toBeGreaterThan(0);
    for (const s of freshLeft) expect(s.angleAng).toBe(s.shotClass === 1 ? 768 : 768 - 85);
    // Focus pressed mid-strafe straightens the very next volley (the lean eases out, but focused fire never leans).
    const pressed = rig(REFR_1);
    run(pressed, 20, FIRE | INPUT_BIT.RIGHT);
    run(pressed, 3, FOCUS_FIRE | INPUT_BIT.RIGHT);
    expect(pressed.p.steerBps).toBeGreaterThan(0);
    expect(freshPrimary(pressed.world).firedFocused).toBe(true);
    for (const s of beamShots(pressed.world).filter((x) => x.firedFocused)) expect(s.vx).toBe(0);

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

  it('Strafe Prism: a still, unfocused lane keeps full damage (v3 −20% removed) and only selects the boss floor', () => {
    const r = rig(REFR_1);
    const e = foe(r.world, { xPx: 30, yPx: 60 });
    const part = foe(r.world, { xPx: 240, yPx: 60, bossPart: true });
    run(r, 20, FIRE, 0, [e, part]);
    const still = freshPrimary(r.world);
    expect(still.conditionBps).toBe(0);
    expect(stageDamage(r, still, e, 1_000)).toBe(1_000);
    expect(stageDamage(r, still, part, 1_000)).toBe(1_000);
    // On bosses the still beam sits on the floor (≥ 0: never below the plain weapon); moving reaches the peak.
    expect(condition(r, still, part)).toBe(0);
    run(r, 3, FIRE | INPUT_BIT.RIGHT, 0, [e, part]);
    const moving = freshPrimary(r.world);
    expect(moving.conditionBps).toBe(BPS_ONE);
    expect(stageDamage(r, moving, e, 1_000)).toBe(1_000);
    expect(condition(r, moving, part)).toBe(BPS_ONE);
  });

  it('Prism Split: a lane hit splits into two ±25° non-boss rays that split once more, capped at 24 live rays', () => {
    const r = rig(REFR_2);
    foe(r.world, { xPx: 135, yPx: 230, radiusPx: 6 });
    foe(r.world, { xPx: 135, yPx: 120, radiusPx: 70 });
    run(r, 12, FIRE);
    const rays = beamShots(r.world).filter((s) => s.genDepth === 1);
    expect(rays.length).toBeGreaterThanOrEqual(2);
    for (const ray of rays) {
      expect(ray.isShrapnel).toBe(true);
      expect(ray.fusePayloadKind).toBe(FUSE_PAYLOAD.SPLIT);
    }
    expect(rays.some((s) => s.tendrilIdx === 0 && [768 - 71, 768 + 71].includes(s.angleAng))).toBe(true);
    // Second generation: rays of a split ray carry a quarter of the lane and never split again.
    const second = rays.filter((s) => s.tendrilIdx === 1);
    expect(second.length).toBeGreaterThanOrEqual(2);
    expect(second.some((s) => s.damageSub === scaleBps(scaleBps(tier6.emitters[0]!.damageSub, 5_000), 5_000))).toBe(true);
    run(r, 60, FIRE);
    expect(beamShots(r.world).filter((s) => s.genDepth === 1).length).toBeLessThanOrEqual(24);
    // Strafe Prism alone never splits.
    const plain = rig(REFR_1);
    foe(plain.world, { xPx: 135, yPx: 200, radiusPx: 12 });
    run(plain, 30, FIRE);
    expect(beamShots(plain.world).filter((s) => s.genDepth === 1)).toHaveLength(0);
  });

  it('Mirror Walls: lanes carry two wall bounces, and a bent lane reflects off the side wall', () => {
    const r = rig(REFR_3);
    place(r.p, 250, 340);
    run(r, 24, FIRE | INPUT_BIT.RIGHT);
    const lanes = beamShots(r.world).filter((s) => s.genDepth === 0);
    expect(lanes.every((s) => s.ricochetRemaining <= 2)).toBe(true);
    expect(lanes.some((s) => s.ricochetRemaining === 2)).toBe(true);
    expect(lanes.some((s) => s.ricochetRemaining < 2 && s.vx < 0), 'a lane bounced back off the right wall').toBe(true);
    const noWalls = rig(REFR_2);
    place(noWalls.p, 250, 340);
    run(noWalls, 24, FIRE | INPUT_BIT.RIGHT);
    expect(beamShots(noWalls.world).some((s) => s.vx < 0)).toBe(false);
  });

  it('Mirror Walls: a bounced segment deals +50% to stage enemies and meets its boss condition; a straight one does not', () => {
    const r = rig(REFR_3);
    const e = foe(r.world, { xPx: 30, yPx: 60 });
    const part = foe(r.world, { xPx: 240, yPx: 60, bossPart: true });
    run(r, 3, FIRE | INPUT_BIT.RIGHT, 0, [e, part]);
    const lane = freshPrimary(r.world);
    expect(lane.ricochetRemaining).toBe(2);
    expect(stageDamage(r, lane, e, 1_000)).toBe(1_000);
    // Moving, unbounced: Strafe Prism (300) met, Mirror Walls (200) not.
    expect(condition(r, lane, part)).toBe(6_000);
    lane.ricochetRemaining = 1;
    expect(stageDamage(r, lane, e, 1_000)).toBe(1_500);
    expect(stageDamage(r, lane, part, 1_000)).toBe(1_000);
    expect(condition(r, lane, part)).toBe(BPS_ONE);
  });

  it('Mirror Walls co-op: a lane entering the partner plane refracts into a 5-ray non-boss fan from the partner', () => {
    const r = rig(REFR_3, 'wpn_spread');
    place(r.q, 135, 220);
    run(r, 10, FIRE);
    const fan = beamShots(r.world).filter((s) => s.genDepth === 1);
    expect(fan.length).toBeGreaterThanOrEqual(5);
    expect(new Set(fan.map((s) => s.angleAng))).toEqual(new Set([768 - 102, 768 - 51, 768, 768 + 51, 768 + 102]));
    expect(fan.every((s) => s.isShrapnel)).toBe(true);
    // Without the capstone, nothing refracts.
    const without = rig(REFR_2, 'wpn_spread');
    place(without.q, 135, 220);
    run(without, 10, FIRE);
    expect(beamShots(without.world).filter((s) => s.genDepth === 1)).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* ARC (ROLE)                                                          */
/* ------------------------------------------------------------------ */

/** One arc pulse at Lv 6: a 6-tick window of tier damage at ×1 (Tesla Link doubles the old 50% pulse). */
const PULSE_SUB = (TIER6_TOTAL * 6) / 3;

describe('PL-7 ARC (ROLE)', () => {
  it('Tesla Link co-op: a ×2 arc to the partner within 180 px hurts and jams air it crosses and cuts ordnance; out of range it is gone', () => {
    const r = rig(ARC_1, 'wpn_spread');
    place(r.p, 60, 300);
    place(r.q, 230, 300);
    const air = foe(r.world, { xPx: 145, yPx: 300, hpSub: 1_000_000 });
    const ground = foe(r.world, { xPx: 100, yPx: 300, hpSub: 1_000_000, layer: 'ground' });
    const m = missile(r.world, 200, 300);
    run(r, 6, 0, 0, [air, ground]);
    expect(1_000_000 - air.hpSub).toBe(PULSE_SUB);
    expect(enemyJammedAt(air, r.world.tick)).toBe(true);
    expect(air.jamScaleBps).toBe(0);
    expect(ground.hpSub).toBe(1_000_000);
    expect(m.active).toBe(false);

    const far = rig(ARC_1, 'wpn_spread');
    place(far.p, 40, 300);
    place(far.q, 230, 300);
    const out = foe(far.world, { xPx: 135, yPx: 300, hpSub: 1_000_000 });
    run(far, 30, 0, 0, [out]);
    expect(out.hpSub).toBe(1_000_000);
  });

  it('N14-7: Tesla Arc never damages or jams intangible/submerged air enemies', () => {
    const r = rig(ARC_1, 'wpn_spread');
    place(r.p, 60, 300);
    place(r.q, 230, 300);
    const hiddenAir = foe(r.world, { xPx: 145, yPx: 300, hpSub: 1_000_000, layer: 'air' });
    hiddenAir.bossPresence = 3;
    const exposed = foe(r.world, { xPx: 180, yPx: 300, hpSub: 1_000_000, layer: 'air' });
    run(r, 6, 0, 0, [hiddenAir, exposed]);
    expect(hiddenAir.hpSub).toBe(1_000_000);
    expect(hiddenAir.jamUntilTick).toBe(0);
    expect(enemyJammedAt(hiddenAir, r.world.tick)).toBe(false);
    expect(exposed.hpSub).toBeLessThan(1_000_000);
    expect(enemyJammedAt(exposed, r.world.tick)).toBe(true);

    // Direct pulse tick with `submergedState = 1` (breach-cycle submerged air unit).
    const submerged = foe(r.world, { xPx: 110, yPx: 300, hpSub: 1_000_000, layer: 'air' });
    submerged.submergedState = 1;
    r.world.tick = 12;
    HANDLER.stepPilot(getLiveOverhaulContext(r.world, QUIET), r.p);
    expect(submerged.hpSub).toBe(1_000_000);
    expect(submerged.jamUntilTick).toBe(0);
    expect(enemyJammedAt(submerged, r.world.tick)).toBe(false);
  });

  it('ARC keeps the full main beam (v3 Tesla Link −20% / Tesla Web −35% removed): lanes, rail and split rays', () => {
    for (const mask of [0, ARC_1, ARC_2, ARC_3]) {
      const r = rig(mask);
      run(r, 1, FIRE);
      const core = beamShots(r.world).find((s) => s.shotClass === 1)!;
      expect(core.damageSub, `${mask}`).toBe(tier6.emitters[0]!.damageSub);
      const air = foe(r.world, { xPx: 30, yPx: 40 });
      const part = foe(r.world, { xPx: 240, yPx: 40, radiusPx: 20, bossPart: true });
      expect(stageDamage(r, core, air, 10_000), `${mask}`).toBe(10_000);
      expect(stageDamage(r, core, part, 10_000), `${mask}`).toBe(10_000);
    }
    const rail = rig(RAIL_1 | ARC_3);
    run(rail, 1, FOCUS_FIRE);
    const railShot = freshPrimary(rail.world);
    expect(railShot.damageSub).toBe(RAIL_FULL);
    expect(stageDamage(rail, railShot, foe(rail.world, { xPx: 30, yPx: 40 }), RAIL_FULL)).toBe(RAIL_FULL);
    // Prism rays split from a primary carry half of the full lane.
    const split = rig(REFR_2 | ARC_3);
    foe(split.world, { xPx: 135, yPx: 230, radiusPx: 6 });
    run(split, 12, FIRE);
    const first = beamShots(split.world).filter((s) => s.genDepth === 1 && s.tendrilIdx === 0);
    expect(first.length).toBeGreaterThan(0);
    expect(first.some((s) => s.damageSub === scaleBps(tier6.emitters[0]!.damageSub, 5_000))).toBe(true);
    // No ARC card carries a main-beam damage param any more.
    for (const id of ['wu_beam_arc_1', 'wu_beam_arc_2', 'wu_beam_arc_3', 'wu_beam_rail_3', 'wu_beam_refr_1'] as const) {
      expect(WEAPON_UPGRADES[id].params.farDamageBps, id).toBeUndefined();
    }
  });

  it('Tesla Link solo: a core kill drops a node; the plane arcs to it and the node expires after 180 ticks', () => {
    const r = rig(ARC_1);
    foe(r.world, { xPx: 135, yPx: 200, hpSub: 1 });
    run(r, 12, FIRE);
    expect(r.p.overhaulRegs.slice(REG_NODE0).filter((n) => n !== 0)).toHaveLength(1);
    const victim = foe(r.world, { xPx: 135, yPx: 250, hpSub: 1_000_000 });
    run(r, 30, 0, 0, [victim]);
    expect(victim.hpSub).toBeLessThan(1_000_000);
    run(r, 160, 0, 0, [victim]);
    expect(r.p.overhaulRegs.slice(REG_NODE0).every((n) => n === 0)).toBe(true);
    // Linked to a partner, the core drops no node.
    const coop = rig(ARC_1, 'wpn_spread');
    place(coop.q, 160, 300);
    foe(coop.world, { xPx: 135, yPx: 200, hpSub: 1 });
    run(coop, 12, FIRE);
    expect(coop.p.overhaulRegs.slice(REG_NODE0).every((n) => n === 0)).toBe(true);
  });

  it('Live Nodes: arcs hit ground, every kill drops a node (partner or not), and nodes slow bullets to 60% within 24 px', () => {
    const r = rig(ARC_2, 'wpn_spread');
    place(r.q, 235, 300);
    const ground = foe(r.world, { xPx: 160, yPx: 300, hpSub: 1_000_000, layer: 'ground' });
    const weak = foe(r.world, { xPx: 200, yPx: 300, hpSub: 100 });
    run(r, 30, 0, 0, [ground]);
    expect(ground.hpSub).toBeLessThan(1_000_000);
    expect(weak.hpSub).toBe(0);
    expect(r.p.overhaulRegs.slice(REG_NODE0).filter((n) => n !== 0)).toHaveLength(1);
    const fields = r.world.slowFields.filter((f) => f.active && f.ownerPilot === 0);
    expect(fields).toHaveLength(1);
    expect([fields[0]!.kind, fields[0]!.radiusFx, fields[0]!.scaleBps]).toEqual([0, 6_144, 6_000]);
    // A lane kill drops a node even while the partner link is live.
    foe(r.world, { xPx: 135, yPx: 150, hpSub: 1 });
    run(r, 12, FIRE, 0, [ground]);
    expect(r.p.overhaulRegs.slice(REG_NODE0).filter((n) => n !== 0)).toHaveLength(2);
    // Tesla Link alone registers no slow field.
    const one = rig(ARC_1);
    foe(one.world, { xPx: 135, yPx: 200, hpSub: 1 });
    run(one, 12, FIRE);
    expect(one.world.slowFields.filter((f) => f.active)).toHaveLength(0);
  });

  it('Tesla Web: up to 5 nodes live 360 ticks, link to each other (shocking what crosses) and slow bullets to 50% along links', () => {
    const r = rig(ARC_3);
    for (const x of [30, 70, 110, 150, 190, 230]) foe(r.world, { xPx: x, yPx: 100, hpSub: 1 });
    // Sweep the core across the row of weak foes (each kill drops a node; the 6th replaces the oldest).
    for (const x of [30, 70, 110, 150, 190, 230]) {
      place(r.p, x, 300);
      run(r, 20, FIRE);
    }
    const nodes = r.p.overhaulRegs.slice(REG_NODE0).filter((n) => n !== 0);
    expect(nodes).toHaveLength(5);
    expect(Math.max(...nodes.map((n) => n >> 18))).toBeGreaterThan(300);
    // Plane far away: only node-node links can reach a foe on the row.
    place(r.p, 135, 350);
    const between = foe(r.world, { xPx: 130, yPx: 100, hpSub: 1_000_000 });
    run(r, 12, 0, 0, [between]);
    expect(between.hpSub).toBeLessThan(1_000_000);
    const links = r.world.slowFields.filter((f) => f.active && f.kind === 1);
    expect(links.length).toBeGreaterThan(0);
    expect(links.every((f) => f.scaleBps === 5_000)).toBe(true);
    expect(r.world.slowFields.filter((f) => f.active && f.ownerPilot === 0).length).toBeLessThanOrEqual(4);
  });

  it('arcs never touch boss parts; a part touching a node or an arc meets the ARC condition', () => {
    const r = rig(ARC_3, 'wpn_spread');
    place(r.q, 235, 300);
    const part = foe(r.world, { xPx: 185, yPx: 300, bossPart: true, radiusPx: 12 });
    run(r, 60, 0, 0, [part]);
    expect(part.hpSub).toBe(2_000_000_000);

    const solo = rig(ARC_2);
    const far = foe(solo.world, { xPx: 135, yPx: 60, bossPart: true, radiusPx: 12 });
    run(solo, 3, FIRE, 0, [far]);
    const lane = freshPrimary(solo.world);
    expect(condition(solo, lane, far)).toBe(0);
    solo.p.overhaulRegs[REG_NODE0] = (100 << 18) | (70 << 9) | 140;
    expect(condition(solo, lane, far)).toBe(BPS_ONE);
  });
});

/* ------------------------------------------------------------------ */
/* Boss band + calibration model                                       */
/* ------------------------------------------------------------------ */

/**
 * Boss-part damage over 300 ticks (after a 60-tick warm-up) at `distPx` above the plane, with every boss hit forced to
 * condition `forced` (`null`: the live conditions). At the gate's 346 px row the plane is clamped back every tick (it
 * never reads as still), so live checks fly at 300 px.
 */
function bossDamage(mask: number, distPx: number, focused: boolean, forced: number | null, yPx = 346): number {
  const own = Object.prototype.hasOwnProperty.call(HANDLER, 'bossConditionBps');
  const previous = HANDLER.bossConditionBps;
  if (forced !== null) HANDLER.bossConditionBps = () => forced;
  try {
    const r = rig(mask);
    place(r.p, 135, yPx);
    const part = foe(r.world, { xPx: 135, yPx: yPx - distPx, radiusPx: 20, bossPart: true });
    let dealt = 0;
    for (let t = 0; t < 360; t++) {
      const before = part.hpSub;
      stepWorld(r.world, focused ? FOCUS_FIRE : FIRE, 0, QUIET);
      if (t >= 60) dealt += before - part.hpSub;
      part.x = part.spawnX;
      part.y = part.spawnY;
      part.active = true;
      part.hpSub = 2_000_000_000;
      place(r.p, 135, yPx);
    }
    return dealt;
  } finally {
    if (own && previous !== undefined) HANDLER.bossConditionBps = previous;
    else delete HANDLER.bossConditionBps;
  }
}

const ownsRailCannon = (mask: number): boolean => (mask & RAIL_3) === RAIL_3;

/** The 12 legal 5-pick end builds, by family ranks. */
const END_BUILDS: readonly (readonly [string, number])[] = [
  ['Rail Cannon + REFR II', RAIL_3 | REFR_2],
  ['Rail Cannon + ARC II', RAIL_3 | ARC_2],
  ['Rail Cannon + REFR I + ARC I', RAIL_3 | REFR_1 | ARC_1],
  ['Mirror Walls + RAIL II', REFR_3 | RAIL_2],
  ['Mirror Walls + ARC II', REFR_3 | ARC_2],
  ['Mirror Walls + RAIL I + ARC I', REFR_3 | RAIL_1 | ARC_1],
  ['Tesla Web + RAIL II', ARC_3 | RAIL_2],
  ['Tesla Web + REFR II', ARC_3 | REFR_2],
  ['Tesla Web + RAIL I + REFR I', ARC_3 | RAIL_1 | REFR_1],
  ['RAIL II + REFR II + ARC I', RAIL_2 | REFR_2 | ARC_1],
  ['RAIL II + REFR I + ARC II', RAIL_2 | REFR_1 | ARC_2],
  ['RAIL I + REFR II + ARC II', RAIL_1 | REFR_2 | ARC_2],
];

describe('PL-7 boss band and calibration', () => {
  it('declares floor / peak targets inside [1.00×, 1.60×]: every card floor ≥ 0, Rail Cannon peaks at 1.60×, every floor clears the 70 s TTK ceiling', () => {
    for (const id of Object.keys(WEAPON_UPGRADES) as WeaponUpgradeId[]) {
      if (!id.startsWith('wu_beam_')) continue;
      expect(declaredBossFloorDeltaBps('wpn_beam', 1 << WEAPON_UPGRADES[id].bit), id).toBeGreaterThanOrEqual(0);
    }
    const peaks: Record<string, number> = {};
    for (const [label, mask] of END_BUILDS) {
      const floor = BPS_ONE + declaredBossFloorDeltaBps('wpn_beam', mask);
      const peak = BPS_ONE + declaredBossPeakDeltaBps('wpn_beam', mask);
      expect(floor, label).toBeGreaterThanOrEqual(BPS_ONE);
      expect(peak, label).toBeLessThanOrEqual(16_000);
      expect(peak, label).toBeGreaterThanOrEqual(floor);
      // The live targets are never clipped by the 16_000 ceiling.
      expect(overhaulBossPeakTargetBps(CONTENT_REGISTRY, 'wpn_beam', mask), label).toBe(peak);
      expect(overhaulBossFloorTargetBps(CONTENT_REGISTRY, 'wpn_beam', mask), label).toBe(floor);
      peaks[label] = peak;
    }
    for (const label of ['Rail Cannon + REFR II', 'Rail Cannon + ARC II', 'Rail Cannon + REFR I + ARC I']) expect(peaks[label]).toBe(16_000);
    // The 70 s TTK ceiling binds the PL-7 floors: every 3-pick build ≥ 1.145×, every end build ≥ 1.245×.
    for (const [label, mask] of END_BUILDS) expect(BPS_ONE + declaredBossFloorDeltaBps('wpn_beam', mask), label).toBeGreaterThanOrEqual(12_450);
    for (const mask of [RAIL_3, REFR_3, ARC_3, RAIL_2 | REFR_1, RAIL_1 | REFR_1 | ARC_1, REFR_2 | ARC_1]) {
      expect(BPS_ONE + declaredBossFloorDeltaBps('wpn_beam', mask), `0b${mask.toString(2)}`).toBeGreaterThanOrEqual(11_450);
    }
  });

  it('the condition blend lands each hit on floor + Σ swing × condition exactly', () => {
    const mask = RAIL_3 | REFR_2;
    // A moving, unfocused lane: Strafe Prism (300) met; Collimator (300), Harmonic Lock (500), Rail Cannon (2_250) unmet.
    const moving = Math.trunc((300 * BPS_ONE) / 3_350);
    expect(Math.abs(overhaulBossTargetBps(CONTENT_REGISTRY, 'wpn_beam', mask, moving) - (BPS_ONE + 2_650 + 300))).toBeLessThanOrEqual(1);
    // A focused rail on an unlocked part: everything but Harmonic Lock (500) met.
    const rail = Math.trunc(((300 + 300 + 2_250) * BPS_ONE) / 3_350);
    expect(Math.abs(overhaulBossTargetBps(CONTENT_REGISTRY, 'wpn_beam', mask, rail) - (BPS_ONE + 2_650 + 2_850))).toBeLessThanOrEqual(1);
  });

  it('end builds realize their declared floor and peak (±3%) in both FOCUS states at 60 px', () => {
    for (const focused of [false, true]) {
      const bare = bossDamage(0, 60, focused, null);
      for (const [label, mask] of END_BUILDS) {
        for (const [state, c] of [['floor', 0], ['peak', BPS_ONE]] as const) {
          const declared = (BPS_ONE + (state === 'floor' ? declaredBossFloorDeltaBps('wpn_beam', mask) : declaredBossPeakDeltaBps('wpn_beam', mask))) / BPS_ONE;
          const ratio = bossDamage(mask, 60, focused, c) / bare;
          const tag = `${label} focused=${focused} ${state} ${ratio.toFixed(3)} vs ${declared}`;
          expect(ratio, tag).toBeGreaterThanOrEqual(Math.max(1, declared - 0.03));
          expect(ratio, tag).toBeLessThanOrEqual(Math.min(1.6, declared + 0.03));
        }
      }
    }
  }, 120_000);

  it('live conditions: held Focus on one part reaches the Rail Cannon peak; still, unfocused fire sits on the floor', () => {
    const mask = RAIL_3 | REFR_2;
    for (const dist of [60, 140]) {
      const focusedBare = bossDamage(0, dist, true, null, 300);
      const peak = bossDamage(mask, dist, true, null, 300) / focusedBare;
      expect(peak, `peak @${dist}`).toBeGreaterThan(1.55);
      expect(peak, `peak @${dist}`).toBeLessThanOrEqual(1.6);
      const freeBare = bossDamage(0, dist, false, null, 300);
      const floor = bossDamage(mask, dist, false, null, 300) / freeBare;
      expect(floor, `floor @${dist}`).toBeGreaterThan(1.235);
      expect(floor, `floor @${dist}`).toBeLessThan(1.295);
    }
  }, 60_000);

  it('a broken Focus rhythm (40 t focused, 20 t free) keeps the paused-charge slugs: live Rail Cannon builds stay in [1.00×, 1.60×]', () => {
    const rhythm = (t: number): number => (t % 60 < 40 ? FOCUS_FIRE : FIRE);
    const dealt = (mask: number): { dmg: number; slugs: number } => {
      const r = rig(mask);
      const part = foe(r.world, { xPx: 135, yPx: 240, radiusPx: 20, bossPart: true });
      let dmg = 0;
      let slugs = 0;
      for (let t = 0; t < 600; t++) {
        const before = part.hpSub;
        const was = r.p.overhaulRegs[REG_CHARGE]!;
        stepWorld(r.world, rhythm(t), 0, QUIET);
        if (mask !== 0 && r.p.overhaulRegs[REG_CHARGE]! < was) slugs += 1;
        if (t >= 60) dmg += before - part.hpSub;
        part.x = part.spawnX;
        part.y = part.spawnY;
        part.active = true;
        part.hpSub = 2_000_000_000;
        place(r.p, 135, 300);
      }
      return { dmg, slugs };
    };
    const bare = dealt(0).dmg;
    for (const [label, mask] of END_BUILDS.filter(([, m]) => ownsRailCannon(m))) {
      const live = dealt(mask);
      // 400 focused ticks over 600: the paused charge fires 6 slugs (a resetting charge would fire none).
      expect(live.slugs, label).toBeGreaterThanOrEqual(6);
      const ratio = live.dmg / bare;
      expect(ratio, `${label} ${ratio.toFixed(3)}`).toBeGreaterThanOrEqual(1);
      expect(ratio, `${label} ${ratio.toFixed(3)}`).toBeLessThanOrEqual(1.6);
    }
  }, 60_000);

  it('the boss expectation models the bare lanes, the +40% rail, the full-power charging rail and the averaged slug', () => {
    const geo = { cx: fxFromInt(135), cy: fxFromInt(300), tx: fxFromInt(135), ty: fxFromInt(200), tr: fxFromInt(20) };
    const bare = HANDLER.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, 0, geo, false);
    expect(HANDLER.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, 0, geo, true)).toBe(bare);
    expect(HANDLER.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, RAIL_3 | REFR_2, geo, false)).toBe(bare);
    // Only the lanes whose column crosses the 20 px part count (the ±25 px outer wings miss it).
    const onPart = tier6.emitters.filter((em) => Math.abs(em.offsetXFx ?? 0) < geo.tr + em.hitboxRadiusFx);
    expect(bare).toBe(onPart.reduce((sum, em) => sum + em.damageSub * BPS_ONE, 0));
    expect(HANDLER.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, ARC_2 | REFR_2, geo, false)).toBe(bare);
    expect(HANDLER.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, RAIL_1, geo, true)).toBe(RAIL_FULL * BPS_ONE);
    expect(HANDLER.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, RAIL_1 | ARC_3, geo, true)).toBe(RAIL_FULL * BPS_ONE);
    expect(HANDLER.bossVolleyExpectation(CONTENT_REGISTRY, tier6, 6, RAIL_3, geo, true)).toBe(
      RAIL_FULL * BPS_ONE + Math.trunc((RAIL_FULL * 4 * BPS_ONE) / 20),
    );
  });
});

/* ------------------------------------------------------------------ */
/* Council W10d: motion and Fire-rhythm band cells                     */
/* ------------------------------------------------------------------ */

/** Every legal mask that owns `card` (the band covers partial builds as well as end builds). */
function legalMasksOwning(card: number): number[] {
  const out: number[] = [];
  for (let m = 1; m < 1 << 9; m++) if ((m & card) === card && isLegalUpgradeMask(m)) out.push(m);
  return out;
}

/**
 * Runs `measure` with every PL-7 boss hit forced to condition `forced` (`null` = the live conditions); the handler's
 * hook is restored after the call.
 */
function withCondition<T>(forced: number | null, measure: () => T): T {
  const own = Object.prototype.hasOwnProperty.call(HANDLER, 'bossConditionBps');
  const previous = HANDLER.bossConditionBps;
  if (forced !== null) HANDLER.bossConditionBps = () => forced;
  try {
    return measure();
  } finally {
    if (own && previous !== undefined) HANDLER.bossConditionBps = previous;
    else delete HANDLER.bossConditionBps;
  }
}

/** Boss-part damage over `ticks` (after `warmup`) on a pinned 20 px turret, with `input(t)` held and `after(r)` each tick. */
function partDamage(mask: number, partYPx: number, ticks: number, warmup: number, input: (t: number) => number, after: (r: Rig) => void): number {
  const r = rig(mask);
  place(r.p, 135, 300);
  const part = foe(r.world, { xPx: 135, yPx: partYPx, radiusPx: 20, bossPart: true });
  let dealt = 0;
  for (let t = 0; t < warmup + ticks; t++) {
    const before = part.hpSub;
    stepWorld(r.world, input(t), 0, QUIET);
    if (t >= warmup) dealt += before - part.hpSub;
    part.x = part.spawnX;
    part.y = part.spawnY;
    part.active = true;
    part.hpSub = 2_000_000_000;
    after(r);
  }
  return dealt;
}

type Motion = 'weave' | 'hold';
const WEAVE_HALF_TICKS = 60;

/**
 * Unfocused boss damage with the 20 px part `distPx` straight above the plane's start. `weave`: the plane flies right
 * 30 t, then alternates 60 t left / 60 t right (about ±80 px, 1 s each way); `hold`: RIGHT held on a plane pinned under
 * the part (full lean, the gate's pinned pilot).
 */
function motionDamage(mask: number, distPx: number, motion: Motion): number {
  const input = (t: number): number => {
    if (motion === 'hold') return FIRE | INPUT_BIT.RIGHT;
    return FIRE | ((t + WEAVE_HALF_TICKS / 2) % (2 * WEAVE_HALF_TICKS) < WEAVE_HALF_TICKS ? INPUT_BIT.RIGHT : INPUT_BIT.LEFT);
  };
  const after = (r: Rig): void => {
    if (motion === 'hold') place(r.p, 135, 300);
    else r.p.y = fxFromInt(300);
  };
  return partDamage(mask, 300 - distPx, 480, 30, input, after);
}

describe('PL-7 council W10d band cells', () => {
  it('Strafe Prism lean keeps the plain beam on the part ahead: weave and held-strafe cells at 60 / 140 / 250 px realize [1.00×, 1.60×] for every legal mask that owns it', () => {
    const masks = legalMasksOwning(REFR_1);
    expect(masks.length).toBeGreaterThan(20);
    let lo = Infinity;
    let hi = 0;
    for (const motion of ['weave', 'hold'] as const) {
      for (const dist of [60, 140, 250]) {
        const bare = motionDamage(0, dist, motion);
        expect(bare, `${motion} @${dist}`).toBeGreaterThan(0);
        for (const mask of masks) {
          for (const [state, forced] of [['floor', 0], ['peak', BPS_ONE], ['live', null]] as const) {
            const ratio = withCondition(forced, () => motionDamage(mask, dist, motion)) / bare;
            const tag = `0b${mask.toString(2)} ${motion} @${dist} ${state} ${ratio.toFixed(3)}`;
            expect(ratio, tag).toBeGreaterThanOrEqual(1);
            expect(ratio, tag).toBeLessThanOrEqual(1.6);
            lo = Math.min(lo, ratio);
            hi = Math.max(hi, ratio);
          }
        }
      }
    }
    // The council cells (70d7d09) read 0.15–0.67× weaving and 0–0.24× on a held strafe; the lean now costs at most a
    // fringe volley or two per pass.
    expect(lo).toBeGreaterThan(1.0);
    expect(hi).toBeLessThanOrEqual(1.6);
  }, 300_000);

  it('Rail Cannon charges per focused volley fired: Focus held with Fire 30 t on / 30 t off, and 40 t / 20 t Focus with Fire held, stay in [1.00×, 1.60×] for every legal mask that owns it', () => {
    const rhythms: readonly (readonly [string, (t: number) => number])[] = [
      ['fire 30/30 under held Focus', (t) => (t % 60 < 30 ? FOCUS_FIRE : INPUT_BIT.FOCUS)],
      ['focus 40/20 under held Fire', (t) => (t % 60 < 40 ? FOCUS_FIRE : FIRE)],
    ];
    const masks = legalMasksOwning(RAIL_3);
    expect(masks.length).toBeGreaterThan(5);
    for (const [label, input] of rhythms) {
      const pin = (r: Rig): void => place(r.p, 135, 300);
      const bare = partDamage(0, 240, 600, 60, input, pin);
      for (const mask of masks) {
        for (const [state, forced] of [['floor', 0], ['peak', BPS_ONE], ['live', null]] as const) {
          const ratio = withCondition(forced, () => partDamage(mask, 240, 600, 60, input, pin)) / bare;
          const tag = `0b${mask.toString(2)} ${label} ${state} ${ratio.toFixed(3)}`;
          expect(ratio, tag).toBeGreaterThanOrEqual(1);
          expect(ratio, tag).toBeLessThanOrEqual(1.6);
        }
      }
    }
  }, 120_000);

  it('Rail Cannon: a held Focus without Fire banks nothing; each focused volley adds the tier cooldown (20 volleys per slug)', () => {
    const r = rig(RAIL_3);
    run(r, 120, INPUT_BIT.FOCUS);
    expect(r.p.overhaulRegs[REG_CHARGE]).toBe(0);
    expect(beamShots(r.world).filter((s) => s.coreArmorBypass)).toHaveLength(0);
    // Fire 30 t on / 30 t off under a held Focus: 10 rail volleys per window, so two windows fill one slug.
    const slugs = (): number => beamShots(r.world).filter((s) => s.coreArmorBypass).length;
    run(r, 30, FOCUS_FIRE);
    expect(r.p.overhaulRegs[REG_CHARGE]).toBe(10 * tier6.cooldownTicks);
    run(r, 30, INPUT_BIT.FOCUS);
    expect(r.p.overhaulRegs[REG_CHARGE]).toBe(10 * tier6.cooldownTicks);
    expect(slugs()).toBe(0);
    run(r, 30, FOCUS_FIRE);
    expect(slugs()).toBe(1);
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

  it('the Harmonic register packs the held uid and ticks (reset when Focus drops)', () => {
    const r = rig(RAIL_2);
    const target = foe(r.world, { xPx: 135, yPx: 150 });
    run(r, 10, FOCUS_FIRE, 0, [target]);
    const packed = r.p.overhaulRegs[REG_HELD]!;
    expect(Math.trunc(packed / 64)).toBe(target.uid + 1);
    expect(packed % 64).toBeGreaterThan(5);
    run(r, 1, FIRE, 0, [target]);
    expect(r.p.overhaulRegs[REG_HELD]).toBe(0);
  });
});

describe('PL-7 live-tick windows and lane identity', () => {
  it.each([[0, 'plain'], [100_000, 'Cryo-chilled']])('Harmonic Lock counts every live tick through 4 t + 2 t of hit-stop (chill %i, %s)', (chillTicks) => {
    const r = rig(RAIL_2);
    const target = foe(r.world, { xPx: 135, yPx: 150 });
    const held = (): number => r.p.overhaulRegs[REG_HELD]! % 64;
    // The first held tick, then 40 live ticks with a 4 t freeze and a 2 t freeze two live ticks apart, over and over.
    for (let t = 0; t < 12 && held() === 0; t++) run(r, 1, FOCUS_FIRE, 0, [target]);
    const first = held();
    expect(first).toBeGreaterThan(0);
    let live = 0;
    while (live < 40) {
      for (const freeze of [4, 2]) {
        r.world.hitStopTicks = freeze;
        run(r, freeze, FOCUS_FIRE, 0, [target]);
        expect(r.world.hitStopTicks).toBe(0);
        for (let i = 0; i < 2; i++) {
          r.p.chillTicks = chillTicks;
          run(r, 1, FOCUS_FIRE, 0, [target]);
          live += 1;
          expect(held(), `live tick ${live}`).toBe(first + live);
        }
      }
    }
  });

  it('Mirror Walls co-op: a drone dart or a wingman round crossing the partner refracts nothing', () => {
    for (const patch of [{ isInterceptor: true }, { moduleShot: true }, {}]) {
      const r = rig(REFR_3, 'wpn_spread');
      place(r.q, 135, 200);
      const target = foe(r.world, { xPx: 135, yPx: 120, radiusPx: 30 });
      const shot = r.world.pools.playerShots[allocPlayerShot(r.world)]! as V07ShotSlotView;
      const y = fxFromInt(240);
      Object.assign(shot, {
        pilot: 0, weaponId: 'wpn_beam', upgradeMask: REFR_3, x: r.q.x, prevX: r.q.x, originX: r.q.x, y, prevY: y, originY: y,
        vx: 0, vy: -fxFromInt(8), radiusFx: 256, damageSub: 1, pierceRemaining: 9, maxAgeTicks: 6, rangeFx: fxFromInt(300), genDepth: 0, ...patch,
      });
      let rays = 0;
      // Nobody fires: any ray comes from the crossing round.
      for (let t = 0; t < 30; t++) {
        run(r, 1, 0, 0, [target]);
        rays = Math.max(rays, beamShots(r.world).filter((s) => s.genDepth > 0).length);
      }
      const isLane = Object.keys(patch).length === 0;
      expect(rays > 0, JSON.stringify(patch)).toBe(isLane);
      if (!isLane && shot.isInterceptor) expect(target.hpSub).toBe(target.maxHpSub);
    }
  });
});
