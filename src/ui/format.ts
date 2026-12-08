// Fire Sharker v0.2 — pure, DOM-free UI formatting helpers (unit-tested in tests/ui/arcadeUi.test.ts).
//
// Everything here maps integer sim/save units (ticks, bps, SubHp, gauge %) to short
// arcade-cabinet readouts. No React, no DOM, no sim mutation.
import { RENDER_H, RENDER_SCALE, RENDER_W, type DisplayScaleMode } from '@content/display';
import {
  PICKUP_PULL_MASK,
  getWeaponTier,
  type AirframeId,
  type LoadoutTag,
  type ModuleBehaviorDef,
  type ModuleDrawbackDef,
  type ModuleSlot,
  type ModuleTier,
  type RetrofitBehaviorDef,
  type RetrofitEffectDef,
  type SponsorId,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
export type { WeaponLevel } from '@content/types';
import { STRINGS_EN } from '@content/strings.en';
import { SQUADRON_RANK_STEP_AFTER_6, rankFromXp, xpThresholdForRank } from '@content/unlockRules';
import { WEAPONS } from '@content/weapons';
import type { PilotStatus } from '@sim/state/world';
import {
  BPS_ONE,
  MAX_WEAPON_LEVEL,
  OVERCHARGE_SURPLUS_P_INTERVAL,
  TICK_HZ,
  pIconsRequiredForNextTier,
  substepBonusBps,
} from '@sim/constants';
export { pIconsRequiredForNextTier, substepBonusBps };

/** Short cabinet labels (the string table carries the long marketing names). */
export const WEAPON_SHORT: Readonly<Record<WeaponId, string>> = {
  wpn_spread: 'SPREAD',
  wpn_flame: 'SHARK TORCH',
  wpn_beam: 'BEAM',
  wpn_seeker: 'SEEKER',
  wpn_flamer: 'FLAMER',
};

/** Weapon identity colour token (matches the 5-path CVD-verified in-playfield shot hue families). */
export const WEAPON_HUE: Readonly<Record<WeaponId, 'cyan' | 'cobalt' | 'emerald' | 'lime' | 'crimson'>> = {
  wpn_spread: 'cyan',
  wpn_flame: 'cobalt',
  wpn_beam: 'emerald',
  wpn_seeker: 'lime',
  wpn_flamer: 'crimson',
};

export const WEAPON_ORDER: readonly WeaponId[] = [
  'wpn_spread',
  'wpn_flame',
  'wpn_beam',
  'wpn_seeker',
  'wpn_flamer',
];

export const SPONSOR_TONE: Readonly<Record<SponsorId, 'amber' | 'cyan' | 'emerald' | 'cobalt' | 'violet'>> = {
  inferno: 'amber',
  volt: 'cyan',
  ballistics: 'amber',
  swarm: 'emerald',
  aegis: 'violet',
};

export const MODULE_SLOT_ORDER: readonly ModuleSlot[] = ['shield_core', 'wingman', 'ordnance', 'avionics'];

export const MODULE_SLOT_LABEL: Readonly<Record<ModuleSlot, string>> = {
  shield_core: 'SHIELD CORE',
  wingman: 'WINGMAN',
  ordnance: 'ORDNANCE',
  avionics: 'AVIONICS',
};

export const MODULE_TIER_ORDER: readonly ModuleTier[] = ['standard', 'military', 'prototype'];

export const MODULE_TIER_SHORT: Readonly<Record<ModuleTier, string>> = {
  standard: 'STD',
  military: 'MIL',
  prototype: 'PROTO',
};

/** Fragments spent at the Hangar Fragment Exchange to unlock one chosen Blueprint. */
export const FRAGMENT_EXCHANGE_COST = 3;

/** Bonus caps of the Vertical Power Budget (CORE_DESIGN §6.2). */
export const MAX_SHIELD_CHARGES_CAP = 2;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Integer percent 0..100 of `value / max` (0 when max ≤ 0). */
export function ratioPercent(value: number, max: number): number {
  if (max <= 0) return 0;
  return clamp(Math.floor((value * 100) / max), 0, 100);
}

/** `12_345` → `"00012345"` (arcade fixed-width score). */
export function formatScore(score: number, digits = 8): string {
  const s = String(Math.max(0, Math.floor(score)));
  return s.length >= digits ? s : '0'.repeat(digits - s.length) + s;
}

/** Thousands-separated integer (`12 345`) for currencies. */
export function formatCount(n: number): string {
  const s = String(Math.max(0, Math.floor(n)));
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Basis points multiplier → `"1.00×"` (always two decimals). */
export function formatMultiplier(bps: number): string {
  const hundredths = Math.floor((Math.max(0, bps) * 100) / BPS_ONE);
  return `${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, '0')}×`;
}

/** Basis points bonus → `"+25%"` (integer percent, signed). */
export function formatBpsPercent(bps: number, signed = true): string {
  const pct = Math.trunc(bps / 100);
  if (!signed) return `${pct}%`;
  return pct >= 0 ? `+${pct}%` : `−${Math.abs(pct)}%`;
}

/** Ticks → `"MM:SS.d"` (clear-time readout). */
export function formatClock(ticks: number): string {
  const t = Math.max(0, Math.floor(ticks));
  const tenths = Math.floor((t * 10) / TICK_HZ);
  const totalSec = Math.floor(tenths / 10);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${tenths % 10}`;
}

/** Ticks → `"MM:SS"` rounded up (countdowns never show 00:00 while time remains). */
export function formatCountdown(ticks: number): string {
  const sec = Math.ceil(Math.max(0, ticks) / TICK_HZ);
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}

/** Ticks → `"4.2s"` rounded up to the tenth. */
export function formatSeconds(ticks: number): string {
  const tenths = Math.ceil((Math.max(0, ticks) * 10) / TICK_HZ);
  return `${Math.floor(tenths / 10)}.${tenths % 10}s`;
}

/** 32-bit state hash → `"0x1A2B3C4D"`. */
export function formatHash(hash: number): string {
  return `0x${(hash >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

/** `[filled, filled, empty]` pip pattern, capped at `max`. */
export function pipStates(value: number, max: number): boolean[] {
  const n = Math.max(0, Math.floor(max));
  const v = clamp(Math.floor(value), 0, n);
  const out: boolean[] = [];
  for (let i = 0; i < n; i++) out.push(i < v);
  return out;
}

export type PilotStatusTone = 'ok' | 'warn' | 'danger' | 'off';

export function pilotStatusLabel(status: PilotStatus): { readonly label: string; readonly tone: PilotStatusTone } {
  switch (status) {
    case 'Alive':
      return { label: 'ACTIVE', tone: 'ok' };
    case 'PendingDeathbomb':
      return { label: 'DEATHBOMB!', tone: 'danger' };
    case 'DownedBeacon':
      return { label: 'DOWNED', tone: 'warn' };
    case 'SittingOut':
      return { label: 'SITTING OUT', tone: 'off' };
    case 'Eliminated':
      return { label: 'ELIMINATED', tone: 'off' };
  }
}

/** Pilots that cannot act during a Retrofit draft (auto-confirmed): downed, sitting out or eliminated. */
export function isPilotBenched(status: PilotStatus): boolean {
  return status === 'DownedBeacon' || status === 'SittingOut' || status === 'Eliminated';
}

/** Retrofit column badge for a benched pilot (`null` when the pilot drafts normally). */
export function retrofitBenchedLabel(status: PilotStatus): string | null {
  switch (status) {
    case 'DownedBeacon':
      return 'AUTO-CONFIRMED (DOWNED)';
    case 'SittingOut':
      return 'AUTO-CONFIRMED (SITTING OUT)';
    case 'Eliminated':
      return 'ELIMINATED';
    default:
      return null;
  }
}

export type BossOutcome = 'FULL DISMANTLE!' | 'DEFEATED' | 'RETREATED' | 'NOT ENGAGED';

export function bossOutcomeLabel(d: {
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly bossFullDismantled: boolean;
}): BossOutcome {
  if (d.bossFullDismantled) return 'FULL DISMANTLE!';
  if (d.bossDefeated) return 'DEFEATED';
  if (d.bossTimedOut) return 'RETREATED';
  return 'NOT ENGAGED';
}

const px = (fx: number): number => Math.round(fx / 256);

/** One-line tactical summary of a module tier behavior (all 12 v1.0 modules). */
export function describeModuleEffect(b: ModuleBehaviorDef): string {
  switch (b.kind) {
    case 'graze_siphon':
      return [
        `${formatBpsPercent(b.grazeBonusBps)} GRAZE CAP`,
        b.overflowFragBonusBps > 0 ? `${formatBpsPercent(b.overflowFragBonusBps)} OVERFLOW FRAGS` : null,
        b.grazeMomentumBonusBps > 0 ? `${formatBpsPercent(b.grazeMomentumBonusBps)} MOMENTUM` : null,
      ]
        .filter((x): x is string => x !== null)
        .join(' · ');
    case 'kill_surge':
      return [
        `${formatBpsPercent(b.killBonusBps)} KILL CAP`,
        b.medalBonusBps > 0 ? `${formatBpsPercent(b.medalBonusBps)} MEDAL CAP` : null,
        b.refreshesChainGrace ? 'CHAIN GRACE REFRESH' : null,
      ]
        .filter((x): x is string => x !== null)
        .join(' · ');
    case 'reinforced_cell':
      return [
        b.extraCharges > 0 ? `+${b.extraCharges} MAX CHARGE` : null,
        `${formatSeconds(b.shatterLockoutTicks)} LOCKOUT`,
        b.clearsOrdnance ? 'CLEARS ORDNANCE' : null,
        b.ramBoost ? 'RAM KNOCKBACK' : null,
      ]
        .filter((x): x is string => x !== null)
        .join(' · ');
    case 'point_defense':
      return `INTERCEPT ORDNANCE · ${px(b.rangeFx)}px · ${formatSeconds(b.cooldownTicks)} CD`;
    case 'flank_turrets':
      return [
        `${b.dartsPerPod * 2} FLANK DARTS · ${formatSeconds(b.cooldownTicks)} CD`,
        b.tracksAirborneRadiusFx > 0 ? `TRACKS AIR ${px(b.tracksAirborneRadiusFx)}px` : 'FIXED ±22.5°',
        '0 BOSS DMG',
      ].join(' · ');
    case 'micro_missile':
      return [
        `${b.missileCount} HOMING MISSILES · ${formatSeconds(b.cooldownTicks)} CD`,
        b.targetsGround ? 'AIR + GROUND' : 'AIR ONLY',
        '0 BOSS DMG',
      ].join(' · ');
    case 'salvage_emp':
      return [
        `CONVERT ${b.bulletCap} BULLETS`,
        `${b.salvagePerBullet} SALVAGE/EA`,
        b.ordnanceSalvage > 0 ? `+${b.ordnanceSalvage} ORDNANCE` : null,
      ]
        .filter((x): x is string => x !== null)
        .join(' · ');
    case 'napalm_barrage':
      return `${b.zoneCount} GROUND NAPALM ZONES · ${formatSeconds(b.durationTicks)} · 0 BOSS DMG`;
    case 'afterburner':
      return `${b.dashTicks}t DASH · ${(b.speedFx / 640).toFixed(1)}× · ${formatSeconds(b.cooldownTicks)} CD`;
    case 'power_retention':
      return [
        'RETAIN WEAPON TIER (1/ACT)',
        b.subProgressRetentionBps > 0 ? `+${formatBpsPercent(b.subProgressRetentionBps, false)} P PROGRESS` : null,
        b.dropsRecoveryShard ? '+1 RECOVERY SHARD' : null,
      ]
        .filter((x): x is string => x !== null)
        .join(' · ');
    case 'medal_tractor': {
      const pulls: string[] = [];
      if ((b.pullMask & PICKUP_PULL_MASK.MEDAL) !== 0) pulls.push('MEDALS');
      if ((b.pullMask & PICKUP_PULL_MASK.BOMB) !== 0) pulls.push('BOMBS');
      if ((b.pullMask & PICKUP_PULL_MASK.POWER) !== 0) pulls.push('POWER');
      return `TRACTOR ${px(b.radiusFx)}px · ${pulls.join(' + ')}`;
    }
    case 'drone_focus':
      return [
        `2× WINGMAN CADENCE · ${formatSeconds(b.durationTicks)} · ${formatSeconds(b.cooldownTicks)} CD`,
        b.locksFlankForward ? 'LOCKS FLANK FWD' : null,
        b.resetsWingmanCooldown ? 'RESETS WINGMAN CD' : null,
      ]
        .filter((x): x is string => x !== null)
        .join(' · ');
  }
}

/** Drawback badge text (Prototype tier only). */
export function describeDrawback(d: ModuleDrawbackDef): string {
  switch (d.kind) {
    case 'move_speed_bps':
      return `${formatBpsPercent(d.bps)} MOVE SPEED`;
    case 'capacitor_rate_bps':
      return `${formatBpsPercent(d.bps)} CAPACITOR RATE`;
    case 'graze_capacitor_bps':
      return `${formatBpsPercent(d.bps)} GRAZE CAPACITOR`;
    case 'bomb_boss_cap_bps':
      return `${formatBpsPercent(d.bps)} BOSS BOMB CAP`;
    case 'avionics_cooldown_ticks':
      return `+${formatSeconds(d.ticks)} AVIONICS CD`;
    case 'max_shield_charges':
      return `${d.delta >= 0 ? '+' : '−'}${Math.abs(d.delta)} MAX SHIELD`;
    case 'max_bombs':
      return `${d.delta >= 0 ? '+' : '−'}${Math.abs(d.delta)} MAX BOMBS`;
  }
}

/**
 * Crisp playfield scale for a `w × h` well: the largest integer multiple of the
 * 270×360 canvas that fits (pixel-perfect), falling back to a fractional fit only
 * when even 1× does not fit (tiny phone viewports).
 */
export function fitPlayfieldScale(w: number, h: number, baseW = 270, baseH = 360): number {
  if (w <= 0 || h <= 0) return 1;
  const fit = Math.min(w / baseW, h / baseH);
  return fit >= 1 ? Math.floor(fit) : Math.max(0.25, Math.floor(fit * 100) / 100);
}

/** ±3% integer snap tolerance for `sharp_fit` around exact multiples of 540×720. */
const SHARP_FIT_INTEGER_SNAP_TOLERANCE = 0.03;
const LOGICAL_BASE_W = RENDER_W / RENDER_SCALE; // 270
const LOGICAL_BASE_H = RENDER_H / RENDER_SCALE; // 360
/**
 * `auto` keeps the largest whole logical scale unless it leaves more than this share of the best
 * (fractional) fit unused, e.g. 2× in a 900 px well would waste 20%, so 900 px uses a 2.5× fill.
 */
export const AUTO_INTEGER_MAX_WASTE = 0.15;

export interface PlayfieldDisplayFit {
  /** CSS width of the playfield frame inside `.fs-well` (px). */
  readonly displayW: number;
  /** CSS height of the playfield frame inside `.fs-well` (px). */
  readonly displayH: number;
  /** Logical 270×360 scale factor (`displayW / 270`), exposed on `data-scale`. */
  readonly logicalScale: number;
  /** Physical output width in device pixels. */
  readonly outDevW: number;
  /** Physical output height in device pixels. */
  readonly outDevH: number;
  /** True when physical output is an exact `k×` multiple of `540×720`. */
  readonly isExactInteger: boolean;
}

/**
 * Unified playfield display sizing for `540×720` (`RENDER_W × RENDER_H`):
 *  - `'auto'` (default, IMPLEMENTATION_PLAN_V0.8 §4): counted in LOGICAL 270×360 pixels. Picks the largest
 *    integer `k` of device pixels per logical pixel that fits (720 → 2×, 1080 → 3×, 1440 → 4×, 2160 → 6×);
 *    if that leaves more than `AUTO_INTEGER_MAX_WASTE` of the best fit unused (900 → 2×, 20% unused), it
 *    falls back to the sharp fractional fill instead (900 → 2.5×, ~1008 → 2.8×).
 *  - `'sharp_fit'`: exact 3:4 fit filling `.fs-well`, snapping down within ±3% to exact integer
 *    multiples of `540×720` device pixels (e.g. `1280×800`'s 728 px well snaps to exact `540×720`).
 *  - `'integer'`: gated on device pixels (`Math.floor(wellW * dpr) >= 540 && Math.floor(wellH * dpr) >= 720`),
 *    picking the largest integer `k >= 1` of `540×720` device pixels, or falling back cleanly to 3:4 fit
 *    when the physical well is smaller than `540×720` device pixels.
 *  - Guards `dpr < 1` so `displayW` / `displayH` NEVER exceed `wellW` / `wellH`.
 */
export function fitPlayfieldDisplay(
  wellW: number,
  wellH: number,
  dpr: number,
  mode: DisplayScaleMode,
): PlayfieldDisplayFit {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  if (wellW <= 0 || wellH <= 0) {
    const outDevW = Math.round(RENDER_W * safeDpr);
    const outDevH = Math.round(RENDER_H * safeDpr);
    const isExactInteger =
      outDevW >= RENDER_W &&
      outDevH >= RENDER_H &&
      outDevW % RENDER_W === 0 &&
      outDevH % RENDER_H === 0 &&
      outDevW / RENDER_W === outDevH / RENDER_H;
    return {
      displayW: RENDER_W,
      displayH: RENDER_H,
      logicalScale: RENDER_SCALE,
      outDevW,
      outDevH,
      isExactInteger,
    };
  }

  const devWellW = Math.floor(wellW * safeDpr);
  const devWellH = Math.floor(wellH * safeDpr);
  const fitScale = Math.min(wellW / RENDER_W, wellH / RENDER_H);
  const fitCssW = RENDER_W * fitScale;
  const fitCssH = RENDER_H * fitScale;
  const devScale = fitScale * safeDpr;

  const makeInteger = (k: number): PlayfieldDisplayFit => {
    const outDevW = RENDER_W * k;
    const outDevH = RENDER_H * k;
    const displayW = Math.min(wellW, outDevW / safeDpr);
    const displayH = Math.min(wellH, outDevH / safeDpr);
    return {
      displayW,
      displayH,
      logicalScale: Math.round((displayW / LOGICAL_BASE_W) * 1000) / 1000,
      outDevW,
      outDevH,
      isExactInteger: true,
    };
  };

  const makeFit = (): PlayfieldDisplayFit => {
    let outDevW = Math.min(devWellW, Math.round(fitCssW * safeDpr));
    let outDevH = Math.min(devWellH, Math.round(fitCssH * safeDpr));
    let displayW: number;
    let displayH: number;
    if (outDevW >= 1 && outDevH >= 1) {
      displayW = Math.min(wellW, outDevW / safeDpr);
      displayH = Math.min(wellH, outDevH / safeDpr);
    } else {
      outDevW = Math.max(1, outDevW);
      outDevH = Math.max(1, outDevH);
      displayW = Math.min(wellW, fitCssW);
      displayH = Math.min(wellH, fitCssH);
    }
    const isExactInteger =
      outDevW >= RENDER_W &&
      outDevH >= RENDER_H &&
      outDevW % RENDER_W === 0 &&
      outDevH % RENDER_H === 0 &&
      outDevW / RENDER_W === outDevH / RENDER_H;
    return {
      displayW,
      displayH,
      logicalScale: Math.round((displayW / LOGICAL_BASE_W) * 1000) / 1000,
      outDevW,
      outDevH,
      isExactInteger,
    };
  };

  if (mode === 'auto') {
    const bestFit = Math.min(devWellW / LOGICAL_BASE_W, devWellH / LOGICAL_BASE_H);
    const k = Math.floor(bestFit);
    if (k >= 1 && 1 - k / bestFit <= AUTO_INTEGER_MAX_WASTE) {
      const outDevW = LOGICAL_BASE_W * k;
      const outDevH = LOGICAL_BASE_H * k;
      const displayW = Math.min(wellW, outDevW / safeDpr);
      const displayH = Math.min(wellH, outDevH / safeDpr);
      return {
        displayW,
        displayH,
        logicalScale: Math.round((displayW / LOGICAL_BASE_W) * 1000) / 1000,
        outDevW,
        outDevH,
        isExactInteger: k % RENDER_SCALE === 0,
      };
    }
    return makeFit();
  }

  if (mode === 'integer') {
    if (devWellW >= RENDER_W && devWellH >= RENDER_H) {
      const k = Math.max(1, Math.floor(Math.min(devWellW / RENDER_W, devWellH / RENDER_H)));
      return makeInteger(k);
    }
    return makeFit();
  }

  // 'sharp_fit': snap to exact integer multiple of 540×720 if within ±3% (never exceeding well bounds).
  const k = Math.floor(Math.min(devWellW / RENDER_W, devWellH / RENDER_H));
  if (k >= 1 && (devScale - k) / devScale <= SHARP_FIT_INTEGER_SNAP_TOLERANCE) {
    return makeInteger(k);
  }

  return makeFit();
}

// ─────────────────────────────────────────────────────────────────────────────
// v0.2 weapon level escalation (HUD delta badge, title cards, next-level hint)
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// v0.6 Precision Dodge controls & 5-weapon / airframe tactical copy
// ─────────────────────────────────────────────────────────────────────────────

/** Canonical v0.6 Precision Dodge control label & descriptor (50% dodge speed + hitbox overlay, zero weapon narrowing). */
export const PRECISION_DODGE_LABEL = 'PRECISION DODGE';
export const PRECISION_DODGE_KEYS = 'SHIFT · LB / LT / RB';
export const PRECISION_DODGE_DESC = '50% dodge speed + hitbox overlay (zero weapon narrowing).';

/** Canonical v0.6 combat control labels (replaces legacy weapon-narrowing FOCUS label). */
export const COMBAT_CONTROL_LABELS = {
  move: 'MOVE',
  shot: 'SHOT',
  bomb: 'BOMB',
  dodge: PRECISION_DODGE_LABEL,
  avionics: 'AVIONICS',
  autofire: 'AUTOFIRE',
  pause: 'PAUSE',
} as const;

/** Plain-English archetype tagline per weapon (Flight Deck launch cards). */
export const WEAPON_TAGLINE: Readonly<Record<WeaponId, string>> = {
  wpn_spread: 'EQUAL-POWER FULL-FAN STORM · POINT-BLANK BURST',
  wpn_flame: 'SHORT-RANGE COBALT TORCH · CLOSE ARMOR MELT',
  wpn_beam: 'LONG-RANGE PIERCING RAIL-CANNON · ZERO FALLOFF',
  wpn_seeker: 'AUTO-SWARM HOMING BARRAGE · NO BOMB BAY',
  wpn_flamer: '1989 SWEEPING FLAME TENDRILS · TWIN STATIC CORES',
};

/** Detailed v0.6 tactical weapon blurbs (Hangar Inspector — zero FOCUS weapon-narrowing copy). */
export const WEAPON_BLURB: Readonly<Record<WeaponId, string>> = {
  wpn_spread:
    'Flattened full-fan ballistic storm (3–17 shots, Lv 1–6) with equal power across every lane. Point-blank bosses to land the full fan for devastating burst.',
  wpn_flame:
    'Short-range cobalt plasma torch growing 170–260 px (1–9 nozzles, innate pierce) with 25% close-range armor melt inside 96 px.',
  wpn_beam:
    'Long-range piercing emerald rail-cannon (1–5 lanes, infinite non-boss core pierce, 0% falloff) for unmatched single-target precision at any distance.',
  wpn_seeker:
    'Auto-swarm homing barrage (2–16 missiles/salvo with Twin Heavy Cruise Seekers and 8-tick outward launch arc). Hard tradeoff: NO BOMB BAY (0/0 bombs; bomb pickups convert to Score, Salvage & Shield charge).',
  wpn_flamer:
    'Authentic 1989 sweeping flame tendrils with twin static cores (1–6 streams across a continuous 120° counter-sweep) and boiling fireball crowns.',
};

/** Hard-tradeoff weapon badge surfaced on Flight Deck & Hangar weapon cards. */
export const WEAPON_TRADEOFF_BADGE: Partial<Readonly<Record<WeaponId, string>>> = {
  wpn_seeker: 'NO BOMBS · AUTO-SWARM',
};

/** Detailed v0.6 airframe blurbs (aligned with Precision Dodge & tight v0.6 bomb caps). */
export const AIRFRAME_BLURB: Readonly<Record<AirframeId, string>> = {
  chassis_balanced:
    'Starter chassis. Balanced flight and precision dodge speed, 1 starting / 2 max bombs, 1 shield charge.',
  chassis_interceptor:
    'Fastest chassis. +15% gauge charge rate, nimble dodge speed, 1 starting / 2 max bombs.',
  chassis_gunship:
    'Heavy gunship. 2 starting / 3 max bombs (up to 3/4 with Expanded Ordnance Bay). Built for bomb-centric sorties.',
  chassis_phantom:
    'Agile prototype with an expanded +6 px graze sensor and 1 starting / 2 max bombs. Hard 1-shield / gauge cap applies.',
};

const PATTERN_UNIT: Readonly<Record<WeaponId, string>> = {
  wpn_spread: 'WAY',
  wpn_flame: 'NOZZLE',
  wpn_beam: 'LANE',
  wpn_seeker: 'POD',
  wpn_flamer: 'STREAM',
};

const clampLevel = (level: number): WeaponLevel =>
  level <= 1 ? 1 : level >= MAX_WEAPON_LEVEL ? MAX_WEAPON_LEVEL : (Math.floor(level) as WeaponLevel);

/** Number of projectile streams fired per volley at `level`. */
export function weaponStreamCount(id: WeaponId, level: number): number {
  const tier = getWeaponTier(WEAPONS[id], clampLevel(level));
  let n = 0;
  for (const e of tier.emitters) n += e.count;
  return n;
}

/** `"5-WAY"` / `"4-PLUME"` / `"5-LANE"` geometry label. */
export function weaponPatternLabel(id: WeaponId, level: number): string {
  return `${weaponStreamCount(id, level)}-${PATTERN_UNIT[id]}`;
}

/** Total emitted DPS (HP/s, no falloff) at `level`: Σ(damageSub × count) × 60 / cooldown / 100. */
export function weaponEmittedDps(id: WeaponId, level: number): number {
  const tier = getWeaponTier(WEAPONS[id], clampLevel(level));
  let sub = 0;
  for (const e of tier.emitters) sub += e.damageSub * e.count;
  return (sub * TICK_HZ) / Math.max(1, tier.cooldownTicks) / 100;
}

export interface WeaponLevelDelta {
  readonly weaponId: WeaponId;
  readonly from: WeaponLevel;
  readonly to: WeaponLevel;
  readonly pattern: string;
  /** Signed integer percent change in emitted DPS. */
  readonly dmgPct: number;
  readonly isMax: boolean;
  /** `"LV1→2 · 5-WAY · +62%"` (compact: never wraps an orphan "DMG" onto a second HUD line) */
  readonly text: string;
}

/** Crisp level-up delta computed from the live `WEAPONS` tables (pure). */
export function weaponLevelDelta(id: WeaponId, from: number, to: number): WeaponLevelDelta {
  const f = clampLevel(from);
  const t = clampLevel(to);
  const a = weaponEmittedDps(id, f);
  const b = weaponEmittedDps(id, t);
  const dmgPct = a > 0 ? Math.round(((b - a) * 100) / a) : 0;
  const pattern = weaponPatternLabel(id, t);
  const sign = dmgPct >= 0 ? '+' : '−';
  return {
    weaponId: id,
    from: f,
    to: t,
    pattern,
    dmgPct,
    isMax: t === MAX_WEAPON_LEVEL,
    text: `LV${f}→${t} · ${pattern} · ${sign}${Math.abs(dmgPct)}%`,
  };
}

/** P icons still needed to reach the next level (0 at MAX). */
export function pIconsRemaining(level: number, pProgress: number, maxLevel: WeaponLevel = MAX_WEAPON_LEVEL): number {
  const need = pIconsRequiredForNextTier(clampLevel(level), maxLevel);
  return Math.max(0, need - Math.max(0, Math.floor(pProgress)));
}

/** Anticipatory HUD hint: `"NEXT: 5-WAY · 1 P"` (`null` at MAX). */
export function nextLevelHint(
  id: WeaponId,
  level: number,
  pProgress: number,
  maxLevel: WeaponLevel = MAX_WEAPON_LEVEL,
): string | null {
  const lv = clampLevel(level);
  if (lv >= maxLevel) return null;
  return `NEXT: ${weaponPatternLabel(id, lv + 1)} · ${pIconsRemaining(lv, pProgress, maxLevel)} P`;
}

/** Active sub-step overdrive bonus in bps using the canonical proportional zero-dead-pip sim formula. */
export function overdriveBps(level: number, pProgress: number, maxLevel: WeaponLevel = MAX_WEAPON_LEVEL): number {
  const lv = clampLevel(level);
  if (lv >= maxLevel) return 0;
  return substepBonusBps(Math.max(0, Math.floor(pProgress)), lv, maxLevel);
}

/** Compact overdrive percentage readout (e.g. `500` → `"+5%"`, `333` → `"+3.3%"`, `250` → `"+2.5%"`). */
export function formatOverdrivePercent(bps: number): string {
  const safe = Math.max(0, Math.floor(bps));
  if (safe % 100 === 0) return `+${safe / 100}%`;
  const tenths = Math.round(safe / 10);
  if (tenths % 10 === 0) return `+${tenths / 10}%`;
  return `+${(tenths / 10).toFixed(1)}%`;
}

/** Compact Lv 6 Pom Overcharge label (`"POM 2/3"`). */
export function pomOverchargeLabel(surplusPCount: number, target = OVERCHARGE_SURPLUS_P_INTERVAL): string {
  const safeTarget = Math.max(1, Math.floor(target));
  const clamped = Math.max(0, Math.min(safeTarget, Math.floor(surplusPCount)));
  return `POM ${clamped}/${safeTarget}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Retrofit draft copy
// ─────────────────────────────────────────────────────────────────────────────

export type RetrofitCategory = 'offense' | 'defense' | 'utility';

export function retrofitCategory(effect: RetrofitEffectDef): RetrofitCategory {
  switch (effect.kind) {
    case 'armor_break':
    case 'weapon_bonus':
    case 'bomb_shrapnel':
    case 'swap_shockwave':
      return 'offense';
    case 'graze_overcharge':
    case 'graze_radar':
      return 'defense';
    case 'pickup_magnet':
    case 'swap_quickdraw':
    case 'wingman_sync':
      return 'utility';
  }
}

/** Clear numeric one-liner for a retrofit card (prefers v1.0 `behavior` over zeroed fallback `effect`). */
export function describeRetrofitEffect(effect: RetrofitEffectDef, behavior?: RetrofitBehaviorDef): string {
  if (behavior !== undefined) {
    switch (behavior.kind) {
      case 'napalm_linger':
        return `+${(behavior.extraDurationTicks / TICK_HZ).toFixed(1)}s NAPALM DURATION`;
      case 'backdraft_shrapnel':
        return `${behavior.count} BURST SHRAPNEL · ${Math.round(behavior.damageSub / 100)} DMG`;
      case 'flak_fuse':
        return `+${behavior.extraShards} FLAK SHARDS · ${formatBpsPercent(behavior.bonusDamageBps)} DMG`;
      case 'buckshot_point':
        return `${formatBpsPercent(behavior.closeDamageBps)} POINT-BLANK (≤${px(behavior.closeRangeFx)}px)`;
      case 'rail_overpierce':
        return `+${behavior.extraPierce} PIERCE TARGETS`;
      case 'arc_extra_hop':
        return `+${behavior.extraTargets} ARC HOP (NON-BOSS)`;
      case 'emp_overclock':
        return `+${behavior.extraSalvagePerBullet} SALVAGE / BULLET (CAP 50)`;
      case 'afterburner_wake':
        return `${px(behavior.radiusFx)}px FLAME WAKE · ${Math.round(behavior.dpsSub / 100)} DPS`;
      case 'dismantle_specialist':
        return `${formatBpsPercent(behavior.hardpointSalvageBps)} HARDPOINT SALVAGE`;
      case 'coop_tether':
        return `${(behavior.beaconTicks / TICK_HZ).toFixed(1)}s RESCUE BEACON`;
    }
  }
  switch (effect.kind) {
    case 'armor_break':
      return `${formatBpsPercent(effect.bps)} DMG VS ARMOR`;
    case 'pickup_magnet':
      return `${formatBpsPercent(effect.radiusBps)} PICKUP RADIUS`;
    case 'graze_overcharge':
      return `${formatBpsPercent(effect.gaugeBps)} GAUGE PER GRAZE`;
    case 'bomb_shrapnel':
      return `${effect.count} SHRAPNEL · ${formatBpsPercent(effect.damageBps, false)} DMG EACH`;
    case 'graze_radar':
      return `${formatBpsPercent(effect.radiusBps)} GRAZE RADIUS`;
    case 'weapon_bonus':
      return `${formatBpsPercent(effect.bps)} ${WEAPON_SHORT[effect.weaponId]} DMG`;
    case 'swap_shockwave':
      return `${px(effect.radiusFx)}px SWAP SHOCKWAVE · ${Math.round(effect.damageSub / 100)} DMG`;
    case 'swap_quickdraw':
      return `${formatBpsPercent(effect.rampDeltaBps)} SWAP TIME`;
    case 'wingman_sync':
      return `${formatBpsPercent(effect.bps)} WINGMAN POWER`;
  }
}

const TAG_LABEL: Readonly<Record<Exclude<LoadoutTag, WeaponId | `evol_${string}` | `chassis_${string}`>, string>> = {
  has_secondary: 'Secondary Weapon',
  has_shield_core: 'Shield Core',
  has_wingman: 'Wingman Module',
  has_ordnance_mod: 'Ordnance Module',
  has_active_avionics: 'Active Avionics',
  mode_coop: 'Co-op Sortie',
};

/** Human-readable synergy chip for a loadout tag (weapon / evolution / airframe names from STRINGS_EN). */
export function synergyLabel(tag: LoadoutTag): string {
  if (tag in STRINGS_EN.weapons) return STRINGS_EN.weapons[tag as WeaponId].name;
  if (tag in STRINGS_EN.evolutions) return STRINGS_EN.evolutions[tag as keyof typeof STRINGS_EN.evolutions].name;
  if (tag in STRINGS_EN.airframes) return STRINGS_EN.airframes[tag as keyof typeof STRINGS_EN.airframes].name;
  return TAG_LABEL[tag as keyof typeof TAG_LABEL] ?? String(tag);
}

// ─────────────────────────────────────────────────────────────────────────────
// Squadron XP milestone bar (aligned with unlockRules.ts SQUADRON_RANK_THRESHOLDS)
// ─────────────────────────────────────────────────────────────────────────────

export const XP_MILESTONE_STEP = SQUADRON_RANK_STEP_AFTER_6;

export interface XpMilestone {
  readonly milestone: number;
  readonly into: number;
  readonly span: number;
  readonly percent: number;
}

/** Progress of cumulative `xp` toward the next canonical Squadron Rank threshold. */
export function xpMilestone(xp: number): XpMilestone {
  const v = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  const rank = rankFromXp(v);
  const floor = xpThresholdForRank(rank);
  const milestone = xpThresholdForRank(rank + 1);
  const span = Math.max(1, milestone - floor);
  const into = v - floor;
  return { milestone, into, span, percent: ratioPercent(into, span) };
}

/**
 * Resolve the non-active (holstered) equipped weapon for `2ND` badges across HUD, Pause,
 * and Draft overlays without ever repeating `activeWeaponId` when swapped onto secondary.
 */
export function inactiveWeaponId(
  pilot: {
    readonly activeWeaponId: WeaponId;
    readonly secondaryWeaponId: WeaponId | null;
    readonly activeWeaponSlot?: 0 | 1;
    readonly primaryWeaponId?: WeaponId;
  },
  savedLoadout?: { readonly primaryWeaponId: WeaponId; readonly secondaryWeaponId: WeaponId | null } | null,
  trackedPrimary: WeaponId | null = null,
): WeaponId | null {
  if (pilot.secondaryWeaponId === null) return null;
  if (pilot.activeWeaponSlot !== undefined && pilot.primaryWeaponId !== undefined) {
    const other = pilot.activeWeaponSlot === 0 ? pilot.secondaryWeaponId : pilot.primaryWeaponId;
    return other !== pilot.activeWeaponId ? other : null;
  }
  if (pilot.activeWeaponId !== pilot.secondaryWeaponId) return pilot.secondaryWeaponId;
  if (trackedPrimary !== null && trackedPrimary !== pilot.activeWeaponId) return trackedPrimary;
  if (savedLoadout != null) {
    if (savedLoadout.primaryWeaponId !== pilot.activeWeaponId) return savedLoadout.primaryWeaponId;
    if (savedLoadout.secondaryWeaponId !== null && savedLoadout.secondaryWeaponId !== pilot.activeWeaponId) {
      return savedLoadout.secondaryWeaponId;
    }
  }
  return null;
}
