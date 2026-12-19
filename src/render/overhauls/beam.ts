// Overhauls v3/v4 — `wpn_beam` (PL-7 Prism Lancer) Overhaul visuals (allocation-free: hoisted style objects, no closures).
//   Collimator:    faint double-width rail glow over the fused focused rail.
//   Harmonic Lock: corner brackets close in on the held target as the hold builds, then lock bright once it is jammed
//                  (the shared JAM sparks still draw under it).
//   Rail Cannon:   charge ring around the plane that fills with Focus; unfocused it stays, dimmed, at the paused charge.
//   Mirror Walls:  faint mirror strips down both side walls.
//   Tesla arcs:    jagged arcs plane ↔ partner / nodes (and node ↔ node, partner ↔ node with Tesla Web) + node pips;
//                  Live Nodes adds a node's 24 px slow ring, Tesla Web a translucent slow halo along a link — each only
//                  while the sim registered that slow field this tick (fields are capped, so not every arc slows).
// Bent lanes, prism rays, slugs and wall bounces are ordinary player shots and draw through the shot pipeline.
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import type { PlayerState, WorldState } from '@sim/state/world';
import { pilotFlies, type OverhaulRenderFrame } from './types';

const FX = 256;
const RAIL_STROKE = { width: 1, color: 0, alpha: 0.16 };
const CHARGE_STROKE = { width: 1, color: 0, alpha: 0.85 };
/** Rail Cannon: the paused (unfocused) charge ring stays visible at low alpha. */
const PAUSED_CHARGE_ALPHA = 0.3;
const LOCK_STROKE = { width: 1, color: 0, alpha: 0.9 };
const MIRROR_STROKE = { width: 1, color: 0, alpha: 0.18 };
const ARC_OUTER = { width: 3, color: 0, alpha: 0.32 };
const ARC_CORE = { width: 1, color: 0, alpha: 0.9 };
const WEB_HALO = { width: 1, color: 0, alpha: 0.1 };
const NODE_FILL = { color: 0, alpha: 0.9 };
const NODE_RING = { width: 1, color: 0, alpha: 0.6 };
const SLOW_RING = { width: 1, color: 0, alpha: 0.22 };

/* Mirrors `src/sim/systems/weapons/beam.ts` (render may not import sim systems). */
const REG_HELD = 0;
const REG_CHARGE_TICKS = 1;
const REG_NODE0 = 3;
const MAX_NODES = 5;
const HELD_PACK = 64;
const RAIL_WIDTH_MULT = 2;
const ARC_SEGMENTS = 6;
const ARC_JITTER_PX = 3;
/** Tesla Web links slow bullets within 8 px (sim `LINK_SLOW_HALF_WIDTH_FX`). */
const LINK_SLOW_HALF_WIDTH_PX = 8;
const LINK_SLOW_HALF_WIDTH_FX = LINK_SLOW_HALF_WIDTH_PX * FX;
/** `SlowFieldSlot.kind` (sim `SLOW_FIELD_KIND`). */
const FIELD_CIRCLE = 0;
const FIELD_SEGMENT = 1;
/** The mirror strips sit on the 4 px wall-bank margin of the playfield. */
const PLAYFIELD_W_PX = PLAYFIELD_W_FX / FX;
const PLAYFIELD_H_PX = PLAYFIELD_H_FX / FX;
const WALL_MARGIN_PX = 4;

const RAIL_2 = WEAPON_UPGRADES.wu_beam_rail_2;
const RAIL_3 = WEAPON_UPGRADES.wu_beam_rail_3;
const ARC_1 = WEAPON_UPGRADES.wu_beam_arc_1;
const BOUNCES = WEAPON_UPGRADES.wu_beam_refr_3.params.wallBounces ?? 2;
const NODE_LIFE = [0, ARC_1.params.anchorTicks, WEAPON_UPGRADES.wu_beam_arc_2.params.anchorTicks, WEAPON_UPGRADES.wu_beam_arc_3.params.anchorTicks];
const ARC_2 = WEAPON_UPGRADES.wu_beam_arc_2;
const PARTNER_RANGE_FX = ARC_1.params.partnerRangeFx ?? 46_080;
const NODE_RANGE_FX = ARC_1.params.arcRangeFx ?? 51_200;
const NODE_SLOW_RADIUS_FX = ARC_2.params.anchorRadiusFx ?? 6_144;
const NODE_SLOW_RADIUS_PX = NODE_SLOW_RADIUS_FX / FX;
const HOLD_TICKS = RAIL_2.params.focusHoldTicks ?? 45;
const CHARGE_TICKS = RAIL_3.params.focusHoldTicks ?? 60;
/** Lv 6 core lane radius (render-only width hint; the sim rail is 2× the tier's core lane). */
const CORE_RADIUS_PX = 9;

