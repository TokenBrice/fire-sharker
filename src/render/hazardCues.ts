import { GraphicsPath, type Graphics } from 'pixi.js';
import { RENDER_SCALE as S } from '@content/display';
import { FX_SCALE } from '@sim/constants';
import type { HazardSlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { ENEMY, ENEMY_BULLET, FX, PLAYER, PLAYFIELD_H, V03_LIVING, V04_PRESENTATION as COLORS } from './palette';

// Reusable per-role scratch paths & style objects (zero per-frame allocations; distinct paths per sub-draw
// so both real PixiJS GraphicsContext and test mocks that capture GraphicsPath references stay exact).
const EDGE_PATH = new GraphicsPath();
const BOLT_PATH = new GraphicsPath();
const SPLASH_PATH = new GraphicsPath();
const WEDGE_PATH = new GraphicsPath();
const CHEV_PATH = new GraphicsPath();
const RING_PATHS: readonly [GraphicsPath, GraphicsPath, GraphicsPath] = [
  new GraphicsPath(),
  new GraphicsPath(),
  new GraphicsPath(),
];
const FILL_STYLE = { color: 0, alpha: 1 };
const STROKE_STYLE: { width: number; color: number; alpha: number } = { width: S, color: 0, alpha: 1 };
const STROKE_ROUND_STYLE: { width: number; color: number; alpha: number; cap: 'round' } = {
  width: S,
  color: 0,
  alpha: 1,
  cap: 'round',
};
const STROKE_SQUARE_STYLE: { width: number; color: number; alpha: number; cap: 'square' } = {
  width: S,
  color: 0,
  alpha: 1,
  cap: 'square',
};

function fillStyle(color: number, alpha: number) {
  FILL_STYLE.color = color;
  FILL_STYLE.alpha = alpha;
  return FILL_STYLE;
}

function strokeStyle(width: number, color: number, alpha: number) {
  STROKE_STYLE.width = width;
  STROKE_STYLE.color = color;
  STROKE_STYLE.alpha = alpha;
  return STROKE_STYLE;
}

function strokeRound(width: number, color: number, alpha: number) {
  STROKE_ROUND_STYLE.width = width;
  STROKE_ROUND_STYLE.color = color;
  STROKE_ROUND_STYLE.alpha = alpha;
  return STROKE_ROUND_STYLE;
}

function strokeSquare(width: number, color: number, alpha: number) {
  STROKE_SQUARE_STYLE.width = width;
  STROKE_SQUARE_STYLE.color = color;
  STROKE_SQUARE_STYLE.alpha = alpha;
  return STROKE_SQUARE_STYLE;
}

// All paths are in backbuffer pixels. Trace the same path twice so the dark keyline
// separates the hot edges from bright decks, Torch waves and Fire Shark ribbons.
function outlined(g: Graphics, path: GraphicsPath, width: number, color: number, ink: number): void {
  g.path(path).stroke(strokeSquare((width + 1.5) * S, ink, 0.88));
  g.path(path).stroke(strokeStyle(width * S, color, 0.96));
}

/** Use the live beam's snapped axis and body radius, without the pilot's collision allowance. */
export function drawBeamEdges(g: Graphics, x0: number, y0: number, x1: number, y1: number, radius: number): void {
  const length = Math.hypot(x1 - x0, y1 - y0);
  if (length === 0) return;
  const dx = (x1 - x0) / length;
  const dy = (y1 - y0) / length;
  const path = EDGE_PATH.clear();
  const count = Math.max(1, Math.round(length / (16 * S)));
  const halfDash = Math.min(2.5 * S, length / 2);
  for (let i = 0; i < count; i++) {
    const along = (i + 0.5) * length / count;
    for (let side = -1; side <= 1; side += 2) {
      const x = x0 + dx * along - side * dy * radius;
      const y = y0 + dy * along + side * dx * radius;
      path.moveTo(x - dx * halfDash, y - dy * halfDash).lineTo(x + dx * halfDash, y + dy * halfDash);
    }
  }
  outlined(g, path, 1, ENEMY_BULLET.telegraph, ENEMY_BULLET.outline);
}

function brokenSide(path: GraphicsPath, x: number, y: number, w: number, h: number): void {
  const n = Math.max(1, Math.round((w + h) / (12 * S)));
  for (let i = 0; i < n; i++) {
    const a = (i + 0.2) / n;
    const b = (i + 0.8) / n;
    path.moveTo(x + a * w, y + a * h).lineTo(x + b * w, y + b * h);
  }
}

function fragments(g: Graphics, x: number, y: number, r: number, t: number, reducedMotion: boolean): void {
  // Stagger the chips between the eight real mortar orbs. No intact ring after impact.
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * Math.PI / 4;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const drift = (reducedMotion ? 2 : 2 + t * (i % 2 ? 9 : 13)) * S;
    const px = x + (r + drift) * dx;
    const py = y + (r + drift) * dy;
    const half = (2.5 - t * 1.5) * S;
    g.moveTo(px - dy * half, py + dx * half).lineTo(px + dy * half, py - dx * half);
  }
  g.stroke(strokeStyle(S, COLORS.mortarCore, 0.68 * (1 - t)));
}

const TO_PX = S / FX_SCALE;

/** Mortar is live only on the collision tick. Slag remains live right up to removal. */
export function drawDamageZone(g: Graphics, h: Readonly<HazardSlot>, pulse: number, reducedMotion: boolean): void {
  const x = Math.round(h.x * TO_PX);
  const y = Math.round(h.y * TO_PX);
  const r = h.radiusFx * TO_PX;
  const mortar = h.kind === 'mortar_zone';
  const warning = h.telegraphTicks > 0;
  if (mortar && !warning && (h.tickInterval <= 0 || h.remainingTicks !== h.tickInterval)) {
    if (h.tickInterval > 0) fragments(g, x, y, r, 1 - h.remainingTicks / h.tickInterval, reducedMotion);
    return;
  }

  const edge = EDGE_PATH.clear();
  if (!mortar && h.shape === 'rect') {
    const hw = h.halfWFx * TO_PX;
    const hh = h.halfHFx * TO_PX;
    g.rect(x - hw, y - hh, hw * 2, hh * 2).fill(
      fillStyle(warning ? COLORS.slagWarning : COLORS.slagGlow, warning ? 0.1 : 0.24),
    );
    if (warning) {
      brokenSide(edge, x - hw, y - hh, hw * 2, 0);
      brokenSide(edge, x - hw, y + hh, hw * 2, 0);
      brokenSide(edge, x - hw, y - hh, 0, hh * 2);
      brokenSide(edge, x + hw, y - hh, 0, hh * 2);
    } else {
      g.rect(x - hw * 0.55, y - hh, hw * 1.1, hh * 2).fill(fillStyle(COLORS.slagHot, 0.14 + 0.08 * pulse));
      edge.rect(x - hw, y - hh, hw * 2, hh * 2);
    }
  } else {
    g.circle(x, y, r).fill(fillStyle(mortar ? COLORS.mortarFill : COLORS.slagGlow, warning ? 0.08 : 0.22));
    if (warning) {
      const step = Math.PI / 6;
      for (let i = 0; i < 12; i++) {
        const a = i * step;
        edge.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r).arc(x, y, r, a, a + 0.6 * step);
      }
      if (mortar) {
        // Keep the shrinking sight inside the broken perimeter, including the first warning tick.
        const fraction = Math.min(1, h.telegraphTicks / Math.max(1, h.maxTicks));
        g.circle(x, y, Math.max(3 * S, (r - 4 * S) * fraction)).stroke(strokeStyle(S, COLORS.mortarCore, 0.85));
        g.circle(x, y, 2 * S).fill(fillStyle(COLORS.mortarCore, 0.9));
      }
    } else {
      edge.circle(x, y, r);
    }
  }
  outlined(g, edge, warning ? 1 : 2, mortar ? COLORS.mortarRing : COLORS.slagWarning, COLORS.cautionDark);
}

/** Slag slots are freed immediately. Remember only the live troughs, keyed by uid
 * so reuse of a slot or additional draws between ticks never restarts the debris. */
export class SlagFragments {
  private readonly lanes = new Map<number, { x: number; y: number; hw: number; hh: number; lastLive: number }>();

