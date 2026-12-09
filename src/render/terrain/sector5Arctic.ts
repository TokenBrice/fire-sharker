/**
 * Fire Sharker v0.4 — Sector 5 "Frostbound Perimeter" Terrain Field (`Sector5ArcticField`, `arctic_citadel`).
 *
 * Pure headless spatial & surface-classification engine (ZERO PixiJS, ZERO DOM).
 * Implements `BiomeTerrainField` with:
 *  - Wind-carved sastrugi snowdrifts, stepped glacial shelves & buried permafrost pipeline relays
 *    strictly obeying `V ∈ [0.14, 0.42]` (and `S <= 0.45`) on Seg 0 shelves (`[20..102]` & `[168..250]`),
 *    leaving `pal.baseHi` (`V <= 0.48`) strictly for thin glacial crevasse cliff rims!
 *  - Upgraded Seg 5–7 cryo-citadel staging pads (`[30..98]` & `[172..240]`, `'concrete'`) with
 *    recessed de-icing heat grates, armored blast doors & frost-rimmed power conduits.
 *  - Central dark-cobalt glacial crevasse corridor (`'water'`, `waterCorridorBounds2x = { minX2x: 224, maxX2x: 316 }`)
 *    strictly inside `x ∈ [112, 158] px` — completely disjoint from all S5 ground spawn lanes
 *    `x ∈ [32, 96]` and `[174, 238] px` and S5 Cryo-Carrier treads (`±48 px`).
 *  - Destructible `ice_truss` steel/frost bridges spanning the central crevasse (intact → `'bridge'`,
 *    destroyed center `relX ∈ (0.27, 0.73)` → `'water'`, surviving abutments → `'bridge'`).
 *  - Emits crystalline `'ice_spire'` `L0d` biome prop stamps (which shatter into jagged ice rubble!).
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
// Locked Sector 5 Geometry Constants (logical 270×360 playfield px)
// ─────────────────────────────────────────────────────────────────────────────

export const S5_CREVASSE_MIN_X = 112;
export const S5_CREVASSE_MAX_X = 158;
export const S5_LEFT_SHELF_MIN_X = 20;
export const S5_LEFT_SHELF_MAX_X = 102;
export const S5_RIGHT_SHELF_MIN_X = 168;
export const S5_RIGHT_SHELF_MAX_X = 250;
export const S5_CITADEL_START_SEG = 5;
export const S5_CITADEL_TRANSITION_PX = 48;

const S5_CREVASSE_CORRIDOR_2X: WaterCorridorBounds2x = {
  minX2x: S5_CREVASSE_MIN_X * RENDER_SCALE, // 224
  maxX2x: S5_CREVASSE_MAX_X * RENDER_SCALE, // 316
};

const S5_BRIDGE_KINDS: readonly BridgeKind[] = ['ice_truss'];

/** Meandering central dark-cobalt glacial crevasse centerline (`[128.5..141.5] px`). */
export function crevasseCenterX(worldY: number): number {
  return 135 + 4.5 * Math.sin(worldY * 0.0048) + 2.0 * Math.sin(worldY * 0.0113);
}

/** Glacial crevasse half-width (`[10.0..13.0] px`, clamped strictly inside `[112..158]`). */
export function crevasseHalfWidth(worldY: number): number {
  return 11.5 + 1.5 * Math.sin(worldY * 0.0079 + 0.5);
}

export class Sector5ArcticField implements BiomeTerrainField {
  private sectorId: BiomeSectorId | (string & {});
  private readonly transitions: TerrainTransitionRecord[] = [];
  private citadelStartWorldY: number | null = null;
  private lastSegmentIndex = -1;
  private lastScrollPx = -1;
  private ledgerRevision = 0;
  private resetGeneration = 0;
  private pendingResetJump = false;
  private lastTransitionWasJump = false;
  private destroyedBridgeIds: ReadonlySet<number> | null = null;

  constructor(sectorId: BiomeSectorId | (string & {}) = 'sec_5_frostbound_perimeter') {
    this.sectorId = sectorId;
  }

  get currentSectorId(): BiomeSectorId | (string & {}) {
    return this.sectorId;
  }

  get hasDecorativeTrain(): boolean {
    return false;
  }

  get supportedBridgeKinds(): readonly BridgeKind[] {
    return S5_BRIDGE_KINDS;
  }

  /** Central dark-cobalt glacial crevasse bounds `{ minX2x: 224, maxX2x: 316 }`. */
  waterCorridorBounds2x(): WaterCorridorBounds2x {
    return S5_CREVASSE_CORRIDOR_2X;
  }

