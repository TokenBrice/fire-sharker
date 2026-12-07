/**
 * Fire Sharker v0.4 — Sector 2 "Azure Armada" Terrain Field (`Sector2OceanField`, `ocean_fleet`).
 *
 * Pure headless spatial & surface-classification engine (ZERO PixiJS, ZERO DOM).
 * Implements `BiomeTerrainField` with:
 *  - Open animated ocean (`'water'` everywhere, `waterCorridorBounds2x() === null` for full width)
 *  - Guaranteed open sea shipping lane `x ∈ [88, 182] px` (ALWAYS `'water'` across all segments)
 *  - `transitionWorldY`-anchored coastal island set-pieces on segments `1, 3, 5` at:
 *      - Left island:  `x ∈ [18, 72] px`, `+30..+240 px` past `transitionWorldY`
 *      - Right island: `x ∈ [198, 252] px`, `+30..+240 px` past `transitionWorldY`
 *    visually differentiated per island act:
 *      - Seg 1: Jagged volcanic atoll + twin cylindrical fuel tanks & radar pad
 *      - Seg 3: Armored seawall + twin recessed naval drydock slipways & crane rails
 *      - Seg 5: Heavy coastal sea-fortress casemates + concrete tetrapod surf-breakers
 *  - Deterministic world-Y flanking **breakwater piers, offshore radar caissons, rocky atolls,
 *    and moored escort-barge jetties** strictly outside `[88, 182]` (and strictly clear of destroyed
 *    `sea_causeway` bridge centers `relX ∈ (0.27, 0.73)`), derived from the single shared
 *    `sampleNavalLandmarkAtWorld(x, worldY)` geometry helper so ZERO `sea_causeway` bridges ever
 *    float disconnected in open ocean and elastic-seam continuity holds at `scrollPx = 438, 450`.
 *  - Emits real `'island_palm'` & naval `'rock'` (`prop_rock_0` radar tower / `prop_rock_1` moored barge)
 *    `L0d` biome props across islands, piers, and flanking atolls.
 */
import { RENDER_SCALE } from '@content/display';
import type { BiomeSectorId, BiomeThemeDef } from '../biomes';
import { PLAYFIELD_H, PLAYFIELD_W, V03_LIVING } from '../palette';
import {
  GORGE_SHADOW_HEX,
  bayerAt,
  ihash,
  paintDeepGorgeRgba,
  paintWaterRibbonRgba,
  pickRamp4,
  pickRamp5,
  vnoise,
  writePx,
} from './backdropRaster';
import {
  BRIDGE_OFFSET_Y,
  BRIDGE_SPAN_H,
  BRIDGE_SPAN_W,
  BRIDGE_SPACING_Y,
  SCROLL_REWIND_TOLERANCE_PX,
  screenYToWorldY,
  type BiomeTerrainField,
  type BridgeKind,
  type PaintTerraceRowsParams,
  type SurfaceKind,
  type TerrainBridgeAnchor,
  type TerrainStamp,
  type TerrainStampKind,
  type TerrainTransitionRecord,
  type WaterCorridorBounds2x,
} from './types';

// ─────────────────────────────────────────────────────────────────────────────
// Locked Sector 2 Geometry Constants (logical 270×360 playfield px)
// ─────────────────────────────────────────────────────────────────────────────

export const S2_ISLAND_SEGMENTS: ReadonlySet<number> = new Set([1, 3, 5]);
export const S2_LEFT_ISLAND_MIN_X = 18;
export const S2_LEFT_ISLAND_MAX_X = 72;
export const S2_RIGHT_ISLAND_MIN_X = 198;
export const S2_RIGHT_ISLAND_MAX_X = 252;
export const S2_ISLAND_OFFSET_START_Y = 30;
export const S2_ISLAND_OFFSET_END_Y = 240;

/** Flanking sea-causeway center X coordinates (spanW = 38 → [45..83] & [187..225], strictly clear of [88..182]). */
const S2_CAUSEWAY_LEFT_X = 64;
const S2_CAUSEWAY_RIGHT_X = 206;

const S2_BRIDGE_KINDS: readonly BridgeKind[] = ['sea_causeway'];

/**
 * Visibility-safe island exclusion margins shared by BOTH `sea_causeway` bridges AND their
 * crowning offshore radar towers: south margin stays strictly `< (S2_ISLAND_OFFSET_START_Y - BRIDGE_SPAN_H * 0.5 = 18 px)`
 * so already-visible bridges & radar towers at/below `transitionWorldY` (e.g. `scrollPx = 438`) NEVER pop across elastic seams!
 */
const S2_BRIDGE_ISLAND_SOUTH_MARGIN = Math.max(0, S2_ISLAND_OFFSET_START_Y - BRIDGE_SPAN_H * 0.5 - 1);
const S2_BRIDGE_ISLAND_NORTH_MARGIN = BRIDGE_SPAN_H + 10;

/** Mid-channel flanking atoll/jetty world-Y phase (halfway between bridge slots 390 + k*420 -> 180 + k*420). */
const S2_ATOLL_OFFSET_Y = 180;

