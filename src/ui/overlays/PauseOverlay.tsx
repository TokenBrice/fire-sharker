// Fire Sharker v0.1 — Pause overlay (combat && paused && no retrofit draft && no debrief).
//
// Esc / Start are owned by the platform InputPoller's pause toggle, so this overlay does
// NOT bind `cancel` to resume (that would double-toggle). RESUME is an explicit item.
import { useState } from 'react';
import type { GameActions, HudSnapshot } from '@app/hudStore';
import type { ColorBlindMode, ScreenShakeMode, UserSettingsSave } from '@content/saveTypes';
import { STRINGS_EN } from '@content/strings.en';
import { useFocusNav } from '../nav/useFocusNav';
import { Badge, Gauge, NavButton, cx, useClickOnConfirm } from '../kit';
import { CoopInputWarning, isCoopInputBlocked } from './CoopInputWarning';

export interface PauseOverlayProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

const SHAKE_CYCLE: readonly ScreenShakeMode[] = ['full', 'reduced', 'off'];
const COLOR_CYCLE: readonly ColorBlindMode[] = ['off', 'deuteranopia', 'protanopia', 'tritanopia', 'high_contrast'];
const VOLUME_STEP = 0.1;

const cycle = <T,>(list: readonly T[], cur: T): T => list[(list.indexOf(cur) + 1) % list.length] ?? cur;
const stepVolume = (v: number, dir: -1 | 1): number => Math.round(Math.min(1, Math.max(0, v + dir * VOLUME_STEP)) * 10) / 10;

type VolumeKey = 'masterVolume' | 'musicVolume' | 'sfxVolume';
const VOLUMES: readonly (readonly [VolumeKey, string])[] = [
  ['masterVolume', 'MASTER'],
  ['musicVolume', 'MUSIC'],
  ['sfxVolume', 'SFX'],
];

