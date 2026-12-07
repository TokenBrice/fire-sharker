// Fire Sharker v0.4 — pure, deterministic 5-weapon 6-level pattern mini-emitter for `ShotPatternPreview`.
//
// Reads the REAL `WEAPONS` / `EVOLUTIONS` tables and reuses the sim's integer angle LUTs + `fanOffset`,
// so the preview geometry matches the shipped emitters (fan angles, lane offsets, cadence, range caps,
// homing seeker curves, and 4th-shot Cobalt Hyper-Sabot Mach rings).
// Zero DOM, zero React — unit-tested for reach parity across all 5 weapons & 6 levels.
import {
  getWeaponTier,
  type EvolutionBehaviorDef,
  type EvolutionId,
  type ProjectileEmitterDef,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import { EVOLUTIONS, WEAPONS } from '@content/weapons';
import {
  FX_SCALE,
  MAX_WEAPON_LEVEL,
  PLAYFIELD_H_FX,
  PLAYFIELD_H_PX,
  PLAYFIELD_W_PX,
  SHARK_FIRE_MAX_EDGE_FX,
} from '@sim/constants';
import { ANGLE_UP, fanOffset, fxCos, fxMul, fxSin } from '@sim/math/fixed';

export type PreviewLevel = WeaponLevel;
export const PREVIEW_LEVELS: readonly PreviewLevel[] = [1, 2, 3, 4, 5, 6];

/** Preview viewport: 1/3 of the 270×360 playfield → 90×120 logical px (drawn at integer 2×). */
export const PREVIEW_DIV = 3;
export const PREVIEW_W = PLAYFIELD_W_PX / PREVIEW_DIV;
export const PREVIEW_H = PLAYFIELD_H_PX / PREVIEW_DIV;

/** Player muzzle position in playfield px (bottom-centre, typical low hold). */
export const PREVIEW_PLAYER_X = PLAYFIELD_W_PX / 2;
export const PREVIEW_PLAYER_Y = 330;
/** Dummy target row (playfield px) — inside Shark Fire's 250 px reach so every weapon lands hits. */
export const PREVIEW_TARGET_Y = 108;
export const PREVIEW_TARGET_XS: readonly number[] = [51, 93, 135, 177, 219];
export const PREVIEW_TARGET_R = 9;

const clampLevel = (level: number): PreviewLevel =>
  level <= 1 ? 1 : level >= MAX_WEAPON_LEVEL ? MAX_WEAPON_LEVEL : (Math.floor(level) as PreviewLevel);

// ─────────────────────────────────────────────────────────────────────────────
// Static profile (reach / power / control)
// ─────────────────────────────────────────────────────────────────────────────

export interface WeaponReach {
  /** Max travel in playfield px. */
  readonly px: number;
  /** Integer percent of the 360 px playfield height. */
  readonly pct: number;
}

/** Effective reach: the longest emitter range, clipped by the hard range cap (Shark Fire: 250 px). */
export function weaponReach(id: WeaponId): WeaponReach {
  const def = WEAPONS[id];
  let rangeFx = 0;
  for (const tier of def.tiers) for (const e of tier.emitters) rangeFx = Math.max(rangeFx, e.rangeFx);
  const cap = def.hardRangeCapFx ?? 0;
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
  /** Lateral px gained per forward px. */
  readonly slope: number;
  readonly radiusPx: number;
  readonly damageSub: number;
  readonly pierce: number;
  readonly homing: boolean;
  readonly isRailCenterSabot: boolean;
}

function raysOf(id: WeaponId, level: number): readonly ShotRay[] {
  const tier = getWeaponTier(WEAPONS[id], clampLevel(level));
  const out: ShotRay[] = [];
  tier.emitters.forEach((e, emitterIndex) => {
    const homing = id === 'wpn_seeker' && e.spreadAng > 0;
    const isRailCenterSabot = id === 'wpn_rail' && emitterIndex === 0 && (e.offsetXFx ?? 0) === 0;
    for (let i = 0; i < e.count; i++) {
      const ang = ANGLE_UP + fanOffset(e.spreadAng, e.count, i);
      const vx = fxMul(fxCos(ang), e.speedFx);
      const vy = fxMul(fxSin(ang), e.speedFx);
      out.push({
        offsetPx: (e.offsetXFx ?? 0) / FX_SCALE,
        slope: vy === 0 ? 0 : vx / -vy,
        radiusPx: e.hitboxRadiusFx / FX_SCALE,
        damageSub: e.damageSub,
        pierce: e.pierce,
        homing,
        isRailCenterSabot,
      });
    }
  });
  return out;
}

const POWER_PROBE_PX = 96;
const POWER_TARGET_HALF_W = 14;
const CONTROL_PROBE_PX = 168;

/** Focused DPS into one mid-close heavy target (HP/s, falloff applied). */
export function powerScore(id: WeaponId, level: number): number {
  const tier = getWeaponTier(WEAPONS[id], clampLevel(level));
  const reach = weaponReach(id).px;
  if (POWER_PROBE_PX > reach) return 0;
  let sub = 0;
  for (const r of raysOf(id, level)) {
    const lateral = r.offsetPx + r.slope * POWER_PROBE_PX;
    if (r.homing || Math.abs(lateral) <= POWER_TARGET_HALF_W + r.radiusPx) {
      // Cobalt Hyper-Rail's 4th-shot +40% Hyper-Sabot bonus applies strictly to the center sabot (1.10x avg).
      sub += r.isRailCenterSabot ? r.damageSub * 1.1 : r.damageSub;
    }
  }
  return (sub * falloffAt(id, POWER_PROBE_PX) * 60) / Math.max(1, tier.cooldownTicks) / 100;
}

/** Crowd control: swath width at mid-screen × reach share × pierce/homing bonus (dimensionless). */
export function controlScore(id: WeaponId, level: number): number {
  const rays = raysOf(id, level);
  if (rays.length === 0) return 0;
  const reach = weaponReach(id);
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

const ALL_WEAPONS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_rail'];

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
  const reach = weaponReach(id);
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
  | 'spread'
  | 'flame'
  | 'beam'
  | 'seeker_needle'
  | 'seeker_homing'
  | 'rail'
  | 'rail_hyper'
  | 'shrapnel';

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
  pierce: number;
  readonly homingTargetIdx: number;
  readonly isHyperSabot: boolean;
  readonly hit: Set<number>;
}

export type PreviewSparkKind = 'hit' | 'splash' | 'arc' | 'burn' | 'mach_ring';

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
  readonly evolutionId?: EvolutionId | null;
}

