import {
  PLAYER_FIRE_CORE_MIN_ALPHA,
  PLAYER_FIRE_MAX_COVERAGE,
  PLAYER_FIRE_MAX_COVERAGE_PX,
  PLAYFIELD_H,
  PLAYFIELD_W,
  RENDER_H,
  RENDER_SCALE,
  RENDER_W,
} from '../palette';
import type { RawBakedSprite, SpriteId } from '../sprites/proceduralBakery';
import { type PlayerShotRenderSample, type MutableScreenRect, computeShotPlacementInto } from './playerFireSampler';

// ─────────────────────────────────────────────────────────────────────────────
// Headless Player-Fire Coverage Measurer
// ─────────────────────────────────────────────────────────────────────────────

export const RENDER_AREA_PX = RENDER_W * RENDER_H;
export const PLAYER_FIRE_MAX_COVERAGE_RENDER_PX = Math.floor(RENDER_AREA_PX * PLAYER_FIRE_MAX_COVERAGE);

export interface CoverageStats {
  readonly coveredPx: number;
  readonly coveredRenderPx: number;
  readonly coverageRatio: number;
  readonly withinBudget: boolean;
}

const coverageMask2x = new Uint8Array(RENDER_AREA_PX);
const rasterRectScratch: MutableScreenRect = { left: 0, top: 0, width: 0, height: 0 };

/**
 * Rasterize the exact `L4_PlayerFire` footprint into either a logical `270 × 360` (`97,200`)
 * or native 2× `540 × 720` (`388,800`) union mask (`1` = lit). Returns the number of lit
 * pixels in that mask's resolution. Shared by the coverage gate and beam continuity tests.
 */
export function rasterizePlayerVfxMask(
  shots: readonly PlayerShotRenderSample[],
  bakedSprites: ReadonlyMap<SpriteId, RawBakedSprite>,
  mask: Uint8Array,
): number {
  mask.fill(0);
  const is2xMask = mask.length === RENDER_AREA_PX;
  const maskW = is2xMask ? RENDER_W : PLAYFIELD_W;
  const maskH = is2xMask ? RENDER_H : PLAYFIELD_H;
  const scaleMul = is2xMask ? RENDER_SCALE : 1;
  let covered = 0;
  for (const shot of shots) {
    const sprite = bakedSprites.get(shot.spriteId);
    if (!sprite) continue;
    const ps = sprite.pixelScale ?? 1;
    const rot = shot.rotation ?? 0;
    if (rot !== 0) {
      const sampleAlpha = shot.alpha ?? 1; // p1
      if (sampleAlpha < 0.3) continue; // p1: exclude faint light-heat shimmer beyond ±80 px / wispy tail tip; 0.70 side streams still count 100%
      const logicalW = sprite.width / ps;
      const logicalH = sprite.height / ps;
      let width = Math.max(1, Math.round(logicalW * shot.scaleX)) * scaleMul;
      let height = Math.max(1, Math.round(logicalH * shot.scaleY)) * scaleMul;
      const cx = shot.x * scaleMul;
      let cy = shot.y * scaleMul;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const absCos = Math.abs(cos);
      const absSin = Math.abs(sin);
      let hw = width * 0.5;
      let hh = height * 0.5;
      let boundY = absSin * hw + absCos * hh;
      let minTopPx = -Infinity;
      if (Number.isFinite(shot.minTop)) {
        minTopPx = shot.minTop * scaleMul;
        if (cy - boundY < minTopPx) {
          const bottom = cy + boundY;
          const availH = bottom - minTopPx;
          if (availH <= 0) continue;
          const k = Math.min(1, availH / Math.max(1e-6, boundY * 2));
          width = Math.max(1, width * k);
          height = Math.max(1, height * k);
          hw = width * 0.5;
          hh = height * 0.5;
          boundY = absSin * hw + absCos * hh;
          cy = Math.ceil(minTopPx + boundY);
        }
      }
      const boundX = absCos * hw + absSin * hh;
      const x0 = Math.max(0, Math.floor(cx - boundX));
      const y0 = Math.max(0, Number.isFinite(minTopPx) ? Math.ceil(minTopPx) : 0, Math.floor(cy - boundY));
      const x1 = Math.min(maskW, Math.ceil(cx + boundX));
      const y1 = Math.min(maskH, Math.ceil(cy + boundY));
      for (let y = y0; y < y1; y++) {
        const dy = y + 0.5 - cy;
        const dstRow = y * maskW;
        for (let x = x0; x < x1; x++) {
          const dx = x + 0.5 - cx;
          const lx = dx * cos + dy * sin;
          const ly = -dx * sin + dy * cos;
          if (lx < -hw || lx >= hw || ly < -hh || ly >= hh) continue;
          const u = Math.min(sprite.width - 1, Math.max(0, Math.floor(((lx + hw) * sprite.width) / width)));
          const v = Math.min(sprite.height - 1, Math.max(0, Math.floor(((ly + hh) * sprite.height) / height)));
          if ((sprite.rgba[(v * sprite.width + u) * 4 + 3] ?? 0) < PLAYER_FIRE_CORE_MIN_ALPHA) continue;
          const di = dstRow + x;
          if (mask[di] === 0) {
            mask[di] = 1;
            covered++;
          }
        }
      }
      continue;
    }
    const sampleAlpha = shot.alpha ?? 1; // p1
    if (sampleAlpha < 0.3) continue; // p1: exclude faint light-heat shimmer; 0.70 side streams still count 100%
    const r = computeShotPlacementInto(shot, sprite.width, sprite.height, sprite.anchorX, sprite.anchorY, ps, rasterRectScratch);
    if (is2xMask) {
      r.left *= RENDER_SCALE;
      r.top *= RENDER_SCALE;
      r.width *= RENDER_SCALE;
      r.height *= RENDER_SCALE;
    }
    if (r.width <= 0 || r.height <= 0) continue;
    const x0 = Math.max(0, r.left);
    const y0 = Math.max(0, r.top);
    const x1 = Math.min(maskW, r.left + r.width);
    const y1 = Math.min(maskH, r.top + r.height);
    for (let y = y0; y < y1; y++) {
      const v = Math.min(sprite.height - 1, Math.floor(((y - r.top + 0.5) * sprite.height) / r.height));
      const srcRow = v * sprite.width;
      const dstRow = y * maskW;
      for (let x = x0; x < x1; x++) {
        const u = Math.min(sprite.width - 1, Math.floor(((x - r.left + 0.5) * sprite.width) / r.width));
        if ((sprite.rgba[(srcRow + u) * 4 + 3] ?? 0) < PLAYER_FIRE_CORE_MIN_ALPHA) continue;
        const di = dstRow + x;
        if (mask[di] === 0) {
          mask[di] = 1;
          covered++;
        }
      }
    }
  }
  return covered;
}

