// Roster v2 — `wpn_seeker` (VX-5 Volt Wasp — Volt Wing-Pods) Overhaul visuals (L4d, allocation-free).
//   VECTOR: Pincer Lock focal reticle + sight line (local, focused), Crossfire Lattice pod-to-focus guide lines
//           (local, focused), Focus Array charge arc & active pod-to-focus volt array links (visible to both pilots).
//   WHIP:   Brake Snap armed ready indicator ahead of the plane (local), Volt Overdrive graze aura arc around the
//           plane (local).
//   ESCORT: Static Screen translucent slow tethers bridging ship → pod 0 → … → pod N-1, Wingmate Link partner
//           tether (co-op within partnerRangeFx) or solo cage slow ring around the plane.
// Strokes only, all translucent (`alpha < 1`, zero opaque L4 inflation). Allocation-free per frame: hoisted style
// objects, zero temporary arrays or closures.
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { FX_SCALE, MAX_WING_PODS } from '@sim/constants';
import type { PlayerState } from '@sim/state/world';
import { OVERHAUL_BITS } from '../overhaulVisuals';
import { pilotFlies, type OverhaulRenderFrame } from './types';

/** Mirrors `SEEKER_REG` in `src/sim/systems/weapons/seeker.ts` (render may not value-import sim systems; pinned in tests). */
export const SEEKER_RENDER_REG = {
  ARRAY_TICKS: 0,
  OVERDRIVE_TICKS: 1,
  BRAKE_ARMED: 2,
  LAST_REAL_X: 3,
  LAST_REAL_Y: 4,
  LAST_SYNC_TICK: 5,
  OVERDRIVE_ARC_TIMER: 6,
  ARRAY_PULSE_TIMER: 7,
} as const;

const BIT_VECTOR_LOCK = OVERHAUL_BITS.seekerVectorLock;
const BIT_VECTOR_LATTICE = OVERHAUL_BITS.seekerVectorLattice;
const BIT_VECTOR_ARRAY = OVERHAUL_BITS.seekerVectorArray;
const BIT_WHIP_BRAKE = OVERHAUL_BITS.seekerWhipBrake;
const BIT_WHIP_OVERDRIVE = OVERHAUL_BITS.seekerWhipOverdrive;
const BIT_ESCORT_SCREEN = OVERHAUL_BITS.seekerEscortScreen;
const BIT_ESCORT_LINK = OVERHAUL_BITS.seekerEscortLink;

const RETICLE_RANGE_PX = (WEAPON_UPGRADES.wu_seeker_vector_1.params.reticleRangeFx ?? 40_960) / FX_SCALE;
const ARRAY_HOLD_TICKS = WEAPON_UPGRADES.wu_seeker_vector_3.params.focusHoldTicks ?? 45;
const ARRAY_DURATION_TICKS = WEAPON_UPGRADES.wu_seeker_vector_3.params.durationTicks ?? 180;
const OVERDRIVE_DURATION_TICKS = WEAPON_UPGRADES.wu_seeker_whip_3.params.durationTicks ?? 120;
const PARTNER_RANGE_FX = WEAPON_UPGRADES.wu_seeker_escort_3.params.partnerRangeFx ?? 28_672;
const ORBIT_RADIUS_PX = (WEAPON_UPGRADES.wu_seeker_escort_3.params.orbitRadiusFx ?? 10_240) / FX_SCALE;
/** Mirrors `LATTICE_CROSS_OFFSET_FX` (2_048 Fx = 8 px) in `src/sim/systems/weapons/seeker.ts`. */
const LATTICE_CROSS_OFFSET_PX = 8;

const RETICLE_STROKE = { width: 1, color: 0, alpha: 0.9 };
const SIGHT_STROKE = { width: 1, color: 0, alpha: 0.22 };
const LATTICE_STROKE = { width: 1, color: 0, alpha: 0.26 };
const ARRAY_CHARGE_STROKE = { width: 1, color: 0, alpha: 0.85 };
const ARRAY_LINK_STROKE = { width: 1, color: 0, alpha: 0.56 };
const ARRAY_RING_STROKE = { width: 1, color: 0, alpha: 0.38 };
const BRAKE_STROKE = { width: 1, color: 0, alpha: 0.52 };
const OVERDRIVE_TRACK_STROKE = { width: 1, color: 0, alpha: 0.16 };
const OVERDRIVE_ARC_STROKE = { width: 1, color: 0, alpha: 0.65 };
const SCREEN_STROKE = { width: 1, color: 0, alpha: 0.42 };
const LINK_STROKE = { width: 1, color: 0, alpha: 0.34 };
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

