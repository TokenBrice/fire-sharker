/**
 * Fire Sharker v1.0 — Generalized Biome Terrain & Surface Query Contracts (WT1B).
 *
 * Pure data/types (zero PixiJS, zero DOM) shared across:
 *  - `src/render/terrain/sectorTerrainField.ts` (and Wave 3B/4B S2–S6 fields)
 *  - `src/render/terrain/terrainRibbon.ts`
 *  - `src/render/livingWorld.ts`, `src/render/vfx.ts`, `src/render/renderer.ts`
 */
import type { SectorTilemapDef, SemanticTileKind } from '@content/types';
import type { BiomeSectorId, BiomeThemeDef } from '../biomes';
import { PLAYFIELD_H } from '../palette';

export type { SectorTilemapDef, SemanticTileKind };

/** Deterministic bridge placement cadence along world-Y (logical px). */
export const BRIDGE_OFFSET_Y = 390;
export const BRIDGE_SPACING_Y = 420;
export const BRIDGE_SPAN_W = 38;
export const BRIDGE_SPAN_H = 24;

/** Sub-frame interpolation / jitter tolerance before treating a scroll decrease as a rewind (logical px). */
export const SCROLL_REWIND_TOLERANCE_PX = 8;

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Convert logical screen Y (`0` top .. `360` bottom) + `scrollPx` to invariant `worldY`. */
export function screenYToWorldY(screenY: number, scrollPx: number): number {
  return scrollPx + (PLAYFIELD_H - screenY);
}

/** Convert invariant `worldY` + `scrollPx` to logical screen Y (`0` top .. `360` bottom). */
export function worldYToScreenY(worldY: number, scrollPx: number): number {
  return scrollPx + PLAYFIELD_H - worldY;
}

export type SurfaceKind =
  | 'water'
  | 'slag'
  | 'sand'
  | 'ice'
  | 'deck'
  | 'cloud_abyss'
  | 'bridge'
  | 'forest'
  | 'rail'
  | 'road'
  | 'concrete'
  | 'turf';

export type BridgeKind = 'road' | 'rail' | 'sea_causeway' | 'slag_gantry' | 'ice_truss';

export type TerrainStampKind =
  | 'canopy'
  | 'rock'
  | 'island_palm'
  | 'ice_spire'
  | 'foundry_gantry'
  | 'foundry_vat'
  | 'desert_ruin'
  | 'deck_pylon'
  | 'aerial_arch';

export interface TerrainTransitionRecord {
  readonly segmentIndex: number;
  /** World-Y coordinate where the segment's terrain theme begins scrolling in (top of playfield on entry). */
  readonly transitionWorldY: number;
}

export interface TerrainBridgeAnchor {
  readonly id: number;
  /** World-Y center coordinate (logical px, monotonically increasing as sector scrolls). */
  readonly worldY: number;
  /** Logical X center across the gorge / sea channel / slag trough. */
  readonly centerX: number;
  /** Logical span width & height. */
  readonly spanW: number;
  readonly spanH: number;
  readonly kind: BridgeKind;
}

export interface TerrainStamp {
  readonly id: number;
  readonly worldY: number;
  readonly x: number;
  readonly radius: number;
  readonly variant: 0 | 1;
  readonly kind?: TerrainStampKind;
}

/** Backwards-compatible alias for Sector 1 pine canopy stamps. */
export type TerrainCanopyStamp = TerrainStamp;

/**
 * Horizontal 2× pixel bounds of the active L0a/L0b water/slag/abyss corridor, or `null`
 * when the backdrop spans the full `RENDER_W` playfield width.
 */
export type WaterCorridorBounds2x = { readonly minX2x: number; readonly maxX2x: number } | null;

export interface PaintTerraceRowsParams {
  readonly out: Uint8ClampedArray;
  readonly width: number;
  readonly bufferHeight: number;
  readonly minWorldRow2x: number;
  readonly maxWorldRow2x: number;
  readonly theme: BiomeThemeDef;
  /** Map worldRow2x toroidally into `[0, bufferHeight)`. Default `false` (linear top→bottom). */
  readonly toroidal?: boolean;
  /** Premultiply RGB by alpha for GPU upload. Default `false` (straight RGBA for audits). */
  readonly premultiply?: boolean;
}

