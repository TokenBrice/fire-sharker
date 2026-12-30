/**
 * Roster v2 — `wpn_seeker` (VX-5 Volt Wasp — Volt Wing-Pods) Overhaul render hook (`drawSeekerOverhauls`):
 *  - Register parity (`SEEKER_RENDER_REG === SEEKER_REG`)
 *  - VECTOR: Pincer Lock focused reticle + sight line (local only), Crossfire Lattice pod-to-focus guide lines
 *    (local only), Focus Array charge arc + active pod-to-focus volt links (visible to both pilots)
 *  - WHIP: Brake Snap armed ready indicator (local only), Volt Overdrive graze aura arc (local only)
 *  - ESCORT: Static Screen slow tethers across pods, Wingmate Link partner tether / solo cage ring
 *  - Nothing for a bare Wasp, translucent strokes only (`fills === 0`, `alpha < 1`), `RUNTIME_COLORS` only.
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { FX_SCALE } from '@sim/constants';
import { createWorldState, type WorldState } from '@sim/state/world';
import { SEEKER_REG } from '@sim/systems/weapons/seeker';
import { SEEKER_RENDER_REG, drawSeekerOverhauls } from '@render/overhauls/seeker';
import type { OverhaulRenderFrame } from '@render/overhauls/types';
import { RUNTIME_COLORS } from '@render/vfx';

const bit = (id: keyof typeof WEAPON_UPGRADES): number => 1 << WEAPON_UPGRADES[id].bit;
const V1 = bit('wu_seeker_vector_1');
const V12 = V1 | bit('wu_seeker_vector_2');
const V123 = V12 | bit('wu_seeker_vector_3');
const W12 = bit('wu_seeker_whip_1') | bit('wu_seeker_whip_2');
const W123 = W12 | bit('wu_seeker_whip_3');
const E12 = bit('wu_seeker_escort_1') | bit('wu_seeker_escort_2');
const E123 = E12 | bit('wu_seeker_escort_3');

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
    weapons: ['wpn_seeker', mode === 'coop' ? 'wpn_spread' : null],
    startWeaponLevel: 6,
    initialAutofire: [false, false],
  });
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = 135 * FX_SCALE;
  p.y = p.prevY = 300 * FX_SCALE;
  for (let k = 0; k < 4; k++) {
    p.podPosX[k] = (135 + (k - 1.5) * 10) * FX_SCALE;
    p.podPosY[k] = (300 + (k + 1) * 12) * FX_SCALE;
  }
  return world;
}

function frame(world: WorldState, rec: Recorder, localPilotMask = 0b11): OverhaulRenderFrame {
  return { world, alpha: 1, vfxTick: 7, g: rec.g, scale: 2, colors: RUNTIME_COLORS, reducedFlash: false, reducedMotion: false, localPilotMask };
}

function draw(world: WorldState, localPilotMask = 0b11): Recorder {
  const rec = recorder();
  drawSeekerOverhauls(frame(world, rec, localPilotMask));
  return rec;
}

const WASP_COLORS: ReadonlySet<number> = new Set<number>(
  (['ordnanceOutline', 'lockBracket', 'sparkSeekerHot', 'seekerVaporLime', 'grazeSpark', 'slowedBulletUnderlay'] as const).map((k) => RUNTIME_COLORS[k].color),
);

function expectWaspStyle(rec: Recorder): void {
  expect(rec.fills).toBe(0);
  for (const c of rec.colors) expect(WASP_COLORS.has(c), c.toString(16)).toBe(true);
  for (const a of rec.alphas) expect(a).toBeLessThan(1);
}

describe('drawSeekerOverhauls (Roster v2 Volt Wing-Pods)', () => {
  it('mirrors SEEKER_REG register indices 1:1 without value-importing sim systems', () => {
    expect(SEEKER_RENDER_REG).toEqual(SEEKER_REG);
  });

  it('draws nothing for a bare Wasp, or an idle card set with nothing live', () => {
    for (const mask of [0, V1, W123, E12]) expect(draw(makeWorld(mask)).strokes, `${mask}`).toBe(0);
  });

  it('VECTOR I–II: draws focused Pincer reticle, sight line, and Crossfire Lattice guides for local pilots only', () => {
    const world = makeWorld(V12);
    world.players[0].focused = true;
    const local = draw(world);
    expect(local.strokes).toBe(4);
    expect(local.colors).toContain(RUNTIME_COLORS.lockBracket.color);
    expect(local.colors).toContain(RUNTIME_COLORS.seekerVaporLime.color);
    expectWaspStyle(local);
    expect(draw(world, 0b10).strokes).toBe(0);
  });

  it('VECTOR III Focus Array: charge arc while holding focus, and active pod-to-focus volt links visible to both pilots', () => {
    const world = makeWorld(V123);
    const p = world.players[0];
    p.focused = true;
    p.focusHeldTicks = 20;
    const charging = draw(world);
    expect(charging.strokes).toBe(5);
    expectWaspStyle(charging);

    p.focused = false;
    p.overhaulRegs[SEEKER_REG.ARRAY_TICKS] = 120;
    const remote = draw(world, 0b10);
    expect(remote.strokes).toBe(2);
    expect(remote.colors).toContain(RUNTIME_COLORS.sparkSeekerHot.color);
    expectWaspStyle(remote);
  });

  it('WHIP II–III: Brake Snap ready chevrons and Volt Overdrive graze aura arc for local pilots only', () => {
    const world = makeWorld(W123);
    const regs = world.players[0].overhaulRegs;
    regs[SEEKER_REG.BRAKE_ARMED] = 1;
    const brakeOnly = draw(world);
    expect(brakeOnly.strokes).toBe(1);
    expectWaspStyle(brakeOnly);

    regs[SEEKER_REG.OVERDRIVE_TICKS] = 90;
    const both = draw(world);
    expect(both.strokes).toBe(3);
    expect(both.colors).toContain(RUNTIME_COLORS.grazeSpark.color);
    expect(both.colors).toContain(RUNTIME_COLORS.sparkSeekerHot.color);
    expectWaspStyle(both);
    expect(draw(world, 0b10).strokes).toBe(0);
  });

  it('ESCORT II–III: Static Screen pod slow tethers and Wingmate Link partner tether / solo cage ring', () => {
    const solo = makeWorld(E123, 'solo');
    solo.players[0].overhaulRegs[SEEKER_REG.LAST_SYNC_TICK] = 5;
    const soloRec = draw(solo);
    expect(soloRec.strokes).toBe(2);
    expect(soloRec.colors).toEqual([RUNTIME_COLORS.slowedBulletUnderlay.color, RUNTIME_COLORS.slowedBulletUnderlay.color]);
    expectWaspStyle(soloRec);

    const coop = makeWorld(E123, 'coop');
    coop.players[0].overhaulRegs[SEEKER_REG.LAST_SYNC_TICK] = 5;
    coop.players[1].x = coop.players[1].prevX = 175 * FX_SCALE;
    coop.players[1].y = coop.players[1].prevY = 300 * FX_SCALE;
    const coopRec = draw(coop);
    expect(coopRec.strokes).toBe(2);
    expectWaspStyle(coopRec);
  });

  it('Phantom Echo keeps active Focus Array links pilot-relative while translating Crossfire Lattice guides by the echo offset', () => {
    const world = makeWorld(V123);
    const p = world.players[0];
    p.focused = true;
    p.echoTicks = 30;
    p.echoX = 185 * FX_SCALE; // +50 px X offset from real plane (135)
    p.echoY = 270 * FX_SCALE; // -30 px Y offset from real plane (300)
    p.overhaulRegs[SEEKER_REG.ARRAY_TICKS] = 120;
    const moves: Array<[number, number]> = [];
    const lines: Array<[number, number]> = [];
    const strokeCalls: Array<{ color: number; segs: Array<[number, number, number, number]> }> = [];
    let curSegs: Array<[number, number, number, number]> = [];
    let curX = 0;
    let curY = 0;
    const g: Record<string, unknown> = {
      circle: () => g,
      arc: () => g,
      rect: () => g,
      moveTo: (x: number, y: number) => {
        curX = x;
        curY = y;
        moves.push([x, y]);
        return g;
      },
      lineTo: (x: number, y: number) => {
        lines.push([x, y]);
        curSegs.push([curX, curY, x, y]);
        curX = x;
        curY = y;
        return g;
      },
      stroke: (s: { color: number }) => {
        strokeCalls.push({ color: s.color, segs: curSegs });
        curSegs = [];
        return g;
      },
    };
    drawSeekerOverhauls({
      world,
      alpha: 1,
      vfxTick: 7,
      g: g as unknown as Graphics,
      scale: 1,
      colors: RUNTIME_COLORS,
      reducedFlash: false,
      reducedMotion: false,
      localPilotMask: 0b11,
    });
    // Crossfire Lattice stroke uses seekerVaporLime: every pod origin is translated (+50, -30) to echo space!
    const lattice = strokeCalls.find((c) => c.color === RUNTIME_COLORS.seekerVaporLime.color)!;
    expect(lattice.segs).toHaveLength(4);
    for (let k = 0; k < 4; k++) {
      const [x0, y0, , y1] = lattice.segs[k]!;
      expect(x0).toBeCloseTo(p.podPosX[k]! / FX_SCALE + 50, 5);
      expect(y0).toBeCloseTo(p.podPosY[k]! / FX_SCALE - 30, 5);
      expect(y1).toBeCloseTo(270 - 160, 5);
    }
    // Active Focus Array stroke uses sparkSeekerHot: links stay anchored to REAL plane (135, 300) and real focal point (135, 140)!
    const array = strokeCalls.find((c) => c.color === RUNTIME_COLORS.sparkSeekerHot.color)!;
    expect(array.segs.length).toBeGreaterThanOrEqual(8);
    expect(array.segs[0]![0]).toBeCloseTo(135, 5);
    expect(array.segs[0]![1]).toBeCloseTo(300, 5);
    // Pod-to-focus segments end at real focal point (135, 140), NOT echo focal (185, 110)
    expect(array.segs[1]![2]).toBeCloseTo(135, 5);
    expect(array.segs[1]![3]).toBeCloseTo(140, 5);
  });
});

it('uses the rendered pod positions for both Focus Array and Static Screen links', () => {
  const world = makeWorld(V123 | E12);
  const p = world.players[0];
  p.overhaulRegs[SEEKER_REG.ARRAY_TICKS] = 60;
  p.overhaulRegs[SEEKER_REG.LAST_SYNC_TICK] = 1;
  const f = frame(world, recorder());
  const x = Float64Array.of(111.25, 122, 133.5, 144);
  const y = Float64Array.of(300.75, 310, 320, 330);
  f.pods = [{ x, y }];
  const lines = vi.spyOn(f.g, 'lineTo');
  drawSeekerOverhauls(f);
  for (let i = 0; i < 4; i++) {
    expect(lines.mock.calls.filter(([a, b]) => a === x[i]! * f.scale && b === y[i]! * f.scale)).toHaveLength(2);
  }
});

it.each([[250, 265, 263, 266], [20, 5, 7, 4]])('clamps lattice launch after Echo translation at x=%i', (ship, echo, pod, clamped) => {
  const world = makeWorld(V12);
  const p = world.players[0];
  p.focused = true;
  p.x = p.prevX = ship * FX_SCALE;
  p.echoTicks = 60;
  p.echoX = echo * FX_SCALE;
  p.echoY = p.y;
  p.podPosX.fill(pod * FX_SCALE);
  const f = frame(world, recorder());
  const moves = vi.spyOn(f.g, 'moveTo');
  drawSeekerOverhauls(f);
  expect(moves.mock.calls.slice(-4).map(([x]) => x / f.scale)).toEqual(Array(4).fill(clamped));
});
