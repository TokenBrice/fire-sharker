// Fire Sharker v0.9 — pure, deterministic 6-weapon 6-level pattern mini-emitter for `ShotPatternPreview`.
//
// Reads the REAL `WEAPONS` table and reuses the sim's integer angle LUTs + `fanOffset`, so the preview geometry
// matches the shipped emitters (authentic full-fan patterns, zero FOCUS narrowing). Overhauls are not modelled:
// the Flight Deck previews bare weapon tiers, and the Refit Bay shows cards.
//   - wpn_spread  : Flattened full-fan ballistic storm (equal power across every lane; point-blank bosses for full-fan burst)
//   - wpn_flame   : Gunmetal-Brass Breach Flak Cannon with strict per-tier hard flak wall (150 -> 180 px, 42%–50% cap)
//   - wpn_beam    : Monumental hollow-rail Emerald Prism Laser (6 -> 20 px core + flanking rails)
//   - wpn_seeker  : Volt Wing-Pods — weaving plane + hull twin cannon + 1..4 trailing counter-swiveling wing-pods (zero homing)
//   - wpn_flamer  : 1989 Fire Shark Flamer (static 0° center core + continuous back-and-forth triangle-wave flanks)
//   - wpn_chakram : Kinetic Chakram — spinning Electric Cobalt-Steel piercing boomerang discs with apex hover & catch return
//
// Zero DOM, zero React — unit-tested for reach & kinematic parity across all 6 weapons & 6 levels.
import { getWeaponTier, type ProjectileEmitterDef, type WeaponId, type WeaponLevel, type WeaponTierDef } from '@content/types';
import { WEAPONS } from '@content/weapons';
import {
  BPS_ONE,
  CHAKRAM_CATCH_RADIUS_FX,
  CHAKRAM_CATCH_SURGE_TICKS,
  CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS,
  CHAKRAM_TEMPO_DECAY_STEP_TICKS,
  CHAKRAM_TEMPO_MAX_STACKS,
  CHAKRAM_TEMPO_SPEED_PER_STACK_BPS,
  FX_SCALE,
  MAX_WEAPON_LEVEL,
  MAX_WING_PODS,
  PLAYFIELD_H_FX,
  PLAYFIELD_H_PX,
  PLAYFIELD_W_PX,
  SHARK_FIRE_MAX_EDGE_FX,
} from '@sim/constants';
import { ANGLE_UP, divTrunc, fanOffset, fxCos, fxMul, fxSin } from '@sim/math/fixed';

export type PreviewLevel = WeaponLevel;
export const PREVIEW_LEVELS: readonly PreviewLevel[] = [1, 2, 3, 4, 5, 6];

/** Preview viewport: 1/3 of the 270×360 playfield → 90×120 logical px (drawn at integer 2×). */
export const PREVIEW_DIV = 3;
/** Half-width of a beam core in preview px, from the shot's real hit radius. */
export const beamCoreHalfWidth = (radiusPx: number): number => Math.max(1, Math.round(radiusPx / PREVIEW_DIV));
/** Outbound flight of a disc: whole steps plus one clipped step, so it reaches its exact range (sim `initChakramOutbound`). */
function chakramOutbound(rangeFx: number, speedFx: number): { readonly ticks: number; readonly remPx: number } {
  const speed = Math.max(1, speedFx);
  const full = Math.trunc(rangeFx / speed);
  const remFx = rangeFx - full * speed;
  return { ticks: Math.max(1, remFx > 0 ? full + 1 : full), remPx: remFx / FX_SCALE };
}
export const PREVIEW_W = PLAYFIELD_W_PX / PREVIEW_DIV;
export const PREVIEW_H = PLAYFIELD_H_PX / PREVIEW_DIV;

/** Player muzzle position in playfield px (bottom-centre, typical low hold). */
export const PREVIEW_PLAYER_X = PLAYFIELD_W_PX / 2;
export const PREVIEW_PLAYER_Y = 330;
/** Dummy target row (playfield px) — inside standard weapons' reach (`wpn_flame` uses its own 150–180 px wall row). */
export const PREVIEW_TARGET_Y = 108;
export const PREVIEW_TARGET_XS: readonly number[] = [51, 93, 135, 177, 219];
export const PREVIEW_TARGET_R = 9;

