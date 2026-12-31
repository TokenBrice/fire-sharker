// Refit v2 — shared status cues drawn by the renderer for every weapon (allocation-free: hoisted style objects).
//   JAM:  sparking-muzzle cue under a jammed enemy (`enemyJammedAt`).
//   MARK: volt reticle on enemies marked by a local pilot (`enemyMarkedByAt`).
//   SLOW: faint cool underlay below a slowed enemy bullet (top of L5, under the unchanged L6 bullet sprite).
import type { Graphics } from 'pixi.js';
import { RUNTIME_COLORS } from '../vfx/runtimeColors';

const JAM_STROKE = { width: 1, color: RUNTIME_COLORS.jamSpark.color, alpha: 1 };
const JAM_FILL = { color: RUNTIME_COLORS.jamSparkHot.color, alpha: 1 };
const MARK_STROKE = { width: 1, color: RUNTIME_COLORS.markReticle.color, alpha: 1 };
const SLOW_FILL = { color: RUNTIME_COLORS.slowedBulletUnderlay.color, alpha: 0.22 };

/** 4 short zig-zag sparks crackling off the muzzle side (below the hull) of a jammed enemy. */
export function drawJamSparks(
  g: Graphics,
  rx: number,
  ry: number,
  radiusPx: number,
  scale: number,
  tick: number,
  uid: number,
  reducedFlash: boolean,
): void {
  const my = ry + radiusPx * 0.6 * scale;
  const arm = 3 * scale;
  JAM_STROKE.width = scale;
  JAM_STROKE.alpha = reducedFlash ? 0.6 : 0.55 + 0.4 * (((tick + uid) >> 1) & 1);
  for (let k = 0; k < 4; k++) {
    const phase = (tick + uid * 5 + k * 3) & 7;
    if (!reducedFlash && phase > 5) continue;
    const ox = (k - 1.5) * radiusPx * 0.45 * scale;
    const x0 = rx + ox;
    const y0 = my + (phase & 1) * scale;
    g.moveTo(x0, y0)
      .lineTo(x0 + ((k & 1) === 0 ? arm : -arm), y0 + arm)
      .lineTo(x0, y0 + 2 * arm);
  }
  g.stroke(JAM_STROKE);
  JAM_FILL.alpha = JAM_STROKE.alpha;
  g.rect(rx - scale, my - scale, 2 * scale, 2 * scale).fill(JAM_FILL);
}

/** Volt reticle: four corner ticks + centre pip; rotates slowly unless motion is reduced. */
export function drawMarkReticle(g: Graphics, rx: number, ry: number, radiusPx: number, scale: number, tick: number, reducedMotion: boolean): void {
  const r = (Math.max(7, Math.min(26, radiusPx)) + 4) * scale;
  const len = 4 * scale;
  const rot = reducedMotion ? 0 : (tick * 0.05) % (Math.PI * 2);
  MARK_STROKE.width = scale;
  MARK_STROKE.alpha = 0.85;
  for (let k = 0; k < 4; k++) {
    const ang = rot + k * (Math.PI / 2) + Math.PI / 4;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    g.moveTo(rx + ca * r, ry + sa * r).lineTo(rx + ca * (r - len), ry + sa * (r - len));
  }
  g.stroke(MARK_STROKE);
  g.circle(rx, ry, r).stroke(MARK_STROKE);
}

/** Faint cool disc under a slowed bullet (the bullet sprite itself keeps its L6 styling). */
export function drawSlowedBulletUnderlay(g: Graphics, rx: number, ry: number, radiusPx: number, scale: number): void {
  g.circle(rx, ry, (radiusPx + 2) * scale).fill(SLOW_FILL);
}
