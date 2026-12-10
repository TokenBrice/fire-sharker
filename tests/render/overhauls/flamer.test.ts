/**
 * Refit v2 Wave 2 — Fire Shark Overhaul L4d draw hook (`drawFlamerOverhauls`): each card's cue draws from the live sim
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
import { RUNTIME_COLORS } from '@render/vfx';
import { createV07WorldInit } from '../../sim/bots/campaignBots';

const fam = (family: number, rank: number): number => ((1 << rank) - 1) << (family * 3);
const PALETTE = new Set<number>(Object.values(RUNTIME_COLORS).map((c) => c.color));

interface Rec {
  calls: Record<string, number>;
  colors: Set<number>;
}

function recorder(): { g: Graphics; rec: Rec } {
  const rec: Rec = { calls: {}, colors: new Set() };
  const g: Record<string, unknown> = {};
  for (const name of ['moveTo', 'lineTo', 'arc', 'circle', 'rect']) {
    g[name] = () => {
      rec.calls[name] = (rec.calls[name] ?? 0) + 1;
      return g;
    };
  }
  for (const name of ['stroke', 'fill']) {
    g[name] = (style: { color: number }) => {
      rec.calls[name] = (rec.calls[name] ?? 0) + 1;
      rec.colors.add(style.color);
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

  it('Dragon Breath: the charge arc is local-only and the furnace wall draws once the hold passes 90 ticks', () => {
    const world = world2p(fam(0, 3), 'wpn_spread', 0);
    for (let t = 0; t < 30; t++) stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.FOCUS, 0, CONTENT_REGISTRY);
    const local = recorder();
    drawFlamerOverhauls(frameFor(world, local.g, 0b01));
    const remote = recorder();
    drawFlamerOverhauls(frameFor(world, remote.g, 0b10));
    expect(local.rec.calls.arc).toBe(1);
    expect(remote.rec.calls.arc).toBeUndefined();
    for (let t = 0; t < 70; t++) stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.FOCUS, 0, CONTENT_REGISTRY);
    const wall = recorder();
    drawFlamerOverhauls(frameFor(world, wall.g));
    expect(wall.rec.calls.rect).toBeGreaterThanOrEqual(2);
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
});
