/**
 * Refit v2 Wave 2 — `wpn_flame` Overhaul render hook (`drawFlameOverhauls`): draws Scorched Earth patches, Firewall
 * links, the Aegis partner ring and local-only Focus / stillness cues, nothing for a bare Torch, and only from
 * `RUNTIME_COLORS` flame entries.
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { FX_SCALE } from '@sim/constants';
import { allocHazard, allocPlayerShot } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import { ANCHOR_STATE, SHOT_BEHAVIOR } from '@sim/systems/weapons/index';
import { drawFlameOverhauls } from '@render/overhauls/flame';
import type { OverhaulRenderFrame } from '@render/overhauls/types';
import { RUNTIME_COLORS } from '@render/vfx';

const bit = (id: keyof typeof WEAPON_UPGRADES): number => 1 << WEAPON_UPGRADES[id].bit;

interface Recorder {
  readonly g: Graphics;
  readonly colors: number[];
  strokes: number;
  fills: number;
}

function recorder(): Recorder {
  const rec = { colors: [] as number[], strokes: 0, fills: 0 } as Recorder & { g: unknown };
  const g: Record<string, unknown> = {};
  for (const m of ['circle', 'moveTo', 'lineTo', 'arc', 'rect']) g[m] = () => g;
  g.stroke = (s: { color: number }) => {
    rec.strokes += 1;
    rec.colors.push(s.color);
    return g;
  };
  g.fill = (s: { color: number }) => {
    rec.fills += 1;
    rec.colors.push(s.color);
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
  s.anchorRadiusFx = 5_120;
  s.spawnedTick = tick;
}

const FLAME_COLORS: ReadonlySet<number> = new Set<number>(
  (['torchEmber', 'torchEmberHot', 'torchRing', 'sparkTorch', 'sparkTorchCrest', 'slagMid'] as const).map((k) => RUNTIME_COLORS[k].color),
);

describe('drawFlameOverhauls', () => {
  it('draws nothing for a bare Torch, or a card set with nothing live on the field', () => {
    for (const mask of [0, bit('wu_flame_backdraft_1'), bit('wu_flame_lance_1')]) {
      const rec = recorder();
      drawFlameOverhauls(frame(makeWorld(mask), rec));
      expect(rec.strokes + rec.fills, `${mask}`).toBe(0);
    }
  });

  it('draws Scorched Earth patches, Firewall links and local cues in flame colours only', () => {
    const world = makeWorld(bit('wu_flame_napalm_1') | bit('wu_flame_napalm_2') | bit('wu_flame_napalm_3'));
    const h = world.pools.hazards[allocHazard(world)]!;
    h.kind = 'napalm';
    h.pilot = 0;
    h.x = 135 * FX_SCALE;
    h.y = 60 * FX_SCALE;
    h.radiusFx = 5_120;
    h.remainingTicks = h.maxTicks = 180;
    const patchOnly = recorder();
    drawFlameOverhauls(frame(world, patchOnly));
    expect(patchOnly.strokes).toBe(1);
    expect(patchOnly.fills).toBe(3);

    plantAnchor(world, 100, 60, 10);
    plantAnchor(world, 170, 60, 50);
    world.players[0].stillTicks = 12;
    const all = recorder();
    drawFlameOverhauls(frame(world, all));
    expect(all.strokes).toBeGreaterThan(patchOnly.strokes + 2);
    for (const c of all.colors) expect(FLAME_COLORS.has(c), c.toString(16)).toBe(true);

    // The stillness charge arc is local-only.
    const remote = recorder();
    drawFlameOverhauls(frame(world, remote, 0b10));
    expect(remote.strokes).toBe(all.strokes - 1);
  });

  it('draws the Aegis partner ring only while the partner is within 96 px', () => {
    const world = makeWorld(bit('wu_flame_backdraft_1') | bit('wu_flame_backdraft_2') | bit('wu_flame_backdraft_3'), true);
    const near = recorder();
    drawFlameOverhauls(frame(world, near));
    expect(near.strokes).toBe(1);
    world.players[1].x = world.players[1].prevX = 260 * FX_SCALE;
    const far = recorder();
    drawFlameOverhauls(frame(world, far));
    expect(far.strokes).toBe(0);
  });
});