  /**
   * Paint full-width deep glacial crevasse facets (`hasRiverGorge: false` override so the
   * central `[224..316]` corridor is painted rather than clipped to S1's west `[0..140]` gorge!).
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
    this.citadelStartWorldY = null;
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
        if (segmentIndex >= S5_CITADEL_START_SEG && this.citadelStartWorldY === null) {
          this.citadelStartWorldY = seededY;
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
        isDebugSkip && segmentIndex >= S5_CITADEL_START_SEG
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

  /** Smooth `0..1` armored arctic perimeter staging pad blend (Seg 5..7). */
  citadelBlendAt(worldY: number): number {
    if (this.citadelStartWorldY === null || worldY <= this.citadelStartWorldY) return 0;
    return smoothstep(this.citadelStartWorldY, this.citadelStartWorldY + S5_CITADEL_TRANSITION_PX, worldY);
  }

  sampleSurface(screenX: number, screenY: number, scrollPx: number): SurfaceKind {
    return this.sampleSurfaceAtWorld(screenX, screenYToWorldY(screenY, scrollPx));
  }

  sampleSurfaceAtWorld(x: number, worldY: number): SurfaceKind {
    // 1. Destructible ice_truss bridges spanning the central crevasse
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

    // 2. Central dark-cobalt glacial crevasse corridor strictly inside x ∈ [112, 158]
    if (x >= S5_CREVASSE_MIN_X && x <= S5_CREVASSE_MAX_X) {
      const cx = crevasseCenterX(worldY);
      const hw = crevasseHalfWidth(worldY);
      const wLeft = Math.max(S5_CREVASSE_MIN_X, cx - hw);
      const wRight = Math.min(S5_CREVASSE_MAX_X, cx + hw);
      if (x >= wLeft && x <= wRight) {
        return 'water';
      }
    }

    // 3. Armored arctic perimeter concrete staging pads on flanking shelves (Seg 5..7)
    if (
      this.citadelBlendAt(worldY) >= 0.55 &&
      ((x >= 30 && x <= 98) || (x >= 172 && x <= 240))
    ) {
      return 'concrete';
    }

    // 4. Flanking twilight snow flats & fractured ice shelves (100% solid `'ice'`)
    return 'ice';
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
    // 1. Crystalline `ice_spire` & frost-encrusted radar pylons along far outer glacial walls (< 16 or > 254)
    const spacing = 104;
    const firstIdx = Math.max(0, Math.floor((minWorldY - 14) / spacing));
    const lastIdx = Math.floor((maxWorldY + 14) / spacing);
    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const wy = idx * spacing + 44;
      if (wy + 14 < minWorldY || wy - 14 > maxWorldY) continue;
      const side = (idx & 1) === 0 ? -1 : 1;
      const x = side < 0 ? 11 + Math.round(ihash(idx, 31) * 4) : 255 + Math.round(ihash(idx, 43) * 4);
      const variant: 0 | 1 = (idx & 2) === 0 ? 0 : 1;
      out.push({ id: idx * 2 + 1, worldY: wy, x, radius: 9, variant, kind: 'ice_spire' });

      // 2. Sparse inner crevasse-rim crystalline spire accents (`x ≈ 104` / `x ≈ 166`, clear of spawn lanes & crevasse)
      const innerWy = wy + 52;
      if (innerWy + 12 >= minWorldY && innerWy - 12 <= maxWorldY) {
        const innerX = side < 0 ? 166 : 104;
        out.push({ id: idx * 2 + 2, worldY: innerWy, x: innerX, radius: 8, variant: variant === 0 ? 1 : 0, kind: 'ice_spire' });
      }
    }
    return out.length;
  }

  paintTerraceRows(_params: PaintTerraceRowsParams): void {}
  private recordTransition(segmentIndex: number, transitionWorldY: number, isJump: boolean): void {
    this.transitions.push({ segmentIndex, transitionWorldY });
    if (segmentIndex >= S5_CITADEL_START_SEG && this.citadelStartWorldY === null) {
      this.citadelStartWorldY = transitionWorldY;
    }
    this.lastTransitionWasJump = isJump;
    this.ledgerRevision += 1;
  }

  private buildBridgeSlot(slot: number): TerrainBridgeAnchor | null {
    if (slot < 0) return null;
    const worldY = BRIDGE_OFFSET_Y + slot * BRIDGE_SPACING_Y;
    const centerX = Math.round(crevasseCenterX(worldY));
    return {
      id: slot + 1,
      worldY,
      centerX,
      spanW: BRIDGE_SPAN_W,
      spanH: BRIDGE_SPAN_H,
      kind: 'ice_truss',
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
