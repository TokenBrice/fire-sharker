/**
 * v0.8 stage tile terrain (plan §5.3): blitted from a registered stage kit's committed 16 × 16
 * tileset (`assets/tiles/<stage>/tileset.json`) and visual map (`assets/maps/<stage>.json`) made by
 * `tools/tilegen/stage/build.mjs`, instead of the per-pixel `sample*Hex` painters. Classic Stage 2 is the first kit.
 *
 * Gameplay queries (`sampleSurface`, …) are inherited unchanged from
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
import { FIRST_TILE_ROW, MAP_COLS, ORIGIN_Y, SPECIAL_BASE, TILE, resolveSea, rowSouthWorldY } from './geometry';
import type { StageLandmark, StageTileData, StageTileKit } from './registry';
import { CLASSIC_ARENAS, EXTRA_SEA_BANDS, SEA_ARENAS, type ArenaRow } from './arenas';
import type { ColorBlindMode } from '../../filters';
import { terrainPalette } from './visibility';

/** Shared runtime interface for Classic (`StageTileField`) and Core (`CoreStageTileField`) tile-blitted terrain (b1). */
export interface StageTileTerrain extends BiomeTerrainField {
  readonly isStageTileTerrain: true;
  readonly data: StageTileData;
  readonly kit: StageTileKit;
  readonly originLogicalPx: number;
  /** When present, scanlines at or above this world Y are entirely dry. */
  readonly dryFromY?: number;
  readonly displayPalette?: Uint32Array;
  /** Composed 272-byte logical row of palette/sea codes at stage-local worldY `wy`. */
  rowCodesAt(wy: number): Uint8Array;
  /**
   * Visible decorative landmarks in stage-local world coordinates overlapping `[minWy, maxWy]`. With `reuse`, `out`
   * may hold pooled entries that are only valid until the next query.
   */
  queryVisibleLandmarks(minWy: number, maxWy: number, out: StageLandmark[], reuse?: boolean): number;
}

export function isStageTileTerrain(field: BiomeTerrainField | null | undefined): field is StageTileTerrain {
  return Boolean(field && (field as Partial<StageTileTerrain>).isStageTileTerrain === true);
}

const ROW_W = MAP_COLS * TILE; // 272 composed px per row (1 px cropped each side)
const ROW_CACHE = 8;

/** Palette code of composed-row code `code` at composed column `px` and worldY `wy`, animation frame `frame`. */
export function stageCode(data: StageTileData, code: number, px: number, wy: number, frame: number): number {
  return code >= SPECIAL_BASE ? resolveSea(data.sea, code, px, wy, frame) : code;
}

/** Map row and local row (0 = north) of the logical pixel row at stage-local worldY `w`. */
export function stageRowAt(w: number, rows: number): { row: number; ly: number } {
  const wy = Math.floor(w) - ORIGIN_Y;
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

/** Rows a `TerraceBlitter` can draw: the composed codes plus the palette and sea patterns that colour them. */
type TerraceRowSource = Pick<StageTileTerrain, 'rowCodesAt' | 'data'> & { readonly displayPalette: Uint32Array };

/** Writes composed code rows into the terrace strip as crisp 2×2 blocks on whole logical px, sea at frame 0. */
export class TerraceBlitter {
  /** 32-bit view of the last strip buffer, kept so steady scrolling allocates nothing here. */
  private view: Uint32Array | null = null;

  blit(params: PaintTerraceRowsParams, source: TerraceRowSource, originPx: number): void {
    const { out, width, bufferHeight, minWorldRow2x, maxWorldRow2x, toroidal = false } = params;
    if (width !== RENDER_W) return;
    let u32 = this.view;
    if (!u32 || u32.buffer !== out.buffer || u32.byteOffset !== out.byteOffset || u32.byteLength !== out.byteLength) {
      u32 = this.view = new Uint32Array(out.buffer, out.byteOffset, out.length >> 2);
    }
    const pal = source.displayPalette;
    const sea = source.data.sea;
    for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
      const bufRow = toroidal ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight : maxWorldRow2x - worldRow2x;
      if (bufRow < 0 || bufRow >= bufferHeight) continue;
      const wy = Math.floor(worldRow2x / 2) - originPx;
      const line = source.rowCodesAt(wy);
      let dst = bufRow * width;
      for (let x = 1; x <= width >> 1; x++) {
        const code = line[x]!;
        const c = pal[code >= SPECIAL_BASE ? resolveSea(sea, code, x, wy, 0) : code]!;
        u32[dst++] = c;
        u32[dst++] = c;
      }
    }
  }
}

