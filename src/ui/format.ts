// Fire Sharker v0.1 — pure, DOM-free UI formatting helpers (unit-tested in tests/ui/format.test.ts).
//
// Everything here maps integer sim/save units (ticks, bps, SubHp, gauge %) to short
// arcade-cabinet readouts. No React, no DOM, no sim mutation.
import type {
  ModuleDrawbackDef,
  ModuleEffectDef,
  ModuleSlot,
  ModuleTier,
  WeaponId,
} from '@content/types';
import type { PilotStatus } from '@sim/state/world';
import { BPS_ONE, TICK_HZ } from '@sim/constants';

/** Short cabinet labels (the string table carries the long marketing names). */
export const WEAPON_SHORT: Readonly<Record<WeaponId, string>> = {
  wpn_spread: 'SPREAD',
  wpn_flame: 'SHARK FIRE',
  wpn_beam: 'BEAM',
};

/** Weapon identity colour token (matches the in-playfield shot hue families). */
export const WEAPON_HUE: Readonly<Record<WeaponId, 'cyan' | 'amber' | 'emerald'>> = {
  wpn_spread: 'cyan',
  wpn_flame: 'amber',
  wpn_beam: 'emerald',
};

export const WEAPON_ORDER: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam'];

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

/** One-line tactical summary of a module tier effect. */
export function describeModuleEffect(e: ModuleEffectDef): string {
  switch (e.kind) {
    case 'graze_siphon':
      return `+${formatCount(e.gaugeUnits)} SHIELD GAUGE PER GRAZE`;
    case 'reinforced_cell':
      return [
        e.extraCharges > 0 ? `+${e.extraCharges} MAX CHARGE` : null,
        e.hpBps !== BPS_ONE ? `${formatBpsPercent(e.hpBps - BPS_ONE)} CHARGE HP` : null,
      ]
        .filter((x): x is string => x !== null)
        .join(' · ');
    case 'point_defense':
      return `INTERCEPT ORDNANCE · ${px(e.rangeFx)}px · ${formatSeconds(e.cooldownTicks)} CD`;
    case 'salvage_emp':
      return `CLEAR ${e.bulletCap} BULLETS · ${px(e.radiusFx)}px · ${formatSeconds(e.cooldownTicks)} CD`;
    case 'afterburner':
      return `${e.dashTicks}t DASH · ${(e.speedFx / 640).toFixed(1)}× · ${formatSeconds(e.cooldownTicks)} CD`;
    case 'power_retention':
      return `RETAIN ${formatBpsPercent(e.retentionBps, false)} OF LOST TIER`;
  }
}

/** Drawback badge text (Prototype tier only). */
export function describeDrawback(d: ModuleDrawbackDef): string {
  switch (d.kind) {
    case 'move_speed_bps':
      return `${formatBpsPercent(d.bps)} MOVE SPEED`;
    case 'capacitor_rate_bps':
      return `${formatBpsPercent(d.bps)} CAPACITOR RATE`;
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