function rankOf(mask: number, family: number): number {
  for (let rank = 3; rank >= 1; rank--) if ((mask & (1 << (family * 3 + rank - 1))) !== 0) return rank;
  return 0;
}

function lerpPx(prev: number, cur: number, alpha: number): number {
  return (prev + (cur - prev) * alpha) / FX;
}

function nodeX(node: number): number {
  return (node & 511) + 0.5;
}

function nodeY(node: number): number {
  return ((node >> 9) & 511) + 0.5;
}

function nodeTtl(node: number): number {
  return node >> 18;
}

/** Sim fixed-point centre of a packed node (sim `nodeXFx` / `nodeYFx`). */
function nodeXFx(node: number): number {
  return ((node & 511) << 8) + 128;
}

function nodeYFx(node: number): number {
  return (((node >> 9) & 511) << 8) + 128;
}

type SlowFields = Readonly<WorldState>['slowFields'];

/** True when `pilot`'s Tesla Web registered this link's slow field on the last sim tick (sim fixed-point endpoints). */
function linkSlows(fields: SlowFields, pilot: number, x0: number, y0: number, x1: number, y1: number): boolean {
  for (const f of fields) {
    if (!f.active || f.ownerPilot !== pilot || f.kind !== FIELD_SEGMENT || f.radiusFx !== LINK_SLOW_HALF_WIDTH_FX) continue;
    if ((f.x0 === x0 && f.y0 === y0 && f.x1 === x1 && f.y1 === y1) || (f.x0 === x1 && f.y0 === y1 && f.x1 === x0 && f.y1 === y0)) return true;
  }
  return false;
}

/** True when `pilot`'s Live Nodes registered this node's slow circle on the last sim tick. */
function nodeSlows(fields: SlowFields, pilot: number, xFx: number, yFx: number): boolean {
  for (const f of fields) {
    if (f.active && f.ownerPilot === pilot && f.kind === FIELD_CIRCLE && f.radiusFx === NODE_SLOW_RADIUS_FX && f.x0 === xFx && f.y0 === yFx) return true;
  }
  return false;
}

function within(ax: number, ay: number, bx: number, by: number, rangeFx: number): boolean {
  const dx = (bx - ax) * FX;
  const dy = (by - ay) * FX;
  return dx * dx + dy * dy <= rangeFx * rangeFx;
}

/** Deterministic hash → `[-1, 1]` for arc jitter. */
function jitter(seed: number): number {
  let h = Math.imul(seed ^ 0x9e37_79b9, 0x85eb_ca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2_ae35);
  h ^= h >>> 16;
  return ((h & 0xffff) / 0x7fff) - 1;
}

/** One jagged arc between two sim-px points (outer glow + bright core; a slowing Tesla Web link adds a translucent halo). */
function drawArc(frame: OverhaulRenderFrame, x0: number, y0: number, x1: number, y1: number, seed: number, halo: boolean, partner = false): void {
  const g = frame.g;
  const s = frame.scale;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  if (halo) {
    WEB_HALO.width = LINK_SLOW_HALF_WIDTH_PX * 2 * s;
    g.moveTo(x0 * s, y0 * s)
      .lineTo(x1 * s, y1 * s)
      .stroke(WEB_HALO);
  }
  const nx = -dy / len;
  const ny = dx / len;
  // A heavier spine distinguishes the direct pilot link from the web between nodes.
  ARC_OUTER.width = (partner ? 3 : 2) * s;
  ARC_CORE.width = (partner ? 1.5 : 0.75) * s;
  // Keep the bolt geometry steady with either reduction enabled.
  const phase = frame.reducedFlash || frame.reducedMotion ? 0 : frame.vfxTick >> 1;
  for (let pass = 0; pass < 2; pass++) {
    g.moveTo(x0 * s, y0 * s);
    for (let i = 1; i < ARC_SEGMENTS; i++) {
      const t = i / ARC_SEGMENTS;
      const off = jitter(seed * 131 + phase * 17 + i) * ARC_JITTER_PX;
      g.lineTo((x0 + dx * t + nx * off) * s, (y0 + dy * t + ny * off) * s);
    }
    g.lineTo(x1 * s, y1 * s);
    g.stroke(pass === 0 ? ARC_OUTER : ARC_CORE);
  }
}

