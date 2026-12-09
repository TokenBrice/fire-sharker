import { describe, expect, it } from 'vitest';
import { ENEMY, PLAYFIELD_H, PLAYFIELD_W, RENDER_H, RENDER_W, rgbToHsv } from '@render/palette';
import { Px2x } from '@render/sprites/bakery/px2x';
import { spritePixelScale, spriteSize, type RawBakedSprite, type SpriteId } from '@render/sprites/proceduralBakery';
import {
  PLAYER_FIRE_MAX_COVERAGE_RENDER_PX,
  RENDER_AREA_PX,
  measurePlayerVfxCoverage,
  rasterizePlayerVfxMask,
  shotRenderRect,
  shotScreenRect,
  shotScreenRectInto,
  type MutableScreenRect,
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

    // Exact 50% opaque-core budget boundary: 194_400 passes, 194_401 fails
    expect(PLAYER_FIRE_MAX_COVERAGE_RENDER_PX).toBe(194_400);
    const mapExact = new Map<SpriteId, RawBakedSprite>([
      ['shot_flame_lv4', makeSolid('shot_flame_lv4', RENDER_W, RENDER_H, 2, 194_400)],
    ]);
    const cExact = measurePlayerVfxCoverage([sample('shot_flame_lv4', 0, 0)], mapExact);
    expect(cExact.coveredRenderPx).toBe(194_400);
    expect(cExact.coveredPx).toBe(48_600);
    expect(cExact.withinBudget).toBe(true);

    const mapOver = new Map<SpriteId, RawBakedSprite>([
      ['shot_flame_lv4', makeSolid('shot_flame_lv4', RENDER_W, RENDER_H, 2, 194_401)],
    ]);
    const cOver = measurePlayerVfxCoverage([sample('shot_flame_lv4', 0, 0)], mapOver);
    expect(cOver.coveredRenderPx).toBe(194_401);
    expect(cOver.coveredPx).toBe(48_601);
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

    // Zero-GC shotScreenRectInto writes identical coordinates into caller-provided rect
    const outRect: MutableScreenRect = { left: -1, top: -1, width: -1, height: -1 };
    const ret = shotScreenRectInto(s, 22, 92, 0.5, 0.5, 2, outRect);
    expect(ret).toBe(outRect);
    expect(outRect).toEqual(lr);

    // Cached spriteSize returns the same object reference (zero allocations per call)
    expect(spriteSize('drone_flank')).toBe(spriteSize('drone_flank'));
    expect(spritePixelScale('drone_flank')).toBe(2);
    expect(spritePixelScale('v8_shot_spread_lv1_0')).toBe(1);
    expect(spritePixelScale('unknown_sprite_id' as SpriteId)).toBe(1);
  });

  it('clamps alpha to [0, 255], draws genuine 2px thickness=2 lines, clears analytic normals on rect/panelSeam, and obeys Y-down normals (ny < 128 = up)', () => {
    // 1. Alpha clamping (no & 255 wraparound)
    const pa = new Px2x(4, 4);
    pa.set(0, 0, 0xff8800, 300);
    pa.set(1, 0, 0xff8800, -10);
    pa.setEmissive(0, 0, 0xff8800, 400);
    pa.setEmissive(1, 0, 0xff8800, -5);
    expect(pa.alphaAt(0, 0)).toBe(255);
    expect(pa.alphaAt(1, 0)).toBe(0);
    expect(pa.emissiveRgba[3]).toBe(255);
    expect(pa.emissiveRgba[7]).toBe(0);

    // 2. line(..., thickness = 2) draws a genuine 2px stroke (both horizontal and vertical)
    const pl = new Px2x(16, 16);
    pl.line(2, 4, 12, 4, 0xffffff, 255, 2);
    let hRowsLit = 0;
    for (let y = 0; y < 16; y++) {
      if (pl.alphaAt(7, y) === 255) hRowsLit++;
    }
    expect(hRowsLit).toBe(2);

    const pv = new Px2x(16, 16);
    pv.line(8, 2, 8, 12, 0xffffff, 255, 2);
    let vColsLit = 0;
    for (let x = 0; x < 16; x++) {
      if (pv.alphaAt(x, 7) === 255) vColsLit++;
    }
    expect(vColsLit).toBe(2);

    // 3. Normal-map Y-down convention: ny < 128 = facing UP (-Y), ny > 128 = facing DOWN (+Y)
    const pn = new Px2x(20, 20);
    pn.dome(9.5, 9.5, 7, 7, [ENEMY.oliveDark, ENEMY.olive, ENEMY.oliveLight], 0.8, 16);
    const domeBaked = pn.finalize('test_dome_norm', 'L2_GroundUnits', 0.5, 0.5, 2, true);
    const topNy = domeBaked.normalRgba![(4 * 20 + 9) * 4 + 1]!;
    const botNy = domeBaked.normalRgba![(15 * 20 + 9) * 4 + 1]!;
    expect(topNy).toBeLessThan(128);
    expect(botNy).toBeGreaterThan(128);

    // Sobel height-gradient normal also obeys Y-down (height rising downward => slope faces UP => ny < 128)
    const ps = new Px2x(12, 12);
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 12; x++) {
        ps.set(x, y, ENEMY.olive, 255, y / 11);
      }
    }
    const sobelBaked = ps.finalize('test_sobel_norm', 'L2_GroundUnits', 0.5, 0.5, 2, true);
    const midNy = sobelBaked.normalRgba![(6 * 12 + 6) * 4 + 1]!;
    expect(midNy).toBeLessThan(128);

    // 4. rect() / panelSeam() clear stale analytic normals when overwriting an analytic plate
    const pr = new Px2x(20, 20);
    pr.bevelPlate(0, 0, 20, 20, [ENEMY.oliveDark, ENEMY.olive, ENEMY.oliveLight], 6, 0.8, 14);
    // Overwrite top-left sloped bevel (which had strong analytic nx < 0, ny < 0) with a flat-height rect
    pr.rect(0, 0, 10, 10, ENEMY.steelDark, 255, 0.5);
    const flatBaked = pr.finalize('test_rect_clear', 'L2_GroundUnits', 0.5, 0.5, 2, true);
    // Interior pixel (3, 3) of the flat rect has zero height gradient -> neutral (128, 128, 255) instead of stale bevel normal!
    const oFlat = (3 * 20 + 3) * 4;
    expect(flatBaked.normalRgba![oFlat]).toBe(128);
    expect(flatBaked.normalRgba![oFlat + 1]).toBe(128);

    // panelSeam over analytic bevelPlate clears analytic normal and generates a vertical crease Sobel normal
    const pp = new Px2x(20, 20);
    pp.bevelPlate(0, 0, 20, 20, [ENEMY.oliveDark, ENEMY.olive, ENEMY.oliveLight], 3, 0.6, 14);
    const beforeSeam = pp.finalize('before_seam', 'L2_GroundUnits', 0.5, 0.5, 2, true);
    pp.panelSeam(2, 10, 17, 10, ENEMY.oliveDeep, ENEMY.oliveHi);
    const afterSeam = pp.finalize('after_seam', 'L2_GroundUnits', 0.5, 0.5, 2, true);
    const oSeam = (10 * 20 + 10) * 4;
    // Height at y=9 is ~0.6, y=10 is 0.25, y=11 is 0.82 => gy > 0 => ny < 128 (distinct from flat plate interior!)
    expect(afterSeam.normalRgba![oSeam + 1]!).toBeLessThan(beforeSeam.normalRgba![oSeam + 1]!);
  });
});
