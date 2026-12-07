// Fire Sharker v0.4 — routes the single active combat modal into `CombatFrame`'s overlay slot.
//
//   <CombatFrame snapshot={s} actions={a} canvasMountRef={mount}>
//     <CombatOverlays snapshot={s} actions={a} />
//   </CombatFrame>
import type { GameActions, HudSnapshot } from '@app/hudStore';
import { activeOverlay } from './visibility';
import { DebriefOverlay } from './DebriefOverlay';
import { PauseOverlay } from './PauseOverlay';
import { RetrofitPickerOverlay } from './RetrofitPickerOverlay';

export function CombatOverlays({ snapshot, actions }: { readonly snapshot: HudSnapshot; readonly actions: GameActions }) {
  switch (activeOverlay(snapshot)) {
    case 'debrief':
      return <DebriefOverlay snapshot={snapshot} actions={actions} />;
    case 'retrofit': {
      const offerKey = snapshot.draftOffer.active
        ? `draft-${snapshot.draftOffer.pickIndex}-${snapshot.draftOffer.draftKind}-${snapshot.draftOffer.pendingQueue.length}`
        : `rf-${snapshot.retrofitOffer.pickIndex}`;
      return <RetrofitPickerOverlay key={offerKey} snapshot={snapshot} actions={actions} />;
    }
    case 'pause':
      return <PauseOverlay snapshot={snapshot} actions={actions} />;
    default:
      return null;
  }
}
