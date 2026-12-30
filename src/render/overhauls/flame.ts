// Overhauls v4 — `wpn_flame` (HG-9 Iron Bastion) Breach Flak Cannon Overhaul visuals
// (docs/archive/plans/playtest-v2-bastion-chakram-stasis.md §1). Gunmetal Steel + Solar Brass / Tungsten White-Gold theme.
//
//   FLAK WALL Airburst Wall: local wide-arc focus bracket at the flak wall showing the +35% widened arc.
//             Concussion Shells / Bunker Buster: focused shells carry a bright translucent tungsten concussion core;
//             fractured units flicker tungsten-gold; Bunker Buster Flak Smoke clouds (`swap_shockwave` hazards) render
//             as translucent 30 px 50%-slow smoke circles at the flak wall (bright rim while projecting a slow field).
//   BARRAGE   Recoil Strafe: crisp brass thruster flare while moving in any direction (`REG_MOVING`), angled subtly with
//             unfocused strafe lean; Shrapnel Craters: brass-rimmed impact craters glued to the scroll.
//             Drop Mines: local mobile deployment progress arc at the flak wall as the 60 t timer charges while moving.
//             Rolling Barrage: taut steel-brass concussion curtain along consecutive Drop Mines; a boss part the curtain
//             crosses glows with a tungsten-brass lock ring, a part with only a mine a dimmer one.
//   BASTION   Flak Screen / Counter-Battery: concussive flak pulse expands to 96 px. Aegis Flak Ring: faint 56 px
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
const LANCE_1 = WEAPON_UPGRADES.wu_flame_lance_1.params;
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

// Mirrors of the sim registers (`src/sim/systems/weapons/flame.ts`): render may not value-import sim systems.
const MINE_PERIOD_TICKS = NAPALM_2.periodTicks ?? 60;
const MINE_RADIUS_PX = (NAPALM_2.anchorRadiusFx ?? 6_144) / FX_SCALE;
const REG_MINE_CHARGE = 4;
const REG_PULSE_NEXT_TICK = 6;
const REG_MOVING = 7;
const FLAK_SMOKE_KIND = 'swap_shockwave';
const PULSE_TICKS = 14;
const LINK_HALF_WIDTH_PX = (NAPALM_3.linkWidthFx ?? 2_048) / FX_SCALE;
/** Aegis shield hit radius (the sim's shared orbiter radius, 3 px). */
const AEGIS_CUTTER_RADIUS_PX = 3;
const CONE_SCALE = (LANCE_1.coneBps ?? 13_500) / 10_000;
const TWO_PI = Math.PI * 2;
const ANG_TO_RAD = TWO_PI / 1024;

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

/** The pilot's planted Drop Mines oldest → newest into `LINK_ANCHORS` (mirrors the sim's Rolling Barrage link order). */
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

/** Exact tier flak-wall cap (`150–180 px` from the nose): strictly unchanged under Focus. */
function tipReachPx(p: Readonly<PlayerState>): number {
  const cap = getWeaponTier(WEAPONS.wpn_flame, p.weaponLevel).hardRangeCapFx ?? WEAPONS.wpn_flame.hardRangeCapFx ?? 0;
  return px(cap);
}

/** Outer half-angle (radians) of the pilot's current tier under Airburst Wall (`coneBps = 13_500`). */
function airburstHalfRad(p: Readonly<PlayerState>): number {
  const tier = getWeaponTier(WEAPONS.wpn_flame, p.weaponLevel);
  let widest = 0;
  for (const em of tier.emitters) if (em.spreadAng > widest) widest = em.spreadAng;
  return Math.max(14, widest * CONE_SCALE * 0.5) * ANG_TO_RAD;
}

