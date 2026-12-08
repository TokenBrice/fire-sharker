// Fire Sharker v0.7 — pure, deterministic 5-weapon 6-level pattern mini-emitter for `ShotPatternPreview`.
//
// Reads the REAL `WEAPONS` table (+ the run's Overhaul `upgradeMask`, via `WEAPON_UPGRADES` params) and reuses the sim's integer angle LUTs + `fanOffset`,
// so the preview geometry matches the shipped v0.6 emitters (authentic full-fan patterns, zero FOCUS narrowing):
//   - wpn_spread : Flattened full-fan ballistic storm (equal power across every lane; point-blank bosses for full-fan burst)
//   - wpn_flame  : Cobalt Shark Plasma Torch with per-tier growing hard range wall (170 -> 260 px)
//   - wpn_beam   : Monumental hollow-rail Emerald Prism Laser (6 -> 20 px core + flanking rails)
//   - wpn_seeker : Auto-swarm Volt-Seeker barrage (8-tick outward Macross wing-pod launch bloom + Cruise Seekers + curved contrails)
//   - wpn_flamer : 1989 Fire Shark Flamer (static 0° center core + continuous back-and-forth triangle-wave flanks)
//
// Zero DOM, zero React — unit-tested for reach & kinematic parity across all 5 weapons & 6 levels.
import {
  getWeaponTier,
  type ProjectileEmitterDef,
  type WeaponId,
  type WeaponLevel,
  type WeaponTierDef,
} from '@content/types';
import { WEAPONS } from '@content/weapons';
import { UPGRADE_MASK_ALL, upgradeForBit } from '@content/weaponUpgrades';
import {
  FX_SCALE,
  MAX_WEAPON_LEVEL,
  PLAYFIELD_H_FX,
  PLAYFIELD_H_PX,
  PLAYFIELD_W_PX,
  SHARK_FIRE_MAX_EDGE_FX,
} from '@sim/constants';
import { ANGLE_UP, divTrunc, fanOffset, fxCos, fxMul, fxSin } from '@sim/math/fixed';

/**
 * Deterministic integer remap of a Fire Shark Flamer sweep tick across a period change (e.g. Lv 3
 * `120` → Lv 4 `150`) preserving normalized phase + sweep direction. Mirrors the v0.6 sim helper
 * (the v0.7 sim no longer exports it; the preview keeps its own copy).
 */
export function remapFlamerSweepTick(tick: number, prevPeriod: number, nextPeriod: number): number {
  if (prevPeriod <= 0 || nextPeriod <= 0 || prevPeriod === nextPeriod) return tick;
  const prevPhase = ((tick % prevPeriod) + prevPeriod) % prevPeriod;
  return divTrunc(prevPhase * nextPeriod + (prevPeriod >> 1), prevPeriod) % nextPeriod;
}

/** Preview-only on-hit flourishes derived from owned Overhaul cards (visual approximation). */
export type PreviewBehavior =
  | { readonly kind: 'burn' }
  | { readonly kind: 'splash' }
  | { readonly kind: 'arc' }
  | { readonly kind: 'shrapnel'; readonly count: number; readonly spreadAng: number }
  | { readonly kind: 'pierce'; readonly extraTargets: number };

/** Map an Overhaul `upgradeMask` (bits 0..8) to preview on-hit behaviours for `weaponId`. */
export function previewBehaviorsForMask(weaponId: WeaponId, upgradeMask: number): readonly PreviewBehavior[] {
  const out: PreviewBehavior[] = [];
  const mask = upgradeMask & UPGRADE_MASK_ALL;
  for (let bit = 0; bit < 9; bit++) {
    if ((mask & (1 << bit)) === 0) continue;
    const def = upgradeForBit(weaponId, bit);
    if (def === null) continue;
    const prm = def.params;
    if ((prm.pierceBonus ?? 0) > 0) out.push({ kind: 'pierce', extraTargets: prm.pierceBonus ?? 0 });
    if ((prm.burnDpsSub ?? 0) > 0) out.push({ kind: 'burn' });
    if ((prm.splashRadiusFx ?? 0) > 0) out.push({ kind: 'splash' });
    if ((prm.arcHops ?? 0) > 0) out.push({ kind: 'arc' });
    if ((prm.childCount ?? 0) > 0) out.push({ kind: 'shrapnel', count: Math.min(5, prm.childCount ?? 0), spreadAng: prm.childSpreadAng ?? 24 });
  }
  return out;
}

