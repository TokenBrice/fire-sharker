// Fire Sharker v0.9 — live 6-weapon 6-level firing-pattern preview (integer-scaled Canvas2D, 90×120 logical px).
//
// Draws the weapon-bound plane's `PLANE_HULLS` scanline mini-silhouette (true scale), live projectiles from the real 6-tier emitter tables:
//   - wpn_spread  : 3-class cyan ballistic storm (Heavy Spears, rotated Razor Chevrons, Horizon Crescents)
//   - wpn_flame   : Gunmetal-Brass Breach Flak Cannon (metallic sabot shells + brass-white flak bursts at the 150 -> 180 px hard wall)
//   - wpn_beam    : Monumental emerald hollow-rail super-cannon (6 -> 20 px core + flanking prism rails)
//   - wpn_seeker  : Volt Wing-Pods — weaving plane + hull twin cannon + 1..4 trailing counter-swiveling volt-lime wing-pods (zero homing)
//   - wpn_flamer  : 1989 Fire Shark Flamer — billowing scarlet-orange-gold tendrils + wingtip ignition bulbs (Lv 4-6)
//                   + boiling 3-sphere fireball tip crowns (static 0° center + continuous back-and-forth side sweeps)
//   - wpn_chakram : Kinetic Chakram — spinning Electric Cobalt-Steel piercing boomerang discs with apex hover & catch return glint
//
// • Pauses while `document.hidden` or `paused` · static long-exposure still under `prefers-reduced-motion` or `reducedFlash`.
// • `autoMorph` + `ambientCycle`: smoothly climbs Lv 1 -> Lv 6 MAX (with subtle tier-up ring flash on Lv N -> N+1).
// • `showLevelPills`: compact pointer-only `1..6` toggles (tabIndex −1, outside spatial nav).
// • Overhauls: N1 `FUSE` (blinking fuse pips, burst / airburst / cluster nodes, plume & split fans), N2 `ANCHOR`
//   (pulsing slag / flare / tesla / beacon zones), N3 `ORBIT` (dotted ring track + orbiter pips) and Capstone
//   surges (Rail Cannon slug, Dragon Breath wall, Breach Cannon surge band, MIRV circus).
// • Before/after ghost: `previewUpgradeMask` (+ optional `baseUpgradeMask`) draws the baseline build faintly in
//   ghost tint and ONLY the newly unlocked Overhaul trajectories at full brightness with a gold glow.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { WeaponId } from '@content/types';
import { rasterizePlaneMask } from '@content/planeHulls';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { MAX_WEAPON_LEVEL, PLAYFIELD_W_PX } from '@sim/constants';
import {
  PREVIEW_DIV,
  PREVIEW_H,
  PREVIEW_LEVELS,
  PREVIEW_PLAYER_X,
  PREVIEW_PLAYER_Y,
  PREVIEW_TARGET_R,
  PREVIEW_W,
  BREACH_SURGE_PX,
  OVERHAUL_FEATURE,
  PatternSim,
  SPARK_LIFE,
  beamCoreHalfWidth,
  flamerInitialTickForPrewarm,
  overhaulDelta,
  weaponReach,
  type PreviewAnchor,
  type PreviewLevel,
  type PreviewShot,
} from './patternModel';
import { cx } from '../kit';
import './viz.css';

export interface PatternRef {
  readonly weaponId: WeaponId;
  readonly level: number;
  /** Owned Overhaul bits (`0..0x1ff`) — preview-only on-hit flourishes. */
  readonly upgradeMask?: number;
}

export interface ShotPatternPreviewProps {
  readonly weaponId: WeaponId;
  readonly level: number;
  /** Owned Overhaul bits (`0..0x1ff`) — preview-only on-hit flourishes. */
  readonly upgradeMask?: number;
  /**
   * Before/after Overhaul ghost: the build being previewed (e.g. owned mask | offered card). When set, the
   * baseline build (`baseUpgradeMask ?? upgradeMask ?? 0`) renders faintly in ghost tint and only the newly
   * unlocked Overhaul trajectories (changed families) render at full brightness.
   */
  readonly previewUpgradeMask?: number | null;
  /** Baseline Overhaul bits for the before/after ghost (defaults to `upgradeMask`, then `0`). */
  readonly baseUpgradeMask?: number;
  /** Grey ghost of another weapon / build / level for side-by-side comparison. */
  readonly compare?: PatternRef | null;
  /** Card is focused / hovered (drives faster `autoMorph` cadence). */
  readonly active?: boolean;
  /** Climb Lv 1 -> Lv 6 while active. */
  readonly autoMorph?: boolean;
  /** Ambiently cycle Lv 1 <-> Lv 6 even when unfocused (Flight Deck showcase). */
  readonly ambientCycle?: boolean;
  readonly showLevelPills?: boolean;
  /** Controlled pinned level (`null` = auto-morph, `1..6` = pinned). When omitted, managed internally. */
  readonly pinnedLevel?: PreviewLevel | null | undefined;
  readonly onPinnedLevelChange?: (level: PreviewLevel | null) => void;
  readonly onLevelChange?: (level: PreviewLevel) => void;
  /** In-game Reduced Flash setting: switches to static long-exposure without hit flashes or rAF strobes. */
  readonly reducedFlash?: boolean;
  /** Freeze the animation and level cycle, e.g. while a full-screen curtain covers the preview. */
  readonly paused?: boolean;
  /** Optional inline cue displayed on the focused preview card (e.g. `Q/E · LB/RB: AUTO`). */
  readonly levelCue?: string | null;
  /** Integer CSS scale of the 90×120 logical canvas (default 2 → 180×240). */
  readonly scale?: 1 | 2 | 3;
  readonly className?: string;
  readonly testId?: string;
}

const MORPH_DELAY_MS = 450;
const MORPH_STEP_MS = 750;
const AMBIENT_STEP_MS = 1050;
const MAX_HOLD_STEPS = 2;
const TIER_FLASH_TICKS = 14;
const PREWARM_TICKS = 72;

const HUE: Readonly<Record<WeaponId, string>> = {
  wpn_spread: '#20e6dc',
  wpn_flame: '#f2ca38',
  wpn_beam: '#2ee58d',
  wpn_seeker: '#a8f000',
  wpn_flamer: '#f25c19',
  wpn_chakram: '#4294ff',
};

/** D-100 signature hull hues per aircraft (Iron Bastion uses gunmetal + solar brass with zero cyan/blue). */
const SHIP_HULL_HUE: Readonly<Record<WeaponId, { readonly body: string; readonly trim: string }>> = {
  wpn_spread: { body: '#dce8f2', trim: '#20e6dc' },
  wpn_flame: { body: '#8a867c', trim: '#f2ca38' },
  wpn_beam: { body: '#2ee58d', trim: '#b8ffd4' },
  wpn_seeker: { body: '#f5c828', trim: '#a8f000' },
  wpn_flamer: { body: '#e63e2e', trim: '#fff1cc' },
  wpn_chakram: { body: '#4294ff', trim: '#dceeff' },
};

const canAnimateCanvas = (): boolean => typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function subscribeReducedMotion(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  query?.addEventListener?.('change', callback);
  return () => query?.removeEventListener?.('change', callback);
}

const isDocumentHidden = (): boolean => typeof document !== 'undefined' && document.hidden;

function subscribeVisibility(callback: () => void): () => void {
  if (typeof document === 'undefined') return () => undefined;
  document.addEventListener('visibilitychange', callback);
  return () => document.removeEventListener('visibilitychange', callback);
}

/** Pure static-preview predicate: true when either in-game `reducedFlash` or OS reduced-motion is enabled. */
export function shouldRenderStaticPreview(reducedFlash?: boolean, osReducedMotion = prefersReducedMotion()): boolean {
  return Boolean(reducedFlash) || osReducedMotion;
}

const L = (v: number): number => Math.round(v / PREVIEW_DIV);

/**
 * Per-pass draw style: `normal` (single build), `ghost` (grey baseline / compare build) or `focus`
 * (before/after preview pass — only entities from the changed Overhaul families, bright + gold glow).
 */
interface DrawStyle {
  readonly mode: 'normal' | 'ghost' | 'focus';
  /** `OVERHAUL_FEATURE` bits that differ between base and preview (`focus` mode only). */
  readonly newFeatures: number;
}
const NORMAL: DrawStyle = { mode: 'normal', newFeatures: 0 };
const GHOST: DrawStyle = { mode: 'ghost', newFeatures: 0 };

const GHOST_FILL = 'rgba(135, 150, 168, 0.45)';
const GHOST_FAINT = 'rgba(135, 150, 168, 0.28)';
/** Gold glow behind newly unlocked Overhaul trajectories (before/after focus pass). */
const NEW_GLOW = 'rgba(255, 214, 82, 0.3)';
const NEW_GOLD = '#ffd652';

/** True when an entity of `OVERHAUL_FEATURE` class `feature` is drawn in this pass. */
const shows = (feature: number | undefined, st: DrawStyle): boolean =>
  st.mode !== 'focus' || (feature !== undefined && (st.newFeatures & feature) !== 0);

/** Per-weapon accent (fuse children, orbiter cores, fuse-orb nuclei). */
const ACCENT: Readonly<Record<WeaponId, string>> = {
  wpn_spread: '#e6fbff',
  wpn_flame: '#fff8dc',
  wpn_beam: '#b8ffd4',
  wpn_seeker: '#eeff96',
  wpn_flamer: '#ffd652',
  wpn_chakram: '#eaf6ff',
};

/** Crisp filled pixel disc (horizontal `fillRect` spans). */
function fillPixelDisc(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  for (let dy = -r; dy <= r; dy++) {
    const w = Math.floor(Math.sqrt(r * r - dy * dy));
    ctx.fillRect(cx - w, cy + dy, w * 2 + 1, 1);
  }
}

/** Dotted pixel ring (every `gap`-th sample lit) — N3 orbit track & N2 zone rims. */
function dottedRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, gap: number, phase = 0): void {
  const n = Math.max(8, Math.round(Math.PI * 2 * r));
  for (let k = 0; k < n; k++) {
    if ((k + phase) % gap !== 0) continue;
    const a = (k / n) * Math.PI * 2;
    ctx.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1);
  }
}

