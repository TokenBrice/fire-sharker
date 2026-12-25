/**
 * Roster v2 — `wpn_chakram` (KX-6 Cobalt Glaive — Kinetic Chakram) Overhaul render hook (`drawChakramOverhauls`):
 *  - Register parity (`CHAKRAM_RENDER_REG === CHAKRAM_REG`)
 *  - SAWLANCE: Return Lance focus axis guide (local), Apex Saw hover grind rings (`returnPhase === 1`),
 *    Glaive Guillotine charge pips (`GUILLOTINE_COUNTER`, local)
 *  - SLINGSHOT: Catch Surge / Catch Chain tempo charge arc around plane (local)
 *  - AEGIS: Blade Parry return rim glow (`returnPhase === 2`), Slipstream Wake slow vortex rings (planted `ANCHOR`),
 *    Wingmate Relay partner tether / solo guard-blade track
 *  - Nothing for bare Glaive, translucent strokes only (`fills === 0`, `alpha < 1`), `RUNTIME_COLORS` only.
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { ANCHOR_STATE, SHOT_BEHAVIOR } from '@content/v07SimTypes';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { FX_SCALE } from '@sim/constants';
import { allocPlayerShot } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import { CHAKRAM_REG } from '@sim/systems/weapons/chakram';
import { CHAKRAM_RENDER_REG, drawChakramOverhauls } from '@render/overhauls/chakram';
import { SharedLightBuffer, packDynamicLights } from '@render/shaders/atmosphereLightFilter';
import type { OverhaulRenderFrame } from '@render/overhauls/types';
import { RUNTIME_COLORS, samplePlayerShots } from '@render/vfx';

const bit = (id: keyof typeof WEAPON_UPGRADES): number => 1 << WEAPON_UPGRADES[id].bit;
const S1 = bit('wu_chakram_sawlance_1');
const S12 = S1 | bit('wu_chakram_sawlance_2');
const S123 = S12 | bit('wu_chakram_sawlance_3');
const SL1 = bit('wu_chakram_slingshot_1');
const SL12 = SL1 | bit('wu_chakram_slingshot_2');
const A1 = bit('wu_chakram_aegis_1');
const A12 = A1 | bit('wu_chakram_aegis_2');
const A123 = A12 | bit('wu_chakram_aegis_3');

interface Recorder {
  readonly g: Graphics;
  readonly colors: number[];
  readonly alphas: number[];
  strokes: number;
  fills: number;
}

function recorder(): Recorder {
  const rec = { colors: [] as number[], alphas: [] as number[], strokes: 0, fills: 0 } as Recorder & { g: unknown };
  const g: Record<string, unknown> = {};
  for (const m of ['circle', 'moveTo', 'lineTo', 'arc', 'rect']) g[m] = () => g;
  g.stroke = (s: { color: number; alpha: number }) => {
    rec.strokes += 1;
    rec.colors.push(s.color);
    rec.alphas.push(s.alpha);
    return g;
  };
  g.fill = (s: { color: number; alpha: number }) => {
    rec.fills += 1;
    rec.colors.push(s.color);
    rec.alphas.push(s.alpha);
    return g;
  };
  (rec as { g: unknown }).g = g;
  return rec;
}

function makeWorld(mask: number, mode: 'solo' | 'coop' = 'solo'): WorldState {
  const world = createWorldState({
    contentHash: CONTENT_REGISTRY.contentHash,
    runSeed: 1,
    mode,
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    registry: CONTENT_REGISTRY,
    weapons: ['wpn_chakram', mode === 'coop' ? 'wpn_spread' : null],
    startWeaponLevel: 6,
    initialAutofire: [false, false],
  });
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = 135 * FX_SCALE;
  p.y = p.prevY = 300 * FX_SCALE;
  return world;
}

function draw(world: WorldState, localPilotMask = 0b11): Recorder {
  const rec = recorder();
  const f: OverhaulRenderFrame = {
    world,
    alpha: 1,
    vfxTick: 9,
    g: rec.g,
    scale: 2,
    colors: RUNTIME_COLORS,
    reducedFlash: false,
    reducedMotion: false,
    localPilotMask,
  };
  drawChakramOverhauls(f);
  return rec;
}

const CHAKRAM_COLORS: ReadonlySet<number> = new Set<number>(
  (['sparkChakram', 'sparkChakramHot', 'slowedBulletUnderlay', 'ordnanceOutline'] as const).map(
    (k) => RUNTIME_COLORS[k].color,
  ),
);

function expectChakramStyle(rec: Recorder): void {
  expect(rec.fills).toBe(0);
  for (const c of rec.colors) expect(CHAKRAM_COLORS.has(c), c.toString(16)).toBe(true);
  for (const a of rec.alphas) expect(a).toBeLessThan(1);
}

describe('drawChakramOverhauls (Roster v2 Kinetic Chakram)', () => {
  it('mirrors CHAKRAM_REG register indices 1:1 without value-importing sim systems', () => {
    expect(CHAKRAM_RENDER_REG).toEqual(CHAKRAM_REG);
  });

  it('draws nothing for a bare Glaive or an idle card set with nothing live', () => {
    for (const mask of [0, S1, SL12, A12]) expect(draw(makeWorld(mask)).strokes, `${mask}`).toBe(0);
  });

  it('SAWLANCE I–III: Return Lance guide, Guillotine charge pips (local only), and Apex Saw hover grind rings', () => {
    const world = makeWorld(S123);
    const p = world.players[0];
    p.focused = true;
    p.overhaulRegs[CHAKRAM_REG.GUILLOTINE_COUNTER] = 2;
    const local = draw(world);
    // 1 lance guide + 2 pip passes (dim + lit)
    expect(local.strokes).toBe(3);
    expectWaspOrChakramPalette(local);
    expect(draw(world, 0b10).strokes).toBe(0);

    // Add an UNFOCUSED hovering disc -> Apex Saw grind ring must NOT appear (sim requires `firedFocused`)
    const unfocused = world.pools.playerShots[allocPlayerShot(world)]!;
    Object.assign(unfocused, {
      pilot: 0,
      weaponId: 'wpn_chakram',
      shotBehavior: SHOT_BEHAVIOR.STANDARD,
      returnPhase: 1,
      firedFocused: false,
      upgradeMask: S123,
      x: 100 * FX_SCALE,
      y: 180 * FX_SCALE,
      radiusFx: 2_304,
    });
    expect(draw(world, 0b10).strokes).toBe(0);

    // Add a FOCUSED hovering disc (`returnPhase === 1`, `firedFocused: true`) -> Apex Saw grind ring visible to both pilots
    const s = world.pools.playerShots[allocPlayerShot(world)]!;
    Object.assign(s, {
      pilot: 0,
      weaponId: 'wpn_chakram',
      shotBehavior: SHOT_BEHAVIOR.STANDARD,
      returnPhase: 1,
      firedFocused: true,
      upgradeMask: S123,
      x: 135 * FX_SCALE,
      y: 180 * FX_SCALE,
      radiusFx: 2_304,
    });
    const remoteSaw = draw(world, 0b10);
    expect(remoteSaw.strokes).toBe(1);
    expect(remoteSaw.colors).toEqual([RUNTIME_COLORS.sparkChakramHot.color]);
    expectChakramStyle(remoteSaw);
  });

  it('SLINGSHOT II & Base Kinetic Tempo: draws Tempo charge arc around plane (local only, active even at mask 0)', () => {
    // Base chassis (mask = 0) with live Kinetic Tempo stacks shows the Tempo arc & stack ticks locally.
    const wBase = makeWorld(0);
    wBase.players[0].overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = 2;
    wBase.players[0].overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = 70;
    const baseTempo = draw(wBase);
    expect(baseTempo.strokes).toBe(2);
    expectChakramStyle(baseTempo);
    expect(draw(wBase, 0b10).strokes).toBe(0);

    // High Tempo (4–5/5) + Catch Chain upgrades arc to hot cobalt-white (`sparkChakramHot`).
    const world = makeWorld(SL12);
    const regs = world.players[0].overhaulRegs;
    regs[CHAKRAM_REG.TEMPO_STACKS] = 5;
    regs[CHAKRAM_REG.CATCH_SURGE_TICKS] = 110;
    const chain = draw(world);
    expect(chain.strokes).toBe(2);
    expect(chain.colors).toContain(RUNTIME_COLORS.sparkChakramHot.color);
    expectChakramStyle(chain);
    expect(draw(world, 0b10).strokes).toBe(0);
  });

  it('AEGIS I–III: Blade Parry return rim glow, Slipstream Wake vortex rings, and Wingmate Relay partner tether / solo track', () => {
    const world = makeWorld(A123, 'coop');
    world.players[1].x = world.players[1].prevX = 180 * FX_SCALE;
    world.players[1].y = world.players[1].prevY = 300 * FX_SCALE;

    // Returning disc (`returnPhase === 2`)
    const ret = world.pools.playerShots[allocPlayerShot(world)]!;
    Object.assign(ret, {
      pilot: 0,
      weaponId: 'wpn_chakram',
      shotBehavior: SHOT_BEHAVIOR.STANDARD,
      returnPhase: 2,
      x: 135 * FX_SCALE,
      y: 220 * FX_SCALE,
      vx: 0,
      vy: 2_816,
      radiusFx: 2_048,
    });
    // Planted Slipstream Wake anchor
    const wake = world.pools.playerShots[allocPlayerShot(world)]!;
    Object.assign(wake, {
      pilot: 0,
      weaponId: 'wpn_chakram',
      shotBehavior: SHOT_BEHAVIOR.ANCHOR,
      anchorState: ANCHOR_STATE.PLANTED,
      x: 135 * FX_SCALE,
      y: 160 * FX_SCALE,
      anchorRadiusFx: 7_168,
    });

    const coopRec = draw(world);
    // 2 (partner tether + partner orbit ring) + 1 (Blade Parry rim) + 2 (Wake outer + swirl); ret is on-lane (|landX-sx|=0<=10) so no off-lane diamond.
    expect(coopRec.strokes).toBe(5);
    expect(coopRec.colors).toContain(RUNTIME_COLORS.slowedBulletUnderlay.color);
    expect(coopRec.colors).toContain(RUNTIME_COLORS.sparkChakramHot.color);
    expectChakramStyle(coopRec);
    expect(draw(world, 0b10).strokes).toBe(5);

    const solo = makeWorld(A123, 'solo');
    const soloRec = draw(solo);
    expect(soloRec.strokes).toBe(1);
    expectChakramStyle(soloRec);
  });

  it('interpolates returning Chakram discs and Blade Parry rims from prevX/prevY without backward apex jumps', () => {
    const world = makeWorld(A1);
    const s = world.pools.playerShots[allocPlayerShot(world)]!;
    // First return tick after apex: prevY === y === 40 px, while vy is already +12.65 px/t downward
    Object.assign(s, {
      pilot: 0,
      weaponId: 'wpn_chakram',
      shotBehavior: SHOT_BEHAVIOR.STANDARD,
      returnPhase: 2,
      prevX: 135 * FX_SCALE,
      prevY: 40 * FX_SCALE,
      x: 135 * FX_SCALE,
      y: 40 * FX_SCALE,
      vx: 0,
      vy: 3_238,
      radiusFx: 2_048,
    });
    const samples = samplePlayerShots(world.pools.playerShots, 0.5);
    expect(samples).toHaveLength(1);
    expect(samples[0]!.y).toBeCloseTo(40, 5);

    const circles: Array<[number, number]> = [];
    const g: Record<string, unknown> = {
      circle: (cx: number, cy: number) => {
        circles.push([cx, cy]);
        return g;
      },
      moveTo: () => g,
      lineTo: () => g,
      arc: () => g,
      rect: () => g,
      stroke: () => g,
    };
    drawChakramOverhauls({
      world,
      alpha: 0.5,
      vfxTick: 9,
      g: g as unknown as Graphics,
      scale: 1,
      colors: RUNTIME_COLORS,
      reducedFlash: false,
      reducedMotion: false,
      localPilotMask: 0b11,
    });
    expect(circles).toEqual([[135, 40]]);
  });

  it('draws 7 px cobalt-white return catch-pocket reticles for up to 2 nearest off-lane core blades (local only, hidden on-lane <= 10 px, pulsing when dy < 70 px)', () => {
    const world = makeWorld(0);
    const addDisc = (yPx: number, shotClass: number, vx = 256): void => {
      const s = world.pools.playerShots[allocPlayerShot(world)]!;
      Object.assign(s, {
        pilot: 0,
        weaponId: 'wpn_chakram',
        shotBehavior: SHOT_BEHAVIOR.STANDARD,
        shotClass,
        returnPhase: 2,
        prevX: 135 * FX_SCALE,
        prevY: yPx * FX_SCALE,
        x: 135 * FX_SCALE,
        y: yPx * FX_SCALE,
        vx,
        vy: 2_176,
        radiusFx: 1_792,
      });
    };

    // On-lane returning core blade (|landX - sx| <= 10 px) stays quietly hidden so it never clutters the hitbox.
    addDisc(200, 1, 0);
    expect(draw(world, 0b01).strokes).toBe(0);

    // Single far off-lane returning core blade (dy = 100 >= 70 px, landX = 135 + 11.8 px): dark backing + cobalt-white stroke at calm alpha 0.65.
    addDisc(200, 1, 256);
    const single = draw(world, 0b01);
    expect(single.strokes).toBe(2);
    expect(single.colors).toEqual([RUNTIME_COLORS.ordnanceOutline.color, RUNTIME_COLORS.sparkChakramHot.color]);
    expect(single.alphas[1]).toBeCloseTo(0.65, 5);
    expectChakramStyle(single);
    expect(draw(world, 0b10).strokes).toBe(0);

    // Add a close off-lane core blade (dy = 40 < 70 px, vx = -768 -> landX = 135 - 14.1 px), a 3rd distant off-lane core blade,
    // and a close off-lane flank (shotClass = 2): capped at 2 nearest incoming core blades (2 strokes each); flank ignored; close pulses in (0.65, 0.78].
    addDisc(260, 4, -768);
    addDisc(150, 1, 256);
    addDisc(270, 2, -768);
    const multi = draw(world, 0b01);
    expect(multi.strokes).toBe(4);
    expect(multi.colors).toEqual([
      RUNTIME_COLORS.ordnanceOutline.color,
      RUNTIME_COLORS.sparkChakramHot.color,
      RUNTIME_COLORS.ordnanceOutline.color,
      RUNTIME_COLORS.sparkChakramHot.color,
    ]);
    expect(multi.alphas[1]).toBeGreaterThan(0.65);
    expect(multi.alphas[1]).toBeLessThanOrEqual(0.78);
    expect(multi.alphas[3]).toBeCloseTo(0.65, 5);
    expectChakramStyle(multi);
    expect(draw(world, 0b10).strokes).toBe(0);
  });

  it('keeps Kinetic Catch dynamic light brief & bounded even with Catch Chain 180t hold', () => {
    const world = makeWorld(SL12);
    const p = world.players[0];
    world.tick = 100;
    // Simulate a Catch Chain catch at tick 100 (`CATCH_SURGE_TICKS = 180`, `LAST_CATCH_ANY_TICK = 101`).
    p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = 180;
    p.overhaulRegs[CHAKRAM_REG.TEMPO_STACKS] = 5;
    p.overhaulRegs[CHAKRAM_REG.LAST_CATCH_ANY_TICK] = 101;
    const buf = new SharedLightBuffer();
    const count = packDynamicLights(buf, {
      world,
      explosions: [],
      scrollPx: 0,
      vfxTick: 100,
      bossShutterOpenT: 0,
      alpha: 0,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: 16,
      reducedFlash: false,
    });
    expect(count).toBe(1);
    // Radius stays <= 64 render px and intensity <= 0.25 (never 11x Catch Chain blowout).
    expect(buf.posRad[2]).toBeLessThanOrEqual(64);
    expect(buf.colorInt[3]).toBeGreaterThan(0);
    expect(buf.colorInt[3]).toBeLessThanOrEqual(0.25);

    // 15 ticks later, Catch Chain hold is still 165t, yet the brief 12t catch flash has faded out completely!
    world.tick = 115;
    p.overhaulRegs[CHAKRAM_REG.CATCH_SURGE_TICKS] = 165;
    const countAfter = packDynamicLights(buf, {
      world,
      explosions: [],
      scrollPx: 0,
      vfxTick: 115,
      bossShutterOpenT: 0,
      alpha: 0,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: 16,
      reducedFlash: false,
    });
    expect(countAfter).toBe(0);
  });

  it('R2-Neon #6: gates Curve Pull catch-pocket diamond at dy = 53 vs dy = 52 and draws Blade Parry reflected-shot response trails', () => {
    // 1. Curve Pull (`BIT_SLINGSHOT_CURVE`): hides linear landing diamond when dy = 53 (> 52), shows at dy = 52
    const wCurve = makeWorld(SL1);
    const disc = wCurve.pools.playerShots[allocPlayerShot(wCurve)]!;
    Object.assign(disc, {
      pilot: 0,
      weaponId: 'wpn_chakram',
      shotBehavior: SHOT_BEHAVIOR.STANDARD,
      shotClass: 1,
      returnPhase: 2,
      prevX: 135 * FX_SCALE,
      x: 135 * FX_SCALE,
      prevY: 247 * FX_SCALE, // dy = 300 - 247 = 53 > 52
      y: 247 * FX_SCALE,
      vx: 1_024,
      vy: 2_176,
      radiusFx: 1_792,
    });
    expect(draw(wCurve, 0b01).strokes).toBe(0);

    // Move 1 px closer -> dy = 300 - 248 = 52 <= 52 -> landing diamond draws (2 strokes: backing + hot foreground)
    disc.prevY = disc.y = 248 * FX_SCALE;
    const at52 = draw(wCurve, 0b01);
    expect(at52.strokes).toBe(2);
    expect(at52.colors).toEqual([RUNTIME_COLORS.ordnanceOutline.color, RUNTIME_COLORS.sparkChakramHot.color]);
    expectChakramStyle(at52);

    // 2. Blade Parry (`AEGIS I`) reflected shots (`isShrapnel` / `genDepth > 0`) emit drawResponse hooked arrow trails
    //    while skipping `isBombShrapnel` and excluding reflected shots from return-rim rings.
    const wParry = makeWorld(A1);
    const reflected = wParry.pools.playerShots[allocPlayerShot(wParry)]!;
    Object.assign(reflected, {
      pilot: 0,
      weaponId: 'wpn_chakram',
      shotBehavior: SHOT_BEHAVIOR.STANDARD,
      returnPhase: 2,
      isShrapnel: true,
      genDepth: 1,
      originX: 135 * FX_SCALE,
      originY: 200 * FX_SCALE,
      prevX: 135 * FX_SCALE,
      prevY: 185 * FX_SCALE,
      x: 135 * FX_SCALE,
      y: 175 * FX_SCALE,
      vx: 0,
      vy: -2_560,
      radiusFx: 1_536,
    });
    const bombShrap = wParry.pools.playerShots[allocPlayerShot(wParry)]!;
    Object.assign(bombShrap, {
      pilot: 0,
      weaponId: 'wpn_chakram',
      shotBehavior: SHOT_BEHAVIOR.STANDARD,
      isShrapnel: true,
      isBombShrapnel: true,
      originX: 120 * FX_SCALE,
      originY: 200 * FX_SCALE,
      prevX: 120 * FX_SCALE,
      prevY: 180 * FX_SCALE,
      x: 120 * FX_SCALE,
      y: 170 * FX_SCALE,
      vx: 0,
      vy: -2_560,
      radiusFx: 1_536,
    });
    const parryRec = draw(wParry, 0b10); // remote pilot sees reflected response arrow (2 strokes), zero rim glow, zero bomb shrapnel
    expect(parryRec.fills).toBe(0);
    expect(parryRec.strokes).toBe(2);
    expect(parryRec.colors).toEqual([RUNTIME_COLORS.torchEmberHot.color, RUNTIME_COLORS.sparkTorchCrest.color]);
    for (const a of parryRec.alphas) expect(a).toBeLessThan(1);
  });
});

function expectWaspOrChakramPalette(rec: Recorder): void {
  expectChakramStyle(rec);
}
