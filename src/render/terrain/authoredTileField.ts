/**
 * Fire Sharker v0.6 — 2D Landmark Tilemap Terrain Renderer (`AuthoredTileTerrainField`).
 *
 * Pure headless spatial & 2× Toaplan-grade tilemap rasterizer (ZERO PixiJS, ZERO DOM).
 * Implements `BiomeTerrainField` with ZERO extra VRAM — painting directly into
 * `TerrainRibbon`'s existing toroidal `540×780` `L0c_Terrace` RGBA buffer while letting
 * `L0a_DeepGorge` and `L0b_Water` shine through transparent `water_deep (0)` and
 * translucent `water_shallow (1)` shoals.
 *
 * Geometry:
 *  - 20 columns across `PLAYFIELD_W = 270` (`13.5` logical px = exact `27` native 2× px per column).
 *  - `rows` metatile rows, each `rowHeightPx` logical px (`rowHeightPx * 2` native 2× px, default `32`).
 *  - Row `0` sits at `worldY = 0` and climbs monotonically upward (`tileRow = clamp(floor(worldY / rowHeightPx), 0, rows - 1)`).
 *  - Bit `0x80` mirrors tile interior art horizontally (`colLocalX = flipH ? (26 - localX) : localX`).
 *  - Solid tiles bordering water (`0` / `1`) auto-bevel with crisp 3–5 px 2× shoreline embankments,
 *    harbor quay walls, beach foam lips, hull freeboards, or glacier edges + cast shadows.
 *
 * Palette Law:
 *  - Every painted pixel across all 25 `SemanticTileKind`s and all 16 `BIOME_THEMES` (6 Core + 10 Classic)
 *    strictly obeys `TERRAIN_LIMITS` (`S <= 0.45, V <= 0.48`) with `0` forbidden-band hits raw and across all 4
 *    accessibility matrices (`protanopia`, `deuteranopia`, `tritanopia`, `high_contrast`).
 */
import { RENDER_SCALE, RENDER_W } from '@content/display';
import type { SectorTilemapDef, SemanticTileKind } from '@content/types';
import type { BiomePalette, BiomeSectorId, BiomeThemeDef } from '../biomes';
import { PLAYFIELD_W, V03_LIVING } from '../palette';
import {
  GORGE_SHADOW_HEX,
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
  SCROLL_REWIND_TOLERANCE_PX,
  screenYToWorldY,
  type BiomeTerrainField,
  type BridgeKind,
  type PaintTerraceRowsParams,
  type SurfaceKind,
  type TerrainBridgeAnchor,
  type TerrainStamp,
  type WaterCorridorBounds2x,
} from './types';

// ─────────────────────────────────────────────────────────────────────────────
// Tilemap layout & semantic tile constants
// ─────────────────────────────────────────────────────────────────────────────

export const TILEMAP_COLS = 20;
/** Exact 2× column width (`RENDER_W / 20 = 540 / 20 = 27` native 2× px = `13.5` logical px). */
export const TILE_W_2X = RENDER_W / TILEMAP_COLS; // 27
export const TILE_W_LOGICAL = PLAYFIELD_W / TILEMAP_COLS; // 13.5
export const DEFAULT_TILE_ROW_HEIGHT_PX = 16;

export const TILE_FLIP_H_BIT = 0x80;
export const TILE_KIND_MASK = 0x7f;
export const MAX_SEMANTIC_TILE_KIND = 24;

export const SEMANTIC_TILE_KIND = {
  WATER_DEEP: 0,
  WATER_SHALLOW: 1,
  COAST_SAND: 2,
  GRASS: 3,
  FOREST: 4,
  ROAD_V: 5,
  ROAD_H: 6,
  BRIDGE: 7,
  CLIFF: 8,
  TARMAC: 9,
  RUNWAY: 10,
  CITY_BLOCK: 11,
  DESERT_SAND: 12,
  ICE_SHEET: 13,
  STEEL_DECK: 14,
  FOUNDRY_FLOOR: 15,
  FORTRESS_WALL: 16,
  HANGAR_BLUE: 17,
  OVERPASS: 18,
  ROCK_RUBBLE: 19,
  CHASM: 20,
  RAIL_TRACK: 21,
  DIRT: 22,
  BUNKER: 23,
  PIPELINE: 24,
} as const satisfies Record<string, SemanticTileKind>;

const EMPTY_BRIDGE_KINDS: readonly BridgeKind[] = [];
const FOREST_CANOPY_CACHE_SIZE = 64;
const MAX_FOREST_CANOPY_RADIUS = 11;

// ─────────────────────────────────────────────────────────────────────────────
// Audited 5-Path Palette-Law Material Ramps (`S <= 0.44, V <= 0.48`, 0 magenta)
// ─────────────────────────────────────────────────────────────────────────────

// Tactical concrete / airfield apron / runway / fortress parapet
const CONCRETE_SEAM = 0x1b1e20;
const CONCRETE_DARK = 0x282c2e;
const CONCRETE_MID = 0x353a3c;
const CONCRETE_LIGHT = 0x454b4d;
const CONCRETE_BEVEL = 0x585f61;
const CONCRETE_MARK = 0x727466;
const OIL_DARK = 0x1a1c1e;

// Low-value tactical urban rooftops (`city_block`, V <= 0.38 so L5/L6 bullets pop)
const CITY_ALLEY = 0x15181c;
const CITY_SHADOW = 0x1e2226;
const CITY_ROOF_DARK = 0x262b30;
const CITY_ROOF_MID = 0x32383d;
const CITY_ROOF_LIGHT = 0x41484d;
const CITY_ROOF_HI = 0x545b60;
const CITY_ROOF_WARM = 0x3b3530;
const CITY_ROOF_WARM_HI = 0x4e463e;
const CITY_SKYLIGHT = 0x1a262c;

// Warm coastal & arid sandstone dune ramp (mirrors audited `sun_canyon` stops)
const SAND_WET = 0x332b22;
const SAND_DEEP = 0x362c20;
const SAND_DARK = 0x473a29;
const SAND_MID = 0x5a4a35;
const SAND_LIGHT = 0x6d5a41;
const SAND_HI = 0x78654b;

// Fractured arctic glacial ice shelf ramp (mirrors audited `arctic_citadel` stops)
const ICE_CREVASSE = 0x1b2630;
const ICE_DEEP = 0x2b3640;
const ICE_DARK = 0x384652;
const ICE_MID = 0x475866;
const ICE_LIGHT = 0x586b7a;
const ICE_HI = 0x68777a;

// Dreadnought armored deck pit & foundry sub-grate glow (S <= 0.435, V <= 0.361)
const STEEL_PIT = 0x16191c;
const FOUNDRY_PIT_DARK = 0x181514;
const FOUNDRY_EMBER_DIM = 0x46342a;
const FOUNDRY_EMBER_MID = 0x5c4234;

// Stage 1 ribbed steel-blue glass hangar ramp (H ~200 deg, S <= 0.440, V <= 0.471, 0 magenta)
const HANGAR_GLASS_MULLION = 0x162026;
const HANGAR_GLASS_DEEP = 0x202f38;
const HANGAR_GLASS_MID = 0x2c424e;
const HANGAR_GLASS_LIGHT = 0x385664;
const HANGAR_GLASS_HI = 0x486978;

// Stage 1/4 warm desert airfield dirt ramp (H ~28 deg, S <= 0.436, V <= 0.475, 0 magenta)
const DIRT_CRACK = 0x2a2018;
const DIRT_DEEP = 0x3a2c21;
const DIRT_DARK = 0x4c3a2b;
const DIRT_MID = 0x5e4935;
const DIRT_LIGHT = 0x6f573f;
const DIRT_HI = 0x796248;

// Stage 9/10 weathered rust-steel pipeline ramp (H ~19 deg, S <= 0.440, V <= 0.471, 0 magenta)
const PIPE_SHADOW = 0x161210;
const PIPE_RUST_DARK = 0x36261f;
const PIPE_RUST_MID = 0x4d362c;
const PIPE_RUST_LIGHT = 0x644738;
const PIPE_RUST_HI = 0x785744;

// Abyssal canyon chasm floor & wide airfield runway warm ochre-amber centerline (S <= 0.417, V <= 0.471)
const CHASM_ABYSS = 0x0c0e10;
const RUNWAY_AMBER_MARK = 0x786246;

// ─────────────────────────────────────────────────────────────────────────────
// Pure classification & geometry helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Decode a raw tile byte (`SemanticTileKind | 0x80` flip flag) into a valid `SemanticTileKind` (`0..24`). */
export function decodeTileKind(raw: number): SemanticTileKind {
  const kind = raw & TILE_KIND_MASK;
  if (kind <= MAX_SEMANTIC_TILE_KIND) return kind as SemanticTileKind;
  return 0;
}

/** Map each of the 25 `SemanticTileKind` values onto its canonical `SurfaceKind`. */
export function semanticTileToSurface(
  kind: SemanticTileKind,
  waterSurface: SurfaceKind = 'water',
): SurfaceKind {
  switch (kind) {
    case 0:
    case 1:
      return waterSurface;
    case 2:
    case 12:
    case 22:
      return 'sand';
    case 3:
      return 'turf';
    case 4:
      return 'forest';
    case 5:
    case 6:
    case 21:
      return 'road';
    case 7:
    case 18:
      return 'bridge';
    case 8:
    case 9:
    case 10:
    case 11:
    case 16:
    case 17:
    case 19:
    case 23:
      return 'concrete';
    case 13:
      return 'ice';
    case 14:
    case 15:
    case 20:
    case 24:
      return 'deck';
  }
}

function resolveWaterSurface(biomeOrWaterSurface?: BiomeThemeDef | SurfaceKind): SurfaceKind {
  if (biomeOrWaterSurface === undefined) return 'water';
  if (typeof biomeOrWaterSurface === 'string') return biomeOrWaterSurface;
  const mode: string = biomeOrWaterSurface.waterMode;
  if (mode === 'slag') return 'slag';
  if (mode === 'cloud_sea' || mode === 'cloud_abyss') return 'cloud_abyss';
  return 'water';
}

function isWaterTile(kind: SemanticTileKind): boolean {
  return kind === 0 || kind === 1;
}

function isSolidLandTile(kind: SemanticTileKind): boolean {
  return kind !== 0 && kind !== 1 && kind !== 7;
}

function hillField(lx: number, wy: number): number {
  const h1 =
    0.5 +
    0.26 * Math.sin(lx * 0.028 + wy * 0.0085) +
    0.24 * Math.cos(lx * 0.019 - wy * 0.0115);
  const h2 = vnoise(lx * 0.045, wy * 0.045);
  return h1 * 0.62 + h2 * 0.38;
}

function smoothstep01(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/** Pick from a 3-stop palette ramp using 4×4 Bayer ordered dithering (zero allocations). */
function pickRamp3(
  t: number,
  x: number,
  y: number,
  c0: number,
  c1: number,
  c2: number,
): number {
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  const scaled = clamped * 2;
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const step = idx + (frac > bayerAt(x, y) ? 1 : 0);
  if (step <= 0) return c0;
  if (step === 1) return c1;
  return c2;
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-Tile 2× Pixel-Art Samplers (zero allocations, straight 24-bit RGB hex)
// ─────────────────────────────────────────────────────────────────────────────

function sampleGrassHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  colLocalX: number,
  localYTop: number,
  pal: BiomePalette,
  sunDir: readonly [number, number],
): number {
  const h = hillField(slx, wy);
  const hx = hillField(slx + 2.0, wy) - hillField(slx - 2.0, wy);
  const hy = hillField(slx, wy + 2.0) - hillField(slx, wy - 2.0);
  const slopeLight = -(hx * sunDir[0] - hy * sunDir[1]) * 1.45;
  const cellX = spx >> 1;
  const cellY = worldRow2x >> 1;
  const tuftHash = ihash(cellX, cellY);
  const micro = (tuftHash - 0.5) * 0.1;

  const mossNoise = vnoise(slx * 0.085 + 17, wy * 0.085 - 11);
  const mossDip = mossNoise > 0.68 ? -((mossNoise - 0.68) / 0.32) * 0.24 : 0;
  const tuftNoise = vnoise(slx * 0.13 - 9, wy * 0.13 + 23);
  const tuftLift =
    tuftNoise > 0.64 && tuftHash > 0.58 && ((spx & 1) === 0 || (worldRow2x & 1) === 1)
      ? 0.11
      : 0;

  // Crisp 2× grass-blade micro cluster positioned asymmetrically in tile space (mirrors cleanly on flipH)
  const bladeDx = colLocalX - 8;
  const bladeDy = localYTop - 10;
  const bladeAccent =
    (bladeDx === 0 && (bladeDy === 0 || bladeDy === 1)) ||
    (bladeDx === 2 && bladeDy === 1)
      ? 0.14
      : bladeDx === 1 && bladeDy === 2
        ? -0.14
        : 0;

  const shade = h * 0.7 + 0.16 + slopeLight + micro + mossDip + tuftLift + bladeAccent;
  return pickRamp5(
    shade,
    spx,
    worldRow2x,
    pal.baseDeep,
    pal.baseDark,
    pal.baseMid,
    pal.baseLight,
    pal.baseHi,
  );
}

function sampleCoastSandHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  colLocalX: number,
  localYTop: number,
  pal: BiomePalette,
): number {
  const ripple =
    0.46 +
    0.2 * Math.sin(slx * 0.14 + wy * 0.09 + Math.sin(wy * 0.04) * 1.4) +
    0.16 * (vnoise(slx * 0.18, wy * 0.16) - 0.5);
  const grain = (ihash(spx >> 1, worldRow2x >> 1) - 0.5) * 0.18;

  // Weathered coastal pebble cluster (asymmetric in colLocalX for clean H-flip mirroring)
  if ((colLocalX === 6 && localYTop === 9) || (colLocalX === 19 && localYTop === 21)) {
    return pal.cliffDark;
  }
  if ((colLocalX === 5 && localYTop === 8) || (colLocalX === 18 && localYTop === 20)) {
    return SAND_HI;
  }

  return pickRamp5(
    ripple + grain,
    spx,
    worldRow2x,
    SAND_DEEP,
    SAND_DARK,
    SAND_MID,
    SAND_LIGHT,
    SAND_HI,
  );
}

function sampleForestFloorHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  nForest: boolean,
  sForest: boolean,
  wForest: boolean,
  eForest: boolean,
  pal: BiomePalette,
  sunDir: readonly [number, number],
): number {
  // Lush Toaplan-grade multi-crown pine/jungle canopy clusters painted directly onto L0c_Terrace
  // so dense forests across all 6 biomes look richly foliated even beyond the 80-sprite L0d pool.
  const hScale = tileH2x / 32;
  const shadowOffX = -sunDir[0] * 3.4;
  const shadowOffY = -sunDir[1] * 3.4;

  // Deterministic tile-local tree crown clusters (asymmetric in colLocalX for clean 0x80 H-flip)
  // plus seamless edge-bridging crowns whenever adjacent tiles are also forest.
  let bestDepth = -1;
  let bestDx = 0;
  let bestDy = 0;
  let inShadow = false;

  const evalCrown = (cx: number, cy: number, r: number, phase: number): void => {
    const dx = colLocalX - cx;
    const dy = localYTop - cy;
    const d2 = dx * dx + dy * dy;
    const maxR = r + 1.4;
    if (d2 <= maxR * maxR) {
      const dist = Math.sqrt(d2);
      const scallop = Math.sin((dx * 0.55 - dy * 0.45) + phase) * 0.85 + Math.cos((dx * 0.35 + dy * 0.65) - phase) * 0.55;
      const effR = r + scallop;
      if (dist <= effR) {
        const depth = 1 - dist / Math.max(1, effR);
        if (depth > bestDepth) {
          bestDepth = depth;
          bestDx = dx / Math.max(1, effR);
          bestDy = dy / Math.max(1, effR);
        }
      }
    }
    if (!inShadow) {
      const sdx = dx - shadowOffX;
      const sdy = dy - shadowOffY;
      if (sdx * sdx + sdy * sdy <= r * r * 1.04) {
        inShadow = true;
      }
    }
  };

  // Three primary organic crowns filling the tile interior
  evalCrown(8.0, 9.0 * hScale, 8.2, 0.4);
  evalCrown(19.5, 11.5 * hScale, 7.8, 2.1);
  evalCrown(13.0, 22.5 * hScale, 8.8, 4.3);

  // Seamless boundary crowns linking adjacent forest tiles into continuous billowing groves
  if (wForest) evalCrown(1.0, 17.5 * hScale, 7.2, 1.3);
  if (eForest) evalCrown(25.5, 20.5 * hScale, 7.2, 3.2);
  if (nForest) evalCrown(14.0, 1.0 * hScale, 7.0, 5.1);
  if (sForest) evalCrown(11.5, 30.5 * hScale, 7.0, 0.9);
  if (wForest && nForest) evalCrown(2.0, 2.0 * hScale, 6.4, 2.7);
  if (eForest && nForest) evalCrown(24.5, 2.5 * hScale, 6.4, 4.6);
  if (wForest && sForest) evalCrown(2.5, 29.5 * hScale, 6.4, 1.8);
  if (eForest && sForest) evalCrown(24.5, 29.0 * hScale, 6.4, 3.9);

  if (bestDepth >= 0) {
    const sunDot = bestDx * sunDir[0] + bestDy * sunDir[1];
    const needle = (ihash(spx >> 1, worldRow2x >> 1) - 0.5) * 0.14;
    const grove = (vnoise(slx * 0.15 + 7, wy * 0.15 - 5) - 0.5) * 0.16;
    const domeLight = 0.28 + bestDepth * 0.46 + sunDot * 0.34 + needle + grove;
    return pickRamp5(
      domeLight,
      spx,
      worldRow2x,
      pal.canopyDeep,
      pal.canopyMid,
      pal.canopyTop,
      pal.canopyHi,
      pal.canopyTip,
    );
  }

  // Deep shaded forest floor & cast SE bough shadows visible in clearings & grove borders
  if (inShadow) {
    return bayerAt(spx, worldRow2x) < 0.72 ? pal.canopyFloor : pal.canopyDeep;
  }
  const floorNoise = (vnoise(slx * 0.18 + 3, wy * 0.18 - 7) - 0.5) * 0.28 + (ihash(spx, worldRow2x) - 0.5) * 0.16;
  return pickRamp4(
    0.34 + floorNoise,
    spx,
    worldRow2x,
    pal.canopyFloor,
    pal.canopyDeep,
    pal.baseDeep,
    pal.canopyMid,
  );
}

