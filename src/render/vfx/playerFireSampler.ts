import { PLANE_HULLS, muzzleNoseDyPx } from '@content/planeHulls';
import type { WeaponId } from '@content/types';
import { SHOT_BEHAVIOR } from '@content/v07SimTypes';
import { FX_SCALE, INPUT_BIT, MAX_PLAYER_SHOTS } from '@sim/constants';
import type { PlayerShotSlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import {
  OVERHAUL_BITS,
  isCompactDroneShot,
  isOrbiter,
  isPlantedAnchor,
  isSupernovaCrownShot,
} from '../overhaulVisuals';
import { PLAYFIELD_H, PLAYFIELD_W, RENDER_SCALE } from '../palette';
import type { LivingWorldSystem } from '../livingWorld';
import { coreSpritePixelScale, coreSpriteSize, type SpriteId } from '../sprites/proceduralBakery';
import {
  V8_FLAMER_BULB_IDS,
  V8_FLAMER_CROWN_HI_IDS,
  V8_FLAMER_CROWN_LO_IDS,
  V8_FLAMER_CROWN_SUPER_IDS,
  V8_FLAMER_MAX_IDS,
  V8_FLAMER_MED_IDS,
  V8_FLAMER_MUZZLE_T1_IDS,
  V8_FLAMER_MUZZLE_T2_IDS,
  V8_FLAMER_MUZZLE_T3_IDS,
  V8_FLAMER_WIDE_IDS,
  V8_SPREAD_CENTER_IDS,
  V8_SPREAD_CRESCENT_HI_IDS,
  V8_SPREAD_CRESCENT_LO_IDS,
  V8_SPREAD_FLAK_IDS,
  V8_SPREAD_HOT_IDS,
  V8_SPREAD_MUZZLE_T1_IDS,
  V8_SPREAD_MUZZLE_T2_IDS,
  V8_SPREAD_MUZZLE_T3_IDS,
  V8_SPREAD_SIDE_IDS,
  V8_BEAM_SHARD_IDS,
  V8_WINGMAN_SHOT_IDS,
} from '../sprites/bakery/v8fx/ids';
import { V7_JET_EXHAUST } from '../sprites/v7PlanesJets';
import type { BankIdx } from '../sprites/bakery/weaponPlanes';
import { v8PlaneRig } from '../sprites/v8PlaneRigs';
import {
  WASP_MUZZLE_DY,
  v8BeamArcId,
  v8BeamSeekerMuzzleId,
  v8BeamShotSpriteId,
  v8SeekerShotSpriteId,
  v8SeekerWaspSpriteId,
} from '../v8BeamSeeker';
import {
  v8ChakramShotSpriteId,
  x2V8MuzzleSpriteId,
  x2V8RotatesAlongVelocity,
  x2V8ShotSpriteId,
} from '../v8OverhaulFx';

// ─────────────────────────────────────────────────────────────────────────────
// Player-fire render samples (shared by the renderer AND the coverage measurer)
// ─────────────────────────────────────────────────────────────────────────────

export interface PlayerShotRenderSample {
  readonly spriteId: SpriteId;
  readonly pilot: 0 | 1;
  /** Interpolated anchor position (playfield px, float). */
  readonly x: number;
  readonly y: number;
  readonly scaleX: number;
  readonly scaleY: number;
  /**
   * Highest on-screen row (playfield px, integer) the drawn sprite may reach: the sim's
   * hard range cap (`SHARK_FIRE_MAX_EDGE_FX`, 260 px) measured from the shot's muzzle
   * origin. `-Infinity` when the shot has no hard range cap.
   */
  readonly minTop: number;
  /**
   * Lowest on-screen row (playfield px, integer, exclusive bottom edge) the drawn sprite may
   * reach. Emerald Beam segments are clipped at the muzzle nose (`floor(originY) -
   * muzzleNoseDyPx(weaponId)`) so no beam pixel ever draws through the fuselage or behind the tail,
   * at any interpolation alpha. `null` when the shot is not nose-anchored.
   */
  readonly maxBottom: number | null;
  /** Optional rotation in radians (0 for axis-aligned shots; used by oriented L4 `fx_arc_bolt` chains). */
  readonly rotation?: number;
  // p1: optional per-sample opacity (default 1) for flamer side/tail/outer-arc fade, spread far-field fade & beam rails
  readonly alpha?: number;
  // end p1
}

type MutableSample = { -readonly [K in keyof PlayerShotRenderSample]: PlayerShotRenderSample[K] };

export interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface MutableScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type Tier = 1 | 2 | 3 | 4 | 5 | 6;

export function tierOf(level: number): Tier {
  if (level >= 6) return 6;
  if (level === 5) return 5;
  if (level === 4) return 4;
  if (level === 3) return 3;
  if (level === 2) return 2;
  return 1;
}

/** Emerald Beam outer wing emitter threshold (`radiusFx <= 768` at Lv 1–3; legacy fallback when `shotClass === 0`). */
export const BEAM_WING_MAX_RADIUS_FX = 768;
/** Lv 4–6 core lane threshold (`radiusFx >= 1024`; legacy fallback when `shotClass === 0`). */
export const BEAM_LV4_CORE_MIN_RADIUS_FX = 1024;

/** Minimal per-pilot render hint (weapon Focus, falling back to physical FOCUS) — Overhauls read from `shot.upgradeMask`. */
export type PilotRenderHint = {
  readonly prevInputMask?: number;
  readonly echoTicks?: number;
  /** Weapon Focus this tick (includes Flywheel coast); preferred over `prevInputMask` when present. */
  readonly focused?: boolean;
  // p1 / w11-f2: optional pilot coordinates for flamer ±80 px outer-arc attenuation & >= 8 px nose clearance
  readonly x?: number;
  readonly prevX?: number;
  readonly y?: number;
  readonly prevY?: number;
  readonly active?: boolean;
  /** True during Victory Dance ascent/departure (`pose.hideHitboxAndRings`) to hide orbiters cleanly. */
  readonly hideHitboxAndRings?: boolean;
  // end p1
};

function pilotFocusHeld(pilots: readonly PilotRenderHint[] | undefined, pilot: 0 | 1): boolean {
  const hint = pilots?.[pilot];
  if (hint?.focused !== undefined) return hint.focused;
  return ((hint?.prevInputMask ?? 0) & INPUT_BIT.FOCUS) !== 0;
}

/**
 * Sprite drawn for a player shot: Point-Defense drone interceptors route FIRST to compact `<= 10×12`
 * escort sprites, N3 `ORBIT` satellites to per-weapon orbiter sprites, then v0.7 Overhaul card variants
 * (read from the shot's own `upgradeMask`) & Lv 1–6 tier.
 */
export function playerShotSpriteId(
  shot: Readonly<PlayerShotSlot>,
  pilots?: readonly PilotRenderHint[],
  _v8Art = true,
): SpriteId {
  if (isCompactDroneShot(shot)) {
    return shot.homingTargetUid >= 0 || shot.retargetTimerTicks > 0 ? V8_WINGMAN_SHOT_IDS[1] : V8_WINGMAN_SHOT_IDS[0];
  }
  const tier = tierOf(shot.weaponLevel);
  if (isOrbiter(shot) && shot.weaponId === 'wpn_seeker') return v8SeekerWaspSpriteId(shot);
  if (isOrbiter(shot) && shot.weaponId === 'wpn_beam') return V8_BEAM_SHARD_IDS[(shot.uid + (shot.ageTicks >> 1)) & 1]!;
  const x2Id = x2V8ShotSpriteId(shot);
  if (x2Id !== null) return x2Id;
  const mask = shot.upgradeMask;
  switch (shot.weaponId) {
    case 'wpn_flame':
      // All `wpn_flame` shots are routed by `x2V8ShotSpriteId` above; fallback to gout 0.
      return V8_FLAMER_CROWN_LO_IDS[0]!;
    case 'wpn_beam':
      return v8BeamShotSpriteId(shot);
    case 'wpn_spread': {
      const p3 = (shot.uid + (shot.ageTicks >> 1)) % 3;
      if (shot.isShrapnel) return V8_SPREAD_FLAK_IDS[(shot.uid + (shot.ageTicks >> 1)) & 1]!;
      if (shot.shotClass === 3) {
        return tier >= 5 ? V8_SPREAD_CRESCENT_HI_IDS[p3]! : V8_SPREAD_CRESCENT_LO_IDS[p3]!;
      }
      if (shot.shotClass === 2) return V8_SPREAD_SIDE_IDS[tier][p3]!;
      const isOverpressure = (mask & OVERHAUL_BITS.spreadOverpressure) !== 0;
      if (shot.shotClass === 1) return isOverpressure ? V8_SPREAD_HOT_IDS[p3]! : V8_SPREAD_CENTER_IDS[tier][p3]!;
      return shot.vx === 0
        ? isOverpressure
          ? V8_SPREAD_HOT_IDS[p3]!
          : V8_SPREAD_CENTER_IDS[tier][p3]!
        : V8_SPREAD_SIDE_IDS[tier][p3]!;
    }
    case 'wpn_seeker':
      return v8SeekerShotSpriteId(shot);
    case 'wpn_chakram':
      return v8ChakramShotSpriteId(shot);
    case 'wpn_flamer': {
      const isCore = shot.shotClass === 1;
      const dragonFocus = isCore && (mask & OVERHAUL_BITS.flamerDragonCore) !== 0 && pilotFocusHeld(pilots, shot.pilot);
      if (isSupernovaCrownShot(shot)) return V8_FLAMER_CROWN_SUPER_IDS[(shot.uid + (shot.ageTicks >> 1)) & 3]!;
      // Spatially coherent scroll phase along each tendril so overlapping segments merge into ONE unbroken stream!
      const tendrilPhase = shot.tendrilIdx >= 0 ? shot.tendrilIdx * 2 : 0;
      const boil8 = ((shot.ageTicks >> 1) + tendrilPhase) & 7;
      // v0.9 f1: side streams use the 'max' ribbon scaled to their own hit diameter (`flamerFlankWidthScale`);
      // center scales med→wide→max.
      if (!isCore) return V8_FLAMER_MAX_IDS[boil8]!;
      if (dragonFocus || tier >= 6) return V8_FLAMER_MAX_IDS[boil8]!;
      if (tier >= 3) return V8_FLAMER_WIDE_IDS[boil8]!;
      return V8_FLAMER_MED_IDS[boil8]!;
    }
  }
}

/** Zero-GC fixed 12-entry typed scratch arrays for tracking the oldest active Flamer tip per `(pilot * 6 + tendrilIdx)`. */
const flamerTipAge = new Int32Array(12);
const flamerTipSlotIdx = new Int32Array(12);
const flamerTipSampleIdx = new Int32Array(12);
const p1SlotToSample = new Int32Array(MAX_PLAYER_SHOTS);
/** Extra vertical nose clearance (px) added above `v8PlaneRig('wpn_flamer').nozzleDy` (12) so flames start >= 8 px above the -16 px nose in every bank frame. */
export const V8_FLAMER_NOSE_CLEAR_EXTRA_PX = 12;

export type CalloutLayer = 'L5_ExplosionsPickups' | 'L8_InWorldHUD';

export interface CalloutFx {
  active: boolean;
  text: string;
  color: number;
  x: number;
  y: number;
  ageTicks: number;
  maxTicks: number;
  /** Banner callouts are pinned (no rise) and blink. */
  banner: boolean;
  /** Power callouts live on L5 (under enemy bullets); score / system callouts on the L8 HUD. */
  layer: CalloutLayer;
  /** Visual scale (`1` normal, `1.25` OVERCHARGE, `1.5` LV n!, `2` MAX POWER!). */
  scale: number;
}

/**
 * Pure render-only placement for in-field score / squadron-clear popups so they never overlap an active
 * pickup cluster or a live pilot's forward shot column.
 * Places the label to the open side away from the player's shot column (or above the kill/pickup cluster
 * when a wide banner cannot sit solely on one side), clamped cleanly inside the 270×360 playfield.
 */
export function placeScoreCallout(
  x: number,
  y: number,
  text: string,
  world?: Readonly<Pick<WorldState, 'players' | 'pools'>>,
  existingCallouts?: readonly Readonly<Pick<CalloutFx, 'active' | 'x' | 'y' | 'text' | 'banner'>>[],
  baseDy = 12,
  scale = 1,
): { readonly x: number; readonly y: number } {
  const margin = 4;
  const halfW = Math.ceil(((text.length * 6 + 1) * scale) / 2) + 2;
  const minX = halfW + margin;
  const maxX = PLAYFIELD_W - halfW - margin;
  const clampX = (v: number) => Math.min(maxX, Math.max(minX, Math.round(v)));
  const clampY = (v: number) => Math.min(PLAYFIELD_H - 18, Math.max(20, Math.round(v)));

  // Collect active player shot-column anchors (logical px).
  let nearestPilotX = PLAYFIELD_W * 0.5;
  let nearestPilotY = PLAYFIELD_H;
  let nearestPilotDist = Infinity;
  const pilotCols: { px: number; py: number }[] = [];
  if (world) {
    for (const p of world.players) {
      if (!p || !p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) continue;
      const px = p.x / FX_SCALE;
      const py = p.y / FX_SCALE;
      pilotCols.push({ px, py });
      const d = Math.abs(px - x);
      if (d < nearestPilotDist) {
        nearestPilotDist = d;
        nearestPilotX = px;
        nearestPilotY = py;
      }
    }
  }

  const colHalfW = 24;
  const pickupPadX = 18;
  const pickupPadY = 16;

  // Check overlap penalty for a candidate (cx, cy).
  const scoreCandidate = (cx: number, cy: number): number => {
    let pen = 0;
    const left = cx - halfW;
    const right = cx + halfW;
    // Penalty for overlapping any pilot's forward shot column.
    for (const col of pilotCols) {
      if (cy < col.py + 8) {
        const cL = col.px - colHalfW;
        const cR = col.px + colHalfW;
        const ov = Math.min(right, cR) - Math.max(left, cL);
        if (ov > 0) pen += 100 + ov * 4;
      }
    }
    // Penalty for overlapping any active pickup cluster.
    if (world) {
      for (const pk of world.pools.pickups) {
        if (!pk.active) continue;
        const pkx = pk.x / FX_SCALE;
        const pky = pk.y / FX_SCALE;
        const dx = Math.max(0, Math.max(left - pkx, pkx - right));
        const dy = Math.abs(cy - pky);
        if (dx < pickupPadX && dy < pickupPadY) {
          pen += 140 + (pickupPadX - dx) * 3 + (pickupPadY - dy) * 3;
        }
      }
    }
    // Penalty for overlapping another active non-banner callout.
    if (existingCallouts) {
      for (const c of existingCallouts) {
        if (!c.active || c.banner) continue;
        const chW = Math.ceil((c.text.length * 6 + 1) / 2) + 2;
        const ovX = Math.min(right, c.x + chW) - Math.max(left, c.x - chW);
        const dy = Math.abs(cy - c.y);
        if (ovX > 0 && dy < 11) pen += 80 + (11 - dy) * 5;
      }
    }
    // Slight preference for staying reasonably near the kill/event y.
    pen += Math.abs(cy - (y - baseDy)) * 0.15 + Math.abs(cx - x) * 0.05;
    return pen;
  };

  // Prefer the side with more horizontal room away from the nearest pilot's shot column.
  const rightX = clampX(Math.max(x + halfW + 14, nearestPilotX + colHalfW + halfW + 4));
  const leftX = clampX(Math.min(x - halfW - 14, nearestPilotX - colHalfW - halfW - 4));
  const sideY = clampY(y - baseDy);
  const aboveY = clampY(Math.min(y - baseDy - 18, nearestPilotY - 40));
  const highY = clampY(y - baseDy - 36);
  const belowY = clampY(y + 22);

  const candidates: readonly (readonly [number, number])[] = [
    [rightX, sideY],
    [leftX, sideY],
    [rightX, aboveY],
    [leftX, aboveY],
    [clampX(x), aboveY],
    [rightX, highY],
    [leftX, highY],
    [clampX(x), highY],
    [rightX, belowY],
    [leftX, belowY],
  ];

  let bestX = candidates[0]![0];
  let bestY = candidates[0]![1];
  let bestPen = Infinity;
  for (const [cx, cy] of candidates) {
    const p = scoreCandidate(cx, cy);
    if (p < bestPen) {
      bestPen = p;
      bestX = cx;
      bestY = cy;
    }
  }
  return { x: bestX, y: bestY };
}

/** Fire Shark flank stream (v0.9 `w50s` / c1): opacity across its sim reach. */
export const FLAMER_FLANK_ALPHA = 0.88;
/** Baked width (px) of the 'max' flamer ribbon that flank streams draw (`V8_FLAMER_MAX_IDS`). */
export const FLAMER_FLANK_SPRITE_WIDTH_PX = 13;

/**
 * v0.9 f1: horizontal scale that draws a flank ribbon exactly as wide as it hits: the shot's own hit diameter
 * (`2 × radiusFx`, 16 px at Lv 1-3, 18 px at Lv 4-6) over the 13 px 'max' ribbon. Read per shot, like `rangeFx`.
 */
export function flamerFlankWidthScale(radiusFx: number): number {
  return (2 * radiusFx) / FX_SCALE / FLAMER_FLANK_SPRITE_WIDTH_PX;
}

/**
 * p1/w11 + v0.9: render-only Flamer width scale & opacity. Core: full width, tail fade over the far third. Flanks
 * (v0.9 `w50s`, c1 reach): full flame over their whole sim reach (210 / 220 / 230 px at Lv 1-2 / 3-4 / 5-6, read
 * per shot from `rangeFx`) and at their hit diameter (f1, read per shot from `radiusFx`), so the drawn flame is
 * exactly where flank damage lands; no lateral fade; tail fade only over the last 20% of reach.
 */
function p1FlamerSegmentStyle(
  slot: Readonly<PlayerShotSlot>,
  sampleX: number,
  sampleY: number,
  outStyle: { scaleX: number; alpha: number },
): void {
  const isSide = slot.shotClass !== 1;
  let sx = isSide ? flamerFlankWidthScale(slot.radiusFx) : 1;
  let alpha = isSide ? FLAMER_FLANK_ALPHA : 1;
  const ageT = slot.maxAgeTicks > 0 ? slot.ageTicks / slot.maxAgeTicks : 0;
  const distT =
    slot.rangeFx > 0
      ? Math.hypot(sampleX - slot.originX / FX_SCALE, sampleY - slot.originY / FX_SCALE) / (slot.rangeFx / FX_SCALE)
      : 0;
  const progress = Math.min(1, Math.max(ageT, distT));
  const tailStart = isSide ? 0.8 : 0.66;
  if (progress > tailStart) {
    const tailT = (progress - tailStart) / (1 - tailStart);
    sx *= 1 - 0.56 * tailT;
    alpha *= 1 - 0.66 * tailT;
  }
  outStyle.scaleX = Math.max(0.42, sx);
  outStyle.alpha = alpha;
}
const p1FlamerStyleScratch = { scaleX: 1, alpha: 1 };
// end p1

// Keep high-water storage separate from the visible range. Tail samples (stitches,
// crowns and muzzle flashes) survive frames where their output shrinks to zero.
const samplePools = new WeakMap<PlayerShotRenderSample[], MutableSample[]>();

/** Defer trimming until all passes have populated a frame, so each pass can reuse the next one's tail. */
interface SampleCursor { count: number }

function writeSample(
  out: PlayerShotRenderSample[],
  n: number,
  spriteId: SpriteId,
  pilot: 0 | 1,
  x: number,
  y: number,
  scaleX: number,
  scaleY: number,
  minTop: number,
  maxBottom: number | null = null,
  rotation = 0,
  alpha = 1,
): MutableSample {
  let sample = out[n] as MutableSample | undefined;
  if (!sample) {
    let pool = samplePools.get(out);
    if (!pool) {
      pool = [];
      samplePools.set(out, pool);
    }
    sample = pool[n] ??= { spriteId, pilot, x, y, scaleX, scaleY, minTop, maxBottom, rotation, alpha };
    out[n] = sample;
  }
  sample.spriteId = spriteId;
  sample.pilot = pilot;
  sample.x = x;
  sample.y = y;
  sample.scaleX = scaleX;
  sample.scaleY = scaleY;
  sample.minTop = minTop;
  sample.maxBottom = maxBottom;
  sample.rotation = rotation;
  sample.alpha = alpha;
  return sample;
}

/** Predicate matching `PixiRenderer`'s pack-alias check: true only when the v0.8 plane frame actually loaded. */
export type V8PlaneDrawnCheck = (weaponId: WeaponId, pilot: 0 | 1) => boolean;

/** Fill `out` with render samples for all active player shots + Flamer 3-orb boiling tip crowns (reuses `out`'s objects). */
export function samplePlayerShots(
  slots: readonly Readonly<PlayerShotSlot>[],
  alpha: number,
  out: PlayerShotRenderSample[] = [],
  pilots?: readonly PilotRenderHint[],
  _v8Art = true,
  v8PlaneDrawn?: V8PlaneDrawnCheck,
  poses?: readonly Readonly<{ hideHitboxAndRings?: boolean }>[],
  cursor?: SampleCursor,
): PlayerShotRenderSample[] {
  const a = Math.min(1, Math.max(0, alpha));
  flamerTipAge.fill(-1);
  flamerTipSlotIdx.fill(-1);
  flamerTipSampleIdx.fill(-1);
  p1SlotToSample.fill(-1, 0, Math.min(slots.length, p1SlotToSample.length)); // p1
  let n = 0;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]!;
    if (!s.active) continue;
    // N2 `ANCHOR` hazards render on L5 at `<= 40%` alpha (`drawOverhaulPrimitives`), never into L4.
    if (isPlantedAnchor(s)) continue;
    const orbiter = isOrbiter(s);
    if (orbiter && (poses?.[s.pilot]?.hideHitboxAndRings || pilots?.[s.pilot]?.hideHitboxAndRings)) continue;
    // Orbiters (vx/vy stay 0) and Kinetic Chakram discs (which flip velocity on apex/deflect) interpolate
    // linearly from prevX/prevY to x/y so sub-tick sampling never jumps backward on a direction reversal.
    const interpFromPrev = orbiter || s.weaponId === 'wpn_chakram';
    const xFx = interpFromPrev ? s.prevX + (s.x - s.prevX) * a : s.x - s.vx * (1 - a);
    const yFx = interpFromPrev ? s.prevY + (s.y - s.prevY) * a : s.y - s.vy * (1 - a);
    let scaleX = 1;
    let scaleY = 1;
    let sampleAlpha = 1; // p1
    // Escort-drone, orbiter & shrapnel shots are strictly exempt from FLAME_PLUME_GROWTH, flame tip-swap,
    // range-cap clamp, and beam nose-clip.
    const isWingman = isCompactDroneShot(s) || orbiter;
    const isShrapnel = s.isShrapnel || s.genDepth > 0;
    const isSuperCrown = isSupernovaCrownShot(s);
    const spriteId = playerShotSpriteId(s, pilots);
    // Leading-edge wall: the sim pins `y - radius` at `originY - hardRangeCapFx`, so the
    // drawn plume may never reach above that row either (ceil = stay on the muzzle side).
    const minTop = !isWingman && !isShrapnel && s.hardRangeCapFx > 0 ? Math.ceil((s.originY - s.hardRangeCapFx) / FX_SCALE) : -Infinity;
    // Nose anchor: vertical Emerald Beam (and Fire Shark Flamer) segments never draw below the muzzle nose
    // they were fired from (symmetric to the Shark Fire `minTop` wall), so the aircraft hull stays crisp.
    // Radial `isShrapnel` shards (Prism Nova) & N1 children are exempt from nose-clip. The clip row is
    // the plane's own muzzle socket (`muzzleNoseDyPx(weaponId)`).
    const planeV8 = v8PlaneDrawn ? v8PlaneDrawn(s.weaponId, s.pilot) : true;
    // w11: guarantee v0.8 Fire Shark flamer streams (both center & angled flanks, both pilots, every bank frame)
    // start at least 8 px above the -16 px nose tip (`nozzleDy 12 + 12 = 24` px above hull center, clamped against
    // the higher of `originY` and the live pilot's `y` so upward movement never pulls the hull into the flame root).
    const phNose = pilots?.[s.pilot];
    const livePilotY =
      phNose && phNose.active !== false && phNose.y !== undefined
        ? (phNose.prevY !== undefined ? phNose.prevY + (phNose.y - phNose.prevY) * a : phNose.y) / FX_SCALE
        : null;
    const flamerNoseLift =
      planeV8 && s.weaponId === 'wpn_flamer'
        ? ((v8PlaneRig(s.weaponId)?.nozzleDy ?? muzzleNoseDyPx(s.weaponId)) + V8_FLAMER_NOSE_CLEAR_EXTRA_PX)
        : (planeV8 ? v8PlaneRig(s.weaponId)?.nozzleDy : undefined) ?? muzzleNoseDyPx(s.weaponId);
    const flamerClipAnchorY =
      planeV8 && s.weaponId === 'wpn_flamer' && livePilotY !== null && (phNose?.echoTicks ?? 0) <= 0
        ? Math.min(Math.floor(s.originY / FX_SCALE), Math.floor(livePilotY))
        : Math.floor(s.originY / FX_SCALE);
    const maxBottom =
      !isWingman &&
      !isShrapnel &&
      ((s.vx === 0 && s.weaponId === 'wpn_beam' && s.shotBehavior === SHOT_BEHAVIOR.STANDARD) ||
        (planeV8 && s.weaponId === 'wpn_flamer' && !isSuperCrown))
        ? flamerClipAnchorY - flamerNoseLift
        : null;
    // end p1
    // Rotate angled Spread chevrons/crescents, angled Beam refraction, Volt-Seekers,
    // Fire Shark Flamer ribbons/sparks, Flame/Beam radial shrapnel, homing wingman missiles, and ricochet rounds along velocity.
    let rotation = 0;
    const isHomingMissile = isCompactDroneShot(s) && (s.homingTargetUid >= 0 || s.retargetTimerTicks > 0);
    const isSeeker = !isWingman && s.weaponId === 'wpn_seeker';
    const isAngledSpread = !isWingman && s.weaponId === 'wpn_spread' && (s.vx !== 0 || isShrapnel);
    const isAngledFlamer = !isWingman && s.weaponId === 'wpn_flamer' && (s.vx !== 0 || isShrapnel);
    const isFlameShrapnel = !isWingman && s.weaponId === 'wpn_flame' && isShrapnel;
    const isAngledBeam = !isWingman && s.weaponId === 'wpn_beam' && (s.vx !== 0 || isShrapnel);
    const isRicochet = !isWingman && s.ricochetRemaining > 0 && s.vx !== 0;
    if (orbiter) {
      // Tangent heading around the owner (Angle1024 → radians), so blades / drones fly nose-first.
      rotation = (s.orbitAngleAng / 1024) * Math.PI * 2 + (s.orbitAngVelAng >= 0 ? Math.PI : 0);
    } else if (
      (isSeeker ||
        isAngledSpread ||
        isAngledFlamer ||
        isFlameShrapnel ||
        isAngledBeam ||
        isHomingMissile ||
        isRicochet) &&
      (s.vx !== 0 || s.vy !== 0)
    ) {
      const r = Math.atan2(s.vy, s.vx) + Math.PI / 2;
      rotation = Math.abs(r) < 1e-4 ? 0 : r;
    }
    // Jet Lance gouts and directional Torch teardrop gouts fly nose-first on angled lanes.
    if (rotation === 0 && (s.vx !== 0 || s.vy !== 0) && x2V8RotatesAlongVelocity(spriteId)) {
      const r = Math.atan2(s.vy, s.vx) + Math.PI / 2;
      rotation = Math.abs(r) < 1e-4 ? 0 : r;
    }
    let sampleX = xFx / FX_SCALE;
    let sampleY = yFx / FX_SCALE;
    // Under v0.8, freshly emitted angled flank Flamer segments shift forward from the larger 34×32 plane's
    // nose/gun barrels so newly fired ribbons never overlap the red wings. Only a plane drawn with v0.8 art
    // that has a rig (p2: `v8PlaneRig`) gets the push; v0.7 hulls and jets keep their sockets.
    const v8Hull = planeV8 && v8PlaneRig(s.weaponId) !== undefined; // p2 / h1
    if (v8Hull && !isWingman && !isShrapnel && !isSuperCrown && s.weaponId === 'wpn_flamer' && s.vx !== 0 && s.ageTicks <= 3) {
      const spd = Math.hypot(s.vx, s.vy);
      if (spd > 1) {
        // p1: stronger forward clearance so flank streams start cleanly ahead of the nose/wings
        const push = (4 - s.ageTicks) * 5.5;
        sampleX += (s.vx / spd) * push;
        sampleY += (s.vy / spd) * push;
        scaleY = Math.min(scaleY, 0.64);
      }
    }
    // render-only per-weapon visual taming (Flamer side/tail, Spread LV6 far-field fade, Beam LV6 side rails)
    if (!isWingman && !isShrapnel) {
      if (s.weaponId === 'wpn_flamer' && !isSuperCrown) {
        p1FlamerSegmentStyle(s, sampleX, sampleY, p1FlamerStyleScratch);
        scaleX *= p1FlamerStyleScratch.scaleX;
        sampleAlpha = p1FlamerStyleScratch.alpha;
      } else if (s.weaponId === 'wpn_spread' && s.weaponLevel >= 5) {
        const travelPx = Math.hypot(xFx - s.originX, yFx - s.originY) / FX_SCALE;
        if (travelPx > 120) {
          const fadeT = Math.min(1, (travelPx - 120) / 105);
          // p1 R2: smooth calm far field at Lv6 (0.44 center/mid, 0.38 outer crescents past ~225 px)
          const maxDrop = s.weaponLevel >= 6 ? (s.shotClass === 3 ? 0.62 : 0.56) : 0.36;
          sampleAlpha = 1 - maxDrop * fadeT;
        }
      } else if (s.weaponId === 'wpn_beam' && s.weaponLevel >= 6 && (s.shotClass === 2 || s.shotClass === 3)) {
        if (sampleY < 72) {
          const topT = Math.max(0, Math.min(1, (sampleY - 8) / 64));
          sampleAlpha = 0.35 + 0.65 * topT;
        }
      }
    }
    // end p1
    writeSample(
      out,
      n,
      spriteId,
      s.pilot,
      sampleX,
      sampleY,
      scaleX,
      scaleY,
      minTop,
      maxBottom,
      rotation,
      sampleAlpha,
    );
    if (i < p1SlotToSample.length) p1SlotToSample[i] = n;
    // Track oldest active Flamer ribbon segment (`ageTicks >= 4`) per `(pilot * 6 + tendrilIdx)` for 3-orb boiling crowns.
    if (!isWingman && s.weaponId === 'wpn_flamer' && !s.isShrapnel && s.tendrilIdx >= 0 && s.tendrilIdx < 6 && s.ageTicks >= 4) {
      const k = s.pilot * 6 + s.tendrilIdx;
      if (s.ageTicks > flamerTipAge[k]!) {
        flamerTipAge[k] = s.ageTicks;
        flamerTipSlotIdx[k] = i;
        flamerTipSampleIdx[k] = n;
      }
    }
    n++;
  }
  // Emit 3-sphere boiling fireball tip crowns on each active Fire Shark Flamer tendril.
  for (let k = 0; k < 12; k++) {
    const slotIdx = flamerTipSlotIdx[k]!;
    if (slotIdx < 0) continue;
    const tipSlot = slots[slotIdx]!;
    // Supernova Crown already renders `v8_shot_flamer_crown_super_*` directly as its shot sprite.
    if (isSupernovaCrownShot(tipSlot)) continue;
    const tipSampleIdx = flamerTipSampleIdx[k]!;
    if (tipSampleIdx < 0) continue;
    const tipSample = out[tipSampleIdx]!;
    const speed = Math.hypot(tipSlot.vx, tipSlot.vy);
    const dirX = speed > 1 ? tipSlot.vx / speed : 0;
    const dirY = speed > 1 ? tipSlot.vy / speed : -1;
    const tipX = tipSample.x + dirX * 11;
    const tipY = tipSample.y + dirY * 11;
    const isHi = tipSlot.weaponLevel >= 4 || (tipSlot.weaponLevel === 3 && tipSlot.shotClass === 1);
    const cFrame4 = (tipSlot.uid + (tipSlot.ageTicks >> 1)) & 3;
    // keep side-stream crowns slim and translucent
    const isSide = tipSlot.shotClass !== 1;
    const crownId: SpriteId = !isSide && isHi ? V8_FLAMER_CROWN_HI_IDS[cFrame4]! : V8_FLAMER_CROWN_LO_IDS[cFrame4]!;
    const ph = pilots?.[tipSlot.pilot];
    p1FlamerSegmentStyle(tipSlot, tipX, tipY, p1FlamerStyleScratch);
    const crownScale = isSide ? Math.min(0.68, p1FlamerStyleScratch.scaleX * 0.78) : Math.max(0.55, p1FlamerStyleScratch.scaleX);
    const crownAlpha = isSide ? Math.min(0.55, p1FlamerStyleScratch.alpha) : Math.max(0.45, p1FlamerStyleScratch.alpha);
    const tipPilotY =
      ph && ph.active !== false && ph.y !== undefined
        ? (ph.prevY !== undefined ? ph.prevY + (ph.y - ph.prevY) * a : ph.y) / FX_SCALE
        : tipSlot.originY / FX_SCALE;
    const crownMaxBottom = Math.floor(Math.min(tipSlot.originY / FX_SCALE, tipPilotY)) - 24;
    writeSample(out, n, crownId, tipSlot.pilot, tipX, tipY, crownScale, crownScale, -Infinity, crownMaxBottom, tipSample.rotation ?? 0, crownAlpha);
    n++;
  }
  if (cursor) cursor.count = n;
  else out.length = n;
  return out;
}

