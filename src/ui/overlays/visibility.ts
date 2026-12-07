// Fire Sharker v0.4 — pure overlay routing predicates (which modal owns the cabinet).
//
// Precedence (exactly one modal at a time, so exactly one focus-nav owner):
//   Debrief  >  Hades Draft / Retrofit Picker  >  Pause.   Title screen hosts the Weapon Select launcher.
import type { HudSnapshot } from '@app/hudStore';

export type OverlayKind = 'weaponSelect' | 'debrief' | 'retrofit' | 'pause' | null;

type S = Pick<HudSnapshot, 'screen' | 'phase' | 'paused' | 'draftOffer' | 'retrofitOffer' | 'debrief'>;

const hasActiveOffer = (s: Pick<S, 'draftOffer' | 'retrofitOffer'>): boolean =>
  s.draftOffer.active || s.retrofitOffer.active;

export const showWeaponSelect = (s: S): boolean => s.screen === 'title';

export const showDebrief = (s: S): boolean => s.debrief !== null;

export const showRetrofitPicker = (s: S): boolean =>
  s.debrief === null && s.phase === 'RetrofitOffer' && hasActiveOffer(s);

export const showPause = (s: S): boolean =>
  s.screen === 'combat' && s.paused && !showRetrofitPicker(s) && s.debrief === null;

export function activeOverlay(s: S): OverlayKind {
  if (showWeaponSelect(s)) return 'weaponSelect';
  if (s.screen !== 'combat') return null;
  if (showDebrief(s)) return 'debrief';
  if (showRetrofitPicker(s)) return 'retrofit';
  if (showPause(s)) return 'pause';
  return null;
}