/**
 * Rasterize the exact `L4_PlayerFire` footprint into a native `540 × 720` (`RENDER_AREA_PX`)
 * union mask (`1` = lit). Returns the exact number of lit native render pixels.
 */
export function rasterizePlayerVfxMaskNative(
  shots: readonly PlayerShotRenderSample[],
  bakedSprites: ReadonlyMap<SpriteId, RawBakedSprite>,
  mask: Uint8Array = coverageMask2x,
): number {
  if (mask.length !== RENDER_AREA_PX) {
    throw new RangeError(`rasterizePlayerVfxMaskNative: expected mask length ${RENDER_AREA_PX}, got ${mask.length}`);
  }
  return rasterizePlayerVfxMask(shots, bakedSprites, mask);
}

/**
 * Rasterizes every shot's baked sprite (alpha > 0, nearest sampling, matching the GPU)
 * into the native `540×720` union mask for budget decisions — even when all active shots
 * have `pixelScale === 1` — so partial sub-texel coverage at scaled edges is never lost.
 * Reports exact `coveredRenderPx`, exact `coverageRatio`, conservative logical-equivalent
 * `coveredPx = Math.ceil(coveredRenderPx / 4)`, and `withinBudget = coveredRenderPx <= PLAYER_FIRE_MAX_COVERAGE_PX * 4`.
 */
export function measurePlayerVfxCoverage(
  shots: readonly PlayerShotRenderSample[],
  bakedSprites: ReadonlyMap<SpriteId, RawBakedSprite>,
): CoverageStats {
  const coveredRenderPx = rasterizePlayerVfxMaskNative(shots, bakedSprites, coverageMask2x);
  const scaleArea = RENDER_SCALE * RENDER_SCALE;
  return {
    coveredPx: Math.ceil(coveredRenderPx / scaleArea),
    coveredRenderPx,
    coverageRatio: coveredRenderPx / RENDER_AREA_PX,
    withinBudget: coveredRenderPx <= PLAYER_FIRE_MAX_COVERAGE_PX * scaleArea,
  };
}
