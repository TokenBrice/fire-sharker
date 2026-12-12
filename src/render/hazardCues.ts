import { GraphicsPath, type Graphics } from 'pixi.js';
import { RENDER_SCALE as S } from '@content/display';
import { FX_SCALE } from '@sim/constants';
import type { HazardSlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { ENEMY_BULLET, V04_PRESENTATION as COLORS } from './palette';

// All paths are in backbuffer pixels. Trace the same path twice so the dark keyline
// separates the hot edges from bright decks, Torch waves and Fire Shark ribbons.
function outlined(g: Graphics, path: GraphicsPath, width: number, color: number, ink: number): void {
  g.path(path).stroke({ width: (width + 1.5) * S, color: ink, alpha: 0.88, cap: 'square' });
  g.path(path).stroke({ width: width * S, color, alpha: 0.96 });
}

/** Use the live beam's snapped axis and body radius, without the pilot's collision allowance. */
export function drawBeamEdges(g: Graphics, x0: number, y0: number, x1: number, y1: number, radius: number): void {
  const length = Math.hypot(x1 - x0, y1 - y0);
  if (length === 0) return;
  const dx = (x1 - x0) / length;
  const dy = (y1 - y0) / length;
  const path = new GraphicsPath();
  const count = Math.max(1, Math.round(length / (16 * S)));
  const halfDash = Math.min(2.5 * S, length / 2);
  for (let i = 0; i < count; i++) {
    const along = (i + 0.5) * length / count;
    for (let side = -1; side <= 1; side += 2) {
      const x = x0 + dx * along - side * dy * radius;
      const y = y0 + dy * along + side * dx * radius;
      path.moveTo(x - dx * halfDash, y - dy * halfDash).lineTo(x + dx * halfDash, y + dy * halfDash);
    }
  }
  outlined(g, path, 1, ENEMY_BULLET.telegraph, ENEMY_BULLET.outline);
}

function brokenSide(path: GraphicsPath, x: number, y: number, w: number, h: number): void {
  const n = Math.max(1, Math.round((w + h) / (12 * S)));
  for (let i = 0; i < n; i++) {
    const a = (i + 0.2) / n;
    const b = (i + 0.8) / n;
    path.moveTo(x + a * w, y + a * h).lineTo(x + b * w, y + b * h);
  }
}

function fragments(g: Graphics, x: number, y: number, r: number, t: number, reducedMotion: boolean): void {
  // Stagger the chips between the eight real mortar orbs. No intact ring after impact.
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * Math.PI / 4;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const drift = (reducedMotion ? 2 : 2 + t * (i % 2 ? 9 : 13)) * S;
    const px = x + (r + drift) * dx;
    const py = y + (r + drift) * dy;
    const half = (2.5 - t * 1.5) * S;
    g.moveTo(px - dy * half, py + dx * half).lineTo(px + dy * half, py - dx * half);
  }
  g.stroke({ width: S, color: COLORS.mortarCore, alpha: 0.68 * (1 - t) });
}

const TO_PX = S / FX_SCALE;