/** Zero-GC scratch buffers for v0.8 renderer-side continuous flamethrower ribbon stitching (12 tendrils: 2 pilots × 6). */
const V8_STITCH_MAX_PER_TENDRIL = 32;
const v8StitchCount = new Int32Array(12);
const v8StitchSlotIdx = new Int32Array(12 * V8_STITCH_MAX_PER_TENDRIL);
const v8StitchSampleIdx = new Int32Array(12 * V8_STITCH_MAX_PER_TENDRIL);
const v8StitchAge = new Int32Array(12 * V8_STITCH_MAX_PER_TENDRIL);
const v8StitchX = new Float32Array(12 * V8_STITCH_MAX_PER_TENDRIL);
const v8StitchY = new Float32Array(12 * V8_STITCH_MAX_PER_TENDRIL);

/**
 * Renderer-side stitching for `wpn_flamer`:
 *  - Aligns every curved sweeping flank segment to the local curve tangent (`next - prev`) instead of
 *    its radial launch velocity so curved sweeps flow smoothly with zero stair-stepped corners!
 *  - Bridges consecutive segments along a tendril and connects the aircraft wingtip/nose to the newest
 *    fresh segment so every tendril renders as one unbroken, roaring ribbon of fire.
 * Reads sim shot positions only (zero sim mutation).
 */