function drawNode(frame: OverhaulRenderFrame, x: number, y: number, ttl: number, lifetime: number, slowRing: boolean): void {
  const g = frame.g;
  const s = frame.scale;
  // A kill leaves a diamond that settles into its socket during the first quarter second.
  const birth = frame.reducedMotion ? 0 : Math.min(1, Math.max(0, 1 - (lifetime - ttl) / 15));
  const r = (3 + 2 * birth) * s;
  NODE_RING.width = s;
  NODE_FILL.alpha = ttl < 30 ? 0.3 + (0.6 * ttl) / 30 : 0.9;
  NODE_RING.alpha = NODE_FILL.alpha * 0.6;
  g.moveTo(x * s, y * s - r)
    .lineTo(x * s + r, y * s)
    .lineTo(x * s, y * s + r)
    .lineTo(x * s - r, y * s)
    .closePath()
    .fill(NODE_FILL);
  g.circle(x * s, y * s, r + 2 * s).stroke(NODE_RING);
  // Live Nodes: the bullet-slowing radius around the node (only while it really slows).
  if (slowRing) {
    SLOW_RING.alpha = NODE_FILL.alpha * 0.25;
    g.circle(x * s, y * s, NODE_SLOW_RADIUS_PX * s).stroke(SLOW_RING);
  }
}

function drawTesla(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, rank: number, px: number, py: number): void {
  const world = frame.world;
  // The pilot's slow fields are capped (and shared with the partner), so a halo or slow ring draws only where the sim
  // registered that field: whatever the player sees slowing really slows. Fields match on sim fixed-point endpoints.
  const fields: SlowFields = world.slowFields ?? NO_FIELDS;
  const pilot = p.pilot;
  const partner = world.players[pilot === 0 ? 1 : 0];
  const partnerLive = partner.active && partner.status === 'Alive';
  const qx = partnerLive ? lerpPx(partner.prevX, partner.x, frame.alpha) : 0;
  const qy = partnerLive ? lerpPx(partner.prevY, partner.y, frame.alpha) : 0;
  const seedBase = pilot * 97;
  const web = rank >= 3;
  if (partnerLive && within(px, py, qx, qy, PARTNER_RANGE_FX)) {
    drawArc(frame, px, py, qx, qy, seedBase, web && linkSlows(fields, pilot, p.x, p.y, partner.x, partner.y), true);
  }
  const regs = p.overhaulRegs;
  for (let i = 0; i < MAX_NODES; i++) {
    const node = regs[REG_NODE0 + i] ?? 0;
    if (node === 0) continue;
    const nx = nodeX(node);
    const ny = nodeY(node);
    const nxFx = nodeXFx(node);
    const nyFx = nodeYFx(node);
    if (within(px, py, nx, ny, NODE_RANGE_FX)) drawArc(frame, px, py, nx, ny, seedBase + 1 + i, web && linkSlows(fields, pilot, p.x, p.y, nxFx, nyFx));
    if (web) {
      if (partnerLive && within(qx, qy, nx, ny, NODE_RANGE_FX)) {
        drawArc(frame, qx, qy, nx, ny, seedBase + 7 + i, linkSlows(fields, pilot, partner.x, partner.y, nxFx, nyFx));
      }
      for (let j = i + 1; j < MAX_NODES; j++) {
        const other = regs[REG_NODE0 + j] ?? 0;
        if (other === 0 || !within(nx, ny, nodeX(other), nodeY(other), NODE_RANGE_FX)) continue;
        drawArc(frame, nx, ny, nodeX(other), nodeY(other), seedBase + 13 + i * 5 + j, linkSlows(fields, pilot, nxFx, nyFx, nodeXFx(other), nodeYFx(other)));
      }
    }
    drawNode(frame, nx, ny, nodeTtl(node), NODE_LIFE[rank] ?? 180, rank >= 2 && nodeSlows(fields, pilot, nxFx, nyFx));
  }
}