/** Run `draw` at `globalAlpha × k` (restores the previous alpha). */
function withAlpha(ctx: CanvasRenderingContext2D, k: number, draw: () => void): void {
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * Math.max(0, Math.min(1, k));
  draw();
  ctx.globalAlpha = prev;
}

function makeSim(
  ref: PatternRef,
  preservedFlamer?: { readonly flamerTick: number; readonly level: PreviewLevel },
): PatternSim {
  const initialFlamerTick =
    ref.weaponId === 'wpn_flamer' && preservedFlamer !== undefined
      ? flamerInitialTickForPrewarm(ref.level, preservedFlamer.flamerTick, PREWARM_TICKS, preservedFlamer.level)
      : undefined;
  return new PatternSim({
    weaponId: ref.weaponId,
    level: ref.level,
    upgradeMask: ref.upgradeMask ?? 0,
    ...(initialFlamerTick !== undefined ? { initialFlamerTick } : {}),
  }).advance(PREWARM_TICKS);
}

// ─────────────────────────────────────────────────────────────────────────────
// Drawing (logical 90×120 space; the context is integer-scaled)
// ─────────────────────────────────────────────────────────────────────────────

function drawBackdrop(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  ctx.fillStyle = '#05090e';
  ctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);
  ctx.fillStyle = '#0c1620';
  for (let x = 5; x < PREVIEW_W; x += 10) ctx.fillRect(x, 0, 1, PREVIEW_H);
  for (let y = 0; y < PREVIEW_H; y += 10) ctx.fillRect(0, y, PREVIEW_W, 1);

  // Out-of-reach dead zone (Iron Bastion 150–180 px hard flak wall & sub-100% reach): crisp hatch above the cap line.
  const reachTop = L(PREVIEW_PLAYER_Y - sim.reach.px);
  if (reachTop > 0) {
    ctx.fillStyle = sim.weaponId === 'wpn_flame' ? 'rgba(242, 202, 56, 0.08)' : 'rgba(224, 60, 60, 0.06)';
    ctx.fillRect(0, 0, PREVIEW_W - 5, reachTop);
    ctx.fillStyle = sim.weaponId === 'wpn_flame' ? 'rgba(255, 240, 153, 0.16)' : 'rgba(224, 60, 60, 0.14)';
    for (let y = 0; y < reachTop; y++) {
      for (let x = (6 - (y % 6)) % 6; x < PREVIEW_W - 5; x += 6) ctx.fillRect(x, y, 1, 1);
    }
  }
}

function drawTargets(ctx: CanvasRenderingContext2D, sim: PatternSim, suppressFlash = false): void {
  const r = L(PREVIEW_TARGET_R);
  for (const t of sim.targets) {
    const x = L(t.x);
    const y = L(t.y);
    const flash = !suppressFlash && t.flash > 0;
    ctx.fillStyle = flash ? '#ffffff' : t.burn > 0 ? '#ee4c16' : '#3a4d61';
    ctx.fillRect(x - r, y - 1, r * 2 + 1, 3);
    ctx.fillRect(x - 1, y - r + 1, 3, r * 2 - 1);
    ctx.fillStyle = flash ? '#ffd652' : t.burn > 0 ? '#ffc933' : '#6b8aa6';
    ctx.fillRect(x, y, 1, 1);
  }
}

/** Draw a 3-sphere boiling fireball crown (leading tendril tips & Flamer burn caps). */
function drawBoilingCrown(ctx: CanvasRenderingContext2D, x: number, y: number, tick: number, seed: number, heavy: boolean): void {
  const bob = ((tick >> 1) + seed) & 1;
  const spread = heavy ? 2 : 1;
  // Outer crimson-orange boiling spheres (3-orb cluster)
  ctx.fillStyle = '#c4280c';
  ctx.fillRect(x - spread - 1, y - 1 + bob, 3, 3);
  ctx.fillRect(x + spread - 1, y - 1 + (1 - bob), 3, 3);
  ctx.fillRect(x - 1, y - 2 - bob, 3, 3);
  // Mid orange-gold molten spheres
  ctx.fillStyle = '#ff8c1c';
  ctx.fillRect(x - spread, y + bob, 2, 2);
  ctx.fillRect(x + spread - 1, y + (1 - bob), 2, 2);
  ctx.fillRect(x - 1, y - 1, 3, 2);
  // Incandescent solar-gold / white-hot boiling cores
  ctx.fillStyle = '#ffd652';
  ctx.fillRect(x - spread, y + bob, 1, 1);
  ctx.fillRect(x + spread, y + (1 - bob), 1, 1);
  ctx.fillStyle = '#fff6d4';
  ctx.fillRect(x, y - 1, 1, 1);
}

/** Draw billowing chained Fire Shark Flamer tendrils + 3-sphere boiling crowns. */
function drawFlamerTendrils(ctx: CanvasRenderingContext2D, sim: PatternSim, st: DrawStyle): void {
  const ghost = st.mode === 'ghost';
  const byTendril = new Map<number, PreviewShot[]>();
  for (const s of sim.shots) {
    if (s.kind !== 'flamer_core' && s.kind !== 'flamer_sweep') continue;
    if (!shows(s.feature, st)) continue;
    const list = byTendril.get(s.tendrilIdx);
    if (list) list.push(s);
    else byTendril.set(s.tendrilIdx, [s]);
  }

  for (const [tendrilIdx, segs] of byTendril) {
    segs.sort((a, b) => a.age - b.age);
    const isCore = segs[0]!.kind === 'flamer_core';

    if (ghost) {
      ctx.fillStyle = 'rgba(135, 150, 168, 0.42)';
      for (const s of segs) {
        ctx.fillRect(L(s.x), L(s.y), isCore ? 2 : 1, 3);
      }
      continue;
    }
    if (st.mode === 'focus') {
      ctx.fillStyle = NEW_GLOW;
      for (const s of segs) ctx.fillRect(L(s.x) - 3, L(s.y) - 2, 7, 5);
    }

    // 1. Continuous chained crimson outer ribbon connecting consecutive segments (zero gaps!).
    // Side arcs fade smoothly to heat shimmer beyond ~80 logical px from player x (matching live v0.8 render).
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i]!;
      const x = L(s.x);
      const y = L(s.y);
      const next = segs[i + 1];
      const t = s.age / Math.max(1, s.maxAge);
      const dxLogical = Math.abs(s.x - PREVIEW_PLAYER_X);
      const sideFade = isCore ? 1 : dxLogical <= 56 ? 0.85 : dxLogical >= 92 ? 0.08 : 0.85 - 0.77 * ((dxLogical - 56) / 36);
      const scallop = (((s.age + tendrilIdx) >> 1) & 1) === 0 ? 1 : 0;
      const baseR = isCore ? (sim.level >= 5 ? 2 : 1) : 1;
      const outerR = baseR + (t > 0.25 ? scallop : 0);

      withAlpha(ctx, sideFade, () => {
        if (next) {
          const nx = L(next.x);
          const ny = L(next.y);
          const mx = Math.round((x + nx) / 2);
          const my = Math.round((y + ny) / 2);
          ctx.fillStyle = '#9e240e';
          ctx.fillRect(mx - outerR, my - 1, outerR * 2 + 1, 3);
          ctx.fillStyle = '#ee4c16';
          ctx.fillRect(mx - Math.max(0, outerR - 1), my - 1, Math.max(1, outerR * 2 - 1), 2);
        }

        // Outer scarlet-crimson billowing lobe
        ctx.fillStyle = '#9e240e';
        ctx.fillRect(x - outerR - 1, y - 1, outerR * 2 + 3, 3);
        ctx.fillStyle = '#ee4c16';
        ctx.fillRect(x - outerR, y - 1, outerR * 2 + 1, 3);
        // Molten orange body
        ctx.fillStyle = '#ff8c1c';
        ctx.fillRect(x - Math.max(0, outerR - 1), y - 1, Math.max(1, outerR * 2 - 1), 2);
        // Bright gold / white-hot inner spine (hottest near nozzle and center core)
        ctx.fillStyle = isCore && t < 0.7 ? '#fff6d4' : '#ffd652';
        ctx.fillRect(x, y, 1, isCore ? 2 : 1);
      });
    }

    // 2. Boiling 3-sphere fireball crown on the leading tip of every tendril!
    const tip = segs[segs.length - 1];
    if (tip && tip.age >= 4) {
      const tipDx = Math.abs(tip.x - PREVIEW_PLAYER_X);
      const tipAlpha = isCore ? 1 : tipDx <= 64 ? 0.75 : tipDx >= 92 ? 0.08 : 0.75 - 0.67 * ((tipDx - 64) / 28);
      withAlpha(ctx, tipAlpha, () => {
        drawBoilingCrown(ctx, L(tip.x), L(tip.y), sim.tick, tendrilIdx, isCore && sim.level >= 4);
      });
    }
  }
}

/** Draw a small pixel sprite rotated cleanly along `(vx, vy)` using pure `fillRect` (crisp pixel art, zero antialias blur). */
function drawRotatedPixels(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  vx: number,
  vy: number,
  color: string,
  pts: readonly (readonly [number, number])[],
): void {
  const len = Math.hypot(vx, vy) || 1;
  // Forward unit vector (fx, fy) along travel; right unit vector (rx, ry) = (-fy, fx).
  const fx = vx / len;
  const fy = vy / len;
  const rx = -fy;
  const ry = fx;
  ctx.fillStyle = color;
  for (const [ox, oy] of pts) {
    // oy < 0 means forward (ahead of centre), ox > 0 means starboard
    const px = Math.round(x + rx * ox - fx * oy);
    const py = Math.round(y + ry * ox - fy * oy);
    ctx.fillRect(px, py, 1, 1);
  }
}

