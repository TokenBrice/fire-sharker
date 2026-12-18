// Overhauls v4 — `wpn_flamer` (MK-I Fire Shark) Overhaul visuals on L4d (allocation-free: hoisted style objects).
//   DRAGON: fused-core chevron while focused; Dragon Lance 120 px close-band brackets; Dragon Breath charge / recharge
//           arc (local; unfocused it stays as a dim paused arc, since releasing Focus pauses the charge) and the
//           furnace wall.
//   HYDRA:  counter-sweep chevrons that lean with the strafe; Wide Wings burning trail ribbons (register ring); Fire-Ring
//           Whirls fireball tails that thicken into a heavy wake while the plane moves.
//   NOVA:   White-Hot halo, countdown arc (local, 6 s or Solar Flare's 8–12 s) and flame glints; Solar Flare pull ring, rays
//           and the ember on partner shots that crossed the sun (+50%).
// Every cue is a thin stroke or a translucent fill: player-fire opaque coverage is unchanged.
// Planted anchors and orbiters themselves are drawn by the renderer's generic N2 / N3 layers.
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { GAUGE_FULL } from '@sim/constants';
import type { PlayerShotSlot } from '@sim/state/pools';
import type { PlayerState } from '@sim/state/world';
import { overhaulBit } from '../overhaulVisuals';
import { pilotFlies, type OverhaulRenderFrame } from './types';

const BIT_DRAGON_CORE = overhaulBit('wu_flamer_dragon_1');
const BIT_DRAGON_LANCE = overhaulBit('wu_flamer_dragon_2');
const BIT_HYDRA = overhaulBit('wu_flamer_hydra_1');
const BIT_DRAGON_BREATH = overhaulBit('wu_flamer_dragon_3');
const BIT_WIDE_WINGS = overhaulBit('wu_flamer_hydra_2');
const BIT_WHIRLS = overhaulBit('wu_flamer_hydra_3');
const BIT_WHITE_HOT = overhaulBit('wu_flamer_nova_1');
const BIT_RECYCLER = overhaulBit('wu_flamer_nova_2');
const BIT_SOLAR = overhaulBit('wu_flamer_nova_3');

const BREATH = WEAPON_UPGRADES.wu_flamer_dragon_3.params;
const BREATH_HOLD = BREATH.focusHoldTicks ?? 60;
const BREATH_WALL = BREATH.durationTicks ?? 90;
const BREATH_PERIOD = Math.max(1, BREATH.periodTicks ?? 150);
const WHITE_HOT_TICKS = WEAPON_UPGRADES.wu_flamer_nova_1.params.durationTicks ?? 360;
const SOLAR_WHITE_HOT_TICKS = WEAPON_UPGRADES.wu_flamer_nova_3.params.durationTicks ?? 480;
const LANCE_NEAR_PX = (WEAPON_UPGRADES.wu_flamer_dragon_2.params.nearRangeFx ?? 30_720) / 256;
const SOLAR_PULL_PX = (WEAPON_UPGRADES.wu_flamer_nova_3.params.pullRadiusFx ?? 24_576) / 256;

// Mirrors of the sim register map (`src/sim/systems/weapons/flamer.ts`): render may not value-import sim systems.
const REG_VEL = 2;
const VEL_PACK_OFFSET = 4_096;
const VEL_PACK_SPAN = 8_192;
const FIRE_RING_WAKE_FX = 8_192;
const FIRE_RING_WAKE_MIN_BPS = 1_500;
const FIRE_RING_RADIUS_FX = WEAPON_UPGRADES.wu_flamer_hydra_3.params.orbitRadiusFx ?? 12_288;
const SOLAR_EXTENSION_TICKS = 240;
const REG_WHITE_HOT_UNTIL = 3;
/** Reg 4 packs `recycled + 1_048_576 × (breathBank + 1_024 × (breathCharge + 1_024 × solarExtUsed))` (sim `REG_RECYCLED`). */
const REG_PACKED = 4;
const RECYCLED_SPAN = 1_048_576;
const BREATH_SPAN = 1_024;
const TRAIL_REG0 = 5;
const TRAIL_SLOTS = 3;
const TRAIL_SAMPLE_TICKS = 30;
const TRAIL_PACK_OFFSET_PX = 64;
const TRAIL_PACK_SPAN = 512;
/** Furnace wall: 112 px ahead, ±56 px (sim `BREATH_WALL_AHEAD_FX` / `BREATH_WALL_HALF_SPAN_FX`). */
const WALL_AHEAD_PX = 112;
const WALL_HALF_SPAN_PX = 56;
const FLANK_ROOT_PX = 8;
const SHOT_STANDARD = 0;
const SHOT_ANCHOR = 2;
const SHOT_ORBIT = 3;
const ANCHOR_PLANTED = 1;
const TAU = Math.PI * 2;