export function appendV8FlamerRibbonStitches(
  slots: readonly Readonly<PlayerShotSlot>[],
  players: readonly Readonly<Pick<PlayerState, 'active' | 'status' | 'x' | 'y' | 'prevX' | 'prevY' | 'prevInputMask'> & Partial<Pick<PlayerState, 'echoTicks' | 'echoX' | 'echoY'>>>[],
  alpha: number,
  out: PlayerShotRenderSample[],
  cursor?: SampleCursor,
): PlayerShotRenderSample[] {
  const a = Math.min(1, Math.max(0, alpha));
  v8StitchCount.fill(0);

  // p1: look up each active flamer slot's exact sample index from `p1SlotToSample` (stays aligned even after seeker clustering)
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]!;
    if (!s.active || isPlantedAnchor(s)) continue;
    const sampleIdx = i < p1SlotToSample.length ? p1SlotToSample[i]! : -1;
    if (sampleIdx < 0 || sampleIdx >= (cursor?.count ?? out.length)) continue;
    if (isCompactDroneShot(s) || isOrbiter(s) || s.isShrapnel || s.genDepth > 0 || isSupernovaCrownShot(s) || s.weaponId !== 'wpn_flamer') {
      continue;
    }
    if (s.tendrilIdx < 0 || s.tendrilIdx >= 6) continue;
    const k = s.pilot * 6 + s.tendrilIdx;
    const count = v8StitchCount[k]!;
    if (count >= V8_STITCH_MAX_PER_TENDRIL) continue;
    const base = k * V8_STITCH_MAX_PER_TENDRIL;
    const sm = out[sampleIdx]!;
    const sx = sm.x;
    const sy = sm.y;
    // end p1
    // Insertion-sort by ageTicks ascending (newest near aircraft -> oldest near tip)
    let pos = count;
    while (pos > 0 && v8StitchAge[base + pos - 1]! > s.ageTicks) {
      v8StitchAge[base + pos] = v8StitchAge[base + pos - 1]!;
      v8StitchSlotIdx[base + pos] = v8StitchSlotIdx[base + pos - 1]!;
      v8StitchSampleIdx[base + pos] = v8StitchSampleIdx[base + pos - 1]!;
      v8StitchX[base + pos] = v8StitchX[base + pos - 1]!;
      v8StitchY[base + pos] = v8StitchY[base + pos - 1]!;
      pos--;
    }
    v8StitchAge[base + pos] = s.ageTicks;
    v8StitchSlotIdx[base + pos] = i;
    v8StitchSampleIdx[base + pos] = sampleIdx;
    v8StitchX[base + pos] = sx;
    v8StitchY[base + pos] = sy;
    v8StitchCount[k] = count + 1;
  }

  let n = cursor?.count ?? out.length;
  const segH = 44; // logical height of v8_shot_flamer_*_0..7

  for (let k = 0; k < 12; k++) {
    const count = v8StitchCount[k]!;
    if (count === 0) continue;
    const base = k * V8_STITCH_MAX_PER_TENDRIL;
    const pilotIdx = (k >= 6 ? 1 : 0) as 0 | 1;
    const tendrilIdx = k % 6;
    const firstSlot = slots[v8StitchSlotIdx[base]!]!;
    const isFlank = firstSlot.shotClass !== 1;
    const p = players[pilotIdx];
    const hasShip = Boolean(p && p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb'));
    const echo = (p?.echoTicks ?? 0) > 0;
    const shipX = echo ? (p?.echoX ?? firstSlot.originX) / FX_SCALE : hasShip ? (p!.prevX + (p!.x - p!.prevX) * a) / FX_SCALE : v8StitchX[base]!;
    const shipY = echo ? (p?.echoY ?? firstSlot.originY) / FX_SCALE : hasShip ? (p!.prevY + (p!.y - p!.prevY) * a) / FX_SCALE : v8StitchY[base]!;
    const offX =
      firstSlot.shotClass === 1
        ? firstSlot.weaponLevel <= 1
          ? 0
          : tendrilIdx === 0
            ? -5
            : 5
        : (tendrilIdx & 1) === 0
          ? -12
          : 12;
    // w11: guarantee flame bridges start >= 8 px above the MK-I Fire Shark -16 px nose (`shipY - 24` center & flank)
    // in every bank frame and both players, and clip all bridges against `Math.floor(nozY)`.
    const nozX = shipX + offX;
    const nozY = shipY - 24;
    const stitchMaxBottom = hasShip ? Math.floor(nozY) : null;
    // end p1

    // 1. Re-orient sweeping flank samples cleanly along the true local curve tangent (`older - newer`)
    //    so curved tendrils form one unbroken liquid-fire serpent with zero protruding square corners!
    if (isFlank) {
      for (let j = 0; j < count; j++) {
        const sm = out[v8StitchSampleIdx[base + j]!] as MutableSample | undefined;
        if (!sm) continue;
        const prevX = j === 0 && hasShip && firstSlot.ageTicks <= 4 ? nozX : j > 0 ? v8StitchX[base + j - 1]! : v8StitchX[base + j]!;
        const prevY = j === 0 && hasShip && firstSlot.ageTicks <= 4 ? nozY : j > 0 ? v8StitchY[base + j - 1]! : v8StitchY[base + j]!;
        const nextX = j + 1 < count ? v8StitchX[base + j + 1]! : v8StitchX[base + j]!;
        const nextY = j + 1 < count ? v8StitchY[base + j + 1]! : v8StitchY[base + j]!;
        const tdx = nextX - prevX;
        const tdy = nextY - prevY;
        if (Math.hypot(tdx, tdy) > 2) {
          const rot = Math.atan2(tdy, tdx) + Math.PI * 0.5;
          sm.rotation = Math.abs(rot) < 1e-4 ? 0 : rot;
          // Fit each curved segment tightly to local chord span (+10 px overlap) so bends never stick out
          const spanPrev = j > 0 ? Math.hypot(v8StitchX[base + j]! - v8StitchX[base + j - 1]!, v8StitchY[base + j]! - v8StitchY[base + j - 1]!) : 24;
          const spanNext = j + 1 < count ? Math.hypot(v8StitchX[base + j + 1]! - v8StitchX[base + j]!, v8StitchY[base + j + 1]! - v8StitchY[base + j]!) : 24;
          const avgSpan = (spanPrev + spanNext) * 0.5;
          sm.scaleY = Math.min(1.05, Math.max(0.68, (avgSpan + 10) / segH));
        }
      }
    }

    // 2. Bridge from aircraft nozzle clearance point to the newest fresh segment (`ageTicks <= 4`)
    if (hasShip && firstSlot.ageTicks <= 4) {
      const nx = v8StitchX[base]!;
      const ny = v8StitchY[base]!;
      const dx = nx - nozX;
      const dy = ny - nozY;
      const dist = Math.hypot(dx, dy);
      // p1: only bridge forward of the nose clearance row (`ny < nozY - 4`) and apply side/tail style
      if (ny < nozY - 4 && dist > 14 && dist < 64) {
        const rot = Math.atan2(dy, dx) + Math.PI * 0.5;
        const spriteId = playerShotSpriteId(firstSlot, players, true);
        const mx = (nozX + nx) * 0.5;
        const my = (nozY + ny) * 0.5;
        p1FlamerSegmentStyle(firstSlot, mx, my, p1FlamerStyleScratch);
        writeSample(
          out,
          n,
          spriteId,
          pilotIdx,
          mx,
          my,
          p1FlamerStyleScratch.scaleX,
          Math.max(0.55, (dist + 4) / segH),
          -Infinity,
          stitchMaxBottom,
          Math.abs(rot) < 1e-4 ? 0 : rot,
          p1FlamerStyleScratch.alpha,
        );
        n++;
      }
      // end p1
    }

    // 3. Stitch consecutive segments along the tendril across curved sweeping flanks or rapid movement gaps
    for (let j = 0; j < count - 1; j++) {
      const ax = v8StitchX[base + j]!;
      const ay = v8StitchY[base + j]!;
      const bx = v8StitchX[base + j + 1]!;
      const by = v8StitchY[base + j + 1]!;
      const dx = bx - ax;
      const dy = by - ay;
      const dist = Math.hypot(dx, dy);
      if (dist <= 14 || dist >= 84) continue;
      // Straight center tendrils already overlap by 17 px; only bridge when stretched > 29 px or curving smoothly
      if (!isFlank && dist <= 29) continue;
      const olderSlot = slots[v8StitchSlotIdx[base + j + 1]!]!;
      const rot = Math.atan2(dy, dx) + Math.PI * 0.5;
      const spriteId = playerShotSpriteId(olderSlot, players, true);
      // p1: match segment width taper & opacity (flank alpha/width, tail fade)
      const mx = (ax + bx) * 0.5;
      const my = (ay + by) * 0.5;
      p1FlamerSegmentStyle(olderSlot, mx, my, p1FlamerStyleScratch);
      writeSample(
        out,
        n,
        spriteId,
        pilotIdx,
        mx,
        my,
        p1FlamerStyleScratch.scaleX,
        Math.max(0.65, (dist + 6) / segH),
        -Infinity,
        stitchMaxBottom,
        Math.abs(rot) < 1e-4 ? 0 : rot,
        p1FlamerStyleScratch.alpha,
      );
      // end p1
      n++;
    }
  }
  if (cursor) cursor.count = n;
  else out.length = n;
  return out;
}

