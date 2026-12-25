// Fire Sharker v0.7 — pure, DOM-free UI formatting helpers (unit-tested in tests/ui/arcadeUi.test.ts).
//
// Everything here maps integer sim/save units (ticks, bps, SubHp, gauge %) to short
// arcade-cabinet readouts. No React, no DOM, no sim mutation.
import { RENDER_H, RENDER_SCALE, RENDER_W, type DisplayScaleMode } from '@content/display';
import { getWeaponTier, type WeaponId, type WeaponLevel } from '@content/types';
export type { WeaponLevel } from '@content/types';
import { WEAPONS } from '@content/weapons';
import type { PilotStatus } from '@sim/state/world';
import type { V07CampaignMode } from '@content/v07SimTypes';
import { BPS_ONE, EXTEND_RAW_MEDAL_MILESTONES, MAX_EXTENDS_PER_SORTIE, MAX_WEAPON_LEVEL, TICK_HZ, pIconsRequiredForNextTier } from '@sim/constants';
export { pIconsRequiredForNextTier };

/** Short cabinet labels (the string table carries the long marketing names). */
export const WEAPON_SHORT: Readonly<Record<WeaponId, string>> = {
  wpn_spread: 'SPREAD',
  wpn_flame: 'FLAK CANNON',
  wpn_beam: 'BEAM',
  wpn_seeker: 'WING-PODS',
  wpn_flamer: 'FLAMER',
  wpn_chakram: 'CHAKRAM',
};

/** Weapon identity colour token (matches the 6-path CVD-verified in-playfield shot hue families). */
export const WEAPON_HUE: Readonly<Record<WeaponId, 'cyan' | 'amber' | 'emerald' | 'lime' | 'crimson' | 'cobalt'>> = {
  wpn_spread: 'cyan',
  wpn_flame: 'amber',
  wpn_beam: 'emerald',
  wpn_seeker: 'lime',
  wpn_flamer: 'crimson',
  wpn_chakram: 'cobalt',
};

export const WEAPON_ORDER: readonly WeaponId[] = [
  'wpn_spread',
  'wpn_flame',
  'wpn_beam',
  'wpn_seeker',
  'wpn_flamer',
  'wpn_chakram',
];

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

/** Pilots that cannot act during a Refit Bay draft (auto-confirmed): downed, sitting out or eliminated. */
export function isPilotBenched(status: PilotStatus): boolean {
  return status === 'DownedBeacon' || status === 'SittingOut' || status === 'Eliminated';
}

