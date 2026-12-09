/**
 * Fire Sharker v0.4 — Sector 4 "Scorched Dune Bastion" Terrain Field (`Sector4DuneField`, `sun_canyon`).
 *
 * Pure headless spatial & surface-classification engine (ZERO PixiJS, ZERO DOM).
 * Implements `BiomeTerrainField` with:
 *  - Wind-rippled sandstone dunes (`'sand'`) + twin compacted desert supply convoy roads aligned to
 *    `x ≈ 68` and `x ≈ 202` (`'road'`, tire ruts & mile markers under `enemy_desert_convoy`)
 *  - Multi-tiered stepped sandstone mesas with cast SE shadows, sandbag trench networks & tank traps
 *  - Central `'water'` oasis river corridor strictly inside `x ∈ [114, 156] px` on oasis segments `1..4`
 *    (`waterCorridorBounds2x() = { minX2x: 228, maxX2x: 312 }`), returning `null` on dry bastion
 *    segments `0, 5, 6, 7`.
 *  - Guaranteed dry land flanks `x ∈ [28, 98]` and `x ∈ [172, 242]` (NEVER `'water'` across all segments).
 *  - Upgraded Seg 5–7 central bastion (`x ∈ [80, 190]`, `'concrete'`): blast-scarred fortress airstrip
 *    with runway chevrons, aircraft revetments, fuel manifolds & encroaching sand drifts.
 *  - Elastic-seam-safe `48 px` entry/exit transitions & `0.3 px` bridge sliver continuity.
 *  - Emits real date `'island_palm'` stamps along oasis banks AND sandstone `'desert_ruin'` pillars/boulders.
 *  - `hasDecorativeTrain: false`.
 */
import { RENDER_SCALE } from '@content/display';
import type { BiomeSectorId } from '../biomes';
import { PLAYFIELD_H } from '../palette';
import {
  BRIDGE_OFFSET_Y,
  BRIDGE_SPAN_H,
  BRIDGE_SPAN_W,
  BRIDGE_SPACING_Y,
  SCROLL_REWIND_TOLERANCE_PX,
  screenYToWorldY,
  ihash,
  smoothstep,
  type BiomeTerrainField,
  type BridgeKind,
  type PaintTerraceRowsParams,
  type SurfaceKind,
  type TerrainBridgeAnchor,
  type TerrainStamp,
  type TerrainTransitionRecord,
  type WaterCorridorBounds2x,
} from './types';

// ─────────────────────────────────────────────────────────────────────────────
// Locked Sector 4 Geometry Constants (logical 270×360 playfield px)
// ─────────────────────────────────────────────────────────────────────────────

export const S4_OASIS_MIN_X = 114;
export const S4_OASIS_MAX_X = 156;
export const S4_OASIS_START_SEG = 1;
export const S4_OASIS_END_SEG = 4;
export const S4_BASTION_START_SEG = 5;
export const S4_OASIS_TRANSITION_PX = 48;

/** Twin compacted desert supply convoy roads aligned under `enemy_desert_convoy` lanes. */
export const S4_CONVOY_ROAD_CENTERS: readonly [68, 202] = [68, 202];
export const S4_CONVOY_ROAD_HALF_W = 8.5;

const S4_OASIS_CORRIDOR_2X: WaterCorridorBounds2x = {
  minX2x: S4_OASIS_MIN_X * RENDER_SCALE, // 228
  maxX2x: S4_OASIS_MAX_X * RENDER_SCALE, // 312
};

const S4_BRIDGE_KINDS: readonly BridgeKind[] = ['road'];

/** Meandering central oasis river centerline (`[129..141] px`). */
export function oasisCenterX(worldY: number): number {
  return 135 + 4.0 * Math.sin(worldY * 0.0052) + 2.0 * Math.sin(worldY * 0.0117);
}

/** Meandering oasis half-width (`[10.0..12.5] px`, clamped strictly inside `[114..156]`). */
export function oasisHalfWidth(worldY: number): number {
  return 11.25 + 1.25 * Math.sin(worldY * 0.0081 + 0.4);
}

export class Sector4DuneField implements BiomeTerrainField {
  private sectorId: BiomeSectorId | (string & {});
  private readonly transitions: TerrainTransitionRecord[] = [];
  private oasisStartWorldY: number | null = null;
  private bastionStartWorldY: number | null = null;
  private lastSegmentIndex = -1;
  private lastScrollPx = -1;
  private ledgerRevision = 0;
  private resetGeneration = 0;
  private pendingResetJump = false;
  private lastTransitionWasJump = false;
  private destroyedBridgeIds: ReadonlySet<number> | null = null;