/** Weapon family tag for pooled muzzle flares. */
export type MuzzleKind = 'spread' | 'flame' | 'beam' | 'seeker' | 'flamer' | 'chakram';

export interface MuzzleFx {
  active: boolean;
  pilot: 0 | 1;
  kind: MuzzleKind;
  ticks: number;
  weaponLevel: number;
  pProgress: number;
}

/** Flare lifetime (ticks): Spread/Seeker/Chakram 2, Shark Torch / Beam / Fire Shark Flamer 3. */
export const MUZZLE_TICKS: Readonly<Record<MuzzleKind, number>> = { spread: 2, flame: 3, beam: 3, seeker: 2, flamer: 3, chakram: 2 };
/**
 * Legacy fixed v0.6 nose lift (px). v0.7 flares & beam nose-clips use the per-plane muzzle socket
 * `muzzleNoseDyPx(weaponId)` from `@content/planeHulls` instead.
 */
export const MUZZLE_NOSE_DY = 8;

type NozzlePx = readonly [number, number];
type ExhaustPair = readonly [NozzlePx, NozzlePx];
const dashAnchors = new Map<WeaponId, Partial<Record<BankIdx, ExhaustPair>>>();

/** Bank-specific jet sockets, or a paired trail at the tail of a prop aircraft. */
export function dashTrailNozzles(weaponId: WeaponId, bank: BankIdx = 0): ExhaustPair {
  let banks = dashAnchors.get(weaponId);
  if (!banks) {
    banks = {};
    dashAnchors.set(weaponId, banks);
  }
  const cached = banks[bank];
  if (cached) return cached;
  const nozzles = V7_JET_EXHAUST[weaponId]?.nozzles[bank];
  const x = nozzles?.[0]?.[0] ?? 0;
  const y = nozzles?.[0]?.[1] ?? ((PLANE_HULLS[weaponId].size2x[1] >> 2) - 1);
  const pair: ExhaustPair = nozzles && nozzles.length >= 2
    ? [nozzles[0]!, nozzles[1]!]
    : [[x - 1.5, y], [x + 1.5, y]];
  banks[bank] = pair;
  return pair;
}

