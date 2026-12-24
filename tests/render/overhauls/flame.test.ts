/**
 * Overhauls v4 — `wpn_flame` (HG-9 Iron Bastion) Overhaul render hook (`drawFlameOverhauls`):
 * draws Airburst Wall local wide-arc focus bracket, Concussion Shells / Bunker Buster focused cores, Bunker Buster
 * 50%-slow Flak Smoke clouds and fracture flicker, Recoil Strafe moving thruster flare and craters, Drop Mines local
 * mobile deployment gauge, Rolling Barrage curtain links and boss bite, BASTION pulse/reflect/Aegis ring, nothing for
 * a bare Iron Bastion, and only from `RUNTIME_COLORS` flame / hot-spark entries, all translucent.
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { FX_SCALE } from '@sim/constants';
import { allocBossEnemy, allocEnemy, allocHazard, allocPlayerShot } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import { ANCHOR_STATE, SHOT_BEHAVIOR } from '@sim/systems/weapons/index';
import { drawFlameOverhauls } from '@render/overhauls/flame';
import type { OverhaulRenderFrame } from '@render/overhauls/types';
import { RUNTIME_COLORS } from '@render/vfx';

const bit = (id: keyof typeof WEAPON_UPGRADES): number => 1 << WEAPON_UPGRADES[id].bit;

interface Recorder {
  readonly g: Graphics;
  readonly circles: { readonly x: number; readonly y: number; readonly r: number }[];
  readonly radii: number[];
  readonly colors: number[];
  readonly alphas: number[];
  strokes: number;
  fills: number;
}

function recorder(): Recorder {
  const rec = { circles: [] as { x: number; y: number; r: number }[], radii: [] as number[], colors: [] as number[], alphas: [] as number[], strokes: 0, fills: 0 } as Recorder & { g: unknown };
  const g: Record<string, unknown> = {};
  g.circle = (x: number, y: number, radius: number) => {
    rec.circles.push({ x, y, r: radius });
    rec.radii.push(radius);
    return g;
  };
  for (const m of ['moveTo', 'lineTo', 'arc', 'rect']) g[m] = () => g;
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

function makeWorld(mask: number, partner = false): WorldState {
  const world = createWorldState({
    contentHash: CONTENT_REGISTRY.contentHash,
    runSeed: 1,
    mode: partner ? 'coop' : 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    registry: CONTENT_REGISTRY,
    weapons: ['wpn_flame', partner ? 'wpn_spread' : null],
    startWeaponLevel: 6,
    initialAutofire: [false, false],
  });
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = 135 * FX_SCALE;
  p.y = p.prevY = 300 * FX_SCALE;
  if (partner) {
    const q = world.players[1];
    q.x = q.prevX = 175 * FX_SCALE;
    q.y = q.prevY = 300 * FX_SCALE;
  }
  return world;
}

function frame(world: WorldState, rec: Recorder, localPilotMask = 0b11): OverhaulRenderFrame {
  return { world, alpha: 1, vfxTick: 7, g: rec.g, scale: 2, colors: RUNTIME_COLORS, reducedFlash: false, reducedMotion: false, localPilotMask };
}

function plantAnchor(world: WorldState, xPx: number, yPx: number, tick: number): void {
  const s = world.pools.playerShots[allocPlayerShot(world)]!;
  s.pilot = 0;
  s.weaponId = 'wpn_flame';
  s.x = s.prevX = xPx * FX_SCALE;
  s.y = s.prevY = yPx * FX_SCALE;
  s.shotBehavior = SHOT_BEHAVIOR.ANCHOR;
  s.anchorState = ANCHOR_STATE.PLANTED;
  s.anchorRadiusFx = 6_144;
  s.spawnedTick = tick;
}

const FLAME_COLORS: ReadonlySet<number> = new Set<number>(
  (['torchEmber', 'torchEmberHot', 'torchRing', 'sparkTorch', 'sparkTorchCrest', 'sparkHot', 'slagBase'] as const).map(
    (k) => RUNTIME_COLORS[k].color,
  ),
);

describe('drawFlameOverhauls', () => {
  it('draws nothing for a bare Iron Bastion, or a card set with nothing live on the field', () => {
    for (const mask of [0, bit('wu_flame_backdraft_1'), bit('wu_flame_lance_1')]) {
      const rec = recorder();
      drawFlameOverhauls(frame(makeWorld(mask), rec));
      expect(rec.strokes + rec.fills, `${mask}`).toBe(0);
    }
  });

  it('Airburst Wall draws a local-only translucent wide-arc focus bracket when Focused', () => {
    const world = makeWorld(bit('wu_flame_lance_1'));
    const p = world.players[0];
    const unfocused = recorder();
    drawFlameOverhauls(frame(world, unfocused));
    expect(unfocused.strokes + unfocused.fills).toBe(0);

    p.focused = true;
    const focused = recorder();
    drawFlameOverhauls(frame(world, focused));
    expect(focused.strokes).toBe(2);
    expect(focused.fills).toBe(0);
    for (const c of focused.colors) expect(FLAME_COLORS.has(c), c.toString(16)).toBe(true);
    for (const a of focused.alphas) expect(a).toBeLessThan(1);

    const remote = recorder();
    drawFlameOverhauls(frame(world, remote, 0b10));
    expect(remote.strokes + remote.fills).toBe(0);
  });

  it('Concussion Shells & Bunker Buster draw brighter translucent cores on focused primaries only', () => {
    const world = makeWorld(bit('wu_flame_lance_1') | bit('wu_flame_lance_2'));
    const shot = world.pools.playerShots[allocPlayerShot(world)]!;
    shot.pilot = 0;
    shot.weaponId = 'wpn_flame';
    shot.x = shot.prevX = 135 * FX_SCALE;
    shot.y = shot.prevY = 200 * FX_SCALE;

    shot.firedFocused = false;
    const free = recorder();
    drawFlameOverhauls(frame(world, free, 0));
    expect(free.fills).toBe(0);

    shot.firedFocused = true;
    const rank2 = recorder();
    drawFlameOverhauls(frame(world, rank2, 0));
    expect(rank2.fills).toBe(2);
    expect(rank2.colors).toEqual([RUNTIME_COLORS.torchEmberHot.color, RUNTIME_COLORS.sparkHot.color]);
    for (const a of rank2.alphas) expect(a).toBeLessThan(1);

    world.players[0].upgradeMask |= bit('wu_flame_lance_3');
    const rank3 = recorder();
    drawFlameOverhauls(frame(world, rank3, 0));
    expect(rank3.fills).toBe(2);
    expect(rank3.alphas[1]!).toBeGreaterThan(rank2.alphas[1]!);
  });

  it('Bunker Buster draws 30 px translucent Flak Smoke clouds with brighter rims while projecting a slow field', () => {
    const world = makeWorld(bit('wu_flame_lance_1') | bit('wu_flame_lance_2') | bit('wu_flame_lance_3'));
    const h = world.pools.hazards[allocHazard(world)]!;
    h.kind = 'swap_shockwave';
    h.pilot = 0;
    h.x = 135 * FX_SCALE;
    h.y = 150 * FX_SCALE;
    h.radiusFx = 7_680;
    h.remainingTicks = 48;
    h.maxTicks = 48;

    const passive = recorder();
    drawFlameOverhauls(frame(world, passive, 0));
    expect([passive.fills, passive.strokes]).toEqual([1, 1]);
    expect(passive.radii).toEqual([30 * 2, 30 * 2]);
    expect(passive.colors).toEqual([RUNTIME_COLORS.slagBase.color, RUNTIME_COLORS.torchEmber.color]);
    for (const a of passive.alphas) expect(a).toBeLessThan(1);

    // Activate matching slow field -> brighter brass-tungsten slow rim.
    const sf = world.slowFields[0]!;
    sf.active = true;
    sf.ownerPilot = 0;
    sf.kind = 0;
    sf.x0 = h.x;
    sf.y0 = h.y;
    sf.radiusFx = h.radiusFx;
    sf.scaleBps = 5_000;
    const active = recorder();
    drawFlameOverhauls(frame(world, active, 0));
    expect([active.fills, active.strokes]).toEqual([1, 1]);
    expect(active.colors).toEqual([RUNTIME_COLORS.slagBase.color, RUNTIME_COLORS.sparkTorchCrest.color]);
    expect(active.alphas[1]!).toBeGreaterThan(passive.alphas[1]!);
  });

  it('draws Recoil Strafe craters, Rolling Barrage curtain links and local Drop Mine charge arc in flame colours only', () => {
    const world = makeWorld(bit('wu_flame_napalm_1') | bit('wu_flame_napalm_2') | bit('wu_flame_napalm_3'));
    const h = world.pools.hazards[allocHazard(world)]!;
    h.kind = 'napalm';
    h.pilot = 0;
    h.x = 135 * FX_SCALE;
    h.y = 60 * FX_SCALE;
    h.radiusFx = 7_168;
    h.remainingTicks = h.maxTicks = 180;
    const patchOnly = recorder();
    drawFlameOverhauls(frame(world, patchOnly));
    expect(patchOnly.strokes).toBe(1);
    expect(patchOnly.fills).toBe(3);

    plantAnchor(world, 100, 60, 10);
    plantAnchor(world, 170, 60, 50);
    // Sim flame register 4 (`R_MINE_CHARGE`): 30/60 t moving & firing -> mobile mine charge arc at 50%.
    world.players[0].overhaulRegs[4] = 30;
    const all = recorder();
    drawFlameOverhauls(frame(world, all));
    expect(all.strokes).toBeGreaterThan(patchOnly.strokes + 2);
    for (const c of all.colors) expect(FLAME_COLORS.has(c), c.toString(16)).toBe(true);

    // The Drop Mine charge arc is local-only and centred at the mine landing point (`planeY - capPx + 24 px`).
    const remote = recorder();
    drawFlameOverhauls(frame(world, remote, 0b10));
    expect(remote.strokes).toBe(all.strokes - 2);
    expect(all.colors.slice(-2)).toEqual([RUNTIME_COLORS.slagBase.color, RUNTIME_COLORS.sparkTorchCrest.color]);
    const chargeRing = all.circles.at(-1)!;
    expect(chargeRing.x).toBe(135 * 2);
    expect(chargeRing.y).toBe((300 - 180 + 24) * 2);
    expect(chargeRing.r).toBe(7 * 2);
  });

  it.each([60, 45])('draws one fading BASTION pulse edge for 14 ticks of the %i-tick cycle', (period) => {
    const world = makeWorld(bit('wu_flame_backdraft_1') | (period === 45 ? bit('wu_flame_backdraft_2') : 0));
    world.players[0].overhaulRegs[6] = 100 + period;
    const at = (age: number, reduced = false) => {
      world.tick = 101 + age;
      const rec = recorder();
      drawFlameOverhauls({ ...frame(world, rec), reducedMotion: reduced, reducedFlash: reduced });
      return rec;
    };
    expect(at(-1).strokes).toBe(0);
    const first = at(0);
    const last = at(13);
    expect(first.colors).toEqual([RUNTIME_COLORS.sparkTorchCrest.color]);
    expect(first.fills).toBe(0);
    expect(first.radii[0]).toBeLessThan(last.radii[0]!);
    expect(last.radii).toEqual([96 * 2]);
    expect(last.alphas[0]).toBeLessThan(first.alphas[0]!);
    expect(at(14).strokes).toBe(0);
    expect(at(0, true).radii).toEqual(last.radii);
    expect(at(0, true).alphas[0]).toBeLessThan(first.alphas[0]!);
  });

  it('marks only a Counter-Battery return in flight with an ember trail and a directional crest', () => {
    const world = makeWorld(bit('wu_flame_backdraft_2'));
    const shot = world.pools.playerShots[allocPlayerShot(world)]!;
    Object.assign(shot, { weaponId: 'wpn_flame', pilot: 0, genDepth: 1, isShrapnel: true, vx: 6 * FX_SCALE });
    const start = recorder();
    drawFlameOverhauls(frame(world, start));
    expect(start.strokes).toBe(0);
    shot.x = 12 * FX_SCALE;
    const rec = recorder();
    drawFlameOverhauls({ ...frame(world, rec), reducedFlash: true });
    expect(rec.colors).toEqual([RUNTIME_COLORS.torchEmberHot.color, RUNTIME_COLORS.sparkTorchCrest.color]);
    shot.genDepth = 0;
    const primary = recorder();
    drawFlameOverhauls(frame(world, primary));
    expect(primary.strokes).toBe(0);
  });

  it('draws the Aegis ring track: faint around the pilot, brighter around both pilots while the partner is within 96 px', () => {
    const world = makeWorld(bit('wu_flame_backdraft_1') | bit('wu_flame_backdraft_2') | bit('wu_flame_backdraft_3'), true);
    const near = recorder();
    drawFlameOverhauls(frame(world, near));
    expect(near.strokes).toBe(1);
    world.players[1].x = world.players[1].prevX = 260 * FX_SCALE;
    const far = recorder();
    drawFlameOverhauls(frame(world, far));
    expect(far.strokes).toBe(1);
    expect(far.alphas[0]!).toBeLessThan(near.alphas[0]!);
    expect(far.colors).toEqual([RUNTIME_COLORS.torchRing.color]);
  });

  it('boss condition cues: the Aegis ring on a boss part flares and bites it; a part out of reach gets nothing', () => {
    const world = makeWorld(bit('wu_flame_backdraft_1') | bit('wu_flame_backdraft_2') | bit('wu_flame_backdraft_3'));
    const part = world.pools.enemies[allocBossEnemy(world)]!;
    part.hpSub = 1_000;
    part.bossPartId = 'boss_s1_colossus_turret_fl';
    part.radiusFx = 20 * FX_SCALE;
    part.x = 135 * FX_SCALE;
    part.y = 240 * FX_SCALE;
    const on = recorder();
    drawFlameOverhauls(frame(world, on));
    expect(on.strokes).toBe(3);
    for (const c of on.colors) expect(FLAME_COLORS.has(c), c.toString(16)).toBe(true);
    for (const a of on.alphas) expect(a).toBeLessThan(1);
    part.y = 200 * FX_SCALE;
    const off = recorder();
    drawFlameOverhauls(frame(world, off));
    expect(off.strokes).toBe(1);
  });

  it('boss condition cues: a Rolling Barrage curtain link across a boss part bites it fully, Drop Mine alone half as bright', () => {
    const world = makeWorld(bit('wu_flame_napalm_1') | bit('wu_flame_napalm_2') | bit('wu_flame_napalm_3'));
    const part = world.pools.enemies[allocBossEnemy(world)]!;
    part.hpSub = 1_000;
    part.bossPartId = 'boss_s1_colossus_turret_fl';
    part.radiusFx = 20 * FX_SCALE;
    part.x = 135 * FX_SCALE;
    part.y = 60 * FX_SCALE;
    plantAnchor(world, 120, 60, 10);
    const half = recorder();
    drawFlameOverhauls(frame(world, half, 0));
    expect(half.strokes).toBe(2);
    const halfAlpha = Math.max(...half.alphas);
    plantAnchor(world, 170, 60, 50);
    const full = recorder();
    drawFlameOverhauls(frame(world, full, 0));
    expect(full.strokes).toBe(5);
    expect(Math.max(...full.alphas.slice(3))).toBeGreaterThan(halfAlpha);
    part.x = 30 * FX_SCALE;
    part.y = 200 * FX_SCALE;
    const none = recorder();
    drawFlameOverhauls(frame(world, none, 0));
    expect(none.strokes).toBe(3);
  });

  it('Bunker Buster: fractured stage units flicker tungsten-gold; partner burns and boss parts do not', () => {
    const world = makeWorld(bit('wu_flame_lance_1') | bit('wu_flame_lance_2') | bit('wu_flame_lance_3'));
    const burning = world.pools.enemies[allocEnemy(world)]!;
    burning.x = 100 * FX_SCALE;
    burning.y = 100 * FX_SCALE;
    burning.hpSub = 1_000;
    burning.radiusFx = 4 * FX_SCALE;
    burning.burnTicks = 60;
    burning.burnPilot = 0;
    const cold = world.pools.enemies[allocEnemy(world)]!;
    cold.hpSub = 1_000;
    const partnerBurn = world.pools.enemies[allocEnemy(world)]!;
    partnerBurn.hpSub = 1_000;
    partnerBurn.burnTicks = 60;
    partnerBurn.burnPilot = 1;
    const part = world.pools.enemies[allocBossEnemy(world)]!;
    part.hpSub = 1_000;
    part.burnTicks = 60;
    part.bossPartId = 'boss_s1_colossus_turret_fl';
    const rec = recorder();
    drawFlameOverhauls(frame(world, rec, 0));
    expect([rec.strokes, rec.fills]).toEqual([1, 1]);
    for (const a of rec.alphas) expect(a).toBeLessThan(1);
    const calm = recorder();
    drawFlameOverhauls({ ...frame(world, calm, 0), reducedMotion: true });
    expect([calm.strokes, calm.fills]).toEqual([1, 0]);
  });

  it('Recoil Strafe draws a subtle translucent brass thruster flare only while moving (reg 7)', () => {
    const world = makeWorld(bit('wu_flame_napalm_1'));
    const idle = recorder();
    drawFlameOverhauls(frame(world, idle));
    expect(idle.strokes + idle.fills).toBe(0);
    world.players[0].overhaulRegs[7] = 1;
    const moving = recorder();
    drawFlameOverhauls(frame(world, moving));
    expect(moving.strokes).toBe(2);
    expect(moving.colors).toEqual([RUNTIME_COLORS.torchRing.color, RUNTIME_COLORS.sparkTorchCrest.color]);
    for (const a of moving.alphas) expect(a).toBeLessThan(1);
  });
});
