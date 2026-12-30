/**
 * v0.8 Core sector stage tile terrain (plan §5.3, report G P1-3, task b1).
 *
 * Wraps a Core sector's analytic `BiomeTerrainField` (e.g. `Sector2OceanField`):
 *  - Every gameplay / living-world query (`sampleSurface`, `findBridgeNear`, `queryCanopiesNear`,
 *    `queryBridgesInWorldYRange`, `setDestroyedBridges`, `observeTimeline`, `reset`, ...) delegates
 *    to the analytic field, excluding bridges suppressed by the authored span.
 *  - Rendering (`paintTerraceRows` + `StageTileOverlay`) stitches the committed Core chunk maps
 *    (`assets/maps/<stage>.json`, v4) dynamically from `inner.getTransitions()` according to the live
 *    timeline — same 1 art px = 1 logical px blit path, whole-pixel scroll, and animated sea overlay.
 *  - Legacy procedural terrain props (`queryCanopiesInWorldYRange`) are suppressed unless opted in via
 *    `kit.options.legacyCanopySprites`, preventing legacy baked props from doubling up with the new
 *    tiles and Track L landmarks while keeping `queryCanopiesNear` charring queries intact.
 */
import { RENDER_W } from '@content/display';
import type { BiomeSectorId } from '../../biomes';
import type { ColorBlindMode } from '../../filters';
import type {
  BiomeTerrainField,
  BridgeKind,
  PaintTerraceRowsParams,
  SurfaceKind,
  TerrainBridgeAnchor,
  TerrainStamp,
  TerrainTransitionRecord,
  WaterCorridorBounds2x,
} from '../types';
import { screenYToWorldY } from '../types';
import { paintFoundryYard } from './foundryVista';
import {
  FOAM_STEPS,
  MAP_COLS,
  ORIGIN_X,
  SEA_FOAM,
  SEA_LAP,
  SEA_ZONE,
  SPECIAL_BASE,
  SPECIAL_COUNT,
  TILE,
  resolveSea,
} from './geometry';
import type {
  CoreSegmentStitchDef,
  CoreStageMapData,
  DecodedCoreChunk,
  StageLandmark,
  StageTileData,
  StageTileKit,
} from './registry';
import type { StageTileTerrain } from './stageTileField';
import { terrainPalette } from './visibility';

const ROW_W = MAP_COLS * TILE; // 272 composed px per logical row (1 px cropped each side)
const LINE_CACHE = 384; // covers full 376-row sea overlay + margin (eliminates 32-row thrash)
const EMPTY_LINE = -0x80000000; // Int32 key outside the world. MIN_SAFE_INTEGER wraps to row 1.

const mod = (a: number, n: number): number => ((a % n) + n) % n;

interface TransitionReadableField extends BiomeTerrainField {
  getTransitions?(): readonly TerrainTransitionRecord[];
}

interface PlacedSpan {
  readonly chunk: DecodedCoreChunk;
  readonly startWy: number;
  readonly endWy: number;
  /** Optional upper bound of roofs above a clipped non-looping deck. */
  roofTopWy?: number;
  readonly anchorWy: number;
  readonly worldAnchored: boolean;
  readonly suppressBridges: boolean;
}

function seaCodePriority(code: number): number {
  if (code === SEA_LAP || (code >= SEA_FOAM && code < SEA_FOAM + FOAM_STEPS)) return 4;
  if (code === SPECIAL_BASE + SEA_ZONE.DEEP_SH || code === SPECIAL_BASE + SEA_ZONE.SHELF_SH) return 3;
  if (code === SPECIAL_BASE + SEA_ZONE.SHELF) return 2;
  if (code === SPECIAL_BASE + SEA_ZONE.DARK || code === SPECIAL_BASE + SEA_ZONE.REEF) return 1;
  return 0;
}

export class CoreStageTileField implements StageTileTerrain {
  readonly isStageTileTerrain = true as const;
  readonly inner: TransitionReadableField;
  readonly data: StageTileData;
  readonly core: CoreStageMapData;
  readonly kit: StageTileKit;

