// Overhauls v4 — `wpn_flame` (HG-9 Iron Bastion) Breach Flak Cannon Overhaul preview hook.
// Models all 9 Iron Bastion cards in `ShotPatternPreview`:
//   - BREACH  (`lance`, bits 0..2): Shaped Charge 50% focused cone + pierce without stretching the 115–180 px hard flak
//     wall, Overpressure ramp, Bunker Buster fracture/shrapnel burst.
//   - BARRAGE (`napalm`, bits 3..5): Recoil Drive +15% fire rate + end-cap crater flourish, Flak Beacons N2 anchors
//     (`OVERHAUL_CARD_VISUALS.wu_flame_napalm_2`), Iron Curtain linked shock barrier (`OVERHAUL_CARD_VISUALS.wu_flame_napalm_3`).
//   - BASTION (`backdraft`, bits 6..8): Flak Screen 1.0 s & Counter-Battery 0.75 s 96 px flak shockwaves, Aegis Flak Ring
//     6 orbiting flak shields (`OVERHAUL_CARD_VISUALS.wu_flame_backdraft_3`).
import type { OverhaulPreviewHook } from './types';

/** All 9 Iron Bastion Overhaul bits (BREACH 0..2, BARRAGE 3..5, BASTION 6..8). */
const MODELED_BITS = 0b111_111_111;

export const FLAME_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(mask) {
    return mask & MODELED_BITS;
  },
};