  clear(): void {
    this.lanes.clear();
  }

  observe(world: Readonly<WorldState>): void {
    if (this.lanes.size > 0) {
      for (const [id, lane] of this.lanes) {
        if (world.tick < lane.lastLive || world.tick - lane.lastLive >= 10) this.lanes.delete(id);
      }
    }
    const hazards = world.pools.hazards;
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i]!;
      if (!h.active || h.kind !== 'slag_pool' || h.shape !== 'rect' || h.telegraphTicks > 0) continue;
      const lane = this.lanes.get(h.uid);
      if (lane) lane.lastLive = world.tick;
      else this.lanes.set(h.uid, {
        x: h.x * TO_PX, y: h.y * TO_PX, hw: h.halfWFx * TO_PX, hh: h.halfHFx * TO_PX, lastLive: world.tick,
      });
    }
  }

  draw(g: Graphics, tick: number, reducedMotion: boolean): void {
    if (this.lanes.size === 0) return;
    for (const lane of this.lanes.values()) {
      const t = (tick - lane.lastLive) / 10;
      if (t <= 0 || t >= 1) continue;
      for (let i = 0; i < 8; i++) {
        const dy = lane.hh * ((i + 0.5) / 4 - 1);
        const drift = (reducedMotion ? 2 : 2 + t * (i % 2 ? 6 : 10)) * S;
        const span = (1 - t) * S * 3;
        const dx = lane.hw + drift;
        g.moveTo(lane.x - dx, lane.y + dy - span).lineTo(lane.x - dx, lane.y + dy + span)
          .moveTo(lane.x + dx, lane.y - dy - span).lineTo(lane.x + dx, lane.y - dy + span);
      }
      g.stroke(strokeStyle(S, COLORS.slagHot, 0.65 * (1 - t)));
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Core V2 Stage Mechanics & Enemy Status Hazard VFX (D-002, D-048, D-083)
// Strictly rendered below L6_EnemyBullets; zero forbidden magenta across all 5 vision modes.
// ─────────────────────────────────────────────────────────────────────────────

export type V8StageHazardKind =
  | 'slag_jet'
  | 'lightning_column'
  | 'vortex_field'
  | 'searchlight_cone'
  | 'solid_wall'
  | 'trench_wall';

export const V8_STAGE_HAZARD_KINDS: readonly V8StageHazardKind[] = [
  'slag_jet',
  'lightning_column',
  'vortex_field',
  'searchlight_cone',
  'solid_wall',
  'trench_wall',
] as const;

const V8_STAGE_HAZARD_KIND_SET: ReadonlySet<string> = new Set(V8_STAGE_HAZARD_KINDS);

export function isV8StageHazardKind(kind: string): kind is V8StageHazardKind {
  return V8_STAGE_HAZARD_KIND_SET.has(kind);
}

/** Narrow structural reader for v7/v8 HazardSlot + Lane 0A StageMechanics fields. */
export interface V8HazardZoneRead {
  readonly active: boolean;
  readonly uid: number;
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly radiusFx: number;
  readonly remainingTicks: number;
  readonly maxTicks: number;
  readonly tickInterval: number;
  readonly telegraphTicks: number;
  readonly shape: 'circle' | 'rect';
  readonly halfWFx: number;
  readonly halfHFx: number;
  /** Direction (Angle1024, `0 = +X`, `256 = +Y` down): searchlight cone centre, column / jet axis. */
  readonly angleAng?: number;
  /** Magnitude: vortex pull (Fx/t), searchlight cone half-angle (Angle1024). */
  readonly forceFx?: number;
  /** Owning enemy uid (`-1` = stage-authored). */
  readonly ownerUid?: number;
  readonly pilot?: number;
  readonly damageSub?: number;
}

/** Contact damage is authoritative in combat. Older readers may only carry pilot credit. */
export function isFriendlyStageHazard(h: Readonly<V8HazardZoneRead>): boolean {
  if (h.kind !== 'slag_jet' && h.kind !== 'lightning_column') return false;
  return h.damageSub === undefined ? h.pilot !== undefined && h.pilot >= 0 : h.damageSub === 0;
}

/** Player-triggered slag valves and storm buoys (D-090). */
export const FRIENDLY_HAZARD_PALETTE = {
  ink: 0x042d30,
  fill: 0x00635d,
  edge: 0x3bffdf,
  core: 0x8affdd,
} as const;

/** World-space Q24.8 AABB for active live `solid_wall` hazards that clip rendered searchlight cones. */
export interface SearchlightOccluderBox {
  readonly x: number;
  readonly y: number;
  readonly halfWFx: number;
  readonly halfHFx: number;
}

export type SubsurfaceCueState = 'submerged' | 'warning';
export type SubsurfaceCueMode = 'water' | 'lava';

/** Audited zero-magenta palette tokens for all Core V2 stage hazards & status cues (D-048). */
export const STAGE_HAZARD_PALETTE = {
  slagDark: V03_LIVING.huskDark,
  slagBase: COLORS.mortarFill,
  slagGlow: COLORS.slagGlow,
  slagWarning: COLORS.slagWarning,
  slagHot: COLORS.slagHot,
  lightningOutline: ENEMY.outline,
  lightningOuter: V03_LIVING.arcOuter,
  lightningCore: V03_LIVING.arcCore,
  lightningFoam: V03_LIVING.geyserFoam,
  vortexFill: COLORS.cryoFill,
  vortexSlate: V03_LIVING.geyserMid,
  vortexTeal: V03_LIVING.geyserFoam,
  vortexRim: COLORS.cryoRing,
  searchlightGold: FX.flashCream,
  searchlightGoldMid: COLORS.clearGold,
  searchlightAmber: COLORS.phaseAmber,
  searchlightLock: COLORS.mortarRing,
  wallOutline: ENEMY.outline,
  wallDeep: ENEMY.steelDeep,
  wallDark: ENEMY.steelDark,
  wallMid: ENEMY.steel,
  wallHi: ENEMY.steelHi,
  wallRivet: ENEMY.rivet,
  wallRail: V03_LIVING.railSteel,
  wallHazardYellow: COLORS.cautionAmber,
  wallHazardDark: COLORS.cautionDark,
  trenchDeep: V03_LIVING.huskDark,
  trenchPlate: ENEMY.steelDeep,
  trenchRib: ENEMY.steelDark,
  trenchCrimsonDark: PLAYER.p1.dark,
  trenchCrimson: PLAYER.p1.main,
  trenchVermilion: COLORS.warningVermilion,
  trenchHot: COLORS.phaseAmber,
  relayOutline: V03_LIVING.huskDark,
  relayCyan: V03_LIVING.arcOuter,
  relayCyanHi: COLORS.sectorCyan,
  relayFill: COLORS.cryoFill,
  relayGold: COLORS.sectorGold,
  rippleDark: V03_LIVING.geyserBase,
  rippleMid: V03_LIVING.geyserMid,
  rippleFoam: V03_LIVING.geyserFoam,
  sonarCyan: COLORS.cryoRing,
  sonarHi: COLORS.cryoFrost,
} as const;

const TWO_PI = Math.PI * 2;
const BAYER_4X4: readonly number[] = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

const ZONE_EXTENTS: [number, number] = [0, 0];

function zoneHalfExtents(h: Readonly<V8HazardZoneRead>, defaultHalfW: number, defaultHalfH: number): readonly [number, number] {
  const r = h.radiusFx * TO_PX;
  const hw = h.halfWFx > 0 ? h.halfWFx * TO_PX : r > 0 ? r : defaultHalfW;
  const hh = h.halfHFx > 0 ? h.halfHFx * TO_PX : r > 0 ? r : defaultHalfH;
  ZONE_EXTENTS[0] = Math.max(4 * S, hw);
  ZONE_EXTENTS[1] = Math.max(4 * S, hh);
  return ZONE_EXTENTS;
}

/** Deterministic jagged horizontal offset for cracks and lightning bolts (zero Math.random). */
function zigOffset(seed: number, step: number, ampPx: number): number {
  const v = Math.imul((seed + step * 37) ^ 0x45d9f3b, 0x119de1f3);
  const norm = (((v ^ (v >>> 15)) >>> 0) & 0xff) / 127.5 - 1;
  return Math.round(norm * ampPx);
}

/** Paired dashes mark friendly columns even in monochrome. Lethal edges go solid when live. */
function drawColumnEdge(
  g: Graphics, h: Readonly<V8HazardZoneRead>, x: number, top: number, hw: number, height: number,
): void {
  const edge = EDGE_PATH.clear();
  const friendly = isFriendlyStageHazard(h);
  const slag = h.kind === 'slag_jet';
  const warning = h.telegraphTicks > 0;
  if (friendly || warning) {
    brokenSide(edge, x - hw, top, 0, height);
    brokenSide(edge, x + hw, top, 0, height);
    if (friendly) {
      const inset = 3 * S;
      brokenSide(edge, x - hw + inset, top, 0, height);
      brokenSide(edge, x + hw - inset, top, 0, height);
      outlined(g, edge, 1, FRIENDLY_HAZARD_PALETTE.edge, FRIENDLY_HAZARD_PALETTE.ink);
      return;
    }
    if (slag) {
      brokenSide(edge, x - hw, top, hw * 2, 0);
      brokenSide(edge, x - hw, top + height, hw * 2, 0);
    }
  } else {
    edge.rect(x - hw, top, hw * 2, height);
  }
  const color = slag ? STAGE_HAZARD_PALETTE.slagWarning : STAGE_HAZARD_PALETTE.lightningOuter;
  const ink = slag ? COLORS.cautionDark : STAGE_HAZARD_PALETTE.lightningOutline;
  outlined(g, edge, warning ? 1 : 1.5, color, ink);
}

/** S7 `slag_jet`: tectonic fissure crack telegraph → bubbling lava column (clamped to viewport, stepped dither edges & dark keyline). */
function drawSlagJet(
  g: Graphics,
  h: Readonly<V8HazardZoneRead>,
  tick: number,
  pulse: number,
  reducedMotion: boolean,
  reducedFlash: boolean,
): void {
  const x = Math.round(h.x * TO_PX);
  const y = Math.round(h.y * TO_PX);
  const [hw, hh] = zoneHalfExtents(h, 14 * S, 64 * S);
  const warning = h.telegraphTicks > 0;
  const friendly = isFriendlyStageHazard(h);
  const dark = friendly ? FRIENDLY_HAZARD_PALETTE.ink : STAGE_HAZARD_PALETTE.slagDark;
  const baseFill = friendly ? FRIENDLY_HAZARD_PALETTE.fill : STAGE_HAZARD_PALETTE.slagBase;
  const glow = friendly ? FRIENDLY_HAZARD_PALETTE.edge : STAGE_HAZARD_PALETTE.slagGlow;
  const hot = friendly ? FRIENDLY_HAZARD_PALETTE.core : STAGE_HAZARD_PALETTE.slagHot;
  const top = Math.max(0, y - hh);
  const bot = Math.min(PLAYFIELD_H * S, y + hh);
  const colH = Math.max(2 * S, bot - top);

  if (warning) {
    // Stronger tectonic basalt fissure floor + dark keyline + pulsing jagged magma crack telegraph
    g.rect(x - hw, top, hw * 2, colH).fill(fillStyle(dark, reducedFlash ? 0.34 : 0.38));
    const crack = BOLT_PATH.clear();
    const segs = Math.max(4, Math.min(12, Math.round(colH / (18 * S))));
    const seed = h.uid * 13 + (reducedFlash ? 0 : (tick >> 3) & 3);
    crack.moveTo(x, top + 2 * S);
    for (let i = 1; i < segs; i++) {
      const py = top + ((colH - 4 * S) * i) / segs;
      const px = x + zigOffset(seed, i, Math.min(hw * 0.6, 5 * S));
      crack.lineTo(px, py);
      // Short lateral crust fracture spurs along the tectonic seam
      const spurDir = (i & 1) === 0 ? 1 : -1;
      const spurLen = Math.min(hw * 0.45, 4 * S);
      crack.moveTo(px, py).lineTo(px + spurDir * spurLen, py + spurDir * S).moveTo(px, py);
    }
    crack.lineTo(x, bot - 2 * S);
    const glowAlpha = reducedFlash ? 0.72 : 0.62 + 0.32 * pulse;
    g.path(crack).stroke(strokeRound(3.5 * S, dark, 0.92));
    g.path(crack).stroke(strokeRound(1.5 * S, glow, glowAlpha));
    const crackCore = friendly ? hot : STAGE_HAZARD_PALETTE.slagWarning;
    g.path(crack).stroke(strokeStyle(0.75 * S, crackCore, glowAlpha));

    drawColumnEdge(g, h, x, top, hw, colH);
    return;
  }

  // Active bubbling molten lava column with dark ink backing, stepped/dithered edges & rising bubbles
  const fade = Math.min(1, h.remainingTicks / Math.max(1, Math.min(16, h.maxTicks)));
  const heatPulse = reducedFlash ? 0.5 : pulse;
  g.rect(x - hw, top, hw * 2, colH).fill(fillStyle(baseFill, (0.48 + 0.1 * heatPulse) * fade));
  g.rect(x - hw * 0.68, top, hw * 1.36, colH).fill(fillStyle(glow, (0.38 + 0.14 * heatPulse) * fade));
  g.rect(x - hw * 0.3, top, hw * 0.6, colH).fill(fillStyle(hot, (0.34 + 0.16 * heatPulse) * fade));

  // Stepped Bayer-dithered pixel-art molten margins inside the exact hitbox bounds `[x - hw, x + hw]`
  const cell = 4 * S;
  const block = 2 * S;
  const rowShift = reducedMotion ? 0 : (tick >> 2) & 3;
  const marginW = Math.min(block, hw * 0.5);
  let hasDarkDither = false;
  for (let row = 0, py = top; py + block <= bot; row++, py += cell) {
    const bL = BAYER_4X4[((row + rowShift) & 3) * 4 + (h.uid & 3)]!;
    const bR = BAYER_4X4[((row + rowShift + 2) & 3) * 4 + ((h.uid + 1) & 3)]!;
    if (bL < 5) {
      g.rect(x - hw, py, marginW, block);
      hasDarkDither = true;
    }
    if (bR < 5) {
      g.rect(x + hw - marginW, py, marginW, block);
      hasDarkDither = true;
    }
  }
  if (hasDarkDither) g.fill(fillStyle(dark, 0.55 * fade));
  let hasGlowDither = false;
  for (let row = 0, py = top; py + block <= bot; row++, py += cell) {
    const bL = BAYER_4X4[((row + rowShift) & 3) * 4 + (h.uid & 3)]!;
    const bR = BAYER_4X4[((row + rowShift + 2) & 3) * 4 + ((h.uid + 1) & 3)]!;
    if (bL >= 5 && bL < 10) {
      g.rect(x - hw + block * 0.5, py, marginW, block);
      hasGlowDither = true;
    }
    if (bR >= 5 && bR < 10) {
      g.rect(x + hw - marginW - block * 0.5, py, marginW, block);
      hasGlowDither = true;
    }
  }
  if (hasGlowDither) g.fill(fillStyle(glow, 0.62 * fade));

  // Dark inner keyline along both vertical column walls (inside hitbox extents)
  g.moveTo(x - hw + S * 0.5, top).lineTo(x - hw + S * 0.5, bot)
    .moveTo(x + hw - S * 0.5, top).lineTo(x + hw - S * 0.5, bot)
    .stroke(strokeStyle(1.25 * S, dark, 0.72 * fade));

  // Deterministic rising lava bubbles inside the viewport-clamped column
  const bubbleCount = Math.max(3, Math.min(8, Math.round(colH / (20 * S))));
  const animShift = reducedMotion ? 0 : tick * 1.6 * S;
  const span = Math.max(8 * S, colH - 6 * S);
  for (let i = 0; i < bubbleCount; i++) {
    const phase = ((i * span) / bubbleCount + animShift + h.uid * 11) % span;
    const by = bot - 3 * S - phase;
    const bx = x + zigOffset(h.uid + 7, i, Math.max(2 * S, hw * 0.55));
    const br = ((i & 1) === 0 ? 2.5 : 1.75) * S;
    g.circle(bx, by, br).fill(fillStyle(hot, 0.72 * fade));
    g.circle(bx, by, br).stroke(strokeStyle(0.75 * S, dark, 0.75 * fade));
  }
  drawColumnEdge(g, h, x, top, hw, colH);
}

/** S8 `lightning_column`: crackling cyan/white warning column → sharp vertical bolt + sea arc splash. */
function drawLightningColumn(
  g: Graphics,
  h: Readonly<V8HazardZoneRead>,
  tick: number,
  pulse: number,
  reducedMotion: boolean,
  reducedFlash: boolean,
): void {
  const x = Math.round(h.x * TO_PX);
  const y = Math.round(h.y * TO_PX);
  const [hw, hh] = zoneHalfExtents(h, 10 * S, 160 * S);
  const top = y - hh;
  const bot = y + hh;
  const warning = h.telegraphTicks > 0;
  const friendly = isFriendlyStageHazard(h);
  const ink = friendly ? FRIENDLY_HAZARD_PALETTE.ink : STAGE_HAZARD_PALETTE.lightningOutline;
  const wash = friendly ? FRIENDLY_HAZARD_PALETTE.fill : STAGE_HAZARD_PALETTE.lightningOuter;
  const core = friendly ? FRIENDLY_HAZARD_PALETTE.core : STAGE_HAZARD_PALETTE.lightningCore;
  const segs = Math.max(6, Math.min(16, Math.round((hh * 2) / (20 * S))));

  if (warning) {
    const washAlpha = reducedFlash ? 0.11 : 0.08 + 0.08 * pulse;
    g.rect(x - hw, top, hw * 2, hh * 2).fill(fillStyle(wash, washAlpha));
    drawColumnEdge(g, h, x, top, hw, hh * 2);

    // Crackling preview arcs
    const crackle = BOLT_PATH.clear();
    const jitterSeed = h.uid * 19 + (reducedMotion || reducedFlash ? 0 : (tick >> 1) & 7);
    crackle.moveTo(x, top);
    for (let i = 1; i < segs; i++) {
      const py = top + ((hh * 2) * i) / segs;
      crackle.lineTo(x + zigOffset(jitterSeed, i, hw * 0.72), py);
    }
    crackle.lineTo(x, bot);
    g.path(crackle).stroke(strokeStyle(1 * S, core, reducedFlash ? 0.55 : 0.45 + 0.35 * pulse));
    return;
  }

  // Active sharp vertical bolt + sea arc splash
  const boltSeed = h.uid * 29 + (reducedMotion || reducedFlash ? 0 : tick & 7);
  const bolt = BOLT_PATH.clear();
  bolt.moveTo(x, top);
  for (let i = 1; i < segs; i++) {
    const py = top + ((hh * 2) * i) / segs;
    bolt.lineTo(x + zigOffset(boltSeed, i, Math.min(hw * 0.85, 8 * S)), py);
  }
  bolt.lineTo(x, bot);

  // Contact remains lethal through the last tick. Only the bolt core pulses.
  const coreAlpha = reducedFlash ? 0.78 : 0.86 + 0.08 * pulse;
  g.rect(x - hw, top, hw * 2, hh * 2).fill(fillStyle(wash, reducedFlash ? 0.14 : 0.22));
  g.path(bolt).stroke(strokeRound(5 * S, ink, 0.82));
  g.path(bolt).stroke(strokeRound(3 * S, friendly ? FRIENDLY_HAZARD_PALETTE.edge : wash, 0.92));
  g.path(bolt).stroke(strokeRound(1.4 * S, core, coreAlpha));

  // Sea arc splash at impact base (or center for localized discharges)
  const splashR = Math.max(10 * S, hw * 1.45);
  const splashY = Math.min((PLAYFIELD_H - 6) * S, Math.max(splashR + S, y + hh * 0.82));
  const splash = SPLASH_PATH.clear();
  splash.moveTo(x - splashR, splashY).arc(x, splashY, splashR, Math.PI, TWO_PI);
  splash.moveTo(x - splashR * 0.58, splashY).arc(x, splashY, splashR * 0.58, Math.PI, TWO_PI);
  const foam = friendly ? FRIENDLY_HAZARD_PALETTE.edge : STAGE_HAZARD_PALETTE.lightningFoam;
  g.path(splash).stroke(strokeStyle(1.5 * S, foam, 0.72));
  for (let k = -1; k <= 1; k += 2) {
    const fx = x + k * splashR * 0.9;
    const fy = splashY - splashR * 0.55;
    g.moveTo(x + k * 2 * S, splashY - 2 * S)
      .lineTo(x + k * splashR * 0.45, splashY - splashR * 0.35)
      .lineTo(fx, fy)
      .stroke(strokeStyle(1 * S, core, 0.8));
  }
  drawColumnEdge(g, h, x, top, hw, hh * 2);
}

const VORTEX_RING_RATIOS: readonly number[] = [1.0, 0.68, 0.36];
const VORTEX_RING_SPEEDS: readonly number[] = [1.0, -1.4, 1.9];
const VORTEX_RING_COLORS: readonly number[] = [
  STAGE_HAZARD_PALETTE.vortexRim,
  STAGE_HAZARD_PALETTE.vortexTeal,
  STAGE_HAZARD_PALETTE.vortexSlate,
];
const VORTEX_RING_ALPHAS: readonly number[] = [0.52, 0.44, 0.4];

/** S8 `vortex_field`: subtle rotating concentric teal/slate current arcs showing pull radius. */
function drawVortexField(
  g: Graphics,
  h: Readonly<V8HazardZoneRead>,
  tick: number,
  reducedMotion: boolean,
  reducedFlash: boolean,
): void {
  const x = Math.round(h.x * TO_PX);
  const y = Math.round(h.y * TO_PX);
  const r = Math.max(14 * S, h.radiusFx * TO_PX);
  const warning = h.telegraphTicks > 0;
  const alphaScale = warning ? 0.55 : 1;

  g.circle(x, y, r).fill(fillStyle(STAGE_HAZARD_PALETTE.vortexFill, (reducedFlash ? 0.05 : 0.07) * alphaScale));

  const spin = reducedMotion ? 0 : ((tick * 0.035) % TWO_PI);
  for (let ri = 0; ri < 3; ri++) {
    const rad = r * VORTEX_RING_RATIOS[ri]!;
    const speed = VORTEX_RING_SPEEDS[ri]!;
    const color = VORTEX_RING_COLORS[ri]!;
    const baseAlpha = VORTEX_RING_ALPHAS[ri]!;
    const p = RING_PATHS[ri]!.clear();
    const arcCount = 4;
    const step = TWO_PI / arcCount;
    for (let k = 0; k < arcCount; k++) {
      const a0 = spin * speed + k * step + ri * 0.4;
      const a1 = a0 + step * 0.58;
      p.moveTo(x + Math.cos(a0) * rad, y + Math.sin(a0) * rad).arc(x, y, rad, a0, a1);
    }
    // Dark ink keyline behind current arcs so the pull field pops against stormy ocean waves
    g.path(p).stroke(strokeStyle((ri === 0 ? 2.5 : 2) * S, STAGE_HAZARD_PALETTE.lightningOutline, 0.65 * alphaScale));
    g.path(p).stroke(strokeStyle((ri === 0 ? 1.25 : 1) * S, color, baseAlpha * alphaScale));
  }

  // Four keylined, high-contrast inward chevrons on the outer rim showing pull direction
  const chev = CHEV_PATH.clear();
  for (let k = 0; k < 4; k++) {
    const a = spin * 0.5 + k * (Math.PI / 2);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const tipR = r - 4.5 * S;
    const wingR = r + 1.5 * S;
    const perpX = -sa * 3.5 * S;
    const perpY = ca * 3.5 * S;
    chev
      .moveTo(x + ca * wingR + perpX, y + sa * wingR + perpY)
      .lineTo(x + ca * tipR, y + sa * tipR)
      .lineTo(x + ca * wingR - perpX, y + sa * wingR - perpY);
  }
  g.path(chev).stroke(strokeStyle(2.5 * S, STAGE_HAZARD_PALETTE.lightningOutline, 0.78 * alphaScale));
  g.path(chev).stroke(strokeStyle(1.25 * S, STAGE_HAZARD_PALETTE.vortexRim, 0.85 * alphaScale));
}

/** Resolve searchlight cone heading in radians from `HazardSlot.angleAng` (Angle1024, `0 = +X`, `256 = +Y` down). */
export function resolveSearchlightAngleRad(h: Readonly<V8HazardZoneRead>, overrideAngleRad?: number): number {
  if (overrideAngleRad !== undefined) return overrideAngleRad;
  if (h.angleAng !== undefined) return ((((h.angleAng % 1024) + 1024) % 1024) / 1024) * TWO_PI;
  return Math.PI / 2;
}

/** Resolve searchlight cone half-spread in radians from `HazardSlot.forceFx` (Angle1024, default ~14°). */
export function resolveSearchlightHalfAngleRad(h: Readonly<V8HazardZoneRead>): number {
  if (h.forceFx !== undefined && h.forceFx > 0) {
    return Math.min(Math.PI, (h.forceFx / 1024) * TWO_PI);
  }
  return 0.24;
}

/** Pure geometric check for whether a world Q24.8 point lies inside a `searchlight_cone` wedge. */
export function isPointInsideSearchlightCone(
  h: Readonly<V8HazardZoneRead>,
  pxFx: number,
  pyFx: number,
  overrideAngleRad?: number,
): boolean {
  const dx = pxFx - h.x;
  const dy = pyFx - h.y;
  const rangeFx = h.radiusFx > 0 ? h.radiusFx : h.halfHFx > 0 ? h.halfHFx : 110 * FX_SCALE;
  const distSq = dx * dx + dy * dy;
  if (distSq > rangeFx * rangeFx) return false;
  if (distSq < 1) return true;
  const center = resolveSearchlightAngleRad(h, overrideAngleRad);
  const halfAng = resolveSearchlightHalfAngleRad(h);
  let diff = (Math.atan2(dy, dx) - center) % TWO_PI;
  if (diff <= -Math.PI) diff += TWO_PI;
  else if (diff > Math.PI) diff -= TWO_PI;
  return Math.abs(diff) <= halfAng;
}

/** Ray-AABB entry distance along `(ox, oy) + t * (dx, dy)` in `[0, maxDist]`; returns `maxDist` on miss. */
function rayAabbDist(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  maxDist: number,
): number {
  let tmin = 0;
  let tmax = maxDist;
  if (Math.abs(dx) < 1e-6) {
    if (ox < minX || ox > maxX) return maxDist;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return maxDist;
  }
  if (Math.abs(dy) < 1e-6) {
    if (oy < minY || oy > maxY) return maxDist;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return maxDist;
  }
  return tmin >= 0 && tmin < maxDist ? tmin : maxDist;
}

// Reusable typed scratch buffers for drawSearchlightCone (zero per-frame heap allocations).
let wallMinX = new Float64Array(16);
let wallMinY = new Float64Array(16);
let wallMaxX = new Float64Array(16);
let wallMaxY = new Float64Array(16);
let sampleAngles = new Float64Array(256);
const SEARCHLIGHT_ANGULAR_STEPS = 7;
const angMaxDist = new Float64Array(SEARCHLIGHT_ANGULAR_STEPS);
const angCos = new Float64Array(SEARCHLIGHT_ANGULAR_STEPS);
const angSin = new Float64Array(SEARCHLIGHT_ANGULAR_STEPS);

function ensureWallCapacity(count: number): void {
  if (count <= wallMinX.length) return;
  let cap = wallMinX.length;
  while (cap < count) cap <<= 1;
  wallMinX = new Float64Array(cap);
  wallMinY = new Float64Array(cap);
  wallMaxX = new Float64Array(cap);
  wallMaxY = new Float64Array(cap);
}

function pushSampleAngle(count: number, value: number): number {
  if (count >= sampleAngles.length) {
    const next = new Float64Array(sampleAngles.length << 1);
    next.set(sampleAngles);
    sampleAngles = next;
  }
  sampleAngles[count] = value;
  return count + 1;
}

function castSearchlightRay(ox: number, oy: number, ang: number, rangePx: number, wallCount: number): number {
  if (wallCount === 0) return rangePx;
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  let best = rangePx;
  for (let i = 0; i < wallCount; i++) {
    const d = rayAabbDist(ox, oy, dx, dy, wallMinX[i]!, wallMinY[i]!, wallMaxX[i]!, wallMaxY[i]!, best);
    if (d < best) best = d;
  }
  return best;
}

/**
 * S9 `searchlight_cone`: additive warm-gold Bayer-dithered wedge + cream rim under bullets (D-048);
 * shifts amber/orange as authoritative `lockProgressBps` builds, and clips cleanly at active `solid_wall` boxes.
 */
export function drawSearchlightCone(
  g: Graphics,
  h: Readonly<V8HazardZoneRead>,
  tick: number,
  reducedFlash: boolean,
  lockProgressBps = 0,
  solidWalls: readonly SearchlightOccluderBox[] = [],
  overrideAngleRad?: number,
): void {
  const ox = Math.round(h.x * TO_PX);
  const oy = Math.round(h.y * TO_PX);
  const rangePx = Math.max(40 * S, (h.radiusFx > 0 ? h.radiusFx : h.halfHFx > 0 ? h.halfHFx : 110 * FX_SCALE) * TO_PX);
  const angle = resolveSearchlightAngleRad(h, overrideAngleRad);
  const halfAng = resolveSearchlightHalfAngleRad(h);

  const lockRatio = Math.max(0, Math.min(1, lockProgressBps / 10_000));
  const locked = lockRatio >= 0.25;

  // Use warmer pale gold (`searchlightGoldMid`) for additive body fill + cream rim (`searchlightGold`)
  // so overlapping additive cones never sum to pure white (D-048).
  const bodyColor = locked
    ? lockRatio >= 0.7
      ? STAGE_HAZARD_PALETTE.searchlightLock
      : STAGE_HAZARD_PALETTE.searchlightAmber
    : STAGE_HAZARD_PALETTE.searchlightGoldMid;
  const rimColor = locked ? STAGE_HAZARD_PALETTE.searchlightAmber : STAGE_HAZARD_PALETTE.searchlightGold;

  const a0 = angle - halfAng;
  const a1 = angle + halfAng;
  const wallCount = solidWalls.length;
  if (wallCount > 0) {
    ensureWallCapacity(wallCount);
    for (let i = 0; i < wallCount; i++) {
      const w = solidWalls[i]!;
      const wx = Math.round(w.x * TO_PX);
      const wy = Math.round(w.y * TO_PX);
      const hw = Math.max(4 * S, w.halfWFx * TO_PX);
      const hh = Math.max(4 * S, w.halfHFx * TO_PX);
      wallMinX[i] = wx - hw;
      wallMinY[i] = wy - hh;
      wallMaxX[i] = wx + hw;
      wallMaxY[i] = wy + hh;
    }
  }

  const wedge = WEDGE_PATH.clear();
  if (wallCount === 0) {
    wedge.moveTo(ox, oy).lineTo(ox + Math.cos(a0) * rangePx, oy + Math.sin(a0) * rangePx).arc(ox, oy, rangePx, a0, a1).closePath();
  } else {
    const fanSteps = 16;
    let angleCount = 0;
    for (let i = 0; i <= fanSteps; i++) {
      angleCount = pushSampleAngle(angleCount, a0 + ((a1 - a0) * i) / fanSteps);
    }
    const eps = 1e-4;
    for (let i = 0; i < wallCount; i++) {
      const minX = wallMinX[i]!;
      const minY = wallMinY[i]!;
      const maxX = wallMaxX[i]!;
      const maxY = wallMaxY[i]!;
      for (let c = 0; c < 4; c++) {
        const cx = (c & 1) === 0 ? minX : maxX;
        const cy = (c & 2) === 0 ? minY : maxY;
        let delta = (Math.atan2(cy - oy, cx - ox) - angle) % TWO_PI;
        if (delta <= -Math.PI) delta += TWO_PI;
        else if (delta > Math.PI) delta -= TWO_PI;
        const relAng = angle + delta;
        if (relAng > a0 + eps && relAng < a1 - eps) {
          angleCount = pushSampleAngle(angleCount, relAng - eps);
          angleCount = pushSampleAngle(angleCount, relAng);
          angleCount = pushSampleAngle(angleCount, relAng + eps);
        }
      }
    }
    // Insertion sort in place on [0, angleCount) (zero allocation).
    for (let i = 1; i < angleCount; i++) {
      const key = sampleAngles[i]!;
      let j = i - 1;
      while (j >= 0 && sampleAngles[j]! > key) {
        sampleAngles[j + 1] = sampleAngles[j]!;
        j--;
      }
      sampleAngles[j + 1] = key;
    }
    wedge.moveTo(ox, oy);
    for (let i = 0; i < angleCount; i++) {
      const ang = sampleAngles[i]!;
      const dist = castSearchlightRay(ox, oy, ang, rangePx, wallCount);
      wedge.lineTo(ox + Math.cos(ang) * dist, oy + Math.sin(ang) * dist);
    }
    wedge.closePath();
  }

  const pulse = reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((tick * TWO_PI) / 14);
  const fillAlpha = (reducedFlash ? 0.12 : 0.13 + 0.04 * pulse) + lockRatio * 0.07;
  g.path(wedge).fill(fillStyle(bodyColor, fillAlpha));

  // Crisp 4×4 Bayer-dithered stipple bands along radial rings inside the cone (batched per alpha band)
  const cell = 3 * S;
  const halfCell = cell >> 1;
  const radialSteps = Math.max(4, Math.min(10, Math.floor(rangePx / (12 * S))));
  const bayerPhase = reducedFlash ? 0 : (tick >> 2) & 3;
  const reducedMul = reducedFlash ? 0.8 : 1;
  for (let ai = 0; ai < SEARCHLIGHT_ANGULAR_STEPS; ai++) {
    const t = ai / (SEARCHLIGHT_ANGULAR_STEPS - 1);
    const ang = a0 + (a1 - a0) * t;
    angCos[ai] = Math.cos(ang);
    angSin[ai] = Math.sin(ang);
    angMaxDist[ai] = castSearchlightRay(ox, oy, ang, rangePx, wallCount);
  }
  for (let ri = 1; ri <= radialSteps; ri++) {
    const frac = ri / radialSteps;
    const rad = frac * rangePx;
    const density = (1 - frac * 0.65) * (0.65 + 0.25 * lockRatio);
    const threshold = Math.round(density * 15);
    const bayerRow = ((ri + bayerPhase) & 3) * 4;
    let ringHasDots = false;
    for (let ai = 0; ai < SEARCHLIGHT_ANGULAR_STEPS; ai++) {
      if (rad > angMaxDist[ai]!) continue;
      if (BAYER_4X4[bayerRow + (ai & 3)]! > threshold) continue;
      const px = Math.round(ox + angCos[ai]! * rad);
      const py = Math.round(oy + angSin[ai]! * rad);
      g.rect(px - halfCell, py - halfCell, cell, cell);
      ringHasDots = true;
    }
    if (ringHasDots) {
      g.fill(fillStyle(rimColor, (0.2 + 0.12 * (1 - frac)) * reducedMul));
    }
  }

  // Clipped boundary rays + emitter lamp lens
  const r0 = castSearchlightRay(ox, oy, a0, rangePx, wallCount);
  const r1 = castSearchlightRay(ox, oy, a1, rangePx, wallCount);
  const edge = EDGE_PATH.clear();
  edge
    .moveTo(ox, oy)
    .lineTo(ox + Math.cos(a0) * r0, oy + Math.sin(a0) * r0)
    .moveTo(ox, oy)
    .lineTo(ox + Math.cos(a1) * r1, oy + Math.sin(a1) * r1);
  g.path(edge).stroke(strokeStyle(1 * S, rimColor, locked ? 0.68 : 0.42));
  g.circle(ox, oy, 3 * S).fill(fillStyle(bodyColor, 0.85));
}

/** Backbuffer pixel center and `(2 * halfW) × (2 * halfH)` dimensions for a `solid_wall` hazard. */
export interface SolidWallRectPx {
  readonly cx: number;
  readonly cy: number;
  readonly widthPx: number;
  readonly heightPx: number;
}

/** Resolve pixel-snapped center and `(2 * halfW) × (2 * halfH)` dimensions for a `solid_wall` hazard. */
export function resolveSolidWallRectPx(
  h: Readonly<Pick<V8HazardZoneRead, 'x' | 'y' | 'halfWFx' | 'halfHFx'> & { readonly radiusFx?: number }>,
): SolidWallRectPx {
  const cx = Math.round(h.x * TO_PX);
  const cy = Math.round(h.y * TO_PX);
  const r = (h.radiusFx ?? 0) * TO_PX;
  const hw = Math.max(4 * S, h.halfWFx > 0 ? h.halfWFx * TO_PX : r > 0 ? r : 24 * S);
  const hh = Math.max(4 * S, h.halfHFx > 0 ? h.halfHFx * TO_PX : r > 0 ? r : 8 * S);
  return { cx, cy, widthPx: hw * 2, heightPx: hh * 2 };
}

/** S9 `solid_wall`: beveled gunmetal blast-wall slab w/ yellow/black hazard trim and sliding rail edges (non-lethal cover). */
function drawSolidWall(
  g: Graphics,
  h: Readonly<V8HazardZoneRead>,
  reducedFlash: boolean,
  railOnly = false,
): void {
  const { cx: x, cy: y, widthPx: w, heightPx: height } = resolveSolidWallRectPx(h);
  const hw = w * 0.5;
  const hh = height * 0.5;
  const left = x - hw;
  const top = y - hh;
  const warning = h.telegraphTicks > 0;

  // Sliding rail tracks extending slightly beyond both horizontal ends
  const railExt = 8 * S;
  const railH = Math.max(2 * S, Math.min(4 * S, hh * 0.45));
  g.rect(left - railExt, y - railH, w + railExt * 2, railH * 2).fill(
    fillStyle(STAGE_HAZARD_PALETTE.wallOutline, warning ? 0.4 : 0.72),
  );
  g.moveTo(left - railExt, y)
    .lineTo(left + w + railExt, y)
    .stroke(strokeStyle(1.5 * S, STAGE_HAZARD_PALETTE.wallRail, warning ? 0.55 : 0.85));

  if (warning) {
    g.rect(left, top, w, height).fill(fillStyle(STAGE_HAZARD_PALETTE.wallDark, 0.25));
    const edge = EDGE_PATH.clear();
    brokenSide(edge, left, top, w, 0);
    brokenSide(edge, left, top + height, w, 0);
    brokenSide(edge, left, top, 0, height);
    brokenSide(edge, left + w, top, 0, height);
    outlined(g, edge, 1, STAGE_HAZARD_PALETTE.wallHazardYellow, STAGE_HAZARD_PALETTE.wallHazardDark);
    return;
  }

  // When the NB3 `v8b_s9_blast_wall_slab` sprite is mounted, keep only the recessed rail track underneath.
  if (railOnly) return;

  // Beveled gunmetal armor slab (NW key light -> SE shadow)
  g.rect(left, top, w, height).fill(fillStyle(STAGE_HAZARD_PALETTE.wallDeep, 0.96));
  const bevel = Math.min(3 * S, hw * 0.25, hh * 0.35);
  g.rect(left + bevel, top + bevel, Math.max(2 * S, w - bevel * 2), Math.max(2 * S, height - bevel * 2)).fill(
    fillStyle(STAGE_HAZARD_PALETTE.wallMid, 0.96),
  );

  // Top & left NW bright bevel highlight; bottom & right SE dark bevel
  g.moveTo(left + 1, top + height - 1)
    .lineTo(left + 1, top + 1)
    .lineTo(left + w - 1, top + 1)
    .stroke(strokeStyle(1.5 * S, STAGE_HAZARD_PALETTE.wallHi, 0.92));
  g.moveTo(left + w - 1, top + 1)
    .lineTo(left + w - 1, top + height - 1)
    .lineTo(left + 1, top + height - 1)
    .stroke(strokeStyle(1.5 * S, STAGE_HAZARD_PALETTE.wallOutline, 0.95));

  // Yellow/black hazard trim band along the lower edge (and upper edge on tall slabs)
  const trimH = Math.max(2 * S, Math.min(4 * S, height * 0.28));
  const stripeW = 5 * S;
  const stripeCount = Math.max(2, Math.floor(w / stripeW));
  const stripAlpha = reducedFlash ? 0.82 : 0.95;
  const drawHazardStrip = (stripY: number): void => {
    for (let parity = 0; parity < 2; parity++) {
      let any = false;
      for (let i = parity; i < stripeCount; i += 2) {
        const sx = left + i * stripeW;
        const sw = Math.min(stripeW, left + w - sx);
        if (sw <= 0) break;
        g.rect(sx, stripY, sw, trimH);
        any = true;
      }
      if (any) {
        g.fill(fillStyle(parity === 0 ? STAGE_HAZARD_PALETTE.wallHazardYellow : STAGE_HAZARD_PALETTE.wallHazardDark, stripAlpha));
      }
    }
  };
  drawHazardStrip(top + height - trimH - S);
  if (height >= 14 * S) drawHazardStrip(top + S);

  // Corner armor rivets
  const inset = Math.max(3 * S, bevel + S);
  const rivet = 1.5 * S;
  g.rect(left + inset - rivet * 0.5, y - rivet * 0.5, rivet, rivet)
    .rect(left + w - inset - rivet * 0.5, y - rivet * 0.5, rivet, rivet)
    .fill(fillStyle(STAGE_HAZARD_PALETTE.wallRivet, 0.9));
  g.rect(left, top, w, height).stroke(strokeStyle(1 * S, STAGE_HAZARD_PALETTE.wallOutline, 0.96));
}

/** S10 `trench_wall`: glowing crimson-ribbed inner reactor armored wall edges (lethal terrain contact). */
function drawTrenchWall(
  g: Graphics,
  h: Readonly<V8HazardZoneRead>,
  pulse: number,
  reducedFlash: boolean,
): void {
  const x = Math.round(h.x * TO_PX);
  const y = Math.round(h.y * TO_PX);
  const [hw, hh] = zoneHalfExtents(h, 24 * S, 180 * S);
  const left = x - hw;
  const top = y - hh;
  const w = hw * 2;
  const height = hh * 2;
  const warning = h.telegraphTicks > 0;
  // Determine which vertical edge faces the playfield center (270 * S / 2 = 135 * S)
  const centerX = 135 * S;
  const innerEdgeX = x < centerX ? left + w : left;
  const inwardDir = x < centerX ? -1 : 1;

  if (warning) {
    g.rect(left, top, w, height).fill(fillStyle(STAGE_HAZARD_PALETTE.trenchCrimsonDark, 0.16));
    const warnEdge = EDGE_PATH.clear();
    brokenSide(warnEdge, innerEdgeX, top, 0, height);
    outlined(g, warnEdge, 1.5, STAGE_HAZARD_PALETTE.trenchVermilion, STAGE_HAZARD_PALETTE.trenchDeep);
    return;
  }

  // Heavy dark reactor wall body
  g.rect(left, top, w, height).fill(fillStyle(STAGE_HAZARD_PALETTE.trenchDeep, 0.94));
  g.rect(left + 2 * S, top, Math.max(2 * S, w - 4 * S), height).fill(fillStyle(STAGE_HAZARD_PALETTE.trenchPlate, 0.92));

  // Glowing crimson reactor ribs spaced vertically along the armored wall (batched by color/alpha)
  const ribPitch = 14 * S;
  const ribCount = Math.max(2, Math.floor(height / ribPitch));
  const ribPulse = reducedFlash ? 0.72 : 0.65 + 0.35 * pulse;
  const ribW = Math.max(2 * S, w - 4 * S);
  const glowW = Math.min(w - 3 * S, 10 * S);
  const gx = inwardDir < 0 ? innerEdgeX - glowW - S : innerEdgeX + S;
  const hotX = gx + (inwardDir < 0 ? glowW * 0.5 : 0);
  const clampedGlowW = Math.max(2 * S, glowW);
  const clampedHotW = Math.max(1.5 * S, glowW * 0.5);
  for (let i = 0; i < ribCount; i++) {
    const ry = top + (i + 0.5) * (height / ribCount);
    g.rect(left + 2 * S, ry - 2.5 * S, ribW, 5 * S);
  }
  g.fill(fillStyle(STAGE_HAZARD_PALETTE.trenchRib, 0.9));
  for (let i = 0; i < ribCount; i++) {
    const ry = top + (i + 0.5) * (height / ribCount);
    g.rect(gx, ry - 1.5 * S, clampedGlowW, 3 * S);
  }
  g.fill(fillStyle(STAGE_HAZARD_PALETTE.trenchCrimson, 0.78 * ribPulse));
  for (let i = 0; i < ribCount; i++) {
    const ry = top + (i + 0.5) * (height / ribCount);
    g.rect(hotX, ry - 0.75 * S, clampedHotW, 1.5 * S);
  }
  g.fill(fillStyle(STAGE_HAZARD_PALETTE.trenchHot, 0.75 * ribPulse));

  // Distinct lethal hazard chevrons along the inner face (strictly inside `[left, left + w]` hitbox bounds)
  const chevPitch = 16 * S;
  const chevCount = Math.max(2, Math.floor(height / chevPitch));
  const chevTipX = innerEdgeX + inwardDir * Math.min(2 * S, w * 0.25);
  const chevWingX = innerEdgeX + inwardDir * Math.min(7 * S, Math.max(3 * S, w - 2 * S));
  const chevPath = CHEV_PATH.clear();
  for (let i = 0; i < chevCount; i++) {
    const cy = top + (i + 0.5) * (height / chevCount);
    chevPath
      .moveTo(chevWingX, cy - 3.5 * S)
      .lineTo(chevTipX, cy)
      .lineTo(chevWingX, cy + 3.5 * S);
  }
  g.path(chevPath).stroke(strokeStyle(3 * S, STAGE_HAZARD_PALETTE.trenchDeep, 0.92));
  g.path(chevPath).stroke(strokeStyle(1.4 * S, STAGE_HAZARD_PALETTE.wallHazardYellow, reducedFlash ? 0.85 : 0.95));

  // Crisp lethal inner corridor edge (keylined dark + crimson + hot core seam)
  g.moveTo(innerEdgeX, top).lineTo(innerEdgeX, top + height).stroke(strokeStyle(4 * S, STAGE_HAZARD_PALETTE.trenchDeep, 0.95));
  g.moveTo(innerEdgeX, top).lineTo(innerEdgeX, top + height).stroke(strokeStyle(2.2 * S, STAGE_HAZARD_PALETTE.trenchVermilion, 0.95));
  g.moveTo(innerEdgeX, top).lineTo(innerEdgeX, top + height).stroke(strokeStyle(1 * S, STAGE_HAZARD_PALETTE.trenchHot, ribPulse));
}

/**
 * Draw any non-additive Core V2 stage hazard (`slag_jet`, `lightning_column`, `vortex_field`,
 * `solid_wall`, `trench_wall`) onto `L5_flak` (strictly below `L6_EnemyBullets`).
 * `searchlight_cone` renders via `drawSearchlightCone` onto the additive `L5_searchlight` pass.
 */
export function drawStageHazard(
  g: Graphics,
  h: Readonly<V8HazardZoneRead>,
  tick: number,
  pulse: number,
  reducedMotion: boolean,
  reducedFlash: boolean,
  solidWallRailOnly = false,
): void {
  switch (h.kind) {
    case 'slag_jet':
      drawSlagJet(g, h, tick, pulse, reducedMotion, reducedFlash);
      break;
    case 'lightning_column':
      drawLightningColumn(g, h, tick, pulse, reducedMotion, reducedFlash);
      break;
    case 'vortex_field':
      drawVortexField(g, h, tick, reducedMotion, reducedFlash);
      break;
    case 'solid_wall':
      drawSolidWall(g, h, reducedFlash, solidWallRailOnly);
      break;
    case 'trench_wall':
      drawTrenchWall(g, h, pulse, reducedFlash);
      break;
    default:
      break;
  }
}

/**
 * Shield Relay energy link tether (from projector `shieldedByUid` to shielded ally)
 * + hexagonal aura ring around the shielded enemy. Drawn on L5 strictly below L6 enemy bullets.
 */
export function drawShieldRelayLink(
  g: Graphics,
  projXLogical: number,
  projYLogical: number,
  targetXLogical: number,
  targetYLogical: number,
  targetRadiusLogical: number,
  tick: number,
  reducedFlash: boolean,
  drawTether = true,
): void {
  const tx = Math.round(targetXLogical * S);
  const ty = Math.round(targetYLogical * S);
  const pulse = reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((tick * TWO_PI) / 16);

  if (drawTether) {
    const px = Math.round(projXLogical * S);
    const py = Math.round(projYLogical * S);
    const dx = tx - px;
    const dy = ty - py;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      // Dark keyline + thin pulsing cyan energy beam
      g.moveTo(px, py).lineTo(tx, ty).stroke(strokeRound(3 * S, STAGE_HAZARD_PALETTE.relayOutline, 0.72));
      g.moveTo(px, py).lineTo(tx, ty).stroke(strokeRound(1.5 * S, STAGE_HAZARD_PALETTE.relayCyan, 0.65 + 0.25 * pulse));
      // Gold energy pulse pips marching from projector toward shielded ally
      const pipCount = Math.max(2, Math.min(6, Math.floor(len / (16 * S))));
      const travel = reducedFlash ? 0.5 : (tick % 24) / 24;
      for (let i = 0; i < pipCount; i++) {
        const u = ((i + travel) / pipCount) % 1;
        g.circle(px + dx * u, py + dy * u, 1.5 * S);
      }
      g.fill(fillStyle(STAGE_HAZARD_PALETTE.relayGold, 0.85));
    }
  }

  // Hexagonal aura ring around the shielded ally
  const hexR = Math.max(9, targetRadiusLogical + 5) * S;
  const hex = EDGE_PATH.clear();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const vx = tx + Math.cos(a) * hexR;
    const vy = ty + Math.sin(a) * hexR;
    if (i === 0) hex.moveTo(vx, vy);
    else hex.lineTo(vx, vy);
  }
  hex.closePath();
  g.path(hex).fill(fillStyle(STAGE_HAZARD_PALETTE.relayFill, 0.1 + 0.05 * pulse));
  g.path(hex).stroke(strokeStyle(2.2 * S, STAGE_HAZARD_PALETTE.relayOutline, 0.78));
  g.path(hex).stroke(strokeStyle(1.1 * S, STAGE_HAZARD_PALETTE.relayCyanHi, 0.78 + 0.18 * pulse));
  // Gold vertex nodes on alternating hex corners
  for (let i = 0; i < 6; i += 2) {
    const a = (i * Math.PI) / 3;
    g.rect(tx + Math.cos(a) * hexR - S, ty + Math.sin(a) * hexR - S, 2 * S, 2 * S);
  }
  g.fill(fillStyle(STAGE_HAZARD_PALETTE.relayGold, 0.9));
}

