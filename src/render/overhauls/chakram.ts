// Roster v2 — `wpn_chakram` (KX-6 Cobalt Glaive — Kinetic Chakram) Overhaul visuals (L4d, allocation-free).
//   SAWLANCE:  Return Lance focus axis guide (local, focused), Apex Saw hover grind rings around `returnPhase === 1`
//              discs, Glaive Guillotine charge pips (`GUILLOTINE_COUNTER`, local).
//   SLINGSHOT: Catch Surge / Catch Chain tempo charge arc + stack ticks around the plane (local).
//   AEGIS:     Blade Parry return rim glow around `returnPhase === 2` discs, Slipstream Wake slow vortex rings on
//              planted `ANCHOR` shots, Wingmate Relay partner tether / solo guard-blade track.
// Strokes only, all translucent (`alpha < 1`, zero opaque L4 inflation). Allocation-free per frame: hoisted style
// objects, pool scans only.
import { ANCHOR_STATE, SHOT_BEHAVIOR } from '@content/v07SimTypes';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { FX_SCALE } from '@sim/constants';
import type { PlayerState } from '@sim/state/world';
import { OVERHAUL_BITS } from '../overhaulVisuals';
import { drawResponse } from './response';
import { pilotFlies, type OverhaulRenderFrame } from './types';

/** Mirrors `CHAKRAM_REG` in `src/sim/systems/weapons/chakram.ts` (render may not value-import sim systems; pinned in tests). */
export const CHAKRAM_RENDER_REG = {
  CATCH_SURGE_TICKS: 0,
  LAST_CATCH_PAY_TICK: 1,
  TEMPO_STACKS: 2,
  LAST_TEMPO_GAIN_TICK: 3,
  GUILLOTINE_COUNTER: 4,
  LAST_PARTNER_PAY_TICK: 5,
  LAST_TEMPO_MISS_TICK: 6,
  LAST_CATCH_ANY_TICK: 7,
} as const;

const BIT_SAWLANCE_LANCE = OVERHAUL_BITS.chakramSawlanceLance;
const BIT_SAWLANCE_SAW = OVERHAUL_BITS.chakramSawlanceSaw;
const BIT_SAWLANCE_GUILLOTINE = OVERHAUL_BITS.chakramSawlanceGuillotine;
const BIT_SLINGSHOT_CURVE = OVERHAUL_BITS.chakramSlingshotCurve;
const BIT_SLINGSHOT_CHAIN = OVERHAUL_BITS.chakramSlingshotChain;
const BIT_AEGIS_PARRY = OVERHAUL_BITS.chakramAegisParry;
const BIT_AEGIS_WAKE = OVERHAUL_BITS.chakramAegisWake;
const BIT_AEGIS_RELAY = OVERHAUL_BITS.chakramAegisRelay;

const GUILLOTINE_EVERY_NTH = WEAPON_UPGRADES.wu_chakram_sawlance_3.params.everyNth ?? 3;
const CHAIN_DURATION_TICKS = WEAPON_UPGRADES.wu_chakram_slingshot_2.params.durationTicks ?? 180;
/** Mirrors `CHAKRAM_CATCH_SURGE_TICKS` (120t) and `CHAKRAM_TEMPO_MAX_STACKS` (5) in `src/sim/systems/weapons/chakram.ts`. */
const CATCH_SURGE_DURATION_TICKS = 120;
const TEMPO_MAX_STACKS = 5;
const PARTNER_RANGE_FX = WEAPON_UPGRADES.wu_chakram_aegis_3.params.partnerRangeFx ?? 32_768;
const ORBIT_RADIUS_PX = (WEAPON_UPGRADES.wu_chakram_aegis_3.params.orbitRadiusFx ?? 11_264) / FX_SCALE;
const LANCE_GUIDE_LEN_PX = 140;

