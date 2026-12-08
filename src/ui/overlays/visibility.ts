// Fire Sharker v0.7 — pure overlay routing predicates (which modal owns the cabinet).
//
// Precedence (exactly one modal at a time, so exactly one focus-nav owner):
//   Debrief  >  Refit Bay (`DraftPickerOverlay`)  >  Pause.   The title screen hosts the Flight Deck.
import type { HudSnapshot } from '@app/hudStore';

export type OverlayKind = 'weaponSelect' | 'debrief' | 'refit' | 'pause' | null;

type S = Pick<HudSnapshot, 'screen' | 'phase' | 'paused' | 'refitOffer' | 'debrief'>;

export const showWeaponSelect = (s: S): boolean => s.screen === 'title';

export const showDebrief = (s: S): boolean => s.debrief !== null;

/** The Refit Bay owns the cabinet while the sim sits in `'RefitOffer'` with an active offer. */
export const showRefitBay = (s: S): boolean => s.debrief === null && s.phase === 'RefitOffer' && s.refitOffer.active;

export const showPause = (s: S): boolean => s.screen === 'combat' && s.paused && !showRefitBay(s) && s.debrief === null;

export function activeOverlay(s: S): OverlayKind {
  if (showWeaponSelect(s)) return 'weaponSelect';
  if (s.screen !== 'combat') return null;
  if (showDebrief(s)) return 'debrief';
  if (showRefitBay(s)) return 'refit';
  if (showPause(s)) return 'pause';
  return null;
}
