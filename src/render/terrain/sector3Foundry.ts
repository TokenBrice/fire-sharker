/**
 * Fire Sharker v1.0 — Sector 3 "Foundry Rail Corridor" Terrain Field (`Sector3FoundryField`, `iron_rail`).
 *
 * Pure headless spatial & surface-classification engine (ZERO PixiJS, ZERO DOM).
 * Implements `BiomeTerrainField` with:
 *  - Industrial riveted iron-deck floor (`'concrete'`) across `x ∈ (34, 236)`
 *  - Dual side `'slag'` lava troughs strictly confined to `x ∈ [0, 34]` and `[236, 270] px`
 *    (post-shader & raw slag `S <= 0.44, V <= 0.48`, `waterCorridorBounds2x` covering both troughs)
 *  - 3 continuous vertical steel `'rail'` tracks across ALL segments at:
 *      - Track 0: `x = 68`  (`[60, 76]`)
 *      - Track 1: `x = 135` (`[127, 143]`)
 *      - Track 2: `x = 202` (`[194, 210]`)
 *  - Overhead destructible `slag_gantry` bridges spanning over the side slag troughs
 *    (destroyed center returns `'slag'`, strictly clear of `[44, 226]` and all 3 rail tracks!)
 *  - `hasDecorativeTrain: false` (actual combat train cars spawn as sim enemies!).
 */