/** Draw a crisp 1px pixel circle using pure `fillRect` (for subtle tier-up shockwave rings). */
function drawPixelRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  ctx.fillStyle = color;
  let x = r;
  let y = 0;
  let err = 1 - r;
  while (x >= y) {
    ctx.fillRect(cx + x, cy + y, 1, 1);
    ctx.fillRect(cx + y, cy + x, 1, 1);
    ctx.fillRect(cx - y, cy + x, 1, 1);
    ctx.fillRect(cx - x, cy + y, 1, 1);
    ctx.fillRect(cx - x, cy - y, 1, 1);
    ctx.fillRect(cx - y, cy - x, 1, 1);
    ctx.fillRect(cx + y, cy - x, 1, 1);
    ctx.fillRect(cx + x, cy - y, 1, 1);
    y++;
    if (err < 0) {
      err += 2 * y + 1;
    } else {
      x--;
      err += 2 * (y - x) + 1;
    }
  }
}

const SPREAD_CHEVRON_WINGS: readonly (readonly [number, number])[] = [
  [-2, 1],
  [-1, 0],
  [1, 0],
  [2, 1],
];
const SPREAD_CHEVRON_CORE: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 0],
];
const SPREAD_CRESCENT_OUTER: readonly (readonly [number, number])[] = [
  [-3, 1],
  [-2, 0],
  [2, 0],
  [3, 1],
];
const SPREAD_CRESCENT_MID: readonly (readonly [number, number])[] = [
  [-2, -1],
  [-1, -1],
  [1, -1],
  [2, -1],
];
const SPREAD_CRESCENT_CORE: readonly (readonly [number, number])[] = [
  [-1, -2],
  [0, -2],
  [1, -2],
  [0, -1],
];
const SEEKER_MICRO_BODY: readonly (readonly [number, number])[] = [
  [-1, 1],
  [0, 0],
  [1, 1],
];
const SEEKER_MICRO_NOSE: readonly (readonly [number, number])[] = [[0, -1]];

/** N1 armed-fuse pip: blinking gold / white pixel riding an un-triggered fuse carrier. */
function drawFusePip(ctx: CanvasRenderingContext2D, x: number, y: number, tick: number, seed: number): void {
  ctx.fillStyle = ((tick + seed) & 4) === 0 ? '#ffffff' : NEW_GOLD;
  ctx.fillRect(x, y, 1, 1);
}

/** True when `s` is an armed N1 fuse carrier that should wear a blinking fuse pip. */
function isArmedFuse(sim: PatternSim, s: PreviewShot): boolean {
  const fz = sim.spec.fuse;
  if (fz === null || s.fused) return false;
  if (fz.variant === 'mirv') return s.carrier;
  if (fz.variant === 'airburst' || fz.variant === 'cluster' || fz.variant === 'flak_burst') {
    return s.kind.startsWith('spread_') || s.kind === 'overhaul_dart';
  }
  return false;
}

function drawShots(ctx: CanvasRenderingContext2D, sim: PatternSim, ghostOrStyle: boolean | DrawStyle): void {
  const st: DrawStyle = typeof ghostOrStyle === 'boolean' ? (ghostOrStyle ? GHOST : NORMAL) : ghostOrStyle;
  const ghost = st.mode === 'ghost';
  const hue = HUE[sim.weaponId];
  if (sim.weaponId === 'wpn_flamer') {
    drawFlamerTendrils(ctx, sim, st);
  }
  const breachSurge = sim.spec.surge?.surge === 'breach_cannon';

  for (const s of sim.shots) {
    if (s.kind === 'flamer_core' || s.kind === 'flamer_sweep') continue;
    if (!shows(s.feature, st)) continue;
    const x = L(s.x);
    const y = L(s.y);
    if (ghost) {
      ctx.fillStyle = GHOST_FILL;
      ctx.fillRect(x, y, s.kind === 'fuse_orb' ? 2 : 1, s.kind === 'beam' ? 10 : s.kind === 'rail_slug' ? 8 : 1);
      continue;
    }
    if (st.mode === 'focus') {
      ctx.fillStyle = NEW_GLOW;
      if (s.kind === 'beam') ctx.fillRect(x - 2, y - 1, 5, 16);
      else if (s.kind === 'rail_slug') ctx.fillRect(x - 3, y - 2, 7, 16);
      else ctx.fillRect(x - 2, y - 2, 5, 5);
    }
    switch (s.kind) {
      case 'spread_spear': {
        // Heavy Spear: tall bright cyan-white lance
        ctx.fillStyle = '#0b5a73';
        ctx.fillRect(x - 1, y - 1, 3, 5);
        ctx.fillStyle = hue;
        ctx.fillRect(x - 1, y + 1, 3, 2);
        ctx.fillStyle = '#e4fdff';
        ctx.fillRect(x, y - 2, 1, 5);
        break;
      }
      case 'spread_chevron': {
        // Rotated Razor Chevron aligned along velocity
        drawRotatedPixels(ctx, x, y, s.vx, s.vy, hue, SPREAD_CHEVRON_WINGS);
        drawRotatedPixels(ctx, x, y, s.vx, s.vy, '#e4fdff', SPREAD_CHEVRON_CORE);
        break;
      }
      case 'spread_crescent': {
        // Horizon Crescent: wider curved aqua-cyan boomerang arc rotated along velocity
        drawRotatedPixels(ctx, x, y, s.vx, s.vy, '#0096a8', SPREAD_CRESCENT_OUTER);
        drawRotatedPixels(ctx, x, y, s.vx, s.vy, '#08e8dc', SPREAD_CRESCENT_MID);
        drawRotatedPixels(ctx, x, y, s.vx, s.vy, '#e4fdff', SPREAD_CRESCENT_CORE);
        break;
      }
      case 'flame': {
        // HG-9 Iron Bastion Breach Flak: metallic steel-brass sabot shell (t < 0.65) detonating into brass-white flak burst near the 150–180 px wall
        const t = s.age / Math.max(1, s.maxAge);
        if (t < 0.65) {
          // Compact gunmetal-steel sabot canister with solar-brass driving band & tungsten nose/tracer
          ctx.fillStyle = '#222933';
          ctx.fillRect(x - 1, y - 2, 3, 5);
          ctx.fillStyle = '#566272';
          ctx.fillRect(x - 1, y - 1, 3, 3);
          ctx.fillStyle = '#c8d2dc';
          ctx.fillRect(x, y - 2, 1, 1);
          ctx.fillStyle = '#f2ca38';
          ctx.fillRect(x - 1, y, 3, 1);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x, y + 1, 1, 1);
        } else {
          // Jagged tungsten-brass flak airburst detonation right at the hard cap
          const w = Math.max(3, Math.round(L(s.radius) * 1.45 + (t - 0.65) * 4));
          const half = w >> 1;
          ctx.fillStyle = '#222933';
          ctx.fillRect(x - half, y - 1, w, 3);
          ctx.fillStyle = '#566272';
          ctx.fillRect(x - half, y, w, 1);
          ctx.fillStyle = '#f2ca38';
          ctx.fillRect(x - Math.max(1, half - 1), y - 2, Math.max(2, w - 1), 3);
          ctx.fillStyle = '#fff099';
          ctx.fillRect(x - 1, y - 1, 3, 2);
          ctx.fillStyle = t < 0.88 ? '#ffffff' : '#fff8dc';
          ctx.fillRect(x, y - 1, 1, 1);
        }
        break;
      }
      case 'beam': {
        // Monumental hollow-rail Emerald Prism Laser (core width follows the live hit radius)
        const isCore = s.shotClass === 1;
        const coreHalf = isCore
          ? beamCoreHalfWidth(s.radius)
          : 0;
        const w = isCore ? coreHalf : Math.max(0, Math.round(s.radius / PREVIEW_DIV));
        ctx.fillStyle = '#0a5a2a';
        ctx.fillRect(x - w - (isCore ? 1 : 0), y, (w + (isCore ? 1 : 0)) * 2 + 1, 14);
        ctx.fillStyle = hue;
        ctx.fillRect(x - w, y, w * 2 + 1, 14);
        if (isCore && w >= 2) {
          // Hollow-rail luminous inner rails + blazing white-mint center spine
          ctx.fillStyle = '#b8ffd4';
          ctx.fillRect(x - w + 1, y, Math.max(1, w * 2 - 1), 14);
          ctx.fillStyle = '#0f8c44';
          ctx.fillRect(x - 1, y, 3, 14);
          ctx.fillStyle = '#e8fff0';
          ctx.fillRect(x, y, 1, 14);
        } else {
          ctx.fillStyle = '#e8fff0';
          ctx.fillRect(x, y, 1, 14);
        }
        break;
      }
      case 'seeker_hull': {
        // Volt Wing-Pods hull twin cannon: crisp straight volt-lime bolt
        ctx.fillStyle = '#0b0d1a';
        ctx.fillRect(x - 1, y - 1, 3, 5);
        ctx.fillStyle = '#529206';
        ctx.fillRect(x, y + 1, 1, 2);
        ctx.fillStyle = hue;
        ctx.fillRect(x, y - 1, 1, 3);
        ctx.fillStyle = '#eeff96';
        ctx.fillRect(x, y - 1, 1, 1);
        break;
      }
      case 'seeker_pod': {
        // Trailing wing-pod volt bolt rotated cleanly along pod swivel heading (zero homing)
        ctx.fillStyle = '#0b0d1a';
        ctx.fillRect(x - 1, y - 1, 3, 3);
        drawRotatedPixels(ctx, x, y, s.vx, s.vy, hue, SEEKER_MICRO_BODY);
        drawRotatedPixels(ctx, x, y, s.vx, s.vy, '#eeff96', SEEKER_MICRO_NOSE);
        break;
      }
      case 'chakram_disc':
      case 'chakram_glaive': {
        const isGlaive = s.kind === 'chakram_glaive';
        const returning = s.returnPhase === 2;
        const hovering = s.returnPhase === 1;
        // Curved Electric Cobalt-Steel slipstream trail
        for (let ti = 0; ti < s.trail.length; ti++) {
          const pt = s.trail[ti]!;
          const frac = (ti + 1) / (s.trail.length + 1);
          ctx.fillStyle = returning
            ? `rgba(140, 196, 255, ${(0.22 + frac * 0.56).toFixed(2)})`
            : `rgba(66, 148, 255, ${(0.16 + frac * 0.42).toFixed(2)})`;
          ctx.fillRect(L(pt.x), L(pt.y), isGlaive && frac > 0.5 ? 2 : 1, 1);
        }
        const spin = ((sim.tick + s.lane) >> 1) & 1;
        if (isGlaive) {
          // Grand Glaive (SAWLANCE III): wide spinning Cobalt-Steel guillotine ring
          ctx.fillStyle = '#1c4ba8';
          ctx.fillRect(x - 3, y - 2, 7, 5);
          ctx.fillRect(x - 2, y - 3, 5, 7);
          ctx.fillStyle = hue;
          ctx.fillRect(x - 2, y - 2, 5, 5);
          ctx.fillStyle = '#0b0d1a';
          ctx.fillRect(x - 1, y - 1, 3, 3);
          ctx.fillStyle = '#eaf6ff';
          if (spin === 0) {
            ctx.fillRect(x - 3, y, 1, 1);
            ctx.fillRect(x + 3, y, 1, 1);
            ctx.fillRect(x, y - 3, 1, 1);
            ctx.fillRect(x, y + 3, 1, 1);
          } else {
            ctx.fillRect(x - 2, y - 2, 1, 1);
            ctx.fillRect(x + 2, y - 2, 1, 1);
            ctx.fillRect(x - 2, y + 2, 1, 1);
            ctx.fillRect(x + 2, y + 2, 1, 1);
          }
        } else {
          // Spinning Kinetic Chakram disc (dark cobalt rim, electric cobalt ring, white-cobalt spinning notches)
          ctx.fillStyle = returning && sim.chakramRanks[2] >= 1 ? '#8cc4ff' : '#1c4ba8';
          ctx.fillRect(x - 2, y - 1, 5, 3);
          ctx.fillRect(x - 1, y - 2, 3, 5);
          ctx.fillStyle = returning || hovering ? '#8cc4ff' : hue;
          ctx.fillRect(x - 1, y - 1, 3, 3);
          ctx.fillStyle = '#0b0d1a';
          ctx.fillRect(x, y, 1, 1);
          ctx.fillStyle = '#eaf6ff';
          if (spin === 0) {
            ctx.fillRect(x - 2, y, 1, 1);
            ctx.fillRect(x + 2, y, 1, 1);
          } else {
            ctx.fillRect(x, y - 2, 1, 1);
            ctx.fillRect(x, y + 2, 1, 1);
          }
        }
        break;
      }
      case 'shrapnel':
        ctx.fillStyle = '#e6fbff';
        ctx.fillRect(x, y, 1, 1);
        break;
      case 'fuse_child': {
        // N1 child: bright accent head + dimmer hue tail (never re-fuses).
        ctx.fillStyle = hue;
        ctx.fillRect(Math.round(x - s.vx / PREVIEW_DIV), Math.round(y - s.vy / PREVIEW_DIV), 1, 1);
        ctx.fillStyle = ACCENT[sim.weaponId];
        ctx.fillRect(x, y, 1, 1);
        break;
      }
      case 'fuse_orb': {
        // N1 fuse orb (Plasma Bolt / Supernova Crown): fat glowing body + blinking fuse pip.
        const big = sim.weaponId === 'wpn_flamer';
        ctx.fillStyle = '#c4280c';
        ctx.fillRect(x - 2, y - 2, 5, 5);
        ctx.fillStyle = big ? '#ff8c1c' : '#ffaa24';
        ctx.fillRect(x - 1, y - 1, 3, 3);
        ctx.fillStyle = big ? '#ffffff' : '#fff4c8';
        ctx.fillRect(x, y, 1, 1);
        drawFusePip(ctx, x, y - 3, sim.tick, 0);
        break;
      }
      case 'rail_slug': {
        // Rail Cannon Capstone: supersonic lance slug with a long emerald afterimage.
        ctx.fillStyle = 'rgba(46, 229, 141, 0.35)';
        ctx.fillRect(x - 1, y, 3, 14);
        ctx.fillStyle = '#0f8c44';
        ctx.fillRect(x - 1, y, 3, 6);
        ctx.fillStyle = '#e8fff0';
        ctx.fillRect(x, y - 1, 1, 8);
        break;
      }
      case 'overhaul_dart': {
        drawRotatedPixels(ctx, x, y, s.vx, s.vy, hue, SEEKER_MICRO_BODY);
        drawRotatedPixels(ctx, x, y, s.vx, s.vy, ACCENT[sim.weaponId], SEEKER_MICRO_NOSE);
        break;
      }
    }
    // Breach Cannon Capstone: pellets inside the 96 px surge band burn white-hot.
    if (breachSurge && s.kind.startsWith('spread_') && PREVIEW_PLAYER_Y - s.y <= BREACH_SURGE_PX) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y - 1, 1, 2);
    }
    if (isArmedFuse(sim, s)) drawFusePip(ctx, x, y + 2, sim.tick, s.lane);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Overhaul layers: N2 anchors, N3 orbit, Capstone surges
