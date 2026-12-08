/**
 * Fire Sharker v0.8 — Phase 1 Pilot 1× FX Bakery (`1 art px = 1 logical px`, `pixelScale: 1`).
 *
 * Code-painted FX behind `isV8ArtEnabled()` (IMPLEMENTATION_PLAN_V0.8.md §6 steps 1.4–1.5):
 *  1. 1989 Fire Shark Flamer (`wpn_flamer`) at full spec:
 *     - 4 width classes (`thin` 12×44, `med` 14×44, `wide` 17×44, `max` 20×44) × 8 scrolling body frames
 *       (14–20 logical px wide at Lv 4–6, solid scalloped crimson→orange→yellow→white-hot ribbon, zero alpha holes)
 *     - 4-frame boiling tip crowns (`lo` 22×22, `hi` 28×28, `super` 32×32)
 *     - 3-frame aircraft nozzle flares (`t1` 16×14, `t2` 22×18, `t3` 28×22) & 3-frame wingtip ignition bulbs (`14×14`)
 *     - Additive emissive core masks on white-hot/yellow hearts & nozzle cores
 *  2. Native-size multi-stage explosions (never 2×-upscaled, bold flat-shaded overlapping lobes, zero noise/dither):
 *     - Small: `24×24`, 8 frames (`2t/f`)
 *     - Medium: `44×44`, 10 frames (`2.4t/f`)
 *     - Large: `72×72`, 12 frames (`3t/f`)
 *     - Flash frames (`0..1` small, `0..2` med/lg) carry additive bloom emissive masks
 *
 * Pure deterministic typed-array bakery: zero PixiJS/DOM imports.
 */

import { FX, WEAPON, type RenderLayerId } from '../../palette';
import { Px2x, type BakedSprite2x } from './px2x';

const FM = WEAPON.flamer;

// Curated 8-colour Toaplan flame palette (D10: crimson -> orange -> yellow -> white-hot core).
// All tones come directly from Palette-Law-audited `WEAPON.flamer` + `FX.flashWhite`.
const FLAME_RIM = FM.crust; // 0x520b05 — deep dark crimson selective edge (pops over bright sand)
const FLAME_DEEP = FM.deep; // 0x9e240e — dark crimson shadow
const FLAME_RED = FM.outer; // 0xc4280c — scarlet-crimson outer flame
const FLAME_VERMILION = FM.mid; // 0xee4c16 — hot vermilion-orange
const FLAME_ORANGE = FM.core; // 0xff8c1c — vivid Toaplan orange
const FLAME_YELLOW = FM.hot; // 0xffd652 — solar golden yellow
const FLAME_CREAM = FM.white; // 0xfff6d4 — incandescent cream
const FLAME_WHITE = FX.flashWhite; // 0xffffff — pure white-hot core

// Curated 9-colour flat-shaded explosion palette (hue-shifted, deltaV >= 0.10, zero forbidden magenta).
const EXP_WHITE = FX.flashWhite; // 0xffffff
const EXP_CREAM = 0xfff3b8; // pale flash cream
const EXP_YELLOW = FX.fireYellow; // 0xffd24a
const EXP_ORANGE = FX.fireOrange; // 0xff8a1e
const EXP_RED = FX.fireRed; // 0xd9481a
const EXP_CRIMSON = 0x8a2210; // deep crimson ember
const EXP_ASH = 0x68504a; // lit warm charcoal ash (top-left highlight on smoke)
const EXP_SMOKE = 0x3b2c2e; // mid dark crimson-charcoal smoke body
const EXP_DARK = 0x1a1319; // deepest charcoal shadow / shadow-side rim

export const V8_FLAMER_THIN_IDS = [
  'v8_shot_flamer_thin_0',
  'v8_shot_flamer_thin_1',
  'v8_shot_flamer_thin_2',
  'v8_shot_flamer_thin_3',
  'v8_shot_flamer_thin_4',
  'v8_shot_flamer_thin_5',
  'v8_shot_flamer_thin_6',
  'v8_shot_flamer_thin_7',
] as const;

export const V8_FLAMER_MED_IDS = [
  'v8_shot_flamer_med_0',
  'v8_shot_flamer_med_1',
  'v8_shot_flamer_med_2',
  'v8_shot_flamer_med_3',
  'v8_shot_flamer_med_4',
  'v8_shot_flamer_med_5',
  'v8_shot_flamer_med_6',
  'v8_shot_flamer_med_7',
] as const;

export const V8_FLAMER_WIDE_IDS = [
  'v8_shot_flamer_wide_0',
  'v8_shot_flamer_wide_1',
  'v8_shot_flamer_wide_2',
  'v8_shot_flamer_wide_3',
  'v8_shot_flamer_wide_4',
  'v8_shot_flamer_wide_5',
  'v8_shot_flamer_wide_6',
  'v8_shot_flamer_wide_7',
] as const;

export const V8_FLAMER_MAX_IDS = [
  'v8_shot_flamer_max_0',
  'v8_shot_flamer_max_1',
  'v8_shot_flamer_max_2',
  'v8_shot_flamer_max_3',
  'v8_shot_flamer_max_4',
  'v8_shot_flamer_max_5',
  'v8_shot_flamer_max_6',
  'v8_shot_flamer_max_7',
] as const;

export const V8_FLAMER_CROWN_LO_IDS = [
  'v8_shot_flamer_crown_lo_0',
  'v8_shot_flamer_crown_lo_1',
  'v8_shot_flamer_crown_lo_2',
  'v8_shot_flamer_crown_lo_3',
] as const;

export const V8_FLAMER_CROWN_HI_IDS = [
  'v8_shot_flamer_crown_hi_0',
  'v8_shot_flamer_crown_hi_1',
  'v8_shot_flamer_crown_hi_2',
  'v8_shot_flamer_crown_hi_3',
] as const;

export const V8_FLAMER_CROWN_SUPER_IDS = [
  'v8_shot_flamer_crown_super_0',
  'v8_shot_flamer_crown_super_1',
  'v8_shot_flamer_crown_super_2',
  'v8_shot_flamer_crown_super_3',
] as const;

export const V8_FLAMER_MUZZLE_T1_IDS = [
  'v8_fx_muzzle_flamer_t1_0',
  'v8_fx_muzzle_flamer_t1_1',
  'v8_fx_muzzle_flamer_t1_2',
] as const;

export const V8_FLAMER_MUZZLE_T2_IDS = [
  'v8_fx_muzzle_flamer_t2_0',
  'v8_fx_muzzle_flamer_t2_1',
  'v8_fx_muzzle_flamer_t2_2',
] as const;

export const V8_FLAMER_MUZZLE_T3_IDS = [
  'v8_fx_muzzle_flamer_t3_0',
  'v8_fx_muzzle_flamer_t3_1',
  'v8_fx_muzzle_flamer_t3_2',
] as const;