/** Hull twin cannon horizontal offset for Volt Wing-Pods (±6 px, matching sim `HULL_TWIN_OFFSET_X_FX`). */
export const WASP_HULL_TWIN_OFFSET_PX = 6;
/** Volt Wing-Pods counter-swivel ceiling (±25° = ±72 Angle1024). */
export const WASP_BASE_SWIVEL_ANG = 72;
const CHAKRAM_RETURN_SPEED_PX = 8.5;
const CHAKRAM_CATCH_RADIUS_PX = CHAKRAM_CATCH_RADIUS_FX / FX_SCALE;
const CHAKRAM_TRAIL_MAX = 7;
const ANGLE_MASK = 1023;

const clampLevel = (level: number): PreviewLevel =>
  level <= 1 ? 1 : level >= MAX_WEAPON_LEVEL ? MAX_WEAPON_LEVEL : (Math.floor(level) as PreviewLevel);

// ─────────────────────────────────────────────────────────────────────────────
// Exact deterministic 1989 Fire Shark Flamer triangle-wave sweep kinematics
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pure integer constant-speed triangle-wave sweep offset from `ANGLE_UP` (zero resets).
 * Matches `computeFlamerSweepOffsetAng` in `src/sim/systems/weapons/shared.ts` 1:1 for a bare tier.
 */
export function computeFlamerSweepOffsetAng(tier: WeaponTierDef, emitter: ProjectileEmitterDef, flamerTick: number): number {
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
// Reach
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
 * For `wpn_flame`, stepping Lv 1..6 extends the hard flak wall from `150 px → 180 px` (42%–50%, never stretched by Focus).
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

// ─────────────────────────────────────────────────────────────────────────────
// Looping mini-emitter
// ─────────────────────────────────────────────────────────────────────────────

export type PreviewShotKind =
  | 'spread_spear'
  | 'spread_chevron'
  | 'spread_crescent'
  | 'flame'
  | 'beam'
  | 'seeker_hull'
  | 'seeker_pod'
  | 'flamer_core'
  | 'flamer_sweep'
  | 'chakram_disc';

export interface PreviewPod {
  readonly x: number;
  readonly y: number;
  readonly aimAng: number;
}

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
  /** Emitter shotClass (spread 1=spear/2=chevron/3=crescent, beam 1=core/2=rail/3=wing, chakram <=1=core). */
  readonly shotClass: number;
  /** Fire Shark Flamer tendril index (0..5) or wing-pod index, or -1 for other weapons. */
  readonly tendrilIdx: number;
  /** Fire Shark Flamer sweep side (-1 = port, 0 = static 0° center, +1 = starboard). */
  readonly sweepSide: -1 | 0 | 1;
  pierce: number;
  /** Recent chakram positions for the slipstream trail. */
  readonly trail: TrailPoint[];
  readonly hit: Set<number>;
  /** Boomerang phase for `wpn_chakram` (`0` outbound → `1` apex hover → `2` return). */
  returnPhase: 0 | 1 | 2;
  /** Phase timer for `wpn_chakram` (outbound apex ticks → hover ticks → return ticks). */
  apexTicks: number;
  /** Chakram: length of the final outbound step when range is not a whole number of steps (`0` = full step). */
  readonly outboundRemPx: number;
}

export type PreviewSparkKind =
  | 'hit'
  | 'flamer_boil'
  /** Iron Bastion (`wpn_flame`) hard-wall flak airburst detonation ring at 150–180 px. */
  | 'flak_wall'
  /** Kinetic Chakram catch glint at the ship. */
  | 'catch_glint';

export interface PreviewSpark {
  readonly x: number;
  readonly y: number;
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
  /** Optional starting sweep tick for `wpn_flamer` so tier rebuilds preserve continuous triangle-wave phase. */
  readonly initialFlamerTick?: number;
}

/**
 * Compute the `initialFlamerTick` needed so advancing a fresh `wpn_flamer` `PatternSim` by `prewarmTicks` lands on
 * `targetFlamerTick`. Every Flamer tier shares one sweep period, so the phase carries across tier changes as is.
 */
export function flamerInitialTickForPrewarm(level: number, targetFlamerTick: number, prewarmTicks: number): number {
  const cooldown = Math.max(1, getWeaponTier(WEAPONS.wpn_flamer, clampLevel(level)).cooldownTicks);
  const volleys = Math.ceil(Math.max(0, prewarmTicks) / cooldown);
  return targetFlamerTick - volleys * cooldown;
}

export const SPARK_LIFE = 10;
const OFFSCREEN_PAD = 12;