// ─────────────────────────────────────────────────────────────────────────────

const ANCHOR_TINT: Readonly<Record<PreviewAnchor['variant'], readonly [string, string, string]>> = {
  // [zone fill, rim / pulse, hot core]
  slag: ['#45505e', '#f2ca38', '#fff099'],
  flare: ['#ff8c1c', '#ffd652', '#fff6d4'],
  tesla: ['#0f8c44', '#2ee58d', '#e8fff0'],
  beacon: ['#73a612', '#b8ef3a', '#f7ffd6'],
  vortex: ['#1c4ba8', '#4294ff', '#eaf6ff'],
};

/** N2 `ANCHOR` zones: filled hazard disc, rim and an expanding pulse ring timed to `anchorPulseTicks`. */
function drawAnchors(ctx: CanvasRenderingContext2D, sim: PatternSim, st: DrawStyle): void {
  const an = sim.spec.anchor;
  if (an === null) return;
  for (const a of sim.anchors) {
    if (!shows(OVERHAUL_FEATURE.anchor, st)) continue;
    const x = L(a.x);
    const y = L(a.y);
    const r = Math.max(3, L(a.r));
    const fade = Math.min(1, a.life / 15);
    const pulseT = (a.age % an.pulseTicks) / an.pulseTicks;
    if (st.mode === 'ghost') {
      ctx.fillStyle = GHOST_FAINT;
      dottedRing(ctx, x, y, r, 3);
      ctx.fillRect(x, y, 1, 1);
      continue;
    }
    const [zone, rim, hot] = ANCHOR_TINT[a.variant];
    withAlpha(ctx, fade, () => {
      if (a.variant === 'slag' || a.variant === 'flare') {
        withAlpha(ctx, 0.3, () => {
          ctx.fillStyle = zone;
          fillPixelDisc(ctx, x, y, a.variant === 'flare' ? Math.max(2, Math.round(r * 0.7)) : r);
        });
      }
      ctx.fillStyle = rim;
      dottedRing(ctx, x, y, r, 2, sim.tick >> 2);
      withAlpha(ctx, 1 - pulseT * 0.8, () => drawPixelRing(ctx, x, y, Math.max(1, Math.round(r * (0.45 + 0.55 * pulseT))), rim));
      switch (a.variant) {
        case 'slag': {
          // Bubbling gold crust flecks
          ctx.fillStyle = hot;
          for (let k = 0; k < 3; k++) {
            const ang = ((sim.tick >> 3) + k * 2.1) % (Math.PI * 2);
            ctx.fillRect(Math.round(x + Math.cos(ang) * r * 0.5), Math.round(y + Math.sin(ang) * r * 0.5), 1, 1);
          }
          break;
        }
        case 'flare': {
          // 4 slowly rotating solar flare rays
          ctx.fillStyle = hot;
          const rot = sim.tick * 0.05;
          for (let k = 0; k < 4; k++) {
            const ang = rot + (k * Math.PI) / 2;
            for (let d = Math.round(r * 0.4); d <= r; d++) ctx.fillRect(Math.round(x + Math.cos(ang) * d), Math.round(y + Math.sin(ang) * d), 1, 1);
          }
          break;
        }
        case 'tesla': {
          // Bright pylon core
          ctx.fillStyle = zone;
          ctx.fillRect(x - 1, y - 2, 3, 5);
          ctx.fillStyle = hot;
          ctx.fillRect(x, y - 2, 1, 4);
          break;
        }
        case 'beacon': {
          // Strike crosshair + blinking light
          const arm = Math.max(1, Math.round(r * 0.45));
          ctx.fillStyle = rim;
          ctx.fillRect(x - r, y, arm, 1);
          ctx.fillRect(x + r - arm + 1, y, arm, 1);
          ctx.fillRect(x, y - r, 1, arm);
          ctx.fillRect(x, y + r - arm + 1, 1, arm);
          ctx.fillStyle = ((sim.tick >> 3) & 1) === 0 ? hot : zone;
          ctx.fillRect(x - 1, y - 1, 3, 3);
          break;
        }
        case 'vortex': {
          // Slipstream Wake slow vortex: spinning cobalt swirl arms + pale core
          withAlpha(ctx, 0.25, () => {
            ctx.fillStyle = zone;
            fillPixelDisc(ctx, x, y, Math.max(2, r - 1));
          });
          ctx.fillStyle = hot;
          const rot = sim.tick * 0.12;
          for (let k = 0; k < 3; k++) {
            const ang = rot + (k * Math.PI * 2) / 3;
            for (let d = 2; d <= r; d++) {
              const swirl = ang + d * 0.14;
              ctx.fillRect(Math.round(x + Math.cos(swirl) * d), Math.round(y + Math.sin(swirl) * d), 1, 1);
            }
          }
          ctx.fillStyle = '#eaf6ff';
          ctx.fillRect(x, y, 1, 1);
          break;
        }
      }
    });
  }
  if (sim.ironCurtainLinks.length > 0 && shows(OVERHAUL_FEATURE.anchor, st)) {
    ctx.fillStyle = st.mode === 'ghost' ? GHOST_FAINT : '#d4a84b';
    for (const lk of sim.ironCurtainLinks) {
      drawPixelLine(ctx, L(lk.x1), L(lk.y1), L(lk.x2), L(lk.y2), 2);
    }
  }
}

