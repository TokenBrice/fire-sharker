/**
 * Fire Sharker v1.0 — Sector 6 "Sky Citadel 'Otakebi'" Terrain Field (`Sector6SkyField`, `sky_armada`).
 *
 * Pure headless spatial & surface-classification engine (ZERO PixiJS, ZERO DOM).
 * Implements `BiomeTerrainField` with:
 *  - Dual-depth sky (`deepBackdropParallaxRatio: 0.55`, `waterParallaxRatio: 0.65`, `cloud_sea`,
 *    `hasDecorativeTrain: false`, `hasDestructibleBridges: false`, `waterCorridorBounds2x() === null`).
 *  - `seg 0..1`: Open parting cloud sea returning `'cloud_abyss'` everywhere (alpha `0` on `L0c_Terrace`
 *    so `L0a` deep sky strata + `L0b` billowing `cloud_sea` shine through!).
 *  - `seg 2..5`: `transitionWorldY`-anchored Sky Citadel Armored Fortress `'deck'` spanning
 *    `x ∈ [28, 242] px` from `seg 2 transitionWorldY + 40 px` through `seg 5` until
 *    `seg 6 transitionWorldY` — sculpted gunmetal/brass deck plating, armored transverse ribs,
 *    catwalk gratings, central gilded flight spine, and glowing beacon vents (strictly obeying
 *    `S <= 0.45, V <= 0.48`), returning `'deck'` inside `[28, 242]` and `'cloud_abyss'` outside.
 *  - `seg 6..7`: Fortress deck stern tapers cleanly off at `seg 6 transitionWorldY`, receding back
 *    into pure open `'cloud_abyss'` for the Airborne Otakebi finale (**ZERO craters/husks/scorch!**).
 */
import { RENDER_SCALE } from '@content/display';
import type { BiomeSectorId, BiomeThemeDef } from '../biomes';
import { PLAYFIELD_H } from '../palette';
import {
  GORGE_SHADOW_HEX,
  ihash,
  paintDeepGorgeRgba,
  paintWaterRibbonRgba,
  pickRamp4,
  vnoise,
  writePx,
} from './backdropRaster';
import { SCROLL_REWIND_TOLERANCE_PX, screenYToWorldY } from './sectorTerrainField';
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
// Locked Sector 6 Geometry Constants (logical 270×360 playfield px)
// ─────────────────────────────────────────────────────────────────────────────

export const S6_DECK_START_SEG = 2;
export const S6_DECK_END_SEG = 6;
export const S6_DECK_MIN_X = 28;
export const S6_DECK_MAX_X = 242;
export const S6_DECK_START_OFFSET_Y = 40;
/** Deck extends `12 px` north of seg 6 transitionWorldY to absorb max camera-shake vertical margin without a top-edge seam. */
export const S6_DECK_END_OFFSET_Y = 12;
/** Visual tapered prow (south of deckStartWorldY) & stern (north of deckEndWorldY) silhouette cap lengths (logical px). */
const S6_PROW_TAPER_PX = 14;
const S6_STERN_TAPER_PX = 20;

const S6_BRIDGE_KINDS: readonly BridgeKind[] = [];

export class Sector6SkyField implements BiomeTerrainField {
  private sectorId: BiomeSectorId | (string & {});
  private readonly transitions: TerrainTransitionRecord[] = [];
  private deckStartWorldY: number | null = null;
  private deckEndWorldY: number | null = null;
  private lastSegmentIndex = -1;
  private lastScrollPx = -1;
  private ledgerRevision = 0;
  private resetGeneration = 0;
  private pendingResetJump = false;
  private lastTransitionWasJump = false;

  constructor(sectorId: BiomeSectorId | (string & {}) = 'sec_6_sky_citadel') {
    this.sectorId = sectorId;
  }

  get currentSectorId(): BiomeSectorId | (string & {}) {
    return this.sectorId;
  }

  get hasDecorativeTrain(): boolean {
    return false;
  }

  get supportedBridgeKinds(): readonly BridgeKind[] {
    return S6_BRIDGE_KINDS;
  }

  /** Full-width dual-depth sky & billowing cloud sea (`null` spans full `RENDER_W`). */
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

  getDeckStartWorldY(): number | null {
    return this.deckStartWorldY;
  }

  getDeckEndWorldY(): number | null {
    return this.deckEndWorldY;
  }

  setDestroyedBridges(_ids: ReadonlySet<number> | null): void {
    // Sector 6 has zero destructible bridges.
  }