export type PreviewLevel = WeaponLevel;
export const PREVIEW_LEVELS: readonly PreviewLevel[] = [1, 2, 3, 4, 5, 6];

/** Preview viewport: 1/3 of the 270×360 playfield → 90×120 logical px (drawn at integer 2×). */
export const PREVIEW_DIV = 3;
export const PREVIEW_W = PLAYFIELD_W_PX / PREVIEW_DIV;
export const PREVIEW_H = PLAYFIELD_H_PX / PREVIEW_DIV;

/** Player muzzle position in playfield px (bottom-centre, typical low hold). */
export const PREVIEW_PLAYER_X = PLAYFIELD_W_PX / 2;
export const PREVIEW_PLAYER_Y = 330;
/** Dummy target row (playfield px) — inside Lv 4–6 Shark Torch's 228–260 px reach. */
export const PREVIEW_TARGET_Y = 108;
export const PREVIEW_TARGET_XS: readonly number[] = [51, 93, 135, 177, 219];
export const PREVIEW_TARGET_R = 9;

/** Matches sim `SEEKER_WING_POD_OFFSET_X_FX = 3_072` (±12 px lateral wing-pod launch). */
const SEEKER_WING_POD_OFFSET_PX = 12;
/** Matches sim `SEEKER_LAUNCH_COAST_TICKS = 8` (0.13 s free outward Macross bloom arc before homing engages). */
export const SEEKER_LAUNCH_COAST_TICKS = 8;
/** Matches sim `SEEKER_BASE_TURN_ANG = 22` (Angle1024/tick). */
export const SEEKER_MAX_TURN_RAD = (22 / 1024) * Math.PI * 2;
/** Matches sim terminal snap `+12 Ang/t` at `age >= 16`. */
const SEEKER_TERMINAL_SNAP_AGE = 16;
const SEEKER_TERMINAL_SNAP_RAD = (12 / 1024) * Math.PI * 2;
const SEEKER_TRAIL_MAX = 8;
const ANGLE_MASK = 1023;

const clampLevel = (level: number): PreviewLevel =>
  level <= 1 ? 1 : level >= MAX_WEAPON_LEVEL ? MAX_WEAPON_LEVEL : (Math.floor(level) as PreviewLevel);

// ─────────────────────────────────────────────────────────────────────────────
// Exact deterministic 1989 Fire Shark Flamer triangle-wave sweep kinematics
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pure integer constant-speed triangle-wave sweep offset from `ANGLE_UP` (zero resets).
 * Matches `computeFlamerSweepOffsetAng` in `src/sim/systems/weapons.ts` 1:1.
 */
export function computeFlamerSweepOffsetAng(
  tier: WeaponTierDef,
  emitter: ProjectileEmitterDef,
  flamerTick: number,
): number {
  const period = tier.sweepPeriodTicks ?? 0;
  if (period <= 0) return emitter.sweepStartAng ?? 0;
  const half = period >> 1;
  const phase = emitter.sweepPhaseTicks ?? 0;
  const p = (((flamerTick + phase) % period) + period) % period;
  const tri = p < half ? p : period - p; // continuous 0 -> half -> 0
  const a0 = emitter.sweepStartAng ?? 0;
  const a1 = emitter.sweepEndAng ?? a0;
  return a0 + divTrunc(tri * (a1 - a0), Math.max(1, half));
}

// ─────────────────────────────────────────────────────────────────────────────
// Static profile (reach / power / control)
// ─────────────────────────────────────────────────────────────────────────────

