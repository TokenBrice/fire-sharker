// Refit v2 Active / Tactical Module visuals, drawn once per frame by the renderer (allocation-free: hoisted styles).
//   Phantom Echo  — translucent cyan hologram of the pilot's plane at the echo point (steady under reduced flash)
//                   plus a faint dashed tether back to the plane.
//   Stasis Field  — thin ring + very faint fill on the pilot while the bubble is live. It sits on L5, under the L6
//                   bullet sprites, so bullets inside stay fully readable (D-044 / D-048).
//   Hijack Tether — a short tether beam from the plane while the captured craft swings into its slot, the craft's own
//                   sprite tinted with the pilot's livery, and a speed streak under the ram.
// The graphics cues draw into `frame.g` (L5); sprites go through `frame.placePlane` / `placeEnemy` (L3 module sub-layer).
import type { Graphics, Sprite } from 'pixi.js';
import { FX_SCALE, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import type { PlayerState, WorldState } from '@sim/state/world';
import { RUNTIME_COLORS } from './vfx';

export interface ModuleFxFrame {
  world: Readonly<WorldState>;
  alpha: number;
  vfxTick: number;
  /** L5 module graphics (already cleared by the renderer). */
  g: Graphics;
  scale: number;
  reducedFlash: boolean;
  reducedMotion: boolean;
  /** Places pilot `p`'s unbanked hull at playfield px (`x`, `y`) in the L3 module layer (null when unavailable). */
  placePlane: (p: Readonly<PlayerState>, x: number, y: number) => Sprite | null;
  /** Places enemy `enemyId`'s sprite facing `rotation` (authored facing down) in the L3 module layer. */
  placeEnemy: (enemyId: string, x: number, y: number, rotation: number) => Sprite | null;
}

const ECHO_TETHER_STROKE = { width: 1, color: RUNTIME_COLORS.echoTether.color, alpha: 0.28 };
const STASIS_RING_STROKE = { width: 1, color: RUNTIME_COLORS.stasisRing.color, alpha: 0.7 };
const STASIS_FILL = { color: RUNTIME_COLORS.stasisRing.color, alpha: 0.07 };
const HIJACK_STROKE = { width: 2, color: RUNTIME_COLORS.hijackTether.color, alpha: 0.8 };
const RAM_STROKE = { width: 2, color: RUNTIME_COLORS.hijackTether.color, alpha: 0.45 };
/** The capture tether shows for the wingman's first 14 escort ticks. */
const HIJACK_TETHER_TICKS = 14;
const ECHO_ALPHA = 0.4;
const ECHO_DASH_PX = 4;

function lerpPx(prev: number, cur: number, alpha: number): number {
  return (prev + (cur - prev) * alpha) / FX_SCALE;
}

/** Faint dashed line from (x0, y0) to (x1, y1) in device px. */
function dashedLine(g: Graphics, x0: number, y0: number, x1: number, y1: number, dash: number): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const ux = dx / len;
  const uy = dy / len;
  for (let d = 0; d < len; d += dash * 2) {
    const e = Math.min(len, d + dash);
    g.moveTo(x0 + ux * d, y0 + uy * d).lineTo(x0 + ux * e, y0 + uy * e);
  }
}

function drawEcho(f: ModuleFxFrame, p: Readonly<PlayerState>, px: number, py: number): void {
  const s = f.scale;
  const ex = p.echoX / FX_SCALE;
  const ey = p.echoY / FX_SCALE;
  ECHO_TETHER_STROKE.width = s;
  dashedLine(f.g, px * s, py * s, ex * s, ey * s, ECHO_DASH_PX * s);
  f.g.stroke(ECHO_TETHER_STROKE);
  const holo = f.placePlane(p, ex, ey);
  if (holo === null) return;
  holo.tint = RUNTIME_COLORS.echoHologram.color;
  // A slow scanline flicker reads as a hologram; reduced flash keeps it steady.
  const flicker = f.reducedFlash ? 0 : ((f.vfxTick >> 3) & 1) * 0.08;
  // Fade over the last 30 ticks so its end is readable.
  holo.alpha = (ECHO_ALPHA - flicker) * Math.min(1, p.echoTicks / 30);
}

function drawStasis(f: ModuleFxFrame, px: number, py: number): void {
  const s = f.scale;
  const r = (SYSTEM_MODULE_PARAMS.stasisRadiusFx / FX_SCALE) * s;
  f.g.circle(px * s, py * s, r).fill(STASIS_FILL);
  STASIS_RING_STROKE.width = s;
  STASIS_RING_STROKE.alpha = f.reducedFlash ? 0.6 : 0.55 + 0.15 * (((f.vfxTick >> 2) & 3) === 0 ? 1 : 0);
  f.g.circle(px * s, py * s, r).stroke(STASIS_RING_STROKE);
}

function drawWingman(f: ModuleFxFrame, p: Readonly<PlayerState>, px: number, py: number): void {
  const s = f.scale;
  const prm = SYSTEM_MODULE_PARAMS;
  let wx = p.wingmanX / FX_SCALE;
  let wy = p.wingmanY / FX_SCALE;
  if (p.wingmanPhase === 0) {
    // The escort slot follows the plane: carry the plane's own interpolation offset.
    wx += px - p.x / FX_SCALE;
    wy += py - p.y / FX_SCALE;
    if (p.wingmanTicks > prm.hijackEscortTicks - HIJACK_TETHER_TICKS) {
      HIJACK_STROKE.width = 2 * s;
      HIJACK_STROKE.alpha = f.reducedFlash ? 0.55 : 0.8;
      f.g.moveTo(px * s, py * s).lineTo(wx * s, wy * s).stroke(HIJACK_STROKE);
    }
  } else {
    // Ram: back-interpolate the straight climb and trail a short speed streak.
    wy += (prm.hijackRamSpeedFx / FX_SCALE) * (1 - f.alpha);
    if (!f.reducedMotion) {
      RAM_STROKE.width = 2 * s;
      f.g.moveTo(wx * s, (wy + 6) * s).lineTo(wx * s, (wy + 22) * s).stroke(RAM_STROKE);
    }
  }
  // Captured craft fly with the pilot, nose up.
  const sp = f.placeEnemy(p.wingmanEnemyId, wx, wy, Math.PI);
  if (sp === null) return;
  sp.tint = p.pilot === 0 ? RUNTIME_COLORS.wingmanLiveryP1.color : RUNTIME_COLORS.wingmanLiveryP2.color;
}

/** Draws every live Phantom Echo, Stasis bubble and Hijack wingman. */
export function drawModuleFx(f: ModuleFxFrame): void {
  for (const p of f.world.players) {
    if (!p.active) continue;
    const alive = p.status === 'Alive';
    const px = lerpPx(p.prevX, p.x, f.alpha);
    const py = lerpPx(p.prevY, p.y, f.alpha);
    if (alive && p.stasisActive) drawStasis(f, px, py);
    if (alive && p.echoTicks > 0) drawEcho(f, p, px, py);
    if (p.wingmanActive && p.wingmanEnemyId !== '') drawWingman(f, p, px, py);
  }
}
