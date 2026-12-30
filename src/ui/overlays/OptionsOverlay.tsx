// Fire Sharker v0.7 — Flight Deck OPTIONS overlay (shared `SettingsPanel`) + CONTROLS sheet.
//
// Both are modal: the Title's own focus-nav is disabled while one is open, so exactly one
// `useFocusNav` owns the cursor. B / Esc / X close; ←/→ adjust the focused setting row.
import { useTouchLayout } from '../useTouchLayout';
import type { GameActions, HudSnapshot } from '@app/hudStore';
import { useFocusNav, useModalFocusTrap } from '../nav/useFocusNav';
import { Badge, Icon, NavButton, PromptBar, useClickOnConfirm } from '../kit';
import { COMBAT_CONTROL_LABELS } from '../format';
import { SettingsPanel, activeSettingRows, adjustSetting, applySetting } from '../settings/SettingsPanel';

export interface OptionsOverlayProps {
  readonly snapshot: Pick<HudSnapshot, 'profileV4'>;
  readonly actions: Pick<GameActions, 'updateSettings' | 'playUiCue'>;
  readonly onClose: () => void;
}

export function OptionsOverlay({ snapshot: s, actions, onClose }: OptionsOverlayProps) {
  const settings = s.profileV4.settings;
  const { containerRef, onConfirm } = useClickOnConfirm();
  useModalFocusTrap(containerRef, true);
  const rows = activeSettingRows();
  const touch = useTouchLayout();
  const IDX_CLOSE = rows.length + (touch ? 1 : 0);
  const close = (): void => {
    actions.playUiCue('ui_cancel');
    onClose();
  };
  const nav = useFocusNav({
    itemCount: IDX_CLOSE + 1,
    initialIndex: 0,
    wrap: false,
    onConfirm,
    onCancel: close,
    onAdjust: (index, dir) => {
      const key = rows[index];
      if (key === undefined) return false;
      applySetting(actions, adjustSetting(settings, key, dir));
      return true;
    },
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });

  return (
    <div className="fs-modal fs-modal-fixed" ref={containerRef} role="dialog" aria-modal="true" aria-labelledby="options-title" data-testid="options-overlay">
      <div className="fs-modal-card fs-deck-card is-narrow-plus">
        <header className="fs-modal-head">
          <span className="fs-kicker">FLIGHT DECK · SYSTEM</span>
          <h2 id="options-title" className="fs-modal-title">
            <Icon name="options" size={22} /> OPTIONS
          </h2>
        </header>
        <SettingsPanel settings={settings} actions={actions} idPrefix="options" nav={(row) => nav.getItemProps(row)} />
        {touch && (
          <NavButton nav={nav.getItemProps(rows.length)} role="switch" pressed={settings.defaultAutofire}
            testId="options-autofire" onActivate={() => actions.updateSettings({ defaultAutofire: !settings.defaultAutofire })}>
            Autofire on launch · {settings.defaultAutofire ? 'On' : 'Off'}
          </NavButton>
        )}
        <div className="fs-row is-end">
          <NavButton nav={nav.getItemProps(IDX_CLOSE)} className="fs-btn-ghost" testId="options-close" onActivate={close}>
            <Icon name="close" size={12} /> CLOSE
          </NavButton>
        </div>
        <PromptBar
          actions={[
            { intent: 'move', label: 'SELECT' },
            { intent: 'adjust', label: 'ADJUST' },
            { intent: 'confirm', label: 'TOGGLE' },
            { intent: 'cancel', label: 'CLOSE' },
          ]}
        />
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Controls reference (sheet modal + compact legend reused by Pause)
// ─────────────────────────────────────────────────────────────────────────────

interface ControlRow {
  readonly action: string;
  readonly keys: readonly string[];
  readonly pad: readonly string[];
}

export const COMBAT_CONTROLS: readonly ControlRow[] = [
  { action: COMBAT_CONTROL_LABELS.move, keys: ['ARROWS', 'WASD'], pad: ['D-PAD', 'L-STICK'] },
  { action: COMBAT_CONTROL_LABELS.shot, keys: ['Z', 'J', 'SPACE'], pad: ['A', 'RT'] },
  { action: COMBAT_CONTROL_LABELS.bomb, keys: ['X', 'K'], pad: ['B', 'X'] },
  { action: COMBAT_CONTROL_LABELS.dodge, keys: ['SHIFT'], pad: ['LB', 'LT', 'RB'] },
  { action: COMBAT_CONTROL_LABELS.active, keys: ['V', 'E'], pad: ['Y', 'VIEW', 'L3'] },
  { action: COMBAT_CONTROL_LABELS.autofire, keys: ['T', 'TAB'], pad: [] },
  { action: COMBAT_CONTROL_LABELS.pause, keys: ['ESC', 'P'], pad: ['MENU'] },
];

export const MENU_CONTROLS: readonly ControlRow[] = [
  { action: 'NAVIGATE', keys: ['ARROWS', 'WASD'], pad: ['D-PAD', 'L-STICK'] },
  { action: 'CONFIRM', keys: ['ENTER', 'Z', 'SPACE'], pad: ['A'] },
  { action: 'BACK', keys: ['ESC', 'X'], pad: ['B'] },
  { action: 'TABS', keys: ['Q', 'E'], pad: ['LB', 'RB'] },
];

export function ControlsLegend(p: { readonly rows?: readonly ControlRow[]; readonly compact?: boolean; readonly coop?: boolean }) {
  const rows = p.rows ?? COMBAT_CONTROLS;
  const touch = useTouchLayout();
  if (touch && !p.coop) {
    const steer = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('touch') === 'relative'
      ? 'Slide to steer. Lift to stop immediately.'
      : 'Drag and hold to steer. Start anywhere on the flight screen in portrait or on the left pad in wide layouts. Lift to stop.';
    return <p className="fs-touch-guide">{rows === MENU_CONTROLS
      ? 'Tap a plane to inspect it, then tap Launch. Swipe to scroll.'
      : `${steer} Tap Focus to toggle precision movement. Some refits change your focused shots. Tap Bomb to clear bullets. Hold Fire if autofire is off. Tap your Active when it is ready.`}</p>;
  }
  return (
    <div className={p.compact === true ? 'fs-controls is-compact' : 'fs-controls'} role="table" aria-label="Controls">
      <div className="fs-controls-row is-head" role="row">
        <span role="columnheader">ACTION</span>
        <span role="columnheader">KEYBOARD</span>
        <span role="columnheader">GAMEPAD</span>
      </div>
      {rows.map((r) => (
        <div key={r.action} className="fs-controls-row" role="row">
          <span role="cell" className="fs-controls-action">
            {r.action}
          </span>
          <span role="cell">
            {r.keys.map((k) => (
              <kbd key={k} className="fs-glyph">
                {k}
              </kbd>
            ))}
          </span>
          <span role="cell">
            {r.pad.length === 0 ? (
              <span className="fs-dim">—</span>
            ) : (
              r.pad.map((k) => (
                <kbd key={k} className="fs-glyph">
                  {k}
                </kbd>
              ))
            )}
          </span>
        </div>
      ))}
      {p.coop === true && (
        <div className="fs-controls-note">
          <Badge tone="p2">2P</Badge> SECOND GAMEPAD (RECOMMENDED) · MENUS: IJKL MOVE · N CONFIRM · M BACK
        </div>
      )}
    </div>
  );
}

export function ControlsOverlay(p: {
  readonly actions: Pick<GameActions, 'playUiCue' | 'swapCoopInputSources'>;
  readonly onClose: () => void;
  readonly coop?: boolean;
  /** `true` while P1/P2 input sources are swapped. */
  readonly swapped?: boolean;
}) {
  const { containerRef, onConfirm } = useClickOnConfirm();
  useModalFocusTrap(containerRef, true);
  const close = (): void => {
    p.actions.playUiCue('ui_cancel');
    p.onClose();
  };
  const coop = p.coop === true;
  // Co-op: [SWAP P1/P2 INPUTS, CLOSE]; solo: [CLOSE].
  const IDX_CLOSE = coop ? 1 : 0;
  const nav = useFocusNav({ itemCount: IDX_CLOSE + 1, initialIndex: IDX_CLOSE, onConfirm, onCancel: close });
  return (
    <div className="fs-modal fs-modal-fixed" ref={containerRef} role="dialog" aria-modal="true" aria-labelledby="controls-title" data-testid="controls-overlay">
      <div className="fs-modal-card fs-deck-card is-wide">
        <header className="fs-modal-head">
          <span className="fs-kicker">PILOT MANUAL · FLIGHT CONTROLS</span>
          <h2 id="controls-title" className="fs-modal-title">
            <Icon name="help" size={22} /> CONTROLS
          </h2>
        </header>
        <div className="fs-controls-grid">
          <section aria-label="Combat controls">
            <h3 className="fs-section-head">IN COMBAT</h3>
            <ControlsLegend rows={COMBAT_CONTROLS} coop={coop} />
          </section>
          <section aria-label="Menu controls">
            <h3 className="fs-section-head">MENUS</h3>
            <ControlsLegend rows={MENU_CONTROLS} />
          </section>
        </div>
        <div className="fs-row is-end">
          {coop && (
            <NavButton nav={nav.getItemProps(0)} testId="controls-swap-inputs" onActivate={() => p.actions.swapCoopInputSources()}>
              <Icon name="swap" size={12} /> SWAP P1/P2 INPUTS{p.swapped === true ? ' · SWAPPED' : ''}
            </NavButton>
          )}
          <NavButton nav={nav.getItemProps(IDX_CLOSE)} className="fs-btn-ghost" testId="controls-close" onActivate={close}>
            <Icon name="close" size={12} /> CLOSE
          </NavButton>
        </div>
      </div>
    </div>
  );
}