  private readonly lineKeys = new Int32Array(LINE_CACHE).fill(EMPTY_LINE);
  private readonly lineBufs: Uint8Array[] = [];
  private readonly overlayScratch = new Uint8Array(ROW_W);
  private u32Out: Uint32Array | null = null;

  private vision: ColorBlindMode = 'off';
  displayPalette: Uint32Array;
  private syncedResetGen: number;
  private syncedRevision = -1;
  private foundryOrigin: number | null = null;

  private readonly baseSpans: PlacedSpan[] = [];
  private readonly overlaySpans: PlacedSpan[] = [];
  private readonly fallbackTransitions: TerrainTransitionRecord[] = [];
  private readonly landmarkPool: { id: string; x: number; y: number; w: number; h: number }[] = [];

  constructor(inner: TransitionReadableField, data: StageTileData) {
    if (!data.core) throw new Error(`CoreStageTileField requires Core chunk map data (${data.sectorId})`);
    this.inner = inner;
    this.syncedResetGen = inner.getResetGeneration();
    this.data = data;
    this.displayPalette = data.palette32;
    this.core = data.core;
    this.kit = data.kit;
    for (let i = 0; i < LINE_CACHE; i++) this.lineBufs.push(new Uint8Array(ROW_W));
  }

  setFoundryOrigin(scrollPx: number): boolean {
    if (this.data.sectorId !== 'sec_3_foundry_rail') return false;
    const origin = Math.round(scrollPx);
    if (this.foundryOrigin === origin) return false;
    this.foundryOrigin = origin;
    this.lineKeys.fill(EMPTY_LINE);
    return true;
  }

  setVision(mode: ColorBlindMode): boolean {
    if (mode === this.vision) return false;
    this.vision = mode;
    const previous = this.displayPalette;
    this.displayPalette = terrainPalette(this.data.palette32, mode);
    return previous !== this.displayPalette;
  }

  /** Core sectors address `worldY` directly (no Classic scroll origin subtraction). */
  get originLogicalPx(): number {
    return 0;
  }

  // ── BiomeTerrainField delegation (analytic field stays source of truth) ──────────────────────────────────────────

  get currentSectorId(): BiomeSectorId | (string & {}) {
    return this.inner.currentSectorId;
  }

  get hasDecorativeTrain(): boolean {
    return this.inner.hasDecorativeTrain;
  }

  get supportedBridgeKinds(): readonly BridgeKind[] {
    if (this.core.segments.every(segment => segment.suppressBridges)) return [];
    return this.inner.supportedBridgeKinds ?? [];
  }

  waterCorridorBounds2x(): WaterCorridorBounds2x {
    return this.inner.waterCorridorBounds2x();
  }

  getLedgerRevision(): number {
    return this.inner.getLedgerRevision();
  }

  getResetGeneration(): number {
    return this.inner.getResetGeneration();
  }

  wasLastTransitionJump(): boolean {
    return this.inner.wasLastTransitionJump();
  }

  setDestroyedBridges(ids: ReadonlySet<number> | null): void {
    this.inner.setDestroyedBridges(ids);
  }

  reset(sectorId?: BiomeSectorId | (string & {})): void {
    this.inner.reset(sectorId);
    this.syncedResetGen = this.inner.getResetGeneration();
    this.foundryOrigin = null;
    this.fallbackTransitions.length = 0;
    this.syncedRevision = -1;
  }

  observeTimeline(sectorId: BiomeSectorId | (string & {}), segmentIndex: number, scrollPx: number): void {
    this.inner.observeTimeline(sectorId, segmentIndex, scrollPx);
    if (!this.inner.getTransitions) {
      const last = this.fallbackTransitions[this.fallbackTransitions.length - 1];
      if (!last || last.segmentIndex !== segmentIndex) {
        this.fallbackTransitions.push({ segmentIndex, transitionWorldY: segmentIndex === 0 ? Math.min(0, scrollPx) : scrollPx + 360 });
      }
    }
    this.syncStitchPlan();
    if (this.foundryOrigin === null && segmentIndex === 0) this.setFoundryOrigin(scrollPx);
  }

  private isBridgeSuppressedAt(worldY: number): boolean {
    this.syncStitchPlan();
    for (let i = this.baseSpans.length - 1; i >= 0; i--) {
      const span = this.baseSpans[i]!;
      if (worldY >= span.startWy && worldY < span.endWy) return span.suppressBridges;
    }
    return false;
  }