export const V8_FLAMER_BULB_IDS = [
  'v8_fx_flamer_bulb_0',
  'v8_fx_flamer_bulb_1',
  'v8_fx_flamer_bulb_2',
] as const;

export const V8_EXP_SM_IDS = [
  'v8_fx_exp_sm_0',
  'v8_fx_exp_sm_1',
  'v8_fx_exp_sm_2',
  'v8_fx_exp_sm_3',
  'v8_fx_exp_sm_4',
  'v8_fx_exp_sm_5',
  'v8_fx_exp_sm_6',
  'v8_fx_exp_sm_7',
] as const;

export const V8_EXP_MD_IDS = [
  'v8_fx_exp_md_0',
  'v8_fx_exp_md_1',
  'v8_fx_exp_md_2',
  'v8_fx_exp_md_3',
  'v8_fx_exp_md_4',
  'v8_fx_exp_md_5',
  'v8_fx_exp_md_6',
  'v8_fx_exp_md_7',
  'v8_fx_exp_md_8',
  'v8_fx_exp_md_9',
] as const;

export const V8_EXP_LG_IDS = [
  'v8_fx_exp_lg_0',
  'v8_fx_exp_lg_1',
  'v8_fx_exp_lg_2',
  'v8_fx_exp_lg_3',
  'v8_fx_exp_lg_4',
  'v8_fx_exp_lg_5',
  'v8_fx_exp_lg_6',
  'v8_fx_exp_lg_7',
  'v8_fx_exp_lg_8',
  'v8_fx_exp_lg_9',
  'v8_fx_exp_lg_10',
  'v8_fx_exp_lg_11',
] as const;

export const V8_FX_SPRITE_IDS = [
  ...V8_FLAMER_THIN_IDS,
  ...V8_FLAMER_MED_IDS,
  ...V8_FLAMER_WIDE_IDS,
  ...V8_FLAMER_MAX_IDS,
  ...V8_FLAMER_CROWN_LO_IDS,
  ...V8_FLAMER_CROWN_HI_IDS,
  ...V8_FLAMER_CROWN_SUPER_IDS,
  ...V8_FLAMER_MUZZLE_T1_IDS,
  ...V8_FLAMER_MUZZLE_T2_IDS,
  ...V8_FLAMER_MUZZLE_T3_IDS,
  ...V8_FLAMER_BULB_IDS,
  ...V8_EXP_SM_IDS,
  ...V8_EXP_MD_IDS,
  ...V8_EXP_LG_IDS,
] as const;

export type V8FxSpriteId = (typeof V8_FX_SPRITE_IDS)[number];

export const V8_FX_SPRITE_ID_SET: ReadonlySet<string> = new Set<string>(V8_FX_SPRITE_IDS);

// ─────────────────────────────────────────────────────────────────────────────
// Low-level flat-shaded pixel helpers (no noise, no dither, crisp pixel clusters)
// ─────────────────────────────────────────────────────────────────────────────

function fillEllipse(
  px: Px2x,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  hex: number,
  emissiveAlpha = 0,
): void {
  if (rx <= 0.25 || ry <= 0.25) return;
  const x0 = Math.max(0, Math.floor(cx - rx - 0.5));
  const x1 = Math.min(px.w - 1, Math.ceil(cx + rx + 0.5));
  const y0 = Math.max(0, Math.floor(cy - ry - 0.5));
  const y1 = Math.min(px.h - 1, Math.ceil(cy + ry + 0.5));
  const invRx2 = 1 / (rx * rx);
  const invRy2 = 1 / (ry * ry);
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - cy;
    const dyTerm = dy * dy * invRy2;
    if (dyTerm > 1) continue;
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      if (dx * dx * invRx2 + dyTerm <= 1) {
        px.set(x, y, hex, 255);
        if (emissiveAlpha > 0) px.setEmissive(x, y, hex, emissiveAlpha);
      }
    }
  }
}

/** Paint a tapered angled flame tongue (thick rounded base tapering to a crisp licking tip). */
function fillFlameTongue(
  px: Px2x,
  x0: number,
  y0: number,
  angle: number,
  len: number,
  baseR: number,
  hex: number,
  emissiveAlpha = 0,
): void {
  const steps = Math.max(4, Math.ceil(len * 1.4));
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = Math.max(0.65, baseR * Math.pow(1 - t * 0.84, 0.78));
    fillEllipse(px, x0 + dx * len * t, y0 + dy * len * t, r, r, hex, emissiveAlpha);
  }
}

function eraseDisc(px: Px2x, cx: number, cy: number, r: number): void {
  if (r <= 0.3) return;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(px.w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(px.h - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      if (dx * dx + dy * dy <= r2) {
        const o = (y * px.w + x) * 4;
        px.rgba[o] = 0;
        px.rgba[o + 1] = 0;
        px.rgba[o + 2] = 0;
        px.rgba[o + 3] = 0;
      }
    }
  }
}

/**
 * Paint a hand-shaped organic puff cluster (main disc + 2-3 offset shoulder bumps)
 * so every fireball/smoke lobe looks lumpy and hand-drawn instead of a sterile circle.
 */
function fillPuff(
  px: Px2x,
  cx: number,
  cy: number,
  r: number,
  hex: number,
  angleSeed: number,
  emissiveAlpha = 0,
): void {
  if (r <= 0.4) return;
  fillEllipse(px, cx, cy, r, r, hex, emissiveAlpha);
  if (r >= 2.0) {
    const b1a = angleSeed;
    const b2a = angleSeed + 2.25;
    const b3a = angleSeed + 4.15;
    fillEllipse(px, cx + Math.cos(b1a) * (r * 0.36), cy + Math.sin(b1a) * (r * 0.36), r * 0.68, r * 0.65, hex, emissiveAlpha);
    fillEllipse(px, cx + Math.cos(b2a) * (r * 0.33), cy + Math.sin(b2a) * (r * 0.33), r * 0.62, r * 0.6, hex, emissiveAlpha);
    if (r >= 4.0) {
      fillEllipse(px, cx + Math.cos(b3a) * (r * 0.32), cy + Math.sin(b3a) * (r * 0.32), r * 0.58, r * 0.56, hex, emissiveAlpha);
    }
  }
}

