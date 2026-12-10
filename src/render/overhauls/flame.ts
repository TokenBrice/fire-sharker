// Refit v2 — `wpn_flame` (HG-9 Torch Bulwark) Overhaul visuals (docs/plans/refit-v2.md §6). D-041 flame ramps only.
//
//   NAPALM    Scorched Earth patches: ember rim over the (terrain-gated) scorch decal, glued to the scroll.
//             Slag Anchors: a charge arc at the flame tip while the local pilot holds still (the anchor sprite is L5).
//             Firewall: a flickering fire line along every link between consecutive anchors.
//   LANCE     Pressure Build / Sunspear: two nose pips that fill with held Focus (local pilots); Sunspear ready = hot ring.
//   BACKDRAFT Thermal Aegis Ring: a faint shared ring around both pilots while the partner link holds.
//
// Allocation-free per frame: hoisted style objects and a fixed 4-slot anchor scratch.
import { getWeaponTier } from '@content/types';
import { WEAPONS } from '@content/weapons';
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { FX_SCALE } from '@sim/constants';
import { ANCHOR_STATE, SHOT_BEHAVIOR } from '@content/v07SimTypes';
import type { PlayerShotSlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import { pilotFlies, type OverhaulRenderFrame } from './types';

const WEAPON_ID = 'wpn_flame' as const;
const LANCE = WEAPON_UPGRADES.wu_flame_lance_3.params;
const LANCE_1 = WEAPON_UPGRADES.wu_flame_lance_1.params;
const NAPALM_2 = WEAPON_UPGRADES.wu_flame_napalm_2.params;
const AEGIS = WEAPON_UPGRADES.wu_flame_backdraft_3.params;
const BIT = {
  lance1: 1 << WEAPON_UPGRADES.wu_flame_lance_1.bit,
  lance2: 1 << WEAPON_UPGRADES.wu_flame_lance_2.bit,
  lance3: 1 << WEAPON_UPGRADES.wu_flame_lance_3.bit,
  napalm1: 1 << WEAPON_UPGRADES.wu_flame_napalm_1.bit,
  napalm2: 1 << WEAPON_UPGRADES.wu_flame_napalm_2.bit,
  napalm3: 1 << WEAPON_UPGRADES.wu_flame_napalm_3.bit,
  backdraft3: 1 << WEAPON_UPGRADES.wu_flame_backdraft_3.bit,
} as const;
const FOCUS_HOLD_TICKS = LANCE.focusHoldTicks ?? 60;
const STILL_HOLD_TICKS = NAPALM_2.stillHoldTicks ?? 30;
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

/** The pilot's planted anchors oldest → newest into `LINK_ANCHORS` (mirrors the sim's Firewall link order). */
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
    CORE.alpha = 0.6;
    g.moveTo(ax, ay).lineTo(bx, by).stroke(CORE);
    // Flame tongues licking up along the link.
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
  for (let i = 0; i < n; i++) LINK_ANCHORS[i] = null;
}

/** Flame tip (sim px from the nose) the sim plants anchors at: the tier cap, LANCE-scaled while focused. */
function tipReachPx(p: Readonly<PlayerState>): number {
  const cap = getWeaponTier(WEAPONS.wpn_flame, p.weaponLevel).hardRangeCapFx ?? WEAPONS.wpn_flame.hardRangeCapFx ?? 0;
  if (!p.focused || (p.upgradeMask & BIT.lance1) === 0) return px(cap);
  const steps = (p.upgradeMask & BIT.lance2) !== 0 ? Math.min(2, Math.floor(p.focusHeldTicks / FOCUS_HOLD_TICKS)) : 0;
  const bonus = Math.min(LANCE.reachBonusMaxFx ?? 0, steps * (LANCE.reachBonusFx ?? 0));
  return px(Math.trunc((cap * (LANCE_1.reachBps ?? 10_000)) / 10_000) + bonus);
}

