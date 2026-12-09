// Fire Sharker v0.8 (task p6, review #18) — Arcade Cabinet Wing Filler Modules.
// Mounted only when `isV8UiEnabled()` is true (`?v8art=1`); flag off renders nothing.
// Pure decorative presentation (`aria-hidden="true"`, zero focusable elements, zero testid/flow impact)
// that fills the vertical cabinet voids beneath the last telemetry panel in each HUD wing at 720p/1080p/1440p
// on the exact unified `--px` pixel grid. Radar sweep freezes static under reduced-motion / reduced-flash.
import { cx } from '../kit';

const WING_EMBLEM_URL = new URL('../../../assets/ui/wing-emblem.png', import.meta.url).href;
const WING_SPEAKER_URL = new URL('../../../assets/ui/wing-speaker.png', import.meta.url).href;
const WING_AVIONICS_URL = new URL('../../../assets/ui/wing-avionics.png', import.meta.url).href;

export interface V8WingCabinetProps {
  readonly side: 'left' | 'right';
  readonly coop: boolean;
  readonly bossActive: boolean;
}

/** Decorative cabinet hardware bay filling spare wing space under `?v8art=1`. */
export function V8WingCabinet({ side, coop, bossActive }: V8WingCabinetProps) {
  if (side === 'left') {
    return (
      <div
        className={cx('fs-v8-wing-cab', 'is-left', coop && 'is-coop', bossActive && 'is-boss')}
        data-testid="v8-wing-cabinet-left"
        aria-hidden="true"
      >
        {!coop && (
          <>
            <div className="fs-v8-radar-panel">
              <div className="fs-v8-radar-head">
                <span className="fs-v8-radar-title">TACTICAL SCOPE</span>
                <span className={cx('fs-v8-radar-led', bossActive && 'is-alert')}>
                  {bossActive ? 'CONTACT' : 'SCAN'}
                </span>
              </div>
              <div className="fs-v8-radar-body">
                <div className="fs-v8-radar-scope">
                  <span className="fs-v8-radar-sweep" />
                  <span className="fs-v8-radar-blip is-b1" />
                  <span className="fs-v8-radar-blip is-b2" />
                  {bossActive && <span className="fs-v8-radar-blip is-boss-blip" />}
                </div>
                <div className="fs-v8-radar-meta">
                  <span>UNIT FS-08</span>
                  <span>GRID 270×360</span>
                  <span className={cx('fs-v8-radar-status', bossActive && 'is-alert')}>
                    {bossActive ? 'ALERT // BOSS' : 'AIRSPACE CLR'}
                  </span>
                </div>
              </div>
            </div>
            <img
              className="fs-v8-cab-plate is-emblem"
              src={WING_EMBLEM_URL}
              alt=""
              width={144}
              height={56}
              decoding="async"
            />
          </>
        )}
        <img
          className="fs-v8-cab-plate is-speaker"
          src={WING_SPEAKER_URL}
          alt=""
          width={144}
          height={52}
          decoding="async"
        />
      </div>
    );
  }

  return (
    <div
      className={cx('fs-v8-wing-cab', 'is-right', coop && 'is-coop')}
      data-testid="v8-wing-cabinet-right"
      aria-hidden="true"
    >
      <img
        className="fs-v8-cab-plate is-avionics"
        src={WING_AVIONICS_URL}
        alt=""
        width={144}
        height={58}
        decoding="async"
      />
      {!coop && (
        <img
          className="fs-v8-cab-plate is-speaker"
          src={WING_SPEAKER_URL}
          alt=""
          width={144}
          height={52}
          decoding="async"
        />
      )}
    </div>
  );
}