/** Capstone surges drawn beneath the shots: the Breach Cannon surge band. */
function drawSurgeUnderlay(ctx: CanvasRenderingContext2D, sim: PatternSim, st: DrawStyle): void {
  const sg = sim.spec.surge;
  if (sg === null || !shows(OVERHAUL_FEATURE.surge, st)) return;
  const x = L(PREVIEW_PLAYER_X);
  if (sg.surge === 'breach_cannon') {
    const r = L(BREACH_SURGE_PX);
    const y0 = L(PREVIEW_PLAYER_Y);
    ctx.fillStyle = st.mode === 'ghost' ? GHOST_FAINT : 'rgba(63, 214, 240, 0.5)';
    const n = Math.round(Math.PI * r);
    for (let k = 0; k <= n; k += 2) {
      const a = Math.PI + (k / n) * Math.PI;
      ctx.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y0 + Math.sin(a) * r), 1, 1);
    }
  }
}

/** Capstone surges drawn above the shots: Dragon Breath furnace wall & Rail Cannon charge glint. */
function drawSurgeOverlay(ctx: CanvasRenderingContext2D, sim: PatternSim, st: DrawStyle): void {
  const sg = sim.spec.surge;
  if (sg === null || st.mode === 'ghost' || !shows(OVERHAUL_FEATURE.surge, st)) return;
  if (sg.surge === 'dragon_breath' && sim.surgeActive) {
    let tipY = Infinity;
    for (const s of sim.shots) if (s.kind === 'flamer_sweep' || s.kind === 'flamer_core') tipY = Math.min(tipY, s.y);
    if (!Number.isFinite(tipY)) return;
    const y = L(tipY);
    const x = L(PREVIEW_PLAYER_X);
    const half = 10;
    ctx.fillStyle = '#c4280c';
    ctx.fillRect(x - half, y + 1, half * 2 + 1, 2);
    for (let dx = -half; dx <= half; dx++) {
      const flick = ((dx + (sim.tick >> 1)) & 3) === 0;
      ctx.fillStyle = flick ? '#fff6d4' : (dx & 1) === 0 ? '#ffd652' : '#ff8c1c';
      ctx.fillRect(x + dx, y - (flick ? 1 : 0), 1, flick ? 2 : 1);
    }
  } else if (sg.surge === 'rail_cannon') {
    const charge = sim.railCharge;
    if (charge <= 0) return;
    const x = L(PREVIEW_PLAYER_X);
    const y = L(PREVIEW_PLAYER_Y) - 4;
    drawPixelRing(ctx, x, y, Math.max(1, Math.round(4 - charge * 3)), '#2ee58d');
    ctx.fillStyle = '#e8fff0';
    ctx.fillRect(x, y, 1, 1);
  }
}

/** Stepped 1 px line using pure `fillRect` (Focus Array links & Static Screen pod tethers). */
function drawPixelLine(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, step = 1): void {
  const n = Math.max(1, Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)));
  for (let i = 0; i <= n; i += step) {
    const t = i / n;
    ctx.fillRect(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), 1, 1);
  }
}

/** Trailing Volt Wing-Pods + Wasp VECTOR (reticle / array) & ESCORT (Static Screen tethers) overlays. */
function drawWingPodsAndLinks(ctx: CanvasRenderingContext2D, sim: PatternSim, st: DrawStyle): void {
  if (sim.weaponId !== 'wpn_seeker' || sim.pods.length === 0) return;
  const ghost = st.mode === 'ghost';
  const sx = L(sim.playerX);
  const sy = L(sim.playerY);

  // ESCORT II Static Screen: static slow tethers bridging plane -> pod 0 -> pod 1 -> ...
  if (sim.staticScreenActive && shows(OVERHAUL_FEATURE.surge, st)) {
    ctx.fillStyle = ghost ? GHOST_FAINT : 'rgba(168, 240, 0, 0.72)';
    let px = sx;
    let py = sy;
    for (const pod of sim.pods) {
      const nx = L(pod.x);
      const ny = L(pod.y);
      drawPixelLine(ctx, px, py, nx, ny, 2);
      px = nx;
      py = ny;
    }
  }

  // VECTOR I+ Pincer Lock focal reticle & VECTOR III Focus Array forward links
  if (sim.pincerReticleY !== null && !ghost) {
    const rx = sx;
    const ry = L(sim.pincerReticleY);
    if (shows(OVERHAUL_FEATURE.lanes, st) || shows(OVERHAUL_FEATURE.surge, st)) {
      ctx.fillStyle = 'rgba(168, 240, 0, 0.65)';
      ctx.fillRect(rx - 3, ry, 2, 1);
      ctx.fillRect(rx + 2, ry, 2, 1);
      ctx.fillRect(rx, ry - 3, 1, 2);
      ctx.fillRect(rx, ry + 2, 1, 2);
    }
    if (sim.focusArrayActive && shows(OVERHAUL_FEATURE.surge, st)) {
      ctx.fillStyle = 'rgba(238, 255, 150, 0.55)';
      for (const pod of sim.pods) {
        drawPixelLine(ctx, L(pod.x), L(pod.y), rx, ry, 2);
      }
    }
  }

  // Trailing Volt-Lime Wing-Pods (`1..4`)
  if (st.mode === 'focus' && !shows(OVERHAUL_FEATURE.lanes, st) && !shows(OVERHAUL_FEATURE.behavior, st)) return;
  for (const pod of sim.pods) {
    const x = L(pod.x);
    const y = L(pod.y);
    if (ghost) {
      ctx.fillStyle = GHOST_FILL;
      ctx.fillRect(x - 1, y - 1, 2, 2);
      continue;
    }
    ctx.fillStyle = '#0b0d1a';
    ctx.fillRect(x - 2, y - 1, 5, 3);
    ctx.fillStyle = '#529206';
    ctx.fillRect(x - 1, y, 3, 1);
    ctx.fillStyle = pod.snapped ? '#eeff96' : '#a8f000';
    ctx.fillRect(x - 1, y - 1, 3, 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y - 1, 1, 1);
  }
}

/** N3 `ORBIT`: dotted ring track around the ship + per-variant orbiter pips. */
function drawOrbit(ctx: CanvasRenderingContext2D, sim: PatternSim, st: DrawStyle): void {
  const o = sim.spec.orbit;
  if (o === null || !shows(OVERHAUL_FEATURE.orbit, st)) return;
  const cx = L(sim.playerX);
  const cy = L(sim.playerY);
  const r = Math.max(4, L(o.radiusPx));
  const ghost = st.mode === 'ghost';
  ctx.fillStyle = ghost ? GHOST_FAINT : 'rgba(234, 246, 255, 0.3)';
  dottedRing(ctx, cx, cy, r, 3);
  for (const orb of sim.orbiters()) {
    const x = L(orb.x);
    const y = L(orb.y);
    if (ghost) {
      ctx.fillStyle = GHOST_FILL;
      ctx.fillRect(x, y, 1, 1);
      continue;
    }
    if (st.mode === 'focus') {
      ctx.fillStyle = NEW_GLOW;
      ctx.fillRect(x - 2, y - 2, 5, 5);
    }
    switch (o.variant) {
      case 'blades':
        ctx.fillStyle = '#3fd6f0';
        ctx.fillRect(x - 1, y, 3, 1);
        ctx.fillRect(x, y - 1, 1, 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, 1, 1);
        break;
      case 'aegis':
        ctx.fillStyle = '#566272';
        ctx.fillRect(x - 1, y - 1, 3, 3);
        ctx.fillStyle = '#f2ca38';
        ctx.fillRect(x - 1, y, 3, 1);
        ctx.fillStyle = '#fff8dc';
        ctx.fillRect(x, y - 1, 1, 1);
        break;
      case 'escort':
        ctx.fillStyle = '#b8ef3a';
        ctx.fillRect(x - 1, y, 3, 1);
        ctx.fillStyle = '#f7ffd6';
        ctx.fillRect(x, y - 1, 1, 1);
        break;
      case 'relay':
        ctx.fillStyle = '#1c4ba8';
        ctx.fillRect(x - 1, y - 1, 3, 3);
        ctx.fillStyle = '#4294ff';
        ctx.fillRect(x - 1, y, 3, 1);
        ctx.fillRect(x, y - 1, 1, 3);
        ctx.fillStyle = '#eaf6ff';
        ctx.fillRect(x, y, 1, 1);
        break;
      case 'whirls':
        ctx.fillStyle = '#c4280c';
        ctx.fillRect(x - 1, y - 1, 3, 3);
        ctx.fillStyle = ((sim.tick >> 2) & 1) === 0 ? '#ff8c1c' : NEW_GOLD;
        ctx.fillRect(x, y, 1, 1);
        break;
    }
  }
}

/** Jagged 1 px bolt between two logical points (Tesla pylon arcs / Wildfire leaps). */
function drawBolt(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, seed: number, jag: boolean): void {
  const steps = Math.max(1, Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)));
  for (let i = 0; i <= steps; i++) {
    if (!jag && (i & 1) === 1) continue;
    const t = i / steps;
    const j = jag && i > 0 && i < steps ? (((i + seed) & 3) === 0 ? 1 : ((i + seed) & 3) === 2 ? -1 : 0) : 0;
    ctx.fillRect(Math.round(x0 + (x1 - x0) * t + j), Math.round(y0 + (y1 - y0) * t), 1, 1);
  }
}