function sampleRoadVHex(
  spx: number,
  worldRow2x: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  wRoadH: boolean,
  eRoadH: boolean,
  wRoadV: boolean,
  eRoadV: boolean,
  pal: BiomePalette,
): number {
  const inCrossBand = localYTop >= 6 && localYTop < tileH2x - 6;
  const openWest = wRoadV || (wRoadH && inCrossBand);
  const openEast = eRoadV || (eRoadH && inCrossBand);

  // Outer shoulder verges (0..2 west, 24..26 east) — omitted along shared multi-lane highway seams
  if ((colLocalX < 3 && !openWest) || (colLocalX >= 24 && !openEast)) {
    const g = ihash(spx, worldRow2x);
    return g > 0.66 ? pal.cliffMid : g > 0.3 ? pal.baseDark : V03_LIVING.ballastDark;
  }

  // Raised concrete curbs (3..4 west lit NW, 22..23 east shadowed SE)
  if ((colLocalX === 3 || colLocalX === 4) && !openWest) {
    if ((localYTop % 12) === 0) return pal.cliffDark;
    return colLocalX === 3 ? pal.cliffLight : pal.cliffHi;
  }
  if ((colLocalX === 22 || colLocalX === 23) && !openEast) {
    if ((localYTop % 12) === 0) return CONCRETE_SEAM;
    return colLocalX === 22 ? pal.cliffMid : pal.cliffDark;
  }

  // Crosswalk / stop-line accent when intersecting a horizontal avenue
  if ((wRoadH || eRoadH) && (localYTop === 5 || localYTop === tileH2x - 6) && (colLocalX & 3) < 2) {
    return pal.roadMark;
  }

  const dashPhase = ((worldRow2x % 32) + 32) % 32;
  const inFullIntersection = wRoadH && eRoadH && inCrossBand;

  // Shared multi-lane dashed divider along west column seam (`colLocalX === 0`)
  if (wRoadV && colLocalX === 0 && !inFullIntersection) {
    return dashPhase < 16 ? pal.roadMark : pal.roadDark;
  }

  // Dashed center lane stripe on single-column roads (`!wRoadV && !eRoadV`) or subtle inner lane dashes
  if (colLocalX === 13 && dashPhase < 18 && !inFullIntersection) {
    if (!wRoadV && !eRoadV) return pal.roadMark;
    if (wRoadV && eRoadV && dashPhase < 10) return pal.roadMark;
  }

  // Subtle horizontal asphalt tar crack every 64 rows
  if ((((worldRow2x % 64) + 64) % 64) === 0 && ihash(spx >> 1, worldRow2x) > 0.35) {
    return pal.roadDark;
  }

  // Twin wheel-track wear & fine tarmac grit
  const tireWear =
    Math.abs(colLocalX - 9) <= 1 || Math.abs(colLocalX - 17) <= 1 ? -0.22 : 0;
  const grit = (ihash(spx, worldRow2x) - 0.5) * 0.26;
  const t = 0.52 + tireWear + grit;
  return t < 0.36 ? pal.roadDark : t < 0.68 ? pal.roadMid : pal.roadLight;
}

function sampleRoadHHex(
  spx: number,
  worldRow2x: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  nRoadV: boolean,
  sRoadV: boolean,
  nRoadH: boolean,
  sRoadH: boolean,
  pal: BiomePalette,
): number {
  const inCrossCol = colLocalX >= 5 && colLocalX <= 21;
  const openNorth = nRoadH || (nRoadV && inCrossCol);
  const openSouth = sRoadH || (sRoadV && inCrossCol);

  // Top & bottom gravel shoulder verges — omitted along shared multi-row boulevard seams
  if ((localYTop < 4 && !openNorth) || (localYTop >= tileH2x - 4 && !openSouth)) {
    const g = ihash(spx, worldRow2x);
    return g > 0.66 ? pal.cliffMid : g > 0.3 ? pal.baseDark : V03_LIVING.ballastDark;
  }

  // North (sun-lit) & south (shadowed) concrete curbs
  if ((localYTop === 4 || localYTop === 5) && !openNorth) {
    if ((colLocalX % 9) === 0) return pal.cliffDark;
    return localYTop === 4 ? pal.cliffHi : pal.cliffLight;
  }
  if ((localYTop === tileH2x - 6 || localYTop === tileH2x - 5) && !openSouth) {
    if ((colLocalX % 9) === 0) return CONCRETE_SEAM;
    return localYTop === tileH2x - 6 ? pal.cliffMid : pal.cliffDark;
  }

  // Intersection stop bars when meeting a vertical highway
  if ((nRoadV || sRoadV) && (colLocalX === 4 || colLocalX === 22) && (localYTop & 3) < 2) {
    return pal.roadMark;
  }

  const inFullIntersection = nRoadV && sRoadV && inCrossCol;

  // Shared multi-row horizontal lane divider along north seam
  if (nRoadH && localYTop === 0 && !inFullIntersection) {
    return (colLocalX % 14) < 8 ? pal.roadMark : pal.roadDark;
  }

  // Horizontal dashed center lane marking
  const midY = tileH2x >> 1;
  if (localYTop === midY && (colLocalX % 14) < 8 && !inFullIntersection) {
    if (!nRoadH && !sRoadH) return pal.roadMark;
    if (nRoadH && sRoadH && (colLocalX % 14) < 5) return pal.roadMark;
  }

  // Horizontal tire tracks + asphalt texture
  const distMid = Math.abs(localYTop - midY);
  const tireWear = Math.abs(distMid - 5) <= 1 ? -0.22 : 0;
  const grit = (ihash(spx, worldRow2x) - 0.5) * 0.26;
  const t = 0.52 + tireWear + grit;
  return t < 0.36 ? pal.roadDark : t < 0.68 ? pal.roadMid : pal.roadLight;
}

function paintBridgePixel(
  out: Uint8ClampedArray,
  idx: number,
  premultiply: boolean,
  spx: number,
  worldRow2x: number,
  localX: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  horizontal: boolean,
  nWater: boolean,
  sWater: boolean,
  wWater: boolean,
  eWater: boolean,
  nBridge: boolean,
  sBridge: boolean,
  wBridge: boolean,
  eBridge: boolean,
  pal: BiomePalette,
): void {
  if (horizontal) {
    // Drop shadow cast onto water along outer north/south water-facing edges
    if (!nBridge && localYTop < 2 && nWater) {
      writePx(out, idx, GORGE_SHADOW_HEX, localYTop === 0 ? 115 : 175, premultiply);
      return;
    }
    if (!sBridge && localYTop >= tileH2x - 3 && sWater) {
      const d = tileH2x - 1 - localYTop;
      writePx(out, idx, GORGE_SHADOW_HEX, d === 0 ? 120 : d === 1 ? 175 : 210, premultiply);
      return;
    }
    // Riveted steel top & bottom truss guardrails ONLY on outer bridge edges
    if ((!nBridge && localYTop < 6) || (!sBridge && localYTop >= tileH2x - 7)) {
      const isTop = localYTop < 6;
      const edge = localYTop === 0 || localYTop === 5 || localYTop === tileH2x - 7 || localYTop === tileH2x - 1;
      if (edge) {
        writePx(out, idx, V03_LIVING.bridgeDark, 255, premultiply);
        return;
      }
      const rivetY = isTop ? 2 : tileH2x - 4;
      if (localYTop === rivetY && (colLocalX % 6) === 2) {
        writePx(out, idx, V03_LIVING.bridgeHi, 255, premultiply);
        return;
      }
      const litBand = isTop ? localYTop <= 3 : localYTop === tileH2x - 6;
      writePx(out, idx, litBand ? V03_LIVING.bridgeLight : V03_LIVING.bridgeMid, 255, premultiply);
      return;
    }
    // Flush longitudinal splice girder along shared interior row seam
    if (nBridge && localYTop === 0) {
      writePx(out, idx, (colLocalX % 6) === 2 ? V03_LIVING.bridgeHi : V03_LIVING.bridgeDark, 255, premultiply);
      return;
    }
    if (nBridge && localYTop === 1) {
      writePx(out, idx, V03_LIVING.bridgeLight, 255, premultiply);
      return;
    }
    // Cross-truss vertical girder seams every 9 px
    const seam = colLocalX % 9;
    if (seam === 0) {
      writePx(out, idx, V03_LIVING.bridgeDark, 255, premultiply);
      return;
    }
    if (seam === 1) {
      writePx(out, idx, V03_LIVING.bridgeLight, 255, premultiply);
      return;
    }
    // Horizontal center road dash
    const midY = tileH2x >> 1;
    if (localYTop === midY && (colLocalX % 12) < 7) {
      writePx(out, idx, pal.roadMark, 255, premultiply);
      return;
    }
    const g = ihash(spx, worldRow2x);
    const hex = g > 0.92 ? pal.accentRust : g > 0.62 ? pal.roadLight : g > 0.25 ? pal.roadMid : pal.roadDark;
    writePx(out, idx, hex, 255, premultiply);
    return;
  }

  // Vertical (N–S) steel girder bridge spanning across water/gorge
  if (!wBridge && localX < 2 && wWater) {
    writePx(out, idx, GORGE_SHADOW_HEX, localX === 0 ? 115 : 175, premultiply);
    return;
  }
  if (!eBridge && localX >= TILE_W_2X - 2 && eWater) {
    writePx(out, idx, GORGE_SHADOW_HEX, localX === TILE_W_2X - 1 ? 125 : 195, premultiply);
    return;
  }
  // Twin vertical riveted steel guardrails ONLY on outer bridge columns (`!wBridge` / `!eBridge`)
  if ((!wBridge && colLocalX < 6) || (!eBridge && colLocalX >= 21)) {
    const isLeft = colLocalX < 6;
    const isOuter =
      colLocalX === 0 ||
      colLocalX === 2 ||
      colLocalX === 5 ||
      colLocalX === 21 ||
      colLocalX === 24 ||
      colLocalX === 26;
    if (isOuter) {
      writePx(out, idx, V03_LIVING.bridgeDark, 255, premultiply);
      return;
    }
    const rivetX = isLeft ? 3 : 23;
    if (colLocalX === rivetX && (localYTop % 6) === 2) {
      writePx(out, idx, V03_LIVING.bridgeHi, 255, premultiply);
      return;
    }
    const lit = isLeft ? colLocalX <= 3 : colLocalX === 22;
    writePx(out, idx, lit ? V03_LIVING.bridgeLight : V03_LIVING.bridgeMid, 255, premultiply);
    return;
  }

  // Flush riveted longitudinal girder splice between side-by-side bridge columns
  if (wBridge && colLocalX === 0) {
    writePx(out, idx, (localYTop % 6) === 2 ? V03_LIVING.bridgeHi : V03_LIVING.bridgeDark, 255, premultiply);
    return;
  }
  if (wBridge && colLocalX === 1) {
    writePx(out, idx, V03_LIVING.bridgeLight, 255, premultiply);
    return;
  }

  // Transverse deck expansion joints every 8 px
  const joint = localYTop & 7;
  if (joint === 0) {
    writePx(out, idx, V03_LIVING.bridgeDark, 255, premultiply);
    return;
  }
  if (joint === 1) {
    writePx(out, idx, V03_LIVING.bridgeLight, 255, premultiply);
    return;
  }

  // Center lane dash
  const dashPhase = ((worldRow2x % 24) + 24) % 24;
  if (colLocalX === 13 && dashPhase < 12) {
    writePx(out, idx, pal.roadMark, 255, premultiply);
    return;
  }
  const g = ihash(spx, worldRow2x);
  const hex = g > 0.92 ? pal.accentRust : g > 0.62 ? pal.roadLight : g > 0.25 ? pal.roadMid : pal.roadDark;
  writePx(out, idx, hex, 255, premultiply);
}

function sampleCliffHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  pal: BiomePalette,
): number {
  // Organic stepped rock terrace contour using colLocalX so H-flip mirrors the crag silhouette
  const cragWave =
    Math.sin(colLocalX * 0.34 + 0.7) * 2.2 +
    (vnoise(slx * 0.22, wy * 0.16) - 0.5) * 3.0;
  const topLipY = Math.round(tileH2x * 0.24 + cragWave);
  const midStepY = Math.round(tileH2x * 0.56 + cragWave * 0.85);
  const shadowBaseY = Math.round(tileH2x * 0.84 + cragWave * 0.5);

  // Deep SE base cast shadow
  if (localYTop >= shadowBaseY) {
    return localYTop >= tileH2x - 2 ? GORGE_SHADOW_HEX : pal.cliffDark;
  }

  // Sun-lit NW escarpment top rim
  if (localYTop < topLipY) {
    if (localYTop <= 1 || colLocalX <= 1) return pal.cliffHi;
    const strata = (vnoise(slx * 0.3, wy * 0.22) - 0.5) * 0.28;
    return pickRamp4(0.72 + strata, spx, worldRow2x, pal.cliffDark, pal.cliffMid, pal.cliffLight, pal.cliffHi);
  }

  // Crisp 2 px NW catchlight ledge at topLipY and midStepY
  if (localYTop === topLipY || localYTop === topLipY + 1) {
    return colLocalX < 21 ? pal.cliffHi : pal.cliffLight;
  }
  if (localYTop === midStepY) {
    return colLocalX < 20 ? pal.cliffLight : pal.cliffMid;
  }

  // Vertical rock fracture seams on the steep cliff face
  const fissureA = Math.abs(colLocalX - 7 - Math.round(Math.sin(localYTop * 0.35))) === 0;
  const fissureB = Math.abs(colLocalX - 18 - Math.round(Math.cos(localYTop * 0.3))) === 0;
  if (fissureA || fissureB) {
    return localYTop > midStepY ? GORGE_SHADOW_HEX : pal.cliffDark;
  }

  // East shadowed vertical face
  const eastShade = colLocalX >= 22 ? -0.32 : colLocalX <= 4 ? 0.18 : 0;
  const tierShade = localYTop < midStepY ? 0.44 : 0.24;
  const strata = (vnoise(slx * 0.36, wy * 0.24) - 0.5) * 0.32;
  return pickRamp4(
    tierShade + eastShade + strata,
    spx,
    worldRow2x,
    pal.cliffDark,
    pal.cliffMid,
    pal.cliffLight,
    pal.cliffHi,
  );
}

function sampleTarmacHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  tileRow: number,
  col: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
): number {
  const halfH = tileH2x >> 1;
  // Crisp concrete airfield slab expansion joints
  if (colLocalX === 0 || localYTop === 0 || localYTop === halfH) {
    return CONCRETE_SEAM;
  }
  // NW sun-lit bevel inside expansion joints
  if (colLocalX === 1 || localYTop === 1 || localYTop === halfH + 1) {
    return CONCRETE_BEVEL;
  }
  // SE shadow edge
  if (colLocalX === TILE_W_2X - 1 || localYTop === tileH2x - 1 || localYTop === halfH - 1) {
    return CONCRETE_DARK;
  }

  // Recessed tie-down / apron drain socket near upper-left slab corner
  if (colLocalX >= 4 && colLocalX <= 6 && localYTop >= 4 && localYTop <= 6) {
    if (colLocalX === 5 && localYTop === 5) return CONCRETE_SEAM;
    return colLocalX === 4 || localYTop === 4 ? CONCRETE_BEVEL : CONCRETE_DARK;
  }

  // Subtle deterministic elliptical oil/exhaust stain (asymmetric in colLocalX)
  const stainRoll = ihash(col * 17 + 3, tileRow * 29 + 7);
  if (stainRoll > 0.38) {
    const cx = 15 + Math.floor((stainRoll - 0.38) * 9);
    const cy = 9 + Math.floor(ihash(col * 13 + 5, tileRow * 19 + 11) * (tileH2x - 16));
    const dx = (colLocalX - cx) / 5.5;
    const dy = (localYTop - cy) / 4.0;
    const d2 = dx * dx + dy * dy;
    if (d2 < 0.72) {
      return d2 < 0.28 || bayerAt(spx, worldRow2x) < 0.55 ? OIL_DARK : CONCRETE_DARK;
    }
  }

  const slabTint = (ihash(col * 23 + 1, tileRow * 31 + 9) - 0.5) * 0.16;
  const grain = (vnoise(slx * 0.18, wy * 0.18) - 0.5) * 0.24 + (ihash(spx >> 1, worldRow2x >> 1) - 0.5) * 0.12;
  return pickRamp4(
    0.48 + slabTint + grain,
    spx,
    worldRow2x,
    CONCRETE_DARK,
    CONCRETE_MID,
    CONCRETE_LIGHT,
    CONCRETE_BEVEL,
  );
}

function sampleRunwayHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  tileRow: number,
  localX: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  nRunway: boolean,
  sRunway: boolean,
  wRunway: boolean,
  eRunway: boolean,
  w2Runway: boolean,
  e2Runway: boolean,
  runwayLocalCol: number,
  runwaySpanWidth: number,
  pal: BiomePalette,
): number {
  const halfH = tileH2x >> 1;
  const markHex = CONCRETE_MARK;

  // Wide multi-column desert airfield runway (e.g., Classic Stage 1 cols 5..14):
  // dark outer curb strips, ribbed longitudinal concrete expansion lanes, and iconic twin warm-amber dashed centerlines!
  if (runwaySpanWidth >= 5) {
    const spanPx = runwaySpanWidth * TILE_W_2X;
    const rx = runwayLocalCol * TILE_W_2X + localX;

    // Dark outer concrete curb strips on west & east runway flanks
    if (!wRunway && localX < 8) {
      if (localX === 0 || localX === 7) return CONCRETE_SEAM;
      if (localX === 3) return CONCRETE_MID;
      return CONCRETE_DARK;
    }
    if (!eRunway && localX >= TILE_W_2X - 8) {
      if (localX === TILE_W_2X - 1 || localX === TILE_W_2X - 8) return CONCRETE_SEAM;
      if (localX === TILE_W_2X - 4) return CONCRETE_MID;
      return CONCRETE_DARK;
    }

    // Twin warm-amber/ochre dashed centerlines flanking the central concrete median (~35% & ~65% span)
    const stripeL = Math.round(spanPx * 0.35);
    const stripeR = Math.round(spanPx * 0.65);
    const onStripe =
      (rx >= stripeL - 2 && rx <= stripeL + 1) ||
      (rx >= stripeR - 2 && rx <= stripeR + 1);
    if (onStripe) {
      const dashPhase = ((worldRow2x % 24) + 24) % 24;
      const isOuter =
        rx === stripeL - 2 ||
        rx === stripeL + 1 ||
        rx === stripeR - 2 ||
        rx === stripeR + 1;
      if (dashPhase < 14) {
        if (dashPhase === 0 || dashPhase === 13) return CONCRETE_SEAM;
        return isOuter ? pal.roadMark : RUNWAY_AMBER_MARK;
      }
      return isOuter ? CONCRETE_SEAM : CONCRETE_DARK;
    }

    // Runway threshold piano-key bars strictly at north/south ends
    if ((!nRunway || !sRunway) && localYTop >= 5 && localYTop < tileH2x - 5) {
      if ((colLocalX >= 5 && colLocalX <= 7) || (colLocalX >= 19 && colLocalX <= 21)) {
        return markHex;
      }
    }

    // Crisp transverse concrete expansion joints across full runway width
    if (localYTop === 0) return CONCRETE_SEAM;

    // Subtle dark rubber tire touchdown streaks flanking the twin centerlines
    const nearSkid =
      (rx >= stripeL + 7 && rx <= stripeL + 14) ||
      (rx >= stripeR - 14 && rx <= stripeR - 7);
    if (nearSkid && vnoise(slx * 0.34, wy * 0.08) > 0.62) {
      return bayerAt(spx, worldRow2x) < 0.45 ? OIL_DARK : CONCRETE_SEAM;
    }

    // Iconic Fire Shark ribbed longitudinal concrete expansion lanes (9-px native 2× fluted pitch)
    const flute = rx % 9;
    if (flute === 0) return CONCRETE_SEAM;
    const grit = (ihash(spx, worldRow2x) - 0.5) * 0.14 + (vnoise(slx * 0.14, wy * 0.14) - 0.5) * 0.14;
    if (flute === 1) return grit < -0.06 ? CONCRETE_LIGHT : CONCRETE_BEVEL;
    if (flute === 2 || flute === 3) return grit < -0.05 ? CONCRETE_MID : CONCRETE_LIGHT;
    if (flute === 4 || flute === 5) return grit > 0.06 ? CONCRETE_LIGHT : CONCRETE_MID;
    if (flute === 6 || flute === 7) return grit > 0.07 ? CONCRETE_MID : CONCRETE_DARK;
    return CONCRETE_DARK;
  }

  // Crisp transverse concrete expansion joints
  if (localYTop === 0 || localYTop === halfH) {
    return CONCRETE_SEAM;
  }

  // Outer runway edge markers (solid strip along runway perimeter)
  if ((colLocalX === 1 || colLocalX === 2) && !wRunway) {
    return markHex;
  }
  if ((colLocalX === TILE_W_2X - 2 || colLocalX === TILE_W_2X - 3) && !eRunway) {
    return markHex;
  }

  // Runway threshold piano-key bars at runway ends or periodic aiming zone every 12 rows
  const isThresholdRow = !nRunway || !sRunway || (tileRow % 12) === 0;
  if (isThresholdRow && localYTop >= 5 && localYTop < tileH2x - 5) {
    if (
      (colLocalX >= 5 && colLocalX <= 7) ||
      (colLocalX >= 19 && colLocalX <= 21)
    ) {
      return markHex;
    }
  }

  // Bold low-glare dashed centerline stripe unified across 1-, 2-, 3-, and 4-column runways
  const dashPhase = ((worldRow2x % 32) + 32) % 32;
  if (dashPhase < 18) {
    const centerInSelf =
      (!wRunway && !eRunway) ||
      (wRunway && eRunway && w2Runway === e2Runway);
    const centerOnEastSeam =
      (eRunway && !wRunway && !e2Runway) || // 2-col west half
      (wRunway && eRunway && !w2Runway && e2Runway); // 4-col center-west
    const centerOnWestSeam =
      (wRunway && !eRunway && !w2Runway) || // 2-col east half
      (wRunway && eRunway && w2Runway && !e2Runway); // 4-col center-east

    if (centerInSelf && colLocalX >= 12 && colLocalX <= 14) {
      return markHex;
    }
    if (centerOnEastSeam && colLocalX >= TILE_W_2X - 2) {
      return markHex;
    }
    if (centerOnWestSeam && colLocalX <= 1) {
      return markHex;
    }
  }

  // Subtle inset runway shoulder guide ticks along outer lanes
  if (((!wRunway && colLocalX === 4) || (!eRunway && colLocalX === TILE_W_2X - 5)) && (localYTop & 7) < 2) {
    return pal.roadMark;
  }

  // Darkened touchdown rubber tire-skid bands flanking centerline
  const onSkidBand = (colLocalX >= 8 && colLocalX <= 10) || (colLocalX >= 16 && colLocalX <= 18);
  const skidStreak = onSkidBand && vnoise(slx * 0.4, wy * 0.08) > 0.56;
  if (skidStreak) {
    return bayerAt(spx, worldRow2x) < 0.5 ? OIL_DARK : CONCRETE_SEAM;
  }

  const grain = (vnoise(slx * 0.16, wy * 0.16) - 0.5) * 0.22 + (ihash(spx, worldRow2x) - 0.5) * 0.14;
  return pickRamp4(
    0.4 + grain,
    spx,
    worldRow2x,
    CONCRETE_SEAM,
    CONCRETE_DARK,
    CONCRETE_MID,
    CONCRETE_LIGHT,
  );
}

/** Paint a single beveled rooftop block (returns -1 if outside rect/shadow). */
function sampleBuildingRect(
  x: number,
  y: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  warmRoof: boolean,
  hasVent: boolean,
  spx: number,
  worldRow2x: number,
): number {
  // Inside building footprint
  if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
    // Exterior dark silhouette outline
    if (x === x0 || x === x1 || y === y0 || y === y1) return CITY_ALLEY;
    // NW sun-lit parapet lip
    if (x === x0 + 1 || y === y0 + 1) return warmRoof ? CITY_ROOF_WARM_HI : CITY_ROOF_HI;
    // SE interior parapet recess shadow
    if (x === x1 - 1 || y === y1 - 1) return CITY_SHADOW;

    // Miniature 2× HVAC penthouse / skylight vent
    if (hasVent) {
      const vx0 = x0 + 3;
      const vy0 = y0 + 3;
      const vx1 = Math.min(x1 - 3, vx0 + 4);
      const vy1 = Math.min(y1 - 3, vy0 + 4);
      if (x >= vx0 && x <= vx1 && y >= vy0 && y <= vy1) {
        if (x === vx0 || y === vy0) return CITY_ROOF_HI;
        if (x === vx1 || y === vy1) return CITY_ALLEY;
        return ((x + y) & 1) === 0 ? CITY_SKYLIGHT : CITY_ROOF_DARK;
      }
    }

    // Recessed skylight / gravel roof texture
    const g = ihash(spx >> 1, worldRow2x >> 1);
    if (warmRoof) {
      return g > 0.6 ? CITY_ROOF_WARM_HI : CITY_ROOF_WARM;
    }
    return g > 0.72 ? CITY_ROOF_LIGHT : g > 0.28 ? CITY_ROOF_MID : CITY_ROOF_DARK;
  }

  // Cast SE drop shadow (2 px right + 2 px bottom) into urban alley
  if (x >= x0 + 2 && x <= x1 + 2 && y >= y0 + 2 && y <= y1 + 2) {
    return CITY_ALLEY;
  }
  return -1;
}

function sampleCityBlockHex(
  spx: number,
  worldRow2x: number,
  tileRow: number,
  col: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
): number {
  const layout = Math.floor(ihash(col * 31 + 7, tileRow * 17 + 13) * 3); // 0, 1, 2
  const warmA = ihash(col * 11 + 2, tileRow * 23 + 5) > 0.65;
  const warmB = ihash(col * 19 + 9, tileRow * 13 + 3) > 0.68;

  const hEnd = tileH2x - 3;
  const hMid = Math.max(10, Math.floor(tileH2x * 0.48));

  let hit = -1;
  if (layout === 0) {
    // Twin dense office/factory towers split by a deep shadow alley
    hit = sampleBuildingRect(colLocalX, localYTop, 1, 1, 11, hMid - 1, warmA, true, spx, worldRow2x);
    if (hit < 0) hit = sampleBuildingRect(colLocalX, localYTop, 14, 2, 24, hEnd - 2, warmB, true, spx, worldRow2x);
    if (hit < 0) hit = sampleBuildingRect(colLocalX, localYTop, 2, hMid + 2, 11, hEnd, false, false, spx, worldRow2x);
  } else if (layout === 1) {
    // Wide industrial depot roof + southern annex
    hit = sampleBuildingRect(colLocalX, localYTop, 1, 1, 23, hMid + 1, warmA, true, spx, worldRow2x);
    if (hit < 0) hit = sampleBuildingRect(colLocalX, localYTop, 2, hMid + 4, 12, hEnd, warmB, false, spx, worldRow2x);
    if (hit < 0) hit = sampleBuildingRect(colLocalX, localYTop, 15, hMid + 4, 24, hEnd, false, true, spx, worldRow2x);
  } else {
    // Stepped urban courtyard block (asymmetric L-wing + corner tower)
    hit = sampleBuildingRect(colLocalX, localYTop, 1, 2, 13, hEnd - 1, warmA, true, spx, worldRow2x);
    if (hit < 0) hit = sampleBuildingRect(colLocalX, localYTop, 16, 1, 24, hMid - 1, false, true, spx, worldRow2x);
    if (hit < 0) hit = sampleBuildingRect(colLocalX, localYTop, 16, hMid + 2, 24, hEnd, warmB, false, spx, worldRow2x);
  }

  if (hit >= 0) return hit;

  // Alley asphalt floor between rooftops
  const alleyGrit = ihash(spx, worldRow2x);
  return alleyGrit > 0.7 ? CITY_ROOF_DARK : CITY_SHADOW;
}

function sampleDesertSandHex(
  spx: number,
  worldRow2x: number,
  lx: number,
  wy: number,
  colLocalX: number,
  localYTop: number,
  sandPal: BiomePalette | null,
): number {
  // Sweeping wind-carved arid dune strata + sharp shadowed slip-faces (unflipped `lx` keeps dunes continuous across H-flipped tiles)
  const dunePhase = lx * 0.095 + wy * 0.062 + Math.sin(wy * 0.025) * 2.1;
  const duneWave = Math.sin(dunePhase);
  const fineRipple = Math.sin(lx * 0.36 - wy * 0.22) * 0.14;
  const scree = (vnoise(lx * 0.24, wy * 0.24) - 0.5) * 0.18;

  // Crisp slip-face ridge shadow where derivative turns SE
  const slipShadow = duneWave < -0.35 ? -0.22 : duneWave > 0.62 ? 0.16 : 0;
  const microGrain = (ihash(spx >> 1, worldRow2x >> 1) - 0.5) * 0.1;
  const crestAccent = (colLocalX === 10 && localYTop === 14) ? -0.2 : 0;

  const shade = 0.5 + duneWave * 0.34 + fineRipple + scree + slipShadow + microGrain + crestAccent;
  if (sandPal !== null) {
    return pickRamp5(shade, spx, worldRow2x, sandPal.baseDeep, sandPal.baseDark, sandPal.baseMid, sandPal.baseLight, sandPal.baseHi);
  }
  return pickRamp5(
    shade,
    spx,
    worldRow2x,
    SAND_DEEP,
    SAND_DARK,
    SAND_MID,
    SAND_LIGHT,
    SAND_HI,
  );
}

function sampleIceSheetHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  colLocalX: number,
  localYTop: number,
): number {
  // Diagonal glacier fracture fault lines (asymmetric in colLocalX so H-flip mirrors fractures)
  const faultA = Math.abs((colLocalX * 1.15 - localYTop * 0.72) - 4.0 + Math.sin(localYTop * 0.35) * 1.4);
  const faultB = Math.abs((colLocalX * 0.65 + localYTop * 0.95) - 26.0 + Math.cos(colLocalX * 0.3) * 1.2);
  const worldFault = Math.abs(vnoise(slx * 0.11 + 5.3, wy * 0.11 - 3.7) - 0.5);

  if (faultA < 0.75 || faultB < 0.7 || worldFault < 0.012) {
    return ICE_CREVASSE;
  }
  // Crisp frosted highlight rim flanking NW side of fracture seams
  if (faultA < 1.65 || faultB < 1.55 || worldFault < 0.024) {
    return ICE_HI;
  }

  // Wind-carved sastrugi ice ripples & desaturated cool facets
  const sastrugi =
    0.5 +
    0.24 * Math.sin(slx * 0.14 - wy * 0.07 + Math.sin(slx * 0.05) * 1.3) +
    0.18 * (vnoise(slx * 0.19, wy * 0.15) - 0.5);
  const sparkle = (ihash(spx >> 1, worldRow2x >> 1) - 0.5) * 0.12;
  return pickRamp5(
    sastrugi + sparkle,
    spx,
    worldRow2x,
    ICE_DEEP,
    ICE_DARK,
    ICE_MID,
    ICE_LIGHT,
    ICE_HI,
  );
}

