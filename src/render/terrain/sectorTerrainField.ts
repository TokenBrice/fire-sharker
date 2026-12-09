/**
 * Fire Sharker v0.3 — Organic Sector 1 Terrain Field (`Sector1TerrainField`).
 *
 * Pure headless spatial & surface-classification engine (ZERO PixiJS, ZERO DOM).
 * Implements `TerrainSurfaceSampler` from `./types` and provides deterministic
 * world-space geometry for:
 *  - Spawn-safe west river gorge (verified 0 overlap with all `scroll_ground` spawns
 *    in `src/content/sectors/sector1.ts`, smoothly curving off-screen left as Seg 7
 *    Fortress Apron scrolls in).
 *  - Winding eastern tarmac supply road aligned with `enemy_supply_convoy_truck`.
 *  - Seg 5–6 dual-track railway corridor on the east shoulder.
 *  - Seg 7–8 riveted concrete fortress staging apron (`90 px` smooth transition).
 *  - Elastic-transit boundary ledger preventing visible row popping across elastic seams.
 *  - Deterministic steel river bridges (`road` in Seg 1–3, `rail` in Seg 4–6) and
 *    organic circular pine canopy clusters placed strictly on `'turf'`.
 */
import { RENDER_SCALE, RENDER_W } from '@content/display';
import { biomeForSector, type BiomePalette, type BiomeSectorId, type BiomeThemeDef, type WaterShaderMode } from '../biomes';
import { PLAYFIELD_H, PLAYFIELD_W, V03_LIVING } from '../palette';
import {
  GORGE_SHADOW_HEX,
  RIVER_ENVELOPE_MAX_X_2X,
  bayerAt,
  ihash,
  paintDeepGorgeRgba,
  paintWaterRibbonRgba,
  pickRamp4,
  pickRamp5,
  vnoise,
  writePx,
} from './backdropRaster';
import {
  BRIDGE_OFFSET_Y,
  BRIDGE_SPACING_Y,
  BRIDGE_SPAN_H,
  BRIDGE_SPAN_W,
  SCROLL_REWIND_TOLERANCE_PX,
  screenYToWorldY,
  smoothstep,
  worldYToScreenY,
  type BiomeTerrainField,
  type BridgeKind,
  type PaintTerraceRowsParams,
  type SectorTilemapDef,
  type SurfaceKind,
  type TerrainBridgeAnchor,
  type TerrainCanopyStamp,
  type TerrainTransitionRecord,
  type WaterCorridorBounds2x,
} from './types';
export {
  BRIDGE_OFFSET_Y,
  BRIDGE_SPACING_Y,
  BRIDGE_SPAN_H,
  BRIDGE_SPAN_W,
  SCROLL_REWIND_TOLERANCE_PX,
  screenYToWorldY,
  smoothstep,
  worldYToScreenY,
};
import { AuthoredTileTerrainField } from './authoredTileField';
import { StageTileField } from './stageTiles/stageTileField';
import { CoreStageTileField } from './stageTiles/coreStageTileField'; // b1
import { coreStageTilesApply, peekStageTileData, stageTilesApply } from './stageTiles/registry'; // b1
import { Sector2OceanField } from './sector2Ocean';
import { Sector3FoundryField } from './sector3Foundry';
import { Sector4DuneField } from './sector4Dune';
import { Sector5ArcticField } from './sector5Arctic';
import { Sector6SkyField } from './sector6Sky';

export { AuthoredTileTerrainField };

// ─────────────────────────────────────────────────────────────────────────────
// Layout constants (logical 270×360 playfield pixels)
// ─────────────────────────────────────────────────────────────────────────────

/** Length of the smooth Seg 7 Fortress Apron terrain transition in logical px. */
export const APRON_TRANSITION_PX = 90;

/** Length of the smooth Seg 5 dual-track rail corridor entry transition in logical px. */
export const RAIL_TRANSITION_PX = 48;

/** Supply road tarmac half-width (logical px). */
export const ROAD_HALF_WIDTH = 11;
/** Supply road outer curb + verge half-width (logical px). */
export const ROAD_SHOULDER_HALF_WIDTH = 14.5;

/** Dual-track railway corridor bounds on the east shoulder (logical px). */
export const RAIL_LEFT_X = 214;
export const RAIL_RIGHT_X = 236;
export const RAIL_CENTER_X = (RAIL_LEFT_X + RAIL_RIGHT_X) * 0.5; // 225
export const RAIL_TRACK_1_X = 220;
export const RAIL_TRACK_2_X = 230;

/** River cliff lip padding outside the water channel (logical px). */
export const RIVER_CLIFF_PAD = 4.5;

/** Deterministic pine canopy cell grid (logical px). */
const CANOPY_CELL_W = 30;
const CANOPY_CELL_H = 32;
const CANOPY_COLS = Math.floor(PLAYFIELD_W / CANOPY_CELL_W); // 9
export const MAX_CANOPY_RADIUS = 12;

/** Segment index thresholds (0-based in `SECTOR_1.segments`). */
export const SEG_INDEX_RAIL_START = 4; // Seg 5: Armored Depot
export const SEG_INDEX_APRON_START = 6; // Seg 7: Fortress Approach
export const SEG_INDEX_RAIL_BRIDGE_START = 3; // Seg 4–5 bridges are steel rail trusses

/**
 * Safety offset above `transitionWorldY` before rail/canopy exclusion activates.
 * Guarantees that any canopy whose disc touches `screenY >= 0` on the exact tick a
 * segment advances is NEVER retroactively removed (strict elastic-seam continuity).
 */
const SEAM_CANOPY_SAFE_OFFSET = MAX_CANOPY_RADIUS + 2;