/**
 * Append one tiered muzzle-flare sample per pilot with a live flare (plus Lv 4–6 `wpn_flamer`
 * twin wingtip ignition bulbs `fx_flamer_bulb_0..1` at `p.x ± 9, p.y - 4`), anchored to the pilot's
 * interpolated position, after the shot samples already in `out`. Flares & bulbs live in the SAME
 * `L4_PlayerFire` RenderTexture as the shots, so they count toward coverage.
 */
export function appendMuzzleSamples(
  vfx: {
    readonly muzzles: readonly [MuzzleFx, MuzzleFx];
    readonly vfxTick?: number;
    readonly living?: Readonly<Pick<LivingWorldSystem, 'pilotBankIndex'>>;
  },
  world: Readonly<Pick<WorldState, 'players'>>,
  alpha: number,
  out: PlayerShotRenderSample[],
  _v8Art = true,
  v8PlaneDrawn?: V8PlaneDrawnCheck,
  cursor?: SampleCursor,
): PlayerShotRenderSample[] {
  const a = Math.min(1, Math.max(0, alpha));
  let n = cursor?.count ?? out.length;
  for (const m of vfx.muzzles) {
    if (!m.active) continue;
    const p = world.players[m.pilot];
    if (!p || !p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) continue;
    const shipX = Math.round((p.prevX + (p.x - p.prevX) * a) / FX_SCALE);
    const shipY = Math.round((p.prevY + (p.y - p.prevY) * a) / FX_SCALE);
    const pipSwell = 1 + 0.06 * Math.max(0, Math.min(4, m.pProgress));
    let muzzleId: SpriteId;
    if (m.kind === 'flamer') {
      const f3 = ((vfx.vfxTick ?? m.ticks) >> 1) % 3;
      muzzleId =
        m.weaponLevel >= 5
          ? V8_FLAMER_MUZZLE_T3_IDS[f3]!
          : m.weaponLevel >= 3
            ? V8_FLAMER_MUZZLE_T2_IDS[f3]!
            : V8_FLAMER_MUZZLE_T1_IDS[f3]!;
    } else if (m.kind === 'spread') {
      const f3 = ((vfx.vfxTick ?? m.ticks) >> 1) % 3;
      muzzleId =
        m.weaponLevel >= 5
          ? V8_SPREAD_MUZZLE_T3_IDS[f3]!
          : m.weaponLevel >= 3
            ? V8_SPREAD_MUZZLE_T2_IDS[f3]!
            : V8_SPREAD_MUZZLE_T1_IDS[f3]!;
    } else if (m.kind === 'beam' || m.kind === 'seeker') {
      muzzleId = v8BeamSeekerMuzzleId(m.kind, m.weaponLevel, vfx.vfxTick ?? m.ticks);
    } else {
      muzzleId = x2V8MuzzleSpriteId(m.kind, m.weaponLevel, vfx.vfxTick ?? m.ticks)!;
    }
    const muzzleRig = (v8PlaneDrawn ? v8PlaneDrawn(p.weaponId, m.pilot) : true) ? v8PlaneRig(p.weaponId) : undefined;
    const bank: BankIdx = vfx.living ? vfx.living.pilotBankIndex(m.pilot) : 0;
    const propNoseDx = muzzleRig && 'noseX' in muzzleRig ? muzzleRig.noseX[bank] : 0;
    const noseDyBase = muzzleRig ? muzzleRig.muzzleDy : muzzleNoseDyPx(p.weaponId);
    const noseDy =
      muzzleRig && m.kind === 'flamer'
        ? noseDyBase + 11 // bottom sits at shipY - 24 (>= 8 px above the -16 px nose in every bank frame)
        : muzzleRig && m.kind === 'flame'
          ? noseDyBase + 2
          : muzzleRig && m.kind === 'seeker' ? WASP_MUZZLE_DY : noseDyBase;
    const mScale = m.kind === 'spread' || m.kind === 'flame' || m.kind === 'flamer' || m.kind === 'chakram' ? 1 : pipSwell;
    writeSample(
      out,
      n,
      muzzleId,
      m.pilot,
      shipX + propNoseDx,
      shipY - noseDy,
      mScale,
      mScale,
      -Infinity,
    );
    n++;
    if (m.kind === 'flamer' && m.weaponLevel >= 4) {
      const bulbId: SpriteId = V8_FLAMER_BULB_IDS[((vfx.vfxTick ?? m.ticks) >> 1) % 3]!;
      const bxOff = muzzleRig ? 12 : 9;
      const byOff = muzzleRig ? 27 : 4; // 6 px sprite centered at -27 -> bottom at -24 (>= 8 px above nose)
      writeSample(out, n, bulbId, m.pilot, shipX - bxOff, shipY - byOff, 1, 1, -Infinity, null, 0, 0.68);
      n++;
      writeSample(out, n, bulbId, m.pilot, shipX + bxOff, shipY - byOff, 1, 1, -Infinity, null, 0, 0.68);
      n++;
    }
  }
  if (cursor) cursor.count = n;
  else out.length = n;
  return out;
}

