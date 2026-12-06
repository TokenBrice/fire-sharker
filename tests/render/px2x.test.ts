import { describe, expect, it } from 'vitest';
import { ENEMY, PLAYFIELD_H, PLAYFIELD_W, RENDER_H, RENDER_W, rgbToHsv } from '@render/palette';
import { Px2x } from '@render/sprites/bakery/px2x';
import type { RawBakedSprite, SpriteId } from '@render/sprites/proceduralBakery';
import {
  PLAYER_FIRE_MAX_COVERAGE_RENDER_PX,
  RENDER_AREA_PX,
  measurePlayerVfxCoverage,
  rasterizePlayerVfxMask,
  shotRenderRect,
  shotScreenRect,
  type PlayerShotRenderSample,
} from '@render/vfx';

describe('Wave 2 Prep — Px2x triple-buffer toolkit & 1×/2× L4 coverage math', () => {
  it('bakes directional normal-to-ramp shading with >= 4 brightness levels, >= 0.12 delta & valid normal/emissive maps', () => {
    const px = new Px2x(32, 32);
    const ramp = [ENEMY.oliveDark, ENEMY.olive, ENEMY.oliveLight, ENEMY.oliveHi, ENEMY.steelHi];
    px.bevelPlate(4, 4, 24, 24, ramp, 4, 0.7, 16);
    px.dome(16, 16, 7, 7, ramp, 0.85, 22, 0xffaa22);
    px.outline(ENEMY.outline, 1);

    const baked = px.finalize('test_tank', 'L2_GroundUnits', 0.5, 0.5, 2);
    expect(baked.width).toBe(32);
    expect(baked.height).toBe(32);
    expect(baked.pixelScale).toBe(2);
    expect(baked.normalRgba?.length).toBe(32 * 32 * 4);
    expect(baked.emissiveRgba?.length).toBe(32 * 32 * 4);

    const brightnessSteps = new Set<number>();
    let minV = 1;
    let maxV = 0;
    let normalNonDefault = 0;
    for (let i = 0; i < 32 * 32; i++) {
      const a = baked.rgba[i * 4 + 3]!;
      if (a === 0) continue;
      const v = rgbToHsv(baked.rgba[i * 4]!, baked.rgba[i * 4 + 1]!, baked.rgba[i * 4 + 2]!).v;
      brightnessSteps.add(Math.round(v * 100));
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
      if (baked.normalRgba![i * 4]! !== 128 || baked.normalRgba![i * 4 + 1]! !== 128) normalNonDefault++;
    }
    expect(brightnessSteps.size).toBeGreaterThanOrEqual(4);
    expect(maxV - minV).toBeGreaterThanOrEqual(0.12);
    expect(normalNonDefault).toBeGreaterThan(200);
  });

  it('computes exact 2× L4 coverage unit conversion for 5 px, 136_080 (budget), 136_081 (over), and mixed 1×/2×', () => {
    const makeSolid = (id: SpriteId, w: number, h: number, ps: 1 | 2, litCount: number): RawBakedSprite => {
      const rgba = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < litCount; i++) {
        rgba[i * 4] = 255;
        rgba[i * 4 + 1] = 180;
        rgba[i * 4 + 2] = 40;
        rgba[i * 4 + 3] = 255;
      }
      return { id, width: w, height: h, pixelScale: ps, anchorX: 0, anchorY: 0, layer: 'L4_PlayerFire', rgba };
    };
    const sample = (id: SpriteId, x = 0, y = 0): PlayerShotRenderSample => ({
      spriteId: id,
      pilot: 0,
      x,
      y,
      scaleX: 1,
      scaleY: 1,
      minTop: -Infinity,
      maxBottom: null,
    });

    // 5 native 2× pixels -> coveredRenderPx = 5, coveredPx = Math.ceil(5/4) = 2, ratio = 5 / 388_800
    const map5 = new Map<SpriteId, RawBakedSprite>([['shot_flame_lv1', makeSolid('shot_flame_lv1', 10, 10, 2, 5)]]);
    const c5 = measurePlayerVfxCoverage([sample('shot_flame_lv1', 10, 10)], map5);
    expect(c5.coveredRenderPx).toBe(5);
    expect(c5.coveredPx).toBe(2);
    expect(c5.coverageRatio).toBeCloseTo(5 / RENDER_AREA_PX, 12);
    expect(c5.withinBudget).toBe(true);

    // Exact 35% budget boundary: 136_080 passes, 136_081 fails
    expect(PLAYER_FIRE_MAX_COVERAGE_RENDER_PX).toBe(136_080);
    const mapExact = new Map<SpriteId, RawBakedSprite>([
      ['shot_flame_lv4', makeSolid('shot_flame_lv4', RENDER_W, RENDER_H, 2, 136_080)],
    ]);
    const cExact = measurePlayerVfxCoverage([sample('shot_flame_lv4', 0, 0)], mapExact);
    expect(cExact.coveredRenderPx).toBe(136_080);
    expect(cExact.coveredPx).toBe(34_020);
    expect(cExact.withinBudget).toBe(true);

    const mapOver = new Map<SpriteId, RawBakedSprite>([
      ['shot_flame_lv4', makeSolid('shot_flame_lv4', RENDER_W, RENDER_H, 2, 136_081)],
    ]);
    const cOver = measurePlayerVfxCoverage([sample('shot_flame_lv4', 0, 0)], mapOver);
    expect(cOver.coveredRenderPx).toBe(136_081);
    expect(cOver.coveredPx).toBe(34_021);
    expect(cOver.withinBudget).toBe(false);

    // Mixed 1× (4×4 logical = 16×4 = 64 render px) + 2× (5 render px) non-overlapping = 69 render px
    const mapMixed = new Map<SpriteId, RawBakedSprite>([
      ['shot_spread_lv1', makeSolid('shot_spread_lv1', 4, 4, 1, 16)],
      ['shot_flame_lv1', makeSolid('shot_flame_lv1', 10, 10, 2, 5)],
    ]);
    const cMixed = measurePlayerVfxCoverage([sample('shot_spread_lv1', 0, 0), sample('shot_flame_lv1', 50, 50)], mapMixed);
    expect(cMixed.coveredRenderPx).toBe(69);
    expect(cMixed.coveredPx).toBe(18);

    // Logical vs 2× render rects stay exactly 2× aligned
    const s = sample('shot_beam_lv4', 100, 120);
    const lr = shotScreenRect(s, 22, 92, 0.5, 0.5, 2);
    const rr = shotRenderRect(s, 22, 92, 0.5, 0.5, 2);
    expect(lr.width).toBe(11);
    expect(lr.height).toBe(46);
    expect(rr.width).toBe(22);
    expect(rr.height).toBe(92);
    expect(rr.left).toBe(lr.left * 2);
    expect(rr.top).toBe(lr.top * 2);

    // Logical-stride mask still works seamlessly with 2× sprites
    const logicalMask = new Uint8Array(PLAYFIELD_W * PLAYFIELD_H);
    const lit1x = rasterizePlayerVfxMask([sample('shot_flame_lv4', 0, 0)], mapExact, logicalMask);
    expect(lit1x).toBeGreaterThan(0);
  });
});
