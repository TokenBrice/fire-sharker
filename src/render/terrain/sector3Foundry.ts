/**
 * Fire Sharker v0.4 — Sector 3 "Foundry Rail Corridor" Terrain Field (`Sector3FoundryField`, `iron_rail`).
 *
 * Pure headless spatial & surface-classification engine (ZERO PixiJS, ZERO DOM).
 * Implements `BiomeTerrainField` with:
 *  - Dual side `'slag'` lava troughs strictly confined to `x ∈ [0, 34]` and `[236, 270] px`
 *    (post-shader & raw slag `S <= 0.44, V <= 0.48`, `waterCorridorBounds2x` covering both troughs)
 *  - 3 continuous vertical steel `'rail'` tracks across ALL segments at:
 *      - Track 0: `x = 68`  (`[60, 76]`)
 *      - Track 1: `x = 135` (`[127, 143]`)
 *      - Track 2: `x = 202` (`[194, 210]`)
 *  - 3-Act Foundry Architectural Progression (elastic-seam safe `48 px` transitions):
 *      - Act 1 (Seg 0–1 — Outer Rail Yard): bolted rail switch plates, yellow/black yard stencils & drainage channels
 *      - Act 2 (Seg 2–4 — Smelter Furnace Core): glowing recessed furnace grate pits (`V <= 0.45, S <= 0.43`)
 *        between rails & transverse slag-pour chutes feeding into side troughs
 *      - Act 3 (Seg 5–7 — Rail-Fortress Staging Deck): interlocking blast armor plates, giant recessed
 *        steel rail turntable rings & diagonal hazard chevrons
 *  - Overhead destructible `slag_gantry` bridges spanning over the side slag troughs
 *    (destroyed center returns `'slag'`, strictly clear of `[44, 226]` and all 3 rail tracks!)
 *  - Emits `'foundry_gantry'` & `'foundry_vat'` `L0d` biome prop stamps along foundry walls & spans.
 *  - `hasDecorativeTrain: false` (actual combat train cars spawn as sim enemies!).
 */
