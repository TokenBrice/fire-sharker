// Fire Sharker v0.4 — 2-column Pause command modal (combat && paused && no draft && no debrief).
//
// Left  : RESUME / RESTART SORTIE / ABORT TO HANGAR + shared `SettingsPanel` (reading `saveV3.settings`).
// Right : live Run Summary (sector, score, multiplier, weapons + Lv 1..6, full Hammers & Sponsor Boons
//         build list with Sponsor & Rank, abort salvage warning, controls reference).
import { useState } from 'react';
import type { GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import type { PilotLoadoutV3 } from '@content/saveTypes';
import { BOONS, HAMMERS, SPONSORS } from '@content/boons';
import { STRINGS_EN } from '@content/strings.en';
import { useFocusNav, useModalFocusTrap, type ZoneLinks } from '../nav/useFocusNav';
import { Badge, Icon, NavButton, PromptBar, cx, useClickOnConfirm } from '../kit';
import { SPONSOR_TONE, WEAPON_HUE, WEAPON_SHORT, formatCount, formatMultiplier, formatScore, inactiveWeaponId } from '../format';
import { SETTINGS_ROW_COUNT, SETTING_ROWS, SettingsPanel, adjustSetting, applySetting } from '../settings/SettingsPanel';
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

const IDX_SETTINGS = 3;

export function PauseOverlay({ snapshot: s, actions }: PauseOverlayProps) {
  const settings = s.saveV3.settings;
  const [confirming, setConfirming] = useState<'restart' | 'abort' | null>(null);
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
    itemCount: confirming ? 2 : IDX_SETTINGS + SETTINGS_ROW_COUNT,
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
    const isAbort = confirming === 'abort';
    return (
      <div className="fs-modal" ref={containerRef} role="alertdialog" aria-modal="true" aria-labelledby="pause-confirm" data-testid="pause-confirm">
        <div className="fs-modal-card fs-deck-card is-narrow">
          <h2 id="pause-confirm" className="fs-modal-title tone-amber">
            <Icon name="warning" size={22} /> {isAbort ? 'ABORT SORTIE?' : 'RESTART SORTIE?'}
          </h2>
          <p className="fs-modal-note">{isAbort ? STRINGS_EN.pause.confirmQuit : STRINGS_EN.pause.confirmRestart}</p>
          {isAbort && <AbortNote snapshot={s} />}
          <div className="fs-row">
            <NavButton
              nav={nav.getItemProps(0)}
              className="fs-btn-danger"
              testId="pause-confirm-yes"
              onActivate={() => {
                setConfirming(null);
                if (isAbort) actions.abortToHangar();
                else actions.restartSortie();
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
          <span className="fs-kicker">SORTIE HOLD · {s.mode === 'coop' ? '2P CO-OP' : 'SOLO'}</span>
          <h2 id="pause-title" className="fs-modal-title">
            <Icon name="pause" size={22} /> {STRINGS_EN.pause.title}
          </h2>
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
                onActivate={() => {
                  if (!coopBlocked) actions.setPaused(false);
                }}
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
              <NavButton nav={nav.getItemProps(2, { zone: 'menu' })} className="fs-btn-wide fs-btn-danger" testId="pause-abort" onActivate={() => setConfirming('abort')}>
                <Icon name="abort" size={14} /> ABORT TO HANGAR
              </NavButton>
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

function PilotLine({
  p,
  savedLoadout,
  coop,
}: {
  readonly p: PilotHudSnapshot;
  readonly savedLoadout: Pick<PilotLoadoutV3, 'primaryWeaponId' | 'secondaryWeaponId'>;
  readonly coop: boolean;
}) {
  const slot = p.pilot === 0 ? 'p1' : 'p2';
  const isMax = p.weaponLevel >= p.maxWeaponLevel;
  const holstered = inactiveWeaponId(p, savedLoadout);
  const hasHades = p.build.hammers.length > 0 || p.boons.length > 0;
  return (
    <div className={cx('fs-run-pilot', `is-${slot}`, coop && 'is-coop')} data-testid={`pause-weapons-${slot}`}>
      <div className="fs-run-pilot-head">
        {coop && <span className={cx('fs-pilot-tag', `is-${slot}`)}>{p.pilot === 0 ? '1P' : '2P'}</span>}
        <span className={cx('fs-run-weapon', `hue-${WEAPON_HUE[p.activeWeaponId]}`)}>{WEAPON_SHORT[p.activeWeaponId]}</span>
        <Badge tone={isMax ? 'amber' : 'cyan'}>{isMax ? 'MAX' : `LV ${p.weaponLevel}`}</Badge>
        {holstered !== null && <span className="fs-dim">2ND {WEAPON_SHORT[holstered]}</span>}
      </div>
      {hasHades ? (
        <ul className="fs-build-chips" aria-label="Hammers and Sponsor Boons" data-testid={`pause-build-${slot}`}>
          {p.build.hammers.map((h) => {
            const def = HAMMERS[h.hammerId];
            return (
              <li key={`${h.weaponId}-${h.hammerId}`} className="is-hammer">
                <Icon name="hammer" size={10} />
                <span className="fs-chip-name">{(def?.name ?? h.hammerId).toUpperCase()}</span>
              </li>
            );
          })}
          {p.boons.map((entry) => {
            const def = BOONS[entry.boonId];
            const sp = def ? SPONSORS[def.sponsorId] : null;
            const tone = def ? SPONSOR_TONE[def.sponsorId] : 'cyan';
            return (
              <li key={entry.boonId} className={cx('is-boon', `tone-${tone}`, def?.isDuo && 'is-duo')}>
                {sp !== null && <em className="fs-chip-sp">{sp.shortName}</em>}
                <span className="fs-chip-name">{(def?.name ?? entry.boonId).toUpperCase()}</span>
                <span className="fs-chip-rk">{def?.isDuo ? 'DUO' : `RK ${entry.rank}`}</span>
              </li>
            );
          })}
        </ul>
      ) : p.retrofits.length > 0 ? (
        <ul className="fs-retrofit-chips" aria-label="Retrofits collected">
          {p.retrofits.map((id, i) => (
            <li key={`${id}-${i}`}>{STRINGS_EN.retrofits[id].name.toUpperCase()}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function RunSummary({ snapshot: s }: { readonly snapshot: HudSnapshot }) {
  const coop = s.mode === 'coop';
  const pilots: readonly PilotHudSnapshot[] = coop ? s.pilots : [s.pilots[0]];
  const totalBoons = pilots.reduce((n, p) => n + p.boons.length, 0);
  const totalHammers = pilots.reduce((n, p) => n + p.build.hammers.length, 0);
  const legacyCount = pilots.reduce((n, p) => n + p.retrofits.length, 0);
  const boonDisplay = totalBoons > 0 || totalHammers > 0 ? totalBoons : legacyCount;
  return (
    <section className="fs-run-summary" aria-label="Sortie status" data-testid="pause-summary">
      <div className="fs-tiles">
        <div className="fs-tile">
          <span className="fs-readout-label">SECTOR</span>
          <b>{String(s.sectorIndex + 1).padStart(2, '0')}</b>
          <small>{STRINGS_EN.sectors[s.sectorId].name.toUpperCase()}</small>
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
          <span className="fs-readout-label">BOONS</span>
          <b data-testid="pause-boons-count">{boonDisplay}</b>
        </div>
        <div className="fs-tile">
          <span className="fs-readout-label">HAMMERS</span>
          <b className="tone-amber" data-testid="pause-hammers-count">{totalHammers}</b>
        </div>
      </div>
      <h3 className="fs-section-head">ACTIVE BUILD · HAMMERS &amp; BOONS</h3>
      <div className={cx('fs-run-pilots', coop && 'is-coop')}>
        {pilots.map((p) => (
          <PilotLine
            key={p.pilot}
            p={p}
            savedLoadout={p.pilot === 0 ? s.saveV3.p1Loadout : s.saveV3.p2Loadout}
            coop={coop}
          />
        ))}
      </div>
      <div className="fs-run-salvage">
        <span className="fs-readout-label">SECTOR SALVAGE</span>
        <b className="tone-amber">{formatCount(s.currentSectorSalvage)}</b>
      </div>
    </section>
  );
}

function AbortNote({ snapshot: s }: { readonly snapshot: HudSnapshot }) {
  const banked = s.hasResumableCheckpoint;
  return (
    <p className="fs-abort-note" data-testid="abort-note">
      <Badge tone="crimson">FORFEIT</Badge> MID-SECTOR SALVAGE ({s.currentSectorSalvage}) IS LOST ON ABORT.{' '}
      {banked ? (
        <>
          <Badge tone="emerald">BANKED</Badge> REWARDS FROM COMPLETED SECTORS ARE KEPT.
        </>
      ) : (
        <>NO SECTOR CHECKPOINT BANKED YET.</>
      )}
    </p>
  );
}