function drawSparks(ctx: CanvasRenderingContext2D, sim: PatternSim, st: DrawStyle = NORMAL): void {
  for (const sp of sim.sparks) {
    if (st.mode === 'focus' && !shows(sp.feature, st)) continue;
    const k = 1 - sp.age / SPARK_LIFE;
    const x = L(sp.x);
    const y = L(sp.y);
    switch (sp.kind) {
      case 'hit':
        ctx.fillStyle = k > 0.5 ? '#ffffff' : HUE[sim.weaponId];
        ctx.fillRect(x - 1, y, 3, 1);
        ctx.fillRect(x, y - 1, 1, 3);
        break;
      case 'flamer_boil': {
        drawBoilingCrown(ctx, x, y, sim.tick, sp.age, k > 0.45);
        break;
      }
      case 'flak_wall': {
        // Iron Bastion hard-wall flak airburst: crisp brass-white shock ring + tungsten flash right at the 150–180 px cap
        const rMax = Math.max(2, L(sp.r ?? 10));
        const r = Math.max(1, Math.round(rMax * (0.35 + 0.65 * (1 - k))));
        drawPixelRing(ctx, x, y, r, k > 0.55 ? '#fff8dc' : '#f2ca38');
        if (sp.age < 3) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x, y, 1, 1);
        }
        break;
      }
      case 'splash': {
        const r = 2 + Math.round((1 - k) * 4);
        ctx.fillStyle = sim.weaponId === 'wpn_flame' ? 'rgba(232, 196, 104, 0.65)' : 'rgba(63, 214, 240, 0.6)';
        ctx.fillRect(x - r, y, 1, 1);
        ctx.fillRect(x + r, y, 1, 1);
        ctx.fillRect(x, y - r, 1, 1);
        ctx.fillRect(x, y + r, 1, 1);
        break;
      }
      case 'arc': {
        ctx.fillStyle = sim.weaponId === 'wpn_seeker' ? '#eeff96' : '#b8ffd4';
        drawBolt(ctx, x, y, L(sp.x2), L(sp.y2), sp.age + sim.tick, true);
        break;
      }
      case 'catch_glint': {
        // Kinetic Chakram bright Cobalt-White catch glint around the plane
        const r = 2 + Math.round((1 - k) * 5);
        drawPixelRing(ctx, x, y, r, k > 0.5 ? '#eaf6ff' : '#8cc4ff');
        if (sp.age < 4) {
          ctx.fillStyle = '#eaf6ff';
          ctx.fillRect(x - 3, y, 7, 1);
          ctx.fillRect(x, y - 3, 1, 7);
        }
        break;
      }
      case 'saw_spark': {
        // Apex Saw grinding sparks around hovering chakram
        const r = 2 + (sp.age >> 2);
        ctx.fillStyle = k > 0.5 ? '#eaf6ff' : '#8cc4ff';
        for (const [dx, dy] of STAR8) ctx.fillRect(x + dx * r, y + dy * r, 1, 1);
        break;
      }
      case 'snap_burst': {
        // Brake Snap volt shockwave ring on pod snap
        const rMax = Math.max(3, L(sp.r ?? 15));
        drawPixelRing(ctx, x, y, Math.max(1, Math.round(rMax * (1 - k * 0.6))), k > 0.5 ? '#eeff96' : '#a8f000');
        break;
      }
      case 'cutter_zap': {
        ctx.fillStyle = k > 0.5 ? '#eeff96' : '#a8f000';
        drawBolt(ctx, x, y, L(sp.x2), L(sp.y2), sp.age + sim.tick, true);
        break;
      }
      case 'parry_flash': {
        ctx.fillStyle = k > 0.5 ? '#eaf6ff' : '#4294ff';
        ctx.fillRect(x - 2, y, 5, 1);
        ctx.fillRect(x, y - 2, 1, 5);
        break;
      }
      case 'burn':
        break;
      case 'fuse_pop': {
        // N1 detonation node: white-hot core + 8-point gold star expanding outward
        const r = 1 + (sp.age >> 2);
        if (sp.age < 3) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x - 1, y - 1, 3, 3);
        }
        ctx.fillStyle = k > 0.5 ? NEW_GOLD : HUE[sim.weaponId];
        for (const [dx, dy] of STAR8) ctx.fillRect(x + dx * r, y + dy * r, 1, 1);
        break;
      }
      case 'cluster_blast':
      case 'plume': {
        const rMax = Math.max(2, L(sp.r ?? 12));
        const r = Math.max(1, Math.round(rMax * (0.35 + 0.65 * (1 - k))));
        drawPixelRing(ctx, x, y, r, k > 0.55 ? NEW_GOLD : HUE[sim.weaponId]);
        if (sp.age < 2) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x - 1, y - 1, 3, 3);
        }
        break;
      }
      case 'anchor_plant': {
        const r = Math.max(2, L(sp.r ?? 9));
        drawPixelRing(ctx, x, y, Math.max(1, Math.round(r * k)), sp.age < 3 ? '#ffffff' : NEW_GOLD);
        break;
      }
      case 'tesla':
        ctx.fillStyle = k > 0.5 ? '#e8fff0' : '#2ee58d';
        drawBolt(ctx, x, y, L(sp.x2), L(sp.y2), sp.age + sim.tick, true);
        break;
      case 'leap':
        ctx.fillStyle =
          sim.weaponId === 'wpn_flame'
            ? (k > 0.5 ? '#e8c468' : '#d4a84b')
            : (k > 0.5 ? NEW_GOLD : '#ff8c1c');
        drawBolt(ctx, x, y, L(sp.x2), L(sp.y2), sp.age, false);
        break;
    }
  }
}

const STAR8: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

/** 2× atlas px per preview px (`2` per logical px × `PREVIEW_DIV`). */
const MINI_DIV = 2 * PREVIEW_DIV;
/** Coverage threshold (of `MINI_DIV²` samples) for a mini-silhouette pixel. */
const MINI_MIN_COVER = 10;

export interface MiniSilhouette {
  readonly w: number;
  readonly h: number;
  /** `[row, x0, x1)` scanline spans in preview px, relative to the top-left of the `w × h` box. */
  readonly spans: readonly (readonly [number, number, number])[];
}

const miniCache = new Map<WeaponId, MiniSilhouette>();

/** True-scale preview silhouette of a weapon-bound plane, box-downsampled from the 2× `PLANE_HULLS` mask. */
export function planeMiniSilhouette(weaponId: WeaponId): MiniSilhouette {
  const hit = miniCache.get(weaponId);
  if (hit) return hit;
  const mask = rasterizePlaneMask(weaponId);
  const w = Math.ceil(mask.w / MINI_DIV);
  const h = Math.ceil(mask.h / MINI_DIV);
  // Centre the downsample grid on the sprite (hitbox) centre.
  const ox = Math.floor((w * MINI_DIV - mask.w) / 2);
  const oy = Math.floor((h * MINI_DIV - mask.h) / 2);
  const spans: (readonly [number, number, number])[] = [];
  for (let j = 0; j < h; j++) {
    let start = -1;
    for (let i = 0; i <= w; i++) {
      let on = false;
      if (i < w) {
        let cover = 0;
        for (let dy = 0; dy < MINI_DIV; dy++) {
          const my = j * MINI_DIV + dy - oy;
          if (my < 0 || my >= mask.h) continue;
          for (let dx = 0; dx < MINI_DIV; dx++) {
            const mx = i * MINI_DIV + dx - ox;
            if (mx >= 0 && mx < mask.w && mask.data[my * mask.w + mx] === 1) cover++;
          }
        }
        on = cover >= MINI_MIN_COVER;
      }
      if (on && start < 0) start = i;
      else if (!on && start >= 0) {
        spans.push([j, start, i]);
        start = -1;
      }
    }
  }
  const out: MiniSilhouette = { w, h, spans };
  miniCache.set(weaponId, out);
  return out;
}

function drawPixelDiamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  ctx.fillStyle = color;
  for (let k = 0; k <= r; k++) {
    const dx = k;
    const dy = r - k;
    ctx.fillRect(cx + dx, cy - dy, 1, 1);
    ctx.fillRect(cx - dx, cy - dy, 1, 1);
    ctx.fillRect(cx + dx, cy + dy, 1, 1);
    ctx.fillRect(cx - dx, cy + dy, 1, 1);
  }
}

/** Cobalt Glaive (`wpn_chakram`) Kinetic Tempo ring around ship + off-lane return catch-pocket diamond (fillRect-only). */
function drawChakramCues(ctx: CanvasRenderingContext2D, sim: PatternSim, st: DrawStyle): void {
  if (sim.weaponId !== 'wpn_chakram' || st.mode === 'ghost') return;
  const sx = L(sim.playerX);
  const sy = L(sim.playerY);

  // Kinetic Tempo ring + 1..5 stack ticks around ship
  const stacks = sim.catchChainStacks;
  if (stacks > 0) {
    const r = 6;
    ctx.fillStyle = 'rgba(66, 148, 255, 0.35)';
    dottedRing(ctx, sx, sy, r, 2);
    const ringColor = stacks >= 4 ? '#eaf6ff' : '#8cc4ff';
    drawPixelRing(ctx, sx, sy, r, ringColor);
    ctx.fillStyle = '#eaf6ff';
    for (let s = 0; s < stacks; s++) {
      const a = Math.PI / 2 + (s - (stacks - 1) * 0.5) * 0.45;
      ctx.fillRect(Math.round(sx + Math.cos(a) * (r + 1)), Math.round(sy + Math.sin(a) * (r + 1)), 1, 1);
    }
  }

  // Catch-pocket diamond for up to 2 nearest off-lane incoming returning core blades
  const curvePull = sim.chakramRanks[1] >= 1;
  let dy0 = Infinity;
  let dy1 = Infinity;
  let lx0 = 0;
  let lx1 = 0;
  let count = 0;
  for (const s of sim.shots) {
    if ((s.kind !== 'chakram_disc' && s.kind !== 'chakram_glaive') || s.returnPhase !== 2 || s.vy <= 0) continue;
    if (s.shotClass > 1 && s.shotClass !== 4) continue;
    const dy = sim.playerY - s.y;
    if (dy <= 6 || (curvePull && dy > 52)) continue;
    const landX = s.x + (s.vx / s.vy) * dy;
    if (landX < 8 || landX > PLAYFIELD_W_PX - 8 || Math.abs(landX - sim.playerX) <= 10) continue;
    if (dy < dy0) {
      if (count > 0) {
        dy1 = dy0;
        lx1 = lx0;
        count = 2;
      } else {
        count = 1;
      }
      dy0 = dy;
      lx0 = landX;
    } else if (dy < dy1) {
      dy1 = dy;
      lx1 = landX;
      count = 2;
    }
  }
  for (let i = 0; i < count; i++) {
    const lx = L(i === 0 ? lx0 : lx1);
    drawPixelDiamond(ctx, lx, sy, 3, '#0b0d1a');
    drawPixelDiamond(ctx, lx, sy, 2, '#eaf6ff');
    ctx.fillStyle = '#8cc4ff';
    ctx.fillRect(lx - 1, sy, 3, 1);
  }
}