export interface WeaponReach {
  /** Max travel in playfield px. */
  readonly px: number;
  /** Integer percent of the 360 px playfield height. */
  readonly pct: number;
}

/**
 * Effective reach: the longest emitter range, clipped by per-tier `hardRangeCapFx`
 * (or weapon-level max reach when `level` is omitted).
 * For `wpn_flame`, stepping Lv 1..6 extends the hard wall from `170 px → 260 px`.
 */
export function weaponReach(id: WeaponId, level?: number): WeaponReach {
  const def = WEAPONS[id];
  let rangeFx = 0;
  let cap = def.hardRangeCapFx ?? 0;
  if (level !== undefined) {
    const tier = getWeaponTier(def, clampLevel(level));
    for (const e of tier.emitters) rangeFx = Math.max(rangeFx, e.rangeFx);
    cap = tier.hardRangeCapFx ?? def.hardRangeCapFx ?? 0;
  } else {
    for (const tier of def.tiers) {
      for (const e of tier.emitters) rangeFx = Math.max(rangeFx, e.rangeFx);
    }
  }
  if (cap > 0) rangeFx = Math.min(rangeFx, cap);
  if (id === 'wpn_flame') rangeFx = Math.min(rangeFx, SHARK_FIRE_MAX_EDGE_FX);
  rangeFx = Math.min(rangeFx, PLAYFIELD_H_FX);
  return { px: Math.round(rangeFx / FX_SCALE), pct: Math.floor((rangeFx * 100) / PLAYFIELD_H_FX) };
}

/** Damage multiplier (0..1) at `distPx` from the muzzle. */
export function falloffAt(id: WeaponId, distPx: number): number {
  const f = WEAPONS[id].falloff;
  const d = distPx * FX_SCALE;
  if (d <= f.nearFx || f.farFx <= f.nearFx) return 1;
  const far = f.farBps / 10_000;
  if (d >= f.farFx) return far;
  return 1 + ((far - 1) * (d - f.nearFx)) / (f.farFx - f.nearFx);
}

interface ShotRay {
  readonly offsetPx: number;
  /** Lateral px gained per forward px (for sweeping Flamer sides, uses outer sweep ceiling). */
  readonly slope: number;
  readonly radiusPx: number;
  readonly damageSub: number;
  readonly pierce: number;
  readonly homing: boolean;
  readonly isFlamerSweep: boolean;
}

function raysOf(id: WeaponId, level: number): readonly ShotRay[] {
  const tier = getWeaponTier(WEAPONS[id], clampLevel(level));
  const out: ShotRay[] = [];
  tier.emitters.forEach((e) => {
    const homing = id === 'wpn_seeker';
    const sweepSide = e.sweepSide ?? 0;
    const isFlamerSweep = id === 'wpn_flamer' && sweepSide !== 0;
    for (let i = 0; i < e.count; i++) {
      const ang = isFlamerSweep
        ? (ANGLE_UP + sweepSide * (e.sweepEndAng ?? e.sweepStartAng ?? 0)) & ANGLE_MASK
        : (ANGLE_UP + fanOffset(e.spreadAng, e.count, i)) & ANGLE_MASK;
      const vx = fxMul(fxCos(ang), e.speedFx);
      const vy = fxMul(fxSin(ang), e.speedFx);
      out.push({
        offsetPx: (e.offsetXFx ?? 0) / FX_SCALE,
        slope: vy === 0 ? 0 : vx / -vy,
        radiusPx: e.hitboxRadiusFx / FX_SCALE,
        damageSub: e.damageSub,
        pierce: e.pierce,
        homing,
        isFlamerSweep,
      });
    }
  });
  return out;
}

const POWER_PROBE_PX = 96;
/** Classic Toaplan point-blank probe for flattened `wpn_spread` (full-fan burst up close). */
const SPREAD_POINT_BLANK_PROBE_PX = 48;
const POWER_TARGET_HALF_W = 14;
const CONTROL_PROBE_PX = 168;

