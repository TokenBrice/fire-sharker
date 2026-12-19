/**
 * Overhauls v3 — Fire Shark Overhaul L4d draw hook (`drawFlamerOverhauls`): each card's cue draws from the live sim
 * state, only for Fire Shark pilots, with `RUNTIME_COLORS` only, local-only arcs gated on `localPilotMask`, and no
 * allocation-sensitive surprises (a recording Graphics stub).
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { WeaponId } from '@content/types';
import { fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { getLiveOverhaulContext } from '@sim/systems/combat';
import { FLAMER_BEHAVIOR } from '@sim/systems/weapons/flamer';
import { drawFlamerOverhauls } from '@render/overhauls/flamer';
import type { OverhaulRenderFrame } from '@render/overhauls/types';
import { RUNTIME_COLORS, playerShotSpriteId } from '@render/vfx';
import { createV07WorldInit } from '../../sim/bots/campaignBots';

const fam = (family: number, rank: number): number => ((1 << rank) - 1) << (family * 3);
const PALETTE = new Set<number>(Object.values(RUNTIME_COLORS).map((c) => c.color));

interface Rec {
  calls: Record<string, number>;
  colors: Set<number>;
  /** Arc sweeps (fraction of a full turn). */
  arcs: number[];
  radii: number[];
  /** Stroke widths (px × scale). */
  widths: number[];
  rectCentersY: number[];
}

function recorder(): { g: Graphics; rec: Rec } {
  const rec: Rec = { calls: {}, colors: new Set(), arcs: [], radii: [], widths: [], rectCentersY: [] };
  const g: Record<string, unknown> = {};
  for (const name of ['moveTo', 'lineTo', 'circle', 'rect']) {
    g[name] = (_x: number, y: number, _w: number, h: number) => {
      if (name === 'rect') rec.rectCentersY.push(y + h / 2);
      rec.calls[name] = (rec.calls[name] ?? 0) + 1;
      return g;
    };
  }
  g.arc = (_x: number, _y: number, _r: number, a0: number, a1: number) => {
    rec.calls.arc = (rec.calls.arc ?? 0) + 1;
    rec.radii.push(_r);
    rec.arcs.push((a1 - a0) / (Math.PI * 2));
    return g;
  };
  for (const name of ['stroke', 'fill']) {
    g[name] = (style: { color: number; width?: number }) => {
      rec.calls[name] = (rec.calls[name] ?? 0) + 1;
      rec.colors.add(style.color);
      if (name === 'stroke') rec.widths.push(style.width ?? 0);
      return g;
    };
  }
  return { g: g as unknown as Graphics, rec };
}

function frameFor(world: WorldState, g: Graphics, localPilotMask = 0b11): OverhaulRenderFrame {
  return { world, alpha: 1, vfxTick: 7, g, scale: 2, colors: RUNTIME_COLORS, reducedFlash: false, reducedMotion: false, localPilotMask };
}

