import type { BiomeSectorId } from '../biomes';
import { PLAYFIELD_H } from '../palette';
import {
  BRIDGE_SPAN_H, BRIDGE_SPAN_W,
  SCROLL_REWIND_TOLERANCE_PX, screenYToWorldY,
  type BiomeTerrainField, type BridgeKind, type SurfaceKind, type TerrainBridgeAnchor,
  type TerrainStamp, type TerrainTransitionRecord,
} from './types';

type SectorId = BiomeSectorId | (string & {});
const opening = { segmentIndex: 0, transitionWorldY: 0 };

/**
 * Ledger shared by the four tile-only fields. Each transition begins at the
 * first incoming scanline. The stitcher rounds anchors to logical pixels too.
 * These sectors have Track L landmarks and no flammable canopy sprites.
 */
export abstract class ChunkTerrainField implements BiomeTerrainField {
  readonly hasDecorativeTrain = false;
  readonly supportedBridgeKinds: readonly BridgeKind[] = [];
  private readonly transitions: TerrainTransitionRecord[] = [];
  private revision = 0;
  private generation = 0;
  private jump = false;
  private scroll = -Infinity;
  private scrollOriginPx = 0;
  private hasExplicitScrollOrigin = false;
  private sectorId: SectorId;
  protected destroyed: ReadonlySet<number> | null = null;

  constructor(sectorId: SectorId) {
    this.sectorId = sectorId;
  }

  get currentSectorId(): SectorId { return this.sectorId; }
  getLedgerRevision(): number { return this.revision; }
  getResetGeneration(): number { return this.generation; }
  wasLastTransitionJump(): boolean { return this.jump; }
  getTransitions(): readonly TerrainTransitionRecord[] { return this.transitions; }
  waterCorridorBounds2x(): null { return null; }

  /** Set the cumulative scroll offset (`world.timeline.sectorStartScrollPxFx`) where segment 0 begins. */
  setScrollOriginPx(originPx: number): boolean {
    const normalized = Number.isFinite(originPx) ? originPx : 0;
    const rounded = Math.round(normalized);
    const sameOrigin = this.hasExplicitScrollOrigin && this.scrollOriginPx === normalized;
    this.scrollOriginPx = normalized;
    this.hasExplicitScrollOrigin = true;
    const first = this.transitions[0];
    if (first && first.segmentIndex === 0 && first.transitionWorldY !== rounded) {
      this.transitions[0] = { segmentIndex: 0, transitionWorldY: rounded };
      this.jump = true;
      this.revision++;
      return true;
    }
    if (!sameOrigin) {
      this.jump = true;
      this.revision++;
    }
    return !sameOrigin;
  }

  /** Active sector-start scroll origin (logical px) used to anchor segment 0 in campaign play. */
  getScrollOriginPx(): number {
    return this.scrollOriginPx;
  }

  reset(sectorId: SectorId = this.sectorId): void {
    this.sectorId = sectorId;
    this.transitions.length = 0;
    this.scroll = -Infinity;
    this.scrollOriginPx = 0;
    this.hasExplicitScrollOrigin = false;
    this.jump = true;
    this.destroyed = null;
    this.generation++;
    this.revision++;
  }

  observeTimeline(sectorId: SectorId, segmentIndex: number, scrollPx: number): void {
    const last = this.transitions.at(-1);
    if (sectorId !== this.sectorId || scrollPx < this.scroll - SCROLL_REWIND_TOLERANCE_PX ||
        (last && segmentIndex < last.segmentIndex)) {
      this.reset(sectorId);
    }
    this.scroll = Math.max(this.scroll, scrollPx);
    const previous = this.transitions.at(-1);
    if (previous?.segmentIndex === segmentIndex) return;

    // Practice and skips seed the requested body in view, without recording
    // fictitious set pieces for any skipped segments.
    const contiguous = previous && segmentIndex === previous.segmentIndex + 1;
    this.jump = !contiguous && (segmentIndex !== 0 || this.generation > 0);
    const y = contiguous
      ? this.scroll + PLAYFIELD_H
      : segmentIndex === 0
        ? (this.hasExplicitScrollOrigin ? this.scrollOriginPx : this.scroll)
        : this.scroll;
    this.transitions.push({ segmentIndex, transitionWorldY: Math.round(y) });
    this.revision++;
  }

  protected transitionAt(worldY: number): TerrainTransitionRecord {
    for (let i = this.transitions.length - 1; i >= 0; i--) {
      const tr = this.transitions[i]!;
      if (worldY >= tr.transitionWorldY) return tr;
    }
    return this.transitions[0] ?? opening;
  }