export const SPARK_LIFE = 10;
const OFFSCREEN_PAD = 12;
/** Matches sim `SEEKER_BASE_TURN_ANG = 14` (Angle1024/tick → 14 / 1024 * 2π ≈ 0.086 rad/step). */
export const SEEKER_MAX_TURN_RAD = (14 / 1024) * Math.PI * 2;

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
  readonly shots: PreviewShot[] = [];
  readonly sparks: PreviewSpark[] = [];
  readonly targets: PreviewTarget[];
  tick = 0;
  private railVolleyCount = 0;
  private seekerTargetCursor = 0;
  private readonly emitters: readonly ProjectileEmitterDef[];
  private readonly cooldown: number;
  private readonly behaviors: readonly EvolutionBehaviorDef[];
  private readonly extraPierce: number;

  constructor(cfg: PatternSimConfig) {
    this.weaponId = cfg.weaponId;
    this.level = clampLevel(cfg.level);
    const tier = getWeaponTier(WEAPONS[cfg.weaponId], this.level);
    this.emitters = tier.emitters;
    this.cooldown = Math.max(1, tier.cooldownTicks);
    const evo = cfg.evolutionId ? EVOLUTIONS[cfg.evolutionId] : null;
    this.behaviors = evo && evo.baseWeaponId === cfg.weaponId ? evo.behaviors : [];
    let extra = 0;
    for (const b of this.behaviors) if (b.kind === 'pierce') extra += b.extraTargets;
    this.extraPierce = extra;
    this.reach = weaponReach(cfg.weaponId);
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
      if (s.kind === 'seeker_homing' && s.homingTargetIdx >= 0) {
        const target = this.targets[s.homingTargetIdx];
        if (target !== undefined && !s.hit.has(s.homingTargetIdx)) {
          const curAng = Math.atan2(s.vy, s.vx);
          const wantAng = Math.atan2(target.y - s.y, target.x - s.x);
          const delta = normalizeAngleDiff(wantAng - curAng);
          const stepAng = Math.max(-SEEKER_MAX_TURN_RAD, Math.min(SEEKER_MAX_TURN_RAD, delta));
          const nextAng = curAng + stepAng;
          s.vx = Math.cos(nextAng) * s.speed;
          s.vy = Math.sin(nextAng) * s.speed;
        }
      }
      s.x += s.vx;
      s.y += s.vy;
      s.age++;
      let dead = s.age > s.maxAge || s.y < -OFFSCREEN_PAD || s.x < -OFFSCREEN_PAD || s.x > PLAYFIELD_W_PX + OFFSCREEN_PAD;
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
    const isRail = this.weaponId === 'wpn_rail';
    let isHyperVolley = false;
    if (isRail) {
      this.railVolleyCount++;
      isHyperVolley = this.railVolleyCount % 4 === 0;
    }

    this.emitters.forEach((e, lane) => {
      const maxAge = Math.max(1, Math.trunc(e.rangeFx / Math.max(1, e.speedFx)));
      const speedPx = e.speedFx / FX_SCALE;
      for (let i = 0; i < e.count; i++) {
        const ang = ANGLE_UP + fanOffset(e.spreadAng, e.count, i);
        let kind: PreviewShotKind;
        let homingTargetIdx = -1;
        let isHyperSabot = false;
        let extraHyperPierce = 0;

        if (this.weaponId === 'wpn_spread') {
          kind = 'spread';
        } else if (this.weaponId === 'wpn_flame') {
          kind = 'flame';
        } else if (this.weaponId === 'wpn_beam') {
          kind = 'beam';
        } else if (this.weaponId === 'wpn_seeker') {
          if (e.spreadAng > 0) {
            kind = 'seeker_homing';
            homingTargetIdx = this.seekerTargetCursor % this.targets.length;
            this.seekerTargetCursor++;
          } else {
            kind = 'seeker_needle';
          }
        } else {
          if (isHyperVolley && lane === 0 && (e.offsetXFx ?? 0) === 0) {
            kind = 'rail_hyper';
            isHyperSabot = true;
            extraHyperPierce = 1;
          } else {
            kind = 'rail';
          }
        }

        const x = PREVIEW_PLAYER_X + (e.offsetXFx ?? 0) / FX_SCALE;
        const y = PREVIEW_PLAYER_Y - e.muzzleOffsetFx / FX_SCALE;

        if (isHyperSabot) {
          this.sparks.push({ x, y: y - 10, x2: x, y2: y - 10, age: 0, kind: 'mach_ring' });
        }

        this.shots.push({
          x,
          y,
          vx: fxMul(fxCos(ang), e.speedFx) / FX_SCALE,
          vy: fxMul(fxSin(ang), e.speedFx) / FX_SCALE,
          speed: speedPx,
          age: 0,
          maxAge,
          radius: e.hitboxRadiusFx / FX_SCALE,
          kind,
          lane,
          pierce: e.pierce + this.extraPierce + extraHyperPierce,
          homingTargetIdx,
          isHyperSabot,
          hit: new Set<number>(),
        });
      }
    });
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
      this.sparks.push({ x: s.x, y: t.y + PREVIEW_TARGET_R, x2: s.x, y2: t.y, age: 0, kind: 'hit' });
      if (s.isHyperSabot) {
        this.sparks.push({ x: t.x, y: t.y, x2: t.x, y2: t.y, age: 0, kind: 'mach_ring' });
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
            const ang = ANGLE_UP + fanOffset(b.spreadAng, b.count, i);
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
              pierce: 0,
              homingTargetIdx: -1,
              isHyperSabot: false,
              hit: new Set<number>([ti]),
            });
          }
          break;
        case 'pierce':
        case 'ordnance_breaker':
          break;
      }
    }
  }
}

/** Shot positions (playfield px) of a fresh sim after `ticks` ticks — deterministic snapshot for tests / stills. */
export function patternFrameAt(
  cfg: PatternSimConfig,
  ticks: number,
): readonly { readonly x: number; readonly y: number; readonly kind: PreviewShotKind; readonly isHyperSabot: boolean }[] {
  const sim = new PatternSim(cfg).advance(ticks);
  return sim.shots.map((s) => ({ x: s.x, y: s.y, kind: s.kind, isHyperSabot: s.isHyperSabot }));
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