const STROKE = { width: 1, color: 0, alpha: 1 };
const FILL = { color: 0, alpha: 1 };

function stroke(frame: OverhaulRenderFrame, key: string, width: number, alpha: number): typeof STROKE {
  STROKE.width = width * frame.scale;
  STROKE.color = frame.colors[key]!.color;
  STROKE.alpha = alpha;
  return STROKE;
}

function fill(frame: OverhaulRenderFrame, key: string, alpha: number): typeof FILL {
  FILL.color = frame.colors[key]!.color;
  FILL.alpha = alpha;
  return FILL;
}

function lerpPx(prev: number, cur: number, alpha: number): number {
  return (prev + (cur - prev) * alpha) / 256;
}

/** Fill the shared L5 dashed guide in fixed-point units, mirroring the Fire-Ring wake in the sim. */
export function setFireRingTrack(
  track: { x: number; y: number; radius: number },
  p: Readonly<PlayerState>,
  alpha: number,
): void {
  track.x = p.prevX + (p.x - p.prevX) * alpha;
  track.y = p.prevY + (p.y - p.prevY) * alpha;
  track.radius = FIRE_RING_RADIUS_FX;
  const packed = p.overhaulRegs[REG_VEL]!;
  if (packed === 0) return;
  const vx = packed % VEL_PACK_SPAN - VEL_PACK_OFFSET;
  const vy = Math.floor(packed / VEL_PACK_SPAN) - VEL_PACK_OFFSET;
  const len = Math.floor(Math.sqrt(vx * vx + vy * vy));
  const speedBps = Math.min(10_000, Math.floor(len * 10_000 / WEAPON_PLANES.wpn_flamer.moveSpeedFx));
  if (speedBps < FIRE_RING_WAKE_MIN_BPS) return;
  const back = Math.floor(FIRE_RING_WAKE_FX * speedBps / 10_000);
  track.x -= Math.trunc(vx * back / len);
  track.y -= Math.trunc(vy * back / len);
  track.radius = Math.floor(FIRE_RING_RADIUS_FX * (10_000 - (speedBps >> 2)) / 10_000);
}

/** Progress arc around the plane (local-only cue): `frac` of a full turn from 12 o'clock. */
function drawArc(frame: OverhaulRenderFrame, cx: number, cy: number, radiusPx: number, frac: number, key: string, alpha: number): void {
  if (frac <= 0) return;
  const s = frame.scale;
  const a0 = -Math.PI / 2;
  frame.g.moveTo(cx + Math.cos(a0) * radiusPx * s, cy + Math.sin(a0) * radiusPx * s).arc(cx, cy, radiusPx * s, a0, a0 + TAU * Math.min(1, frac));
  frame.g.stroke(stroke(frame, key, 1.5, alpha));
}

/** Dragon Breath charge (focused ticks, normalized): mirrors the sim's `dragonBreathCharge`. */
function breathCharge(p: Readonly<PlayerState>): number {
  const breath = Math.floor(p.overhaulRegs[REG_PACKED]! / RECYCLED_SPAN);
  if (!p.focused) return Math.floor(breath / BREATH_SPAN) % BREATH_SPAN;
  const ticks = (breath % BREATH_SPAN) + p.focusHeldTicks;
  return ticks < BREATH_HOLD ? ticks : BREATH_HOLD + ((ticks - BREATH_HOLD) % BREATH_PERIOD);
}

/** Charge (to the first surge) or recharge (to the next) fraction of a Dragon Breath charge; `-1` inside a surge. */
function breathArc(charge: number): number {
  if (charge < BREATH_HOLD) return charge / BREATH_HOLD;
  const phase = (charge - BREATH_HOLD) % BREATH_PERIOD;
  return phase < BREATH_WALL ? -1 : (phase - BREATH_WALL) / (BREATH_PERIOD - BREATH_WALL);
}

