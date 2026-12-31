// Touch status bar for a single local pilot when the slim portrait-phone HUD does not apply.
import type { GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import { CHAKRAM_TEMPO_MAX_STACKS, pIconsRequiredForNextTier } from '@sim/constants';
import { Icon, cx } from '../kit';
import { WEAPON_HUE, formatCount, formatSeconds, medalProgress, pilotStatusLabel, pipStates, stageWord } from '../format';
import { BezelBadges } from './BezelBadges';
import { GuardPips } from './GuardPips';
import { formatBombStock } from './activeModule';
import { useTouchPress } from './touchButton';

export function resolveSectorName(s: HudSnapshot): string {
  return s.sectorName.length > 0 ? s.sectorName : s.sectorId;
}

export function PartnerStatus({ pilot }: { pilot: PilotHudSnapshot }) {
  const rescue = pilot.status === 'DownedBeacon';
  const { label, tone } = pilotStatusLabel(pilot.status);
  return (
    <span className="fs-touch-partner" data-status={pilot.status} data-tone={tone} role={rescue ? 'alert' : 'status'}>
      <b>P{pilot.pilot + 1}{rescue && ' RESCUE'}</b>{' '}
      {rescue ? <strong role="timer" aria-live="off">{formatSeconds(pilot.beaconRemainingTicks)}</strong> : <strong>{label}</strong>}
    </span>
  );
}

export function TouchTempo({ pilot }: { pilot: PilotHudSnapshot }) {
  if (pilot.weaponId !== 'wpn_chakram') return null;
  const pips = pipStates(pilot.kineticTempo ?? 0, CHAKRAM_TEMPO_MAX_STACKS);
  return (
    <span className="fs-touch-tempo" role="img" aria-label={`Kinetic Tempo ${pips.filter(Boolean).length} of ${pips.length}`}>
      {pips.map((on, i) => <i key={i} className={on ? 'is-on' : undefined} />)}
    </span>
  );
}

export function TouchHud({
  s,
  p1,
  partner,
  actions,
  modalOpen,
  wingCaption,
}: {
  readonly s: HudSnapshot;
  readonly p1: PilotHudSnapshot;
  readonly partner?: PilotHudSnapshot | null;
  readonly actions: GameActions;
  readonly modalOpen: boolean;
  readonly wingCaption: string | null;
}) {
  const isMax = p1.weaponLevel >= p1.maxWeaponLevel;
  const pNeed = pIconsRequiredForNextTier(p1.weaponLevel, p1.maxWeaponLevel);
  const clampedP = Math.min(Math.max(0, p1.pIconsInTier), pNeed);
  const lockout = p1.capacitorLockoutTicks > 0;
  const capTone = lockout ? 'crimson' : p1.capacitorPercent >= 100 ? 'cyan' : 'emerald';
  const stageCode = `${s.campaignMode === 'classic' ? 'C' : 'S'}${String(s.sectorIndex + 1).padStart(2, '0')}`;
  const sectorName = resolveSectorName(s).toUpperCase();
  const canFullscreen = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  const fullscreenPress = useTouchPress(() => actions.toggleFullscreen(), modalOpen);
  const pausePress = useTouchPress(() => actions.setPaused(true), modalOpen);

  return (
    <div className="fs-touch-hud" data-testid="touch-hud">
      <section className="fs-touch-hud-stats" aria-label="Sortie status">
        <div className="fs-touch-stat-row is-primary">
          {s.online && <strong>P{s.online.pilot + 1}</strong>}
          <span className="fs-touch-score" aria-label={`Score ${s.score}`}>
            {formatCount(s.score)}
          </span>
          <span className="fs-touch-stage" aria-label={`${stageWord(s.campaignMode)} ${s.sectorIndex + 1}`}>
            <b>{stageCode}</b>
            <span className="fs-touch-sector-name">{sectorName}</span>
          </span>
          <span className={cx('fs-touch-lv', `hue-${WEAPON_HUE[p1.weaponId]}`, isMax && 'is-max')}>
            <TouchTempo pilot={p1} />
            {isMax ? 'MAX' : `LV${p1.weaponLevel}`}
            {!isMax && <small className="fs-touch-p">{clampedP}/{pNeed}P</small>}
          </span>
        </div>

        <div className="fs-touch-stat-row is-vitals">
          <span className="fs-touch-metric">
            <span className="fs-touch-k">LIVES</span> <b>{p1.lives}</b>
          </span>
          <span className="fs-touch-metric fs-touch-shields">
            <span className="fs-touch-k">SH</span>
            <span className="fs-touch-shield-pips" aria-label={`${p1.shieldCharges} of ${p1.maxShieldCharges} shield charges`}>
              {pipStates(p1.shieldCharges, p1.maxShieldCharges).map((on, i) => (
                <span key={i} className={cx('fs-touch-pip', on && 'is-on')} />
              ))}
            </span>
            <GuardPips pilot={p1} />
          </span>
          <span
            className={cx('fs-touch-cap', `tone-${capTone}`, lockout && 'is-locked')}
            aria-label={`Capacitor ${p1.capacitorPercent}%`}
          >
            <span className="fs-touch-cap-track" aria-hidden="true">
              <span className="fs-touch-cap-fill" style={{ width: `${Math.min(100, Math.max(0, p1.capacitorPercent))}%` }} />
            </span>
            <span className="fs-touch-cap-pct">{lockout ? 'LCK' : `${p1.capacitorPercent}%`}</span>
          </span>
          {p1.maxBombs > 0 ? (
            <span className="fs-touch-metric is-bombs">
              <span className="fs-touch-k">B</span> <b>{formatBombStock(p1)}</b>
            </span>
          ) : (
            <span className="fs-touch-metric is-nobay">NO BAY</span>
          )}
        </div>
        <div className="fs-touch-stat-row fs-touch-progress">
          <span>1UP · MEDALS {medalProgress(s.rawMedals, s.extendsAwarded)}</span>
          <span data-focus={p1.focusHeld ? 'on' : 'off'}>{(p1.focusCoastTicks ?? 0) > 0 ? 'COAST' : p1.focusHeld ? 'FOCUS ON' : 'TAP FOCUS'}</span>
        </div>
      </section>

      <div className="fs-touch-hud-ctrl" aria-label="Cabinet controls">
        <div className="fs-touch-ctrl-btns">
          {canFullscreen && (
            <button
              type="button"
              className="fs-touch-icon-btn"
              aria-label="Toggle fullscreen"
              disabled={modalOpen}
              {...fullscreenPress}
            >
              <Icon name="fullscreen" size={16} />
            </button>
          )}
          <button
            type="button"
            className="fs-touch-pause-btn"
            disabled={modalOpen}
            {...pausePress}
          >
            Pause
          </button>
        </div>
        {partner && <PartnerStatus pilot={partner} />}
        {wingCaption && (
          <span className="fs-touch-caption" role="status" aria-live="polite">
            {wingCaption}
          </span>
        )}
        <BezelBadges snapshot={s} actions={actions} />
      </div>
    </div>
  );
}
