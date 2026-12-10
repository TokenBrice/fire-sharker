// Overhauls v3 — `wpn_spread` (Cyan Shrike) Overhaul visuals (L4d, allocation-free; colours from `frame.colors` only).
// Everything is a translucent stroke or a faint fill (player-fire opaque coverage stays untouched).
//   Choke         — local pilot, focused: the 10° cone edges out to the +60% band (64 px) with a band tick, and a
//                   dashed fizzle tick at 120 px. Overpressure adds a pressure arc on the band; Breach Cannon a
//                   96 px breach arc.
//   Breach Cannon — heavy slug streak, ring and trailing halo on every live slug.
//   Kinetic Fan   — twin slipstream streaks behind the wings while a climbing volley is boosted; a faint stall ring
//                   under a local plane holding still (its pellets pay −25%).
//   Wall-Bank     — a hot ring per bounce on banked pellets (+50% each).
//   Blades        — the ring track at the live (speed-scaled) orbit radius, brighter with speed.
//   Flak Puffs    — 24 px smoke puffs fading over their 90 ticks; Flak Curtain — the 2 s flak band with burst pips.
// Register layout mirrors `src/sim/systems/weapons/spread.ts` (`SPREAD_REG`, pixel-packed `ticks << 18 | y << 9 | x`).
import type { PlayerShotSlot } from '@sim/state/pools';
import type { PlayerState } from '@sim/state/world';
import { FX_SCALE } from '@sim/constants';
import { overhaulBit } from '../overhaulVisuals';
import { pilotFlies, type OverhaulRenderFrame } from './types';

const BIT_CHOKE = overhaulBit('wu_spread_buckshot_1');
const BIT_OVERPRESSURE = overhaulBit('wu_spread_buckshot_2');
const BIT_BREACH = overhaulBit('wu_spread_buckshot_3');
const BIT_KINETIC = overhaulBit('wu_spread_slipstream_1');
const BIT_WALL_BANK = overhaulBit('wu_spread_slipstream_2');
const BIT_BLADES = overhaulBit('wu_spread_slipstream_3');
const BIT_PUFFS = overhaulBit('wu_spread_flak_2');
const BIT_CURTAIN = overhaulBit('wu_spread_flak_3');

const REG_CLIMBING = 0;
const REG_BLADE_RADIUS = 1;
const REG_PUFF0 = 2;
const PUFF_COUNT = 4;
const REG_CURTAIN = 6;
const REG_CURTAIN_X1 = 7;
const PUFF_LIFE_TICKS = 90;
const PUFF_RADIUS_PX = 24;
const CURTAIN_LIFE_TICKS = 120;
const CURTAIN_PAD_PX = 8;
/** Matches the Flak Curtain `linkWidthFx` (4_096 = 16 px half-width) in `src/content/overhauls/spread.ts`. */
const CURTAIN_HALF_PX = 16;
/** Wall-Bank bounces granted per pellet (`wallBounces`). */
const WALL_BANK_BOUNCES = 2;
/** `BREACH_SLUG_CLASS` in the sim handler. */
const SLUG_CLASS = 4;
const CHOKE_HALF_ANGLE = (5 * Math.PI) / 180;
const CHOKE_NEAR_PX = 64;
const CHOKE_FIZZLE_PX = 120;
const BREACH_RANGE_PX = 96;
const BLADE_MIN_PX = 22;
const BLADE_MAX_PX = 64;

const LINE = { width: 1, color: 0, alpha: 1 };
const FILL = { color: 0, alpha: 1 };

function strokeStyle(color: number, width: number, alpha: number): typeof LINE {
  LINE.color = color;
  LINE.width = width;
  LINE.alpha = alpha;
  return LINE;
}