const NO_FIELDS: SlowFields = [];

/** Harmonic Lock brackets: they close in on the held target over the hold and lock bright once it is jammed. */
function drawLock(frame: OverhaulRenderFrame, p: Readonly<PlayerState>): void {
  const packed = p.overhaulRegs[REG_HELD] ?? 0;
  if (packed <= 0) return;
  const uid = Math.trunc(packed / HELD_PACK) - 1;
  const held = packed - (uid + 1) * HELD_PACK;
  const progress = Math.min(1, held / HOLD_TICKS);
  const g = frame.g;
  const s = frame.scale;
  for (const e of frame.world.pools.enemies) {
    if (!e.active || e.uid !== uid) continue;
    const ex = e.x / FX;
    const ey = e.y / FX;
    const r = (e.radiusFx / FX + 4 + (1 - progress) * 10) * s;
    const k = 4 * s;
    LOCK_STROKE.width = (progress >= 1 ? 2 : 1) * s;
    LOCK_STROKE.alpha = progress >= 1 ? 0.95 : 0.25 + 0.45 * progress;
    for (let c = 0; c < 4; c++) {
      const sx = c & 1 ? 1 : -1;
      const sy = c & 2 ? 1 : -1;
      const cx = ex * s + sx * r;
      const cy = ey * s + sy * r;
      g.moveTo(cx - sx * k, cy).lineTo(cx, cy).lineTo(cx, cy - sy * k);
    }
    g.stroke(LOCK_STROKE);
    return;
  }
}

function drawRail(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, rank: number, px: number, py: number): void {
  const g = frame.g;
  const s = frame.scale;
  // Collimator: a faint double-width sheath over the fused rail.
  RAIL_STROKE.width = CORE_RADIUS_PX * RAIL_WIDTH_MULT * s;
  g.moveTo(px * s, (py - 6) * s)
    .lineTo(px * s, 0)
    .stroke(RAIL_STROKE);
  if (rank >= 2) drawLock(frame, p);
}

/** Rail Cannon: the charge ring (bright while Focus charges it, dim while the charge is paused unfocused). */
function drawCharge(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, px: number, py: number): void {
  const charge = Math.min(1, (p.overhaulRegs[REG_CHARGE_TICKS] ?? 0) / CHARGE_TICKS);
  if (charge <= 0) return;
  const s = frame.scale;
  const start = -Math.PI / 2;
  CHARGE_STROKE.width = 2 * s;
  if (!p.focused) CHARGE_STROKE.alpha = PAUSED_CHARGE_ALPHA;
  else CHARGE_STROKE.alpha = frame.reducedFlash || charge < 0.9 ? 0.75 : 0.6 + 0.35 * ((frame.vfxTick >> 2) & 1);
  frame.g.arc(px * s, py * s, 15 * s, start, start + charge * Math.PI * 2).stroke(CHARGE_STROKE);
}

/** Mirror Walls: one faint mirror strip down each side wall (drawn once per frame). */
function drawMirrors(frame: OverhaulRenderFrame): void {
  const g = frame.g;
  const s = frame.scale;
  MIRROR_STROKE.width = 2 * s;
  g.moveTo(WALL_MARGIN_PX * s, 0)
    .lineTo(WALL_MARGIN_PX * s, PLAYFIELD_H_PX * s)
    .moveTo((PLAYFIELD_W_PX - WALL_MARGIN_PX) * s, 0)
    .lineTo((PLAYFIELD_W_PX - WALL_MARGIN_PX) * s, PLAYFIELD_H_PX * s)
    .stroke(MIRROR_STROKE);
}

const CONTACT = { width: 1, color: 0, alpha: 0.85 };

