// Refit v2 — `wpn_flamer` (Fire Shark) Overhaul preview hook. The preview flies a still, unfocused plane with no bomb,
// so Dragon (Focus), Hydra Steering (strafe) and Nova (post-bomb) cards preview as the bare tier. Wide Wings and
// Fire-Ring Whirls burn what they touch, which the preview shows as the burn flourish.
import { WEAPON_UPGRADES } from '@content/weaponUpgrades';
import type { OverhaulPreviewHook } from './types';

const MODELED = (1 << WEAPON_UPGRADES.wu_flamer_hydra_2.bit) | (1 << WEAPON_UPGRADES.wu_flamer_hydra_3.bit);

export const FLAMER_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(mask) {
    return mask & MODELED;
  },
};
