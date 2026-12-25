// Fire Sharker v0.3 — shared pure display & quality constants/types.
//
// Zero external imports, zero floats, zero raw division (safe under `src/content/**`
// boundary rules so BOTH `src/ui/**` and `src/render/**` share one source of truth).

/** Native Hi-Bit render multiplier over the immutable 270×360 logical playfield. */
export const RENDER_SCALE = 2 as const;

/** Native Hi-Bit playfield render width (270 × 2). */
export const RENDER_W = 540 as const;

/** Native Hi-Bit playfield render height (360 × 2). */
export const RENDER_H = 720 as const;

/** Native Hi-Bit logical terrain tile pitch (30 × 2). */
export const RENDER_TILE_SIZE = 60 as const;

/**
 * Playfield presentation mode (IMPLEMENTATION_PLAN_V0.8 §4):
 *  - `'auto'` (default): largest whole number of device pixels per LOGICAL 270×360 pixel, or a sharp
 *    fractional fill when that integer would leave more than 15% of the best fit unused.
 *  - `'sharp_fit'`: fill the well, snapping within ±3% to whole multiples of the 540×720 backbuffer.
 *  - `'integer'`: largest whole multiple of the 540×720 backbuffer.
 */
export type DisplayScaleMode = 'auto' | 'sharp_fit' | 'integer';

export type GraphicsQuality = 'auto' | 'high' | 'balanced' | 'retro';

// c1 (v0.8 D12): optional CRT / scanline presentation, off by default.
/**
 * Present-pass presentation filter: `'scanlines'` = horizontal scanlines keyed to the 360 logical rows;
 * `'crt'` = scanlines + aperture grille + phosphor bloom + gentle vignette. Active only at a playfield
 * scale of at least `CRT_MIN_LOGICAL_SCALE` screen px per logical px and only when the present pass runs.
 */
export type CrtMode = 'off' | 'scanlines' | 'crt';
export const CRT_MODES: readonly CrtMode[] = ['off', 'scanlines', 'crt'];
/** Minimum whole screen pixels per logical pixel for the CRT / scanline pass. */
export const CRT_MIN_LOGICAL_SCALE = 3 as const;
// end c1

export type EffectiveGraphicsQuality = 'high' | 'balanced' | 'retro';

export interface RenderDiagnostics {
  readonly canvasW: number;
  readonly canvasH: number;
  readonly requestedQuality: GraphicsQuality;
  readonly effectiveQuality: EffectiveGraphicsQuality;
  readonly displayScaleMode: DisplayScaleMode;
  readonly isSoftwareWebGL: boolean;
  readonly shaderFallback: boolean;
  readonly activeLights: number;
  readonly presentPassActive: boolean;
  readonly fps: number;
  readonly crtActive?: boolean;
  readonly v8ArtEnabled?: boolean;
  readonly stageTileTerrainActive?: boolean;
  readonly v8LoadedPacks?: readonly string[];
  readonly atlasVramBytes: number;
  readonly totalVramBytes: number;
}