function world2p(p1Mask: number, p2: WeaponId, p2Mask: number): WorldState {
  const init = createV07WorldInit({ seed: 7, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_flamer', p2], startWeaponLevel: 6 });
  const world = createWorldState({ ...init, registry: CONTENT_REGISTRY });
  world.timeline.takeoffTicksRemaining = 0;
  world.players[0].upgradeMask = p1Mask;
  world.players[1].upgradeMask = p2Mask;
  for (const p of world.players) p.iFrames = 100_000;
  world.players[0].x = world.players[0].prevX = fxFromInt(200);
  world.players[1].x = world.players[1].prevX = fxFromInt(80);
  return world;
}

describe('drawFlamerOverhauls (L4d)', () => {
  it('draws nothing for a bare Fire Shark or for other planes', () => {
    const world = world2p(0, 'wpn_spread', fam(0, 3));
    for (let t = 0; t < 30; t++) stepWorld(world, INPUT_BIT.FIRE, INPUT_BIT.FIRE, CONTENT_REGISTRY);
    const { g, rec } = recorder();
    drawFlamerOverhauls(frameFor(world, g));
    expect(rec.calls).toEqual({});
  });

  it('Dragon Breath: the charge arc is local-only and the furnace wall draws once the hold passes 60 ticks', () => {
    const world = world2p(fam(0, 3), 'wpn_spread', 0);
    for (let t = 0; t < 30; t++) stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.FOCUS, 0, CONTENT_REGISTRY);
    expect(world.players[0].focusHeldTicks).toBeLessThan(60);
    const local = recorder();
    drawFlamerOverhauls(frameFor(world, local.g, 0b01));
    const remote = recorder();
    drawFlamerOverhauls(frameFor(world, remote.g, 0b10));
    expect(local.rec.calls.arc).toBe(1);
    expect(remote.rec.calls.arc).toBeUndefined();
    for (let t = 0; t < 70; t++) stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.FOCUS, 0, CONTENT_REGISTRY);
    const wall = recorder();
    drawFlamerOverhauls(frameFor(world, wall.g));
    const p = world.players[0];
    const y = (p.y / 256 - 112) * 2;
    expect(wall.rec.rectCentersY).toEqual([y, y]);
    p.prevY = p.y = fxFromInt(65);
    const clamped = recorder();
    drawFlamerOverhauls(frameFor(world, clamped.g));
    expect(clamped.rec.rectCentersY).toEqual([16, 16]);
    expect([...wall.rec.colors].every((c) => PALETTE.has(c))).toBe(true);
  });

  it('Wide Wings trail, Whirls tails, White-Hot halo and the Solar anchor with ignited partner shots all draw from sim state', () => {
    // The draw hook reads card bits, so Hydra III and Nova III share one (otherwise illegal two-Capstone) mask here.
    const world = world2p(fam(1, 3) | fam(2, 3), 'wpn_spread', 0);
    for (let t = 0; t < 70; t++) stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.RIGHT, INPUT_BIT.FIRE, CONTENT_REGISTRY);
    const p = world.players[0];
    FLAMER_BEHAVIOR.onBomb(getLiveOverhaulContext(world, CONTENT_REGISTRY), p, fxFromInt(80), fxFromInt(220));
    for (let t = 0; t < 12; t++) stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.RIGHT, INPUT_BIT.FIRE, CONTENT_REGISTRY);
    const { g, rec } = recorder();
    drawFlamerOverhauls(frameFor(world, g));
    expect(rec.calls.stroke).toBeGreaterThan(4);
    expect(rec.calls.circle).toBeGreaterThan(3);
    expect(rec.calls.rect, 'white-hot flame glints').toBeGreaterThan(0);
    expect(rec.colors.has(RUNTIME_COLORS.flameEmberHot.color), 'ignited partner shots').toBe(true);
    expect(rec.colors.has(RUNTIME_COLORS.burnEmber.color), 'burning trail').toBe(true);
    expect([...rec.colors].every((c) => PALETTE.has(c))).toBe(true);
  });

  it('Dragon Lance draws its 120 px close-band brackets only while focused, dimmer for remote pilots', () => {
    const world = world2p(fam(0, 2), 'wpn_spread', 0);
    for (let t = 0; t < 10; t++) stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.FOCUS, 0, CONTENT_REGISTRY);
    const lance = recorder();
    drawFlamerOverhauls(frameFor(world, lance.g));
    const core = world2p(fam(0, 1), 'wpn_spread', 0);
    for (let t = 0; t < 10; t++) stepWorld(core, INPUT_BIT.FIRE | INPUT_BIT.FOCUS, 0, CONTENT_REGISTRY);
    const coreOnly = recorder();
    drawFlamerOverhauls(frameFor(core, coreOnly.g));
    expect(lance.rec.calls.moveTo! - coreOnly.rec.calls.moveTo!).toBe(2);
    for (let t = 0; t < 10; t++) stepWorld(world, INPUT_BIT.FIRE, 0, CONTENT_REGISTRY);
    const free = recorder();
    drawFlamerOverhauls(frameFor(world, free.g));
    expect(free.rec.calls).toEqual({});
  });

  it('Hydra Steering chevrons lean with the strafe and vanish at rest or under Focus', () => {
    const world = world2p(fam(1, 1), 'wpn_spread', 0);
    for (let t = 0; t < 20; t++) stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.RIGHT, 0, CONTENT_REGISTRY);
    const steer = recorder();
    drawFlamerOverhauls(frameFor(world, steer.g));
    expect(steer.rec.calls.moveTo).toBe(2);
    expect(steer.rec.colors.has(RUNTIME_COLORS.flameEmberHot.color)).toBe(true);
    expect(steer.rec.widths.slice().sort()).toEqual([2, 4]);
    expect(steer.rec.colors.has(RUNTIME_COLORS.flameEmber.color)).toBe(true);
    for (let t = 0; t < 30; t++) stepWorld(world, INPUT_BIT.FIRE, 0, CONTENT_REGISTRY);
    const rest = recorder();
    drawFlamerOverhauls(frameFor(world, rest.g));
    expect(rest.rec.calls).toEqual({});
  });

  it('Fire-Ring Whirls tails thicken into a heavy wake while the plane moves', () => {
    const world = world2p(fam(1, 3), 'wpn_spread', 0);
    for (let t = 0; t < 70; t++) stepWorld(world, INPUT_BIT.FIRE, 0, CONTENT_REGISTRY);
    const still = recorder();
    drawFlamerOverhauls(frameFor(world, still.g));
    for (let t = 0; t < 10; t++) stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.LEFT, 0, CONTENT_REGISTRY);
    const moving = recorder();
    drawFlamerOverhauls(frameFor(world, moving.g));
    // At rest the six tails are 2 px ember streaks; moving they burn 3 px thick (scale 2; the trail ribbons stay 3 px).
    expect(still.rec.widths.filter((w) => w === 4)).toHaveLength(6);
    expect(moving.rec.widths.filter((w) => w === 4)).toHaveLength(1); // Only the sweeping Hydra chevron stays 2 px.
    expect(moving.rec.widths.filter((w) => w === 6).length).toBeGreaterThanOrEqual(still.rec.widths.filter((w) => w === 6).length + 6);
  });

  it('shows the local Recycler refund inside White-Hot, independent of packed Dragon charge', () => {
    const world = world2p(fam(2, 2), 'wpn_spread', 0);
    const regs = world.players[0].overhaulRegs;
    regs[3] = world.tick + 90;
    regs[4] = 3 * 1_048_576;
    const read = (mask: number) => {
      const { g, rec } = recorder();
      drawFlamerOverhauls({ ...frameFor(world, g, mask), reducedFlash: true });
      return rec;
    };
    expect(read(1).calls.rect).toBe(1);
    regs[4] += 45_000;
    expect(read(1).calls.rect).toBe(2);
    expect(read(1).arcs).toEqual([0.25]);
    expect(read(2).calls.rect).toBeUndefined();
    regs[3] = world.tick;
    expect(read(1).calls.rect).toBeUndefined();
  });

  it('separates paused Breath charge from Solar extension use and drains the bonus arc first', () => {
    const world = world2p(fam(0, 3) | fam(2, 3), 'wpn_spread', 0);
    const regs = world.players[0].overhaulRegs;
    regs[4] = 42 + 1_048_576 * (5 + 1_024 * (30 + 1_024 * 120));
    regs[3] = world.tick + 600;
    const { g, rec } = recorder();
    drawFlamerOverhauls(frameFor(world, g));
    expect(rec.radii).toEqual([28, 34, 39]);
    expect(rec.arcs).toEqual([0.5, 1, 0.5]);
    expect(rec.colors.has(RUNTIME_COLORS.powerRingHi.color)).toBe(true);
    regs[3] = world.tick + 480;
    const base = recorder();
    drawFlamerOverhauls(frameFor(world, base.g));
    expect(base.rec.radii).toEqual([28, 34]);
  });

  it('the White-Hot countdown arc runs over 6 s, or Solar Flare’s 8 s', () => {
    const arcAfterBomb = (mask: number): number => {
      const world = world2p(mask, 'wpn_spread', 0);
      const p = world.players[0];
      FLAMER_BEHAVIOR.onBomb(getLiveOverhaulContext(world, CONTENT_REGISTRY), p, p.x, p.y);
      for (let t = 0; t < 120; t++) stepWorld(world, 0, 0, CONTENT_REGISTRY);
      const { g, rec } = recorder();
      drawFlamerOverhauls(frameFor(world, g));
      return Math.max(...rec.arcs);
    };
    expect(arcAfterBomb(fam(2, 1))).toBeCloseTo(240 / 360, 2);
    expect(arcAfterBomb(fam(2, 3))).toBeCloseTo(360 / 480, 2);
  });

  it('Dragon Core ribbon keeps its focused max-width sprite during Flywheel coast at Lv 1–5 and reverts on expiry', () => {
    const world = world2p(fam(0, 1), 'wpn_spread', 0);
    const slot = world.pools.playerShots[0]!;
    slot.weaponId = 'wpn_flamer';
    slot.pilot = 0;
    slot.shotClass = 1;
    slot.upgradeMask = fam(0, 1);
    slot.uid = 1;
    slot.ageTicks = 0;
    slot.tendrilIdx = 0;
    for (const lv of [1, 2, 3, 4, 5] as const) {
      slot.weaponLevel = lv;
      const held = playerShotSpriteId(slot, [{ prevInputMask: INPUT_BIT.FOCUS, focused: true }]);
      const coasting = playerShotSpriteId(slot, [{ prevInputMask: 0, focused: true }]);
      const expired = playerShotSpriteId(slot, [{ prevInputMask: 0, focused: false }]);
      const fallbackHeld = playerShotSpriteId(slot, [{ prevInputMask: INPUT_BIT.FOCUS }]);
      expect(coasting).toBe(held);
      expect(fallbackHeld).toBe(held);
      expect(expired).not.toBe(held);
    }
  });
});
