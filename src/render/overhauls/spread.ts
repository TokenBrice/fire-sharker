// Overhauls v4 — `wpn_spread` (Cyan Shrike) Overhaul visuals (L4d, allocation-free; colours from `frame.colors` only).
// Everything is a translucent stroke or a faint fill (player-fire opaque coverage stays untouched).
//   Choke         — local pilot, focused: the 10° cone edges out to the +60% band (64 px) with a band tick, and a
//                   dashed fizzle tick at 120 px. Overpressure and Breach Cannon share one 96 px arc.
//   Breach Cannon — heavy slug streak, ring and trailing halo on every live slug.
//   Kinetic Fan   — twin slipstream streaks behind the wings while a climbing volley is boosted (v4: no still cost,
//                   so no stall ring).
//   Wall-Bank     — a hot ring per bounce on banked pellets (+50% each).
//   Blades        — the ring track at the live (speed-scaled) orbit radius, brighter with speed.
//   Flak Puffs    — 30 px smoke puffs fading over their 90 ticks; Flak Curtain — the 2 s flak band with burst pips
//                   (planted where pellets cross 192 px; the pellets fly on and draw as plain pellets).
// Register layout mirrors `src/sim/systems/weapons/spread.ts` (`SPREAD_REG`, pixel-packed `ticks << 18 | y << 9 | x`;
// puffs 5–6 occupy regs 6–7 without Curtain, or reg 0 above bit 0 and reg 1 with Curtain).
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { enemyIntangible, type PlayerShotSlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import { FX_SCALE, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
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
const PUFF_COUNT = 6;
const REG_CURTAIN = 6;
const REG_CURTAIN_X1 = 7;
const PUFF_LIFE_TICKS = WEAPON_UPGRADES.wu_spread_flak_2.params.anchorTicks!;
const PUFF_RADIUS_PX = WEAPON_UPGRADES.wu_spread_flak_2.params.anchorRadiusFx! / FX_SCALE;
const CURTAIN_LIFE_TICKS = WEAPON_UPGRADES.wu_spread_flak_3.params.durationTicks!;
const CURTAIN_PAD_PX = 8;
const CURTAIN_HALF_PX = WEAPON_UPGRADES.wu_spread_flak_3.params.linkWidthFx! / FX_SCALE;
const WALL_BANK_BOUNCES = WEAPON_UPGRADES.wu_spread_slipstream_2.params.wallBounces!;
/** `BREACH_SLUG_CLASS` in the sim handler. */
const SLUG_CLASS = 4;
const CHOKE = WEAPON_UPGRADES.wu_spread_buckshot_1.params;
const CHOKE_HALF_ANGLE = (CHOKE.coneAng! * Math.PI) / 1024;
const CHOKE_NEAR_PX = CHOKE.nearRangeFx! / FX_SCALE;
const CHOKE_FIZZLE_PX = CHOKE.rangeFx! / FX_SCALE;
const OVERPRESSURE_RANGE_PX = WEAPON_UPGRADES.wu_spread_buckshot_2.params.closeRangeFx! / FX_SCALE;
const BREACH_RANGE_PX = WEAPON_UPGRADES.wu_spread_buckshot_3.params.closeRangeFx! / FX_SCALE;
const CHOKE_RANGE_FX = CHOKE.rangeFx ?? 30_720;
const BLADE_MIN_PX = WEAPON_UPGRADES.wu_spread_slipstream_3.params.orbitRadiusFx! / FX_SCALE;
const BLADE_MAX_PX = WEAPON_UPGRADES.wu_spread_slipstream_3.params.orbitRadiusMaxFx! / FX_SCALE;
/** Mirrors `BLADE_LEAD_FX` (6_144 Fx = 24 px) in `src/sim/systems/weapons/spread.ts`. */
const BLADE_LEAD_PX = 24;
const SHRIKE_FULL_SPEED_FX = Math.max(1, WEAPON_PLANES.wpn_spread.moveSpeedFx);

/** Allocation-free mirror of sim `focusedForm` proximity check (D-077 conditional Choke). */
function hasChokeTarget(world: Readonly<WorldState>, p: Readonly<PlayerState>): boolean {
  const originX = p.echoTicks > 0 ? p.echoX : p.x;
  const originY = p.echoTicks > 0 ? p.echoY : p.y;
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.leadInTicks !== 0 || enemyIntangible(e)) continue;
    if (e.bossPartId === null && !e.shutterOpen) continue;
    if (e.x < 0 || e.x > PLAYFIELD_W_FX || e.y < 0 || e.y > PLAYFIELD_H_FX) continue;
    const dx = e.x - originX;
    const dy = e.y - originY;
    const lim = CHOKE_RANGE_FX + e.radiusFx;
    if (dx * dx + dy * dy <= lim * lim) return true;
  }
  return false;
}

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
  // Start the strokes at the nose, but measure ranges from the volley origin at the pilot's centre.
  const ny = py - 6;
  const dx = s * CHOKE_NEAR_PX;
  const bandY = py - c * CHOKE_NEAR_PX;
  g.moveTo((px - 2) * scale, ny * scale).lineTo((px - dx) * scale, bandY * scale);
  g.moveTo((px + 2) * scale, ny * scale).lineTo((px + dx) * scale, bandY * scale);
  g.moveTo((px - dx - 4) * scale, bandY * scale).lineTo((px + dx + 4) * scale, bandY * scale);
  g.stroke(strokeStyle(colors.sparkSpread!.color, scale, 0.4));
  // Fizzle: two short dashes where the focused pellets die.
  const fx = s * CHOKE_FIZZLE_PX;
  const fy = py - c * CHOKE_FIZZLE_PX;
  g.moveTo((px - fx - 3) * scale, fy * scale).lineTo((px - fx + 1) * scale, fy * scale);
  g.moveTo((px + fx - 1) * scale, fy * scale).lineTo((px + fx + 3) * scale, fy * scale);
  g.stroke(strokeStyle(colors.empRing!.color, scale, 0.3));
  const breach = (mask & BIT_BREACH) !== 0;
  if ((mask & BIT_OVERPRESSURE) !== 0 && (!breach || OVERPRESSURE_RANGE_PX !== BREACH_RANGE_PX)) {
    g.arc(px * scale, py * scale, OVERPRESSURE_RANGE_PX * scale, -Math.PI / 2 - 0.35, -Math.PI / 2 + 0.35).stroke(strokeStyle(colors.sparkHot!.color, scale, 0.32));
  }
  if (breach) {
    g.arc(px * scale, py * scale, BREACH_RANGE_PX * scale, -Math.PI / 2 - 0.3, -Math.PI / 2 + 0.3).stroke(strokeStyle(colors.empRingCore!.color, 2 * scale, 0.3));
  }
}

