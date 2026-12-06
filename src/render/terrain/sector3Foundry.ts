/**
 * Fire Sharker v0.4 — Sector 3 "Foundry Rail Corridor" Terrain Field (`Sector3FoundryField`, `iron_rail`).
 *
 * Pure headless spatial & surface-classification engine (ZERO PixiJS, ZERO DOM).
 * Implements `BiomeTerrainField` with:
 *  - Dual side `'slag'` lava troughs strictly confined to `x ∈ [0, 34]` and `[236, 270] px`
 *    (post-shader & raw slag `S <= 0.44, V <= 0.48`, `waterCorridorBounds2x` covering both troughs)
 *  - 3 continuous vertical steel `'rail'` tracks across ALL segments at:
 *      - Track 0: `x = 68`  (`[60, 76]`)
 *      - Track 1: `x = 135` (`[127, 143]`)
 *      - Track 2: `x = 202` (`[194, 210]`)
 *  - 3-Act Foundry Architectural Progression (elastic-seam safe `48 px` transitions):
 *      - Act 1 (Seg 0–1 — Outer Rail Yard): bolted rail switch plates, yellow/black yard stencils & drainage channels
 *      - Act 2 (Seg 2–4 — Smelter Furnace Core): glowing recessed furnace grate pits (`V <= 0.45, S <= 0.43`)
 *        between rails & transverse slag-pour chutes feeding into side troughs
 *      - Act 3 (Seg 5–7 — Rail-Fortress Staging Deck): interlocking blast armor plates, giant recessed
 *        steel rail turntable rings & diagonal hazard chevrons
 *  - Overhead destructible `slag_gantry` bridges spanning over the side slag troughs
 *    (destroyed center returns `'slag'`, strictly clear of `[44, 226]` and all 3 rail tracks!)
 *  - Emits `'foundry_gantry'` & `'foundry_vat'` `L0d` biome prop stamps along foundry walls & spans.
 *  - `hasDecorativeTrain: false` (actual combat train cars spawn as sim enemies!).
 */
