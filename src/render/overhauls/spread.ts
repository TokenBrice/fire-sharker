// Refit v2 — `wpn_spread` (Cyan Shrike) Overhaul visuals (L4d, allocation-free; colours from `frame.colors` only).
//   Choke         — local pilot, focused: the 15° cone edges out to the +20% band (72 px) with a band tick.
//   Breach Cannon — slug streak + ring on every live slug.
//   Kinetic Fan   — twin slipstream streaks behind the wings while a climbing volley is boosted.
//   Wall-Bank     — hot ring on pellets that already banked off a wall (+30%).
//   Blades        — faint ring track at the live (speed-scaled) orbit radius.
//   Flak Puffs    — 16 px smoke puffs fading over their 40 ticks; Flak Curtain — the flak line with burst pips.
// Register layout mirrors `src/sim/systems/weapons/spread.ts` (`SPREAD_REG`, pixel-packed `ticks << 18 | y << 9 | x`).
import type { PlayerShotSlot } from '@sim/state/pools';
import type { PlayerState } from '@sim/state/world';
import { FX_SCALE } from '@sim/constants';
import { overhaulBit } from '../overhaulVisuals';
import { pilotFlies, type OverhaulRenderFrame } from './types';

const BIT_CHOKE = overhaulBit('wu_spread_buckshot_1');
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
const PUFF_LIFE_TICKS = 40;
const PUFF_RADIUS_PX = 16;
const CURTAIN_LIFE_TICKS = 60;
const CURTAIN_PAD_PX = 8;
/** `BREACH_SLUG_CLASS` in the sim handler. */
const SLUG_CLASS = 4;
const CHOKE_HALF_ANGLE = (7.5 * Math.PI) / 180;
const CHOKE_NEAR_PX = 72;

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

function drawPilot(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const { g, scale, colors, alpha, reducedFlash } = frame;
  const mask = p.upgradeMask;
  const regs = p.overhaulRegs;
  const px = lerp(p.prevX, p.x, alpha) / FX_SCALE;
  const py = lerp(p.prevY, p.y, alpha) / FX_SCALE;
  const local = (frame.localPilotMask & (1 << p.pilot)) !== 0;

  if ((mask & BIT_CHOKE) !== 0 && p.focused && local) {
    const dx = Math.sin(CHOKE_HALF_ANGLE) * CHOKE_NEAR_PX;
    const dy = Math.cos(CHOKE_HALF_ANGLE) * CHOKE_NEAR_PX;
    const ny = py - 6;
    g.moveTo((px - 2) * scale, ny * scale).lineTo((px - dx) * scale, (ny - dy) * scale);
    g.moveTo((px + 2) * scale, ny * scale).lineTo((px + dx) * scale, (ny - dy) * scale);
    g.moveTo((px - dx - 3) * scale, (ny - dy) * scale).lineTo((px + dx + 3) * scale, (ny - dy) * scale);
    g.stroke(strokeStyle(colors.sparkSpread!.color, scale, 0.38));
  }

  if ((mask & BIT_KINETIC) !== 0 && regs[REG_CLIMBING] === 1 && !p.focused) {
    for (let side = -1; side <= 1; side += 2) {
      const wx = px + side * 7;
      g.moveTo(wx * scale, (py + 4) * scale).lineTo(wx * scale, (py + 14) * scale);
    }
    g.stroke(strokeStyle(colors.empRing!.color, scale, reducedFlash ? 0.35 : 0.5));
  }

  if ((mask & BIT_BLADES) !== 0 && (regs[REG_BLADE_RADIUS] ?? 0) > 0) {
    g.circle(px * scale, py * scale, (regs[REG_BLADE_RADIUS]! / FX_SCALE) * scale).stroke(strokeStyle(colors.empRing!.color, scale, 0.18));
  }

  if ((mask & BIT_PUFFS) !== 0) {
    for (let i = 0; i < PUFF_COUNT; i++) {
      const v = regs[REG_PUFF0 + i] ?? 0;
      if (v === 0) continue;
      const life = (v >> 18) / PUFF_LIFE_TICKS;
      const x = ((v & 511) + 0.5) * scale;
      const y = (((v >> 9) & 511) + 0.5) * scale;
      const r = PUFF_RADIUS_PX * (1.1 - 0.25 * life) * scale;
      g.circle(x, y, r).fill(fillStyle(colors.sparkSpread!.color, 0.1 + 0.16 * life));
      g.circle(x, y, r).stroke(strokeStyle(colors.empRing!.color, scale, 0.2 + 0.4 * life));
    }
  }

  if ((mask & BIT_CURTAIN) !== 0) {
    const v = regs[REG_CURTAIN] ?? 0;
    if (v !== 0) {
      const life = (v >> 18) / CURTAIN_LIFE_TICKS;
      const y = (((v >> 9) & 511) + 0.5) * scale;
      const x0 = ((v & 511) + 0.5 - CURTAIN_PAD_PX) * scale;
      const x1 = ((regs[REG_CURTAIN_X1] ?? 0) + 0.5 + CURTAIN_PAD_PX) * scale;
      g.moveTo(x0, y).lineTo(x1, y).stroke(strokeStyle(colors.empRing!.color, 2 * scale, 0.2 + 0.45 * life));
      const step = 12 * scale;
      const phase = reducedFlash ? 0 : (frame.vfxTick >> 2) & 1;
      for (let x = x0 + (phase + 0.5) * step * 0.5; x <= x1; x += step) {
        g.circle(x, y, 2 * scale).fill(fillStyle(colors.empRingCore!.color, 0.3 + 0.5 * life));
      }
    }
  }
}

function drawShot(frame: OverhaulRenderFrame, s: Readonly<PlayerShotSlot>, pilotMask: number): void {
  const { g, scale, colors, alpha } = frame;
  const x = lerp(s.prevX, s.x, alpha) / FX_SCALE;
  const y = lerp(s.prevY, s.y, alpha) / FX_SCALE;
  if (s.shotClass === SLUG_CLASS) {
    g.moveTo(x * scale, y * scale).lineTo(x * scale, (y + 16) * scale).stroke(strokeStyle(colors.empRingCore!.color, 3 * scale, 0.7));
    g.circle(x * scale, y * scale, 7 * scale).stroke(strokeStyle(colors.sparkSpread!.color, scale, 0.65));
    return;
  }
  if ((pilotMask & BIT_WALL_BANK) !== 0 && s.ricochetRemaining === 0) {
    g.circle(x * scale, y * scale, 5 * scale).stroke(strokeStyle(colors.sparkHot!.color, scale, 0.6));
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
    if (s.shotClass !== SLUG_CLASS && (s.upgradeMask & BIT_WALL_BANK) === 0) continue;
    drawShot(frame, s, s.upgradeMask);
  }
}
