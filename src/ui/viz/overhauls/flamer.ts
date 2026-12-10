// Overhauls v3 — `wpn_flamer` (Fire Shark) Overhaul preview hook. The preview flies a still, unfocused plane with no
// bomb, so it models the HYDRA family: Hydra Steering's 50% wider flank sweep (`sweepArcBonusAng`; the counter-sweep
// lean and Wide Wings' speed arc need movement), and Wide Wings / Fire-Ring Whirls burning what they touch (the burn
// flourish). Dragon (Focus) and Nova (post-bomb) cards preview as the bare tier.
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import type { OverhaulPreviewHook } from './types';

const MODELED =
  (1 << WEAPON_UPGRADES.wu_flamer_hydra_1.bit) | (1 << WEAPON_UPGRADES.wu_flamer_hydra_2.bit) | (1 << WEAPON_UPGRADES.wu_flamer_hydra_3.bit);

export const FLAMER_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(mask) {
    return mask & MODELED;
  },
};