function activePodCount(p: Readonly<PlayerState>): number {
  return Math.min(MAX_WING_PODS, Math.max(1, p.weaponLevel));
}

const POD_MIN_X_PX = 4;
const POD_MAX_X_PX = 266;

function podX(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, k: number, shipX: number): number {
  const rendered = frame.pods?.[p.pilot];
  if (rendered) return rendered.x[k]!;
  const rx = p.podPosX[k] ?? 0;
  const ry = p.podPosY[k] ?? 0;
  if (rx === 0 && ry === 0) return shipX;
  const x = px(rx);
  if (!p.focused) return x;
  // Focus Lock translates sculpted pods rigidly with the hull: carry the hull's sub-tick interpolation offset.
  return Math.max(POD_MIN_X_PX, Math.min(POD_MAX_X_PX, x + (shipX - px(p.x))));
}

function podY(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, k: number, shipY: number): number {
  const rendered = frame.pods?.[p.pilot];
  if (rendered) return rendered.y[k]!;
  const rx = p.podPosX[k] ?? 0;
  const ry = p.podPosY[k] ?? 0;
  if (rx === 0 && ry === 0) return shipY + (k + 1) * 12;
  const y = px(ry);
  return p.focused ? y + (shipY - px(p.y)) : y;
}

function latticeTargetX(focusX: number, podIdx: number, podCount: number): number {
  if (podCount >= 4) {
    if (podIdx === 2) return focusX - LATTICE_CROSS_OFFSET_PX;
    if (podIdx === 3) return focusX + LATTICE_CROSS_OFFSET_PX;
    return focusX;
  }
  if (podCount === 3) {
    if (podIdx === 1) return focusX - LATTICE_CROSS_OFFSET_PX;
    if (podIdx === 2) return focusX + LATTICE_CROSS_OFFSET_PX;
    return focusX;
  }
  if (podCount === 2) {
    const half = LATTICE_CROSS_OFFSET_PX * 0.5;
    return podIdx === 0 ? focusX - half : focusX + half;
  }
  return focusX;
}

