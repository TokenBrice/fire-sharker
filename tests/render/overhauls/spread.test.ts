/**
 * Overhauls v3 W8b — `wpn_spread` Overhaul render hook (`drawSpreadOverhauls`): nothing for a bare Shrike; the local
 * focused Choke cone with the shared Overpressure / Breach arc; the Breach slug; one hot ring per Wall-Bank bounce; the
 * speed-scaled blade track; 30 px puffs and the 150-tick flak band. Every mark is translucent and drawn only from
 * `RUNTIME_COLORS` Shrike / ring entries.
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { FX_SCALE } from '@sim/constants';
import { allocEnemy, allocPlayerShot } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import { BREACH_SLUG_CLASS, SPREAD_REG } from '@sim/systems/weapons/index';
import { drawSpreadOverhauls } from '@render/overhauls/spread';
import type { OverhaulRenderFrame } from '@render/overhauls/types';
import { RUNTIME_COLORS } from '@render/vfx';

const bit = (id: keyof typeof WEAPON_UPGRADES): number => 1 << WEAPON_UPGRADES[id].bit;
const fam = (f: number, rank: number): number => ((1 << rank) - 1) << (f * 3);

interface Recorder {
  readonly g: Graphics;
  readonly colors: number[];
  readonly strokeAlphas: number[];
  readonly fillAlphas: number[];
  readonly arcs: [number, number, number][];
  readonly circles: [number, number, number][];
  readonly lineEnds: [number, number][];
  strokes: number;
  fills: number;
}

function recorder(): Recorder {
  const g: Record<string, unknown> = {};
  const rec: Recorder = { g: g as unknown as Graphics, colors: [], strokeAlphas: [], fillAlphas: [], arcs: [], circles: [], lineEnds: [], strokes: 0, fills: 0 };
  for (const m of ['moveTo', 'rect']) g[m] = () => g;
  g.circle = (x: number, y: number, radius: number) => {
    rec.circles.push([x, y, radius]);
    return g;
  };
  g.arc = (x: number, y: number, radius: number) => {
    rec.arcs.push([x, y, radius]);
    return g;
  };
  g.lineTo = (x: number, y: number) => {
    rec.lineEnds.push([x, y]);
    return g;
  };
  g.stroke = (s: { color: number; alpha: number }) => {
    rec.strokes += 1;
    rec.colors.push(s.color);
    rec.strokeAlphas.push(s.alpha);
    return g;
  };
  g.fill = (s: { color: number; alpha: number }) => {
    rec.fills += 1;
    rec.colors.push(s.color);
    rec.fillAlphas.push(s.alpha);
    return g;
  };
  return rec;
}

function makeWorld(mask: number): WorldState {
  const world = createWorldState({
    contentHash: CONTENT_REGISTRY.contentHash,
    runSeed: 1,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    registry: CONTENT_REGISTRY,
    weapons: ['wpn_spread', null],
    startWeaponLevel: 6,
    initialAutofire: [false, false],
  });
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = 135 * FX_SCALE;
  p.y = p.prevY = 300 * FX_SCALE;
  p.stillTicks = 0;
  return world;
}

function frame(world: WorldState, rec: Recorder, localPilotMask = 0b11): OverhaulRenderFrame {
  return { world, alpha: 1, vfxTick: 7, g: rec.g, scale: 2, colors: RUNTIME_COLORS, reducedFlash: false, reducedMotion: false, localPilotMask };
}

function pellet(world: WorldState, mask: number, ricochetRemaining: number, shotClass = 2): void {
  const s = world.pools.playerShots[allocPlayerShot(world)]!;
  s.active = true;
  s.pilot = 0;
  s.weaponId = 'wpn_spread';
  s.upgradeMask = mask;
  s.shotClass = shotClass;
  s.ricochetRemaining = ricochetRemaining;
  s.x = s.prevX = 100 * FX_SCALE;
  s.y = s.prevY = 150 * FX_SCALE;
}

function enemy(world: WorldState, xPx: number, yPx: number, radiusPx = 8): void {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.active = true;
  e.hpSub = 10_000;
  e.leadInTicks = 0;
  e.shutterOpen = true;
  e.bossPartId = null;
  e.x = xPx * FX_SCALE;
  e.y = yPx * FX_SCALE;
  e.radiusFx = radiusPx * FX_SCALE;
}

const SHRIKE_COLORS: ReadonlySet<number> = new Set<number>(
  (['sparkSpread', 'empRing', 'empRingCore', 'sparkHot'] as const).map((k) => RUNTIME_COLORS[k].color),
);

function expectTranslucent(rec: Recorder): void {
  for (const c of rec.colors) expect(SHRIKE_COLORS.has(c), c.toString(16)).toBe(true);
  for (const a of rec.strokeAlphas) expect(a).toBeLessThanOrEqual(0.7);
  for (const a of rec.fillAlphas) expect(a).toBeLessThanOrEqual(0.7);
  // Area fills (puffs, the flak band) stay faint so player-fire opaque coverage is untouched.
  for (const a of rec.fillAlphas.filter((x) => x < 0.25)) expect(a).toBeLessThanOrEqual(0.2);
}

describe('drawSpreadOverhauls', () => {
  it('draws nothing for a bare Shrike, or cards with nothing live and no local focus', () => {
    for (const mask of [0, bit('wu_spread_buckshot_1'), bit('wu_spread_flak_1'), fam(2, 3)]) {
      const rec = recorder();
      drawSpreadOverhauls(frame(makeWorld(mask), rec));
      expect(rec.strokes + rec.fills, `${mask}`).toBe(0);
    }
  });

  it('shows local Choke at every range without fizzle ticks and draws a single shared Overpressure / Breach arc', () => {
    const draw = (rank: number, local = 0b11, focused = true, targetYPx: number | null = 240): Recorder => {
      const world = makeWorld(fam(0, rank));
      world.players[0].focused = focused;
      if (targetYPx !== null) enemy(world, 135, targetYPx);
      const rec = recorder();
      drawSpreadOverhauls(frame(world, rec, local));
      expectTranslucent(rec);
      return rec;
    };
    const choke = draw(1);
    expect(choke.arcs).toEqual([]);
    const params = WEAPON_UPGRADES.wu_spread_buckshot_1.params;
    const halfAngle = (params.coneAng! * Math.PI) / 1024;
    expect(choke.lineEnds[0]![1] / 2).toBeCloseTo(300 - Math.cos(halfAngle) * params.nearRangeFx! / FX_SCALE);
    expect(choke.lineEnds).toHaveLength(3);
    const pressure = draw(2);
    const breach = draw(3);
    expect(pressure.arcs).toEqual([[270, 600, 2 * WEAPON_UPGRADES.wu_spread_buckshot_2.params.closeRangeFx! / FX_SCALE]]);
    expect(breach.arcs).toEqual([[270, 600, 2 * WEAPON_UPGRADES.wu_spread_buckshot_3.params.closeRangeFx! / FX_SCALE]]);
    expect(pressure.colors.at(-1)).toBe(RUNTIME_COLORS.sparkHot.color);
    expect(breach.colors.at(-1)).toBe(RUNTIME_COLORS.empRingCore.color);
    expect(draw(3, 0b10).strokes).toBe(0);
    expect(draw(3, 0b11, false).strokes).toBe(0);
    expect(draw(3, 0b11, true, null).lineEnds).toEqual(breach.lineEnds);
    expect(draw(3, 0b11, true, 100).lineEnds).toEqual(breach.lineEnds);
  });

  it('moves Choke markers back to the pilot when Phantom Echo expires', () => {
    const world = makeWorld(bit('wu_spread_buckshot_1'));
    const p = world.players[0];
    p.focused = true;
    p.echoX = 20 * FX_SCALE;
    p.echoY = 180 * FX_SCALE;
    p.echoTicks = 1;
    enemy(world, 20, 80);
    const echoRec = recorder();
    drawSpreadOverhauls(frame(world, echoRec));
    expect(echoRec.strokes).toBeGreaterThan(0);
    // Markers originate at echoY (180 px), not the pilot's body (300 px).
    expect(echoRec.lineEnds[0]![1] / 2).toBeLessThan(180);
    expect(echoRec.lineEnds[0]![0] / 2).toBeLessThan(20);
    p.echoTicks = 0;
    const pilot = recorder();
    drawSpreadOverhauls(frame(world, pilot));
    expect(pilot.lineEnds[0]![1] - echoRec.lineEnds[0]![1]).toBeCloseTo(240);
    expect(pilot.lineEnds[0]![0] - echoRec.lineEnds[0]![0]).toBeCloseTo(230);
  });

  it('draws a crescent on a moving blade child without Wall-Bank rings', () => {
    const world = makeWorld(fam(1, 3));
    pellet(world, fam(1, 3), 0);
    Object.assign(world.pools.playerShots.find(s => s.active)!, { genDepth: 1, isShrapnel: true, vy: -3072 });
    const rec = recorder();
    drawSpreadOverhauls(frame(world, rec));
    expect(rec.arcs).toEqual([[200, 300, 16]]);
    expect(rec.circles).toHaveLength(0);
    expectTranslucent(rec);
  });

  it.each([[972, -2088], [0, 0]])('trails the Breach slug by 22 px for velocity (%i, %i)', (vx, vy) => {
    const world = makeWorld(fam(0, 3));
    pellet(world, fam(0, 3), 0, BREACH_SLUG_CLASS);
    Object.assign(world.pools.playerShots.find(s => s.active)!, { vx, vy });
    const rec = recorder();
    drawSpreadOverhauls(frame(world, rec, 0));
    expect(rec.lineEnds).toHaveLength(1);
    const [x, y] = rec.lineEnds[0]!;
    const dx = x / 2 - 100;
    const dy = y / 2 - 150;
    expect(Math.hypot(dx, dy)).toBeCloseTo(22);
    if (vx === 0 && vy === 0) expect([dx, dy]).toEqual([0, 22]);
    else {
      expect(dx * vy - dy * vx).toBeCloseTo(0);
      expect(dx * vx + dy * vy).toBeLessThan(0);
    }
  });

  it('the Breach slug draws a streak and two rings; banked pellets draw one hot ring per bounce', () => {
    const world = makeWorld(fam(0, 3) | fam(1, 2));
    pellet(world, fam(0, 3), 0, BREACH_SLUG_CLASS);
    const slug = recorder();
    drawSpreadOverhauls(frame(world, slug, 0));
    expect(slug.strokes).toBe(3);
    expectTranslucent(slug);
    const rings = (remaining: number): number => {
      const w = makeWorld(fam(1, 2));
      pellet(w, fam(1, 2), remaining);
      const rec = recorder();
      drawSpreadOverhauls(frame(w, rec, 0));
      expectTranslucent(rec);
      return rec.strokes;
    };
    expect([rings(2), rings(1), rings(0)]).toEqual([0, 1, 2]);
  });

  it('Kinetic Fan: wing streaks while a climb is boosted; no stall ring when still (Overhauls v4: no still cost)', () => {
    const world = makeWorld(bit('wu_spread_slipstream_1'));
    world.players[0].overhaulRegs[SPREAD_REG.CLIMBING] = 1;
    const climb = recorder();
    drawSpreadOverhauls(frame(world, climb));
    expect(climb.strokes).toBe(1);
    world.players[0].overhaulRegs[SPREAD_REG.CLIMBING] = (5 << 8) | 1;
    const bankedClimb = recorder();
    drawSpreadOverhauls(frame(world, bankedClimb));
    expect(bankedClimb.strokes).toBe(1);
    world.players[0].overhaulRegs[SPREAD_REG.CLIMBING] = 5 << 8;
    const bankedStill = recorder();
    drawSpreadOverhauls(frame(world, bankedStill));
    expect(bankedStill.strokes).toBe(0);
    world.players[0].overhaulRegs[SPREAD_REG.CLIMBING] = 0;
    world.players[0].stillTicks = 5;
    const still = recorder();
    drawSpreadOverhauls(frame(world, still));
    expect(still.strokes).toBe(0);
    const remote = recorder();
    drawSpreadOverhauls(frame(world, remote, 0b10));
    expect(remote.strokes).toBe(0);
  });

  it('the blade track brightens with speed-scaled radius and leads forward with velocity', () => {
    const alphaAt = (radiusFx: number): number => {
      const world = makeWorld(fam(1, 3));
      world.players[0].overhaulRegs[SPREAD_REG.BLADE_RADIUS] = radiusFx;
      const rec = recorder();
      drawSpreadOverhauls(frame(world, rec, 0));
      expectTranslucent(rec);
      return rec.strokeAlphas[0]!;
    };
    expect(alphaAt(24_576)).toBeGreaterThan(alphaAt(12_288));
    const world = makeWorld(fam(1, 3));
    const p = world.players[0];
    p.overhaulRegs[SPREAD_REG.BLADE_RADIUS] = 20_000;
    p.prevX = p.x - 512;
    const rec = recorder();
    drawSpreadOverhauls(frame(world, rec, 0));
    expect(rec.circles[0]![0]).toBeGreaterThan(135 * 2);
  });

  it('Flak Puffs and the Flak Storm band fade with their remaining life', () => {
    const world = makeWorld(fam(2, 3));
    const regs = world.players[0].overhaulRegs;
    regs[SPREAD_REG.PUFF0] = (90 << 18) | (120 << 9) | 100;
    regs[SPREAD_REG.CURTAIN] = (150 << 18) | (140 << 9) | 60;
    regs[SPREAD_REG.CURTAIN_X1] = 200;
    const fresh = recorder();
    drawSpreadOverhauls(frame(world, fresh));
    expectTranslucent(fresh);
    expect(fresh.fills).toBeGreaterThan(5);
    regs[SPREAD_REG.PUFF0] = (10 << 18) | (120 << 9) | 100;
    regs[SPREAD_REG.CURTAIN] = (10 << 18) | (140 << 9) | 60;
    const old = recorder();
    drawSpreadOverhauls(frame(world, old));
    expect(Math.max(...old.strokeAlphas)).toBeLessThan(Math.max(...fresh.strokeAlphas));
  });

  it('Flak Storm pulses its row pips every 30 ticks except in reduced flash mode', () => {
    const world = makeWorld(fam(2, 3));
    world.players[0].overhaulRegs[6] = (75 << 18) | (140 << 9) | 60;
    world.players[0].overhaulRegs[7] = 200;
    function pip(tick: number, reducedFlash = false) {
      world.tick = tick;
      const rec = recorder();
      drawSpreadOverhauls({ ...frame(world, rec), reducedFlash });
      expect(rec.strokeAlphas[0]).toBeCloseTo(0.4);
      return rec.circles[0]![2];
    }
    expect(pip(31)).toBeGreaterThan(pip(30));
    expect(pip(61)).toBe(pip(31));
    expect(pip(31, true)).toBe(pip(30));
  });

  it('draws puffs 5 and 6 from regs 6-7 without Curtain, and regs 0-1 (keeping climb bit) with Curtain', () => {
    const p5 = (60 << 18) | (100 << 9) | 50;
    const p6 = (60 << 18) | (160 << 9) | 180;
    const withoutCurtain = makeWorld(fam(2, 2));
    withoutCurtain.players[0].overhaulRegs[6] = p5;
    withoutCurtain.players[0].overhaulRegs[7] = p6;
    const recA = recorder();
    drawSpreadOverhauls(frame(withoutCurtain, recA));
    // Each puff emits two circles (fill + stroke).
    expect(recA.circles.length).toBe(4);
    expect(recA.circles[0]![0]).toBe((50 + 0.5) * 2);
    expect(recA.circles[2]![0]).toBe((180 + 0.5) * 2);

    const withCurtain = makeWorld(fam(2, 3));
    withCurtain.players[0].overhaulRegs[0] = (p5 << 1) | 1;
    withCurtain.players[0].overhaulRegs[1] = p6;
    const recB = recorder();
    drawSpreadOverhauls(frame(withCurtain, recB));
    expect(recB.circles.length).toBe(4);
    expect(recB.circles[0]![0]).toBe((50 + 0.5) * 2);
    expect(recB.circles[2]![0]).toBe((180 + 0.5) * 2);
  });
});
