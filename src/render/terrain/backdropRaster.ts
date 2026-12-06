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
        // Submerged coral reefs, bathymetric shoals & sunken battleship silhouettes (0.85× L0a parallax)
        const troughHex = pal.troughWater ?? pal.deepWater;
        const basin =
          0.42 +
          0.22 * Math.sin(x * 0.02 + theta * 2) +
          0.18 * Math.cos(x * 0.035 - theta * 4) +
          0.1 * Math.sin(x * 0.052 + theta * 3);
        const shoalWave = Math.sin(x * 0.015 - theta * 1 + Math.cos(theta * 2) * 0.8);
        const reefRidge = Math.cos(x * 0.048 + theta * 3 + Math.sin(x * 0.022) * 1.1);
        const grain = (ihash(x >> 2, (y >> 2) % (WATER_BUF_H >> 2)) - 0.5) * 0.14;

        // Two periodic sunken battleship silhouettes resting on the abyssal seabed
        const wreck1Dx = x - 156;
        const wreck1Dy = ((y - 210 + WATER_BUF_H) % WATER_BUF_H) - 180;
        const wreck2Dx = x - 388;
        const wreck2Dy = ((y - 590 + WATER_BUF_H) % WATER_BUF_H) - 180;
        const inWreck = (dx: number, dy: number): number => {
          // Slight diagonal hull tilt (~18 deg)
          const u = dx * 0.95 + dy * 0.31;
          const v = -dx * 0.31 + dy * 0.95;
          const halfLen = 62;
          const absV = Math.abs(v);
          if (absV > halfLen) return 0;
          const taper = absV > 36 ? 1 - (absV - 36) / (halfLen - 36) : 1;
          const halfW = 13 * Math.max(0.15, taper);
          if (Math.abs(u) > halfW) return 0;
          // Superstructure & turret rings along centerline
          if (Math.abs(u) < 5.5 && Math.abs(v + 6) < 16) return 2;
          if (Math.abs(u) < 4.5 && (Math.abs(v - 28) < 5 || Math.abs(v + 30) < 5)) return 2;
          return 1;
        };
        const wHit = Math.max(inWreck(wreck1Dx, wreck1Dy), inWreck(wreck2Dx, wreck2Dy));
        if (wHit === 2) {
          hex = pal.cliffDark;
        } else if (wHit === 1) {
          hex = pal.structDark;
        } else if (shoalWave > 0.42 && reefRidge > 0.25) {
          // Submerged coral reef shelf catching deep filtered teal light
          hex = pickRamp4(0.55 + reefRidge * 0.35 + grain, x, y, pal.deepWater, pal.midWater, pal.shallowWater, pal.baseDark);
        } else {
          hex = pickRamp4(basin + grain, x, y, troughHex, pal.deepWater, pal.baseDeep, pal.midWater);
        }
      } else if (mode === 'slag') {
        // Darker cooled basaltic furnace trough crust plates
        const crustDark = pal.troughWater ?? pal.baseDeep;
        const crust =
          0.38 +
          0.24 * Math.sin(x * 0.065 + theta * 4) +
          0.2 * Math.cos(x * 0.095 - theta * 6);
        const grit = (ihash(x >> 1, (y >> 1) % (WATER_BUF_H >> 1)) - 0.5) * 0.22;
        hex = pickRamp4(crust + grit, x, y, crustDark, pal.baseDeep, pal.cliffDark, pal.deepWater);
      } else if (mode === 'oasis') {
        // Stepped sandstone canyon floor under oasis water
        const strata =
          0.45 +
          0.24 * Math.sin(x * 0.05 + theta * 3) +
          0.16 * Math.cos(x * 0.11 - theta * 6);
        const sand = (ihash(x >> 1, (y >> 1) % (WATER_BUF_H >> 1)) - 0.5) * 0.18;
        hex = pickRamp4(strata + sand, x, y, pal.deepWater, pal.cliffDark, pal.midWater, pal.shallowWater);
      } else if (mode === 'ice') {
        // Deep glacial crevasse facets & dark chasm floor
        const chasmDark = pal.troughWater ?? GORGE_SHADOW_HEX;
        const facet =
          0.36 +
          0.28 * Math.abs(Math.sin(x * 0.045 + theta * 3) - Math.cos(x * 0.062 - theta * 5)) +
          0.14 * Math.sin(x * 0.12 + theta * 8);
        hex = pickRamp4(facet, x, y, chasmDark, pal.deepWater, pal.cliffDark, pal.midWater);
      } else if (mode === 'cloud_sea') {
        // Twilight sub-cloud horizon strata + lower cloud deck + distant miniature escort airships
        const canyonDark = pal.troughWater ?? pal.deepWater;
        const bank =
          0.4 +
          0.26 * Math.sin(x * 0.015 + theta * 2) +
          0.18 * Math.cos(x * 0.029 - theta * 3) +
          0.09 * Math.sin(x * 0.055 + theta * 5);
        // Distant miniature escort airships cruising deep below the upper cumulus deck (0.55× parallax)
        const escort = (cx: number, cy: number): number => {
          const dx = x - cx;
          const dy = ((y - cy + WATER_BUF_H + (WATER_BUF_H >> 1)) % WATER_BUF_H) - (WATER_BUF_H >> 1);
          if (Math.abs(dy) > 22 || Math.abs(dx) > 16) return 0;
          // Fuselage
          if (Math.abs(dx) <= 3 && dy >= -18 && dy <= 16) return dy > 13 ? 3 : 2;
          // Swept wings
          if (dy >= -4 && dy <= 5 && Math.abs(dx) <= 14 - Math.abs(dy) * 1.1) return 1;
          // Tailplane
          if (dy >= 9 && dy <= 14 && Math.abs(dx) <= 7) return 1;
          return 0;
        };
        const shipHit = Math.max(escort(118, 170), escort(418, 430), escort(256, 660));
        if (shipHit === 3) {
          hex = pal.roadMark; // muted engine exhaust glow (terrain-safe)
        } else if (shipHit === 2) {
          hex = pal.structMid;
        } else if (shipHit === 1) {
          hex = pal.structDark;
        } else {
          hex = pickRamp4(bank, x, y, canyonDark, pal.deepWater, pal.midWater, pal.shallowWater);
        }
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
        // Toaplan horizontal wave-crest rows + trough shadows + 4–12 px horizontal surf dashes
        // Translucent troughs (alpha 145–175) expose 0.85× L0a submerged reefs, shoals & sunken wrecks!
        const troughHex = pal.troughWater ?? pal.deepWater;
        const rowWarp = Math.sin(x * 0.022 + theta * 2) * 1.15 + Math.cos(x * 0.055 - theta * 3) * 0.45;
        const primarySwell = Math.sin(theta * 15 + rowWarp); // 15 horizontal wave rows per 780 px (~52 px pitch)
        const secondarySwell = Math.cos(theta * 27 - x * 0.018 + Math.sin(x * 0.04) * 0.7);
        const chop = Math.sin(x * 0.075 + theta * 12);
        // Crest height [0..1]: broad sunlit horizontal crests & deep shadowed troughs
        const h = 0.5 + primarySwell * 0.34 + secondarySwell * 0.14 + chop * 0.08;

        // Horizontal 4–12 px (8–24 native 2× px) Toaplan surf dashes riding the upper crest lip
        const dashRow = (y >> 1) % (WATER_BUF_H >> 1);
        const dashSeg = Math.floor((x + Math.round(Math.sin(theta * 7) * 18)) / 24);
        const dashRoll = ihash(dashSeg, dashRow >> 2);
        const dashLocalX = ((x + Math.round(Math.sin(theta * 7) * 18)) % 24 + 24) % 24;
        const dashLen = 8 + Math.floor(dashRoll * 15); // 8..22 native 2× px (= 4..11 logical px)
        const onSurfDash =
          primarySwell > 0.78 &&
          secondarySwell > -0.15 &&
          dashRoll > 0.42 &&
          dashLocalX < dashLen;

        if (onSurfDash) {
          hex = pal.waterFoam;
          alpha = 244;
        } else if (h > 0.78) {
          // Bright crest shoulder (lifts waterLight share into ~12–16%)
          hex = pickRamp4((h - 0.72) * 3.2, x, y, pal.shallowWater, pal.waterLight, pal.waterLight, pal.waterLight);
          alpha = 236;
        } else if (h < 0.28) {
          // Deep wave trough shadow — translucent (alpha 145–175) to reveal 0.85× L0a reefs & sunken hulls!
          hex = pickRamp4(h * 3.4, x, y, troughHex, troughHex, pal.deepWater, pal.midWater);
          alpha = Math.round(145 + Math.max(0, h / 0.28) * 30);
        } else {
          hex = pickRamp4((h - 0.22) / 0.62, x, y, pal.deepWater, pal.midWater, pal.shallowWater, pal.waterLight);
          alpha = 224;
        }
      } else if (mode === 'slag') {
        // Darker cooled basalt crust plates (#1a1716, S <= 0.44) framing warm glowing molten slag veins
        const crustDark = pal.troughWater ?? pal.deepWater;
        const cellA = Math.sin(x * 0.052 + theta * 3 + Math.cos(theta * 2) * 1.1);
        const cellB = Math.cos(x * 0.078 - theta * 5 + Math.sin(x * 0.025) * 0.8);
        const ridge = Math.abs(cellA + cellB);
        // Dark cooled crust plates where ridge is high, warm glowing slag veins where ridge is near 0
        const heat = 1 - Math.min(1, ridge * 0.72);
        const vein = Math.sin(x * 0.14 + theta * 7) * 0.08;
        if (heat > 0.88 && ((x + y) & 1) === 0) {
          hex = pal.waterFoam;
        } else if (heat < 0.34) {
          hex = pickRamp4(heat * 2.8, x, y, crustDark, crustDark, pal.deepWater, pal.midWater);
        } else {
          hex = pickRamp4(
            (heat - 0.26) * 1.25 + vein,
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
        // Fixed S5 crevasse: drifting angular ice floes over deep chasm water (deepWater > 18%, alpha 180 openings!)
        const chasmDark = pal.troughWater ?? pal.deepWater;
        const plateA = Math.sin(x * 0.056 + theta * 4);
        const plateB = Math.cos(x * 0.044 - theta * 6 + x * 0.016);
        const plateC = Math.sin(x * 0.092 - theta * 8);
        // Faceted angular floe potential in [0..1]
        const floeField = 0.5 + plateA * 0.34 + plateB * 0.28 + plateC * 0.09;
        const seam = Math.abs(plateA - plateB);
        if (floeField < 0.34) {
          // Open glacial crevasse gap exposing L0a deep facets via alpha 180 parallax!
          const depthT = Math.max(0, floeField / 0.34);
          hex = pickRamp4(depthT, x, y, chasmDark, pal.deepWater, pal.deepWater, pal.midWater);
          alpha = 180;
        } else if (floeField < 0.42 || (seam < 0.075 && ((x + y) & 1) === 0)) {
          // Crisp frosted bevel edge of drifting angular ice floes
          hex = pal.waterFoam;
          alpha = 244;
        } else {
          // Faceted ice floe slab surface
          const slabT = (floeField - 0.34) / 0.72;
          hex = pickRamp4(slabT, x, y, pal.midWater, pal.shallowWater, pal.waterLight, pal.waterLight);
          alpha = 242;
        }
      } else if (mode === 'cloud_sea') {
        // Volumetric sunlit cumulus domes (#141b24 -> #7a766b) over twilight canyons with transparent rifts
        const canyonDark = pal.troughWater ?? pal.deepWater;
        // Multi-scale cumulus dome field (periodic in Y)
        const dome1 = Math.sin(x * 0.017 + theta * 2 + Math.cos(theta * 1) * 0.75);
        const dome2 = Math.cos(x * 0.036 - theta * 4 + Math.sin(x * 0.013) * 1.1);
        const puff = Math.sin(x * 0.068 + theta * 6) * 0.14 + Math.cos(x * 0.052 - theta * 5) * 0.08;
        const cloud = 0.48 + dome1 * 0.32 + dome2 * 0.22 + puff;
        // Directional top-left sunlit dome slope (sunDir ≈ [-0.64, -0.77])
        const slopeX = Math.cos(x * 0.017 + theta * 2) * 0.017 - Math.sin(x * 0.036 - theta * 4) * 0.036;
        const slopeY = Math.cos(x * 0.017 + theta * 2) * 0.016 + Math.sin(x * 0.036 - theta * 4) * 0.032;
        const sunLift = -(slopeX * theme.sunDir[0] + slopeY * theme.sunDir[1]) * 3.8;
        const lit = cloud + sunLift;

        if (cloud < 0.24) {
          // Translucent twilight canyon rift exposing L0a lower clouds & distant escort airships!
          hex = pickRamp4(Math.max(0, cloud / 0.24), x, y, canyonDark, canyonDark, pal.deepWater, pal.midWater);
          alpha = Math.round(78 + Math.max(0, cloud / 0.24) * 68);
        } else if (lit > 0.78) {
          // Sunlit warm cumulus crown (#5f666c -> #7a766b)
          hex = pickRamp4((lit - 0.76) * 3.6, x, y, pal.shallowWater, pal.waterLight, pal.waterFoam, pal.waterFoam);
          alpha = 246;
        } else {
          // Mid-cloud volumetric body shaded from twilight canyon blue up to sunlit ridge
          hex = pickRamp4((lit - 0.18) / 0.64, x, y, pal.deepWater, pal.midWater, pal.shallowWater, pal.waterLight);
          alpha = 232;
        }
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
