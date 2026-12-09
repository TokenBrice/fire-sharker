/**
 * v0.8 stage tile terrain (plan §5.3, `?v8art=1` only): blitted from a registered stage kit's committed 16 × 16
 * tileset (`assets/tiles/<stage>/tileset.json`) and visual map (`assets/maps/<stage>.json`) made by
 * `tools/tilegen/stage/build.mjs`, instead of the per-pixel `sample*Hex` painters. Classic Stage 2 is the first kit.
 *
 * Gameplay queries (`sampleSurface`, `queryCanopiesNear`, …) are inherited unchanged from
 * `AuthoredTileTerrainField`: the semantic grid stays the gameplay truth. Only `paintTerraceRows` changes.
 * Each map cell is one opaque code tile; each logical pixel is written as a 2×2 block, so the art sits on whole
 * logical pixels. Sea codes (>= SPECIAL_BASE) resolve per pixel against world-space weave patterns (`resolveSea`);
 * the strip shows them at frame 0 and `StageTileOverlay` repaints the water above it for the animation and glints.
 */
import { RENDER_W } from '@content/display';
import type { SectorTilemapDef } from '@content/types';
import type { BiomeSectorId, BiomeThemeDef } from '../../biomes';
import { AuthoredTileTerrainField } from '../authoredTileField';
import type { BiomeTerrainField, PaintTerraceRowsParams, TerrainStamp } from '../types';
import { FIRST_TILE_ROW, MAP_COLS, ORIGIN_Y, SPECIAL_BASE, TILE, resolveSea } from './geometry';
import type { StageLandmark, StageTileData, StageTileKit } from './registry';

/** Shared runtime interface for Classic (`StageTileField`) and Core (`CoreStageTileField`) tile-blitted terrain (b1). */
export interface StageTileTerrain extends BiomeTerrainField {
  readonly isStageTileTerrain: true;
  readonly data: StageTileData;
  readonly kit: StageTileKit;
  readonly originLogicalPx: number;
  /** Composed 272-byte logical row of palette/sea codes at stage-local worldY `wy`. */
  rowCodesAt(wy: number): Uint8Array;
  /** Visible decorative landmarks in stage-local world coordinates overlapping `[minWy, maxWy]`. */
  queryVisibleLandmarks(minWy: number, maxWy: number, out: StageLandmark[]): number;
}

export function isStageTileTerrain(field: BiomeTerrainField | null | undefined): field is StageTileTerrain {
  return Boolean(field && (field as Partial<StageTileTerrain>).isStageTileTerrain === true);
}

const ROW_W = MAP_COLS * TILE; // 272 composed px per row (1 px cropped each side)
const ROW_CACHE = 8;

/** Stage-local worldY of local row `ly` (0 = north) of map row `row`. */
export function stageWorldY(row: number, ly: number): number {
  return (row + FIRST_TILE_ROW) * TILE + ORIGIN_Y + TILE - 1 - ly;
}

/** Palette code of composed-row code `code` at composed column `px` and worldY `wy`, animation frame `frame`. */
export function stageCode(data: StageTileData, code: number, px: number, wy: number, frame: number): number {
  return code >= SPECIAL_BASE ? resolveSea(data.sea, code, px, wy, frame) : code;
}

/** Map row and local row (0 = north) of the logical pixel row at stage-local worldY `w`. */
export function stageRowAt(w: number, rows: number): { row: number; ly: number } {
  const wy = w - ORIGIN_Y;
  const raw = Math.floor(wy / TILE) - FIRST_TILE_ROW;
  return { row: raw < 0 ? 0 : raw >= rows ? rows - 1 : raw, ly: TILE - 1 - (((wy % TILE) + TILE) % TILE) };
}

/** Compose one map row (17 tiles) into `out` (`272 × 16` palette codes, row-major, north row first). */
export function composeStageRow(data: StageTileData, row: number, out: Uint8Array): void {
  const { tiles, cells } = data;
  for (let i = 0; i < MAP_COLS; i++) {
    const t = cells[row * MAP_COLS + i]! * 256;
    const ox = i * TILE;
    for (let y = 0; y < TILE; y++) out.set(tiles.subarray(t + y * TILE, t + y * TILE + TILE), y * ROW_W + ox);
  }
}

