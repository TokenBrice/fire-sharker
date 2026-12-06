/**
 * Fire Sharker v0.3 — High-Craft `540×720` PixiJS v8 Multi-Layer Terrain Renderer (`TerrainRibbon`).
 *
 * Renders `Sector1TerrainField` + `BiomeThemeDef` into 4 canonical `L0_Terrain` child containers:
 *  - `L0a_DeepGorge`        (0.78× toroidal `540×780` deep shadowed riverbed across full river envelope)
 *  - `L0b_Water`            (0.78× toroidal `540×780` layered river currents & shoals; WaterFilter target)
 *  - `L0c_Terrace`          (1.00× toroidal `540×780` incremental row-updated opaque ground & gorge cliffs)
 *  - `L0d_CanopyAndBridges` (1.00× zero-GC pooled sprites for organic pine canopies & steel truss bridges)
 *
 * Pure headless RGBA rasterizers (`paintTerraceStripRgba`, `paintDeepGorgeRgba`, `paintWaterRibbonRgba`,
 * `bakeCanopyStampRgba`, `bakeBridgeStampRgba`) are exported so Vitest can audit every painted pixel
 * against `TERRAIN_LIMITS` (`S <= 0.45, V <= 0.48`) and 0 forbidden-band hits raw + all 4 CVD/HC matrices.
 */