function fillStyle(color: number, alpha: number): typeof FILL {
  FILL.color = color;
  FILL.alpha = alpha;
  return FILL;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Focus-family cues for a local, focused pilot: the choked cone, band ticks and the Overpressure / Breach arcs. */
function drawChoke(frame: OverhaulRenderFrame, px: number, py: number, mask: number): void {
  const { g, scale, colors } = frame;
  const s = Math.sin(CHOKE_HALF_ANGLE);
  const c = Math.cos(CHOKE_HALF_ANGLE);
  const ny = py - 6;
  const dx = s * CHOKE_NEAR_PX;
  const dy = c * CHOKE_NEAR_PX;
  g.moveTo((px - 2) * scale, ny * scale).lineTo((px - dx) * scale, (ny - dy) * scale);
  g.moveTo((px + 2) * scale, ny * scale).lineTo((px + dx) * scale, (ny - dy) * scale);
  g.moveTo((px - dx - 4) * scale, (ny - dy) * scale).lineTo((px + dx + 4) * scale, (ny - dy) * scale);
  g.stroke(strokeStyle(colors.sparkSpread!.color, scale, 0.4));
  // Fizzle: two short dashes where the focused pellets die.
  const fx = s * CHOKE_FIZZLE_PX;
  const fy = ny - c * CHOKE_FIZZLE_PX;
  g.moveTo((px - fx - 3) * scale, fy * scale).lineTo((px - fx + 1) * scale, fy * scale);
  g.moveTo((px + fx - 1) * scale, fy * scale).lineTo((px + fx + 3) * scale, fy * scale);
  g.stroke(strokeStyle(colors.empRing!.color, scale, 0.3));
  if ((mask & BIT_OVERPRESSURE) !== 0) {
    g.arc(px * scale, ny * scale, CHOKE_NEAR_PX * scale, -Math.PI / 2 - 0.35, -Math.PI / 2 + 0.35).stroke(strokeStyle(colors.sparkHot!.color, scale, 0.32));
  }
  if ((mask & BIT_BREACH) !== 0) {
    g.arc(px * scale, ny * scale, BREACH_RANGE_PX * scale, -Math.PI / 2 - 0.3, -Math.PI / 2 + 0.3).stroke(strokeStyle(colors.empRingCore!.color, 2 * scale, 0.3));
  }
}

function drawPilot(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const { g, scale, colors, alpha, reducedFlash } = frame;
  const mask = p.upgradeMask;
  const regs = p.overhaulRegs;
  const px = lerp(p.prevX, p.x, alpha) / FX_SCALE;
  const py = lerp(p.prevY, p.y, alpha) / FX_SCALE;
  const local = (frame.localPilotMask & (1 << p.pilot)) !== 0;

  if ((mask & BIT_CHOKE) !== 0 && p.focused && local) drawChoke(frame, px, py, mask);

  if ((mask & BIT_KINETIC) !== 0) {
    if (regs[REG_CLIMBING] === 1 && !p.focused) {
      for (let side = -1; side <= 1; side += 2) {
        const wx = px + side * 7;
        g.moveTo(wx * scale, (py + 4) * scale).lineTo(wx * scale, (py + 18) * scale);
      }
      g.stroke(strokeStyle(colors.empRing!.color, scale, reducedFlash ? 0.35 : 0.55));
    } else if (local && p.stillTicks > 0) {
      g.circle(px * scale, py * scale, 13 * scale).stroke(strokeStyle(colors.empRing!.color, scale, 0.16));
    }
  }

  if ((mask & BIT_BLADES) !== 0 && (regs[REG_BLADE_RADIUS] ?? 0) > 0) {
    const r = regs[REG_BLADE_RADIUS]! / FX_SCALE;
    const speed = Math.min(1, Math.max(0, (r - BLADE_MIN_PX) / (BLADE_MAX_PX - BLADE_MIN_PX)));
    g.circle(px * scale, py * scale, r * scale).stroke(strokeStyle(colors.empRing!.color, scale, 0.16 + 0.24 * speed));
  }

  if ((mask & BIT_PUFFS) !== 0) {
    for (let i = 0; i < PUFF_COUNT; i++) {
      const v = regs[REG_PUFF0 + i] ?? 0;
      if (v === 0) continue;
      const life = Math.min(1, (v >> 18) / PUFF_LIFE_TICKS);
      const x = ((v & 511) + 0.5) * scale;
      const y = (((v >> 9) & 511) + 0.5) * scale;
      const r = PUFF_RADIUS_PX * (1.05 - 0.2 * life) * scale;
      g.circle(x, y, r).fill(fillStyle(colors.sparkSpread!.color, 0.06 + 0.12 * life));
      g.circle(x, y, r).stroke(strokeStyle(colors.empRing!.color, scale, 0.18 + 0.32 * life));
    }
  }

  if ((mask & BIT_CURTAIN) !== 0) {
    const v = regs[REG_CURTAIN] ?? 0;
    if (v !== 0) {
      const life = Math.min(1, (v >> 18) / CURTAIN_LIFE_TICKS);
      const y = (((v >> 9) & 511) + 0.5) * scale;
      const x0 = ((v & 511) + 0.5 - CURTAIN_PAD_PX) * scale;
      const x1 = ((regs[REG_CURTAIN_X1] ?? 0) + 0.5 + CURTAIN_PAD_PX) * scale;
      const half = CURTAIN_HALF_PX * scale;
      g.rect(x0, y - half, x1 - x0, 2 * half).fill(fillStyle(colors.sparkSpread!.color, 0.05 + 0.08 * life));
      g.moveTo(x0, y).lineTo(x1, y).stroke(strokeStyle(colors.empRing!.color, 2 * scale, 0.2 + 0.4 * life));
      const step = 12 * scale;
      const phase = reducedFlash ? 0 : (frame.vfxTick >> 2) & 1;
      for (let x = x0 + (phase + 0.5) * step * 0.5; x <= x1; x += step) {
        g.circle(x, y, 2 * scale).fill(fillStyle(colors.empRingCore!.color, 0.25 + 0.45 * life));
      }
    }
  }
}

function drawShot(frame: OverhaulRenderFrame, s: Readonly<PlayerShotSlot>, pilotMask: number): void {
  const { g, scale, colors, alpha } = frame;
  const x = lerp(s.prevX, s.x, alpha) / FX_SCALE;
  const y = lerp(s.prevY, s.y, alpha) / FX_SCALE;
  if (s.shotClass === SLUG_CLASS) {
    g.moveTo(x * scale, y * scale).lineTo(x * scale, (y + 22) * scale).stroke(strokeStyle(colors.empRingCore!.color, 4 * scale, 0.7));
    g.circle(x * scale, y * scale, 8 * scale).stroke(strokeStyle(colors.sparkSpread!.color, scale, 0.65));
    g.circle(x * scale, y * scale, 12 * scale).stroke(strokeStyle(colors.sparkHot!.color, scale, 0.3));
    return;
  }
  if ((pilotMask & BIT_WALL_BANK) !== 0) {
    const banked = WALL_BANK_BOUNCES - s.ricochetRemaining;
    for (let i = 0; i < banked; i++) {
      g.circle(x * scale, y * scale, (5 + 3 * i) * scale).stroke(strokeStyle(colors.sparkHot!.color, scale, 0.6 - 0.15 * i));
    }
  }
}

export function drawSpreadOverhauls(frame: OverhaulRenderFrame): void {
  const players = frame.world.players;
  let shotMask = 0;
  for (const p of players) {
    if (!pilotFlies(p, 'wpn_spread') || p.upgradeMask === 0) continue;
    shotMask |= 1 << p.pilot;
    drawPilot(frame, p);
  }
  if (shotMask === 0) return;
  for (const s of frame.world.pools.playerShots) {
    if (!s.active || s.weaponId !== 'wpn_spread' || (shotMask & (1 << s.pilot)) === 0) continue;
    if (s.genDepth !== 0 || s.shotBehavior !== 0 || s.isShrapnel || s.isInterceptor) continue;
    if (s.shotClass !== SLUG_CLASS && ((s.upgradeMask & BIT_WALL_BANK) === 0 || s.ricochetRemaining >= WALL_BANK_BOUNCES)) continue;
    drawShot(frame, s, s.upgradeMask);
  }
}
