// Overhauls v3 — `wpn_seeker` (Volt Wasp) Overhaul preview hook. The Shot Pattern Preview flies a still, unfocused plane
// with no grazes and no enemy ordnance, so GUIDANCE (focused reticle, beacon), STATIC (graze marks, Lightning Rod) and the
// Interceptor / Picket micros (they need ordnance) all fire the bare homing salvo there. Only the Escort Ring is drawn:
// its 6 drones orbit the plane (`OVERHAUL_CARD_VISUALS` `wu_seeker_escort_3: { orbit: 'escort' }`).
import type { OverhaulPreviewHook } from './types';

/** Escort Ring (ESCORT rank III, bit 8). */
const MODELED_BITS = 1 << 8;

export const SEEKER_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(mask) {
    return mask & MODELED_BITS;
  },
};
