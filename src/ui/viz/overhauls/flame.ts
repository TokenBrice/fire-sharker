// Overhauls v3 — `wpn_flame` (Torch Bulwark) Overhaul preview hook. The Shot Pattern Preview models the LANCE family (the
// focused jet's 50% cone and extra pierce; White Heat's ignition and fireball burst as burn + splash; heat and its
// unfocused −20% cost are damage, with no geometry) and the NAPALM family's burning-ground flourish (burn + splash). The
// preview has no reach channel, so Scorched Earth's −15% reach is not drawn. NAPALM anchors / links and every BACKDRAFT
// card (ordnance cutting and bursts, reflection, the Aegis ring and its −25% damage cost) have no preview geometry and
// draw the bare tier.
import type { OverhaulPreviewHook } from './types';

/** LANCE (bits 0..2) and NAPALM (bits 3..5). */
const MODELED_BITS = 0b000_111_111;

export const FLAME_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(mask) {
    return mask & MODELED_BITS;
  },
};