function drawDragon(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, cx: number, cy: number, local: boolean): void {
  if (!p.focused) {
    // Released Focus pauses the breath: the charge it kept waits as a dim arc (a paused surge reads as full).
    if (local && (p.upgradeMask & BIT_DRAGON_BREATH) !== 0) {
      const arc = breathArc(breathCharge(p));
      drawArc(frame, cx, cy, 14, arc < 0 ? 1 : arc, 'flamerRing', 0.22);
    }
    return;
  }
  const g = frame.g;
  const s = frame.scale;
  // Fused core: the flank roots bend into the core lanes.
  g.moveTo(cx - FLANK_ROOT_PX * s, cy).lineTo(cx - 5 * s, cy - 10 * s);
  g.moveTo(cx + FLANK_ROOT_PX * s, cy).lineTo(cx + 5 * s, cy - 10 * s);
  g.stroke(stroke(frame, 'flameEmberHot', 2, 0.8));
  if ((p.upgradeMask & BIT_DRAGON_LANCE) !== 0) {
    // Dragon Lance: brackets the +40% edge of the close ramp (120 px ahead; the bonus fades out by 260 px).
    const ly = cy - LANCE_NEAR_PX * s;
    g.moveTo(cx - 9 * s, ly + 3 * s).lineTo(cx - 9 * s, ly).lineTo(cx - 5 * s, ly);
    g.moveTo(cx + 9 * s, ly + 3 * s).lineTo(cx + 9 * s, ly).lineTo(cx + 5 * s, ly);
    g.stroke(stroke(frame, 'flameEmberHot', 1, local ? 0.5 : 0.3));
  }
  if ((p.upgradeMask & BIT_DRAGON_BREATH) === 0) return;
  const charge = breathCharge(p);
  if (charge < BREATH_HOLD) {
    if (local) drawArc(frame, cx, cy, 14, charge / BREATH_HOLD, 'flamerRing', 0.65);
    return;
  }
  const phase = (charge - BREATH_HOLD) % BREATH_PERIOD;
  if (phase >= BREATH_WALL) {
    if (local) drawArc(frame, cx, cy, 14, (phase - BREATH_WALL) / (BREATH_PERIOD - BREATH_WALL), 'flamerRing', 0.65);
    return;
  }
  // Furnace wall: a burning band at the flame front with licking tongues.
  const wy = Math.max(8 * s, cy - WALL_AHEAD_PX * s);
  const x0 = cx - WALL_HALF_SPAN_PX * s;
  const w = WALL_HALF_SPAN_PX * 2 * s;
  const fade = Math.min(1, (BREATH_WALL - phase) / 8);
  g.rect(x0, wy - 3 * s, w, 6 * s).fill(fill(frame, 'wildfireOuter', 0.32 * fade));
  g.rect(x0, wy - s, w, 2 * s).fill(fill(frame, 'wildfireCore', 0.55 * fade));
  const tick = frame.reducedMotion ? 0 : frame.vfxTick;
  for (let k = 0; k < 8; k++) {
    const h = (3 + ((tick + k * 7) % 5)) * s;
    const tx = x0 + (k + 0.5) * (w / 8);
    g.moveTo(tx - 2 * s, wy - 2 * s).lineTo(tx, wy - 2 * s - h).lineTo(tx + 2 * s, wy - 2 * s);
  }
  g.fill(fill(frame, 'flameEmber', (frame.reducedFlash ? 0.4 : 0.55) * fade));
}

/** Hydra Steering: two chevrons beside the plane lean against the strafe (the flanks' counter-sweep). */
function drawSteer(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, cx: number, cy: number): void {
  if (p.focused) return;
  const g = frame.g;
  const s = frame.scale;
  // steer right (+) leans the flanks left (−).
  const lean = (-p.steerBps / 10_000) * 4 * s;
  for (let side = -1; side <= 1; side += 2) {
    const sweeping = side * lean > 0;
    const x = cx + side * 13 * s;
    const y = cy - (sweeping ? 9 : 5) * s;
    g.moveTo(x - side * 2 * s, cy + 2 * s).lineTo(x + lean, y).lineTo(x + side * 2 * s, cy + 2 * s);
    g.stroke(sweeping ? stroke(frame, 'flameEmberHot', 2, 0.85) : stroke(frame, 'flameEmber', 1, 0.35));
  }
}