export type S2LandmarkKind = 'pier' | 'caisson' | 'atoll' | 'jetty';

export interface S2LandmarkSample {
  readonly kind: S2LandmarkKind;
  readonly surface: 'concrete' | 'turf';
  readonly side: 0 | 1;
  readonly localX: number;
  readonly localY: number;
  readonly width: number;
  readonly height: number;
  readonly signedEdge: number;
}

interface S2LandmarkBox {
  readonly kind: S2LandmarkKind;
  readonly side: 0 | 1;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

/**
 * Shared pure deterministic world-Y landmark geometry helper used by BOTH `sampleSurfaceAtWorld()`
 * AND `paintTerraceRows()` so visual piers/atolls/caissons agree 100% with surface queries, anchor
 * every `sea_causeway` bridge on both ends, never enter `[88..182]`, never overlap destroyed bridge
 * centers `(55.26, 72.74)` / `(197.26, 214.74)`, and never pop across elastic segment seams!
 */
export function collectNavalLandmarksAtWorldY(worldY: number, marginY = 0): readonly S2LandmarkBox[] {
  const out: S2LandmarkBox[] = [];

  // 1. Bridge anchor piers & offshore radar caissons aligned to every sea_causeway slot (390 + slot*420)
  const bSlot = Math.round((worldY - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y);
  if (bSlot >= 0) {
    const by = BRIDGE_OFFSET_Y + bSlot * BRIDGE_SPACING_Y;
    if (Math.abs(worldY - by) <= 26 + marginY) {
      if ((bSlot & 1) === 0) {
        // Even slot: west sea_causeway [45..83], destroyed center (55.26, 72.74)
        out.push({ kind: 'pier', side: 0, minX: 2, maxX: 49, minY: by - 26, maxY: by + 26 });
        out.push({ kind: 'caisson', side: 0, minX: 75, maxX: 83, minY: by - 18, maxY: by + 18 });
      } else {
        // Odd slot: east sea_causeway [187..225], destroyed center (197.26, 214.74)
        out.push({ kind: 'caisson', side: 1, minX: 187, maxX: 195, minY: by - 18, maxY: by + 18 });
        out.push({ kind: 'pier', side: 1, minX: 221, maxX: 268, minY: by - 26, maxY: by + 26 });
      }
    }
  }

  // 2. Mid-channel flanking rocky atolls & concrete breakwater jetties at 180 + k*420 (strictly [6..52] / [218..264])
  const aSlot = Math.round((worldY - S2_ATOLL_OFFSET_Y) / BRIDGE_SPACING_Y);
  if (aSlot >= 0) {
    const ay = S2_ATOLL_OFFSET_Y + aSlot * BRIDGE_SPACING_Y;
    if (Math.abs(worldY - ay) <= 34 + marginY) {
      if ((aSlot & 1) === 0) {
        out.push({ kind: 'atoll', side: 0, minX: 6, maxX: 52, minY: ay - 34, maxY: ay + 34 });
        out.push({ kind: 'jetty', side: 1, minX: 224, maxX: 266, minY: ay - 22, maxY: ay + 22 });
      } else {
        out.push({ kind: 'jetty', side: 0, minX: 4, maxX: 46, minY: ay - 22, maxY: ay + 22 });
        out.push({ kind: 'atoll', side: 1, minX: 218, maxX: 264, minY: ay - 34, maxY: ay + 34 });
      }
    }
  }

  return out;
}

/** Sample deterministic world-Y naval landmark surface at `(x, worldY)` (null if open water). */
export function sampleNavalLandmarkAtWorld(x: number, worldY: number): S2LandmarkSample | null {
  // Fast reject open shipping lane & sea_drift envelope interior
  if (x > 84 && x < 186) return null;
  const boxes = collectNavalLandmarksAtWorldY(worldY, 0);
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]!;
    if (x < b.minX || x > b.maxX || worldY < b.minY || worldY > b.maxY) continue;
    const width = b.maxX - b.minX;
    const height = b.maxY - b.minY;
    const localX = x - b.minX;
    const localY = worldY - b.minY;
    if (b.kind === 'atoll') {
      const nx = (localX / width - 0.5) * 2;
      const ny = (localY / height - 0.5) * 2;
      const crag = (vnoise(x * 0.16, worldY * 0.14) - 0.5) * 0.24;
      const d = Math.hypot(nx, ny) + crag;
      if (d > 0.96) continue;
      const signedEdge = (0.96 - d) * Math.min(width, height) * 0.5;
      const isPad = Math.abs(nx) < 0.42 && Math.abs(ny) < 0.36;
      return {
        kind: 'atoll',
        surface: isPad ? 'concrete' : 'turf',
        side: b.side,
        localX,
        localY,
        width,
        height,
        signedEdge,
      };
    }
    const signedEdge = Math.min(localX, width - localX, localY, height - localY);
    return {
      kind: b.kind,
      surface: 'concrete',
      side: b.side,
      localX,
      localY,
      width,
      height,
      signedEdge,
    };
  }
  return null;
}

