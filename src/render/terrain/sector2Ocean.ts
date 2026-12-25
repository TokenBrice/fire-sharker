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
import type { BiomeSectorId } from '../biomes';
import { PLAYFIELD_H, PLAYFIELD_W } from '../palette';
import {
  BRIDGE_OFFSET_Y,
  BRIDGE_SPAN_H,
  BRIDGE_SPAN_W,
  BRIDGE_SPACING_Y,
  SCROLL_REWIND_TOLERANCE_PX,
  screenYToWorldY,
  vnoise,
  type BiomeTerrainField,
  type BridgeKind,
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
/** Drawn Core S2 island overlay band offsets (`core_s2.json` seg1/3/5 `worldOriginY = 6`, `rows = 18 * 16 = 288`). */
export const S2_ISLAND_OVERLAY_OFFSET_START_Y = 6;
export const S2_ISLAND_OVERLAY_OFFSET_END_Y = 6 + 18 * 16;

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
  readonly overlayStartY: number;
  readonly overlayEndY: number;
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
  private bossSeaStartY: number | null = null;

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
    this.bossSeaStartY = null;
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
        // Direct entry / jump into an island segment: seed at `scrollPx + PLAYFIELD_H` so
        // `scroll_ground` units spawning at `scrollPx + PLAYFIELD_H + atTick` sit on island decks.
        const seededY = S2_ISLAND_SEGMENTS.has(segmentIndex) ? scrollPx + PLAYFIELD_H : scrollPx - PLAYFIELD_H;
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
      this.recordTransition(segmentIndex, transitionWorldY, isDebugSkip);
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
    // 0. Open boss ocean (seg 7 `boss_sea`, strictly past the transition seam so sy=0 never pops)
    if (this.bossSeaStartY !== null && worldY > this.bossSeaStartY) {
      return 'water';
    }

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
    //    (suppressed inside the drawn S2 island overlay band [trWy + 6, trWy + 294) to match CoreStageTileField)
    if (!this.isInIslandOverlayBand(worldY)) {
      const landmark = sampleNavalLandmarkAtWorld(x, worldY);
      if (landmark !== null) {
        return landmark.surface;
      }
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

  private recordTransition(segmentIndex: number, transitionWorldY: number, isJump: boolean): void {
    this.transitions.push({ segmentIndex, transitionWorldY });
    if (segmentIndex >= 7 && this.bossSeaStartY === null) {
      this.bossSeaStartY = transitionWorldY;
    }
    if (S2_ISLAND_SEGMENTS.has(segmentIndex)) {
      const startY = transitionWorldY + S2_ISLAND_OFFSET_START_Y;
      const endY = transitionWorldY + S2_ISLAND_OFFSET_END_Y;
      const anchorY = Math.round(transitionWorldY);
      this.islands.push({
        segmentIndex,
        startY,
        endY,
        overlayStartY: anchorY + S2_ISLAND_OVERLAY_OFFSET_START_Y,
        overlayEndY: anchorY + S2_ISLAND_OVERLAY_OFFSET_END_Y,
      });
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

  private isInIslandOverlayBand(worldY: number): boolean {
    const wyi = Math.floor(worldY);
    for (let i = 0; i < this.islands.length; i++) {
      const isl = this.islands[i]!;
      if (wyi >= isl.overlayStartY && wyi < isl.overlayEndY) return true;
    }
    return false;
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

