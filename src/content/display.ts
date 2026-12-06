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

export type DisplayScaleMode = 'sharp_fit' | 'integer';

export type GraphicsQuality = 'auto' | 'high' | 'balanced' | 'retro';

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
}