/** Vertical pod trail lag compressed to 6 px (sim uses 12 px) so all 4 pods stay above the 360 px preview edge at PREVIEW_PLAYER_Y = 330. */
const WASP_PREVIEW_POD_LAG_PX = 6;
const WASP_WEAVE_AMP_PX = 28;
const CHAKRAM_WEAVE_AMP_PX = 20;
const CHAKRAM_WEAVE_ANG_STEP = 10;
const CHAKRAM_WEAVE_MAX_STEP_PX = 3.5;
/** Ceiling that forces the apex (matches sim `CHAKRAM_APEX_TOP_Y_FX = 3_072`). */
const CHAKRAM_APEX_TOP_Y_PX = 12;
/** Base apex hover pause (matches sim `CHAKRAM_DEFAULT_HOVER_TICKS = 3`). */
const CHAKRAM_DEFAULT_HOVER_TICKS = 3;
/** Earliest return tick eligible for a pilot catch (matches sim `CHAKRAM_MIN_RETURN_CATCH_TICKS = 3`). */
const CHAKRAM_MIN_RETURN_CATCH_TICKS = 3;
const CHAKRAM_TEMPO_GAIN_COOLDOWN_TICKS = 10;
const CHAKRAM_TEMPO_MISS_COOLDOWN_TICKS = 10;
const CHAKRAM_MISS_CATCH_GRACE_TICKS = 18;

export class PatternSim {
  readonly weaponId: WeaponId;
  readonly level: PreviewLevel;
  readonly reach: WeaponReach;
  /** Per-tier hard range wall in px (`0` = no hard wall; `wpn_flame` grows 150 -> 180 px, 42%–50% max). */
  readonly hardRangeCapPx: number;
  readonly shots: PreviewShot[] = [];
  readonly sparks: PreviewSpark[] = [];
  readonly targets: PreviewTarget[];
  /** Active Volt Wing-Pods (`1..4`, populated for `wpn_seeker`). */
  readonly pods: PreviewPod[] = [];
  /** Current preview plane position (weaves for `wpn_seeker` & `wpn_chakram`, stationary for others). */
  playerX = PREVIEW_PLAYER_X;
  readonly playerY = PREVIEW_PLAYER_Y;
  /** Live Kinetic Tempo stacks (`0..5`, `wpn_chakram`). */
  tempoStacks = 0;
  tick = 0;
  private _flamerTick = 0;
  private fireTimer = 0;
  private cadenceAccumBps = 0;
  private tempoHoldTicks = 0;
  private lastTempoGainPlusOne = 0;
  private lastTempoMissPlusOne = 0;
  private lastCatchAnyPlusOne = 0;
  private readonly tier: WeaponTierDef;
  private readonly cooldown: number;

  /** Current monotonic Fire Shark Flamer sweep tick (advances by `cooldown` per volley). */
  get flamerTick(): number {
    return this._flamerTick;
  }

  constructor(cfg: PatternSimConfig) {
    this.weaponId = cfg.weaponId;
    this.level = clampLevel(cfg.level);
    const def = WEAPONS[cfg.weaponId];
    this.tier = getWeaponTier(def, this.level);
    this.cooldown = Math.max(1, this.tier.cooldownTicks);
    if (cfg.weaponId === 'wpn_flamer') this._flamerTick = cfg.initialFlamerTick ?? 0;
    const tierCapFx = this.tier.hardRangeCapFx ?? def.hardRangeCapFx ?? 0;
    this.hardRangeCapPx = tierCapFx > 0 ? Math.round(tierCapFx / FX_SCALE) : 0;
    this.reach = weaponReach(cfg.weaponId, this.level);
    const targetY =
      cfg.weaponId === 'wpn_flame' && this.hardRangeCapPx > 0
        ? Math.max(PREVIEW_TARGET_Y, Math.min(PREVIEW_PLAYER_Y - 40, PREVIEW_PLAYER_Y - Math.max(40, this.hardRangeCapPx - 25)))
        : PREVIEW_TARGET_Y;
    this.targets = PREVIEW_TARGET_XS.map((x) => ({ x, y: targetY, flash: 0, burn: 0 }));
    this.syncPlaneAndPods(0);
  }