  sampleSurface(screenX: number, screenY: number, scrollPx: number): SurfaceKind {
    const surface = this.inner.sampleSurface(screenX, screenY, scrollPx);
    if (surface === 'bridge' && this.isBridgeSuppressedAt(screenYToWorldY(screenY, scrollPx))) {
      return this.data.sectorId === 'sec_3_foundry_rail' ? 'slag' : 'water';
    }
    return surface;
  }

  findBridgeNear(screenX: number, screenY: number, scrollPx: number, padPx = 0): TerrainBridgeAnchor | null {
    const bridge = this.inner.findBridgeNear(screenX, screenY, scrollPx, padPx);
    return bridge && this.isBridgeSuppressedAt(bridge.worldY) ? null : bridge;
  }

  queryBridgesInWorldYRange(minWorldY: number, maxWorldY: number, out: TerrainBridgeAnchor[]): number {
    const count = this.inner.queryBridgesInWorldYRange(minWorldY, maxWorldY, out);
    if (count === 0) return 0;
    let keep = 0;
    for (let i = 0; i < count; i++) {
      const b = out[i]!;
      if (!this.isBridgeSuppressedAt(b.worldY)) out[keep++] = b;
    }
    out.length = keep;
    return keep;
  }

  /** Gameplay charring queries still answer identically from the analytic field. */
  queryCanopiesNear(screenX: number, screenY: number, scrollPx: number, radiusPx: number, out: TerrainStamp[]): number {
    return this.inner.queryCanopiesNear(screenX, screenY, scrollPx, radiusPx, out);
  }

  /** Legacy procedural props are suppressed so they do not double up with the committed stage tiles. */
  queryCanopiesInWorldYRange(_minWorldY: number, _maxWorldY: number, out: TerrainStamp[]): number {
    out.length = 0;
    return 0;
  }

  // ── Runtime chunk stitching ──────────────────────────────────────────────────────────────────────────────────────

  private isSeaCode(code: number): boolean {
    const [w0, w1] = this.core.waterCodes;
    return (code >= SPECIAL_BASE && code < SPECIAL_BASE + SPECIAL_COUNT) || (code >= w0 && code <= w1);
  }

  private segmentDefFor(segmentIndex: number): CoreSegmentStitchDef {
    const segs = this.core.segments;
    return segs[Math.max(0, Math.min(segs.length - 1, segmentIndex))]!;
  }