/** Airburst Wall (`wu_flame_lance_1`): local wide focus bracket along the flak wall showing the +35% widened arc. */
function drawAirburstBracket(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  if (!p.focused || p.status !== 'Alive') return;
  const { g, scale, colors, alpha } = frame;
  const cx = (p.echoTicks > 0 ? px(p.echoX) : interpX(p, alpha)) * scale;
  const cy = (p.echoTicks > 0 ? px(p.echoY) : interpY(p, alpha)) * scale;
  const reach = tipReachPx(p) * scale;
  const half = airburstHalfRad(p);
  const a0 = -Math.PI / 2 - half;
  const a1 = -Math.PI / 2 + half;
  const hot = (p.upgradeMask & BIT.lance3) !== 0;

  GLOW.width = 2.5 * scale;
  GLOW.color = hot ? colors.sparkHot!.color : colors.torchRing!.color;
  GLOW.alpha = frame.reducedFlash ? 0.24 : 0.3;
  g.moveTo(cx + Math.cos(a0) * reach, cy + Math.sin(a0) * reach)
    .arc(cx, cy, reach, a0, a1)
    .stroke(GLOW);

  CORE.width = scale;
  CORE.color = hot ? colors.sparkHot!.color : colors.sparkTorchCrest!.color;
  CORE.alpha = 0.5;
  const tick = 5 * scale;
  const lx = cx + Math.cos(a0) * reach;
  const ly = cy + Math.sin(a0) * reach;
  const rx = cx + Math.cos(a1) * reach;
  const ry = cy + Math.sin(a1) * reach;
  g.moveTo(lx, ly).lineTo(lx - Math.cos(a0) * tick, ly - Math.sin(a0) * tick)
    .moveTo(rx, ry).lineTo(rx - Math.cos(a1) * tick, ry - Math.sin(a1) * tick)
    .stroke(CORE);
}

/** Concussion Shells / Bunker Buster (`wu_flame_lance_2` / `3`): translucent tungsten core on focused primary shells. */
function drawConcussionShells(frame: OverhaulRenderFrame, pilot: number, rank3: boolean): void {
  const { g, scale, colors, alpha } = frame;
  for (const s of frame.world.pools.playerShots) {
    if (!s.active || s.pilot !== pilot || !s.firedFocused || s.genDepth !== 0 || s.shotBehavior !== SHOT_BEHAVIOR.STANDARD) continue;
    const x = px(s.prevX + (s.x - s.prevX) * alpha) * scale;
    const y = px(s.prevY + (s.y - s.prevY) * alpha) * scale;
    const r = (rank3 ? 2.5 : 1.8) * scale;
    FILL.color = colors.torchEmberHot!.color;
    FILL.alpha = rank3 ? 0.42 : 0.3;
    g.circle(x, y, r + scale).fill(FILL);
    FILL.color = colors.sparkHot!.color;
    FILL.alpha = rank3 ? 0.65 : 0.45;
    g.circle(x, y, r).fill(FILL);
  }
}

/** Bunker Buster (`wu_flame_lance_3`): 30 px translucent 50%-slow Flak Smoke clouds at the flak wall. */
function drawFlakSmoke(frame: OverhaulRenderFrame, pilot: number): void {
  const { g, scale, colors, world } = frame;
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== FLAK_SMOKE_KIND || h.pilot !== pilot) continue;
    const life = h.maxTicks > 0 ? Math.min(1, h.remainingTicks / h.maxTicks) : 1;
    const x = px(h.x) * scale;
    const y = px(h.y) * scale;
    const r = px(h.radiusFx) * scale;
    let slow = false;
    for (const f of world.slowFields) {
      if (f.active && f.ownerPilot === pilot && f.kind === 0 && f.x0 === h.x && f.y0 === h.y && f.radiusFx === h.radiusFx) {
        slow = true;
        break;
      }
    }
    FILL.color = colors.slagBase!.color;
    FILL.alpha = (0.1 + 0.1 * life) * (frame.reducedFlash ? 0.8 : 1);
    g.circle(x, y, r).fill(FILL);
    GLOW.width = (slow ? 1.5 : 1) * scale;
    GLOW.color = slow ? colors.sparkTorchCrest!.color : colors.torchEmber!.color;
    GLOW.alpha = (slow ? 0.24 + 0.26 * life : 0.14 + 0.16 * life) * (frame.reducedFlash ? 0.8 : 1);
    g.circle(x, y, r).stroke(GLOW);
  }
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

