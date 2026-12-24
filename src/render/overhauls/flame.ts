// Overhauls v4 — `wpn_flame` (HG-9 Iron Bastion) Breach Flak Cannon Overhaul visuals
// (docs/plans/bulwark-iron-bastion-revamp.md §4). Gunmetal Steel + Solar Brass / Tungsten White-Gold theme.
//
//   BARRAGE   Recoil Drive: subtle brass recoil-drive thruster flare while pushing forward (`UP`);
//             Shrapnel Craters: brass-rimmed impact craters glued to the scroll.
//             Flak Beacons: a charge arc at the flak wall while the local pilot holds still or holds Focus (the beacon
//             sprite is L5).
//             Iron Curtain: a taut steel-brass concussion barrier along every link between consecutive beacons; a boss
//             part the barrier crosses glows with a tungsten-brass lock ring, a part with only a beacon a dimmer one.
//   BREACH    Overpressure / Bunker Buster: every pressure-charged shell carries a core that brightens step by step
//             with its stamped pressure (4 / 8 readable steps); a nose pressure gauge (local pilots) fills with held
//             Focus and stays up while cooling unfocused (dimmer), full Bunker Buster = tungsten ring;
//             fractured units flicker tungsten-gold. Shrapnel bursts are the sim's `plasma_burst` proc. Everything here
//             is translucent L4d vector work, so opaque player-fire core coverage never moves.
//   BASTION   Flak Screen / Counter-Battery: a concussive flak pulse expands to 96 px. Aegis Flak Ring: a faint 56 px
//             steel-brass track of the shield ring (owner- or midpoint-centred, wider while the partner link holds); it
//             flares, and the boss part it reaches gets a lock ring, while the ring touches a boss part.
//
// Allocation-free per frame: hoisted style objects and a fixed 4-slot anchor scratch.
import { getWeaponTier } from '@content/types';
import { WEAPONS } from '@content/weapons';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { FX_SCALE } from '@sim/constants';
import { ANCHOR_STATE, SHOT_BEHAVIOR } from '@content/v07SimTypes';
import type { PlayerShotSlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import { drawResponse } from './response';
import { pilotFlies, type OverhaulRenderFrame } from './types';

const WEAPON_ID = 'wpn_flame' as const;
const LANCE_2 = WEAPON_UPGRADES.wu_flame_lance_2.params;
const LANCE_3 = WEAPON_UPGRADES.wu_flame_lance_3.params;
const NAPALM_2 = WEAPON_UPGRADES.wu_flame_napalm_2.params;
const NAPALM_3 = WEAPON_UPGRADES.wu_flame_napalm_3.params;
const BACKDRAFT_1 = WEAPON_UPGRADES.wu_flame_backdraft_1.params;
const BACKDRAFT_2 = WEAPON_UPGRADES.wu_flame_backdraft_2.params;
const AEGIS = WEAPON_UPGRADES.wu_flame_backdraft_3.params;
const BIT = {
  lance1: 1 << WEAPON_UPGRADES.wu_flame_lance_1.bit,
  lance2: 1 << WEAPON_UPGRADES.wu_flame_lance_2.bit,
  lance3: 1 << WEAPON_UPGRADES.wu_flame_lance_3.bit,
  napalm1: 1 << WEAPON_UPGRADES.wu_flame_napalm_1.bit,
  napalm2: 1 << WEAPON_UPGRADES.wu_flame_napalm_2.bit,
  napalm3: 1 << WEAPON_UPGRADES.wu_flame_napalm_3.bit,
  backdraft1: 1 << WEAPON_UPGRADES.wu_flame_backdraft_1.bit,
  backdraft2: 1 << WEAPON_UPGRADES.wu_flame_backdraft_2.bit,
  backdraft3: 1 << WEAPON_UPGRADES.wu_flame_backdraft_3.bit,
} as const;
// Mirrors of the sim Overpressure model (`src/sim/systems/weapons/flame.ts`): render may not value-import sim systems.
const HEAT_STEP_DAMAGE_BPS = 2_500;
const HEAT_MAX_2 = Math.max(1, Math.floor((LANCE_2.rampMaxBps ?? 10_000) / HEAT_STEP_DAMAGE_BPS));
const HEAT_MAX_3 = Math.max(1, Math.floor((LANCE_3.rampMaxBps ?? 20_000) / HEAT_STEP_DAMAGE_BPS));
const STILL_HOLD_TICKS = NAPALM_2.stillHoldTicks ?? 12;
/** Sim flame registers (`p.overhaulRegs`): pressure steps, beacon hold, next flak pulse tick, forward push. */
const REG_HEAT_STEPS = 2;
const REG_PLANT_HOLD = 4;
const REG_PULSE_NEXT_TICK = 6;
const REG_FORWARD_PUSH = 7;
const PULSE_TICKS = 14;
const LINK_HALF_WIDTH_PX = (NAPALM_3.linkWidthFx ?? 2_048) / FX_SCALE;
/** Aegis shield hit radius (the sim's shared orbiter radius, 3 px). */
const AEGIS_CUTTER_RADIUS_PX = 3;
const TWO_PI = Math.PI * 2;

const GLOW = { width: 1, color: 0, alpha: 1 };
const CORE = { width: 1, color: 0, alpha: 1 };
const FILL = { color: 0, alpha: 1 };
const LINK_ANCHORS: (PlayerShotSlot | null)[] = [null, null, null, null];

const px = (v: number): number => v / FX_SCALE;

function interpX(p: Readonly<PlayerState>, alpha: number): number {
  return px(p.prevX + (p.x - p.prevX) * alpha);
}

function interpY(p: Readonly<PlayerState>, alpha: number): number {
  return px(p.prevY + (p.y - p.prevY) * alpha);
}

/** The pilot's planted beacons oldest → newest into `LINK_ANCHORS` (mirrors the sim's Iron Curtain link order). */
function collectAnchors(world: Readonly<WorldState>, pilot: number): number {
  let n = 0;
  for (const s of world.pools.playerShots) {
    if (!s.active || s.pilot !== pilot || s.shotBehavior !== SHOT_BEHAVIOR.ANCHOR || s.anchorState !== ANCHOR_STATE.PLANTED) continue;
    if (n >= LINK_ANCHORS.length) break;
    let i = n;
    while (i > 0 && LINK_ANCHORS[i - 1]!.spawnedTick > s.spawnedTick) {
      LINK_ANCHORS[i] = LINK_ANCHORS[i - 1]!;
      i -= 1;
    }
    LINK_ANCHORS[i] = s;
    n += 1;
  }
  return n;
}

function drawPatches(frame: OverhaulRenderFrame, pilot: number): void {
  const { g, scale, colors, world, alpha } = frame;
  const scrollPx = px(world.timeline.scrollSpeedFx) * (1 - alpha);
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== 'napalm' || h.pilot !== pilot) continue;
    const life = h.maxTicks > 0 ? Math.min(1, (h.remainingTicks / h.maxTicks) * 1.5) : 1;
    const rx = px(h.x) * scale;
    const ry = (px(h.y) - scrollPx) * scale;
    const r = px(h.radiusFx) * scale;
    GLOW.width = 2 * scale;
    GLOW.color = colors.torchEmber!.color;
    GLOW.alpha = 0.28 * life;
    g.circle(rx, ry, r).stroke(GLOW);
    FILL.color = colors.torchEmberHot!.color;
    for (let k = 0; k < 3; k++) {
      const phase = (frame.vfxTick + h.uid * 7 + k * 5) & 15;
      const a = (k / 3) * TWO_PI + (frame.reducedMotion ? 0 : phase * 0.08);
      FILL.alpha = (frame.reducedFlash ? 0.4 : 0.25 + 0.03 * phase) * life;
      g.circle(rx + Math.cos(a) * r * 0.6, ry + Math.sin(a) * r * 0.6, scale).fill(FILL);
    }
  }
}

