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
import { describe, expect, it } from 'vitest';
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
});
