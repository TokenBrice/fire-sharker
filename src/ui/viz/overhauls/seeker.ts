// Refit v2 — `wpn_seeker` (Volt Wasp) Overhaul preview hook. Wave 1 stub: no card is modeled yet, so the Shot Pattern
// Preview draws the bare tier for every mask (matching the gated sim). The seeker seat fills this in Wave 2.
import type { OverhaulPreviewHook } from './types';

export const SEEKER_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask() {
    return 0;
  },
};
