/**
 * Fire Sharker v0.3 — Frozen terrain & surface query contracts (Wave 0).
 *
 * Pure data/types (zero PixiJS, zero DOM) shared between:
 *  - WT1A (`src/render/renderer.ts`)
 *  - WT1B (`src/render/terrain/sectorTerrainField.ts`, `terrainRibbon.ts`)
 *  - WT1C (`src/render/livingWorld.ts`, `src/render/vfx.ts`)
 */
import type { SectorId } from '@content/types';

export type SurfaceKind = 'water' | 'bridge' | 'forest' | 'rail' | 'road' | 'concrete' | 'turf';

export interface TerrainTransitionRecord {
  readonly segmentIndex: number;
  /** World-Y coordinate where the segment's terrain theme begins scrolling in (top of playfield on entry). */
  readonly transitionWorldY: number;
}

export interface TerrainBridgeAnchor {
  readonly id: number;
  /** World-Y center coordinate (logical px, monotonically increasing as sector scrolls). */
  readonly worldY: number;
  /** Logical X center across the gorge. */
  readonly centerX: number;
  /** Logical span width & height. */
  readonly spanW: number;
  readonly spanH: number;
  readonly kind: 'road' | 'rail';
}

export interface TerrainCanopyStamp {
  readonly id: number;
  readonly worldY: number;
  readonly x: number;
  readonly radius: number;
  readonly variant: 0 | 1;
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
  /** Return canopy stamps within `radiusPx` of `(screenX, screenY)` at `scrollPx` (zero-GC out array). */
  queryCanopiesNear(screenX: number, screenY: number, scrollPx: number, radiusPx: number, out: TerrainCanopyStamp[]): number;
  /** Observe live sector/segment/scroll progression to record elastic-transit seam crossings without popping. */
  observeTimeline(sectorId: SectorId, segmentIndex: number, scrollPx: number): void;
  /** Reset transition ledger on sortie restart / sector switch. */
  reset(sectorId?: SectorId): void;
}
