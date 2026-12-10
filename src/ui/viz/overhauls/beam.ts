// Refit v2 — `wpn_beam` (Prism Lancer) Overhaul preview hook. The Shot Pattern Preview flies unfocused and straight,
// so Collimator, Strafe Prism and the Tesla arcs preview as the bare tier; Prism Split (`childCount` rays) and
// Mirror Walls (`wallBounces`) are the cards `patternModel.ts` can draw.
import type { OverhaulPreviewHook } from './types';

/** Bits 4 (`wu_beam_refr_2`) and 5 (`wu_beam_refr_3`). */
const MODELED_BITS = (1 << 4) | (1 << 5);

export const BEAM_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(upgradeMask) {
    return upgradeMask & MODELED_BITS;
  },
};