/** Recoil Strafe (`wu_flame_napalm_1`): subtle brass thruster flare while moving in any direction. */
function drawRecoilStrafe(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  if (p.status !== 'Alive' || (p.overhaulRegs[REG_MOVING] ?? 0) === 0) return;
  const { g, scale, colors, alpha } = frame;
  const rx = interpX(p, alpha) * scale;
  const ry = (interpY(p, alpha) + 12) * scale;
  const pulse = frame.reducedFlash ? 0 : (frame.vfxTick & 3) * 0.05;
  const len = (frame.reducedMotion ? 5 : 5 + ((frame.vfxTick >> 1) & 3)) * scale;
  const skew = p.focused ? 0 : -(p.steerBps / 10_000) * 3 * scale;
  GLOW.width = 3 * scale;
  GLOW.color = colors.torchRing!.color;
  GLOW.alpha = 0.34 + pulse;
  g.moveTo(rx - 5 * scale, ry)
    .lineTo(rx - 5 * scale + skew, ry + len)
    .moveTo(rx + 5 * scale, ry)
    .lineTo(rx + 5 * scale + skew, ry + len)
    .stroke(GLOW);
  CORE.width = scale;
  CORE.color = colors.sparkTorchCrest!.color;
  CORE.alpha = 0.65;
  g.moveTo(rx - 5 * scale, ry)
    .lineTo(rx - 5 * scale + skew * 0.65, ry + len * 0.65)
    .moveTo(rx + 5 * scale, ry)
    .lineTo(rx + 5 * scale + skew * 0.65, ry + len * 0.65)
    .stroke(CORE);
}

/** Rolling Barrage (`wu_flame_napalm_3`): steel-brass curtain links between consecutive Drop Mines + boss bite rings. */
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
  // Rolling Barrage boss condition: a curtain across the part = full lock, mine on it = half.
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

/** Drop Mines (`wu_flame_napalm_2`): local mobile deployment gauge/arc at `wallY + 24 px` (mine landing center) while moving & firing. */
function drawMineCharge(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const charge = p.overhaulRegs[REG_MINE_CHARGE] ?? 0;
  if (charge <= 0 || charge >= MINE_PERIOD_TICKS) return;
  const { g, scale, colors, alpha } = frame;
  const rx = (p.echoTicks > 0 ? px(p.echoX) : interpX(p, alpha)) * scale;
  const ry = ((p.echoTicks > 0 ? px(p.echoY) : interpY(p, alpha)) - tipReachPx(p) + MINE_RADIUS_PX) * scale;
  GLOW.width = 4 * scale;
  GLOW.color = colors.slagBase!.color;
  GLOW.alpha = 0.8;
  g.circle(rx, ry, 7 * scale).stroke(GLOW);
  CORE.width = 2 * scale;
  CORE.color = colors.sparkTorchCrest!.color;
  CORE.alpha = 0.95;
  const sweep = (charge / MINE_PERIOD_TICKS) * TWO_PI;
  g.moveTo(rx, ry - 7 * scale).arc(rx, ry, 7 * scale, -Math.PI / 2, -Math.PI / 2 + sweep).stroke(CORE);
}

/** Bunker Buster (`wu_flame_lance_3`): fractured stage units this pilot tagged flicker tungsten-gold. */
function drawFracturedBurns(frame: OverhaulRenderFrame, pilot: number): void {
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
      drawRecoilStrafe(frame, p);
    }
    if ((mask & BIT.napalm3) !== 0) drawFirewall(frame, p.pilot);
    if ((mask & BIT.backdraft1) !== 0) drawThermalPulse(frame, p);
    if ((mask & BIT.backdraft2) !== 0) {
      for (const shot of frame.world.pools.playerShots) {
        if (
          shot.active &&
          shot.pilot === p.pilot &&
          shot.weaponId === WEAPON_ID &&
          shot.genDepth > 0 &&
          shot.shotBehavior === SHOT_BEHAVIOR.STANDARD &&
          shot.isShrapnel &&
          !shot.isBombShrapnel
        ) {
          drawResponse(frame, shot);
        }
      }
    }
    if ((mask & BIT.backdraft3) !== 0) drawAegisRing(frame, p);
    if ((mask & BIT.lance2) !== 0) drawConcussionShells(frame, p.pilot, (mask & BIT.lance3) !== 0);
    if ((mask & BIT.lance3) !== 0) {
      drawFlakSmoke(frame, p.pilot);
      drawFracturedBurns(frame, p.pilot);
    }
    if (!local) continue;
    if ((mask & BIT.lance1) !== 0) drawAirburstBracket(frame, p);
    if ((mask & BIT.napalm2) !== 0) drawMineCharge(frame, p);
  }
}
