/**
 * v0.8 Phase 1 pilot (plan §5.3): shared geometry of the Classic Stage 2 visual map.
 *
 * Pure and import-free so `tools/tilegen` (plain Node, type stripping) and the tests use the exact same
 * marching-squares masks as the committed tiles. The visual map is a lattice of material samples every
 * 8 logical px; each 8×8 cell is drawn from its 4 corner samples. Materials are layered by priority: the
 * lowest material in a cell fills it, each higher one is drawn through a mask of the corners at or above it.
 *
 * Coordinates: lattice point (i, j) sits at x = 8i − 1, worldY = 8j + 4 (worldY grows north, stage-local).
 * Cell (i, j) spans x ∈ [8i − 1, 8i + 7), worldY ∈ [8j + 4, 8j + 12); inside it, local (lx, ly) runs
 * east/south from its north-west corner. Semantic row r's centre (worldY 16r + 8) is mid-height of cell 2r.
 */

export const MAT = {
  DEEP: 0,
  SHALLOW: 1,
  SAND: 2,
  DIRT: 3,
  GRASS: 4,
  FOREST: 5,
  TARMAC: 6,
  CONCRETE: 7,
} as const;
export type Material = (typeof MAT)[keyof typeof MAT];
export const MATERIAL_COUNT = 8;

export const CELL = 8;
export const MAP_COLS = 34; // 272 px, 1 px cropped on each side of the 270 px field
export const LATTICE_COLS = MAP_COLS + 1;
export const ORIGIN_X = -1;
export const ORIGIN_Y = 4;
/** First cell row index (cell row −1 covers worldY [−4, 4)). */
export const FIRST_CELL_ROW = -1;

export function isWaterMaterial(m: number): boolean {
  return m <= MAT.SHALLOW;
}

/** Corner bits of a cell mask. */
export const TL = 1;
export const TR = 2;
export const BR = 4;
export const BL = 8;

const CX = [0, 8, 8, 0] as const;
const CY = [0, 0, 8, 8] as const;

function popcount4(mask: number): number {
  return (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1);
}

/**
 * Signed distance (px, > 0 inside) to the curved marching-squares shape of a 4-bit corner mask at local
 * point (px, py) ∈ [0, 8]². Single corners are quarter discs of radius 4, three corners the complement of
 * one, edge pairs a straight half-cell, diagonal pairs two separate discs. The boundary always crosses a
 * cell edge at its midpoint and at a right angle, so bands up to 4 px wide join seamlessly across cells.
 */
export function maskDist(mask: number, px: number, py: number): number {
  const n = popcount4(mask);
  if (n === 0) return -99;
  if (n === 4) return 99;
  if (n === 1 || n === 3) {
    const k = n === 1 ? mask : ~mask & 15;
    const c = k === TL ? 0 : k === TR ? 1 : k === BR ? 2 : 3;
    const r = Math.hypot(px - CX[c], py - CY[c]);
    return n === 1 ? 4 - r : r - 4;
  }
  if (mask === (TL | TR)) return 4 - py;
  if (mask === (BL | BR)) return py - 4;
  if (mask === (TL | BL)) return 4 - px;
  if (mask === (TR | BR)) return px - 4;
  // Diagonal pair: two separate quarter discs.
  const a = mask === (TL | BR) ? 0 : 1;
  const b = a + 2;
  return Math.max(4 - Math.hypot(px - CX[a], py - CY[a]), 4 - Math.hypot(px - CX[b]!, py - CY[b]!));
}

const TAU = Math.PI * 2;

/**
 * Edge raggedness per material (global px coords, x east, y south), period 16 = one metatile so each
 * transition case needs 4 phase variants. Coasts get a gentle wave, land-over-land edges a rougher one.
 */
export function edgeBump(m: number, gx: number, gy: number): number {
  if (m === MAT.FOREST) {
    return (
      1.1 * Math.sin((TAU * (gx + 0.5)) / 16 + 0.7) * Math.cos((TAU * (gy + 0.5)) / 16 - 0.4) +
      0.6 * Math.sin((TAU * (gx + gy + 1)) / 8 + 1.3)
    );
  }
  if (m === MAT.GRASS || m === MAT.DIRT) {
    return 0.6 * Math.sin((TAU * (gx - gy)) / 8 + 0.5) + 0.35 * Math.cos((TAU * (gx + 2 * gy)) / 16);
  }
  if (m === MAT.SHALLOW) return 0.8 * Math.sin((TAU * (gx + 2 * gy)) / 16);
  if (m === MAT.SAND) return 0.7 * Math.sin((TAU * (gx - gy)) / 16 + 0.9) + 0.4 * Math.sin((TAU * (gx + gy)) / 8);
  return 0;
}

/** Corner materials of a cell: [TL, TR, BR, BL]. `lat(i, j)` reads the lattice (clamped by the caller). */
export function cellCorners(lat: (i: number, j: number) => number, i: number, j: number): [number, number, number, number] {
  return [lat(i, j + 1), lat(i + 1, j + 1), lat(i + 1, j), lat(i, j)];
}

/** Mask of corners whose material is ≥ m. */
export function layerMask(corners: readonly number[], m: number): number {
  let mask = 0;
  for (let c = 0; c < 4; c++) if (corners[c]! >= m) mask |= 1 << c;
  return mask;
}

/** Ascending list of the distinct materials among the 4 corners. */
export function cellMaterials(corners: readonly number[]): number[] {
  const out: number[] = [];
  for (let c = 0; c < 4; c++) if (!out.includes(corners[c]!)) out.push(corners[c]!);
  return out.sort((a, b) => a - b);
}

/** Global px coordinates (x east, y south, both ≥ 0 and 16-periodic per metatile) of a cell's local pixel. */
export function globalPx(i: number, j: number, lx: number, ly: number, rows: number): [number, number] {
  return [i * CELL + lx, (rows - 1 - (j - FIRST_CELL_ROW)) * CELL + ly];
}

/** Effective signed distance of material m's layer at local pixel (lx, ly) of cell (i, j). */
export function layerDist(corners: readonly number[], m: number, i: number, j: number, lx: number, ly: number, rows: number): number {
  const d = maskDist(layerMask(corners, m), lx + 0.5, ly + 0.5);
  if (d <= -90 || d >= 90) return d;
  const [gx, gy] = globalPx(i, j, lx, ly, rows);
  return d + edgeBump(m, gx, gy);
}

/** Visible (top) material at local pixel (lx, ly) of cell (i, j). */
export function topMaterialAt(corners: readonly number[], i: number, j: number, lx: number, ly: number, rows: number): number {
  const mats = cellMaterials(corners);
  let top = mats[0]!;
  for (let k = 1; k < mats.length; k++) {
    if (layerDist(corners, mats[k]!, i, j, lx, ly, rows) >= 0) top = mats[k]!;
  }
  return top;
}

/** Cell (i, j) and local pixel containing logical point (x, worldY). */
export function locatePixel(x: number, worldY: number): { i: number; j: number; lx: number; ly: number } {
  const xi = Math.floor(x) - ORIGIN_X;
  const wy = Math.floor(worldY) - ORIGIN_Y;
  const i = Math.floor(xi / CELL);
  const j = Math.floor(wy / CELL);
  return { i, j, lx: xi - i * CELL, ly: CELL - 1 - (wy - j * CELL) };
}