/** Add a crisp 1 px selective silhouette edge around opaque pixels (shadow side darker, lit side warmer). */
function applySelectiveRim(px: Px2x, shadowHex: number, litHex: number, skipTopRows = 0, skipBottomRows = 0): void {
  const w = px.w;
  const h = px.h;
  const alphaSnap = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alphaSnap[i] = px.rgba[i * 4 + 3] ?? 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (alphaSnap[idx] === 0) continue;
      const nUp = y > 0 && alphaSnap[(y - 1) * w + x]! > 0;
      const nDn = y + 1 < h && alphaSnap[(y + 1) * w + x]! > 0;
      const nLt = x > 0 && alphaSnap[y * w + (x - 1)]! > 0;
      const nRt = x + 1 < w && alphaSnap[y * w + (x + 1)]! > 0;
      if (nUp && nDn && nLt && nRt) continue;
      if (skipTopRows > 0 && y < skipTopRows && !nUp && nLt && nRt) continue;
      if (skipBottomRows > 0 && y >= h - skipBottomRows && !nDn && nLt && nRt) continue;
      const isShadowEdge = !nDn || !nRt;
      px.set(x, y, isShadowEdge ? shadowHex : litHex, 255);
    }
  }
}

/** Remove isolated 1 px orphan pixels (0 cardinal opaque neighbours) for crisp clusters. */
function pruneOrphans(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const snap = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) snap[i] = px.rgba[i * 4 + 3] ?? 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (snap[idx] === 0) continue;
      let n = 0;
      if (x > 0 && snap[idx - 1]! > 0) n++;
      if (x + 1 < w && snap[idx + 1]! > 0) n++;
      if (y > 0 && snap[idx - w]! > 0) n++;
      if (y + 1 < h && snap[idx + w]! > 0) n++;
      if (n === 0) {
        const o = idx * 4;
        px.rgba[o] = 0;
        px.rgba[o + 1] = 0;
        px.rgba[o + 2] = 0;
        px.rgba[o + 3] = 0;
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. 1989 Fire Shark Flamethrower (`wpn_flamer`) — 1× Solid Scalloped Ribbons
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Paint one of 8 scrolling 1× flamethrower body frames (`12/14/17/20 × 44` logical px).
 *
 * Pass 3 craft upgrades:
 *  - Smooth rounded flame-bulb end taper over top/bottom 5 px (so rotated curved sweeping flanks
 *    NEVER show flat rectangular corners!), while keeping the golden-yellow/cream spine running
 *    seamlessly into the overlap zone with ZERO dark horizontal cap lines!
 *  - Deeper, chunkier Fire Shark billowing scallops (`0.72..1.0`) along both edges for lively
 *    roaring fire texture even on long straight vertical columns!
 */
function paintV8FlamerRibbon1x(px: Px2x, frame: number, widthClass: 0 | 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const maxHalfW = w * 0.5 - 0.35;
  const phase = (frame / 8) * Math.PI * 2; // scrolls upward (-y) as frame advances 0..7
  const cycles = 2.0; // 2 full billowing scallop periods per 44 px segment

  const leftEdge = new Float32Array(h);
  const rightEdge = new Float32Array(h);
  const spineX = new Float32Array(h);
  const knotStrength = new Float32Array(h);

  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h; // 0 = leading top, 1 = trailing bottom
    // Smooth elliptical end rounding over outermost 5 px so curved tangent-stitched flanks melt cleanly
    let endEnv = 1.0;
    if (t < 0.12) {
      const u = t / 0.12;
      endEnv = 0.52 + 0.48 * Math.sqrt(Math.max(0, 2 * u - u * u));
    } else if (t > 0.88) {
      const u = (1 - t) / 0.12;
      endEnv = 0.52 + 0.48 * Math.sqrt(Math.max(0, 2 * u - u * u));
    }

    const theta = t * Math.PI * 2 * cycles + phase;
    // Chunky, organic Fire Shark billowing scallops along left & right edges
    const lobeL = 0.74 + 0.18 * Math.sin(theta) + 0.08 * Math.sin(theta * 2 + 0.85);
    const lobeR = 0.74 + 0.18 * Math.sin(theta + 1.45) + 0.08 * Math.sin(theta * 2 - 0.75);
    const sway = Math.sin(theta * 0.5 + 0.3) * (w * 0.042);

    const hwL = Math.max(1.8, maxHalfW * endEnv * Math.min(1.0, lobeL));
    const hwR = Math.max(1.8, maxHalfW * endEnv * Math.min(1.0, lobeR));
    const midX = cx + sway;
    leftEdge[y] = midX - hwL;
    rightEdge[y] = midX + hwR;
    spineX[y] = midX + (hwR - hwL) * 0.16;
    const knotWave = 0.5 + 0.5 * Math.sin(theta + 0.65);
    knotStrength[y] = 0.32 + 0.68 * knotWave;
  }

  // Paint solid layered fire bands row by row (outermost -> innermost, ZERO alpha holes)
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const l = leftEdge[y]!;
    const r = rightEdge[y]!;
    const sx = spineX[y]!;
    const knot = knotStrength[y]!;

    for (let x = 0; x < w; x++) {
      const xc = x + 0.5;
      if (xc < l || xc > r) continue;
      mask[y * w + x] = 1;

      const distSide = xc < sx ? (sx - xc) / Math.max(1, sx - l) : (xc - sx) / Math.max(1, r - sx);
      const lightBias = xc < sx ? -0.04 : 0.04;
      const u = Math.max(0, Math.min(1, distSide + lightBias));

      const hotBoost = 0.045 * widthClass + 0.12 * knot;

      let col: number;
      if (u > 0.82) {
        col = FLAME_DEEP;
      } else if (u > 0.64) {
        col = FLAME_RED;
      } else if (u > 0.45 - hotBoost * 0.18) {
        col = FLAME_VERMILION;
      } else if (u > 0.27 - hotBoost * 0.2) {
        col = FLAME_ORANGE;
      } else if (u > 0.13 - hotBoost * 0.16) {
        col = FLAME_YELLOW;
      } else if (u > 0.05) {
        col = FLAME_CREAM;
      } else {
        col = knot > 0.6 ? FLAME_WHITE : FLAME_CREAM;
      }

      px.set(x, y, col, 255);
      if (col === FLAME_WHITE) {
        px.setEmissive(x, y, FLAME_WHITE, 235);
      } else if (col === FLAME_CREAM) {
        px.setEmissive(x, y, FLAME_CREAM, 165);
      } else if (col === FLAME_YELLOW) {
        px.setEmissive(x, y, FLAME_YELLOW, 78);
      }
    }
  }

  // Elongated flame-shaped white-hot core streaks pulsing smoothly up the ribbon spine
  for (let k = -1; k <= 3; k++) {
    const tPeak = (Math.PI * 0.5 - 0.65 - phase + Math.PI * 2 * k) / (Math.PI * 2 * cycles);
    if (tPeak < 0.05 || tPeak > 0.95) continue;
    const py = tPeak * h;
    const row = Math.max(0, Math.min(h - 1, Math.floor(py)));
    const sx = spineX[row]!;
    const rx = Math.max(1.0, (w - 6) * (0.11 + widthClass * 0.01));
    const ry = 4.6 + widthClass * 0.4;
    fillEllipse(px, sx, py, rx + 0.7, ry + 1.0, FLAME_YELLOW, 85);
    fillEllipse(px, sx, py, rx + 0.1, ry * 0.78, FLAME_CREAM, 165);
    fillEllipse(px, sx, py - 0.3, Math.max(0.75, rx * 0.55), ry * 0.48, FLAME_WHITE, 235);
  }

  // Selective outer crimson rim ONLY on left/right scalloped edges (zero horizontal seam lines!)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (mask[idx] === 0) continue;
      const nLt = x > 0 && mask[idx - 1]! > 0;
      const nRt = x + 1 < w && mask[idx + 1]! > 0;
      if (nLt && nRt) continue;
      if (y <= 1 || y >= h - 2) {
        px.set(x, y, FLAME_RED, 255);
        continue;
      }
      px.set(x, y, !nRt ? FLAME_RIM : FLAME_DEEP, 255);
    }
  }
}

