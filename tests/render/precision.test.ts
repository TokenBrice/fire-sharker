// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { Sprite, type Graphics, type GraphicsPath } from 'pixi.js';
import { RENDER_SCALE as S } from '@content/display';
import { CONTENT_REGISTRY } from '@content/registry';
import { BOSS_S1_VISUAL_SPEC as colossus } from '@render/bossVisuals';
import { DEFAULT_RENDER_ACCESSIBILITY as settings, getColorMatrixForMode } from '@render/filters';
import { applyColorMatrix, ENEMY_BULLET, HUD, V04_PRESENTATION as COLORS } from '@render/palette';
import { PixiRenderer } from '@render/renderer';
import { PLANE_SPRITE_IDS } from '@render/sprites/bakery/weaponPlanes';
import { RUNTIME_COLORS, type PlayerShotRenderSample } from '@render/vfx';
import { FX_SCALE as F, INPUT_BIT } from '@sim/constants';
import { pilotHitboxRadiusFx } from '@sim/state/pilotStats';
import { allocEnemyBullet, allocHazard } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { createV07WorldInit } from '../sim/bots/campaignBots';

let world: WorldState;
let renderer: PixiRenderer;
let scroll: number;
let time: number;

// Exercise the frame dispatcher, sprite pools and Pixi paths without a GPU. Only
// the missing pack textures and final presentation are stand-ins.
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  renderer = new PixiRenderer({ latencyMarker: false });
  renderer.setTerrainHook({ update(_, y, alpha) { scroll = y; time = alpha; } });
  renderer.mountRuntimeResources();
  const hulls = [...PLANE_SPRITE_IDS, colossus.hullSpriteId];
  renderer.getHybridAtlas()!.mountSectorPack('sec_1_emerald_foothills', new Map(hulls.map(id => [id, {
    id, width: 8, height: 8, rgba: new Uint8ClampedArray(8 * 8 * 4).fill(255),
    anchorX: 0.5, anchorY: 0.5, layer: id === colossus.hullSpriteId ? 'L2_GroundUnits' : 'L3_AirUnits',
  }])));
});

afterAll(() => {
  renderer.dispose();
  vi.restoreAllMocks();
});

beforeEach(() => {
  renderer.resetVfx(7);
  renderer.setAccessibility(settings);
  world = createWorldState(createV07WorldInit({
    seed: 7, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_flamer', 'wpn_flame'],
  }));
});

function paint(alpha = 1): void {
  Object.assign(renderer, { app: { render() {} } });
  try {
    renderer.render({ world, alpha });
  } finally {
    Object.assign(renderer, { app: null });
  }
}

function sprites(container: string): Sprite[] {
  return renderer.getSubContainer(container)!.children.filter((c): c is Sprite => c instanceof Sprite && c.visible);
}

function step(input = 0): void {
  stepWorld(world, input, input, CONTENT_REGISTRY);
  renderer.onSimTick(world);
  paint();
}

function strokes(g: Graphics) {
  return g.context.instructions.filter(i => i.action === 'stroke').map(i => {
    const { style, path } = i.data;
    const inner = path.instructions.find(c => c.action === 'addPath')?.data[0] as GraphicsPath | undefined;
    return { ...style, commands: (inner ?? path).instructions };
  });
}

const zones = () => strokes(renderer.getLayer('L5_ExplosionsPickups').getChildByLabel('L5_flak') as Graphics);
const beams = (live: boolean) => strokes(renderer.getLayer('L6_EnemyBullets')
  .getChildByLabel(live ? 'L6b_EnemyBeams' : 'L6a_Telegraphs') as Graphics);

