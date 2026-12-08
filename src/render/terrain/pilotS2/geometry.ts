/**
 * v0.8 Classic Stage 2 visual map geometry (plan §5.3, `?v8art=1`). Pure and import-free so `tools/tilegen/s2`
 * (plain Node, type stripping), the runtime and the tests share it.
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

/** Lattice materials, in no particular order (pairs are listed by the assembler). */
export const MAT = {
  DEEP: 0,
  SAND: 1,
  GRASS: 2,
  FOREST: 3,
  DIRT: 4,
  TARMAC: 5,
  CONCRETE: 6,
} as const;
export type Material = (typeof MAT)[keyof typeof MAT];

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