function sampleSteelDeckHex(
  spx: number,
  worldRow2x: number,
  tileRow: number,
  col: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  pal: BiomePalette,
): number {
  const halfH = tileH2x >> 1;

  // Interlocking armored hull plate weld seams
  if (colLocalX === 0 || localYTop === 0 || localYTop === halfH) {
    return STEEL_PIT;
  }
  // NW sun-lit steel plate bevel
  if (colLocalX === 1 || localYTop === 1 || localYTop === halfH + 1) {
    return pal.structHi;
  }
  // SE shadowed plate lip
  if (colLocalX === TILE_W_2X - 1 || localYTop === tileH2x - 1 || localYTop === halfH - 1) {
    return pal.structDark;
  }

  // Palette-law-safe diagonal hazard chevron trim along deck edge band (localYTop 2..4 on alternating rows)
  const hasHazard = ((tileRow + col) & 1) === 0;
  if (hasHazard && localYTop >= 2 && localYTop <= 4 && colLocalX >= 3 && colLocalX <= 23) {
    const diag = (colLocalX + localYTop) & 7;
    return diag < 4 ? V03_LIVING.hazardYellow : STEEL_PIT;
  }

  // Recessed armored bulkhead hatch on upper-right / center-left deck panel
  const hatchVariant = ihash(col * 29 + 5, tileRow * 19 + 3) > 0.42;
  if (hatchVariant) {
    const hx0 = 7;
    const hx1 = 19;
    const hy0 = halfH + 3;
    const hy1 = Math.min(tileH2x - 3, hy0 + 10);
    if (colLocalX >= hx0 && colLocalX <= hx1 && localYTop >= hy0 && localYTop <= hy1) {
      if (colLocalX === hx0 || colLocalX === hx1 || localYTop === hy0 || localYTop === hy1) {
        return STEEL_PIT;
      }
      if (colLocalX === hx0 + 1 || localYTop === hy0 + 1) return pal.structHi;
      if (colLocalX === hx1 - 1 || localYTop === hy1 - 1) return pal.structDark;
      // Bulkhead hatch crossbar handle
      const hMidY = (hy0 + hy1) >> 1;
      if (localYTop === hMidY && colLocalX >= hx0 + 3 && colLocalX <= hx1 - 3) {
        return pal.structHi;
      }
      if (localYTop === hMidY + 1 && colLocalX >= hx0 + 3 && colLocalX <= hx1 - 3) {
        return pal.structDark;
      }
      return pal.structDeck;
    }
  }

  // Rivet rows running along plate borders every 4 px
  const onRivetRow = localYTop === 3 || localYTop === halfH - 3 || localYTop === halfH + 3 || localYTop === tileH2x - 3;
  const onRivetCol = colLocalX === 3 || colLocalX === TILE_W_2X - 4;
  if ((onRivetRow && (colLocalX & 3) === 3) || (onRivetCol && (localYTop & 3) === 3)) {
    return pal.structHi;
  }
  if ((onRivetRow && (colLocalX & 3) === 0) || (onRivetCol && (localYTop & 3) === 0)) {
    return pal.structDark;
  }

  // Subtle brushed armor plate sheen + rust weathering
  const wear = ihash(spx >> 1, worldRow2x >> 1);
  if (wear > 0.94) return pal.accentRust;
  return wear > 0.52 ? pal.structDeck : pal.structMid;
}

function sampleFoundryFloorHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  pal: BiomePalette,
): number {
  // Bolted perimeter steel catwalk frame
  if (colLocalX === 0 || colLocalX === TILE_W_2X - 1 || localYTop === 0 || localYTop === tileH2x - 1) {
    return STEEL_PIT;
  }
  if (colLocalX < 3 || colLocalX >= TILE_W_2X - 3 || localYTop < 3 || localYTop >= tileH2x - 3) {
    // Corner rivets
    const cornerRivet =
      (colLocalX === 1 || colLocalX === TILE_W_2X - 2) &&
      (localYTop === 1 || localYTop === tileH2x - 2);
    if (cornerRivet) return pal.structHi;
    if (colLocalX === 1 || localYTop === 1) return pal.structDeck;
    if (ihash(spx, worldRow2x) > 0.86) return pal.accentRust;
    return pal.structMid;
  }

  // Asymmetric bolted steel inspection plate on left-center grate
  if (colLocalX >= 5 && colLocalX <= 11 && localYTop >= 6 && localYTop <= 12) {
    if (colLocalX === 5 || colLocalX === 11 || localYTop === 6 || localYTop === 12) {
      return STEEL_PIT;
    }
    if ((colLocalX === 6 || colLocalX === 10) && (localYTop === 7 || localYTop === 11)) {
      return pal.structHi;
    }
    return pal.structDeck;
  }

  // Crossed heavy iron bar grating (4×4 native 2× pixel mesh)
  const gx = colLocalX & 3;
  const gy = localYTop & 3;
  if (gx === 0 || gy === 0) {
    if (gx === 0 && gy === 0) return pal.structHi;
    return ihash(spx, worldRow2x) > 0.85 ? pal.accentRust : pal.structMid;
  }
  if (gx === 1 && gy === 1) {
    return pal.structDark;
  }

  // Dark foundry pit showing through grate openings with subtle muted sub-floor furnace heat
  const heat = vnoise(slx * 0.14 + 3.1, wy * 0.14 - 2.4);
  if (heat > 0.72) {
    return bayerAt(spx, worldRow2x) < (heat - 0.72) * 3.0 ? FOUNDRY_EMBER_MID : FOUNDRY_EMBER_DIM;
  }
  if (heat > 0.56) {
    return bayerAt(spx, worldRow2x) < (heat - 0.56) * 2.5 ? FOUNDRY_EMBER_DIM : FOUNDRY_PIT_DARK;
  }
  return FOUNDRY_PIT_DARK;
}

function sampleFortressWallHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
): number {
  // Heavy south cast drop shadow below fortification glacis
  if (localYTop >= tileH2x - 4) {
    return localYTop >= tileH2x - 2 ? GORGE_SHADOW_HEX : CONCRETE_SEAM;
  }

  // Angled crenellations / merlons along north parapet (`localYTop ∈ [0..7]`)
  if (localYTop < 8) {
    // Three alternating merlons (0..6, 10..17, 21..26) with recessed embrasure notches between
    const inEmbrasure = (colLocalX >= 7 && colLocalX <= 9) || (colLocalX >= 18 && colLocalX <= 20);
    if (inEmbrasure) {
      if (localYTop < 5) {
        // Recessed firing embrasure slot
        return localYTop === 0 || colLocalX === 7 || colLocalX === 18 ? CONCRETE_SEAM : CONCRETE_DARK;
      }
      // Angled embrasure sill bevel
      return localYTop === 5 ? CONCRETE_BEVEL : CONCRETE_LIGHT;
    }
    // Raised armored concrete merlon cap
    if (localYTop === 0) return CONCRETE_SEAM;
    if (localYTop === 1 || colLocalX === 0 || colLocalX === 10 || colLocalX === 21) return CONCRETE_BEVEL;
    if (localYTop === 7 || colLocalX === 6 || colLocalX === 17 || colLocalX === 26) return CONCRETE_DARK;
    return CONCRETE_LIGHT;
  }

  // Upper rampart walkway & armored parapet coping (`localYTop ∈ [8..13]`)
  if (localYTop < 14) {
    if (localYTop === 8) return CONCRETE_SEAM;
    if (localYTop === 9) return CONCRETE_BEVEL;
    if (localYTop === 13) return CONCRETE_DARK;
    const g = ihash(spx >> 1, worldRow2x >> 1);
    return g > 0.55 ? CONCRETE_LIGHT : CONCRETE_MID;
  }

  // Sloped armored concrete glacis wall with vertical buttress ribs (`colLocalX = 8..10` and `20..22`)
  const onButtress = (colLocalX >= 8 && colLocalX <= 10) || (colLocalX >= 20 && colLocalX <= 22);
  if (onButtress) {
    if (colLocalX === 8 || colLocalX === 20) return CONCRETE_BEVEL;
    if (colLocalX === 10 || colLocalX === 22) return CONCRETE_SEAM;
    return localYTop < tileH2x - 8 ? CONCRETE_LIGHT : CONCRETE_MID;
  }

  // Poured-concrete formwork tie-holes
  if ((localYTop === 18 || localYTop === 24) && (colLocalX === 4 || colLocalX === 15 || colLocalX === 25)) {
    return CONCRETE_SEAM;
  }

  const grad = 0.52 - ((localYTop - 14) / Math.max(1, tileH2x - 18)) * 0.36;
  const grain = (vnoise(slx * 0.2, wy * 0.2) - 0.5) * 0.18;
  return pickRamp4(
    grad + grain,
    spx,
    worldRow2x,
    CONCRETE_SEAM,
    CONCRETE_DARK,
    CONCRETE_MID,
    CONCRETE_LIGHT,
  );
}

/**
 * 17: `HANGAR_BLUE` — Ribbed steel-blue glass hangar tower roof with crisp dark structural mullions,
 * recessed skylight panes, top-left bevel highlight, and cast shadow edge (Classic Stage 1 airfield).
 */
function sampleHangarBlueHex(
  spx: number,
  worldRow2x: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  nHangar: boolean,
  sHangar: boolean,
  wHangar: boolean,
  eHangar: boolean,
): number {
  // Cast outer perimeter shadow on exposed east/south tower edges
  if (!eHangar && colLocalX >= TILE_W_2X - 2) {
    return colLocalX === TILE_W_2X - 1 ? GORGE_SHADOW_HEX : HANGAR_GLASS_MULLION;
  }
  if (!sHangar && localYTop >= tileH2x - 2) {
    return localYTop === tileH2x - 1 ? GORGE_SHADOW_HEX : HANGAR_GLASS_MULLION;
  }
  // Crisp outer perimeter frame & NW aluminum roof coping highlight
  if ((!wHangar && colLocalX === 0) || (!nHangar && localYTop === 0)) {
    return HANGAR_GLASS_MULLION;
  }
  if ((!wHangar && colLocalX === 1) || (!nHangar && localYTop === 1)) {
    return HANGAR_GLASS_HI;
  }
  if ((!wHangar && colLocalX === 2) || (!nHangar && localYTop === 2)) {
    return HANGAR_GLASS_LIGHT;
  }

  // Asymmetric recessed rooftop louver / maintenance hatch (mirrors cleanly on 0x80 H-flip)
  if (colLocalX >= 11 && colLocalX <= 16 && localYTop >= 9 && localYTop <= 14) {
    if (colLocalX === 11 || colLocalX === 16 || localYTop === 9 || localYTop === 14) {
      return HANGAR_GLASS_MULLION;
    }
    if (colLocalX === 12 || localYTop === 10) return HANGAR_GLASS_HI;
    return (localYTop & 1) === 0 ? HANGAR_GLASS_DEEP : HANGAR_GLASS_MID;
  }

  // Horizontal structural roof purlin crossbars every 8 native 2× px
  const purlin = localYTop & 7;
  if (purlin === 0) return HANGAR_GLASS_MULLION;

  // Vertical ribbed steel-blue glass curtain bays (9-px pitch: 3 exact bays across 27 px)
  const bay = colLocalX % 9;
  if (bay === 0) return HANGAR_GLASS_MULLION;
  if (bay === 8) return HANGAR_GLASS_DEEP;

  // Top-left recessed skylight mullion catchlight below each crossbar
  if (purlin === 1) {
    return bay <= 3 ? HANGAR_GLASS_HI : HANGAR_GLASS_LIGHT;
  }
  if (purlin === 7) return HANGAR_GLASS_DEEP;

  // Diagonal glass reflection glint across ribbed vertical panes
  const diagGlint = ((colLocalX + localYTop) & 7) === 2;
  if (bay === 1) return HANGAR_GLASS_HI;
  if (bay === 2 || bay === 3) return diagGlint ? HANGAR_GLASS_HI : HANGAR_GLASS_LIGHT;
  if (bay === 4 || bay === 5) return diagGlint ? HANGAR_GLASS_LIGHT : HANGAR_GLASS_MID;
  return bayerAt(spx, worldRow2x) < 0.35 ? HANGAR_GLASS_DEEP : HANGAR_GLASS_MID;
}

/**
 * 18: `OVERPASS` — Ribbed concrete hangar blast wall / overpass with crisp vertical concrete buttress
 * ribs, horizontal cornice lip, and recessed dark vertical grille bay slots along its southern face.
 */
function sampleOverpassHex(
  spx: number,
  worldRow2x: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
): number {
  const hScale = tileH2x / 32;
  const yNorm = Math.min(31, Math.floor(localYTop / Math.max(0.25, hScale)));

  // 1. North concrete coping lip (yNorm 0..3)
  if (yNorm === 0) return CONCRETE_SEAM;
  if (yNorm === 1 || yNorm === 2) return CONCRETE_BEVEL;
  if (yNorm === 3) return CONCRETE_LIGHT;

  // 2. Ribbed vertical concrete buttress parapet (yNorm 4..13, 6-px rib pitch)
  if (yNorm <= 13) {
    const rib = colLocalX % 6;
    if (yNorm === 4) return rib <= 2 ? CONCRETE_BEVEL : CONCRETE_SEAM;
    if (yNorm === 13) return rib <= 1 ? CONCRETE_MID : CONCRETE_SEAM;
    if (rib === 0) return CONCRETE_SEAM;
    if (rib === 1) return CONCRETE_BEVEL;
    if (rib === 2) return CONCRETE_LIGHT;
    if (rib === 3) return CONCRETE_MID;
    if (rib === 4) return CONCRETE_DARK;
    return CONCRETE_SEAM;
  }

  // 3. Projecting horizontal concrete cornice beam (yNorm 14..18)
  if (yNorm <= 18) {
    // Asymmetric bolt / drain mark on cornice slab for clean 0x80 H-flip
    if (yNorm === 16 && (colLocalX === 6 || colLocalX === 15)) return CONCRETE_SEAM;
    if (yNorm === 14) return CONCRETE_BEVEL;
    if (yNorm <= 16) return CONCRETE_LIGHT;
    if (yNorm === 17) return CONCRETE_MID;
    return CONCRETE_SEAM;
  }

  // 4. Recessed southern vertical grille bay slots framed by solid concrete piers (yNorm 19..28)
  if (yNorm <= 28) {
    const bay = colLocalX % 9;
    // Concrete support pier (bay 0..3)
    if (bay <= 3) {
      if (bay === 0) return CONCRETE_SEAM;
      if (bay === 1) return yNorm === 19 ? CONCRETE_LIGHT : CONCRETE_BEVEL;
      if (bay === 2) return yNorm === 28 ? CONCRETE_DARK : CONCRETE_LIGHT;
      return CONCRETE_DARK;
    }
    // Recessed vertical grille slot opening (bay 4..8) with crisp vertical dark iron bars
    if (yNorm === 19) return GORGE_SHADOW_HEX;
    if (yNorm === 24) return CONCRETE_SEAM; // horizontal iron tie-bar
    if ((bay & 1) === 0) {
      // Dark vertical iron bar with subtle weathered steel edge
      return bayerAt(spx, worldRow2x) < 0.3 ? CONCRETE_DARK : CONCRETE_SEAM;
    }
    // Deep recessed slot gap showing subtle warm earth shadow underneath
    return yNorm < 22 ? GORGE_SHADOW_HEX : DIRT_CRACK;
  }

  // 5. Dark underside apron shadow overhang (yNorm 29..31)
  if (yNorm === 29) return CONCRETE_DARK;
  if (yNorm === 30) return CONCRETE_SEAM;
  return GORGE_SHADOW_HEX;
}

/**
 * 19: `ROCK_RUBBLE` — Jagged multi-faceted grey canyon rubble boulders & scree slopes
 * with directional top-left shading, crisp facet ridges, and dark fissure crevices.
 */
function sampleRockRubbleHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  tileRow: number,
  col: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  pal: BiomePalette,
  sunDir: readonly [number, number],
): number {
  const hScale = tileH2x / 32;
  const tileSeed = ihash(col * 37 + 11, tileRow * 53 + 17);
  const shiftX = (tileSeed - 0.5) * 3.0;
  const shiftY = (ihash(col * 19 + 3, tileRow * 41 + 29) - 0.5) * 3.0;

  let hitBoulder = false;
  let boulderRim = false;
  let boulderLight = 0;
  let inShadow = false;

  const evalFacetRock = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
  ): void => {
    const dx = colLocalX - cx;
    const dy = (localYTop / Math.max(0.25, hScale)) - cy;
    const ca = Math.cos(rot);
    const sa = Math.sin(rot);
    const u = (dx * ca + dy * sa) / rx;
    const v = (-dx * sa + dy * ca) / ry;
    // Octagonal jagged boulder metric
    const oct = Math.max(Math.abs(u), Math.abs(v), (Math.abs(u) + Math.abs(v)) * 0.72);
    const jag = 0.08 * Math.sin(u * 4.5 - v * 3.2) + 0.06 * Math.cos(u * 2.8 + v * 5.1);
    const d = oct + jag;

    if (d <= 1.0) {
      hitBoulder = true;
      if (d > 0.86) {
        boulderRim = true;
        return;
      }
      // Quantized multi-faceted rock plane normal
      const qx = u < -0.2 ? -0.85 : u > 0.2 ? 0.85 : 0;
      const qy = v < -0.2 ? -0.85 : v > 0.2 ? 0.85 : 0;
      const nx = qx * ca - qy * sa;
      const ny = qx * sa + qy * ca;
      const ndl = nx * sunDir[0] + ny * sunDir[1];
      const crown = d < 0.42 ? 0.22 : 0;
      const ridge = Math.abs(Math.abs(u) - Math.abs(v)) < 0.09 ? -0.22 : 0;
      boulderLight = 0.46 + ndl * 0.42 + crown + ridge;
      boulderRim = false;
    } else if (!inShadow) {
      // Cast SE shadow onto rubble scree
      const sdx = dx - 2.4;
      const sdy = dy - 2.4;
      const su = (sdx * ca + sdy * sa) / rx;
      const sv = (-sdx * sa + sdy * ca) / ry;
      const soct = Math.max(Math.abs(su), Math.abs(sv), (Math.abs(su) + Math.abs(sv)) * 0.72);
      if (soct <= 1.02) inShadow = true;
    }
  };

  // Three overlapping jagged canyon rock boulders (asymmetric in colLocalX for clean 0x80 H-flip)
  evalFacetRock(8.5 + shiftX * 0.5, 9.5 + shiftY * 0.5, 6.8, 6.2, 0.35);
  evalFacetRock(19.5 + shiftX * 0.4, 14.0 - shiftY * 0.4, 6.4, 6.8, -0.45);
  evalFacetRock(11.0 - shiftX * 0.4, 23.5 + shiftY * 0.4, 7.6, 5.8, 0.18);

  if (hitBoulder) {
    if (boulderRim) return GORGE_SHADOW_HEX;
    const grit = (ihash(spx, worldRow2x) - 0.5) * 0.14;
    return pickRamp4(
      boulderLight + grit,
      spx,
      worldRow2x,
      pal.cliffDark,
      pal.cliffMid,
      pal.cliffLight,
      pal.cliffHi,
    );
  }

  if (inShadow) {
    return bayerAt(spx, worldRow2x) < 0.65 ? GORGE_SHADOW_HEX : CONCRETE_SEAM;
  }

  // Angular gravel & rocky scree bed between boulders
  const screeN = vnoise(slx * 0.28 + 3.1, wy * 0.28 - 4.7);
  const pebble = ihash(spx >> 1, worldRow2x >> 1);
  if (pebble > 0.88) return pal.cliffLight;
  if (pebble < 0.14) return CONCRETE_SEAM;
  return pickRamp4(
    screeN * 0.55 + (pebble - 0.5) * 0.25,
    spx,
    worldRow2x,
    CONCRETE_SEAM,
    pal.cliffDark,
    pal.cliffMid,
    pal.baseMid,
  );
}