  abstract sampleSurfaceAtWorld(x: number, worldY: number): SurfaceKind;

  sampleSurface(x: number, y: number, scrollPx: number): SurfaceKind {
    return this.sampleSurfaceAtWorld(x, screenYToWorldY(y, scrollPx));
  }

  setDestroyedBridges(ids: ReadonlySet<number> | null): void { this.destroyed = ids; }

  findBridgeNear(_x: number, _y: number, _scrollPx: number, _padPx = 0): TerrainBridgeAnchor | null {
    return null;
  }

  queryBridgesInWorldYRange(_min: number, _max: number, out: TerrainBridgeAnchor[]): number {
    out.length = 0;
    return 0;
  }

  queryCanopiesInWorldYRange(_min: number, _max: number, out: TerrainStamp[]): number {
    out.length = 0;
    return 0;
  }

  queryCanopiesNear(_x: number, _y: number, _scrollPx: number, _radius: number, out: TerrainStamp[]): number {
    out.length = 0;
    return 0;
  }
}

export const S7_SLAG_LEFT_MAX_X = 38;
export const S7_SLAG_RIGHT_MIN_X = 232;
/** World-Y gantry cadence aligned to the 48-row (768 px = 2×384 px) world-anchored volcanic chunks. */
export const S7_GANTRY_OFFSET_Y = 192;
export const S7_GANTRY_SPACING_Y = 384;

const gantry = (slot: number): TerrainBridgeAnchor => ({
  id: slot + 1,
  worldY: S7_GANTRY_OFFSET_Y + slot * S7_GANTRY_SPACING_Y,
  centerX: slot % 2 === 0 ? 19 : 251,
  spanW: BRIDGE_SPAN_W,
  spanH: BRIDGE_SPAN_H,
  kind: 'slag_gantry',
});

export class Sector7VolcanoField extends ChunkTerrainField implements BiomeTerrainField {
  override readonly supportedBridgeKinds = ['slag_gantry'] as const;

  constructor(sectorId: BiomeSectorId | (string & {}) = 'sec_7_volcanic_caldera') {
    super(sectorId);
  }

  // Tile truth is the unbroken magma underneath the separately drawn gantries.
  // Segment 7 (boss pressure vault) spans full width so Caldera Behemoth treads always sit over solid rock/deck.
  sampleSurfaceAtWorld(x: number, worldY: number): SurfaceKind {
    const seg = this.transitionAt(worldY).segmentIndex;
    if (seg >= 7) return 'deck';
    if (x <= S7_SLAG_LEFT_MAX_X || x >= S7_SLAG_RIGHT_MIN_X) return 'slag';
    return seg < 5 ? 'concrete' : 'deck';
  }

  override sampleSurface(x: number, y: number, scrollPx: number): SurfaceKind {
    const surface = super.sampleSurface(x, y, scrollPx);
    if (surface !== 'slag') return surface;
    const bridge = this.findBridgeNear(x, y, scrollPx);
    if (!bridge || (this.destroyed?.has(bridge.id) && Math.abs(x - bridge.centerX) < 0.23 * bridge.spanW)) {
      return 'slag';
    }
    return 'bridge';
  }

  override findBridgeNear(x: number, y: number, scrollPx: number, pad = 0): TerrainBridgeAnchor | null {
    const wy = screenYToWorldY(y, scrollPx);
    if (this.transitionAt(wy).segmentIndex >= 7) return null;
    const slot = Math.round((wy - S7_GANTRY_OFFSET_Y) / S7_GANTRY_SPACING_Y);
    if (slot < 0 || Math.abs(wy - S7_GANTRY_OFFSET_Y - slot * S7_GANTRY_SPACING_Y) > BRIDGE_SPAN_H / 2 + pad) return null;
    const b = gantry(slot);
    if (this.transitionAt(b.worldY).segmentIndex >= 7) return null;
    return Math.abs(x - b.centerX) <= b.spanW / 2 + pad ? b : null;
  }

  override queryBridgesInWorldYRange(min: number, max: number, out: TerrainBridgeAnchor[]): number {
    out.length = 0;
    const start = Math.max(0, Math.ceil((min - BRIDGE_SPAN_H / 2 - S7_GANTRY_OFFSET_Y) / S7_GANTRY_SPACING_Y));
    const end = Math.floor((max + BRIDGE_SPAN_H / 2 - S7_GANTRY_OFFSET_Y) / S7_GANTRY_SPACING_Y);
    for (let i = start; i <= end; i++) {
      const b = gantry(i);
      if (this.transitionAt(b.worldY).segmentIndex >= 7) continue;
      out.push(b);
    }
    return out.length;
  }
}
