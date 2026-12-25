import { describe, expect, it, vi } from 'vitest';
import { Sprite, Texture, type Container, type Graphics } from 'pixi.js';
import { CONTENT_REGISTRY } from '@content/registry';
import { FX_SCALE } from '@sim/constants';
import { allocEnemyBullet } from '@sim/state/pools';
import { createWorldState } from '@sim/state/world';
import { RENDER_SCALE } from '@content/display';
import { PixiRenderer } from '@render/renderer';
import { fitActor, slimRasterHeight } from '@render/slimProjection';
import { createHybridSpriteAtlas } from '@render/sprites/atlas';
import { bakeCoreSprites } from '@render/sprites/proceduralBakery';

describe('Slim projection', () => {
  it('fits the reference arena at either device density and caps texture growth', () => {
    expect(slimRasterHeight(549, 1227)).toBe(1206);
    expect(slimRasterHeight(360, 805)).toBe(1208);
    expect(slimRasterHeight(720, 1610)).toBe(1208);
    expect(slimRasterHeight(0, 0)).toBe(720);
    expect(slimRasterHeight(740, 720)).toBe(720);
    expect(slimRasterHeight(300, 1500)).toBe(1440);
  });

  it.each([0, -0.3, Math.PI / 2, 2.9, -4.5])('keeps a rotated part aligned to the aircraft at %f radians', angle => {
    const sprite = new Sprite(Texture.WHITE);
    sprite.rotation = angle;
    sprite.scale.set(-1.5, 2);
    sprite.y = 485;
    sprite.updateLocalTransform();
    const before = sprite.localTransform.clone();
    const sy = 1208 / 720;
    fitActor(sprite, sy, 500);
    sprite.updateLocalTransform();
    const { a, b, c, d, ty } = sprite.localTransform;
    expect(a).toBeCloseTo(before.a);
    expect(b * sy).toBeCloseTo(before.b);
    expect(c).toBeCloseTo(before.c);
    expect(d * sy).toBeCloseTo(before.d);
    expect(ty * sy).toBeCloseTo(500 * sy - 15);
    sprite.destroy();
  });

  it('fits VX-5 trailing Wing-Pods around each pod world Y under 1.5x slim Y scaling', () => {
    const world = createWorldState({
      contentHash: CONTENT_REGISTRY.contentHash,
      runSeed: 1,
      mode: 'solo',
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      registry: CONTENT_REGISTRY,
      weapons: ['wpn_seeker', null],
      startWeaponLevel: 4,
      initialAutofire: [false, false],
    });
    const p = world.players[0];
    p.x = p.prevX = 135 * FX_SCALE;
    p.y = p.prevY = 200 * FX_SCALE;
    for (let k = 0; k < 4; k++) {
      p.podPosX[k] = 135 * FX_SCALE;
      p.podPosY[k] = (200 + (k + 1) * 12) * FX_SCALE;
      p.podAimAng[k] = 768;
    }
    const baked = bakeCoreSprites({ includeNormals: false });
    const atlas = createHybridSpriteAtlas(baked, { includeNormals: false });
    const renderer = new PixiRenderer({ baked, latencyMarker: false });
    try {
      const view = renderer as unknown as {
        root: Container;
        playerPool: { sprites: Sprite[]; count: number };
        drawPlayers(state: typeof world, alpha: number, atlas: unknown): void;
      };
      view.root.scale.set(1, 1.5);
      view.drawPlayers(world, 1, atlas);
      // Last 4 sprites placed in playerPool are the 4 trailing pods (k = 0..3 at y = 212, 224, 236, 248 px).
      const podSprites = view.playerPool.sprites.slice(view.playerPool.count - 4, view.playerPool.count);
      expect(podSprites).toHaveLength(4);
      for (let k = 0; k < 4; k++) {
        const expectedSimY = (200 + (k + 1) * 12) * RENDER_SCALE;
        expect(podSprites[k]!.y).toBeCloseTo(expectedSimY, 4);
      }
    } finally {
      renderer.dispose();
      atlas.destroy();
    }
  });

  it('rotates Wasp Focus Lock chevrons by aimRad, divides Y offset by root.scale.y, and draws bottom-edge pip when podPosY > 356', () => {
    const world = createWorldState({
      contentHash: CONTENT_REGISTRY.contentHash,
      runSeed: 2,
      mode: 'solo',
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      registry: CONTENT_REGISTRY,
      weapons: ['wpn_seeker', null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
    });
    const p = world.players[0];
    p.x = p.prevX = 135 * FX_SCALE;
    p.y = p.prevY = 348 * FX_SCALE;
    p.focused = true;
    p.podPosX[0] = 135 * FX_SCALE;
    p.podPosY[0] = 360 * FX_SCALE; // > 356 -> triggers compact bottom-edge pip
    p.podAimAng[0] = 768; // straight up (aimRad = 0)

    const baked = bakeCoreSprites({ includeNormals: false });
    const atlas = createHybridSpriteAtlas(baked, { includeNormals: false });
    const renderer = new PixiRenderer({ baked, latencyMarker: false });
    try {
      const sy = 1.5;
      const view = renderer as unknown as {
        root: Container;
        podLinkGraphics: Graphics;
        drawPlayers(state: typeof world, alpha: number, atlas: unknown): void;
      };
      view.root.scale.set(1, sy);
      const lineToSpy = vi.spyOn(view.podLinkGraphics, 'lineTo');
      view.drawPlayers(world, 1, atlas);
      const cr = 7 * RENDER_SCALE;
      const cy = 360 * RENDER_SCALE;
      // Chevron tip at aimRad = 0 sits at cy - cr / sy (Slim Y-compensated).
      expect(lineToSpy.mock.calls.some(([x, y]) => Math.abs(x - 135 * RENDER_SCALE) < 1e-4 && Math.abs(y - (cy - cr / sy)) < 1e-4)).toBe(true);
      // Bottom-edge pip apex sits at 357 * RENDER_SCALE - (3 * RENDER_SCALE) / sy.
      const pipApexY = 357 * RENDER_SCALE - (3 * RENDER_SCALE) / sy;
      expect(lineToSpy.mock.calls.some(([x, y]) => Math.abs(x - 135 * RENDER_SCALE) < 1e-4 && Math.abs(y - pipApexY) < 1e-4)).toBe(true);

      // Rotate pod aim 90 deg clockwise (podAimAng = 0 -> aimRad = +pi/2, pointing right):
      // Chevron tip should now sit to the right (+cr in X, 0 in Y).
      lineToSpy.mockClear();
      p.podPosY[0] = 200 * FX_SCALE;
      p.podAimAng[0] = 0;
      world.tick++;
      view.drawPlayers(world, 1, atlas);
      expect(
        lineToSpy.mock.calls.some(
          ([x, y]) => Math.abs(x - (135 * RENDER_SCALE + cr)) < 1e-3 && Math.abs(y - 200 * RENDER_SCALE) < 1e-3,
        ),
      ).toBe(true);
    } finally {
      renderer.dispose();
      atlas.destroy();
    }
  });

  it('fits huskPool, groundSmokePool, trainPool, waterDebrisPool, and ordnance/pickup assemblies under Slim Y scaling', () => {
    const world = createWorldState({
      contentHash: CONTENT_REGISTRY.contentHash,
      runSeed: 3,
      mode: 'solo',
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      registry: CONTENT_REGISTRY,
      weapons: ['wpn_spread', null],
      startWeaponLevel: 2,
      initialAutofire: [false, false],
    });
    const baked = bakeCoreSprites({ includeNormals: false });
    const stubPx = new Uint8ClampedArray(16 * 16 * 4).fill(255);
    baked.set('husk_tank_heavy', {
      id: 'husk_tank_heavy',
      width: 16,
      height: 16,
      rgba: stubPx,
      anchorX: 0.5,
      anchorY: 0.5,
      layer: 'L1_GroundFX',
      pixelScale: 1,
    });
    baked.set('train_loco', {
      id: 'train_loco',
      width: 16,
      height: 16,
      rgba: stubPx,
      anchorX: 0.5,
      anchorY: 0.5,
      layer: 'L2_GroundUnits',
      pixelScale: 1,
    });
    const atlas = createHybridSpriteAtlas(baked, { includeNormals: false });
    const renderer = new PixiRenderer({ baked, latencyMarker: false });
    try {
      const sy = 1.5;
      const view = renderer as unknown as {
        root: Container;
        huskPool: { sprites: Sprite[]; count: number };
        groundSmokePool: { sprites: Sprite[]; count: number };
        trainPool: { sprites: Sprite[]; count: number };
        waterDebrisPool: { sprites: Sprite[]; count: number };
        fxPool: { sprites: Sprite[]; count: number };
        drawLivingGroundAftermath(state: typeof world, alpha: number, atlas: unknown): void;
        drawFreightTrain(atlas: unknown): void;
        drawLivingWaterAndDebris(atlas: unknown): void;
        drawFxAndPickups(state: typeof world, alpha: number, atlas: unknown): void;
      };
      view.root.scale.set(1, sy);

      // 1. Burning husk + smoke puff
      const husk = renderer.vfx.living.husks[0]!;
      husk.active = true;
      husk.kind = 'husk_tank_heavy';
      husk.x = 120;
      husk.y = 180;
      husk.scrollAtSpawnPx = 0;
      husk.ageTicks = 5;
      husk.sinking = false;
      const puff = renderer.vfx.smokePuffs[0]!;
      puff.active = true;
      puff.x = 100;
      puff.y = 200;
      puff.ageTicks = 2;
      puff.maxTicks = 20;
      puff.maxRadius = 10;
      puff.alpha = 0.6;
      puff.groundAnchored = false;
      view.drawLivingGroundAftermath(world, 1, atlas);
      expect(view.huskPool.count).toBeGreaterThan(0);
      expect(view.huskPool.sprites[0]!.scale.y).toBeCloseTo(RENDER_SCALE / sy, 4);
      expect(view.groundSmokePool.count).toBeGreaterThan(0);
      for (let i = 0; i < view.groundSmokePool.count; i++) {
        expect(view.groundSmokePool.sprites[i]!.scale.y).toBeLessThan(RENDER_SCALE);
      }

      // 2. Freight train
      renderer.vfx.living.train.active = true;
      renderer.vfx.living.train.cars = 1;
      renderer.vfx.living.train.x = 135;
      renderer.vfx.living.train.worldY = 180;
      view.drawFreightTrain(atlas);
      expect(view.trainPool.count).toBe(1);
      expect(view.trainPool.sprites[0]!.scale.y).toBeCloseTo(RENDER_SCALE / sy, 4);

      // 3. Water splash debris
      const wf = renderer.vfx.waterFx[0]!;
      wf.active = true;
      wf.kind = 'ripple';
      wf.x = 90;
      wf.y = 150;
      wf.ageTicks = 1;
      wf.maxTicks = 20;
      wf.groundAnchored = false;
      view.drawLivingWaterAndDebris(atlas);
      expect(view.waterDebrisPool.count).toBe(1);
      expect(view.waterDebrisPool.sprites[0]!.scale.y).toBeCloseTo(RENDER_SCALE / sy, 4);

      // 3. Multi-sprite destructible ordnance: ±1 px outline and nose warhead pip stay anchored to owning y * RENDER_SCALE
      const ordIdx = allocEnemyBullet(world);
      const ord = world.pools.enemyBullets[ordIdx]!;
      ord.ordnanceKind = 'mine';
      ord.x = 140 * FX_SCALE;
      ord.y = 210 * FX_SCALE;
      ord.vx = 0;
      ord.vy = 0;
      view.drawFxAndPickups(world, 1, atlas);
      // 4 cardinal outlines + 1 body + 1 warhead pip = 6 sprites
      expect(view.fxPool.count).toBe(6);
      const ownY = 210 * RENDER_SCALE;
      // Top & bottom cardinal ±1 logical px outlines must be compressed to ±RENDER_SCALE / sy around ownY!
      const ys = view.fxPool.sprites.slice(0, 6).map((s) => s.y);
      expect(ys.some((y) => Math.abs(y - (ownY - RENDER_SCALE / sy)) < 1e-3)).toBe(true);
      expect(ys.some((y) => Math.abs(y - (ownY + RENDER_SCALE / sy)) < 1e-3)).toBe(true);
    } finally {
      renderer.dispose();
      atlas.destroy();
    }
  });
});
