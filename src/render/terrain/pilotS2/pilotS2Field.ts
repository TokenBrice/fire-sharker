/**
 * v0.8 Phase 1 pilot (plan §5.3, `?v8art=1` only): Classic Stage 2 terrain blitted from the committed tileset
 * (`assets/tiles/pilot-g/classic_s2.json`) and visual map (`assets/maps/pilot/classic_s2.json`) made by
 * `tools/tilegen`, instead of the per-pixel `sample*Hex` painters.
 *
 * Gameplay queries (`sampleSurface`, `queryCanopiesNear`, …) are inherited unchanged from
 * `AuthoredTileTerrainField`: the semantic grid stays the gameplay truth. Only `paintTerraceRows` changes.
 * Each cell is composed from its layer stack (base motif tile, then transition tile + motif tile per higher
 * material) into palette indices, and each logical pixel is written as a 2×2 block, so the art sits on whole
 * logical pixels. Animated surf/glint tiles and landmarks are drawn by `PilotS2Overlay` above the strip.
 */
import { RENDER_W } from '@content/display';
import type { SectorTilemapDef } from '@content/types';
import tilesetJson from '../../../../assets/tiles/pilot-g/classic_s2.json';
import mapJson from '../../../../assets/maps/pilot/classic_s2.json';
import type { BiomeSectorId, BiomeThemeDef } from '../../biomes';
import { AuthoredTileTerrainField } from '../authoredTileField';
import type { PaintTerraceRowsParams, TerrainStamp } from '../types';
import { CELL, MAP_COLS } from './geometry';

export const PILOT_MOTIF_CODE = 254;
export const PILOT_SHADOW_CODE = 255;
const ROW_W = MAP_COLS * CELL; // 272 composed px per row (1 px cropped each side)
const ROW_CACHE = 16;