function drawStillCharge(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  if (p.stillTicks <= 0 || p.stillTicks >= STILL_HOLD_TICKS) return;
  const { g, scale, colors, alpha } = frame;
  const rx = interpX(p, alpha) * scale;
  const ry = (interpY(p, alpha) - tipReachPx(p)) * scale;
  CORE.width = 1.5 * scale;
  CORE.color = colors.slagMid!.color;
  CORE.alpha = 0.7;
  const sweep = (p.stillTicks / STILL_HOLD_TICKS) * TWO_PI;
  g.moveTo(rx, ry - 6 * scale).arc(rx, ry, 6 * scale, -Math.PI / 2, -Math.PI / 2 + sweep).stroke(CORE);
}

function drawPressurePips(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const mask = p.upgradeMask;
  if (!p.focused || (mask & (BIT.lance2 | BIT.lance3)) === 0) return;
  const { g, scale, colors, alpha } = frame;
  const rx = interpX(p, alpha) * scale;
  const ry = (interpY(p, alpha) - 14) * scale;
  const held = p.focusHeldTicks;
  if ((mask & BIT.lance2) !== 0) {
    for (let k = 0; k < 2; k++) {
      const fill = Math.max(0, Math.min(1, held / FOCUS_HOLD_TICKS - k));
      FILL.color = fill >= 1 ? colors.torchEmberHot!.color : colors.torchEmber!.color;
      FILL.alpha = 0.25 + 0.6 * fill;
      g.rect(rx + (k === 0 ? -6 : 3) * scale, ry, 3 * scale, 2 * scale).fill(FILL);
    }
  }
  if ((mask & BIT.lance3) !== 0 && held >= FOCUS_HOLD_TICKS) {
    const pulse = frame.reducedFlash ? 0.5 : 0.4 + 0.2 * ((frame.vfxTick >> 2) & 1);
    CORE.width = scale;
    CORE.color = colors.sparkTorchCrest!.color;
    CORE.alpha = pulse;
    g.circle(rx, ry - 4 * scale, 4 * scale).stroke(CORE);
  }
}

function drawAegisLink(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const world = frame.world;
  const partner = world.players[p.pilot === 0 ? 1 : 0];
  if (p.status !== 'Alive' || !partner.active || partner.status !== 'Alive') return;
  const dx = partner.x - p.x;
  const dy = partner.y - p.y;
  const range = AEGIS.partnerRangeFx ?? 24_576;
  if (dx * dx + dy * dy > range * range) return;
  const { g, scale, colors, alpha } = frame;
  const base = AEGIS.orbitRadiusFx ?? 6_144;
  const r = px(Math.min(AEGIS.orbitRadiusMaxFx ?? 18_432, base + (Math.floor(Math.sqrt(dx * dx + dy * dy)) >> 1))) * scale;
  const mx = ((interpX(p, alpha) + interpX(partner, alpha)) / 2) * scale;
  const my = ((interpY(p, alpha) + interpY(partner, alpha)) / 2) * scale;
  GLOW.width = scale;
  GLOW.color = colors.torchRing!.color;
  GLOW.alpha = 0.2;
  g.circle(mx, my, r).stroke(GLOW);
}

export function drawFlameOverhauls(frame: OverhaulRenderFrame): void {
  const players = frame.world.players;
  for (let i = 0; i < players.length; i++) {
    const p = players[i]!;
    if (!pilotFlies(p, WEAPON_ID) || p.upgradeMask === 0) continue;
    const mask = p.upgradeMask;
    const local = (frame.localPilotMask & (1 << p.pilot)) !== 0;
    if ((mask & BIT.napalm1) !== 0) drawPatches(frame, p.pilot);
    if ((mask & BIT.napalm3) !== 0) drawFirewall(frame, p.pilot);
    if ((mask & BIT.backdraft3) !== 0) drawAegisLink(frame, p);
    if (!local) continue;
    if ((mask & BIT.napalm2) !== 0) drawStillCharge(frame, p);
    drawPressurePips(frame, p);
  }
}