/** Single-target DPS into one mid-close heavy target (HP/s, falloff applied; point-blank for Spread). */
export function powerScore(id: WeaponId, level: number): number {
  const lv = clampLevel(level);
  const tier = getWeaponTier(WEAPONS[id], lv);
  const reach = weaponReach(id, lv).px;
  const probePx = id === 'wpn_spread' ? SPREAD_POINT_BLANK_PROBE_PX : POWER_PROBE_PX;
  if (probePx > reach) return 0;
  let sub = 0;
  for (const r of raysOf(id, lv)) {
    if (r.isFlamerSweep) {
      // Sweeping flank tendrils periodically cross the central boss corridor (~28% duty cycle).
      sub += r.damageSub * 0.28;
      continue;
    }
    const lateral = r.offsetPx + r.slope * probePx;
    if (r.homing || Math.abs(lateral) <= POWER_TARGET_HALF_W + r.radiusPx) {
      sub += r.damageSub;
    }
  }
  return (sub * falloffAt(id, probePx) * 60) / Math.max(1, tier.cooldownTicks) / 100;
}

/** Crowd control: swath width at mid-screen × reach share × pierce/homing bonus (dimensionless). */
export function controlScore(id: WeaponId, level: number): number {
  const lv = clampLevel(level);
  const rays = raysOf(id, lv);
  if (rays.length === 0) return 0;
  const reach = weaponReach(id, lv);
  const d = Math.min(CONTROL_PROBE_PX, reach.px);
  let lo = Infinity;
  let hi = -Infinity;
  let pierce = 0;
  let homingCount = 0;
  for (const r of rays) {
    const x = r.offsetPx + r.slope * d;
    lo = Math.min(lo, x - r.radiusPx);
    hi = Math.max(hi, x + r.radiusPx);
    pierce += r.pierce;
    if (r.homing) homingCount += 1;
  }
  const width = Math.min(PLAYFIELD_W_PX, hi - lo);
  const homingBoost = homingCount > 0 ? 1.15 : 1;
  return width * (reach.pct / 100) * (1 + (0.6 * pierce) / rays.length) * homingBoost;
}

const ALL_WEAPONS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'];

function maxOver(fn: (id: WeaponId, level: number) => number): number {
  let m = 0;
  for (const id of ALL_WEAPONS) for (const lv of PREVIEW_LEVELS) m = Math.max(m, fn(id, lv));
  return m;
}

let maxPower: number | null = null;
let maxControl: number | null = null;

const toBars = (v: number, max: number): number => (max <= 0 ? 1 : Math.max(1, Math.min(5, Math.round((v / max) * 5))));

export interface WeaponProfile {
  readonly weaponId: WeaponId;
  readonly level: PreviewLevel;
  readonly reach: WeaponReach;
  /** 1..5 segment bars. */
  readonly reachBars: number;
  readonly powerBars: number;
  readonly controlBars: number;
  readonly streams: number;
}