/**
 * Pure geometry for v0.8 player shield wingtip arcs, sized strictly from the player sprite's actual
 * logical bounds (never hard-coded to a 16 px hull).
 */
export interface PlayerRingGeometry {
  readonly shieldRadius: number;
  readonly shieldOuterRadius: number;
  /** Half-angle (radians) of each left/right wingtip shield arc. */
  readonly shieldArcHalfAngle: number;
  readonly shieldOuterArcHalfAngle: number;
}

export function computePlayerRingGeometry(logicalW: number, _logicalH = logicalW): PlayerRingGeometry {
  const halfW = Math.max(8, logicalW * 0.5);
  const shieldRadius = Math.ceil(halfW) + 4;
  return {
    shieldRadius,
    shieldOuterRadius: shieldRadius + 3,
    shieldArcHalfAngle: 0.42,
    shieldOuterArcHalfAngle: 0.28,
  };
}

/** L4 `fx_arc_bolt` jagged electric chain (`<= 6` active per pilot, `4t` TTL, drawn inside `playerFireRT`). */
export interface ArcBoltFx {
  active: boolean;
  pilot: 0 | 1;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  ageTicks: number;
  maxTicks: number;
  flip: boolean;
}

export const MAX_ARC_BOLTS_PER_PILOT = 6;
export const ARC_BOLT_TTL_TICKS = 4;