function drawTrail(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, cx: number, cy: number): void {
  const g = frame.g;
  const s = frame.scale;
  const regs = p.overhaulRegs;
  const newest = Math.floor(Math.max(0, frame.world.tick - 1) / TRAIL_SAMPLE_TICKS) % TRAIL_SLOTS;
  let ax = cx;
  let ay = cy;
  for (let k = 0; k < TRAIL_SLOTS; k++) {
    const packed = regs[TRAIL_REG0 + ((newest - k + TRAIL_SLOTS) % TRAIL_SLOTS)]!;
    if (packed === 0) break;
    const bx = ((((packed - 1) % TRAIL_PACK_SPAN) - TRAIL_PACK_OFFSET_PX) + 0.5) * s;
    const by = ((Math.floor((packed - 1) / TRAIL_PACK_SPAN) - TRAIL_PACK_OFFSET_PX) + 0.5) * s;
    const a = 0.42 - k * 0.12;
    const root = FLANK_ROOT_PX * s;
    g.moveTo(ax - root, ay).lineTo(bx - root, by);
    g.moveTo(ax + root, ay).lineTo(bx + root, by);
    g.stroke(stroke(frame, 'burnEmber', 3, a));
    g.circle(bx, by, 1.5 * s).fill(fill(frame, 'burnEmberHot', a));
    ax = bx;
    ay = by;
  }
}

function drawWhiteHot(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, cx: number, cy: number, local: boolean): boolean {
  const left = p.overhaulRegs[REG_WHITE_HOT_UNTIL]! - frame.world.tick;
  if (left <= 0) return false;
  const pulse = frame.reducedFlash ? 0.45 : 0.35 + 0.15 * (((frame.vfxTick >> 2) & 1) === 0 ? 1 : 0);
  frame.g.circle(cx, cy, 11 * frame.scale).stroke(stroke(frame, 'sparkHot', 1, pulse));
  const window = (p.upgradeMask & BIT_SOLAR) !== 0 ? SOLAR_WHITE_HOT_TICKS : WHITE_HOT_TICKS;
  if (local) {
    drawArc(frame, cx, cy, 17, left / window, 'bombFlash', 0.8);
    if ((p.upgradeMask & BIT_SOLAR) !== 0 && left > SOLAR_WHITE_HOT_TICKS) {
      drawArc(frame, cx, cy, 19.5, (left - SOLAR_WHITE_HOT_TICKS) / SOLAR_EXTENSION_TICKS, 'powerRingHi', 0.85);
    }
    // A short gold bank below the countdown fills with the actual refund.
    if ((p.upgradeMask & BIT_RECYCLER) !== 0) {
      const paid = p.overhaulRegs[REG_PACKED]! % RECYCLED_SPAN;
      const s = frame.scale;
      const x = cx - 10 * s;
      const y = cy + 21 * s;
      frame.g.rect(x, y, 20 * s, 2 * s).fill(fill(frame, 'burnEmber', 0.35));
      if (paid > 0) frame.g.rect(x, y, 20 * s * paid / GAUGE_FULL, 2 * s).fill(fill(frame, 'powerRingHi', 0.9));
    }
  }
  return true;
}

function findSolarAnchor(shots: readonly PlayerShotSlot[], pilot: number): PlayerShotSlot | null {
  for (const s of shots) {
    if (s.active && s.pilot === pilot && s.weaponId === 'wpn_flamer' && s.shotBehavior === SHOT_ANCHOR && s.anchorState === ANCHOR_PLANTED) return s;
  }
  return null;
}

function drawSolar(frame: OverhaulRenderFrame, anchor: PlayerShotSlot): void {
  const g = frame.g;
  const s = frame.scale;
  const ax = (anchor.x / 256) * s;
  const ay = (anchor.y / 256) * s;
  g.circle(ax, ay, SOLAR_PULL_PX * s).stroke(stroke(frame, 'powerRing', 1, 0.16));
  const r0 = (anchor.anchorRadiusFx / 256 + 2) * s;
  const r1 = r0 + 6 * s;
  const rot = frame.reducedMotion ? 0 : (frame.vfxTick * 0.03) % TAU;
  for (let k = 0; k < 8; k++) {
    const a = rot + (k * TAU) / 8;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    g.moveTo(ax + c * r0, ay + sn * r0).lineTo(ax + c * r1, ay + sn * r1);
  }
  g.stroke(stroke(frame, 'powerRingHi', 1, 0.5));
}

