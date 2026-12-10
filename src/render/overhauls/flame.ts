// Refit v2 — `wpn_flame` (HG-9 Torch Bulwark) Overhaul visuals (docs/plans/refit-v2.md §6). D-041 flame ramps only.
//
//   NAPALM    Scorched Earth patches: ember rim over the (terrain-gated) scorch decal, glued to the scroll.
//             Slag Anchors: a charge arc at the flame tip while the local pilot holds still (the anchor sprite is L5).
//             Firewall: a flickering fire line along every link between consecutive anchors.
//   LANCE     Heat Build / White Heat: every heated jet carries a core that whitens step by step with its stamped heat
//             (4 / 8 readable steps); a nose heat gauge fills with held Focus (local pilots), full White Heat = hot ring;
//             units a White Heat pilot set burning flicker white-hot. Fireball bursts are the sim's `plasma_burst`
//             proc (the VFX layer's flame-tinted fireball pop). Everything here is translucent L4d vector work, so the
//             opaque player-fire core coverage never moves.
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
const LANCE_1 = WEAPON_UPGRADES.wu_flame_lance_1.params;
const LANCE_2 = WEAPON_UPGRADES.wu_flame_lance_2.params;
const LANCE_3 = WEAPON_UPGRADES.wu_flame_lance_3.params;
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
// Mirrors of the sim heat model (`src/sim/systems/weapons/flame.ts`): render may not value-import sim systems.
const HEAT_STEP_DAMAGE_BPS = 2_000;
const HEAT_MAX_2 = Math.max(1, Math.floor((LANCE_2.rampMaxBps ?? 8_000) / HEAT_STEP_DAMAGE_BPS));
const HEAT_MAX_3 = Math.max(1, Math.floor((LANCE_3.rampMaxBps ?? 16_000) / HEAT_STEP_DAMAGE_BPS));
const HEAT_HOLD_2 = Math.max(1, LANCE_2.focusHoldTicks ?? 30);
const HEAT_HOLD_3 = Math.max(1, LANCE_3.focusHoldTicks ?? 30);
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
  return px(Math.trunc((cap * (LANCE_1.reachBps ?? 10_000)) / 10_000));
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

/** Heat-step ceiling of the pilot's LANCE build (0 below Heat Build). */
function heatMax(mask: number): number {
  if ((mask & BIT.lance3) !== 0) return HEAT_MAX_3;
  return (mask & BIT.lance2) !== 0 ? HEAT_MAX_2 : 0;
}

/** Live heat of a focused pilot (mirrors the sim's fire-time stamp). */
function pilotHeat(p: Readonly<PlayerState>, max: number): number {
  if (!p.focused || max === 0) return 0;
  const hold = (p.upgradeMask & BIT.lance3) !== 0 ? HEAT_HOLD_3 : HEAT_HOLD_2;
  return Math.min(max, Math.floor(p.focusHeldTicks / hold));
}

/** Nose heat gauge (local pilots): one pip per heat step, ember → white-hot; full White Heat adds a hot ring. */
function drawHeatGauge(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, max: number): void {
  if (!p.focused) return;
  const heat = pilotHeat(p, max);
  const { g, scale, colors, alpha } = frame;
  const rx = interpX(p, alpha) * scale;
  const ry = (interpY(p, alpha) - 14) * scale;
  const pitch = 3;
  const x0 = rx - ((max * pitch - 1) / 2) * scale;
  for (let k = 0; k < max; k++) {
    const lit = k < heat;
    FILL.color = lit && heat === max ? colors.sparkHot!.color : lit ? colors.torchEmberHot!.color : colors.torchEmber!.color;
    FILL.alpha = lit ? 0.85 : 0.25;
    g.rect(x0 + k * pitch * scale, ry, 2 * scale, 2 * scale).fill(FILL);
  }
  if (heat === max && (p.upgradeMask & BIT.lance3) !== 0) {
    CORE.width = scale;
    CORE.color = colors.sparkHot!.color;
    CORE.alpha = frame.reducedFlash ? 0.5 : 0.4 + 0.2 * ((frame.vfxTick >> 2) & 1);
    g.circle(rx, ry - 4 * scale, 4 * scale).stroke(CORE);
  }
}

/**
 * Heated jets: a translucent core over every heated primary that whitens one readable step per heat step (ember-gold
 * at heat 1, cream-white at the build's full heat), growing slightly with it.
 */
function drawHeatedJets(frame: OverhaulRenderFrame, pilot: number): void {
  const { g, scale, colors, alpha } = frame;
  for (const s of frame.world.pools.playerShots) {
    // The sim stamps LANCE heat as the shot's Overhaul condition level (`heat × 10_000 / maxHeat`).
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

/** White Heat: units this pilot set burning flicker white-hot (the generic L5 burn embers sit underneath). */
function drawWhiteHeatBurns(frame: OverhaulRenderFrame, pilot: number): void {
  const { g, scale, colors } = frame;
  for (const e of frame.world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.burnTicks <= 0 || e.burnPilot !== pilot || e.bossPartId !== null) continue;
    const x = px(e.x) * scale;
    const y = px(e.y) * scale;
    const r = (px(e.radiusFx) + 2) * scale;
    const phase = (frame.vfxTick + e.uid * 5) & 7;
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
    const max = heatMax(mask);
    if (max > 0) drawHeatedJets(frame, p.pilot);
    if ((mask & BIT.lance3) !== 0) drawWhiteHeatBurns(frame, p.pilot);
    if (!local) continue;
    if ((mask & BIT.napalm2) !== 0) drawStillCharge(frame, p);
    if (max > 0) drawHeatGauge(frame, p, max);
  }
}