/**
 * Append oriented `fx_arc_bolt` samples (`<= 6` active/pilot, `4t` TTL) into the SAME
 * `L4_PlayerFire` RenderTexture and coverage measurer as primary shots & muzzle flares.
 */
export function appendArcBoltSamples(
  vfx: { readonly arcBolts: readonly ArcBoltFx[] },
  out: PlayerShotRenderSample[],
  _v8Art = true,
  start = out.length,
): PlayerShotRenderSample[] {
  let n = start;
  const arcRefId: SpriteId = v8BeamArcId(0, false);
  const logicalH = coreSpriteSize(arcRefId).height / coreSpritePixelScale(arcRefId);
  for (const b of vfx.arcBolts) {
    if (!b.active) continue;
    const dx = b.toX - b.fromX;
    const dy = b.toY - b.fromY;
    const len = Math.max(8, Math.hypot(dx, dy));
    const mx = (b.fromX + b.toX) * 0.5;
    const my = (b.fromY + b.toY) * 0.5;
    const rot = Math.atan2(dy, dx) - Math.PI / 2;
    const scaleY = len / Math.max(1, logicalH);
    writeSample(out, n, v8BeamArcId(b.ageTicks, b.flip), b.pilot, mx, my, 1, scaleY, -Infinity, null, rot);
    n++;
  }
  out.length = n;
  return out;
}

