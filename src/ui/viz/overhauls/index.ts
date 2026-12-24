// Refit v2 — Overhaul preview hook registry (one hook per weapon seat).
import type { WeaponId } from '@content/types';
import { BEAM_PREVIEW_HOOK } from './beam';
import { CHAKRAM_PREVIEW_HOOK } from './chakram';
import { FLAME_PREVIEW_HOOK } from './flame';
import { FLAMER_PREVIEW_HOOK } from './flamer';
import { SEEKER_PREVIEW_HOOK } from './seeker';
import { SPREAD_PREVIEW_HOOK } from './spread';
import type { OverhaulPreviewHook } from './types';

export type { OverhaulPreviewHook } from './types';

export const OVERHAUL_PREVIEW_HOOKS: Readonly<Record<WeaponId, OverhaulPreviewHook>> = {
  wpn_spread: SPREAD_PREVIEW_HOOK,
  wpn_flame: FLAME_PREVIEW_HOOK,
  wpn_beam: BEAM_PREVIEW_HOOK,
  wpn_seeker: SEEKER_PREVIEW_HOOK,
  wpn_flamer: FLAMER_PREVIEW_HOOK,
  wpn_chakram: CHAKRAM_PREVIEW_HOOK,
};

/** The mask bits the preview models for `weaponId` (Wave 1: none — every card previews the bare tier). */
export function previewModeledMask(weaponId: WeaponId, upgradeMask: number): number {
  return OVERHAUL_PREVIEW_HOOKS[weaponId].modeledMask(upgradeMask) & upgradeMask;
}