// ─────────────────────────────────────────────────────────────────────────────
// Pure math & coordinate helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Deterministic unsigned 32-bit hash returning `[0, 1)`. */
function hash2(a: number, b: number): number {
  let h = Math.imul((a | 0) ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul((b | 0) ^ 0x9e3779b9, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 0x1_0000_0000;
}

/**
 * Spawn-safe west river centerline (logical px).
 *
 * `centerX ∈ [12.5, 27.5]`; combined with `riverHalfWidth ∈ [8.0, 10.0]`, water stays
 * strictly inside `x ∈ [2.5, 37.5]` — leaving a full `>= 3.0 px` dry margin west of the
 * leftmost pre-apron `scroll_ground` spawn in `sector1.ts` (`enemy_fuel_depot` at
 * `xFracBps = 1_500` → `x = 40.5 px`), while Seg 7's `x = 27.0 px` fuel depot spawns
 * `150 px` past the Fortress Apron transition where the river has already curved off-screen.
 */
export function riverCenterX(worldY: number): number {
  return 20 + 5.0 * Math.sin(worldY * 0.0045) + 2.5 * Math.sin(worldY * 0.011);
}

/** Organic meandering river half-width (logical px, `[8.0, 10.0]`). */
export function riverHalfWidth(worldY: number): number {
  return 9.0 + 1.0 * Math.sin(worldY * 0.0073 + 0.6);
}

/** Winding eastern tarmac supply road centerline (logical px, `[132, 168]`). */
export function roadCenterX(worldY: number): number {
  return 150 + 18 * Math.sin(worldY * 0.0032);
}

export interface RiverEnvelope {
  readonly active: boolean;
  readonly centerX: number;
  readonly halfWidth: number;
  readonly leftEdge: number;
  readonly rightEdge: number;
  readonly cliffLeft: number;
  readonly cliffRight: number;
}

/**
 * Compute the meandering west river envelope at `worldY` for a given `apron` blend (`0..1`).
 * As `apron` ramps from `0` to `1` across the `90 px` Seg 7 transition, the river smoothly
 * curves off-screen to the left so the Fortress Staging Apron takes over cleanly.
 */
export function riverEnvelope(worldY: number, apron = 0): RiverEnvelope {
  const shift = apron > 0 ? smoothstep(0, 0.82, apron) * 60 : 0;
  const widthScale = apron > 0 ? 1 - smoothstep(0.25, 0.9, apron) * 0.45 : 1;
  const centerX = riverCenterX(worldY) - shift;
  const halfWidth = riverHalfWidth(worldY) * widthScale;
  const leftEdge = centerX - halfWidth;
  const rightEdge = centerX + halfWidth;
  const cliffLeft = leftEdge - RIVER_CLIFF_PAD;
  const cliffRight = rightEdge + RIVER_CLIFF_PAD;
  return {
    active: cliffRight > 0,
    centerX,
    halfWidth,
    leftEdge,
    rightEdge,
    cliffLeft,
    cliffRight,
  };
}

/**
 * Smooth `0..1` blend factor for the Seg 7–8 riveted concrete Fortress Staging Apron.
 * Returns `0` for all `worldY <= apronStartWorldY` (guaranteeing zero popping at the
 * moment Seg 7 begins scrolling in at the top edge of the screen) and `1` once `worldY`
 * is at least `APRON_TRANSITION_PX` (`90 px`) into Seg 7.
 */
export function apronBlend(worldY: number, apronStartWorldY: number | null = null): number {
  if (apronStartWorldY === null || worldY <= apronStartWorldY) return 0;
  return smoothstep(apronStartWorldY, apronStartWorldY + APRON_TRANSITION_PX, worldY);
}

/**
 * Smooth `0..1` blend factor for the Seg 5–6 east-shoulder dual-track rail corridor.
 * Ramps in smoothly over `RAIL_TRANSITION_PX` once Seg 5 scrolls in, and tapers out
 * cleanly as the Seg 7 concrete fortress apron takes over.
 */
export function railBlend(
  worldY: number,
  railStartWorldY: number | null = null,
  apronStartWorldY: number | null = null,
): number {
  if (railStartWorldY === null || worldY <= railStartWorldY) return 0;
  const enter = smoothstep(railStartWorldY, railStartWorldY + RAIL_TRANSITION_PX, worldY);
  const apron = apronBlend(worldY, apronStartWorldY);
  const exit = 1 - smoothstep(0.1, 0.55, apron);
  return enter * exit;
}

/**
 * Darker weathered ferro-concrete slab ramp for Seg 7–8 Fortress Staging Apron
 * (target V ≈ 0.24–0.30, S <= 0.16, strictly palette-law & 4-CVD safe so 2P 0.40α Shark Fire pops).
 */
const CONCRETE_SEAM_DARK = 0x1b1e20;
const CONCRETE_SLAB_DARK = 0x282c2e;
const CONCRETE_SLAB_MID = 0x323739;
const CONCRETE_SLAB_LIGHT = 0x3c4143;
const CONCRETE_SLAB_BEVEL = 0x484e50;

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
  const slopeLight = -(hx * sunDir[0] - hy * sunDir[1]) * 1.45;
  const cellX = px >> 1;
  const cellY = worldRow2x >> 1;
  const tuftHash = ihash(cellX, cellY);
  const micro = (tuftHash - 0.5) * 0.1;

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
  const slabSize2x = 90;
  const cellX = Math.floor(px / slabSize2x);
  const cellY = Math.floor(worldRow2x / slabSize2x);
  const localX = ((px % slabSize2x) + slabSize2x) % slabSize2x;
  const localY = ((worldRow2x % slabSize2x) + slabSize2x) % slabSize2x;

  if (localX <= 1 || localY <= 1) return CONCRETE_SEAM_DARK;
  if (localX === 2 || localY === slabSize2x - 1) return CONCRETE_SLAB_BEVEL;
  if (localX === slabSize2x - 1 || localY === 2) return V03_LIVING.concreteSeam;

  const inChevronBand = (lx >= 74 && lx <= 82) || (lx >= 188 && lx <= 196);
  if (inChevronBand) {
    const diag = ((px + worldRow2x) & 15);
    return diag < 8 ? V03_LIVING.hazardYellow : CONCRETE_SEAM_DARK;
  }

  const nearCornerX = (localX >= 6 && localX <= 9) || (localX >= slabSize2x - 10 && localX <= slabSize2x - 7);
  const nearCornerY = (localY >= 6 && localY <= 9) || (localY >= slabSize2x - 10 && localY <= slabSize2x - 7);
  if (nearCornerX && nearCornerY) {
    const isHi = localX === 6 || localX === slabSize2x - 10 || localY === 9 || localY === slabSize2x - 7;
    return isHi ? CONCRETE_SLAB_BEVEL : CONCRETE_SEAM_DARK;
  }

  const slabRoll = ihash(cellX * 7 + 3, cellY * 11 + 5);
  if (slabRoll > 0.68 && localX >= 28 && localX <= 62 && localY >= 32 && localY <= 58) {
    if (localX === 28 || localX === 62 || localY === 32 || localY === 58) {
      return CONCRETE_SEAM_DARK;
    }
    return (localY % 6) < 2 ? CONCRETE_SLAB_LIGHT : CONCRETE_SEAM_DARK;
  }

  const crackField = Math.abs(vnoise(lx * 0.09 + 13.7, wy * 0.09 - 4.3) - 0.5);
  if (crackField < 0.011 && vnoise(lx * 0.045 - 5.1, wy * 0.045 + 8.9) > 0.54) {
    return crackField < 0.005 ? CONCRETE_SEAM_DARK : V03_LIVING.concreteSeam;
  }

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
// Sector1TerrainField
// ─────────────────────────────────────────────────────────────────────────────

interface CanopyCellRowCache {
  cellRow: number;
  stamps: TerrainCanopyStamp[];
}

interface BridgeSlotCache {
  slot: number;
  segIdx: number;
  anchor: TerrainBridgeAnchor | null;
}

const CANOPY_CACHE_SIZE = 64;
const BRIDGE_CACHE_SIZE = 8;

const S1_BRIDGE_KINDS: readonly BridgeKind[] = ['road', 'rail'];
const OCEAN_BRIDGE_KINDS: readonly BridgeKind[] = ['sea_causeway'];
const SLAG_BRIDGE_KINDS: readonly BridgeKind[] = ['slag_gantry'];
const ICE_BRIDGE_KINDS: readonly BridgeKind[] = ['ice_truss'];
const EMPTY_BRIDGE_KINDS: readonly BridgeKind[] = [];

export class Sector1TerrainField implements BiomeTerrainField {
  private sectorId: BiomeSectorId | (string & {});
  private hasRiverGorge: boolean;
  private hasRailCorridor: boolean;
  private hasDestructibleBridges: boolean;
  private biomeWaterMode: WaterShaderMode;
  private _hasDecorativeTrain: boolean;

  private readonly transitions: TerrainTransitionRecord[] = [];
  private railStartWorldY: number | null = null;
  private apronStartWorldY: number | null = null;
  private lastSegmentIndex = -1;
  private lastScrollPx = -1;
  private ledgerRevision = 0;
  private resetGeneration = 0;
  private pendingResetJump = false;
  private lastTransitionWasJump = false;
  private destroyedBridgeIds: ReadonlySet<number> | null = null;

  /** Bounded ring cache of generated canopy cell rows for zero-GC scrolling. */
  private readonly canopyCache: CanopyCellRowCache[];
  /** Bounded ring cache of deterministic bridge anchors for zero-GC scrolling. */
  private readonly bridgeCache: BridgeSlotCache[];

  constructor(sectorId: BiomeSectorId | (string & {}) = 'sec_1_emerald_foothills') {
    this.sectorId = sectorId;
    const biome = biomeForSector(sectorId);
    this.hasRiverGorge = biome.hasRiverGorge;
    this.hasRailCorridor = biome.hasRailCorridor;
    this.hasDestructibleBridges = biome.hasDestructibleBridges;
    this.biomeWaterMode = biome.waterMode;
    this._hasDecorativeTrain = biome.id === 'emerald_foothills';

    this.canopyCache = new Array<CanopyCellRowCache>(CANOPY_CACHE_SIZE);
    for (let i = 0; i < CANOPY_CACHE_SIZE; i++) {
      this.canopyCache[i] = { cellRow: Number.NaN, stamps: [] };
    }
    this.bridgeCache = new Array<BridgeSlotCache>(BRIDGE_CACHE_SIZE);
    for (let i = 0; i < BRIDGE_CACHE_SIZE; i++) {
      this.bridgeCache[i] = { slot: -1, segIdx: -1, anchor: null };
    }
  }

  get currentSectorId(): BiomeSectorId | (string & {}) {
    return this.sectorId;
  }

  get hasDecorativeTrain(): boolean {
    return this._hasDecorativeTrain;
  }

  get supportedBridgeKinds(): readonly BridgeKind[] {
    if (!this.hasDestructibleBridges) return EMPTY_BRIDGE_KINDS;
    if (this.hasRiverGorge) {
      if (this.biomeWaterMode === 'ice') return ICE_BRIDGE_KINDS;
      return S1_BRIDGE_KINDS;
    }
    if (this.biomeWaterMode === 'ocean') return OCEAN_BRIDGE_KINDS;
    if (this.biomeWaterMode === 'slag') return SLAG_BRIDGE_KINDS;
    return S1_BRIDGE_KINDS;
  }

  waterCorridorBounds2x(): WaterCorridorBounds2x {
    if (!this.hasRiverGorge) return null;
    return {
      minX2x: 0,
      maxX2x: Math.min(RENDER_W, RIVER_ENVELOPE_MAX_X_2X + 12),
    };
  }

  paintDeepBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply = false): void {
    paintDeepGorgeRgba(out, theme, premultiply);
  }

  paintWaterBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply = false): void {
    paintWaterRibbonRgba(out, theme, premultiply);
  }

  paintTerraceRows(params: PaintTerraceRowsParams): void {
    const {
      out,
      width,
      bufferHeight,
      minWorldRow2x,
      maxWorldRow2x,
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
      const apron = this.apronBlendAt(wy);
      const rail = hasRail ? this.railBlendAt(wy) : 0;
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
          const cragL = (vnoise(wy * 0.085, 3.1) - 0.5) * 2.2;
          const cragR = (vnoise(wy * 0.085, 19.7) - 0.5) * 2.2;
          wLeft = rLeft + cragL * 0.35;
          wRight = rRight + cragR * 0.35;
          cLeft = rLeft - RIVER_CLIFF_PAD + cragL;
          cRight = rCliffRight + cragR;
        }
      }

      const roadDashPhase = (((Math.floor(wy) % 22) + 22) % 22);
      const isRoadDash = roadDashPhase < 10;
      const isRoadCrack = (((Math.floor(wy) % 64) + 64) % 64) === 0;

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
            if (apron < 0.435 || apron > 0.495) {
              writePx(out, idx, V03_LIVING.concreteSeam, 255, premultiply);
            } else {
              const diag = ((px + worldRow2x) & 15);
              const hex = diag < 8 ? V03_LIVING.hazardYellow : V03_LIVING.concreteSeam;
              writePx(out, idx, hex, 255, premultiply);
            }
            continue;
          }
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
          if (lx > wLeft && lx < wRight) {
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

          if (lx >= cLeft && lx <= wLeft) {
            const t = (lx - cLeft) / Math.max(0.5, wLeft - cLeft);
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

          if (lx >= wRight && lx <= cRight) {
            const t = (lx - wRight) / Math.max(0.5, cRight - wRight);
            const strata = (vnoise(lx * 0.35, wy * 0.18) - 0.5) * 0.28;
            const crack = ihash(Math.floor(lx * 1.5), Math.floor(wy * 0.25));
            let hex: number;
            if (t > 0.84) {
              hex = pal.baseDeep;
            } else if (crack > 0.92 && t > 0.2 && t < 0.8) {
              hex = pal.cliffDark;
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

            if (isSleeper && (dTrack1 <= 3.6 || dTrack2 <= 3.6)) {
              const hex = sleeperPhase === 0 ? pal.accentRust : V03_LIVING.sleeperDark;
              writePx(out, idx, hex, 255, premultiply);
              continue;
            }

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
            if (absDxRoad <= 0.65 && isRoadDash) {
              hex = pal.roadMark;
            } else if (isRoadCrack && ihash(px >> 1, worldRow2x) > 0.35) {
              hex = pal.roadDark;
            } else {
              const tireDist = Math.abs(absDxRoad - 4.5);
              const tireWear = tireDist < 1.8 ? -0.22 : 0;
              const grit = (ihash(px, worldRow2x) - 0.5) * 0.25;
              const t = 0.52 + tireWear + grit;
              hex = t < 0.36 ? pal.roadDark : t < 0.68 ? pal.roadMid : pal.roadLight;
            }
          } else if (absDxRoad <= ROAD_HALF_WIDTH + 1.5) {
            const curbJoint = (((worldRow2x % 16) + 16) % 16) === 0;
            if (curbJoint) {
              hex = pal.cliffDark;
            } else {
              hex = dxRoad < 0 ? pal.cliffMid : pal.cliffHi;
            }
          } else {
            const g = ihash(px, worldRow2x);
            hex = g > 0.62 ? pal.cliffMid : g > 0.28 ? pal.accentRust : pal.baseDark;
          }
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // ── 5. Variegated Meadow Turf + Soft Apron Gravel Approach ─────────────
        let hex = sampleMeadowHex(px, worldRow2x, lx, wy, pal, sunDir);
        if (apron > 0.05) {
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

  /** Monotonically incremented whenever the transition ledger changes or resets. */
  getLedgerRevision(): number {
    return this.ledgerRevision;
  }

  /** Monotonically incremented on every `reset()` so same-scroll rewinds always force full repaint. */
  getResetGeneration(): number {
    return this.resetGeneration;
  }

  /** True if the most recent ledger change was a reset or non-contiguous jump. */
  wasLastTransitionJump(): boolean {
    return this.lastTransitionWasJump;
  }

  /** Read-only snapshot of recorded elastic-transit segment crossings. */
  getTransitions(): readonly TerrainTransitionRecord[] {
    return this.transitions;
  }

  getApronStartWorldY(): number | null {
    return this.apronStartWorldY;
  }

  getRailStartWorldY(): number | null {
    return this.railStartWorldY;
  }

  /**
   * Sync the active set of collapsed bridge IDs (owned by `LivingWorldSystem`) so
   * `sampleSurface()` returns `'water'` across a collapsed bridge's open central channel
   * while preserving `'bridge'` on its surviving west & east bank abutments.
   */
  setDestroyedBridges(ids: ReadonlySet<number> | null): void {
    this.destroyedBridgeIds = ids;
  }

  reset(sectorId?: BiomeSectorId | (string & {})): void {
    if (sectorId !== undefined) {
      this.sectorId = sectorId;
      const biome = biomeForSector(sectorId);
      this.hasRiverGorge = biome.hasRiverGorge;
      this.hasRailCorridor = biome.hasRailCorridor;
      this.hasDestructibleBridges = biome.hasDestructibleBridges;
      this.biomeWaterMode = biome.waterMode;
      this._hasDecorativeTrain = biome.id === 'emerald_foothills';
    }
    this.transitions.length = 0;
    this.railStartWorldY = null;
    this.apronStartWorldY = null;
    this.lastSegmentIndex = -1;
    this.lastScrollPx = -1;
    this.resetGeneration += 1;
    this.pendingResetJump = true;
    this.lastTransitionWasJump = true;
    this.destroyedBridgeIds = null;
    this.ledgerRevision += 1;
    this.clearCanopyCache();
    this.clearBridgeCache();
  }

  observeTimeline(sectorId: BiomeSectorId | (string & {}), segmentIndex: number, scrollPx: number): void {
    // Sector switch or genuine rewind (> jitter tolerance) / sortie restart without explicit reset()
    if (
      sectorId !== this.sectorId ||
      (this.lastScrollPx >= 0 && scrollPx < this.lastScrollPx - SCROLL_REWIND_TOLERANCE_PX)
    ) {
      this.reset(sectorId);
    }

    if (this.lastSegmentIndex === -1) {
      // Initial observation (preserve jump flag if immediately following reset() so same-scroll rewinds invalidate!)
      if (segmentIndex === 0) {
        const fromReset = this.pendingResetJump;
        this.pendingResetJump = false;
        this.recordTransition(0, Math.min(0, scrollPx), fromReset);
      } else {
        this.pendingResetJump = false;
        // Direct entry / debug jump into a later segment (e.g. Seg 7 at scrollPx === 0):
        // pre-seed `transitionWorldY = scrollPx - PLAYFIELD_H` so the entire visible playfield
        // starts seamlessly in that segment's biome without waiting for a scroll-in.
        const seededY = scrollPx - PLAYFIELD_H;
        this.recordTransition(segmentIndex, seededY, true);
        if (segmentIndex >= SEG_INDEX_RAIL_START && this.railStartWorldY === null) {
          this.railStartWorldY = seededY;
        }
        if (segmentIndex >= SEG_INDEX_APRON_START && this.apronStartWorldY === null) {
          this.apronStartWorldY = seededY;
        }
      }
      this.lastSegmentIndex = segmentIndex;
      this.lastScrollPx = scrollPx;
      return;
    }

    // Tolerate sub-frame interpolation jitter without moving the scroll high-water mark backwards.
    const effectiveScrollPx = Math.max(this.lastScrollPx, scrollPx);

    if (segmentIndex > this.lastSegmentIndex) {
      const isDebugSkip = segmentIndex > this.lastSegmentIndex + 1;
      // Normal +1 progression: record transition at top of playfield (`scrollPx + PLAYFIELD_H`)
      // so zero visible rows ever repaint or teleport across elastic transits.
      // Multi-segment debug skip into Seg 7+: pre-seed `scrollPx - PLAYFIELD_H`.
      const transitionWorldY =
        isDebugSkip && segmentIndex >= SEG_INDEX_APRON_START
          ? effectiveScrollPx - PLAYFIELD_H
          : effectiveScrollPx + PLAYFIELD_H;
      for (let s = this.lastSegmentIndex + 1; s <= segmentIndex; s++) {
        this.recordTransition(s, transitionWorldY, isDebugSkip);
      }
      this.lastSegmentIndex = segmentIndex;
    } else if (segmentIndex < this.lastSegmentIndex) {
      // Defensive: timeline jumped backward (debug reset)
      this.reset(sectorId);
      this.observeTimeline(sectorId, segmentIndex, scrollPx);
      return;
    }

    this.lastScrollPx = effectiveScrollPx;
  }

  /** Effective segment index at `worldY` according to the observed transition ledger. */
  segmentAtWorldY(worldY: number): number {
    let seg = 0;
    for (let i = 0; i < this.transitions.length; i++) {
      const rec = this.transitions[i]!;
      if (worldY >= rec.transitionWorldY) {
        seg = rec.segmentIndex;
      } else {
        break;
      }
    }
    return seg;
  }

  /** `0..1` Fortress Concrete Apron blend at `worldY`. */
  apronBlendAt(worldY: number): number {
    return apronBlend(worldY, this.apronStartWorldY);
  }

  /** `0..1` Seg 5–6 east-shoulder railway corridor blend at `worldY`. */
  railBlendAt(worldY: number): number {
    if (!this.hasRailCorridor) return 0;
    return railBlend(worldY, this.railStartWorldY, this.apronStartWorldY);
  }

  /** Active river envelope at `worldY` (respecting biome & Seg 7 apron curve-out). */
  riverEnvelopeAt(worldY: number): RiverEnvelope {
    if (!this.hasRiverGorge) {
      return {
        active: false,
        centerX: -100,
        halfWidth: 0,
        leftEdge: -100,
        rightEdge: -100,
        cliffLeft: -100,
        cliffRight: -100,
      };
    }
    return riverEnvelope(worldY, this.apronBlendAt(worldY));
  }

  /**
   * Sample ground surface classification at a logical screen coordinate `(screenX, screenY)`
   * for the given accumulated `scrollPx`. Pure & deterministic given the observed ledger.
   */
  sampleSurface(screenX: number, screenY: number, scrollPx: number): SurfaceKind {
    const worldY = screenYToWorldY(screenY, scrollPx);
    return this.sampleSurfaceAtWorld(screenX, worldY);
  }

  /** Direct world-coordinate surface sampler (used by `TerrainRibbon` & tests). */
  sampleSurfaceAtWorld(x: number, worldY: number): SurfaceKind {
    const apron = this.apronBlendAt(worldY);
    if (apron >= 0.5) return 'concrete';

    // Intact steel bridges span the river gorge and always count as solid `'bridge'`.
    // Destroyed bridges expose open `'water'` across the collapsed central channel while
    // preserving solid `'bridge'` on the surviving west & east bank abutments.
    if (this.hasDestructibleBridges) {
      const bridge = this.findBridgeAtWorld(x, worldY, 0);
      if (bridge !== null) {
        if (this.destroyedBridgeIds !== null && this.destroyedBridgeIds.has(bridge.id)) {
          const relX = (x - (bridge.centerX - bridge.spanW * 0.5)) / bridge.spanW;
          if (relX > 0.27 && relX < 0.73) {
            return this.biomeWaterMode === 'slag' ? 'slag' : 'water';
          }
        }
        return 'bridge';
      }
    }

    // Spawn-safe west river channel.
    if (this.hasRiverGorge) {
      const env = riverEnvelope(worldY, apron);
      if (env.active && x >= env.leftEdge && x <= env.rightEdge) {
        return 'water';
      }
    }

    // Seg 5–6 dual-track rail corridor on the east shoulder.
    if (this.railBlendAt(worldY) >= 0.5 && x >= RAIL_LEFT_X && x <= RAIL_RIGHT_X) {
      return 'rail';
    }

    // Winding eastern tarmac supply road.
    if (Math.abs(x - roadCenterX(worldY)) <= ROAD_HALF_WIDTH) {
      return 'road';
    }

    // Organic circular pine canopy clusters (placed strictly on turf).
    if (this.isPointInCanopy(x, worldY)) {
      return 'forest';
    }

    return 'turf';
  }

  findBridgeNear(
    screenX: number,
    screenY: number,
    scrollPx: number,
    padPx = 0,
  ): TerrainBridgeAnchor | null {
    if (!this.hasDestructibleBridges) return null;
    const worldY = screenYToWorldY(screenY, scrollPx);
    return this.findBridgeAtWorld(screenX, worldY, padPx);
  }

  /**
   * Collect all deterministic bridge anchors overlapping `[minWorldY, maxWorldY]` into `out`
   * (clears `out` first, returns count).
   */
  queryBridgesInWorldYRange(
    minWorldY: number,
    maxWorldY: number,
    out: TerrainBridgeAnchor[],
  ): number {
    out.length = 0;
    if (!this.hasDestructibleBridges || maxWorldY < BRIDGE_OFFSET_Y - BRIDGE_SPAN_H) return 0;
    const halfH = BRIDGE_SPAN_H * 0.5;
    const firstSlot = Math.max(
      0,
      Math.floor((minWorldY - halfH - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y),
    );
    const lastSlot = Math.floor((maxWorldY + halfH - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y);
    for (let slot = firstSlot; slot <= lastSlot; slot++) {
      const anchor = this.buildBridgeSlot(slot);
      if (anchor === null) continue;
      if (anchor.worldY + halfH < minWorldY || anchor.worldY - halfH > maxWorldY) continue;
      out.push(anchor);
    }
    return out.length;
  }

  queryCanopiesNear(
    screenX: number,
    screenY: number,
    scrollPx: number,
    radiusPx: number,
    out: TerrainCanopyStamp[],
  ): number {
    out.length = 0;
    const worldY = screenYToWorldY(screenY, scrollPx);
    const searchPad = radiusPx + MAX_CANOPY_RADIUS;
    const minRow = Math.floor((worldY - searchPad) / CANOPY_CELL_H);
    const maxRow = Math.floor((worldY + searchPad) / CANOPY_CELL_H);
    for (let row = minRow; row <= maxRow; row++) {
      const stamps = this.getCanopyRow(row);
      for (let i = 0; i < stamps.length; i++) {
        const s = stamps[i]!;
        const dx = s.x - screenX;
        const dy = s.worldY - worldY;
        const rSum = radiusPx + s.radius;
        if (dx * dx + dy * dy <= rSum * rSum) {
          out.push(s);
        }
      }
    }
    return out.length;
  }

  /**
   * Collect all organic pine canopy stamps whose disc overlaps `[minWorldY, maxWorldY]` into `out`
   * (zero-GC during steady scrolling thanks to the bounded cell-row cache).
   */
  queryCanopiesInWorldYRange(
    minWorldY: number,
    maxWorldY: number,
    out: TerrainCanopyStamp[],
  ): number {
    out.length = 0;
    const minRow = Math.floor((minWorldY - MAX_CANOPY_RADIUS) / CANOPY_CELL_H);
    const maxRow = Math.floor((maxWorldY + MAX_CANOPY_RADIUS) / CANOPY_CELL_H);
    for (let row = minRow; row <= maxRow; row++) {
      const stamps = this.getCanopyRow(row);
      for (let i = 0; i < stamps.length; i++) {
        const s = stamps[i]!;
        if (s.worldY + s.radius < minWorldY || s.worldY - s.radius > maxWorldY) continue;
        out.push(s);
      }
    }
    return out.length;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Internal helpers
  // ───────────────────────────────────────────────────────────────────────────

  private recordTransition(segmentIndex: number, transitionWorldY: number, isJump: boolean): void {
    this.transitions.push({ segmentIndex, transitionWorldY });
    if (segmentIndex >= SEG_INDEX_RAIL_START && this.railStartWorldY === null) {
      this.railStartWorldY = transitionWorldY;
    }
    if (segmentIndex >= SEG_INDEX_APRON_START && this.apronStartWorldY === null) {
      this.apronStartWorldY = transitionWorldY;
    }
    this.lastTransitionWasJump = isJump;
    this.ledgerRevision += 1;
    if (isJump) {
      this.clearCanopyCache();
      this.clearBridgeCache();
    } else {
      this.clearBridgeCache();
      // Only invalidate cached canopy rows strictly above the new transition seam
      // so rows already visible on screen remain untouched.
      const seamCellRow = Math.floor(transitionWorldY / CANOPY_CELL_H);
      for (let i = 0; i < CANOPY_CACHE_SIZE; i++) {
        const entry = this.canopyCache[i]!;
        if (!Number.isNaN(entry.cellRow) && entry.cellRow >= seamCellRow) {
          entry.cellRow = Number.NaN;
          entry.stamps.length = 0;
        }
      }
    }
  }

  private clearCanopyCache(): void {
    for (let i = 0; i < CANOPY_CACHE_SIZE; i++) {
      this.canopyCache[i]!.cellRow = Number.NaN;
      this.canopyCache[i]!.stamps.length = 0;
    }
  }

  private clearBridgeCache(): void {
    for (let i = 0; i < BRIDGE_CACHE_SIZE; i++) {
      this.bridgeCache[i]!.slot = -1;
      this.bridgeCache[i]!.segIdx = -1;
      this.bridgeCache[i]!.anchor = null;
    }
  }

  private buildBridgeSlot(slot: number): TerrainBridgeAnchor | null {
    if (slot < 0 || !this.hasDestructibleBridges) return null;
    const worldY = BRIDGE_OFFSET_Y + slot * BRIDGE_SPACING_Y;
    const halfH = BRIDGE_SPAN_H * 0.5;
    // Exclude bridges strictly above `apronStartWorldY + halfH` so no bridge whose span is
    // already touching `screenY >= 0` ever disappears on the tick Seg 7 begins scrolling in.
    if (this.apronStartWorldY !== null && worldY > this.apronStartWorldY + halfH) {
      return null;
    }
    const apron = this.apronBlendAt(worldY);
    if (apron >= 0.45) return null;

    let rawCenterX: number;
    let defaultKind: BridgeKind;
    // Sample segment at the bridge's leading (south) edge so `kind` never flips once visible.
    const segIdx = this.segmentAtWorldY(worldY - halfH);

    if (this.hasRiverGorge) {
      const env = riverEnvelope(worldY, apron);
      if (!env.active) return null;
      rawCenterX = env.centerX;
      defaultKind =
        this.biomeWaterMode === 'ice'
          ? 'ice_truss'
          : segIdx >= SEG_INDEX_RAIL_BRIDGE_START
            ? 'rail'
            : 'road';
    } else {
      // Decoupled from `hasRiverGorge`: supports `ocean_fleet` sea causeways and `iron_rail` slag gantries.
      rawCenterX = PLAYFIELD_W * 0.5 + Math.sin(slot * 1.7) * 44;
      defaultKind =
        this.biomeWaterMode === 'ocean'
          ? 'sea_causeway'
          : this.biomeWaterMode === 'slag'
            ? 'slag_gantry'
            : 'road';
    }

    const cacheIdx = slot & (BRIDGE_CACHE_SIZE - 1);
    const cached = this.bridgeCache[cacheIdx]!;
    if (cached.slot === slot && cached.segIdx === segIdx && cached.anchor !== null) {
      return cached.anchor;
    }
    const halfW = BRIDGE_SPAN_W * 0.5;
    // Clamp bridge center so both west & east abutments stay strictly inside x ∈ [0..PLAYFIELD_W].
    const centerX = Math.max(halfW, Math.min(PLAYFIELD_W - halfW, Math.round(rawCenterX)));
    const anchor: TerrainBridgeAnchor = {
      id: slot + 1,
      worldY,
      centerX,
      spanW: BRIDGE_SPAN_W,
      spanH: BRIDGE_SPAN_H,
      kind: defaultKind,
    };
    cached.slot = slot;
    cached.segIdx = segIdx;
    cached.anchor = anchor;
    return anchor;
  }

  private findBridgeAtWorld(x: number, worldY: number, padPx: number): TerrainBridgeAnchor | null {
    const halfW = BRIDGE_SPAN_W * 0.5 + padPx;
    const halfH = BRIDGE_SPAN_H * 0.5 + padPx;
    const firstSlot = Math.max(
      0,
      Math.floor((worldY - halfH - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y),
    );
    const lastSlot = Math.floor((worldY + halfH - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y);
    for (let slot = firstSlot; slot <= lastSlot; slot++) {
      const b = this.buildBridgeSlot(slot);
      if (b === null) continue;
      if (Math.abs(x - b.centerX) <= halfW && Math.abs(worldY - b.worldY) <= halfH) {
        return b;
      }
    }
    return null;
  }

  private isPointInCanopy(x: number, worldY: number): boolean {
    const minRow = Math.floor((worldY - MAX_CANOPY_RADIUS) / CANOPY_CELL_H);
    const maxRow = Math.floor((worldY + MAX_CANOPY_RADIUS) / CANOPY_CELL_H);
    for (let row = minRow; row <= maxRow; row++) {
      const stamps = this.getCanopyRow(row);
      for (let i = 0; i < stamps.length; i++) {
        const s = stamps[i]!;
        const dx = x - s.x;
        const dy = worldY - s.worldY;
        if (dx * dx + dy * dy <= s.radius * s.radius) return true;
      }
    }
    return false;
  }

  private getCanopyRow(cellRow: number): readonly TerrainCanopyStamp[] {
    const slotIdx = ((cellRow % CANOPY_CACHE_SIZE) + CANOPY_CACHE_SIZE) % CANOPY_CACHE_SIZE;
    const entry = this.canopyCache[slotIdx]!;
    if (entry.cellRow === cellRow) return entry.stamps;

    entry.cellRow = cellRow;
    entry.stamps.length = 0;

    if (cellRow < -2) return entry.stamps;

    // Coarse grove cluster noise so pine canopies form organic groves instead of grids.
    for (let col = 0; col < CANOPY_COLS; col++) {
      const cluster = hash2(col >> 1, Math.floor(cellRow / 2));
      const roll = hash2(col * 31 + 7, cellRow * 17 + 13);
      // Spawn canopy clusters primarily inside grove patches, plus occasional lone pines.
      if (!(cluster > 0.48 && roll > 0.36) && roll < 0.87) continue;

      const jx = hash2(col * 53 + 11, cellRow * 29 + 5);
      const jy = hash2(col * 71 + 3, cellRow * 43 + 19);
      const jr = hash2(col * 97 + 23, cellRow * 61 + 2);

      const radius = Math.round(7 + jr * (MAX_CANOPY_RADIUS - 7)); // 7..12 logical px
      const x = Math.round(col * CANOPY_CELL_W + 6 + jx * (CANOPY_CELL_W - 12));
      const worldY = Math.round(cellRow * CANOPY_CELL_H + 6 + jy * (CANOPY_CELL_H - 12));

      if (!this.isValidCanopyPlacement(x, worldY, radius)) continue;

      const id = (((cellRow + 1024) & 0xfffff) * 16) + col + 1;
      const variant: 0 | 1 = hash2(col * 19 + 41, cellRow * 37 + 9) > 0.5 ? 1 : 0;
      entry.stamps.push({ id, worldY, x, radius, variant });
    }

    return entry.stamps;
  }

  private isValidCanopyPlacement(x: number, worldY: number, radius: number): boolean {
    // Keep canopy discs comfortably inside playfield horizontal bounds.
    if (x < radius + 2 || x > PLAYFIELD_W - radius - 2) return false;

    // Strictly excluded once Seg 7 Fortress Apron starts (using SEAM_CANOPY_SAFE_OFFSET
    // so canopies already visible at the top edge when Seg 7 starts never pop out).
    if (
      this.apronStartWorldY !== null &&
      worldY > this.apronStartWorldY + SEAM_CANOPY_SAFE_OFFSET
    ) {
      return false;
    }

    // Strictly away from Seg 5–6 east-shoulder railway corridor.
    if (
      this.hasRailCorridor &&
      this.railStartWorldY !== null &&
      worldY > this.railStartWorldY + SEAM_CANOPY_SAFE_OFFSET &&
      x >= RAIL_LEFT_X - radius - 4 &&
      x <= RAIL_RIGHT_X + radius + 4
    ) {
      return false;
    }

    // Strictly away from the west river gorge & rocky cliff lips.
    if (this.hasRiverGorge) {
      const env = riverEnvelope(worldY, 0);
      if (x >= env.cliffLeft - radius - 3 && x <= env.cliffRight + radius + 3) {
        return false;
      }
      // Also avoid overlapping steel bridge abutments across the gorge.
      const bridgeCenterX = Math.max(BRIDGE_SPAN_W * 0.5, Math.min(PLAYFIELD_W - BRIDGE_SPAN_W * 0.5, Math.round(env.centerX)));
      if (this.hasDestructibleBridges && x <= bridgeCenterX + BRIDGE_SPAN_W * 0.5 + radius + 4) {
        const nearestSlot = Math.round((worldY - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y);
        if (nearestSlot >= 0) {
          const by = BRIDGE_OFFSET_Y + nearestSlot * BRIDGE_SPACING_Y;
          if (Math.abs(worldY - by) <= BRIDGE_SPAN_H * 0.5 + radius + 4) {
            return false;
          }
        }
      }
    }

    // Strictly away from the winding eastern supply road & verges.
    if (Math.abs(x - roadCenterX(worldY)) <= ROAD_SHOULDER_HALF_WIDTH + radius + 2) {
      return false;
    }

    return true;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sector Terrain Field Registry / Factory (WT1B)
// ─────────────────────────────────────────────────────────────────────────────

export type TerrainFieldFactory = (sectorId: BiomeSectorId | (string & {})) => BiomeTerrainField;

const BUILTIN_TERRAIN_FIELD_FACTORIES: ReadonlyMap<string, TerrainFieldFactory> = new Map<string, TerrainFieldFactory>([
  ['sec_1_emerald_foothills', (sectorId) => new Sector1TerrainField(sectorId)],
  ['sec_2_azure_armada', (sectorId) => new Sector2OceanField(sectorId)],
  ['sec_3_foundry_rail', (sectorId) => new Sector3FoundryField(sectorId)],
  ['sec_4_scorched_dune', (sectorId) => new Sector4DuneField(sectorId)],
  ['sec_5_frostbound_perimeter', (sectorId) => new Sector5ArcticField(sectorId)],
  ['sec_5_frostbound', (sectorId) => new Sector5ArcticField(sectorId)],
  ['sec_6_sky_citadel', (sectorId) => new Sector6SkyField(sectorId)],
]);

const TERRAIN_FIELD_FACTORIES = new Map<string, TerrainFieldFactory>(BUILTIN_TERRAIN_FIELD_FACTORIES);

/** Register a dedicated `BiomeTerrainField` implementation for a campaign sector (S2–S6 in W3B/W4B). */
export function registerTerrainFieldFactory(
  sectorId: BiomeSectorId | (string & {}),
  factory: TerrainFieldFactory,
): void {
  TERRAIN_FIELD_FACTORIES.set(sectorId, factory);
}

/** Remove a custom terrain field factory override (restoring built-in S1–S4 factories if registered). */
export function unregisterTerrainFieldFactory(sectorId: BiomeSectorId | (string & {})): void {
  const builtin = BUILTIN_TERRAIN_FIELD_FACTORIES.get(sectorId);
  if (builtin) {
    TERRAIN_FIELD_FACTORIES.set(sectorId, builtin);
  } else {
    TERRAIN_FIELD_FACTORIES.delete(sectorId);
  }
}

/** Instantiate the active `BiomeTerrainField` for any campaign sector (defaults to `Sector1TerrainField`). */
export function getTerrainFieldForSector(
  sectorId: BiomeSectorId | (string & {}),
  tilemap?: SectorTilemapDef,
): BiomeTerrainField {
  if (tilemap !== undefined) {
    // v0.8 stage tile kits (`?v8art=1` only): a registered stage's own map drawn from its committed tileset, once
    // its kit is decoded (`stageTileKitPending`, awaited by `prepareSector`); otherwise the legacy painter.
    const tileData = stageTilesApply(sectorId, tilemap) ? peekStageTileData(sectorId) : null;
    if (tileData) return new StageTileField(sectorId, tilemap, tileData, biomeForSector(sectorId));
    return new AuthoredTileTerrainField(sectorId, tilemap, biomeForSector(sectorId));
  }
  const factory = TERRAIN_FIELD_FACTORIES.get(sectorId);
  const inner = factory ? factory(sectorId) : new Sector1TerrainField(sectorId);
  // b1: Core stage tile kit (`?v8art=1` only): wrap the analytic field when its Core chunk-map kit is decoded.
  const coreData = coreStageTilesApply(sectorId) ? peekStageTileData(sectorId) : null;
  if (coreData?.core) return new CoreStageTileField(inner, coreData);
  // end b1
  return inner;
}

/**
 * Create the active `BiomeTerrainField` for a sector: returns an `AuthoredTileTerrainField`
 * whenever an authored/imported 20-column `tilemap` is supplied, and falls back cleanly to
 * the procedural S1–S6 sector terrain field otherwise.
 */
export function createTerrainFieldForSector(
  sectorId: BiomeSectorId | (string & {}),
  tilemap?: SectorTilemapDef,
): BiomeTerrainField {
  return getTerrainFieldForSector(sectorId, tilemap);
}
