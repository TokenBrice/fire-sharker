import type { Px2x, BakedSprite2x } from '../px2x';
import {
  V8_FLAMER_MED_IDS,
  V8_FLAMER_WIDE_IDS,
  V8_FLAMER_MAX_IDS,
  V8_FLAMER_CROWN_LO_IDS,
  V8_FLAMER_CROWN_HI_IDS,
  V8_FLAMER_CROWN_SUPER_IDS,
  V8_FLAMER_MUZZLE_T1_IDS,
  V8_FLAMER_MUZZLE_T2_IDS,
  V8_FLAMER_MUZZLE_T3_IDS,
  V8_FLAMER_BULB_IDS,
} from './ids';
import {
  FLAME_RIM,
  FLAME_DEEP,
  FLAME_RED,
  FLAME_VERMILION,
  FLAME_ORANGE,
  FLAME_YELLOW,
  FLAME_CREAM,
  FLAME_WHITE,
  fillEllipse,
  fillFlameTongue,
  fillPuff,
  applySelectiveRim,
  pruneOrphans,
  bake1x,
} from './shared';

// ─────────────────────────────────────────────────────────────────────────────
// 1. 1989 Fire Shark Flamethrower (`wpn_flamer`) — 1× Solid Scalloped Ribbons
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Paint one of 8 scrolling 1× flamethrower body frames (`11/12/13 × 44` logical px).
 *
 * Pass 3 craft upgrades:
 *  - Smooth rounded flame-bulb end taper over top/bottom 5 px (so rotated curved sweeping flanks
 *    NEVER show flat rectangular corners!), while keeping the golden-yellow/cream spine running
 *    seamlessly into the overlap zone with ZERO dark horizontal cap lines!
 *  - Deeper, chunkier Fire Shark billowing scallops (`0.72..1.0`) along both edges for lively
 *    roaring fire texture even on long straight vertical columns!
 */
function paintV8FlamerRibbon1x(px: Px2x, frame: number, widthClass: 1 | 2 | 3): void {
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
    }

    const theta = t * Math.PI * 2 * cycles + phase;
    // Chunky, organic Fire Shark billowing scallops along left & right edges
    const lobeL = 0.74 + 0.18 * Math.sin(theta) + 0.08 * Math.sin(theta * 2 + 0.85);
    const lobeR = 0.74 + 0.18 * Math.sin(theta + 1.45) + 0.08 * Math.sin(theta * 2 - 0.75);
    const sway = Math.sin(theta * 0.5 + 0.3) * (w * 0.045);

    // Neck down to a three-pixel ignition point. Interior stitches overlap
    // the taper. Only the root remains visible against the propeller gap.
    const root = 1.5 + (h - 1 - y) * 0.72;
    const hwL = Math.min(root, Math.max(1.5, maxHalfW * endEnv * Math.min(1.0, lobeL)));
    const hwR = Math.min(root, Math.max(1.5, maxHalfW * endEnv * Math.min(1.0, lobeR)));
    const midX = cx + sway;
    leftEdge[y] = midX - hwL;
    rightEdge[y] = midX + hwR;
    spineX[y] = midX + (hwR - hwL) * 0.16;
    const knotWave = 0.5 + 0.5 * Math.sin(theta + 0.65);
    knotStrength[y] = 0.35 + 0.65 * knotWave;
  }

  // Paint solid layered fire bands row by row (outermost -> innermost, ZERO alpha holes):
  // strong dark-red crust -> scarlet -> orange -> solar yellow -> crisp white-hot core.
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
      const lightBias = xc < sx ? -0.04 : 0.05;
      const u = Math.max(0, Math.min(1, distSide + lightBias));

      const hotBoost = 0.04 * widthClass + 0.14 * knot;

      let col: number;
      if (u > 0.78) {
        col = FLAME_DEEP;
      } else if (u > 0.6) {
        col = FLAME_RED;
      } else if (u > 0.43 - hotBoost * 0.16) {
        col = FLAME_VERMILION;
      } else if (u > 0.28 - hotBoost * 0.18) {
        col = FLAME_ORANGE;
      } else if (u > 0.16 - hotBoost * 0.14) {
        col = FLAME_YELLOW;
      } else if (u > 0.08) {
        col = FLAME_CREAM;
      } else {
        col = FLAME_WHITE;
      }

      px.set(x, y, col, 255);
      if (col === FLAME_WHITE) {
        px.setEmissive(x, y, FLAME_WHITE, 230);
      } else if (col === FLAME_CREAM) {
        px.setEmissive(x, y, FLAME_CREAM, 160);
      } else if (col === FLAME_YELLOW) {
        px.setEmissive(x, y, FLAME_YELLOW, 75);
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
    const rx = Math.max(0.85, (w - 4) * (0.13 + widthClass * 0.01));
    const ry = 4.4 + widthClass * 0.35;
    fillEllipse(px, sx, py, rx + 0.55, ry + 0.9, FLAME_YELLOW, 80);
    fillEllipse(px, sx, py, rx + 0.05, ry * 0.76, FLAME_CREAM, 165);
    fillEllipse(px, sx, py - 0.3, Math.max(0.65, rx * 0.6), ry * 0.5, FLAME_WHITE, 235);
  }

  // Crisp dark-red rim (`FLAME_RIM` = #520b05) on BOTH scalloped edges (zero horizontal seam lines!)
  // so the flame pops over bright desert sand and snow, and magenta bullets read cleanly against it.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (mask[idx] === 0) {
        // Streak ellipses must stay inside the taper on both atlas pages.
        if (y >= h - 7) {
          px.set(x, y, 0, 0);
          px.setEmissive(x, y, 0, 0);
        }
        continue;
      }
      const nLt = x > 0 && mask[idx - 1]! > 0;
      const nRt = x + 1 < w && mask[idx + 1]! > 0;
      if (nLt && nRt) continue;
      if (y <= 1 || y >= h - 2) {
        px.set(x, y, FLAME_DEEP, 255);
        px.setEmissive(x, y, 0);
        continue;
      }
      px.set(x, y, FLAME_RIM, 255);
      px.setEmissive(x, y, 0);
    }
  }
}

