// Fire Sharker v0.7 — 2-column Pause command modal (combat && paused && no Refit Bay && no debrief).
//
// Left  : RESUME / RESTART SORTIE / SAVE & EXIT / ABORT / SWAP P1/P2 INPUTS (co-op) + the shared
//         `SettingsPanel` (audio & accessibility, reading `profileV4.settings`).
// Right : live Run Summary (sector, score, multiplier, plane + Lv 1..6, Overhaul family pills and
//         System Modules per pilot), the abort note and the controls reference.
import { useState } from 'react';
import { useSlimFlight } from '../hud/useSlimFlight';
import type { GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import { STRINGS_EN } from '@content/strings.en';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { useFocusNav, useModalFocusTrap, type ZoneLinks } from '../nav/useFocusNav';
import { Badge, Icon, NavButton, PromptBar, cx, useClickOnConfirm } from '../kit';
import { WEAPON_HUE, formatMultiplier, formatScore, sortieModeTag, stageWord } from '../format';
import { moduleBayLabel, moduleName, overhaulFamilyPills, overhaulPillLabel } from '../buildModel';
import { SETTING_ROWS, SettingsPanel, adjustSetting, applySetting } from '../settings/SettingsPanel';
import { CoopInputWarning, isCoopInputBlocked } from './CoopInputWarning';
import { COMBAT_CONTROLS, ControlsLegend } from './OptionsOverlay';

export interface PauseOverlayProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

const PAUSE_ZONES: ZoneLinks = {
  menu: { down: 'settings' },
  settings: { up: 'menu' },
};

export function SlimFullscreen({ actions }: { actions: GameActions }) {
  const slim = useSlimFlight();
  if (!slim || typeof document === 'undefined' || !document.fullscreenEnabled) return null;
  return (
    <button className="fs-btn" data-confirm-focused type="button" onClick={() => actions.toggleFullscreen()}>
      <Icon name="fullscreen" size={16} /> Fullscreen
    </button>
  );
}

export function PauseOverlay({ snapshot: s, actions }: PauseOverlayProps) {
  const settings = s.profileV4.settings;
  const coop = s.mode === 'coop';
  const canSaveExit = s.hasCheckpoint && !s.online && s.runKind === 'campaign' && typeof actions.saveAndExitToFlightDeck === 'function';
  // Menu: Resume, Restart, [Save & Exit (mid-campaign checkpoint)], Abort, [Swap P1/P2 (co-op)], then settings.
  let nextIdx = 2;
  const IDX_SAVE_EXIT = canSaveExit ? nextIdx++ : -1;
  const IDX_ABORT = nextIdx++;
  const IDX_SWAP = coop ? nextIdx++ : -1;
  const IDX_SETTINGS = nextIdx;
  const [confirming, setConfirming] = useState<'restart' | 'save_exit' | 'abort' | null>(null);
  const { containerRef, onConfirm } = useClickOnConfirm();
  useModalFocusTrap(containerRef, true);
  const coopBlocked = isCoopInputBlocked(s.mode, s.coopInputStatus);

  const resume = (): void => {
    if (coopBlocked) {
      actions.playUiCue('ui_error');
      return;
    }
    actions.playUiCue('ui_confirm');
    actions.setPaused(false);
  };

  const nav = useFocusNav({
    itemCount: confirming ? 2 : IDX_SETTINGS + SETTING_ROWS.length,
    initialIndex: coopBlocked ? 1 : 0,
    zoneLinks: confirming ? undefined : PAUSE_ZONES,
    ignoreEscapeCancel: true,
    cancelOnRelease: true,
    onConfirm,
    onCancel: () => {
      if (confirming) {
        actions.playUiCue('ui_cancel');
        setConfirming(null);
      } else resume();
    },
    onAdjust: (index, dir) => {
      if (confirming) return false;
      const key = SETTING_ROWS[index - IDX_SETTINGS];
      if (key === undefined) return false;
      applySetting(actions, adjustSetting(settings, key, dir));
      return true;
    },
    onBlocked: () => actions.playUiCue('ui_error'),
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });

  if (confirming) {
    const { title, note, accept } = {
      restart: { title: 'RESTART SORTIE?', note: STRINGS_EN.pause.confirmRestart, accept: actions.restartSortie },
      abort: { title: 'ABORT SORTIE?', note: STRINGS_EN.pause.confirmQuit, accept: actions.abortToFlightDeck },
      save_exit: {
        title: 'SAVE & EXIT?',
        note: `You keep the last ${stageWord(s.campaignMode).toLowerCase()}-start checkpoint. All progress since then will be lost.`,
        accept: () => { if (canSaveExit) actions.saveAndExitToFlightDeck?.(); },
      },
    }[confirming];
    return (
      <div className="fs-modal" ref={containerRef} role="alertdialog" aria-modal="true" aria-labelledby="pause-confirm" aria-describedby="pause-confirm-note" data-testid="pause-confirm">
        <div className="fs-modal-card fs-deck-card is-narrow">
          <h2 id="pause-confirm" className="fs-modal-title tone-amber">
            <Icon name="warning" size={22} /> {title}
          </h2>
          <p id="pause-confirm-note" className="fs-modal-note">{note}</p>
          {confirming === 'abort' && <AbortNote snapshot={s} />}
          <div className="fs-row">
            <NavButton
              nav={nav.getItemProps(0)}
              className="fs-btn-danger"
              testId="pause-confirm-yes"
              onActivate={() => {
                setConfirming(null);
                accept();
              }}
            >
              {STRINGS_EN.pause.yes}
            </NavButton>
            <NavButton nav={nav.getItemProps(1)} testId="pause-confirm-no" onActivate={() => setConfirming(null)}>
              {STRINGS_EN.pause.no}
            </NavButton>
          </div>
          <PromptBar
            actions={[
              { intent: 'confirm', label: 'SELECT' },
              { intent: 'cancel', label: 'BACK', keys: ['X'] },
            ]}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="fs-modal" ref={containerRef} role="dialog" aria-modal="true" aria-labelledby="pause-title" data-testid="pause-overlay">
      <div className={cx('fs-modal-card fs-deck-card fs-pause', s.mode === 'coop' && 'is-coop')}>
        <header className="fs-modal-head">
          <span className="fs-kicker" data-testid="pause-kicker">
            SORTIE HOLD · {s.mode === 'coop' ? '2P CO-OP' : 'SOLO'} · {sortieModeTag(s.sortieSelection, s.campaignMode, s.arcadePure)}
          </span>
          <h2 id="pause-title" className="fs-modal-title">
            <Icon name="pause" size={22} /> {STRINGS_EN.pause.title}
          </h2>
          {!coop && <SlimFullscreen actions={actions} />}
        </header>

        <div className="fs-pause-cols">
          <div className="fs-pause-left">
            <div className="fs-menu">
              <NavButton
                nav={nav.getItemProps(0, { zone: 'menu', disabled: coopBlocked })}
                disabled={coopBlocked}
                className={cx('fs-btn-wide', !coopBlocked && 'fs-btn-cta')}
                testId="pause-resume"
                {...(coopBlocked ? { ariaLabel: 'Resume blocked: reconnect 2P input' } : {})}
                onActivate={resume}
                onDisabledActivate={resume}
              >
                {coopBlocked ? (
                  <>
                    <Icon name="warning" size={14} /> RESUME · NEED 2P INPUT
                  </>
                ) : (
                  <>
                    <Icon name="play" size={14} /> {STRINGS_EN.pause.resume}
                  </>
                )}
              </NavButton>
              <NavButton nav={nav.getItemProps(1, { zone: 'menu' })} className="fs-btn-wide" testId="pause-restart" onActivate={() => setConfirming('restart')}>
                <Icon name="restart" size={14} /> {STRINGS_EN.pause.restart}
              </NavButton>
              {canSaveExit && (
                <NavButton
                  nav={nav.getItemProps(IDX_SAVE_EXIT, { zone: 'menu' })}
                  className="fs-btn-wide"
                  testId="pause-save-exit"
                  onActivate={() => setConfirming('save_exit')}
                >
                  <Icon name="play" size={14} /> SAVE &amp; EXIT TO FLIGHT DECK
                </NavButton>
              )}
              <NavButton nav={nav.getItemProps(IDX_ABORT, { zone: 'menu' })} className="fs-btn-wide fs-btn-danger" testId="pause-abort" onActivate={() => setConfirming('abort')}>
                <Icon name="abort" size={14} /> ABORT TO FLIGHT DECK
              </NavButton>
              {coop && (
                <NavButton
                  nav={nav.getItemProps(IDX_SWAP, { zone: 'menu' })}
                  className="fs-btn-wide"
                  testId="pause-swap-inputs"
                  onActivate={() => actions.swapCoopInputSources()}
                >
                  <Icon name="swap" size={14} /> SWAP P1/P2 INPUTS{s.coopInputsSwapped ? ' · SWAPPED' : ''}
                </NavButton>
              )}
            </div>
            <SettingsPanel settings={settings} actions={actions} idPrefix="pause" nav={(row) => nav.getItemProps(IDX_SETTINGS + row, { zone: 'settings' })} />
          </div>

          <aside className="fs-pause-right" aria-label="Run summary">
            {coopBlocked && <CoopInputWarning status={s.coopInputStatus} />}
            {s.mode === 'coop' && <p className="fs-modal-note">{STRINGS_EN.pause.player2PauseHint}</p>}
            <RunSummary snapshot={s} />
            <AbortNote snapshot={s} />
            <section className="fs-pause-controls" aria-label="Controls reference">
              <h3 className="fs-section-head">CONTROLS</h3>
              <ControlsLegend rows={COMBAT_CONTROLS} compact />
            </section>
          </aside>
        </div>

        <PromptBar
          actions={[
            { intent: 'move', label: 'SELECT' },
            { intent: 'adjust', label: 'ADJUST' },
            { intent: 'confirm', label: 'CONFIRM' },
            { intent: 'cancel', label: 'RESUME', keys: ['X'], hidden: coopBlocked },
          ]}
        />
      </div>
    </div>
  );
}

function PilotLine({ p, coop, pure }: { readonly p: PilotHudSnapshot; readonly coop: boolean; readonly pure: boolean }) {
  const slot = p.pilot === 0 ? 'p1' : 'p2';
  const isMax = p.weaponLevel >= p.maxWeaponLevel;
  const plane = WEAPON_PLANES[p.weaponId];
  const pills = overhaulFamilyPills(p.weaponId, p.upgradeMask);
  return (
    <div className={cx('fs-run-pilot', `is-${slot}`, coop && 'is-coop')} data-testid={`pause-weapons-${slot}`}>
      <div className="fs-run-pilot-head">
        {coop && <span className={cx('fs-pilot-tag', `is-${slot}`)}>{p.pilot === 0 ? '1P' : '2P'}</span>}
        <span className={cx('fs-run-weapon', `hue-${WEAPON_HUE[p.weaponId]}`)}>{plane.callsign.toUpperCase()}</span>
        <Badge tone={isMax ? 'amber' : 'cyan'}>{isMax ? 'MAX' : `LV ${p.weaponLevel}`}</Badge>
      </div>
      {pure ? (
        <span className="fs-dim fs-mini" data-testid={`pause-pure-${slot}`}>
          ARCADE PURE · P-LEVELS ONLY · NO REFIT BAY
        </span>
      ) : (
        <>
          <ul className="fs-build-chips" aria-label="Overhauls" data-testid={`pause-overhauls-${slot}`}>
            {pills.map((pill) => (
              <li
                key={pill.familyIndex}
                className={cx('is-overhaul', pill.rank === 0 && 'is-empty', pill.isCapstone && 'is-capstone')}
                data-rank={pill.rank}
              >
                <span className="fs-chip-name">{overhaulPillLabel(pill)}</span>
              </li>
            ))}
          </ul>
          <ul className="fs-build-chips" aria-label="System Modules" data-testid={`pause-modules-${slot}`}>
            <li className="is-module">
              <span className="fs-chip-rk">MODULES {moduleBayLabel(p.modules)}</span>
            </li>
            {p.modules.map((id) => (
              <li key={id} className="is-module">
                <span className="fs-chip-name">{moduleName(id).toUpperCase()}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function RunSummary({ snapshot: s }: { readonly snapshot: HudSnapshot }) {
  const coop = s.mode === 'coop';
  const pilots: readonly PilotHudSnapshot[] = coop ? s.pilots : [s.pilots[0]];
  const totalModules = pilots.reduce((n, p) => n + p.modules.length, 0);
  const totalOverhauls = pilots.reduce((n, p) => n + overhaulFamilyPills(p.weaponId, p.upgradeMask).reduce((k, f) => k + f.rank, 0), 0);
  return (
    <section className="fs-run-summary" aria-label="Sortie status" data-testid="pause-summary">
      <div className="fs-tiles">
        <div className="fs-tile">
          <span className="fs-readout-label" data-testid="pause-stage-label">
            {stageWord(s.campaignMode)}
          </span>
          <b>{String(s.sectorIndex + 1).padStart(2, '0')}</b>
          <small>{s.sectorName.toUpperCase()}</small>
        </div>
        <div className="fs-tile is-wide">
          <span className="fs-readout-label">{STRINGS_EN.hud.score}</span>
          <b className="fs-pixel tone-amber" data-testid="pause-score">
            {formatScore(s.score)}
          </b>
        </div>
        <div className="fs-tile">
          <span className="fs-readout-label" title="Sortie multiplier">MULT</span>
          <b className="tone-cyan">{formatMultiplier(s.sortieMultiplierBps)}</b>
        </div>
        <div className="fs-tile">
          <span className="fs-readout-label">OVERHAULS</span>
          <b className="tone-amber" data-testid="pause-overhauls-count">{totalOverhauls}</b>
        </div>
        <div className="fs-tile">
          <span className="fs-readout-label">MODULES</span>
          <b data-testid="pause-modules-count">{totalModules}</b>
        </div>
      </div>
      <h3 className="fs-section-head">
        ACTIVE BUILD · {s.arcadePure ? 'P-LEVELS ONLY' : 'OVERHAULS & MODULES'}
        {s.arcadePure && (
          <Badge tone="violet" testId="pause-arcade-pure">
            ARCADE PURE
          </Badge>
        )}
      </h3>
      <div className={cx('fs-run-pilots', coop && 'is-coop')}>
        {pilots.map((p) => (
          <PilotLine key={p.pilot} p={p} coop={coop} pure={s.arcadePure} />
        ))}
      </div>
    </section>
  );
}

function AbortNote({ snapshot: s }: { readonly snapshot: HudSnapshot }) {
  if (s.runKind === 'boss_practice' || s.sortieSelection.kind === 'boss_practice') {
    return <p className="fs-abort-note" data-testid="abort-note">PRACTICE ENDS. NO SCORE OR CHECKPOINT IS SAVED.</p>;
  }
  const banked = s.hasCheckpoint;
  return (
    <p className="fs-abort-note" data-testid="abort-note">
      <Badge tone="crimson">ABORT</Badge> THE RUN ENDS AND YOUR SCORE IS BANKED.{' '}
      {banked ? (
        <>
          YOUR {stageWord(s.campaignMode)} CHECKPOINT IS CLEARED.
          {!s.online && s.runKind === 'campaign' && (
            <> <Badge tone="emerald">SAVE &amp; EXIT</Badge> KEEPS THAT CHECKPOINT.</>
          )}
        </>
      ) : (
        <>NO {stageWord(s.campaignMode)} CHECKPOINT SAVED YET.</>
      )}
    </p>
  );
}
