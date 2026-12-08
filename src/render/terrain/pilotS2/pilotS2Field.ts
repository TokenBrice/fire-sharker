/**
 * v0.8 Classic Stage 2 terrain (plan §5.3, `?v8art=1` only): blitted from the committed 16 × 16 tileset
 * (`assets/tiles/classic_s2/tileset.json`) and visual map (`assets/maps/classic_s2.json`) made by
 * `tools/tilegen/s2/assemble.mjs`, instead of the per-pixel `sample*Hex` painters.
 *
 * Gameplay queries (`sampleSurface`, `queryCanopiesNear`, …) are inherited unchanged from
 * `AuthoredTileTerrainField`: the semantic grid stays the gameplay truth. Only `paintTerraceRows` changes.
 * Each map cell is one opaque palette-code tile; each logical pixel is written as a 2×2 block, so the art sits on
 * whole logical pixels. Animated sea/surf/quay tiles and landmarks are drawn by `PilotS2Overlay` above the strip.
 */
import { RENDER_W } from '@content/display';
import type { SectorTilemapDef } from '@content/types';
import tilesetJson from '../../../../assets/tiles/classic_s2/tileset.json';
import mapJson from '../../../../assets/maps/classic_s2.json';
import type { BiomeSectorId, BiomeThemeDef } from '../../biomes';
import { AuthoredTileTerrainField } from '../authoredTileField';
import type { PaintTerraceRowsParams, TerrainStamp } from '../types';
import { FIRST_TILE_ROW, MAP_COLS, ORIGIN_Y, TILE } from './geometry';

const ROW_W = MAP_COLS * TILE; // 272 composed px per row (1 px cropped each side)
const ROW_CACHE = 8;

function b64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface PilotLandmark {
  /** `v8_landmark_<type>`; the art is the pack sprite `v8p_lm_<type>`. */
  readonly id: string;
  /** Logical x of the sprite's left edge. */
  readonly x: number;
  /** Stage-local worldY of the sprite's top pixel row. */
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Decoded tileset + map, shared by every field instance (decoded once, ~70 KB). */
export interface PilotS2Data {
  readonly tiles: Uint8Array; // tileCount × 256 palette codes
  readonly tileCount: number;
  /** Opaque ABGR (little-endian RGBA) per palette code; code 0 unused. */
  readonly palette32: Uint32Array;
  readonly rows: number;
  /** Tile id per map cell, row-major, map row 0 = south. */
  readonly cells: Uint16Array;
  /** First of 4 animation frame tiles per tile id, or −1. */
  readonly animFirst: Int32Array;
  readonly landmarks: readonly PilotLandmark[];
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
  const animFirst = new Int32Array(tilesetJson.tileCount).fill(-1);
  for (let k = 0; k < tilesetJson.anim.length; k += 2) animFirst[tilesetJson.anim[k]!] = tilesetJson.anim[k + 1]!;
  const cs = b64(mapJson.cells);
  decoded = {
    tiles: b64(tilesetJson.tiles),
    tileCount: tilesetJson.tileCount,
    palette32,
    rows: mapJson.rows,
    cells: new Uint16Array(cs.buffer, 0, cs.length >> 1),
    animFirst,
    landmarks: mapJson.landmarks,
  };
  return decoded;
}

/** Bytes the decoded tileset would take as RGBA8: the plan §5.3 RAM budget metric (≤ 2 MB). */
export function pilotS2TilesetRgbaBytes(data: PilotS2Data = pilotS2Data()): number {
  return data.tileCount * TILE * TILE * 4;
}

/** Map row and local row (0 = north) of the logical pixel row at stage-local worldY `w`. */
export function pilotRowAt(w: number, rows: number): { row: number; ly: number } {
  const wy = w - ORIGIN_Y;
  const raw = Math.floor(wy / TILE) - FIRST_TILE_ROW;
  return { row: raw < 0 ? 0 : raw >= rows ? rows - 1 : raw, ly: TILE - 1 - (((wy % TILE) + TILE) % TILE) };
}

/** Compose one map row (17 tiles) into `out` (`272 × 16` palette codes, row-major, north row first). */
export function composePilotRow(data: PilotS2Data, row: number, out: Uint8Array): void {
  const { tiles, cells } = data;
  for (let i = 0; i < MAP_COLS; i++) {
    const t = cells[row * MAP_COLS + i]! * 256;
    const ox = i * TILE;
    for (let y = 0; y < TILE; y++) out.set(tiles.subarray(t + y * TILE, t + y * TILE + TILE), y * ROW_W + ox);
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
    for (let i = 0; i < ROW_CACHE; i++) this.rowBufs.push(new Uint8Array(ROW_W * TILE));
  }

  /** Stage-local scroll origin snapped to whole logical px (the strip moves in whole logical px). */
  get originLogicalPx(): number {
    return Math.round(this.getScrollOriginPx());
  }

  private composed(row: number): Uint8Array {
    const slot = row % ROW_CACHE;
    const buf = this.rowBufs[slot]!;
    if (this.rowKeys[slot] !== row) {
      composePilotRow(this.data, row, buf);
      this.rowKeys[slot] = row;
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
    const originL = this.originLogicalPx;
    for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
      const bufRow = toroidal ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight : maxWorldRow2x - worldRow2x;
      if (bufRow < 0 || bufRow >= bufferHeight) continue;
      const { row, ly } = pilotRowAt(Math.floor(worldRow2x / 2) - originL, this.data.rows);
      const line = this.composed(row);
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