  /** Rebuild the active chunk span list whenever the analytic field's transition ledger changes. */
  private syncStitchPlan(): void {
    const generation = this.inner.getResetGeneration();
    if (generation !== this.syncedResetGen) {
      this.syncedResetGen = generation;
      this.foundryOrigin = null;
      this.syncedRevision = -1;
    }
    const rev = this.inner.getLedgerRevision();
    if (rev === this.syncedRevision && this.baseSpans.length > 0) return;
    this.syncedRevision = rev;
    this.lineKeys.fill(EMPTY_LINE);
    this.baseSpans.length = 0;
    this.overlaySpans.length = 0;

    const transitions = this.inner.getTransitions ? this.inner.getTransitions() : this.fallbackTransitions;
    const list: readonly TerrainTransitionRecord[] =
      transitions.length > 0 ? transitions : [{ segmentIndex: 0, transitionWorldY: 0 }];

    for (let k = 0; k < list.length; k++) {
      const tr = list[k]!;
      const segDef = this.segmentDefFor(tr.segmentIndex);
      const anchorWy = Math.round(tr.transitionWorldY);
      const nextAnchorWy = k + 1 < list.length ? Math.round(list[k + 1]!.transitionWorldY) : Number.POSITIVE_INFINITY;
      const spanStart = k === 0 ? Number.NEGATIVE_INFINITY : anchorWy;

      if (nextAnchorWy <= spanStart) continue;
      const filler = this.core.chunks.get(segDef.filler);
      if (!filler) throw new Error(`Core stage ${this.data.sectorId}: missing filler chunk "${segDef.filler}"`);

      const suppressBridges = Boolean(segDef.suppressBridges);
      if (segDef.fillerMode === 'world') {
        this.baseSpans.push({
          chunk: filler,
          startWy: spanStart,
          endWy: nextAnchorWy,
          anchorWy: filler.worldOriginY,
          worldAnchored: true,
          suppressBridges,
        });
        // g6: optional non-looping overlay lead-in (e.g. prow) + looping overlay body over continuous world filler
        let ovCursor = anchorWy;
        let hasOvSeam = false;
        if (segDef.overlaySeam && segDef.bodyMode === 'overlay') {
          const seam = this.core.chunks.get(segDef.overlaySeam);
          if (!seam) throw new Error(`Core stage ${this.data.sectorId}: missing overlaySeam chunk "${segDef.overlaySeam}"`);
          const seamStart = anchorWy + seam.worldOriginY;
          const seamEnd = Math.min(seamStart + seam.rows * TILE, nextAnchorWy);
          if (seamEnd > seamStart) {
            this.overlaySpans.push({
              chunk: seam,
              startWy: seamStart,
              endWy: seamEnd,
              anchorWy: seamStart,
              worldAnchored: false,
              suppressBridges,
            });
          }
          ovCursor = seamEnd;
          hasOvSeam = true;
        }
        // end g6
        if (segDef.body) {
          const body = this.core.chunks.get(segDef.body);
          if (!body) throw new Error(`Core stage ${this.data.sectorId}: missing body chunk "${segDef.body}"`);
          const bodyStart = hasOvSeam ? ovCursor : anchorWy + body.worldOriginY; // g6
          const bodyEnd = segDef.overlayLoop ? nextAnchorWy : Math.min(bodyStart + body.rows * TILE, nextAnchorWy); // g6
          if (segDef.bodyMode === 'overlay') {
            if (bodyEnd > bodyStart) {
              this.overlaySpans.push({
                chunk: body,
                startWy: bodyStart,
                endWy: bodyEnd,
                anchorWy: bodyStart,
                worldAnchored: false,
                suppressBridges,
              });
            }
          } else if (bodyEnd > bodyStart) {
            this.baseSpans.push({
              chunk: body,
              startWy: bodyStart,
              endWy: bodyEnd,
              anchorWy: bodyStart,
              worldAnchored: false,
              suppressBridges,
            });
          }
        }
        continue;
      }

      // Segment-anchored linear stitching: optional seam -> optional body -> loopable filler
      let cursor = anchorWy;
      if (segDef.seam) {
        const seam = this.core.chunks.get(segDef.seam);
        if (!seam) throw new Error(`Core stage ${this.data.sectorId}: missing seam chunk "${segDef.seam}"`);
        const seamEnd = Math.min(cursor + seam.rows * TILE, nextAnchorWy);
        if (seamEnd > cursor) {
          this.baseSpans.push({ chunk: seam, startWy: cursor, endWy: seamEnd, anchorWy: cursor, worldAnchored: false, suppressBridges });
          cursor = seamEnd;
        }
      }
      if (segDef.body) {
        const body = this.core.chunks.get(segDef.body);
        if (!body) throw new Error(`Core stage ${this.data.sectorId}: missing body chunk "${segDef.body}"`);
        const bodyEnd = Math.min(cursor + body.rows * TILE, nextAnchorWy);
        if (bodyEnd > cursor && segDef.bodyMode === 'overlay') {
          this.overlaySpans.push({ chunk: body, startWy: cursor, endWy: bodyEnd, anchorWy: cursor, worldAnchored: false, suppressBridges });
        } else if (bodyEnd > cursor) {
          this.baseSpans.push({ chunk: body, startWy: cursor, endWy: bodyEnd, anchorWy: cursor, worldAnchored: false, suppressBridges });
          cursor = bodyEnd;
        }
      }
      if (cursor < nextAnchorWy) {
        this.baseSpans.push({
          chunk: filler,
          startWy: k === 0 && !segDef.seam && !segDef.body ? Number.NEGATIVE_INFINITY : cursor,
          endWy: nextAnchorWy,
          anchorWy: cursor,
          worldAnchored: false,
          suppressBridges,
        });
      }
    }

    // Compute this once per stitch plan. A roof can outlive the supporting span at a seam.
    for (const sp of this.baseSpans) {
      if (sp.chunk.loop || !Number.isFinite(sp.endWy)) continue;
      for (const lm of sp.chunk.landmarks) {
        const top = sp.anchorWy + lm.y;
        const foot = top - lm.h + 1;
        if (foot >= sp.startWy && foot < sp.endWy && top > (sp.roofTopWy ?? sp.endWy)) sp.roofTopWy = top;
      }
    }
  }

