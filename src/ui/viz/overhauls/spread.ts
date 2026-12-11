// Overhauls v3 — `wpn_spread` (Cyan Shrike) Overhaul preview hook. The Shot Pattern Preview draws the unfocused,
// level-flight volley of a still plane, so it models Wall-Bank's two side-wall bounces (`wallBounces: 2` on Slipstream
// II / III). Choke and Breach Cannon act only while focused, Kinetic Fan only while strafing or climbing, and blades,
// flak and the Choke fizzle need live targets or a range the preview does not draw: they preview as the bare tier.
import type { OverhaulPreviewHook } from './types';

/** Slipstream II + III (bits 4, 5). */
const WALL_BANK_BITS = (1 << 4) | (1 << 5);

export const SPREAD_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(mask) {
    return mask & WALL_BANK_BITS;
  },
};