/**
 * Zero-GC variant of `shotScreenRect`: writes the integer logical destination rect of `sample`
 * directly into `out` and returns `out`.
 *
 * Range-capped plumes are compressed against `sample.minTop` (bottom edge kept), so the
 * drawn leading edge never extends past the sim's hard range cap from the muzzle.
 * Nose-anchored beam segments are cut at `sample.maxBottom` (top edge kept); a segment
 * entirely below its nose returns a zero-size rect (hidden).
 */
export function computeShotPlacementInto(
  sample: PlayerShotRenderSample,
  spriteW: number,
  spriteH: number,
  anchorX: number,
  anchorY: number,
  pixelScale: 1 | 2,
  out: MutableScreenRect,
): MutableScreenRect {
  const logicalW = spriteW / pixelScale;
  const logicalH = spriteH / pixelScale;
  const width = Math.max(1, Math.round(logicalW * sample.scaleX));
  let height = Math.max(1, Math.round(logicalH * sample.scaleY));
  let top = Math.round(sample.y - anchorY * height);
  if (top < sample.minTop) {
    height = Math.max(1, top + height - sample.minTop);
    top = sample.minTop;
  }
  if (sample.maxBottom !== null && top + height > sample.maxBottom) {
    height = sample.maxBottom - top;
    if (height <= 0) {
      out.left = Math.round(sample.x - anchorX * width);
      out.top = sample.maxBottom;
      out.width = 0;
      out.height = 0;
      return out;
    }
  }
  out.left = Math.round(sample.x - anchorX * width);
  out.top = top;
  out.width = width;
  out.height = height;
  return out;
}

export { computeShotPlacementInto as shotScreenRectInto };

/** Rotated shot: centre, unrotated size and axis-aligned half extents, in `scaleMul` px. */
export interface RotatedShotPlacement {
  cx: number;
  cy: number;
  width: number;
  height: number;
  boundX: number;
  boundY: number;
}

/**
 * Destination of a rotated sample (centre anchor), shared by the L4 pass and the coverage measurer so both cover the
 * same pixels. `minTop` and `maxBottom` shrink the shot uniformly, keeping its free edge. Returns false when it is
 * entirely clipped.
 */
export function computeRotatedShotPlacementInto(
  sample: PlayerShotRenderSample,
  spriteW: number,
  spriteH: number,
  pixelScale: 1 | 2,
  scaleMul: number,
  maxBottom: number | null,
  out: RotatedShotPlacement,
): boolean {
  const rot = sample.rotation ?? 0;
  const cos = Math.abs(Math.cos(rot));
  const sin = Math.abs(Math.sin(rot));
  let cy = Math.round(sample.y * scaleMul);
  let width = Math.max(1, Math.round((spriteW / pixelScale) * sample.scaleX)) * scaleMul;
  let height = Math.max(1, Math.round((spriteH / pixelScale) * sample.scaleY)) * scaleMul;
  let boundY = (sin * width + cos * height) * 0.5;
  const minTopPx = sample.minTop * scaleMul;
  if (cy - boundY < minTopPx) {
    const availH = cy + boundY - minTopPx;
    if (availH <= 0) return false;
    const k = Math.min(1, availH / Math.max(1e-6, boundY * 2));
    width = Math.max(1, width * k);
    height = Math.max(1, height * k);
    boundY = (sin * width + cos * height) * 0.5;
    cy = Math.ceil(minTopPx + boundY);
  }
  const maxBottomPx = maxBottom === null ? Infinity : maxBottom * scaleMul;
  if (cy + boundY > maxBottomPx) {
    const availH = maxBottomPx - (cy - boundY);
    if (availH <= 0) return false;
    const k = Math.min(1, availH / Math.max(1e-6, boundY * 2));
    width = Math.max(1, width * k);
    height = Math.max(1, height * k);
    boundY = (sin * width + cos * height) * 0.5;
    cy = Math.floor(maxBottomPx - boundY);
  }
  out.cx = Math.round(sample.x * scaleMul);
  out.cy = cy;
  out.width = width;
  out.height = height;
  out.boundX = (cos * width + sin * height) * 0.5;
  out.boundY = boundY;
  return true;
}

/**
 * Integer destination rect of a sample. The renderer places each L4 sprite with anchor 0
 * at `(left, top)` and size `width × height`, so this IS the on-screen footprint (also
 * rasterized by `measurePlayerVfxCoverage`).
 */
export function shotScreenRect(
  sample: PlayerShotRenderSample,
  spriteW: number,
  spriteH: number,
  anchorX: number,
  anchorY: number,
  pixelScale: 1 | 2 = 1,
): ScreenRect {
  return computeShotPlacementInto(sample, spriteW, spriteH, anchorX, anchorY, pixelScale, {
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  });
}

/** Native `540×720` (`RENDER_W × RENDER_H`) destination rect matching `shotScreenRect` identically. */
export function shotRenderRect(
  sample: PlayerShotRenderSample,
  spriteW: number,
  spriteH: number,
  anchorX: number,
  anchorY: number,
  pixelScale: 1 | 2 = 1,
): ScreenRect {
  const out = computeShotPlacementInto(sample, spriteW, spriteH, anchorX, anchorY, pixelScale, {
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  });
  out.left *= RENDER_SCALE;
  out.top *= RENDER_SCALE;
  out.width *= RENDER_SCALE;
  out.height *= RENDER_SCALE;
  return out;
}
