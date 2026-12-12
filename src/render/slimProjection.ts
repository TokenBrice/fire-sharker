import type { Sprite } from 'pixi.js';
import { RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';

/** Additional portrait raster rows separate world positions without changing
 * either pilot's simulation coordinates. Round to pairs of device texels. */
export function slimRasterHeight(width: number, height: number): number {
  if (width <= 0 || height <= 0) return RENDER_H;
  const rows = Math.round(height * (RENDER_W / RENDER_SCALE) / width);
  return Math.max(RENDER_H, Math.min(2 * RENDER_H, rows * RENDER_SCALE));
}

/** Counter the camera's vertical scale around an actor's origin. All parts
 * of a banked aircraft (pods, prop, flash, outline) use the same origin.
 * Rotated sprites require correcting both basis vectors in screen space. */
export function fitActor(s: Sprite, yScale: number, anchorY: number): void {
  if (yScale === 1) return;
  s.y = anchorY + (s.y - anchorY) / yScale;
  const r = s.rotation;
  if (!r) {
    s.scale.y /= yScale;
    return;
  }
  const cos = Math.cos(r), sin = Math.sin(r);
  s.scale.x *= Math.hypot(cos, sin / yScale);
  s.scale.y *= Math.hypot(sin, cos / yScale);
  s.skew.set(r - Math.atan2(sin, cos / yScale), Math.atan2(sin / yScale, cos) - r);
}
