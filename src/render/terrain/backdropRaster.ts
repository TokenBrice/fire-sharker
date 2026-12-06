/**
 * Fire Sharker v1.0 — Pure Headless Terrain Raster Utilities & 6-Mode Backdrop Painters.
 *
 * ZERO PixiJS, ZERO DOM — safe for headless Vitest palette audits and shared across
 * `sectorTerrainField.ts`, future Wave 3B/4B S2–S6 terrain fields, and `terrainRibbon.ts`.
 *
 * Every painted pixel obeys `TERRAIN_LIMITS` (`S <= 0.45, V <= 0.48`; slag `S <= 0.44`)
 * and `0` forbidden-band hits raw and across all 4 CVD/HC matrices.
 */
import { RENDER_W } from '@content/display';
import type { BiomeThemeDef } from '../biomes';

/** Toroidal buffer height in native 2× pixels (`720 + 60` spare rows for shake + scroll). */
export const TERRACE_BUF_H = 780;
export const WATER_BUF_H = 780;

/** Full 2× pixel horizontal span for the west river gorge envelope (`x ∈ [0..140]` 2× px). */
export const RIVER_ENVELOPE_MAX_X_2X = 140;

/** Deep gorge drop shadow cast onto water by the west cliff (H ≈ 196°, S ≈ 0.40, V ≈ 0.11). */
export const GORGE_SHADOW_HEX = 0x10181b;

/** 4×4 Bayer ordered dithering threshold matrix normalized to `[0, 1)`. */
export const BAYER4: readonly number[] = [
  0 / 16, 8 / 16, 2 / 16, 10 / 16,
  12 / 16, 4 / 16, 14 / 16, 6 / 16,
  3 / 16, 11 / 16, 1 / 16, 9 / 16,
  15 / 16, 7 / 16, 13 / 16, 5 / 16,
];

