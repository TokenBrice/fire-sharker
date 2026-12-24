// Roster v2 — `wpn_seeker` (VX-5 Volt Wasp — Volt Wing-Pods) Overhaul preview hook.
// Models all 9 Wasp cards in `ShotPatternPreview`:
//   - VECTOR (bits 0..2): Pincer Lock (focal convergence + pod pierce), Crossfire Lattice (crossing focal rays + shred),
//     Focus Array (forward volt array links from pods to focal point).
//   - WHIP   (bits 3..5): Pendulum Whip (±36° wide counter-swivel + 15% speed), Brake Snap (turn-reversal vanguard snap
//     + volt shockwave burst), Volt Overdrive (overdrive cadence + volt arc discharges).
//   - ESCORT (bits 6..8): Pod Cutters (ordnance cutter sparks), Static Screen (static slow tethers linking consecutive
//     pods), Wingmate Link (4 orbiting escort pods, `OVERHAUL_CARD_VISUALS.wu_seeker_escort_3`).
import type { OverhaulPreviewHook } from './types';

/** All 9 Volt Wing-Pods Overhaul bits (VECTOR 0..2, WHIP 3..5, ESCORT 6..8). */
const MODELED_BITS = 0b111_111_111;

export const SEEKER_PREVIEW_HOOK: OverhaulPreviewHook = {
  modeledMask(mask) {
    return mask & MODELED_BITS;
  },
};