  reset(sectorId?: BiomeSectorId | (string & {})): void {
    if (sectorId !== undefined) this.sectorId = sectorId;
    this.transitions.length = 0;
    this.deckStartWorldY = null;
    this.deckEndWorldY = null;
    this.lastSegmentIndex = -1;
    this.lastScrollPx = -1;
    this.resetGeneration += 1;
    this.pendingResetJump = true;
    this.lastTransitionWasJump = true;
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
        if (segmentIndex >= S6_DECK_START_SEG && segmentIndex < S6_DECK_END_SEG) {
          // Direct entry into deck segments 2..5: entire visible playfield starts on the armored deck.
          this.deckStartWorldY = seededY;
          this.deckEndWorldY = null;
        } else if (segmentIndex >= S6_DECK_END_SEG) {
          // Direct entry into Seg 6..7 (e.g. Otakebi Boss Practice): pure open `'cloud_abyss'`.
          this.deckStartWorldY = null;
          this.deckEndWorldY = seededY;
        }
      }
      this.lastSegmentIndex = segmentIndex;
      this.lastScrollPx = scrollPx;
      return;
    }

    const effectiveScrollPx = Math.max(this.lastScrollPx, scrollPx);

    if (segmentIndex > this.lastSegmentIndex) {
      const isDebugSkip = segmentIndex > this.lastSegmentIndex + 1;
      const transitionWorldY = effectiveScrollPx + PLAYFIELD_H;
      if (isDebugSkip && segmentIndex >= S6_DECK_END_SEG) {
        // Multi-segment debug skip straight to Seg 6..7 finale: open cloud_abyss immediately.
        this.deckStartWorldY = null;
        this.deckEndWorldY = effectiveScrollPx - PLAYFIELD_H;
        for (let s = this.lastSegmentIndex + 1; s <= segmentIndex; s++) {
          this.transitions.push({ segmentIndex: s, transitionWorldY: effectiveScrollPx - PLAYFIELD_H });
        }
        this.lastTransitionWasJump = true;
        this.ledgerRevision += 1;
      } else if (isDebugSkip && segmentIndex >= S6_DECK_START_SEG && this.lastSegmentIndex < S6_DECK_START_SEG) {
        // Multi-segment debug skip straight onto deck segments 2..5
        this.deckStartWorldY = effectiveScrollPx - PLAYFIELD_H;
        for (let s = this.lastSegmentIndex + 1; s <= segmentIndex; s++) {
          this.transitions.push({ segmentIndex: s, transitionWorldY: effectiveScrollPx - PLAYFIELD_H });
        }
        this.lastTransitionWasJump = true;
        this.ledgerRevision += 1;
      } else {
        for (let s = this.lastSegmentIndex + 1; s <= segmentIndex; s++) {
          this.recordTransition(s, transitionWorldY, isDebugSkip);
        }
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
    if (
      this.deckStartWorldY !== null &&
      worldY >= this.deckStartWorldY &&
      (this.deckEndWorldY === null || worldY <= this.deckEndWorldY) &&
      x >= S6_DECK_MIN_X &&
      x <= S6_DECK_MAX_X
    ) {
      return 'deck';
    }
    return 'cloud_abyss';
  }

  findBridgeNear(): TerrainBridgeAnchor | null {
    return null;
  }

  queryBridgesInWorldYRange(
    _minWorldY: number,
    _maxWorldY: number,
    out: TerrainBridgeAnchor[],
  ): number {
    out.length = 0;
    return 0;
  }

  queryCanopiesNear(
    _screenX: number,
    _screenY: number,
    _scrollPx: number,
    _radiusPx: number,
    out: TerrainStamp[],
  ): number {
    out.length = 0;
    return 0;
  }

  queryCanopiesInWorldYRange(
    _minWorldY: number,
    _maxWorldY: number,
    out: TerrainStamp[],
  ): number {
    out.length = 0;
    return 0;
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
    const deckStart = this.deckStartWorldY;
    const deckEnd = this.deckEndWorldY;

    for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
      const bufRow = toroidal
        ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight
        : maxWorldRow2x - worldRow2x;
      if (bufRow < 0 || bufRow >= bufferHeight) continue;

      const wy = (worldRow2x + 0.5) / RENDER_SCALE;
      const rowOffset = bufRow * width * 4;

      // Fast path: Seg 0..1 parting cloud sea OR Seg 6..7 open cloud_abyss past tapered stern -> pure alpha 0!
      if (
        deckStart === null ||
        wy < deckStart - S6_PROW_TAPER_PX ||
        (deckEnd !== null && wy > deckEnd + S6_STERN_TAPER_PX)
      ) {
        out.fill(0, rowOffset, rowOffset + width * 4);
        continue;
      }

      // Compute horizontal deck envelope (full [28, 242] on deck body, sculpted taper on prow & stern caps)
      let minX = S6_DECK_MIN_X;
      let maxX = S6_DECK_MAX_X;
      let isProwCap = false;
      let isSternCap = false;

      if (wy < deckStart) {
        // Tapered armored fortress bow prow scrolling into view at seg 2 transitionWorldY + 40
        const t = (deckStart - wy) / S6_PROW_TAPER_PX; // 0 at deckStart -> 1 at tip
        const inset = t * 56;
        minX = S6_DECK_MIN_X + inset;
        maxX = S6_DECK_MAX_X - inset;
        isProwCap = true;
      } else if (deckEnd !== null && wy > deckEnd) {
        // Tapered armored fortress stern receding cleanly into open cloud_abyss at seg 6 transitionWorldY
        const t = (wy - deckEnd) / S6_STERN_TAPER_PX; // 0 at deckEnd -> 1 at stern tip
        const inset = t * 64;
        minX = S6_DECK_MIN_X + inset;
        maxX = S6_DECK_MAX_X - inset;
        isSternCap = true;
      }

      const relY = wy - deckStart;
      const ribMod = ((Math.floor(relY) % 48) + 48) % 48;
      const isTransverseRib = ribMod < 4;
      const isBeaconBand = ribMod >= 22 && ribMod <= 26;
      const isRunwayDash = (((Math.floor(relY) % 24) + 24) % 24) < 12;

      for (let px = 0; px < width; px++) {
        const idx = rowOffset + px * 4;
        const lx = (px + 0.5) / RENDER_SCALE;

        // Outside fortress silhouette: subtle drop shadow on starboard/east cloud edge, pure alpha 0 elsewhere
        if (lx < minX || lx > maxX) {
          if (lx > maxX && lx <= maxX + 6.0) {
            const alpha = Math.round((1 - (lx - maxX) / 6.0) * 140);
            writePx(out, idx, GORGE_SHADOW_HEX, alpha, premultiply);
          } else {
            out[idx] = 0;
            out[idx + 1] = 0;
            out[idx + 2] = 0;
            out[idx + 3] = 0;
          }
          continue;
        }

        // 1. Tapered stern/prow armored bulkhead trim & thruster vents
        if (isSternCap || isProwCap) {
          const distEdge = Math.min(lx - minX, maxX - lx);
          if (distEdge < 3.5) {
            writePx(out, idx, lx < 135 ? pal.structHi : pal.structDark, 255, premultiply);
            continue;
          }
          if (isSternCap && wy > deckEnd! + 6 && wy < deckEnd! + 15 && (Math.abs(lx - 105) < 8 || Math.abs(lx - 165) < 8)) {
            // Stern recessed thruster exhaust vents
            const ventCore = Math.abs(lx - 105) < 4 || Math.abs(lx - 165) < 4;
            writePx(out, idx, ventCore ? pal.waterLight : pal.structDark, 255, premultiply);
            continue;
          }
          const grain = (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.2;
          const hex = pickRamp4(0.42 + grain, px, worldRow2x, pal.structDark, pal.structMid, pal.structDeck, pal.structHi);
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // 2. Outer armored gunwales & brass trim rails (`x ∈ [28..35]` & `[235..242]`)
        const distWall = Math.min(lx - S6_DECK_MIN_X, S6_DECK_MAX_X - lx);
        if (distWall < 7.0) {
          if (distWall < 1.5) {
            writePx(out, idx, lx < 135 ? pal.structHi : pal.structDark, 255, premultiply);
          } else if (distWall >= 4.5 && distWall < 6.0) {
            // Subtle muted gilded brass gunwale stripe (`roadMark`: V=0.459, S=0.154)
            writePx(out, idx, (Math.floor(relY / 16) & 1) === 0 ? pal.roadMark : pal.accentRust, 255, premultiply);
          } else {
            const crenel = (Math.floor(relY / 12) & 1) === 0;
            writePx(out, idx, crenel ? pal.structDeck : pal.structDark, 255, premultiply);
          }
          continue;
        }

        // 3. Recessed steel catwalk gratings (`x ∈ [62..74]` & `[196..208]`)
        const inCatwalk = (lx >= 62 && lx <= 74) || (lx >= 196 && lx <= 208);
        if (inCatwalk) {
          const isRail = lx < 63.5 || (lx > 72.5 && lx < 135) || (lx >= 135 && lx < 197.5) || lx > 206.5;
          if (isRail) {
            writePx(out, idx, pal.structHi, 255, premultiply);
          } else if (isBeaconBand && ((lx >= 65 && lx <= 71) || (lx >= 199 && lx <= 205))) {
            // Glowing fortress beacon vents (strictly palette-law safe `sunTint` / `waterLight`)
            writePx(out, idx, ribMod === 24 ? pal.sunTint : pal.waterLight, 255, premultiply);
          } else {
            const grateSlot = ((px & 3) < 2) && ((worldRow2x & 3) < 2);
            writePx(out, idx, grateSlot ? pal.roadDark : pal.structMid, 255, premultiply);
          }
          continue;
        }

        // 4. Armored transverse citadel hull ribs (every 48 logical px)
        if (isTransverseRib) {
          const hex =
            ribMod === 0
              ? pal.structDark
              : ribMod === 1
                ? pal.structHi
                : (Math.floor(lx / 14) & 1) === 0
                  ? pal.structDeck
                  : pal.structMid;
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // 5. Central gilded citadel flight runway spine (`x ∈ [122..148]`)
        if (lx >= 122 && lx <= 148) {
          const absCenter = Math.abs(lx - 135);
          if (absCenter > 11.5) {
            writePx(out, idx, pal.structDark, 255, premultiply);
          } else if (absCenter < 0.8 && isRunwayDash) {
            writePx(out, idx, pal.roadMark, 255, premultiply);
          } else if (isBeaconBand && absCenter >= 7.5 && absCenter <= 10.5) {
            writePx(out, idx, ribMod === 24 ? pal.sunTint : pal.accentRust, 255, premultiply);
          } else {
            const grain = (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.2;
            const hex = pickRamp4(0.42 + grain, px, worldRow2x, pal.roadDark, pal.roadMid, pal.roadLight, pal.structDeck);
            writePx(out, idx, hex, 255, premultiply);
          }
          continue;
        }

        // 6. Sculpted gunmetal & riveted brass armored fortress deck plating
        const panelW = 56;
        const panelH = 48;
        const pxMod = ((px % panelW) + panelW) % panelW;
        const pyMod = ((worldRow2x % panelH) + panelH) % panelH;
        if (pxMod <= 1 || pyMod <= 1) {
          writePx(out, idx, pal.structDark, 255, premultiply);
          continue;
        }
        if (pxMod === 2 || pyMod === panelH - 1) {
          writePx(out, idx, pal.structHi, 255, premultiply);
          continue;
        }
        // Corner rivets
        const nearX = (pxMod >= 5 && pxMod <= 7) || (pxMod >= panelW - 8 && pxMod <= panelW - 6);
        const nearY = (pyMod >= 5 && pyMod <= 7) || (pyMod >= panelH - 8 && pyMod <= panelH - 6);
        if (nearX && nearY) {
          writePx(out, idx, pxMod === 5 || pyMod === 5 ? pal.structHi : pal.structDark, 255, premultiply);
          continue;
        }

        const panelCellX = Math.floor(px / panelW);
        const panelCellY = Math.floor(worldRow2x / panelH);
        const panelTone = (ihash(panelCellX * 13 + 5, panelCellY * 17 + 3) - 0.5) * 0.24;
        const grain = (vnoise(lx * 0.14, wy * 0.14) - 0.5) * 0.22 + (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.1;
        const hex = pickRamp4(0.46 + panelTone + grain, px, worldRow2x, pal.structDark, pal.structMid, pal.structDeck, pal.structHi);
        writePx(out, idx, hex, 255, premultiply);
      }
    }
  }

  private recordTransition(segmentIndex: number, transitionWorldY: number, isJump: boolean): void {
    this.transitions.push({ segmentIndex, transitionWorldY });
    if (segmentIndex === S6_DECK_START_SEG && this.deckStartWorldY === null) {
      this.deckStartWorldY = transitionWorldY + S6_DECK_START_OFFSET_Y;
    }
    if (segmentIndex === S6_DECK_END_SEG && this.deckEndWorldY === null) {
      this.deckEndWorldY = transitionWorldY + S6_DECK_END_OFFSET_Y;
    }
    this.lastTransitionWasJump = isJump;
    this.ledgerRevision += 1;
  }
}
