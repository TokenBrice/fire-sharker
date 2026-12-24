/**
 * Overhauls v3 — `wpn_seeker` Overhaul render hook (`drawSeekerOverhauls`): the focused reticle (local only), Long Lock
 * armor-shred pips, the Designator beacon (both pilots), the Lightning Rod graze-heat arc (local only), the Picket Line
 * slowing screen, nothing for a bare Wasp, translucent strokes only, and only `RUNTIME_COLORS` seeker / lock / graze /
 * slow entries.
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { FX_SCALE } from '@sim/constants';
import { allocEnemy, allocPlayerShot } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import { SHOT_BEHAVIOR } from '@sim/systems/weapons/index';
import { drawSeekerOverhauls } from '@render/overhauls/seeker';
import type { OverhaulRenderFrame } from '@render/overhauls/types';
import { RUNTIME_COLORS } from '@render/vfx';

/** Temporary legacy register indices until Wave 3B rewrites `drawSeekerOverhauls` and this suite for Volt Wing-Pods. */
const WASP_REG = {
  RETICLE_DIST: 0,
  LOCK_UID: 1,
  LOCK_TICKS: 2,
  BEACON_UID: 3,
  BEACON_UNTIL: 4,
  GRAZE_HEAT: 5,
  ROD_READY_TICK: 6,
  SHRED: 7,
} as const;
const WASP_ROLE = { HOMING: -1, GUIDED: 1, INTERCEPT: 2, BEACON: 3, AIR: 4, PICKET: 10 } as const;

const bit = (id: keyof typeof WEAPON_UPGRADES): number => 1 << WEAPON_UPGRADES[id].bit;
const G12 = bit('wu_seeker_vector_1') | bit('wu_seeker_vector_2');
const G123 = G12 | bit('wu_seeker_vector_3');
const S123 = bit('wu_seeker_whip_1') | bit('wu_seeker_whip_2') | bit('wu_seeker_whip_3');
const E12 = bit('wu_seeker_escort_1') | bit('wu_seeker_escort_2');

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

function makeWorld(mask: number): WorldState {
  const world = createWorldState({
    contentHash: CONTENT_REGISTRY.contentHash,
    runSeed: 1,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    registry: CONTENT_REGISTRY,
    weapons: ['wpn_seeker', null],
    startWeaponLevel: 6,
    initialAutofire: [false, false],
  });
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = 135 * FX_SCALE;
  p.y = p.prevY = 300 * FX_SCALE;
  return world;
}

function frame(world: WorldState, rec: Recorder, localPilotMask = 0b11): OverhaulRenderFrame {
  return { world, alpha: 1, vfxTick: 7, g: rec.g, scale: 2, colors: RUNTIME_COLORS, reducedFlash: false, reducedMotion: false, localPilotMask };
}

