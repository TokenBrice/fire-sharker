import { describe, expect, it } from 'vitest';
import { Sprite, Texture, type Container } from 'pixi.js';
import { CONTENT_REGISTRY } from '@content/registry';
import { FX_SCALE } from '@sim/constants';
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
});