export function PauseOverlay({ snapshot: s, actions }: PauseOverlayProps) {
  const settings = s.save.settings;
  const [confirming, setConfirming] = useState<'restart' | 'abort' | null>(null);
  const { containerRef, onConfirm } = useClickOnConfirm();
  // Mid-combat 2P input loss: RESUME stays locked until two distinct inputs are restored
  // (RESTART / ABORT TO HANGAR remain available).
  const coopBlocked = isCoopInputBlocked(s.mode, s.coopInputStatus);

  // Index map: 0 resume · 1 restart · 2 abort · 3 mute · 4..9 volume −/+ (3 rows) ·
  //            10 hitbox · 11 shake · 12 flash · 13 color-blind  (confirm dialog: 0 yes · 1 no)
  const nav = useFocusNav({
    itemCount: confirming ? 2 : 14,
    initialIndex: coopBlocked ? 1 : 0,
    onConfirm,
    onCancel: () => {
      if (confirming) setConfirming(null);
    },
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });

  const set = (patch: Partial<UserSettingsSave>): void => {
    actions.playUiCue('ui_confirm');
    actions.updateSettings(patch);
  };

  if (confirming) {
    const isAbort = confirming === 'abort';
    return (
      <div className="fs-modal" ref={containerRef} role="alertdialog" aria-modal="true" aria-labelledby="pause-confirm" data-testid="pause-confirm">
        <div className="fs-modal-card is-narrow">
          <h2 id="pause-confirm" className="fs-modal-title tone-amber">
            {isAbort ? 'ABORT SORTIE?' : 'RESTART SORTIE?'}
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
        </div>
      </div>
    );
  }

  return (
    <div className="fs-modal" ref={containerRef} role="dialog" aria-modal="true" aria-labelledby="pause-title" data-testid="pause-overlay">
      <div className="fs-modal-card">
        <h2 id="pause-title" className="fs-modal-title">
          ❚❚ {STRINGS_EN.pause.title}
        </h2>
        {s.mode === 'coop' && <p className="fs-modal-note">{STRINGS_EN.pause.player2PauseHint}</p>}
        {coopBlocked && <CoopInputWarning status={s.coopInputStatus} />}

        <div className="fs-menu">
          <NavButton
            nav={nav.getItemProps(0, { disabled: coopBlocked })}
            disabled={coopBlocked}
            className="fs-btn-primary fs-btn-wide"
            testId="pause-resume"
            {...(coopBlocked ? { ariaLabel: 'Resume blocked: reconnect 2P input' } : {})}
            onActivate={() => {
              if (!coopBlocked) actions.setPaused(false);
            }}
          >
            {coopBlocked ? '⚠ RESUME · NEED 2P INPUT' : `▶ ${STRINGS_EN.pause.resume}`}
          </NavButton>
          <NavButton nav={nav.getItemProps(1)} className="fs-btn-wide" testId="pause-restart" onActivate={() => setConfirming('restart')}>
            ↻ {STRINGS_EN.pause.restart}
          </NavButton>
          <NavButton nav={nav.getItemProps(2)} className="fs-btn-wide fs-btn-danger" testId="pause-abort" onActivate={() => setConfirming('abort')}>
            ✕ ABORT TO HANGAR
          </NavButton>
          <AbortNote snapshot={s} />
        </div>

        <h3 className="fs-section-head">AUDIO</h3>
        <div className="fs-settings">
          <span className="fs-settings-label">SOUND</span>
          <NavButton nav={nav.getItemProps(3)} pressed={settings.muted} testId="pause-mute" onActivate={() => set({ muted: !settings.muted })}>
            {settings.muted ? '🔇 MUTED' : '🔊 ON'}
          </NavButton>
          <span />
          {VOLUMES.map(([key, label], row) => (
            <VolumeRow
              key={key}
              label={label}
              value={settings[key]}
              muted={settings.muted}
              down={nav.getItemProps(4 + row * 2)}
              up={nav.getItemProps(5 + row * 2)}
              onStep={(dir) => set({ [key]: stepVolume(settings[key], dir) })}
            />
          ))}
        </div>

        <h3 className="fs-section-head">ACCESSIBILITY</h3>
        <div className="fs-toggle-grid">
          <NavButton nav={nav.getItemProps(10)} pressed={settings.alwaysShowHitbox} testId="pause-hitbox" onActivate={() => set({ alwaysShowHitbox: !settings.alwaysShowHitbox })}>
            ALWAYS SHOW HITBOX <Badge tone={settings.alwaysShowHitbox ? 'emerald' : 'off'}>{settings.alwaysShowHitbox ? 'ON' : 'OFF'}</Badge>
          </NavButton>
          <NavButton nav={nav.getItemProps(11)} testId="pause-shake" onActivate={() => set({ screenShake: cycle(SHAKE_CYCLE, settings.screenShake) })}>
            SCREEN SHAKE <Badge tone={settings.screenShake === 'off' ? 'off' : 'cyan'}>{settings.screenShake.toUpperCase()}</Badge>
          </NavButton>
          <NavButton nav={nav.getItemProps(12)} pressed={settings.reducedFlash} testId="pause-flash" onActivate={() => set({ reducedFlash: !settings.reducedFlash })}>
            REDUCED FLASH <Badge tone={settings.reducedFlash ? 'emerald' : 'off'}>{settings.reducedFlash ? 'ON' : 'OFF'}</Badge>
          </NavButton>
          <NavButton nav={nav.getItemProps(13)} testId="pause-colorblind" onActivate={() => set({ colorBlindMode: cycle(COLOR_CYCLE, settings.colorBlindMode) })}>
            COLOR-BLIND <Badge tone={settings.colorBlindMode === 'off' ? 'off' : 'cyan'}>{settings.colorBlindMode.replace('_', ' ').toUpperCase()}</Badge>
          </NavButton>
        </div>
      </div>
    </div>
  );
}

function VolumeRow(p: {
  readonly label: string;
  readonly value: number;
  readonly muted: boolean;
  readonly down: ReturnType<ReturnType<typeof useFocusNav>['getItemProps']>;
  readonly up: ReturnType<ReturnType<typeof useFocusNav>['getItemProps']>;
  readonly onStep: (dir: -1 | 1) => void;
}) {
  const pct = Math.round(p.value * 100);
  return (
    <>
      <span className="fs-settings-label">{p.label}</span>
      <span className={cx('fs-volume', p.muted && 'is-muted')}>
        <NavButton nav={p.down} className="fs-btn-icon" ariaLabel={`${p.label} volume down`} onActivate={() => p.onStep(-1)} disabled={p.value <= 0}>
          −
        </NavButton>
        <Gauge percent={pct} tone="cyan" segments={10} label={`${p.label} volume`} className="is-thin" />
        <NavButton nav={p.up} className="fs-btn-icon" ariaLabel={`${p.label} volume up`} onActivate={() => p.onStep(1)} disabled={p.value >= 1}>
          +
        </NavButton>
      </span>
      <span className="fs-settings-val">{pct}%</span>
    </>
  );
}

function AbortNote({ snapshot: s }: { readonly snapshot: HudSnapshot }) {
  const banked = s.hasResumableCheckpoint;
  return (
    <p className="fs-abort-note" data-testid="abort-note">
      <Badge tone="crimson">FORFEIT</Badge> MID-SECTOR SALVAGE ({s.currentSectorSalvage}) IS LOST.{' '}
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
