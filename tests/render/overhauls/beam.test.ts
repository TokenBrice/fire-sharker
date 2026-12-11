/**
 * Overhauls v3 — PL-7 Prism Lancer Overhaul visuals (`src/render/overhauls/beam.ts`): which cards draw what, the
 * reduced-flash rule and the palette source (`RUNTIME_COLORS` only). Register layout mirrors the sim handler:
 * 0 = Harmonic Lock `(uid + 1) × 64 + held ticks`, 1 = Rail Cannon charge ticks, 3..7 = Tesla nodes.
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { WEAPON_UPGRADES, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { fxFromInt } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocEnemy, allocPlayerShot, slowFieldScaleAt } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import { getLiveOverhaulContext } from '@sim/systems/combat';
import { clearSlowFields } from '@sim/systems/overhaulCore';
import { BEAM_BEHAVIOR } from '@sim/systems/weapons/beam';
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

/** One sim tick of pilot 0's card hook: rebuilds the slow fields its Tesla arcs and nodes really register. */
function simTesla(w: WorldState): void {
  clearSlowFields(w);
  BEAM_BEHAVIOR.stepPilot(getLiveOverhaulContext(w, CONTENT_REGISTRY), w.players[0]);
}

/** Records the slow cues drawn: halo strokes (16 px wide at scale 2 → 32) and 24 px slow rings (→ 48), in sim px. */
function slowCueRecorder(scale: number) {
  const halos: [number, number, number, number][] = [];
  const rings: [number, number][] = [];
  let path: number[][] = [];
  let circle: number[] | null = null;
  const g = new Proxy(
    {},
    {
      get(_t, key: string) {
        return (...args: unknown[]) => {
          const a = args as number[];
          if (key === 'moveTo') path = [a];
          else if (key === 'lineTo') path.push(a);
          else if (key === 'circle') circle = a;
          else if (key === 'stroke') {
            const width = (args[0] as { width?: number }).width;
            if (width === 16 * scale && path.length === 2) halos.push([path[0]![0]! / scale, path[0]![1]! / scale, path[1]![0]! / scale, path[1]![1]! / scale]);
            if (circle !== null && circle[2] === 24 * scale) rings.push([circle[0]! / scale, circle[1]! / scale]);
            circle = null;
          }
          return g;
        };
      },
    },
  ) as unknown as Graphics;
  return { g, halos, rings };
}

