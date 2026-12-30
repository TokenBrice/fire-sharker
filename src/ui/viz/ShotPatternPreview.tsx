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
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { WeaponId } from '@content/types';
import { rasterizePlaneMask } from '@content/planeHulls';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { MAX_WEAPON_LEVEL, PLAYFIELD_W_PX } from '@sim/constants';
import {
  PREVIEW_DIV,
  PREVIEW_H,
  PREVIEW_PLAYER_X,
  PREVIEW_PLAYER_Y,
  PREVIEW_TARGET_R,
  PREVIEW_W,
  PatternSim,
  SPARK_LIFE,
  beamCoreHalfWidth,
  flamerInitialTickForPrewarm,
  weaponReach,
  type PreviewLevel,
  type PreviewShot,
} from './patternModel';
import { cx } from '../kit';
import './viz.css';

export interface ShotPatternPreviewProps {
  readonly weaponId: WeaponId;
  readonly level: number;
  /** Card is focused / hovered (drives faster `autoMorph` cadence). */
  readonly active?: boolean;
  /** Climb Lv 1 -> Lv 6 while active. */
  readonly autoMorph?: boolean;
  /** Ambiently cycle Lv 1 <-> Lv 6 even when unfocused (Flight Deck showcase). */
  readonly ambientCycle?: boolean;
  readonly onLevelChange?: (level: PreviewLevel) => void;
  /** In-game Reduced Flash setting: switches to static long-exposure without hit flashes or rAF strobes. */
  readonly reducedFlash?: boolean;
  /** Freeze the animation and level cycle, e.g. while a full-screen curtain covers the preview. */
  readonly paused?: boolean;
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

/** Dotted pixel ring (every `gap`-th sample lit). */
function dottedRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, gap: number): void {
  const n = Math.max(8, Math.round(Math.PI * 2 * r));
  for (let k = 0; k < n; k++) {
    if (k % gap !== 0) continue;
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

/** A prewarmed sim; `flamerTick` carries the Flamer sweep phase over from the previous level. */
function makeSim(weaponId: WeaponId, level: number, flamerTick?: number): PatternSim {
  const initialFlamerTick =
    weaponId === 'wpn_flamer' && flamerTick !== undefined ? flamerInitialTickForPrewarm(level, flamerTick, PREWARM_TICKS) : undefined;
  return new PatternSim({ weaponId, level, ...(initialFlamerTick !== undefined ? { initialFlamerTick } : {}) }).advance(PREWARM_TICKS);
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
function drawFlamerTendrils(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  const byTendril = new Map<number, PreviewShot[]>();
  for (const s of sim.shots) {
    const list = byTendril.get(s.tendrilIdx);
    if (list) list.push(s);
    else byTendril.set(s.tendrilIdx, [s]);
  }

  for (const [tendrilIdx, segs] of byTendril) {
    segs.sort((a, b) => a.age - b.age);
    const isCore = segs[0]!.kind === 'flamer_core';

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

function drawShots(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  if (sim.weaponId === 'wpn_flamer') {
    drawFlamerTendrils(ctx, sim);
    return;
  }
  const hue = HUE[sim.weaponId];
  for (const s of sim.shots) {
    const x = L(s.x);
    const y = L(s.y);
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
      case 'chakram_disc': {
        const returning = s.returnPhase === 2;
        const hovering = s.returnPhase === 1;
        // Curved Electric Cobalt-Steel slipstream trail
        for (let ti = 0; ti < s.trail.length; ti++) {
          const pt = s.trail[ti]!;
          const frac = (ti + 1) / (s.trail.length + 1);
          ctx.fillStyle = returning
            ? `rgba(140, 196, 255, ${(0.22 + frac * 0.56).toFixed(2)})`
            : `rgba(66, 148, 255, ${(0.16 + frac * 0.42).toFixed(2)})`;
          ctx.fillRect(L(pt.x), L(pt.y), 1, 1);
        }
        const spin = ((sim.tick + s.lane) >> 1) & 1;
        // Spinning Kinetic Chakram disc (dark cobalt rim, electric cobalt ring, white-cobalt spinning notches)
        ctx.fillStyle = '#1c4ba8';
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
        break;
      }
    }
  }
}

/** Trailing Volt-Lime Wing-Pods (`1..4`). */
function drawWingPods(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  for (const pod of sim.pods) {
    const x = L(pod.x);
    const y = L(pod.y);
    ctx.fillStyle = '#0b0d1a';
    ctx.fillRect(x - 2, y - 1, 5, 3);
    ctx.fillStyle = '#529206';
    ctx.fillRect(x - 1, y, 3, 1);
    ctx.fillStyle = '#a8f000';
    ctx.fillRect(x - 1, y - 1, 3, 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y - 1, 1, 1);
  }
}

/** Full radius of the Iron Bastion flak ring (10 playfield px). */
const FLAK_RING_R = L(10);

function drawSparks(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  for (const sp of sim.sparks) {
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
        const r = Math.max(1, Math.round(FLAK_RING_R * (0.35 + 0.65 * (1 - k))));
        drawPixelRing(ctx, x, y, r, k > 0.55 ? '#fff8dc' : '#f2ca38');
        if (sp.age < 3) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x, y, 1, 1);
        }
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
    }
  }
}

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
function drawChakramCues(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  if (sim.weaponId !== 'wpn_chakram') return;
  const sx = L(sim.playerX);
  const sy = L(sim.playerY);

  // Kinetic Tempo ring + 1..5 stack ticks around ship
  const stacks = sim.tempoStacks;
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
  let dy0 = Infinity;
  let dy1 = Infinity;
  let lx0 = 0;
  let lx1 = 0;
  let count = 0;
  for (const s of sim.shots) {
    if (s.returnPhase !== 2 || s.vy <= 0 || s.shotClass > 1) continue;
    const dy = sim.playerY - s.y;
    if (dy <= 6) continue;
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

function drawFrame(ctx: CanvasRenderingContext2D, sim: PatternSim, tierFlashTicks = 0): void {
  drawBackdrop(ctx, sim);
  drawRuler(ctx, sim);
  drawTargets(ctx, sim);
  drawShots(ctx, sim);
  drawSparks(ctx, sim);
  drawWingPods(ctx, sim);
  drawChakramCues(ctx, sim);
  drawShip(ctx, sim);
  drawTierFlash(ctx, sim, tierFlashTicks);
}

/** Long-exposure still: several ticks layered with rising opacity (reduced motion / reduced flash). */
function drawLongExposure(ctx: CanvasRenderingContext2D, sim: PatternSim, suppressFlash = false): void {
  drawBackdrop(ctx, sim);
  drawRuler(ctx, sim);
  const exposures = 5;
  for (let i = 0; i < exposures; i++) {
    sim.advance(4);
    ctx.globalAlpha = 0.3 + (0.7 * (i + 1)) / exposures;
    drawShots(ctx, sim);
  }
  ctx.globalAlpha = 1;
  drawTargets(ctx, sim, suppressFlash);
  if (!suppressFlash) drawSparks(ctx, sim);
  drawWingPods(ctx, sim);
  drawChakramCues(ctx, sim);
  drawShip(ctx, sim);
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

export function ShotPatternPreview(p: ShotPatternPreviewProps) {
  const scale = p.scale ?? 2;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [morph, setMorph] = useState<PreviewLevel | null>(null);
  const [tierUpPulse, setTierUpPulse] = useState(false);
  const prevLevelRef = useRef<PreviewLevel | null>(null);
  /** Advances and draws one display frame of the current sim (`null` = nothing to animate). */
  const stepFrameRef = useRef<((elapsedMs: number) => void) | null>(null);
  const tierFlashRef = useRef(0);
  /** Last Flamer sweep tick, so a level change keeps the sweep phase (`null` for other weapons). */
  const flamerTickRef = useRef<number | null>(null);
  const cycleStateRef = useRef<{ weaponId: WeaponId; baseLevel: PreviewLevel; lv: PreviewLevel; maxHold: number } | null>(null);

  const baseLevel = Math.max(1, Math.min(MAX_WEAPON_LEVEL, Math.floor(p.level))) as PreviewLevel;
  const level: PreviewLevel = morph ?? baseLevel;
  const osReducedMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
  const staticMode = shouldRenderStaticPreview(p.reducedFlash, osReducedMotion);
  const hidden = useSyncExternalStore(subscribeVisibility, isDocumentHidden, () => false);
  const suspended = hidden || p.paused === true;

  // Auto-morph / ambient cycle Lv 1 <-> Lv 6 (paused when static/reducedFlash).
  const activeMorph = p.autoMorph === true && p.active === true;
  const cycling = !staticMode && (activeMorph || p.ambientCycle === true);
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

  const weaponId = p.weaponId;
  const suppressFlash = Boolean(p.reducedFlash);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canAnimateCanvas()) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform?.(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;

    if (weaponId !== 'wpn_flamer') flamerTickRef.current = null;
    if (staticMode) {
      drawLongExposure(ctx, makeSim(weaponId, level), suppressFlash);
      return;
    }

    const sim = makeSim(weaponId, level, flamerTickRef.current ?? undefined);
    const keepFlamerPhase = (): void => {
      if (weaponId === 'wpn_flamer') flamerTickRef.current = sim.flamerTick;
    };
    keepFlamerPhase();
    drawFrame(ctx, sim, tierFlashRef.current);
    let acc = 0;
    const tickMs = 1000 / 60;
    stepFrameRef.current = (elapsedMs) => {
      acc += Math.min(100, elapsedMs);
      let steps = 0;
      while (acc >= tickMs && steps < 4) {
        sim.step();
        if (tierFlashRef.current > 0) tierFlashRef.current--;
        acc -= tickMs;
        steps++;
      }
      if (steps > 0) {
        keepFlamerPhase();
        drawFrame(ctx, sim, tierFlashRef.current);
      }
    };
    return () => {
      stepFrameRef.current = null;
    };
  }, [weaponId, level, scale, staticMode, suppressFlash]);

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
  return (
    <div
      className={cx('fs-spp', `is-${p.weaponId}`, p.active === true && 'is-active', p.className)}
      data-testid={p.testId}
      data-level={level}
      data-static={staticMode ? 'true' : 'false'}
      data-reach={reach.pct}
      style={{ ['--spp-w' as string]: `${PREVIEW_W * scale}px`, ['--spp-h' as string]: `${PREVIEW_H * scale}px` }}
    >
      <div className="fs-spp-view">
        <canvas
          ref={canvasRef}
          className="fs-pixel"
          width={PREVIEW_W * scale}
          height={PREVIEW_H * scale}
          role="img"
          aria-label={`${name} level ${level} firing pattern, reach ${reach.pct}% of the screen`}
        />
        <span className="fs-spp-reach" style={{ top: `${topPct}%` }} aria-hidden="true">
          REACH {reach.pct}%
        </span>
        <span className={cx('fs-spp-lv', isMax && 'is-max', tierUpPulse && !staticMode && 'is-tierup')} aria-hidden="true">
          {isMax ? 'LV 6 MAX' : `LV ${level}`}
        </span>
      </div>
    </div>
  );
}