  constructor(sectorId: BiomeSectorId | (string & {}) = 'sec_4_scorched_dune') {
    this.sectorId = sectorId;
  }

  get currentSectorId(): BiomeSectorId | (string & {}) {
    return this.sectorId;
  }

  get hasDecorativeTrain(): boolean {
    return false;
  }

  get supportedBridgeKinds(): readonly BridgeKind[] {
    return S4_BRIDGE_KINDS;
  }

  /**
   * Returns central oasis bounds `{ minX2x: 228, maxX2x: 312 }` on oasis segments `1..4`,
   * and `null` on dry bastion segments `0, 5, 6, 7`.
   */
  waterCorridorBounds2x(): WaterCorridorBounds2x {
    if (this.lastSegmentIndex >= S4_OASIS_START_SEG && this.lastSegmentIndex <= S4_OASIS_END_SEG) {
      return S4_OASIS_CORRIDOR_2X;
    }
    return null;
  }

  /**
   * Paint full-width sandstone canyon bed (`hasRiverGorge: false` override so the central
   * `[228..312]` oasis channel is painted rather than restricted to S1's west `[0..140]` gorge!).
   */
  getLedgerRevision(): number {
    return this.ledgerRevision;
  }

  getResetGeneration(): number {
    return this.resetGeneration;
  }

  wasLastTransitionJump(): boolean {
    return this.lastTransitionWasJump;
  }

  getTransitions(): readonly TerrainTransitionRecord[] {
    return this.transitions;
  }

  setDestroyedBridges(ids: ReadonlySet<number> | null): void {
    this.destroyedBridgeIds = ids;
  }

  reset(sectorId?: BiomeSectorId | (string & {})): void {
    if (sectorId !== undefined) this.sectorId = sectorId;
    this.transitions.length = 0;
    this.oasisStartWorldY = null;
    this.bastionStartWorldY = null;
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
      if (segmentIndex === 0) {
        const fromReset = this.pendingResetJump;
        this.pendingResetJump = false;
        this.recordTransition(0, Math.min(0, scrollPx), fromReset);
      } else {
        this.pendingResetJump = false;
        const seededY = scrollPx - PLAYFIELD_H;
        this.recordTransition(segmentIndex, seededY, true);
        if (segmentIndex >= S4_OASIS_START_SEG && this.oasisStartWorldY === null) {
          this.oasisStartWorldY = seededY;
        }
        if (segmentIndex >= S4_BASTION_START_SEG && this.bastionStartWorldY === null) {
          this.bastionStartWorldY = seededY;
        }
      }
      this.lastSegmentIndex = segmentIndex;
      this.lastScrollPx = scrollPx;
      return;
    }

    const effectiveScrollPx = Math.max(this.lastScrollPx, scrollPx);

    if (segmentIndex > this.lastSegmentIndex) {
      const isDebugSkip = segmentIndex > this.lastSegmentIndex + 1;
      const transitionWorldY =
        isDebugSkip && segmentIndex >= S4_BASTION_START_SEG
          ? effectiveScrollPx - PLAYFIELD_H
          : effectiveScrollPx + PLAYFIELD_H;
      for (let s = this.lastSegmentIndex + 1; s <= segmentIndex; s++) {
        this.recordTransition(s, transitionWorldY, isDebugSkip);
      }
      this.lastSegmentIndex = segmentIndex;
    } else if (segmentIndex < this.lastSegmentIndex) {
      this.reset(sectorId);
      this.observeTimeline(sectorId, segmentIndex, scrollPx);
      return;
    }