/**
 * Paint one of 4 asymmetric boiling fireball crown frames (`lo` 22×22, `hi` 28×28, `super` 32×32).
 * Forward-surging roaring flame head (zero flower symmetry, zero alpha holes, 4-frame churning boil).
 */
function paintV8FlamerCrown1x(px: Px2x, frame: number, variant: 'lo' | 'hi' | 'super'): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const cy = h * 0.54;
  const isSuper = variant === 'super';
  const baseR = w * (isSuper ? 0.24 : 0.23);
  const ph = (frame / 4) * Math.PI * 2;

  const lobes: readonly { x: number; y: number; r: number; seed: number; hot: number }[] = [
    { x: cx - w * 0.14, y: cy + h * 0.22, r: baseR * 0.88, seed: 0.4 + ph, hot: 0.7 },
    { x: cx + w * 0.15, y: cy + h * 0.2, r: baseR * 0.84, seed: 2.8 + ph, hot: 0.65 },
    { x: cx - w * 0.24, y: cy + h * 0.02 + Math.sin(ph) * 1.4, r: baseR * (0.94 + 0.12 * Math.cos(ph)), seed: 1.5 + ph * 0.7, hot: 0.82 },
    { x: cx + w * 0.23, y: cy - h * 0.04 - Math.sin(ph) * 1.4, r: baseR * (0.94 - 0.12 * Math.cos(ph)), seed: 4.1 + ph * 0.7, hot: 0.8 },
    { x: cx - w * 0.09 + Math.cos(ph) * 1.3, y: cy - h * 0.23, r: baseR * (1.02 + 0.1 * Math.sin(ph)), seed: 0.8 + ph * 0.8, hot: 0.94 },
    { x: cx + w * 0.12 + Math.sin(ph) * 1.1, y: cy - h * 0.18, r: baseR * (0.86 - 0.08 * Math.sin(ph)), seed: 3.3 + ph * 0.8, hot: 0.88 },
    { x: cx, y: cy + h * 0.02, r: baseR * 1.18, seed: 2.1, hot: 1.0 },
  ];

  for (const lb of lobes) fillPuff(px, lb.x, lb.y, lb.r, FLAME_RED, lb.seed);
  fillFlameTongue(px, cx - w * 0.12, cy - h * 0.24, -Math.PI * 0.58 + Math.sin(ph) * 0.18, h * 0.2, baseR * 0.42, FLAME_RED);
  fillFlameTongue(px, cx + w * 0.16, cy - h * 0.18, -Math.PI * 0.36 - Math.cos(ph) * 0.18, h * 0.18, baseR * 0.38, FLAME_RED);

  for (const lb of lobes) {
    const tx = (cx - lb.x) * 0.16 - 0.3;
    const ty = (cy - lb.y) * 0.16 - 0.3;
    fillPuff(px, lb.x + tx, lb.y + ty, lb.r * 0.82, FLAME_VERMILION, lb.seed + 0.35);
  }
  for (const lb of lobes) {
    const tx = (cx - lb.x) * 0.28 - 0.4;
    const ty = (cy - lb.y) * 0.28 - 0.4;
    fillPuff(px, lb.x + tx, lb.y + ty, lb.r * 0.64 * lb.hot, FLAME_ORANGE, lb.seed + 0.7);
  }
  for (const lb of lobes) {
    const tx = (cx - lb.x) * 0.4 - 0.35;
    const ty = (cy - lb.y) * 0.4 - 0.35;
    fillEllipse(px, lb.x + tx, lb.y + ty, lb.r * 0.45 * lb.hot, lb.r * 0.43 * lb.hot, FLAME_YELLOW, 90);
  }

  fillPuff(px, cx + Math.sin(ph) * 0.7, cy - h * 0.01, baseR * (isSuper ? 0.68 : 0.56), FLAME_CREAM, ph, 170);
  fillEllipse(px, cx + Math.sin(ph) * 0.5, cy - h * 0.03, baseR * (isSuper ? 0.42 : 0.32), baseR * (isSuper ? 0.46 : 0.36), FLAME_WHITE, 240);

  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP, 0, 2);
  pruneOrphans(px);
}

/**
 * Paint one of 3 aircraft nozzle flare frames (`t1` 16×14, `t2` 22×18, `t3` 28×22, anchor `[0.5, 1]`).
 * Chunky roaring ignition jet flaring upward into uneven licking flame tongues.
 */
function paintV8FlamerMuzzle1x(px: Px2x, frame: number, tier: 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const baseY = h - 2;
  const ph = (frame / 3) * Math.PI * 2;

  const tongueCount = tier === 1 ? 3 : 5;
  const tongues: { x: number; angle: number; len: number; r: number }[] = [];
  for (let i = 0; i < tongueCount; i++) {
    const frac = (i / (tongueCount - 1)) * 2 - 1;
    const centerW = 1 - Math.abs(frac) * 0.42;
    const sway = Math.sin(ph + i * 2.15) * 0.14;
    tongues.push({
      x: cx + frac * (w * 0.28),
      angle: -Math.PI * 0.5 + frac * 0.46 + sway,
      len: h * (0.58 + 0.16 * Math.cos(ph + i * 1.9)) * centerW,
      r: Math.max(1.8, w * 0.125 * centerW),
    });
  }

  fillEllipse(px, cx, baseY - 1.5, w * 0.36, h * 0.24, FLAME_RED);
  for (const tg of tongues) fillFlameTongue(px, tg.x, baseY - 1.5, tg.angle, tg.len, tg.r + 0.7, FLAME_RED);
  for (const tg of tongues) fillFlameTongue(px, tg.x, baseY - 1.2, tg.angle, tg.len * 0.84, tg.r * 0.85, FLAME_VERMILION);
  fillEllipse(px, cx, baseY - 1.8, w * 0.28, h * 0.22, FLAME_ORANGE);
  for (const tg of tongues) fillFlameTongue(px, tg.x, baseY - 1.0, tg.angle, tg.len * 0.68, tg.r * 0.65, FLAME_ORANGE);
  fillEllipse(px, cx, baseY - 2.0, w * 0.22, h * 0.21, FLAME_YELLOW, 110);
  for (const tg of tongues) fillFlameTongue(px, tg.x, baseY - 1.0, tg.angle, tg.len * 0.46, tg.r * 0.45, FLAME_YELLOW, 95);
  const pulse = 0.92 + 0.14 * Math.sin(ph);
  fillEllipse(px, cx, baseY - 1.8, w * 0.15 * pulse, h * 0.16 * pulse, FLAME_CREAM, 185);
  fillEllipse(px, cx, baseY - 1.3, w * 0.1 * pulse, h * 0.11 * pulse, FLAME_WHITE, 245);

  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
  pruneOrphans(px);
}

