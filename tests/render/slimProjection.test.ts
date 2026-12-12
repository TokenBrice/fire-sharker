import { describe, expect, it } from 'vitest';
import { Sprite, Texture } from 'pixi.js';
import { fitActor, slimRasterHeight } from '@render/slimProjection';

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
});
