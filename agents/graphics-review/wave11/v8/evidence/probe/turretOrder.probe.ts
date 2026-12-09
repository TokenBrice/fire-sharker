// Wave 11 v8 audit probe: v0.8 port of the deleted heavySprites "Rem-2B P1-2" guard — linked mounted turrets
// (parentEnemyUid >= 0) draw AFTER their parent hull even when the turret holds a lower pool index.
import { describe, expect, it } from 'vitest';
import type { Sprite } from 'pixi.js';
import { createV07WorldInit } from '../../../../../../tests/sim/bots/campaignBots';
import { PixiRenderer } from '@render/renderer';
import { registerSectorPackBaker, unregisterSectorPackBaker, type RawBakedSprite } from '@render/sprites/proceduralBakery';
import { FX_SCALE } from '@sim/constants';
import { createWorldState } from '@sim/state/world';

const stub = (id: string, w: number, h: number): RawBakedSprite => ({ id, width: w, height: h, rgba: new Uint8ClampedArray(w * h * 4).fill(255), anchorX: 0.5, anchorY: 0.5, layer: 'L2_GroundUnits', pixelScale: 1 });

describe('drawEnemies pass ordering on the v0.8 path', () => {
  it('draws a linked turret after its parent landship hull even from a lower pool slot', () => {
    registerSectorPackBaker('classic_s1', () => new Map([['enemy_heavy_landship', stub('enemy_heavy_landship', 48, 64)], ['enemy_heavy_turret', stub('enemy_heavy_turret', 16, 16)]]));
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      const world = createWorldState({ ...createV07WorldInit({ contentHash: 1, seed: 1, mode: 'solo', sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_spread', null], startWeaponLevel: 1, initialAutofire: [true, true] }), sectorIndex: 0 });
      const turret = world.pools.enemies[0]!;
      const parent = world.pools.enemies[1]!;
      Object.assign(parent, { active: true, uid: 42, enemyId: 'enemy_heavy_landship', layer: 'ground', bossPartId: null, parentEnemyUid: -1, x: 135 * FX_SCALE, y: 140 * FX_SCALE, hpSub: 5000, maxHpSub: 5000 });
      Object.assign(turret, { active: true, uid: 43, enemyId: 'enemy_heavy_turret', layer: 'ground', bossPartId: null, parentEnemyUid: 42, x: 135 * FX_SCALE, y: 130 * FX_SCALE, hpSub: 1200, maxHpSub: 1200 });
      const priv = renderer as unknown as {
        atlas: ReturnType<PixiRenderer['getHybridAtlas']>;
        contactShadowPool: { begin(): void; end(): void }; groundFlashPool: { begin(): void; end(): void }; airShadowPool: { begin(): void; end(): void };
        groundUnitPool: { used: number; sprites: Sprite[] };
        drawEnemies(w: typeof world, alpha: number, atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>): void;
      };
      const atlas = priv.atlas!;
      priv.contactShadowPool.begin(); priv.groundFlashPool.begin(); priv.airShadowPool.begin();
      priv.drawEnemies(world, 1, atlas);
      priv.contactShadowPool.end(); priv.groundFlashPool.end(); priv.airShadowPool.end();
      expect(priv.groundUnitPool.used).toBe(2);
      expect(priv.groundUnitPool.sprites[0]!.texture).toBe(atlas.get('enemy_heavy_landship' as never));
      expect(priv.groundUnitPool.sprites[1]!.texture).toBe(atlas.get('enemy_heavy_turret' as never));
    } finally {
      renderer.dispose();
      unregisterSectorPackBaker('classic_s1');
    }
  });
});
