// Fire Sharker v0.2 — non-blocking bezel status badges (never drawn over the playfield).
import type { GameActions, HudSnapshot } from '@app/hudStore';
import { STRINGS_EN } from '@content/strings.en';
import { Icon, cx } from '../kit';

type Props = {
  readonly snapshot: Pick<HudSnapshot, 'audioUnlocked' | 'storageWarning' | 'tabLockConflict'>;
  readonly actions: Pick<GameActions, 'unlockAudio'>;
  readonly className?: string;
};

/** Audio-unlock button + MemoryStorage durability banner + multi-tab lock warning. */
export function BezelBadges({ snapshot, actions, className }: Props) {
  const { audioUnlocked, storageWarning, tabLockConflict } = snapshot;
  if (audioUnlocked && storageWarning === null && !tabLockConflict) return null;
  return (
    <div className={cx('fs-bezel-badges', className)} role="status" aria-live="polite">
      {!audioUnlocked && (
        <button
          type="button"
          className="fs-btn fs-audio-unlock"
          data-testid="audio-unlock"
          onClick={() => actions.unlockAudio()}
          title={STRINGS_EN.warnings.gamepadAudioUnlock}
        >
          <span className="fs-led tone-amber is-blink" aria-hidden="true" />
          PRESS KEY / CLICK TO ENABLE AUDIO
        </button>
      )}
      {storageWarning !== null && (
        <div className="fs-banner tone-amber" data-testid="storage-warning">
          <strong>
            <Icon name="warning" size={12} /> STORAGE
          </strong> {storageWarning}
        </div>
      )}
      {tabLockConflict && (
        <div className="fs-banner tone-crimson" data-testid="tab-lock-warning">
          <strong>
            <Icon name="warning" size={12} /> MULTI-TAB
          </strong> FIRE SHARKER IS OPEN IN ANOTHER TAB · SAVES ARE LOCKED HERE
        </div>
      )}
    </div>
  );
}
