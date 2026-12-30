// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { BufferImageSource, Sprite, Texture } from 'pixi.js';
import type { SpriteAtlas } from '@render/sprites/atlas';
import { DreadnoughtWake } from '@render/bossVisualsCore/dreadnoughtWake';

describe('Azure Armada screw wash', () => {
  it('anchors the foam, follows earlier ticks down the tail and forgets pre-seek history', () => {
    const source = new BufferImageSource({ resource: new Uint8Array(224 * 336 * 4), width: 224, height: 336 });
    const texture = new Texture({ source });
    const id = 'v8b_cs2_wash_0';
    const atlas = { has: (key: string) => key === id, entry: () => ({ texture, anchorY: 86 / 336 }) };
    const wake = new DreadnoughtWake();
    wake.mount(atlas as unknown as SpriteAtlas);
    const sprites: Sprite[] = [];
    const pool = { next(t: Texture) { const s = new Sprite(t); sprites.push(s); return s; } };
    expect(wake.draw(id, pool, 100, 90, 1, 1)).toBe(false);
    for (let i = 0; i <= 300; i++) wake.sample(i, 100 + i / 4);
    expect(wake.draw(id, pool, 175, 90, 1, 1)).toBe(true);
    expect(sprites[0]!.x).toBe(350);
    expect(sprites[0]!.y).toBe(8);
    expect(sprites[1]!.x).toBe(350);
    expect(sprites[2]!.x).toBe(342);
    expect(sprites.at(-1)!.x).toBeLessThan(300);
    for (let i = 1; i < sprites.length; i++) {
      const prev = sprites[i - 1]!;
      const h = prev.texture.height * prev.scale.y;
      expect(prev.y + h * Math.cos(prev.skew.x)).toBeCloseTo(sprites[i]!.y);
      expect(prev.x + h * Math.sin(prev.skew.x)).toBeCloseTo(sprites[i]!.x);
    }
    sprites.length = 0;
    wake.sample(8, 80);
    wake.draw(id, pool, 80, 90, 0.4, 0.25);
    expect(sprites.every((s) => s.x === 160 && s.alpha === 0.4)).toBe(true);
    const prior = sprites.map(s => s.texture);
    wake.mount(atlas as unknown as SpriteAtlas);
    expect(prior.every(t => t.destroyed)).toBe(true);
    expect(source.destroyed).toBe(false);
    wake.dispose();
    expect(source.destroyed).toBe(false);
    expect(wake.draw(id, pool, 80, 90, 1, 1)).toBe(false);
    texture.destroy(true);
  });
});