function drawVector(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, sx: number, sy: number, local: boolean): void {
  const { g, scale, colors } = frame;
  const mask = p.upgradeMask;
  const regs = p.overhaulRegs;
  const cx = p.echoTicks > 0 ? px(p.echoX) : sx;
  const cy = p.echoTicks > 0 ? px(p.echoY) : sy;
  const echoDx = cx - sx;
  const echoDy = cy - sy;
  const focusX = cx;
  const focusY = cy - RETICLE_RANGE_PX;
  const fxScreen = focusX * scale;
  const fyScreen = focusY * scale;
  // Active Focus Array damages along links to the real plane's focal point (`sim seeker.ts:412-425`).
  const realFocusXScreen = sx * scale;
  const realFocusYScreen = (sy - RETICLE_RANGE_PX) * scale;
  const podCount = activePodCount(p);

  if (local && p.focused) {
    // Pincer Lock focal reticle + sight line
    SIGHT_STROKE.color = colors.lockBracket!.color;
    SIGHT_STROKE.width = scale;
    g.moveTo(cx * scale, (cy - 10) * scale).lineTo(fxScreen, fyScreen + 7 * scale).stroke(SIGHT_STROKE);

    const r = 6 * scale;
    for (let pass = 0; pass < 2; pass++) {
      RETICLE_STROKE.color = pass === 0 ? colors.ordnanceOutline!.color : colors.lockBracket!.color;
      RETICLE_STROKE.width = (pass === 0 ? 3 : 1.5) * scale;
      g.circle(fxScreen, fyScreen, r)
        .moveTo(fxScreen - r - 3 * scale, fyScreen).lineTo(fxScreen - r + 2 * scale, fyScreen)
        .moveTo(fxScreen + r - 2 * scale, fyScreen).lineTo(fxScreen + r + 3 * scale, fyScreen)
        .moveTo(fxScreen, fyScreen - r - 3 * scale).lineTo(fxScreen, fyScreen - r + 2 * scale)
        .moveTo(fxScreen, fyScreen + r - 2 * scale).lineTo(fxScreen, fyScreen + r + 3 * scale)
        .stroke(RETICLE_STROKE);
    }

    // Crossfire Lattice: translucent guide lines from each pod (translated by Phantom Echo when active) to its focal target
    if ((mask & BIT_VECTOR_LATTICE) !== 0) {
      LATTICE_STROKE.color = colors.seekerVaporLime!.color;
      LATTICE_STROKE.width = scale;
      for (let k = 0; k < podCount; k++) {
        const tx = latticeTargetX(focusX, k, podCount) * scale;
        const startX = Math.max(POD_MIN_X_PX, Math.min(POD_MAX_X_PX, podX(frame, p, k, sx) + echoDx));
        g.moveTo(startX * scale, (podY(frame, p, k, sy) + echoDy) * scale).lineTo(tx, fyScreen);
      }
      g.stroke(LATTICE_STROKE);
    }

    // Focus Array hold charge arc around focal reticle before activation
    if ((mask & BIT_VECTOR_ARRAY) !== 0 && regs[SEEKER_RENDER_REG.ARRAY_TICKS]! <= 0 && p.focusHeldTicks > 0) {
      const charge = Math.min(1, p.focusHeldTicks / ARRAY_HOLD_TICKS);
      const cr = 10 * scale;
      ARRAY_CHARGE_STROKE.color = colors.sparkSeekerHot!.color;
      ARRAY_CHARGE_STROKE.width = 1.5 * scale;
      g.moveTo(fxScreen, fyScreen - cr).arc(fxScreen, fyScreen, cr, -Math.PI / 2, -Math.PI / 2 + TAU * charge).stroke(ARRAY_CHARGE_STROKE);
    }
  }

  // Focus Array active volt links (pilot-relative, matching sim damage segments; visible to both pilots for 3 s)
  const arrayTicks = regs[SEEKER_RENDER_REG.ARRAY_TICKS]!;
  if ((mask & BIT_VECTOR_ARRAY) !== 0 && arrayTicks > 0) {
    const pulse = frame.reducedFlash ? 0.52 : 0.44 + 0.16 * Math.sin(frame.vfxTick * 0.4);
    ARRAY_LINK_STROKE.color = colors.sparkSeekerHot!.color;
    ARRAY_LINK_STROKE.width = 1.5 * scale;
    ARRAY_LINK_STROKE.alpha = pulse;
    let prevX = sx * scale;
    let prevY = sy * scale;
    for (let k = 0; k < podCount; k++) {
      const kx = podX(frame, p, k, sx) * scale;
      const ky = podY(frame, p, k, sy) * scale;
      g.moveTo(prevX, prevY).lineTo(kx, ky);
      g.moveTo(kx, ky).lineTo(realFocusXScreen, realFocusYScreen);
      prevX = kx;
      prevY = ky;
    }
    g.stroke(ARRAY_LINK_STROKE);

    const frac = Math.min(1, arrayTicks / ARRAY_DURATION_TICKS);
    const rr = 11 * scale;
    ARRAY_RING_STROKE.color = colors.lockBracket!.color;
    ARRAY_RING_STROKE.width = scale;
    g.moveTo(realFocusXScreen, realFocusYScreen - rr).arc(realFocusXScreen, realFocusYScreen, rr, -Math.PI / 2, -Math.PI / 2 + TAU * frac).stroke(ARRAY_RING_STROKE);
  }
}

