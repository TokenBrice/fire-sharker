// Fire Sharker v0.7 — routes the single active combat modal into `CombatFrame`'s overlay slot.
//
//   <CombatFrame snapshot={s} actions={a} canvasMountRef={mount}>
//     <CombatOverlays snapshot={s} actions={a} />
//   </CombatFrame>
import { memo, useEffect, useMemo, useState } from 'react';
import type { GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import { useSlimFlight } from '../hud/useSlimFlight';
import { Icon, useClickOnConfirm } from '../kit';
import { useFocusNav, useModalFocusTrap } from '../nav/useFocusNav';
import { activeOverlay } from './visibility';
import { DebriefOverlay } from './DebriefOverlay';
import { DraftPickerOverlay } from './DraftPickerOverlay';
import { PauseOverlay } from './PauseOverlay';
import { SectorLoadErrorOverlay, type SectorLoadErrorOverlayProps } from './SectorLoadErrorOverlay';
import type { RefitPilotInput } from './refitModel';

/** Delay before showing the non-blocking `"LOADING STAGE..."` chip while sector packs warm. */
export const PREPARING_SECTOR_DELAY_MS = 250;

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

type RoomPauseControl = 'resume' | 'fullscreen' | 'leave';

function RoomPausedDialog({
  room,
  actions,
  localFault = false,
}: {
  readonly room: NonNullable<HudSnapshot['online']>;
  readonly actions: GameActions;
  /** This device stopped on an error after the wingmate finished, so the relay holds nothing on our behalf. */
  readonly localFault?: boolean;
}) {
  const { containerRef, onConfirm } = useClickOnConfirm();
  useModalFocusTrap(containerRef, true);
  const mine = localFault || room.held[room.pilot];
  const canResume = mine && room.connected.every(Boolean) && room.status === 'playing';
  const slim = useSlimFlight();
  const showFullscreen = slim && typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);

  const controls = useMemo<readonly RoomPauseControl[]>(() => {
    const out: RoomPauseControl[] = [];
    if (mine) out.push('resume');
    if (showFullscreen) out.push('fullscreen');
    out.push('leave');
    return out;
  }, [mine, showFullscreen]);

  const leaveIndex = controls.indexOf('leave');
  const nav = useFocusNav({
    itemCount: controls.length,
    initialIndex: canResume ? 0 : leaveIndex,
    ignoreEscapeCancel: true,
    cancelOnRelease: true,
    onConfirm,
    onCancel: () => {
      if (canResume) actions.setPaused(false);
    },
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });

  useEffect(() => {
    if (mine && !canResume && nav.focusedIndex === 0) nav.setFocusedIndex(leaveIndex);
  }, [mine, canResume, nav.focusedIndex, leaveIndex, nav.setFocusedIndex]);

  const itemFor = (control: RoomPauseControl, disabled = false) =>
    nav.getItemProps(controls.indexOf(control), { disabled });

  return (
    <div ref={containerRef} className="fs-modal" role="dialog" aria-modal="true" aria-label="Room paused" data-testid="room-paused-dialog">
      <div className="fs-room-card fs-deck-card">
        <h2>Room paused</h2>
        <p role="status">
          {localFault ? 'This device hit an error. Resume, or leave the room.' : room.message || (mine ? 'Resume when you are ready.' : 'Waiting for your wingmate to resume.')}
        </p>
        <RoomStats room={room} />
        {mine && (
          <button
            type="button"
            {...itemFor('resume', !canResume)}
            className="fs-btn-cta"
            disabled={!canResume}
            onClick={() => actions.setPaused(false)}
          >
            Resume flight
          </button>
        )}
        {showFullscreen && (
          <button
            type="button"
            {...itemFor('fullscreen')}
            className="fs-btn"
            data-confirm-focused
            onClick={() => actions.toggleFullscreen()}
          >
            <Icon name="fullscreen" size={16} /> Fullscreen
          </button>
        )}
        <button type="button" {...itemFor('leave')} onClick={() => actions.abortToFlightDeck()}>
          Leave room
        </button>
      </div>
    </div>
  );
}

export interface CombatOverlaysProps extends Pick<SectorLoadErrorOverlayProps, 'onLeaveFailedLoad' | 'hasSteppedCombat'> {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

function combatOverlaysEqual(prev: CombatOverlaysProps, next: CombatOverlaysProps): boolean {
  if (prev.actions !== next.actions) return false;
  if (prev.onLeaveFailedLoad !== next.onLeaveFailedLoad || prev.hasSteppedCombat !== next.hasSteppedCombat) return false;
  if (prev.snapshot === next.snapshot) return true;
  return (
    activeOverlay(prev.snapshot) === null &&
    activeOverlay(next.snapshot) === null &&
    prev.snapshot.preparingSector !== true &&
    next.snapshot.preparingSector !== true &&
    prev.snapshot.paused === false &&
    next.snapshot.paused === false &&
    prev.snapshot.online === next.snapshot.online
  );
}

export const CombatOverlays = memo(function CombatOverlays({
  snapshot,
  actions,
  onLeaveFailedLoad,
  hasSteppedCombat,
}: CombatOverlaysProps) {
  const room = snapshot.online;
  const overlay = activeOverlay(snapshot);
  const preparing = snapshot.preparingSector === true;
  const [showLoadingChip, setShowLoadingChip] = useState(false);

  useEffect(() => {
    if (!preparing) {
      setShowLoadingChip(false);
      return;
    }
    const timer = setTimeout(() => setShowLoadingChip(true), PREPARING_SECTOR_DELAY_MS);
    return () => clearTimeout(timer);
  }, [preparing]);

  const loadingChip =
    showLoadingChip && overlay !== 'sectorLoadError' ? (
      <div className="fs-loading-chip" role="status" aria-live="polite" data-testid="preparing-sector-chip">
        LOADING STAGE...
      </div>
    ) : null;

  // A failed display or sector load needs its own Retry / Abort: resuming the room cannot fix it.
  if (room && snapshot.paused && !snapshot.debrief && overlay !== 'sectorLoadError') {
    // A finished wingmate has already supplied the final input, so the relay no longer holds the
    // trailing pilot. While both are connected, only a local frame fault can still pause this device.
    const peerFinished = room.status === 'playing' && room.finished[1 - room.pilot] === true;
    if (peerFinished && !room.connected.every(Boolean)) return loadingChip;
    return (
      <>
        <RoomPausedDialog room={room} actions={actions} localFault={peerFinished} />
        {loadingChip}
      </>
    );
  }
  let modal = null;
  switch (overlay) {
    case 'debrief':
      modal = <DebriefOverlay snapshot={snapshot} actions={actions} />;
      break;
    case 'sectorLoadError':
      modal = (
        <SectorLoadErrorOverlay
          snapshot={snapshot}
          actions={actions}
          onLeaveFailedLoad={onLeaveFailedLoad}
          hasSteppedCombat={hasSteppedCombat}
        />
      );
      break;
    case 'refit':
      // Keyed per bay (not per pick) so a co-op partner's pick never resets the other pilot's cursor.
      modal = <RefitBay key={`refit-${snapshot.refitOffer.sectorIndex}`} snapshot={snapshot} actions={actions} />;
      break;
    case 'pause':
      modal = <PauseOverlay snapshot={snapshot} actions={actions} />;
      break;
    default:
      modal = null;
      break;
  }
  return (
    <>
      {modal}
      {loadingChip}
    </>
  );
}, combatOverlaysEqual);