/**
 * 20: `CHASM` — Deep dramatic abyssal canyon drop-off with stepped rocky rim ledges
 * descending into near-black void (Classic Stage 4 chasm canyon, Stage 9 crevasse, Stage 10 pit).
 */
function sampleChasmHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  localX: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  nChasm: boolean,
  sChasm: boolean,
  wChasm: boolean,
  eChasm: boolean,
  pal: BiomePalette,
): number {
  const jagged = Math.round((vnoise(slx * 0.32, wy * 0.32) - 0.5) * 3.0);
  const dN = nChasm ? 99 : localYTop + jagged;
  const dS = sChasm ? 99 : (tileH2x - 1 - localYTop) + jagged;
  const dW = wChasm ? 99 : localX + jagged;
  const dE = eChasm ? 99 : (TILE_W_2X - 1 - localX) + jagged;
  const minEdge = Math.min(dN, dS, dW, dE);

  // Stepped rocky canyon rim ledges where chasm drops off from solid terrain
  if (minEdge < 11) {
    const litRim = (dS === minEdge || dE === minEdge) && !(dN === minEdge || dW === minEdge);
    if (minEdge <= 1) {
      return litRim ? pal.cliffLight : pal.cliffDark;
    }
    if (minEdge <= 3) {
      return litRim ? pal.cliffMid : CONCRETE_SEAM;
    }
    if (minEdge <= 6) {
      const striation = ((localX + localYTop) & 3) === 0;
      if (striation) return GORGE_SHADOW_HEX;
      return litRim ? pal.cliffDark : (pal.troughWater ?? GORGE_SHADOW_HEX);
    }
    // Lower plunging cliff shadow fading via Bayer dither into the abyss
    const fade = (minEdge - 6) / 5;
    return bayerAt(spx, worldRow2x) < fade ? CHASM_ABYSS : (pal.troughWater ?? GORGE_SHADOW_HEX);
  }

  // Deep abyssal void with faint deep-canyon contour relief & subtle asymmetric rock spur
  const spur = colLocalX >= 5 && colLocalX <= 9 && localYTop >= 11 && localYTop <= 15;
  if (spur && bayerAt(spx, worldRow2x) < 0.5) {
    return pal.deepWater;
  }
  const abyssWave =
    0.5 +
    0.35 * Math.sin(slx * 0.08 + wy * 0.05) * Math.cos(slx * 0.05 - wy * 0.07) +
    (vnoise(slx * 0.16, wy * 0.16) - 0.5) * 0.3;
  const troughHex = pal.troughWater ?? GORGE_SHADOW_HEX;
  if (abyssWave > 0.78) {
    return bayerAt(spx, worldRow2x) < (abyssWave - 0.78) * 3.5 ? pal.deepWater : troughHex;
  }
  if (abyssWave > 0.52) {
    return bayerAt(spx, worldRow2x) < (abyssWave - 0.52) * 2.8 ? troughHex : CHASM_ABYSS;
  }
  return CHASM_ABYSS;
}

/**
 * 21: `RAIL_TRACK` — Twin crisp parallel steel railway tracks over weathered timber sleepers
 * and crushed gravel ballast (Classic Stage 4 railway marshalling yards).
 */
function sampleRailTrackHex(
  spx: number,
  worldRow2x: number,
  colLocalX: number,
  localYTop: number,
  pal: BiomePalette,
): number {
  // Crushed gravel ballast shoulders along outer left/right edges (0..2 and 24..26)
  if (colLocalX <= 2 || colLocalX >= 24) {
    if (colLocalX === 0 || colLocalX === 26) return pal.cliffDark;
    const g = ihash(spx, worldRow2x);
    return g > 0.65 ? V03_LIVING.ballastMid : g > 0.25 ? V03_LIVING.ballastDark : CONCRETE_SEAM;
  }

  // Asymmetric bolted steel fishplate / switch box accent on west rail (clean 0x80 H-flip)
  if (colLocalX >= 3 && colLocalX <= 5 && localYTop >= 10 && localYTop <= 15) {
    if (colLocalX === 3 || localYTop === 10 || localYTop === 15) return CONCRETE_SEAM;
    return localYTop === 12 ? V03_LIVING.railHi : pal.structMid;
  }

  // Twin parallel polished steel rails at colLocalX = 6..8 (west) and 18..20 (east)
  const onWestRail = colLocalX >= 6 && colLocalX <= 8;
  const onEastRail = colLocalX >= 18 && colLocalX <= 20;
  if (onWestRail || onEastRail) {
    const rLocal = onWestRail ? colLocalX - 6 : colLocalX - 18;
    if (rLocal === 1) {
      // Gleaming top steel rail head with slight weathering
      return ((worldRow2x & 7) === 0 && ihash(spx, worldRow2x) > 0.65)
        ? V03_LIVING.railSteel
        : V03_LIVING.railHi;
    }
    if (rLocal === 0) return V03_LIVING.railSteel;
    // Shaded east rail web + cast shadow / subtle rust patina
    return (localYTop & 3) === 1 ? pal.accentRust : CONCRETE_SEAM;
  }

  // Transverse weathered timber railway sleepers every 4 native 2× px (rows 0..2 = tie, row 3 = gravel)
  const sleeperPhase = localYTop & 3;
  if (sleeperPhase === 0) {
    return CONCRETE_SEAM; // top shadow / bevel recess of timber tie
  }
  if (sleeperPhase === 1 || sleeperPhase === 2) {
    // Iron tie-plate fasteners flanking both rails
    if (
      sleeperPhase === 1 &&
      (colLocalX === 5 || colLocalX === 9 || colLocalX === 17 || colLocalX === 21)
    ) {
      return V03_LIVING.railSteel;
    }
    // Weathered timber grain
    const wood = ihash(spx >> 1, worldRow2x);
    if (sleeperPhase === 1 && wood > 0.55) return pal.accentRust;
    return wood > 0.25 ? V03_LIVING.sleeperDark : CONCRETE_SEAM;
  }

  // Exposed crushed gravel ballast bed between timber ties
  const grit = ihash(spx, worldRow2x);
  if (grit > 0.72) return V03_LIVING.ballastMid;
  if (grit > 0.22) return V03_LIVING.ballastDark;
  return CONCRETE_SEAM;
}

/**
 * 22: `DIRT` — Textured warm tan desert airfield dirt/earth with wind-swept grain,
 * scattered pebbles with SE cast shadows, worn tire ruts, and occasional ground cracks
 * (Classic Stage 1 runway shoulders & bombed dirt break).
 */
function sampleDirtHex(
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  tileRow: number,
  col: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
): number {
  const hScale = tileH2x / 32;
  const yNorm = Math.min(31, Math.floor(localYTop / Math.max(0.25, hScale)));

  // Iconic Fire Shark scattered desert pebbles (NW bright highlight pixel + SE cast shadow pixel)
  const pRoll = ihash(col * 29 + 5, tileRow * 43 + 13);
  const p1x = 4 + Math.floor(pRoll * 6);
  const p1y = 5 + Math.floor(ihash(col * 17 + 1, tileRow * 23 + 9) * 8);
  const p2x = 16 + Math.floor(ihash(col * 31 + 7, tileRow * 19 + 3) * 7);
  const p2y = 17 + Math.floor(ihash(col * 13 + 11, tileRow * 37 + 5) * 10);

  if ((colLocalX === p1x && yNorm === p1y) || (colLocalX === p2x && yNorm === p2y)) {
    return DIRT_HI;
  }
  if (
    (colLocalX === p1x + 1 && yNorm === p1y + 1) ||
    (colLocalX === p2x + 1 && yNorm === p2y + 1)
  ) {
    return DIRT_CRACK;
  }
  if (
    (colLocalX === p1x + 1 && yNorm === p1y) ||
    (colLocalX === p1x && yNorm === p1y + 1) ||
    (colLocalX === p2x + 1 && yNorm === p2y)
  ) {
    return DIRT_DARK;
  }

  // Occasional subtle airfield ground stake / apron marker post (asymmetric in colLocalX)
  if (pRoll > 0.72 && colLocalX >= 6 && colLocalX <= 10 && yNorm >= 22 && yNorm <= 25) {
    if (colLocalX === 7 && yNorm === 23) return CONCRETE_BEVEL;
    if (colLocalX === 8 && yNorm === 24) return DIRT_CRACK;
    if (colLocalX === 9 && yNorm === 25) return DIRT_CRACK;
  }

  // Subtle meandering dry desert earth fissure cracks
  const crackField = Math.abs(vnoise(slx * 0.13 + 9.2, wy * 0.13 - 4.4) - 0.5);
  if (crackField < 0.011) {
    return DIRT_CRACK;
  }
  if (crackField < 0.022 && bayerAt(spx, worldRow2x) < 0.55) {
    return DIRT_DEEP;
  }

  // Subtle vehicle tire-track ruts & wind-swept earthy soil grain
  const windSoil =
    0.5 +
    0.16 * (vnoise(slx * 0.09, wy * 0.07) - 0.5) +
    0.14 * (vnoise(slx * 0.22 + 5, wy * 0.22 - 3) - 0.5);
  const rutDip =
    pRoll < 0.35 && (Math.abs(colLocalX - 10) <= 1 || Math.abs(colLocalX - 19) <= 1) ? -0.14 : 0;
  const microGrit = (ihash(spx >> 1, worldRow2x >> 1) - 0.5) * 0.16;

  return pickRamp5(
    windSoil + rutDip + microGrit,
    spx,
    worldRow2x,
    DIRT_DEEP,
    DIRT_DARK,
    DIRT_MID,
    DIRT_LIGHT,
    DIRT_HI,
  );
}

/**
 * 23: `BUNKER` — Reinforced olive-concrete octagonal gun bunker / pillbox emplacement
 * with recessed armored roof hatch, corner rivets, and sandbagged perimeter shadow.
 */
function sampleBunkerHex(
  spx: number,
  worldRow2x: number,
  colLocalX: number,
  localYTop: number,
  tileH2x: number,
  pal: BiomePalette,
): number {
  const hScale = tileH2x / 32;
  const yNorm = (localYTop + 0.5) / Math.max(0.25, hScale);
  const cx = 13.0;
  const cy = 15.0;
  const dx = colLocalX - cx;
  const dy = yNorm - cy;
  const octDist = Math.max(Math.abs(dx), Math.abs(dy), (Math.abs(dx) + Math.abs(dy)) * 0.72);

  // Asymmetric west-flank armored ammo access hatch / vent (clean 0x80 H-flip)
  if (colLocalX >= 2 && colLocalX <= 4 && yNorm >= 13 && yNorm <= 18) {
    if (colLocalX === 2 || yNorm < 14 || yNorm > 17) return CONCRETE_SEAM;
    return colLocalX === 3 ? pal.structHi : pal.structDark;
  }

  // Octagonal reinforced concrete pillbox structure (radius ~11 px)
  if (octDist <= 11.2) {
    // Exterior dark outline
    if (octDist > 10.2) return CONCRETE_SEAM;

    // Sloped armored octagonal glacis walls (radius 7.8..10.2)
    if (octDist > 7.8) {
      const litNW = dx + dy < 0;
      // Rivet dots near the 8 octagonal corners
      const cornerBolt =
        Math.abs(Math.abs(dx) - Math.abs(dy)) < 1.2 && octDist > 8.6 && octDist < 9.7;
      if (cornerBolt) return pal.structHi;
      if (litNW) return octDist > 9.1 ? CONCRETE_BEVEL : pal.cliffLight;
      return octDist > 9.1 ? CONCRETE_DARK : pal.cliffDark;
    }

    // Armored roof deck rim bevel
    if (octDist > 6.8) {
      return dx + dy < 0 ? pal.cliffHi : CONCRETE_SEAM;
    }

    // Central recessed octagonal/square gun-port pit & armored roof hatch (radius <= 4.2)
    if (Math.abs(dx) <= 4.2 && Math.abs(dy) <= 4.2) {
      if (Math.abs(dx) > 3.2 || Math.abs(dy) > 3.2) {
        // Recessed hatch rim
        return dx + dy < 0 ? STEEL_PIT : pal.structHi;
      }
      // South-facing firing embrasure slit
      if (dy > 1.2 && Math.abs(dx) <= 2.2) return GORGE_SHADOW_HEX;
      // Split double armored roof hatch doors
      if (Math.abs(dx) < 0.7 || Math.abs(dy) < 0.7) return STEEL_PIT;
      return ((colLocalX + localYTop) & 1) === 0 ? pal.structDark : CONCRETE_SEAM;
    }

    // Flat olive-concrete bunker roof deck with subtle weathered rivets
    const g = ihash(spx >> 1, worldRow2x >> 1);
    if (g > 0.92) return pal.accentRust;
    return g > 0.5 ? pal.structDeck : pal.structMid;
  }

  // Heavy SE cast drop shadow from pillbox onto perimeter pad
  const sdx = dx - 2.2;
  const sdy = dy - 2.5;
  const sOct = Math.max(Math.abs(sdx), Math.abs(sdy), (Math.abs(sdx) + Math.abs(sdy)) * 0.72);
  if (sOct <= 11.4) {
    return bayerAt(spx, worldRow2x) < 0.78 ? GORGE_SHADOW_HEX : CONCRETE_SEAM;
  }

  // Sandbagged earthen apron perimeter around the bunker
  const sandbag = ((colLocalX >> 2) + (localYTop >> 2)) & 1;
  const grit = ihash(spx, worldRow2x);
  if (octDist <= 13.0) {
    return sandbag === 0 ? pal.cliffDark : pal.baseDark;
  }
  return grit > 0.55 ? pal.baseDark : pal.baseDeep;
}

/**
 * 24: `PIPELINE` — Heavy riveted industrial conduit / rust-steel pipeline pipes with
 * flanged coupling collars, bolt dots, and ground contact shadow (Stage 9 glacier & Stage 10 citadel).
 */
