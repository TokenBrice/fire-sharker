/**
 * Fire Sharker v1.0 — Sector 5 "Frostbound Perimeter" Terrain Field (`Sector5ArcticField`, `arctic_citadel`).
 *
 * Pure headless spatial & surface-classification engine (ZERO PixiJS, ZERO DOM).
 * Implements `BiomeTerrainField` with:
 *  - Twilight snow flats strictly obeying `V ∈ [0.25, 0.42]` (and `S <= 0.45`) with fractured
 *    glacial ice-plates, thin `baseHi` (`V <= 0.48`) frost rims along crevasse cliff edges, and
 *    armored arctic perimeter staging pads (`'concrete'`) on flanking shelves `x ∈ [20, 102]` and
 *    `x ∈ [168, 250] px` (100% solid `'ice'` / `'concrete'` across all segments & elastic transits).
 *  - Central dark-cobalt glacial crevasse corridor (`'water'`, `waterCorridorBounds2x = { minX2x: 224, maxX2x: 316 }`)
 *    strictly inside `x ∈ [112, 158] px` — completely disjoint from all S5 ground spawn lanes
 *    `x ∈ [32, 96]` and `[174, 238] px`.
 *  - Destructible `ice_truss` steel/frost bridges spanning the central crevasse (intact → `'bridge'`,
 *    destroyed center `relX ∈ (0.27, 0.73)` → `'water'`, surviving abutments → `'bridge'`).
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
 * Twilight snow-flat upper cap swatch (`R=76, G=94, B=107` → `H = 205°, S = 0.290 <= 0.45, V = 0.4196 <= 0.42`).
 * Guarantees every pixel on S5 twilight snow flats strictly obeys `0.25 <= V <= 0.42`,
 * leaving `pal.baseHi` (`V = 0.478 <= 0.48`) strictly for thin glacial cliff rims!
 */
const S5_SNOW_FLAT_HI = 0x4c5e6b;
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
    const minY = worldY - radiusPx - 12;
    const maxY = worldY + radiusPx + 12;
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
    // Sparse crystalline ice-spire accents strictly along far outer glacial walls (< 15 or > 255)
    const spacing = 112;
    const firstIdx = Math.max(0, Math.floor((minWorldY - 10) / spacing));
    const lastIdx = Math.floor((maxWorldY + 10) / spacing);
    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const wy = idx * spacing + 48;
      if (wy + 10 < minWorldY || wy - 10 > maxWorldY) continue;
      const side = (idx & 1) === 0 ? -1 : 1;
      const x = side < 0 ? 10 + Math.round(ihash(idx, 31) * 4) : 256 + Math.round(ihash(idx, 43) * 4);
      const variant: 0 | 1 = (idx & 2) === 0 ? 0 : 1;
      out.push({ id: idx + 1, worldY: wy, x, radius: 8, variant, kind: 'ice_spire' });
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

          // Beveled glacial cliff wall with thin `baseHi` (`V <= 0.48`) frost rim right at the lip!
          const onWest = lx <= wLeft;
          const distToLip = onWest ? wLeft - lx : lx - wRight;
          const wallW = Math.max(0.5, onWest ? wLeft - cliffLeft : cliffRight - wRight);
          const t = distToLip / wallW;
          const strata = (vnoise(lx * 0.34, wy * 0.2) - 0.5) * 0.26;

          let hex: number;
          if (distToLip < 0.85) {
            // Crisp thin `baseHi` sunlit ice rim along the crevasse drop-off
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

        // 3. Armored arctic perimeter concrete staging pads (Seg 5..7 on flanking shelves [30..98] & [172..240])
        const inLeftPad = lx >= 30 && lx <= 98;
        const inRightPad = lx >= 172 && lx <= 240;
        if (citadel >= 0.55 && (inLeftPad || inRightPad)) {
          const padLocalX = inLeftPad ? lx - 30 : lx - 172;
          const slab = 64;
          const sx = ((px % slab) + slab) % slab;
          const sy = ((worldRow2x % slab) + slab) % slab;
          const isOuterTrim = padLocalX < 2.2 || padLocalX > 65.8;
          if (isOuterTrim) {
            writePx(out, idx, S5_PAD_SEAM, 255, premultiply);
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
          // Recessed frost-dusted tarmac seam & subtle snowdrift dust
          const grain = (vnoise(lx * 0.14, wy * 0.14) - 0.5) * 0.24 + (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.12;
          const hex = pickRamp4(0.46 + grain, px, worldRow2x, S5_PAD_SEAM, S5_PAD_DARK, S5_PAD_MID, S5_PAD_LIGHT);
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // 4. Twilight Snow Flats & Fractured Glacial Ice-Plates (STRICTLY V ∈ [0.25, 0.42], S <= 0.45!)
        // Coarse polygonal ice-plate fracture field via two oblique wave lattices + noise warp
        const warp = (vnoise(lx * 0.055, wy * 0.055) - 0.5) * 5.0;
        const plateA = Math.abs(Math.sin((lx + warp) * 0.075 + (wy - warp) * 0.042));
        const plateB = Math.abs(Math.cos((lx - warp) * 0.052 - (wy + warp) * 0.068));
        const fissure = Math.min(plateA, plateB);

        let hex: number;
        if (fissure < 0.042) {
          // Dark cobalt ice-plate fracture seam (V = 0.251)
          hex = pal.baseDeep;
        } else if (fissure < 0.088 && (plateA < plateB ? Math.cos((lx + warp) * 0.075 + (wy - warp) * 0.042) > 0 : Math.sin((lx - warp) * 0.052 - (wy + warp) * 0.068) < 0)) {
          // Sunlit fractured plate bevel lip strictly capped at V = 0.420!
          hex = S5_SNOW_FLAT_HI;
        } else {
          const drift =
            0.5 +
            0.22 * Math.sin(lx * 0.036 + wy * 0.019) +
            0.18 * Math.cos(lx * 0.062 - wy * 0.028);
          const windStreak = Math.sin(lx * 0.14 + wy * 0.08 + vnoise(lx * 0.06, wy * 0.06) * 2.2) * 0.11;
          const slope = -Math.cos(lx * 0.036 + wy * 0.019) * (sunDir[0] * 0.12 + sunDir[1] * 0.1);
          const micro = (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.1;
          const shade = drift * 0.65 + 0.16 + windStreak + slope + micro;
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
