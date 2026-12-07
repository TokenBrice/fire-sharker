/**
 * Fire Sharker v0.4 — Sector 6 "Sky Citadel 'Otakebi'" Terrain Field (`Sector6SkyField`, `sky_armada`).
 *
 * Pure headless spatial & surface-classification engine (ZERO PixiJS, ZERO DOM).
 * Implements `BiomeTerrainField` with:
 *  - Dual-depth sky (`deepBackdropParallaxRatio: 0.55`, `waterParallaxRatio: 0.65`, `cloud_sea`,
 *    `hasDecorativeTrain: false`, `hasDestructibleBridges: false`, `waterCorridorBounds2x() === null`).
 *  - `seg 0..1`: Open parting cloud sea returning `'cloud_abyss'` everywhere (`alpha === 0` everywhere on
 *    `L0c_Terrace` so `L0a` deep sky strata + distant airships & `L0b` billowing `cloud_sea` shine through!).
 *  - `seg 2..4`: Monumental `transitionWorldY`-anchored Sky Citadel Armored Flight `'deck'` spanning
 *    `x ∈ [28, 242] px` from `seg 2 transitionWorldY + 40 px` through `seg 4`, tapering off during
 *    `seg 5` ("Aft Deck Breakaway") at `seg 5 transitionWorldY + 12 px` (`+ 20 px` stern cap) so the
 *    entire stern runout & all deck props exit the viewport BEFORE `seg 6` begins:
 *      - Twin carrier launch catapult tracks (`x = 96, 174`) with louvered jet blast deflectors
 *      - Recessed hangar elevator bays revealing docked fighter silhouettes (`[42..64]` & `[206..228]`)
 *      - Warm amber-gold runway guide-light strips along the central flight spine (`[122..148]`)
 *      - Beveled armored wing-root sponsons with brass trim & cast drop shadows
 *      - Glowing recessed coolant turbine shafts (`x = 78, 192`)
 *      - Emits `'deck_pylon'` & `'aerial_arch'` `L0d` biome prop stamps strictly on the active deck!
 *  - `seg 6..7` (both campaign progression AND direct Boss Practice jump): pure `alpha === 0` on
 *    `L0c_Terrace`, `0` visible `L0d` stamps, and `'cloud_abyss'` everywhere from frame 0 of `seg 6`!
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
import {
  SCROLL_REWIND_TOLERANCE_PX,
  screenYToWorldY,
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
// Locked Sector 6 Geometry Constants (logical 270×360 playfield px)
// ─────────────────────────────────────────────────────────────────────────────

export const S6_DECK_START_SEG = 2;
/** Stern breakaway begins at Seg 5 ("Aft Deck Breakaway") so stern + props finish scrolling off before Seg 6 frame 0. */
export const S6_DECK_END_SEG = 5;
export const S6_DECK_MIN_X = 28;
export const S6_DECK_MAX_X = 242;
export const S6_DECK_START_OFFSET_Y = 40;
/** Deck extends `12 px` north of seg 5 transitionWorldY to absorb max camera-shake vertical margin without a Seg 4→5 seam. */
export const S6_DECK_END_OFFSET_Y = 12;
/** Visual tapered prow (south of deckStartWorldY) & stern (north of deckEndWorldY) silhouette cap lengths (logical px). */
const S6_PROW_TAPER_PX = 14;
const S6_STERN_TAPER_PX = 20;

const S6_BRIDGE_KINDS: readonly BridgeKind[] = [];

