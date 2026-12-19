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
import type { BiomeSectorId } from '../biomes';
import { PLAYFIELD_H } from '../palette';
import {
  SCROLL_REWIND_TOLERANCE_PX,
  screenYToWorldY,
  type BiomeTerrainField,
  type BridgeKind,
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
    // Strictly ZERO L0d stamps on Seg 0..1 or Seg 6..7 open cloud_abyss (even when a fast
    // Seg 5 elastic clear scrolls < PLAYFIELD_H before Seg 6 frame 0).
    if (this.deckStartWorldY === null || this.lastSegmentIndex > S6_DECK_END_SEG) return 0;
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