/** Recoil Drive (`wu_flame_napalm_1`): subtle crisp brass thruster flare when pushing forward (`UP`). */
function drawRecoilDrive(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  if (p.status !== 'Alive' || (p.overhaulRegs[REG_FORWARD_PUSH] ?? 0) === 0) return;
  const { g, scale, colors, alpha } = frame;
  const rx = interpX(p, alpha) * scale;
  const ry = (interpY(p, alpha) + 12) * scale;
  const pulse = frame.reducedFlash ? 0 : (frame.vfxTick & 3) * 0.05;
  const len = (frame.reducedMotion ? 5 : 5 + ((frame.vfxTick >> 1) & 3)) * scale;
  GLOW.width = 3 * scale;
  GLOW.color = colors.torchRing!.color;
  GLOW.alpha = 0.34 + pulse;
  g.moveTo(rx - 5 * scale, ry).lineTo(rx - 5 * scale, ry + len).moveTo(rx + 5 * scale, ry).lineTo(rx + 5 * scale, ry + len).stroke(GLOW);
  CORE.width = scale;
  CORE.color = colors.sparkTorchCrest!.color;
  CORE.alpha = 0.65;
  g.moveTo(rx - 5 * scale, ry).lineTo(rx - 5 * scale, ry + len * 0.65).moveTo(rx + 5 * scale, ry).lineTo(rx + 5 * scale, ry + len * 0.65).stroke(CORE);
}

