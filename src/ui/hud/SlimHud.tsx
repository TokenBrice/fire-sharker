import { useRef, type MouseEvent, type PointerEvent } from 'react';
import type { GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import { pIconsRequiredForNextTier } from '@sim/constants';
import { Icon } from '../kit';
import { formatCount, medalProgress } from '../format';
import { formatBombStock } from './activeModule';
import { GuardPips } from './GuardPips';
import { BezelBadges } from './BezelBadges';
import life1 from '../../../assets/ui/life-p1.png';
import life2 from '../../../assets/ui/life-p2.png';
import bomb from '../../../assets/ui/bomb.png';
import medal from '../../../assets/ui/icon-medal.png';
import './slim.css';

type Props = {
  s: HudSnapshot;
  pilot: PilotHudSnapshot;
  actions: GameActions;
  modalOpen: boolean;
  caption: string | null;
};

/**
 * Button handlers that also work for a second finger. While one thumb holds the steering stick, browsers send no
 * `click` for other touches, so a touch acts on `pointerup` inside the button and its late click is skipped.
 */
export function useTouchPress(onPress: () => void, disabled: boolean) {
  const skipSyntheticClick = useRef(false);
  return {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>): void => {
      if (e.pointerType !== 'touch') skipSyntheticClick.current = false;
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>): void => {
      if (disabled || e.pointerType !== 'touch' || e.button !== 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 &&
          (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)) {
        return;
      }
      skipSyntheticClick.current = true;
      onPress();
    },
    onClick: (e: MouseEvent<HTMLButtonElement>): void => {
      const skip = e.detail !== 0 && skipSyntheticClick.current;
      skipSyntheticClick.current = false;
      if (!skip && !disabled) onPress();
    },
  };
}

export function SlimHud({ s, pilot: p, actions, modalOpen, caption }: Props) {
  const pausePress = useTouchPress(() => actions.setPaused(true), modalOpen);
  const max = p.weaponLevel >= p.maxWeaponLevel;
  const need = pIconsRequiredForNextTier(p.weaponLevel, p.maxWeaponLevel);
  const stage = (s.campaignMode === 'classic' ? 'C' : 'S') + String(s.sectorIndex + 1).padStart(2, '0');
  const progress = medalProgress(s.rawMedals, s.extendsAwarded);
  const stock = formatBombStock(p);
  const score = formatCount(s.score);
  const hasAlerts = caption !== null || !s.audioUnlocked || s.storageWarning !== null || s.tabLockConflict;

  return (
    <>
      <div className="fs-slim-hud" data-testid="touch-hud">
        <section className="fs-slim-readouts" aria-label="Sortie status">
          <span className="fs-slim-score" data-long={score.length > 6 || !!s.online}>
            <span>{s.online && 'P' + (s.online.pilot + 1) + ' '}{stage}</span>
            <b aria-label={'Score ' + score}>{score}</b>
          </span>
          <span className="fs-slim-status">
            <img src={p.pilot === 1 ? life2 : life1} alt="Lives" />{p.lives}
            <span className="fs-touch-shield-pips" aria-label={p.shieldCharges + ' of ' + p.maxShieldCharges + ' shield charges'}>
              {Array.from({ length: p.maxShieldCharges }, (_, i) =>
                <i key={i} className={'fs-touch-pip' + (i < p.shieldCharges ? ' is-on' : '')} />)}
            </span>
            <GuardPips pilot={p} />
            <span className="fs-touch-cap-track" data-locked={p.capacitorLockoutTicks > 0}
              aria-label={'Capacitor ' + p.capacitorPercent + '%' + (p.capacitorLockoutTicks > 0 ? ' locked' : '')}>
              <span className="fs-touch-cap-fill" style={{ width: Math.min(100, p.capacitorPercent) + '%' }} />
            </span>
          </span>
          <span className="fs-slim-level" aria-label={'Level ' + p.weaponLevel + (max ? ' max' : ', ' + p.pIconsInTier + ' of ' + need + ' power icons')}>
            {max ? 'MAX' : 'LV ' + p.weaponLevel}
            <span>{(p.focusCoastTicks ?? 0) > 0 ? 'COAST' : p.focusHeld ? 'FOCUS' : max ? '' : Math.min(p.pIconsInTier, need) + '/' + need + ' P'}</span>
          </span>
          {p.maxBombs > 0 && <span className="fs-slim-stock" aria-label={stock + ' bombs'}><img src={bomb} alt="" />{stock}</span>}
          <span className="fs-slim-medals" aria-label={'1UP medals ' + progress}><img src={medal} alt="" />{progress}</span>
        </section>
        <button
          className="fs-slim-pause"
          type="button"
          aria-label="Pause"
          disabled={modalOpen}
          {...pausePress}
        >
          <Icon name="pause" size={22} />
        </button>
      </div>
      {hasAlerts && (
        <div className="fs-slim-alerts">
          {caption && <span className="fs-audio-caption" role="status">{caption}</span>}
          <BezelBadges snapshot={s} actions={actions} />
        </div>
      )}
    </>
  );
}