/**
 * Submerged/warning ground-layer cue (`submergedState === 1 | 2` or `bossPresence === 2 | 3`):
 * draws crisp expanding water-ripple/sonar rings OR volcanic lava crack glow on the under layer.
 */
export function drawSubmergedRippleCue(
  g: Graphics,
  xLogical: number,
  yLogical: number,
  radiusLogical: number,
  state: SubsurfaceCueState,
  mode: SubsurfaceCueMode,
  tick: number,
  reducedFlash: boolean,
): void {
  const x = Math.round(xLogical * S);
  const y = Math.round(yLogical * S);
  const baseR = Math.max(8, radiusLogical) * S;
  const warning = state === 'warning';
  const phase = reducedFlash ? 0.35 : (tick % 36) / 36;
  const phase2 = (phase + 0.5) % 1;

  if (mode === 'lava') {
    // Cracked magma crust glow & broken basalt fracture plates for volcanic caldera bosses/burrowers
    const crustR = baseR * (warning ? 1.1 : 0.92);
    const crustAlpha = warning ? 0.42 : 0.28;
    g.circle(x, y, crustR).fill(fillStyle(STAGE_HAZARD_PALETTE.slagDark, crustAlpha));
    g.circle(x, y, crustR).stroke(strokeStyle(1.5 * S, STAGE_HAZARD_PALETTE.slagDark, warning ? 0.85 : 0.65));
    const crackColor = warning ? STAGE_HAZARD_PALETTE.slagHot : STAGE_HAZARD_PALETTE.slagGlow;
    const crackAlpha = warning ? (reducedFlash ? 0.8 : 0.72 + 0.25 * Math.sin(phase * TWO_PI)) : 0.64;
    const cracks = BOLT_PATH.clear();
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + 0.25;
      const midR = baseR * 0.52;
      const tipR = baseR * (warning ? 1.15 : 0.95);
      const bend = ((k & 1) === 0 ? 1 : -1) * 0.18;
      const mx = x + Math.cos(a + bend) * midR;
      const my = y + Math.sin(a + bend) * midR;
      const tx = x + Math.cos(a) * tipR;
      const ty = y + Math.sin(a) * tipR;
      cracks.moveTo(x, y).lineTo(mx, my).lineTo(tx, ty);
      // Forked secondary crust fracture branch
      const forkAng = a - bend * 1.6;
      const forkR = baseR * (warning ? 0.92 : 0.78);
      cracks.moveTo(mx, my).lineTo(x + Math.cos(forkAng) * forkR, y + Math.sin(forkAng) * forkR);
      // Stepped broken crust shard resting beside the fissure rim
      const cx = x + Math.cos(a + 0.35) * (crustR * 0.82);
      const cy = y + Math.sin(a + 0.35) * (crustR * 0.82);
      g.rect(cx - 1.5 * S, cy - S, 3 * S, 2 * S);
    }
    g.fill(fillStyle(STAGE_HAZARD_PALETTE.slagDark, warning ? 0.78 : 0.58));
    g.path(cracks).stroke(strokeRound((warning ? 3.2 : 2.2) * S, STAGE_HAZARD_PALETTE.slagDark, 0.88));
    g.path(cracks).stroke(strokeRound((warning ? 1.8 : 1.2) * S, crackColor, crackAlpha));
    g.circle(x, y, baseR * (0.45 + 0.55 * phase)).stroke(
      strokeStyle(1.25 * S, STAGE_HAZARD_PALETTE.slagWarning, (1 - phase) * (warning ? 0.85 : 0.52)),
    );
    return;
  }

  // Water ripple / sonar rings
  const ringCol = warning ? STAGE_HAZARD_PALETTE.sonarCyan : STAGE_HAZARD_PALETTE.rippleFoam;
  const ringCoreCol = warning ? STAGE_HAZARD_PALETTE.sonarHi : STAGE_HAZARD_PALETTE.rippleMid;
  g.circle(x, y, baseR * 0.78).fill(fillStyle(STAGE_HAZARD_PALETTE.rippleDark, warning ? 0.2 : 0.16));
  const ringW = (warning ? 1.5 : 1) * S;
  const ringMul = warning ? 0.82 : 0.55;
  g.circle(x, y, baseR * (0.45 + 0.85 * phase)).stroke(strokeStyle(ringW, ringCol, (1 - phase) * ringMul));
  g.circle(x, y, baseR * (0.45 + 0.85 * phase2)).stroke(strokeStyle(ringW, ringCol, (1 - phase2) * ringMul));
  if (warning) {
    // Crisp sonar ping crosshairs signaling imminent breach/surfacing
    const inner = baseR * 0.35;
    const outer = baseR * 0.85;
    const tickAlpha = reducedFlash ? 0.72 : 0.65 + 0.3 * Math.sin(phase * TWO_PI);
    g.moveTo(x - outer, y).lineTo(x - inner, y)
      .moveTo(x + inner, y).lineTo(x + outer, y)
      .moveTo(x, y - outer).lineTo(x, y - inner)
      .moveTo(x, y + inner).lineTo(x, y + outer)
      .stroke(strokeStyle(1 * S, ringCoreCol, tickAlpha));
  }
}