/** Partner shot chord (origin → now) crossed the anchor disc: mirrors the sim's ignite test. */
function passedAnchor(shot: PlayerShotSlot, anchor: PlayerShotSlot): boolean {
  const ax = shot.originX >> 8;
  const ay = shot.originY >> 8;
  const dx = (shot.x >> 8) - ax;
  const dy = (shot.y >> 8) - ay;
  const fx = (anchor.x >> 8) - ax;
  const fy = (anchor.y >> 8) - ay;
  const r = (anchor.anchorRadiusFx + shot.radiusFx) >> 8;
  const l2 = dx * dx + dy * dy;
  const t = fx * dx + fy * dy;
  if (l2 === 0 || t <= 0) return fx * fx + fy * fy <= r * r;
  if (t >= l2) return (fx - dx) * (fx - dx) + (fy - dy) * (fy - dy) <= r * r;
  const cross = fx * dy - fy * dx;
  return cross * cross <= r * r * l2;
}

export function drawFlamerOverhauls(frame: OverhaulRenderFrame): void {
  const world = frame.world;
  const shots = world.pools.playerShots;
  const s = frame.scale;
  for (const p of world.players) {
    const mask = p.upgradeMask;
    if (mask === 0 || !pilotFlies(p, 'wpn_flamer')) continue;
    const cx = lerpPx(p.prevX, p.x, frame.alpha) * s;
    const cy = lerpPx(p.prevY, p.y, frame.alpha) * s;
    const local = (frame.localPilotMask & (1 << p.pilot)) !== 0;
    if ((mask & BIT_WIDE_WINGS) !== 0) drawTrail(frame, p, cx, cy);
    if ((mask & BIT_HYDRA) !== 0 && p.steerBps !== 0) drawSteer(frame, p, cx, cy);
    if ((mask & BIT_DRAGON_CORE) !== 0) drawDragon(frame, p, cx, cy, local);
    const whiteHot = (mask & BIT_WHITE_HOT) !== 0 && drawWhiteHot(frame, p, cx, cy, local);
    const anchor = (mask & BIT_SOLAR) !== 0 ? findSolarAnchor(shots, p.pilot) : null;
    if (anchor !== null) drawSolar(frame, anchor);
    const whirls = (mask & BIT_WHIRLS) !== 0;
    if (!whiteHot && !whirls && anchor === null) continue;
    // Heavy wake: the fireball tails thicken while the plane moves (the sim's eased velocity register is non-zero).
    const moving = p.overhaulRegs[REG_VEL]! !== 0;
    for (const shot of shots) {
      if (!shot.active) continue;
      const x = lerpPx(shot.prevX, shot.x, frame.alpha) * s;
      const y = lerpPx(shot.prevY, shot.y, frame.alpha) * s;
      if (shot.pilot === p.pilot) {
        if (whirls && shot.shotBehavior === SHOT_ORBIT) {
          // Fireball tail: a short ember streak back along the last step (a heavy wake while moving).
          frame.g.moveTo(x, y).lineTo((shot.prevX / 256) * s * 2 - x, (shot.prevY / 256) * s * 2 - y);
          frame.g.stroke(stroke(frame, moving ? 'flameEmberHot' : 'flameEmber', moving ? 3 : 2, moving ? 0.55 : 0.45));
        } else if (whiteHot && shot.shotBehavior === SHOT_STANDARD && shot.genDepth === 0 && (shot.uid & 1) === 0) {
          frame.g.rect(x - s, y - s, 2 * s, 2 * s).fill(fill(frame, 'sparkHot', 0.5));
        }
      } else if (anchor !== null && shot.shotBehavior === SHOT_STANDARD && passedAnchor(shot, anchor)) {
        // Solar Flare: partner shots that crossed the anchor carry an ember (+50% on stage enemies).
        frame.g.circle(x, y, 1.5 * s).fill(fill(frame, 'flameEmberHot', 0.75));
      }
    }
  }
}