function drawFirewall(frame: OverhaulRenderFrame, pilot: number): void {
  const { g, scale, colors, world } = frame;
  const n = collectAnchors(world, pilot);
  const flicker = frame.reducedFlash ? 0 : ((frame.vfxTick >> 1) & 3) * 0.05;
  for (let i = 1; i < n; i++) {
    const a = LINK_ANCHORS[i - 1]!;
    const b = LINK_ANCHORS[i]!;
    const ax = px(a.x) * scale;
    const ay = px(a.y) * scale;
    const bx = px(b.x) * scale;
    const by = px(b.y) * scale;
    GLOW.width = 6 * scale;
    GLOW.color = colors.sparkTorch!.color;
    GLOW.alpha = 0.22 + flicker;
    g.moveTo(ax, ay).lineTo(bx, by).stroke(GLOW);
    CORE.width = 1.5 * scale;
    CORE.color = colors.sparkTorchCrest!.color;
    CORE.alpha = 0.62;
    g.moveTo(ax, ay).lineTo(bx, by).stroke(CORE);
    // Concussive flak-barrier ticks pulsing along the Iron Curtain link.
    if (frame.reducedMotion) continue;
    const segs = 6;
    for (let k = 1; k < segs; k++) {
      const t = k / segs;
      const tx = ax + (bx - ax) * t;
      const ty = ay + (by - ay) * t;
      const h = (2 + ((frame.vfxTick + k * 3 + a.uid) & 3)) * scale;
      g.moveTo(tx - scale, ty).lineTo(tx, ty - h).lineTo(tx + scale, ty);
    }
    g.stroke(CORE);
  }
  // Walled boss parts (the Iron Curtain boss condition): a barrier across the part = full lock, beacon on it = half.
  if (n > 0) {
    for (const e of world.pools.enemies) {
      if (!e.active || e.hpSub <= 0 || e.bossPartId === null) continue;
      const ex = px(e.x);
      const ey = px(e.y);
      const er = px(e.radiusFx);
      let strength = 0;
      for (let i = 0; i < n && strength < 1; i++) {
        const a = LINK_ANCHORS[i]!;
        const ar = px(a.anchorRadiusFx) + er;
        if (strength === 0 && (px(a.x) - ex) ** 2 + (px(a.y) - ey) ** 2 <= ar * ar) strength = 0.5;
        if (i > 0) {
          const b = LINK_ANCHORS[i - 1]!;
          const lr = LINK_HALF_WIDTH_PX + er;
          if (segDistSq(px(b.x), px(b.y), px(a.x), px(a.y), ex, ey) <= lr * lr) strength = 1;
        }
      }
      if (strength > 0) drawBossBite(frame, e, strength);
    }
  }
  for (let i = 0; i < n; i++) LINK_ANCHORS[i] = null;
}

/** Exact tier flak-wall reach (`115–180 px` from the nose): strictly unchanged under Focus (zero Focus range crutch). */
function tipReachPx(p: Readonly<PlayerState>): number {
  const cap = getWeaponTier(WEAPONS.wpn_flame, p.weaponLevel).hardRangeCapFx ?? WEAPONS.wpn_flame.hardRangeCapFx ?? 0;
  return px(cap);
}

