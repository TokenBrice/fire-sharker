// Refit v2 — `wpn_beam` (Prism Lancer) Overhaul preview hook. Wave 1 stub: no card is modeled yet, so the Shot Pattern
// Preview draws the bare tier for every mask (matching the gated sim). The beam seat fills this in Wave 2.
import type { OverhaulPreviewHook } from './types';

export const BEAM_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask() {
    return 0;
  },
};
