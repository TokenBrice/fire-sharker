/**
 * v0.8 stage tile-kit map geometry (plan §5.3), shared by every registered stage (Classic Stage 2 first).
 * Pure and import-free so `tools/tilegen/stage` (plain Node, type stripping), the runtime and the tests share it.
 *
 * The map is a dual grid of 16 × 16 tiles: a lattice of material samples (vertices) every 16 logical px, and each
 * tile is the Wang corner tile for its 4 corner materials (at most two materials per tile; see the assembler).
 *
 * Coordinates: vertex (i, j) sits at x = 16i − 1, worldY = 16j + 8 (worldY grows north, stage-local), so every
 * semantic row centre (worldY 16r + 8) lies on vertex row r. Tile (i, j) spans x ∈ [16i − 1, 16i + 15),
 * worldY ∈ [16j + 8, 16j + 24); inside it local (lx, ly) run east/south from its north-west corner.
 * Map rows are stored south first: map row r holds tile row j = r − 1 (row 0 covers worldY [−8, 8)).
 */

export const TILE = 16;
export const MAP_COLS = 17; // 272 px, 1 px cropped on each side of the 270 px field
export const LATTICE_COLS = MAP_COLS + 1;
export const ORIGIN_X = -1;
export const ORIGIN_Y = 8;
/** Tile row j of map row 0. */
export const FIRST_TILE_ROW = -1;

/** Rows of the animated sea ring: the 360 px field plus 8 px of shake padding at each end. */
export const SEA_RING_ROWS = 376;
/** Initial glint undo entries of the sea ring (three 32-bit arrays; grows only on glint-dense seas). */
export const GLINT_UNDO_ENTRIES = 128;
/** Composed rows a Core field keeps: the full sea ring plus a margin, so a weave repaint composes nothing twice. */
export const CORE_LINE_CACHE = 384;

// Lattice material ids are per stage (`tools/tilegen/stage/configs/<stage>.mjs`); the runtime never reads them.

/** Wang corner bits (a set bit = the corner holds the pair's upper material). */
export const NW = 1;
export const NE = 2;
export const SW = 4;
export const SE = 8;

/** Map row, tile column and local pixel of logical point (x, worldY). */
export function locatePixel(x: number, worldY: number): { row: number; col: number; lx: number; ly: number } {
  const xi = Math.floor(x) - ORIGIN_X;
  const wy = Math.floor(worldY) - ORIGIN_Y;
  const col = Math.floor(xi / TILE);
  const j = Math.floor(wy / TILE);
  return { row: j - FIRST_TILE_ROW, col, lx: xi - col * TILE, ly: TILE - 1 - (wy - j * TILE) };
}

/** Stage-local worldY of the south edge of map row `row`. */
export function rowSouthWorldY(row: number): number {
  return (row + FIRST_TILE_ROW) * TILE + ORIGIN_Y;
}

// ── Sea codes (r1a) ─────────────────────────────────────────────────────────────────────────────────────────────────
// Tile codes >= SPECIAL_BASE are position-dependent sea codes: a 4-frame lookup table per code gives either a palette
// code or a pattern zone, and zones are world-space weave patterns (size × size, `variants` interchangeable blocks
// chosen per block by hash) so the sea never shows a tile grid and moves with the ground.

export const SPECIAL_BASE = 200;
/** Pattern zones and the special codes that reference them (code = SPECIAL_BASE + zone). */
export const SEA_ZONE = { DEEP: 0, DARK: 1, SHELF: 2, DEEP_SH: 3, SHELF_SH: 4, REEF: 5, FOAM_EDGE: 6, FOAM_FRINGE: 7 } as const;
export const SEA_ZONES = 8;
/** Foam reach codes FOAM + e (e = 0..FOAM_STEPS-1): e = 0 hugs the beach; the lap level decides which are foam. */
export const SEA_FOAM = SPECIAL_BASE + 10;
export const FOAM_STEPS = 7;
/** Quay lap line. */
export const SEA_LAP = SPECIAL_BASE + 20;
export const SPECIAL_COUNT = 21;
export const SEA_FRAMES = 4;

export interface SeaFx {
  readonly size: number;
  readonly variants: number;
  /** zone × variant × frame × size × size palette codes */
  readonly patterns: Uint8Array;
  /** SPECIAL_COUNT × 4: > 0 palette code, <= 0 pattern zone −v − 1 */
  readonly lut: Int16Array;
  /** glint ramp: [dim, mid, bright] palette codes */
  readonly glint: readonly number[];
  /** Glint world cell (px) and per-cell chance out of 256 (stage options; default 40 px, 42 = about 1 in 6). */
  readonly glintCell?: number;
  readonly glintChance?: number;
}

/** Block variant hash (any integers). */
export function seaVariant(bx: number, by: number): number {
  let h = (bx * 374761393 + by * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Palette code of sea code `code` at composed-row column `px` (x + 1) and stage-local worldY `wy`. */
export function resolveSea(fx: SeaFx, code: number, px: number, wy: number, frame: number): number {
  const v = fx.lut[(code - SPECIAL_BASE) * 4 + frame]!;
  if (v > 0) return v;
  const zone = -v - 1;
  const n = fx.size;
  const yd = -wy;
  const bx = Math.floor(px / n);
  const by = Math.floor(yd / n);
  const variant = seaVariant(bx, by) % fx.variants;
  return fx.patterns[(((zone * fx.variants + variant) * SEA_FRAMES + frame) * n + (yd - by * n)) * n + (px - bx * n)]!;
}

export const GLINT_CELL = 40;
export const GLINT_CHANCE = 42;
/** Glint shapes per twinkle stage (dx, dy, ramp index); stages 4..7 are dark. */
const GLINT_SHAPES: readonly (readonly (readonly [number, number, number])[])[] = [
  [[0, 0, 0]],
  [[0, 0, 1], [-1, 0, 0], [1, 0, 0]],
  [[0, 0, 2], [-1, 0, 1], [1, 0, 1], [0, -1, 0], [0, 1, 0]],
  [[0, 0, 1], [1, 0, 0]],
];

/**
 * Sparse sun glints over open water: at most one per `glintCell` px world cell (default 40 px, about 1 in 6 cells),
 * each on its own slow 8-step twinkle (4 lit stages). Calls `put(px, wy, paletteCode)`; the caller keeps only pixels
 * over open sea zones.
 */
export function forEachGlint(fx: SeaFx, pxMin: number, pxMax: number, wyMin: number, wyMax: number, step: number,
  put: (px: number, wy: number, code: number) => void): void {
  const cell = fx.glintCell ?? GLINT_CELL;
  const chance = fx.glintChance ?? GLINT_CHANCE;
  for (let cy = Math.floor(wyMin / cell) - 1; cy <= Math.floor(wyMax / cell) + 1; cy++) {
    for (let cx = Math.floor(pxMin / cell) - 1; cx <= Math.floor(pxMax / cell) + 1; cx++) {
      const h = seaVariant(cx * 7 + 3, cy * 13 + 5);
      if ((h & 255) >= chance) continue;
      const stage = (step + ((h >>> 8) & 7)) & 7;
      if (stage >= 4) continue;
      const gx = cx * cell + 4 + ((h >>> 11) % (cell - 8));
      const gy = cy * cell + 4 + ((h >>> 19) % (cell - 8));
      for (const [dx, dy, r] of GLINT_SHAPES[stage]!) put(gx + dx, gy - dy, fx.glint[r]!);
    }
  }
}
