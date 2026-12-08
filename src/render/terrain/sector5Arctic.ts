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
import type { BiomeSectorId, BiomeThemeDef } from '../biomes';
import { PLAYFIELD_H } from '../palette';
import {
  GORGE_SHADOW_HEX,
  bayerAt,
  ihash,
  paintDeepGorgeRgba,
  paintWaterRibbonRgba,
  pickRamp4,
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

/**
 * Audited S5 Seg 0 shelf palette swatches (v0.8 probe: cool ivory snow `V >= 0.72` with blue shadows, 0 CVD hits):
 *  - `S5_SNOW_FLAT_HI`: `0xe0ddd0` (`V = 0.878, S = 0.071`, warm ivory sunlit crest)
 *  - `S5_DRIFT_SHADOW`: `0x2b4a80` (`V = 0.502, S = 0.664`, H 218° deep blue drift shadow; dark so magenta
 *    bullet bodies stay ΔE-separated for protan/deutan viewers, see `tests/render/bulletContrast.test.ts`)
 *  - `S5_PIPE_DARK`:    `0x222a32` (`V = 0.1961 >= 0.14, S = 0.320`)
 *  - `S5_PIPE_MID`:     `0x39444e` (`V = 0.3059, S = 0.269`)
 *  - `S5_PIPE_HI`:      `0x525f6a` (`V = 0.4157 <= 0.42, S = 0.226`)
 */
const S5_SNOW_FLAT_HI = 0xe0ddd0;
const S5_DRIFT_SHADOW = 0x2b4a80;
const S5_PIPE_DARK = 0x222a32;
const S5_PIPE_MID = 0x39444e;
const S5_PIPE_HI = 0x525f6a;

/** Recessed arctic concrete perimeter slab dark/mid/light/bevel (all `V <= 0.415, S <= 0.28`). */
const S5_PAD_SEAM = 0x262d33;
const S5_PAD_DARK = 0x323b42;
const S5_PAD_MID = 0x3f4a53;
const S5_PAD_LIGHT = 0x4f5a63;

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
  paintDeepBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply = false): void {
    paintDeepGorgeRgba(out, theme.hasRiverGorge ? { ...theme, hasRiverGorge: false } : theme, premultiply);
  }

  paintWaterBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply = false): void {
    paintWaterRibbonRgba(out, theme.hasRiverGorge ? { ...theme, hasRiverGorge: false } : theme, premultiply);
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
      const citadel = this.citadelBlendAt(wy);

      // Central crevasse envelope strictly inside [112..158], beveled cliff lips strictly inside [105..165]
      const cx = crevasseCenterX(wy);
      const hw = crevasseHalfWidth(wy);
      const wLeft = Math.max(S5_CREVASSE_MIN_X, cx - hw);
      const wRight = Math.min(S5_CREVASSE_MAX_X, cx + hw);
      const cragL = (vnoise(wy * 0.09, 4.7) - 0.5) * 1.8;
      const cragR = (vnoise(wy * 0.09, 13.3) - 0.5) * 1.8;
      const cliffLeft = Math.max(S5_LEFT_SHELF_MAX_X + 2.5, wLeft - 5.2 + cragL);
      const cliffRight = Math.min(S5_RIGHT_SHELF_MIN_X - 2.5, wRight + 5.2 + cragR);

      // Outer glacial cliff ridges along far west (< 18) and far east (> 252)
      const westRidge = 14.5 + Math.sin(wy * 0.013) * 3.0 + (vnoise(wy * 0.07, 1.9) - 0.5) * 2.2;
      const eastRidge = 255.5 - Math.cos(wy * 0.011) * 3.0 - (vnoise(wy * 0.07, 9.4) - 0.5) * 2.2;

      // Periodic permafrost pipeline relay hubs (every 120 px) & cryo-citadel pad bay layout (every 96 px)
      const pipeModY = ((wy % 120) + 120) % 120;
      const padModY = ((wy % 96) + 96) % 96;

      for (let px = 0; px < width; px++) {
        const idx = rowOffset + px * 4;
        const lx = (px + 0.5) / RENDER_SCALE;

        // 1. Central dark-cobalt glacial crevasse cutout + beveled ice-cliff lips (`[104..166]`)
        if (lx >= cliffLeft && lx <= cliffRight) {
          if (lx > wLeft && lx < wRight) {
            const distFromWest = lx - wLeft;
            if (distFromWest < 3.4) {
              const shadowAlpha = Math.round((1 - distFromWest / 3.4) * 168);
              writePx(out, idx, GORGE_SHADOW_HEX, shadowAlpha, premultiply);
            } else {
              out[idx] = 0;
              out[idx + 1] = 0;
              out[idx + 2] = 0;
              out[idx + 3] = 0;
            }
            continue;
          }

          const onWest = lx <= wLeft;
          const distToLip = onWest ? wLeft - lx : lx - wRight;
          const wallW = Math.max(0.5, onWest ? wLeft - cliffLeft : cliffRight - wRight);
          const t = distToLip / wallW;
          const strata = (vnoise(lx * 0.34, wy * 0.2) - 0.5) * 0.26;

          let hex: number;
          if (distToLip < 0.85) {
            hex = onWest ? pal.baseHi : pal.cliffHi;
          } else {
            const shade = (onWest ? 0.62 - t * 0.45 : 0.24 + t * 0.6) + strata;
            hex = pickRamp4(shade, px, worldRow2x, pal.cliffDark, pal.cliffMid, pal.cliffLight, pal.cliffHi);
          }
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // 2. Outer glacial canyon ridges (far west < 18 & far east > 252)
        if (lx < westRidge || lx > eastRidge) {
          const edgeDist = lx < westRidge ? westRidge - lx : lx - eastRidge;
          const strata = (vnoise(lx * 0.14, wy * 0.11) - 0.5) * 0.26;
          let hex: number;
          if (edgeDist < 1.4) {
            hex = lx < westRidge ? pal.baseHi : pal.cliffDark;
          } else {
            hex = pickRamp4(
              0.42 + Math.min(0.4, edgeDist * 0.05) + strata,
              px,
              worldRow2x,
              pal.cliffDark,
              pal.cliffMid,
              pal.cliffLight,
              pal.cliffHi,
            );
          }
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // 3. Upgraded Seg 5–7 Cryo-Citadel Pads (`[30..98]` & `[172..240]`):
        //    recessed de-icing heat grates, armored blast doors & frost-rimmed power conduits!
        const inLeftPad = lx >= 30 && lx <= 98;
        const inRightPad = lx >= 172 && lx <= 240;
        if (citadel >= 0.55 && (inLeftPad || inRightPad)) {
          const padLocalX = inLeftPad ? lx - 30 : lx - 172; // 0..68
          const slab = 64;
          const sx = ((px % slab) + slab) % slab;
          const sy = ((worldRow2x % slab) + slab) % slab;

          // Heavy beveled pad perimeter curb
          if (padLocalX < 2.2 || padLocalX > 65.8) {
            writePx(out, idx, padLocalX < 2.2 ? S5_PAD_LIGHT : S5_PAD_SEAM, 255, premultiply);
            continue;
          }

          // Vertical cryo power conduit trench running down inner edge of each staging pad
          if (padLocalX >= 56 && padLocalX <= 61) {
            const isConduitWall = padLocalX < 57.2 || padLocalX > 59.8;
            const pulseNode = (Math.floor(wy / 12) & 1) === 0;
            writePx(out, idx, isConduitWall ? S5_PAD_SEAM : pulseNode ? pal.waterLight : pal.midWater, 255, premultiply);
            continue;
          }

          // Recessed warm-vented de-icing heat grates (`padModY ∈ [12..34]`, `padLocalX ∈ [10..48]`)
          if (padModY >= 12 && padModY <= 34 && padLocalX >= 10 && padLocalX <= 48) {
            const isGrateFrame = padLocalX < 12 || padLocalX > 46 || padModY < 14 || padModY > 32;
            if (isGrateFrame) {
              writePx(out, idx, padLocalX < 12 ? S5_PAD_LIGHT : S5_PAD_SEAM, 255, premultiply);
            } else {
              const isLouver = (worldRow2x % 6) < 3;
              writePx(out, idx, isLouver ? S5_PAD_DARK : pal.accentRust, 255, premultiply);
            }
            continue;
          }

          // Heavy armored blast doors (`padModY ∈ [48..84]`, `padLocalX ∈ [10..48]`)
          if (padModY >= 48 && padModY <= 84 && padLocalX >= 10 && padLocalX <= 48) {
            const isDoorFrame = padLocalX < 12.2 || padLocalX > 45.8 || padModY < 50.2 || padModY > 81.8;
            const isCenterSeam = Math.abs(padLocalX - 29) < 1.2;
            const isLockBolt = Math.abs(padLocalX - 29) < 5.5 && Math.abs(padModY - 66) < 3.5;
            if (isDoorFrame || isCenterSeam) {
              writePx(out, idx, S5_PAD_SEAM, 255, premultiply);
            } else if (isLockBolt) {
              writePx(out, idx, Math.abs(padModY - 66) < 1.4 ? pal.accentRust : S5_PAD_LIGHT, 255, premultiply);
            } else {
              const chevron = ((px + (padLocalX < 29 ? worldRow2x : -worldRow2x)) & 15) < 4;
              writePx(out, idx, chevron ? S5_PAD_LIGHT : S5_PAD_MID, 255, premultiply);
            }
            continue;
          }

          if (sx <= 1 || sy <= 1) {
            writePx(out, idx, S5_PAD_SEAM, 255, premultiply);
            continue;
          }
          if (sx === 2 || sy === slab - 1) {
            writePx(out, idx, S5_PAD_LIGHT, 255, premultiply);
            continue;
          }
          const grain = (vnoise(lx * 0.14, wy * 0.14) - 0.5) * 0.24 + (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.12;
          const hex = pickRamp4(0.46 + grain, px, worldRow2x, S5_PAD_SEAM, S5_PAD_DARK, S5_PAD_MID, S5_PAD_LIGHT);
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // 4. Buried Permafrost Pipeline Relays on Snow Shelves (strictly `V ∈ [0.14, 0.42]`, `S <= 0.45`!)
        const pipeCenter = lx < 135 ? 54 : 216;
        const dPipeX = lx - pipeCenter;
        const snowCover = vnoise(lx * 0.08 + 3.1, wy * 0.055);
        // Circular permafrost relay junction hatch every 120 px
        const dRelay = Math.hypot(dPipeX, pipeModY - 60);
        if (dRelay <= 9.5 && snowCover < 0.78) {
          if (dRelay > 8.2) {
            writePx(out, idx, dPipeX > 0 ? S5_DRIFT_SHADOW : S5_PIPE_HI, 255, premultiply);
          } else if (dRelay < 3.0) {
            writePx(out, idx, pal.accentRust, 255, premultiply);
          } else {
            const seam = Math.abs(dPipeX) < 0.9 || Math.abs(pipeModY - 60) < 0.9;
            writePx(out, idx, seam ? S5_PIPE_DARK : dPipeX < 0 ? S5_PIPE_HI : S5_PIPE_MID, 255, premultiply);
          }
          continue;
        }
        // Partially buried vertical insulated pipeline conduit + cast SE shadow
        if (Math.abs(dPipeX) <= 4.2 && snowCover < 0.58) {
          const isClamp = (Math.floor(wy) % 16) < 2;
          let hex: number;
          if (dPipeX > 2.6) {
            hex = S5_DRIFT_SHADOW;
          } else if (isClamp) {
            hex = S5_PIPE_DARK;
          } else if (dPipeX < -0.8) {
            hex = S5_PIPE_HI;
          } else {
            hex = S5_PIPE_MID;
          }
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // 5. Wind-Carved Sastrugi Snowdrifts, Stepped Glacial Shelves & Fractured Ice-Plates
        //    v0.8 probe: ivory snow body `V >= 0.72`, deep blue shadows (terrain law `S, V <= 0.90`).
        const warp = (vnoise(lx * 0.055, wy * 0.055) - 0.5) * 5.0;
        const plateA = Math.abs(Math.sin((lx + warp) * 0.075 + (wy - warp) * 0.042));
        const plateB = Math.abs(Math.cos((lx - warp) * 0.052 - (wy + warp) * 0.068));
        const fissure = Math.min(plateA, plateB);

        // Stepped glacial shelf contour running parallel to the crevasse around x ≈ 78 / 192
        const shelfWave = Math.sin(wy * 0.025) * 4.5 + (vnoise(wy * 0.08, 7.1) - 0.5) * 3.0;
        const westStepX = 78 + shelfWave;
        const eastStepX = 192 - shelfWave;
        const dWestStep = lx - westStepX;
        const dEastStep = eastStepX - lx;

        // Wind-carved directional sastrugi drift wave
        const sastrugiPhase = lx * 0.095 + wy * 0.048 + vnoise(lx * 0.05, wy * 0.05) * 2.8;
        const sastrugi = Math.sin(sastrugiPhase);
        const sastrugiSlope = Math.cos(sastrugiPhase);

        let hex: number;
        if (dWestStep >= 0 && dWestStep < 2.6) {
          // Crisp cast shadow drop-off along stepped west glacial ledge (`V = 0.188 >= 0.14`)
          hex = dWestStep < 1.3 ? S5_DRIFT_SHADOW : pal.baseDeep;
        } else if (dWestStep < 0 && dWestStep > -1.8) {
          hex = S5_SNOW_FLAT_HI;
        } else if (dEastStep >= 0 && dEastStep < 2.2) {
          hex = S5_SNOW_FLAT_HI;
        } else if (dEastStep < 0 && dEastStep > -2.4) {
          hex = dEastStep > -1.2 ? S5_DRIFT_SHADOW : pal.baseDeep;
        } else if (fissure < 0.042) {
          // Dark cobalt ice-plate fracture seam (`V = 0.188..0.251`)
          hex = fissure < 0.02 ? S5_DRIFT_SHADOW : pal.baseDeep;
        } else if (
          fissure < 0.088 &&
          (plateA < plateB
            ? Math.cos((lx + warp) * 0.075 + (wy - warp) * 0.042) > 0
            : Math.sin((lx - warp) * 0.052 - (wy + warp) * 0.068) < 0)
        ) {
          hex = S5_SNOW_FLAT_HI;
        } else if (sastrugi > 0.72 && sastrugiSlope < -0.15) {
          // Leeward crisp sastrugi shadow trough (`V = 0.188 >= 0.14`)
          hex = bayerAt(px, worldRow2x) < (sastrugi - 0.72) * 3.0 ? S5_DRIFT_SHADOW : pal.baseDeep;
        } else {
          const drift =
            0.5 +
            0.22 * Math.sin(lx * 0.036 + wy * 0.019) +
            0.18 * Math.cos(lx * 0.062 - wy * 0.028);
          const windStreak = sastrugi * 0.14;
          const slope = -Math.cos(lx * 0.036 + wy * 0.019) * (sunDir[0] * 0.12 + sunDir[1] * 0.1);
          const micro = (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.1;
          const shade = drift * 0.64 + 0.17 + windStreak + slope + micro;
          hex = pickRamp4(shade, px, worldRow2x, pal.baseDeep, pal.baseDark, pal.baseMid, S5_SNOW_FLAT_HI);
        }

        // Soft bayer transition into arctic staging pads (`citadel ∈ (0.1, 0.55)`)
        if (citadel > 0.1 && citadel < 0.55 && (inLeftPad || inRightPad)) {
          if (bayerAt(px, worldRow2x) < citadel) {
            hex = S5_PAD_MID;
          }
        }
        writePx(out, idx, hex, 255, premultiply);
      }
    }
  }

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