export function ihash(x: number, y: number): number {
  let h = Math.imul((x | 0) ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul((y | 0) ^ 0x9e3779b9, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) * (1 / 4294967296);
}

export function vnoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = ihash(ix, iy);
  const b = ihash(ix + 1, iy);
  const c = ihash(ix, iy + 1);
  const d = ihash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function bayerAt(x: number, y: number): number {
  return BAYER4[((y & 3) << 2) | (x & 3)]!;
}

/** Write a straight or premultiplied RGBA pixel from a 24-bit RGB hex. */
export function writePx(
  out: Uint8ClampedArray,
  idx: number,
  hex: number,
  a: number,
  premultiply: boolean,
): void {
  const r = (hex >>> 16) & 255;
  const g = (hex >>> 8) & 255;
  const b = hex & 255;
  if (premultiply && a < 255) {
    out[idx] = ((r * a + 127) / 255) | 0;
    out[idx + 1] = ((g * a + 127) / 255) | 0;
    out[idx + 2] = ((b * a + 127) / 255) | 0;
    out[idx + 3] = a;
  } else {
    out[idx] = r;
    out[idx + 1] = g;
    out[idx + 2] = b;
    out[idx + 3] = a;
  }
}

/** Pick from a 5-stop palette ramp using 4×4 Bayer dithering for tactile Hi-Bit gradation. */
export function pickRamp5(
  t: number,
  x: number,
  y: number,
  c0: number,
  c1: number,
  c2: number,
  c3: number,
  c4: number,
): number {
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  const scaled = clamped * 4;
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const step = idx + (frac > bayerAt(x, y) ? 1 : 0);
  if (step <= 0) return c0;
  if (step === 1) return c1;
  if (step === 2) return c2;
  if (step === 3) return c3;
  return c4;
}

/** Pick from a 4-stop palette ramp using 4×4 Bayer dithering. */
export function pickRamp4(
  t: number,
  x: number,
  y: number,
  c0: number,
  c1: number,
  c2: number,
  c3: number,
): number {
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  const scaled = clamped * 3;
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const step = idx + (frac > bayerAt(x, y) ? 1 : 0);
  if (step <= 0) return c0;
  if (step === 1) return c1;
  if (step === 2) return c2;
  return c3;
}

/**
 * Pure headless `L0a_DeepGorge` / deep backdrop toroidal rasterizer (`540×780`, periodic in Y).
 * Differentiates all 6 `WaterShaderMode`s cleanly while preserving Sector 1 (`'river'`)
 * pixel-for-pixel.
 */
export function paintDeepGorgeRgba(
  out: Uint8ClampedArray,
  theme: BiomeThemeDef,
  premultiply = false,
): void {
  const pal = theme.palette;
  const maxX = theme.hasRiverGorge ? RIVER_ENVELOPE_MAX_X_2X : RENDER_W;
  const twoPiOverH = (Math.PI * 2) / WATER_BUF_H;
  const mode = theme.waterMode;

  out.fill(0);

  for (let y = 0; y < WATER_BUF_H; y++) {
    const theta = y * twoPiOverH;
    const rowOff = y * RENDER_W * 4;
    for (let x = 0; x < maxX; x++) {
      const idx = rowOff + x * 4;
      let hex: number;

      if (mode === 'ocean') {
        // Broad oceanic abyssal trenches & gentle bathymetric contours
        const basin =
          0.44 +
          0.22 * Math.sin(x * 0.022 + theta * 2) +
          0.18 * Math.cos(x * 0.037 - theta * 4) +
          0.1 * Math.sin((x * 0.055 + theta * 3));
        const grain = (ihash(x >> 2, (y >> 2) % (WATER_BUF_H >> 2)) - 0.5) * 0.14;
        hex = pickRamp4(basin + grain, x, y, pal.deepWater, pal.baseDeep, pal.midWater, pal.baseDark);
      } else if (mode === 'slag') {
        // Cooled basaltic furnace trough crust plates
        const crust =
          0.42 +
          0.24 * Math.sin(x * 0.065 + theta * 4) +
          0.2 * Math.cos(x * 0.095 - theta * 6);
        const grit = (ihash(x >> 1, (y >> 1) % (WATER_BUF_H >> 1)) - 0.5) * 0.24;
        hex = pickRamp4(crust + grit, x, y, pal.baseDeep, pal.cliffDark, pal.deepWater, pal.midWater);
      } else if (mode === 'oasis') {
        // Stepped sandstone canyon floor under oasis water
        const strata =
          0.45 +
          0.24 * Math.sin(x * 0.05 + theta * 3) +
          0.16 * Math.cos(x * 0.11 - theta * 6);
        const sand = (ihash(x >> 1, (y >> 1) % (WATER_BUF_H >> 1)) - 0.5) * 0.18;
        hex = pickRamp4(strata + sand, x, y, pal.deepWater, pal.cliffDark, pal.midWater, pal.shallowWater);
      } else if (mode === 'ice') {
        // Deep glacial crevasse facets
        const facet =
          0.38 +
          0.26 * Math.abs(Math.sin(x * 0.045 + theta * 3) - Math.cos(x * 0.062 - theta * 5)) +
          0.12 * Math.sin(x * 0.12 + theta * 8);
        hex = pickRamp4(facet, x, y, GORGE_SHADOW_HEX, pal.deepWater, pal.cliffDark, pal.midWater);
      } else if (mode === 'cloud_sea') {
        // Deep twilight sub-cloud horizon strata
        const bank =
          0.44 +
          0.26 * Math.sin(x * 0.016 + theta * 2) +
          0.18 * Math.cos(x * 0.031 - theta * 3) +
          0.08 * Math.sin(x * 0.06 + theta * 5);
        hex = pickRamp4(bank, x, y, pal.deepWater, pal.baseDeep, pal.midWater, pal.baseDark);
      } else {
        // Sector 1 'river' — exact v0.3 riverbed relief (zero visual regression)
        const strata =
          0.42 +
          0.22 * Math.sin(x * 0.08 + theta * 5) +
          0.18 * Math.cos(x * 0.14 - theta * 9) +
          0.14 * Math.sin(x * 0.045 + theta * 2);
        const pebble = (ihash(x >> 1, (y >> 1) % (WATER_BUF_H >> 1)) - 0.5) * 0.22;
        const t = strata + pebble;
        hex = pickRamp4(
          t,
          x,
          y,
          GORGE_SHADOW_HEX,
          pal.deepWater,
          pal.cliffDark,
          pal.midWater,
        );
      }

      writePx(out, idx, hex, 255, premultiply);
    }
  }
}

/**
 * Pure headless `L0b_Water` toroidal water / slag / cloud-sea rasterizer (`540×780`, periodic in Y).
 * Differentiates all 6 `WaterShaderMode`s visually even when SwiftShader `auto/balanced` bypasses
 * `WaterFilter`, while preserving Sector 1 (`'river'`) pixel-for-pixel.
 * Uses strictly `theme.palette.deepWater / midWater / shallowWater / waterLight / waterFoam`.
 */
export function paintWaterRibbonRgba(
  out: Uint8ClampedArray,
  theme: BiomeThemeDef,
  premultiply = false,
): void {
  const pal = theme.palette;
  const maxX = theme.hasRiverGorge ? RIVER_ENVELOPE_MAX_X_2X : RENDER_W;
  const twoPiOverH = (Math.PI * 2) / WATER_BUF_H;
  const mode = theme.waterMode;

  out.fill(0);

  for (let y = 0; y < WATER_BUF_H; y++) {
    const theta = y * twoPiOverH;
    const rowOff = y * RENDER_W * 4;
    for (let x = 0; x < maxX; x++) {
      const idx = rowOff + x * 4;
      let hex: number;
      let alpha = 232;

      if (mode === 'ocean') {
        // Broad horizontal oceanic swells + scattered wind-blown whitecaps
        const swell1 = Math.sin(theta * 5 + x * 0.018 + Math.sin(x * 0.032) * 0.9);
        const swell2 = Math.cos(theta * 9 - x * 0.034);
        const chop = Math.sin(x * 0.085 + theta * 14);
        const h = 0.45 + swell1 * 0.26 + swell2 * 0.16 + chop * 0.08;
        if (swell1 > 0.88 && chop > 0.62 && ((x + (y << 1)) & 3) === 0) {
          hex = pal.waterFoam;
        } else {
          hex = pickRamp4(h, x, y, pal.deepWater, pal.midWater, pal.shallowWater, pal.waterLight);
        }
        alpha = 240;
      } else if (mode === 'slag') {
        // Viscous molten slag channels weaving between dark cooled foundry crust plates
        const cellA = Math.sin(x * 0.052 + theta * 3 + Math.cos(theta * 2) * 1.1);
        const cellB = Math.cos(x * 0.078 - theta * 5 + Math.sin(x * 0.025) * 0.8);
        const ridge = Math.abs(cellA + cellB);
        // Dark cooled crust plates where ridge is high, warm glowing slag veins where ridge is near 0
        const heat = 1 - Math.min(1, ridge * 0.65);
        const vein = Math.sin(x * 0.14 + theta * 7) * 0.08;
        if (heat > 0.88 && ((x + y) & 1) === 0) {
          hex = pal.waterFoam;
        } else {
          hex = pickRamp4(
            heat * 0.92 + vein,
            x,
            y,
            pal.deepWater,
            pal.midWater,
            pal.shallowWater,
            pal.waterLight,
          );
        }
        alpha = 246;
      } else if (mode === 'oasis') {
        // Calm mineral-teal desert oasis ripples & shallow sandbar contours
        const calm1 = Math.sin(x * 0.065 + theta * 3);
        const calm2 = Math.cos(x * 0.092 - theta * 5 + Math.sin(theta * 2) * 0.6);
        const shimmer = Math.sin(x * 0.18 + theta * 8);
        const ripple = 0.48 + calm1 * 0.2 + calm2 * 0.16 + shimmer * 0.09;
        if (calm1 > 0.86 && shimmer > 0.7 && ((x ^ y) & 3) === 0) {
          hex = pal.waterFoam;
        } else {
          hex = pickRamp4(ripple, x, y, pal.deepWater, pal.midWater, pal.shallowWater, pal.waterLight);
        }
        alpha = 228;
      } else if (mode === 'ice') {
        // Crystalline glacial floe plates with crisp angular frost seams
        const plateA = Math.sin(x * 0.058 + theta * 4);
        const plateB = Math.cos(x * 0.044 - theta * 6 + x * 0.015);
        const seam = Math.abs(plateA - plateB);
        const frost = 0.42 + (plateA * 0.5 + 0.5) * 0.28 + (plateB * 0.5 + 0.5) * 0.18;
        if (seam < 0.085 && ((x + y) & 1) === 0) {
          hex = pal.waterFoam;
        } else {
          hex = pickRamp4(frost, x, y, pal.deepWater, pal.midWater, pal.shallowWater, pal.waterLight);
        }
        alpha = 242;
      } else if (mode === 'cloud_sea') {
        // Soft billowing volumetric cloud decks (broad pillows, sunlit top-left crests)
        const billow1 = Math.sin(x * 0.019 + theta * 2 + Math.cos(theta * 1) * 0.7);
        const billow2 = Math.cos(x * 0.041 - theta * 4 + Math.sin(x * 0.014) * 1.2);
        const wisp = Math.sin(x * 0.082 + theta * 6);
        const cloud = 0.46 + billow1 * 0.28 + billow2 * 0.18 + wisp * 0.09;
        // Sunlit top-left puff ridges
        const crestSlope = Math.cos(x * 0.019 + theta * 2) * -0.06;
        const t = cloud + crestSlope;
        if (t > 0.86) {
          hex = pickRamp4((t - 0.86) * 5, x, y, pal.shallowWater, pal.waterLight, pal.waterFoam, pal.waterFoam);
        } else {
          hex = pickRamp4(t, x, y, pal.deepWater, pal.midWater, pal.shallowWater, pal.waterLight);
        }
        alpha = 224;
      } else {
        // Sector 1 'river' — exact v0.3 flowing river current bands (zero visual regression)
        const wave1 = Math.sin(x * 0.11 + theta * 7 + Math.sin(theta * 3) * 1.4);
        const wave2 = Math.cos(x * 0.19 - theta * 13);
        const streak = Math.sin(x * 0.32 + Math.sin(theta * 6) * 2.1);
        const ripple = 0.46 + wave1 * 0.22 + wave2 * 0.14 + streak * 0.12;

        if (wave1 > 0.86 && wave2 > 0.55 && ((x + y) & 3) === 0) {
          hex = pal.waterFoam;
        } else {
          hex = pickRamp4(
            ripple,
            x,
            y,
            pal.deepWater,
            pal.midWater,
            pal.shallowWater,
            pal.waterLight,
          );
        }
        alpha = 232;
      }

      writePx(out, idx, hex, alpha, premultiply);
    }
  }
}