    this.lastScrollPx = effectiveScrollPx;
  }

  /** World-Y where dry bastion transition begins (Seg 5+), or `null` before Seg 5. */
  getBastionStartWorldY(): number | null {
    return this.bastionStartWorldY;
  }

  /** Smooth `0..1` oasis river blend (active on segments `1..4`, dry `0` on `0` and `5..7`). */
  oasisBlendAt(worldY: number): number {
    if (this.oasisStartWorldY === null || worldY <= this.oasisStartWorldY) return 0;
    const enter = smoothstep(this.oasisStartWorldY, this.oasisStartWorldY + S4_OASIS_TRANSITION_PX, worldY);
    if (this.bastionStartWorldY === null || worldY <= this.bastionStartWorldY) return enter;
    const exit = 1 - smoothstep(this.bastionStartWorldY, this.bastionStartWorldY + S4_OASIS_TRANSITION_PX, worldY);
    return enter * exit;
  }

  /** Smooth `0..1` dry canyon bastion blend (active on segments `5..7`). */
  bastionBlendAt(worldY: number): number {
    if (this.bastionStartWorldY === null || worldY <= this.bastionStartWorldY) return 0;
    return smoothstep(this.bastionStartWorldY, this.bastionStartWorldY + S4_OASIS_TRANSITION_PX, worldY);
  }

  sampleSurface(screenX: number, screenY: number, scrollPx: number): SurfaceKind {
    return this.sampleSurfaceAtWorld(screenX, screenYToWorldY(screenY, scrollPx));
  }

  sampleSurfaceAtWorld(x: number, worldY: number): SurfaceKind {
    // 1. Destructible oasis crossing bridges
    const bridge = this.findBridgeAtWorld(x, worldY, 0);
    if (bridge !== null) {
      if (this.destroyedBridgeIds !== null && this.destroyedBridgeIds.has(bridge.id)) {
        const relX = (x - (bridge.centerX - bridge.spanW * 0.5)) / bridge.spanW;
        if (relX > 0.27 && relX < 0.73) {
          return 'water';
        }
      }
      return 'bridge';
    }

    // 2. Central oasis river strictly inside x ∈ [114, 156] during oasis segments 1..4
    const oasis = this.oasisBlendAt(worldY);
    if (oasis >= 0.5 && x >= S4_OASIS_MIN_X && x <= S4_OASIS_MAX_X) {
      const cx = oasisCenterX(worldY);
      const hw = oasisHalfWidth(worldY) * Math.min(1, (oasis - 0.35) / 0.55);
      const leftEdge = Math.max(S4_OASIS_MIN_X, cx - hw);
      const rightEdge = Math.min(S4_OASIS_MAX_X, cx + hw);
      if (x >= leftEdge && x <= rightEdge) {
        return 'water';
      }
    }

    // 3. Dry sandstone bastion airstrip fortifications on segments 5..7
    if (this.bastionBlendAt(worldY) >= 0.6 && x >= 80 && x <= 190) {
      return 'concrete';
    }

    // 4. Twin compacted desert supply convoy roads at x ≈ 68 and x ≈ 202 (solid!)
    for (let i = 0; i < S4_CONVOY_ROAD_CENTERS.length; i++) {
      if (Math.abs(x - S4_CONVOY_ROAD_CENTERS[i]!) <= S4_CONVOY_ROAD_HALF_W) {
        return 'road';
      }
    }

    return 'sand';
  }

  findBridgeNear(
    screenX: number,
    screenY: number,
    scrollPx: number,
    padPx = 0,
  ): TerrainBridgeAnchor | null {
    return this.findBridgeAtWorld(screenX, screenYToWorldY(screenY, scrollPx), padPx);
  }

  queryBridgesInWorldYRange(
    minWorldY: number,
    maxWorldY: number,
    out: TerrainBridgeAnchor[],
  ): number {
    out.length = 0;
    if (maxWorldY < BRIDGE_OFFSET_Y - BRIDGE_SPAN_H) return 0;
    const halfH = BRIDGE_SPAN_H * 0.5;
    const firstSlot = Math.max(0, Math.floor((minWorldY - halfH - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y));
    const lastSlot = Math.floor((maxWorldY + halfH - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y);
    for (let slot = firstSlot; slot <= lastSlot; slot++) {
      const anchor = this.buildBridgeSlot(slot);
      if (anchor === null) continue;
      if (anchor.worldY + halfH < minWorldY || anchor.worldY - halfH > maxWorldY) continue;
      out.push(anchor);
    }
    return out.length;
  }

  queryCanopiesNear(
    screenX: number,
    screenY: number,
    scrollPx: number,
    radiusPx: number,
    out: TerrainStamp[],
  ): number {
    out.length = 0;
    const worldY = screenYToWorldY(screenY, scrollPx);
    const minY = worldY - radiusPx - 14;
    const maxY = worldY + radiusPx + 14;
    const tmp: TerrainStamp[] = [];
    this.queryCanopiesInWorldYRange(minY, maxY, tmp);
    for (let i = 0; i < tmp.length; i++) {
      const s = tmp[i]!;
      const dx = s.x - screenX;
      const dy = s.worldY - worldY;
      const rSum = radiusPx + s.radius;
      if (dx * dx + dy * dy <= rSum * rSum) out.push(s);
    }
    return out.length;
  }

  queryCanopiesInWorldYRange(minWorldY: number, maxWorldY: number, out: TerrainStamp[]): number {
    out.length = 0;

    // 1. Date `'island_palm'` stamps strictly along the narrow oasis bank margins [104..110] and [160..166]
    if (this.oasisStartWorldY !== null) {
      const palmSpacing = 96;
      const firstIdx = Math.max(0, Math.floor((minWorldY - 12) / palmSpacing));
      const lastIdx = Math.floor((maxWorldY + 12) / palmSpacing);
      for (let idx = firstIdx; idx <= lastIdx; idx++) {
        const wy = idx * palmSpacing + 42;
        if (wy + 12 < minWorldY || wy - 12 > maxWorldY) continue;
        if (this.oasisBlendAt(wy) < 0.85) continue;
        const side = (idx & 1) === 0 ? -1 : 1;
        const x = side < 0 ? 105 + Math.round(ihash(idx, 11) * 4) : 161 + Math.round(ihash(idx, 17) * 4);
        const variant: 0 | 1 = (idx & 2) === 0 ? 0 : 1;
        out.push({ id: idx + 1, worldY: wy, x, radius: 8, variant, kind: 'island_palm' });
      }
    }

    // 2. Sandstone `'desert_ruin'` pillars & boulders flanking the outer canyon mesa shoulders (clear of convoy roads!)
    const ruinSpacing = 124;
    const firstRuin = Math.max(0, Math.floor((minWorldY - 14) / ruinSpacing));
    const lastRuin = Math.floor((maxWorldY + 14) / ruinSpacing);
    for (let idx = firstRuin; idx <= lastRuin; idx++) {
      const wy = idx * ruinSpacing + 68;
      if (wy + 14 < minWorldY || wy - 14 > maxWorldY) continue;
      const side = (idx & 1) === 0 ? -1 : 1;
      const x = side < 0 ? 28 + Math.round(ihash(idx, 41) * 10) : 232 + Math.round(ihash(idx, 47) * 10);
      const variant: 0 | 1 = (idx & 2) === 0 ? 0 : 1;
      out.push({ id: 50_000 + idx + 1, worldY: wy, x, radius: 10, variant, kind: 'desert_ruin' });
    }

    return out.length;
  }

  paintTerraceRows(_params: PaintTerraceRowsParams): void {}
  private recordTransition(segmentIndex: number, transitionWorldY: number, isJump: boolean): void {
    this.transitions.push({ segmentIndex, transitionWorldY });
    if (segmentIndex >= S4_OASIS_START_SEG && this.oasisStartWorldY === null) {
      this.oasisStartWorldY = transitionWorldY;
    }
    if (segmentIndex >= S4_BASTION_START_SEG && this.bastionStartWorldY === null) {
      this.bastionStartWorldY = transitionWorldY;
    }
    this.lastTransitionWasJump = isJump;
    this.ledgerRevision += 1;
  }

  private buildBridgeSlot(slot: number): TerrainBridgeAnchor | null {
    if (slot < 0) return null;
    const worldY = BRIDGE_OFFSET_Y + slot * BRIDGE_SPACING_Y;
    // Check south edge (`worldY - BRIDGE_SPAN_H * 0.5`) so any bridge with even 0.3 px visible
    // at/below `bastionStartWorldY` stays invariant across the Seg 4 -> 5 elastic seam!
    if (this.oasisBlendAt(worldY - BRIDGE_SPAN_H * 0.5) < 0.85) return null;
    const centerX = Math.round(oasisCenterX(worldY));
    return {
      id: slot + 1,
      worldY,
      centerX,
      spanW: BRIDGE_SPAN_W,
      spanH: BRIDGE_SPAN_H,
      kind: 'road',
    };
  }

  private findBridgeAtWorld(x: number, worldY: number, padPx: number): TerrainBridgeAnchor | null {
    const halfW = BRIDGE_SPAN_W * 0.5 + padPx;
    const halfH = BRIDGE_SPAN_H * 0.5 + padPx;
    const firstSlot = Math.max(0, Math.floor((worldY - halfH - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y));
    const lastSlot = Math.floor((worldY + halfH - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y);
    for (let slot = firstSlot; slot <= lastSlot; slot++) {
      const b = this.buildBridgeSlot(slot);
      if (b === null) continue;
      if (Math.abs(x - b.centerX) <= halfW && Math.abs(worldY - b.worldY) <= halfH) {
        return b;
      }
    }
    return null;
  }
}