const LANCE_STROKE = { width: 1, color: 0, alpha: 0.34 };
const PIP_DIM_STROKE = { width: 1, color: 0, alpha: 0.28 };
const PIP_LIT_STROKE = { width: 1, color: 0, alpha: 0.85 };
const SAW_STROKE = { width: 1, color: 0, alpha: 0.68 };
const TEMPO_TRACK_STROKE = { width: 1, color: 0, alpha: 0.14 };
const TEMPO_ARC_STROKE = { width: 1, color: 0, alpha: 0.44 };
const CATCH_POCKET_BACKING_STROKE = { width: 3, color: 0, alpha: 0.6 };
const CATCH_POCKET_STROKE = { width: 1.5, color: 0, alpha: 0.65 };
const CATCH_POCKET_X = [0, 0];
const CATCH_POCKET_DY = [0, 0];
const CATCH_POCKET_DIAMOND_PX = 7;
const CATCH_POCKET_TICK_PX = 3;
const CATCH_POCKET_PULSE_DY_PX = 70;
/** Under Curve Pull (`SLINGSHOT I+`), discs curve toward the ship so only show the linear landing diamond once `dy <= 52 px`. */
const CATCH_POCKET_CURVE_MAX_DY_PX = 52;
const PARRY_STROKE = { width: 1, color: 0, alpha: 0.56 };
const WAKE_STROKE = { width: 1, color: 0, alpha: 0.4 };
const WAKE_SWIRL_STROKE = { width: 1, color: 0, alpha: 0.36 };
const RELAY_STROKE = { width: 1, color: 0, alpha: 0.34 };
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

