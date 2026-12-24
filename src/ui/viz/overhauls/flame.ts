// Overhauls v4 — `wpn_flame` (HG-9 Iron Bastion) Breach Flak Cannon Overhaul preview hook.
// Models all 9 Iron Bastion cards in `ShotPatternPreview`:
//   - FLAK WALL (`lance`, bits 0..2): Airburst Wall +35% wider focused flak arc + pierce without stretching the 150–180 px
//     hard flak wall, Concussion Shells focused shove wave cue, Bunker Buster burn/splash & 30 px Flak Smoke puff at wallY + 30 px.
//   - BARRAGE (`napalm`, bits 3..5): Recoil Strafe mobile weave + moving +15% cadence + unfocused ±18° flank strafe lean + craters,
//     Drop Mines 60 t mobile N2 anchors at wallY + 24 px (`OVERHAUL_CARD_VISUALS.wu_flame_napalm_2`), Rolling Barrage linked
//     curtain (`OVERHAUL_CARD_VISUALS.wu_flame_napalm_3`).
//   - BASTION (`backdraft`, bits 6..8): Flak Screen 1.0 s & Counter-Battery 0.75 s 96 px flak shockwaves, Aegis Flak Ring
//     6 orbiting flak shields (`OVERHAUL_CARD_VISUALS.wu_flame_backdraft_3`).
import type { OverhaulPreviewHook } from './types';

/** All 9 Iron Bastion Overhaul bits (FLAK WALL 0..2, BARRAGE 3..5, BASTION 6..8). */
const MODELED_BITS = 0b111_111_111;

export const FLAME_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(mask) {
    return mask & MODELED_BITS;
  },
};
