// Fire Sharker v0.7 — routes the single active combat modal into `CombatFrame`'s overlay slot.
//
//   <CombatFrame snapshot={s} actions={a} canvasMountRef={mount}>
//     <CombatOverlays snapshot={s} actions={a} />
//   </CombatFrame>
import { useEffect, useMemo, useState } from 'react';
import type { GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import { activeOverlay } from './visibility';
import { DebriefOverlay } from './DebriefOverlay';
import { DraftPickerOverlay } from './DraftPickerOverlay';
import { PauseOverlay, SlimFullscreen } from './PauseOverlay';
import { SectorLoadErrorOverlay } from './SectorLoadErrorOverlay';
import type { RefitPilotInput } from './refitModel';

function refitPilotInput(p: PilotHudSnapshot): RefitPilotInput {
  return {
    weaponId: p.weaponId,
    upgradeMask: p.upgradeMask,
    modules: p.modules,
    moduleMask: p.moduleMask,
    moduleRerollsRemaining: p.moduleRerollsRemaining,
    status: p.status,
    combatStats: p.combatStats,
    shieldCharges: p.shieldCharges,
    bombs: p.bombs,
  };
}

/** Refit Bay host: per-pilot inputs → `controller.submitDraftCommand` (replay-recorded `DraftCommand`). */
function RefitBay({ snapshot, actions }: { readonly snapshot: HudSnapshot; readonly actions: GameActions }) {
  const [p1, p2] = snapshot.pilots;
  const coop = snapshot.mode === 'coop';
  const pilots = useMemo<readonly [RefitPilotInput, RefitPilotInput | null]>(
    () => [refitPilotInput(p1), coop ? refitPilotInput(p2) : null],
    [p1, p2, coop],
  );
  return (
    <DraftPickerOverlay
      {...(snapshot.online ? { localPilot: snapshot.online.pilot } : {})}
      offer={snapshot.refitOffer}
      pilots={pilots}
      coopInputStatus={snapshot.coopInputStatus}
      onDraftAction={(pilot, action) => actions.submitDraftCommand(pilot, action)}
      onBlocked={() => actions.playUiCue('ui_error')}
    />
  );
}

function RoomStats({ room }: { room: NonNullable<HudSnapshot['online']> }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (room.reconnectUntil === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [room.reconnectUntil]);
  const remaining = room.reconnectUntil === null ? null : Math.max(0, Math.ceil((room.reconnectUntil - now) / 1000));
  return (
    <p>
      {room.rttMs === null ? 'RTT pending' : `RTT ~${room.rttMs} ms`}
      {remaining !== null && ` · Reconnect window ${remaining}s`}
    </p>
  );
}

export function CombatOverlays({
  snapshot,
  actions,
}: {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}) {
  const room = snapshot.online;
  const overlay = activeOverlay(snapshot);
  // A failed display or sector load needs its own Retry / Abort: resuming the room cannot fix it.
  if (room && snapshot.paused && !snapshot.debrief && overlay !== 'sectorLoadError') {
    // A finished wingmate has already supplied the final input. Only a local
    // reconnect can still block the trailing pilot.
    if (room.status === 'playing' && room.finished[1 - room.pilot]) return null;
    const mine = room.held[room.pilot];
    return (
      <div className="fs-modal" role="dialog" aria-modal="true" aria-label="Room paused">
        <div className="fs-room-card fs-deck-card">
          <h2>Room paused</h2>
          <p role="status">
            {room.message || (mine ? 'Resume when you are ready.' : 'Waiting for your wingmate to resume.')}
          </p>
          <RoomStats room={room} />
          {mine && (
            <button
              className="fs-btn-cta"
              disabled={!room.connected.every(Boolean) || room.status !== 'playing'}
              onClick={() => actions.setPaused(false)}
            >
              Resume flight
            </button>
          )}
          <SlimFullscreen actions={actions} />
          <button onClick={() => actions.abortToFlightDeck()}>Leave room</button>
        </div>
      </div>
    );
  }
  switch (overlay) {
    case 'debrief':
      return <DebriefOverlay snapshot={snapshot} actions={actions} />;
    case 'sectorLoadError':
      return <SectorLoadErrorOverlay snapshot={snapshot} actions={actions} />;
    case 'refit':
      // Keyed per bay (not per pick) so a co-op partner's pick never resets the other pilot's cursor.
      return <RefitBay key={`refit-${snapshot.refitOffer.sectorIndex}`} snapshot={snapshot} actions={actions} />;
    case 'pause':
      return <PauseOverlay snapshot={snapshot} actions={actions} />;
    default:
      return null;
  }
}
