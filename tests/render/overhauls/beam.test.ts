/**
 * Refit v2 W2 — PL-7 Prism Lancer Overhaul visuals (`src/render/overhauls/beam.ts`): which cards draw what, the
 * reduced-flash rule and the palette source (`RUNTIME_COLORS` only).
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { WEAPON_UPGRADES, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { fxFromInt } from '@sim/math/fixed';
import { createWorldState, type WorldState } from '@sim/state/world';
import { drawBeamOverhauls } from '@render/overhauls/beam';
import type { OverhaulRenderFrame } from '@render/overhauls/types';
import { RUNTIME_COLORS } from '@render/vfx';

const bit = (id: WeaponUpgradeId): number => 1 << WEAPON_UPGRADES[id].bit;

/** Chainable recorder standing in for a Pixi `Graphics` (counts calls, keeps stroke / fill colours). */
function recorder() {
  const calls: Record<string, number> = {};
  const colors = new Set<number>();
  const alphas: number[] = [];
  const g = new Proxy(
    {},
    {
      get(_t, key: string) {
        return (...args: unknown[]) => {
          calls[key] = (calls[key] ?? 0) + 1;
          const style = args[0] as { color?: number; alpha?: number } | undefined;
          if ((key === 'stroke' || key === 'fill') && style !== undefined) {
            colors.add(style.color!);
            alphas.push(style.alpha ?? 1);
          }
          return g;
        };
      },
    },
  ) as unknown as Graphics;
  return { g, calls, colors, alphas };
}

function world(weapons: ['wpn_beam' | 'wpn_spread', 'wpn_beam' | 'wpn_spread' | null]): WorldState {
  const w = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 1,
    mode: weapons[1] === null ? 'solo' : 'coop',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    registry: CONTENT_REGISTRY,
    weapons,
    startWeaponLevel: 6,
    initialAutofire: [false, false],
  });
  for (const [i, x] of [[0, 135], [1, 200]] as const) {
    const p = w.players[i];
    p.x = fxFromInt(x);
    p.y = fxFromInt(300);
    p.prevX = p.x;
    p.prevY = p.y;
  }
  return w;
}

function frame(w: WorldState, g: Graphics, reducedFlash = false): OverhaulRenderFrame {
  return { world: w, alpha: 1, vfxTick: 10, g, scale: 2, colors: RUNTIME_COLORS, reducedFlash, reducedMotion: false, localPilotMask: 0b11 };
}

/** Packed Tesla node (mirrors the sim register layout: `ttl << 18 | yPx << 9 | xPx`). */
const node = (xPx: number, yPx: number, ttl: number): number => (ttl << 18) | (yPx << 9) | xPx;

describe('PL-7 Overhaul visuals', () => {
  it('draws nothing for the bare plane or for other weapons', () => {
    const r = recorder();
    const w = world(['wpn_spread', 'wpn_beam']);
    w.players[0].upgradeMask = 0x1ff;
    w.players[1].upgradeMask = 0;
    drawBeamOverhauls(frame(w, r.g));
    expect(r.calls).toEqual({});
  });

  it('Collimator sheath and Rail Cannon charge ring draw only while focused', () => {
    const w = world(['wpn_beam', null]);
    const p = w.players[0];
    p.upgradeMask = bit('wu_beam_rail_1') | bit('wu_beam_rail_2') | bit('wu_beam_rail_3');
    p.overhaulRegs[2] = 45;
    const free = recorder();
    drawBeamOverhauls(frame(w, free.g));
    expect(free.calls).toEqual({});
    p.focused = true;
    const focused = recorder();
    drawBeamOverhauls(frame(w, focused.g));
    expect(focused.calls.arc).toBe(1);
    expect(focused.calls.stroke).toBe(2);
    // The sheath stays translucent so the rail never adds an opaque core.
    expect(Math.min(...focused.alphas)).toBeLessThan(0.25);
  });

  it('Tesla arcs join the plane to a partner in range and to live nodes; Tesla Web adds node-node and partner-node arcs', () => {
    const w = world(['wpn_beam', 'wpn_spread']);
    const p = w.players[0];
    p.upgradeMask = bit('wu_beam_arc_1');
    p.overhaulRegs[4] = node(135, 200, 120);
    p.overhaulRegs[5] = node(170, 220, 120);
    const link = recorder();
    drawBeamOverhauls(frame(w, link.g));
    // Plane → partner + plane → 2 nodes = 3 arcs × 2 passes, plus 2 node pips (fill + ring).
    expect(link.calls.stroke).toBe(3 * 2 + 2);
    expect(link.calls.fill).toBe(2);
    for (const c of link.colors) expect([RUNTIME_COLORS.arcOuter.color, RUNTIME_COLORS.arcCore.color]).toContain(c);

    p.upgradeMask |= bit('wu_beam_arc_2') | bit('wu_beam_arc_3');
    const web = recorder();
    drawBeamOverhauls(frame(w, web.g));
    // + partner → 2 nodes + node ↔ node = 6 arcs.
    expect(web.calls.stroke).toBe(6 * 2 + 2);
  });

  it('reduced flash holds steady charge-ring and arc alphas across ticks', () => {
    const w = world(['wpn_beam', 'wpn_spread']);
    const p = w.players[0];
    p.upgradeMask = bit('wu_beam_rail_1') | bit('wu_beam_rail_2') | bit('wu_beam_rail_3') | bit('wu_beam_arc_1');
    p.focused = true;
    p.overhaulRegs[2] = 89;
    const alphasAt = (tick: number): number[] => {
      const r = recorder();
      drawBeamOverhauls({ ...frame(w, r.g, true), vfxTick: tick });
      return r.alphas;
    };
    expect(alphasAt(4)).toEqual(alphasAt(8));
  });
});
