// @vitest-environment jsdom
import type { Sprite } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { RENDER_SCALE as S } from '@content/display';
import { SHOT_BEHAVIOR } from '@content/v07SimTypes';
import { BOSS_S6_VISUAL_SPEC, registerBossVisualSpec, unregisterBossVisualSpec } from '@render/bossVisuals';
import { DEFAULT_RENDER_ACCESSIBILITY } from '@render/filters';
import { drawRegionalAir } from '@render/regionalAir';
import { enemyStateSprite, PixiRenderer, resolveWindCue } from '@render/renderer';
import type { RawBakedSprite, SpriteId } from '@render/sprites/proceduralBakery';
import { FX_SCALE as F } from '@sim/constants';
import { VfxSystem } from '@render/vfx';
import { createWorldState } from '@sim/state/world';
import { createV07WorldInit } from '../sim/bots/campaignBots';

const worldForTest = () => createWorldState(createV07WorldInit({
  seed: 17, sectorId: 'sec_8_tempest_trench', weapons: ['wpn_seeker', 'wpn_spread'],
}));

describe('live stage and weapon cues', () => {
  it('previews stage gusts without a boss, keeps the final active tick and clears stale pending wind', () => {
    const world = worldForTest();
    const renderer = new PixiRenderer({ latencyMarker: false });
    renderer.setTerrainHook({ update() {} });
    renderer.mountRuntimeResources();
    try {
      const g = renderer['windGraphics'];
      const stroke = vi.spyOn(g, 'stroke');
      const lineTo = vi.spyOn(g, 'lineTo');
      const paint = () => {
        stroke.mockClear();
        lineTo.mockClear();
        renderer['drawTerrain'](world, 1, renderer.getHybridAtlas()!);
      };
      Object.assign(world.stageMech, { windPendingFx: -64, windTelegraphTicks: 2, windActiveTicks: 90 });
      expect(resolveWindCue(world, 0)).toEqual({ forceFx: -64, active: false });
      paint();
      expect(lineTo).toHaveBeenCalledTimes(5);
      expect(stroke).toHaveBeenCalledTimes(1);
      expect(stroke).toHaveBeenCalledWith(expect.objectContaining({ alpha: 0.22 }));
      world.stageMech.windTelegraphTicks = 0;
      expect(resolveWindCue(world, 0)?.active).toBe(false);
      world.timeline.sectorId = 'sec_10_apex_overlord';
      world.stageMech.windActiveTicks = 0;
      world.stageWindForceFx = 72;
      expect(resolveWindCue(world, 0)).toEqual({ forceFx: 72, active: true });
      paint();
      expect(lineTo).toHaveBeenCalledTimes(10);
      expect(stroke).toHaveBeenCalledTimes(1);
      expect(stroke).toHaveBeenCalledWith(expect.objectContaining({ alpha: 0.36 }));
      world.stageWindForceFx = 0;
      paint();
      expect(lineTo).not.toHaveBeenCalled();
      expect(stroke).not.toHaveBeenCalled();
      Object.assign(world.boss, { active: true, windForceFx: -80, windTelegraphTicks: 40 });
      expect(resolveWindCue(world, 0)).toEqual({ forceFx: -80, active: false });
    } finally {
      renderer.dispose();
    }
  });

  it('drifts S8 rain with signed wind and retains calm left drift', () => {
    function rainX(tick: number, force: number) {
      const xs: number[] = [];
      drawRegionalAir((id, x) => {
        if (id === 'fx_l2c_mach_cirrus') xs.push(x);
      }, 'tempest_trench', tick, 0, DEFAULT_RENDER_ACCESSIBILITY, false, false, force);
      return xs[0]!;
    }
    const drift = (force: number) => rainX(11, force) - rainX(10, force);
    expect(drift(0)).toBeLessThan(0);
    expect(drift(-64)).toBeLessThan(0);
    expect(drift(64)).toBeGreaterThan(0);
    expect(drift(80)).toBeGreaterThan(drift(56));
  });

  it('selects the open, reflector and vent plates only while available', () => {
    const en = worldForTest().pools.enemies[0]!;
    const pose = (available = true) => enemyStateSprite({ has: (_id: string): _id is SpriteId => available }, en, 100);
    for (const [enemyId, base] of [
      ['enemy_sovereign_catapult_silo', 'v8u_s10_catapult_silo'],
      ['enemy_deck_supercannon', 'v8u_s10_deck_supercannon'],
    ] as const) {
      en.enemyId = enemyId;
      en.shutterOpen = false;
      expect(pose()).toBe(`${base}_closed`);
      en.shutterOpen = true;
      expect(pose()).toBe(`${base}_open`);
      expect(pose(false)).toBe(`${base}_closed`);
    }
    en.enemyId = 'enemy_caldera_phalanx';
    en.stanceTicks = 10;
    expect(pose()).toBe('v8u_s7_caldera_phalanx_open');
    expect(pose(false)).toBe('enemy_caldera_phalanx');
    en.enemyId = 'enemy_mirror_escort';
    expect(pose()).toBe('v8u_s9_mirror_escort_reflect');
    en.lastReflectTick = 98;
    expect(pose()).toBe('v8u_s9_mirror_escort_vent');
    en.stanceTicks = 0;
    en.lastReflectTick = 10;
    en.attackTimers[0] = 175;
    expect(pose()).toBe('v8u_s9_mirror_escort_vent');
    expect(pose(false)).toBe('v8u_s9_mirror_escort');
    en.attackTimers[0] = 60;
    expect(pose()).toBe('v8u_s9_mirror_escort');
  });

  it('tracks interpolated shots around both pilots and their midpoint without duplicating Shrike', () => {
    const world = worldForTest();
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      for (const p of world.players) {
        const x = (50 + 100 * p.pilot) * F;
        Object.assign(p, { active: true, status: 'Alive', prevX: x, x: x + 4 * F, prevY: 90 * F, y: 90 * F });
      }
      for (const [i, center, x] of [[0, -1, 70], [1, 1, 170], [2, 2, 120], [3, -1, 114]] as const) {
        Object.assign(world.pools.playerShots[i]!, {
          active: true, pilot: 0, weaponId: i === 3 ? 'wpn_spread' : 'wpn_seeker',
          shotBehavior: SHOT_BEHAVIOR.ORBIT, orbitCenterPilot: center, orbitRadiusFx: 9 * F,
          prevX: x * F, x: (x + 8) * F, prevY: 90 * F, y: 90 * F,
        });
      }
      const arc = vi.spyOn(renderer['fxGraphics'], 'arc');
      renderer['drawOverhaulPrimitives'](world, 0.5);
      expect(arc).toHaveBeenCalledTimes(36);
      for (const cx of [52, 152, 102]) {
        expect(arc.mock.calls.some(([x, y, r]) => x === cx * S && y === 90 * S && r === 22 * S)).toBe(true);
      }
    } finally {
      renderer.dispose();
    }
  });

  it('stops emitting surface-level afterburner sparks during the Otakebi underpass', () => {
    const world = worldForTest();
    Object.assign(world.boss, { active: true, bossId: 'boss_s6_otakebi', phaseIndex: 2 });
    const core = world.pools.enemies[0]!;
    Object.assign(core, { active: true, hpSub: 1000, bossPartId: 'boss_s6_otakebi_core', bossPresence: 3 });
    const vfx = new VfxSystem(world.runSeed);
    world.tick = 6;
    vfx.observeWorld(world);
    expect(vfx.sparks.some((s) => s.active)).toBe(false);
    core.bossPresence = 0;
    world.tick = 9;
    vfx.observeWorld(world);
    expect(vfx.sparks.some((s) => s.active)).toBe(true);
  });

  it('dims attached plates and the core during an airborne dive without drawing water ripples', () => {
    const world = worldForTest();
    const renderer = new PixiRenderer({ latencyMarker: false });
    const bossId = 'boss_test_underpass';
    const presence: (number | undefined)[] = [];
    const core = BOSS_S6_VISUAL_SPEC.cores[0]!;
    registerBossVisualSpec({
      ...BOSS_S6_VISUAL_SPEC, bossId, hullSpriteId: 'hull', shadowParts: [], parts: [],
      animatedLayers: [{ frames: ['jet'], offsetX: 20, offsetY: 0 }],
      scarLayers: [{ tierSprites: ['scar', 'scar', 'scar'], offsetX: 0, offsetY: 0 }],
      subsurfaceCue: false, submergedHullAlpha: 0.4, submergedHullScale: 0.8, submergedHullTint: 0x8ea8c8,
      overlay: (state) => { presence.push(state.hullPresence); },
    });
    try {
      const pack = new Map<string, RawBakedSprite>();
      for (const id of ['hull', 'jet', 'scar', core.lockedSpriteId, core.exposedSpriteId]) {
        pack.set(id, { id, width: 4, height: 4, anchorX: 0.5, anchorY: 0.5, pixelScale: 1,
          layer: 'L3_AirUnits', rgba: new Uint8ClampedArray(64).fill(255) });
      }
      renderer.mountRuntimeResources();
      const atlas = renderer.getHybridAtlas()!;
      atlas.mountSectorPack(world.timeline.sectorId, pack);
      Object.assign(world.boss, { active: true, bossId, x: 100 * F, y: 90 * F });
      renderer.vfx.living.boss.scarTier = 1;
      const slot = world.pools.enemies[0]!;
      Object.assign(slot, { active: true, bossPartId: core.corePartId, x: 100 * F, y: 90 * F });
      const paint = (bossPresence: number) => {
        Object.assign(slot, { bossPresence });
        renderer['drawBoss'](world, 1, atlas);
        return renderer['airBossPool'].parent.children.filter((s) => s.visible) as Sprite[];
      };
      const dim = paint(3);
      expect(dim).toHaveLength(5); // jet, hull, scar, exposed core and additive glow
      for (const s of dim) {
        if (s.blendMode === 'add') expect(s.alpha).toBeLessThan(0.4);
        else expect(s.alpha).toBeCloseTo(0.4);
        expect(s.tint).toBe(0x8ea8c8);
        expect(s.scale.x).toBeCloseTo(0.8 * S);
      }
      expect(dim[0]!.x).toBe(116 * S);
      expect(paint(1)).toHaveLength(0);
      expect(paint(2)).toHaveLength(5);
      expect(paint(0)[0]!.alpha).toBe(1);
      expect(presence).toEqual([3, 1, 2, 0]);
      expect(renderer['subsurfaceGraphics'].context.instructions).toHaveLength(0);
    } finally {
      unregisterBossVisualSpec(bossId);
      renderer.dispose();
    }
  });
});
