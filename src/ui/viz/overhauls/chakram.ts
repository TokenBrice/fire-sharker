// Roster v2 — `wpn_chakram` (KX-6 Cobalt Glaive — Kinetic Chakram) Overhaul preview hook.
// Models all 9 Chakram cards in `ShotPatternPreview`:
//   - SAWLANCE  (bits 0..2): Return Lance (50% throw fan + 15% faster return), Apex Saw (21-tick apex hover grinding
//     with saw sparks), Glaive Guillotine (every 3rd throw hurls a piercing Grand Glaive).
//   - SLINGSHOT (bits 3..5): Curve Pull (curved strafe throws + wider return steering), Catch Chain (catch-stacking
//     throw speed + cadence tempo), Ricochet Slingshot (2 side-wall bank ricochets + faster returns).
//   - AEGIS     (bits 6..8): Blade Parry (returning blade parry halo + sparks), Slipstream Wake (apex-planted slow
//     vortices, `OVERHAUL_CARD_VISUALS.wu_chakram_aegis_2`), Wingmate Relay (4 orbiting Cobalt guard blades,
//     `OVERHAUL_CARD_VISUALS.wu_chakram_aegis_3`).
import type { OverhaulPreviewHook } from './types';

/** All 9 Kinetic Chakram Overhaul bits (SAWLANCE 0..2, SLINGSHOT 3..5, AEGIS 6..8). */
const MODELED_BITS = 0b111_111_111;

export const CHAKRAM_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(mask) {
    return mask & MODELED_BITS;
  },
};