/** Test whether `(dx, dy)` falls inside a miniature docked fighter silhouette inside a recessed hangar bay. */
function isDockedFighterPixel(dx: number, dy: number): 0 | 1 | 2 {
  const adx = Math.abs(dx);
  // Nose & fuselage spine
  if (adx <= 1.6 && dy >= -11 && dy <= 10) {
    if (dy >= -6 && dy <= -1 && adx <= 1.0) return 2; // canopy glint
    return 1;
  }
  // Swept delta wings
  if (dy >= -2 && dy <= 5) {
    const wingSpan = 7.5 - Math.abs(dy - 2) * 1.15;
    if (adx <= wingSpan) return 1;
  }
  // Twin tail stabilizers
  if (dy >= 7 && dy <= 10 && adx <= 4.2) return 1;
  return 0;
}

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
          this.deckStartWorldY = seededY;
          this.deckEndWorldY = null;
        } else if (segmentIndex >= S6_DECK_END_SEG) {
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
        this.deckStartWorldY = null;
        this.deckEndWorldY = effectiveScrollPx - PLAYFIELD_H;
        for (let s = this.lastSegmentIndex + 1; s <= segmentIndex; s++) {
          this.transitions.push({ segmentIndex: s, transitionWorldY: effectiveScrollPx - PLAYFIELD_H });
        }
        this.lastTransitionWasJump = true;
        this.ledgerRevision += 1;
      } else if (isDebugSkip && segmentIndex >= S6_DECK_START_SEG && this.lastSegmentIndex < S6_DECK_START_SEG) {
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
    // Strictly ZERO L0d stamps on Seg 0..1 or Seg 6..7 open cloud_abyss!
    if (this.deckStartWorldY === null) return 0;
    const minDeckY = this.deckStartWorldY + 20;
    const maxDeckY = this.deckEndWorldY !== null ? this.deckEndWorldY - 12 : Number.POSITIVE_INFINITY;
    if (maxWorldY < minDeckY || minWorldY > maxDeckY) return 0;

    const spacing = 112;
    const firstIdx = Math.max(0, Math.floor((Math.max(minWorldY, minDeckY) - this.deckStartWorldY - 20) / spacing));
    const lastIdx = Math.floor((Math.min(maxWorldY, maxDeckY) - this.deckStartWorldY + 20) / spacing);
    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const wy = this.deckStartWorldY + 32 + idx * spacing;
      if (wy < minDeckY || wy > maxDeckY || wy + 18 < minWorldY || wy - 18 > maxWorldY) continue;
      const variant: 0 | 1 = (idx & 1) === 0 ? 0 : 1;
      // Twin port & starboard gunwale `deck_pylon` communications towers & dorsal trusses
      out.push({ id: idx * 3 + 1, worldY: wy, x: 35, radius: 10, variant, kind: 'deck_pylon' });
      out.push({ id: idx * 3 + 2, worldY: wy, x: 235, radius: 10, variant: variant === 0 ? 1 : 0, kind: 'deck_pylon' });

      // Alternating `aerial_arch` armored buttress overhangs framing the catapult deck shoulders
      const archWy = wy + 56;
      if (archWy >= minDeckY && archWy <= maxDeckY && archWy + 18 >= minWorldY && archWy - 18 <= maxWorldY) {
        const archX = (idx & 1) === 0 ? 52 : 218;
        out.push({ id: idx * 3 + 3, worldY: archWy, x: archX, radius: 12, variant, kind: 'aerial_arch' });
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
        const t = (deckStart - wy) / S6_PROW_TAPER_PX;
        const inset = t * 56;
        minX = S6_DECK_MIN_X + inset;
        maxX = S6_DECK_MAX_X - inset;
        isProwCap = true;
      } else if (deckEnd !== null && wy > deckEnd) {
        const t = (wy - deckEnd) / S6_STERN_TAPER_PX;
        const inset = t * 64;
        minX = S6_DECK_MIN_X + inset;
        maxX = S6_DECK_MAX_X - inset;
        isSternCap = true;
      }

      const relY = wy - deckStart;
      const ribMod = ((Math.floor(relY) % 48) + 48) % 48;
      const isTransverseRib = ribMod < 4;
      const isRunwayDash = (((Math.floor(relY) % 24) + 24) % 24) < 12;
      const guideLightMod = ((Math.floor(relY) % 16) + 16) % 16;
      const isGuideLight = guideLightMod >= 5 && guideLightMod <= 9;

      // Periodic deck set-piece zones (catapult deflectors, hangar elevator bays, coolant turbines)
      const catMod = ((relY % 96) + 96) % 96;
      const inBlastDeflectorY = catMod >= 12 && catMod <= 24;
      const turbineDy = catMod - 64;
      const hangarMod = ((relY % 128) + 128) % 128;
      const inHangarBayY = hangarMod >= 28 && hangarMod <= 76;
      const hangarDy = hangarMod - 52;
      const sponsonMod = ((relY % 80) + 80) % 80;
      const inSponsonBlock = sponsonMod >= 14 && sponsonMod <= 66;

      for (let px = 0; px < width; px++) {
        const idx = rowOffset + px * 4;
        const lx = (px + 0.5) / RENDER_SCALE;

        // Outside fortress silhouette: crisp starboard drop shadow onto cloud sea, pure alpha 0 elsewhere
        if (lx < minX || lx > maxX) {
          if (lx > maxX && lx <= maxX + 7.5) {
            const alpha = Math.round((1 - (lx - maxX) / 7.5) * 150);
            writePx(out, idx, GORGE_SHADOW_HEX, alpha, premultiply);
          } else {
            out[idx] = 0;
            out[idx + 1] = 0;
            out[idx + 2] = 0;
            out[idx + 3] = 0;
          }
          continue;
        }

        // 1. Tapered stern/prow armored bulkhead trim & thruster exhaust vents
        if (isSternCap || isProwCap) {
          const distEdge = Math.min(lx - minX, maxX - lx);
          if (distEdge < 3.5) {
            writePx(out, idx, lx < 135 ? pal.structHi : pal.structDark, 255, premultiply);
            continue;
          }
          if (
            isSternCap &&
            wy > deckEnd! + 6 &&
            wy < deckEnd! + 15 &&
            (Math.abs(lx - 105) < 8 || Math.abs(lx - 165) < 8)
          ) {
            const ventCore = Math.abs(lx - 105) < 4 || Math.abs(lx - 165) < 4;
            writePx(out, idx, ventCore ? pal.waterLight : pal.structDark, 255, premultiply);
            continue;
          }
          const grain = (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.2;
          const hex = pickRamp4(0.42 + grain, px, worldRow2x, pal.structDark, pal.structMid, pal.structDeck, pal.structHi);
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        // 2. Beveled Armored Wing-Root Sponsons & Brass Gunwales (`x ∈ [28..40]` & `[230..242]`)
        const distWall = Math.min(lx - S6_DECK_MIN_X, S6_DECK_MAX_X - lx);
        if (distWall < 12.0) {
          const onWest = lx < 135;
          if (distWall < 1.8) {
            writePx(out, idx, onWest ? pal.structHi : pal.structDark, 255, premultiply);
          } else if (distWall < 5.0) {
            // Sloped armored wing-root sponson bevel
            const sponsonTone = inSponsonBlock ? (onWest ? pal.structDeck : pal.structMid) : pal.structDark;
            writePx(out, idx, sponsonTone, 255, premultiply);
          } else if (distWall < 6.6) {
            // Gilded brass gunwale trim rail (strictly audited `roadMark` / `accentRust`)
            writePx(out, idx, (Math.floor(relY / 14) & 1) === 0 ? pal.roadMark : pal.accentRust, 255, premultiply);
          } else if (distWall < 9.5) {
            // Cast deck shadow inboard of raised sponson parapet
            writePx(out, idx, onWest ? pal.roadDark : pal.structMid, 255, premultiply);
          } else {
            writePx(out, idx, pal.structDeck, 255, premultiply);
          }
          continue;
        }

        // 3. Recessed Hangar Elevator Bays Revealing Docked Fighter Silhouettes (`[42..64]` & `[206..228]`)
        const inLeftHangar = inHangarBayY && lx >= 42 && lx <= 64;
        const inRightHangar = inHangarBayY && lx >= 206 && lx <= 228;
        if (inLeftHangar || inRightHangar) {
          const hMinX = inLeftHangar ? 42 : 206;
          const hMaxX = inLeftHangar ? 64 : 228;
          const hCx = (hMinX + hMaxX) * 0.5;
          const isCoaming = lx < hMinX + 2.0 || lx > hMaxX - 2.0 || hangarMod < 30.0 || hangarMod > 74.0;
          if (isCoaming) {
            const stripe = ((px + worldRow2x) & 7) < 4;
            writePx(out, idx, stripe ? pal.roadMark : pal.structDark, 255, premultiply);
            continue;
          }
          // Recessed shadow along west/north walls of the elevator pit
          if (lx < hMinX + 4.0 || hangarMod > 71.0) {
            writePx(out, idx, pal.baseDeep, 255, premultiply);
            continue;
          }
          // Docked interceptor silhouette inside the lower hangar bay
          const fighterHit = isDockedFighterPixel(lx - hCx, hangarDy);
          if (fighterHit === 2) {
            writePx(out, idx, pal.sunTint, 255, premultiply);
          } else if (fighterHit === 1) {
            writePx(out, idx, lx < hCx ? pal.structHi : pal.structDeck, 255, premultiply);
          } else {
            // Dark recessed hangar deck floor grid
            const grid = (px % 12 === 0) || (worldRow2x % 12 === 0);
            writePx(out, idx, grid ? pal.structDark : pal.roadDark, 255, premultiply);
          }
          continue;
        }

        // 4. Glowing Recessed Coolant Turbine Shafts (`x = 78` & `x = 192`, `catMod` centered at `64`)
        const dTurbL = Math.hypot(lx - 78, turbineDy);
        const dTurbR = Math.hypot(lx - 192, turbineDy);
        const dTurb = Math.min(dTurbL, dTurbR);
        if (dTurb <= 9.5) {
          const tCx = dTurbL < dTurbR ? 78 : 192;
          if (dTurb > 7.8) {
            writePx(out, idx, lx < tCx ? pal.structHi : pal.structDark, 255, premultiply);
          } else if (dTurb < 2.6) {
            writePx(out, idx, pal.structMid, 255, premultiply);
          } else {
            // 6-blade shadowed impeller rotor over muted cyan-slate coolant core glow
            const ang = Math.atan2(turbineDy, lx - tCx);
            const blade = Math.sin(ang * 6) > 0.25;
            writePx(out, idx, blade ? pal.roadDark : dTurb < 5.4 ? pal.waterLight : pal.shallowWater, 255, premultiply);
          }
          continue;
        }

        // 5. Twin Carrier Launch Catapult Tracks (`x = 96` & `x = 174`, ±6 px) with Jet Blast Deflectors
        const dCatL = Math.abs(lx - 96);
        const dCatR = Math.abs(lx - 174);
        const dCat = Math.min(dCatL, dCatR);
        if (dCat <= 6.2) {
          if (inBlastDeflectorY && dCat <= 5.6) {
            // Angled louvered jet blast deflector plate behind catapult launch point
            const isFrame = dCat > 4.6 || catMod < 13.5 || catMod > 22.5;
            const isLouver = (Math.floor(catMod) & 1) === 0;
            writePx(out, idx, isFrame ? pal.structDark : isLouver ? pal.structHi : pal.accentRust, 255, premultiply);
          } else if (dCat < 1.1) {
            // Recessed catapult shuttle slot
            writePx(out, idx, pal.baseDeep, 255, premultiply);
          } else if (dCat < 2.4) {
            // Machined steel catapult launch rail
            writePx(out, idx, (Math.floor(relY) & 7) < 2 ? pal.roadMark : pal.structHi, 255, premultiply);
          } else if (dCat > 5.0) {
            writePx(out, idx, pal.structDark, 255, premultiply);
          } else {
            // Catapult deck runway strip with guide chevrons
            const notch = (((Math.floor(relY) % 16) + 16) % 16) < 3;
            writePx(out, idx, notch ? pal.structMid : pal.roadMid, 255, premultiply);
          }
          continue;
        }

        // 6. Central Gilded Flight Runway Spine (`x ∈ [122..148]`) + Warm Amber-Gold Guide-Light Strips
        if (lx >= 122 && lx <= 148) {
          const absCenter = Math.abs(lx - 135);
          if (absCenter > 11.5) {
            writePx(out, idx, pal.structDark, 255, premultiply);
          } else if (absCenter >= 8.2 && absCenter <= 10.6) {
            // Continuous warm amber-gold runway guide-light strips (strictly palette-law safe `sunTint` / `roadMark` / `accentRust`)
            if (isGuideLight) {
              writePx(out, idx, guideLightMod === 7 ? pal.sunTint : pal.roadMark, 255, premultiply);
            } else {
              writePx(out, idx, pal.roadDark, 255, premultiply);
            }
          } else if (absCenter < 1.0 && isRunwayDash) {
            writePx(out, idx, pal.roadMark, 255, premultiply);
          } else if (ribMod >= 22 && ribMod <= 26 && absCenter >= 3.0 && absCenter <= 6.5) {
            // Runway distance threshold bars
            writePx(out, idx, pal.roadMark, 255, premultiply);
          } else {
            const grain = (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.2;
            const hex = pickRamp4(0.42 + grain, px, worldRow2x, pal.roadDark, pal.roadMid, pal.roadLight, pal.structDeck);
            writePx(out, idx, hex, 255, premultiply);
          }
          continue;
        }

        // 7. Armored transverse citadel hull ribs (every 48 logical px)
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

        // 8. Sculpted gunmetal & riveted brass armored fortress deck plating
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