function drawWhip(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, sx: number, sy: number, local: boolean): void {
  if (!local) return;
  const { g, scale, colors } = frame;
  const mask = p.upgradeMask;
  const regs = p.overhaulRegs;
  const x = sx * scale;
  const y = sy * scale;

  // Brake Snap ready indicator: forward vanguard chevron ticks ahead of the plane while armed
  if ((mask & BIT_WHIP_BRAKE) !== 0 && regs[SEEKER_RENDER_REG.BRAKE_ARMED] === 1) {
    BRAKE_STROKE.color = colors.lockBracket!.color;
    BRAKE_STROKE.width = 1.5 * scale;
    const cy = y - 16 * scale;
    const span = 10 * scale;
    g.moveTo(x - span, cy + 3 * scale).lineTo(x - span + 3 * scale, cy)
      .moveTo(x + span, cy + 3 * scale).lineTo(x + span - 3 * scale, cy)
      .stroke(BRAKE_STROKE);
  }

  // Volt Overdrive graze aura arc around the plane
  const odTicks = regs[SEEKER_RENDER_REG.OVERDRIVE_TICKS]!;
  if ((mask & BIT_WHIP_OVERDRIVE) !== 0 && odTicks > 0) {
    const r = 18 * scale;
    OVERDRIVE_TRACK_STROKE.color = colors.grazeSpark!.color;
    OVERDRIVE_TRACK_STROKE.width = scale;
    g.circle(x, y, r).stroke(OVERDRIVE_TRACK_STROKE);

    const frac = Math.min(1, odTicks / OVERDRIVE_DURATION_TICKS);
    OVERDRIVE_ARC_STROKE.color = colors.sparkSeekerHot!.color;
    OVERDRIVE_ARC_STROKE.width = 2 * scale;
    g.moveTo(x, y - r).arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * frac).stroke(OVERDRIVE_ARC_STROKE);
  }
}

function drawEscort(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, sx: number, sy: number): void {
  const { g, scale, world, colors } = frame;
  const mask = p.upgradeMask;
  const regs = p.overhaulRegs;

  // Static Screen: translucent slow tethers bridging consecutive trailing pods (`ship -> pod 0 -> ...`)
  if ((mask & BIT_ESCORT_SCREEN) !== 0 && regs[SEEKER_RENDER_REG.LAST_SYNC_TICK]! > 0) {
    const podCount = activePodCount(p);
    SCREEN_STROKE.color = colors.slowedBulletUnderlay!.color;
    SCREEN_STROKE.width = 2 * scale;
    let prevX = sx * scale;
    let prevY = sy * scale;
    for (let k = 0; k < podCount; k++) {
      const kx = podX(frame, p, k, sx) * scale;
      const ky = podY(frame, p, k, sy) * scale;
      g.moveTo(prevX, prevY).lineTo(kx, ky);
      prevX = kx;
      prevY = ky;
    }
    g.stroke(SCREEN_STROKE);
  }

  // Wingmate Link: partner tether when Alive partner is within range, otherwise solo cage slow ring
  if ((mask & BIT_ESCORT_LINK) !== 0) {
    const partner = world.players[p.pilot === 0 ? 1 : 0];
    const partnerLinked =
      partner !== undefined &&
      partner.active &&
      partner.status === 'Alive' &&
      Math.hypot(p.x - partner.x, p.y - partner.y) <= PARTNER_RANGE_FX;
    LINK_STROKE.color = colors.slowedBulletUnderlay!.color;
    if (partnerLinked) {
      LINK_STROKE.width = 1.5 * scale;
      LINK_STROKE.alpha = 0.36;
      const px2 = planeX(partner, frame.alpha) * scale;
      const py2 = planeY(partner, frame.alpha) * scale;
      g.moveTo(sx * scale, sy * scale).lineTo(px2, py2).stroke(LINK_STROKE);
    } else {
      LINK_STROKE.width = scale;
      LINK_STROKE.alpha = 0.28;
      g.circle(sx * scale, sy * scale, ORBIT_RADIUS_PX * scale).stroke(LINK_STROKE);
    }
  }
}

export function drawSeekerOverhauls(frame: OverhaulRenderFrame): void {
  for (const p of frame.world.players) {
    if (!pilotFlies(p, 'wpn_seeker') || p.upgradeMask === 0) continue;
    const sx = planeX(p, frame.alpha);
    const sy = planeY(p, frame.alpha);
    const local = (frame.localPilotMask & (1 << p.pilot)) !== 0;
    if ((p.upgradeMask & (BIT_VECTOR_LOCK | BIT_VECTOR_LATTICE | BIT_VECTOR_ARRAY)) !== 0) {
      drawVector(frame, p, sx, sy, local);
    }
    if ((p.upgradeMask & (BIT_WHIP_BRAKE | BIT_WHIP_OVERDRIVE)) !== 0) {
      drawWhip(frame, p, sx, sy, local);
    }
    if ((p.upgradeMask & (BIT_ESCORT_SCREEN | BIT_ESCORT_LINK)) !== 0) {
      drawEscort(frame, p, sx, sy);
    }
  }
}