import { RENDER_W } from '@content/display';
import type { BiomeSectorId } from '../biomes';
import { PLAYFIELD_H } from '../palette';
import {
  BRIDGE_OFFSET_Y,
  BRIDGE_SPAN_H,
  BRIDGE_SPAN_W,
  BRIDGE_SPACING_Y,
  SCROLL_REWIND_TOLERANCE_PX,
  screenYToWorldY,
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
// Locked Sector 3 Geometry Constants (logical 270×360 playfield px)
// ─────────────────────────────────────────────────────────────────────────────

export const S3_SLAG_LEFT_MAX_X = 34;
export const S3_SLAG_RIGHT_MIN_X = 236;

export const S3_RAIL_TRACK_CENTERS: readonly [68, 135, 202] = [68, 135, 202];
export const S3_RAIL_HALF_WIDTH = 8; // [60..76], [127..143], [194..210]

export const S3_ACT2_START_SEG = 2;
export const S3_ACT3_START_SEG = 5;
const S3_ACT_TRANSITION_PX = 48;

/** Slag gantry bridge centers over left [0..38] and right [232..270] slag channels (disjoint from [44..226]). */
const S3_GANTRY_LEFT_X = 19;
const S3_GANTRY_RIGHT_X = 251;

const S3_BRIDGE_KINDS: readonly BridgeKind[] = ['slag_gantry'];
const S3_WATER_CORRIDOR_2X: WaterCorridorBounds2x = { minX2x: 0, maxX2x: RENDER_W };

/** Audited foundry furnace grate ember & frame tones (`S <= 0.43, V <= 0.45`, zero forbidden-band hits). */

export class Sector3FoundryField implements BiomeTerrainField {
  private sectorId: BiomeSectorId | (string & {});
  private readonly transitions: TerrainTransitionRecord[] = [];
  private act2StartWorldY: number | null = null;
  private act3StartWorldY: number | null = null;
  private lastSegmentIndex = -1;
  private lastScrollPx = -1;
  private ledgerRevision = 0;
  private resetGeneration = 0;
  private pendingResetJump = false;
  private lastTransitionWasJump = false;
  private destroyedBridgeIds: ReadonlySet<number> | null = null;

  constructor(sectorId: BiomeSectorId | (string & {}) = 'sec_3_foundry_rail') {
    this.sectorId = sectorId;
  }

  get currentSectorId(): BiomeSectorId | (string & {}) {
    return this.sectorId;
  }

  get hasDecorativeTrain(): boolean {
    return false;
  }

  get supportedBridgeKinds(): readonly BridgeKind[] {
    return S3_BRIDGE_KINDS;
  }

  /** Covers both left `[0..68]` and right `[472..540]` 2× slag troughs cleanly. */
  waterCorridorBounds2x(): WaterCorridorBounds2x {
    return S3_WATER_CORRIDOR_2X;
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

  getTransitions(): readonly TerrainTransitionRecord[] {
    return this.transitions;
  }

  setDestroyedBridges(ids: ReadonlySet<number> | null): void {
    this.destroyedBridgeIds = ids;
  }

  reset(sectorId?: BiomeSectorId | (string & {})): void {
    if (sectorId !== undefined) this.sectorId = sectorId;
    this.transitions.length = 0;
    this.act2StartWorldY = null;
    this.act3StartWorldY = null;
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
      const seededY = segmentIndex === 0 ? Math.min(0, scrollPx) : scrollPx - PLAYFIELD_H;
      this.recordTransition(segmentIndex, seededY, fromReset || segmentIndex > 0);
      this.lastSegmentIndex = segmentIndex;
      this.lastScrollPx = scrollPx;
      return;
    }

    const effectiveScrollPx = Math.max(this.lastScrollPx, scrollPx);

    if (segmentIndex > this.lastSegmentIndex) {
      const isDebugSkip = segmentIndex > this.lastSegmentIndex + 1;
      const transitionWorldY = effectiveScrollPx + PLAYFIELD_H;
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

  /** Smooth `0..1` Act 2 (Smelter Furnace Core, Seg 2..4) blend. */
  act2BlendAt(worldY: number): number {
    if (this.act2StartWorldY === null || worldY <= this.act2StartWorldY) return 0;
    return smoothstep(this.act2StartWorldY, this.act2StartWorldY + S3_ACT_TRANSITION_PX, worldY);
  }

  /** Smooth `0..1` Act 3 (Rail-Fortress Staging Deck, Seg 5..7) blend. */
  act3BlendAt(worldY: number): number {
    if (this.act3StartWorldY === null || worldY <= this.act3StartWorldY) return 0;
    return smoothstep(this.act3StartWorldY, this.act3StartWorldY + S3_ACT_TRANSITION_PX, worldY);
  }

  sampleSurface(screenX: number, screenY: number, scrollPx: number): SurfaceKind {
    return this.sampleSurfaceAtWorld(screenX, screenYToWorldY(screenY, scrollPx));
  }

  sampleSurfaceAtWorld(x: number, worldY: number): SurfaceKind {
    // 1. Overhead destructible slag_gantry bridges over side slag channels
    const bridge = this.findBridgeAtWorld(x, worldY, 0);
    if (bridge !== null) {
      if (this.destroyedBridgeIds !== null && this.destroyedBridgeIds.has(bridge.id)) {
        const relX = (x - (bridge.centerX - bridge.spanW * 0.5)) / bridge.spanW;
        if (relX > 0.27 && relX < 0.73) {
          return 'slag';
        }
      }
      return 'bridge';
    }

    // 2. Dual side slag troughs strictly confined to [0..34] and [236..270]
    if (x <= S3_SLAG_LEFT_MAX_X || x >= S3_SLAG_RIGHT_MIN_X) {
      return 'slag';
    }

    // 3. Three continuous steel rail tracks at x = 68, 135, 202 (±8 px)
    for (let i = 0; i < S3_RAIL_TRACK_CENTERS.length; i++) {
      if (Math.abs(x - S3_RAIL_TRACK_CENTERS[i]!) <= S3_RAIL_HALF_WIDTH) {
        return 'rail';
      }
    }

    // 4. Riveted industrial iron-deck foundry floor
    return 'concrete';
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
    const tmp: TerrainStamp[] = [];
    this.queryCanopiesInWorldYRange(worldY - radiusPx - 20, worldY + radiusPx + 20, tmp);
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
    // Deterministic foundry L0d props:
    //  - `foundry_vat` cylindrical smelter vats & cooling towers along the retaining walls (`x ≈ 47` / `x ≈ 223`)
    //  - `foundry_gantry` overhead crane beams spanning the wall/shoulder corridors (`x ≈ 48` / `x ≈ 222` or mid-bays)
    const spacing = 128;
    const firstIdx = Math.max(0, Math.floor((minWorldY - 24) / spacing));
    const lastIdx = Math.floor((maxWorldY + 24) / spacing);
    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const wy = idx * spacing + 56;
      if (wy + 24 < minWorldY || wy - 24 > maxWorldY) continue;
      const side = (idx & 1) === 0 ? -1 : 1;
      const variant: 0 | 1 = (idx & 2) === 0 ? 0 : 1;
      // Smelter vat / cooling tower flanked cleanly between slag parapet and outer rail track
      const vatX = side < 0 ? 48 : 222;
      out.push({ id: idx * 2 + 1, worldY: wy, x: vatX, radius: 10, variant, kind: 'foundry_vat' });

      // Overhead steel gantry beam on alternating half-spacing across opposite wall shoulder
      const gWy = wy + 64;
      if (gWy + 20 >= minWorldY && gWy - 20 <= maxWorldY) {
        const gX = side < 0 ? 222 : 48;
        out.push({ id: idx * 2 + 2, worldY: gWy, x: gX, radius: 12, variant: variant === 0 ? 1 : 0, kind: 'foundry_gantry' });
      }
    }
    return out.length;
  }

  paintTerraceRows(_params: PaintTerraceRowsParams): void {}
  private recordTransition(segmentIndex: number, transitionWorldY: number, isJump: boolean): void {
    this.transitions.push({ segmentIndex, transitionWorldY });
    if (segmentIndex >= S3_ACT2_START_SEG && this.act2StartWorldY === null) {
      this.act2StartWorldY = transitionWorldY;
    }
    if (segmentIndex >= S3_ACT3_START_SEG && this.act3StartWorldY === null) {
      this.act3StartWorldY = transitionWorldY;
    }
    this.lastTransitionWasJump = isJump;
    this.ledgerRevision += 1;
  }

  private buildBridgeSlot(slot: number): TerrainBridgeAnchor | null {
    if (slot < 0) return null;
    const worldY = BRIDGE_OFFSET_Y + slot * BRIDGE_SPACING_Y;
    const centerX = (slot & 1) === 0 ? S3_GANTRY_LEFT_X : S3_GANTRY_RIGHT_X;
    return {
      id: slot + 1,
      worldY,
      centerX,
      spanW: BRIDGE_SPAN_W,
      spanH: BRIDGE_SPAN_H,
      kind: 'slag_gantry',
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
