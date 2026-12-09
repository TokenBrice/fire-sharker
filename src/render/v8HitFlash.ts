// Fire Sharker v0.8 (task a1) — warm-ivory translucent hit-flash style under `?v8art=1`.
//
// Full-white (0xffffff @ 0.90 alpha) silhouettes wipe out internal shading and outlines on large
// warships, elevator hazard pits, and boss cores. Under `?v8art=1` we replace it with a ~55%
// warm-ivory tint so the hit still reads clearly while keeping sprite shading and dark outlines
// visible, and keep the `reducedFlash` accessibility path strictly gentler.

/** Warm ivory tint (H ≈ 43°, S ≈ 0.21, V = 1.0; safely outside the forbidden magenta band). */
export const V8_HIT_FLASH_TINT = 0xfff0c8;

/** Peak overlay alpha under `?v8art=1` (normal vs reduced-flash accessibility). */
export const V8_HIT_FLASH_PEAK_ALPHA = 0.55;
export const V8_HIT_FLASH_REDUCED_PEAK_ALPHA = 0.28;

/** Legacy normal/reduced peak alphas in `VfxSystem.hitFlashAlpha` (kept in sync for exact scaling). */
const LEGACY_PEAK_ALPHA = 0.9;
const LEGACY_REDUCED_PEAK_ALPHA = 0.4;

export interface HitFlashStyle {
  readonly tint: number;
  readonly alpha: number;
}

/**
 * Map a raw hit-flash alpha from `VfxSystem.hitFlashAlpha` to `(tint, alpha)`.
 * Flag off returns `{ tint: 0xffffff, alpha: rawAlpha }` unchanged.
 */
export function resolveHitFlashStyle(
  rawAlpha: number,
  v8Art: boolean,
  reducedFlash: boolean,
): HitFlashStyle {
  if (!v8Art || rawAlpha <= 0) {
    return { tint: 0xffffff, alpha: rawAlpha };
  }
  const scale = reducedFlash
    ? V8_HIT_FLASH_REDUCED_PEAK_ALPHA / LEGACY_REDUCED_PEAK_ALPHA
    : V8_HIT_FLASH_PEAK_ALPHA / LEGACY_PEAK_ALPHA;
  return {
    tint: V8_HIT_FLASH_TINT,
    alpha: Math.min(1, rawAlpha * scale),
  };
}