/** Paint one of 3 fuller, chunky asymmetric wingtip ignition flame bulbs (`14×14`, anchor `[0.5, 0.5]`). */
function paintV8FlamerBulb1x(px: Px2x, frame: number): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.54;
  const ph = (frame / 3) * Math.PI * 2;
  const r = 5.4;

  fillPuff(px, cx, cy, r, FLAME_RED, ph + 0.4);
  fillPuff(px, cx - 0.3, cy - 0.4, r * 0.8, FLAME_VERMILION, ph + 0.9);
  fillPuff(px, cx - 0.3, cy - 0.4, r * 0.64, FLAME_ORANGE, ph + 1.4);
  fillEllipse(px, cx - 0.2, cy - 0.3, r * 0.46, r * 0.48, FLAME_YELLOW, 105);
  fillEllipse(px, cx - 0.2, cy - 0.3, r * 0.28, r * 0.3, FLAME_CREAM, 185);
  fillEllipse(px, cx - 0.1, cy - 0.2, 1.35, 1.4, FLAME_WHITE, 240);

  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
  pruneOrphans(px);
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Native-Size Multi-Stage Explosions (24×24 8f, 44×44 10f, 72×72 12f)
// ─────────────────────────────────────────────────────────────────────────────

interface ExplosionLobeTrack {
  /** Radial direction angle (radians). */
  readonly angle: number;
  /** Radial reach at peak smoke dispersal, as fraction of `maxR`. */
  readonly reach: number;
  /** Base puff radius as fraction of `maxR`. */
  readonly size: number;
  /** Cooling offset (`-0.14 .. +0.16`). */
  readonly heatBias: number;
  /** Organic bump seed angle. */
  readonly seed: number;
  /** Clump group (0..3) — lobes in the same clump stay clustered during smoke breakup! */
  readonly clump: 0 | 1 | 2 | 3;
  /** Ring tier: 0 = inner core, 1 = mid fireball, 2 = outer rolling smoke/fire. */
  readonly tier: 0 | 1 | 2;
}

const SM_TRACKS: readonly ExplosionLobeTrack[] = [
  { angle: -0.4, reach: 0.08, size: 0.48, heatBias: 0.16, seed: 0.5, clump: 0, tier: 0 },
  { angle: -2.42, reach: 0.54, size: 0.38, heatBias: 0.06, seed: 1.2, clump: 0, tier: 1 },
  { angle: -0.92, reach: 0.58, size: 0.4, heatBias: 0.04, seed: 2.7, clump: 1, tier: 1 },
  { angle: 0.38, reach: 0.56, size: 0.37, heatBias: -0.02, seed: 4.1, clump: 2, tier: 1 },
  { angle: 1.72, reach: 0.54, size: 0.36, heatBias: -0.06, seed: 5.0, clump: 3, tier: 1 },
  { angle: 2.78, reach: 0.62, size: 0.34, heatBias: -0.04, seed: 0.9, clump: 0, tier: 2 },
];

const MD_TRACKS: readonly ExplosionLobeTrack[] = [
  { angle: -2.1, reach: 0.09, size: 0.42, heatBias: 0.18, seed: 0.4, clump: 0, tier: 0 },
  { angle: 0.9, reach: 0.11, size: 0.38, heatBias: 0.14, seed: 2.1, clump: 2, tier: 0 },
  { angle: -2.68, reach: 0.44, size: 0.36, heatBias: 0.09, seed: 1.1, clump: 0, tier: 1 },
  { angle: -1.32, reach: 0.48, size: 0.38, heatBias: 0.06, seed: 3.0, clump: 1, tier: 1 },
  { angle: -0.08, reach: 0.46, size: 0.35, heatBias: 0.02, seed: 4.4, clump: 2, tier: 1 },
  { angle: 1.18, reach: 0.45, size: 0.36, heatBias: -0.02, seed: 5.3, clump: 3, tier: 1 },
  { angle: 2.38, reach: 0.48, size: 0.35, heatBias: -0.04, seed: 0.8, clump: 0, tier: 1 },
  { angle: -2.18, reach: 0.68, size: 0.3, heatBias: -0.04, seed: 2.5, clump: 0, tier: 2 },
  { angle: -0.95, reach: 0.72, size: 0.29, heatBias: -0.06, seed: 3.8, clump: 1, tier: 2 },
  { angle: 0.36, reach: 0.68, size: 0.31, heatBias: -0.08, seed: 5.1, clump: 2, tier: 2 },
  { angle: 1.62, reach: 0.7, size: 0.28, heatBias: -0.1, seed: 1.6, clump: 3, tier: 2 },
  { angle: 2.86, reach: 0.64, size: 0.27, heatBias: -0.06, seed: 4.0, clump: 0, tier: 2 },
];

const LG_TRACKS: readonly ExplosionLobeTrack[] = [
  { angle: -2.35, reach: 0.08, size: 0.38, heatBias: 0.18, seed: 0.3, clump: 0, tier: 0 },
  { angle: 0.75, reach: 0.1, size: 0.36, heatBias: 0.15, seed: 2.4, clump: 2, tier: 0 },
  { angle: -2.8, reach: 0.4, size: 0.34, heatBias: 0.1, seed: 1.0, clump: 0, tier: 1 },
  { angle: -1.72, reach: 0.44, size: 0.36, heatBias: 0.08, seed: 2.2, clump: 1, tier: 1 },
  { angle: -0.62, reach: 0.42, size: 0.33, heatBias: 0.04, seed: 3.5, clump: 1, tier: 1 },
  { angle: 0.42, reach: 0.43, size: 0.35, heatBias: 0.01, seed: 4.7, clump: 2, tier: 1 },
  { angle: 1.52, reach: 0.41, size: 0.34, heatBias: -0.03, seed: 5.6, clump: 3, tier: 1 },
  { angle: 2.52, reach: 0.44, size: 0.32, heatBias: -0.05, seed: 0.8, clump: 0, tier: 1 },
  { angle: -2.42, reach: 0.68, size: 0.3, heatBias: -0.04, seed: 1.7, clump: 0, tier: 2 },
  { angle: -1.92, reach: 0.72, size: 0.27, heatBias: -0.07, seed: 2.9, clump: 0, tier: 2 },
  { angle: -1.05, reach: 0.74, size: 0.29, heatBias: -0.06, seed: 4.2, clump: 1, tier: 2 },
  { angle: -0.18, reach: 0.69, size: 0.3, heatBias: -0.08, seed: 5.4, clump: 2, tier: 2 },
  { angle: 0.82, reach: 0.73, size: 0.29, heatBias: -0.1, seed: 0.6, clump: 2, tier: 2 },
  { angle: 1.92, reach: 0.68, size: 0.3, heatBias: -0.12, seed: 3.1, clump: 3, tier: 2 },
  { angle: 2.38, reach: 0.72, size: 0.26, heatBias: -0.09, seed: 1.9, clump: 3, tier: 2 },
  { angle: 2.98, reach: 0.66, size: 0.27, heatBias: -0.05, seed: 4.9, clump: 0, tier: 2 },
];