export class StageTileField extends AuthoredTileTerrainField implements StageTileTerrain {
  readonly isStageTileTerrain = true as const;
  readonly data: StageTileData;
  readonly kit: StageTileKit;
  private readonly rowKeys = new Int32Array(ROW_CACHE).fill(-1);
  private readonly rowBufs: Uint8Array[] = [];
  private u32Out: Uint32Array | null = null;

  constructor(sectorId: BiomeSectorId | (string & {}), tilemap: SectorTilemapDef, data: StageTileData, theme?: BiomeThemeDef) {
    super(sectorId, tilemap, theme);
    this.data = data;
    this.kit = data.kit;
    for (let i = 0; i < ROW_CACHE; i++) this.rowBufs.push(new Uint8Array(ROW_W * TILE));
  }

  /** Stage-local scroll origin snapped to whole logical px (the strip moves in whole logical px). */
  get originLogicalPx(): number {
    return Math.round(this.getScrollOriginPx());
  }

  /** Composed codes of map row `row` (272 × 16, north row first), from a small row cache. */
  composedRow(row: number): Uint8Array {
    const slot = row % ROW_CACHE;
    const buf = this.rowBufs[slot]!;
    if (this.rowKeys[slot] !== row) {
      composeStageRow(this.data, row, buf);
      this.rowKeys[slot] = row;
    }
    return buf;
  }

  /** Composed 272-byte row slice at stage-local worldY `wy` (view into the row cache). */
  rowCodesAt(wy: number): Uint8Array {
    const { row, ly } = stageRowAt(wy, this.data.rows);
    const buf = this.composedRow(row);
    return buf.subarray(ly * ROW_W, (ly + 1) * ROW_W);
  }

  /** Visible decorative landmarks overlapping `[minWy, maxWy]`. */
  queryVisibleLandmarks(minWy: number, maxWy: number, out: StageLandmark[]): number {
    out.length = 0;
    const lms = this.data.landmarks;
    for (let i = 0; i < lms.length; i++) {
      const l = lms[i]!;
      if (l.y < minWy || l.y - l.h > maxWy) continue;
      out.push(l);
    }
    return out.length;
  }

  /** Painted forest is part of the tiles: no procedural canopy sprites on top (charring queries still work). */
  override queryCanopiesInWorldYRange(minWorldY: number, maxWorldY: number, out: TerrainStamp[]): number {
    if (this.kit.options.legacyCanopySprites) return super.queryCanopiesInWorldYRange(minWorldY, maxWorldY, out);
    out.length = 0;
    return 0;
  }

  override paintTerraceRows(params: PaintTerraceRowsParams): void {
    const { out, width, bufferHeight, minWorldRow2x, maxWorldRow2x, toroidal = false } = params;
    if (width !== RENDER_W) {
      super.paintTerraceRows(params);
      return;
    }
    if (!this.u32Out || this.u32Out.buffer !== out.buffer || this.u32Out.byteOffset !== out.byteOffset) {
      this.u32Out = new Uint32Array(out.buffer, out.byteOffset, out.length >> 2);
    }
    const u32 = this.u32Out;
    const pal = this.data.palette32;
    const originL = this.originLogicalPx;
    for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
      const bufRow = toroidal ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight : maxWorldRow2x - worldRow2x;
      if (bufRow < 0 || bufRow >= bufferHeight) continue;
      const { row, ly } = stageRowAt(Math.floor(worldRow2x / 2) - originL, this.data.rows);
      const line = this.composedRow(row);
      const src = ly * ROW_W + 1;
      const wy = stageWorldY(row, ly);
      const data = this.data;
      let dst = bufRow * width;
      for (let x = 0; x < width >> 1; x++) {
        const code = line[src + x]!;
        const c = pal[code >= SPECIAL_BASE ? resolveSea(data.sea, code, x + 1, wy, 0) : code]!;
        u32[dst++] = c;
        u32[dst++] = c;
      }
    }
  }
}