/** Returns true for liquid/abyss surfaces where craters, husks, and napalm scorch decals must never appear. */
export function isNonSolidSurface(surface: SurfaceKind): boolean {
  return surface === 'water' || surface === 'slag' || surface === 'cloud_abyss';
}

export interface TerrainSurfaceSampler {
  /**
   * Sample ground surface classification at a logical screen coordinate `(screenX, screenY)`
   * for the given accumulated `scrollPx` (logical px). Pure & deterministic given the field's
   * observed segment-transition ledger.
   */
  sampleSurface(screenX: number, screenY: number, scrollPx: number): SurfaceKind;
  /** Query the active bridge anchor overlapping `(screenX, screenY, scrollPx)` within `padPx`, if any. */
  findBridgeNear(screenX: number, screenY: number, scrollPx: number, padPx?: number): TerrainBridgeAnchor | null;
  /** Return canopy/prop stamps within `radiusPx` of `(screenX, screenY)` at `scrollPx` (zero-GC out array). */
  queryCanopiesNear(screenX: number, screenY: number, scrollPx: number, radiusPx: number, out: TerrainStamp[]): number;
  /** Observe live sector/segment/scroll progression to record elastic-transit seam crossings without popping. */
  observeTimeline(sectorId: BiomeSectorId | (string & {}), segmentIndex: number, scrollPx: number): void;
  /** Reset transition ledger on sortie restart / sector switch. */
  reset(sectorId?: BiomeSectorId | (string & {})): void;
}

/**
 * Generalized per-sector terrain field contract implemented by Sector 1 (`Sector1TerrainField`)
 * and all future v1.0 sector fields (S2–S6) so `TerrainRibbon`, `LivingWorldSystem`, and
 * `PixiRenderer` operate 100% biome-agnostically.
 */
export interface BiomeTerrainField extends TerrainSurfaceSampler {
  readonly currentSectorId: BiomeSectorId | (string & {});
  /** Whether this sector spawns Sector 1's decorative east-shoulder freight train. */
  readonly hasDecorativeTrain: boolean;
  /** Bridge kinds used by this field (only active sector's bridge stamps are baked). */
  readonly supportedBridgeKinds?: readonly BridgeKind[];
  /** Active L0a/L0b water corridor horizontal bounds in 2× pixels, or `null` for full width. */
  waterCorridorBounds2x(): WaterCorridorBounds2x;
  /** Paint L0c terrace rows into `params.out`. */
  paintTerraceRows(params: PaintTerraceRowsParams): void;
  /** Paint L0a deep backdrop / riverbed into `out` (`RENDER_W × WATER_BUF_H` RGBA). */
  paintDeepBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply?: boolean): void;
  /** Paint L0b water / slag / cloud-sea backdrop into `out` (`RENDER_W × WATER_BUF_H` RGBA). */
  paintWaterBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply?: boolean): void;
  /** Monotonic counter bumped whenever the transition ledger changes or resets. */
  getLedgerRevision(): number;
  /** Monotonic counter bumped on every `reset()`. */
  getResetGeneration(): number;
  /** True if the most recent ledger change was a reset or non-contiguous jump. */
  wasLastTransitionJump(): boolean;
  /** Sync collapsed bridge IDs owned by `LivingWorldSystem`. */
  setDestroyedBridges(ids: ReadonlySet<number> | null): void;
  /** Collect all bridge anchors overlapping `[minWorldY, maxWorldY]` into zero-GC `out`. */
  queryBridgesInWorldYRange(minWorldY: number, maxWorldY: number, out: TerrainBridgeAnchor[]): number;
  /** Collect all canopy/prop stamps overlapping `[minWorldY, maxWorldY]` into zero-GC `out`. */
  queryCanopiesInWorldYRange(minWorldY: number, maxWorldY: number, out: TerrainStamp[]): number;
}