function samplePipelineHex(
  spx: number,
  worldRow2x: number,
  colLocalX: number,
  localYTop: number,
  pal: BiomePalette,
): number {
  const flangePhase = localYTop & 15; // 16-px periodic flanged coupling collars

  // Asymmetric pressure valve wheel / manifold gauge on west pipe (clean 0x80 H-flip)
  if (colLocalX >= 5 && colLocalX <= 9 && localYTop >= 7 && localYTop <= 11) {
    const vdx = colLocalX - 7;
    const vdy = localYTop - 9;
    const vd2 = vdx * vdx + vdy * vdy;
    if (vd2 <= 4) {
      if (vdx === 0 && vdy === 0) return pal.structHi;
      if (vdx === 0 || vdy === 0) return pal.structMid;
      return PIPE_SHADOW;
    }
  }

  // Twin heavy parallel cylindrical rust-steel conduits: west pipe (3..11) & east pipe (15..23)
  const inWestPipe = colLocalX >= 3 && colLocalX <= 11;
  const inEastPipe = colLocalX >= 15 && colLocalX <= 23;
  const inWestFlange = flangePhase <= 3 && colLocalX >= 2 && colLocalX <= 12;
  const inEastFlange = flangePhase <= 3 && colLocalX >= 14 && colLocalX <= 24;

  // Heavy riveted steel coupling flange collar (protrudes ±1 px wider than cylinder)
  if (inWestFlange || inEastFlange) {
    const fLocal = inWestFlange ? colLocalX - 2 : colLocalX - 14; // 0..10
    if (flangePhase === 0 || flangePhase === 3 || fLocal === 0 || fLocal === 10) {
      return PIPE_SHADOW;
    }
    // Crisp flange bolt rivets along the collar center
    if (flangePhase === 1 && (fLocal === 2 || fLocal === 5 || fLocal === 8)) {
      return pal.structHi;
    }
    if (flangePhase === 2 && (fLocal === 2 || fLocal === 5 || fLocal === 8)) {
      return PIPE_SHADOW;
    }
    if (fLocal <= 3) return flangePhase === 1 ? pal.structHi : pal.structDeck;
    if (fLocal <= 7) return pal.structMid;
    return pal.structDark;
  }

  // Cylindrical shaded rust-steel pipe body
  if (inWestPipe || inEastPipe) {
    const pLocal = inWestPipe ? colLocalX - 3 : colLocalX - 15; // 0..8
    // Shadow cast immediately below coupling flange collar
    if (flangePhase === 4) return PIPE_SHADOW;
    if (pLocal === 0 || pLocal === 8) return PIPE_SHADOW;
    const rustSpeck = ihash(spx, worldRow2x);
    if (pLocal === 2) return rustSpeck > 0.8 ? PIPE_RUST_LIGHT : PIPE_RUST_HI;
    if (pLocal === 1 || pLocal === 3) return PIPE_RUST_LIGHT;
    if (pLocal === 4 || pLocal === 5) return rustSpeck > 0.85 ? pal.accentRust : PIPE_RUST_MID;
    return PIPE_RUST_DARK;
  }

  // Deep SE ground contact shadows cast to the right of each pipe (cols 12..13 and 24..25)
  if (colLocalX === 12 || colLocalX === 13 || colLocalX === 24 || colLocalX === 25) {
    const isNear = colLocalX === 12 || colLocalX === 24;
    return isNear || bayerAt(spx, worldRow2x) < 0.65 ? PIPE_SHADOW : GORGE_SHADOW_HEX;
  }

  // Recessed industrial utility trench / ground cradle beneath pipelines
  const g = ihash(spx >> 1, worldRow2x >> 1);
  if ((localYTop & 7) === 0) return pal.cliffDark;
  return g > 0.55 ? pal.baseDark : pal.baseDeep;
}

// ─────────────────────────────────────────────────────────────────────────────
// Auto-Beveling Shoreline Embankment / Quay Wall Painter (3–5 px 2× edge)
// ─────────────────────────────────────────────────────────────────────────────

type ShoreStyle = 'beach' | 'ice' | 'hull' | 'quay' | 'bank';

function shoreStyleForTile(kind: SemanticTileKind): ShoreStyle {
  if (kind === 2 || kind === 12) return 'beach';
  if (kind === 13) return 'ice';
  if (kind === 14 || kind === 15 || kind === 24) return 'hull';
  if (
    kind === 5 ||
    kind === 6 ||
    kind === 9 ||
    kind === 10 ||
    kind === 11 ||
    kind === 16 ||
    kind === 17 ||
    kind === 18 ||
    kind === 21 ||
    kind === 23
  ) {
    return 'quay';
  }
  return 'bank';
}

/**
 * Paint a crisp 3–5 px 2× shoreline embankment / quay wall + drop shadow along any edge
 * where a solid tile borders `water_deep (0)` or `water_shallow (1)`.
 * Returns `true` if a shoreline pixel was written, or `false` if the pixel is in the tile interior.
 */