  /** Update weaving plane position and `1..4` trailing Volt Wing-Pods for `t`. */
  private syncPlaneAndPods(t: number): void {
    if (this.weaponId === 'wpn_seeker') {
      const weaveX = (tick: number): number => PREVIEW_PLAYER_X + (fxSin((tick * 8) & ANGLE_MASK) * WASP_WEAVE_AMP_PX) / FX_SCALE;
      this.playerX = weaveX(t);
      const steer = fxCos((t * 8) & ANGLE_MASK) / FX_SCALE;
      const aimAng = (ANGLE_UP - Math.round(steer * WASP_BASE_SWIVEL_ANG)) & ANGLE_MASK;
      const podCount = Math.min(this.level, MAX_WING_PODS);
      this.pods.length = 0;
      for (let k = 1; k <= podCount; k++) {
        this.pods.push({ x: weaveX(Math.max(0, t - k * 7)), y: PREVIEW_PLAYER_Y + k * WASP_PREVIEW_POD_LAG_PX, aimAng });
      }
      return;
    }
    if (this.weaponId !== 'wpn_chakram' || t === 0) return;
    let wantX = PREVIEW_PLAYER_X + (fxSin((t * CHAKRAM_WEAVE_ANG_STEP) & ANGLE_MASK) * CHAKRAM_WEAVE_AMP_PX) / FX_SCALE;
    // Smoothly glide at capped ship speed toward the nearest descending returning core disc's projected catch X
    // so the preview demonstrates catching returning discs cleanly without altering disc ballistics.
    let bestDistY = Infinity;
    for (const s of this.shots) {
      if (s.returnPhase !== 2 || s.shotClass > 1 || s.vy <= 0.5) continue;
      const dy = this.playerY - s.y;
      if (dy < -4 || dy > 140) continue;
      if (dy < bestDistY) {
        bestDistY = dy;
        const projX = s.x + (s.vx * Math.max(0, dy)) / s.vy;
        wantX = Math.max(48, Math.min(PLAYFIELD_W_PX - 48, projX));
      }
    }
    this.playerX += Math.max(-CHAKRAM_WEAVE_MAX_STEP_PX, Math.min(CHAKRAM_WEAVE_MAX_STEP_PX, wantX - this.playerX));
  }

  /** Volley cooldown; live Kinetic Tempo stacks shorten it, carrying the bps remainder across volleys like the sim. */
  private effectiveCooldown(): number {
    if (this.tempoStacks <= 0) {
      this.cadenceAccumBps = 0;
      return this.cooldown;
    }
    const bonusBps = this.tempoStacks * CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS;
    const accum = this.cadenceAccumBps + divTrunc(this.cooldown * bonusBps * BPS_ONE, BPS_ONE + bonusBps);
    const wholeSaved = divTrunc(accum, BPS_ONE);
    this.cadenceAccumBps = accum - wholeSaved * BPS_ONE;
    return Math.max(1, this.cooldown - wholeSaved);
  }