it.each([60, 120, 144])('holds world anchors through the zero-count tick at %i Hz while sparks advance', hz => {
  const input = INPUT_BIT.FIRE | INPUT_BIT.RIGHT | INPUT_BIT.FOCUS;
  for (let i = 0; i < 8; i++) {
    stepWorld(world, input, input, CONTENT_REGISTRY);
    renderer.onSimTick(world);
  }
  const bullet = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  Object.assign(bullet, { x: 58 * F, y: 92 * F, vx: 3 * F, vy: 2 * F, radiusFx: 2 * F, maxAgeTicks: 60 });
  Object.assign(world.slowFields[0]!, { active: true, x0: bullet.x, y0: bullet.y, radiusFx: 10 * F, scaleBps: 5000 });
  const missile = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  Object.assign(missile, { ordnanceKind: 'missile', x: 42 * F, y: 48 * F, vy: 3 * F });
  const beam = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  Object.assign(beam, { x: 135 * F, y: 80 * F, vx: 2 * F, isBeam: true, lengthFx: 240 * F, radiusFx: 5 * F });
  Object.assign(world.boss, { active: true, bossId: colossus.bossId, x: beam.x, y: beam.y, vx: beam.vx });
  const start = world.tick;
  world.hitStopTicks = 4;
  renderer.vfx.spawnSparks(75, 90, 1, 2, 24, false);
  const spark = renderer.vfx.sparks.find(s => s.active && s.x === 75)!;
  const fire = () => (renderer as unknown as { shotSamples: PlayerShotRenderSample[] }).shotSamples.map(s => [s.x, s.y]);
  paint(1);
  const settled = fire();
  expect(settled.length).toBeGreaterThan(1);
  for (let frame = 0; frame * 60 < 5 * hz; frame++) {
    const tick = frame * 60 / hz;
    while (world.tick - start < Math.floor(tick)) {
      stepWorld(world, input, input, CONTENT_REGISTRY);
      renderer.onSimTick(world);
    }
    const alpha = tick % 1;
    paint(alpha);
    expect(time).toBe(alpha);
    expect(scroll).toBe(world.timeline.totalScrollPxFx / F);
    expect(spark.ageTicks).toBe(Math.floor(tick));
    expect(sprites('bullets')[0]).toMatchObject({ x: 58 * S, y: 92 * S });
    const rocket = sprites('fx').find(s => s.texture.label === 'v8_fx_ordnance_missile' && s.tint === 0xffffff);
    expect(rocket?.y).toBe(48 * S);
    expect(beams(true)[0]!.commands[0]!.data).toEqual([135 * S, 80 * S]);
    const hull = renderer.getSubContainer('L2a_GroundAndBoss')!.getChildByLabel('boss')!.children
      .find(c => c instanceof Sprite && c.texture.label === colossus.hullSpriteId);
    expect(hull?.x).toBe((135 + colossus.hullOffsetX) * S);
    expect(fire()).toEqual(settled);
  }
  expect(world.hitStopTicks).toBe(0);
  world.boss.active = false;
  stepWorld(world, input, input, CONTENT_REGISTRY);
  renderer.onSimTick(world);
  paint(0);
  expect(sprites('bullets')[0]!.x).toBe(58 * S);
  paint(1);
  expect(sprites('bullets')[0]!.x).toBe(61 * S);
});

it('registers outlined dashes to both live body edges during charge, including the final tick and rotating beams', () => {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  Object.assign(b, { x: 120 * F, y: 70 * F, vx: 375, vy: -70, isBeam: true, lengthFx: 270 * F });
  for (const [angle, velocity, radius, ticks] of [[256, 0, 5, 48], [193, 4, 4.5, 4], [341, -4, 4, 1]] as const) {
    Object.assign(b, { angleAng: angle, beamAngVelAng: velocity, radiusFx: radius * F, telegraphTicks: ticks });
    paint(0.35);
    const warning = beams(false);
    expect(warning.some(s => s.color === ENEMY_BULLET.outline)).toBe(true);
    // The white sweep arrow is short. No axis-length white line before ignition.
    for (const s of warning.filter(s => s.color === ENEMY_BULLET.core)) {
      for (const [i, c] of s.commands.entries()) {
        if (c.action !== 'lineTo') continue;
        const [x, y] = s.commands[i - 1]!.data;
        expect(Math.hypot(c.data[0] - x, c.data[1] - y)).toBeLessThan(8 * S);
      }
    }
    expect(warning.some(s => s.commands.some(c => c.action === 'arc'))).toBe(velocity !== 0);
    const dashes = warning.find(s => s.color === ENEMY_BULLET.telegraph && s.width === S)!.commands;
    expect(dashes.length).toBeGreaterThan(8);
    b.telegraphTicks = 0;
    paint(0.35);
    expect(beams(true).some(s => s.color === ENEMY_BULLET.core && s.commands.some(c => c.action === 'lineTo'))).toBe(true);
    const body = beams(true).find(s => s.color === ENEMY_BULLET.body)!;
    const [x0, y0] = body.commands.at(-2)!.data;
    const [x1, y1] = body.commands.at(-1)!.data;
    const dx = x1 - x0;
    const dy = y1 - y0;
    expect(body.width).toBe(2 * radius * S);
    for (const [i, { data: [x, y] }] of dashes.entries()) {
      const offset = ((y - y0) * dx - (x - x0) * dy) / Math.hypot(dx, dy);
      expect(offset).toBeCloseTo((i % 4 < 2 ? -1 : 1) * body.width / 2);
    }
  }
});

it('shows the mortar perimeter for exactly its damage tick and keeps the real eight orbs above the fragments', () => {
  const h = world.pools.hazards[allocHazard(world)]!;
  Object.assign(h, { kind: 'mortar_zone', x: 124 * F, y: 220 * F, radiusFx: 18 * F, telegraphTicks: 1,
    maxTicks: 48, remainingTicks: 12, tickInterval: 12, budgetRemainingSub: 8 });
  paint();
  expect(zones().find(s => s.color === COLORS.mortarRing)!.commands.filter(c => c.action === 'arc')).toHaveLength(12);
  step();
  const live = zones().find(s => s.color === COLORS.mortarRing)!;
  expect(live.commands[0]!.action).toBe('circle');
  expect(live.commands[0]!.data.slice(0, 3)).toEqual([124 * S, 220 * S, 18 * S]);
  let lastRadius = 18 * S;
  for (let i = 0; i < 11; i++) {
    step();
    expect(sprites('bullets')).toHaveLength(8);
    expect(zones()).toHaveLength(1);
    const pieces = zones()[0]!.commands;
    expect(pieces.every(p => p.action === 'moveTo' || p.action === 'lineTo')).toBe(true);
    const [x, y] = pieces[0]!.data;
    const distance = Math.hypot(x - 124 * S, y - 220 * S);
    expect(distance).toBeGreaterThan(lastRadius);
    lastRadius = distance;
  }
  step();
  expect(zones()).toHaveLength(0);
  expect(sprites('bullets')).toHaveLength(8);
});

