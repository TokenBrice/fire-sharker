// Overhauls v3 — `wpn_seeker` (Volt Wasp) Overhaul visuals (docs/plans/overhauls-v3.md §4).
//   GUIDANCE: focused reticle + sight line (local pilots), Long Lock armor-shred pips on the target the guided swarm is
//             stripping, Designator lock-on arc, and the beacon (hot brackets + a slow breathing ring, seen by both pilots:
//             the partner's shots profit from it too).
//   STATIC:   Lightning Rod graze heat as a charge arc around the plane (local pilots). Marks and jams use the shared MARK
//             reticle / JAM sparks.
//   ESCORT:   picket brackets under loitering micros, the slowing screen line while a picket holds station, interceptor
//             tethers to the round they hunt. Escort Ring drones use the generic orbiter track; their jams the JAM sparks.
// Strokes only, all translucent (player-fire opaque coverage untouched). Allocation-free per frame: hoisted style
// objects, pool scans only.
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { SHOT_BEHAVIOR } from '@content/v07SimTypes';
import { FX_SCALE } from '@sim/constants';
import { enemyIntangible } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import { drawResponse } from './response';
import { pilotFlies, type OverhaulRenderFrame } from './types';

/** Mirrors `WASP_REG` / `WASP_ROLE` in `src/sim/systems/weapons/seeker.ts` (render may not value-import sim systems). */
const REG_RETICLE_DIST = 0;
const REG_LOCK_UID = 1;
const REG_LOCK_TICKS = 2;
const REG_BEACON_UID = 3;
const REG_BEACON_UNTIL = 4;
const REG_GRAZE_HEAT = 5;
const REG_ROD_READY = 6;
const REG_SHRED = 7;
const ROD_PERIOD = WEAPON_UPGRADES.wu_seeker_static_3.params.periodTicks ?? 10;
const ROLE_HOMING = -1;
const SHRED_UID_SCALE = 16;
const SHRED_STACK_MASK = 15;
const ROLE_INTERCEPT = 2;
const ROLE_PICKET = 10;
/** Guidance family bits (ranks I..III), Long Lock, the Designator hold (`focusHoldTicks`), Lightning Rod. */
const GUIDANCE_BITS = 0b111;
const LONG_LOCK_BIT = 0b10;
const DESIGNATOR_BIT = 0b100;
const DESIGNATOR_HOLD_TICKS = 45;
const LIGHTNING_ROD_BIT = 1 << 5;
const ESCORT_BITS = 0b111 << 6;
const PICKET_LINE_BIT = 1 << 7;
/** Picket screen half-width (px): the slow segment spans the plane ±40 px. */
const SCREEN_HALF_PX = 40;

const RETICLE_STROKE = { width: 1, color: 0, alpha: 0.9 };
const SIGHT_STROKE = { width: 1, color: 0, alpha: 0.22 };
const LOCK_STROKE = { width: 1, color: 0, alpha: 0.9 };
const BEACON_STROKE = { width: 1, color: 0, alpha: 0.95 };
const BEACON_RING_STROKE = { width: 1, color: 0, alpha: 0.35 };
const SHRED_STROKE = { width: 1, color: 0, alpha: 0.8 };
const HEAT_STROKE = { width: 1, color: 0, alpha: 0.55 };
const HEAT_TRACK_STROKE = { width: 1, color: 0, alpha: 0.15 };
const SCREEN_STROKE = { width: 1, color: 0, alpha: 0.6 };
const SLOW_LINE_STROKE = { width: 1, color: 0, alpha: 0.35 };
const TETHER_STROKE = { width: 1, color: 0, alpha: 0.45 };
const TAU = Math.PI * 2;

function px(fx: number): number {
  return fx / FX_SCALE;
}

function planeX(p: Readonly<PlayerState>, alpha: number): number {
  return px(p.prevX + (p.x - p.prevX) * alpha);
}

function planeY(p: Readonly<PlayerState>, alpha: number): number {
  return px(p.prevY + (p.y - p.prevY) * alpha);
}

function findEnemy(world: Readonly<WorldState>, uid: number): Readonly<WorldState['pools']['enemies'][number]> | null {
  for (const e of world.pools.enemies) if (e.active && e.uid === uid && e.hpSub > 0 && !enemyIntangible(e)) return e;
  return null;
}

function markerRadiusPx(radiusFx: number): number {
  return Math.max(7, Math.min(26, px(radiusFx)));
}

/** Four corner brackets around (`cx`, `cy`) at radius `r` (native px). */
function brackets(g: OverhaulRenderFrame['g'], cx: number, cy: number, r: number, len: number): void {
  for (let k = 0; k < 4; k++) {
    const sx = (k & 1) === 0 ? -1 : 1;
    const sy = (k & 2) === 0 ? -1 : 1;
    g.moveTo(cx + sx * r, cy + sy * (r - len))
      .lineTo(cx + sx * r, cy + sy * r)
      .lineTo(cx + sx * (r - len), cy + sy * r);
  }
}

