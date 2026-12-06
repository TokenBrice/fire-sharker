/**
 * Fire Sharker v1.0 — Sector 2 "Azure Armada" Terrain Field (`Sector2OceanField`, `ocean_fleet`).
 *
 * Pure headless spatial & surface-classification engine (ZERO PixiJS, ZERO DOM).
 * Implements `BiomeTerrainField` with:
 *  - Open animated ocean (`'water'` everywhere, `waterCorridorBounds2x() === null` for full width)
 *  - `transitionWorldY`-anchored coastal island set-pieces on segments `1, 3, 5` at:
 *      - Left island:  `x ∈ [18, 72] px`, `+30..+240 px` past `transitionWorldY`
 *      - Right island: `x ∈ [198, 252] px`, `+30..+240 px` past `transitionWorldY`
 *    returning solid `'turf'` / `'concrete'` with sculpted rocky cliffs, shoreline surf foam,
 *    and riveted coastal bunker / radar details.
 *  - Guaranteed open sea shipping lane `x ∈ [88, 182] px` (ALWAYS `'water'` across all segments).
 *  - Destructible `sea_causeway` flanking piers (`hasDestructibleBridges: true`,
 *    `waterKillGeysers: true`, `hasDecorativeTrain: false`), strictly outside `[88, 182]`.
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
} from './sectorTerrainField';
import type {
  BiomeTerrainField,
  BridgeKind,
  PaintTerraceRowsParams,
  SurfaceKind,
  TerrainBridgeAnchor,
  TerrainStamp,
  TerrainTransitionRecord,
  WaterCorridorBounds2x,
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
        // Coastal concrete battery / radar emplacements inside the island core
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

    // 2. Flanking destructible sea_causeway piers (strictly outside open sea [88..182])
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
    for (let i = 0; i < this.islandStamps.length; i++) {
      const s = this.islandStamps[i]!;
      const dx = s.x - screenX;
      const dy = s.worldY - worldY;
      const rSum = radiusPx + s.radius;
      if (dx * dx + dy * dy <= rSum * rSum) out.push(s);
    }
    return out.length;
  }

  queryCanopiesInWorldYRange(minWorldY: number, maxWorldY: number, out: TerrainStamp[]): number {
    out.length = 0;
    for (let i = 0; i < this.islandStamps.length; i++) {
      const s = this.islandStamps[i]!;
      if (s.worldY + s.radius < minWorldY || s.worldY - s.radius > maxWorldY) continue;
      out.push(s);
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

      // Fast path: if no coastal island band overlaps `wy` (with 9px foam/shadow margin), clear row!
      const island = this.findIslandWithMargin(wy, 9);
      if (island === null) {
        out.fill(0, rowOffset, rowOffset + width * 4);
        continue;
      }

      const islandLen = island.endY - island.startY;
      const localY = wy - island.startY;
      const yDistFromEdge = Math.min(localY, islandLen - localY);

      for (let px = 0; px < width; px++) {
        const idx = rowOffset + px * 4;
        const lx = (px + 0.5) / RENDER_SCALE;

        // Check left island [18..72] or right island [198..252] with 9px surf/shadow skirt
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
        } else {
          out[idx] = 0;
          out[idx + 1] = 0;
          out[idx + 2] = 0;
          out[idx + 3] = 0;
          continue;
        }

        const xDistFromEdge = Math.min(lx - minX, maxX - lx);
        // Sculpt subtle rocky coastal crags ONLY outside the guaranteed solid [minX..maxX]×[startY..endY] interior
        const crag = (vnoise(lx * 0.14 + side * 7.3, wy * 0.12) - 0.5) * 3.4;
        const signedEdge = Math.min(xDistFromEdge, yDistFromEdge);

        // 1. Outside island coastline: drop shadow (SE) & sculpted surf foam rings
        if (signedEdge < 0) {
          const outDist = -signedEdge - Math.max(0, crag);
          if (outDist <= 0) {
            // Craggy rocky cliff promontory jutting slightly into surf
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
          } else if (outDist <= 4.8) {
            // Sculpted shoreline surf foam & shallow reef shelf (strictly <= 80 on L, >= 190 on R)
            const wave = Math.sin(wy * 0.24 + lx * 0.18 + side * 2.1);
            const foamBand = outDist < 1.8 || (outDist < 3.6 && wave > 0.15);
            if (foamBand) {
              const alpha = Math.round((1 - outDist / 5.2) * 195);
              const hex = outDist < 1.5 ? pal.waterFoam : pal.waterLight;
              writePx(out, idx, hex, alpha, premultiply);
            } else {
              // Subtle shallow turquoise halo / cliff drop shadow on east/south side
              const isShadowSide = lx > maxX || wy < island.startY;
              writePx(
                out,
                idx,
                isShadowSide ? GORGE_SHADOW_HEX : pal.shallowWater,
                Math.round((1 - outDist / 5.2) * (isShadowSide ? 120 : 95)),
                premultiply,
              );
            }
          } else {
            out[idx] = 0;
            out[idx + 1] = 0;
            out[idx + 2] = 0;
            out[idx + 3] = 0;
          }
          continue;
        }

        // 2. Beveled coastal cliff rim (`signedEdge ∈ [0, 5.5)`)
        if (signedEdge < 5.5) {
          const rimT = signedEdge / 5.5;
          const isLitSide = lx - minX < 6 || island.endY - wy < 6;
          const strata = (vnoise(lx * 0.32, wy * 0.22) - 0.5) * 0.26;
          const shade = (isLitSide ? 0.56 : 0.24) + rimT * 0.32 + strata;
          const hex = pickRamp4(shade, px, worldRow2x, pal.cliffDark, pal.cliffMid, pal.cliffLight, pal.cliffHi);
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        const localX = lx - minX;

        // 3. Riveted coastal bunker / radar concrete emplacements inside island core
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
          // Radar ring detail on north pad, armored bunker hatch + hazard trim on south pad
          const cx = 17;
          const cy = 26;
          const dCenter = Math.hypot(padX - cx, padY - cy);
          if (inNorthPad && Math.abs(dCenter - 9) < 1.3) {
            writePx(out, idx, dCenter < 9 ? pal.structHi : pal.structDark, 255, premultiply);
            continue;
          }
          if (inNorthPad && dCenter < 3.2) {
            writePx(out, idx, pal.accentRust, 255, premultiply);
            continue;
          }
          if (inSouthPad && padY >= 20 && padY <= 32 && padX >= 10 && padX <= 24) {
            const seam = Math.abs(padX - 17) < 0.8 || padY < 21.5 || padY > 30.5;
            writePx(out, idx, seam ? pal.structDark : pal.structHi, 255, premultiply);
            continue;
          }
          // Subtle slab seam & corner rivets
          const isSeam = Math.abs(padX - 17) < 0.6 || Math.abs(padY - 26) < 0.6;
          const grain = (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.22;
          const hex = isSeam
            ? pal.structDark
            : pickRamp4(0.46 + grain, px, worldRow2x, pal.structDark, pal.structMid, pal.structDeck, pal.structHi);
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // 4. Connecting concrete supply causeway spine between north & south battery pads
        if (localX >= 22 && localX <= 32 && localY >= 86 && localY <= 124) {
          const isEdge = localX < 23.5 || localX > 30.5;
          const isCenterLine = Math.abs(localX - 27) < 0.65 && (Math.floor(localY) & 7) < 4;
          const hex = isEdge ? pal.roadDark : isCenterLine ? pal.roadMark : pal.roadMid;
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // 5. Lush coastal island terrace turf (strictly audited ocean_fleet canopy/cliff/base palette)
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
        // Subtle transition blend near cliff top
        if (signedEdge < 7.5 && bayerAt(px, worldRow2x) > (signedEdge - 5.5) * 0.5) {
          writePx(out, idx, pal.cliffMid, 255, premultiply);
        } else {
          writePx(out, idx, hex, 255, premultiply);
        }
      }
    }
  }

  private recordTransition(segmentIndex: number, transitionWorldY: number, isJump: boolean): void {
    this.transitions.push({ segmentIndex, transitionWorldY });
    if (S2_ISLAND_SEGMENTS.has(segmentIndex)) {
      const startY = transitionWorldY + S2_ISLAND_OFFSET_START_Y;
      const endY = transitionWorldY + S2_ISLAND_OFFSET_END_Y;
      this.islands.push({ segmentIndex, startY, endY });
      // Deterministic island palm groves on north/south coastal tips (away from battery pads)
      const baseId = segmentIndex * 100 + this.islands.length * 10;
      const palmSpots: readonly (readonly [number, number, number, 0 | 1])[] = [
        [S2_LEFT_ISLAND_MIN_X + 14, startY + 18, 8, 0],
        [S2_LEFT_ISLAND_MAX_X - 14, startY + 20, 9, 1],
        [S2_LEFT_ISLAND_MIN_X + 14, endY - 18, 9, 1],
        [S2_LEFT_ISLAND_MAX_X - 14, endY - 18, 8, 0],
        [S2_RIGHT_ISLAND_MIN_X + 14, startY + 18, 9, 1],
        [S2_RIGHT_ISLAND_MAX_X - 14, startY + 20, 8, 0],
        [S2_RIGHT_ISLAND_MIN_X + 14, endY - 18, 8, 0],
        [S2_RIGHT_ISLAND_MAX_X - 14, endY - 18, 9, 1],
      ];
      for (let i = 0; i < palmSpots.length; i++) {
        const [x, worldY, radius, variant] = palmSpots[i]!;
        this.islandStamps.push({ id: baseId + i + 1, worldY, x, radius, variant, kind: 'island_palm' });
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
    // Never place a sea_causeway overlapping a coastal island band, while clamping the south
    // margin strictly < (S2_ISLAND_OFFSET_START_Y - BRIDGE_SPAN_H * 0.5 = 18 px) so an already-
    // visible bridge at/below `transitionWorldY` NEVER pops across an elastic segment seam!
    const southMargin = Math.max(0, S2_ISLAND_OFFSET_START_Y - BRIDGE_SPAN_H * 0.5 - 1);
    const northMargin = BRIDGE_SPAN_H + 10;
    if (this.findIslandWithMargin(worldY, southMargin, northMargin) !== null) return null;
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