it.each(['off', 'deuteranopia', 'protanopia', 'tritanopia', 'high_contrast'] as const)(
  'keeps slag outlined over co-op thermal fire and distinct from cryo, %s', colorBlindMode => {
    renderer.setAccessibility({ ...settings, colorBlindMode, reducedFlash: true });
    const h = world.pools.hazards[allocHazard(world)]!;
    Object.assign(h, { kind: 'slag_pool', shape: 'rect', x: 34 * F, y: 224 * F, halfWFx: 24 * F,
      halfHFx: 112 * F, telegraphTicks: 2, remainingTicks: 120 });
    const cold = world.pools.hazards[allocHazard(world)]!;
    Object.assign(cold, { kind: 'cryo_zone', x: 160 * F, y: 195 * F, radiusFx: 36 * F, remainingTicks: 90 });
    step(INPUT_BIT.FIRE);
    expect(zones().find(s => s.color === COLORS.slagWarning)!.commands.every(c =>
      c.action === 'moveTo' || c.action === 'lineTo')).toBe(true);
    expect(zones().some(s => s.color === COLORS.cryoRing && s.width === S)).toBe(true);
    // L5 passes through the vision matrix. Check that the inks still read warm vs cold.
    const matrix = getColorMatrixForMode(colorBlindMode);
    const warmth = (color: number) => {
      const rgb = [color >> 16, (color >> 8) & 255, color & 255] as const;
      const [red, , blue] = matrix ? applyColorMatrix(matrix, ...rgb) : rgb;
      return red - blue;
    };
    expect(warmth(COLORS.slagWarning)).toBeGreaterThan(100);
    expect(warmth(COLORS.mortarRing)).toBeGreaterThan(100);
    expect(warmth(COLORS.cryoRing)).toBeLessThan(-100);
    for (const remainingTicks of [120, 2]) {
      h.remainingTicks = remainingTicks;
      step(INPUT_BIT.FIRE);
      const edge = zones().find(s => s.color === COLORS.slagWarning)!;
      expect(edge.commands[0]!.action).toBe('rect');
      expect(edge.commands[0]!.data.slice(0, 4)).toEqual([10 * S, 112 * S, 48 * S, 224 * S]);
      expect(edge.alpha).toBeGreaterThanOrEqual(0.88);
      expect(zones().some(s => s.color === COLORS.cautionDark && s.width > edge.width)).toBe(true);
    }
    expect(h.remainingTicks).toBe(1);
    step();
    expect(zones().some(s => s.color === COLORS.slagWarning)).toBe(false);
    expect(zones().some(s => s.color === COLORS.slagHot && s.commands.every(c => c.action !== 'rect'))).toBe(true);
    for (let i = 0; i < 9; i++) step();
    expect(zones().some(s => s.color === COLORS.slagHot)).toBe(false);
  },
);

it.each([true, false])('keeps protected hulls readable and Focus true-scale (reduced flash %s)', reducedFlash => {
  renderer.setAccessibility({ ...settings, reducedFlash });
  for (const p of world.players) {
    p.iFrames = 60;
    p.prevInputMask = INPUT_BIT.FOCUS;
  }
  const alphas = new Set<number>();
  for (world.tick = 0; world.tick < 8; world.tick++) {
    paint();
    const planes = sprites('L3d_Players');
    const hulls = planes.filter(s => s.texture.label?.startsWith('plane_'));
    expect(hulls).toHaveLength(2);
    for (const hull of hulls) alphas.add(hull.alpha);
    expect(planes.filter(s => s.tint === RUNTIME_COLORS.wingPip.color)).toHaveLength(8);
    const focus = strokes(renderer.getLayer('L7_PlayerHitboxes').getChildByLabel('L7_halo') as Graphics);
    expect(focus.some(s => s.color === HUD.graze)).toBe(true);
    const core = focus.find(s => s.color === HUD.hitboxP1Rim)!;
    expect(core.commands.at(-1)!.data[2]).toBe((pilotHitboxRadiusFx(world.players[0]) / F + 0.5) * S);
  }
  expect(alphas).toEqual(new Set(reducedFlash ? [0.65] : [1, 0.65]));
  for (const p of world.players) p.iFrames = 0;
  paint();
  expect(sprites('L3d_Players').some(s => s.tint === RUNTIME_COLORS.wingPip.color)).toBe(false);
});