  private fillChunkRow(chunk: DecodedCoreChunk, localWy: number, out: Uint8Array): void {
    const chunkH = chunk.rows * TILE;
    const wy = chunk.loop ? mod(localWy, chunkH) : Math.max(0, Math.min(chunkH - 1, localWy));
    const row = Math.floor(wy / TILE);
    const ly = TILE - 1 - (wy - row * TILE);
    const { tiles } = this.data;
    const cells = chunk.cells;
    const rowBase = row * MAP_COLS;
    const lyOff = ly * TILE;
    for (let i = 0; i < MAP_COLS; i++) {
      const t = cells[rowBase + i]! * 256 + lyOff;
      const dst = i * TILE;
      for (let x = 0; x < TILE; x++) {
        out[dst + x] = tiles[t + x]!;
      }
    }
  }

  /** Composed 272-byte logical row of palette/sea codes at `wy` (read-only view into small ring cache). */
  rowCodesAt(wy: number): Uint8Array {
    this.syncStitchPlan();
    const wyi = Math.floor(wy);
    const slot = mod(wyi, LINE_CACHE);
    const out = this.lineBufs[slot]!;
    if (this.lineKeys[slot] === wyi) return out;

    // 1. Base span (last matching span wins so replace-mode body chunks supersede filler cleanly)
    let base: PlacedSpan | null = null;
    for (let i = this.baseSpans.length - 1; i >= 0; i--) {
      const sp = this.baseSpans[i]!;
      if (wyi >= sp.startWy && wyi < sp.endWy) {
        base = sp;
        break;
      }
    }
    if (!base) {
      base = wyi < this.baseSpans[0]!.startWy ? this.baseSpans[0]! : this.baseSpans[this.baseSpans.length - 1]!;
    }
    this.fillChunkRow(base.chunk, wyi - base.anchorWy, out);
    if (this.data.sectorId === 'sec_3_foundry_rail' && base.chunk.id === 'act1_yard') {
      // Rebase only the pass count. The wheel shares the tiles' and landmarks' world phase.
      const height = base.chunk.rows * TILE;
      const entry = (this.foundryOrigin ?? base.anchorWy) - base.anchorWy;
      paintFoundryYard(out, wyi - base.anchorWy, height, entry - mod(entry, height));
    }

    // 2. Overlay spans (e.g. Core S2 segment-anchored islands over world-periodic ocean/piers):
    //    land always wins over water; when both are water, shallower/surf/shadow wins over plain deep sea.
    //    In Core S2 over `ocean_loop`, an island overlay owns its full band so underlying periodic piers,
    //    caissons, atolls, and their surf halos never poke out beneath drydock/fortress piers.
    const replaceOceanLoop = this.data.sectorId === 'sec_2_azure_armada' && base.chunk.id === 'ocean_loop';
    let clearedOceanLoop = false;
    for (let i = 0; i < this.overlaySpans.length; i++) {
      const ov = this.overlaySpans[i]!;
      if (wyi < ov.startWy || wyi >= ov.endWy) continue;
      this.fillChunkRow(ov.chunk, wyi - ov.anchorWy, this.overlayScratch);
      const ovRow = this.overlayScratch;
      if (replaceOceanLoop && !clearedOceanLoop) {
        out.set(ovRow);
        clearedOceanLoop = true;
        continue;
      }
      const ovSh = this.core.overlayShadow; // g6
      for (let x = 0; x < ROW_W; x++) {
        const o = ovRow[x]!;
        const b = out[x]!;
        // g6: cast overlay shadow onto underlying cloud/sky pixel
        if (ovSh && o === ovSh.code) {
          const mapped = ovSh.remap[b]!;
          if (mapped) out[x] = mapped;
          continue;
        }
        // end g6
        const oSea = this.isSeaCode(o);
        if (!oSea) {
          out[x] = o;
        } else if (this.isSeaCode(b)) {
          if (seaCodePriority(o) > seaCodePriority(b)) out[x] = o;
        }
      }
    }

    this.lineKeys[slot] = wyi;
    return out;
  }