/** Squared distance (px²) from (`x`, `y`) to the segment `a`–`b` (float mirror of the sim's segment test). */
function segDistSq(ax: number, ay: number, bx: number, by: number, x: number, y: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
  const ex = ax + dx * t - x;
  const ey = ay + dy * t - y;
  return ex * ex + ey * ey;
}

/** A pulsing steel-brass lock ring around boss part `e`: the Iron Bastion boss condition is met (`strength` 0.5 or 1). */
function drawBossBite(frame: OverhaulRenderFrame, e: Readonly<{ x: number; y: number; radiusFx: number; uid: number }>, strength: number): void {
  const { g, scale, colors } = frame;
  const pulse = frame.reducedFlash ? 0 : ((frame.vfxTick + e.uid) >> 2) & 1;
  GLOW.width = 3 * scale;
  GLOW.color = colors.sparkTorch!.color;
  GLOW.alpha = (0.14 + 0.06 * pulse) * strength;
  const r = (px(e.radiusFx) + 3) * scale;
  g.circle(px(e.x) * scale, px(e.y) * scale, r).stroke(GLOW);
  CORE.width = scale;
  CORE.color = colors.sparkTorchCrest!.color;
  CORE.alpha = 0.45 * strength;
  g.circle(px(e.x) * scale, px(e.y) * scale, r).stroke(CORE);
}

function drawStillCharge(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const held = p.overhaulRegs[REG_PLANT_HOLD] ?? 0;
  if (held <= 0 || held >= STILL_HOLD_TICKS) return;
  const { g, scale, colors, alpha } = frame;
  const rx = interpX(p, alpha) * scale;
  const ry = (interpY(p, alpha) - tipReachPx(p)) * scale;
  // A dark socket preserves the brass planting sweep on snow and over active flak bursts.
  GLOW.width = 4 * scale;
  GLOW.color = colors.slagBase!.color;
  GLOW.alpha = 0.8;
  g.circle(rx, ry, 7 * scale).stroke(GLOW);
  CORE.width = 2 * scale;
  CORE.color = colors.sparkTorchCrest!.color;
  CORE.alpha = 0.95;
  const sweep = (held / STILL_HOLD_TICKS) * TWO_PI;
  g.moveTo(rx, ry - 7 * scale).arc(rx, ry, 7 * scale, -Math.PI / 2, -Math.PI / 2 + sweep).stroke(CORE);
}

/** Overpressure ceiling of the pilot's BREACH build (0 below Overpressure). */
function heatMax(mask: number): number {
  if ((mask & BIT.lance3) !== 0) return HEAT_MAX_3;
  return (mask & BIT.lance2) !== 0 ? HEAT_MAX_2 : 0;
}

/** Live Overpressure of the pilot (the sim's pressure register, which the next volley stamps). */
function pilotHeat(p: Readonly<PlayerState>, max: number): number {
  if (max === 0) return 0;
  return Math.max(0, Math.min(max, p.overhaulRegs[REG_HEAT_STEPS] ?? 0));
}

/**
 * Nose Overpressure gauge (local pilots): one brass pip per pressure step, brightening to tungsten white at cap;
 * full Bunker Buster adds a hot tungsten ring. Shows while Focus is held and, dimmer, while pressure cools unfocused.
 */
function drawHeatGauge(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, max: number): void {
  const heat = pilotHeat(p, max);
  if (!p.focused && heat === 0) return;
  const dim = p.focused ? 1 : 0.6;
  const { g, scale, colors, alpha } = frame;
  const rx = interpX(p, alpha) * scale;
  const ry = (interpY(p, alpha) - 14) * scale;
  const pitch = 3;
  const x0 = rx - ((max * pitch - 1) / 2) * scale;
  for (let k = 0; k < max; k++) {
    const lit = k < heat;
    FILL.color = lit && heat === max ? colors.sparkHot!.color : lit ? colors.torchEmberHot!.color : colors.torchEmber!.color;
    FILL.alpha = (lit ? 0.85 : 0.25) * dim;
    g.rect(x0 + k * pitch * scale, ry - (lit ? scale : 0), 2 * scale, (lit ? 3 : 2) * scale).fill(FILL);
  }
  if (heat === max && (p.upgradeMask & BIT.lance3) !== 0) {
    CORE.width = scale;
    CORE.color = colors.sparkHot!.color;
    CORE.alpha = (frame.reducedFlash ? 0.5 : 0.4 + 0.2 * ((frame.vfxTick >> 2) & 1)) * dim;
    g.circle(rx, ry - 4 * scale, 4 * scale).stroke(CORE);
  }
}

