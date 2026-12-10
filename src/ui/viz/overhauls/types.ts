// Refit v2 — per-weapon Overhaul preview hook contract (see docs/plans/refit-v2-w2-contract.md).

export interface OverhaulPreviewHook {
  /**
   * Bits of `upgradeMask` (0..8) whose cards the preview geometry models. `patternModel.ts` resolves cones, lanes,
   * fuses, anchors, orbits and surges from these bits only; unmodeled cards preview as the bare tier.
   */
  modeledMask(upgradeMask: number): number;
}