function drawPilotCues(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, sx: number, sy: number, local: boolean): void {
  const { g, scale, world, colors } = frame;
  const mask = p.upgradeMask;
  const regs = p.overhaulRegs;
  const cx = (p.echoTicks > 0 ? px(p.echoX) : sx) * scale;
  const cy = (p.echoTicks > 0 ? px(p.echoY) : sy) * scale;
  const x = sx * scale;
  const y = sy * scale;

  // SAWLANCE I — Return Lance focus axis guide (local, focused)
  if (local && p.focused && (mask & BIT_SAWLANCE_LANCE) !== 0) {
    const topY = cy - LANCE_GUIDE_LEN_PX * scale;
    const halfW = 10 * scale;
    LANCE_STROKE.color = colors.sparkChakram!.color;
    LANCE_STROKE.width = scale;
    g.moveTo(cx - halfW, cy - 10 * scale).lineTo(cx - halfW * 0.55, topY)
      .moveTo(cx + halfW, cy - 10 * scale).lineTo(cx + halfW * 0.55, topY)
      .moveTo(cx - 5 * scale, topY).lineTo(cx + 5 * scale, topY)
      .stroke(LANCE_STROKE);
  }

  // SAWLANCE III — Glaive Guillotine charge pips (`GUILLOTINE_COUNTER`, local)
  const counter = regs[CHAKRAM_RENDER_REG.GUILLOTINE_COUNTER]!;
  if (local && (mask & BIT_SAWLANCE_GUILLOTINE) !== 0 && (p.focused || counter > 0)) {
    const pipR = 15 * scale;
    const span = 0.72;
    const start = -Math.PI / 2 - span * 0.5;
    const seg = span / GUILLOTINE_EVERY_NTH;
    const gap = 0.08;
    let dimAny = false;
    for (let k = 0; k < GUILLOTINE_EVERY_NTH; k++) {
      if (k < counter) continue;
      const a0 = start + k * seg + gap * 0.5;
      const a1 = start + (k + 1) * seg - gap * 0.5;
      g.moveTo(x + Math.cos(a0) * pipR, y + Math.sin(a0) * pipR).arc(x, y, pipR, a0, a1);
      dimAny = true;
    }
    if (dimAny) {
      PIP_DIM_STROKE.color = colors.sparkChakram!.color;
      PIP_DIM_STROKE.width = 1.5 * scale;
      g.stroke(PIP_DIM_STROKE);
    }
    if (counter > 0) {
      for (let k = 0; k < Math.min(counter, GUILLOTINE_EVERY_NTH); k++) {
        const a0 = start + k * seg + gap * 0.5;
        const a1 = start + (k + 1) * seg - gap * 0.5;
        g.moveTo(x + Math.cos(a0) * pipR, y + Math.sin(a0) * pipR).arc(x, y, pipR, a0, a1);
      }
      PIP_LIT_STROKE.color = colors.sparkChakramHot!.color;
      PIP_LIT_STROKE.width = (counter >= GUILLOTINE_EVERY_NTH - 1 ? 2.5 : 2) * scale;
      g.stroke(PIP_LIT_STROKE);
    }
  }

  // Base Kinetic Tempo & Catch Chain tempo charge arc + 1..5 stack ticks around plane (local, active even at mask 0)
  const tempoStacks = Math.min(TEMPO_MAX_STACKS, Math.max(0, regs[CHAKRAM_RENDER_REG.TEMPO_STACKS]!));
  const tempoTicks = regs[CHAKRAM_RENDER_REG.CATCH_SURGE_TICKS]!;
  if (local && tempoStacks > 0 && tempoTicks > 0) {
    const r = 19 * scale;
    const maxHold = (mask & BIT_SLINGSHOT_CHAIN) !== 0 ? CHAIN_DURATION_TICKS : CATCH_SURGE_DURATION_TICKS;
    const frac = Math.min(1, tempoTicks / maxHold);
    TEMPO_TRACK_STROKE.color = colors.sparkChakram!.color;
    TEMPO_TRACK_STROKE.width = scale;
    g.circle(x, y, r).stroke(TEMPO_TRACK_STROKE);

    TEMPO_ARC_STROKE.color = tempoStacks >= 4 ? colors.sparkChakramHot!.color : colors.sparkChakram!.color;
    TEMPO_ARC_STROKE.width = (tempoStacks >= 5 ? 2 : tempoStacks >= 3 ? 1.5 : 1) * scale;
    g.moveTo(x, y - r).arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
    for (let s = 0; s < tempoStacks; s++) {
      const a = Math.PI / 2 + (s - (tempoStacks - 1) * 0.5) * 0.28;
      g.moveTo(x + Math.cos(a) * (r - 2 * scale), y + Math.sin(a) * (r - 2 * scale))
        .lineTo(x + Math.cos(a) * (r + 3 * scale), y + Math.sin(a) * (r + 3 * scale));
    }
    g.stroke(TEMPO_ARC_STROKE);
  }

  // Base Return Catch-Pocket reticle: crisp cobalt-white 7 px landing diamond + inner horizontal tick at pilot
  // altitude for up to 2 nearest off-lane incoming core blades (|landX - sx| > 10 px, local only, allocation-free).
  if (local) {
    const curvePull = (mask & BIT_SLINGSHOT_CURVE) !== 0;
    let pocketCount = 0;
    CATCH_POCKET_DY[0] = 1e9;
    CATCH_POCKET_DY[1] = 1e9;
    for (const s of world.pools.playerShots) {
      if (!s.active || s.pilot !== p.pilot || s.weaponId !== 'wpn_chakram') continue;
      if (s.shotBehavior !== SHOT_BEHAVIOR.STANDARD || s.isInterceptor || s.returnPhase !== 2 || s.vy <= 0) continue;
      if (s.shotClass > 1 && s.shotClass !== 4) continue;
      const sPy = px(s.prevY + (s.y - s.prevY) * frame.alpha);
      const dy = sy - sPy;
      if (dy <= 6 || (curvePull && dy > CATCH_POCKET_CURVE_MAX_DY_PX)) continue;
      const sPx = px(s.prevX + (s.x - s.prevX) * frame.alpha);
      const landX = sPx + (s.vx / s.vy) * dy;
      if (landX < 8 || landX > 262 || Math.abs(landX - sx) <= 10) continue;
      if (dy < CATCH_POCKET_DY[0]!) {
        if (pocketCount > 0) {
          CATCH_POCKET_DY[1] = CATCH_POCKET_DY[0]!;
          CATCH_POCKET_X[1] = CATCH_POCKET_X[0]!;
          pocketCount = 2;
        } else {
          pocketCount = 1;
        }
        CATCH_POCKET_DY[0] = dy;
        CATCH_POCKET_X[0] = landX;
      } else if (dy < CATCH_POCKET_DY[1]!) {
        CATCH_POCKET_DY[1] = dy;
        CATCH_POCKET_X[1] = landX;
        pocketCount = 2;
      }
    }
    if (pocketCount > 0) {
      const d = CATCH_POCKET_DIAMOND_PX * scale;
      const tickHalf = CATCH_POCKET_TICK_PX * scale;
      const pulseWave = frame.reducedMotion || frame.reducedFlash ? 1 : 0.5 + 0.5 * Math.sin(frame.vfxTick * 0.35);
      CATCH_POCKET_BACKING_STROKE.color = colors.ordnanceOutline!.color;
      CATCH_POCKET_BACKING_STROKE.width = 3 * scale;
      CATCH_POCKET_STROKE.color = colors.sparkChakramHot!.color;
      CATCH_POCKET_STROKE.width = 1.5 * scale;
      for (let i = 0; i < pocketCount; i++) {
        const lx = CATCH_POCKET_X[i]! * scale;
        const dy = CATCH_POCKET_DY[i]!;
        const fgAlpha =
          dy < CATCH_POCKET_PULSE_DY_PX
            ? 0.65 + 0.13 * (1 - dy / CATCH_POCKET_PULSE_DY_PX) * (0.5 + 0.5 * pulseWave)
            : 0.65;
        CATCH_POCKET_BACKING_STROKE.alpha = fgAlpha * 0.92;
        g.moveTo(lx, y - d)
          .lineTo(lx + d, y)
          .lineTo(lx, y + d)
          .lineTo(lx - d, y)
          .lineTo(lx, y - d)
          .moveTo(lx - tickHalf, y)
          .lineTo(lx + tickHalf, y)
          .stroke(CATCH_POCKET_BACKING_STROKE);
        CATCH_POCKET_STROKE.alpha = fgAlpha;
        g.moveTo(lx, y - d)
          .lineTo(lx + d, y)
          .lineTo(lx, y + d)
          .lineTo(lx - d, y)
          .lineTo(lx, y - d)
          .moveTo(lx - tickHalf, y)
          .lineTo(lx + tickHalf, y)
          .stroke(CATCH_POCKET_STROKE);
      }
    }
  }

  // AEGIS III — Wingmate Relay partner tether & guard-blade orbit track
  if ((mask & BIT_AEGIS_RELAY) !== 0) {
    const partner = world.players[p.pilot === 0 ? 1 : 0];
    const partnerLinked =
      partner !== undefined &&
      partner.active &&
      partner.status === 'Alive' &&
      Math.hypot(p.x - partner.x, p.y - partner.y) <= PARTNER_RANGE_FX;
    RELAY_STROKE.color = colors.sparkChakram!.color;
    if (partnerLinked) {
      const px2 = planeX(partner, frame.alpha) * scale;
      const py2 = planeY(partner, frame.alpha) * scale;
      RELAY_STROKE.width = 1.5 * scale;
      RELAY_STROKE.alpha = 0.36;
      g.moveTo(x, y).lineTo(px2, py2).stroke(RELAY_STROKE);
      RELAY_STROKE.width = scale;
      RELAY_STROKE.alpha = 0.22;
      g.circle(px2, py2, ORBIT_RADIUS_PX * scale).stroke(RELAY_STROKE);
    } else {
      RELAY_STROKE.width = scale;
      RELAY_STROKE.alpha = 0.24;
      g.circle(x, y, ORBIT_RADIUS_PX * scale).stroke(RELAY_STROKE);
    }
  }
}

