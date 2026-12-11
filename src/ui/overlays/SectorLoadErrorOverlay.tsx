// Retry and return stay available for display failures. Only prepared stages can use fallback art.
import type { GameActions, HudSnapshot } from '@app/hudStore';
import { Icon, NavButton, PromptBar, useClickOnConfirm } from '../kit';
import { useFocusNav, useModalFocusTrap } from '../nav/useFocusNav';

export interface SectorLoadErrorOverlayProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

export function SectorLoadErrorOverlay({ snapshot: s, actions }: SectorLoadErrorOverlayProps) {
  const err = s.sectorLoadError;
  const rendererFailed = err?.kind === 'renderer';
  const retrying = err?.retrying === true;
  const { containerRef, onConfirm } = useClickOnConfirm();
  useModalFocusTrap(containerRef, true);

  const returnToTitle = (): void => {
    actions.playUiCue('ui_cancel');
    if (s.tick > 0) actions.abortToFlightDeck();
    else actions.openTitle();
  };

  const nav = useFocusNav({
    itemCount: rendererFailed ? 2 : 3,
    initialIndex: 0,
    ignoreEscapeCancel: true,
    cancelOnRelease: true,
    onConfirm,
    onCancel: returnToTitle,
    onBlocked: () => actions.playUiCue('ui_error'),
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });

  if (err === null) return null;

  return (
    <div
      className="fs-modal"
      ref={containerRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="sector-load-error-title"
      data-testid="sector-load-error-overlay"
    >
      <div className="fs-modal-card fs-deck-card is-narrow">
        <header className="fs-modal-head">
          <span className="fs-kicker">
            {rendererFailed ? 'DISPLAY ERROR' : 'STAGE ASSET ERROR'} · {s.sectorName.toUpperCase()}
          </span>
          <h2 id="sector-load-error-title" className="fs-modal-title tone-amber">
            <Icon name="warning" size={22} /> {rendererFailed ? 'DISPLAY UNAVAILABLE' : 'STAGE LOAD FAILED'}
          </h2>
        </header>

        <div className="fs-banner tone-amber" role="status" data-testid="sector-load-error-detail">
          <strong>
            <Icon name="warning" size={12} /> {rendererFailed ? 'DISPLAY' : 'ASSETS'}
          </strong>{' '}
          {retrying ? 'Retrying…' : err.message}
        </div>

        <p className="fs-modal-note">
          {rendererFailed
            ? 'RETRY THE DISPLAY OR RETURN TO THE FLIGHT DECK.'
            : 'CONTINUE WITH PLACEHOLDERS AND NEUTRAL GROUND, OR RETRY FOR FULL STAGE ART.'}
        </p>

        <div className="fs-menu">
          <NavButton
            nav={nav.getItemProps(0, { disabled: retrying })}
            className="fs-btn-wide fs-btn-cta"
            testId="sector-load-retry"
            disabled={retrying}
            onActivate={() => {
              actions.playUiCue('ui_confirm');
              actions.retrySectorLoad();
            }}
          >
            <Icon name="restart" size={14} /> {retrying ? 'RETRYING…' : rendererFailed ? 'RETRY DISPLAY' : 'RETRY STAGE LOAD'}
          </NavButton>
          {!rendererFailed && (
            <NavButton
              nav={nav.getItemProps(1, { disabled: retrying })}
              className="fs-btn-wide"
              testId="sector-load-continue"
              disabled={retrying}
              onActivate={() => {
                actions.playUiCue('ui_confirm');
                actions.continueWithDegradedAssets();
              }}
            >
              <Icon name="play" size={14} /> CONTINUE WITH FALLBACK
            </NavButton>
          )}
          <NavButton
            nav={nav.getItemProps(rendererFailed ? 1 : 2)}
            className="fs-btn-wide fs-btn-danger"
            testId="sector-load-title"
            onActivate={returnToTitle}
          >
            <Icon name="abort" size={14} /> {s.tick > 0 ? 'ABORT SORTIE' : 'RETURN TO TITLE'}
          </NavButton>
        </div>

        <PromptBar
          actions={[
            { intent: 'confirm', label: 'SELECT' },
            { intent: 'cancel', label: 'TITLE', keys: ['X'] },
          ]}
        />
      </div>
    </div>
  );
}