/** Refit Bay column badge for a benched pilot (`null` when the pilot drafts normally). */
export function refitBenchedLabel(status: PilotStatus): string | null {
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
/** Q5: coarse-pointer high-DPR displays (tablets, DPR >= 2) tighten integer-scale waste cap to 5%. */
export const AUTO_INTEGER_MAX_WASTE_COARSE_HIDPI = 0.05;

export interface PlayfieldDisplayOptions {
  /** True on coarse-pointer (touch/tablet) displays. */
  readonly coarsePointer?: boolean;
}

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
  opts?: PlayfieldDisplayOptions,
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
    const maxWaste = opts?.coarsePointer === true && safeDpr >= 2
      ? AUTO_INTEGER_MAX_WASTE_COARSE_HIDPI
      : AUTO_INTEGER_MAX_WASTE;
    const bestFit = Math.min(devWellW / LOGICAL_BASE_W, devWellH / LOGICAL_BASE_H);
    const k = Math.floor(bestFit);
    if (k >= 1 && 1 - k / bestFit <= maxWaste) {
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
// v0.6 Precision Dodge controls & 6-weapon / airframe tactical copy
// ─────────────────────────────────────────────────────────────────────────────

/** A boss grant spends a slot without advancing the raw medal count. */
export function medalProgress(rawMedals: number, extendsAwarded: number): string {
  if (extendsAwarded >= MAX_EXTENDS_PER_SORTIE) return 'MAX';
  const next = EXTEND_RAW_MEDAL_MILESTONES.find(target => target > rawMedals);
  return next === undefined ? 'MAX' : `${rawMedals}/${next}`;
}

export const PRECISION_DODGE_LABEL = 'PRECISION DODGE';
export const PRECISION_DODGE_KEYS = 'SHIFT · LB / LT / RB';
export const PRECISION_DODGE_DESC = 'Hold on keyboard or gamepad. Tap Focus to toggle on touch. Focus halves base speed and shows your core. Refits can change your fire.';

/** Canonical v0.7 combat control labels (replaces legacy weapon-narrowing FOCUS label). */
export const COMBAT_CONTROL_LABELS = {
  move: 'MOVE',
  shot: 'SHOT',
  bomb: 'BOMB',
  dodge: PRECISION_DODGE_LABEL,
  active: 'ACTIVE',
  autofire: 'AUTOFIRE',
  pause: 'PAUSE',
} as const;

/** Plain-English archetype tagline per weapon (Flight Deck launch cards). */
export const WEAPON_TAGLINE: Readonly<Record<WeaponId, string>> = {
  wpn_spread: 'EQUAL-POWER FULL-FAN STORM · POINT-BLANK BURST',
  wpn_flame: 'SHORT-RANGE BREACH FLAK · 50% MAX CAP',
  wpn_beam: 'LONG-RANGE PIERCING RAIL-CANNON · ZERO FALLOFF',
  wpn_seeker: 'TRAILING SWIVEL WING-PODS · NO BOMB BAY',
  wpn_flamer: '1989 SWEEPING FLAME TENDRILS · TWIN STATIC CORES',
  wpn_chakram: 'PIERCING BOOMERANG BLADES · KINETIC CATCH',
};

/** Detailed tactical weapon blurbs (Flight Deck plane inspector — zero FOCUS weapon-narrowing copy). */
export const WEAPON_BLURB: Readonly<Record<WeaponId, string>> = {
  wpn_spread:
    'Flattened full-fan ballistic storm (3–17 shots, Lv 1–6) with equal power across every lane. Point-blank bosses to land the full fan for devastating burst.',
  wpn_flame:
    'Heavy gunmetal-brass breach flak cannon hard-capped at 150–180 px (3–9 shells, Lv 1–6, innate pierce). Punches #1 close-quarters DPS inside 50% screen; Airburst Wall widens the focused arc 35% and strips 35% armor without extending range.',
  wpn_beam:
    'Long-range piercing emerald rail-cannon (1–5 lanes, infinite non-boss core pierce, 0% falloff) for unmatched single-target precision at any distance.',
  wpn_seeker:
    'Hull twin cannon plus 1–4 trailing swivel wing-pods (240–1,200 DPS). Hold Focus to lock pod formation while micro-dodging. Hard tradeoff: NO BOMB BAY (0/0 bombs; bomb pickups convert to Score & Capacitor).',
  wpn_flamer:
    'Authentic 1989 sweeping flame tendrils with twin static cores (3–6 streams across a continuous 120° counter-sweep) and boiling fireball crowns.',
  wpn_chakram:
    'One-pass piercing boomerang discs (1–6 blades, 180–1,056 cold / 248–1,452 max Tempo DPS, 45% outbound / 55% return). Blades return straight to your apex spot; catch core blades within 18 px to stack Kinetic Tempo (2 s hold) + Capacitor & Score.',
};

/** Hard-tradeoff weapon badge surfaced on Flight Deck plane cards. */
export const WEAPON_TRADEOFF_BADGE: Partial<Readonly<Record<WeaponId, string>>> = {
  wpn_seeker: 'NO BOMBS · WING-PODS',
};

const PATTERN_UNIT: Readonly<Record<WeaponId, string>> = {
  wpn_spread: 'WAY',
  wpn_flame: 'SHELL',
  wpn_beam: 'LANE',
  wpn_seeker: 'POD',
  wpn_flamer: 'STREAM',
  wpn_chakram: 'DISC',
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
export function pIconsRemaining(level: number, pIconsInTier: number, maxLevel: WeaponLevel = MAX_WEAPON_LEVEL): number {
  const need = pIconsRequiredForNextTier(clampLevel(level), maxLevel);
  return Math.max(0, need - Math.max(0, Math.floor(pIconsInTier)));
}

/** Anticipatory HUD hint: `"NEXT: 5-WAY · 1 P"` (`null` at MAX). */
export function nextLevelHint(
  id: WeaponId,
  level: number,
  pIconsInTier: number,
  maxLevel: WeaponLevel = MAX_WEAPON_LEVEL,
): string | null {
  const lv = clampLevel(level);
  if (lv >= maxLevel) return null;
  return `NEXT: ${weaponPatternLabel(id, lv + 1)} · ${pIconsRemaining(lv, pIconsInTier, maxLevel)} P`;
}

/* ------------------------------------------------------------------ */
/* Campaign / sortie labels (Core 10 sectors vs Classic 10 stages)     */
/* ------------------------------------------------------------------ */

/** `STAGE` in the Classic 10-Stage Campaign, `SECTOR` in the Core 10-Sector Campaign. */
export function stageWord(campaignMode: V07CampaignMode): 'STAGE' | 'SECTOR' {
  return campaignMode === 'classic' ? 'STAGE' : 'SECTOR';
}

/** Sortie selection shape shared by the HUD, Pause and Debrief snapshots. */
export type SortieTagSelection =
  | { readonly kind: 'campaign'; readonly threatRank: number }
  | { readonly kind: 'drop_in'; readonly act: 1 | 2 | 3 | 4 | 5 }
  | { readonly kind: 'boss_practice'; readonly phase: 1 | 2 | 3; readonly weaponLevel: number };

const ACT_ROMAN: Readonly<Record<1 | 2 | 3 | 4 | 5, string>> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' };

/**
 * One-line sortie tag: `CORE · THREAT 2`, `CLASSIC · THREAT 0 · ARCADE PURE`, `DROP-IN ACT II`,
 * `BOSS PRACTICE · PH2 · LV 6`. Drop-In always flies the Core campaign; Boss Practice names no campaign.
 */
export function sortieModeTag(sel: SortieTagSelection, campaignMode: V07CampaignMode, arcadePure: boolean): string {
  const pure = arcadePure ? ' · ARCADE PURE' : '';
  if (sel.kind === 'boss_practice') return `BOSS PRACTICE · PH${sel.phase} · LV ${sel.weaponLevel}${pure}`;
  if (sel.kind === 'drop_in') return `DROP-IN ACT ${ACT_ROMAN[sel.act]}${pure}`;
  return `${campaignMode === 'classic' ? 'CLASSIC' : 'CORE'} · THREAT ${sel.threatRank}${pure}`;
}
