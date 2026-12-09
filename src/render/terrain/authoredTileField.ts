/**
 * Fire Sharker — Semantic 2D Tilemap Terrain Field (`AuthoredTileTerrainField`).
 *
 * Pure headless spatial & semantic query truth (ZERO PixiJS, ZERO DOM).
 * Visual tile blitting is performed by `StageTileField` (subclass) from committed
 * stage tilesets & visual maps (`assets/tiles/<stage>/`, `assets/maps/<stage>.json`);
 * this base class retains all gameplay-facing semantic queries (`sampleSurface`,
 * `sampleSurfaceAtWorld`, `queryCanopiesNear`, `rawTileAt`, `waterCorridorBounds2x`,
 * scroll origin, and timeline observation).
 */
import { RENDER_SCALE, RENDER_W } from '@content/display';
import type { SectorTilemapDef, SemanticTileKind } from '@content/types';
import type { BiomeSectorId, BiomeThemeDef } from '../biomes';
import { PLAYFIELD_W } from '../palette';
import {
  SCROLL_REWIND_TOLERANCE_PX,
  ihash,
  screenYToWorldY,
  type BiomeTerrainField,
  type BridgeKind,
  type PaintTerraceRowsParams,
  type SurfaceKind,
  type TerrainBridgeAnchor,
  type TerrainStamp,
  type WaterCorridorBounds2x,
} from './types';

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

  waterCorridorBounds2x(): WaterCorridorBounds2x {
    return null;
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

  /** Read raw tile byte at `(tileRow, col)` with clean `[0, rows - 1]` and `[0, 19]` clamping. */
  rawTileAt(tileRow: number, col: number): number {
    if (this.rows <= 0) return 0;
    const r = !(tileRow >= 0) ? 0 : tileRow >= this.rows ? this.rows - 1 : tileRow;
    const c = !(col >= 0) ? 0 : col >= TILEMAP_COLS ? TILEMAP_COLS - 1 : col;
    const idx = r * TILEMAP_COLS + c;
    return idx < this.tiles.length ? (this.tiles[idx] ?? 0) : 0;
  }

  /** Sample ground surface classification at a logical screen coordinate `(screenX, screenY)` for `scrollPx`. */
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

  /** Overridden by `StageTileField` to blit committed stage tilesets. */
  paintTerraceRows(_params: PaintTerraceRowsParams): void {}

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

      const radius = Math.round(7 + jr * (MAX_FOREST_CANOPY_RADIUS - 7));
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