export function drawChakramOverhauls(frame: OverhaulRenderFrame): void {
  const { g, scale, world, colors, alpha } = frame;
  let activePilotMask = 0;
  let sawMask = 0;
  let parryMask = 0;
  let wakeMask = 0;

  for (const p of world.players) {
    if (!pilotFlies(p, 'wpn_chakram')) continue;
    const bit = 1 << p.pilot;
    activePilotMask |= bit;
    if ((p.upgradeMask & BIT_SAWLANCE_SAW) !== 0) sawMask |= bit;
    if ((p.upgradeMask & BIT_AEGIS_PARRY) !== 0) parryMask |= bit;
    if ((p.upgradeMask & BIT_AEGIS_WAKE) !== 0) wakeMask |= bit;
    drawPilotCues(frame, p, planeX(p, alpha), planeY(p, alpha), (frame.localPilotMask & bit) !== 0);
  }

  if (activePilotMask === 0 || (sawMask | parryMask | wakeMask) === 0) return;

  const spin = frame.reducedMotion ? 0 : (frame.vfxTick * 0.25) % TAU;
  let sawCount = 0;
  let parryCount = 0;
  let wakeRings = 0;

  // Pass 1: Apex Saw hover grind rings (`returnPhase === 1`, strictly gated on focused Sawlance II+ shots matching sim)
  if (sawMask !== 0) {
    for (const s of world.pools.playerShots) {
      if (!s.active || s.weaponId !== 'wpn_chakram' || (sawMask & (1 << s.pilot)) === 0) continue;
      if (s.shotBehavior !== SHOT_BEHAVIOR.STANDARD || s.isInterceptor || s.returnPhase !== 1) continue;
      if (!s.firedFocused || (s.upgradeMask & BIT_SAWLANCE_SAW) === 0) continue;
      const sx = px(s.x) * scale;
      const sy = px(s.y) * scale;
      const r = (Math.max(7, px(s.radiusFx)) + 4) * scale;
      g.circle(sx, sy, r);
      for (let k = 0; k < 4; k++) {
        const a = spin + k * (Math.PI / 2);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        g.moveTo(sx + ca * r, sy + sa * r).lineTo(sx + ca * (r + 4 * scale) - sa * 2 * scale, sy + sa * (r + 4 * scale) + ca * 2 * scale);
      }
      sawCount++;
    }
    if (sawCount > 0) {
      SAW_STROKE.color = colors.sparkChakramHot!.color;
      SAW_STROKE.width = 1.5 * scale;
      g.stroke(SAW_STROKE);
    }
  }

  // Pass 2: Blade Parry return rim glow (`returnPhase === 2`) & reflected ordnance response trails
  if (parryMask !== 0) {
    for (const s of world.pools.playerShots) {
      if (!s.active || s.weaponId !== 'wpn_chakram' || (parryMask & (1 << s.pilot)) === 0) continue;
      if (s.shotBehavior !== SHOT_BEHAVIOR.STANDARD || s.isInterceptor) continue;
      if (s.returnPhase !== 2 || s.isShrapnel || s.genDepth > 0) continue;
      const sx = px(s.prevX + (s.x - s.prevX) * alpha) * scale;
      const sy = px(s.prevY + (s.y - s.prevY) * alpha) * scale;
      const r = (Math.max(6, px(s.radiusFx)) + 3) * scale;
      g.circle(sx, sy, r);
      parryCount++;
    }
    if (parryCount > 0) {
      PARRY_STROKE.color = colors.sparkChakramHot!.color;
      PARRY_STROKE.width = 1.5 * scale;
      g.stroke(PARRY_STROKE);
    }
    for (const s of world.pools.playerShots) {
      if (!s.active || s.weaponId !== 'wpn_chakram' || (parryMask & (1 << s.pilot)) === 0) continue;
      if (s.shotBehavior !== SHOT_BEHAVIOR.STANDARD || s.isInterceptor || s.isBombShrapnel) continue;
      if (s.isShrapnel || s.genDepth > 0) {
        drawResponse(frame, s, false);
      }
    }
  }

  // Pass 3: Slipstream Wake slow vortex rings (planted `ANCHOR` shots, capped <= 0.40 alpha)
  if (wakeMask !== 0) {
    const vortexSpin = frame.reducedMotion || frame.reducedFlash ? 0 : (frame.vfxTick * 0.12) % TAU;
    for (const s of world.pools.playerShots) {
      if (!s.active || s.weaponId !== 'wpn_chakram' || (wakeMask & (1 << s.pilot)) === 0) continue;
      if (s.shotBehavior !== SHOT_BEHAVIOR.ANCHOR || s.anchorState !== ANCHOR_STATE.PLANTED) continue;
      const ax = px(s.x) * scale;
      const ay = px(s.y) * scale;
      const r = Math.max(8, px(s.anchorRadiusFx)) * scale;
      g.circle(ax, ay, r);
      wakeRings++;
    }
    if (wakeRings > 0) {
      WAKE_STROKE.color = colors.slowedBulletUnderlay!.color;
      WAKE_STROKE.width = 1.5 * scale;
      g.stroke(WAKE_STROKE);

      for (const s of world.pools.playerShots) {
        if (!s.active || s.weaponId !== 'wpn_chakram' || (wakeMask & (1 << s.pilot)) === 0) continue;
        if (s.shotBehavior !== SHOT_BEHAVIOR.ANCHOR || s.anchorState !== ANCHOR_STATE.PLANTED) continue;
        const ax = px(s.x) * scale;
        const ay = px(s.y) * scale;
        const sr = Math.max(5, px(s.anchorRadiusFx) * 0.6) * scale;
        for (let k = 0; k < 2; k++) {
          const a0 = vortexSpin + k * Math.PI;
          g.moveTo(ax + Math.cos(a0) * sr, ay + Math.sin(a0) * sr).arc(ax, ay, sr, a0, a0 + 1.35);
        }
      }
      WAKE_SWIRL_STROKE.color = colors.sparkChakram!.color;
      WAKE_SWIRL_STROKE.width = scale;
      g.stroke(WAKE_SWIRL_STROKE);
    }
  }
}