/**
 * Overpressure shells: a translucent tungsten core over every charged primary that brightens step by step with its
 * stamped pressure (solar brass at step 1, tungsten white at full pressure).
 */
function drawHeatedJets(frame: OverhaulRenderFrame, pilot: number): void {
  const { g, scale, colors, alpha } = frame;
  for (const s of frame.world.pools.playerShots) {
    // The sim stamps BREACH pressure as the shot's Overhaul condition level (`steps × 10_000 / maxSteps`).
    if (!s.active || s.pilot !== pilot || s.conditionBps <= 0 || s.genDepth !== 0 || s.shotBehavior !== SHOT_BEHAVIOR.STANDARD) continue;
    const t = Math.min(1, s.conditionBps / 10_000);
    const x = px(s.prevX + (s.x - s.prevX) * alpha) * scale;
    const y = px(s.prevY + (s.y - s.prevY) * alpha) * scale;
    const r = (1 + 1.5 * t) * scale;
    FILL.color = colors.torchEmberHot!.color;
    FILL.alpha = 0.2 + 0.25 * t;
    g.circle(x, y, r + scale).fill(FILL);
    FILL.color = colors.sparkHot!.color;
    FILL.alpha = 0.1 + 0.6 * t;
    g.circle(x, y, r).fill(FILL);
  }
}

/** Bunker Buster: fractured units this pilot tagged flicker tungsten-gold (the generic L5 fracture embers sit underneath). */
function drawWhiteHeatBurns(frame: OverhaulRenderFrame, pilot: number): void {
  const { g, scale, colors } = frame;
  for (const e of frame.world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.burnTicks <= 0 || e.burnPilot !== pilot || e.bossPartId !== null) continue;
    const x = px(e.x) * scale;
    const y = px(e.y) * scale;
    const r = (px(e.radiusFx) + 2) * scale;
    const phase = frame.reducedFlash ? 0 : (frame.vfxTick + e.uid * 5) & 7;
    CORE.width = scale;
    CORE.color = (phase & 2) === 0 ? colors.sparkHot!.color : colors.torchEmberHot!.color;
    CORE.alpha = frame.reducedFlash ? 0.35 : 0.2 + 0.05 * phase;
    g.circle(x, y, r).stroke(CORE);
    if (frame.reducedMotion) continue;
    FILL.color = colors.sparkHot!.color;
    FILL.alpha = 0.5;
    const a = (phase / 8) * TWO_PI;
    g.circle(x + Math.cos(a) * r * 0.7, y - Math.abs(Math.sin(a)) * r * 0.9, scale).fill(FILL);
  }
}

/**
 * Aegis Flak Ring: a faint steel-brass track of the shield ring (owner-centred at 56 px, or midpoint-centred and wider
 * while the partner is within 96 px); while the ring reaches a boss part it flares and the part gets a lock ring.
 */