  /** Drawn code at logical playfield point `(x, worldY)` (for audits & spawn/path agreement tests). */
  drawnCodeAt(x: number, worldY: number): number {
    const px = Math.max(0, Math.min(ROW_W - 1, Math.floor(x) - ORIGIN_X));
    return this.rowCodesAt(worldY)[px]!;
  }

  /** True iff the drawn tile pixel at `(x, worldY)` is classified as water (sea palette or sea special code). */
  isDrawnWaterAt(x: number, worldY: number): boolean {
    return this.isSeaCode(this.drawnCodeAt(x, worldY));
  }

  private emitLandmark(
    out: StageLandmark[],
    reuse: boolean,
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void {
    if (reuse) {
      const idx = out.length;
      let entry = this.landmarkPool[idx];
      if (!entry) {
        entry = { id, x, y, w, h };
        this.landmarkPool.push(entry);
      } else {
        entry.id = id;
        entry.x = x;
        entry.y = y;
        entry.w = w;
        entry.h = h;
      }
      out.push(entry);
    } else {
      out.push({ id, x, y, w, h });
    }
  }

  /**
   * Visible decorative landmarks from active stitched chunks overlapping `[minWy, maxWy]`.
   * Pass `reuse = true` when the caller consumes `out` immediately within the frame (e.g. `StageTileOverlay`)
   * to avoid per-frame object allocations; default `false` returns fresh immutable entries.
   */
  queryVisibleLandmarks(minWy: number, maxWy: number, out: StageLandmark[], reuse = false): number {
    this.syncStitchPlan();
    out.length = 0;

    // 1. Overlay chunk landmarks (e.g. Core S2 island landmarks, Core S6/S10 looping deck landmarks)
    for (let i = 0; i < this.overlaySpans.length; i++) {
      const ov = this.overlaySpans[i]!;
      if (ov.startWy > maxWy || ov.endWy < minWy || ov.endWy <= ov.startWy) continue;
      const lms = ov.chunk.landmarks;
      if (lms.length === 0) continue;
      // g6: support looping overlay chunk landmarks clipped to the overlay span by foot ownership
      if (ov.chunk.loop) {
        const chH = ov.chunk.rows * TILE;
        const firstK = Math.floor((Math.max(minWy, ov.startWy) - ov.anchorWy) / chH) - 1;
        const lastK = Math.floor((Math.min(maxWy, ov.endWy) - ov.anchorWy) / chH) + 1;
        for (let k = firstK; k <= lastK; k++) {
          const baseY = ov.anchorWy + k * chH;
          for (let j = 0; j < lms.length; j++) {
            const l = lms[j]!;
            const wyTop = baseY + l.y;
            const foot = wyTop - l.h + 1;
            if (wyTop < minWy || foot > maxWy) continue;
            if (foot < ov.startWy || foot >= ov.endWy) continue;
            this.emitLandmark(out, reuse, l.id, l.x, wyTop, l.w, l.h);
          }
        }
        continue;
      }
      // end g6
      for (let j = 0; j < lms.length; j++) {
        const l = lms[j]!;
        const wyTop = ov.anchorWy + l.y;
        const foot = wyTop - l.h + 1;
        if (wyTop < minWy || foot > maxWy || foot < ov.startWy || foot >= ov.endWy) continue;
        this.emitLandmark(out, reuse, l.id, l.x, wyTop, l.w, l.h);
      }
    }

    // 2. Half-open spans own individual landmark feet.
    // A single copy can straddle several consecutive world-filler segments.
    for (let i = 0; i < this.baseSpans.length; i++) {
      const sp = this.baseSpans[i]!;
      if (sp.startWy > maxWy || (sp.roofTopWy ?? sp.endWy) < minWy || sp.endWy <= sp.startWy) continue;
      const ch = sp.chunk;
      if (ch.landmarks.length === 0) continue;
      const chH = ch.rows * TILE;
      if (ch.loop) {
        const firstK = Math.floor((Math.max(minWy, sp.startWy) - sp.anchorWy) / chH) - 1;
        const lastK = Math.floor((Math.min(maxWy, sp.endWy) - sp.anchorWy) / chH) + 1;
        for (let k = firstK; k <= lastK; k++) {
          const baseY = sp.anchorWy + k * chH;
          for (let j = 0; j < ch.landmarks.length; j++) {
            const l = ch.landmarks[j]!;
            const wyTop = baseY + l.y;
            const wyBot = wyTop - l.h;
            const foot = wyBot + 1;
            if (wyTop < minWy || (sp.worldAnchored ? wyBot : foot) > maxWy) continue;
            if (!sp.worldAnchored && (foot < sp.startWy || foot >= sp.endWy)) continue;
            // t4 (append): keep world-anchored filler landmarks inside their own span and out of later replace-mode spans
            if (sp.worldAnchored && (wyBot < sp.startWy || wyBot >= sp.endWy)) continue;
            let suppressed = false;
            for (let b = i + 1; b < this.baseSpans.length; b++) {
              const rep = this.baseSpans[b]!;
              if (rep.chunk.id !== ch.id && wyBot >= rep.startWy && wyBot < rep.endWy) {
                suppressed = true;
                break;
              }
            }
            if (suppressed) continue;
            // end t4
            // Suppress periodic filler landmarks that would enter inside an overlay island span
            // (only when bottom >= overlay startWy so an already-visible landmark never pops on seam crossing).
            for (let o = 0; o < this.overlaySpans.length; o++) {
              const ov = this.overlaySpans[o]!;
              if (wyBot >= ov.startWy && wyBot < ov.endWy + 16) {
                suppressed = true;
                break;
              }
            }
            if (!suppressed) this.emitLandmark(out, reuse, l.id, l.x, wyTop, l.w, l.h);
          }
        }
      } else {
        for (let j = 0; j < ch.landmarks.length; j++) {
          const l = ch.landmarks[j]!;
          const wyTop = sp.anchorWy + l.y;
          // A clipped rig supports only buildings whose foot is on its surviving deck.
          // Keep a roof visible after its foot scrolls offscreen.
          const foot = wyTop - l.h + 1;
          if (wyTop < minWy || foot > maxWy || foot < sp.startWy || foot >= sp.endWy) continue;
          this.emitLandmark(out, reuse, l.id, l.x, wyTop, l.w, l.h);
        }
      }
    }
    return out.length;
  }

  /** Blit stitched chunk rows as crisp 2×2 blocks on whole logical px (same path as `StageTileField`). */
  paintTerraceRows(params: PaintTerraceRowsParams): void {
    const { out, width, bufferHeight, minWorldRow2x, maxWorldRow2x, toroidal = false } = params;
    if (width !== RENDER_W) return;
    if (!this.u32Out || this.u32Out.buffer !== out.buffer || this.u32Out.byteOffset !== out.byteOffset || this.u32Out.byteLength !== out.byteLength) {
      this.u32Out = new Uint32Array(out.buffer, out.byteOffset, out.length >> 2);
    }
    const u32 = this.u32Out;
    const pal = this.displayPalette;
    const sea = this.data.sea;
    for (let worldRow2x = minWorldRow2x; worldRow2x <= maxWorldRow2x; worldRow2x++) {
      const bufRow = toroidal
        ? (((-worldRow2x) % bufferHeight) + bufferHeight) % bufferHeight
        : maxWorldRow2x - worldRow2x;
      if (bufRow < 0 || bufRow >= bufferHeight) continue;
      const wy = Math.floor(worldRow2x / 2);
      const line = this.rowCodesAt(wy);
      let dst = bufRow * width;
      for (let x = 0; x < width >> 1; x++) {
        const code = line[x + 1]!;
        const c = pal[code >= SPECIAL_BASE ? resolveSea(sea, code, x + 1, wy, 0) : code]!;
        u32[dst++] = c;
        u32[dst++] = c;
      }
    }
  }
}
