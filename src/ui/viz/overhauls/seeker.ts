// Refit v2 — `wpn_seeker` (Volt Wasp) Overhaul preview hook. No Wasp card is modeled yet: guided lanes, graze marks
// and picket screens have no `patternModel.ts` geometry, and the Escort Ring orbit needs an `OVERHAUL_CARD_VISUALS`
// entry (`wu_seeker_escort_3: { orbit: 'escort' }`) before its bit can be modeled. Every mask previews the bare tier.
import type { OverhaulPreviewHook } from './types';

export const SEEKER_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask() {
    return 0;
  },
};