function paintShoreBevelPixel(
  out: Uint8ClampedArray,
  idx: number,
  premultiply: boolean,
  kind: SemanticTileKind,
  px: number,
  worldRow2x: number,
  lx: number,
  wy: number,
  localX: number,
  localYTop: number,
  tileH2x: number,
  nWater: boolean,
  sWater: boolean,
  wWater: boolean,
  eWater: boolean,
  nwWater: boolean,
  neWater: boolean,
  swWater: boolean,
  seWater: boolean,
  pal: BiomePalette,
): boolean {
  const style = shoreStyleForTile(kind);
  const natural = style === 'bank' || style === 'beach' || style === 'ice';
  // Subtle organic ±1 px coastline undulation on natural shores; razor-straight seawalls on architectural quays
  const jitter = natural ? Math.round((vnoise(lx * 0.26, wy * 0.26) - 0.5) * 2) : 0;
  const band = 5 + jitter; // 4..6 native 2× px (3..5 px effective + waterline rim)

  const dN = nWater ? localYTop : 99;
  const dS = sWater ? (tileH2x - 1 - localYTop) : 99;
  const dW = wWater ? localX : 99;
  const dE = eWater ? (TILE_W_2X - 1 - localX) : 99;

  const minCardinal = Math.min(dN, dS, dW, dE);

  // Inner diagonal corner bevel when no cardinal neighbor is water
  if (minCardinal >= band) {
    const diagN = localYTop;
    const diagS = tileH2x - 1 - localYTop;
    const diagW = localX;
    const diagE = TILE_W_2X - 1 - localX;
    let diagDist = 99;
    let diagShadowSide = false;
    if (nwWater && diagN < 4 && diagW < 4) {
      diagDist = Math.max(diagN, diagW);
      diagShadowSide = false;
    } else if (neWater && diagN < 4 && diagE < 4) {
      diagDist = Math.max(diagN, diagE);
      diagShadowSide = diagE < diagN;
    } else if (swWater && diagS < 4 && diagW < 4) {
      diagDist = Math.max(diagS, diagW);
      diagShadowSide = diagS < diagW;
    } else if (seWater && diagS < 4 && diagE < 4) {
      diagDist = Math.max(diagS, diagE);
      diagShadowSide = true;
    }
    if (diagDist < 4) {
      let hex: number;
      if (style === 'beach') {
        hex = diagDist === 0 ? pal.waterFoam : diagDist === 1 ? SAND_WET : SAND_DARK;
      } else if (style === 'ice') {
        hex = diagDist === 0 ? ICE_CREVASSE : diagShadowSide ? ICE_DARK : ICE_HI;
      } else if (style === 'hull') {
        hex = diagDist === 0 ? STEEL_PIT : diagShadowSide ? pal.structDark : pal.structHi;
      } else if (style === 'quay') {
        hex = diagDist === 0 ? CONCRETE_SEAM : diagShadowSide ? CONCRETE_DARK : CONCRETE_BEVEL;
      } else {
        hex = diagDist === 0 ? pal.cliffDark : diagShadowSide ? pal.cliffMid : pal.cliffHi;
      }
      writePx(out, idx, hex, 255, premultiply);
      return true;
    }
    return false;
  }

  // Smooth chamfer on outer convex corners where two adjacent edges both border water
  const outerCornerSum =
    (nWater && wWater ? dN + dW : 99) < 2 ||
    (nWater && eWater ? dN + dE : 99) < 2 ||
    (sWater && wWater ? dS + dW : 99) < 2 ||
    (sWater && eWater ? dS + dE : 99) < 2;
  if (natural && outerCornerSum) {
    // Rounded 1 px waterline drop-shadow corner
    writePx(out, idx, GORGE_SHADOW_HEX, 130, premultiply);
    return true;
  }

  // Determine whether the nearest water edge faces the sun-lit NW or shadowed SE side
  const isShadowSide = (dS === minCardinal || dE === minCardinal) && !(dN === minCardinal && dS > minCardinal);
  const d = minCardinal;

  if (style === 'beach') {
    if (d === 0) {
      if (isShadowSide) {
        writePx(out, idx, GORGE_SHADOW_HEX, 170, premultiply);
      } else {
        writePx(out, idx, ihash(px >> 1, worldRow2x >> 1) > 0.3 ? pal.waterFoam : SAND_WET, 225, premultiply);
      }
      return true;
    }
    const hex =
      d === 1
        ? isShadowSide
          ? SAND_WET
          : pal.waterFoam
        : d === 2
          ? isShadowSide
            ? SAND_DEEP
            : SAND_WET
          : d === 3
            ? isShadowSide
              ? SAND_DARK
              : SAND_MID
            : SAND_LIGHT;
    writePx(out, idx, hex, 255, premultiply);
    return true;
  }

  if (style === 'ice') {
    if (d === 0) {
      writePx(out, idx, isShadowSide ? GORGE_SHADOW_HEX : ICE_CREVASSE, isShadowSide ? 190 : 230, premultiply);
      return true;
    }
    const hex =
      d === 1
        ? isShadowSide
          ? ICE_CREVASSE
          : ICE_MID
        : d === 2
          ? isShadowSide
            ? ICE_DEEP
            : ICE_LIGHT
          : d === 3
            ? isShadowSide
              ? ICE_DARK
              : ICE_HI
            : isShadowSide
              ? ICE_MID
              : ICE_HI;
    writePx(out, idx, hex, 255, premultiply);
    return true;
  }

  if (style === 'hull') {
    // Riveted dreadnought freeboard / steel seawall
    if (d === 0) {
      writePx(out, idx, GORGE_SHADOW_HEX, isShadowSide ? 200 : 165, premultiply);
      return true;
    }
    let hex: number;
    if (d === 1) {
      hex = STEEL_PIT;
    } else if (d === 2) {
      const rivet = ((px + worldRow2x) & 3) === 0;
      hex = rivet ? pal.structHi : isShadowSide ? pal.structDark : pal.structMid;
    } else if (d === 3) {
      hex = isShadowSide ? pal.structMid : pal.structHi;
    } else {
      hex = STEEL_PIT;
    }
    writePx(out, idx, hex, 255, premultiply);
    return true;
  }

  if (style === 'quay') {
    // Straight concrete harbor quay seawall with coping joints & dark waterline drop shadow
    if (d === 0) {
      writePx(out, idx, GORGE_SHADOW_HEX, isShadowSide ? 205 : 175, premultiply);
      return true;
    }
    const along = dN === d || dS === d ? localX : localYTop;
    const isJoint = (along % 9) === 0;
    let hex: number;
    if (d === 1) {
      hex = CONCRETE_SEAM;
    } else if (d === 2) {
      hex = isJoint ? CONCRETE_SEAM : isShadowSide ? CONCRETE_DARK : CONCRETE_LIGHT;
    } else if (d === 3) {
      hex = isJoint ? CONCRETE_DARK : isShadowSide ? CONCRETE_MID : CONCRETE_BEVEL;
    } else {
      hex = CONCRETE_SEAM;
    }
    writePx(out, idx, hex, 255, premultiply);
    return true;
  }

  // Natural rocky embankment / coastal bluff (`'bank'`)
  if (d === 0) {
    if (isShadowSide) {
      writePx(out, idx, GORGE_SHADOW_HEX, 195, premultiply);
    } else {
      writePx(out, idx, ihash(px >> 1, worldRow2x >> 1) > 0.62 ? pal.waterFoam : pal.cliffDark, 225, premultiply);
    }
    return true;
  }
  const strata = (vnoise(lx * 0.35, wy * 0.25) - 0.5) * 0.28;
  let hex: number;
  if (isShadowSide) {
    if (d === 1) {
      hex = pal.cliffDark;
    } else if (d === 2 || d === 3) {
      hex = pickRamp4(
        0.18 + (d - 1) * 0.16 + strata,
        px,
        worldRow2x,
        pal.cliffDark,
        pal.cliffMid,
        pal.cliffLight,
        pal.cliffHi,
      );
    } else {
      hex = pal.cliffLight;
    }
  } else {
    hex = d === 1 ? pal.cliffMid : d === 2 ? pal.cliffLight : d === 3 ? pal.cliffHi : pal.cliffDark;
  }
  writePx(out, idx, hex, 255, premultiply);
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Organic Edge-Feathered `WATER_SHALLOW` (`kind === 1`) Painter
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Paint a `WATER_SHALLOW (1)` pixel with crisp shore drop-shadows/ripples near solid land
 * (`minSolidD <= 5`) and seamless organic noise + Bayer-dithered edge feathering toward any
 * adjacent `WATER_DEEP (0)` cardinal or diagonal neighbor.
 *
 * When `isCloudAbyss` is true (`sky_armada` / `classic_s10`), paints soft isotropic wispy
 * cloud-bank tonal pooling (zero diagonal stripes) feathered smoothly all the way to `alpha = 0`
 * across every `WATER_DEEP` boundary. Uses strictly `pal.midWater`, `pal.shallowWater`,
 * `pal.waterLight`, `pal.waterFoam`, and `GORGE_SHADOW_HEX` (100% Palette Law compliant).
 */
function paintWaterShallowPixel(
  out: Uint8ClampedArray,
  idx: number,
  premultiply: boolean,
  isCloudAbyss: boolean,
  spx: number,
  worldRow2x: number,
  slx: number,
  wy: number,
  localX: number,
  localYTop: number,
  tileH2x: number,
  nSolid: boolean,
  sSolid: boolean,
  wSolid: boolean,
  eSolid: boolean,
  nWater: boolean,
  sWater: boolean,
  wWater: boolean,
  eWater: boolean,
  nDeep: boolean,
  sDeep: boolean,
  wDeep: boolean,
  eDeep: boolean,
  nwDeep: boolean,
  neDeep: boolean,
  swDeep: boolean,
  seDeep: boolean,
  hasDeepEdge: boolean,
  pal: BiomePalette,
): void {
  const distN = localYTop;
  const distS = tileH2x - 1 - localYTop;
  const distW = localX;
  const distE = TILE_W_2X - 1 - localX;

  const dN = nSolid ? distN : 99;
  const dS = sSolid ? distS : 99;
  const dW = wSolid ? distW : 99;
  const dE = eSolid ? distE : 99;
  const minSolidD = Math.min(dN, dS, dW, dE);

  // Primary organic contour noise (deterministic, tile-seamless in world coords)
  const edgeNoise = vnoise(slx * 0.14, wy * 0.14);
  let billow = 0;
  let cloudBody = 0;
  if (isCloudAbyss) {
    // Broad sweeping multi-octave cumulus billows (zero diagonal stripes)
    billow = vnoise(slx * 0.034 + 4.1, wy * 0.034 - 2.3);
    const wisp = vnoise(slx * 0.085 - 3.7, wy * 0.085 + 6.1);
    cloudBody = billow * 0.5 + wisp * 0.32 + edgeNoise * 0.18;
  }

  // Compute C1-continuous separable + diagonal-corner attenuation toward any `WATER_DEEP (0)` neighbor
  let deepFeather = 1;
  if (hasDeepEdge) {
    // Keep maxInset + featherSpan <= min(TILE_W_2X - 1, tileH2x - 1) so opposite tile boundaries
    // always reach 1.0, guaranteeing zero seams between adjacent `WATER_SHALLOW` tiles.
    const maxReach = Math.min(TILE_W_2X - 1, tileH2x - 1);
    const maxInset = isCloudAbyss
      ? Math.min(10, maxReach * 0.38)
      : Math.min(5, maxReach * 0.22);
    const featherSpan = isCloudAbyss
      ? Math.max(1, Math.min(16, maxReach - maxInset))
      : Math.max(1, Math.min(10, maxReach - maxInset));

    // Carve the organic boundary INWARD (`inset >= 0`) so `dist === 0` always reaches `deepFeather === 0`
    // everywhere along a `WATER_DEEP` seam (eliminating all straight rectangular tile-grid borders).
    const organic = isCloudAbyss
      ? cloudBody
      : edgeNoise * 0.72 + vnoise(slx * 0.28 + 11.3, wy * 0.28 - 7.7) * 0.28;
    const inset = (1 - organic) * maxInset;
    const invSpan = 1 / featherSpan;

    let fy = 1;
    if (nDeep) fy *= smoothstep01((distN - inset) * invSpan);
    if (sDeep) fy *= smoothstep01((distS - inset) * invSpan);
    let fx = 1;
    if (wDeep) fx *= smoothstep01((distW - inset) * invSpan);
    if (eDeep) fx *= smoothstep01((distE - inset) * invSpan);
    deepFeather = fx * fy;

    // Seamless Euclidean quarter-circle feathering on concave/mixed diagonal `WATER_DEEP` corners
    // (agrees identically with orthogonal neighbors' edge ramps along shared tile seams).
    if (nwDeep && !nDeep && !wDeep && (nWater || wWater)) {
      deepFeather *= smoothstep01((Math.hypot(distW, distN) - inset) * invSpan);
    }
    if (neDeep && !nDeep && !eDeep && (nWater || eWater)) {
      deepFeather *= smoothstep01((Math.hypot(distE, distN) - inset) * invSpan);
    }
    if (swDeep && !sDeep && !wDeep && (sWater || wWater)) {
      deepFeather *= smoothstep01((Math.hypot(distW, distS) - inset) * invSpan);
    }
    if (seDeep && !sDeep && !eDeep && (sWater || eWater)) {
      deepFeather *= smoothstep01((Math.hypot(distE, distS) - inset) * invSpan);
    }
  }

  // Preserve crisp NW-lit shoreline drop shadows & foam ripples hugging solid land (`minSolidD <= 5`).
  // On standard shores `deepFeather === 1` across the entire 6-px band; only at a perpendicular
  // T-junction tip meeting open `WATER_DEEP` does the trailing end taper softly out.
  if (minSolidD <= 5) {
    const minShoreAlpha = isCloudAbyss ? 0 : 1;
    if ((dW <= 1 || dN <= 1) && minSolidD <= 1) {
      const a = deepFeather >= 1 ? 138 : Math.max(minShoreAlpha, Math.round(138 * deepFeather));
      if (a === 0) {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
      } else {
        writePx(out, idx, GORGE_SHADOW_HEX, a, premultiply);
      }
      return;
    }
    const rippleBand =
      minSolidD === 2 ||
      (minSolidD === 4 &&
        Math.sin(slx * 0.24 + wy * 0.14) + (vnoise(slx * 0.2, wy * 0.2) - 0.5) > 0.15);
    if (rippleBand && ((spx + worldRow2x) & 3) !== 0) {
      const hex = minSolidD === 2 ? pal.waterFoam : pal.waterLight;
      const baseA = minSolidD === 2 ? 190 : 150;
      const a = deepFeather >= 1 ? baseA : Math.max(minShoreAlpha, Math.round(baseA * deepFeather));
      if (a === 0) {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
      } else {
        writePx(out, idx, hex, a, premultiply);
      }
      return;
    }
    const fillAlpha = deepFeather >= 1 ? 132 : Math.max(minShoreAlpha, Math.round(132 * deepFeather));
    if (fillAlpha === 0) {
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
      out[idx + 3] = 0;
    } else {
      writePx(out, idx, pal.shallowWater, fillAlpha, premultiply);
    }
    return;
  }

  const bayer = bayerAt(spx, worldRow2x);

  if (isCloudAbyss) {
    // Organic wispy cloud-bank tonal pooling: threshold-eroded cumulus puffs & open sky rifts
    // break up the underlying tile footprint completely, with NW sunlit crown lift (+wy is north)
    // and Bayer-dithered fade all the way to alpha = 0 at every `WATER_DEEP` boundary.
    const eroded = smoothstep01((cloudBody - 0.36 - (1 - deepFeather) * 0.28) / 0.42);
    const alphaFactor = eroded * smoothstep01(deepFeather * 1.45);
    const scaledA = alphaFactor * 8;
    const stepIdx = Math.floor(scaledA);
    const step = stepIdx + (scaledA - stepIdx > bayer ? 1 : 0);
    if (step <= 0) {
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
      out[idx + 3] = 0;
      return;
    }
    const cloudAlpha = step >= 8 ? 92 : (92 * step + 4) >> 3;
    const billowNW = vnoise((slx - 3.0) * 0.034 + 4.1, (wy + 3.0) * 0.034 - 2.3);
    const sunLift = (billow - billowNW) * 1.15;
    const cloudTone = (cloudBody - 0.34) * 2.15 + sunLift - (1 - deepFeather) * 0.18;
    const cloudHex = pickRamp3(
      cloudTone,
      spx,
      worldRow2x,
      pal.midWater,
      pal.shallowWater,
      pal.waterLight,
    );
    writePx(out, idx, cloudHex, cloudAlpha, premultiply);
    return;
  }

  // Coastal shoal / slag shallows: Bayer-dithered organic wave pooling + seamless edge fade
  const wave = Math.sin(slx * 0.24 + wy * 0.14) + (vnoise(slx * 0.2, wy * 0.2) - 0.5);
  const shoalTone = 0.5 + wave * 0.34 - (1 - deepFeather) * 0.22;
  const shoalHex = pickRamp3(
    shoalTone,
    spx,
    worldRow2x,
    pal.midWater,
    pal.shallowWater,
    pal.waterLight,
  );
  let shoalAlpha = 112;
  if (deepFeather < 1) {
    const scaledA = deepFeather * 8;
    const stepIdx = Math.floor(scaledA);
    const step = stepIdx + (scaledA - stepIdx > bayer ? 1 : 0);
    const rawAlpha = step <= 0 ? 0 : step >= 8 ? 112 : (112 * step + 4) >> 3;
    // Floor at 1 (sub-LSB 0/255 in premultiplied RGBA8) so non-cloud shallow water remains
    // strictly translucent (0 < alpha < 255) while visually vanishing seamlessly into WATER_DEEP.
    shoalAlpha = rawAlpha < 1 ? 1 : rawAlpha;
  }
  writePx(out, idx, shoalHex, shoalAlpha, premultiply);
}

// ─────────────────────────────────────────────────────────────────────────────
// AuthoredTileTerrainField
// ─────────────────────────────────────────────────────────────────────────────

interface ForestCanopyRowCache {
  tileRow: number;
  scrollOriginPx: number;
  stamps: TerrainStamp[];
}

export class AuthoredTileTerrainField implements BiomeTerrainField {
  private sectorId: BiomeSectorId | (string & {});
  readonly tilemap: SectorTilemapDef;
  readonly rows: number;
  readonly rowHeightPx: number;
  readonly tileH2x: number;
  readonly hasWaterTiles: boolean;
  readonly waterSurface: SurfaceKind;

  private readonly tiles: Uint8Array | readonly number[];
  private scrollOriginPx = 0;
  private lastSegmentIndex = -1;
  private lastScrollPx = -1;
  private ledgerRevision = 0;
  private resetGeneration = 0;
  private pendingResetJump = false;
  private lastTransitionWasJump = false;
  private destroyedBridgeIds: ReadonlySet<number> | null = null;

  /** Bounded zero-GC ring cache of deterministic circular canopies emitted on `4 = forest` tiles. */
  private readonly canopyCache: ForestCanopyRowCache[];

  constructor(
    sectorId: BiomeSectorId | (string & {}),
    tilemap: SectorTilemapDef,
    biomeOrWaterSurface?: BiomeThemeDef | SurfaceKind,
  ) {
    this.sectorId = sectorId;
    this.tilemap = tilemap;
    this.waterSurface = resolveWaterSurface(biomeOrWaterSurface);
    this.rows = Math.max(0, Math.floor(tilemap.rows));
    this.rowHeightPx =
      Number.isFinite(tilemap.rowHeightPx) && tilemap.rowHeightPx > 0
        ? Math.max(1, Math.round(tilemap.rowHeightPx))
        : DEFAULT_TILE_ROW_HEIGHT_PX;
    this.tileH2x = this.rowHeightPx * RENDER_SCALE;
    this.tiles = tilemap.tiles;

    // Pre-scan once to know whether tilemap contains any water (`0` / `1`) tiles
    let foundWater = false;
    const totalCells = Math.min(this.rows * TILEMAP_COLS, this.tiles.length);
    for (let i = 0; i < totalCells; i++) {
      const k = decodeTileKind(this.tiles[i] ?? 0);
      if (k === 0 || k === 1) {
        foundWater = true;
        break;
      }
    }
    this.hasWaterTiles = foundWater;

    this.canopyCache = new Array<ForestCanopyRowCache>(FOREST_CANOPY_CACHE_SIZE);
    for (let i = 0; i < FOREST_CANOPY_CACHE_SIZE; i++) {
      this.canopyCache[i] = { tileRow: -1, scrollOriginPx: Number.NaN, stamps: [] };
    }
  }

  get currentSectorId(): BiomeSectorId | (string & {}) {
    return this.sectorId;
  }

  get hasDecorativeTrain(): boolean {
    return false;
  }

  get supportedBridgeKinds(): readonly BridgeKind[] {
    return EMPTY_BRIDGE_KINDS;
  }

  /**
   * Full-width L0a/L0b water/deep backdrop (`null` spans full `RENDER_W` so water tiles
   * in any of the 20 columns always reveal animated water & parallax seabed underneath).
   */
  waterCorridorBounds2x(): WaterCorridorBounds2x {
    return null;
  }

  /**
   * Paint full-width L0a deep backdrop (`hasRiverGorge: false` override so S1/S4/S5 themes
   * paint all 540 native 2× px rather than clipping to S1's west 140-px gorge).
   */
  paintDeepBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply = false): void {
    paintDeepGorgeRgba(out, theme.hasRiverGorge ? { ...theme, hasRiverGorge: false } : theme, premultiply);
  }

  /**
   * Paint full-width L0b water/slag/cloud-sea backdrop (`hasRiverGorge: false` override).
   */
  paintWaterBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply = false): void {
    paintWaterRibbonRgba(out, theme.hasRiverGorge ? { ...theme, hasRiverGorge: false } : theme, premultiply);
  }

  getLedgerRevision(): number {
    return this.ledgerRevision;
  }

  getResetGeneration(): number {
    return this.resetGeneration;
  }

  wasLastTransitionJump(): boolean {
    return this.lastTransitionWasJump;
  }

  setDestroyedBridges(ids: ReadonlySet<number> | null): void {
    this.destroyedBridgeIds = ids;
  }

  /** Alias for `setDestroyedBridges` for consumers referring to collapsed bridge IDs. */
  setCollapsedBridgeIds(ids: ReadonlySet<number> | null): void {
    this.setDestroyedBridges(ids);
  }

  /** Inspect currently synced destroyed/collapsed bridge IDs. */
  getDestroyedBridges(): ReadonlySet<number> | null {
    return this.destroyedBridgeIds;
  }

  /** Set the cumulative scroll offset (`world.timeline.sectorStartScrollPxFx`) where tilemap row 0 begins. */
  setScrollOriginPx(originPx: number): void {
    const normalized = Number.isFinite(originPx) ? originPx : 0;
    if (this.scrollOriginPx === normalized) return;
    this.scrollOriginPx = normalized;
    this.lastTransitionWasJump = true;
    this.ledgerRevision += 1;
  }

  /** Active stage-local scroll origin (logical px) subtracted before indexing tilemap rows. */
  getScrollOriginPx(): number {
    return this.scrollOriginPx;
  }

  reset(sectorId?: BiomeSectorId | (string & {})): void {
    if (sectorId !== undefined) {
      this.sectorId = sectorId;
    }
    this.scrollOriginPx = 0;
    this.lastSegmentIndex = -1;
    this.lastScrollPx = -1;
    this.resetGeneration += 1;
    this.pendingResetJump = true;
    this.lastTransitionWasJump = true;
    this.destroyedBridgeIds = null;
    this.ledgerRevision += 1;
  }

  observeTimeline(sectorId: BiomeSectorId | (string & {}), segmentIndex: number, scrollPx: number): void {
    if (
      sectorId !== this.sectorId ||
      (this.lastScrollPx >= 0 && scrollPx < this.lastScrollPx - SCROLL_REWIND_TOLERANCE_PX)
    ) {
      this.reset(sectorId);
    }

    if (this.lastSegmentIndex === -1) {
      const fromReset = this.pendingResetJump;
      this.pendingResetJump = false;
      this.lastTransitionWasJump = fromReset || segmentIndex > 0;
      this.ledgerRevision += 1;
      this.lastSegmentIndex = segmentIndex;
      this.lastScrollPx = scrollPx;
      return;
    }

    const effectiveScrollPx = Math.max(this.lastScrollPx, scrollPx);

    if (segmentIndex > this.lastSegmentIndex) {
      this.lastTransitionWasJump = segmentIndex > this.lastSegmentIndex + 1;
      this.ledgerRevision += 1;
      this.lastSegmentIndex = segmentIndex;
    } else if (segmentIndex < this.lastSegmentIndex) {
      this.reset(sectorId);
      this.observeTimeline(sectorId, segmentIndex, scrollPx);
      return;
    }

    this.lastScrollPx = effectiveScrollPx;
  }

  /**
   * Read raw tile byte at `(tileRow, col)` with clean `[0, rows - 1]` and `[0, 19]` clamping.
   */
  rawTileAt(tileRow: number, col: number): number {
    if (this.rows <= 0) return 0;
    const r = !(tileRow >= 0) ? 0 : tileRow >= this.rows ? this.rows - 1 : tileRow;
    const c = !(col >= 0) ? 0 : col >= TILEMAP_COLS ? TILEMAP_COLS - 1 : col;
    const idx = r * TILEMAP_COLS + c;
    return idx < this.tiles.length ? (this.tiles[idx] ?? 0) : 0;
  }

  /**
   * Sample ground surface classification at a logical screen coordinate `(screenX, screenY)`
   * for the given accumulated `scrollPx` (logical px). Pure, deterministic, and safely clamped.
   */
  sampleSurface(screenX: number, screenY: number, scrollPx: number): SurfaceKind {
    const worldY = screenYToWorldY(screenY, scrollPx);
    return this.sampleSurfaceAtWorld(screenX, worldY);
  }

  /** Direct world-coordinate surface sampler (`x` logical `0..270`, `worldY` climbs upward from `scrollOriginPx`). */
  sampleSurfaceAtWorld(x: number, worldY: number): SurfaceKind {
    if (this.rows <= 0) return this.waterSurface;
    const localWorldY = worldY - this.scrollOriginPx;
    const rawRow = Math.floor(localWorldY / this.rowHeightPx);
    const tileRow = !(rawRow >= 0) ? 0 : rawRow >= this.rows ? this.rows - 1 : rawRow;
    const rawCol = Math.floor((x * TILEMAP_COLS) / PLAYFIELD_W);
    const col = !(rawCol >= 0) ? 0 : rawCol >= TILEMAP_COLS ? TILEMAP_COLS - 1 : rawCol;
    return semanticTileToSurface(decodeTileKind(this.rawTileAt(tileRow, col)), this.waterSurface);
  }

  findBridgeNear(): TerrainBridgeAnchor | null {
    return null;
  }

  queryBridgesInWorldYRange(
    _minWorldY: number,
    _maxWorldY: number,
    out: TerrainBridgeAnchor[],
  ): number {
    out.length = 0;
    return 0;
  }

  queryCanopiesNear(
    screenX: number,
    screenY: number,
    scrollPx: number,
    radiusPx: number,
    out: TerrainStamp[],
  ): number {
    out.length = 0;
    if (this.rows <= 0) return 0;
    const worldY = screenYToWorldY(screenY, scrollPx);
    const localWorldY = worldY - this.scrollOriginPx;
    const searchPad = Math.max(0, radiusPx) + MAX_FOREST_CANOPY_RADIUS;
    const minRow = Math.max(0, Math.floor((localWorldY - searchPad) / this.rowHeightPx));
    const maxRow = Math.min(this.rows - 1, Math.floor((localWorldY + searchPad) / this.rowHeightPx));
    if (minRow > maxRow) return 0;

    for (let row = minRow; row <= maxRow; row++) {
      const stamps = this.getForestCanopyRow(row);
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

  queryCanopiesInWorldYRange(minWorldY: number, maxWorldY: number, out: TerrainStamp[]): number {
    out.length = 0;
    if (this.rows <= 0) return 0;
    const localMinY = minWorldY - this.scrollOriginPx;
    const localMaxY = maxWorldY - this.scrollOriginPx;
    const minRow = Math.max(0, Math.floor((localMinY - MAX_FOREST_CANOPY_RADIUS) / this.rowHeightPx));
    const maxRow = Math.min(this.rows - 1, Math.floor((localMaxY + MAX_FOREST_CANOPY_RADIUS) / this.rowHeightPx));
    if (minRow > maxRow) return 0;

    for (let row = minRow; row <= maxRow; row++) {
      const stamps = this.getForestCanopyRow(row);
      for (let i = 0; i < stamps.length; i++) {
        const s = stamps[i]!;
        if (s.worldY + s.radius < minWorldY || s.worldY - s.radius > maxWorldY) continue;
        out.push(s);
      }
    }
    return out.length;
  }

  /**
   * Paint L0c_Terrace 2× pixel-art tilemap rows directly into `TerrainRibbon`'s toroidal RGBA strip
   * (or linear audit strip when `toroidal = false`). Zero per-row / per-pixel heap allocations!
   */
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
    // v0.8 probe (plan §6 step 0.4): Classic S6 paints its dunes from its own sunlit sand ramp (`base*`).
    const sandPal = theme.id === 'classic_dunes_maze' ? pal : null;
    const isCloudAbyss = this.waterSurface === 'cloud_abyss';
    const rows = this.rows;
    const tileH2x = this.tileH2x;
    const exact540 = width === RENDER_W;
    const originRow2x = Math.round(this.scrollOriginPx * RENDER_SCALE);

    for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
      const bufRow = toroidal
        ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight
        : maxWorldRow2x - worldRow2x;
      if (bufRow < 0 || bufRow >= bufferHeight) continue;

      const rowOffset = bufRow * width * 4;

      if (rows <= 0) {
        out.fill(0, rowOffset, rowOffset + width * 4);
        continue;
      }

      const localWorldRow2x = worldRow2x - originRow2x;
      const rawTileRow = Math.floor(localWorldRow2x / tileH2x);
      const tileRow = rawTileRow < 0 ? 0 : rawTileRow >= rows ? rows - 1 : rawTileRow;
      // Local Y measured from top (north = 0) down to bottom (south = tileH2x - 1) of the tile on screen
      const modY = ((localWorldRow2x % tileH2x) + tileH2x) % tileH2x;
      const localYTop = tileH2x - 1 - modY;
      const wy = (localWorldRow2x + 0.5) / RENDER_SCALE;

      const nRawRow = rawTileRow + 1;
      const sRawRow = rawTileRow - 1;
      const northRow = nRawRow < 0 ? 0 : nRawRow >= rows ? rows - 1 : nRawRow;
      const southRow = sRawRow < 0 ? 0 : sRawRow >= rows ? rows - 1 : sRawRow;
      const hasNorthRow = nRawRow >= 0 && nRawRow < rows;
      const hasSouthRow = sRawRow >= 0 && sRawRow < rows;

      let prevCol = -1;
      let kind: SemanticTileKind = 0;
      let flipH = false;
      let nKind: SemanticTileKind = 0;
      let sKind: SemanticTileKind = 0;
      let wKind: SemanticTileKind = 0;
      let eKind: SemanticTileKind = 0;
      let w2Kind: SemanticTileKind = 0;
      let e2Kind: SemanticTileKind = 0;
      let nWater = false;
      let sWater = false;
      let wWater = false;
      let eWater = false;
      let nwWater = false;
      let neWater = false;
      let swWater = false;
      let seWater = false;
      let nSolid = false;
      let sSolid = false;
      let wSolid = false;
      let eSolid = false;
      let nDeep = false;
      let sDeep = false;
      let wDeep = false;
      let eDeep = false;
      let nwDeep = false;
      let neDeep = false;
      let swDeep = false;
      let seDeep = false;
      let hasDeepEdge = false;
      let hasAnyWaterNeighbor = false;
      let bridgeHorizontal = false;
      let runwaySpanStartCol = 0;
      let runwaySpanWidth = 1;

      for (let px = 0; px < width; px++) {
        const idx = rowOffset + px * 4;
        let col: number;
        let localX: number;
        if (exact540) {
          col = (px / TILE_W_2X) | 0;
          localX = px - col * TILE_W_2X;
        } else {
          const scaled = (px * TILEMAP_COLS) / width;
          col = Math.max(0, Math.min(TILEMAP_COLS - 1, Math.floor(scaled)));
          localX = Math.max(0, Math.min(TILE_W_2X - 1, Math.floor((scaled - col) * TILE_W_2X)));
        }

        // Refresh tile metadata & neighbors ONCE per 27-px column span (zero redundant lookups!)
        if (col !== prevCol) {
          prevCol = col;
          const raw = this.rawTileAt(tileRow, col);
          kind = decodeTileKind(raw);
          flipH = (raw & TILE_FLIP_H_BIT) !== 0;

          nKind = hasNorthRow ? decodeTileKind(this.rawTileAt(northRow, col)) : kind;
          sKind = hasSouthRow ? decodeTileKind(this.rawTileAt(southRow, col)) : kind;
          wKind = col > 0 ? decodeTileKind(this.rawTileAt(tileRow, col - 1)) : kind;
          eKind = col + 1 < TILEMAP_COLS ? decodeTileKind(this.rawTileAt(tileRow, col + 1)) : kind;
          w2Kind = col > 1 ? decodeTileKind(this.rawTileAt(tileRow, col - 2)) : wKind;
          e2Kind = col + 2 < TILEMAP_COLS ? decodeTileKind(this.rawTileAt(tileRow, col + 2)) : eKind;

          nWater = isWaterTile(nKind);
          sWater = isWaterTile(sKind);
          wWater = isWaterTile(wKind);
          eWater = isWaterTile(eKind);

          const nwRawKind =
            hasNorthRow && col > 0 ? decodeTileKind(this.rawTileAt(northRow, col - 1)) : -1;
          const neRawKind =
            hasNorthRow && col + 1 < TILEMAP_COLS
              ? decodeTileKind(this.rawTileAt(northRow, col + 1))
              : -1;
          const swRawKind =
            hasSouthRow && col > 0 ? decodeTileKind(this.rawTileAt(southRow, col - 1)) : -1;
          const seRawKind =
            hasSouthRow && col + 1 < TILEMAP_COLS
              ? decodeTileKind(this.rawTileAt(southRow, col + 1))
              : -1;

          nwWater = nwRawKind >= 0 ? isWaterTile(nwRawKind as SemanticTileKind) : false;
          neWater = neRawKind >= 0 ? isWaterTile(neRawKind as SemanticTileKind) : false;
          swWater = swRawKind >= 0 ? isWaterTile(swRawKind as SemanticTileKind) : false;
          seWater = seRawKind >= 0 ? isWaterTile(seRawKind as SemanticTileKind) : false;

          hasAnyWaterNeighbor =
            nWater || sWater || wWater || eWater || nwWater || neWater || swWater || seWater;

          if (kind === 1) {
            nSolid = isSolidLandTile(nKind);
            sSolid = isSolidLandTile(sKind);
            wSolid = isSolidLandTile(wKind);
            eSolid = isSolidLandTile(eKind);
            nDeep = nKind === 0;
            sDeep = sKind === 0;
            wDeep = wKind === 0;
            eDeep = eKind === 0;
            nwDeep = nwRawKind === 0;
            neDeep = neRawKind === 0;
            swDeep = swRawKind === 0;
            seDeep = seRawKind === 0;
            hasDeepEdge = nDeep || sDeep || wDeep || eDeep || nwDeep || neDeep || swDeep || seDeep;
          } else if (kind === 7) {
            bridgeHorizontal = this.resolveBridgeHorizontal(tileRow, col, nKind, sKind, wKind, eKind);
          } else if (kind === 10) {
            let startC = col;
            while (startC > 0 && decodeTileKind(this.rawTileAt(tileRow, startC - 1)) === 10) startC--;
            let endC = col;
            while (endC + 1 < TILEMAP_COLS && decodeTileKind(this.rawTileAt(tileRow, endC + 1)) === 10) endC++;
            runwaySpanStartCol = startC;
            runwaySpanWidth = endC - startC + 1;
          }
        }

        // ── 0. `water_deep`: 100% transparent so L0a + L0b animated water shine through ──
        if (kind === 0) {
          out[idx] = 0;
          out[idx + 1] = 0;
          out[idx + 2] = 0;
          out[idx + 3] = 0;
          continue;
        }

        const lx = (px + 0.5) / RENDER_SCALE;
        const colLocalX = flipH ? (TILE_W_2X - 1 - localX) : localX;
        const spx = flipH ? (col * TILE_W_2X + colLocalX) : px;
        const slx = flipH ? ((spx + 0.5) / RENDER_SCALE) : lx;

        // ── 1. `water_shallow`: feathered coastal shoal / wispy cloud bank + crisp shore ripples ──
        if (kind === 1) {
          paintWaterShallowPixel(
            out,
            idx,
            premultiply,
            isCloudAbyss,
            spx,
            localWorldRow2x,
            slx,
            wy,
            localX,
            localYTop,
            tileH2x,
            nSolid,
            sSolid,
            wSolid,
            eSolid,
            nWater,
            sWater,
            wWater,
            eWater,
            nDeep,
            sDeep,
            wDeep,
            eDeep,
            nwDeep,
            neDeep,
            swDeep,
            seDeep,
            hasDeepEdge,
            pal,
          );
          continue;
        }

        // ── 7. `bridge`: riveted steel girder deck + cast water drop shadow ──
        if (kind === 7) {
          paintBridgePixel(
            out,
            idx,
            premultiply,
            spx,
            localWorldRow2x,
            localX,
            colLocalX,
            localYTop,
            tileH2x,
            bridgeHorizontal,
            nWater,
            sWater,
            wWater,
            eWater,
            nKind === 7,
            sKind === 7,
            flipH ? eKind === 7 : wKind === 7,
            flipH ? wKind === 7 : eKind === 7,
            pal,
          );
          continue;
        }

        // ── Auto-beveling shoreline embankments / harbor quays on solid tiles bordering water ──
        if (
          hasAnyWaterNeighbor &&
          paintShoreBevelPixel(
            out,
            idx,
            premultiply,
            kind,
            px,
            localWorldRow2x,
            lx,
            wy,
            localX,
            localYTop,
            tileH2x,
            nWater,
            sWater,
            wWater,
            eWater,
            nwWater,
            neWater,
            swWater,
            seWater,
            pal,
          )
        ) {
          continue;
        }

        // ── Interior 2× pixel-art tile dispatch (22 solid land kinds) ──
        let hex: number;
        switch (kind) {
          case 2:
            hex = sampleCoastSandHex(spx, localWorldRow2x, slx, wy, colLocalX, localYTop, pal);
            break;
          case 3:
            hex = sampleGrassHex(spx, localWorldRow2x, slx, wy, colLocalX, localYTop, pal, sunDir);
            break;
          case 4:
            hex = sampleForestFloorHex(
              spx,
              localWorldRow2x,
              slx,
              wy,
              colLocalX,
              localYTop,
              tileH2x,
              nKind === 4,
              sKind === 4,
              flipH ? eKind === 4 : wKind === 4,
              flipH ? wKind === 4 : eKind === 4,
              pal,
              sunDir,
            );
            break;
          case 5:
            hex = sampleRoadVHex(
              spx,
              localWorldRow2x,
              colLocalX,
              localYTop,
              tileH2x,
              flipH ? eKind === 6 : wKind === 6,
              flipH ? wKind === 6 : eKind === 6,
              flipH ? eKind === 5 : wKind === 5,
              flipH ? wKind === 5 : eKind === 5,
              pal,
            );
            break;
          case 6:
            hex = sampleRoadHHex(
              spx,
              localWorldRow2x,
              colLocalX,
              localYTop,
              tileH2x,
              nKind === 5,
              sKind === 5,
              nKind === 6,
              sKind === 6,
              pal,
            );
            break;
          case 8:
            hex = sampleCliffHex(spx, localWorldRow2x, slx, wy, colLocalX, localYTop, tileH2x, pal);
            break;
          case 9:
            hex = sampleTarmacHex(spx, localWorldRow2x, slx, wy, tileRow, col, colLocalX, localYTop, tileH2x);
            break;
          case 10:
            hex = sampleRunwayHex(
              spx,
              localWorldRow2x,
              slx,
              wy,
              tileRow,
              localX,
              colLocalX,
              localYTop,
              tileH2x,
              nKind === 10,
              sKind === 10,
              flipH ? eKind === 10 : wKind === 10,
              flipH ? wKind === 10 : eKind === 10,
              flipH ? e2Kind === 10 : w2Kind === 10,
              flipH ? w2Kind === 10 : e2Kind === 10,
              col - runwaySpanStartCol,
              runwaySpanWidth,
              pal,
            );
            break;
          case 11:
            hex = sampleCityBlockHex(spx, localWorldRow2x, tileRow, col, colLocalX, localYTop, tileH2x);
            break;
          case 12:
            hex = sampleDesertSandHex(spx, localWorldRow2x, lx, wy, colLocalX, localYTop, sandPal);
            break;
          case 13:
            hex = sampleIceSheetHex(spx, localWorldRow2x, slx, wy, colLocalX, localYTop);
            break;
          case 14:
            hex = sampleSteelDeckHex(spx, localWorldRow2x, tileRow, col, colLocalX, localYTop, tileH2x, pal);
            break;
          case 15:
            hex = sampleFoundryFloorHex(spx, localWorldRow2x, slx, wy, colLocalX, localYTop, tileH2x, pal);
            break;
          case 16:
            hex = sampleFortressWallHex(spx, localWorldRow2x, slx, wy, colLocalX, localYTop, tileH2x);
            break;
          case 17:
            hex = sampleHangarBlueHex(
              spx,
              localWorldRow2x,
              colLocalX,
              localYTop,
              tileH2x,
              nKind === 17,
              sKind === 17,
              flipH ? eKind === 17 : wKind === 17,
              flipH ? wKind === 17 : eKind === 17,
            );
            break;
          case 18:
            hex = sampleOverpassHex(spx, localWorldRow2x, colLocalX, localYTop, tileH2x);
            break;
          case 19:
            hex = sampleRockRubbleHex(
              spx,
              localWorldRow2x,
              slx,
              wy,
              tileRow,
              col,
              colLocalX,
              localYTop,
              tileH2x,
              pal,
              sunDir,
            );
            break;
          case 20:
            hex = sampleChasmHex(
              spx,
              localWorldRow2x,
              slx,
              wy,
              localX,
              colLocalX,
              localYTop,
              tileH2x,
              nKind === 20,
              sKind === 20,
              wKind === 20,
              eKind === 20,
              pal,
            );
            break;
          case 21:
            hex = sampleRailTrackHex(spx, localWorldRow2x, colLocalX, localYTop, pal);
            break;
          case 22:
            hex = sampleDirtHex(spx, localWorldRow2x, slx, wy, tileRow, col, colLocalX, localYTop, tileH2x);
            break;
          case 23:
            hex = sampleBunkerHex(spx, localWorldRow2x, colLocalX, localYTop, tileH2x, pal);
            break;
          case 24:
          default:
            hex = samplePipelineHex(spx, localWorldRow2x, colLocalX, localYTop, pal);
            break;
        }

        writePx(out, idx, hex, 255, premultiply);
      }
    }
  }

  /**
   * Determine whether a `BRIDGE (7)` span is oriented horizontally (E–W) or vertically (N–S)
   * by checking direct road approaches and scanning contiguous bridge endpoints (bounded, zero-GC).
   */
  private resolveBridgeHorizontal(
    tileRow: number,
    col: number,
    nKind: SemanticTileKind,
    sKind: SemanticTileKind,
    wKind: SemanticTileKind,
    eKind: SemanticTileKind,
  ): boolean {
    const directNSRoad = nKind === 5 || sKind === 5;
    const directWERoad = wKind === 6 || eKind === 6;
    if (directNSRoad && !directWERoad) return false;
    if (directWERoad && !directNSRoad) return true;

    let endN = -1;
    for (let r = tileRow + 1; r < this.rows && r <= tileRow + 16; r++) {
      const k = decodeTileKind(this.rawTileAt(r, col));
      if (k !== 7) {
        endN = k;
        break;
      }
    }
    let endS = -1;
    for (let r = tileRow - 1; r >= 0 && r >= tileRow - 16; r--) {
      const k = decodeTileKind(this.rawTileAt(r, col));
      if (k !== 7) {
        endS = k;
        break;
      }
    }
    let endW = -1;
    for (let c = col - 1; c >= 0 && c >= col - 16; c--) {
      const k = decodeTileKind(this.rawTileAt(tileRow, c));
      if (k !== 7) {
        endW = k;
        break;
      }
    }
    let endE = -1;
    for (let c = col + 1; c < TILEMAP_COLS && c <= col + 16; c++) {
      const k = decodeTileKind(this.rawTileAt(tileRow, c));
      if (k !== 7) {
        endE = k;
        break;
      }
    }

    const nsRoad = endN === 5 || endS === 5;
    const weRoad = endW === 6 || endE === 6;
    if (nsRoad && !weRoad) return false;
    if (weRoad && !nsRoad) return true;

    const nsLand = endN >= 2 && endS >= 2;
    const weLand = endW >= 2 && endE >= 2;
    const nsWater = endN === 0 || endN === 1 || endS === 0 || endS === 1;
    const weWater = endW === 0 || endW === 1 || endE === 0 || endE === 1;

    if (nsLand && weWater && !(weLand && nsWater)) return false;
    if (weLand && nsWater && !(nsLand && weWater)) return true;
    if (nsWater && !weWater) return true;
    if (weWater && !nsWater) return false;
    return false;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Deterministic zero-GC forest canopy row cache (`4 = forest` tiles)
  // ───────────────────────────────────────────────────────────────────────────

  private getForestCanopyRow(tileRow: number): readonly TerrainStamp[] {
    const slotIdx = ((tileRow % FOREST_CANOPY_CACHE_SIZE) + FOREST_CANOPY_CACHE_SIZE) % FOREST_CANOPY_CACHE_SIZE;
    const entry = this.canopyCache[slotIdx]!;
    if (entry.tileRow === tileRow && entry.scrollOriginPx === this.scrollOriginPx) return entry.stamps;

    entry.tileRow = tileRow;
    entry.scrollOriginPx = this.scrollOriginPx;
    entry.stamps.length = 0;

    if (tileRow < 0 || tileRow >= this.rows) return entry.stamps;

    const baseWorldY = (tileRow + 0.5) * this.rowHeightPx;
    for (let col = 0; col < TILEMAP_COLS; col++) {
      const raw = this.rawTileAt(tileRow, col);
      if (decodeTileKind(raw) !== 4) continue;

      const flipSign = (raw & TILE_FLIP_H_BIT) !== 0 ? -1 : 1;
      const jx = (ihash(col * 53 + 11, tileRow * 29 + 5) - 0.5) * 4.0 * flipSign;
      const jy = (ihash(col * 71 + 3, tileRow * 43 + 19) - 0.5) * 4.0;
      const jr = ihash(col * 97 + 23, tileRow * 61 + 2);

      const radius = Math.round(7 + jr * (MAX_FOREST_CANOPY_RADIUS - 7)); // 7..11 logical px
      const centerX = (col + 0.5) * TILE_W_LOGICAL;
      const x = Math.max(4, Math.min(PLAYFIELD_W - 4, Math.round(centerX + jx)));
      const worldY = Math.round(baseWorldY + jy) + this.scrollOriginPx;
      const id = tileRow * TILEMAP_COLS + col + 1;
      const variant: 0 | 1 = ihash(col * 19 + 41, tileRow * 37 + 9) > 0.5 ? 1 : 0;

      entry.stamps.push({ id, worldY, x, radius, variant, kind: 'canopy' });
    }

    return entry.stamps;
  }
}