interface IslandAnchor {
  readonly segmentIndex: number;
  readonly startY: number;
  readonly endY: number;
}

export class Sector2OceanField implements BiomeTerrainField {
  private sectorId: BiomeSectorId | (string & {});
  private readonly transitions: TerrainTransitionRecord[] = [];
  private readonly islands: IslandAnchor[] = [];
  private readonly islandStamps: TerrainStamp[] = [];
  private lastSegmentIndex = -1;
  private lastScrollPx = -1;
  private ledgerRevision = 0;
  private resetGeneration = 0;
  private pendingResetJump = false;
  private lastTransitionWasJump = false;
  private destroyedBridgeIds: ReadonlySet<number> | null = null;

  constructor(sectorId: BiomeSectorId | (string & {}) = 'sec_2_azure_armada') {
    this.sectorId = sectorId;
  }

  get currentSectorId(): BiomeSectorId | (string & {}) {
    return this.sectorId;
  }

  get hasDecorativeTrain(): boolean {
    return false;
  }

  get supportedBridgeKinds(): readonly BridgeKind[] {
    return S2_BRIDGE_KINDS;
  }

  /** Full-width animated ocean backdrop (`null` spans full `RENDER_W`). */
  waterCorridorBounds2x(): WaterCorridorBounds2x {
    return null;
  }

  paintDeepBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply = false): void {
    paintDeepGorgeRgba(out, theme, premultiply);
  }

  paintWaterBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply = false): void {
    paintWaterRibbonRgba(out, theme, premultiply);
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
    this.islands.length = 0;
    this.islandStamps.length = 0;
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
        // Direct entry / jump into an island segment: seed at `scrollPx` so `+30..+240` sits in view.
        const seededY = S2_ISLAND_SEGMENTS.has(segmentIndex) ? scrollPx : scrollPx - PLAYFIELD_H;
        this.recordTransition(segmentIndex, seededY, true);
      }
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

  sampleSurface(screenX: number, screenY: number, scrollPx: number): SurfaceKind {
    return this.sampleSurfaceAtWorld(screenX, screenYToWorldY(screenY, scrollPx));
  }

  sampleSurfaceAtWorld(x: number, worldY: number): SurfaceKind {
    // 1. Check `transitionWorldY`-anchored coastal islands on segments 1, 3, 5
    const island = this.findIslandAtWorldY(worldY);
    if (island !== null) {
      const inLeft = x >= S2_LEFT_ISLAND_MIN_X && x <= S2_LEFT_ISLAND_MAX_X;
      const inRight = x >= S2_RIGHT_ISLAND_MIN_X && x <= S2_RIGHT_ISLAND_MAX_X;
      if (inLeft || inRight) {
        const localY = worldY - island.startY;
        const localX = inLeft ? x - S2_LEFT_ISLAND_MIN_X : x - S2_RIGHT_ISLAND_MIN_X;
        if (
          localX >= 10 &&
          localX <= 44 &&
          ((localY >= 34 && localY <= 86) || (localY >= 124 && localY <= 176))
        ) {
          return 'concrete';
        }
        return 'turf';
      }
    }

    // 2. Flanking destructible sea_causeway bridges (strictly outside open sea [88..182])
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

    // 3. Shared deterministic world-Y naval piers, radar caissons, breakwaters & flanking atolls
    const landmark = sampleNavalLandmarkAtWorld(x, worldY);
    if (landmark !== null) {
      return landmark.surface;
    }

    return 'water';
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
    this.queryCanopiesInWorldYRange(worldY - radiusPx - 16, worldY + radiusPx + 16, tmp);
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
    // 1. Segment-anchored coastal island palm groves & naval structures
    for (let i = 0; i < this.islandStamps.length; i++) {
      const s = this.islandStamps[i]!;
      if (s.worldY + s.radius < minWorldY || s.worldY - s.radius > maxWorldY) continue;
      out.push(s);
    }

    // 2. Deterministic world-Y naval landmark props (offshore radar towers, moored escort barges, atoll palms)
    const firstAtoll = Math.max(0, Math.floor((minWorldY - 40 - S2_ATOLL_OFFSET_Y) / BRIDGE_SPACING_Y));
    const lastAtoll = Math.floor((maxWorldY + 40 - S2_ATOLL_OFFSET_Y) / BRIDGE_SPACING_Y);
    for (let slot = firstAtoll; slot <= lastAtoll; slot++) {
      const ay = S2_ATOLL_OFFSET_Y + slot * BRIDGE_SPACING_Y;
      if (ay + 36 < minWorldY || ay - 36 > maxWorldY) continue;
      if (this.findIslandWithMargin(ay, 20) !== null) continue;
      const baseId = 20_000 + slot * 4;
      if ((slot & 1) === 0) {
        // West atoll palm + east jetty moored escort barge
        out.push({ id: baseId + 1, worldY: ay - 12, x: 24, radius: 9, variant: 0, kind: 'island_palm' });
        out.push({ id: baseId + 2, worldY: ay + 14, x: 34, radius: 8, variant: 1, kind: 'island_palm' });
        out.push({ id: baseId + 3, worldY: ay, x: 242, radius: 11, variant: 1, kind: 'rock' });
      } else {
        // West jetty moored escort barge + east atoll palms
        out.push({ id: baseId + 1, worldY: ay, x: 28, radius: 11, variant: 1, kind: 'rock' });
        out.push({ id: baseId + 2, worldY: ay - 12, x: 244, radius: 9, variant: 1, kind: 'island_palm' });
        out.push({ id: baseId + 3, worldY: ay + 14, x: 236, radius: 8, variant: 0, kind: 'island_palm' });
      }
    }

    // 3. Offshore radar towers crowning breakwater piers at bridge slots (strictly clear of bridge span,
    //    sharing the exact visibility-safe island exclusion as bridges so scrollPx = 438 never pops!)
    const firstBridge = Math.max(0, Math.floor((minWorldY - 30 - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y));
    const lastBridge = Math.floor((maxWorldY + 30 - BRIDGE_OFFSET_Y) / BRIDGE_SPACING_Y);
    for (let slot = firstBridge; slot <= lastBridge; slot++) {
      const by = BRIDGE_OFFSET_Y + slot * BRIDGE_SPACING_Y;
      if (by + 28 < minWorldY || by - 28 > maxWorldY) continue;
      if (this.findIslandWithMargin(by, S2_BRIDGE_ISLAND_SOUTH_MARGIN, S2_BRIDGE_ISLAND_NORTH_MARGIN) !== null) continue;
      const px = (slot & 1) === 0 ? 22 : 248;
      out.push({ id: 40_000 + slot, worldY: by - 14, x: px, radius: 10, variant: 0, kind: 'rock' });
    }

    return out.length;
  }

  paintTerraceRows(params: PaintTerraceRowsParams): void {
    const {
      out,
      width,
      bufferHeight,
      minWorldRow2x,
      maxWorldRow2x,
      theme,
      toroidal = false,
      premultiply = false,
    } = params;

    const pal = theme.palette;
    const sunDir = theme.sunDir;

    for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
      const bufRow = toroidal
        ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight
        : maxWorldRow2x - worldRow2x;
      if (bufRow < 0 || bufRow >= bufferHeight) continue;

      const wy = (worldRow2x + 0.5) / RENDER_SCALE;
      const rowOffset = bufRow * width * 4;

      const island = this.findIslandWithMargin(wy, 9);
      const landmarks = collectNavalLandmarksAtWorldY(wy, 6);

      if (island === null && landmarks.length === 0) {
        out.fill(0, rowOffset, rowOffset + width * 4);
        continue;
      }

      const islandLen = island !== null ? island.endY - island.startY : 0;
      const localY = island !== null ? wy - island.startY : 0;
      const yDistFromEdge = island !== null ? Math.min(localY, islandLen - localY) : -99;

      for (let px = 0; px < width; px++) {
        const idx = rowOffset + px * 4;
        const lx = (px + 0.5) / RENDER_SCALE;

        // ── A. Coastal Island Set-Pieces (Seg 1 Volcanic Atoll / Seg 3 Naval Drydock / Seg 5 Sea-Fortress) ──
        if (island !== null) {
          let side: 0 | 1 | -1 = -1;
          let minX = 0;
          let maxX = 0;
          if (lx >= S2_LEFT_ISLAND_MIN_X - 9 && lx <= S2_LEFT_ISLAND_MAX_X + 9) {
            side = 0;
            minX = S2_LEFT_ISLAND_MIN_X;
            maxX = S2_LEFT_ISLAND_MAX_X;
          } else if (lx >= S2_RIGHT_ISLAND_MIN_X - 9 && lx <= S2_RIGHT_ISLAND_MAX_X + 9) {
            side = 1;
            minX = S2_RIGHT_ISLAND_MIN_X;
            maxX = S2_RIGHT_ISLAND_MAX_X;
          }

          if (side !== -1) {
            const xDistFromEdge = Math.min(lx - minX, maxX - lx);
            const isDrydockSeg = island.segmentIndex === 3;
            const isFortressSeg = island.segmentIndex === 5;
            const cragAmp = isDrydockSeg ? 1.1 : isFortressSeg ? 2.2 : 3.8;
            const crag = (vnoise(lx * 0.14 + side * 7.3, wy * 0.12) - 0.5) * cragAmp;
            const signedEdge = Math.min(xDistFromEdge, yDistFromEdge);

            if (signedEdge < 0) {
              const outDist = -signedEdge - Math.max(0, crag);
              // Seg 5: Interlocking concrete tetrapod wave-breakers along outer surf rim
              if (isFortressSeg && outDist > 0 && outDist <= 3.6) {
                const tetraPhase = (((Math.floor(wy / 6) + Math.floor(lx / 6)) & 1) === 0);
                if (tetraPhase && outDist < 2.8) {
                  const isLit = lx < minX || wy > island.endY;
                  writePx(out, idx, isLit ? pal.structHi : pal.structMid, 255, premultiply);
                  continue;
                }
              }
              if (outDist <= 0) {
                const hex = pickRamp4(
                  0.42 + (vnoise(lx * 0.3, wy * 0.25) - 0.5) * 0.3,
                  px,
                  worldRow2x,
                  pal.cliffDark,
                  pal.cliffMid,
                  pal.cliffLight,
                  pal.cliffHi,
                );
                writePx(out, idx, hex, 255, premultiply);
                continue;
              } else if (outDist <= 4.8) {
                const wave = Math.sin(wy * 0.24 + lx * 0.18 + side * 2.1);
                const foamBand = outDist < 1.8 || (outDist < 3.6 && wave > 0.15);
                if (foamBand) {
                  const alpha = Math.round((1 - outDist / 5.2) * 195);
                  writePx(out, idx, outDist < 1.5 ? pal.waterFoam : pal.waterLight, alpha, premultiply);
                } else {
                  const isShadowSide = lx > maxX || wy < island.startY;
                  writePx(
                    out,
                    idx,
                    isShadowSide ? GORGE_SHADOW_HEX : pal.shallowWater,
                    Math.round((1 - outDist / 5.2) * (isShadowSide ? 120 : 95)),
                    premultiply,
                  );
                }
                continue;
              }
            } else {
              // Inside solid coastal island [minX..maxX] × [startY..endY]
              const localX = lx - minX;

              // 1. Beveled coastal rim (differentiated per act: basalt cliff / armored seawall / fortress glacis)
              if (signedEdge < 5.5) {
                const rimT = signedEdge / 5.5;
                const isLitSide = lx - minX < 6 || island.endY - wy < 6;
                if (isDrydockSeg) {
                  // Seg 3: Squared armored seawall with vertical steel buttress ribs
                  const isButtress = (Math.floor(wy / 8) & 1) === 0 && signedEdge < 2.6;
                  const hex = isButtress
                    ? pal.structHi
                    : signedEdge < 1.5
                      ? pal.structDark
                      : isLitSide
                        ? pal.structDeck
                        : pal.structMid;
                  writePx(out, idx, hex, 255, premultiply);
                } else if (isFortressSeg) {
                  // Seg 5: Sloped armored sea-fortress glacis parapet
                  const isSeam = (Math.floor(wy / 12) % 2 === 0 && signedEdge < 3.5);
                  const hex = isSeam
                    ? pal.structDark
                    : pickRamp4((isLitSide ? 0.62 : 0.26) + rimT * 0.28, px, worldRow2x, pal.structDark, pal.structMid, pal.structDeck, pal.structHi);
                  writePx(out, idx, hex, 255, premultiply);
                } else {
                  // Seg 1: Jagged volcanic basalt cliff rim
                  const strata = (vnoise(lx * 0.34, wy * 0.24) - 0.5) * 0.28;
                  const shade = (isLitSide ? 0.52 : 0.2) + rimT * 0.32 + strata;
                  const hex = pickRamp4(shade, px, worldRow2x, pal.cliffDark, pal.cliffMid, pal.cliffLight, pal.cliffHi);
                  writePx(out, idx, hex, 255, premultiply);
                }
                continue;
              }

              // 2. Island interior pads (Seg 1 fuel tanks & radar / Seg 3 twin drydock slips / Seg 5 fortress casemates)
              const inNorthPad = localX >= 10 && localX <= 44 && localY >= 124 && localY <= 176;
              const inSouthPad = localX >= 10 && localX <= 44 && localY >= 34 && localY <= 86;
              if (inNorthPad || inSouthPad) {
                const padY = inNorthPad ? localY - 124 : localY - 34;
                const padX = localX - 10;
                const isBorder = padX < 1.5 || padX > 32.5 || padY < 1.5 || padY > 50.5;
                if (isBorder) {
                  writePx(out, idx, pal.structDark, 255, premultiply);
                  continue;
                }

                if (isDrydockSeg) {
                  // Seg 3: Recessed twin naval drydock slipways with crane rails & caisson gate
                  const inSlip = padX >= 6 && padX <= 28 && padY >= 6 && padY <= 44;
                  const isCraneRail = Math.abs(padX - 3.5) < 0.8 || Math.abs(padX - 30.5) < 0.8;
                  if (isCraneRail) {
                    writePx(out, idx, (Math.floor(padY) & 3) < 2 ? pal.structHi : pal.structDark, 255, premultiply);
                    continue;
                  }
                  if (inSlip) {
                    const isSlipWall = padX < 8 || padX > 26 || padY < 8 || padY > 42;
                    const isGate = padY >= 24 && padY <= 27;
                    const hex = isGate
                      ? pal.roadMark
                      : isSlipWall
                        ? pal.structDark
                        : (Math.floor(padY) & 5) === 0
                          ? pal.shallowWater
                          : pal.deepWater;
                    writePx(out, idx, hex, 255, premultiply);
                    continue;
                  }
                } else if (isFortressSeg) {
                  // Seg 5: Heavy armored coastal casemates with recessed embrasure hatches
                  const inCasemate = padX >= 5 && padX <= 29 && padY >= 10 && padY <= 42;
                  if (inCasemate) {
                    const isChamfer = padX < 7.5 || padX > 26.5 || padY < 12.5 || padY > 39.5;
                    const isEmbrasure = Math.abs(padX - 17) < 5 && (padY >= 16 && padY <= 20 || padY >= 32 && padY <= 36);
                    const hex = isEmbrasure
                      ? pal.structDark
                      : isChamfer
                        ? (padX < 17 ? pal.structHi : pal.structMid)
                        : Math.abs(padX - 17) < 1
                          ? pal.accentRust
                          : pal.structDeck;
                    writePx(out, idx, hex, 255, premultiply);
                    continue;
                  }
                } else {
                  // Seg 1: North radar array ring; South twin cylindrical coastal fuel storage tanks
                  if (inNorthPad) {
                    const dCenter = Math.hypot(padX - 17, padY - 26);
                    if (Math.abs(dCenter - 9) < 1.3) {
                      writePx(out, idx, dCenter < 9 ? pal.structHi : pal.structDark, 255, premultiply);
                      continue;
                    }
                    if (dCenter < 3.2) {
                      writePx(out, idx, pal.accentRust, 255, premultiply);
                      continue;
                    }
                  } else {
                    // Twin circular riveted fuel storage tanks on south pad
                    const dTankA = Math.hypot(padX - 17, padY - 15);
                    const dTankB = Math.hypot(padX - 17, padY - 37);
                    const dTank = Math.min(dTankA, dTankB);
                    if (dTank < 7.5) {
                      const cy = dTankA < dTankB ? 15 : 37;
                      const lit = (17 - padX) * 0.08 + (cy - padY) * 0.08 + 0.56;
                      const hex =
                        dTank > 6.4
                          ? pal.structDark
                          : dTank < 2.2
                            ? pal.accentRust
                            : pickRamp4(lit, px, worldRow2x, pal.structDark, pal.structMid, pal.structDeck, pal.structHi);
                      writePx(out, idx, hex, 255, premultiply);
                      continue;
                    }
                  }
                }

                const isSeam = Math.abs(padX - 17) < 0.6 || Math.abs(padY - 26) < 0.6;
                const grain = (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.22;
                const hex = isSeam
                  ? pal.structDark
                  : pickRamp4(0.46 + grain, px, worldRow2x, pal.structDark, pal.structMid, pal.structDeck, pal.structHi);
                writePx(out, idx, hex, 255, premultiply);
                continue;
              }

              // 3. Connecting concrete supply causeway spine between north & south pads
              if (localX >= 22 && localX <= 32 && localY >= 86 && localY <= 124) {
                const isEdge = localX < 23.5 || localX > 30.5;
                const isCenterLine = Math.abs(localX - 27) < 0.65 && (Math.floor(localY) & 7) < 4;
                writePx(out, idx, isEdge ? pal.roadDark : isCenterLine ? pal.roadMark : pal.roadMid, 255, premultiply);
                continue;
              }

              // 4. Island interior ground (Seg 3 & 5 concrete/rock dockyard terrace; Seg 1 lush volcanic turf)
              if (isDrydockSeg || isFortressSeg) {
                const slab = ((px & 31) === 0 || (worldRow2x & 31) === 0);
                const grit = (vnoise(lx * 0.14, wy * 0.14) - 0.5) * 0.24;
                const hex = slab
                  ? pal.cliffDark
                  : pickRamp4(
                      (isFortressSeg ? 0.36 : 0.44) + grit,
                      px,
                      worldRow2x,
                      pal.cliffDark,
                      pal.cliffMid,
                      pal.structMid,
                      pal.structDeck,
                    );
                writePx(out, idx, hex, 255, premultiply);
              } else {
                const elev = vnoise(lx * 0.08 + side * 13, wy * 0.08);
                const ex = vnoise((lx + 2) * 0.08 + side * 13, wy * 0.08) - elev;
                const ey = vnoise(lx * 0.08 + side * 13, (wy + 2) * 0.08) - elev;
                const slope = -(ex * sunDir[0] - ey * sunDir[1]) * 1.4;
                const micro = (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.14;
                const shade = 0.25 + elev * 0.58 + slope + micro;
                const hex = pickRamp5(
                  shade,
                  px,
                  worldRow2x,
                  pal.canopyDeep,
                  pal.canopyMid,
                  pal.canopyTop,
                  pal.canopyHi,
                  pal.canopyTip,
                );
                if (signedEdge < 7.5 && bayerAt(px, worldRow2x) > (signedEdge - 5.5) * 0.5) {
                  writePx(out, idx, pal.cliffMid, 255, premultiply);
                } else {
                  writePx(out, idx, hex, 255, premultiply);
                }
              }
              continue;
            }
          }
        }

        // ── B. Shared Deterministic World-Y Naval Landmarks (Piers, Radar Caissons, Atolls & Jetties) ──
        if (landmarks.length > 0 && (lx <= 88 || lx >= 182)) {
          const hit = sampleNavalLandmarkAtWorld(lx, wy);
          if (hit !== null) {
            if (hit.kind === 'atoll') {
              if (hit.signedEdge < 3.5) {
                const shade = 0.34 + (hit.signedEdge / 3.5) * 0.4 + (vnoise(lx * 0.3, wy * 0.25) - 0.5) * 0.2;
                writePx(out, idx, pickRamp4(shade, px, worldRow2x, pal.cliffDark, pal.cliffMid, pal.cliffLight, pal.cliffHi), 255, premultiply);
              } else if (hit.surface === 'concrete') {
                const isRim = Math.abs(hit.localX - hit.width * 0.5) > 7.5 || Math.abs(hit.localY - hit.height * 0.5) > 9.5;
                writePx(out, idx, isRim ? pal.structDark : pal.structDeck, 255, premultiply);
              } else {
                const elev = vnoise(lx * 0.1, wy * 0.1);
                const hex = pickRamp5(0.28 + elev * 0.6, px, worldRow2x, pal.canopyDeep, pal.canopyMid, pal.canopyTop, pal.canopyHi, pal.canopyTip);
                writePx(out, idx, hex, 255, premultiply);
              }
              continue;
            }
            // Concrete breakwater pier, offshore radar caisson, or moored-barge jetty
            if (hit.signedEdge < 1.8) {
              const isLit = hit.localX < 2.2 || hit.height - hit.localY < 2.2;
              writePx(out, idx, isLit ? pal.structHi : pal.structDark, 255, premultiply);
            } else if (hit.kind === 'caisson') {
              // Armored sea-causeway anchor caisson with radar ring & corner bolts
              const d = Math.hypot(hit.localX - hit.width * 0.5, hit.localY - hit.height * 0.5);
              const hex = d < 2.2 ? pal.accentRust : Math.abs(d - 4.2) < 1.0 ? pal.roadMark : pal.structDeck;
              writePx(out, idx, hex, 255, premultiply);
            } else {
              // Breakwater pier / naval jetty deck with crane tracks & mooring stripes
              const isLane = Math.abs(hit.localY - hit.height * 0.5) < 1.2 && (Math.floor(hit.localX) & 7) < 4;
              const isSeam = (Math.floor(hit.localX) % 10 === 0) || (Math.floor(hit.localY) % 12 === 0);
              const grain = (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.2;
              const hex = isLane
                ? pal.roadMark
                : isSeam
                  ? pal.structDark
                  : pickRamp4(0.46 + grain, px, worldRow2x, pal.structDark, pal.structMid, pal.structDeck, pal.structHi);
              writePx(out, idx, hex, 255, premultiply);
            }
            continue;
          }

          // Subtle surf foam & cast SE drop shadow immediately around landmarks (strictly outside [88..182])
          let paintedSkirt = false;
          for (let i = 0; i < landmarks.length; i++) {
            const b = landmarks[i]!;
            const dx = lx < b.minX ? b.minX - lx : lx > b.maxX ? lx - b.maxX : 0;
            const dy = wy < b.minY ? b.minY - wy : wy > b.maxY ? wy - b.maxY : 0;
            const d = Math.hypot(dx, dy);
            if (d > 0 && d <= 4.0 && (lx < 87.5 || lx > 182.5)) {
              const isShadow = lx > b.maxX || wy < b.minY;
              const wave = Math.sin(wy * 0.26 + lx * 0.2);
              if (d < 1.6 || (d < 3.0 && wave > 0.2)) {
                writePx(out, idx, d < 1.4 ? pal.waterFoam : pal.waterLight, Math.round((1 - d / 4.2) * 180), premultiply);
              } else {
                writePx(out, idx, isShadow ? GORGE_SHADOW_HEX : pal.shallowWater, Math.round((1 - d / 4.2) * 105), premultiply);
              }
              paintedSkirt = true;
              break;
            }
          }
          if (paintedSkirt) continue;
        }

        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
      }
    }
  }

  private recordTransition(segmentIndex: number, transitionWorldY: number, isJump: boolean): void {
    this.transitions.push({ segmentIndex, transitionWorldY });
    if (S2_ISLAND_SEGMENTS.has(segmentIndex)) {
      const startY = transitionWorldY + S2_ISLAND_OFFSET_START_Y;
      const endY = transitionWorldY + S2_ISLAND_OFFSET_END_Y;
      this.islands.push({ segmentIndex, startY, endY });
      const baseId = segmentIndex * 100 + this.islands.length * 10;
      const islandProps: readonly (readonly [number, number, number, 0 | 1, TerrainStampKind])[] =
        segmentIndex === 3
          ? [
              // Seg 3 Naval Drydock: docked escort barges + palm accents along headland tips
              [S2_LEFT_ISLAND_MIN_X + 14, startY + 18, 9, 0, 'island_palm'],
              [S2_LEFT_ISLAND_MAX_X - 12, startY + 20, 10, 1, 'rock'],
              [S2_LEFT_ISLAND_MIN_X + 14, endY - 18, 9, 1, 'island_palm'],
              [S2_LEFT_ISLAND_MAX_X - 14, endY - 18, 9, 0, 'rock'],
              [S2_RIGHT_ISLAND_MIN_X + 12, startY + 20, 10, 1, 'rock'],
              [S2_RIGHT_ISLAND_MAX_X - 14, startY + 18, 8, 0, 'island_palm'],
              [S2_RIGHT_ISLAND_MIN_X + 14, endY - 18, 9, 0, 'rock'],
              [S2_RIGHT_ISLAND_MAX_X - 14, endY - 18, 9, 1, 'island_palm'],
            ]
          : segmentIndex === 5
            ? [
                // Seg 5 Coastal Sea-Fortress: offshore radar towers + storm-bent palms
                [S2_LEFT_ISLAND_MIN_X + 14, startY + 18, 10, 0, 'rock'],
                [S2_LEFT_ISLAND_MAX_X - 14, startY + 20, 8, 1, 'island_palm'],
                [S2_LEFT_ISLAND_MIN_X + 14, endY - 18, 9, 0, 'island_palm'],
                [S2_LEFT_ISLAND_MAX_X - 14, endY - 18, 10, 0, 'rock'],
                [S2_RIGHT_ISLAND_MIN_X + 14, startY + 18, 10, 0, 'rock'],
                [S2_RIGHT_ISLAND_MAX_X - 14, startY + 20, 8, 0, 'island_palm'],
                [S2_RIGHT_ISLAND_MIN_X + 14, endY - 18, 10, 0, 'rock'],
                [S2_RIGHT_ISLAND_MAX_X - 14, endY - 18, 9, 1, 'island_palm'],
              ]
            : [
                // Seg 1 Volcanic Atoll: lush tropical island palm groves
                [S2_LEFT_ISLAND_MIN_X + 14, startY + 18, 8, 0, 'island_palm'],
                [S2_LEFT_ISLAND_MAX_X - 14, startY + 20, 9, 1, 'island_palm'],
                [S2_LEFT_ISLAND_MIN_X + 14, endY - 18, 9, 1, 'island_palm'],
                [S2_LEFT_ISLAND_MAX_X - 14, endY - 18, 8, 0, 'island_palm'],
                [S2_RIGHT_ISLAND_MIN_X + 14, startY + 18, 9, 1, 'island_palm'],
                [S2_RIGHT_ISLAND_MAX_X - 14, startY + 20, 8, 0, 'island_palm'],
                [S2_RIGHT_ISLAND_MIN_X + 14, endY - 18, 8, 0, 'island_palm'],
                [S2_RIGHT_ISLAND_MAX_X - 14, endY - 18, 9, 1, 'island_palm'],
              ];
      for (let i = 0; i < islandProps.length; i++) {
        const [x, worldY, radius, variant, kind] = islandProps[i]!;
        this.islandStamps.push({ id: baseId + i + 1, worldY, x, radius, variant, kind });
      }
    }
    this.lastTransitionWasJump = isJump;
    this.ledgerRevision += 1;
  }

  private findIslandAtWorldY(worldY: number): IslandAnchor | null {
    for (let i = 0; i < this.islands.length; i++) {
      const isl = this.islands[i]!;
      if (worldY >= isl.startY && worldY <= isl.endY) return isl;
    }
    return null;
  }

  private findIslandWithMargin(worldY: number, southMargin: number, northMargin = southMargin): IslandAnchor | null {
    for (let i = 0; i < this.islands.length; i++) {
      const isl = this.islands[i]!;
      if (worldY >= isl.startY - southMargin && worldY <= isl.endY + northMargin) return isl;
    }
    return null;
  }

  private buildBridgeSlot(slot: number): TerrainBridgeAnchor | null {
    if (slot < 0) return null;
    const worldY = BRIDGE_OFFSET_Y + slot * BRIDGE_SPACING_Y;
    if (this.findIslandWithMargin(worldY, S2_BRIDGE_ISLAND_SOUTH_MARGIN, S2_BRIDGE_ISLAND_NORTH_MARGIN) !== null) {
      return null;
    }
    const centerX = (slot & 1) === 0 ? S2_CAUSEWAY_LEFT_X : S2_CAUSEWAY_RIGHT_X;
    return {
      id: slot + 1,
      worldY,
      centerX: Math.max(BRIDGE_SPAN_W * 0.5, Math.min(PLAYFIELD_W - BRIDGE_SPAN_W * 0.5, centerX)),
      spanW: BRIDGE_SPAN_W,
      spanH: BRIDGE_SPAN_H,
      kind: 'sea_causeway',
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

export { V03_LIVING };