function drawShip(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  const x = L(sim.playerX);
  const y = L(sim.playerY);
  const mini = planeMiniSilhouette(sim.weaponId);
  const left = x - (mini.w >> 1);
  const top = y - (mini.h >> 1);
  const hullHue = SHIP_HULL_HUE[sim.weaponId];
  ctx.fillStyle = hullHue.body;
  for (const [row, x0, x1] of mini.spans) ctx.fillRect(left + x0, top + row, x1 - x0, 1);
  // Subtle D-100 signature nose & wingtip trim
  ctx.fillStyle = hullHue.trim;
  ctx.fillRect(x, top, 1, 1);
  if (mini.w >= 5) {
    ctx.fillRect(left, y, 1, 1);
    ctx.fillRect(left + mini.w - 1, y, 1, 1);
  }
  // Lv 4-6 Fire Shark Flamer: twin glowing wingtip ignition bulbs
  if (sim.weaponId === 'wpn_flamer' && sim.level >= 4) {
    const pulse = (sim.tick >> 2) & 1;
    ctx.fillStyle = '#c4280c';
    ctx.fillRect(x - 5, y, 3, 3);
    ctx.fillRect(x + 3, y, 3, 3);
    ctx.fillStyle = pulse === 0 ? '#ff8c1c' : '#ffd652';
    ctx.fillRect(x - 4, y + 1, 1, 1);
    ctx.fillRect(x + 4, y + 1, 1, 1);
    if (sim.level >= 6) {
      ctx.fillStyle = '#fff6d4';
      ctx.fillRect(x - 4, y, 1, 1);
      ctx.fillRect(x + 4, y, 1, 1);
    }
  }
  ctx.fillStyle = '#e03c3c';
  ctx.fillRect(x, y, 1, 1); // hitbox core
}

function drawTierFlash(ctx: CanvasRenderingContext2D, sim: PatternSim, flashTicks: number): void {
  if (flashTicks <= 0) return;
  const x = L(sim.playerX);
  const y = L(sim.playerY);
  const progress = 1 - flashTicks / TIER_FLASH_TICKS;
  const r = 4 + Math.round(progress * 11);
  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = Math.max(0.18, (1 - progress) * 0.85);
  drawPixelRing(ctx, x, y, r, sim.level >= MAX_WEAPON_LEVEL ? '#ffd652' : HUE[sim.weaponId]);
  if (sim.level >= MAX_WEAPON_LEVEL && r > 6) {
    drawPixelRing(ctx, x, y, r - 3, HUE[sim.weaponId]);
  }
  ctx.globalAlpha = prevAlpha;
}

function drawRuler(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  const hue = HUE[sim.weaponId];
  const x = PREVIEW_W - 3;
  const bottom = L(PREVIEW_PLAYER_Y);
  const top = Math.max(0, L(PREVIEW_PLAYER_Y - sim.reach.px));
  ctx.fillStyle = '#1a2431';
  ctx.fillRect(x - 1, 0, 4, PREVIEW_H);
  ctx.fillStyle = hue;
  ctx.fillRect(x, top, 2, bottom - top + 1);
  // 10% ticks of the full 360 px playfield height
  ctx.fillStyle = '#05090e';
  for (let i = 1; i < 10; i++) {
    const ty = PREVIEW_H - Math.round((PREVIEW_H * i) / 10);
    if (ty > top && ty < bottom) ctx.fillRect(x, ty, 2, 1);
  }
  // Reach cap bracket + dashed hard-cap range line across the field
  ctx.fillStyle = sim.weaponId === 'wpn_flame' ? '#fff099' : '#ffffff';
  ctx.fillRect(x - 2, top, 5, 1);
  if (top > 0) {
    for (let px = 0; px < PREVIEW_W - 5; px += 4) {
      ctx.fillStyle = sim.weaponId === 'wpn_flame' && ((px >> 2) & 1) === 1 ? '#fff099' : hue;
      ctx.fillRect(px, top, 2, 1);
    }
  }
}

/** Style of the live (non-ghost) pass: `focus` when a before/after diff is shown, else `normal`. */
const liveStyle = (newFeatures: number): DrawStyle => (newFeatures !== 0 ? { mode: 'focus', newFeatures } : NORMAL);

function drawFrame(
  ctx: CanvasRenderingContext2D,
  sim: PatternSim,
  ghost: PatternSim | null,
  tierFlashTicks = 0,
  newFeatures = 0,
): void {
  const st = liveStyle(newFeatures);
  drawBackdrop(ctx, sim);
  drawRuler(ctx, sim);
  if (ghost) {
    drawSurgeUnderlay(ctx, ghost, GHOST);
    drawAnchors(ctx, ghost, GHOST);
    drawShots(ctx, ghost, GHOST);
  }
  drawSurgeUnderlay(ctx, sim, st);
  drawAnchors(ctx, sim, st);
  drawTargets(ctx, sim);
  drawShots(ctx, sim, st);
  drawSparks(ctx, sim, st);
  drawSurgeOverlay(ctx, sim, st);
  if (ghost) drawWingPodsAndLinks(ctx, ghost, GHOST);
  drawWingPodsAndLinks(ctx, sim, st);
  drawChakramCues(ctx, sim, st);
  drawShip(ctx, sim);
  if (ghost) drawOrbit(ctx, ghost, GHOST);
  drawOrbit(ctx, sim, st);
  if (tierFlashTicks > 0) drawTierFlash(ctx, sim, tierFlashTicks);
}