function drawPilot(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const { g, scale, colors, alpha, reducedFlash } = frame;
  const mask = p.upgradeMask;
  const regs = p.overhaulRegs;
  const px = lerp(p.prevX, p.x, alpha) / FX_SCALE;
  const py = lerp(p.prevY, p.y, alpha) / FX_SCALE;
  const local = (frame.localPilotMask & (1 << p.pilot)) !== 0;

  if ((mask & BIT_CHOKE) !== 0 && p.focused && local && hasChokeTarget(frame.world, p)) {
    const cx = p.echoTicks > 0 ? p.echoX / FX_SCALE : px;
    const cy = p.echoTicks > 0 ? p.echoY / FX_SCALE : py;
    drawChoke(frame, cx, cy, mask);
  }

  if ((mask & BIT_KINETIC) !== 0 && ((regs[REG_CLIMBING] ?? 0) & 1) === 1 && !p.focused) {
    for (let side = -1; side <= 1; side += 2) {
      const wx = px + side * 7;
      g.moveTo(wx * scale, (py + 4) * scale).lineTo(wx * scale, (py + 18) * scale);
    }
    g.stroke(strokeStyle(colors.empRing!.color, scale, reducedFlash ? 0.35 : 0.55));
  }

  if ((mask & BIT_BLADES) !== 0 && (regs[REG_BLADE_RADIUS] ?? 0) > 0) {
    const r = regs[REG_BLADE_RADIUS]! / FX_SCALE;
    const speed = Math.min(1, Math.max(0, (r - BLADE_MIN_PX) / (BLADE_MAX_PX - BLADE_MIN_PX)));
    const vx = p.x - p.prevX;
    const vy = p.y - p.prevY;
    const len = Math.hypot(vx, vy);
    const moveFrac = Math.min(1, len / SHRIKE_FULL_SPEED_FX);
    const lead = len > 0 ? (BLADE_LEAD_PX * moveFrac) / len : 0;
    const cx = px + vx * lead;
    const cy = py + vy * lead;
    g.circle(cx * scale, cy * scale, r * scale).stroke(strokeStyle(colors.empRing!.color, scale, 0.16 + 0.24 * speed));
  }

  if ((mask & BIT_PUFFS) !== 0) {
    const curtain = (mask & BIT_CURTAIN) !== 0;
    for (let i = 0; i < PUFF_COUNT; i++) {
      const slot = curtain && i >= 4 ? i - 4 : REG_PUFF0 + i;
      const raw = regs[slot] ?? 0;
      const v = slot === REG_CLIMBING ? raw >>> 1 : raw;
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
    const speed = Math.hypot(s.vx, s.vy);
    const tx = speed > 0 ? (-s.vx / speed) * 22 : 0;
    const ty = speed > 0 ? (-s.vy / speed) * 22 : 22;
    g.moveTo(x * scale, y * scale).lineTo((x + tx) * scale, (y + ty) * scale).stroke(strokeStyle(colors.empRingCore!.color, 4 * scale, 0.7));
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
