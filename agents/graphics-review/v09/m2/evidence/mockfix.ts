// Test-side counterfactual hooks applied through vi.mock in each experiment file (never edits src):
//   SEEKER_FIX=1  bare-tier seekers keep their true speed while steering (the Overhaul branch of
//                 `seekerSteerSpeedFx`), i.e. the v0.6 behaviour, instead of max(|vx|, |vy|).
import { intSqrt } from '@sim/math/fixed';
export function fixedSteer(orig: (mask: number, vx: number, vy: number) => number) {
  return (mask: number, vx: number, vy: number) => (process.env.SEEKER_FIX === '1' ? intSqrt(vx * vx + vy * vy) : orig(mask, vx, vy));
}