  /** Advance one 60 Hz tick. */
  step(): void {
    this.syncPlaneAndPods(this.tick);
    if (this.fireTimer <= 0) {
      this.fire();
      this.fireTimer = this.effectiveCooldown();
    }
    this.fireTimer--;
    this.tick++;

    if (this.tempoStacks > 0) {
      this.tempoHoldTicks--;
      if (this.tempoHoldTicks <= 0) {
        this.tempoStacks--;
        this.tempoHoldTicks = this.tempoStacks > 0 ? CHAKRAM_TEMPO_DECAY_STEP_TICKS : 0;
      }
    }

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
      if (s.kind === 'chakram_disc' ? this.stepChakramShot(s) : this.stepStraightShot(s)) this.shots.splice(i, 1);
    }
  }

  /** Fly one non-chakram shot; true when it is spent. */
  private stepStraightShot(s: PreviewShot): boolean {
    s.x += s.vx;
    s.y += s.vy;
    s.age++;
    let rangeEnd = s.age > s.maxAge;
    if (this.hardRangeCapPx > 0 && PREVIEW_PLAYER_Y - s.y >= this.hardRangeCapPx) {
      s.y = PREVIEW_PLAYER_Y - this.hardRangeCapPx;
      rangeEnd = true;
    }
    if (rangeEnd) {
      // Iron Bastion shells detonate into flak airbursts at the 150–180 px wall.
      if (s.kind === 'flame') this.sparks.push({ x: s.x, y: s.y, age: 0, kind: 'flak_wall' });
      return true;
    }
    if (s.y < -OFFSCREEN_PAD || s.x < -OFFSCREEN_PAD || s.x > PLAYFIELD_W_PX + OFFSCREEN_PAD) return true;
    return this.collide(s);
  }

  /** Two-phase Kinetic Chakram boomerang kinematics (`0` outbound → `1` apex hover → `2` return & catch); true when gone. */
  private stepChakramShot(s: PreviewShot): boolean {
    s.trail.push({ x: s.x, y: s.y });
    if (s.trail.length > CHAKRAM_TRAIL_MAX) s.trail.shift();
    s.age++;

    if (s.returnPhase === 0) {
      const step = s.outboundRemPx > 0 && s.age >= s.apexTicks ? s.outboundRemPx / Math.max(1e-6, Math.hypot(s.vx, s.vy)) : 1;
      s.x += s.vx * step;
      s.y += s.vy * step;
      this.collide(s);
      if (s.age >= s.apexTicks || s.y <= CHAKRAM_APEX_TOP_Y_PX) {
        s.returnPhase = 1;
        s.vx = 0;
        s.vy = 0;
        s.apexTicks = CHAKRAM_DEFAULT_HOVER_TICKS;
      }
      return false;
    }

    if (s.returnPhase === 1) {
      s.apexTicks--;
      if (s.apexTicks <= 0) {
        s.returnPhase = 2;
        s.apexTicks = 0;
        s.hit.clear();
        // Pure ballistic return aimed at the pilot's apex spot (sim `computeReturnSpeedFx`, zero steering).
        const ang = Math.atan2(this.playerY - s.y, this.playerX - s.x);
        s.vx = Math.cos(ang) * CHAKRAM_RETURN_SPEED_PX;
        s.vy = Math.sin(ang) * CHAKRAM_RETURN_SPEED_PX;
      }
      return false;
    }

    s.apexTicks++;
    s.x += s.vx;
    s.y += s.vy;
    this.collide(s);

    if (s.apexTicks >= CHAKRAM_MIN_RETURN_CATCH_TICKS) {
      const dx = s.x - this.playerX;
      const dy = s.y - this.playerY;
      if (dx * dx + dy * dy <= CHAKRAM_CATCH_RADIUS_PX * CHAKRAM_CATCH_RADIUS_PX) {
        this.sparks.push({ x: this.playerX, y: this.playerY, age: 0, kind: 'catch_glint' });
        if (s.shotClass <= 1) this.gainTempo();
        return true;
      }
    }

    if (s.y > PLAYFIELD_H_PX + 8 || s.x < -8 || s.x > PLAYFIELD_W_PX + 8) {
      if (s.shotClass <= 1) this.missTempo();
      return true;
    }
    return s.age > s.maxAge;
  }

  /** A caught core disc refreshes the Kinetic Tempo hold and adds a stack (10t gain rate limit). */
  private gainTempo(): void {
    this.tempoHoldTicks = CHAKRAM_CATCH_SURGE_TICKS;
    this.lastCatchAnyPlusOne = this.tick + 1;
    if (this.lastTempoGainPlusOne > 0 && this.tick - (this.lastTempoGainPlusOne - 1) < CHAKRAM_TEMPO_GAIN_COOLDOWN_TICKS) return;
    this.lastTempoGainPlusOne = this.tick + 1;
    this.tempoStacks = Math.min(CHAKRAM_TEMPO_MAX_STACKS, this.tempoStacks + 1);
  }

  /** A missed returning core disc drops one Kinetic Tempo stack (10t miss rate limit; 18t grace after a catch). */
  private missTempo(): void {
    if (this.tempoStacks <= 0) return;
    if (this.lastCatchAnyPlusOne > 0 && this.tick - (this.lastCatchAnyPlusOne - 1) < CHAKRAM_MISS_CATCH_GRACE_TICKS) return;
    if (this.lastTempoMissPlusOne > 0 && this.tick - (this.lastTempoMissPlusOne - 1) < CHAKRAM_TEMPO_MISS_COOLDOWN_TICKS) return;
    this.lastTempoMissPlusOne = this.tick + 1;
    this.tempoStacks--;
    if (this.tempoStacks === 0) this.tempoHoldTicks = 0;
  }

  /** Run `n` ticks. */
  advance(n: number): this {
    for (let i = 0; i < n; i++) this.step();
    return this;
  }

  private fire(): void {
    const capFx = this.hardRangeCapPx * FX_SCALE;
    // Outbound Chakram throws accelerate with live Kinetic Tempo stacks.
    const speedBps = BPS_ONE + this.tempoStacks * CHAKRAM_TEMPO_SPEED_PER_STACK_BPS;

    this.tier.emitters.forEach((e, lane) => {
      const speedFx = speedBps === BPS_ONE ? e.speedFx : divTrunc(e.speedFx * speedBps, BPS_ONE);
      const stepFx = Math.max(1, speedFx);
      let maxAge = Math.max(1, capFx > 0 ? Math.ceil(Math.min(e.rangeFx, capFx) / stepFx) : Math.trunc(e.rangeFx / stepFx));
      const sweepSide: -1 | 0 | 1 = e.sweepSide ?? 0;
      const shotClass = e.shotClass ?? 0;
      let pierce = e.pierce;
      let apexTicks = 0;
      let outboundRemPx = 0;
      if (this.weaponId === 'wpn_chakram') {
        ({ ticks: apexTicks, remPx: outboundRemPx } = chakramOutbound(e.rangeFx, speedFx));
        maxAge = apexTicks + 140;
        pierce = 99;
      }

      for (let i = 0; i < e.count; i++) {
        let ang = (ANGLE_UP + fanOffset(e.spreadAng, e.count, i)) & ANGLE_MASK;
        let kind: PreviewShotKind;
        let tendrilIdx = -1;
        let x = this.playerX + (e.offsetXFx ?? 0) / FX_SCALE;
        let y = this.playerY - e.muzzleOffsetFx / FX_SCALE;

        switch (this.weaponId) {
          case 'wpn_spread':
            // Match sim & renderer shotClass mapping: 1 = Heavy Spear, 2 = Razor Chevron, 3 = Horizon Crescent.
            kind = shotClass === 1 ? 'spread_spear' : shotClass === 3 ? 'spread_crescent' : 'spread_chevron';
            break;
          case 'wpn_flame':
            kind = 'flame';
            break;
          case 'wpn_beam':
            kind = 'beam';
            break;
          case 'wpn_chakram':
            kind = 'chakram_disc';
            break;
          case 'wpn_seeker': {
            if (shotClass === 1) {
              ang = ANGLE_UP;
              kind = 'seeker_hull';
              if (e.count === 2) x = this.playerX + (i === 0 ? -WASP_HULL_TWIN_OFFSET_PX : WASP_HULL_TWIN_OFFSET_PX);
              break;
            }
            tendrilIdx = e.tendrilIdx ?? 0;
            const pod = this.pods[tendrilIdx];
            if (pod === undefined) continue;
            ang = pod.aimAng;
            kind = 'seeker_pod';
            x = pod.x;
            y = pod.y;
            if (e.count === 2) {
              const sign = i === 0 ? -1 : 1;
              x += (-fxSin(ang) * sign * 3) / FX_SCALE;
              y += (fxCos(ang) * sign * 3) / FX_SCALE;
            }
            break;
          }
          case 'wpn_flamer':
            // 1989 Fire Shark Flamer: static 0° center core + continuous back-and-forth side sweeps (zero resets!)
            tendrilIdx = e.tendrilIdx ?? lane;
            kind = sweepSide === 0 ? 'flamer_core' : 'flamer_sweep';
            ang = sweepSide === 0 ? ANGLE_UP : (ANGLE_UP + sweepSide * computeFlamerSweepOffsetAng(this.tier, e, this._flamerTick)) & ANGLE_MASK;
            break;
        }

        this.shots.push({
          x,
          y,
          vx: fxMul(fxCos(ang), speedFx) / FX_SCALE,
          vy: fxMul(fxSin(ang), speedFx) / FX_SCALE,
          speed: speedFx / FX_SCALE,
          age: 0,
          maxAge,
          radius: e.hitboxRadiusFx / FX_SCALE,
          kind,
          lane,
          shotClass,
          tendrilIdx,
          sweepSide,
          pierce,
          trail: [],
          hit: new Set<number>(),
          returnPhase: 0,
          apexTicks,
          outboundRemPx,
        });
      }
    });
    if (this.weaponId === 'wpn_flamer') this._flamerTick += this.cooldown;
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
      const flamer = this.weaponId === 'wpn_flamer';
      if (flamer) t.burn = 14;
      this.sparks.push({ x: s.x, y: t.y + PREVIEW_TARGET_R, age: 0, kind: flamer ? 'flamer_boil' : 'hit' });
      if (s.pierce <= 0) return true;
      s.pierce--;
    }
    return false;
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
    for (const s of sim.shots) top = Math.max(top, PREVIEW_PLAYER_Y - s.y);
  }
  return top;
}