/**
 * Paint one of 4 asymmetric boiling fireball crown frames (`lo` 22×22, `hi` 28×28, `super` 32×32).
 * Forward-surging roaring flame head (zero flower symmetry, zero alpha holes, 4-frame churning boil).
 */
export function paintV8FlamerCrown1x(px: Px2x, frame: number, variant: 'lo' | 'hi' | 'super'): void {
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
 * Paint one of 3 compact aircraft nozzle flare frames (`t1` 8×6, `t2` 10×6, `t3` 12×6, anchor `[0.5, 1]`).
 * Capped to <= 6 px tall so the red biplane hull and nose stay 100% readable at every weapon tier.
 */
function paintV8FlamerMuzzle1x(px: Px2x, frame: number, tier: 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const baseY = h - 0.8;
  const ph = (frame / 3) * Math.PI * 2;
  const pulse = 0.88 + 0.14 * Math.sin(ph);

  const tongueCount = tier === 1 ? 1 : 3;
  for (let i = 0; i < tongueCount; i++) {
    const frac = tongueCount === 1 ? 0 : i - 1;
    const tx = cx + frac * (w * 0.24);
    const len = h * (frac === 0 ? 0.78 : 0.56) * pulse;
    const ang = -Math.PI * 0.5 + frac * 0.32 + Math.sin(ph + i * 2.1) * 0.1;
    fillFlameTongue(px, tx, baseY - 0.6, ang, len, frac === 0 ? 1.6 : 1.15, FLAME_RED);
    fillFlameTongue(px, tx, baseY - 0.6, ang, len * 0.72, frac === 0 ? 1.1 : 0.85, FLAME_ORANGE);
  }
  fillEllipse(px, cx, baseY - 1.2, w * 0.34 * pulse, h * 0.3 * pulse, FLAME_ORANGE);
  fillEllipse(px, cx, baseY - 1.4, w * 0.23 * pulse, h * 0.26 * pulse, FLAME_YELLOW, 95);
  fillEllipse(px, cx, baseY - 1.2, Math.max(1.0, w * 0.14 * pulse), Math.max(0.9, h * 0.18 * pulse), FLAME_CREAM, 175);
  px.set(Math.floor(cx - 0.5), Math.max(1, Math.floor(baseY - 1.5)), FLAME_WHITE, 255);
  px.setEmissive(Math.floor(cx - 0.5), Math.max(1, Math.floor(baseY - 1.5)), FLAME_WHITE, 235);

  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
  pruneOrphans(px);
}

/** Paint one of 3 compact wingtip ignition spark-bulbs (`6×6`, anchor `[0.5, 0.5]`), clear of the wings. */
function paintV8FlamerBulb1x(px: Px2x, frame: number): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  const r = [2.3, 2.6, 2.1][frame]!;
  fillEllipse(px, cx, cy, r, r, FLAME_RED);
  fillEllipse(px, cx - 0.2, cy - 0.2, r * 0.72, r * 0.72, FLAME_ORANGE);
  fillEllipse(px, cx - 0.2, cy - 0.2, r * 0.48, r * 0.48, FLAME_YELLOW, 110);
  px.set(Math.floor(cx - 0.5), Math.floor(cy - 0.5), FLAME_WHITE, 255);
  px.setEmissive(Math.floor(cx - 0.5), Math.floor(cy - 0.5), FLAME_WHITE, 220);
  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
  pruneOrphans(px);
}