export class StageTileField extends AuthoredTileTerrainField implements StageTileTerrain {
  readonly isStageTileTerrain = true as const;
  readonly data: StageTileData;
  readonly kit: StageTileKit;
  private readonly rowKeys: Int32Array;
  readonly dryFromY: number;
  private readonly rowBufs: Uint8Array[] = [];
  private readonly blitter = new TerraceBlitter();
  private readonly arena: ArenaRow | undefined;
  private bossLeadIn = 0;
  private vision: ColorBlindMode = 'off';
  displayPalette: Uint32Array;

  constructor(sectorId: BiomeSectorId | (string & {}), tilemap: SectorTilemapDef, data: StageTileData, theme?: BiomeThemeDef) {
    super(sectorId, tilemap, theme);
    this.data = data;
    this.displayPalette = data.palette32;
    this.kit = data.kit;
    this.arena = CLASSIC_ARENAS[data.sectorId];
    const wet = SEA_ARENAS.has(data.sectorId);
    this.dryFromY = this.arena && !wet ? rowSouthWorldY(data.rows) : Infinity;
    this.rowKeys = new Int32Array(ROW_CACHE + (wet ? EXTRA_SEA_BANDS : 0)).fill(-1);
    for (let i = 0; i < this.rowKeys.length; i++) this.rowBufs.push(new Uint8Array(ROW_W * TILE));
  }

  override reset(sectorId?: BiomeSectorId | (string & {})): void {
    super.reset(sectorId);
    this.bossLeadIn = 0;
  }

  /** Stage-local scroll origin snapped to whole logical px (the strip moves in whole logical px). */
  get originLogicalPx(): number {
    return Math.round(this.getScrollOriginPx()) - this.bossLeadIn;
  }

  setVision(mode: ColorBlindMode): boolean {
    if (mode === this.vision) return false;
    this.vision = mode;
    const previous = this.displayPalette;
    this.displayPalette = terrainPalette(this.data.palette32, mode);
    return previous !== this.displayPalette;
  }

  /**
   * Direct boss entry skips the scroll_map. Supply the missing approach to
   * both visual layers, leaving the semantic terrain origin alone. During a
   * continuous run the same distance has already scrolled. The boss segment
   * advances exactly one logical pixel per unfrozen tick, including entry.
   */
  alignBossOrigin(inBoss: boolean, segmentTick: number, scrollPx: number, holdClear = false): boolean {
    if (holdClear) return false;
    const local = scrollPx - this.getScrollOriginPx();
    const next = inBoss ? Math.max(0, (this.data.rows - 1) * TILE + segmentTick - Math.round(local)) : 0;
    if (next === this.bossLeadIn) return false;
    this.bossLeadIn = next;
    return true;
  }

  /** Composed codes of map row `row` (272 × 16, north row first), from a small row cache. */
  composedRow(row: number): Uint8Array {
    const slot = row % this.rowKeys.length;
    const buf = this.rowBufs[slot]!;
    if (this.rowKeys[slot] !== row) {
      const last = this.data.rows - 1;
      composeStageRow(this.data, Math.min(row, last), buf);
      if (row > last && this.arena) {
        // Reuse the same tile bands as the approach. No new textures
        // or full-height buffers, even on the longest boss fight.
        const start = (row - this.data.rows) * TILE;
        for (let ly = 0; ly < TILE; ly++) {
          this.arena(buf.subarray(ly * ROW_W, (ly + 1) * ROW_W), start + TILE - 1 - ly);
        }
      }
      this.rowKeys[slot] = row;
    }
    return buf;
  }

  /** Composed 272-byte row slice at stage-local worldY `wy` (view into the row cache). */
  rowCodesAt(wy: number): Uint8Array {
    const { row, ly } = stageRowAt(wy, this.arena ? Infinity : this.data.rows);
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

  /** Painted forest is part of the tiles: no procedural canopy sprites on top. */
  override queryCanopiesInWorldYRange(_minWorldY: number, _maxWorldY: number, out: TerrainStamp[]): number {
    out.length = 0;
    return 0;
  }

  paintTerraceRows(params: PaintTerraceRowsParams): void {
    this.blitter.blit(params, this, this.originLogicalPx);
  }
}