function drawGuidance(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const { g, scale, world, colors } = frame;
  const regs = p.overhaulRegs;
  const designator = (p.upgradeMask & DESIGNATOR_BIT) !== 0;
  const local = (frame.localPilotMask & (1 << p.pilot)) !== 0;
  if (local && p.focused && regs[REG_RETICLE_DIST]! > 0) {
    const x = (p.echoTicks > 0 ? px(p.echoX) : planeX(p, frame.alpha)) * scale;
    const y0 = (p.echoTicks > 0 ? px(p.echoY) : planeY(p, frame.alpha)) * scale;
    const y = y0 - px(regs[REG_RETICLE_DIST]!) * scale;
    SIGHT_STROKE.color = colors.lockBracket!.color;
    SIGHT_STROKE.width = scale;
    g.moveTo(x, y0 - 10 * scale).lineTo(x, y + 7 * scale).stroke(SIGHT_STROKE);
    const r = 6 * scale;
    for (let pass = 0; pass < 2; pass++) {
      RETICLE_STROKE.color = pass === 0 ? colors.ordnanceOutline!.color : colors.lockBracket!.color;
      RETICLE_STROKE.width = (pass === 0 ? 3 : 1.5) * scale;
      g.circle(x, y, r)
        .moveTo(x - r - 3 * scale, y).lineTo(x - r + 2 * scale, y)
        .moveTo(x + r - 2 * scale, y).lineTo(x + r + 3 * scale, y)
        .moveTo(x, y - r - 3 * scale).lineTo(x, y - r + 2 * scale)
        .moveTo(x, y + r - 2 * scale).lineTo(x, y + r + 3 * scale)
        .stroke(RETICLE_STROKE);
    }
    // Designator lock-on: a filling arc around the target under the reticle.
    const lock = designator && regs[REG_LOCK_UID]! > 0 ? findEnemy(world, regs[REG_LOCK_UID]! - 1) : null;
    if (lock !== null && regs[REG_BEACON_UID] !== regs[REG_LOCK_UID]) {
      const t = Math.min(1, regs[REG_LOCK_TICKS]! / DESIGNATOR_HOLD_TICKS);
      const ex = px(lock.x) * scale;
      const ey = px(lock.y) * scale;
      const lr = (markerRadiusPx(lock.radiusFx) + 7) * scale;
      LOCK_STROKE.color = colors.sparkSeekerHot!.color;
      LOCK_STROKE.width = 2 * scale;
      g.moveTo(ex, ey - lr).arc(ex, ey, lr, -Math.PI / 2, -Math.PI / 2 + TAU * t).stroke(LOCK_STROKE);
    }
  }
  if ((p.upgradeMask & LONG_LOCK_BIT) !== 0 && regs[REG_SHRED]! > 0) drawShred(frame, regs[REG_SHRED]!);
  if (!designator || regs[REG_BEACON_UID]! === 0 || world.tick > regs[REG_BEACON_UNTIL]!) return;
  const beacon = findEnemy(world, regs[REG_BEACON_UID]! - 1);
  if (beacon === null) return;
  // Beacon: hot corner brackets that breathe unless motion is reduced (no flicker), plus a faint ring that shrinks as
  // the beacon runs out.
  const bx = px(beacon.x) * scale;
  const by = px(beacon.y) * scale;
  const breathe = frame.reducedMotion ? 0 : 1.5 * Math.sin(frame.vfxTick * 0.15);
  const base = markerRadiusPx(beacon.radiusFx);
  const br = (base + 8 + breathe) * scale;
  BEACON_STROKE.color = colors.sparkSeekerHot!.color;
  BEACON_STROKE.width = 2 * scale;
  brackets(g, bx, by, br, 5 * scale);
  g.stroke(BEACON_STROKE);
  const left = Math.max(0, Math.min(1, (regs[REG_BEACON_UNTIL]! - world.tick) / 360));
  BEACON_RING_STROKE.color = colors.sparkSeekerHot!.color;
  BEACON_RING_STROKE.width = scale;
  g.moveTo(bx, by - (base + 13) * scale).arc(bx, by, (base + 13) * scale, -Math.PI / 2, -Math.PI / 2 + TAU * left).stroke(BEACON_RING_STROKE);
}

/** Long Lock: one short tick per stacked 10% of armor penetration, fanned over the stripped target. */
function drawShred(frame: OverhaulRenderFrame, packed: number): void {
  const { g, scale, world, colors } = frame;
  const stacks = packed & SHRED_STACK_MASK;
  const target = stacks > 0 ? findEnemy(world, Math.floor(packed / SHRED_UID_SCALE) - 1) : null;
  if (target === null || target.armorBps <= 0) return;
  const cx = px(target.x) * scale;
  const cy = px(target.y) * scale;
  const r = (markerRadiusPx(target.radiusFx) + 3) * scale;
  for (let k = 0; k < stacks; k++) {
    const a = -Math.PI / 2 + (k - (stacks - 1) / 2) * 0.32;
    const c = Math.cos(a);
    const s = Math.sin(a);
    g.moveTo(cx + c * r, cy + s * r).lineTo(cx + c * (r + 4 * scale), cy + s * (r + 4 * scale));
  }
  SHRED_STROKE.color = colors.sparkSeekerHot!.color;
  SHRED_STROKE.width = scale;
  g.stroke(SHRED_STROKE);
}