/** 4-frame Solar Flare anchor (`52×52`, L5, drawn at <= 40% alpha): white-gold sun disc with 8 rotating flare rays. */
export function paintX2FlamerSolar1x(px: Px2x, frame: number): void {
  const w = px.w;
  const cx = w * 0.5;
  const cy = w * 0.5;
  const rot = frame * (Math.PI / 16);
  for (let k = 0; k < 8; k++) {
    const a = rot + k * (Math.PI / 4);
    const len = w * (k % 2 === 0 ? 0.3 : 0.22);
    fillFlameTongue(px, cx + Math.cos(a) * 7, cy + Math.sin(a) * 7, a, len, 3.0, FLAME_RED);
    fillFlameTongue(px, cx + Math.cos(a) * 7, cy + Math.sin(a) * 7, a, len * 0.7, 1.8, FLAME_ORANGE);
  }
  fillEllipse(px, cx, cy, 10, 10, FLAME_RED);
  fillEllipse(px, cx - 0.6, cy - 0.6, 8.4, 8.4, FLAME_ORANGE);
  fillEllipse(px, cx - 1, cy - 1, 6.4, 6.4, FLAME_YELLOW, 100);
  fillEllipse(px, cx - 1.2, cy - 1.2, 4.2, 4.2, FLAME_CREAM, 180);
  fillEllipse(px, cx - 1.4, cy - 1.4, 2.2, 2.2, FLAME_WHITE, 240);
  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
  pruneOrphans(px);
}

export function bakeFlamerSprites1x(out: Map<string, BakedSprite2x>): void {
  // 1. Flamethrower 8-frame scrolling scalloped ribbons (clean 11/12/13 px center tiers
  // so twin Lv6 center streams kiss cleanly without slicing a dark seam through the white core)
  for (let f = 0; f < 8; f++) {
    bake1x(out, V8_FLAMER_MED_IDS[f]!, 11, 44, 'L4_PlayerFire', (px) => paintV8FlamerRibbon1x(px, f, 1));
    bake1x(out, V8_FLAMER_WIDE_IDS[f]!, 12, 44, 'L4_PlayerFire', (px) => paintV8FlamerRibbon1x(px, f, 2));
    bake1x(out, V8_FLAMER_MAX_IDS[f]!, 13, 44, 'L4_PlayerFire', (px) => paintV8FlamerRibbon1x(px, f, 3));
  }

  // 2. Flamethrower 4-frame boiling crowns at tip (p1: compact 14/18/24 px)
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_FLAMER_CROWN_LO_IDS[f]!, 14, 14, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'lo'));
    bake1x(out, V8_FLAMER_CROWN_HI_IDS[f]!, 18, 18, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'hi'));
    bake1x(out, V8_FLAMER_CROWN_SUPER_IDS[f]!, 24, 24, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'super'));
  }

  // 3. Flamethrower 3-frame compact aircraft nozzle flares (<= 6 px tall) & wingtip ignition sparks (6×6)
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_FLAMER_MUZZLE_T1_IDS[f]!, 8, 6, 'L4_PlayerFire', (px) => paintV8FlamerMuzzle1x(px, f, 1), 0.5, 1);
    bake1x(out, V8_FLAMER_MUZZLE_T2_IDS[f]!, 10, 6, 'L4_PlayerFire', (px) => paintV8FlamerMuzzle1x(px, f, 2), 0.5, 1);
    bake1x(out, V8_FLAMER_MUZZLE_T3_IDS[f]!, 12, 6, 'L4_PlayerFire', (px) => paintV8FlamerMuzzle1x(px, f, 3), 0.5, 1);
    bake1x(out, V8_FLAMER_BULB_IDS[f]!, 6, 6, 'L4_PlayerFire', (px) => paintV8FlamerBulb1x(px, f));
  }
}
