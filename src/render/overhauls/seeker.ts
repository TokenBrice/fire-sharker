// Refit v2 — `wpn_seeker` (Volt Wasp) Overhaul visuals (docs/plans/refit-v2.md §6, contract refit-v2-w2-contract.md).
//   GUIDANCE: focused reticle + sight line (local pilots), Designator lock-on arc, beacon brackets on the beacon target.
//   ESCORT:   picket screen brackets under loitering micros, interceptor tethers to the round they hunt.
// STATIC marks and jams use the shared MARK reticle / JAM sparks; Escort Ring drones use the generic orbiter track.
// Allocation-free per frame: hoisted style objects, pool scans only.
import { FX_SCALE } from '@sim/constants';
import type { PlayerState, WorldState } from '@sim/state/world';
import { pilotFlies, type OverhaulRenderFrame } from './types';

/** Mirrors `WASP_REG` / `WASP_ROLE` in `src/sim/systems/weapons/seeker.ts` (render may not value-import sim systems). */
const REG_RETICLE_DIST = 2;
const REG_LOCK_UID = 3;
const REG_LOCK_TICKS = 4;
const REG_BEACON_UID = 5;
const REG_BEACON_UNTIL = 6;
const ROLE_INTERCEPT = 2;
const ROLE_PICKET = 10;
/** Guidance family bits (ranks I..III) and the Designator hold (`focusHoldTicks`). */
const GUIDANCE_BITS = 0b111;
const DESIGNATOR_BIT = 0b100;
const DESIGNATOR_HOLD_TICKS = 60;

const RETICLE_STROKE = { width: 1, color: 0, alpha: 0.9 };
const SIGHT_STROKE = { width: 1, color: 0, alpha: 0.22 };
const LOCK_STROKE = { width: 1, color: 0, alpha: 0.9 };
const BEACON_STROKE = { width: 1, color: 0, alpha: 0.95 };
const SCREEN_STROKE = { width: 1, color: 0, alpha: 0.6 };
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
  for (const e of world.pools.enemies) if (e.active && e.uid === uid && e.hpSub > 0) return e;
  return null;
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
    const x = planeX(p, frame.alpha) * scale;
    const y0 = planeY(p, frame.alpha) * scale;
    const y = y0 - px(regs[REG_RETICLE_DIST]!) * scale;
    SIGHT_STROKE.color = colors.lockBracket!.color;
    SIGHT_STROKE.width = scale;
    g.moveTo(x, y0 - 10 * scale).lineTo(x, y + 7 * scale).stroke(SIGHT_STROKE);
    RETICLE_STROKE.color = colors.lockBracket!.color;
    RETICLE_STROKE.width = scale;
    const r = 6 * scale;
    g.circle(x, y, r)
      .moveTo(x - r - 3 * scale, y).lineTo(x - r + 2 * scale, y)
      .moveTo(x + r - 2 * scale, y).lineTo(x + r + 3 * scale, y)
      .moveTo(x, y - r - 3 * scale).lineTo(x, y - r + 2 * scale)
      .moveTo(x, y + r - 2 * scale).lineTo(x, y + r + 3 * scale)
      .stroke(RETICLE_STROKE);
    // Designator lock-on: a filling arc around the target under the reticle.
    const lock = designator && regs[REG_LOCK_UID]! > 0 ? findEnemy(world, regs[REG_LOCK_UID]! - 1) : null;
    if (lock !== null && regs[REG_BEACON_UID] !== regs[REG_LOCK_UID]) {
      const t = Math.min(1, regs[REG_LOCK_TICKS]! / DESIGNATOR_HOLD_TICKS);
      const ex = px(lock.x) * scale;
      const ey = px(lock.y) * scale;
      const lr = (Math.max(7, Math.min(26, px(lock.radiusFx))) + 7) * scale;
      LOCK_STROKE.color = colors.sparkSeekerHot!.color;
      LOCK_STROKE.width = 2 * scale;
      g.moveTo(ex, ey - lr).arc(ex, ey, lr, -Math.PI / 2, -Math.PI / 2 + TAU * t).stroke(LOCK_STROKE);
    }
  }
  if (!designator || regs[REG_BEACON_UID]! === 0 || world.tick > regs[REG_BEACON_UNTIL]!) return;
  const beacon = findEnemy(world, regs[REG_BEACON_UID]! - 1);
  if (beacon === null) return;
  // Beacon: hot corner brackets that breathe unless motion is reduced (no flicker).
  const bx = px(beacon.x) * scale;
  const by = px(beacon.y) * scale;
  const breathe = frame.reducedMotion ? 0 : 1.5 * Math.sin(frame.vfxTick * 0.15);
  const br = (Math.max(7, Math.min(26, px(beacon.radiusFx))) + 8 + breathe) * scale;
  BEACON_STROKE.color = colors.sparkSeekerHot!.color;
  BEACON_STROKE.width = 2 * scale;
  brackets(g, bx, by, br, 5 * scale);
  g.stroke(BEACON_STROKE);
}

function drawEscortMissiles(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const { g, scale, world, colors } = frame;
  // Pickets: a small open bracket under each loitering micro (the screen reads as a dotted line of them).
  let screens = 0;
  for (const s of world.pools.playerShots) {
    if (!s.active || s.pilot !== p.pilot || s.weaponId !== 'wpn_seeker' || s.tendrilIdx < ROLE_PICKET) continue;
    const x = px(s.x) * scale;
    const y = px(s.y) * scale;
    g.moveTo(x - 5 * scale, y + 2 * scale).lineTo(x - 5 * scale, y + 5 * scale).lineTo(x + 5 * scale, y + 5 * scale).lineTo(x + 5 * scale, y + 2 * scale);
    screens += 1;
  }
  if (screens > 0) {
    SCREEN_STROKE.color = colors.lockBracket!.color;
    SCREEN_STROKE.width = scale;
    g.stroke(SCREEN_STROKE);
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
    if ((p.upgradeMask >> 6) !== 0) drawEscortMissiles(frame, p);
  }
}