/**
 * Paint a single native-1× Toaplan / Fire Shark / Metal Slug flat-shaded explosion frame.
 *
 * Pass 3 craft upgrades:
 *  - Frame 0: chunkier, wider asymmetric starburst burst (less needle-spiky, more hot arcade punch)
 *  - Frame 1: bold, lumpy, scalloped Fire Shark fireball (`fireshark_md_demo_4.png` style) bursting with
 *    orange-red outer lobes around an irregular multi-puff blazing white-yellow heart — NO smooth white ball!
 *  - Frames 4–6: sculptural internal crescent highlights (`EXP_YELLOW` on hot billows + dark `EXP_CRIMSON`
 *    under-folds between inner/outer billows) so mid-peak frames read as 3D rolling clouds, never flat orange
 *  - Final 2 frames: clumps merge into 3–4 readable rolling charcoal wisps rather than tiny scattered dots
 */
function paintV8Explosion1x(
  px: Px2x,
  frame: number,
  totalFrames: number,
  tracks: readonly ExplosionLobeTrack[],
  sizeClass: 'sm' | 'md' | 'lg',
): void {
  const size = px.w;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.46;
  const p = frame / Math.max(1, totalFrames - 1); // 0..1

  // ── Frame 0: Chunky asymmetric ignition starburst + additive bloom ──
  if (frame === 0) {
    const coreR = maxR * (sizeClass === 'sm' ? 0.56 : 0.52);
    for (let y = 0; y < size; y++) {
      const dy = y + 0.5 - cy;
      for (let x = 0; x < size; x++) {
        const dx = x + 0.5 - cx;
        const d = Math.hypot(dx, dy);
        if (d <= coreR * 1.48) {
          const a = Math.round(Math.max(0, 1 - d / (coreR * 1.48)) * 165);
          if (a > 12) px.setEmissive(x, y, EXP_YELLOW, a);
        }
      }
    }
    const rays: readonly (readonly [number, number, number])[] = [
      [-2.52, 0.82, 0.42],
      [-1.36, 0.88, 0.44],
      [-0.3, 0.78, 0.38],
      [0.64, 0.86, 0.42],
      [1.76, 0.76, 0.4],
      [2.8, 0.82, 0.38],
    ];
    for (const [ang, lenF, rF] of rays) {
      fillFlameTongue(px, cx, cy, ang, maxR * lenF, coreR * rF, EXP_RED);
    }
    fillPuff(px, cx, cy, coreR * 1.04, EXP_RED, 0.7);
    for (const [ang, lenF, rF] of rays) {
      fillFlameTongue(px, cx, cy, ang, maxR * lenF * 0.84, coreR * rF * 0.82, EXP_ORANGE);
    }
    fillPuff(px, cx - 0.4, cy - 0.4, coreR * 0.9, EXP_ORANGE, 1.4);
    for (const [ang, lenF, rF] of rays) {
      fillFlameTongue(px, cx, cy, ang, maxR * lenF * 0.68, coreR * rF * 0.62, EXP_YELLOW, 210);
    }
    fillPuff(px, cx - 0.4, cy - 0.4, coreR * 0.74, EXP_YELLOW, 2.2, 220);
    for (const [ang, lenF, rF] of rays) {
      fillFlameTongue(px, cx, cy, ang, maxR * lenF * 0.48, coreR * rF * 0.44, EXP_CREAM, 240);
    }
    fillPuff(px, cx - 0.3, cy - 0.3, coreR * 0.56, EXP_CREAM, 0.5, 245);
    fillPuff(px, cx - 0.3, cy - 0.3, coreR * 0.4, EXP_WHITE, 1.8, 255);
    pruneOrphans(px);
    return;
  }

  // ── Frames 1..N-1: Unified flat-shaded cloud masses -> rolling smoke breakup ──
  const isFlashFrame = frame === 1 || (frame === 2 && sizeClass !== 'sm');
  const expand = frame === 1 ? 0.56 : Math.pow(Math.min(1, (frame + 0.45) / (totalFrames * 0.64)), 0.64);
  const smokePhase = Math.max(0, (p - 0.46) / 0.54);

  interface LiveLobe {
    x: number;
    y: number;
    r: number;
    heat: number;
    seed: number;
    tier: 0 | 1 | 2;
    clump: 0 | 1 | 2 | 3;
  }

  const activeLobes: LiveLobe[] = [];
  const clumpFadeDelay = [0.58, 0.72, 0.52, 0.66] as const;

  for (let i = 0; i < tracks.length; i++) {
    const tr = tracks[i]!;
    if (tr.tier === 0 && p > 0.5) continue;
    // Drop inner-ring remnants early on the final 2 frames so smoke finishes as 3–4 coherent outer wisps, never scattered dots
    if (sizeClass !== 'sm' && tr.tier === 1 && p > 0.84) continue;

    const tierReachScale =
      frame === 1
        ? tr.tier === 2
          ? 0.96
          : tr.tier === 1
            ? 0.92
            : 0.6
        : tr.tier === 2
          ? 1.04 + smokePhase * 0.12
          : tr.tier === 1
            ? 0.94 + smokePhase * 0.16
            : 0.7;
    const dist = maxR * tr.reach * expand * tierReachScale;

    const fadeStart = clumpFadeDelay[tr.clump]!;
    const decay = p > fadeStart ? Math.max(0, 1 - (p - fadeStart) / (1.18 - fadeStart)) : 1;
    // Keep 2–3 coherent wispy charcoal smoke clumps clearly readable on the final frame
    const keepLastClump =
      p > 0.86 &&
      ((tr.tier === 2 && (tr.clump === 1 || tr.clump === 3)) ||
        (sizeClass === 'sm' && tr.tier === 1 && (tr.clump === 1 || tr.clump === 3)));
    const lastFrameFloor = keepLastClump ? (sizeClass === 'sm' ? 0.52 : 0.42) : 0;
    const effectiveDecay = Math.max(lastFrameFloor, decay);

    const growth = frame === 1 ? 0.88 : Math.sin(Math.min(1, p * 2.1 + 0.32) * Math.PI * 0.5);
    const r =
      maxR *
      tr.size *
      (0.56 + 0.5 * growth) *
      (tr.tier === 0 ? Math.max(0, 1 - p * 1.85) : effectiveDecay);
    if (r < 1.35) continue;

    const heat = 1.06 - p * 1.24 + tr.heatBias + (frame === 1 ? 0.16 : 0);
    const rise = smokePhase * maxR * 0.1 * (tr.tier === 2 ? 1.15 : 0.75);
    activeLobes.push({
      x: cx + Math.cos(tr.angle) * dist,
      y: cy + Math.sin(tr.angle) * dist - rise,
      r,
      heat,
      seed: tr.seed + frame * 0.18,
      tier: tr.tier,
      clump: tr.clump,
    });
  }

  // Additive outer bloom on flash frames (f1 tight fiery halo, f2 med/lg warm glow)
  if (isFlashFrame) {
    const bloomR = maxR * (frame === 1 ? 0.92 : 0.78);
    const peakBloom = frame === 1 ? 115 : 70;
    for (let y = 0; y < size; y++) {
      const dy = y + 0.5 - cy;
      for (let x = 0; x < size; x++) {
        const dx = x + 0.5 - cx;
        const d = Math.hypot(dx, dy);
        if (d <= bloomR) {
          const a = Math.round((1 - d / bloomR) * peakBloom);
          if (a > 12) px.setEmissive(x, y, frame === 1 ? EXP_YELLOW : EXP_ORANGE, a);
        }
      }
    }
  }

  activeLobes.sort((a, b) => b.tier - a.tier || a.heat - b.heat);

  // ── PASS A: Unified outer shadow / dark rolling underside ──
  for (const lb of activeLobes) {
    const col = lb.heat > 0.42 ? EXP_CRIMSON : EXP_DARK;
    const off = Math.min(2.0, lb.r * 0.12);
    fillPuff(px, lb.x + off * 0.55, lb.y + off * 0.65, lb.r, col, lb.seed);
  }

  // ── PASS B: Unified outer body mass (crimson-red during fireball, charcoal smoke during breakup) ──
  for (const lb of activeLobes) {
    const col = lb.heat > 0.56 ? EXP_RED : lb.heat > 0.28 ? EXP_CRIMSON : EXP_SMOKE;
    const off = Math.min(1.6, lb.r * 0.1);
    fillPuff(px, lb.x - off * 0.35, lb.y - off * 0.4, lb.r * 0.9, col, lb.seed + 0.25);
  }

  // ── PASS C: Warm ash top-left highlights on rolling charcoal smoke lobes ──
  for (const lb of activeLobes) {
    if (lb.heat > 0.34) continue;
    const off = lb.r * 0.22;
    fillPuff(px, lb.x - off, lb.y - off * 1.05, lb.r * 0.62, EXP_ASH, lb.seed + 0.6);
  }

  // ── PASS D: Unified fiery orange-red billowing clouds (shifted toward blast core + top-left) ──
  for (const lb of activeLobes) {
    if (lb.heat <= 0.18) continue;
    const toCx = cx - lb.x;
    const toCy = cy - lb.y;
    const toLen = Math.hypot(toCx, toCy) || 1;
    const dirX = (toCx / toLen) * 0.62 - 0.38;
    const dirY = (toCy / toLen) * 0.62 - 0.38;

    if (lb.heat > 0.5) {
      const off = lb.r * 0.16;
      fillPuff(px, lb.x + dirX * off, lb.y + dirY * off, lb.r * 0.78, EXP_ORANGE, lb.seed + 0.5);
    } else if (lb.heat > 0.28) {
      const off = lb.r * 0.24;
      fillPuff(px, lb.x + dirX * off, lb.y + dirY * off, lb.r * 0.6, EXP_RED, lb.seed + 0.5);
    } else {
      const off = lb.r * 0.26;
      fillEllipse(px, lb.x + dirX * off, lb.y + dirY * off, lb.r * 0.36, lb.r * 0.34, EXP_CRIMSON, 0);
    }
  }

  // ── PASS E: Sculptural internal dark crimson under-folds + golden-yellow crescent highlights ──
  for (const lb of activeLobes) {
    if (lb.heat <= 0.36) continue;
    const toCx = cx - lb.x;
    const toCy = cy - lb.y;
    const toLen = Math.hypot(toCx, toCy) || 1;
    const dirX = (toCx / toLen) * 0.64 - 0.36;
    const dirY = (toCy / toLen) * 0.64 - 0.36;
    // Subtle dark crimson fold tucked on the outer bottom-right cheek of mid-ring billows (gives Metal Slug volume!)
    if (lb.tier === 1 && p >= 0.25 && p <= 0.6 && lb.r >= 5.0) {
      fillEllipse(px, lb.x - dirX * lb.r * 0.28 + 0.8, lb.y - dirY * lb.r * 0.28 + 0.8, lb.r * 0.38, lb.r * 0.34, EXP_RED, 0);
    }
    const off = lb.r * 0.24;
    if (lb.heat > 0.6) {
      fillPuff(px, lb.x + dirX * off, lb.y + dirY * off, lb.r * 0.58, EXP_YELLOW, lb.seed + 0.9, isFlashFrame ? 175 : 65);
    } else if (lb.heat > 0.42) {
      fillPuff(px, lb.x + dirX * off, lb.y + dirY * off, lb.r * 0.48, EXP_ORANGE, lb.seed + 0.9);
      if (lb.tier <= 1) {
        fillEllipse(px, lb.x + dirX * (off + lb.r * 0.12), lb.y + dirY * (off + lb.r * 0.12), lb.r * 0.3, lb.r * 0.28, EXP_YELLOW, 0);
      }
    }
  }

  // ── PASS F: Blazing incandescent fireball heart (lumpy multi-lobe Fire Shark core!) ──
  if (p <= 0.44) {
    const coreScale = frame === 1 ? 0.45 : Math.max(0.2, 0.44 - p * 0.72);
    const coreR = maxR * coreScale;
    fillPuff(px, cx - 0.4, cy - 0.4, coreR, EXP_YELLOW, frame * 1.3 + 0.6, isFlashFrame ? 200 : 85);
    if (frame === 1) {
      // Irregular 3-lobe blazing cream-white core surrounded by chunky orange-yellow scallops (never a plain ball!)
      fillPuff(px, cx - coreR * 0.28, cy - coreR * 0.22, coreR * 0.64, EXP_CREAM, 0.7, 235);
      fillPuff(px, cx + coreR * 0.26, cy + coreR * 0.16, coreR * 0.58, EXP_CREAM, 2.8, 235);
      fillPuff(px, cx - coreR * 0.1, cy - coreR * 0.1, coreR * 0.52, EXP_WHITE, 1.6, 255);
    } else if (p <= 0.3) {
      fillPuff(px, cx - 0.5, cy - 0.5, coreR * 0.62, EXP_CREAM, frame * 1.6, isFlashFrame ? 185 : 0);
      if (sizeClass === 'lg' && frame === 2) {
        fillPuff(px, cx - 0.4, cy - 0.4, coreR * 0.38, EXP_WHITE, 2.4, 225);
      }
    }
  }

  // ── PASS G: Organic asymmetric breakup gaps ──
  if (p >= 0.5) {
    const holeT = Math.min(1, (p - 0.5) / 0.38);
    const baseHole = maxR * (0.1 + 0.24 * holeT);
    const gapAngles = [-1.5, 0.12, 1.45, 2.65];
    eraseDisc(px, cx + maxR * 0.06, cy - maxR * 0.04, baseHole * 0.8);
    for (let g = 0; g < gapAngles.length; g++) {
      const ga = gapAngles[g]! + frame * 0.06;
      const gd = baseHole * (0.65 + (g % 2) * 0.42);
      eraseDisc(px, cx + Math.cos(ga) * gd, cy + Math.sin(ga) * gd, baseHole * (0.56 + (g % 3) * 0.14));
    }
  }

  // ── PASS H: Crisp selective outer silhouette polish ──
  applySelectiveRim(px, p > 0.42 ? EXP_DARK : EXP_CRIMSON, p > 0.55 ? EXP_SMOKE : EXP_RED);
  pruneOrphans(px);

  // ── PASS I: Crisp flying ballistic hot sparks on expansion frames ──
  if (frame >= 1 && p <= 0.56) {
    const sparkCount = sizeClass === 'lg' ? 8 : sizeClass === 'md' ? 6 : 4;
    for (let k = 0; k < sparkCount; k++) {
      const ang = (k / sparkCount) * Math.PI * 2 + 0.42 + (k & 1) * 0.24;
      const dist = maxR * (0.68 + 0.3 * expand) * (0.88 + (k % 3) * 0.06);
      const sx = Math.round(cx + Math.cos(ang) * dist);
      const sy = Math.round(cy + Math.sin(ang) * dist);
      const col = k % 3 === 0 ? EXP_CREAM : k % 2 === 0 ? EXP_YELLOW : EXP_ORANGE;
      if (sx >= 1 && sx < size - 2 && sy >= 1 && sy < size - 2) {
        px.set(sx, sy, col, 255);
        const dx = Math.round(Math.cos(ang));
        const dy = Math.round(Math.sin(ang));
        px.set(sx + dx, sy + dy, EXP_ORANGE, 255);
        if (isFlashFrame) px.setEmissive(sx, sy, col, 210);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Public v0.8 1× FX Bakery Entry Point
// ─────────────────────────────────────────────────────────────────────────────

function bake1x(
  out: Map<string, BakedSprite2x>,
  id: V8FxSpriteId,
  w: number,
  h: number,
  layer: RenderLayerId,
  paint: (px: Px2x) => void,
  anchorX = 0.5,
  anchorY = 0.5,
): void {
  const px = new Px2x(w, h, false);
  paint(px);
  out.set(id, px.finalize(id, layer, anchorX, anchorY, 1, false));
}

/** Bake all Phase 1 v0.8 1× FX sprites (`wpn_flamer` + native 24/44/72 explosions). */
export function bakeV8FxSprites1x(): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();

  // 1. Flamethrower 8-frame scrolling scalloped ribbons (14–20 logical px wide at Lv 4–6)
  for (let f = 0; f < 8; f++) {
    bake1x(out, V8_FLAMER_THIN_IDS[f]!, 12, 44, 'L4_PlayerFire', (px) => paintV8FlamerRibbon1x(px, f, 0));
    bake1x(out, V8_FLAMER_MED_IDS[f]!, 14, 44, 'L4_PlayerFire', (px) => paintV8FlamerRibbon1x(px, f, 1));
    bake1x(out, V8_FLAMER_WIDE_IDS[f]!, 17, 44, 'L4_PlayerFire', (px) => paintV8FlamerRibbon1x(px, f, 2));
    bake1x(out, V8_FLAMER_MAX_IDS[f]!, 20, 44, 'L4_PlayerFire', (px) => paintV8FlamerRibbon1x(px, f, 3));
  }

  // 2. Flamethrower 4-frame boiling crowns at tip
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_FLAMER_CROWN_LO_IDS[f]!, 22, 22, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'lo'));
    bake1x(out, V8_FLAMER_CROWN_HI_IDS[f]!, 28, 28, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'hi'));
    bake1x(out, V8_FLAMER_CROWN_SUPER_IDS[f]!, 32, 32, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'super'));
  }

  // 3. Flamethrower 3-frame aircraft nozzle flares & wingtip ignition bulbs
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_FLAMER_MUZZLE_T1_IDS[f]!, 16, 14, 'L4_PlayerFire', (px) => paintV8FlamerMuzzle1x(px, f, 1), 0.5, 1);
    bake1x(out, V8_FLAMER_MUZZLE_T2_IDS[f]!, 22, 18, 'L4_PlayerFire', (px) => paintV8FlamerMuzzle1x(px, f, 2), 0.5, 1);
    bake1x(out, V8_FLAMER_MUZZLE_T3_IDS[f]!, 28, 22, 'L4_PlayerFire', (px) => paintV8FlamerMuzzle1x(px, f, 3), 0.5, 1);
    bake1x(out, V8_FLAMER_BULB_IDS[f]!, 14, 14, 'L4_PlayerFire', (px) => paintV8FlamerBulb1x(px, f));
  }

  // 4. Native-size explosions: small 24×24 (8f), medium 44×44 (10f), large 72×72 (12f)
  for (let f = 0; f < 8; f++) {
    bake1x(out, V8_EXP_SM_IDS[f]!, 24, 24, 'L5_ExplosionsPickups', (px) => paintV8Explosion1x(px, f, 8, SM_TRACKS, 'sm'));
  }
  for (let f = 0; f < 10; f++) {
    bake1x(out, V8_EXP_MD_IDS[f]!, 44, 44, 'L5_ExplosionsPickups', (px) => paintV8Explosion1x(px, f, 10, MD_TRACKS, 'md'));
  }
  for (let f = 0; f < 12; f++) {
    bake1x(out, V8_EXP_LG_IDS[f]!, 72, 72, 'L5_ExplosionsPickups', (px) => paintV8Explosion1x(px, f, 12, LG_TRACKS, 'lg'));
  }

  return out;
}