function drawAegisRing(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  if (p.status !== 'Alive') return;
  const world = frame.world;
  const { g, scale, colors, alpha } = frame;
  const partner = world.players[p.pilot === 0 ? 1 : 0];
  const base = AEGIS.orbitRadiusFx ?? 14_336;
  let rFx = base;
  let cx = interpX(p, alpha);
  let cy = interpY(p, alpha);
  let linked = false;
  if (partner.active && partner.status === 'Alive') {
    const dx = partner.x - p.x;
    const dy = partner.y - p.y;
    const range = AEGIS.partnerRangeFx ?? 24_576;
    if (dx * dx + dy * dy <= range * range) {
      linked = true;
      rFx = Math.min(AEGIS.orbitRadiusMaxFx ?? 22_528, base + (Math.floor(Math.sqrt(dx * dx + dy * dy)) >> 1));
      cx = (cx + interpX(partner, alpha)) / 2;
      cy = (cy + interpY(partner, alpha)) / 2;
    }
  }
  const r = px(rFx);
  let onBoss = false;
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.bossPartId === null) continue;
    const reach = r + px(e.radiusFx) + AEGIS_CUTTER_RADIUS_PX;
    if ((px(e.x) - cx) ** 2 + (px(e.y) - cy) ** 2 > reach * reach) continue;
    onBoss = true;
    drawBossBite(frame, e, 1);
  }
  GLOW.width = (onBoss ? 2 : 1) * scale;
  GLOW.color = onBoss ? colors.sparkTorchCrest!.color : colors.torchRing!.color;
  GLOW.alpha = onBoss ? (frame.reducedFlash ? 0.4 : 0.35 + 0.1 * ((frame.vfxTick >> 2) & 1)) : linked ? 0.2 : 0.12;
  g.circle(cx * scale, cy * scale, r * scale).stroke(GLOW);
}

/** One translucent brass-tungsten edge per Flak Screen pulse. Reduced motion marks the full radius without sweeping. */
function drawThermalPulse(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const next = p.overhaulRegs[REG_PULSE_NEXT_TICK] ?? 0;
  if (next === 0) return;
  const prm = (p.upgradeMask & BIT.backdraft2) !== 0 ? BACKDRAFT_2 : BACKDRAFT_1;
  // The sim writes tick + period before advancing world.tick at end of step, so the first rendered frame is tick - 1.
  const age = frame.world.tick - 1 - (next - (prm.periodTicks ?? 60));
  if (age < 0 || age >= PULSE_TICKS) return;
  const { g, scale, alpha, colors } = frame;
  const progress = (age + 1) / PULSE_TICKS;
  const radius = px(prm.nearRangeFx ?? 24_576) * (frame.reducedMotion ? 1 : progress * (2 - progress));
  CORE.width = scale;
  CORE.color = colors.sparkTorchCrest!.color;
  CORE.alpha = (frame.reducedFlash ? 0.24 : 0.48) * (1 - age / PULSE_TICKS);
  g.circle(interpX(p, alpha) * scale, interpY(p, alpha) * scale, radius * scale).stroke(CORE);
}

export function drawFlameOverhauls(frame: OverhaulRenderFrame): void {
  const players = frame.world.players;
  for (let i = 0; i < players.length; i++) {
    const p = players[i]!;
    if (!pilotFlies(p, WEAPON_ID) || p.upgradeMask === 0) continue;
    const mask = p.upgradeMask;
    const local = (frame.localPilotMask & (1 << p.pilot)) !== 0;
    if ((mask & BIT.napalm1) !== 0) {
      drawPatches(frame, p.pilot);
      drawRecoilDrive(frame, p);
    }
    if ((mask & BIT.napalm3) !== 0) drawFirewall(frame, p.pilot);
    if ((mask & BIT.backdraft1) !== 0) drawThermalPulse(frame, p);
    if ((mask & BIT.backdraft2) !== 0) {
      for (const shot of frame.world.pools.playerShots) {
        if (shot.active && shot.pilot === p.pilot && shot.weaponId === WEAPON_ID && shot.genDepth > 0 &&
          shot.shotBehavior === SHOT_BEHAVIOR.STANDARD && shot.isShrapnel && !shot.isBombShrapnel) {
          drawResponse(frame, shot, false);
        }
      }
    }
    if ((mask & BIT.backdraft3) !== 0) drawAegisRing(frame, p);
    const max = heatMax(mask);
    if (max > 0) drawHeatedJets(frame, p.pilot);
    if ((mask & BIT.lance3) !== 0) drawWhiteHeatBurns(frame, p.pilot);
    if (!local) continue;
    if ((mask & BIT.napalm2) !== 0) drawStillCharge(frame, p);
    if (max > 0) drawHeatGauge(frame, p, max);
  }
}