function b64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface PilotLandmark {
  readonly id: string;
  /** Logical x of the sprite's left edge. */
  readonly x: number;
  /** Stage-local worldY of the sprite's top pixel row. */
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Decoded tileset + map, shared by every field instance (decoded once, ~1/4 MB). */
export interface PilotS2Data {
  readonly tiles: Uint8Array; // tileCount × 64 palette codes
  readonly tileCount: number;
  /** Opaque ABGR (little-endian RGBA) per palette index; index 0 unused. */
  readonly palette32: Uint32Array;
  readonly shadowOf: Uint8Array;
  readonly shadowAlpha: number;
  readonly cellRows: number;
  readonly rowStart: Uint32Array;
  readonly cells: Uint16Array;
  /** [cellRow, col, firstTile, phase] quadruples sorted by cellRow. */
  readonly anim: Uint16Array;
  readonly landmarks: readonly PilotLandmark[];
  readonly landmarkPixels: Readonly<Record<string, Uint8Array>>;
  readonly sprites: readonly { readonly id: string; readonly w: number; readonly h: number }[];
}

let decoded: PilotS2Data | null = null;

export function pilotS2Data(): PilotS2Data {
  if (decoded) return decoded;
  const colors = tilesetJson.colors;
  const palette32 = new Uint32Array(colors.length + 1);
  for (let i = 0; i < colors.length; i++) {
    const v = parseInt(colors[i]!.slice(1, 7), 16);
    palette32[i + 1] = (0xff000000 | ((v & 0xff) << 16) | (v & 0xff00) | ((v >> 16) & 0xff)) >>> 0;
  }
  const landmarkPixels: Record<string, Uint8Array> = {};
  for (const [id, s] of Object.entries(tilesetJson.landmarkPixels)) landmarkPixels[id] = b64(s);
  const rs = b64(mapJson.rowStart);
  const cs = b64(mapJson.cells);
  const an = b64(mapJson.anim);
  decoded = {
    tiles: b64(tilesetJson.tiles),
    tileCount: tilesetJson.tileCount,
    palette32,
    shadowOf: Uint8Array.from(tilesetJson.shadowOf),
    shadowAlpha: tilesetJson.codes.shadowAlpha,
    cellRows: mapJson.cellRows,
    rowStart: new Uint32Array(rs.buffer, 0, rs.length >> 2),
    cells: new Uint16Array(cs.buffer, 0, cs.length >> 1),
    anim: new Uint16Array(an.buffer, 0, an.length >> 1),
    landmarks: mapJson.landmarks,
    landmarkPixels,
    sprites: tilesetJson.sprites,
  };
  return decoded;
}

/** Bytes held by the decoded tileset (palette codes) as RGBA8 would need them: the plan §5.3 RAM budget metric. */
export function pilotS2TilesetRgbaBytes(data: PilotS2Data = pilotS2Data()): number {
  return data.tileCount * CELL * CELL * 4;
}

/** Compose one cell row (34 cells) into `out` (`272 × 8` palette indices, row-major, north row first). */
export function composePilotRow(data: PilotS2Data, cellRow: number, out: Uint8Array): void {
  const { tiles, cells, shadowOf } = data;
  let p = data.rowStart[cellRow]!;
  for (let i = 0; i < MAP_COLS; i++) {
    const n = cells[p++]!;
    const ox = i * CELL;
    let t = cells[p++]! * 64;
    for (let q = 0; q < 64; q++) out[(q >> 3) * ROW_W + ox + (q & 7)] = tiles[t + q]!;
    for (let k = 1; k < n; k++) {
      const tr = cells[p++]! * 64;
      t = cells[p++]! * 64;
      for (let q = 0; q < 64; q++) {
        const c = tiles[tr + q]!;
        if (c === 0) continue;
        const at = (q >> 3) * ROW_W + ox + (q & 7);
        out[at] = c === PILOT_MOTIF_CODE ? tiles[t + q]! : c === PILOT_SHADOW_CODE ? shadowOf[out[at]!]! : c;
      }
    }
  }
}

export class PilotS2TileField extends AuthoredTileTerrainField {
  readonly data: PilotS2Data;
  private readonly rowKeys = new Int32Array(ROW_CACHE).fill(-1);
  private readonly rowBufs: Uint8Array[] = [];
  private u32Out: Uint32Array | null = null;

  constructor(sectorId: BiomeSectorId | (string & {}), tilemap: SectorTilemapDef, theme?: BiomeThemeDef) {
    super(sectorId, tilemap, theme);
    this.data = pilotS2Data();
    for (let i = 0; i < ROW_CACHE; i++) this.rowBufs.push(new Uint8Array(ROW_W * CELL));
  }

  /** Stage-local scroll origin snapped to whole logical px (the strip moves in whole logical px). */
  get originLogicalPx(): number {
    return Math.round(this.getScrollOriginPx());
  }

  private composed(cellRow: number): Uint8Array {
    const slot = cellRow % ROW_CACHE;
    const buf = this.rowBufs[slot]!;
    if (this.rowKeys[slot] !== cellRow) {
      composePilotRow(this.data, cellRow, buf);
      this.rowKeys[slot] = cellRow;
    }
    return buf;
  }

  /** Painted forest is part of the tiles: no procedural canopy sprites on top (charring queries still work). */
  override queryCanopiesInWorldYRange(_minWorldY: number, _maxWorldY: number, out: TerrainStamp[]): number {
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
    const lastRow = this.data.cellRows - 1;
    const originL = this.originLogicalPx;
    for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
      const bufRow = toroidal ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight : maxWorldRow2x - worldRow2x;
      if (bufRow < 0 || bufRow >= bufferHeight) continue;
      const w = Math.floor(worldRow2x / 2) - originL; // stage-local worldY of this logical pixel row
      const raw = Math.floor((w + 4) / CELL);
      const cellRow = raw < 0 ? 0 : raw > lastRow ? lastRow : raw;
      const ly = CELL - 1 - ((((w + 4) % CELL) + CELL) % CELL);
      const line = this.composed(cellRow);
      const src = ly * ROW_W + 1;
      let dst = bufRow * width;
      for (let x = 0; x < width >> 1; x++) {
        const c = pal[line[src + x]!]!;
        u32[dst++] = c;
        u32[dst++] = c;
      }
    }
  }
}