/** Normalized 1..5 REACH / POWER / CONTROL bars (relative to the strongest Lv 6 weapon). */
export function weaponProfile(id: WeaponId, level: number): WeaponProfile {
  maxPower ??= maxOver(powerScore);
  maxControl ??= maxOver(controlScore);
  const lv = clampLevel(level);
  const reach = weaponReach(id, lv);
  return {
    weaponId: id,
    level: lv,
    reach,
    reachBars: Math.max(1, Math.min(5, Math.round(reach.pct / 20))),
    powerBars: toBars(powerScore(id, lv), maxPower),
    controlBars: toBars(controlScore(id, lv), maxControl),
    streams: raysOf(id, lv).length,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Looping mini-emitter
// ─────────────────────────────────────────────────────────────────────────────

export type PreviewShotKind =
  | 'spread_spear'
  | 'spread_chevron'
  | 'spread_crescent'
  | 'flame'
  | 'beam'
  | 'seeker_homing'
  | 'seeker_cruise'
  | 'flamer_core'
  | 'flamer_sweep'
  | 'shrapnel';

export interface TrailPoint {
  readonly x: number;
  readonly y: number;
}

export interface PreviewShot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly speed: number;
  age: number;
  readonly maxAge: number;
  readonly radius: number;
  readonly kind: PreviewShotKind;
  /** Emitter index (0 = centre / heaviest lane). */
  readonly lane: number;
  /** Emitter shotClass (spread 1=spear/2=chevron/3=crescent, beam 1=core/2=rail/3=wing, seeker 3=cruise). */
  readonly shotClass: number;
  /** Fire Shark Flamer tendril index (0..5), or -1 for other weapons. */
  readonly tendrilIdx: number;
  /** Fire Shark Flamer sweep side (-1 = port, 0 = static 0° center, +1 = starboard). */
  readonly sweepSide: -1 | 0 | 1;
  pierce: number;
  readonly homingTargetIdx: number;
  /** Recent positions for seeker curved vapor contrails. */
  readonly trail: TrailPoint[];
  readonly hit: Set<number>;
}

export type PreviewSparkKind = 'hit' | 'splash' | 'arc' | 'burn' | 'flamer_boil';

export interface PreviewSpark {
  readonly x: number;
  readonly y: number;
  readonly x2: number;
  readonly y2: number;
  age: number;
  readonly kind: PreviewSparkKind;
}

export interface PreviewTarget {
  readonly x: number;
  readonly y: number;
  flash: number;
  burn: number;
}

export interface PatternSimConfig {
  readonly weaponId: WeaponId;
  readonly level: number;
  /** Owned Overhaul bits (`0..0x1ff`); drives preview-only on-hit flourishes. */
  readonly upgradeMask?: number;
  /** Optional starting sweep tick for `wpn_flamer` so tier rebuilds preserve continuous triangle-wave phase. */
  readonly initialFlamerTick?: number;
}

/**
 * Compute the `initialFlamerTick` needed so advancing a fresh `wpn_flamer` `PatternSim` by
 * `prewarmTicks` lands on `targetFlamerTick` (remapped via `remapFlamerSweepTick` when
 * transitioning between tiers with different `sweepPeriodTicks`, e.g. Lv 3 `120` → Lv 4 `150`)
 * with zero phase discontinuity across tier changes.
 */
export function flamerInitialTickForPrewarm(
  level: number,
  targetFlamerTick: number,
  prewarmTicks: number,
  prevLevel?: number,
): number {
  const nextTier = getWeaponTier(WEAPONS.wpn_flamer, clampLevel(level));
  const prevPeriod =
    prevLevel !== undefined ? (getWeaponTier(WEAPONS.wpn_flamer, clampLevel(prevLevel)).sweepPeriodTicks ?? 0) : 0;
  const nextPeriod = nextTier.sweepPeriodTicks ?? 0;
  const alignedTargetTick =
    prevPeriod > 0 && nextPeriod > 0 && prevPeriod !== nextPeriod
      ? remapFlamerSweepTick(targetFlamerTick, prevPeriod, nextPeriod)
      : targetFlamerTick;
  const cooldown = Math.max(1, nextTier.cooldownTicks);
  const volleys = Math.ceil(Math.max(0, prewarmTicks) / cooldown);
  return alignedTargetTick - volleys * cooldown;
}

export const SPARK_LIFE = 10;
const OFFSCREEN_PAD = 12;

function normalizeAngleDiff(diff: number): number {
  let d = diff;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class PatternSim {
  readonly weaponId: WeaponId;
  readonly level: PreviewLevel;
  readonly reach: WeaponReach;
  /** Per-tier hard range wall in px (`0` = no hard wall; `wpn_flame` grows 170 -> 260 px). */
  readonly hardRangeCapPx: number;
  readonly shots: PreviewShot[] = [];
  readonly sparks: PreviewSpark[] = [];
  readonly targets: PreviewTarget[];
  tick = 0;
  private _flamerTick = 0;
  private seekerTargetCursor = 0;
  private readonly tier: WeaponTierDef;
  private readonly emitters: readonly ProjectileEmitterDef[];
  private readonly cooldown: number;
  private readonly behaviors: readonly PreviewBehavior[];
  private readonly extraPierce: number;

  /** Current monotonic Fire Shark Flamer sweep tick (advances by `cooldown` per volley). */
  get flamerTick(): number {
    return this._flamerTick;
  }

  constructor(cfg: PatternSimConfig) {
    this.weaponId = cfg.weaponId;
    this.level = clampLevel(cfg.level);
    const def = WEAPONS[cfg.weaponId];
    this.tier = getWeaponTier(def, this.level);
    this.emitters = this.tier.emitters;
    this.cooldown = Math.max(1, this.tier.cooldownTicks);
    this._flamerTick = cfg.weaponId === 'wpn_flamer' && cfg.initialFlamerTick !== undefined ? cfg.initialFlamerTick : 0;
    this.behaviors = previewBehaviorsForMask(cfg.weaponId, cfg.upgradeMask ?? 0);
    let extra = 0;
    for (const b of this.behaviors) if (b.kind === 'pierce') extra += b.extraTargets;
    this.extraPierce = extra;
    const tierCapFx = this.tier.hardRangeCapFx ?? def.hardRangeCapFx ?? 0;
    this.hardRangeCapPx = tierCapFx > 0 ? Math.round(tierCapFx / FX_SCALE) : 0;
    this.reach = weaponReach(cfg.weaponId, this.level);
    this.targets = PREVIEW_TARGET_XS.map((x) => ({ x, y: PREVIEW_TARGET_Y, flash: 0, burn: 0 }));
  }

  /** Advance one 60 Hz tick. */
  step(): void {
    if (this.tick % this.cooldown === 0) this.fire();
    this.tick++;

    for (const t of this.targets) {
      if (t.flash > 0) t.flash--;
      if (t.burn > 0) t.burn--;
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i]!;
      sp.age++;
      if (sp.age >= SPARK_LIFE) this.sparks.splice(i, 1);
    }

    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]!;
      const isSeeker = s.kind === 'seeker_homing' || s.kind === 'seeker_cruise';
      if (isSeeker) {
        s.trail.push({ x: s.x, y: s.y });
        if (s.trail.length > SEEKER_TRAIL_MAX) s.trail.shift();
        // v0.6 Macross launch bloom: coast freely along wing-pod launch angle for 8t before homing engages.
        if (s.age >= SEEKER_LAUNCH_COAST_TICKS && s.homingTargetIdx >= 0) {
          const target = this.targets[s.homingTargetIdx];
          if (target !== undefined && !s.hit.has(s.homingTargetIdx)) {
            const curAng = Math.atan2(s.vy, s.vx);
            const wantAng = Math.atan2(target.y - s.y, target.x - s.x);
            const delta = normalizeAngleDiff(wantAng - curAng);
            const turnLimit =
              SEEKER_MAX_TURN_RAD + (s.age >= SEEKER_TERMINAL_SNAP_AGE ? SEEKER_TERMINAL_SNAP_RAD : 0);
            const stepAng = Math.max(-turnLimit, Math.min(turnLimit, delta));
            const nextAng = curAng + stepAng;
            s.vx = Math.cos(nextAng) * s.speed;
            s.vy = Math.sin(nextAng) * s.speed;
          }
        }
      }
      s.x += s.vx;
      s.y += s.vy;
      s.age++;
      let dead =
        s.age > s.maxAge ||
        (this.hardRangeCapPx > 0 && PREVIEW_PLAYER_Y - s.y > this.hardRangeCapPx) ||
        s.y < -OFFSCREEN_PAD ||
        s.x < -OFFSCREEN_PAD ||
        s.x > PLAYFIELD_W_PX + OFFSCREEN_PAD;
      if (!dead) dead = this.collide(s);
      if (dead) this.shots.splice(i, 1);
    }
  }

  /** Run `n` ticks. */
  advance(n: number): this {
    for (let i = 0; i < n; i++) this.step();
    return this;
  }

  private fire(): void {
    const flamerTickForVolley = this._flamerTick;
    const capFx = this.hardRangeCapPx > 0 ? this.hardRangeCapPx * FX_SCALE : 0;

    this.emitters.forEach((e, lane) => {
      const effectiveRangeFx = capFx > 0 ? Math.min(e.rangeFx, capFx) : e.rangeFx;
      const maxAge = Math.max(1, Math.trunc(effectiveRangeFx / Math.max(1, e.speedFx)));
      const speedPx = e.speedFx / FX_SCALE;
      const halfCount = e.count >> 1;
      const sweepSide: -1 | 0 | 1 = e.sweepSide ?? 0;
      const radiusPx = e.hitboxRadiusFx / FX_SCALE;

      for (let i = 0; i < e.count; i++) {
        let ang: number;
        let kind: PreviewShotKind;
        let homingTargetIdx = -1;
        let tendrilIdx = -1;
        const shotClass = e.shotClass ?? 0;

        if (this.weaponId === 'wpn_spread') {
          ang = (ANGLE_UP + fanOffset(e.spreadAng, e.count, i)) & ANGLE_MASK;
          // Match sim & renderer shotClass mapping: 1 = Heavy Spear, 2 = Razor Chevron, 3 = Horizon Crescent.
          kind =
            shotClass === 1
              ? 'spread_spear'
              : shotClass === 3
                ? 'spread_crescent'
                : 'spread_chevron';
        } else if (this.weaponId === 'wpn_flame') {
          ang = (ANGLE_UP + fanOffset(e.spreadAng, e.count, i)) & ANGLE_MASK;
          kind = 'flame';
        } else if (this.weaponId === 'wpn_beam') {
          ang = (ANGLE_UP + fanOffset(e.spreadAng, e.count, i)) & ANGLE_MASK;
          kind = 'beam';
        } else if (this.weaponId === 'wpn_seeker') {
          ang = (ANGLE_UP + fanOffset(e.spreadAng, e.count, i)) & ANGLE_MASK;
          kind = shotClass === 3 ? 'seeker_cruise' : 'seeker_homing';
          homingTargetIdx = this.seekerTargetCursor % this.targets.length;
          this.seekerTargetCursor++;
        } else {
          // 1989 Fire Shark Flamer: static 0° center core + continuous back-and-forth side sweeps (zero resets!)
          tendrilIdx = e.tendrilIdx ?? lane;
          if (sweepSide === 0) {
            ang = ANGLE_UP;
            kind = 'flamer_core';
          } else {
            const offAng = computeFlamerSweepOffsetAng(this.tier, e, flamerTickForVolley);
            ang = (ANGLE_UP + sweepSide * offAng) & ANGLE_MASK;
            kind = 'flamer_sweep';
          }
        }

        const launchOffsetPx =
          this.weaponId === 'wpn_seeker' && e.count >= 2
            ? i < halfCount
              ? -SEEKER_WING_POD_OFFSET_PX
              : SEEKER_WING_POD_OFFSET_PX
            : (e.offsetXFx ?? 0) / FX_SCALE;

        const x = PREVIEW_PLAYER_X + launchOffsetPx;
        const y = PREVIEW_PLAYER_Y - e.muzzleOffsetFx / FX_SCALE;

        this.shots.push({
          x,
          y,
          vx: fxMul(fxCos(ang), e.speedFx) / FX_SCALE,
          vy: fxMul(fxSin(ang), e.speedFx) / FX_SCALE,
          speed: speedPx,
          age: 0,
          maxAge,
          radius: radiusPx,
          kind,
          lane,
          shotClass,
          tendrilIdx,
          sweepSide,
          pierce: e.pierce + this.extraPierce,
          homingTargetIdx,
          trail: [],
          hit: new Set<number>(),
        });
      }
    });

    if (this.weaponId === 'wpn_flamer') {
      this._flamerTick += this.cooldown;
    }
  }

  /** Returns true when the shot is consumed. */
  private collide(s: PreviewShot): boolean {
    for (let ti = 0; ti < this.targets.length; ti++) {
      if (s.hit.has(ti)) continue;
      const t = this.targets[ti]!;
      const dx = s.x - t.x;
      const dy = s.y - t.y;
      const rr = PREVIEW_TARGET_R + s.radius;
      if (dx * dx + dy * dy > rr * rr) continue;
      s.hit.add(ti);
      t.flash = 4;
      if (s.kind === 'flamer_core' || s.kind === 'flamer_sweep') {
        t.burn = 14;
        this.sparks.push({ x: s.x, y: t.y + PREVIEW_TARGET_R, x2: t.x, y2: t.y, age: 0, kind: 'flamer_boil' });
      } else {
        this.sparks.push({ x: s.x, y: t.y + PREVIEW_TARGET_R, x2: s.x, y2: t.y, age: 0, kind: 'hit' });
      }
      if (s.kind !== 'shrapnel') this.applyBehaviors(s, ti);
      if (s.pierce > 0) {
        s.pierce--;
        continue;
      }
      return true;
    }
    return false;
  }

  private applyBehaviors(s: PreviewShot, ti: number): void {
    const t = this.targets[ti]!;
    for (const b of this.behaviors) {
      switch (b.kind) {
        case 'burn':
          t.burn = 30;
          break;
        case 'splash':
          this.sparks.push({ x: t.x, y: t.y, x2: t.x, y2: t.y, age: 0, kind: 'splash' });
          break;
        case 'arc': {
          const n = this.targets[ti + 1] ?? this.targets[ti - 1];
          if (n) this.sparks.push({ x: t.x, y: t.y, x2: n.x, y2: n.y, age: 0, kind: 'arc' });
          break;
        }
        case 'shrapnel':
          for (let i = 0; i < b.count; i++) {
            const ang = (ANGLE_UP + fanOffset(b.spreadAng, b.count, i)) & ANGLE_MASK;
            const speed = Math.hypot(s.vx, s.vy);
            this.shots.push({
              x: s.x,
              y: t.y - PREVIEW_TARGET_R,
              vx: (fxCos(ang) / FX_SCALE) * speed,
              vy: (fxSin(ang) / FX_SCALE) * speed,
              speed,
              age: 0,
              maxAge: 12,
              radius: 1,
              kind: 'shrapnel',
              lane: 99,
              shotClass: 0,
              tendrilIdx: -1,
              sweepSide: 0,
              pierce: 0,
              homingTargetIdx: -1,
              trail: [],
              hit: new Set<number>([ti]),
            });
          }
          break;
        case 'pierce':
          break;
      }
    }
  }
}

/** Shot positions (playfield px) of a fresh sim after `ticks` ticks — deterministic snapshot for tests / stills. */
export function patternFrameAt(
  cfg: PatternSimConfig,
  ticks: number,
): readonly {
  readonly x: number;
  readonly y: number;
  readonly kind: PreviewShotKind;
  readonly tendrilIdx: number;
  readonly sweepSide: -1 | 0 | 1;
}[] {
  const sim = new PatternSim(cfg).advance(ticks);
  return sim.shots.map((s) => ({
    x: s.x,
    y: s.y,
    kind: s.kind,
    tendrilIdx: s.tendrilIdx,
    sweepSide: s.sweepSide,
  }));
}

/** Furthest travel (px above the muzzle) any shot reaches in `ticks` — reach parity check. */
export function simulatedReachPx(cfg: PatternSimConfig, ticks = 90): number {
  const sim = new PatternSim(cfg);
  let top = 0;
  for (let i = 0; i < ticks; i++) {
    sim.step();
    for (const s of sim.shots) if (s.kind !== 'shrapnel') top = Math.max(top, PREVIEW_PLAYER_Y - s.y);
  }
  return top;
}
