// @vitest-environment jsdom
/**
 * Fire Sharker — live Flight Deck pattern previews, StatBar craftsmanship & render polish.
 *
 *  1. `patternModel` bare-tier simulation: target hits, Volt Wing-Pods, Kinetic Chakram speeds and Tempo.
 *  2. `ShotPatternPreview`: DOM contract and fillRect-only drawing, live and static.
 *  3. `StatBar` clamped deltas.
 *  4. Render L7 / L5 polish: shield charge pips, graze under-track, calibration ticks, N1 fuse diamonds,
 *     N3 orbit ring tracks, nozzle-anchored afterburner dash trail.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Graphics } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLANE_HULLS } from '@content/planeHulls';
import type { WeaponId } from '@content/types';
import { ANCHOR_STATE, FUSE_MODE, SHOT_BEHAVIOR } from '@content/v07SimTypes';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { WEAPONS as WEAPONS_TABLE } from '@content/weapons';
import { FX_SCALE } from '@sim/constants';
import { allocPlayerShot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { effectiveGrazeRadiusFx } from '@sim/state/pilotStats';
import { PixiRenderer } from '@render/renderer';
import { V7_JET_EXHAUST } from '@render/sprites/v7PlanesJets';
import { dashTrailNozzles } from '@render/vfx';
import { PREVIEW_DIV, PREVIEW_LEVELS, PatternSim, beamCoreHalfWidth, type PreviewShot } from '@ui/viz/patternModel';
import { ShotPatternPreview } from '@ui/viz/ShotPatternPreview';
import { StatBar, statDelta, statSegments } from '@ui/viz/StatBar';
import { createV07WorldInit } from '../sim/bots/campaignBots';

const WEAPONS: readonly WeaponId[] = WEAPON_PLANE_ORDER;
// ─────────────────────────────────────────────────────────────────────────────
// 1. patternModel bare-tier simulation
// ─────────────────────────────────────────────────────────────────────────────

describe('patternModel live Flight Deck patterns', () => {
  it('every weapon hits its target row at Lv 1–6 (the Iron Bastion row sits inside its hard flak wall)', () => {
    for (const weaponId of WEAPONS) {
      for (const level of PREVIEW_LEVELS) {
        const sim = new PatternSim({ weaponId, level });
        let sawFlash = false;
        for (let t = 0; t < 180 && !sawFlash; t++) {
          sim.step();
          sawFlash = sim.targets.some((target) => target.flash > 0);
        }
        expect(sawFlash, `${weaponId} Lv ${level}`).toBe(true);
      }
    }
  });

  it('Kinetic Chakram throws at 11 px/t, hovers 3 ticks at the apex and returns at 8.5 px/t', () => {
    const sim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 }).advance(1);
    expect(sim.shots[0]!.speed).toBeCloseTo(11, 5);
    let hoverTicks = 0;
    let returnSpeed = 0;
    for (let t = 0; t < 80 && returnSpeed === 0; t++) {
      sim.step();
      const hovering = sim.shots.find((shot) => shot.returnPhase === 1);
      if (hovering && hoverTicks === 0) hoverTicks = hovering.apexTicks;
      const returning = sim.shots.find((shot) => shot.returnPhase === 2);
      if (returning) returnSpeed = Math.hypot(returning.vx, returning.vy);
    }
    expect(hoverTicks).toBe(3);
    expect(returnSpeed).toBeCloseTo(8.5, 2);
  });

  it('Kinetic Chakram PatternSim parity: fractional Tempo cadence at Lv 6, 10t catch cooldown, core-drop -1 penalty, and 24t stepped decay', () => {
    // 0. Natural preview weave catches returning core discs at Lv 1..6.
    for (const lv of PREVIEW_LEVELS) {
      const sim = new PatternSim({ weaponId: 'wpn_chakram', level: lv });
      let sawCatch = false;
      for (let t = 0; t < 120; t++) {
        sim.step();
        if (sim.sparks.some((sp) => sp.kind === 'catch_glint')) sawCatch = true;
      }
      expect(sawCatch, `wpn_chakram Lv ${lv} catch_glint`).toBe(true);
    }

    // 1. Fractional base Tempo cadence (+2% per stack): at Lv 6 (base cd 8), 1 stack must shorten some volleys (never truncate to 0).
    const baseCdSim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    const tempoCdSim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    let baseVolleys = 0;
    let tempoVolleys = 0;
    for (let t = 0; t < 80; t++) {
      // Keep tempoCdSim at 1 stack without letting discs interfere with the cadence check.
      tempoCdSim.shots.length = 0;
      baseCdSim.shots.length = 0;
      tempoCdSim.tempoStacks = 1;
      (tempoCdSim as unknown as { tempoHoldTicks: number }).tempoHoldTicks = 75;
      baseCdSim.step();
      tempoCdSim.step();
      if (baseCdSim.shots.length > 0) baseVolleys++;
      if (tempoCdSim.shots.length > 0) tempoVolleys++;
    }
    expect(tempoVolleys).toBeGreaterThan(baseVolleys);

    // 2. Twin returning core discs caught on the same tick respect the 10t gain cooldown (+1 stack, not +2).
    const twinSim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    twinSim.shots.length = 0;
    const makeReturningCore = (x: number, y: number, vx: number, vy: number): PreviewShot => ({
      x,
      y,
      vx,
      vy,
      speed: 8.5,
      age: 30,
      maxAge: 200,
      radius: 5,
      kind: 'chakram_disc',
      lane: 0,
      shotClass: 1,
      tendrilIdx: -1,
      sweepSide: 0,
      pierce: 99,
      trail: [],
      hit: new Set<number>(),
      returnPhase: 2,
      apexTicks: 10,
      outboundRemPx: 0,
    });
    twinSim.shots.push(
      makeReturningCore(twinSim.playerX, twinSim.playerY - 4, 0, 4),
      makeReturningCore(twinSim.playerX, twinSim.playerY - 4, 0, 4),
    );
    twinSim.step();
    expect(twinSim.tempoStacks).toBe(1);

    // 3. Dropped core disc sailing past the bottom border deducts -1 Tempo stack (with 10t miss rate limit).
    const dropSim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    dropSim.shots.length = 0;
    dropSim.tempoStacks = 3;
    (dropSim as unknown as { tempoHoldTicks: number }).tempoHoldTicks = 75;
    dropSim.shots.push(
      makeReturningCore(10, 366, 0, 8),
      makeReturningCore(20, 366, 0, 8),
    );
    dropSim.step();
    // Rate-limited to -1 per 10t (so twin dropped cores deduct 1, not 2).
    expect(dropSim.tempoStacks).toBe(2);

    // 4. Stepped decay: after hold expires (75t base), stacks step down -1 every 24t instead of clearing all at once.
    const decaySim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    decaySim.tempoStacks = 3;
    (decaySim as unknown as { tempoHoldTicks: number }).tempoHoldTicks = 75;
    for (let t = 0; t < 74; t++) {
      decaySim.shots.length = 0;
      decaySim.step();
    }
    expect(decaySim.tempoStacks).toBe(3);
    decaySim.shots.length = 0;
    decaySim.step(); // tick 75: 3 -> 2, decay timer resets to 24t
    expect(decaySim.tempoStacks).toBe(2);
    for (let t = 0; t < 23; t++) {
      decaySim.shots.length = 0;
      decaySim.step();
    }
    expect(decaySim.tempoStacks).toBe(2);
    decaySim.shots.length = 0;
    decaySim.step(); // +24t: 2 -> 1
    expect(decaySim.tempoStacks).toBe(1);
    for (let t = 0; t < 24; t++) {
      decaySim.shots.length = 0;
      decaySim.step();
    }
    expect(decaySim.tempoStacks).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. ShotPatternPreview
// ─────────────────────────────────────────────────────────────────────────────

describe('ShotPatternPreview', () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    root = null;
    host = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows the level badge and reach, names the pattern for assistive tech and has no Overhaul or level-pill chrome', () => {
    for (const [level, badge] of [[3, 'LV 3'], [6, 'LV 6 MAX']] as const) {
      const html = renderToStaticMarkup(createElement(ShotPatternPreview, { weaponId: 'wpn_flame', level, testId: 'x' }));
      const reach = level === 6 ? 50 : 45;
      expect(html).toContain('data-testid="x"');
      expect(html).toContain(`data-level="${level}"`);
      expect(html).toContain(`>${badge}</span>`);
      expect(html).toContain(`data-reach="${reach}"`);
      expect(html).toContain(`aria-label="${WEAPON_PLANES.wpn_flame.displayName} level ${level} firing pattern, reach ${reach}% of the screen"`);
      expect(html).not.toMatch(/data-overhaul|data-pinned|fs-spp-ovh|<button/);
    }
  });

  it('draws every weapon and level with fillRect only (live + static) on a minimal Canvas2D stub', () => {
    const fillRect = vi.fn();
    const fakeCtx = { setTransform: vi.fn(), fillRect, imageSmoothingEnabled: false, fillStyle: '', globalAlpha: 1 } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx as never);
    const raf = vi.fn(() => 1);
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const origUa = navigator.userAgent;
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Chromium' });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    try {
      for (const w of WEAPONS) {
        for (const level of [1, 6] as const) {
          for (const reducedFlash of [false, true]) {
            fillRect.mockClear();
            act(() => root!.render(createElement(ShotPatternPreview, { weaponId: w, level, reducedFlash })));
            expect(fillRect, `${w} Lv ${level} rf=${reducedFlash}`).toHaveBeenCalled();
          }
        }
      }
    } finally {
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: origUa });
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. StatBar craftsmanship
// ─────────────────────────────────────────────────────────────────────────────

describe('StatBar clamped deltas', () => {
  it('StatBar deltas are computed on clamped segments (a preview past the cap never reads as a gain)', () => {
    expect(statDelta(1, 2, 2)).toEqual({ value: 1, preview: 2, delta: 1, clamped: false });
    expect(statDelta(2, 3, 2)).toEqual({ value: 2, preview: 2, delta: 0, clamped: true });
    expect(statDelta(1, -4, 5)).toEqual({ value: 1, preview: 0, delta: -1, clamped: true });
    expect(statDelta(3, null, 5)).toEqual({ value: 3, preview: 3, delta: 0, clamped: false });
    expect(statDelta(Number.NaN, 2, 5).value).toBe(0);
    expect(statSegments(2, 3, 2)).toEqual(['on', 'on']);

    const capped = renderToStaticMarkup(createElement(StatBar, { label: 'SHIELD', value: 2, preview: 3, segments: 2 }));
    expect(capped).toContain('is-clamped');
    expect(capped).not.toContain('has-gain');
    expect(capped).not.toContain('data-delta');
    expect(capped).toContain('data-value="2"');
    expect(capped).toContain('data-preview="3"');

    const gain = renderToStaticMarkup(createElement(StatBar, { label: 'SHIELD', value: 1, preview: 2, segments: 2, valueText: '+1' }));
    expect(gain).toContain('has-gain');
    expect(gain).toContain('data-delta="+1"');
    expect(gain).toContain('aria-valuetext="1 → 2"');
    const loss = renderToStaticMarkup(createElement(StatBar, { label: 'CAP RATE', value: 3, preview: 2 }));
    expect(loss).toContain('has-loss');
    expect(loss).toContain('data-delta="-1"');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Render L7 / L5 polish
// ─────────────────────────────────────────────────────────────────────────────

describe('Render polish: L7 shield pips / graze under-track / calibration ticks, L5 N1 diamonds & N3 orbit tracks', () => {
  const RS = 2;
  const makeWorld = (p1: WeaponId, p2: WeaponId | null): WorldState => {
    const world = createWorldState({
      ...createV07WorldInit({
        contentHash: 1,
        seed: 0x5a5a,
        mode: p2 ? 'coop' : 'solo',
        sectorId: 'sec_1_emerald_foothills',
        weapons: [p1, p2],
        startWeaponLevel: 1,
        initialAutofire: [true, true],
      }),
      sectorIndex: 0,
    });
    world.timeline.takeoffTicksRemaining = 0;
    world.players.forEach((p, i) => {
      if (!p.active) return;
      p.status = 'Alive';
      p.x = p.prevX = (90 + i * 90) * FX_SCALE;
      p.y = p.prevY = 300 * FX_SCALE;
      p.prevInputMask = 0;
      p.iFrames = 0;
    });
    return world;
  };

  interface Priv {
    hitboxGraphics: Graphics;
    fxGraphics: Graphics;
    drawHitboxes(world: Readonly<WorldState>, alpha: number): void;
    drawOverhaulPrimitives(world: Readonly<WorldState>, alpha: number): void;
  }

  const spyAll = (g: Graphics) => {
    const names = ['circle', 'arc', 'rect', 'poly', 'fill', 'stroke', 'moveTo', 'lineTo', 'closePath'] as const;
    type Spy = { mock: { calls: unknown[][] }; mockRestore(): void };
    const host = g as unknown as Record<string, (...args: unknown[]) => unknown>;
    const spies = new Map<string, Spy>(names.map((n) => [n, vi.spyOn(host, n) as unknown as Spy]));
    return {
      calls: (n: (typeof names)[number]) => spies.get(n)!.mock.calls,
      restore: () => spies.forEach((s) => s.mockRestore()),
    };
  };

  it('1 vs 2 shield charges read at a glance: one crisp charge pip per held charge on the ring apex', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeWorld('wpn_flame', 'wpn_seeker');
      world.players[0]!.shieldCharges = 2;
      world.players[1]!.shieldCharges = 1;
      const priv = renderer as unknown as Priv;
      const s = spyAll(priv.hitboxGraphics);
      priv.drawHitboxes(world, 1);
      const rects = s.calls('rect');
      s.restore();
      expect(rects).toHaveLength(3);
      for (const [, , w, h] of rects) expect([w, h]).toEqual([2 * RS, 2 * RS]);
      const ring = (wid: WeaponId) => Math.max(13, PLANE_HULLS[wid].halfSpanPx + 3);
      // Bulwark pips sit above ring 2, the Wasp pip above ring 1 — always on the 12 o'clock apex.
      expect(rects[0]![1]).toBe(300 * RS - (ring('wpn_flame') + 2) * RS - RS);
      expect(rects[2]![1]).toBe(300 * RS - ring('wpn_seeker') * RS - RS);
    } finally {
      renderer.dispose();
    }
  });

  it('FOCUS graze ring gets a dark under-track circle beneath its 16 dashes; the calibration pulse adds 4 converging ticks', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeWorld('wpn_beam', null);
      const p = world.players[0]!;
      p.shieldCharges = 0;
      p.prevInputMask = INPUT_BIT.FOCUS;
      const priv = renderer as unknown as Priv;
      let s = spyAll(priv.hitboxGraphics);
      priv.drawHitboxes(world, 1);
      const grazeR = (effectiveGrazeRadiusFx(p) / FX_SCALE) * RS;
      expect(s.calls('circle').some(([, , r]) => r === grazeR)).toBe(true);
      expect(s.calls('arc')).toHaveLength(16);
      s.restore();

      p.prevInputMask = 0;
      renderer.vfx.triggerHitboxCalibration(0);
      s = spyAll(priv.hitboxGraphics);
      priv.drawHitboxes(world, 1);
      // 4 calibration ticks (+ 0 focus bracket strokes while unfocused).
      expect(s.calls('moveTo')).toHaveLength(4);
      expect(s.calls('lineTo')).toHaveLength(4);
      s.restore();
    } finally {
      renderer.dispose();
    }
  });

  it('draws one Fire-Ring guide at rest and tightens it behind the eased velocity', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeWorld('wpn_flamer', null);
      const pilot = world.players[0];
      for (const offset of [-64, 32]) {
        Object.assign(world.pools.playerShots[allocPlayerShot(world)]!, {
          weaponId: 'wpn_flamer', pilot: 0, shotBehavior: SHOT_BEHAVIOR.ORBIT,
          x: pilot.x + offset * FX_SCALE, y: pilot.y, orbitRadiusFx: 48 * FX_SCALE,
        });
      }
      const priv = renderer as unknown as Priv;
      const speed = WEAPON_PLANES.wpn_flamer.moveSpeedFx;
      for (const [vx, center, radius] of [[0, 90, 48], [speed * 0.9, 61, 37.2], [speed, 58, 36]] as const) {
        pilot.overhaulRegs[2] = vx === 0 ? 0 : vx + 4_096 + 4_096 * 8_192;
        const spy = spyAll(priv.fxGraphics);
        priv.drawOverhaulPrimitives(world, 1);
        const arcs = spy.calls('arc');
        spy.restore();
        expect(arcs).toHaveLength(12);
        for (const [x, y, r] of arcs) {
          expect([x, y]).toEqual([center * RS, 300 * RS]);
          expect((r as number) / RS).toBeCloseTo(radius, 2);
        }
      }
    } finally {
      renderer.dispose();
    }
  });

  it('N1 fuse primaries draw a diamond + fuse spark; N3 orbiters draw a dashed ring track at their orbit radius', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeWorld('wpn_spread', null);
      const pilot = world.players[0]!;
      const fuseIdx = allocPlayerShot(world);
      const fuse = world.pools.playerShots[fuseIdx]!;
      Object.assign(fuse, {
        weaponId: 'wpn_spread',
        pilot: 0,
        x: 120 * FX_SCALE,
        y: 150 * FX_SCALE,
        vx: 0,
        vy: -2_048,
        shotBehavior: SHOT_BEHAVIOR.FUSE,
        genDepth: 0,
        fuseMode: FUSE_MODE.TIMER,
      });
      const orbIdx = allocPlayerShot(world);
      const orb = world.pools.playerShots[orbIdx]!;
      // Shrike draws its own dedicated live blade track in overhauls/spread.ts; use wpn_flame for the generic N3 ring.
      Object.assign(orb, {
        weaponId: 'wpn_flame',
        pilot: 0,
        x: pilot.x + 5_632,
        y: pilot.y,
        prevX: pilot.x + 5_632,
        prevY: pilot.y,
        shotBehavior: SHOT_BEHAVIOR.ORBIT,
        anchorState: ANCHOR_STATE.FLYING,
        orbitRadiusFx: 5_632,
      });
      const priv = renderer as unknown as Priv;
      const s = spyAll(priv.fxGraphics);
      priv.drawOverhaulPrimitives(world, 1);
      const lineTos = s.calls('lineTo');
      const closePaths = s.calls('closePath');
      const arcs = s.calls('arc');
      s.restore();
      expect(closePaths).toHaveLength(1);
      expect(lineTos.length).toBeGreaterThanOrEqual(3); // 4-vertex closed diamond (+ optional fuse tail)
      expect(arcs).toHaveLength(12);
      for (const [x, y, r] of arcs) expect([x, y, r]).toEqual([90 * RS, 300 * RS, (5_632 / FX_SCALE) * RS]);
      // Shrike orbiters skip the generic dashed track (dedicated track lives in overhauls/spread.ts).
      orb.weaponId = 'wpn_spread';
      const sSpread = spyAll(priv.fxGraphics);
      priv.drawOverhaulPrimitives(world, 1);
      expect(sSpread.calls('arc')).toHaveLength(0);
      sSpread.restore();
      // The per-frame orbit accumulator resets: no orbiters → no track next frame.
      orb.weaponId = 'wpn_flame';
      orb.active = false;
      const s2 = spyAll(priv.fxGraphics);
      priv.drawOverhaulPrimitives(world, 1);
      expect(s2.calls('arc')).toHaveLength(0);
      s2.restore();
    } finally {
      renderer.dispose();
    }
  });

  it('tracks the real exhaust in every bank and splits single-nozzle trails symmetrically', () => {
    for (const w of WEAPONS) {
      for (const bank of [-2, -1, 0, 1, 2] as const) {
        const [a, b] = dashTrailNozzles(w, bank);
        const nozzles = V7_JET_EXHAUST[w]?.nozzles[bank];
        if (nozzles?.length === 2) {
          expect([a, b]).toEqual(nozzles);
        } else {
          expect((a[0] + b[0]) / 2).toBe(nozzles?.[0]?.[0] ?? 0);
          expect(b[0] - a[0]).toBe(3);
          expect(a[1]).toBe(nozzles?.[0]?.[1] ?? (PLANE_HULLS[w].size2x[1] >> 2) - 1);
        }
        expect(a[1]).toBe(b[1]);
        expect(a[1]).toBeGreaterThan(0);
      }
    }
  });
});

describe('BUG-72: preview geometry matches the weapon tables', () => {
  it('Chakram discs reach their exact table range at every level', () => {
    for (const { level, emitters } of WEAPONS_TABLE.wpn_chakram.tiers) {
      const core = emitters.find((e) => (e.shotClass ?? 1) <= 1)!;
      const sim = new PatternSim({ weaponId: 'wpn_chakram', level });
      while (sim.shots.length === 0) sim.advance(1);
      const disc = sim.shots.find((s) => s.shotClass <= 1)!;
      let travelled = disc.age * disc.speed;
      let { x, y } = disc;
      for (let t = 0; t < 200 && disc.returnPhase === 0; t++) {
        sim.advance(1);
        travelled += Math.hypot(disc.x - x, disc.y - y);
        ({ x, y } = disc);
      }
      expect(disc.returnPhase, `Lv ${level}`).toBe(1);
      expect(y, `Lv ${level}`).toBeGreaterThan(12);
      // The preview converts fixed-point angles once, so allow sub-pixel rounding only.
      expect(Math.abs(travelled - core.rangeFx / FX_SCALE), `Lv ${level}`).toBeLessThan(0.25);
    }
  });

  it('turns a disc around at the same 12 px ceiling as the sim', () => {
    const sim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    while (sim.shots.length === 0) sim.advance(1);
    const disc = sim.shots[0]!;
    const place = (y: number) => {
      Object.assign(disc, { y: y + 1, vx: 0, vy: -1, age: 0, apexTicks: 100, returnPhase: 0, outboundRemPx: 0 });
      sim.advance(1);
      return disc.returnPhase;
    };
    expect(place(13)).toBe(0);
    expect(place(12)).toBe(1);
  });

  it('beam cores are as wide as the beam that hits', () => {
    for (const { level, emitters } of WEAPONS_TABLE.wpn_beam.tiers) {
      const radiusPx = emitters.find((e) => e.shotClass === 1)!.hitboxRadiusFx / FX_SCALE;
      const drawnPx = beamCoreHalfWidth(radiusPx) * PREVIEW_DIV;
      expect(Math.abs(drawnPx - radiusPx), `Lv ${level}`).toBeLessThanOrEqual(PREVIEW_DIV / 2);
    }
  });
});