import { RENDER_SCALE, RENDER_W } from '@content/display';
import type { BiomeSectorId, BiomeThemeDef } from '../biomes';
import { PLAYFIELD_H, V03_LIVING } from '../palette';
import {
  GORGE_SHADOW_HEX,
  WATER_BUF_H,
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
// Locked Sector 3 Geometry Constants (logical 270×360 playfield px)
// ─────────────────────────────────────────────────────────────────────────────

export const S3_SLAG_LEFT_MAX_X = 34;
export const S3_SLAG_RIGHT_MIN_X = 236;

export const S3_RAIL_TRACK_CENTERS: readonly [68, 135, 202] = [68, 135, 202];
export const S3_RAIL_HALF_WIDTH = 8; // [60..76], [127..143], [194..210]

/** Slag gantry bridge centers over left [0..38] and right [232..270] slag channels (disjoint from [44..226]). */
const S3_GANTRY_LEFT_X = 19;
const S3_GANTRY_RIGHT_X = 251;

const S3_BRIDGE_KINDS: readonly BridgeKind[] = ['slag_gantry'];
const S3_WATER_CORRIDOR_2X: WaterCorridorBounds2x = { minX2x: 0, maxX2x: RENDER_W };

export class Sector3FoundryField implements BiomeTerrainField {
  private sectorId: BiomeSectorId | (string & {});
  private readonly transitions: TerrainTransitionRecord[] = [];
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

  paintDeepBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply = false): void {
    paintDeepGorgeRgba(out, theme, premultiply);
  }

  paintWaterBackdrop(out: Uint8ClampedArray, theme: BiomeThemeDef, premultiply = false): void {
    paintWaterRibbonRgba(out, theme, premultiply);
    // Add subtle concentric molten slag bubbles strictly inside the side troughs using audited pal.* (S <= 0.44)
    const pal = theme.palette;
    const leftMax2x = S3_SLAG_LEFT_MAX_X * RENDER_SCALE;
    const rightMin2x = S3_SLAG_RIGHT_MIN_X * RENDER_SCALE;
    const bubbleCount = 14;
    for (let i = 0; i < bubbleCount; i++) {
      const onRight = (i & 1) === 1;
      const bx = onRight
        ? rightMin2x + 12 + Math.floor(ihash(i, 31) * (RENDER_W - rightMin2x - 24))
        : 12 + Math.floor(ihash(i, 17) * (leftMax2x - 24));
      const by = Math.floor(((i + 0.5) / bubbleCount) * WATER_BUF_H);
      const r = 5 + Math.floor(ihash(i, 53) * 5);
      for (let dy = -r; dy <= r; dy++) {
        const y = ((by + dy) % WATER_BUF_H + WATER_BUF_H) % WATER_BUF_H;
        const rowOff = y * RENDER_W * 4;
        for (let dx = -r; dx <= r; dx++) {
          const x = bx + dx;
          if (x < 0 || x >= RENDER_W) continue;
          const dist = Math.hypot(dx, dy);
          if (dist > r) continue;
          const idx = rowOff + x * 4;
          if (dist >= r - 1.4) {
            writePx(out, idx, pal.waterFoam, 246, premultiply);
          } else if (dist < r * 0.45) {
            writePx(out, idx, pal.waterLight, 246, premultiply);
          } else {
            writePx(out, idx, pal.shallowWater, 246, premultiply);
          }
        }
      }
    }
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
      this.recordTransition(segmentIndex, segmentIndex === 0 ? Math.min(0, scrollPx) : scrollPx - PLAYFIELD_H, fromReset || segmentIndex > 0);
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
    _screenX: number,
    _screenY: number,
    _scrollPx: number,
    _radiusPx: number,
    out: TerrainStamp[],
  ): number {
    out.length = 0;
    return 0;
  }

  queryCanopiesInWorldYRange(_minWorldY: number, _maxWorldY: number, out: TerrainStamp[]): number {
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
    const plateH2x = 64;
    const plateW2x = 64;

    for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
      const bufRow = toroidal
        ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight
        : maxWorldRow2x - worldRow2x;
      if (bufRow < 0 || bufRow >= bufferHeight) continue;

      const wy = (worldRow2x + 0.5) / RENDER_SCALE;
      const rowOffset = bufRow * width * 4;
      const sleeperPhase = (((worldRow2x % 12) + 12) % 12);
      const isSleeper = sleeperPhase < 4;
      const isRailGlint = (((worldRow2x % 24) + 24) % 24) < 3;
      const localPlateY = (((worldRow2x % plateH2x) + plateH2x) % plateH2x);
      const cellY = Math.floor(worldRow2x / plateH2x);

      for (let px = 0; px < width; px++) {
        const idx = rowOffset + px * 4;
        const lx = (px + 0.5) / RENDER_SCALE;

        // 1. Dual side slag troughs (`x <= 34` and `x >= 236`): transparent cutouts revealing L0b slag
        if (lx <= S3_SLAG_LEFT_MAX_X || lx >= S3_SLAG_RIGHT_MIN_X) {
          const distFromWall = lx <= S3_SLAG_LEFT_MAX_X ? S3_SLAG_LEFT_MAX_X - lx : lx - S3_SLAG_RIGHT_MIN_X;
          if (distFromWall < 2.8) {
            const shadowAlpha = Math.round((1 - distFromWall / 2.8) * 165);
            writePx(out, idx, GORGE_SHADOW_HEX, shadowAlpha, premultiply);
          } else {
            out[idx] = 0;
            out[idx + 1] = 0;
            out[idx + 2] = 0;
            out[idx + 3] = 0;
          }
          continue;
        }

        // 2. Crucible retaining wall & industrial caution parapet (`(34, 41]` and `[229, 236)`)
        if (lx <= S3_SLAG_LEFT_MAX_X + 7 || lx >= S3_SLAG_RIGHT_MIN_X - 7) {
          const distFromTrough = lx <= S3_SLAG_LEFT_MAX_X + 7 ? lx - S3_SLAG_LEFT_MAX_X : S3_SLAG_RIGHT_MIN_X - lx;
          if (distFromTrough < 2.2) {
            // Heavy dark retaining lip with periodic crucible bolt brackets
            const isBracket = (localPlateY % 16) < 4;
            writePx(out, idx, isBracket ? pal.structHi : pal.structDark, 255, premultiply);
          } else if (distFromTrough < 5.0) {
            // Muted foundry hazard stripe (strictly audited palette: pal.roadMark vs pal.structDark)
            const diag = ((px + worldRow2x) & 15);
            writePx(out, idx, diag < 8 ? pal.roadMark : pal.structDark, 255, premultiply);
          } else {
            writePx(out, idx, pal.structMid, 255, premultiply);
          }
          continue;
        }

        // 3. Three continuous vertical steel rail tracks at x = 68, 135, 202 (±8 px)
        let onTrack = false;
        for (let t = 0; t < S3_RAIL_TRACK_CENTERS.length; t++) {
          const dTrack = Math.abs(lx - S3_RAIL_TRACK_CENTERS[t]!);
          if (dTrack <= S3_RAIL_HALF_WIDTH) {
            onTrack = true;
            const onRailBar = Math.abs(dTrack - 3.6) <= 0.75;
            if (onRailBar) {
              const isLeftHalf = (px & 1) === 0;
              const hex =
                isLeftHalf && isRailGlint
                  ? V03_LIVING.railHi
                  : isLeftHalf
                    ? V03_LIVING.railSteel
                    : V03_LIVING.bridgeDark;
              writePx(out, idx, hex, 255, premultiply);
            } else if (isSleeper && dTrack <= 5.8) {
              const hex = sleeperPhase === 0 ? pal.accentRust : V03_LIVING.sleeperDark;
              writePx(out, idx, hex, 255, premultiply);
            } else if (dTrack >= S3_RAIL_HALF_WIDTH - 1.2) {
              writePx(out, idx, pal.structDark, 255, premultiply);
            } else {
              const gravel = ihash(px, worldRow2x);
              const hex =
                gravel > 0.7
                  ? pal.cliffLight
                  : gravel > 0.34
                    ? V03_LIVING.ballastMid
                    : V03_LIVING.ballastDark;
              writePx(out, idx, hex, 255, premultiply);
            }
            break;
          }
        }
        if (onTrack) continue;

        // 4. Industrial riveted iron-deck floor panels with expansion seams, vents & rivets
        const localPlateX = (((px % plateW2x) + plateW2x) % plateW2x);
        const cellX = Math.floor(px / plateW2x);

        if (localPlateX <= 1 || localPlateY <= 1) {
          writePx(out, idx, pal.baseDeep, 255, premultiply);
          continue;
        }
        if (localPlateX === 2 || localPlateY === plateH2x - 1) {
          writePx(out, idx, pal.structHi, 255, premultiply);
          continue;
        }
        if (localPlateX === plateW2x - 1 || localPlateY === 2) {
          writePx(out, idx, pal.structDark, 255, premultiply);
          continue;
        }

        // Corner rivets
        const cornerX = (localPlateX >= 5 && localPlateX <= 8) || (localPlateX >= plateW2x - 9 && localPlateX <= plateW2x - 6);
        const cornerY = (localPlateY >= 5 && localPlateY <= 8) || (localPlateY >= plateH2x - 9 && localPlateY <= plateH2x - 6);
        if (cornerX && cornerY) {
          const isHi = localPlateX === 5 || localPlateX === plateW2x - 9 || localPlateY === 8 || localPlateY === plateH2x - 6;
          writePx(out, idx, isHi ? pal.structHi : pal.structDark, 255, premultiply);
          continue;
        }

        // Recessed ventilation floor grates on select foundry plates
        const plateRoll = ihash(cellX * 13 + 7, cellY * 17 + 3);
        if (plateRoll > 0.65 && localPlateX >= 18 && localPlateX <= 46 && localPlateY >= 20 && localPlateY <= 44) {
          if (localPlateX === 18 || localPlateX === 46 || localPlateY === 20 || localPlateY === 44) {
            writePx(out, idx, pal.baseDeep, 255, premultiply);
          } else {
            writePx(out, idx, (localPlateY % 5) < 2 ? pal.structDeck : pal.baseDeep, 255, premultiply);
          }
          continue;
        }

        // Subtle diamond-plate tread + weathered iron soot grain
        const plateTint = (ihash(cellX * 19 + 5, cellY * 29 + 11) - 0.5) * 0.22;
        const diamond = (((px + worldRow2x) & 7) === 0 && ((px - worldRow2x) & 7) === 0) ? 0.16 : 0;
        const soot = (vnoise(lx * 0.11, wy * 0.11) - 0.5) * 0.24;
        const shade = 0.44 + plateTint + diamond + soot;
        const hex = pickRamp4(shade, px, worldRow2x, pal.baseDeep, pal.baseDark, pal.baseMid, pal.baseLight);
        writePx(out, idx, hex, 255, premultiply);
      }
    }
  }

  private recordTransition(segmentIndex: number, transitionWorldY: number, isJump: boolean): void {
    this.transitions.push({ segmentIndex, transitionWorldY });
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
