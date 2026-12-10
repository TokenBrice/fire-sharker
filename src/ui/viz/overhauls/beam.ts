// Overhauls v3 — `wpn_beam` (Prism Lancer) Overhaul preview hook. The Shot Pattern Preview flies a still, unfocused
// plane, so Collimator / Harmonic Lock / Rail Cannon (Focus only), Strafe Prism (strafe only) and the Tesla arcs
// (partner / kill nodes) preview as the bare tier; Prism Split (`childCount` ±25° rays) and Mirror Walls (two
// `wallBounces`) are the cards `patternModel.ts` can draw.
import type { OverhaulPreviewHook } from './types';

/** Bits 4 (`wu_beam_refr_2`) and 5 (`wu_beam_refr_3`). */
const MODELED_BITS = (1 << 4) | (1 << 5);

export const BEAM_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(upgradeMask) {
    return upgradeMask & MODELED_BITS;
  },
};