function enemyAt(world: WorldState, xPx: number, yPx: number, armorBps = 0): WorldState['pools']['enemies'][number] {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.x = xPx * FX_SCALE;
  e.y = yPx * FX_SCALE;
  e.hpSub = 1_000;
  e.radiusFx = 12 * FX_SCALE;
  e.armorBps = armorBps;
  return e;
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

describe('drawSeekerOverhauls', () => {
  it('draws nothing for a bare Wasp, or a card set with nothing live on the field', () => {
    for (const mask of [0, bit('wu_seeker_vector_1'), S123, E12]) expect(draw(makeWorld(mask)).strokes, `${mask}`).toBe(0);
  });

  it('draws the focused reticle and sight line for local pilots only', () => {
    const world = makeWorld(G12);
    const p = world.players[0];
    p.focused = true;
    p.overhaulRegs[WASP_REG.RETICLE_DIST] = 61_440;
    const local = draw(world);
    expect(local.strokes).toBe(3);
    expect(local.colors.slice(-2)).toEqual([RUNTIME_COLORS.ordnanceOutline.color, RUNTIME_COLORS.lockBracket.color]);
    expectWaspStyle(local);
    expect(draw(world, 0b10).strokes).toBe(0);
  });

  it('Long Lock: armor-shred pips mark the target the guided swarm is stripping', () => {
    const world = makeWorld(G12);
    const e = enemyAt(world, 135, 120, 4_000);
    world.players[0].overhaulRegs[WASP_REG.SHRED] = (e.uid + 1) * 16 + 3;
    const rec = draw(world, 0);
    expect(rec.strokes).toBe(1);
    expect(rec.colors).toEqual([RUNTIME_COLORS.sparkSeekerHot.color]);
    expectWaspStyle(rec);
    // No pips once the target is gone.
    e.active = false;
    expect(draw(world, 0).strokes).toBe(0);
  });

  it('Designator Beacon: brackets and a countdown ring on the beacon, visible to both pilots', () => {
    const world = makeWorld(G123);
    const e = enemyAt(world, 135, 120);
    const regs = world.players[0].overhaulRegs;
    regs[WASP_REG.BEACON_UID] = e.uid + 1;
    regs[WASP_REG.BEACON_UNTIL] = world.tick + 180;
    const remote = draw(world, 0b10);
    expect(remote.strokes).toBe(2);
    expectWaspStyle(remote);
    // An expired beacon draws nothing.
    regs[WASP_REG.BEACON_UNTIL] = world.tick - 1;
    expect(draw(world, 0b10).strokes).toBe(0);
  });

  it('Lightning Rod traces the answering micro, excluding drones, wingman fire and the normal swarm', () => {
    const world = makeWorld(S123);
    world.players[0].overhaulRegs[WASP_REG.ROD_READY_TICK] = 10;
    const shot = world.pools.playerShots[allocPlayerShot(world)]!;
    Object.assign(shot, { tendrilIdx: WASP_ROLE.HOMING, spawnedTick: 0 });
    Object.assign(shot, { weaponId: 'wpn_seeker', pilot: 0, y: 70 * FX_SCALE, originY: 80 * FX_SCALE, vy: -5 * FX_SCALE });
    expect(draw(world).strokes).toBe(0);
    shot.isShrapnel = true;
    expect(draw(world).colors).toEqual([RUNTIME_COLORS.grazeSpark.color]);
    shot.tendrilIdx = WASP_ROLE.PICKET;
    expect(draw(world).strokes).toBe(0);
    shot.tendrilIdx = WASP_ROLE.HOMING;
    shot.moduleShot = true;
    expect(draw(world).strokes).toBe(0);
    shot.moduleShot = false;
    shot.shotBehavior = SHOT_BEHAVIOR.ORBIT;
    expect(draw(world).strokes).toBe(0);
  });

  it('Lightning Rod: graze heat draws a charge arc around the local plane', () => {
    const world = makeWorld(S123);
    world.players[0].overhaulRegs[WASP_REG.GRAZE_HEAT] = 6_000;
    const rec = draw(world);
    expect(rec.strokes).toBe(2);
    expect(new Set(rec.colors)).toEqual(new Set([RUNTIME_COLORS.grazeSpark.color]));
    expectWaspStyle(rec);
    expect(draw(world, 0b10).strokes).toBe(0);
  });

  it('Picket Line: a picket on station draws its bracket and the slowing screen line', () => {
    const world = makeWorld(E12);
    const s = world.pools.playerShots[allocPlayerShot(world)]!;
    s.pilot = 0;
    s.weaponId = 'wpn_seeker';
    s.shotBehavior = SHOT_BEHAVIOR.STANDARD;
    s.tendrilIdx = WASP_ROLE.PICKET;
    s.x = world.players[0].x;
    s.y = world.players[0].y - 10_240;
    s.vx = 0;
    s.vy = 0;
    const rec = draw(world);
    expect(rec.strokes).toBe(2);
    expect(rec.colors).toContain(RUNTIME_COLORS.slowedBulletUnderlay.color);
    expectWaspStyle(rec);
    // Still flying to its slot: bracket only, no screen yet.
    s.vy = -1_920;
    expect(draw(world).strokes).toBe(1);
  });
});
