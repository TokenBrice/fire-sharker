// Fire Sharker v0.8 — blocking stage asset load-failure modal (sprite pack / tile kit load error).
//
// Reuses the Pause / Flight Deck `fs-modal` alertdialog pattern with focus-nav, offering:
//  1. RETRY STAGE LOAD (re-attempts uncached pack & tile-kit loads)
//  2. CONTINUE WITH FALLBACK (plays with hazard-striped placeholders / neutral mid-tone ground)
//  3. RETURN TO TITLE (leaves combat cleanly to the Flight Deck)
import type { GameActions, HudSnapshot } from '@app/hudStore';
import { Icon, NavButton, PromptBar, useClickOnConfirm } from '../kit';
import { useFocusNav, useModalFocusTrap } from '../nav/useFocusNav';

export interface SectorLoadErrorOverlayProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

export function SectorLoadErrorOverlay({ snapshot: s, actions }: SectorLoadErrorOverlayProps) {
  const err = s.sectorLoadError;
  const { containerRef, onConfirm } = useClickOnConfirm();
  useModalFocusTrap(containerRef, true);

  const returnToTitle = (): void => {
    actions.playUiCue('ui_cancel');
    if (s.tick > 0) actions.abortToFlightDeck();
    else actions.openTitle();
  };

  const nav = useFocusNav({
    itemCount: 3,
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
            STAGE ASSET ERROR · {s.sectorName.toUpperCase()}
          </span>
          <h2 id="sector-load-error-title" className="fs-modal-title tone-amber">
            <Icon name="warning" size={22} /> STAGE LOAD FAILED
          </h2>
        </header>

        <div className="fs-banner tone-amber" role="status" data-testid="sector-load-error-detail">
          <strong>
            <Icon name="warning" size={12} /> ASSETS
          </strong>{' '}
          {err.message}
        </div>

        <p className="fs-modal-note">
          RETRY LOADING STAGE ASSETS OR RETURN TO THE FLIGHT DECK. CONTINUING USES FALLBACK PLACEHOLDERS AND NEUTRAL GROUND.
        </p>

        <div className="fs-menu">
          <NavButton
            nav={nav.getItemProps(0)}
            className="fs-btn-wide fs-btn-cta"
            testId="sector-load-retry"
            onActivate={() => {
              actions.playUiCue('ui_confirm');
              actions.retrySectorLoad();
            }}
          >
            <Icon name="restart" size={14} /> RETRY STAGE LOAD
          </NavButton>
          <NavButton
            nav={nav.getItemProps(1)}
            className="fs-btn-wide"
            testId="sector-load-continue"
            onActivate={() => {
              actions.playUiCue('ui_confirm');
              actions.continueWithDegradedAssets();
            }}
          >
            <Icon name="play" size={14} /> CONTINUE WITH FALLBACK
          </NavButton>
          <NavButton
            nav={nav.getItemProps(2)}
            className="fs-btn-wide fs-btn-danger"
            testId="sector-load-title"
            onActivate={returnToTitle}
          >
            <Icon name="abort" size={14} /> RETURN TO TITLE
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