/** Lightning Rod: graze heat as a charge arc around the plane (local pilots; the track shows from the first graze). */
function drawGrazeHeat(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  // The ready tick identifies the latest graze launch. Escort micros also carry isShrapnel.
  const ready = p.overhaulRegs[REG_ROD_READY]!;
  if (ready > frame.world.tick) {
    for (const shot of frame.world.pools.playerShots) {
      if (!shot.active || shot.pilot !== p.pilot || shot.weaponId !== 'wpn_seeker' || shot.spawnedTick !== ready - ROD_PERIOD) continue;
      if (shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD || shot.tendrilIdx !== ROLE_HOMING || !shot.isShrapnel || shot.moduleShot || shot.isBombShrapnel) continue;
      drawResponse(frame, shot, true);
      break;
    }
  }
  const heat = p.overhaulRegs[REG_GRAZE_HEAT]!;
  if (heat <= 0 || (frame.localPilotMask & (1 << p.pilot)) === 0) return;
  const { g, scale, colors } = frame;
  const x = planeX(p, frame.alpha) * scale;
  const y = planeY(p, frame.alpha) * scale;
  const r = 18 * scale;
  HEAT_TRACK_STROKE.color = colors.grazeSpark!.color;
  HEAT_TRACK_STROKE.width = scale;
  g.circle(x, y, r).stroke(HEAT_TRACK_STROKE);
  HEAT_STROKE.color = colors.grazeSpark!.color;
  HEAT_STROKE.width = 2 * scale;
  g.moveTo(x, y - r).arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, heat / 10_000)).stroke(HEAT_STROKE);
}

function drawEscortMissiles(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const { g, scale, world, colors } = frame;
  // Pickets: a small open bracket under each loitering micro (the screen reads as a dotted line of them).
  let screens = 0;
  let onStation = false;
  let stationY = 0;
  for (const s of world.pools.playerShots) {
    if (!s.active || s.pilot !== p.pilot || s.weaponId !== 'wpn_seeker' || s.tendrilIdx < ROLE_PICKET) continue;
    const x = px(s.x) * scale;
    const y = px(s.y) * scale;
    g.moveTo(x - 5 * scale, y + 2 * scale).lineTo(x - 5 * scale, y + 5 * scale).lineTo(x + 5 * scale, y + 5 * scale).lineTo(x + 5 * scale, y + 2 * scale);
    screens += 1;
    if (s.vx === 0 && s.vy === 0) {
      onStation = true;
      stationY = y;
    }
  }
  if (screens > 0) {
    SCREEN_STROKE.color = colors.lockBracket!.color;
    SCREEN_STROKE.width = scale;
    g.stroke(SCREEN_STROKE);
  }
  // Picket Line: the slowing screen, a cool line across ±40 px while a picket holds station.
  if (onStation && (p.upgradeMask & PICKET_LINE_BIT) !== 0) {
    const x = planeX(p, frame.alpha) * scale;
    SLOW_LINE_STROKE.color = colors.slowedBulletUnderlay!.color;
    SLOW_LINE_STROKE.width = 2 * scale;
    g.moveTo(x - SCREEN_HALF_PX * scale, stationY).lineTo(x + SCREEN_HALF_PX * scale, stationY).stroke(SLOW_LINE_STROKE);
  }
  // Interceptors: a faint tether to the round each one hunts.
  let tethers = 0;
  for (const s of world.pools.playerShots) {
    if (!s.active || s.pilot !== p.pilot || s.weaponId !== 'wpn_seeker' || s.tendrilIdx !== ROLE_INTERCEPT) continue;
    for (const b of world.pools.enemyBullets) {
      if (!b.active || b.uid !== s.homingTargetUid || b.ordnanceKind === 'none') continue;
      g.moveTo(px(s.x) * scale, px(s.y) * scale).lineTo(px(b.x) * scale, px(b.y) * scale);
      tethers += 1;
      break;
    }
  }
  if (tethers > 0) {
    TETHER_STROKE.color = colors.seekerVaporLime!.color;
    TETHER_STROKE.width = scale;
    g.stroke(TETHER_STROKE);
  }
}

export function drawSeekerOverhauls(frame: OverhaulRenderFrame): void {
  for (const p of frame.world.players) {
    if (!pilotFlies(p, 'wpn_seeker') || p.upgradeMask === 0) continue;
    if ((p.upgradeMask & GUIDANCE_BITS) !== 0) drawGuidance(frame, p);
    if ((p.upgradeMask & LIGHTNING_ROD_BIT) !== 0) drawGrazeHeat(frame, p);
    if ((p.upgradeMask & ESCORT_BITS) !== 0) drawEscortMissiles(frame, p);
  }
}
