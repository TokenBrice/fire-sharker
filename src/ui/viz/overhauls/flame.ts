// Overhauls v4 — `wpn_flame` (HG-9 Iron Bastion) Breach Flak Cannon Overhaul preview hook.
// Models the BREACH family (`lance`, bits 0..2: Shaped Charge 50% focused cone + pierce without stretching the 115–180 px
// hard flak wall, Bunker Buster fracture/shrapnel burst) and the BARRAGE family (`napalm`, bits 3..5: Shrapnel Craters
// ground flourish). BASTION (`backdraft`, bits 6..8: ordnance cutting/reflection and Aegis Flak Ring) previews the bare tier.
import type { OverhaulPreviewHook } from './types';

/** BREACH (bits 0..2) and BARRAGE (bits 3..5). */
const MODELED_BITS = 0b000_111_111;

export const FLAME_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(mask) {
    return mask & MODELED_BITS;
  },
};