describe('PL-7 Overhaul visuals', () => {
  it('draws nothing for the bare plane or for other weapons', () => {
    const r = recorder();
    const w = world(['wpn_spread', 'wpn_beam']);
    w.players[0].upgradeMask = 0x1ff;
    w.players[1].upgradeMask = 0;
    drawBeamOverhauls(frame(w, r.g));
    expect(r.calls).toEqual({});
  });

  it('Collimator sheath draws only while focused; the Rail Cannon charge ring stays, dimmed, while the charge is paused', () => {
    const w = world(['wpn_beam', null]);
    const p = w.players[0];
    p.upgradeMask = bit('wu_beam_rail_1') | bit('wu_beam_rail_2') | bit('wu_beam_rail_3');
    p.overhaulRegs[1] = 45;
    // v4: releasing Focus pauses the charge, so the ring holds at 45 / 60 (no sheath, one dim arc).
    const free = recorder();
    drawBeamOverhauls(frame(w, free.g));
    expect(free.calls.arc).toBe(1);
    expect(free.calls.stroke).toBe(1);
    expect(Math.max(...free.alphas)).toBeLessThan(0.5);
    // An empty charge draws nothing unfocused.
    p.overhaulRegs[1] = 0;
    const empty = recorder();
    drawBeamOverhauls(frame(w, empty.g));
    expect(empty.calls).toEqual({});
    p.overhaulRegs[1] = 45;
    p.focused = true;
    const focused = recorder();
    drawBeamOverhauls(frame(w, focused.g));
    expect(focused.calls.arc).toBe(1);
    expect(focused.calls.stroke).toBe(2);
    // The sheath stays translucent so the rail never adds an opaque core.
    expect(Math.min(...focused.alphas)).toBeLessThan(0.25);
  });

  it('Harmonic Lock brackets close in over the hold and lock bright (2 px) once the target is jammed', () => {
    const w = world(['wpn_beam', null]);
    const p = w.players[0];
    p.upgradeMask = bit('wu_beam_rail_1') | bit('wu_beam_rail_2');
    p.focused = true;
    const e = w.pools.enemies[allocEnemy(w)]!;
    e.x = fxFromInt(135);
    e.y = fxFromInt(150);
    e.radiusFx = fxFromInt(8);
    const holding = recorder();
    p.overhaulRegs[0] = (e.uid + 1) * 64 + 20;
    drawBeamOverhauls(frame(w, holding.g));
    // Sheath + one bracket stroke.
    expect(holding.calls.stroke).toBe(2);
    expect(Math.max(...holding.alphas)).toBeLessThan(0.75);
    const locked = recorder();
    p.overhaulRegs[0] = (e.uid + 1) * 64 + 45;
    drawBeamOverhauls(frame(w, locked.g));
    expect(locked.calls.stroke).toBe(2);
    expect(Math.max(...locked.alphas)).toBeGreaterThan(0.9);
  });

  it('marks a slug crossing an armored target only with a matching hit, even after releasing Focus', () => {
    const w = world(['wpn_beam', null]);
    w.players[0].upgradeMask = bit('wu_beam_rail_3');
    const e = w.pools.enemies[allocEnemy(w)]!;
    e.coreArmoredAtTickStart = true;
    const shot = w.pools.playerShots[allocPlayerShot(w)]!;
    Object.assign(shot, { weaponId: 'wpn_beam', pilot: 0, coreArmorBypass: true, vy: -fxFromInt(28), x: e.x, y: e.y });
    const read = () => {
      const r = recorder();
      drawBeamOverhauls(frame(w, r.g, true));
      return r.calls;
    };
    expect(read()).toEqual({});
    shot.hitUids.push(e.uid);
    const hit = pushEvent(w.events, 'enemy_hit', w.tick, 0)!;
    Object.assign(hit, { weapon: 'wpn_beam', value: e.uid, xFx: shot.x, yFx: shot.y, armored: true });
    expect(read()).toEqual({});
    hit.armored = false;
    expect(read().lineTo).toBe(4);
    shot.y -= fxFromInt(100);
    expect(read()).toEqual({});
  });

  it('marks a real inward reflection at the wall without predicting a second bounce', () => {
    const w = world(['wpn_beam', null]);
    w.players[0].upgradeMask = bit('wu_beam_refr_3');
    const shot = w.pools.playerShots[allocPlayerShot(w)]!;
    Object.assign(shot, { weaponId: 'wpn_beam', pilot: 0, upgradeMask: w.players[0].upgradeMask, prevX: fxFromInt(4), vx: 256, ricochetRemaining: 1 });
    const atWall = recorder();
    drawBeamOverhauls(frame(w, atWall.g));
    expect(atWall.calls.lineTo).toBe(4);
    shot.prevX += shot.vx;
    const away = recorder();
    drawBeamOverhauls(frame(w, away.g));
    expect(away.calls.lineTo).toBe(2);
  });

  it('Mirror Walls draws one translucent mirror strip pair per frame, even with both pilots owning it', () => {
    const w = world(['wpn_beam', 'wpn_beam']);
    for (const p of w.players) p.upgradeMask = bit('wu_beam_refr_1') | bit('wu_beam_refr_2') | bit('wu_beam_refr_3');
    const r = recorder();
    drawBeamOverhauls(frame(w, r.g));
    expect(r.calls.stroke).toBe(1);
    expect(r.calls.lineTo).toBe(2);
    expect(Math.max(...r.alphas)).toBeLessThan(0.25);
    w.players[0].upgradeMask = bit('wu_beam_refr_1') | bit('wu_beam_refr_2');
    w.players[1].upgradeMask = 0;
    const none = recorder();
    drawBeamOverhauls(frame(w, none.g));
    expect(none.calls).toEqual({});
  });

  it('Tesla arcs join the plane to a partner in range and to live nodes; Live Nodes adds slow rings, Tesla Web node-node and partner-node arcs with a slow halo', () => {
    const w = world(['wpn_beam', 'wpn_spread']);
    const p = w.players[0];
    p.upgradeMask = bit('wu_beam_arc_1');
    p.overhaulRegs[3] = node(135, 200, 120);
    p.overhaulRegs[4] = node(170, 220, 120);
    const link = recorder();
    drawBeamOverhauls(frame(w, link.g));
    // Plane → partner + plane → 2 nodes = 3 arcs × 2 passes, plus 2 node pips (fill + ring).
    expect(link.calls.stroke).toBe(3 * 2 + 2);
    expect(link.calls.fill).toBe(2);
    for (const c of link.colors) expect([RUNTIME_COLORS.arcOuter.color, RUNTIME_COLORS.arcCore.color]).toContain(c);

    p.upgradeMask |= bit('wu_beam_arc_2');
    // Slow cues follow the fields the sim registered: none yet, so no slow rings.
    const unregistered = recorder();
    drawBeamOverhauls(frame(w, unregistered.g));
    expect(unregistered.calls.circle).toBe(2);
    simTesla(w);
    const nodes = recorder();
    drawBeamOverhauls(frame(w, nodes.g));
    // + one 24 px slow ring per node.
    expect(nodes.calls.stroke).toBe(3 * 2 + 2 * 2);
    expect(nodes.calls.circle).toBe(4);

    p.upgradeMask |= bit('wu_beam_arc_3');
    p.overhaulRegs[7] = node(100, 180, 300);
    simTesla(w);
    const web = recorder();
    drawBeamOverhauls(frame(w, web.g));
    // Plane → partner, plane → 3 nodes, partner → 3 nodes, 3 node ↔ node links = 10 arcs × 2 passes, plus 3 nodes ×
    // ring. The pilot's 4 slow fields go to the first 4 links, so only those 4 carry a (faint, < 0.25 alpha) halo.
    expect(w.slowFields.filter((f) => f.active && f.ownerPilot === 0).map((f) => f.kind)).toEqual([1, 1, 1, 1]);
    expect(web.calls.stroke).toBe(10 * 2 + 4 + 3);
    expect(web.alphas.filter((a) => a < 0.25).length).toBe(4);
  });

  it('every Tesla halo and slow ring drawn really slows bullets (a solo five-node web overflows the field cap)', () => {
    const w = world(['wpn_beam', null]);
    const p = w.players[0];
    p.upgradeMask = bit('wu_beam_arc_1') | bit('wu_beam_arc_2') | bit('wu_beam_arc_3');
    const spots = [[60, 200], [110, 170], [160, 200], [210, 170], [240, 230]] as const;
    spots.forEach(([x, y], i) => (p.overhaulRegs[3 + i] = node(x, y, 300)));
    const cues = (): ReturnType<typeof slowCueRecorder> => {
      simTesla(w);
      const r = slowCueRecorder(2);
      drawBeamOverhauls(frame(w, r.g));
      return r;
    };
    const slowAt = (xPx: number, yPx: number): number => slowFieldScaleAt(w.slowFields, Math.round(xPx * 256), Math.round(yPx * 256));
    const web = cues();
    // 5 plane links + 10 node links are drawn, but only the 4 the sim could register wear a halo.
    expect(web.halos).toHaveLength(4);
    expect(web.rings).toHaveLength(0);
    for (const [x0, y0, x1, y1] of web.halos) expect(slowAt((x0 + x1) / 2, (y0 + y1) / 2)).toBeLessThanOrEqual(5_000);
    // Live Nodes alone (4 nodes): every node gets its circle, and every ring drawn slows to 60% at its centre.
    p.upgradeMask = bit('wu_beam_arc_1') | bit('wu_beam_arc_2');
    p.overhaulRegs[7] = 0;
    const live = cues();
    expect(live.halos).toHaveLength(0);
    expect(live.rings).toHaveLength(4);
    for (const [x, y] of live.rings) expect(slowAt(x, y)).toBe(6_000);
  });

  it('reduced flash holds steady charge-ring and arc alphas across ticks', () => {
    const w = world(['wpn_beam', 'wpn_spread']);
    const p = w.players[0];
    p.upgradeMask = bit('wu_beam_rail_1') | bit('wu_beam_rail_2') | bit('wu_beam_rail_3') | bit('wu_beam_arc_1');
    p.focused = true;
    p.overhaulRegs[1] = 59;
    const alphasAt = (tick: number): number[] => {
      const r = recorder();
      drawBeamOverhauls({ ...frame(w, r.g, true), vfxTick: tick });
      return r.alphas;
    };
    expect(alphasAt(4)).toEqual(alphasAt(8));
  });
});