/** Mortar is live only on the collision tick. Slag remains live right up to removal. */
export function drawDamageZone(g: Graphics, h: Readonly<HazardSlot>, pulse: number, reducedMotion: boolean): void {
  const x = Math.round(h.x * TO_PX);
  const y = Math.round(h.y * TO_PX);
  const r = h.radiusFx * TO_PX;
  const mortar = h.kind === 'mortar_zone';
  const warning = h.telegraphTicks > 0;
  if (mortar && !warning && (h.tickInterval <= 0 || h.remainingTicks !== h.tickInterval)) {
    if (h.tickInterval > 0) fragments(g, x, y, r, 1 - h.remainingTicks / h.tickInterval, reducedMotion);
    return;
  }

  const edge = new GraphicsPath();
  if (!mortar && h.shape === 'rect') {
    const hw = h.halfWFx * TO_PX;
    const hh = h.halfHFx * TO_PX;
    g.rect(x - hw, y - hh, hw * 2, hh * 2).fill({
      color: warning ? COLORS.slagWarning : COLORS.slagGlow, alpha: warning ? 0.1 : 0.24,
    });
    if (warning) {
      brokenSide(edge, x - hw, y - hh, hw * 2, 0);
      brokenSide(edge, x - hw, y + hh, hw * 2, 0);
      brokenSide(edge, x - hw, y - hh, 0, hh * 2);
      brokenSide(edge, x + hw, y - hh, 0, hh * 2);
    } else {
      g.rect(x - hw * 0.55, y - hh, hw * 1.1, hh * 2).fill({ color: COLORS.slagHot, alpha: 0.14 + 0.08 * pulse });
      edge.rect(x - hw, y - hh, hw * 2, hh * 2);
    }
  } else {
    g.circle(x, y, r).fill({ color: mortar ? COLORS.mortarFill : COLORS.slagGlow, alpha: warning ? 0.08 : 0.22 });
    if (warning) {
      const step = Math.PI / 6;
      for (let i = 0; i < 12; i++) {
        const a = i * step;
        edge.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r).arc(x, y, r, a, a + 0.6 * step);
      }
      if (mortar) {
        // Keep the shrinking sight inside the broken perimeter, including the first warning tick.
        const fraction = Math.min(1, h.telegraphTicks / Math.max(1, h.maxTicks));
        g.circle(x, y, Math.max(3 * S, (r - 4 * S) * fraction)).stroke({ width: S, color: COLORS.mortarCore, alpha: 0.85 });
        g.circle(x, y, 2 * S).fill({ color: COLORS.mortarCore, alpha: 0.9 });
      }
    } else {
      edge.circle(x, y, r);
    }
  }
  outlined(g, edge, warning ? 1 : 2, mortar ? COLORS.mortarRing : COLORS.slagWarning, COLORS.cautionDark);
}

/** Slag slots are freed immediately. Remember only the live troughs, keyed by uid
 * so reuse of a slot or additional draws between ticks never restarts the debris. */
export class SlagFragments {
  private readonly lanes = new Map<number, { x: number; y: number; hw: number; hh: number; lastLive: number }>();

  clear(): void {
    this.lanes.clear();
  }

  observe(world: Readonly<WorldState>): void {
    for (const [id, lane] of this.lanes) {
      if (world.tick < lane.lastLive || world.tick - lane.lastLive >= 10) this.lanes.delete(id);
    }
    for (const h of world.pools.hazards) {
      if (!h.active || h.kind !== 'slag_pool' || h.shape !== 'rect' || h.telegraphTicks > 0) continue;
      const lane = this.lanes.get(h.uid);
      if (lane) lane.lastLive = world.tick;
      else this.lanes.set(h.uid, {
        x: h.x * TO_PX, y: h.y * TO_PX, hw: h.halfWFx * TO_PX, hh: h.halfHFx * TO_PX, lastLive: world.tick,
      });
    }
  }

  draw(g: Graphics, tick: number, reducedMotion: boolean): void {
    for (const lane of this.lanes.values()) {
      const t = (tick - lane.lastLive) / 10;
      if (t <= 0 || t >= 1) continue;
      for (let i = 0; i < 8; i++) {
        const dy = lane.hh * ((i + 0.5) / 4 - 1);
        const drift = (reducedMotion ? 2 : 2 + t * (i % 2 ? 6 : 10)) * S;
        const span = (1 - t) * S * 3;
        const dx = lane.hw + drift;
        g.moveTo(lane.x - dx, lane.y + dy - span).lineTo(lane.x - dx, lane.y + dy + span)
          .moveTo(lane.x + dx, lane.y - dy - span).lineTo(lane.x + dx, lane.y - dy + span);
      }
      g.stroke({ width: S, color: COLORS.slagHot, alpha: 0.65 * (1 - t) });
    }
  }
}