import { RENDER_SCALE, RENDER_W } from '@content/display';
import type { BiomeSectorId, BiomeThemeDef } from '../biomes';
import { PLAYFIELD_H, V03_LIVING } from '../palette';
import {
  GORGE_SHADOW_HEX,
  WATER_BUF_H,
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
// Locked Sector 3 Geometry Constants (logical 270×360 playfield px)
// ─────────────────────────────────────────────────────────────────────────────

export const S3_SLAG_LEFT_MAX_X = 34;
export const S3_SLAG_RIGHT_MIN_X = 236;

export const S3_RAIL_TRACK_CENTERS: readonly [68, 135, 202] = [68, 135, 202];
export const S3_RAIL_HALF_WIDTH = 8; // [60..76], [127..143], [194..210]

export const S3_ACT2_START_SEG = 2;
export const S3_ACT3_START_SEG = 5;
const S3_ACT_TRANSITION_PX = 48;

/** Slag gantry bridge centers over left [0..38] and right [232..270] slag channels (disjoint from [44..226]). */
const S3_GANTRY_LEFT_X = 19;
const S3_GANTRY_RIGHT_X = 251;

const S3_BRIDGE_KINDS: readonly BridgeKind[] = ['slag_gantry'];
const S3_WATER_CORRIDOR_2X: WaterCorridorBounds2x = { minX2x: 0, maxX2x: RENDER_W };

/** Audited foundry furnace grate ember & frame tones (`S <= 0.43, V <= 0.45`, zero forbidden-band hits). */
const S3_FURNACE_GLOW = 0x6c5140; // H=23°, S=0.407 <= 0.43, V=0.424 <= 0.45
const S3_FURNACE_DEEP = 0x4b382d; // H=22°, S=0.400 <= 0.43, V=0.294 <= 0.45
const S3_FURNACE_FRAME_HI = 0x52585e; // H=210°, S=0.128 <= 0.43, V=0.369 <= 0.45

export class Sector3FoundryField implements BiomeTerrainField {
  private sectorId: BiomeSectorId | (string & {});
  private readonly transitions: TerrainTransitionRecord[] = [];
  private act2StartWorldY: number | null = null;
  private act3StartWorldY: number | null = null;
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
        const y = (((by + dy) % WATER_BUF_H) + WATER_BUF_H) % WATER_BUF_H;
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
    this.act2StartWorldY = null;
    this.act3StartWorldY = null;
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
      const seededY = segmentIndex === 0 ? Math.min(0, scrollPx) : scrollPx - PLAYFIELD_H;
      this.recordTransition(segmentIndex, seededY, fromReset || segmentIndex > 0);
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

  /** Smooth `0..1` Act 2 (Smelter Furnace Core, Seg 2..4) blend. */
  act2BlendAt(worldY: number): number {
    if (this.act2StartWorldY === null || worldY <= this.act2StartWorldY) return 0;
    return smoothstep(this.act2StartWorldY, this.act2StartWorldY + S3_ACT_TRANSITION_PX, worldY);
  }

  /** Smooth `0..1` Act 3 (Rail-Fortress Staging Deck, Seg 5..7) blend. */
  act3BlendAt(worldY: number): number {
    if (this.act3StartWorldY === null || worldY <= this.act3StartWorldY) return 0;
    return smoothstep(this.act3StartWorldY, this.act3StartWorldY + S3_ACT_TRANSITION_PX, worldY);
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
    // Deterministic foundry L0d props:
    //  - `foundry_vat` cylindrical smelter vats & cooling towers along the retaining walls (`x ≈ 47` / `x ≈ 223`)
    //  - `foundry_gantry` overhead crane beams spanning the wall/shoulder corridors (`x ≈ 48` / `x ≈ 222` or mid-bays)
    const spacing = 128;
    const firstIdx = Math.max(0, Math.floor((minWorldY - 24) / spacing));
    const lastIdx = Math.floor((maxWorldY + 24) / spacing);
    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const wy = idx * spacing + 56;
      if (wy + 24 < minWorldY || wy - 24 > maxWorldY) continue;
      const side = (idx & 1) === 0 ? -1 : 1;
      const variant: 0 | 1 = (idx & 2) === 0 ? 0 : 1;
      // Smelter vat / cooling tower flanked cleanly between slag parapet and outer rail track
      const vatX = side < 0 ? 48 : 222;
      out.push({ id: idx * 2 + 1, worldY: wy, x: vatX, radius: 10, variant, kind: 'foundry_vat' });

      // Overhead steel gantry beam on alternating half-spacing across opposite wall shoulder
      const gWy = wy + 64;
      if (gWy + 20 >= minWorldY && gWy - 20 <= maxWorldY) {
        const gX = side < 0 ? 222 : 48;
        out.push({ id: idx * 2 + 2, worldY: gWy, x: gX, radius: 12, variant: variant === 0 ? 1 : 0, kind: 'foundry_gantry' });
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
    const plateH2x = 64;
    const plateW2x = 64;

    for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
      const bufRow = toroidal
        ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight
        : maxWorldRow2x - worldRow2x;
      if (bufRow < 0 || bufRow >= bufferHeight) continue;

      const wy = (worldRow2x + 0.5) / RENDER_SCALE;
      const rowOffset = bufRow * width * 4;
      const act2 = this.act2BlendAt(wy);
      const act3 = this.act3BlendAt(wy);

      const sleeperPhase = ((worldRow2x % 12) + 12) % 12;
      const isSleeper = sleeperPhase < 4;
      const isRailGlint = ((worldRow2x % 24) + 24) % 24 < 3;
      const localPlateY = ((worldRow2x % plateH2x) + plateH2x) % plateH2x;
      const cellY = Math.floor(worldRow2x / plateH2x);

      // Periodic landmarks along worldY (100% continuous across segment seams)
      const furnacePeriodY = ((wy % 96) + 96) % 96;
      const inFurnacePitY = furnacePeriodY >= 24 && furnacePeriodY <= 68;
      const inSlagChuteY = furnacePeriodY >= 40 && furnacePeriodY <= 52;
      const turntablePeriodY = ((wy % 144) + 144) % 144;
      const turntableDy = turntablePeriodY - 72;
      const switchPeriodY = ((wy % 84) + 84) % 84;
      const inSwitchBoxY = switchPeriodY >= 34 && switchPeriodY <= 50;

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
          // Act 2: Transverse slag-pour chute mouth cutting across the retaining lip (solid concrete spillway)
          if (act2 >= 0.5 && act3 < 0.5 && inSlagChuteY) {
            const chuteCenter = Math.abs(furnacePeriodY - 46);
            if (chuteCenter < 2.4) {
              writePx(out, idx, chuteCenter < 1.1 ? S3_FURNACE_GLOW : S3_FURNACE_DEEP, 255, premultiply);
            } else {
              writePx(out, idx, chuteCenter < 4.5 ? pal.structDark : pal.structHi, 255, premultiply);
            }
            continue;
          }
          if (distFromTrough < 2.2) {
            const isBracket = localPlateY % 16 < 4;
            writePx(out, idx, isBracket ? pal.structHi : pal.structDark, 255, premultiply);
          } else if (distFromTrough < 5.0) {
            const diag = (px + worldRow2x) & 15;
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

        // 4. 3-Act Foundry Architectural Floor Details between & flanking the 3 rail tracks
        const useAct3 = act3 >= 0.5 || (act3 > 0.1 && bayerAt(px, worldRow2x) < act3);
        const useAct2 = !useAct3 && (act2 >= 0.5 || (act2 > 0.1 && bayerAt(px, worldRow2x) < act2));

        if (useAct3) {
          // ── Act 3 (Seg 5–7 — Rail-Fortress Staging Deck): Giant rail turntable rings + interlocking blast armor + hazard chevrons ──
          const distTurntable = Math.hypot(lx - 135, turntableDy);
          if (distTurntable >= 24 && distTurntable <= 46) {
            if (Math.abs(distTurntable - 26) < 1.6 || Math.abs(distTurntable - 44) < 1.8) {
              writePx(out, idx, pal.structHi, 255, premultiply);
              continue;
            }
            if (Math.abs(distTurntable - 35) < 2.2) {
              const spoke = (Math.floor(Math.atan2(turntableDy, lx - 135) * 8) & 1) === 0;
              writePx(out, idx, spoke ? pal.roadMark : pal.structDark, 255, premultiply);
              continue;
            }
            const ringShade = 0.36 + (ihash(px >> 1, worldRow2x >> 1) - 0.5) * 0.18;
            writePx(out, idx, pickRamp4(ringShade, px, worldRow2x, pal.structDark, pal.structMid, pal.structDeck, pal.structHi), 255, premultiply);
            continue;
          }

          // Diagonal staging-deck hazard chevrons flanking center corridor
          if ((lx >= 82 && lx <= 90) || (lx >= 180 && lx <= 188)) {
            const chev = ((px + (lx < 135 ? worldRow2x : -worldRow2x)) & 15) < 7;
            writePx(out, idx, chev ? pal.roadMark : pal.structDark, 255, premultiply);
            continue;
          }

          // Heavy interlocking chamfered fortress blast armor plates
          const armW = 48;
          const armH = 48;
          const ax = ((px % armW) + armW) % armW;
          const ay = ((worldRow2x % armH) + armH) % armH;
          const cornerCut = (ax + ay < 7) || (armW - ax + ay < 7) || (ax + armH - ay < 7) || (armW - ax + armH - ay < 7);
          if (ax <= 1 || ay <= 1 || cornerCut) {
            writePx(out, idx, pal.structDark, 255, premultiply);
            continue;
          }
          if (ax === 2 || ay === armH - 1) {
            writePx(out, idx, pal.structHi, 255, premultiply);
            continue;
          }
          const cellTone = (ihash(Math.floor(px / armW) * 11, Math.floor(worldRow2x / armH) * 17) - 0.5) * 0.2;
          const hex = pickRamp4(0.42 + cellTone, px, worldRow2x, pal.structDark, pal.structMid, pal.structDeck, pal.structHi);
          writePx(out, idx, hex, 255, premultiply);
          continue;
        }

        if (useAct2) {
          // ── Act 2 (Seg 2–4 — Smelter Furnace Core): Glowing recessed furnace grate pits + slag-pour chutes ──
          const inLeftPitX = lx >= 84 && lx <= 118;
          const inRightPitX = lx >= 152 && lx <= 186;
          if (inFurnacePitY && (inLeftPitX || inRightPitX)) {
            const pitMinX = inLeftPitX ? 84 : 152;
            const pitMaxX = inLeftPitX ? 118 : 186;
            const isFrame = lx < pitMinX + 2.2 || lx > pitMaxX - 2.2 || furnacePeriodY < 26.2 || furnacePeriodY > 65.8;
            if (isFrame) {
              writePx(out, idx, lx < pitMinX + 2.2 ? S3_FURNACE_FRAME_HI : pal.structDark, 255, premultiply);
              continue;
            }
            // Heavy iron louver grate bars over recessed glowing furnace pit (V <= 0.45, S <= 0.43!)
            const isBar = (worldRow2x % 8) < 3 || (px % 24) < 3;
            if (isBar) {
              writePx(out, idx, (worldRow2x % 8) === 0 ? pal.structMid : pal.baseDeep, 255, premultiply);
            } else {
              const cx = (pitMinX + pitMaxX) * 0.5;
              const heat = 1 - Math.hypot((lx - cx) / 17, (furnacePeriodY - 46) / 22) * 0.72;
              const hex = heat > 0.62 ? S3_FURNACE_GLOW : heat > 0.36 ? S3_FURNACE_DEEP : pal.deepWater;
              writePx(out, idx, hex, 255, premultiply);
            }
            continue;
          }

          // Transverse slag-pour overflow chutes connecting furnace core out to side slag walls
          if (inSlagChuteY && (lx <= 58 || lx >= 212)) {
            const dChute = Math.abs(furnacePeriodY - 46);
            if (dChute < 2.2) {
              writePx(out, idx, dChute < 1.0 ? S3_FURNACE_GLOW : S3_FURNACE_DEEP, 255, premultiply);
            } else {
              writePx(out, idx, dChute < 4.5 ? pal.structDark : pal.structHi, 255, premultiply);
            }
            continue;
          }
        } else {
          // ── Act 1 (Seg 0–1 — Outer Rail Yard): Bolted track switch plates, yellow/black stencils & drainage ──
          if (inSwitchBoxY && ((lx >= 77 && lx <= 86) || (lx >= 184 && lx <= 193))) {
            const isBoxEdge = switchPeriodY < 35.5 || switchPeriodY > 48.5;
            const isLever = Math.abs(switchPeriodY - 42) < 1.4;
            writePx(out, idx, isBoxEdge ? pal.structDark : isLever ? pal.roadMark : pal.structDeck, 255, premultiply);
            continue;
          }
          // Parallel recessed yard drainage grates midway between rails
          if ((lx >= 99 && lx <= 104) || (lx >= 166 && lx <= 171)) {
            const isSlot = (worldRow2x % 6) < 2;
            writePx(out, idx, isSlot ? pal.baseDeep : pal.structMid, 255, premultiply);
            continue;
          }
          // Muted yellow/black stencil bay markings along rail shoulders
          if (switchPeriodY >= 6 && switchPeriodY <= 12 && ((lx >= 82 && lx <= 94) || (lx >= 176 && lx <= 188))) {
            const dash = (px & 7) < 4;
            writePx(out, idx, dash ? pal.roadMark : pal.baseDeep, 255, premultiply);
            continue;
          }
        }

        // 5. Industrial riveted iron-deck floor panels with expansion seams, vents & rivets
        const localPlateX = ((px % plateW2x) + plateW2x) % plateW2x;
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
        const cornerX =
          (localPlateX >= 5 && localPlateX <= 8) || (localPlateX >= plateW2x - 9 && localPlateX <= plateW2x - 6);
        const cornerY =
          (localPlateY >= 5 && localPlateY <= 8) || (localPlateY >= plateH2x - 9 && localPlateY <= plateH2x - 6);
        if (cornerX && cornerY) {
          const isHi =
            localPlateX === 5 || localPlateX === plateW2x - 9 || localPlateY === 8 || localPlateY === plateH2x - 6;
          writePx(out, idx, isHi ? pal.structHi : pal.structDark, 255, premultiply);
          continue;
        }

        // Recessed ventilation floor grates on select foundry plates
        const plateRoll = ihash(cellX * 13 + 7, cellY * 17 + 3);
        if (plateRoll > 0.65 && localPlateX >= 18 && localPlateX <= 46 && localPlateY >= 20 && localPlateY <= 44) {
          if (localPlateX === 18 || localPlateX === 46 || localPlateY === 20 || localPlateY === 44) {
            writePx(out, idx, pal.baseDeep, 255, premultiply);
          } else {
            writePx(out, idx, localPlateY % 5 < 2 ? pal.structDeck : pal.baseDeep, 255, premultiply);
          }
          continue;
        }

        // Subtle diamond-plate tread + weathered iron soot grain
        const plateTint = (ihash(cellX * 19 + 5, cellY * 29 + 11) - 0.5) * 0.22;
        const diamond = ((px + worldRow2x) & 7) === 0 && ((px - worldRow2x) & 7) === 0 ? 0.16 : 0;
        const soot = (vnoise(lx * 0.11, wy * 0.11) - 0.5) * 0.24;
        const shade = 0.44 + plateTint + diamond + soot;
        const hex = pickRamp4(shade, px, worldRow2x, pal.baseDeep, pal.baseDark, pal.baseMid, pal.baseLight);
        writePx(out, idx, hex, 255, premultiply);
      }
    }
  }

  private recordTransition(segmentIndex: number, transitionWorldY: number, isJump: boolean): void {
    this.transitions.push({ segmentIndex, transitionWorldY });
    if (segmentIndex >= S3_ACT2_START_SEG && this.act2StartWorldY === null) {
      this.act2StartWorldY = transitionWorldY;
    }
    if (segmentIndex >= S3_ACT3_START_SEG && this.act3StartWorldY === null) {
      this.act3StartWorldY = transitionWorldY;
    }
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