/** Tiny opposing cuts at confirmed armor hits and an inward notch on the actual bank wall. */
function drawContacts(frame: OverhaulRenderFrame, p: Readonly<PlayerState>, mirrors: boolean): void {
  const { world, g, scale: s } = frame;
  CONTACT.width = 1.5 * s;
  CONTACT.color = frame.colors.sparkBeamHot!.color;
  let contacts = 0;
  for (const shot of world.pools.playerShots) {
    if (!shot.active || shot.pilot !== p.pilot || shot.weaponId !== 'wpn_beam') continue;
    if (mirrors && shot.ricochetRemaining < BOUNCES && (shot.upgradeMask & (1 << WEAPON_UPGRADES.wu_beam_refr_3.bit)) !== 0) {
      const side = shot.vx > 0 ? 1 : -1;
      const wall = side > 0 ? WALL_MARGIN_PX : PLAYFIELD_W_PX - WALL_MARGIN_PX;
      if (shot.prevX === wall * FX && shot.vx !== 0) {
        const y = shot.prevY / FX;
        g.moveTo(wall * s, (y - 5) * s).lineTo((wall + side * 4) * s, y * s).lineTo(wall * s, (y + 5) * s);
        contacts++;
      }
    }
    if (!shot.coreArmorBypass || !shot.hitUids.length) continue;
    for (const e of world.pools.enemies) {
      if (!e.active || (!e.coreArmoredAtTickStart && e.armorBps <= 0) || !shot.hitUids.includes(e.uid)) continue;
      // Hit history also includes zero-damage clinks after the slug exhausts its boss budget.
      let penetrated = false;
      for (let i = 0; i < world.events.count; i++) {
        const hit = world.events.events[i]!;
        if (hit.type !== 'enemy_hit' || hit.armored || hit.weapon !== shot.weaponId || hit.pilot !== p.pilot) continue;
        if (hit.value === e.uid && hit.xFx === shot.x && hit.yFx === shot.y) {
          penetrated = true;
          break;
        }
      }
      if (!penetrated) continue;
      const x = shot.x / FX * s;
      const y = e.y / FX * s;
      for (let side = -1; side <= 1; side += 2) {
        g.moveTo(x + side * 9 * s, y - 4 * s).lineTo(x + side * 4 * s, y).lineTo(x + side * 9 * s, y + 4 * s);
      }
      contacts++;
    }
  }
  if (contacts) g.stroke(CONTACT);
}

export function drawBeamOverhauls(frame: OverhaulRenderFrame): void {
  const c = frame.colors;
  RAIL_STROKE.color = c.sparkBeam!.color;
  CHARGE_STROKE.color = c.sparkBeamHot!.color;
  LOCK_STROKE.color = c.sparkBeamHot!.color;
  MIRROR_STROKE.color = c.sparkBeam!.color;
  ARC_OUTER.color = c.arcOuter!.color;
  ARC_CORE.color = c.arcCore!.color;
  WEB_HALO.color = c.arcOuter!.color;
  NODE_FILL.color = c.arcCore!.color;
  NODE_RING.color = c.arcOuter!.color;
  SLOW_RING.color = c.arcOuter!.color;
  let mirrors = false;
  for (const p of frame.world.players) {
    if (!pilotFlies(p, 'wpn_beam') || p.upgradeMask === 0) continue;
    const px = lerpPx(p.prevX, p.x, frame.alpha);
    const py = lerpPx(p.prevY, p.y, frame.alpha);
    // The rail fires from the Echo. Tesla links still originate on the physical plane.
    const fireX = p.echoTicks > 0 ? p.echoX / FX : px;
    const fireY = p.echoTicks > 0 ? p.echoY / FX : py;
    const rail = rankOf(p.upgradeMask, 0);
    if (rail >= 1 && p.focused) drawRail(frame, p, rail, fireX, fireY);
    if (rail >= 3) drawCharge(frame, p, fireX, fireY);
    const bank = rankOf(p.upgradeMask, 1) >= 3;
    if (bank) mirrors = true;
    if (bank || rail >= 3) drawContacts(frame, p, bank);
    const arc = rankOf(p.upgradeMask, 2);
    if (arc >= 1) drawTesla(frame, p, arc, px, py);
  }
  if (mirrors) drawMirrors(frame);
}