/** Long-exposure still: several ticks layered with rising opacity (reduced motion / reduced flash). */
function drawLongExposure(
  ctx: CanvasRenderingContext2D,
  ref: PatternRef,
  ghostRef: PatternRef | null,
  suppressFlash = false,
  newFeatures = 0,
): void {
  const st = liveStyle(newFeatures);
  const sim = makeSim(ref);
  const ghost = ghostRef ? makeSim(ghostRef) : null;
  drawBackdrop(ctx, sim);
  drawRuler(ctx, sim);
  if (ghost) {
    drawSurgeUnderlay(ctx, ghost, GHOST);
    drawAnchors(ctx, ghost, GHOST);
  }
  drawSurgeUnderlay(ctx, sim, st);
  drawAnchors(ctx, sim, st);
  const exposures = 5;
  for (let i = 0; i < exposures; i++) {
    sim.advance(4);
    ghost?.advance(4);
    ctx.globalAlpha = 0.3 + (0.7 * (i + 1)) / exposures;
    if (ghost) drawShots(ctx, ghost, GHOST);
    drawShots(ctx, sim, st);
  }
  ctx.globalAlpha = 1;
  drawTargets(ctx, sim, suppressFlash);
  if (!suppressFlash) drawSparks(ctx, sim, st);
  drawSurgeOverlay(ctx, sim, st);
  if (ghost) drawWingPodsAndLinks(ctx, ghost, GHOST);
  drawWingPodsAndLinks(ctx, sim, st);
  drawChakramCues(ctx, sim, st);
  drawShip(ctx, sim);
  if (ghost) drawOrbit(ctx, ghost, GHOST);
  drawOrbit(ctx, sim, st);
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

export function ShotPatternPreview(p: ShotPatternPreviewProps) {
  const scale = p.scale ?? 2;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [internalPinned, setInternalPinned] = useState<PreviewLevel | null>(null);
  const pinned = p.pinnedLevel !== undefined ? p.pinnedLevel : internalPinned;
  const setPinnedLevel = (next: PreviewLevel | null): void => {
    if (p.pinnedLevel === undefined) setInternalPinned(next);
    p.onPinnedLevelChange?.(next);
  };
  const [morph, setMorph] = useState<PreviewLevel | null>(null);
  const [tierUpPulse, setTierUpPulse] = useState(false);
  const prevLevelRef = useRef<PreviewLevel | null>(null);
  /** Advances and draws one display frame of the current sim (`null` = nothing to animate). */
  const stepFrameRef = useRef<((elapsedMs: number) => void) | null>(null);
  const tierFlashRef = useRef(0);
  const flamerPhaseRef = useRef<{ weaponId: WeaponId; level: PreviewLevel; flamerTick: number } | null>(null);
  const cycleStateRef = useRef<{ weaponId: WeaponId; baseLevel: PreviewLevel; lv: PreviewLevel; maxHold: number } | null>(null);

  const baseLevel = Math.max(1, Math.min(MAX_WEAPON_LEVEL, Math.floor(p.level))) as PreviewLevel;
  const level: PreviewLevel = pinned ?? morph ?? baseLevel;
  const compare = p.compare ?? null;
  // Before/after Overhaul ghost: base build faint, newly unlocked families bright (only without an explicit `compare`).
  const beforeAfter = p.previewUpgradeMask !== undefined && p.previewUpgradeMask !== null;
  const baseMask = p.baseUpgradeMask ?? p.upgradeMask ?? 0;
  const upgradeMask = beforeAfter ? (p.previewUpgradeMask ?? 0) : (p.upgradeMask ?? 0);
  const delta = useMemo(
    () => (beforeAfter ? overhaulDelta(p.weaponId, baseMask, upgradeMask) : null),
    [beforeAfter, p.weaponId, baseMask, upgradeMask],
  );
  const newFeatures = compare === null && delta !== null ? delta.newFeatures : 0;
  const hasDelta = delta !== null && delta.changedFamilies !== 0;
  const compareKey = compare
    ? `${compare.weaponId}:${compare.level}:${compare.upgradeMask ?? 0}`
    : newFeatures !== 0
      ? `base:${p.weaponId}:${level}:${baseMask}`
      : '';
  const osReducedMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
  const staticMode = shouldRenderStaticPreview(p.reducedFlash, osReducedMotion);
  const hidden = useSyncExternalStore(subscribeVisibility, isDocumentHidden, () => false);
  const suspended = hidden || p.paused === true;

  // Auto-morph / ambient cycle Lv 1 <-> Lv 6 (paused when pinned or static/reducedFlash).
  const activeMorph = p.autoMorph === true && p.active === true;
  const cycling = pinned === null && !staticMode && (activeMorph || p.ambientCycle === true);
  useEffect(() => {
    if (!cycling) {
      cycleStateRef.current = null;
      setMorph(null);
      return;
    }
    const prev = cycleStateRef.current;
    const sameCycle = prev !== null && prev.weaponId === p.weaponId && prev.baseLevel === baseLevel;
    let lv: PreviewLevel = sameCycle ? prev.lv : baseLevel;
    let maxHold = sameCycle ? prev.maxHold : 0;
    cycleStateRef.current = { weaponId: p.weaponId, baseLevel, lv, maxHold };
    if (!sameCycle) setMorph(null);
    if (suspended) return; // keep the level shown and resume the cycle from it
    let interval: ReturnType<typeof setInterval> | undefined;
    const stepMs = activeMorph ? MORPH_STEP_MS : AMBIENT_STEP_MS;
    // Each level rebuilds the pattern sim, so neighbouring ambient cards take turns instead of stalling one frame.
    const stagger = (Math.max(0, WEAPON_PLANE_ORDER.indexOf(p.weaponId)) * AMBIENT_STEP_MS) / WEAPON_PLANE_ORDER.length;
    const delayMs = activeMorph ? MORPH_DELAY_MS : AMBIENT_STEP_MS + stagger;

    const advanceLevel = (): void => {
      if (lv >= MAX_WEAPON_LEVEL) {
        if (maxHold < MAX_HOLD_STEPS) {
          maxHold++;
          cycleStateRef.current = { weaponId: p.weaponId, baseLevel, lv, maxHold };
          return;
        }
        maxHold = 0;
        lv = 1;
        cycleStateRef.current = { weaponId: p.weaponId, baseLevel, lv, maxHold };
        setMorph(lv);
        return;
      }
      lv = (lv + 1) as PreviewLevel;
      cycleStateRef.current = { weaponId: p.weaponId, baseLevel, lv, maxHold };
      setMorph(lv);
    };

    const delay = setTimeout(() => {
      advanceLevel();
      interval = setInterval(advanceLevel, stepMs);
    }, delayMs);

    return () => {
      clearTimeout(delay);
      if (interval !== undefined) clearInterval(interval);
    };
  }, [cycling, suspended, activeMorph, baseLevel, p.weaponId]);

  // Subtle tier-up ring flash when morphing Lv N -> Lv N+1 (suppressed under reducedFlash/reducedMotion).
  useEffect(() => {
    const prev = prevLevelRef.current ?? level;
    prevLevelRef.current = level;
    if (staticMode || level <= prev) {
      tierFlashRef.current = 0;
      setTierUpPulse(false);
      return;
    }
    tierFlashRef.current = TIER_FLASH_TICKS;
    setTierUpPulse(true);
    const t = setTimeout(() => setTierUpPulse(false), 280);
    return () => clearTimeout(t);
  }, [level, staticMode]);

  const onLevelChange = p.onLevelChange;
  useEffect(() => {
    onLevelChange?.(level);
  }, [level, onLevelChange]);

  const ref = useMemo<PatternRef>(() => ({ weaponId: p.weaponId, level, upgradeMask }), [p.weaponId, level, upgradeMask]);
  const ghostRef = useMemo<PatternRef | null>(
    () => compare ?? (newFeatures !== 0 ? { weaponId: p.weaponId, level, upgradeMask: baseMask } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- compareKey captures `compare` / the base ghost structurally
    [compareKey],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canAnimateCanvas()) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform?.(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;

    if (ref.weaponId !== 'wpn_flamer') {
      flamerPhaseRef.current = null;
    }

    if (staticMode) {
      drawLongExposure(ctx, ref, ghostRef, Boolean(p.reducedFlash), newFeatures);
      return;
    }

    const preservedFlamer =
      ref.weaponId === 'wpn_flamer' && flamerPhaseRef.current?.weaponId === 'wpn_flamer'
        ? { flamerTick: flamerPhaseRef.current.flamerTick, level: flamerPhaseRef.current.level }
        : undefined;
    const sim = makeSim(ref, preservedFlamer);
    if (ref.weaponId === 'wpn_flamer') {
      flamerPhaseRef.current = { weaponId: ref.weaponId, level: sim.level, flamerTick: sim.flamerTick };
    }
    // Keep a same-weapon ghost in Flamer sweep phase with the live sim (before/after tendrils overlap exactly).
    const ghost = ghostRef ? makeSim(ghostRef, ghostRef.weaponId === ref.weaponId ? preservedFlamer : undefined) : null;
    drawFrame(ctx, sim, ghost, tierFlashRef.current, newFeatures);
    let acc = 0;
    const tickMs = 1000 / 60;
    stepFrameRef.current = (elapsedMs) => {
      acc += Math.min(100, elapsedMs);
      let steps = 0;
      while (acc >= tickMs && steps < 4) {
        sim.step();
        ghost?.step();
        if (tierFlashRef.current > 0) tierFlashRef.current--;
        acc -= tickMs;
        steps++;
      }
      if (steps > 0) {
        if (sim.weaponId === 'wpn_flamer') {
          flamerPhaseRef.current = { weaponId: sim.weaponId, level: sim.level, flamerTick: sim.flamerTick };
        }
        drawFrame(ctx, sim, ghost, tierFlashRef.current, newFeatures);
      }
    };
    return () => {
      stepFrameRef.current = null;
      if (sim.weaponId === 'wpn_flamer') {
        flamerPhaseRef.current = { weaponId: sim.weaponId, level: sim.level, flamerTick: sim.flamerTick };
      }
    };
  }, [ref, ghostRef, scale, staticMode, p.reducedFlash, newFeatures]);

  // Separate from the sim above, so pausing and resuming continues the same pattern.
  useEffect(() => {
    if (suspended || staticMode || !canAnimateCanvas()) return;
    let last = performance.now();
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame);
      stepFrameRef.current?.(now - last);
      last = now;
    };
    let raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [suspended, staticMode]);

  const reach = useMemo(() => weaponReach(p.weaponId, level), [p.weaponId, level]);
  const topPct = (Math.max(0, PREVIEW_PLAYER_Y - reach.px) * 100) / (PREVIEW_H * PREVIEW_DIV);
  const name = WEAPON_PLANES[p.weaponId].displayName;
  const isMax = level >= MAX_WEAPON_LEVEL;
  const newChips =
    hasDelta && delta !== null
      ? delta.addedSignatures.length > 0
        ? delta.addedSignatures.map((sig) => ({ key: sig.cardId + sig.tag, short: sig.short, full: sig.label, tag: sig.tag }))
        : delta.addedCards.map((card) => ({ key: card.id, short: card.title.toUpperCase(), full: card.title, tag: 'STANDARD' }))
      : [];
  const overhaulAria = newChips.length > 0 ? `, overhaul preview adds ${newChips.map((c) => c.full).join(', ')}` : '';

  return (
    <div
      className={cx('fs-spp', `is-${p.weaponId}`, p.active === true && 'is-active', p.className)}
      data-testid={p.testId}
      data-level={level}
      data-pinned={pinned === null ? 'auto' : String(pinned)}
      data-static={staticMode ? 'true' : 'false'}
      data-reach={reach.pct}
      data-overhaul={beforeAfter ? 'before-after' : undefined}
      data-overhaul-new={newChips.length > 0 ? newChips.map((c) => c.tag).join(' ') : undefined}
      style={{ ['--spp-w' as string]: `${PREVIEW_W * scale}px`, ['--spp-h' as string]: `${PREVIEW_H * scale}px` }}
    >
      <div className="fs-spp-view">
        <canvas
          ref={canvasRef}
          className="fs-pixel"
          width={PREVIEW_W * scale}
          height={PREVIEW_H * scale}
          role="img"
          aria-label={`${name} level ${level} firing pattern, reach ${reach.pct}% of the screen${overhaulAria}`}
        />
        <span className="fs-spp-reach" style={{ top: `${topPct}%` }} aria-hidden="true">
          REACH {reach.pct}%
        </span>
        <span className={cx('fs-spp-lv', isMax && 'is-max', tierUpPulse && !staticMode && 'is-tierup')} aria-hidden="true">
          {isMax ? 'LV 6 MAX' : `LV ${level}`}
        </span>
        {newChips.length > 0 && (
          <span className="fs-spp-ovh" data-testid={p.testId ? `${p.testId}-ovh` : undefined} aria-hidden="true">
            {newChips.slice(0, 3).map((c) => (
              <i key={c.key} data-tag={c.tag} title={c.full}>
                + {c.short}
              </i>
            ))}
          </span>
        )}
        {p.levelCue != null && p.levelCue.length > 0 && (
          <span className="fs-spp-cue" data-testid={p.testId ? `${p.testId}-cue` : undefined}>
            {p.levelCue}
          </span>
        )}
      </div>
      {p.showLevelPills === true && (
        <div className="fs-spp-pills" role="group" aria-label={`${name} preview weapon level`}>
          {PREVIEW_LEVELS.map((lv) => {
            const isPinnedHere = pinned === lv;
            return (
              <button
                key={lv}
                type="button"
                tabIndex={-1}
                className={cx('fs-spp-pill', lv === level && 'is-on', isPinnedHere && 'is-pinned')}
                aria-pressed={lv === level}
                aria-label={`Preview ${name} level ${lv}${isPinnedHere ? ' (pinned, activate to return to auto)' : ''}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setPinnedLevel(pinned === lv ? null : lv);
                }}
              >
                {lv}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