import { BufferImageSource, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';
import type { BiomePalette, BiomeThemeDef } from '../biomes';
import { PLAYFIELD_H, V03_LIVING } from '../palette';
import {
  BRIDGE_SPAN_H,
  BRIDGE_SPAN_W,
  RAIL_LEFT_X,
  RAIL_RIGHT_X,
  RAIL_TRACK_1_X,
  RAIL_TRACK_2_X,
  RIVER_CLIFF_PAD,
  ROAD_HALF_WIDTH,
  ROAD_SHOULDER_HALF_WIDTH,
  Sector1TerrainField,
  riverCenterX,
  riverHalfWidth,
  roadCenterX,
  smoothstep,
  worldYToScreenY,
} from './sectorTerrainField';
import type { TerrainBridgeAnchor, TerrainCanopyStamp } from './types';

// ─────────────────────────────────────────────────────────────────────────────
// Constants & pre-allocated lookup tables
// ─────────────────────────────────────────────────────────────────────────────

/** Toroidal buffer height in native 2× pixels (`720 + 60` spare rows for shake + scroll). */
export const TERRACE_BUF_H = 780;
export const WATER_BUF_H = 780;
/** Small incremental lookahead batch (4 render rows = ~0.3ms CPU, 50% fewer WebGL uploads, zero burst spike). */
const TERRACE_LOOKAHEAD_ROWS_2X = 4;

/** Extra offscreen rows painted above/below viewport so camera shake never reveals black gaps. */
const SHAKE_PAD_ROWS_2X = 24;

/** Full 2× pixel horizontal span for the west river gorge envelope (`x ∈ [0..140]` 2× px). */
export const RIVER_ENVELOPE_MAX_X_2X = 140;

/** Pre-baked stamp dimensions in native 2× pixels. */
export const CANOPY_TEX_SIZE = 64;
export const BRIDGE_TEX_W = BRIDGE_SPAN_W * RENDER_SCALE + 8; // 116
export const BRIDGE_TEX_H = BRIDGE_SPAN_H * RENDER_SCALE + 8; // 56

/** Fixed zero-GC sprite pool capacities for `L0d_CanopyAndBridges`. */
const BRIDGE_POOL_SIZE = 8;
const CANOPY_POOL_SIZE = 80;

/** 4×4 Bayer ordered dithering threshold matrix normalized to `[0, 1)`. */
const BAYER4: readonly number[] = [
  0 / 16, 8 / 16, 2 / 16, 10 / 16,
  12 / 16, 4 / 16, 14 / 16, 6 / 16,
  3 / 16, 11 / 16, 1 / 16, 9 / 16,
  15 / 16, 7 / 16, 13 / 16, 5 / 16,
];

/** Deep gorge drop shadow cast onto water by the west cliff (H ≈ 196°, S ≈ 0.40, V ≈ 0.11). */
const GORGE_SHADOW_HEX = 0x10181b;

/**
 * Darker weathered ferro-concrete slab ramp for Seg 7–8 Fortress Staging Apron
 * (target V ≈ 0.24–0.30, S <= 0.16, strictly palette-law & 4-CVD safe so 2P 0.40α Shark Fire pops).
 */
const CONCRETE_SEAM_DARK = 0x1b1e20;
const CONCRETE_SLAB_DARK = 0x282c2e;
const CONCRETE_SLAB_MID = 0x323739;
const CONCRETE_SLAB_LIGHT = 0x3c4143;
const CONCRETE_SLAB_BEVEL = 0x484e50;

/** Discrete pre-baked pine canopy size tiers (rendered at exact `scale = 1`, zero fractional distortion). */
export type CanopySizeTier = 'small' | 'mid' | 'large';
const CANOPY_SIZE_TIERS: readonly CanopySizeTier[] = ['small', 'mid', 'large'];
const CANOPY_SIZE_SCALES: Readonly<Record<CanopySizeTier, number>> = {
  small: 0.68,
  mid: 0.84,
  large: 1.0,
};

// ─────────────────────────────────────────────────────────────────────────────
// Pure pixel & procedural noise helpers (zero allocations)
// ─────────────────────────────────────────────────────────────────────────────

function ihash(x: number, y: number): number {
  let h = Math.imul((x | 0) ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul((y | 0) ^ 0x9e3779b9, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) * (1 / 4294967296);
}

function vnoise(x: number, y: number): number {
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

function bayerAt(x: number, y: number): number {
  return BAYER4[((y & 3) << 2) | (x & 3)]!;
}

/** Write a straight or premultiplied RGBA pixel from a 24-bit RGB hex. */
function writePx(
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
function pickRamp5(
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
function pickRamp4(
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

/** Smooth continuous meadow elevation field (logical coords). */
function hillField(lx: number, wy: number): number {
  const h1 =
    0.5 +
    0.26 * Math.sin(lx * 0.028 + wy * 0.0085) +
    0.24 * Math.cos(lx * 0.019 - wy * 0.0115);
  const h2 = vnoise(lx * 0.045, wy * 0.045);
  return h1 * 0.62 + h2 * 0.38;
}

/** Evaluate high-craft variegated meadow turf color strictly from `theme.palette`. */
function sampleMeadowHex(
  px: number,
  worldRow2x: number,
  lx: number,
  wy: number,
  pal: BiomePalette,
  sunDir: readonly [number, number],
): number {
  const h = hillField(lx, wy);
  const hx = hillField(lx + 2.0, wy) - hillField(lx - 2.0, wy);
  const hy = hillField(lx, wy + 2.0) - hillField(lx, wy - 2.0);
  // Directional top-left sunlight slope shading (worldY grows upward, screenY grows downward).
  const slopeLight = -(hx * sunDir[0] - hy * sunDir[1]) * 1.45;
  // Soft 2×2 hi-bit grass-tuft modulation (cohesive pixel clusters, no harsh 1px dark speckles)
  const cellX = px >> 1;
  const cellY = worldRow2x >> 1;
  const tuftHash = ihash(cellX, cellY);
  const micro = (tuftHash - 0.5) * 0.1;

  // Smooth dappled moss pockets & gentle 2×2 Bayer-dithered grass tufts
  const mossNoise = vnoise(lx * 0.085 + 17, wy * 0.085 - 11);
  const mossDip = mossNoise > 0.68 ? -((mossNoise - 0.68) / 0.32) * 0.24 : 0;
  const tuftNoise = vnoise(lx * 0.13 - 9, wy * 0.13 + 23);
  const tuftLift =
    tuftNoise > 0.64 && tuftHash > 0.58 && ((px & 1) === 0 || (worldRow2x & 1) === 1)
      ? 0.11
      : 0;

  const shade = h * 0.7 + 0.16 + slopeLight + micro + mossDip + tuftLift;

  return pickRamp5(
    shade,
    px,
    worldRow2x,
    pal.baseDeep,
    pal.baseDark,
    pal.baseMid,
    pal.baseLight,
    pal.baseHi,
  );
}

/** Evaluate darkened weathered ferro-concrete Fortress Staging Apron pixel (`Seg 7–8`). */
function sampleConcreteHex(px: number, worldRow2x: number, lx: number, wy: number): number {
  // Modular 45×45 logical px (90×90 hi-bit px) riveted ferro-concrete slabs
  const slabSize2x = 90;
  const cellX = Math.floor(px / slabSize2x);
  const cellY = Math.floor(worldRow2x / slabSize2x);
  const localX = ((px % slabSize2x) + slabSize2x) % slabSize2x;
  const localY = ((worldRow2x % slabSize2x) + slabSize2x) % slabSize2x;

  // Recessed expansion joint seams between slabs
  if (localX <= 1 || localY <= 1) return CONCRETE_SEAM_DARK;
  // Subtle sunlit top-left slab bevel (north = high localY in worldRow2x, west = low localX)
  if (localX === 2 || localY === slabSize2x - 1) return CONCRETE_SLAB_BEVEL;
  // Shadowed bottom-right slab bevel
  if (localX === slabSize2x - 1 || localY === 2) return V03_LIVING.concreteSeam;

  // Flanking yellow-ochre diagonal hazard chevron stripes along central staging lanes
  const inChevronBand = (lx >= 74 && lx <= 82) || (lx >= 188 && lx <= 196);
  if (inChevronBand) {
    const diag = ((px + worldRow2x) & 15);
    return diag < 8 ? V03_LIVING.hazardYellow : CONCRETE_SEAM_DARK;
  }

  // Corner anchor rivet bolts on each concrete slab
  const nearCornerX = (localX >= 6 && localX <= 9) || (localX >= slabSize2x - 10 && localX <= slabSize2x - 7);
  const nearCornerY = (localY >= 6 && localY <= 9) || (localY >= slabSize2x - 10 && localY <= slabSize2x - 7);
  if (nearCornerX && nearCornerY) {
    const isHi = localX === 6 || localX === slabSize2x - 10 || localY === 9 || localY === slabSize2x - 7;
    return isHi ? CONCRETE_SLAB_BEVEL : CONCRETE_SEAM_DARK;
  }

  // Irregular armored blast grates on selected slabs (avoids rigid bright checkerboard repetition)
  const slabRoll = ihash(cellX * 7 + 3, cellY * 11 + 5);
  if (slabRoll > 0.68 && localX >= 28 && localX <= 62 && localY >= 32 && localY <= 58) {
    if (localX === 28 || localX === 62 || localY === 32 || localY === 58) {
      return CONCRETE_SEAM_DARK;
    }
    return (localY % 6) < 2 ? CONCRETE_SLAB_LIGHT : CONCRETE_SEAM_DARK;
  }

  // Weathered expansion micro-cracks & battle-worn spalling seams across slabs
  const crackField = Math.abs(vnoise(lx * 0.09 + 13.7, wy * 0.09 - 4.3) - 0.5);
  if (crackField < 0.011 && vnoise(lx * 0.045 - 5.1, wy * 0.045 + 8.9) > 0.54) {
    return crackField < 0.005 ? CONCRETE_SEAM_DARK : V03_LIVING.concreteSeam;
  }

  // Subtle per-slab weathering variation + central heavy armor tread-wear lane (V ≈ 0.24–0.30)
  const slabTint = (ihash(cellX * 19 + 1, cellY * 23 + 7) - 0.5) * 0.22;
  const wear = lx >= 96 && lx <= 174 ? -0.14 : 0;
  const grain = (vnoise(lx * 0.14, wy * 0.14) - 0.5) * 0.28 + (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.12;
  const shade = 0.48 + slabTint + wear + grain;
  return pickRamp4(
    shade,
    px,
    worldRow2x,
    CONCRETE_SLAB_DARK,
    CONCRETE_SLAB_MID,
    CONCRETE_SLAB_LIGHT,
    CONCRETE_SLAB_BEVEL,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Exported Pure Headless RGBA Rasterizers (Audited by `terrainField.test.ts`)
// ─────────────────────────────────────────────────────────────────────────────

export interface PaintTerraceStripParams {
  readonly out: Uint8ClampedArray;
  readonly width: number;
  readonly bufferHeight: number;
  readonly minWorldRow2x: number;
  readonly maxWorldRow2x: number;
  readonly field: Sector1TerrainField;
  readonly theme: BiomeThemeDef;
  /** Map worldRow2x toroidally into `[0, bufferHeight)`. Default `false` (linear top→bottom). */
  readonly toroidal?: boolean;
  /** Premultiply RGB by alpha for GPU upload. Default `false` (straight RGBA for audits). */
  readonly premultiply?: boolean;
}

/**
 * Pure headless `L0c_Terrace` rasterizer.
 *
 * Paints variegated meadow turf, beveled rocky gorge cliffs + water drop shadows,
 * curbed asphalt supply road with tire wear & dashed centerline, Seg 5–6 dual-track
 * gravel ballast + sleepers + twin steel rails, and Seg 7–8 riveted concrete fortress
 * staging apron with expansion joints, blast grates & yellow-ochre hazard chevrons.
 *
 * Every painted pixel obeys `TERRAIN_LIMITS` (`S <= 0.45, V <= 0.48`) and 0 forbidden-band
 * hits raw and across all 4 CVD/HC matrices.
 */
export function paintTerraceStripRgba(params: PaintTerraceStripParams): void {
  const {
    out,
    width,
    bufferHeight,
    minWorldRow2x,
    maxWorldRow2x,
    field,
    theme,
    toroidal = false,
    premultiply = false,
  } = params;

  const pal = theme.palette;
  const sunDir = theme.sunDir;
  const hasGorge = theme.hasRiverGorge;
  const hasRail = theme.hasRailCorridor;

  for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
    const bufRow = toroidal
      ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight
      : maxWorldRow2x - worldRow2x;
    if (bufRow < 0 || bufRow >= bufferHeight) continue;

    const wy = (worldRow2x + 0.5) / RENDER_SCALE;
    const apron = field.apronBlendAt(wy);
    const rail = hasRail ? field.railBlendAt(wy) : 0;
    const roadCx = roadCenterX(wy);

    // Inline scalar river envelope math (zero per-row heap allocation!)
    let riverActive = false;
    let wLeft = -100;
    let wRight = -100;
    let cLeft = -100;
    let cRight = -100;
    if (hasGorge) {
      const shift = apron > 0 ? smoothstep(0, 0.82, apron) * 60 : 0;
      const widthScale = apron > 0 ? 1 - smoothstep(0.25, 0.9, apron) * 0.45 : 1;
      const rCx = riverCenterX(wy) - shift;
      const rHw = riverHalfWidth(wy) * widthScale;
      const rLeft = rCx - rHw;
      const rRight = rCx + rHw;
      const rCliffRight = rRight + RIVER_CLIFF_PAD;
      if (rCliffRight > 0) {
        riverActive = true;
        // Organic high-frequency crag jitter along the river cliff rims (logical px)
        const cragL = (vnoise(wy * 0.085, 3.1) - 0.5) * 2.2;
        const cragR = (vnoise(wy * 0.085, 19.7) - 0.5) * 2.2;
        wLeft = rLeft + cragL * 0.35;
        wRight = rRight + cragR * 0.35;
        cLeft = rLeft - RIVER_CLIFF_PAD + cragL;
        cRight = rCliffRight + cragR;
      }
    }

    // Road dash pattern (10 logical px dash, 12 logical px gap)
    const roadDashPhase = (((Math.floor(wy) % 22) + 22) % 22);
    const isRoadDash = roadDashPhase < 10;
    const isRoadCrack = (((Math.floor(wy) % 64) + 64) % 64) === 0;

    // Rail timber sleeper cadence (every 6 logical px = 12 hi-bit px)
    const sleeperPhase = (((worldRow2x % 12) + 12) % 12);
    const isSleeper = sleeperPhase < 4;
    const isRailGlint = (((worldRow2x % 24) + 24) % 24) < 3;

    const rowOffset = bufRow * width * 4;

    for (let px = 0; px < width; px++) {
      const idx = rowOffset + px * 4;
      const lx = (px + 0.5) / RENDER_SCALE;

      // ── 1. Seg 7–8 Riveted Concrete Fortress Staging Apron ─────────────────
      if (apron >= 0.56) {
        const hex = sampleConcreteHex(px, worldRow2x, lx, wy);
        writePx(out, idx, hex, 255, premultiply);
        continue;
      }

      // Transition hazard chevron threshold band (`apron ∈ [0.36, 0.56)`)
      if (apron >= 0.36) {
        if (apron >= 0.42 && apron <= 0.51) {
          // Crisp fortified retaining wall + yellow-ochre diagonal hazard chevron bar
          if (apron < 0.435 || apron > 0.495) {
            writePx(out, idx, V03_LIVING.concreteSeam, 255, premultiply);
          } else {
            const diag = ((px + worldRow2x) & 15);
            const hex = diag < 8 ? V03_LIVING.hazardYellow : V03_LIVING.concreteSeam;
            writePx(out, idx, hex, 255, premultiply);
          }
          continue;
        }
        // Concrete approach verge & compacted retaining collar
        const vergeNoise = vnoise(lx * 0.16, wy * 0.16);
        const hex =
          apron > 0.51
            ? sampleConcreteHex(px, worldRow2x, lx, wy)
            : pickRamp4(
                0.35 + vergeNoise * 0.45,
                px,
                worldRow2x,
                CONCRETE_SEAM_DARK,
                CONCRETE_SLAB_DARK,
                CONCRETE_SLAB_MID,
                CONCRETE_SLAB_LIGHT,
              );
        writePx(out, idx, hex, 255, premultiply);
        continue;
      }

      // ── 2. Sunken West River Gorge Cutout & Beveled Rocky Cliffs ───────────
      if (riverActive) {
        // Inside the meandering river cutout: transparent so L0a_DeepGorge + L0b_Water show through!
        if (lx > wLeft && lx < wRight) {
          // West cliff casts a crisp dark drop shadow onto the water immediately east of wLeft
          const distFromWestBank = lx - wLeft;
          if (distFromWestBank < 3.6) {
            const shadowAlpha = Math.round((1 - distFromWestBank / 3.6) * 165);
            writePx(out, idx, GORGE_SHADOW_HEX, shadowAlpha, premultiply);
          } else {
            out[idx] = 0;
            out[idx + 1] = 0;
            out[idx + 2] = 0;
            out[idx + 3] = 0;
          }
          continue;
        }

        // West rocky cliff face (shadowed inner drop facing east, sunlit top rim)
        if (lx >= cLeft && lx <= wLeft) {
          const t = (lx - cLeft) / Math.max(0.5, wLeft - cLeft); // 0 = outer lip, 1 = water edge
          const strata = (vnoise(lx * 0.35, wy * 0.18) - 0.5) * 0.28;
          const hex =
            t < 0.22
              ? pal.cliffLight
              : pickRamp4(
                  0.62 - t * 0.58 + strata,
                  px,
                  worldRow2x,
                  pal.cliffDark,
                  pal.cliffMid,
                  pal.cliffLight,
                  pal.cliffHi,
                );
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // East rocky cliff face (sunlit inner rock wall facing west/top-left sun + dark turf lip)
        if (lx >= wRight && lx <= cRight) {
          const t = (lx - wRight) / Math.max(0.5, cRight - wRight); // 0 = water edge, 1 = meadow rim
          const strata = (vnoise(lx * 0.35, wy * 0.18) - 0.5) * 0.28;
          const crack = ihash(Math.floor(lx * 1.5), Math.floor(wy * 0.25));
          let hex: number;
          if (t > 0.84) {
            hex = pal.baseDeep; // crisp turf overhang shadow lip
          } else if (crack > 0.92 && t > 0.2 && t < 0.8) {
            hex = pal.cliffDark; // vertical fracture line
          } else {
            hex = pickRamp4(
              0.22 + t * 0.72 + strata,
              px,
              worldRow2x,
              pal.cliffDark,
              pal.cliffMid,
              pal.cliffLight,
              pal.cliffHi,
            );
          }
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }
      }

      // ── 3. Seg 5–6 Dual-Track Railway Corridor (`x ∈ [214, 236]`) ─────────
      if (rail > 0.15 && lx >= RAIL_LEFT_X - 2 && lx <= RAIL_RIGHT_X + 2) {
        const railFadeOk = rail >= 0.85 || bayerAt(px, worldRow2x) < rail;
        if (railFadeOk) {
          const dTrack1 = Math.abs(lx - RAIL_TRACK_1_X);
          const dTrack2 = Math.abs(lx - RAIL_TRACK_2_X);
          const onRail1 = Math.abs(dTrack1 - 2.0) <= 0.6;
          const onRail2 = Math.abs(dTrack2 - 2.0) <= 0.6;

          if (onRail1 || onRail2) {
            // Glinting steel rail: west edge sunlit (`railHi`/`railSteel`), east edge shadowed
            const isLeftHalf = (px & 1) === 0;
            const hex =
              isLeftHalf && isRailGlint
                ? V03_LIVING.railHi
                : isLeftHalf
                  ? V03_LIVING.railSteel
                  : V03_LIVING.bridgeDark;
            writePx(out, idx, hex, 255, premultiply);
            continue;
          }

          // Cross-laid timber sleepers under both tracks
          if (isSleeper && (dTrack1 <= 3.6 || dTrack2 <= 3.6)) {
            const hex = sleeperPhase === 0 ? pal.accentRust : V03_LIVING.sleeperDark;
            writePx(out, idx, hex, 255, premultiply);
            continue;
          }

          // Crushed granite gravel ballast bed with sloped shoulders
          const distEdge = Math.min(lx - (RAIL_LEFT_X - 2), RAIL_RIGHT_X + 2 - lx);
          const gravel = ihash(px, worldRow2x);
          let hex: number;
          if (distEdge < 1.5) {
            hex = gravel > 0.5 ? V03_LIVING.ballastDark : pal.baseDark;
          } else {
            hex =
              gravel > 0.72
                ? pal.cliffLight
                : gravel > 0.35
                  ? V03_LIVING.ballastMid
                  : V03_LIVING.ballastDark;
          }
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }
      }

      // ── 4. Winding Eastern Tarmac Supply Road ──────────────────────────────
      const dxRoad = lx - roadCx;
      const absDxRoad = Math.abs(dxRoad);
      if (absDxRoad <= ROAD_SHOULDER_HALF_WIDTH) {
        let hex: number;
        if (absDxRoad <= ROAD_HALF_WIDTH) {
          // Asphalt roadbed
          if (absDxRoad <= 0.65 && isRoadDash) {
            hex = pal.roadMark; // dashed centerline
          } else if (isRoadCrack && ihash(px >> 1, worldRow2x) > 0.35) {
            hex = pal.roadDark; // subtle transverse crack
          } else {
            // Twin subtle tire-wear bands at ±4.5 logical px from centerline
            const tireDist = Math.abs(absDxRoad - 4.5);
            const tireWear = tireDist < 1.8 ? -0.22 : 0;
            const grit = (ihash(px, worldRow2x) - 0.5) * 0.25;
            const t = 0.52 + tireWear + grit;
            hex = t < 0.36 ? pal.roadDark : t < 0.68 ? pal.roadMid : pal.roadLight;
          }
        } else if (absDxRoad <= ROAD_HALF_WIDTH + 1.5) {
          // Crisp beveled curb stones (west curb shadowed, east curb catches top-left sun)
          const curbJoint = (((worldRow2x % 16) + 16) % 16) === 0;
          if (curbJoint) {
            hex = pal.cliffDark;
          } else {
            hex = dxRoad < 0 ? pal.cliffMid : pal.cliffHi;
          }
        } else {
          // Compacted dirt / gravel road verge blending into turf
          const g = ihash(px, worldRow2x);
          hex = g > 0.62 ? pal.cliffMid : g > 0.28 ? pal.accentRust : pal.baseDark;
        }
        writePx(out, idx, hex, 255, premultiply);
        continue;
      }

      // ── 5. Variegated Meadow Turf + Soft Apron Gravel Approach ─────────────
      let hex = sampleMeadowHex(px, worldRow2x, lx, wy, pal, sunDir);
      if (apron > 0.05) {
        // Graded compacted earth/gravel approach before the concrete threshold
        const blendT = apron / 0.36;
        if (bayerAt(px, worldRow2x) < blendT * 0.72) {
          const g = ihash(px, worldRow2x);
          hex = g > 0.6 ? pal.cliffMid : g > 0.25 ? V03_LIVING.ballastMid : V03_LIVING.ballastDark;
        }
      }
      writePx(out, idx, hex, 255, premultiply);
    }
  }
}

/**
 * Pure headless `L0a_DeepGorge` toroidal riverbed rasterizer (`540×780`, periodic in Y).
 * Paints deep shadowed canyon riverbed rocks & sediment strata across the full river
 * envelope (`x ∈ [0..140]` 2× px), or full width when `!theme.hasRiverGorge`.
 */
export function paintDeepGorgeRgba(
  out: Uint8ClampedArray,
  theme: BiomeThemeDef,
  premultiply = false,
): void {
  const pal = theme.palette;
  const maxX = theme.hasRiverGorge ? RIVER_ENVELOPE_MAX_X_2X : RENDER_W;
  const twoPiOverH = (Math.PI * 2) / WATER_BUF_H;

  out.fill(0);

  for (let y = 0; y < WATER_BUF_H; y++) {
    const theta = y * twoPiOverH;
    const rowOff = y * RENDER_W * 4;
    for (let x = 0; x < maxX; x++) {
      const idx = rowOff + x * 4;
      // Seamless vertical periodic riverbed relief
      const strata =
        0.42 +
        0.22 * Math.sin(x * 0.08 + theta * 5) +
        0.18 * Math.cos(x * 0.14 - theta * 9) +
        0.14 * Math.sin(x * 0.045 + theta * 2);
      const pebble = (ihash(x >> 1, (y >> 1) % (WATER_BUF_H >> 1)) - 0.5) * 0.22;
      const t = strata + pebble;
      const hex = pickRamp4(
        t,
        x,
        y,
        GORGE_SHADOW_HEX,
        pal.deepWater,
        pal.cliffDark,
        pal.midWater,
      );
      writePx(out, idx, hex, 255, premultiply);
    }
  }
}

/**
 * Pure headless `L0b_Water` toroidal river water surface rasterizer (`540×780`, periodic in Y).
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

  out.fill(0);

  for (let y = 0; y < WATER_BUF_H; y++) {
    const theta = y * twoPiOverH;
    const rowOff = y * RENDER_W * 4;
    for (let x = 0; x < maxX; x++) {
      const idx = rowOff + x * 4;
      // Flowing river current bands & subtle periodic shimmer ripples
      const wave1 = Math.sin(x * 0.11 + theta * 7 + Math.sin(theta * 3) * 1.4);
      const wave2 = Math.cos(x * 0.19 - theta * 13);
      const streak = Math.sin(x * 0.32 + Math.sin(theta * 6) * 2.1);
      const ripple = 0.46 + wave1 * 0.22 + wave2 * 0.14 + streak * 0.12;

      // Subtle elongated foam highlights along current crests (never harsh white)
      let hex: number;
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
      // Slight translucency (alpha 232) so deep riverbed strata subtly read beneath
      writePx(out, idx, hex, 232, premultiply);
    }
  }
}

/**
 * Pure headless organic multi-circle pine canopy / charred stump rasterizer (`64×64` 2× px).
 * Never draws square blocks — builds scalloped conifer bough clusters in 3 discrete pre-baked
 * size tiers (`small`, `mid`, `large`) rendered at exact `scale = 1`, with soft drop shadows
 * matching top-left directional sunlight (`theme.sunDir`).
 */
export function bakeCanopyStampRgba(
  theme: BiomeThemeDef,
  variant: 0 | 1,
  charred: boolean,
  premultiply = false,
  sizeTier: CanopySizeTier = 'large',
): Uint8ClampedArray {
  const size = CANOPY_TEX_SIZE;
  const out = new Uint8ClampedArray(size * size * 4);
  const pal = theme.palette;
  const sunDir = theme.sunDir;
  const sizeScale = CANOPY_SIZE_SCALES[sizeTier];
  const cx = size * 0.5;
  const cy = size * 0.5;

  if (charred) {
    // Charred scorch ring + splintered burnt pine trunk stump (all Palette-Law terrain safe)
    const stumpR = 6.5 * sizeScale;
    const coreR = 3.0 * sizeScale;
    const ashR = 18.0 * sizeScale;
    const ashSpan = Math.max(4, ashR - stumpR);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        const ragged = Math.sin(angle * (variant === 0 ? 7 : 9) + variant) * 2.2 * sizeScale;
        const idx = (y * size + x) * 4;
        if (dist <= stumpR + ragged * 0.45) {
          // Splintered burnt stump core
          const lit = dx * sunDir[0] + dy * sunDir[1] > 0.5;
          const hex =
            dist < coreR
              ? pal.accentRust
              : lit
                ? V03_LIVING.huskRim
                : V03_LIVING.huskMid;
          writePx(out, idx, hex, 255, premultiply);
        } else if (dist <= ashR + ragged) {
          // Soft dark scorched ash ring on ground
          const falloff = 1 - (dist - stumpR) / ashSpan;
          const alpha = Math.max(0, Math.min(185, Math.round(falloff * 185)));
          const hex = ihash(x >> 1, y >> 1) > 0.62 ? V03_LIVING.huskMid : V03_LIVING.huskDark;
          if (alpha > 12) writePx(out, idx, hex, alpha, premultiply);
        }
      }
    }
    return out;
  }

  // Organic cluster of 6 overlapping circular conifer bough lobes scaled cleanly to sizeTier
  const baseLobes: readonly (readonly [number, number, number])[] =
    variant === 0
      ? [
          [0, 0, 17],
          [-10, -7, 13],
          [11, -6, 12],
          [-9, 9, 12],
          [9, 8, 13],
          [1, -12, 11],
        ]
      : [
          [0, 0, 16],
          [-11, -3, 13],
          [10, -9, 12],
          [-6, 10, 13],
          [11, 6, 12],
          [-2, -11, 11],
        ];
  const lobes: readonly (readonly [number, number, number])[] = baseLobes.map(([lx, ly, lr]) => [
    lx * sizeScale,
    ly * sizeScale,
    lr * sizeScale,
  ]);

  // Cast shadow offset opposite top-left sunlight vector (falls toward bottom-right +x, +y)
  const shadowOffX = -sunDir[0] * 7.8 * sizeScale;
  const shadowOffY = -sunDir[1] * 7.8 * sizeScale;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dxC = x - cx;
      const dyC = y - cy;

      // 1. Check whether pixel falls inside any scalloped bough lobe
      let bestDepth = -1;
      let bestLobeDx = 0;
      let bestLobeDy = 0;
      for (let i = 0; i < lobes.length; i++) {
        const [lx, ly, lr] = lobes[i]!;
        const ddx = dxC - lx;
        const ddy = dyC - ly;
        const d = Math.hypot(ddx, ddy);
        const ang = Math.atan2(ddy, ddx);
        // Jagged pine-needle silhouette modulation
        const needle = Math.sin(ang * 9 + i * 1.7 + variant) * 1.35 * sizeScale;
        const effR = lr + needle;
        if (d <= effR) {
          const depth = 1 - d / effR;
          if (depth > bestDepth) {
            bestDepth = depth;
            bestLobeDx = ddx / Math.max(1, effR);
            bestLobeDy = ddy / Math.max(1, effR);
          }
        }
      }

      if (bestDepth >= 0) {
        // Sunlit top-left dome shading over conifer crown (aligned with theme.sunDir)
        const sunDot = bestLobeDx * sunDir[0] + bestLobeDy * sunDir[1];
        const domeLight =
          0.34 +
          bestDepth * 0.42 +
          sunDot * 0.32 +
          (ihash(x >> 1, y >> 1) - 0.5) * 0.1;
        const hex = pickRamp5(
          domeLight,
          x,
          y,
          pal.canopyDeep,
          pal.canopyMid,
          pal.canopyTop,
          pal.canopyHi,
          pal.canopyTip,
        );
        writePx(out, idx, hex, 255, premultiply);
        continue;
      }

      // 2. Subtle drop shadow cast toward bottom-right matching top-left sunlight
      let bestShadow = 0;
      for (let i = 0; i < lobes.length; i++) {
        const [lx, ly, lr] = lobes[i]!;
        const ddx = dxC - (lx + shadowOffX);
        const ddy = dyC - (ly + shadowOffY);
        const d2 = ddx * ddx + ddy * ddy;
        const coreR = lr * 0.96;
        const penumbraR = lr * 1.1;
        if (d2 <= coreR * coreR) {
          bestShadow = 2;
          break;
        } else if (d2 <= penumbraR * penumbraR) {
          bestShadow = 1;
        }
      }
      if (bestShadow === 2) {
        writePx(out, idx, pal.canopyFloor, 136, premultiply);
      } else if (bestShadow === 1 && bayerAt(x, y) < 0.55) {
        writePx(out, idx, pal.canopyFloor, 72, premultiply);
      }
    }
  }
  return out;
}

/**
 * Pure headless riveted steel truss bridge rasterizer (`116×56` 2× px).
 * Renders both `'road'` and `'rail'` spans in intact OR snapped/destroyed ruin states.
 */
export function bakeBridgeStampRgba(
  theme: BiomeThemeDef,
  kind: 'road' | 'rail',
  destroyed: boolean,
  premultiply = false,
): Uint8ClampedArray {
  const w = BRIDGE_TEX_W;
  const h = BRIDGE_TEX_H;
  const out = new Uint8ClampedArray(w * h * 4);
  const pal = theme.palette;

  const padX = 4;
  const padY = 4;
  const spanW = BRIDGE_SPAN_W * RENDER_SCALE; // 108
  const spanH = BRIDGE_SPAN_H * RENDER_SCALE; // 48
  const x0 = padX;
  const x1 = padX + spanW - 1;
  const y0 = padY;
  const y1 = padY + spanH - 1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inBody = x >= x0 && x <= x1 && y >= y0 && y <= y1;

      if (!inBody) {
        // Cast drop shadow onto river below (+4, +5 hi-bit px)
        const sx = x - 4;
        const sy = y - 5;
        if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) {
          if (destroyed) {
            const relX = (sx - x0) / spanW;
            const jag = Math.sin(sy * 0.35) * 0.06;
            if (relX > 0.28 + jag && relX < 0.72 + jag) continue;
          }
          writePx(out, idx, GORGE_SHADOW_HEX, 150, premultiply);
        }
        continue;
      }

      const lx = x - x0;
      const ly = y - y0;

      // Destroyed bridge: gaping chasm across middle `[0.28..0.72]` with jagged snapped stubs
      if (destroyed) {
        const relX = lx / spanW;
        const jagL = 0.27 + Math.sin(ly * 0.38) * 0.055 + (ihash(ly, 1) - 0.5) * 0.03;
        const jagR = 0.73 + Math.cos(ly * 0.34) * 0.055 + (ihash(ly, 2) - 0.5) * 0.03;
        if (relX > jagL && relX < jagR) {
          continue; // collapsed open gorge chasm
        }
        // Scorched ragged break edge
        if (Math.abs(relX - jagL) < 0.035 || Math.abs(relX - jagR) < 0.035) {
          const hex = ihash(x, y) > 0.45 ? V03_LIVING.huskDark : V03_LIVING.huskRim;
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }
      }

      // Stone / reinforced concrete west & east bridge abutments
      if (lx < 12 || lx >= spanW - 12) {
        const isEdge = lx === 0 || lx === spanW - 1 || ly === 0 || ly === spanH - 1;
        const isBevel = lx === 1 || ly === 1;
        const hex = isEdge
          ? pal.cliffDark
          : isBevel
            ? pal.cliffHi
            : ihash(x >> 1, y >> 1) > 0.5
              ? pal.cliffLight
              : pal.cliffMid;
        writePx(out, idx, hex, 255, premultiply);
        continue;
      }

      // Riveted top & bottom steel I-beam truss chords
      if (ly < 7 || ly >= spanH - 7) {
        const isOuterEdge = ly === 0 || ly === spanH - 1;
        const isInnerEdge = ly === 6 || ly === spanH - 7;
        const isRivet = (lx % 8 === 4) && (ly === 3 || ly === spanH - 4);
        const hex = isOuterEdge || isInnerEdge
          ? V03_LIVING.bridgeDark
          : isRivet
            ? V03_LIVING.bridgeHi
            : ly < 4 || ly === spanH - 6
              ? V03_LIVING.bridgeLight
              : V03_LIVING.bridgeMid;
        writePx(out, idx, hex, 255, premultiply);
        continue;
      }

      // Cross-bracing steel truss gussets every 18 hi-bit px
      const trussPhase = lx % 18;
      if (trussPhase === 0 || trussPhase === 1) {
        const hex = trussPhase === 0 ? V03_LIVING.bridgeLight : V03_LIVING.bridgeDark;
        writePx(out, idx, hex, 255, premultiply);
        continue;
      }

      // Interior bridge deck (`'road'` vs `'rail'`)
      if (kind === 'road') {
        const midY = spanH * 0.5;
        const isDash = Math.abs(ly - midY) < 1.2 && (lx % 16) < 9;
        const hex = isDash
          ? pal.roadMark
          : ihash(x, y) > 0.65
            ? pal.roadLight
            : ihash(x, y) > 0.25
              ? pal.roadMid
              : pal.roadDark;
        writePx(out, idx, hex, 255, premultiply);
      } else {
        // Steel rail truss bridge: twin glinting horizontal steel rails over dark cross-ties
        const onRail =
          Math.abs(ly - 15) <= 1 ||
          Math.abs(ly - 22) <= 1 ||
          Math.abs(ly - 26) <= 1 ||
          Math.abs(ly - 33) <= 1;
        if (onRail) {
          const isHi = ly === 14 || ly === 21 || ly === 25 || ly === 32;
          writePx(out, idx, isHi ? V03_LIVING.railHi : V03_LIVING.railSteel, 255, premultiply);
        } else if ((lx % 6) < 3) {
          writePx(out, idx, V03_LIVING.sleeperDark, 255, premultiply);
        } else {
          writePx(out, idx, V03_LIVING.bridgeDark, 255, premultiply);
        }
      }
    }
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// PixiJS v8 Texture helper
// ─────────────────────────────────────────────────────────────────────────────

function createBufferTexture(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  label: string,
): { source: BufferImageSource; texture: Texture } {
  const source = new BufferImageSource({
    resource: rgba,
    width,
    height,
    format: 'rgba8unorm',
    alphaMode: 'premultiplied-alpha',
    scaleMode: 'nearest',
    antialias: false,
    autoGenerateMipmaps: false,
    label,
  });
  const texture = new Texture({ source, label });
  return { source, texture };
}

// ─────────────────────────────────────────────────────────────────────────────
// TerrainRibbon (PixiJS v8 Multi-Layer Terrain Renderer)
// ─────────────────────────────────────────────────────────────────────────────

export interface TerrainRibbonUpdateOptions {
  /** Accumulated logical scroll position (`scrollPx`). */
  readonly scrollPx: number;
  /** Optional set of canopy stamp IDs charred into burnt stumps by combat. */
  readonly charredCanopyIds?: ReadonlySet<number>;
  /** Optional set of bridge anchor IDs snapped into ruins by combat. */
  readonly destroyedBridgeIds?: ReadonlySet<number>;
}

const EMPTY_ID_SET: ReadonlySet<number> = new Set<number>();

export class TerrainRibbon {
  readonly deepGorgeContainer: Container;
  readonly waterContainer: Container;
  readonly terraceContainer: Container;
  readonly canopyAndBridgesContainer: Container;

  private readonly ownsContainers: boolean;
  private readonly field: Sector1TerrainField;
  private theme: BiomeThemeDef;

  // L0a_DeepGorge (`540×780`, 0.78× parallax)
  private readonly gorgeRgba: Uint8ClampedArray;
  private readonly gorgeSource: BufferImageSource;
  private readonly gorgeTexture: Texture;
  private readonly gorgeCorridorTexture: Texture;
  private readonly gorgeSpriteA: Sprite;
  private readonly gorgeSpriteB: Sprite;

  // L0b_Water (`540×780`, 0.78× parallax)
  private readonly waterRgba: Uint8ClampedArray;
  private readonly waterSource: BufferImageSource;
  private readonly waterTexture: Texture;
  private readonly waterCorridorTexture: Texture;
  private readonly waterSpriteA: Sprite;
  private readonly waterSpriteB: Sprite;

  // L0c_Terrace (`540×780`, 1.00× incrementally row-updated toroidal strip)
  private readonly terraceRgba: Uint8ClampedArray;
  private readonly terraceSource: BufferImageSource;
  private readonly terraceTexture: Texture;
  private readonly terraceSpriteA: Sprite;
  private readonly terraceSpriteB: Sprite;
  private paintedMinRow2x = 1;
  private paintedMaxRow2x = 0;
  private lastLedgerRevision = -1;
  private lastResetGeneration = -1;
  private readonly terracePaintScratch: {
    out: Uint8ClampedArray;
    width: number;
    bufferHeight: number;
    minWorldRow2x: number;
    maxWorldRow2x: number;
    field: Sector1TerrainField;
    theme: BiomeThemeDef;
    toroidal: boolean;
    premultiply: boolean;
  };

  // L0d_CanopyAndBridges (1.00× zero-GC pre-baked textures in 3 discrete sizes & pooled sprites)
  private canopyIntactTex: readonly [
    readonly [Texture, Texture],
    readonly [Texture, Texture],
    readonly [Texture, Texture],
  ];
  private canopyCharredTex: readonly [
    readonly [Texture, Texture],
    readonly [Texture, Texture],
    readonly [Texture, Texture],
  ];
  private bridgeRoadIntactTex: Texture;
  private bridgeRoadDestroyedTex: Texture;
  private bridgeRailIntactTex: Texture;
  private bridgeRailDestroyedTex: Texture;

  private readonly bridgeSprites: Sprite[] = [];
  private readonly canopySprites: Sprite[] = [];
  private readonly bridgeScratch: TerrainBridgeAnchor[] = [];
  private readonly canopyScratch: TerrainCanopyStamp[] = [];

  private destroyed = false;

  constructor(
    parentL0: Container,
    field: Sector1TerrainField,
    theme: BiomeThemeDef,
    existingContainers?: {
      readonly deepGorge: Container;
      readonly water: Container;
      readonly terrace: Container;
      readonly canopyAndBridges: Container;
    },
  ) {
    this.field = field;
    this.theme = theme;
    this.ownsContainers = existingContainers === undefined;

    if (existingContainers) {
      this.deepGorgeContainer = existingContainers.deepGorge;
      this.waterContainer = existingContainers.water;
      this.terraceContainer = existingContainers.terrace;
      this.canopyAndBridgesContainer = existingContainers.canopyAndBridges;
    } else {
      // Mount exact 4 canonical L0 child containers in strict bottom→top order
      this.deepGorgeContainer = new Container({ label: 'L0a_DeepGorge' });
      this.waterContainer = new Container({ label: 'L0b_Water' });
      this.terraceContainer = new Container({ label: 'L0c_Terrace' });
      this.canopyAndBridgesContainer = new Container({ label: 'L0d_CanopyAndBridges' });

      parentL0.addChild(
        this.deepGorgeContainer,
        this.waterContainer,
        this.terraceContainer,
        this.canopyAndBridgesContainer,
      );
    }

    // Allocate toroidal RGBA buffers ONCE
    this.gorgeRgba = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    this.waterRgba = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    this.terraceRgba = new Uint8ClampedArray(RENDER_W * TERRACE_BUF_H * 4);
    this.terracePaintScratch = {
      out: this.terraceRgba,
      width: RENDER_W,
      bufferHeight: TERRACE_BUF_H,
      minWorldRow2x: 0,
      maxWorldRow2x: 0,
      field: this.field,
      theme: this.theme,
      toroidal: true,
      premultiply: true,
    };

    paintDeepGorgeRgba(this.gorgeRgba, theme, true);
    paintWaterRibbonRgba(this.waterRgba, theme, true);

    const corridorW = Math.min(RENDER_W, RIVER_ENVELOPE_MAX_X_2X + 12);
    const gorgeTex = createBufferTexture(this.gorgeRgba, RENDER_W, WATER_BUF_H, 'terrain:L0a_DeepGorge');
    this.gorgeSource = gorgeTex.source;
    this.gorgeTexture = gorgeTex.texture;
    this.gorgeCorridorTexture = new Texture({
      source: this.gorgeSource,
      frame: new Rectangle(0, 0, corridorW, WATER_BUF_H),
      label: 'terrain:L0a_DeepGorge:corridor',
    });
    const activeGorgeTex = theme.waterPlane === 'sunken_gorge' ? this.gorgeCorridorTexture : this.gorgeTexture;
    this.gorgeSpriteA = new Sprite({ texture: activeGorgeTex, roundPixels: true });
    this.gorgeSpriteB = new Sprite({ texture: activeGorgeTex, roundPixels: true });
    this.deepGorgeContainer.addChild(this.gorgeSpriteA, this.gorgeSpriteB);

    const waterTex = createBufferTexture(this.waterRgba, RENDER_W, WATER_BUF_H, 'terrain:L0b_Water');
    this.waterSource = waterTex.source;
    this.waterTexture = waterTex.texture;
    this.waterCorridorTexture = new Texture({
      source: this.waterSource,
      frame: new Rectangle(0, 0, corridorW, WATER_BUF_H),
      label: 'terrain:L0b_Water:corridor',
    });
    const activeWaterTex = theme.waterPlane === 'sunken_gorge' ? this.waterCorridorTexture : this.waterTexture;
    this.waterSpriteA = new Sprite({ texture: activeWaterTex, roundPixels: true });
    this.waterSpriteB = new Sprite({ texture: activeWaterTex, roundPixels: true });
    this.waterContainer.addChild(this.waterSpriteA, this.waterSpriteB);

    const terraceTex = createBufferTexture(this.terraceRgba, RENDER_W, TERRACE_BUF_H, 'terrain:L0c_Terrace');
    this.terraceSource = terraceTex.source;
    this.terraceTexture = terraceTex.texture;
    this.terraceSpriteA = new Sprite({ texture: this.terraceTexture, roundPixels: true });
    this.terraceSpriteB = new Sprite({ texture: this.terraceTexture, roundPixels: true });
    this.terraceContainer.addChild(this.terraceSpriteA, this.terraceSpriteB);

    // Pre-bake L0d canopy (3 discrete sizes × 2 variants) & bridge stamp textures ONCE
    this.canopyIntactTex = this.bakeCanopySet(theme, false);
    this.canopyCharredTex = this.bakeCanopySet(theme, true);
    this.bridgeRoadIntactTex = this.bakeBridgeTex(theme, 'road', false);
    this.bridgeRoadDestroyedTex = this.bakeBridgeTex(theme, 'road', true);
    this.bridgeRailIntactTex = this.bakeBridgeTex(theme, 'rail', false);
    this.bridgeRailDestroyedTex = this.bakeBridgeTex(theme, 'rail', true);

    // Pre-allocate zero-GC sprite pools for bridges (under) and canopies (over)
    for (let i = 0; i < BRIDGE_POOL_SIZE; i++) {
      const sp = new Sprite({ texture: this.bridgeRoadIntactTex, roundPixels: true });
      sp.anchor.set(0.5, 0.5);
      sp.visible = false;
      this.canopyAndBridgesContainer.addChild(sp);
      this.bridgeSprites.push(sp);
    }
    for (let i = 0; i < CANOPY_POOL_SIZE; i++) {
      const sp = new Sprite({ texture: this.canopyIntactTex[2][0], roundPixels: true });
      sp.anchor.set(0.5, 0.5);
      sp.visible = false;
      this.canopyAndBridgesContainer.addChild(sp);
      this.canopySprites.push(sp);
    }
  }

  /** Switch active biome palette and rebuild cached textures cleanly. */
  setTheme(theme: BiomeThemeDef): void {
    if (this.destroyed || theme === this.theme) return;
    this.theme = theme;
    this.terracePaintScratch.theme = theme;

    paintDeepGorgeRgba(this.gorgeRgba, theme, true);
    this.gorgeSource.update();
    const activeGorgeTex = theme.waterPlane === 'sunken_gorge' ? this.gorgeCorridorTexture : this.gorgeTexture;
    this.gorgeSpriteA.texture = activeGorgeTex;
    this.gorgeSpriteB.texture = activeGorgeTex;

    paintWaterRibbonRgba(this.waterRgba, theme, true);
    this.waterSource.update();
    const activeWaterTex = theme.waterPlane === 'sunken_gorge' ? this.waterCorridorTexture : this.waterTexture;
    this.waterSpriteA.texture = activeWaterTex;
    this.waterSpriteB.texture = activeWaterTex;

    this.destroyStampTextures();
    this.canopyIntactTex = this.bakeCanopySet(theme, false);
    this.canopyCharredTex = this.bakeCanopySet(theme, true);
    this.bridgeRoadIntactTex = this.bakeBridgeTex(theme, 'road', false);
    this.bridgeRoadDestroyedTex = this.bakeBridgeTex(theme, 'road', true);
    this.bridgeRailIntactTex = this.bakeBridgeTex(theme, 'rail', false);
    this.bridgeRailDestroyedTex = this.bakeBridgeTex(theme, 'rail', true);

    for (let i = 0; i < this.bridgeSprites.length; i++) {
      this.bridgeSprites[i]!.texture = this.bridgeRoadIntactTex;
      this.bridgeSprites[i]!.visible = false;
    }
    for (let i = 0; i < this.canopySprites.length; i++) {
      this.canopySprites[i]!.texture = this.canopyIntactTex[2][0];
      this.canopySprites[i]!.visible = false;
    }

    this.invalidate();
  }

  /** Force a full repaint of `L0c_Terrace` on the next `update()`. */
  invalidate(): void {
    this.paintedMinRow2x = 1;
    this.paintedMaxRow2x = 0;
  }

  /**
   * Read-only view of the visible `RENDER_W × RENDER_H` (`540×720`, 388,800 px) terrace
   * viewport unpacked top→bottom from the toroidal buffer for the given `scrollPx`.
   */
  readVisibleTerraceRgba(scrollPx: number, out = new Uint8ClampedArray(RENDER_W * RENDER_H * 4)): Uint8ClampedArray {
    const scroll2x = Math.round(scrollPx * RENDER_SCALE);
    const rowBytes = RENDER_W * 4;
    for (let screenRow = 0; screenRow < RENDER_H; screenRow++) {
      const worldRow2x = scroll2x + (RENDER_H - 1 - screenRow);
      const bufRow = (((-worldRow2x) % TERRACE_BUF_H) + TERRACE_BUF_H) % TERRACE_BUF_H;
      const srcOff = bufRow * rowBytes;
      out.set(this.terraceRgba.subarray(srcOff, srcOff + rowBytes), screenRow * rowBytes);
    }
    return out;
  }

  /**
   * Update all 4 `L0` terrain sublayers for the current `scrollPx` with ZERO per-frame
   * heap allocations during normal scrolling.
   */
  update(opts: TerrainRibbonUpdateOptions): void {
    if (this.destroyed) return;

    const scrollPx = opts.scrollPx;
    const charredCanopyIds = opts.charredCanopyIds ?? EMPTY_ID_SET;
    const destroyedBridgeIds = opts.destroyedBridgeIds ?? EMPTY_ID_SET;

    // ── 1. L0a_DeepGorge & L0b_Water (split zero-drift parallax, shake-safe [-24, 744) wrap) ──
    const deepPx2x = scrollPx * RENDER_SCALE * this.theme.deepBackdropParallaxRatio;
    const deepPy = ((Math.round(deepPx2x) % WATER_BUF_H) + WATER_BUF_H) % WATER_BUF_H;
    const deepBaseY = deepPy >= WATER_BUF_H - SHAKE_PAD_ROWS_2X ? deepPy - WATER_BUF_H : deepPy;
    this.gorgeSpriteA.position.set(0, deepBaseY - WATER_BUF_H);
    this.gorgeSpriteB.position.set(0, deepBaseY);

    const waterPx2x = scrollPx * RENDER_SCALE * this.theme.waterParallaxRatio;
    const waterPy = ((Math.round(waterPx2x) % WATER_BUF_H) + WATER_BUF_H) % WATER_BUF_H;
    const waterBaseY = waterPy >= WATER_BUF_H - SHAKE_PAD_ROWS_2X ? waterPy - WATER_BUF_H : waterPy;
    this.waterSpriteA.position.set(0, waterBaseY - WATER_BUF_H);
    this.waterSpriteB.position.set(0, waterBaseY);

    // ── 2. L0c_Terrace (1.00× incremental toroidal strip) ────────────────────
    const scroll2x = Math.round(scrollPx * RENDER_SCALE);
    const desiredMin = scroll2x - SHAKE_PAD_ROWS_2X;
    const desiredMax = scroll2x + RENDER_H - 1 + SHAKE_PAD_ROWS_2X;

    // React cleanly to elastic-transit ledger updates without repainting visible rows.
    // Any monotonic `resetGeneration` bump always forces full invalidation (including same-scroll rewinds!).
    const resetGen = this.field.getResetGeneration();
    const rev = this.field.getLedgerRevision();
    if (resetGen !== this.lastResetGeneration) {
      this.lastResetGeneration = resetGen;
      this.lastLedgerRevision = rev;
      this.invalidate();
    } else if (rev !== this.lastLedgerRevision) {
      this.lastLedgerRevision = rev;
      if (this.field.wasLastTransitionJump()) {
        this.invalidate();
      } else if (this.paintedMaxRow2x >= scroll2x + RENDER_H) {
        // Trim only the off-screen lookahead rows above screenY=0 so the newly entered
        // segment theme begins smoothly at the top edge without touching visible rows.
        this.paintedMaxRow2x = scroll2x + RENDER_H - 1;
      }
    }

    let dirtyFull = false;
    let dirtyFromRow = 0;
    let dirtyToRow = -1;
    const hasValidWindow = this.paintedMinRow2x <= this.paintedMaxRow2x;
    const alreadyCovered =
      hasValidWindow && desiredMin >= this.paintedMinRow2x && desiredMax <= this.paintedMaxRow2x;
    const isContiguousForward =
      hasValidWindow &&
      desiredMin >= this.paintedMinRow2x &&
      desiredMax > this.paintedMaxRow2x &&
      desiredMax + TERRACE_LOOKAHEAD_ROWS_2X - this.paintedMaxRow2x < TERRACE_BUF_H;

    if (alreadyCovered) {
      // Every visible + shake-padded row is already cached in the toroidal buffer (0 CPU, 0 GPU upload).
    } else if (isContiguousForward) {
      // Batched incremental scroll: paint a 4-row lookahead strip & upload ONLY those rows via partial texSubImage2D!
      const fromRow = this.paintedMaxRow2x + 1;
      const paintTo = desiredMax + TERRACE_LOOKAHEAD_ROWS_2X;
      this.terracePaintScratch.minWorldRow2x = fromRow;
      this.terracePaintScratch.maxWorldRow2x = paintTo;
      paintTerraceStripRgba(this.terracePaintScratch);
      this.paintedMaxRow2x = paintTo;
      this.paintedMinRow2x = Math.max(this.paintedMinRow2x, paintTo - TERRACE_BUF_H + 1);
      dirtyFromRow = fromRow;
      dirtyToRow = paintTo;
    } else {
      // Full repaint on init, reset, rewind, or debug jump (includes 1 lookahead batch)
      const paintTo = desiredMax + TERRACE_LOOKAHEAD_ROWS_2X;
      this.terracePaintScratch.minWorldRow2x = desiredMin;
      this.terracePaintScratch.maxWorldRow2x = paintTo;
      paintTerraceStripRgba(this.terracePaintScratch);
      this.paintedMinRow2x = desiredMin;
      this.paintedMaxRow2x = paintTo;
      dirtyFull = true;
    }

    if (dirtyFull) {
      this.terraceSource.update();
    } else if (dirtyToRow >= dirtyFromRow) {
      // As worldRow2x increases [dirtyFromRow..dirtyToRow], toroidal bufRow decreases monotonically
      // from bufHi down to bufLo. Upload 1 contiguous span (or 2 when wrapping across row 0).
      const bufHi = (((-dirtyFromRow) % TERRACE_BUF_H) + TERRACE_BUF_H) % TERRACE_BUF_H;
      const bufLo = (((-dirtyToRow) % TERRACE_BUF_H) + TERRACE_BUF_H) % TERRACE_BUF_H;
      if (bufLo <= bufHi) {
        this.terraceSource.update(bufLo * RENDER_W, (bufHi + 1) * RENDER_W);
      } else {
        this.terraceSource.update(0, (bufHi + 1) * RENDER_W);
        this.terraceSource.update(bufLo * RENDER_W, TERRACE_BUF_H * RENDER_W);
      }
    }

    // Position the 2 toroidal sprites to cover [-SHAKE_PAD, RENDER_H + SHAKE_PAD] seamlessly
    const topWorldRow2x = scroll2x + RENDER_H - 1;
    const topBufRow = (((-topWorldRow2x) % TERRACE_BUF_H) + TERRACE_BUF_H) % TERRACE_BUF_H;
    this.terraceSpriteA.position.set(0, -topBufRow);
    const secondY = topBufRow < SHAKE_PAD_ROWS_2X ? -topBufRow - TERRACE_BUF_H : TERRACE_BUF_H - topBufRow;
    this.terraceSpriteB.position.set(0, secondY);

    // ── 3. L0d_CanopyAndBridges (1.00× pooled sprites) ───────────────────────
    const visMinWorldY = scrollPx - 36;
    const visMaxWorldY = scrollPx + PLAYFIELD_H + 36;

    // Steel river bridges
    const bridgeCount = this.field.queryBridgesInWorldYRange(
      visMinWorldY,
      visMaxWorldY,
      this.bridgeScratch,
    );
    const usedBridges = Math.min(bridgeCount, this.bridgeSprites.length);
    for (let i = 0; i < usedBridges; i++) {
      const anchor = this.bridgeScratch[i]!;
      const sp = this.bridgeSprites[i]!;
      const isBroken = destroyedBridgeIds.has(anchor.id);
      if (anchor.kind === 'rail') {
        sp.texture = isBroken ? this.bridgeRailDestroyedTex : this.bridgeRailIntactTex;
      } else {
        sp.texture = isBroken ? this.bridgeRoadDestroyedTex : this.bridgeRoadIntactTex;
      }
      sp.position.set(
        Math.round(anchor.centerX * RENDER_SCALE),
        Math.round(worldYToScreenY(anchor.worldY, scrollPx) * RENDER_SCALE),
      );
      sp.visible = true;
    }
    for (let i = usedBridges; i < this.bridgeSprites.length; i++) {
      this.bridgeSprites[i]!.visible = false;
    }

    // Organic pine canopy clusters (3 discrete pre-baked sizes rendered at exact scale = 1)
    const canopyCount = this.field.queryCanopiesInWorldYRange(
      visMinWorldY,
      visMaxWorldY,
      this.canopyScratch,
    );
    const usedCanopies = Math.min(canopyCount, this.canopySprites.length);
    for (let i = 0; i < usedCanopies; i++) {
      const stamp = this.canopyScratch[i]!;
      const sp = this.canopySprites[i]!;
      const isCharred = charredCanopyIds.has(stamp.id);
      const sizeIdx: 0 | 1 | 2 = stamp.radius <= 8 ? 0 : stamp.radius <= 10 ? 1 : 2;
      sp.texture = isCharred
        ? this.canopyCharredTex[sizeIdx][stamp.variant]
        : this.canopyIntactTex[sizeIdx][stamp.variant];
      sp.scale.set(1, 1);
      sp.position.set(
        Math.round(stamp.x * RENDER_SCALE),
        Math.round(worldYToScreenY(stamp.worldY, scrollPx) * RENDER_SCALE),
      );
      sp.visible = true;
    }
    for (let i = usedCanopies; i < this.canopySprites.length; i++) {
      this.canopySprites[i]!.visible = false;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    this.gorgeCorridorTexture.destroy(false);
    this.gorgeTexture.destroy(true);
    this.waterCorridorTexture.destroy(false);
    this.waterTexture.destroy(true);
    this.terraceTexture.destroy(true);
    this.destroyStampTextures();

    if (this.ownsContainers) {
      this.deepGorgeContainer.destroy({ children: true });
      this.waterContainer.destroy({ children: true });
      this.terraceContainer.destroy({ children: true });
      this.canopyAndBridgesContainer.destroy({ children: true });
    } else {
      this.gorgeSpriteA.destroy();
      this.gorgeSpriteB.destroy();
      this.waterSpriteA.destroy();
      this.waterSpriteB.destroy();
      this.terraceSpriteA.destroy();
      this.terraceSpriteB.destroy();
      for (const sp of this.bridgeSprites) sp.destroy();
      for (const sp of this.canopySprites) sp.destroy();
      this.bridgeSprites.length = 0;
      this.canopySprites.length = 0;
    }
  }

  private bakeCanopySet(
    theme: BiomeThemeDef,
    charred: boolean,
  ): readonly [readonly [Texture, Texture], readonly [Texture, Texture], readonly [Texture, Texture]] {
    return [
      [this.bakeCanopyTex(theme, 0, charred, CANOPY_SIZE_TIERS[0]!), this.bakeCanopyTex(theme, 1, charred, CANOPY_SIZE_TIERS[0]!)],
      [this.bakeCanopyTex(theme, 0, charred, CANOPY_SIZE_TIERS[1]!), this.bakeCanopyTex(theme, 1, charred, CANOPY_SIZE_TIERS[1]!)],
      [this.bakeCanopyTex(theme, 0, charred, CANOPY_SIZE_TIERS[2]!), this.bakeCanopyTex(theme, 1, charred, CANOPY_SIZE_TIERS[2]!)],
    ];
  }

  private bakeCanopyTex(theme: BiomeThemeDef, variant: 0 | 1, charred: boolean, sizeTier: CanopySizeTier): Texture {
    const rgba = bakeCanopyStampRgba(theme, variant, charred, true, sizeTier);
    return createBufferTexture(
      rgba,
      CANOPY_TEX_SIZE,
      CANOPY_TEX_SIZE,
      `terrain:canopy_${sizeTier}_${variant}_${charred ? 'char' : 'intact'}`,
    ).texture;
  }

  private bakeBridgeTex(theme: BiomeThemeDef, kind: 'road' | 'rail', destroyed: boolean): Texture {
    const rgba = bakeBridgeStampRgba(theme, kind, destroyed, true);
    return createBufferTexture(
      rgba,
      BRIDGE_TEX_W,
      BRIDGE_TEX_H,
      `terrain:bridge_${kind}_${destroyed ? 'ruin' : 'intact'}`,
    ).texture;
  }

  private destroyStampTextures(): void {
    for (const pair of this.canopyIntactTex) {
      pair[0].destroy(true);
      pair[1].destroy(true);
    }
    for (const pair of this.canopyCharredTex) {
      pair[0].destroy(true);
      pair[1].destroy(true);
    }
    this.bridgeRoadIntactTex.destroy(true);
    this.bridgeRoadDestroyedTex.destroy(true);
    this.bridgeRailIntactTex.destroy(true);
    this.bridgeRailDestroyedTex.destroy(true);
  }
}
