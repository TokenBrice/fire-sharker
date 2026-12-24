// Refit v2 — Overhaul render hook registry + the shared JAM / MARK / slow-field cues.
import type { WeaponId } from '@content/types';
import { drawBeamOverhauls } from './beam';
import { drawChakramOverhauls } from './chakram';
import { drawFlameOverhauls } from './flame';
import { drawFlamerOverhauls } from './flamer';
import { drawSeekerOverhauls } from './seeker';
import { drawSpreadOverhauls } from './spread';
import type { OverhaulDrawFn, OverhaulRenderFrame } from './types';

export type { OverhaulDrawFn, OverhaulRenderFrame } from './types';
export { pilotFlies } from './types';
export { drawJamSparks, drawMarkReticle, drawSlowedBulletUnderlay } from './shared';

export const OVERHAUL_DRAWERS: Readonly<Record<WeaponId, OverhaulDrawFn>> = {
  wpn_spread: drawSpreadOverhauls,
  wpn_flame: drawFlameOverhauls,
  wpn_beam: drawBeamOverhauls,
  wpn_seeker: drawSeekerOverhauls,
  wpn_flamer: drawFlamerOverhauls,
  wpn_chakram: drawChakramOverhauls,
};

const DRAW_ORDER: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer', 'wpn_chakram'];

/** Runs every weapon seat's draw hook once (fixed order; each hook filters its own pilots). */
export function drawWeaponOverhauls(frame: OverhaulRenderFrame): void {
  for (let i = 0; i < DRAW_ORDER.length; i++) OVERHAUL_DRAWERS[DRAW_ORDER[i]!](frame);
}
